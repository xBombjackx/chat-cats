# chat-cats

**Live demo:** https://xbombjackx.github.io/chat-cats/ — no install, fake chat keeps it busy, type your own commands.

Cozy voxel cats (plus dogs, raccoons, otters, foxes, and bunnies) for stream. Chat spawns and customizes a little pet, pets hang out on the overlay across 7 cozy rooms, and the streamer runs events and minigames — 100% locally at `$0`.

## Try it without installing anything

Open `overlay/demo.html` (or deploy the repo to GitHub Pages and share the root URL): a landing page with the overlay embedded in **auto-demo** mode — a crowd spawns, fake chat keeps typing, events fire on their own, and visitors can type commands themselves. `overlay/index.html?ws=0&autodemo=1&env=living` is the bare auto-demo; `?trailer=1` instead runs a scripted 70-second showcase (zoomies, a pet, a treat, a sneak attack, a race, box drop, cucumber, vacuum, confetti) for recording a clip in OBS.

## Run

Windows: double-click `start.bat` (installs on first run and opens `/admin` straight away — configure your Twitch/Kick/YouTube channels live in `/admin` with zero `.env` editing). By hand:

```
npm install
npm run dev
```

- Overlay: http://localhost:8080/ (press `H` to toggle the simulator/streamer panels)
- Admin & OBS Custom Browser Dock: http://localhost:8080/admin (or `/admin?dock=1` for a compact dark OBS dock)
- Vertical 9:16 Cat Tower (TikTok / YouTube Shorts): http://localhost:8080/?ui=0&bg=0&layout=vertical
- Companion page for viewers: http://localhost:8080/play — live mirrored pets, tap any pet to boop & open its Pet Bio Card
- Standalone demo without a server: open `overlay/index.html?demo=1&ws=0`

Node 22.13+ (uses built-in `node:sqlite`, **only 1 npm dependency: `ws`**, zero build step, offline vendored Three.js `0.187.0` + Nunito font). Twitch chat connects anonymously over our own IRCv3 WebSocket client (`server/twitch-irc.js`), Kick over Pusher (`server/kick.js`), YouTube Live Chat via optional Data API v3 polling (`server/youtube.js`), and StreamElements/Streamlabs/Ko-fi/TikFinity via `POST /api/webhook/alert`.

## OBS

Browser source → `http://localhost:8080/?ui=0&bg=0` (1920×1080). Transparent background. Add `&depth=0` for a shallow bottom strip, `&layout=vertical` for a 9:16 3-tier Cat Tower, `&tags=smart` to fade idle name tags (or `&tags=0` to hide them), `&fps=30` / `&eco=1` for low-GPU Eco Mode, and `&zoom=1.2` / `0.8` to frame tighter or wider. Open `/admin?dock=1` inside **OBS → Docks → Custom Browser Docks** for a compact dark control dock.

/admin has a *Set up your stream* card with the exact URL (key included) and a bot-command line for chat.

**Sound.** Meows, barks, hops, pops, a win fanfare and the doorbell are synthesized in the browser (no audio files). Volume is a setting (default 35, 0 = off) in /admin or the overlay's Settings tab; `&volume=N` on the URL overrides it. Tick *Control audio via OBS* on the browser source to give it its own mixer track. A normal browser tab stays silent until you click it once.

### Rooms

Pick a room on the streamer panel or admin settings: bedroom, kitchen, living room, garden, **cat café** (`cafe`), **lo-fi rooftop** (`rooftop`), or none (transparent, the default). Set a custom **Room Poster / Live TV** in `/admin` (image URL or `cotd` for a live Cat of the Day broadcast screen). Rooms bring furniture pets use, and your own props (bowls, boxes, perches, cat tower, café table, hurdles, tunnels) sit on top.

### No-go zones

Cats steer around screen rectangles (webcam, alerts) and are hard-clamped out of them, head included. Draw them on the overlay page: show the UI (`H`), *Draw zone*, drag a box. They persist on the server. Or pass them in the URL, as viewport fractions or percentages, which overrides the saved ones:

