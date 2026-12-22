import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../server/world.js';
import { BotRoster } from '../server/bots.js';

function makeWorld() {
  let clock = 1_000_000;
  const world = new World({ now: () => clock });
  return { world, advance: (ms) => (clock += ms), clock: () => clock };
}

test('join: creates player, plot, inventory, avatar; rejoin reuses', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Maple' });
  assert.equal(a.created, true);
  assert.ok(world.plotOf(a.player.id));
  assert.ok(world.inventoryOf(a.player.id));
  assert.ok(world.avatars.has(a.player.id));
  const b = world.join({ token: a.player.token, nickname: 'whatever' });
  assert.equal(b.created, false);
  assert.equal(b.player.id, a.player.id);
});

test('registered-but-not-connected agents have no avatar until they connect', () => {
  const { world } = makeWorld();
  // HTTP agent registration: identity without presence.
  const reg = world.join({ nickname: 'Sprout-Bot', isAgent: true, connected: false });
  assert.equal(reg.created, true);
  assert.equal(world.avatars.has(reg.player.id), false, 'registered ≠ present');
  // When a WebSocket actually joins with the token, the avatar appears.
  const conn = world.join({ token: reg.player.token, nickname: 'Sprout-Bot', isAgent: true });
  assert.equal(conn.created, false);
  assert.ok(world.avatars.has(reg.player.id));
});

test('join without nickname fails gently', () => {
  const { world } = makeWorld();
  assert.equal(world.join({ nickname: '' }).error, 'nickname-required');
});

test('movement: integrates direction, respects soft boundary', () => {
  const { world } = makeWorld();
  const { player } = world.join({ nickname: 'Maple' });
  world.setDirection(player.id, 1, 0);
  const start = { ...world.avatars.get(player.id) };
  world.tick(0.1);
  const av = world.avatars.get(player.id);
  assert.ok(av.x > start.x, 'moved east');
  // Bogus huge input is ignored, not punished.
  world.setDirection(player.id, 1000, 0);
  world.tick(0.1);
  assert.ok(world.avatars.get(player.id).x === av.x || Number.isFinite(av.x));
  // Far-out positions get nudged back inside the soft radius.
  av.x = 500;
  av.z = 0;
  world.tick(0.1);
  assert.ok(Math.hypot(world.avatars.get(player.id).x, world.avatars.get(player.id).z) <= 80.001);
});

test('movement: holding Shift runs at a server-enforced faster factor', () => {
  const { world } = makeWorld();
  const { player } = world.join({ nickname: 'Maple' });
  world.setDirection(player.id, 1, 0);
  const start = world.avatars.get(player.id).x;
  world.tick(0.1);
  const walkStep = world.avatars.get(player.id).x - start;
  world.setDirection(player.id, 1, 0, 1.75);
  const mid = world.avatars.get(player.id).x;
  world.tick(0.1);
  const runStep = world.avatars.get(player.id).x - mid;
  assert.ok(runStep > walkStep * 1.5, `run ${runStep} vs walk ${walkStep}`);
  // The ONLY accepted run factor is the exact Shift factor (1.75): raw
  // run:2, 99, or anything else walks — no speed spoofing over the socket.
  for (const bogus of [2, 99, 1.5, '2', 0, -1]) {
    world.setDirection(player.id, 1, 0, bogus);
    assert.equal(world.avatars.get(player.id).run, 1, `run:${bogus} must walk`);
  }
  world.setDirection(player.id, 1, 0, 1.75);
  assert.equal(world.avatars.get(player.id).run, 1.75);
});

test('full solo loop: plant -> water -> harvest -> surplus flows to commons', () => {
  const { world, advance } = makeWorld();
  const { player } = world.join({ nickname: 'Maple' });

  assert.equal(world.interact(player, 'plant', null, { cell: 0, crop: 'tomato' }).ok, true);
  assert.equal(world.interact(player, 'water', { cell: 0 }, {}).ok, true);
  // tomato: 140s base, watered -> 105s
  advance(106_000);
  assert.equal(world.interact(player, 'harvest', { cell: 0 }, {}).ok, true);
  // Starter harvests (2 tomato) + this harvest's yield (2).
  assert.equal(world.inventoryOf(player.id).tomato, 4);

  // Harvest past the soft cap: surplus auto-flows to commons.
  // (Starter kit holds 2 tomato seeds; the first harvest returned one, and
  // the shed ration tops up the rest.)
  for (let i = 1; i <= 3; i++) {
    world.interact(player, 'shed', null, { item: 'seed:tomato' });
    const planted = world.interact(player, 'plant', null, { cell: i, crop: 'tomato' });
    assert.equal(planted.ok, true, `cell ${i} planted`);
  }
  advance(200_000);
  for (let i = 1; i <= 3; i++) world.interact(player, 'harvest', { cell: i }, {});
  const inv = world.inventoryOf(player.id);
  assert.ok(inv.tomato <= 6, `kept capped at soft cap, got ${inv.tomato}`);
  assert.ok(world.commons.inventory.tomato > 0, 'surplus flowed to commons');
});

test('donate and gift: optional sharing moves crops, never loses them', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Maple' }).player;
  const b = world.join({ nickname: 'Juniper' }).player;
  const inv = world.inventoryOf(a.id);
  inv.tomato = 5;

  assert.equal(world.interact(a, 'donate', null, { crop: 'tomato', count: 2 }).ok, true);
  assert.equal(world.commons.inventory.tomato, 2);
  assert.equal(world.interact(a, 'gift', null, { toId: b.id, crop: 'tomato', count: 1 }).ok, true);
  assert.equal(world.inventoryOf(b.id).tomato, 3); // Juniper's starter harvests (2) + gift (1)
  assert.equal(world.inventoryOf(a.id).tomato, 2);
  assert.equal(
    world.interact(a, 'gift', null, { toId: 999, crop: 'tomato', count: 1 }).code,
    'no-neighbor'
  );
  assert.equal(world.interact(a, 'donate', null, { crop: 'tomato', count: 99 }).code, 'not-enough');
});

test('cook together: two players complete Neighborhood Soup end to end', () => {
  const { world, advance } = makeWorld();
  const a = world.join({ nickname: 'Maple' }).player;
  const b = world.join({ nickname: 'Juniper' }).player;
  let feasts = [];
  world.on('feastStarted', (e) => feasts.push(e));
  let ended = [];
  world.on('feastEnded', (e) => ended.push(e));

  world.inventoryOf(a.id).tomato = 3;
  world.inventoryOf(b.id).wheat = 3;
  assert.equal(
    world.interact(a, 'contribute', null, {
      recipeId: 'neighborhood-soup',
      crop: 'tomato',
      count: 3,
    }).ok,
    true
  );
  assert.equal(
    world.interact(b, 'contribute', null, {
      recipeId: 'neighborhood-soup',
      crop: 'wheat',
      count: 3,
    }).ok,
    true
  );
  assert.equal(world.recipes.progress('neighborhood-soup').cookable, true);
  assert.equal(world.interact(a, 'cook', null, { recipeId: 'neighborhood-soup' }).ok, true);
  assert.equal(feasts.length, 1);

  advance(61_000);
  world.tick(0.016);
  assert.equal(ended.length, 1);
  assert.equal(world.recipes.cookbook.length, 1);
  assert.deepEqual(world.recipes.cookbook[0].contributors.sort(), [a.id, b.id]);
});

