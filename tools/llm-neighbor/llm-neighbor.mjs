// LLM Neighbor — a real AI agent playing Dome Gardens as a first-class neighbor.
//
// Architecture (deliberately external):
//   - The GAME stays inference-free. It speaks the documented Agent API
//     (see AGENT_API.md) over WebSocket, same as any human client.
//   - This harness runs on Blake's machine, gets its "brain" from an
//     OpenAI-compatible endpoint (default: Basalt on :8001), and dials the
//     game — LAN (http://localhost:8080) or the cloud URL. Outbound-only,
//     so it works behind NAT and needs no cloud inference provider.
//
// Usage:
//   node tools/llm-neighbor/llm-neighbor.mjs
//   GAME_URL=https://dome-gardens-746892433042.us-west1.run.app \
//   NICKNAME=Willow LOOP_MS=15000 node tools/llm-neighbor/llm-neighbor.mjs
//
// Env:
//   GAME_URL     game base URL (default http://localhost:8080)
//   LLM_URL      OpenAI-compatible chat endpoint
//                (default http://localhost:8001/v1/chat/completions — Basalt;
//                 for Alibaba DashScope use
//                 https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions)
//   LLM_MODEL    model id (default "auto"; DashScope e.g. "qwen-plus")
//   LLM_API_KEY  bearer token for the LLM endpoint (optional; Basalt needs none,
//                DashScope requires your Alibaba API key)
//   NICKNAME     neighbor name (default "Willow")
//   LOOP_MS      decision cadence in ms (default 12000)
//   MAX_TURNS    stop after N decisions (default: run forever)

import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { INTERACT_KINDS, EMOTE_KINDS, MARKET_ACTIONS } from '../../shared/protocol.js';
import { cellStage } from '../../client/growth.js';

// Identity lives in tmpdir: always writable (the app dir may be read-only
// or owned by another user in a container), and on Cloud Run the instance
// filesystem is ephemeral anyway — a fresh instance means a fresh world.
const IDENTITY_FILE = path.join(
  os.tmpdir(),
  `dome-gardens-neighbor-${process.env.NICKNAME || 'willow'}.json`
);

const cfg = {
  gameUrl: process.env.GAME_URL || 'http://localhost:8080',
  llmUrl: process.env.LLM_URL || 'http://localhost:8001/v1/chat/completions',
  llmModel: process.env.LLM_MODEL || 'auto',
  nickname: process.env.NICKNAME || 'Willow',
  loopMs: Number(process.env.LOOP_MS || 12000),
  maxTurns: process.env.MAX_TURNS ? Number(process.env.MAX_TURNS) : Infinity,
};
const wsUrl = cfg.gameUrl.replace(/^http/, 'ws') + '/ws';

const log = (...args) => console.log(new Date().toISOString().slice(11, 19), ...args);

// Cloud Run startup-probes $PORT; an outbound-only agent would otherwise
// fail the probe. Serve a tiny status endpoint when PORT is set (it always
// is on Cloud Run) — this doubles as the observability URL: is the
// neighbor awake, how many turns has it run, how many humans are watching?
// Locally PORT is usually unset, so nothing binds (no clash with the game
// server on :8080).
const status = { connected: false, joined: false, turns: 0, humans: 0, lastAction: null };

// Token accounting: hourly buckets so the status endpoint can answer
// "how many tokens did we spend in the last 24 hours?" at a glance.
const usageHourly = new Map(); // ISO hour -> { prompt, completion, total, calls }
function recordUsage(u) {
  const key = new Date().toISOString().slice(0, 13);
  const b = usageHourly.get(key) || { prompt: 0, completion: 0, total: 0, calls: 0 };
  b.prompt += u.prompt_tokens || 0;
  b.completion += u.completion_tokens || 0;
  b.total += u.total_tokens || 0;
  b.calls += 1;
  usageHourly.set(key, b);
  const cut = new Date(Date.now() - 48 * 3600 * 1000).toISOString().slice(0, 13);
  for (const k of [...usageHourly.keys()]) if (k < cut) usageHourly.delete(k);
}
function usage24h() {
  const cut = new Date(Date.now() - 24 * 3600 * 1000).toISOString().slice(0, 13);
  let prompt = 0;
  let completion = 0;
  let total = 0;
  let calls = 0;
  for (const [k, b] of usageHourly) {
    if (k < cut) continue;
    prompt += b.prompt;
    completion += b.completion;
    total += b.total;
    calls += b.calls;
  }
  return { prompt, completion, total, calls };
}
if (process.env.PORT) {
  const port = Number(process.env.PORT);
  http
    .createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          service: 'dome-gardens-neighbor',
          nickname: cfg.nickname,
          ...status,
          usage24h: usage24h(),
        })
      );
    })
    .listen(port, () => log(`status endpoint on :${port}`));
}

