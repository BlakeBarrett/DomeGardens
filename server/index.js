import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { World } from './world.js';
import { Persist } from './persist.js';
import { BotRoster } from './bots.js';
import { log, newCorrelationId } from './log.js';
import {
  MSG,
  validateJoin,
  validateInteract,
  sanitizeChatText,
  EMOTE_KINDS,
  MARKET_ACTIONS,
  MAX_DOME_TEXTURE_BYTES,
} from '../shared/protocol.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

import { setGrowthScale } from './garden.js';

const PORT = Number(process.env.PORT || 8080);
if (process.env.GROWTH_SCALE) setGrowthScale(process.env.GROWTH_SCALE);
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const TICK_HZ = 10;
const SAVE_EVERY_MS = 30_000;
const BOT_COUNT = process.env.BOTS === '0' ? 0 : Number(process.env.BOTS || 4);

// --- rate limiting (CONSTITUTION §6) ---------------------------------------
const MSG_BUDGET = 40; // messages per second per connection
const MSG_REFILL = 40;
const CHAT_BUDGET = 5; // chat messages per 10s window

class Bucket {
  constructor(capacity, refillPerSec) {
    this.capacity = capacity;
    this.tokens = capacity;
    this.refillPerSec = refillPerSec;
    this.last = Date.now();
  }
  take() {
    const now = Date.now();
    this.tokens = Math.min(
      this.capacity,
      this.tokens + ((now - this.last) / 1000) * this.refillPerSec
    );
    this.last = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

// --- world ------------------------------------------------------------------
const persist = new Persist(DATA_DIR);
const world = new World({ persist });
const hadSnapshot = world.load();
if (!hadSnapshot) {
  // Fresh instance (e.g. Cloud Run's ephemeral disk): start from the seeded
  // neighborhood state so progress like "the soup is ready" travels with the
  // deploy. Update seed/recipes.json from data/world.json and redeploy.
  try {
    const seedPath = path.join(ROOT, 'seed', 'recipes.json');
    const seed = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
    if (seed.recipes) world.recipes.load(seed.recipes);
    if (seed.commons) world.commons.load(seed.commons);
    log.info('seeded fresh world from seed/recipes.json', {
      boards: (seed.recipes?.boards || []).filter(
        ([, b]) => Object.keys(b.contributions || {}).length
      ).length,
    });
  } catch (err) {
    log.info('no seed applied', { reason: String(err.message || err) });
  }
}
const bots = BOT_COUNT > 0 ? new BotRoster(world, BOT_COUNT) : null;

// --- http --------------------------------------------------------------------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const metrics = { requests: 0, wsConnections: 0, messagesIn: 0 };
const connections = { joins: 0, leaves: 0 };

function sendJson(res, status, obj, correlationId) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'X-Content-Type-Options': 'nosniff',
    'X-Correlation-Id': correlationId || '',
  });
  res.end(body);
}

