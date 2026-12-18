import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../server/world.js';
import { BotRoster, askFor } from '../server/bots.js';
import { fishingSpots } from '../shared/terrain.js';

function makeWorld() {
  let clock = 1_000_000;
  const world = new World({ now: () => clock });
  return { world, advance: (ms) => (clock += ms) };
}

test('new neighbors arrive with a few harvests to share', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Maple' });
  const inv = world.inventoryOf(a.player.id);
  assert.equal(inv.tomato, 2, 'a couple of tomatoes to start');
  assert.equal(inv.wheat, 2);
  assert.equal(inv.carrot, 1, 'and a little of a third — enough to help');
});

test('askFor finds the first recipe gap the human holds', () => {
  const { world } = makeWorld();
  const a = world.join({ nickname: 'Maple' });
  world.inventoryOf(a.player.id).tomato = 2;
  const boards = [
    {
      recipe: { id: 'soup', name: 'Soup' },
      prog: { ingredients: [{ crop: 'wheat', have: 3, need: 3 }, { crop: 'tomato', have: 1, need: 4 }] },
    },
  ];
  const ask = askFor(world, { id: a.player.id, nickname: 'Maple' }, boards);
  assert.deepEqual(ask, { recipeId: 'soup', recipe: 'Soup', crop: 'tomato', n: 3 });
  // Nothing held that a board needs → no ask.
  const none = askFor(world, { id: a.player.id, nickname: 'Maple' }, [
    { recipe: { id: 'pie', name: 'Pie' }, prog: { ingredients: [{ crop: 'pumpkin', have: 0, need: 2 }] } },
  ]);
  assert.equal(none, null);
});

test('roster greets new humans when there is nothing to ask for', () => {
  const { world } = makeWorld();
  const roster = new BotRoster(world, 1);
  const human = { id: 99, nickname: 'Verity' }; // inventoryOf creates an empty basket
  roster.noteHumanJoined(human);
  const base = Date.now();
  // Not due yet: silence.
  let events = roster.update(base + 5000, 0.1, [human]);
  assert.equal(events.filter((e) => e.type === 'botChat').length, 0);
  // Due: a hello (this human holds nothing a board needs).
  events = roster.update(base + 40000, 0.1, [human]);
  const hi = events.find((e) => e.type === 'botChat');
  assert.ok(hi, 'a neighbor says hello');
  assert.equal(hi.key, 'bot.hi');
  assert.equal(hi.params.name, 'Verity');
});

test('neighbors answer chat, and name crops back', () => {
  const { world } = makeWorld();
  const roster = new BotRoster(world, 1);
  roster.noteChat({ id: 99, nickname: 'Verity' }, 'loving the tomatoes this season');
  const base = Date.now();
  const events = roster.update(base + 40000, 0.1, []);
  const reply = events.find((e) => e.type === 'botChat');
  assert.ok(reply, 'a neighbor answers');
  assert.equal(reply.key, 'bot.cropYes');
  assert.equal(reply.params.crop, 'tomato');
});
test('a whisper to a bot gets a private answer', () => {
  const { world } = makeWorld();
  const roster = new BotRoster(world, 2);
  const human = world.join({ nickname: 'Verity' }).player;
  const bot = world.players.byId(world.joinedOrder.find((id) => id !== human.id));
  roster.noteDm(human, bot, 'psst, hello');
  const base = Date.now();
  const events = roster.update(base + 5000, 0.1, [human]);
  const dm = events.find((e) => e.type === 'botDm');
  assert.ok(dm, 'a bot answers privately');
  assert.equal(dm.toId, human.id);
  assert.ok(dm.text.length > 0);
});

test('returning neighbors get a hello back, not a welcome', () => {
  const { world } = makeWorld();
  const roster = new BotRoster(world, 1);
  const human = { id: 99, nickname: 'Verity' };
  roster.noteHumanJoined(human, false);
  const events = roster.update(Date.now() + 40000, 0.1, [human]);
  const hi = events.find((e) => e.type === 'botChat');
  assert.ok(hi);
  assert.equal(hi.key, 'bot.helloBack');
});

