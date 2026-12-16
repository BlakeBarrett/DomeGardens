import * as THREE from 'three';
import { Net, loadIdentity } from './net.js';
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
} from './kitchen.js';
import { cellStage as clientStage } from './growth.js';
import { MSG } from '../shared/protocol.js';

// --- renderer / scene -------------------------------------------------------
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: window.devicePixelRatio < 2 });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xffdfb0); // warm evening sky
scene.fog = new THREE.Fog(0xffdfb0, 40, 85);

const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// --- lights: golden evening over a turquoise meadow ---------------------------
const hemi = new THREE.HemisphereLight(0xfff2d0, 0x3fa896, 0.85);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffd98e, 1.5);
sun.position.set(-18, 26, 12);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -40;
sun.shadow.camera.right = 40;
sun.shadow.camera.top = 40;
sun.shadow.camera.bottom = -40;
scene.add(sun);

// --- ground -------------------------------------------------------------------
const ground = new THREE.Mesh(
  new THREE.CircleGeometry(60, 40),
  new THREE.MeshLambertMaterial({ color: 0x7ecfa5 }) // turquoise-leaning meadow
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const plaza = new THREE.Mesh(
  new THREE.CircleGeometry(8.5, 28),
  new THREE.MeshLambertMaterial({ color: 0xf0d9a0 }) // golden sand plaza
);
plaza.rotation.x = -Math.PI / 2;
plaza.position.y = 0.02;
plaza.receiveShadow = true;
scene.add(plaza);

// A few cozy trees around the rim
const trunkMat = new THREE.MeshLambertMaterial({ color: 0x8a5a3b });
const leafMat = new THREE.MeshLambertMaterial({ color: 0x4dbb8f, flatShading: true });
const leafMat2 = new THREE.MeshLambertMaterial({ color: 0x69c9a8, flatShading: true });
for (let i = 0; i < 14; i++) {
  const a = (i / 14) * Math.PI * 2 + (i % 3) * 0.2;
  const r = 34 + (i % 4) * 4;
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
  tree.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
  scene.add(tree);
}

// --- commons -------------------------------------------------------------------
const kitchen = createKitchen();
kitchen.position.set(0, 0, -4.5);
scene.add(kitchen);

const picnic = createPicnicTable();
picnic.position.set(0, 0, 2.5);
scene.add(picnic);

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
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 64;
  const ctx = cv.getContext('2d');
  ctx.font = '600 30px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,248,236,0.92)';
  const w = Math.min(240, ctx.measureText(text).width + 28);
  roundRect(ctx, (256 - w) / 2, 8, w, 44, 22);
  ctx.fill();
  ctx.fillStyle = '#1f7a70';
  ctx.fillText(text, 128, 40);
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(cv),
      depthTest: false,
      transparent: true,
    })
  );
  sprite.scale.set(3.2, 0.8, 1);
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
  sprite.scale.set(1.1, 1.1, 1);
  sprite.position.y = 3.3;
  return sprite;
}

const bodyGeo = new THREE.CapsuleGeometry(0.42, 0.7, 4, 10);
const headGeo = new THREE.SphereGeometry(0.34, 10, 8);
const skinMat = new THREE.MeshLambertMaterial({ color: 0xf7d9b8 });
const bodyColors = [0x2a9d8f, 0xe9c46a, 0xe76f51, 0x69c9a8, 0xf4a259, 0x4dbb8f];

function createAvatar(id, nickname, x, z, rot) {
  const group = new THREE.Group();
  const body = new THREE.Mesh(
    bodyGeo,
    new THREE.MeshLambertMaterial({ color: bodyColors[id % bodyColors.length] })
  );
  body.position.y = 0.85;
  body.castShadow = true;
  group.add(body);
  const head = new THREE.Mesh(headGeo, skinMat);
  head.position.y = 1.75;
  group.add(head);
  group.add(nameSprite(nickname));
  group.position.set(x, 0, z);
  group.rotation.y = rot || 0;
  scene.add(group);
  const av = { group, target: { x, z, rot: rot || 0 }, nickname, emote: null, emoteUntil: 0 };
  avatars.set(id, av);
  return av;
}

