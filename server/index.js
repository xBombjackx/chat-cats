// chat-cats server: Twitch (IRC + EventSub) / Kick / YouTube / Webhook -> WebSocket Hub -> overlay.
// Separates read-only STATIC_ROOT from writable CHATCATS_DATA_DIR for portable desktop packaging.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { openDb } from './db.js';
import { connectTwitchIrc } from './twitch-irc.js';
import { connectKick } from './kick.js';
import { connectYouTube } from './youtube.js';
import { makeTwitchAuth } from './twitch-auth.js';
import { startEventSub } from './eventsub.js';
import { createModeration } from './moderation.js';
import { createHub } from './hub.js';
import { createRequestHandler } from './routes.js';

process.on('unhandledRejection', e => console.error('[unhandled]', e?.stack || e));
process.on('uncaughtException', e => console.error('[uncaught]', e?.stack || e));

const STATIC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.resolve(process.env.CHATCATS_DATA_DIR || STATIC_ROOT);
try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch {}
try { process.loadEnvFile(path.join(DATA_DIR, '.env')); } catch {
  if (DATA_DIR !== STATIC_ROOT) { try { process.loadEnvFile(path.join(STATIC_ROOT, '.env')); } catch {} }
}
const env = (k, d) => process.env[k] ?? d;

const PORT = +env('PORT', 8080);
const EVENTS = [
  'wrestlemania', 'catnip', 'fish', 'laser', 'nap', 'race', 'steeplechase', 'bossvac',
  'feeding', 'treat', 'boxes', 'vacuum', 'doorbell', 'cucumber', 'confetti', 'birthday',
  'weather', 'beds', 'rlgl', 'photo', 'gazette', 'pomodoro', 'catniproulette',
  'boxroulette', 'holiday', 'tug', 'refill', 'clearprops', 'clearcats',
];
const MAX_PLAYERS = +env('MAX_PLAYERS', 50);
const STATS = ['naps', 'pets', 'zoomies', 'wins', 'boops', 'cmds'];
const ENVS = ['none', 'bedroom', 'kitchen', 'living', 'garden', 'cafe', 'rooftop'];
const SPECIES_MODES = ['cat', 'dog', 'raccoon', 'otter', 'fox', 'bunny', 'mixed'];
const HOLIDAYS = ['none', 'halloween', 'xmas'];

const dbPath = process.env.DB_PATH ? path.resolve(DATA_DIR, process.env.DB_PATH) : path.join(DATA_DIR, 'chatcats.sqlite');
const db = openDb(dbPath);
const TUNNEL = env('TUNNEL', '0') === '1';
const KEY = env('ADMIN_KEY', '') || (TUNNEL ? db.get('adminKey', null) || (() => { const k = crypto.randomBytes(9).toString('base64url'); db.set('adminKey', k); return k; })() : '');

const status = {
  twitch: false,
  kick: false,
  youtube: false,
  eventsub: false,
  eventsubChat: false,
  twitchUser: null,
  overlays: 0,
  players: 0,
  publicUrl: env('PUBLIC_URL', '').replace(/\/+$/, '') || null,
};

const DEFAULTS = {
  predictions: +env('PREDICTIONS', 1),
  autoRefillMin: +env('AUTO_REFILL_MIN', 30),
  chaos: +env('CHAOS', 1),
  daynight: +env('DAYNIGHT', 0),
  cooldownMs: +env('COOLDOWN_MS', 2500),
  maxCats: +env('MAX_CATS', 30),
  respawnHours: +env('RESPAWN_HOURS', 6),
  webPlay: +env('WEB_PLAY', 2),
  volume: +env('VOLUME', 35),
  ecoMode: +env('ECO_MODE', 0),
  smartTags: +env('SMART_TAGS', 0),
  chatAnnounce: +env('CHAT_ANNOUNCE', 1),
  unlockAllCosmetics: +env('UNLOCK_ALL_COSMETICS', 0),
  pomodoroFocus: +env('POMODORO_FOCUS', 25),
  pomodoroBreak: +env('POMODORO_BREAK', 5),
};

