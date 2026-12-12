import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import WebSocket, { WebSocketServer } from 'ws';

import { openDb } from '../server/db.js';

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

function connectWs(url, role, key, extra = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const msgs = [];
    ws.on('message', b => msgs.push(JSON.parse(b.toString())));
    ws.on('error', reject);
    ws.on('open', () => {
      if (role) ws.send(JSON.stringify({ type: 'hello', role, key, ...extra }));
      resolve({ ws, msgs });
    });
  });
}

async function waitForMsg(list, pred, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const found = list.find(pred);
    if (found) return found;
    await wait(25);
  }
  throw new Error('Timed out waiting for message; got: ' + JSON.stringify(list.map(m => m.type)));
}

// ---------- Mock Twitch IRC + OAuth/Helix Servers ----------
async function startMockTwitch() {
  const ircPort = await freePort();
  const apiPort = await freePort();

  const ircWss = new WebSocketServer({ host: '127.0.0.1', port: ircPort });
  let ircClient = null;
  const ircReceived = [];
  ircWss.on('connection', ws => {
    ircClient = ws;
    ws.on('message', buf => {
      for (const line of buf.toString().split(/\r?\n/).filter(Boolean)) {
        ircReceived.push(line);
        if (line.startsWith('JOIN ')) ws.send(':tmi.twitch.tv 001 justinfan1 :Welcome\r\n');
      }
    });
  });

  const helixCalls = [];
  const createdRewards = [];
  let pollCount = 0;

  const apiSrv = http.createServer((req, res) => {
    let body = '';
    req.on('data', d => { body += d; });
    req.on('end', () => {
      const u = new URL(req.url, `http://127.0.0.1:${apiPort}`);
      helixCalls.push({ method: req.method, path: u.pathname, query: u.search, body });
      res.setHeader('content-type', 'application/json');

      if (u.pathname === '/oauth2/device') {
        return res.end(JSON.stringify({
          device_code: 'dev_123',
          user_code: 'ABCD-1234',
          verification_uri: 'https://www.twitch.tv/activate',
          expires_in: 600,
          interval: 30,
        }));
      }
      if (u.pathname === '/oauth2/token') {
        const params = new URLSearchParams(body);
        if (params.get('grant_type') === 'refresh_token') {
          return res.end(JSON.stringify({ access_token: 'refreshed_tok', refresh_token: 'ref_2', expires_in: 3600 }));
        }
        pollCount++;
        if (pollCount === 1) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ message: 'authorization_pending' }));
        }
        return res.end(JSON.stringify({
          access_token: 'dcf_access_tok',
          refresh_token: 'dcf_refresh_tok',
          expires_in: 3600,
          scope: ['user:read:chat', 'user:write:chat', 'channel:manage:redemptions'],
        }));
      }
      if (u.pathname === '/helix/users') {
        return res.end(JSON.stringify({ data: [{ id: '999', login: 'streamer', display_name: 'Streamer' }] }));
      }
      if (u.pathname === '/helix/channel_points/custom_rewards' && req.method === 'GET') {
        return res.end(JSON.stringify({ data: createdRewards }));
      }
      if (u.pathname === '/helix/channel_points/custom_rewards' && req.method === 'POST') {
        const j = JSON.parse(body || '{}');
        const rw = { id: 'rw_' + (createdRewards.length + 1), ...j };
        createdRewards.push(rw);
        return res.end(JSON.stringify({ data: [rw] }));
      }
      if (u.pathname === '/helix/chat/messages' && req.method === 'POST') {
        return res.end(JSON.stringify({ data: [{ message_id: 'm1', is_sent: true }] }));
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ error: 'not found' }));
    });
  });
  await new Promise(r => apiSrv.listen(apiPort, '127.0.0.1', r));

  return {
    ircUrl: `ws://127.0.0.1:${ircPort}`,
    idUrl: `http://127.0.0.1:${apiPort}/oauth2`,
    apiUrl: `http://127.0.0.1:${apiPort}/helix`,
    getIrcClient: () => ircClient,
    ircReceived,
    helixCalls,
    createdRewards,
    close: async () => {
      ircWss.close();
      await new Promise(r => apiSrv.close(r));
    },
  };
}

