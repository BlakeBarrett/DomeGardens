import test from 'node:test';
import assert from 'node:assert/strict';
import { friendlyName } from '../shared/friendly-name.js';

// One display rule for plates, chat, dome tags, and toasts (BUG-4/suggestion 8:
// a human-chosen name with a few digits is a real name, not debug junk).

test('human-chosen names survive, even with a few digits', () => {
  assert.equal(friendlyName('Fernwhistle286', 6), 'Fernwhistle286');
  assert.equal(friendlyName('Grace', 2), 'Grace');
  assert.equal(friendlyName('Thistle 2', 3), 'Thistle 2'); // server suffix
});

test('id-ish junk becomes a cozy deterministic fallback', () => {
  const a = friendlyName('Vis83501', 83);
  const b = friendlyName('Vis83501', 83);
  assert.equal(a, b, 'deterministic per id');
  assert.match(a, /^[A-Z][a-z]+-\d+$/);
  assert.equal(friendlyName('', 7), friendlyName(null, 7));
  // Same id, same word — neighbors never see two selves.
  assert.equal(friendlyName('Vis83501', 7), friendlyName('qq', 7));
});