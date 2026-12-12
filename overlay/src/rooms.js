// 7 rooms (none, bedroom, kitchen, living, garden, cafe, rooftop), ?layout=vertical 3-tier Cat Tower,
// seasonal holiday decor (halloween, xmas), custom wall/TV poster texture (incl. live 'cotd' TV), and 3D no-go zones.
import { THREE, scene, camera, canvas, box, decal, mat, basicMat, sphereGeo, circleGeo, darken } from './scene.js';
import { S, pick, rnd, clamp } from './state.js';
import { spawnProp, removeProp } from './props.js';

export const ENVS = ['none', 'bedroom', 'kitchen', 'living', 'garden', 'cafe', 'rooftop'];
export const CAT_H = 2.1;
export const ZONE_PAD = 0.6;

let envGroup = null;
let holidayGroup = null;
let posterMesh = null;
let posterTex = null;

export function getEnvGroup() { return envGroup; }

export function addObstacle(x, z, w, d) {
  S.obstacles.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
}

export function obstaclePush(x, z, pad) {
  let nx = 0, nz = 0, rect = null;
  for (const o of S.obstacles) {
    if (x > o.x0 - pad && x < o.x1 + pad && z > o.z0 - pad && z < o.z1 + pad) {
      const dl = x - (o.x0 - pad), dr = (o.x1 + pad) - x, dn = z - (o.z0 - pad), df = (o.z1 + pad) - z;
      const m = Math.min(dl, dr, dn, df);
      rect = o;
      if (m === dl) { x = o.x0 - pad; nx = -1; }
      else if (m === dr) { x = o.x1 + pad; nx = 1; }
      else if (m === dn) { z = o.z0 - pad; nz = -1; }
      else { z = o.z1 + pad; nz = 1; }
    }
  }
  return { x, z, nx, nz, rect };
}

function unproj(sx, sy, y) {
  const r = new THREE.Raycaster();
  r.setFromCamera(new THREE.Vector2(sx * 2 - 1, 1 - sy * 2), camera);
  const v = new THREE.Vector3();
  if (!r.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), v)) r.ray.at(200, v);
  return { x: v.x, z: v.z };
}

export function zoneDepth(quad, x, z) {
  let d = -1e9, e = null;
  for (const ed of quad.edges) {
    const k = (x - ed.a.x) * ed.nx + (z - ed.a.z) * ed.nz;
    if (k > d) { d = k; e = ed; }
  }
  return { d, e };
}

export function freePoint(x, z) {
  x = clamp(x, -S.XMAX, S.XMAX);
  z = clamp(z, S.ZMIN, S.ZMAX);
  if (S.obstacles.length) {
    const o = obstaclePush(x, z, 0.7);
    x = clamp(o.x, -S.XMAX, S.XMAX);
    z = clamp(o.z, S.ZMIN, S.ZMAX);
  }
  for (let k = 0; k < 3 && S.zoneQuads.length; k++) {
    for (const quad of S.zoneQuads) {
      const { d, e } = zoneDepth(quad, x, z);
      if (d < ZONE_PAD) {
        x = clamp(x + e.nx * (ZONE_PAD - d + 0.05), -S.XMAX, S.XMAX);
        z = clamp(z + e.nz * (ZONE_PAD - d + 0.05), S.ZMIN, S.ZMAX);
      }
    }
  }
  return { x, z };
}

export function drawZones() {
  const zonesEl = typeof document !== 'undefined' ? document.getElementById('zones') : null;
  if (!zonesEl) return;
  zonesEl.innerHTML = '';
  for (const r of S.zones) {
    const d = document.createElement('div');
    d.className = 'zone';
    Object.assign(d.style, { left: r.x * 100 + '%', top: r.y * 100 + '%', width: r.w * 100 + '%', height: r.h * 100 + '%' });
    zonesEl.appendChild(d);
  }
}