function serveStatic(req, res, urlPath) {
  // Only two roots: client/ and public/, plus the vendored three.js build.
  let filePath;
  if (urlPath.startsWith('/vendor/three/')) {
    filePath = path.join(
      ROOT,
      'node_modules',
      'three',
      'build',
      urlPath.slice('/vendor/three/'.length)
    );
  } else if (urlPath.startsWith('/public/')) {
    filePath = path.join(ROOT, 'public', urlPath.slice('/public/'.length));
  } else if (urlPath.startsWith('/shared/')) {
    // The client imports the shared protocol/crops/recipes modules directly.
    filePath = path.join(ROOT, 'shared', urlPath.slice('/shared/'.length));
  } else {
    filePath = path.join(ROOT, 'client', urlPath === '/' ? 'index.html' : urlPath);
  }
  // Path traversal guard.
  const resolved = path.resolve(filePath);
  if (
    !resolved.startsWith(path.join(ROOT, 'client')) &&
    !resolved.startsWith(path.join(ROOT, 'public')) &&
    !resolved.startsWith(path.join(ROOT, 'shared')) &&
    !resolved.startsWith(path.join(ROOT, 'node_modules', 'three'))
  ) {
    sendJson(res, 403, { error: 'forbidden' }, req.correlationId);
    return;
  }
  fs.readFile(resolved, (err, data) => {
    if (err) {
      sendJson(res, 404, { error: 'not found' }, req.correlationId);
      return;
    }
    const ext = path.extname(resolved);
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': data.length,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
    };
    // The service worker lives in /public but must control the app root.
    if (resolved.endsWith(path.join('public', 'sw.js'))) {
      headers['Service-Worker-Allowed'] = '/';
      headers['Cache-Control'] = 'no-cache';
    }
    res.writeHead(200, headers);
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  req.correlationId = newCorrelationId();
  metrics.requests++;
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (url.pathname === '/health') {
    sendJson(res, 200, { status: 'ok', players: world.avatars.size }, req.correlationId);
    return;
  }
  if (url.pathname === '/metrics') {
    sendJson(
      res,
      200,
      { ...metrics, commons: world.commons.total(), cookbook: world.recipes.cookbook.length },
      req.correlationId
    );
    return;
  }
  if (url.pathname === '/api/stats') {
    // Who's playing right now + lifetime counts. Nicknames are already
    // visible in-game to everyone, so this leaks nothing new; it just
    // saves you from tailing logs. Bots/agents are labeled, never ranked.
    const online = [...world.avatars.entries()].map(([id]) => {
      const p = world.players.byId(id);
      return {
        id,
        nickname: p?.nickname || 'a neighbor',
        kind: p?.isBot ? 'bot' : p?.isAgent ? 'agent' : 'human',
      };
    });
    sendJson(
      res,
      200,
      {
        online,
        onlineHumans: online.filter((p) => p.kind === 'human').length,
        uniquePlayers: world.players.byToken.size,
        joins: connections.joins,
        leaves: connections.leaves,
        cookbook: world.recipes.cookbook.length,
        commons: world.commons.total(),
        market: {
          // The cozy admin dashboard: circulation, not competition.
          listings: world.market.listings.size,
          orders: world.market.orders.size,
          producers: [...world.market.producers.values()].filter((p) => p.pledged).length,
          bushelsInCirculation: [...world.market.balances.values()].reduce((a, b) => a + b, 0),
        },
      },
      req.correlationId
    );
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/feedback') {
    // Player feedback notes: appended to the action log, attributable when a
    // token is present. Size-capped and lightly rate-limited per connection.
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 8192) req.destroy();
    });
    req.on('end', () => {
      try {
        const { text, token } = JSON.parse(body || '{}');
        if (typeof text !== 'string' || !text.trim()) {
          sendJson(res, 400, { error: 'empty feedback' }, req.correlationId);
          return;
        }
        const player = token ? world.players.byToken.get(token) : null;
        persist.appendAction({
          type: 'feedback',
          playerId: player?.id ?? null,
          nickname: player?.nickname ?? null,
          text: text.slice(0, 2000),
        });
        log.info('feedback received', { playerId: player?.id ?? null });
        sendJson(res, 200, { ok: true }, req.correlationId);
      } catch {
        sendJson(res, 400, { error: 'bad json' }, req.correlationId);
      }
    });
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/agents/register') {
    // Agent registration (M6): issue a token an external AI agent can use.
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 4096) req.destroy();
    });
    req.on('end', () => {
      try {
        const { nickname, agent } = JSON.parse(body || '{}');
        if (typeof nickname !== 'string' || !nickname.trim()) {
          sendJson(res, 400, { error: 'nickname required' }, req.correlationId);
          return;
        }
        const { player, created } = world.join({ nickname, isAgent: !!agent, connected: false });
        if (!player) {
          sendJson(res, 400, { error: 'invalid nickname' }, req.correlationId);
          return;
        }
        sendJson(
          res,
          created ? 201 : 200,
          { token: player.token, nickname: player.nickname, wsUrl: `ws://${req.headers.host}/ws` },
          req.correlationId
        );
      } catch {
        sendJson(res, 400, { error: 'bad json' }, req.correlationId);
      }
    });
    return;
  }
  // Data portability: a player can export their own record with their token.
  if (req.method === 'GET' && url.pathname === '/api/me/export') {
    const token = url.searchParams.get('token');
    const data = token ? world.players.exportData(token) : null;
    if (!data) sendJson(res, 404, { error: 'unknown token' }, req.correlationId);
    else sendJson(res, 200, data, req.correlationId);
    return;
  }
  // Dome photo texture: a neighbor uploads a small (client-downscaled) image.
  if (req.method === 'POST' && url.pathname === '/api/dome/texture') {
    let body = '';
    let tooBig = false;
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > MAX_DOME_TEXTURE_BYTES + 4096) {
        tooBig = true;
        req.destroy();
      }
    });
    req.on('end', () => {
      if (tooBig) return;
      try {
        const { token, imageData } = JSON.parse(body || '{}');
        const player = token ? world.players.byToken.get(token) : null;
        if (!player) {
          sendJson(res, 401, { error: 'unknown token' }, req.correlationId);
          return;
        }
        const res2 =
          imageData === null
            ? world.clearDomeTexture(player)
            : world.setDomeTexture(player, imageData);
        if (!res2.ok) sendJson(res, 400, { error: res2.code }, req.correlationId);
        else sendJson(res, 200, { ok: true }, req.correlationId);
      } catch {
        sendJson(res, 400, { error: 'bad json' }, req.correlationId);
      }
    });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { error: 'method not allowed' }, req.correlationId);
    return;
  }
  serveStatic(req, res, url.pathname);
});

