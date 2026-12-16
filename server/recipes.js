import { RECIPES, getRecipe } from '../shared/recipes.js';
import { isCropId } from '../shared/crops.js';

// Communal recipe boards. A recipe becomes cookable when the ingredient
// totals are met AND at least `minGardens` distinct neighbors contributed.
// Contributions are celebrated (cookbook credits everyone by name) but never
// ranked, and a recipe never expires — cozy pacing.

export class RecipeBoard {
  constructor() {
    // recipeId -> { contributions: { playerId: { crop: count } }, cooking: null|{startedAt, endsAt, by} }
    this.boards = new Map(RECIPES.map((r) => [r.id, { contributions: {}, cooking: null }]));
    // Cookbook: recipes the neighborhood has completed together.
    this.cookbook = [];
    this.nextFeastAt = null;
  }

  contribute(playerId, nickname, recipeId, crop, count) {
    const recipe = getRecipe(recipeId);
    if (!recipe) return { ok: false, code: 'unknown-recipe' };
    if (!isCropId(crop)) return { ok: false, code: 'bad-crop' };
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

  progress(recipeId) {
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
    const gardens = Object.keys(board.contributions).length;
    return {
      recipeId,
      ingredients,
      gardens,
      minGardens: recipe.minGardens,
      cookable: ingredientsMet && gardens >= recipe.minGardens && !board.cooking,
      cooking: board.cooking,
      contributors: Object.entries(board.contributions).map(([id, crops]) => ({
        id: Number(id),
        crops,
      })),
    };
  }

  allProgress() {
    return RECIPES.map((r) => this.progress(r.id));
  }

  startCook(playerId, nickname, recipeId, now) {
    const recipe = getRecipe(recipeId);
    const board = this.boards.get(recipeId);
    if (!recipe || !board) return { ok: false, code: 'unknown-recipe' };
    const p = this.progress(recipeId);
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
        board.cooking = null;
        finished.push(recipeId);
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
    if (saved?.cookbook) this.cookbook = saved.cookbook;
  }
}
