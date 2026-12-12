// Main entrypoint: URL flags, module wiring, unified frame loop with Eco Mode FPS cap,
// scheduler tick, InstancedMesh particles, collisions, constraints, and Polaroid/Gazette capture.
import { scene, camera, renderer, _lv, resize, setDepthZero, applyTimeOfDay, applyEcoMode, particles } from './scene.js';
import { S, q, PLAY, clamp, rnd } from './state.js';
import { tick as tickScheduler } from './scheduler.js';
import { bindPropPlacing, refill } from './props.js';
import { setEnv, setHoliday, rebuildZones, bindZoneDrawing, freePoint, obstaclePush, zoneDepth, ZONE_PAD, updatePosterTexture } from './rooms.js';
import { eatTreat, claimTreat, affinity } from './cat.js';
import { race, tug, endBossVac } from './games.js';
import { banner } from './games.js';
import { composePolaroid, composeGazette } from './photo.js';
import { initPlayPad } from './pad.js';
import { initUi, logLine, toast, syncRoomButtons } from './ui.js';
import { initNet } from './net.js';

// Wire shared callbacks
S.callbacks.banner = banner;
S.callbacks.logLine = logLine;
S.callbacks.toast = toast;
S.callbacks.syncRoomButtons = syncRoomButtons;
S.callbacks.updatePosterTexture = updatePosterTexture;

// Apply URL params
if (q.get('depth') === '0') setDepthZero();
if (typeof document !== 'undefined') {
  if (q.get('ui') === '0') document.body.classList.add('hidden');
  if (q.get('bg') === '0') document.body.classList.remove('demo-bg');
  if (q.get('tags') === '0') document.getElementById('labels')?.classList.add('notags');
  if (q.get('zones') === '1') document.body.classList.add('showzones');
}
if (q.get('nogo')) {
  S.zones = q.get('nogo').split(';').map(s => {
    let [x, y, w, h] = s.split(',').map(Number);
    if ([x, y, w, h].some(v => v > 1)) { x /= 100; y /= 100; w /= 100; h /= 100; }
    return { x, y, w, h };
  }).filter(r => [r.x, r.y, r.w, r.h].every(Number.isFinite));
  S.zonesLocked = true;
}

applyTimeOfDay();
applyEcoMode();
setInterval(applyTimeOfDay, 60000);
if (q.get('env')) { S.ENV_LOCKED = true; setEnv(q.get('env')); }
else if (S.VERTICAL) setEnv('none');
if (q.get('holiday')) setHoliday(q.get('holiday'));

bindPropPlacing(freePoint);
bindZoneDrawing();
initUi();
initPlayPad();
initNet();
rebuildZones();
syncRoomButtons();

// ---------- Main Frame Loop ----------
let last = typeof performance !== 'undefined' ? performance.now() : 0;
let lastRender = last;

function computeGazetteStats() {
  const list = [...S.cats.values()].filter(c => !c.dead);
  let bestPair = null, bestAff = 0.55, rivalPair = null, worstAff = -0.55;
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = affinity(list[i], list[j]);
      if (a > bestAff) { bestAff = a; bestPair = `${list[i].name} & ${list[j].name}`; }
      if (a < worstAff) { worstAff = a; rivalPair = `${list[i].name} vs ${list[j].name}`; }
    }
  }
  return { bestPair, rivalPair };
}

