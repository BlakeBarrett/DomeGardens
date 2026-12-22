import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { World } from './world.js';
import { Persist } from './persist.js';
import { BotRoster } from './bots.js';
import { log, newCorrelationId } from './log.js';
import { isValidEmail, sendMagicLink } from './auth.js';
import { pickLang, renderMarketing } from './marketing.js';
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
// GCS-first load (WORLD_BUCKET env): on Cloud Run the instance disk is
// ephemeral, so the bucket is the source of truth across deploys.
const hadSnapshot = world.load(await persist.loadSnapshot());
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
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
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
  // The marketing page is rendered server-side in the requested language
  // (?lang=es, or Accept-Language es): crawlers and link previews get the
  // language they asked for, and hreflang stays honest.
  if (urlPath === '/' || urlPath === '/index.html') {
    const html = fs.readFileSync(path.join(ROOT, 'client', 'marketing.html'), 'utf8');
    const lang = pickLang(new URL(req.url, `http://${req.headers.host || 'localhost'}`), req.headers);
    const body = renderMarketing(html, lang);
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-cache',
    });
    res.end(body);
    return;
  }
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
  } else if (urlPath === '/game' || urlPath === '/game/') {
    filePath = path.join(ROOT, 'client', 'index.html');
  } else if (urlPath === '/favicon.ico') {
    // Browsers ask for this by habit; the SVG icon is the real favicon.
    filePath = path.join(ROOT, 'public', 'icons', 'icon.svg');
  } else if (urlPath === '/robots.txt' || urlPath === '/sitemap.xml') {
    // SEO files live in public/ but crawlers expect them at the root.
    filePath = path.join(ROOT, 'public', urlPath.slice(1));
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
  // --- admin (hidden unless ADMIN_TOKEN is configured) ------------------------
  if (url.pathname.startsWith('/api/admin/')) {
    const expected = process.env.ADMIN_TOKEN;
    const got = req.headers['x-admin-token'] || url.searchParams.get('token');
    if (!expected || got !== expected) {
      sendJson(res, 404, { error: 'not found' }, req.correlationId);
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/admin/players') {
      const players = [...world.players.byToken.values()].map((p) => ({
        id: p.id,
        nickname: p.nickname,
        isBot: !!p.isBot,
        isAgent: !!p.isAgent,
        hasAccount: world.auth.emailFor(p.id) !== null,
        hasPlot: !!world.plots.get(p.id),
      }));
      sendJson(res, 200, { players }, req.correlationId);
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/admin/mint-link') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 4096) req.destroy();
      });
      req.on('end', async () => {
        try {
          const { email } = JSON.parse(body || '{}');
          if (!isValidEmail(email)) {
            sendJson(res, 400, { error: 'invalid-email' }, req.correlationId);
            return;
          }
          const email_l = email.toLowerCase();
          const account = world.auth.accountFor(email_l);
          if (!account) {
            sendJson(res, 404, { error: 'no-account' }, req.correlationId);
            return;
          }
          // Bypass the per-email cooldown: this is a rescue, not a signup.
          const nickname = account.playerId
            ? world.players.byId(account.playerId)?.nickname || null
            : null;
          const result = world.auth.requestMagicLink({
            email: email_l,
            playerId: account.playerId,
            nickname,
            mode: 'signin',
            force: true,
          });
          const base = `https://${req.headers.host || 'localhost'}`;
          const sent = await sendMagicLink({
            to: email_l,
            link: `${base}/?auth=${result.token}`,
            nickname,
          });
          log.info('admin minted sign-in link', { email: email_l, sent: sent.ok === true });
          sendJson(res, 200, { ok: sent.ok === true, dev: sent.dev === true }, req.correlationId);
        } catch {
          sendJson(res, 400, { error: 'bad json' }, req.correlationId);
        }
      });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/admin/rename-player') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 4096) req.destroy();
      });
      req.on('end', () => {
        try {
          const { nickname, newNickname } = JSON.parse(body || '{}');
          const result = world.adminRenamePlayer(
            typeof nickname === 'string' ? nickname : '',
            typeof newNickname === 'string' ? newNickname : ''
          );
          if (!result.ok) {
            sendJson(res, 404, { error: result.code }, req.correlationId);
            return;
          }
          log.info('admin renamed player', {
            playerId: result.id,
            from: result.from,
            to: result.nickname,
          });
          sendJson(res, 200, result, req.correlationId);
        } catch {
          sendJson(res, 400, { error: 'bad json' }, req.correlationId);
        }
      });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/admin/delete-player') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 4096) req.destroy();
      });
      req.on('end', () => {
        try {
          const { nickname } = JSON.parse(body || '{}');
          const result = world.adminDeletePlayer(typeof nickname === 'string' ? nickname : '');
          if (!result.ok) {
            sendJson(res, 404, { error: result.code }, req.correlationId);
            return;
          }
          log.info('admin deleted player', { playerId: result.id, nickname: result.nickname });
          sendJson(res, 200, result, req.correlationId);
        } catch {
          sendJson(res, 400, { error: 'bad json' }, req.correlationId);
        }
      });
      return;
    }
    sendJson(res, 404, { error: 'not found' }, req.correlationId);
    return;
  }
  // --- magic-link accounts -------------------------------------------------
  if (req.method === 'POST' && url.pathname === '/api/auth/request') {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 4096) req.destroy();
    });
    req.on('end', async () => {
      try {
        const { email, nickname, token, mode } = JSON.parse(body || '{}');
        if (!isValidEmail(email)) {
          sendJson(res, 400, { error: 'invalid-email' }, req.correlationId);
          return;
        }
        // Sign in and sign up are distinct routes: signin only reaches
        // existing accounts, signup only reaches new ones. Each refuses with
        // guidance pointing at the other route.
        const authMode = mode === 'signin' ? 'signin' : 'signup';
        const email_l = email.toLowerCase();
        const account = world.auth.accountFor(email_l);
        // If the requester is playing as a guest, tie the request to them.
        let playerId = null;
        if (typeof token === 'string' && token.length > 10) {
          const p = world.players.byToken.get(token);
          if (p) playerId = p.id;
        }
        let name = typeof nickname === 'string' ? nickname.slice(0, 20).trim() : null;
        if (authMode === 'signin') {
          if (!account) {
            sendJson(res, 404, { error: 'no-account' }, req.correlationId);
            return;
          }
        } else {
          if (account) {
            sendJson(res, 409, { error: 'email-exists' }, req.correlationId);
            return;
          }
          // A guest signing up keeps the name they play under.
          if (!name && playerId) name = world.players.byId(playerId)?.nickname || null;
          // Brand-new signups choose a name now: refuse taken names here
          // (before any email goes out) instead of suffixing later.
          if (!playerId && name && world.players.isNameTaken(name)) {
            sendJson(res, 409, { error: 'name-taken' }, req.correlationId);
            return;
          }
          if (!playerId && !name) {
            sendJson(res, 400, { error: 'name-needed' }, req.correlationId);
            return;
          }
        }
        const result = world.auth.requestMagicLink({
          email: email_l,
          playerId,
          nickname: name || null,
          mode: authMode,
        });
        if (!result.ok) {
          sendJson(res, 429, { error: result.code }, req.correlationId);
          return;
        }
        const base = `https://${req.headers.host || 'localhost'}`;
        const sent = await sendMagicLink({
          to: email_l,
          link: `${base}/?auth=${result.token}`,
          nickname: name,
        });
        // Never claim success when the mail did not go out.
        if (sent.ok !== true) {
          sendJson(res, 502, { error: 'send-failed' }, req.correlationId);
          return;
        }
        log.info('magic link requested', { playerId, mode: authMode });
        sendJson(res, 200, { ok: true, dev: sent.dev === true }, req.correlationId);
      } catch {
        sendJson(res, 400, { error: 'bad json' }, req.correlationId);
      }
    });
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/auth/verify') {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 4096) req.destroy();
    });
    req.on('end', () => {
      try {
        const { token } = JSON.parse(body || '{}');
        const result = world.auth.verify(typeof token === 'string' ? token : '');
        if (!result.ok) {
          sendJson(res, 400, { error: result.code }, req.correlationId);
          return;
        }
        // Sign-ups that began without a connected player get one now. A name
        // taken in the meantime is refused loudly (never suffix-ed).
        if (!result.playerId && result.nickname) {
          const joined = world.join({ nickname: result.nickname });
          if (joined.error === 'name-taken') {
            sendJson(res, 409, { error: 'name-taken' }, req.correlationId);
            return;
          }
          if (joined.player) {
            result.playerId = joined.player.id;
            world.auth.linkPlayer(result.email, result.playerId);
          }
        }
        log.info('magic link verified', { playerId: result.playerId });
        sendJson(
          res,
          200,
          {
            ok: true,
            session: result.session,
            playerId: result.playerId,
            email: result.email,
          },
          req.correlationId
        );
      } catch {
        sendJson(res, 400, { error: 'bad json' }, req.correlationId);
      }
    });
    return;
  }
  // --- public profile pages (/u/<slug>) --------------------------------------
  if (req.method === 'GET' && url.pathname.startsWith('/u/')) {
    const slug = decodeURIComponent(url.pathname.slice(3)).toLowerCase();
    const player = world.findPlayerBySlug(slug);
    if (!player) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        '<!doctype html><meta charset="utf-8"><title>404</title><body style="font-family:system-ui;background:#ffdfb0;color:#27403b;display:grid;place-items:center;height:100vh"><div style="text-align:center"><h1>🌱</h1><p>No neighbor here yet — maybe they haven\'t picked a slug.</p><p><a href="/" style="color:#1f7a70">Visit Dome Gardens</a></p></div>'
      );
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(renderProfilePage(player, world));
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
// 64 KiB: a flag photo (~200×108 JPEG base64) travels inside an interact.
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });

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
      // A magic-link session identifies the player directly — on any device.
      let identified = null;
      if (typeof msg.session === 'string' && msg.session.length > 10) {
        const pid = world.auth.sessionPlayer(msg.session);
        if (pid) identified = world.players.byId(pid);
      }
      const invitedBy = typeof msg.invitedBy === 'string' ? msg.invitedBy.slice(0, 20) : null;
      let res;
      if (identified) {
        // Use the account's canonical identity, not whatever the client sent.
        res = world.join({
          token: identified.token,
          nickname: identified.nickname,
          invitedBy,
        });
      } else {
        const err = validateJoin(msg);
        if (err)
          return send({ t: MSG.ERROR, code: err, message: 'Please send a nickname to join.' });
        res = world.join({
          token: typeof msg.token === 'string' ? msg.token : null,
          nickname: msg.nickname,
          isAgent: msg.agent === true,
          invitedBy,
        });
      }
      if (res.error) {
        return send({ t: MSG.ERROR, code: res.error, message: friendlyError(res.error) });
      }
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
      // Neighbors notice new humans: someone greets or asks them a beat later.
      if (bots && !player.isBot && player.isAgent !== true)
        bots.noteHumanJoined(player, res.created);
      send({ t: MSG.WELCOME, ...world.welcome(player), token: player.token, isNew: res.created });
      if (res.created) {
        broadcast((c) => c !== ws, {
          t: MSG.PLAYER_JOINED,
          player: world.welcome(player).players.find((p) => p.id === player.id),
        });
        // Everyone except the joiner: they don't need a notice about
        // themselves (and it would clobber their welcome toast).
        broadcast((c) => c !== ws, {
          t: MSG.NOTICE,
          key: 'notice.wanderedIn',
          params: { who: player.nickname },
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
        world.setDirection(player.id, dx, dz, Number(msg.run) || 1);
        break;
      }
      case MSG.INTERACT: {
        const err = validateInteract(msg);
        if (err) return send({ t: MSG.ERROR, code: err, message: 'Hmm, not sure about that.' });
        const res = world.interact(player, msg.kind, msg.target, msg.payload || {});
        if (!res.ok && res.code) {
          send({ t: MSG.ERROR, code: res.code, message: friendlyError(res.code) });
        } else if (msg.kind === 'setSlug' && res.ok) {
          // Claiming a slug deserves a visible thank-you.
          send({ t: MSG.NOTICE, key: 'notice.slugClaimed', params: { slug: res.slug } });
        } else if (msg.kind === 'domeEnter' && res.ok) {
          send({ t: MSG.DOME_ENTER_OK, ownerId: res.ownerId });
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
        // A whisper goes to exactly one neighbor — not the whole plaza.
        const toId = msg.toId ? Number(msg.toId) : null;
        if (toId && toId !== player.id) {
          const target = world.players.byId(toId);
          if (!target) return send({ t: MSG.ERROR, code: 'no-neighbor' });
          persist.appendAction({ type: 'whisper', playerId: player.id, toId, text });
          broadcast((c) => c.player?.id === toId, {
            t: MSG.CHAT,
            dm: true,
            fromId: player.id,
            nickname: player.nickname,
            text,
            at: now,
          });
          if (target.isBot) bots?.noteDm(player, target, text);
          break;
        }
        persist.appendAction({ type: 'chat', playerId: player.id, text });
        broadcast(() => true, {
          t: MSG.CHAT,
          id: player.id,
          nickname: player.nickname,
          text,
          at: now,
        });
        // A neighbor answers — the world is never a monologue.
        bots?.noteChat(player, text);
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
// Two silent beats in a row (90 seconds) before a connection is dropped —
// a backgrounded tab or a shaky network deserves patience, and a dropped
// connection no longer moves a neighbor (the world remembers their spot).
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    ws.misses = (ws.misses || 0) + 1;
    if (ws.misses > 2) ws.terminate();
    ws.ping();
  }
}, 30_000);
wss.on('connection', (ws) => ws.on('pong', () => (ws.misses = 0)));

/** Server-rendered public profile page for /u/<slug>. */
function renderProfilePage(player, world) {
  const stats = world.statsOf(player.id);
  const cert = world.market.certificate(player.id);
  const nameOf = (id) => world.players.byId(Number(id))?.nickname || 'a neighbor';
  const top = (ledger) =>
    Object.entries(ledger)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([id, n]) => `<li>${escapeHtml(nameOf(id))} <span class="n">×${n}</span></li>`)
      .join('');
  const harvestTotal = Object.values(stats.harvests).reduce((a, b) => a + b, 0);
  const fishTotal = Object.values(stats.fish || {}).reduce((a, b) => a + b, 0);
  const meals = stats.meals.length
    ? stats.meals.map((m) => `<span class="chip">🍲 ${escapeHtml(m)}</span>`).join(' ')
    : '<span class="muted">No feasts yet — the kitchen is warm and waiting.</span>';
  const pronouns = player.pronouns ? ` (${escapeHtml(player.pronouns)})` : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(player.nickname)} — Dome Gardens</title>
