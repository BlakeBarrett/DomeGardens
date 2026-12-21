import * as THREE from 'three';

// Communal kitchen, picnic table, feast dome, and the commons shelf whose
// crates/jars appear as the shared pile grows. All procedural low-poly.

const cream = new THREE.MeshLambertMaterial({ color: 0xf7ead0 });
const goldMat = new THREE.MeshLambertMaterial({ color: 0xe9c46a });
const turquoiseMat = new THREE.MeshLambertMaterial({ color: 0x2a9d8f });
// Warm mid-brown: the old dark wood read near-black in shadow. (Shadow
// darkness is handled by the lighting pass — materials stay opaque.)
const woodMat = new THREE.MeshLambertMaterial({ color: 0xb98a5e });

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

  // Warm glowing door, curved onto the shell itself. The shell is an
  // ellipsoid (scale.y = 0.75); a flat disc at the shell's radius left its
  // edges outside the surface — the "crescent sliver" — so the door is a
  // patch of the ellipsoid, lifted a hair above it to glow.
  const doorR = radius * 0.28;
  const doorY = radius * 0.3;
  const shellCY = radius * 0.55;
  const shellSY = 0.75;
  const surfZ = (x, y) => {
    const q = 1 - (x / radius) ** 2 - ((y - shellCY) / (radius * shellSY)) ** 2;
    return radius * Math.sqrt(Math.max(0, q)) + 0.03;
  };
  const door = (() => {
    const RINGS = 12;
    const STEPS = 24;
    const pos = [0, doorY, surfZ(0, doorY)];
    const idx = [];
    for (let i = 1; i <= RINGS; i++) {
      const rr = (doorR * i) / RINGS;
      for (let j = 0; j <= STEPS; j++) {
        const a = Math.PI + (Math.PI * j) / STEPS;
        const x = rr * Math.cos(a);
        const y = doorY + rr * Math.sin(a);
        pos.push(x, y, surfZ(x, y));
      }
    }
    const ring = (i) => 1 + (i - 1) * (STEPS + 1);
    for (let j = 0; j < STEPS; j++) idx.push(0, ring(1) + j, ring(1) + j + 1);
    for (let i = 1; i < RINGS; i++) {
      for (let j = 0; j < STEPS; j++) {
        const a = ring(i) + j;
        const b = ring(i + 1) + j;
        idx.push(a, b, b + 1, a, b + 1, a + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ color: 0xffd98e, side: THREE.DoubleSide })
    );
  })();
  group.add(door);

  // Chimney with a gentle puff anchor
  const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 1.1, 6), woodMat);
  chimney.position.set(radius * 0.4, radius * 0.95, 0);
  group.add(chimney);

  // Handles for painting (color / photo texture) from main.js.
  group.userData.shell = shell;
  group.userData.defaultColor = 0xf7ead0;
  return group;
}

/** Apply a paint color (hex string or null) and/or photo texture to a dome. */
export function applyDomeStyle(domeGroup, { color = null, textureUrl = null } = {}) {
  const shell = domeGroup.userData.shell;
  if (!shell) return;
  if (textureUrl) {
    // Photo wins over flat color; cache loads by URL.
    if (shell.userData.textureUrl !== textureUrl) {
      shell.userData.textureUrl = textureUrl;
      new THREE.TextureLoader().load(textureUrl, (tex) => {
        if (shell.userData.textureUrl !== textureUrl) return; // stale load
        tex.colorSpace = THREE.SRGBColorSpace;
        shell.material.map = tex;
        shell.material.color.set(0xffffff);
        shell.material.needsUpdate = true;
      });
    }
    return;
  }
  shell.userData.textureUrl = null;
  if (shell.material.map) {
    shell.material.map = null;
    shell.material.needsUpdate = true;
  }
  shell.material.color.set(color ? parseInt(color.slice(1), 16) : domeGroup.userData.defaultColor);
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
  // A soft radial glow sprite per bulb: the plaza's darkest zone turns
  // lamplit instead of shadowed.
  const cv = document.createElement('canvas');
  cv.width = 64;
  cv.height = 64;
  const ctx = cv.getContext('2d');
  const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,233,168,0.85)');
  grad.addColorStop(1, 'rgba(255,233,168,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const glowTex = new THREE.CanvasTexture(cv);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const bulb = new THREE.Mesh(bulbGeo, bulbMat);
    bulb.position.set(Math.cos(a) * radius, 2.6 + Math.sin(i * 1.7) * 0.25, Math.sin(a) * radius);
    group.add(bulb);
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTex,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    glow.scale.set(0.9, 0.9, 1);
    glow.position.copy(bulb.position);
    group.add(glow);
  }
  // One warm ambient bounce so the feast zone glows as a whole.
  const warm = new THREE.PointLight(0xffd98e, 6, radius * 2.2);
  warm.position.y = 2.4;
  group.add(warm);
  group.visible = false;
  return group;
}

