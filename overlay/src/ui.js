// Streamer panel UI, chat simulator, keyboard shortcuts, autodemo director & ?trailer=1 showcase.
import { applyTimeOfDay, applyEcoMode } from './scene.js';
import { S, q, PLAY, AUTODEMO, TRAILER, pick, rnd } from './state.js';
import { SFX } from './sound.js';
import { COLORS, EYES, PATTERNS, HATS, SPECIES } from './species.js';
import { defaultProps } from './props.js';
import { setEnv, setHoliday, rebuildZones, saveZones } from './rooms.js';
import { handleChat, spawnLou } from './cat.js';
import { events } from './events.js';
import { banner, tug } from './games.js';

export function logLine(user, msg, note) {
  if (typeof window !== 'undefined' && window.parent !== window) {
    try { parent.postMessage({ type: 'log', user, msg, note: note || '' }, '*'); } catch {}
  }
  const log = typeof document !== 'undefined' ? document.getElementById('log') : null;
  if (!log) return;
  const d = document.createElement('div');
  const b = document.createElement('b'); b.textContent = user;
  const m = document.createElement('span'); m.textContent = ': ' + msg;
  const n = document.createElement('span'); n.style.opacity = '0.6'; n.textContent = note ? ` — ${note}` : '';
  d.append(b, m, n);
  log.prepend(d);
  while (log.children.length > 30) log.lastChild.remove();
}

export function toast(t) { logLine('event', '', t); }

export function syncRoomButtons() {
  if (typeof document === 'undefined') return;
  const $ = s => document.querySelector(s);
  const labels = document.getElementById('labels');
  document.querySelectorAll('[data-env]').forEach(b => b.classList.toggle('on', b.dataset.env === S.ENV_NAME));
  document.querySelectorAll('[data-holiday]').forEach(b => b.classList.toggle('on', b.dataset.holiday === S.HOLIDAY_KIND));
  document.querySelectorAll('[data-species]').forEach(b => b.classList.toggle('on', b.dataset.species === S.SPECIES_MODE));
  document.querySelectorAll('[data-prop]').forEach(b => b.classList.toggle('on', S.placing === b.dataset.prop));
  $('#drawzone')?.classList.toggle('on', S.drawing);
  $('#bg')?.classList.toggle('on', document.body.classList.contains('demo-bg'));
  $('#tags')?.classList.toggle('on', !labels?.classList.contains('notags'));
}

