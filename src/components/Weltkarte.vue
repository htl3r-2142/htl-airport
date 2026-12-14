<script setup>
// Weltkarte: zeichnet die Länder selbst als SVG (offline, keine Kacheln)
// und animiert die Reise von Wien zum Zielort.
//
//   Zug   (Ziel in Österreich) = gerade, gestrichelte Linie
//   Flug  (Ziel im Ausland)    = Bogen nach oben
//
// Ablauf: Weltansicht -> Kamera zoomt auf den Reiseausschnitt -> Route wird
// gezeichnet, das Fahrzeug fährt mit -> Ziel-Pin pulsiert, Event "angekommen".
//
// Koordinaten: Das <svg> hat KEINE viewBox. Eine SVG-Einheit ist damit genau
// ein CSS-Pixel, und alle Größen können wie überall in rem (im CSS) angegeben
// werden. Braucht JavaScript eine Größe als Zahl, wird rem mal remPx gerechnet.

import { computed, ref, watch, onMounted, onUnmounted } from "vue";
import { geoMercator, geoPath, geoContains } from "d3-geo";
import { feature } from "topojson-client";
import weltDaten from "world-atlas/countries-50m.json";

// ---------- Ländergrenzen: einmal beim Laden auspacken (241 Länder) ----------

const alleLaender = feature(weltDaten, weltDaten.objects.countries).features;

// ---------- Einstellungen ----------

// Rand um den Reiseausschnitt (in rem), damit Pins und Namen nicht am
// Bildrand kleben. Oben mehr Platz, weil dort die Ortsnamen stehen.
const RAND = { links: 14, rechts: 14, oben: 14, unten: 10 };

// Mindestausdehnung des Ausschnitts in Grad (ca. Österreich + Nachbarländer).
// Ohne das würde Wien–Linz so weit hineinzoomen, dass man keine Länder sieht.
const MIN_LAENGENGRADE = 16;
const MIN_BREITENGRADE = 6;

// Wie stark sich der Flugbogen wölbt (Anteil der Streckenlänge).
const BOGEN = 0.3;

// Strichmuster der Zuglinie (in rem).
const ZUG_STRICH = 1.4;
const ZUG_LUECKE = 1.6;

// Zeiten in Millisekunden
const PAUSE_VOR_EINFLUG = 800;
const EINFLUG_DAUER = 3000;
const PAUSE_VOR_ROUTE = 400;
const DAUER_ZUG = 3500;
const DAUER_FLUG = 4500;

// ---------- Props / Events ----------

const props = defineProps({
  // { stadt, land, lat, lng } – "lon" statt "lng" geht auch
  ziel: { type: Object, required: true },
  // Standard: Wien (direkt hier, weil defineProps keine lokalen Konstanten sieht)
  start: {
    type: Object,
    default: () => ({ stadt: "Wien", land: "Österreich", lat: 48.2082, lng: 16.3738 }),
  },
  // "zug" oder "flug"; leer = automatisch (Österreich -> Zug, sonst Flug)
  verkehrsmittel: { type: String, default: "" },
  // false = ohne Zoom aus der Weltansicht, gleich im Reiseausschnitt starten
  einflug: { type: Boolean, default: true },
});

const emit = defineEmits(["angekommen"]);

// ---------- Hilfsfunktionen ----------

function lngLat(ort) {
  return [ort.lng ?? ort.lon, ort.lat];
}

function zwischen01(wert) {
  return Math.min(1, Math.max(0, wert));
}

// sanft anfahren und sanft bremsen
function weich(t) {
  if (t < 0.5) {
    return 2 * t * t;
  }
  return 1 - Math.pow(-2 * t + 2, 2) / 2;
}

// Bereich auf eine Mindestgröße aufblasen, die Mitte bleibt gleich
function aufblasen(min, max, mindestens) {
  if (max - min >= mindestens) {
    return [min, max];
  }
  const mitte = (min + max) / 2;
  return [mitte - mindestens / 2, mitte + mindestens / 2];
}

