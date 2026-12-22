import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// Static checks on the marketing landing page: the search-engine surface
// (title, canonical, hreflang, structured data) has to stay intact as the
// page evolves, and the FAQ rich result has to keep matching what visitors
// actually read.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const html = read('client/marketing.html');

test('the landing page carries the SEO basics', () => {
  assert.match(html, /<title>Dome Gardens/);
  assert.match(html, /<meta\s+name="description"/);
  assert.match(html, /<link rel="canonical" href="https:\/\/domegardens\.co\/"/);
  assert.match(html, /name="robots" content="index, follow"/);
  assert.match(html, /property="og:title"/);
  assert.match(html, /property="og:description"/);
  assert.match(html, /property="og:image"/);
  assert.match(html, /property="og:locale:alternate" content="es_ES"/);
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
  assert.match(html, /property="og:image:width" content="1200"/);
  assert.match(html, /property="og:image:height" content="630"/);
  assert.match(html, /og-image\.png/);
  assert.ok(
    existsSync(join(ROOT, 'public', 'icons', 'og-image.png')),
    'OG image file exists'
  );
  assert.match(html, /rel="manifest"/);
  assert.match(html, /rel="icon"/);
  assert.match(html, /rel="apple-touch-icon"/);
});

test('all three languages are advertised to crawlers', () => {
  assert.match(html, /<link rel="alternate" hreflang="en" href="https:\/\/domegardens\.co\/"/);
  assert.match(html, /<link rel="alternate" hreflang="es" href="https:\/\/domegardens\.co\/\?lang=es"/);
  assert.match(html, /<link rel="alternate" hreflang="pt" href="https:\/\/domegardens\.co\/\?lang=pt"/);
  assert.match(html, /<link rel="alternate" hreflang="x-default" href="https:\/\/domegardens\.co\/"/);
});

test('the JSON-LD graph parses, and its FAQ matches the visible one', () => {
  const m = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(m, 'json-ld block present');
  const graph = JSON.parse(m[1]);
  const types = graph['@graph'].map((n) => n['@type']);
  assert.ok(types.includes('VideoGame'), 'video game schema');
  assert.ok(types.includes('FAQPage'), 'faq schema');
  const faq = graph['@graph'].find((n) => n['@type'] === 'FAQPage');
  const visible = [
    ...html.matchAll(/<summary data-i18n="marketing\.faq\dQ">([^<]+)<\/summary>/g),
  ].map((x) => x[1].trim());
  assert.equal(visible.length, 3, 'three visible questions');
  assert.deepEqual(
    faq.mainEntity.map((q) => q.name),
    visible,
    'rich-result questions must match the page'
  );
  const vg = graph['@graph'].find((n) => n['@type'] === 'VideoGame');
  assert.deepEqual(vg.inLanguage, ['en', 'es', 'pt']);
  assert.equal(vg.isAccessibleForFree, true);
});

test('the landing page is wired for language switching', () => {
  assert.match(html, /id="lang-en"/);
  assert.match(html, /id="lang-es"/);
  assert.match(html, /id="lang-pt"/);
  assert.match(html, /setLang\(code\)/);
  // Returning neighbors and magic links belong to the game, not the page.
  assert.match(html, /params\.get\('auth'\)/);
  assert.match(html, /location\.replace\('\/game'/);
});

test('the landing page points at the open-source home', () => {
  const repo = 'https://github.com/BlakeBarrett/DomeGardens';
  assert.match(html, new RegExp(repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  // the self-host link must reach the README section, not just the repo root
  assert.match(html, new RegExp(repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '#self-hosting'));
  const m = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  const vg = JSON.parse(m[1])['@graph'].find((n) => n['@type'] === 'VideoGame');
  assert.equal(vg.codeRepository, repo);
  assert.match(vg.license, /LICENSE$/);
  // the guide the buttons promise exists in the README
  const readme = read('README.md');
  assert.match(readme, /^## Self-hosting$/m);
  assert.match(readme, /tools\/publish-image\.sh/);
});

test('robots and sitemap point at the canonical domain', () => {
  const robots = read('public/robots.txt');
  assert.match(robots, /User-agent: \*/);
  assert.match(robots, /Sitemap: https:\/\/domegardens\.co\/sitemap\.xml/);
  const xml = read('public/sitemap.xml');
  assert.match(xml, /<loc>https:\/\/domegardens\.co\/<\/loc>/);
  assert.match(xml, /<loc>https:\/\/domegardens\.co\/game<\/loc>/);
  assert.ok(xml.includes('xhtml:link'), 'hreflang alternates in the sitemap');
});