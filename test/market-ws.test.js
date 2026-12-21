import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

// The market actions travel over the same websocket as everything else.
// This test proves the whole loop works end to end: join -> pledge -> list
// -> order -> deliver -> cancelOrder. (It exists because MSG.MARKET was
// once missing from the protocol: the client sent `t: undefined`, the
// server's guard dropped the frame, and every market button was silently
// dead. A unit test of the Market class never saw that.)

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = 8976; // throwaway port; skip if occupied
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = path.join('/tmp', 'dg-market-ws-test');

function startServer() {
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), DATA_DIR, BOTS: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.resume();
  child.stderr.resume();
  return child;
}

async function waitForHealth(timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE}/health`);
      if (res.ok) return res.json();
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not become healthy');
}

function connect() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    ws.messages = [];
    ws.waiters = [];
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw);
      ws.messages.push(msg);
      ws.waiters = ws.waiters.filter((w) => {
        if (w.pred(msg)) {
          w.resolve(msg);
          return false;
        }
        return true;
      });
    });
    ws.on('error', reject);
    ws.on('open', () => resolve(ws));
  });
}

function waitFor(ws, pred, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const existing = ws.messages.find(pred);
    if (existing) return resolve(existing);
    const timer = setTimeout(() => reject(new Error('timeout waiting for message')), timeoutMs);
    ws.waiters.push({
      pred,
      resolve: (m) => {
        clearTimeout(timer);
        resolve(m);
      },
    });
  });
}

function send(ws, msg) {
  ws.send(JSON.stringify(msg));
}

const market = (ws, action, extra = {}) => send(ws, { t: 'market', action, ...extra });

let server;
test.before(async () => {
  server = startServer();
  await waitForHealth();
});
test.after(() => {
  server?.kill('SIGKILL');
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
});

test('the full market loop works over the websocket: pledge -> list -> order -> deliver -> cancel', async () => {
  const gardener = await connect();
  const neighbor = await connect();
  try {
    send(gardener, { t: 'join', nickname: 'Market-Gardener' });
    const gWelcome = await waitFor(gardener, (m) => m.t === 'welcome');
    send(neighbor, { t: 'join', nickname: 'Market-Neighbor' });
    const nWelcome = await waitFor(neighbor, (m) => m.t === 'welcome');
    const neighborId = nWelcome.you.id;
    assert.ok(gWelcome.you.id != null && neighborId != null);

    // A listing before the pledge is refused — and the refusal proves the
    // frame reached handleMarket at all (previously it never did).
    market(gardener, 'list', { crop: 'wheat', count: 1 });
    const refusal = await waitFor(gardener, (m) => m.t === 'error' && m.code === 'not-a-producer');
    assert.ok(refusal);

    // Pledge: the stall opens.
    market(gardener, 'pledge');
    await waitFor(gardener, (m) => m.t === 'marketState' && m.you?.isProducer === true);

    // Every new neighbor carries starter wheat; list two of them.
    market(gardener, 'list', { crop: 'wheat', count: 2 });
    const listed = await waitFor(
      gardener,
      (m) => m.t === 'marketState' && (m.you?.myListings?.length ?? 0) >= 1
    );
    const listing = listed.you.myListings[0];
    assert.equal(listing.crop, 'wheat');
    // Escrow: the listed wheat leaves the basket right away.
    const escrowed = gardener.messages.find((m) => m.t === 'inventory' && m.inventory?.wheat === 0);
    assert.ok(escrowed, 'listing escrowed the wheat');

    // The neighbor orders one — then a second, which the producer cancels.
    market(neighbor, 'order', { listingId: listing.id, qty: 1 });
    const ordered = await waitFor(
      neighbor,
      (m) => m.t === 'marketState' && (m.you?.orders?.length ?? 0) >= 1
    );
    const order = ordered.you.orders[0];
    assert.equal(order.producerName, 'Market-Gardener');

    market(neighbor, 'order', { listingId: listing.id, qty: 1 });
    const second = await waitFor(
      neighbor,
      (m) => m.t === 'marketState' && (m.you?.orders?.length ?? 0) >= 2
    );
    const cancelTarget = second.you.orders.find((o) => o.id !== order.id);

    // Cancel: full refund to the buyer, no blame. (BUSHELS frames are scoped
    // to the earner and carry no playerId — the amount+act pair is the proof.)
    market(gardener, 'cancelOrder', { orderId: cancelTarget.id });
    const refunded = await waitFor(
      neighbor,
      (m) => m.t === 'bushels' && m.amount === cancelTarget.price && m.act === 'refund'
    );
    assert.ok(refunded);

    // Deliver the first order: the food lands in the buyer's basket. The
    // neighbor already carries 2 starter wheat, so look for 3.
    market(gardener, 'deliver', { orderId: order.id });
    const delivered = await waitFor(
      neighbor,
      (m) => m.t === 'inventory' && (m.inventory?.wheat ?? 0) >= 3
    );
    assert.ok(delivered);
  } finally {
    gardener.close();
    neighbor.close();
  }
});