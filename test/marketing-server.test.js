import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// The marketing page must ship in the requested language server-side:
// ?lang=es gets <html lang="es"> + Spanish strings (crawlers and link
// previews never see JS), and Accept-Language es works when no param.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8967; // throwaway port for the render check
const DATA_DIR = join('/tmp', 'dg-marketing-server-test');

const { pickLang, renderMarketing } = await import('../server/marketing.js');
const html = readFileSync(join(ROOT, 'client', 'marketing.html'), 'utf8');

test('pickLang honors ?lang, then Accept-Language, then english', () => {
  const u = (q) => new URL('http://x/' + q);
  assert.equal(pickLang(u('?lang=es')), 'es');
  assert.equal(pickLang(u('?lang=en')), 'en');
  assert.equal(pickLang(u('?lang=fr')), 'en');
  assert.equal(pickLang(u(''), { 'accept-language': 'es-ES,es;q=0.9,en;q=0.8' }), 'es');
  assert.equal(pickLang(u(''), { 'accept-language': 'en-US' }), 'en');
  assert.equal(pickLang(u('')), 'en');
  // The param beats the header.
  assert.equal(pickLang(u('?lang=en'), { 'accept-language': 'es' }), 'en');
});

test('renderMarketing swaps lang, head tags, and data-i18n text', () => {
  const es = renderMarketing(html, 'es');
  assert.match(es, /<html lang="es">/);
  assert.ok(es.includes('Entrar a pasear'), 'CTA is Spanish');
  assert.ok(!es.includes('>Wander in<'), 'no English CTA left');
  assert.ok(es.includes('Los bushels se ganan compartiendo'), 'market copy reads written-es, not a leak');
  assert.match(es, /property="og:locale" content="es_ES"/);
  const en = renderMarketing(html, 'en');
  assert.match(en, /<html lang="en">/);
  assert.ok(en.includes('Wander in'));
  // The structured data and hreflang block survive the swap.
  assert.match(es, /application\/ld\+json/);
  assert.match(es, /hreflang="es"/);
});

test('the served / renders spanish for ?lang=es', async (t) => {
  const { rmSync } = await import('node:fs');
  rmSync(DATA_DIR, { recursive: true, force: true });
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), DATA_DIR, BOTS: '0' },
    stdio: 'ignore',
  });
  t.after(() => {
    child.kill('SIGKILL');
    rmSync(DATA_DIR, { recursive: true, force: true });
  });
  // Wait for the server to come up.
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/health`);
      if (r.ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  const es = await fetch(`http://127.0.0.1:${PORT}/?lang=es`);
  const esBody = await es.text();
  assert.match(esBody, /<html lang="es">/);
  assert.ok(esBody.includes('Entrar a pasear'));
  const header = await fetch(`http://127.0.0.1:${PORT}/`, {
    headers: { 'accept-language': 'es' },
  });
  assert.match(await header.text(), /<html lang="es">/);
  const en = await fetch(`http://127.0.0.1:${PORT}/`);
  assert.match(await en.text(), /<html lang="en">/);
});

test('JSON-LD follows the page language, built from the same dictionary', () => {
  const grab = (out) =>
    JSON.parse(out.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const es = grab(renderMarketing(html, 'es'));
  const esFaq = es['@graph'].find((g) => g['@type'] === 'FAQPage');
  const esNames = esFaq.mainEntity.map((q) => q.name).join(' ');
  assert.ok(!esNames.includes('What is a dome garden'), 'no English FAQ on the Spanish page');
  assert.ok(esNames.includes('¿Qué es un dome garden, de verdad?'), 'Spanish FAQ present');
  const esGame = es['@graph'].find((g) => g['@type'] === 'VideoGame');
  assert.ok(esGame.description.startsWith('Dome Gardens es un juego'), 'Spanish description');
  assert.equal(esGame.image, 'https://domegardens.co/public/icons/og-image.png');
  const en = grab(renderMarketing(html, 'en'));
  const enFaq = en['@graph'].find((g) => g['@type'] === 'FAQPage');
  assert.ok(
    enFaq.mainEntity.some((q) => q.name === 'What is a dome garden, really?'),
    'English FAQ intact'
  );
});
