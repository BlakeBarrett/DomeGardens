import { EventEmitter } from 'node:events';
import {
  MARKET_PRICES,
  MARKET_CAPS,
  BUSHEL_EARN,
  stewardTier,
  isMarketCrop,
} from '../shared/market.js';
import { getRecipe } from '../shared/recipes.js';

// The Neighborhood Market: listings escrow crops, orders move bushels,
// delivery moves food. Everything is cancelable without blame, and bushels
// can only be earned by sharing (see BUSHEL_EARN). This is the cozy
// translation of the Clean Food Network's marketplace.

let nextListingId = 1;
let nextOrderId = 1;

export class Market extends EventEmitter {
  /**
   * @param {object} [opts]
   * @param {(playerId: number) => Record<string, number>} [opts.inventoryOf]
   *   Wiring for crop escrow: listings reserve crops from the producer's
   *   basket, unlisting returns them. Without it, listings are unescrowed
   *   (unit tests only — the real world always wires this).
   */
  constructor({ inventoryOf = null } = {}) {
    super();
    this.inventoryOf = inventoryOf;
    /** listingId -> { id, producerId, crop, count, price, createdAt } */
    this.listings = new Map();
    /** orderId -> { id, buyerId, producerId, listingId, crop, count, price,
     *  status: 'ordered'|'delivered'|'cancelled', createdAt, deliveredAt } */
    this.orders = new Map();
    /** playerId -> bushels */
    this.balances = new Map();
    /** playerId -> { pledged, pledgeAt, helps } */
    this.producers = new Map();
  }

  // --- balances & earning ---------------------------------------------------

  balance(playerId) {
    if (!this.balances.has(playerId)) this.balances.set(playerId, 0);
    return this.balances.get(playerId);
  }

  /** Award bushels for a sharing act. Returns the amount (0 if unknown act). */
  earn(playerId, act, units = 1) {
    const amounts = {
      donate: BUSHEL_EARN.donatePerUnit * units,
      gift: BUSHEL_EARN.giftPerUnit * units,
      helpWater: BUSHEL_EARN.helpWater,
      contribute: BUSHEL_EARN.contributePerUnit * units,
      feastShare: BUSHEL_EARN.feastShare,
      surplus: BUSHEL_EARN.surplusPerUnit * units,
    };
    const amount = amounts[act] || 0;
    if (amount > 0) {
      this.balances.set(playerId, this.balance(playerId) + amount);
      this.emit('bushels', { playerId, amount, act });
    }
    // Helping also grows the steward certificate (trust, not wealth).
    if (['donate', 'gift', 'helpWater', 'contribute', 'feastShare'].includes(act)) {
      const p = this.producer(playerId);
      p.helps += 1;
      this.emit('bushels', { playerId, amount: 0, act }); // nudge UI refresh
    }
    return amount;
  }

  spend(playerId, amount) {
    if (this.balance(playerId) < amount) return false;
    this.balances.set(playerId, this.balance(playerId) - amount);
    this.emit('bushels', { playerId, amount: -amount, act: 'spend' });
    return true;
  }

  grantWelcome(playerId) {
    if (!this.balances.has(playerId)) {
      this.balances.set(playerId, MARKET_CAPS.welcomeGrant);
      this.emit('bushels', { playerId, amount: MARKET_CAPS.welcomeGrant, act: 'welcome' });
    }
  }

  // --- producers --------------------------------------------------------------

  producer(playerId) {
    if (!this.producers.has(playerId)) {
      this.producers.set(playerId, { pledged: false, pledgeAt: null, helps: 0 });
    }
    return this.producers.get(playerId);
  }

  pledge(playerId) {
    const p = this.producer(playerId);
    if (p.pledged) return { ok: false, code: 'already-pledged' };
    p.pledged = true;
    p.pledgeAt = new Date().toISOString();
    this.emit('changed', {});
    return { ok: true };
  }

  certificate(playerId) {
    return stewardTier(this.producer(playerId).helps);
  }

  // --- listings ----------------------------------------------------------------

