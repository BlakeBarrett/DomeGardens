import { CROP_IDS, isCropId } from '../shared/crops.js';

// The neighborhood commons: anyone can donate, everyone can draw.
// Surplus harvests flow here automatically; the shelf shows the pile growing.

export const COMMONS_SOFT_CAP_PER_CROP = 20;

export class Commons {
  constructor() {
    this.inventory = Object.fromEntries(CROP_IDS.map((c) => [c, 0]));
  }

  donate(crop, count) {
    if (!isCropId(crop)) return { ok: false, code: 'bad-crop' };
    if (!Number.isInteger(count) || count < 1) return { ok: false, code: 'bad-count' };
    this.inventory[crop] = Math.min(COMMONS_SOFT_CAP_PER_CROP, this.inventory[crop] + count);
    return { ok: true };
  }

  take(crop, count) {
    if (!isCropId(crop)) return { ok: false, code: 'bad-crop' };
    if ((this.inventory[crop] || 0) < count) return { ok: false, code: 'not-enough' };
    this.inventory[crop] -= count;
    return { ok: true };
  }

  total() {
    return CROP_IDS.reduce((sum, c) => sum + this.inventory[c], 0);
  }

  snapshot() {
    return { ...this.inventory };
  }

  load(saved) {
    for (const c of CROP_IDS) {
      const n = Number(saved?.[c]);
      this.inventory[c] = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
    }
  }
}

/** How many crates/jars to show on the commons shelf for the current pile. */
export function shelfVisuals(inventory) {
  const total = CROP_IDS.reduce((sum, c) => sum + (inventory[c] || 0), 0);
  return Math.min(12, Math.floor(total / 3));
}
