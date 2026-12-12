// Cat entity, animations, steering, hunger droop cue, Level 5 auto-nightcap, Level 10 mini-companion,
// GPU-composited translate3d labels + smart fade, affinities, and chat command handler.
import { THREE, scene, camera, _lv, shadowMat, circleGeo, darken } from './scene.js';
import { S, PLAY, pick, rnd, clamp, normA } from './state.js';
import { after, cancelScope } from './scheduler.js';
import { SFX } from './sound.js';
import {
  SPECIES, SPAWN_CMDS, COLORS, EYES, HATS, ACCS, COMPANIONS, PATTERNS, SIZES,
  COSMETIC_LEVELS, parseColor, buildHat, buildAccessory, buildMiniCompanion,
} from './species.js';
import { PROP_ANIMS, PERCHY, propVisual, removeProp } from './props.js';
import { freePoint, obstaclePush } from './rooms.js';
import { particles } from './scene.js';

export const TRAITS = {
  chill: {},
  lazy: { walk: 0.5, scrap: 0.5, zoom: 0, follow: 0.7, ambush: 0.5, sleep: 1.7, speed: 0.85, sit: 1.6 },
  zoomy: { walk: 1.5, zoom: 2, sleep: 0.6, speed: 1.3, sit: 0.6, ball: 1.6 },
  clingy: { scrap: 0.4, follow: 2, hiss: 0.4, ambush: 0.5, greet: 2, sit: 1.2 },
  grumpy: { walk: 0.8, scrap: 2, follow: 0.4, hiss: 2.5, ambush: 1.8, greet: 0.5, hungry: 0.6 },
};
const TRAIT_DEF = { walk: 1, scrap: 1, zoom: 1, follow: 1, ambush: 1, sleep: 1, speed: 1, sit: 1, ball: 1, hiss: 1, greet: 1, hungry: 0.7 };

export const LOU = {
  key: 'special:lou',
  name: 'Lou',
  look: { species: 'cat', body: 'dilute', pattern: 'tortie', spots: 'orange', eyes: 'amber', size: 'adult', hat: 'none' },
};

// Runtime hooks wired by events.js / games.js / ui.js to avoid circular import init issues
export const hooks = {
  onRaceJoin: () => 'no race open',
  onGameJoin: () => 'nothing to join right now',
  onPull: () => 'no tug of war on',
  onPick: () => 'no roulette running',
  onBap: () => 'no boss vacuum active',
  onPhoto: () => 'not here',
  onConfettiBurst: () => {},
  onBirthdayCandles: () => {},
  onRosterDirty: () => {},
};

export function voice(c, k) {
  SFX(k, c);
  const SP = SPECIES[c.look.species] || SPECIES.cat;
  return pick(SP.say[k] || SPECIES.cat.say[k]);
}

export function stat(cat, name) {
  if (name === 'wins') SFX('win');
  if (!S.MIRROR && cat && !cat.dead) S.net.send({ type: 'stat', key: cat.key, name });
}

export function affinity(a, b) {
  const k = [a.key, b.key].sort().join('|');
  let h = 2166136261;
  for (let i = 0; i < k.length; i++) { h ^= k.charCodeAt(i); h = Math.imul(h, 16777619); }
  return clamp(((h >>> 0) % 2001) / 1000 - 1 + (S.REL[k] || 0), -1, 1);
}

export function nudgeRel(a, b, d) {
  const k = [a.key, b.key].sort().join('|');
  S.REL[k] = clamp((S.REL[k] || 0) + d, -0.9, 0.9);
  S.net.send({ type: 'rel', a: a.key, b: b.key, d: S.REL[k] });
}

export const isFriend = (a, b) => affinity(a, b) > 0.55;
export const isRival = (a, b) => affinity(a, b) < -0.55;

export function near(me, r, filter) {
  let best = null, bd = r;
  for (const c of S.cats.values()) {
    if (c === me || c.dead || (filter && !filter(c))) continue;
    const d = Math.hypot(c.g.position.x - me.g.position.x, c.g.position.z - me.g.position.z);
    if (d < bd) { bd = d; best = c; }
  }
  return best;
}

export const faceAt = (me, o) => {
  me.facing = Math.atan2(-(o.g.position.z - me.g.position.z), o.g.position.x - me.g.position.x);
};

export function findCat(name) {
  name = String(name || '').toLowerCase();
  if (!name) return null;
  for (const c of S.cats.values()) if (c.name.toLowerCase() === name || c.key.split(':')[1] === name) return c;
  const pre = [...S.cats.values()].filter(c => c.name.toLowerCase().startsWith(name) || c.key.split(':')[1].startsWith(name));
  return pre.length === 1 ? pre[0] : null;
}

export function crownCotd(c) {
  if (!c || c.key !== S.cotdKey) return;
  c.syncTag();
  if (!S.MIRROR) c.say('cat of the day ✨');
}

export function nearestTreat(c, r) {
  let best = null, bd = r;
  for (const tr of S.treats) {
    if (!tr.userData.landed || tr.userData.gone) continue;
    const d = Math.hypot(tr.position.x - c.g.position.x, tr.position.z - c.g.position.z);
    if (d < bd) { bd = d; best = tr; }
  }
  return best;
}

export function eatTreat(c, tr) {
  if (tr.userData.gone) return false;
  tr.userData.gone = true;
  scene.remove(tr);
  c.giveUp();
  c.facing = Math.atan2(-(tr.position.z - c.g.position.z), tr.position.x - c.g.position.x) || c.facing;
  c.hunger = Math.max(0, c.hunger - 0.3);
  c.play('eat', 1.5);
  c.say(pick(['nom', '😋', 'gotcha', 'mine']));
  return true;
}

export function claimTreat(c, tr) {
  if (c.dead || tr.userData.gone) return;
  c.giveUp();
  c.walkTo(tr.position.x + rnd(-0.3, 0.3), tr.position.z + rnd(-0.3, 0.3), 4.5);
  c.onArrive = () => {
    if (!tr.userData.gone) { eatTreat(c, tr); return; }
    const next = nearestTreat(c, 12);
    if (next) { c.say(pick(['that one!', '👀', 'mine then'])); claimTreat(c, next); }
    else c.say(pick(['aw', '😾', 'too slow']));
  };
}

export function zoomies(cat, secs) {
  SFX('whoosh');
  const end = performance.now() + secs * 1000;
  const go = () => {
    if (cat.dead || performance.now() > end) { cat.spin(); return; }
    cat.walkTo(rnd(-S.XMAX, S.XMAX), rnd(S.ZMIN, S.ZMAX), 7);
    cat.onArrive = () => { if (Math.random() < 0.4) cat.jump(); go(); };
  };
  go();
}

export function greet(a, b) {
  a.noCollide = b.noCollide = true; a.pal = b;
  faceAt(a, b); faceAt(b, a);
  a.play('nuzzle', 1.2, false); b.play('nuzzle', 1.2, false);
  a.say(pick(['💕', ':3', 'hi ' + b.name]));
  after(0.35, () => { if (!b.dead) b.say(voice(b, 'purr')); }, b);
  after(1.6, () => { a.noCollide = b.noCollide = false; a.pal = null; }, a);
}

export function squabble(a, b, p) {
  a.facing = Math.atan2(-(b.g.position.z - a.g.position.z), b.g.position.x - a.g.position.x);
  b.facing = a.facing + Math.PI;
  a.play('arch', 1.0, true); b.play('arch', 1.0, true);
  a.say(Math.random() < 0.5 ? voice(a, 'hiss') : 'MINE');
  after(0.25, () => { if (!b.dead) b.say(Math.random() < 0.5 ? voice(b, 'hiss') : 'no!'); }, b);
  after(1.15, () => {
    if (a.dead || b.dead || !p.mesh.parent) return;
    const winner = Math.random() < (isRival(a, b) ? 0.6 : 0.5) ? a : b;
    const loser = winner === a ? b : a;
    loser.say(pick(['😾', 'fine.', 'hmph']));
    loser.walkTo(loser.g.position.x + rnd(-4, 4), loser.g.position.z + rnd(-3, 3), 3);
    winner.reserve(p); winner.useProp(p);
  }, a);
}

export function wrestle(a, b, full) {
  S.busy = true;
  for (const c of [a, b]) { cancelScope(c); c.releaseProp(); if (c.anim) c.resetAnim(); c.noCollide = true; }
  const mx = full ? rnd(-4, 4) : (a.g.position.x + b.g.position.x) / 2;
  const mz = clamp(full ? rnd(S.ZMIN + 0.3, S.ZMAX - 0.3) : (a.g.position.z + b.g.position.z) / 2, S.ZMIN + 0.3, S.ZMAX - 0.3);
  a.say(full ? '👊' : pick(['grr', '😾', 'MINE']));
  after(0.3, () => { if (!b.dead) b.say('😾'); }, b);
  a.walkTo(mx - 1, mz, 4); b.walkTo(mx + 1, mz, 4);
  a.onArrive = b.onArrive = function () { this.timer = 12; };
  const bail = () => { if (a.dead || b.dead) { S.busy = false; a.noCollide = b.noCollide = false; return true; } return false; };
  const rounds = full ? 8 : 4;
  after(full ? 2.2 : 1.5, () => {
    if (bail()) return;
    a.facing = 0; b.facing = Math.PI;
    for (let n = 0; n < rounds; n++) {
      after(n * 0.7, () => {
        if (bail()) return;
        const c = n % 2 ? a : b, o = n % 2 ? b : a;
        if (n < rounds - 1) {
          c.play('tackle', 0.5, true);
          after(0.16, () => { if (!o.dead) o.play('knocked', 0.75, true); }, o);
          c.say(pick(['POW', 'BONK', 'BAP', 'WHAP']), 'pow');
        } else {
          a.spin(); b.spin(); a.say('💥', 'pow');
        }
      }, 'events');
    }
    after(rounds * 0.7 + 0.3, () => {
      if (bail()) return;
      const w = S.rng() < 0.5 ? a : b, l = w === a ? b : a;
      l.play('knocked', 0.8, true);
      after(0.8, () => { if (!l.dead) { l.setState('loaf'); l.timer = full ? 6 : 3; } }, l);
      l.say('😵'); w.jump();
      if (full) { after(0.5, () => { if (!w.dead) w.jump(); }, w); w.say('🏆 ' + w.name + ' wins!'); }
      else { w.say(pick(['hmph', '😤', 'mine.'])); w.timer = 1.5; }
      S.busy = false;
      after(1.5, () => { a.noCollide = b.noCollide = false; }, 'events');
    }, 'events');
  }, 'events');
}

