import { EventEmitter } from 'node:events';
import { log } from './log.js';
import { PlayerStore } from './players.js';
import { AuthStore, sanitizeSlug } from './auth.js';
import { fishById } from '../shared/fishing.js';
import { Commons } from './commons.js';
import { RecipeBoard } from './recipes.js';
import { Market } from './market.js';
import { MARKET_PRICES } from '../shared/market.js';
import {
  makePlot,
  plant,
  water,
  harvest,
  splitHarvest,
  emptyInventory,
  cellRemaining,
} from './garden.js';
import {
  MAX_SPEED,
  WORLD_RADIUS,
  DOME_COLORS,
  MAX_DOME_TEXTURE_BYTES,
  AVATAR_BODIES,
  AVATAR_SKINS,
  sanitizeNickname,
} from '../shared/protocol.js';
import { getGrowthScale } from './garden.js';
import { CROP_IDS, isCropId } from '../shared/crops.js';
import { heightAt, STREAM } from '../shared/terrain.js';
import {
  starterKit,
  takeRationSeed,
  borrowTool,
  consumeSeed,
  hasTool,
  gainSeed,
  gainTool,
  refreshRation,
  makeItems,
  itemsLoad,
  itemsSnapshot,
  needsStarterKit,
} from './items.js';

// Hungriness: a slow creep (one point per two minutes, capped) that only a
// seat at a community feast resets. Cozy by design — nothing bad happens at
// ten; the number just invites you to the table.
const HUNGRINESS_MAX = 10;
const HUNGRINESS_SECONDS = 120;
// The pagoda table's footprint (matches the client's plaza props): standing
// here during a feast counts as taking a seat — no fiddly tap required.
const FEAST_TABLE_X = 0;
const FEAST_TABLE_Z = 2.5;
const FEAST_TABLE_RADIUS = 4.5;

// The village plan: eight plots per ring, half a slot of stagger between
// rings, and roomy radial steps — domes (and the neighbors under them)
// deserve more than an elbow of distance. Ring two is the SOUTH half only:
// the long river and its lake own the north sky.
const PLOT_RING_RADIUS = 15;
const PLOT_RING_STEP = 10;
const MAX_PLOTS_PER_RING = 8;
const PLOT_RING_COUNT = 3; // 24 plots; the outermost ring keeps absorbing overflow

/**
 * Authoritative world state. Cozy rules: no loss states, movement is
 * validated leniently (speed clamp with slack, soft radius), and every
 * rejection is a friendly code, never a punishment.
 */
export class World extends EventEmitter {
  constructor({ persist = null, now = Date.now } = {}) {
    super();
    this.persist = persist;
    this.now = now;
    this.players = new PlayerStore();
    this.commons = new Commons();
    this.recipes = new RecipeBoard({
      // Ghost/seed contributors never count as gardens at the feast gate.
      isContributorValid: (id) => this.players.byId(id) != null,
    });
    /** Neighborhood market (Clean Food Network, cozy edition). */
    this.market = new Market({ inventoryOf: (id) => this.inventoryOf(id) });
    /** Magic-link email accounts (opt-in; guest play works without one). */
    this.auth = new AuthStore();
    /** playerId -> personal story stats (meals, harvests, helping ledger). */
    this.stats = new Map();
    /** Seeds neighbors have stocked in the shed: take anytime, no ration. */
    this.shedStash = Object.fromEntries(CROP_IDS.map((c) => [c, 0]));
    /** Players who took a seat at the current feast's table. */
    this.feastGathered = new Set();
    this.market.on('inventory', ({ playerId, inventory }) =>
      this.emit('inventory', { playerId, inventory })
    );
    this.market.on('bushels', (e) => this.emit('bushels', e));
    this.market.on('changed', () => this.emit('marketChanged', {}));
    this.market.on('delivered', ({ order }) => this.onMarketDelivered(order));
    /** id -> { x, z, rot, dx, dz } */
    this.avatars = new Map();
    /** playerId -> inventory {crop: count} */
    this.inventories = new Map();
    /** playerId -> shed items {seeds, tools, rationDay, rationTaken} */
    this.items = new Map();
    /** playerId -> plot */
    this.plots = new Map();
    this.joinedOrder = [];
    // The rowboat fleet: moored at the lake's west and south shores.
    // Moored inside the lake disc near the shore (QA 2026-12-21: the old
    // homes sat in the river channel at the lake mouth, hulls resting on
    // the foam wedge — they read as beached).
    this.boats = [
      // Homes sit ~0.85 further out than the QA waterline pass: from the
      // channel-mouth angle a boat hugging the shore read as beached.
      { id: 0, homeX: 47.6, homeZ: 46.6, x: 47.6, z: 46.6, takenBy: null },
      { id: 1, homeX: 51.6, homeZ: 43.8, x: 51.6, z: 43.8, takenBy: null },
    ];
  }

  /** Plain view of the fleet for the wire. */
  boatsView() {
    return this.boats.map((b) => ({ ...b }));
  }

  /**
   * Snap un-taken boats that sit at an old beached home (the river-channel
   * positions from before 2026-12-21) back to their new lake homes.
   * Taken boats are never yanked — they stay where the rider left them.
   */
  migrateBoatHomes() {
    const OLD_HOMES = [
      [43.2, 47.5],
      [50, 40.8],
    ];
    const NEW_HOMES = { 0: [47.6, 46.6], 1: [51.6, 43.8] };
    for (const b of this.boats) {
      if (b.takenBy != null) continue;
      const atOld = OLD_HOMES.some(
        ([ox, oz]) => Math.hypot(b.x - ox, b.z - oz) < 0.5 && Math.hypot(b.homeX - ox, b.homeZ - oz) < 0.5
      );
      const home = NEW_HOMES[b.id];
      if (atOld && home) {
        b.homeX = home[0];
        b.homeZ = home[1];
        b.x = home[0];
        b.z = home[1];
      }
    }
  }

  /**
   * Restore a persisted world. Returns true when a snapshot was found.
   * `preloaded` is the snapshot the server already fetched (GCS-first);
   * without it we ask the persist store directly (sync stubs in tests).
   */
  load(preloaded) {
    const snap = preloaded !== undefined ? preloaded : this.persist?.loadSnapshot();
    if (!snap) return false;
    this.players.load(snap.players);
    this.commons.load(snap.commons);
    this.recipes.load(snap.recipes);
    for (const p of snap.plots || []) this.plots.set(p.ownerId, p);
    for (const [id, inv] of snap.inventories || []) this.inventories.set(Number(id), inv);
    for (const [id, it] of snap.items || []) this.items.set(Number(id), itemsLoad(it));
    this.market.load(snap.market);
    this.auth.load(snap.auth);
    for (const [id, s] of snap.stats || []) this.stats.set(Number(id), s);
    Object.assign(this.shedStash, snap.shedStash || {});
    // Avatars are intentionally NOT restored: they represent live connections.
    // Players get a fresh avatar when they join (see join()).
    this.joinedOrder = snap.joinedOrder || [];
    if (Array.isArray(snap.boats) && snap.boats.length) this.boats = snap.boats;
    this.migrateBoatHomes();
    this.redistributePlots();
    return true;
  }