function showEmote(id, kind) {
  const av = avatars.get(id);
  if (!av) return;
  if (av.emote) av.group.remove(av.emote);
  av.emote = emoteSprite(kind);
  av.group.add(av.emote);
  av.emoteUntil = performance.now() + 3000;
}

// --- plots + domes ----------------------------------------------------------------
const plots = new Map(); // ownerId -> plot data (mirrored from server)
const plotGroups = new Map(); // ownerId -> mesh group
const domes = new Map(); // ownerId -> dome mesh

function addPlot(plot) {
  plots.set(plot.ownerId, plot);
  if (plotGroups.has(plot.ownerId)) {
    updatePlotVisuals(plotGroups.get(plot.ownerId), plot, Date.now(), state.growthScale);
    return;
  }
  const g = createPlotGroup(plot);
  scene.add(g);
  plotGroups.set(plot.ownerId, g);
  if (!domes.has(plot.ownerId)) {
    const dome = createDomeHouse(3.4);
    const dx = plot.x * 1.38;
    const dz = plot.z * 1.38;
    dome.position.set(dx, 0, dz);
    dome.rotation.y = Math.atan2(-dx, -dz);
    scene.add(dome);
    domes.set(plot.ownerId, dome);
  }
  updatePlotVisuals(g, plot, Date.now(), state.growthScale);
}

// --- client state ------------------------------------------------------------------
const state = {
  me: null, // { id, nickname, token, inventory, plot }
  commons: {},
  recipes: [],
  growthScale: 1,
  joined: false,
};

const ui = new UI({
  onJoin: (nickname, token) => net.connect(nickname, token),
  onInteract: (kind, payload) => net.send({ t: MSG.INTERACT, kind, payload }),
  onEmote: (kind) => net.send({ t: MSG.EMOTE, kind }),
});

const chat = new Chat({
  onSend: (text) => net.send({ t: MSG.CHAT, text }),
});

// --- net --------------------------------------------------------------------------------
const net = new Net({
  onStatus: (s) => {
    if (s === 'reconnecting' && state.joined) ui.toast('Reconnecting… your garden waits. 🌱');
  },
  onMessage: (msg) => handleMessage(msg),
});

function handleMessage(msg) {
  switch (msg.t) {
    case MSG.WELCOME: {
      state.me = msg.you;
      state.growthScale = msg.growthScale || 1;
      state.commons = msg.world.commons;
      state.recipes = msg.world.recipes;
      localStorage.setItem('dg-token', msg.token);
      for (const plot of msg.plots) addPlot(plot);
      for (const p of msg.players) {
        ui.playerNames.set(p.id, p.nickname);
        if (!avatars.has(p.id)) createAvatar(p.id, p.nickname, p.x, p.z, p.rot);
      }
      ui.setInventory(state.me.inventory);
      ui.setCommons(state.commons);
      ui.setRecipes(state.recipes);
      ui.setCookbook(msg.world.cookbook);
      shelf.update(state.commons);
      if (!state.joined) {
        state.joined = true;
        ui.showGame();
        chat.addLine(null, `Welcome to the neighborhood, ${msg.you.nickname}! 💛`, {
          system: true,
        });
      }
      break;
    }
    case MSG.PLAYER_JOINED: {
      const p = msg.player;
      ui.playerNames.set(p.id, p.nickname);
      if (!avatars.has(p.id)) createAvatar(p.id, p.nickname, p.x, p.z, p.rot);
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
      }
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
      feastLights.visible = true;
      ui.feastStarted(msg.recipeId, msg.endsAt, msg.startedBy);
      chat.addLine(null, `🍲 ${msg.startedBy} started a feast — gather at the table!`, {
        system: true,
      });
      break;
    }
    case MSG.FEAST_ENDED: {
      ui.feastEnded(msg.recipeId);
      if (msg.cookbook) ui.setCookbook(msg.cookbook);
      feastLights.visible = false;
      break;
    }
    case MSG.CHAT: {
      chat.addLine(msg.nickname, msg.text);
      break;
    }
    case MSG.EMOTE: {
      showEmote(msg.id, msg.kind);
      break;
    }
    case MSG.NOTICE: {
      chat.addLine(null, msg.text, { system: true });
      ui.toast(msg.text);
      break;
    }
    case MSG.ERROR: {
      ui.toast(msg.message || 'Hmm.');
      break;
    }
  }
}