```
?nogo=0.7,0.55,0.3,0.45          x,y,w,h — one webcam box bottom-right
?nogo=70,55,30,45;0,0,25,20      several, separated by ;
```

Add `&zones=1` to see them in overlay mode.

## Twitch subs, bits, raids, follows, channel points

Enter a public Twitch Client ID in `/admin` (no Client Secret required!) and click **Connect Twitch (Device Code)** to authorize via Twitch Device Code Grant Flow. Tokens persist in SQLite and refresh automatically. Click **Install Starter Rewards** in `/admin` to create and map 5 ready-to-use Channel Point rewards in one click (failed redemptions auto-refund via Helix).

What happens on the overlay:

- **follow** — a pet turns to the camera, waves, says hi
- **sub / resub** — the subscriber's pet (spawned if needed) gets a party hat if bare-headed, everyone jumps, fish rain
- **gift subs / cheer / webhook tips** — fish rain scaled by count / bits, everyone celebrates on big ones
- **raid (Raid Parade 2.0)** — a giant crowned Captain Pet leads a raiding crew onto the stage; any raider who types `!cat` seamlessly converts a visitor into their own pet
- **moderation** — Twitch `CLEARCHAT`/`CLEARMSG` and Kick bans/deletes immediately purge or shush pets and revert deleted `!name` changes, backed by a normalized blocked-word filter and `/admin` Active Cats moderation controls
- **channel points** — map reward title → action on `/admin`, or use **Install Starter Rewards**

Simulate any of these without Twitch from the admin page, or `GET /api/test?kind=raid&user=bob&viewers=40`.

## Exposing it (companion page)

`/play` is only useful if viewers can reach the server: run a tunnel (`cloudflared tunnel --url http://localhost:8080`, ngrok, …) and hand out `https://<tunnel>/play`. Before you do, set `ADMIN_KEY` in `.env`. With it set, `/admin`, `/api/*`, `/auth` and the overlay's socket need `?key=<ADMIN_KEY>` (the OBS browser source URL too, and Stream Deck URLs); the companion page stays public. Overlay files themselves are always public — they contain nothing secret.

**Easiest:** install cloudflared (`winget install Cloudflare.cloudflared`), set `TUNNEL=1` in `.env`, restart. The server starts a free quick tunnel, shows the public `/play` link on /admin, and (if `ADMIN_KEY` is empty) generates an admin key and prints the keyed admin/overlay URLs in its window. Quick-tunnel addresses change on every restart; for a fixed one run your own tunnel and set `PUBLIC_URL`. When a public URL is known, `!play` in chat shows it on stream for 10 s.

On the companion page viewers can also style a pet and drive it from a button dock (meow, jump, zoomies, !join…) without typing in chat. Chatters tap *I'm in chat*, get a code, type `!link 1234` in chat, and from then on the page drives their real chat cat (same cooldown as chat; the browser stays linked). Lurkers can play as a guest pet keyed `web:<name>` (a chatter's name is refused, one page can switch names once a minute). *Viewers on the companion page* in settings (`WEB_PLAY`): 2 anyone, 1 only linked chatters, 0 watch-and-boop. On phones the page shows half the stage, follows your pet, and pans by dragging.

## Pilot checklist

1. Double-click `start.bat` (Windows). First run installs, makes `.env` and opens it: set `TWITCH_CHANNEL`. Run it again; /admin opens.
2. /admin → *Set up your stream*: copy the OBS URL into a Browser source (canvas size, tick *Control audio via OBS*).
3. Open the overlay in a browser, press H, *Props → Draw zone* over the webcam/alerts.
4. Optional: `TUNNEL=1` for the companion page, add the bot command from /admin.
5. Say `!cat` in chat. If the cat shows up, you're live.

## More minigames & events