  /**
   * The village plan, as pure geometry: slot -> position. Rings of eight,
   * staggered half a slot, stepping outward — so plots never crowd, and
   * slot N keeps its address across restarts.
   */
  plotSlotPosition(slot) {
    const ring = Math.min(Math.floor(slot / MAX_PLOTS_PER_RING), PLOT_RING_COUNT - 1);
    const radius = PLOT_RING_RADIUS + ring * PLOT_RING_STEP;
    const inRing = slot % MAX_PLOTS_PER_RING;
    // Rings zero and one wind the full circle; ring two fans across the
    // south half so no dome ever lands in the river's valley.
    const angle =
      ring === 2
        ? Math.PI + ((inRing + 0.5) / MAX_PLOTS_PER_RING) * Math.PI
        : ((inRing + ring / 2) / MAX_PLOTS_PER_RING) * Math.PI * 2 - Math.PI / 2;
    return { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius };
  }

  /**
   * Re-lay every plot onto its slot after a load. Older, tighter layouts
   * (12-per-ring, invitee-beside-inviter) persisted their overlaps in the
   * snapshot; this lets a deploy gently space the village out again.
   */
  redistributePlots() {
    const order = [...new Set([...this.joinedOrder, ...this.plots.keys()])];
    order.forEach((id, slot) => {
      const plot = this.plots.get(id);
      if (!plot) return;
      const { x, z } = this.plotSlotPosition(slot);
      plot.x = x;
      plot.z = z;
    });
  }

  /** Persist the world. Returns the store's promise (if any) so shutdown
   *  can await it; the periodic timer fire-and-forgets. */
  save() {
    const result = this.persist?.saveSnapshot({
      players: this.players.snapshot(),
      commons: this.commons.snapshot(),
      recipes: this.recipes.snapshot(),
      market: this.market.snapshot(),
      auth: this.auth.serialize(),
      stats: [...this.stats.entries()],
      plots: [...this.plots.values()],
      inventories: [...this.inventories.entries()],
      items: [...this.items.entries()],
      shedStash: this.shedStash,
      joinedOrder: this.joinedOrder,
      boats: this.boatsView(),
    });
    if (result && typeof result.catch === 'function') {
      result.catch((err) => log.error('save failed', { error: String(err) }));
    }
    return result;
  }

  /** Notice de-dupe: the same actor repeating the same notice inside the
   *  window becomes a gentle "again" line instead of a verbatim repeat (a
   *  bot catching Trout every ten seconds read as a tape deck in the feed).
   *  `who` is a stable identity (player id or nickname). */
  noticeFor(who, key, params, text, again = null, windowMs = 180_000) {
    const now = this.now();
    this.noticeWindow ??= new Map();
    for (const [k, rec] of this.noticeWindow) if (now - rec.firstAt > windowMs) this.noticeWindow.delete(k);
    const id = `${who}:${key}`;
    const rec = this.noticeWindow.get(id);
    if (!rec || now - rec.firstAt > windowMs) {
      // A fresh window: the original line. Repeats never extend the window,
      // so continuous activity cannot repeat forever.
      this.noticeWindow.set(id, { firstAt: now, againSent: false });
      this.emit('notice', { key, params, text });
      return;
    }
    // Inside the window: at most ONE gentle "again" line per window, then
    // silence until the window expires on its own.
    if (again && !rec.againSent) {
      rec.againSent = true;
      this.emit('notice', { key: again.key, params, text: again.text });
    }
  }

  /** Per-player market state: public listings + bulletin + your private view. */
  marketStateFor(player) {
    const nicknameFor = (id) => this.players.byId(id)?.nickname || 'a neighbor';
    return {
      you: this.market.yourView(player.id, nicknameFor),
      public: this.market.publicView(nicknameFor),
      bulletin: this.market.bulletin(this.recipes.allProgress(this.now()), this.commons.snapshot()),
      prices: MARKET_PRICES,
    };
  }

  /** A market order was delivered: the food lands in the buyer's basket. */
  onMarketDelivered(order) {
    const inv = this.inventoryOf(order.buyerId);
    inv[order.crop] = (inv[order.crop] || 0) + order.count;
    this.emit('inventoryFor', { playerId: order.buyerId, inventory: inv });
    const buyer = this.players.byId(order.buyerId);
    const producer = this.players.byId(order.producerId);
    this.emit('notice', {
      key: 'notice.delivered',
      params: {
        who: producer?.nickname || 'A neighbor',
        n: order.count,
        crop: order.crop,
        who2: buyer?.nickname || 'a neighbor',
      },
      text: `🧺 ${producer?.nickname || 'A neighbor'} delivered ${order.count} ${order.crop} to ${buyer?.nickname || 'a neighbor'}.`,
    });
  }

