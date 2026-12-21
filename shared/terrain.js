// Terrain: gentle hills around the neighborhood + a stream winding through
// them, with fishing spots along its banks.
//
// Design rules (cozy-first):
//   - The living area (plots, commons, plaza — r < 30) is perfectly flat, so
//     gameplay coordinates never change. Hills rise beyond it.
//   - The stream stays outside the plot rings, carving a shallow valley;
//     its water sits at a fixed level, terrain dips below it.
//   - Everything here is pure math: deterministic, no DOM, unit-testable.

export const WORLD_FLAT_RADIUS = 30; // inside this: y = 0 (mostly — see stream)
export const STREAM = {
  halfWidth: 2.6,
  carveMargin: 3.0, // valley widening beyond the water's edge
  carveDepth: 1.5,
  waterY: -0.25,
  samples: 110,
};
// The river ends in a small lake to the east — boats borrow from its shore.
export const LAKE = { x: 52, z: 50, radius: 8.5, depth: 2.6 };

// Deterministic value noise (no dependencies, stable across reloads).
function hash2(ix, iz) {
  let h = (ix * 374761393 + iz * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function smooth(t) {
  return t * t * (3 - 2 * t);
}
function valueNoise(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smooth(x - ix);
  const fz = smooth(z - iz);
  const v00 = hash2(ix, iz);
  const v10 = hash2(ix + 1, iz);
  const v01 = hash2(ix, iz + 1);
  const v11 = hash2(ix + 1, iz + 1);
  return (v00 * (1 - fx) + v10 * fx) * (1 - fz) + (v01 * (1 - fx) + v11 * fx) * fz;
}

/** A point along the stream curve, t ∈ [0,1] (west → east). The river runs
 *  north of the village now — long enough to feel like a journey, and its
 *  domes never hover over it. */
export function streamPoint(t) {
  const x = -56 + 112 * t;
  const z = 50 + 5 * Math.sin(t * Math.PI * 2.1 + 0.7) + 2 * Math.sin(t * Math.PI * 4.7 + 2.1);
  return { x, z };
}

let cachedSamples = null;
function streamSamples() {
  if (!cachedSamples) {
    cachedSamples = [];
    for (let i = 0; i <= STREAM.samples; i++) {
      cachedSamples.push(streamPoint(i / STREAM.samples));
    }
  }
  return cachedSamples;
}

/** Distance from (x,z) to the stream's centerline. */
export function distanceToStream(x, z) {
  // The stream lives around z ∈ [43, 57]; far-away points can't be near it.
  if (z < 36 || z > 66 || Math.abs(x) > 62) return 999;
  let best = Infinity;
  for (const p of streamSamples()) {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < best) best = d;
  }
  return best;
}

/** Distance from (x,z) to the lake's shore (0 = on the water). */
export function distanceToLake(x, z) {
  return Math.max(0, Math.hypot(x - LAKE.x, z - LAKE.z) - LAKE.radius);
}

/** Nearest open water: the river or the lake. Everything walkable-avoidant
 *  (bots, trees, village planning) steers by this. */
export function distanceToWater(x, z) {
  return Math.min(distanceToStream(x, z), distanceToLake(x, z));
}

/** Terrain height at (x, z): flat neighborhood, rolling hills, stream valley. */
export function heightAt(x, z) {
  const r = Math.hypot(x, z);
  let h = 0;
  if (r > WORLD_FLAT_RADIUS) {
    const rise = r - WORLD_FLAT_RADIUS;
    const n = valueNoise(x * 0.07 + 13.7, z * 0.07 + 7.3); // 0..1
    h = Math.min(2.6, rise * 0.13 * (0.55 + 0.9 * n));
  }
  // Terrain meets the water below the surface (QA 2026-12-21: the old
  // waterY-0.05 anchor put the waterline at d≈2.87 inside a ~2.85-deep V,
  // so the river read as a thin strip at the bottom of a slope). Anchoring
  // at waterY-0.45 climbs the waterline out to d≈3.34 — a visible ribbon.
  const shore = STREAM.waterY - 0.45;
  const d = distanceToStream(x, z);
  const margin = STREAM.halfWidth + STREAM.carveMargin;
  if (d < margin) {
    const t = 1 - d / margin;
    h -= STREAM.carveDepth * smooth(t);
    // The river winds through hills up to 2.6 tall, and the carve alone can
    // leave the bed above the waterline out here — the river then reads as
    // dried up: a thin strip of water in a dry ditch. Pin the bed below the
    // water across the water's half-width (deepest at the centerline,
    // meeting the waterline at the water's edge), and let the banks rise
    // smoothly from the shore to the carved hills at the margin.
    const wet = STREAM.halfWidth;
    if (d <= wet) {
      const k = smooth(d / wet);
      h = STREAM.waterY - 0.45 + (shore - (STREAM.waterY - 0.45)) * k;
    } else {
      const k = smooth((d - wet) / (margin - wet));
      h = shore + (h - shore) * k;
    }
  }
  // The lake: a gentle bowl under the waterline.
  const lakeMargin = LAKE.radius + 4.5; // a wide, cozy rim above the water
  const dl = Math.hypot(x - LAKE.x, z - LAKE.z);
  if (dl < lakeMargin) {
    const t = 1 - dl / lakeMargin;
    h -= LAKE.depth * smooth(t);
    // Same story as the river: the hills lift the ground around the lake,
    // so the bowl alone leaves the floor above the waterline and the lake
    // reads as an empty hole. Pin the floor under the water across the
    // whole water disc (the client draws it out to radius + 0.6); the rim
    // rises from the shore to the hills.
    const wet = LAKE.radius + 0.6;
    if (dl <= wet) {
      const k = smooth(dl / wet);
      h = STREAM.waterY - 0.75 + (shore - (STREAM.waterY - 0.75)) * k;
    } else {
      const k = smooth((dl - wet) / (lakeMargin - wet));
      h = shore + (h - shore) * k;
    }
  }
  return h;
}

/**
 * The cozy tree ring: deterministic positions on the hills, shared by the
 * client (which draws them) and the bots (which walk around them).
 */
export function treeSpots() {
  const spots = [];
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + (i % 3) * 0.2;
    const r = 34 + (i % 4) * 4;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (distanceToWater(x, z) < 6) continue; // leave the banks open
    spots.push({ x, z });
  }
  return spots;
}

/**
 * Fishing spots: walkable points along the stream, spaced apart, with the
 * bank tangent for orienting the dock. Scans the curve and greedily keeps
 * points inside the world with room between them.
 */
export function fishingSpots(maxSpots = 4) {
  const candidates = [];
  for (let i = 5; i <= 95; i++) {
    const t = i / 100;
    const p = streamPoint(t);
    if (Math.hypot(p.x, p.z) > 72) continue; // walkable only
    candidates.push({ t, ...p });
  }
  const spots = [];
  for (const c of candidates) {
    if (spots.length >= maxSpots) break;
    if (spots.some((s) => Math.hypot(s.x - c.x, s.z - c.z) < 12)) continue;
    const ahead = streamPoint(Math.min(1, c.t + 0.01));
    const behind = streamPoint(Math.max(0, c.t - 0.01));
    spots.push({
      x: c.x,
      z: c.z,
      tangent: Math.atan2(ahead.z - behind.z, ahead.x - behind.x),
    });
  }
  return spots;
}
