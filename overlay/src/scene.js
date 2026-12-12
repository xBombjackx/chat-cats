// Three.js r187 ESM scene, lighting (calibrated to r128 legacy Lambertian palette), camera framing,
// flyweight geometry/material caches, and InstancedMesh ParticlePool (rain, snow, confetti, fish, ornaments).
import * as THREE from '../vendor/three.module.js';
import { S, q, PLAY, VERTICAL, clamp } from './state.js';

// Keep legacy sRGB hex palette & Lambertian brightness identical to r128.
THREE.ColorManagement.enabled = false;
const LIGHT_SCALE = Math.PI;

export { THREE };

export const canvas = typeof document !== 'undefined' ? document.getElementById('c') : null;
const isHeadlessNode = typeof window === 'undefined' || !canvas || typeof canvas.getContext !== 'function';

export const renderer = isHeadlessNode
  ? {
      domElement: { width: 1280, height: 720, toDataURL: () => 'data:image/jpeg;base64,' },
      info: { render: { calls: 0 } },
      setPixelRatio() {},
      setClearColor() {},
      setSize() {},
      render() {},
    }
  : (() => {
      const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
      r.outputColorSpace = THREE.LinearSRGBColorSpace;
      r.setPixelRatio(S.ECO_MODE ? 1 : Math.min(window.devicePixelRatio || 1, 2));
      r.setClearColor(0x000000, 0);
      return r;
    })();

export const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 400);

export let CAM0 = VERTICAL ? { x: 0, y: 11.5, z: 26 } : { x: 0, y: 10.5, z: 31 };
export let LOOK = VERTICAL ? { x: 0, y: 2.8, z: -1.2 } : { x: 0, y: 0.4, z: -2.5 };
const ZOOM = Math.max(0.5, Math.min(2.5, +q.get('zoom') || 1));

export let camPan = 0;
export let camK = 1;
export let PLAY_PAN = false;

export function setCamPan(v) { camPan = v; }
export function setDepthZero() {
  if (VERTICAL) return;
  S.ZMIN = -1.6;
  S.ZMAX = 1.8;
  CAM0 = { x: 0, y: 5.5, z: 24 };
  LOOK = { x: 0, y: 0.8, z: 0 };
  fitCamera();
}

export function fitCamera() {
  const w = typeof innerWidth !== 'undefined' ? innerWidth : 1600;
  const h = typeof innerHeight !== 'undefined' ? innerHeight : 900;
  const aspect = w / Math.max(1, h);
  const half = Math.tan((camera.fov / 2) * (Math.PI / 180)) * aspect;
  const d0 = Math.hypot(CAM0.x - LOOK.x, CAM0.y - LOOK.y, CAM0.z - LOOK.z);
  const span = VERTICAL ? (S.XMAX + 1.4) : (S.XMAX + 2.5);
  let k = Math.max(1, span / Math.max(0.05, half) / Math.max(1, d0 - 6)) * ZOOM;
  if (PLAY_PAN) k = Math.min(k, Math.max(1, 6.5 / Math.max(0.05, half) / Math.max(1, d0 - 6)));
  camera.position.set(
    LOOK.x + camPan + (CAM0.x - LOOK.x) * k,
    LOOK.y + (CAM0.y - LOOK.y) * k,
    LOOK.z + (CAM0.z - LOOK.z) * k,
  );
  camera.lookAt(LOOK.x + camPan, LOOK.y, LOOK.z);
  camK = k;
}

export const hemi = new THREE.HemisphereLight(0xfff4e0, 0x6b5a7a, 0.9 * LIGHT_SCALE);
scene.add(hemi);
export const sun = new THREE.DirectionalLight(0xffffff, 0.8 * LIGHT_SCALE);
sun.position.set(5, 10, 6);
scene.add(sun);