  /** Join or rejoin. Returns { player, token, created, you }. */
  /**
   * Join or rejoin. `connected: false` (HTTP agent registration) creates
   * the identity without spawning an in-world avatar — registered is not
   * the same as present; the avatar appears when a WebSocket actually
   * connects with the token.
   */
  join({ token, nickname, isAgent = false, connected = true, invitedBy = null }) {
    const identified = this.players.identify(token, nickname);
    if (identified.error) return { error: identified.error };
    const { player, created } = identified;
    if (!player) return { error: 'nickname-required' };
    if (isAgent) player.isAgent = true;
    this.players.touch(player);

    if (created) {
      // Everyone takes the next ring slot — even dispersal beats crowding
      // next to whoever invited them (the invitation itself is the welcome;
      // the waveIn notice still names the inviter).
      const inviter = invitedBy ? this.findPlayerBySlug(invitedBy) : null;
      const slot = this.joinedOrder.length;
      const { x, z } = this.plotSlotPosition(slot);
      this.joinedOrder.push(player.id);
      this.plots.set(player.id, makePlot(player.id, x, z));
      this.inventories.set(player.id, emptyInventory());
      // A few harvests to their name: new neighbors can help others from
      // day one — and neighbors can ask them for the last few ingredients.
      const starter = this.inventories.get(player.id);
      starter.tomato = 2;
      starter.wheat = 2;
      starter.carrot = 1;
      // Waved in: the inviter waves hello, and the neighborhood says hi.
      if (inviter && inviter.id !== player.id) {
        this.emit('waveIn', { fromId: inviter.id, toId: player.id });
        this.emit('notice', {
          key: 'notice.wavedIn',
          params: { who: inviter.nickname, newbie: player.nickname },
          text: `👋 ${inviter.nickname} waved ${player.nickname} in — welcome, neighbor!`,
        });
      }
      // The shed welcomes every new neighbor with a starter kit…
      this.items.set(player.id, starterKit(makeItems()));
      // …and the market welcomes them with a few bushels to trade with.
      this.market.grantWelcome(player.id);
    }

    // Gifts left at the door are waiting in the basket the moment a
    // neighbor wanders back in.
    if (!created && Array.isArray(player.gifts) && player.gifts.length) {
      const waiting = player.gifts;
      player.gifts = [];
      for (const g of waiting) this.applyGift(player.id, g.gift, g.count);
      this.emit('giftDelivered', {
        playerId: player.id,
        fromNames: waiting.map((g) => g.fromName),
      });
    }
    if (!this.items.has(player.id)) this.items.set(player.id, makeItems());
    const items = this.items.get(player.id);
    // Pre-shed neighbors (or anyone who somehow ended up with nothing) get a
    // one-time kit so the garden is never gated behind knowing about the shed.
    if (needsStarterKit(items)) starterKit(items);
    refreshRation(items, this.now());
    // Ensure an avatar exists — but only for actually-connected clients.
    // New players spawn in front of their dome facing the commons;
    // returning players reappear where their plot is.
    if (connected && !this.avatars.has(player.id)) {
      // Returning neighbors reappear where they left — mid-feast-wait at
      // the pagoda counts as leaving. First-timers spawn at their gate.
      const spot = player.lastPos || null;
      const plot = this.plots.get(player.id);
      this.avatars.set(player.id, {
        x: spot ? spot.x : (plot?.x || 0) * 0.82,
        z: spot ? spot.z : (plot?.z || 0) * 0.82,
        rot: spot
          ? spot.rot
          : Math.atan2(plot?.z || 1, plot?.x || 0.001) + Math.PI,
        dx: 0,
        dz: 0,
      });
    }
    this.persist?.appendAction({ type: 'join', playerId: player.id, nickname: player.nickname });
    return { player, created };
  }

  /** A connected client went away: remove their walking avatar (their plot,
   *  garden and contributions stay — the neighborhood remembers). The last
   *  spot they stood is remembered too, so a reconnect finds them still
   *  waiting at the pagoda instead of back at their gate. */
  detach(playerId) {
    const av = this.avatars.get(playerId);
    if (av) {
      const p = this.players.byId(playerId);
      if (p) {
        p.lastPos = { x: +av.x.toFixed(2), z: +av.z.toFixed(2), rot: +av.rot.toFixed(2) };
      }
    }
    this.avatars.delete(playerId);
  }

  setDirection(playerId, dx, dz, run = 1) {
    const av = this.avatars.get(playerId);
    if (!av) return;
    // Lenient validation: clamp magnitude to 1, allow generous speed slack.
    const mag = Math.hypot(dx, dz);
    if (mag > 1) {
      dx /= mag;
      dz /= mag;
    }
    if (mag > 4) {
      dx = 0;
      dz = 0; // obviously bogus input; just stop them gently
    }
    // Blake, 2026-12-21: holding Shift runs. The ONLY run factor the server
    // accepts is the exact Shift factor (1.75); anything else — raw run:2,
    // 99, strings — walks. A client cannot spoof a faster gait.
    av.run = Number(run) === 1.75 ? 1.75 : 1;
    av.dx = dx;
    av.dz = dz;
  }

  /** Integrate movement + growth-complete events. Called at sim tick rate. */
  tick(dt) {
    const now = this.now();
    for (const av of this.avatars.values()) {
      const mag = Math.hypot(av.dx, av.dz);
      if (mag > 0.01) {
        const speed = MAX_SPEED * Math.min(1, mag);
        av.x += (av.dx / mag) * speed * (av.run || 1) * dt;
        av.z += (av.dz / mag) * speed * (av.run || 1) * dt;
        av.rot = Math.atan2(av.dx, av.dz);
      }
      // Soft boundary: nudge back inside rather than bouncing.
      const r = Math.hypot(av.x, av.z);
      if (r > WORLD_RADIUS) {
        av.x *= WORLD_RADIUS / r;
        av.z *= WORLD_RADIUS / r;
      }
    }
    // Remember where neighbors wander — on a gentle 5s cadence — so even
    // a hard restart (no graceful goodbye) reconnects them mid-journey,
    // on the way to the river, not back at their gate.
    const nowMs = this.now();
    for (const [id, av] of this.avatars) {
      const p = this.players.byId(id);
      if (!p) continue;
      if (!p.lastPosAt || nowMs - p.lastPosAt > 5000) {
        p.lastPos = { x: +av.x.toFixed(2), z: +av.z.toFixed(2), rot: +av.rot.toFixed(2) };
        p.lastPosAt = nowMs;
      }
    }

    // A borrowed rowboat rides exactly under its rider — but the hull stays
    // on water. A rider who no-clips to shore leaves the boat at the
    // waterline instead of trailing it across the meadow (a rowboat in a
    // field is the one image that breaks the fiction).
    let boatsReleased = false;
    for (const b of this.boats) {
      if (b.takenBy == null) continue;
      const av = this.avatars.get(b.takenBy);
      if (!av) {
        b.takenBy = null;
        b.x = b.homeX;
        b.z = b.homeZ;
        continue;
      }
      if (heightAt(av.x, av.z) < STREAM.waterY) {
        b.x = av.x;
        b.z = av.z;
      } else {
        // The rider stepped off onto land: release the boat where it floats
        // (at the waterline) so the client stops applying riding height and
        // the rider walks normally instead of hovering over the meadow.
        b.takenBy = null;
        boatsReleased = true;
      }
    }
    // A release must reach every client even when no boat is left taken (the
    // sim loop only rebroadcasts the fleet while someone is rowing).
    if (boatsReleased) this.emit('boatsChanged', { boats: this.boatsView() });
    // Being inside the pagoda during a feast seats you automatically.
    const cookingNow = this.recipes.allProgress(now).some((p) => p.cooking);
    if (cookingNow) {
      for (const p of this.players.byToken.values()) {
        if (p.isBot || p.isAgent) continue;
        const av = this.avatars.get(p.id);
        if (!av) continue;
        const near =
          Math.hypot(av.x - FEAST_TABLE_X, av.z - FEAST_TABLE_Z) < FEAST_TABLE_RADIUS;
        if (near && !this.feastGathered.has(p.id)) {
          this.feastGathered.add(p.id);
          this.emit('seated', { playerId: p.id });
        }
      }
    }

    // Hungriness creeps up for every human neighbor, one point at a time.
    for (const p of this.players.byToken.values()) {
      if (p.isBot || p.isAgent) continue;
      const s = this.statsOf(p.id);
      if (s.hungry >= HUNGRINESS_MAX) continue;
      const before = Math.floor(s.hungry);
      s.hungry = Math.min(HUNGRINESS_MAX, s.hungry + dt / HUNGRINESS_SECONDS);
      if (Math.floor(s.hungry) !== before) this.emit('hungry', { playerId: p.id, hungry: s.hungry });
    }
    const finishedFeasts = this.recipes.finishCooks(now);
    for (const feast of finishedFeasts) {
      // Every contributor to a completed feast shares in bushels, and the
      // meal joins their personal story.
      for (const contributorId of feast.contributors) {
        this.market.earn(contributorId, 'feastShare');
        this.statsOf(contributorId).meals.push(feast.name);
      }
      // Everyone who took a seat at the table eats: hungriness resets —
      // and the pot leaves a bowl or two to take home.
      for (const id of this.feastGathered) {
        this.statsOf(id).hungry = 0;
        this.emit('hungry', { playerId: id, hungry: 0 });
        const inv = this.inventoryOf(id);
        inv.soup = Math.min((inv.soup || 0) + 1, 3);
        this.emit('inventory', { playerId: id, inventory: inv });
        const who = this.players.byId(id)?.nickname;
        if (who)
          this.emit('notice', {
            key: 'notice.feastFed',
            params: { who },
            text: `${who} feasted at the table — hungriness eased. 🍲`,
          });
      }
      this.feastGathered.clear();
      this.emit('feastEnded', { recipeId: feast.recipeId, name: feast.name });
    }
    // A finished feast resets its board (empty contributions, cold pot).
    // Tell every client exactly once this tick, or the Recipes card keeps
    // showing the stale pre-feast board after the celebration.
    if (finishedFeasts.length) {
      this.emit('recipesChanged', { recipes: this.recipes.allProgress(now) });
    }
  }

