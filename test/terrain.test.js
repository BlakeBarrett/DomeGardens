import test from 'node:test';
import assert from 'node:assert/strict';
import {
  heightAt,
  distanceToStream,
  streamPoint,
  fishingSpots,
  WORLD_FLAT_RADIUS,
  STREAM,
} from '../shared/terrain.js';
import {
  FISH,
  TOTAL_WEIGHT,
  rollFish,
  biteTiming,
  isFishId,
  fishByName,
} from '../shared/fishing.js';

test('the living area is flat', () => {
  // Well inside the flat radius: no hills, no stream carve.
  for (const [x, z] of [
    [0, 0],
    [15, 0],
    [0, 15],
    [-12, 12],
    [20, -5],
  ]) {
    assert.equal(heightAt(x, z), 0, `expected flat at ${x},${z}`);
  }
});

test('hills rise beyond the flat radius and stay bounded', () => {
  let maxH = 0;
  for (let r = WORLD_FLAT_RADIUS + 1; r <= 50; r += 1) {
    for (let a = 0; a < 12; a++) {
      const x = Math.cos((a / 12) * Math.PI * 2) * r;
      const z = Math.sin((a / 12) * Math.PI * 2) * r;
      const h = heightAt(x, z);
      maxH = Math.max(maxH, h);
      assert.ok(
        h <= STREAM.carveDepth + 2.6,
        `hill runaway at ${x.toFixed(0)},${z.toFixed(0)}: ${h}`
      );
    }
  }
  assert.ok(maxH > 0.5, 'hills should actually rise somewhere');
});

test('the stream carves a valley below the water line', () => {
  const mid = streamPoint(0.5);
  const h = heightAt(mid.x, mid.z);
  assert.ok(h < STREAM.waterY, `stream bed should dip below water (${h} vs ${STREAM.waterY})`);
  // Far from the stream, no carve.
  assert.ok(Math.abs(distanceToStream(0, 0)) > STREAM.halfWidth + STREAM.carveMargin);
});

test('stream stays outside the plot rings', () => {
  for (let i = 0; i <= 40; i++) {
    const p = streamPoint(i / 40);
    const r = Math.hypot(p.x, p.z);
    assert.ok(r > 24, `stream strays into plots at t=${i / 40} (r=${r.toFixed(1)})`);
  }
});

test('fishing spots: walkable, on the stream, spaced apart', () => {
  const spots = fishingSpots();
  assert.ok(spots.length >= 3, 'need at least three fishing spots');
  for (const s of spots) {
    assert.ok(Math.hypot(s.x, s.z) < 44, 'spot must be walkable');
    assert.ok(distanceToStream(s.x, s.z) < 3, 'spot must sit on the stream');
  }
  for (let i = 0; i < spots.length; i++) {
    for (let j = i + 1; j < spots.length; j++) {
      const d = Math.hypot(spots[i].x - spots[j].x, spots[i].z - spots[j].z);
      assert.ok(d > 10, 'spots should be spaced apart');
    }
  }
});

test('terrain is deterministic', () => {
  assert.equal(heightAt(37.2, 29.8), heightAt(37.2, 29.8));
  assert.equal(distanceToStream(10, 33), distanceToStream(10, 33));
});

test('fish table sums and lookups', () => {
  assert.equal(
    TOTAL_WEIGHT,
    FISH.reduce((s, f) => s + f.weight, 0)
  );
  assert.ok(isFishId('koi'));
  assert.ok(!isFishId('dragonfish'));
  assert.equal(fishByName('Golden Koi').id, 'koi');
  assert.equal(fishByName('Nonexistent'), null);
});

test('rollFish respects the weights (and the boot stays rare)', () => {
  let seed = 12345;
  const rng = () => {
    // xorshift for reproducibility
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return ((seed >>> 0) % 100000) / 100000;
  };
  const counts = {};
  const N = 20000;
  for (let i = 0; i < N; i++) {
    const f = rollFish(rng);
    counts[f.id] = (counts[f.id] || 0) + 1;
  }
  for (const f of FISH) {
    const expected = (f.weight / TOTAL_WEIGHT) * N;
    const actual = counts[f.id] || 0;
    assert.ok(
      Math.abs(actual - expected) < expected * 0.2 + 20,
      `${f.id}: got ${actual}, expected ~${expected.toFixed(0)}`
    );
  }
  assert.ok((counts.boot || 0) / N < 0.05, 'boots stay a curiosity');
});

test('bite timing stays in the cozy range', () => {
  for (let i = 0; i < 200; i++) {
    const { waitMs, windowMs } = biteTiming();
    assert.ok(waitMs >= 2000 && waitMs <= 6000, `wait ${waitMs}`);
    assert.ok(windowMs >= 1400 && windowMs <= 2800, `window ${windowMs}`);
  }
});

test('feeding the fish makes the shy catches likelier', () => {
  const count = (luck) => {
    let shy = 0;
    for (let i = 0; i < 3000; i++) {
      const f = rollFish(Math.random, luck);
      if (f.rarity === 'uncommon' || f.rarity === 'rare') shy += 1;
    }
    return shy;
  };
  assert.ok(count(1) > count(0), 'luck shifts the odds toward uncommon/rare');
});
