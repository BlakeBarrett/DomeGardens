import { EventEmitter } from 'node:events';
import { PlayerStore } from './players.js';
import { Commons } from './commons.js';
import { RecipeBoard } from './recipes.js';
import {
  makePlot,
  plant,
  water,
  harvest,
  splitHarvest,
  emptyInventory,
  cellRemaining,
} from './garden.js';
import { MAX_SPEED, WORLD_RADIUS } from '../shared/protocol.js';
import { getGrowthScale } from './garden.js';

const PLOT_RING_RADIUS = 15;
const PLOT_RING_TWO = 23;
const MAX_PLOTS_PER_RING = 8;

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
    this.recipes = new RecipeBoard();
    /** id -> { x, z, rot, dx, dz } */
    this.avatars = new Map();
    /** playerId -> inventory {crop: count} */
    this.inventories = new Map();
    /** playerId -> plot */
    this.plots = new Map();
    this.joinedOrder = [];
  }

  load() {
    const snap = this.persist?.loadSnapshot();
    if (!snap) return;
    this.players.load(snap.players);
    this.commons.load(snap.commons);
    this.recipes.load(snap.recipes);
    for (const p of snap.plots || []) this.plots.set(p.ownerId, p);
    for (const [id, inv] of snap.inventories || []) this.inventories.set(Number(id), inv);
    for (const [id, av] of snap.avatars || []) this.avatars.set(Number(id), av);
    this.joinedOrder = snap.joinedOrder || [];
  }

  save() {
    this.persist?.saveSnapshot({
      players: this.players.snapshot(),
      commons: this.commons.snapshot(),
      recipes: this.recipes.snapshot(),
      plots: [...this.plots.values()],
      inventories: [...this.inventories.entries()],
      avatars: [...this.avatars.entries()],
      joinedOrder: this.joinedOrder,
    });
  }

  /** Join or rejoin. Returns { player, token, created, you }. */
  join({ token, nickname, isAgent = false }) {
    const { player, created } = this.players.identify(token, nickname);
    if (!player) return { error: 'nickname-required' };
    if (isAgent) player.isAgent = true;
    this.players.touch(player);

    if (created) {
      const slot = this.joinedOrder.length;
      const ring = slot < MAX_PLOTS_PER_RING ? PLOT_RING_RADIUS : PLOT_RING_TWO;
      const inRing = slot % MAX_PLOTS_PER_RING;
      const angle = (inRing / MAX_PLOTS_PER_RING) * Math.PI * 2 - Math.PI / 2;
      const x = Math.cos(angle) * ring;
      const z = Math.sin(angle) * ring;
      this.joinedOrder.push(player.id);
      this.plots.set(player.id, makePlot(player.id, x, z));
      this.inventories.set(player.id, emptyInventory());
    }
    // Ensure an avatar exists: new players spawn in front of their dome facing
    // the commons; returning players reappear where their plot is.
    if (!this.avatars.has(player.id)) {
      const plot = this.plots.get(player.id);
      const angle = Math.atan2(plot?.z || 1, plot?.x || 0.001);
      this.avatars.set(player.id, {
        x: (plot?.x || 0) * 0.82,
        z: (plot?.z || 0) * 0.82,
        rot: angle + Math.PI,
        dx: 0,
        dz: 0,
      });
    }
    this.persist?.appendAction({ type: 'join', playerId: player.id, nickname: player.nickname });
    return { player, created };
  }

  /** A connected client went away: remove their walking avatar (their plot,
   *  garden and contributions stay — the neighborhood remembers). */
  detach(playerId) {
    this.avatars.delete(playerId);
  }

  setDirection(playerId, dx, dz) {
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
        av.x += (av.dx / mag) * speed * dt;
        av.z += (av.dz / mag) * speed * dt;
        av.rot = Math.atan2(av.dx, av.dz);
      }
      // Soft boundary: nudge back inside rather than bouncing.
      const r = Math.hypot(av.x, av.z);
      if (r > WORLD_RADIUS) {
        av.x *= WORLD_RADIUS / r;
        av.z *= WORLD_RADIUS / r;
      }
    }
    for (const recipeId of this.recipes.finishCooks(now)) {
      this.emit('feastEnded', { recipeId });
    }
  }

  inventoryOf(playerId) {
    if (!this.inventories.has(playerId)) this.inventories.set(playerId, emptyInventory());
    return this.inventories.get(playerId);
  }

  plotOf(playerId) {
    return this.plots.get(playerId) || null;
  }

  /** Dispatch an interact message. Returns { ok, code?, ...extra } and emits events. */
  interact(player, kind, target, payload = {}) {
    const now = this.now();
    switch (kind) {
      case 'plant': {
        const plot = this.plotOf(player.id);
        if (!plot) return { ok: false, code: 'no-plot' };
        const res = plant(plot, target?.cell ?? payload.cell, payload.crop ?? target?.crop, now);
        if (res.ok) this.emit('plotChanged', { plot });
        return res;
      }
      case 'water': {
        const plot = this.plotOf(player.id);
        if (!plot) return { ok: false, code: 'no-plot' };
        const res = water(plot, target?.cell ?? payload.cell, now);
        if (res.ok) this.emit('plotChanged', { plot });
        return res;
      }
      case 'harvest': {
        const plot = this.plotOf(player.id);
        if (!plot) return { ok: false, code: 'no-plot' };
        const res = harvest(plot, target?.cell ?? payload.cell, now);
        if (res.ok) {
          const inv = this.inventoryOf(player.id);
          const split = splitHarvest(inv, res.crop, res.amount);
          if (split.toCommons > 0) {
            this.commons.donate(res.crop, split.toCommons);
            this.emit('commonsChanged', { commons: this.commons.snapshot() });
          }
          this.emit('inventory', { playerId: player.id, inventory: inv });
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
      case 'donate': {
        const inv = this.inventoryOf(player.id);
        const { crop, count } = payload;
        if ((inv[crop] || 0) < count) return { ok: false, code: 'not-enough' };
        inv[crop] -= count;
        this.commons.donate(crop, count);
        this.emit('inventory', { playerId: player.id, inventory: inv });
        this.emit('commonsChanged', { commons: this.commons.snapshot() });
        this.persist?.appendAction({ type: 'donate', playerId: player.id, crop, count });
        return { ok: true };
      }
      case 'gift': {
        const { toId, crop, count } = payload;
        const inv = this.inventoryOf(player.id);
        if ((inv[crop] || 0) < count) return { ok: false, code: 'not-enough' };
        if (!this.plots.has(Number(toId))) return { ok: false, code: 'no-neighbor' };
        inv[crop] -= count;
        const theirs = this.inventoryOf(Number(toId));
        theirs[crop] = (theirs[crop] || 0) + count;
        this.emit('inventory', { playerId: player.id, inventory: inv });
        this.emit('inventoryFor', { playerId: Number(toId), inventory: theirs });
        this.emit('notice', {
          text: `${player.nickname} shared ${count} ${crop} with a neighbor. 💛`,
        });
        return { ok: true };
      }
      case 'contribute': {
        const { recipeId, crop, count } = payload;
        const inv = this.inventoryOf(player.id);
        if ((inv[crop] || 0) < count) return { ok: false, code: 'not-enough' };
        const res = this.recipes.contribute(player.id, player.nickname, recipeId, crop, count);
        if (res.ok) {
          inv[crop] -= count;
          this.emit('inventory', { playerId: player.id, inventory: inv });
          this.emit('recipesChanged', { recipes: this.recipes.allProgress() });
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
      case 'cook': {
        const res = this.recipes.startCook(player.id, player.nickname, payload.recipeId, now);
        if (res.ok) {
          this.emit('feastStarted', {
            recipeId: payload.recipeId,
            endsAt: res.endsAt,
            startedBy: player.nickname,
          });
          this.persist?.appendAction({
            type: 'cook',
            playerId: player.id,
            recipeId: payload.recipeId,
          });
        }
        return res;
      }
      default:
        return { ok: false, code: 'unknown-kind' };
    }
  }

  /** Full state for a newly joined client. */
  welcome(player) {
    return {
      you: {
        id: player.id,
        nickname: player.nickname,
        token: player.token,
        isAgent: player.isAgent,
        inventory: this.inventoryOf(player.id),
        plot: this.plotOf(player.id),
      },
      world: {
        commons: this.commons.snapshot(),
        recipes: this.recipes.allProgress(),
        cookbook: this.recipes.cookbook,
      },
      plots: [...this.plots.values()],
      growthScale: getGrowthScale(),
      players: [...this.avatars.entries()].map(([id, av]) => ({
        id,
        nickname: this.players.byId(id)?.nickname || 'a neighbor',
        x: av.x,
        z: av.z,
        rot: av.rot,
      })),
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