/** The shared shed: seeds, borrowed tools, daily rations. */
export function createShed() {
  const group = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.8, 2.2), woodMat);
  base.position.y = 0.9;
  base.castShadow = true;
  group.add(base);
  // Pitched roof
  const roof = new THREE.Mesh(
    new THREE.ConeGeometry(2.1, 1.1, 4),
    new THREE.MeshLambertMaterial({ color: 0x2a9d8f, flatShading: true })
  );
  roof.position.y = 2.35;
  roof.rotation.y = Math.PI / 4;
  group.add(roof);
  // Door
  const door = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, 1.2),
    new THREE.MeshLambertMaterial({ color: 0x6b4a30 })
  );
  door.position.set(0, 0.65, 1.11);
  group.add(door);
  // A crate or two outside
  const crate = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.45, 0.55), goldMat);
  crate.position.set(1.6, 0.23, 0.6);
  crate.rotation.y = 0.4;
  group.add(crate);
  const crate2 = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.38, 0.45), woodMat);
  crate2.position.set(1.75, 0.19, -0.2);
  group.add(crate2);
  return group;
}

/** Floating emoji marker so buildings are discoverable from afar. */
export function floatingMarker(emoji, size = 1.0) {
  const cv = document.createElement('canvas');
  cv.width = 96;
  cv.height = 96;
  const ctx = cv.getContext('2d');
  ctx.font = '60px system-ui';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(emoji, 48, 52);
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(cv),
      depthTest: false,
      transparent: true,
    })
  );
  sprite.scale.set(size, size, 1);
  return sprite;
}

/** The neighborhood market stall (Clean Food Network, cozy edition). */
export function createMarketStall() {
  const group = new THREE.Group();
  // Counter
  const counter = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.0, 1.4), woodMat);
  counter.position.y = 0.5;
  counter.castShadow = true;
  group.add(counter);
  // Striped awning (gold + cream)
  const awningMatA = new THREE.MeshLambertMaterial({ color: 0xe9c46a });
  const awningMatB = new THREE.MeshLambertMaterial({ color: 0xf7ead0 });
  for (let i = 0; i < 6; i++) {
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.08, 1.8),
      i % 2 ? awningMatA : awningMatB
    );
    stripe.position.set(-1.4 + i * 0.56, 2.3, 0.2);
    stripe.rotation.x = -0.18;
    group.add(stripe);
  }
  // Poles
  for (const sx of [-1.5, 1.5]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.3, 5), woodMat);
    pole.position.set(sx, 1.15, 0.9);
    group.add(pole);
  }
  // A couple of produce crates on the counter
  const crateGeo = new THREE.BoxGeometry(0.5, 0.4, 0.5);
  const c1 = new THREE.Mesh(crateGeo, goldMat);
  c1.position.set(-0.8, 1.2, 0);
  group.add(c1);
  const c2 = new THREE.Mesh(crateGeo, turquoiseMat);
  c2.position.set(0.6, 1.2, 0.2);
  c2.rotation.y = 0.5;
  group.add(c2);
  return group;
}

/** The central dining area, crowned: a two-tier pagoda over the picnic table. */
export function createPagoda() {
  const group = new THREE.Group();
  const postGeo = new THREE.CylinderGeometry(0.12, 0.16, 3.2, 6);
  for (const [px, pz] of [
    [-2.4, -2.4],
    [2.4, -2.4],
    [-2.4, 2.4],
    [2.4, 2.4],
  ]) {
    const post = new THREE.Mesh(postGeo, woodMat);
    post.position.set(px, 1.6, pz);
    post.castShadow = true;
    group.add(post);
  }
  // Two flared tiers: wide eaves, warm tiles, a gold finial. The canopy
  // stays a warm mid-green/teal — the darkest value in the plaza should
  // still read as color, never as a near-black mass.
  const eaveMat = new THREE.MeshLambertMaterial({ color: 0x3fa896, flatShading: true });
  const eaveMat2 = new THREE.MeshLambertMaterial({ color: 0x2f8f7f, flatShading: true });
  const tier1 = new THREE.Mesh(new THREE.ConeGeometry(3.9, 1.1, 8), eaveMat);
  tier1.position.y = 3.5;
  tier1.castShadow = true;
  group.add(tier1);
  const tier2 = new THREE.Mesh(new THREE.ConeGeometry(2.5, 0.9, 8), eaveMat2);
  tier2.position.y = 4.5;
  tier2.castShadow = true;
  group.add(tier2);
  const finial = new THREE.Mesh(
    new THREE.SphereGeometry(0.22, 8, 6),
    new THREE.MeshLambertMaterial({ color: 0xe9c46a })
  );
  finial.position.y = 5.1;
  group.add(finial);
  group.userData.fadeMats = [tier1.material, tier2.material];
  // Paper lanterns hanging at two corners.
  const lanternMat = new THREE.MeshBasicMaterial({ color: 0xffd98e });
  for (const [px, pz] of [
    [-2.4, 2.4],
    [2.4, -2.4],
  ]) {
    const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), lanternMat);
    lantern.position.set(px * 0.85, 2.9, pz * 0.85);
    group.add(lantern);
  }
  return group;
}

/** The cozy room inside a dome: warm shell, rug, table, shelf, lamplight.
 *  Hidden until a neighbor steps inside. */