// Kontrollpunkt für den Flugbogen: seitlich neben der Mitte der Strecke,
// immer auf der Seite, die nach OBEN zeigt (im SVG wächst y nach unten).
function kontrollpunkt(a, b) {
  const mitteX = (a[0] + b[0]) / 2;
  const mitteY = (a[1] + b[1]) / 2;
  // Senkrechte zur Strecke, gleich lang wie die Strecke
  let nx = b[1] - a[1];
  let ny = -(b[0] - a[0]);
  if (ny > 0) {
    nx = -nx;
    ny = -ny;
  }
  return [mitteX + nx * BOGEN, mitteY + ny * BOGEN];
}

// Punkt auf der quadratischen Bézierkurve a -> (k) -> b bei t
function bezier(a, k, b, t) {
  const u = 1 - t;
  return [
    u * u * a[0] + 2 * u * t * k[0] + t * t * b[0],
    u * u * a[1] + 2 * u * t * k[1] + t * t * b[1],
  ];
}

// ---------- Größe der Karte messen ----------

const karteEl = ref(null);
const routeEl = ref(null);
const groesse = ref(null); // { breite, hoehe } in Pixel
const remPx = ref(10);

let beobachter = null;

function messen() {
  const box = karteEl.value.getBoundingClientRect();
  if (box.width === 0 || box.height === 0) {
    return;
  }
  groesse.value = { breite: box.width, hoehe: box.height };
  remPx.value = parseFloat(getComputedStyle(document.documentElement).fontSize);
}

// ---------- Reise: Verkehrsmittel und Kartenausschnitt ----------

const startLL = computed(() => lngLat(props.start));
const zielLL = computed(() => lngLat(props.ziel));

const art = computed(() => {
  if (props.verkehrsmittel) {
    return props.verkehrsmittel;
  }
  return props.ziel.land === "Österreich" ? "zug" : "flug";
});

// Alle Punkte, die sicher im Bild sein müssen. Beim Flug auch der Bogen,
// sonst könnte die Spitze oben aus dem Bild ragen. Der Bogen wird dafür in
// "roher" Mercator-Rechnung bestimmt: fitExtent verschiebt und skaliert nur,
// die Form des Bogens bleibt dabei gleich.
const wichtigePunkte = computed(() => {
  const punkte = [startLL.value, zielLL.value];
  if (art.value === "flug") {
    const roh = geoMercator().scale(1).translate([0, 0]);
    const a = roh(startLL.value);
    const b = roh(zielLL.value);
    const k = kontrollpunkt(a, b);
    for (let i = 1; i < 10; i++) {
      punkte.push(roh.invert(bezier(a, k, b, i / 10)));
    }
  }
  return punkte;
});

// Projektion für DIESE Reise: Ausschnitt passt sich an Start und Ziel an.
const reiseProjektion = computed(() => {
  if (!groesse.value) {
    return null;
  }
  const lngs = wichtigePunkte.value.map((p) => p[0]);
  const lats = wichtigePunkte.value.map((p) => p[1]);

  const [west, ost] = aufblasen(Math.min(...lngs), Math.max(...lngs), MIN_LAENGENGRADE);
  let [sued, nord] = aufblasen(Math.min(...lats), Math.max(...lats), MIN_BREITENGRADE);
  sued = Math.max(sued, -80);
  nord = Math.min(nord, 84);

  // Zwei Ecken reichen: Mercator bildet ein lat/lng-Rechteck auf ein Rechteck ab
  const rahmen = { type: "MultiPoint", coordinates: [[west, sued], [ost, nord]] };

  const r = remPx.value;
  const { breite, hoehe } = groesse.value;
  return geoMercator().fitExtent(
    [
      [RAND.links * r, RAND.oben * r],
      [breite - RAND.rechts * r, hoehe - RAND.unten * r],
    ],
    rahmen,
  );
});

// Projektion für die Weltansicht am Anfang
const weltProjektion = computed(() => {
  if (!groesse.value) {
    return null;
  }
  const welt = { type: "MultiPoint", coordinates: [[-180, -58], [180, 78]] };
  return geoMercator().fitExtent(
    [[0, 0], [groesse.value.breite, groesse.value.hoehe]],
    welt,
  );
});