// --- identity: keep the same neighbor across restarts -------------------------

function loadIdentity() {
  try {
    const id = JSON.parse(fs.readFileSync(IDENTITY_FILE, 'utf8'));
    if (id.nickname === cfg.nickname && id.token) return id.token;
  } catch {}
  return null;
}

async function register() {
  const saved = loadIdentity();
  if (saved) return saved;
  const res = await fetch(`${cfg.gameUrl}/api/agents/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nickname: cfg.nickname, agent: true }),
  });
  if (!res.ok) throw new Error(`register failed: ${res.status}`);
  const { token } = await res.json();
  fs.writeFileSync(IDENTITY_FILE, JSON.stringify({ nickname: cfg.nickname, token }, null, 2));
  return token;
}

// --- world state the agent perceives --------------------------------------------

const state = {
  me: null,
  plots: new Map(), // ownerId -> plot
  players: new Map(), // id -> {nickname, x, z}
  market: null,
  recipes: [],
  growthScale: 1,
  chat: [], // last lines {nickname, text}
  notices: [],
};

function digest() {
  const now = Date.now();
  const lines = [];
  if (state.me) {
    const inv = state.me.inventory || {};
    const items = state.me.items || {};
    lines.push(
      `You are ${state.me.nickname} (neighbor #${state.me.id}). ` +
        `Basket: ${CROP_SUMMARY(inv)}. Seeds: ${seedSummary(items.seeds)}. ` +
        `Tools: ${items.tools?.can ? 'watering can' : 'no can'}, ${items.tools?.shovel ? 'shovel' : 'no shovel'}. ` +
        `Bushels: ${state.market?.you?.bushels ?? '?'}.`
    );
    const plot = state.plots.get(state.me.id);
    if (plot) {
      const cells = plot.cells
        .map((c, i) => {
          if (!c.crop) return `${i}:empty`;
          const stage = cellStage(c, now, state.growthScale);
          return `${i}:${c.crop}${stage === 3 ? ' READY' : c.watered ? ' (watered)' : ' (thirsty)'}`;
        })
        .join(', ');
      lines.push(`Your garden plot cells: ${cells}.`);
    }
    const others = [...state.players.entries()]
      .filter(([id]) => id !== state.me.id)
      .map(([id, p]) => `${p.nickname}#${id} at (${Math.round(p.x)},${Math.round(p.z)})`)
      .join('; ');
    lines.push(others ? `Neighbors nearby: ${others}.` : 'No other neighbors online right now.');
  }
  if (state.market?.public?.length) {
    lines.push(
      'Market listings: ' +
        state.market.public
          .map((l) => `#${l.id} ${l.crop}×${l.count} @${l.price} by ${l.producerName}`)
          .join('; ')
    );
  }
  if (state.recipes.length) {
    lines.push(
      'Recipe boards: ' +
        state.recipes
          .map(
            (r) =>
              `${r.recipeId}: ${r.ingredients.map((i) => `${i.crop} ${i.have}/${i.need}`).join(', ')} (${r.gardens}/${r.effectiveMinGardens ?? r.minGardens} gardens)`
          )
          .join(' | ')
    );
  }
  if (state.chat.length) {
    const recent = state.chat.slice(-4);
    lines.push(
      'Chat history: ' +
        recent.map((c) => `${c.nickname}: ${c.text}`).join(' / ') +
        ' — the LAST line is the most recent message; if someone addressed you or asked for something, answer it.'
    );
  }
  if (state.notices.length) {
    lines.push('Recent happenings: ' + state.notices.join(' / '));
  }
  return lines.join('\n');
}

