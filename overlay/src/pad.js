// Companion page (/play): mobile pan camera, tap-to-boop, Interactive Pet Bio Card,
// button dock, !link modal, and Style Pet customizer (with Fox, Bunny, and loyalty milestones).
import { THREE, camera, canvas, fitCamera, camPan, setCamPan, PLAY_PAN, LOOK } from './scene.js';
import { S, PLAY, clamp } from './state.js';
import { COLORS, EYES, COSMETIC_LEVELS } from './species.js';
import { affinity } from './cat.js';

export function initPlayPad() {
  if (!PLAY || typeof document === 'undefined') return;
  document.title = 'Chat Cats — Play';
  document.body.classList.add('hidden', 'play');

  const cen = document.createElement('div'); cen.id = 'census'; document.body.appendChild(cen);
  const hint = document.createElement('div'); hint.id = 'playhint'; hint.textContent = 'connecting…'; document.body.appendChild(hint);

  const $ = id => document.getElementById(id);
  const ray = new THREE.Raycaster();
  const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hit = new THREE.Vector3();
  let drag = null, panHold = 0;

  canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, pan: camPan, moved: false }; });
  addEventListener('pointermove', e => {
    if (!drag || !PLAY_PAN) return;
    const dx = e.clientX - drag.x;
    if (Math.abs(dx) > 8) drag.moved = true;
    if (drag.moved) {
      const perPx = 2 * Math.tan((camera.fov / 2) * (Math.PI / 180)) * camera.aspect * camera.position.distanceTo(new THREE.Vector3(LOOK.x + camPan, LOOK.y, LOOK.z)) / innerWidth;
      setCamPan(drag.pan - dx * perPx * 0.8);
      panHold = performance.now() + 6000;
    }
  });
  addEventListener('pointerup', e => {
    const d = drag; drag = null;
    if (d && !d.moved && e.target === canvas) tapPoke(e);
  });

  S.callbacks.playCam = dt => {
    if (!PLAY_PAN) { if (camPan) { setCamPan(0); fitCamera(); } return; }
    const lim = Math.max(0, S.XMAX + 1 - 6.5 * 0.8);
    if (performance.now() > panHold && S.playFollow && !S.playFollow.dead) {
      setCamPan(camPan + (S.playFollow.g.position.x - camPan) * Math.min(1, dt * 1.5));
    }
    setCamPan(clamp(camPan, -lim, lim));
    fitCamera();
  };

  // Interactive Pet Bio Card on tap
  const bioCard = $('pet-bio-card');
  let bioTarget = null;
  function showBio(cat) {
    if (!bioCard || !cat) return;
    bioTarget = cat;
    let bestFriend = null, bestAff = 0.55, worstRival = null, worstAff = -0.55;
    for (const o of S.cats.values()) {
      if (o === cat || o.dead) continue;
      const a = affinity(cat, o);
      if (a > bestAff) { bestAff = a; bestFriend = o.name; }
      if (a < worstAff) { worstAff = a; worstRival = o.name; }
    }
    const em = { cat: '🐱', dog: '🐶', raccoon: '🦝', otter: '🦦', fox: '🦊', bunny: '🐰' };
    $('bio-name').textContent = `${em[cat.look.species] || '🐾'} ${cat.name}`;
    $('bio-meta').textContent = `Lvl ${cat.lvl || 0} · ${cat.trait} ${cat.look.species} · ${cat.state}`;
    $('bio-rels').textContent = `Bestie: ${bestFriend || '—'} · Rival: ${worstRival || '—'}`;
    bioCard.hidden = false;
  }
  $('bio-close')?.addEventListener('click', e => { e.stopPropagation(); if (bioCard) bioCard.hidden = true; bioTarget = null; });
  $('bio-pet')?.addEventListener('click', e => { e.stopPropagation(); if (bioTarget) send(`!pet @${bioTarget.name}`); });
  $('bio-follow')?.addEventListener('click', e => { e.stopPropagation(); if (bioTarget) send(`!follow @${bioTarget.name}`); });

  function tapPoke(e) {
    ray.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1), camera);
    if (!ray.ray.intersectPlane(floor, hit)) return;
    S.net.send({ type: 'poke', x: hit.x, z: hit.z });
    const labels = document.getElementById('labels');
    if (labels) {
      const r = document.createElement('div');
      r.className = 'ripple'; r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px';
      labels.appendChild(r); setTimeout(() => r.remove(), 600);
    }
    // Find nearest cat to show bio card
    let best = null, bd = 2.5;
    for (const c of S.cats.values()) {
      const d = Math.hypot(c.g.position.x - hit.x, c.g.position.z - hit.z);
      if (d < bd) { bd = d; best = c; }
    }
    if (best) showBio(best);
    else if (bioCard) bioCard.hidden = true;
  }

  // ---------- Companion Pad Controls ----------
  const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
  let myName = store.get('chatcats_user') || '';
  if (!myName) { myName = 'visitor_' + Math.floor(100 + Math.random() * 900); store.set('chatcats_user', myName); }
  let link = null;
  const myKey = () => (link ? link.key : 'web:' + myName.toLowerCase());
  const mine = () => S.cats.get(myKey());

  const nameInput = $('play-username'), modal = $('play-modal'), status = $('play-status'), linkModal = $('link-modal');
  const guestsOk = () => S.PAD_MODE >= 2;
  const canPlay = () => !!link || guestsOk();
  if (nameInput) nameInput.value = myName;
  let note = '', noteUntil = 0;

  S.callbacks.onPadMsg = m => {
    if (m.type === 'linkcode') { $('link-code').textContent = '!link ' + m.code; linkModal.hidden = false; }
    else if (m.type === 'linked') {
      link = { key: m.key, name: m.name, platform: m.platform };
      if (m.token) store.set('chatcats_link', m.token);
      linkModal.hidden = true;
      $('play-linked-name').textContent = m.name;
      note = '✓ linked to ' + m.name; noteUntil = performance.now() + 4000;
    } else if (m.type === 'padmsg') {
      note = m.text; noteUntil = performance.now() + 5000;
    }
    refresh();
  };

  const askLink = () => S.net.send({ type: 'link' });
  $('play-btn-link')?.addEventListener('click', e => { e.stopPropagation(); askLink(); });
  $('link-close')?.addEventListener('click', e => { e.stopPropagation(); linkModal.hidden = true; });
  linkModal?.addEventListener('pointerdown', e => e.stopPropagation());
  $('play-btn-unlink')?.addEventListener('click', e => {
    e.stopPropagation();
    S.net.send({ type: 'unlink', token: store.get('chatcats_link') });
    store.set('chatcats_link', '');
    link = null;
    refresh();
  });
  nameInput?.addEventListener('change', () => {
    const clean = nameInput.value.replace(/[^\w]/g, '').slice(0, 20);
    if (clean && clean !== myName) { myName = clean; store.set('chatcats_user', clean); }
    nameInput.value = myName;
    refresh();
  });

  let cooldownUntil = 0;
  S.callbacks.onPadCooldown = ms => { cooldownUntil = performance.now() + ms; };
  function send(cmd) {
    if (performance.now() < cooldownUntil) return false;
    cooldownUntil = performance.now() + 2500;
    S.net.send({ type: 'cmd', user: myName, cmd });
    return true;
  }

  function refresh() {
    const c = mine(), left = Math.max(0, Math.ceil((cooldownUntil - performance.now()) / 1000));
    document.body.classList.toggle('has-pet', !!c);
    document.body.classList.toggle('linked', !!link);
    document.body.classList.toggle('guests', guestsOk());
    if (status) {
      status.textContent = performance.now() < noteUntil ? note
        : !canPlay() ? 'link your chat account to play'
          : c ? (left ? `⏳ ${left}s` : 'your pet is in the room — tap to play')
            : 'no pet yet — style one to join!';
    }
    for (const b of document.querySelectorAll('#play-dock .dock-btn')) b.disabled = !!left;
    for (const o of S.cats.values()) o.tag.classList?.toggle?.('me', o === c);
    S.playFollow = c || null;
  }
  setInterval(refresh, 250);

  for (const b of document.querySelectorAll('#play-dock .dock-btn')) {
    b.addEventListener('click', e => {
      e.stopPropagation();
      if (!canPlay()) { askLink(); return; }
      if (!mine()) { openModal(); return; }
      if (send(b.dataset.cmd)) refresh();
    });
  }

  function openModal() {
    $('opt-species-wrap').hidden = S.SPECIES_MODE !== 'mixed';
    const c = mine();
    const myLvl = c?.lvl || 0;
    for (const b of document.querySelectorAll('#play-modal .pill-opt')) {
      const req = COSMETIC_LEVELS[b.dataset.val] || 0;
      const locked = !S.UNLOCK_ALL && req > myLvl;
      b.classList.toggle('locked-pill', locked);
      b.title = locked ? `Unlocks at loyalty level ${req}` : '';
    }
    if (c) {
      for (const [id, v] of [
        ['opt-body', c.look.body], ['opt-eyes', c.look.eyes], ['opt-pattern', c.look.pattern],
        ['opt-hat', c.look.hat || 'none'], ['opt-acc', c.look.acc || 'none'],
        ['opt-size', c.look.size || 'adult'], ['opt-species', c.look.species],
        ['opt-companion', c.look.companion || 'none'],
      ]) {
        const el = $(id);
        if (el) for (const x of el.children) x.classList.toggle('on', x.dataset.val === v);
      }
    }
    modal.hidden = false;
  }

  $('play-btn-restyle')?.addEventListener('click', e => { e.stopPropagation(); if (canPlay()) openModal(); else askLink(); });
  $('modal-close')?.addEventListener('click', e => { e.stopPropagation(); modal.hidden = true; });
  modal?.addEventListener('click', e => { if (e.target === modal) modal.hidden = true; });
  modal?.addEventListener('pointerdown', e => e.stopPropagation());

  const swatches = (id, map) => {
    const el = $(id); if (!el) return;
    const seen = new Set();
    for (const [name, hex] of Object.entries(map)) {
      if (seen.has(hex)) continue; seen.add(hex);
      const b = document.createElement('button');
      b.className = 'swatch-btn'; b.dataset.val = name; b.title = name;
      b.style.background = '#' + hex.toString(16).padStart(6, '0');
      el.appendChild(b);
    }
    el.firstChild?.classList.add('on');
  };
  swatches('opt-body', COLORS);
  swatches('opt-eyes', EYES);

  for (const g of document.querySelectorAll('#play-modal .pill-group, #play-modal .swatch-grid')) {
    g.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      for (const x of g.children) x.classList.toggle('on', x === b);
    });
  }

  $('btn-spawn-pet')?.addEventListener('click', e => {
    e.stopPropagation();
    const v = id => $(id)?.querySelector('.on')?.dataset.val;
    const species = S.SPECIES_MODE === 'mixed' ? v('opt-species') : 'cat';
    const comp = v('opt-companion');
    let cmd = `!${species} ${v('opt-body')} ${v('opt-pattern')} eyes ${v('opt-eyes')} ${v('opt-hat')} ${v('opt-size')}`;
    cmd += ' ' + (v('opt-acc') === 'none' ? 'noacc' : v('opt-acc'));
    if (comp) cmd += ' ' + (comp === 'none' ? 'nocompanion' : comp);
    cooldownUntil = 0;
    if (send(cmd)) { modal.hidden = true; if (status) status.textContent = '✨ on its way…'; }
  });
}
