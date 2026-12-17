// HUD + panels: join flow, inventory, crop picker, recipe book, commons,
// cookbook, toasts, feast banner. All DOM lives here; main.js owns the 3D.

import { CROPS, CROP_IDS } from '../shared/crops.js';
import { RECIPES } from '../shared/recipes.js';
import {
  DOME_COLORS,
  DAILY_SEED_RATION,
  AVATAR_BODIES,
  AVATAR_SKINS,
  PRONOUN_CHOICES,
} from '../shared/protocol.js';
import { loadIdentity, saveIdentity } from './net.js';
import { HONOR_CODE } from '../shared/market.js';

const $ = (id) => document.getElementById(id);

const escapeText = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export class UI {
  constructor(handlers) {
    this.h = handlers; // { onJoin, onInteract, onEmote, onRecenter, onPaintDome, onPhotoDome, onClearDomeTexture }
    this.inventory = {};
    this.items = { seeds: {}, tools: {}, rationTaken: {} };
    this.recipes = [];
    this.commons = {};
    this.playerNames = new Map();
    this.toastTimer = null;
    this.giftTargetId = null;
    this.giftTargetName = '';
    this.meId = null;
    this.me = null;
    this.profileDraft = {};
    this.market = null; // { you, public, bulletin, prices }
    this.cart = new Map(); // listingId -> { listing, qty } (client-side basket)
    this.bushels = 0;

    this.bindJoin();
    this.bindSheets();
    this.bindActionBar();
    this.buildCropPicker();
    this.buildPalette();
  }

  // --- join ---
  bindJoin() {
    const { token, nickname } = loadIdentity();
    const input = $('nickname');
    if (nickname) input.value = nickname;
    const go = () => {
      const name = input.value.trim();
      if (!name) return input.focus();
      saveIdentity({ nickname: name });
      this.h.onJoin(name, token);
    };
    $('join-btn').addEventListener('click', go);
    input.addEventListener('keydown', (e) => e.key === 'Enter' && go());

    // Sign-in / create-account flow (magic link).
    $('signin-toggle').addEventListener('click', () => {
      const form = $('signin-form');
      form.hidden = !form.hidden;
      // A brand-new neighbor needs a name; returning ones may already have one.
      $('signin-nick-row').hidden = !!nickname;
    });
    $('signin-send').addEventListener('click', () =>
      this.requestSignIn('signin-email', 'signin-nick', 'signin-status')
    );
    $('signin-email').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.requestSignIn('signin-email', 'signin-nick', 'signin-status');
    });
  }

  async requestSignIn(emailId, nickId, statusId) {
    const email = $(emailId).value.trim();
    const nickEl = $(nickId);
    const nickname = nickEl && !nickEl.closest('[hidden]') ? nickEl.value.trim() : null;
    const status = $(statusId);
    if (!email) {
      status.textContent = 'Pop your email in first. 📮';
      return;
    }
    status.textContent = 'Sending…';
    const res = await this.h.onSignInRequest({ email, nickname });
    if (res?.ok) {
      status.textContent = res.dev
        ? 'Dev mode: the link is in the server log. (Set RESEND_API_KEY for real email.)'
        : 'Link sent! Check your inbox — it works once, for 15 minutes. 💌';
    } else {
      status.textContent = '';
    }
  }

  setMe(id) {
    this.meId = id;
  }

  showGame() {
    $('join-screen').hidden = true;
    $('hud').hidden = false;
    this.firstTimeOnboarding();
  }

  /** Gentle info prompts: the guide opens itself once, then a few short
   *  hints drift by. Never blocks play, never repeats. */
  firstTimeOnboarding() {
    if (localStorage.getItem('dg-onboarded')) return;
    localStorage.setItem('dg-onboarded', '1');
    setTimeout(() => this.openSheet('help-panel'), 900);
    const hints = [
      'Walk with the 🚶 pad (bottom-left), or WASD on a keyboard.',
      'Drag anywhere else to look around — 🧭 eases you home. 🎥',
      'Tap a garden square to plant, water, or harvest. 🌱',
      'Your dome flies the gold flag. Paint it with 🎨 Dome!',
    ];
    let i = 0;
    const next = () => {
      if (i >= hints.length) return;
      const delay = i === 0 ? 12_000 : 9_000;
      setTimeout(() => {
        this.toast(hints[i++], 6000);
        next();
      }, delay);
    };
    next();
  }

  // --- sheets ---
  bindSheets() {
    for (const btn of document.querySelectorAll('.close-sheet')) {
      btn.addEventListener('click', () => (btn.closest('.sheet').hidden = true));
    }
  }

  openSheet(id) {
    for (const s of document.querySelectorAll('.sheet')) s.hidden = true;
    $(id).hidden = false;
  }

  /** Open a sheet after refreshing its contents (tap-on-building path). */
  openSheetSafe(id, render) {
    render?.();
    this.openSheet(id);
  }

  bindActionBar() {
    $('btn-recipes').addEventListener('click', () => {
      this.renderRecipes();
      this.openSheet('recipe-panel');
    });
    $('btn-commons').addEventListener('click', () => {
      this.renderCommons();
      this.openSheet('commons-panel');
    });
    $('btn-cookbook').addEventListener('click', () => {
      this.renderCookbook();
      this.openSheet('cookbook-panel');
    });
    $('btn-shed').addEventListener('click', () => {
      this.renderShed();
      this.openSheet('shed-panel');
    });
    $('btn-market').addEventListener('click', () => {
      this.renderMarket();
      this.openSheet('market-panel');
    });
    $('pledge-btn').addEventListener('click', () => {
      this.h.onMarket?.({ action: 'pledge' });
      // Optimistic: the server confirms via marketState a moment later.
      if (this.market?.you) this.market.you.isProducer = true;
      $('pledge-panel').hidden = true;
      this.renderMarket();
      this.openSheet('market-panel');
    });
    $('btn-paint').addEventListener('click', () => this.openSheet('paint-panel'));
    $('btn-help').addEventListener('click', () => this.openSheet('help-panel'));
    $('btn-feedback').addEventListener('click', () => {
      for (const s of document.querySelectorAll('.sheet')) s.hidden = true;
      $('feedback-panel').hidden = false;
      $('feedback-text').focus();
    });
    $('feedback-send').addEventListener('click', () => this.sendFeedback());
    $('btn-profile').addEventListener('click', () => this.openProfile(this.me || {}));
    $('profile-save').addEventListener('click', () => this.saveProfile());
    $('profile-signin').addEventListener('click', () =>
      this.requestSignIn('profile-email', null, 'profile-signin-status')
    );
    $('profile-slug-save').addEventListener('click', () => {
      const slug = $('profile-slug').value.trim();
      this.h.onInteract('setSlug', { slug });
    });
    $('profile-slug-copy').addEventListener('click', async () => {
      const slug = ($('profile-slug').value || this.me?.slug || '').trim();
      if (!slug) return this.toast('Claim a slug first! 🌱');
      const link = `${location.origin}/u/${slug}`;
      try {
        await navigator.clipboard.writeText(link);
        this.toast('Profile link copied — go make a friend! 🔗');
      } catch {
        this.toast(link);
      }
    });
    $('btn-recenter').addEventListener('click', () => this.h.onRecenter?.());
    $('photo-input').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) this.h.onPhotoDome?.(file);
      e.target.value = '';
    });
    $('btn-clear-texture').addEventListener('click', () => this.h.onClearDomeTexture?.());
    for (const btn of document.querySelectorAll('.emote')) {
      btn.addEventListener('click', () => this.h.onEmote(btn.dataset.emote));
    }
  }

  // --- dome paint palette ---
  buildPalette() {
    const options = $('palette-options');
    options.innerHTML = '';
    for (const c of DOME_COLORS) {
      const btn = document.createElement('button');
      btn.className = 'crop-btn palette-btn';
      btn.innerHTML = `<span class="swatch" style="background:${c.hex}"></span>${c.name}`;
      btn.addEventListener('click', () => this.h.onPaintDome?.(c.hex));
      options.appendChild(btn);
    }
  }

  // --- inventory ---
  setItems(items) {
    this.items = items || { seeds: {}, tools: {} };
    this.renderInventoryBar();
    if (!$('shed-panel').hidden) this.renderShed();
  }

  setInventory(inv) {
    this.inventory = inv || {};
    this.renderInventoryBar();
    if (!$('shed-panel').hidden) this.renderShed();
    if (!$('gift-panel').hidden && this.giftTargetId) {
      this.renderGifts(this.giftTargetId, this.giftTargetName);
    }
  }

  renderInventoryBar() {
    const bar = $('inventory-bar');
    bar.innerHTML = '';
    // Bushels first: the market balance is always visible once you have any.
    if (this.bushels > 0) {
      const chip = document.createElement('span');
      chip.className = 'inv-chip bushel-chip';
      chip.textContent = `🌾 ${this.bushels}`;
      bar.appendChild(chip);
    }
    const items = this.items || { seeds: {}, tools: {} };
    for (const crop of CROP_IDS) {
      const s = items.seeds?.[crop] || 0;
      if (s > 0) {
        const chip = document.createElement('span');
        chip.className = 'inv-chip seed-chip';
        chip.textContent = `🌰 ${CROPS[crop].name} seeds ×${s}`;
        bar.appendChild(chip);
      }
    }
    if ((items.tools?.can || 0) > 0) {
      const chip = document.createElement('span');
      chip.className = 'inv-chip';
      chip.textContent = '🚿 can';
      bar.appendChild(chip);
    }
    if ((items.tools?.shovel || 0) > 0) {
      const chip = document.createElement('span');
      chip.className = 'inv-chip';
      chip.textContent = '⛏️ shovel';
      bar.appendChild(chip);
    }
    for (const crop of CROP_IDS) {
      const n = this.inventory?.[crop] || 0;
      if (n <= 0) continue;
      const chip = document.createElement('span');
      chip.className = 'inv-chip';
      chip.innerHTML = `<span class="swatch" style="display:inline-block;width:10px;height:10px;border-radius:3px;background:#${CROPS[crop].color.toString(16).padStart(6, '0')};margin-right:4px;"></span>${CROPS[crop].name} ×${n}`;
      bar.appendChild(chip);
    }
    if (!bar.children.length) {
      const chip = document.createElement('span');
      chip.className = 'inv-chip';
      chip.textContent = '🧺 basket empty — the shed has seeds!';
      bar.appendChild(chip);
    }
  }

  // --- shared shed ---
  renderShed() {
    const items = this.items || { seeds: {}, tools: {}, rationTaken: {} };
    const seedsEl = $('shed-seeds');
    seedsEl.innerHTML = '';
    for (const crop of CROP_IDS) {
      const held = items.seeds?.[crop] || 0;
      const taken = items.rationTaken?.[crop] || 0;
      const left = Math.max(0, DAILY_SEED_RATION - taken);
      const row = document.createElement('div');
      row.className = 'commons-row';
      row.innerHTML = `
        <span class="swatch" style="background:#${CROPS[crop].color.toString(16).padStart(6, '0')}"></span>
        ${CROPS[crop].name} seeds
        <span class="count">you hold ${held}</span>`;
      const btn = document.createElement('button');
      btn.textContent = left > 0 ? `Take (${left} left today)` : 'Ration restocks tomorrow';
      btn.disabled = left <= 0;
      btn.addEventListener('click', () => this.h.onInteract('shed', { item: `seed:${crop}` }));
      row.appendChild(btn);
      seedsEl.appendChild(row);
    }
    const toolsEl = $('shed-tools');
    toolsEl.innerHTML = '';
    for (const [tool, label, icon] of [
      ['can', 'Watering can', '🚿'],
      ['shovel', 'Shovel', '⛏️'],
    ]) {
      const held = items.tools?.[tool] || 0;
      const row = document.createElement('div');
      row.className = 'commons-row';
      row.innerHTML = `${icon} ${label} <span class="count">${held > 0 ? 'you have one 💛' : 'none yet'}</span>`;
      const btn = document.createElement('button');
      btn.textContent = held > 0 ? 'Borrow another' : 'Borrow (free, always)';
      btn.addEventListener('click', () => this.h.onInteract('shed', { item: `tool:${tool}` }));
      row.appendChild(btn);
      toolsEl.appendChild(row);
    }
  }

  // --- neighborhood market ---------------------------------------------------

  setMarket(state) {
    this.market = state;
    if (state?.you) this.bushels = state.you.bushels;
    this.renderInventoryBar();
    if (!$('market-panel').hidden) this.renderMarket();
  }

  setBushels(n) {
    this.bushels = n;
    this.renderInventoryBar();
    if (this.market?.you) this.market.you.bushels = n;
    if (!$('market-panel').hidden) this.renderMarketHeader();
  }

  renderMarket() {
    if (!this.market) return;
    this.renderMarketHeader();
    // Bulletin
    const bulletin = $('market-bulletin');
    bulletin.innerHTML = '';
    for (const line of this.market.bulletin || []) {
      const div = document.createElement('div');
      div.className = 'bulletin-line';
      div.textContent = line;
      bulletin.appendChild(div);
    }
    this.renderStall();
    this.renderListings();
    this.renderBasket();
    this.renderMyOrders();
  }

  renderMarketHeader() {
    const you = this.market?.you;
    const el = $('market-header');
    if (!you) {
      el.innerHTML = '';
      return;
    }
    el.innerHTML = `<span class="bushel-balance">🌾 ${you.bushels} bushels</span>
      <span class="steward-badge" title="${you.helps} helping acts">${you.certificate.badge} ${you.certificate.name} steward</span>`;
  }

  renderStall() {
    const you = this.market?.you;
    const el = $('market-stall');
    el.innerHTML = '';
    if (!you) return;
    if (!you.isProducer) {
      const btn = document.createElement('button');
      btn.className = 'market-pledge-btn';
      btn.textContent = '🏪 Set up my stall (take the pledge)';
      btn.addEventListener('click', () => {
        const lines = $('pledge-lines');
        lines.innerHTML = '';
        for (const line of HONOR_CODE) {
          const div = document.createElement('div');
          div.className = 'pledge-line';
          div.textContent = `🌱 ${line}`;
          lines.appendChild(div);
        }
        this.openSheet('pledge-panel');
      });
      el.appendChild(btn);
      return;
    }
    // List surplus: crop picker + quantity
    const form = document.createElement('div');
    form.className = 'market-list-form';
    const cropRow = document.createElement('div');
    cropRow.className = 'chip-row';
    let chosen = null;
    for (const crop of CROP_IDS) {
      const held = this.inventory?.[crop] || 0;
      const chip = document.createElement('button');
      chip.className = 'pick-chip' + (chosen === crop ? ' picked' : '');
      chip.innerHTML = `<span class="swatch" style="background:#${CROPS[crop].color.toString(16).padStart(6, '0')}"></span> ${CROPS[crop].name} (${held})`;
      chip.disabled = held < 1;
      chip.addEventListener('click', () => {
        chosen = crop;
        this.renderStall();
      });
      cropRow.appendChild(chip);
    }
    form.appendChild(cropRow);
    if (chosen) {
      const qtyRow = document.createElement('div');
      qtyRow.className = 'market-qty-row';
      const price = this.market.prices?.[chosen] || 0;
      let qty = 1;
      const label = document.createElement('span');
      label.textContent = `${qty} × ${CROPS[chosen].name} = ${qty * price} 🌾`;
      const refresh = () => {
        label.textContent = `${qty} × ${CROPS[chosen].name} = ${qty * price} 🌾`;
      };
      const minus = document.createElement('button');
      minus.textContent = '−';
      const plus = document.createElement('button');
      plus.textContent = '+';
      const listBtn = document.createElement('button');
      listBtn.className = 'takeback-btn';
      listBtn.textContent = 'List at my stall';
      listBtn.addEventListener('click', () => {
        this.h.onMarket?.({ action: 'list', crop: chosen, count: qty });
        chosen = null;
      });
      minus.addEventListener('click', () => {
        qty = Math.max(1, qty - 1);
        refresh();
      });
      plus.addEventListener('click', () => {
        qty = Math.min(20, qty + 1);
        refresh();
      });
      qtyRow.append(label, minus, plus, listBtn);
      form.appendChild(qtyRow);
    } else {
      const hint = document.createElement('div');
      hint.className = 'dropoff-label';
      hint.textContent = 'Pick a crop from your basket to list it.';
      form.appendChild(hint);
    }
    el.appendChild(form);

    // My active listings
    if (you.myListings?.length) {
      const head = document.createElement('div');
      head.className = 'shed-heading';
      head.textContent = 'My listings';
      el.appendChild(head);
      for (const l of you.myListings) {
        const row = document.createElement('div');
        row.className = 'commons-row';
        row.innerHTML = `<span class="swatch" style="background:#${CROPS[l.crop].color.toString(16).padStart(6, '0')}"></span>
          ${CROPS[l.crop].name} ×${l.count} — ${l.price} 🌾 each`;
        const btn = document.createElement('button');
        btn.textContent = 'Unlist';
        btn.addEventListener('click', () =>
          this.h.onMarket?.({ action: 'unlist', listingId: l.id })
        );
        row.appendChild(btn);
        el.appendChild(row);
      }
    }

    // Incoming orders (producer side)
    if (you.incoming?.length) {
      const head = document.createElement('div');
      head.className = 'shed-heading';
      head.textContent = 'Incoming orders';
      el.appendChild(head);
      for (const o of you.incoming) {
        const row = document.createElement('div');
        row.className = 'commons-row';
        row.innerHTML = `🧺 ${o.buyerName} wants ${o.count} ${o.crop} (${o.price} 🌾)`;
        if (o.status === 'ordered') {
          const deliver = document.createElement('button');
          deliver.textContent = 'Deliver 🚶';
          deliver.addEventListener('click', () =>
            this.h.onMarket?.({ action: 'deliver', orderId: o.id })
          );
          const cancel = document.createElement('button');
          cancel.textContent = 'Cancel + refund';
          cancel.addEventListener('click', () =>
            this.h.onMarket?.({ action: 'cancelOrder', orderId: o.id })
          );
          row.append(deliver, cancel);
        } else {
          const tag = document.createElement('span');
          tag.className = 'count';
          tag.textContent = o.status === 'delivered' ? 'delivered ✅' : 'cancelled ↩️';
          row.appendChild(tag);
        }
        el.appendChild(row);
      }
    }
  }

  renderListings() {
    const el = $('market-listings');
    el.innerHTML = '';
    const listings = (this.market?.public || []).filter((l) => l.producerId !== this.meId);
    if (!listings.length) {
      el.innerHTML =
        '<div class="dropoff-label">The stalls are empty right now — be the first!</div>';
      return;
    }
    for (const l of listings) {
      const row = document.createElement('div');
      row.className = 'commons-row';
      row.innerHTML = `<span class="swatch" style="background:#${CROPS[l.crop].color.toString(16).padStart(6, '0')}"></span>
        ${CROPS[l.crop].name} ×${l.count} — ${l.price} 🌾 each
        <span class="count" title="${l.producerName}">${l.certificate.badge} ${l.producerName}</span>`;
      const inCart = this.cart.get(l.id);
      const btn = document.createElement('button');
      btn.textContent = inCart ? `In basket (${inCart.qty})` : 'Add to basket';
      btn.addEventListener('click', () => this.addToBasket(l));
      row.appendChild(btn);
      el.appendChild(row);
    }
  }

  addToBasket(listing) {
    const existing = this.cart.get(listing.id);
    if (existing) {
      if (existing.qty >= listing.count) return this.toast('That is all they have!');
      existing.qty += 1;
    } else {
      this.cart.set(listing.id, { listing, qty: 1 });
    }
    this.renderListings();
    this.renderBasket();
  }

  renderBasket() {
    const el = $('market-basket');
    el.innerHTML = '';
    if (!this.cart.size) return;
    let total = 0;
    const head = document.createElement('div');
    head.className = 'shed-heading';
    head.textContent = 'My basket';
    el.appendChild(head);
    for (const [id, { listing, qty }] of this.cart) {
      total += listing.price * qty;
      const row = document.createElement('div');
      row.className = 'commons-row';
      row.innerHTML = `${CROPS[listing.crop].name} ×${qty} — ${listing.price * qty} 🌾`;
      const minus = document.createElement('button');
      minus.textContent = '−';
      minus.addEventListener('click', () => {
        if (qty <= 1) this.cart.delete(id);
        else this.cart.get(id).qty -= 1;
        this.renderListings();
        this.renderBasket();
      });
      row.appendChild(minus);
      el.appendChild(row);
    }
    const totalRow = document.createElement('div');
    totalRow.className = 'commons-row';
    const you = this.market?.you;
    totalRow.innerHTML = `<b>Total: ${total} 🌾</b> <span class="count">(you have ${you?.bushels ?? 0})</span>`;
    const orderBtn = document.createElement('button');
    orderBtn.textContent = 'Place order';
    orderBtn.disabled = total > (you?.bushels ?? 0);
    orderBtn.addEventListener('click', () => {
      for (const [id, { qty }] of this.cart) {
        this.h.onMarket?.({ action: 'order', listingId: id, qty });
      }
      this.cart.clear();
      this.renderListings();
      this.renderBasket();
    });
    totalRow.appendChild(orderBtn);
    el.appendChild(totalRow);
  }

  renderMyOrders() {
    const el = $('market-orders');
    el.innerHTML = '';
    const orders = this.market?.you?.orders || [];
    if (!orders.length) {
      el.innerHTML = '<div class="dropoff-label">No orders yet — the stalls await.</div>';
      return;
    }
    for (const o of orders) {
      const row = document.createElement('div');
      row.className = 'commons-row';
      const status =
        o.status === 'delivered'
          ? 'delivered ✅'
          : o.status === 'cancelled'
            ? 'refunded ↩️'
            : 'waiting for delivery…';
      row.innerHTML = `${CROPS[o.crop].name} ×${o.count} from ${o.producerName} — ${o.price} 🌾 <span class="count">${status}</span>`;
      el.appendChild(row);
    }
  }

  // --- gifting a neighbor ---
  openGift(targetId, targetName) {
    this.giftTargetId = targetId;
    this.giftTargetName = targetName;
    $('gift-title').textContent = `Share with ${targetName}`;
    this.renderGifts(targetId, targetName);
    this.openSheet('gift-panel');
  }

  renderGifts(targetId, targetName) {
    const list = $('gift-list');
    list.innerHTML = '';
    const items = this.items || { seeds: {}, tools: {} };
    let any = false;
    for (const crop of CROP_IDS) {
      const n = this.inventory?.[crop] || 0;
      if (n > 0) {
        any = true;
        const row = document.createElement('div');
        row.className = 'commons-row';
        row.innerHTML = `<span class="swatch" style="background:#${CROPS[crop].color.toString(16).padStart(6, '0')}"></span>${CROPS[crop].name} ×${n}`;
        const btn = document.createElement('button');
        btn.textContent = 'Gift 1';
        btn.addEventListener('click', () =>
          this.h.onInteract('gift', { toId: targetId, gift: { type: 'crop', crop }, count: 1 })
        );
        row.appendChild(btn);
        list.appendChild(row);
      }
      const s = items.seeds?.[crop] || 0;
      if (s > 0) {
        any = true;
        const row = document.createElement('div');
        row.className = 'commons-row';
        row.innerHTML = `🌰 ${CROPS[crop].name} seeds ×${s}`;
        const btn = document.createElement('button');
        btn.textContent = 'Gift 1 seed';
        btn.addEventListener('click', () =>
          this.h.onInteract('gift', {
            toId: targetId,
            gift: { type: 'seed', crop },
            count: 1,
          })
        );
        row.appendChild(btn);
        list.appendChild(row);
      }
    }
    for (const [tool, label, icon] of [
      ['can', 'Watering can', '🚿'],
      ['shovel', 'Shovel', '⛏️'],
    ]) {
      const n = items.tools?.[tool] || 0;
      if (n > 0) {
        any = true;
        const row = document.createElement('div');
        row.className = 'commons-row';
        row.innerHTML = `${icon} ${label}`;
        const btn = document.createElement('button');
        btn.textContent = 'Gift it';
        btn.addEventListener('click', () =>
          this.h.onInteract('gift', { toId: targetId, gift: { type: 'tool', tool }, count: 1 })
        );
        row.appendChild(btn);
        list.appendChild(row);
      }
    }
    if (!any) {
      list.innerHTML =
        '<p class="hint">Your basket and shed are empty right now — garden a little, then come back with something to share. 💛</p>';
    }
    void targetName;
  }

  // --- crop picker ---
  buildCropPicker() {
    const options = $('crop-options');
    options.innerHTML = '';
    for (const id of CROP_IDS) {
      const crop = CROPS[id];
      const btn = document.createElement('button');
      btn.className = 'crop-btn';
      btn.innerHTML = `<span class="swatch" style="background:#${crop.color.toString(16).padStart(6, '0')}"></span>${crop.name} <small>~${crop.growSeconds}s</small>`;
      btn.addEventListener('click', () => {
        if (this.pendingCell !== null && this.pendingCell !== undefined) {
          this.h.onInteract('plant', { cell: this.pendingCell, crop: id });
        }
        this.pendingCell = null;
        $('crop-picker').hidden = true;
      });
      options.appendChild(btn);
    }
  }

  pickCropForCell(cellIndex) {
    this.pendingCell = cellIndex;
    this.openSheet('crop-picker');
  }

  // --- recipes ---
  setRecipes(recipes) {
    this.recipes = recipes || [];
    if (!$('recipe-panel').hidden) this.renderRecipes();
  }

  renderRecipes() {
    const list = $('recipe-list');
    list.innerHTML = '';
    for (const prog of this.recipes) {
      const recipe = RECIPES.find((r) => r.id === prog.recipeId);
      if (!recipe) continue;
      const card = document.createElement('div');
      card.className = 'recipe-card' + (prog.cookable ? ' cookable' : '');
      // What *you* have dropped off for this recipe (visible until cooking).
      const mine = (prog.contributors || []).find((c) => c.id === this.meId)?.crops || {};
      const ingHtml = prog.ingredients
        .map((ing) => {
          const pct = Math.min(100, (ing.have / ing.need) * 100);
          const color = `#${CROPS[ing.crop].color.toString(16).padStart(6, '0')}`;
          const given = mine[ing.crop] || 0;
          return `<div class="ingredient-row">
            <span class="swatch" style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${color}"></span>
            ${CROPS[ing.crop].name}
            <span class="bar"><span style="width:${pct}%"></span></span>
            ${ing.have}/${ing.need}${given > 0 ? ` <span class="you-gave">(you: ${given})</span>` : ''}
          </div>`;
        })
        .join('');
      const dots =
        prog.gardens >= recipe.minGardens
          ? '🌱 every garden has contributed — thank you, neighbors!'
          : `🌱 ${prog.gardens} of ${recipe.minGardens} gardens in`;
      card.innerHTML = `<h3>${recipe.name}</h3><p class="desc">${recipe.description}</p>${ingHtml}<div class="garden-dots">${dots}</div>`;

      // Drop-off summary + take-back: your food sits here visibly until the
      // cook starts, and you can always retrieve it beforehand.
      const myTotal = Object.values(mine).reduce((s, n) => s + n, 0);
      if (myTotal > 0 && !prog.cooking) {
        const dropRow = document.createElement('div');
        dropRow.className = 'contribute-row dropoff-row';
        const summary = Object.entries(mine)
          .map(([crop, n]) => `${n} ${CROPS[crop].name}`)
          .join(', ');
        const label = document.createElement('span');
        label.className = 'dropoff-label';
        label.textContent = `🧺 you dropped off: ${summary}`;
        dropRow.appendChild(label);
        for (const [crop, n] of Object.entries(mine)) {
          const btn = document.createElement('button');
          btn.className = 'takeback-btn';
          btn.textContent = `Take back ${n} ${CROPS[crop].name}`;
          btn.addEventListener('click', () =>
            this.h.onInteract('withdraw', { recipeId: prog.recipeId, crop, count: n })
          );
          dropRow.appendChild(btn);
        }
        card.appendChild(dropRow);
      }

      if (prog.cooking) {
        const btn = document.createElement('button');
        btn.className = 'cook-btn';
        btn.textContent = 'On the stove… gather at the table! 🍲';
        card.appendChild(btn);
      } else if (prog.cookable) {
        const btn = document.createElement('button');
        btn.className = 'cook-btn cook-ready';
        btn.textContent = 'Start the feast! 🎉';
        btn.addEventListener('click', () => this.h.onInteract('cook', { recipeId: prog.recipeId }));
        card.appendChild(btn);
      } else {
        // Ingredients complete but waiting on more gardens: say so explicitly,
        // with a disabled button, so it never looks like the cook option is missing.
        const ingredientsMet = prog.ingredients.every((i) => i.have >= i.need);
        const effectiveMin = prog.effectiveMinGardens ?? prog.minGardens;
        if (ingredientsMet && prog.gardens < effectiveMin) {
          const waiting = effectiveMin - prog.gardens;
          const btn = document.createElement('button');
          btn.className = 'cook-btn cook-waiting';
          btn.disabled = true;
          btn.textContent = `Almost! Waiting for ${waiting} more garden${waiting > 1 ? 's' : ''} to drop off ingredients… (a neighbor or bot will catch up soon)`;
          card.appendChild(btn);
        }
        // Contribute buttons for crops the player holds and the recipe needs.
        const row = document.createElement('div');
        row.className = 'contribute-row';
        let any = false;
        for (const ing of prog.ingredients) {
          const held = this.inventory[ing.crop] || 0;
          if (held <= 0) continue;
          any = true;
          const btn = document.createElement('button');
          btn.textContent = `Give 1 ${CROPS[ing.crop].name}`;
          btn.addEventListener('click', () =>
            this.h.onInteract('contribute', { recipeId: prog.recipeId, crop: ing.crop, count: 1 })
          );
          row.appendChild(btn);
        }
        if (!any) {
          const hint = document.createElement('span');
          hint.className = 'dropoff-label';
          hint.textContent = myTotal > 0 ? '' : 'Harvest or visit the shed 🛖 for ingredients.';
          row.appendChild(hint);
        }
        if (row.children.length) card.appendChild(row);
      }
      list.appendChild(card);
    }
  }

  // --- commons ---
  setCommons(commons) {
    this.commons = commons || {};
    if (!$('commons-panel').hidden) this.renderCommons();
  }

  renderCommons() {
    const list = $('commons-list');
    list.innerHTML = '';
    for (const crop of CROP_IDS) {
      const row = document.createElement('div');
      row.className = 'commons-row';
      const held = this.inventory[crop] || 0;
      row.innerHTML = `
        <span class="swatch" style="background:#${CROPS[crop].color.toString(16).padStart(6, '0')}"></span>
        ${CROPS[crop].name}
        <span class="count">🧺 ${this.commons[crop] || 0} shared · you hold ${held}</span>`;
      const btn = document.createElement('button');
      btn.textContent = 'Donate 1';
      btn.disabled = held < 1;
      btn.addEventListener('click', () => this.h.onInteract('donate', { crop, count: 1 }));
      row.appendChild(btn);
      list.appendChild(row);
    }
  }

  // --- cookbook ---
  setCookbook(cookbook) {
    this.cookbook = cookbook || [];
    if (!$('cookbook-panel').hidden) this.renderCookbook();
  }

  renderCookbook() {
    const list = $('cookbook-list');
    list.innerHTML = '';
    if (!this.cookbook.length) {
      list.innerHTML =
        '<p class="hint">Nothing cooked together yet — the first feast is waiting.</p>';
      return;
    }
    for (const entry of this.cookbook) {
      const names = (entry.contributors || [])
        .map((id) => this.playerNames.get(id) || 'a neighbor')
        .join(', ');
      const div = document.createElement('div');
      div.className = 'cookbook-entry';
      div.innerHTML = `<div><b>✨ ${entry.name}</b><br><span class="who">cooked together by ${names || 'the neighborhood'}</span></div>`;
      list.appendChild(div);
    }
  }

  // --- profile ---
  renderProfile() {
    const me = this.me || {};
    $('profile-name').value = me.nickname || '';
    // Pronoun chips — highlight from the *draft* so taps give instant feedback
    // (reading `me.pronouns` here meant the highlight never moved on click).
    const draftPronouns = this.profileDraft?.pronouns ?? me.pronouns ?? '';
    const pronounsEl = $('pronoun-options');
    pronounsEl.innerHTML = '';
    for (const p of PRONOUN_CHOICES) {
      const chip = document.createElement('button');
      chip.className = 'pick-chip' + (draftPronouns === p ? ' picked' : '');
      chip.textContent = p === '' ? 'none' : p;
      chip.addEventListener('click', () => {
        this.profileDraft.pronouns = p;
        this.renderProfile();
      });
      pronounsEl.appendChild(chip);
    }
    // Body + skin swatches
    for (const [elId, palette, key] of [
      ['body-options', AVATAR_BODIES, 'bodyColor'],
      ['skin-options', AVATAR_SKINS, 'skinTone'],
    ]) {
      const el = $(elId);
      el.innerHTML = '';
      for (const c of palette) {
        const chip = document.createElement('button');
        chip.className =
          'pick-chip swatch-chip' + (this.profileDraft?.[key] === c.hex ? ' picked' : '');
        chip.innerHTML = `<span class="swatch" style="background:${c.hex}"></span>`;
        chip.title = c.name;
        chip.addEventListener('click', () => {
          this.profileDraft[key] = c.hex;
          this.renderProfile();
        });
        el.appendChild(chip);
      }
    }
  }

  openProfile(me) {
    this.me = me;
    this.profileDraft = {
      nickname: me.nickname,
      pronouns: me.pronouns || '',
      bodyColor: me.bodyColor || null,
      skinTone: me.skinTone || null,
    };
    // Identity line: which character am I? (Helps when "Grace 2" appears.)
    $('profile-identity').textContent =
      me.id != null ? `You are ${me.nickname} · neighbor #${me.id}` : '';
    this.renderAccountSection(me);
    this.renderStory(me);
    this.renderProfile();
    this.openSheet('profile-panel');
  }

  renderAccountSection(me) {
    const signedIn = !!me.hasAccount;
    $('account-signed-in').hidden = !signedIn;
    $('account-signed-out').hidden = signedIn;
    if (signedIn) {
      $('profile-slug').value = me.slug || '';
    }
  }

  renderStory(me) {
    const stats = me.stats || {
      meals: [],
      harvests: {},
      donated: 0,
      contributed: 0,
      helped: {},
      helpedBy: {},
    };
    const harvestTotal = Object.values(stats.harvests).reduce((a, b) => a + b, 0);
    const fish = stats.fish || {};
    const fishTotal = Object.values(fish).reduce((a, b) => a + b, 0);
    const rares = Object.entries(fish)
      .filter(([id]) => ['trout', 'catfish', 'koi', 'boot'].includes(id))
      .reduce((a, [, n]) => a + n, 0);
    $('story-stats').innerHTML = `
      <span class="story-stat">🍲 ${stats.meals.length} feasts</span>
      <span class="story-stat">🌾 ${harvestTotal} harvests</span>
      <span class="story-stat">🧺 ${stats.donated} donated</span>
      <span class="story-stat">📖 ${stats.contributed} ingredients given</span>
      <span class="story-stat">🎣 ${fishTotal} fish${rares ? ` (${rares} rare)` : ''}</span>`;
    $('story-meals').innerHTML = stats.meals.length
      ? stats.meals.map((m) => `<span class="story-chip">🍲 ${escapeText(m)}</span>`).join(' ')
      : '<span class="hint">No feasts yet — the kitchen is warm and waiting.</span>';
    const nameOf = (id) => this.playerNames.get(Number(id)) || 'a neighbor';
    const topList = (ledger) =>
      Object.entries(ledger)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([id, n]) => `<li>${escapeText(nameOf(id))} <span class="story-n">×${n}</span></li>`)
        .join('');
    $('story-helped-by').innerHTML =
      topList(stats.helpedBy) || '<li class="hint">Nobody yet — everyone starts somewhere. 💛</li>';
    $('story-helped').innerHTML =
      topList(stats.helped) || '<li class="hint">No gifts or garden visits yet.</li>';
  }

  saveProfile() {
    const draft = this.profileDraft;
    const payload = {};
    const name = $('profile-name').value.trim();
    if (name && name !== this.me?.nickname) payload.nickname = name;
    if ((draft.pronouns || '') !== (this.me?.pronouns || ''))
      payload.pronouns = draft.pronouns || null;
    if (draft.bodyColor !== (this.me?.bodyColor || null)) payload.bodyColor = draft.bodyColor;
    if (draft.skinTone !== (this.me?.skinTone || null)) payload.skinTone = draft.skinTone;
    if (!Object.keys(payload).length) {
      this.toast('Nothing changed — your look is already you. 💛');
      return;
    }
    this.h.onInteract('updateProfile', payload);
    this.toast('Looking good! ✨');
  }

  // --- feedback ---
  async sendFeedback() {
    const text = $('feedback-text').value.trim();
    if (!text) return this.toast('Write a little note first! 💌');
    const btn = $('feedback-send');
    btn.disabled = true;
    try {
      const token = localStorage.getItem('dg-token');
      const r = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, token }),
      });
      if (r.ok) {
        $('feedback-text').value = '';
        $('feedback-panel').hidden = true;
        this.toast('Thank you — the neighborhood read your note. 💌');
      } else {
        this.toast('Hmm, the note did not send. Try again?');
      }
    } catch {
      this.toast('Hmm, the note did not send. Try again?');
    } finally {
      btn.disabled = false;
    }
  }

  // --- toasts + feast ---
  toast(text, ms = 4000) {
    const el = $('notice-toast');
    el.textContent = text;
    el.hidden = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => (el.hidden = true), ms);
  }

  feastStarted(recipeId, endsAt, startedBy) {
    const recipe = RECIPES.find((r) => r.id === recipeId);
    const banner = $('feast-banner');
    banner.hidden = false;
    const tick = () => {
      const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
      if (endsAt - Date.now() <= 0) {
        banner.hidden = true;
        clearInterval(this.feastTimer);
        return;
      }
      banner.innerHTML = `🍲 <b>${recipe ? recipe.name : 'A feast'}</b> is cooking — ${startedBy ? startedBy + ' started it. ' : ''}gather at the picnic table! <br><small>${left}s</small>`;
    };
    tick();
    this.feastTimer = setInterval(tick, 1000);
  }

  feastEnded(recipeId) {
    const recipe = RECIPES.find((r) => r.id === recipeId);
    this.toast(`✨ ${recipe ? recipe.name : 'The feast'} is in the neighborhood cookbook!`);
  }
}
