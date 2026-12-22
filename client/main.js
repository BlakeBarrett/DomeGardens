import * as THREE from 'three';
import { Net, loadIdentity, saveIdentity } from './net.js';
import { Input } from './input.js';
import { UI } from './ui.js';
import { Chat } from './chat.js';
import { createPlotGroup, updatePlotVisuals, animatePlots } from './garden-view.js';
import {
  createDomeHouse,
  createKitchen,
  createPicnicTable,
  CommonsShelf,
  createStringLights,
  createShed,
  createMarketStall,
  createPagoda,
  createDomeInterior,
  floatingMarker,
  applyDomeStyle,
  createBoat,
} from './kitchen.js';
import { cellStage as clientStage } from './growth.js';
import { computeLayout } from './layout.js';
import {
  heightAt,
  streamPoint,
  fishingSpots,
  treeSpots,
  distanceToWater,
  STREAM,
  LAKE,
} from '../shared/terrain.js';
import { rollFish, biteTiming } from '../shared/fishing.js';
import { CROP_IDS } from '../shared/crops.js';
import { MSG } from '../shared/protocol.js';
// Display names all flow through the shared rule so plates, chat, dome
// tags, and toasts never disagree about who is who.
import { friendlyName } from '../shared/friendly-name.js';
import { t, getLang, content, applyToDom, has } from './i18n.js';

// Startup: apply saved/detected language to the static markup.
applyToDom();
document.documentElement.lang = getLang();

// --- renderer / scene -------------------------------------------------------
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: window.devicePixelRatio < 2 });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xffdfb0); // warm evening sky
// Fog is a horizon effect, not a mid-distance eraser: landmarks at
// gameplay distances stay crisp (the old 40/85 dissolved the village).
scene.fog = new THREE.Fog(0xffdfb0, 60, 140);

const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  // Compact HUD decision lives in client/layout.js (tested in test/layout.test.js).
  document.body.classList.toggle('compact', computeLayout(w, h).compact);
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 100));
resize();

// --- lights: golden evening over a turquoise meadow ---------------------------
// The ground bounce is a soft sage/sand: the old deep teal painted every
// surface olive and buried the brand meadow. Strength stays generous so
// the meadow reads turquoise, not moss.
const hemi = new THREE.HemisphereLight(0xfff2d0, 0x9fd8c0, 0.85);
scene.add(hemi);
// Low and warm: long soft shadows, golden-hour pools instead of dark pits.
const sun = new THREE.DirectionalLight(0xffc978, 1.9);
sun.position.set(-18, 14, 12);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -40;
sun.shadow.camera.right = 40;
sun.shadow.camera.top = 40;
sun.shadow.camera.bottom = -40;
scene.add(sun);

// --- ground: rolling hills + a stream through them -----------------------------
// The living area stays flat (client/terrain.js keeps r < 30 at y=0), so
// plots, commons, and movement never change — hills are scenery beyond.
function buildTerrainMesh() {
  // High resolution: the old 58x84 polar grid chopped the water ribbon
  // into hard zig-zags along the whole waterfront (QA 2026-12-21).
  // ~20k vertices / ~40k triangles is trivial for a static mesh.
  const rings = 120;
  const segs = 168;
  const R = 92;
  const positions = [0, heightAt(0, 0), 0];
  for (let i = 1; i <= rings; i++) {
    const r = (i / rings) * R;
    for (let j = 0; j < segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      positions.push(x, heightAt(x, z), z);
    }
  }
  const indices = [];
  for (let j = 0; j < segs; j++) {
    indices.push(0, 1 + ((j + 1) % segs), 1 + j);
  }
  for (let i = 0; i < rings - 1; i++) {
    const b0 = 1 + i * segs;
    const b1 = 1 + (i + 1) * segs;
    for (let j = 0; j < segs; j++) {
      const j2 = (j + 1) % segs;
      indices.push(b0 + j, b0 + j2, b1 + j);
      indices.push(b0 + j2, b1 + j2, b1 + j);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshLambertMaterial({ color: 0x69c3a8 }) // meadow nudged toward brand turquoise
  );
  mesh.receiveShadow = true;
  return mesh;
}
scene.add(buildTerrainMesh());

// The stream: a ribbon of water following the carved valley.
// A second, wider ribbon in a lighter tone sits just under the surface:
// the waterline gains a soft shore band instead of a hard stair-step.
let streamMesh = null;
let streamBase = null; // Float32Array of rest positions, for the shimmer
function buildStreamMesh() {
  const N = 120;
  const w = STREAM.halfWidth + 0.9;
  const positions = [];
  const indices = [];
  // Per-row center/normal, reused for the foam band.
  const rows = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    let p = streamPoint(t);
    const prev = streamPoint(Math.max(0, t - 1 / N));
    const next = streamPoint(Math.min(1, t + 1 / N));
    const tx = next.x - prev.x;
    const tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    const nx = -tz / len;
    const nz = tx / len;
    // The river's last rows run inside the lake disc: clip them to the
    // rim (degenerate quads) so neither the water nor the foam draws a
    // band across the lake — the lake has its own rim treatment.
    const dl = Math.hypot(p.x - LAKE.x, p.z - LAKE.z);
    const clipped = dl < LAKE.radius + 0.6;
    if (clipped) {
      const k = (LAKE.radius + 0.6) / (dl || 1);
      p = { x: LAKE.x + (p.x - LAKE.x) * k, z: LAKE.z + (p.z - LAKE.z) * k };
    }
    rows.push({ x: p.x, z: p.z, nx, nz, t, clipped, ox: p.x, oz: p.z });
    positions.push(p.x + nx * w, STREAM.waterY, p.z + nz * w);
    positions.push(p.x - nx * w, STREAM.waterY, p.z - nz * w);
  }
  for (let i = 0; i < N; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  // Foam: a thin shore band hugging the waterline only. The waterline sits
  // at d≈3.34 (shore anchor waterY-0.45); the band ends at ~3.95, and each
  // vertex rides just above the terrain so the outer edge can never spike
  // over the bank (gate2: zigzag pale spikes along the far bank). Rows
  // inside the lake disc were already clipped to the rim above.
  const foamGeo = geo.clone();
  const fp = foamGeo.attributes.position;
  for (let i = 0; i <= N; i++) {
    const r = rows[i];
    // Rows clipped into the lake disc get a degenerate foam quad (both
    // vertices at the rim point, along the row's original direction): the
    // band must never draw over the bank at the mouth — the lake rim ring
    // handles the shoreline there.
    for (const side of [1, -1]) {
      const vi = i * 2 + (side === 1 ? 0 : 1);
      let x = r.x + r.nx * 3.95 * side;
      let z = r.z + r.nz * 3.95 * side;
      if (r.clipped) {
        const dl = Math.hypot(r.ox - LAKE.x, r.oz - LAKE.z);
        const k = (LAKE.radius + 0.6) / (dl || 1);
        x = LAKE.x + (r.ox - LAKE.x) * k;
        z = LAKE.z + (r.oz - LAKE.z) * k;
      }
      const y = Math.max(STREAM.waterY + 0.015, heightAt(x, z) + 0.012);
      fp.setXYZ(vi, x, y, z);
    }
  }
  const foam = new THREE.Mesh(
    foamGeo,
    new THREE.MeshBasicMaterial({
      color: 0xa8e0e8,
      transparent: true,
      opacity: 0.5,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  scene.add(foam);
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshLambertMaterial({
      color: 0x63c4d4,
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
    })
  );
  streamBase = Float32Array.from(geo.attributes.position.array);
  return mesh;
}
streamMesh = buildStreamMesh();
scene.add(streamMesh);

/** Gentle vertex shimmer on the stream ribbon (skipped under reduced
 *  motion — the water rests perfectly still then). */
const REDUCED_MOTION =
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
function updateWaterShimmer(t) {
  if (!streamMesh || REDUCED_MOTION) return;
  const pos = streamMesh.geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = streamBase[i * 3];
    const z = streamBase[i * 3 + 2];
    pos.setY(i, streamBase[i * 3 + 1] + Math.sin(x * 0.9 + z * 0.7 + t * 1.8) * 0.035);
  }
  pos.needsUpdate = true;
}

// The lake where the river runs out: a wide, calm disc of the same water.
const lakeWater = new THREE.Mesh(
  new THREE.CircleGeometry(LAKE.radius + 0.6, 40),
  new THREE.MeshLambertMaterial({
    color: 0x63c4d4,
    transparent: true,
    opacity: 0.94,
    side: THREE.DoubleSide,
  })
);
lakeWater.rotation.x = -Math.PI / 2;
lakeWater.position.set(LAKE.x, STREAM.waterY + 0.01, LAKE.z);
scene.add(lakeWater);
// A thin lighter band at the lake rim: the shoreline stops being a
// sawtooth and reads as a soft, shallow edge.
const lakeFoam = new THREE.Mesh(
  new THREE.RingGeometry(LAKE.radius + 0.3, LAKE.radius + 1.6, 48),
  new THREE.MeshBasicMaterial({
    color: 0xa8e0e8,
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
    depthWrite: false,
  })
);
lakeFoam.rotation.x = -Math.PI / 2;
lakeFoam.position.set(LAKE.x, STREAM.waterY + 0.03, LAKE.z);
scene.add(lakeFoam);

// --- boats: two rowboats moored at the lake, borrowable by anyone ---
const boats = new Map(); // boatId -> mesh
const boatsState = new Map(); // boatId -> { x, z, takenBy }
function syncBoats(list) {
  for (const b of list || []) {
    boatsState.set(b.id, b);
    let mesh = boats.get(b.id);
    if (!mesh) {
      mesh = createBoat();
      mesh.userData.boatId = b.id;
      scene.add(mesh);
      boats.set(b.id, mesh);
    }
    mesh.position.set(
      b.x,
      Math.max(STREAM.waterY, heightAt(b.x, b.z)) + 0.16,
      b.z
    );
  }
}

const plaza = new THREE.Mesh(
  new THREE.CircleGeometry(8.5, 28),
  new THREE.MeshLambertMaterial({ color: 0xf0d9a0 }) // golden sand plaza
);
plaza.rotation.x = -Math.PI / 2;
plaza.position.y = 0.02;
plaza.receiveShadow = true;
scene.add(plaza);

// Cozy trees on the hills — kept off the stream banks so the water stays open.
const trunkMat = new THREE.MeshLambertMaterial({ color: 0x8a5a3b });
const leafMat = new THREE.MeshLambertMaterial({ color: 0x4dbb8f, flatShading: true });
const leafMat2 = new THREE.MeshLambertMaterial({ color: 0x69c9a8, flatShading: true });
// Soft shadow casters: leaf pools stay warm mid-greens, not dark masses.
for (const m of [leafMat, leafMat2]) {
  m.transparent = true;
  m.opacity = 0.55;
  m.depthWrite = false;
}
const trees = []; // { group, x, z } — domes claim their clearing
for (const [i, { x, z }] of treeSpots().entries()) {
  const tree = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 1.6, 6), trunkMat);
  trunk.position.y = 0.8;
  tree.add(trunk);
  const leaves = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1.3 + (i % 3) * 0.3, 0),
    i % 2 ? leafMat : leafMat2
  );
  leaves.position.y = 2.2;
  leaves.castShadow = true;
  tree.add(leaves);
  tree.position.set(x, heightAt(x, z), z);
  scene.add(tree);
  trees.push({ group: tree, x, z });
}

