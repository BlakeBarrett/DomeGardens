# Dome Gardens 🌱

A cozy multiplayer web game about a small geodesic dome house and a shared
garden. You grow food, share it with your neighbors, and together — neighbor
by neighbor — unlock increasingly elaborate communal recipes.

The design is the message: **collaborative living works, and abundance is
meant to be shared.** There is no competition here — no PvP, no leaderboards,
no loss states, no timers that punish absence. Advanced recipes require
ingredients from _multiple_ neighbors' gardens, so cooperation is the only way
forward, and surplus food flows automatically into a neighborhood commons.

## Quick start

```sh
npm install
npm start
# → http://localhost:8080
```

Open it on desktop or your phone (same network, or port-forward). Pick a
nickname, wander in, and tend your plot. Bot neighbors keep the world alive
even when you're solo.

**Neighbors rest when you're away.** The world is only active while at
least one human is connected: bots stop acting (their gardens keep growing —
nothing withers), and the cloud LLM neighbor disconnects entirely so it
spends no tokens. The moment someone wanders in, everyone wakes up.

### Configuration (env vars)

| var            | default  | meaning                                      |
| -------------- | -------- | -------------------------------------------- |
| `PORT`         | `8080`   | HTTP + WebSocket port                        |
| `DATA_DIR`     | `./data` | world snapshots + action log (gitignored)    |
| `BOTS`         | `4`      | number of bot neighbors (`0` disables)       |
| `GROWTH_SCALE` | `1`      | crop growth speed multiplier (dev/test only) |

## Play

- **Move:** WASD / arrow keys, or a touch virtual joystick on phones.
- **Tend:** tap/click a plot cell — empty cells open the crop picker, thirsty
  cells get watered, golden-ringed cells are ready to harvest.
- **Share:** the 🧺 Commons panel donates to the neighborhood pile; harvests
  past your basket's soft cap flow there automatically.
- **Cook together:** the 📖 Recipes panel shows communal boards. When enough
  _distinct gardens_ contribute, anyone can start the feast — gather at the
  picnic table while it cooks. Finished meals join the ✨ Cookbook with
  everyone credited (never ranked).
- **Be neighborly:** 💬 chat, and emote — 👋 wave, 💛 heart, 🍲 share-a-dish.

## Run the tests

```sh
npm test              # 44 unit + integration tests (node:test)
npm run test:coverage # with V8 coverage report
npm run lint && npm run format:check
```

Integration tests boot a real server on port 8931 with `GROWTH_SCALE=40` and
drive two WebSocket clients plus an HTTP-registered agent through a full
play loop.

## Self-hosting

### Docker (recommended)

```sh
docker compose up -d --build
# → http://localhost:8080, world data in a named volume
```

### Small VPS, bare Node

```sh
git pull && npm ci --omit=dev
PORT=8080 node server/index.js
```

A systemd unit:

```ini
[Unit]
Description=Dome Gardens
After=network.target

[Service]
WorkingDirectory=/opt/dome-gardens
ExecStart=/usr/bin/node server/index.js
Environment=PORT=8080 BOTS=4
Restart=on-failure
User=domegardens

[Install]
WantedBy=multi-user.target
```

Put TLS in front with any reverse proxy (Caddy `reverse_proxy :8080`, or
nginx + certbot). The game works over plain HTTP on localhost/LAN; for
public internet, terminate TLS at the proxy — WebSockets upgrade through it
without extra config on Caddy, and on nginx with the usual
`Upgrade`/`Connection` headers.

### Scaling notes

One instance comfortably serves dozens of concurrent players (10 Hz batched
broadcasts, in-memory world). For more, run several instances behind a
load balancer with sticky sessions — world state is per-instance JSON, so
shard by neighborhood, not by player.

## PWA

Installable from the browser menu (Chrome/Edge/Safari "Add to Home Screen").
The service worker caches the app shell so the game _loads_ offline on slow
connections; playing naturally needs the connection.

