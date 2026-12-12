# Ideas backlog

Owner's list, grouped roughly cheapest to hardest within each bucket, with triage notes in *italics*.
Not commitments. Cross things off or reorder freely.

## Your cat
- ~~Naming your cat separately from your username, `!name Biscuit`~~ — *done*
- ~~Accessories: collar, glasses, scarf, wings, backpack, bowtie~~ — *done*
- ~~Moods that show: hunger~~ — *done: bubbles at empty bowls + visible ear-droop & head slouch above `0.85` hunger (`v0.3.0`)*
- ~~Cat levels~~ — *done: `!level` from commands sent + milestone cosmetic unlocks & Level-10 mini-companions (`v0.3.0`)*
- ~~Personality traits picked at spawn~~ — *done: chill/lazy/zoomy/clingy/grumpy*
- ~~Kittens / mini-companions~~ — *done as client-side Level-10 trailing mini-companions (`bee`, `butterfly`, `duckling`, `minikitten`) with zero DB/cap overhead (`v0.3.0`)*
- ~~`!afk`~~ — *done (box or back corner)*
- ~~Your cat greets you when you come back after days away~~ — *done*

## Interaction between chatters
- `!pet`, `!boop`, `!hug`, `!fight @name` — *have pet/boop/hug and !tackle*
- `!gift @name fish` — item economy with fish as currency — *push back: inventory + anti-abuse, and it turns cozy into grind. If ever: cosmetic only, never scarce*
- ~~Learned friendships~~ — *done: pets warm, tackles cool, stored server-side on top of the hash*
- ~~`!follow @name`~~ — *done*
- ~~Group naps~~ — *done*
- ~~`!photo` to Discord~~ — *done (DISCORD_WEBHOOK)*

## Races and minigames
- **Cat race** — *DONE: `race` event, `!join`, bursts, distractions, butterfly, crown, Twitch Predictions hook*
- Obstacle course variant (boxes to jump, tunnel, a box some cats refuse to leave)
- ~~Red light / green light~~ — *done*
- ~~Box roulette~~ — *done*
- ~~Tug of war~~ — *done (`!pull`)*
- Cat stacking, chat votes when it falls — *no physics; fakeable with elevation, will look flimsy*
- Hide and seek: chat guesses where a named cat is — *low visual payoff, cats can only hide in boxes*
- Bingo: cat behaviours as squares
- Cat prediction: which cat reaches the bowl first — *Predictions hook exists now*
- ~~Catnip roulette~~ — *done*
- ~~Musical beds~~ — *done*

## Streamer / host tools
- ~~Weather: rain / snow~~ — *done*
- ~~Day/night cycle~~ — *done (setting)*
- ~~Seasonal decor: pumpkins, tree with falling ornaments~~ — *done (holiday setting)*
- ~~Roomba that cats ride~~ — *done (vacuum event)*
- ~~Cucumber event~~ — *done*
- ~~Vacuum event~~ — *done*
- ~~Doorbell~~ — *done*
- ~~Feeding time~~ — *done*
- ~~Treat cannon~~ — *done: `/api/event/treat?x=&z=`*
- ~~Sub/raid/bits hooks: raid box crate, sub confetti~~ — *done*

## Persistence and meta
- ~~Cozy leaderboards~~ — *done: naps, pets, zoomies, race wins, boops*
- ~~Cat of the day~~ — *done*
- ~~Cat census on /play~~ — *done*
- ~~Cats resume where they were~~ — *done (positions)*

## Project Plan & Phases

See [ROADMAP.md](ROADMAP.md) for the full `v0.2` → `v1.0+` product, architecture, growth, and distribution roadmap.

### Shipped (`v0.2.x`)
- Full 4-species voxel rig (`cat`, `dog`, `raccoon`, `otter`) with markings/decals, sizes, hats, accessories, traits, hunger, and learned pair affinities.
- 5 rooms (`none`, `bedroom`, `kitchen`, `living`, `garden`), seasonal holiday decor (`halloween`, `xmas`), and day/night lighting.
- 25 streamer events and 6 chat minigames (including Twitch Predictions and animated join countdown card), plus procedural Web Audio (`sound.js`).
- `/play` companion pad with `!link` chat account linking, `TUNNEL=1` `cloudflared` quick-tunnel support, `start.bat` launcher, multi-overlay real-time sync (`props`, `zones`, `events`, simulated chat), 3D viewport/UI layering fixes, and `npm test` (`test/smoke.mjs`).
- ~~Push `master` so the GitHub Pages live demo reflects the latest 3D viewport, UI, and gameplay fixes~~ — *done*

### Upcoming Phases (Summary — Full Details in [ROADMAP.md](ROADMAP.md))
- **Phase 0 — Trust, Streamer Safety & OBS Perf:** Twitch/Kick ban & timeout cat purge, `!name` word filter, vendored `three.min.js`, `translate3d` labels + `?fps=30` Eco Mode, Polaroid `!photo` compositor.
- **Phase 1 — 60-Second Setup & Live Streamer Pilots:** Zero-secret Twitch OAuth Device Code Flow (DCF), live channel config in `/admin`, 1-click Channel Point reward installer, narrow OBS Custom Dock (`/admin?dock=1`), `?trailer=1` clips, 5–10 streamer pilots.
- **Phase 2 — Zero-Install Desktop App & Cozy Depth:** Standalone Windows executable (Node 22 SEA / Tauri tray), configurable House Pets (generalizing Lou), custom wall poster / TV art, `!level` milestone wardrobe + Level 10 mini-companions, visible hunger cue, `fox`/`bunny` species, `cafe`/`rooftop` rooms, obstacle-course race.
- **Phase 3 — Viral Loops & Multistreaming:** Vertical 9:16 Cat Tower layout, YouTube Live + 1-click Streamer.bot/TikFinity alert bridge, Raid Parade 2.0, Daily Cat Gazette recap cards.
- **Phase 4 — Relay, Twitch Extension & Steam `v1.0`:** Stateless WebSocket relay (`chatcats.app/play/<channel>`), official Twitch Panel/Component Extension, Steam & itch.io one-time release.