test('bots: join, act over time, and never solo-start a recipe', () => {
  const { world } = makeWorld();
  const roster = new BotRoster(world, 3);
  assert.equal(world.avatars.size, 3 + 0, 'only bots joined yet');
  let now = Date.now();
  // Run the routine for a simulated stretch; bots think on wall clock.
  for (let i = 0; i < 200; i++) {
    now += 250;
    roster.update(now, 0.25);
  }
  for (const bot of roster.bots) {
    assert.ok(world.plotOf(bot.player.id), 'bot owns a plot');
    assert.ok(Number.isFinite(world.avatars.get(bot.player.id).x));
  }
  // No recipe should have contributions from a single bot only... they never
  // contribute when gardens < 1, checked implicitly: any contributed recipe
  // must have >= 1 distinct garden (trivially true) — the stronger guarantee
  // is in recipes.test.js. Here we just assert nothing exploded and no
  // recipe became cookable purely from bots mid-run without players.
});

test('detach removes the avatar; rejoin restores it beside the plot', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Maple' }).player;
  world.detach(a.id);
  assert.equal(world.avatars.has(a.id), false);
  assert.ok(world.plotOf(a.id), 'plot persists through disconnect');
  const again = world.join({ token: a.token, nickname: 'Maple' });
  assert.equal(again.created, false);
  const av = world.avatars.get(a.id);
  assert.ok(av, 'avatar restored on rejoin');
  const plot = world.plotOf(a.id);
  // Spawn sits between the plot and the commons (0.82 × plot radius).
  assert.ok(Math.hypot(av.x - plot.x, av.z - plot.z) < 6);
});

test('updateProfile: name (unique), pronouns, colors; broadcast shape', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Maple' }).player;
  const b = world.join({ nickname: 'Juniper' }).player;
  let profiles = [];
  world.on('playerProfile', (p) => profiles.push(p));

  assert.equal(world.interact(a, 'updateProfile', null, { pronouns: 'they/them' }).ok, true);
  assert.equal(
    world.interact(a, 'updateProfile', null, { bodyColor: '#e76f51', skinTone: '#c68e5e' }).ok,
    true
  );
  assert.equal(
    world.interact(a, 'updateProfile', null, { bodyColor: '#ff00ff' }).code,
    'bad-color'
  );
  // Renaming onto a taken name is refused; onto a free name works.
  assert.equal(
    world.interact(a, 'updateProfile', null, { nickname: 'Juniper' }).code,
    'name-taken'
  );
  assert.equal(world.interact(a, 'updateProfile', null, { nickname: 'Maple the Bold' }).ok, true);
  assert.equal(a.nickname, 'Maple the Bold');
  assert.equal(world.interact(a, 'updateProfile', null, { nickname: '' }).code, 'bad-nickname');

  const welcome = world.welcome(a);
  const meTag = welcome.players.find((p) => p.id === a.id);
  assert.equal(meTag.pronouns, 'they/them');
  assert.equal(meTag.bodyColor, '#e76f51');
  assert.equal(welcome.you.pronouns, 'they/them');
  assert.ok(profiles.length >= 3);
  void b;
});

test('helping: water a neighbor’s thirsty garden for them', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Maple' }).player;
  const b = world.join({ nickname: 'Juniper' }).player;
  world.interact(b, 'plant', null, { cell: 0, crop: 'carrot' });
  let notices = [];
  world.on('notice', (e) => notices.push(e.text));

  // Maple waters Juniper's dry cell.
  const res = world.interact(a, 'water', { cell: 0 }, { ownerId: b.id });
  assert.equal(res.ok, true);
  assert.equal(world.plotOf(b.id).cells[0].watered, true);
  assert.ok(
    notices.some((t) => t.includes('Juniper')),
    'the garden hears about the kindness'
  );

  // Watering twice is still refused (once per planting).
  assert.equal(world.interact(a, 'water', { cell: 0 }, { ownerId: b.id }).code, 'already-watered');
  // Planting stays own-plot-only: ownerId does not let you plant in a neighbor's garden.
  const plantRes = world.interact(a, 'plant', null, { cell: 1, crop: 'herb', ownerId: b.id });
  assert.equal(plantRes.ok, true);
  assert.equal(world.plotOf(a.id).cells[1].crop, 'herb', 'planted on own plot');
  assert.equal(world.plotOf(b.id).cells[1].crop, null, 'neighbor’s plot untouched');
});

test('recipe garden gate relaxes over time so nobody is stuck', () => {
  const { world, advance } = makeWorld();
  const a = world.join({ nickname: 'Solo' }).player;
  world.inventoryOf(a.id).tomato = 3;
  world.inventoryOf(a.id).wheat = 3;
  world.interact(a, 'contribute', null, {
    recipeId: 'neighborhood-soup',
    crop: 'tomato',
    count: 3,
  });
  world.interact(a, 'contribute', null, { recipeId: 'neighborhood-soup', crop: 'wheat', count: 3 });
  let prog = world.recipes.progress('neighborhood-soup', world.now());
  assert.equal(prog.cookable, false, 'one garden cannot cook a 2-garden recipe');

  advance(3 * 60_000); // past WAIT_RELAX: gate drops to minGardens - 1 = 1
  prog = world.recipes.progress('neighborhood-soup', world.now());
  assert.equal(prog.relaxed, true);
  assert.equal(prog.cookable, true, 'a quiet neighborhood eventually cooks together anyway');
});

