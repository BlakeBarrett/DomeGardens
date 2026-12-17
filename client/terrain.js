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
  samples: 80,
};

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

/** A point along the stream curve, t ∈ [0,1] (west → east). */
export function streamPoint(t) {
  const x = -48 + 96 * t;
  const z = 34 + 5.5 * Math.sin(t * Math.PI * 2.1 + 0.7) + 2.2 * Math.sin(t * Math.PI * 4.7 + 2.1);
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
  // The stream lives around z ∈ [26, 42]; far-away points can't be near it.
  if (z < 18 || z > 50 || Math.abs(x) > 52) return 999;
  let best = Infinity;
  for (const p of streamSamples()) {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < best) best = d;
  }
  return best;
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
  const d = distanceToStream(x, z);
  const margin = STREAM.halfWidth + STREAM.carveMargin;
  if (d < margin) {
    const t = 1 - d / margin;
    h -= STREAM.carveDepth * smooth(t);
  }
  return h;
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
    if (Math.hypot(p.x, p.z) > 40) continue; // walkable only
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
