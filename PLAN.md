# Chat Cats — Engineering Remediation Plan (`PLAN.md`)

> **Status (`v0.3.0` Complete):** Workstreams `WS-1` through `WS-6` are implemented and verified by `npm test` (`test/smoke.mjs`, `ALL TESTS PASSED`), `npm audit` (`0 vulnerabilities`), and headless Microsoft Edge visual verification.

PR-by-PR implementation blueprint addressing every architectural finding (`[P0]`–`[P2]`) and approved stack upgrade from **[ARCHITECTURE.md](ARCHITECTURE.md)**, aligned with **[ROADMAP.md](ROADMAP.md)**.

**Hard Budget Constraint:** `$0.00` recurring and upfront infrastructure cost. Zero Cloudflare Workers / Durable Objects, zero paid cloud relays, zero hosted databases. Everything runs locally on the streamer's PC + free GitHub Pages demo + free official Twitch/Kick APIs.

---

## 1. Refactor Invariants & Workstream Graph

1. **Strict `$0` Infrastructure Rule:** No paid cloud services. Existing optional `startTunnel()` in `server/index.js` stays untouched as-is; zero Cloudflare relay code is added.
2. **Always-Green Mainline:** `npm test` (`test/smoke.mjs`) passes after every single workstream (`WS-1` → `WS-6`).
3. **1-Package Runtime Footprint:** After `WS-1`, `package.json` has one runtime dependency (`"ws": "^8.23.2"`), `0` `npm audit` vulnerabilities, and `0` native C++ addons.
4. **Zero-Build Dev Loop:** `npm run dev` + browser `F5` stays instant with zero transpile or bundler watcher.
5. **100% URL & Stream Deck Compatibility:** All existing OBS URLs (`?ui=0&bg=0&depth=0&tags=0&zoom=&env=&holiday=&nogo=&zones=1&volume=&key=`), `/play`, demo URLs (`?autodemo=1`, `?trailer=1`), and Stream Deck endpoints (`/api/event/<name>`, `/api/chat`, `/api/settings`) continue working unchanged.

```mermaid
flowchart LR
    WS1["WS-1: Deps, IRC/EventSub & Mod (1.5d)"]
    WS2["WS-2: SQLite v2 & Hot Paths (1d)"]
    WS3["WS-3: WS Hub, Primary Lease & 8Hz Protocol (1.5d)"]
    WS4["WS-4: Browser ESM, Scheduler & JSDoc (2d)"]
    WS5["WS-5: Local Three r187, Bone Merge, Eco & Polaroid (2d)"]
    WS6["WS-6: Portable Data-Dir Hygiene (0.5d)"]

    WS1 --> WS2 --> WS3 --> WS4 --> WS5 --> WS6
```

---

## 2. Finding-to-Workstream Traceability Matrix