// --- fishing spots: docks on the banks, bobbers on the water --------------------
const dockMat = new THREE.MeshLambertMaterial({ color: 0xa9744f });
const bobberMat = new THREE.MeshLambertMaterial({ color: 0xe76f51 });
const bobberTopMat = new THREE.MeshLambertMaterial({ color: 0xf7ead0 });
const fishingMarkers = [];
for (const spot of fishingSpots()) {
  const tx = Math.cos(spot.tangent);
  const tz = Math.sin(spot.tangent);
  // Put the dock on whichever bank is higher.
  const nx = -tz;
  const nz = tx;
  const sideA = heightAt(spot.x + nx * 4, spot.z + nz * 4);
  const sideB = heightAt(spot.x - nx * 4, spot.z - nz * 4);
  const sgn = sideA >= sideB ? 1 : -1;
  // The pier roots on the bank and reaches over the shallows: the
  // waterline sits at d≈3.34 after the shore-anchor fix, so a dock
  // centered at 2.6 stood surrounded by water on both sides and read as
  // underwater (Blake, 2026-12-21). At 3.6 the shore-end edge stands on
  // dry bank and the water-end edge over the shallows.
  const dockX = spot.x + nx * sgn * 3.6;
  const dockZ = spot.z + nz * sgn * 3.6;
  const dock = new THREE.Group();
  // Raised clear of the bank rise (QA 2026-12-21): at the old 0.35 the
  // rear deck corners sat below the slope behind them and read as
  // half-embedded in a dirt wall. Legs reach the bed; the deck top
  // still reads as a pier at the waterline.
  const platform = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.18, 1.4), dockMat);
  platform.position.y = 0.7;
  platform.castShadow = true;
  dock.add(platform);
  for (const px of [-0.8, 0.8]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.05, 5), dockMat);
    leg.position.set(px, 0.17, 0);
    dock.add(leg);
  }
  dock.position.set(dockX, heightAt(dockX, dockZ), dockZ);
  dock.rotation.y = -spot.tangent;
  dock.userData.isTarget = 'fish';
  dock.userData.spot = spot;
  scene.add(dock);
  // A generous invisible bubble around the dock: taps near the water count.
  const dockHit = new THREE.Mesh(
    new THREE.SphereGeometry(2.8, 8, 6),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  dockHit.position.set(dockX, heightAt(dockX, dockZ) + 0.6, dockZ);
  dockHit.userData.isTarget = 'fish';
  dockHit.userData.spot = spot;
  scene.add(dockHit);
  // The bobber floats at the spot itself.
  const bobber = new THREE.Group();
  const bBottom = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), bobberMat);
  const bTop = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), bobberTopMat);
  bTop.position.y = 0.14;
  bobber.add(bBottom, bTop);
  bobber.position.set(spot.x, STREAM.waterY + 0.1, spot.z);
  // The bobber and the floating 🎣 are tap targets too: people aim at what
  // they see, and the dock platform alone is a small miss waiting to happen.
  bobber.userData.isTarget = 'fish';
  bobber.userData.spot = spot;
  scene.add(bobber);
  // Invisible bubbles so the whole visible icon space is a tap target.
  const bobHit = new THREE.Mesh(
    new THREE.SphereGeometry(0.9, 8, 6),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  bobHit.position.copy(bobber.position);
  bobHit.userData.isTarget = 'fish';
  bobHit.userData.spot = spot;
  scene.add(bobHit);
  const marker = floatingMarker('🎣', 0.9);
  marker.position.set(dockX, heightAt(dockX, dockZ) + 2.2, dockZ);
  marker.userData.isTarget = 'fish';
  marker.userData.spot = spot;
  const markerHit = new THREE.Mesh(
    new THREE.SphereGeometry(1.3, 8, 6),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  markerHit.position.copy(marker.position);
  markerHit.userData.isTarget = 'fish';
  markerHit.userData.spot = spot;
  scene.add(markerHit);
  scene.add(marker);
  fishingMarkers.push({ marker, bobber, spot });
}

// --- world dressing: the journey has things to see -----------------------------
// Deterministic (index-derived) reeds and lily pads at the waterlines,
// flower patches on the hills, a few rocks. Pure visuals: placement keeps
// clear of the village, the stream banks, the docks, and every tree.
// Lily pads bob gently on the water (module scope: the render loop needs them).
const lilyPads = []; // { mesh, baseY, phase }
// The moorings in server/world.js — dressing stays clear of them.
const BOAT_HOMES = [
  [47.6, 46.6],
  [51.6, 43.8],
];

function placeDressing() {
  const reedMat = new THREE.MeshLambertMaterial({ color: 0x6fae7e });
  const padMat = new THREE.MeshLambertMaterial({ color: 0x4dbb8f });
  const rockMat = new THREE.MeshLambertMaterial({ color: 0xc9b8a0 });
  const flowerMats = [0xe9c46a, 0xe76f51, 0xf4a259].map(
    (c) => new THREE.MeshLambertMaterial({ color: c })
  );
  const reedGeo = new THREE.ConeGeometry(0.07, 0.9, 4);
  // Notched pads (a 300° disc with a wedge cut) read as lily pads; the old
  // full 8-sided circle read as a hard-edged static portal on the mud.
  const padGeo = new THREE.CircleGeometry(0.34, 10, 0, Math.PI * (5 / 3));
  const rockGeo = new THREE.IcosahedronGeometry(0.42, 0);
  const stemGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.3, 4);
  const bloomGeo = new THREE.SphereGeometry(0.09, 6, 5);
  const stemMat = new THREE.MeshLambertMaterial({ color: 0x5f9e77 });

  // Spot sampling on the unit circle, deterministic by index.
  const spot = (i, rMin, rMax) => {
    const a = i * 2.399963; // golden angle
    const r = rMin + ((i * 37) % 100) / 100 * (rMax - rMin);
    return { x: Math.cos(a) * r, z: Math.sin(a) * r };
  };
  const nearTree = (x, z) => trees.some((t) => Math.hypot(t.x - x, t.z - z) < 1.8);
  const nearDock = (x, z) =>
    fishingSpots().some((s) => Math.hypot(s.x - x, s.z - z) < 4.5);

  // Lily pads float INSIDE the lake disc, on the water surface — the old
  // band sampled outside the rendered disc (radius + 0.2 … + 2.4), so pads
  // sat on the shore ring. Walk inward from just inside the rim until the
  // spot is actually water; never park beside a moored boat.
  let pads = 0;
  for (let i = 0; pads < 10 && i < 400; i++) {
    const a = i * 2.399963; // golden angle, deterministic by index
    let x, z;
    let placed = false;
    for (let k = 0; k < 6; k++) {
      const r = LAKE.radius - 0.8 - k * 0.7; // 7.7 down to 4.2, inside the disc
      x = LAKE.x + Math.cos(a) * r;
      z = LAKE.z + Math.sin(a) * r;
      if (heightAt(x, z) >= STREAM.waterY) continue; // not water — step inward
      if (nearTree(x, z) || nearDock(x, z)) break;
      if (BOAT_HOMES.some(([bx, bz]) => Math.hypot(x - bx, z - bz) < 2.5)) break;
      placed = true;
      break;
    }
    if (!placed) continue;
    pads++;
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.userData.isLilyPad = true; // audit hook (tests/debug)
    pad.rotation.set(-Math.PI / 2, 0, (((i * 47) % 100) / 100) * Math.PI * 2);
    const size = 0.25 + (((i * 41) % 100) / 100) * 0.2; // 0.25–0.45, by index
    pad.scale.setScalar(size / 0.34);
    pad.position.set(x, STREAM.waterY + 0.03, z);
    lilyPads.push({
      mesh: pad,
      baseY: STREAM.waterY + 0.03,
      phase: ((((i * 13) % 100) / 100) * Math.PI * 2),
    });
    scene.add(pad);
  }
  // Reed tufts at the lake rim (the wide band is right for reeds).
  let placed = 0;
  for (let i = 0; placed < 26 && i < 200; i++) {
    const a = i * 2.399963;
    const r = LAKE.radius + 0.2 + ((i * 53) % 100) / 100 * 2.2;
    const x = LAKE.x + Math.cos(a) * r;
    const z = LAKE.z + Math.sin(a) * r;
    const h = heightAt(x, z);
    if (h < STREAM.waterY - 0.5 || h > STREAM.waterY + 0.35) continue;
    if (nearTree(x, z) || nearDock(x, z)) continue;
    placed++;
    const tuft = new THREE.Group();
    for (let k = 0; k < 3; k++) {
      const reed = new THREE.Mesh(reedGeo, reedMat);
      reed.position.set((k - 1) * 0.12, 0.45, (k % 2) * 0.1);
      reed.rotation.z = (k - 1) * 0.18;
      tuft.add(reed);
    }
    tuft.position.set(x, Math.max(h, STREAM.waterY - 0.1), z);
    scene.add(tuft);
  }
  // Reeds along the stream banks (outside the carve so they never block a dock).
  placed = 0;
  for (let i = 0; placed < 22 && i < 200; i++) {
    const p = streamPoint(((i * 17) % 100) / 100);
    const side = i % 2 ? 1 : -1;
    const off = STREAM.halfWidth + 1.1 + ((i * 31) % 100) / 100 * 1.2;
    const ahead = streamPoint(Math.min(1, ((i * 17) % 100) / 100 + 0.01));
    const tx = ahead.x - p.x;
    const tz = ahead.z - p.z;
    const len = Math.hypot(tx, tz) || 1;
    const x = p.x + (-tz / len) * off * side;
    const z = p.z + (tx / len) * off * side;
    if (distanceToWater(x, z) > 5.5) continue;
    if (nearTree(x, z) || nearDock(x, z)) continue;
    placed++;
    const tuft = new THREE.Group();
    for (let k = 0; k < 3; k++) {
      const reed = new THREE.Mesh(reedGeo, reedMat);
      reed.position.set((k - 1) * 0.12, 0.45, (k % 2) * 0.1);
      reed.rotation.z = (k - 1) * 0.18;
      tuft.add(reed);
    }
    tuft.position.set(x, Math.max(heightAt(x, z), STREAM.waterY - 0.05), z);
    scene.add(tuft);
  }
  // Flower patches on the hills + a few rocks (outside the village ring,
  // off the water, clear of trees).
  placed = 0;
  for (let i = 0; placed < 34 && i < 400; i++) {
    const { x, z } = spot(i, 38, 78);
    if (Math.hypot(x, z) > 84) continue;
    if (distanceToWater(x, z) < 5) continue;
    if (nearTree(x, z)) continue;
    placed++;
    if (i % 4 === 0) {
      const rock = new THREE.Mesh(rockGeo, rockMat);
      rock.position.set(x, heightAt(x, z) + 0.18, z);
      rock.rotation.y = i;
      rock.scale.set(0.7 + ((i * 13) % 10) / 14, 0.6, 0.8);
      rock.castShadow = true;
      scene.add(rock);
    } else {
      const patch = new THREE.Group();
      const n = 3 + (i % 3);
      for (let k = 0; k < n; k++) {
        const fx = Math.cos(k * 2.1 + i) * 0.5;
        const fz = Math.sin(k * 2.1 + i) * 0.5;
        const stem = new THREE.Mesh(stemGeo, stemMat);
        stem.position.set(fx, 0.15, fz);
        patch.add(stem);
        const bloom = new THREE.Mesh(bloomGeo, flowerMats[(i + k) % 3]);
        bloom.position.set(fx, 0.32, fz);
        patch.add(bloom);
      }
      patch.position.set(x, heightAt(x, z), z);
      scene.add(patch);
    }
  }
}
placeDressing();