export function ambush(a, v) {
  a.hiding = false; faceAt(a, v);
  a.play('swipe', 0.8, true); a.say(pick(['SWIPE', 'gotcha!', '>:3', 'BOO']), 'pow');
  v.giveUp(); faceAt(v, a); v.play('knocked', 0.7);
  after(0.12, () => { if (!v.dead) v.say(pick(['!!', 'HEY', '😾', '😱'])); }, v);
  after(0.9, () => {
    if (a.dead || v.dead) return;
    if (isFriend(a, v)) { a.say(pick(['😹', 'lol', 'hehe'])); v.say(pick(['😹', 'rude', 'hehe'])); v.timer = 1.5; }
    else if (!S.busy && (isRival(a, v) || Math.random() < 0.5)) { a.dismountNow(); wrestle(v, a, false); }
    else {
      v.say(pick(['hmph', 'nope', '😾']));
      const dx = v.g.position.x - a.g.position.x, dz = v.g.position.z - a.g.position.z, d = Math.hypot(dx, dz) || 1;
      v.walkTo(v.g.position.x + dx / d * 5, v.g.position.z + dz / d * 3, 4.5);
      a.timer = rnd(3, 6);
    }
  }, a);
}

export function sneak(cat, target) {
  const ok = c => !c.dead && c !== cat && !c.noCollide && !c.onProp && c.state !== 'walk' && !c.sneakTarget;
  const t = target || near(cat, 12, c => ok(c) && !isFriend(cat, c) && (isRival(cat, c) || Math.random() < 0.5));
  if (!t || t.dead) return false;
  const tp = t.g.position, dist = (x, z) => Math.hypot(x - tp.x, z - tp.z);
  const perch = S.props.find(p => (p.h > 0) && p.users < (p.cap || 1) && dist(p.x, p.z) < 8 && dist(p.x, p.z) > 2);
  const bx = S.props.find(p => p.type === 'box' && p.users < 1 && dist(p.x, p.z) < 9);
  cat.sneakTarget = t; cat.sneakWaits = 0; cat.releaseProp();
  if (cat.onProp) cat.dismountNow();
  const r = Math.random();
  if (perch && r < 0.35) { cat.goTo(perch); cat.say(pick(['…', '👀'])); return true; }
  if (bx && r < 0.6) { cat.goTo(bx); return true; }
  const spots = [{ x: tp.x - Math.cos(t.facing) * 2.6, z: tp.z + Math.sin(t.facing) * 2.6 }];
  for (const o of S.obstacles) {
    const cx = (o.x0 + o.x1) / 2, cz = (o.z0 + o.z1) / 2, rr = Math.max(o.x1 - o.x0, o.z1 - o.z0) / 2 + 1.0;
    const dx = cx - tp.x, dz = cz - tp.z, d = Math.hypot(dx, dz) || 1;
    if (d < 9) spots.push({ x: cx + dx / d * rr, z: cz + dz / d * rr });
  }
  for (const p of S.props) {
    if (['toy', 'bowl', 'water'].includes(p.type)) continue;
    const dx = p.x - tp.x, dz = p.z - tp.z, d = Math.hypot(dx, dz) || 1;
    if (d < 9 && d > 1.5) spots.push({ x: p.x + dx / d * (p.r + 1.0), z: p.z + dz / d * (p.r + 1.0) });
  }
  const sp = pick(spots.filter(q => dist(q.x, q.z) > 1.8));
  if (!sp) { cat.sneakTarget = null; return false; }
  const f = freePoint(sp.x, sp.z);
  cat.walkTo(f.x, f.z, 2.8);
  if (Math.random() < 0.5) cat.say(pick(['…', '>:3', 'hehe']));
  cat.onArrive = () => { const v = cat.sneakTarget; if (!v || v.dead) { cat.sneakTarget = null; return; } faceAt(cat, v); cat.play('crouch', rnd(3, 6)); cat.timer = 99; };
  return true;
}

export function sneakPounce(cat) {
  const t = cat.sneakTarget; cat.sneakTarget = null;
  if (!t || t.dead || cat.dead) return;
  const d = () => Math.hypot(t.g.position.x - cat.g.position.x, t.g.position.z - cat.g.position.z);
  if (d() > 7) { cat.say('…'); if (cat.onProp && !cat.inBox) cat.dismount(); return; }
  const strike = () => {
    if (cat.dead || t.dead) return;
    faceAt(cat, t);
    cat.say(pick(['GOTCHA', 'BOO', '>:3', 'sneak attack!']), 'pow');
    after(0.65, () => {
      if (cat.dead || t.dead) return;
      if (d() < 2.6) {
        t.giveUp(); faceAt(t, cat); t.play('knocked', 0.7); t.say(pick(['!!', '😱', 'HEY', '😾']));
        after(0.8, () => {
          if (cat.dead || t.dead) return;
          if (isFriend(cat, t)) t.say(pick(['😹', 'rude', 'lol']));
          else if (!S.busy && (isRival(cat, t) || Math.random() < 0.4)) wrestle(t, cat, false);
          else t.say(pick(['hmph', '😾']));
        }, t);
      } else cat.say('missed');
    }, cat);
  };
  if (cat.elev > 0) {
    cat.onProp = null; cat.noCollide = false; cat.releaseProp();
    const f = freePoint(t.g.position.x + rnd(-0.4, 0.4), t.g.position.z + rnd(-0.4, 0.4));
    faceAt(cat, t); cat.hopTo(f.x, f.z, 0); strike(); return;
  }
  if (cat.onProp) cat.dismountNow();
  if (d() > 3) { cat.walkTo(t.g.position.x, t.g.position.z, 7); cat.onArrive = () => { cat.play('pounce', 1.0); strike(); }; }
  else { cat.play('pounce', 1.0); strike(); }
}

export function stalk(cat, target) {
  target = target || near(cat, 9, c => c.state !== 'walk' && !c.noCollide);
  const ball = S.props.find(p => p.type === 'toy');
  const tx = target ? target.g.position.x : ball ? ball.x : cat.g.position.x + rnd(-4, 4);
  const tz = target ? target.g.position.z : ball ? ball.z : cat.g.position.z + rnd(-3, 3);
  cat.facing = Math.atan2(-(tz - cat.g.position.z), tx - cat.g.position.x);
  cat.releaseProp(); cat.play('stalk', 2.6);
  after(2.6, () => {
    if (cat.dead) return;
    cat.facing = Math.atan2(-(tz - cat.g.position.z), tx - cat.g.position.x);
    cat.play('pounce', 1.0);
    after(0.7, () => {
      if (cat.dead || !target || target.dead) return;
      if (Math.hypot(target.g.position.x - cat.g.position.x, target.g.position.z - cat.g.position.z) < 2.2) {
        faceAt(target, cat); target.play('knocked', 0.7); target.say(pick(['!!', '😾', 'hey!']));
        cat.say(pick(['gotcha', '>:3', 'boo']));
        if (isRival(cat, target) && !S.busy && Math.random() < 0.5) {
          after(0.9, () => { if (!cat.dead && !target.dead && !S.busy) wrestle(target, cat, false); }, cat);
        }
      } else cat.say('…');
    }, cat);
  }, cat);
}

// ---------- Cat Class ----------
export class Cat {
  constructor(key, name, look, opts = {}) {
    this.key = key;
    this.name = name;
    this.lvl = opts.lvl || 0;
    this.housePet = !!opts.housePet;
    this.captain = !!opts.captain;
    this.last = performance.now();
    this.lastActive = performance.now();
    this.look = Object.assign({ species: 'cat', body: 'orange', eyes: 'green', pattern: 'solid', hat: 'none', acc: 'none', size: 'adult', companion: 'none' }, look);
    this.g = new THREE.Group();
    const sp = freePoint(rnd(-S.XMAX, S.XMAX), rnd(S.ZMIN, S.ZMAX));
    this.g.position.set(sp.x, 0, sp.z);
    scene.add(this.g);
    this.facing = Math.random() < 0.5 ? 0 : Math.PI;

    let hh = 0;
    for (const ch of key) hh = (hh * 31 + ch.charCodeAt(0)) >>> 0;
    this.sleepStyle = ['loaf', 'side', 'back'][hh % 3];
    this.ph = (hh % 1000) / 159;
    this.trait = ['chill', 'lazy', 'zoomy', 'clingy', 'grumpy'][(hh >>> 3) % 5];
    this.T = { ...TRAIT_DEF, ...TRAITS[this.trait] };
    this.hunger = rnd(0.2, 0.6);
    this.elev = 0; this.onProp = null; this.inBox = false;
    this.companionMesh = null;
    this.compPos = new THREE.Vector3(sp.x - 1.1, 0, sp.z);
    this.lastSx = -9999; this.lastSy = -9999; this.lastZi = -1;
    this.build();

    this.state = 'idle'; this.t = 0; this.timer = rnd(1, 3); this.target = null; this.speed = 2.2;
    this.jumpT = -1; this.spinT = -1; this.waveT = -1; this.anim = null;
    this.noCollide = false; this.prop = null; this.bubbleEl = null; this.dead = false;
    this.tag = typeof document !== 'undefined' ? document.createElement('div') : { className: '', style: { setProperty() {} }, classList: { toggle() {}, contains: () => false }, textContent: '', remove() {} };
    this.tag.className = 'tag';
    const labels = typeof document !== 'undefined' ? document.getElementById('labels') : null;
    labels?.appendChild?.(this.tag);
    this.syncTag();
    this.updateLabels();
  }

