// npm run players — watch who's playing, from the persisted world + action log.
// Free, local, no dependencies. Works against any DATA_DIR via env var.
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), 'data');
const worldPath = path.join(DATA_DIR, 'world.json');
const logPath = path.join(DATA_DIR, 'actions.log');

function readJson(p) {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
}

function readLog(p) {
  try {
    return fs
      .readFileSync(p, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

const world = readJson(worldPath);
if (!world) {
  console.log(`No world snapshot at ${worldPath} — is the server running here?`);
  process.exit(0);
}

const events = readLog(logPath);
const byPlayer = new Map();
for (const e of events) {
  if (e.playerId == null) continue;
  if (!byPlayer.has(e.playerId))
    byPlayer.set(e.playerId, { joins: 0, leaves: 0, seconds: 0, actions: 0 });
  const s = byPlayer.get(e.playerId);
  if (e.type === 'join') s.joins++;
  if (e.type === 'leave') {
    s.leaves++;
    s.seconds += e.seconds || 0;
  }
  s.actions++;
}

const fmtAgo = (iso) => {
  if (!iso) return '—';
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
};
const fmtDuration = (s) => {
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
};

const players = [...world.players].sort((a, b) =>
  (b.lastSeen || '').localeCompare(a.lastSeen || '')
);
console.log(`\n🌱 Dome Gardens — ${players.length} neighbors ever visited\n`);
console.log('name              kind   visits  time played     last seen');
console.log('—'.repeat(64));
for (const p of players) {
  const stats = byPlayer.get(p.id) || { joins: 0, seconds: 0 };
  const kind = p.isBot ? 'bot' : p.isAgent ? 'agent' : 'human';
  const name = (p.nickname || '?').padEnd(17).slice(0, 17);
  console.log(
    `${name} ${kind.padEnd(6)} ${String(stats.joins || 1).padStart(5)}  ${fmtDuration(stats.seconds || 0).padEnd(14)} ${fmtAgo(p.lastSeen)}`
  );
}

const recent = events
  .filter((e) =>
    ['join', 'leave', 'feedback', 'cook', 'contribute', 'gift', 'helpWater'].includes(e.type)
  )
  .slice(-12);
if (recent.length) {
  const nameOf = (id) => world.players.find((p) => p.id === id)?.nickname || `player ${id}`;
  console.log('\nrecent activity:');
  for (const e of recent) {
    const who = e.nickname || nameOf(e.playerId);
    const t = new Date(e.at).toISOString().slice(5, 16).replace('T', ' ');
    let what = e.type;
    if (e.type === 'leave') what += ` (${fmtDuration(e.seconds || 0)})`;
    if (e.type === 'contribute') what += ` ${e.count} ${e.crop} → ${e.recipeId}`;
    if (e.type === 'gift')
      what += ` ${e.count} ${e.gift?.crop || e.gift?.tool || e.gift?.type} → ${nameOf(e.toId)}`;
    if (e.type === 'helpWater') what += ` watered ${nameOf(e.helpedId)}'s garden`;
    if (e.type === 'feedback') what += ': ' + String(e.text).slice(0, 60);
    console.log(`  ${t}  ${who}: ${what}`);
  }
}
console.log('');
