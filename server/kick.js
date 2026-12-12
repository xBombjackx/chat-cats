// Kick chat via their public Pusher websocket. Handles ChatMessageEvent, UserBannedEvent, and MessageDeletedEvent.
// Needs the channel's chatroom id; tries kick.com's API (sometimes Cloudflare-blocked) and falls back to KICK_CHATROOM_ID.
import WebSocket from 'ws';

const DEFAULT_PUSHER = 'wss://ws-us2.pusher.com/app/32cbd69e4b950bf97679?protocol=7&client=js&version=8.4.0&flash=false';

async function lookupChatroom(slug) {
  const r = await fetch(`https://kick.com/api/v2/channels/${encodeURIComponent(slug)}`, {
    headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0 chat-cats' },
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = await r.json();
  if (!j?.chatroom?.id) throw new Error('no chatroom id in response');
  return j.chatroom.id;
}

export function connectKick(slug, chatroomId, onMessage, onStatus, opts = {}) {
  const { pusherUrl = DEFAULT_PUSHER, onMod } = opts;
  let ws, stopped = false, backoff = 2000, retryTimer = null;
  const msgToKey = new Map(); // 500-entry ring buffer for MessageDeletedEvent lookup

  function rememberMsg(id, key) {
    if (!id || !key) return;
    msgToKey.set(id, key);
    if (msgToKey.size > 500) msgToKey.delete(msgToKey.keys().next().value);
  }

  async function open() {
    if (stopped) return;
    let id = chatroomId;
    if (!id) {
      try { id = await lookupChatroom(slug); console.log(`[kick] chatroom id for ${slug}: ${id}`); }
      catch (e) { console.error(`[kick] lookup failed (${e.message}). Set KICK_CHATROOM_ID in .env. Retrying in 60s.`); retryTimer = setTimeout(open, 60000); return; }
      chatroomId = id;
    }
    ws = new WebSocket(pusherUrl);
    ws.on('open', () => {
      ws.send(JSON.stringify({ event: 'pusher:subscribe', data: { auth: '', channel: `chatrooms.${id}.v2` } }));
      console.log(`[kick] joined ${slug} (chatroom ${id})`); onStatus?.(true); backoff = 2000;
    });
    ws.on('message', buf => {
      let m; try { m = JSON.parse(buf.toString()); } catch { return; }
      let d; try { d = typeof m.data === 'string' ? JSON.parse(m.data) : m.data; } catch { return; }
      if (!d || typeof d !== 'object') return;
      if (m.event === 'App\\Events\\ChatMessageEvent') {
        const user = d?.sender?.username; if (!user || !d.content) return;
        const uid = user.toLowerCase();
        if (d.id) rememberMsg(String(d.id), `kick:${uid}`);
        onMessage?.({ platform: 'kick', user, id: uid, msgId: d.id ? String(d.id) : '', msg: d.content });
      } else if (m.event === 'App\\Events\\UserBannedEvent') {
        const u = (d?.user?.slug || d?.user?.username || '').toLowerCase();
        if (!u) return;
        onMod?.({ platform: 'kick', kind: d.permanent ? 'ban' : 'timeout', id: u, key: `kick:${u}` });
      } else if (m.event === 'App\\Events\\MessageDeletedEvent') {
        const mid = d?.message?.id ? String(d.message.id) : '';
        const key = mid ? msgToKey.get(mid) || '' : '';
        onMod?.({ platform: 'kick', kind: 'msgdelete', msgId: mid, key });
      }
    });
    ws.on('close', () => { onStatus?.(false); if (!stopped) { console.log(`[kick] closed, reconnecting in ${backoff / 1000}s`); retryTimer = setTimeout(open, backoff); backoff = Math.min(backoff * 2, 60000); } });
    ws.on('error', e => console.error('[kick] ws error:', e.message));
  }
  open();
  return () => { stopped = true; clearTimeout(retryTimer); ws?.close(); };
}
