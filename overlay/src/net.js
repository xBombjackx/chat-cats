// WebSocket client: primary lease heartbeat, secondary overlay Auto-Mirror, compact roster + 8Hz state sync,
// server-seeded PRNG, moderation enforcement, and /play companion mirroring.
import { applyTimeOfDay, applyEcoMode } from './scene.js';
import { S, q, PLAY, shortIdFor } from './state.js';
import { packFlags, unpackFlags, packLook, unpackLook, mulberry32 } from './protocol.js';
import { SFX } from './sound.js';
import { spawnProp, applyRemoteProps, defaultProps } from './props.js';
import { setEnv, setHoliday, rebuildZones, freePoint, updatePosterTexture } from './rooms.js';
import { spawnCat, removeCat, crownCotd, handleChat, hooks } from './cat.js';
import { events, vibe, setEnergy, handleTwitch, handleMod, handlePoke, syncHousePets } from './events.js';
import { banner } from './games.js';

let rosterDirty = false;
let lastStateStr = '';

hooks.onRosterDirty = () => { rosterDirty = true; };

export function sendRosterIfDirty(force = false) {
  if (S.MIRROR || !S.net.connected()) return;
  if (!force && !rosterDirty) return;
  rosterDirty = false;
  const list = [...S.cats.values()].filter(c => !c.dead).map(c => [
    shortIdFor(c.key),
    c.key,
    c.name,
    packLook(c.look, c.effectiveHat()),
    c.lvl || 0,
  ]);
  S.net.send({ type: 'roster', cats: list });
}

export function applyRoster(m) {
  const seen = new Set();
  for (const [sid, key, name, lookStr, lvl = 0] of m.cats || []) {
    S.shortIdByKey.set(key, sid);
    S.keyByShortId.set(sid, key);
    seen.add(key);
    let c = S.cats.get(key);
    if (!c) {
      c = spawnCat(key, name, unpackLook(lookStr), true, { lvl });
      c.mirror = S.MIRROR;
      c.lk = lookStr;
    } else if (c.lk !== lookStr) {
      c.look = unpackLook(lookStr);
      c.lvl = lvl;
      c.build();
      c.lk = lookStr;
    }
    if (c.name !== name) c.setName(name);
    if (c.key === S.cotdKey && !c.tag.classList?.contains('cotd')) c.syncTag();
  }
  for (const c of [...S.cats.values()]) if (!seen.has(c.key)) removeCat(c);
  updatePlayCensus();
}

export function applyState(m) {
  if (!S.MIRROR) return;
  const seen = new Set();
  for (const row of m.cats || []) {
    // Support both compact [sid, x, z, f, elev, flags, bubble?] and legacy 11-tuple state frames
    let c, x, z, f, state, bubble, jumping, elev, inBox, afk;
    if (row.length >= 9) {
      const [key, name, rx, rz, rf, st, bub, jmp, lk, el = 0, ib = 0] = row;
      seen.add(key);
      c = S.cats.get(key);
      if (!c) { c = spawnCat(key, name, unpackLook(lk), true); c.mirror = true; c.g.position.set(rx, +el || 0, rz); c.g.rotation.y = rf; c.lk = lk; }
      else if (c.lk !== lk) { c.look = unpackLook(lk); c.build(); c.lk = lk; }
      if (c.name !== name) c.setName(name);
      x = rx; z = rz; f = rf; state = st; bubble = bub; jumping = jmp; elev = +el || 0; inBox = !!ib; afk = false;
    } else {
      const [sid, rx, rz, rf, el = 0, flags = 0, bub = ''] = row;
      const key = S.keyByShortId.get(sid);
      if (!key) continue;
      seen.add(key);
      c = S.cats.get(key);
      if (!c) continue;
      const fl = unpackFlags(flags);
      x = rx; z = rz; f = rf; elev = +el || 0; state = fl.state; jumping = fl.jumping; inBox = fl.inBox; afk = fl.afk; bubble = bub;
    }
    if (!c) continue;
    c.mirror = true;
    c.elev = elev; c.inBox = inBox;
    if (c.afk !== afk) { c.afk = afk; c.syncTag(); }
    if (c.jumpT < 0) c.g.position.y = c.elev;
    if (Math.hypot(c.g.position.x - x, c.g.position.z - z) > 4) c.g.position.set(x, c.elev, z);
    c.net = { x, z, f };
    c.moving = state === 'walk';
    if (c.state !== state) c.setState(state);
    if (bubble && bubble !== c.lastBubble) c.say(bubble);
    c.lastBubble = bubble;
    if (jumping && !c.wasJumping) c.jump();
    c.wasJumping = jumping;
  }
  if (m.cats?.length && m.cats[0].length >= 9) {
    for (const c of [...S.cats.values()]) if (!seen.has(c.key)) removeCat(c);
  }
  updatePlayCensus();
}