// ---------- Part 1: SQLite v1 -> v2 Migration & DB Unit Tests ----------
function testDatabaseV2() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chatcats-db-'));
  const dbPath = path.join(tmpDir, 'legacy.sqlite');
  let db = null;
  try {
    // Seed a v1 database with legacy kv.links JSON blob & weak rels
    const raw = new DatabaseSync(dbPath);
    raw.exec(`
      CREATE TABLE kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
      CREATE TABLE cats (key TEXT PRIMARY KEY, name TEXT NOT NULL, look TEXT NOT NULL, last INTEGER NOT NULL, x REAL, z REAL);
      CREATE TABLE stats (key TEXT NOT NULL, stat TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(key, stat));
      CREATE TABLE rels (pair TEXT PRIMARY KEY, d REAL NOT NULL);
      CREATE TABLE usage (day TEXT PRIMARY KEY, commands INTEGER NOT NULL DEFAULT 0, minutes INTEGER NOT NULL DEFAULT 0, events INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE chatters (day TEXT NOT NULL, key TEXT NOT NULL, PRIMARY KEY(day, key));
      PRAGMA user_version = 1;
    `);
    raw.prepare('INSERT INTO kv (k, v) VALUES (?, ?)').run('links', JSON.stringify({
      tok_abc: { key: 'twitch:alice', user: 'Alice', platform: 'twitch', id: 'alice', t: Date.now() },
    }));
    raw.prepare('INSERT INTO rels (pair, d) VALUES (?, ?)').run('twitch:alice|twitch:bob', 0.02);
    raw.prepare('INSERT INTO rels (pair, d) VALUES (?, ?)').run('twitch:alice|twitch:cara', 0.65);
    raw.close();

    // Open with v2 openDb() -> migrates automatically
    db = openDb(dbPath);
    assert.equal(db.userVersion(), 2, 'SQLite user_version must migrate to 2');

    // Legacy kv.links migrated into links table
    const lnk = db.getLink('tok_abc');
    assert.equal(lnk?.key, 'twitch:alice');
    assert.equal(db.get('links', null), null, 'legacy kv.links key should be deleted after migration');

    // Weak rel pruned, strong rel preserved
    const rels = db.rels();
    assert.equal(Object.keys(rels).length, 1);
    assert.equal(rels['twitch:alice|twitch:cara'], 0.65);

    // Nested tx() commit + rollback
    db.tx(() => {
      db.set('outer', 1);
      try {
        db.tx(() => {
          db.set('inner_fail', 2);
          throw new Error('boom');
        });
      } catch { /* expected */ }
      db.set('outer_after', 3);
    });
    assert.equal(db.get('outer'), 1);
    assert.equal(db.get('inner_fail', null), null, 'nested savepoint rollback must undo inner write');
    assert.equal(db.get('outer_after'), 3);

    // Batched setPositions(200 cats) + recentCats returning lvl from stats.cmds
    const rows = [];
    for (let i = 0; i < 200; i++) {
      const key = `twitch:cat${i}`;
      db.saveCat(key, `Cat${i}`, { body: 'orange' });
      rows.push([key, i * 0.1, -i * 0.05]);
    }
    db.setPositions(rows);
    for (let i = 0; i < 15; i++) db.bump('twitch:cat0', 'cmds');
    const recent = db.recentCats(24 * 3600_000, 200);
    const c0 = recent.find(c => c.key === 'twitch:cat0');
    assert.ok(c0 && c0.lvl >= 1, `recentCats must include lvl from stats.cmds, got ${c0?.lvl}`);
    assert.equal(c0.x, 0);
    const c10 = recent.find(c => c.key === 'twitch:cat10');
    assert.ok(Math.abs(c10.x - 1.0) < 1e-6);
  } finally {
    try { db?.close(); } catch {}
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

// ---------- Part 2: Server, Security, IRC, Moderation, DCF, Hub Failover ----------
async function testServer() {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chatcats-data-'));
  const base = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}`;
  const K = 'k1';
  const mock = await startMockTwitch();

  const child = spawn(process.execPath, ['--no-warnings=ExperimentalWarning', 'server/index.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      CHATCATS_DATA_DIR: dataDir,
      ADMIN_KEY: K,
      TWITCH_CHANNEL: '',
      KICK_CHANNEL: '',
      TWITCH_CLIENT_ID: 'pub_client_123',
      TWITCH_CLIENT_SECRET: '',
      TWITCH_IRC_URL: mock.ircUrl,
      TWITCH_ID_URL: mock.idUrl,
      TWITCH_API_URL: mock.apiUrl,
      TWITCH_EVENTSUB_URL: 'ws://127.0.0.1:1', // disabled in test
      PRIMARY_LEASE_MS: '600',
      WS_PING_MS: '1500',
      COOLDOWN_MS: '0',
      PUBLIC_URL: 'https://play.example.test',
      OPEN_ADMIN: '0',
      TUNNEL: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderr = '';
  child.stderr.on('data', d => { stderr += d.toString(); });
  const sockets = [];

  try {
    let ready = false;
    for (let i = 0; i < 60; i++) {
      try {
        const r = await fetch(`${base}/api/status?key=${K}`);
        if (r.status === 200) { ready = true; break; }
      } catch { /* retry */ }
      await wait(50);
    }
    assert.ok(ready, `Server failed to start. stderr: ${stderr}`);
    assert.ok(fs.existsSync(path.join(dataDir, 'chatcats.sqlite')), 'CHATCATS_DATA_DIR must hold chatcats.sqlite');

    // Auth gating & local vendored assets
    assert.equal((await fetch(`${base}/api/status`)).status, 401);
    assert.equal((await fetch(`${base}/admin`)).status, 401);
    assert.equal((await fetch(`${base}/admin?key=${K}`)).status, 200);
    assert.equal((await fetch(`${base}/admin?dock=1&key=${K}`)).status, 200);
    assert.equal((await fetch(`${base}/vendor/three.module.js`)).status, 200);
    assert.equal((await fetch(`${base}/vendor/three.core.js`)).status, 200);
    const fontRes = await fetch(`${base}/vendor/nunito-latin.woff2`);
    assert.equal(fontRes.status, 200);
    assert.equal(fontRes.headers.get('content-type'), 'font/woff2');

    // Path traversal guard
    const rawStatus = p => new Promise((resolve, reject) => {
      const req = http.get({ host: '127.0.0.1', port, path: p }, res => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject);
    });
    assert.equal(await rawStatus('/%2e%2e%2fserver/index.js'), 403);
    assert.equal(await rawStatus('/%2e%2e%2fpackage.json'), 403);

    // /play query param preservation
    const playRedir = await fetch(`${base}/play?zoom=1.2`, { redirect: 'manual' });
    assert.equal(playRedir.status, 302);
    const loc = playRedir.headers.get('location') || '';
    assert.ok(loc.includes('zoom=1.2') && loc.includes('mode=play'), `bad /play redirect: ${loc}`);

    // Bounded readBody (413)
    const bigBody = JSON.stringify({ pad: 'a'.repeat(70000) });
    for (const ep of [`/api/settings?key=${K}`, `/api/chat?key=${K}`, `/api/webhook/alert?key=${K}`]) {
      const r = await fetch(`${base}${ep}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: bigBody });
      assert.equal(r.status, 413, `expected 413 for ${ep}, got ${r.status}`);
    }

    // WS Primary election: normal overlay vs headless OBS overlay
    const ovBrowser = await connectWs(wsUrl, 'overlay', K, { headless: false }); sockets.push(ovBrowser.ws);
    await waitForMsg(ovBrowser.msgs, m => m.type === 'init');
    await waitForMsg(ovBrowser.msgs, m => m.type === 'role' && m.primary === true);

    const ovObs = await connectWs(wsUrl, 'overlay', K, { headless: true }); sockets.push(ovObs.ws);
    await waitForMsg(ovObs.msgs, m => m.type === 'init');
    await waitForMsg(ovObs.msgs, m => m.type === 'role' && m.primary === true);
    await waitForMsg(ovBrowser.msgs, m => m.type === 'role' && m.primary === false);

    // Play init omits rels and zones
    const pl1 = await connectWs(wsUrl, 'play', ''); sockets.push(pl1.ws);
    const initPl = await waitForMsg(pl1.msgs, m => m.type === 'init');
    assert.equal(initPl.rels, undefined, 'play init must omit rels');
    assert.equal(initPl.zones, undefined, 'play init must omit zones');

    // Roster + compact state forwarding
    ovObs.ws.send(JSON.stringify({ type: 'roster', cats: [[1, 'twitch:alice', 'Alice', 'orange/green/solid/none/adult/cat/none//none', 0]] }));
    await waitForMsg(pl1.msgs, m => m.type === 'roster' && m.cats.length === 1);
    ovObs.ws.send(JSON.stringify({ type: 'state', cats: [[1, 1.2, -0.4, 0, 0, 0]] }));
    await waitForMsg(pl1.msgs, m => m.type === 'state' && m.cats.length === 1);

    // Primary lease stall failover (> PRIMARY_LEASE_MS = 600ms)
    ovBrowser.msgs.length = 0;
    await waitForMsg(ovBrowser.msgs, m => m.type === 'role' && m.primary === true, 2500);

    // Props sync including new v0.3.0 prop types (tower, cafetable, hurdle, tunnel)
    ovObs.msgs.length = 0; pl1.msgs.length = 0;
    ovBrowser.ws.send(JSON.stringify({
      type: 'props',
      props: [
        { type: 'tower', x: 2, z: -1 },
        { type: 'cafetable', x: -2, z: 1 },
        { type: 'invalid', x: 0, z: 0 },
      ],
    }));
    const pObs = await waitForMsg(ovObs.msgs, m => m.type === 'props');
    assert.deepEqual(pObs.props, [{ type: 'tower', x: 2, z: -1 }, { type: 'cafetable', x: -2, z: 1 }]);

    // Live channel hot-swap -> connects to mock Twitch IRC WS
    const setRes = await fetch(`${base}/api/settings?key=${K}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ twitchChannel: 'testchan', blockedWords: ['badword'] }),
    });
    assert.equal(setRes.status, 200);
    for (let i = 0; i < 40 && !mock.getIrcClient(); i++) await wait(25);
    assert.ok(mock.getIrcClient(), 'live channel hot-swap must connect to Twitch IRC WS');
    await wait(80);
    assert.ok(mock.ircReceived.some(l => l === 'JOIN #testchan'), 'must JOIN #testchan');

    // PING -> PONG
    mock.getIrcClient().send('PING :tmi.twitch.tv\r\n');
    await wait(80);
    assert.ok(mock.ircReceived.some(l => l === 'PONG :tmi.twitch.tv'), 'must answer IRC PING with PONG');

    // PRIVMSG + duplicate msgId dedup + CLEARMSG !name revert + CLEARCHAT ban purge
    ovBrowser.msgs.length = 0;
    mock.getIrcClient().send('@id=msg1;display-name=Alice :alice!alice@alice.tmi.twitch.tv PRIVMSG #testchan :!cat orange\r\n');
    mock.getIrcClient().send('@id=msg1;display-name=Alice :alice!alice@alice.tmi.twitch.tv PRIVMSG #testchan :!cat orange\r\n');
    await waitForMsg(ovBrowser.msgs, m => m.type === 'chat' && m.user === 'Alice');
    await wait(80);
    assert.equal(ovBrowser.msgs.filter(m => m.type === 'chat' && m.user === 'Alice').length, 1, 'duplicate msgId must be deduped');

    // Blocked word on !name is dropped
    ovBrowser.msgs.length = 0;
    mock.getIrcClient().send('@id=msg2;display-name=Alice :alice!alice@alice.tmi.twitch.tv PRIVMSG #testchan :!name b4dw0rd\r\n');
    await wait(80);
    assert.equal(ovBrowser.msgs.filter(m => m.type === 'chat' && m.msg.includes('!name')).length, 0, 'leetspeak blocked word must be filtered');

    // Valid !name then CLEARMSG reverts it
    mock.getIrcClient().send('@id=msg3;display-name=Alice :alice!alice@alice.tmi.twitch.tv PRIVMSG #testchan :!name Mochi\r\n');
    await waitForMsg(ovBrowser.msgs, m => m.type === 'chat' && m.msg === '!name Mochi');
    mock.getIrcClient().send('@target-msg-id=msg3 :tmi.twitch.tv CLEARMSG #testchan :!name Mochi\r\n');
    const modRevert = await waitForMsg(ovBrowser.msgs, m => m.type === 'mod' && m.action === 'rename');
    assert.equal(modRevert.key, 'twitch:alice');
    assert.equal(modRevert.name, 'Alice');

    // CLEARCHAT ban purges user
    mock.getIrcClient().send(':tmi.twitch.tv CLEARCHAT #testchan :alice\r\n');
    const modPurge = await waitForMsg(ovBrowser.msgs, m => m.type === 'mod' && m.action === 'purge');
    assert.equal(modPurge.key, 'twitch:alice');

    // Admin /api/mod clear_name & evict + housePets
    assert.equal((await fetch(`${base}/api/mod?key=${K}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'clear_name', key: 'twitch:alice' }),
    })).status, 200);
    assert.equal((await fetch(`${base}/api/mod?key=${K}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'evict', key: 'twitch:alice' }),
    })).status, 200);

    const hpRes = await fetch(`${base}/api/housepets?key=${K}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ housePets: [{ key: 'house:bean', name: 'Bean', look: { species: 'fox', body: 'orange' } }] }),
    });
    assert.equal(hpRes.status, 200);
    assert.equal((await hpRes.json()).housePets.length, 1);

    // Webhook alerts (StreamElements / Ko-fi)
    ovBrowser.msgs.length = 0;
    const whRes = await fetch(`${base}/api/webhook/alert?key=${K}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'tip', user: 'KofiFan', amount: 10 }),
    });
    assert.equal(whRes.status, 200);
    await waitForMsg(ovBrowser.msgs, m => m.type === 'twitch' && m.kind === 'cheer' && m.user === 'KofiFan');

    // DCF Auth flow: start -> poll (pending) -> poll (connected) -> install starter rewards -> !play auto-reply
    const dcfStart = await (await fetch(`${base}/api/twitch/device?key=${K}`, { method: 'POST' })).json();
    assert.equal(dcfStart.userCode, 'ABCD-1234');
    const p1 = await (await fetch(`${base}/api/twitch/device?poll=1&key=${K}`)).json();
    assert.equal(p1.connected, false);
    assert.equal(p1.device?.status, 'pending');
    const p2 = await (await fetch(`${base}/api/twitch/device?poll=1&key=${K}`)).json();
    assert.equal(p2.connected, true);
    const twInfo = await (await fetch(`${base}/api/twitch?key=${K}`)).json();
    assert.equal(twInfo.user?.login, 'streamer');

    const inst = await (await fetch(`${base}/api/twitch/install-rewards?key=${K}`, { method: 'POST' })).json();
    assert.equal(inst.ok, true);
    assert.equal(inst.created.length, 5, 'should install all 5 starter rewards');

    mock.getIrcClient().send('@id=msg4;display-name=Bob :bob!bob@bob.tmi.twitch.tv PRIVMSG #testchan :!play\r\n');
    await wait(120);
    assert.ok(mock.helixCalls.some(c => c.path === '/helix/chat/messages'), '!play must send Helix chat reply when connected');

    // !link round-trip + reconnect
    pl1.ws.send(JSON.stringify({ type: 'link' }));
    const lc = await waitForMsg(pl1.msgs, m => m.type === 'linkcode');
    assert.match(lc.code, /^\d{4}$/);
    await fetch(`${base}/api/chat?key=${K}&platform=twitch`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ user: 'TwitchPal', msg: `!link ${lc.code}` }),
    });
    const linked = await waitForMsg(pl1.msgs, m => m.type === 'linked');
    assert.equal(linked.key, 'twitch:twitchpal');
  } finally {
    for (const s of sockets) try { s.close(); } catch {}
    if (child.exitCode == null) {
      child.kill();
      await new Promise(r => child.once('exit', r));
    }
    await mock.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

// ---------- Part 3: Direct Client ESM Tests (Real Three.js 0.187.0) ----------
function checkDecalAudit(group, label) {
  const audit = group?.userData?.decalAudit;
  if (!audit) return;
  const { boxes, decals } = audit;
  const eps = 1e-3;
  for (const d of decals) {
    let matched = false;
    for (const b of boxes) {
      const bx0 = b.x - b.w / 2, bx1 = b.x + b.w / 2;
      const by0 = b.y - b.h / 2, by1 = b.y + b.h / 2;
      const bz0 = b.z - b.d / 2, bz1 = b.z + b.d / 2;
      if (d.face === 'py') {
        if (Math.abs(d.y - (by1 + 0.005)) < 0.015 && d.x - d.w / 2 >= bx0 - eps && d.x + d.w / 2 <= bx1 + eps && d.z - d.h / 2 >= bz0 - eps && d.z + d.h / 2 <= bz1 + eps) { matched = true; break; }
      } else if (d.face === 'px' || d.face === 'nx') {
        const fx = d.face === 'px' ? bx1 + 0.005 : bx0 - 0.005;
        if (Math.abs(d.x - fx) < 0.015 && d.y - d.h / 2 >= by0 - eps && d.y + d.h / 2 <= by1 + eps && d.z - d.w / 2 >= bz0 - eps && d.z + d.w / 2 <= bz1 + eps) { matched = true; break; }
      } else {
        const fz = d.face === 'pz' ? bz1 + 0.005 : bz0 - 0.005;
        if (Math.abs(d.z - fz) < 0.015 && d.x - d.w / 2 >= bx0 - eps && d.x + d.w / 2 <= bx1 + eps && d.y - d.h / 2 >= by0 - eps && d.y + d.h / 2 <= by1 + eps) { matched = true; break; }
      }
    }
    assert.ok(matched, `Overhanging or detached decal on ${label}: ${JSON.stringify(d)}`);
  }
}

async function testClientEsm() {
  const { S } = await import('../overlay/src/state.js');
  const { particles } = await import('../overlay/src/scene.js');
  const { SPECIES, PATTERNS, HATS, ACCS, COMPANIONS } = await import('../overlay/src/species.js');
  const { setEnv, setHoliday } = await import('../overlay/src/rooms.js');
  const { Cat, handleChat } = await import('../overlay/src/cat.js');
  const { events, syncHousePets, handlePoke, handleTwitch } = await import('../overlay/src/events.js');
  const { race, startBossVac, bapBossVac, endBossVac } = await import('../overlay/src/games.js');
  const sched = await import('../overlay/src/scheduler.js');
  const proto = await import('../overlay/src/protocol.js');

  S.UNLOCK_ALL = true;

  // 1. Protocol pack/unpack round-trip
  const packed = proto.packFlags('sleep', true, true, false);
  const unpacked = proto.unpackFlags(packed);
  assert.deepEqual(unpacked, { state: 'sleep', jumping: true, inBox: true, afk: false });

  // 2. All 6 species x 7 patterns + all hats/accs/companions build with zero overhanging decals
  const spNames = Object.keys(SPECIES);
  assert.equal(spNames.length, 6, 'expected 6 species');
  for (const sp of spNames) {
    for (const pat of PATTERNS) {
      const c = new Cat(`${sp}:${pat}`, pat, { species: sp, pattern: pat, body: 'orange', eyes: 'green', hat: 'crown', acc: 'glasses', size: 'fat', spots: 'peach' });
      checkDecalAudit(c.body, `${sp}/${pat}/body`);
      checkDecalAudit(c.head, `${sp}/${pat}/head`);
      c.remove();
    }
  }
  for (const hat of HATS) {
    const c = new Cat(`hat:${hat}`, hat, { species: 'cat', pattern: 'solid', body: 'orange', eyes: 'green', hat, acc: 'none', size: 'adult' });
    assert.ok(c.head, `hat ${hat} failed to build`);
    c.remove();
  }
  for (const acc of ACCS) {
    if (acc === 'noacc') continue;
    const c = new Cat(`acc:${acc}`, acc, { species: 'fox', pattern: 'solid', body: 'orange', eyes: 'green', hat: 'none', acc, size: 'adult' });
    assert.ok(c.body, `acc ${acc} failed to build`);
    c.remove();
  }
  for (const comp of COMPANIONS) {
    if (comp === 'none' || comp === 'nocompanion') continue;
    const c = new Cat(`comp:${comp}`, comp, { species: 'bunny', body: 'white', companion: comp }, { lvl: 10 });
    assert.ok(c.companionMesh, `companion ${comp} must attach at lvl 10`);
    c.remove();
  }

  // 3. All 7 rooms x 3 holidays build cleanly; garden+xmas trees invariant
  for (const env of ['none', 'bedroom', 'kitchen', 'living', 'garden', 'cafe', 'rooftop']) {
    for (const hol of ['none', 'halloween', 'xmas']) {
      setEnv(env);
      setHoliday(hol);
      if (env === 'garden' && hol === 'xmas') {
        const trees = S.props.filter(p => p.type === 'tree');
        assert.equal(trees.length, 2, 'garden + xmas must have 2 distinct trees');
        assert.ok(Math.hypot(trees[0].x - trees[1].x, trees[0].z - trees[1].z) > 10);
      }
    }
  }
  setHoliday('halloween');
  setEnv('cafe');
  assert.ok(S.obstacles.some(o => o.holiday), 'Halloween obstacles must survive room change');
  setHoliday('none');

  // 4. !name persists across !cat restyle
  const sent = [];
  S.net.send = o => sent.push(o);
  handleChat('alice', '!cat orange tabby', 'twitch:alice');
  handleChat('alice', '!name Biscuit', 'twitch:alice');
  handleChat('alice', '!cat crown', 'twitch:alice');
  const catMsgs = sent.filter(m => m.type === 'cat' && m.key === 'twitch:alice');
  assert.equal(catMsgs[catMsgs.length - 1].name, 'Biscuit');

  // 5. Cat.shadow stays pinned to groundY + 0.018 during jump()
  const jumper = S.cats.get('twitch:alice');
  jumper.elev = 0.9;
  jumper.g.position.y = 0.9;
  jumper.jump();
  jumper.update(0.25, 10);
  assert.ok(jumper.g.position.y > 1.5, 'cat should be airborne during jump');
  assert.ok(Math.abs((jumper.g.position.y + jumper.shadow.position.y) - 0.918) < 1e-4, 'shadow must stay pinned');

  // 6. Visible hunger ear-droop (> 0.85) + resetAnim()
  jumper.hunger = 0.95;
  jumper.state = 'idle';
  jumper.anim = null;
  jumper.inBox = false;
  jumper.update(0.25, 11);
  assert.ok(jumper.ears[0].rotation.z < -0.15, `hungry cat ears must droop, got ${jumper.ears[0].rotation.z}`);
  jumper.resetAnim();
  assert.equal(jumper.ears[0].rotation.z, 0);

  // 7. Scheduler cancellation: !pet followed by race cancels scoped timer and cleans up noCollide
  handleChat('bob', '!dog brown solid', 'twitch:bob');
  handleChat('alice', '!pet @bob', 'twitch:alice');
  const alice = S.cats.get('twitch:alice');
  assert.equal(alice.state, 'walk');
  let staleFired = false;
  sched.after(0.5, () => { staleFired = true; }, alice);
  race.start({ joinSecs: 5 });
  race.join(alice);
  sched.tick(1.0);
  assert.equal(staleFired, false, 'joining race must cancel pending per-cat scoped timers');
  race.end();
  assert.equal(alice.noCollide, false, 'race.end() must reset noCollide');
  sched.clearAll();

  // 8. House Pets eviction immunity under MAX_CATS
  S.MAX_CATS = 3;
  syncHousePets([{ key: 'house:bean', name: 'Bean', look: { species: 'fox', body: 'orange' } }]);
  assert.ok(S.cats.has('house:bean'));
  for (let i = 0; i < 6; i++) handleChat(`u${i}`, '!cat orange', `twitch:u${i}`);
  assert.ok(S.cats.has('house:bean'), 'House Pet must never be evicted when MAX_CATS is exceeded');
  S.MAX_CATS = 30;

  // 9. Raid Parade 2.0 visitor-to-chatter conversion
  handleTwitch({ kind: 'raid', user: 'BigRaider', viewers: 15 });
  sched.tick(1.0);
  const visCountBefore = [...S.cats.values()].filter(c => c.visitor).length;
  assert.ok(visCountBefore >= 2, 'raid must spawn captain + crew visitors');
  handleChat('raiderfan', '!cat orange', 'twitch:raiderfan');
  const visCountAfter = [...S.cats.values()].filter(c => c.visitor).length;
  assert.equal(visCountAfter, visCountBefore - 1, 'chatter speaking during raid must convert a visitor cat');
  assert.ok(S.cats.has('twitch:raiderfan'), 'converted visitor must become chatter cat');

  // 10. Boss Vacuum damage via !bap and handlePoke + Pomodoro + Steeplechase + ParticlePool
  startBossVac();
  assert.ok(S.bossVac && S.bossVac.hp > 0);
  const hp0 = S.bossVac.hp;
  bapBossVac(S.cats.get('twitch:raiderfan'));
  assert.ok(S.bossVac.hp < hp0, '!bap must damage Boss Vacuum');
  const hp1 = S.bossVac.hp;
  handlePoke(S.bossVac.mesh.position.x, S.bossVac.mesh.position.z);
  assert.ok(S.bossVac.hp < hp1, 'handlePoke near Boss Vacuum must damage it');
  endBossVac(false);
  assert.equal(S.bossVac, null);

  events.pomodoro();
  assert.equal(S.pomodoro.on, true, 'pomodoro must activate');
  events.pomodoro();
  assert.equal(S.pomodoro.on, false, 'second pomodoro toggles off');

  events.steeplechase();
  assert.equal(race.steeple, true, 'steeplechase must set race.steeple');
  race.end();

  particles.clear();
  particles.spawn({ x: 0, y: 2, z: 0, color: 0xffd166 });
  particles.update(0.1, 1.0);
  assert.equal(particles.mesh.count, 1, 'ParticlePool InstancedMesh should render 1 active particle');
  sched.clearAll();
}

testDatabaseV2();
await testServer();
await testClientEsm();
console.log('ALL TESTS PASSED');
