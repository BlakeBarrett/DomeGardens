import { CROP_IDS } from '../shared/crops.js';
import { RECIPES } from '../shared/recipes.js';
import { fishingSpots, distanceToWater, treeSpots } from '../shared/terrain.js';
import { rollFish } from '../shared/fishing.js';

// Bot neighbors: simple scripted routines so the world feels alive even solo.
// Bots water, harvest, donate to the commons, visit, emote, and occasionally
// contribute to a recipe — but they never lead: contributions are small and
// probabilistic, and a bot never blocks a player's progress.

// Deliberately unusual names: players pick cozy names like Maple and Wren,
// and duplicate names make the neighborhood confusing to read.
const BOT_SEEDS = [
  { nickname: 'Marigold', angle: 0.6 },
  { nickname: 'Thistle', angle: 2.2 },
  { nickname: 'Rowan', angle: 3.9 },
  { nickname: 'Petrel', angle: 5.4 },
];

const RING_RADIUS = 15;
const MOVE_SPEED = 3.2; // bots stroll

// Neighbors sound like neighbors, not tape decks: asks rotate through three
// phrasings, and one ask per crop per neighborhood per hour.
const ASK_VARIANTS = ['bot.askCrop', 'bot.askCrop2', 'bot.askCrop3'];
const ASK_WINDOW_MS = 3600_000;
const ASK_TEXTS = {
  'bot.askCrop': (p) =>
    `Hi ${p.name}! I'm gathering ${p.n} ${p.crop} for the ${p.recipe} — your basket has some, right? 💛`,
  'bot.askCrop2': (p) =>
    `Hello ${p.name}! The ${p.recipe} board is short ${p.n} ${p.crop} — if your basket has some, I'd love it. 💛`,
  'bot.askCrop3': (p) =>
    `Oh hi ${p.name}! I'm collecting ${p.n} ${p.crop} for ${p.recipe} — no worries at all if yours is empty. 💛`,
};

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

export class Bot {
  constructor(world, seed) {
    this.world = world;
    this.seed = seed;
    const x = Math.cos(seed.angle) * RING_RADIUS;
    const z = Math.sin(seed.angle) * RING_RADIUS;
    // Bots join as first-class players (they own plots) but are flagged.
    // Deterministic tokens keep their identity stable across server restarts
    // (otherwise every boot would mint four new bot neighbors + plots).
    const { player } = world.join({
      nickname: seed.nickname,
      token: `bot-stable-${seed.nickname.toLowerCase()}`,
    });
    player.isAgent = false;
    player.isBot = true;
    this.player = player;
    // Bots keep a generous shed stash so their gardens stay busy.
    const items = world.itemsOf(player.id);
    for (const c of CROP_IDS) {
      items.seeds[c] += 8;
      items.rationTaken[c] = 0;
    }
    items.tools.can = Math.max(items.tools.can, 1);
    items.tools.shovel = Math.max(items.tools.shovel, 1);
    this.pos = { x: x * 0.8, z: z * 0.8 };
    this.goal = null;
    this.nextThinkAt = Date.now() + 2000 + Math.random() * 4000;
    this.emoteCooldown = 0;
    // Chatty-neighbor layer: asks for help, replies to chat.
    this.nextAskAt = Date.now() + 20000 + Math.random() * 40000;
    this.nextFishAt = Date.now() + 30000 + Math.random() * 60000;
    this.askHold = null; // { until } — one ask at a time, never naggy
    this.nextReplyAt = 0;
    this.replies = []; // { at, event }
    this.recentChatter = []; // { key, sig, at } — neighbors are not tape decks
  }

  /** True when this bot has NOT said key+params inside the window; records
   *  the line when true. A repeated canned line reads as a glitch. */
  canSay(key, params = {}, windowMs = 120_000) {
    const now = Date.now();
    this.recentChatter = this.recentChatter.filter((r) => now - r.at <= windowMs);
    const sig = `${key}|${JSON.stringify(params)}`;
    if (this.recentChatter.some((r) => r.sig === sig)) return false;
    this.recentChatter.push({ key, sig, at: now });
    return true;
  }

