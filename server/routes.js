// Declarative HTTP routes + static overlay/admin file serving with path-traversal protection and 64KB body cap.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

function serveFile(res, file) {
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(data);
  });
}

function json(res, code, obj, extraHeaders = {}) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', ...extraHeaders });
  res.end(JSON.stringify(obj));
}

function readBody(req, max = 65536) {
  return new Promise((resolve, reject) => {
    let bytes = 0, done = false;
    const chunks = [];
    req.on('data', c => {
      if (done) return;
      bytes += c.length;
      if (bytes > max) {
        done = true;
        req.pause();
        const err = new Error('payload too large');
        err.status = 413;
        return reject(err);
      }
      chunks.push(c);
    });
    req.on('end', () => { if (!done) { done = true; resolve(Buffer.concat(chunks).toString('utf8')); } });
    req.on('error', e => { if (!done) { done = true; reject(e); } });
  });
}

async function readJson(req, res) {
  try {
    return { ok: true, body: JSON.parse((await readBody(req)) || '{}') };
  } catch (e) {
    json(res, e.status || 400, { ok: false, error: e.status === 413 ? 'payload too large' : 'bad json' }, e.status === 413 ? { connection: 'close' } : {});
    return { ok: false };
  }
}

export function createRequestHandler({
  staticRoot,
  key,
  status,
  cfg,
  defaults,
  events,
  stats,
  db,
  twitch,
  moderation,
  setSettings,
  setHousePets,
  catOfTheDay,
  fireEvent,
  onChat,
  onTwitchEvent,
  onWebhookAlert,
  canPredict,
  startTwitch,
  stopTwitch,
  sendStatus,
}) {
  let oauthState = null;
  const overlayDir = path.join(staticRoot, 'overlay');

  return async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    const authed = !key || url.searchParams.get('key') === key || req.headers['x-key'] === key;
    if (!authed && (p.startsWith('/api/') || p === '/admin' || p === '/admin/' || p === '/auth')) {
      res.writeHead(401, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end('add ?key=<ADMIN_KEY> to the URL (the full admin link is printed in the server window)');
    }

    if (p.startsWith('/api/')) {
      if (p === '/api/status') return json(res, 200, status);
      if (p === '/api/usage') return json(res, 200, db.usageReport(+url.searchParams.get('days') || 14));
      if (p === '/api/cats') return json(res, 200, { cats: db.allCats(+url.searchParams.get('n') || 100) });
      if (p === '/api/leaderboard') {
        const out = { cotd: catOfTheDay() };
        for (const s of stats) out[s] = db.top(s, +url.searchParams.get('n') || 5);
        return json(res, 200, out);
      }
      if (p === '/api/settings') {
        if (req.method === 'POST') {
          const r = await readJson(req, res); if (!r.ok) return;
          setSettings(r.body);
        }
        return json(res, 200, { ...cfg, defaults });
      }
      if (p === '/api/housepets') {
        if (req.method === 'POST') {
          const r = await readJson(req, res); if (!r.ok) return;
          return json(res, 200, { ok: true, housePets: setHousePets(r.body?.housePets ?? r.body) });
        }
        return json(res, 200, { housePets: db.get('housePets', []) });
      }
      if (p === '/api/mod' && req.method === 'POST') {
        const r = await readJson(req, res); if (!r.ok) return;
        const out = moderation.adminAction(r.body || {});
        return json(res, out.ok ? 200 : 400, out);
      }
      const ev = p.match(/^\/api\/event\/([a-z]+)$/);
      if (ev) {
        const args = {};
        for (const k of ['x', 'z', 'n', 'focus', 'break']) if (url.searchParams.has(k)) args[k] = +url.searchParams.get(k);
        if (url.searchParams.has('kind')) args.kind = String(url.searchParams.get('kind')).slice(0, 16);
        return fireEvent(ev[1], 'admin', args)
          ? json(res, 200, { ok: true, event: ev[1] })
          : json(res, 404, { ok: false, error: 'unknown event', events });
      }
      if (p === '/api/chat') {
        let user = url.searchParams.get('user'), msg = url.searchParams.get('msg');
        if (req.method === 'POST') {
          const r = await readJson(req, res); if (!r.ok) return;
          user = r.body.user ?? user; msg = r.body.msg ?? msg;
        }
        if (!msg) return json(res, 400, { ok: false, error: 'msg required' });
        const platform = ['twitch', 'kick', 'youtube', 'tiktok', 'sim'].includes(url.searchParams.get('platform'))
          ? url.searchParams.get('platform') : 'admin';
        onChat({ platform, user: user || 'streamer', msg });
        return json(res, 200, { ok: true });
      }
      if (p === '/api/webhook/alert' && req.method === 'POST') {
        const r = await readJson(req, res); if (!r.ok) return;
        const out = onWebhookAlert(r.body || {});
        return json(res, out.ok ? 200 : 400, out);
      }
      if (p === '/api/twitch') {
        if (!twitch.configured) {
          return json(res, 200, { configured: false, hasSecret: false, connected: false, events, redeems: db.get('redeems', {}), device: twitch.deviceStatus() });
        }
        let rewards = [];
        if (twitch.connected && url.searchParams.get('rewards')) {
          try { rewards = (await twitch.helix(`/channel_points/custom_rewards?broadcaster_id=${twitch.user.id}`)).data.map(r => r.title); }
          catch (e) { rewards = [`(couldn't list rewards: ${e.message})`]; }
        }
        const scopes = twitch.info?.scopes || [];
        return json(res, 200, {
          configured: true,
          hasSecret: twitch.hasSecret,
          connected: twitch.connected,
          user: twitch.info,
          eventsub: status.eventsub,
          rewards,
          redeems: db.get('redeems', {}),
          events,
          device: twitch.deviceStatus(),
          predictions: canPredict(),
          predictionScope: scopes.includes('channel:manage:predictions'),
          chatScope: scopes.includes('user:read:chat'),
          chatWriteScope: scopes.includes('user:write:chat'),
          manageRedemptionsScope: scopes.includes('channel:manage:redemptions'),
        });
      }
      if (p === '/api/twitch/device') {
        if (req.method === 'POST') {
          try {
            const d = await twitch.startDeviceFlow();
            return json(res, 200, { ok: true, ...d });
          } catch (e) {
            return json(res, 400, { ok: false, error: e.message });
          }
        }
        if (url.searchParams.get('poll') === '1') await twitch.pollDeviceOnce().catch(() => {});
        return json(res, 200, { ok: true, connected: twitch.connected, device: twitch.deviceStatus() });
      }
      if (p === '/api/twitch/install-rewards' && req.method === 'POST') {
        try {
          const out = await twitch.installStarterRewards();
          return json(res, 200, { ok: true, ...out });
        } catch (e) {
          return json(res, 400, { ok: false, error: e.message });
        }
      }
      if (p === '/api/twitch/disconnect' && req.method === 'POST') {
        stopTwitch();
        twitch.disconnect();
        sendStatus();
        return json(res, 200, { ok: true });
      }
      if (p === '/api/redeems' && req.method === 'POST') {
        const r = await readJson(req, res); if (!r.ok) return;
        const clean = {};
        for (const [k, v] of Object.entries(r.body || {})) {
          if (k.trim() && typeof v === 'string' && v.trim()) clean[k.trim().toLowerCase()] = v.trim();
        }
        db.set('redeems', clean);
        return json(res, 200, { ok: true, redeems: clean });
      }
      if (p === '/api/test') {
        const evObj = Object.fromEntries(url.searchParams);
        evObj.id = evObj.id || evObj.user || 'tester';
        evObj.user = evObj.user || 'tester';
        for (const k of ['viewers', 'bits', 'count', 'months', 'tier']) if (evObj[k] != null) evObj[k] = +evObj[k];
        if (!evObj.kind) return json(res, 400, { ok: false, error: 'kind required: follow sub resub gift cheer raid redeem' });
        onTwitchEvent(evObj);
        return json(res, 200, { ok: true, ev: evObj });
      }
      return json(res, 404, { ok: false });
    }

    if (p === '/auth') {
      if (!twitch.hasSecret) return json(res, 400, { error: 'use Device Code Flow in /admin (no client secret needed) or set TWITCH_CLIENT_ID + TWITCH_CLIENT_SECRET' });
      oauthState = crypto.randomUUID();
      res.writeHead(302, { location: twitch.authUrl(oauthState) });
      return res.end();
    }
    if (p === '/auth/callback') {
      const code = url.searchParams.get('code');
      if (!code || !twitch.hasSecret || !oauthState || url.searchParams.get('state') !== oauthState) {
        res.writeHead(400);
        return res.end(`twitch auth failed: ${url.searchParams.get('error_description') || 'bad state or no code'}`);
      }
      oauthState = null;
      try {
        await twitch.exchange(code);
        startTwitch();
        sendStatus();
        res.writeHead(302, { location: '/admin' + (key ? `?key=${encodeURIComponent(key)}` : '') });
        return res.end();
      } catch (e) {
        res.writeHead(500);
        return res.end('twitch auth failed: ' + e.message);
      }
    }

    if (p === '/admin' || p === '/admin/') return serveFile(res, path.join(staticRoot, 'server', 'admin.html'));
    if (p === '/admin.js') return serveFile(res, path.join(staticRoot, 'server', 'admin.js'));
    if (p === '/play' || p === '/play/') {
      const sp = new URLSearchParams(url.search);
      sp.set('mode', 'play');
      res.writeHead(302, { location: '/?' + sp.toString() });
      return res.end();
    }

    // Static overlay files
    let decPath = p;
    try { decPath = decodeURIComponent(p); } catch { res.writeHead(400); return res.end('bad path'); }
    const rel = decPath === '/' ? 'index.html' : decPath.replace(/^\/+/, '');
    const file = path.resolve(overlayDir, rel);
    if (file !== overlayDir && !file.startsWith(overlayDir + path.sep)) {
      res.writeHead(403);
      return res.end();
    }
    serveFile(res, file);
  };
}