  list(playerId, crop, count) {
    const p = this.producer(playerId);
    if (!p.pledged) return { ok: false, code: 'not-a-producer' };
    if (!isMarketCrop(crop)) return { ok: false, code: 'bad-crop' };
    if (!Number.isInteger(count) || count < 1 || count > MARKET_CAPS.maxListingCount)
      return { ok: false, code: 'bad-count' };
    const mine = [...this.listings.values()].filter((l) => l.producerId === playerId);
    if (mine.length >= MARKET_CAPS.maxListingsPerProducer) return { ok: false, code: 'stall-full' };
    // Escrow: the crops leave the producer's basket until delivered (or
    // unlisted, which returns them). No food is ever created from nothing.
    if (this.inventoryOf) {
      const inv = this.inventoryOf(playerId);
      if ((inv[crop] || 0) < count) return { ok: false, code: 'not-enough' };
      inv[crop] -= count;
      this.emit('inventory', { playerId, inventory: inv });
    }
    const listing = {
      id: nextListingId++,
      producerId: playerId,
      crop,
      count,
      price: MARKET_PRICES[crop], // per unit — fair and fixed, no haggling
      createdAt: Date.now(),
    };
    this.listings.set(listing.id, listing);
    this.emit('changed', {});
    return { ok: true, listing };
  }

  unlist(playerId, listingId) {
    const l = this.listings.get(Number(listingId));
    if (!l) return { ok: false, code: 'no-listing' };
    if (l.producerId !== playerId) return { ok: false, code: 'not-yours' };
    this.listings.delete(l.id);
    // Escrowed crops come home.
    if (this.inventoryOf) {
      const inv = this.inventoryOf(playerId);
      inv[l.crop] = (inv[l.crop] || 0) + l.count;
      this.emit('inventory', { playerId, inventory: inv });
    }
    this.emit('changed', {});
    return { ok: true };
  }

  // --- orders --------------------------------------------------------------------

  order(playerId, listingId, qty = 1) {
    const l = this.listings.get(Number(listingId));
    if (!l) return { ok: false, code: 'no-listing' };
    if (l.producerId === playerId) return { ok: false, code: 'own-stall' };
    if (!Number.isInteger(qty) || qty < 1 || qty > l.count) return { ok: false, code: 'bad-qty' };
    const cost = l.price * qty;
    if (!this.spend(playerId, cost)) return { ok: false, code: 'not-enough-bushels' };
    const order = {
      id: nextOrderId++,
      buyerId: playerId,
      producerId: l.producerId,
      listingId: l.id,
      crop: l.crop,
      count: qty,
      price: cost,
      status: 'ordered',
      createdAt: Date.now(),
      deliveredAt: null,
    };
    this.orders.set(order.id, order);
    // The listing shrinks; when empty it closes.
    l.count -= qty;
    if (l.count <= 0) this.listings.delete(l.id);
    this.emit('changed', {});
    return { ok: true, order };
  }

  deliver(playerId, orderId) {
    const o = this.orders.get(Number(orderId));
    if (!o) return { ok: false, code: 'no-order' };
    if (o.producerId !== playerId) return { ok: false, code: 'not-yours' };
    if (o.status !== 'ordered') return { ok: false, code: 'not-orderable' };
    o.status = 'delivered';
    o.deliveredAt = Date.now();
    this.emit('delivered', { order: o });
    this.emit('changed', {});
    return { ok: true, order: o };
  }

  cancelOrder(playerId, orderId) {
    const o = this.orders.get(Number(orderId));
    if (!o) return { ok: false, code: 'no-order' };
    if (o.producerId !== playerId) return { ok: false, code: 'not-yours' };
    if (o.status !== 'ordered') return { ok: false, code: 'not-orderable' };
    o.status = 'cancelled';
    this.balances.set(o.buyerId, this.balance(o.buyerId) + o.price); // full refund, no blame
    this.emit('bushels', { playerId: o.buyerId, amount: o.price, act: 'refund' });
    // The ordered crops were still escrowed in the listing. Put the quantity
    // back — or reopen the listing if the order closed it — so cancelling
    // never makes food vanish (unlist() returns escrow the same way).
    const l = this.listings.get(o.listingId);
    if (l) l.count += o.count;
    else
      this.listings.set(o.listingId, {
        id: o.listingId,
        producerId: o.producerId,
        crop: o.crop,
        count: o.count,
        price: o.price / o.count, // per unit, as when the order was placed
        createdAt: Date.now(),
      });
    this.emit('changed', {});
    return { ok: true, order: o };
  }