  /** Has this bot used `key` in the last ten minutes? (variant rotation) */
  saidRecently(key) {
    const now = Date.now();
    return this.recentChatter.some((r) => r.key === key && now - r.at < 600_000);
  }

  /** Recipe boards in progress that a neighbor could still feed. */
  activeBoards(now) {
    const active = [];
    for (const recipe of RECIPES) {
      const prog = this.world.recipes.progress(recipe.id, now);
      if (!prog || prog.cooking || prog.cookable || prog.gardens < 1) continue;
      active.push({ recipe, prog });
    }
    return active;
  }

  /** Advance the routine. `now` in ms. Returns world events to broadcast. */
  update(now, dt, humans = []) {
    const events = [];
    const w = this.world;

    // Scheduled replies to neighbors' chat land here, a beat later.
    for (let i = this.replies.length - 1; i >= 0; i--) {
      if (now >= this.replies[i].at) {
        events.push(this.replies[i].event);
        this.replies.splice(i, 1);
      }
    }

    // Asking for help: a neighbor notices what someone in the world could
    // share, and asks kindly. One ask per bot at a time, then a long rest.
    if (this.askHold && now > this.askHold.until) this.askHold = null;
    if (humans.length && now >= this.nextAskAt && !this.askHold) {
      const boards = this.activeBoards(now);
      const shuffled = [...humans].sort(() => Math.random() - 0.5);
      for (const human of shuffled) {
        const ask = askFor(w, human, boards);
        if (!ask) continue;
        // One ask per crop per neighborhood per hour — three bots asking
        // the same question in a row reads as a tape deck, not a world.
        w.botAskLedger ??= new Map();
        for (const [k, at] of w.botAskLedger)
          if (now - at > ASK_WINDOW_MS) w.botAskLedger.delete(k);
        const sig = `${ask.crop}:${ask.recipeId}`;
        if (w.botAskLedger.has(sig)) continue;
        // Rotate the phrasing: never the same line twice in a row.
        const fresh = ASK_VARIANTS.filter((v) => !this.saidRecently(v));
        if (!fresh.length) continue;
        const key = pick(fresh);
        const params = {
          name: human.nickname,
          n: ask.n,
          crop: ask.crop,
          recipeId: ask.recipeId,
          recipe: ask.recipe,
        };
        this.recentChatter.push({ key, sig: `${key}|ask`, at: now });
        w.botAskLedger.set(sig, now);
        this.askHold = { until: now + 180000 };
        events.push({
          type: 'botChat',
          nickname: this.player.nickname,
          key,
          params,
          text: ASK_TEXTS[key](params),
        });
        break;
      }
      this.nextAskAt = now + 100000 + Math.random() * 100000;
    }

    // Move toward goal.
    if (this.goal) {
      const dx = this.goal.x - this.pos.x;
      const dz = this.goal.z - this.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.6) {
        this.goal = null;
        if (this.onArrive) {
          this.onArrive(now, events);
          this.onArrive = null;
        }
      } else {
        const step = Math.min(dist, MOVE_SPEED * dt);
        // Walk politely: try the straight line first, then fan out, and
        // always keep strolling — toward the roomiest heading if every
        // direction is somebody's garden. Passing through is allowed;
        // crossing uninvited is rude, and standing still is worse.
        const base = Math.atan2(dz, dx);
        const look = 2.6;
        const obs = this.obstacles(Date.now());
        const clearanceAt = (a) => {
          const px = this.pos.x + Math.cos(a) * look;
          const pz = this.pos.z + Math.sin(a) * look;
          if (distanceToWater(px, pz) < 3.2) return -1;
          let worst = Infinity;
          for (const c of obs) {
            const d = Math.hypot(px - c.x, pz - c.z) - c.r;
            if (d < worst) worst = d;
          }
          return worst;
        };
        // Forward-ish headings first (straight wins when it's clear),
        // a polite backtrack only when truly hemmed in — but the stroll
        // never stops.
        let bestA = base;
        let bestC = -Infinity;
        let straight = false;
        for (const off of [0, 0.4, -0.4, 0.85, -0.85, 1.3, -1.3]) {
          const a = base + off;
          const c = clearanceAt(a);
          if (c > 0.2) {
            bestA = a;
            straight = off === 0;
            bestC = c;
            break; // first decent heading wins; straight is tried first
          }
          if (c > bestC) {
            bestC = c;
            bestA = a;
          }
        }
        if (bestC <= 0.2) {
          for (const off of [1.9, -1.9, 2.4, -2.4, Math.PI]) {
            const a = base + off;
            const c = clearanceAt(a);
            if (c > bestC) {
              bestC = c;
              bestA = a;
            }
          }
        }
        // Commitment: a detour heading is held for ~1.2s. Without this,
        // a wedge (a garden's plot and its dome are close enough that
        // their obstacle circles overlap) makes the bot flip between two
        // equally bad headings every tick — jittering in place instead
        // of arcing free.
        const nowMs = Date.now();
        if (!straight && this.steerHold && nowMs < this.steerHold.until) {
          bestA = this.steerHold.angle; // hold the arc; no jitter
        } else if (!straight) {
          this.steerHold = { until: nowMs + 1200, angle: bestA };
        } else {
          this.steerHold = null;
        }
        this.pos.x += Math.cos(bestA) * step;
        this.pos.z += Math.sin(bestA) * step;
      }
    }

