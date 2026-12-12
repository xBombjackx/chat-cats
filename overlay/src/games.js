// Minigames: race, steeplechase (obstacle course), bossvac (co-op Mega-Roomba raid),
// musicalBeds, redLightGreenLight, tugOfWar, boxroulette — all scheduler-driven & PRNG-seeded.
import { THREE, scene, box, mat, basicMat, cylGeo, circleGeo } from './scene.js';
import { S, pick, rnd, clamp } from './state.js';
import { after, every, cancelScope } from './scheduler.js';
import { spawnProp, removeProp } from './props.js';
import { freePoint, obstaclePush } from './rooms.js';
import { stat, hooks, faceAt, zoomies } from './cat.js';
import { SFX } from './sound.js';

export function banner(text, ms) {
  const el = typeof document !== 'undefined' ? document.getElementById('banner') : null;
  if (el) {
    el.textContent = text || '';
    el.classList.toggle('show', !!text);
  }
  cancelScope('banner');
  if (text && ms) after(ms / 1000, () => banner(''), 'banner');
  if (!S.MIRROR) S.net.send({ type: 'banner', text: text || '', ms: ms || 0 });
}

export function joinCard(title, secs, players, stillOpen) {
  if (typeof document === 'undefined') return;
  document.getElementById('joincard')?.remove();
  const el = document.createElement('div');
  el.id = 'joincard';
  el.innerHTML = '<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15.5" class="trk"/><circle cx="18" cy="18" r="15.5" class="arc"/></svg><div class="n"></div><div class="txt"><b></b><span>type <kbd>!join</kbd></span><i></i></div>';
  el.querySelector('b').textContent = title;
  document.body.appendChild(el);
  const end = performance.now() + secs * 1000;
  const arc = el.querySelector('.arc');
  const tickCard = () => {
    const left = (end - performance.now()) / 1000;
    if (left <= 0 || !stillOpen()) {
      el.classList.add('out');
      setTimeout(() => el.remove(), 400);
      return;
    }
    arc.style.strokeDashoffset = String(97.4 * (1 - left / secs));
    el.querySelector('.n').textContent = String(Math.ceil(left));
    el.classList.toggle('hurry', left < 5);
    const ps = players();
    el.querySelector('i').textContent = ps.length ? `${ps.length} in: ` + ps.slice(-5).map(c => c.name).join(', ') + (ps.length > 5 ? '…' : '') : 'nobody yet';
    setTimeout(tickCard, 200);
  };
  tickCard();
}

export const game = {
  name: null,
  phase: 'idle',
  players: [],
  onStart: null,
  onEnd: null,
  open(name, secs, onStart) {
    if (this.phase !== 'idle' || race.phase !== 'idle' || S.MIRROR) return false;
    this.name = name; this.phase = 'join'; this.players = []; this.onStart = onStart;
    banner(name.includes('!join') ? name : `${name} — type !join`);
    S.callbacks.toast(name + ': join window');
    joinCard(name.split(' — ')[0], secs, () => this.players, () => this.phase === 'join');
    for (const c of S.cats.values()) if (Math.random() < 0.4) c.say(pick(['!join', 'me!', '🙋']));
    after(secs, () => {
      if (this.phase !== 'join') return;
      if (this.players.length < 3) {
        const extra = [...S.cats.values()].filter(c => !c.dead && !this.players.includes(c)).sort(() => S.rng() - 0.5).slice(0, 4 - this.players.length);
        for (const c of extra) this.players.push(c);
      }
      if (this.players.length < 2) { banner('not enough players 😿', 2500); this.phase = 'idle'; return; }
      this.phase = 'running';
      this.onStart(this.players);
    }, 'game');
    return true;
  },
  join(cat) {
    if (this.phase !== 'join') return 'nothing to join right now';
    if (this.players.includes(cat)) return 'already in';
    if (this.players.length >= 8) return 'full';
    this.players.push(cat); cat.say('🙋');
    return 'joined ' + this.name;
  },
  end() {
    cancelScope('game');
    const f = this.onEnd; this.onEnd = null;
    this.phase = 'idle'; this.name = null;
    for (const p of [...S.props]) if (p.type === 'catbed') removeProp(p);
    banner('');
    if (f) f();
  },
};

export const tug = { on: false, side: new Map(), force: { red: 0, blue: 0 }, rope: null, offset: 0 };

