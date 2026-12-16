import { CROP_IDS, isCropId } from '../shared/crops.js';
import { DAILY_SEED_RATION } from '../shared/protocol.js';

// Shed economy: seeds, a watering can, a shovel. Cozy rules —
// - Every neighbor starts with a starter kit (the shed welcomes you).
// - The shed gives a daily ration of seeds: free, never rationed by urgency.
// - Tools are *borrowed*: if you're missing one, the shed lends it, always.
// - Harvests return a seed of the crop, so gardens self-seed over time.
// - Neighbors can gift any of it.

export { DAILY_SEED_RATION };
export const TOOLS = ['can', 'shovel'];
export const TOOL_NAMES = { can: 'Watering can', shovel: 'Shovel' };

export function todayKey(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

export function makeItems() {
  return {
    seeds: Object.fromEntries(CROP_IDS.map((c) => [c, 0])),
    tools: { can: 0, shovel: 0 },
    rationDay: null,
    rationTaken: Object.fromEntries(CROP_IDS.map((c) => [c, 0])),
    kitted: false,
  };
}

export function starterKit(items) {
  for (const c of CROP_IDS) items.seeds[c] = 2;
  items.tools.can = 1;
  items.tools.shovel = 1;
  items.kitted = true;
  return items;
}

/** True when a neighbor has nothing to garden with and never got a kit —
 *  e.g. players who joined before the shed existed. They get one, once. */
export function needsStarterKit(items) {
  if (items.kitted) return false;
  const hasSeed = CROP_IDS.some((c) => (items.seeds[c] || 0) > 0);
  return !hasSeed && !items.tools.can && !items.tools.shovel;
}

/** Roll the daily seed ration over if it's a new day. */
export function refreshRation(items, now = Date.now()) {
  const day = todayKey(now);
  if (items.rationDay !== day) {
    items.rationDay = day;
    items.rationTaken = Object.fromEntries(CROP_IDS.map((c) => [c, 0]));
  }
}

/** Take one seed of a crop from the daily shed ration. */
export function takeRationSeed(items, crop, now = Date.now()) {
  if (!isCropId(crop)) return { ok: false, code: 'bad-crop' };
  refreshRation(items, now);
  if (items.rationTaken[crop] >= DAILY_SEED_RATION)
    return { ok: false, code: 'ration-empty', remaining: 0 };
  items.rationTaken[crop] += 1;
  items.seeds[crop] += 1;
  return { ok: true, remaining: DAILY_SEED_RATION - items.rationTaken[crop] };
}

/** Borrow a tool: free whenever you're missing it (the shed trusts you). */
export function borrowTool(items, tool) {
  if (!TOOLS.includes(tool)) return { ok: false, code: 'bad-tool' };
  if (items.tools[tool] > 0) return { ok: false, code: 'already-have' };
  items.tools[tool] = 1;
  return { ok: true };
}

export function consumeSeed(items, crop) {
  if ((items.seeds[crop] || 0) < 1) return false;
  items.seeds[crop] -= 1;
  return true;
}

export function hasTool(items, tool) {
  return (items.tools[tool] || 0) > 0;
}

export function gainSeed(items, crop, n = 1) {
  if (!isCropId(crop)) return;
  items.seeds[crop] = (items.seeds[crop] || 0) + n;
}

export function gainTool(items, tool) {
  if (!TOOLS.includes(tool)) return;
  items.tools[tool] += 1;
}

export function itemsSnapshot(items) {
  return JSON.parse(JSON.stringify(items));
}

export function itemsLoad(saved) {
  const fresh = makeItems();
  if (!saved || typeof saved !== 'object') return fresh;
  for (const c of CROP_IDS) {
    const n = Number(saved.seeds?.[c]);
    fresh.seeds[c] = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  }
  for (const t of TOOLS) {
    const n = Number(saved.tools?.[t]);
    fresh.tools[t] = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  }
  fresh.rationDay = typeof saved.rationDay === 'string' ? saved.rationDay : null;
  fresh.kitted = saved.kitted === true;
  for (const c of CROP_IDS) {
    const n = Number(saved.rationTaken?.[c]);
    fresh.rationTaken[c] = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  }
  return fresh;
}