function updatePlayCensus() {
  if (!PLAY || typeof document === 'undefined') return;
  const cen = document.getElementById('census');
  if (cen) {
    const em = { cat: '🐱', dog: '🐶', raccoon: '🦝', otter: '🦦', fox: '🦊', bunny: '🐰' };
    cen.innerHTML = '';
    for (const c of S.cats.values()) {
      const d = document.createElement('div');
      d.textContent = (em[c.look.species] || '🐾') + ' ' + c.name + (c.state === 'sleep' ? ' 💤' : '');
      cen.appendChild(d);
    }
  }
  const h = document.getElementById('playhint');
  if (h) h.textContent = S.cats.size ? `${S.cats.size} pet${S.cats.size > 1 ? 's' : ''} · tap one to boop & inspect` : 'no pets yet — type !cat in chat';
}

function applyConfig(m) {
  if (m.maxCats) S.MAX_CATS = m.maxCats;
  if (m.env && !S.ENV_LOCKED) setEnv(m.env);
  if (m.species) { S.SPECIES_MODE = m.species; S.callbacks.syncRoomButtons(); }
  if (m.daynight != null && q.get('daynight') == null) { S.DAYNIGHT = !!m.daynight; applyTimeOfDay(); }
  if (m.holiday != null && !q.get('holiday')) setHoliday(m.holiday);
  if (m.autoRefillMin != null) S.AUTO_REFILL_MIN = +m.autoRefillMin;
  if (m.chaos != null) S.CHAOS = +m.chaos;
  if (m.volume != null) SFX.volume(m.volume);
  if (m.ecoMode != null && q.get('fps') == null) { S.ECO_MODE = !!m.ecoMode; S.TARGET_FPS = S.ECO_MODE ? 30 : 0; applyEcoMode(); }
  if (m.smartTags != null && q.get('tags') == null) S.SMART_TAGS = !!m.smartTags;
  if (m.posterUrl != null) { S.POSTER_URL = m.posterUrl; updatePosterTexture(); }
  if (m.channelName) S.CHANNEL_NAME = m.channelName;
  if (m.unlockAllCosmetics != null) S.UNLOCK_ALL = !!m.unlockAllCosmetics;
  if (m.webPlay != null && typeof document !== 'undefined') { S.PAD_MODE = +m.webPlay; document.body.classList.toggle('nopad', !S.PAD_MODE); }
  if (Array.isArray(m.housePets)) syncHousePets(m.housePets);
}

export function applyInit(m) {
  applyConfig(m);
  if (m.rels) for (const [k, v] of Object.entries(m.rels)) S.REL[k] = v;
  if (m.cotd) { S.cotdKey = m.cotd.key; setTimeout(() => { crownCotd(S.cats.get(S.cotdKey)); updatePosterTexture(); }, 800); }
  if (!S.zonesLocked && Array.isArray(m.zones)) { S.zones = m.zones; rebuildZones(); }
  if (S.booted) {
    if (!S.MIRROR) for (const c of m.cats || []) if (!S.cats.has(c.key)) spawnCat(c.key, c.name, c.look, true, { lvl: c.lvl || 0 });
    return;
  }
  S.booted = true;
  if (Array.isArray(m.props)) for (const p of m.props) spawnProp(p.type, p.x, p.z);
  else if (!S.props.some(p => !p.env)) defaultProps();
  if (!S.MIRROR) {
    for (const c of m.cats || []) {
      const cat = spawnCat(c.key, c.name, c.look, true, { lvl: c.lvl || 0 });
      cat.last = performance.now() - (Date.now() - c.last);
      if (Number.isFinite(c.x) && Number.isFinite(c.z)) {
        const f = freePoint(c.x, c.z);
        cat.g.position.set(f.x, 0, f.z);
      }
    }
    syncHousePets(S.housePets);
  }
  S.callbacks.syncRoomButtons();
  updatePlayCensus();
}

