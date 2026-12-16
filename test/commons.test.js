import test from 'node:test';
import assert from 'node:assert/strict';
import { Commons, shelfVisuals, COMMONS_SOFT_CAP_PER_CROP } from '../server/commons.js';

test('donate and take', () => {
  const c = new Commons();
  assert.equal(c.donate('tomato', 3).ok, true);
  assert.equal(c.inventory.tomato, 3);
  assert.equal(c.take('tomato', 2).ok, true);
  assert.equal(c.inventory.tomato, 1);
  assert.equal(c.take('tomato', 5).code, 'not-enough');
});

test('donate rejects bad crop/count', () => {
  const c = new Commons();
  assert.equal(c.donate('dragonfruit', 1).code, 'bad-crop');
  assert.equal(c.donate('tomato', 0).code, 'bad-count');
  assert.equal(c.donate('tomato', 1.5).code, 'bad-count');
});

test('commons has a soft cap per crop', () => {
  const c = new Commons();
  c.donate('wheat', COMMONS_SOFT_CAP_PER_CROP + 10);
  assert.equal(c.inventory.wheat, COMMONS_SOFT_CAP_PER_CROP);
});

test('shelfVisuals grows with the pile, capped', () => {
  const c = new Commons();
  assert.equal(shelfVisuals(c.snapshot()), 0);
  c.donate('carrot', 6);
  assert.equal(shelfVisuals(c.snapshot()), 2);
  c.donate('carrot', 100); // capped at 20 for this crop
  assert.equal(c.inventory.carrot, 20);
  assert.equal(shelfVisuals(c.snapshot()), 6);
  // A big mixed pile hits the visual cap.
  const c2 = new Commons();
  for (const crop of ['carrot', 'wheat', 'tomato', 'herb', 'pumpkin']) c2.donate(crop, 20);
  assert.equal(shelfVisuals(c2.snapshot()), 12);
});

test('load clamps garbage to sane numbers', () => {
  const c = new Commons();
  c.load({ tomato: -5, carrot: 'x', pumpkin: 3.7 });
  assert.equal(c.inventory.tomato, 0);
  assert.equal(c.inventory.carrot, 0);
  assert.equal(c.inventory.pumpkin, 3);
});

test('total counts everything', () => {
  const c = new Commons();
  c.donate('tomato', 2);
  c.donate('herb', 3);
  assert.equal(c.total(), 5);
});
