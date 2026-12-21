// Internationalization: every user-facing string the game *generates* lives
// here, in English and Spanish. Player-written text (chat messages, nicknames,
// slug choices) is never translated — those are people, not UI.
//
// Usage: t('join.guest') / t('notice.watered', {who: 'Maple', who2: 'Juniper'})
// Static markup carries data-i18n attributes; applyToDom() refreshes them on
// load and whenever the language changes.

import { DICT } from '../shared/i18n-dict.js';

const LANG_KEY = 'dg-lang';

export const LANGS = [
  { id: 'en', label: 'English' },
  { id: 'es', label: 'Español' },
];

// Content names — the game's own vocabulary (crops, recipes, fish, ranks,
// paint colors). Keyed by id so language can swap them without touching
// shared/ data. `fallback` covers anything missing.
const CONTENT = {
  crop: {
    herb: { en: 'Herbs', es: 'Hierbas' },
    fish: { en: 'Fish', es: 'Pescado' },
    soup: { en: 'Soup', es: 'Sopa' },
    wheat: { en: 'Wheat', es: 'Trigo' },
    carrot: { en: 'Carrots', es: 'Zanahorias' },
    tomato: { en: 'Tomatoes', es: 'Tomates' },
    pumpkin: { en: 'Pumpkins', es: 'Calabazas' },
  },
  recipe: {
    'neighborhood-soup': {
      en: 'Neighborhood Soup',
      es: 'Sopa del vecindario',
      desc: {
        en: 'A gentle start: tomatoes and wheat from two gardens, simmered together.',
        es: 'Un comienzo suave: tomates y trigo de dos jardines, cocidos a fuego lento.',
      },
    },
    'garden-pot-pie': {
      en: 'Garden Pot Pie',
      es: 'Empanada del jardín',
      desc: {
        en: 'Carrots, pumpkins and herbs — a golden pie from three gardens.',
        es: 'Zanahorias, calabazas y hierbas — una empanada dorada de tres jardines.',
      },
    },
    'harvest-feast': {
      en: 'Harvest Feast',
      es: 'Festín de la cosecha',
      desc: {
        en: 'The big one: wheat, tomatoes and carrots from every garden, shared at the long table.',
        es: 'El grande: trigo, tomates y zanahorias de todos los jardines, compartidos en la mesa larga.',
      },
    },
    'harbor-chowder': {
      en: 'Harbor Chowder',
      es: 'Guiso del puerto',
      desc: {
        en: 'Fish from the pier and tomatoes from the garden — a briny hug in a bowl.',
        es: 'Pescado del muelle y tomates del jardín — un abrazo salobre en un plato.',
      },
    },
    'riverside-rice': {
      en: 'Riverside Rice Bowl',
      es: 'Tazón del arroyo',
      desc: {
        en: 'Fish, herbs and wheat simmered together beside the stream.',
        es: 'Pescado, hierbas y trigo cocidos a fuego lento junto al arroyo.',
      },
    },
  },
  fish: {
    minnow: { en: 'Minnow', es: 'Pececillo' },
    perch: { en: 'Perch', es: 'Perca' },
    trout: { en: 'Trout', es: 'Trucha' },
    catfish: { en: 'Catfish', es: 'Bagre' },
    koi: { en: 'Golden Koi', es: 'Carpa dorada' },
    boot: { en: 'Old Boot', es: 'Bota vieja' },
  },
  tier: {
    seedling: { en: 'Seedling', es: 'Germén' },
    sprout: { en: 'Sprout', es: 'Brote' },
    bloom: { en: 'Bloom', es: 'Flor' },
    harvest: { en: 'Harvest', es: 'Cosecha' },
  },
  domeColor: {
    cream: { en: 'Cream', es: 'Crema' },
    turquoise: { en: 'Turquoise', es: 'Turquesa' },
    seafoam: { en: 'Seafoam', es: 'Verde marina' },
    gold: { en: 'Gold', es: 'Dorado' },
    peach: { en: 'Peach', es: 'Durazno' },
    coral: { en: 'Coral', es: 'Coral' },
    sky: { en: 'Sky', es: 'Cielo' },
    sage: { en: 'Sage', es: 'Salvia' },
  },
};

/** Localized content name; `fallback` is used when the id is unknown. */
export function content(kind, id, fallback = '') {
  const entry = CONTENT[kind]?.[id];
  if (!entry) return fallback;
  return entry[getLang()] ?? entry.en ?? fallback;
}

/** Localized recipe description (recipes carry their own desc in CONTENT). */
export function recipeDesc(id, fallback = '') {
  const entry = CONTENT.recipe?.[id];
  if (!entry?.desc) return fallback;
  return entry.desc[getLang()] ?? entry.desc.en ?? fallback;
}

/** Does the current language table define this key? */
export function has(key) {
  const table = DICT[getLang()] || DICT.en;
  return key in table || key in DICT.en;
}

let lang = null;

function detectLang() {
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  // Read the browser's locale list in preference order; first supported wins.
  const langs =
    nav && nav.languages && nav.languages.length ? nav.languages : [nav?.language || 'en'];
  for (const l of langs) {
    const code = String(l).toLowerCase();
    if (code.startsWith('es')) return 'es';
    if (code.startsWith('en')) return 'en';
  }
  return 'en';
}

export function getLang() {
  if (!lang) {
    lang =
      (typeof localStorage !== 'undefined' && localStorage.getItem(LANG_KEY)) || detectLang();
    if (!DICT[lang]) lang = 'en';
  }
  return lang;
}

export function setLang(next) {
  if (!DICT[next]) return;
  lang = next;
  if (typeof localStorage !== 'undefined') localStorage.setItem(LANG_KEY, next);
  applyToDom();
}

/** Translate a key with optional {param} interpolation. */
export function t(key, params = {}) {
  const table = DICT[getLang()] || DICT.en;
  let str = table[key] ?? DICT.en[key] ?? key;
  return str.replace(/\{(\w+)\}/g, (m, name) =>
    params[name] !== undefined ? String(params[name]) : m
  );
}

/** Refresh every [data-i18n] / [data-i18n-ph] element (static markup). */
export function applyToDom(root = document) {
  for (const el of root.querySelectorAll('[data-i18n]')) {
    el.textContent = t(el.getAttribute('data-i18n'));
  }
  for (const el of root.querySelectorAll('[data-i18n-title]')) {
    el.setAttribute('title', t(el.getAttribute('data-i18n-title')));
    el.setAttribute('aria-label', t(el.getAttribute('data-i18n-title')));
  }
  for (const el of root.querySelectorAll('[data-i18n-ph]')) {
    el.setAttribute('placeholder', t(el.getAttribute('data-i18n-ph')));
  }
}

export const LOCALE_TAG = { en: 'en', es: 'es' };