// ---------- Länder zeichnen: EINMAL pro Reise, nicht pro Bild ----------

// Küstenstädte (z.B. Stockholm) liegen bei dieser Auflösung manchmal knapp im
// Wasser. Dann wird auch ein Stück daneben gesucht.
const SUCH_VERSATZ = [[0, 0], [0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2], [0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]];

function landAn(punkt) {
  for (const [dx, dy] of SUCH_VERSATZ) {
    const probe = [punkt[0] + dx, punkt[1] + dy];
    const land = alleLaender.find((l) => geoContains(l, probe));
    if (land) {
      return land;
    }
  }
  return null;
}

const startLand = computed(() => landAn(startLL.value));
const zielLand = computed(() => landAn(zielLL.value));

const laenderPfade = computed(() => {
  if (!reiseProjektion.value) {
    return null;
  }
  // digits(1): eine Nachkommastelle reicht, spart viel Text im DOM
  const pfad = geoPath(reiseProjektion.value).digits(1);

  const heimat = startLand.value !== zielLand.value ? startLand.value : null;
  const rest = alleLaender.filter((land) => land !== heimat && land !== zielLand.value);

  return {
    rest: pfad({ type: "FeatureCollection", features: rest }),
    heimat: heimat ? pfad(heimat) : "",
    ziel: zielLand.value ? pfad(zielLand.value) : "",
  };
});

// ---------- Punkte und Route ----------

const startXY = computed(() => reiseProjektion.value?.(startLL.value) ?? [0, 0]);
const zielXY = computed(() => reiseProjektion.value?.(zielLL.value) ?? [0, 0]);

const routeD = computed(() => {
  const [sx, sy] = startXY.value;
  const [zx, zy] = zielXY.value;
  if (art.value === "zug") {
    return `M ${sx} ${sy} L ${zx} ${zy}`;
  }
  const [kx, ky] = kontrollpunkt(startXY.value, zielXY.value);
  return `M ${sx} ${sy} Q ${kx} ${ky} ${zx} ${zy}`;
});

// Länge der Route in Pfadeinheiten (gemessen, sobald der Pfad im DOM ist)
const laenge = ref(0);

watch(
  routeD,
  () => {
    laenge.value = routeEl.value ? routeEl.value.getTotalLength() : 0;
  },
  { flush: "post" },
);

// ---------- Animationszustand ----------

const einflugAnteil = ref(0); // 0 = Weltansicht, 1 = Reiseausschnitt
const fortschritt = ref(0); // 0 = Start, 1 = Ziel erreicht
const angekommen = ref(false);

let animation = null;

// ---------- Kamera (Zoom über transform auf der <g>-Gruppe) ----------
//
// Mercator mit anderem Ausschnitt = dieselbe Rechnung, nur anders skaliert
// und verschoben. Deshalb kann die Weltansicht als transform über die
// Reise-Zeichnung gelegt werden – die Länder müssen dafür NICHT neu
// projiziert werden.

const kamera = computed(() => {
  const reise = reiseProjektion.value;
  const welt = weltProjektion.value;
  if (!reise || !welt) {
    return { zoom: 1, x: 0, y: 0 };
  }

  // Weltansicht ausgedrückt als transform auf die Reise-Zeichnung
  const zoomWelt = welt.scale() / reise.scale();
  const xWelt = welt.translate()[0] - zoomWelt * reise.translate()[0];
  const yWelt = welt.translate()[1] - zoomWelt * reise.translate()[1];

  const e = einflugAnteil.value;
  // Zoom exponentiell, damit er gleichmäßig wirkt
  const zoom = Math.pow(zoomWelt, 1 - e);

  // Zoom um den Punkt, der bei Welt- und Reiseansicht an derselben Stelle
  // am Bildschirm liegt. Dadurch "taucht" die Kamera gerade hinein.
  // Ist der Zoom fast 1 (Reise um die halbe Welt), gibt es diesen Punkt
  // praktisch nicht – dann einfach verschieben.
  if (Math.abs(1 - zoomWelt) < 0.05) {
    return { zoom, x: xWelt * (1 - e), y: yWelt * (1 - e) };
  }
  const fixX = xWelt / (1 - zoomWelt);
  const fixY = yWelt / (1 - zoomWelt);
  return { zoom, x: fixX * (1 - zoom), y: fixY * (1 - zoom) };
});

