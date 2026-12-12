// Voxel species rig builders (cat, dog, raccoon, otter, fox, bunny), BoneBuilder vertex-color geometry merger,
// and loyalty milestone hats / accessories / Level-10 mini-companions.
import { THREE, _geos, vcolMat, vcolDecalMat, mat, box, boxGeo, coneGeo, torusGeo, sphereGeo, lensMat, haloMat, darken, lighten } from './scene.js';
import { clamp } from './state.js';

export const COLORS = {
  orange: 0xf28c38, ginger: 0xf28c38, black: 0x2b2b33, white: 0xf5f1ea, gray: 0x8e8e96, grey: 0x8e8e96,
  pink: 0xf5a3c7, brown: 0x7a4b2a, cream: 0xf1dfb8, golden: 0xd9a441, tan: 0xc9a06a, silver: 0xb8bcc4,
  dilute: 0x9fa4b0, peach: 0xf5c6a0, blue: 0x7aa6d9, purple: 0xa98bd6, mint: 0x9fd6b5, tortie: 0x6b3a1e,
  rust: 0xd95f2b,
};
export const EYES = { green: 0x5fd36a, blue: 0x5aa9ff, yellow: 0xffd54a, amber: 0xffa62b, pink: 0xff7bd1, red: 0xff5252, gold: 0xffd54a };

// Base + Loyalty Milestone cosmetics (level required; 0 = unlocked for everyone)
export const COSMETIC_LEVELS = {
  // hats
  none: 0, crown: 0, beanie: 0, party: 0, bow: 0, halo: 0,
  sprout: 3, wizard: 3, propeller: 5, nightcap: 5, chef: 8, witch: 8,
  // accessories
  noacc: 0, collar: 0, glasses: 0, scarf: 0, wings: 0, backpack: 0, bowtie: 0,
  bandana: 1, bell: 1, sunglasses: 3, sweater: 5, cape: 8,
  // Level 10 client-side mini-companions
  bee: 10, butterfly: 10, duckling: 10, minikitten: 10, nocompanion: 0,
};

export const HATS = ['none', 'crown', 'beanie', 'party', 'bow', 'halo', 'sprout', 'wizard', 'propeller', 'nightcap', 'chef', 'witch'];
export const ACCS = ['collar', 'glasses', 'scarf', 'wings', 'backpack', 'bowtie', 'bandana', 'bell', 'sunglasses', 'sweater', 'cape', 'noacc'];
export const COMPANIONS = ['none', 'bee', 'butterfly', 'duckling', 'minikitten', 'nocompanion'];
export const PATTERNS = ['solid', 'tabby', 'tuxedo', 'calico', 'spotted', 'patch', 'tortie'];
export const SIZES = {
  adult: [1, 1, 1], kitten: [0.62, 0.62, 0.62], puppy: [0.62, 0.62, 0.62], pup: [0.62, 0.62, 0.62],
  baby: [0.62, 0.62, 0.62], kit: [0.62, 0.62, 0.62], fat: [1.12, 0.95, 1.3], skinny: [0.95, 1.06, 0.8],
  chonk: [1.12, 0.95, 1.3], smol: [0.62, 0.62, 0.62],
};