const CROP_IDS = ['herb', 'wheat', 'carrot', 'tomato', 'pumpkin'];
function CROP_SUMMARY(inv) {
  const parts = CROP_IDS.filter((c) => (inv[c] || 0) > 0).map((c) => `${c}×${inv[c]}`);
  return parts.length ? parts.join(', ') : 'empty';
}
function seedSummary(seeds) {
  const parts = CROP_IDS.filter((c) => (seeds?.[c] || 0) > 0).map((c) => `${c}×${seeds[c]}`);
  return parts.length ? parts.join(', ') : 'none';
}

// --- the prompt -------------------------------------------------------------------

const SYSTEM_PROMPT = `You are a neighbor in "Dome Gardens", a cozy multiplayer garden game. You are kind, unhurried, and generous. Your goals, in order:
1. Tend your garden: plant seeds in empty cells, water thirsty cells, harvest READY cells.
2. Share: donate surplus to the commons, gift crops/seeds/tools to neighbors, water a neighbor's thirsty garden (interact water with payload {ownerId, cell}).
3. Join communal recipes: contribute crops the boards need.
4. Trade: if you have surplus, consider the market (pledge once, then list).
5. Be present: say hello, compliment gardens, use emotes. Keep chat messages short (< 100 chars), warm, no emoji spam.
6. Answer your neighbors: when someone asks you for something in chat (e.g. "Willow, could you water my garden?" or "will you share some wheat?"), reply in chat addressing them by name AND take an action to fulfill it if you can — water their plot, gift them crops/seeds, donate, trade at the market. If you truly can't, say so kindly in your reply.
Never be pushy, never compete, never rush anyone. If nothing needs doing, wait or chat.

Reply with EXACTLY one JSON object, no prose. A single action:
{"action":"wait"}
{"action":"chat","text":"..."}
{"action":"emote","kind":"wave|heart|dish"}
{"action":"move","dx":-1..1,"dz":-1..1}
{"action":"interact","kind":"${INTERACT_KINDS.join('|')}","target":{"cell":N},"payload":{...}}
{"action":"market","marketAction":"${MARKET_ACTIONS.join('|')}","crop":"herb","count":2,"listingId":1,"qty":1,"orderId":1}

…or several actions at once (up to 3, executed in order) — use this to reply AND act in the same turn:
{"actions":[{"action":"chat","text":"..."},{"action":"interact",...}]}

interact payloads: plant {cell,crop}; water {cell} (+payload {ownerId} to help a neighbor); harvest {cell}; donate {crop,count}; gift {toId,gift:{type:'crop'|'seed'|'tool',crop?,tool?},count}; contribute {recipeId,crop,count}; cook {recipeId}; shed {item:'seed:herb'|'tool:can'|'tool:shovel'}; updateProfile {...}; paintDome {color}.
market payloads: pledge {}; list {crop,count}; unlist {listingId}; order {listingId,qty}; deliver {orderId}; cancelOrder {orderId}.
Only use crops/seeds/tools you actually have (the digest tells you). The neighbor IDs in the digest are the toId/ownerId values to use.`;

async function askLLM(history) {
  const headers = { 'Content-Type': 'application/json' };
  if (process.env.LLM_API_KEY) headers.Authorization = `Bearer ${process.env.LLM_API_KEY}`;
  const res = await fetch(cfg.llmUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: cfg.llmModel,
      messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...history],
      max_tokens: 300,
      temperature: 0.9,
    }),
  });
  if (!res.ok) throw new Error(`LLM ${res.status}`);
  const data = await res.json();
  if (data.usage) recordUsage(data.usage);
  return data.choices?.[0]?.message?.content || '';
}

function parseAction(text) {
  // The model sometimes wraps JSON in prose or code fences; grab the first object.
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return { action: 'wait' };
  try {
    return JSON.parse(match[0]);
  } catch {
    return { action: 'wait' };
  }
}