// --- websocket ----------------------------------------------------------------
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });

function broadcast(filter, msg) {
  const data = JSON.stringify(msg);
  for (const client of wss.clients) {
    if (client.readyState === 1 && filter(client)) client.send(data);
  }
}

/** Push fresh market state to every connected player (personal view differs). */
function broadcastMarketState() {
  for (const client of wss.clients) {
    if (client.readyState !== 1 || !client.player) continue;
    client.send(JSON.stringify({ t: MSG.MARKET_STATE, ...world.marketStateFor(client.player) }));
  }
}

/** Dispatch a neighborhood-market action. Returns { ok, code? } on failure. */
function handleMarket(player, msg) {
  const { action } = msg;
  if (!MARKET_ACTIONS.includes(action)) return { ok: false, code: 'unknown-action' };
  const m = world.market;
  switch (action) {
    case 'pledge': {
      const res = m.pledge(player.id);
      if (res.ok) persist.appendAction({ type: 'pledge', playerId: player.id });
      return res;
    }
    case 'list': {
      const res = m.list(player.id, msg.crop, msg.count);
      if (res.ok)
        persist.appendAction({
          type: 'list',
          playerId: player.id,
          crop: msg.crop,
          count: msg.count,
        });
      return res;
    }
    case 'unlist':
      return m.unlist(player.id, msg.listingId);
    case 'order': {
      const res = m.order(player.id, msg.listingId, msg.qty ?? 1);
      if (res.ok)
        persist.appendAction({ type: 'marketOrder', playerId: player.id, orderId: res.order.id });
      return res;
    }
    case 'deliver': {
      const res = m.deliver(player.id, msg.orderId);
      if (res.ok)
        persist.appendAction({ type: 'marketDeliver', playerId: player.id, orderId: msg.orderId });
      return res;
    }
    case 'cancelOrder':
      return m.cancelOrder(player.id, msg.orderId);
    default:
      return { ok: false, code: 'unknown-action' };
  }
}