  /** Personal story stats: meals, harvests, and the helping ledger. */
  statsOf(playerId) {
    if (!this.stats.has(playerId)) {
      this.stats.set(playerId, {
        meals: [],
        harvests: {},
        fish: {}, // species -> catches
        donated: 0,
        contributed: 0,
        helped: {}, // playerId -> acts of help this player gave them
        helpedBy: {}, // playerId -> acts of help they gave this player
        hungry: 0, // Hungriness: creeps up; a seat at a feast resets it
      });
    }
    return this.stats.get(playerId);
  }

  recordHelp(giverId, receiverId, amount = 1) {
    const giver = this.statsOf(giverId);
    const receiver = this.statsOf(receiverId);
    giver.helped[receiverId] = (giver.helped[receiverId] || 0) + amount;
    receiver.helpedBy[giverId] = (receiver.helpedBy[giverId] || 0) + amount;
  }

  inventoryOf(playerId) {
    if (!this.inventories.has(playerId)) this.inventories.set(playerId, emptyInventory());
    return this.inventories.get(playerId);
  }

  itemsOf(playerId) {
    if (!this.items.has(playerId)) this.items.set(playerId, makeItems());
    return this.items.get(playerId);
  }

  plotOf(playerId) {
    return this.plots.get(playerId) || null;
  }

  /** Look up a player by their public URL slug. */
  findPlayerBySlug(slug) {
    if (!slug) return null;
    for (const p of this.players.byToken.values()) {
      if (p.slug === slug) return p;
    }
    return null;
  }

  /**
   * Admin: rename a player (exact old nickname -> new name). The new name
   * must be free — renames never collide-suffix either.
   */
  adminRenamePlayer(oldNickname, newNickname) {
    let target = null;
    for (const p of this.players.byToken.values()) {
      if (p.nickname === oldNickname) {
        target = p;
        break;
      }
    }
    if (!target) return { ok: false, code: 'not-found' };
    const clean = sanitizeNickname(newNickname);
    if (!clean) return { ok: false, code: 'bad-nickname' };
    if (this.players.isNameTaken(clean)) return { ok: false, code: 'name-taken' };
    const previous = target.nickname;
    target.nickname = clean;
    this.persist?.appendAction({
      type: 'adminRenamePlayer',
      playerId: target.id,
      from: previous,
      to: clean,
    });
    this.save();
    return { ok: true, id: target.id, from: previous, nickname: clean };
  }

  /**
   * Admin: remove a player and everything attached to them (plot, basket,
   * shed, bushels, story, listings, orders involving them, account link).
   * Exact nickname match — this is a scalpel, not a sweep.
   */
  adminDeletePlayer(nickname) {
    let target = null;
    let targetToken = null;
    for (const [tok, p] of this.players.byToken) {
      if (p.nickname === nickname) {
        target = p;
        targetToken = tok;
        break;
      }
    }
    if (!target) return { ok: false, code: 'not-found' };

    this.players.byToken.delete(targetToken);
    this.plots.delete(target.id);
    this.inventories.delete(target.id);
    this.items.delete(target.id);
    this.stats.delete(target.id);
    this.avatars.delete(target.id);
    this.joinedOrder = this.joinedOrder.filter((id) => id !== target.id);

    // Market footprint: balance, producer status, their listings, their orders.
    this.market.balances.delete(target.id);
    this.market.producers.delete(target.id);
    for (const [id, l] of [...this.market.listings]) {
      if (l.producerId === target.id) this.market.listings.delete(id);
    }
    for (const [id, o] of [...this.market.orders]) {
      if (o.buyerId === target.id || o.producerId === target.id) this.market.orders.delete(id);
    }

    // The account for this character goes with them (duplicate-account
    // cleanup); any other account pointing here is unlinked.
    for (const [email, account] of [...this.auth.accounts]) {
      if (account.playerId === target.id) this.auth.accounts.delete(email);
    }

    this.persist?.appendAction({ type: 'adminDeletePlayer', playerId: target.id, nickname });
    this.save();
    return { ok: true, id: target.id, nickname };
  }

