// Neighborhood Market — the cozy translation of the Clean Food Network's
// marketplace into Dome Gardens. Money flows from giving: bushels are earned
// only through prosocial acts, prices are fixed and fair (no haggling, no
// inflation, no ranking), and every order can be cancelled without blame.

import { CROP_IDS } from './crops.js';

// Fixed fair prices in bushels (the "Stripe" of a cozy world).
export const MARKET_PRICES = {
  herb: 2,
  wheat: 3,
  carrot: 4,
  tomato: 5,
  pumpkin: 8,
};

export const MARKET_CAPS = {
  maxListingsPerProducer: 6,
  maxListingCount: 20, // crops per listing
  welcomeGrant: 10, // bushels every new neighbor starts with
};

// Bushel earnings: every source is a sharing act.
export const BUSHEL_EARN = {
  donatePerUnit: 1, // to the commons
  giftPerUnit: 2, // to a neighbor
  helpWater: 2, // watering a neighbor's garden
  contributePerUnit: 1, // to a recipe board
  feastShare: 5, // each contributor when a feast completes
  surplusPerUnit: 1, // harvest surplus auto-flowing to commons
};

// Steward certificates: trust earned by helping, never by wealth.
// (The cozy stand-in for CFN's compliance verification.)
export const STEWARD_TIERS = [
  { id: 'seedling', name: 'Seedling', badge: '🌱', minHelps: 0 },
  { id: 'sprout', name: 'Sprout', badge: '🌿', minHelps: 5 },
  { id: 'bloom', name: 'Bloom', badge: '🌼', minHelps: 15 },
  { id: 'harvest', name: 'Harvest', badge: '🌾', minHelps: 30 },
];

export function stewardTier(helps) {
  let tier = STEWARD_TIERS[0];
  for (const t of STEWARD_TIERS) if ((helps || 0) >= t.minHelps) tier = t;
  return tier;
}

export const HONOR_CODE = [
  'I will list only food I grew or received as a gift.',
  'I will keep quantities honest and prices fair.',
  'I will share my surplus with the neighborhood first.',
];

export function isMarketCrop(crop) {
  return CROP_IDS.includes(crop) && MARKET_PRICES[crop] !== undefined;
}