export function applyTimeOfDay() {
  const h = q.get('time') != null ? +q.get('time') : (new Date().getHours() + new Date().getMinutes() / 60);
  S.NIGHT = !S.DAYNIGHT ? 0 : h >= 22 || h < 6 ? 1 : h >= 20 ? (h - 20) / 2 : h < 7.5 ? 1 - (h - 6) / 1.5 : 0;
  hemi.intensity = (0.9 - 0.55 * S.NIGHT) * LIGHT_SCALE;
  sun.intensity = (0.8 - 0.55 * S.NIGHT) * LIGHT_SCALE;
  hemi.color.setHex(S.NIGHT > 0.5 ? 0xb9c6ff : 0xfff4e0);
  sun.color.setHex(S.NIGHT > 0.5 ? 0x9fb3ff : 0xffffff);
  if (typeof document !== 'undefined') document.body?.classList?.toggle('night', S.NIGHT > 0.5);
}

export function applyEcoMode() {
  if (isHeadlessNode) return;
  renderer.setPixelRatio(S.ECO_MODE ? 1 : Math.min(window.devicePixelRatio || 1, 2));
}

export function resize() {
  const w = typeof innerWidth !== 'undefined' ? innerWidth : 1600;
  const h = typeof innerHeight !== 'undefined' ? innerHeight : 900;
  PLAY_PAN = PLAY && w / Math.max(1, h) < 1.2;
  renderer.setSize(w, h, false);
  camera.aspect = w / Math.max(1, h);
  camera.updateProjectionMatrix();
  fitCamera();
}

if (typeof addEventListener === 'function') addEventListener('resize', resize);
resize();

// ---------- Flyweight geometry & material caches ----------
export const _mats = new Map();
export const _geos = new Map();
export const _lv = new THREE.Vector3();

export function mat(c) {
  let m = _mats.get(c);
  if (!m) { m = new THREE.MeshLambertMaterial({ color: c }); _mats.set(c, m); }
  return m;
}
export function vcolMat() {
  let m = _mats.get('vcol');
  if (!m) { m = new THREE.MeshLambertMaterial({ vertexColors: true }); _mats.set('vcol', m); }
  return m;
}
export function vcolDecalMat() {
  let m = _mats.get('vcol_decal');
  if (!m) { m = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }); _mats.set('vcol_decal', m); }
  return m;
}
export function basicMat(c, depthWrite = true) {
  const k = 'b' + c + (depthWrite ? '' : '_ndw');
  let m = _mats.get(k);
  if (!m) { m = new THREE.MeshBasicMaterial({ color: c, depthWrite }); _mats.set(k, m); }
  return m;
}
export function shadowMat() {
  let m = _mats.get('shadow');
  if (!m) { m = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.2, depthWrite: false }); _mats.set('shadow', m); }
  return m;
}
export function lensMat() {
  let m = _mats.get('lens');
  if (!m) { m = new THREE.MeshLambertMaterial({ color: 0x8ad0ff, transparent: true, opacity: 0.35, depthWrite: false }); _mats.set('lens', m); }
  return m;
}
export function haloMat() {
  let m = _mats.get('halo');
  if (!m) { m = new THREE.MeshLambertMaterial({ color: 0xffe28a, emissive: 0x8a6a00 }); _mats.set('halo', m); }
  return m;
}
export function boxGeo(w, h, d) { const k = `b${w},${h},${d}`; let g = _geos.get(k); if (!g) { g = new THREE.BoxGeometry(w, h, d); _geos.set(k, g); } return g; }
export function cylGeo(rt, rb, h, seg = 8) { const k = `c${rt},${rb},${h},${seg}`; let g = _geos.get(k); if (!g) { g = new THREE.CylinderGeometry(rt, rb, h, seg); _geos.set(k, g); } return g; }
export function sphereGeo(r, ws = 10, hs = 8) { const k = `s${r},${ws},${hs}`; let g = _geos.get(k); if (!g) { g = new THREE.SphereGeometry(r, ws, hs); _geos.set(k, g); } return g; }
export function coneGeo(r, h, seg = 6) { const k = `n${r},${h},${seg}`; let g = _geos.get(k); if (!g) { g = new THREE.ConeGeometry(r, h, seg); _geos.set(k, g); } return g; }
export function torusGeo(r, t, rs = 8, ts = 24) { const k = `t${r},${t},${rs},${ts}`; let g = _geos.get(k); if (!g) { g = new THREE.TorusGeometry(r, t, rs, ts); _geos.set(k, g); } return g; }
export function circleGeo(r, seg = 20) { const k = `o${r},${seg}`; let g = _geos.get(k); if (!g) { g = new THREE.CircleGeometry(r, seg); _geos.set(k, g); } return g; }

