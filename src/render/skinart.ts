// Tower skins: every chest find is a cosmetic skin for an age's towers. Visual only (never touches the sim or its RNG).
// Common = clean recolour, Rare = trim + blue shimmer + soft glow, Epic = purple aura, finials and rising motes,
// Legendary = gold prismatic rays, halo, crown and orbiting sparks. Drawn live in battle (world.ts) and in the UI previews.
import type { EraId, Tier } from '../types';
import { ITEMS } from '../data/eras';
import { image, loaded, spriteRect, towerSprite } from './assets';
import { SKIN_HOOKS } from './skins';

type Ctx = CanvasRenderingContext2D;
const TAU = Math.PI * 2, OUT = '#2a1a3a';

interface Theme { pal: string[]; aura: string; motif: string }
/** Per age: six palette colours (recolours and trim), the aura colour and the finial shape that suits it. */
const THEME: Record<EraId, Theme> = {
  stone: { pal: ['#c8743a', '#8a9a4a', '#d8b24a', '#7a5a8a', '#b84a3a', '#e8d0a0'], aura: '#ffb347', motif: 'leaf' },
  bronze: { pal: ['#2f8fa8', '#c9892b', '#7a4a2a', '#3aa88a', '#d8bb5a', '#8a5a9a'], aura: '#8ff0e4', motif: 'wave' },
  ancient: { pal: ['#b8352b', '#e8e0d0', '#2f4f9a', '#d8b44a', '#6a2f6a', '#3a7a5a'], aura: '#ffe27a', motif: 'laurel' },
  norse: { pal: ['#2f6a9a', '#a8432e', '#8fd0ff', '#4a6a3a', '#b8a888', '#5a3a7a'], aura: '#8fd0ff', motif: 'rune' },
  middle: { pal: ['#b83a3a', '#2f4f9a', '#d8a82e', '#2f7a5a', '#6a4a8a', '#c8c0a8'], aura: '#f2b632', motif: 'banner' },
  renaissance: { pal: ['#c9506a', '#2f5fd0', '#e0b450', '#3a8a6a', '#8a5aaa', '#e8c8a0'], aura: '#fde7a0', motif: 'gem' },
  sail: { pal: ['#28507a', '#d9a441', '#9a3a2a', '#3a8aa8', '#e8e0c8', '#4a6a3a'], aura: '#c4ecff', motif: 'wave' },
  steam: { pal: ['#b86a2a', '#2f7a55', '#6a7a8a', '#c8a84a', '#8a3a2a', '#3a5a8a'], aura: '#ffe0a0', motif: 'cog' },
  jazz: { pal: ['#2a9d8f', '#c85aa0', '#d9c27a', '#4a3aa8', '#e8682a', '#2a2a3a'], aura: '#f6e7aa', motif: 'note' },
  modern: { pal: ['#e8452e', '#2f6fd0', '#f08a24', '#2a9a6a', '#8a8a9a', '#f0f0f0'], aura: '#5596de', motif: 'neon' },
  future: { pal: ['#59e6ff', '#f08a24', '#a85af0', '#4af0a0', '#e8f0f8', '#2a4a6a'], aura: '#59e6ff', motif: 'circuit' },
};
const RANK: Record<Tier, number> = { common: 0, rare: 1, epic: 2, legendary: 3 };
const AMT = [0.74, 0.68, 0.58, 0.42];
const RARE_GLOW = '#5aa0ff', EPIC_GLOW = '#a86bff', GOLD = '#f5c24a';

