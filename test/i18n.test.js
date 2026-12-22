import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// i18n.js touches browser globals lazily; stub the minimum so setLang/applyToDom
// can run under node:test.
globalThis.document = { querySelectorAll: () => [] };
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
};

const { t, getLang, setLang, has, content, recipeDesc, LANGS } = await import(
  '../client/i18n.js'
);
const { DICT } = await import('../shared/i18n-dict.js');

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

test('language list offers english, spanish and portuguese', () => {
  assert.deepEqual(
    LANGS.map((l) => l.id).sort(),
    ['en', 'es', 'pt']
  );
});

test('t() interpolates params and falls back to english', () => {
  setLang('en');
  assert.equal(t('hint.waterFor', { name: 'Maple' }), '💧 tap to water Maple’s garden');
  setLang('es');
  assert.equal(t('hint.waterFor', { name: 'Maple' }), '💧 toca para regar el jardín de Maple');
  // Unknown keys come back as-is (callers guard with has() when it matters).
  assert.equal(t('nope.nope'), 'nope.nope');
  setLang('en');
});

test('setLang persists and switches', () => {
  setLang('es');
  assert.equal(getLang(), 'es');
  assert.equal(globalThis.localStorage.getItem('dg-lang'), 'es');
  setLang('en');
  assert.equal(getLang(), 'en');
});

test('every data-i18n key in index.html exists in english', () => {
  const html = read('client/index.html');
  const keys = [
    ...html.matchAll(/data-i18n(?:-title|-ph)?="([^"]+)"/g),
  ].map((m) => m[1]);
  assert.ok(keys.length > 40, 'expected the join screen + panels to be wired');
  setLang('en');
  for (const k of keys) assert.ok(has(k), `index.html references missing key: ${k}`);
});

test('every data-i18n key in marketing.html exists in english', () => {
  const html = read('client/marketing.html');
  const keys = [
    ...html.matchAll(/data-i18n(?:-title|-ph)?="([^"]+)"/g),
  ].map((m) => m[1]);
  assert.ok(keys.length > 25, 'expected the landing page to be wired');
  setLang('en');
  for (const k of keys) assert.ok(has(k), `marketing.html references missing key: ${k}`);
});

test('every t("…") key used in client js exists in english', () => {
  const sources = ['client/main.js', 'client/ui.js'].map(read).join('\n');
  const keys = [...sources.matchAll(/\bt\('([^']+)'/g)].map((m) => m[1]);
  assert.ok(keys.length > 60, 'expected dynamic strings to be translated');
  setLang('en');
  for (const k of keys) assert.ok(has(k), `client js references missing key: ${k}`);
});

test('en, es and pt dictionaries have identical keys and no empty values', () => {
  const enKeys = Object.keys(DICT.en);
  assert.ok(enKeys.length > 150, 'dictionary should be substantial');
  for (const lang of ['es', 'pt']) {
    const table = DICT[lang];
    assert.ok(table, `${lang} dictionary exists`);
    const missing = enKeys.filter((k) => !(k in table));
    const extra = Object.keys(table).filter((k) => !enKeys.includes(k));
    const empty = Object.entries(table)
      .filter(([, v]) => typeof v !== 'string' || !v.trim())
      .map(([k]) => k);
    assert.deepEqual(missing, [], `${lang} missing: ${missing.join(', ')}`);
    assert.deepEqual(extra, [], `${lang} extra: ${extra.join(', ')}`);
    assert.deepEqual(empty, [], `${lang} empty: ${empty.join(', ')}`);
  }
});

test('content names translate crops, fish, recipes, tiers, colors', () => {
  setLang('en');
  assert.equal(content('crop', 'carrot', 'Carrots'), 'Carrots');
  assert.equal(content('fish', 'koi', 'Golden Koi'), 'Golden Koi');
  setLang('es');
  assert.equal(content('crop', 'carrot', 'Carrots'), 'Zanahorias');
  assert.equal(content('fish', 'koi', 'Golden Koi'), 'Carpa dorada');
  assert.equal(content('tier', 'sprout', 'Sprout'), 'Brote');
  assert.equal(content('domeColor', 'gold', 'Gold'), 'Dorado');
  setLang('pt');
  assert.equal(content('crop', 'carrot', 'Carrots'), 'Cenouras');
  assert.equal(content('fish', 'koi', 'Golden Koi'), 'Carpa dourada');
  assert.equal(content('tier', 'sprout', 'Sprout'), 'Broto');
  assert.equal(content('domeColor', 'gold', 'Gold'), 'Dourado');
  // Unknown ids fall back gracefully.
  assert.equal(content('crop', 'dragonfruit', 'Dragonfruit'), 'Dragonfruit');
  setLang('en');
});

test('recipe descriptions translate with fallback', () => {
  setLang('es');
  assert.ok(recipeDesc('neighborhood-soup', 'fallback').includes('jardines'));
  setLang('pt');
  assert.ok(recipeDesc('neighborhood-soup', 'fallback').includes('jardins'));
  assert.equal(recipeDesc('mystery-pie', 'fallback'), 'fallback');
  setLang('en');
});

test('setLang accepts portuguese and persists it', () => {
  setLang('pt');
  assert.equal(getLang(), 'pt');
  assert.equal(globalThis.localStorage.getItem('dg-lang'), 'pt');
  assert.equal(t('join.guestBtn'), DICT.pt['join.guestBtn']);
  setLang('en');
});