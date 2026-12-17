import crypto from 'node:crypto';
import { log } from './log.js';

// Magic-link email accounts.
//
// Flow: a player (guest or new) asks for a link to their email; the link
// carries a single-use token; clicking it exchanges the token for a
// long-lived session that identifies the same player on ANY device.
// Guest play (nickname + token) keeps working — accounts are opt-in for
// cross-device progress, slugs, and the achievements board.
//
// Email sending is pluggable: RESEND_API_KEY sends real mail; without it
// the link is logged server-side (dev mode), so the whole flow is testable.

const TOKEN_TTL_MS = 15 * 60 * 1000;
const MAX_SESSIONS_PER_ACCOUNT = 10;
const REQUEST_COOLDOWN_MS = 60_000; // per email
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidEmail(email) {
  return typeof email === 'string' && EMAIL_RE.test(email) && email.length <= 254;
}

// Public URL slugs (/u/<slug>): short, friendly, never colliding with
// server routes or reserved words.
export const RESERVED_SLUGS = new Set([
  'api',
  'admin',
  'u',
  'auth',
  'account',
  'accounts',
  'assets',
  'static',
  'health',
  'metrics',
  'ws',
  'favicon',
  'manifest',
  'sw',
  'seed',
  'data',
  'game',
  'play',
  'join',
  'home',
  'www',
  'mail',
  'email',
  'support',
  'help',
  'about',
  'terms',
  'privacy',
  'slug',
  'profile',
  'signin',
  'login',
]);

export function sanitizeSlug(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 20);
  if (cleaned.length < 3) return null;
  if (!/^[a-z0-9]/.test(cleaned) || !/[a-z0-9]$/.test(cleaned)) return null;
  if (RESERVED_SLUGS.has(cleaned)) return 'reserved';
  return cleaned;
}

export class AuthStore {
  constructor() {
    /** email -> { playerId, createdAt, sessions: string[] } */
    this.accounts = new Map();
    /** magicToken -> { email, playerId, nickname, guestToken, expiresAt } */
    this.pending = new Map();
    /** email -> last request timestamp */
    this.lastRequested = new Map();
  }

  /**
   * Step 1: request a magic link. `guestToken` links the request to the
   * player currently connected (if any); `nickname` is used to create a
   * fresh player when nobody is connected.
   */
  requestMagicLink({
    email,
    playerId = null,
    nickname = null,
    guestToken = null,
    mode = 'signup',
    force = false,
  }) {
    const now = Date.now();
    const last = this.lastRequested.get(email) || 0;
    if (!force && now - last < REQUEST_COOLDOWN_MS) {
      return { ok: false, code: 'slow-down' };
    }
    this.lastRequested.set(email, now);
    const token = crypto.randomBytes(24).toString('base64url');
    this.pending.set(token, {
      email,
      playerId,
      nickname,
      guestToken,
      mode,
      expiresAt: now + TOKEN_TTL_MS,
    });
    return { ok: true, token };
  }

  /** The account for an email, if one exists (sign-in vs sign-up routing). */
  accountFor(email) {
    return this.accounts.get(email) || null;
  }

  /** Non-consuming look at a pending token (for pre-checks). */
  peek(token) {
    return this.pending.get(token) || null;
  }

  /** Step 2: exchange a magic token for a session. */
  verify(token) {
    const pending = this.pending.get(token);
    this.pending.delete(token); // single use, even when invalid
    if (!pending) return { ok: false, code: 'invalid-token' };
    if (Date.now() > pending.expiresAt) return { ok: false, code: 'expired' };

    let account = this.accounts.get(pending.email);
    if (!account) {
      account = { playerId: pending.playerId, createdAt: new Date().toISOString(), sessions: [] };
      this.accounts.set(pending.email, account);
    } else if (!account.playerId && pending.playerId) {
      account.playerId = pending.playerId;
    }
    const session = crypto.randomBytes(32).toString('base64url');
    account.sessions.push(session);
    while (account.sessions.length > MAX_SESSIONS_PER_ACCOUNT) account.sessions.shift();
    return {
      ok: true,
      session,
      playerId: account.playerId,
      email: pending.email,
      nickname: pending.nickname,
      guestToken: pending.guestToken,
    };
  }

  /** Attach an existing player (e.g. the guest who requested the link). */
  linkPlayer(email, playerId) {
    const account = this.accounts.get(email);
    if (account && !account.playerId) account.playerId = playerId;
  }

  sessionPlayer(session) {
    if (!session) return null;
    for (const account of this.accounts.values()) {
      if (account.sessions.includes(session)) return account.playerId;
    }
    return null;
  }

  hasAccount(playerId) {
    for (const account of this.accounts.values()) {
      if (account.playerId === playerId) return true;
    }
    return false;
  }

  emailFor(playerId) {
    for (const [email, account] of this.accounts) {
      if (account.playerId === playerId) return email;
    }
    return null;
  }

  serialize() {
    return [...this.accounts.entries()];
  }

  load(saved) {
    this.accounts = new Map(saved || []);
  }
}

/**
 * Send the magic link. With RESEND_API_KEY: real email via Resend.
 * Without: log the link (dev mode) so the flow works end-to-end locally.
 */
export async function sendMagicLink({ to, link, nickname }) {
  const subject = 'Your Dome Gardens sign-in link 🌱';
  const html = `
    <div style="font-family:system-ui,sans-serif;max-width:480px;margin:0 auto;color:#27403b">
      <h2 style="color:#1f7a70">Dome Gardens</h2>
      <p>Hi${nickname ? ` ${nickname}` : ''}! Click below to sign in to your neighborhood.
      The link works once and expires in 15 minutes.</p>
      <p><a href="${link}" style="display:inline-block;background:#2a9d8f;color:#fff;padding:12px 24px;border-radius:12px;text-decoration:none">Sign in to Dome Gardens</a></p>
      <p style="color:#6b8f89;font-size:13px">Didn't ask for this? Ignore it — the link does nothing without you.<br>
      Your garden keeps growing either way. 🌱</p>
    </div>`;
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    log.info('magic link (dev mode — set RESEND_API_KEY to send real email)', { to, link });
    return { ok: true, dev: true };
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM || 'Dome Gardens <onboarding@resend.dev>',
        to: [to],
        subject,
        html,
      }),
    });
    if (!res.ok) {
      log.error('resend failed', { status: res.status, body: (await res.text()).slice(0, 200) });
      return { ok: false, code: 'send-failed' };
    }
    return { ok: true };
  } catch (err) {
    log.error('resend error', { error: String(err.message || err) });
    return { ok: false, code: 'send-failed' };
  }
}
