# Ideas backlog

Owner's list, grouped roughly cheapest to hardest within each bucket, with triage notes in *italics*.
Not commitments. Cross things off or reorder freely.

## Your cat
- ~~Naming your cat separately from your username, `!name Biscuit`~~ — *done*
- ~~Accessories: collar, glasses, scarf, wings, backpack, bowtie~~ — *done*
- ~~Moods that show: hunger~~ — *done via bubbles (complaints at empty bowls, hearts when fed); a visible model change is still open*
- ~~Cat levels~~ — *done: `!level` from commands sent; no unlocks yet*
- ~~Personality traits picked at spawn~~ — *done: chill/lazy/zoomy/clingy/grumpy*
- Kittens: long-time regulars can have their cat "adopt" a kitten that follows them — *structural: breaks one-cat-per-chatter (cap, eviction, persistence)*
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

### Shipped (`v0.2.x`)
- Full 4-species voxel rig (`cat`, `dog`, `raccoon`, `otter`) with markings/decals, sizes, hats, accessories, traits, hunger, and learned pair affinities.
- 5 rooms (`none`, `bedroom`, `kitchen`, `living`, `garden`), seasonal holiday decor (`halloween`, `xmas`), and day/night lighting.
- 25 streamer events and 6 chat minigames (including Twitch Predictions and animated join countdown card), plus procedural Web Audio (`sound.js`).
- `/play` companion pad with `!link` chat account linking, `TUNNEL=1` `cloudflared` quick-tunnel support, `start.bat` launcher, multi-overlay real-time sync (`props`, `zones`, `events`, simulated chat), and 3D viewport/UI layering fixes.

### Phase 1 — Live Streamer Pilots (Immediate Next)
1. Push `master` so the GitHub Pages live demo reflects the latest 3D viewport, UI, and gameplay fixes.
2. Record a 60s `?trailer=1` showcase clip in OBS.
3. Recruit and onboard 3–5 just-chatting pilot streamers and monitor `/api/usage` retention metrics.

### Phase 2 — Zero-Install Packaging & Polish (If Pilots Retain)
- Portable Windows bundle (ship a bundled `node.exe` so streamers do not need to install Node 22+ manually).
- Visible hunger tummy/droop model cue alongside the existing speech-bubble cues.
- Loyalty level cosmetic unlocks (`!level` tier 5/10 hats and collars).
- Obstacle-course race variant (boxes to jump, tunnel).

### Phase 3 — Distribution Scale (Post-Validation)
- Twitch Extension version of `/play` (removes the tunnel requirement completely) or a hosted multi-tenant relay.
