// WebSocket client: connect, join, reconnect gently, dispatch messages.

const TOKEN_KEY = 'dg-token';
const NICK_KEY = 'dg-nick';

export function loadIdentity() {
  return {
    token: localStorage.getItem(TOKEN_KEY),
    nickname: localStorage.getItem(NICK_KEY),
  };
}

export function saveIdentity(token, nickname) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  if (nickname) localStorage.setItem(NICK_KEY, nickname);
}

export class Net {
  constructor({ onMessage, onStatus }) {
    this.onMessage = onMessage;
    this.onStatus = onStatus || (() => {});
    this.ws = null;
    this.closing = false;
    this.attempt = 0;
  }

  connect(nickname, token, agent = false) {
    this.closing = false;
    this.nickname = nickname;
    this.token = token;
    this.agent = agent;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const url = `${proto}://${location.host}/ws`;
    this.ws = new WebSocket(url);
    this.ws.onopen = () => {
      this.attempt = 0;
      this.onStatus('connected');
      this.send({ t: 'join', nickname, token, agent });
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
      setTimeout(() => this.connect(nickname, token, agent), delay);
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
