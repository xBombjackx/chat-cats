// Chat/name moderation: normalized blocked-word filter, !name revert tracking, and ban/timeout purge.

// Compact base blocklist of high-severity slurs/hate terms (streamers can extend via blockedWords setting).
const DEFAULT_BLOCKED = [
  'nigger', 'nigga', 'faggot', 'kike', 'chink', 'spic', 'wetback', 'tranny', 'retard', 'cunt', 'hitler', 'nazi',
];

const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i' };

export function normalizeForFilter(str) {
  return String(str ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\uFEFF]/g, '')
    .toLowerCase()
    .replace(/[013457@$!]/g, ch => LEET[ch] || ch)
    .replace(/(.)\1{2,}/g, '$1$1')
    .replace(/[^a-z0-9]+/g, '');
}

export function isBlockedText(raw, extraWords = []) {
  const norm = normalizeForFilter(raw);
  if (!norm) return false;
  for (const w of DEFAULT_BLOCKED) if (w && norm.includes(w)) return true;
  for (const w of extraWords || []) {
    const nw = normalizeForFilter(w);
    if (nw && nw.length >= 2 && norm.includes(nw)) return true;
  }
  return false;
}

export function sanitizeDisplayName(raw, fallback = '', extraWords = []) {
  const clean = String(raw ?? '')
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\uFEFF<>]/g, '')
    .trim()
    .slice(0, 20);
  if (!clean) return { ok: true, name: String(fallback || '').slice(0, 20) };
  if (isBlockedText(clean, extraWords)) return { ok: false, reason: 'blocked', name: String(fallback || '').slice(0, 20) };
  return { ok: true, name: clean };
}

export function createModeration({ db, hub, getBlockedWords }) {
  // Ring buffer of recent !name commands keyed by platform message id so CLEARMSG can revert custom names.
  const nameMsgIds = new Map();
  function rememberNameChange(msgId, key, prevName) {
    if (!msgId) return;
    nameMsgIds.set(msgId, { key, prevName });
    if (nameMsgIds.size > 500) nameMsgIds.delete(nameMsgIds.keys().next().value);
  }

  function checkName(raw, fallback) {
    return sanitizeDisplayName(raw, fallback, getBlockedWords?.() || []);
  }

  function handleModEvent(ev) {
    if (!ev || !ev.kind) return;
    const { kind, key, msgId } = ev;
    if ((kind === 'ban' || kind === 'timeout') && key) {
      db.deleteLinksForKey(key);
      if (kind === 'ban') db.deleteCat(key);
      else db.resetCatName(key);
      hub.revokeLinksForKey(key);
      hub.broadcast({ type: 'mod', action: 'purge', key }, 'overlay');
      hub.broadcast({ type: 'mod', action: 'purge', key }, 'play');
      hub.broadcast({ type: 'log', platform: ev.platform || 'mod', user: ev.id || key, msg: `${kind} -> cat purged` }, 'admin');
    } else if (kind === 'msgdelete') {
      const rec = msgId ? nameMsgIds.get(msgId) : null;
      if (rec) {
        nameMsgIds.delete(msgId);
        const cat = db.getCat(rec.key);
        if (cat) db.saveCat(rec.key, rec.prevName, cat.look);
        hub.broadcast({ type: 'mod', action: 'rename', key: rec.key, name: rec.prevName }, 'overlay');
        hub.broadcast({ type: 'mod', action: 'rename', key: rec.key, name: rec.prevName }, 'play');
      }
      if (key) {
        hub.broadcast({ type: 'mod', action: 'shush', key }, 'overlay');
        hub.broadcast({ type: 'mod', action: 'shush', key }, 'play');
      }
    } else if (kind === 'clearchat') {
      hub.broadcast({ type: 'mod', action: 'shush_all' }, 'overlay');
      hub.broadcast({ type: 'mod', action: 'shush_all' }, 'play');
    }
  }

  function adminAction({ action, key, name }) {
    if (!key || typeof key !== 'string') return { ok: false, error: 'key required' };
    if (action === 'evict') {
      db.deleteCat(key);
      db.deleteLinksForKey(key);
      hub.revokeLinksForKey(key);
      hub.broadcast({ type: 'mod', action: 'purge', key }, 'overlay');
      hub.broadcast({ type: 'mod', action: 'purge', key }, 'play');
      return { ok: true };
    }
    if (action === 'clear_name' || action === 'rename') {
      const fallback = key.split(':')[1] || key;
      const next = action === 'clear_name' ? fallback : sanitizeDisplayName(name, fallback, []).name;
      const cat = db.getCat(key);
      if (cat) db.saveCat(key, next, cat.look);
      hub.broadcast({ type: 'mod', action: 'rename', key, name: next }, 'overlay');
      hub.broadcast({ type: 'mod', action: 'rename', key, name: next }, 'play');
      return { ok: true, name: next };
    }
    return { ok: false, error: 'unknown action' };
  }

  return { rememberNameChange, checkName, handleModEvent, adminAction };
}