- **Steeplechase** (`steeplechase` event): obstacle-course race with hurdles, a crawl tunnel, and a distractor cardboard box trap.
- **Boss Vacuum Raid** (`bossvac` event): a giant Mega-Roomba invades the stage; chat spams `!bap` (and `/play` viewers tap it) to defeat it together.
- **Pomodoro co-working timer** (`pomodoro` event): focus/break cycles where pets study quietly during Focus and celebrate with zoomies/confetti on Break.
- **Daily Cat Gazette** (`gazette` event) & **Polaroid Photo** (`!photo` / `photo` event): Polaroid-framed snapshots and newspaper-style Daily Gazette recaps with leaderboard stats saved under `photos/` and posted to Discord if `DISCORD_WEBHOOK` is set.
- **House Pets**: persistent streamer mascots configured in `/admin` that are immune to `maxCats` eviction.
- **Loyalty unlocks & Level-10 mini-companions**: chatters level up with activity (`!level`) to unlock milestone hats (`sprout`, `wizard`, `propeller`, `nightcap`, `chef`, `witch`), accessories (`bandana`, `bell`, `sunglasses`, `sweater`, `cape`), and Level-10 trailing mini-companions (`bee`, `butterfly`, `duckling`, `minikitten`).
- **Musical beds** (`beds` event): join window, then beds appear one fewer than the players. Music plays, they wander; STOP, they rush; whoever is left standing is out. Last one wins.
- **Red light / green light** (`rlgl` event): players line up, the laser sits at the finish. Green: run. Red: freeze — each cat has its own reaction time, and anyone still moving gets caught. First to the line wins.

Chat: `!level` shows loyalty level (grows with commands sent). Pets warm a pair up and tackles cool it down over time, on top of the secret base affinity — friendships are learned and remembered.

- **Tug of war** (`tug` event): join, get split into red and blue on a yarn string, then spam `!pull`. 25 seconds or a big lead wins; the losers get yanked over.
- **Catnip roulette** (`catniproulette`): one random cat gets it, everyone else watches.
- **Box roulette** (`boxroulette`): five numbered boxes drop, chat types `!pick 3`, one box has the treat. Right guesses jump, wrong ones sulk.
- **Holiday decor** (setting, or the streamer panel): 🎃 pumpkins with faces, or 🎄 a tree with presents whose ornaments fall off when a cat climbs it.

Cats also react to plain chat, not only commands: "lol" gets giggles and rolls, "aww" gets hearts, a "hi" gets waves, "F" gets a solemn sit, "pog" gets jumps. How busy chat is sets the stage's energy: a lively chat means more zoomies, a dead one means more naps. Bowls auto-refill every N minutes (setting, default 30).

Cats resume where they were: positions are saved every 20 seconds and restored on reload.

## Cat race

Fire the `race` event (streamer panel, admin page, Stream Deck `/api/event/race`, or a channel point reward mapped to `race`). Chat types `!join` for 20 seconds; if fewer than two join, random cats fill the field. Cats line up on the left, 3-2-1, then run right with speed bursts, grooming stops and a butterfly to chase. First across wins and wears a crown until the next race.

If Twitch is connected with the predictions scope, each race opens a 30-second Twitch Prediction with the racers as outcomes while the cats wait at the line, and resolves it on the winner. Toggle on the admin page. Tokens from before this feature need one more **Connect Twitch** to pick up the scope.

## Pilot metrics

The server counts per day: chat commands, unique chatters, streamer events, and minutes an overlay was connected. Admin page, or `GET /api/usage?days=14`. That's the number that tells you whether chat actually plays with it.

## Lou and the birthday girl button

Lou is a dilute tortie (blue-grey with orange patches, split forehead, one patched paw) who lives on the demo and appears whenever you press **🎂 Birthday girl** (streamer panel, admin page, `/api/event/birthday`). A cake with candles arrives, everyone puts on party hats and sings, Lou gets to it first and blows out the candles, then the whole crowd shares the cake until it's gone. Anyone can be a tortie: `!cat dilute tortie spots orange`, or `!cat gray spotted spots orange`.