export function rebuildZones() {
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  S.zoneQuads = [];
  for (const r of S.zones) {
    const pts = [unproj(r.x, r.y, 0), unproj(r.x + r.w, r.y, 0), unproj(r.x + r.w, r.y + r.h, CAT_H), unproj(r.x, r.y + r.h, CAT_H)];
    const cx = pts.reduce((s, p) => s + p.x, 0) / 4, cz = pts.reduce((s, p) => s + p.z, 0) / 4;
    const edges = [];
    for (let i = 0; i < 4; i++) {
      const a = pts[i], b = pts[(i + 1) % 4];
      if ((a.x > S.XMAX && b.x > S.XMAX) || (a.x < -S.XMAX && b.x < -S.XMAX) || (a.z > S.ZMAX && b.z > S.ZMAX) || (a.z < S.ZMIN && b.z < S.ZMIN)) continue;
      let nx = b.z - a.z, nz = -(b.x - a.x);
      const l = Math.hypot(nx, nz) || 1;
      nx /= l; nz /= l;
      if ((cx - a.x) * nx + (cz - a.z) * nz > 0) { nx = -nx; nz = -nz; }
      edges.push({ a, nx, nz });
    }
    if (edges.length) S.zoneQuads.push({ pts, edges });
  }
  drawZones();
}

export function saveZones() {
  if (!S.zonesLocked) S.net.send({ type: 'zones', zones: S.zones });
}

// ---------- Custom Wall Poster / Live 'cotd' TV Texture ----------
export function updatePosterTexture() {
  if (!posterMesh || typeof document === 'undefined') return;
  const u = (S.POSTER_URL || '').trim();
  if (!u) return;
  if (posterTex) { try { posterTex.dispose(); } catch {} posterTex = null; }
  if (u.toLowerCase() === 'cotd') {
    const cv = document.createElement('canvas');
    cv.width = 320; cv.height = 192;
    const ctx = cv.getContext?.('2d');
    if (!ctx) return;
    ctx.fillStyle = '#241e38';
    ctx.fillRect(0, 0, 320, 192);
    ctx.fillStyle = '#ffd166';
    ctx.font = '900 18px Nunito, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('✨ CAT OF THE DAY ✨', 160, 40);
    const cotd = S.cotdKey ? S.cats.get(S.cotdKey) : null;
    ctx.fillStyle = '#fffaf4';
    ctx.font = '800 28px Nunito, sans-serif';
    ctx.fillText(cotd ? cotd.name : S.CHANNEL_NAME, 160, 96);
    ctx.fillStyle = '#a89fc4';
    ctx.font = '700 15px Nunito, sans-serif';
    ctx.fillText(`${S.cats.size} pets hanging out`, 160, 146);
    posterTex = new THREE.CanvasTexture(cv);
    posterMesh.material = new THREE.MeshBasicMaterial({ map: posterTex });
    return;
  }
  if (/^(https?:\/\/|data:image\/)/i.test(u)) {
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    loader.load(u, tex => {
      posterTex = tex;
      if (posterMesh) posterMesh.material = new THREE.MeshBasicMaterial({ map: tex });
    }, undefined, () => {});
  }
}

