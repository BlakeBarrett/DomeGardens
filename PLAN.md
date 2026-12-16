# Dome Gardens — Implementation Plan

A plan for building **Dome Gardens**, the cozy multiplayer garden-and-community game
described in [prompt.md](./prompt.md). The design thesis — collaborative living works,
abundance is meant to be shared — lives in the mechanics, not in messaging.

## Guiding principles (from the build prompt)

- **Playable beats complete.** Every increment must be playable. No scaffolding that
  does nothing yet.
- Minimal dependencies: vanilla Three.js + Node with `ws`. No game engine, no
  framework, no build-step-heavy tooling.
- No loss states, no punishing timers, no ranking. If a mechanic feels competitive,
  redesign it toward sharing.
- Phone-first performance: low-poly procedural geometry, capped draw distance,
  touch controls from day one.

## Architecture overview

```
dome-gardens/
├── server/
│   ├── index.js            # Node entry: HTTP + WebSocket server, static file serving
│   ├── world.js            # Authoritative world state (plots, commons, recipes, players)
│   ├── players.js          # Identity tokens, nicknames, persistence
│   ├── garden.js           # Planting/watering/harvest logic, seasonal growth
│   ├── commons.js          # Surplus flow, commons inventory, communal kitchen
│   ├── recipes.js          # Recipe definitions + multi-neighbor contribution tracking
│   ├── bots.js             # Bot neighbors: daily routines, gardening/sharing/cooking
│   ├── agent-api.js        # HTTP/WebSocket API for external AI agents
│   └── persist.js          # JSON-file snapshots + append-only action log
├── client/
│   ├── index.html          # Single entry, PWA shell
│   ├── main.js             # Three.js scene, camera, render loop
│   ├── net.js              # WebSocket client, state sync, interpolation
│   ├── input.js            # Keyboard + touch controls (virtual joystick on mobile)
│   ├── garden-view.js      # Plots, crops, growth visualization
│   ├── kitchen.js          # Communal kitchen + feast/gather UI
│   ├── chat.js             # Chat + emotes (hearts, dish-share, wave)
│   ├── ui.js               # Nickname flow, recipe book, commons panel
│   └── assets/             # Kenney-pack assets if used; otherwise procedural meshes
├── shared/
│   └── protocol.js         # Message schema shared by client and server (ES module)
├── public/                 # PWA: manifest.webmanifest, sw.js (service worker), icons
├── AGENT_API.md
├── README.md
└── package.json            # npm start → serves client + runs server
```

**Server model.** One Node process, in-memory authoritative world, JSON snapshots on a
timer + on shutdown, full state broadcast to each client on join, incremental diffs
afterwards. Dozens of concurrent players per instance — the bottleneck is broadcast
fan-out, so state updates are batched per tick (10 Hz sim tick) and diffed.

**Persistence.** `data/world.json` (snapshot) + `data/actions.log` (append-only).
SQLite only if JSON files ever prove insufficient; don't start there.

**Identity.** First connect: server issues a random token; client stores it in
localStorage; nickname is picked once and persisted. No accounts, no auth.

## Core data model (MVP)

- **Neighborhood:** one persistent world per server. A ring of garden plots around a
  central commons (kitchen + picnic table + big feast dome).
- **Plot:** `{ ownerId, x, z, cells: [{crop, plantedAt, wateredAt, stage}] }`.
  Growth is wall-clock-based with generous timings (minutes, not hours) and
  _no withering_ — absence never punishes.
- **Crop:** a handful for MVP — e.g. tomato, carrot, wheat, pumpkin, herb. Seasonal
  = visual variety + recipe flavor, not hard gating.
- **Recipe:** `{ id, name, ingredients: [{crop, count, fromDistinctGardens}],
feast }`. Advanced recipes require ingredients from _multiple_ distinct gardens —
  this is the structural mutual-aid mechanic.
- **Commons:** inventory any player can donate to; communal kitchen consumes from
  commons + direct contributions. Surplus past a soft cap auto-flows to commons.
- **Feast:** when a recipe's contributions complete, it becomes "cookable"; anyone
  can start the cook, then everyone gathers at the table for the shared meal
  (emote-heavy social moment), then it's added to the neighborhood cookbook.

## Milestones (each one is playable and shippable)

### M0 — Walk in the world (client skeleton + server hello)

- Node server serves static client over HTTP, accepts WebSocket connections.
- Three.js scene: ground plane, one geodesic dome (procedural: icosahedron subset or
  lathe/strut geometry), warm evening lighting (hemisphere + directional, soft fog).
- Third-person capsule avatar, WASD + virtual joystick touch controls, camera follow.
- Nickname prompt → token persisted → player appears with name.
- **Done when:** open on phone and desktop, walk around one dome.

### M1 — Garden loop, solo

- 6–12 plot cells in front of the dome; tap/click to plant, water, harvest.
- Growth stages over minutes, seasonal crop picker (simple radial menu).
- Harvest → inventory UI. Local-only for now.
- **Done when:** you can plant, water, and harvest a full circle of crops solo.

### M2 — Multiplayer presence

