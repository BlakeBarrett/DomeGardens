import test from 'node:test';
import assert from 'node:assert/strict';
import { AuthStore, isValidEmail, sanitizeSlug } from '../server/auth.js';

test('isValidEmail', () => {
  assert.equal(isValidEmail('grace@example.com'), true);
  assert.equal(isValidEmail('nope'), false);
  assert.equal(isValidEmail('a@b'), false);
  assert.equal(isValidEmail('x'.repeat(300) + '@e.com'), false);
});

test('sanitizeSlug: friendly slugs, reserved words rejected', () => {
  assert.equal(sanitizeSlug('Grace!'), 'grace');
  assert.equal(sanitizeSlug('  dome-gardens  '), 'dome-gardens');
  assert.equal(sanitizeSlug('ab'), null, 'too short');
  assert.equal(sanitizeSlug('-nope-'), 'nope', 'edge dashes trimmed, not rejected');
  assert.equal(sanitizeSlug('admin'), 'reserved');
  assert.equal(sanitizeSlug('api'), 'reserved');
  assert.equal(sanitizeSlug('a'.repeat(30)).length, 20, 'capped at 20');
});

test('magic link: request -> verify -> session identifies the player', () => {
  const auth = new AuthStore();
  const req = auth.requestMagicLink({ email: 'Grace@Example.com', playerId: 7, nickname: 'Grace' });
  assert.equal(req.ok, true);
  const ver = auth.verify(req.token);
  assert.equal(ver.ok, true);
  assert.equal(ver.playerId, 7);
  assert.equal(ver.email, 'Grace@Example.com');
  assert.ok(ver.session);
  assert.equal(auth.sessionPlayer(ver.session), 7);
});

test('magic tokens are single-use and expire', () => {
  const auth = new AuthStore();
  const req = auth.requestMagicLink({ email: 'a@b.co' });
  assert.equal(auth.verify(req.token).ok, true);
  assert.equal(auth.verify(req.token).code, 'invalid-token', 'second use fails');
  // Expiry: rewind by crafting an expired pending entry.
  const req2 = auth.requestMagicLink({ email: 'c@d.co' });
  auth.pending.get(req2.token).expiresAt = Date.now() - 1;
  assert.equal(auth.verify(req2.token).code, 'expired');
});

test('request cooldown per email', () => {
  const auth = new AuthStore();
  assert.equal(auth.requestMagicLink({ email: 'x@y.z' }).ok, true);
  assert.equal(auth.requestMagicLink({ email: 'x@y.z' }).code, 'slow-down');
  assert.equal(auth.requestMagicLink({ email: 'other@y.z' }).ok, true, 'other emails unaffected');
});

test('linkPlayer attaches a guest player to an existing account', () => {
  const auth = new AuthStore();
  const req = auth.requestMagicLink({ email: 'g@h.i', playerId: null, nickname: 'Guest' });
  const ver = auth.verify(req.token);
  assert.equal(ver.playerId, null);
  auth.linkPlayer('g@h.i', 42);
  assert.equal(auth.sessionPlayer(ver.session), 42);
  assert.equal(auth.hasAccount(42), true);
  assert.equal(auth.emailFor(42), 'g@h.i');
});

test('sessions cap per account (oldest evicted)', () => {
  const auth = new AuthStore();
  const sessions = [];
  for (let i = 0; i < 12; i++) {
    const req = auth.requestMagicLink({ email: 'multi@dev.co', playerId: 1 });
    // bypass the cooldown for the test
    auth.lastRequested.delete('multi@dev.co');
    sessions.push(auth.verify(req.token).session);
  }
  const account = auth.accounts.get('multi@dev.co');
  assert.equal(account.sessions.length, 10);
  assert.equal(account.sessions.includes(sessions[0]), false, 'oldest evicted');
  assert.equal(account.sessions.includes(sessions[11]), true);
});

test('serialize/load round-trip', () => {
  const auth = new AuthStore();
  const req = auth.requestMagicLink({ email: 'rt@dev.co', playerId: 9 });
  const ver = auth.verify(req.token);
  const auth2 = new AuthStore();
  auth2.load(auth.serialize());
  assert.equal(auth2.sessionPlayer(ver.session), 9);
});

test('sign-in vs sign-up routing: accountFor + mode carries through verify', () => {
  const auth = new AuthStore();
  const req1 = auth.requestMagicLink({ email: 'route@dev.co', playerId: 3, nickname: 'Route', mode: 'signup' });
  auth.verify(req1.token);
  assert.ok(auth.accountFor('route@dev.co'), 'account exists after verify');
  assert.equal(auth.accountFor('nobody@dev.co'), null);
  const req2 = auth.requestMagicLink({ email: 'route@dev.co', playerId: 3, mode: 'signin', force: true });
  const ver = auth.verify(req2.token);
  assert.equal(ver.ok, true);
  assert.equal(ver.playerId, 3);
});

test('force bypasses the per-email cooldown (admin rescue)', () => {
  const auth = new AuthStore();
  assert.equal(auth.requestMagicLink({ email: 'cool@dev.co' }).ok, true);
  assert.equal(auth.requestMagicLink({ email: 'cool@dev.co' }).code, 'slow-down');
  assert.equal(auth.requestMagicLink({ email: 'cool@dev.co', force: true }).ok, true);
});