export function setHoliday(kind) {
  if (!['none', 'halloween', 'xmas'].includes(kind)) kind = 'none';
  S.HOLIDAY_KIND = kind;
  if (holidayGroup) { scene.remove(holidayGroup); holidayGroup = null; }
  for (const p of [...S.props]) if (p.holiday) removeProp(p);
  S.obstacles = S.obstacles.filter(o => !o.holiday);
  if (kind === 'none') { S.callbacks.syncRoomButtons(); return; }
  const dz = S.ZMIN + 7;
  const g = holidayGroup = new THREE.Group();
  scene.add(g);
  if (kind === 'halloween') {
    const spots = S.VERTICAL ? [[-4.2, -3.5, 0.55], [4.2, -3.5, 0.55]] : [[-9.5, -5.5 + dz * 0.7, 0.7], [-8.3, -6.2 + dz * 0.7, 0.5], [9.8, -6 + dz * 0.7, 0.65]];
    for (const [x, z, r] of spots) {
      const pk = new THREE.Mesh(sphereGeo(r, 10, 8), mat(0xf28c38));
      pk.position.set(x, r * 0.85, z); pk.scale.y = 0.8; g.add(pk);
      box(g, 0.16, 0.3, 0.16, 0x3f6b2f, x, r * 1.5, z);
      box(g, 0.14, 0.14, 0.06, 0xffe066, x - r * 0.32, r * 0.95, z + r * 0.88);
      box(g, 0.14, 0.14, 0.06, 0xffe066, x + r * 0.32, r * 0.95, z + r * 0.88);
      box(g, 0.36, 0.08, 0.06, 0xffe066, x, r * 0.62, z + r * 0.92);
      addObstacle(x, z, r * 2, r * 2);
      S.obstacles[S.obstacles.length - 1].holiday = true;
    }
    if (envGroup && S.ENV_NAME !== 'garden' && S.ENV_NAME !== 'rooftop') {
      for (let i = 0; i < 5; i++) {
        const gx = -8 + i * 4, gy = 7.4 + Math.sin(i * 1.3) * 0.5, gz = S.ZMIN - 3.15;
        box(g, 0.5, 0.55, 0.08, 0xffffff, gx, gy, gz);
        box(g, 0.38, 0.22, 0.08, 0xffffff, gx, gy + 0.36, gz);
        for (const sx of [-0.18, 0, 0.18]) box(g, 0.12, 0.14, 0.08, 0xffffff, gx + sx, gy - 0.32, gz);
        decal(g, 0.08, 0.1, 0x222222, gx - 0.1, gy + 0.12, gz + 0.04, 'pz');
        decal(g, 0.08, 0.1, 0x222222, gx + 0.1, gy + 0.12, gz + 0.04, 'pz');
      }
    }
  }
  if (kind === 'xmas') {
    const tx = S.VERTICAL ? 3.8 : (S.ENV_NAME === 'garden' ? -8.5 : 8.5);
    const tz = S.VERTICAL ? -3.4 : (-5.5 + dz * 0.7);
    const p = spawnProp('tree', tx, tz);
    p.holiday = true; p.xmas = true; p.ornaments = [];
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * Math.PI * 2, y = 2.4 + Math.sin(i * 1.7) * 0.9, r = 1.0 + Math.cos(i * 2.1) * 0.25;
      const o = new THREE.Mesh(sphereGeo(0.16, 8, 6), mat(pick([0xff4d4d, 0xffd23f, 0x4d8bff, 0xff7bd1])));
      o.position.set(tx + Math.cos(a) * r, y, tz + Math.sin(a) * r);
      g.add(o); p.ornaments.push(o);
    }
    box(g, 0.3, 0.5, 0.3, 0xffd23f, tx, 5.4, tz);
    for (let i = 0; i < 8; i++) {
      box(g, 0.9, 0.5, 0.7, pick([0xff4d4d, 0x4d8bff, 0x3fbf6f]), tx - 2.0 + i * 0.55 - (i % 2 ? 0.3 : 0), 0.25, tz - 1.3 + (i % 3) * 0.4);
    }
    if (envGroup && S.ENV_NAME !== 'garden' && S.ENV_NAME !== 'rooftop') {
      for (let x = -12; x <= 12; x += 1.5) {
        box(g, 1.2, 0.16, 0.12, x % 3 === 0 ? 0xd6283c : 0x3fbf6f, x, 8.6 - Math.abs(x) * 0.06, S.ZMIN - 3.2);
      }
    }
  }
  S.callbacks.syncRoomButtons();
}

