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
import { t, getLang, setLang, applyToDom, LANGS, content, recipeDesc } from './i18n.js';

const $ = (id) => document.getElementById(id);

// Localized content names (shared/ data stays English; the UI translates).
const cropName = (c) => content('crop', c, c);
const recipeName = (id, fallback) => content('recipe', id, fallback);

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
    this.authMode = 'signin'; // join-screen auth route: 'signin' | 'signup'
    this.shedStash = {}; // seeds neighbors stocked in the shed
    this.playerStats = new Map(); // id -> public story summary
    this.playerPronouns = new Map(); // id -> pronouns
    this.playerNotes = new Map(); // id -> notes pinned at their garden
    this.noteTarget = null; // whose garden the note sheet is aimed at
    this.neighborTarget = null; // id shown in the neighbor card
    this.dmPeer = null; // id of the current whisper
    this.dmLog = new Map(); // id -> [{ who: 'me'|'them', text }]
    this.pierSpot = null; // dock the pier panel is offering
    this.hunger = 0;

    this.bindJoin();
    this.bindSheets();
    this.bindActionBar();
    this.buildCropPicker();
    this.buildPalette();
    $('sheet-backdrop').addEventListener('click', () => this.closeAllSheets());
    applyToDom();
    document.documentElement.lang = getLang();
    // The cook bar ticks while the recipe book is open — in place, never a
    // full re-render: swapping DOM nodes mid-click eats button presses.
    this.cookTick = setInterval(() => {
      if (!$('recipe-panel').hidden) this.updateCookBars();
    }, 1000);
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

    // Distinct paths: Sign in (email only) vs Create account (name + email).
    $('choice-signin').addEventListener('click', () => this.showAuthMode('signin'));
    $('choice-signup').addEventListener('click', () => this.showAuthMode('signup'));
    $('auth-back').addEventListener('click', () => this.showGuestMode());
    const send = () => this.requestSignIn('signin-email', 'signin-nick', 'signin-status');
    $('signin-send').addEventListener('click', send);
    for (const id of ['signin-email', 'signin-nick']) {
      $(id).addEventListener('keydown', (e) => e.key === 'Enter' && send());
    }
    this.renderLangPickers();
  }

  showAuthMode(mode) {
    const signin = mode === 'signin';
    this.authMode = mode;
    $('join-guest-mode').hidden = true;
    $('join-auth-mode').hidden = false;
    $('auth-mode-title').textContent = t(signin ? 'join.signInTitle' : 'join.signUpTitle');
    $('auth-mode-hint').textContent = t(signin ? 'join.signInHint' : 'join.signUpHint');
    // Sign-up needs a name; sign-in uses the name the account already has.
    $('auth-nick-row').hidden = signin;
    $('signin-send').textContent = t(signin ? 'join.signInBtn' : 'join.signUpBtn');
    $('signin-status').textContent = '';
    (signin ? $('signin-email') : $('signin-nick')).focus();
  }

  showGuestMode() {
    $('join-auth-mode').hidden = true;
    $('join-guest-mode').hidden = false;
  }

  /** Language chips in the profile panel (the join card follows the browser). */
  renderLangPickers() {
    const el = $('profile-lang');
    if (!el) return;
    el.innerHTML = '';
    for (const l of LANGS) {
      const chip = document.createElement('button');
      const picked = getLang() === l.id;
      chip.className = 'pick-chip' + (picked ? ' picked' : '');
      chip.textContent = l.label;
      chip.setAttribute('aria-pressed', String(picked));
      chip.addEventListener('click', () => {
        setLang(l.id);
        document.documentElement.lang = l.id;
        this.renderLangPickers();
        // Dynamic panels translate at open time — re-render the open ones
        // so a language switch never leaves a half-English profile.
        if (this.me && this.openSheetEl?.id === 'profile-panel') {
          $('profile-identity').textContent =
            this.me.id != null
              ? t('profile.identity', { name: this.me.nickname, id: this.me.id })
              : '';
          this.renderProfile();
        }
      });
      el.appendChild(chip);
    }
  }

  async requestSignIn(emailId, nickId, statusId, mode = this.authMode || 'signup') {
    const email = $(emailId).value.trim();
    const nickEl = $(nickId);
    const nickname = nickEl && !nickEl.closest('[hidden]') ? nickEl.value.trim() : null;
    const status = $(statusId);
    if (!email) {
      status.textContent = t('auth.needEmail');
      return;
    }
    if (mode === 'signup' && nickEl && !nickEl.closest('[hidden]') && !nickname) {
      status.textContent = t('auth.nameNeeded');
      return;
    }
    status.textContent = t('auth.sending');
    const res = await this.h.onSignInRequest({ email, nickname, mode });
    if (res?.ok) {
      status.textContent = res.dev ? t('auth.sentDev') : t('auth.sent');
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
    this.helpAutoOpened = true;
    setTimeout(() => this.openSheet('help-panel'), 900);
    const hints = [
      t('toast.walkPad'),
      t('toast.lookAround'),
      t('toast.tapSquare'),
      t('toast.paintDome'),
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
  // Sheets are modal dialogs: focus moves in on open, Tab is trapped,
  // Escape closes, and focus returns to whatever opened them.
  bindSheets() {
    for (const sheet of document.querySelectorAll('.sheet')) {
      sheet.setAttribute('role', 'dialog');
      sheet.setAttribute('aria-modal', 'true');
    }
    for (const btn of document.querySelectorAll('.close-sheet')) {
      btn.addEventListener('click', () => this.closeSheet(btn.closest('.sheet')));
    }
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.openSheetEl) {
        e.preventDefault();
        this.closeSheet(this.openSheetEl);
        return;
      }
      if (e.key === 'Tab' && this.openSheetEl) this.trapTab(e);
    });
  }

  /** First sensible focus target inside a sheet (never the backdrop). */
  focusTarget(sheet) {
    return (
      sheet.querySelector('.close-sheet') ||
      sheet.querySelector('button, input, textarea, [tabindex]') ||
      sheet
    );
  }

  /** Keep Tab cycling inside the open sheet (WCAG 2.4.3). */
  trapTab(e) {
    const sheet = this.openSheetEl;
    const els = [
      ...sheet.querySelectorAll(
        'button, input, textarea, select, a[href], [tabindex]:not([tabindex="-1"])'
      ),
    ].filter((el) => !el.disabled && el.offsetParent !== null);
    if (!els.length) return;
    const first = els[0];
    const last = els[els.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  openSheet(id) {
    for (const s of document.querySelectorAll('.sheet')) s.hidden = true;
    const sheet = $(id);
    sheet.hidden = false;
    this.openSheetEl = sheet;
    this.opener = document.activeElement;
    this.focusTarget(sheet).focus();
    sheet.scrollTop = 0; // the focus jump used to leave the help mid-sentence
    this.refreshBackdrop();
  }

  /** Close one sheet and keep the backdrop in sync. */
  closeSheet(el) {
    if (!el) return;
    el.hidden = true;
    if (this.openSheetEl === el) this.openSheetEl = null;
    if (this.opener && document.contains(this.opener)) this.opener.focus();
    this.opener = null;
    this.refreshBackdrop();
    // The auto-help ends at "Let's garden!" — hand the first-timer one
    // thread to pull, then leave them alone.
    if (el.id === 'help-panel' && this.helpAutoOpened) {
      this.helpAutoOpened = false;
      this.toast(t('hint.firstThread'), 7000);
    }
  }

  closeAllSheets() {
    for (const s of document.querySelectorAll('.sheet')) s.hidden = true;
    this.openSheetEl = null;
    this.opener = null;
    this.refreshBackdrop();
  }

  /** The backdrop shows while any sheet is open; tapping it closes all. */
  refreshBackdrop() {
    const bd = $('sheet-backdrop');
    if (!bd) return;
    bd.hidden = ![...document.querySelectorAll('.sheet')].some((s) => !s.hidden);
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
      this.closeSheet($('pledge-panel'));
      this.renderMarket();
      this.openSheet('market-panel');
    });
    $('btn-paint').addEventListener('click', () => this.openSheet('paint-panel'));
    $('btn-help').addEventListener('click', () => this.openSheet('help-panel'));
    $('btn-feedback').addEventListener('click', () => this.openSheet('feedback-panel'));
    $('feedback-send').addEventListener('click', () => this.sendFeedback());
    $('btn-profile').addEventListener('click', () => this.openProfile(this.me || {}));
    $('profile-save').addEventListener('click', () => this.saveProfile());
    $('profile-signin').addEventListener('click', () =>
      this.requestSignIn(
        'profile-email',
        null,
        'profile-signin-status',
        this.me?.hasAccount ? 'signin' : 'signup'
      )
    );
    $('profile-slug-save').addEventListener('click', () => {
      const slug = $('profile-slug').value.trim();
      this.h.onInteract('setSlug', { slug });
    });
    $('profile-slug-copy').addEventListener('click', async () => {
      const slug = ($('profile-slug').value || this.me?.slug || '').trim();
      if (!slug) return this.toast(t('market.claimFirst'));
      const link = `${location.origin}/u/${slug}`;
      try {
        await navigator.clipboard.writeText(link);
        this.toast(t('market.copied'));
      } catch {
        this.toast(link);
      }
    });
    $('btn-recenter').addEventListener('click', () => this.h.onRecenter?.());
    $('btn-exit-dome').addEventListener('click', () => this.h.onExitDome?.());
    $('btn-dome-door').addEventListener('click', () => {
      const btn = $('btn-dome-door');
      const ownerId = Number(btn.dataset.owner);
      if (btn.dataset.mode === 'enter') this.h.onEnterDome?.(ownerId);
      else this.h.onRequestDome?.(ownerId);
    });
    // Neighbor card: share, invite, or whisper.
    $('neighbor-gift').addEventListener('click', () => {
      const id = this.neighborTarget;
      if (id == null) return;
      this.openGift(id, this.playerNames.get(id) || t('common.aNeighbor'));
    });
    $('neighbor-invite').addEventListener('click', () => {
      const id = this.neighborTarget;
      if (id == null) return;
      this.h.onInteract('inviteDome', { toId: id });
      this.closeSheet($('neighbor-panel'));
      this.toast(
        t('gift.invitedSent', { name: this.playerNames.get(id) || t('common.aNeighbor') })
      );
    });
    $('neighbor-whisper').addEventListener('click', () => {
      if (this.neighborTarget == null) return;
      this.openDm(
        this.neighborTarget,
        this.playerNames.get(this.neighborTarget) || t('common.aNeighbor')
      );
    });
    $('neighbor-note-leave').addEventListener('click', () => {
      if (this.neighborTarget == null) return;
      this.openNote(this.neighborTarget);
    });
    $('note-save').addEventListener('click', () => {
      const text = $('note-text').value.trim();
      if (!text) {
        this.toast(t('note.empty'));
        return;
      }
      const name = this.playerNames.get(this.noteTarget) || t('common.aNeighbor');
      this.h.onLeaveNote?.(this.noteTarget, text);
      $('note-text').value = '';
      this.closeSheet($('note-panel'));
      this.toast(t('note.left', { name }), 5000);
    });
    $('pier-cast').addEventListener('click', () => {
      this.closeSheet($('pier-panel'));
      this.h.onPierCast?.(this.pierSpot);
    });
    $('pier-feed').addEventListener('click', () => {
      this.h.onInteract('feedFish', {});
      this.closeSheet($('pier-panel'));
    });
    $('dm-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const text = $('dm-input').value.trim();
      if (!text || this.dmPeer == null) return;
      $('dm-input').value = '';
      this.h.onDm?.(this.dmPeer, text);
      this.noteDm(this.dmPeer, 'me', text);
    });
    $('photo-input').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) this.h.onPhotoDome?.(file);
      e.target.value = '';
    });
    $('btn-clear-texture').addEventListener('click', () => this.h.onClearDomeTexture?.());
    $('flag-photo-input')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) this.h.onFlagPhoto?.(file);
      e.target.value = '';
    });
    $('btn-clear-flag')?.addEventListener('click', () => this.h.onClearFlag?.());
    for (const btn of document.querySelectorAll('.emote')) {
      btn.addEventListener('click', () => this.h.onEmote(btn.dataset.emote));
    }
  }

  // --- dome paint palette + flag colors ---
  buildPalette() {
    const options = $('palette-options');
    options.innerHTML = '';
    for (const c of DOME_COLORS) {
      const btn = document.createElement('button');
      btn.className = 'crop-btn palette-btn';
      btn.innerHTML = `<span class="swatch" style="background:${c.hex}"></span>${content('domeColor', c.id, c.name)}`;
      btn.addEventListener('click', () => this.h.onPaintDome?.(c.hex));
      options.appendChild(btn);
    }
    const flags = $('flag-colors');
    if (flags) {
      flags.innerHTML = '';
      for (const c of DOME_COLORS) {
        const btn = document.createElement('button');
        btn.className = 'crop-btn palette-btn';
        btn.innerHTML = `<span class="swatch" style="background:${c.hex}"></span>`;
        btn.title = content('domeColor', c.id, c.name);
        btn.addEventListener('click', () => this.h.onSetFlag?.({ color: c.hex }));
        flags.appendChild(btn);
      }
    }
  }

  // --- inventory ---
  setItems(items) {
    this.items = items || { seeds: {}, tools: {} };
    this.renderInventoryBar();
    if (!$('shed-panel').hidden) this.renderShed();
    if (!$('crop-picker').hidden) this.buildCropPicker();
  }

  setShedStash(stash) {
    this.shedStash = stash || {};
    if (!$('shed-panel').hidden) this.renderShed();
  }

  /** The dome-door button: enter your own, visit one you were invited to. */
  setDomeDoor(desc) {
    const btn = $('btn-dome-door');
    if (!btn) return;
    if (!desc) {
      btn.hidden = true;
      return;
    }
    btn.hidden = false;
    btn.textContent =
      desc.mode === 'enter' ? t('hud.enterDome') : t('hud.visitDome', { name: desc.name });
    btn.dataset.owner = String(desc.ownerId);
    btn.dataset.mode = desc.mode;
  }

  /** The pier sheet: cast off, or feed the fish a seed. */
  openPier(spot) {
    this.pierSpot = spot;
    $('pier-cast').textContent = t('pier.cast');
    $('pier-feed').textContent = t('pier.feed');
    this.openSheet('pier-panel');
  }

  setHunger(n) {
    this.hunger = n;
    this.renderInventoryBar();
  }

  setPlayerStats(id, stats) {
    if (!stats) return;
    this.playerStats.set(id, stats);
    if (!$('neighbor-panel').hidden && this.neighborTarget === id) {
      this.openNeighbor(id, this.playerNames.get(id));
    }
  }

  setPlayerPronouns(id, pronouns) {
    this.playerPronouns.set(id, pronouns || '');
    if (!$('neighbor-panel').hidden && this.neighborTarget === id) {
      this.openNeighbor(id, this.playerNames.get(id));
    }
  }

  /** Tap a person: who they are, what they've grown, and how to reach them. */
  openNeighbor(id, name) {
    this.neighborTarget = id;
    const display = name || this.playerNames.get(id) || t('common.aNeighbor');
    $('neighbor-title').textContent = t('neighbor.title', { name: display });
    const pronouns = this.playerPronouns.get(id);
    $('neighbor-identity').textContent = pronouns ? pronouns : '';
    $('neighbor-identity').hidden = !pronouns;
    const s = this.playerStats.get(id) || {
      meals: 0,
      harvests: 0,
      donated: 0,
      contributed: 0,
      fish: 0,
    };
    $('neighbor-stats').innerHTML = `
      <span class="story-stat">${t('profile.feasts', { n: s.meals })}</span>
      <span class="story-stat">${t('profile.harvests', { n: s.harvests })}</span>
      <span class="story-stat">${t('profile.donated', { n: s.donated })}</span>
      <span class="story-stat">${t('profile.given', { n: s.contributed })}</span>
      <span class="story-stat">${t('profile.fish', { n: s.fish, rares: '' })}</span>`;
    $('neighbor-gift').textContent = t('neighbor.gift');
    $('neighbor-invite').textContent = t('neighbor.invite');
    $('neighbor-whisper').textContent = t('neighbor.whisper');
    $('neighbor-note-leave').textContent = t('neighbor.leaveNote');
    const esc = (v) =>
      String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const notes = this.playerNotes.get(id) || [];
    const board = $('neighbor-notes');
    board.hidden = notes.length === 0;
    board.innerHTML = notes
      .map(
        (n) =>
          `<div class="note-card"><span class="note-text">${esc(n.text)}</span>` +
          `<span class="note-by">— ${esc(n.byName || t('common.aNeighbor'))}</span></div>`
      )
      .join('');
    this.openSheet('neighbor-panel');
  }

  /** The paper sheet: leave a note at a neighbor's garden. */
  openNote(id) {
    this.noteTarget = id;
    const name = this.playerNames.get(id) || t('common.aNeighbor');
    $('note-title').textContent = t('note.title', { name });
    $('note-hint').textContent = t('note.hint');
    $('note-save').textContent = t('note.save');
    $('note-text').value = '';
    this.openSheet('note-panel');
    $('note-text').focus();
  }

  setPlayerNotes(id, notes) {
    this.playerNotes.set(id, Array.isArray(notes) ? notes : []);
    if (!$('neighbor-panel').hidden && this.neighborTarget === id) {
      this.openNeighbor(id, this.playerNames.get(id));
    }
  }

  /** Refresh cooking progress bars without touching anything else. */
  updateCookBars() {
    for (const bar of document.querySelectorAll('.cook-bar')) {
      const start = Number(bar.dataset.cookStart);
      const end = Number(bar.dataset.cookEnd);
      if (!start || !end) continue;
      const pct = Math.max(0, Math.min(100, ((Date.now() - start) / (end - start || 1)) * 100));
      const inner = bar.firstElementChild;
      if (inner) inner.style.width = `${pct.toFixed(1)}%`;
      const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      const lbl = bar.nextElementSibling;
      if (lbl && lbl.classList.contains('cook-left')) {
        lbl.textContent = t('recipes.cookingLeft', { s: left });
      }
    }
  }

  openDm(id, name) {
    this.dmPeer = id;
    $('dm-title').textContent = t('dm.title', { name: name || this.playerNames.get(id) });
    this.renderDm();
    this.openSheet('dm-panel');
    $('dm-input').focus();
  }

  renderDm() {
    const log = $('dm-log');
    log.innerHTML = '';
    for (const line of this.dmLog.get(this.dmPeer) || []) {
      const div = document.createElement('div');
      div.className = 'chat-line';
      div.textContent = line.who === 'me' ? `→ ${line.text}` : line.text;
      log.appendChild(div);
    }
    log.scrollTop = log.scrollHeight;
  }

  noteDm(peerId, who, text) {
    const list = this.dmLog.get(peerId) || [];
    list.push({ who, text });
    this.dmLog.set(peerId, list);
    if (!$('dm-panel').hidden && this.dmPeer === peerId) this.renderDm();
    else if (who === 'them') {
      this.toast(t('toast.dm', { name: this.playerNames.get(peerId) || t('common.aNeighbor') }), 5000);
    }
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
    // Three clusters — tools | seeds | basket — plus a tiny status row for
    // the two counters. A basket reads as a basket, not a ledger.
    const cluster = (id, title) => {
      const el = document.createElement('div');
      el.className = `inv-cluster inv-${id}`;
      el.title = title;
      bar.appendChild(el);
      return el;
    };
    const chip = (parent, text, cls = '') => {
      const el = document.createElement('span');
      el.className = `inv-chip ${cls}`.trim();
      el.textContent = text;
      parent.appendChild(el);
      return el;
    };

    // Status row: hungriness and bushels, each with a tooltip that says
    // what it means for you right now.
    const status = document.createElement('div');
    status.className = 'inv-status';
    bar.appendChild(status);
    const hunger = document.createElement('span');
    hunger.className = 'inv-chip hunger-chip';
    hunger.textContent = t('hud.hunger', { n: Math.floor(this.hunger || 0) });
    hunger.title = t('hud.hunger');
    status.appendChild(hunger);
    if (this.bushels > 0) {
      const b = chip(status, `🌾 ${this.bushels}`, 'bushel-chip');
      b.title = t('hud.bushelsHint');
    }

    const items = this.items || { seeds: {}, tools: {} };
    const tools = cluster('tools', t('inv.toolsHint'));
    let toolCount = 0;
    if ((items.tools?.can || 0) > 0) {
      chip(tools, t('inv.can'));
      toolCount++;
    }
    if ((items.tools?.shovel || 0) > 0) {
      chip(tools, t('inv.shovel'));
      toolCount++;
    }
    if (toolCount === 0) tools.remove();

    const seeds = cluster('seeds', t('inv.seedsHint'));
    let seedCount = 0;
    for (const crop of CROP_IDS) {
      const s = items.seeds?.[crop] || 0;
      if (s > 0) {
        chip(seeds, t('inv.seeds', { crop: cropName(crop), n: s }), 'seed-chip');
        seedCount++;
      }
    }
    if (seedCount === 0) seeds.remove();

    const basket = cluster('basket', t('inv.basketHint'));
    let basketCount = 0;
    for (const crop of CROP_IDS) {
      const n = this.inventory?.[crop] || 0;
      if (n <= 0) continue;
      const el = document.createElement('span');
      el.className = 'inv-chip';
      el.innerHTML = `<span class="swatch" style="display:inline-block;width:10px;height:10px;border-radius:3px;background:#${CROPS[crop].color.toString(16).padStart(6, '0')};margin-right:4px;"></span>${cropName(crop)} ×${n}`;
      basket.appendChild(el);
      basketCount++;
    }
    const fishN = this.inventory?.fish || 0;
    if (fishN > 0) {
      chip(basket, t('inv.fish', { n: fishN }));
      basketCount++;
    }
    const soupN = this.inventory?.soup || 0;
    if (soupN > 0) {
      const el = document.createElement('button');
      el.className = 'inv-chip soup-chip';
      el.textContent = t('inv.soup', { n: soupN });
      el.title = t('hud.soupHint');
      el.addEventListener('click', () => {
        this.h.onInteract('eatSoup');
        this.toast(t('toast.soupEaten'), 4000);
      });
      basket.appendChild(el);
      basketCount++;
    }
    if (basketCount === 0) chip(basket, t('inv.basketEmpty'));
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
        ${t('shed.cropSeeds', { crop: cropName(crop) })}
        <span class="count">${t('shed.youHold', { n: held })}</span>`;
      const btn = document.createElement('button');
      btn.textContent = left > 0 ? t('shed.take', { n: left }) : t('shed.restock');
      btn.disabled = left <= 0;
      btn.addEventListener('click', () => this.h.onInteract('shed', { item: `seed:${crop}` }));
      row.appendChild(btn);
      // Give surplus seeds back: the shed shelf others can take from.
      if (held > 0) {
        const give = document.createElement('button');
        give.className = 'takeback-btn';
        give.textContent = t('shed.donateBtn');
        give.addEventListener('click', () =>
          this.h.onInteract('shedDonate', { crop, count: 1 })
        );
        row.appendChild(give);
      }
      seedsEl.appendChild(row);
    }
    // The neighbor-stocked shelf: seeds given back, free for the taking.
    const stocked = CROP_IDS.filter((c) => (this.shedStash?.[c] || 0) > 0);
    for (const c of stocked) {
      const row = document.createElement('div');
      row.className = 'commons-row';
      row.innerHTML = `<span class="swatch" style="background:#${CROPS[c].color.toString(16).padStart(6, '0')}"></span>
        ${t('shed.stashRow', { crop: cropName(c), n: this.shedStash[c] })}`;
      const btn = document.createElement('button');
      btn.textContent = t('shed.takeStash');
      btn.addEventListener('click', () =>
        this.h.onInteract('shed', { item: `seed:${c}`, fromStash: true })
      );
      row.appendChild(btn);
      seedsEl.appendChild(row);
    }
    const toolsEl = $('shed-tools');
    toolsEl.innerHTML = '';
    for (const [tool, labelKey, icon] of [
      ['can', 'shed.toolCan', '🚿'],
      ['shovel', 'shed.toolShovel', '⛏️'],
    ]) {
      const held = items.tools?.[tool] || 0;
      const row = document.createElement('div');
      row.className = 'commons-row';
      row.innerHTML = `${icon} ${t(labelKey)} <span class="count">${held > 0 ? t('shed.youHave') : t('shed.noneYet')}</span>`;
      const btn = document.createElement('button');
      btn.textContent = held > 0 ? t('shed.borrowAnother') : t('shed.borrow');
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
      div.textContent = line?.key ? t(line.key, line.params || {}) : line?.text ?? line;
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
    const tierName = content('tier', you.certificate.id, you.certificate.name);
    el.innerHTML = `<span class="bushel-balance">${t('market.bushels', { n: you.bushels })}</span>
      <span class="steward-badge" title="${t('market.helpingActs', { n: you.helps })}">${you.certificate.badge} ${t('market.steward', { tier: tierName })}</span>`;
  }

  renderStall() {
    const you = this.market?.you;
    const el = $('market-stall');
    el.innerHTML = '';
    if (!you) return;
    if (!you.isProducer) {
      const btn = document.createElement('button');
      btn.className = 'market-pledge-btn';
      btn.textContent = t('market.pledgeBtn');
      btn.addEventListener('click', () => {
        const lines = $('pledge-lines');
        lines.innerHTML = '';
        for (const key of ['pledge.line1', 'pledge.line2', 'pledge.line3']) {
          const div = document.createElement('div');
          div.className = 'pledge-line';
          div.textContent = `🌱 ${t(key)}`;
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
      chip.innerHTML = `<span class="swatch" style="background:#${CROPS[crop].color.toString(16).padStart(6, '0')}"></span> ${cropName(crop)} (${held})`;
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
      const refresh = () => {
        label.textContent = t('market.wheatX', { n: qty, crop: cropName(chosen), price: qty * price });
      };
      refresh();
      const minus = document.createElement('button');
      minus.textContent = '−';
      const plus = document.createElement('button');
      plus.textContent = '+';
      const listBtn = document.createElement('button');
      listBtn.className = 'takeback-btn';
      listBtn.textContent = t('market.listBtn');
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
      hint.textContent = t('market.pickCrop');
      form.appendChild(hint);
    }
    el.appendChild(form);

    // My active listings
    if (you.myListings?.length) {
      const head = document.createElement('div');
      head.className = 'shed-heading';
      head.textContent = t('market.myListings');
      el.appendChild(head);
      for (const l of you.myListings) {
        const row = document.createElement('div');
        row.className = 'commons-row';
        row.innerHTML = `<span class="swatch" style="background:#${CROPS[l.crop].color.toString(16).padStart(6, '0')}"></span>
          ${t('market.row', { crop: cropName(l.crop), count: l.count, price: l.price })}`;
        const btn = document.createElement('button');
        btn.textContent = t('market.unlist');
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
      head.textContent = t('market.incoming');
      el.appendChild(head);
      for (const o of you.incoming) {
        const row = document.createElement('div');
        row.className = 'commons-row';
        // buyerName is player-controlled: textContent, never innerHTML.
        row.textContent = t('market.orderWants', {
          buyer: o.buyerName,
          count: o.count,
          crop: cropName(o.crop),
          price: o.price,
        });
        if (o.status === 'ordered') {
          const deliver = document.createElement('button');
          deliver.textContent = t('market.deliver');
          deliver.addEventListener('click', () =>
            this.h.onMarket?.({ action: 'deliver', orderId: o.id })
          );
          const cancel = document.createElement('button');
          cancel.textContent = t('market.cancelRefund');
          cancel.addEventListener('click', () =>
            this.h.onMarket?.({ action: 'cancelOrder', orderId: o.id })
          );
          row.append(deliver, cancel);
        } else {
          const tag = document.createElement('span');
          tag.className = 'count';
          tag.textContent = o.status === 'delivered' ? t('market.delivered') : t('market.cancelled');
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
      el.innerHTML = `<div class="dropoff-label">${t('market.stallsEmpty')}</div>`;
      return;
    }
    for (const l of listings) {
      const row = document.createElement('div');
      row.className = 'commons-row';
      // Player-controlled strings (producer name) go through textContent and
      // the title property — never innerHTML, or a nickname can inject markup.
      const swatch = document.createElement('span');
      swatch.className = 'swatch';
      swatch.style.background = `#${CROPS[l.crop].color.toString(16).padStart(6, '0')}`;
      row.appendChild(swatch);
      row.appendChild(
        document.createTextNode(
          t('market.row', { crop: cropName(l.crop), count: l.count, price: l.price })
        )
      );
      const count = document.createElement('span');
      count.className = 'count';
      count.title = l.producerName;
      count.textContent = `${l.certificate.badge} ${l.producerName}`;
      row.appendChild(count);
      const inCart = this.cart.get(l.id);
      const btn = document.createElement('button');
      btn.textContent = inCart ? t('market.inBasket', { n: inCart.qty }) : t('market.addToBasket');
      btn.addEventListener('click', () => this.addToBasket(l));
      row.appendChild(btn);
      el.appendChild(row);
    }
  }

  addToBasket(listing) {
    const existing = this.cart.get(listing.id);
    if (existing) {
      if (existing.qty >= listing.count) return this.toast(t('market.allTheyHave'));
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
    head.textContent = t('market.myBasket');
    el.appendChild(head);
    for (const [id, { listing, qty }] of this.cart) {
      total += listing.price * qty;
      const row = document.createElement('div');
      row.className = 'commons-row';
      row.innerHTML = t('market.basketRow', {
        crop: cropName(listing.crop),
        qty,
        price: listing.price * qty,
      });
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
    totalRow.innerHTML = `<b>${t('market.total', { n: total })}</b> <span class="count">${t('market.youHave', { n: you?.bushels ?? 0 })}</span>`;
    const orderBtn = document.createElement('button');
    orderBtn.textContent = t('market.placeOrder');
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
      el.innerHTML = `<div class="dropoff-label">${t('market.noOrders')}</div>`;
      return;
    }
    for (const o of orders) {
      const row = document.createElement('div');
      row.className = 'commons-row';
      const status =
        o.status === 'delivered'
          ? t('market.delivered')
          : o.status === 'cancelled'
            ? t('market.cancelled')
            : t('market.waiting');
      row.innerHTML = `${t('market.orderRow', {
        crop: cropName(o.crop),
        count: o.count,
        producer: o.producerName,
        price: o.price,
      })} <span class="count">${status}</span>`;
      el.appendChild(row);
    }
  }

  // --- gifting a neighbor ---
  openGift(targetId, targetName) {
    this.giftTargetId = targetId;
    this.giftTargetName = targetName;
    $('gift-title').textContent = t('gift.title', { name: targetName });
    this.renderGifts(targetId, targetName);
    this.openSheet('gift-panel');
  }

  renderGifts(targetId, targetName) {
    const list = $('gift-list');
    list.innerHTML = '';
    const items = this.items || { seeds: {}, tools: {} };
    let any = false;
    const doorBtn = (gift) => {
      const door = document.createElement('button');
      door.className = 'door-btn';
      door.textContent = t('gift.door');
      door.title = t('gift.doorHint');
      door.addEventListener('click', () => {
        this.h.onInteract('leaveGift', { toId: targetId, gift, count: 1 });
        this.toast(t('gift.doorLeft', { name: targetName }), 5000);
      });
      return door;
    };
    const soupN = this.inventory?.soup || 0;
    if (soupN > 0) {
      any = true;
      const row = document.createElement('div');
      row.className = 'commons-row';
      row.innerHTML = `🍲 ${cropName('soup')} ×${soupN}`;
      const btn = document.createElement('button');
      btn.textContent = t('gift.one');
      btn.addEventListener('click', () =>
        this.h.onInteract('gift', { toId: targetId, gift: { type: 'crop', crop: 'soup' }, count: 1 })
      );
      row.appendChild(btn);
      row.appendChild(doorBtn({ type: 'crop', crop: 'soup' }));
      list.appendChild(row);
    }
    for (const crop of CROP_IDS) {
      const n = this.inventory?.[crop] || 0;
      if (n > 0) {
        any = true;
        const row = document.createElement('div');
        row.className = 'commons-row';
        row.innerHTML = `<span class="swatch" style="background:#${CROPS[crop].color.toString(16).padStart(6, '0')}"></span>${cropName(crop)} ×${n}`;
        const btn = document.createElement('button');
        btn.textContent = t('gift.one');
        btn.addEventListener('click', () =>
          this.h.onInteract('gift', { toId: targetId, gift: { type: 'crop', crop }, count: 1 })
        );
        row.appendChild(btn);
        row.appendChild(doorBtn({ type: 'crop', crop }));
        list.appendChild(row);
      }
      const s = items.seeds?.[crop] || 0;
      if (s > 0) {
        any = true;
        const row = document.createElement('div');
        row.className = 'commons-row';
        row.innerHTML = t('inv.seeds', { crop: cropName(crop), n: s });
        const btn = document.createElement('button');
        btn.textContent = t('gift.oneSeed');
        btn.addEventListener('click', () =>
          this.h.onInteract('gift', {
            toId: targetId,
            gift: { type: 'seed', crop },
            count: 1,
          })
        );
        row.appendChild(btn);
        row.appendChild(doorBtn({ type: 'seed', crop }));
        list.appendChild(row);
      }
    }
    for (const [tool, labelKey, icon] of [
      ['can', 'shed.toolCan', '🚿'],
      ['shovel', 'shed.toolShovel', '⛏️'],
    ]) {
      const n = items.tools?.[tool] || 0;
      if (n > 0) {
        any = true;
        const row = document.createElement('div');
        row.className = 'commons-row';
        row.innerHTML = `${icon} ${t(labelKey)}`;
        const btn = document.createElement('button');
        btn.textContent = t('gift.tool');
        btn.addEventListener('click', () =>
          this.h.onInteract('gift', { toId: targetId, gift: { type: 'tool', tool }, count: 1 })
        );
        row.appendChild(btn);
        row.appendChild(doorBtn({ type: 'tool', tool }));
        list.appendChild(row);
      }
    }
    if (!any) {
      list.innerHTML = `<p class="hint">${t('gift.empty')}</p>`;
    }
    // Open the door: invite this neighbor inside your dome.
    const inviteRow = document.createElement('div');
    inviteRow.className = 'contribute-row';
    const inviteBtn = document.createElement('button');
    inviteBtn.textContent = t('gift.inviteDome');
    inviteBtn.addEventListener('click', () => {
      this.h.onInteract('inviteDome', { toId: targetId });
      this.closeSheet($('gift-panel'));
      this.toast(t('gift.invitedSent', { name: targetName }));
    });
    inviteRow.appendChild(inviteBtn);
    list.appendChild(inviteRow);
  }

  // --- crop picker ---
  buildCropPicker() {
    const options = $('crop-options');
    options.innerHTML = '';
    for (const id of CROP_IDS) {
      const crop = CROPS[id];
      const seeds = this.items?.seeds?.[id] || 0;
      const btn = document.createElement('button');
      btn.className = 'crop-btn' + (seeds > 0 ? '' : ' crop-btn-empty');
      const meta =
        seeds > 0
          ? `~${crop.growSeconds}s · 🌰 ×${seeds}`
          : `~${crop.growSeconds}s · ${t('crop.noSeeds')}`;
      btn.innerHTML = `<span class="swatch" style="background:#${crop.color.toString(16).padStart(6, '0')}"></span>${cropName(id)} <small>${meta}</small>`;
      btn.addEventListener('click', () => {
        if (this.pendingCell !== null && this.pendingCell !== undefined) {
          this.h.onInteract('plant', { cell: this.pendingCell, crop: id });
        }
        this.pendingCell = null;
        this.closeSheet($('crop-picker'));
      });
      options.appendChild(btn);
    }
  }

  pickCropForCell(cellIndex) {
    this.pendingCell = cellIndex;
    this.buildCropPicker(); // seed counts are current the moment you tap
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
          const color =
            ing.crop === 'fish'
              ? '#53b8c9'
              : `#${CROPS[ing.crop].color.toString(16).padStart(6, '0')}`;
          const given = mine[ing.crop] || 0;
          return `<div class="ingredient-row">
            <span class="swatch" style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${color}"></span>
            ${cropName(ing.crop)}
            <span class="bar"><span style="width:${pct}%"></span></span>
            ${ing.have}/${ing.need}${given > 0 ? ` <span class="you-gave">${t('recipes.youGave', { n: given })}</span>` : ''}
          </div>`;
        })
        .join('');
      const dots =
        prog.gardens >= recipe.minGardens
          ? t('recipes.everyGarden')
          : t('recipes.gardensIn', { n: prog.gardens, m: recipe.minGardens });
      card.innerHTML = `<h3>${recipeName(recipe.id, recipe.name)}</h3><p class="desc">${recipeDesc(recipe.id, recipe.description)}</p>${ingHtml}<div class="garden-dots">${dots}</div>`;

      // Drop-off summary + take-back: your food sits here visibly until the
      // cook starts, and you can always retrieve it beforehand.
      const myTotal = Object.values(mine).reduce((s, n) => s + n, 0);
      if (myTotal > 0 && !prog.cooking) {
        const dropRow = document.createElement('div');
        dropRow.className = 'contribute-row dropoff-row';
        const summary = Object.entries(mine)
          .map(([crop, n]) => `${n} ${cropName(crop)}`)
          .join(', ');
        const label = document.createElement('span');
        label.className = 'dropoff-label';
        label.textContent = t('recipes.youDropped', { items: summary });
        dropRow.appendChild(label);
        for (const [crop, n] of Object.entries(mine)) {
          const btn = document.createElement('button');
          btn.className = 'takeback-btn';
          btn.textContent = t('recipes.takeBack', { n, crop: cropName(crop) });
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
        btn.textContent = t('recipes.onStove');
        card.appendChild(btn);
        // Live progress: how much pot is left until it's ready.
        const start = prog.cooking.startedAt ?? Date.now();
        const end = prog.cooking.endsAt ?? start;
        const pct = Math.max(0, Math.min(100, ((Date.now() - start) / (end - start || 1)) * 100));
        const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
        const bar = document.createElement('div');
        bar.className = 'bar cook-bar';
        bar.dataset.cookStart = String(start);
        bar.dataset.cookEnd = String(end);
        bar.innerHTML = `<span style="width:${pct.toFixed(1)}%"></span>`;
        card.appendChild(bar);
        const lbl = document.createElement('div');
        lbl.className = 'dropoff-label cook-left';
        lbl.textContent = t('recipes.cookingLeft', { s: left });
        card.appendChild(lbl);
      } else if (prog.cookable) {
        const btn = document.createElement('button');
        btn.className = 'cook-btn cook-ready';
        btn.textContent = t('recipes.startFeast');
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
          btn.textContent = t('recipes.waitingGardens', {
            n: waiting,
            g: waiting > 1 ? 'gardens' : 'garden',
          });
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
          btn.textContent = t('recipes.give', { crop: cropName(ing.crop) });
          btn.addEventListener('click', () =>
            this.h.onInteract('contribute', { recipeId: prog.recipeId, crop: ing.crop, count: 1 })
          );
          row.appendChild(btn);
        }
        if (!any) {
          const hint = document.createElement('span');
          hint.className = 'dropoff-label';
          hint.textContent = myTotal > 0 ? '' : t('recipes.noIngredients');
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
        ${cropName(crop)}
        <span class="count">${t('commons.shared', { n: this.commons[crop] || 0, m: held })}</span>`;
      const btn = document.createElement('button');
      btn.textContent = t('commons.donate');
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
      list.innerHTML = `<p class="hint">${t('cookbook.empty')}</p>`;
      return;
    }
    for (const entry of this.cookbook) {
      const names = (entry.contributors || [])
        .map((id) => this.playerNames.get(id) || t('common.aNeighbor'))
        .join(', ');
      const div = document.createElement('div');
      div.className = 'cookbook-entry';
      div.innerHTML = `<div><b>✨ ${recipeName(entry.recipeId, entry.name)}</b><br><span class="who">${t('cookbook.cookedBy', { names: names || t('cookbook.neighborhood') })}</span></div>`;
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
      chip.textContent = p === '' ? t('common.none') : p;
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
    // Identity line: which character am I?
    $('profile-identity').textContent =
      me.id != null ? t('profile.identity', { name: me.nickname, id: me.id }) : '';
    this.renderAccountSection(me);
    this.renderStory(me);
    this.renderProfile();
    this.renderLangPickers();
    this.openSheet('profile-panel');
  }

  renderAccountSection(me) {
    const signedIn = !!me.hasAccount;
    $('account-signed-in').hidden = !signedIn;
    $('account-signed-out').hidden = signedIn;
    if (signedIn) {
      $('profile-slug').value = me.slug || '';
      // Claimed slugs are forever: the field locks, the button says so.
      const locked = !!me.slug;
      $('profile-slug').disabled = locked;
      $('profile-slug-save').disabled = locked;
      $('profile-slug-save').textContent = locked
        ? t('profile.claimed')
        : t('profile.claim');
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
      <span class="story-stat">${t('profile.feasts', { n: stats.meals.length })}</span>
      <span class="story-stat">${t('profile.harvests', { n: harvestTotal })}</span>
      <span class="story-stat">${t('profile.donated', { n: stats.donated })}</span>
      <span class="story-stat">${t('profile.given', { n: stats.contributed })}</span>
      <span class="story-stat">${t('profile.fish', { n: fishTotal, rares: rares ? t('profile.fishRares', { n: rares }) : '' })}</span>
      <span class="story-stat">${t('profile.hunger', { n: Math.floor(stats.hungry || 0) })}</span>`;
    $('story-meals').innerHTML = stats.meals.length
      ? stats.meals.map((m) => `<span class="story-chip">🍲 ${escapeText(m)}</span>`).join(' ')
      : `<span class="hint">${t('profile.noFeasts')}</span>`;
    const nameOf = (id) => this.playerNames.get(Number(id)) || t('common.aNeighbor');
    const topList = (ledger) =>
      Object.entries(ledger)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([id, n]) => `<li>${escapeText(nameOf(id))} <span class="story-n">×${n}</span></li>`)
        .join('');
    $('story-helped-by').innerHTML =
      topList(stats.helpedBy) || `<li class="hint">${t('profile.nobodyYet')}</li>`;
    $('story-helped').innerHTML =
      topList(stats.helped) || `<li class="hint">${t('profile.noHelpYet')}</li>`;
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
      this.toast(t('toast.noChange'));
      return;
    }
    this.h.onInteract('updateProfile', payload);
    this.toast(t('toast.lookGood'));
  }

  // --- feedback ---
  async sendFeedback() {
    const text = $('feedback-text').value.trim();
    if (!text) return this.toast(t('feedback.needText'));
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
        this.closeSheet($('feedback-panel'));
        this.toast(t('feedback.thanks'));
      } else {
        this.toast(t('feedback.err'));
      }
    } catch {
      this.toast(t('feedback.err'));
    } finally {
      btn.disabled = false;
    }
  }

  // --- toasts + feast ---
  toast(text, ms = 4000) {
    // Queue, don't overwrite: feast toasts arrive back-to-back (feast-ended,
    // soup hint, docks hint) and a single slot would erase the important one.
    this.toastQueue ??= [];
    this.toastQueue.push({ text, ms });
    if (!this.toastActive) this.nextToast();
  }

  nextToast() {
    const el = $('notice-toast');
    const next = this.toastQueue?.shift();
    if (!next) {
      this.toastActive = false;
      el.hidden = true;
      return;
    }
    this.toastActive = true;
    el.textContent = next.text;
    el.hidden = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.nextToast(), next.ms);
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
      const name = recipe ? recipeName(recipe.id, recipe.name) : t('common.theFeast');
      const who = startedBy ? `${startedBy} ` : '';
      banner.innerHTML = `🍲 <b>${escapeText(name)}</b> ${t('banner.cooking', { who })} <br><small>${left}s</small>`;
    };
    tick();
    this.feastTimer = setInterval(tick, 1000);
  }

  feastEnded(recipeId) {
    const recipe = RECIPES.find((r) => r.id === recipeId);
    const what = recipe ? recipeName(recipe.id, recipe.name) : t('common.theFeast');
    this.toast(t('notice.feastEnded', { what }));
    // Soup discoverability: the feast leaves bowls behind, but the soup row
    // only appeared inside a neighbor's gift panel. Say it where warmth peaks.
    if ((this.inventory?.soup || 0) > 0) this.toast(t('hint.saveBowl'), 7000);
    // TA-DA: the soup is ready. Confetti, banner, and a little joy.
    this.celebrate(t('celebrate.tada', { what }));
  }

  /** Celebratory confetti burst + bouncing banner. Pure delight, no stakes.
   *  Under prefers-reduced-motion the banner still shows — the confetti
   *  canvas (140 particles) is skipped entirely. */
  celebrate(text) {
    const banner = document.createElement('div');
    banner.className = 'tada-banner';
    banner.textContent = text;
    document.body.appendChild(banner);
    setTimeout(() => banner.remove(), 3400);

    const reduced =
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    const cv = document.createElement('canvas');
    cv.className = 'tada-confetti';
    cv.width = window.innerWidth;
    cv.height = window.innerHeight;
    document.body.appendChild(cv);
    const ctx = cv.getContext('2d');
    const colors = ['#2a9d8f', '#e9c46a', '#e76f51', '#69c9a8', '#f4a259', '#8ecae6'];
    const parts = Array.from({ length: 140 }, () => ({
      x: cv.width / 2 + (Math.random() - 0.5) * cv.width * 0.7,
      y: cv.height * 0.35 + (Math.random() - 0.5) * 80,
      vx: (Math.random() - 0.5) * 6,
      vy: -Math.random() * 7 - 2,
      s: 4 + Math.random() * 6,
      r: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.3,
      c: colors[Math.floor(Math.random() * colors.length)],
    }));
    const t0 = performance.now();
    const step = (now) => {
      const el = (now - t0) / 1000;
      ctx.clearRect(0, 0, cv.width, cv.height);
      for (const p of parts) {
        p.vy += 0.18;
        p.x += p.vx;
        p.y += p.vy;
        p.r += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.r);
        ctx.fillStyle = p.c;
        ctx.globalAlpha = Math.max(0, 1 - el / 2.8);
        ctx.fillRect(-p.s / 2, -p.s / 2, p.s, p.s * 0.6);
        ctx.restore();
      }
      if (el < 2.8) requestAnimationFrame(step);
      else cv.remove();
    };
    requestAnimationFrame(step);
  }
}
