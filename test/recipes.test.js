import test from 'node:test';
import assert from 'node:assert/strict';
import { RecipeBoard } from '../server/recipes.js';

const T0 = 1_000_000;

function fillSoup(board) {
  // Neighborhood Soup: 3 tomato + 3 wheat from 2 distinct gardens.
  board.contribute(1, 'Maple', 'neighborhood-soup', 'tomato', 3);
  board.contribute(2, 'Juniper', 'neighborhood-soup', 'wheat', 3);
}

test('contribute: accumulates and tracks distinct gardens', () => {
  const b = new RecipeBoard();
  const r1 = b.contribute(1, 'Maple', 'neighborhood-soup', 'tomato', 2);
  assert.equal(r1.ok, true);
  const r2 = b.contribute(2, 'Juniper', 'neighborhood-soup', 'tomato', 1);
  assert.equal(r2.ok, true);
  const p = b.progress('neighborhood-soup');
  assert.equal(p.totals === undefined, true);
  assert.equal(p.ingredients.find((i) => i.crop === 'tomato').have, 3);
  assert.equal(p.gardens, 2);
});

test('cookability requires both ingredients AND distinct gardens (mutual aid)', () => {
  const b = new RecipeBoard();
  // One generous gardener has everything but is a single garden.
  b.contribute(1, 'Solo', 'neighborhood-soup', 'tomato', 3);
  b.contribute(1, 'Solo', 'neighborhood-soup', 'wheat', 3);
  let p = b.progress('neighborhood-soup');
  assert.equal(p.cookable, false, 'one garden must not complete a 2-garden recipe');
  // A second neighbor tips it over — even generously overfilling is allowed,
  // so a full first garden can never deadlock the recipe.
  assert.equal(b.contribute(2, 'Neighbor', 'neighborhood-soup', 'tomato', 1).ok, true);
  assert.equal(b.progress('neighborhood-soup').cookable, true);
});

test('contribute rejects: unknown recipe/crop, bad counts, overfill, not-needed', () => {
  const b = new RecipeBoard();
  assert.equal(b.contribute(1, 'x', 'nope', 'tomato', 1).code, 'unknown-recipe');
  assert.equal(b.contribute(1, 'x', 'neighborhood-soup', 'dragonfruit', 1).code, 'bad-crop');
  assert.equal(b.contribute(1, 'x', 'neighborhood-soup', 'tomato', 0).code, 'bad-count');
  assert.equal(b.contribute(1, 'x', 'neighborhood-soup', 'tomato', 99).code, 'bad-count');
  assert.equal(b.contribute(1, 'x', 'neighborhood-soup', 'carrot', 1).code, 'crop-not-needed');
});

test('withdraw: contributions can be taken back before cooking', () => {
  const b = new RecipeBoard();
  b.contribute(1, 'Maple', 'neighborhood-soup', 'tomato', 2);
  assert.equal(b.withdraw(1, 'neighborhood-soup', 'tomato', 1).count, 1);
  assert.equal(
    b.progress('neighborhood-soup').ingredients.find((i) => i.crop === 'tomato').have,
    1
  );
  // Taking back more than contributed takes only what's there.
  assert.equal(b.withdraw(1, 'neighborhood-soup', 'tomato', 5).count, 1);
  // Gone entirely: the garden count drops.
  assert.equal(b.progress('neighborhood-soup').gardens, 0);
  assert.equal(b.withdraw(1, 'neighborhood-soup', 'tomato', 1).code, 'nothing-contributed');
  // Once cooking starts, contributions are locked in.
  b.contribute(1, 'Maple', 'neighborhood-soup', 'tomato', 3);
  b.contribute(2, 'Juniper', 'neighborhood-soup', 'wheat', 3);
  assert.equal(b.startCook(1, 'Maple', 'neighborhood-soup', T0).ok, true);
  assert.equal(b.withdraw(2, 'neighborhood-soup', 'wheat', 1).code, 'already-cooking');
});

test('cook flow: start when cookable, finishes into cookbook, board resets', () => {
  const b = new RecipeBoard();
  fillSoup(b);
  assert.equal(b.startCook(1, 'Maple', 'neighborhood-soup', T0).ok, true);
  // While cooking, the board is no longer cookable.
  assert.equal(b.startCook(2, 'Juniper', 'neighborhood-soup', T0).code, 'not-cookable');
  // Not finished yet.
  assert.deepEqual(b.finishCooks(T0 + 1000), []);
  // Finished.
  const done = b.finishCooks(T0 + 61_000);
  assert.deepEqual(
    done.map((d) => d.recipeId),
    ['neighborhood-soup']
  );
  assert.equal(b.cookbook.length, 1);
  assert.deepEqual(b.cookbook[0].contributors.sort(), [1, 2]);
  // Board reset: contributions cleared.
  assert.equal(b.progress('neighborhood-soup').gardens, 0);
});

test('startCook refuses when not cookable', () => {
  const b = new RecipeBoard();
  assert.equal(b.startCook(1, 'x', 'neighborhood-soup', T0).code, 'not-cookable');
  assert.equal(b.startCook(1, 'x', 'nope', T0).code, 'unknown-recipe');
});

test('ghost contributors never count toward the garden gate', () => {
  // Seeded or departed ids may leave crops on the board, but only real
  // neighbors (per the validity callback) count as gardens.
  const b = new RecipeBoard({ isContributorValid: (id) => id === 1 || id === 2 });
  b.contribute(99, 'Ghost', 'neighborhood-soup', 'tomato', 3, T0);
  b.contribute(99, 'Ghost', 'neighborhood-soup', 'wheat', 3, T0);
  let p = b.progress('neighborhood-soup', T0 + RecipeBoard.WAIT_RELAX_FULL + 1);
  assert.equal(p.gardens, 0, 'ghost id 99 is not a garden');
  assert.equal(p.cookable, false, 'ghost crops alone never cook, even aged');
  // One real garden: the gate still wants a second neighbor (no relax yet).
  b.contribute(1, 'Maple', 'neighborhood-soup', 'tomato', 1, T0);
  p = b.progress('neighborhood-soup', T0 + 1000);
  assert.equal(p.gardens, 1);
  assert.equal(p.cookable, false);
  // A second real neighbor completes it.
  b.contribute(2, 'Juniper', 'neighborhood-soup', 'wheat', 1, T0);
  assert.equal(b.progress('neighborhood-soup', T0 + 1000).cookable, true);
});

test('allProgress covers every recipe', () => {
  const b = new RecipeBoard();
  const all = b.allProgress();
  assert.ok(all.length >= 3);
  assert.ok(all.every((p) => p && p.recipeId));
});

test('snapshot/load round-trip', () => {
  const b = new RecipeBoard();
  fillSoup(b);
  const b2 = new RecipeBoard();
  b2.load(b.snapshot());
  assert.equal(b2.progress('neighborhood-soup').gardens, 2);
});