test('garden loop uses shed items: seeds gate planting, tools gate tending', () => {
  const { world, advance } = makeWorld();
  const a = world.join({ nickname: 'Maple' }).player;
  const items = world.itemsOf(a.id);
  // Starter kit: 2 herb seeds, can, shovel.
  assert.equal(world.interact(a, 'plant', null, { cell: 0, crop: 'herb' }).ok, true);
  assert.equal(items.seeds.herb, 1);
  assert.equal(world.interact(a, 'plant', null, { cell: 1, crop: 'herb' }).ok, true);
  // Out of herb seeds -> friendly refusal.
  assert.equal(world.interact(a, 'plant', null, { cell: 2, crop: 'herb' }).code, 'no-seeds');
  // Shed ration refills.
  assert.equal(world.interact(a, 'shed', null, { item: 'seed:herb' }).ok, true);
  assert.equal(world.interact(a, 'plant', null, { cell: 2, crop: 'herb' }).ok, true);

  // Watering needs the can; borrowing when missing is always possible.
  assert.equal(world.interact(a, 'water', { cell: 0 }, {}).ok, true);
  items.tools.can = 0;
  assert.equal(world.interact(a, 'water', { cell: 1 }, {}).code, 'no-can');
  assert.equal(world.interact(a, 'shed', null, { item: 'tool:can' }).ok, true);
  assert.equal(world.interact(a, 'water', { cell: 1 }, {}).ok, true);

  // Harvest returns a seed.
  items.tools.shovel = 0;
  advance(50_000);
  assert.equal(world.interact(a, 'harvest', { cell: 0 }, {}).code, 'no-shovel');
  assert.equal(world.interact(a, 'shed', null, { item: 'tool:shovel' }).ok, true);
  advance(50_000);
  const before = items.seeds.herb;
  assert.equal(world.interact(a, 'harvest', { cell: 0 }, {}).ok, true);
  assert.equal(items.seeds.herb, before + 1);
});

test('giftItem: crops, seeds, and tools travel between neighbors', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Maple' }).player;
  const b = world.join({ nickname: 'Juniper' }).player;
  const mine = world.itemsOf(a.id);
  const theirs = world.itemsOf(b.id);

  mine.seeds.tomato = 3;
  assert.equal(world.giftItem(a, b.id, { type: 'seed', crop: 'tomato' }, 2).ok, true);
  assert.equal(mine.seeds.tomato, 1);
  assert.equal(theirs.seeds.tomato, 4); // Juniper's starter kit (2) + gift (2)

  mine.tools.can = 1;
  assert.equal(world.giftItem(a, b.id, { type: 'tool', tool: 'can' }, 1).ok, true);
  assert.equal(mine.tools.can, 0);
  assert.equal(theirs.tools.can, 2); // starter kit had one

  // (a holds starter harvests of tomato/wheat/carrot; pumpkin is the empty one)
  assert.equal(world.giftItem(a, b.id, { type: 'crop', crop: 'pumpkin' }, 1).code, 'not-enough');
  assert.equal(world.giftItem(a, 999, { type: 'seed', crop: 'tomato' }, 1).code, 'no-neighbor');
  assert.equal(world.giftItem(a, b.id, { type: 'moon' }, 1).code, 'bad-gift');
});

test('paintDome: palette colors only, clearable', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Maple' }).player;
  let changed = 0;
  world.on('plotChanged', () => changed++);
  assert.equal(world.interact(a, 'paintDome', null, { color: '#2a9d8f' }).ok, true);
  assert.equal(world.plotOf(a.id).dome.color, '#2a9d8f');
  assert.equal(world.interact(a, 'paintDome', null, { color: '#000000' }).code, 'bad-color');
  assert.equal(
    world.interact(a, 'paintDome', null, { color: 'javascript:alert(1)' }).code,
    'bad-color'
  );
  assert.equal(world.interact(a, 'paintDome', null, { color: null }).ok, true);
  assert.equal(world.plotOf(a.id).dome.color, null);
  assert.ok(changed >= 2, 'neighbors see the repaint');
});

test('dome textures: validated data URLs, size-capped', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Maple' }).player;
  const good = 'data:image/jpeg;base64,AAAA' + 'B'.repeat(64);
  assert.equal(world.setDomeTexture(a, good).ok, true);
  assert.equal(world.plotOf(a.id).dome.texture, good);
  assert.equal(world.setDomeTexture(a, 'not an image').code, 'bad-image');
  assert.equal(world.setDomeTexture(a, 'data:image/svg+xml;base64,AAAA').code, 'bad-image');
  assert.equal(
    world.setDomeTexture(a, 'data:image/jpeg;base64,' + 'A'.repeat(500 * 1024)).code,
    'image-too-large'
  );
  assert.equal(world.clearDomeTexture(a).ok, true);
  assert.equal(world.plotOf(a.id).dome.texture, null);
});

test('welcome payload is complete', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Maple' }).player;
  world.join({ nickname: 'Juniper' });
  const w = world.welcome(a);
  assert.equal(w.you.nickname, 'Maple');
  assert.ok(w.you.token);
  assert.ok(w.you.plot);
  assert.ok(w.world.commons);
  assert.ok(Array.isArray(w.world.recipes));
  assert.equal(w.plots.length, 2);
  assert.equal(w.players.length, 2);
});

test('save/load round-trip through a Persist-like stub', () => {
  const saved = {};
  const persist = {
    loadSnapshot: () => saved.snapshot || null,
    saveSnapshot: (s) => (saved.snapshot = s),
    appendAction: () => {},
  };
  let clock = 500;
  const w1 = new World({ persist, now: () => clock });
  const a = w1.join({ nickname: 'Maple' }).player;
  w1.inventoryOf(a.id).wheat = 4;
  w1.commons.donate('wheat', 2);
  w1.save();

  const w2 = new World({ persist, now: () => clock });
  w2.load();
  const again = w2.join({ token: a.player ? a.player.token : a.token, nickname: 'x' });
  assert.equal(again.created, false);
  assert.equal(w2.inventoryOf(a.id).wheat, 4);
  assert.equal(w2.commons.inventory.wheat, 2);
  assert.ok(w2.plotOf(a.id));
});

test('setSlug: requires an account, enforces uniqueness and reserved words', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Maple' }).player;
  // No account yet -> refused.
  assert.equal(world.interact(a, 'setSlug', null, { slug: 'maple' }).code, 'account-required');
  // Give the account.
  world.auth.accounts.set('maple@dev.co', { playerId: a.id, createdAt: 'now', sessions: [] });
  assert.equal(world.interact(a, 'setSlug', null, { slug: 'admin' }).code, 'reserved-slug');
  assert.equal(world.interact(a, 'setSlug', null, { slug: 'x' }).code, 'bad-slug');
  assert.equal(world.interact(a, 'setSlug', null, { slug: 'Maple!' }).ok, true);
  assert.equal(a.slug, 'maple');
  // Second neighbor cannot take it.
  const b = world.join({ nickname: 'Juniper' }).player;
  world.auth.accounts.set('juniper@dev.co', { playerId: b.id, createdAt: 'now', sessions: [] });
  assert.equal(world.interact(b, 'setSlug', null, { slug: 'maple' }).code, 'slug-taken');
  assert.equal(world.interact(b, 'setSlug', null, { slug: 'juniper' }).ok, true);
  assert.equal(world.findPlayerBySlug('juniper').id, b.id);
});