function buildVerticalCatTower() {
  // 3-tier staggered Cat Tower perches for 9:16 TikTok / Shorts vertical streams
  const t1 = spawnProp('tower', -2.4, -2.5, { h: 1.9, w: 3.4, cap: 2, cushion: 0xe89aa8 }); t1.env = true;
  const t2 = spawnProp('tower', 2.4, -2.9, { h: 3.7, w: 3.4, cap: 2, cushion: 0x7fa7d9 }); t2.env = true;
  const t3 = spawnProp('tower', 0, -3.4, { h: 5.5, w: 3.8, cap: 2, cushion: 0xffd166 }); t3.env = true;
}

export function setEnv(name) {
  if (!ENVS.includes(name)) name = 'none';
  if (name === S.ENV_NAME && (envGroup || name === 'none')) { S.callbacks.syncRoomButtons(); return; }
  S.ENV_NAME = name;
  posterMesh = null;
  if (envGroup) { scene.remove(envGroup); envGroup = null; }
  for (const p of [...S.props]) if (p.env) removeProp(p);
  S.obstacles = [];
  if (typeof document !== 'undefined') document.body?.classList?.toggle('env', name !== 'none');

  if (S.VERTICAL) buildVerticalCatTower();

  if (name === 'none') {
    if (S.HOLIDAY_KIND !== 'none') setHoliday(S.HOLIDAY_KIND);
    S.callbacks.syncRoomButtons();
    return;
  }

  const g = envGroup = new THREE.Group();
  scene.add(g);
  const dz = S.ZMIN + 7;
  const W = S.XMAX + 4.5, ZB = S.ZMIN - 3.5, ZF = S.ZMAX + 40, H = 28;
  const walls = c => {
    box(g, 2 * W, H, 0.3, c, 0, H / 2, ZB);
    box(g, 0.3, H, ZF - ZB, darken(c, 0.88), -W, H / 2, (ZB + ZF) / 2);
    box(g, 0.3, H, ZF - ZB, darken(c, 0.88), W, H / 2, (ZB + ZF) / 2);
    box(g, 2 * W, 0.28, 0.06, darken(c, 0.7), 0, 0.14, ZB + 0.18);
    box(g, 0.06, 0.28, ZF - ZB, darken(c, 0.7), -W + 0.18, 0.14, (ZB + ZF) / 2);
    box(g, 0.06, 0.28, ZF - ZB, darken(c, 0.7), W - 0.18, 0.14, (ZB + ZF) / 2);
  };
  const floor = c => box(g, 2 * W, 0.2, ZF - ZB, c, 0, -0.1, (ZB + ZF) / 2);
  const win = (x, y = 5.2, sky = 0x9fd8ff) => {
    box(g, 3.4, 2.8, 0.08, sky, x, y, ZB + 0.22);
    decal(g, 0.95, 0.26, 0xffffff, x + 0.72, y + 0.62, ZB + 0.26, 'pz');
    decal(g, 0.55, 0.22, 0xffffff, x + 0.68, y + 0.80, ZB + 0.26, 'pz');
    box(g, 3.8, 0.22, 0.2, 0xffffff, x, y + 1.5, ZB + 0.32);
    box(g, 3.9, 0.24, 0.28, 0xffffff, x, y - 1.5, ZB + 0.34);
    box(g, 0.22, 3.2, 0.2, 0xffffff, x - 1.8, y, ZB + 0.32);
    box(g, 0.22, 3.2, 0.2, 0xffffff, x + 1.8, y, ZB + 0.32);
    box(g, 0.14, 2.8, 0.12, 0xffffff, x, y, ZB + 0.31);
    box(g, 3.4, 0.14, 0.12, 0xffffff, x, y, ZB + 0.31);
  };
  const furn = (type, x, z, opts) => { const p = spawnProp(type, x, z, opts); p.env = true; return p; };
  const solid = (w, h, d, c, x, y, z) => { addObstacle(x, z, w, d); return box(g, w, h, d, c, x, y, z); };

  if (name === 'bedroom') {
    floor(0xb59a7f); walls(0xcdb6da); win(4.5);
    decal(g, 7.5, 4.6, 0xd9788a, -2.5, 0.0, -1 + dz * 0.3, 'py');
    decal(g, 6.5, 3.8, 0xe89aa8, -2.5, 0.012, -1 + dz * 0.3, 'py');
    if (!S.VERTICAL) furn('bed', -7, -6.2 + dz);
    solid(1.3, 1.2, 1.3, 0x8b5a3c, -2.6, 0.6, -8.6 + dz);
    box(g, 0.15, 0.9, 0.15, 0x333333, -2.6, 1.65, -8.6 + dz);
    box(g, 1.0, 0.7, 1.0, 0xffe9a8, -2.6, 2.4, -8.6 + dz);
    box(g, 2.8, 3.4, 0.1, 0x8b5a3c, -9.5, 5.2, ZB + 0.22);
    posterMesh = box(g, 2.4, 3.0, 0.06, 0xfff6ea, -9.5, 5.2, ZB + 0.28);
    decal(g, 1.6, 1.2, 0xf28c38, -9.5, 5.4, ZB + 0.31, 'pz');
    decal(g, 1.1, 0.35, 0x2b2b33, -9.5, 4.45, ZB + 0.31, 'pz');
    solid(2.2, 2.0, 1.2, 0x8b5a3c, 10, 1.0, -8.5 + dz);
    decal(g, 1.8, 0.45, 0x7a4b2a, 10, 1.45, -7.9 + dz, 'pz');
    decal(g, 1.8, 0.45, 0x7a4b2a, 10, 0.75, -7.9 + dz, 'pz');
    box(g, 0.64, 0.48, 0.64, 0xc9764b, 10, 2.24, -8.5 + dz);
    const pf = new THREE.Mesh(sphereGeo(0.52, 10, 8), mat(0x5aa14f)); pf.position.set(10, 2.72, -8.5 + dz); g.add(pf);
    const pf2 = new THREE.Mesh(sphereGeo(0.36, 8, 6), mat(0x6db85f)); pf2.position.set(10.22, 2.88, -8.35 + dz); g.add(pf2);
  }
  if (name === 'kitchen') {
    floor(0xe6e0d3);
    for (let i = -4; i <= 4; i++) for (let j = -3; j <= 6; j++) if ((i + j) % 2 === 0) decal(g, 3.9, 2.9, 0xd6cfc0, i * 4, 0.0, j * 3 - 2, 'py');
    walls(0xf3e7c6); win(-1);
    solid(2.4, 5.2, 1.4, 0xdde3e8, 10.5, 2.6, -9.0 + dz);
    box(g, 0.15, 1.2, 0.15, 0x8a8f96, 9.5, 3.4, -8.2 + dz);
    box(g, 2.4, 0.1, 1.4, 0xb8c0c8, 10.5, 3.6, -9.0 + dz);
    if (!S.VERTICAL) { furn('counter', -8, -8.6 + dz); furn('counter', -4.2, -8.6 + dz); }
    box(g, 2.3, 0.06, 1.15, 0xc8d0d8, -8, 1.755, -8.6 + dz);
    decal(g, 2.0, 0.9, 0x9fd0ff, -8, 1.785, -8.6 + dz, 'py');
    box(g, 0.12, 0.45, 0.12, 0x9aa2aa, -8, 1.98, -9.05 + dz);
    box(g, 0.12, 0.12, 0.34, 0x9aa2aa, -8, 2.18, -8.9 + dz);
    solid(3.4, 1.6, 1.4, 0xd8d8d8, 3.5, 0.8, -8.6 + dz);
    for (const [x, z] of [[-0.8, -0.35], [0.8, -0.35], [-0.8, 0.35], [0.8, 0.35]]) box(g, 0.7, 0.06, 0.7, 0x222222, 3.5 + x, 1.64, -8.6 + dz + z);
    box(g, 3.4, 0.9, 0.15, 0xc9c9c9, 3.5, 2.05, -9.25 + dz);
    solid(3, 1.3, 2, 0x8b5a3c, 7, 0.65, -1.5 + dz * 0.3);
    box(g, 3.2, 0.12, 2.2, 0xa0693f, 7, 1.36, -1.5 + dz * 0.3);
  }
  if (name === 'living') {
    floor(0xa78b6a); walls(0xd8e2c4); win(0.5);
    decal(g, 8, 5, 0x7a9bd1, -1, 0.0, -1.5 + dz * 0.3, 'py');
    if (!S.VERTICAL) furn('couch', -6.5, -6.5 + dz);
    solid(3.2, 0.5, 1.6, 0x8b5a3c, -6.5, 0.25, -2.8 + dz * 0.5);
    box(g, 3.4, 0.1, 1.8, 0xa0693f, -6.5, 0.55, -2.8 + dz * 0.5);
    solid(3.6, 0.9, 1.2, 0x3a3a3a, 5.5, 0.45, -9.0 + dz);
    box(g, 3.4, 2.0, 0.2, 0x111111, 5.5, 2.1, -9.0 + dz);
    posterMesh = box(g, 3.0, 1.7, 0.05, 0x2a4a6a, 5.5, 2.1, -8.86 + dz);
    solid(2.4, 5.0, 0.12, 0x7a4b2a, 11, 2.5, -9.44 + dz);
    box(g, 0.12, 5.0, 1.0, 0x8b5a3c, 9.86, 2.5, -9.0 + dz);
    box(g, 0.12, 5.0, 1.0, 0x8b5a3c, 12.14, 2.5, -9.0 + dz);
    box(g, 2.4, 0.12, 1.0, 0x8b5a3c, 11, 4.96, -9.0 + dz);
    addObstacle(11, -9.0 + dz, 2.4, 1.0);
    for (let i = 0; i < 4; i++) {
      const sy = 0.22 + i * 1.16;
      box(g, 2.2, 0.08, 0.92, 0xa0693f, 11, sy, -9.0 + dz);
      for (let k = 0; k < 5; k++) {
        const bh = 0.72 + ((i + k) % 3) * 0.08;
        box(g, 0.3, bh, 0.68, pick([0xff6b6b, 0xffd166, 0x7fd6ff, 0xb28dff, 0x9fd6b5]), 10.1 + k * 0.42, sy + 0.04 + bh / 2, -8.95 + dz);
      }
    }
    solid(1.0, 0.9, 1.0, 0xc9764b, -11, 0.45, -8.5 + dz);
    box(g, 0.16, 0.65, 0.16, 0x6b4423, -11, 1.15, -8.5 + dz);
    const pl = new THREE.Mesh(sphereGeo(1.05, 10, 8), mat(0x5aa14f)); pl.position.set(-11, 1.95, -8.5 + dz); g.add(pl);
  }
  if (name === 'garden') {
    box(g, 180, 0.2, ZF - ZB + 10, 0x6fae5a, 0, -0.1, (ZB + ZF) / 2);
    box(g, 180, 36, 0.3, 0x9fd3ff, 0, 18, ZB);
    for (const [hx, hy, hz, hw, hh, hc] of [[-24, 2.0, ZB + 0.35, 28, 4.0, 0x68a855], [0, 1.6, ZB + 0.4, 30, 3.2, 0x5f9d4c], [24, 2.2, ZB + 0.35, 28, 4.4, 0x68a855]]) {
      box(g, hw, hh, 0.4, hc, hx, hy, hz);
    }
    const sunM = new THREE.Mesh(circleGeo(1.4, 24), basicMat(0xffe27a)); sunM.position.set(-9, 8, ZB + 0.55); g.add(sunM);
    for (let x = -48; x <= 48; x += 2.4) box(g, 0.3, 1.8, 0.3, 0xc9a06a, x, 0.9, ZB + 0.6);
    box(g, 98, 0.25, 0.15, 0xc9a06a, 0, 1.3, ZB + 0.6);
    box(g, 98, 0.25, 0.15, 0xc9a06a, 0, 0.6, ZB + 0.6);
    for (let i = 0; i < 18; i++) {
      const x = rnd(-W + 1, W - 1), z = rnd(ZB + 1, ZB + 2.2);
      box(g, 0.08, 0.5, 0.08, 0x3f9b3f, x, 0.25, z);
      box(g, 0.3, 0.25, 0.3, pick([0xff6b6b, 0xffd166, 0xff9ecf, 0xffffff]), x, 0.55, z);
    }
    if (!S.VERTICAL) furn('tree', 8.5, -6 + dz);
    solid(1.6, 0.35, 1.6, 0x8a8f96, -8, 0.17, -7.5 + dz * 0.8);
    solid(1.2, 0.3, 1.2, 0x9aa0a8, -6.3, 0.15, -8.2 + dz * 0.8);
  }
  if (name === 'cafe') {
    floor(0x9a7554); walls(0xf2e4cf); win(2.0, 5.2, 0x86b9d9);
    decal(g, 9, 4.8, 0x6f8c7a, 0, 0.0, -1.2 + dz * 0.3, 'py');
    // Espresso bar counter + machine
    if (!S.VERTICAL) furn('counter', -7.2, -8.2 + dz);
    box(g, 1.4, 1.1, 0.9, 0x3a3238, -8.2, 2.25, -8.4 + dz);
    box(g, 0.9, 0.25, 0.3, 0xc9c9c9, -8.2, 2.15, -7.9 + dz);
    // Chalkboard menu / poster frame
    box(g, 3.6, 2.4, 0.1, 0x6b4423, -6.8, 5.4, ZB + 0.22);
    posterMesh = box(g, 3.2, 2.0, 0.06, 0x26332c, -6.8, 5.4, ZB + 0.28);
    decal(g, 2.2, 0.18, 0xf5efe6, -6.8, 5.95, ZB + 0.31, 'pz');
    decal(g, 1.8, 0.14, 0xffd166, -6.8, 5.45, ZB + 0.31, 'pz');
    decal(g, 2.0, 0.14, 0xf5efe6, -6.8, 4.95, ZB + 0.31, 'pz');
    // Round café tables & multi-tier cat tree
    if (!S.VERTICAL) {
      furn('cafetable', 6.8, -4.5 + dz * 0.5);
      furn('tower', 9.2, -7.2 + dz, { h: 2.4, w: 2.6, cap: 2, cushion: 0xd98a5b });
    }
    // Warm pendant lights
    for (const lx of [-6, 0, 6]) {
      box(g, 0.06, 2.4, 0.06, 0x2b2b33, lx, 9.2, ZB + 2.5);
      box(g, 0.85, 0.45, 0.85, 0xffdfa0, lx, 7.9, ZB + 2.5);
    }
  }
  if (name === 'rooftop') {
    // Lo-fi twilight balcony for study / coding / pomodoro streams
    box(g, 180, 0.2, ZF - ZB + 10, 0x5c5b6e, 0, -0.1, (ZB + ZF) / 2);
    for (let i = -4; i <= 4; i++) for (let j = -3; j <= 4; j++) if ((i + j) % 2 === 0) decal(g, 3.6, 2.8, 0x504f61, i * 3.8, 0.0, j * 3 - 2, 'py');
    box(g, 180, 36, 0.3, 0x2a2548, 0, 18, ZB);
    // Twilight moon & stars
    const moon = new THREE.Mesh(circleGeo(1.3, 24), basicMat(0xfff1c9)); moon.position.set(8.5, 8.2, ZB + 0.45); g.add(moon);
    for (const [sx, sy] of [[-12, 9], [-7, 7.8], [-2, 9.4], [3, 8.6], [12, 9.2], [-15, 7.4]]) {
      box(g, 0.16, 0.16, 0.05, 0xfff4d4, sx, sy, ZB + 0.4);
    }
    // City skyline silhouettes + glowing windows
    for (const [bx, bw, bh] of [[-15, 4.2, 6.5], [-10, 3.6, 8.2], [-5, 4.6, 5.8], [0.5, 3.8, 7.6], [6, 4.4, 6.2], [11.5, 4.0, 8.0], [16, 3.8, 5.5]]) {
      box(g, bw, bh, 0.4, 0x1a1730, bx, bh / 2, ZB + 0.55);
      for (let wy = 1.6; wy < bh - 0.8; wy += 1.2) {
        box(g, 0.42, 0.5, 0.08, 0xffd782, bx - bw * 0.22, wy, ZB + 0.78);
        box(g, 0.42, 0.5, 0.08, 0x9fd0ff, bx + bw * 0.22, wy, ZB + 0.78);
      }
    }
    // Brick parapet wall + warm string lights
    box(g, 2 * W, 1.35, 0.5, 0x7a4f4a, 0, 0.675, ZB + 1.4);
    box(g, 2 * W, 0.16, 0.62, 0x9b8e8a, 0, 1.42, ZB + 1.4);
    for (let x = -11; x <= 11; x += 2.2) {
      box(g, 0.22, 0.22, 0.22, 0xffe49e, x, 7.2 - Math.abs(x) * 0.08, ZB + 1.8);
    }
    if (!S.VERTICAL) {
      furn('tower', -7.8, -6.2 + dz, { h: 1.7, w: 2.8, cap: 2, cushion: 0x8ea6c8 }); // AC unit perch
      furn('couch', 6.2, -6.4 + dz);
    }
    solid(1.2, 0.9, 1.2, 0xc9764b, -10.5, 0.45, -7.2 + dz);
    const bush = new THREE.Mesh(sphereGeo(0.95, 10, 8), mat(0x4b8751)); bush.position.set(-10.5, 1.55, -7.2 + dz); g.add(bush);
  }

  updatePosterTexture();
  if (S.HOLIDAY_KIND !== 'none') setHoliday(S.HOLIDAY_KIND);
  S.callbacks.syncRoomButtons();
}

