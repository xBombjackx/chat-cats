// WebSocket Hub: role auth, primary overlay lease election + failover, secondary auto-mirror,
// 30s ping/pong zombie reaper, bufferedAmount backpressure drop, and roster + compact 8Hz state forwarding.
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';

const ALLOWED = {
  overlay: ['state', 'roster', 'tick', 'cat', 'catgone', 'props', 'zones', 'banner', 'race', 'stat', 'rel', 'photo', 'pos', 'event', 'chat'],
  admin: ['chat', 'event'],
  play: ['poke', 'cmd', 'link', 'unlink'],
};
const PROP_TYPES = new Set(['bowl', 'water', 'toy', 'post', 'box', 'perch', 'tower', 'cafetable', 'hurdle', 'tunnel']);
const STATS = ['naps', 'pets', 'zoomies', 'wins', 'boops', 'cmds'];
const isStr = v => typeof v === 'string' && v.length > 0 && v.length < 200;

export function createHub({
  server,
  db,
  cfg,
  status,
  key: adminKey,
  maxPlayers = 50,
  pingIntervalMs = 30_000,
  leaseTimeoutMs = 3500,
  backpressureBytes = 65_536,
  initPayload,
  onChat,
  onFireEvent,
  onRace,
  onSavePhoto,
  checkName,
  lastCmd,
}) {
  const wss = new WebSocketServer({ server, maxPayload: 4 * 1024 * 1024 });
  const clients = new Set();
  const pendingLinks = new Map(); // code -> { c, exp }
  let primary = null;
  let latestRoster = null; // raw JSON string of { type: 'roster', cats: [...] }

  function rawSend(c, str, droppable = false) {
    if (c.ws.readyState !== 1) return;
    if (droppable && c.ws.bufferedAmount > backpressureBytes) return;
    c.ws.send(str);
  }

  function broadcast(objOrStr, role, opts = {}) {
    const s = typeof objOrStr === 'string' ? objOrStr : JSON.stringify(objOrStr);
    const droppable = !!opts.droppable;
    for (const c of clients) {
      if (!role || c.role === role) rawSend(c, s, droppable);
    }
  }

  function broadcastExcept(sender, objOrStr, roles, opts = {}) {
    const s = typeof objOrStr === 'string' ? objOrStr : JSON.stringify(objOrStr);
    const droppable = !!opts.droppable;
    for (const o of clients) {
      if (o !== sender && roles.includes(o.role)) rawSend(o, s, droppable);
    }
  }

  function broadcastMirrors(rawStr, droppable = false) {
    for (const c of clients) {
      if (c === primary) continue;
      if (c.role === 'play' || c.role === 'overlay') rawSend(c, rawStr, droppable);
    }
  }

  function sendStatus() { broadcast({ type: 'status', ...status }, 'admin'); }
  function sendWatchers() {
    const mirrors = Math.max(0, status.overlays - 1);
    broadcast({ type: 'watchers', n: status.players + mirrors }, 'overlay');
  }

  function notifyRoles() {
    for (const c of clients) {
      if (c.role === 'overlay' && c.ws.readyState === 1) {
        c.ws.send(JSON.stringify({ type: 'role', primary: c === primary }));
      }
    }
  }

  function electPrimary(exclude = null) {
    const overlays = [...clients].filter(c => c.role === 'overlay' && c !== exclude && c.ws.readyState === 1);
    if (!overlays.length) {
      primary = null;
      return;
    }
    const now = Date.now();
    // Prefer headless (?ui=0 OBS) over interactive UI tabs, and non-stalled over stalled.
    overlays.sort((a, b) => {
      const aFresh = (now - (a.lastTick || 0)) <= leaseTimeoutMs ? 1 : 0;
      const bFresh = (now - (b.lastTick || 0)) <= leaseTimeoutMs ? 1 : 0;
      if (aFresh !== bFresh) return bFresh - aFresh;
      const aHead = a.headless ? 1 : 0;
      const bHead = b.headless ? 1 : 0;
      if (aHead !== bHead) return bHead - aHead;
      return (a.joinedAt || 0) - (b.joinedAt || 0);
    });
    const next = overlays[0];
    if (next !== primary) {
      primary = next;
      primary.lastTick = now;
      notifyRoles();
      sendWatchers();
    }
  }

  function linkCode(c) {
    const now = Date.now();
    for (const [k, v] of pendingLinks) if (v.exp < now || v.c === c) pendingLinks.delete(k);
    let code;
    do code = String(1000 + crypto.randomInt(9000)); while (pendingLinks.has(code));
    pendingLinks.set(code, { c, exp: now + 5 * 60e3 });
    return code;
  }

  function setLink(c, l, token) {
    c.link = l;
    if (c.ws.readyState === 1) {
      c.ws.send(JSON.stringify({ type: 'linked', token, key: l.key, name: l.user, platform: l.platform }));
    }
  }

  function linkPad(code, who) {
    const p = pendingLinks.get(code);
    pendingLinks.delete(code);
    if (!p || p.exp < Date.now() || p.c.ws.readyState !== 1) return false;
    const token = crypto.randomBytes(18).toString('base64url');
    const rec = { platform: who.platform, user: who.user, id: who.id, key: who.key, t: Date.now() };
    db.createLink(token, rec, 5000);
    setLink(p.c, rec, token);
    broadcast({ type: 'log', platform: who.platform, user: who.user, msg: 'linked the companion pad' }, 'admin');
    return true;
  }

  function revokeLinksForKey(key) {
    for (const c of clients) {
      if (c.role === 'play' && c.link?.key === key) {
        c.link = null;
        rawSend(c, JSON.stringify({ type: 'padmsg', text: 'chat link was removed by moderation' }));
      }
    }
  }

  // 30s ping/pong zombie socket reaper
  const pingIv = setInterval(() => {
    for (const c of clients) {
      if (c.ws.readyState !== 1) continue;
      if (c.alive === false) { c.ws.terminate(); continue; }
      c.alive = false;
      try { c.ws.ping(); } catch {}
    }
  }, pingIntervalMs);
  pingIv.unref?.();

  // 1s primary lease watchdog
  const leaseIv = setInterval(() => {
    if (!primary || status.overlays < 2) return;
    if (Date.now() - (primary.lastTick || 0) > leaseTimeoutMs) {
      electPrimary(primary);
    }
  }, Math.min(1000, Math.max(150, Math.floor(leaseTimeoutMs / 3))));
  leaseIv.unref?.();

  wss.on('connection', ws => {
    const c = { ws, role: null, alive: true, headless: false, joinedAt: Date.now(), lastTick: Date.now() };
    clients.add(c);
    ws.on('pong', () => { c.alive = true; });
    ws.on('message', buf => {
      c.alive = true;
      if (buf.length > (c.role === 'overlay' ? 3_200_000 : 8192)) return;
      const raw = buf.toString('utf8');
      let m; try { m = JSON.parse(raw); } catch { return; }
      if (!m || typeof m !== 'object') return;
      try {
        if (m.type === 'hello') {
          if (c.role) return;
          const role = ['admin', 'play'].includes(m.role) ? m.role : 'overlay';
          if (adminKey && role !== 'play' && m.key !== adminKey) { ws.send(JSON.stringify({ type: 'denied' })); ws.close(); return; }
          if (role === 'play' && status.players >= maxPlayers) { ws.send(JSON.stringify({ type: 'full' })); ws.close(); return; }
          c.role = role;
          c.headless = !!m.headless;
          c.lastTick = Date.now();
          if (role === 'overlay') {
            status.overlays++;
            ws.send(JSON.stringify(initPayload('overlay')));
            electPrimary();
            if (c !== primary) {
              ws.send(JSON.stringify({ type: 'role', primary: false }));
              if (latestRoster) rawSend(c, latestRoster);
            }
            sendStatus();
            sendWatchers();
          } else if (role === 'play') {
            status.players++;
            ws.send(JSON.stringify(initPayload('play')));
            if (latestRoster) rawSend(c, latestRoster);
            sendStatus();
            sendWatchers();
            if (isStr(m.token)) {
              const l = db.getLink(m.token);
              if (l) setLink(c, l, m.token);
            }
          } else {
            ws.send(JSON.stringify({ type: 'status', ...status }));
          }
          return;
        }
        if (!c.role || !ALLOWED[c.role].includes(m.type)) return;
        switch (m.type) {
          case 'tick':
            c.lastTick = Date.now();
            break;
          case 'roster':
            if (c === primary && Array.isArray(m.cats)) {
              c.lastTick = Date.now();
              latestRoster = JSON.stringify({ type: 'roster', cats: m.cats });
              broadcastMirrors(latestRoster, false);
            }
            break;
          case 'state':
            if (c === primary && Array.isArray(m.cats)) {
              c.lastTick = Date.now();
              if (status.players > 0 || status.overlays > 1) {
                broadcastMirrors(raw, true);
              }
            }
            break;
          case 'poke': {
            const now = Date.now();
            if (now - (c.lastPoke || 0) < 1000) break;
            c.lastPoke = now;
            if (Number.isFinite(+m.x) && Number.isFinite(+m.z)) {
              broadcast({ type: 'poke', x: +m.x, z: +m.z, key: c.link?.key || c.padKey || '' }, 'overlay');
            }
            break;
          }
          case 'link':
            if (cfg.webPlay) ws.send(JSON.stringify({ type: 'linkcode', code: linkCode(c) }));
            break;
          case 'unlink':
            if (c.link) {
              if (isStr(m.token)) db.deleteLink(m.token);
              c.link = null;
            }
            break;
          case 'cmd': {
            if (!cfg.webPlay) break;
            const cmd = isStr(m.cmd) ? m.cmd.trim().slice(0, 120) : '';
            if (!cmd.startsWith('!') || /^!link\b/i.test(cmd)) break;
            const now = Date.now();
            if (c.link) {
              if (now - (c.lastCmd || 0) < 1000) break;
              c.lastCmd = now;
              const left = cfg.cooldownMs - (now - (lastCmd.get(c.link.key) || 0));
              if (left > 0) { ws.send(JSON.stringify({ type: 'cooldown', ms: left })); break; }
              onChat({ platform: c.link.platform, user: c.link.user, id: c.link.id, msg: cmd });
              break;
            }
            if (cfg.webPlay < 2) { ws.send(JSON.stringify({ type: 'padmsg', text: 'link your chat account to play' })); break; }
            const u = isStr(m.user) ? m.user.replace(/[^\w]/g, '').slice(0, 20) : '';
            if (!u) break;
            if (checkName && !checkName(u, '').ok) {
              ws.send(JSON.stringify({ type: 'padmsg', text: 'that name is not allowed' }));
              break;
            }
            const key = `web:${u.toLowerCase()}`;
            if (db.chatterNamed(u)) { ws.send(JSON.stringify({ type: 'padmsg', text: `"${u}" is a chatter's name, pick another or link your account` })); break; }
            if (now - (c.lastCmd || 0) < 1000) break;
            if (c.padKey && c.padKey !== key && now - c.padKeyAt < 60e3) {
              ws.send(JSON.stringify({ type: 'cooldown', ms: 60e3 - (now - c.padKeyAt) }));
              break;
            }
            if (c.padKey !== key) { c.padKey = key; c.padKeyAt = now; }
            c.lastCmd = now;
            const left = cfg.cooldownMs - (now - (lastCmd.get(key) || 0));
            if (left > 0) {
              ws.send(JSON.stringify({ type: 'cooldown', ms: left }));
              broadcast({ type: 'cooldown', key }, 'overlay');
              break;
            }
            onChat({ platform: 'web', user: u, msg: cmd });
            break;
          }
          case 'cat':
            if (isStr(m.key) && m.look && typeof m.look === 'object') {
              db.saveCat(m.key, isStr(m.name) ? m.name : m.key, m.look);
            }
            break;
          case 'catgone':
            if (isStr(m.key)) db.deleteCat(m.key);
            break;
          case 'props':
            if (Array.isArray(m.props)) {
              const clean = m.props.slice(0, 50)
                .filter(p => p && typeof p === 'object' && PROP_TYPES.has(p.type) && Number.isFinite(+p.x) && Number.isFinite(+p.z))
                .map(p => ({ type: p.type, x: +p.x, z: +p.z }));
              db.set('props', clean);
              broadcastExcept(c, { type: 'props', props: clean }, ['overlay', 'play']);
            }
            break;
          case 'zones':
            if (Array.isArray(m.zones)) {
              const clean = m.zones.slice(0, 20)
                .filter(z => z && typeof z === 'object' && [z.x, z.y, z.w, z.h].every(v => Number.isFinite(+v)))
                .map(z => ({ x: Math.max(0, Math.min(1, +z.x)), y: Math.max(0, Math.min(1, +z.y)), w: Math.max(0, Math.min(1, +z.w)), h: Math.max(0, Math.min(1, +z.h)) }))
                .filter(z => z.w > 0 && z.h > 0);
              db.set('zones', clean);
              broadcastExcept(c, { type: 'zones', zones: clean }, ['overlay']);
            }
            break;
          case 'chat':
            onChat({
              platform: c.role === 'overlay' ? 'sim' : 'admin',
              user: isStr(m.user) ? m.user : (c.role === 'overlay' ? 'anon' : 'streamer'),
              msg: m.msg,
              free: c.role === 'overlay',
            });
            break;
          case 'event':
            if (isStr(m.name)) onFireEvent(m.name, c.role === 'overlay' ? 'overlay' : 'admin', m.args || {});
            break;
          case 'banner':
            if (c === primary) broadcastMirrors(JSON.stringify({ type: 'banner', text: String(m.text ?? '').slice(0, 80), ms: +m.ms || 0 }), false);
            break;
          case 'race':
            if (c === primary) onRace(m);
            break;
          case 'pos':
            if (c === primary && Array.isArray(m.cats)) {
              c.lastTick = Date.now();
              const rows = [];
              for (const [k, x, z] of m.cats.slice(0, 200)) {
                if (isStr(k) && Number.isFinite(+x) && Number.isFinite(+z)) rows.push([k, +x, +z]);
              }
              db.setPositions(rows);
            }
            break;
          case 'rel':
            if (c === primary && isStr(m.a) && isStr(m.b) && Number.isFinite(+m.d)) {
              db.setRel([m.a, m.b].sort().join('|'), Math.max(-0.9, Math.min(0.9, +m.d)));
            }
            break;
          case 'photo':
            if (c === primary && typeof m.data === 'string' && m.data.startsWith('data:image/jpeg;base64,') && m.data.length < 3e6) {
              onSavePhoto(m.data, String(m.by || 'streamer').slice(0, 30), m.kind === 'gazette' ? 'gazette' : 'photo');
            }
            break;
          case 'stat':
            if (c === primary && isStr(m.key) && STATS.includes(m.name)) db.bump(m.key, m.name);
            break;
        }
      } catch (e) {
        console.error('[ws]', c.role, m.type, e.message);
      }
    });
    ws.on('close', () => {
      clients.delete(c);
      if (c.role === 'overlay') {
        status.overlays = Math.max(0, status.overlays - 1);
        if (primary === c) electPrimary();
      }
      if (c.role === 'play') status.players = Math.max(0, status.players - 1);
      if (c.role) { sendStatus(); sendWatchers(); }
    });
  });

  function close() {
    clearInterval(pingIv);
    clearInterval(leaseIv);
    wss.close();
  }

  return {
    wss,
    clients,
    broadcast,
    broadcastExcept,
    sendStatus,
    sendWatchers,
    linkPad,
    revokeLinksForKey,
    close,
    getPrimary: () => primary,
    getLatestRoster: () => latestRoster,
  };
}
