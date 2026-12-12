# Chat Cats — Killer-App Roadmap (`v0.2` → `v1.0+`)

> **Status (`v0.3.0` Shipped):** All `$0` local-first architecture workstreams (`WS-1`–`WS-6`) and Roadmap Phases 0–3 software features are implemented and verified (`npm test` + `npm audit` `0` vulns + headless Edge WebGL/UI sweep): 6 species (incl. Fox & Bunny), 7 rooms (incl. Cat Café & Lo-Fi Rooftop), vertical 9:16 Cat Tower, loyalty unlocks & Level-10 mini-companions, House Pets, Steeplechase, Boss Vacuum Raid, Pomodoro, Daily Cat Gazette, Polaroid `!photo`, Raid Parade 2.0, OBS Custom Browser Dock (`/admin?dock=1`), zero-secret Twitch DCF + 1-click Starter Rewards, anonymous `twitch-irc.js`, `moderation.js`, YouTube Live + Webhook alerts, and Interactive Pet Bio Card on `/play`. Hosted cloud relays remain intentionally deferred (`$0` local-first).

Blunt product, engineering, growth, and distribution plan to take **Chat Cats** from a feature-complete `v0.2.0` prototype into a category-defining desktop/stream overlay.

Everything here respects the repo's core constraints: lightweight dependencies (`Three.js`, Node 22.13+ ESM, `ws` as sole runtime npm dep once `tmi.js` is replaced, `node:sqlite`), zero unnecessary cloud bills, and **cozy emergent life over grindy currencies**.

For the deep technical audit and stack verdicts see **[ARCHITECTURE.md](ARCHITECTURE.md)**; for the step-by-step `$0`-cost PR implementation blueprint see **[PLAN.md](PLAN.md)**.

---

## 1. Executive Thesis & Competitive Positioning

### The Wedge: "Cozy 3D Living Room" vs. "2D Chaos Bar"

Two indie desktop apps proved streamers will gladly pay for chat-driven overlays:
- **Stream Avatars (~$14.99 on Steam):** Owns chaotic 2D bottom-bar pixel brawlers (`!bomb`, battle royales, bosses). Streamers complain about **screen clutter during raids**, **complex currency/permission setup**, and **dead idle pacing** when chat isn't spamming commands.
- **LurkBait (~$7.00 on Steam):** Proved cozy, low-friction Steam overlays can sell tens of thousands of copies with zero cloud hosting overhead. Streamers love custom inside-joke catches and automatic performance scaling, but complain about **`!fish` spam drowning normal chat** and shallow repeat loops once the leaderboard settles.

**Chat Cats' unfair advantage is already built in `v0.2.0`:**
1. **Autonomous emergent social simulation:** Deterministic pair affinities (`affinity(a,b)` in `overlay/cats.js:680`) + persistent learned deltas (`REL` / SQLite `rels`), 5 personality traits (`TRAITS`), 3 sleep styles, 15-minute hunger clocks (cats hunt bowls, squabble, and stare at the camera complaining when bowls are empty), couch/bed sharing, box ambushes, and Roomba rides.
2. **Zero-spam ambient reactivity:** Plain chat messages (`lol`, `aww`, `hi`, `F`, `pog`, `bye`) trigger `VIBES` reactions (`server/index.js:99`) and message cadence (`ENERGY`) shifts the room between zoomies and naps. Chat doesn't have to spam `!commands` for the stage to feel alive.
3. **Real 3D webcam protection:** `zoneQuads` (`overlay/cats.js:926-959`) unproject screen rects at both foot and head height (`CAT_H = 2.1`) so pets steer around and stay clamped out of webcams and alert boxes.
4. **Silent lurker touch pad (`/play`):** Lurkers and phone viewers watch an 8 Hz mirrored 3D room, tap to boop, style visually without memorizing `!cat` syntax, and link to their chat cat via `!link`.
5. **Zero-asset procedural stack:** Memoized Three.js voxel geometry + procedural Web Audio synth (`overlay/sound.js`) means sub-second loads, tiny binaries, and instant serverless web demos (`?ws=0&autodemo=1`).

### Competitive Matrix