const kameraTransform = computed(() => {
  const k = kamera.value;
  return `translate(${k.x} ${k.y}) scale(${k.zoom})`;
});

// Pins und Fahrzeug mit 1/zoom gegenskalieren, sonst wachsen sie mit.
function anPunkt(xy, winkel = 0) {
  return `translate(${xy[0]} ${xy[1]}) scale(${1 / kamera.value.zoom}) rotate(${winkel})`;
}

// ---------- Route "hineinschieben" mit stroke-dasharray ----------
//
// ACHTUNG: Die Route hat vector-effect: non-scaling-stroke (bleibt beim Zoom
// dünn). Dadurch rechnet der Browser auch das Strichmuster in BILDSCHIRM-
// Einheiten, getTotalLength() misst aber in PFAD-Einheiten. Deshalb wird die
// Länge mit dem Zoomfaktor multipliziert. Weil das ein computed ist, wird das
// Muster bei jeder Zoomänderung automatisch neu gesetzt.

const routeStil = computed(() => {
  const gesamt = laenge.value * kamera.value.zoom; // in Bildschirmeinheiten
  const sichtbar = gesamt * fortschritt.value;

  if (art.value === "flug") {
    // Klassisch: ein Strich so lang wie die Route, eine Lücke so lang wie
    // die Route. Der Offset schiebt den Strich von hinten herein.
    return {
      strokeDasharray: `${gesamt} ${gesamt}`,
      strokeDashoffset: `${gesamt - sichtbar}`,
    };
  }

  // Zug: Die Linie ist selbst gestrichelt – das dasharray ist also schon
  // belegt. Deshalb wird das Muster nur bis zur aktuellen Spitze aufgebaut,
  // danach folgt eine lange Lücke.
  const strich = ZUG_STRICH * remPx.value;
  const luecke = ZUG_LUECKE * remPx.value;
  const muster = [];
  let rest = sichtbar;
  while (rest > strich + luecke) {
    muster.push(strich, luecke);
    rest -= strich + luecke;
  }
  muster.push(Math.min(rest, strich), gesamt + strich + luecke);
  return { strokeDasharray: muster.join(" "), strokeDashoffset: "0" };
});

// ---------- Fahrzeug auf der Linie ----------

const fahrzeug = ref({ x: 0, y: 0, winkel: 0 });

watch(
  [fortschritt, laenge],
  () => {
    const pfad = routeEl.value;
    if (!pfad || laenge.value === 0) {
      return;
    }
    const s = laenge.value * fortschritt.value;
    const hier = pfad.getPointAtLength(s);
    // Flugrichtung aus zwei Punkten knapp davor und danach
    const davor = pfad.getPointAtLength(Math.max(0, s - 1));
    const danach = pfad.getPointAtLength(Math.min(laenge.value, s + 1));
    const winkel = (Math.atan2(danach.y - davor.y, danach.x - davor.x) * 180) / Math.PI;
    fahrzeug.value = { x: hier.x, y: hier.y, winkel };
  },
  { flush: "post" },
);

// ---------- Ortsnamen ----------
// Name steht schräg oberhalb des Pins, auf der Seite, die vom anderen Ort
// wegzeigt. Würde er dort aus dem Bild ragen, kommt er auf die andere Seite.

function beschriftung(punkt, anderer, text) {
  let rechts = punkt[0] >= anderer[0];
  if (groesse.value) {
    // grobe Schätzung der Textbreite: 0,6 × Schriftgröße (3,2rem) pro Zeichen
    const breite = text.length * 0.6 * 3.2 * remPx.value;
    if (rechts && punkt[0] + breite > groesse.value.breite) {
      rechts = false;
    } else if (!rechts && punkt[0] - breite < 0) {
      rechts = true;
    }
  }
  return rechts ? { anker: "start", dx: "0.3em" } : { anker: "end", dx: "-0.3em" };
}

