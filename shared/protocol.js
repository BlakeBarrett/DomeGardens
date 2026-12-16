// Message schema shared by client and server. One module so the two can't drift.
// All messages are JSON: { t: <type>, ...fields }.

export const MSG = {
  // client -> server
  JOIN: 'join', // { nickname, token }
  MOVE: 'move', // { dx, dz }
  INTERACT: 'interact', // { kind, target, payload }
  CHAT: 'chat', // client { text }; server { id, nickname, text, at }
  EMOTE: 'emote', // client { kind }; server { id, kind }

  // server -> client
  WELCOME: 'welcome', // { you, world, plots, players, growthScale }
  PLAYER_JOINED: 'playerJoined', // { player }
  PLAYER_LEFT: 'playerLeft', // { id }
  PLAYER_STATES: 'playerStates', // { states: [{id, x, z, rot}] } batched ~10 Hz
  INVENTORY: 'inventory', // { inventory } for you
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
  'cook', // { recipeId } start the cook when board is complete
  'gather', // join the feast at the table
];

export const EMOTE_KINDS = ['wave', 'heart', 'dish'];

export const MAX_CHAT_LENGTH = 140;
export const WORLD_RADIUS = 46; // soft boundary for movement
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

// Keep printable characters only: drop control codes (and angle brackets for
// nicknames, which render in HTML-ish contexts). Codepoint math keeps this
// readable and avoids dense control-character regex literals.
function stripUnprintable(text, { dropAngleBrackets = false } = {}) {
  let out = '';
  for (const ch of String(text)) {
    const code = ch.codePointAt(0);
    if (code < 32 || code === 127) continue;
    if (dropAngleBrackets && (ch === '<' || ch === '>')) continue;
    out += ch;
  }
  return out;
}

export function sanitizeNickname(name) {
  // Short, friendly. Nicknames are handles, not secrets.
  return stripUnprintable(name, { dropAngleBrackets: true }).trim().slice(0, 20);
}

export function sanitizeChatText(text) {
  return stripUnprintable(text).trim().slice(0, MAX_CHAT_LENGTH);
}