// --- ambient fish: the stream should look like it has fish in it ---------------
// A few species cruise the current, wiggle along their lane, and jump now and
// then. Pure scenery — the minigame rolls its own catches from shared/fishing.
const FISH_SCENERY_COLORS = [0xbfc9d4, 0xe9c46a, 0xe76f51, 0x69c9a8, 0xf4a259, 0x8ecae6];
const ambientFish = [];
for (let i = 0; i < 9; i++) {
  const g = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({
    color: FISH_SCENERY_COLORS[i % FISH_SCENERY_COLORS.length],
  });
  const body = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.5, 6), mat);
  body.rotation.x = Math.PI / 2; // tip toward +z, the direction of travel
  g.add(body);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.24, 4), mat);
  tail.rotation.x = -Math.PI / 2;
  tail.position.z = -0.34;
  g.add(tail);
  scene.add(g);
  ambientFish.push({
    g,
    t: Math.random(),
    speed: 0.01 + Math.random() * 0.014, // stream fractions per second
    lane: (Math.random() - 0.5) * 2.6,
    wiggle: 1.5 + Math.random() * 1.5,
    phase: Math.random() * Math.PI * 2,
    nextJump: 6 + Math.random() * 24,
    jumpT: -1,
  });
}

function updateFish(f, t, dt) {
  f.t += f.speed * dt;
  if (f.t > 1) f.t -= 1;
  const p = streamPoint(f.t);
  const prev = streamPoint(Math.max(0, f.t - 0.01));
  const tx = p.x - prev.x;
  const tz = p.z - prev.z;
  const len = Math.hypot(tx, tz) || 1;
  const nx = -tz / len;
  const nz = tx / len;
  const lat = f.lane + Math.sin(t * f.wiggle + f.phase) * 0.5;
  let y = STREAM.waterY - 0.2 + Math.sin(t * 1.7 + f.phase) * 0.05;
  // Now and then: an arc above the surface, nose up then down.
  if (f.jumpT < 0 && t > f.nextJump) f.jumpT = 0;
  if (f.jumpT >= 0) {
    f.jumpT += dt;
    const prog = f.jumpT / 0.9;
    if (prog >= 1) {
      f.jumpT = -1;
      f.nextJump = t + 15 + Math.random() * 30;
    } else {
      y += Math.sin(prog * Math.PI) * 1.1;
    }
  }
  f.g.position.set(p.x + nx * lat, y, p.z + nz * lat);
  const ahead = streamPoint(Math.min(1, f.t + 0.02));
  f.g.lookAt(ahead.x + nx * lat, y, ahead.z + nz * lat);
}

// --- fishing minigame ------------------------------------------------------------
// Cast → wait → "TAP!" window → reel. Cozy rules: a miss never costs anything,
// and every catch is celebrated (boots included).
const fishing = { active: false, spot: null, phase: null, timer: null, windowEnd: 0 };

function showFishingUI(text) {
  const el = document.getElementById('fishing-ui');
  if (!el) return;
  el.textContent = text;
  el.hidden = false;
}
function hideFishingUI() {
  const el = document.getElementById('fishing-ui');
  if (el) el.hidden = true;
}

function startFishing(spot) {
  if (fishing.active) return;
  fishing.active = true;
  fishing.spot = spot;
  fishing.phase = 'waiting';
  const { waitMs, windowMs } = biteTiming();
  fishing.windowMs = windowMs;
  showFishingUI(t('fish.waiting'));
  fishing.timer = setTimeout(() => {
    fishing.phase = 'bite';
    fishing.windowEnd = Date.now() + windowMs;
    showFishingUI(t('fish.bite'));
    // The bobber dips for the bite window.
    const fm = fishingMarkers.find((m) => m.spot === spot);
    if (fm) fm.bobber.position.y = STREAM.waterY - 0.18;
    fishing.timer = setTimeout(() => {
      if (fishing.phase === 'bite') {
        endFishing(false, t('fish.missed'));
      }
    }, windowMs);
  }, waitMs);
}

function reelFishing() {
  if (!fishing.active) return;
  if (fishing.phase === 'waiting') {
    endFishing(false, t('fish.early'));
    return;
  }
  if (fishing.phase === 'bite') {
    // Fed fish (from the pier) make the shy ones likelier for five minutes.
    const luck = (state.fedUntil || 0) > Date.now() ? 1 : 0;
    const fish = rollFish(Math.random, luck);
    const isBoot = fish.id === 'boot';
    endFishing(
      !isBoot,
      isBoot
        ? t('fish.boot')
        : t('fish.caught', {
            name: content('fish', fish.id, fish.name),
            rare: fish.rarity === 'rare' ? t('fish.rare') : '',
          })
    );
    net.send({ t: MSG.INTERACT, kind: 'fishCatch', payload: { species: fish.id } });
  }
}

function endFishing(caught, message) {
  clearTimeout(fishing.timer);
  fishing.active = false;
  fishing.phase = null;
  hideFishingUI();
  const fm = fishingMarkers.find((m) => m.spot === fishing.spot);
  if (fm) fm.bobber.position.y = STREAM.waterY + 0.1;
  fishing.spot = null;
  ui.toast(message, caught ? 5000 : 4000);
}

// --- commons -------------------------------------------------------------------
const kitchen = createKitchen();
kitchen.position.set(0, 0, -4.5);
scene.add(kitchen);

const picnic = createPicnicTable();
picnic.position.set(0, 0, 2.5);
scene.add(picnic);
// A generous invisible bubble: the table is small and the camera is low —
// taps near it should count, not threads of geometry.
const picnicHit = new THREE.Mesh(
  new THREE.SphereGeometry(2.8, 10, 8),
  new THREE.MeshBasicMaterial({ visible: false })
);
picnicHit.position.set(0, 1.2, 2.5);
picnicHit.userData.isTarget = 'table';
scene.add(picnicHit);

// The dining area wears a pagoda: feasts happen under eaves and lanterns.
const pagoda = createPagoda();
pagoda.position.set(0, 0, 2.5);
scene.add(pagoda);

// The neighborhood market stall (Clean Food Network, cozy edition).
const stall = createMarketStall();
stall.position.set(-5.5, 0, 3.5);
stall.rotation.y = 2.2; // counter faces the plaza
stall.userData.isTarget = 'market';
scene.add(stall);
const stallMarker = floatingMarker('🏪');
stallMarker.position.set(-5.5, 3.4, 3.5);
stallMarker.userData.isTarget = 'market';
scene.add(stallMarker);

const shelf = new CommonsShelf();
shelf.group.position.set(4.2, 0, -2.5);
shelf.group.rotation.y = -0.6;
scene.add(shelf.group);

const feastDome = createDomeHouse(5.5);
feastDome.position.set(-6, 0, -6);
scene.add(feastDome);

const feastLights = createStringLights(7);
feastLights.position.set(0, 0, 1);
scene.add(feastLights);

// The shared shed — seeds, borrowed tools, daily rations.
const shed = createShed();
shed.position.set(5.5, 0, 3.8);
shed.rotation.y = -2.2; // door faces the plaza
shed.userData.isTarget = 'shed';
scene.add(shed);

// Floating discoverability markers over the communal buildings.
const shedMarker = floatingMarker('🛖');
shedMarker.position.set(5.5, 3.6, 3.8);
shedMarker.userData.isTarget = 'shed';
scene.add(shedMarker);
const kitchenMarker = floatingMarker('🍲');
kitchenMarker.position.set(0, 4.6, -4.5);
kitchenMarker.userData.isTarget = 'kitchen';
scene.add(kitchenMarker);
kitchen.userData.isTarget = 'kitchen';
picnic.userData.isTarget = 'table';

// --- proximity highlight: a pulsing ring + hint for the nearest thing -------
const highlightRing = new THREE.Mesh(
  new THREE.RingGeometry(0.7, 0.95, 24),
  new THREE.MeshBasicMaterial({
    color: 0xe9c46a,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
  })
);
highlightRing.rotation.x = -Math.PI / 2;
highlightRing.position.y = 0.06;
highlightRing.visible = false;
scene.add(highlightRing);
const hintEl = document.getElementById('interact-hint');