| Dimension | Chat Cats (`v0.2.0` Today) | Chat Cats (`v1.0` Target) | Stream Avatars (~$14.99) | LurkBait (~$7.00) | Kappamon / Bongo Cat | Tangia |
|---|---|---|---|---|---|---|
| **Streamer Setup Time** | 10–25 min (Node 22, `.env`, `dev.twitch.tv`) | **< 60 sec** (exe + 1-click Twitch DCF) | 15–30 min (permissions, currency, sprites) | 3–5 min (Steam + Twitch OAuth) | 2–5 min | 5–10 min |
| **Chat Log Spam** | Very low (`VIBES` + `/play`) | **Near-zero** (`VIBES` + Extension + Points) | Moderate–High (`!commands`) | High unless Channel-Point gated | Low | Low (Extension/Points) |
| **Webcam / UI Occlusion** | 3D `zoneQuads` frustum clamp | **3D `zoneQuads` + smart tag fade** | Bottom bar only; raids clutter screen | Fixed corner pond | Single static mascot | Full-screen disruptive alerts |
| **Emergent Idle Drama** | High (affinities, hunger, ambushes, naps) | **Very high** (+ House Pets, milestones) | Low (random walking) | None (purely command-driven) | Minimal (reactive only) | None |
| **Lurker Participation** | `/play` (needs `cloudflared`) | **Native Twitch Extension + Relay** | Twitch Extension (complex) | Channel Points only | None | Twitch Extension |
| **Vertical 9:16 Stage** | Shrinks cats (`fitCamera` pull-back) | **Dedicated Cat Tower 9:16 layout** | Poor (tiny 1D strip) | Awkward crop | Good | Mixed |
| **OBS GPU / CPU Budget** | Uncapped FPS, `left`/`top` DOM labels | **Eco Mode (`?fps=30`), `translate3d`** | Medium (2D sprites) | Low (auto-scales down) | Very low | Medium (video/WebGL) |
| **Pricing & Distribution** | Free self-hosted GitHub repo | **$7.99–$9.99 Steam/itch + free web demo** | $14.99 Steam | $7.00 Steam | Free / SaaS tiers | SaaS / Rev-share |

### Four Non-Negotiable Product Pillars
1. **60-Second Streamer Setup:** No terminal, no `.env` editing in Notepad, no `dev.twitch.tv/console` developer app registration.
2. **Cozy Over Grind:** Loyalty milestones and communal celebrations — never scarce virtual currency, `!work` spam, or tradable inventories.
3. **Streamer-Safe by Default:** Instant ban/timeout eviction, profanity filtering on custom names, webcam respect, and gaming-rig GPU budgets.
4. **Built-In Shareable Artifacts:** Every stream produces Discord/Twitter-ready Polaroid photos, Daily Cat Gazette recaps, Raid Parades, and Cross-Channel Cat Passports.

---

## 2. Brutal Codebase Audit — The 7 Blockers Today

If 1,000 streamers discovered Chat Cats tomorrow, ~95% would bounce before going live. These are the exact blockers in the current codebase:

| # | Blocker | Exact Code Location | Why It Kills Adoption | Concrete Fix |
|---|---|---|---|---|
| **1** | **Node 22.13+ & Notepad `.env` cliff** | `start.bat:4-13`, `.env.example` | Most streamers don't have Node 22.13 and quit when `notepad .env` opens asking for a restart. | Persist `twitchChannel` / `kickChannel` in SQLite `kv` with live hot-reconnect in `server/index.js` + First-Run Setup Wizard in `/admin`, packaged as a standalone Windows `.exe` (Node 22 SEA or Tauri v2 tray wrapper). |
| **2** | **Manual Twitch Developer App registration** | `server/twitch-auth.js:2-15`, `README.md:53` | Asking non-programmers to visit `dev.twitch.tv/console` and copy a `CLIENT_SECRET` kills EventSub, Channel Points, and Race Predictions for 99% of users. | Switch `server/twitch-auth.js` to **Twitch OAuth Device Code Grant Flow (`DCF`)** (`POST https://id.twitch.tv/oauth2/device`) with one official public Client ID — **zero client secret needed**, native token refresh. Keep `.env` override for self-hosters. |
| **3** | **Zero chat moderation sync / name filtering** | `server/twitch.js:9-17`, `server/kick.js:32-39`, `overlay/cats.js:506,1063` | `!name` only strips `<` and `>`. A troll can name their cat a slur, get banned by mods, and leave the offensive nametag on stream for `respawnHours` (6h) — a Twitch ToS ban risk. | Hook `tmi.js` `ban`, `timeout`, `messagedeleted`, `clearchat` (and Kick ban events) → immediately evict cat, scrub custom `name` in SQLite, revoke `/play` link. Add customizable blocked-word filter + `/admin` Active Cats moderation drawer. |
| **4** | **`!photo` misses all names, bubbles & branding** | `overlay/cats.js:1184,1357`, `overlay/index.html:13-16` | `renderer.domElement.toDataURL()` only captures WebGL `<canvas id="c">`, omitting `#labels` (`div.tag`, `div.bubble`, Cat of the Day glow). Discord posts look like unlabeled screenshots. | Composite the WebGL frame onto an offscreen 2D `<canvas>` with projected name pills, active speech bubbles, and a Polaroid footer (`📸 <Channel>'s Cat Room · <Date> · N pets`). |
| **5** | **Ephemeral `/play` tunnel URLs** | `server/index.js:449-458`, `server/admin.html:34,177` | Free quick-tunnels rotate random `*.trycloudflare.com` subdomains every restart, breaking Nightbot `!cats`. | `$0` fix: add `user:write:chat` scope so Chat Cats replies directly in Twitch chat on `!cats`/`!play` with the live URL (zero Nightbot edits, zero cloud bill). Keep any paid cloud relay deferred until post-revenue. |
| **6** | **OBS CEF GPU/DOM overhead & CDN dependency** | `overlay/cats.js:363-375,1316-1337`, `overlay/index.html:212` | `updateLabels()` writes `style.left`/`top` every frame at uncapped monitor Hz (layout thrash on gaming rigs), and `three.min.js` loads from `cdnjs` (breaks offline and violates Twitch Extension CSP). | Vendor `overlay/vendor/three.min.js`; switch labels to GPU-composited `transform: translate3d()` with `0.5px` dirty check; add `?fps=30` Eco Mode; add `tags=smart` idle fade. |
| **7** | **In-stream control & Channel Point friction** | `server/admin.html:13,92-95` | `/admin` is a wide multi-card page awkward inside OBS, and Channel Points require hand-typing exact reward titles into a raw `<textarea>`. | Add `/admin?dock=1` (`320px` single-column dark **OBS Custom Browser Dock**), and use Helix `channel:manage:redemptions` for a **1-Click Recommended Rewards Installer** + auto-refund on busy/cooldown. |

---

## 3. Phased Execution Roadmap (`v0.2` → `v1.0+`)

```mermaid
flowchart LR
    P0["Phase 0: Safety & OBS Perf (Wks 1-2)"]
    P1["Phase 1: 60s Setup & Pilots (Wks 3-5)"]
    G1{"Pilot Gate: >=60% W2 Ret & >=15% Chat"}
    P2["Phase 2: Desktop App & Cozy Depth (Wks 6-9)"]
    P3["Phase 3: Vertical 9:16 & Viral Loops (Wks 10-13)"]
    P4["Phase 4: Relay, Extension & Steam v1.0 (Wks 14-19)"]
    P5["Phase 5: Cat Passport Ecosystem (Post-v1.0)"]

    P0 --> P1 --> G1
    G1 -->|Pass| P2 --> P3 --> P4 --> P5
    G1 -->|Iterate| P1
```

---

### Phase 0 — Trust, Streamer Safety & OBS Performance (Weeks 1–2)
*Prerequisite before onboarding any mid-sized or partnered streamer.*

- **Moderation Sync & Name Safety**
  - Files: `server/twitch.js`, `server/kick.js`, `server/moderation.js` (new), `server/index.js`, `server/db.js`, `overlay/cats.js`, `server/admin.html`.
  - Subscribe to `tmi.js` `ban`, `timeout`, `messagedeleted`, and `clearchat` (plus Kick chat ban/delete Pusher events). On ban/timeout, broadcast `{type:'mod', action:'purge', key}` to remove the cat immediately, reset its custom `name` in SQLite to username (or delete), and revoke any linked `/play` token.
  - Add a fast normalized word filter (`server/moderation.js`: strips leetspeak/zero-width chars) on `!name` and `/play` guest usernames, with a streamer-editable blocked-word list in `/admin`.
  - Add an **Active Cats** drawer in `/admin` with 1-click **Reset Name**, **Evict**, and **Mute** actions.
