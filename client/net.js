// WebSocket client: connect, join, reconnect gently, dispatch messages.
//
// Identity tiers (server-side precedence):
//   1. session — a magic-link account; works on any device
//   2. token  — the per-browser guest token (nickname handle)
//   3. nickname alone — brand-new neighbor

const TOKEN_KEY = 'dg-token';
const NICK_KEY = 'dg-nick';
const SESSION_KEY = 'dg-session';

export function loadIdentity() {
  return {
    token: localStorage.getItem(TOKEN_KEY),
    nickname: localStorage.getItem(NICK_KEY),
    session: localStorage.getItem(SESSION_KEY),
  };
}

export function saveIdentity({ token, nickname, session }) {
  if (token !== undefined) {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  }
  if (nickname !== undefined) {
    if (nickname) localStorage.setItem(NICK_KEY, nickname);
  }
  if (session !== undefined) {
    if (session) localStorage.setItem(SESSION_KEY, session);
  }
}

export class Net {
  constructor({ onMessage, onStatus }) {
    this.onMessage = onMessage;
    this.onStatus = onStatus || (() => {});
    this.ws = null;
    this.closing = false;
    this.attempt = 0;
  }

  connect(nickname, token, agent = false, session = null) {
    this.closing = false;
    const creds = { nickname, token, agent, session };
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const url = `${proto}://${location.host}/ws`;
    this.ws = new WebSocket(url);
    this.ws.onopen = () => {
      this.attempt = 0;
      this.onStatus('connected');
      this.send({ t: 'join', ...creds });
    };
    this.ws.onmessage = (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      this.onMessage(msg);
    };
    this.ws.onclose = () => {
      if (this.closing) return;
      this.onStatus('reconnecting');
      const delay = Math.min(8000, 500 * 2 ** this.attempt++) + Math.random() * 400;
      setTimeout(
        () => this.connect(creds.nickname, creds.token, creds.agent, creds.session),
        delay
      );
    };
  }

  send(msg) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  close() {
    this.closing = true;
    this.ws?.close();
  }
}