export function tugOfWar(players) {
  tug.on = true; tug.side = new Map(); tug.force = { red: 0, blue: 0 }; tug.offset = 0;
  const cz = (S.ZMIN + S.ZMAX) / 2;
  const rope = tug.rope = new THREE.Group();
  box(rope, 9, 0.12, 0.12, 0xe0563b, 0, 0.35, 0);
  box(rope, 0.4, 0.4, 0.4, 0xffd23f, 0, 0.35, 0);
  rope.position.set(0, 0, cz);
  scene.add(rope);
  players.forEach((c, i) => {
    const side = i % 2 ? 'blue' : 'red', k = Math.floor(i / 2);
    tug.side.set(c.key, side); c.giveUp(); c.noCollide = true; c.tugSide = side;
    c.tugHome = freePoint(side === 'red' ? -5 - k * 1.3 : 5 + k * 1.3, cz + (k % 2 ? 0.9 : -0.9));
    c.walkTo(c.tugHome.x, c.tugHome.z, 4);
    c.onArrive = () => { c.facing = side === 'red' ? 0 : Math.PI; c.timer = 99; };
    c.say(side === 'red' ? '🔴' : '🔵');
  });
  banner('🪢 RED vs BLUE — !pull', 3000);
  game.onEnd = () => {
    if (tug.rope) { scene.remove(tug.rope); tug.rope = null; }
    tug.on = false;
    for (const c of players) {
      if (c.dead) continue;
      c.body.rotation.z = 0; c.noCollide = false; c.tugSide = null;
      if (c.state === 'idle') c.timer = rnd(1, 3);
    }
  };
  let elapsed = 0, lastBanner = '';
  every(0.25, () => {
    if (game.phase !== 'running') return;
    elapsed += 0.25;
    const d = tug.force.red - tug.force.blue;
    tug.offset = clamp(d * 0.35, -4.5, 4.5);
    rope.position.x = tug.offset;
    for (const c of players) {
      if (c.dead || !c.tugHome || c.state === 'walk') continue;
      const o = obstaclePush(clamp(c.tugHome.x + tug.offset, -S.XMAX, S.XMAX), c.tugHome.z, 0.45);
      c.g.position.x = clamp(o.x, -S.XMAX, S.XMAX);
      c.g.position.z = clamp(o.z, S.ZMIN, S.ZMAX);
      c.facing = c.tugSide === 'red' ? 0 : Math.PI;
      c.body.rotation.z = (c.tugSide === 'red' ? -1 : 1) * 0.25 * Math.min(1, Math.abs(d) / 6);
    }
    const txt = `🪢 🔴 ${tug.force.red}  ${tug.offset < -0.5 ? '◀' : tug.offset > 0.5 ? '▶' : '•'}  ${tug.force.blue} 🔵`;
    if (txt !== lastBanner) { lastBanner = txt; banner(txt, 0); }
    if (Math.abs(tug.offset) >= 4.5 || elapsed > 25) {
      cancelScope('game');
      const win = d === 0 ? null : d > 0 ? 'red' : 'blue';
      banner(win ? `🪢 ${win === 'red' ? '🔴 RED' : '🔵 BLUE'} WINS!` : '🪢 draw!', 5000);
      for (const c of players) {
        if (c.dead) continue;
        c.body.rotation.z = 0;
        if (win && c.tugSide !== win) { c.play('knocked', 0.8); c.say(pick(['oof', '😾', 'aw'])); }
        else if (win) { c.jump(); c.say(pick(['🎉', 'YES', '💪'])); stat(c, 'wins'); }
      }
      after(3.0, () => game.end(), 'game');
    }
  }, 'game');
}

