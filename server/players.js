import crypto from 'node:crypto';
import { sanitizeNickname } from '../shared/protocol.js';

// Identity: nickname + opaque bearer token. No accounts, no auth —
// the token is a handle, not a secret (per the build prompt).

export function newToken() {
  return crypto.randomBytes(24).toString('base64url');
}

export function sanitizePlayerName(raw) {
  return sanitizeNickname(raw);
}

export class PlayerStore {
  constructor() {
    /** token -> player record */
    this.byToken = new Map();
    this.nextId = 1;
  }

  /**
   * Look up a token; if unknown and a nickname is provided, create a player.
   * A caller-provided unused token becomes the player's key — this is how bot
   * neighbors keep stable identities across server restarts. (Tokens are
   * nickname handles, not security; see the build prompt.)
   *
   * Names are never auto-suffixed ("Maple 2" confused real neighbors): a
   * taken name is refused with 'name-taken' and the caller guides the
   * player to pick another name or sign in.
   * Returns { player, created } or { error }.
   */
  identify(token, nickname) {
    if (token && this.byToken.has(token)) {
      return { player: this.byToken.get(token), created: false };
    }
    const name = sanitizePlayerName(nickname || '');
    if (!name) return { player: null, created: false };
    const taken = [...this.byToken.values()].some(
      (p) => p.nickname.toLowerCase() === name.toLowerCase()
    );
    if (taken) return { error: 'name-taken' };
    const key = token || newToken();
    const player = {
      id: this.nextId++,
      nickname: name,
      token: key,
      isAgent: false,
      createdAt: new Date().toISOString(),
      lastSeen: new Date().toISOString(),
    };
    this.byToken.set(key, player);
    return { player, created: true };
  }

  /** True when a nickname (case-insensitive) is already taken. */
  isNameTaken(nickname) {
    const clean = sanitizePlayerName(nickname || '');
    if (!clean) return false;
    return [...this.byToken.values()].some((p) => p.nickname.toLowerCase() === clean.toLowerCase());
  }

  byId(id) {
    for (const p of this.byToken.values()) if (p.id === id) return p;
    return null;
  }

  touch(player) {
    player.lastSeen = new Date().toISOString();
  }

  /** GDPR-style data export: everything we hold about one player (CONSTITUTION §5). */
  exportData(token) {
    const p = this.byToken.get(token);
    if (!p) return null;
    return {
      id: p.id,
      nickname: p.nickname,
      isAgent: p.isAgent,
      createdAt: p.createdAt,
      lastSeen: p.lastSeen,
    };
  }

  /** Right-to-be-forgotten: erase a player record. World state keeps their
   *  contributions attributed to "a neighbor" — we never punish erasure. */
  erase(token) {
    const p = this.byToken.get(token);
    if (!p) return false;
    this.byToken.delete(token);
    return true;
  }

  /** For persistence only (data/ is gitignored; tokens are handles, not secrets). */
  snapshot() {
    return [...this.byToken.values()];
  }

  load(players) {
    this.byToken.clear();
    let maxId = 0;
    for (const p of players || []) {
      this.byToken.set(p.token, p);
      maxId = Math.max(maxId, p.id);
    }
    this.nextId = maxId + 1;
  }
}
