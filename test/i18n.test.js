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

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

test('language list offers english and spanish', () => {
  assert.deepEqual(
    LANGS.map((l) => l.id).sort(),
    ['en', 'es']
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

test('english and spanish dictionaries have the same keys', () => {
  // Collect keys from both dictionary sources by parsing the shared dict.
  const src = read('shared/i18n-dict.js');
  const enStart = src.indexOf('  en: {');
  const esStart = src.indexOf('  es: {');
  const dictEnd = src.indexOf('\n};', esStart);
  const enBlock = src.slice(enStart, esStart);
  const esBlock = src.slice(esStart, dictEnd);
  const keySet = (block) => new Set([...block.matchAll(/'([\w.]+)':/g)].map((m) => m[1]));
  const en = keySet(enBlock);
  const es = keySet(esBlock);
  assert.ok(en.size > 150, 'dictionary should be substantial');
  const missingInEs = [...en].filter((k) => !es.has(k));
  const missingInEn = [...es].filter((k) => !en.has(k));
  assert.deepEqual(missingInEs, [], `es missing: ${missingInEs.join(', ')}`);
  assert.deepEqual(missingInEn, [], `en missing: ${missingInEn.join(', ')}`);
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
  // Unknown ids fall back gracefully.
  assert.equal(content('crop', 'dragonfruit', 'Dragonfruit'), 'Dragonfruit');
  setLang('en');
});

test('recipe descriptions translate with fallback', () => {
  setLang('es');
  assert.ok(recipeDesc('neighborhood-soup', 'fallback').includes('jardines'));
  assert.equal(recipeDesc('mystery-pie', 'fallback'), 'fallback');
  setLang('en');
});