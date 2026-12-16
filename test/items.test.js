import test from 'node:test';
import assert from 'node:assert/strict';
import {
  makeItems,
  starterKit,
  takeRationSeed,
  borrowTool,
  consumeSeed,
  hasTool,
  gainSeed,
  refreshRation,
  itemsLoad,
  itemsSnapshot,
  needsStarterKit,
  DAILY_SEED_RATION,
} from '../server/items.js';
import { CROP_IDS } from '../shared/crops.js';

const DAY = 24 * 3600 * 1000;
const T0 = Date.UTC(2026, 11, 16, 12, 0, 0);

test('starterKit welcomes new neighbors', () => {
  const items = starterKit(makeItems());
  assert.equal(items.seeds.herb, 2);
  assert.equal(items.tools.can, 1);
  assert.equal(items.tools.shovel, 1);
});

test('ration: DAILY_SEED_RATION per crop per day, resets next day', () => {
  const items = makeItems();
  for (let i = 0; i < DAILY_SEED_RATION; i++) {
    assert.equal(takeRationSeed(items, 'tomato', T0).ok, true);
  }
  assert.equal(takeRationSeed(items, 'tomato', T0).code, 'ration-empty');
  assert.equal(items.seeds.tomato, DAILY_SEED_RATION);
  // Other crops unaffected.
  assert.equal(takeRationSeed(items, 'wheat', T0).ok, true);
  // Next day: fresh ration.
  assert.equal(takeRationSeed(items, 'tomato', T0 + DAY).ok, true);
  assert.equal(items.seeds.tomato, DAILY_SEED_RATION + 1);
});

test('ration rejects bad crops', () => {
  const items = makeItems();
  assert.equal(takeRationSeed(items, 'dragonfruit', T0).code, 'bad-crop');
});

test('borrowTool: free when missing, refused when held', () => {
  const items = makeItems();
  assert.equal(borrowTool(items, 'can').ok, true);
  assert.equal(borrowTool(items, 'can').code, 'already-have');
  assert.equal(borrowTool(items, 'rake').code, 'bad-tool');
  assert.equal(hasTool(items, 'shovel'), false);
});

test('consumeSeed gates planting; gainSeed returns harvest seeds', () => {
  const items = makeItems();
  assert.equal(consumeSeed(items, 'herb'), false);
  gainSeed(items, 'herb', 2);
  assert.equal(consumeSeed(items, 'herb'), true);
  assert.equal(consumeSeed(items, 'herb'), true); // 2 seeds -> both plantings work
  assert.equal(consumeSeed(items, 'herb'), false);
});

test('refreshRation rolls over on a new day only', () => {
  const items = makeItems();
  refreshRation(items, T0);
  takeRationSeed(items, 'carrot', T0);
  refreshRation(items, T0 + 3600 * 1000); // same day
  assert.equal(items.rationTaken.carrot, 1);
  refreshRation(items, T0 + DAY); // new day
  assert.equal(items.rationTaken.carrot, 0);
});

test('needsStarterKit: only for kitless, empty-handed neighbors', () => {
  assert.equal(needsStarterKit(makeItems()), true);
  const kitted = starterKit(makeItems());
  assert.equal(needsStarterKit(kitted), false);
  // Emptied out but already kitted: no repeat gift.
  kitted.seeds = Object.fromEntries(CROP_IDS.map((c) => [c, 0]));
  kitted.tools = { can: 0, shovel: 0 };
  assert.equal(needsStarterKit(kitted), false);
  // Someone holding a single seed doesn't need one.
  const almost = makeItems();
  almost.seeds.wheat = 1;
  assert.equal(needsStarterKit(almost), false);
});

test('snapshot/load round-trip sanitizes', () => {
  const items = starterKit(makeItems());
  gainSeed(items, 'pumpkin', 3);
  const loaded = itemsLoad(JSON.parse(JSON.stringify(itemsSnapshot(items))));
  assert.deepEqual(loaded.seeds, items.seeds);
  assert.deepEqual(loaded.tools, items.tools);
  const junk = itemsLoad({ seeds: { herb: 'x' }, tools: { can: -2 } });
  assert.equal(junk.seeds.herb, 0);
  assert.equal(junk.tools.can, 0);
});
