import test from 'node:test';
import assert from 'node:assert/strict';
import {
  heightAt,
  distanceToStream,
  distanceToWater,
  distanceToLake,
  streamPoint,
  fishingSpots,
  treeSpots,
  LAKE,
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
    assert.ok(Math.hypot(s.x, s.z) < 76, 'spot must be walkable');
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
    assert.ok(windowMs >= 3000 && windowMs <= 4400, `window ${windowMs}`);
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

test('the long river and its lake stay clear of the village', () => {
  // The river runs north of the village now: every slot's plot and dome
  // footprint keeps a wide berth.
  const rings = [15, 25, 35];
  for (let ring = 0; ring < 3; ring++) {
    for (let i = 0; i < 8; i++) {
      const angle =
        ring === 2
          ? Math.PI + ((i + 0.5) / 8) * Math.PI
          : ((i + ring / 2) / 8) * Math.PI * 2 - Math.PI / 2;
      const x = Math.cos(angle) * rings[ring];
      const z = Math.sin(angle) * rings[ring];
      for (const [px, pz] of [[x, z], [x * 1.38, z * 1.38]]) {
        assert.ok(distanceToWater(px, pz) > 8, `slot r${ring}/${i} keeps off the water`);
      }
    }
  }
});

test('the lake is water, the shore is land, and trees keep their distance', () => {
  assert.equal(distanceToLake(LAKE.x, LAKE.z), 0);
  assert.equal(distanceToLake(LAKE.x + LAKE.radius - 1, LAKE.z), 0);
  assert.equal(distanceToLake(LAKE.x + LAKE.radius + 2, LAKE.z), 2);
  assert.ok(heightAt(LAKE.x, LAKE.z) < STREAM.waterY, 'the lake bowl sits under the waterline');
  for (const t of treeSpots()) {
    assert.ok(distanceToWater(t.x, t.z) >= 6, 'trees stay off the banks');
  }
  // The river is longer than it was, and flows into the lake.
  const end = streamPoint(1);
  assert.ok(Math.hypot(end.x - LAKE.x, end.z - LAKE.z) < LAKE.radius + 6, 'the river reaches the lake');
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i <= 100; i++) {
    const p = streamPoint(i / 100);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  assert.ok(minZ > 40 && maxZ < 60, `river band stays north (${minZ.toFixed(0)}..${maxZ.toFixed(0)})`);
});
