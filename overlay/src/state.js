// Central shared client state (replaces ~25 implicit window globals).

export const q = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
export const PLAY = q.get('mode') === 'play';
export const AUTODEMO = q.get('autodemo') === '1';
export const TRAILER = q.get('trailer') === '1';
export const VERTICAL = q.get('layout') === 'vertical';

export const S = {
  // Stage bounds (adjusted by ?depth=0 or ?layout=vertical)
  XMAX: VERTICAL ? 5.5 : 11,
  ZMIN: VERTICAL ? -4.5 : -7,
  ZMAX: VERTICAL ? 2.5 : 3,
  VERTICAL,

  // Role & network
  PLAY,
  MIRROR: PLAY,          // true on /play and on non-primary secondary overlays
  PRIMARY: !PLAY,        // elected by server Hub
  PAD_MODE: 2,
  watchers: 0,
  booted: false,
  nextShortId: 1,
  shortIdByKey: new Map(),
  keyByShortId: new Map(),

  // Server-synced config
  MAX_CATS: 30,
  SPECIES_MODE: 'cat',
  ENV_NAME: 'none',
  ENV_LOCKED: false,
  HOLIDAY_KIND: 'none',
  DAYNIGHT: q.get('daynight') === '1',
  NIGHT: 0,
  ENERGY: 0.5,
  AUTO_REFILL_MIN: 30,
  CHAOS: 1,
  ECO_MODE: q.get('fps') != null || q.get('eco') === '1',
  TARGET_FPS: q.get('fps') ? Math.max(10, Math.min(120, +q.get('fps') || 30)) : 0,
  SMART_TAGS: q.get('tags') === 'smart',
  POSTER_URL: '',
  CHANNEL_NAME: 'Chat Cats',
  UNLOCK_ALL: AUTODEMO || TRAILER || q.get('demo') === '1',
  housePets: [],

  // Entities & world
  cats: new Map(),       // key -> Cat
  props: [],
  obstacles: [],
  zones: [],
  zoneQuads: [],
  zonesLocked: false,
  REL: {},               // 'a|b' -> learned delta
  cotdKey: null,
  busy: false,
  vac: null,
  bossVac: null,
  laser: null,
  treats: [],
  weather: { kind: null, t0: 0 },
  roulette: { on: false, picks: {}, boxes: [] },
  pomodoro: { on: false, phase: 'idle', endAt: 0, focusMin: 25, breakMin: 5 },
  photoWanted: false,
  photoKind: 'photo',
  photoBy: '',
  lastPhoto: 0,
  lastRefill: typeof performance !== 'undefined' ? performance.now() : 0,

  // Seeded PRNG (used by minigames; defaults to Math.random)
  rng: Math.random,

  // UI hooks & network bridge (populated by modules)
  placing: null,
  drawing: false,
  playFollow: null,
  net: {
    send() {},
    connected() { return false; },
  },
  callbacks: {
    syncRoomButtons() {},
    onPadCooldown() {},
    onPadMsg() {},
    playCam() {},
    banner() {},
    logLine() {},
    toast() {},
    updatePosterTexture() {},
  },
};

export function shortIdFor(key) {
  let id = S.shortIdByKey.get(key);
  if (!id) {
    id = S.nextShortId++;
    S.shortIdByKey.set(key, id);
    S.keyByShortId.set(id, key);
  }
  return id;
}

export const pick = a => a[Math.floor(Math.random() * a.length)];
export const pickRng = a => a[Math.floor(S.rng() * a.length)];
export const rnd = (a, b) => a + Math.random() * (b - a);
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const normA = a => Math.atan2(Math.sin(a), Math.cos(a));
