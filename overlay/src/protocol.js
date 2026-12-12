// Shared protocol helpers & JSDoc typedefs for server <-> overlay <-> /play WebSocket messages.

/**
 * @typedef {Object} CatLook
 * @property {string} [species]
 * @property {string} [body]
 * @property {string} [eyes]
 * @property {string} [pattern]
 * @property {string} [spots]
 * @property {string} [hat]
 * @property {string} [acc]
 * @property {string} [size]
 * @property {string} [companion]
 */

/**
 * @typedef {Object} PropItem
 * @property {string} type
 * @property {number} x
 * @property {number} z
 */

export const STATE_NAMES = ['idle', 'walk', 'sit', 'loaf', 'sleep', 'groom'];

export function packFlags(state, jumping, inBox, afk) {
  const si = Math.max(0, STATE_NAMES.indexOf(state));
  return (si & 7) | (jumping ? 8 : 0) | (inBox ? 16 : 0) | (afk ? 32 : 0);
}

export function unpackFlags(flags) {
  const f = Number(flags) || 0;
  return {
    state: STATE_NAMES[f & 7] || 'idle',
    jumping: !!(f & 8),
    inBox: !!(f & 16),
    afk: !!(f & 32),
  };
}

export function packLook(look, effHat) {
  const L = look || {};
  return [
    L.body || 'orange',
    L.eyes || 'green',
    L.pattern || 'solid',
    effHat ?? L.hat ?? 'none',
    L.size || 'adult',
    L.species || 'cat',
    L.acc || 'none',
    L.spots || '',
    L.companion || 'none',
  ].join('/');
}

export function unpackLook(str) {
  const [body, eyes, pattern, hat, size, species, acc, spots, companion] = String(str || '').split('/');
  return {
    body: body || 'orange',
    eyes: eyes || 'green',
    pattern: pattern || 'solid',
    hat: hat || 'none',
    size: size || 'adult',
    species: species || 'cat',
    acc: acc || 'none',
    spots: spots || undefined,
    companion: companion && companion !== 'none' ? companion : 'none',
  };
}

// Deterministic 32-bit PRNG for server-seeded minigames.
export function mulberry32(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