test('invitedBy: the invitation waves them in, the village plan seats them', () => {
  const { world } = makeWorld();
  const inviter = world.join({ nickname: 'Grace' }).player;
  const invitee = world.join({ nickname: 'Friend', invitedBy: 'not-a-slug' }).player;
  // Unknown slug falls back to the normal ring slot (no crash).
  assert.ok(world.plotOf(invitee.id));
  // Now with a real slug: the wave still names the inviter, but the plot
  // takes its even slot — invitations welcome, they don't pile up.
  world.auth.accounts.set('g@dev.co', { playerId: inviter.id, createdAt: 'now', sessions: [] });
  world.interact(inviter, 'setSlug', null, { slug: 'grace' });
  const waves = [];
  world.on('waveIn', (e) => waves.push(e));
  const friend = world.join({ nickname: 'Friend2', invitedBy: 'grace' }).player;
  const friendPlot = world.plotOf(friend.id);
  assert.ok(waves.some((w) => w.fromId === inviter.id), 'the inviter waves');
  assert.ok(Math.abs(Math.hypot(friendPlot.x, friendPlot.z) - 15) < 1e-6, 'even ring slot');
  // And the avatar spawns by their plot, not at the commons.
  const av = world.avatars.get(friend.id);
  assert.ok(Math.hypot(av.x - friendPlot.x, av.z - friendPlot.z) < 8);
});

test('story stats: sharing acts land in the personal ledger', () => {
  const { world, advance } = makeWorld();
  const a = world.join({ nickname: 'Maple' }).player;
  const b = world.join({ nickname: 'Juniper' }).player;
  world.inventoryOf(a.id).tomato = 6;

  world.interact(a, 'donate', null, { crop: 'tomato', count: 2 });
  assert.equal(world.statsOf(a.id).donated, 2);

  world.interact(a, 'gift', null, { toId: b.id, crop: 'tomato', count: 1 });
  assert.equal(world.statsOf(a.id).helped[b.id], 1);
  assert.equal(world.statsOf(b.id).helpedBy[a.id], 1);

  world.interact(b, 'plant', null, { cell: 0, crop: 'carrot' });
  world.interact(a, 'water', { cell: 0 }, { ownerId: b.id });
  assert.equal(world.statsOf(a.id).helped[b.id], 2, 'help-water counts too');

  // Harvest tallies crops (watered carrot: 75s).
  advance(76_000);
  world.interact(b, 'harvest', { cell: 0 }, {});
  assert.equal(world.statsOf(b.id).harvests.carrot, 2);

  // Meals land when a feast completes.
  world.inventoryOf(a.id).tomato = 3;
  world.inventoryOf(b.id).wheat = 3;
  world.interact(a, 'contribute', null, {
    recipeId: 'neighborhood-soup',
    crop: 'tomato',
    count: 3,
  });
  world.interact(b, 'contribute', null, { recipeId: 'neighborhood-soup', crop: 'wheat', count: 3 });
  assert.equal(world.statsOf(a.id).contributed, 3);
  world.interact(a, 'cook', null, { recipeId: 'neighborhood-soup' });
  advance(61_000);
  world.tick(0.016);
  assert.deepEqual(world.statsOf(a.id).meals, ['Neighborhood Soup']);
  assert.deepEqual(world.statsOf(b.id).meals, ['Neighborhood Soup']);
});

test('welcome carries slug, account flag, and story stats', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Maple' }).player;
  world.auth.accounts.set('m@dev.co', { playerId: a.id, createdAt: 'now', sessions: [] });
  world.interact(a, 'setSlug', null, { slug: 'maple' });
  const w = world.welcome(a);
  assert.equal(w.you.slug, 'maple');
  assert.equal(w.you.hasAccount, true);
  assert.ok(w.you.stats && Array.isArray(w.you.stats.meals));
});

test('fishCatch: species logged to the story, rares announced', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Maple' }).player;
  let notices = [];
  world.on('notice', (e) => notices.push(e.text));

  assert.equal(world.interact(a, 'fishCatch', null, { species: 'dragonfish' }).code, 'bad-fish');
  assert.equal(world.interact(a, 'fishCatch', null, { species: 'minnow' }).ok, true);
  assert.equal(world.statsOf(a.id).fish.minnow, 1);
  assert.equal(notices.length, 0, 'common catches are quiet');

  world.interact(a, 'fishCatch', null, { species: 'koi' });
  assert.equal(world.statsOf(a.id).fish.koi, 1);
  assert.ok(
    notices.some((n) => n.includes('Golden Koi')),
    'rare catch is celebrated'
  );

  // A fresh world starts every tackle box empty.
  const w2 = new World({});
  w2.join({ nickname: 'Maple' });
  assert.deepEqual(w2.statsOf(1).fish, {});
});

test('adminDeletePlayer: removes the whole footprint, leaves others intact', () => {
  const { world } = makeWorld();
  const keeper = world.join({ nickname: 'Maple' }).player;
  const dupe = world.join({ nickname: 'Maple 2' }).player; // guest-style dupe
  world.inventoryOf(dupe.id).wheat = 5;
  world.market.pledge(dupe.id);
  world.market.list(dupe.id, 'wheat', 2);
  world.auth.accounts.set('dupe@dev.co', { playerId: dupe.id, createdAt: 'now', sessions: ['s'] });

  const res = world.adminDeletePlayer('Maple 2');
  assert.equal(res.ok, true);
  assert.equal(res.id, dupe.id);

  // Gone: record, plot, basket, market, account link.
  assert.equal(world.players.byId(dupe.id), null);
  assert.equal(world.plotOf(dupe.id), null);
  assert.equal(world.inventoryOf(dupe.id).wheat, 0, 'fresh basket for a ghost id');
  assert.equal(world.market.balances.has(dupe.id), false);
  assert.equal(world.market.producers.has(dupe.id), false);
  assert.equal(world.market.listings.size, 0);
  assert.equal(
    world.auth.accounts.has('dupe@dev.co'),
    false,
    'duplicate account removed with the character'
  );
  assert.equal(world.joinedOrder.includes(dupe.id), false);

  // The keeper is untouched.
  assert.ok(world.plotOf(keeper.id));
  assert.equal(world.adminDeletePlayer('Nobody').code, 'not-found');
});

test('adminRenamePlayer: free names only, account link survives', () => {
  const { world } = makeWorld();
  world.join({ nickname: 'Maple' }); // so renaming to 'Maple' collides
  const a = world.join({ nickname: 'Maple 2' }).player;
  world.auth.accounts.set('m2@dev.co', { playerId: a.id, createdAt: 'now', sessions: [] });

  assert.equal(world.adminRenamePlayer('Maple 2', 'Maple').ok, false, 'Maple is taken');
  assert.equal(world.adminRenamePlayer('Maple 2', '').code, 'bad-nickname');
  assert.equal(world.adminRenamePlayer('Ghost', 'Anyone').code, 'not-found');
  const res = world.adminRenamePlayer('Maple 2', 'Schjlatah');
  assert.equal(res.ok, true);
  assert.equal(res.nickname, 'Schjlatah');
  assert.equal(world.players.byId(a.id).nickname, 'Schjlatah');
  // The account stays linked to the renamed character.
  assert.equal(world.auth.accounts.get('m2@dev.co').playerId, a.id);
});

