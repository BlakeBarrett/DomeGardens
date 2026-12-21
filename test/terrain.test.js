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

test('the river never runs dry: its bed stays under the water along the whole course', () => {
  // The river winds through hills up to 2.6 tall — if the bed is allowed to
  // ride on the hillside, the hills bury the water and the river reads as
  // dried up (Blake, 2026-12-19). Across the water's half-width the bed must
  // stay below the waterline everywhere along the curve.
  for (let i = 2; i <= 98; i += 2) {
    const t = i / 100;
    const p = streamPoint(t);
    for (const d of [0, STREAM.halfWidth / 2, STREAM.halfWidth]) {
      for (const s of [-1, 1]) {
        const h = heightAt(p.x, p.z + d * s);
        assert.ok(
          h < STREAM.waterY,
          `river bed dries up at t=${t} d=${d} side=${s} (h=${h.toFixed(2)})`
        );
      }
    }
  }
});

test('the banks rise to meet the water at the ribbon edge', () => {
  // The water ribbon is drawn out to halfWidth + 0.9; by that distance the
  // bank should have climbed out of the bed, so the ribbon tucks under the
  // shore instead of ending in mid-air. (Past the river mouth the lake takes
  // over — there is no bank to meet.) With the waterY-0.45 shore anchor the
  // waterline sits at d≈3.34, just inside the ribbon edge (3.5).
  const ribbon = STREAM.halfWidth + 0.9;
  const shoreAnchor = STREAM.waterY - 0.45;
  for (let i = 5; i <= 80; i += 5) {
    const p = streamPoint(i / 100);
    const ahead = streamPoint(Math.min(1, i / 100 + 0.01));
    const behind = streamPoint(Math.max(0, i / 100 - 0.01));
    const tx = ahead.x - behind.x;
    const tz = ahead.z - behind.z;
    const len = Math.hypot(tx, tz) || 1;
    const nx = -tz / len;
    const nz = tx / len;
    for (const s of [-1, 1]) {
      // Walk the true bank normal: the terrain must climb out of the bed
      // by the ribbon's edge (measured as distance to the centerline, not
      // a straight offset — the curve makes those differ).
      let prevH = heightAt(p.x, p.z);
      let hAtRibbon = null;
      for (let d = 0.1; d <= ribbon + 0.5; d += 0.05) {
        const h = heightAt(p.x + nx * d * s, p.z + nz * d * s);
        if (Math.abs(d - ribbon) < 0.026) hAtRibbon = h;
        assert.ok(
          h >= prevH - 1e-9 || h >= shoreAnchor,
          `bank dips past the bed at t=${i / 100} side=${s} d=${d.toFixed(2)}`
        );
        prevH = h;
      }
      assert.ok(
        hAtRibbon >= shoreAnchor + 0.2,
        `bank floats past the ribbon at t=${i / 100} side=${s} (h=${hAtRibbon.toFixed(2)})`
      );
    }
  }
});

test('the fishing docks land on the bank, just above the water', () => {
  // Docks park 2.6 off the centerline over the shallows (the raised deck
  // clears the bed); the bank beside them should be damp sand at the
  // waterline — never submerged, never perched on the hillside above a
  // hidden river.
  for (const s of fishingSpots()) {
    const nx = -Math.sin(s.tangent);
    const nz = Math.cos(s.tangent);
    const dock = Math.max(
      heightAt(s.x + nx * 3.4, s.z + nz * 3.4),
      heightAt(s.x - nx * 3.4, s.z - nz * 3.4)
    );
    assert.ok(dock > STREAM.waterY, `dock bank is underwater (h=${dock.toFixed(2)})`);
    assert.ok(dock < STREAM.waterY + 1.2, `dock perched away from the water (h=${dock.toFixed(2)})`);
  }
});

test('the waterline reads wide: terrain crosses the surface well past the bed', () => {
  // QA 2026-12-21: the old shore anchor (waterY-0.05) put the waterline at
  // d≈2.87 inside a ~2.85-deep V — the river read as a strip at the bottom
  // of a slope. With the waterY-0.45 anchor the crossing climbs the bank to
  // d≈3.3: a visible ribbon of water, not a crack.
  for (const s of fishingSpots()) {
    const nx = -Math.sin(s.tangent);
    const nz = Math.cos(s.tangent);
    let crossing = null;
    let prevD = 0;
    let prevH = heightAt(s.x, s.z);
    for (let d = 0.1; d <= 6; d += 0.05) {
      const h = heightAt(s.x + nx * d, s.z + nz * d);
      if ((prevH - STREAM.waterY) * (h - STREAM.waterY) <= 0 && prevH !== h) {
        const k = (STREAM.waterY - prevH) / (h - prevH);
        crossing = prevD + k * 0.05;
        break;
      }
      prevD = d;
      prevH = h;
    }
    assert.ok(crossing !== null, `no waterline crossing at spot ${s.t}`);
    assert.ok(
      crossing >= 3.2,
      `waterline too narrow at spot ${s.t}: crosses at d=${crossing.toFixed(2)}`
    );
  }
});

test('the lake is a lake: the whole water disc sits under the waterline', () => {
  // The client draws the disc out to radius + 0.6 — every bit of it must be
  // under water, not a dry bowl ("a nearly empty hole", Blake 2026-12-19).
  const disc = LAKE.radius + 0.6;
  for (let a = 0; a < 8; a++) {
    const angle = (a / 8) * Math.PI * 2;
    for (const dl of [0, disc / 3, (2 * disc) / 3, disc - 0.1]) {
      const h = heightAt(LAKE.x + Math.cos(angle) * dl, LAKE.z + Math.sin(angle) * dl);
      assert.ok(h < STREAM.waterY, `lake floor dries up at r=${dl.toFixed(1)} (h=${h.toFixed(2)})`);
    }
  }
});

test('the rowboats moor at the water’s edge, not on a hillside', () => {
  // Boat homes from server/world.js (inside the lake disc near shore,
  // QA 2026-12-21): the shore there should be at the waterline, so a
  // moored boat floats instead of resting on dry ground.
  for (const [x, z] of [[47.6, 46.6], [51.6, 43.8]]) {
    const h = heightAt(x, z);
    assert.ok(h > STREAM.waterY - 0.6, `boat home is a pit (h=${h.toFixed(2)})`);
    assert.ok(h < STREAM.waterY + 0.4, `boat home is perched away from the water (h=${h.toFixed(2)})`);
  }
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

test('wading is detectable from the terrain height alone', () => {
  // The client's ripple ring keys off heightAt < waterY: the river bed
  // must read as water everywhere along the stream, the village as land.
  for (let i = 0; i <= 100; i++) {
    const p = streamPoint(i / 100);
    assert.ok(heightAt(p.x, p.z) < STREAM.waterY, `river bed underwater at t=${i / 100}`);
  }
  assert.ok(heightAt(0, 0) > STREAM.waterY, 'the plaza is dry land');
  assert.ok(heightAt(LAKE.x, LAKE.z) < STREAM.waterY, 'the lake is wadeable water');
});
