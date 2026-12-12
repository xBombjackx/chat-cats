# Chat Cats — Architecture Review & Stack Recommendations (`v0.2` → `v1.0`)

> **Status (`v0.3.0` Implemented):** All `$0` local-first architectural remediations (`WS-1`–`WS-6`) are now shipped: `ws@^8.23.2` sole runtime dependency (`0` audit vulns; `tmi.js` replaced by `server/twitch-irc.js`), `server/moderation.js`, SQLite `v2` (`links` table + nested `db.tx()` + prepared statements + batched `setPositions`), `server/hub.js` (primary lease + failover + backpressure + 30s ping/pong reaper + `roster`/`8 Hz` `state`), modular `overlay/src/*.js` (15 ES modules), vendored Three.js `0.187.0` + local Nunito font, `BoneBuilder` vertex-color merging, `InstancedMesh` `ParticlePool`, GPU-composited `--tx`/`--ty` labels, and `CHATCATS_DATA_DIR` separation.

Blunt technical audit of the current `v0.2.0` codebase, ranked architectural bottlenecks with exact file/line citations, and opinionated stack-change verdicts (**KEEP / UPGRADE / REPLACE / REJECT**).

Companion product & distribution roadmap: **[ROADMAP.md](ROADMAP.md)** · Step-by-step `$0`-cost implementation plan: **[PLAN.md](PLAN.md)**.

---

## 1. Executive Verdict — "Strong Core, Fragile Edges"

### What `v0.2.0` Nails Architecturally (Do Not Break These)
1. **Flyweight Geometry & Material Memoization (`overlay/cats.js:41-59`):** `_geos` and `_mats` cache every `BoxGeometry`, `CylinderGeometry`, `SphereGeometry`, `ConeGeometry`, `TorusGeometry`, `CircleGeometry`, `PlaneGeometry` (`decal`), and material across the entire page lifetime. Repeated `cat.build()` / `removeCat()` cycles leak zero GPU memory.
2. **Uniform Voxel Species Rig Contract (`overlay/cats.js:64-142`):** Every species (`cat`, `dog`, `raccoon`, `otter`) creates the exact same scene-graph skeleton (`body` at `0.72 * SIZES`, `head` at `headPos`, `ears[2]`, `eyes[2]`, `legs[4]` at `y=0.4`, `tail`, `tongue`, `hatG`, `h`). All 20+ animations are species-agnostic, so adding a species takes ~25 lines and zero animation rewrites.
3. **3D Frustum-Unprojected No-Go Zones (`overlay/cats.js:926-959`):** Unprojecting screen rects at both foot level (`y=0`) and head height (`CAT_H = 2.1`) into floor-space convex quads (`zoneQuads`), resolved in one unified 2-iteration constraint loop (`overlay/cats.js:1325-1335`), keeps pets out of webcams and alerts without a heavy 3D physics engine.
4. **Built-In `node:sqlite` (`server/db.js:4-7`):** Using `DatabaseSync` with `PRAGMA journal_mode=WAL` avoids `better-sqlite3` / `node-gyp` C++ compilation pain on Windows and makes Node Single Executable Application (SEA) packaging viable.
5. **Fast Headless Scene Invariant Suite (`test/smoke.mjs:226-435`):** Sandboxing `overlay/cats.js` in `node:vm` against a lightweight `THREE` + DOM stub validates decal face bounds across all `4 species × 7 patterns` and `5 rooms × 3 holidays` in `< 200ms` with zero Playwright/Chromium overhead.

### Where the Architecture Breaks on the Path to `v1.0`
- **Client-authoritative `primary` split-brain:** Multi-scene OBS setups or opening a Chrome preview tab alongside OBS causes divergent simulations, stalled `/play` streams, and unresolved Twitch Predictions when Chrome throttles background tabs.
- **Dependency security & rot:** `ws@8.21.3` has a live **High-Severity DoS CVE (`GHSA-37g9-w4hg-h9qr`)**, and abandoned `tmi.js@1.8.5` pulls 5 of the 6 packages in `node_modules` (including legacy `node-fetch@2`).
- **SQLite hot-path stalls:** Unbatched 200-row `pos` autocommit storms, dynamic `db.prepare()` inside per-command helpers, a 5,000-token `links` JSON blob parsed on every `/play` `hello`, and an unbounded `rels` table dump sent to `/play` clients that never run AI.
- **Render & code-size ceilings:** `32–48` WebGL draw calls per cat + unpooled rain/snow/confetti meshes + `left`/`top` DOM label layout thrash inside a 1,360-line (`154 KB`) global-scope `overlay/cats.js` monolith.

