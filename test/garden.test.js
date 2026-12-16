import test from 'node:test';
import assert from 'node:assert/strict';
import {
  makePlot,
  makeCell,
  plant,
  water,
  harvest,
  cellStage,
  cellRemaining,
  splitHarvest,
  emptyInventory,
} from '../server/garden.js';
import { CROPS } from '../shared/crops.js';

const T0 = 1_000_000;

test('plant: valid crop occupies a cell', () => {
  const plot = makePlot(1, 0, 0);
  const res = plant(plot, 0, 'tomato', T0);
  assert.equal(res.ok, true);
  assert.equal(plot.cells[0].crop, 'tomato');
});

test('plant: rejects bad crop, bad cell, occupied cell', () => {
  const plot = makePlot(1, 0, 0);
  assert.equal(plant(plot, 0, 'dragonfruit', T0).code, 'bad-crop');
  assert.equal(plant(plot, 99, 'tomato', T0).code, 'bad-cell');
  assert.equal(plant(plot, -1, 'tomato', T0).code, 'bad-cell');
  plant(plot, 0, 'tomato', T0);
  assert.equal(plant(plot, 0, 'carrot', T0).code, 'cell-busy');
});

test('growth: stage advances with wall clock and never withers', () => {
  const plot = makePlot(1, 0, 0);
  plant(plot, 0, 'herb', T0);
  assert.equal(cellStage(plot.cells[0], T0), 0);
  assert.equal(cellStage(plot.cells[0], T0 + CROPS.herb.growSeconds * 1000 + 1000), 3);
  // Long after ready: still ready, never dies.
  assert.equal(cellStage(plot.cells[0], T0 + 10 * 24 * 3600 * 1000), 3);
  assert.equal(cellRemaining(plot.cells[0], T0 + 10 * 24 * 3600 * 1000), 0);
});

test('water: shaves 25% off remaining growth, once', () => {
  const plot = makePlot(1, 0, 0);
  plant(plot, 0, 'wheat', T0); // 75s
  const at = T0 + 10_000; // 10s elapsed, 65s remaining
  const res = water(plot, 0, at);
  assert.equal(res.ok, true);
  const remaining = cellRemaining(plot.cells[0], at);
  assert.ok(Math.abs(remaining - 65 * 0.75) < 0.001, `remaining=${remaining}`);
  // Watering again is refused, and never moves growth backwards.
  assert.equal(water(plot, 0, at).code, 'already-watered');
});

test('water: on empty cell is refused', () => {
  const plot = makePlot(1, 0, 0);
  assert.equal(water(plot, 0, T0).code, 'empty-cell');
});

test('harvest: only when ready; yields crop and resets cell', () => {
  const plot = makePlot(1, 0, 0);
  plant(plot, 0, 'pumpkin', T0);
  assert.equal(harvest(plot, 0, T0).code, 'not-ready');
  assert.equal(harvest(plot, 0, T0 + CROPS.pumpkin.growSeconds * 1000).ok, true);
  const res = harvest(plot, 0, T0 + CROPS.pumpkin.growSeconds * 1000 + 1);
  assert.equal(res.code, 'empty-cell');
  const plot2 = makePlot(2, 0, 0);
  plant(plot2, 1, 'pumpkin', T0);
  const out = harvest(plot2, 1, T0 + CROPS.pumpkin.growSeconds * 1000 + 1);
  assert.equal(out.crop, 'pumpkin');
  assert.equal(out.amount, CROPS.pumpkin.yield);
});

test('splitHarvest: keeps up to soft cap, surplus flows to commons', () => {
  const inv = emptyInventory();
  let split = splitHarvest(inv, 'tomato', 2, 6);
  assert.deepEqual(split, { kept: 2, toCommons: 0 });
  assert.equal(inv.tomato, 2);
  split = splitHarvest(inv, 'tomato', 2, 6); // 4 held, room for 2
  assert.deepEqual(split, { kept: 2, toCommons: 0 });
  split = splitHarvest(inv, 'tomato', 4, 6); // 4 held, room for 2
  assert.deepEqual(split, { kept: 2, toCommons: 2 });
  assert.equal(inv.tomato, 6);
  split = splitHarvest(inv, 'tomato', 3, 6); // cap reached, all surplus flows
  assert.deepEqual(split, { kept: 0, toCommons: 3 });
  assert.equal(inv.tomato, 6);
});

test('makeCell/makePlot shape', () => {
  const cell = makeCell();
  assert.equal(cell.crop, null);
  const plot = makePlot(7, 3, 4);
  assert.equal(plot.id, 'plot-7');
  assert.equal(plot.cells.length, 6);
});