wss.on('connection', (ws) => {
  metrics.wsConnections++;
  const bucket = new Bucket(MSG_BUDGET, MSG_REFILL);
  const chatTimes = [];
  /** @type {import('./players.js').player|null} */
  let player = null;
  ws.isAlive = true;

  const send = (msg) => {
    if (ws.readyState === 1) ws.send(JSON.stringify(msg));
  };

  ws.on('message', (raw) => {
    if (!bucket.take()) return; // silently drop floods; cozy, not adversarial
    metrics.messagesIn++;
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || typeof msg.t !== 'string') return;

    if (msg.t === MSG.JOIN) {
      const err = validateJoin(msg);
      if (err) return send({ t: MSG.ERROR, code: err, message: 'Please send a nickname to join.' });
      const res = world.join({
        token: typeof msg.token === 'string' ? msg.token : null,
        nickname: msg.nickname,
        isAgent: msg.agent === true,
      });
      if (res.error) return send({ t: MSG.ERROR, code: res.error, message: 'Nickname required.' });
      player = res.player;
      ws.player = player;
      ws.joinedAt = Date.now();
      connections.joins++;
      log.info('player joined', {
        playerId: player.id,
        nickname: player.nickname,
        isNew: res.created,
        isAgent: player.isAgent === true,
      });
      send({ t: MSG.WELCOME, ...world.welcome(player), token: player.token });
      if (res.created) {
        broadcast((c) => c !== ws, {
          t: MSG.PLAYER_JOINED,
          player: world.welcome(player).players.find((p) => p.id === player.id),
        });
        // Everyone except the joiner: they don't need a notice about
        // themselves (and it would clobber their welcome toast).
        broadcast((c) => c !== ws, {
          t: MSG.NOTICE,
          text: `${player.nickname} wandered in. 🌱`,
        });
      }
      return;
    }

    if (!player) return; // must join first
    world.players.touch(player);

    switch (msg.t) {
      case MSG.MOVE: {
        const dx = Number(msg.dx) || 0;
        const dz = Number(msg.dz) || 0;
        world.setDirection(player.id, dx, dz);
        break;
      }
      case MSG.INTERACT: {
        const err = validateInteract(msg);
        if (err) return send({ t: MSG.ERROR, code: err, message: 'Hmm, not sure about that.' });
        const res = world.interact(player, msg.kind, msg.target, msg.payload || {});
        if (!res.ok && res.code) {
          send({ t: MSG.ERROR, code: res.code, message: friendlyError(res.code) });
        }
        break;
      }
      case MSG.CHAT: {
        const now = Date.now();
        while (chatTimes.length && now - chatTimes[0] > 10_000) chatTimes.shift();
        if (chatTimes.length >= CHAT_BUDGET) {
          return send({
            t: MSG.ERROR,
            code: 'chat-slow',
            message: 'Take a breath — try again in a moment.',
          });
        }
        chatTimes.push(now);
        const text = sanitizeChatText(msg.text);
        if (!text) return;
        persist.appendAction({ type: 'chat', playerId: player.id, text });
        broadcast(() => true, {
          t: MSG.CHAT,
          id: player.id,
          nickname: player.nickname,
          text,
          at: now,
        });
        break;
      }
      case MSG.EMOTE: {
        if (!EMOTE_KINDS.includes(msg.kind)) return;
        broadcast(() => true, { t: MSG.EMOTE, id: player.id, kind: msg.kind });
        break;
      }
      case MSG.MARKET: {
        const res = handleMarket(player, msg);
        if (res && !res.ok && res.code) {
          send({ t: MSG.ERROR, code: res.code, message: friendlyError(res.code) });
        }
        break;
      }
      default:
        break;
    }
  });

  ws.on('close', () => {
    metrics.wsConnections--;
    if (player) {
      const seconds = ws.joinedAt ? Math.round((Date.now() - ws.joinedAt) / 1000) : 0;
      connections.leaves++;
      log.info('player left', {
        playerId: player.id,
        nickname: player.nickname,
        seconds,
      });
      persist.appendAction({
        type: 'leave',
        playerId: player.id,
        nickname: player.nickname,
        seconds,
      });
      world.detach(player.id);
      broadcast(() => true, { t: MSG.PLAYER_LEFT, id: player.id });
    }
  });
});