## The neighborhood market 🏪

Dome Gardens carries the marketplace ideas of the Clean Food Network into a
cozy world. **Bushels 🌾** are the only currency, and they can only be
_earned by sharing_: donating to the commons (+1/unit), gifting a neighbor
(+2/unit), watering a neighbor's garden (+2), contributing to a recipe
(+1/unit), sharing in a completed feast (+5), and surplus harvests flowing
to the commons (+1/unit). Every new neighbor starts with 10 bushels.

- **Stalls:** take the grower's pledge, then list surplus crops at fixed
  fair prices (no haggling, no inflation). Listings escrow your crops.
- **Orders:** neighbors browse the stalls, add to a basket, and order.
  Producers deliver (food lands in the buyer's basket) or cancel with a
  full refund — no blame, ever.
- **Steward certificates 🌱🌿🌼🌾:** trust badges earned by helping acts,
  shown beside producer names — the cozy stand-in for compliance
  verification. Wealth never ranks you; helping does.
- **Bulletin:** the market panel shows demand insights computed from real
  neighborhood data (what recipes hunger for, what's plentiful, how the
  commons is doing).

## Mobile & aspect ratios

The HUD switches to a compact, thumb-friendly layout on phones (icon-only
action bar, walk pad above the bottom row, chat collapsed behind its toggle).
The decision and geometry live in `client/layout.js`; `test/layout.test.js`
verifies no HUD element overlaps and every touch target is ≥44px across
18:9, 16:9, 4:3, and 3:2 viewports (both orientations), including the
Samsung S25+.

## Migrating world state between servers

Cloud Run's disk is ephemeral, so fresh instances start from
`seed/recipes.json` (recipe boards, cookbook, commons). To move progress —
e.g. "the soup from this computer" — to the deployed server:

1. Copy the parts you want from your local `data/world.json` into
   `seed/recipes.json` (`recipes.boards`, `recipes.cookbook`, `commons`).
2. Commit and redeploy (`gcloud run deploy ...`). Fresh instances boot with
   that state; instances with an existing snapshot keep their own world.

## Watching who's playing

- **Locally:** `npm run players` — a table of every neighbor (visits, time
  played, last seen) plus a recent-activity feed, read straight from
  `data/world.json` + `data/actions.log`.
- **Live counts:** `GET /api/stats` — who is online right now (labeled
  human/bot/agent), unique players, join/leave totals.
- **Cloud Run logs:** every join/leave (with session length) is a structured
  JSON log line — `gcloud run services logs read dome-gardens --region us-west1`
  or the Cloud Console shows the live feed.

## For AI agents

External agents can register and play as first-class neighbors — move,
garden, share, cook — over a documented HTTP/WebSocket API. See
[AGENT_API.md](./AGENT_API.md) for the protocol and a worked full-loop
example.

## Project layout

```
server/    authoritative Node world (ws + http), bots, persistence
client/    three.js client (no build step; ES modules + import map)
shared/    protocol, crops, and recipe definitions used by both sides
public/    PWA manifest, service worker, icons
test/      node:test unit + integration suites
```

## Constitution deviations (deliberate)

This project follows `../CONSTITUTION.md` where compatible (tests, lint,
pinned deps, Docker, structured logs, `/health` + `/metrics`, rate limits,
data export/erasure). A few rules intentionally bend for a cozy game, per
the build prompt which takes precedence for gameplay:

- **Auth:** nickname + bearer token instead of OAuth — the prompt explicitly
  scopes identity to "a simple nickname + persisted identity token"; tokens
  are handles, not credentials.
- **HTTPS:** enforced at deployment (reverse proxy), not in the dev server.
- **i18n:** all UI strings live in `client/ui.js` for future extraction;
  full i18n is post-MVP.
- **Review before merge:** solo-maintained during the spike phase; every
  change is committed as a reviewable conventional-commit increment.
