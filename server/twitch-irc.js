// Zero-dependency anonymous Twitch IRCv3 client over WebSocket (replaces abandoned tmi.js).
// Handles PRIVMSG, CLEARCHAT (bans/timeouts/clear), CLEARMSG (deleted message), PING/PONG, and RECONNECT.
import crypto from 'node:crypto';
import WebSocket from 'ws';

function unescapeTag(v) {
  return v.replace(/\\([s:rn\\])/g, (_, c) => (c === 's' ? ' ' : c === ':' ? ';' : c === 'r' ? '\r' : c === 'n' ? '\n' : '\\'));
}

export function parseIrcLine(raw) {
  let s = raw.replace(/\r?\n$/, '');
  if (!s) return null;
  const tags = {};
  if (s.startsWith('@')) {
    const sp = s.indexOf(' ');
    if (sp < 0) return null;
    for (const part of s.slice(1, sp).split(';')) {
      const eq = part.indexOf('=');
      if (eq > 0) tags[part.slice(0, eq)] = unescapeTag(part.slice(eq + 1));
    }
    s = s.slice(sp + 1);
  }
  let prefix = '';
  if (s.startsWith(':')) {
    const sp = s.indexOf(' ');
    if (sp < 0) return null;
    prefix = s.slice(1, sp);
    s = s.slice(sp + 1);
  }
  let trailing = '';
  const tr = s.indexOf(' :');
  if (tr >= 0) {
    trailing = s.slice(tr + 2);
    s = s.slice(0, tr);
  } else if (s.startsWith(':')) {
    trailing = s.slice(1);
    s = '';
  }
  const parts = s.trim() ? s.trim().split(/\s+/) : [];
  const command = parts.shift() || '';
  return { tags, prefix, command, params: parts, trailing };
}

export function connectTwitchIrc(channel, { ircUrl = 'wss://irc-ws.chat.twitch.tv:443', onChat, onMod, onStatus, log = console.log } = {}) {
  const ch = String(channel || '').replace(/^#/, '').trim().toLowerCase();
  if (!ch) return () => {};
  let ws = null, stopped = false, paused = false, backoff = 2000, retryTimer = null, idleTimer = null, pongTimer = null;

  const clearTimers = () => { clearTimeout(retryTimer); retryTimer = null; clearTimeout(idleTimer); idleTimer = null; clearTimeout(pongTimer); pongTimer = null; };
  const armIdle = () => {
    clearTimeout(idleTimer); clearTimeout(pongTimer);
    idleTimer = setTimeout(() => {
      if (ws?.readyState !== 1) return;
      try { ws.send('PING :chatcats'); } catch {}
      pongTimer = setTimeout(() => { log('[twitch-irc] pong timeout, reconnecting'); ws?.terminate(); }, 30_000);
    }, 120_000);
  };

  function open() {
    if (stopped || paused) return;
    const sock = new WebSocket(ircUrl);
    ws = sock;
    sock.on('open', () => {
      if (stopped || paused) { sock.close(); return; }
      const nick = `justinfan${10000 + crypto.randomInt(89999)}`;
      sock.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
      sock.send('PASS SCHMOOPIIE');
      sock.send(`NICK ${nick}`);
      sock.send(`JOIN #${ch}`);
      backoff = 2000;
      armIdle();
      log(`[twitch-irc] joined #${ch}`);
      onStatus?.(true);
    });
    sock.on('message', buf => {
      armIdle();
      for (const line of buf.toString('utf8').split('\r\n')) {
        if (!line) continue;
        const m = parseIrcLine(line);
        if (!m) continue;
        if (m.command === 'PING') {
          sock.send(`PONG :${m.trailing || m.params[0] || 'tmi.twitch.tv'}`);
        } else if (m.command === 'PONG') {
          clearTimeout(pongTimer);
        } else if (m.command === 'RECONNECT') {
          log('[twitch-irc] server requested reconnect');
          sock.close();
        } else if (m.command === 'PRIVMSG') {
          const login = (m.prefix.split('!')[0] || '').toLowerCase();
          if (!login || !m.trailing) continue;
          onChat?.({
            platform: 'twitch',
            user: m.tags['display-name'] || login,
            id: login,
            msgId: m.tags.id || '',
            msg: m.trailing,
          });
        } else if (m.command === 'CLEARCHAT') {
          const target = (m.trailing || '').trim().toLowerCase();
          if (target) {
            onMod?.({
              platform: 'twitch',
              kind: m.tags['ban-duration'] ? 'timeout' : 'ban',
              id: target,
              key: `twitch:${target}`,
            });
          } else {
            onMod?.({ platform: 'twitch', kind: 'clearchat' });
          }
        } else if (m.command === 'CLEARMSG') {
          const login = (m.tags.login || '').toLowerCase();
          onMod?.({
            platform: 'twitch',
            kind: 'msgdelete',
            id: login,
            msgId: m.tags['target-msg-id'] || '',
            key: login ? `twitch:${login}` : '',
          });
        }
      }
    });
    sock.on('close', () => {
      clearTimers();
      if (ws === sock) ws = null;
      onStatus?.(false);
      if (!stopped && !paused) {
        log(`[twitch-irc] closed, reconnecting in ${backoff / 1000}s`);
        retryTimer = setTimeout(open, backoff);
        backoff = Math.min(backoff * 2, 60_000);
      }
    });
    sock.on('error', e => log('[twitch-irc] error:', e.message));
  }

  open();
  const stop = () => { stopped = true; clearTimers(); ws?.close(); ws = null; onStatus?.(false); };
  stop.setPaused = on => {
    if (paused === !!on) return;
    paused = !!on;
    if (paused) { clearTimers(); ws?.close(); ws = null; }
    else if (!stopped) { backoff = 2000; open(); }
  };
  return stop;
}