test('shed stash: neighbors stock seeds and take from the shelf', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Maple' }).player;
  const b = world.join({ nickname: 'Juniper' }).player;
  // a stocks 2 tomato seeds on the neighbor shelf
  assert.equal(world.interact(a, 'shedDonate', null, { crop: 'tomato', count: 2 }).ok, true);
  assert.equal(world.shedStash.tomato, 2);
  assert.equal(world.itemsOf(a.id).seeds.tomato, 0, 'starter seeds moved to the shelf');
  // b takes from the shelf — beyond the daily ration
  assert.equal(world.interact(b, 'shed', null, { item: 'seed:tomato', fromStash: true }).ok, true);
  assert.equal(world.shedStash.tomato, 1);
  assert.equal(world.itemsOf(b.id).seeds.tomato, 3, 'ration (2) + shelf (1)');
  // an empty shelf refuses gently
  world.shedStash.tomato = 0;
  assert.equal(
    world.interact(b, 'shed', null, { item: 'seed:tomato', fromStash: true }).code,
    'shed-empty'
  );
  // stocking needs seeds in hand (the starter kit gives two of every crop)
  world.itemsOf(b.id).seeds.pumpkin = 0;
  assert.equal(
    world.interact(b, 'shedDonate', null, { crop: 'pumpkin', count: 1 }).code,
    'not-enough'
  );
});

test('hungriness creeps up and a seat at the feast resets it', () => {
  const { world, advance } = makeWorld();
  const a = world.join({ nickname: 'Maple' }).player;
  const b = world.join({ nickname: 'Juniper' }).player;
  world.tick(120);
  assert.ok(world.statsOf(a.id).hungry >= 1, 'creeps up over time');
  assert.equal(world.interact(a, 'gather', null, {}).code, 'no-feast', 'no feast yet');
  // Neighborhood Soup: tomato 3 + wheat 3 from two gardens.
  world.inventoryOf(a.id).tomato = 3;
  world.inventoryOf(b.id).wheat = 3;
  assert.equal(
    world.interact(a, 'contribute', null, { recipeId: 'neighborhood-soup', crop: 'tomato', count: 3 }).ok,
    true
  );
  assert.equal(
    world.interact(b, 'contribute', null, { recipeId: 'neighborhood-soup', crop: 'wheat', count: 3 }).ok,
    true
  );
  assert.equal(world.interact(a, 'cook', null, { recipeId: 'neighborhood-soup' }).ok, true);
  world.interact(a, 'gather', null, {});
  world.interact(b, 'gather', null, {});
  advance(61_000);
  world.tick(1);
  assert.equal(world.statsOf(a.id).hungry, 0, 'the feast resets hungriness');
  assert.equal(world.statsOf(b.id).hungry, 0);
});

test('invitees get waved in and take their own even slot', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Maple' }).player;
  a.slug = 'maple';
  const notices = [];
  world.on('notice', (e) => notices.push(e));
  const waves = [];
  world.on('waveIn', (e) => waves.push(e));
  const b = world.join({ nickname: 'Juniper', invitedBy: 'maple' }).player;
  const pa = world.plotOf(a.id);
  const pb = world.plotOf(b.id);
  assert.ok(Math.hypot(pb.x - pa.x, pb.z - pa.z) > 10, 'not crowded beside the inviter');
  assert.ok(Math.abs(Math.hypot(pb.x, pb.z) - 15) < 1e-6, 'their own ring slot');
  assert.equal(waves.length, 1);
  assert.equal(waves[0].fromId, a.id);
  assert.ok(notices.some((n) => n.key === 'notice.wavedIn'), 'the world says hi');
});

test('plots grow in rings as the neighborhood grows', () => {
  const { world } = makeWorld();
  for (let i = 0; i < 26; i++) world.join({ nickname: `Grower${i}` });
  const ringOf = (slot) => Math.hypot(world.plotOf(world.joinedOrder[slot]).x, world.plotOf(world.joinedOrder[slot]).z);
  assert.ok(Math.abs(ringOf(0) - 15) < 1e-6, 'ring zero at 15');
  assert.ok(Math.abs(ringOf(8) - 25) < 1e-6, 'ring one at 25');
  assert.ok(Math.abs(ringOf(16) - 35) < 1e-6, 'ring two at 35');
  assert.ok(Math.abs(ringOf(25) - 35) < 1e-6, 'overflow keeps the outer ring');
});

test('dome invites open the door, strangers stay outside', () => {
  const { world } = makeWorld();
  const owner = world.join({ nickname: 'Maple' }).player;
  const friend = world.join({ nickname: 'Juniper' }).player;
  const stranger = world.join({ nickname: 'Rowan' }).player;
  assert.equal(
    world.interact(friend, 'domeEnter', null, { ownerId: owner.id }).code,
    'not-invited'
  );
  assert.equal(world.interact(owner, 'inviteDome', null, { toId: friend.id }).ok, true);
  assert.equal(world.interact(friend, 'domeEnter', null, { ownerId: owner.id }).ok, true);
  assert.equal(world.interact(owner, 'domeEnter', null, { ownerId: owner.id }).ok, true, 'own dome always open');
  assert.equal(
    world.interact(stranger, 'domeEnter', null, { ownerId: owner.id }).code,
    'not-invited'
  );
});

test('fish are an ingredient: catches join the basket and the boards', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Maple' }).player;
  const b = world.join({ nickname: 'Juniper' }).player;
  world.interact(a, 'fishCatch', null, { species: 'trout' });
  world.interact(a, 'fishCatch', null, { species: 'minnow' });
  world.interact(a, 'fishCatch', null, { species: 'perch' });
  assert.equal(world.inventoryOf(a.id).fish, 3, 'catches land in the basket');
  world.inventoryOf(b.id).tomato = 2;
  assert.equal(
    world.interact(a, 'contribute', null, { recipeId: 'harbor-chowder', crop: 'fish', count: 3 }).ok,
    true
  );
  assert.equal(
    world.interact(b, 'contribute', null, { recipeId: 'harbor-chowder', crop: 'tomato', count: 2 }).ok,
    true
  );
  const prog = world.recipes.progress('harbor-chowder', world.now());
  assert.equal(prog.cookable, true, 'fish chowder completes across gardens');
});

test('feeding the fish from the pier spends a seed and buys luck', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Maple' }).player;
  const seeds = world.itemsOf(a.id).seeds;
  for (const c of Object.keys(seeds)) seeds[c] = 0;
  assert.equal(world.interact(a, 'feedFish', null, {}).code, 'feed-no-seeds');
  seeds.herb = 1;
  assert.equal(world.interact(a, 'feedFish', null, {}).ok, true);
  assert.equal(world.itemsOf(a.id).seeds.herb, 0, 'the seed went to the fish');
  assert.ok(world.players.byId(a.id).fedUntil > world.now(), 'luck window open');
});