<style>
  body { font-family: system-ui, sans-serif; background: linear-gradient(#ffe8c2, #ffd9a8); color: #27403b;
         margin: 0; min-height: 100vh; display: grid; place-items: center; }
  .card { background: #fff8ec; border: 3px solid #e9c46a; border-radius: 22px; padding: 2rem;
          max-width: 440px; width: min(92vw, 440px); box-shadow: 0 4px 18px rgba(31,122,112,.25); }
  h1 { color: #1f7a70; margin: 0 0 .2rem; font-size: 1.7rem; }
  .badge { display: inline-block; background: #d8f3ef; color: #1f7a70; border-radius: 999px;
           padding: .25rem .8rem; font-size: .85rem; margin-bottom: .8rem; }
  h2 { color: #1f7a70; font-size: 1rem; margin: 1.2rem 0 .4rem; }
  ul { margin: 0; padding-left: 1.2rem; } li { margin: .2rem 0; } .n { color: #6b8f89; font-size: .85rem; }
  .chip { display: inline-block; background: #d8f3ef; border-radius: 999px; padding: .2rem .6rem;
          font-size: .8rem; margin: .15rem .1rem; }
  .muted { color: #6b8f89; font-size: .85rem; }
  .stats { display: flex; gap: 1rem; flex-wrap: wrap; margin-top: .4rem; }
  .stat { background: #fff; border: 2px solid #d8f3ef; border-radius: 12px; padding: .5rem .8rem; font-size: .85rem; }
  .stat b { display: block; font-size: 1.15rem; color: #1f7a70; }
  a.join { display: inline-block; margin-top: 1.4rem; background: #2a9d8f; color: #fff; text-decoration: none;
           padding: .8rem 1.4rem; border-radius: 12px; font-size: 1rem; }
  a.join:hover { background: #1f7a70; }
  a.home { display: block; margin-top: .8rem; color: #1f7a70; font-size: .85rem; }
</style>
</head>
<body>
  <div class="card">
    <h1>${escapeHtml(player.nickname)}${pronouns}</h1>
    <span class="badge">${cert.badge} ${cert.name} steward · domegardens.co/u/${escapeHtml(player.slug)}</span>
    <div class="stats">
      <div class="stat"><b>${stats.meals.length}</b>feasts cooked</div>
      <div class="stat"><b>${harvestTotal}</b>crops harvested</div>
      <div class="stat"><b>${stats.donated}</b>donated</div>
      <div class="stat"><b>${fishTotal}</b>fish caught</div>
    </div>
    <h2>Meals contributed to</h2>
    <div>${meals}</div>
    <h2>Neighbors who helped them</h2>
    <ul>${top(stats.helpedBy) || '<li class="muted">Nobody yet — everyone starts somewhere. 💛</li>'}</ul>
    <h2>Neighbors they've helped</h2>
    <ul>${top(stats.helped) || '<li class="muted">No gifts or garden visits yet.</li>'}</ul>
    <a class="join" href="/?invitedBy=${encodeURIComponent(player.slug)}">Join as ${escapeHtml(player.nickname)}'s neighbor 🌱</a>
    <a class="home" href="/">← Back to the neighborhood</a>
  </div>
</body>
</html>`;
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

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
    'note-empty': 'Write a few words first.',
    'note-too-long': 'Keep the note to 140 characters — short and sweet.',
    'note-too-soon': 'A breath between notes — try again in a moment.',
    'door-full': 'Their doorstep is already piled with gifts 💛',
    'eat-no-soup': 'No soup in your basket — a feast leaves bowls behind.',
    'no-boat': 'No rowboat here.',
    'boat-taken': 'Someone is already out on the water 🚣',
    'boat-too-far': 'The rowboat is moored farther off — walk closer to it.',
    'not-riding': 'You are not out on the water.',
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
    'name-taken':
      'That name is already a neighbor — pick a different one, or sign in with your email to continue as your existing character.',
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
    'slow-down': 'One link at a time — give it a minute and ask again.',
    'invalid-token': 'That sign-in link is not valid. Request a fresh one?',
    expired: 'That link expired (they last 15 minutes). Request a fresh one?',
    'account-required': 'Sign in with email first to claim your slug. 💌',
    'reserved-slug': 'That slug is reserved by the neighborhood itself — try another.',
    'bad-slug': 'Slugs are 3–20 characters: letters, numbers, and dashes.',
    'slug-taken': 'That slug already belongs to a neighbor.',
    'bad-fish': 'The pond did not recognize that catch. 🐟',
  };
  return table[code] || 'Something nudged that aside.';
}

// --- sim tick ------------------------------------------------------------------
let lastTick = Date.now();
let botsDormant = false;

/** Connected human players (bots and agents don't count). */
function humansOnline() {
  return [...wss.clients]
    .filter((c) => c.player && !c.player.isAgent && !c.player.isBot)
    .map((c) => ({ id: c.player.id, nickname: c.player.nickname }));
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
    const humans = humansOnline();
    const active = humans.length > 0;
    if (bots && active !== !botsDormant) {
      botsDormant = !active;
      log.info(botsDormant ? 'bots resting (no humans online)' : 'bots awake (a human arrived)');
    }
    const botEvents = bots && active ? bots.update(now, dt, humans) : [];
    // Batched player state at tick rate.
    const states = [...world.avatars.entries()].map(([id, av]) => ({
      id,
      x: +av.x.toFixed(2),
      z: +av.z.toFixed(2),
      rot: +av.rot.toFixed(2),
    }));
    broadcast(() => true, { t: MSG.PLAYER_STATES, states });
    // While anyone is out rowing, the fleet drifts with them.
    if (world.boats.some((b) => b.takenBy != null)) {
      broadcast(() => true, { t: MSG.BOATS, boats: world.boatsView() });
    }
    for (const ev of botEvents) {
      if (ev.type === 'emote') broadcast(() => true, { t: MSG.EMOTE, id: ev.id, kind: ev.kind });
      else if (ev.type === 'botChat')
        // Neighbor chatter: key+params translate, text is the fallback.
        broadcast(() => true, {
          t: MSG.CHAT,
          nickname: ev.nickname,
          text: ev.text,
          key: ev.key,
          params: ev.params,
        });
      else if (ev.type === 'botDm')
        // A bot answers a whisper, privately.
        broadcast((c) => c.player?.id === ev.toId, {
          t: MSG.CHAT,
          dm: true,
          fromId: ev.fromId,
          nickname: ev.nickname,
          text: ev.text,
          key: ev.key,
          params: ev.params,
        });
      else if (ev.type === 'botAction') {
        // Gentle visibility: bots' helpful acts are noticed, never ranked.
        if (ev.action === 'donate' || ev.action === 'contribute') {
          // Through the notice window: a bot helping twice in a row says
          // "still helping", not the same line at 1.1s gaps.
          world.noticeFor(
            ev.nickname,
            'notice.helpingCommons',
            { who: ev.nickname },
            `${ev.nickname} is helping at the commons. 💛`,
            {
              key: 'notice.helpingAgain',
              text: `${ev.nickname} is still helping at the commons. 💛`,
            }
          );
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
world.on('shedStashChanged', ({ shedStash }) =>
  broadcast(() => true, { t: MSG.SHED_STASH, shedStash })
);
world.on('hungry', ({ playerId, hungry }) =>
  broadcast((c) => c.player?.id === playerId, { t: MSG.HUNGRY, playerId, hungry })
);
// Invited friends get waved in by whoever invited them.
world.on('boatsChanged', ({ boats }) => broadcast(() => true, { t: MSG.BOATS, boats }));
world.on('giftDelivered', ({ playerId, fromNames }) =>
  broadcast((c) => c.player?.id === playerId, {
    t: MSG.NOTICE,
    key: 'notice.giftArrived',
    params: { who: fromNames[fromNames.length - 1] },
  })
);
world.on('noteLeft', ({ targetId, authorName }) => {
  const notes = world.notesOf(targetId);
  broadcast(() => true, { t: MSG.PLAYER_NOTE, id: targetId, notes });
  broadcast(
    (c) => c.player?.id === targetId,
    { t: MSG.NOTICE, key: 'toast.noteLeft', params: { who: authorName } }
  );
});
world.on('seated', ({ playerId }) =>
  broadcast((c) => c.player?.id === playerId, { t: MSG.NOTICE, key: 'hint.seatTap' })
);
world.on('fed', ({ playerId, fedUntil }) =>
  broadcast((c) => c.player?.id === playerId, { t: MSG.FED, fedUntil })
);
world.on('waveIn', ({ fromId }) =>
  broadcast(() => true, { t: MSG.EMOTE, id: fromId, kind: 'wave' })
);
world.on('recipesChanged', ({ recipes }) =>
  broadcast(() => true, { t: MSG.RECIPES_CHANGED, recipes, cookbook: world.recipes.cookbook })
);
world.on('inventory', ({ playerId, inventory, harvests }) =>
  broadcast((c) => c.player?.id === playerId, {
    t: MSG.INVENTORY,
    inventory,
    ...(harvests ? { harvests } : {}),
  })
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
world.on('notice', ({ key, params, text }) =>
  broadcast(() => true, { t: MSG.NOTICE, key, params, text })
);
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

async function shutdown(signal) {
  log.info('shutting down', { signal });
  try {
    // Give the final GCS write a few seconds, but never hang the exit.
    await Promise.race([world.save(), new Promise((resolve) => setTimeout(resolve, 4000))]);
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