| `ARCHITECTURE.md` Item | Severity / Layer | Workstream | Primary Files | Automated Gate (`test/smoke.mjs`) |
|---|---|---|---|---|
| `[P0-#1]` Primary split-brain & background freeze | P0 | **WS-3** | `server/hub.js`, `overlay/cats.js`, `overlay/net.js` | `headless:true` priority, `>3.5s` failover, secondary auto-mirror |
| `[P0-#2]` `ws` DoS CVE + abandoned `tmi.js` | P0 / Layers #1–2 | **WS-1** | `package.json`, `server/twitch-irc.js`, `server/eventsub.js` | `npm audit` = 0 vulns; mock IRC `PRIVMSG`/`CLEARCHAT`/`CLEARMSG` |
| `[P1-#3]` SQLite autocommits, `prepare()`, `links` blob, `rels` dump | P1 / Layer #8 | **WS-2** | `server/db.js`, `server/index.js` | `v1→v2` `kv.links` migration, 200-cat `tx`, `play` omits `rels`/`zones` |
| `[P1-#4]` WS reaper, backpressure, `8 Hz` triple-JSON | P1 | **WS-3** | `server/hub.js`, `overlay/cats.js`, `overlay/net.js` | 30s ping/pong reap frees `MAX_PLAYERS`; `bufferedAmount` drop guard |
| `[P1-#5]` 1,360-line global `overlay/cats.js` | P1 / Layers #3, #5–6 | **WS-4** | `overlay/src/*`, `jsconfig.json`, `shared/protocol.js` | Direct ESM imports in `smoke.mjs`; `tsc --noEmit` check |
| `[P1-#6]` 32–48 draw calls/cat, unpooled particles, `left`/`top` labels | P1 / Layer #4 | **WS-5** | `overlay/src/{species,scene,cat,main}.js`, `overlay/vendor/*` | Decal bounds intact, `InstancedMesh` pool, `translate3d`, `?fps=30` |
| `[P2-#7]` Untracked `setTimeout` choreography races | P2 | **WS-4** | `overlay/src/scheduler.js`, `overlay/src/{cat,events,games}.js` | `!pet` + `race` `noCollide` regression via `scheduler.tick(dt)` |
| `[P2-#8]` Web Audio `onended` cleanup & CDN SPOFs | P2 | **WS-5** | `overlay/src/sound.js`, `overlay/vendor/*`, `overlay/index.html` | Local `three.module.min.js` + `nunito-latin.woff2` served `200 OK` |
| Desktop packaging data-dir split | Layer #9 | **WS-6** | `server/index.js`, `server/routes.js` | `CHATCATS_DATA_DIR` isolates SQLite & `photos/` from read-only root |
| Cloud / Cloudflare Relay | Layer #10 | **Deferred** | *(Out of scope — `$0` Budget Rule)* | Revisit only post-revenue |

---

## 3. `WS-1` — Dependency Purge (`ws ^8.23.2`, Drop `tmi.js`) & Unified Chat + Moderation Pipeline

### Files
- **Edit:** `package.json`, `server/eventsub.js`, `server/twitch-auth.js`, `server/kick.js`, `server/index.js`, `overlay/cats.js`, `overlay/net.js`, `test/smoke.mjs`
- **New:** `server/twitch-irc.js`, `server/moderation.js`
- **Delete:** `server/twitch.js`

### Concrete Implementation Steps
1. **Patch `ws` & Remove `tmi.js` (`package.json`):**
   - Set `"ws": "^8.23.2"` (fixes High-Severity DoS CVE `GHSA-37g9-w4hg-h9qr` in `ws 8.0.0–8.22.2`) and remove `"tmi.js"`.
   - Run `npm install` and verify `npm audit` returns `0 vulnerabilities` and `node_modules` contains only `ws`.