  // --- per-player view -------------------------------------------------------------

  yourView(playerId, nicknameFor) {
    const orders = [...this.orders.values()].filter((o) => o.buyerId === playerId);
    const incoming = [...this.orders.values()].filter((o) => o.producerId === playerId);
    const myListings = [...this.listings.values()].filter((l) => l.producerId === playerId);
    const p = this.producer(playerId);
    return {
      bushels: this.balance(playerId),
      helps: p.helps,
      certificate: this.certificate(playerId),
      isProducer: p.pledged,
      orders: orders.map((o) => ({ ...o, producerName: nicknameFor(o.producerId) })),
      incoming: incoming.map((o) => ({ ...o, buyerName: nicknameFor(o.buyerId) })),
      myListings,
    };
  }

  publicView(nicknameFor) {
    return [...this.listings.values()].map((l) => ({
      id: l.id,
      crop: l.crop,
      count: l.count,
      price: l.price,
      producerId: l.producerId,
      producerName: nicknameFor(l.producerId),
      certificate: this.certificate(l.producerId),
    }));
  }

  // --- bulletin (the cozy stand-in for AI demand insights) --------------------------

  bulletin(recipes, commons) {
    const lines = [];
    const listed = {};
    for (const l of this.listings.values()) listed[l.crop] = (listed[l.crop] || 0) + l.count;
    // Hunger: the recipe whose biggest ingredient gap is least covered by the market.
    // Accepts recipe-board progress ({need}) or raw definitions ({count}).
    let hungriest = null;
    for (const r of recipes || []) {
      for (const ing of r.ingredients) {
        const need = ing.need ?? ing.count ?? 0;
        const gap = need - (listed[ing.crop] || 0);
        if (gap > 0 && (!hungriest || gap > hungriest.gap)) {
          hungriest = { crop: ing.crop, gap, recipeId: r.recipeId ?? r.id };
        }
      }
    }
    // Lines carry key+params for client translation; text is the English fallback.
    if (hungriest) {
      const name = getRecipe(hungriest.recipeId)?.name || hungriest.recipeId;
      lines.push({
        key: 'bulletin.hungry',
        params: { crop: hungriest.crop, recipeId: hungriest.recipeId, recipe: name },
        text: `📋 The neighborhood is hungry for ${hungriest.crop} — ${name} would love some. List surplus at your stall!`,
      });
    }
    // Plenty: a crop with lots listed.
    const plentiful = Object.entries(listed).sort((a, b) => b[1] - a[1])[0];
    if (plentiful && plentiful[1] >= 3) {
      lines.push({
        key: 'bulletin.plentiful',
        params: { crop: plentiful[0], n: plentiful[1] },
        text: `🧺 ${plentiful[0]} is plentiful right now (${plentiful[1]} at the stalls).`,
      });
    }
    // Commons insight: the shared pile reflects the neighborhood's generosity.
    const commonsTop = Object.entries(commons || {})
      .filter(([, n]) => n > 0)
      .sort((a, b) => b[1] - a[1])[0];
    if (commonsTop && commonsTop[1] >= 10) {
      lines.push({
        key: 'bulletin.commonsHeavy',
        params: { crop: commonsTop[0] },
        text: `🌾 The commons shelf is heavy with ${commonsTop[0]} — generous neighbors!`,
      });
    }
    if (!lines.length) {
      lines.push({
        key: 'bulletin.quiet',
        params: {},
        text: '🏪 The market is quiet — set up a stall and share this season’s surplus!',
      });
    }
    return lines;
  }

  // --- persistence --------------------------------------------------------------------

  snapshot() {
    return {
      listings: [...this.listings.entries()],
      orders: [...this.orders.values()],
      balances: [...this.balances.entries()],
      producers: [...this.producers.entries()],
      nextListingId,
      nextOrderId,
    };
  }

  load(saved) {
    if (!saved) return;
    this.listings = new Map(saved.listings || []);
    for (const o of saved.orders || []) this.orders.set(o.id, o);
    this.balances = new Map(saved.balances || []);
    this.producers = new Map(saved.producers || []);
    nextListingId = Math.max(nextListingId, saved.nextListingId || 1);
    nextOrderId = Math.max(nextOrderId, saved.nextOrderId || 1);
  }
}
