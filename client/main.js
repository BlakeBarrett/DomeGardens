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
  floatingMarker,
  applyDomeStyle,
} from './kitchen.js';
import { cellStage as clientStage } from './growth.js';
import { computeLayout } from './layout.js';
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
  // Compact HUD decision lives in client/layout.js (tested in test/layout.test.js).
  document.body.classList.toggle('compact', computeLayout(w, h).compact);
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 100));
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

// The neighborhood market stall (Clean Food Network, cozy edition).
const stall = createMarketStall();
stall.position.set(-5.5, 0, 3.5);
stall.rotation.y = 2.2; // counter faces the plaza
stall.userData.isTarget = 'market';
scene.add(stall);
const stallMarker = floatingMarker('🏪');
stallMarker.position.set(-5.5, 3.4, 3.5);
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
scene.add(shedMarker);
const kitchenMarker = floatingMarker('🍲');
kitchenMarker.position.set(0, 4.6, -4.5);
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
  // Per-avatar skin material so profile changes repaint just this neighbor.
  const headMat = new THREE.MeshLambertMaterial({
    color: profile.skinTone || skinMat.color,
  });
  const head = new THREE.Mesh(headGeo, headMat);
  head.position.y = 1.75;
  group.add(head);
  const tag = nameSprite(tagText(nickname, profile.pronouns));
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
  av.tag = nameSprite(tagText(av.nickname, av.pronouns));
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

// --- plots + domes ----------------------------------------------------------------
const plots = new Map(); // ownerId -> plot data (mirrored from server)
const plotGroups = new Map(); // ownerId -> mesh group
const domes = new Map(); // ownerId -> dome mesh

function addPlot(plot) {
  plots.set(plot.ownerId, plot);
  if (plotGroups.has(plot.ownerId)) {
    updatePlotVisuals(plotGroups.get(plot.ownerId), plot, Date.now(), state.growthScale);
    applyDomeStyleFor(plot);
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
  applyDomeStyleFor(plot);
  updatePlotVisuals(g, plot, Date.now(), state.growthScale);
  markMyDome();
}

function applyDomeStyleFor(plot) {
  const dome = domes.get(plot.ownerId);
  if (!dome) return;
  applyDomeStyle(dome, plot.dome || {});
}

/** Gold flag + name over my dome, and a sign at my plot, so "which dome is
 *  mine?" has an obvious answer. */
function markMyDome() {
  if (!state.me) return;
  const dome = domes.get(state.me.id);
  const plot = plots.get(state.me.id);
  if (!dome || dome.userData.marked || !plot) return;
  dome.userData.marked = true;

  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.05, 2.2, 5),
    new THREE.MeshLambertMaterial({ color: 0xa9744f })
  );
  pole.position.y = 3.4;
  dome.add(pole);
  const flag = new THREE.Mesh(
    new THREE.PlaneGeometry(1.1, 0.6),
    new THREE.MeshBasicMaterial({ color: 0xe9c46a, side: THREE.DoubleSide })
  );
  flag.position.set(0.58, 4.2, 0);
  dome.add(flag);
  dome.userData.flag = flag;

  const tag = nameSprite(`${state.me.nickname} (you)`);
  tag.position.y = 5.3;
  tag.scale.set(3.6, 0.9, 1);
  dome.add(tag);

  // Small wooden sign at the plot edge.
  const signPost = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.05, 0.9, 5),
    new THREE.MeshLambertMaterial({ color: 0xa9744f })
  );
  const plotGroup = plotGroups.get(state.me.id);
  if (plotGroup) {
    signPost.position.set(0, 0.45, 2.3);
    plotGroup.add(signPost);
    const sign = nameSprite(state.me.nickname);
    sign.position.set(0, 1.3, 2.3);
    sign.scale.set(2.2, 0.55, 1);
    plotGroup.add(sign);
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
  sentNickname: null, // what the player typed at the join screen
  savedNickname: null, // what auto-rejoin will send (set at startup)
  market: null, // neighborhood market state
  bushels: 0,
};

