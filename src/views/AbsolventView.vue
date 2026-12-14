<script setup>
import { onMounted, onUnmounted, ref } from "vue";
import { useRouter } from "vue-router";
import { useTastatur } from "@/composables/useTastatur.js";
import { reise, reiseZuruecksetzen } from "@/stores/reise.js";

const router = useRouter();
const person = reise.absolvent;

// Alle Avatar-Bilder einmal laden, damit der Dateiname aus der JSON
// ("01_wal.svg") auf das gebaute Bild zeigt. Bleibt offline im Build.
const avatarDateien = import.meta.glob("@/assets/avatare/*.svg", {
  eager: true,
  import: "default",
});

function avatarBild(dateiname) {
  for (const pfad in avatarDateien) {
    if (pfad.endsWith("/" + dateiname)) {
      return avatarDateien[pfad];
    }
  }
  return null;
}

let avatar = null;
if (person) {
  avatar = avatarBild(person.avatar);
}

// Erst nach kurzer Zeit auf Enter reagieren – sonst springt ein Kind, das
// noch auf Enter drückt, sofort wieder zum Start.
const bereit = ref(false);
let timer = null;

onMounted(() => {
  if (!person) {
    router.push("/");
    return;
  }
  timer = setTimeout(() => {
    bereit.value = true;
  }, 2500);
});

onUnmounted(() => {
  clearTimeout(timer);
});

function neueReise() {
  if (!bereit.value) {
    return;
  }
  reiseZuruecksetzen();
  router.push("/");
}

useTastatur((aktion) => {
  if (aktion === "BESTAETIGEN") neueReise();
});
</script>

<template>
  <section v-if="person" class="screen absolvent-seite">
    <p class="ankunft">
      <span class="ankunft-label">Angekommen in</span>
      {{ person.standort.stadt }}, {{ person.standort.land }}
    </p>

    <div class="inhalt">
      <!-- links: wer ist das? -->
      <div class="steckbrief">
        <img v-if="avatar" :src="avatar" alt="" class="avatar" />
        <h1 class="name">{{ person.vorname }}</h1>
        <p class="taetigkeit">{{ person.taetigkeit }}</p>
      </div>

      <!-- rechts: die Infos -->
      <div class="felder">
        <div>
          <p class="feld-titel">Weg nach der HTL</p>
          <p class="feld-wert">{{ person.weg }}</p>
        </div>
        <div>
          <p class="feld-titel">Bereich</p>
          <p class="feld-wert">{{ person.bereich }}</p>
        </div>
        <div>
          <p class="feld-titel">Wo?</p>
          <p class="feld-wert">{{ person.arbeitsbereich }}</p>
        </div>
        <div v-if="person.bildungseinrichtung">
          <p class="feld-titel">Uni / FH</p>
          <p class="feld-wert">{{ person.bildungseinrichtung }}</p>
        </div>
        <div v-if="person.wettbewerbe.teilgenommen" class="feld-breit">
          <p class="feld-titel">Wettbewerbe in der HTL</p>
          <ul class="wettbewerbe">
            <li v-for="name in person.wettbewerbe.namen" :key="name">{{ name }}</li>
          </ul>
        </div>
      </div>
    </div>

    <!-- die Botschaft ist das Wichtigste: groß und hervorgehoben -->
    <blockquote class="botschaft">
      <p class="botschaft-label">An mein 14-jähriges Ich:</p>
      <p class="botschaft-text">„{{ person.botschaft }}“</p>
    </blockquote>

    <div :class="['ende', { 'ist-bereit': bereit }]">
      <button class="neue-reise" @click="neueReise">Neue Reise starten</button>
      <p class="hinweis">Drücke <strong>Enter</strong></p>
    </div>
  </section>
</template>

<style scoped>
.absolvent-seite {
  gap: var(--sp-4);
}

/* wie ein Schild in der Ankunftshalle */
.ankunft {
  font-size: var(--fs-gross);
  font-weight: bold;
  color: var(--c-accent);
  animation: einblenden 0.6s both;
}

.ankunft-label {
  display: block;
  font-size: var(--fs-klein);
  font-weight: normal;
  letter-spacing: 0.15em;
  text-transform: uppercase;
  color: var(--c-text-leise);
}

/* links Steckbrief, rechts Infos */
.inhalt {
  display: grid;
  grid-template-columns: 50rem minmax(0, 1fr);
  gap: var(--sp-5);
  align-items: center;
  animation: einblenden 0.6s 0.3s both;
}

.steckbrief {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-2);
  padding: var(--sp-4);
  border: var(--border-w) solid var(--c-border);
  border-radius: var(--radius);
  background-color: var(--c-surface);
  text-align: center;
}

.avatar {
  width: 20rem;
  height: 20rem;
}

.name {
  font-size: var(--fs-h2);
}

.taetigkeit {
  font-size: var(--fs-gross);
  color: var(--c-accent);
  font-weight: bold;
}

/* Infos in zwei Spalten */
.felder {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--sp-4);
}

.feld-breit {
  grid-column: 1 / -1;
}

.feld-titel {
  font-size: var(--fs-klein);
  letter-spacing: 0.15em;
  text-transform: uppercase;
  color: var(--c-text-leise);
}

.feld-wert {
  font-size: var(--fs-gross);
  font-weight: bold;
  overflow-wrap: break-word;
}

/* Wettbewerbe als Abzeichen */
.wettbewerbe {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-2);
  margin-top: var(--sp-1);
  padding: 0;
  list-style: none;
}

.wettbewerbe li {
  padding: var(--sp-1) var(--sp-3);
  border-radius: 10rem;
  background-color: var(--c-surface-hell);
  font-size: var(--fs-text);
  font-weight: bold;
}

/* Botschaft */
.botschaft {
  margin: 0;
  padding: var(--sp-3) var(--sp-4);
  border-left: 1rem solid var(--c-accent);
  border-radius: var(--radius);
  background-color: var(--c-surface);
  animation: einblenden 0.6s 0.8s both;
}

.botschaft-label {
  font-size: var(--fs-klein);
  letter-spacing: 0.15em;
  text-transform: uppercase;
  color: var(--c-text-leise);
}

.botschaft-text {
  font-size: 4.8rem;
  font-weight: bold;
  line-height: 1.25;
}

/* Button + Hinweis ganz unten, erst sichtbar wenn Enter wieder geht */
.ende {
  margin-top: auto;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--sp-4);
  opacity: 0;
  transition: opacity 0.6s;
}

.ende.ist-bereit {
  opacity: 1;
}

.neue-reise {
  padding: var(--sp-2) var(--sp-5);
  border: none;
  border-radius: var(--radius);
  background-color: var(--c-accent);
  color: var(--c-accent-text);
  font-family: var(--font-ui);
  font-size: var(--fs-gross);
  font-weight: bold;
  cursor: pointer;
}

.hinweis {
  font-size: var(--fs-gross);
  color: var(--c-text-leise);
}

@keyframes einblenden {
  from {
    opacity: 0;
    transform: translateY(2rem);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}
</style>