  effectiveHat() {
    if (this.raceCrown || this.captain) return 'crown';
    if (this.party) return 'party';
    if (this.state === 'sleep' && this.lvl >= 5 && (!this.look.hat || this.look.hat === 'none')) return 'nightcap';
    return this.look.hat || 'none';
  }

  build() {
    while (this.g.children.length) this.g.remove(this.g.children[0]);
    if (this.companionMesh) { scene.remove(this.companionMesh); this.companionMesh = null; }
    const L = this.look, SP = SPECIES[L.species] || SPECIES.cat;
    const c = parseColor(L.body, COLORS) ?? COLORS[SP.body];
    const e = parseColor(L.eyes, EYES) ?? EYES.green;
    const dark = darken(c, 0.72), white = 0xf5f1ea;
    this.body = new THREE.Group();
    this.g.add(this.body);
    const sz = SIZES[L.size] || SIZES.adult;
    const capMul = this.captain ? 1.45 : 1;
    this.baseScale = new THREE.Vector3(0.72 * sz[0] * capMul, 0.72 * sz[1] * capMul, 0.72 * sz[2] * capMul);
    this.body.scale.copy(this.baseScale);
    SP.build(this, L, c, e, dark, white);
    this.h = this.h * sz[1] * capMul;

    this._builtHat = this.effectiveHat();
    buildHat(this.hatG, this._builtHat, white);
    buildAccessory(this, L.acc || 'none');

    if (L.companion && L.companion !== 'none') {
      this.companionMesh = buildMiniCompanion(L.companion);
      if (this.companionMesh) {
        this.companionMesh.position.copy(this.compPos);
        scene.add(this.companionMesh);
      }
    }

    this.shadow = new THREE.Mesh(circleGeo(0.85 * capMul, 20), shadowMat());
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.018;
    this.shadow.renderOrder = 1;
    this.g.add(this.shadow);
    this.g.rotation.y = this.facing;
  }

  syncTag() {
    const isCotd = this.key === S.cotdKey;
    this.tag.classList?.toggle?.('cotd', isCotd);
    const suffix = this.afk ? ' 💤' : this.captain ? ' 🏴‍☠️' : isCotd ? ' ✨' : '';
    this.tag.textContent = this.name + suffix;
  }

  markActive() {
    this.last = performance.now();
    this.lastActive = this.last;
    this.tag.classList?.remove?.('faded');
  }

  shush() {
    if (this.bubbleEl) { this.bubbleEl.remove(); this.bubbleEl = null; }
  }

  say(text, cls = '') {
    this.markActive();
    if (cls === 'pow') SFX('bonk');
    if (this.bubbleEl) this.bubbleEl.remove();
    if (typeof document === 'undefined') return;
    const d = document.createElement('div');
    d.className = 'bubble ' + cls;
    d.textContent = text;
    document.getElementById('labels')?.appendChild(d);
    this.bubbleEl = d;
    this.lastSx = -9999; // force position write
    this.updateLabels();
    const myBubble = d;
    after(cls === 'pow' ? 0.6 : 2.6, () => {
      myBubble.remove();
      if (this.bubbleEl === myBubble) this.bubbleEl = null;
    }, 'bubble:' + this.key);
  }

  reserve(p) {
    this.releaseProp();
    p.users++;
    this.prop = p;
    p.taken = p.taken || new Set();
    this.slot = 0;
    while (p.taken.has(this.slot)) this.slot++;
    p.taken.add(this.slot);
  }

  releaseProp() {
    if (this.prop) {
      this.prop.users = Math.max(0, this.prop.users - 1);
      this.prop.taken?.delete(this.slot);
      this.prop = null;
    }
  }

  walkTo(x, z, speed, keep) {
    if (this.onProp) this.dismountNow();
    if (!keep) this.releaseProp();
    this.target = freePoint(x, z);
    this.speed = speed || 2.2 * this.T.speed;
    this.bestD = Infinity; this.stuckT = 0; this.slides = 0; this.slideUntil = 0; this.pushedT = 0;
    this.steerX = null; this.steerZ = null;
    this.setState('walk');
  }

  setName(n) { this.name = n; this.syncTag(); hooks.onRosterDirty(); }

  setAfk(on) {
    this.afk = on; this.syncTag(); hooks.onRosterDirty();
    if (!on) { if (this.onProp) this.dismount(); else this.giveUp(); return; }
    this.following = null; this.giveUp();
    this.say(pick(['brb', '💤', 'afk']));
    const bx = S.props.find(p => p.type === 'box' && p.users < 1);
    if (bx) { this.goTo(bx); }
    else {
      const side = this.g.position.x < 0 ? -1 : 1;
      this.walkTo(side * (S.XMAX - 1), S.ZMIN + rnd(0.5, 1.5), 2.5);
      this.onArrive = () => { this.setState('sleep'); this.timer = 30; };
    }
  }

  hopTo(x, z, y, into) {
    const from = { x: this.g.position.x, z: this.g.position.z, y: this.elev };
    this.play('hop', 0.6, true);
    this.anim.from = from;
    this.anim.to = { x, z, y, into: !!into };
  }

  dismount() {
    const p = this.onProp; if (!p) return;
    this.onProp = null; this.inBox = false; this.hiding = false; this.noCollide = false;
    const a = rnd(0, Math.PI * 2), f = freePoint(p.x + Math.cos(a) * (p.r + 0.9), p.z + Math.sin(a) * (p.r + 0.9));
    this.releaseProp();
    this.facing = Math.atan2(-(f.z - this.g.position.z), f.x - this.g.position.x);
    this.hopTo(f.x, f.z, 0);
  }

  dismountNow() {
    const p = this.onProp; if (!p) return;
    this.onProp = null; this.inBox = false; this.hiding = false; this.noCollide = false; this.elev = 0;
    const a = rnd(0, Math.PI * 2), f = freePoint(p.x + Math.cos(a) * (p.r + 0.9), p.z + Math.sin(a) * (p.r + 0.9));
    this.g.position.set(f.x, 0, f.z);
    this.releaseProp();
    if (this.anim) this.resetAnim();
  }

  giveUp() {
    cancelScope(this);
    this.sneakTarget = null;
    if (this.onProp) this.dismountNow();
    this.target = null; this.onArrive = null;
    this.releaseProp();
    this.noCollide = false;
    if (this.pal) { this.pal.noCollide = false; this.pal = null; }
    this.setState('idle');
    this.timer = rnd(0.5, 1.5);
  }

  setState(s) {
    const wasSleep = this.state === 'sleep';
    if (wasSleep && s !== 'sleep' && !this.anim) this.resetAnim();
    if (s === 'sleep' && !wasSleep) stat(this, 'naps');
    this.state = s;
    this.t = 0;
    // Level 5+ auto-nightcap refresh when toggling sleep
    if (this.lvl >= 5 && (!this.look.hat || this.look.hat === 'none') && this._builtHat !== this.effectiveHat()) {
      this.build();
      hooks.onRosterDirty();
    }
  }

  jump() { if (this.jumpT < 0) { this.jumpT = 0; SFX('hop', this); } }

  play(name, dur, keepProp) {
    if (this.anim) this.resetAnim();
    if (!keepProp && !this.onProp && !PROP_ANIMS.includes(name)) this.releaseProp();
    this.target = null;
    if (this.state !== 'idle') this.setState('idle');
    this.timer = dur + 1;
    this.anim = { name, dur, t: 0 };
  }

  resetAnim() {
    const b = this.body;
    this.anim = null;
    b.rotation.set(0, 0, 0);
    b.position.set(0, 0, 0);
    b.scale.copy(this.baseScale);
    this.tongue.visible = false;
    this.tongue.scale.y = 1;
    this.g.position.y = this.elev;
    this.tail.rotation.x = 0;
    for (const l of this.legs) { l.rotation.set(0, 0, 0); l.position.y = 0.4; }
    const isDog = this.look.species === 'dog';
    this.ears[0].rotation.set(isDog ? -0.25 : 0, 0, 0);
    this.ears[1].rotation.set(isDog ? 0.25 : 0, 0, 0);
    this.head.rotation.set(0, this.head.rotation.y, 0);
    this.head.position.copy(this.headPos);
    for (const e of this.eyes) e.scale.setScalar(1);
  }

  spin() { this.spinT = 0; }
  wave() { this.waveT = 0; this.setState('idle'); this.timer = 2; }