---

## 2. Deep-Dive Architectural Defect & Bottleneck Audit (`P0` → `P2`)

### 1. `[P0]` Client-Authoritative `primary` Split-Brain, Multi-Scene OBS Desync & Background-Tab Freeze
- **Citations:** `server/index.js:339,359,367,423-428,434`, `overlay/cats.js:992-996`.
- **Root Cause & Failure Modes:**
  - `server/index.js` holds zero simulation state. Whichever overlay WebSocket connects first wins `primary ??= c` (`server/index.js:359`). Only `primary` streams `8 Hz` `state` to `/play`, opens/resolves **real Twitch Predictions** (`case 'race'` at `server/index.js:424`), and persists `pos`, `rel`, `stat`, `photo`, and `banner`.
  - **Desync:** If a streamer opens `http://localhost:8080/` in Chrome to draw zones (`ov1` = `primary`) while OBS runs `ov2`, unseeded `Math.random()` in `cats.js` makes `ov1` and `ov2` diverge within seconds — different cat positions, different Box Roulette / Cat Race winners, and different fights.
  - **Background Freeze:** When Chrome backgrounds `ov1`, Chromium throttles `requestAnimationFrame` to `0–1 Hz`. `/play` freezes completely, `race.update()` stalls so **live Twitch Predictions (`onRace`, `server/index.js:181-195`) never resolve**, and `pos` snapshots stop.
  - **Scene-Switch Amnesia:** If OBS has *"Shutdown source when not visible"* ticked, switching scenes destroys active minigames, `hunger`, and `raceCrown` state.
- **Architectural Fix:**
  1. **Lease + Priority Election:** Prefer `?ui=0` (OBS Browser Source) over editor tabs for `primary`. Require a `1 Hz` render-tick heartbeat (`dt < 0.5s`); if `primary` stalls for `> 2s`, auto-promote a healthy connected overlay.
  2. **Auto-Mirror for Secondary Overlays:** Reuse `/play`'s existing `applyState(m)` (`overlay/cats.js:997`). Any non-`primary` overlay runs in mirror mode (`mirror = true`, receiving `state` from `primary`) and seamlessly promotes to full AI simulation from its current mirrored coordinates if `primary` disconnects.
  3. **Server-Seeded Minigame RNG:** Attach a `seed` (`crypto.randomInt(2**31)`) to `event` / `chat` broadcasts in `server/index.js`, and drive minigame randomness (`race`, `boxroulette`, `catniproulette`, `wrestlemania`, `beds`, `rlgl`) through a 6-line `mulberry32(seed)` PRNG.

```mermaid
sequenceDiagram
    participant OBS as "OBS Overlay (?ui=0)"
    participant Tab as "Chrome Setup Tab (Secondary)"
    participant Hub as "Local Hub (server/index.js)"
    participant Play as "Companion (/play)"

    OBS->>Hub: "hello {role:'overlay', headless:true}"
    Hub-->>OBS: "role: primary (lease 2s)"
    Tab->>Hub: "hello {role:'overlay', headless:false}"
    Hub-->>Tab: "role: mirror (follows primary)"
    loop "Every 125ms (8 Hz)"
        OBS->>Hub: "state (compact kinematics)"
        Hub-->>Tab: "state (auto-mirror)"
        Hub-->>Play: "state (backpressure-guarded)"
    end
    Note over OBS,Hub: "If OBS unloads or stalls >2s:"
    Hub-->>Tab: "promote: primary (resumes AI from mirrored state)"
```

---