  /** The shared shed: daily seed rations + free tool borrowing. */
  shedTake(player, item, fromStash = false) {
    const items = this.itemsOf(player.id);
    let res;
    if (typeof item === 'string' && item.startsWith('seed:') && fromStash) {
      // The neighbor-stocked shelf: take anytime, beyond the daily ration.
      const crop = item.slice(5);
      if (!isCropId(crop) || (this.shedStash[crop] || 0) < 1)
        return { ok: false, code: 'shed-empty' };
      this.shedStash[crop] -= 1;
      gainSeed(items, crop, 1);
      res = { ok: true };
      this.emit('shedStashChanged', { shedStash: { ...this.shedStash } });
    } else if (typeof item === 'string' && item.startsWith('seed:')) {
      res = takeRationSeed(items, item.slice(5), this.now());
    } else if (typeof item === 'string' && item.startsWith('tool:')) {
      res = borrowTool(items, item.slice(5));
    } else {
      return { ok: false, code: 'bad-item' };
    }
    if (res.ok) {
      this.emit('itemsChanged', { playerId: player.id, items: itemsSnapshot(items) });
      this.persist?.appendAction({ type: 'shedTake', playerId: player.id, item });
    }
    return res;
  }

  /** Gift an item (crop, seed, or tool) to a neighbor. */
  /** Take a gift out of the giver's basket — the shared rules for every
   *  kind of giving, now or later. */
  consumeForGift(player, gift, count) {
    const mine = this.itemsOf(player.id);
    const inv = this.inventoryOf(player.id);
    if (gift?.type === 'crop') {
      if ((inv[gift.crop] || 0) < count) return { ok: false, code: 'not-enough' };
      inv[gift.crop] -= count;
      this.emit('inventory', { playerId: player.id, inventory: inv });
    } else if (gift?.type === 'seed') {
      if ((mine.seeds[gift.crop] || 0) < count) return { ok: false, code: 'not-enough' };
      mine.seeds[gift.crop] -= count;
      this.emit('itemsChanged', { playerId: player.id, items: itemsSnapshot(mine) });
    } else if (gift?.type === 'tool') {
      if ((mine.tools[gift.tool] || 0) < count) return { ok: false, code: 'not-enough' };
      mine.tools[gift.tool] -= count;
      this.emit('itemsChanged', { playerId: player.id, items: itemsSnapshot(mine) });
    } else {
      return { ok: false, code: 'bad-gift' };
    }
    return { ok: true };
  }

  /** Hand a gift over to a neighbor's basket, wherever they are. */
  applyGift(toId, gift, count) {
    const theirsItems = this.itemsOf(toId);
    const theirsInv = this.inventoryOf(toId);
    if (gift.type === 'crop') {
      theirsInv[gift.crop] = (theirsInv[gift.crop] || 0) + count;
      this.emit('inventoryFor', { playerId: toId, inventory: theirsInv });
    } else if (gift.type === 'seed') {
      gainSeed(theirsItems, gift.crop, count);
      this.emit('itemsFor', { playerId: toId, items: itemsSnapshot(theirsItems) });
    } else if (gift.type === 'tool') {
      for (let i = 0; i < count; i++) gainTool(theirsItems, gift.tool);
      this.emit('itemsFor', { playerId: toId, items: itemsSnapshot(theirsItems) });
    }
  }

  giftItem(player, toId, gift, count = 1) {
    if (!this.plots.has(Number(toId))) return { ok: false, code: 'no-neighbor' };
    if (!Number.isInteger(count) || count < 1 || count > 10)
      return { ok: false, code: 'bad-count' };
    const cons = this.consumeForGift(player, gift, count);
    if (!cons.ok) return cons;
    this.applyGift(Number(toId), gift, count);
    // Notices carry key+params so clients can translate; text is the fallback.
    const who = player.nickname;
    if (gift.type === 'tool') {
      this.emit('notice', {
        key: 'notice.giftTool',
        params: { who, n: count, tool: gift.tool },
        text: `${who} gifted ${count} ${gift.tool === 'can' ? 'watering can' : 'shovel'} to a neighbor. 💛`,
      });
    } else if (gift.type === 'seed') {
      this.emit('notice', {
        key: 'notice.giftSeed',
        params: { who, n: count, crop: gift.crop },
        text: `${who} gifted ${count} ${gift.crop} seed${count > 1 ? 's' : ''} to a neighbor. 💛`,
      });
    } else {
      this.emit('notice', {
        key: 'notice.giftCrop',
        params: { who, n: count, crop: gift.crop },
        text: `${who} gifted ${count} ${gift.crop} to a neighbor. 💛`,
      });
    }
    this.market.earn(player.id, 'gift', count);
    this.recordHelp(player.id, Number(toId), count);
    this.persist?.appendAction({
      type: 'gift',
      playerId: player.id,
      toId: Number(toId),
      gift,
      count,
    });
    return { ok: true };
  }