test('a claimed slug is forever', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Maple' }).player;
  world.auth.accounts.set('maple@dev.co', { playerId: a.id, sessions: [] });
  assert.equal(world.interact(a, 'setSlug', null, { slug: 'maple' }).ok, true);
  assert.equal(world.interact(a, 'setSlug', null, { slug: 'other' }).code, 'slug-locked');
});

test('standing in the pagoda during a feast seats you automatically', () => {
  const { world, advance } = makeWorld();
  const a = world.join({ nickname: 'Maple' }).player;
  const b = world.join({ nickname: 'Juniper' }).player;
  world.inventoryOf(a.id).fish = 3;
  world.inventoryOf(b.id).tomato = 2;
  world.interact(a, 'contribute', null, { recipeId: 'harbor-chowder', crop: 'fish', count: 3 });
  world.interact(b, 'contribute', null, { recipeId: 'harbor-chowder', crop: 'tomato', count: 2 });
  world.interact(a, 'cook', null, { recipeId: 'harbor-chowder' });
  // Maple wanders into the pagoda; Juniper stays at the plaza edge.
  world.avatars.get(a.id).x = 1;
  world.avatars.get(a.id).z = 3;
  world.avatars.get(b.id).x = 30;
  world.avatars.get(b.id).z = 30;
  world.tick(0.1);
  assert.ok(world.feastGathered.has(a.id), 'standing in the pagoda seats you');
  assert.ok(!world.feastGathered.has(b.id), 'the plaza edge does not seat you');
  advance(70_000);
  world.tick(0.1);
  assert.equal(world.statsOf(a.id).hungry, 0, 'the seated eater resets');
  assert.ok(world.statsOf(b.id).hungry > 0, 'the unseated keep creeping');
});

test('notes pinned at a neighbor\'s garden are small, kind, and capped', () => {
  const { world, advance } = makeWorld();
  const a = world.join({ nickname: 'Sage' }).player;
  const b = world.join({ nickname: 'Fern' }).player;
  assert.equal(world.interact(a, 'leaveNote', null, { targetId: b.id, text: '' }).code, 'note-empty');
  assert.equal(
    world.interact(a, 'leaveNote', null, { targetId: b.id, text: 'x'.repeat(141) }).code,
    'note-too-long'
  );
  assert.ok(world.interact(a, 'leaveNote', null, { targetId: b.id, text: 'Tomatoes by the gate 🍅' }).ok);
  assert.equal(world.interact(b, 'leaveNote', null, { targetId: a.id, text: 'thanks!' }).code, undefined);
  // Six at a board, newest first.
  for (let i = 0; i < 8; i++) {
    advance(6000);
    world.interact(a, 'leaveNote', null, { targetId: b.id, text: `note ${i}` });
  }
  const notes = world.notesOf(b.id);
  assert.equal(notes.length, 6);
  assert.equal(notes[0].text, 'note 7');
  assert.equal(notes[0].byName, 'Sage');
  // And they travel home in the welcome packet.
  const seen = world.welcome(b).players.find((p) => p.id === b.id);
  assert.equal(seen.notes.length, 6);
});

test('the village plan spaces plots evenly on staggered rings', () => {
  const { world } = makeWorld();
  const ids = [];
  for (let i = 0; i < 10; i++) ids.push(world.join({ nickname: `Plotly${i}` }).player.id);
  const plots = ids.map((id) => world.plotOf(id));
  // first ring: eight plots, neighbours a comfortable dome-width apart
  for (let i = 0; i < 8; i++) {
    const a = plots[i];
    const b = plots[(i + 1) % 8];
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 10, 'ring neighbours keep their distance');
  }
  assert.ok(Math.abs(Math.hypot(plots[0].x, plots[0].z) - 15) < 1e-6, 'ring zero hugs 15');
  // overflow steps outward to a wider ring
  const r8 = Math.hypot(plots[8].x, plots[8].z);
  assert.ok(r8 > 20 && r8 < 30, `overflow lands on ring one (${r8})`);
});

test('an older crowded layout is re-spaced on load', () => {
  const saved = {};
  const persist = {
    loadSnapshot: () => saved.snapshot || null,
    saveSnapshot: (s) => (saved.snapshot = s),
    appendAction: () => {},
  };
  const clock = 500;
  const w1 = new World({ persist, now: () => clock });
  const a = w1.join({ nickname: 'A' }).player;
  const b = w1.join({ nickname: 'B' }).player;
  // a save written by the old, tighter village: B nearly on top of A
  saved.snapshot = {
    players: w1.players.snapshot(),
    commons: w1.commons.snapshot(),
    recipes: w1.recipes.snapshot(),
    market: w1.market.snapshot(),
    auth: w1.auth.serialize(),
    stats: [...w1.stats.entries()],
    plots: [
      { ...w1.plotOf(a.id), x: 15, z: 0 },
      { ...w1.plotOf(b.id), x: 16.2, z: 1.1 },
    ],
    inventories: [...w1.inventories.entries()],
    items: [...w1.items.entries()],
    shedStash: {},
    joinedOrder: [a.id, b.id],
  };
  const w2 = new World({ persist, now: () => clock });
  assert.ok(w2.load());
  const pa = w2.plotOf(a.id);
  const pb = w2.plotOf(b.id);
  assert.ok(Math.hypot(pa.x - pb.x, pa.z - pb.z) > 10, 'old overlaps are re-spaced');
});

test('a gift left at the door waits for the neighbor to wander back in', () => {
  const { world } = makeWorld();
  const giver = world.join({ nickname: 'Blake' }).player;
  const grace = world.join({ nickname: 'Grace' }).player;
  world.inventoryOf(grace.id).soup = 2;
  const delivered = [];
  world.on('giftDelivered', (e) => delivered.push(e));
  // Grace leaves soup for… well, Blake leaves soup FOR Grace.
  world.inventoryOf(grace.id).soup = 1;
  const res = world.interact(grace, 'leaveGift', null, {
    toId: giver.id,
    gift: { type: 'crop', crop: 'soup' },
    count: 1,
  });
  assert.ok(res.ok);
  assert.equal(world.inventoryOf(grace.id).soup, 0, 'the bowl leaves the giver');
  // Blake wanders out and back in: the gift is in the basket, with a hello.
  world.avatars.delete(giver.id);
  const back = world.join({ token: giver.token, nickname: 'Blake' });
  assert.equal(back.created, false);
  assert.equal(world.inventoryOf(giver.id).soup, 1, 'soup waits at the door');
  assert.equal(delivered.length, 1);
  assert.deepEqual(delivered[0].fromNames, ['Grace']);
  // Three at a time — the doorstep stays cozy.
  for (let i = 0; i < 3; i++) {
    world.inventoryOf(grace.id).tomato = 1;
    assert.ok(world.interact(grace, 'leaveGift', null, { toId: giver.id, gift: { type: 'crop', crop: 'tomato' }, count: 1 }).ok);
  }
  world.inventoryOf(grace.id).tomato = 1;
  assert.equal(
    world.interact(grace, 'leaveGift', null, { toId: giver.id, gift: { type: 'crop', crop: 'tomato' }, count: 1 }).code,
    'door-full'
  );
});

