// Frame-driven cancellable scheduler ticked by dt inside frame().
// Eliminates untracked setTimeout choreography race conditions (e.g., !pet resetting noCollide mid-race).

const tasks = [];
let nextId = 1;

export function after(delaySec, fn, scope = null) {
  const id = nextId++;
  tasks.push({ id, left: Math.max(0, Number(delaySec) || 0), fn, scope, interval: 0, dead: false });
  return id;
}

export function every(intervalSec, fn, scope = null) {
  const id = nextId++;
  const iv = Math.max(0.016, Number(intervalSec) || 0.1);
  tasks.push({ id, left: iv, fn, scope, interval: iv, dead: false });
  return id;
}

export function cancel(id) {
  for (const t of tasks) if (t.id === id) { t.dead = true; break; }
}

export function cancelScope(scope) {
  if (scope == null) return;
  for (const t of tasks) if (t.scope === scope) t.dead = true;
}

export function clearAll() {
  for (const t of tasks) t.dead = true;
  tasks.length = 0;
}

export function tick(dt) {
  if (!tasks.length) return;
  // Iterate over a snapshot index limit so tasks added during callbacks wait until next tick (unless delay=0 next frame).
  const count = tasks.length;
  for (let i = 0; i < count; i++) {
    const t = tasks[i];
    if (t.dead) continue;
    t.left -= dt;
    if (t.left <= 0) {
      if (t.interval > 0) t.left += t.interval;
      else t.dead = true;
      try { t.fn(); } catch (e) { console.error('[scheduler]', e); }
    }
  }
  let w = 0;
  for (let i = 0; i < tasks.length; i++) if (!tasks[i].dead) tasks[w++] = tasks[i];
  tasks.length = w;
}

export function pendingCount(scope) {
  return scope == null ? tasks.filter(t => !t.dead).length : tasks.filter(t => !t.dead && t.scope === scope).length;
}