test('a neighbor asked where a dome is gets real directions', () => {
  const { world } = makeWorld();
  const asker = world.join({ nickname: 'Michael' }).player;
  const host = world.join({ nickname: 'Blake' }).player;
  const roster = new BotRoster(world, 1);
  roster.noteChat(asker, "hey where is Blake's dome?");
  const events = roster.update(Date.now() + 6000, 0.1, [asker]);
  const answer = events.find((e) => e.key && e.key.startsWith('bot.where'));
  assert.ok(answer, 'an answer that is actually about directions');
  assert.ok(answer.text.includes('Blake'));
  const plot = world.plotOf(host.id);
  const r = Math.hypot(plot.x, plot.z);
  const expected = r < 20 ? 'bot.whereIsInner' : r < 30 ? 'bot.whereIsMiddle' : 'bot.whereIsOuter';
  assert.equal(answer.key, expected);
});

test('a bot walks around a neighbor\'s garden instead of getting stuck', () => {
  const { world } = makeWorld();
  const roster = new BotRoster(world, 1);
  const bot = roster.bots[0];
  const visitor = world.join({ nickname: 'Visitor' }).player;
  // A garden squarely between the bot and its goal.
  const plot = world.plots.get(visitor.id);
  plot.x = 10;
  plot.z = -15;
  bot.pos = { x: 0, z: -15 };
  bot._obs = null; // no cached circles
  bot.goTo(20, -15, null);
  const av = world.avatars.get(bot.player.id);
  let minToPlot = Infinity;
  let t = Date.now();
  let arrived = false;
  for (let i = 0; i < 120 && !arrived; i++) {
    t += 100;
    roster.update(t, 0.1, [visitor]);
    minToPlot = Math.min(minToPlot, Math.hypot(av.x - plot.x, av.z - plot.z));
    arrived = Math.hypot(av.x - 20, av.z + 15) < 0.7;
  }
  assert.ok(arrived, 'the bot reaches its goal — it never waits forever');
  assert.ok(minToPlot > 1.5, `and gives the garden a wide berth (min ${minToPlot.toFixed(1)})`);
});

test('a bot strolls through the open commons to the kitchen', () => {
  const { world } = makeWorld();
  const roster = new BotRoster(world, 1);
  const bot = roster.bots[0];
  // The pagoda sits between the plaza and the kitchen — and it's an open
  // pavilion, so the straight line through the commons must work.
  bot.pos = { x: 0, z: 7 };
  bot._obs = null;
  bot.goTo(0, -4.5, null);
  const av = world.avatars.get(bot.player.id);
  let t = Date.now();
  let arrived = false;
  for (let i = 0; i < 120 && !arrived; i++) {
    t += 100;
    roster.update(t, 0.1, []);
    arrived = Math.hypot(av.x - 0, av.z + 4.5) < 3.5; // the edge counts as arrival
  }
  assert.ok(arrived, `the bot reaches the kitchen's door (at ${av.x.toFixed(1)}, ${av.z.toFixed(1)})`);
});

test('a goal at the exact heart of a building is approached from its edge', () => {
  const { world } = makeWorld();
  const roster = new BotRoster(world, 1);
  const bot = roster.bots[0];
  bot.pos = { x: -5.5, z: 8 }; // standing north of the market stall
  bot._obs = null;
  bot.goTo(-5.5, 3.5, null); // the stall's exact center
  assert.ok(bot.goal.z > 3.5 + 2, `the goal moved to the near edge (${bot.goal.z.toFixed(1)})`);
});

test('a feast on the stove sends neighbors to the table', () => {
  const { world } = makeWorld();
  const roster = new BotRoster(world, 1);
  const bot = roster.bots[0];
  // Two gardens contribute a chowder, then the pot goes on.
  const a = world.join({ nickname: 'Cook1' }).player;
  const b = world.join({ nickname: 'Cook2' }).player;
  world.inventoryOf(a.id).fish = 3;
  world.inventoryOf(b.id).tomato = 2;
  world.interact(a, 'contribute', null, { recipeId: 'harbor-chowder', crop: 'fish', count: 3 });
  world.interact(b, 'contribute', null, { recipeId: 'harbor-chowder', crop: 'tomato', count: 2 });
  world.interact(a, 'cook', null, { recipeId: 'harbor-chowder' });
  const prog = world.recipes.progress('harbor-chowder', Date.now());
  assert.ok(prog.cooking, 'the pot is on');
  // The bot thinks toward the table, not the fields.
  bot.pos = { x: 20, z: 20 };
  bot.goal = null;
  let t = Date.now();
  let headedToTable = false;
  for (let i = 0; i < 60 && !headedToTable; i++) {
    t += 500; // think() fires on a 4–12s cadence; give it room
    roster.update(t, 0.1, []);
    if (bot.goal && Math.hypot(bot.goal.x, bot.goal.z - 2.5) < 4) headedToTable = true;
  }
  assert.ok(headedToTable, 'a neighbor walks to the feast table');
});