- Server-authoritative player positions; movement sent as input, replicated at 10 Hz
  with client interpolation. Join/leave notices ("Maple wandered in").
- See other players' domes/plots; simple chat (short messages) and three emotes:
  wave, heart, share-a-dish.
- **Done when:** two browsers, two domes, walking + chatting + emoting in real time.

### M3 — Sharing and the commons

- Plots yield harvestable crops; "donate" flow moves crops to your commons inventory
  and any neighbor's garden basket (gifts are optional, never required).
- Surplus auto-flow: harvests beyond a soft cap trickle into commons automatically.
- Commons shelf visualization: crates/jars appearing as the pile grows.
- **Done when:** two players harvest and watch a shared commons pile grow.

### M4 — Communal recipes and the first feast

- Three MVP recipes: e.g. Neighborhood Soup (2 gardens), Garden Pot Pie (3 gardens),
  Harvest Feast (4 gardens + commons staples).
- Contribution UI at the communal kitchen; progress visible to all ("3 of 4 gardens
  in"). Completion → cooking animation → gather-around-table moment → cookbook entry
  for the whole neighborhood.
- Cookbook UI: recipes the neighborhood has cooked together, with contributor names
  (celebrated, never ranked).
- **Done when:** two real players complete one recipe together end-to-end
  (acceptance criterion #2).

### M5 — Bot neighbors

- 3–5 scripted NPCs with daily routines: water gardens, harvest, walk to commons,
  donate, visit neighbors, emote. They can contribute ingredients to recipes.
- Bots never block progression and never take a player's slot in a recipe.
- **Done when:** solo play feels alive — a bot donates to a recipe you're finishing.

### M6 — Agent API

- HTTP: `POST /api/agents/register` (nickname), token-issued responses.
- WebSocket: same protocol as human clients, with `agent: true` flag; documented
  message schema for move, plant, water, harvest, share, donate, contribute, chat.
- `AGENT_API.md` with a worked example: one full loop
  (plant → harvest → share → cook) achievable via API alone.
- **Done when:** an external script (or an LLM agent with curl/wscat) completes the
  loop using only the documented API (acceptance criterion #4).

### M7 — PWA polish + deploy docs

- `manifest.webmanifest` (installable, maskable icons), service worker caching the
  app shell for offline load; world state naturally requires connection (that's fine
  — offline shell means it _loads_, not that it plays offline).
- Performance pass for phones: instanced meshes for crops, capped particle/light
  count, texture-free materials.
- README: local setup, `npm start`, self-hosting on a small VPS (systemd unit or
  Docker one-liner, reverse-proxy TLS note).
- **Done when:** install to phone home screen, loads offline shell, accepts criteria
  #1, #5, #6.

### M8 — Growing the community (stretch, post-MVP)

- More neighbors joining → new dome ring segments, more plots, decorations appear;
  the neighborhood visibly warms and grows (string lights at feast time, extra
  picnic tables).
- Weekly scheduled feast: collective choice of what to cook (simple vote UI).
- Load-testing toward "more players is an infrastructure problem, not a rewrite":
  multi-instance friendly world IDs, stateless reconnect, headless stress harness.

## Protocol sketch (shared/protocol.js)

Client → server: `join {nickname, token}`, `move {dx, dz, seq}`, `interact {kind,
target, payload}` (plant/water/harvest/donate/contribute/cook), `chat {text}`,
`emote {kind}`.
Server → client: `welcome {you, world}`, `playerJoined`, `playerLeft`,
`playerState {id, pos, rot}` (batched), `plotChanged`, `commonsChanged`,
`recipeChanged`, `feastStarted`, `chat`, `emote`.

All messages JSON; schema lives in one shared ES module so client and server can't
drift.

## Risks / design notes

- **Realtime sync scope creep:** cozy pacing means 10 Hz + interpolation is plenty;
  don't build rollback netcode.
- **Bot routines vs. recipes:** keep bots' contributions small and probabilistic so
  players always matter; bots fill gaps, they don't lead.
- **Multi-garden recipes with few players:** with only two players online, gate
  recipes at 2–3 distinct gardens so the MVP loop is achievable; scale gates with
  neighborhood size.
- **Trademark/name hygiene:** "Dome Gardens" checked clear of game names on Steam,
  itch.io, and general web search (2026-12-15); `domegardens.com` is registered by
  a third party — for a self-hosted PWA use e.g. `domgardens` or the VPS hostname.
- **No accounts:** the token is a bearer secret in localStorage; treat it as a
  nickname handle, not security. Fine for this scope per the build prompt.

## Acceptance criteria mapping

| #   | Criterion                                                       | Milestone |
| --- | --------------------------------------------------------------- | --------- |
| 1   | Phone + desktop from single `npm start`                         | M0, M7    |
| 2   | Two players garden, share, complete one recipe in real time     | M2–M4     |
| 3   | Bots act autonomously and contribute                            | M5        |
| 4   | External agent completes plant → harvest → share → cook via API | M6        |
| 5   | Installable PWA with offline shell                              | M7        |
| 6   | README + AGENT_API.md                                           | M6, M7    |
