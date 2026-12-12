// Admin dashboard & OBS Custom Browser Dock (?dock=1) client logic.
(() => {
  const $ = s => document.querySelector(s);
  const log = $('#log');
  const sp = new URLSearchParams(location.search);
  const KEY = sp.get('key') || '';
  const DOCK = sp.get('dock') === '1';
  if (DOCK) document.body.classList.add('dock');

  const _fetch = window.fetch;
  window.fetch = (u, init = {}) => _fetch(u, { ...init, headers: { ...(init.headers || {}), 'x-key': KEY } });

  // Dock tab switching
  if (DOCK) {
    const showDockTab = name => {
      document.querySelectorAll('#dock-tabs button').forEach(b => b.classList.toggle('on', b.dataset.dt === name));
      document.querySelectorAll('.panel[data-dsec]').forEach(p => { p.hidden = p.dataset.dsec !== name; });
    };
    document.querySelectorAll('#dock-tabs button').forEach(b => { b.onclick = () => showDockTab(b.dataset.dt); });
    showDockTab('events');
  }

  let ws;
  function connect() {
    ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
    ws.onopen = () => { ws.send(JSON.stringify({ type: 'hello', role: 'admin', key: KEY })); $('#d-ws').classList.add('on'); };
    ws.onclose = () => { $('#d-ws').classList.remove('on'); setTimeout(connect, 1500); };
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.type === 'status') {
        setPublic(m.publicUrl);
        $('#d-twitch').classList.toggle('on', !!m.twitch);
        $('#d-kick').classList.toggle('on', !!m.kick);
        $('#d-yt').classList.toggle('on', !!m.youtube);
        $('#d-ov').classList.toggle('on', m.overlays > 0);
        $('#ovn').textContent = m.overlays;
        $('#pln').textContent = m.players || 0;
      }
      if (m.type === 'log' && log) {
        const d = document.createElement('div');
        const p = document.createElement('span'); p.style.opacity = '0.6'; p.textContent = `[${m.platform}] `;
        const b = document.createElement('b'); b.textContent = m.user;
        const t = document.createElement('span'); t.textContent = ': ' + m.msg;
        d.append(p, b, t);
        log.prepend(d);
        while (log.children.length > 60) log.lastChild.remove();
      }
    };
  }
  connect();

  const send = (user, msg) => ws?.readyState === 1 && ws.send(JSON.stringify({ type: 'chat', user, msg }));
  $('#send')?.addEventListener('click', () => { const m = $('#msg').value; if (!m) return; send($('#user').value.trim() || 'streamer', m); $('#msg').value = ''; });
  $('#msg')?.addEventListener('keydown', e => { if (e.key === 'Enter') $('#send').click(); });
  document.querySelectorAll('[data-m]').forEach(b => { b.onclick = () => send($('#user').value.trim() || 'streamer', b.dataset.m); });
  document.querySelectorAll('[data-ev]').forEach(b => { b.onclick = () => ws?.readyState === 1 && ws.send(JSON.stringify({ type: 'event', name: b.dataset.ev })); });

  {
    const b = $('#clearcats');
    let armed = null;
    b.onclick = () => {
      if (!armed) {
        b.textContent = 'Really? Click again';
        armed = setTimeout(() => { armed = null; b.textContent = 'Clear all cats'; }, 4000);
        return;
      }
      clearTimeout(armed); armed = null; b.textContent = 'Clear all cats';
      ws?.readyState === 1 && ws.send(JSON.stringify({ type: 'event', name: 'clearcats' }));
    };
  }
  document.querySelectorAll('[data-t]').forEach(b => { b.onclick = () => fetch('/api/test?' + b.dataset.t); });

  // ---------- Twitch DCF + Rewards ----------
  let dcfTimer = null;
  function renderDcf(d) {
    const area = $('#dcf-area');
    if (!area) return;
    if (!d || d.status !== 'pending') { area.hidden = true; clearInterval(dcfTimer); dcfTimer = null; return; }
    area.hidden = false;
    area.innerHTML = '';
    const box = document.createElement('div'); box.className = 'dcf-box';
    const p1 = document.createElement('div'); p1.textContent = '1. Open Twitch Activate & enter code:';
    const code = document.createElement('div'); code.className = 'dcf-code'; code.textContent = d.userCode;
    const a = document.createElement('a'); a.href = d.verificationUri; a.target = '_blank'; a.rel = 'noopener';
    const btn = document.createElement('button'); btn.className = 'ev'; btn.textContent = 'Open twitch.tv/activate';
    a.appendChild(btn);
    box.append(p1, code, a);
    area.appendChild(box);
    if (!dcfTimer) {
      dcfTimer = setInterval(async () => {
        const r = await fetch('/api/twitch/device').then(x => x.json()).catch(() => null);
        if (r?.connected || !r?.device || r.device.status !== 'pending') {
          clearInterval(dcfTimer); dcfTimer = null; area.hidden = true; loadTwitch();
        }
      }, 3000);
    }
  }

  async function loadTwitch(withRewards) {
    const t = await fetch('/api/twitch' + (withRewards ? '?rewards=1' : '')).then(r => r.json());
    const body = $('#tw-body'), act = $('#tw-actions');
    if (!body || !act) return;
    act.innerHTML = '';
    $('#tw-events').textContent = (t.events || []).join(' ');
    $('#redeems').value = Object.entries(t.redeems || {}).map(([k, v]) => `${k} => ${v}`).join('\n');
    renderDcf(t.device);
    if (!t.configured) {
      body.textContent = 'Enter a public Twitch Client ID above (no Client Secret required!) and click Save ID to connect with 1-click Device Code Flow.';
      return;
    }
    if (!t.connected) {
      body.textContent = 'Not connected.';
      const b1 = document.createElement('button'); b1.className = 'ev'; b1.textContent = 'Connect Twitch (Device Code)';
      b1.onclick = async () => {
        const res = await fetch('/api/twitch/device', { method: 'POST' }).then(r => r.json());
        if (res.ok) renderDcf(res);
        else body.textContent = 'Device flow failed: ' + (res.error || 'error');
      };
      act.appendChild(b1);
      if (t.hasSecret) {
        const a = document.createElement('a'); a.href = '/auth' + (KEY ? '?key=' + encodeURIComponent(KEY) : '');
        const b2 = document.createElement('button'); b2.textContent = 'OAuth Redirect'; a.appendChild(b2);
        act.appendChild(a);
      }
      return;
    }
    body.textContent = `Connected as ${t.user?.name || t.user?.login || '?'} · EventSub ${t.eventsub ? 'ON' : 'off'} · Predictions ${t.predictions ? 'ON' : 'off'}`;
    const bOff = document.createElement('button'); bOff.textContent = 'Disconnect';
    bOff.onclick = async () => { await fetch('/api/twitch/disconnect', { method: 'POST' }); loadTwitch(); };
    const bList = document.createElement('button'); bList.textContent = 'List rewards';
    bList.onclick = () => loadTwitch(true);
    const bInst = document.createElement('button'); bInst.className = 'ev'; bInst.textContent = 'Install Starter Rewards';
    bInst.onclick = async () => {
      bInst.disabled = true;
      const res = await fetch('/api/twitch/install-rewards', { method: 'POST' }).then(r => r.json());
      bInst.disabled = false;
      $('#rw-note').textContent = res.ok ? `Created ${res.created.length}, linked ${res.reused.length}` : (res.error || 'failed');
      loadTwitch();
    };
    act.append(bOff, bList, bInst);
    if (t.rewards?.length) $('#tw-rewards').textContent = 'rewards: ' + t.rewards.join(' · ');
  }

  $('#savecid')?.addEventListener('click', async () => {
    await fetch('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ twitchClientId: $('#s-twitchClientId').value.trim() }) });
    loadTwitch();
  });

  $('#saveredeems')?.addEventListener('click', async () => {
    const map = {};
    for (const line of $('#redeems').value.split('\n')) {
      const m = line.match(/^\s*(.+?)\s*=>\s*(.+?)\s*$/);
      if (m) map[m[1]] = m[2];
    }
    const r = await fetch('/api/redeems', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(map) }).then(x => x.json());
    $('#redeems').value = Object.entries(r.redeems || {}).map(([k, v]) => `${k} => ${v}`).join('\n');
    $('#rw-note').textContent = 'Saved ✓';
    setTimeout(() => { $('#rw-note').textContent = ''; }, 2500);
  });
  loadTwitch();

  // ---------- Active Cats Moderation ----------
  async function loadCats() {
    const el = $('#cat-list');
    if (!el) return;
    const data = await fetch('/api/cats?n=60').then(r => r.json()).catch(() => ({ cats: [] }));
    el.innerHTML = '';
    if (!data.cats?.length) {
      const h = document.createElement('div'); h.className = 'hint'; h.textContent = 'No saved cats yet.';
      el.appendChild(h);
      return;
    }
    for (const c of data.cats) {
      const row = document.createElement('div'); row.className = 'mod-item';
      const label = document.createElement('b'); label.textContent = `${c.name} (lvl ${c.lvl || 0}) · ${c.key}`;
      const acts = document.createElement('div'); acts.className = 'acts';
      const bRen = document.createElement('button'); bRen.textContent = 'Reset name';
      bRen.onclick = async () => { await fetch('/api/mod', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'clear_name', key: c.key }) }); loadCats(); };
      const bEv = document.createElement('button'); bEv.textContent = 'Evict';
      bEv.onclick = async () => { await fetch('/api/mod', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'evict', key: c.key }) }); loadCats(); };
      acts.append(bRen, bEv);
      row.append(label, acts);
      el.appendChild(row);
    }
  }
  $('#cats-refresh')?.addEventListener('click', loadCats);
  loadCats();

  // ---------- House Pets ----------
  let housePets = [];
  function renderHousePets() {
    const el = $('#hp-list');
    if (!el) return;
    el.innerHTML = '';
    housePets.forEach((p, idx) => {
      const row = document.createElement('div'); row.className = 'hp-row';
      const nm = document.createElement('input'); nm.type = 'text'; nm.value = p.name || ''; nm.placeholder = 'Name'; nm.style.width = '88px';
      nm.oninput = () => { p.name = nm.value; };
      const spSel = document.createElement('select');
      for (const s of ['cat', 'dog', 'raccoon', 'otter', 'fox', 'bunny']) { const o = document.createElement('option'); o.value = s; o.textContent = s; spSel.appendChild(o); }
      spSel.value = p.look?.species || 'cat'; spSel.onchange = () => { p.look = { ...(p.look || {}), species: spSel.value }; };
      const col = document.createElement('input'); col.type = 'text'; col.value = p.look?.body || 'orange'; col.placeholder = 'color'; col.style.width = '68px';
      col.oninput = () => { p.look = { ...(p.look || {}), body: col.value }; };
      const pat = document.createElement('select');
      for (const pt of ['solid', 'tabby', 'tuxedo', 'calico', 'spotted', 'patch', 'tortie']) { const o = document.createElement('option'); o.value = pt; o.textContent = pt; pat.appendChild(o); }
      pat.value = p.look?.pattern || 'solid'; pat.onchange = () => { p.look = { ...(p.look || {}), pattern: pat.value }; };
      const del = document.createElement('button'); del.textContent = '×'; del.onclick = () => { housePets.splice(idx, 1); renderHousePets(); };
      row.append(nm, spSel, col, pat, del);
      el.appendChild(row);
    });
  }
  fetch('/api/housepets').then(r => r.json()).then(d => { housePets = d.housePets || []; renderHousePets(); });
  $('#hp-add')?.addEventListener('click', () => {
    if (housePets.length >= 3) return;
    housePets.push({ name: 'Mochi', look: { species: 'cat', body: 'orange', pattern: 'tabby', eyes: 'green', hat: 'none', acc: 'collar', size: 'adult' } });
    renderHousePets();
  });
  $('#hp-save')?.addEventListener('click', async () => {
    const r = await fetch('/api/housepets', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ housePets }) }).then(x => x.json());
    housePets = r.housePets || [];
    renderHousePets();
    $('#hp-note').textContent = 'Saved ✓';
    setTimeout(() => { $('#hp-note').textContent = ''; }, 2500);
  });

  // ---------- Leaderboard & Usage ----------
  async function loadLb() {
    const el = $('#lb'); if (!el) return;
    const l = await fetch('/api/leaderboard?n=3').then(r => r.json());
    el.innerHTML = '';
    const c = document.createElement('div');
    const cb = document.createElement('b'); cb.textContent = l.cotd?.name || '(no cats seen this week)';
    c.append('✨ cat of the day: ', cb);
    el.appendChild(c);
    const row = (label, list) => {
      const d = document.createElement('div');
      const b = document.createElement('b'); b.textContent = label + ': ';
      d.append(b, list.length ? list.map(x => `${x.name} (${x.n})`).join(' · ') : '—');
      el.appendChild(d);
    };
    row('most naps', l.naps); row('most pets', l.pets); row('most zoomies', l.zoomies); row('race wins', l.wins); row('most booped', l.boops);
  }
  $('#lb-refresh')?.addEventListener('click', loadLb);
  loadLb();

  fetch('/api/usage?days=10').then(r => r.json()).then(rows => {
    const el = $('#usage'); if (!el) return;
    el.innerHTML = '';
    if (!rows.length) { el.textContent = 'nothing yet'; return; }
    for (const r of rows) {
      const d = document.createElement('div');
      d.textContent = `${r.day}: ${r.commands} cmds · ${r.chatters} chatters · ${r.events} events · ${r.minutes} min`;
      el.appendChild(d);
    }
  });

  // ---------- URLs & Settings ----------
  const kq = KEY ? '&key=' + encodeURIComponent(KEY) : '';
  const kq1 = KEY ? '?key=' + encodeURIComponent(KEY) : '';
  $('#obsurl').textContent = location.origin + '/?ui=0&bg=0' + kq;
  $('#verturl').textContent = location.origin + '/?ui=0&bg=0&layout=vertical' + kq;
  $('#dockurl').textContent = location.origin + '/admin?dock=1' + kq;
  $('#ovlink').href = '/?bg=0' + kq;
  $('#sdurl').textContent = location.origin + '/api/event/fish' + kq1;
  $('#whurl').textContent = location.origin + '/api/webhook/alert' + kq1;

  function setPublic(u) {
    const base = u || location.origin;
    if ($('#playurl')) $('#playurl').textContent = base + '/play';
    if ($('#botcmd')) $('#botcmd').textContent = '!cats → 🐾 play with the cats on stream: ' + base + '/play · type !cat in chat, !link on the page';
    if (u && $('#tunnelhint')) $('#tunnelhint').textContent = '✅ Public link is live: ' + u + '/play';
  }
  setPublic(null);

  for (const b of document.querySelectorAll('[data-copy]')) {
    b.onclick = async () => {
      try { await navigator.clipboard.writeText($('#' + b.dataset.copy).textContent); b.textContent = 'Copied ✓'; }
      catch { b.textContent = 'select + Ctrl+C'; }
      setTimeout(() => { b.textContent = 'Copy'; }, 1600);
    };
  }

  const NUM_KEYS = ['maxCats', 'cooldownMs', 'respawnHours', 'autoRefillMin', 'chaos', 'volume'];
  const STR_KEYS = ['twitchChannel', 'kickChannel', 'channelName', 'posterUrl', 'twitchClientId'];
  const BOOL_KEYS = ['predictions', 'daynight', 'ecoMode', 'smartTags', 'chatAnnounce', 'unlockAllCosmetics'];

  const showSettings = s => {
    for (const k of NUM_KEYS) if ($('#s-' + k)) $('#s-' + k).value = s[k];
    for (const k of STR_KEYS) if ($('#s-' + k)) $('#s-' + k).value = s[k] || '';
    for (const k of BOOL_KEYS) if ($('#s-' + k)) $('#s-' + k).checked = !!s[k];
    if ($('#s-webPlay')) $('#s-webPlay').value = String(s.webPlay ?? 2);
    if ($('#s-env')) $('#s-env').value = s.env || 'none';
    if ($('#s-species')) $('#s-species').value = s.species || 'cat';
    if ($('#s-holiday')) $('#s-holiday').value = s.holiday || 'none';
    if ($('#s-blockedWords')) $('#s-blockedWords').value = (s.blockedWords || []).join('\n');
  };
  fetch('/api/settings').then(r => r.json()).then(showSettings);

  async function savePatch(patch, noteEl) {
    const res = await fetch('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(patch) }).then(r => r.json());
    showSettings(res);
    if (noteEl) { noteEl.textContent = 'Saved ✓'; setTimeout(() => { noteEl.textContent = ''; }, 2500); }
  }

  $('#savechannels')?.addEventListener('click', () => savePatch({
    twitchChannel: $('#s-twitchChannel').value.trim(),
    kickChannel: $('#s-kickChannel').value.trim(),
    channelName: $('#s-channelName').value.trim(),
  }, $('#s-note')));

  $('#saveblocked')?.addEventListener('click', () => {
    const words = $('#s-blockedWords').value.split(/[\n,]+/).map(w => w.trim()).filter(Boolean);
    savePatch({ blockedWords: words }, $('#bw-note'));
  });

  $('#savesettings')?.addEventListener('click', () => {
    const body = {
      webPlay: +$('#s-webPlay').value,
      env: $('#s-env').value,
      species: $('#s-species').value,
      holiday: $('#s-holiday').value,
    };
    for (const k of NUM_KEYS) body[k] = +$('#s-' + k).value;
    for (const k of STR_KEYS) if ($('#s-' + k)) body[k] = $('#s-' + k).value.trim();
    for (const k of BOOL_KEYS) body[k] = $('#s-' + k).checked ? 1 : 0;
    savePatch(body, $('#s-note'));
  });
})();