## Leaderboards and cat of the day

Cozy, not competitive: most naps, most pets given, most zoomies, race wins, most booped on the companion page. `GET /api/leaderboard?n=5` or the admin page. One cat seen in the last week is picked as cat of the day (fixed per calendar day); its name tag glows gold.

## Stream Deck / hotkeys

Any HTTP GET or POST works:

```
http://localhost:8080/api/event/fish          wrestlemania catnip fish laser nap race feeding treat boxes vacuum doorbell cucumber confetti refill clearprops clearcats
http://localhost:8080/api/event/treat?x=4&z=1  treat cannon: aim in stage units (x -11..11, z -7..3); omit for random
http://localhost:8080/api/event/boxes?n=5      drop n temporary boxes (they vanish after 3 min)
http://localhost:8080/api/chat?user=bob&msg=!meow       add &platform=twitch to test cooldowns
http://localhost:8080/api/status
http://localhost:8080/api/settings                       GET, or POST {"maxCats":30,"cooldownMs":2500,"respawnHours":6}
```

## Animals

The rig is species-based. Cats, dogs, raccoons and otters ship; each species is one body-builder function plus a voice table, and everything else (traits, hunger, rooms, furniture, races, fights, sneak attacks, the companion page) is shared. Pick the channel's animal in the admin settings: cats, dogs, raccoons, otters, or **mixed**, where `!cat`, `!dog`, `!raccoon` and `!otter` each spawn their own kind. In single-animal mode every spawn command makes that animal, so a dog channel's viewers can still type `!cat` out of habit. `!meow` / `!bark` / `!woof` / `!chitter` / `!squeak` / `!speak` all do the species' noise. Dogs get `spotted` and `patch` patterns and pant; raccoons have the mask and ringed tail; otters are long and low with a flat tail.

## Chat commands

- `!cat [color] [pattern] [hat] [size] eyes <color>` — spawn or restyle; sizes `kitten skinny adult fat`
- `!meow !jump !spin !sleep !loaf !wave !zoomies !stretch !roll !pounce !hiss !shake !stalk !lick !leave`
- `!join` — enter the cat race while the window is open
- `!name Biscuit` — name your cat (tag shows it; `!pet @biscuit` and `!pet @yourusername` both work) · `!name` resets
- `!afk` — your cat curls up in a free box or a back corner until your next command · `!follow @name` — tag along with someone for a minute
- Regulars who come back after a day get a welcome from their cat
- `!pet @name` — walk over and nuzzle · `!tackle @name` — pick a fight · `!stalk [@name]` — creep up and pounce · `!sneak [@name]` — hide behind something, in a box, or up on furniture, then spring

Props: food bowl, water, scratch post, ball, cardboard box (cats climb in, peek out, and sometimes lie in wait to swipe at whoever walks past — which can start a fight), perch (cats hop up and lounge). Each cat also has a fixed sleeping style: loaf, on its side, or belly-up.

Each cat also has a secret personality (chill, lazy, zoomy, clingy or grumpy) that weights what it does when left alone, and a hunger clock: about fifteen minutes after eating it starts hunting for a full bowl, and if there isn't one it sits by the empty bowl, stares at the camera and complains. Just-fed cats purr hearts. Refill is on the streamer panel and `/api/event/refill`.

Cats have secret likes and dislikes (a stable hash per pair, nothing to configure): friends hang out together, greet with nose boops, share bowls and play ball together; rivals hiss when close, get stalked, fight over food and start scraps. Everyone else is neutral.

`!help` makes a viewer's cat list a few commands. A **chaos** setting (0.25–3) scales how often cats fight, stalk, sneak and ambush: turn it down for cozy, up for a bar fight. Per-user cooldown (a ⏳ bubble shows when a command is dropped), cat cap with least-recently-active eviction (raid visitors go first). Looks persist; cats active within the respawn window come back when the overlay reloads. Prop layout persists too. Cooldown, cap and respawn window are editable live on `/admin`; `.env` values are just the defaults.

