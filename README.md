# Dome Gardens 🌱

![Dome Gardens world](docs/images/world.png)

A cozy multiplayer web game about a small geodesic dome house and a shared
garden. You grow food, share it with your neighbors, and together — neighbor
by neighbor — unlock increasingly elaborate communal recipes. Fish the
stream, feed the fish from the pier, cook chowder under a pagoda, step inside
your dome, and whisper to the neighbor beside you.

The design is the message: **collaborative living works, and abundance is
meant to be shared.** There is no competition here — no PvP, no leaderboards,
no loss states, no timers that punish absence. Advanced recipes require
ingredients from _multiple_ neighbors' gardens, so cooperation is the only way
forward, and surplus food flows automatically into a neighborhood commons.

| ![join](docs/images/join-en.png) | ![join es](docs/images/join-es.png) |
| --- | --- |
| Sign in, create an account, or wander in as a guest — in your browser's language | …and the same card in Spanish; every string in the game is translated |

## Contents

- [Quick start](#quick-start)
- [The world, mapped](#the-world-mapped)
- [How it is built](#how-it-is-built)
- [Playing](#playing)
- [Living inside your dome](#living-inside-your-dome)
- [The stream: fishing, the pier, and fish in the recipes](#the-stream-fishing-the-pier-and-fish-in-the-recipes)
- [Neighbors: bots, an LLM agent, and token spend](#neighbors-bots-an-llm-agent-and-token-spend)
- [The neighborhood market 🏪](#the-neighborhood-market-)
- [Accounts, slugs, profiles, and whispers 📮](#accounts-slugs-profiles-and-whispers-)
- [Hungriness 🍽️](#hungriness-️)
- [Languages](#languages)
- [Run the tests](#run-the-tests)
- [Self-hosting](#self-hosting)
- [World persistence (Cloud Run)](#world-persistence-cloud-run)
- [Watching who's playing](#watching-whos-playing)
- [For AI agents](#for-ai-agents)
- [Project layout](#project-layout)
- [Constitution deviations (deliberate)](#constitution-deviations-deliberate)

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
spends no tokens. The moment someone wand in, everyone wakes up.

### Configuration (env vars)

| var              | default        | meaning                                          |
| ---------------- | -------------- | ------------------------------------------------ |
| `PORT`           | `8080`         | HTTP + WebSocket port                             |
| `DATA_DIR`       | `./data`       | world snapshots + action log (gitignored)         |
| `BOTS`           | `4`            | number of bot neighbors (`0` disables)            |
| `GROWTH_SCALE`   | `1`            | crop growth speed multiplier (dev/test only)      |
| `WORLD_BUCKET`   | —              | GCS bucket for world snapshots (Cloud Run)        |
| `RESEND_API_KEY` | —              | enables real magic-link email (else dev mode)     |
| `EMAIL_FROM`     | Resend default | sender address for sign-in emails                 |
| `ADMIN_TOKEN`    | —              | unlocks `/api/admin/*` tools (unset = endpoints 404) |

## The world, mapped

![world map](docs/images/world-map.svg)

Everything communal sits on a golden plaza: the pagoda-crowned picnic table
where feasts happen, the kitchen (recipe book), the shared shed (seeds, tools,
and a neighbor-stocked stash), the market stall, and the commons shelf. Your
dome and garden sit in rings around the plaza — twelve plots per ring, three
rings deep, and invitees land right beside whoever invited them. Beyond the
flat living area the land rises into hills with a stream winding through them,
wooden piers at four fishing spots.

![the neighborhood](docs/images/world.png)

## How it is built

![architecture](docs/images/architecture.svg)

- **Server** (`server/`): one Node process — `node:http` + `ws`, no framework.
  An in-memory authoritative world (plots, inventories, market, recipe boards,
  accounts, bot roster) serialized to JSON snapshots. 10 Hz batched broadcasts
  keep bandwidth kind to phones.
- **Client** (`client/`): three.js through an import map, no build step. ES
  modules the browser loads directly; the service worker precaches the shell
  so the game _loads_ offline and deploys reach players immediately
  (network-first for everything the team owns). The landing page
  (`client/marketing.html`) is served at `/`; the game shell lives at
  `/game`, and returning neighbors are bounced straight there.
- **Shared** (`shared/`): protocol constants, crops, recipes, fishing tables,
  market rules, and the terrain heightfield — the single source of truth both
  sides import.
- **Tools** (`tools/`): the LLM neighbor harness and the players report.

The terrain is pure math (`shared/terrain.js`): the living area stays
perfectly flat so gameplay coordinates never change; hills and the stream
valley exist beyond it. Avatars and props ride the heightfield; the server
never needs to know about it.

**The front door.** People searching for "dome gardens" land on a bilingual
landing page (English + Spanish, switched by toggle or `?lang=es`). It is
static HTML — content without JS — with its own SEO surface: canonical URL
and sitemap at `domegardens.co`, hreflang alternates, Open Graph and Twitter
cards, JSON-LD (`VideoGame` plus a `FAQPage` that must match the visible
FAQ), `robots.txt`, and the PWA icons serving as favicons. Logged-in
visitors never see it: saved identity sends them straight to `/game`.

## Playing

- **Move:** WASD / arrow keys, or a touch walk pad on phones.
- **Tend:** tap/click a plot cell — empty cells open the crop picker (showing
  the seeds you hold), thirsty cells get watered (growth +25%), golden-ringed
  cells are ready to harvest. Crops never wither.
- **Share:** the 🧺 Commons panel donates to the neighborhood pile; harvests
  past your basket's soft cap flow there automatically. The 🛖 shed gives a
  daily seed ration, lends tools forever, and accepts your surplus seeds back
  for neighbors to take.
- **Cook together:** the 📖 Recipes panel shows communal boards with live cook
  progress. When enough _distinct gardens_ contribute, anyone can start the
  feast — gather at the pagoda table while it cooks; a TA-DA confetti burst
  announces the finished meal in the ✨ Cookbook with everyone credited.
- **Be neighborly:** tap a person for their card (pronouns, story stats),
  then share, invite them inside your dome, or whisper. 💬 plaza chat, emotes
  — 👋 wave, 💛 heart, 🍲 share-a-dish.
- **Helping:** water a neighbor's thirsty crops (they hear thank-yous), gift
  crops/seeds/tools, contribute ingredients, donate to the commons. Helping
  earns bushels and steward badges; wealth never ranks you.

## Living inside your dome

![inside a dome](docs/images/inside.png)

Tap your dome — or the door button that offers itself when you stand beside
any dome — and step inside a cozy room: table, stools, a shelf of preserves,
lamplight. Look around; 🚪 step outside when you're done. Neighbors can visit
yours only if you invited them (the gift card's "Invite to my dome" writes a
server-side guest list). While you're inside, the house hides its outer shell,
the pagoda fades if you stand under it, and passing neighbors tuck themselves
away so nobody's capsule fills your view. Domes that fall between you and the
camera fade out for the same reason.

## The stream: fishing, the pier, and fish in the recipes

![the pier](docs/images/pier.png)

Walk past the gardens to the piers. Tap one and choose:

- **Cast off 🎣** — wait for the bobber, tap when it dips. Minnows, perch,
  trout, catfish, a rare golden koi, and the occasional old boot (the pond
  respects your honesty). Catches join your basket _and_ your story board.
- **Feed the fish 🌾** — scatter a seed from the pier. For five minutes the
  shy catches grow likelier: uncommons and rares weigh more, commons weigh the
  same. Cozy, never punishing: a miss just means the fish keeps its secret.

Fish are an ingredient: **Harbor Chowder** and **Riverside Rice Bowl** ask for
pier catches alongside garden crops, so anglers and gardeners cook together.
Bot neighbors go fishing too — walk past a pier and you may see a bobber
already casting.

## Neighbors: bots, an LLM agent, and token spend

Four scripted bot neighbors (Marigold, Thistle, Rowan, Petrel) tend gardens,
keep the market stalls alive, help at the commons, fish the stream, answer
plaza chat, and — so you can feel needed — **ask you for the last few
ingredients** of a recipe board you hold. New neighbors arrive with a few
harvests to their name precisely so those asks have something to ask about.

On top of them runs an **LLM neighbor** (`tools/llm-neighbor/`): a first-class
player driven by a small chat model, chatty, helpful, and presence-gated. It
rests (disconnects, zero spend) whenever no human is online.

### How many tokens per 24 hours?

The agent records every completion's usage into hourly buckets and exposes
the rolling 24-hour total on its status endpoint:

```sh
# locally (when run with PORT set) or in the cloud:
curl -s https://dome-gardens-neighbor-<hash>.us-west1.run.app/ | jq .usage24h
# { "prompt": 12345, "completion": 2345, "total": 14690, "calls": 61 }

# or from Cloud Run logs (each call logs nothing; the daily picture
# comes from the status endpoint above):
gcloud run services describe dome-gardens-neighbor --region us-west1 \
  --format 'value(status.url)'
```

Rough scale: one thinking turn is ~300 prompt + ≤300 completion tokens, and
turns only happen while humans are connected — a quiet day with a few players
is a few thousand tokens; a busy evening might be tens of thousands. The
workspace key lives in `~/.dome_gardens_alibaba` (see `tools/deploy-neighbor.sh`).
The buckets live in memory, so the window resets on redeploy; for billing
truth, the provider's console is the source of record.

## The neighborhood market 🏪

Dome Gardens carries the marketplace ideas of the Clean Food Network into a
cozy world. **Bushels 🌾** are the only currency, and they can only be
_earned by sharing_: donating to the commons (+1/unit), gifting a neighbor
(+2/unit), watering a neighbor's garden (+2), contributing to a recipe
(+1/unit), sharing in a completed feast (+5), surplus harvests flowing to the
commons (+1/unit), stocking the shed (+1/unit). Every new neighbor starts with
10 bushels.

- **Stalls:** take the grower's pledge, then list surplus crops at fixed fair
  prices (no haggling, no inflation). Listings escrow your crops.
- **Orders:** neighbors browse the stalls, add to a basket, and order.
  Producers deliver (food lands in the buyer's basket) or cancel with a full
  refund — no blame, ever.
- **Steward certificates 🌱🌿🌼:** trust badges earned by helping acts, shown
  beside producer names — the cozy stand-in for compliance verification.
- **Bulletin:** demand insights computed from real neighborhood data (what
  recipes hunger for, what's plentiful, how the commons is doing).

## Accounts, slugs, profiles, and whispers 📮

Guest play is still the default: pick a nickname, wander in. But signing in
with a **magic link** (email, no password) gives a neighbor progress across
devices, a public slug (`https://<host>/u/grace`), and the story board. Sign
in and sign up are distinct routes: sign-in reaches existing accounts,
sign-up reaches new ones, and each refusal points at the other route with
guidance. Taken names are refused, never suffixed.

The profile page's "join as their neighbor" link drops friends' plots right
beside yours — and waves them in: the inviter's avatar throws a 👋 and the
neighborhood posts a welcome naming them.

Your **story board** tracks meals cooked together, harvests by crop, fish
caught, donations, ingredients given, and the person-to-person helping ledger.
It's a personal gratitude board, not a leaderboard.

**Whispers 💬** are 1:1 chat: tap a neighbor → Whisper. Whispers route to
exactly one neighbor (the plaza log never sees them); bots answer whispers
privately a beat later.

Magic-link email uses [Resend](https://resend.com) when `RESEND_API_KEY` is
set. Without a key the server logs the link instead — handy for local dev.

## Hungriness 🍽️

A slow creep, one point per two minutes, capped at ten: your Hungriness. It
lives in the basket bar on screen (🍽️ n/10) and on your story board. Nothing
bad happens at ten — the number just invites you to the table. Take a seat
during a feast (tap the pagoda table) and when the meal is ready, everyone
seated resets to zero, with a notice naming them. When a feast starts and
your Hungriness is above zero, you get one gentle nudge — never a nag.

## Languages

Every generated string lives in `client/i18n.js` (English + Spanish), keyed,
with parameter interpolation and a content-name layer for crops, recipes,
fish, ranks, and paints. The join card follows the browser's locale list;
the profile panel keeps a manual switcher. Server notices, bulletins, and bot
chatter carry keys so they translate too. `test/i18n.test.js` enforces that
both dictionaries stay in lockstep and that every markup key resolves.

## Run the tests

```sh
npm test              # 213 unit + integration tests (node:test)
npm run test:coverage # with V8 coverage report
npm run lint && npm run format:check
```

Integration tests boot a real server on port 8931 with `GROWTH_SCALE=40` and
drive WebSocket clients plus an HTTP-registered agent through a full play
loop: join, move, chat, whisper, feast, fish, sign in via the logged
magic link, claim a slug.

## Self-hosting

Your own village on your own hardware: a home server or Raspberry Pi on the
LAN, a private-cloud VM, or an on-prem box at the office. The game is one
container and one JSON file of world state. (These are the instructions the
landing page links to.)

### Docker (recommended)

```sh
docker compose up -d --build
# → http://localhost:8080, world data in a named volume
```

Or straight from the published image (DockerHub is the primary home; Quay
mirrors the same tags):

```sh
docker run -d --name dome-gardens \
  -p 8080:8080 \
  -v dome-gardens-world:/app/data \
  -e BOTS=4 \
  --restart unless-stopped \
  docker.io/blakebarrett/dome-gardens:latest
```

World state lives in `/app/data` (or in `WORLD_BUCKET` on Google Cloud
Storage — see [Configuration](#configuration-env-vars)); mount it wherever
your backups live. The container honors the same env vars as a bare-node
run: `PORT`, `BOTS`, `DATA_DIR`, `RESEND_API_KEY` (magic-link email; without
it the link lands in the server log), `ADMIN_TOKEN`, `GROWTH_SCALE`.

### Publishing the image

`tools/publish-image.sh [registry]` builds and pushes three tags — the
package version, the git sha, and `latest`:

```sh
docker login
./tools/publish-image.sh                              # docker.io/blakebarrett
./tools/publish-image.sh quay.io/blakebarrett         # same tags on Quay
```

For other architectures (a Pi home server), build for that box with
`docker buildx build --platform linux/arm64 …` on or for it.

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
broadcasts, in-memory world). For more, run several instances behind a load
balancer with sticky sessions — world state is per-instance JSON, so shard
by neighborhood, not by player.

## PWA

Installable from the browser menu (Chrome/Edge/Safari "Add to Home Screen").
The service worker precaches the app shell so the game _loads_ offline on slow
connections; playing naturally needs the connection. Deploys reach players
immediately: everything the team owns is fetched network-first.

## World persistence (Cloud Run)

Cloud Run's instance disk is ephemeral, so set `WORLD_BUCKET` to a GCS bucket
(e.g. `gs://dome-gardens-world`, bucket-scoped `storage.objectAdmin` for the
compute service account). The server loads the newest snapshot from the
bucket on boot and saves every 30s + on shutdown — **world progress survives
deploys and restarts**. Local/dev runs fall back to `DATA_DIR` automatically.

The seed file (`seed/recipes.json`) only matters for the very first boot of
an empty bucket. After that, the bucket is the source of truth. Recipes added
after a snapshot was written backfill their own boards on load, so new
content never bricks an old world.

## Migrating world state between servers

Copy `data/world.json` into the target's bucket as `world.json`, or import
parts you want into `seed/recipes.json` (`recipes.boards`,
`recipes.cookbook`, `commons`) and redeploy — seeds apply only when the
instance has no snapshot of its own.

## Watching who's playing

- **Locally:** `npm run players` — a table of every neighbor (visits, time
  played, last seen) plus a recent-activity feed.
- **Live counts:** `GET /api/stats` — who is online right now (labeled
  human/bot/agent), unique players, join/leave totals.
- **Cloud Run logs:** every join/leave (with session length) is a structured
  JSON log line — `gcloud run services logs read dome-gardens --region us-west1`.

## For AI agents

External agents can register and play as first-class neighbors — move,
garden, share, cook, whisper — over a documented HTTP/WebSocket API. See
[AGENT_API.md](./AGENT_API.md) for the protocol and a worked full-loop
example.

## Project layout

```
server/    authoritative Node world (ws + http), bots, persistence, admin
client/    three.js client + marketing landing (no build step; ES modules)
shared/    protocol, crops, recipes, fishing, market, terrain — both sides
public/    PWA manifest, service worker, icons, robots.txt, sitemap.xml
tools/     LLM neighbor harness, players report
docs/      images for this README
test/      node:test unit + integration suites (213)
seed/      founding world for an empty bucket
```

## Constitution deviations (deliberate)

This project follows [CONSTITUTION.md](CONSTITUTION.md) where compatible
(tests, lint, pinned deps, Docker, structured logs, `/health` +
`/metrics`, rate limits, data export/erasure). A few rules intentionally
bend for a cozy game, per the build prompt which takes precedence for
gameplay:

- **Auth:** guests use nickname + bearer token (handles, not credentials);
  optional magic-link email accounts (Blake's choice over OAuth — no
  Google-console review friction for a small friend group; passwords never
  touch the server).
- **HTTPS:** enforced at deployment (reverse proxy), not in the dev server.
- **i18n:** shipped (en/es) — originally planned post-MVP; the dictionary and
  its parity tests landed early because Spanish-speaking neighbors mattered.
- **Review before merge:** solo-maintained during the spike phase; every
  change is committed as a reviewable conventional-commit increment.

---

© 2026 Blake Barrett. Dome Gardens is a love letter to small shared worlds —
go tend something. 🌱