const saved = db.get('settings', {});
const cfg = {
  ...DEFAULTS,
  twitchChannel: String(env('TWITCH_CHANNEL', '')).replace(/^#/, '').trim(),
  kickChannel: String(env('KICK_CHANNEL', '')).trim(),
  kickChatroomId: String(env('KICK_CHATROOM_ID', '')).trim(),
  youtubeApiKey: String(env('YOUTUBE_API_KEY', '')).trim(),
  youtubeVideoId: String(env('YOUTUBE_VIDEO_ID', '')).trim(),
  youtubeLiveChatId: String(env('YOUTUBE_LIVE_CHAT_ID', '')).trim(),
  twitchClientId: String(env('TWITCH_CLIENT_ID', '')).trim(),
  channelName: String(env('CHANNEL_NAME', '')).trim(),
  posterUrl: String(env('POSTER_URL', '')).trim(),
  blockedWords: [],
  ...saved,
};
cfg.env = ENVS.includes(cfg.env) ? cfg.env : (ENVS.includes(env('ENV', 'none')) ? env('ENV', 'none') : 'none');
cfg.species = SPECIES_MODES.includes(cfg.species) ? cfg.species : (SPECIES_MODES.includes(env('SPECIES', 'cat')) ? env('SPECIES', 'cat') : 'cat');
cfg.holiday = HOLIDAYS.includes(cfg.holiday) ? cfg.holiday : 'none';
if (!Array.isArray(cfg.blockedWords)) cfg.blockedWords = [];

function configPayload() {
  return {
    type: 'config',
    maxCats: cfg.maxCats,
    autoRefillMin: cfg.autoRefillMin,
    chaos: cfg.chaos,
    env: cfg.env,
    species: cfg.species,
    daynight: cfg.daynight,
    holiday: cfg.holiday,
    webPlay: cfg.webPlay,
    volume: cfg.volume,
    ecoMode: cfg.ecoMode,
    smartTags: cfg.smartTags,
    posterUrl: cfg.posterUrl,
    channelName: cfg.channelName || cfg.twitchChannel || cfg.kickChannel || 'Chat Cats',
    unlockAllCosmetics: cfg.unlockAllCosmetics,
    housePets: db.get('housePets', []),
  };
}

// ---------- chat pipeline ----------
const lastCmd = new Map();
const seenMsgIds = new Set();
const today = () => new Date().toISOString().slice(0, 10);
const catKey = (platform, user, id) => `${platform}:${String(id || user || 'anon').toLowerCase()}`;
const levelOf = key => Math.floor(Math.sqrt(db.statOf(key, 'cmds') / 8));
const VIBES = [
  [/\b(lol|lmao|haha|kekw|omegalul)\b|😂|🤣/i, 'lol'],
  [/\b(aw+|cute|adorable|precious)\b|🥹|😭/i, 'aww'],
  [/^(hi|hello|hey|yo|hii+|heyo)\b/i, 'hi'],
  [/^f$/i, 'f'],
  [/\b(gg|pog+|poggers|lets go+|hype)\b/i, 'hype'],
  [/\b(bye|gn|goodnight|cya)\b/i, 'bye'],
];
const chatWindow = [];
let lastVibe = 0;
let lastPlayBanner = 0;
let hub = null;
let moderation = null;

function catOfTheDay() {
  const d = today();
  let c = db.get('cotd', null);
  if (!c || c.date !== d) {
    const pick = db.randomCat(7 * 86400e3);
    c = pick ? { date: d, key: pick.key, name: pick.name } : null;
    if (c) db.set('cotd', c);
  }
  return c;
}

function initPayload(role = 'overlay') {
  const base = {
    type: 'init',
    cotd: catOfTheDay(),
    env: cfg.env,
    species: cfg.species,
    daynight: cfg.daynight,
    autoRefillMin: cfg.autoRefillMin,
    chaos: cfg.chaos,
    holiday: cfg.holiday,
    props: db.get('props', null),
    maxCats: cfg.maxCats,
    webPlay: cfg.webPlay,
    volume: cfg.volume,
    ecoMode: cfg.ecoMode,
    smartTags: cfg.smartTags,
    posterUrl: cfg.posterUrl,
    channelName: cfg.channelName || cfg.twitchChannel || cfg.kickChannel || 'Chat Cats',
    unlockAllCosmetics: cfg.unlockAllCosmetics,
    housePets: db.get('housePets', []),
  };
  if (role === 'play') return base;
  const recent = db.recentCats(cfg.respawnHours * 3600e3, cfg.maxCats);
  return {
    ...base,
    cats: recent,
    zones: db.get('zones', []),
    rels: db.relsForKeys(recent.map(c => c.key), 2000),
  };
}

function onPlain(msg) {
  const now = Date.now();
  if (now - lastVibe < 4000) return;
  for (const [re, kind] of VIBES) {
    if (re.test(msg)) {
      lastVibe = now;
      hub.broadcast({ type: 'vibe', kind }, 'overlay');
      break;
    }
  }
}

const energyIv = setInterval(() => {
  const now = Date.now();
  while (chatWindow.length && chatWindow[0] < now - 60000) chatWindow.shift();
  hub?.broadcast({ type: 'energy', perMin: chatWindow.length }, 'overlay');
}, 15000);
energyIv.unref?.();

function onChat({ platform, user, id, msg, msgId, free }) {
  if (msgId) {
    if (seenMsgIds.has(msgId)) return;
    seenMsgIds.add(msgId);
    if (seenMsgIds.size > 256) seenMsgIds.delete(seenMsgIds.values().next().value);
  }
  msg = String(msg ?? '').trim();
  user = String(user ?? 'anon').slice(0, 40) || 'anon';
  chatWindow.push(Date.now());
  if (!msg.startsWith('!')) { onPlain(msg); return; }
  const key = catKey(platform, user, id);
  const now = Date.now();
  const lm = msg.match(/^!link\s+(\d{4})\b/i);
  if (lm && platform !== 'web') { hub.linkPad(lm[1], { platform, user, id: id || user, key }); return; }

  if (/^!(play|pad|companion|cats)\b/i.test(msg) && status.publicUrl && now - lastPlayBanner > 30e3) {
    lastPlayBanner = now;
    const playLink = status.publicUrl.replace(/^https?:\/\//, '') + '/play';
    hub.broadcast({ type: 'playlink', url: playLink }, 'overlay');
    if (cfg.chatAnnounce && twitch.connected) {
      twitch.sendChatMessage(`🐾 Play with the cats live: ${status.publicUrl}/play (type !cat to spawn, !link on the page to drive your chat cat)`).catch(() => {});
    }
  }

  // Server-side !name moderation guard
  const nm = msg.match(/^!name(?:\s+(.*))?$/i);
  if (nm) {
    const rawName = (nm[1] || '').trim();
    if (rawName) {
      const checked = moderation.checkName(rawName, user);
      if (!checked.ok) {
        hub.broadcast({ type: 'log', platform, user, msg: '!name rejected by word filter' }, 'admin');
        return;
      }
      const prev = db.getCat(key);
      if (msgId) moderation.rememberNameChange(msgId, key, prev?.name || user);
    }
  }

  if (!free && platform !== 'admin') {
    if (now - (lastCmd.get(key) || 0) < cfg.cooldownMs) {
      hub.broadcast({ type: 'cooldown', key }, 'overlay');
      hub.broadcast({ type: 'log', platform, user, msg: msg + ' (cooldown)' }, 'admin');
      return;
    }
    lastCmd.set(key, now);
  }
  if (lastCmd.size > 5000) for (const [k, t] of lastCmd) if (now - t > 60e3) lastCmd.delete(k);

  const prev = db.getCat(key), away = prev ? now - prev.last : 0;
  db.touchCat(key);
  if (platform !== 'admin') { db.usage(today(), 'commands'); db.chatter(today(), key); db.bump(key, 'cmds'); }
  const seed = crypto.randomInt(0x7fffffff);
  hub.broadcast({ type: 'chat', platform, user, key, msg, away, lvl: levelOf(key), seed }, 'overlay');
  hub.broadcast({ type: 'log', platform, user, msg }, 'admin');
}

function fireEvent(name, by = 'admin', args = {}) {
  if (!EVENTS.includes(name)) return false;
  if (name === 'clearcats') db.clearCats();
  db.usage(today(), 'events');
  const seed = crypto.randomInt(0x7fffffff);
  const extra = (name === 'race' || name === 'steeplechase')
    ? { predictions: canPredict() }
    : name === 'pomodoro'
      ? { focus: args.focus || cfg.pomodoroFocus, break: args.break || cfg.pomodoroBreak }
      : {};
  hub.broadcast({ type: 'event', name, seed, ...args, ...extra }, 'overlay');
  hub.broadcast({ type: 'log', platform: 'event', user: by, msg: name }, 'admin');
  return true;
}

async function savePhoto(dataUrl, by, kind = 'photo') {
  const buf = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
  const dir = path.join(DATA_DIR, 'photos');
  fs.mkdirSync(dir, { recursive: true });
  const prefix = kind === 'gazette' ? 'gazette-' : '';
  const name = `${prefix}${new Date().toISOString().replace(/[:.]/g, '-')}.jpg`;
  fs.writeFileSync(path.join(dir, name), buf);
  hub.broadcast({ type: 'log', platform: kind, user: by, msg: `saved photos/${name}` }, 'admin');
  const hook = env('DISCORD_WEBHOOK');
  if (!hook) return;
  try {
    const form = new FormData();
    form.append('payload_json', JSON.stringify({ content: kind === 'gazette' ? `📰 Daily Cat Gazette (by ${by})` : `📸 ${by} took a photo` }));
    form.append('files[0]', new Blob([buf], { type: 'image/jpeg' }), name);
    const r = await fetch(hook, { method: 'POST', body: form });
    if (!r.ok) console.error('[photo] discord', r.status);
  } catch (e) { console.error('[photo] discord failed:', e.message); }
}

// ---------- twitch predictions ----------
const canPredict = () => !!(twitch?.connected && cfg.predictions && (twitch.info?.scopes || []).includes('channel:manage:predictions'));
let prediction = null;
async function onRace(m) {
  hub.broadcast({ type: 'log', platform: 'race', user: 'overlay', msg: m.phase + (m.name ? ': ' + m.name : '') }, 'admin');
  if (!canPredict()) return;
  try {
    if (m.phase === 'roster' && Array.isArray(m.racers) && m.racers.length >= 2) {
      const outcomes = m.racers.slice(0, 10).map(r => ({ title: String(r.name).slice(0, 25) }));
      const j = await twitch.helix('/predictions', { method: 'POST', body: JSON.stringify({ broadcaster_id: twitch.user.id, title: 'Cat race 🏁 who wins?', outcomes, prediction_window: 30 }) });
      const p = j.data?.[0]; if (!p) return;
      prediction = { id: p.id, outcomes: Object.fromEntries(p.outcomes.map(o => [o.title, o.id])) };
    } else if (m.phase === 'winner' && prediction) {
      const win = prediction.outcomes[String(m.name).slice(0, 25)];
      await twitch.helix('/predictions', { method: 'PATCH', body: JSON.stringify({ broadcaster_id: twitch.user.id, id: prediction.id, status: win ? 'RESOLVED' : 'CANCELED', winning_outcome_id: win }) });
      prediction = null;
    } else if (m.phase === 'cancel' && prediction) {
      await twitch.helix('/predictions', { method: 'PATCH', body: JSON.stringify({ broadcaster_id: twitch.user.id, id: prediction.id, status: 'CANCELED' }) });
      prediction = null;
    }
  } catch (e) { console.error('[race] prediction failed:', e.message); prediction = null; }
}

function describe(ev) {
  switch (ev.kind) {
    case 'follow': return 'followed';
    case 'sub': return `subscribed (tier ${(ev.tier || 1000) / 1000})`;
    case 'resub': return `resubbed, ${ev.months} months`;
    case 'gift': return `gifted ${ev.count} subs`;
    case 'cheer': return `cheered ${ev.bits} bits`;
    case 'raid': return `raided with ${ev.viewers} viewers`;
    case 'redeem': return `redeemed "${ev.reward}"${ev.input ? `: ${ev.input}` : ''}`;
  }
  return ev.kind;
}

function onTwitchEvent(ev) {
  ev.user = String(ev.user ?? 'someone').slice(0, 40);
  ev.id = String(ev.id ?? ev.user).toLowerCase();
  ev.reward = String(ev.reward ?? '');
  ev.input = String(ev.input ?? '').slice(0, 200);
  hub.broadcast({ type: 'log', platform: ev.platform || 'twitch', user: ev.user, msg: describe(ev) }, 'admin');
  if (ev.kind === 'redeem') {
    const map = db.get('redeems', {}), action = map[ev.reward.toLowerCase()];
    if (!action) return;
    if (action.startsWith('!')) {
      onChat({ platform: 'twitch', user: ev.user, id: ev.id, msg: (action + ' ' + ev.input).trim(), free: true });
    } else {
      const ok = fireEvent(action, ev.user);
      if (!ok && ev.rewardId && ev.redemptionId) {
        twitch.updateRedemptionStatus(ev.rewardId, ev.redemptionId, 'CANCELED').catch(() => {});
      }
    }
    return;
  }
  hub.broadcast({ type: 'twitch', ...ev, key: catKey(ev.platform || 'twitch', ev.user, ev.id) }, 'overlay');
}

function onWebhookAlert(b) {
  const kind = String(b.kind || '').toLowerCase();
  const platform = String(b.platform || b.source || 'webhook').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 16) || 'webhook';
  const user = String(b.user || 'viewer').slice(0, 40);
  const id = String(b.id || user).toLowerCase();
  if (kind === 'chat' && b.msg) {
    onChat({ platform, user, id, msg: String(b.msg), msgId: b.msgId ? String(b.msgId) : '' });
    return { ok: true, kind: 'chat' };
  }
  if (kind === 'event' && b.name) {
    const ok = fireEvent(String(b.name), `${platform}:${user}`, b.args || {});
    return ok ? { ok: true, kind: 'event', name: b.name } : { ok: false, error: 'unknown event' };
  }
  if (['follow', 'sub', 'resub', 'gift', 'cheer', 'raid'].includes(kind)) {
    onTwitchEvent({
      kind,
      platform,
      user,
      id,
      count: Number(b.count) || 1,
      bits: Number(b.bits || b.amount) || 100,
      viewers: Number(b.viewers) || 10,
      months: Number(b.months) || 1,
      tier: Number(b.tier) || 1000,
    });
    return { ok: true, kind };
  }
  if (kind === 'tip' || kind === 'tiktok_gift') {
    const amt = Math.max(1, Number(b.amount || b.coins || b.count) || 1);
    if (amt <= 5) fireEvent('treat', `${platform}:${user}`);
    else onTwitchEvent({ kind: 'cheer', platform, user, id, bits: Math.round(amt * 10) });
    return { ok: true, kind };
  }
  return { ok: false, error: 'unsupported webhook kind' };
}

// ---------- live chat source lifecycle ----------
let stopTwitchIrc = null;
let stopKick = null;
let stopYouTube = null;
let stopEventSub = null;

function syncChatSources() {
  stopTwitchIrc?.(); stopTwitchIrc = null;
  status.twitch = false;
  if (cfg.twitchChannel) {
    stopTwitchIrc = connectTwitchIrc(cfg.twitchChannel, {
      ircUrl: env('TWITCH_IRC_URL', undefined),
      onChat,
      onMod: ev => moderation.handleModEvent(ev),
      onStatus: ok => { status.twitch = ok || status.eventsubChat; hub?.sendStatus(); },
    });
    if (status.eventsubChat) stopTwitchIrc.setPaused(true);
  }

  stopKick?.(); stopKick = null;
  status.kick = false;
  if (cfg.kickChannel) {
    stopKick = connectKick(cfg.kickChannel, cfg.kickChatroomId || undefined, onChat, ok => {
      status.kick = ok; hub?.sendStatus();
    }, { onMod: ev => moderation.handleModEvent(ev) });
  }

  stopYouTube?.(); stopYouTube = null;
  status.youtube = false;
  if (cfg.youtubeApiKey && (cfg.youtubeLiveChatId || cfg.youtubeVideoId)) {
    stopYouTube = connectYouTube({
      apiKey: cfg.youtubeApiKey,
      liveChatId: cfg.youtubeLiveChatId,
      videoId: cfg.youtubeVideoId,
      onChat,
      onMod: ev => moderation.handleModEvent(ev),
      onStatus: ok => { status.youtube = ok; hub?.sendStatus(); },
    });
  }
  hub?.sendStatus();
}

const twitch = makeTwitchAuth({
  getClientId: () => env('TWITCH_CLIENT_ID', '') || cfg.twitchClientId,
  clientSecret: env('TWITCH_CLIENT_SECRET', ''),
  db,
  redirectUri: env('TWITCH_REDIRECT_URI', `http://localhost:${PORT}/auth/callback`),
  idUrl: env('TWITCH_ID_URL', undefined),
  apiUrl: env('TWITCH_API_URL', undefined),
  onConnected: () => { startTwitch(); hub?.sendStatus(); },
});

function stopTwitch() {
  stopEventSub?.(); stopEventSub = null;
  status.eventsub = false;
  status.eventsubChat = false;
  status.twitchUser = null;
  stopTwitchIrc?.setPaused(false);
}

function startTwitch() {
  if (!twitch.connected) return;
  stopEventSub?.();
  status.twitchUser = twitch.user?.login || null;
  const scopes = twitch.info?.scopes || [];
  const enableChat = scopes.includes('user:read:chat') && (!cfg.twitchChannel || cfg.twitchChannel.toLowerCase() === (twitch.user?.login || '').toLowerCase());
  stopEventSub = startEventSub({
    wsUrl: env('TWITCH_EVENTSUB_URL', undefined),
    helix: twitch.helix,
    userId: twitch.user.id,
    enableChat,
    onEvent: onTwitchEvent,
    onChat,
    onMod: ev => moderation.handleModEvent(ev),
    onStatus: ok => { status.eventsub = ok; hub?.sendStatus(); },
    onChatActive: active => {
      status.eventsubChat = active;
      if (active) status.twitch = true;
      stopTwitchIrc?.setPaused(active);
      hub?.sendStatus();
    },
  });
}

function setSettings(patch) {
  const prevChannels = `${cfg.twitchChannel}|${cfg.kickChannel}|${cfg.kickChatroomId}|${cfg.youtubeApiKey}|${cfg.youtubeLiveChatId}|${cfg.youtubeVideoId}`;
  for (const k of Object.keys(DEFAULTS)) {
    if (patch[k] != null && Number.isFinite(+patch[k])) {
      cfg[k] = k === 'chaos' ? Math.max(0.25, Math.min(3, +patch[k]))
        : k === 'volume' ? Math.max(0, Math.min(100, Math.round(+patch[k])))
          : Math.max(0, Math.round(+patch[k]));
    }
  }
  if (ENVS.includes(patch.env)) cfg.env = patch.env;
  if (SPECIES_MODES.includes(patch.species)) cfg.species = patch.species;
  if (HOLIDAYS.includes(patch.holiday)) cfg.holiday = patch.holiday;
  cfg.webPlay = Math.min(2, cfg.webPlay);
  for (const sk of ['twitchChannel', 'kickChannel', 'kickChatroomId', 'youtubeApiKey', 'youtubeVideoId', 'youtubeLiveChatId', 'twitchClientId', 'channelName', 'posterUrl']) {
    if (typeof patch[sk] === 'string') cfg[sk] = patch[sk].replace(/^#/, '').trim().slice(0, 300);
  }
  if (Array.isArray(patch.blockedWords)) {
    cfg.blockedWords = patch.blockedWords.map(w => String(w).trim()).filter(Boolean).slice(0, 200);
  }
  db.set('settings', cfg);
  const nextChannels = `${cfg.twitchChannel}|${cfg.kickChannel}|${cfg.kickChatroomId}|${cfg.youtubeApiKey}|${cfg.youtubeLiveChatId}|${cfg.youtubeVideoId}`;
  if (prevChannels !== nextChannels) syncChatSources();
  const cmsg = configPayload();
  hub.broadcast(cmsg, 'overlay');
  hub.broadcast(cmsg, 'play');
  return cfg;
}

function setHousePets(list) {
  const clean = (Array.isArray(list) ? list : []).slice(0, 3).map((p, i) => ({
    key: `house:${i + 1}`,
    name: String(p?.name || `Pet ${i + 1}`).replace(/[<>]/g, '').trim().slice(0, 20) || `Pet ${i + 1}`,
    look: {
      species: ['cat', 'dog', 'raccoon', 'otter', 'fox', 'bunny'].includes(p?.look?.species || p?.species) ? (p?.look?.species || p?.species) : 'cat',
      body: String(p?.look?.body || p?.body || 'orange').slice(0, 20),
      eyes: String(p?.look?.eyes || p?.eyes || 'green').slice(0, 20),
      pattern: String(p?.look?.pattern || p?.pattern || 'solid').slice(0, 20),
      spots: (p?.look?.spots || p?.spots) ? String(p?.look?.spots || p?.spots).slice(0, 20) : undefined,
      hat: String(p?.look?.hat || p?.hat || 'none').slice(0, 20),
      acc: String(p?.look?.acc || p?.acc || 'none').slice(0, 20),
      size: String(p?.look?.size || p?.size || 'adult').slice(0, 20),
    },
  }));
  db.set('housePets', clean);
  const cmsg = configPayload();
  hub.broadcast(cmsg, 'overlay');
  hub.broadcast(cmsg, 'play');
  return clean;
}

// ---------- HTTP + WS server ----------
const handler = createRequestHandler({
  staticRoot: STATIC_ROOT,
  key: KEY,
  status,
  cfg,
  defaults: DEFAULTS,
  events: EVENTS,
  stats: STATS,
  db,
  twitch,
  moderation: { adminAction: (...a) => moderation.adminAction(...a) },
  setSettings,
  setHousePets,
  catOfTheDay,
  fireEvent,
  onChat,
  onTwitchEvent,
  onWebhookAlert,
  canPredict,
  startTwitch,
  stopTwitch,
  sendStatus: () => hub?.sendStatus(),
});

const server = http.createServer(handler);
hub = createHub({
  server,
  db,
  cfg,
  status,
  key: KEY,
  maxPlayers: MAX_PLAYERS,
  pingIntervalMs: +env('WS_PING_MS', 30_000),
  leaseTimeoutMs: +env('PRIMARY_LEASE_MS', 3500),
  initPayload,
  onChat,
  onFireEvent: fireEvent,
  onRace,
  onSavePhoto: savePhoto,
  checkName: (raw, fb) => moderation.checkName(raw, fb),
  lastCmd,
});
moderation = createModeration({ db, hub, getBlockedWords: () => cfg.blockedWords });

if (twitch.connected) startTwitch();
syncChatSources();

const minsIv = setInterval(() => { if (status.overlays > 0) db.usage(today(), 'minutes'); }, 60000);
minsIv.unref?.();

// ---------- optional TUNNEL=1 free local cloudflared quick tunnel (untouched $0 fallback) ----------
function startTunnel(tries = 0) {
  let p;
  try { p = spawn(env('CLOUDFLARED', 'cloudflared'), ['tunnel', '--no-autoupdate', '--url', `http://localhost:${PORT}`], { stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (e) { console.error('[tunnel] could not start cloudflared:', e.message); return; }
  const scan = b => {
    const u = String(b).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
    if (u && u[0] !== status.publicUrl) {
      status.publicUrl = u[0];
      console.log(`[tunnel] companion page: ${u[0]}/play`);
      hub.sendStatus();
    }
  };
  p.stdout.on('data', scan); p.stderr.on('data', scan);
  p.on('error', e => console.error(e.code === 'ENOENT' ? '[tunnel] cloudflared not found. Install it (winget install Cloudflare.cloudflared) or set PUBLIC_URL' : '[tunnel] ' + e.message));
  p.on('exit', code => {
    if (code == null) return;
    status.publicUrl = null;
    hub.sendStatus();
    if (tries < 5) { console.log('[tunnel] exited, restarting'); setTimeout(() => startTunnel(tries + 1), 5000 * (tries + 1)); }
  });
  process.on('exit', () => p.kill());
}
if (TUNNEL) startTunnel();

server.listen(PORT, () => {
  const kq = KEY ? `key=${encodeURIComponent(KEY)}` : '';
  const admin = `http://localhost:${PORT}/admin${kq ? '?' + kq : ''}`;
  console.log(`chat-cats v0.3.0  overlay: http://localhost:${PORT}/?ui=0&bg=0${kq ? '&' + kq : ''}   admin: ${admin}`);
  if (env('OPEN_ADMIN') === '1') {
    try {
      spawn(process.platform === 'win32' ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open',
        process.platform === 'win32' ? ['/c', 'start', '', admin] : [admin],
        { stdio: 'ignore', detached: true }).unref();
    } catch {}
  }
});