## Layout

- `overlay/` — the OBS browser source. Single page, three.js from CDN, no build step.
  - `cats.js` — scene, `Cat` class, command parser, props, events, render loop
  - `net.js` — websocket client; receives `chat` / `event` / `props` / `zones` / `twitch` / `init` / `cooldown` / `config` / `poke` / `vibe` / `energy` / `banner`, sends `cat` / `catgone` / `props` / `zones` / `state` / `stat` / `rel` / `photo` / `pos` / `event` / `chat`
  - `?mode=play` — companion mode: no AI, mirrors `state` from the primary overlay at 8 Hz, clicks go back as `poke`, pad buttons as `cmd {user, cmd}` (server turns them into `web:` chat)
  - `sound.js` — `SFX(kind, cat)`: Web Audio synth for every sound
  - `style.css` — panels, name tags, speech bubbles
- `server/` — Node, no framework
  - `index.js` — http (static overlay, `/admin`, `/api/*`) + websocket hub, cooldowns, multi-overlay sync
  - `twitch.js` (tmi.js) / `kick.js` (Pusher ws) → normalized `{platform, user, id, msg}`
  - `twitch-auth.js` — OAuth code flow + Helix client; `eventsub.js` — EventSub websocket → `{kind, user, ...}`
  - `db.js` — SQLite: cat looks, prop layout, no-go zones, twitch token, redeem map
  - `admin.html` — streamer control page
- `test/` — `npm test` (`test/smoke.mjs`): HTTP/WS security, multi-overlay sync, `!link` flow, decal bounds, and room/holiday scene invariants

Cats are keyed `platform:username`; `!pet @name` matches by display name.

## Roadmap

Full `v0.2` → `v1.0+` product, engineering, and distribution plan: **[ROADMAP.md](ROADMAP.md)** · Architecture review & stack decisions: **[ARCHITECTURE.md](ARCHITECTURE.md)** · `$0`-cost implementation plan: **[PLAN.md](PLAN.md)**.

- [x] server: Twitch + Kick chat → websocket → overlay
- [x] persist looks + prop layout in SQLite
- [x] per-user cooldowns, cat cap with LRU eviction
- [x] admin page / Stream Deck HTTP endpoints for events
- [x] no-go zones (webcam rect etc.)
- [x] channel-point / sub / raid reactions via EventSub
- [x] companion page for click interaction (`/play`)
- [x] multi-overlay sync (`props`, `zones`, events, and simulator chat broadcast across connected overlays) & `npm test` smoke suite
- [x] live GitHub Pages demo (`autodemo=1` & `trailer=1`) pushed to `origin/master`
- [ ] **Phase 0 — Safety & OBS Perf:** Twitch/Kick ban & timeout purge, `!name` word filter, vendored `three.min.js`, `?fps=30` Eco Mode, Polaroid `!photo` compositor
- [ ] **Phase 1 — 60s Setup & Pilots:** zero-secret Twitch Device Code Flow (DCF), live channel config in `/admin`, 1-click Channel Point rewards, OBS Custom Dock (`?dock=1`), `?trailer=1` showcase, 5–10 streamer pilots
- [ ] **Phase 2 — Zero-Install Desktop & Cozy Depth:** standalone Windows app, House Pets, custom room art, `!level` milestone wardrobe, visible hunger cue, new species/rooms, obstacle-course race
- [ ] **Phase 3 — Multistream & Viral Loops:** vertical 9:16 Cat Tower layout, YouTube Live & Streamer.bot/TikFinity bridge, Raid Parade 2.0, Daily Cat Gazette recap
- [ ] **Phase 4 — Scale & `v1.0` Launch:** stateless `/play` relay, official Twitch Extension, Steam & itch.io release
