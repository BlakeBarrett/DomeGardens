import * as THREE from 'three';

// Communal kitchen, picnic table, feast dome, and the commons shelf whose
// crates/jars appear as the shared pile grows. All procedural low-poly.

const cream = new THREE.MeshLambertMaterial({ color: 0xf7ead0 });
const goldMat = new THREE.MeshLambertMaterial({ color: 0xe9c46a });
const turquoiseMat = new THREE.MeshLambertMaterial({ color: 0x2a9d8f });
const woodMat = new THREE.MeshLambertMaterial({ color: 0xa9744f });

// Mirrors server/commons.js shelfVisuals (client can't import server code).
function shelfVisuals(commons) {
  const total = Object.values(commons).reduce((sum, n) => sum + (n || 0), 0);
  return Math.min(12, Math.floor(total / 3));
}

export function createDomeHouse(radius = 4) {
  const group = new THREE.Group();
  // Geodesic feel: icosahedron shell, flat-shaded, with strut edges.
  const shell = new THREE.Mesh(
    new THREE.IcosahedronGeometry(radius, 1),
    new THREE.MeshLambertMaterial({ color: 0xf7ead0, flatShading: true })
  );
  shell.position.y = radius * 0.55;
  shell.scale.y = 0.75;
  shell.castShadow = true;
  group.add(shell);

  const struts = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(radius * 1.002, 1)),
    new THREE.LineBasicMaterial({ color: 0x2a9d8f })
  );
  struts.position.y = radius * 0.55;
  struts.scale.y = 0.75;
  group.add(struts);

  // Warm glowing door
  const door = new THREE.Mesh(
    new THREE.CircleGeometry(radius * 0.28, 12, Math.PI, Math.PI),
    new THREE.MeshBasicMaterial({ color: 0xffd98e })
  );
  door.position.set(0, radius * 0.3, radius * 0.93);
  group.add(door);

  // Chimney with a gentle puff anchor
  const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 1.1, 6), woodMat);
  chimney.position.set(radius * 0.4, radius * 0.95, 0);
  group.add(chimney);
  return group;
}

export function createKitchen() {
  const group = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(5, 2.2, 3.6), cream);
  base.position.y = 1.1;
  base.castShadow = true;
  group.add(base);
  // Half-dome roof
  const roof = new THREE.Mesh(
    new THREE.SphereGeometry(2.6, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: 0x2a9d8f, flatShading: true })
  );
  roof.position.y = 2.2;
  roof.scale.z = 0.72;
  group.add(roof);
  // Window glow
  const win = new THREE.Mesh(
    new THREE.CircleGeometry(0.55, 10),
    new THREE.MeshBasicMaterial({ color: 0xffe9a8 })
  );
  win.position.set(0, 1.3, 1.81);
  group.add(win);
  return group;
}

export function createPicnicTable() {
  const group = new THREE.Group();
  const top = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, 0.16, 8), woodMat);
  top.position.y = 0.75;
  top.castShadow = true;
  group.add(top);
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.75, 6), woodMat);
  leg.position.y = 0.37;
  group.add(leg);
  // Benches
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const bench = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.12, 0.4), goldMat);
    bench.position.set(Math.cos(a) * 2.3, 0.45, Math.sin(a) * 2.3);
    bench.rotation.y = -a;
    group.add(bench);
  }
  return group;
}

/** Commons shelf: crates and jars appear as the shared pile grows. */
export class CommonsShelf {
  constructor() {
    this.group = new THREE.Group();
    const shelfBoard = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.14, 0.9), woodMat);
    shelfBoard.position.y = 0.9;
    this.group.add(shelfBoard);
    for (const sx of [-1.6, 1.6]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.9, 5), woodMat);
      post.position.set(sx, 0.45, 0);
      this.group.add(post);
    }
    this.items = [];
    this.crateGeo = new THREE.BoxGeometry(0.5, 0.42, 0.5);
    this.jarGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.4, 8);
  }

  update(commons) {
    const want = shelfVisuals(commons);
    while (this.items.length < want) {
      const i = this.items.length;
      let mesh;
      if (i % 2 === 0) {
        mesh = new THREE.Mesh(this.crateGeo, woodMat);
      } else {
        mesh = new THREE.Mesh(this.jarGeo, turquoiseMat);
      }
      const slot = i % 6;
      const row = Math.floor(i / 6);
      mesh.position.set(-1.4 + slot * 0.56, 1.2 + row * 0.55, 0);
      mesh.rotation.y = (i * 0.7) % 1;
      this.group.add(mesh);
      this.items.push(mesh);
    }
    while (this.items.length > want) {
      const m = this.items.pop();
      this.group.remove(m);
    }
  }
}

/** String lights for feast time — a ring of warm glowing bulbs. */
export function createStringLights(radius = 6, count = 18) {
  const group = new THREE.Group();
  const bulbGeo = new THREE.SphereGeometry(0.12, 6, 5);
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffe9a8 });
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const bulb = new THREE.Mesh(bulbGeo, bulbMat);
    bulb.position.set(Math.cos(a) * radius, 2.6 + Math.sin(i * 1.7) * 0.25, Math.sin(a) * radius);
    group.add(bulb);
  }
  group.visible = false;
  return group;
}
