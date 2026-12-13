// Baked figure sprites: one small canvas per (role, skin variant, frame, pose, boat, flash) at the current zoom.
// Figures are painted once with paths and then drawn with drawImage (TD brief 8: bake once).
import type { EraId } from '../types';
import { FigRole, figureBox, paintFigure } from './figures';

/** Walk-cycle frames per role. */
export const FRAMES = 12;
export const POSE_WALK = 0, POSE_IDLE = 1, POSE_DAZED = 2;
export interface Baked { cv: HTMLCanvasElement; ox: number; oy: number; w: number; h: number }

const rim = (role: FigRole) => role !== 'crew' && role !== 'villager' && role !== 'flag';

export class FigCache {
  private m = new Map<string, Baked>();
  private k = 0;
  private era: EraId | '' = '';
  /** Bakes left this frame; past the budget figures are painted directly. */
  budget = 0;
  count = 0;

  /** k: canvas pixels per figure unit. Clears the cache when the zoom or era changes. */
  reset(k: number, era: EraId) {
    const kq = Math.round(k * 50) / 50;
    if (kq !== this.k || era !== this.era) { this.m.clear(); this.k = kq; this.era = era; this.count = 0; }
  }
  get scale() { return this.k; }
  has(key: string) { return this.m.has(key); }

  /** A baked sprite, or null when this frame's baking budget is spent. */
  get(role: FigRole, variant: number, frame: number, pose: number, boat: boolean, flash: boolean, alt = false): Baked | null {
    const key = role + '|' + variant + '|' + frame + '|' + pose + '|' + (boat ? 1 : 0) + '|' + (flash ? 1 : 0) + (alt ? '|a' : '');
    const hit = this.m.get(key);
    if (hit) return hit;
    if (this.budget <= 0 || !this.era || this.k <= 0) return null;
    this.budget--;
    const k = this.k;
    const box = figureBox(role, boat);
    const pad = 3;
    const w = Math.ceil((box.r - box.l) * k) + pad * 2, h = Math.ceil((box.b - box.t) * k) + pad * 2;
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, w); cv.height = Math.max(1, h);
    const c = cv.getContext('2d')!;
    const ox = -box.l * k + pad, oy = -box.t * k + pad;
    c.setTransform(k, 0, 0, k, ox, oy);
    paintFigure(c, { role, era: this.era, variant, ph: frame / FRAMES, moving: pose === POSE_WALK, boat, dazed: pose === POSE_DAZED, alt });
    let out = cv;
    if (rim(role)) { // a faint light rim so dark figures stay readable on dark roads and water
      out = document.createElement('canvas'); out.width = cv.width; out.height = cv.height;
      const o = out.getContext('2d')!;
      const sil = document.createElement('canvas'); sil.width = cv.width; sil.height = cv.height;
      const sc = sil.getContext('2d')!; sc.drawImage(cv, 0, 0); sc.globalCompositeOperation = 'source-in'; sc.fillStyle = '#fff6de'; sc.fillRect(0, 0, w, h);
      const d = Math.max(1, Math.min(2.4, k * 1.3));
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; o.drawImage(sil, Math.cos(a) * d, Math.sin(a) * d); }
      o.globalCompositeOperation = 'source-in'; o.fillStyle = 'rgba(255,246,222,0.42)'; o.fillRect(0, 0, w, h); o.globalCompositeOperation = 'source-over';
      o.drawImage(cv, 0, 0);
    }
    if (flash) {
      const c = out.getContext('2d')!;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'source-atop';
      c.fillStyle = 'rgba(255,250,240,0.82)';
      c.fillRect(0, 0, w, h);
      c.globalCompositeOperation = 'source-over';
    }
    const b: Baked = { cv: out, ox, oy, w, h };
    this.m.set(key, b);
    this.count++;
    return b;
  }
}