// --- input + tap interaction ----------------------------------------------------------
const input = new Input(canvas);
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

input.onTap = (clientX, clientY) => {
  if (!state.joined || !state.me) return;
  pointer.set((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects([...plotGroups.values()], true);
  const hit = hits.find((h) => h.object.userData.isCell);
  if (!hit) return;
  const cellGroup = hit.object.parent;
  const ownerId = cellGroup.userData.plotOwnerId;
  const cellIndex = hit.object.userData.cellIndex;
  const av = avatars.get(state.me.id);
  if (!av) return;
  const worldPos = new THREE.Vector3();
  cellGroup.getWorldPosition(worldPos);
  const dist = Math.hypot(worldPos.x - av.group.position.x, worldPos.z - av.group.position.z);
  if (dist > 5) {
    ui.toast('Walk a little closer to tend that plot. 🌱');
    return;
  }
  if (ownerId !== state.me.id) {
    ui.toast("That's a neighbor's garden — share at the commons instead! 💛");
    return;
  }
  const plot = plots.get(state.me.id);
  const liveCell = plot?.cells?.[cellIndex];
  const now = Date.now();
  if (!liveCell || !liveCell.crop) {
    ui.pickCropForCell(cellIndex);
    return;
  }
  const stage = clientStage(liveCell, now, state.growthScale);
  if (stage === 3) {
    net.send({ t: MSG.INTERACT, kind: 'harvest', target: { cell: cellIndex } });
  } else if (!liveCell.watered) {
    net.send({ t: MSG.INTERACT, kind: 'water', target: { cell: cellIndex } });
  } else {
    ui.toast('Still growing — it will get there. 🌱');
  }
};

// Send direction at 10 Hz.
setInterval(() => {
  if (!state.joined) return;
  const d = input.getDirection();
  net.send({ t: MSG.MOVE, dx: +d.x.toFixed(2), dz: +d.z.toFixed(2) });
}, 100);

// Auto-rejoin with the saved identity on load (returning neighbors).
const saved = loadIdentity();
if (saved.token && saved.nickname) {
  net.connect(saved.nickname, saved.token);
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
    g.position.y = Math.sin(t * 2 + g.position.x) * 0.03; // gentle idle bob
    if (av.emote && performance.now() > av.emoteUntil) {
      g.remove(av.emote);
      av.emote = null;
    }
  }

  // Camera follows me from a fixed 3/4 angle (cozy; no orbit needed).
  const me = avatars.get(state.me?.id);
  if (me) {
    const camTarget = new THREE.Vector3(me.group.position.x, 1.2, me.group.position.z);
    const offset = new THREE.Vector3(0, 13, 11);
    camera.position.lerp(camTarget.clone().add(offset), Math.min(1, dt * 4));
    camera.lookAt(camTarget);
  } else {
    camera.position.set(0, 18, 24);
    camera.lookAt(0, 0, 0);
  }

  // Refresh crop visuals ~4 Hz.
  visualAccum += dt;
  if (visualAccum > 0.25) {
    visualAccum = 0;
    const now = Date.now();
    for (const [ownerId, g] of plotGroups) {
      const plot = plots.get(ownerId);
      if (plot) updatePlotVisuals(g, plot, now, state.growthScale);
    }
    animatePlots(plotGroups.values(), t);
  }

  renderer.render(scene, camera);
}

animate();

// Debug handle for devtools/tests (harmless in production: read-only conveniences).
window.__dg = { state, net, input, avatars };