    if (now >= this.nextThinkAt && !this.goal) {
      this.think(now, events);
    }

    // Optional trace: BOT_TRACE=1 logs each bot's errand every couple of
    // seconds — for debugging navigation in the field.
    if (process.env.BOT_TRACE && this.goal) {
      const t = Date.now();
      if (!this._lastTrace || t - this._lastTrace > 2000) {
        this._lastTrace = t;
        console.error(
          JSON.stringify({
            bot: this.player.nickname,
            pos: [+this.pos.x.toFixed(1), +this.pos.z.toFixed(1)],
            goal: [+this.goal.x.toFixed(1), +this.goal.z.toFixed(1)],
            dist: +Math.hypot(this.goal.x - this.pos.x, this.goal.z - this.pos.z).toFixed(1),
          })
        );
      }
    }

    // Push position into the world avatar.
    const av = w.avatars.get(this.player.id);
    if (av) {
      av.x = this.pos.x;
      av.z = this.pos.z;
      if (this.goal) av.rot = Math.atan2(this.goal.x - this.pos.x, this.goal.z - this.pos.z);
    }
    return events;
  }

  goTo(x, z, onArrive) {
    this.steerHold = null; // a new errand gets fresh eyes
    // Never set foot inside an obstacle: aim for its edge instead.
    let gx = x;
    let gz = z;
    const now = Date.now();
    for (const c of this.obstacles(now)) {
      const d = Math.hypot(gx - c.x, gz - c.z);
      if (d < 0.3) {
        // The goal IS the obstacle's heart: aim for its edge, on the
        // side the bot is already standing.
        const ux = this.pos.x - c.x;
        const uz = this.pos.z - c.z;
        const ul = Math.hypot(ux, uz) || 1;
        gx = c.x + (ux / ul) * (c.r + 0.9);
        gz = c.z + (uz / ul) * (c.r + 0.9);
      } else if (d < c.r + 0.6) {
        const k = (c.r + 0.9) / (d || 1);
        gx = c.x + (gx - c.x) * k;
        gz = c.z + (gz - c.z) * k;
      }
    }
    this.goal = { x: gx, z: gz };
    this.onArrive = onArrive;
  }

  /** Circles a neighbor walks around: other gardens and domes, the tree
   *  ring, and the commons buildings. My own garden is always home. */
  obstacles(now) {
    if (this._obs && now - this._obsAt < 2000) return this._obs;
    const list = [];
    for (const plot of this.world.plots.values()) {
      if (plot.ownerId === this.player.id) continue;
      list.push({ x: plot.x, z: plot.z, r: 4.0 });
      list.push({ x: plot.x * 1.38, z: plot.z * 1.38, r: 3.6 });
    }
    for (const tr of treeSpots()) list.push({ x: tr.x, z: tr.z, r: 1.4 });
    // The commons: kitchen, market stall, shed. The pagoda is deliberately
    // NOT an obstacle — it's an open pavilion, and strolling under its
    // roof to the feast table is invited behavior, not trespass.
    list.push({ x: 0, z: -4.5, r: 1.8 });
    list.push({ x: -5.5, z: 3.5, r: 1.8 });
    list.push({ x: 5.5, z: 3.8, r: 1.8 });
    this._obs = list;
    this._obsAt = now;
    return list;
  }

  think(now, events) {
    const w = this.world;
    this.nextThinkAt = now + 4000 + Math.random() * 8000;
    const roll = Math.random();

    // A feast is cooking: neighbors head for the table and take a seat —
    // the meal waits for nobody. (Humans auto-seat by standing under the
    // roof; bots make the walk the polite way.) Once seated for THIS
    // feast, a bot stays put: re-picking a seat every think would be an
    // endless shuffle around the table, which reads as being stuck.
    const cooking = w.recipes.allProgress(now).find((p) => p.cooking);
    if (!cooking) this.gatheredFor = null;
    if (cooking && this.gatheredFor === cooking.recipeId) {
      return; // seated: wait by the table until the pot sings
    }
    if (cooking && roll < 0.85) {
      const a = Math.random() * Math.PI * 2;
      const r = 1.2 + Math.random() * 1.6;
      const recipeId = cooking.recipeId;
      this.goTo(Math.cos(a) * r, 2.5 + Math.sin(a) * r, () => {
        if (w.interact(this.player, 'gather').ok) this.gatheredFor = recipeId;
      });
      return;
    }

    // Recipe boards in progress (started, not cooking, not yet cookable).
    // Computed up front: garden-tending and sharing both defer to them.
    const active = this.activeBoards(now);
    const boardNeeds = (crop) =>
      active.find((a) => {
        const ing = a.prog.ingredients.find((i) => i.crop === crop);
        return ing && ing.have < ing.need;
      });

    // 0) Market: bot neighbors keep the stalls alive. They take the pledge
    //    once, then list a couple of surplus crops whenever their basket is
    //    fuller than they can share on their own. Checked early so garden
    //    tending doesn't starve the market.
    const market = w.market;
    if (!market.producer(this.player.id).pledged) {
      market.pledge(this.player.id);
      return;
    }
    if (roll < 0.5) {
      const inv = w.inventoryOf(this.player.id);
      const myListings = [...market.listings.values()].filter(
        (l) => l.producerId === this.player.id
      );
      if (myListings.length < 2) {
        const surplus = CROP_IDS.find((c) => inv[c] > 3);
        if (surplus) {
          market.list(this.player.id, surplus, Math.min(2, inv[surplus] - 2));
          return;
        }
      }
    }

    // 0b) Go fishing: the pier calls. Bots catch, the world hears about
    //     rare finds, and their baskets gain fish for the recipe boards.
    if (roll < 0.16 && now >= this.nextFishAt) {
      const spots = fishingSpots();
      const spot = spots[Math.floor(Math.random() * spots.length)];
      this.nextFishAt = now + 90000 + Math.random() * 90000;
      // Fish from the south bank — the water itself is off-limits. The
      // bank stands 6.5 off the centerline so the 2.6-unit water
      // look-ahead never reads "shallows ahead" on the final approach;
      // closer, and bots would arc and backtrack at the shoreline.
      this.goTo(spot.x, spot.z - 6.5, () => {
        const species = rollFish().id;
        this.world.interact(this.player, 'fishCatch', null, { species });
      });
      return;
    }

    // 1) Tend the garden if anything needs it.
    const plot = w.plotOf(this.player.id);
    if (plot) {
      const inv = w.inventoryOf(this.player.id);
      const ready = w.readyCells(this.player.id, now);
      if (ready.length > 0) {
        const i = pick(ready);
        const cell = plot.cells[i];
        w.interact(this.player, 'harvest', { cell: i }, {});
        events.push({ type: 'botAction', nickname: this.player.nickname, action: 'harvest' });
        // Surplus goes to an in-progress board first; gifting comes second.
        const board = boardNeeds(cell.crop);
        if (board && inv[cell.crop] > 0) {
          const ing = board.prog.ingredients.find((x) => x.crop === cell.crop);
          const count = Math.min(ing.need - ing.have, inv[cell.crop], 2);
          if (
            w.interact(this.player, 'contribute', null, {
              recipeId: board.recipe.id,
              crop: cell.crop,
              count,
            }).ok
          ) {
            events.push({
              type: 'botAction',
              nickname: this.player.nickname,
              action: 'contribute',
              recipeId: board.recipe.id,
            });
            return;
          }
        }
        if (Math.random() < 0.4 && inv[cell.crop] > 3) {
          const others = [...w.plots.keys()].filter((id) => id !== this.player.id);
          if (others.length) {
            w.interact(this.player, 'gift', null, {
              toId: pick(others),
              crop: cell.crop,
              count: 2,
            });
          }
        }
        return;
      }
      const dry = plot.cells.findIndex((c) => c.crop && !c.watered);
      if (dry >= 0 && roll < 0.7) {
        w.interact(this.player, 'water', { cell: dry }, {});
        events.push({ type: 'botAction', nickname: this.player.nickname, action: 'water' });
        return;
      }
      const empty = plot.cells.findIndex((c) => !c.crop);
      if (empty >= 0 && roll < 0.5) {
        w.interact(this.player, 'plant', { cell: empty }, { crop: pick(CROP_IDS) });
        return;
      }
    }

    // 2) Help with whatever is being prepared. If any recipe board has
    //    contributions but is not yet cookable, neighbors actively join in:
    //    a) garden-count gap → drop off one extra of any needed crop;
    //    b) missing ingredients → supply from inventory, or harvest a ready
    //       crop of that type from the bot's own garden;
    //    c) nothing on hand → plant seeds of a needed crop for later.
    //    Bots never *start* a board alone (gardens >= 1 first).
    const inv = w.inventoryOf(this.player.id);
    const helpWith = (recipeId, crop, count) => {
      const res = w.interact(this.player, 'contribute', null, { recipeId, crop, count });
      if (res.ok) {
        events.push({
          type: 'botAction',
          nickname: this.player.nickname,
          action: 'contribute',
          recipeId,
        });
        return true;
      }
      return false;
    };
    const harvestNeeded = (neededCrops) => {
      const myPlot = w.plotOf(this.player.id);
      if (!myPlot) return null;
      const ready = w.readyCells(this.player.id, now);
      const idx = ready.find((i) => neededCrops.includes(myPlot.cells[i].crop));
      if (idx === undefined) return null;
      const crop = myPlot.cells[idx].crop;
      w.interact(this.player, 'harvest', { cell: idx }, {});
      return crop;
    };
    if (active.length && Math.random() < 0.85) {
      for (const { recipe, prog } of active) {
        const needed = prog.ingredients.map((i) => i.crop);
        const ingredientsMet = prog.ingredients.every((i) => i.have >= i.need);
        // a) garden-count gap
        if (ingredientsMet && prog.gardens < prog.effectiveMinGardens) {
          let crop = needed.find((c) => inv[c] > 0);
          if (!crop) crop = harvestNeeded(needed);
          if (crop && helpWith(recipe.id, crop, 1)) return; // overfill is fine
        }
        // b) missing ingredients
        for (const ing of prog.ingredients) {
          if (ing.have >= ing.need) continue;
          if (inv[ing.crop] > 0) {
            const count = Math.min(ing.need - ing.have, inv[ing.crop], 2);
            if (helpWith(recipe.id, ing.crop, count)) return;
          }
          const harvested = harvestNeeded([ing.crop]);
          if (harvested && helpWith(recipe.id, ing.crop, 1)) return;
        }
        // c) plant seeds of a needed crop so the board gets fed later
        const items = w.itemsOf(this.player.id);
        const myPlot = w.plotOf(this.player.id);
        if (myPlot) {
          const empty = myPlot.cells.findIndex((c) => !c.crop);
          const seedCrop = needed.find(
            (c) => (items.seeds[c] || 0) > 0 && !myPlot.cells.some((cell) => cell.crop === c)
          );
          if (seedCrop && empty >= 0) {
            if (w.interact(this.player, 'plant', { cell: empty }, { crop: seedCrop }).ok) return;
          }
        }
      }
    }

    // 3) Walk to the commons and donate, or visit a neighbor, or emote.
    //    If an in-progress board still needs a crop the bot carries, the
    //    board comes first — gifting can wait.
    if (roll < 0.55) {
      this.goTo((Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4, (now2, ev) => {
        const inv2 = w.inventoryOf(this.player.id);
        const crop = CROP_IDS.find((c) => inv2[c] > 0);
        if (crop) {
          const board = active.find((a) => {
            const ing = a.prog.ingredients.find((i) => i.crop === crop);
            return ing && ing.have < ing.need;
          });
          if (board) {
            const ing = board.prog.ingredients.find((i) => i.crop === crop);
            const count = Math.min(ing.need - ing.have, inv2[crop], 2);
            if (helpWith(board.recipe.id, crop, count)) return;
          }
          w.interact(this.player, 'donate', null, { crop, count: Math.min(2, inv2[crop]) });
          ev.push({ type: 'botAction', nickname: this.player.nickname, action: 'donate' });
        } else if (now2 > this.emoteCooldown) {
          this.emoteCooldown = now2 + 20000;
          ev.push({ type: 'emote', id: this.player.id, kind: 'wave' });
        }
      });
    } else if (roll < 0.75) {
      const others = [...w.plots.keys()].filter((id) => id !== this.player.id);
      if (others.length) {
        const target = w.plotOf(pick(others));
        if (target) this.goTo(target.x * 0.85, target.z * 0.85);
      }
    } else if (now > this.emoteCooldown) {
      this.emoteCooldown = now + 25000;
      events.push({ type: 'emote', id: this.player.id, kind: pick(['wave', 'heart', 'dish']) });
    }
  }
}

