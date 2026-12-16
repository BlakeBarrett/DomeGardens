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
   * Returns { player, created }.
   */
  identify(token, nickname) {
    if (token && this.byToken.has(token)) {
      return { player: this.byToken.get(token), created: false };
    }
    const name = this.uniquify(sanitizePlayerName(nickname || ''));
    if (!name) return { player: null, created: false };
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

  /**
   * Two neighbors should not share a name — it makes the world confusing.
   * A taken name gets a gentle numeric suffix ("Maple 2"), case-insensitively.
   */
  uniquify(name) {
    if (!name) return name;
    const taken = new Set([...this.byToken.values()].map((p) => p.nickname.toLowerCase()));
    const existing = [...this.byToken.values()].find(
      (p) => p.nickname.toLowerCase() === name.toLowerCase()
    );
    if (!existing) return name;
    // Suffix off the *canonical* spelling of the first neighbor's name.
    const base = existing.nickname;
    let i = 2;
    while (taken.has(`${base} ${i}`.toLowerCase())) i++;
    return `${base} ${i}`;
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