- **Composited Polaroid `!photo` Export**
  - File: `overlay/cats.js` (`takePhoto` + render-frame hook around line 1357).
  - Draw the WebGL canvas onto an offscreen 2D canvas, paint projected cat name pills + active speech bubbles (`"cheese"`, `"✌️"`), and frame it in a cozy Polaroid footer (`📸 <Channel>'s Cat Room · <Date> · N pets`) before encoding JPEG and posting to `DISCORD_WEBHOOK`.
- **OBS Performance Budget, Deps & Core Hardening**
  - Files: `package.json`, `server/twitch-irc.js` (new, replaces `tmi.js`), `server/db.js`, `server/index.js`, `overlay/vendor/three.module.min.js` (new), `overlay/src/*` (native Browser ESM split), `overlay/style.css`.
  - Upgrade `ws` to `^8.22.3+` (patches High CVE `GHSA-37g9-w4hg-h9qr`) and replace abandoned `tmi.js` with EventSub `channel.chat.*` + a 55-line `ws` anonymous IRC fallback.
  - Fix SQLite hot paths (`db.tx()` around `pos` batch updates, pre-compiled statements, indexed `links` table, omit `rels`/`zones` from `/play` `initPayload`) and add 30s WS `ping`/`pong` reaping + `bufferedAmount` backpressure guard.
  - Fix `primary` overlay split-brain via lease heartbeat + secondary overlay Auto-Mirror + seeded minigame RNG; split `overlay/cats.js` into native Browser ES modules (`<script type="module">`) with a frame-driven `scheduler.js`.
  - Vendor Three.js locally so OBS works offline and future Twitch Extension CSP (`script-src 'self'`) is satisfied out of the box; pool weather/confetti in `THREE.InstancedMesh`, replace `tag.style.left`/`top` writes with `transform: translate3d(sx, sy, 0)` + `0.5px` dirty checks, add **Eco Mode** (`?fps=30`), and add **`tags=smart`** idle fade.
- **Exit Gate:** `npm test` (`test/smoke.mjs`) covers ban/timeout purge, word filtering, and local `three.min.js` serving; OBS CEF benchmark stays `< 2.5%` GPU at 50 active cats (1080p30 Eco Mode).

---

### Phase 1 — "60-Second Setup", OBS Dock & Live Streamer Pilots (Weeks 3–5)
*Goal: Eliminate every setup cliff and prove real streamer + chatter retention.*

- **Zero-Secret Twitch OAuth Device Code Flow (`DCF`)**
  - Files: `server/twitch-auth.js`, `server/index.js`, `server/admin.html`.
  - Implement `POST https://id.twitch.tv/oauth2/device` + polling `POST /oauth2/token` (`grant_type=urn:ietf:params:oauth:grant-type:device_code`) using one public `Chat Cats` Client ID (`Client-side / Public` app type — **no `client_secret` bundled**). Refresh tokens rotate cleanly without a secret.
  - Streamer clicks **Connect Twitch** in `/admin` → sees an 8-char code + 1-click link to `twitch.tv/activate` → authorized in 5 seconds for EventSub, Channel Points, Race Predictions, and Chat Replies. Retain `.env` `TWITCH_CLIENT_ID` override for self-hosters.
- **No-`.env` First-Run Wizard & Live Channel Reconnect**
  - Files: `server/index.js`, `server/admin.html`, `start.bat`.
  - Store `twitchChannel` and `kickChannel` in SQLite `kv` (`.env` remains an optional override). Changing a channel in `/admin` tears down and reconnects `connectTwitch` / `connectKick` live without restarting Node.
  - First run opens `/admin` straight into a clean 3-step Setup Card (Channel → Connect Twitch → Copy OBS Browser Source URL).
- **1-Click Channel Point Reward Installer & Auto-Refund**
  - Files: `server/twitch-auth.js` (add `channel:manage:redemptions`), `server/index.js`, `server/admin.html`.
  - One button in `/admin` creates a curated starter set of Twitch Channel Point rewards (*Feed the Cats*, *Catnip Frenzy*, *Drop Boxes*, *Start Cat Race*, *Custom Pet Style*) via Helix and binds them automatically in `redeems`.
  - Because Chat Cats owns the rewards it created, if a viewer redeems *Start Cat Race* while a race is already running, the server automatically refunds their points (`PATCH /channel_points/custom_rewards/redemptions` → `CANCELED`).