const startName = computed(() => beschriftung(startXY.value, zielXY.value, props.start.stadt));
const zielName = computed(() => beschriftung(zielXY.value, startXY.value, props.ziel.stadt));

// ---------- Animation ----------

const fahrDauer = computed(() => (art.value === "zug" ? DAUER_ZUG : DAUER_FLUG));

function starten() {
  cancelAnimationFrame(animation);
  einflugAnteil.value = props.einflug ? 0 : 1;
  fortschritt.value = 0;
  angekommen.value = false;

  const startZeit = performance.now();
  const einflugBis = props.einflug ? PAUSE_VOR_EINFLUG + EINFLUG_DAUER : 0;
  const routeAb = einflugBis + PAUSE_VOR_ROUTE;

  function schritt(jetzt) {
    const t = jetzt - startZeit;

    if (props.einflug) {
      einflugAnteil.value = weich(zwischen01((t - PAUSE_VOR_EINFLUG) / EINFLUG_DAUER));
    }
    fortschritt.value = weich(zwischen01((t - routeAb) / fahrDauer.value));

    if (fortschritt.value >= 1) {
      angekommen.value = true;
      emit("angekommen");
      return;
    }
    animation = requestAnimationFrame(schritt);
  }

  animation = requestAnimationFrame(schritt);
}

// Neu starten, sobald die Größe bekannt ist oder ein anderes Ziel kommt
watch(
  [() => groesse.value !== null, () => props.ziel, () => props.start],
  ([gemessen]) => {
    if (gemessen) {
      starten();
    }
  },
);

onMounted(() => {
  messen();
  beobachter = new ResizeObserver(messen);
  beobachter.observe(karteEl.value);
});

onUnmounted(() => {
  cancelAnimationFrame(animation);
  beobachter?.disconnect();
});
</script>

<template>
  <div ref="karteEl" class="weltkarte">
    <svg v-if="groesse && laenderPfade" class="weltkarte-svg" :width="groesse.breite" :height="groesse.hoehe">
      <g :transform="kameraTransform">
        <!-- Länder -->
        <path class="land" :d="laenderPfade.rest" />
        <path v-if="laenderPfade.heimat" class="land land-heimat" :d="laenderPfade.heimat" />
        <path v-if="laenderPfade.ziel" class="land land-ziel" :d="laenderPfade.ziel" />

        <!-- Route -->
        <path
          ref="routeEl"
          :class="['route', 'route-' + art, { 'ist-unterwegs': fortschritt > 0 }]"
          :d="routeD"
          :style="routeStil"
        />

        <!-- Start-Pin -->
        <g :transform="anPunkt(startXY)" class="ort ort-start">
          <circle class="pin" />
          <text
            :class="['ort-name', { 'ist-sichtbar': einflugAnteil >= 1 }]"
            :text-anchor="startName.anker"
            :dx="startName.dx"
            dy="-0.7em"
          >{{ start.stadt }}</text>
        </g>

        <!-- Ziel-Pin -->
        <g :transform="anPunkt(zielXY)" :class="['ort', 'ort-ziel', { 'ist-angekommen': angekommen }]">
          <circle class="puls" />
          <circle class="pin" />
          <text
            :class="['ort-name', { 'ist-sichtbar': einflugAnteil >= 1 }]"
            :text-anchor="zielName.anker"
            :dx="zielName.dx"
            dy="-0.7em"
          >{{ ziel.stadt }}</text>
        </g>

        <!-- Fahrzeug: Symbole sind in rem gezeichnet, scale(remPx) macht Pixel daraus -->
        <g
          v-if="fortschritt > 0"
          :class="['fahrzeug', { 'ist-angekommen': angekommen }]"
          :transform="anPunkt([fahrzeug.x, fahrzeug.y])"
        >
          <circle class="fahrzeug-plakette" />
          <g v-if="art === 'flug'" :transform="`scale(${remPx}) rotate(${fahrzeug.winkel})`">
            <path
              class="fahrzeug-symbol"
              d="M2 0 L1.4 -0.3 L0.4 -0.3 L-0.5 -1.8 L-1 -1.8 L-0.5 -0.3 L-1.3 -0.3 L-1.7 -0.9 L-2 -0.9
                 L-1.8 0 L-2 0.9 L-1.7 0.9 L-1.3 0.3 L-0.5 0.3 L-1 1.8 L-0.5 1.8 L0.4 0.3 L1.4 0.3 Z"
            />
          </g>
          <g v-else :transform="`scale(${remPx})`">
            <rect class="fahrzeug-symbol" x="-1.1" y="-1.4" width="2.2" height="2.3" rx="0.45" />
            <rect class="fahrzeug-fenster" x="-0.8" y="-1.1" width="1.6" height="0.8" rx="0.15" />
            <circle class="fahrzeug-fenster" cx="-0.5" cy="0.45" r="0.18" />
            <circle class="fahrzeug-fenster" cx="0.5" cy="0.45" r="0.18" />
            <path class="fahrzeug-raeder" d="M-0.7 0.9 L-1.05 1.5 M0.7 0.9 L1.05 1.5" />
          </g>
        </g>
      </g>
    </svg>
  </div>
