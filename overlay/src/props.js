// Interactive stage props (bowl, water, toy, post, box, perch, bed, couch, counter, tree, catbed, cake,
// tower platform, café table, hurdle, tunnel) + click-to-place and remote sync.
import { THREE, scene, camera, canvas, box, mat, cylGeo, sphereGeo, darken } from './scene.js';
import { S, pick } from './state.js';

export const PROP_ANIMS = ['eat', 'drink', 'scratch', 'bat'];
export const PERCHY = ['bed', 'couch', 'counter', 'tree', 'tower', 'cafetable'];

export function propVisual(p) {
  if (p.type === 'cake') {
    const k = 0.45 + 0.55 * Math.max(0, p.amount) / 8;
    p.mesh.scale.set(k, Math.max(0.5, k), k);
  }
  if (p.fill) {
    const k = Math.max(0, p.amount) / 6;
    p.fill.visible = k > 0;
    p.fill.scale.y = Math.max(0.05, k);
    p.fill.position.y = p.fillY0 + (p.fillH * k) / 2 - p.fillH / 2;
  }
}

export function spawnProp(type, x, z, opts = {}) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  scene.add(g);
  const p = { type, mesh: g, x, z, r: 0.7, users: 0, ...opts };
  if (type === 'bowl') {
    box(g, 1.1, 0.35, 1.1, 0x8b5a3c, 0, 0.175, 0);
    box(g, 0.9, 0.1, 0.9, 0x5e3a22, 0, 0.36, 0);
    p.fill = box(g, 0.8, 0.22, 0.8, 0xc98a4b, 0, 0.5, 0);
    p.fillY0 = 0.5; p.fillH = 0.22; p.amount = 6;
  } else if (type === 'water') {
    box(g, 1.1, 0.3, 1.1, 0x6c8ed6, 0, 0.15, 0);
    box(g, 0.9, 0.1, 0.9, 0x4a6cb0, 0, 0.31, 0);
    p.fill = box(g, 0.8, 0.16, 0.8, 0x9fd0ff, 0, 0.42, 0);
    p.fillY0 = 0.42; p.fillH = 0.16; p.amount = 6;
  } else if (type === 'post') {
    box(g, 1.4, 0.25, 1.4, 0x8b5a3c, 0, 0.125, 0);
    const c = new THREE.Mesh(cylGeo(0.32, 0.32, 2.4, 8), mat(0xd8c3a5));
    c.position.y = 1.45; g.add(c);
    box(g, 1.0, 0.2, 1.0, 0x8b5a3c, 0, 2.75, 0);
    box(g, 0.7, 0.12, 0.7, 0xb9574a, 0, 2.9, 0);
    p.r = 0.75;
  } else if (type === 'box') {
    const c = 0xc9a06a, d = 0xa8824f;
    box(g, 1.7, 0.1, 1.5, d, 0, 0.05, 0);
    box(g, 1.7, 0.9, 0.1, c, 0, 0.5, -0.7);
    box(g, 1.7, 0.9, 0.1, c, 0, 0.5, 0.7);
    box(g, 0.1, 0.9, 1.5, c, -0.8, 0.5, 0);
    box(g, 0.1, 0.9, 1.5, c, 0.8, 0.5, 0);
    const flap = box(g, 0.9, 0.06, 0.6, d, 0, 0.98, 0.95);
    flap.rotation.x = 0.6;
    p.r = 0.95; p.h = 0;
  } else if (type === 'bed') {
    box(g, 4.2, 0.5, 2.8, 0x8b5a3c, 0, 0.25, 0);
    box(g, 4.0, 0.4, 2.6, 0xf1e6d6, 0, 0.7, 0);
    box(g, 1.2, 0.3, 2.2, 0xffffff, -1.3, 1.0, 0);
    box(g, 2.4, 0.25, 2.6, 0x7fa7d9, 0.7, 0.95, 0);
    box(g, 4.4, 1.4, 0.25, 0x8b5a3c, 0, 1.0, -1.45);
    p.r = 1.9; p.h = 0.9; p.cap = 2; p.sx = 1;
  } else if (type === 'couch') {
    box(g, 4.4, 0.6, 1.8, 0x7a5c8f, 0, 0.3, 0);
    box(g, 4.4, 0.5, 1.5, 0x8f6fa6, 0, 0.75, 0.1);
    box(g, 4.4, 1.3, 0.5, 0x7a5c8f, 0, 1.15, -0.75);
    box(g, 0.5, 1.1, 1.8, 0x7a5c8f, -2.2, 0.85, 0);
    box(g, 0.5, 1.1, 1.8, 0x7a5c8f, 2.2, 0.85, 0);
    p.r = 1.8; p.h = 1.0; p.cap = 2; p.sx = 1;
  } else if (type === 'counter') {
    box(g, 3.6, 1.6, 1.4, 0xf3f0ea, 0, 0.8, 0);
    box(g, 3.8, 0.15, 1.6, 0x7b6a58, 0, 1.65, 0);
    box(g, 0.9, 0.06, 0.15, 0x999999, -0.9, 0.9, 0.71);
    box(g, 0.9, 0.06, 0.15, 0x999999, 0.9, 0.9, 0.71);
    p.r = 1.6; p.h = 1.72; p.cap = 2; p.sx = 1;
  } else if (type === 'tree') {
    const tr = new THREE.Mesh(cylGeo(0.35, 0.5, 3, 8), mat(0x7a4b2a));
    tr.position.y = 1.5; g.add(tr);
    for (const [tx, ty, tz, r] of [[0, 3.6, 0, 1.6], [-1.1, 3.0, 0.4, 1.1], [1.0, 3.2, -0.5, 1.2], [0.3, 4.4, 0.6, 1.0]]) {
      const b = new THREE.Mesh(sphereGeo(r, 10, 8), mat(0x5aa14f));
      b.position.set(tx, ty, tz); g.add(b);
    }
    box(g, 2.2, 0.25, 0.5, 0x7a4b2a, 1.0, 2.2, 0.3);
    p.r = 1.3; p.h = 2.35; p.cap = 1;
  } else if (type === 'perch') {
    box(g, 0.6, 0.25, 0.6, 0x8b5a3c, 0, 0.125, 0);
    const c = new THREE.Mesh(cylGeo(0.2, 0.2, 1.5, 8), mat(0xd8c3a5));
    c.position.y = 0.9; g.add(c);
    box(g, 2.0, 0.18, 1.6, 0x8b5a3c, 0, 1.7, 0);
    box(g, 1.8, 0.08, 1.4, 0xb9574a, 0, 1.83, 0);
    p.r = 1.0; p.h = 1.87;
  } else if (type === 'tower') {
    const h = opts.h || 2.2;
    const w = opts.w || 3.4;
    const post = new THREE.Mesh(cylGeo(0.22, 0.26, h, 8), mat(0xd8c3a5));
    post.position.y = h / 2; g.add(post);
    box(g, w, 0.2, 1.7, 0x8b5a3c, 0, h, 0);
    box(g, w - 0.25, 0.1, 1.45, opts.cushion || 0xe08d68, 0, h + 0.14, 0);
    p.r = 1.2; p.h = h + 0.19; p.cap = opts.cap || 2; p.sx = 0.85;
  } else if (type === 'cafetable') {
    const leg = new THREE.Mesh(cylGeo(0.16, 0.24, 1.2, 8), mat(0x3a3238));
    leg.position.y = 0.6; g.add(leg);
    const top = new THREE.Mesh(cylGeo(1.15, 1.15, 0.14, 14), mat(0xc28f5e));
    top.position.y = 1.25; g.add(top);
    p.r = 1.1; p.h = 1.32; p.cap = 1;
  } else if (type === 'catbed') {
    const c = pick([0x8fb3ff, 0xffb3c6, 0xb5e0a0, 0xffe08a]);
    box(g, 1.3, 0.28, 1.3, darken(c, 0.8), 0, 0.14, 0);
    box(g, 1.0, 0.16, 1.0, c, 0, 0.34, 0);
    p.r = 0.7; p.h = 0.42; p.cap = 1;
  } else if (type === 'cake') {
    box(g, 1.7, 0.5, 1.7, 0xf3a6c4, 0, 0.25, 0);
    box(g, 1.75, 0.12, 1.75, 0xfff1f6, 0, 0.52, 0);
    box(g, 1.1, 0.42, 1.1, 0xfff1f6, 0, 0.78, 0);
    box(g, 1.15, 0.1, 1.15, 0xf3a6c4, 0, 1.0, 0);
    for (const [cx, cz] of [[-0.3, -0.3], [0.3, -0.3], [0, 0.3]]) {
      box(g, 0.08, 0.4, 0.08, 0xffffff, cx, 1.25, cz);
      const f = box(g, 0.14, 0.2, 0.14, 0xffb347, cx, 1.52, cz);
      f.userData.flame = true;
    }
    for (let i = 0; i < 8; i++) {
      box(g, 0.1, 0.1, 0.1, pick([0xff6b6b, 0x7fd6ff, 0xffd166, 0xb28dff]), Math.cos(i / 8 * Math.PI * 2) * 0.75, 0.6, Math.sin(i / 8 * Math.PI * 2) * 0.75);
    }
    p.r = 0.95; p.cap = 6; p.amount = 8; p.lit = true;
  } else if (type === 'toy') {
    const b = new THREE.Mesh(sphereGeo(0.35, 10, 8), mat(pick([0xff6b6b, 0xffd166, 0x7fd6ff, 0xb28dff])));
    b.position.y = 0.35; g.add(b);
    p.ball = b; p.r = 0.35; p.vx = 0; p.vz = 0;
  } else if (type === 'hurdle') {
    box(g, 0.25, 0.8, 1.5, 0xe78352, 0, 0.4, 0);
    box(g, 0.28, 0.16, 1.54, 0xffffff, 0, 0.68, 0);
    p.r = 0.5; p.temp = true;
  } else if (type === 'tunnel') {
    box(g, 2.2, 0.14, 1.8, 0xc9a06a, 0, 1.25, 0);
    box(g, 2.2, 1.25, 0.12, 0xa8824f, 0, 0.625, -0.88);
    box(g, 2.2, 1.25, 0.12, 0xa8824f, 0, 0.625, 0.88);
    p.r = 0.6; p.temp = true;
  }
  propVisual(p);
  S.props.push(p);
  return p;
}

