import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wait = ms => new Promise(r => setTimeout(r, ms));

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(err => (err ? reject(err) : resolve(port)));
    });
  });
}

function connectWs(url, role, key, token = '') {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const msgs = [];
    ws.on('message', b => msgs.push(JSON.parse(b.toString())));
    ws.on('error', reject);
    ws.on('open', () => {
      if (role) ws.send(JSON.stringify({ type: 'hello', role, key, token }));
      resolve({ ws, msgs });
    });
  });
}

async function waitForMsg(list, pred, timeoutMs = 2500) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const found = list.find(pred);
    if (found) return found;
    await wait(25);
  }
  throw new Error('Timed out waiting for message; got: ' + JSON.stringify(list.map(m => m.type)));
}

// ---------- Part 1: Server, Security & Multi-Overlay Sync ----------
async function testServer() {
  const port = await freePort();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chatcats-test-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  const base = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}`;
  const K = 'k1';

  const child = spawn(process.execPath, ['--no-warnings=ExperimentalWarning', 'server/index.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      DB_PATH: dbPath,
      ADMIN_KEY: K,
      TWITCH_CHANNEL: '',
      KICK_CHANNEL: '',
      TWITCH_CLIENT_ID: '',
      TWITCH_CLIENT_SECRET: '',
      OPEN_ADMIN: '0',
      TUNNEL: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderr = '';
  child.stderr.on('data', d => { stderr += d.toString(); });

  const sockets = [];
  try {
    // Wait for server readiness
    let ready = false;
    for (let i = 0; i < 60; i++) {
      try {
        const r = await fetch(`${base}/api/status?key=${K}`);
        if (r.status === 200) { ready = true; break; }
      } catch { /* retry */ }
      await wait(50);
    }
    assert.ok(ready, `Server failed to start. stderr: ${stderr}`);

    // Auth gating
    assert.equal((await fetch(`${base}/api/status`)).status, 401);
    assert.equal((await fetch(`${base}/admin`)).status, 401);
    assert.equal((await fetch(`${base}/auth`)).status, 401);
    assert.equal((await fetch(`${base}/admin?key=${K}`)).status, 200);

    // Path traversal guard (raw HTTP path so client URL parser does not normalize .. away)
    const rawStatus = p => new Promise((resolve, reject) => {
      const req = http.get({ host: '127.0.0.1', port, path: p }, res => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject);
    });
    assert.equal(await rawStatus('/%2e%2e%2fserver/index.js'), 403);
    assert.equal(await rawStatus('/%2e%2e%2fpackage.json'), 403);
    assert.equal(await rawStatus('/%2e%2e%2foverlay2/secret'), 403);

    // /play query param preservation
    const playRedir = await fetch(`${base}/play?zoom=1.2`, { redirect: 'manual' });
    assert.equal(playRedir.status, 302);
    const loc = playRedir.headers.get('location') || '';
    assert.ok(loc.includes('zoom=1.2') && loc.includes('mode=play'), `bad /play redirect: ${loc}`);

    // Bounded readBody (413 Payload Too Large)
    const bigBody = JSON.stringify({ pad: 'a'.repeat(70000) });
    for (const ep of [`/api/settings?key=${K}`, `/api/chat?key=${K}`, `/api/redeems?key=${K}`]) {
      const r = await fetch(`${base}${ep}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: bigBody });
      assert.equal(r.status, 413, `expected 413 for ${ep}, got ${r.status}`);
    }

    // WebSocket connections & role gating
    const ov1 = await connectWs(wsUrl, 'overlay', K); sockets.push(ov1.ws);
    const ov2 = await connectWs(wsUrl, 'overlay', K); sockets.push(ov2.ws);
    const pl1 = await connectWs(wsUrl, 'play', ''); sockets.push(pl1.ws);
    const ad1 = await connectWs(wsUrl, 'admin', K); sockets.push(ad1.ws);
    const nohello = await connectWs(wsUrl, null, ''); sockets.push(nohello.ws);

    await waitForMsg(ov1.msgs, m => m.type === 'init');
    await waitForMsg(ov2.msgs, m => m.type === 'init');
    await waitForMsg(pl1.msgs, m => m.type === 'init');
    await waitForMsg(ad1.msgs, m => m.type === 'status');

    // Malformed & unauthorized messages must not crash or leak
    for (const bad of [
      { type: 'event', name: 'clearprops' },
      { type: 'chat', user: 5, msg: '!x' },
      { type: 'catgone', key: 'twitch:x' },
      { type: 'zones', zones: [] },
      { type: 'cat', key: {}, look: {} },
      { type: 'state', cats: [] },
    ]) {
      pl1.ws.send(JSON.stringify(bad));
      nohello.ws.send(JSON.stringify(bad));
    }
    pl1.ws.send('x'.repeat(9000)); // oversized frame for play role
    ov1.ws.send(JSON.stringify({ type: 'cat', key: {}, look: {} }));
    ov1.ws.send('not json');
    ad1.ws.send(JSON.stringify({ type: 'chat', user: { a: 1 }, msg: 5 }));
    await wait(120);
    assert.equal((await fetch(`${base}/api/status?key=${K}`)).status, 200);

    // Multi-overlay sync: props, zones, event, chat
    ov1.msgs.length = 0; ov2.msgs.length = 0; pl1.msgs.length = 0;
    ov2.ws.send(JSON.stringify({ type: 'props', props: [{ type: 'bowl', x: 1.5, z: -2.0 }, { type: 'invalid', x: 0, z: 0 }] }));
    const pOv1 = await waitForMsg(ov1.msgs, m => m.type === 'props');
    const pPl1 = await waitForMsg(pl1.msgs, m => m.type === 'props');
    assert.deepEqual(pOv1.props, [{ type: 'bowl', x: 1.5, z: -2.0 }]);
    assert.deepEqual(pPl1.props, [{ type: 'bowl', x: 1.5, z: -2.0 }]);
    assert.equal(ov2.msgs.some(m => m.type === 'props'), false, 'props should not echo back to sender');

    ov2.ws.send(JSON.stringify({ type: 'zones', zones: [{ x: 0.7, y: 0.6, w: 0.25, h: 0.3 }] }));
    const zOv1 = await waitForMsg(ov1.msgs, m => m.type === 'zones');
    assert.deepEqual(zOv1.zones, [{ x: 0.7, y: 0.6, w: 0.25, h: 0.3 }]);
    assert.equal(ov2.msgs.some(m => m.type === 'zones'), false, 'zones should not echo back to sender');

    ov2.ws.send(JSON.stringify({ type: 'event', name: 'fish' }));
    await waitForMsg(ov1.msgs, m => m.type === 'event' && m.name === 'fish');
    await waitForMsg(ov2.msgs, m => m.type === 'event' && m.name === 'fish');

    ov2.ws.send(JSON.stringify({ type: 'chat', user: 'Tester', msg: '!cat orange crown' }));
    const cOv1 = await waitForMsg(ov1.msgs, m => m.type === 'chat' && m.user === 'Tester');
    assert.equal(cOv1.platform, 'sim');
    assert.equal(cOv1.msg, '!cat orange crown');

    // !link round-trip + token restore on reconnect
    pl1.ws.send(JSON.stringify({ type: 'link' }));
    const lc = await waitForMsg(pl1.msgs, m => m.type === 'linkcode');
    assert.match(lc.code, /^\d{4}$/);

    const chatRes = await fetch(`${base}/api/chat?key=${K}&platform=twitch`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ user: 'TwitchPal', msg: `!link ${lc.code}` }),
    });
    assert.equal(chatRes.status, 200);
    const linked = await waitForMsg(pl1.msgs, m => m.type === 'linked');
    assert.equal(linked.key, 'twitch:twitchpal');
    assert.equal(linked.name, 'TwitchPal');

    pl1.ws.close();
    const pl2 = await connectWs(wsUrl, 'play', '', linked.token); sockets.push(pl2.ws);
    const relinked = await waitForMsg(pl2.msgs, m => m.type === 'linked');
    assert.equal(relinked.key, 'twitch:twitchpal');

    ov1.msgs.length = 0;
    pl2.ws.send(JSON.stringify({ type: 'cmd', cmd: '!meow' }));
    const linkedChat = await waitForMsg(ov1.msgs, m => m.type === 'chat' && m.key === 'twitch:twitchpal');
    assert.equal(linkedChat.msg, '!meow');

    // Simulated EventSub (redeem, sub, raid)
    const rMap = await fetch(`${base}/api/redeems?key=${K}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ 'Custom Cat': '!cat' }),
    });
    assert.equal(rMap.status, 200);

    ov1.msgs.length = 0;
    assert.equal((await fetch(`${base}/api/test?key=${K}&kind=redeem&user=Bob&reward=Custom+Cat&input=purple+crown`)).status, 200);
    const redeemChat = await waitForMsg(ov1.msgs, m => m.type === 'chat' && m.user === 'Bob');
    assert.equal(redeemChat.msg, '!cat purple crown');

    assert.equal((await fetch(`${base}/api/test?key=${K}&kind=sub&user=Subby&tier=1000`)).status, 200);
    await waitForMsg(ov1.msgs, m => m.type === 'twitch' && m.kind === 'sub' && m.user === 'Subby');

    assert.equal((await fetch(`${base}/api/test?key=${K}&kind=raid&user=Raider&viewers=35`)).status, 200);
    await waitForMsg(ov1.msgs, m => m.type === 'twitch' && m.kind === 'raid' && m.user === 'Raider' && m.viewers === 35);
  } finally {
    for (const s of sockets) try { s.close(); } catch {}
    if (child.exitCode == null) {
      child.kill();
      await new Promise(r => child.once('exit', r));
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

// ---------- Part 2: 3D Scene, Decal Bounds, Rooms & State Invariants ----------
function makeThreeStub() {
  class Vector2 { constructor(x = 0, y = 0) { this.x = x; this.y = y; } }
  class Vector3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
    distanceTo(v) { return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z); }
    project() { return new Vector3(this.x / 20, this.y / 10, 0.5 + this.z / 100); }
  }
  class Plane { constructor(normal, constant) { this.normal = normal; this.constant = constant; } }
  class Color {
    constructor(c = 0xffffff) { this.hex = typeof c === 'number' ? c : 0xffffff; }
    setHex(h) { this.hex = h; return this; }
    multiplyScalar() { return this; }
    lerp() { return this; }
    getHex() { return this.hex; }
  }
  class Obj {
    constructor() {
      this.children = []; this.parent = null;
      this.position = new Vector3(); this.rotation = new Vector3(); this.scale = { x: 1, y: 1, z: 1, set(x, y, z) { this.x = x; this.y = y; this.z = z; }, setScalar(s) { this.x = this.y = this.z = s; }, copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; } };
      this.visible = true; this.userData = {};
    }
    add(o) { if (o.parent) o.parent.remove(o); o.parent = this; this.children.push(o); }
    remove(o) { const i = this.children.indexOf(o); if (i >= 0) { this.children.splice(i, 1); o.parent = null; } }
  }
  class Group extends Obj {}
  class Scene extends Obj {}
  class Mesh extends Obj { constructor(geometry, material) { super(); this.geometry = geometry; this.material = material; this.renderOrder = 0; } }
  class BoxGeometry { constructor(w, h, d) { this.kind = 'box'; this.w = w; this.h = h; this.d = d; } }
  class PlaneGeometry { constructor(w, h) { this.kind = 'plane'; this.w = w; this.h = h; } }
  class CylinderGeometry { constructor(rt, rb, h, s) { this.kind = 'cyl'; this.rt = rt; this.rb = rb; this.h = h; this.s = s; } }
  class SphereGeometry { constructor(r, ws, hs) { this.kind = 'sphere'; this.r = r; this.ws = ws; this.hs = hs; } }
  class ConeGeometry { constructor(r, h, s) { this.kind = 'cone'; this.r = r; this.h = h; this.s = s; } }
  class TorusGeometry { constructor(r, t, rs, ts) { this.kind = 'torus'; this.r = r; this.t = t; this.rs = rs; this.ts = ts; } }
  class CircleGeometry { constructor(r, s) { this.kind = 'circle'; this.r = r; this.s = s; } }
  class MeshLambertMaterial { constructor(o = {}) { Object.assign(this, o); this.color = new Color(o.color); } }
  class MeshBasicMaterial { constructor(o = {}) { Object.assign(this, o); this.color = new Color(o.color); } }
  class PerspectiveCamera extends Obj {
    constructor(fov, aspect, near, far) { super(); this.fov = fov; this.aspect = aspect; this.near = near; this.far = far; }
    lookAt() {} updateProjectionMatrix() {} updateMatrixWorld() {}
  }
  class HemisphereLight extends Obj { constructor(s, g, i) { super(); this.color = new Color(s); this.intensity = i; } }
  class DirectionalLight extends Obj { constructor(c, i) { super(); this.color = new Color(c); this.intensity = i; } }
  class Raycaster {
    constructor() { this.ray = { intersectPlane: (_p, v) => { v.set(0, 0, 0); return true; }, at: (_d, v) => v.set(0, 0, -20) }; }
    setFromCamera() {}
  }
  class WebGLRenderer {
    constructor() { this.domElement = { toDataURL: () => 'data:image/jpeg;base64,' }; }
    setPixelRatio() {} setClearColor() {} setSize() {} render() {}
  }
  return { Vector2, Vector3, Plane, Color, Group, Scene, Mesh, BoxGeometry, PlaneGeometry, CylinderGeometry, SphereGeometry, ConeGeometry, TorusGeometry, CircleGeometry, MeshLambertMaterial, MeshBasicMaterial, PerspectiveCamera, HemisphereLight, DirectionalLight, Raycaster, WebGLRenderer };
}

function makeDomStub() {
  const makeEl = (tag = 'div') => {
    const el = {
      tagName: tag.toUpperCase(), style: {}, dataset: {}, children: [],
      classList: {
        _set: new Set(),
        add(...cs) { cs.forEach(c => this._set.add(c)); },
        remove(...cs) { cs.forEach(c => this._set.delete(c)); },
        toggle(c, f) { const on = f === undefined ? !this._set.has(c) : !!f; if (on) this._set.add(c); else this._set.delete(c); return on; },
        contains(c) { return this._set.has(c); },
      },
      appendChild(c) { this.children.push(c); return c; },
      prepend(c) { this.children.unshift(c); },
      remove() {},
      addEventListener() {},
      querySelector() { return makeEl('div'); },
      querySelectorAll(sel) { return sel === 'span' ? [makeEl('span'), makeEl('span')] : []; },
      get firstChild() { return this.children[0] || null; },
      get lastChild() { return this.children[this.children.length - 1] || null; },
      textContent: '', innerHTML: '', value: '', checked: false, hidden: false,
    };
    return el;
  };
  const els = new Map();
  const byId = id => { if (!els.has(id)) els.set(id, makeEl('div')); return els.get(id); };
  const body = makeEl('body');
  const head = makeEl('head');
  return {
    title: 'Chat Cats', body, head, activeElement: body,
    getElementById: byId,
    createElement: tag => makeEl(tag),
    querySelector: sel => sel.startsWith('#') ? byId(sel.slice(1)) : makeEl('div'),
    querySelectorAll: () => [],
  };
}

function checkDecalBounds(parentGroup, label) {
  const boxes = parentGroup.children.filter(m => m.geometry?.kind === 'box');
  const planes = parentGroup.children.filter(m => m.geometry?.kind === 'plane');
  for (const d of planes) {
    const { w, h } = d.geometry;
    const { x, y, z } = d.position;
    const rx = d.rotation.x, ry = d.rotation.y;
    const eps = 1e-4;
    let matched = false;
    for (const b of boxes) {
      const bx0 = b.position.x - b.geometry.w / 2, bx1 = b.position.x + b.geometry.w / 2;
      const by0 = b.position.y - b.geometry.h / 2, by1 = b.position.y + b.geometry.h / 2;
      const bz0 = b.position.z - b.geometry.d / 2, bz1 = b.position.z + b.geometry.d / 2;
      if (Math.abs(rx + Math.PI / 2) < 0.01) {
        // py face
        if (Math.abs(y - (by1 + 0.005)) < 0.01 && x - w / 2 >= bx0 - eps && x + w / 2 <= bx1 + eps && z - h / 2 >= bz0 - eps && z + h / 2 <= bz1 + eps) { matched = true; break; }
      } else if (Math.abs(ry - Math.PI / 2) < 0.01 || Math.abs(ry + Math.PI / 2) < 0.01) {
        // px / nx face
        const faceX = ry > 0 ? bx1 + 0.005 : bx0 - 0.005;
        if (Math.abs(x - faceX) < 0.01 && y - h / 2 >= by0 - eps && y + h / 2 <= by1 + eps && z - w / 2 >= bz0 - eps && z + w / 2 <= bz1 + eps) { matched = true; break; }
      } else {
        // pz / nz face
        const faceZ = Math.abs(ry) < 0.01 ? bz1 + 0.005 : bz0 - 0.005;
        if (Math.abs(z - faceZ) < 0.01 && x - w / 2 >= bx0 - eps && x + w / 2 <= bx1 + eps && y - h / 2 >= by0 - eps && y + h / 2 <= by1 + eps) { matched = true; break; }
      }
    }
    assert.ok(matched, `Overhanging or detached decal on ${label}: pos=(${x},${y},${z}) size=(${w},${h}) rot=(${rx},${ry})`);
  }
}

function testClientScene() {
  const src = fs.readFileSync(path.join(ROOT, 'overlay', 'cats.js'), 'utf8');
  const document = makeDomStub();
  const THREE = makeThreeStub();
  const timers = [];
  const sandbox = {
    THREE, document, window: null,
    location: { search: '', protocol: 'http:', host: 'localhost' },
    innerWidth: 1600, innerHeight: 900, devicePixelRatio: 1,
    URLSearchParams, performance: { now: () => 1000 }, Math, Number, String, Array, Object, Set, Map, JSON, Promise, Error,
    addEventListener() {},
    setTimeout(fn, ms) { const id = timers.length + 1; timers.push({ fn, ms }); return id; },
    clearTimeout() {},
    setInterval() { return 1; },
    clearInterval() {},
    requestAnimationFrame() { return 1; },
    fetch: () => Promise.reject(new Error('offline')),
    SFX: Object.assign(() => {}, { volume() {} }),
    console,
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(
    src + '\n;globalThis.__test = { Cat, cats, getProps:()=>props, getEnvGroup:()=>envGroup, setEnv, setHoliday, handleChat, spawnProp, removeProp, net, getObstacles:()=>obstacles, getHoliday:()=>holidayKind };',
    ctx,
    { filename: 'overlay/cats.js' },
  );
  const T = ctx.__test;

  // 1. Every species x pattern builds and all decals stay strictly inside host box faces
  const species = ['cat', 'dog', 'raccoon', 'otter'];
  const patterns = ['solid', 'tabby', 'tuxedo', 'calico', 'spotted', 'patch', 'tortie'];
  for (const sp of species) {
    for (const pat of patterns) {
      const cat = new T.Cat(`${sp}:${pat}`, pat, { species: sp, pattern: pat, body: 'orange', eyes: 'green', hat: 'crown', acc: 'glasses', size: 'fat', spots: 'peach' });
      checkDecalBounds(cat.body, `${sp}/${pat}/body`);
      checkDecalBounds(cat.head, `${sp}/${pat}/head`);
      cat.remove();
    }
  }

  // 2. Every room x holiday builds cleanly; living room books stay below bookcase top
  for (const env of ['none', 'bedroom', 'kitchen', 'living', 'garden']) {
    for (const hol of ['none', 'halloween', 'xmas']) {
      T.setEnv(env);
      T.setHoliday(hol);
      if (env === 'living') {
        const g = T.getEnvGroup();
        const books = g.children.filter(m => m.geometry?.kind === 'box' && m.position.x > 9.9 && m.position.x < 12.1 && m.geometry.w === 0.3 && m.geometry.d === 0.68);
        assert.equal(books.length, 20, 'expected 20 living room books');
        for (const bk of books) {
          const top = bk.position.y + bk.geometry.h / 2;
          assert.ok(top <= 4.90, `Book top ${top} pokes through bookcase roof (4.90)`);
        }
      }
      if (env === 'garden' && hol === 'xmas') {
        const trees = T.getProps().filter(p => p.type === 'tree');
        assert.equal(trees.length, 2, 'garden + xmas should have 2 distinct trees');
        const dist = Math.hypot(trees[0].x - trees[1].x, trees[0].z - trees[1].z);
        assert.ok(dist > 10, `garden + xmas trees overlap: dist=${dist}`);
      }
    }
  }

  // 3. setEnv preserves active holiday obstacles
  T.setHoliday('halloween');
  T.setEnv('bedroom');
  assert.ok(T.getObstacles().some(o => o.holiday), 'Halloween pumpkin colliders must survive room change');
  T.setHoliday('none');

  // 4. !name Biscuit persists across !cat crown restyle
  const sent = [];
  T.net.send = o => sent.push(o);
  T.handleChat('alice', '!cat orange tabby', 'twitch:alice');
  T.handleChat('alice', '!name Biscuit', 'twitch:alice');
  T.handleChat('alice', '!cat crown', 'twitch:alice');
  const catMsgs = sent.filter(m => m.type === 'cat' && m.key === 'twitch:alice');
  assert.equal(catMsgs.length, 3);
  assert.equal(catMsgs[2].name, 'Biscuit', '!cat restyle must preserve custom !name');

  // 5. Cat.shadow stays pinned to ground height during jump()
  const jumper = T.cats.get('twitch:alice');
  jumper.elev = 0.9;
  jumper.g.position.y = 0.9;
  jumper.jump();
  jumper.update(0.25, 10);
  assert.ok(jumper.g.position.y > 1.5, 'cat should be airborne during jump');
  assert.ok(Math.abs((jumper.g.position.y + jumper.shadow.position.y) - 0.918) < 1e-4, 'shadow must stay pinned at groundY + 0.018');
}

await testServer();
testClientScene();
console.log('ALL TESTS PASSED');
