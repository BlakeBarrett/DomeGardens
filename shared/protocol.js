// Message schema shared by client and server. One module so the two can't drift.
// All messages are JSON: { t: <type>, ...fields }.

export const MSG = {
  // client -> server
  JOIN: 'join', // { nickname, token }
  MOVE: 'move', // { dx, dz }
  INTERACT: 'interact', // { kind, target, payload }
  CHAT: 'chat', // client { text }; server { id, nickname, text, at }
  EMOTE: 'emote', // client { kind }; server { id, kind }
  MARKET: 'market', // client { action, ... } — neighborhood-market dispatch

  // server -> client
  WELCOME: 'welcome', // { you, world, plots, players, growthScale }
  PLAYER_JOINED: 'playerJoined', // { player }
  PLAYER_LEFT: 'playerLeft', // { id }
  PLAYER_PROFILE: 'playerProfile', // { id, nickname, pronouns, bodyColor, skinTone }
  MARKET_STATE: 'marketState', // { you, public, bulletin, prices } — neighborhood market
  BUSHELS: 'bushels', // { playerId, amount, act } — your market balance changed
  PLAYER_STATES: 'playerStates', // { states: [{id, x, z, rot}] } batched ~10 Hz
  INVENTORY: 'inventory', // { inventory } for you
  ITEMS_CHANGED: 'itemsChanged', // { items } shed items for you (seeds, tools, rations)
  SHED_STASH: 'shedStash', // { shedStash } seeds neighbors stocked in the shed
  HUNGRY: 'hungry', // { playerId, hungry } Hungriness update for one player
  DOME_ENTER_OK: 'domeEnterOk', // { ownerId } the server says: step on in
  FED: 'fed', // { fedUntil } feeding the fish made the shy ones closer
  PLAYER_NOTE: 'playerNote', // { id, notes } new note left at a neighbor's garden
  BOATS: 'boats', // { boats } the rowboat fleet: positions + who's out
  PLOT_CHANGED: 'plotChanged', // { plot }
  COMMONS_CHANGED: 'commonsChanged', // { commons }
  RECIPES_CHANGED: 'recipesChanged', // { recipes, cookbook }
  FEAST_STARTED: 'feastStarted', // { recipeId, endsAt, startedBy }
  FEAST_ENDED: 'feastEnded', // { recipeId, cookbook }
  NOTICE: 'notice', // { text } gentle system messages ("Maple wandered in")
  ERROR: 'error', // { code, message } friendly, never punitive
};

export const INTERACT_KINDS = [
  'plant', // { cell, crop }
  'water', // { cell }
  'harvest', // { cell }
  'donate', // { crop, count } -> commons
  'gift', // { toId, crop, count } -> a neighbor's basket (optional, never required)
  'contribute', // { recipeId, crop, count } -> recipe board
  'withdraw', // { recipeId, crop, count } take your contribution back before cooking
  'cook', // { recipeId } start the cook when board is complete
  'gather', // join the feast at the table
  'leaveNote', // { targetId, text } pin a note at a neighbor's garden
  'leaveGift', // { toId, gift, count } a gift waiting at their door
  'eatSoup', // a warm bowl from the feast pot
  'setFlag', // { color?, texture? } the flag over the dome
  'borrowBoat', // { boatId } row out from the lake's mooring
  'dockBoat', // bring your rowboat home
  'inviteDome', // { toId } invite a neighbor inside your dome
  'domeEnter', // { ownerId } ask to step inside someone's dome
  'paintDome', // { color } repaint your own dome (palette color hex)
  'shed', // { item: 'seed:<crop>' | 'tool:<can|shovel>' } daily shed ration / tool borrow
  'shedDonate', // { crop, count } stock the shed's neighbor shelf with seeds
  'updateProfile', // { nickname?, pronouns?, bodyColor?, skinTone? } customize yourself
  'setSlug', // { slug } claim your public profile URL (account holders only)
  'fishCatch', // { species } log a catch from the stream
  'feedFish', // {} scatter a seed from the pier: better catches for 5 min
];

export const EMOTE_KINDS = ['wave', 'heart', 'dish'];

