// Chat log + form handling. Emote bubbles are rendered by main.js.

const MAX_LINES = 40;

export class Chat {
  constructor({ onSend }) {
    this.onSend = onSend;
    // Set by main.js: () => Map<id, nickname> of every known neighbor.
    this.knownNames = null;
    this.log = document.getElementById('chat-log');
    this.form = document.getElementById('chat-form');
    this.input = document.getElementById('chat-input');
    this.toggleBtn = document.getElementById('chat-toggle');

    this.toggleBtn.addEventListener('click', () => {
      const hidden = this.form.hidden;
      this.form.hidden = !hidden;
      // On phones the log itself is collapsed behind this toggle (body.compact).
      document.body.classList.toggle('chat-open', !hidden);
      if (hidden) this.input.focus();
    });
    this.form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = this.input.value.trim();
      if (!text) return;
      this.onSend(text);
      this.input.value = '';
    });
  }

  /**
   * Message text with @mentions highlighted when the name matches a
   * known neighbor (case-insensitive). Unknown @names stay plain.
   */
  renderText(text) {
    const frag = document.createDocumentFragment();
    const re = /@([A-Za-zÀ-ÿ0-9_']+)/g;
    let last = 0;
    let m;
    while ((m = re.exec(text))) {
      frag.appendChild(document.createTextNode(text.slice(last, m.index)));
      const span = document.createElement('span');
      span.textContent = m[0];
      const wanted = m[1].toLowerCase();
      const known = this.knownNames ? this.knownNames() : null;
      if (known) {
        for (const name of known.values()) {
          if (name && name.toLowerCase() === wanted) {
            span.className = 'mention';
            break;
          }
        }
      }
      frag.appendChild(span);
      last = m.index + m[0].length;
    }
    frag.appendChild(document.createTextNode(text.slice(last)));
    return frag;
  }

  addLine(nickname, text, { system = false } = {}) {
    const line = document.createElement('div');
    line.className = 'chat-line';
    if (system) {
      line.textContent = text;
    } else {
      const b = document.createElement('b');
      b.textContent = `${nickname}: `;
      line.appendChild(b);
      line.appendChild(this.renderText(text));
    }
    this.log.appendChild(line);
    while (this.log.children.length > MAX_LINES) this.log.removeChild(this.log.firstChild);
    this.log.scrollTop = this.log.scrollHeight;
  }
}
