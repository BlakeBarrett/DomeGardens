// Fishing: species, weights, and the pure math behind the minigame.
// Shared so the client rolls catches and the server validates names.

export const FISH = [
  { id: 'minnow', name: 'Minnow', weight: 40, rarity: 'common' },
  { id: 'perch', name: 'Perch', weight: 25, rarity: 'common' },
  { id: 'trout', name: 'Trout', weight: 18, rarity: 'uncommon' },
  { id: 'catfish', name: 'Catfish', weight: 10, rarity: 'uncommon' },
  { id: 'koi', name: 'Golden Koi', weight: 5, rarity: 'rare' },
  { id: 'boot', name: 'Old Boot', weight: 2, rarity: 'curiosity' },
];

export const TOTAL_WEIGHT = FISH.reduce((sum, f) => sum + f.weight, 0);

export function isFishId(id) {
  return FISH.some((f) => f.id === id);
}

export function fishByName(name) {
  return FISH.find((f) => f.name === name) || null;
}

export function fishById(id) {
  return FISH.find((f) => f.id === id) || null;
}

/** Weighted random catch. `rng` returns [0,1); injectable for tests. */
export function rollFish(rng = Math.random, luck = 0) {
  // luck (0..1+) favors the shy catches: feeding the fish from the pier
  // makes uncommons and rares more likely, never commons less.
  const weightOf = (f) =>
    f.rarity === 'common' || f.rarity === 'curiosity' ? f.weight : f.weight * (1 + luck);
  const total = FISH.reduce((sum, f) => sum + weightOf(f), 0);
  let roll = rng() * total;
  for (const fish of FISH) {
    roll -= weightOf(fish);
    if (roll <= 0) return fish;
  }
  return FISH[FISH.length - 1];
}

/**
 * The bite rhythm: how long to wait after casting, and how long the
 * "TAP!" window stays open. Cozy, never punishing — a miss just means
 * the fish keeps its secret.
 */
export function biteTiming(rng = Math.random) {
  return {
    waitMs: 2000 + Math.floor(rng() * 4000), // 2-6s of bobber serenity
    windowMs: 3000 + Math.floor(rng() * 1400), // 3.0-4.4s to react: kind to slow thumbs
  };
}
