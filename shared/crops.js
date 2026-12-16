// Crop definitions shared by client and server.
// Growth times are wall-clock seconds, generous on purpose: cozy pacing,
// no withering, absence never punishes. Watering shaves a little off the wait.

export const CROPS = {
  herb: {
    id: 'herb',
    name: 'Herbs',
    color: 0x69c9a8, // soft green-turquoise
    growSeconds: 45,
    yield: 2,
  },
  wheat: {
    id: 'wheat',
    name: 'Wheat',
    color: 0xe8c46b, // gold
    growSeconds: 75,
    yield: 2,
  },
  carrot: {
    id: 'carrot',
    name: 'Carrots',
    color: 0xf2954d, // warm orange
    growSeconds: 100,
    yield: 2,
  },
  tomato: {
    id: 'tomato',
    name: 'Tomatoes',
    color: 0xe86a5e, // cozy red
    growSeconds: 140,
    yield: 2,
  },
  pumpkin: {
    id: 'pumpkin',
    name: 'Pumpkins',
    color: 0xdd8a3d, // deep gold-orange
    growSeconds: 200,
    yield: 3,
  },
};

export const CROP_IDS = Object.keys(CROPS);

export const STAGE_COUNT = 4; // 0 seed, 1 sprout, 2 growing, 3 ready

// Fraction of remaining growth that a single watering removes (once per planting).
export const WATER_BONUS = 0.25;

export function isCropId(id) {
  return Object.prototype.hasOwnProperty.call(CROPS, id);
}
