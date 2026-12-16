// Structured JSON logging with correlation ids (CONSTITUTION §8).

let counter = 0;

export function newCorrelationId() {
  counter = (counter + 1) % 0xffff;
  return `${Date.now().toString(36)}-${counter.toString(36)}`;
}

export function createLogger(bindings = {}) {
  function emit(level, msg, extra = {}) {
    const line = {
      ts: new Date().toISOString(),
      level,
      msg,
      ...bindings,
      ...extra,
    };
    const out = level === 'error' ? process.stderr : process.stdout;
    out.write(JSON.stringify(line) + '\n');
  }
  return {
    info: (msg, extra) => emit('info', msg, extra),
    warn: (msg, extra) => emit('warn', msg, extra),
    error: (msg, extra) => emit('error', msg, extra),
    child: (more) => createLogger({ ...bindings, ...more }),
  };
}

export const log = createLogger({ service: 'dome-gardens' });