/** What could this human share right now? The first recipe gap they hold. */
export function askFor(world, human, boards) {
  const inv = world.inventoryOf(human.id) || {};
  for (const { recipe, prog } of boards) {
    for (const ing of prog.ingredients) {
      const gap = ing.need - ing.have;
      if (gap > 0 && (inv[ing.crop] || 0) >= 1) {
        return { recipeId: recipe.id, recipe: recipe.name, crop: ing.crop, n: gap };
      }
    }
  }
  return null;
}

export class BotRoster {
  constructor(world, count = 4) {
    this.world = world;
    this.bots = BOT_SEEDS.slice(0, count).map((seed) => new Bot(world, seed));
    this.joinAsks = []; // { id, nickname, at } — welcome asks for new humans
  }

  update(now, dt, humans = []) {
    const events = [];
    // New neighbors get noticed: a bot asks them for what they can share
    // (or says hi when there is nothing to ask for yet).
    for (let i = this.joinAsks.length - 1; i >= 0; i--) {
      const q = this.joinAsks[i];
      if (now < q.at) continue;
      this.joinAsks.splice(i, 1);
      const bot = this.bots.find((b) => !b.askHold) || this.bots[0];
      const ask = askFor(this.world, q, bot.activeBoards(now));
      this.world.botAskLedger ??= new Map();
      for (const [k, at] of this.world.botAskLedger)
        if (now - at > ASK_WINDOW_MS) this.world.botAskLedger.delete(k);
      const sig = ask ? `${ask.crop}:${ask.recipeId}` : null;
      const fresh = ask ? ASK_VARIANTS.filter((v) => !bot.saidRecently(v)) : [];
      if (ask && sig && !this.world.botAskLedger.has(sig) && fresh.length) {
        const key = pick(fresh);
        const params = {
          name: q.nickname,
          n: ask.n,
          crop: ask.crop,
          recipeId: ask.recipeId,
          recipe: ask.recipe,
        };
        bot.recentChatter.push({ key, sig: `${key}|ask`, at: now });
        this.world.botAskLedger.set(sig, now);
        bot.askHold = { until: now + 180000 };
        events.push({
          type: 'botChat',
          nickname: bot.player.nickname,
          key,
          params,
          text: ASK_TEXTS[key](params),
        });
      } else if (!ask) {
        // New neighbors get the welcome; returning ones get a hello back.
        // A greeting repeated within the window is silence, not an echo.
        const back = q.isNew === false;
        const key = back ? 'bot.helloBack' : 'bot.hi';
        const params = { name: q.nickname };
        if (bot.canSay(key, params, 600_000)) {
          events.push({
            type: 'botChat',
            nickname: bot.player.nickname,
            key,
            params,
            text: back
              ? `Hi ${q.nickname}! Good to see you again 💛`
              : `Hi ${q.nickname}! Welcome to the neighborhood 💛`,
          });
        }
      }
    }
    for (const bot of this.bots) events.push(...bot.update(now, dt, humans));
    return events;
  }

