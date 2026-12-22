import test from 'node:test';
import assert from 'node:assert/strict';
import { Market } from '../server/market.js';
import { World } from '../server/world.js';
import { MARKET_PRICES, MARKET_CAPS, stewardTier } from '../shared/market.js';

function makeWorld() {
  let clock = 1_000_000;
  const world = new World({ now: () => clock });
  return { world, advance: (ms) => (clock += ms) };
}

test('welcome grant: every new neighbor starts with bushels', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Maple' }).player;
  assert.equal(world.market.balance(a.id), MARKET_CAPS.welcomeGrant);
  // Rejoining does not re-grant.
  world.join({ token: a.token, nickname: 'Maple' });
  assert.equal(world.market.balance(a.id), MARKET_CAPS.welcomeGrant);
});

test('bushels are earned only by sharing', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Maple' }).player;
  const b = world.join({ nickname: 'Juniper' }).player;
  const start = world.market.balance(a.id);

  world.inventoryOf(a.id).tomato = 5;
  world.interact(a, 'donate', null, { crop: 'tomato', count: 2 });
  assert.equal(world.market.balance(a.id), start + 2, 'donate pays 1/unit');

  world.interact(a, 'gift', null, { toId: b.id, crop: 'tomato', count: 1 });
  assert.equal(world.market.balance(a.id), start + 4, 'gift pays 2/unit');

  world.interact(b, 'plant', null, { cell: 0, crop: 'carrot' });
  world.interact(a, 'water', { cell: 0 }, { ownerId: b.id });
  assert.equal(world.market.balance(a.id), start + 6, 'helping water pays 2');

  // Helping yourself pays nothing.
  world.interact(a, 'water', { cell: 1 }, {});
  assert.equal(world.market.balance(a.id), start + 6);
  void b;
});

test('certificate tiers grow from helping, never from wealth', () => {
  const m = new Market();
  assert.equal(stewardTier(0).id, 'seedling');
  assert.equal(stewardTier(5).id, 'sprout');
  assert.equal(stewardTier(15).id, 'bloom');
  assert.equal(stewardTier(30).id, 'harvest');
  // Helping counts per act (not per unit), so certificates cannot be farmed
  // by one giant donation.
  for (let i = 0; i < 5; i++) m.earn(1, 'donate', 1);
  assert.equal(m.certificate(1).id, 'sprout');
  // Spending never lowers a certificate.
  m.balances.set(1, 0);
  assert.equal(m.certificate(1).id, 'sprout');
});

test('full market loop: pledge -> list -> order -> deliver', () => {
  const { world } = makeWorld();
  const alice = world.join({ nickname: 'Alice' }).player; // buyer
  const bob = world.join({ nickname: 'Bob' }).player; // producer
  world.inventoryOf(bob.id).pumpkin = 4;
  world.inventoryOf(alice.id).tomato = 0;

  // Bob must pledge first.
  assert.equal(world.market.list(bob.id, 'pumpkin', 2).code, 'not-a-producer');
  assert.equal(world.market.pledge(bob.id).ok, true);
  assert.equal(world.market.pledge(bob.id).code, 'already-pledged');

  // List at fair fixed price.
  const listed = world.market.list(bob.id, 'pumpkin', 2);
  assert.equal(listed.ok, true);
  assert.equal(listed.listing.price, MARKET_PRICES.pumpkin);

  // Alice cannot afford 2 pumpkins on her welcome grant? 10 >= 16? No: 2*8=16 > 10.
  assert.equal(world.market.order(alice.id, listed.listing.id, 2).code, 'not-enough-bushels');
  // Buy 1.
  const order = world.market.order(alice.id, listed.listing.id, 1);
  assert.equal(order.ok, true);
  assert.equal(world.market.balance(alice.id), MARKET_CAPS.welcomeGrant - MARKET_PRICES.pumpkin);

  // Delivery moves the food.
  const delivered = world.market.deliver(bob.id, order.order.id);
  assert.equal(delivered.ok, true);
  assert.equal(world.inventoryOf(alice.id).pumpkin, 1);
  assert.equal(world.market.deliver(bob.id, order.order.id).code, 'not-orderable');

  // Buyer cannot deliver their own order; stranger cannot either.
  assert.equal(world.market.deliver(alice.id, order.order.id).code, 'not-yours');
});

test('cancelOrder refunds in full, no blame', () => {
  const m = new Market();
  m.pledge(1);
  const { listing } = m.list(1, 'tomato', 3);
  m.balances.set(2, 20);
  const { order } = m.order(2, listing.id, 2);
  assert.equal(m.balance(2), 20 - 2 * MARKET_PRICES.tomato);
  assert.equal(m.cancelOrder(1, order.id).ok, true);
  assert.equal(m.balance(2), 20, 'full refund');
  assert.equal(m.orders.get(order.id).status, 'cancelled');
  assert.equal(m.listings.get(listing.id).count, 3, 'cancel restores the listing quantity');
});