export function musicalBeds(players) {
  let alive = players.filter(c => !c.dead);
  const cx = 0, cz = (S.ZMIN + S.ZMAX) / 2;
  const round = () => {
    alive = alive.filter(c => !c.dead);
    if (alive.length <= 1) {
      const w = alive[0];
      if (w) { banner('🛏️ ' + w.name + ' wins!', 5000); w.jump(); w.say('🏆'); stat(w, 'wins'); }
      game.end(); return;
    }
    for (const p of [...S.props]) if (p.type === 'catbed') removeProp(p);
    const n = alive.length - 1;
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2;
      const f = freePoint(cx + Math.cos(a) * 3.2, cz + Math.sin(a) * 2.2);
      const p = spawnProp('catbed', f.x, f.z); p.temp = true;
    }
    banner('🎵 🎵 🎵', 0);
    for (const c of alive) {
      c.giveUp(); c.noCollide = true;
      c.walkTo(cx + rnd(-5, 5), cz + rnd(-3, 3), 3);
      c.onArrive = () => { if (game.phase === 'running' && !c.onProp && c.wander) c.walkTo(cx + rnd(-5, 5), cz + rnd(-3, 3), 3); };
      c.wander = true;
    }
    after(rnd(4, 8), () => {
      if (game.phase !== 'running') return;
      banner('🛑 STOP!', 2000);
      const beds = S.props.filter(p => p.type === 'catbed');
      for (const c of alive) {
        c.wander = false; c.giveUp();
        const free = beds.filter(b => b.users < 1).sort((a, b) => Math.hypot(a.x - c.g.position.x, a.z - c.g.position.z) - Math.hypot(b.x - c.g.position.x, b.z - c.g.position.z))[0];
        if (free) c.goTo(free);
      }
      after(4.5, () => {
        if (game.phase !== 'running') return;
        const out = alive.filter(c => !c.onProp || c.onProp.type !== 'catbed');
        const loser = out.length ? pick(out) : null;
        if (loser) {
          loser.say(pick(['aw', '😾', 'no bed!']));
          alive = alive.filter(c => c !== loser);
          loser.noCollide = false; loser.giveUp();
          loser.walkTo(loser.g.position.x + rnd(-4, 4), S.ZMAX - 0.5, 3);
        }
        for (const c of alive) { if (c.onProp) c.dismountNow(); c.noCollide = true; }
        after(1.5, round, 'game');
      }, 'game');
    }, 'game');
  };
  round();
}

export function redLightGreenLight(players) {
  let alive = players.filter(c => !c.dead);
  const startX = -S.XMAX + 1.5, finishX = S.XMAX - 1.5;
  alive.forEach((c, i) => {
    c.giveUp(); c.noCollide = true; c.racing = true; c.react = 0.15 + S.rng() * 1.15;
    c.walkTo(startX, S.ZMIN + 0.8 + (S.ZMAX - S.ZMIN - 1.6) * (alive.length < 2 ? 0.5 : i / (alive.length - 1)), 4);
    c.onArrive = () => { c.facing = 0; c.timer = 99; };
  });
  if (!S.laser) {
    S.laser = new THREE.Mesh(circleGeo(0.18, 12), basicMat(0xff2b2b, false));
    S.laser.renderOrder = 2; S.laser.rotation.x = -Math.PI / 2;
    S.laser.position.set(finishX, 0.04, (S.ZMIN + S.ZMAX) / 2);
    S.laser.userData.t0 = performance.now(); S.laser.userData.fixed = true;
    scene.add(S.laser);
  }
  const finish = () => {
    for (const c of players) { c.racing = false; c.noCollide = false; }
    if (S.laser && S.laser.userData.fixed) { scene.remove(S.laser); S.laser = null; }
    game.end();
  };
  game.onEnd = () => {
    for (const c of players) { c.racing = false; c.noCollide = false; }
    if (S.laser && S.laser.userData.fixed) { scene.remove(S.laser); S.laser = null; }
  };
  let red = false;
  const tick = () => {
    if (game.phase !== 'running') return;
    alive = alive.filter(c => !c.dead);
    const winner = alive.find(c => c.g.position.x >= finishX - 0.3);
    if (winner || alive.length === 0) {
      if (winner) { banner('🏁 ' + winner.name + ' wins!', 5000); winner.jump(); winner.say('🏆'); stat(winner, 'wins'); }
      else banner('everyone got caught 😹', 3000);
      after(1.5, finish, 'game'); return;
    }
    red = !red;
    if (!red) {
      banner('🟢 GREEN LIGHT', 0);
      for (const c of alive) {
        after(c.react * 0.6, () => {
          if (!red && game.phase === 'running' && !c.dead) {
            c.racing = true; c.walkTo(finishX + 0.5, c.g.position.z, 2.4 + S.rng());
            c.onArrive = () => { c.facing = 0; };
          }
        }, 'game');
      }
      after(2 + S.rng() * 2.5, tick, 'game');
    } else {
      banner('🔴 RED LIGHT', 0);
      for (const c of alive) after(c.react, () => { if (!c.dead) { c.giveUp(); c.timer = 99; c.racing = true; } }, 'game');
      after(0.9, () => {
        if (game.phase !== 'running') return;
        const caught = alive.filter(c => c.state === 'walk');
        for (const c of caught) { c.giveUp(); c.racing = false; c.noCollide = false; c.say(pick(['😱 caught', 'busted', 'oops'])); c.play('knocked', 0.7); }
        alive = alive.filter(c => !caught.includes(c));
      }, 'game');
      after(1.8 + S.rng() * 1.4, tick, 'game');
    }
  };
  after(3.5, tick, 'game');
}

