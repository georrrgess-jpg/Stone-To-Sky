// Baked figure sprites: one small canvas per (role, skin variant, frame, pose, boat, flash) at the current zoom.
// Figures are painted once with paths and then drawn with drawImage (TD brief 8: bake once).
import type { EraId } from '../types';
import { SPRITES, SpriteRect } from '../gen/sprites';
import { image, loaded } from './assets';
import { EnemyLook, FigRole, figureBox, paintFigure } from './figures';
import { buildRig, posedFrame, Rig, RIG_FRAMES } from './rig';

/** Painted sprite variants: plain, white (hit flash), frost (slowed), fire (burning), shield and haste halos. */
export const TINT_NONE = 0, TINT_WHITE = 1, TINT_FROST = 2, TINT_FIRE = 3, TINT_SHIELD = 4, TINT_HASTE = 5;
const TINT_COL = ['', '#fffaf0', '#7fc4ff', '#ff8a2a', '#a9d6ff', '#ff8a3a'];
function mk(w: number, h: number) { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; return cv; }
/** A sheet region scaled to w × h, halving in steps so small sprites stay smooth instead of grainy. */
function scaled(im: HTMLImageElement, r: SpriteRect, w: number, h: number): HTMLCanvasElement {
  let src: CanvasImageSource = im, sx = r.x, sy = r.y, sw = r.w, sh = r.h;
  while (sw / 2 > w * 1.6) {
    const nw = Math.ceil(sw / 2), nh = Math.ceil(sh / 2), t = mk(nw, nh), tc = t.getContext('2d')!;
    tc.imageSmoothingQuality = 'high'; tc.drawImage(src, sx, sy, sw, sh, 0, 0, nw, nh);
    src = t; sx = 0; sy = 0; sw = nw; sh = nh;
  }
  const out = mk(w, h), oc = out.getContext('2d')!;
  oc.imageSmoothingQuality = 'high'; oc.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
  return out;
}
/** The shape of an image filled with one colour. */
function silhouette(src: HTMLCanvasElement, col: string): HTMLCanvasElement {
  const out = mk(src.width, src.height), c = out.getContext('2d')!;
  c.drawImage(src, 0, 0); c.globalCompositeOperation = 'source-in'; c.fillStyle = col; c.fillRect(0, 0, out.width, out.height);
  return out;
}

/** A tinted copy of a sprite drawn into c: a flat-colour silhouette, or a soft halo for shield and haste. */
function tintInto(c: CanvasRenderingContext2D, base: HTMLCanvasElement, tint: number) {
  const col = TINT_COL[tint];
  if (tint === TINT_SHIELD || tint === TINT_HASTE) { // soft halo: the silhouette spread out in rings, fading
    const sil = silhouette(base, col);
    for (const [rad, al] of [[4, 0.14], [2.6, 0.24], [1.4, 0.36]]) {
      c.globalAlpha = al;
      for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; c.drawImage(sil, Math.cos(a) * rad, Math.sin(a) * rad); }
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'destination-out'; c.drawImage(base, 0, 0); c.globalCompositeOperation = 'source-over';
  } else c.drawImage(silhouette(base, col), 0, 0);
}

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
    if (kq !== this.k || era !== this.era) { this.m.clear(); this.rigs.clear(); this.k = kq; this.era = era; this.count = 0; }
  }
  get scale() { return this.k; }

  /**
   * A painted enemy sprite prerendered at the current zoom (k canvas px per unit times the look's own scale), with a
   * faint light rim, or one of its tinted variants: a white silhouette for hit flashes, frost, fire, and soft halos
   * for shielded and hasted units. All variants of one sprite share the same box, so they overlay exactly.
   * Null when this frame's baking budget is spent or the sheet is not loaded (draw from the sheet instead).
   */
  sprite(look: EnemyLook, tint: number): Baked | null {
    const key = look.key + '#' + look.k + '#' + tint;
    const hit = this.m.get(key);
    if (hit) return hit;
    const base = tint === TINT_NONE ? null : this.sprite(look, TINT_NONE);
    if (tint !== TINT_NONE && !base) return null;
    if (this.budget <= 0 || this.k <= 0) return null;
    const r = SPRITES[look.key];
    if (!r) return null;
    const im = image(r.sheet);
    if (!loaded(im)) return null;
    this.budget--;
    const s = this.k * look.k; // canvas px per atlas px
    const pad = 5;
    const iw = Math.max(1, Math.round(r.w * s)), ih = Math.max(1, Math.round(r.h * s));
    const w = iw + pad * 2, h = ih + pad * 2;
    const cv = mk(w, h), c = cv.getContext('2d')!;
    if (tint === TINT_NONE) {
      const body = scaled(im, r, iw, ih);
      // rim: a light outline one pixel out, so dark sprites stay readable on dark roads and water
      const sil = silhouette(body, '#fff6de');
      const rim = mk(w, h), rc = rim.getContext('2d')!;
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; rc.drawImage(sil, pad + Math.cos(a), pad + Math.sin(a)); }
      c.globalAlpha = 0.35; c.drawImage(rim, 0, 0); c.globalAlpha = 1; // one flat pass, so the copies do not pile up
      c.drawImage(body, pad, pad);
    } else if (base) tintInto(c, base.cv, tint);
    const b: Baked = { cv, ox: w / 2, oy: pad + ih, w, h };
    this.m.set(key, b);
    this.count++;
    return b;
  }
  has(key: string) { return this.m.has(key); }

  private rigs = new Map<string, Rig | null>();
  /** Rig bakes left this frame (rig analysis or one posed frame each); past it enemies show their still sprite. */
  rigBudget = 0;
  /**
   * A posed frame (0..RIG_FRAMES-1) of a painted enemy's rig, or one of its tints, in the same units as sprite() (the
   * box grows by the rig's margin). Null while it is not baked yet (draw the still sprite instead).
   */
  posed(look: EnemyLook, tint: number, frame: number): Baked | null {
    const key = look.key + '#' + look.k + '#' + tint + '#r' + frame;
    const hit = this.m.get(key);
    if (hit) return hit;
    const still = this.sprite(look, TINT_NONE);
    if (!still) return null;
    let b: Baked;
    if (tint !== TINT_NONE) {
      const pb = this.posed(look, TINT_NONE, frame);
      if (!pb || this.rigBudget <= 0) return null;
      this.rigBudget--;
      const cv = mk(pb.w, pb.h); tintInto(cv.getContext('2d')!, pb.cv, tint);
      b = { cv, ox: pb.ox, oy: pb.oy, w: pb.w, h: pb.h };
    } else {
      const rk = look.key + '#' + look.k;
      let rig = this.rigs.get(rk);
      if (rig === undefined) {
        if (this.rigBudget <= 0) return null;
        this.rigBudget--;
        try { rig = buildRig(still.cv, look.motion, look.key); } catch { rig = null; }
        this.rigs.set(rk, rig);
      }
      if (!rig || this.rigBudget <= 0) return null;
      this.rigBudget--;
      const cv = posedFrame(rig, (frame % RIG_FRAMES) / RIG_FRAMES);
      b = { cv, ox: still.ox + rig.m, oy: still.oy + rig.m, w: cv.width, h: cv.height };
    }
    this.m.set(key, b);
    this.count++;
    return b;
  }
  /** Whether a sprite's rig was built and found nothing to move (then its still sprite is the right one). */
  unrigged(look: EnemyLook): boolean { return this.rigs.get(look.key + '#' + look.k) === null; }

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
