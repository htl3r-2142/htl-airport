<script setup>
import { onMounted, onUnmounted } from "vue";
import { useRouter } from "vue-router";
import { reise } from "@/stores/reise.js";
import { kategorien } from "@/data/kategorien.js";
import absolventen from "@/data/absolventen.json";
import Weltkarte from "@/components/Weltkarte.vue";

const router = useRouter();

// so lange bleibt die Karte nach der Ankunft noch stehen (ms)
const PAUSE_NACH_ANKUNFT = 2000;

const kategorie = kategorien.find((k) => k.id === reise.kategorie);
let unter = null;
if (kategorie) {
  unter = kategorie.unterkategorien.find((u) => u.id === reise.unterkategorie);
}

// In absolventen.json stehen "weg" und "bereich" als Klartext (z.B.
// "Angestellt" / "Softwareentwicklung"). Verglichen wird mit den Labels aus
// kategorien.js – dort stehen teilweise weiche Trennstriche (­), die
// vorher entfernt werden.
function ohneTrennstriche(text) {
  return text.replace(/­/g, "");
}

let passende = [];
if (unter) {
  passende = absolventen.filter(
    (a) => a.weg === kategorie.label && a.bereich === ohneTrennstriche(unter.label),
  );
}

if (passende.length === 0) {
  passende = absolventen;
}

const person = passende[Math.floor(Math.random() * passende.length)];

// merken, damit die Detailseite weiß, zu wem gereist wurde
reise.absolvent = person;

// Zielort für die Karte: { stadt, land, lat, lng }
const ziel = person.standort;

let timer = null;

function angekommen() {
  timer = setTimeout(() => {
    router.push("/absolvent");
  }, PAUSE_NACH_ANKUNFT);
}

onMounted(() => {
  if (!unter) {
    router.push("/");
  }
});

onUnmounted(() => {
  clearTimeout(timer);
});
</script>

<template>
  <section v-if="unter" class="screen reise-seite">
    <Weltkarte :ziel="ziel" @angekommen="angekommen" />
  </section>
</template>

<style scoped>
/* Karte füllt die ganze Bühne, ohne Rand */
.reise-seite {
  padding: 0;
}
</style>