export function bindZoneDrawing() {
  if (!canvas) return;
  const zonesEl = document.getElementById('zones');
  let drag = null;
  const dragRect = e => {
    const x1 = clamp(e.clientX / innerWidth, 0, 1), y1 = clamp(e.clientY / innerHeight, 0, 1);
    const r3 = v => Math.round(v * 1000) / 1000;
    return { x: r3(Math.min(drag.x0, x1)), y: r3(Math.min(drag.y0, y1)), w: r3(Math.abs(x1 - drag.x0)), h: r3(Math.abs(y1 - drag.y0)) };
  };
  canvas.addEventListener('pointerdown', e => {
    if (!S.drawing) return;
    drag = { x0: e.clientX / innerWidth, y0: e.clientY / innerHeight, el: document.createElement('div') };
    drag.el.className = 'zone tmp';
    zonesEl?.appendChild(drag.el);
  });
  addEventListener('pointermove', e => {
    if (!drag) return;
    const r = dragRect(e);
    Object.assign(drag.el.style, { left: r.x * 100 + '%', top: r.y * 100 + '%', width: r.w * 100 + '%', height: r.h * 100 + '%' });
  });
  addEventListener('pointerup', e => {
    if (!drag) return;
    const r = dragRect(e);
    drag.el.remove(); drag = null; S.drawing = false;
    document.body.style.cursor = '';
    S.callbacks.syncRoomButtons();
    if (r.w > 0.01 && r.h > 0.01) { S.zones.push(r); rebuildZones(); saveZones(); }
  });
  addEventListener('resize', rebuildZones);
}