  /** A human arrived: someone greets (or asks) them a beat later. */
  noteHumanJoined(player, isNew = true) {
    this.joinAsks.push({
      id: player.id,
      nickname: player.nickname,
      isNew,
      at: Date.now() + 12000 + Math.random() * 8000,
    });
  }

  /**
   * "Where is X's dome?" — a neighbor who actually knows the village.
   * Questions get real answers; everything else falls through to the
   * chatty-neighbor layer.
   */
  answerQuestion(player, text) {
    const low = ` ${text.toLowerCase()} `;
    const asked =
      text.includes('?') || /\b(where|find|looking|lost|show me)\b/.test(low);
    if (!asked) return null;
    // Names are matched generously: "Vera" finds "Vera10074", "mar" finds
    // "Marigold" — a neighbor asking for directions means what they say.
    const userWords = low.split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
    let named = null;
    for (const p of this.world.players.byToken.values()) {
      const words = p.nickname.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
      const hit =
        words.length > 0 &&
        words.some((w) => userWords.some((u) => w.startsWith(u) || u.startsWith(w)));
      if (hit) {
        named = p;
        break;
      }
    }
    if (!named) {
      return { key: 'bot.whoAsked', text: "I'm not sure who you mean — try a neighbor's name? 💛" };
    }
    if (named.id === player.id) {
      return {
        key: 'bot.whereYou',
        text: 'Your dome flies the gold flag — your nameplate says (you)! 💛',
      };
    }
    const plot = this.world.plotOf(named.id);
    if (!plot) {
      return { key: 'bot.whoAsked', text: `${named.nickname} doesn't have a garden yet 💛` };
    }
    const r = Math.hypot(plot.x, plot.z);
    if (r < 20) {
      return {
        key: 'bot.whereIsInner',
        params: { name: named.nickname },
        text: `${named.nickname}'s dome is on the inner ring, near the plaza — look for their nameplate above it! 💛`,
      };
    }
    if (r < 30) {
      return {
        key: 'bot.whereIsMiddle',
        params: { name: named.nickname },
        text: `${named.nickname}'s dome is on the middle ring — look for their nameplate above it! 💛`,
      };
    }
    return {
      key: 'bot.whereIsOuter',
      params: { name: named.nickname },
      text: `${named.nickname}'s dome is on the outer ring, past the hills — look for their nameplate above it! 💛`,
    };
  }

