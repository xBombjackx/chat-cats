// Twitch OAuth (zero-secret Device Code Grant Flow + legacy Auth Code Flow) + Helix client.
// Tokens persist in SQLite and auto-refresh. DCF requires only a public Client ID (no client_secret).
export const SCOPES = [
  'user:read:chat',
  'user:write:chat',
  'channel:read:redemptions',
  'channel:manage:redemptions',
  'channel:read:subscriptions',
  'bits:read',
  'moderator:read:followers',
  'channel:manage:predictions',
];

export const STARTER_REWARDS = [
  { title: 'Feed the Cats', cost: 500, prompt: 'Refill the bowls and call every cat to eat!', action: 'feeding', is_user_input_required: false },
  { title: 'Catnip Frenzy', cost: 1000, prompt: 'Load the room with catnip zoomies!', action: 'catnip', is_user_input_required: false },
  { title: 'Box Drop', cost: 750, prompt: 'Drop cardboard boxes onto the stage.', action: 'boxes', is_user_input_required: false },
  { title: 'Start Cat Race', cost: 1500, prompt: 'Kick off a live Cat Race (!join to enter)!', action: 'race', is_user_input_required: false },
  { title: 'Style My Pet', cost: 300, prompt: 'Type colors/pattern/hat/acc/size (e.g. purple crown wings)', action: '!cat', is_user_input_required: true },
];