const ui = new UI({
  onJoin: (nickname, token) => {
    state.sentNickname = nickname; // for the "name was taken" toast on welcome
    const id = loadIdentity();
    net.connect(nickname, token, false, id.session, state.invitedBy);
  },
  onSignInRequest: async ({ email, nickname }) => {
    try {
      const r = await fetch('/api/auth/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, nickname, token: loadIdentity().token }),
      });
      const data = await r.json();
      if (r.ok) {
        ui.toast('Link sent! Check your email — it works once, for 15 minutes. 💌', 8000);
        return { ok: true, dev: data.dev === true };
      }
      ui.toast(
        data.error === 'invalid-email'
          ? 'That email does not look quite right.'
          : 'Hmm, could not send the link. Give it a minute and try again.'
      );
      return { ok: false };
    } catch {
      ui.toast('Could not reach the neighborhood office. Try again?');
      return { ok: false };
    }
  },
  onInteract: (kind, payload) => net.send({ t: MSG.INTERACT, kind, payload }),
  onEmote: (kind) => net.send({ t: MSG.EMOTE, kind }),
  onRecenter: () => input.recenter(),
  onPaintDome: (color) => net.send({ t: MSG.INTERACT, kind: 'paintDome', payload: { color } }),
  onPhotoDome: uploadDomePhoto,
  onClearDomeTexture: () => postDomeTexture(null),
  onMarket: (msg) => net.send({ t: MSG.MARKET, ...msg }),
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
  if (res.ok) ui.toast('Your dome sparkles with your photo! 🎨');
  else
    ui.toast(
      res.error === 'image-too-large'
        ? 'That photo is too big — try a smaller one.'
        : 'Hmm, the photo did not stick.'
    );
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
      // Keep the saved identity in sync with what the server actually gave
      // us (the server may suffix a taken name: "Grace" -> "Grace 2").
      localStorage.setItem('dg-nick', msg.you.nickname);
      const wanted = state.sentNickname || state.savedNickname;
      if (wanted && msg.you.nickname !== wanted) {
        ui.toast(
          `"${wanted}" was already a neighbor here — you're playing as "${msg.you.nickname}". ` +
            `Look for your name on the domes to find your home. 💛`,
          9000
        );
      }
      state.sentNickname = null;
      state.invitedBy = null; // the invite is spent once we're in
      for (const plot of msg.plots) addPlot(plot);
      for (const p of msg.players) {
        ui.playerNames.set(p.id, p.nickname);
        if (!avatars.has(p.id))
          createAvatar(p.id, p.nickname, p.x, p.z, p.rot, {
            pronouns: p.pronouns,
            bodyColor: p.bodyColor,
            skinTone: p.skinTone,
          });
      }
      ui.me = state.me;
      ui.setMe(state.me.id);
      ui.setInventory(state.me.inventory);
      ui.setItems(state.me.items);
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
        chat.addLine(null, `Welcome to the neighborhood, ${msg.you.nickname}! 💛`, {
          system: true,
        });
        // "Grace" -> "Grace 2" happens silently otherwise; explain it kindly.
        if (
          state.sentNickname &&
          msg.you.nickname !== state.sentNickname &&
          msg.you.nickname.toLowerCase().startsWith(state.sentNickname.toLowerCase())
        ) {
          ui.toast(
            `"${state.sentNickname}" was already a neighbor — you're playing as "${msg.you.nickname}". Both are you! 💛`,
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
      if (!avatars.has(p.id))
        createAvatar(p.id, p.nickname, p.x, p.z, p.rot, {
          pronouns: p.pronouns,
          bodyColor: p.bodyColor,
          skinTone: p.skinTone,
        });
      break;
    }
    case MSG.PLAYER_PROFILE: {
      applyAvatarProfile(msg.id, msg);
      if (state.me && msg.id === state.me.id) {
        Object.assign(state.me, {
          nickname: msg.nickname ?? state.me.nickname,
          pronouns: msg.pronouns,
          bodyColor: msg.bodyColor,
          skinTone: msg.skinTone,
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
      if (msg.amount > 0) ui.toast(`+${msg.amount} 🌾 for sharing!`, 2500);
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
    case MSG.ITEMS_CHANGED: {
      if (state.me && msg.items) {
        state.me.items = msg.items;
        ui.setItems(msg.items);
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
      state.feastActive = true;
      feastLights.visible = true;
      ui.feastStarted(msg.recipeId, msg.endsAt, msg.startedBy);
      chat.addLine(null, `🍲 ${msg.startedBy} started a feast — gather at the table!`, {
        system: true,
      });
      break;
    }
    case MSG.FEAST_ENDED: {
      state.feastActive = false;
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

function distToMyAvatar(pos) {
  const av = avatars.get(state.me?.id);
  if (!av) return Infinity;
  return Math.hypot(pos.x - av.group.position.x, pos.z - av.group.position.z);
}

input.onTap = (clientX, clientY) => {
  if (!state.joined || !state.me) return;
  pointer.set((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);

  // 1) Neighbors: tap a person to gift them.
  const avatarHits = raycaster.intersectObjects(
    [...avatars.values()].map((a) => a.group),
    true
  );
  const personHit = avatarHits.find((h) => h.object.userData.playerId);
  if (personHit) {
    const id = personHit.object.userData.playerId;
    if (id === state.me.id) return;
    if (distToMyAvatar(personHit.point) > 5) {
      ui.toast('Walk up to your neighbor to share. 💛');
      return;
    }
    ui.openGift(id, ui.playerNames.get(id) || 'neighbor');
    return;
  }

  // 2) Communal buildings: shed, kitchen, picnic table.
  const buildingHits = raycaster.intersectObjects([shed, kitchen, picnic, stall], true);
  const buildingHit = buildingHits[0];
  if (buildingHit) {
    let obj = buildingHit.object;
    while (obj && !obj.userData.isTarget) obj = obj.parent;
    const kind = obj?.userData.isTarget;
    if (distToMyAvatar(buildingHit.point) > 6) {
      ui.toast('Walk a little closer. 🚶');
      return;
    }
    if (kind === 'shed') ui.openSheetSafe('shed-panel', () => ui.renderShed());
    else if (kind === 'market') ui.openSheetSafe('market-panel', () => ui.renderMarket());
    else if (kind === 'kitchen') ui.openSheetSafe('recipe-panel', () => ui.renderRecipes());
    else if (kind === 'table') {
      ui.toast(
        state.feastActive
          ? 'Gather close — the feast is almost ready! 🍲'
          : 'The picnic table — feasts happen here when a recipe is complete. 🎉'
      );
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
    ui.toast('Walk a little closer to tend that plot. 🌱');
    return;
  }
  const plot = plots.get(ownerId);
  const liveCell = plot?.cells?.[cellIndex];
  const now = Date.now();
  const items = state.me.items || {};
  const hasCan = (items.tools?.can || 0) > 0;

  if (ownerId !== state.me.id) {
    // Helping a neighbor: water their thirsty crops for them.
    const name = ui.playerNames.get(ownerId) || 'neighbor';
    if (liveCell?.crop && !liveCell.watered && clientStage(liveCell, now, state.growthScale) < 3) {
      if (!hasCan) {
        ui.toast('You need a watering can — the shed lends one! 🛖');
        return;
      }
      net.send({
        t: MSG.INTERACT,
        kind: 'water',
        target: { cell: cellIndex },
        payload: { ownerId },
      });
      ui.toast(`You watered ${name}'s garden for them. 💧💛`);
    } else {
      ui.toast(`That's ${name}'s garden — tap them to share, or say hi! 💛`);
    }
    return;
  }
  if (!liveCell || !liveCell.crop) {
    ui.pickCropForCell(cellIndex);
    return;
  }
  const stage = clientStage(liveCell, now, state.growthScale);
  if (stage === 3) {
    net.send({ t: MSG.INTERACT, kind: 'harvest', target: { cell: cellIndex } });
  } else if (!liveCell.watered) {
    if (!hasCan) {
      ui.toast('You need a watering can — the shed lends one! 🛖');
      return;
    }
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
      ui.toast('Signed in — welcome back. 💌');
      startNet();
      return;
    }
    ui.toast(
      data.error === 'expired'
        ? 'That sign-in link expired — request a fresh one from your profile. 💌'
        : 'Hmm, that sign-in link did not work. Try requesting a new one.'
    );
  } catch {
    ui.toast('Could not reach the neighborhood office. Try again?');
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
    g.position.y = Math.sin(t * 2 + g.position.x) * 0.03; // gentle idle bob
    if (av.emote && performance.now() > av.emoteUntil) {
      g.remove(av.emote);
      av.emote = null;
    }
  }

  // Camera: orbit/zoom controlled, eased toward the player. The default
  // yaw/pitch/dist *is* the classic 3/4 view; 🧭 recenter eases back to it.
  input.updateCamera(dt);
  const me = avatars.get(state.me?.id);
  if (me) {
    const camTarget = new THREE.Vector3(me.group.position.x, 1.2, me.group.position.z);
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

/** Find the nearest interactable thing and light it up with a ring + hint. */
function updateHighlight() {
  if (!state.joined || !state.me) {
    highlightRing.visible = false;
    hintEl.hidden = true;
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
      candidates.push({ x: p.x, z: p.z, range: 3.2, hint: '🌱 tap to tend this square' });
    }
  }
  // Neighbors' thirsty cells: offer to water for them (a kindness, no cost).
  for (const [ownerId, g] of plotGroups) {
    if (ownerId === state.me.id) continue;
    const plot = plots.get(ownerId);
    if (!plot) continue;
    const name = ui.playerNames.get(ownerId) || 'neighbor';
    plot.cells.forEach((cell, i) => {
      if (!cell?.crop || cell.watered) return;
      if (clientStage(cell, nowMs, state.growthScale) >= 3) return;
      const cellGroup = g.userData.cells[i];
      if (!cellGroup) return;
      const p = new THREE.Vector3();
      cellGroup.getWorldPosition(p);
      candidates.push({ x: p.x, z: p.z, range: 3.2, hint: `💧 tap to water ${name}'s garden` });
    });
  }
  // Communal buildings.
  candidates.push({
    x: shed.position.x,
    z: shed.position.z,
    range: 4.5,
    hint: '🛖 tap the shed — seeds & tools',
  });
  candidates.push({
    x: stall.position.x,
    z: stall.position.z,
    range: 4.5,
    hint: '🏪 tap the market stall — trade surplus',
  });
  candidates.push({
    x: kitchen.position.x,
    z: kitchen.position.z,
    range: 5,
    hint: '🍲 tap the kitchen — recipe book',
  });
  candidates.push({
    x: picnic.position.x,
    z: picnic.position.z,
    range: 3.5,
    hint: state.feastActive
      ? '🍲 the feast is cooking — gather!'
      : '🎉 feasts happen at this table',
  });
  // Neighbors.
  for (const [id, av] of avatars) {
    if (id === state.me.id) continue;
    candidates.push({
      x: av.group.position.x,
      z: av.group.position.z,
      range: 4,
      hint: `💛 tap ${av.nickname} to share`,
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
window.__dg = { state, net, input, avatars };