  /** Dispatch an interact message. Returns { ok, code?, ...extra } and emits events. */
  interact(player, kind, target, payload = {}) {
    const now = this.now();
    const items = this.itemsOf(player.id);
    switch (kind) {
      case 'plant': {
        const plot = this.plotOf(player.id);
        if (!plot) return { ok: false, code: 'no-plot' };
        const crop = payload.crop ?? target?.crop;
        // Planting spends one seed — the shed's daily ration keeps them flowing.
        if (!consumeSeed(items, crop)) {
          return { ok: false, code: 'no-seeds' };
        }
        const res = plant(plot, target?.cell ?? payload.cell, crop, now);
        if (res.ok) {
          this.emit('plotChanged', { plot });
          this.emit('itemsChanged', { playerId: player.id, items: itemsSnapshot(items) });
        } else {
          gainSeed(items, crop); // planting failed: give the seed back
        }
        return res;
      }
      case 'water': {
        if (!hasTool(items, 'can')) return { ok: false, code: 'no-can' };
        // Watering your own plot…
        const own = payload.ownerId ? Number(payload.ownerId) : player.id;
        const plot = this.plotOf(own);
        if (!plot) return { ok: false, code: 'no-plot' };
        const cellIndex = target?.cell ?? payload.cell;
        const res = water(plot, cellIndex, now);
        if (res.ok) {
          this.emit('plotChanged', { plot });
          // …or helping a neighbor: it's a kindness, they hear about it,
          // and the market says thank you in bushels.
          if (own !== player.id) {
            const owner = this.players.byId(own);
            this.emit('notice', {
              key: 'notice.watered',
              params: { who: player.nickname, who2: owner?.nickname || 'a neighbor' },
              text: `💧 ${player.nickname} watered ${owner?.nickname || 'a neighbor'}'s garden. Thank you!`,
            });
            this.market.earn(player.id, 'helpWater');
            this.recordHelp(player.id, own, 1);
            this.persist?.appendAction({
              type: 'helpWater',
              playerId: player.id,
              helpedId: own,
              cell: cellIndex,
            });
          }
        }
        return res;
      }
      case 'harvest': {
        const plot = this.plotOf(player.id);
        if (!plot) return { ok: false, code: 'no-plot' };
        if (!hasTool(items, 'shovel')) return { ok: false, code: 'no-shovel' };
        const res = harvest(plot, target?.cell ?? payload.cell, now);
        if (res.ok) {
          const inv = this.inventoryOf(player.id);
          const split = splitHarvest(inv, res.crop, res.amount);
          if (split.toCommons > 0) {
            this.commons.donate(res.crop, split.toCommons);
            this.emit('commonsChanged', { commons: this.commons.snapshot() });
            this.market.earn(player.id, 'surplus', split.toCommons);
          }
          // Every harvest returns a seed: gardens self-seed over time.
          gainSeed(items, res.crop);
          const story = this.statsOf(player.id);
          story.harvests[res.crop] = (story.harvests[res.crop] || 0) + res.amount;
          // Include the harvest stats: the client retires the guide ring only
          // on this server-confirmed harvest, never on a gifted crop.
          this.emit('inventory', { playerId: player.id, inventory: inv, harvests: story.harvests });
          this.emit('itemsChanged', { playerId: player.id, items: itemsSnapshot(items) });
          this.emit('plotChanged', { plot });
          this.persist?.appendAction({
            type: 'harvest',
            playerId: player.id,
            crop: res.crop,
            amount: res.amount,
          });
          return { ...res, ...split };
        }
        return res;
      }
      case 'shed': {
        return this.shedTake(player, payload.item, payload.fromStash);
      }
      case 'shedDonate': {
        const { crop, count = 1 } = payload;
        if (!isCropId(crop)) return { ok: false, code: 'bad-crop' };
        if (!Number.isInteger(count) || count < 1 || count > 10)
          return { ok: false, code: 'bad-count' };
        const items = this.itemsOf(player.id);
        if ((items.seeds[crop] || 0) < count) return { ok: false, code: 'not-enough' };
        items.seeds[crop] -= count;
        this.shedStash[crop] += count;
        this.market.earn(player.id, 'donate', count);
        this.emit('itemsChanged', { playerId: player.id, items: itemsSnapshot(items) });
        this.emit('shedStashChanged', { shedStash: { ...this.shedStash } });
        this.emit('notice', {
          key: 'notice.shedDonated',
          params: { who: player.nickname, n: count, crop },
          text: `${player.nickname} stocked the shed with ${count} ${crop} seeds. 💛`,
        });
        this.persist?.appendAction({ type: 'shedDonate', playerId: player.id, crop, count });
        return { ok: true };
      }
      case 'donate': {
        const inv = this.inventoryOf(player.id);
        const { crop, count } = payload;
        if ((inv[crop] || 0) < count) return { ok: false, code: 'not-enough' };
        inv[crop] -= count;
        this.commons.donate(crop, count);
        this.market.earn(player.id, 'donate', count);
        this.statsOf(player.id).donated += count;
        this.emit('inventory', { playerId: player.id, inventory: inv });
        this.emit('commonsChanged', { commons: this.commons.snapshot() });
        this.persist?.appendAction({ type: 'donate', playerId: player.id, crop, count });
        return { ok: true };
      }
      case 'gift': {
        const { toId, crop, count = 1, gift } = payload;
        // Legacy shape {toId, crop, count} gifts a crop; new shape passes an
        // explicit {type, crop?, tool?} gift descriptor.
        return this.giftItem(player, toId, gift || { type: 'crop', crop }, count);
      }
      case 'contribute': {
        const { recipeId, crop, count } = payload;
        const inv = this.inventoryOf(player.id);
        if ((inv[crop] || 0) < count) return { ok: false, code: 'not-enough' };
        const res = this.recipes.contribute(player.id, player.nickname, recipeId, crop, count, now);
        if (res.ok) {
          inv[crop] -= count;
          this.market.earn(player.id, 'contribute', count);
          this.statsOf(player.id).contributed += count;
          this.emit('inventory', { playerId: player.id, inventory: inv });
          this.emit('recipesChanged', { recipes: this.recipes.allProgress(now) });
          this.persist?.appendAction({
            type: 'contribute',
            playerId: player.id,
            recipeId,
            crop,
            count,
          });
        }
        return res;
      }
      case 'withdraw': {
        const { recipeId, crop, count = 1 } = payload;
        const res = this.recipes.withdraw(player.id, recipeId, crop, count);
        if (res.ok) {
          const inv = this.inventoryOf(player.id);
          inv[crop] = (inv[crop] || 0) + res.count;
          this.emit('inventory', { playerId: player.id, inventory: inv });
          this.emit('recipesChanged', { recipes: this.recipes.allProgress(now) });
          this.persist?.appendAction({
            type: 'withdraw',
            playerId: player.id,
            recipeId,
            crop,
            count: res.count,
          });
          return { ...res };
        }
        return res;
      }
      case 'cook': {
        const res = this.recipes.startCook(player.id, player.nickname, payload.recipeId, now);
        if (res.ok) {
          this.emit('feastStarted', {
            recipeId: payload.recipeId,
            endsAt: res.endsAt,
            startedBy: player.nickname,
          });
          // The pot is lit: every client's board must show cooking state,
          // not just the toaster who pressed the button.
          this.emit('recipesChanged', { recipes: this.recipes.allProgress(now) });
          this.persist?.appendAction({
            type: 'cook',
            playerId: player.id,
            recipeId: payload.recipeId,
          });
        }
        return res;
      }
      case 'paintDome': {
        const plot = this.plotOf(player.id);
        if (!plot) return { ok: false, code: 'no-plot' };
        const { color } = payload;
        // null clears the paint; otherwise it must be a palette hex.
        if (color !== null && !DOME_COLORS.some((c) => c.hex === color)) {
          return { ok: false, code: 'bad-color' };
        }
        plot.dome = plot.dome || {};
        plot.dome.color = color;
        this.emit('plotChanged', { plot });
        this.persist?.appendAction({ type: 'paintDome', playerId: player.id, color });
        return { ok: true };
      }
      case 'updateProfile': {
        const { nickname, pronouns, bodyColor, skinTone } = payload;
        if (nickname !== undefined) {
          const clean = sanitizeNickname(nickname);
          if (!clean) return { ok: false, code: 'bad-nickname' };
          const taken = [...this.players.byToken.values()].some(
            (p) => p.id !== player.id && p.nickname.toLowerCase() === clean.toLowerCase()
          );
          if (taken) return { ok: false, code: 'name-taken' };
          player.nickname = clean;
        }
        if (pronouns !== undefined) {
          // Free text, gently capped — inclusivity over gatekeeping.
          player.pronouns =
            typeof pronouns === 'string' ? sanitizeNickname(pronouns).slice(0, 24) || null : null;
        }
        if (bodyColor !== undefined) {
          if (bodyColor !== null && !AVATAR_BODIES.some((c) => c.hex === bodyColor))
            return { ok: false, code: 'bad-color' };
          player.bodyColor = bodyColor;
        }
        if (skinTone !== undefined) {
          if (skinTone !== null && !AVATAR_SKINS.some((c) => c.hex === skinTone))
            return { ok: false, code: 'bad-color' };
          player.skinTone = skinTone;
        }
        this.emit('playerProfile', {
          id: player.id,
          nickname: player.nickname,
          pronouns: player.pronouns || null,
          bodyColor: player.bodyColor || null,
          skinTone: player.skinTone || null,
        });
        this.persist?.appendAction({ type: 'updateProfile', playerId: player.id });
        return { ok: true };
      }
      case 'setSlug': {
        // Slugs are an account perk: they need a verified email behind them.
        if (!this.auth.hasAccount(player.id)) return { ok: false, code: 'account-required' };
        // Once claimed, a slug is forever — names on the map shouldn't move.
        if (player.slug) return { ok: false, code: 'slug-locked' };
        const cleaned = sanitizeSlug(payload.slug);
        if (cleaned === 'reserved') return { ok: false, code: 'reserved-slug' };
        if (!cleaned) return { ok: false, code: 'bad-slug' };
        const existing = this.findPlayerBySlug(cleaned);
        if (existing && existing.id !== player.id) return { ok: false, code: 'slug-taken' };
        player.slug = cleaned;
        this.emit('playerProfile', { id: player.id, nickname: player.nickname, slug: cleaned });
        this.persist?.appendAction({ type: 'setSlug', playerId: player.id, slug: cleaned });
        return { ok: true, slug: cleaned };
      }
      case 'fishCatch': {
        const { species } = payload;
        const fish = fishById(species);
        if (!fish) return { ok: false, code: 'bad-fish' };
        const story = this.statsOf(player.id);
        story.fish = story.fish || {};
        story.fish[species] = (story.fish[species] || 0) + 1;
        // Catches join the basket: fish are an ingredient, not just a story.
        const inv = this.inventoryOf(player.id);
        inv.fish = (inv.fish || 0) + 1;
        this.emit('inventory', { playerId: player.id, inventory: inv });
        // Rare catches and curiosities are worth announcing; minnows are not.
        // A repeat inside the window says "another", never the same line twice.
        if (fish.rarity !== 'common') {
          this.noticeFor(
            player.id,
            'notice.caught',
            { who: player.nickname, fish: species },
            `🎣 ${player.nickname} caught a ${fish.name}!`,
            {
              key: 'notice.caughtAgain',
              text: `🎣 ${player.nickname} caught another ${fish.name}!`,
            }
          );
        }
        this.persist?.appendAction({ type: 'fishCatch', playerId: player.id, species });
        return { ok: true, fish: fish.name };
      }
      case 'feedFish': {
        // A pinch of seed scattered from the pier: the shy ones come closer.
        const items = this.itemsOf(player.id);
        const crop = CROP_IDS.find((c) => (items.seeds[c] || 0) > 0);
        if (!crop) return { ok: false, code: 'feed-no-seeds' };
        consumeSeed(items, crop);
        player.fedUntil = this.now() + 5 * 60 * 1000;
        this.emit('fed', { playerId: player.id, fedUntil: player.fedUntil });
        this.emit('itemsChanged', { playerId: player.id, items: itemsSnapshot(items) });
        this.persist?.appendAction({ type: 'feedFish', playerId: player.id, crop });
        return { ok: true, crop };
      }
      case 'gather': {
        // Take a seat at the table while a feast cooks; the reset lands
        // when the meal is ready.
        const cooking = this.recipes
          .allProgress(this.now())
          .some((p) => p.cooking);
        if (!cooking) return { ok: false, code: 'no-feast' };
        this.feastGathered.add(player.id);
        return { ok: true };
      }
      case 'inviteDome': {
        // Open the door: the invitee may step inside from now on. The list
        // of permitted guests lives on the OWNER's record.
        const to = this.players.byId(Number(payload.toId));
        if (!to || to.id === player.id) return { ok: false, code: 'no-neighbor' };
        player.domeGuests = Array.isArray(player.domeGuests) ? player.domeGuests : [];
        if (!player.domeGuests.includes(to.id)) player.domeGuests.push(to.id);
        this.emit('notice', {
          key: 'notice.domeInvite',
          params: { who: player.nickname, name: to.nickname },
          text: `👋 ${player.nickname} invited ${to.nickname} to their dome — tap their dome to visit! 💛`,
        });
        this.persist?.appendAction({
          type: 'inviteDome',
          playerId: player.id,
          toId: to.id,
        });
        return { ok: true };
      }
      case 'domeEnter': {
        const owner = this.players.byId(Number(payload.ownerId));
        if (!owner) return { ok: false, code: 'no-neighbor' };
        if (owner.id === player.id || (owner.domeGuests || []).includes(player.id))
          return { ok: true, ownerId: owner.id };
        return { ok: false, code: 'not-invited' };
      }
      case 'leaveNote': {
        // A paper note pinned at a neighbor's garden. Small, kind, rare:
        // 140 characters, six per board, and a breath between visits.
        const target = this.players.byId(Number(payload.targetId));
        if (!target) return { ok: false, code: 'no-neighbor' };
        const text = String(payload.text ?? '').replace(/[\r\t]+/g, ' ').trim();
        if (!text) return { ok: false, code: 'note-empty' };
        if (text.length > 140) return { ok: false, code: 'note-too-long' };
        this.noteAt = this.noteAt || new Map();
        const last = this.noteAt.get(player.id) || 0;
        if (this.now() - last < 5000) return { ok: false, code: 'note-too-soon' };
        target.notes = Array.isArray(target.notes) ? target.notes : [];
        target.notes.unshift({
          by: player.id,
          byName: player.nickname,
          text,
          at: this.now(),
        });
        if (target.notes.length > 6) target.notes.length = 6;
        this.noteAt.set(player.id, this.now());
        this.emit('noteLeft', { targetId: target.id, authorName: player.nickname });
        this.persist?.appendAction({
          type: 'leaveNote',
          playerId: player.id,
          targetId: target.id,
        });
        return { ok: true };
      }
      case 'leaveGift': {
        // A gift left at the door: it waits in their basket until they
        // wander back in. Three at a time — the doorstep stays cozy.
        const toId = Number(payload.toId);
        if (!this.plots.has(toId)) return { ok: false, code: 'no-neighbor' };
        const { gift, count = 1 } = payload;
        if (!Number.isInteger(count) || count < 1 || count > 3)
          return { ok: false, code: 'bad-count' };
        const target = this.players.byId(toId);
        target.gifts = Array.isArray(target.gifts) ? target.gifts : [];
        if (target.gifts.length >= 3) return { ok: false, code: 'door-full' };
        const cons = this.consumeForGift(player, gift, count);
        if (!cons.ok) return cons;
        target.gifts.push({ fromId: player.id, fromName: player.nickname, gift, count, at: now });
        this.market.earn(player.id, 'gift', count);
        this.recordHelp(player.id, toId, count);
        this.persist?.appendAction({
          type: 'leaveGift',
          playerId: player.id,
          toId,
          gift,
          count,
        });
        return { ok: true };
      }
      case 'eatSoup': {
        // A bowl of feast leftovers, eaten straight from the basket.
        const inv = this.inventoryOf(player.id);
        if ((inv.soup || 0) < 1) return { ok: false, code: 'eat-no-soup' };
        inv.soup -= 1;
        const stats = this.statsOf(player.id);
        stats.hungry = Math.max(0, stats.hungry - 4);
        this.emit('inventory', { playerId: player.id, inventory: inv });
        this.emit('hungry', { playerId: player.id, hungry: stats.hungry });
        return { ok: true };
      }
      case 'setFlag': {
        // The flag above the dome: a palette color, a tiny base64 image,
        // or both cleared back to plain. Same photo budget as the dome.
        const plot = this.plotOf(player.id);
        if (!plot) return { ok: false, code: 'no-plot' };
        const { color, texture } = payload;
        plot.flag = plot.flag || {};
        if (color !== undefined) {
          if (color !== null && !DOME_COLORS.some((c) => c.hex === color))
            return { ok: false, code: 'bad-color' };
          plot.flag.color = color;
        }
        if (texture !== undefined) {
          if (texture !== null) {
            if (
              typeof texture !== 'string' ||
              !/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(texture)
            )
              return { ok: false, code: 'bad-image' };
            if (texture.length > MAX_DOME_TEXTURE_BYTES)
              return { ok: false, code: 'image-too-large' };
          }
          plot.flag.texture = texture;
        }
        this.emit('plotChanged', { plot });
        this.persist?.appendAction({ type: 'setFlag', playerId: player.id });
        return { ok: true };
      }
      case 'borrowBoat': {
        const boat = this.boats.find((b) => b.id === Number(payload.boatId));
        if (!boat) return { ok: false, code: 'no-boat' };
        if (boat.takenBy != null) return { ok: false, code: 'boat-taken' };
        const av = this.avatars.get(player.id);
        if (!av || Math.hypot(av.x - boat.x, av.z - boat.z) > 7)
          return { ok: false, code: 'boat-too-far' };
        boat.takenBy = player.id;
        this.emit('boatsChanged', { boats: this.boatsView() });
        return { ok: true };
      }
      case 'dockBoat': {
        const boat = this.boats.find((b) => b.takenBy === player.id);
        if (!boat) return { ok: false, code: 'not-riding' };
        boat.takenBy = null;
        boat.x = boat.homeX;
        boat.z = boat.homeZ;
        this.emit('boatsChanged', { boats: this.boatsView() });
        return { ok: true };
      }
      default:
        return { ok: false, code: 'unknown-kind' };
    }
  }