// ---------- Race + Obstacle Course Steeplechase ----------
function spawnButterfly() {
  const g = new THREE.Group();
  box(g, 0.02, 0.3, 0.4, 0xffd166, 0, 0, -0.2);
  box(g, 0.02, 0.3, 0.4, 0xffd166, 0, 0, 0.2);
  box(g, 0.08, 0.08, 0.3, 0x333333, 0, 0, 0);
  scene.add(g);
  return g;
}

export const race = {
  phase: 'idle',
  steeple: false,
  racers: [],
  finished: [],
  obstacles: [],
  trapBox: null,
  t: 0,
  opts: {},
  winner: null,
  champion: null,
  butterfly: null,
  finishX: 9.8,
  lane(i, n) { return S.ZMIN + 0.8 + (S.ZMAX - S.ZMIN - 1.6) * (n < 2 ? 0.5 : i / (n - 1)); },
  join(cat) {
    if (this.phase !== 'join') return null;
    if (this.racers.includes(cat)) return 'already in';
    if (this.racers.length >= 8) return 'race is full';
    this.racers.push(cat);
    cat.say(this.steeple ? '🚧' : '🏁');
    this.lineup();
    return this.steeple ? 'joined steeplechase' : 'joined the race';
  },
  lineup() {
    const n = this.racers.length;
    this.racers.forEach((c, i) => {
      cancelScope(c);
      c.racing = true; c.noCollide = true;
      c.walkTo(-S.XMAX + 1.5, this.lane(i, n), 3.5);
      c.onArrive = () => { c.facing = 0; c.timer = 99; };
    });
  },
  start(opts = {}) {
    if (this.phase !== 'idle' || game.phase !== 'idle' || S.MIRROR) return;
    this.opts = opts; this.steeple = !!opts.steeple; this.phase = 'join';
    this.racers = []; this.finished = []; this.winner = null; this.obstacles = []; this.trapBox = null;
    const title = this.steeple ? '🚧 STEEPLECHASE' : '🏁 CAT RACE';
    banner(`${title} — type !join`);
    S.callbacks.toast((this.steeple ? 'steeplechase' : 'race') + ': join window open');
    joinCard(title, opts.joinSecs || 20, () => this.racers, () => this.phase === 'join');
    for (const c of S.cats.values()) if (Math.random() < 0.5) c.say(pick(['!join', '🏁', 'race?']));
    after(opts.joinSecs || 20, () => {
      if (this.phase !== 'join') return;
      if (this.racers.length < 2) {
        const extra = [...S.cats.values()].filter(c => !c.dead && !this.racers.includes(c)).sort(() => S.rng() - 0.5).slice(0, 4 - this.racers.length);
        for (const c of extra) { this.racers.push(c); c.say('🏁'); }
        this.lineup();
      }
      if (this.racers.length < 2) { banner('not enough cats 😿', 2500); this.phase = 'idle'; return; }
      this.phase = 'lineup';
      if (this.steeple) {
        const midZ = (S.ZMIN + S.ZMAX) / 2;
        const h1 = spawnProp('hurdle', -2.5, midZ);
        const tun = spawnProp('tunnel', 1.8, midZ);
        const h2 = spawnProp('hurdle', 5.2, midZ);
        const tb = spawnProp('box', 0.2, clamp(midZ + 1.6, S.ZMIN + 1, S.ZMAX - 1)); tb.temp = true;
        this.obstacles = [h1, tun, h2, tb];
        this.trapBox = tb;
      }
      S.net.send({ type: 'race', phase: 'roster', racers: this.racers.map(c => ({ key: c.key, name: c.name })) });
      banner(opts.predictions ? 'place your bets! 🏁' : 'get ready…');
      after(opts.predictions ? 32 : 4, () => this.countdown(), 'race');
    }, 'race');
  },
  countdown() {
    let n = 3;
    const tick = () => {
      if (this.phase !== 'lineup') return;
      if (n > 0) {
        banner(String(n));
        for (const c of this.racers) if (!c.dead) c.say(String(n));
        n--;
        after(0.9, tick, 'race');
      } else { banner('GO!', 1500); this.go(); }
    };
    tick();
  },
  go() {
    this.phase = 'running'; this.t = 0; this.finishX = S.XMAX - 1.2;
    this.racers.forEach((c, i) => {
      c.raceBase = (2.6 + S.rng()) * (c.look.size === 'fat' ? 0.85 : c.look.size === 'kitten' ? 1.05 : 1) * (0.9 + 0.1 * c.T.speed);
      c.raceZ = this.lane(i, this.racers.length);
      c.nextDistract = 1.5 + S.rng() * 2.5;
      c.clearedHurdles = new Set();
      this.run(c);
    });
    this.butterfly = spawnButterfly();
  },
  run(c) {
    if (c.dead) return;
    c.racing = true;
    c.walkTo(this.finishX + 0.6, c.raceZ, c.raceBase);
    c.onArrive = () => this.finish(c);
  },
  update(dt, now) {
    if (this.phase !== 'running') return;
    this.t += dt;
    for (const c of this.racers) {
      if (c.dead || this.finished.includes(c)) continue;
      if (c.state === 'walk') {
        c.speed = Math.max(0.8, c.raceBase * (0.75 + 0.5 * Math.sin(now * 3.1 + c.ph * 7) + 0.35 * Math.sin(now * 7.3 + c.ph * 3)));
        if (this.steeple) {
          for (const hx of [-2.5, 5.2]) {
            if (!c.clearedHurdles.has(hx) && Math.abs(c.g.position.x - hx) < 0.7) {
              c.clearedHurdles.add(hx);
              c.jump();
            }
          }
          if (this.trapBox && !c.trappedOnce && Math.abs(c.g.position.x - this.trapBox.x) < 1.2 && S.rng() < dt * 0.45) {
            c.trappedOnce = true;
            c.say('ooh box! 📦');
            c.play('peek', 1.4);
            after(1.5, () => { if (this.phase === 'running' && !this.finished.includes(c)) this.run(c); }, 'race');
            continue;
          }
        }
        if (c.g.position.x >= this.finishX) { this.finish(c); continue; }
      }
      c.nextDistract -= dt;
      if (c.nextDistract <= 0 && c.state === 'walk') {
        c.nextDistract = 2.5 + S.rng() * 3.5;
        const r = S.rng();
        if (r < 0.5) {
          const a = pick(['twitch', 'lickfoot', 'shake', 'stretch']), d = a === 'stretch' ? 1.2 : 0.8;
          c.play(a, d); c.say(pick(['?', '…', 'hm', 'itchy']));
          after(d + 0.1, () => { if (this.phase === 'running' && !this.finished.includes(c)) this.run(c); }, 'race');
        } else if (this.butterfly) {
          c.say('🦋');
          c.walkTo(c.g.position.x + 1.5, clamp(this.butterfly.position.z, S.ZMIN + 0.5, S.ZMAX - 0.5), 2.5);
          c.onArrive = () => this.run(c);
        }
      }
    }
    if (this.butterfly) {
      const b = this.butterfly;
      b.position.x = -S.XMAX + ((this.t * 3) % (2 * S.XMAX));
      b.position.z = (S.ZMIN + S.ZMAX) / 2 + Math.sin(this.t * 1.3) * (S.ZMAX - S.ZMIN) * 0.4;
      b.position.y = 1.4 + Math.sin(this.t * 9) * 0.3;
      b.children[0].rotation.x = Math.sin(this.t * 40) * 0.9;
      b.children[1].rotation.x = -b.children[0].rotation.x;
    }
    if (this.t > 45) this.end();
  },
  finish(c) {
    if (this.finished.includes(c)) return;
    this.finished.push(c);
    c.racing = false; c.target = null; c.onArrive = null; c.setState('idle'); c.timer = 3; c.facing = -Math.PI / 2;
    if (this.finished.length === 1) {
      this.winner = c;
      stat(c, 'wins');
      banner('🏆 ' + c.name + ' wins!', 6000);
      if (this.champion && this.champion !== c && !this.champion.dead) { this.champion.raceCrown = false; this.champion.build(); }
      this.champion = c; c.raceCrown = true; c.build(); hooks.onRosterDirty();
      c.jump();
      after(0.5, () => { if (!c.dead) c.jump(); }, c);
      c.say('🏆');
      S.net.send({ type: 'race', phase: 'winner', key: c.key, name: c.name });
      S.callbacks.toast('race: ' + c.name + ' wins');
      after(6.0, () => this.end(), 'race');
    } else c.say(pick(['aw', 'so close', '😾', 'next time']));
  },
  end() {
    cancelScope('race');
    if (this.phase === 'idle') return;
    const hadWinner = !!this.winner;
    this.phase = 'idle'; this.steeple = false;
    for (const c of this.racers) {
      c.racing = false; c.noCollide = false; c.trappedOnce = false;
      if (!c.dead && c.state === 'walk') { c.target = null; c.onArrive = null; c.setState('idle'); c.timer = rnd(1, 3); }
    }
    for (const p of this.obstacles) if (S.props.includes(p)) removeProp(p);
    this.obstacles = []; this.trapBox = null;
    if (this.butterfly) { scene.remove(this.butterfly); this.butterfly = null; }
    if (!hadWinner) S.net.send({ type: 'race', phase: 'cancel' });
    banner('');
  },
};