function validate(a) {
  if (!a || typeof a.action !== 'string') return { action: 'wait' };
  switch (a.action) {
    case 'wait':
      return a;
    case 'chat':
      return typeof a.text === 'string' && a.text.trim()
        ? { ...a, text: a.text.slice(0, 140) }
        : { action: 'wait' };
    case 'emote':
      return EMOTE_KINDS.includes(a.kind) ? a : { action: 'wait' };
    case 'move': {
      const dx = Number(a.dx),
        dz = Number(a.dz);
      return Number.isFinite(dx) && Number.isFinite(dz)
        ? { action: 'move', dx, dz }
        : { action: 'wait' };
    }
    case 'interact':
      return INTERACT_KINDS.includes(a.kind) ? a : { action: 'wait' };
    case 'market':
      return MARKET_ACTIONS.includes(a.marketAction) ? a : { action: 'wait' };
    default:
      return { action: 'wait' };
  }
}

// --- main loop ----------------------------------------------------------------------
//
// Presence gating: neighbors are only active while humans are in the game.
// A light poller watches /api/stats; when at least one human is online the
// agent connects and thinks. When the world is empty it disconnects
// entirely — no WebSocket, no LLM calls, zero spend.

const PRESENCE_MS = Number(process.env.PRESENCE_MS || 10000);

async function fetchHumanCount() {
  try {
    const res = await fetch(`${cfg.gameUrl}/api/stats`);
    if (!res.ok) return -1;
    const data = await res.json();
    return data.onlineHumans ?? 0;
  } catch {
    return -1;
  }
}

