# GEMINI Session Notes

## Project Overview
- **Repository:** `chat-cats` (local repo `scrumbly`, `v0.2.0`)
- **Remote:** `https://github.com/xBombjackx/chat-cats.git` (`master` synced with `origin/master`)
- **Core Stack:** Plain HTML5, Three.js (`r128`), Web Audio API synth, Node.js 22.13+ ESM backend (`ws`, `tmi.js`, `node:sqlite`). Zero bundlers.

## Session Summary (2026-12-11)
- **Committed & Pushed Beta-Hardening Changes + Queued Commits to `origin/master`:** Verified `npm test` (`test/smoke.mjs`, `ALL TESTS PASSED`) and syntax across all 10 JS/MJS files, committed the 3D viewport/room & decal fixes, UI layering/UX polish, multi-overlay sync, server/tunnel hardening, and `test/smoke.mjs` automated gate on `master`, and pushed alongside `e5928a8..ccb858f` to `origin/master` (updating the live GitHub Pages demo).

## Session Summary (2026-11-18)

### Full Project Review, 3D Viewport / UI Layering Fixes & Beta Hardening
- **3D Viewport & Room Block Artifacts Fixed (`overlay/cats.js`):**
  - Expanded room envelope (`W = XMAX + 4.5`, `H = 28`, `ZF = ZMAX + 40`, and `180 × 36` sky / `180`-wide grass + distant hills + extended fence in `garden`) so rooms fill the camera frustum with no cut-off wall/sky blocks, added `?depth=0` `dz` offset for back-wall furniture, and flattened baseboards (`0.06` depth proud of inner walls).
  - Fixed protruding/floating room blocks: replaced `win()`'s solid white cube with flat glass cloud decals + horizontal crossbar; framed the `bedroom` wall picture and replaced its floating green slab with a terracotta pot + foliage spheres + dresser drawer decals; added a stainless sink rim, water decal, and faucet plus full-floor tiles in `kitchen`; centered the `living` window away from the TV, seated all 20 bookshelf books cleanly below the `4.90` top board, and added a stem on the potted plant.
  - Fixed holiday coordination: prevented `setEnv('none')` from wiping holiday state, kept indoor wall ghosts/garland out of `garden`, separated `xmas` tree placement (`-8.5`) from `garden`'s tree (`+8.5`), and preserved active `halloween` pumpkin obstacles across room switches.
  - Clamped all animal decals (`buildCat`, `buildDog`, `buildRaccoon`) strictly inside host box faces (fixing overhanging chin, flank, forehead, chest, and raccoon side-mask decals) and offset raccoon eyes ahead of the mask decal; pinned `Cat.shadow` to ground/perch height during `jump`/`pounce`/`hop` (`hidden` when `inBox`); and memoized all Three.js geometries (`cylGeo`, `sphereGeo`, `coneGeo`, `torusGeo`, `circleGeo`) and materials (`basicMat`, `shadowMat`, `lensMat`, `haloMat`).
- **UI Layering, Stacking & UX Fixes (`overlay/style.css`, `overlay/index.html`, `overlay/demo.html`, `server/admin.html`):**
  - Defined explicit `z-index` stack (`#c` `0`, `#zones` `10`, `#labels` `20`, `#census` `30`, `#banner` `40`, `#joincard` `45`, `.panel`/`#hideui` `60`, `#playhint` `90`, `#play-user-badge`/`#play-dock` `100`, `.modal-backdrop` `200`) plus camera-distance depth sorting on `.tag` and `.bubble` (with immediate label projection eliminating 1-frame `(0, 0)` flashes) and `#census:empty { display: none; }`.
  - Replaced Chromium-buggy `zoom: 0.76` on embedded `backdrop-filter` panels with `transform: scale(0.78)` + `background-clip: padding-box` + `isolation: isolate`.
  - Renamed `<title>` to `Chat Cats` (`Chat Cats — Play` in `/play`), compacted `#chat` quick-buttons with dynamic `@user` cat resolution and collapsible cheat sheet, added `Lanky` (`skinny`) to `/play`, styled `<select>`, added `syncRoomButtons()` active `.on` states, case-insensitive `H`, `Escape` modal/tool cancel, 2-click `#clearcats`, and Google Fonts + organized Settings + `Saved ✓` confirmation in `/admin`.