// heartbeat: drop dead connections
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) ws.terminate();
    else {
      ws.isAlive = false;
      ws.ping();
    }
  }
}, 30_000);
wss.on('connection', (ws) => ws.on('pong', () => (ws.isAlive = true)));

function friendlyError(code) {
  const table = {
    'cell-busy': 'Something is already growing there.',
    'empty-cell': 'Nothing planted in that spot yet.',
    'not-ready': 'Not ready yet — it will get there. 🌱',
    'already-watered': 'Already watered today.',
    'bad-crop': 'Unknown crop.',
    'bad-cell': 'Pick one of the plot squares.',
    'not-enough': 'Not enough in your basket for that.',
    'no-neighbor': 'That neighbor is not around.',
    'unknown-recipe': 'Unknown recipe.',
    'not-cookable': 'Not enough contributions yet — neighbors are on it.',
    'already-cooking': 'That meal is already on the stove.',
    'too-much': 'That is more than the recipe needs.',
    'crop-not-needed': 'That crop is not part of this recipe.',
    'bad-count': 'How many? A number, please.',
    'nickname-required': 'A nickname, first!',
    'no-seeds': 'No seeds for that — the shared shed has a daily ration! 🛖',
    'no-can': 'You need a watering can — borrow one at the shed. 🛖',
    'no-shovel': 'You need a shovel — the shed lends one. 🛖',
    'ration-empty': 'That ration is empty until tomorrow — the shed restocks daily.',
    'already-have': 'You are already carrying one of those.',
    'bad-item': 'The shed did not recognize that.',
    'bad-gift': 'That is not a gift-able thing.',
    'nothing-contributed': 'You have not contributed that to this recipe.',
    'bad-tool': 'The shed did not recognize that tool.',
    'bad-color': 'Pick a color from the palette.',
    'name-taken': 'That name is already a neighbor — try a variation!',
    'bad-nickname': 'Hmm, that name has characters we cannot show. Try again?',
    'not-a-producer': 'Take the honor-code pledge at your stall first! 🏪',
    'already-pledged': 'You already tend a stall — happy trading!',
    'stall-full': 'Your stall is full (6 listings) — unlist something first.',
    'bad-qty': 'How many would you like?',
    'own-stall': 'That is your own stall! 🏪',
    'not-enough-bushels': 'Not enough bushels — share with the neighborhood to earn more. 🌾',
    'no-listing': 'That listing is already gone.',
    'not-yours': 'That is not yours to change.',
    'no-order': 'No such order.',
    'not-orderable': 'That order is already settled.',
    'unknown-action': 'The market did not recognize that.',
  };
  return table[code] || 'Something nudged that aside.';
}

// --- sim tick ------------------------------------------------------------------
let lastTick = Date.now();
let botsDormant = false;

/** True when at least one human player is connected (bots and agents don't count). */
function humanOnline() {
  for (const c of wss.clients) {
    if (c.player && !c.player.isAgent) return true;
  }
  return false;
}

