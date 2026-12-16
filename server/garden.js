import { CROPS, CROP_IDS, STAGE_COUNT, WATER_BONUS, isCropId } from '../shared/crops.js';
import { CELLS_PER_PLOT } from '../shared/protocol.js';

// Garden logic is pure and wall-clock based: no withering, no timers that
// punish absence. Growth completes on its own; watering just sweetens it.

// Growth scale: 1 = real cozy pace. Tests/dev can raise it to see the loop fast.
let growthScale = 1;
export function setGrowthScale(scale) {
  growthScale = Math.max(0.01, Number(scale) || 1);
}
export function getGrowthScale() {
  return growthScale;
}

export function makeCell() {
  return { crop: null, plantedAt: 0, watered: false };
}

export function makePlot(ownerId, x, z) {
  return {
    id: `plot-${ownerId}`,
    ownerId,
    x,
    z,
    cells: Array.from({ length: CELLS_PER_PLOT }, makeCell),
  };
}

/** Remaining growth seconds for a cell at time `now` (ms epoch). 0 when ready.
 *  Watering is baked into plantedAt (it shifts the clock), so this stays simple. */
export function cellRemaining(cell, now) {
  if (!cell.crop) return 0;
  const def = CROPS[cell.crop];
  if (!def) return 0;
  const elapsed = (now - cell.plantedAt) / 1000;
  return Math.max(0, def.growSeconds / growthScale - elapsed);
}

export function cellStage(cell, now) {
  if (!cell.crop) return -1; // empty
  const def = CROPS[cell.crop];
  const elapsed = (now - cell.plantedAt) / 1000;
  const frac = Math.min(1, elapsed / (def.growSeconds / growthScale));
  return Math.min(STAGE_COUNT - 1, Math.floor(frac * STAGE_COUNT));
}

export function plant(plot, cellIndex, cropId, now) {
  if (!Number.isInteger(cellIndex) || cellIndex < 0 || cellIndex >= plot.cells.length)
    return { ok: false, code: 'bad-cell' };
  if (!isCropId(cropId)) return { ok: false, code: 'bad-crop' };
  const cell = plot.cells[cellIndex];
  if (cell.crop) return { ok: false, code: 'cell-busy' };
  cell.crop = cropId;
  cell.plantedAt = now;
  cell.watered = false;
  return { ok: true };
}

export function water(plot, cellIndex, now) {
  if (!Number.isInteger(cellIndex) || cellIndex < 0 || cellIndex >= plot.cells.length)
    return { ok: false, code: 'bad-cell' };
  const cell = plot.cells[cellIndex];
  if (!cell.crop) return { ok: false, code: 'empty-cell' };
  if (cell.watered) return { ok: false, code: 'already-watered' };
  // Watering shaves WATER_BONUS off whatever growth is still remaining:
  // new remaining = remaining * (1 - WATER_BONUS). (plantedAt is ms.)
  const remaining = cellRemaining(cell, now);
  cell.watered = true;
  const def = CROPS[cell.crop];
  cell.plantedAt = now - (def.growSeconds - remaining * (1 - WATER_BONUS)) * 1000;
  return { ok: true };
}

export function harvest(plot, cellIndex, now) {
  if (!Number.isInteger(cellIndex) || cellIndex < 0 || cellIndex >= plot.cells.length)
    return { ok: false, code: 'bad-cell' };
  const cell = plot.cells[cellIndex];
  if (!cell.crop) return { ok: false, code: 'empty-cell' };
  if (cellRemaining(cell, now) > 0) return { ok: false, code: 'not-ready' };
  const crop = cell.crop;
  const amount = CROPS[crop].yield;
  plot.cells[cellIndex] = makeCell();
  return { ok: true, crop, amount };
}

/**
 * Split a harvest into what the gardener keeps and what flows automatically
 * to the commons once their soft cap for that crop is reached. Sharing surplus
 * is structural — but the kept amount is always enough to matter.
 */
export function splitHarvest(inventory, crop, amount, softCap = 6) {
  const held = inventory[crop] || 0;
  const room = Math.max(0, softCap - held);
  const kept = Math.min(amount, room);
  const toCommons = amount - kept;
  inventory[crop] = held + kept;
  return { kept, toCommons };
}

export function emptyInventory() {
  return Object.fromEntries(CROP_IDS.map((c) => [c, 0]));
}
