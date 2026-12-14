import { reactive } from 'vue'

export const reise = reactive({
  name: '',
  emoji: null,
  kategorie: null,
  unterkategorie: null,
  // Absolvent:in, zu der gereist wird (Eintrag aus absolventen.json)
  absolvent: null,
})

export function reiseZuruecksetzen() {
  reise.name = ''
  reise.emoji = null
  reise.kategorie = null
  reise.unterkategorie = null
  reise.absolvent = null
}