export function makeTwitchAuth({
  getClientId,
  clientId: staticClientId = '',
  clientSecret = '',
  redirectUri,
  db,
  idUrl = 'https://id.twitch.tv/oauth2',
  apiUrl = 'https://api.twitch.tv/helix',
  onConnected,
}) {
  let tok = db.get('twitch_token', null);   // {access, refresh, expires, user:{id,login,name}, scopes, dcf}
  const resolveClientId = () => String((typeof getClientId === 'function' ? getClientId() : staticClientId) || '').trim();
  const save = () => db.set('twitch_token', tok);

  async function tokenRequest(params, useSecret = true) {
    const cid = resolveClientId();
    if (!cid) throw new Error('missing Twitch Client ID');
    const body = { client_id: cid, ...params };
    if (useSecret && clientSecret) body.client_secret = clientSecret;
    const r = await fetch(`${idUrl}/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const err = new Error(j.message || `token HTTP ${r.status}`);
      err.status = r.status;
      err.code = j.message || '';
      throw err;
    }
    return j;
  }

  async function store(j, dcf = false) {
    tok = {
      access: j.access_token,
      refresh: j.refresh_token || tok?.refresh || '',
      expires: Date.now() + (Number(j.expires_in) || 14400) * 1000,
      scopes: Array.isArray(j.scope) ? j.scope : (tok?.scopes || []),
      user: tok?.user || null,
      dcf: !!(dcf || tok?.dcf),
    };
    save();
    if (!tok.user) {
      const u = (await helix('/users', {}, false)).data?.[0];
      if (u) {
        tok.user = { id: u.id, login: u.login, name: u.display_name };
        save();
      }
    }
    return tok;
  }

  let refreshing = null;
  function refresh() {
    if (!tok?.refresh) return Promise.reject(new Error('no refresh token'));
    const useSecret = !!(clientSecret && !tok.dcf);
    return refreshing ??= tokenRequest({ grant_type: 'refresh_token', refresh_token: tok.refresh }, useSecret)
      .then(j => store(j, tok.dcf))
      .finally(() => { refreshing = null; });
  }

  async function token() {
    if (!tok) return null;
    if (Date.now() > tok.expires - 120e3 && tok.refresh) await refresh();
    return tok.access;
  }

  async function helix(path, init = {}, retry = true) {
    const t = await token();
    if (!t) throw new Error('not connected to twitch');
    const cid = resolveClientId();
    if (!cid) throw new Error('missing Twitch Client ID');
    const r = await fetch(apiUrl + path, {
      ...init,
      headers: {
        'client-id': cid,
        authorization: `Bearer ${t}`,
        'content-type': 'application/json',
        ...(init.headers || {}),
      },
    });
    if (r.status === 401 && retry && tok?.refresh) { await refresh(); return helix(path, init, false); }
    if (r.status === 204) return {};
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`helix ${path}: ${r.status} ${j.message || ''}`);
    return j;
  }

  // ---------- Device Code Grant Flow (zero client_secret) ----------
  let device = null; // { deviceCode, userCode, verificationUri, expiresAt, interval, status, error }
  let pollTimer = null;
  function stopDevicePoll() { clearTimeout(pollTimer); pollTimer = null; }

  async function pollDeviceOnce() {
    if (!device || device.status !== 'pending') return device;
    if (Date.now() >= device.expiresAt) {
      device.status = 'expired';
      stopDevicePoll();
      return device;
    }
    try {
      const j = await tokenRequest({
        scopes: SCOPES.join(' '),
        device_code: device.deviceCode,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      }, false);
      tok = null;
      await store(j, true);
      device.status = 'connected';
      stopDevicePoll();
      onConnected?.(tok);
      return device;
    } catch (e) {
      const msg = String(e.code || e.message || '').toLowerCase();
      if (msg.includes('authorization_pending')) {
        pollTimer = setTimeout(() => { pollDeviceOnce().catch(() => {}); }, device.interval * 1000);
        return device;
      }
      if (msg.includes('slow_down')) {
        device.interval = Math.min(30, device.interval + 5);
        pollTimer = setTimeout(() => { pollDeviceOnce().catch(() => {}); }, device.interval * 1000);
        return device;
      }
      device.status = 'error';
      device.error = e.message;
      stopDevicePoll();
      return device;
    }
  }

  async function startDeviceFlow() {
    const cid = resolveClientId();
    if (!cid) throw new Error('Set a Twitch Client ID first');
    stopDevicePoll();
    const r = await fetch(`${idUrl}/device`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: cid, scopes: SCOPES.join(' ') }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.device_code) throw new Error(j.message || `device flow HTTP ${r.status}`);
    device = {
      deviceCode: j.device_code,
      userCode: j.user_code,
      verificationUri: j.verification_uri || 'https://www.twitch.tv/activate',
      expiresAt: Date.now() + (Number(j.expires_in) || 1800) * 1000,
      interval: Math.max(1, Number(j.interval) || 5),
      status: 'pending',
      error: null,
    };
    pollTimer = setTimeout(() => { pollDeviceOnce().catch(() => {}); }, device.interval * 1000);
    return {
      userCode: device.userCode,
      verificationUri: device.verificationUri,
      expiresAt: device.expiresAt,
      interval: device.interval,
      status: device.status,
    };
  }

  async function installStarterRewards() {
    if (!tok?.user?.id) throw new Error('not connected to twitch');
    const uid = tok.user.id;
    const existing = new Map();
    try {
      const list = await helix(`/channel_points/custom_rewards?broadcaster_id=${uid}`);
      for (const r of list.data || []) existing.set(String(r.title).toLowerCase(), r);
    } catch { /* channel may not be affiliate/partner or scope missing */ }
    const redeems = { ...(db.get('redeems', {})) };
    const managed = { ...(db.get('managed_rewards', {})) };
    const created = [], reused = [], errors = [];
    for (const rw of STARTER_REWARDS) {
      const key = rw.title.toLowerCase();
      if (existing.has(key)) {
        const ex = existing.get(key);
        redeems[key] = rw.action;
        managed[key] = ex.id;
        reused.push(rw.title);
        continue;
      }
      try {
        const res = await helix(`/channel_points/custom_rewards?broadcaster_id=${uid}`, {
          method: 'POST',
          body: JSON.stringify({
            title: rw.title,
            cost: rw.cost,
            prompt: rw.prompt,
            is_user_input_required: rw.is_user_input_required,
          }),
        });
        const item = res.data?.[0];
        redeems[key] = rw.action;
        if (item?.id) managed[key] = item.id;
        created.push(rw.title);
      } catch (e) {
        errors.push(`${rw.title}: ${e.message}`);
      }
    }
    db.set('redeems', redeems);
    db.set('managed_rewards', managed);
    return { created, reused, errors, redeems };
  }

  async function updateRedemptionStatus(rewardId, redemptionId, status = 'CANCELED') {
    if (!tok?.user?.id || !rewardId || !redemptionId) return false;
    if (!(tok.scopes || []).includes('channel:manage:redemptions')) return false;
    try {
      await helix(`/channel_points/custom_rewards/redemptions?broadcaster_id=${tok.user.id}&reward_id=${encodeURIComponent(rewardId)}&id=${encodeURIComponent(redemptionId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      return true;
    } catch { return false; }
  }

  async function sendChatMessage(message) {
    if (!tok?.user?.id) return false;
    if (!(tok.scopes || []).includes('user:write:chat')) return false;
    try {
      await helix('/chat/messages', {
        method: 'POST',
        body: JSON.stringify({
          broadcaster_id: tok.user.id,
          sender_id: tok.user.id,
          message: String(message).slice(0, 480),
        }),
      });
      return true;
    } catch { return false; }
  }

  return {
    authUrl(state) {
      return `${idUrl}/authorize?` + new URLSearchParams({ response_type: 'code', client_id: resolveClientId(), redirect_uri: redirectUri, scope: SCOPES.join(' '), state });
    },
    async exchange(code) { return store(await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri }, true), false); },
    startDeviceFlow,
    pollDeviceOnce,
    deviceStatus() {
      if (!device) return null;
      return { userCode: device.userCode, verificationUri: device.verificationUri, expiresAt: device.expiresAt, status: device.status, error: device.error };
    },
    installStarterRewards,
    updateRedemptionStatus,
    sendChatMessage,
    token,
    helix,
    get configured() { return !!resolveClientId(); },
    get hasSecret() { return !!(resolveClientId() && clientSecret); },
    get user() { return tok?.user || null; },
    get connected() { return !!tok?.user; },
    get info() { return tok ? { login: tok.user?.login, name: tok.user?.name, id: tok.user?.id, scopes: tok.scopes || [], expires: tok.expires, dcf: !!tok.dcf } : null; },
    disconnect() { stopDevicePoll(); device = null; tok = null; db.set('twitch_token', null); },
  };
}