- **Auto-Reply `!cats` / `!play` in Twitch Chat**
  - Files: `server/twitch-auth.js` (add `user:write:chat`), `server/index.js`.
  - Opt-in toggle: when a viewer types `!play` or `!cats` and a public URL is active, Chat Cats replies via Helix `POST /chat/messages` with the live `/play` URL — no more updating Nightbot every time `trycloudflare.com` restarts.
- **OBS Custom Browser Dock (`/admin?dock=1`)**
  - File: `server/admin.html`.
  - Compact `320px` single-column dark layout designed for OBS Studio's *Docks → Custom Browser Docks*: big 1-tap Event & Minigame buttons, Chaos/Volume sliders, Refill Bowls, Room/Holiday switcher, and Active Cats quick-mod list.
- **Pilot Launch & Showcase Clips**
  - Record a crisp 60s `?trailer=1` clip in OBS (both 16:9 horizontal and 9:16 vertical cuts).
  - Recruit 5–10 pilot streamers across Just Chatting, Cozy Gaming, Art/VTuber, and Study/Co-working; track `/api/usage` for 2 weeks.
- **Go / No-Go Gate:**
  - Time-to-First-Cat `< 90s` on a fresh machine.
  - `>= 60%` Week-2 streamer retention (ran Chat Cats on 3+ streams unprompted).
  - `>= 15%` unique-chatter participation rate (`chatters / total stream chatters`).

---

### Phase 2 — Zero-Install Desktop App & Cozy Progression Depth (Weeks 6–9)
*Goal: Remove the Node.js install requirement completely and give regulars months of cozy progression.*

- **Zero-Install Windows Desktop Bundle**
  - Package the server as a **Node 22 Single Executable Application (SEA)** (`sea-config.json` + `postject`, leveraging built-in `node:sqlite` with zero native `.node` addon headaches) wrapped in a lightweight **Tauri v2 / native Windows system-tray launcher** (`ChatCats-Setup.exe`):
    - Tray menu: *Open Admin*, *Copy OBS Source URL*, *Copy OBS Dock URL*, *Mute Audio*, *Start with Windows*, *Quit*.
    - Bundles `cloudflared.exe` locally (no `winget` step) and runs daily rolling backups of `chatcats.sqlite` into `%APPDATA%/ChatCats/backups/`.
- **Channel Identity ("Make the Room Theirs")**
  - **House Pets (Generalizing `Lou`):** Turn the hardcoded `LOU` definition (`overlay/cats.js:1287`) into configurable permanent channel pets (`house_pets` in SQLite). Streamers add 1–3 of their real-life pets (custom name, species, look, birthday) that always live on stage even when chat is empty. Keep Lou as the default demo/birthday mascot.
  - **Custom Wall Frame & Living Room TV:** Let streamers drop a PNG/GIF URL in `/admin` onto the `bedroom` framed picture (`overlay/cats.js:865`) and `living` room TV (`overlay/cats.js:880`), or toggle **Live TV Mode** (auto-displays Cat of the Day + cozy leaderboard stats right on the in-room TV).