  /** A human said something: a neighbor answers, like a real one would. */
  noteChat(player, text) {
    const now = Date.now();
    const free = this.bots
      .filter((b) => now >= b.nextReplyAt)
      .sort((a, b) => a.nextReplyAt - b.nextReplyAt)[0];
    if (!free) return;
    free.nextReplyAt = now + 25000;
    const low = text.toLowerCase();
    const crop = CROP_IDS.find((c) => low.includes(c) || low.includes(`${c}s`));
    let event;
    const answer = this.answerQuestion(player, text);
    if (answer) {
      event = {
        type: 'botChat',
        nickname: free.player.nickname,
        key: answer.key,
        params: answer.params || {},
        text: answer.text,
      };
    } else if (crop) {
      event = {
        type: 'botChat',
        nickname: free.player.nickname,
        key: 'bot.cropYes',
        params: { crop },
        text: `I could use some ${crop} too — grow lots! 🌱`,
      };
    } else if (Math.random() < 0.5) {
      event = {
        type: 'botChat',
        nickname: free.player.nickname,
        key: 'bot.hi',
        params: { name: player.nickname },
        text: `Hi ${player.nickname}! 💛`,
      };
    } else {
      event = {
        type: 'botChat',
        nickname: free.player.nickname,
        key: 'bot.echo',
        params: { text },
        text: `"${text}" — yes! 💛`,
      };
    }
    // The same line twice in two minutes reads as a tape deck — stay quiet.
    if (!event || !free.canSay(event.key, event.params)) return;
    free.replies.push({ at: now + 1200 + Math.random() * 2300, event });
  }

