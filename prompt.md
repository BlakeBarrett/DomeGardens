# Build Prompt: Cozy Community Game (title: "Dome Gardens")

## Vision

Build a cozy multiplayer web game about a small geodesic dome house and a shared
garden. You grow food, share it with your neighbors, and together — neighbor by
neighbor — unlock increasingly elaborate communal recipes.

The design itself is the message: **collaborative living works, and abundance is
meant to be shared.** No explicit political messaging, symbols, or lectures —
the values live in the mechanics:

- No competition: no PvP, no "who owns the most" leaderboards, no pay-to-win.
- Mutual aid is structural: advanced recipes require ingredients from
  _multiple_ neighbors' gardens, so cooperation is the only way forward.
- Shared abundance: surplus food flows automatically into a neighborhood commons;
  the communal kitchen is open to everyone; helping a neighbor never costs you.
- "From each according to ability, to each according to need": contributions are
  visible and celebrated but never ranked or required at a fixed rate.
- Decisions are collective: what the neighborhood plants, what gets cooked at the
  weekly feast — chosen together, e.g. at a gather-around-the-table moment.

## Tech stack

- **Client:** Three.js, 3/4-view camera, low-poly cute aesthetic, soft warm
  palette. Must run in desktop and mobile browsers with touch controls; ship as
  an installable PWA (offline shell so it loads on slow connections).
- **Server:** Node.js with WebSockets for real-time play. Simple authoritative
  server (it's a cozy game — no anti-cheat arms race needed). Persist world state
  in SQLite or JSON files.
- **Reach:** no app stores, no native builds. One codebase, runs everywhere there
  is a browser. Self-hostable on a small VPS.

## Core gameplay loop

1. **Tend** your plot: plant, water, harvest seasonal crops in your garden.
2. **Share:** bring harvests to neighbors and the neighborhood commons.
3. **Cook together:** contribute ingredients to communal meals. When enough
   neighbors contribute, the meal completes and everyone shares it — unlocking
   more elaborate recipes for the neighborhood cookbook.
4. **Grow the community:** more neighbors joined → bigger recipes, bigger
   feasts, a visibly growing and warmer neighborhood (more domes, more garden
   plots, decorations).

Progression is measured in _relationships and feasts_, not levels or gear.

## Multiplayer (MVP scope)

- Small persistent neighborhood world per server instance — dozens of
  concurrent players, not thousands. "MMORPG" is the long-term aspiration;
  design the server so more players are an infrastructure problem, not a
  rewrite.
- Real-time presence: see neighbors walking around, visiting gardens, sharing.
- Simple chat and emote/gesture system (hearts, sharing a dish, waving).

## Agents

- **Bot neighbors:** simple scripted NPCs with daily routines (gardening,
  cooking, sharing, visiting) so the world always feels alive, even solo.
- **Open agent API:** documented HTTP/WebSocket API so external AI agents can
  register and play as first-class players (move, garden, share, cook). Include
  a short `AGENT_API.md` and make sure one full loop is achievable via the API.

## Art

Low-poly, cute, cozy. Prefer procedural geometry or freely-licensed assets
(e.g. Kenney.nl packs) so no paid assets are required. Geodesic dome house,
small garden plots, communal kitchen, picnic-table gathering spot. Warm
evening light, gentle colors. Keep the scene light enough for phones.

## Deliverables / acceptance criteria

1. Playable in a phone and desktop browser from a single `npm start`.
2. Two players can garden, harvest, share food, and complete one communal
   recipe together in real time.
3. Bot neighbors act autonomously and visibly contribute to neighborhood life.
4. An external agent can connect via the documented API and complete one full
   loop (plant → harvest → share → cook).
5. Works as a PWA (installable, loads offline shell).
6. `README.md` with setup, run, and deploy instructions; `AGENT_API.md` with
   the agent protocol.

## Guardrails for the coding agent

- **Playable beats complete.** Build a small, genuinely fun vertical slice —
  one dome, one garden, a handful of crops, three recipes, a few bot neighbors —
  rather than scaffolding systems that don't do anything yet.
- No user accounts/auth beyond a simple nickname + persisted identity token.
- Keep dependencies minimal; prefer standard Three.js + Node.
- Cozy tone throughout: no timers that punish absence, no loss states, gentle
  pacing. If a mechanic would make players feel pressured or competitive,
  redesign it toward sharing.
- Commit working increments; the game should be playable at every step.
