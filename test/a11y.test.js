import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// Cheap structural checks for the accessibility pass (2026-12 review):
// the toast must announce itself, and the game must not block pinch-zoom.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const html = read('client/index.html');
const css = read('client/style.css');

test('the notice toast is a polite live region', () => {
  assert.match(html, /id="notice-toast"[^>]*role="status"/);
  assert.match(html, /id="notice-toast"[^>]*aria-live="polite"/);
});

test('the game viewport allows pinch-zoom', () => {
  const m = html.match(/name="viewport"\s+content="([^"]+)"/);
  assert.ok(m, 'viewport meta present');
  assert.doesNotMatch(m[1], /user-scalable=no/);
  assert.doesNotMatch(m[1], /maximum-scale/);
});

test('the game css gates its infinite animations behind reduced motion', () => {
  const start = css.indexOf('@media (prefers-reduced-motion: reduce)');
  assert.notEqual(start, -1, 'reduced-motion block present');
  const gate = css.slice(start, css.indexOf('}', css.indexOf('}', start + 40) + 1));
  assert.match(gate, /#feast-banner/);
  assert.match(gate, /\.cook-btn\.cook-ready/);
});

test('confetti is skipped under reduced motion', () => {
  const ui = read('client/ui.js');
  const celebrate = ui.slice(ui.indexOf('celebrate(text)'));
  assert.match(celebrate.slice(0, 800), /prefers-reduced-motion/);
});