  /** The notes pinned at a neighbor's garden, newest first. */
  notesOf(playerId) {
    const p = this.players.byId(playerId);
    return Array.isArray(p?.notes) ? p.notes : [];
  }

  /**
   * Attach a photo texture to the player's dome. `dataUrl` must be a small
   * JPEG/PNG data URL (client downscales before upload). Stored on the plot
   * so every neighbor sees it.
   */
  setDomeTexture(player, dataUrl) {
    const plot = this.plotOf(player.id);
    if (!plot) return { ok: false, code: 'no-plot' };
    if (typeof dataUrl !== 'string') return { ok: false, code: 'bad-image' };
    if (!/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(dataUrl))
      return { ok: false, code: 'bad-image' };
    if (dataUrl.length > MAX_DOME_TEXTURE_BYTES) return { ok: false, code: 'image-too-large' };
    plot.dome = plot.dome || {};
    plot.dome.texture = dataUrl;
    this.emit('plotChanged', { plot });
    this.persist?.appendAction({ type: 'domeTexture', playerId: player.id });
    return { ok: true };
  }

  clearDomeTexture(player) {
    const plot = this.plotOf(player.id);
    if (!plot) return { ok: false, code: 'no-plot' };
    plot.dome = plot.dome || {};
    plot.dome.texture = null;
    this.emit('plotChanged', { plot });
    return { ok: true };
  }

