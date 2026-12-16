// Client-side growth math, mirroring server/garden.js. The server stays
// authoritative (it validates harvests); this is only for smooth visuals.

import { CROPS, STAGE_COUNT } from '../shared/crops.js';

export function cellStage(cell, now, growthScale = 1) {
  if (!cell || !cell.crop) return -1;
  const def = CROPS[cell.crop];
  const total = def.growSeconds / (growthScale || 1);
  const elapsed = (now - cell.plantedAt) / 1000;
  const frac = Math.min(1, Math.max(0, elapsed / total));
  return Math.min(STAGE_COUNT - 1, Math.floor(frac * STAGE_COUNT));
}

export function cellReady(cell, now, growthScale = 1) {
  return cellStage(cell, now, growthScale) === 3;
}