  /** A whisper to a bot: it answers privately, a beat later. */
  noteDm(human, target, text) {
    const now = Date.now();
    const bot =
      this.bots.find((b) => b.player.id === target.id && now >= b.nextReplyAt) ||
      this.bots.filter((b) => now >= b.nextReplyAt)[0];
    if (!bot) return;
    bot.nextReplyAt = now + 20000;
    const low = text.toLowerCase();
    const crop = CROP_IDS.find((c) => low.includes(c) || low.includes(`${c}s`));
    let event;
    const answer = this.answerQuestion(target, text);
    if (answer) {
      event = { key: answer.key, params: answer.params || {}, text: answer.text };
    } else if (crop) {
      event = {
        key: 'bot.cropYes',
        params: { crop },
        text: `I could use some ${crop} too — grow lots! 🌱`,
      };
    } else if (Math.random() < 0.5) {
      event = {
        key: 'bot.hi',
        params: { name: human.nickname },
        text: `Hi ${human.nickname}! 💛`,
      };
    } else {
      event = {
        key: 'bot.echo',
        params: { text },
        text: `"${text}" — yes! 💛`,
      };
    }
    // Same as chat: a repeated line in the window is silence, not an echo.
    if (!event || !bot.canSay(event.key, event.params)) return;
    bot.replies.push({
      at: now + 1200 + Math.random() * 2300,
      event: {
        type: 'botDm',
        fromId: bot.player.id,
        toId: human.id,
        nickname: bot.player.nickname,
        ...event,
      },
    });
  }
}
