// Procedural Web Audio synth: zero audio files, species-aware voices (cat, dog, raccoon, otter, fox, bunny),
// explicit onended node disconnection for 12-hour OBS CEF stability.
import { q, PLAY } from './state.js';

let ctx = null, master = null, noise = null;
let vol = q.get('volume') != null ? +q.get('volume') : 35;
const urlLocked = q.get('volume') != null;
const last = {};
const recent = [];

function init() {
  if (ctx) return ctx;
  const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = (vol / 100) * 0.9;
  master.connect(ctx.destination);
  noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return ctx;
}

const unlock = () => { if (vol > 0 && init() && ctx.state === 'suspended') ctx.resume(); };
if (typeof addEventListener === 'function') {
  addEventListener('pointerdown', unlock);
  addEventListener('keydown', unlock);
}

function env(g, t, a, peak, dur) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
}

function tone(type, t, dur, freqs, peak, dest) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freqs[0], t);
  freqs.slice(1).forEach(([f, at]) => o.frequency.exponentialRampToValueAtTime(f, t + at * dur));
  env(g, t, Math.min(0.03, dur / 4), peak, dur);
  o.connect(g);
  g.connect(dest || master);
  o.onended = () => {
    try { o.disconnect(); g.disconnect(); if (dest && dest !== master) dest.disconnect(); } catch {}
  };
  o.start(t);
  o.stop(t + dur + 0.05);
  return o;
}

function hiss(t, dur, peak, type, freq, qVal) {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noise;
  s.loop = true;
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = qVal || 1;
  env(g, t, Math.min(0.04, dur / 3), peak, dur);
  s.connect(f);
  f.connect(g);
  g.connect(master);
  s.onended = () => { try { s.disconnect(); f.disconnect(); g.disconnect(); } catch {} };
  s.start(t, Math.random() * 0.5);
  s.stop(t + dur + 0.05);
}

const pitchOf = c => {
  const sz = c?.look?.size;
  return sz && /kitten|puppy|pup|baby|smol/.test(sz) ? 1.45 : sz && /fat|chonk/.test(sz) ? 0.78 : 1;
};

const SOUNDS = {
  meow(t, p, sp) {
    if (sp === 'dog') {
      for (let i = 0; i < (Math.random() < 0.5 ? 2 : 1); i++) {
        const s = t + i * 0.18;
        tone('square', s, 0.13, [210 * p, [140 * p, 1]], 0.12);
        hiss(s, 0.08, 0.08, 'bandpass', 900 * p, 2);
      }
      return;
    }
    if (sp === 'raccoon') {
      for (let i = 0; i < 5; i++) tone('triangle', t + i * 0.045, 0.04, [1300 * p * (1 + Math.random() * 0.25), [1000 * p, 1]], 0.1);
      return;
    }
    if (sp === 'otter') {
      tone('sine', t, 0.2, [1400 * p, [2100 * p, 0.4], [1500 * p, 1]], 0.14);
      return;
    }
    if (sp === 'fox') {
      for (let i = 0; i < 2; i++) {
        const s = t + i * 0.14;
        tone('triangle', s, 0.12, [620 * p, [1350 * p, 0.45], [840 * p, 1]], 0.16);
      }
      return;
    }
    if (sp === 'bunny') {
      tone('sine', t, 0.09, [950 * p, [1420 * p, 0.5], [1100 * p, 1]], 0.1);
      return;
    }
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass'; f.Q.value = 4; f.connect(master);
    const dur = 0.38 + Math.random() * 0.18, b = (480 + Math.random() * 120) * p;
    f.frequency.setValueAtTime(800 * p, t);
    f.frequency.linearRampToValueAtTime(1900 * p, t + dur * 0.35);
    f.frequency.linearRampToValueAtTime(700 * p, t + dur);
    tone('sawtooth', t, dur, [b * 0.85, [b * 1.25, 0.3], [b * 0.7, 1]], 0.5, f);
  },
  purr(t, p, sp) {
    if (sp !== 'cat') return;
    const o = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter(), am = ctx.createOscillator(), amg = ctx.createGain();
    o.type = 'sawtooth'; o.frequency.value = 42 * p;
    lp.type = 'lowpass'; lp.frequency.value = 260;
    am.frequency.value = 24; amg.gain.value = 0.03;
    am.connect(amg); amg.connect(g.gain);
    env(g, t, 0.15, 0.05, 0.9);
    o.connect(lp); lp.connect(g); g.connect(master);
    o.onended = () => { try { o.disconnect(); am.disconnect(); amg.disconnect(); lp.disconnect(); g.disconnect(); } catch {} };
    o.start(t); am.start(t); o.stop(t + 1); am.stop(t + 1);
  },
  hiss(t, p, sp) {
    if (sp === 'dog' || sp === 'fox') { tone('sawtooth', t, 0.45, [130, [95, 1]], 0.08); return; }
    if (sp === 'bunny') { tone('triangle', t, 0.09, [140, [65, 1]], 0.22); return; } // thump!
    hiss(t, 0.55, 0.12, 'highpass', 3200 * p, 0.7);
  },
  hop(t, p) { tone('sine', t, 0.1, [320 * p, [720 * p, 1]], 0.07); },
  pop(t) { tone('sine', t, 0.09, [700, [160, 1]], 0.18); },
  bonk(t) { tone('triangle', t, 0.14, [240, [70, 1]], 0.25); hiss(t, 0.07, 0.12, 'lowpass', 1200); },
  win(t) { [523, 659, 784, 1047].forEach((f, i) => { tone('triangle', t + i * 0.11, i === 3 ? 0.5 : 0.13, [f, [f * 1.01, 1]], 0.14); tone('sine', t + i * 0.11, i === 3 ? 0.5 : 0.13, [f * 2, [f * 2, 1]], 0.03); }); },
  ding(t) { [[880, 0], [698, 0.45]].forEach(([f, d]) => { tone('sine', t + d, 0.9, [f, [f, 1]], 0.2); tone('sine', t + d, 0.5, [f * 2.76, [f * 2.76, 1]], 0.04); }); },
  chime(t) { [[523, 0], [659, 0.22], [784, 0.44]].forEach(([f, d]) => tone('sine', t + d, 0.7, [f, [f, 1]], 0.14)); },
  whoosh(t) { hiss(t, 0.35, 0.08, 'bandpass', 900, 1.5); },
};

const GAP = { meow: 0.12, purr: 2, hop: 0.12, pop: 0.06, hiss: 0.3, bonk: 0.08, win: 1, ding: 1, chime: 1, whoosh: 0.2 };

export function SFX(kind, cat) {
  if (PLAY || vol <= 0 || !SOUNDS[kind] || !init() || ctx.state !== 'running') return;
  const now = ctx.currentTime;
  if (now - (last[kind] ?? -9) < (GAP[kind] || 0.1)) return;
  while (recent.length && recent[0] < now - 1) recent.shift();
  if (recent.length >= 8) return;
  last[kind] = now;
  recent.push(now);
  try { SOUNDS[kind](now + 0.01, pitchOf(cat) * (0.95 + Math.random() * 0.1), cat?.look?.species || 'cat'); }
  catch (e) { console.warn('sfx', kind, e); }
}

SFX.volume = v => {
  if (urlLocked || !Number.isFinite(+v)) return;
  vol = Math.max(0, Math.min(100, +v));
  if (master) master.gain.value = (vol / 100) * 0.9;
  if (vol > 0) unlock();
};
