<script setup>
import { ref, onMounted, onUnmounted } from "vue";
import { useRouter } from "vue-router";
import { reise } from "@/stores/reise.js";
import { kategorien } from "@/data/kategorien.js";
import weltkarteSvg from "@/assets/karte/welt.svg?raw";
import absolventenDaten from "@/data/absolventen.json";

const router = useRouter();

const kategorie = kategorien.find((k) => k.id === reise.kategorie);
let unter = null;
if (kategorie) {
  unter = kategorie.unterkategorien.find((u) => u.id === reise.unterkategorie);
}

const absolventen = absolventenDaten.absolventen;

let passende = absolventen.filter((a) => a.unterkategorie === reise.unterkategorie);

if (passende.length === 0) {
  passende = absolventen;
}

const person = passende[Math.floor(Math.random() * passende.length)];

function aufKarte(lat, lon) {
  return { x: lon + 180, y: 90 - lat };
}

const startLat = 48.2;
const startLon = 16.38;
const start = aufKarte(startLat, startLon);
const ziel = aufKarte(person.lat, person.lon);

// ---------- Kamera ----------

const minBreite = 30;

const mitteLat = (startLat + person.lat) / 2;
const mitteCos = Math.cos(mitteLat * Math.PI / 180);

const abstandX = Math.abs(ziel.x - start.x);
const abstandY = Math.abs(ziel.y - start.y);

let zielBreite = abstandX / 0.6;
const breiteFuerHoehe = abstandY / (0.6 * 9 / 16 * mitteCos);
if (breiteFuerHoehe > zielBreite) {
  zielBreite = breiteFuerHoehe;
}
if (zielBreite < minBreite) {
  zielBreite = minBreite;
}
if (zielBreite > 360) {
  zielBreite = 360;
}

const weltKamera = { x: 180, y: 90, breite: 360, cos: 1 };

const reiseKamera = {
  x: (start.x + ziel.x) / 2,
  y: (start.y + ziel.y) / 2,
  breite: zielBreite,
  cos: mitteCos,
};

const kamera = ref(weltKamera);

const weltBox = ref(null);
let svg = null;
let timer1 = null;
let animation = null;

function sichtbar(k) {
  const hoehe = k.breite * 9 / 16 * k.cos;
  return {
    links: k.x - k.breite / 2,
    oben: k.y - hoehe / 2,
    breite: k.breite,
    hoehe: hoehe,
  };
}

function zeichnen() {
  const s = sichtbar(kamera.value);
  svg.setAttribute("viewBox", s.links + " " + s.oben + " " + s.breite + " " + s.hoehe);
}

function aufBildschirm(punkt) {
  const s = sichtbar(kamera.value);
  const links = (punkt.x - s.links) / s.breite * 100;
  const oben = (punkt.y - s.oben) / s.hoehe * 100;
  return { left: links + "%", top: oben + "%" };
}

function weich(t) {
  if (t < 0.5) {
    return 2 * t * t;
  }
  return 1 - Math.pow(-2 * t + 2, 2) / 2;
}

function zwischen(a, b, e) {
  return a + (b - a) * e;
}

function fahren(von, nach, dauer) {
  const startZeit = performance.now();

  function schritt(jetzt) {
    let t = (jetzt - startZeit) / dauer;
    if (t < 0) {
      t = 0;
    }
    if (t > 1) {
      t = 1;
    }
    const e = weich(t);

    kamera.value = {
      x: zwischen(von.x, nach.x, e),
      y: zwischen(von.y, nach.y, e),
      breite: Math.exp(zwischen(Math.log(von.breite), Math.log(nach.breite), e)),
      cos: zwischen(von.cos, nach.cos, e),
    };
    zeichnen();

    if (t < 1) {
      animation = requestAnimationFrame(schritt);
    }
  }

  animation = requestAnimationFrame(schritt);
}

onMounted(() => {
  if (!unter) {
    router.push("/");
    return;
  }

  svg = weltBox.value.querySelector("svg");
  svg.removeAttribute("width");
  svg.removeAttribute("height");

  svg.setAttribute("preserveAspectRatio", "none");
  zeichnen();
  timer1 = setTimeout(() => {
    fahren(weltKamera, reiseKamera, 3000);
  }, 1500);
});

onUnmounted(() => {
  clearTimeout(timer1);
  cancelAnimationFrame(animation);
});
</script>

<template>
  <section v-if="unter" class="screen reise-seite">
    <div class="karte">
      <div ref="weltBox" class="welt" v-html="weltkarteSvg"></div>
      <div class="punkt punkt-start" :style="aufBildschirm(start)"></div>
      <div class="punkt punkt-ziel" :style="aufBildschirm(ziel)"></div>
    </div>
  </section>
</template>

<style scoped>
/* Karte füllt die ganze Bühne, ohne Rand */
.reise-seite {
  padding: 0;
}

/* sichtbarer Ausschnitt */
.karte {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background-color: var(--c-meer);
}

/* die Weltkarte füllt den ganzen Kasten */
.welt {
  position: absolute;
  inset: 0;
}

.welt :deep(svg) {
  display: block;
  width: 100%;
  height: 100%;
}

/* Länder einfärben - geht jetzt direkt mit CSS */
.welt :deep(.country) {
  fill: var(--c-border);
}

/* Grenzlinien: direkt am path, weil vector-effect nicht vererbt wird */
.welt :deep(.country path) {
  stroke: var(--c-grenze);
  stroke-width: 0.15rem;
  stroke-linejoin: round;
  /* Grenzen bleiben bei jedem Zoom gleich dick */
  vector-effect: non-scaling-stroke;
}

/* Punkte auf der Karte */
.punkt {
  position: absolute;
  width: 1.6rem;
  height: 1.6rem;
  border-radius: 50%;
  /* Mitte des Punkts genau auf die Koordinate setzen */
  transform: translate(-50%, -50%);
}

.punkt-start {
  background-color: var(--c-fokus);
}

.punkt-ziel {
  background-color: var(--c-accent);
}
</style>