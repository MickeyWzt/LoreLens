import type { AppLanguage } from '../../domain/model';

// Illustrate the range of references, not a country or a mandatory analogy.
// Only the entry for the requested reading language enters the prompt.
const referenceIdeas: Record<AppLanguage, string> = {
  zh: 'a wish on a 春联, the layout of a courtyard, a teahouse, or the way a scroll reveals a landscape',
  en: 'a harvest supper, a library bookplate, a village green, or a hand-painted shop sign',
  ja: 'a wish on an 絵馬, a 暖簾 at a shop entrance, the view from an 縁側, or a seasonal greeting',
  ko: 'a 설날 greeting, the lettering on a 현판, a 마당, or a stall in a neighborhood 시장',
  es: 'a plaza at dusk, the grape harvest at a vendimia, a shaded patio, or a conversation during sobremesa',
  fr: 'a carte de vœux, a marché couvert, a village clocher, or the way a bouquiniste displays books',
  de: 'an Erntekrone, a Rathausplatz, a lettered shop sign, or a trail marker on a Wanderweg',
  it: 'a wish for abundance at Capodanno, the shade of a portico, a campanile, or a neighborhood piazza',
  pt: 'a street feira, a panel of azulejos, a coreto in a square, or a Brazilian festa junina',
  ru: 'a familiar saying about хлеб, a painted наличник, a courtyard, or a scene at a дача',
  ar: 'an Arabic greeting, light in a shaded سوق, the geometry of a courtyard, or the placement of a calligraphic inscription',
};

export function mirrorInstructions(language: AppLanguage, readingLanguage: string) {
  return `mirrorInsight: Give one memorable cross-cultural analogy in ${readingLanguage}, in one or two short, spoken sentences.
Choose a reference familiar to readers of ${readingLanguage}. Tailor the comparison itself, beyond translating the words. Possible starting points include ${referenceIdeas[language]}. Use a different one if it fits better.
Anchor it in one detail the viewer can point to. Connect that detail to the reference through a shared purpose, gesture, sound or shape. Bring the eye back to what makes this particular detail distinctive.
If the subject is already familiar, use a different setting, scale or everyday practice. If identity is uncertain or a named parallel is a stretch, use a concrete everyday comparison based only on what is visible.
Use language only as a clue to familiarity. Never assume the reader's country, nationality, religion, upbringing or personal experience. A language can span many places. Avoid stereotypes, claims of shared origin or equivalent beliefs, a generic question, and restating the history.`;
}