// Neighborhood market actions (client -> server { t: 'market', action, ... }).
export const MARKET_ACTIONS = [
  'pledge', // take the honor code, become a producer
  'list', // { crop, count } — escrow crops at your stall
  'unlist', // { listingId }
  'order', // { listingId, qty } — buy from a neighbor's stall
  'deliver', // { orderId } — producer hands over the food
  'cancelOrder', // { orderId } — producer refunds, no blame
];

// Cozy dome palette — warm and bright, no purple/black per the art direction.
// Avatar customization palettes (cozy, warm — no purple/black per art direction).
export const AVATAR_BODIES = [
  { id: 'turquoise', hex: '#2a9d8f', name: 'Turquoise' },
  { id: 'gold', hex: '#e9c46a', name: 'Gold' },
  { id: 'coral', hex: '#e76f51', name: 'Coral' },
  { id: 'seafoam', hex: '#69c9a8', name: 'Seafoam' },
  { id: 'peach', hex: '#f4a259', name: 'Peach' },
  { id: 'sky', hex: '#8ecae6', name: 'Sky' },
  { id: 'sage', hex: '#a7c4a0', name: 'Sage' },
  { id: 'cream', hex: '#f7ead0', name: 'Cream' },
];
export const AVATAR_SKINS = [
  { id: 'porcelain', hex: '#f7d9b8', name: 'Porcelain' },
  { id: 'sand', hex: '#e8b88a', name: 'Sand' },
  { id: 'honey', hex: '#c68e5e', name: 'Honey' },
  { id: 'umber', hex: '#9c6b44', name: 'Umber' },
  { id: 'cocoa', hex: '#7a4f30', name: 'Cocoa' },
  { id: 'espresso', hex: '#54371f', name: 'Espresso' },
];
export const PRONOUN_CHOICES = [
  '',
  'she/her',
  'he/him',
  'they/them',
  'she/they',
  'he/they',
  'ze/zir',
  'any',
];

export const DOME_COLORS = [
  { id: 'cream', hex: '#f7ead0', name: 'Cream' },
  { id: 'turquoise', hex: '#2a9d8f', name: 'Turquoise' },
  { id: 'seafoam', hex: '#69c9a8', name: 'Seafoam' },
  { id: 'gold', hex: '#e9c46a', name: 'Gold' },
  { id: 'peach', hex: '#f4a259', name: 'Peach' },
  { id: 'coral', hex: '#e76f51', name: 'Coral' },
  { id: 'sky', hex: '#8ecae6', name: 'Sky' },
  { id: 'sage', hex: '#a7c4a0', name: 'Sage' },
];

export const MAX_DOME_TEXTURE_BYTES = 400 * 1024; // base64 data URL budget
export const DAILY_SEED_RATION = 2; // shed seeds per crop, per neighbor, per day

export const MAX_CHAT_LENGTH = 140;
export const WORLD_RADIUS = 80; // soft boundary for movement — the river and lake are a journey now
export const MAX_SPEED = 9; // units per second; server validates with slack
export const CELLS_PER_PLOT = 6;

// A tiny validator: returns null when ok, or a friendly error code.
export function validateJoin(msg) {
  if (!msg || typeof msg !== 'object') return 'malformed';
  if (typeof msg.nickname !== 'string') return 'nickname-missing';
  return null;
}

export function validateInteract(msg) {
  if (!msg || typeof msg !== 'object') return 'malformed';
  if (!INTERACT_KINDS.includes(msg.kind)) return 'unknown-kind';
  return null;
}

// Keep printable characters only: drop control codes (and markup-breaking
// characters for nicknames, which render in HTML-ish contexts: angle brackets
// AND quotes — a bare quote escapes a title="..." attribute). Codepoint math
// keeps this readable and avoids dense control-character regex literals.
function stripUnprintable(text, { dropMarkupChars = false } = {}) {
  let out = '';
  for (const ch of String(text)) {
    const code = ch.codePointAt(0);
    if (code < 32 || code === 127) continue;
    if (dropMarkupChars && ['<', '>', '"', "'", '`', '='].includes(ch)) continue;
    out += ch;
  }
  return out;
}

export function sanitizeNickname(name) {
  // Short, friendly. Nicknames are handles, not secrets.
  return stripUnprintable(name, { dropMarkupChars: true }).trim().slice(0, 20);
}

export function sanitizeChatText(text) {
  return stripUnprintable(text).trim().slice(0, MAX_CHAT_LENGTH);
}
