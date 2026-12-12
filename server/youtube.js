// Zero-dependency YouTube Live Chat API v3 poller (optional — activates when youtubeApiKey + video/liveChatId are set).
// Normalizes messages into onChat({ platform: 'youtube', ... }) and bans/deletes into onMod(...).

export function connectYouTube({ apiKey, liveChatId = '', videoId = '', apiBase = 'https://www.googleapis.com/youtube/v3', onChat, onMod, onStatus, log = console.log } = {}) {
  if (!apiKey || (!liveChatId && !videoId)) return () => {};
  let stopped = false, timer = null, pageToken = '', chatId = liveChatId;
  const msgToKey = new Map();

  async function resolveChatId() {
    if (chatId) return chatId;
    const u = `${apiBase}/videos?part=liveStreamingDetails&id=${encodeURIComponent(videoId)}&key=${encodeURIComponent(apiKey)}`;
    const r = await fetch(u);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    const id = j?.items?.[0]?.liveStreamingDetails?.activeLiveChatId;
    if (!id) throw new Error('no activeLiveChatId for video');
    chatId = id;
    return chatId;
  }

  async function poll() {
    if (stopped) return;
    let delay = 5000;
    try {
      const cid = await resolveChatId();
      const qs = new URLSearchParams({ liveChatId: cid, part: 'snippet,authorDetails', key: apiKey });
      if (pageToken) qs.set('pageToken', pageToken);
      const r = await fetch(`${apiBase}/liveChat/messages?${qs}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      const firstBatch = !pageToken;
      pageToken = j.nextPageToken || pageToken;
      delay = Math.max(2500, Math.min(30_000, Number(j.pollingIntervalMillis) || 5000));
      onStatus?.(true);
      if (!firstBatch) {
        for (const item of j.items || []) {
          const sn = item.snippet || {};
          const au = item.authorDetails || {};
          const t = sn.type;
          if (t === 'textMessageEvent' || t === 'superChatEvent') {
            const user = au.displayName || 'viewer';
            const id = (au.channelId || user).toLowerCase();
            const msg = sn.displayMessage || sn.textMessageDetails?.messageText || '';
            const key = `youtube:${id}`;
            if (item.id) {
              msgToKey.set(item.id, key);
              if (msgToKey.size > 500) msgToKey.delete(msgToKey.keys().next().value);
            }
            if (msg) onChat?.({ platform: 'youtube', user, id, msgId: item.id || '', msg });
          } else if (t === 'userBannedEvent') {
            const id = (sn.userBannedDetails?.bannedUserDetails?.channelId || '').toLowerCase();
            if (id) onMod?.({ platform: 'youtube', kind: sn.userBannedDetails?.banType === 'permanent' ? 'ban' : 'timeout', id, key: `youtube:${id}` });
          } else if (t === 'messageDeletedEvent') {
            const mid = sn.messageDeletedDetails?.deletedMessageId || '';
            onMod?.({ platform: 'youtube', kind: 'msgdelete', msgId: mid, key: msgToKey.get(mid) || '' });
          }
        }
      }
    } catch (e) {
      log('[youtube] poll error:', e.message);
      onStatus?.(false);
      delay = 15_000;
    }
    if (!stopped) timer = setTimeout(poll, delay);
  }

  poll();
  return () => { stopped = true; clearTimeout(timer); onStatus?.(false); };
}