</template>

<style scoped>
.weltkarte {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background-color: var(--c-meer);
}

.weltkarte-svg {
  display: block;
}

/* ---------- Länder ---------- */

.land {
  fill: var(--c-land);
  stroke: var(--c-grenze);
  stroke-width: 0.1rem;
  stroke-linejoin: round;
  /* Grenzen bleiben bei jedem Zoom gleich dünn */
  vector-effect: non-scaling-stroke;
}

.land-heimat {
  fill: var(--c-land-heimat);
}

.land-ziel {
  fill: var(--c-land-ziel);
}

/* ---------- Route ---------- */

.route {
  fill: none;
  stroke: var(--c-route);
  stroke-width: 0.6rem;
  stroke-linecap: round;
  vector-effect: non-scaling-stroke;
  /* vor dem Losfahren unsichtbar (sonst zeigt die runde Kappe einen Punkt) */
  visibility: hidden;
}

.route.ist-unterwegs {
  visibility: visible;
}

/* ---------- Pins ---------- */

.pin {
  r: 1.2rem;
  stroke: var(--c-bg);
  stroke-width: 0.4rem;
}

.ort-start .pin {
  fill: var(--c-fokus);
}

.ort-ziel .pin {
  fill: var(--c-accent);
}

.puls {
  r: 1.2rem;
  fill: var(--c-accent);
  opacity: 0;
  transform-box: fill-box;
  transform-origin: center;
}

.ist-angekommen .puls {
  animation: puls 1.6s ease-out infinite;
}

@keyframes puls {
  from {
    transform: scale(1);
    opacity: 0.8;
  }
  to {
    transform: scale(4);
    opacity: 0;
  }
}

.ort-name {
  font-family: var(--font-ui);
  font-size: var(--fs-text);
  font-weight: 700;
  fill: var(--c-text);
  /* dunkler Rand um die Schrift, damit sie auf jedem Land lesbar ist */
  stroke: var(--c-meer);
  stroke-width: 0.6rem;
  stroke-linejoin: round;
  paint-order: stroke;
  opacity: 0;
  transition: opacity 0.6s;
}

.ort-name.ist-sichtbar {
  opacity: 1;
}

/* ---------- Fahrzeug ---------- */

.fahrzeug {
  transition: opacity 0.6s;
}

.fahrzeug.ist-angekommen {
  opacity: 0;
}

.fahrzeug-plakette {
  r: 3rem;
  fill: var(--c-accent);
  stroke: var(--c-bg);
  stroke-width: 0.4rem;
}

.fahrzeug-symbol {
  fill: var(--c-accent-text);
}

.fahrzeug-fenster {
  fill: var(--c-accent);
}

.fahrzeug-raeder {
  fill: none;
  stroke: var(--c-accent-text);
  stroke-width: 0.22;
  stroke-linecap: round;
}
</style>