test('cancelOrder reopens a listing the order closed, without duplicating food', () => {
  const { world } = makeWorld();
  const alice = world.join({ nickname: 'Alice' }).player;
  const bob = world.join({ nickname: 'Bob' }).player;
  world.market.balances.set(alice.id, 100); // enough bushels for the round trip
  world.inventoryOf(bob.id).tomato = 3;
  world.market.pledge(bob.id);
  const { listing } = world.market.list(bob.id, 'tomato', 3);
  assert.equal(world.inventoryOf(bob.id).tomato, 0, 'escrowed');

  // Ordering the whole listing closes it.
  const { order } = world.market.order(alice.id, listing.id, 3);
  assert.equal(world.market.listings.size, 0, 'order closed the empty listing');

  // Cancelling reopens it with every crop still escrowed — food conserved.
  assert.equal(world.market.cancelOrder(bob.id, order.id).ok, true);
  const reopened = world.market.listings.get(listing.id);
  assert.ok(reopened, 'listing reopened');
  assert.equal(reopened.count, 3, 'all crops back in escrow');
  assert.equal(reopened.price, MARKET_PRICES.tomato);
  assert.equal(world.inventoryOf(bob.id).tomato, 0, 'no loose crops created');

  // The reopened listing works again end to end.
  const before = world.inventoryOf(alice.id).tomato || 0; // starter basket
  const again = world.market.order(alice.id, listing.id, 1);
  assert.equal(again.ok, true);
  assert.equal(world.market.deliver(bob.id, again.order.id).ok, true);
  assert.equal(world.inventoryOf(alice.id).tomato, before + 1);
});

test('own-stall purchases and listing caps are refused', () => {
  const m = new Market();
  m.pledge(1);
  const { listing } = m.list(1, 'wheat', 2); // 1 of 6 listings used
  assert.equal(m.order(1, listing.id, 1).code, 'own-stall');
  for (let i = 1; i < MARKET_CAPS.maxListingsPerProducer; i++) {
    assert.equal(m.list(1, 'wheat', 1).ok, true);
  }
  assert.equal(m.list(1, 'wheat', 1).code, 'stall-full');
  assert.equal(m.list(1, 'dragonfruit', 1).code, 'bad-crop');
});

test('feast completion pays every contributor', () => {
  const { world, advance } = makeWorld();
  const a = world.join({ nickname: 'Maple' }).player;
  const b = world.join({ nickname: 'Juniper' }).player;
  world.inventoryOf(a.id).tomato = 3;
  world.inventoryOf(b.id).wheat = 3;
  world.interact(a, 'contribute', null, {
    recipeId: 'neighborhood-soup',
    crop: 'tomato',
    count: 3,
  });
  world.interact(b, 'contribute', null, { recipeId: 'neighborhood-soup', crop: 'wheat', count: 3 });
  world.interact(a, 'cook', null, { recipeId: 'neighborhood-soup' });
  const beforeA = world.market.balance(a.id);
  const beforeB = world.market.balance(b.id);
  advance(61_000);
  world.tick(0.016);
  assert.equal(world.market.balance(a.id), beforeA + 5, 'feast share');
  assert.equal(world.market.balance(b.id), beforeB + 5);
});

test('escrow: listings reserve crops; unlisting returns them', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Maple' }).player;
  world.inventoryOf(a.id).tomato = 3;
  world.market.pledge(a.id);

  // Cannot list what you do not have.
  assert.equal(world.market.list(a.id, 'tomato', 4).code, 'not-enough');
  const { listing } = world.market.list(a.id, 'tomato', 2);
  assert.equal(world.inventoryOf(a.id).tomato, 1, 'escrowed');

  // Unlisting brings the crops home.
  world.market.unlist(a.id, listing.id);
  assert.equal(world.inventoryOf(a.id).tomato, 3);
});

test('market state persists through snapshot/load', () => {
  const saved = {};
  const persist = {
    loadSnapshot: () => saved.snapshot || null,
    saveSnapshot: (s) => (saved.snapshot = s),
    appendAction: () => {},
  };
  const w1 = new World({ persist });
  const a = w1.join({ nickname: 'Maple' }).player;
  w1.inventoryOf(a.id).herb = 2;
  w1.market.pledge(a.id);
  w1.market.list(a.id, 'herb', 2);
  w1.market.earn(a.id, 'donate', 3);
  w1.save();

  const w2 = new World({ persist });
  w2.load();
  assert.equal(w2.market.listings.size, 1);
  assert.equal(w2.market.balance(a.id), MARKET_CAPS.welcomeGrant + 3);
  assert.equal(w2.market.producer(a.id).pledged, true);
});

test('bulletin reflects market and commons', () => {
  const m = new Market();
  const recipes = [{ id: 'r', name: 'Test Pie', ingredients: [{ crop: 'pumpkin', count: 4 }] }];
  m.pledge(1);
  m.list(1, 'pumpkin', 1);
  const lines = m.bulletin(recipes, { pumpkin: 12 });
  // Lines carry key+params for translation, with English text as fallback.
  const texts = lines.map((l) => (typeof l === 'string' ? l : l.text));
  assert.ok(lines.some((l) => l.key === 'bulletin.hungry'));
  assert.ok(texts.some((s) => s.includes('hungry for pumpkin')));
  assert.ok(texts.some((s) => s.includes('commons shelf')));
});