export function initUi() {
  if (typeof document === 'undefined') return;
  const $ = s => document.querySelector(s);
  const labels = document.getElementById('labels');

  // Panel tabs
  document.querySelectorAll('#stream .tabs button').forEach(b => {
    b.onclick = () => {
      document.querySelectorAll('#stream .tabs button').forEach(x => x.classList.toggle('on', x === b));
      document.querySelectorAll('#stream section').forEach(s => { s.hidden = s.dataset.tab !== b.dataset.tab; });
    };
  });

  function resolveSimCmd(cmdStr, user) {
    if (!cmdStr.includes('@user')) return cmdStr;
    const u = user.toLowerCase();
    const other = [...S.cats.values()].find(c => !c.dead && c.name.toLowerCase() !== u && c.key.split(':')[1] !== u);
    return cmdStr.replace('@user', '@' + (other ? other.name : 'void_enjoyer'));
  }

  const simChat = (u, m) => { if (S.net.connected()) S.net.send({ type: 'chat', user: u, msg: m }); else handleChat(u, m); };
  const fireEv = name => { if (S.net.connected()) S.net.send({ type: 'event', name }); else events[name]?.(); };
  const send = () => { const u = $('#user')?.value.trim() || 'anon', m = $('#msg')?.value; if (!m) return; simChat(u, m); $('#msg').value = ''; };

  $('#send')?.addEventListener('click', send);
  $('#msg')?.addEventListener('keydown', e => { if (e.key === 'Enter') send(); });
  document.querySelectorAll('#chat [data-m]').forEach(b => {
    b.onclick = () => { const u = $('#user').value.trim() || 'anon'; simChat(u, resolveSimCmd(b.dataset.m, u)); };
  });
  document.querySelectorAll('[data-ev]').forEach(b => { b.onclick = () => fireEv(b.dataset.ev); });

  const NAMES = ['mochi', 'biscuit', 'pixel', 'noodle', 'tofu', 'gizmo', 'pepper', 'waffles', 'bean', 'miso', 'clover', 'ziggy', 'toast', 'nova', 'pudding'];
  $('#rand5')?.addEventListener('click', () => {
    for (let i = 0; i < 5; i++) {
      const u = pick(NAMES) + Math.floor(Math.random() * 99);
      const sp = S.SPECIES_MODE === 'mixed' ? pick(['cat', 'dog', 'raccoon', 'otter', 'fox', 'bunny']) : 'cat';
      simChat(u, `!${sp} ${pick(Object.keys(COLORS))} ${pick(PATTERNS)} ${pick(HATS.slice(0, 6))} eyes ${pick(Object.keys(EYES))}`);
    }
  });

  document.querySelectorAll('[data-prop]').forEach(b => {
    b.onclick = () => {
      const same = S.placing === b.dataset.prop;
      S.placing = same ? null : b.dataset.prop;
      S.drawing = false;
      document.body.style.cursor = S.placing ? 'crosshair' : '';
      syncRoomButtons();
    };
  });
  $('#refill')?.addEventListener('click', () => fireEv('refill'));
  $('#clearprops')?.addEventListener('click', () => fireEv('clearprops'));
  $('#drawzone')?.addEventListener('click', () => {
    S.drawing = !S.drawing; S.placing = null;
    document.body.style.cursor = S.drawing ? 'crosshair' : '';
    syncRoomButtons();
  });
  $('#clearzones')?.addEventListener('click', () => { S.zones = []; rebuildZones(); saveZones(); });

  {
    const b = $('#clearcats');
    let armed = null;
    if (b) {
      b.onclick = () => {
        if (!armed) { b.textContent = 'Really? Click again'; armed = setTimeout(() => { armed = null; b.textContent = 'Clear cats'; }, 4000); return; }
        clearTimeout(armed); armed = null; b.textContent = 'Clear cats';
        if (S.net.connected()) S.net.send({ type: 'event', name: 'clearcats' }); else events.clearcats();
      };
    }
  }

  $('#bg')?.addEventListener('click', () => { document.body.classList.toggle('demo-bg'); syncRoomButtons(); });
  $('#tags')?.addEventListener('click', () => { labels?.classList.toggle('notags'); syncRoomButtons(); });
  const st = document.createElement('style'); st.textContent = '.notags .tag{display:none}'; document.head.appendChild(st);
  $('#hideui')?.addEventListener('click', () => document.body.classList.add('hidden'));

  addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      S.placing = null; S.drawing = false;
      document.body.style.cursor = ''; syncRoomButtons();
      if (PLAY) {
        const pm = document.getElementById('play-modal'), lm = document.getElementById('link-modal'), bc = document.getElementById('pet-bio-card');
        if (pm) pm.hidden = true; if (lm) lm.hidden = true; if (bc) bc.hidden = true;
      }
      return;
    }
    const tag = document.activeElement?.tagName;
    if (!PLAY && (e.key === 'h' || e.key === 'H') && !e.ctrlKey && !e.metaKey && !e.altKey && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
      document.body.classList.toggle('hidden');
    }
  });

  document.querySelectorAll('[data-holiday]').forEach(b => {
    b.onclick = () => {
      setHoliday(b.dataset.holiday);
      fetch('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json', 'x-key': q.get('key') || '' }, body: JSON.stringify({ holiday: b.dataset.holiday }) }).catch(() => {});
    };
  });
  document.querySelectorAll('[data-species]').forEach(b => {
    b.onclick = () => {
      S.SPECIES_MODE = b.dataset.species; syncRoomButtons(); toast('animals: ' + b.dataset.species);
      fetch('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json', 'x-key': q.get('key') || '' }, body: JSON.stringify({ species: b.dataset.species }) }).catch(() => {});
    };
  });
  document.querySelectorAll('[data-env]').forEach(b => {
    b.onclick = () => {
      setEnv(b.dataset.env);
      fetch('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json', 'x-key': q.get('key') || '' }, body: JSON.stringify({ env: b.dataset.env }) }).catch(() => {});
    };
  });

  // Settings tab
  {
    const F = ['maxCats', 'cooldownMs', 'respawnHours', 'autoRefillMin', 'chaos', 'volume'];
    const key = q.get('key') || '';
    const el = id => document.getElementById(id);
    const show = s => {
      for (const k of F) if (el('s-' + k)) el('s-' + k).value = s[k];
      if (el('s-predictions')) el('s-predictions').checked = !!s.predictions;
      if (el('s-daynight')) el('s-daynight').checked = !!s.daynight;
      if (el('s-ecoMode')) el('s-ecoMode').checked = !!s.ecoMode;
      if (el('s-smartTags')) el('s-smartTags').checked = !!s.smartTags;
      if (el('s-webPlay')) el('s-webPlay').value = String(s.webPlay ?? 2);
      if (el('s-note')) el('s-note').textContent = 'saved on the server';
    };
    if (q.get('ws') !== '0') {
      fetch('/api/settings', { headers: { 'x-key': key } }).then(r => (r.ok ? r.json() : Promise.reject())).then(show).catch(() => {
        if (el('s-note')) el('s-note').textContent = 'no server here — local settings only';
      });
    }
    el('savesettings')?.addEventListener('click', async () => {
      const body = {
        predictions: el('s-predictions')?.checked ? 1 : 0,
        daynight: el('s-daynight')?.checked ? 1 : 0,
        ecoMode: el('s-ecoMode')?.checked ? 1 : 0,
        smartTags: el('s-smartTags')?.checked ? 1 : 0,
        webPlay: +(el('s-webPlay')?.value ?? 2),
      };
      for (const k of F) { const v = el('s-' + k)?.value.trim(); if (v !== '' && Number.isFinite(+v)) body[k] = +v; }
      if (body.maxCats > 0) S.MAX_CATS = body.maxCats;
      S.DAYNIGHT = !!body.daynight; applyTimeOfDay();
      S.ECO_MODE = !!body.ecoMode; applyEcoMode();
      S.SMART_TAGS = !!body.smartTags;
      if (body.autoRefillMin >= 0) S.AUTO_REFILL_MIN = body.autoRefillMin;
      if (body.chaos > 0) S.CHAOS = body.chaos;
      if (body.volume != null) SFX.volume(body.volume);
      try {
        const r = await fetch('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json', 'x-key': key }, body: JSON.stringify(body) });
        if (r.ok) { show(await r.json()); toast('settings saved'); } else throw 0;
      } catch { if (el('s-note')) el('s-note').textContent = 'applied locally (no server)'; }
    });
  }

  // ---------- Auto-demo director & ?trailer=1 ----------
  const DEMO_NAMES = ['mochi', 'biscuit', 'pixel', 'noodle', 'tofu', 'gizmo', 'pepper', 'waffles', 'bean', 'miso', 'clover', 'ziggy', 'nova', 'pudding', 'maple', 'sprout', 'pickle', 'olive', 'peach', 'tater'];
  const usedNames = new Set();
  function demoSpawn(n, species) {
    const looks = Object.keys(COLORS).filter(k => !['ginger', 'grey', 'tortie'].includes(k));
    const sizes = ['adult', 'adult', 'kitten', 'fat', 'skinny'];
    for (let i = 0; i < n; i++) {
      let name = pick(DEMO_NAMES); let k = 0;
      while (usedNames.has(name) && k++ < 30) name = pick(DEMO_NAMES) + Math.floor(Math.random() * 90);
      usedNames.add(name);
      const sp = species || (S.SPECIES_MODE === 'mixed' ? pick(['cat', 'cat', 'dog', 'fox', 'bunny', 'raccoon', 'otter']) : S.SPECIES_MODE);
      handleChat(name, `!${sp} ${pick(looks)} ${pick(PATTERNS)} ${pick(HATS.slice(0, 6))} ${pick(sizes)} eyes ${pick(Object.keys(EYES))}`);
    }
  }
  function randomCatName() { const l = [...S.cats.values()].filter(c => !c.dead); return l.length ? pick(l).name : null; }

  const director = {
    timers: [], on: false,
    start() {
      if (this.on) return; this.on = true;
      const chat = () => {
        if (!this.on) return;
        const who = randomCatName();
        if (who) {
          const other = randomCatName();
          const cmd = pick(['!meow', '!meow', '!jump', '!zoomies', '!lick', '!roll', '!stretch', '!pounce', '!hiss', '!sleep', '!loaf', '!wave', '!shake', '!stalk', '!sneak', '!spin', other && other !== who ? '!pet @' + other : '!meow', other && other !== who ? '!tackle @' + other : '!jump', other && other !== who ? '!follow @' + other : '!zoomies']);
          handleChat(who, cmd);
        }
        this.timers.push(setTimeout(chat, rnd(2500, 7000)));
      };
      const ev = () => {
        if (!this.on) return;
        const name = pick(['race', 'steeplechase', 'treat', 'treat', 'boxes', 'feeding', 'cucumber', 'doorbell', 'fish', 'laser', 'catnip', 'wrestlemania', 'vacuum', 'confetti', 'birthday', 'beds', 'rlgl', 'weather', 'catniproulette', 'boxroulette', 'tug']);
        if (name === 'race' || name === 'steeplechase') {
          events[name]({ joinSecs: 8 });
          this.timers.push(setTimeout(() => { for (const c of [...S.cats.values()].sort(() => Math.random() - 0.5).slice(0, 5)) handleChat(c.name, '!join'); }, 2000));
        } else if (name === 'tug') {
          events.tug();
          const ps = [...S.cats.values()].sort(() => Math.random() - 0.5).slice(0, 6);
          this.timers.push(setTimeout(() => { for (const c of ps) handleChat(c.name, '!join'); }, 2000));
          this.timers.push(setTimeout(() => {
            const pulls = setInterval(() => { if (!tug.on) { clearInterval(pulls); return; } const c = pick(ps); if (c && !c.dead) handleChat(c.name, '!pull'); }, 400);
            this.timers.push(pulls);
          }, 17000));
        } else if (name === 'boxroulette') {
          events.boxroulette();
          this.timers.push(setTimeout(() => { for (const c of [...S.cats.values()].sort(() => Math.random() - 0.5).slice(0, 5)) handleChat(c.name, '!pick ' + (1 + Math.floor(Math.random() * 5))); }, 3000));
        } else events[name]();
        this.timers.push(setTimeout(ev, ['race', 'steeplechase', 'beds', 'rlgl', 'birthday', 'tug'].includes(name) ? 70000 : name === 'boxroulette' ? 30000 : rnd(25000, 45000)));
      };
      chat(); this.timers.push(setTimeout(ev, 12000));
      if (S.cats.size < 6) demoSpawn(6 - S.cats.size);
      this.timers.push(setInterval(() => { if (S.cats.size < 7 && Math.random() < 0.5) demoSpawn(1); }, 45000));
    },
    stop() { this.on = false; for (const t of this.timers) { clearTimeout(t); clearInterval(t); } this.timers = []; },
  };

  function trailer() {
    const at = (ms, f) => setTimeout(f, ms);
    at(0, () => { demoSpawn(6); spawnLou(); banner('chat cats', 2500); });
    at(4000, () => { const n = randomCatName(); if (n) handleChat(n, '!zoomies'); });
    at(6000, () => { const a = randomCatName(), b = randomCatName(); if (a && b && a !== b) handleChat(a, '!pet @' + b); });
    at(9000, () => { events.treat(); });
    at(13000, () => { const a = randomCatName(), b = randomCatName(); if (a && b && a !== b) handleChat(a, '!sneak @' + b); });
    at(19000, () => { events.steeplechase({ joinSecs: 6 }); at(1500, () => { for (const c of [...S.cats.values()].slice(0, 5)) handleChat(c.name, '!join'); }); });
    at(42000, () => { events.boxes({ n: 4 }); });
    at(46000, () => { events.cucumber(); });
    at(52000, () => { events.vacuum(); });
    at(64000, () => { events.confetti(); banner('!cat to join', 4000); });
    at(70000, () => { director.start(); });
  }

  addEventListener('message', e => {
    const m = e.data; if (!m || typeof m !== 'object') return;
    if (m.type === 'chat' && typeof m.msg === 'string') handleChat(String(m.user || 'you').slice(0, 25), m.msg.slice(0, 80));
    else if (m.type === 'event' && events[m.name]) events[m.name](m);
    else if (m.type === 'env') setEnv(m.env);
    else if (m.type === 'species' && (SPECIES[m.species] || m.species === 'mixed')) S.SPECIES_MODE = m.species;
    else if (m.type === 'director') m.on ? director.start() : director.stop();
    else if (m.type === 'toggleui') document.body.classList.toggle('hidden');
  });

  if (window.parent !== window) document.body.classList.add('embedded');
  if (q.get('demo') === '1') {
    defaultProps();
    handleChat('mochi_fan', '!cat orange tabby crown eyes amber');
    handleChat('void_enjoyer', '!fox rust solid beanie eyes yellow');
    handleChat('cream_puff', '!bunny cream patch bow eyes blue');
  }
  if (AUTODEMO || TRAILER) {
    S.SPECIES_MODE = q.get('species') || 'mixed';
    if (!S.ENV_LOCKED) setEnv(q.get('env') || 'living');
    if (!S.props.some(p => !p.env)) defaultProps();
    document.body.classList.add('hidden');
  }
  if (AUTODEMO) setTimeout(() => { spawnLou(); director.start(); }, 300);
  if (TRAILER) setTimeout(trailer, 500);
}
