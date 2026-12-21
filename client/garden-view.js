import * as THREE from 'three';
import { CROPS, CROP_IDS } from '../shared/crops.js';
import { cellStage } from './growth.js';

// Garden plots: soil beds with 3x2 cells; crops grow through 4 stages.
// All procedural, all low-poly, colors from the cozy turquoise/gold palette.

const CELL = 1.35;
const soilMat = new THREE.MeshLambertMaterial({ color: 0x8a5a3b });
const bedMat = new THREE.MeshLambertMaterial({ color: 0xa9744f });
const fenceMat = new THREE.MeshLambertMaterial({ color: 0xf3e3c0 });
const readyRingMat = new THREE.MeshBasicMaterial({ color: 0xe9c46a });
const waterSheenMat = new THREE.MeshBasicMaterial({
  color: 0x2a9d8f,
  transparent: true,
  opacity: 0.35,
});

const sproutGeo = new THREE.ConeGeometry(0.16, 0.4, 5);
const sproutMat = new THREE.MeshLambertMaterial({ color: 0x69c9a8 });
const fruitGeo = new THREE.IcosahedronGeometry(0.3, 0);
const cropMats = Object.fromEntries(
  CROP_IDS.map((id) => [id, new THREE.MeshLambertMaterial({ color: CROPS[id].color })])
);
const ringGeo = new THREE.TorusGeometry(0.42, 0.05, 6, 18);
const sheenGeo = new THREE.CircleGeometry(0.5, 10);

export function cellLocalPosition(index) {
  const col = index % 3;
  const row = Math.floor(index / 3);
  return new THREE.Vector3((col - 1) * CELL, 0, (row - 0.5) * CELL);
}

export function createPlotGroup(plot) {
  const group = new THREE.Group();
  group.position.set(plot.x, 0, plot.z);
  group.rotation.y = Math.atan2(-plot.x, -plot.z); // face the commons
  group.userData.plotId = plot.id;

  // Soil bed
  const bed = new THREE.Mesh(new THREE.BoxGeometry(CELL * 3 + 0.5, 0.25, CELL * 2 + 0.5), bedMat);
  bed.position.y = 0.12;
  bed.receiveShadow = true;
  group.add(bed);

  // Little fence posts at corners
  const postGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.7, 5);
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    const post = new THREE.Mesh(postGeo, fenceMat);
    post.position.set(sx * (CELL * 1.5 + 0.25), 0.35, sz * (CELL + 0.25));
    group.add(post);
  }

  // Cells: invisible pick targets + per-cell visual groups
  group.userData.cells = [];
  for (let i = 0; i < 6; i++) {
    const cellGroup = new THREE.Group();
    const pos = cellLocalPosition(i);
    cellGroup.position.copy(pos);
    cellGroup.userData.cellIndex = i;
    cellGroup.userData.plotOwnerId = plot.ownerId;

    const pick = new THREE.Mesh(
      new THREE.BoxGeometry(CELL * 0.92, 0.6, CELL * 0.92),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    pick.position.y = 0.3;
    pick.userData.cellIndex = i;
    pick.userData.isCell = true;
    cellGroup.add(pick);

    const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.16, 8), soilMat);
    soil.position.y = 0.3;
    cellGroup.add(soil);

    const sheen = new THREE.Mesh(sheenGeo, waterSheenMat);
    sheen.rotation.x = -Math.PI / 2;
    sheen.position.y = 0.4;
    sheen.visible = false;
    cellGroup.userData.sheen = sheen;
    cellGroup.add(sheen);

    const plantGroup = new THREE.Group();
    plantGroup.position.y = 0.38;
    cellGroup.userData.plantGroup = plantGroup;
    cellGroup.add(plantGroup);

    const ring = new THREE.Mesh(ringGeo, readyRingMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.42;
    ring.visible = false;
    cellGroup.userData.readyRing = ring;
    cellGroup.add(ring);

    group.add(cellGroup);
    group.userData.cells.push(cellGroup);
  }

  // The first-timer thread: one gold ring around an empty square until the
  // first harvest — a single thing to pull, not a ledger to read.
  const guide = new THREE.Mesh(
    new THREE.RingGeometry(2.55, 2.75, 48),
    new THREE.MeshBasicMaterial({
      color: 0xe9c46a,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    })
  );
  guide.rotation.x = -Math.PI / 2;
  guide.position.y = 0.06;
  guide.visible = false;
  group.userData.guideRing = guide;
  group.add(guide);

  return group;
}

/** Rebuild a cell's crop visuals for its current stage. */
export function updatePlotVisuals(group, plot, now, growthScale = 1) {
  plot.cells.forEach((cell, i) => {
    const cellGroup = group.userData.cells[i];
    if (!cellGroup) return;
    const stage = cellStage(cell, now, growthScale);
    const pg = cellGroup.userData.plantGroup;
    // Rebuild plant visuals only when stage/crop changes.
    const key = `${cell.crop}:${stage}`;
    if (pg.userData.key === key) return;
    pg.userData.key = key;
    pg.clear();
    cellGroup.userData.sheen.visible = !!cell.crop && cell.watered && stage < 3;
    cellGroup.userData.readyRing.visible = stage === 3;
    if (!cell.crop) return;
    if (stage === 0) {
      const seed = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 5), soilMat);
      seed.position.y = 0.05;
      pg.add(seed);
    } else if (stage === 1) {
      const sprout = new THREE.Mesh(sproutGeo, sproutMat);
      sprout.position.y = 0.2;
      pg.add(sprout);
    } else {
      const fruit = new THREE.Mesh(fruitGeo, cropMats[cell.crop]);
      const s = stage === 2 ? 0.7 : 1.0;
      fruit.scale.setScalar(s);
      fruit.position.y = 0.3 * s;
      fruit.castShadow = true;
      pg.add(fruit);
      if (stage === 3) {
        // A gold sparkle for "ready!"
        const glow = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.09, 0),
          new THREE.MeshBasicMaterial({ color: 0xffe9a8 })
        );
        glow.position.y = 0.75;
        pg.add(glow);
        pg.userData.glow = glow;
      }
    }
  });
}

/** Gentle idle animation: ready crops bob, glows spin. */
export function animatePlots(plotGroups, t) {
  for (const group of plotGroups) {
    for (const cellGroup of group.userData.cells) {
      const ring = cellGroup.userData.readyRing;
      if (ring.visible) ring.rotation.z = t * 0.8;
      const pg = cellGroup.userData.plantGroup;
      if (pg.userData.glow) {
        pg.userData.glow.rotation.y = t * 2;
        pg.userData.glow.position.y = 0.75 + Math.sin(t * 3) * 0.05;
      }
    }
  }
}