- **Zero-Grind Cozy Loyalty Progression**
  - Fix `db.recentCats()` (`server/db.js:26`) to `LEFT JOIN stats` for `cmds` so every respawned cat knows its owner's `lvl` immediately on `init` (currently `lvl` only arrives on `chat`).
  - **Milestone Wardrobe (earned purely by hanging out — never scarce or lost):**
    - `Lvl 1` (8 cmds): Bandana / Bell collar
    - `Lvl 3` (72 cmds): Head-sprout / Wizard hat / Sunglasses
    - `Lvl 5` (200 cmds): Cozy sweater / Propeller cap / Sleepy nightcap (auto-worn during `!sleep`)
    - `Lvl 8` (512 cmds): Chef hat / Witch hat / Cape
    - `Lvl 10` (800 cmds): Star aura + **Adoptable Mini-Companion** (tiny floating bee, butterfly, duckling, or mini-kitten trailing the owner's `Cat` purely client-side — zero extra cat-cap slot, zero $O(N^2)$ collider overhead, cleanly solving `IDEAS.md:12`).
  - **Visible Hunger Cue (`IDEAS.md:70`):** Subtle droopy ears / empty-bowl thought bubble + tummy rumble animation when `hunger > 0.85`.
  - **Interactive Cat Bio Card on `/play`:** Tapping a cat boops it *and* pops a small card showing Name, Loyalty Level, Personality Trait, Best Friend, Nemesis, and Naps/Wins/Boops — with 1-tap *Pet* and *Follow* actions.
- **Content Expansion Pack 1**
  - **2 New Species (`SPECIES` rig + `sound.js`):** `fox` (bushy white-tipped tail, dark ear tips, playful yip) and `bunny` (tall/floppy ears, pom tail, hop-stride walk cycle).
  - **2 New Rooms (`setEnv`):**
    - `cafe` — Cozy Cat Café (espresso counter, rain window, round tables, multi-tier cat tree).
    - `rooftop` — Lo-Fi Twilight Balcony (string lights, skyline, potted plants, AC unit perch) paired with an optional **Pomodoro Study Timer** event (cats nap/study during focus blocks, throw confetti/zoomie parties during breaks — huge niche for co-working/coding/study streams).
  - **2 Signature Minigames:**
    - **Obstacle Course Steeplechase (`IDEAS.md:26`):** Boxes to hop over (`hopTo`), a cardboard tunnel, and a decoy "trap box" that lazy/zoomy cats occasionally refuse to leave.
    - **Co-op Boss Vacuum / Giant Yarn Raid:** Chat teams up (`!bap` / `!pounce` or `/play` taps) to knock down a mega-Roomba or unravel a giant yarn ball before the timer runs out.
- **Exit Gate:** Fresh zero-Node Windows VM installs and goes live in `< 60s`; D30 pilot streamer retention `>= 45%`.

---

### Phase 3 — Viral Growth Loops, Vertical 9:16 Stage & Multistreaming (Weeks 10–13)
*Goal: Capture the 2026 multistreaming wave (TikTok Live / YouTube Shorts) and build organic word-of-mouth into every broadcast.*

- **Vertical 9:16 "Cat Tower" Layout (`?layout=vertical`)**
  - Currently `fitCamera()` (`overlay/cats.js:10-13`) pulls far back on narrow 9:16 canvases, shrinking cats into specks.
  - Add a dedicated vertical camera + stacked 3-tier **Cat Tower** stage (`XMAX = 5.5`, tiered shelves at `y = 0, 2.6, 5.2`) so Aitum Vertical / Streamlabs Dual Output multistreamers get bold, readable pets filling a vertical TikTok/Shorts frame — a blue-ocean gap where *Stream Avatars* fails completely.
- **Multistream Chat & Universal Alert Bridge**
  - Native **YouTube Live** chat adapter (`server/youtube.js`).
  - **1-Click Streamer.bot / TikFinity / Social Stream Ninja Webhook Preset:** Add a clean `/api/webhook/alert` endpoint + exportable import preset mapping TikTok Live gifts (Rose → Treat, Galaxy → Fish Rain), YouTube Super Chats, Ko-fi, and Fourthwall orders directly into Chat Cats events — unlocking 100+ platforms without maintaining brittle unofficial TikTok scrapers.
- **Viral Discovery & Clip Mechanics**
  - **Raid Parade 2.0:** Upgrade `handleTwitch` `case 'raid'` (`overlay/cats.js:782`) so the incoming raider spawns as a giant Captain Cat carrying a raid banner (`🏴‍☠️ <Raider>'s Raid!`). When incoming raiders type `!cat` during the raid window, one of the visiting crew cats seamlessly transforms into their real cat.
  - **End-of-Stream "Daily Cat Gazette":** 1-click (or OBS scene-switch) recap card saved to `photos/` and posted to Discord: total cats visited, Cat of the Day, new best friendships & rivalries formed today, and race champions. Streamers post it in Discord after every stream, driving organic curiosity.

---

### Phase 4 — Steam `v1.0` Commercial Launch & Post-Revenue Scale (Weeks 14–19)
*Goal: Ship a polished `$0`-overhead desktop release first; only introduce paid cloud relay infrastructure once revenue funds it.*

- **Steam & itch.io `v1.0` Commercial Launch ($7.99–$9.99 One-Time)**
  - Follow the proven *LurkBait* / *Stream Avatars* indie playbook: one-time desktop purchase on Steam + itch.io (no monthly SaaS churn, `$0` server bill), with automatic Steam updates, Steam Cloud backup for `chatcats.sqlite`, and Wishlist/launch-week visibility.
  - Keep the live browser playground (`xbombjackx.github.io/chat-cats`) free and instant as the top-of-funnel conversion page.
- **Deferred (Post-Revenue Only — `$0` Budget Rule): Cloud Relay & Official Twitch Extension**
  - Once Steam sales justify a modest cloud bill, add a stateless WebSocket relay (`wss://relay.chatcats.app`) and an official Twitch Panel/Component Extension (zero `!link` codes via Twitch JWT + optional communal Bits drops). Until then, ignore Cloudflare Workers/Durable Objects and stay 100% local.

---

### Phase 5 — Ecosystem & Long-Term Moat (Post-`v1.0`)
- **Cross-Channel Cat Passport:** Opt-in cloud profile keyed to Twitch OAuth / Extension identity. When a viewer visits *any* streamer running Chat Cats, their customized pet walks in automatically with a passport stamp (`"Visited 12 Cat Rooms"`, respecting the host channel's species/hat settings). Viewers become the organic salesforce nudging other streamers to install Chat Cats.
- **Data-Driven Theme & Modding Workshop:** JSON-defined color palettes, custom hats/decals, and opt-in automatic seasonal micro-events (Spring Cherry Blossoms, Summer Kiddie Pool, Autumn Leaves, Halloween, Cozy Winter Fireplace) via Steam Workshop / local `mods/` folder.

---

## 4. Architecture Evolution Blueprint

See **[ARCHITECTURE.md](ARCHITECTURE.md)** for the full 8-finding codebase audit, 10-layer stack decision matrix (replacing `tmi.js`, native Browser ESM, Three.js color-management guardrails, `jsconfig.json` `checkJs`, Tauri v2 + Node SEA vs. Electron), and `v0.3` module layout.

The local-first design stays intact all the way to `v1.0+`. Every cloud connection is **100% outbound from the streamer's PC** — zero port-forwarding, zero firewall prompts, and zero cloud simulation costs:

```mermaid
flowchart TD
    subgraph StreamerPC["Streamer PC (ChatCats.exe / Node 22 SEA)"]
        Core["Local Hub (server/index.js)"]
        DB[("SQLite (chatcats.sqlite)")]
        OBS["OBS Browser Source (localhost:8080/?ui=0&bg=0) — Runs 3D AI Sim"]
        Dock["OBS Custom Dock (localhost:8080/admin?dock=1)"]
        Core <--> DB
        Core <-->|"Local WS (0ms)"| OBS
        Core <-->|"Local WS + HTTP"| Dock
    end

    subgraph Platforms["Live Platforms (Outbound Only)"]
        TW["Twitch IRC + EventSub WS + Helix (DCF)"]
        KK["Kick Pusher WS"]
        YT["YouTube Live / Streamer.bot Webhook"]
        DC["Discord Webhook (!photo & Gazette)"]
    end

    subgraph Cloud["Optional Post-Revenue Only (Deferred — $0 Rule)"]
        Relay["Hosted WS Relay (Deferred)"]
        Ext["Twitch Extension (Deferred)"]
        Relay <-->|"8 Hz state / pokes"| Ext
    end

    Core <--> TW
    Core <--> KK
    Core <--> YT
    Core --> DC
    Core -.->|"Optional (Post-Revenue)"| Relay
```

---

## 5. Explicit Anti-Roadmap ("What We Refuse to Build")

1. **No scarce virtual currency, `!work`/`!steal` commands, or tradable item inventories.** As noted in `IDEAS.md`, economies invite bot farming, anti-abuse engineering, and chat spam, turning a cozy room into a grind. All progression is cosmetic, loyalty-based, and never scarce.
2. **No heavy rigid-body 3D physics engines or external `.glb` pipelines.** Procedural voxel boxes + `decal()` planes keep loads `< 200ms`, memory tiny, and visual art cohesive across every new species and room.
3. **No mandatory monthly subscription to run a local overlay.** Streamers have severe SaaS fatigue. A $7.99–$9.99 one-time desktop purchase (plus optional communal Twitch Extension Bits) builds goodwill and word-of-mouth.
4. **No screen-hijacking chaos that ignores streamer layout.** No-go zones (`zoneQuads`), chaos bounds, and Eco Mode always take priority over spectacle.

---

## 6. North-Star Metrics & Pilot Scorecard

Extend `db.usageReport` (`/api/usage`) to track these concrete go/no-go metrics during Phase 1–2 pilots:

| Metric | Target | How Measured | Red-Flag Threshold |
|---|---|---|---|
| **Setup Time-to-First-Cat (TTFC)** | `< 90 seconds` | Timed onboarding on clean Windows PC | `> 5 minutes` (fix onboarding before adding features) |
| **Chatter Participation Rate** | `15% – 30%` | `unique chatters using Chat Cats / total unique stream chatters` | `< 8%` (discoverability or `!help` CTA broken) |
| **Chat Spam Ratio** | `< 8%` of chat lines | `!commands / total chatWindow messages` | `> 20%` (shift more actions to `/play`, Points, `VIBES`) |
| **Lurker Touch Share** | `>= 25%` of actions | `(/play pokes + pad cmds + Extension) / total actions` | `< 5%` (companion link isn't visible or reachable) |
| **Streamer Retention** | `D7 >= 70%`, `D14 >= 60%`, `D30 >= 45%` | `/api/usage` active stream days (`minutes > 15`) | `D14 < 40%` (overlay is a novelty, not a habit) |
| **OBS Resource Budget** | `< 2.5% GPU`, `< 1% CPU`, `< 120 MB RAM` | OBS CEF Task Manager at 40 cats, 1080p30 Eco | `> 6% GPU` (causes frame drops in AAA games) |

---

## 7. Immediate 7-Day Sprint Plan (First 7 Tickets)

Surgical, weekend-sized tickets to kick off Phase 0 and Phase 1 immediately:

1. **Ticket 1 — Patch `ws` CVE, Drop `tmi.js`, Ban/Timeout Cat Purge & SQLite Hot-Path Fixes**
   - *Files:* `package.json`, `server/twitch-irc.js`, `server/kick.js`, `server/moderation.js`, `server/db.js`, `server/index.js`, `overlay/cats.js`, `test/smoke.mjs`.
   - *Done when:* `ws >= 8.22.3` (`npm audit` clean), `tmi.js` removed, `ban`/`timeout` immediately evicts the user's cat & resets `!name`, blocked words are rejected on `!name` & `web:<name>`, `db.js` uses transactions/prepared statements/indexed `links`, and `wss` runs a 30s `ping`/`pong` reaper.
2. **Ticket 2 — Native Browser ESM Split, Primary Auto-Mirror, Vendored Three.js, `translate3d` Labels & `?fps=30` Eco Mode**
   - *Files:* `overlay/vendor/three.module.min.js`, `overlay/index.html`, `overlay/src/*`, `overlay/style.css`, `server/index.js`.
   - *Done when:* Zero external JS CDN requests at runtime, secondary overlays auto-mirror `primary` with lease failover, `updateLabels()` uses `translate3d` with `0.5px` dirty checks, particles use `InstancedMesh`, and `?fps=30` caps render cadence cleanly.
3. **Ticket 3 — Polaroid 2D Canvas Compositor for `!photo`**
   - *Files:* `overlay/cats.js`.
   - *Done when:* Saved `photos/*.jpg` and Discord webhook posts include crisp cat name tags, active speech bubbles, and a bottom Polaroid caption bar with channel name, date, and pet count.
4. **Ticket 4 — Zero-Secret Twitch OAuth Device Code Flow (`DCF`)**
   - *Files:* `server/twitch-auth.js`, `server/index.js`, `server/admin.html`.
   - *Done when:* Streamer connects Twitch in `/admin` with zero `TWITCH_CLIENT_SECRET` in `.env`, and EventSub + Predictions authenticate and auto-refresh cleanly.
5. **Ticket 5 — Live Channel Config in `/admin` + Narrow OBS Dock (`/admin?dock=1`)**
   - *Files:* `server/index.js`, `server/admin.html`.
   - *Done when:* Changing Twitch/Kick channel in `/admin` reconnects live without editing `.env` or restarting Node, and `?dock=1` fits cleanly inside a `320px` OBS Custom Browser Dock.
6. **Ticket 6 — 1-Click Channel Point Reward Installer & Auto-Refund**
   - *Files:* `server/twitch-auth.js`, `server/index.js`, `server/admin.html`.
   - *Done when:* One button creates starter rewards via Helix, auto-populates `redeems`, and refunds points automatically when a game/event is already active.
7. **Ticket 7 — Record 60s `?trailer=1` Showcase & Launch 5-Streamer Pilot Cohort**
   - *Deliverables:* 16:9 + 9:16 OBS recordings of `?trailer=1`, pilot onboarding checklist, and 14-day `/api/usage` tracking across 5 live channels.