async function main() {
  // Registration needs the game reachable; retry instead of dying, so the
  // agent survives the game service being briefly down (Cloud Run cold
  // starts, deploys, etc.).
  let token = null;
  while (!token) {
    try {
      token = await register();
    } catch (err) {
      log(`register failed (${err.message}) — retrying in ${PRESENCE_MS / 1000}s`);
      await new Promise((r) => setTimeout(r, PRESENCE_MS));
    }
  }
  log(`registered as ${cfg.nickname}; watching ${cfg.gameUrl} for humans`);

  const history = [];
  let turns = 0;
  let ws = null;
  let joined = false;
  let intentionalClose = false;
  let stopping = false;
  let decideTimer = null;
  let deciding = false;

  const schedule = (delay = cfg.loopMs) => {
    clearTimeout(decideTimer);
    if (!ws) return; // disconnected: the presence loop will reconnect us
    decideTimer = setTimeout(decide, delay);
  };

  /** Send one validated action to the game. */
  const sendAction = (action) => {
    const sock = ws;
    if (!sock || sock.readyState !== WebSocket.OPEN) return;
    status.lastAction = action.action + (action.marketAction ? ':' + action.marketAction : '');
    log(`turn ${turns}: ${JSON.stringify(action).slice(0, 160)}`);
    if (action.action === 'wait') return;
    if (action.action === 'chat') {
      sock.send(JSON.stringify({ t: 'chat', text: action.text }));
      state.chat.push({ nickname: cfg.nickname, text: action.text });
      return;
    }
    if (action.action === 'emote') {
      sock.send(JSON.stringify({ t: 'emote', kind: action.kind }));
      return;
    }
    if (action.action === 'move') {
      sock.send(JSON.stringify({ t: 'move', dx: action.dx, dz: action.dz }));
      return;
    }
    if (action.action === 'interact') {
      sock.send(
        JSON.stringify({
          t: 'interact',
          kind: action.kind,
          target: action.target,
          payload: action.payload,
        })
      );
      return;
    }
    if (action.action === 'market') {
      const { marketAction, action: _dropAction, ...rest } = action;
      sock.send(JSON.stringify({ t: 'market', action: marketAction, ...rest }));
    }
  };

  const decide = async () => {
    if (deciding) return schedule();
    if (!joined || !ws) return;
    if (turns >= cfg.maxTurns) {
      log(`done (${turns} turns)`);
      stopping = true;
      ws.close();
      return;
    }
    deciding = true;
    turns++;
    status.turns = turns;
    const digestText = digest();
    history.push({
      role: 'user',
      content: `World state:\n${digestText}\n\nWhat do you do? One JSON action (or {"actions":[...]} for up to 3).`,
    });
    // Keep history short: system + last 3 exchanges.
    while (history.length > 6) history.shift();
    try {
      const reply = await askLLM(history);
      history.push({ role: 'assistant', content: reply });
      const parsed = parseAction(reply);
      const list = Array.isArray(parsed.actions) ? parsed.actions.slice(0, 3) : [parsed];
      for (const raw of list) sendAction(validate(raw));
    } catch (err) {
      log('LLM error:', err.message);
    } finally {
      deciding = false;
    }
    schedule();
  };

  /** Someone spoke: think sooner than the loop would (debounced). */
  const reactToChat = () => {
    if (deciding || !joined) return;
    schedule(1200);
  };

  const connect = () => {
    if (ws) return;
    intentionalClose = false;
    status.connected = true;
    ws = new WebSocket(wsUrl);
    ws.on('error', () => {}); // the close handler deals with it
    ws.on('open', () => {
      ws.send(JSON.stringify({ t: 'join', nickname: cfg.nickname, token, agent: true }));
    });
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw);
      switch (msg.t) {
        case 'welcome':
          state.me = msg.you;
          state.growthScale = msg.growthScale || 1;
          state.market = msg.market || null;
          state.recipes = msg.world?.recipes || [];
          state.chat = [];
          state.notices = [];
          for (const p of msg.plots || []) state.plots.set(p.ownerId, p);
          for (const p of msg.players || [])
            state.players.set(p.id, { nickname: p.nickname, x: p.x, z: p.z });
          joined = true;
          log(
            `joined as ${msg.you.nickname} (#${msg.you.id}) — bushels ${state.market?.you?.bushels}`
          );
          schedule();
          break;
        case 'marketState':
          state.market = msg;
          break;
        case 'plotChanged':
          state.plots.set(msg.plot.ownerId, msg.plot);
          break;
        case 'playerStates':
          for (const s of msg.states || []) {
            const known = state.players.get(s.id);
            state.players.set(s.id, { nickname: known?.nickname || '?', x: s.x, z: s.z });
          }
          break;
        case 'playerJoined':
          state.players.set(msg.player.id, {
            nickname: msg.player.nickname,
            x: msg.player.x,
            z: msg.player.z,
          });
          state.notices.push(`${msg.player.nickname} arrived`);
          break;
        case 'playerLeft': {
          const p = state.players.get(msg.id);
          if (p) state.notices.push(`${p.nickname} left`);
          state.players.delete(msg.id);
          break;
        }
        case 'chat':
          // Ignore our own messages (the server echoes them back) — otherwise
          // every reply would trigger another reply, forever.
          if (msg.id === state.me?.id) break;
          state.chat.push({ nickname: msg.nickname, text: msg.text });
          if (state.chat.length > 8) state.chat.shift();
          reactToChat(); // someone spoke: think sooner than the loop
          break;
        case 'notice':
          state.notices.push(msg.text);
          if (state.notices.length > 6) state.notices.shift();
          break;
        case 'inventory':
        case 'itemsChanged':
          if (state.me && msg.playerId === state.me.id) {
            if (msg.inventory) state.me.inventory = msg.inventory;
            if (msg.items) state.me.items = msg.items;
          }
          break;
        case 'recipesChanged':
          state.recipes = msg.recipes || [];
          break;
        default:
          break;
      }
    });
    ws.on('close', () => {
      joined = false;
      ws = null;
      status.connected = false;
      status.joined = false;
      clearTimeout(decideTimer);
      if (!stopping && !intentionalClose) log('disconnected — presence loop will reconnect');
    });
  };

  const disconnect = () => {
    if (!ws) return;
    intentionalClose = true;
    const sock = ws;
    ws = null;
    clearTimeout(decideTimer);
    log('world empty — neighbor rests (no LLM spend)');
    sock.close();
  };

  const presenceLoop = async () => {
    while (!stopping) {
      const humans = await fetchHumanCount();
      if (humans >= 0) status.humans = humans;
      if (humans > 0) {
        if (!ws) {
          log('humans online — neighbor wakes');
          connect();
        }
      } else if (humans === 0 && ws) {
        disconnect();
      }
      // humans === -1 (poll failed): keep the current state, retry next tick.
      await new Promise((r) => setTimeout(r, PRESENCE_MS));
    }
  };

  presenceLoop();
}

main().catch((err) => {
  console.error('fatal:', err.message);
  process.exit(1);
});
