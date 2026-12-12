// 2D Canvas Polaroid (!photo) and Daily Cat Gazette (gazette) compositors.
// Draws WebGL stage + projected cat name tags + active speech bubbles + warm framed caption bar.
import { _lv } from './scene.js';
import { S } from './state.js';

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function paintLabelsOn2d(ctx, camera, ox, oy, w, h) {
  const list = [...S.cats.values()].filter(c => !c.dead);
  for (const c of list) {
    const posed = c.state === 'sleep' && c.sleepStyle !== 'loaf' && !c.inBox && !c.anim;
    const lying = c.state === 'loaf' || c.inBox || (c.state === 'sleep' && !posed);
    const v = _lv.set(c.g.position.x, c.g.position.y + (lying ? c.h * 0.55 : c.h * 0.8), c.g.position.z).project(camera);
    if (v.z > 1) continue;
    const sx = ox + ((v.x + 1) / 2) * w;
    const sy = oy + ((1 - v.y) / 2) * h;
    const label = c.key === S.cotdKey ? `${c.name} ✨` : c.name;
    ctx.font = '800 15px Nunito, sans-serif';
    const tw = ctx.measureText(label).width;
    const pw = tw + 18, ph = 24;
    ctx.fillStyle = c.key === S.cotdKey ? 'rgba(88, 62, 16, 0.92)' : 'rgba(28, 22, 34, 0.8)';
    roundRect(ctx, sx - pw / 2, sy - ph, pw, ph, 12);
    ctx.fill();
    ctx.fillStyle = c.key === S.cotdKey ? '#ffe685' : '#fffaf4';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, sx, sy - ph / 2 + 1);

    const bub = c.bubbleEl?.textContent;
    if (bub) {
      ctx.font = '800 16px Nunito, sans-serif';
      const bw = ctx.measureText(bub).width + 22, bh = 28;
      ctx.fillStyle = '#fffdfa';
      roundRect(ctx, sx - bw / 2, sy - ph - bh - 6, bw, bh, 14);
      ctx.fill();
      ctx.strokeStyle = '#ebd9c5';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#382e2b';
      ctx.fillText(bub, sx, sy - ph - bh / 2 - 5);
    }
  }
}

export function composePolaroid(renderer, camera) {
  if (typeof document === 'undefined' || !renderer?.domElement) return 'data:image/jpeg;base64,';
  const src = renderer.domElement;
  const sw = src.width || 1280, sh = src.height || 720;
  const pad = Math.round(Math.min(sw, sh) * 0.03);
  const foot = Math.round(Math.min(sw, sh) * 0.11);
  const cv = document.createElement('canvas');
  cv.width = sw + pad * 2;
  cv.height = sh + pad + foot;
  const ctx = cv.getContext?.('2d');
  if (!ctx) return src.toDataURL?.('image/jpeg', 0.82) || 'data:image/jpeg;base64,';

  ctx.fillStyle = '#fffaf2';
  ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.fillStyle = '#241e35';
  ctx.fillRect(pad, pad, sw, sh);
  try { ctx.drawImage(src, pad, pad, sw, sh); } catch {}
  paintLabelsOn2d(ctx, camera, pad, pad, sw, sh);

  const date = new Date().toISOString().slice(0, 10);
  ctx.fillStyle = '#382e2b';
  ctx.font = `900 ${Math.max(18, Math.round(foot * 0.38))}px Nunito, sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`📸 ${S.CHANNEL_NAME}'s Cat Room`, pad + 8, sh + pad + foot * 0.5);

  ctx.fillStyle = '#8b7365';
  ctx.font = `700 ${Math.max(14, Math.round(foot * 0.28))}px Nunito, sans-serif`;
  ctx.textAlign = 'right';
  ctx.fillText(`${date} · ${S.cats.size} pet${S.cats.size === 1 ? '' : 's'}`, cv.width - pad - 8, sh + pad + foot * 0.5);

  return cv.toDataURL('image/jpeg', 0.86);
}

export function composeGazette(renderer, camera, stats = {}) {
  if (typeof document === 'undefined' || !renderer?.domElement) return 'data:image/jpeg;base64,';
  const cv = document.createElement('canvas');
  cv.width = 1280; cv.height = 720;
  const ctx = cv.getContext?.('2d');
  if (!ctx) return 'data:image/jpeg;base64,';

  ctx.fillStyle = '#f8f1e4';
  ctx.fillRect(0, 0, 1280, 720);
  ctx.fillStyle = '#382e2b';
  ctx.fillRect(36, 28, 1208, 4);
  ctx.fillRect(36, 98, 1208, 2);

  ctx.font = '900 42px Nunito, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`📰 THE DAILY CAT GAZETTE — ${S.CHANNEL_NAME.toUpperCase()}`, 640, 78);

  // Left: live snapshot
  const px = 40, py = 120, pw = 760, ph = 428;
  ctx.fillStyle = '#241e35';
  ctx.fillRect(px, py, pw, ph);
  try { ctx.drawImage(renderer.domElement, px, py, pw, ph); } catch {}
  paintLabelsOn2d(ctx, camera, px, py, pw, ph);

  // Right: cozy highlights column
  const rx = 830;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#e78352';
  ctx.font = '900 22px Nunito, sans-serif';
  ctx.fillText('TODAY IN THE ROOM', rx, 148);

  const cotd = S.cotdKey ? S.cats.get(S.cotdKey)?.name : null;
  const lines = [
    `🐾 Pets on stage: ${S.cats.size}`,
    `✨ Cat of the Day: ${cotd || '—'}`,
    `🏆 Best Friends: ${stats.bestPair || 'napping together'}`,
    `⚡ Top Rivals: ${stats.rivalPair || 'peaceful vibes'}`,
    `📅 Edition: ${new Date().toISOString().slice(0, 10)}`,
  ];
  ctx.fillStyle = '#382e2b';
  ctx.font = '700 20px Nunito, sans-serif';
  lines.forEach((line, i) => ctx.fillText(line, rx, 195 + i * 44));

  ctx.fillStyle = '#8b7365';
  ctx.font = '700 16px Nunito, sans-serif';
  ctx.fillText('Type !cat in chat to join next stream!', rx, 520);

  return cv.toDataURL('image/jpeg', 0.86);
}
