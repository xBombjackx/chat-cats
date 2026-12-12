// Streamer events, vibes, Twitch reactions (incl. Raid Parade 2.0), House Pets, Pomodoro timer,
// Daily Cat Gazette, moderation handlers, and companion poke handling.
import { THREE, scene, box, mat, basicMat, cylGeo, circleGeo, particles } from './scene.js';
import { S, pick, rnd, clamp } from './state.js';
import { after, every, cancelScope } from './scheduler.js';
import { SFX } from './sound.js';
import { COLORS, EYES, PATTERNS, HATS } from './species.js';
import { spawnProp, removeProp, refill, clearProps } from './props.js';
import { freePoint, setHoliday } from './rooms.js';
import {
  spawnCat, removeCat, spawnLou, zoomies, wrestle, stat, hooks, claimTreat,
} from './cat.js';
import { banner, game, race, tugOfWar, musicalBeds, redLightGreenLight, startBossVac, bapBossVac, endBossVac } from './games.js';

export function confettiBurst() {
  for (let i = 0; i < 24; i++) {
    after(i * 0.03, () => {
      particles.spawn({
        x: rnd(-3, 3), y: 4 + rnd(0, 2), z: rnd(-2, 1),
        sx: 0.22, sy: 0.22, sz: 0.05,
        color: pick([0xff6b6b, 0xffd166, 0x7fd6ff, 0xb28dff, 0x9fd6b5]),
        vy: rnd(1, 3), rx: rnd(0, 3), ry: rnd(0, 3), conf: true,
      });
    }, 'events');
  }
}

hooks.onConfettiBurst = confettiBurst;
hooks.onBirthdayCandles = () => { banner('🎂 make a wish, Lou!', 3000); confettiBurst(); };

export function takePhoto(by, kind = 'photo') {
  if (S.MIRROR) return 'not here';
  if (kind === 'photo' && performance.now() - S.lastPhoto < 20000) return 'camera is recharging';
  S.lastPhoto = performance.now();
  S.photoBy = by || 'streamer';
  S.photoKind = kind;
  if (kind === 'gazette') {
    banner('📰 PRINTING DAILY GAZETTE…', 2000);
    after(1.2, () => { banner(''); S.photoWanted = true; }, 'events');
    return 'printing gazette…';
  }
  banner('📸 say cheese!', 3200);
  for (const c of S.cats.values()) {
    if (c.onProp || c.dead) continue;
    c.giveUp(); c.facing = -Math.PI / 2; c.setState('sit'); c.timer = 4;
    c.gaze = { x: c.g.position.x, z: c.g.position.z + 20, until: performance.now() / 1000 + 4 };
    if (Math.random() < 0.4) c.say(pick(['😸', 'cheese', '✌️', ':3']));
  }
  after(3.0, () => { banner(''); S.photoWanted = true; }, 'events');
  return 'posing…';
}
hooks.onPhoto = by => takePhoto(by, 'photo');

export function syncHousePets(list) {
  S.housePets = Array.isArray(list) ? list : [];
  if (S.MIRROR) return;
  const wanted = new Set(S.housePets.map(p => p.key));
  for (const c of [...S.cats.values()]) {
    if (c.housePet && c.key.startsWith('house:') && !wanted.has(c.key)) removeCat(c);
  }
  for (const hp of S.housePets) {
    let c = S.cats.get(hp.key);
    if (!c) {
      c = spawnCat(hp.key, hp.name, hp.look, true, { housePet: true });
      c.say('💕');
    } else {
      c.name = hp.name;
      c.look = Object.assign({ species: 'cat', body: 'orange', eyes: 'green', pattern: 'solid', hat: 'none', acc: 'none', size: 'adult', companion: 'none' }, hp.look);
      c.build(); c.syncTag();
    }
  }
}

export function setEnergy(perMin) { S.ENERGY = clamp(perMin / 25, 0, 1); }