test('a bot seated for a feast stays seated until the pot sings', () => {
  const { world, advance } = makeWorld();
  const roster = new BotRoster(world, 1);
  const bot = roster.bots[0];
  const a = world.join({ nickname: 'Cook1' }).player;
  const b = world.join({ nickname: 'Cook2' }).player;
  world.inventoryOf(a.id).fish = 3;
  world.inventoryOf(b.id).tomato = 2;
  world.interact(a, 'contribute', null, { recipeId: 'harbor-chowder', crop: 'fish', count: 3 });
  world.interact(b, 'contribute', null, { recipeId: 'harbor-chowder', crop: 'tomato', count: 2 });
  world.interact(a, 'cook', null, { recipeId: 'harbor-chowder' });
  // Seated already: think() declines to send it anywhere — no shuffle.
  bot.gatheredFor = 'harbor-chowder';
  bot.goal = null;
  let t = Date.now();
  for (let i = 0; i < 40; i++) {
    t += 500;
    roster.update(t, 0.1, []);
  }
  assert.equal(bot.goal, null, 'a seated neighbor does not wander off mid-feast');
  // The feast ends (the pot comes off the stove): the seat is released.
  advance(80_000);
  world.tick(0.1);
  bot.goal = null;
  t += 20_000;
  roster.update(t, 0.1, []);
  assert.equal(bot.gatheredFor, null, 'gatheredFor clears once the pot is off the stove');
});

test('a bot reaches the fishing bank without circling the shallows', () => {
  const { world } = makeWorld();
  const roster = new BotRoster(world, 1);
  const bot = roster.bots[0];
  const spot = fishingSpots()[0];
  bot.pos = { x: spot.x, z: spot.z - 20 }; // south of the bank, in the meadow
  bot._obs = null;
  bot.goTo(spot.x, spot.z - 6.5, null); // the fishing-bank goal
  const av = world.avatars.get(bot.player.id);
  let t = Date.now();
  let arrived = false;
  for (let i = 0; i < 150 && !arrived; i++) {
    t += 100;
    roster.update(t, 0.1, []);
    arrived = Math.hypot(av.x - spot.x, av.z - (spot.z - 6.5)) < 0.7;
  }
  assert.ok(arrived, `the bot stands at the bank (at ${av.x.toFixed(1)}, ${av.z.toFixed(1)})`);
});

test('a bot wedged between a garden and its dome arcs free', () => {
  const { world } = makeWorld();
  const roster = new BotRoster(world, 1);
  const bot = roster.bots[0];
  // A neighbor's plot sits at (10.6,-10.6) with its dome just beyond —
  // the two obstacle circles overlap, so the lens between them is a
  // wedge. Stand the bot inside it and send it somewhere past.
  const visitor = world.join({ nickname: 'Neighbor' }).player;
  const plot = world.plots.get(visitor.id);
  plot.x = 10.6;
  plot.z = -10.6;
  bot.pos = { x: 12.6, z: -12.6 }; // inside both circles
  bot._obs = null;
  bot.goTo(20, -6, null);
  const av = world.avatars.get(bot.player.id);
  let t = Date.now();
  let arrived = false;
  for (let i = 0; i < 150 && !arrived; i++) {
    t += 100;
    roster.update(t, 0.1, []);
    arrived = Math.hypot(av.x - 20, av.z + 6) < 1.2;
  }
  assert.ok(arrived, `the bot arcs out of the wedge (at ${av.x.toFixed(1)}, ${av.z.toFixed(1)})`);
});
