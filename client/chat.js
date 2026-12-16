// Chat log + form handling. Emote bubbles are rendered by main.js.

const MAX_LINES = 40;

export class Chat {
  constructor({ onSend }) {
    this.onSend = onSend;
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

  addLine(nickname, text, { system = false } = {}) {
    const line = document.createElement('div');
    line.className = 'chat-line';
    if (system) {
      line.textContent = text;
    } else {
      const b = document.createElement('b');
      b.textContent = `${nickname}: `;
      line.appendChild(b);
      line.appendChild(document.createTextNode(text));
    }
    this.log.appendChild(line);
    while (this.log.children.length > MAX_LINES) this.log.removeChild(this.log.firstChild);
    this.log.scrollTop = this.log.scrollHeight;
  }
}