export interface SkinLook { id: string; rank: number; tier: Tier; tint: string; amt: number; accent: string; aura: string; motif: string; towers: string[] }
export const SKIN_LOOK: Record<string, SkinLook> = {};
for (const it of ITEMS) {
  const th = THEME[it.era], i = it.index, rank = RANK[it.tier];
  const tint = i < 5 ? th.pal[i] : i < 9 ? th.pal[(i + 1) % 6] : i < 11 ? th.pal[i - 7] : '#e8c46a';
  const accent = rank === 0 ? tint : rank === 1 ? th.pal[(i + 3) % 6] : rank === 2 ? th.pal[i % 6] : GOLD;
  SKIN_LOOK[it.id] = { id: it.id, rank, tier: it.tier, tint, amt: AMT[rank], accent, aura: th.aura, motif: th.motif, towers: it.towers };
}
const rgbOf = (c: string) => { const n = parseInt(c.slice(1), 16); return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`; };
const rgba = (c: string, a: number) => `rgba(${rgbOf(c)},${a})`;
for (const id of Object.keys(SKIN_LOOK)) { // the tier accents of an upgraded tower follow the skin (skins.ts look hook)
  const L = SKIN_LOOK[id];
  SKIN_HOOKS[id] = { look: (lk) => ({ ...lk, skin: id, ...(lk.lvl >= 1 && L.rank > 0 ? { col: L.accent, rgb: rgbOf(L.accent) } : {}) }) };
}

// ── recoloured sprite cache ──
const tints = new Map<string, HTMLCanvasElement>();
function tinted(key: string, color: string, amt: number): HTMLCanvasElement | null {
  const r = spriteRect(key); if (!r) return null;
  const im = image(r.sheet); if (!loaded(im)) return null;
  const ck = key + color + amt;
  let cv = tints.get(ck); if (cv) return cv;
  cv = document.createElement('canvas'); cv.width = r.w; cv.height = r.h;
  const g = cv.getContext('2d')!;
  g.drawImage(im, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
  g.globalCompositeOperation = 'color'; g.globalAlpha = amt; g.fillStyle = color; g.fillRect(0, 0, r.w, r.h);
  g.globalCompositeOperation = 'destination-in'; g.globalAlpha = 1; g.drawImage(im, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
  if (tints.size > 140) tints.clear();
  tints.set(ck, cv);
  return cv;
}
let scratch: HTMLCanvasElement | null = null;

// ── shapes ──
function star(c: Ctx, x: number, y: number, r: number, col: string, a: number) {
  c.globalAlpha = a; c.fillStyle = col; c.beginPath();
  c.moveTo(x, y - r); c.quadraticCurveTo(x + r * 0.16, y - r * 0.16, x + r, y); c.quadraticCurveTo(x + r * 0.16, y + r * 0.16, x, y + r);
  c.quadraticCurveTo(x - r * 0.16, y + r * 0.16, x - r, y); c.quadraticCurveTo(x - r * 0.16, y - r * 0.16, x, y - r); c.fill(); c.globalAlpha = 1;
}
function leaf(c: Ctx, x: number, y: number, s: number, a: string, b: string, ang = 0) {
  c.save(); c.translate(x, y); c.rotate(ang); c.fillStyle = a; c.strokeStyle = OUT; c.lineWidth = 1.3;
  c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(-s, -s, 0, -2 * s); c.quadraticCurveTo(s, -s, 0, 0); c.fill(); c.stroke();
  c.strokeStyle = b; c.lineWidth = 1; c.beginPath(); c.moveTo(0, -s * 0.2); c.lineTo(0, -s * 1.7); c.stroke(); c.restore();
}
/** A small ornament standing on (x, y), about 2s tall, in the age's motif. */
function fin(c: Ctx, m: string, x: number, y: number, s: number, a: string, b: string, tt: number) {
  c.lineJoin = 'round'; c.lineCap = 'round'; c.fillStyle = a; c.strokeStyle = OUT; c.lineWidth = 1.3;
  switch (m) {
    case 'leaf': leaf(c, x, y, s, a, b); break;
    case 'laurel': leaf(c, x - s * 0.3, y, s * 0.8, a, b, -0.6); leaf(c, x + s * 0.3, y, s * 0.8, a, b, 0.6); break;
    case 'flame': case 'wave': {
      const sw = Math.sin(tt * 5 + x) * s * 0.25;
      c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x - s * 1.1, y - s * 0.6, x + sw, y - s * 2.2); c.quadraticCurveTo(x + s * 1.1, y - s * 0.6, x, y); c.fill(); c.stroke();
      c.fillStyle = b; c.beginPath(); c.moveTo(x, y - 1); c.quadraticCurveTo(x - s * 0.5, y - s * 0.5, x + sw * 0.6, y - s * 1.3); c.quadraticCurveTo(x + s * 0.5, y - s * 0.5, x, y - 1); c.fill(); break;
    }
    case 'rune': c.strokeStyle = a; c.lineWidth = 2.6; c.beginPath(); c.moveTo(x, y); c.lineTo(x, y - 2 * s); c.moveTo(x, y - 1.7 * s); c.lineTo(x + s * 0.8, y - 2.1 * s); c.moveTo(x, y - s); c.lineTo(x + s * 0.8, y - 1.4 * s); c.stroke(); c.strokeStyle = b; c.lineWidth = 1; c.stroke(); break;
    case 'banner': {
      const w = Math.sin(tt * 4 + x) * s * 0.2;
      c.strokeStyle = OUT; c.lineWidth = 2; c.beginPath(); c.moveTo(x, y); c.lineTo(x, y - 2.3 * s); c.stroke();
      c.fillStyle = a; c.lineWidth = 1.3; c.beginPath(); c.moveTo(x, y - 2.2 * s); c.lineTo(x + s * 1.4, y - 1.8 * s + w); c.lineTo(x, y - 1.2 * s); c.closePath(); c.fill(); c.stroke(); break;
    }
    case 'gem': case 'neon': case 'circuit': {
      c.beginPath(); c.moveTo(x, y); c.lineTo(x - s * 0.8, y - s); c.lineTo(x, y - 2 * s); c.lineTo(x + s * 0.8, y - s); c.closePath(); c.fill(); c.stroke();
      c.fillStyle = b; c.globalAlpha = 0.8; c.beginPath(); c.moveTo(x, y - 0.2 * s); c.lineTo(x - s * 0.35, y - s); c.lineTo(x, y - 1.8 * s); c.closePath(); c.fill(); c.globalAlpha = 1;
      if (m !== 'gem') { c.strokeStyle = b; c.lineWidth = 1.2; c.beginPath(); c.arc(x, y - s, s * (1.1 + Math.sin(tt * 3) * 0.1), 0, TAU); c.stroke(); }
      break;
    }
    case 'cog': {
      c.save(); c.translate(x, y - s); c.rotate(tt * 0.8);
      for (let i = 0; i < 8; i++) { c.rotate(TAU / 8); c.fillRect(-s * 0.18, -s * 1.05, s * 0.36, s * 0.4); }
      c.beginPath(); c.arc(0, 0, s * 0.8, 0, TAU); c.fill(); c.stroke(); c.fillStyle = b; c.beginPath(); c.arc(0, 0, s * 0.3, 0, TAU); c.fill(); c.restore(); break;
    }
    case 'note': {
      c.beginPath(); c.ellipse(x - s * 0.2, y - s * 0.3, s * 0.5, s * 0.36, -0.4, 0, TAU); c.fill(); c.stroke();
      c.strokeStyle = a; c.lineWidth = 2; c.beginPath(); c.moveTo(x + s * 0.2, y - s * 0.4); c.lineTo(x + s * 0.2, y - 2 * s); c.quadraticCurveTo(x + s, y - 1.7 * s, x + s * 0.8, y - s * 1.1); c.stroke(); break;
    }
    default: star(c, x, y - s, s, a, 1);
  }
}

// ── effect layers (tower-local frame: feet at 0,0; the tower stands w x h, y grows down) ──
function under(c: Ctx, L: SkinLook, w: number, h: number, tt: number, calm: boolean, lite: boolean, seed: number) {
  const cy = -h * 0.5;
  c.save();
  c.strokeStyle = rgba(L.rank ? L.accent : L.tint, L.rank ? 0.8 : 0.55); c.lineWidth = 2.2; c.beginPath(); c.ellipse(0, 7, w * 0.46, 12, 0, 0, TAU); c.stroke();
  if (L.rank >= 1) { // soft glow
    const col = L.rank === 1 ? RARE_GLOW : L.rank === 2 ? EPIC_GLOW : GOLD, pulse = 0.85 + 0.15 * Math.sin(tt * 2.4 + seed);
    const R = h * (0.62 + L.rank * 0.16) * pulse, g = c.createRadialGradient(0, cy, 4, 0, cy, R);
    g.addColorStop(0, rgba(col, 0.2 + L.rank * 0.08)); g.addColorStop(1, rgba(col, 0)); c.fillStyle = g; c.beginPath(); c.arc(0, cy, R, 0, TAU); c.fill();
    c.strokeStyle = rgba(col, 0.55); c.lineWidth = 1.6; c.beginPath(); c.ellipse(0, 7, w * 0.54, 15, 0, 0, TAU); c.stroke();
  }
  if (L.rank >= 2) { // turning dashed ring at the feet
    c.strokeStyle = rgba(L.rank === 2 ? EPIC_GLOW : GOLD, 0.9); c.lineWidth = 2.4; c.setLineDash([9, 7]); c.lineDashOffset = -tt * 22;
    c.beginPath(); c.ellipse(0, 7, w * 0.62, 18, 0, 0, TAU); c.stroke(); c.setLineDash([]);
  }
  if (L.rank === 3) { // prismatic rays and a halo
    const n = lite ? 8 : 14, R = h * 1.05;
    for (let i = 0; i < n; i++) {
      const a = tt * 0.35 + (i / n) * TAU, hue = (tt * 50 + i * 360 / n) % 360;
      c.fillStyle = `hsla(${hue},95%,68%,0.3)`; c.beginPath(); c.moveTo(0, cy); c.lineTo(Math.cos(a - 0.07) * R, cy + Math.sin(a - 0.07) * R * 0.9); c.lineTo(Math.cos(a + 0.07) * R, cy + Math.sin(a + 0.07) * R * 0.9); c.closePath(); c.fill();
    }
    c.strokeStyle = rgba(GOLD, 0.85); c.lineWidth = 2.5; c.beginPath(); c.ellipse(0, -h - 12, w * 0.26, 6, 0, 0, TAU); c.stroke();
  }
  c.restore();
}
function over(c: Ctx, L: SkinLook, w: number, h: number, tt: number, calm: boolean, lite: boolean, seed: number) {
  const a = L.accent, b = L.rank === 3 ? '#fff6c8' : L.aura, topY = -h + 4;
  c.save();
  if (L.rank >= 1) { // a trim belt round the tower and a finial on top
    c.strokeStyle = OUT; c.lineWidth = 6; c.beginPath(); c.ellipse(0, -h * 0.16, w * 0.4, 8, 0, 0.05 * Math.PI, 0.95 * Math.PI); c.stroke();
    c.strokeStyle = a; c.lineWidth = 3.4; c.stroke();
    fin(c, L.motif, 0, topY, 6 + L.rank * 2.5, a, b, tt);
  }
  if (L.rank >= 2) {
    for (const sd of [-1, 1]) fin(c, L.motif, sd * w * 0.46, -h * 0.5, 5 + L.rank * 1.5, a, b, tt + sd);
    const n = lite ? 3 : 7;
    for (let i = 0; i < n; i++) { // motes rise along the tower
      const ph = (tt * 0.45 + i / n + seed * 0.37) % 1, x = Math.sin(i * 12.9 + seed) * w * 0.42;
      star(c, x, -h * 0.1 - ph * h * 1.05, 2.2 + (i % 3), i % 2 ? '#ffffff' : (L.rank === 2 ? '#c9a2ff' : '#ffe9a0'), Math.sin(ph * Math.PI) * 0.95);
    }
  }
  if (L.rank === 3) { // crown, wings and orbiting sparks
    for (const sd of [-1, 1]) { fin(c, L.motif, sd * w * 0.2, topY + 2, 6, GOLD, '#fff6c8', tt + sd); }
    c.strokeStyle = OUT; c.lineWidth = 5; c.fillStyle = GOLD;
    for (const sd of [-1, 1]) for (let k = 0; k < 3; k++) { c.beginPath(); c.moveTo(sd * w * 0.36, -h * 0.55 + k * 4); c.quadraticCurveTo(sd * (w * 0.7 + k * 7), -h * (0.7 - k * 0.08), sd * (w * 0.62 + k * 5), -h * (0.95 - k * 0.12)); c.stroke(); }
    c.lineWidth = 2.4; c.strokeStyle = GOLD;
    for (const sd of [-1, 1]) for (let k = 0; k < 3; k++) { c.beginPath(); c.moveTo(sd * w * 0.36, -h * 0.55 + k * 4); c.quadraticCurveTo(sd * (w * 0.7 + k * 7), -h * (0.7 - k * 0.08), sd * (w * 0.62 + k * 5), -h * (0.95 - k * 0.12)); c.stroke(); }
    const n = lite ? 4 : 9;
    for (let i = 0; i < n; i++) {
      const an = tt * 1.1 + (i / n) * TAU, hue = (tt * 70 + i * 40) % 360;
      star(c, Math.cos(an) * w * 0.62, -h * 0.5 + Math.sin(an) * h * 0.18 + Math.sin(an * 2) * 4, 3.4, `hsl(${hue},100%,72%)`, 0.55 + 0.4 * Math.sin(an * 3));
    }
  }
  c.restore();
}

/**
 * Draw a skinned tower sprite with its effects. Origin (x, y) is the sprite's bottom centre, as for drawSprite().
 * Returns false when the skin is unknown or the art is not loaded yet (the caller then draws the plain sprite).
 */
export function drawSkinSprite(c: Ctx, skinId: string, spriteKey: string, x: number, y: number, maxW: number, maxH: number, now: number, calm: boolean, lite: boolean, seed = 0): boolean {
  const L = SKIN_LOOK[skinId]; if (!L) return false;
  const r = spriteRect(spriteKey); if (!r) return false;
  const cv = tinted(spriteKey, L.tint, L.amt); if (!cv) return false;
  const k = Math.min(maxW / r.w, maxH / r.h), w = r.w * k, h = r.h * k, tt = calm ? 1.7 : now;
  c.save(); c.translate(x, y);
  under(c, L, w, h, tt, calm, lite, seed);
  if (L.rank >= 1 && !calm && !lite) { // a bright band sweeps over the tower's own silhouette
    if (!scratch) scratch = document.createElement('canvas');
    if (scratch.width !== cv.width || scratch.height !== cv.height) { scratch.width = cv.width; scratch.height = cv.height; }
    const g = scratch.getContext('2d')!, W = cv.width, H = cv.height;
    g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, W, H); g.drawImage(cv, 0, 0);
    const q = ((tt * 0.42 + seed * 0.21) % 1.7) - 0.35, bx = q * (W + H) - H;
    const gr = g.createLinearGradient(bx, H, bx + H, 0);
    const mid = L.rank === 1 ? 'rgba(170,215,255,0.8)' : L.rank === 2 ? 'rgba(225,190,255,0.85)' : 'rgba(255,240,170,0.9)';
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, mid); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.globalCompositeOperation = 'source-atop'; g.fillStyle = gr; g.fillRect(0, 0, W, H);
    c.drawImage(scratch, -w / 2, -h, w, h);
  } else c.drawImage(cv, -w / 2, -h, w, h);
  over(c, L, w, h, tt, calm, lite, seed);
  c.restore();
  return true;
}

// ── live previews for the chest pages, reveal and loadout (a canvas that animates while it is on screen) ──
interface Prev { cv: HTMLCanvasElement; draw: (t: number) => void; born: number; last: number }
const live = new Set<Prev>();
let raf = 0, calmAt = 0, calmV = false;
const isCalm = (t: number) => { if (t - calmAt > 1) { calmAt = t; calmV = !!document.querySelector('.reduced') || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches); } return calmV; };
function loop(ms: number) {
  raf = 0;
  if (!document.hidden) for (const p of live) {
    if (!p.cv.isConnected) { if (ms - p.born > 1500) live.delete(p); continue; }
    if (ms - p.last < 33) continue;
    p.last = ms; p.draw(ms / 1000);
  }
  if (live.size) raf = requestAnimationFrame(loop);
}
/**
 * A canvas showing `tower` (final-tier art) wearing `skinId` ('' = plain). Redraws itself about 30 times a second while
 * it is attached to the page; the tower sprite appears as soon as its sheet has loaded.
 */
export function skinPreview(tower: string, skinId: string, w: number, h: number, lvl = 2, still = false): HTMLCanvasElement {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cv = document.createElement('canvas'); cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  cv.style.cssText = `width:${w}px;height:${h}px;display:block;max-width:100%`; cv.className = 'skin-prev';
  let key = towerSprite(tower, lvl, 0); if (!spriteRect(key)) key = tower;
  const seed = (tower.length * 7 + skinId.length * 3) % 5;
  const draw = (ms: number) => {
    const g = cv.getContext('2d')!, calm = still || isCalm(ms * 1000);
    const sc = Math.min(w / 190, h / 200);
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    g.translate(w / 2, h * 0.9); g.scale(sc, sc); // battle-size art, so ornaments keep their proportions
    g.fillStyle = 'rgba(30,20,40,0.22)'; g.beginPath(); g.ellipse(0, 0, 50, 10, 0, 0, TAU); g.fill();
    const ok = skinId && drawSkinSprite(g, skinId, key, 0, 0, 122, 132, ms, calm, h < 90, seed);
    if (!ok) { const r = spriteRect(key); const im = r && image(r.sheet); if (r && im && loaded(im)) { const k = Math.min(122 / r.w, 132 / r.h); g.drawImage(im, r.x, r.y, r.w, r.h, -r.w * k / 2, -r.h * k, r.w * k, r.h * k); } }
  };
  const p: Prev = { cv, draw, born: performance.now(), last: 0 };
  draw(0);
  if (!still) live.add(p);
  const r = spriteRect(key); if (r) { const im = image(r.sheet); if (!loaded(im)) im.addEventListener('load', () => draw(performance.now() / 1000), { once: true }); }
  if (!still && !raf) raf = requestAnimationFrame(loop);
  return cv;
}