// --- avatars --------------------------------------------------------------------
const avatars = new Map(); // id -> { group, target, nickname, emote, emoteUntil }

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function nameSprite(text) {
  // Shrink-to-fit: the canvas is sized to the text (and the font shrinks
  // for the longest names), so nothing is ever clipped or overflows pill.
  const cv = document.createElement('canvas');
  const ctx = cv.getContext('2d');
  let size = 30;
  ctx.font = `600 ${size}px system-ui, sans-serif`;
  let tw = ctx.measureText(text).width;
  const MAX_W = 460;
  if (tw + 36 > MAX_W) {
    size = Math.max(18, Math.floor((size * (MAX_W - 36)) / tw));
    ctx.font = `600 ${size}px system-ui, sans-serif`;
    tw = ctx.measureText(text).width;
  }
  cv.width = Math.max(64, Math.ceil(tw + 36));
  cv.height = 64;
  ctx.font = `600 ${size}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,248,236,0.92)';
  roundRect(ctx, 0, 8, cv.width, 44, 22);
  ctx.fill();
  ctx.fillStyle = '#1f7a70';
  ctx.fillText(text, cv.width / 2, 40);
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(cv),
      depthTest: false,
      transparent: true,
    })
  );
  // renderOrder guarantees plates draw after transparent water (Blake:
  // "water still overflows the tool tip over my character").
  sprite.renderOrder = 999;
  // World size follows the canvas aspect: a long name stays readable
  // instead of ballooning past the character.
  const sh = 0.8;
  sprite.scale.set((sh * cv.width) / cv.height, sh, 1);
  sprite.userData.baseScale = sprite.scale.clone();
  sprite.position.y = 2.6;
  return sprite;
}

function emoteSprite(kind) {
  const glyph = { wave: '👋', heart: '💛', dish: '🍲' }[kind] || '✨';
  const cv = document.createElement('canvas');
  cv.width = 96;
  cv.height = 96;
  const ctx = cv.getContext('2d');
  ctx.font = '64px system-ui';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(glyph, 48, 52);
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(cv),
      depthTest: false,
      transparent: true,
    })
  );
  sprite.renderOrder = 999;
  sprite.scale.set(1.1, 1.1, 1);
  sprite.position.y = 3.3;
  return sprite;
}

const bodyGeo = new THREE.CapsuleGeometry(0.42, 0.7, 4, 10);
const headGeo = new THREE.SphereGeometry(0.34, 10, 8);
const skinMat = new THREE.MeshLambertMaterial({ color: 0xf7d9b8 });
// The two greenest bodies sat right on the meadow hue — a neighbor could
// vanish into the grass. The cream-and-gold trim ring below is the
// shadow-catcher that pops the figure; the palette stays as it is.
const bodyColors = [0x2a9d8f, 0xe9c46a, 0xe76f51, 0x69c9a8, 0xf4a259, 0x4dbb8f];
const trimMat = new THREE.MeshBasicMaterial({ color: 0xf7ead0 });

function tagText(nickname, pronouns) {
  return pronouns ? `${nickname} (${pronouns})` : nickname;
}

function createAvatar(id, nickname, x, z, rot, profile = {}) {
  const group = new THREE.Group();
  const body = new THREE.Mesh(
    bodyGeo,
    new THREE.MeshLambertMaterial({
      color: profile.bodyColor || bodyColors[id % bodyColors.length],
    })
  );
  body.position.y = 0.85;
  body.castShadow = true;
  group.add(body);
  // Thin cream trim ring at the base: reads as a shadow-catcher, keeps the
  // avatar from blending into turquoise grass.
  const trim = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.055, 6, 20), trimMat);
  trim.rotation.x = -Math.PI / 2;
  trim.position.y = 0.08;
  group.add(trim);
  // Per-avatar skin material so profile changes repaint just this neighbor.
  const headMat = new THREE.MeshLambertMaterial({
    color: profile.skinTone || skinMat.color,
  });
  const head = new THREE.Mesh(headGeo, headMat);
  head.position.y = 1.75;
  group.add(head);
  // Invisible fat hit-zone: a capsule is a tiny tap on a phone screen.
  const hitZone = new THREE.Mesh(
    new THREE.CylinderGeometry(0.8, 0.8, 2.3, 8),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitZone.position.y = 1.15;
  hitZone.userData.playerId = id;
  group.add(hitZone);
  const tag = nameSprite(tagText(friendlyName(nickname, id), profile.pronouns));
  group.add(tag);
  group.position.set(x, 0, z);
  group.rotation.y = rot || 0;
  group.userData.playerId = id; // tap target: share with this neighbor
  body.userData.playerId = id;
  head.userData.playerId = id;
  scene.add(group);
  const av = {
    group,
    body,
    head,
    tag,
    nickname,
    pronouns: profile.pronouns || null,
    target: { x, z, rot: rot || 0 },
    emote: null,
    emoteUntil: 0,
    rippleAt: 0,
  };
  avatars.set(id, av);
  return av;
}

/** Apply a profile update (name/pronouns/colors) to an existing avatar. */
function applyAvatarProfile(id, { nickname, pronouns, bodyColor, skinTone }) {
  const av = avatars.get(id);
  if (!av) return;
  if (nickname !== undefined) {
    av.nickname = nickname;
    ui.playerNames.set(id, nickname);
  }
  if (pronouns !== undefined) av.pronouns = pronouns;
  if (bodyColor !== undefined) av.body.material.color.set(bodyColor || 0x2a9d8f);
  if (skinTone !== undefined) av.head.material.color.set(skinTone || 0xf7d9b8);
  // Rebuild the name tag (pronouns may have changed).
  av.group.remove(av.tag);
  av.tag = nameSprite(tagText(friendlyName(nickname ?? av.nickname, id), av.pronouns));
  av.group.add(av.tag);
}

function showEmote(id, kind) {
  const av = avatars.get(id);
  if (!av) return;
  if (av.emote) av.group.remove(av.emote);
  av.emote = emoteSprite(kind);
  av.group.add(av.emote);
  av.emoteUntil = performance.now() + 3000;
}

// --- water interaction: ripple rings + droplets (wading feedback) ------------
const rippleGeo = new THREE.RingGeometry(0.42, 0.52, 20);
const rippleMat = new THREE.MeshBasicMaterial({
  color: 0xd8f3ef,
  transparent: true,
  opacity: 0.7,
  side: THREE.DoubleSide,
  depthWrite: false,
});
const ripplePool = [];
const dropletGeo = new THREE.SphereGeometry(0.06, 6, 5);
const dropletMat = new THREE.MeshBasicMaterial({ color: 0xa8e0e8 });
const droplets = []; // { mesh, vx, vy, vz, life }

function spawnRipple(x, z) {
  let r = ripplePool.find((p) => !p.active);
  if (!r) {
    if (ripplePool.length >= 14) return; // pool exhausted: skip, never leak
    const mesh = new THREE.Mesh(rippleGeo, rippleMat.clone());
    mesh.rotation.x = -Math.PI / 2;
    scene.add(mesh);
    r = { mesh, active: false, age: 0 };
    ripplePool.push(r);
  }
  r.active = true;
  r.age = 0;
  r.mesh.visible = true;
  r.mesh.position.set(x, STREAM.waterY + 0.03, z);
  r.mesh.scale.setScalar(0.5);
  r.mesh.material.opacity = 0.7;
}

function spawnDroplet(pos) {
  if (droplets.length >= 8) return;
  const mesh = new THREE.Mesh(dropletGeo, dropletMat);
  mesh.position.set(pos.x + (Math.random() - 0.5) * 0.4, STREAM.waterY + 0.1, pos.z + (Math.random() - 0.5) * 0.4);
  scene.add(mesh);
  droplets.push({
    mesh,
    vx: (Math.random() - 0.5) * 1.2,
    vy: 1.6 + Math.random(),
    vz: (Math.random() - 0.5) * 1.2,
    life: 0.7,
  });
}

function updateRipples(dt) {
  for (const r of ripplePool) {
    if (!r.active) continue;
    r.age += dt;
    const k = r.age / 1.3;
    if (k >= 1) {
      r.active = false;
      r.mesh.visible = false;
      continue;
    }
    r.mesh.scale.setScalar(0.5 + k * 1.6);
    r.mesh.material.opacity = 0.7 * (1 - k);
  }
  for (let i = droplets.length - 1; i >= 0; i--) {
    const d = droplets[i];
    d.life -= dt;
    d.vy -= 6 * dt;
    d.mesh.position.x += d.vx * dt;
    d.mesh.position.y += d.vy * dt;
    d.mesh.position.z += d.vz * dt;
    if (d.life <= 0 || d.mesh.position.y < STREAM.waterY) {
      scene.remove(d.mesh);
      droplets.splice(i, 1);
    }
  }
}

// --- plots + domes ----------------------------------------------------------------
const plots = new Map(); // ownerId -> plot data (mirrored from server)
const plotGroups = new Map(); // ownerId -> mesh group
const domes = new Map(); // ownerId -> dome mesh
const domeTags = new Map(); // ownerId -> floating name sprite
const plotOwnerNames = new Map(); // ownerId -> nickname (who lives where)
const interiors = new Map(); // ownerId -> hidden room inside the dome

/** Step inside a dome (yours, or one you were invited to). */
function enterDome(ownerId) {
  const interior = interiors.get(ownerId);
  const dome = domes.get(ownerId);
  if (!interior || !dome) return;
  for (const [id, room] of interiors) room.visible = id === ownerId;
  state.inside = ownerId;
  // The outer shell would stand between us and our own room from within:
  // hide the house while we're inside it.
  dome.visible = false;
  // A comfortable opening pose: mid-room, looking across the table —
  // pulled back a touch so the table never clips the camera.
  input.target.dist = 2.9;
  input.target.pitch = 0.35;
  document.getElementById('btn-exit-dome').hidden = false;
  ui.toast(t('toast.insideDome'), 5000);
}

/** Step back outside: the neighborhood misses you. */
function exitDome() {
  if (state.inside == null) return;
  const dome = domes.get(state.inside);
  if (dome) dome.visible = true;
  state.inside = null;
  for (const room of interiors.values()) room.visible = false;
  document.getElementById('btn-exit-dome').hidden = true;
  input.recenter();
}

function addPlot(plot) {
  plots.set(plot.ownerId, plot);
  if (plotGroups.has(plot.ownerId)) {
    updatePlotVisuals(plotGroups.get(plot.ownerId), plot, Date.now(), state.growthScale);
    applyDomeStyleFor(plot);
    refreshDomeTags();
    return;
  }
  const g = createPlotGroup(plot);
  scene.add(g);
  plotGroups.set(plot.ownerId, g);
  if (!domes.has(plot.ownerId)) {
    const dome = createDomeHouse(3.4);
    // Every dome wears its owner's tint — a landmark from across the
    // plaza, warm and never the same twice.
    dome.userData.defaultColor = ownerTint(plot.ownerId);
    addDomeFlag(dome);
    const dx = plot.x * 1.38;
    const dz = plot.z * 1.38;
    dome.position.set(dx, 0, dz);
    dome.rotation.y = Math.atan2(-dx, -dz);
    dome.userData.isTarget = 'dome';
    dome.userData.ownerId = plot.ownerId;
    // Homes sit on the hills where they belong, not buried in them.
    const groundY = heightAt(dx, dz);
    dome.position.y = groundY;
    scene.add(dome);
    domes.set(plot.ownerId, dome);
    // A dome clears its own patch of hillside: no tree inside the yard.
    for (let i = trees.length - 1; i >= 0; i--) {
      if (Math.hypot(trees[i].x - dx, trees[i].z - dz) < 6) {
        scene.remove(trees[i].group);
        trees.splice(i, 1);
      }
    }
    // The room inside, hidden until someone steps in.
    const interior = createDomeInterior(3.4);
    interior.position.set(dx, groundY, dz);
    interior.visible = false;
    scene.add(interior);
    interiors.set(plot.ownerId, interior);
  }
  applyDomeStyleFor(plot);
  updatePlotVisuals(g, plot, Date.now(), state.growthScale);
  markMyDome();
}

function applyDomeStyleFor(plot) {
  const dome = domes.get(plot.ownerId);
  if (!dome) return;
  // The server stores the photo as plot.dome.texture; the style applier
  // speaks textureUrl. (A silent key mismatch once made photos vanish.)
  applyDomeStyle(dome, {
    color: plot.dome?.color ?? null,
    textureUrl: plot.dome?.texture ?? null,
  });
  applyFlagStyle(dome, plot.flag || {});
}

/** The flag: palette color, a tiny base64 image, or the owner's tint. */
function applyFlagStyle(dome, flag) {
  const mesh = dome.userData.flag;
  if (!mesh) return;
  const mat = mesh.material;
  mat.userData = mat.userData || {};
  if (flag.texture) {
    if (mat.userData.texUrl === flag.texture) return;
    mat.userData.texUrl = flag.texture;
    new THREE.TextureLoader().load(flag.texture, (tex) => {
      if (mat.userData.texUrl !== flag.texture) return; // stale load
      tex.colorSpace = THREE.SRGBColorSpace;
      mat.map = tex;
      mat.color.set(0xffffff);
      mat.needsUpdate = true;
    });
    return;
  }
  mat.userData.texUrl = null;
  if (mat.map) {
    mat.map = null;
    mat.needsUpdate = true;
  }
  // Gold is the house flag color for everyone; a custom color wins.
  mat.color.set(flag.color ? parseInt(flag.color.slice(1), 16) : 0xe9c46a);
}

// Warm, cozy tints — never purple, never black (see the palette memory).
const DOME_TINT_HUES = [28, 45, 95, 140, 175, 200, 12, 60];
function ownerTint(ownerId) {
  let h = 0;
  for (const ch of String(ownerId)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const hue = DOME_TINT_HUES[h % DOME_TINT_HUES.length];
  const sat = 30 + (h % 3) * 5;
  const light = 84 + (h % 4);
  return new THREE.Color().setHSL(hue / 360, sat / 100, light / 100).getHex();
}

/** Every dome flies a gold flag — the house color, a landmark you can
 *  spot from the far side of the plaza. Customize it per dome. */
function addDomeFlag(dome) {
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.05, 2.4, 5),
    new THREE.MeshLambertMaterial({ color: 0xa9744f })
  );
  pole.position.y = 5.2;
  dome.add(pole);
  const flag = new THREE.Mesh(
    new THREE.PlaneGeometry(1.2, 0.65),
    new THREE.MeshBasicMaterial({ color: 0xe9c46a, side: THREE.DoubleSide })
  );
  flag.position.set(0.62, 5.9, 0);
  dome.add(flag);
  dome.userData.flag = flag;
}

/** Gold flag + name over my dome, and a sign at my plot, so "which dome is
 *  mine?" has an obvious answer. */
/** The first-timer thread: one gold ring on my square until the first
 *  harvest, then it retires and never comes back. */
function updateGuideRing() {
  if (!state.me) return;
  const g = plotGroups.get(state.me.id);
  const ring = g?.userData?.guideRing;
  if (ring) ring.visible = !state.hasHarvested;
}

function markMyDome() {
  if (!state.me) return;
  const dome = domes.get(state.me.id);
  const plot = plots.get(state.me.id);
  updateGuideRing();
  if (!dome || dome.userData.marked || !plot) return;
  dome.userData.marked = true;
  // The flag flies gold over my home, whoever got here first.
  if (dome.userData.flag) dome.userData.flag.material.color.set(0xe9c46a);

  // No stake in the middle of the plot (Blake, 2026-12-21: "we're not
  // trying to defend against vampires") — the plot frame's corner posts
  // and the crop rows already mark the garden; the dome flag, dome tag
  // and avatar plate carry the name.
  refreshDomeTags();
}

/**
 * Every dome wears its owner's name: a floating chip neighbors can read
 * from across the plaza — and tap to open that neighbor's card.
 */
function refreshDomeTags() {
  for (const [ownerId, dome] of domes) {
    const name = plotOwnerNames.get(ownerId);
    if (!name) continue;
    const mine = state.me && ownerId === state.me.id;
    const want = mine ? `${friendlyName(name, ownerId)} (${t('common.you')})` : friendlyName(name, ownerId);
    const existing = domeTags.get(ownerId);
    if (existing && existing.userData.text === want) continue;
    if (existing) dome.remove(existing);
    const tag = nameSprite(want);
    tag.position.y = 5.3;
    // Cap wide plates so the chip never outruns the dome it labels.
    const maxW = 3.6;
    if (tag.scale.x > maxW) tag.scale.multiplyScalar(maxW / tag.scale.x);
    tag.userData.baseScale = tag.scale.clone();
    tag.userData.isTarget = 'neighborplate';
    tag.userData.ownerId = ownerId;
    tag.userData.text = want;
    dome.add(tag);
    domeTags.set(ownerId, tag);
  }
}

// --- client state ------------------------------------------------------------------
const state = {
  me: null, // { id, nickname, token, inventory, items, plot }
  commons: {},
  recipes: [],
  growthScale: 1,
  joined: false,
  feastActive: false,
  inside: null, // ownerId of the dome we're standing inside, or null
  sentNickname: null, // what the player typed at the join screen
  savedNickname: null, // what auto-rejoin will send (set at startup)
  market: null, // neighborhood market state
  bushels: 0,
  hasHarvested: false, // the gold guide ring retires after the first harvest
  harvestWatch: null, // {at, total} while a harvest request is in flight
  lastFeastNoticeAt: 0, // stacked feast notices collapse to one toast
};

const ui = new UI({
  onJoin: (nickname, token) => {
    state.sentNickname = nickname; // for the "name was taken" toast on welcome
    const id = loadIdentity();
    net.connect(nickname, token, false, id.session, state.invitedBy);
  },
  onSignInRequest: async ({ email, nickname, mode }) => {
    try {
      const r = await fetch('/api/auth/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, nickname, mode, token: loadIdentity().token }),
      });
      const data = await r.json();
      if (r.ok) {
        ui.toast(t('auth.sent'), 8000);
        return { ok: true, dev: data.dev === true };
      }
      ui.toast(
        data.error === 'invalid-email'
          ? t('auth.errEmail')
          : data.error === 'name-taken'
            ? t('auth.errNameTaken')
            : data.error === 'no-account'
              ? t('auth.errNoAccount')
              : data.error === 'email-exists'
                ? t('auth.errEmailExists')
                : t('auth.errSend')
      );
      return { ok: false };
    } catch {
      ui.toast(t('auth.errOffice'));
      return { ok: false };
    }
  },
  onInteract: (kind, payload) => net.send({ t: MSG.INTERACT, kind, payload }),
  onEmote: (kind) => net.send({ t: MSG.EMOTE, kind }),
  onRecenter: () => input.recenter(),
  onPaintDome: (color) => net.send({ t: MSG.INTERACT, kind: 'paintDome', payload: { color } }),
  onPhotoDome: uploadDomePhoto,
  onClearDomeTexture: () => postDomeTexture(null),
  onSetFlag: (patch) => net.send({ t: MSG.INTERACT, kind: 'setFlag', payload: patch }),
  onFlagPhoto: uploadFlagPhoto,
  onClearFlag: () => net.send({ t: MSG.INTERACT, kind: 'setFlag', payload: { color: null, texture: null } }),
  onMarket: (msg) => net.send({ t: MSG.MARKET, ...msg }),
  onExitDome: () => exitDome(),
  onEnterDome: (ownerId) => enterDome(ownerId),
  onRequestDome: (ownerId) =>
    net.send({ t: MSG.INTERACT, kind: 'domeEnter', payload: { ownerId } }),
  onDm: (peerId, text) => net.send({ t: MSG.CHAT, text, toId: peerId }),
  onLeaveNote: (targetId, text) =>
    net.send({ t: MSG.INTERACT, kind: 'leaveNote', payload: { targetId, text } }),
  onPierCast: (spot) => startFishing(spot),
});

/** Downscale a photo to a dome-friendly JPEG data URL, then upload it. */
async function uploadDomePhoto(file) {
  if (!file) return;
  const bitmap = await createImageBitmap(file);
  const size = 512;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext('2d');
  // Cover-crop to square.
  const side = Math.min(bitmap.width, bitmap.height);
  ctx.drawImage(
    bitmap,
    (bitmap.width - side) / 2,
    (bitmap.height - side) / 2,
    side,
    side,
    0,
    0,
    size,
    size
  );
  bitmap.close?.();
  const dataUrl = cv.toDataURL('image/jpeg', 0.75);
  const res = await postDomeTexture(dataUrl);
  if (res.ok) ui.toast(t('paint.sparkle'));
  else
    ui.toast(
      res.error === 'image-too-large' ? t('paint.tooBig') : t('paint.didNotStick')
    );
}

/** A flag-sized image: small, base64, straight over the websocket. */
async function uploadFlagPhoto(file) {
  if (!file) return;
  try {
    const bitmap = await createImageBitmap(file);
    const cv = document.createElement('canvas');
    cv.width = 200;
    cv.height = 108;
    const ctx = cv.getContext('2d');
    // Fill with the brand cream first: a fresh canvas is transparent, and
    // JPEG flattens transparency to black (Blake's "black quad with a
    // magenta splash" was his design on a transparent canvas → black bg).
    ctx.fillStyle = '#fff8ec';
    ctx.fillRect(0, 0, 200, 108);
    const side = Math.min(bitmap.width, bitmap.height);
    ctx.drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      200,
      108
    );
    bitmap.close?.();
    const dataUrl = cv.toDataURL('image/jpeg', 0.72);
    net.send({ t: MSG.INTERACT, kind: 'setFlag', payload: { texture: dataUrl } });
    ui.toast(t('paint.sparkle'), 4000);
  } catch {
    ui.toast(t('paint.didNotStick'), 4000);
  }
}

async function postDomeTexture(imageData) {
  try {
    const token = localStorage.getItem('dg-token');
    const r = await fetch('/api/dome/texture', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, imageData }),
    });
    return r.ok ? { ok: true } : { ok: false, error: String(r.status) };
  } catch {
    return { ok: false, error: 'network' };
  }
}

const chat = new Chat({
  onSend: (text) => net.send({ t: MSG.CHAT, text }),
});
chat.knownNames = () => ui.playerNames;

// --- net --------------------------------------------------------------------------------
const net = new Net({
  onStatus: (s) => {
    if (s === 'reconnecting' && state.joined) ui.toast(t('notice.reconnecting'));
  },
  onMessage: (msg) => handleMessage(msg),
});

/** Translate server-generated lines: key + semantic params, text fallback. */
function localize(key, params) {
  if (!key) return params?.text;
  const p = { ...(params || {}) };
  if (p.crop) p.crop = content('crop', p.crop, p.crop);
  if (p.fish) p.what = content('fish', p.fish, p.fish);
  if (p.tool) p.what = t(p.tool === 'can' ? 'shed.toolCan' : 'shed.toolShovel');
  if (p.recipeId) p.recipe = content('recipe', p.recipeId, p.recipe);
  if (typeof p.n === 'number') {
    p.s = p.n > 1 ? 's' : '';
    p.sem = getLang() === 'es' ? (p.n > 1 ? 'semillas' : 'semilla') : '';
  }
  return t(key, p);
}

function noticeText(msg) {
  return msg.key ? localize(msg.key, msg.params) : msg.text;
}

function handleMessage(msg) {
  switch (msg.t) {
    case MSG.WELCOME: {
      state.me = msg.you;
      state.growthScale = msg.growthScale || 1;
      state.commons = msg.world.commons;
      state.recipes = msg.world.recipes;
      // Returning gardeners skip the guide ring; first-timers get the thread.
      state.hasHarvested = Object.values(msg.you.stats?.harvests || {}).some((n) => n > 0);
      updateGuideRing();
      localStorage.setItem('dg-token', msg.token);
      // Keep the saved identity in sync with what the server actually gave
      // us (the server may suffix a taken name: "Grace" -> "Grace 2").
      localStorage.setItem('dg-nick', msg.you.nickname);
      const wanted = state.sentNickname || state.savedNickname;
      if (wanted && msg.you.nickname !== wanted) {
        ui.toast(t('profile.welcomeBack', { name: friendlyName(msg.you.nickname, msg.you.id) }), 6000);
      }
      state.sentNickname = null;
      state.invitedBy = null; // the invite is spent once we're in
      for (const plot of msg.plots) addPlot(plot);
      syncBoats(msg.boats);
      // Every known neighbor — online or not — so nameplates and "where
      // is X?" answers work even when a garden sits empty.
      for (const rp of msg.roster || []) {
        ui.playerNames.set(rp.id, rp.nickname);
        plotOwnerNames.set(rp.id, rp.nickname);
        ui.setPlayerPronouns(rp.id, rp.pronouns);
      }
      refreshDomeTags();
      for (const p of msg.players) {
        ui.playerNames.set(p.id, p.nickname);
        plotOwnerNames.set(p.id, p.nickname);
        ui.setPlayerStats(p.id, p.stats);
        ui.setPlayerNotes(p.id, p.notes);
        ui.setPlayerPronouns(p.id, p.pronouns);
        if (!avatars.has(p.id))
          createAvatar(p.id, p.nickname, p.x, p.z, p.rot, {
            pronouns: p.pronouns,
            bodyColor: p.bodyColor,
            skinTone: p.skinTone,
          });
      }
      refreshDomeTags();
      ui.me = state.me;
      ui.setMe(state.me.id);
      ui.setInventory(state.me.inventory);
      ui.setItems(state.me.items);
      ui.setHunger(state.me.stats?.hungry ?? 0);
      ui.setShedStash(msg.shedStash);
      ui.setCommons(state.commons);
      ui.setRecipes(state.recipes);
      ui.setCookbook(msg.world.cookbook);
      shelf.update(state.commons);
      if (msg.market) {
        state.market = msg.market;
        state.bushels = msg.market.you?.bushels ?? 0;
        ui.setMarket(msg.market);
        ui.setBushels(state.bushels);
      }
      if (!state.joined) {
        state.joined = true;
        document.body.classList.add('playing'); // reveals the touch walk pad
        ui.showGame();
        chat.addLine(
          null,
          msg.isNew === false
            ? t('chat.welcomeBack', { name: friendlyName(msg.you.nickname, msg.you.id) })
            : t('chat.welcome', { name: friendlyName(msg.you.nickname, msg.you.id) }),
          { system: true }
        );
        // A taken name is refused at the join screen now; if the server ever
        // hands back a different name, explain it kindly.
        if (
          state.sentNickname &&
          msg.you.nickname !== state.sentNickname &&
          msg.you.nickname.toLowerCase().startsWith(state.sentNickname.toLowerCase())
        ) {
          ui.toast(
            t('profile.suffixGuest', { wanted: state.sentNickname, got: msg.you.nickname }),
            7000
          );
        }
        state.sentNickname = null;
      }
      break;
    }
    case MSG.PLAYER_JOINED: {
      const p = msg.player;
      ui.playerNames.set(p.id, p.nickname);
      plotOwnerNames.set(p.id, p.nickname);
      ui.setPlayerStats(p.id, p.stats);
      ui.setPlayerNotes(p.id, p.notes);
      ui.setPlayerPronouns(p.id, p.pronouns);
      if (!avatars.has(p.id))
        createAvatar(p.id, p.nickname, p.x, p.z, p.rot, {
          pronouns: p.pronouns,
          bodyColor: p.bodyColor,
          skinTone: p.skinTone,
        });
      refreshDomeTags();
      break;
    }
    case MSG.BOATS: {
      syncBoats(msg.boats);
      break;
    }
    case MSG.PLAYER_NOTE: {
      ui.setPlayerNotes(msg.id, msg.notes);
      break;
    }
    case MSG.PLAYER_PROFILE: {
      applyAvatarProfile(msg.id, msg);
      ui.playerNames.set(msg.id, msg.nickname ?? ui.playerNames.get(msg.id));
      plotOwnerNames.set(msg.id, ui.playerNames.get(msg.id));
      ui.setPlayerPronouns(msg.id, msg.pronouns);
      refreshDomeTags();
      if (state.me && msg.id === state.me.id) {
        Object.assign(state.me, {
          nickname: msg.nickname ?? state.me.nickname,
          pronouns: msg.pronouns,
          bodyColor: msg.bodyColor,
          skinTone: msg.skinTone,
          slug: msg.slug ?? state.me.slug,
        });
        ui.me = state.me;
      }
      break;
    }
    case MSG.MARKET_STATE: {
      state.market = msg;
      state.bushels = msg.you?.bushels ?? state.bushels;
      ui.setMarket(msg);
      ui.setBushels(state.bushels);
      break;
    }
    case MSG.BUSHELS: {
      if (msg.playerId !== state.me?.id) break; // sent only to the earner
      state.bushels = Math.max(0, state.bushels + msg.amount);
      ui.setBushels(state.bushels);
      if (msg.amount > 0) ui.toast(t('toast.bushe', { n: msg.amount }), 2500);
      break;
    }
    case MSG.PLAYER_LEFT: {
      const av = avatars.get(msg.id);
      if (av) {
        scene.remove(av.group);
        avatars.delete(msg.id);
      }
      break;
    }
    case MSG.PLAYER_STATES: {
      for (const s of msg.states) {
        const av = avatars.get(s.id);
        if (!av) continue;
        av.target.x = s.x;
        av.target.z = s.z;
        av.target.rot = s.rot;
      }
      break;
    }
    case MSG.INVENTORY: {
      if (state.me && msg.inventory) {
        state.me.inventory = msg.inventory;
        ui.setInventory(msg.inventory);
        if (!document.getElementById('recipe-panel').hidden) ui.renderRecipes();
        if (!document.getElementById('commons-panel').hidden) ui.renderCommons();
        // Retire the guide ring only on a real harvest: a harvest request is
        // in flight and this inventory grew because of it. (A basket peak
        // above the starter kit is not a signal — gifts count too.)
        const total = CROP_IDS.reduce((sum, c) => sum + (msg.inventory[c] || 0), 0);
        const watch = state.harvestWatch;
        if (watch && Date.now() - watch.at < 5000 && total > watch.total) {
          state.harvestWatch = null;
          if (!state.hasHarvested) {
            state.hasHarvested = true;
            updateGuideRing();
          }
        } else if (watch && Date.now() - watch.at >= 5000) {
          state.harvestWatch = null; // the harvest fizzled; stop watching
        }
      }
      break;
    }
    case MSG.ITEMS_CHANGED: {
      if (state.me && msg.items) {
        state.me.items = msg.items;
        ui.setItems(msg.items);
      }
      break;
    }
    case MSG.SHED_STASH: {
      ui.setShedStash(msg.shedStash);
      break;
    }
    case MSG.HUNGRY: {
      if (state.me && msg.playerId === state.me.id) {
        state.me.stats = state.me.stats || {};
        state.me.stats.hungry = msg.hungry;
        ui.setHunger(msg.hungry);
        if (!document.getElementById('profile-panel').hidden) ui.renderStory(ui.me);
      }
      break;
    }
    case MSG.DOME_ENTER_OK: {
      enterDome(msg.ownerId);
      break;
    }
    case MSG.FED: {
      state.fedUntil = msg.fedUntil;
      ui.toast(t('toast.fed'), 5000);
      break;
    }
    case MSG.PLOT_CHANGED: {
      addPlot(msg.plot);
      break;
    }
    case MSG.COMMONS_CHANGED: {
      state.commons = msg.commons;
      shelf.update(msg.commons);
      ui.setCommons(msg.commons);
      break;
    }
    case MSG.RECIPES_CHANGED: {
      state.recipes = msg.recipes;
      ui.setRecipes(msg.recipes);
      if (msg.cookbook) ui.setCookbook(msg.cookbook);
      break;
    }
    case MSG.FEAST_STARTED: {
      state.feastActive = true;
      feastLights.visible = true;
      ui.feastStarted(msg.recipeId, msg.endsAt, msg.startedBy);
      chat.addLine(null, t('notice.feastStarted', { who: msg.startedBy }), {
        system: true,
      });
      // A gentle nudge, never a nag: hungriness eases at the table.
      if ((state.me?.stats?.hungry ?? 0) > 0) ui.toast(t('hint.hungerFeast'), 5000);
      break;
    }
    case MSG.FEAST_ENDED: {
      state.feastActive = false;
      ui.feastEnded(msg.recipeId);
      if (msg.cookbook) ui.setCookbook(msg.cookbook);
      feastLights.visible = false;
      // Signpost the long journey to water: the pier and boats live ~70
      // units north, and nothing in the village points there. One toast,
      // after the first feast, then silence.
      if (!localStorage.getItem('dg-docksHinted')) {
        localStorage.setItem('dg-docksHinted', '1');
        ui.toast(t('hint.docksNorth'), 8000);
      }
      break;
    }
    case MSG.CHAT: {
      // Whispers arrive privately; public chat stays in the plaza log.
      if (msg.dm) {
        const text = msg.key ? localize(msg.key, msg.params) : msg.text;
        ui.noteDm(msg.fromId, 'them', text);
        break;
      }
      const text = msg.key ? localize(msg.key, msg.params) : msg.text;
      chat.addLine(friendlyName(msg.nickname, msg.id), text);
      break;
    }
    case MSG.EMOTE: {
      showEmote(msg.id, msg.kind);
      break;
    }
    case MSG.NOTICE: {
      const text = noticeText(msg);
      chat.addLine(null, text, { system: true });
      // Stacked feast notices collapse to one line — four "feasted at the
      // table" toasts in a row reads as spam, not a neighborhood.
      const now = Date.now();
      const feastish = msg.key === 'notice.feastFed' || msg.key === 'notice.feastStarted';
      if (!feastish || now - state.lastFeastNoticeAt > 8000) {
        state.lastFeastNoticeAt = now;
        ui.toast(text);
      }
      break;
    }
    case MSG.ERROR: {
      const key = msg.code ? `err.${msg.code}` : null;
      ui.toast(key && has(key) ? t(key) : msg.message || t('err.default'));
      break;
    }
  }
}

// --- input + tap interaction ----------------------------------------------------------
const input = new Input(canvas);
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

function distToMyAvatar(pos) {
  const av = avatars.get(state.me?.id);
  if (!av) return Infinity;
  return Math.hypot(pos.x - av.group.position.x, pos.z - av.group.position.z);
}

input.onTap = (clientX, clientY) => {
  if (!state.joined || !state.me) return;
  // While a line is cast, any tap is the reel — no world interaction.
  if (fishing.active) {
    reelFishing();
    return;
  }
  pointer.set((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);

  // 1) Neighbors: tap a person to gift them.
  const avatarHits = raycaster.intersectObjects(
    [...avatars.values()].map((a) => a.group),
    true
  );
  let personHit = avatarHits.find((h) => h.object.userData.playerId);
  let personHitId = personHit ? personHit.object.userData.playerId : null;
  // Screen-space fallback: on small screens a neighbor can be a few pixels
  // wide, so taps within ~48px of one count as tapping them.
  if (!personHit) {
    let bestId = null;
    let bestD = 48;
    for (const [id, av] of avatars) {
      if (id === state.me.id) continue;
      const v = new THREE.Vector3(av.group.position.x, 1.2, av.group.position.z).project(camera);
      if (v.z > 1) continue; // behind the camera
      const sx = ((v.x + 1) / 2) * window.innerWidth;
      const sy = ((-v.y + 1) / 2) * window.innerHeight;
      const d = Math.hypot(sx - clientX, sy - clientY);
      if (d < bestD) {
        bestD = d;
        bestId = id;
      }
    }
    if (bestId) {
      const av = avatars.get(bestId);
      personHit = { point: av.group.position };
      personHitId = bestId;
    }
  }
  if (personHit) {
    const id = personHitId;
    if (id === state.me.id) return;
    if (distToMyAvatar(personHit.point) > 5) {
      ui.toast(t('hint.walkToShare'));
      return;
    }
    // Tapping a person opens their card: stats, share, invite, whisper.
    ui.openNeighbor(id, ui.playerNames.get(id) || t('common.aNeighbor'));
    return;
  }

  // 2) Communal buildings, floating markers, fishing docks, and domes.
  const docks = [];
  for (const child of scene.children) {
    if (child.userData.isTarget === 'fish') docks.push(child);
  }
  // Inside a room, only the room answers taps — the world outside is a
  // picture on the wall and nothing else should intercept your finger.
  const tapTargets =
    state.inside != null
      ? [interiors.get(state.inside)].filter(Boolean)
      : [
          shed,
          kitchen,
          picnic,
          stall,
          ...docks,
          kitchenMarker,
          shedMarker,
          stallMarker,
          ...[...domes.values()].filter((d) => d.visible),
          ...[...boats.values()],
        ];
  const buildingHits = raycaster.intersectObjects(tapTargets, true);
  const buildingHit = buildingHits[0];
  if (buildingHit) {
    let obj = buildingHit.object;
    while (obj && !obj.userData.isTarget) obj = obj.parent;
    const kind = obj?.userData.isTarget;
    // A nameplate answers from anywhere: it's a signpost, not a doorknob.
    if (kind === 'neighborplate') {
      ui.openNeighbor(obj.userData.ownerId, plotOwnerNames.get(obj.userData.ownerId));
      return;
    }
    // Inside a room the avatar parks outside the dome: the room answers
    // taps regardless of where the body stands.
    if (kind === 'room') {
      ui.toast(t('hint.insideTap'), 4000);
      return;
    }
    if (distToMyAvatar(buildingHit.point) > 6) {
      ui.toast(t('hint.closer'));
      return;
    }
    if (kind === 'fish') {
      ui.openPier(obj.userData.spot);
      return;
    }
    if (kind === 'boat') {
      const b = boatsState.get(obj.userData.boatId);
      if (!b) return;
      if (b.takenBy == null) {
        if (distToMyAvatar(obj.position) > 7) {
          ui.toast(t('boat.closer'));
          return;
        }
        net.send({ t: MSG.INTERACT, kind: 'borrowBoat', payload: { boatId: b.id } });
        ui.toast(t('boat.borrowed'), 5000);
      } else if (b.takenBy === state.me.id) {
        net.send({ t: MSG.INTERACT, kind: 'dockBoat', payload: {} });
        ui.toast(t('boat.docked'), 5000);
      } else {
        ui.toast(t('boat.taken'), 4000);
      }
      return;
    }
    if (kind === 'dome') {
      const ownerId = obj.userData.ownerId;
      if (state.inside === ownerId) return exitDome();
      if (ownerId === state.me.id) return enterDome(ownerId);
      // Someone else's dome: only invited neighbors may step inside.
      net.send({ t: MSG.INTERACT, kind: 'domeEnter', payload: { ownerId } });
      return;
    }
    if (kind === 'room') {
      ui.toast(t('hint.insideTap'), 4000);
      return;
    }
    if (kind === 'shed') ui.openSheetSafe('shed-panel', () => ui.renderShed());
    else if (kind === 'market') ui.openSheetSafe('market-panel', () => ui.renderMarket());
    else if (kind === 'kitchen') ui.openSheetSafe('recipe-panel', () => ui.renderRecipes());
    else if (kind === 'table') {
      if (state.feastActive) {
        // Tapping the table takes your seat for real.
        net.send({ t: MSG.INTERACT, kind: 'gather', payload: {} });
        ui.toast(t('hint.seatTap'), 5000);
      } else {
        ui.toast(t('hint.tableInfo'));
      }
    }
    return;
  }

  // 3) Garden cells.
  const hits = raycaster.intersectObjects([...plotGroups.values()], true);
  const hit = hits.find((h) => h.object.userData.isCell);
  if (!hit) return;
  const cellGroup = hit.object.parent;
  const ownerId = cellGroup.userData.plotOwnerId;
  const cellIndex = hit.object.userData.cellIndex;
  const worldPos = new THREE.Vector3();
  cellGroup.getWorldPosition(worldPos);
  if (distToMyAvatar(worldPos) > 5) {
    ui.toast(t('hint.closerPlot'));
    return;
  }
  const plot = plots.get(ownerId);
  const liveCell = plot?.cells?.[cellIndex];
  const now = Date.now();
  const items = state.me.items || {};
  const hasCan = (items.tools?.can || 0) > 0;

  if (ownerId !== state.me.id) {
    // Helping a neighbor: water their thirsty crops for them.
    const name = ui.playerNames.get(ownerId) || t('common.aNeighbor');
    if (liveCell?.crop && !liveCell.watered && clientStage(liveCell, now, state.growthScale) < 3) {
      if (!hasCan) {
        ui.toast(t('hint.needCan'));
        return;
      }
      net.send({
        t: MSG.INTERACT,
        kind: 'water',
        target: { cell: cellIndex },
        payload: { ownerId },
      });
      ui.toast(t('notice.wateredYou', { who: name }));
    } else {
      ui.toast(t('hint.neighborGarden', { name }));
    }
    return;
  }
  if (!liveCell || !liveCell.crop) {
    ui.pickCropForCell(cellIndex);
    return;
  }
  const stage = clientStage(liveCell, now, state.growthScale);
  if (stage === 3) {
    // Watch this harvest: when the inventory answer grows the basket, the
    // gold guide ring retires. A gifted crop must NOT retire it early.
    state.harvestWatch = {
      at: Date.now(),
      total: CROP_IDS.reduce((s, c) => s + (state.me?.inventory?.[c] || 0), 0),
    };
    net.send({ t: MSG.INTERACT, kind: 'harvest', target: { cell: cellIndex } });
  } else if (!liveCell.watered) {
    if (!hasCan) {
      ui.toast(t('hint.needCan'));
      return;
    }
    net.send({ t: MSG.INTERACT, kind: 'water', target: { cell: cellIndex } });
  } else {
    ui.toast(t('hint.growing'));
  }
};

// Send direction at 10 Hz.
setInterval(() => {
  if (!state.joined || state.inside != null) return; // inside: look, don't wander
  const d = input.getDirection();
  net.send({ t: MSG.MOVE, dx: +d.x.toFixed(2), dz: +d.z.toFixed(2), run: input.getRun() });
}, 100);

// --- identity bootstrap: magic link (?auth=), saved session, guest token -----
const saved = loadIdentity();
state.savedNickname = saved.nickname;
state.invitedBy = new URLSearchParams(location.search).get('invitedBy');

function startNet() {
  const id = loadIdentity();
  // Session (account) wins; then guest token+nickname; else the join screen.
  if (id.session || (id.token && id.nickname)) {
    net.connect(id.nickname, id.token, false, id.session, state.invitedBy);
  }
}

async function handleMagicToken(authToken) {
  try {
    const r = await fetch('/api/auth/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: authToken }),
    });
    const data = await r.json();
    if (r.ok && data.session) {
      saveIdentity({ session: data.session });
      const url = new URL(location.href);
      url.searchParams.delete('auth');
      history.replaceState(null, '', url);
      ui.toast(t('auth.signedIn'));
      startNet();
      return;
    }
    ui.toast(
      data.error === 'expired' ? t('auth.errExpired') : t('auth.errToken')
    );
  } catch {
    ui.toast(t('auth.errOffice'));
  }
}

if (new URLSearchParams(location.search).get('auth')) {
  handleMagicToken(new URLSearchParams(location.search).get('auth'));
} else {
  startNet();
}

// --- render loop ---------------------------------------------------------------------------
const clock = new THREE.Clock();
let visualAccum = 0;

function animate() {
  requestAnimationFrame(animate);
  // NOTE: getDelta() first — getElapsedTime() would consume the delta and
  // leave dt ≈ 0, freezing all interpolation.
  const dt = Math.min(0.1, clock.getDelta());
  const t = clock.elapsedTime;

  // Interpolate avatars toward server targets.
  for (const av of avatars.values()) {
    const g = av.group;
    g.position.x += (av.target.x - g.position.x) * Math.min(1, dt * 10);
    g.position.z += (av.target.z - g.position.z) * Math.min(1, dt * 10);
    let dr = av.target.rot - g.rotation.y;
    while (dr > Math.PI) dr -= Math.PI * 2;
    while (dr < -Math.PI) dr += Math.PI * 2;
    g.rotation.y += dr * Math.min(1, dt * 10);
    // Ride the terrain (flat in the neighborhood, uphill on the hills) —
    // or the rowboat, when one is under you.
    let groundY = heightAt(g.position.x, g.position.z);
    for (const bs of boatsState.values()) {
      if (bs.takenBy === g.userData.playerId) {
        groundY = Math.max(STREAM.waterY, groundY) + 0.34;
      }
    }
    g.position.y = groundY + Math.sin(t * 2 + g.position.x) * 0.03;
    // Wading: standing in the river or lake gets a soft expanding ripple
    // ring (and the occasional droplet) — water should feel like water.
    const inWater = groundY < STREAM.waterY - 0.02;
    if (inWater) {
      if (t - av.rippleAt > 0.75) {
        av.rippleAt = t;
        spawnRipple(g.position.x, g.position.z);
        if (Math.random() < 0.3) spawnDroplet(g.position);
      }
    } else av.rippleAt = t;
    if (av.emote && performance.now() > av.emoteUntil) {
      g.remove(av.emote);
      av.emote = null;
    }
  }

  updateRipples(dt);
  updateWaterShimmer(t);

  // Ambient fish cruise the stream every frame.
  for (const f of ambientFish) updateFish(f, t, dt);

  // Camera: orbit/zoom controlled, eased toward the player. The default
  // yaw/pitch/dist *is* the classic 3/4 view; 🧭 recenter eases back to it.
  input.updateCamera(dt);
  // Inside a dome the camera must stay within the shell: close orbit,
  // gentle pitch band — look around, but never through a wall.
  if (state.inside != null) {
    input.target.dist = Math.min(Math.max(input.target.dist, 1.4), 3);
    input.camera.dist = Math.min(Math.max(input.camera.dist, 1.4), 3);
    input.target.pitch = Math.min(Math.max(input.target.pitch, 0.05), 0.9);
    input.camera.pitch = Math.min(Math.max(input.camera.pitch, 0.05), 0.9);
  }
  const me = avatars.get(state.me?.id);
  // Inside a dome, the camera orbits the room instead of the avatar.
  const insideDome = state.inside != null ? domes.get(state.inside) : null;
  let camTarget;
  if (insideDome) {
    camTarget = new THREE.Vector3(insideDome.position.x, 1.0, insideDome.position.z);
  } else if (me) {
    camTarget = new THREE.Vector3(
      me.group.position.x,
      me.group.position.y + 1.2,
      me.group.position.z
    );
  }
  if (camTarget) {
    const { yaw, pitch, dist } = input.camera;
    const horiz = Math.cos(pitch) * dist;
    const offset = new THREE.Vector3(
      Math.sin(yaw) * horiz,
      Math.sin(pitch) * dist,
      Math.cos(yaw) * horiz
    );
    camera.position.lerp(camTarget.clone().add(offset), Math.min(1, dt * 6));
    camera.lookAt(camTarget);
  } else {
    camera.position.set(0, 18, 24);
    camera.lookAt(0, 0, 0);
  }

  // A dome between the camera and the player fades so it never walls you in.
  const focus = insideDome
    ? new THREE.Vector3(insideDome.position.x, insideDome.position.y + 1.2, insideDome.position.z)
    : me
      ? me.group.position.clone().setY(me.group.position.y + 1.2)
      : null;
  if (focus) {
    const a = camera.position;
    const b = focus;
    for (const [ownerId, dome] of domes) {
      if (ownerId === state.inside) continue;
      const c = new THREE.Vector3(dome.position.x, 1.9, dome.position.z);
      const ab = b.clone().sub(a);
      const tParam = Math.max(0, Math.min(1, c.clone().sub(a).dot(ab) / (ab.lengthSq() || 1)));
      const closest = a.clone().add(ab.multiplyScalar(tParam));
      const blocking = closest.distanceTo(c) < 3.1;
      const shell = dome.userData.shell;
      if (shell && dome.userData.faded !== blocking) {
        dome.userData.faded = blocking;
        shell.material.transparent = blocking;
        shell.material.opacity = blocking ? 0.32 : 1;
        shell.material.needsUpdate = true;
      }
    }
  }
  // The pagoda fades when you stand under it, so the roof never hides you —
  // and when the camera itself comes near the canopy, before the eaves can
  // hard-clip the near plane at eye height.
  const camAtCanopy =
    Math.hypot(camera.position.x - pagoda.position.x, camera.position.z - pagoda.position.z) <
      5.4 && camera.position.y > 1.8 && camera.position.y < 6.8;
  const underPagoda =
    (focus && Math.hypot(focus.x - pagoda.position.x, focus.z - pagoda.position.z) < 4.0) ||
    camAtCanopy;
  if (pagoda.userData.faded !== underPagoda) {
    pagoda.userData.faded = underPagoda;
    for (const m of pagoda.userData.fadeMats) {
      m.transparent = underPagoda;
      m.opacity = underPagoda ? 0.3 : 1;
      m.depthWrite = !underPagoda;
      m.needsUpdate = true;
    }
  }

  // Nameplates: dim + shrink with distance, hide when far, and fade when a
  // dome stands between the camera and the plate (same idea as the shell
  // fade above — plates used to float over everything as debug text).
  fadePlates(t);

  // The home flag flutters.
  const myDome = state.me ? domes.get(state.me.id) : null;
  if (myDome?.userData.flag) {
    myDome.userData.flag.rotation.y = Math.sin(t * 2.2) * 0.22;
  }
  // Lily pads ride a slow swell (still water under reduced motion).
  if (!REDUCED_MOTION) {
    for (const p of lilyPads) {
      p.mesh.position.y = p.baseY + Math.sin(t * 1.1 + p.phase) * 0.02;
    }
  }
  // Inside a room, neighbors walking past the doorway would fill the view
  // with a capsule wall — tuck anyone inside the room volume away.
  if (insideDome) {
    for (const av of avatars.values()) {
      const near =
        Math.hypot(
          av.group.position.x - insideDome.position.x,
          av.group.position.z - insideDome.position.z
        ) < 4.6; // the doorway camera is ~2.5 out; anything closer fills the view
      av.group.visible = !near;
    }
  } else {
    for (const av of avatars.values()) av.group.visible = true;
  }

  // Refresh crop visuals + proximity highlight ~4 Hz.
  visualAccum += dt;
  if (visualAccum > 0.25) {
    visualAccum = 0;
    const now = Date.now();
    for (const [ownerId, g] of plotGroups) {
      const plot = plots.get(ownerId);
      if (plot) updatePlotVisuals(g, plot, now, state.growthScale);
    }
    animatePlots(plotGroups.values(), t);
    updateHighlight();
  }

  // Gentle pulse on the highlight ring.
  if (highlightRing.visible) {
    const pulse = 1 + Math.sin(t * 4) * 0.12;
    highlightRing.scale.setScalar(pulse);
  }
  // Floating markers bob so they catch the eye.
  shedMarker.position.y = 3.6 + Math.sin(t * 1.6) * 0.15;
  stallMarker.position.y = 3.4 + Math.sin(t * 1.6 + 0.7) * 0.15;
  kitchenMarker.position.y = 4.6 + Math.sin(t * 1.6 + 1.3) * 0.15;

  renderer.render(scene, camera);
}

/** Nameplates: distance fade (dim + smaller past ~25 units, hidden when
 *  very far) plus the dome-occlusion fade — a plate whose neighbor stands
 *  behind a dome softens instead of floating over the roof. */
const _platePos = new THREE.Vector3();
const _plateSeg = new THREE.Vector3();
function fadePlates() {
  const a = camera.position;
  for (const av of avatars.values()) {
    const plate = av.tag;
    if (!plate || !plate.userData.baseScale) continue;
    plate.getWorldPosition(_platePos);
    const dist = a.distanceTo(_platePos);
    if (dist > 70) {
      plate.visible = false;
      continue;
    }
    plate.visible = true;
    let opacity = 1;
    let k = 1;
    if (dist > 25) {
      k = Math.max(0.45, 25 / dist);
      opacity = Math.max(0.25, 1 - (dist - 25) / 40);
    }
    // Occlusion: a dome shell between camera and plate?
    _plateSeg.copy(_platePos).sub(a);
    const segLenSq = _plateSeg.lengthSq() || 1;
    for (const dome of domes.values()) {
      if (!dome.visible) continue;
      const cx = dome.position.x - a.x;
      const cz = dome.position.z - a.z;
      const tParam = Math.max(0, Math.min(1, (cx * _plateSeg.x + cz * _plateSeg.z) / segLenSq));
      const dx = a.x + cx - _platePos.x;
      const dz = a.z + cz - _platePos.z;
      if (Math.hypot(dx, dz) < 3.4 && tParam < 0.98) {
        opacity = Math.min(opacity, 0.25);
        break;
      }
    }
    plate.material.opacity = opacity;
    plate.scale.set(
      plate.userData.baseScale.x * k,
      plate.userData.baseScale.y * k,
      1
    );
  }
  // Dome name chips fade the same way (they hang above the shell).
  for (const tag of domeTags.values()) {
    if (!tag.userData.baseScale) continue;
    tag.getWorldPosition(_platePos);
    const dist = a.distanceTo(_platePos);
    if (dist > 80) {
      tag.visible = false;
      continue;
    }
    tag.visible = true;
    const k = dist > 30 ? Math.max(0.5, 30 / dist) : 1;
    tag.scale.set(tag.userData.baseScale.x * k, tag.userData.baseScale.y * k, 1);
    tag.material.opacity = dist > 30 ? Math.max(0.3, 1 - (dist - 30) / 50) : 1;
  }
}

/** Find the nearest interactable thing and light it up with a ring + hint. */
function updateHighlight() {
  if (!state.joined || !state.me) {
    highlightRing.visible = false;
    hintEl.hidden = true;
    if (updateHighlight.lastDoorSig) {
      updateHighlight.lastDoorSig = '';
      ui.setDomeDoor(null);
    }
    return;
  }
  const me = avatars.get(state.me.id);
  if (!me) return;
  const mx = me.group.position.x;
  const mz = me.group.position.z;

  const candidates = [];
  const nowMs = Date.now();
  // My garden cells.
  const myGroup = plotGroups.get(state.me.id);
  if (myGroup) {
    for (const cellGroup of myGroup.userData.cells) {
      const p = new THREE.Vector3();
      cellGroup.getWorldPosition(p);
      candidates.push({ x: p.x, z: p.z, range: 3.2, hint: t('hint.tendSquare') });
    }
  }
  // Neighbors' thirsty cells: offer to water for them (a kindness, no cost).
  for (const [ownerId, g] of plotGroups) {
    if (ownerId === state.me.id) continue;
    const plot = plots.get(ownerId);
    if (!plot) continue;
    const name = ui.playerNames.get(ownerId) || t('common.aNeighbor');
    plot.cells.forEach((cell, i) => {
      if (!cell?.crop || cell.watered) return;
      if (clientStage(cell, nowMs, state.growthScale) >= 3) return;
      const cellGroup = g.userData.cells[i];
      if (!cellGroup) return;
      const p = new THREE.Vector3();
      cellGroup.getWorldPosition(p);
      candidates.push({ x: p.x, z: p.z, range: 3.2, hint: t('hint.waterFor', { name }) });
    });
  }
  // Communal buildings.
  candidates.push({
    x: shed.position.x,
    z: shed.position.z,
    range: 4.5,
    hint: t('hint.shed'),
  });
  candidates.push({
    x: stall.position.x,
    z: stall.position.z,
    range: 4.5,
    hint: t('hint.market'),
  });
  candidates.push({
    x: kitchen.position.x,
    z: kitchen.position.z,
    range: 5,
    hint: t('hint.kitchen'),
  });
  candidates.push({
    x: picnic.position.x,
    z: picnic.position.z,
    range: 3.5,
    hint: state.feastActive ? t('hint.tableFeast') : t('hint.table'),
  });
  // Neighbors.
  for (const [id, av] of avatars) {
    if (id === state.me.id) continue;
    candidates.push({
      x: av.group.position.x,
      z: av.group.position.z,
      range: 4,
      hint: t('hint.shareWith', { name: av.nickname }),
    });
  }

  // The door button: stand beside any dome and it offers itself (your own
  // dome sits behind you at the default camera angle, so tapping can't find it).
  let doorId = null;
  let doorD = 6.5; // dome centers sit 0.38×plot-radius behind the garden edge
  for (const [ownerId, dome] of domes) {
    const d = Math.hypot(dome.position.x - mx, dome.position.z - mz);
    if (d < doorD) {
      doorD = d;
      doorId = ownerId;
    }
  }
  const doorSig =
    state.inside != null || doorId == null
      ? '' // already inside: the exit button speaks for itself
      : doorId === state.me.id
        ? `enter:${doorId}`
        : `visit:${doorId}:${ui.playerNames.get(doorId) || ''}`;
  if (doorSig !== updateHighlight.lastDoorSig) {
    updateHighlight.lastDoorSig = doorSig;
    if (!doorSig) ui.setDomeDoor(null);
    else if (doorSig.startsWith('enter')) ui.setDomeDoor({ mode: 'enter', ownerId: doorId });
    else
      ui.setDomeDoor({
        mode: 'visit',
        ownerId: doorId,
        name: ui.playerNames.get(doorId) || t('common.aNeighbor'),
      });
  }

  let best = null;
  let bestDist = Infinity;
  for (const c of candidates) {
    const d = Math.hypot(c.x - mx, c.z - mz);
    if (d < c.range && d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  if (best) {
    highlightRing.visible = true;
    highlightRing.position.set(best.x, 0.06, best.z);
    hintEl.textContent = best.hint;
    hintEl.hidden = false;
  } else {
    highlightRing.visible = false;
    hintEl.hidden = true;
  }
}

animate();

// Debug handle for devtools/tests (harmless in production: read-only conveniences).
window.__dg = {
  state,
  net,
  input,
  avatars,
  camera,
  ui,
  scene,
  domes,
  interiors,
  enterDome,
  exitDome,
  // Debug/testing handles for the terrain + fishing features.
  fishingSpots,
  startFishing,
  reelFishing,
  fishing,
};
