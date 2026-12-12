// SQLite via node:sqlite (built into Node 22.13+, no native build step).
// Schema v2: normalized links table, nested-safe tx(), all statements pre-compiled once, lvl joined in recentCats.
import { DatabaseSync } from 'node:sqlite';

export function openDb(dbPath) {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=NORMAL;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS cats (
      key TEXT PRIMARY KEY,          -- platform:username (lowercase)
      name TEXT NOT NULL,            -- display name
      look TEXT NOT NULL,            -- JSON {species,body,eyes,pattern,hat,acc,size,spots,companion}
      last INTEGER NOT NULL          -- ms epoch of last activity
    );
    CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS stats (key TEXT NOT NULL, stat TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(key, stat));
    CREATE TABLE IF NOT EXISTS usage (day TEXT PRIMARY KEY, commands INTEGER NOT NULL DEFAULT 0, minutes INTEGER NOT NULL DEFAULT 0, events INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS chatters (day TEXT NOT NULL, key TEXT NOT NULL, PRIMARY KEY(day, key));
    CREATE TABLE IF NOT EXISTS rels (pair TEXT PRIMARY KEY, d REAL NOT NULL);
  `);
  try { db.exec('ALTER TABLE cats ADD COLUMN x REAL'); db.exec('ALTER TABLE cats ADD COLUMN z REAL'); } catch { /* already present */ }

  let txDepth = 0;
  function tx(fn) {
    const sp = txDepth++ ? `SAVEPOINT sp_${txDepth}` : 'BEGIN IMMEDIATE';
    db.exec(sp);
    try {
      const res = fn();
      db.exec(--txDepth ? `RELEASE sp_${txDepth + 1}` : 'COMMIT');
      return res;
    } catch (e) {
      const d = --txDepth;
      try { db.exec(d ? `ROLLBACK TO sp_${d + 1}; RELEASE sp_${d + 1}` : 'ROLLBACK'); } catch {}
      throw e;
    }
  }

  // Schema migration v1 -> v2
  const ver = db.prepare('PRAGMA user_version').get().user_version || 0;
  if (ver < 2) {
    tx(() => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS links (
          token TEXT PRIMARY KEY,
          key TEXT NOT NULL,
          platform TEXT NOT NULL,
          user TEXT NOT NULL,
          id TEXT NOT NULL,
          created INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_links_key ON links(key);
        CREATE INDEX IF NOT EXISTS idx_links_created ON links(created);
        DELETE FROM rels WHERE ABS(d) < 0.05;
      `);
      const legacy = db.prepare("SELECT v FROM kv WHERE k='links'").get();
      if (legacy?.v) {
        try {
          const obj = JSON.parse(legacy.v);
          const ins = db.prepare('INSERT OR REPLACE INTO links(token,key,platform,user,id,created) VALUES(?,?,?,?,?,?)');
          if (obj && typeof obj === 'object') {
            for (const [token, l] of Object.entries(obj)) {
              if (l && l.key && l.platform && l.user) {
                ins.run(token, String(l.key), String(l.platform), String(l.user), String(l.id || l.user), Number(l.t) || Date.now());
              }
            }
          }
        } catch { /* ignore malformed legacy links */ }
        db.exec("DELETE FROM kv WHERE k='links'");
      }
      db.exec('PRAGMA user_version = 2');
    });
  }

  // All prepared statements compiled once
  const upsertCat = db.prepare(`INSERT INTO cats(key,name,look,last) VALUES(?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET name=excluded.name, look=excluded.look, last=excluded.last`);
  const touchCatStmt = db.prepare('UPDATE cats SET last=? WHERE key=?');
  const delCatStmt = db.prepare('DELETE FROM cats WHERE key=?');
  const getCatStmt = db.prepare('SELECT key,name,look,last FROM cats WHERE key=?');
  const recentCatsStmt = db.prepare(`
    SELECT c.key, c.name, c.look, c.last, c.x, c.z, COALESCE(s.n, 0) AS cmds
    FROM cats c
    LEFT JOIN stats s ON s.key = c.key AND s.stat = 'cmds'
    WHERE c.last > ?
    ORDER BY c.last DESC
    LIMIT ?
  `);
  const allCatsStmt = db.prepare(`
    SELECT c.key, c.name, c.look, c.last, COALESCE(s.n, 0) AS cmds
    FROM cats c
    LEFT JOIN stats s ON s.key = c.key AND s.stat = 'cmds'
    ORDER BY c.last DESC
    LIMIT ?
  `);
  const resetNameStmt = db.prepare('UPDATE cats SET name=? WHERE key=?');
  const setPosStmt = db.prepare('UPDATE cats SET x=?, z=? WHERE key=?');
  const getKvStmt = db.prepare('SELECT v FROM kv WHERE k=?');
  const setKvStmt = db.prepare('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v');
  const bumpStmt = db.prepare('INSERT INTO stats(key,stat,n) VALUES(?,?,1) ON CONFLICT(key,stat) DO UPDATE SET n=n+1');
  const statOfStmt = db.prepare('SELECT n FROM stats WHERE key=? AND stat=?');
  const topStmt = db.prepare('SELECT s.key, c.name, s.n FROM stats s LEFT JOIN cats c ON c.key=s.key WHERE s.stat=? ORDER BY s.n DESC LIMIT ?');
  const anyCatsStmt = db.prepare('SELECT key,name FROM cats WHERE last>? ORDER BY RANDOM() LIMIT 1');
  const byNameStmt = db.prepare("SELECT 1 FROM cats WHERE lower(name)=? AND key NOT LIKE 'web:%' LIMIT 1");
  const setRelStmt = db.prepare('INSERT INTO rels(pair,d) VALUES(?,?) ON CONFLICT(pair) DO UPDATE SET d=excluded.d');
  const delRelStmt = db.prepare('DELETE FROM rels WHERE pair=?');
  const allRelsStmt = db.prepare('SELECT pair,d FROM rels WHERE ABS(d)>=0.05 LIMIT ?');
  const usageCmdsStmt = db.prepare('INSERT INTO usage(day,commands) VALUES(?,1) ON CONFLICT(day) DO UPDATE SET commands=commands+1');
  const usageMinsStmt = db.prepare('INSERT INTO usage(day,minutes) VALUES(?,1) ON CONFLICT(day) DO UPDATE SET minutes=minutes+1');
  const usageEventsStmt = db.prepare('INSERT INTO usage(day,events) VALUES(?,1) ON CONFLICT(day) DO UPDATE SET events=events+1');
  const chatterStmt = db.prepare('INSERT OR IGNORE INTO chatters(day,key) VALUES(?,?)');
  const usageReportStmt = db.prepare(`
    SELECT u.day, u.commands, u.minutes, u.events,
      (SELECT COUNT(*) FROM chatters c WHERE c.day=u.day) AS chatters
    FROM usage u ORDER BY u.day DESC LIMIT ?
  `);
  const insLinkStmt = db.prepare('INSERT OR REPLACE INTO links(token,key,platform,user,id,created) VALUES(?,?,?,?,?,?)');
  const getLinkStmt = db.prepare('SELECT token,key,platform,user,id,created FROM links WHERE token=?');
  const delLinkStmt = db.prepare('DELETE FROM links WHERE token=?');
  const delLinksByKeyStmt = db.prepare('DELETE FROM links WHERE key=?');
  const countLinksStmt = db.prepare('SELECT COUNT(*) AS n FROM links');
  const pruneLinksStmt = db.prepare('DELETE FROM links WHERE token IN (SELECT token FROM links ORDER BY created ASC LIMIT ?)');

  const levelFromCmds = n => Math.floor(Math.sqrt((Number(n) || 0) / 8));

  return {
    tx,
    close() { db.close(); },
    userVersion() { return db.prepare('PRAGMA user_version').get().user_version || 0; },
    saveCat(key, name, look) { upsertCat.run(key, name, JSON.stringify(look), Date.now()); },
    touchCat(key) { touchCatStmt.run(Date.now(), key); },
    deleteCat(key) { delCatStmt.run(key); },
    clearCats() { db.exec('DELETE FROM cats'); },
    resetCatName(key) { const fallback = String(key).split(':')[1] || key; resetNameStmt.run(fallback, key); },
    getCat(key) { const r = getCatStmt.get(key); return r ? { ...r, look: JSON.parse(r.look) } : null; },
    recentCats(maxAgeMs, limit) {
      return recentCatsStmt.all(Date.now() - maxAgeMs, limit).map(r => ({
        key: r.key, name: r.name, look: JSON.parse(r.look), last: r.last, x: r.x, z: r.z, lvl: levelFromCmds(r.cmds),
      }));
    },
    allCats(limit = 200) {
      return allCatsStmt.all(limit).map(r => ({
        key: r.key, name: r.name, look: JSON.parse(r.look), last: r.last, lvl: levelFromCmds(r.cmds),
      }));
    },
    get(k, fallback) { const r = getKvStmt.get(k); return r ? JSON.parse(r.v) : fallback; },
    set(k, v) { setKvStmt.run(k, JSON.stringify(v)); },
    bump(key, stat) { bumpStmt.run(key, stat); },
    top(stat, limit = 5) { return topStmt.all(stat, limit).map(r => ({ key: r.key, name: r.name || r.key.split(':')[1], n: r.n })); },
    randomCat(maxAgeMs) { return anyCatsStmt.get(Date.now() - maxAgeMs) || null; },
    chatterNamed(name) { return !!byNameStmt.get(String(name).toLowerCase()); },
    setPos(key, x, z) { setPosStmt.run(x, z, key); },
    setPositions(rows) {
      if (!Array.isArray(rows) || !rows.length) return;
      tx(() => {
        for (const [k, x, z] of rows) setPosStmt.run(x, z, k);
      });
    },
    setRel(pair, dv) {
      if (Math.abs(dv) < 0.05) delRelStmt.run(pair);
      else setRelStmt.run(pair, dv);
    },
    rels(limit = 2000) { return Object.fromEntries(allRelsStmt.all(limit).map(r => [r.pair, r.d])); },
    relsForKeys(keys, limit = 2000) {
      const set = new Set(keys || []);
      const rows = allRelsStmt.all(limit * 2);
      const out = {};
      let n = 0;
      for (const r of rows) {
        if (set.size) {
          const [a, b] = r.pair.split('|');
          if (!set.has(a) && !set.has(b)) continue;
        }
        out[r.pair] = r.d;
        if (++n >= limit) break;
      }
      return out;
    },
    statOf(key, stat) { const r = statOfStmt.get(key, stat); return r ? r.n : 0; },
    usage(day, col) {
      if (col === 'commands') usageCmdsStmt.run(day);
      else if (col === 'minutes') usageMinsStmt.run(day);
      else if (col === 'events') usageEventsStmt.run(day);
    },
    chatter(day, key) { chatterStmt.run(day, key); },
    usageReport(days) { return usageReportStmt.all(days); },
    createLink(token, { key, platform, user, id, t = Date.now() }, maxLinks = 5000) {
      tx(() => {
        insLinkStmt.run(token, key, platform, user, id || user, t);
        const total = countLinksStmt.get().n;
        if (total > maxLinks) pruneLinksStmt.run(total - maxLinks);
      });
    },
    getLink(token) {
      const r = getLinkStmt.get(token);
      return r ? { token: r.token, key: r.key, platform: r.platform, user: r.user, id: r.id, t: r.created } : null;
    },
    deleteLink(token) { delLinkStmt.run(token); },
    deleteLinksForKey(key) { delLinksByKeyStmt.run(key); },
  };
}
