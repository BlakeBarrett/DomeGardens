import { RECIPES, getRecipe } from '../shared/recipes.js';
import { isCropId } from '../shared/crops.js';

// Communal recipe boards. A recipe becomes cookable when the ingredient
// totals are met AND at least `minGardens` distinct neighbors contributed.
// Contributions are celebrated (cookbook credits everyone by name) but never
// ranked, and a recipe never expires — cozy pacing.

export class RecipeBoard {
  constructor({ isContributorValid = null } = {}) {
    // recipeId -> { contributions: { playerId: { crop: count } }, cooking: null|{startedAt, endsAt, by} }
    this.boards = new Map(RECIPES.map((r) => [r.id, { contributions: {}, cooking: null }]));
    // Only contributors that are real neighbors (players/bots present in the
    // world) count toward the garden gate. Seeded or departed ids are ghost
    // contributions: their crops may feed the pot, but they are not gardens.
    this.isContributorValid = isContributorValid || (() => true);
    // Cookbook: recipes the neighborhood has completed together.
    this.cookbook = [];
    this.nextFeastAt = null;
  }

  // When ingredients are complete but the garden count is short, the gate
  // relaxes over time so a quiet neighborhood is never stuck: after WAIT_RELAX
  // one garden fewer is needed, after WAIT_RELAX_FULL any number will do.
  // Cooperation first, coziness guaranteed.
  static WAIT_RELAX = 2 * 60_000;
  static WAIT_RELAX_FULL = 6 * 60_000;

  contribute(playerId, nickname, recipeId, crop, count, now = Date.now()) {
    const recipe = getRecipe(recipeId);
    if (!recipe) return { ok: false, code: 'unknown-recipe' };
    // 'fish' is a virtual crop: pier catches feed the recipe boards too.
    if (!isCropId(crop) && crop !== 'fish') return { ok: false, code: 'bad-crop' };
    if (!Number.isInteger(count) || count < 1 || count > 10)
      return { ok: false, code: 'bad-count' };
    const board = this.boards.get(recipeId);
    if (board.cooking) return { ok: false, code: 'already-cooking' };
    const need = recipe.ingredients.find((i) => i.crop === crop);
    if (!need) return { ok: false, code: 'crop-not-needed' };
    // Generosity is allowed: a neighbor may contribute more than the minimum.
    // (This also avoids a deadlock where one full garden leaves no crop for
    // the second garden to contribute.) The board resets after each feast.

    const mine = board.contributions[playerId] || {};
    mine[crop] = (mine[crop] || 0) + count;
    board.contributions[playerId] = mine;
    // Mark when the ingredient list first became complete.
    const totals = this.totals(recipeId);
    const met = recipe.ingredients.every((i) => (totals[i.crop] || 0) >= i.count);
    if (met && !board.metAt) board.metAt = now;
    return { ok: true };
  }

  totals(recipeId) {
    const board = this.boards.get(recipeId);
    const totals = {};
    for (const contrib of Object.values(board.contributions)) {
      for (const [crop, count] of Object.entries(contrib)) {
        totals[crop] = (totals[crop] || 0) + count;
      }
    }
    return totals;
  }

  progress(recipeId, now = Date.now()) {
    const recipe = getRecipe(recipeId);
    const board = this.boards.get(recipeId);
    if (!recipe || !board) return null;
    const totals = this.totals(recipeId);
    const ingredients = recipe.ingredients.map((ing) => ({
      crop: ing.crop,
      need: ing.count,
      have: totals[ing.crop] || 0,
    }));
    const ingredientsMet = ingredients.every((i) => i.have >= i.need);
    const gardens = Object.keys(board.contributions).filter((id) =>
      this.isContributorValid(Number(id))
    ).length;
    // Effective garden gate, relaxed if the board has waited.
    let effectiveMin = recipe.minGardens;
    if (ingredientsMet && board.metAt && gardens < recipe.minGardens) {
      const waited = now - board.metAt;
      if (waited > RecipeBoard.WAIT_RELAX_FULL) effectiveMin = 1;
      else if (waited > RecipeBoard.WAIT_RELAX) effectiveMin = Math.max(1, recipe.minGardens - 1);
    }
    return {
      recipeId,
      ingredients,
      gardens,
      minGardens: recipe.minGardens,
      effectiveMinGardens: effectiveMin,
      relaxed: effectiveMin < recipe.minGardens,
      cookable: ingredientsMet && gardens >= effectiveMin && !board.cooking,
      cooking: board.cooking,
      contributors: Object.entries(board.contributions).map(([id, crops]) => ({
        id: Number(id),
        crops,
      })),
    };
  }

  allProgress(now = Date.now()) {
    return RECIPES.map((r) => this.progress(r.id, now));
  }

  /** Take back your own contribution while the pot is cold. */
  withdraw(playerId, recipeId, crop, count) {
    const board = this.boards.get(recipeId);
    if (!board) return { ok: false, code: 'unknown-recipe' };
    if (board.cooking) return { ok: false, code: 'already-cooking' };
    const mine = board.contributions[playerId];
    const held = mine?.[crop] || 0;
    if (held < 1) return { ok: false, code: 'nothing-contributed' };
    const take = Math.min(count, held);
    mine[crop] -= take;
    if (mine[crop] <= 0) delete mine[crop];
    if (Object.keys(mine).length === 0) delete board.contributions[playerId];
    // If the withdrawal un-completes the ingredients, the wait timer resets.
    const recipe = getRecipe(recipeId);
    const totals = this.totals(recipeId);
    const met = recipe.ingredients.every((i) => (totals[i.crop] || 0) >= i.count);
    if (!met) board.metAt = null;
    return { ok: true, count: take };
  }

  startCook(playerId, nickname, recipeId, now) {
    const recipe = getRecipe(recipeId);
    const board = this.boards.get(recipeId);
    if (!recipe || !board) return { ok: false, code: 'unknown-recipe' };
    const p = this.progress(recipeId, now);
    if (!p.cookable) return { ok: false, code: 'not-cookable' };
    board.cooking = { startedAt: now, endsAt: now + recipe.feastSeconds * 1000, by: playerId };
    return { ok: true, endsAt: board.cooking.endsAt };
  }

  /** Called by the world tick when a cook finishes. */
  finishCooks(now) {
    const finished = [];
    for (const [recipeId, board] of this.boards) {
      if (board.cooking && now >= board.cooking.endsAt) {
        const recipe = getRecipe(recipeId);
        const contributors = Object.keys(board.contributions).map(Number);
        this.cookbook.push({
          recipeId,
          name: recipe.name,
          cookedAt: new Date(now).toISOString(),
          contributors,
        });
        board.contributions = {};
        board.metAt = null;
        board.cooking = null;
        finished.push({ recipeId, name: recipe.name, contributors });
      }
    }
    return finished;
  }

  snapshot() {
    return {
      boards: [...this.boards.entries()].map(([id, b]) => [id, b]),
      cookbook: this.cookbook,
    };
  }

  load(saved) {
    if (saved?.boards) this.boards = new Map(saved.boards);
    // Recipes added after a snapshot was written still need a board, or
    // their progress reads null and the market bulletin trips on it.
    for (const r of RECIPES) {
      if (!this.boards.has(r.id)) this.boards.set(r.id, { contributions: {}, cooking: null });
    }
    if (saved?.cookbook) this.cookbook = saved.cookbook;
  }
}