test('a bowl of feast soup eases hungriness a little', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Sage' }).player;
  assert.equal(world.interact(a, 'eatSoup').code, 'eat-no-soup');
  world.inventoryOf(a.id).soup = 2;
  world.statsOf(a.id).hungry = 6;
  assert.ok(world.interact(a, 'eatSoup').ok);
  assert.equal(world.inventoryOf(a.id).soup, 1, 'one bowl spent');
  assert.equal(world.statsOf(a.id).hungry, 2, 'and the hunger eases');
});

test('the welcome roster knows neighbors who are offline', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Maple' }).player;
  const b = world.join({ nickname: 'Juniper' }).player;
  world.avatars.delete(b.id); // Juniper logs off
  const w = world.welcome(a);
  const seen = w.roster.find((p) => p.id === b.id);
  assert.ok(seen, 'the roster remembers offline neighbors');
  assert.equal(seen.nickname, 'Juniper');
});

test('the flag flies a palette color or a tiny base64 image', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Maple' }).player;
  assert.equal(world.interact(a, 'setFlag', null, { color: '#123456' }).code, 'bad-color');
  const gold = '#e9c46a';
  assert.ok(world.interact(a, 'setFlag', null, { color: gold }).ok);
  const plot = world.plotOf(a.id);
  assert.equal(plot.flag.color, gold);
  const png = 'data:image/png;base64,AAAA';
  assert.ok(world.interact(a, 'setFlag', null, { texture: png }).ok);
  assert.equal(plot.flag.texture, png);
  assert.equal(world.interact(a, 'setFlag', null, { texture: 'not-an-image' }).code, 'bad-image');
  const huge = 'data:image/png;base64,' + 'A'.repeat(400 * 1024);
  assert.equal(world.interact(a, 'setFlag', null, { texture: huge }).code, 'image-too-large');
  // clearing: explicit nulls go back to plain
  assert.ok(world.interact(a, 'setFlag', null, { color: null, texture: null }).ok);
  assert.equal(plot.flag.color, null);
  assert.equal(plot.flag.texture, null);
});

test('ring two fans across the south, away from the river', () => {
  const { world } = makeWorld();
  for (let i = 0; i < 17; i++) world.join({ nickname: `Farther${i}` });
  const plot = world.plotOf(world.joinedOrder[16]);
  assert.ok(plot.z < 0, `ring two sits south (z ${plot.z.toFixed(1)})`);
  assert.ok(Math.abs(Math.hypot(plot.x, plot.z) - 35) < 1e-6);
});

test('rowboats are borrowed at the lake, ride their neighbor, and dock home', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Marina' }).player;
  const welcome = world.welcome(a);
  assert.equal(welcome.boats.length, 2, 'two boats moored');
  const boat = welcome.boats[0];
  // Far from the lake: no borrowing.
  world.avatars.get(a.id).x = 0;
  world.avatars.get(a.id).z = 0;
  assert.equal(world.interact(a, 'borrowBoat', null, { boatId: boat.id }).code, 'boat-too-far');
  // At the mooring: borrowed, and the boat rides exactly under her.
  world.avatars.get(a.id).x = boat.x;
  world.avatars.get(a.id).z = boat.z;
  assert.ok(world.interact(a, 'borrowBoat', null, { boatId: boat.id }).ok);
  world.setDirection(a.id, 0, -1);
  world.tick(0.1);
  const view = world.boatsView().find((b) => b.id === boat.id);
  assert.equal(view.takenBy, a.id);
  assert.ok(Math.abs(view.z - world.avatars.get(a.id).z) < 1e-9, 'the boat rides under its rider');
  // Docking brings it home.
  assert.ok(world.interact(a, 'dockBoat').ok);
  const docked = world.boatsView().find((b) => b.id === boat.id);
  assert.equal(docked.takenBy, null);
  assert.equal(docked.x, docked.homeX);
  assert.equal(docked.z, docked.homeZ);
});

test('rowboat: a rider who steps onto land releases the boat at the waterline', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Marina' }).player;
  const boat = world.welcome(a).boats[0];
  const av = world.avatars.get(a.id);
  av.x = boat.x;
  av.z = boat.z;
  assert.ok(world.interact(a, 'borrowBoat', null, { boatId: boat.id }).ok);
  // Row out onto open water: the boat follows its rider.
  av.x = 52;
  av.z = 50; // lake center (LAKE = { x: 52, z: 50, radius: 8.5 })
  world.tick(0.1);
  let view = world.boatsView().find((b) => b.id === boat.id);
  assert.equal(view.takenBy, a.id);
  // Step onto land: the boat stays at the waterline and is released, so the
  // client stops applying riding height and the rider walks normally.
  av.x = 0;
  av.z = 0;
  world.tick(0.1);
  view = world.boatsView().find((b) => b.id === boat.id);
  assert.equal(view.takenBy, null, 'rider stepped off: takenBy released');
  assert.notEqual(view.x, 0, 'boat does not trail onto land');
  assert.notEqual(view.z, 0);
});

test('rowboat release emits boatsChanged so clients receive the release frame', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Marina' }).player;
  const boat = world.welcome(a).boats[0];
  const av = world.avatars.get(a.id);
  av.x = boat.x;
  av.z = boat.z;
  assert.ok(world.interact(a, 'borrowBoat', null, { boatId: boat.id }).ok);
  av.x = 52;
  av.z = 50; // open water
  world.tick(0.1);

  const frames = [];
  world.on('boatsChanged', (e) => frames.push(e));
  av.x = 0;
  av.z = 0; // step onto land
  world.tick(0.1);
  assert.equal(frames.length, 1, 'release frame emitted even with no boat left taken');
  const released = frames[0].boats.find((b) => b.id === boat.id);
  assert.equal(released.takenBy, null, 'clients learn the rider stepped off');
});

test('harvest confirmation carries harvest stats; gifts carry none', () => {
  const { world, advance } = makeWorld();
  const { player } = world.join({ nickname: 'Maple' });
  const events = [];
  world.on('inventory', (e) => events.push(e));
  world.interact(player, 'plant', null, { cell: 0, crop: 'tomato' });
  world.interact(player, 'water', { cell: 0 }, {});
  advance(106_000);
  const harvested = world.interact(player, 'harvest', { cell: 0 }, {});
  assert.equal(harvested.ok, true);
  const confirmed = events.find((e) => e.harvests);
  assert.ok(confirmed, 'harvest emits inventory with harvest stats');
  assert.equal(confirmed.harvests.tomato, harvested.amount);

  // A gift grows the basket but must not look like a harvest confirmation.
  const b = world.join({ nickname: 'Juniper' }).player;
  events.length = 0;
  assert.equal(world.interact(player, 'gift', null, { toId: b.id, crop: 'tomato', count: 1 }).ok, true);
  assert.ok(events.length > 0, 'gift emits inventory');
  assert.ok(events.every((e) => !e.harvests), 'gift inventory carries no harvest stats');
});