export function vibe(kind) {
  const inGame = c => c.racing || c.noCollide || c.riding || (race.phase !== 'idle' && race.racers.includes(c)) || (game.phase !== 'idle' && game.players.includes(c));
  const list = [...S.cats.values()].filter(c => !c.dead && !c.onProp && !c.anim && c.state !== 'sleep' && !inGame(c));
  if (!list.length) return;
  const some = list.sort(() => Math.random() - 0.5).slice(0, 1 + Math.floor(list.length / 3));
  some.forEach((c, i) => {
    after(i * 0.22, () => {
      if (c.dead) return;
      if (kind === 'lol') { c.say(pick(['😹', 'lol', 'hehe', '😆'])); if (Math.random() < 0.5) c.play('roll', 1.2); }
      else if (kind === 'aww') { c.say(pick(['💕', '🥹', ':3', 'prrr'])); c.gaze = { x: c.g.position.x, z: c.g.position.z + 20, until: performance.now() / 1000 + 3 }; }
      else if (kind === 'hi') { c.facing = -Math.PI / 2; c.wave(); c.say(pick(['hi!', 'o/', 'hello', '👋'])); }
      else if (kind === 'f') { c.giveUp(); c.facing = -Math.PI / 2; c.setState('sit'); c.timer = 4; c.say('F'); }
      else if (kind === 'hype') { c.jump(); c.say(pick(['🎉', 'POG', 'LETS GO', '!!'])); }
      else if (kind === 'bye') { c.facing = -Math.PI / 2; c.wave(); c.say(pick(['bye!', 'gn 💤', 'o/'])); }
    }, c);
  });
}