export function createDomeInterior(radius = 3.4) {
  const group = new THREE.Group();
  // The room itself: one warm sky-dome sphere encloses everything seen
  // from within — walls and ceiling in a single predictable surface.
  const shellIn = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 0.95, 24, 16),
    new THREE.MeshLambertMaterial({ color: 0xfff2d0, side: THREE.BackSide })
  );
  shellIn.position.y = radius * 0.5;
  shellIn.scale.y = 0.95;
  group.add(shellIn);
  // Floor + rug.
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(radius * 0.85, 20),
    new THREE.MeshLambertMaterial({ color: 0xd9b98a })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.02;
  group.add(floor);
  const rug = new THREE.Mesh(
    new THREE.CircleGeometry(radius * 0.5, 18),
    new THREE.MeshBasicMaterial({ color: 0x69c9a8 })
  );
  rug.rotation.x = -Math.PI / 2;
  rug.position.y = 0.04;
  group.add(rug);
  // Table + two stools.
  const table = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.45, 0.12, 10), woodMat);
  table.position.y = 0.75;
  group.add(table);
  const tableLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.75, 6), woodMat);
  tableLeg.position.y = 0.37;
  group.add(tableLeg);
  for (const [sx, sz] of [
    [1.1, 0.4],
    [-1.0, -0.5],
  ]) {
    const stool = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.24, 0.5, 8), woodMat);
    stool.position.set(sx, 0.25, sz);
    group.add(stool);
  }
  // Shelf with preserves — pulled in off the wall so it never penetrates
  // the shell (the old position buried its back edge in the curve).
  const shelfX = -radius * 0.42;
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.1, 0.4), woodMat);
  shelf.position.set(shelfX, 1.1, 0);
  group.add(shelf);
  const jarColors = [0xe76f51, 0xe9c46a, 0x2a9d8f];
  jarColors.forEach((c, i) => {
    const jar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.09, 0.22, 6),
      new THREE.MeshLambertMaterial({ color: c })
    );
    jar.position.set(shelfX - 0.4 + i * 0.4, 1.26, 0);
    group.add(jar);
  });
  // A window with the peach evening sky outside: an emissive plane in a
  // wooden frame on the wall the camera looks toward.
  const winX = radius * 0.55;
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.0, 1.3), woodMat);
  frame.position.set(winX, 1.5, 0);
  group.add(frame);
  const pane = new THREE.Mesh(
    new THREE.PlaneGeometry(1.1, 0.8),
    new THREE.MeshBasicMaterial({ color: 0xffcfa0 })
  );
  pane.position.set(winX - 0.06, 1.5, 0);
  pane.rotation.y = -Math.PI / 2;
  group.add(pane);
  // Two small props so the room reads as home, not empty: a potted plant
  // by the shelf, a book on the table.
  const pot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.11, 0.22, 8),
    new THREE.MeshLambertMaterial({ color: 0xc98f5f })
  );
  pot.position.set(-radius * 0.3, 0.13, radius * 0.45);
  group.add(pot);
  const leaves = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.2, 0),
    new THREE.MeshLambertMaterial({ color: 0x4dbb8f, flatShading: true })
  );
  leaves.position.set(-radius * 0.3, 0.38, radius * 0.45);
  group.add(leaves);
  const book = new THREE.Mesh(
    new THREE.BoxGeometry(0.3, 0.05, 0.22),
    new THREE.MeshLambertMaterial({ color: 0xe76f51 })
  );
  book.position.set(0.15, 0.84, 0.1);
  book.rotation.y = 0.5;
  group.add(book);
  // Lamplight: a glowing bulb plus a real light while inside.
  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xffe9b0 })
  );
  bulb.position.y = radius * 0.9;
  group.add(bulb);
  group.userData.isTarget = 'room';
  const glow = new THREE.PointLight(0xffd98e, 12, radius * 3);
  glow.position.y = radius * 0.9;
  group.add(glow);
  // A second warm source low by the table: lamplight where the room lives.
  const tableGlow = new THREE.PointLight(0xffe0b0, 5, radius * 1.6);
  tableGlow.position.set(0, 1.1, 0);
  group.add(tableGlow);
  return group;
}

/** A cozy rowboat: hull, bench, and a pair of oars. */
export function createBoat() {
  const group = new THREE.Group();
  const hullMat = new THREE.MeshLambertMaterial({ color: 0xa9744f });
  const hull = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.5, 1.15), hullMat);
  hull.position.y = 0.25;
  hull.castShadow = true;
  group.add(hull);
  const bench = new THREE.Mesh(
    new THREE.BoxGeometry(0.85, 0.12, 1.0),
    new THREE.MeshLambertMaterial({ color: 0xc98f5f })
  );
  bench.position.y = 0.52;
  group.add(bench);
  for (const side of [-1, 1]) {
    const oar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.045, 1.8, 5),
      new THREE.MeshLambertMaterial({ color: 0x8a5a3b })
    );
    oar.rotation.set(Math.PI / 2, 0, side * 0.5);
    oar.position.set(0.2, 0.56, side * 0.55);
    group.add(oar);
  }
  group.userData.isTarget = 'boat';
  return group;
}
