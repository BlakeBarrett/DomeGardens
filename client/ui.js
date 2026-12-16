// HUD + panels: join flow, inventory, crop picker, recipe book, commons,
// cookbook, toasts, feast banner. All DOM lives here; main.js owns the 3D.

import { CROPS, CROP_IDS } from '../shared/crops.js';
import { RECIPES } from '../shared/recipes.js';
import { loadIdentity, saveIdentity } from './net.js';

const $ = (id) => document.getElementById(id);

export class UI {
  constructor(handlers) {
    this.h = handlers; // { onJoin, onInteract, onEmote }
    this.inventory = {};
    this.recipes = [];
    this.commons = {};
    this.playerNames = new Map();
    this.toastTimer = null;

    this.bindJoin();
    this.bindSheets();
    this.bindActionBar();
    this.buildCropPicker();
  }

  // --- join ---
  bindJoin() {
    const { token, nickname } = loadIdentity();
    const input = $('nickname');
    if (nickname) input.value = nickname;
    const go = () => {
      const name = input.value.trim();
      if (!name) return input.focus();
      saveIdentity(null, name);
      this.h.onJoin(name, token);
    };
    $('join-btn').addEventListener('click', go);
    input.addEventListener('keydown', (e) => e.key === 'Enter' && go());
  }

  showGame() {
    $('join-screen').hidden = true;
    $('hud').hidden = false;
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
    for (const btn of document.querySelectorAll('.emote')) {
      btn.addEventListener('click', () => this.h.onEmote(btn.dataset.emote));
    }
  }

  // --- inventory ---
  setInventory(inv) {
    this.inventory = inv || {};
    const bar = $('inventory-bar');
    bar.innerHTML = '';
    for (const crop of CROP_IDS) {
      const n = this.inventory[crop] || 0;
      if (n <= 0) continue;
      const chip = document.createElement('span');
      chip.className = 'inv-chip';
      chip.innerHTML = `<span class="swatch" style="display:inline-block;width:10px;height:10px;border-radius:3px;background:#${CROPS[crop].color.toString(16).padStart(6, '0')};margin-right:4px;"></span>${CROPS[crop].name} ×${n}`;
      bar.appendChild(chip);
    }
    if (!bar.children.length) {
      const chip = document.createElement('span');
      chip.className = 'inv-chip';
      chip.textContent = '🧺 basket empty — harvest something!';
      bar.appendChild(chip);
    }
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
      const ingHtml = prog.ingredients
        .map((ing) => {
          const pct = Math.min(100, (ing.have / ing.need) * 100);
          const color = `#${CROPS[ing.crop].color.toString(16).padStart(6, '0')}`;
          return `<div class="ingredient-row">
            <span class="swatch" style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${color}"></span>
            ${CROPS[ing.crop].name}
            <span class="bar"><span style="width:${pct}%"></span></span>
            ${ing.have}/${ing.need}
          </div>`;
        })
        .join('');
      const dots =
        prog.gardens >= recipe.minGardens
          ? '🌱 every garden has contributed — thank you, neighbors!'
          : `🌱 ${prog.gardens} of ${recipe.minGardens} gardens in`;
      card.innerHTML = `<h3>${recipe.name}</h3><p class="desc">${recipe.description}</p>${ingHtml}<div class="garden-dots">${dots}</div>`;

      if (prog.cooking) {
        const btn = document.createElement('button');
        btn.className = 'cook-btn';
        btn.textContent = 'On the stove… gather at the table! 🍲';
        card.appendChild(btn);
      } else if (prog.cookable) {
        const btn = document.createElement('button');
        btn.className = 'cook-btn';
        btn.textContent = 'Start the feast! 🎉';
        btn.addEventListener('click', () => this.h.onInteract('cook', { recipeId: prog.recipeId }));
        card.appendChild(btn);
      } else {
        // Contribute buttons for crops the player holds and the recipe needs.
        const row = document.createElement('div');
        row.className = 'contribute-row';
        for (const ing of prog.ingredients) {
          const held = this.inventory[ing.crop] || 0;
          if (held <= 0) continue;
          const btn = document.createElement('button');
          btn.textContent = `Give 1 ${CROPS[ing.crop].name}`;
          btn.disabled = held < 1;
          btn.addEventListener('click', () =>
            this.h.onInteract('contribute', { recipeId: prog.recipeId, crop: ing.crop, count: 1 })
          );
          row.appendChild(btn);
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