function refuge(c) {
  let best = null, bd = 40;
  for (const p of S.props) {
    if (!(p.h > 0 || p.type === 'box') || p.users >= (p.cap || 1)) continue;
    const d = Math.hypot(p.x - c.g.position.x, p.z - c.g.position.z);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}

export const events = {
  wrestlemania() {
    const list = [...S.cats.values()].filter(c => !c.dead);
    if (list.length < 2) { S.callbacks.toast('need 2+ cats'); return; }
    const [a, b] = list.sort(() => S.rng() - 0.5).slice(0, 2);
    wrestle(a, b, true);
  },
  refill() { refill(); S.callbacks.toast('refilled'); },
  clearcats() {
    cancelScope('events');
    for (const c of [...S.cats.values()]) if (!c.housePet) removeCat(c);
    race.end();
    if (game.phase !== 'idle') game.end();
    if (S.bossVac) endBossVac(false);
    S.busy = false;
    banner('');
    S.callbacks.toast('all cats cleared');
  },
  clearprops() { clearProps(); S.callbacks.toast('props cleared'); },
  catnip() {
    for (const c of S.cats.values()) {
      for (const e of c.eyes) e.scale.x = 3;
      zoomies(c, 8);
      c.say(pick(['!!!', 'WHEEE', 'MRRAOW', '😵‍💫']));
      after(8.5, () => { if (!c.dead) for (const e of c.eyes) e.scale.x = 1; }, c);
    }
    S.callbacks.toast('catnip loaded');
  },
  race(m) { race.start({ predictions: !!m?.predictions, joinSecs: m?.joinSecs, steeple: false }); },
  steeplechase(m) { race.start({ predictions: !!m?.predictions, joinSecs: m?.joinSecs, steeple: true }); },
  bossvac() { startBossVac(); },
  pomodoro(m) {
    if (S.MIRROR) return;
    if (S.pomodoro.on) {
      S.pomodoro.on = false; S.pomodoro.phase = 'idle'; cancelScope('pomodoro');
      banner('📚 Pomodoro stopped', 2500);
      return;
    }
    const focusMin = Math.max(1, Math.min(90, Number(m?.focus) || 25));
    const breakMin = Math.max(1, Math.min(30, Number(m?.break) || 5));
    S.pomodoro = { on: true, phase: 'focus', focusMin, breakMin, endAt: performance.now() + focusMin * 60_000 };
    SFX('chime');
    banner(`📚 FOCUS ${focusMin}:00`, 0);
    for (const c of S.cats.values()) { if (!c.dead && !c.onProp) { c.setState(Math.random() < 0.5 ? 'loaf' : 'sleep'); c.timer = 20; } }
    every(1, () => {
      if (!S.pomodoro.on) return;
      const left = Math.max(0, Math.ceil((S.pomodoro.endAt - performance.now()) / 1000));
      const mm = String(Math.floor(left / 60)).padStart(2, '0');
      const ss = String(left % 60).padStart(2, '0');
      if (left > 0) {
        banner(`${S.pomodoro.phase === 'focus' ? '📚 FOCUS' : '☕ BREAK'} ${mm}:${ss}`, 0);
        return;
      }
      SFX('chime');
      if (S.pomodoro.phase === 'focus') {
        S.pomodoro.phase = 'break';
        S.pomodoro.endAt = performance.now() + S.pomodoro.breakMin * 60_000;
        confettiBurst();
        for (const c of S.cats.values()) if (!c.dead) { c.jump(); c.say(pick(['🎉 break!', 'stretch!', 'yay!'])); }
      } else {
        S.pomodoro.on = false; S.pomodoro.phase = 'idle'; cancelScope('pomodoro');
        banner('📚 Session complete! ✨', 4000);
      }
    }, 'pomodoro');
  },
  vacuum() {
    if (S.vac || S.MIRROR) return;
    const g = new THREE.Group();
    const body = new THREE.Mesh(cylGeo(0.9, 0.9, 0.3, 16), mat(0x444a55));
    body.position.y = 0.15; g.add(body);
    box(g, 0.3, 0.1, 0.3, 0xff4d4d, 0, 0.35, 0);
    const z = (S.ZMIN + S.ZMAX) / 2;
    g.position.set(-S.XMAX - 2, 0, z);
    scene.add(g);
    S.vac = { mesh: g, t0: performance.now(), z };
    banner('🤖 VACUUM', 1500); S.callbacks.toast('vacuum');
    for (const c of S.cats.values()) {
      if (c.onProp) { if (c.inBox) c.hiding = true; c.say(pick(['👀', '…'])); continue; }
      c.giveUp(); c.say(pick(['!!', '😱', 'NOPE', 'hss'])); c.play('arch', 0.5);
      after(rnd(0.1, 0.6), () => {
        if (c.dead || !S.vac) return;
        const spot = refuge(c);
        if (spot) { c.goTo(spot); c.say(pick(['up!', 'hide!', '📦'])); }
        else {
          const away = c.g.position.z < z ? S.ZMIN + 0.5 : S.ZMAX - 0.5;
          c.walkTo(c.g.position.x + rnd(-3, 3), away, 6);
          c.onArrive = () => { if (S.vac) { c.gaze = { x: S.vac.mesh.position.x, z: S.vac.mesh.position.z, until: performance.now() / 1000 + 9 }; c.play('arch', 1.0); c.timer = 9; } };
        }
      }, c);
    }
    after(2.2, () => {
      if (!S.vac) return;
      const r = [...S.cats.values()].filter(c => !c.dead && !c.onProp && !c.riding && (c.trait === 'zoomy' || c.trait === 'chill') && Math.hypot(c.g.position.x - S.vac.mesh.position.x, c.g.position.z - S.vac.mesh.position.z) < 7);
      if (r.length && Math.random() < 0.7) {
        const c = pick(r); c.giveUp(); c.riding = true; c.noCollide = true; c.elev = 0.35; c.setState('sit'); c.timer = 99;
        c.say(pick(['wheee', '🤖🐾', 'taxi!']));
      }
    }, 'events');
    after(9.5, () => {
      if (S.vac) { scene.remove(S.vac.mesh); S.vac = null; }
      for (const c of S.cats.values()) {
        if (c.riding) { c.riding = false; c.noCollide = false; c.elev = 0; c.g.position.y = 0; c.g.position.x = clamp(c.g.position.x, -S.XMAX, S.XMAX); c.say('again!'); c.giveUp(); }
        else if (!c.dead && Math.random() < 0.5) c.say(pick(['…', 'phew', '😾']));
      }
    }, 'events');
  },
  doorbell() {
    SFX('ding'); banner('🔔 ding dong', 2000); S.callbacks.toast('doorbell');
    for (const c of S.cats.values()) {
      if (c.onProp) { c.say('👀'); continue; }
      c.giveUp(); c.say(pick(['!!', 'who?', '😨']));
      const side = c.g.position.x < 0 ? -1 : 1;
      c.walkTo(side * (S.XMAX - 0.3), S.ZMIN + rnd(0.3, 1.5), 5.5);
      c.onArrive = () => { c.facing = -Math.PI / 2; c.setState('sit'); c.timer = rnd(5, 8); };
    }
    after(5.0, () => {
      let i = 0;
      for (const c of S.cats.values()) {
        if (c.onProp) continue;
        after(i++ * rnd(0.4, 0.9), () => {
          if (c.dead) return;
          c.giveUp();
          c.facing = Math.atan2(-((S.ZMIN + S.ZMAX) / 2 - c.g.position.z), rnd(-4, 4) - c.g.position.x);
          c.play('stalk', 2.6);
          after(2.7, () => { if (!c.dead) { c.say(pick(['…', 'all clear?', '👀'])); c.timer = rnd(0.5, 2); } }, c);
        }, c);
      }
    }, 'events');
  },
  feeding() {
    refill();
    const bowls = S.props.filter(p => p.type === 'bowl');
    if (!bowls.length) { S.callbacks.toast('no bowls'); return; }
    banner('🍽️ FEEDING TIME', 2500); S.callbacks.toast('feeding time');
    let i = 0;
    for (const c of S.cats.values()) {
      c.hunger = 1;
      after(i++ * 0.25, () => {
        if (c.dead) return;
        if (c.onProp) c.dismountNow();
        c.giveUp(); c.say(pick(['FOOD', '!!', 'nom?', '🏃']));
        c.goTo(pick(bowls));
      }, c);
    }
  },
  cucumber() {
    const list = [...S.cats.values()].filter(c => !c.dead && !c.onProp && c.state !== 'walk' && !c.noCollide);
    if (!list.length) { S.callbacks.toast('no cat to prank'); return; }
    const c = pick(list);
    const g = new THREE.Group();
    box(g, 1.1, 0.28, 0.28, 0x3f9b3f, 0, 0.14, 0);
    box(g, 0.3, 0.3, 0.3, 0x2f7a2f, -0.55, 0.15, 0);
    g.rotation.y = rnd(0, Math.PI * 2);
    g.position.set(clamp(c.g.position.x - Math.cos(c.facing) * 1.4, -S.XMAX, S.XMAX), 0, clamp(c.g.position.z + Math.sin(c.facing) * 1.4, S.ZMIN, S.ZMAX));
    scene.add(g);
    S.callbacks.toast('cucumber behind ' + c.name);
    after(1.5, () => {
      if (c.dead) { scene.remove(g); return; }
      c.giveUp(); c.facing += Math.PI;
      after(0.4, () => {
        if (c.dead) return;
        c.jumpScale = 1.9; c.jump(); c.play('arch', 1.0); c.say(pick(['😱', 'WHAT', '!!!', 'AAAA']), 'pow');
        after(0.7, () => { if (!c.dead) { c.jumpScale = 1; zoomies(c, 3); } }, c);
        for (const o of S.cats.values()) {
          if (o !== c && !o.dead && Math.hypot(o.g.position.x - c.g.position.x, o.g.position.z - c.g.position.z) < 5) {
            o.gaze = { x: c.g.position.x, z: c.g.position.z, until: performance.now() / 1000 + 2 };
            if (Math.random() < 0.5) o.say(pick(['?', 'lol', '😹']));
          }
        }
      }, c);
    }, 'events');
    after(9.0, () => scene.remove(g), 'events');
  },
  treat(m) {
    const x = Number.isFinite(+m?.x) ? +m.x : rnd(-S.XMAX + 2, S.XMAX - 2);
    const z = Number.isFinite(+m?.z) ? +m.z : rnd(S.ZMIN + 1, S.ZMAX - 0.5);
    const f = freePoint(x, z);
    const t = box(scene, 0.5, 0.25, 0.12, 0xffa64d, f.x, 12, f.z);
    box(t, 0.2, 0.35, 0.1, 0xffa64d, -0.32, 0, 0);
    t.userData.vy = 0;
    S.treats.push(t);
    S.callbacks.toast('treat incoming');
  },
  boxes(m) {
    const n = clamp(+m?.n || 4, 1, 6);
    banner('📦 BOXES!', 2000); S.callbacks.toast('box drop');
    for (let i = 0; i < n; i++) {
      after(i * 0.35, () => {
        const f = freePoint(rnd(-S.XMAX + 1.5, S.XMAX - 1.5), rnd(S.ZMIN + 1, S.ZMAX - 1));
        const p = spawnProp('box', f.x, f.z);
        p.temp = true; p.mesh.position.y = 10; p.drop = true;
        after(180, () => { if (S.props.includes(p)) removeProp(p); }, 'events');
      }, 'events');
    }
  },
  birthday() {
    const lou = spawnLou();
    banner('🎂 HAPPY BIRTHDAY LOU 🎂', 5000); S.callbacks.toast('birthday girl');
    events.confetti();
    for (const p of [...S.props]) if (p.type === 'cake') removeProp(p);
    const f = freePoint(0, -0.5);
    const cake = spawnProp('cake', f.x, f.z); cake.temp = true;
    let i = 0;
    for (const c of S.cats.values()) {
      c.party = true; c.partyUntil = performance.now() + 120000; c.build();
      if (c !== lou) after(0.4 + i++ * 0.35, () => { if (!c.dead) c.say(pick(['🎶', 'happy birthday!', '🎉', '🎂'])); }, c);
    }
    hooks.onRosterDirty();
    lou.giveUp(); lou.say('me?? 🥹');
    after(0.8, () => { if (!lou.dead) lou.goTo(cake); }, lou);
    let j = 0;
    for (const c of S.cats.values()) {
      if (c !== lou) after(6.0 + j++ * 0.9, () => { if (!c.dead && S.props.includes(cake) && cake.amount > 0) { c.giveUp(); c.goTo(cake); } }, c);
    }
  },
  catniproulette() {
    const list = [...S.cats.values()].filter(c => !c.dead && !c.onProp);
    if (!list.length) { S.callbacks.toast('no cats'); return; }
    const c = list[Math.floor(S.rng() * list.length)];
    banner('🎰 catnip roulette… ' + c.name + '!', 3500); S.callbacks.toast('catnip roulette: ' + c.name);
    c.giveUp();
    for (const e of c.eyes) e.scale.x = 3;
    c.say(pick(['!!!', 'WHEEE', '😵‍💫', 'MRRAOW']));
    zoomies(c, 10); c.noCollide = false;
    after(10.5, () => { if (!c.dead) { for (const e of c.eyes) e.scale.x = 1; c.say('…'); c.play('shake', 0.7); } }, c);
  },
  boxroulette() {
    if (S.roulette.on || S.MIRROR) return;
    S.roulette.on = true; S.roulette.picks = {}; S.roulette.boxes = [];
    banner('📦 BOX ROULETTE — !pick 1-5', 4000); S.callbacks.toast('box roulette');
    const labels = typeof document !== 'undefined' ? document.getElementById('labels') : null;
    for (let i = 0; i < 5; i++) {
      const f = freePoint(-8 + i * 4, S.ZMIN + 3);
      const p = spawnProp('box', f.x, f.z);
      p.temp = true; p.roulette = i + 1; p.mesh.position.y = 10; p.drop = true;
      S.roulette.boxes.push(p);
      if (labels) {
        const l = document.createElement('div'); l.className = 'tag boxnum'; l.textContent = String(i + 1);
        labels.appendChild(l); p.label = l;
      }
    }
    after(15, () => {
      if (!S.roulette.on) return;
      const win = 1 + Math.floor(S.rng() * 5);
      const bx = S.roulette.boxes[win - 1];
      banner('📦 box ' + win + ' had the treat!', 5000);
      for (const p of S.roulette.boxes) {
        if (p !== bx) { if (p.label) p.label.textContent = '✖'; }
        else if (p.label) p.label.textContent = '🐟';
      }
      if (bx && S.props.includes(bx)) {
        if (bx.users) for (const c of S.cats.values()) if (c.onProp === bx) c.dismountNow();
        events.treat({ x: bx.x, z: bx.z + 1.6 });
      }
      const winners = Object.entries(S.roulette.picks).filter(([, n]) => n === win).map(([k]) => S.cats.get(k)).filter(c => c && !c.dead);
      const losers = Object.entries(S.roulette.picks).filter(([, n]) => n !== win).map(([k]) => S.cats.get(k)).filter(c => c && !c.dead);
      winners.forEach((c, i) => after(i * 0.15, () => { if (!c.dead) { c.jump(); c.say(pick(['🎉', 'YES', 'called it'])); } }, c));
      for (const c of losers) after(0.6 + rnd(0, 0.8), () => { if (!c.dead) c.say(pick(['aw', '😾', 'next time'])); }, c);
      S.callbacks.toast(`box roulette: ${winners.length} right, ${losers.length} wrong`);
      after(7, () => {
        for (const p of S.roulette.boxes) { p.label?.remove(); if (S.props.includes(p)) removeProp(p); }
        S.roulette.boxes = []; S.roulette.on = false;
      }, 'events');
    }, 'events');
  },
  holiday(m) { setHoliday(m?.kind || (S.HOLIDAY_KIND === 'none' ? 'halloween' : S.HOLIDAY_KIND === 'halloween' ? 'xmas' : 'none')); },
  tug() { game.open('🪢 TUG OF WAR — !join, then spam !pull', 15, tugOfWar); },
  beds() { game.open('🛏️ MUSICAL BEDS', 15, musicalBeds); },
  rlgl() { game.open('🚦 RED LIGHT GREEN LIGHT', 15, redLightGreenLight); },
  photo() { takePhoto('streamer', 'photo'); },
  gazette() { takePhoto('streamer', 'gazette'); },
  weather(m) {
    const kind = m?.kind || pick(['rain', 'snow']);
    if (S.weather.kind) return;
    S.weather.kind = kind; S.weather.t0 = performance.now();
    banner(kind === 'rain' ? '🌧️ RAIN' : '❄️ SNOW', 2500); S.callbacks.toast('weather: ' + kind);
    if (kind === 'rain') {
      for (const c of S.cats.values()) {
        if (c.onProp) { if (c.inBox) c.hiding = true; continue; }
        c.giveUp(); c.say(pick(['!!', 'wet', '😾', 'nope']));
        after(rnd(0.1, 0.9), () => {
          if (c.dead || !S.weather.kind) return;
          const spot = refuge(c);
          if (spot) c.goTo(spot);
          else { c.walkTo(c.g.position.x + rnd(-2, 2), S.ZMIN + rnd(0.3, 1.2), 5); c.onArrive = () => { c.setState('loaf'); c.timer = 20; }; }
        }, c);
      }
    } else {
      let i = 0;
      for (const c of S.cats.values()) {
        if (c.onProp) continue;
        after(i++ * 0.3, () => { if (c.dead) return; c.giveUp(); c.say(pick(['❄️', '!!', 'snow!', '🐾'])); if (Math.random() < 0.5) zoomies(c, 4); else c.play('roll', 1.2); }, c);
      }
    }
    after(40, () => {
      S.weather.kind = null;
      for (const c of S.cats.values()) if (!c.dead && Math.random() < 0.4) c.say(pick(['…', 'phew', '☀️']));
    }, 'events');
  },
  confetti() {
    for (let i = 0; i < 50; i++) {
      after(i * 0.04, () => {
        particles.spawn({
          x: rnd(-S.XMAX, S.XMAX), y: 11 + rnd(0, 3), z: rnd(S.ZMIN, S.ZMAX),
          sx: 0.25, sy: 0.25, sz: 0.05,
          color: pick([0xff6b6b, 0xffd166, 0x7fd6ff, 0xb28dff, 0x9fd6b5]),
          vy: -rnd(1, 2), rx: rnd(0, 3), ry: rnd(0, 3), conf: true,
        });
      }, 'events');
    }
  },
  nap() { for (const c of S.cats.values()) { c.target = null; c.setState('sleep'); c.timer = rnd(8, 12); } },
  fish(m) {
    const n = typeof m === 'number' ? m : (Number(m?.n) || 14);
    for (let i = 0; i < n; i++) {
      after(i * 0.22, () => {
        particles.spawn({
          x: rnd(-S.XMAX, S.XMAX), y: 13, z: rnd(S.ZMIN, S.ZMAX),
          sx: 0.65, sy: 0.3, sz: 0.14,
          color: pick([0x6cc4ff, 0xffa64d, 0xb6e36b]),
          vy: 0, rz: rnd(-0.5, 0.5), conf: false,
        });
      }, 'events');
    }
    if (!S.MIRROR) {
      for (const c of S.cats.values()) {
        after(rnd(0.3, 2.5), () => { if (!c.dead) { c.walkTo(rnd(-S.XMAX, S.XMAX), rnd(S.ZMIN, S.ZMAX), 4); c.onArrive = () => c.jump(); } }, c);
      }
    }
  },
  laser() {
    if (S.laser) return;
    S.laser = new THREE.Mesh(circleGeo(0.18, 12), basicMat(0xff2b2b, false));
    S.laser.renderOrder = 2; S.laser.rotation.x = -Math.PI / 2; S.laser.position.y = 0.12;
    S.laser.userData.t0 = performance.now();
    scene.add(S.laser);
    const chase = () => {
      if (!S.laser) return;
      for (const c of S.cats.values()) { c.walkTo(S.laser.position.x + rnd(-0.6, 0.6), S.laser.position.z, 5); c.onArrive = () => { if (Math.random() < 0.5) c.jump(); }; }
    };
    if (!S.MIRROR) { chase(); every(0.9, chase, 'laser'); }
    after(12, () => {
      cancelScope('laser');
      if (S.laser) { scene.remove(S.laser); S.laser = null; }
      for (const c of S.cats.values()) c.say('…');
    }, 'events');
  },
};

// ---------- Twitch & Alert Reactions (incl. Raid Parade 2.0) ----------
const randomLook = () => ({ body: pick(Object.keys(COLORS)), eyes: pick(Object.keys(EYES)), pattern: pick(PATTERNS), hat: pick(HATS.slice(0, 6)) });

function celebrate() {
  let i = 0;
  for (const c of S.cats.values()) {
    after(i++ * 0.09, () => { if (c.dead) return; c.jump(); if (Math.random() < 0.35) c.say(pick(['yay!', '🎉', 'MEOW', '!!'])); }, c);
  }
}

export function handleTwitch(m) {
  const key = m.key || 'twitch:' + String(m.id || m.user).toLowerCase();
  let cat = S.cats.get(key);
  switch (m.kind) {
    case 'follow': {
      const c = cat || pick([...S.cats.values()]);
      if (c) { c.target = null; c.setState('idle'); c.facing = -Math.PI / 2; c.wave(); c.say('hi ' + m.user + '!'); }
      S.callbacks.toast(m.user + ' followed');
      break;
    }
    case 'sub':
    case 'resub': {
      if (!cat) { cat = spawnCat(key, m.user, { hat: 'party' }); }
      else if (cat.look.hat === 'none') { cat.look.hat = 'party'; cat.build(); hooks.onRosterDirty(); }
      S.net.send({ type: 'cat', key, name: cat.name, look: cat.look });
      cat.jump(); cat.say(m.kind === 'resub' ? `${m.months} months! 🎉` : '🎉 subbed!');
      celebrate(); events.fish(8); events.confetti();
      S.callbacks.toast(m.user + (m.kind === 'resub' ? ' resubbed' : ' subscribed'));
      break;
    }
    case 'gift': {
      if (cat) { cat.jump(); cat.say(`🎁 x${m.count}`); }
      celebrate(); events.fish(clamp(4 + (m.count || 1) * 2, 6, 30));
      S.callbacks.toast(m.user + ' gifted ' + m.count);
      break;
    }
    case 'cheer': {
      if (cat) { cat.jump(); cat.say(`💎 ${m.bits}`); }
      events.fish(clamp(Math.round((m.bits || 100) / 50), 3, 30));
      if ((m.bits || 0) >= 500) celebrate();
      S.callbacks.toast(m.user + ' cheered ' + m.bits);
      break;
    }
    case 'raid': {
      banner(`🏴‍☠️ ${m.user}'s RAID (${m.viewers || 1})!`, 5000);
      // Raid Parade 2.0: Giant Captain Pet leads the raiding crew!
      const capKey = 'raid:cap:' + performance.now();
      const captain = spawnCat(capKey, m.user, { ...randomLook(), hat: 'crown' }, true, { captain: true });
      captain.visitor = true;
      captain.say(`🏴‍☠️ ${m.user} RAID!`);
      zoomies(captain, 6);
      after(90, () => { if (!captain.dead) { captain.say('bye!'); after(0.9, () => { if (!captain.dead) removeCat(captain); }, captain); } }, captain);

      const real = [...S.cats.values()].filter(c => !c.visitor).length;
      const n = Math.min(clamp(Math.round((m.viewers || 1) / 5), 2, 7), Math.max(0, S.MAX_CATS - real));
      for (let i = 0; i < n; i++) {
        after(i * 0.25, () => {
          const c = spawnCat('raid:' + performance.now() + ':' + i, m.user + "'s crew", randomLook(), true);
          c.visitor = true; c.say(pick(['RAID!', 'hi!!', '🏴‍☠️']));
          zoomies(c, 5);
          after(90, () => { if (!c.dead) { c.say('bye!'); after(0.9, () => { if (!c.dead) removeCat(c); }, c); } }, c);
        }, 'events');
      }
      for (const c of S.cats.values()) zoomies(c, 3);
      events.boxes({ n: clamp(Math.round((m.viewers || 1) / 10), 2, 5) });
      S.callbacks.toast(m.user + ' raided with ' + m.viewers);
      break;
    }
  }
}

export function handleMod(m) {
  if (!m) return;
  if (m.action === 'purge' && m.key) {
    const c = S.cats.get(m.key);
    if (c) removeCat(c);
  } else if (m.action === 'rename' && m.key && m.name) {
    const c = S.cats.get(m.key);
    if (c) c.setName(m.name);
  } else if (m.action === 'shush' && m.key) {
    const c = S.cats.get(m.key);
    if (c) c.shush();
  } else if (m.action === 'shush_all') {
    for (const c of S.cats.values()) c.shush();
  }
}

export function handlePoke(x, z, fromKey) {
  const f = freePoint(x, z);
  // Tapping the Boss Vacuum on /play damages it!
  if (S.bossVac && Math.hypot(S.bossVac.mesh.position.x - f.x, S.bossVac.mesh.position.z - f.z) < 2.6) {
    bapBossVac(fromKey ? S.cats.get(fromKey) : null);
    return;
  }
  let best = null, bd = 1e9;
  for (const c of S.cats.values()) {
    const d = Math.hypot(c.g.position.x - f.x, c.g.position.z - f.z);
    if (d < bd) { bd = d; best = c; }
  }
  if (!best) return;
  if (bd < 2.5) {
    stat(best, 'boops');
    if (best.state !== 'idle') best.giveUp();
    best.timer = Math.max(best.timer, 1);
    best.facing = -Math.PI / 2;
    best.jump();
    best.say(pick(['!', '?', 'mrrp', '💕', 'boop']));
  } else if (best.state !== 'walk') {
    best.walkTo(f.x, f.z, 3.5);
    best.onArrive = () => { best.facing = -Math.PI / 2; best.say('?'); };
  }
}
