// Development aid: a contact sheet of every painted enemy of an era, its still sprite then each posed rig frame.
import type { EraId } from '../types';
import { FigCache, TINT_NONE } from './figcache';
import { enemyLook } from './figures';
import { RIG_FRAMES } from './rig';

const ROLES: [string, number, boolean, boolean][] = [
  ['runner', 0, false, false], ['runner', 1, false, false], ['guard', 0, false, false], ['scout', 0, false, false], ['heavy', 0, false, false],
  ['courier', 0, false, false], ['boss', 0, false, false], ['runner', 0, true, false],
];
/** Resolves to a PNG data URL once the era's sheet has loaded (null if it never does). */
export async function rigSheet(era: EraId, k = 2.2): Promise<string | null> {
  const figs = new FigCache();
  figs.reset(k, era);
  const rows: { still: HTMLCanvasElement; frames: HTMLCanvasElement[]; ox: number; oy: number; m: number }[] = [];
  for (const [role, id, boat, alt] of ROLES) {
    const look = enemyLook(era, role, id, boat, alt);
    if (!look) continue;
    let still = null;
    for (let i = 0; i < 100 && !still; i++) { figs.budget = 5; still = figs.sprite(look, TINT_NONE); if (!still) await new Promise((r) => setTimeout(r, 100)); }
    if (!still) return null;
    const frames: HTMLCanvasElement[] = [];
    let m = 0;
    for (let f = 0; f < RIG_FRAMES; f++) { figs.rigBudget = 5; const p = figs.posed(look, TINT_NONE, f); if (p) { frames.push(p.cv); m = p.ox - still.ox; } }
    rows.push({ still: still.cv, frames, ox: still.ox, oy: still.oy, m });
  }
  const cw = Math.max(...rows.map((r) => r.still.width + 2 * r.m)) + 6, ch = rows.map((r) => r.still.height + 2 * r.m + 6);
  const cv = document.createElement('canvas'); cv.width = cw * (RIG_FRAMES + 1); cv.height = ch.reduce((a, b) => a + b, 0);
  const c = cv.getContext('2d')!;
  c.fillStyle = '#5d7d4a'; c.fillRect(0, 0, cv.width, cv.height);
  let y = 0;
  rows.forEach((r, i) => {
    c.strokeStyle = 'rgba(0,0,0,0.25)'; c.beginPath(); c.moveTo(0, y + r.m + r.oy + 3); c.lineTo(cv.width, y + r.m + r.oy + 3); c.stroke();
    c.drawImage(r.still, 3 + r.m, y + 3 + r.m);
    r.frames.forEach((f, j) => c.drawImage(f, cw * (j + 1) + 3, y + 3));
    y += ch[i];
  });
  return cv.toDataURL('image/png');
}
