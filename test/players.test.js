import test from 'node:test';
import assert from 'node:assert/strict';
import { PlayerStore, newToken, sanitizePlayerName } from '../server/players.js';

test('identify: a caller-provided token becomes the player key (bot stability)', () => {
  const store = new PlayerStore();
  const a = store.identify('bot-stable-marigold', 'Marigold');
  assert.equal(a.created, true);
  assert.equal(a.player.token, 'bot-stable-marigold');
  // Next "restart": same token -> same player, no duplicate name.
  const b = store.identify('bot-stable-marigold', 'Marigold');
  assert.equal(b.created, false);
  assert.equal(b.player.id, a.player.id);
  assert.equal(b.player.nickname, 'Marigold');
});

test('identify: creates on unknown token+nickname, reuses on known token', () => {
  const store = new PlayerStore();
  const a = store.identify(null, 'Maple');
  assert.equal(a.created, true);
  assert.ok(a.player.token);
  const again = store.identify(a.player.token, 'ignored');
  assert.equal(again.created, false);
  assert.equal(again.player.id, a.player.id);
});

test('identify: no nickname, no creation', () => {
  const store = new PlayerStore();
  const res = store.identify(null, '   ');
  assert.equal(res.player, null);
  assert.equal(store.identify('bogus-token', '').player, null);
});

test('sanitizePlayerName strips control chars and angle brackets, caps length', () => {
  assert.equal(sanitizePlayerName('  Maple\n<B>  '), 'MapleB');
  assert.equal(sanitizePlayerName('a'.repeat(50)).length, 20);
});

test('sanitizePlayerName neutralizes attribute-breaking nicknames (stored XSS)', () => {
  // Regression: a nickname like x" onclick="alert(1) must never survive with
  // the characters that break out of an HTML attribute or tag.
  const clean = sanitizePlayerName('x" onclick="alert(1)');
  assert.ok(!/[<>"'`=]/.test(clean), `no markup characters survive: ${clean}`);
  const img = sanitizePlayerName('<img src=x onerror=alert(1)>');
  assert.ok(!/[<>"'`=]/.test(img), `tag payload neutralized: ${img}`);
});

test('taken names are refused, never suffixed', () => {
  const store = new PlayerStore();
  const a = store.identify(null, 'Maple');
  assert.equal(a.player.nickname, 'Maple');
  // Case-insensitive collision: refused with guidance, not "Maple 2".
  const b = store.identify(null, 'maple');
  assert.equal(b.error, 'name-taken');
  assert.equal(b.player, undefined);
  const c = store.identify(null, 'Maple');
  assert.equal(c.error, 'name-taken');
  // A genuinely free name still works.
  const d = store.identify(null, 'Maple 2');
  assert.equal(d.player.nickname, 'Maple 2');
  // Existing tokens keep their names.
  const again = store.identify(a.player.token, 'Whatever');
  assert.equal(again.player.nickname, 'Maple');
  assert.equal(store.isNameTaken('MAPLE'), true);
  assert.equal(store.isNameTaken('Sprout'), false);
});

test('byId and touch', () => {
  const store = new PlayerStore();
  const { player } = store.identify(null, 'Wren');
  assert.equal(store.byId(player.id).nickname, 'Wren');
  const before = player.lastSeen;
  player.lastSeen = 'old';
  store.touch(player);
  assert.notEqual(player.lastSeen, 'old');
  assert.ok(before);
});

test('exportData and erase (data portability + right to be forgotten)', () => {
  const store = new PlayerStore();
  const { player } = store.identify(null, 'Juniper');
  const exported = store.exportData(player.token);
  assert.equal(exported.nickname, 'Juniper');
  assert.equal(exported.token, undefined, 'export must not leak the token');
  assert.equal(store.erase(player.token), true);
  assert.equal(store.exportData(player.token), null);
  assert.equal(store.erase(player.token), false);
});

test('snapshot/load round-trip keeps ids and tokens', () => {
  const store = new PlayerStore();
  store.identify(null, 'A');
  store.identify(null, 'B');
  const store2 = new PlayerStore();
  store2.load(store.snapshot());
  const { player } = store2.identify([...store.byToken.keys()][0], 'x');
  assert.equal(player.nickname, 'A');
  assert.equal(store2.identify(null, 'C').created, true);
  assert.ok(store2.byId(3), 'id sequence continues past loaded players');
});

test('newToken is url-safe and unique', () => {
  const t1 = newToken();
  const t2 = newToken();
  assert.notEqual(t1, t2);
  assert.match(t1, /^[A-Za-z0-9_-]+$/);
});