export function removeProp(p) {
  for (const c of S.cats.values()) {
    if (c.onProp === p) c.dismountNow();
    if (c.prop === p) c.releaseProp();
  }
  scene.remove(p.mesh);
  S.props = S.props.filter(x => x !== p);
}

export function saveProps() {
  S.net.send({ type: 'props', props: S.props.filter(p => !p.env && !p.temp).map(p => ({ type: p.type, x: p.x, z: p.z })) });
}

export function clearProps() {
  for (const p of [...S.props]) if (!p.env) removeProp(p);
  saveProps();
}

export function applyRemoteProps(list) {
  for (const p of [...S.props]) if (!p.env && !p.temp) removeProp(p);
  for (const p of list || []) {
    if (['bowl', 'water', 'toy', 'post', 'box', 'perch'].includes(p.type) && Number.isFinite(+p.x) && Number.isFinite(+p.z)) {
      spawnProp(p.type, +p.x, +p.z);
    }
  }
}

export function refill() {
  for (const p of S.props) {
    if (p.amount != null) { p.amount = 6; propVisual(p); }
  }
}

export function defaultProps() {
  if (S.VERTICAL) {
    spawnProp('bowl', -3.2, 1.2);
    spawnProp('water', -1.6, 1.4);
    spawnProp('toy', 1.2, 0.5);
    spawnProp('box', 3.2, -1.2);
    return;
  }
  spawnProp('bowl', -6, 1.5);
  spawnProp('water', -4.5, 1.8);
  spawnProp('post', 7, -3);
  spawnProp('toy', 2, 0);
  spawnProp('box', -8.5, -4);
  spawnProp('perch', 3.5, -5.5);
}

export function bindPropPlacing(freePoint) {
  if (!canvas) return;
  const ray = new THREE.Raycaster();
  const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hit = new THREE.Vector3();
  canvas.addEventListener('pointerdown', e => {
    if (!S.placing) return;
    ray.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1), camera);
    if (ray.ray.intersectPlane(floor, hit)) {
      const f = freePoint(hit.x, hit.z);
      spawnProp(S.placing, f.x, f.z);
      saveProps();
    }
    S.placing = null;
    document.body.style.cursor = '';
    S.callbacks.syncRoomButtons();
  });
}