export function box(g, w, h, d, c, x, y, z) {
  const m = new THREE.Mesh(boxGeo(w, h, d), mat(c));
  m.position.set(x, y, z);
  g.add(m);
  return m;
}

export function decal(parent, w, h, c, x, y, z, face) {
  const gk = `p${w},${h}`, mk = `d${c}`;
  let pg = _geos.get(gk), dm = _mats.get(mk);
  if (!pg) { pg = new THREE.PlaneGeometry(w, h); _geos.set(gk, pg); }
  if (!dm) { dm = new THREE.MeshLambertMaterial({ color: c, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }); _mats.set(mk, dm); }
  const m = new THREE.Mesh(pg, dm);
  const e = 0.005;
  if (face === 'pz') m.position.set(x, y, z + e);
  else if (face === 'nz') { m.position.set(x, y, z - e); m.rotation.y = Math.PI; }
  else if (face === 'px') { m.position.set(x + e, y, z); m.rotation.y = Math.PI / 2; }
  else if (face === 'nx') { m.position.set(x - e, y, z); m.rotation.y = -Math.PI / 2; }
  else { m.position.set(x, y + e, z); m.rotation.x = -Math.PI / 2; }
  parent.add(m);
  return m;
}

export function darken(c, f) { const k = new THREE.Color(c); k.multiplyScalar(f); return k.getHex(); }
export function lighten(c, f) { const k = new THREE.Color(c); k.lerp(new THREE.Color(0xffffff), Math.min(1, f - 1)); return k.getHex(); }

// ---------- InstancedMesh Particle Pool (1 draw call for rain, snow, confetti, fish, ornaments) ----------
const MAX_PARTICLES = 256;
const pMesh = new THREE.InstancedMesh(boxGeo(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff }), MAX_PARTICLES);
pMesh.count = 0;
pMesh.frustumCulled = false;
scene.add(pMesh);

const pItems = [];
const _dummy = new THREE.Object3D();
const _pCol = new THREE.Color();

export const particles = {
  mesh: pMesh,
  max: MAX_PARTICLES,
  get active() { return pItems.length; },
  spawn({ x, y, z, sx = 0.25, sy = 0.25, sz = 0.05, color = 0xffffff, vy = -2, rx = 0, ry = 0, rz = 0, conf = true, rain = false }) {
    if (pItems.length >= MAX_PARTICLES) pItems.shift();
    pItems.push({ x, y, z, sx, sy, sz, color, vy, rx, ry, rz, conf, rain });
  },
  clear() {
    pItems.length = 0;
    pMesh.count = 0;
  },
  update(dt, t) {
    let w = 0;
    for (let i = 0; i < pItems.length; i++) {
      const f = pItems[i];
      f.vy -= (f.conf ? 3 : 25) * dt;
      if (f.conf) f.vy = Math.max(f.vy, f.rain ? -16 : -2.5);
      f.y += f.vy * dt;
      f.ry += dt * 3;
      if (f.conf) {
        f.rx += dt * 4;
        if (!f.rain) f.x += Math.sin(t * 3 + f.z) * dt * 1.2;
      }
      if (f.y < (f.conf ? 0.03 : 0.6)) continue;
      _dummy.position.set(f.x, f.y, f.z);
      _dummy.rotation.set(f.rx, f.ry, f.rz);
      _dummy.scale.set(f.sx, f.sy, f.sz);
      _dummy.updateMatrix();
      pMesh.setMatrixAt(w, _dummy.matrix);
      _pCol.setHex(f.color);
      pMesh.setColorAt(w, _pCol);
      pItems[w++] = f;
    }
    pItems.length = w;
    pMesh.count = w;
    if (w > 0) {
      pMesh.instanceMatrix.needsUpdate = true;
      if (pMesh.instanceColor) pMesh.instanceColor.needsUpdate = true;
    }
  },
};