// ---------- Co-op Boss Vacuum Raid (bossvac) ----------
export function startBossVac() {
  if (S.bossVac || S.MIRROR) return;
  const g = new THREE.Group();
  const body = new THREE.Mesh(cylGeo(1.75, 1.85, 0.55, 20), mat(0x2e313d));
  body.position.y = 0.28; g.add(body);
  box(g, 0.55, 0.16, 0.55, 0xff2b2b, 0, 0.6, 0);
  box(g, 0.26, 0.2, 0.12, 0xff4d4d, 1.45, 0.42, -0.45);
  box(g, 0.26, 0.2, 0.12, 0xff4d4d, 1.45, 0.42, 0.45);
  const cz = (S.ZMIN + S.ZMAX) / 2;
  g.position.set(0, 0, cz);
  scene.add(g);
  const maxHp = Math.max(8, Math.min(30, S.cats.size * 2 + 6));
  S.bossVac = { mesh: g, hp: maxHp, maxHp, t: 0, endAt: 30 };
  banner(`🤖 MEGA-VACUUM (${maxHp}/${maxHp}) — spam !bap`, 0);
  S.callbacks.toast('boss vacuum raid!');
  for (const c of S.cats.values()) if (!c.dead && Math.random() < 0.6) c.say(pick(['!bap', '⚔️', 'HISS!']));
}