export function stepFrame(now) {
  const targetFps = S.TARGET_FPS || (S.ECO_MODE ? 30 : 0);
  if (targetFps > 0 && now - lastRender < (1000 / targetFps) - 1) return;
  lastRender = now;

  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  last = now;
  const t = now / 1000;

  if (typeof innerWidth !== 'undefined' && Math.abs(camera.aspect - innerWidth / Math.max(1, innerHeight)) > 1e-3) resize();

  tickScheduler(dt);

  for (const p of S.props) {
    if (p.type === 'toy') {
      p.x += p.vx * dt; p.z += p.vz * dt;
      const f = Math.pow(0.3, dt); p.vx *= f; p.vz *= f;
      if (p.x < -S.XMAX || p.x > S.XMAX) { p.vx *= -0.7; p.x = clamp(p.x, -S.XMAX, S.XMAX); }
      if (p.z < S.ZMIN || p.z > S.ZMAX) { p.vz *= -0.7; p.z = clamp(p.z, S.ZMIN, S.ZMAX); }
      p.mesh.position.set(p.x, 0, p.z);
      p.ball.rotation.z -= p.vx * dt / 0.35; p.ball.rotation.x += p.vz * dt / 0.35;
      for (const c of S.cats.values()) {
        const dx = p.x - c.g.position.x, dz = p.z - c.g.position.z, d = Math.hypot(dx, dz);
        if (d < 0.85 && d > 1e-3 && c.state === 'walk' && Math.hypot(p.vx, p.vz) < 1) { p.vx = dx / d * 3; p.vz = dz / d * 3; }
      }
    }
  }

  for (const c of S.cats.values()) c.update(dt, t);
  race.update(dt, t);

  // Soft cat-cat separation
  const arr = [...S.cats.values()], R = 1.3;
  if (!S.MIRROR) {
    for (let i = 0; i < arr.length; i++) {
      for (let j = i + 1; j < arr.length; j++) {
        const a = arr[i], b = arr[j];
        if (a.noCollide || b.noCollide) continue;
        const dx = b.g.position.x - a.g.position.x, dz = b.g.position.z - a.g.position.z, d = Math.hypot(dx, dz);
        const effR = (a.state === 'sleep' || a.state === 'loaf') && (b.state === 'sleep' || b.state === 'loaf') ? 0.95 : R;
        if (d < effR && d > 1e-4) {
          const push = Math.min((effR - d) * 0.45, (effR - d) * 6 * dt), nx = dx / d, nz = dz / d;
          a.g.position.x = clamp(a.g.position.x - nx * push, -S.XMAX, S.XMAX);
          a.g.position.z = clamp(a.g.position.z - nz * push, S.ZMIN, S.ZMAX);
          b.g.position.x = clamp(b.g.position.x + nx * push, -S.XMAX, S.XMAX);
          b.g.position.z = clamp(b.g.position.z + nz * push, S.ZMIN, S.ZMAX);
        }
      }
    }
  }

  // Unified 2-iteration constraint pass (props, room obstacles, no-go zones, bounds)
  if (!S.MIRROR) {
    for (const c of S.cats.values()) {
      if (c.onProp || c.riding || c.mirror || c.anim?.name === 'hop' || c.dead) continue;
      const sx = c.g.position.x, sz = c.g.position.z;
      let x = sx, z = sz;
      for (let it = 0; it < 2; it++) {
        for (const p of S.props) {
          if (p.type === 'toy' || p.type === 'hurdle' || p.type === 'tunnel' || c.prop === p) continue;
          const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz), rr = p.r + 0.35;
          if (d < rr && d > 1e-3) { x = p.x + dx / d * rr; z = p.z + dz / d * rr; }
        }
        if (S.obstacles.length) { const o = obstaclePush(x, z, 0.45); x = o.x; z = o.z; }
        for (const quad of S.zoneQuads) {
          const { d, e } = zoneDepth(quad, x, z);
          if (d < ZONE_PAD && e) { x += e.nx * (ZONE_PAD - d + 0.05); z += e.nz * (ZONE_PAD - d + 0.05); }
        }
        x = clamp(x, -S.XMAX, S.XMAX); z = clamp(z, S.ZMIN, S.ZMAX);
      }
      c.g.position.x = x; c.g.position.z = z;
      const pushed = Math.hypot(x - sx, z - sz);
      c.pushedT = pushed > 0.01 ? (c.pushedT || 0) + dt : Math.max(0, (c.pushedT || 0) - dt * 2);
      if (c.state === 'walk') {
        if (c.pushedT > 0.35 && !(c.slideUntil > t)) {
          c.slideDir = (c.slideDir || (Math.random() < 0.5 ? 1 : -1)) * (c.slides ? -1 : 1);
          c.slideUntil = t + 1.0; c.slides = (c.slides || 0) + 1; c.pushedT = 0;
          if (c.slides > 3) { c.slides = 0; c.giveUp(); }
        }
      } else if (!c.anim && c.pushedT > 0.6 && !c.afk) {
        c.pushedT = 0;
        const f = freePoint(c.g.position.x + rnd(-3, 3), c.g.position.z + rnd(-2, 2));
        c.walkTo(f.x, f.z);
      }
    }
  }

  for (const c of S.cats.values()) c.updateLabels();

  if (S.laser && !S.laser.userData.fixed) {
    const k = (now - S.laser.userData.t0) / 1000;
    S.laser.position.x = Math.sin(k * 1.1) * 7 + Math.sin(k * 3.7) * 1.5;
    S.laser.position.z = (S.ZMIN + S.ZMAX) / 2 + Math.cos(k * 1.7) * 4;
  }

  if (S.weather.kind && Math.random() < (S.weather.kind === 'rain' ? 0.9 : 0.5)) {
    const rain = S.weather.kind === 'rain';
    particles.spawn({
      x: rnd(-S.XMAX - 3, S.XMAX + 3), y: 10 + rnd(0, 3), z: rnd(S.ZMIN - 3, S.ZMAX + 3),
      sx: rain ? 0.05 : 0.18, sy: rain ? 0.5 : 0.18, sz: 0.05,
      color: rain ? 0x8fc7ff : 0xffffff, vy: rain ? -14 : -1.2, conf: true, rain,
    });
  }
  particles.update(dt, t);

  if (S.vac) {
    const k = (now - S.vac.t0) / 1000;
    S.vac.mesh.position.x = -S.XMAX - 2 + k * (2 * S.XMAX + 4) / 8.5;
    S.vac.mesh.rotation.y += dt * 4;
    for (const c of S.cats.values()) if (c.onProp && !c.inBox && !c.anim) c.gaze = { x: S.vac.mesh.position.x, z: S.vac.mesh.position.z, until: t + 0.5 };
    for (const c of S.cats.values()) if (c.riding) { c.g.position.x = S.vac.mesh.position.x; c.g.position.z = S.vac.mesh.position.z; c.g.position.y = 0.35; c.facing = 0; }
    for (const c of S.cats.values()) {
      const dx = c.g.position.x - S.vac.mesh.position.x, dz = c.g.position.z - S.vac.mesh.position.z, d = Math.hypot(dx, dz);
      if (d < 1.7 && d > 1e-3 && !c.onProp && !c.riding) {
        c.g.position.x = clamp(c.g.position.x + dx / d * (1.7 - d), -S.XMAX, S.XMAX);
        c.g.position.z = clamp(c.g.position.z + dz / d * (1.7 - d), S.ZMIN, S.ZMAX);
        if (c.state !== 'walk') { c.giveUp(); c.walkTo(c.g.position.x + dx / d * 3, c.g.position.z + dz / d * 3, 6); c.say('!!'); }
      }
    }
  }

  if (S.bossVac) {
    S.bossVac.t += dt;
    S.bossVac.mesh.rotation.y += dt * 2.5;
    S.bossVac.mesh.position.x = Math.sin(S.bossVac.t * 0.9) * Math.min(4, S.XMAX - 2);
    if (S.bossVac.t >= S.bossVac.endAt) endBossVac(false);
  }

  for (const tr of S.treats) {
    if (tr.position.y > 0.15) {
      tr.userData.vy -= 25 * dt;
      tr.position.y = Math.max(0.15, tr.position.y + tr.userData.vy * dt);
      tr.rotation.y += dt * 4;
      if (tr.position.y <= 0.15) {
        tr.userData.landed = t;
        const near4 = [...S.cats.values()].filter(c => !c.dead).sort((a, b) => Math.hypot(a.g.position.x - tr.position.x, a.g.position.z - tr.position.z) - Math.hypot(b.g.position.x - tr.position.x, b.g.position.z - tr.position.z)).slice(0, 4);
        for (const c of near4) { c.say(S.cats.size ? 'treat!' : '!'); claimTreat(c, tr); }
      }
    } else if (!tr.userData.gone) {
      if (t - tr.userData.landed > 60) { tr.userData.gone = true; scene.remove(tr); }
      else {
        for (const c of S.cats.values()) {
          if (!c.dead && !c.onProp && !c.anim && Math.hypot(c.g.position.x - tr.position.x, c.g.position.z - tr.position.z) < 1.1) { eatTreat(c, tr); break; }
        }
      }
    }
  }
  S.treats = S.treats.filter(tr => !tr.userData.gone);

  if (tug.on) {
    for (const c of S.cats.values()) {
      if (c.tugSide && c.pullT && now - c.pullT < 400 && c.state !== 'walk') {
        const k = (now - c.pullT) / 400;
        c.body.position.x = (c.tugSide === 'red' ? -1 : 1) * 0.6 * Math.sin(k * Math.PI);
        c.legs[0].rotation.z = c.legs[1].rotation.z = -1.2 * Math.sin(k * Math.PI);
      }
    }
  }

  for (const p of S.props) {
    if (p.label) {
      const v = _lv.set(p.x, 1.6, p.z).project(camera);
      p.label.style.setProperty('--tx', (((v.x + 1) / 2) * innerWidth).toFixed(1) + 'px');
      p.label.style.setProperty('--ty', (((1 - v.y) / 2) * innerHeight).toFixed(1) + 'px');
    }
    if (p.drop) { p.mesh.position.y = Math.max(0, p.mesh.position.y - dt * 16); if (p.mesh.position.y <= 0) p.drop = false; }
  }

  if (!S.MIRROR && S.AUTO_REFILL_MIN > 0 && now - S.lastRefill > S.AUTO_REFILL_MIN * 60000) {
    S.lastRefill = now;
    if (S.props.some(p => p.amount != null && p.amount < 3)) { refill(); toast('auto refill'); }
  }

  if (PLAY) S.callbacks.playCam(dt);

  renderer.render(scene, camera);

  if (S.photoWanted) {
    S.photoWanted = false;
    try {
      const data = S.photoKind === 'gazette' ? composeGazette(renderer, camera, computeGazetteStats()) : composePolaroid(renderer, camera);
      S.net.send({ type: 'photo', kind: S.photoKind, data, by: S.photoBy });
      toast(S.photoKind === 'gazette' ? '📰 gazette sent' : '📸 polaroid sent');
    } catch (e) { toast('photo failed: ' + e.message); }
  }
}

function frame(now) {
  stepFrame(now);
  requestAnimationFrame(frame);
}

if (typeof requestAnimationFrame === 'function') requestAnimationFrame(frame);