  /** Full state for a newly joined client. */
  /** Friendly public summary of a player's story, for neighbor cards. */
  publicStats(playerId) {
    const s = this.statsOf(playerId);
    return {
      meals: (s.meals || []).length,
      harvests: Object.values(s.harvests || {}).reduce((a, b) => a + b, 0),
      donated: s.donated || 0,
      contributed: s.contributed || 0,
      fish: Object.values(s.fish || {}).reduce((a, b) => a + b, 0),
    };
  }

  welcome(player) {
    const now = this.now();
    return {
      you: {
        id: player.id,
        nickname: player.nickname,
        token: player.token,
        isAgent: player.isAgent,
        pronouns: player.pronouns || null,
        bodyColor: player.bodyColor || null,
        skinTone: player.skinTone || null,
        slug: player.slug || null,
        hasAccount: this.auth.hasAccount(player.id),
        stats: JSON.parse(JSON.stringify(this.statsOf(player.id))),
        inventory: this.inventoryOf(player.id),
        plot: this.plotOf(player.id),
        items: itemsSnapshot(this.itemsOf(player.id)),
      },
      shedStash: { ...this.shedStash },
      world: {
        commons: this.commons.snapshot(),
        recipes: this.recipes.allProgress(now),
        cookbook: this.recipes.cookbook,
      },
      plots: [...this.plots.values()],
      boats: this.boatsView(),
      roster: [...this.players.byToken.values()].map((p) => ({
        id: p.id,
        nickname: p.nickname,
        pronouns: p.pronouns || null,
      })),
      growthScale: getGrowthScale(),
      market: this.marketStateFor(player),
      players: [...this.avatars.entries()].map(([id, av]) => {
        const p = this.players.byId(id);
        return {
          id,
          nickname: p?.nickname || 'a neighbor',
          pronouns: p?.pronouns || null,
          bodyColor: p?.bodyColor || null,
          skinTone: p?.skinTone || null,
          stats: this.publicStats(id),
          notes: this.notesOf(id),
          x: av.x,
          z: av.z,
          rot: av.rot,
        };
      }),
    };
  }

  readyCells(playerId, now = this.now()) {
    const plot = this.plotOf(playerId);
    if (!plot) return [];
    return plot.cells
      .map((cell, i) => ({ cell, i }))
      .filter(({ cell }) => cell.crop && cellRemaining(cell, now) === 0)
      .map(({ i }) => i);
  }
}