setInterval(() => {
  const now = Date.now();
  const dt = Math.min(0.5, (now - lastTick) / 1000);
  lastTick = now;
  try {
    world.tick(dt);
    // Neighbors are only active while humans are in the game: an empty
    // world means the bots rest (their gardens keep growing — nothing
    // withers — they just stop acting until someone arrives).
    const active = humanOnline();
    if (bots && active !== !botsDormant) {
      botsDormant = !active;
      log.info(botsDormant ? 'bots resting (no humans online)' : 'bots awake (a human arrived)');
    }
    const botEvents = bots && active ? bots.update(now, dt) : [];
    // Batched player state at tick rate.
    const states = [...world.avatars.entries()].map(([id, av]) => ({
      id,
      x: +av.x.toFixed(2),
      z: +av.z.toFixed(2),
      rot: +av.rot.toFixed(2),
    }));
    broadcast(() => true, { t: MSG.PLAYER_STATES, states });
    for (const ev of botEvents) {
      if (ev.type === 'emote') broadcast(() => true, { t: MSG.EMOTE, id: ev.id, kind: ev.kind });
      else if (ev.type === 'botAction') {
        // Gentle visibility: bots' helpful acts are noticed, never ranked.
        if (ev.action === 'donate' || ev.action === 'contribute') {
          broadcast(() => true, {
            t: MSG.NOTICE,
            text: `${ev.nickname} is helping at the commons. 💛`,
          });
        }
      }
    }
  } catch (err) {
    log.error('tick failed', { error: String(err) });
  }
}, 1000 / TICK_HZ);

// --- world events -> broadcasts -------------------------------------------------
world.on('plotChanged', ({ plot }) => broadcast(() => true, { t: MSG.PLOT_CHANGED, plot }));
world.on('commonsChanged', ({ commons }) =>
  broadcast(() => true, { t: MSG.COMMONS_CHANGED, commons })
);
world.on('recipesChanged', ({ recipes }) =>
  broadcast(() => true, { t: MSG.RECIPES_CHANGED, recipes, cookbook: world.recipes.cookbook })
);
world.on('inventory', ({ playerId, inventory }) =>
  broadcast((c) => c.player?.id === playerId, { t: MSG.INVENTORY, inventory })
);
world.on('inventoryFor', ({ playerId, inventory }) =>
  broadcast((c) => c.player?.id === playerId, { t: MSG.INVENTORY, inventory })
);
world.on('itemsChanged', ({ playerId, items }) =>
  broadcast((c) => c.player?.id === playerId, { t: MSG.ITEMS_CHANGED, items })
);
world.on('itemsFor', ({ playerId, items }) =>
  broadcast((c) => c.player?.id === playerId, { t: MSG.ITEMS_CHANGED, items })
);
world.on('feastStarted', (e) => broadcast(() => true, { t: MSG.FEAST_STARTED, ...e }));
world.on('feastEnded', ({ recipeId }) =>
  broadcast(() => true, {
    t: MSG.FEAST_ENDED,
    recipeId,
    cookbook: world.recipes.cookbook,
  })
);
world.on('notice', ({ text }) => broadcast(() => true, { t: MSG.NOTICE, text }));
world.on('marketChanged', () => broadcastMarketState());
world.on('bushels', ({ playerId, amount, act }) => {
  // Balance changes go only to the earner (bots earn constantly; no need to
  // push market state to everyone). Certificate badges refresh on the next
  // market state push.
  broadcast((c) => c.player?.id === playerId, { t: MSG.BUSHELS, amount, act });
});
world.on('playerProfile', (profile) =>
  broadcast(() => true, { t: MSG.PLAYER_PROFILE, ...profile })
);

// --- lifecycle ---------------------------------------------------------------------
const saveTimer = setInterval(() => {
  try {
    world.save();
  } catch (err) {
    log.error('save failed', { error: String(err) });
  }
}, SAVE_EVERY_MS);

function shutdown(signal) {
  log.info('shutting down', { signal });
  try {
    world.save();
  } catch (err) {
    log.error('final save failed', { error: String(err) });
  }
  clearInterval(saveTimer);
  clearInterval(heartbeat);
  server.close();
  process.exit(0);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

server.listen(PORT, () => {
  log.info('dome gardens online', { port: PORT, bots: BOT_COUNT, dataDir: DATA_DIR });
});