export function initNet() {
  if (typeof WebSocket === 'undefined' || q.get('ws') === '0') return;
  const url = q.get('ws') || (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
  let ws = null, retry = 1000, denied = false;

  function connect() {
    ws = new WebSocket(url);
    ws.onopen = () => {
      retry = 1000; lastStateStr = '';
      let token = '';
      if (PLAY) try { token = localStorage.getItem('chatcats_link') || ''; } catch {}
      ws.send(JSON.stringify({ type: 'hello', role: PLAY ? 'play' : 'overlay', headless: q.get('ui') === '0', key: q.get('key') || '', token }));
      S.callbacks.logLine('server', '', 'connected');
    };
    ws.onclose = () => { ws = null; if (denied) return; setTimeout(connect, retry); retry = Math.min(retry * 2, 10000); };
    ws.onerror = () => ws?.close();
    ws.onmessage = e => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.type === 'denied') { S.callbacks.logLine('server', '', 'denied — add ?key=<ADMIN_KEY> to the overlay URL'); denied = true; return; }
      if (m.type === 'init') applyInit(m);
      else if (m.type === 'role' && !PLAY) {
        const wasMirror = S.MIRROR;
        S.PRIMARY = !!m.primary;
        S.MIRROR = !S.PRIMARY;
        for (const c of S.cats.values()) c.mirror = S.MIRROR;
        if (S.PRIMARY && wasMirror) {
          syncHousePets(S.housePets);
          sendRosterIfDirty(true);
        }
      } else if (m.type === 'roster') applyRoster(m);
      else if (m.type === 'state') applyState(m);
      else if (m.type === 'mod') handleMod(m);
      else if (m.type === 'props' && Array.isArray(m.props)) applyRemoteProps(m.props);
      else if (m.type === 'config') applyConfig(m);
      else if (PLAY) {
        if (m.type === 'event' && ['fish', 'laser', 'confetti'].includes(m.name)) events[m.name](m);
        else if (m.type === 'banner') banner(m.text, m.ms);
        else if (m.type === 'cooldown' && m.ms) S.callbacks.onPadCooldown(m.ms);
        else if (['linkcode', 'linked', 'padmsg'].includes(m.type)) S.callbacks.onPadMsg(m);
        else if (m.type === 'full') { const h = document.getElementById('playhint'); if (h) h.textContent = 'room is full, try again later'; }
      } else {
        if (m.type === 'zones' && !S.zonesLocked && Array.isArray(m.zones)) { S.zones = m.zones; rebuildZones(); }
        else if (m.type === 'watchers') { S.watchers = m.n; if (S.PRIMARY && m.n > 0) sendRosterIfDirty(true); }
        else if (m.type === 'playlink') banner('🐾 play along: ' + m.url, 10000);
        else if (!S.MIRROR) {
          if (m.seed) S.rng = mulberry32(m.seed);
          if (m.type === 'chat') handleChat(m.user, m.msg, m.key, m.away || 0, m.lvl || 0);
          else if (m.type === 'event' && events[m.name]) events[m.name](m);
          else if (m.type === 'twitch') handleTwitch(m);
          else if (m.type === 'vibe') vibe(m.kind);
          else if (m.type === 'energy') setEnergy(m.perMin);
          else if (m.type === 'cooldown') { const c = S.cats.get(m.key); if (c) c.say('⏳'); }
          else if (m.type === 'poke') handlePoke(m.x, m.z, m.key);
        }
      }
    };
  }

  S.net.connected = () => !!(ws && ws.readyState === 1);
  S.net.send = o => { if (ws && ws.readyState === 1) ws.send(typeof o === 'string' ? o : JSON.stringify(o)); };
  connect();

  if (!PLAY) {
    // Save positions every 20s (primary only)
    setInterval(() => {
      if (S.MIRROR || !S.cats.size || !S.net.connected()) return;
      S.net.send({
        type: 'pos',
        cats: [...S.cats.values()].filter(c => !c.dead && !c.key.startsWith('raid:') && !c.housePet).map(c => [c.key, +c.g.position.x.toFixed(1), +c.g.position.z.toFixed(1)]),
      });
    }, 20000);

    // 1.5s primary lease heartbeat when no mirrors/watchers are active
    setInterval(() => {
      if (S.MIRROR || !S.net.connected()) return;
      if (!S.watchers) S.net.send({ type: 'tick' });
    }, 1500);

    // 8Hz compact kinematics stream (only when watchers/mirrors are connected)
    setInterval(() => {
      if (S.MIRROR || !S.watchers || !S.net.connected()) return;
      sendRosterIfDirty(false);
      const rows = [...S.cats.values()].filter(c => !c.dead).map(c => {
        const flags = packFlags(c.state, c.jumpT >= 0, c.inBox, c.afk);
        const bub = c.bubbleEl ? c.bubbleEl.textContent : '';
        const arr = [shortIdFor(c.key), +c.g.position.x.toFixed(2), +c.g.position.z.toFixed(2), +c.facing.toFixed(2), +c.elev.toFixed(2), flags];
        if (bub) arr.push(bub);
        return arr;
      });
      const raw = JSON.stringify({ type: 'state', t: Date.now(), cats: rows });
      if (raw === lastStateStr) return;
      lastStateStr = raw;
      S.net.send(raw);
    }, 125);
  }
}