- **Multi-Overlay Sync, Companion Parity & Hardening (`server/index.js`, `overlay/net.js`, `overlay/cats.js`, `start.bat`):**
  - Broadcast sanitized `props` (`['overlay', 'play']`), `zones` (`['overlay']`), `event`, and simulator `chat` across connected overlays via `broadcastExcept` / `fireEvent` / `onChat`; added `applyRemoteProps` without save loops; preserved custom `!name` across `!cat` restyles and Twitch `sub`/`resub`; synced `elev`, `inBox`, effective hats, and `cotd` glow to `/play`.
  - Bounded `readBody` (`64 KB`, `413`), added `decodeURIComponent` + `path.resolve` + `path.sep` static path traversal guard (`403`), preserved query params on `/play` redirects, capped WebSocket `maxPayload` (4 MB) and per-role frame sizes, returned `events` in unconfigured `/api/twitch`, and added a Node `>= 22.13` pre-check in `start.bat` (kept CRLF).
- **Updated Plan & Automated Test Gate (`IDEAS.md`, `README.md`, `CLAUDE.md`, `package.json`, `test/smoke.mjs`):**
  - Replaced `_t.mjs` with `npm test` (`test/smoke.mjs`), verified syntax across all 10 JS files (`node --check`), passed `npm.cmd test` (`ALL TESTS PASSED`), visually verified WebGL renders, and updated the project roadmap (`Phase 1` pilots, `Phase 2` portable bundle & unlocks, `Phase 3` Twitch Extension / relay).

## Session Summary (2026-11-11)

### Project Review & Beta-Readiness Audit
- Conducted a full codebase, UX, security, and release-readiness review across `overlay/` and `server/` (including commits `e5928a8`, `8bb73b5`, and `ccb858f` completed since the 2026-09-26 notes).
- **Current Feature State (Feature-Complete for Beta):**
  - 4 species (`cat`, `dog`, `raccoon`, `otter` + `mixed`), markings/decals, sizes, hats, accessories, personalities, hunger, and learned pair affinities.
  - 5 environments (`none`, `bedroom`, `kitchen`, `living`, `garden`) + holiday decor (`halloween`, `xmas`) + clock-based day/night lighting.
  - 25 streamer events & 6 chat minigames (`race` with Twitch Predictions, `beds`, `rlgl`, `tug`, `boxroulette`, `catniproulette`) with animated SVG join countdown (`joinCard`).
  - Twitch IRC + Kick Pusher chat, Twitch OAuth + EventSub (`follow`, `sub`, `resub`, `gift`, `cheer`, `raid`, channel point `redeem`), Discord `!photo` webhook, and pilot usage metrics.
  - Procedural Web Audio synth (`overlay/sound.js`), material/geometry memoization, `/admin` setup card, `start.bat` launcher, `TUNNEL=1` `cloudflared` quick-tunnel, and `/play` mobile-friendly companion pad with `!link` chat-cat linking.
- **Identified Beta Blockers & Polish Targets:**
  1. **Multi-Overlay Sync Trap:** Drawing no-go zones or placing props in a browser overlay tab (`server/index.js` `props`/`zones` handlers) saves to SQLite without broadcasting to the active OBS Browser Source overlay, and `#stream` event buttons in `overlay/cats.js` trigger locally instead of broadcasting via the server.
  2. **Public Tunnel Hardening (`TUNNEL=1`):** Unbounded `WebSocketServer` `maxPayload` (100 MB default in `ws`), unbounded `readBody(req)`, and `file.startsWith(path.join(ROOT, 'overlay'))` missing trailing `path.sep`.
  3. **Gameplay / UX Papercuts:** `!cat` restyle overwrites custom `!name` in SQLite (`name: user` instead of `cat.name`); `H` shortcut in `overlay/cats.js` is case-sensitive (`e.key === 'h'`); `setEnv()` wipes `obstacles = []` removing Halloween pumpkin colliders and `garden` + `xmas` stacks two trees; `overlay/index.html` title still says `"overlay prototype"` (visible on `/play`); `start.bat` doesn't check Node `>= 22.13` before `node:sqlite` import.
  4. **Release Hygiene:** 3 unpushed commits on `master` (live GitHub Pages demo is behind), tracked scratch file `_t.mjs` in root, and packaging choice for non-technical pilot streamers (Node check vs. bundled portable Windows zip).

---

## Previous Session Summary (2026-09-26 .. 2026-09-28)
- Shipped stride-based walk cycles, smooth steering, pose interpolation, cozy frosted-glass UI, procedural Web Audio sound (`overlay/sound.js`), material/geometry caching, `/play` companion pad with `!link` Twitch/Kick account linking, mobile pan camera, `joinCard` countdown UI, `/admin` stream setup helper, `TUNNEL=1` `cloudflared` integration, and `start.bat`.