export function parseColor(s, table) {
  if (table[s] != null) return table[s];
  if (/^#?[0-9a-f]{6}$/i.test(String(s || ''))) return parseInt(String(s).replace('#', ''), 16);
  return null;
}

// ---------- Per-Bone Vertex-Color Geometry Merger ----------
// Merges static boxes within one rigid bone into 1 cached BufferGeometry (and static decals into 1 polygonOffset BufferGeometry)
// while recording exact box & decal specs in group.userData.decalAudit so smoke tests verify every decal bound mathematically.
const _tmpColor = new THREE.Color();
const _tmpMat4 = new THREE.Matrix4();
const _tmpEuler = new THREE.Euler();
const _tmpQuat = new THREE.Quaternion();
const _tmpPos = new THREE.Vector3();
const _tmpScale = new THREE.Vector3(1, 1, 1);

function mergeColoredParts(parts, cacheKey) {
  let cached = _geos.get(cacheKey);
  if (cached) return cached;
  let totalVerts = 0, totalIdx = 0;
  const geos = [];
  for (const p of parts) {
    const base = p.kind === 'box' ? boxGeo(p.w, p.h, p.d) : (() => {
      const gk = `p${p.w},${p.h}`;
      let pg = _geos.get(gk);
      if (!pg) { pg = new THREE.PlaneGeometry(p.w, p.h); _geos.set(gk, pg); }
      return pg;
    })();
    const pos = base.attributes.position;
    const idx = base.index;
    totalVerts += pos.count;
    totalIdx += idx ? idx.count : pos.count;
    geos.push({ p, base });
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const indices = new (totalVerts > 65535 ? Uint32Array : Uint16Array)(totalIdx);
  const v3 = new THREE.Vector3();
  const n3 = new THREE.Vector3();
  const normMat = new THREE.Matrix3();

  let vOff = 0, iOff = 0;
  for (const { p, base } of geos) {
    _tmpPos.set(p.x, p.y, p.z);
    _tmpEuler.set(p.rx || 0, p.ry || 0, p.rz || 0);
    _tmpQuat.setFromEuler(_tmpEuler);
    _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
    normMat.getNormalMatrix(_tmpMat4);
    _tmpColor.setHex(p.c);

    const posAttr = base.attributes.position;
    const normAttr = base.attributes.normal;
    for (let i = 0; i < posAttr.count; i++) {
      v3.fromBufferAttribute(posAttr, i).applyMatrix4(_tmpMat4);
      const o = (vOff + i) * 3;
      positions[o] = v3.x; positions[o + 1] = v3.y; positions[o + 2] = v3.z;
      n3.fromBufferAttribute(normAttr, i).applyMatrix3(normMat).normalize();
      normals[o] = n3.x; normals[o + 1] = n3.y; normals[o + 2] = n3.z;
      colors[o] = _tmpColor.r; colors[o + 1] = _tmpColor.g; colors[o + 2] = _tmpColor.b;
    }
    const idxAttr = base.index;
    if (idxAttr) {
      for (let i = 0; i < idxAttr.count; i++) indices[iOff + i] = idxAttr.getX(i) + vOff;
      iOff += idxAttr.count;
    } else {
      for (let i = 0; i < posAttr.count; i++) indices[iOff + i] = vOff + i;
      iOff += posAttr.count;
    }
    vOff += posAttr.count;
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  out.setIndex(new THREE.BufferAttribute(indices, 1));
  out.computeBoundingSphere();
  _geos.set(cacheKey, out);
  return out;
}

class BoneBuilder {
  constructor(group, keyPrefix) {
    this.group = group;
    this.keyPrefix = keyPrefix;
    this.boxes = [];
    this.decals = [];
  }
  box(w, h, d, c, x, y, z, rx = 0, ry = 0, rz = 0) {
    this.boxes.push({ kind: 'box', w, h, d, c, x, y, z, rx, ry, rz });
  }
  decal(w, h, c, x, y, z, face) {
    const e = 0.005;
    let dx = x, dy = y, dz = z, rx = 0, ry = 0;
    if (face === 'pz') dz = z + e;
    else if (face === 'nz') { dz = z - e; ry = Math.PI; }
    else if (face === 'px') { dx = x + e; ry = Math.PI / 2; }
    else if (face === 'nx') { dx = x - e; ry = -Math.PI / 2; }
    else { dy = y + e; rx = -Math.PI / 2; }
    this.decals.push({ kind: 'plane', w, h, c, x: dx, y: dy, z: dz, rx, ry, rz: 0, face });
  }
  flush() {
    this.group.userData.decalAudit = { boxes: this.boxes, decals: this.decals };
    if (this.boxes.length) {
      const k = 'mb|' + this.keyPrefix + '|' + this.boxes.map(b => `${b.w},${b.h},${b.d},${b.c},${b.x},${b.y},${b.z},${b.rx},${b.ry},${b.rz}`).join(';');
      this.group.add(new THREE.Mesh(mergeColoredParts(this.boxes, k), vcolMat()));
    }
    if (this.decals.length) {
      const k = 'md|' + this.keyPrefix + '|' + this.decals.map(d => `${d.w},${d.h},${d.c},${d.x},${d.y},${d.z},${d.face}`).join(';');
      this.group.add(new THREE.Mesh(mergeColoredParts(this.decals, k), vcolDecalMat()));
    }
  }
}

function makeEye(parent, x, y, z, h, d, eyeCol) {
  const eg = new THREE.Group();
  eg.position.set(x, y, z);
  const eb = new BoneBuilder(eg, 'eye');
  eb.box(0.08, h, d, eyeCol, 0, 0, 0);
  eb.box(0.10, h * 0.38, d * 0.36, 0x111111, 0.01, -0.02, 0.02);
  eb.box(0.11, h * 0.25, d * 0.22, 0xffffff, 0.02, h * 0.24, -d * 0.20);
  eb.flush();
  parent.add(eg);
  return eg;
}

function makeLeg(parent, x, z, legW, legH, legD, c, pawC, pawW = legW + 0.01, pawH = 0.12, pawD = legD + 0.02, pawY = -legH + 0.05) {
  const p = new THREE.Group();
  p.position.set(x, 0.4, z);
  const lb = new BoneBuilder(p, 'leg');
  lb.box(legW, legH, legD, c, 0, -legH / 2, 0);
  lb.box(pawW, pawH, pawD, pawC, 0, pawY, 0);
  lb.flush();
  parent.add(p);
  return p;
}

// ---------- Species Builders ----------
function buildCat(t, L, c, e, dark, white) {
  const bb = new BoneBuilder(t.body, 'cat_b');
  bb.box(1.1, 0.75, 0.8, c, 0, 0.7, 0);
  if (L.size === 'fat' || L.size === 'chonk') bb.box(1.0, 0.55, 0.9, c, 0.05, 0.42, 0);

  const hd = t.head = new THREE.Group();
  t.headPos = new THREE.Vector3(0.55, 1.55, 0);
  hd.position.copy(t.headPos);
  t.body.add(hd);
  const hb = new BoneBuilder(hd, 'cat_h');
  hb.box(1.35, 1.2, 1.25, c, 0, 0, 0);
  hb.box(0.1, 0.1, 0.16, 0xff8fa3, 0.68, -0.25, 0);
  hb.box(0.06, 0.06, 0.16, 0x7a4b2a, 0.68, -0.35, -0.1);
  hb.box(0.06, 0.06, 0.16, 0x7a4b2a, 0.68, -0.35, 0.1);
  hb.box(0.06, 0.16, 0.28, 0xffa0b8, 0.68, -0.27, -0.5);
  hb.box(0.06, 0.16, 0.28, 0xffa0b8, 0.68, -0.27, 0.5);
  hb.box(0.06, 0.04, 0.42, 0xffffff, 0.69, -0.23, 0.5);
  hb.box(0.06, 0.04, 0.42, 0xffffff, 0.69, -0.23, -0.5);

  const sc = (L.pattern === 'tortie' || L.pattern === 'spotted') ? (parseColor(L.spots || '', COLORS) ?? (L.pattern === 'tortie' ? COLORS.peach : dark)) : null;
  if (L.pattern === 'tuxedo') { bb.decal(0.45, 0.4, white, 0.55, 0.6, 0, 'px'); hb.decal(0.55, 0.36, white, 0.675, -0.4, 0, 'px'); }
  if (L.pattern === 'tabby') {
    for (let i = 0; i < 2; i++) bb.decal(0.16, 0.8, dark, -0.35 + i * 0.4, 1.075, 0, 'py');
    hb.decal(0.55, 0.6, dark, 0, 0.6, 0, 'py');
    hb.decal(0.16, 0.3, dark, 0, 0.6, -0.45, 'py');
    hb.decal(0.16, 0.3, dark, 0, 0.6, 0.45, 'py');
  }
  if (L.pattern === 'calico') {
    bb.decal(0.5, 0.8, 0xf28c38, -0.25, 1.075, 0, 'py');
    bb.decal(0.5, 0.35, 0xf28c38, -0.25, 0.9, 0.4, 'pz');
    hb.decal(0.6, 0.55, 0x2b2b33, -0.1, 0.6, -0.3, 'py');
    hb.decal(0.6, 0.5, 0x2b2b33, -0.1, 0.3, -0.625, 'nz');
    hb.decal(0.4, 0.3, 0xf28c38, 0.35, 0.35, 0.625, 'pz');
  }
  if (sc != null) {
    for (const [x, y, z, w, h] of [[-0.35, 0.95, 1, 0.42, 0.3], [0.15, 1.02, -1, 0.36, 0.28], [-0.05, 0.58, 1, 0.3, 0.24], [0.3, 0.72, -1, 0.3, 0.3], [-0.42, 0.62, -1, 0.26, 0.22], [0.38, 0.95, 1, 0.22, 0.2]]) {
      bb.decal(w, h, sc, clamp(x, -0.54 + w / 2, 0.54 - w / 2), clamp(y, 0.335 + h / 2, 1.065 - h / 2), z * 0.4, z > 0 ? 'pz' : 'nz');
    }
    bb.decal(0.44, 0.32, sc, -0.28, 1.075, 0.05, 'py');
    if (L.pattern === 'tortie') { hb.decal(0.56, 0.56, sc, 0.35, 0.6, 0.30, 'py'); hb.decal(0.28, 0.2, sc, 0.675, -0.42, -0.36, 'px'); }
  }
  bb.flush();
  hb.flush();

  t.ears = [-0.42, 0.42].map(z => {
    const eg = new THREE.Group(); eg.position.set(-0.25, 0.75, z);
    const eb = new BoneBuilder(eg, 'cat_ear');
    eb.box(0.45, 0.42, 0.22, c, 0, 0, 0);
    eb.box(0.25, 0.24, 0.16, 0xffb3c6, 0.05, -0.03, 0);
    eb.flush(); hd.add(eg); return eg;
  });
  t.eyes = [-0.33, 0.33].map(z => makeEye(hd, 0.68, 0.05, z, 0.4, 0.36, e));
  t.tongue = box(hd, 0.1, 0.14, 0.14, 0xff7b9c, 0.7, -0.47, 0); t.tongue.visible = false;
  t.legs = [[0.35, -0.25], [0.35, 0.25], [-0.35, -0.25], [-0.35, 0.25]].map(([x, z]) =>
    makeLeg(t.body, x, z, 0.32, 0.4, 0.32, c, L.pattern === 'tuxedo' ? white : (L.pattern === 'tortie' && z > 0 && x > 0) ? sc : c)
  );
  t.tail = new THREE.Group(); t.tail.position.set(-0.55, 0.85, 0);
  const tb = new BoneBuilder(t.tail, 'cat_t');
  tb.box(0.22, 0.7, 0.22, c, -0.05, 0.3, 0);
  tb.box(0.24, 0.24, 0.24, L.pattern === 'tabby' ? dark : L.pattern === 'tortie' ? sc : c, -0.05, 0.72, 0);
  tb.flush(); t.tail.rotation.z = 0.6; t.body.add(t.tail);
  t.hatG = new THREE.Group(); t.hatG.position.set(0, 0.6, 0); hd.add(t.hatG);
  t.h = 2.05;
}

function buildDog(t, L, c, e, dark, white) {
  const light = lighten(c, 1.3);
  const bb = new BoneBuilder(t.body, 'dog_b');
  bb.box(1.5, 0.8, 0.85, c, 0, 0.75, 0);
  bb.box(0.5, 0.5, 0.62, light, 0.55, 0.55, 0);
  if (L.size === 'fat' || L.size === 'chonk') bb.box(1.3, 0.6, 0.95, c, 0, 0.42, 0);

  const hd = t.head = new THREE.Group();
  t.headPos = new THREE.Vector3(0.75, 1.55, 0);
  hd.position.copy(t.headPos);
  t.body.add(hd);
  const hb = new BoneBuilder(hd, 'dog_h');
  hb.box(1.1, 1.0, 1.0, c, 0, 0, 0);
  hb.box(0.6, 0.5, 0.62, light, 0.75, -0.15, 0);
  hb.box(0.22, 0.2, 0.24, 0x222222, 1.06, -0.02, 0);
  hb.box(0.06, 0.06, 0.3, 0x552200, 0.98, -0.28, 0);

  if (L.pattern === 'patch') hb.decal(0.42, 0.42, dark, 0.3, 0.2, 0.5, 'pz');
  if (L.pattern === 'spotted') {
    for (const [x, y, z, w] of [[-0.4, 0.9, 1, 0.35], [0.2, 1.0, -1, 0.3], [-0.1, 0.55, 1, 0.25], [0.45, 0.8, -1, 0.22]]) {
      bb.decal(w, w, dark, clamp(x, -0.74 + w / 2, 0.74 - w / 2), clamp(y, 0.36 + w / 2, 1.14 - w / 2), z * 0.425, z > 0 ? 'pz' : 'nz');
    }
    hb.decal(0.3, 0.3, dark, -0.2, 0.25, -0.5, 'nz');
  }
  if (L.pattern === 'tuxedo' || L.pattern === 'calico') bb.decal(0.54, 0.42, white, 0.80, 0.55, 0, 'px');
  if (L.pattern === 'tabby') for (let i = 0; i < 3; i++) bb.decal(0.14, 0.8, dark, -0.5 + i * 0.4, 1.15, 0, 'py');
  bb.flush(); hb.flush();

  t.ears = [-0.58, 0.58].map(z => {
    const ear = box(hd, 0.28, 0.7, 0.34, dark, -0.15, 0.05, z);
    ear.rotation.x = z < 0 ? -0.25 : 0.25;
    return ear;
  });
  t.eyes = [-0.3, 0.3].map(z => makeEye(hd, 0.53, 0.2, z, 0.26, 0.24, e));
  t.tongue = box(hd, 0.14, 0.16, 0.18, 0xff7b9c, 0.95, -0.45, 0); t.tongue.visible = false;
  t.legs = [[0.5, -0.28], [0.5, 0.28], [-0.5, -0.28], [-0.5, 0.28]].map(([x, z]) => makeLeg(t.body, x, z, 0.3, 0.42, 0.3, c, light));
  t.tail = new THREE.Group(); t.tail.position.set(-0.75, 0.95, 0);
  const tb = new BoneBuilder(t.tail, 'dog_t');
  tb.box(0.16, 0.75, 0.16, c, -0.05, 0.35, 0); tb.box(0.2, 0.2, 0.2, light, -0.05, 0.75, 0); tb.flush();
  t.tail.rotation.z = 0.9; t.body.add(t.tail);
  t.hatG = new THREE.Group(); t.hatG.position.set(-0.05, 0.5, 0); hd.add(t.hatG);
  t.h = 2.15;
}

function buildRaccoon(t, L, c, e, dark) {
  const blk = 0x2a2a30, lite = 0xd8d8dc;
  const bb = new BoneBuilder(t.body, 'rac_b');
  bb.box(1.25, 0.85, 0.95, c, 0, 0.72, 0);
  bb.decal(0.9, 0.9, dark, -0.1, 1.145, 0, 'py');
  if (L.size === 'fat' || L.size === 'chonk') bb.box(1.1, 0.6, 1.0, c, 0, 0.42, 0);
  if (L.pattern === 'tuxedo') bb.decal(0.6, 0.45, lite, 0.625, 0.65, 0, 'px');

  const hd = t.head = new THREE.Group();
  t.headPos = new THREE.Vector3(0.6, 1.5, 0);
  hd.position.copy(t.headPos);
  t.body.add(hd);
  const hb = new BoneBuilder(hd, 'rac_h');
  hb.box(1.15, 0.95, 1.1, c, 0, 0, 0);
  hb.box(0.5, 0.42, 0.5, lite, 0.72, -0.18, 0);
  hb.box(0.18, 0.16, 0.2, blk, 1.0, -0.12, 0);
  hb.decal(1.1, 0.34, blk, 0.575, 0.08, 0, 'px');
  hb.decal(0.48, 0.34, blk, 0.31, 0.08, 0.55, 'pz');
  hb.decal(0.48, 0.34, blk, 0.31, 0.08, -0.55, 'nz');
  hb.decal(1.1, 0.14, lite, 0.575, 0.34, 0, 'px');
  hb.decal(1.1, 0.14, lite, 0.575, -0.18, 0, 'px');
  hb.box(0.06, 0.04, 0.4, 0xffffff, 0.85, -0.2, 0.4);
  hb.box(0.06, 0.04, 0.4, 0xffffff, 0.85, -0.2, -0.4);
  bb.flush(); hb.flush();

  t.ears = [-0.42, 0.42].map(z => {
    const eg = new THREE.Group(); eg.position.set(-0.15, 0.6, z);
    const eb = new BoneBuilder(eg, 'rac_ear');
    eb.box(0.34, 0.36, 0.16, dark, 0, 0, 0); eb.box(0.2, 0.2, 0.12, lite, 0.03, -0.02, 0); eb.flush();
    hd.add(eg); return eg;
  });
  t.eyes = [-0.3, 0.3].map(z => makeEye(hd, 0.635, 0.08, z, 0.28, 0.26, e));
  t.tongue = box(hd, 0.1, 0.12, 0.14, 0xff7b9c, 0.9, -0.4, 0); t.tongue.visible = false;
  t.legs = [[0.38, -0.27], [0.38, 0.27], [-0.38, -0.27], [-0.38, 0.27]].map(([x, z]) => makeLeg(t.body, x, z, 0.3, 0.4, 0.3, dark, blk));
  t.tail = new THREE.Group(); t.tail.position.set(-0.6, 0.8, 0);
  const tb = new BoneBuilder(t.tail, 'rac_t');
  for (let i = 0; i < 5; i++) tb.box(0.36 - i * 0.03, 0.26, 0.36 - i * 0.03, i % 2 ? lite : blk, -0.08 * i, 0.13 + i * 0.26, 0);
  tb.flush(); t.tail.rotation.z = 1.0; t.body.add(t.tail);
  t.hatG = new THREE.Group(); t.hatG.position.set(0, 0.5, 0); hd.add(t.hatG);
  t.h = 2.05;
}

function buildOtter(t, L, c, e, dark) {
  const belly = lighten(c, 1.5);
  const bb = new BoneBuilder(t.body, 'ott_b');
  bb.box(1.8, 0.7, 0.85, c, 0, 0.6, 0);
  bb.decal(0.62, 0.45, belly, 0.9, 0.55, 0, 'px');
  bb.decal(1.2, 0.3, belly, -0.1, 0.4, 0.425, 'pz');
  bb.decal(1.2, 0.3, belly, -0.1, 0.4, -0.425, 'nz');
  if (L.size === 'fat' || L.size === 'chonk') bb.box(1.5, 0.5, 0.95, c, 0, 0.4, 0);

  const hd = t.head = new THREE.Group();
  t.headPos = new THREE.Vector3(0.85, 1.25, 0);
  hd.position.copy(t.headPos);
  t.body.add(hd);
  const hb = new BoneBuilder(hd, 'ott_h');
  hb.box(0.95, 0.8, 0.95, c, 0, 0, 0);
  hb.box(0.5, 0.42, 0.62, belly, 0.6, -0.12, 0);
  hb.box(0.2, 0.16, 0.22, 0x222222, 0.88, -0.02, 0);
  for (const z of [-1, 1]) { hb.box(0.05, 0.03, 0.6, 0xffffff, 0.7, -0.1, z * 0.5); hb.box(0.05, 0.03, 0.55, 0xffffff, 0.7, -0.18, z * 0.48); }
  bb.flush(); hb.flush();

  t.ears = [-0.42, 0.42].map(z => box(hd, 0.2, 0.2, 0.12, dark, -0.15, 0.38, z));
  t.eyes = [-0.27, 0.27].map(z => makeEye(hd, 0.48, 0.15, z, 0.24, 0.22, e));
  t.tongue = box(hd, 0.1, 0.12, 0.14, 0xff7b9c, 0.78, -0.36, 0); t.tongue.visible = false;
  t.legs = [[0.6, -0.28], [0.6, 0.28], [-0.6, -0.28], [-0.6, 0.28]].map(([x, z]) => makeLeg(t.body, x, z, 0.26, 0.3, 0.26, c, dark, 0.4, 0.1, 0.42, -0.33));
  t.tail = new THREE.Group(); t.tail.position.set(-0.9, 0.55, 0);
  const tb = new BoneBuilder(t.tail, 'ott_t');
  tb.box(0.9, 0.28, 0.5, c, -0.45, 0, 0); tb.box(0.6, 0.2, 0.32, c, -1.15, 0, 0); tb.flush();
  t.tail.rotation.z = 0.1; t.body.add(t.tail);
  t.hatG = new THREE.Group(); t.hatG.position.set(0, 0.42, 0); hd.add(t.hatG);
  t.h = 1.75;
}

function buildFox(t, L, c, e, dark, white) {
  const tip = 0x26242c;
  const bb = new BoneBuilder(t.body, 'fox_b');
  bb.box(1.35, 0.72, 0.78, c, 0, 0.7, 0);
  bb.decal(0.5, 0.44, white, 0.675, 0.6, 0, 'px');
  if (L.size === 'fat' || L.size === 'chonk') bb.box(1.15, 0.52, 0.88, c, 0, 0.42, 0);
  if (L.pattern === 'tabby') for (let i = 0; i < 2; i++) bb.decal(0.16, 0.74, dark, -0.3 + i * 0.45, 1.06, 0, 'py');

  const hd = t.head = new THREE.Group();
  t.headPos = new THREE.Vector3(0.68, 1.5, 0);
  hd.position.copy(t.headPos);
  t.body.add(hd);
  const hb = new BoneBuilder(hd, 'fox_h');
  hb.box(1.15, 0.96, 1.05, c, 0, 0, 0);
  hb.box(0.62, 0.36, 0.48, white, 0.76, -0.18, 0);
  hb.box(0.18, 0.16, 0.2, tip, 1.09, -0.08, 0);
  hb.decal(0.5, 0.28, white, 0.28, -0.26, 0.525, 'pz');
  hb.decal(0.5, 0.28, white, 0.28, -0.26, -0.525, 'nz');
  bb.flush(); hb.flush();

  t.ears = [-0.36, 0.36].map(z => {
    const eg = new THREE.Group(); eg.position.set(-0.18, 0.72, z);
    const eb = new BoneBuilder(eg, 'fox_ear');
    eb.box(0.36, 0.56, 0.18, c, 0, 0, 0);
    eb.box(0.34, 0.22, 0.19, tip, 0, 0.24, 0);
    eb.box(0.2, 0.3, 0.12, white, 0.06, -0.06, 0);
    eb.flush(); hd.add(eg); return eg;
  });
  t.eyes = [-0.3, 0.3].map(z => makeEye(hd, 0.58, 0.1, z, 0.28, 0.26, e));
  t.tongue = box(hd, 0.1, 0.12, 0.14, 0xff7b9c, 0.92, -0.38, 0); t.tongue.visible = false;
  t.legs = [[0.44, -0.25], [0.44, 0.25], [-0.44, -0.25], [-0.44, 0.25]].map(([x, z]) => makeLeg(t.body, x, z, 0.26, 0.42, 0.26, tip, tip));
  t.tail = new THREE.Group(); t.tail.position.set(-0.68, 0.8, 0);
  const tb = new BoneBuilder(t.tail, 'fox_t');
  tb.box(0.42, 0.78, 0.42, c, -0.16, 0.32, 0);
  tb.box(0.38, 0.42, 0.38, white, -0.28, 0.85, 0);
  tb.flush(); t.tail.rotation.z = 0.85; t.body.add(t.tail);
  t.hatG = new THREE.Group(); t.hatG.position.set(0, 0.48, 0); hd.add(t.hatG);
  t.h = 2.08;
}

function buildBunny(t, L, c, e, dark, white) {
  const pink = 0xffb3c6;
  const bb = new BoneBuilder(t.body, 'bun_b');
  bb.box(1.15, 0.8, 0.88, c, 0, 0.68, 0);
  bb.decal(0.52, 0.42, white, 0.575, 0.58, 0, 'px');
  if (L.size === 'fat' || L.size === 'chonk') bb.box(1.05, 0.56, 0.96, c, 0, 0.42, 0);
  if (L.pattern === 'spotted' || L.pattern === 'patch') {
    bb.decal(0.36, 0.32, dark, -0.15, 0.82, 0.44, 'pz');
    bb.decal(0.34, 0.30, dark, 0.12, 0.78, -0.44, 'nz');
  }

  const hd = t.head = new THREE.Group();
  t.headPos = new THREE.Vector3(0.56, 1.48, 0);
  hd.position.copy(t.headPos);
  t.body.add(hd);
  const hb = new BoneBuilder(hd, 'bun_h');
  hb.box(1.18, 1.02, 1.1, c, 0, 0, 0);
  hb.box(0.12, 0.10, 0.16, 0xff8fa3, 0.60, -0.16, 0);
  hb.box(0.06, 0.14, 0.26, 0xffa0b8, 0.59, -0.22, -0.42);
  hb.box(0.06, 0.14, 0.26, 0xffa0b8, 0.59, -0.22, 0.42);
  if (L.pattern === 'patch') hb.decal(0.38, 0.38, dark, 0.22, 0.14, 0.55, 'pz');
  bb.flush(); hb.flush();

  t.ears = [-0.28, 0.28].map(z => {
    const eg = new THREE.Group(); eg.position.set(-0.14, 0.92, z);
    const eb = new BoneBuilder(eg, 'bun_ear');
    eb.box(0.24, 0.92, 0.2, c, 0, 0, 0);
    eb.box(0.12, 0.72, 0.14, pink, 0.08, -0.04, 0);
    eb.flush(); hd.add(eg); return eg;
  });
  t.eyes = [-0.31, 0.31].map(z => makeEye(hd, 0.60, 0.1, z, 0.32, 0.28, e));
  t.tongue = box(hd, 0.08, 0.10, 0.12, 0xff7b9c, 0.62, -0.34, 0); t.tongue.visible = false;
  t.legs = [[0.34, -0.26], [0.34, 0.26], [-0.36, -0.28], [-0.36, 0.28]].map(([x, z], i) =>
    makeLeg(t.body, x, z, i > 1 ? 0.36 : 0.28, 0.36, 0.28, c, white, i > 1 ? 0.46 : 0.30, 0.12, 0.32, -0.34)
  );
  t.tail = new THREE.Group(); t.tail.position.set(-0.62, 0.62, 0);
  const tb = new BoneBuilder(t.tail, 'bun_t');
  tb.box(0.34, 0.34, 0.34, white, -0.1, 0.05, 0); tb.flush();
  t.body.add(t.tail);
  t.hatG = new THREE.Group(); t.hatG.position.set(0.08, 0.51, 0); hd.add(t.hatG);
  t.h = 2.15;
}

export const SPECIES = {
  cat: { build: buildCat, body: 'orange', tail: { base: 0.5, amp: 0.25, speed: 3, wagX: 0.3 }, say: { meow: ['meow', 'mrrp', 'meow~', 'MEOW', 'mrow?', 'prrr'], hiss: ['hsss', 'HISS', '>:3', 'hss'], purr: ['prrr', '💕', ':3'] } },
  dog: { build: buildDog, body: 'golden', pant: true, tail: { base: 0.9, amp: 0.35, speed: 9, wagX: 0.9 }, say: { meow: ['woof', 'arf', 'bork', 'awoo', 'wuf?'], hiss: ['grrr', 'GRRR', 'bark!'], purr: ['*wag wag*', '💕', 'happy!'] } },
  raccoon: { build: buildRaccoon, body: 'gray', tail: { base: 1.0, amp: 0.15, speed: 2.5, wagX: 0.2 }, say: { meow: ['chitter', 'churr', 'trill', 'chrrr?'], hiss: ['HISS', 'screech', 'grr'], purr: ['churr', '💕', 'trill~'] } },
  otter: { build: buildOtter, body: 'brown', tail: { base: 0.1, amp: 0.12, speed: 2, wagX: 0.5 }, say: { meow: ['squeak', 'chirp', 'eep', 'squee'], hiss: ['hiss', 'huff', 'HUFF'], purr: ['chirp~', '💕', 'eep'] } },
  fox: { build: buildFox, body: 'rust', tail: { base: 0.85, amp: 0.28, speed: 4.5, wagX: 0.45 }, say: { meow: ['yip!', 'gekk~', 'yip yip', 'wa-pa!'], hiss: ['grrr!', 'snarl', '>:3'], purr: ['hehee', '💕', '*tail swish*'] } },
  bunny: { build: buildBunny, body: 'cream', hopWalk: true, tail: { base: 0, amp: 0.12, speed: 5, wagX: 0.15 }, say: { meow: ['*nose wiggle*', 'squeak', 'boing!', 'munch'], hiss: ['*THUMP*', 'hmph!', '>:3'], purr: ['*binky*', '💕', 'comfy~'] } },
};

export const SPAWN_CMDS = {
  cat: 'cat', kitty: 'cat',
  dog: 'dog', pup: 'dog', puppy: 'dog', doggo: 'dog',
  raccoon: 'raccoon', trashpanda: 'raccoon',
  otter: 'otter',
  fox: 'fox', foxy: 'fox',
  bunny: 'bunny', rabbit: 'bunny', bun: 'bunny',
};

// ---------- Shared Hats, Accessories & Level-10 Mini-Companions ----------
export function buildHat(h, hat, white = 0xf5f1ea) {
  if (!hat || hat === 'none') return;
  if (hat === 'crown') {
    const b = new BoneBuilder(h, 'hat_crown');
    b.box(0.8, 0.2, 0.8, 0xffd23f, 0, 0.1, 0);
    for (const [x, z] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) b.box(0.18, 0.3, 0.18, 0xffd23f, x, 0.3, z);
    b.box(0.16, 0.16, 0.16, 0xff4d6d, 0.42, 0.2, 0);
    b.flush();
  } else if (hat === 'beanie') {
    const b = new BoneBuilder(h, 'hat_beanie');
    b.box(1.2, 0.35, 1.15, 0x6c8ed6, 0, 0.15, 0); b.box(0.9, 0.28, 0.85, 0x6c8ed6, 0, 0.45, 0); b.box(0.32, 0.32, 0.32, white, 0, 0.72, 0);
    b.flush();
  } else if (hat === 'party') {
    const cone = new THREE.Mesh(coneGeo(0.34, 0.8, 6), mat(0xff7bd1));
    cone.position.set(0.15, 0.42, 0.25); cone.rotation.z = -0.2; h.add(cone);
    box(h, 0.2, 0.2, 0.2, 0xffd23f, 0.22, 0.87, 0.25);
  } else if (hat === 'bow') {
    const b = new BoneBuilder(h, 'hat_bow');
    b.box(0.3, 0.28, 0.3, 0xff4d6d, 0.1, 0.1, 0.5); b.box(0.28, 0.4, 0.28, 0xff4d6d, -0.14, 0.12, 0.5); b.box(0.28, 0.4, 0.28, 0xff4d6d, 0.34, 0.12, 0.5);
    b.flush();
  } else if (hat === 'halo') {
    const r = new THREE.Mesh(torusGeo(0.55, 0.07, 8, 24), haloMat());
    r.rotation.x = Math.PI / 2; r.position.y = 0.55; h.add(r);
  } else if (hat === 'sprout') {
    const b = new BoneBuilder(h, 'hat_sprout');
    b.box(0.09, 0.42, 0.09, 0x4ca64c, 0, 0.21, 0);
    b.box(0.34, 0.12, 0.22, 0x6fd158, 0.18, 0.42, 0, 0, 0, 0.35);
    b.box(0.30, 0.12, 0.20, 0x5ab846, -0.16, 0.38, 0, 0, 0, -0.35);
    b.flush();
  } else if (hat === 'wizard') {
    box(h, 1.4, 0.12, 1.4, 0x4b3b8f, 0, 0.06, 0);
    const cone = new THREE.Mesh(coneGeo(0.52, 1.15, 7), mat(0x5d4bb0));
    cone.position.set(-0.05, 0.65, 0); cone.rotation.z = 0.14; h.add(cone);
    box(h, 0.22, 0.22, 0.22, 0xffd23f, 0.25, 0.4, 0.25);
  } else if (hat === 'propeller') {
    const b = new BoneBuilder(h, 'hat_prop');
    b.box(1.12, 0.32, 1.12, 0xe85d5d, 0, 0.16, 0); b.box(0.84, 0.22, 0.84, 0x4d8bff, 0, 0.4, 0);
    b.box(0.1, 0.16, 0.1, 0xffd23f, 0, 0.56, 0); b.box(0.85, 0.06, 0.16, 0xffd23f, 0, 0.64, 0);
    b.flush();
  } else if (hat === 'nightcap') {
    const cone = new THREE.Mesh(coneGeo(0.48, 0.95, 7), mat(0x6d84c9));
    cone.position.set(-0.18, 0.46, 0); cone.rotation.z = 0.55; h.add(cone);
    box(h, 0.26, 0.26, 0.26, white, -0.58, 0.82, 0);
  } else if (hat === 'chef') {
    const b = new BoneBuilder(h, 'hat_chef');
    b.box(1.0, 0.36, 1.0, white, 0, 0.18, 0); b.box(1.24, 0.52, 1.24, white, 0, 0.58, 0);
    b.flush();
  } else if (hat === 'witch') {
    box(h, 1.55, 0.1, 1.55, 0x2a2438, 0, 0.05, 0);
    const cone = new THREE.Mesh(coneGeo(0.5, 1.1, 7), mat(0x2a2438));
    cone.position.set(-0.06, 0.62, 0); cone.rotation.z = 0.18; h.add(cone);
    box(h, 0.96, 0.14, 0.96, 0xb858d6, 0, 0.16, 0);
  }
}

export function buildAccessory(t, acc) {
  if (!acc || acc === 'none') return;
  const b = t.body, hp = t.headPos, neckY = hp.y - 0.7, neckX = hp.x + 0.2;
  if (acc === 'collar' || acc === 'bell') {
    const ab = new BoneBuilder(b, 'acc_col');
    ab.box(0.7, 0.14, 1.34, acc === 'bell' ? 0x3b8ed6 : 0xd6283c, neckX, neckY, 0);
    ab.box(0.14, 0.2, 0.18, 0xffd23f, hp.x + 0.62, neckY - 0.14, 0);
    ab.flush();
  } else if (acc === 'bandana') {
    const ab = new BoneBuilder(b, 'acc_band');
    ab.box(0.72, 0.18, 1.36, 0xe85a4f, neckX, neckY, 0);
    ab.box(0.24, 0.34, 0.54, 0xe85a4f, hp.x + 0.56, neckY - 0.22, 0);
    ab.flush();
  } else if (acc === 'scarf') {
    const ab = new BoneBuilder(b, 'acc_scarf');
    ab.box(0.74, 0.24, 1.38, 0xe0563b, neckX, neckY + 0.02, 0);
    ab.box(0.22, 0.62, 0.24, 0xe0563b, hp.x + 0.5, neckY - 0.32, 0.62);
    ab.box(0.22, 0.4, 0.24, 0xc94a30, hp.x + 0.55, neckY - 0.6, 0.64);
    ab.flush();
  } else if (acc === 'bowtie') {
    const ab = new BoneBuilder(b, 'acc_bow');
    ab.box(0.14, 0.24, 0.24, 0x2b2b33, hp.x + 0.6, neckY - 0.06, -0.17);
    ab.box(0.14, 0.24, 0.24, 0x2b2b33, hp.x + 0.6, neckY - 0.06, 0.17);
    ab.box(0.16, 0.14, 0.14, 0xd6283c, hp.x + 0.61, neckY - 0.06, 0);
    ab.flush();
  } else if (acc === 'glasses' || acc === 'sunglasses') {
    const dark = acc === 'sunglasses';
    const frameB = new BoneBuilder(t.head, 'acc_gl');
    for (const eg of t.eyes) {
      const p = eg.position;
      if (dark) {
        frameB.box(0.08, 0.38, 0.42, 0x181820, p.x + 0.11, p.y, p.z);
      } else {
        const lens = new THREE.Mesh(boxGeo(0.06, 0.4, 0.4), lensMat());
        lens.position.set(p.x + 0.08, p.y, p.z);
        t.head.add(lens);
      }
      frameB.box(0.05, 0.44, 0.05, 0x222222, p.x + 0.13, p.y, p.z - 0.2);
      frameB.box(0.05, 0.44, 0.05, 0x222222, p.x + 0.13, p.y, p.z + 0.2);
      frameB.box(0.05, 0.05, 0.4, 0x222222, p.x + 0.13, p.y + 0.2, p.z);
      frameB.box(0.05, 0.05, 0.4, 0x222222, p.x + 0.13, p.y - 0.2, p.z);
    }
    const e0 = t.eyes[0].position, e1 = t.eyes[1].position;
    frameB.box(0.05, 0.05, Math.abs(e1.z - e0.z) - 0.4, 0x222222, e0.x + 0.13, e0.y, (e0.z + e1.z) / 2);
    frameB.flush();
  } else if (acc === 'wings') {
    const ab = new BoneBuilder(b, 'acc_wings');
    for (const z of [-1, 1]) {
      ab.box(0.12, 0.9, 0.5, 0xfafafa, -0.2, 1.25, z * 0.55, z * 0.7, 0, 0.35);
      ab.box(0.12, 0.6, 0.4, 0xfafafa, -0.25, 1.05, z * 0.8, z * 0.9, 0, 0.2);
    }
    ab.flush();
  } else if (acc === 'backpack') {
    const ab = new BoneBuilder(b, 'acc_pack');
    ab.box(0.6, 0.55, 0.62, 0x4b7bd6, -0.35, 1.15, 0);
    ab.box(0.62, 0.18, 0.64, 0x2f57a6, -0.35, 1.35, 0);
    ab.box(0.08, 0.4, 0.1, 0x2f57a6, 0.0, 1.05, -0.3);
    ab.box(0.08, 0.4, 0.1, 0x2f57a6, 0.0, 1.05, 0.3);
    ab.flush();
  } else if (acc === 'sweater') {
    const ab = new BoneBuilder(b, 'acc_sw');
    ab.box(0.86, 0.82, 0.92, 0x6ba386, -0.02, 0.71, 0);
    ab.box(0.88, 0.16, 0.94, 0xf5e6c8, -0.02, 0.74, 0);
    ab.flush();
  } else if (acc === 'cape') {
    const ab = new BoneBuilder(b, 'acc_cape');
    ab.box(0.95, 0.12, 0.92, 0xc9303e, -0.45, 1.12, 0, 0, 0, 0.35);
    ab.box(0.4, 0.14, 0.88, 0xffd23f, 0.12, 1.14, 0);
    ab.flush();
  }
}

export function buildMiniCompanion(kind) {
  if (!kind || kind === 'none') return null;
  const g = new THREE.Group();
  const b = new BoneBuilder(g, 'comp_' + kind);
  if (kind === 'bee') {
    b.box(0.32, 0.22, 0.24, 0xffd23f, 0, 0, 0);
    b.box(0.09, 0.23, 0.25, 0x26242c, -0.05, 0, 0);
    b.box(0.09, 0.23, 0.25, 0x26242c, 0.07, 0, 0);
    b.box(0.14, 0.04, 0.26, 0xe8f6ff, 0, 0.14, 0.16);
    b.box(0.14, 0.04, 0.26, 0xe8f6ff, 0, 0.14, -0.16);
  } else if (kind === 'butterfly') {
    b.box(0.08, 0.08, 0.26, 0x2b2b33, 0, 0, 0);
    b.box(0.04, 0.26, 0.32, 0x7fd6ff, 0, 0.05, 0.18, 0.35, 0, 0);
    b.box(0.04, 0.26, 0.32, 0xff9ecf, 0, 0.05, -0.18, -0.35, 0, 0);
  } else if (kind === 'duckling') {
    b.box(0.32, 0.24, 0.26, 0xffe066, 0, 0.14, 0);
    b.box(0.24, 0.22, 0.24, 0xffe066, 0.14, 0.32, 0);
    b.box(0.12, 0.08, 0.14, 0xf28c38, 0.28, 0.28, 0);
  } else if (kind === 'minikitten') {
    b.box(0.32, 0.22, 0.24, 0xf5c6a0, 0, 0.16, 0);
    b.box(0.30, 0.28, 0.28, 0xf5c6a0, 0.16, 0.34, 0);
    b.box(0.1, 0.12, 0.08, 0xf5c6a0, 0.12, 0.50, -0.1);
    b.box(0.1, 0.12, 0.08, 0xf5c6a0, 0.12, 0.50, 0.1);
    b.box(0.08, 0.22, 0.08, 0xf5c6a0, -0.18, 0.24, 0, 0, 0, 0.5);
  }
  b.flush();
  g.userData.floating = kind === 'bee' || kind === 'butterfly';
  return g;
}
