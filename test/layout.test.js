// UI aspect-ratio tests: the HUD must stay usable and un-overlapped across
// the phone/tablet/desktop shapes players actually bring. Sizes cover
// 18:9, 16:9, 4:3 and 3:2 (both orientations), plus the real Samsung S25+
// CSS-pixel viewport that started this work.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeLayout,
  rectsFor,
  overlapArea,
  COMPACT_MAX_WIDTH,
  COMPACT_MAX_HEIGHT,
  GEO,
} from '../client/layout.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CSS = fs.readFileSync(path.join(__dirname, '..', 'client', 'style.css'), 'utf8');

// [label, width, height]
const VIEWPORTS = [
  ['18:9 landscape (phone)', 960, 480],
  ['18:9 portrait (phone)', 480, 960],
  ['19.5:9 landscape (S25+)', 1040, 480],
  ['19.5:9 portrait (S25+)', 480, 1040],
  ['16:9 landscape (laptop)', 1280, 720],
  ['16:9 landscape (phone)', 854, 480],
  ['16:9 portrait', 720, 1280],
  ['4:3 landscape (tablet)', 1024, 768],
  ['4:3 portrait (tablet)', 768, 1024],
  ['4:3 small (netbook)', 800, 600],
  ['3:2 landscape (surface)', 1536, 1024],
  ['3:2 portrait', 1024, 1536],
  ['3:2 small', 960, 640],
];

const EXPECT_COMPACT = (w, h) => w < COMPACT_MAX_WIDTH || h < COMPACT_MAX_HEIGHT;

for (const [label, w, h] of VIEWPORTS) {
  test(`${label} (${w}x${h}): layout decision is correct`, () => {
    assert.equal(computeLayout(w, h).compact, EXPECT_COMPACT(w, h));
  });

  test(`${label} (${w}x${h}): HUD elements never overlap`, () => {
    const r = rectsFor(w, h);
    const names = Object.keys(r).filter((k) => r[k]);
    for (let i = 0; i < names.length; i++) {
      for (let j = i + 1; j < names.length; j++) {
        const area = overlapArea(r[names[i]], r[names[j]]);
        assert.equal(area, 0, `${names[i]} overlaps ${names[j]} by ${area}px²`);
      }
    }
  });

  test(`${label} (${w}x${h}): everything is on-screen`, () => {
    const r = rectsFor(w, h);
    for (const [name, rect] of Object.entries(r)) {
      if (!rect) continue;
      assert.ok(rect.x >= 0, `${name} starts left of the viewport`);
      assert.ok(rect.y >= 0, `${name} starts above the viewport`);
      assert.ok(rect.x + rect.w <= w + 0.01, `${name} extends past the right edge`);
      assert.ok(rect.y + rect.h <= h + 0.01, `${name} extends past the bottom edge`);
    }
  });

  test(`${label} (${w}x${h}): touch targets are finger-sized`, () => {
    const r = rectsFor(w, h);
    if (!EXPECT_COMPACT(w, h)) return; // desktop uses a mouse
    assert.ok(r.walkpad.w >= GEO.minTouch && r.walkpad.h >= GEO.minTouch, 'walk pad too small');
    assert.ok(
      r.chatToggle.w >= GEO.minTouch && r.chatToggle.h >= GEO.minTouch,
      'chat toggle too small'
    );
    assert.ok(r.actionBar.h >= GEO.minTouch, 'action bar row too short to tap');
    assert.ok(r.actionBar.w >= 200, 'action bar unusably narrow');
  });
}

test('compact CSS actually restyles the HUD (style.css stays in sync)', () => {
  // The tests above prove the *numbers*; these prove the CSS implements them.
  for (const selector of [
    'body.compact #action-bar',
    'body.compact #walkpad',
    'body.compact #chat-area',
    'body.compact #inventory-bar',
    'body.compact .toast',
    'body.compact .sheet',
    'body.compact .btn-lbl',
  ]) {
    assert.ok(CSS.includes(selector), `style.css is missing a rule for ${selector}`);
  }
  // Icon-only labels in compact mode.
  assert.match(CSS, /body\.compact \.btn-lbl\s*{\s*display:\s*none/s);
  // Touch scrolling must work inside sheets (the pronoun-chip bug).
  assert.match(CSS, /touch-action:\s*pan-y/);
  assert.ok(
    !/html,\s*body\s*{[^}]*touch-action:\s*none/s.test(CSS),
    'body still disables touch-action'
  );
  assert.match(CSS, /#scene\s*{[^}]*touch-action:\s*none/s, 'canvas must keep touch-action:none');
  // Compact walk pad sits above the action bar row.
  assert.match(CSS, /body\.compact #walkpad\s*{[^}]*bottom:/s);
});

test('GEO constants match the documented compact geometry', () => {
  assert.equal(GEO.walkpadSize, 96);
  assert.equal(GEO.actionBarHeight, 106); // two wrapped 44px rows + gaps
  assert.equal(GEO.chatToggleSize, 44);
  assert.ok(GEO.minTouch >= 44, 'WCAG-ish minimum touch target');
});