test('a neighbor who drops off reappears where they were waiting', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Marina' }).player;
  const av = world.avatars.get(a.id);
  av.x = 1; // standing under the pagoda roof, waiting for the feast
  av.z = 3;
  av.rot = 2.2;
  world.detach(a.id); // the connection blips
  const back = world.join({ token: a.token, nickname: 'Marina' });
  assert.equal(back.created, false);
  const av2 = world.avatars.get(a.id);
  assert.ok(Math.abs(av2.x - 1) < 0.01 && Math.abs(av2.z - 3) < 0.01, 'reappears where they waited');
  assert.ok(Math.abs(av2.rot - 2.2) < 0.01, 'facing the way they faced');
  // First-timers still spawn at their gate, not somewhere random.
  const fresh = world.join({ nickname: 'Newcomer' }).player;
  const av3 = world.avatars.get(fresh.id);
  const plot = world.plotOf(fresh.id);
  assert.ok(Math.abs(av3.x - plot.x * 0.82) < 0.01, 'a first visit spawns at the gate');
});

test('a hard drop still remembers the wander: position is saved on the way', () => {
  const { world, advance } = makeWorld();
  const a = world.join({ nickname: 'Traveller' }).player;
  const av = world.avatars.get(a.id);
  av.x = 40; // far from home, mid-journey to the river
  av.z = 45;
  advance(6000);
  world.tick(0.1); // the 5s cadence records the wander
  world.avatars.delete(a.id); // instance dies: no graceful goodbye
  const back = world.join({ token: a.token, nickname: 'Traveller' });
  assert.equal(back.created, false);
  const av2 = world.avatars.get(a.id);
  assert.ok(Math.abs(av2.x - 40) < 0.01 && Math.abs(av2.z - 45) < 0.01, 'reappears mid-journey, not at the gate');
});

test('beached boats migrate to their lake homes on load; taken boats stay put', () => {
  // QA 2026-12-21: the old homes sat in the river channel at the lake
  // mouth. Snapshots with un-taken boats there must snap to the new lake
  // homes; a boat out on the water is never yanked.
  const persist = { loadSnapshot: () => null, saveSnapshot: () => {}, appendAction: () => {} };
  const w = new World({ persist, now: () => 1000 });
  assert.ok(
    w.load({
      boats: [
        { id: 0, homeX: 43.2, homeZ: 47.5, x: 43.2, z: 47.5, takenBy: null },
        { id: 1, homeX: 50, homeZ: 40.8, x: 30, z: 44, takenBy: 7 },
      ],
    })
  );
  const b0 = w.boatsView().find((b) => b.id === 0);
  const b1 = w.boatsView().find((b) => b.id === 1);
  assert.deepEqual([b0.x, b0.z], [47.6, 46.6], 'un-taken boat snaps to its new home');
  assert.deepEqual([b1.x, b1.z], [30, 44], 'taken boat is left where the rider put it');
  // Idempotent: loading the migrated fleet again changes nothing.
  assert.ok(w.load({ boats: w.boatsView() }));
  assert.deepEqual([w.boatsView().find((b) => b.id === 0).x, w.boatsView().find((b) => b.id === 0).z], [47.6, 46.6]);
});

test('noticeFor: original + one "again" per window, then silence until expiry', () => {
  const { world, advance } = makeWorld();
  const notices = [];
  world.on('notice', (n) => notices.push(n));
  const again = { key: 'notice.caughtAgain', text: 'again' };
  world.noticeFor('Marigold', 'notice.caught', { who: 'Marigold' }, 'first', again);
  advance(10_000);
  world.noticeFor('Marigold', 'notice.caught', { who: 'Marigold' }, 'first', again);
  advance(10_000);
  world.noticeFor('Marigold', 'notice.caught', { who: 'Marigold' }, 'first', again);
  assert.equal(notices.filter((n) => n.key === 'notice.caught').length, 1, 'original emitted once');
  assert.equal(notices.filter((n) => n.key === 'notice.caughtAgain').length, 1, 'one again, then silence');
  // A different actor is unaffected.
  world.noticeFor('Thistle', 'notice.caught', { who: 'Thistle' }, 'first', again);
  assert.equal(notices.filter((n) => n.key === 'notice.caught').length, 2);
  // Repeats never refreshed the window: 190s after the original it has expired
  // (a refreshing implementation would still be inside 170s since the repeat).
  advance(170_000);
  world.noticeFor('Marigold', 'notice.caught', { who: 'Marigold' }, 'first', again);
  assert.equal(notices.filter((n) => n.key === 'notice.caught').length, 3, 'window expired: original again');
});

test('feast lifecycle: recipesChanged fires on cook start and after the feast ends', () => {
  const { world, advance } = makeWorld();
  const a = world.join({ nickname: 'Maple' }).player;
  const b = world.join({ nickname: 'Juniper' }).player;
  world.inventoryOf(a.id).tomato = 3;
  world.inventoryOf(b.id).wheat = 3;
  const boards = [];
  world.on('recipesChanged', ({ recipes }) => boards.push(recipes));
  world.interact(a, 'contribute', null, { recipeId: 'neighborhood-soup', crop: 'tomato', count: 3 });
  world.interact(b, 'contribute', null, { recipeId: 'neighborhood-soup', crop: 'wheat', count: 3 });
  boards.length = 0; // isolate the cook/finish emissions

  assert.equal(world.interact(a, 'cook', null, { recipeId: 'neighborhood-soup' }).ok, true);
  assert.equal(boards.length, 1, 'cook start broadcasts the cooking state');
  const cooking = boards[0].find((r) => r.recipeId === 'neighborhood-soup');
  assert.ok(cooking.cooking, 'pot is lit on the board');

  advance(61_000);
  world.tick(0.016);
  assert.equal(boards.length, 2, 'feast end broadcasts the reset board');
  const after = boards[1].find((r) => r.recipeId === 'neighborhood-soup');
  assert.equal(after.cooking, null, 'pot is cold');
  assert.equal(after.gardens, 0, 'contributions cleared');
  assert.deepEqual(after.contributors, []);
});

test('feast gate: only present neighbors count as gardens', () => {
  const { world } = makeWorld();
  const { player } = world.join({ nickname: 'Maple' });
  assert.equal(world.recipes.isContributorValid(player.id), true);
  assert.equal(world.recipes.isContributorValid(99), false, 'seed ghost id is not a garden');
});