export function bapBossVac(cat) {
  if (!S.bossVac) return 'no boss vacuum active';
  const bv = S.bossVac;
  if (cat && !cat.dead) {
    faceAt(cat, { g: bv.mesh });
    cat.play('tackle', 0.45, true);
    cat.say(pick(['BAP!', 'BONK!', 'WHAP!', '🐾']), 'pow');
  } else {
    SFX('bonk');
  }
  bv.hp = Math.max(0, bv.hp - 1);
  bv.mesh.scale.set(1.08, 0.9, 1.08);
  after(0.12, () => { if (S.bossVac === bv) bv.mesh.scale.set(1, 1, 1); }, 'bossvac');
  if (bv.hp <= 0) {
    endBossVac(true);
    return 'MEGA-VACUUM DEFEATED!';
  }
  banner(`🤖 MEGA-VACUUM (${bv.hp}/${bv.maxHp}) — spam !bap`, 0);
  return `bapped! (${bv.hp}/${bv.maxHp})`;
}

export function endBossVac(victory) {
  if (!S.bossVac) return;
  cancelScope('bossvac');
  scene.remove(S.bossVac.mesh);
  S.bossVac = null;
  if (victory) {
    SFX('win');
    banner('🎉 MEGA-VACUUM DEFEATED! 🎉', 5000);
    hooks.onConfettiBurst();
    for (const c of S.cats.values()) {
      if (c.dead) continue;
      c.jump(); c.say(pick(['🎉', 'WE DID IT', '🏆', '🐾']));
    }
  } else {
    banner('🤖 MEGA-VACUUM ESCAPED…', 3500);
  }
}

// Wire hooks into cat.js
hooks.onRaceJoin = cat => race.join(cat);
hooks.onGameJoin = cat => game.join(cat);
hooks.onBap = cat => bapBossVac(cat);
hooks.onPull = cat => {
  if (tug.on && tug.side.has(cat.key)) {
    tug.force[tug.side.get(cat.key)] += 1;
    cat.pullT = performance.now();
    return 'pull!';
  }
  return 'no tug of war on';
};
hooks.onPick = (cat, n) => {
  if (!S.roulette.on) return 'no roulette running';
  if (!(n >= 1 && n <= 5)) return 'pick 1-5';
  S.roulette.picks[cat.key] = n;
  cat.say('📦 ' + n);
  return 'picked ' + n;
};