2. **Zero-Dependency Anonymous Twitch IRC Client (`server/twitch-irc.js`, ~60 lines):**
   - Signature: `connectTwitchIrc(channel, { ircUrl = 'wss://irc-ws.chat.twitch.tv:443', onChat, onMod, onStatus })`.
   - Handshake on `open`:
     ```text
     CAP REQ :twitch.tv/tags twitch.tv/commands
     PASS SCHMOOPIIE
     NICK justinfan<5-digit-random>
     JOIN #<channel>
     ```
   - Reply `PING <payload>` → `PONG <payload>`. Reconnect with exponential backoff (`2s..60s`) on `close`, `RECONNECT`, or `45s` read watchdog timeout.
   - Parse IRCv3 `@k=v;` tags (`\s` → space, `\:` → `;`, `\\` → `\`) and dispatch:
     - `PRIVMSG`: `onChat({ platform: 'twitch', user: tags['display-name'] || login, id: login, msgId: tags.id, msg })`.
     - `CLEARCHAT`: if trailing `:<login>` present → `onMod({ platform: 'twitch', kind: tags['ban-duration'] ? 'timeout' : 'ban', id: login, key: 'twitch:' + login })`; if no trailing user → `onMod({ platform: 'twitch', kind: 'clearchat' })`.
     - `CLEARMSG`: `onMod({ platform: 'twitch', kind: 'msgdelete', id: tags.login, msgId: tags['target-msg-id'], key: 'twitch:' + tags.login })`.
3. **EventSub Chat + Moderation & Dual-Source Deduplication (`server/twitch-auth.js`, `server/eventsub.js`, `server/index.js`):**
   - Add `'user:read:chat'` to `SCOPES` in `server/twitch-auth.js`.
   - In `server/eventsub.js`, when `hasChatScope && matchesChannel`, subscribe to (all `version: '1'`, `condition: { broadcaster_user_id: uid, user_id: uid }`):
     - `channel.chat.message` → `onChat({ platform: 'twitch', user: e.chatter_user_name, id: e.chatter_user_login, msgId: e.message_id, msg: e.message.text })`
     - `channel.chat.clear_user_messages` → `onMod({ platform: 'twitch', kind: 'ban', id: e.target_user_login, key: 'twitch:' + e.target_user_login })`
     - `channel.chat.message_delete` → `onMod({ platform: 'twitch', kind: 'msgdelete', id: e.target_user_login, msgId: e.message_id, key: 'twitch:' + e.target_user_login })`
     - `channel.chat.clear` → `onMod({ platform: 'twitch', kind: 'clearchat' })`
   - **Graceful Scope Fallback:** If an existing SQLite token predates `user:read:chat`, skip chat subscriptions so existing EventSub alerts (`follow`/`sub`/`raid`/`redeem`) keep working without forcing immediate re-auth.
   - **Anti-Double-Fire Guard:** Pause `twitch-irc.js` while EventSub chat is subscribed on the same channel (auto-resuming IRC if EventSub drops), AND deduplicate `onChat` with a 256-slot `seenMsgIds` ring buffer keyed by `msgId`.
4. **Kick Moderation Events (`server/kick.js`):**
   - Maintain a 500-slot `msgToKey` ring buffer (`d.id → 'kick:' + user.toLowerCase()`) on `App\Events\ChatMessageEvent`.
   - Handle `App\Events\UserBannedEvent` (`d.user?.username`) → `onMod({ platform: 'kick', kind: d.permanent ? 'ban' : 'timeout', key: 'kick:' + slug })`.
   - Handle `App\Events\MessageDeletedEvent` (`d.message?.id` resolved via `msgToKey`) → `onMod({ platform: 'kick', kind: 'msgdelete', key, msgId })`.
5. **Moderation Coordinator & Name Filter (`server/moderation.js`):**
   - `isBlockedName(raw, customList)`: NFKD normalize, strip zero-width/control chars (`[\u200B-\u200D\uFEFF]`), map basic leetspeak (`0→o, 1→i, 3→e, 4→a, 5→s, 7→t`), and check against a compact default slur list + streamer `blocked_words` setting.
   - Reject blocked `!name` arguments inside `onChat` (before broadcasting) and blocked `/play` `web:<name>` usernames inside `cmd`.
   - On `ban`/`timeout`: delete/reset custom `name` in SQLite, revoke `/play` links for `key`, and broadcast `{ type: 'mod', action: 'purge', key }` to `'overlay'` + `'play'`. On `msgdelete`: broadcast `{ type: 'mod', action: 'shush', key }` (clears active speech bubble, and resets custom `!name` if `msgId` matches the message that set it).
   - Add `mod` handler in `overlay/net.js` + `overlay/cats.js` (`purge` → `removeCat(c)`, `shush` → remove `c.bubbleEl`).

### Verification Gate (`test/smoke.mjs`)
- Spin up a local mock IRC WebSocket server and verify: `PRIVMSG` spawns/chats, `PING` receives `PONG`, `CLEARCHAT` broadcasts `{ type: 'mod', action: 'purge', key }` and removes cat from SQLite, `CLEARMSG` broadcasts `shush`, duplicate `msgId` is dropped, and blocked words in `!name` / `/play` guest names are rejected.

---

## 4. `WS-2` — SQLite Schema `v2`, Nested-Safe `db.tx()` & Role-Scoped `initPayload`

### Files
- **Edit:** `server/db.js`, `server/index.js`, `test/smoke.mjs`

### Concrete Implementation Steps
1. **Schema Versioning via `PRAGMA user_version` (`server/db.js`):**
   - `v1`: baseline schema (`cats`, `kv`, `stats`, `usage`, `chatters`, `rels`, `cats.x/z`).
   - `v2` migration (executed inside `tx()` on `openDb()` when `PRAGMA user_version < 2`):
     ```sql
     CREATE TABLE IF NOT EXISTS links (
       token TEXT PRIMARY KEY,
       key TEXT NOT NULL,
       platform TEXT NOT NULL,
       user TEXT NOT NULL,
       id TEXT NOT NULL,
       created INTEGER NOT NULL
     );
     CREATE INDEX IF NOT EXISTS idx_links_key ON links(key);
     CREATE INDEX IF NOT EXISTS idx_links_created ON links(created);
     DELETE FROM rels WHERE ABS(d) < 0.05;
     ```
   - Read any legacy `kv` `'links'` JSON blob, insert valid entries into `links`, then `DELETE FROM kv WHERE k='links'`. Set `PRAGMA user_version = 2`.
2. **Nested-Safe `db.tx(fn)` Helper:**
   - `node:sqlite` `DatabaseSync` does **not** expose `.transaction()` (unlike `better-sqlite3`). Implement:
     ```js
     let txDepth = 0;
     function tx(fn) {
       const sp = txDepth++ ? `SAVEPOINT sp_${txDepth}` : 'BEGIN IMMEDIATE';
       db.exec(sp);
       try {
         const res = fn();
         db.exec(--txDepth ? `RELEASE sp_${txDepth + 1}` : 'COMMIT');
         return res;
       } catch (e) {
         const d = --txDepth;
         try { db.exec(d ? `ROLLBACK TO sp_${d + 1}; RELEASE sp_${d + 1}` : 'ROLLBACK'); } catch {}
         throw e;
       }
     }
     ```
3. **Pre-Compile Every Statement Once in `openDb()`:**
   - Replace dynamic `db.prepare()` calls in `setRel`, `rels`, `statOf`, `usage`, `chatter`, and `usageReport`.
   - Replace `usage(day, ${col})` SQL interpolation with 3 whitelisted pre-compiled statements (`usageCmds`, `usageMins`, `usageEvents`).
   - Add `setPositions(rows)` wrapping `setPos` in `tx()` (replaces 200 standalone autocommits every 20s).
   - Update `recentCats` to `LEFT JOIN stats s ON s.key = c.key AND s.stat = 'cmds'`, returning `lvl: Math.floor(Math.sqrt((r.cmds || 0) / 8))` so cats know their loyalty level immediately on overlay reload.
   - Add `createLink`, `getLink(token)`, `deleteLink(token)`, `deleteLinksForKey(key)`, and `pruneLinks(5000)` (using `idx_links_created`).
   - Add `relsForKeys(keys)` returning `LIMIT 2000` rows touching active/recent cats.
4. **Role-Scoped `initPayload(role)` (`server/index.js`):**
   - `role === 'overlay'`: full `cats` (with `lvl`), `props`, `zones`, and `relsForKeys(catKeys)`.
   - `role === 'play'`: settings, `cotd`, `props` — **omits `rels` and `zones`** (`< 1 KB`).

### Verification Gate (`test/smoke.mjs`)
- Seed a temp DB with a legacy `kv` `'links'` JSON blob, reopen with `openDb()`, assert `PRAGMA user_version === 2` and `getLink(token)` succeeds.
- Assert `setPositions` updates 200 cats in a single transaction, `recentCats` includes computed `lvl`, and `play` `init` contains neither `rels` nor `zones`.

---

## 5. `WS-3` — WS Hub Extraction, Primary Lease Election, Auto-Mirror & Compact `8 Hz` Protocol

### Files
- **New:** `server/hub.js`, `server/routes.js`
- **Edit:** `server/index.js` (slimmed to ~110 lines), `overlay/cats.js`, `overlay/net.js`, `test/smoke.mjs`

### Concrete Implementation Steps
1. **Split `server/index.js` into `hub.js` + `routes.js`:**
   - `server/routes.js`: declarative HTTP route table + static overlay handler with path-traversal guard.
   - `server/hub.js`: WebSocket lifecycle, role auth, `broadcast`, `broadcastExcept`, and health sweeps.
2. **30s Ping/Pong Zombie Reaper & Backpressure Guard (`server/hub.js`):**
   - Track `c.alive = true` on `connection` and `ws.on('pong')`. Every 30s, terminate sockets with `c.alive === false`, otherwise set `c.alive = false; c.ws.ping()`. Reaps dead mobile `/play` sockets so `status.players` never wedges at `MAX_PLAYERS = 50`.
   - In `broadcast(payload, role, { droppable = false })`: skip sending when `droppable && c.ws.bufferedAmount > 65536`.
3. **Primary Overlay Lease Election & Seamless Secondary Auto-Mirror:**
   - Overlay `hello` includes `headless: q.get('ui') === '0'`.
   - Hub elects `primary` preferring `headless === true` (OBS) over interactive Chrome tabs, and sends `{ type: 'role', primary: true | false }` to every overlay whenever `primary` changes.
   - `primary` updates `c.lastTick = Date.now()` on `state` or `1.5s` `{ type: 'tick' }` heartbeat. A `1s` Hub watchdog demotes `primary` if `Date.now() - primary.lastTick > 3500` (e.g., backgrounded Chrome tab) and promotes the healthiest live overlay.
   - Secondary overlays (`primary: false`) run `MIRROR = true`: AI loop is paused (`c.mirror = true`), cats mirror `primary` via `roster` + `state`, while streamer panel buttons (`props`, `zones`, `event`, `chat`) still send to Hub. On `{ type: 'role', primary: true }`, `MIRROR` flips to `false` and existing cats resume AI in-place.
4. **Server-Seeded Minigame PRNG:**
   - Attach `seed: crypto.randomInt(0x7fffffff)` to `event` and `chat` messages; add 6-line `mulberry32(seed)` PRNG for minigame outcomes.
5. **Split Static `roster` from Compact `8 Hz` `state` Kinematics:**
   - `primary` sends `{ type: 'roster', cats: [[shortId, key, name, lookStr], ...] }` only when a cat spawns, restyles, renames, changes effective hat (`raceCrown`/`party`), or leaves. Hub caches `latestRoster` and sends it on `play`/mirror `hello`.
   - `primary` sends `{ type: 'state', t, cats: [[shortId, x, z, facing, elev, flags, bubble?], ...] }` at `8 Hz` (`droppable: true`), where `flags = (stateIdx & 7) | (jumping ? 8 : 0) | (inBox ? 16 : 0) | (afk ? 32 : 0)`. Hub validates once and forwards the raw JSON string directly without re-parsing/re-stringifying per client (~75–80% bandwidth cut).

### Verification Gate (`test/smoke.mjs`)
- Assert `headless: true` overlay wins `primary` over `headless: false` tab; stalling `primary` (`> 3.5s`) promotes secondary overlay; secondary overlay receives `roster` + `state`; unresponsive socket without `pong` is reaped and frees `MAX_PLAYERS`; slow client with high `bufferedAmount` is skipped on `droppable` `state`.

---

## 6. `WS-4` — Native Browser ESM Split, Frame Scheduler & Zero-Build JSDoc Type Checking

### Files
- **New:** `jsconfig.json`, `shared/protocol.js`, `overlay/src/{main,state,scheduler,scene,species,cat,props,rooms,events,games,photo,pad,ui,net,sound}.js`, `server/admin.js`
- **Edit:** `overlay/index.html`, `server/admin.html`, `README.md`, `test/smoke.mjs`
- **Delete:** `overlay/cats.js`, `overlay/net.js`, `overlay/sound.js`

### Concrete Implementation Steps
1. **Frame-Driven Cancellable Scheduler (`overlay/src/scheduler.js`):**
   - API: `after(sec, fn, scope)`, `cancelScope(scope)`, `tick(dt)`.
   - Replace all untracked `setTimeout` choreography in `!pet`, `greet`, `ambush`, `sneakPounce`, `stalk`, `wrestle`, `squabble`, `events.*`, `musicalBeds`, `rlgl`, `boxroulette`, `tugOfWar`, and `race`.
   - `cat.giveUp()`, `cat.play()`, and `cat.remove()` call `cancelScope(cat)`; `events.clearcats()` and `game.end()` cancel `'events'` / `'game'` scopes — permanently eliminating stale `noCollide = false` mid-race bugs (`cats.js:537`).
2. **Explicit Shared State (`overlay/src/state.js`) + Native Browser ESM (`<script type="module" src="src/main.js">`):**
   - Replace ~25 implicit window globals with clean module exports.
   - Extract inline script from `server/admin.html` into `server/admin.js`.
   - Update `README.md:24` to note that native ES modules require `http://localhost:8080/?demo=1&ws=0` (via `npm start`) or GitHub Pages rather than raw `file://` (Chromium blocks module CORS on `origin 'null'`).
3. **Zero-Build Type Checking (`jsconfig.json` + `shared/protocol.js`):**
   - Configure `"checkJs": true`, `"target": "ES2023"`, `"module": "ESNext"` with JSDoc `@typedef` contracts for all WS messages (`InitMsg`, `RosterMsg`, `StateMsg`, `ChatMsg`, `EventMsg`, `ModMsg`, `RoleMsg`, `CatLook`, `PropItem`).
   - Add optional dev check command `"typecheck": "npx tsc -p jsconfig.json --noEmit"` (zero runtime transpile).
4. **Direct ESM Unit Tests (`test/smoke.mjs`):**
   - Replace `vm.runInContext(src + ';globalThis.__test=...')` with direct ES module imports + deterministic `scheduler.tick(dt)` tests (including a regression test proving `!pet` followed 0.5s later by `race` never resets `cat.noCollide = false`).

---

## 7. `WS-5` — Vendored `Three.js r187`, Per-Bone Geometry Merging, `InstancedMesh` Pool, Eco Mode & Polaroid `!photo`

### Files
- **New:** `overlay/vendor/three.module.min.js` (`three@0.187.0`), `overlay/vendor/nunito-latin.woff2`
- **Edit:** `overlay/index.html`, `overlay/demo.html`, `server/admin.html`, `server/routes.js` (add `'.woff2': 'font/woff2'`), `overlay/src/{scene,species,cat,main,sound,photo}.js`, `overlay/style.css`, `test/smoke.mjs`

### Concrete Implementation Steps
1. **Local Vendored Assets + Three.js `r128 → r187` Visual Parity Gate:**
   - Remove all `cdnjs.cloudflare.com` and `fonts.googleapis.com` `<script>`/`<link>` tags; import Three.js from `../vendor/three.module.min.js` and load `Nunito` via local `@font-face` (`nunito-latin.woff2`).
   - **Color & Lighting Calibration Gate:** Because Three.js `r152+` enabled linear `ColorManagement` (`SRGBColorSpace`) and `r165+` removed `useLegacyLights` (`× Math.PI` light units), capture reference screenshots of `bedroom`, `kitchen`, `living`, `garden`, and `none` (day + night) on `r128` *before* swapping, set `THREE.ColorManagement.enabled = false` (or recalibrate `hemi`/`sun` intensities `× Math.PI`), and verify visual parity before merging.
2. **Per-Bone Vertex-Color `BufferGeometry` Merging (`overlay/src/species.js`):**
   - Build a ~45-line `BoneBuilder` that collects static sub-boxes and `0.005`-offset face decal planes within each rigid bone (`torso`, `head`, `earL`, `earR`, `eyeL`, `eyeR`, `leg × 4`, `tail`), bakes per-vertex RGB colors into one merged `BufferGeometry` cached in `_geos` by look hash, and renders with one shared `MeshLambertMaterial({ vertexColors: true })`.
   - Reduces draw calls from **32–48/cat down to ~7/cat (~6× reduction)** while keeping all bone pivots (`headPos`, `ears`, `eyes` blink, `legs`, `tail`, `tongue`, `hatG`) and preserving `checkDecalBounds` validation in `test/smoke.mjs`.
3. **`THREE.InstancedMesh` Particle Pool (`overlay/src/scene.js`):**
   - Replace per-particle `new THREE.Mesh` allocations in `fishes` (`rain`, `snow`, `confetti`, `fish`, ornaments) with a single pre-allocated 256-slot `InstancedMesh` (`1` draw call, `instanceColor` per particle, `0` runtime allocations).
4. **Compositor-Only DOM Labels, `tags=smart` & `?fps=30` Eco Mode:**
   - Position `.tag` and `.bubble` at `left: 0; top: 0; will-change: transform` using `transform: translate3d(sx, sy, 0) translate(-50%, -100%)` with `0.5px` dirty threshold.
   - Add `?fps=30` / `cfg.ecoMode` frame-interval accumulator + `pixelRatio = 1`; add `tags=smart` fading idle tags to `0.35` opacity after `45s`.
5. **Web Audio Node Hygiene & Polaroid `!photo` Compositor:**
   - Add `o.onended = () => g.disconnect()` and `s.onended = () => { s.disconnect(); f.disconnect(); g.disconnect(); }` in `overlay/src/sound.js`.
   - Implement `composePolaroid(renderer, cats, camera, meta)` in `overlay/src/photo.js` compositing WebGL canvas + projected rounded name tags + active speech bubbles + warm Polaroid footer (`📸 <Channel> · <Date> · <N> pets`) to JPEG.

---

## 8. `WS-6` — Desktop Packaging Data-Dir Separation (`$0` Local-Only)

### Files
- **Edit:** `server/index.js`, `server/routes.js`, `test/smoke.mjs`

### Concrete Implementation Steps
1. **Separate Read-Only Assets from Writable User Data:**
   - Define `STATIC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')` for read-only `overlay/` and `server/admin.html`.
   - Define `DATA_DIR = path.resolve(process.env.CHATCATS_DATA_DIR || STATIC_ROOT)` for mutable `.env`, `chatcats.sqlite`, and `photos/`.
   - Guarantees future portable Windows / Node 22 SEA / Tauri v2 installs under `C:\Program Files\` or Steam library folders never fail with `EACCES`.
2. **Keep Existing Optional `startTunnel()` Untouched:**
   - Zero Cloudflare Workers, Durable Objects, or paid cloud relay code added.

---

## 9. Effort Schedule & Pre-Merge Verification Checklist

| Workstream | Est. Effort | Cost | Key Gate |
|---|---|---|---|
| **WS-1** — Deps (`ws ^8.23.2`, drop `tmi.js`) & Moderation | 1.5 days | `$0` | `npm audit` = 0 vulns; mock IRC + mod tests green |
| **WS-2** — SQLite `v2`, `db.tx()`, Scoped `init` | 1.0 day | `$0` | Migration + 200-cat tx + `play` payload tests green |
| **WS-3** — Hub/Routes, Primary Lease, Auto-Mirror, `8 Hz` | 1.5 days | `$0` | Failover + reaper + backpressure tests green |
| **WS-4** — Browser ESM, `scheduler.js`, JSDoc `checkJs` | 2.0 days | `$0` | Direct ESM tests + `!pet`/`race` regression + `tsc --noEmit` |
| **WS-5** — Local `Three r187`, Bone Merge, `InstancedMesh`, Eco, Polaroid | 2.0 days | `$0` | Visual room parity, `< 350` draw calls @ 40 cats + rain, `0` CDN calls |
| **WS-6** — `CHATCATS_DATA_DIR` Packaging Split | 0.5 days | `$0` | Read-only root test passes with custom `CHATCATS_DATA_DIR` |
| **Total** | **~8.5 days** | **`$0`** | 6 independently mergeable, always-green PRs |

### Pre-Merge Sign-Off Gate
- [ ] `npm audit` → `0 vulnerabilities`, `node_modules` contains only `ws`
- [ ] `npm test` → `ALL TESTS PASSED`
- [ ] `npx tsc -p jsconfig.json --noEmit` → `0` errors
- [ ] DevTools Network tab on `/` and `/admin` → `0` external CDN requests
- [ ] `renderer.info.render.calls` at 40 active cats + rain → `< 350` draw calls
- [ ] OBS CEF 1080p30 Eco Mode at 40 active cats → `< 2.5%` GPU, `< 120 MB` RAM