  update(dt, now) {
    this.t += dt;
    if (!S.MIRROR) this.hunger = Math.min(1, this.hunger + dt / 900);
    if (this.party && performance.now() > this.partyUntil) { this.party = false; this.build(); hooks.onRosterDirty(); }
    const g = this.g, b = this.body, s = this.state;

    // Eye blink
    const blink = (Math.sin(now * 1.3 + g.position.x * 3) > 0.985) || s === 'sleep';
    for (const e of this.eyes) e.scale.y = blink ? 0.15 : 1;

    // Tail idle wag
    const SP = SPECIES[this.look.species] || SPECIES.cat;
    this.tail.rotation.z = SP.tail.base + Math.sin(now * SP.tail.speed + g.position.x) * SP.tail.amp;
    this.tail.rotation.x = Math.sin(now * (SP.tail.speed * 0.7)) * SP.tail.wagX;

    // Visible hunger cue (subtle ear droop + slight head slouch when starving & idle)
    const hungryDroop = !this.anim && !this.inBox && (s === 'idle' || s === 'sit') && this.hunger > 0.85;
    if (!this.anim && this.look.species !== 'dog') {
      const targetEarZ = hungryDroop ? -0.35 : 0;
      this.ears[0].rotation.z += (targetEarZ - this.ears[0].rotation.z) * Math.min(1, dt * 6);
      this.ears[1].rotation.z += (targetEarZ - this.ears[1].rotation.z) * Math.min(1, dt * 6);
    }

    // Lying states
    const posed = s === 'sleep' && this.sleepStyle !== 'loaf' && !this.inBox && !this.anim;
    const lying = s === 'loaf' || this.inBox || (s === 'sleep' && !posed);
    if (!this.anim && !posed) {
      let targetY = 0;
      if (this.inBox) targetY = this.hiding ? -0.85 : -0.3;
      else if (lying) targetY = -0.3;
      else if (s === 'sit') targetY = 0.08;
      const blendK = Math.min(1, dt * 9);
      const base = b.position.y - (this.lastBob || 0);
      this.lastBob = 0;
      b.position.y = base + (targetY - base) * blendK;
      const targetRotZ = s === 'sit' ? -0.28 : 0;
      b.rotation.z += (targetRotZ - b.rotation.z) * blendK;
    } else this.lastBob = 0;

    if (this.inBox && this.hiding && !this.anim && !S.MIRROR && !S.busy) {
      const st = this.sneakTarget;
      if (st && !st.dead && Math.hypot(st.g.position.x - g.position.x, st.g.position.z - g.position.z) < 3.2) {
        this.hiding = false; sneakPounce(this);
      } else {
        const v = near(this, 2.4, c => c.state === 'walk' && !c.noCollide && !c.onProp && !c.anim);
        if (v) ambush(this, v);
      }
    }
    for (const l of this.legs) l.visible = !lying || b.position.y > -0.22;

    if (posed) {
      const br = Math.sin(now * 1.5 + this.ph) * 0.03;
      if (this.sleepStyle === 'side') {
        b.rotation.x = 1.35; b.position.y = 0.22 + br;
        this.head.rotation.z = 0.25; this.head.rotation.y = 0;
        for (let i = 0; i < 4; i++) this.legs[i].rotation.z = (i % 2 ? 0.45 : -0.5) + Math.sin(now * 0.7 + i) * 0.08;
      } else {
        b.rotation.x = Math.PI; b.position.y = 0.95 + br;
        this.head.position.set(this.headPos.x + 0.35, this.headPos.y - 0.95, 0);
        this.head.rotation.set(0, 0, -0.9);
        for (let i = 0; i < 4; i++) this.legs[i].rotation.z = Math.sin(now * 0.8 + i) * 0.25 + (i > 1 ? 0.3 : -0.3);
      }
    }

    const prevX = g.position.x, prevZ = g.position.z;
    if (this.mirror) {
      const n = this.net;
      if (n) {
        const k = Math.min(1, dt * 8);
        g.position.x += (n.x - g.position.x) * k;
        g.position.z += (n.z - g.position.z) * k;
        this.facing = n.f;
      }
      const actualMoved = Math.hypot(g.position.x - prevX, g.position.z - prevZ);
      if (this.moving && actualMoved > 1e-4) {
        this.walkPhase = (this.walkPhase || 0) + actualMoved * 5.2;
        for (let i = 0; i < 4; i++) this.legs[i].rotation.z = Math.sin(this.walkPhase + (i % 2 ? Math.PI : 0) + (i > 1 ? Math.PI / 2 : 0)) * 0.6;
        b.position.y = Math.abs(Math.sin(this.walkPhase)) * (SP.hopWalk ? 0.24 : 0.06);
      } else for (const l of this.legs) l.rotation.z *= Math.pow(0.01, dt);
      if (s === 'sit') { b.rotation.z = -0.28; b.position.y = 0.1; } else if (!lying) b.rotation.z *= 0.8;
    } else if (s === 'walk' && this.target) {
      const dx = this.target.x - g.position.x, dz = this.target.z - g.position.z, d = Math.hypot(dx, dz);
      if (d < this.bestD - 0.05) { this.bestD = d; this.stuckT = 0; } else this.stuckT += dt;
      const close = this.prop ? 0.6 : 0.15;
      if (d < close || (this.stuckT > 3 && d < 1.4)) {
        this.target = null; this.setState('idle'); this.timer = rnd(1.5, 4);
        if (this.onArrive) { const f = this.onArrive; this.onArrive = null; f(); }
      } else if (this.stuckT > 3) {
        this.giveUp();
      } else {
        let vx = dx / d, vz = dz / d;
        if (!this.racing) {
          for (const o of S.cats.values()) {
            if (o === this || o.noCollide) continue;
            const ox = g.position.x - o.g.position.x, oz = g.position.z - o.g.position.z, od = Math.hypot(ox, oz);
            if (od < 2.2 && od > 1e-3) { const w = (1 - od / 2.2) * 1.7; vx += ox / od * w; vz += oz / od * w; }
          }
        }
        for (const p of S.props) {
          if (p === this.prop || p.type === 'toy' || p.type === 'hurdle' || p.type === 'tunnel') continue;
          const ox = g.position.x - p.x, oz = g.position.z - p.z, od = Math.hypot(ox, oz), rr = p.r + 1.0;
          if (od < rr && od > 1e-3) { const w = (1 - od / rr) * 2.4; vx += ox / od * w; vz += oz / od * w; }
        }
        if (S.vac) {
          const ox = g.position.x - S.vac.mesh.position.x, oz = g.position.z - S.vac.mesh.position.z, od = Math.hypot(ox, oz);
          if (od < 4 && od > 1e-3) { const w = (1 - od / 4) * 4, rx = ox / od, rz = oz / od, side = (rx * vz - rz * vx) >= 0 ? 1 : -1; vx += rx * w - rz * side * w * 0.9; vz += rz * w + rx * side * w * 0.9; }
        }
        if (S.obstacles.length) {
          const o = obstaclePush(g.position.x, g.position.z, 1.4);
          if (o.nx || o.nz) {
            const into = vx * o.nx + vz * o.nz;
            if (into < 0) { vx -= into * o.nx; vz -= into * o.nz; }
            if (Math.hypot(vx, vz) < 0.35) { const r = o.rect; if (o.nx) vz += (g.position.z < (r.z0 + r.z1) / 2) ? -1 : 1; else vx += (g.position.x < (r.x0 + r.x1) / 2) ? -1 : 1; }
            vx += o.nx * 0.35; vz += o.nz * 0.35;
          }
        }
        for (const quad of S.zoneQuads) {
          let zd = -1e9, e = null;
          for (const ed of quad.edges) { const k = (g.position.x - ed.a.x) * ed.nx + (g.position.z - ed.a.z) * ed.nz; if (k > zd) { zd = k; e = ed; } }
          if (zd < 1.4 && e) {
            const into = vx * e.nx + vz * e.nz;
            if (into < 0) { vx -= into * e.nx; vz -= into * e.nz; }
            if (zd < 0.6) { const w = (0.6 - zd) * 2; vx += e.nx * w; vz += e.nz * w; }
          }
        }
        if (this.slideUntil > now) {
          const a = this.slideDir * 1.25;
          const cx = vx * Math.cos(a) - vz * Math.sin(a), cz = vx * Math.sin(a) + vz * Math.cos(a);
          vx = cx; vz = cz;
        }
        const vl = Math.hypot(vx, vz) || 1; vx /= vl; vz /= vl;
        this.steerX = this.steerX != null ? this.steerX + (vx - this.steerX) * Math.min(1, dt * 10) : vx;
        this.steerZ = this.steerZ != null ? this.steerZ + (vz - this.steerZ) * Math.min(1, dt * 10) : vz;
        const sl = Math.hypot(this.steerX, this.steerZ) || 1;
        const mx = this.steerX / sl, mz = this.steerZ / sl;
        const st = Math.min(d, this.speed * dt);
        g.position.x = clamp(g.position.x + mx * st, -S.XMAX, S.XMAX);
        g.position.z = clamp(g.position.z + mz * st, S.ZMIN, S.ZMAX);
        this.facing = Math.atan2(-mz, mx);
        const actualMoved = Math.hypot(g.position.x - prevX, g.position.z - prevZ);
        if (actualMoved > 1e-4) {
          this.walkPhase = (this.walkPhase || 0) + actualMoved * 5.2;
          for (let i = 0; i < 4; i++) this.legs[i].rotation.z = Math.sin(this.walkPhase + (i % 2 ? Math.PI : 0) + (i > 1 ? Math.PI / 2 : 0)) * 0.6;
          this.lastBob = Math.abs(Math.sin(this.walkPhase)) * (SP.hopWalk ? 0.24 : 0.05);
          b.position.y += this.lastBob;
        } else {
          for (const l of this.legs) l.rotation.z *= Math.pow(0.01, dt);
        }
      }
    } else {
      for (const l of this.legs) l.rotation.z *= Math.pow(0.01, dt);
      if (s === 'idle') {
        this.timer -= dt;
        if (this.timer <= 0) this.pickIdle();
        if (!S.MIRROR && !this.anim && Math.random() < dt * 0.02) {
          if (this.hunger > 0.85) this.say(pick(['😾', 'hungry…', 'grr', 'feed me']));
          else if (this.hunger < 0.15) this.say(voice(this, 'purr'));
        }
        if (!S.MIRROR && !this.anim && !this.noCollide) {
          this.glanceT = (this.glanceT ?? rnd(0.5, 2)) - dt;
          if (this.glanceT <= 0) {
            this.glanceT = rnd(1, 2.5);
            const o = near(this, 3.5);
            if (o && Math.random() < 0.6) {
              this.gaze = { x: o.g.position.x, z: o.g.position.z, until: now + rnd(1.2, 2.5) };
              if (Math.abs(normA(Math.atan2(-(o.g.position.z - g.position.z), o.g.position.x - g.position.x) - this.facing)) > 1.2) faceAt(this, o);
              const aff = affinity(this, o);
              if ((aff < -0.55 || (this.T.hiss > 2 && aff < 0.2)) && Math.random() < 0.35 * this.T.hiss) { this.play('arch', 0.8); this.say(voice(this, 'hiss')); }
              else if (aff > 0.55 && Math.random() < 0.2 * this.T.greet) this.say(voice(this, 'purr'));
            }
          }
        }
      }
      if (s === 'sit') { this.head.rotation.x = Math.sin(now * 0.8) * 0.12; this.timer -= dt; if (this.timer <= 0) { this.setState('idle'); this.timer = 1; } }
      if (s === 'loaf') { this.timer -= dt; if (this.timer <= 0) { this.setState('idle'); this.timer = 1; } }
      if (s === 'sleep') {
        this.timer -= dt;
        if (Math.floor(this.t) !== Math.floor(this.t - dt) && Math.floor(this.t) % 2 === 0) this.say('z'.repeat(1 + Math.floor(this.t) % 3));
        if (this.timer <= 0) { this.setState('idle'); this.play('stretch', 1.5); }
      }
      if (s === 'groom') {
        const lick = Math.abs(Math.sin(now * 10));
        this.head.rotation.z = -0.25 + Math.sin(now * 10) * 0.15;
        this.head.position.y = this.headPos.y - 0.1 + lick * 0.06;
        this.tongue.visible = true; this.tongue.position.y = -0.47 - lick * 0.1; this.tongue.scale.y = 0.6 + lick * 0.8;
        this.legs[0].rotation.z = -1.9 + Math.sin(now * 10) * 0.15; this.legs[0].position.y = 0.55;
        this.timer -= dt;
        if (this.timer <= 0) {
          this.head.rotation.z = 0; this.head.position.y = this.headPos.y;
          this.tongue.visible = false; this.legs[0].position.y = 0.4;
          this.setState('idle'); this.timer = 2;
        }
      }
    }

    if (SP.pant && !this.anim && !posed && s !== 'sleep' && !this.inBox) this.tongue.visible = Math.sin(now * 0.35 + this.ph) > 0.35;

    if (!this.anim && !posed && s !== 'groom' && !this.inBox) {
      let yaw = 0.22 * Math.sin(now * 0.6 + this.ph) + 0.12 * Math.sin(now * 1.7 + this.ph * 2);
      let pitch = (hungryDroop ? -0.22 : 0.05) + 0.05 * Math.sin(now * 0.9 + this.ph);
      if (this.gaze && now < this.gaze.until) yaw = clamp(normA(Math.atan2(-(this.gaze.z - g.position.z), this.gaze.x - g.position.x) - this.facing), -1.1, 1.1);
      if (s === 'walk') { pitch += Math.sin(now * this.speed * 4) * 0.06; yaw += clamp((this.turn || 0) * 0.8, -0.6, 0.6); }
      const k = Math.min(1, dt * 6);
      this.head.rotation.y += (yaw - this.head.rotation.y) * k;
      this.head.rotation.z += (pitch - this.head.rotation.z) * k;
    }

    const ry = this.facing;
    const dr = ((ry - g.rotation.y + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
    this.turn = dr;
    const turnMax = dt * 9.5;
    g.rotation.y += Math.sign(dr) * Math.min(Math.abs(dr), Math.max(Math.abs(dr) * dt * 8, turnMax));

    if (this.jumpT >= 0) {
      this.jumpT += dt * 1.8;
      const p = this.jumpT;
      if (p >= 1) { this.jumpT = -1; g.position.y = this.elev; }
      else g.position.y = this.elev + Math.sin(p * Math.PI) * 1.3 * (this.jumpScale || 1);
    }
    if (this.spinT >= 0) { this.spinT += dt; g.rotation.y += dt * 14; if (this.spinT > 0.7) this.spinT = -1; }
    if (this.waveT >= 0) { this.waveT += dt; this.legs[0].rotation.z = -2.2 + Math.sin(this.waveT * 14) * 0.5; if (this.waveT > 1.5) this.waveT = -1; }

    if (this.anim) {
      const A = this.anim;
      A.t += dt;
      const p = Math.min(1, A.t / A.dur), s1 = Math.sin(p * Math.PI);
      switch (A.name) {
        case 'stretch': this.legs[0].rotation.z = this.legs[1].rotation.z = -1.3 * s1; b.rotation.z = -0.38 * s1; b.position.y = -0.1 * s1; this.tail.rotation.z = 0.6 + 1.1 * s1; break;
        case 'roll': { const th = p * Math.PI * 2, cy = 0.7 * 0.72; b.rotation.x = th; b.position.y = cy * (1 - Math.cos(th)) + 0.15 * s1; b.position.z = -cy * Math.sin(th); break; }
        case 'pounce':
          if (p < 0.4) { const q = p / 0.4; b.position.y = -0.22 * q; b.rotation.z = 0.18 * q; this.tail.rotation.x = Math.sin(A.t * 30) * 0.4; }
          else { const q = (p - 0.4) / 0.6; g.position.y = this.elev + Math.sin(q * Math.PI) * 0.9; g.position.x = clamp(g.position.x + Math.cos(this.facing) * dt * 4.5, -S.XMAX, S.XMAX); g.position.z = clamp(g.position.z - Math.sin(this.facing) * dt * 4.5, S.ZMIN, S.ZMAX); b.rotation.z = -0.25 * Math.sin(q * Math.PI); this.legs[0].rotation.z = this.legs[1].rotation.z = -1.0 * Math.sin(q * Math.PI); }
          break;
        case 'hop': {
          const f = A.from, t = A.to;
          g.position.x = f.x + (t.x - f.x) * p; g.position.z = f.z + (t.z - f.z) * p;
          g.position.y = f.y + (t.y - f.y) * p + Math.sin(p * Math.PI) * 0.9;
          b.rotation.z = -0.3 * s1;
          this.legs[0].rotation.z = this.legs[1].rotation.z = -1.1 * s1;
          this.legs[2].rotation.z = this.legs[3].rotation.z = 0.8 * s1;
          if (p >= 1) { this.elev = t.y; this.inBox = t.into; }
          break;
        }
        case 'lickfoot': { const env = Math.max(0, Math.min(1, p * 4, (1 - p) * 4)); this.head.rotation.y = -1.1 * env; this.head.rotation.z = -0.55 * env; this.head.position.x = this.headPos.x - 0.25 * env; this.legs[2].rotation.z = 1.5 * env; this.legs[2].rotation.x = -0.6 * env; b.rotation.x = -0.25 * env; this.tongue.visible = env > 0.6; this.tongue.scale.y = 0.5 + Math.abs(Math.sin(A.t * 12)); break; }
        case 'lickbutt': { const env = Math.max(0, Math.min(1, p * 4, (1 - p) * 4)); this.head.rotation.y = -2.3 * env; this.head.rotation.z = -0.4 * env; this.head.position.x = this.headPos.x - 0.45 * env; this.legs[3].rotation.x = 1.6 * env; b.rotation.x = 0.55 * env; b.position.y = 0.05 * env; this.tongue.visible = env > 0.6; this.tongue.scale.y = 0.5 + Math.abs(Math.sin(A.t * 12)); break; }
        case 'swipe': { const pop = Math.min(1, p * 4); b.position.y = -0.85 + 1.0 * Math.sin(pop * Math.PI / 2) - 0.3 * Math.max(0, (p - 0.7) / 0.3); this.legs[0].visible = true; this.legs[0].rotation.z = -2.1 * Math.min(1, p * 3); this.legs[0].rotation.x = Math.sin(A.t * 22) * 0.9 * (p < 0.8 ? 1 : 0); this.head.rotation.z = -0.15; for (const e of this.eyes) e.scale.setScalar(1.3); break; }
        case 'crouch': {
          const low = Math.min(1, p * 3); b.position.y = -0.24 * low; b.rotation.z = 0.1 * low; this.head.position.y = this.headPos.y - 0.12 * low;
          for (const e of this.eyes) e.scale.setScalar(1 + 0.35 * low);
          this.tail.rotation.z = 0.2 + Math.sin(A.t * 14) * 0.15; b.rotation.x = Math.sin(A.t * 9) * 0.05 * low;
          const t = this.sneakTarget;
          if (t && !t.dead) {
            this.head.rotation.y = clamp(normA(Math.atan2(-(t.g.position.z - g.position.z), t.g.position.x - g.position.x) - this.facing), -1.2, 1.2);
            if (Math.hypot(t.g.position.x - g.position.x, t.g.position.z - g.position.z) < (this.elev > 0 ? 4 : 2.9)) A.t = A.dur;
          }
          if (p >= 1 && this.sneakTarget) after(0, () => sneakPounce(this), this);
          break;
        }
        case 'tackle': b.position.x = 1.1 * s1; b.rotation.z = -0.4 * s1; this.legs[0].rotation.z = this.legs[1].rotation.z = -1.4 * s1; this.head.rotation.z = -0.2 * s1; break;
        case 'knocked': { const env = p < 0.3 ? p / 0.3 : 1 - (p - 0.3) / 0.7; b.rotation.x = 1.25 * env; b.position.y = 0.3 * Math.sin(Math.min(1, p * 2) * Math.PI); b.position.x = -0.8 * s1; this.ears[0].rotation.x = this.ears[1].rotation.x = -0.6 * env; for (const e of this.eyes) e.scale.setScalar(1 + 0.5 * env); break; }
        case 'stalk': {
          const low = Math.min(1, p * 4, (1 - p) * 6); b.position.y = -0.24 * low; b.rotation.z = 0.12 * low; this.head.position.y = this.headPos.y - 0.15 * low;
          for (const e of this.eyes) e.scale.setScalar(1 + 0.35 * low);
          this.tail.rotation.z = 0.2 + Math.sin(A.t * 18) * 0.12; this.tail.rotation.x = Math.sin(A.t * 18) * 0.25;
          const st = dt * 0.9 * low;
          g.position.x = clamp(g.position.x + Math.cos(this.facing) * st, -S.XMAX, S.XMAX);
          g.position.z = clamp(g.position.z - Math.sin(this.facing) * st, S.ZMIN, S.ZMAX);
          for (let i = 0; i < 4; i++) this.legs[i].rotation.z = Math.sin(A.t * 4 + (i % 2 ? Math.PI : 0) + (i > 1 ? Math.PI / 2 : 0)) * 0.35 * low;
          break;
        }
        case 'arch': b.scale.y = this.baseScale.y * (1 + 0.32 * s1); b.position.y = 0.04 * s1; this.tail.rotation.z = 0.6 - 0.75 * s1; for (const e of this.eyes) e.scale.setScalar(1 + 0.4 * s1); break;
        case 'shake': b.rotation.x = Math.sin(A.t * 40) * 0.28 * (1 - p); this.ears[0].rotation.x = this.ears[1].rotation.x = -b.rotation.x * 1.5; break;
        case 'nuzzle': b.rotation.z = -0.35 * Math.abs(Math.sin(A.t * 5)) * (1 - p * 0.5); b.position.y = -0.06 * s1; break;
        case 'twitch': this.ears[p < 0.5 ? 0 : 1].rotation.x = Math.sin(A.t * 35) * 0.35 * (1 - p); break;
        case 'peek': this.head.rotation.z = 0.25 * s1; break;
        case 'eat': { const env = Math.max(0, Math.min(1, p * 5, (1 - p) * 5)); this.head.position.y = this.headPos.y - 0.42 * env - 0.05 * Math.abs(Math.sin(A.t * 8)) * env; this.head.rotation.z = -0.35 * env; this.tail.rotation.z = 0.6 + 0.6 * env; break; }
        case 'drink': { const env = Math.max(0, Math.min(1, p * 5, (1 - p) * 5)); this.head.position.y = this.headPos.y - 0.4 * env - 0.03 * Math.abs(Math.sin(A.t * 16)) * env; this.head.rotation.z = -0.3 * env; this.tongue.visible = env > 0.5; this.tongue.scale.y = 0.5 + Math.abs(Math.sin(A.t * 16)); break; }
        case 'scratch': { const env = Math.max(0, Math.min(1, p * 4, (1 - p) * 4)); b.rotation.z = 0.8 * env; b.position.y = 0.32 * env; this.legs[0].rotation.z = (-1.7 + Math.sin(A.t * 14) * 0.4) * env; this.legs[1].rotation.z = (-1.7 - Math.sin(A.t * 14) * 0.4) * env; break; }
        case 'bat': { const env = Math.max(0, Math.min(1, p * 5, (1 - p) * 5)); this.legs[0].rotation.z = -1.3 * Math.abs(Math.sin(A.t * 10)) * env; b.rotation.z = -0.1 * env; break; }
      }
      if (p >= 1) { this.resetAnim(); if (A.name !== 'hop' && !this.onProp) this.releaseProp(); }
    }

    // Shadow pinned to ground / perch height
    const groundY = this.anim?.name === 'hop' ? this.anim.from.y + (this.anim.to.y - this.anim.from.y) * Math.min(1, this.anim.t / this.anim.dur) : this.elev;
    const air = Math.max(0, g.position.y - groundY);
    this.shadow.visible = !this.inBox;
    this.shadow.position.y = (groundY - g.position.y) + 0.018;
    this.shadow.scale.setScalar(clamp(1 - air * 0.28, 0.45, 1));

    // Level-10 Mini-Companion smooth trailing update
    if (this.companionMesh) {
      const tx = g.position.x - Math.cos(this.facing) * 1.15;
      const tz = g.position.z + Math.sin(this.facing) * 1.15;
      const ty = this.companionMesh.userData.floating
        ? g.position.y + 1.35 + Math.sin(now * 4 + this.ph) * 0.22
        : groundY + Math.abs(Math.sin(now * 6 + this.ph)) * 0.06;
      const k = Math.min(1, dt * 4.5);
      this.compPos.x += (tx - this.compPos.x) * k;
      this.compPos.z += (tz - this.compPos.z) * k;
      this.compPos.y += (ty - this.compPos.y) * Math.min(1, dt * 8);
      this.companionMesh.position.copy(this.compPos);
      this.companionMesh.rotation.y = this.facing;
    }
  }

  updateLabels() {
    if (this.dead) return;
    const posed = this.state === 'sleep' && this.sleepStyle !== 'loaf' && !this.inBox && !this.anim;
    const lying = this.state === 'loaf' || this.inBox || (this.state === 'sleep' && !posed);
    const g = this.g;
    const v = _lv.set(g.position.x, g.position.y + (lying ? this.h * 0.55 : this.h * 0.8), g.position.z).project(camera);
    const vis = v.z <= 1;
    this.tag.style.display = vis ? '' : 'none';
    if (!vis) { if (this.bubbleEl) this.bubbleEl.style.display = 'none'; return; }

    const w = typeof innerWidth !== 'undefined' ? innerWidth : 1600;
    const h = typeof innerHeight !== 'undefined' ? innerHeight : 900;
    const sx = (v.x + 1) / 2 * w;
    const sy = (1 - v.y) / 2 * h;
    const zi = clamp(Math.round((1 - v.z) * 10000), 1, 9000);

    if (S.SMART_TAGS && !PLAY) {
      const idleMs = performance.now() - (this.lastActive || 0);
      this.tag.classList?.toggle?.('faded', idleMs > 45_000 && !this.bubbleEl && !this.racing);
    } else {
      this.tag.classList?.remove?.('faded');
    }

    if (Math.abs(sx - this.lastSx) >= 0.5 || Math.abs(sy - this.lastSy) >= 0.5 || zi !== this.lastZi) {
      this.lastSx = sx; this.lastSy = sy; this.lastZi = zi;
      this.tag.style.setProperty('--tx', sx.toFixed(1) + 'px');
      this.tag.style.setProperty('--ty', sy.toFixed(1) + 'px');
      this.tag.style.zIndex = String(zi);
      if (this.bubbleEl) {
        this.bubbleEl.style.display = '';
        this.bubbleEl.style.setProperty('--tx', sx.toFixed(1) + 'px');
        this.bubbleEl.style.setProperty('--ty', (sy - 18).toFixed(1) + 'px');
        this.bubbleEl.style.zIndex = String(zi + 10000);
      }
    }
  }

  goTo(p) {
    if (this.anim) this.resetAnim();
    this.reserve(p); this.chase = 0;
    const walk = () => {
      const dx = this.g.position.x - p.x, dz = this.g.position.z - p.z, d = Math.hypot(dx, dz) || 1;
      this.walkTo(p.x + dx / d * (p.r + 0.6), p.z + dz / d * (p.r + 0.6), p.type === 'toy' ? 3.2 : 2.4, true);
      this.onArrive = arrive;
    };
    const arrive = () => {
      if (this.prop !== p) return;
      if (p.type === 'toy' && Math.hypot(p.x - this.g.position.x, p.z - this.g.position.z) > p.r + 1.4 && this.chase++ < 3) { walk(); return; }
      if ((p.type === 'bowl' || p.type === 'water') && p.amount > 0) {
        const other = [...S.cats.values()].find(c => c !== this && !c.dead && c.prop === p);
        if (other && !isFriend(this, other)) {
          if (isRival(this, other) || Math.random() < 0.6) squabble(this, other, p);
          else { this.say('…'); this.releaseProp(); this.walkTo(this.g.position.x + rnd(-3, 3), this.g.position.z + rnd(-2, 2)); }
          return;
        }
      }
      this.useProp(p);
    };
    walk();
  }

  useProp(p) {
    this.facing = Math.atan2(-(p.z - this.g.position.z), p.x - this.g.position.x);
    if (p.type === 'cake') {
      if (p.amount <= 0) { this.say('all gone 😿'); this.releaseProp(); return; }
      if (p.lit) {
        if (this.key !== LOU.key && S.cats.has(LOU.key) && !S.cats.get(LOU.key).dead) {
          this.say(pick(['not yet!', 'wait for Lou', '🎶'])); this.releaseProp(); this.timer = rnd(2, 4); return;
        }
        p.lit = false;
        for (const m of p.mesh.children) if (m.userData.flame) m.visible = false;
        this.jump(); this.say('💨 🎂'); hooks.onBirthdayCandles();
      }
      p.amount--; propVisual(p); this.hunger = 0; this.play('eat', 3); this.say(pick(['🎂', 'nom nom', 'cake!!', '😋']));
      if (p.amount <= 0) after(3.5, () => { if (S.props.includes(p)) removeProp(p); S.callbacks.toast('cake: gone'); }, 'events');
      return;
    }
    if (p.type === 'bowl') { if (p.amount <= 0) { this.say('empty…'); this.releaseProp(); return; } p.amount--; propVisual(p); this.hunger = 0; this.play('eat', 4); this.say(pick(['nom nom', 'crunch', '😋'])); }
    else if (p.type === 'water') { if (p.amount <= 0) { this.say('dry…'); this.releaseProp(); return; } p.amount--; propVisual(p); this.hunger = Math.max(0, this.hunger - 0.15); this.play('drink', 3); this.say('lap lap'); }
    else if (p.type === 'post') { this.play('scratch', 3); this.say(pick(['scritch scritch', 'scrrrrt'])); }
    else if (p.type === 'box' || p.type === 'perch' || PERCHY.includes(p.type)) {
      this.onProp = p; this.noCollide = true;
      if (p.xmas && p.ornaments?.length) {
        after(0.7, () => {
          for (let k = 0; k < 1 + Math.floor(Math.random() * 2) && p.ornaments.length; k++) {
            const o = p.ornaments.pop();
            particles.spawn({ x: o.position.x, y: o.position.y, z: o.position.z, sx: 0.3, sy: 0.3, sz: 0.3, color: o.material.color.getHex(), vy: -1, conf: true });
            o.parent?.remove(o);
          }
          if (!this.dead) this.say(pick(['🎄', 'oops', 'hehe']));
        }, this);
      }
      const off = (p.cap || 1) > 1 ? ((this.slot || 0) % 2 ? 0.95 : -0.95) : 0;
      this.hopTo(p.x + off * (p.sx || 1), p.z + off * (p.sz || 0), p.h || 0, p.type === 'box');
      this.say(pick(p.type === 'box' ? ['box!', 'if i fits…', 'mine now'] : p.type === 'bed' ? ['comfy', 'zzz soon', 'mine'] : p.type === 'counter' ? ['not allowed up here', '👀', 'hehe'] : p.type === 'tree' ? ['🌳', 'up up', '👀'] : ['👀', 'up here', '👑']));
    } else if (p.type === 'toy') {
      this.play('bat', 1.0);
      after(0.35, () => { if (p.mesh.parent) { p.vx = Math.cos(this.facing) * 6; p.vz = -Math.sin(this.facing) * 6; } }, this);
      if (Math.random() < 0.5) this.say('!');
      const ok = c => c.state === 'idle' && !c.anim && !c.prop && !c.noCollide;
      const buddy = near(this, 7, c => ok(c) && isFriend(this, c)) || near(this, 7, c => ok(c) && !isRival(this, c));
      if (buddy && p.users < 3 && Math.random() < 0.6) {
        after(0.5, () => { if (!buddy.dead && !buddy.prop && buddy.state === 'idle' && p.mesh.parent) { buddy.say(pick(['ooh', 'me too!', '!'])); buddy.goTo(p); } }, buddy);
      }
    }
  }

  pickIdle() {
    if (this.afk) {
      if (!this.onProp && this.state !== 'sleep') this.setState('sleep');
      this.timer = 30;
      if (this.onProp) { this.hiding = false; this.setState('sleep'); }
      return;
    }
    if (S.pomodoro.on && S.pomodoro.phase === 'focus') {
      this.setState(Math.random() < 0.5 ? 'loaf' : 'sleep');
      this.timer = rnd(8, 16);
      return;
    }
    if (this.following) {
      const f = this.following;
      if (f.cat.dead || performance.now() > f.until) { this.following = null; }
      else {
        const o = f.cat, dx = this.g.position.x - o.g.position.x, dz = this.g.position.z - o.g.position.z, d = Math.hypot(dx, dz) || 1;
        if (d > 2.4) {
          this.walkTo(o.g.position.x + dx / d * 1.7, o.g.position.z + dz / d * 1.7, Math.max(2.5, o.speed || 2.5));
          this.onArrive = () => { this.gaze = { x: o.g.position.x, z: o.g.position.z, until: performance.now() / 1000 + 2 }; this.timer = rnd(0.5, 1.5); };
        } else {
          this.gaze = { x: o.g.position.x, z: o.g.position.z, until: performance.now() / 1000 + 2 };
          this.setState('sit'); this.timer = rnd(1, 2);
        }
        return;
      }
    }
    if (this.onProp && S.vac) {
      if (this.inBox) { this.hiding = true; this.setState('loaf'); }
      else { this.setState('sit'); this.gaze = { x: S.vac.mesh.position.x, z: S.vac.mesh.position.z, until: performance.now() / 1000 + 3 }; }
      this.timer = rnd(1.5, 3); return;
    }
    if (this.onProp && this.sneakTarget) {
      const t = this.sneakTarget;
      if (t.dead || Math.hypot(t.g.position.x - this.g.position.x, t.g.position.z - this.g.position.z) > 13) this.sneakTarget = null;
      else if (this.inBox) { this.hiding = true; this.setState('loaf'); this.timer = rnd(5, 9); this.sneakWaits = (this.sneakWaits || 0) + 1; if (this.sneakWaits > 2) this.sneakTarget = null; return; }
      else { faceAt(this, t); this.play('crouch', rnd(3, 6)); return; }
    }
    if (this.onProp) {
      const r = Math.random();
      if (r < 0.25) this.dismount();
      else if (this.inBox && r < 0.25 + 0.35 * this.T.ambush * S.CHAOS) { this.hiding = true; this.setState('loaf'); this.timer = rnd(6, 14); }
      else if (r < 0.55) { this.setState('loaf'); this.timer = rnd(4, 8); }
      else if (r < 0.7) { this.setState('sleep'); this.timer = rnd(6, 10); }
      else if (r < 0.85 && !this.inBox) { this.setState('sit'); this.timer = rnd(3, 6); }
      else if (this.inBox) { this.hiding = false; this.play('peek', 2); this.say(pick(['👀', '…'])); }
      else { this.setState('groom'); this.timer = rnd(1, 2); }
      return;
    }
    const T = this.T;
    if (!S.MIRROR && S.treats.length) {
      const tr = nearestTreat(this, this.hunger > 0.5 ? 18 : 10);
      if (tr && Math.random() < (this.hunger > 0.5 ? 0.9 : 0.5)) { this.say(pick(['👀', 'ooh', 'treat?'])); claimTreat(this, tr); return; }
    }
    if (!S.MIRROR && this.hunger > T.hungry && Math.random() < 0.6) {
      const bowls = S.props.filter(p => p.type === 'bowl'), full = bowls.filter(p => p.amount > 0 && p.users < 1);
      if (full.length) { this.goTo(pick(full)); return; }
      if (bowls.length && Math.random() < 0.5) {
        const b = pick(bowls);
        this.walkTo(b.x + rnd(-1.5, 1.5), Math.min(S.ZMAX, b.z + 1.6));
        this.onArrive = () => { this.facing = -Math.PI / 2; this.play('peek', 2.5); this.say(pick(['feed me', 'bowl is empty 😾', 'hungry…', '🍽️👀'])); };
        return;
      }
    }
    if (Math.random() < 0.3 * T.sleep) {
      const z = near(this, 10, c => c.state === 'sleep' && !c.onProp && (isFriend(this, c) || Math.random() < 0.3));
      if (z) {
        const a = rnd(0, Math.PI * 2), f = freePoint(z.g.position.x + Math.cos(a) * 1.35, z.g.position.z + Math.sin(a) * 1.35);
        this.walkTo(f.x, f.z, 2);
        this.onArrive = () => { if (!z.dead && z.state === 'sleep') { faceAt(this, z); this.setState('sleep'); this.timer = rnd(8, 14) * T.sleep; if (Math.random() < 0.4) this.say('💤'); } };
        return;
      }
    }
    if (S.props.length && Math.random() < 0.4) {
      const game = S.props.find(p => p.type === 'toy' && p.users > 0 && p.users < 3);
      if (game && Math.random() < 0.6 * T.ball) { this.goTo(game); return; }
      const taken = S.props.filter(p => (p.type === 'bowl' || p.type === 'water') && p.users >= 1 && p.amount > 0);
      if (taken.length && Math.random() < 0.25 && !S.busy) { this.goTo(pick(taken)); return; }
      const cands = S.props.filter(p => p.type !== 'hurdle' && p.type !== 'tunnel' && p.users < (p.cap || 1) && (p.amount == null || p.amount > 0));
      if (cands.length) { this.goTo(pick(cands)); return; }
    }
    const free = c => c.state === 'idle' && !c.anim && !c.prop && !c.noCollide;
    if (!S.busy && Math.random() < 0.05 * T.scrap * S.CHAOS) {
      const o = near(this, 6, c => free(c) && !isFriend(this, c) && (isRival(this, c) || Math.random() < 0.25));
      if (o) { wrestle(this, o, false); return; }
    }
    if (Math.random() < 0.035 * T.scrap * S.CHAOS && sneak(this)) return;
    if (Math.random() < 0.03 * T.scrap * S.CHAOS) { stalk(this, near(this, 9, c => free(c) && !isFriend(this, c))); return; }
    if (Math.random() < 0.5 * T.follow) {
      const f = near(this, 14, c => isFriend(this, c) && c.state !== 'walk');
      if (f) {
        const dx = this.g.position.x - f.g.position.x, dz = this.g.position.z - f.g.position.z, d = Math.hypot(dx, dz) || 1;
        if (d > 2.6) {
          this.walkTo(f.g.position.x + dx / d * 1.8, f.g.position.z + dz / d * 1.8);
          this.onArrive = () => { if (!f.dead && free(f) && Math.random() < 0.5 * T.greet && Math.hypot(f.g.position.x - this.g.position.x, f.g.position.z - this.g.position.z) < 3) greet(this, f); };
          return;
        }
      }
    }
    const rv = near(this, 3, c => isRival(this, c));
    if (rv && Math.random() < 0.5) {
      const dx = this.g.position.x - rv.g.position.x, dz = this.g.position.z - rv.g.position.z, d = Math.hypot(dx, dz) || 1;
      this.say(pick(['hmph', '…']));
      this.walkTo(this.g.position.x + dx / d * 4, this.g.position.z + dz / d * 3);
      return;
    }
    const lively = 0.6 + 0.8 * S.ENERGY;
    const pool = [
      ['walk', 0.45 * T.walk * (1 - 0.5 * S.NIGHT) * lively],
      ['sit', 0.2 * T.sit], ['groom', 0.09], ['lickfoot', 0.03], ['lickbutt', 0.03],
      ['loaf', (0.08 + 0.1 * S.NIGHT) * T.sleep],
      ['sleep', (0.03 + 0.15 * S.NIGHT + 0.04 * clamp(1 - 2 * S.ENERGY, 0, 1)) * T.sleep],
      ['stretch', 0.02], ['twitch', 0.02], ['shake', 0.02], ['peek', 0.015], ['turn', 0.015],
      ['zoom', 0.015 * T.zoom * lively],
    ];
    let r = Math.random() * pool.reduce((a, [, w]) => a + w, 0), act = 'walk';
    for (const [a, w] of pool) { r -= w; if (r <= 0) { act = a; break; } }
    switch (act) {
      case 'walk': this.walkTo(this.g.position.x + rnd(-5, 5), this.g.position.z + rnd(-4, 4)); break;
      case 'sit': this.setState('sit'); this.timer = rnd(2, 5) * T.sit; break;
      case 'groom': this.setState('groom'); this.timer = rnd(1, 2); break;
      case 'lickfoot': this.play('lickfoot', 1.8); break;
      case 'lickbutt': this.play('lickbutt', 2.0); break;
      case 'loaf': this.setState('loaf'); this.timer = rnd(3, 6) * T.sleep; break;
      case 'sleep': this.setState('sleep'); this.timer = rnd(5, 9) * T.sleep; break;
      case 'stretch': this.play('stretch', 1.5); break;
      case 'twitch': this.play('twitch', 0.8); break;
      case 'shake': this.play('shake', 0.7); break;
      case 'peek': this.facing = -Math.PI / 2; this.timer = rnd(2, 4); this.play('peek', 2.5); break;
      case 'zoom': zoomies(this, 3); break;
      default: this.facing += Math.PI; this.timer = rnd(1, 3);
    }
  }

  remove() {
    this.dead = true;
    cancelScope(this);
    cancelScope('bubble:' + this.key);
    this.releaseProp();
    if (this.pal) { this.pal.noCollide = false; this.pal = null; }
    scene.remove(this.g);
    if (this.companionMesh) { scene.remove(this.companionMesh); this.companionMesh = null; }
    this.tag.remove?.();
    if (this.bubbleEl) this.bubbleEl.remove();
  }
}

export function removeCat(cat) {
  cat.remove();
  S.cats.delete(cat.key);
  hooks.onRosterDirty();
}

export function spawnCat(key, name, look, quiet, opts = {}) {
  if (!S.MIRROR && !opts.housePet && S.cats.size >= S.MAX_CATS) {
    let old = null;
    for (const c of S.cats.values()) {
      if (c.housePet) continue;
      if (!old || (c.visitor && !old.visitor) || (c.visitor === old.visitor && c.last < old.last)) old = c;
    }
    if (old) { old.say('bye'); removeCat(old); }
  }
  const cat = new Cat(key, name, look, opts);
  S.cats.set(key, cat);
  if (!quiet) { cat.say('hi!'); SFX('pop'); }
  hooks.onRosterDirty();
  return cat;
}

export function spawnLou() {
  let c = S.cats.get(LOU.key);
  if (!c || c.dead) {
    c = spawnCat(LOU.key, LOU.name, { ...LOU.look }, true, { housePet: true });
    c.say('hi 💕');
    S.net.send({ type: 'cat', key: LOU.key, name: LOU.name, look: c.look });
  }
  return c;
}

function canUseCosmetic(item, lvl) {
  if (S.UNLOCK_ALL) return true;
  const req = COSMETIC_LEVELS[item] || 0;
  return (lvl || 0) >= req;
}

export function handleChat(user, msg, key, away = 0, lvl = 0) {
  key = key || 'sim:' + user.toLowerCase();
  msg = msg.trim();
  if (!msg.startsWith('!')) return;
  const raw = msg.slice(1).split(/\s+/); raw.shift();
  const parts = msg.slice(1).toLowerCase().split(/\s+/);
  const cmd = parts.shift();
  let note = '';
  let cat = S.cats.get(key);
  if (cat) { cat.markActive(); if (lvl > (cat.lvl || 0)) cat.lvl = lvl; }
  if (cat && cat.afk) { cat.setAfk(false); cat.say(pick(['back!', 'o/', '👋'])); }
  const welcome = away > 20 * 3600e3;

  if (SPAWN_CMDS[cmd]) {
    const species = S.SPECIES_MODE === 'mixed' ? SPAWN_CMDS[cmd] : (SPECIES[S.SPECIES_MODE] ? S.SPECIES_MODE : 'cat');
    const look = cat ? { ...cat.look } : { species };
    if (S.SPECIES_MODE === 'mixed') look.species = species;
    const locked = [];
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p === 'eyes' && parts[i + 1]) { look.eyes = parts[++i]; continue; }
      if (p === 'spots' && parts[i + 1]) { look.spots = parts[++i]; continue; }
      if (ACCS.includes(p)) {
        if (canUseCosmetic(p, lvl)) look.acc = p === 'noacc' ? 'none' : p;
        else locked.push(`${p}(lvl ${COSMETIC_LEVELS[p]})`);
        continue;
      }
      if (COMPANIONS.includes(p)) {
        if (canUseCosmetic(p, lvl)) look.companion = p === 'nocompanion' ? 'none' : p;
        else locked.push(`${p}(lvl ${COSMETIC_LEVELS[p]})`);
        continue;
      }
      if (HATS.includes(p)) {
        if (canUseCosmetic(p, lvl)) look.hat = p;
        else locked.push(`${p}(lvl ${COSMETIC_LEVELS[p]})`);
      } else if (PATTERNS.includes(p)) look.pattern = p;
      else if (SIZES[p]) look.size = p;
      else if (parseColor(p, COLORS) != null) look.body = p;
    }
    if (!cat) {
      look.body = look.body || SPECIES[look.species].body;
      // Raid Parade 2.0: seamlessly convert an active raid visitor into this chatter's real pet
      const vis = [...S.cats.values()].find(c => c.visitor && !c.captain && !c.dead);
      let startPos = null;
      if (vis) { startPos = { x: vis.g.position.x, z: vis.g.position.z }; removeCat(vis); }
      cat = spawnCat(key, user, look, false, { lvl });
      if (startPos) cat.g.position.set(startPos.x, 0, startPos.z);
      note = 'spawned';
      crownCotd(cat);
    } else {
      cat.look = look; cat.build(); cat.jump(); note = 'updated'; hooks.onRosterDirty();
    }
    if (locked.length) { cat.say(`🔒 ${locked[0]}`); note += ' (locked: ' + locked.join(', ') + ')'; }
    S.net.send({ type: 'cat', key, name: cat.name, look: cat.look });
  } else if (!cat) {
    note = 'no cat yet — use !' + (S.SPECIES_MODE === 'mixed' ? 'cat / !dog / !fox / !bunny / !raccoon / !otter' : (SPECIES[S.SPECIES_MODE] ? S.SPECIES_MODE : 'cat'));
  } else if (cmd === 'join') {
    note = hooks.onRaceJoin(cat) || hooks.onGameJoin(cat);
  } else if (cmd === 'bap') {
    note = hooks.onBap(cat);
  } else if (cmd === 'name') {
    const n = raw.join(' ').replace(/[<>]/g, '').trim().slice(0, 20);
    cat.setName(n || user);
    S.net.send({ type: 'cat', key, name: cat.name, look: cat.look });
    note = 'named ' + cat.name;
  } else if (cmd === 'afk') { cat.setAfk(true); note = 'afk'; }
  else if (cmd === 'follow') {
    const who = (parts[0] || '').replace(/^@/, '');
    const other = who ? findCat(who) : null;
    if (!who) { cat.following = null; note = 'stopped following'; }
    else if (!other || other === cat) note = 'who? try !follow @name';
    else { cat.following = { cat: other, until: performance.now() + 60000 }; cat.say(pick(['👀', 'coming!', 'wait up'])); cat.giveUp(); cat.timer = 0.2; note = 'following ' + other.name; }
  } else if (cmd === 'lick') cat.play(pick(['lickfoot', 'lickbutt']), 1.9);
  else if (['meow', 'bark', 'woof', 'chitter', 'squeak', 'yip', 'speak'].includes(cmd)) cat.say(voice(cat, 'meow'));
  else if (cmd === 'jump') cat.jump();
  else if (cmd === 'spin') cat.spin();
  else if (cmd === 'sleep') { cat.setState('sleep'); cat.timer = 8; }
  else if (cmd === 'loaf') { cat.setState('loaf'); cat.timer = 8; }
  else if (cmd === 'wave') cat.wave();
  else if (cmd === 'zoomies') { zoomies(cat, 6); stat(cat, 'zoomies'); }
  else if (cmd === 'leave') {
    if (cat.housePet) { cat.say('i live here 💕'); note = 'house pet'; }
    else { cat.say('bye'); S.net.send({ type: 'catgone', key }); after(0.9, () => { if (!cat.dead) removeCat(cat); }, cat); }
  } else if (cmd === 'stretch') cat.play('stretch', 1.5);
  else if (cmd === 'roll') cat.play('roll', 1.2);
  else if (cmd === 'pounce') cat.play('pounce', 1.0);
  else if (cmd === 'sneak') { const who = (parts[0] || '').replace(/^@/, ''); const t = who ? findCat(who) : null; note = sneak(cat, t && t !== cat ? t : null) ? 'sneaking' : 'nobody to sneak up on'; }
  else if (cmd === 'stalk') { const who = (parts[0] || '').replace(/^@/, ''); const t = who ? findCat(who) : null; stalk(cat, t && t !== cat ? t : null); }
  else if (cmd === 'tackle' || cmd === 'fight') {
    const who = (parts[0] || '').replace(/^@/, ''); const o = findCat(who);
    if (!o || o === cat) note = 'who? try !tackle @name';
    else if (S.busy) note = 'busy';
    else { nudgeRel(cat, o, -0.08); wrestle(cat, o, false); }
  } else if (cmd === 'pull') note = hooks.onPull(cat);
  else if (cmd === 'pick') note = hooks.onPick(cat, +parts[0]);
  else if (cmd === 'help' || cmd === 'commands') {
    cat.say(pick(['!meow !jump !zoomies !sleep', '!pet @name · !sneak · !stalk', '!cat color pattern hat size', '!name !afk !follow @name', '!join for games · !bap · !level', '!fox !bunny !dog !raccoon !otter']));
    note = 'help';
  } else if (cmd === 'level') { cat.say(`level ${cat.lvl || lvl || 0} ${(cat.lvl || lvl) >= 10 ? '🌟' : (cat.lvl || lvl) >= 5 ? '⭐' : '✨'}`); note = 'level ' + (cat.lvl || lvl || 0); }
  else if (cmd === 'photo') note = hooks.onPhoto(user);
  else if (cmd === 'hiss') { cat.play('arch', 1.3); cat.say(voice(cat, 'hiss')); }
  else if (cmd === 'shake') cat.play('shake', 0.7);
  else if (cmd === 'pet' || cmd === 'boop' || cmd === 'hug') {
    const who = (parts[0] || '').replace(/^@/, ''); const other = findCat(who);
    if (!other || other === cat) note = 'who? try !pet @name';
    else {
      stat(cat, 'pets');
      cat.noCollide = other.noCollide = true; cat.pal = other;
      const side = cat.g.position.x < other.g.position.x ? -1 : 1;
      cat.walkTo(other.g.position.x + side * 1.15, other.g.position.z, 3.2);
      nudgeRel(cat, other, 0.12);
      cat.onArrive = () => {
        cat.facing = side < 0 ? 0 : Math.PI; other.facing = side < 0 ? Math.PI : 0;
        cat.play('nuzzle', 1.4); other.play('nuzzle', 1.4);
        cat.say('💕');
        after(0.3, () => { if (!other.dead) other.say('💕'); }, other);
        after(1.8, () => { cat.noCollide = other.noCollide = false; }, cat);
      };
    }
  } else note = 'unknown command';

  if (welcome && cat && !cat.dead) {
    const c = cat;
    after(1.5, () => { if (c.dead) return; c.facing = -Math.PI / 2; c.jump(); c.say(pick(['missed you 💕', 'you came back!', '🥹'])); }, c);
  }
  S.callbacks.logLine(user, msg, note);
}