### 2. `[P0]` Dependency Security Vulnerability & Abandoned `tmi.js` Tree
- **Citations:** `package.json:12-15`, `package-lock.json:18-93`, `server/twitch.js:1-22`.
- **Root Cause:**
  - `npm audit` flags **High-Severity CVE `GHSA-37g9-w4hg-h9qr`** on `ws@8.21.3` (`ws 8.0.0 - 8.22.2`: memory exhaustion DoS via unbounded automatic pong responses) — directly reachable from the internet whenever `TUNNEL=1` is enabled.
  - `tmi.js@1.8.5` is unmaintained (~5 years stale) and accounts for **5 of the 6 packages in `node_modules`** (`tmi.js`, `node-fetch@2.7.0`, `whatwg-url@5.0.0`, `tr46@0.0.3`, `webidl-conversions@3.0.1`), even though `server/twitch.js` only uses 15 lines of anonymous read-only IRC.
- **Architectural Fix:**
  - Upgrade `ws` to `^8.22.3+` immediately.
  - Delete `tmi.js`: use **Twitch EventSub `channel.chat.message` + `channel.chat.clear_user_messages` + `channel.chat.message_delete` + `channel.chat.clear`** on the existing `server/eventsub.js` socket when OAuth-connected, backed by a **~55-line pure `ws` anonymous IRC client** (`wss://irc-ws.chat.twitch.tv:443`, `NICK justinfan...`, parsing `PRIVMSG`, `CLEARCHAT`, `CLEARMSG`) when running unauthenticated. Runtime `node_modules` shrinks to **1 package (`ws`)**.

---

### 3. `[P1]` SQLite Hot-Path Anti-Patterns
- **Citations:** `server/db.js:44-56`, `server/index.js:67,87,128-130,146-150,360-361,425`.
- **Four Concrete Bottlenecks & Fixes:**
  1. **`pos` Autocommit Storm (`server/index.js:425`):** Looping `db.setPos(k, x, z)` for up to 200 cats every 20s runs up to 200 separate implicit synchronous SQLite transactions on the Node event loop. Wrap batch updates in `BEGIN IMMEDIATE ... COMMIT` (`db.setPositions(list)`), cutting write time ~50×.
  2. **Dynamic `db.prepare()` Per Chat Command (`server/db.js:51-55`, `server/index.js:67,128`):** `statOf`, `usage`, `chatter`, `setRel`, and `rels` re-compile SQL on every call (`3×` per `!command`). Pre-compile all statements once in `openDb()` (replace `usage(day, ${col})` string interpolation with 3 whitelisted prepared statements for `commands`, `minutes`, `events`).
  3. **`links` 5,000-Token JSON Blob in `kv` (`server/index.js:146-150,361`):** Every `/play` `hello` parses a single `kv` JSON blob holding up to 5,000 linked users (`~600 KB`), and every `!link` re-serializes the entire blob. Move to an indexed table:
     ```sql
     CREATE TABLE IF NOT EXISTS links (
       token TEXT PRIMARY KEY,
       key TEXT NOT NULL,
       platform TEXT NOT NULL,
       user TEXT NOT NULL,
       id TEXT NOT NULL,
       created INTEGER NOT NULL
     );
     ```
  4. **Unbounded `rels` Table Dump on `init` (`server/db.js:52`, `server/index.js:87,360`):** `initPayload()` sends the *entire* historical `rels` table (and `zones`) to every `/play` client — even though `/play` runs `mirror=true` and never runs AI or uses `rels`/`zones`. Over months ($O(U^2)$ pairs), `init` bloats to megabytes. Split `initPayload(role)`: omit `rels` and `zones` for `role === 'play'`, prune `ABS(d) < 0.05`, and scope `rels` to active/recent cats (`LIMIT 2000`).

---

