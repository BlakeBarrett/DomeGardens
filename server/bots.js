import { CROP_IDS } from '../shared/crops.js';
import { RECIPES } from '../shared/recipes.js';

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
  }

  /** Advance the routine. `now` in ms. Returns world events to broadcast. */
  update(now, dt) {
    const events = [];
    const w = this.world;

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
        this.pos.x += (dx / dist) * step;
        this.pos.z += (dz / dist) * step;
      }
    }

    if (now >= this.nextThinkAt && !this.goal) {
      this.think(now, events);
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
    this.goal = { x, z };
    this.onArrive = onArrive;
  }

  think(now, events) {
    const w = this.world;
    this.nextThinkAt = now + 4000 + Math.random() * 8000;
    const roll = Math.random();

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
        // Sometimes share the surplus with a neighbor right away.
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

    // 2) Contribute to a recipe that is close but not complete (bots fill gaps,
    //    they don't lead — only when ≥1 garden already contributed). Two kinds
    //    of gap:
    //    a) missing ingredients the bot can supply, or
    //    b) ingredients complete but the *garden count* is short — the bot
    //       drops off one extra so a solo player is never stuck waiting.
    //    Garden gaps get priority: they are checked on every think, and a bot
    //    will even harvest a ready crop from its own garden to help.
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
    const wantsRecipeHelp = Math.random() < 0.5 || roll < 0.25;
    if (wantsRecipeHelp) {
      for (const recipe of RECIPES) {
        const prog = w.recipes.progress(recipe.id, now);
        if (!prog || prog.cooking) continue;
        if (prog.gardens < 1) continue; // never start a recipe alone
        const ingredientsMet = prog.ingredients.every((i) => i.have >= i.need);
        const gardenGap = ingredientsMet && prog.gardens < prog.effectiveMinGardens;
        if (gardenGap) {
          const needed = prog.ingredients.map((i) => i.crop);
          let crop = needed.find((c) => inv[c] > 0);
          if (!crop) {
            // Harvest a needed crop that is ready in the bot's own garden.
            const ready = w.readyCells(this.player.id, now);
            const cell = ready
              .map((i) => w.plotOf(this.player.id).cells[i])
              .find((c) => needed.includes(c.crop));
            if (cell) {
              const idx = w.plotOf(this.player.id).cells.indexOf(cell);
              w.interact(this.player, 'harvest', { cell: idx }, {});
              crop = cell.crop;
            }
          }
          if (crop && helpWith(recipe.id, crop, 1)) return; // generous overfill is fine
        }
        if (roll < 0.25) {
          const missing = prog.ingredients.find((i) => i.have < i.need && inv[i.crop] > 0);
          if (missing) {
            const count = Math.min(missing.need - missing.have, inv[missing.crop], 2);
            if (helpWith(recipe.id, missing.crop, count)) return;
          }
        }
      }
    }

    // 3) Walk to the commons and donate, or visit a neighbor, or emote.
    if (roll < 0.55) {
      this.goTo((Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4, (now2, ev) => {
        const inv = w.inventoryOf(this.player.id);
        const crop = CROP_IDS.find((c) => inv[c] > 0);
        if (crop) {
          w.interact(this.player, 'donate', null, { crop, count: Math.min(2, inv[crop]) });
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

export class BotRoster {
  constructor(world, count = 4) {
    this.bots = BOT_SEEDS.slice(0, count).map((seed) => new Bot(world, seed));
  }

  update(now, dt) {
    const events = [];
    for (const bot of this.bots) events.push(...bot.update(now, dt));
    return events;
  }
}