### 4. `[P1]` WebSocket Backpressure, Missing Zombie-Socket Reaper & Redundant `8 Hz` Wire Format
- **Citations:** `server/index.js:56-63,338-438`, `overlay/cats.js:993-996`.
- **Issues:**
  - **Zombie `/play` Sockets:** `wss` has no `ws.ping()` / `pong` liveness sweep. Mobile browsers that drop NAT silently never fire `close`, permanently leaking `status.players` slots until `MAX_PLAYERS = 50` locks out real viewers (`"room is full"`).
  - **Unbounded Backpressure:** `broadcast()` (`server/index.js:58`) calls `c.ws.send(s)` without checking `c.ws.bufferedAmount`. One stalled LTE viewer can buffer megabytes of stale `8 Hz` `state` frames in Node RAM.
  - **Triple-Serialization & Full-Look Resend:** Every `125 ms`, `overlay/cats.js:994-996` builds every cat's full `look` string (`orange/green/tabby/crown/adult/cat/glasses/peach`), calls `JSON.stringify` for `payload === lastState`, calls `JSON.parse(payload)` to pass into `net.send()` which `JSON.stringify`s it again, and `server/index.js:349,367` `JSON.parse`s and re-`JSON.stringify`s it a third time.
- **Fixes:**
  - Add a 30s `ws.ping()` / `isAlive` reaper on `wss`.
  - Drop unreliable `state` frames for slow clients when `c.ws.bufferedAmount > 65536`.
  - Separate reliable **Roster/Look events** (`roster` sent on connect/spawn/restyle/leave) from compact **`8 Hz` Kinematic Ticks** (`[shortId, x, z, facing, elev, stateBits, bubble?]`), cutting wire bandwidth by **~75–80%** (`~350 B/tick` vs `~1.8 KB/tick` for 25 cats — critical for Phase 4's Cloud Relay).

---

### 5. `[P1]` Monolithic 1,360-Line Global-Scope `overlay/cats.js`
- **Citations:** `overlay/index.html:214-216`, `overlay/cats.js` (`154 KB`), `overlay/net.js`, `overlay/sound.js`.
- **Root Cause:** Three classic `<script>` tags communicate through ~25 mutable top-level globals (`MAX_CATS`, `zones`, `SPECIES_MODE`, `window.onPadMsg`, `window.playCam`, etc.) with dense multi-statement single lines (which previously caused comment-swallowing bugs like commit `be81f94`). Adding Phases 0–4 directly into `cats.js` will push it past 2,800 lines.
- **Fix:** Split into focused **native browser ES modules** (`<script type="module" src="src/main.js">`) with explicit `import`/`export` and a single shared `state` module — **zero bundler required in dev**.

---

### 6. `[P1]` OBS CEF Draw-Call Multiplication, Unpooled Particles & DOM Label Thrash
- **Citations:** `overlay/cats.js:67-193,363-375,668,1339-1350`.
- **Quantitative Analysis:**
  - Each `Cat` creates **32–48 separate `THREE.Mesh` objects** (`32–48` WebGL draw calls per cat: 6 meshes for eyes alone, 8 for legs, 2–8 decals, 2–9 accessory boxes, etc.). At `40–100` cats + room + weather (`fishes` spawns new `THREE.Mesh` boxes every frame in rain/snow at `cats.js:1350`), OBS CEF issues **1,800–5,000+ draw calls/frame** plus `style.left`/`top` DOM layout recalculations at uncapped refresh rate (144/240 Hz).
- **Fixes:**
  1. **Per-Bone Vertex-Color Geometry Merging:** Merge static co-moving boxes inside each rigid bone (`torso`, `head`, `leg × 4`, `tail`) into cached `BufferGeometry` with vertex colors — cutting **35–48 draw calls/cat down to ~6–8 draw calls/cat (6× reduction)** while keeping 100% of procedural voxel code and bone animations.
  2. **`THREE.InstancedMesh` Particle Pool:** Replace `fishes`/confetti/rain/snow mesh allocations with one pre-allocated `InstancedMesh` (`max 256`, **1 draw call, 0 GC churn**).
  3. **Compositor-Only Labels + Eco Mode:** Switch `updateLabels()` (`overlay/cats.js:373`) to `transform: translate3d(sx, sy, 0)` with `0.5px` dirty check, plus `?fps=30` frame-rate cap.

---

### 7. `[P2]` Untracked `setTimeout` Choreography Race Conditions
- **Citations:** `overlay/cats.js:537,613,618-626,651-658,748-756,1232-1250`.
- **Concrete Bug:** In `!pet` (`overlay/cats.js:537`), `setTimeout(()=>{ cat.noCollide=other.noCollide=false; }, 1800)` fires unconditionally. If `race` or `tug` starts 0.5s later (setting `cat.noCollide = true`), the stale `!pet` timeout silently re-enables collisions mid-race. The same hazard exists across `doorbell`, `catnip`, `wrestle`, and `musicalBeds` on `clearcats` or rapid events.
- **Fix:** Replace untracked `setTimeout` chains with a tiny frame-driven scheduler (`after(sec, fn, scope)` ticked by `dt` inside `frame()`, keyed to `cat.actionSeq` / `eventSeq`) so `giveUp()`, `game.end()`, and `clearcats()` deterministically cancel stale steps — and unit tests can fast-forward choreography without real timers.

---

### 8. `[P2]` Long-Stream Web Audio Hygiene & External CDN SPOFs
- **Citations:** `overlay/sound.js:16-39`, `overlay/index.html:9,212`.
- **Fixes:**
  - Add `o.onended = () => g.disconnect()` (and `s.onended = () => g.disconnect()`) in `overlay/sound.js` so short-lived Web Audio nodes disconnect cleanly during 8–12 hour OBS CEF sessions.
  - Vendor `Three.js` and `Nunito` woff2 fonts locally so overlays survive `cdnjs` outages and pass Twitch Extension CSP (`script-src 'self'`).

---

## 3. Stack Change Recommendations (Opinionated Decision Matrix)

| # | Stack Layer | Current (`v0.2.0`) | Verdict | Target Stack | Blunt Rationale |
|---|---|---|---|---|---|
| **1** | **Twitch Chat** | `tmi.js ^1.8.5` (abandoned 2021) | **REPLACE** | **EventSub `channel.chat.*`** (OAuth) + **~55-line `ws` IRC fallback** (anon) | Drops 5 of 6 `node_modules` packages (`node-fetch@2`, etc.), adds native ban/delete hooks, keeps 0-token read-only mode. |
| **2** | **WebSocket Server** | `ws@8.21.3` (High CVE) | **KEEP & UPGRADE** | **`ws ^8.22.3+`** (sole npm runtime dep) | Node 22/24 lacks a built-in WS *server*. `ws` is pure JS and SEA-safe. Reject Socket.IO (bloat) and `uWebSockets.js` (C++ addon breaks SEA). |
| **3** | **Client Modules** | Single global `overlay/cats.js` | **CHANGE** | **Native Browser ESM** (`<script type="module">`) + optional `esbuild` release zip | Clean modular code and instant `F5` reload with zero dev bundler. Only run `esbuild` when building the Phase 4 Twitch Extension zip. |
| **4** | **3D Engine** | `Three.js r128` (`cdnjs`) | **UPGRADE CAREFULLY** | **Local vendored `three.module.min.js` (`r170+` WebGL2 ESM)** | Removes CDN SPOF + satisfies Twitch Extension CSP + faster WebGL2 in modern OBS CEF. **Watch color-management pitfall below!** Reject R3F / Babylon.js. |
| **5** | **Type Safety** | Plain JS (`.js`) | **ADD JSDOC `checkJs`** | **Plain ESM `.js` + `jsconfig.json` (`checkJs: true`) + JSDoc protocol types** | Catches server↔overlay WS schema drift in IDE/CI (`tsc --noEmit`) with **zero build/transpile step**. Reject full `.ts` compile pipeline. |
| **6** | **Frontend UI** | Vanilla HTML/CSS/DOM | **KEEP** | **Vanilla HTML/CSS + extracted `server/admin.js`** | `< 350` lines of UI bindings. React/Vue/Svelte/Tailwind add build complexity and OBS CEF weight for zero user win. |
| **7** | **Backend HTTP / Runtime** | Node `22.13+` + `node:http` | **KEEP** | **Node `22/24 LTS` + tiny 25-line route table** | ~10 endpoints don't justify Express/Fastify. Stock Node LTS beats Bun on Windows/Steamworks/SEA predictability. |
| **8** | **Database** | Built-in `node:sqlite` | **KEEP & HARDEN** | **`node:sqlite` + `PRAGMA user_version` migrations, `db.tx()`, `links` table** | Zero `node-gyp`, works inside Node SEA `.exe`, handles 10k+ writes/sec once batched. Reject `better-sqlite3` / Prisma / Drizzle. |
| **9** | **Desktop / Steam Shell** | `start.bat` + manual Node | **CHANGE (Phase 2/4)** | **Tauri v2 tray shell + Node SEA sidecar** (`steamworks-rs` for Steam Cloud) | ~35–45 MB disk / ~50 MB RAM vs. Electron's ~150 MB disk / ~220 MB RAM. **Reject Electron.** |
| **10** | **Cloud Relay** | Local `cloudflared` (`TUNNEL=1`) | **DEFER (`$0` Budget Rule)** | **Stay 100% local (`localhost` OBS + chat/Points + optional free quick-tunnel)** | Cloudflare Durable Objects require a paid Workers plan (`$5+/mo`). Ignore until post-revenue; `!cats` Twitch chat auto-reply solves rotating free URLs at `$0`. |

### Critical Technical Notes on the Three Riskiest Stack Calls

#### A. Three.js `r128` → `r170+` Color-Management & Lighting Trap
Do **not** swap `three.min.js` `r128` for `r170+` blindly:
- Three.js `r152+` enabled linear `ColorManagement` (`SRGBColorSpace`) by default, and `r155–r165` removed `useLegacyLights` (multiplying light attenuation/intensity math by $\pi$).
- Dropping `r170+` onto the existing `COLORS` hex table and `hemi` (`0.9`) / `sun` (`0.8`) intensities in `overlay/cats.js:16-17,25-26` will wash out or darken every cozy pastel fur color and room wall.
- **Safe Migration Rule:** Either pin `THREE.ColorManagement.enabled = false` initially (or recalibrate `hemi`/`sun` intensities by `× Math.PI` and verify all 5 rooms + day/night with side-by-side screenshots) *before* shipping the upgrade.

#### B. Why Tauri v2 + Node SEA Beats Electron (and Sidesteps Steam's `Shift+Tab` Caveat)
- Streamers already run OBS + a heavy game + Discord + browser tabs; an Electron wrapper burning 220–300 MB RAM just to serve a local HTTP/WS hub gets uninstalled fast.
- Normally, Tauri v2 (WebView2) has one notorious Steam caveat: out-of-process WebView2 breaks the `Shift+Tab` Steam Overlay hook. **For Chat Cats, that caveat is irrelevant** because the 3D scene renders inside **OBS Browser Source**, not a desktop game window — the Tauri binary is purely a tiny system tray + `/admin` settings window + `steamworks-rs` Steam Cloud sync for `chatcats.sqlite`!

#### C. `jsconfig.json` + JSDoc (`// @ts-check`) Instead of a TypeScript Rewrite
A single `jsconfig.json` (`"checkJs": true`) plus `shared/protocol.js` defining `@typedef` unions for every WebSocket message (`InitMsg`, `ChatMsg`, `EventMsg`, `StateMsg`, `ModMsg`) gives full autocomplete and CI type-checking (`npx tsc --noEmit`) across `server/` and `overlay/src/` while preserving zero-build `F5` development.

---

## 4. Target Module Topology (`v0.3` Clean Split)

```text
chat-cats/
├── jsconfig.json                  # checkJs: true (zero-build type checking)
├── shared/
│   └── protocol.js                # JSDoc @typedef contracts for all WS messages
├── overlay/
│   ├── index.html                 # <script type="module" src="src/main.js">
│   ├── demo.html
│   ├── style.css
│   ├── vendor/
│   │   ├── three.module.min.js    # Local ESM Three.js (offline + Twitch CSP)
│   │   └── nunito.woff2           # Local font fallback
│   └── src/
│       ├── main.js                # Boot, URL params, frame loop, Eco Mode FPS cap
│       ├── state.js               # Explicit shared store (replaces 25 window globals)
│       ├── scheduler.js           # Frame-driven dt timer queue (kills setTimeout races)
│       ├── scene.js               # Renderer, camera, lighting, day/night, InstancedMesh pool
│       ├── species.js             # SPECIES builders + per-bone vertex-color mesh merger
│       ├── cat.js                 # Cat class, animations, steering, translate3d labels
│       ├── props.js               # Prop factory, click-to-place, remote sync
│       ├── rooms.js               # setEnv rooms, holiday decor, zoneQuads
│       ├── events.js              # Streamer events, vibes, Twitch reactions, Lou/House Pets
│       ├── games.js               # race, beds, rlgl, tug, boxroulette, seeded PRNG
│       ├── photo.js               # 2D canvas Polaroid compositor (!photo + Gazette)
│       ├── pad.js                 # /play companion dock, customizer modal, !link UI
│       ├── ui.js                  # Streamer panel, chat simulator, keyboard shortcuts
│       ├── net.js                 # WS client, primary heartbeat, auto-mirror promotion
│       └── sound.js               # Web Audio synth (with onended node.disconnect())
├── server/
│   ├── index.js                   # Entrypoint, lifecycle, tunnel/relay connector
│   ├── hub.js                     # WS hub, primary lease election, ping/pong reaper, backpressure
│   ├── routes.js                  # Clean HTTP route table (/api/*, /admin, /play, static)
│   ├── db.js                      # node:sqlite + migrations + prepared statements + db.tx()
│   ├── moderation.js              # Word filter + ban/timeout purge coordinator
│   ├── twitch-irc.js              # ~55-line pure-ws anonymous IRC fallback (replaces tmi.js)
│   ├── twitch-auth.js             # Public-client Device Code Flow (DCF) + Helix client
│   ├── eventsub.js                # EventSub WS (subs/bits/raids/redeems + channel.chat.*)
│   ├── kick.js                    # Kick Pusher WS (+ ban/delete moderation events)
│   ├── admin.html                 # Streamer dashboard + ?dock=1 OBS Custom Browser Dock
│   └── admin.js                   # Extracted admin client script
└── test/
    └── smoke.mjs                  # Server, security, moderation, ESM scene & decal invariants
```

---

## 5. Incremental Migration Order (No "Stop-the-World" Rewrite)

Full PR-by-PR implementation specs, SQL migrations, wire schemas, and test gates (`WS-1` → `WS-6`, strict `$0` infrastructure cost): **[PLAN.md](PLAN.md)**.

Execute these four stages alongside `ROADMAP.md` Phases 0–4 so feature velocity never stalls:

1. **Stage A (1 Day — Server Hardening & Zero-Bloat Deps, aligns with Phase 0):**
   - Upgrade `ws` to `^8.23.2` (patches `GHSA-37g9-w4hg-h9qr`).
   - Replace `tmi.js` with `server/twitch-irc.js` (~60 lines on `ws`, parsing `PRIVMSG` + `CLEARCHAT`/`CLEARMSG`) and add EventSub `channel.chat.*` support.
   - Fix `server/db.js` (pre-compile all statements, batch `pos` in `db.tx()`, normalize `links` table, scope `rels` out of `play` `initPayload`).
   - Add 30s `ws.ping()` reaper and `bufferedAmount > 65536` backpressure drop in `server/hub.js`.
2. **Stage B (2–3 Days — Client Modularization & Split-Brain Fix, aligns with Phase 0–1):**
   - Split `overlay/cats.js` into native Browser ES modules (`overlay/src/*.js`) + `scheduler.js` (eliminating `setTimeout` race conditions) + `jsconfig.json`.
   - Ship `primary` lease heartbeat + secondary overlay Auto-Mirror + `mulberry32(seed)` minigame RNG.
3. **Stage C (2 Days — OBS Rendering & Offline Hardening, aligns with Phase 0–1):**
   - Vendor local Three.js ESM + `Nunito` font (with ColorManagement/lighting verification).
   - Add per-bone vertex-color geometry merging (`~40` → `~7` draw calls/cat), `InstancedMesh` weather/confetti pool, `translate3d` labels, `?fps=30` Eco Mode, and `sound.js` `onended` `.disconnect()`.
4. **Stage D (Packaging, aligns with Phase 2 & Phase 4 — `$0` Local-First):**
   - Separate read-only assets from `CHATCATS_DATA_DIR` and wrap Node 22 SEA server in a Tauri v2 system-tray shell (`Phase 2`) with `steamworks-rs` Steam Cloud SQLite sync.
   - Defer any paid Cloudflare Workers / Durable Objects relay until post-revenue.
