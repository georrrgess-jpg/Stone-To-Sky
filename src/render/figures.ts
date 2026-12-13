// Procedural characters drawn in world units: enemies per role and era, boats, bosses, crews and villagers.
// Everything is drawn facing right with the feet at (0, 0); callers flip, scale and cache the result.
// Painted-cartoon look: dark plum outlines, flat fills with a soft shade on the far side and a top-left highlight.
import type { EraId, Role } from '../types';
import { ERA_COLOR } from '../data/eras';
import { SPRITES } from '../gen/sprites';
import { image, loaded } from './assets';

type Ctx = CanvasRenderingContext2D;
export type FigRole = Role | 'crew' | 'villager' | 'flag';
const TAU = Math.PI * 2;
export const OUT = '#2b1a2a';
const LW = 1.25; // outline width in figure units
const SKIN = ['#eab98c', '#c98f62', '#f2cfa6', '#a8703f'];

// ── colour helpers ───────────────────────────────────────────────────────────
const shadeCache = new Map<string, string>();
/** Mix a #rrggbb colour toward black (k < 0) or white (k > 0). */
export function shade(hex: string, k: number): string {
  const key = hex + k;
  let v = shadeCache.get(key);
  if (v) return v;
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  if (k < 0) { r *= 1 + k; g *= 1 + k; b *= 1 + k; } else { r += (255 - r) * k; g += (255 - g) * k; b += (255 - b) * k; }
  v = '#' + [r, g, b].map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('');
  shadeCache.set(key, v);
  return v;
}

// ── drawing primitives ───────────────────────────────────────────────────────
function ell(c: Ctx, x: number, y: number, rx: number, ry: number, fill: string, stroke = true) {
  c.fillStyle = fill; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, TAU); c.fill();
  if (stroke) { c.strokeStyle = OUT; c.lineWidth = LW; c.stroke(); }
}
/** An outlined stroke: a limb, a pole or a strap. */
function limb(c: Ctx, pts: number[], w: number, col: string, out = true) {
  c.lineCap = 'round'; c.lineJoin = 'round';
  c.beginPath(); c.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
  if (out) { c.strokeStyle = OUT; c.lineWidth = w + LW * 2; c.stroke(); }
  c.strokeStyle = col; c.lineWidth = w; c.stroke();
}
/** Fill the current path, add a far-side shade and a highlight inside it, then outline it. */
function solid(c: Ctx, fill: string, sx = -0.2, hl = true) {
  c.fillStyle = fill; c.fill();
  c.save(); c.clip();
  c.fillStyle = 'rgba(30,10,40,0.22)'; c.fillRect(-60 + sx * 0, -120, 60 + sx * 10, 240);
  if (hl) { c.fillStyle = 'rgba(255,255,240,0.16)'; c.fillRect(-2, -120, 60, 50); }
  c.restore();
  c.strokeStyle = OUT; c.lineWidth = LW; c.stroke();
}
function poly(c: Ctx, pts: number[]) { c.beginPath(); c.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.closePath(); }

// ── role and era tables ──────────────────────────────────────────────────────
interface Props { hip: number; tor: number; tw: number; bw: number; hr: number; lw: number; aw: number; st: number; lift: number; lean: number; bob: number }
const PROPS: Record<string, Props> = {
  runner: { hip: 11, tor: 11.5, tw: 5.2, bw: 4.6, hr: 5.4, lw: 3.0, aw: 2.6, st: 5, lift: 3, lean: 0.16, bob: 1.4 },
  scout: { hip: 10, tor: 10.5, tw: 4.8, bw: 4.4, hr: 5.5, lw: 2.7, aw: 2.4, st: 4.6, lift: 3.4, lean: 0.3, bob: 1.1 },
  guard: { hip: 11, tor: 12, tw: 6.1, bw: 5.5, hr: 5.4, lw: 3.3, aw: 2.9, st: 3.8, lift: 2, lean: 0.05, bob: 1 },
  heavy: { hip: 10, tor: 14, tw: 8.6, bw: 7.8, hr: 5.5, lw: 4.4, aw: 3.9, st: 4, lift: 1.6, lean: 0.04, bob: 1.7 },
  courier: { hip: 11, tor: 11, tw: 5, bw: 4.6, hr: 5.3, lw: 3, aw: 2.6, st: 4.8, lift: 2.8, lean: 0.12, bob: 1.3 },
  crew: { hip: 11, tor: 12, tw: 6, bw: 5.4, hr: 5.4, lw: 3.2, aw: 2.8, st: 3.6, lift: 2, lean: 0, bob: 1 },
  villager: { hip: 11, tor: 11.5, tw: 5.4, bw: 5.6, hr: 5.4, lw: 3, aw: 2.6, st: 3.4, lift: 1.8, lean: 0, bob: 0.9 },
  flag: { hip: 11, tor: 12, tw: 6, bw: 5.4, hr: 5.4, lw: 3.2, aw: 2.8, st: 3.6, lift: 2, lean: 0, bob: 1 },
};
/** Overall size of each role relative to a runner. */
export const ROLE_SCALE: Record<string, number> = { runner: 1, scout: 0.86, guard: 1.1, heavy: 1.3, courier: 1, boss: 1.12, crew: 1, villager: 1, flag: 1 };
/** World units travelled per walk cycle at scale 1, so feet do not slide. */
export function strideOf(role: string): number { if (role === 'boss') return 40; const p = PROPS[role] || PROPS.runner; return 4 * p.st * (ROLE_SCALE[role] || 1); }
/** Height of the figure's head top above the feet, in units at scale 1 (before ROLE_SCALE). */
export function figureTop(role: string): number {
  if (role === 'boss') return 70;
  const p = PROPS[role] || PROPS.runner; return (p.hip + p.tor + p.hr * 2 + 3) * (ROLE_SCALE[role] || 1);
}
/** Bounds (units, feet at 0,0) a figure can paint into, for sprite caching. */
export function figureBox(role: string, boat: boolean): { l: number; r: number; t: number; b: number } {
  const k = ROLE_SCALE[role] || 1;
  if (role === 'boss') return { l: -64 * k, r: 72 * k, t: -106 * k, b: 14 * k }; // the carnival float's sun reaches -102
  if (boat) return { l: -34 * k, r: 36 * k, t: -60 * k, b: 12 * k };
  return { l: -26 * k, r: 28 * k, t: -58 * k, b: 6 * k };
}

interface EraStyle { legs: string | null; boot: string; head: string; weapon: string; shield: string; heavyW: string; item: string; stripes?: boolean; glow?: string; tunic?: string; hull: string }
const STYLE: Record<EraId, EraStyle> = {
  stone: { legs: null, boot: '#5a3b24', head: 'hair', weapon: 'club', shield: 'hide', heavyW: 'log', item: 'torch', hull: 'raft' },
  bronze: { legs: null, boot: '#6b4a2c', head: 'cap', weapon: 'spear', shield: 'round', heavyW: 'axe', item: 'torch', hull: 'reed' },
  ancient: { legs: null, boot: '#6b4a2c', head: 'crest', weapon: 'sword', shield: 'scutum', heavyW: 'hammer', item: 'torch', hull: 'galley' },
  norse: { legs: '#8a7656', boot: '#5a3b24', head: 'norse', weapon: 'handaxe', shield: 'viking', heavyW: 'beardaxe', item: 'warhorn', hull: 'longship' },
  middle: { legs: '#6c7280', boot: '#3a2a22', head: 'kettle', weapon: 'sword', shield: 'heater', heavyW: 'mace', item: 'torch', hull: 'cog' },
  renaissance: { legs: '#e9dcc0', boot: '#3a2a22', head: 'morion', weapon: 'rapier', shield: 'pavise', heavyW: 'halberd', item: 'lantern', hull: 'gondola' },
  sail: { legs: '#e9e1cf', boot: '#2e2622', head: 'bandana', weapon: 'cutlass', shield: 'buckler', heavyW: 'anchor', item: 'spyglass', stripes: true, hull: 'sloop' },
  steam: { legs: '#3b3532', boot: '#221c1a', head: 'bowler', weapon: 'wrench', shield: 'plate', heavyW: 'bigwrench', item: 'lamp', hull: 'launch' },
  jazz: { legs: '#3d3b44', boot: '#1e1a1a', head: 'flatcap', weapon: 'cane', shield: 'trashlid', heavyW: 'drum', item: 'camera', hull: 'motor' },
  modern: { legs: '#4b5444', boot: '#22252a', head: 'helmet', weapon: 'baton', shield: 'riot', heavyW: 'ram', item: 'radio', hull: 'speed' },
  future: { legs: '#3d4450', boot: '#2a2f38', head: 'visor', weapon: 'blade', shield: 'hex', heavyW: 'cannon', item: 'visor', glow: '#ff7a3a', hull: 'hover' },
};
/**
 * How "late" an era looks (materials: wood, iron, steel), on the original eight-era scale. The position in ERA_ORDER
 * moved when the Norse Age, Renaissance and Jazz Age were inserted, so looks are keyed here instead.
 */
const LOOK: Record<EraId, number> = { stone: 0, bronze: 1, ancient: 2, norse: 2, middle: 3, renaissance: 4, sail: 4, steam: 5, jazz: 5, modern: 6, future: 7 };
/** Hulls rowed with a single paddle by the rider. */
const PADDLE = new Set(['raft', 'reed', 'cog', 'sloop']);

export interface PaintOpts {
  role: FigRole; era: EraId; variant: number; ph: number; moving: boolean; boat?: boolean;
  col?: string; col2?: string; /** stunned pose */ dazed?: boolean;
  /** boss only: the era's alternative finale vehicle (Renaissance carnival float, Jazz Age airship) */ alt?: boolean;
}

// ── two-bone leg ─────────────────────────────────────────────────────────────
function leg(c: Ctx, hx: number, hy: number, fx: number, fy: number, len: number, w: number, col: string, boot: string) {
  const l1 = len * 0.53, l2 = len * 0.53;
  let dx = fx - hx, dy = fy - hy; let d = Math.hypot(dx, dy);
  if (d > l1 + l2 - 0.05) { const k = (l1 + l2 - 0.05) / d; dx *= k; dy *= k; fx = hx + dx; fy = hy + dy; d = l1 + l2 - 0.05; }
  const a = Math.atan2(dy, dx);
  const cosK = Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
  const ka = a - Math.acos(cosK); // knee bends forward (+x)
  const kx = hx + Math.cos(ka) * l1, ky = hy + Math.sin(ka) * l1;
  limb(c, [hx, hy, kx, ky, fx, fy - 0.6], w, col);
  c.fillStyle = boot; c.beginPath(); c.ellipse(fx + 1.3, fy - 1, w * 0.8 + 0.4, w * 0.45 + 0.3, 0, 0, TAU); c.fill();
  c.strokeStyle = OUT; c.lineWidth = LW; c.stroke();
}

// ── humans ───────────────────────────────────────────────────────────────────
function paintHuman(c: Ctx, o: PaintOpts) {
  const P = PROPS[o.role] || PROPS.runner;
  const ei = LOOK[o.era];
  const S = STYLE[o.era];
  const pal = ERA_COLOR[o.era];
  const friendly = o.role === 'crew' || o.role === 'villager' || o.role === 'flag';
  const body = o.col || (o.role === 'guard' || o.role === 'heavy' ? pal.enemy2 : pal.enemy);
  const trim = o.col2 || (o.role === 'guard' || o.role === 'heavy' ? pal.enemy : pal.enemy2);
  const skin = SKIN[o.variant % 4];
  const legCol = friendly ? shade(body, -0.35) : (S.legs || skin);
  const boot = friendly ? '#4a3222' : S.boot;
  const mv = o.moving && !o.boat;
  const a = o.ph * TAU;
  const lift = mv ? (1 - Math.abs(Math.sin(a))) * P.bob : 0;
  const hipY = -P.hip - lift;
  const topY = hipY - P.tor;
  const lean = o.dazed ? -0.12 : mv ? P.lean : o.boat ? 0.05 : 0;
  // back arm swing (opposite to its leg)
  const swing = mv ? -Math.sin(a) : o.boat ? Math.sin(a) * 0.8 : 0;
  // legs
  if (!o.boat) {
    for (const i of [0, 1]) {
      const la = a + i * Math.PI;
      const fx = mv ? Math.sin(la) * P.st + 0.6 : (i ? 2.2 : -1.8);
      const fy = mv ? -Math.max(0, Math.cos(la)) * P.lift : 0;
      leg(c, i ? 1.2 : -1, hipY + 1, fx, fy, P.hip, P.lw, i ? legCol : shade(legCol, -0.28), i ? boot : shade(boot, -0.25));
    }
  }
  c.save();
  c.translate(0, hipY); c.rotate(lean); c.translate(0, -hipY);
  const shY = topY + 2.6, shX = 0.4;
  // cape (scout) and back gear go behind the torso
  if (o.role === 'scout') {
    const fl = mv ? Math.sin(a * 2) * 1.6 : 0;
    c.beginPath(); c.moveTo(-P.tw + 1, topY + 1); c.quadraticCurveTo(-P.tw - 7, topY + 7 + fl, -P.tw - 10 - fl, hipY + 4);
    c.lineTo(-P.tw - 3, hipY + 2 + fl * 0.5); c.quadraticCurveTo(-P.tw, hipY - 2, -P.tw + 2, hipY);
    c.closePath(); solid(c, shade(trim, -0.1), 0, false);
  }
  if (o.role === 'courier') { // tall flag pole and a bundle on the back
    const wv = Math.sin(a * 2 + 1) * 1.4;
    limb(c, [-P.tw - 1, hipY + 1, -P.tw - 3, topY - 20], 1.5, '#6b4a2c');
    c.beginPath(); c.moveTo(-P.tw - 3, topY - 20); c.quadraticCurveTo(-P.tw - 9, topY - 19 + wv, -P.tw - 15, topY - 20 - wv);
    c.lineTo(-P.tw - 14.5, topY - 12.5 - wv); c.quadraticCurveTo(-P.tw - 9, topY - 11.5 + wv, -P.tw - 3, topY - 13);
    c.closePath(); c.fillStyle = '#f6c12e'; c.fill(); c.strokeStyle = OUT; c.lineWidth = LW; c.stroke();
    c.fillStyle = '#c2372f'; c.beginPath(); c.arc(-P.tw - 9, topY - 16, 1.6, 0, TAU); c.fill();
    c.beginPath(); c.ellipse(-P.tw - 1.5, (topY + hipY) / 2 - 0.5, 4.6, 6, -0.15, 0, TAU);
    solid(c, ei >= 6 ? '#59606a' : ei >= 4 ? '#8a6a45' : '#b8925c');
    limb(c, [-P.tw + 1, topY + 1.5, P.tw - 1, hipY - 1], 1.4, shade(trim, -0.2), false);
  }
  if (o.role === 'heavy' && S.heavyW === 'bigwrench') { // boiler pack
    c.beginPath(); c.roundRect(-P.tw - 5, topY + 1, 7, P.tor - 2, 3); solid(c, '#9a7a4a');
    limb(c, [-P.tw - 2, topY + 1, -P.tw - 2, topY - 5], 2.4, '#4a4440');
  }
  // back arm
  const bh = [shX - 1 + swing * 4.2, shY + 8.5];
  limb(c, [shX - 1, shY, (shX - 1 + bh[0]) / 2 - 1.2, shY + 4.6, bh[0], bh[1]], P.aw, shade(body, -0.3));
  ell(c, bh[0], bh[1], P.aw * 0.55, P.aw * 0.55, shade(skin, -0.2));
  // torso
  c.beginPath();
  const mid = (hipY + topY) / 2;
  c.moveTo(-P.bw, hipY + 1.5); c.lineTo(P.bw, hipY + 1.5);
  c.quadraticCurveTo(P.tw + 1.2, mid, P.tw, topY + 2.5); c.quadraticCurveTo(P.tw, topY, P.tw - 2.5, topY);
  c.lineTo(-P.tw + 2.5, topY); c.quadraticCurveTo(-P.tw, topY, -P.tw, topY + 2.5); c.quadraticCurveTo(-P.tw - 1.2, mid, -P.bw, hipY + 1.5);
  c.closePath();
  const tunic = o.role === 'villager' ? body : body;
  c.fillStyle = tunic; c.fill();
  c.save(); c.clip();
  if (!friendly && S.stripes) { c.fillStyle = '#f3ead8'; for (let y = topY + 2; y < hipY; y += 4) c.fillRect(-12, y, 24, 1.8); }
  if (!friendly && o.era === 'middle' && o.role !== 'scout') { c.fillStyle = '#9aa1ab'; c.fillRect(-12, topY, 24, P.tor + 3); c.fillStyle = body; c.fillRect(-P.tw * 0.55, topY + 1, P.tw * 1.1, P.tor + 2); }
  if (!friendly && (o.era === 'ancient') && (o.role === 'guard' || o.role === 'heavy' || o.role === 'runner')) { c.fillStyle = 'rgba(220,226,236,0.55)'; for (let y = topY + 2; y < hipY - 2; y += 3.4) c.fillRect(-12, y, 24, 1.6); }
  if (!friendly && o.era === 'steam') { c.fillStyle = shade(body, 0.25); c.fillRect(-1, topY, 2, P.tor + 2); c.fillStyle = '#d9b25a'; for (let y = topY + 3; y < hipY; y += 3.5) c.fillRect(1.6, y, 1.4, 1.4); }
  if (!friendly && o.era === 'future') { c.fillStyle = S.glow!; c.fillRect(-12, mid - 0.6, 24, 1.2); c.fillRect(P.tw - 2.6, topY, 1.2, P.tor); }
  if (!friendly && o.era === 'modern') { c.fillStyle = shade(body, -0.25); c.fillRect(-12, topY + 2, 24, 4.6); }
  if (!friendly && o.era === 'norse') { c.fillStyle = trim; c.fillRect(-12, hipY - 5, 24, 2.6); c.fillStyle = '#e6c25a'; for (let x = -P.bw; x < P.bw; x += 3) c.fillRect(x, hipY - 4.3, 1.4, 1.2); }
  if (!friendly && o.era === 'renaissance') { c.fillStyle = '#f3d27a'; for (let x = -P.tw + 1.6; x < P.tw; x += 3.6) c.fillRect(x, topY + 3, 1.5, P.tor - 3); }
  if (!friendly && o.era === 'jazz') { // white shirt collar, red suspenders and a bow tie
    c.fillStyle = '#f3ead8'; c.fillRect(-1.6, topY, 4.4, P.tor * 0.6);
    c.fillStyle = '#c2372f'; c.fillRect(-P.tw * 0.55, topY, 1.5, P.tor + 2); c.fillRect(P.tw * 0.42, topY, 1.5, P.tor + 2);
  }
  c.fillStyle = 'rgba(30,10,40,0.24)'; c.fillRect(-20, topY - 2, 20 - P.tw * 0.35, P.tor + 6);
  c.fillStyle = 'rgba(255,250,235,0.18)'; c.fillRect(P.tw * 0.2, topY, P.tw, P.tor * 0.45);
  c.restore();
  c.strokeStyle = OUT; c.lineWidth = LW; c.stroke();
  // belt and hem
  c.fillStyle = friendly ? '#5d4630' : trim; c.fillRect(-P.bw - 0.2, hipY - 1.6, P.bw * 2 + 0.4, 2.4);
  c.strokeStyle = OUT; c.lineWidth = 0.8; c.strokeRect(-P.bw - 0.2, hipY - 1.6, P.bw * 2 + 0.4, 2.4);
  if (o.era === 'norse' && !friendly) { // fur mantle over the shoulders
    c.fillStyle = '#d9c6a0'; c.strokeStyle = OUT; c.lineWidth = 0.9; c.beginPath();
    for (let i = 0; i <= 6; i++) { const x = -P.tw - 0.6 + (i / 6) * (P.tw * 2 + 1.2); c.lineTo(x, topY + 3.2 + (i % 2 ? 1.6 : 0)); }
    c.lineTo(P.tw + 0.6, topY - 0.4); c.quadraticCurveTo(0, topY - 2.6, -P.tw - 0.6, topY - 0.4); c.closePath(); c.fill(); c.stroke();
  }
  if (o.era === 'jazz' && !friendly) { c.fillStyle = '#c2372f'; poly(c, [0.6, topY + 1.2, -1.8, topY - 0.2, -1.8, topY + 2.6]); c.fill(); poly(c, [0.6, topY + 1.2, 3, topY - 0.2, 3, topY + 2.6]); c.fill(); }
  if (o.era === 'stone' && !friendly) { c.fillStyle = body; poly(c, [-P.bw, hipY + 1, -P.bw + 2, hipY + 4, -P.bw + 4, hipY + 1.5, -0.5, hipY + 4.2, 1.5, hipY + 1.5, 3.6, hipY + 4, P.bw, hipY + 1]); c.fill(); c.strokeStyle = OUT; c.lineWidth = 0.9; c.stroke(); }
  if (o.role === 'heavy') { // shoulder plates and a broad belly band
    for (const sx of [-P.tw + 1, P.tw - 2.5]) { c.beginPath(); c.ellipse(sx, topY + 2.4, 3.8, 3, 0, 0, TAU); solid(c, ei >= 6 ? '#59606a' : ei >= 2 ? '#a9b1bc' : '#8a6a45'); }
  }
  // head
  const hx = 1.2, hy = topY - P.hr + 0.8 + (o.dazed ? 0.6 : 0);
  limb(c, [0.6, topY + 0.5, 0.9, hy + 2], 2.6, shade(skin, -0.15));
  if (o.role === 'scout' && !friendly) { // hood behind the head
    c.beginPath(); c.moveTo(hx - P.hr - 1.6, hy + 3); c.quadraticCurveTo(hx - P.hr - 6, hy - 6, hx - 1, hy - P.hr - 2.2); c.quadraticCurveTo(hx + P.hr + 1.6, hy - P.hr, hx + P.hr + 1.2, hy + 1); c.lineTo(hx + 2, hy + 3); c.closePath();
    solid(c, shade(trim, -0.1));
  }
  c.beginPath(); c.arc(hx, hy, P.hr, 0, TAU); c.fillStyle = skin; c.fill();
  c.save(); c.clip(); c.fillStyle = 'rgba(120,50,30,0.22)'; c.beginPath(); c.arc(hx - 3.5, hy + 1.2, P.hr, 0, TAU); c.fill(); c.restore();
  c.strokeStyle = OUT; c.lineWidth = LW; c.beginPath(); c.arc(hx, hy, P.hr, 0, TAU); c.stroke();
  // face: eye, brow, nose
  if (o.dazed) { c.strokeStyle = OUT; c.lineWidth = 0.9; c.beginPath(); c.moveTo(hx + 1.6, hy - 1.6); c.lineTo(hx + 3.6, hy + 0.2); c.moveTo(hx + 3.6, hy - 1.6); c.lineTo(hx + 1.6, hy + 0.2); c.stroke(); }
  else { c.fillStyle = OUT; c.beginPath(); c.ellipse(hx + 2.7, hy - 0.6, 0.9, 1.25, 0, 0, TAU); c.fill(); if (!friendly) { c.strokeStyle = OUT; c.lineWidth = 0.9; c.beginPath(); c.moveTo(hx + 1.3, hy - 2.7); c.lineTo(hx + 4, hy - 1.9); c.stroke(); } }
  c.fillStyle = shade(skin, -0.12); c.beginPath(); c.arc(hx + P.hr - 0.2, hy + 0.8, 1.1, 0, TAU); c.fill();
  if (o.era === 'stone' && !friendly) { c.fillStyle = '#c2372f'; c.fillRect(hx + 0.6, hy + 1.4, 3.6, 0.9); }
  if (o.era === 'norse' && !friendly && o.role !== 'scout') { // a braided beard
    const bc = ['#c46a2a', '#e0b050', '#7a4a26'][o.variant % 3];
    c.beginPath(); c.moveTo(hx - 2.6, hy + 1); c.quadraticCurveTo(hx - 1.5, hy + P.hr + 3.5, hx + 2.2, hy + P.hr + 4.2); c.quadraticCurveTo(hx + P.hr + 0.6, hy + 3, hx + P.hr - 0.4, hy + 0.6); c.quadraticCurveTo(hx + 2, hy + 2.4, hx - 2.6, hy + 1); solid(c, bc, 0, false);
    c.fillStyle = '#e6c25a'; c.fillRect(hx + 1.4, hy + P.hr + 1.8, 1.8, 1.2);
  }
  headgear(c, o, S, hx, hy, P.hr, body, trim, ei, friendly);
  // front arm, weapon, shield
  frontGear(c, o, S, P, shX, shY, hipY, topY, swing, body, trim, skin, ei, friendly, a);
  c.restore();
}

function headgear(c: Ctx, o: PaintOpts, S: EraStyle, hx: number, hy: number, r: number, body: string, trim: string, ei: number, friendly: boolean) {
  if (o.role === 'villager') { c.beginPath(); c.arc(hx - 0.4, hy - 1, r + 0.3, Math.PI * 0.95, Math.PI * 2.05); c.closePath(); solid(c, ['#5a3b24', '#2f2a26', '#8a5a2c'][o.variant % 3], 0, false); return; }
  if (friendly) { // player crews: rounded helmet in their colour with a plume
    c.beginPath(); c.arc(hx, hy - 0.6, r + 0.8, Math.PI * 1.02, Math.PI * 1.98); c.lineTo(hx + r + 1.6, hy - 0.4); c.lineTo(hx - r - 0.8, hy - 0.4); c.closePath(); solid(c, trim === '#f3ead8' ? '#d9dde2' : shade(body, 0.1));
    c.beginPath(); c.ellipse(hx - 1, hy - r - 1.6, 3.4, 1.6, -0.3, 0, TAU); solid(c, o.col2 || '#f3ead8', 0, false);
    return;
  }
  const tough = o.role === 'guard' || o.role === 'heavy';
  if (o.role === 'scout') { if (o.era === 'future') { c.fillStyle = S.glow!; c.fillRect(hx + 0.5, hy - 1.8, r + 0.6, 1.8); } return; }
  switch (S.head) {
    case 'hair': {
      c.beginPath(); c.arc(hx - 0.6, hy - 0.8, r + 0.4, Math.PI * 0.85, Math.PI * 2.02); c.quadraticCurveTo(hx - 2, hy - 2, hx - r - 1.5, hy + 2.5); c.closePath(); solid(c, '#4a3222', 0, false);
      if (tough) { c.beginPath(); c.moveTo(hx - 1, hy - r - 0.5); c.quadraticCurveTo(hx - 4, hy - r - 6, hx - 7, hy - r - 5); c.quadraticCurveTo(hx - 4, hy - r - 2, hx - 2.5, hy - r + 0.8); c.closePath(); solid(c, '#efe6cf', 0, false); }
      else { limb(c, [hx - 3, hy - r + 0.6, hx - 6, hy - r - 4], 1.4, '#efe6cf'); }
      break;
    }
    case 'cap': {
      c.beginPath(); c.moveTo(hx - r - 1, hy - 0.4); c.quadraticCurveTo(hx - 1, hy - r - (tough ? 7 : 5), hx + 1.5, hy - r - (tough ? 7 : 5)); c.quadraticCurveTo(hx + r + 1, hy - 3, hx + r + 1.2, hy - 0.4); c.closePath(); solid(c, '#c8913a');
      c.fillStyle = shade('#c8913a', -0.3); c.fillRect(hx - r - 1, hy - 1.4, r * 2 + 2.2, 1.4);
      break;
    }
    case 'crest': {
      c.beginPath(); c.arc(hx, hy - 0.5, r + 0.9, Math.PI, Math.PI * 2); c.lineTo(hx + r + 0.9, hy + 1); c.lineTo(hx - r - 0.9, hy + 2.5); c.closePath(); solid(c, '#b7bfca');
      c.beginPath(); c.moveTo(hx - r, hy - r + 1); c.quadraticCurveTo(hx - 1, hy - r - (tough ? 7 : 5), hx + r - 0.5, hy - r + 0.5); c.quadraticCurveTo(hx, hy - r - 1.5, hx - r, hy - r + 1); solid(c, '#c2372f', 0, false);
      break;
    }
    case 'norse': {
      if (tough) { // round iron helmet with a nose guard
        c.beginPath(); c.arc(hx, hy - 0.6, r + 0.8, Math.PI * 1.02, Math.PI * 1.98); c.closePath(); solid(c, '#9aa1ab');
        c.fillStyle = '#6c7280'; c.fillRect(hx - r - 0.6, hy - 1.6, r * 2 + 1.4, 1.4); c.fillRect(hx - 0.4, hy - r - 0.6, 1.2, r);
        limb(c, [hx + r - 0.6, hy - 1.2, hx + r - 0.2, hy + 1.6], 1.2, '#6c7280');
      } else { // hair with a braid down the back and a cloth headband
        const hc = ['#c46a2a', '#e0b050', '#7a4a26'][o.variant % 3];
        c.beginPath(); c.arc(hx - 0.5, hy - 0.8, r + 0.4, Math.PI * 0.9, Math.PI * 2.02); c.closePath(); solid(c, hc, 0, false);
        limb(c, [hx - r, hy, hx - r - 1.6, hy + 4, hx - r - 1, hy + 7.5], 1.8, hc);
        c.fillStyle = trim; c.fillRect(hx - r + 0.2, hy - 2.8, r * 2 - 0.2, 1.4);
      }
      break;
    }
    case 'morion': {
      if (tough) { // morion: a combed steel helmet with an upturned brim
        c.beginPath(); c.moveTo(hx - r - 4, hy - 2.6); c.quadraticCurveTo(hx, hy - 0.4, hx + r + 4, hy - 2.6); c.quadraticCurveTo(hx, hy - 1.8, hx - r - 4, hy - 2.6); solid(c, '#c9ced6', 0, false);
        c.beginPath(); c.arc(hx, hy - 1.8, r - 0.2, Math.PI, 0); c.closePath(); solid(c, '#d9dde2');
        c.beginPath(); c.moveTo(hx - r + 1, hy - r + 0.6); c.quadraticCurveTo(hx, hy - r - 4.6, hx + r - 1, hy - r + 0.6); c.closePath(); solid(c, '#b7bfca', 0, false);
        c.fillStyle = '#e6c25a'; c.beginPath(); c.arc(hx - r + 1.2, hy - 2.4, 0.8, 0, TAU); c.arc(hx + r - 1.2, hy - 2.4, 0.8, 0, TAU); c.fill();
      } else { // floppy beret with a feather
        c.beginPath(); c.ellipse(hx - 0.6, hy - r + 0.8, r + 2.4, 2.6, -0.15, 0, TAU); solid(c, trim, 0, false);
        c.beginPath(); c.moveTo(hx - 2, hy - r - 0.6); c.quadraticCurveTo(hx - 7, hy - r - 7, hx - 9, hy - r - 3); c.quadraticCurveTo(hx - 6, hy - r - 2.5, hx - 2, hy - r + 0.6); c.closePath(); solid(c, '#f3ead8', 0, false);
      }
      break;
    }
    case 'flatcap': {
      if (tough) { // fedora with a band
        c.beginPath(); c.ellipse(hx, hy - r + 1.4, r + 3, 1.4, 0, 0, TAU); solid(c, '#2f2b30', 0, false);
        c.beginPath(); c.moveTo(hx - r + 0.6, hy - r + 1.2); c.lineTo(hx - r + 1.4, hy - r - 4.6); c.quadraticCurveTo(hx, hy - r - 3, hx + r - 1.4, hy - r - 4.6); c.lineTo(hx + r - 0.6, hy - r + 1.2); c.closePath(); solid(c, '#3a3540');
        c.fillStyle = '#c2372f'; c.fillRect(hx - r + 0.8, hy - r - 0.6, r * 2 - 1.6, 1.4);
      } else { // flat cap with a short peak
        c.beginPath(); c.moveTo(hx - r - 0.6, hy - 1); c.quadraticCurveTo(hx - r, hy - r - 2.6, hx + 1, hy - r - 2.2); c.quadraticCurveTo(hx + r + 1.6, hy - r - 1.4, hx + r + 1, hy - 1.6); c.closePath(); solid(c, ['#8a7a62', '#5f6a7a', '#6b5a4a'][o.variant % 3]);
        c.beginPath(); c.ellipse(hx + r, hy - 1.6, 3.2, 1, 0.1, 0, TAU); solid(c, '#4a4040', 0, false);
      }
      break;
    }
    case 'kettle': {
      c.beginPath(); c.arc(hx, hy - 0.8, r + 0.5, Math.PI * 1.05, Math.PI * 1.95); c.closePath(); solid(c, '#a9b1bc');
      c.beginPath(); c.ellipse(hx, hy - 1.4, r + (tough ? 4 : 3), 1.6, 0, 0, TAU); solid(c, '#8d95a1', 0, false);
      if (tough) { c.fillStyle = OUT; c.fillRect(hx + 1, hy - 0.6, r, 1.2); }
      break;
    }
    case 'bandana': {
      if (tough) { // tricorn
        c.beginPath(); c.moveTo(hx - r - 3, hy - 1.5); c.quadraticCurveTo(hx, hy - r - 6, hx + r + 3, hy - 1.5); c.quadraticCurveTo(hx, hy - r + 0.5, hx - r - 3, hy - 1.5); solid(c, '#2b2328');
        c.fillStyle = '#d9b25a'; c.fillRect(hx - r - 1, hy - 2.6, r * 2 + 2, 0.9);
      } else {
        c.beginPath(); c.arc(hx, hy - 0.6, r + 0.4, Math.PI * 1.05, Math.PI * 1.95); c.closePath(); solid(c, '#c2372f', 0, false);
        limb(c, [hx - r, hy - 1.5, hx - r - 3.2, hy + 1.2], 1.3, '#c2372f');
        c.fillStyle = '#f3ead8'; c.beginPath(); c.arc(hx - 1, hy - r + 1.3, 0.8, 0, TAU); c.arc(hx + 2, hy - r + 1.8, 0.7, 0, TAU); c.fill();
      }
      break;
    }
    case 'bowler': {
      if (tough) { c.beginPath(); c.roundRect(hx - r + 0.5, hy - r - 6.5, r * 2 - 1, 6.5, 1.2); solid(c, '#2b2328'); }
      else { c.beginPath(); c.arc(hx, hy - r + 1.2, r - 0.4, Math.PI, 0); c.closePath(); solid(c, '#3a3032'); }
      c.beginPath(); c.ellipse(hx, hy - r + 1.2, r + 2.2, 1.2, 0, 0, TAU); solid(c, '#2b2328', 0, false);
      c.fillStyle = '#c9a56b'; c.beginPath(); c.arc(hx + 2.8, hy - 0.8, 1.7, 0, TAU); c.fill(); c.strokeStyle = OUT; c.lineWidth = 0.8; c.stroke();
      c.fillStyle = '#bfe3f0'; c.beginPath(); c.arc(hx + 2.8, hy - 0.8, 0.9, 0, TAU); c.fill();
      break;
    }
    case 'helmet': {
      c.beginPath(); c.arc(hx, hy - 0.4, r + 0.9, Math.PI * 1.02, Math.PI * 1.98); c.lineTo(hx + r + 1.6, hy); c.lineTo(hx - r - 0.9, hy); c.closePath(); solid(c, tough ? '#3e4638' : '#56604c');
      if (tough) { c.fillStyle = 'rgba(160,210,230,0.75)'; c.beginPath(); c.roundRect(hx + 0.6, hy - 2.6, r + 1, 3.6, 1); c.fill(); c.strokeStyle = OUT; c.lineWidth = 0.8; c.stroke(); }
      break;
    }
    case 'visor': {
      c.beginPath(); c.arc(hx, hy - 0.2, r + 1, 0, TAU); solid(c, '#d9dde2');
      c.fillStyle = '#2a2f38'; c.beginPath(); c.roundRect(hx - 0.5, hy - 2.6, r + 1.6, 3.8, 1.6); c.fill();
      c.fillStyle = S.glow!; c.fillRect(hx + 0.5, hy - 1.3, r, 1.2);
      if (tough) { limb(c, [hx - 2, hy - r - 0.6, hx - 3, hy - r - 4.5], 1, '#59606a'); c.fillStyle = S.glow!; c.beginPath(); c.arc(hx - 3, hy - r - 4.8, 1.2, 0, TAU); c.fill(); }
      break;
    }
  }
}

function weapon(c: Ctx, kind: string, x: number, y: number, ang: number, len: number, glow?: string) {
  c.save(); c.translate(x, y); c.rotate(ang);
  switch (kind) {
    case 'club': limb(c, [-2, 0, len * 0.75, 0], 2, '#7a5230'); c.beginPath(); c.ellipse(len * 0.78, 0, 3.4, 2.5, 0, 0, TAU); solid(c, '#8f6a3e', 0, false); break;
    case 'spear': limb(c, [-5, 0, len, 0], 1.3, '#7a5230'); poly(c, [len - 0.5, -1.8, len + 4.5, 0, len - 0.5, 1.8]); solid(c, '#d9a441', 0, false); break;
    case 'sword': case 'cutlass': limb(c, [-1.5, 0, 2, 0], 1.8, '#5d4630'); limb(c, [1.6, -2.2, 1.6, 2.2], 1.2, '#c9a56b');
      c.beginPath(); c.moveTo(2, -1.1); c.lineTo(len * 0.8, -1); if (kind === 'cutlass') c.quadraticCurveTo(len * 0.9, 1.6, len * 0.7, 1.4); else c.lineTo(len * 0.86, 0.1); c.lineTo(2, 1.1); c.closePath(); solid(c, '#dfe4ea', 0, false); break;
    case 'wrench': limb(c, [-1, 0, len * 0.72, 0], 1.8, '#7d8590'); c.beginPath(); c.arc(len * 0.74, 0, 2.6, 0.7, TAU - 0.7); c.lineWidth = 1.8; c.strokeStyle = OUT; c.stroke(); c.strokeStyle = '#9aa1ab'; c.lineWidth = 1; c.stroke(); break;
    case 'handaxe': limb(c, [-1, 0, len * 0.82, 0], 1.7, '#7a5230'); c.beginPath(); c.moveTo(len * 0.62, -0.8); c.quadraticCurveTo(len * 0.66, -5.6, len * 0.88, -5.4); c.lineTo(len * 0.86, 1.2); c.closePath(); solid(c, '#c9ced6', 0, false); break;
    case 'rapier': limb(c, [-1.5, 0, 1.6, 0], 1.6, '#5d4630'); c.beginPath(); c.arc(1.4, 0, 2.4, -1.4, 1.4); c.strokeStyle = OUT; c.lineWidth = 1.6; c.stroke(); c.strokeStyle = '#e6c25a'; c.lineWidth = 0.8; c.stroke();
      c.strokeStyle = OUT; c.lineWidth = 2.2; c.beginPath(); c.moveTo(2, 0); c.lineTo(len * 1.05, 0); c.stroke(); c.strokeStyle = '#eef1f4'; c.lineWidth = 1; c.stroke(); break;
    case 'cane': limb(c, [-2, 0, len * 0.86, 0], 1.6, '#3a2a22'); c.beginPath(); c.arc(len * 0.86, -2.2, 2.2, Math.PI / 2, -Math.PI * 0.9, true); c.strokeStyle = OUT; c.lineWidth = 3.2; c.stroke(); c.strokeStyle = '#3a2a22'; c.lineWidth = 1.6; c.stroke(); c.fillStyle = '#e6c25a'; c.fillRect(-2.6, -1, 1.4, 2); break;
    case 'warhorn': c.beginPath(); c.moveTo(-1, -1); c.quadraticCurveTo(len * 0.5, -3.5, len * 0.8, -1.5); c.lineTo(len * 0.86, 3.6); c.quadraticCurveTo(len * 0.5, 1.6, -1, 1); c.closePath(); solid(c, '#efe2c4', 0, false); c.fillStyle = '#c9a56b'; c.fillRect(len * 0.3, -2.4, 1.4, 4); break;
    case 'lantern': limb(c, [-1, 0, len * 0.8, 0], 1.2, '#7a5230'); limb(c, [len * 0.8, 0, len * 0.8, 3], 0.6, '#3a2a22', false); ell(c, len * 0.8, 6, 3.2, 3.6, '#e8463a'); c.fillStyle = 'rgba(255,230,140,0.9)'; c.beginPath(); c.arc(len * 0.8 - 0.8, 5.4, 1.2, 0, TAU); c.fill(); break;
    case 'camera': c.beginPath(); c.roundRect(-1, -3, 6, 5, 1); solid(c, '#2b2328', 0, false); ell(c, 5.6, -0.5, 1.6, 1.6, '#9aa1ab'); limb(c, [1, -3, 1, -6.5], 0.8, '#59606a', false); ell(c, 1, -7.6, 2, 1.4, '#f4f1ea'); break;
    case 'baton': limb(c, [-1, 0, len * 0.66, 0], 2, '#2b2f36'); limb(c, [1.5, 0, 1.5, 2.6], 1.2, '#2b2f36'); break;
    case 'blade': limb(c, [-1, 0, 2.4, 0], 2.2, '#59606a'); c.globalAlpha = 0.9; limb(c, [3, 0, len * 0.86, 0], 1.8, glow || '#ff7a3a', false); c.globalAlpha = 1; c.strokeStyle = '#fff5e0'; c.lineWidth = 0.7; c.beginPath(); c.moveTo(3, 0); c.lineTo(len * 0.84, 0); c.stroke(); break;
    case 'torch': limb(c, [-1, 0, len * 0.5, 0], 1.6, '#7a5230'); c.fillStyle = '#ffb040'; c.beginPath(); c.ellipse(len * 0.56, 0, 2.6, 1.8, 0, 0, TAU); c.fill(); c.fillStyle = '#fff1a0'; c.beginPath(); c.arc(len * 0.56, 0, 1, 0, TAU); c.fill(); break;
    case 'spyglass': limb(c, [0, 0, len * 0.5, 0], 2.4, '#c9a56b'); limb(c, [len * 0.3, 0, len * 0.55, 0], 1.6, '#8a6a45', false); break;
    case 'lamp': limb(c, [0, 0, 0, 3.5], 0.9, '#3b3532', false); c.beginPath(); c.roundRect(-1.8, 3.4, 3.6, 4.4, 1); solid(c, '#ffe08a', 0, false); break;
    case 'radio': c.beginPath(); c.roundRect(-1.5, -2.6, 3.4, 5.6, 0.8); solid(c, '#2b2f36', 0, false); limb(c, [1, -2.6, 1, -6], 0.8, '#2b2f36', false); break;
  }
  c.restore();
}

function shieldShape(c: Ctx, kind: string, x: number, y: number, k: number, face: string, rim: string, glow?: string) {
  c.save(); c.translate(x, y); c.scale(k, k);
  switch (kind) {
    case 'hide': c.beginPath(); c.ellipse(0, 0, 5.2, 7.2, 0, 0, TAU); solid(c, '#b8925c'); limb(c, [0, -6, 0, 6], 0.8, '#6b4a2c', false); limb(c, [-4, 0, 4, 0], 0.8, '#6b4a2c', false); break;
    case 'round': c.beginPath(); c.arc(0, 0, 6.6, 0, TAU); solid(c, '#c8913a'); c.beginPath(); c.arc(0, 0, 4.4, 0, TAU); c.strokeStyle = shade('#c8913a', -0.35); c.lineWidth = 0.9; c.stroke(); ell(c, 0, 0, 1.6, 1.6, '#f0d27a'); break;
    case 'scutum': c.beginPath(); c.roundRect(-4.6, -8.4, 9.2, 16.8, 2.6); solid(c, '#c2372f'); c.strokeStyle = '#e6c25a'; c.lineWidth = 0.9; c.strokeRect(-3.2, -7, 6.4, 14); ell(c, 0, 0, 1.8, 1.8, '#e6c25a'); break;
    case 'heater': c.beginPath(); c.moveTo(-5.6, -7); c.lineTo(5.6, -7); c.lineTo(5.6, -1); c.quadraticCurveTo(5, 5, 0, 8.4); c.quadraticCurveTo(-5, 5, -5.6, -1); c.closePath(); solid(c, face);
      c.save(); c.clip(); c.fillStyle = rim; c.fillRect(-1.4, -8, 2.8, 17); c.fillRect(-6, -2.4, 12, 2.6); c.restore(); c.strokeStyle = OUT; c.lineWidth = LW; c.stroke(); break;
    case 'viking': { c.beginPath(); c.arc(0, 0, 7, 0, TAU); c.fillStyle = face; c.fill(); c.save(); c.clip(); c.fillStyle = '#f3ead8'; c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, 8, -Math.PI / 2, 0); c.closePath(); c.fill(); c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, 8, Math.PI / 2, Math.PI); c.closePath(); c.fill(); c.restore();
      c.strokeStyle = OUT; c.lineWidth = LW; c.beginPath(); c.arc(0, 0, 7, 0, TAU); c.stroke(); c.strokeStyle = '#8a6a45'; c.lineWidth = 1; c.beginPath(); c.arc(0, 0, 6.2, 0, TAU); c.stroke(); ell(c, 0, 0, 2, 2, '#c9ced6'); break; }
    case 'pavise': c.beginPath(); c.moveTo(-5, 9); c.lineTo(-5, -7); c.quadraticCurveTo(0, -11, 5, -7); c.lineTo(5, 9); c.closePath(); solid(c, '#f3ead8');
      c.save(); c.clip(); c.fillStyle = face; c.fillRect(-6, -12, 6, 22); c.restore(); c.strokeStyle = OUT; c.lineWidth = LW; c.stroke(); ell(c, 0, -1, 2, 2, '#e6c25a'); break;
    case 'trashlid': c.beginPath(); c.arc(0, 0, 6.8, 0, TAU); solid(c, '#a9b1bc'); c.strokeStyle = '#7d8590'; c.lineWidth = 0.8; for (const r of [2.6, 4.8]) { c.beginPath(); c.arc(0, 0, r, 0, TAU); c.stroke(); } ell(c, 0, 0, 1.4, 1.4, '#59606a'); break;
    case 'buckler': c.beginPath(); c.arc(0, 0, 5, 0, TAU); solid(c, '#9aa1ab'); ell(c, 0, 0, 2, 2, '#d9dde2'); break;
    case 'plate': c.beginPath(); c.roundRect(-5.4, -7.6, 10.8, 15.2, 1.6); solid(c, '#7d6a52'); c.fillStyle = '#d9b25a'; for (const [px, py] of [[-3.6, -5.8], [3.6, -5.8], [-3.6, 5.8], [3.6, 5.8]]) { c.beginPath(); c.arc(px, py, 0.8, 0, TAU); c.fill(); } c.fillStyle = OUT; c.fillRect(-3, -2, 6, 1.1); break;
    case 'riot': c.beginPath(); c.roundRect(-4.4, -10.5, 8.8, 19, 2); c.fillStyle = 'rgba(180,215,230,0.55)'; c.fill(); c.strokeStyle = OUT; c.lineWidth = LW; c.stroke(); c.fillStyle = 'rgba(255,255,255,0.6)'; c.fillRect(-3, -9, 1.4, 12); c.fillStyle = '#2b2f36'; c.fillRect(-4.4, -2, 8.8, 1.8); break;
    case 'hex': c.beginPath(); for (let i = 0; i < 6; i++) { const aa = i * Math.PI / 3 + Math.PI / 6; c.lineTo(Math.cos(aa) * 7.5, Math.sin(aa) * 8.5); } c.closePath();
      c.fillStyle = 'rgba(255,140,80,0.32)'; c.fill(); c.strokeStyle = glow || '#ff7a3a'; c.lineWidth = 1.6; c.stroke(); c.strokeStyle = 'rgba(255,240,220,0.8)'; c.lineWidth = 0.6; c.stroke(); break;
    case 'crew': c.beginPath(); c.moveTo(-5.4, -7.2); c.lineTo(5.4, -7.2); c.lineTo(5.4, -1); c.quadraticCurveTo(4.8, 5.4, 0, 8.4); c.quadraticCurveTo(-4.8, 5.4, -5.4, -1); c.closePath(); solid(c, '#f3ead8'); ell(c, 0, -0.5, 2.6, 2.6, face); break;
  }
  c.restore();
}

function frontGear(c: Ctx, o: PaintOpts, S: EraStyle, P: Props, shX: number, shY: number, hipY: number, topY: number, swing: number, body: string, trim: string, skin: string, ei: number, friendly: boolean, a: number) {
  const puff = o.era === 'renaissance' && !friendly;
  const arm = (hx: number, hy: number) => {
    limb(c, [shX + 1, shY, (shX + hx) / 2 + 0.6, (shY + hy) / 2 + 1.6, hx, hy], P.aw, body); ell(c, hx, hy, P.aw * 0.58, P.aw * 0.58, skin);
    if (puff) { // a puffed, slashed sleeve at the shoulder
      c.beginPath(); c.ellipse(shX + 1.4, shY + 1.6, P.aw * 1.1, P.aw * 1.3, 0.3, 0, TAU); c.fillStyle = trim; c.fill();
      c.save(); c.clip(); c.fillStyle = '#f3d27a'; for (let k = -4; k <= 4; k += 2.4) c.fillRect(shX + 1 + k, shY - 3, 1, 9); c.restore();
      c.strokeStyle = OUT; c.lineWidth = LW; c.stroke();
    }
  };
  const mid = (hipY + topY) / 2;
  switch (o.role) {
    case 'runner': {
      const hx = shX + 3.6 - swing * 1.5, hy = shY + 6.5;
      weapon(c, S.weapon, hx, hy, -1.05 - swing * 0.12, S.weapon === 'spear' ? 16 : 11, S.glow);
      arm(hx, hy);
      break;
    }
    case 'scout': {
      const hx = shX + 4.8, hy = shY + 4.8;
      weapon(c, S.item, hx, hy, S.item === 'lamp' || S.item === 'camera' ? 0 : S.item === 'spyglass' || S.item === 'warhorn' ? -0.25 : S.item === 'lantern' ? -0.7 : -0.9, 9, S.glow);
      arm(hx, hy);
      break;
    }
    case 'guard': case 'crew': {
      const hx = shX + 4.2, hy = shY + 6;
      if (!friendly) weapon(c, S.weapon === 'spear' ? 'spear' : S.weapon, hx - 1, hy - 1, -1.35, S.weapon === 'spear' ? 18 : 11, S.glow);
      arm(hx, hy);
      if (friendly) shieldShape(c, 'crew', P.tw + 1.6, mid - 0.5, 1, trim === '#f3ead8' ? body : trim, '#f3ead8');
      else shieldShape(c, S.shield, P.tw + 1.4, mid - 0.5, 1.02, body, trim, S.glow);
      break;
    }
    case 'heavy': {
      const hx = shX + 5.2, hy = shY + 6.5;
      heavyWeapon(c, S.heavyW, hx, hy, ei, S.glow);
      arm(hx, hy);
      break;
    }
    case 'courier': {
      const hx = shX + 3.8 - swing * 2, hy = shY + 7.5;
      arm(hx, hy);
      break;
    }
    case 'flag': {
      const hx = shX + 4, hy = shY + 5;
      const wv = Math.sin(a * 2) * 1.3;
      limb(c, [hx, hy + 6, hx + 0.6, topY - 22], 1.5, '#6b4a2c');
      c.beginPath(); c.moveTo(hx + 0.6, topY - 22); c.quadraticCurveTo(hx + 6, topY - 21 + wv, hx + 12, topY - 22 - wv); c.lineTo(hx + 12, topY - 14 - wv); c.quadraticCurveTo(hx + 6, topY - 13 + wv, hx + 0.6, topY - 14); c.closePath();
      c.fillStyle = o.col2 || '#f3ead8'; c.fill(); c.strokeStyle = OUT; c.lineWidth = LW; c.stroke();
      arm(hx, hy);
      break;
    }
    case 'villager': {
      arm(shX + 1 - swing * 4, shY + 8.5);
      break;
    }
  }
}

function heavyWeapon(c: Ctx, kind: string, hx: number, hy: number, ei: number, glow?: string) {
  // held across the body, resting on the shoulder, head up and back
  c.save(); c.translate(hx, hy); c.rotate(-0.82);
  const L = 18.5;
  const wood = ei >= 5 ? '#4a4440' : '#7a5230';
  switch (kind) {
    case 'log': limb(c, [-4, 0, L, 0], 5.4, '#8f6a3e'); c.strokeStyle = shade('#8f6a3e', -0.3); c.lineWidth = 0.8; c.beginPath(); c.moveTo(4, -1.2); c.lineTo(14, -1.4); c.moveTo(8, 1.2); c.lineTo(18, 1); c.stroke(); ell(c, L, 0, 1.6, 2.7, '#c9a06a'); break;
    case 'axe': limb(c, [-4, 0, L, 0], 1.8, wood); c.beginPath(); c.moveTo(L - 6, -1); c.quadraticCurveTo(L - 3, -9, L + 1, -8); c.lineTo(L, 1); c.closePath(); solid(c, '#c8913a', 0, false); break;
    case 'hammer': limb(c, [-4, 0, L, 0], 1.9, wood); c.beginPath(); c.roundRect(L - 3, -5.5, 6.5, 11, 1.4); solid(c, '#a9b1bc'); break;
    case 'mace': limb(c, [-4, 0, L - 2, 0], 1.9, wood); ell(c, L, 0, 4.4, 4.4, '#8d95a1'); c.fillStyle = OUT; for (let i = 0; i < 6; i++) { const aa = i * 1.05; c.beginPath(); c.arc(L + Math.cos(aa) * 4.8, Math.sin(aa) * 4.8, 1, 0, TAU); c.fill(); } break;
    case 'anchor': limb(c, [-2, 0, L, 0], 2, '#59606a'); c.beginPath(); c.arc(L - 3, 0, 6, -1.3, 1.3); c.strokeStyle = OUT; c.lineWidth = 4; c.stroke(); c.strokeStyle = '#7d8590'; c.lineWidth = 2; c.stroke(); limb(c, [L - 1, -4.5, L - 1, 4.5], 1.6, '#7d8590'); ell(c, -3, 0, 2, 2, '#7d8590'); break;
    case 'beardaxe': limb(c, [-4, 0, L + 1, 0], 2, wood); c.beginPath(); c.moveTo(L - 7, -1); c.quadraticCurveTo(L - 4, -6, L - 6, -11); c.quadraticCurveTo(L + 2, -10, L + 1.5, 1); c.closePath(); solid(c, '#c9ced6', 0, false); break;
    case 'halberd': limb(c, [-6, 0, L + 6, 0], 1.6, wood); c.beginPath(); c.moveTo(L - 2, -0.8); c.quadraticCurveTo(L, -7, L + 3.5, -7.4); c.lineTo(L + 3, 0.8); c.closePath(); solid(c, '#d9dde2', 0, false); poly(c, [L + 5, -1.4, L + 11, 0, L + 5, 1.4]); solid(c, '#d9dde2', 0, false); poly(c, [L - 2, 0.8, L - 4.5, 4.5, L, 1]); solid(c, '#b7bfca', 0, false); break;
    case 'drum': c.beginPath(); c.roundRect(L - 13, -6.5, 14, 13, 2.4); solid(c, '#c2372f'); c.fillStyle = '#8a2a24'; c.fillRect(L - 9.5, -6.5, 1.4, 13); c.fillRect(L - 4.5, -6.5, 1.4, 13); c.fillStyle = '#f3ead8'; c.fillRect(L - 12, -1, 3, 2); break;
    case 'bigwrench': limb(c, [-4, 0, L - 2, 0], 3, '#7d8590'); c.beginPath(); c.arc(L, 0, 4.6, 0.8, TAU - 0.8); c.strokeStyle = OUT; c.lineWidth = 4.4; c.stroke(); c.strokeStyle = '#9aa1ab'; c.lineWidth = 2.6; c.stroke(); break;
    case 'ram': c.beginPath(); c.roundRect(-4, -3.4, L + 4, 6.8, 2.4); solid(c, '#2b2f36'); limb(c, [4, -3.4, 4, -6], 1.2, '#59606a'); limb(c, [12, -3.4, 12, -6], 1.2, '#59606a'); c.fillStyle = '#f0c23a'; c.fillRect(L - 3, -3.4, 2, 6.8); break;
    case 'cannon': c.beginPath(); c.roundRect(-4, -4, L, 8, 3); solid(c, '#59606a'); c.fillStyle = glow || '#ff7a3a'; c.beginPath(); c.arc(L - 4, 0, 2.4, 0, TAU); c.fill(); c.fillStyle = '#fff1d8'; c.beginPath(); c.arc(L - 4, 0, 1, 0, TAU); c.fill(); break;
  }
  c.restore();
}

// ── boats ────────────────────────────────────────────────────────────────────
function hull(c: Ctx, kind: string, front: boolean, ph: number) {
  const a = ph * TAU;
  const wood = '#8a5a34', dark = '#5d3b22';
  if (!front) { // inside of the hull, mast, funnel: behind the rider
    if (kind === 'cog' || kind === 'sloop' || kind === 'galley') {
      limb(c, [-4, -4, -4, -46], 1.8, '#6b4a2c');
      const bil = Math.sin(a) * 1.2;
      c.beginPath(); c.moveTo(-5, -44); c.quadraticCurveTo(-26 - bil, -31, -5, -15); c.closePath(); solid(c, kind === 'sloop' ? '#f3ead8' : kind === 'galley' ? '#e9c9a0' : '#efe2c4', 0, false);
      if (kind === 'galley') { c.fillStyle = '#c2372f'; c.fillRect(-2, -38, 4, 16); }
      c.fillStyle = '#2b2328'; c.beginPath(); c.moveTo(-4, -46); c.lineTo(-12, -44); c.lineTo(-4, -42); c.fill();
    }
    if (kind === 'longship') { // mast with a striped square sail
      limb(c, [-2, -4, -2, -46], 1.8, '#6b4a2c');
      const bil = Math.sin(a) * 1.4;
      c.beginPath(); c.moveTo(-14, -42); c.lineTo(10, -42); c.quadraticCurveTo(12 + bil, -28, 9, -16); c.lineTo(-13, -16); c.quadraticCurveTo(-10 + bil, -28, -14, -42); c.closePath();
      c.fillStyle = '#f3ead8'; c.fill(); c.save(); c.clip(); c.fillStyle = '#c2372f'; for (let x = -14; x < 12; x += 8) c.fillRect(x, -44, 4, 30); c.restore(); c.strokeStyle = OUT; c.lineWidth = LW; c.stroke();
      limb(c, [-16, -42, 12, -42], 1.4, '#6b4a2c');
    }
    if (kind === 'gondola') { c.beginPath(); c.roundRect(-16, -15, 11, 10, 3); solid(c, '#8a2a33'); c.fillStyle = '#e6c25a'; c.fillRect(-16, -15, 11, 1.6); }
    if (kind === 'motor') { c.fillStyle = 'rgba(190,225,240,0.75)'; poly(c, [5, -13, 9, -6, 2, -6]); c.fill(); c.strokeStyle = OUT; c.lineWidth = LW; c.stroke(); limb(c, [-19, -6, -19, -16], 0.9, '#3a2a22'); c.fillStyle = '#2a9d8f'; poly(c, [-19, -16, -12, -14, -19, -12]); c.fill(); }
    if (kind === 'launch') { c.beginPath(); c.roundRect(-14, -18, 6, 14, 1.2); solid(c, '#3b3532'); c.fillStyle = '#c2372f'; c.fillRect(-14, -18, 6, 2.4); }
    if (kind === 'speed') { c.fillStyle = 'rgba(170,220,240,0.7)'; poly(c, [6, -12, 12, -4, 4, -4]); c.fill(); c.strokeStyle = OUT; c.lineWidth = LW; c.stroke(); }
    c.fillStyle = dark; c.beginPath(); c.ellipse(0, -3, 16, 3, 0, 0, TAU); c.fill();
    return;
  }
  switch (kind) {
    case 'raft':
      for (let i = 0; i < 4; i++) { c.beginPath(); c.roundRect(-17 + i * 0.5, -5.2 + i * 2.2, 34, 2.8, 1.4); solid(c, i % 2 ? '#9b6d3f' : '#8a5f36', 0, false); }
      limb(c, [-10, -6, -10, 3], 1, '#5d4630', false); limb(c, [10, -6, 10, 3], 1, '#5d4630', false);
      break;
    case 'reed':
      c.beginPath(); c.moveTo(-22, -10); c.quadraticCurveTo(-14, 5, 0, 5); c.quadraticCurveTo(14, 5, 22, -10); c.quadraticCurveTo(14, -1, 0, -1); c.quadraticCurveTo(-14, -1, -22, -10); solid(c, '#c9a456');
      c.strokeStyle = shade('#c9a456', -0.35); c.lineWidth = 0.8; for (let x = -12; x <= 12; x += 6) { c.beginPath(); c.moveTo(x, -1); c.lineTo(x * 1.05, 4.5); c.stroke(); }
      break;
    case 'galley': case 'cog': case 'sloop': {
      const col = kind === 'galley' ? '#7a4a2a' : kind === 'cog' ? '#8a5a34' : '#6b4026';
      c.beginPath(); c.moveTo(-20, -6); c.lineTo(20, -7); c.quadraticCurveTo(18, 4, 8, 5); c.lineTo(-12, 5); c.quadraticCurveTo(-19, 3, -20, -6); c.closePath(); solid(c, col);
      c.fillStyle = kind === 'sloop' ? '#2b2328' : '#c2372f'; c.fillRect(-19, -5.4, 38.5, 1.8);
      if (kind === 'galley') { for (let i = 0; i < 3; i++) { const ox = -10 + i * 9, sw = Math.sin(a + i * 0.6) * 3; limb(c, [ox, -2, ox - 4 - sw, 7], 1.1, '#c9a56b'); } }
      else { c.fillStyle = OUT; for (let x = -12; x <= 12; x += 8) { c.beginPath(); c.arc(x, -1, 1.1, 0, TAU); c.fill(); } }
      break;
    }
    case 'longship': { // dragon prow, curled stern and a row of round shields
      const col = '#7a4a2a';
      c.beginPath(); c.moveTo(-24, -12); c.quadraticCurveTo(-20, 4, -6, 5); c.lineTo(10, 5); c.quadraticCurveTo(22, 4, 24, -10); c.lineTo(20, -7); c.lineTo(-20, -7); c.closePath(); solid(c, col);
      // prow: a friendly dragon head on a curved neck
      limb(c, [22, -8, 26, -16, 25, -22], 3, col); ell(c, 27, -23, 3.8, 2.6, '#c8913a'); c.fillStyle = OUT; c.beginPath(); c.arc(28, -24, 0.7, 0, TAU); c.fill(); c.fillStyle = '#c2372f'; poly(c, [30, -22, 33, -21, 30, -21.2]); c.fill();
      limb(c, [-22, -8, -26, -15, -23, -18], 2.6, col); // stern curl
      for (let i = 0; i < 4; i++) { const sx = -13 + i * 8; ell(c, sx, -5, 3.2, 3.2, i % 2 ? '#f3ead8' : '#c2372f'); ell(c, sx, -5, 0.9, 0.9, '#c9ced6', false); }
      for (let i = 0; i < 3; i++) { const ox = -9 + i * 9, sw = Math.sin(a + i * 0.6) * 3; limb(c, [ox, -1, ox - 7 - sw, 5], 1.1, '#c9a56b'); }
      break;
    }
    case 'gondola':
      c.beginPath(); c.moveTo(-26, -13); c.quadraticCurveTo(-20, 3, -4, 4); c.lineTo(8, 4); c.quadraticCurveTo(22, 3, 26, -14); c.quadraticCurveTo(18, -4, 8, -4); c.lineTo(-6, -4); c.quadraticCurveTo(-18, -4, -26, -13); c.closePath(); solid(c, '#2b2328');
      c.fillStyle = '#e6c25a'; c.fillRect(-14, -3.4, 26, 1.4);
      c.beginPath(); c.moveTo(24, -13); c.lineTo(29, -17); c.lineTo(28, -12); c.lineTo(30, -10); c.lineTo(25, -10); c.closePath(); solid(c, '#d9dde2', 0, false); // the silver prow comb
      break;
    case 'motor':
      c.beginPath(); c.moveTo(-19, -7); c.lineTo(15, -7); c.quadraticCurveTo(24, -6, 21, -1); c.quadraticCurveTo(13, 5, -13, 5); c.quadraticCurveTo(-19, 3, -19, -7); c.closePath(); solid(c, '#9a5a32');
      c.fillStyle = '#f3ead8'; c.fillRect(-19, -2.6, 38, 1.6); c.strokeStyle = shade('#9a5a32', -0.3); c.lineWidth = 0.7; for (let x = -14; x <= 12; x += 6.5) { c.beginPath(); c.moveTo(x, -6.6); c.lineTo(x, -3); c.stroke(); }
      c.fillStyle = '#d9b25a'; c.fillRect(-19, -7.6, 36, 1.4);
      break;
    case 'launch':
      c.beginPath(); c.moveTo(-18, -7); c.lineTo(17, -7); c.quadraticCurveTo(22, -6, 19, 0); c.quadraticCurveTo(12, 5, -12, 5); c.quadraticCurveTo(-18, 3, -18, -7); c.closePath(); solid(c, '#3b3532');
      c.fillStyle = '#c9a56b'; c.fillRect(-18, -7, 36, 2); c.fillStyle = '#d9b25a'; for (let x = -12; x <= 12; x += 6) { c.beginPath(); c.arc(x, -1.6, 0.9, 0, TAU); c.fill(); }
      break;
    case 'speed':
      c.beginPath(); c.moveTo(-17, -7); c.lineTo(14, -7); c.quadraticCurveTo(24, -6, 22, -3); c.quadraticCurveTo(14, 5, -12, 4); c.lineTo(-17, 2); c.closePath(); solid(c, '#e9ecef');
      c.fillStyle = '#c2372f'; poly(c, [-17, -2.4, 18, -2.4, 14, 0.4, -17, 0.4]); c.fill();
      c.beginPath(); c.roundRect(-21, -9, 5, 12, 1.2); solid(c, '#2b2f36', 0, false);
      break;
    case 'hover':
      c.beginPath(); c.moveTo(-18, -7); c.lineTo(15, -7); c.quadraticCurveTo(22, -5, 18, 0); c.lineTo(-16, 0); c.quadraticCurveTo(-20, -2, -18, -7); c.closePath(); solid(c, '#d9dde2');
      c.fillStyle = '#ff7a3a'; c.fillRect(-16, -3.4, 32, 1.4);
      c.fillStyle = 'rgba(255,150,90,0.55)'; c.beginPath(); c.ellipse(-8, 2.6, 5, 1.8, 0, 0, TAU); c.ellipse(9, 2.6, 5, 1.8, 0, 0, TAU); c.fill();
      break;
  }
  void wood;
}

/** Paint one figure (enemy, crew, villager, boat or boss) at the origin facing right, unscaled. */
export function paintFigure(c: Ctx, o: PaintOpts) {
  const k = ROLE_SCALE[o.role] || 1;
  c.save();
  c.scale(k, k);
  if (o.role === 'boss') { paintBoss(c, o); c.restore(); return; }
  if (o.boat) {
    const S = STYLE[o.era];
    hull(c, S.hull, false, o.ph);
    c.save(); c.translate(0, -5); paintHuman(c, { ...o, moving: false }); c.restore();
    if (S.hull === 'gondola') { // standing oarsman's long pole
      const sw = Math.sin(o.ph * TAU);
      limb(c, [6 + sw * 2, -30, -6 - sw * 6, 8], 1.2, '#7a5230');
    }
    if (PADDLE.has(S.hull)) { // paddle stroke
      const a = o.ph * TAU, sw = Math.sin(a);
      limb(c, [4 + sw * 2, -22, -2 - sw * 7, 6], 1.3, '#7a5230');
      c.beginPath(); c.ellipse(-2 - sw * 7, 6, 1.6, 3.4, 0.3, 0, TAU); solid(c, '#8f6a3e', 0, false);
    }
    hull(c, S.hull, true, o.ph);
  } else paintHuman(c, o);
  c.restore();
}

// ── bosses ───────────────────────────────────────────────────────────────────
function wheel(c: Ctx, x: number, y: number, r: number, roll: number, rim: string, hub: string, spokes = 4) {
  ell(c, x, y, r, r, rim);
  c.strokeStyle = shade(rim, 0.35); c.lineWidth = 1.2;
  c.beginPath(); for (let i = 0; i < spokes; i++) { const aa = roll + (i * Math.PI) / spokes; c.moveTo(x + Math.cos(aa) * (r - 1.5), y + Math.sin(aa) * (r - 1.5)); c.lineTo(x - Math.cos(aa) * (r - 1.5), y - Math.sin(aa) * (r - 1.5)); } c.stroke();
  ell(c, x, y, r * 0.3, r * 0.3, hub);
}
// The inserted eras' finale vehicles: drawn facing right, wheels / keel at y = 0, inside figureBox('boss').
function bossLongship(c: Ctx, o: PaintOpts, a: number) {
  const bob = o.moving ? Math.sin(a * 2) * 1.2 : 0;
  if (!o.boat) { // hauled over the land on log rollers
    for (const rx of [-30, -6, 18, 40]) { ell(c, rx, -5, 5, 5, '#8f6a3e'); c.strokeStyle = shade('#8f6a3e', -0.35); c.lineWidth = 1; c.beginPath(); c.arc(rx, -5, 2.6, a * 2, a * 2 + 2); c.stroke(); }
    c.translate(0, -9 - Math.abs(bob));
  } else c.translate(0, bob);
  // mast and the big striped sail
  limb(c, [2, -14, 2, -86], 2.6, '#6b4a2c');
  const bil = o.moving ? Math.sin(a) * 2 : 0;
  c.beginPath(); c.moveTo(-26, -82); c.lineTo(28, -82); c.quadraticCurveTo(32 + bil, -58, 27, -36); c.lineTo(-23, -36); c.quadraticCurveTo(-19 + bil, -58, -26, -84); c.closePath();
  c.fillStyle = '#f3ead8'; c.fill(); c.save(); c.clip(); c.fillStyle = '#c2372f'; for (let x = -26; x < 32; x += 12) c.fillRect(x, -86, 6, 52); c.restore(); c.strokeStyle = OUT; c.lineWidth = LW; c.stroke();
  limb(c, [-30, -82, 32, -82], 2, '#6b4a2c');
  c.fillStyle = '#e6c25a'; c.beginPath(); c.arc(2, -60, 5, 0, TAU); c.fill(); c.strokeStyle = OUT; c.lineWidth = 1; c.stroke();
  // hull
  const col = '#7a4a2a';
  c.beginPath(); c.moveTo(-50, -30); c.quadraticCurveTo(-44, 0, -16, 0); c.lineTo(26, 0); c.quadraticCurveTo(50, -2, 54, -26); c.lineTo(46, -20); c.lineTo(-42, -20); c.closePath(); solid(c, col);
  c.strokeStyle = shade(col, -0.35); c.lineWidth = 1; for (const y of [-14, -8]) { c.beginPath(); c.moveTo(-40, y); c.quadraticCurveTo(0, y + 3, 44, y); c.stroke(); }
  // a grinning dragon head and a curled tail
  limb(c, [50, -22, 58, -38, 56, -52], 6, col);
  c.beginPath(); c.ellipse(60, -54, 8, 5.4, -0.2, 0, TAU); solid(c, '#c8913a');
  c.fillStyle = '#f3ead8'; c.beginPath(); c.arc(60, -56.5, 2.2, 0, TAU); c.fill(); c.fillStyle = OUT; c.beginPath(); c.arc(60.8, -56.5, 1, 0, TAU); c.fill();
  poly(c, [55, -59, 52, -66, 58, -60]); solid(c, '#c2372f', 0, false);
  limb(c, [-46, -24, -56, -38, -48, -46, -44, -40], 4.6, col);
  // shields along the side, crew peeking over
  for (let i = 0; i < 6; i++) { const sx = -34 + i * 13; c.fillStyle = SKIN[(o.variant + i) % 4]; c.beginPath(); c.arc(sx, -22, 3, Math.PI, 0); c.fill(); c.strokeStyle = OUT; c.lineWidth = 1; c.stroke(); }
  for (let i = 0; i < 6; i++) { const sx = -34 + i * 13; c.beginPath(); c.arc(sx, -16, 5.4, 0, TAU); c.fillStyle = i % 2 ? '#f3ead8' : '#2f6fa8'; c.fill(); c.strokeStyle = OUT; c.lineWidth = LW; c.stroke(); ell(c, sx, -16, 1.6, 1.6, '#c9ced6', false); }
  if (o.boat) for (let i = 0; i < 4; i++) { const ox = -24 + i * 16, sw = o.moving ? Math.sin(a + i * 0.7) * 4 : 0; limb(c, [ox, -8, ox - 6 - sw, 10], 1.6, '#c9a56b'); }
}
function bossWarWagon(c: Ctx, o: PaintOpts, a: number) {
  // a round wooden war wagon: a planked cone on four wheels, little cannons peeking out, a banner on top
  const bump = o.moving ? Math.abs(Math.sin(a * 2)) * 1.2 : 0;
  c.save(); c.translate(0, -bump);
  c.beginPath(); c.moveTo(-50, -16); c.quadraticCurveTo(-46, -54, 2, -62); c.quadraticCurveTo(50, -54, 54, -16); c.quadraticCurveTo(2, -10, -50, -16); c.closePath(); solid(c, '#a0703f');
  c.save(); c.clip(); c.strokeStyle = 'rgba(70,40,20,0.45)'; c.lineWidth = 1.2; c.beginPath(); for (let i = -5; i <= 5; i++) { c.moveTo(2, -62); c.lineTo(2 + i * 11, -10); } c.stroke();
  c.fillStyle = '#d9b25a'; c.fillRect(-60, -30, 120, 3); c.restore();
  for (const [x, y] of [[-34, -24], [-8, -21], [18, -21], [42, -24]] as [number, number][]) { c.beginPath(); c.roundRect(x - 3, y - 3, 7, 6, 1.5); solid(c, '#2b2b30', 0, false); }
  c.beginPath(); c.roundRect(-8, -74, 20, 14, 4); solid(c, '#7a4a2a'); c.fillStyle = '#e6c25a'; c.fillRect(-8, -74, 20, 2.4);
  const fw = o.moving ? Math.sin(a * 2) * 2 : 0;
  limb(c, [2, -74, 2, -96], 1.6, '#3a2a1c');
  c.beginPath(); c.moveTo(2, -96); c.quadraticCurveTo(12, -94 + fw, 22, -95 - fw); c.lineTo(20, -86 - fw); c.quadraticCurveTo(12, -85 + fw, 2, -86); c.closePath(); c.fillStyle = '#2f5fd0'; c.fill(); c.strokeStyle = OUT; c.lineWidth = LW; c.stroke();
  c.fillStyle = '#e6c25a'; c.beginPath(); c.arc(12, -90.5, 2, 0, TAU); c.fill();
  c.fillStyle = SKIN[o.variant % 4]; c.beginPath(); c.arc(2, -74, 3.6, Math.PI, 0); c.fill(); c.strokeStyle = OUT; c.lineWidth = LW; c.stroke();
  c.restore();
  for (const wx of [-34, -10, 16, 40]) wheel(c, wx, -8, 8, a, '#4a3222', '#c9a56b', 4);
}
function bossFloat(c: Ctx, o: PaintOpts, a: number) {
  // a carnival float: a festooned cart carrying a giant smiling sun mask, ribbons and flowers
  const bump = o.moving ? Math.abs(Math.sin(a * 2)) * 1.4 : 0;
  c.save(); c.translate(0, -bump);
  c.beginPath(); c.roundRect(-50, -24, 102, 16, 3); solid(c, '#2f5fd0');
  c.fillStyle = '#e6c25a'; for (let x = -46; x < 50; x += 10) { c.beginPath(); c.arc(x, -8, 4, 0, Math.PI); c.fill(); }
  for (let i = 0; i < 9; i++) { c.fillStyle = ['#e8463a', '#f6c12e', '#f4f1ea', '#d98a7a'][i % 4]; c.beginPath(); c.arc(-44 + i * 11, -25, 3, 0, TAU); c.fill(); }
  const sway = o.moving ? Math.sin(a) * 0.06 : 0;
  c.save(); c.translate(2, -28); c.rotate(sway);
  c.fillStyle = '#f6c12e'; c.beginPath(); for (let i = 0; i < 16; i++) { const q = (i / 16) * TAU, r = i % 2 ? 26 : 36; c.lineTo(Math.cos(q) * r, -38 + Math.sin(q) * r); } c.closePath(); c.fill(); c.strokeStyle = OUT; c.lineWidth = LW; c.stroke();
  ell(c, 0, -38, 22, 22, '#ffd36a');
  c.fillStyle = OUT; c.beginPath(); c.ellipse(-8, -42, 2.2, 3, 0, 0, TAU); c.ellipse(8, -42, 2.2, 3, 0, 0, TAU); c.fill();
  c.strokeStyle = OUT; c.lineWidth = 2; c.beginPath(); c.arc(0, -36, 10, 0.3, Math.PI - 0.3); c.stroke();
  c.fillStyle = 'rgba(232,90,90,0.45)'; c.beginPath(); c.arc(-13, -33, 3.4, 0, TAU); c.arc(13, -33, 3.4, 0, TAU); c.fill();
  c.restore();
  for (const [x, col] of [[-40, '#e8463a'], [44, '#2a9d8f']] as [number, string][]) { limb(c, [x, -24, x, -64], 1.4, '#6b4a2c'); const wv = o.moving ? Math.sin(a * 2 + x) * 2 : 0; c.beginPath(); c.moveTo(x, -64); c.quadraticCurveTo(x + 6, -56 + wv, x + 3, -44); c.lineTo(x + 1, -44); c.quadraticCurveTo(x + 3, -56 - wv, x, -60); c.closePath(); c.fillStyle = col; c.fill(); }
  c.restore();
  for (const wx of [-34, 38]) wheel(c, wx, -7, 8, a, '#4a3222', '#e6c25a', 4);
}
function bossTruck(c: Ctx, o: PaintOpts, a: number) {
  // a 1920s armoured truck: rounded cab, long riveted box, white-wall spoked wheels
  const bump = o.moving ? Math.abs(Math.sin(a * 2)) * 1 : 0;
  c.save(); c.translate(0, -bump);
  const body = '#3f5a4a', dark = '#2c4034';
  c.beginPath(); c.moveTo(-52, -12); c.lineTo(-52, -54); c.quadraticCurveTo(-52, -58, -46, -58); c.lineTo(14, -58); c.quadraticCurveTo(18, -58, 18, -54); c.lineTo(18, -12); c.closePath(); solid(c, body);
  c.fillStyle = '#e6c25a'; c.fillRect(-50, -40, 66, 4); c.fillStyle = '#d9b25a'; for (let x = -46; x <= 12; x += 9) { c.beginPath(); c.arc(x, -52, 1, 0, TAU); c.arc(x, -17, 1, 0, TAU); c.fill(); }
  c.fillStyle = dark; c.beginPath(); c.roundRect(-40, -34, 10, 6, 1.5); c.roundRect(-14, -34, 10, 6, 1.5); c.fill();
  c.beginPath(); c.moveTo(18, -12); c.lineTo(18, -46); c.quadraticCurveTo(20, -50, 30, -50); c.lineTo(38, -50); c.quadraticCurveTo(44, -48, 46, -34); c.lineTo(58, -30); c.quadraticCurveTo(62, -28, 62, -20); c.lineTo(62, -12); c.closePath(); solid(c, body);
  c.fillStyle = 'rgba(170,215,230,0.85)'; c.beginPath(); c.roundRect(25, -46, 15, 10, 2); c.fill(); c.strokeStyle = OUT; c.lineWidth = 1; c.stroke();
  c.fillStyle = SKIN[o.variant % 4]; c.beginPath(); c.arc(33, -39, 3, Math.PI, 0); c.fill(); c.fillStyle = '#2f2b30'; c.fillRect(29.5, -43.5, 7, 2);
  c.fillStyle = '#9aa1ab'; c.beginPath(); c.roundRect(58, -28, 5, 14, 1.5); c.fill(); c.strokeStyle = OUT; c.stroke();
  ell(c, 54, -32, 3.4, 3.4, '#ffe08a');
  c.fillStyle = dark; c.beginPath(); c.ellipse(-30, -10, 16, 6, 0, Math.PI, 0); c.ellipse(40, -10, 16, 6, 0, Math.PI, 0); c.fill();
  c.fillStyle = '#c9ced6'; c.fillRect(-52, -13, 116, 2.4);
  c.restore();
  for (const wx of [-30, 40]) { wheel(c, wx, -8, 9, a, '#22252a', '#c9ced6', 6); c.strokeStyle = '#f4f1ea'; c.lineWidth = 1.6; c.beginPath(); c.arc(wx, -8, 6.2, 0, TAU); c.stroke(); }
}
function bossAirship(c: Ctx, o: PaintOpts, a: number) {
  // a silver airship cruising above the road, a gondola underneath with a propeller
  const bob = o.moving ? Math.sin(a) * 2 : 0;
  c.translate(0, bob);
  limb(c, [-30, -40, -24, -30], 1, '#59606a'); limb(c, [20, -40, 14, -30], 1, '#59606a');
  c.beginPath(); c.roundRect(-30, -32, 46, 12, 4); solid(c, '#3f5a4a'); c.fillStyle = 'rgba(255,224,130,0.9)'; for (let x = -24; x < 12; x += 8) c.fillRect(x, -29, 4.4, 4);
  c.fillStyle = SKIN[o.variant % 4]; c.beginPath(); c.arc(-14, -32, 3, Math.PI, 0); c.fill(); c.strokeStyle = OUT; c.lineWidth = 1; c.stroke();
  c.beginPath(); c.moveTo(-60, -60); c.quadraticCurveTo(-60, -94, 0, -94); c.quadraticCurveTo(66, -94, 68, -64); c.quadraticCurveTo(66, -38, 0, -38); c.quadraticCurveTo(-60, -38, -60, -60); c.closePath(); solid(c, '#d9dde2');
  c.save(); c.clip(); c.strokeStyle = 'rgba(90,100,115,0.35)'; c.lineWidth = 1; for (let x = -40; x <= 50; x += 15) { c.beginPath(); c.moveTo(x, -96); c.quadraticCurveTo(x + 4, -66, x, -36); c.stroke(); } c.fillStyle = '#c2372f'; c.fillRect(-62, -68, 132, 5); c.restore();
  for (const dy of [-1, 1]) { c.beginPath(); c.moveTo(-50, -66 + dy * 6); c.lineTo(-62, -66 + dy * 20); c.lineTo(-56, -66 + dy * 4); c.closePath(); solid(c, '#c2372f', 0, false); }
  const sp = o.moving ? Math.abs(Math.sin(a * 6)) : 0.6;
  c.fillStyle = 'rgba(220,230,236,0.8)'; c.beginPath(); c.ellipse(-34, -26, 1.4, 7 * sp + 1, 0, 0, TAU); c.fill();
}
function paintBoss(c: Ctx, o: PaintOpts) {
  const a0 = o.ph * TAU;
  if (o.era === 'norse') { bossLongship(c, o, a0); return; }
  if (o.era === 'renaissance') { if (o.alt) bossFloat(c, o, a0); else bossWarWagon(c, o, a0); return; }
  if (o.era === 'jazz') { if (o.alt) bossAirship(c, o, a0); else bossTruck(c, o, a0); return; }
  const ei = LOOK[o.era];
  const pal = ERA_COLOR[o.era];
  const a = o.ph * TAU;
  const roll = a; // wheels turn once per cycle
  const bump = o.moving ? Math.abs(Math.sin(a * 2)) * 1.2 : 0;
  if (ei >= 7) { // walking crawler
    for (let i = 0; i < 3; i++) { const lx = -22 + i * 22, k = o.moving ? Math.sin(a + i * 2.1) : 0; limb(c, [lx, -24, lx - 8 + k * 6, -14 - Math.max(0, k) * 5, lx - 4 + k * 8, 0], 3.6, '#2d333b'); }
    c.translate(0, -bump);
    c.beginPath(); c.moveTo(-36, -24); c.quadraticCurveTo(-34, -52, 0, -54); c.quadraticCurveTo(34, -52, 38, -26); c.quadraticCurveTo(0, -16, -36, -24); c.closePath(); solid(c, '#5a6470');
    c.fillStyle = '#f08a24'; c.fillRect(-34, -32, 70, 3);
    c.beginPath(); c.roundRect(10, -48, 22, 11, 4); solid(c, '#2a2f38', 0, false);
    c.fillStyle = '#ff7a3a'; c.fillRect(13, -44.5, 16, 3.2); c.fillStyle = '#fff1d8'; c.fillRect(16, -43.8, 6, 1.6);
    limb(c, [-18, -52, -22, -64], 1.4, '#59606a'); ell(c, -22, -66, 2.6, 2.6, '#ff5a3a');
    for (let i = 0; i < 3; i++) { const lx = -14 + i * 22, k = o.moving ? Math.sin(a + i * 2.1 + Math.PI) : 0; limb(c, [lx, -22, lx + 6 + k * 6, -12 - Math.max(0, k) * 5, lx + 2 + k * 8, 1], 4, '#3d4450'); }
    return;
  }
  const metal = ei >= 5;
  const wood = metal ? '#5a5f68' : ei >= 2 ? '#7a4a2a' : '#8a5f36';
  const roof = ei >= 6 ? '#3e4638' : metal ? '#3c4047' : ei >= 2 ? '#a5402f' : '#b8925c';
  c.translate(0, -bump);
  // ram beam out front
  const thrust = o.moving ? Math.sin(a) * 2 : 0;
  limb(c, [8, -20, 46 + thrust, -20], 6, metal ? '#2d3036' : '#6b4a2c');
  if (ei <= 1) { c.beginPath(); c.ellipse(48 + thrust, -20, 5, 6, 0, 0, TAU); solid(c, '#8f8a84'); }
  else { poly(c, [44 + thrust, -27, 56 + thrust, -20, 44 + thrust, -13]); solid(c, ei >= 4 ? '#59606a' : '#b9bec6'); if (ei === 2 || ei === 3) { ell(c, 50 + thrust, -21.5, 1.4, 1.4, OUT, false); } }
  // body
  c.beginPath(); c.roundRect(-36, -30, 64, 22, 3); solid(c, wood);
  if (metal) { c.fillStyle = '#d9b25a'; for (let x = -32; x <= 24; x += 8) { c.beginPath(); c.arc(x, -26, 1, 0, TAU); c.arc(x, -12, 1, 0, TAU); c.fill(); } }
  else { c.strokeStyle = shade(wood, -0.35); c.lineWidth = 1; for (let x = -28; x <= 22; x += 10) { c.beginPath(); c.moveTo(x, -29); c.lineTo(x, -9); c.stroke(); } }
  // roof / cab
  if (ei === 5) { // steam tractor: boiler and stack
    c.beginPath(); c.roundRect(-30, -50, 34, 22, 9); solid(c, '#6b5a4e');
    c.beginPath(); c.roundRect(-24, -72, 9, 24, 2); solid(c, '#3b3532'); c.fillStyle = '#c2372f'; c.fillRect(-25, -72, 11, 3);
    c.beginPath(); c.roundRect(6, -48, 20, 20, 2); solid(c, '#3c4047'); c.fillStyle = '#ffd66a'; c.fillRect(10, -44, 12, 6);
  } else if (ei === 6) { // armoured truck
    c.beginPath(); c.roundRect(-34, -50, 40, 22, 3); solid(c, roof); c.beginPath(); c.roundRect(8, -46, 20, 18, 4); solid(c, shade(roof, 0.15));
    c.fillStyle = 'rgba(160,210,230,0.85)'; c.beginPath(); c.roundRect(14, -43, 11, 7, 1.5); c.fill();
    c.fillStyle = '#f0c23a'; for (let x = -32; x < 4; x += 8) poly(c, [x, -30, x + 4, -30, x + 8, -26, x + 4, -26]), c.fill();
  } else {
    c.beginPath(); c.moveTo(-40, -30); c.lineTo(-8, -58); c.lineTo(32, -30); c.closePath(); solid(c, roof);
    c.strokeStyle = shade(roof, -0.3); c.lineWidth = 1; c.beginPath(); for (let i = 1; i < 5; i++) { c.moveTo(-40 + i * 8, -30); c.lineTo(-8 + i * 2, -58 + i * 0.5); } c.stroke();
    if (ei <= 1) { c.fillStyle = '#efe6cf'; for (const bx of [-24, -8, 10]) { c.beginPath(); c.moveTo(bx, -36); c.quadraticCurveTo(bx + 3, -42, bx + 7, -40); c.quadraticCurveTo(bx + 3, -38, bx, -36); c.fill(); } }
  }
  // crew peeking
  c.fillStyle = SKIN[o.variant % 4]; c.beginPath(); c.arc(-14, -32, 3.4, Math.PI, 0); c.fill(); c.strokeStyle = OUT; c.lineWidth = LW; c.stroke();
  // banner
  const fw = o.moving ? Math.sin(a * 2) * 2 : 0;
  limb(c, [-30, -40, -30, -76], 1.6, '#3a2a1c');
  c.beginPath(); c.moveTo(-30, -76); c.quadraticCurveTo(-20, -74 + fw, -10, -75 - fw); c.lineTo(-12, -66 - fw); c.quadraticCurveTo(-20, -65 + fw, -30, -66); c.closePath();
  c.fillStyle = '#c2372f'; c.fill(); c.strokeStyle = OUT; c.lineWidth = LW; c.stroke();
  c.fillStyle = pal.enemy2; c.beginPath(); c.arc(-20, -70.5, 2, 0, TAU); c.fill();
  // wheels / rollers
  const rim = metal ? '#2d3036' : '#4a3222', hub = metal ? '#9aa1ab' : '#c9a56b';
  for (const wx of [-24, 16]) wheel(c, wx, -7, 8.5, roll, rim, hub, metal ? 3 : 4);
  if (ei === 6) wheel(c, -4, -7, 8.5, roll, rim, hub, 3);
}

// ── painted enemy sprites ────────────────────────────────────────────────────
// Enemies, boats and most bosses use the painted sheets (assets/enemies/<era>.webp, keys enemy_<era>_<role>,
// every sprite facing right). The renderer adds the motion (step bob, squash, rocking, hovering, rocking boats).
/** How a painted sprite moves: on foot, on wheels, gliding (skates, boards), hovering, hopping (a spring leg) or afloat. */
export type Motion = 'walk' | 'stomp' | 'ride' | 'glide' | 'hover' | 'hop' | 'boat';
export interface EnemyLook {
  key: string;
  /** world units per atlas pixel at figure scale 1 */ k: number;
  motion: Motion;
  /** world units travelled per motion cycle (two steps) at figure scale 1 */ stride: number;
  /** sprite size in world units at figure scale 1 */ w: number; h: number;
  /** hover height above the ground point, units at figure scale 1 */ lift: number;
}
/** Units per atlas pixel by role: people are at most 200 px tall in the atlas, bosses 300, boats 260. */
const LOOK_K: Record<string, number> = { runner: 0.2, courier: 0.2, scout: 0.18, guard: 0.215, heavy: 0.25, boss: 0.31 };
/** Boats keep a little of the role's size so a heavy boat still reads as bigger. */
const BOAT_K: Record<string, number> = { runner: 0.2, courier: 0.2, scout: 0.185, guard: 0.205, heavy: 0.225, boss: 0.31 };
const MOTION: Record<string, Motion> = {
  enemy_stone_boss: 'stomp', enemy_future_boss: 'stomp',
  enemy_bronze_boss: 'ride', enemy_ancient_boss: 'ride', enemy_norse_boss: 'ride', enemy_middle_boss: 'ride', enemy_renaissance_boss: 'ride',
  enemy_sail_boss: 'ride', enemy_steam_boss: 'ride', enemy_modern_boss: 'ride',
  enemy_steam_scout: 'ride', enemy_jazz_heavy: 'ride', enemy_modern_heavy: 'ride', enemy_modern_courier: 'ride',
  enemy_jazz_scout: 'glide', enemy_modern_scout: 'glide', enemy_future_scout: 'glide',
  enemy_future_courier: 'hover', enemy_jazz_boss: 'hover',
  enemy_future_runner2: 'hop',
};
const lookCache = new Map<string, EnemyLook | null>();
function spriteSize(key: string): { w: number; h: number } | null { const r = SPRITES[key]; return r ? { w: r.w, h: r.h } : null; }
/**
 * The painted look of an enemy, or null when it stays drawn in code (the Renaissance carnival float, or missing art).
 * Runners alternate between two sprites by unit id. The Jazz Age truck boss uses the jalopy sprite scaled up.
 */
export function enemyLook(era: EraId, role: string, id: number, boat: boolean, alt: boolean): EnemyLook | null {
  if (role === 'crew' || role === 'villager' || role === 'flag') return null;
  const ck = era + role + (role === 'runner' ? id & 1 : 0) + (boat ? 'b' : '') + (alt ? 'a' : '');
  const hit = lookCache.get(ck);
  if (hit !== undefined) return hit;
  let key: string, k: number, motion: Motion | undefined;
  if (role === 'boss') {
    if (era === 'renaissance' && alt) { lookCache.set(ck, null); return null; }
    if (era === 'jazz' && !alt) { key = 'enemy_jazz_heavy'; k = 0.44; motion = 'ride'; }
    else { key = `enemy_${era}_boss`; k = LOOK_K.boss; }
    if (boat) motion = 'boat';
  } else if (boat) { key = `enemy_${era}_boat`; k = BOAT_K[role] || 0.2; motion = 'boat'; }
  else { key = `enemy_${era}_${role === 'runner' && id & 1 ? 'runner2' : role}`; k = LOOK_K[role] || 0.2; }
  const sz = spriteSize(key);
  if (!sz) { lookCache.set(ck, null); return null; }
  const mo: Motion = motion || MOTION[key] || (role === 'heavy' ? 'stomp' : 'walk');
  const w = sz.w * k, h = sz.h * k;
  const lift = mo === 'hover' ? (role === 'boss' ? 14 : 9) : 0;
  const stride = mo === 'walk' ? 26 * (k / 0.2) : mo === 'stomp' ? 30 * (k / 0.25) : mo === 'hop' ? 30 : 40;
  const look: EnemyLook = { key, k, motion: mo, stride, w, h, lift };
  lookCache.set(ck, look);
  return look;
}
/** Draw a painted enemy straight from its sheet, feet at (0, 0), facing right. False if the art is not loaded yet. */
export function drawEnemySprite(c: Ctx, look: EnemyLook, lift = look.lift): boolean {
  const r = SPRITES[look.key];
  if (!r) return false;
  const im = image(r.sheet);
  if (!loaded(im)) return false;
  c.drawImage(im, r.x, r.y, r.w, r.h, -look.w / 2, -look.h - lift, look.w, look.h);
  return true;
}

// ── simple direct drawing (UI cards, valley, crews) ─────────────────────────
export interface FigureOpts { role: FigRole; era: EraId; t: number; id: number; dir: number; moving: boolean; boat?: boolean; col?: string; col2?: string; hit?: boolean; scale?: number; ph?: number; /** boss only: the alternative finale vehicle */ alt?: boolean }

/** A figure drawn directly. (x, y) is the point on the ground between the feet. */
export function drawFigure(c: Ctx, x: number, y: number, o: FigureOpts) {
  const s = o.scale || 1;
  const k = ROLE_SCALE[o.role] || 1;
  const ph = o.ph !== undefined ? o.ph : (o.t * (o.role === 'boss' ? 0.6 : o.role === 'heavy' ? 1 : 1.7) + o.id * 0.37) % 1;
  c.save();
  c.translate(x, y);
  const bk = o.role === 'boss' ? 0.85 : 1; // bosses are shown smaller in cards and chips than on the map
  const look = enemyLook(o.era, o.role, o.id, !!o.boat, !!o.alt);
  if (look && loaded(image(SPRITES[look.key].sheet))) { // painted enemy (new-enemy cards, forecast chips)
    const sw = look.w * 0.36 * s * bk;
    c.fillStyle = 'rgba(30,20,40,0.26)'; c.beginPath(); c.ellipse(0, 1, sw, sw * 0.28, 0, 0, TAU); c.fill();
    c.scale((o.dir < 0 ? -s : s) * bk, s * bk);
    c.imageSmoothingQuality = 'high';
    drawEnemySprite(c, look);
    c.restore();
    return;
  }
  c.fillStyle = 'rgba(30,20,40,0.26)'; c.beginPath(); c.ellipse(0, 1, (o.role === 'boss' ? 38 : 9) * s * k, (o.role === 'boss' ? 8 : 3.2) * s * k, 0, 0, TAU); c.fill();
  c.scale((o.dir < 0 ? -s : s) * bk, s * bk);
  paintFigure(c, { role: o.role, era: o.era, variant: o.id, ph, moving: o.moving, boat: o.boat, col: o.col, col2: o.col2, alt: o.alt });
  c.restore();
}

/** Patrol units: boats, cars and drones. */
export function drawPatrol(c: Ctx, kind: string, x: number, y: number, a: number, t: number, col: string, id: number, dir?: number) {
  c.save();
  c.translate(x, y);
  const d = dir !== undefined ? dir : Math.cos(a) < 0 ? -1 : 1;
  if (kind === 'plane' || kind === 'plane2') { // Jazz Age hangar: a red-and-cream biplane (or a sleek racer) looping over the road
    ell(c, 0, 4, 14, 3.4, 'rgba(30,20,40,0.22)', false);
    c.translate(0, -40 + Math.sin(t * 3 + id) * 3);
    c.scale(d, 1);
    c.rotate(Math.sin(t * 2.2 + id) * 0.12);
    const red = kind === 'plane' ? '#c8432e' : '#c9ced6', cream = kind === 'plane' ? '#f1e6c8' : '#c8432e';
    if (kind === 'plane') { c.beginPath(); c.roundRect(-9, -11, 20, 3.4, 1.6); solid(c, cream); limb(c, [-4, -8, -4, -2], 0.8, '#5d4630', false); limb(c, [6, -8, 6, -2], 0.8, '#5d4630', false); }
    c.beginPath(); c.moveTo(-17, -3); c.quadraticCurveTo(-16, -6, -8, -5); c.lineTo(10, -5); c.quadraticCurveTo(15, -4, 15, -1); c.quadraticCurveTo(14, 2, 9, 2); c.lineTo(-8, 1); c.quadraticCurveTo(-15, 0, -17, -3); c.closePath(); solid(c, red);
    poly(c, [-17, -3, -20, -10, -14, -5]); solid(c, red, 0, false); // tail fin
    c.beginPath(); c.roundRect(-8, -1, kind === 'plane' ? 22 : 18, 3, 1.4); solid(c, cream, 0, false); // lower wing
    c.fillStyle = cream; c.fillRect(-12, -4.4, 4, 1.4);
    ell(c, 2, -6, 2.6, 2, '#5d4630'); // the pilot's head
    c.fillStyle = 'rgba(230,236,240,0.75)'; c.beginPath(); c.ellipse(16, -1.5, 1.4, 6 * Math.abs(Math.sin(t * 40 + id)) + 1.5, 0, 0, TAU); c.fill();
    ell(c, 15.4, -1.5, 1.2, 1.2, '#59606a', false);
    if (kind === 'plane') { c.strokeStyle = 'rgba(255,255,255,0.5)'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(-18, -3); c.lineTo(-30, -2 + Math.sin(t * 6) * 1.5); c.stroke(); }
  } else if (kind === 'longship') { // Norse jetty boat: a dragon-prow rowing boat with a striped sail
    ell(c, 0, 2, 16, 4, 'rgba(30,20,40,0.25)', false);
    c.translate(0, Math.sin(t * 2.4 + id) * 1.2);
    c.scale(d, 1);
    limb(c, [0, -8, 0, -30], 1.5, '#5d4630');
    c.beginPath(); c.moveTo(-8, -29); c.lineTo(8, -29); c.lineTo(7, -13); c.lineTo(-7, -13); c.closePath(); c.fillStyle = '#f3ead8'; c.fill(); c.save(); c.clip(); c.fillStyle = '#c2372f'; for (let x = -8; x < 9; x += 5) c.fillRect(x, -30, 2.5, 18); c.restore(); c.strokeStyle = OUT; c.lineWidth = LW; c.stroke();
    c.beginPath(); c.moveTo(-17, -10); c.quadraticCurveTo(-14, 2, -4, 2); c.lineTo(6, 2); c.quadraticCurveTo(15, 1, 17, -9); c.lineTo(-17, -9); c.closePath(); solid(c, '#7a4a2a');
    limb(c, [16, -8, 19, -14, 18, -18], 2.2, '#7a4a2a'); ell(c, 19.5, -18.5, 2.6, 1.8, '#c8913a');
    for (let i = 0; i < 3; i++) { ell(c, -8 + i * 7, -6, 2.4, 2.4, i % 2 ? '#f3ead8' : col); }
    const sw = Math.sin(t * 4 + id) * 3; limb(c, [-2, -3, -6 - sw, 6], 1, '#c9a56b'); limb(c, [6, -3, 2 - sw, 6], 1, '#c9a56b');
  } else if (kind === 'drone') {
    ell(c, 0, 4, 9, 3, 'rgba(30,20,40,0.22)', false);
    c.translate(0, -34 + Math.sin(t * 5 + id) * 2.5);
    c.scale(d, 1);
    c.rotate(0.08);
    for (const rx of [-10, 10]) { limb(c, [rx * 0.4, -1, rx, -4], 1.4, '#59606a'); c.fillStyle = 'rgba(220,235,240,0.75)'; c.beginPath(); c.ellipse(rx, -5, 6.5 * Math.abs(Math.sin(t * 40 + rx)) + 1.5, 1.3, 0, 0, TAU); c.fill(); }
    c.beginPath(); c.ellipse(0, 0, 8.5, 4.8, 0, 0, TAU); solid(c, '#f4f1ea');
    ell(c, 3.4, -0.6, 3, 2, '#34b7c9');
    c.fillStyle = col; c.fillRect(-8, 1.5, 16, 1.8);
    c.fillStyle = Math.floor(t * 3 + id) % 2 ? '#7ef0ff' : '#f6c12e'; c.beginPath(); c.arc(0, 5.4, 1.6, 0, TAU); c.fill();
  } else if (kind === 'car') {
    ell(c, 0, 2, 15, 4.5, 'rgba(30,20,40,0.28)', false);
    c.scale(d, 1);
    c.beginPath(); c.roundRect(-15, -12, 30, 9.5, 3.5); solid(c, '#f4f1ea');
    c.fillStyle = '#2f4f8f'; c.fillRect(-14.5, -8, 29, 3);
    c.beginPath(); c.moveTo(-7, -11.5); c.lineTo(-4, -18); c.lineTo(7, -18); c.lineTo(10, -11.5); c.closePath(); solid(c, '#f4f1ea', 0, false);
    c.fillStyle = '#9fd6ea'; c.beginPath(); c.moveTo(-4.6, -12); c.lineTo(-2.8, -16.5); c.lineTo(6, -16.5); c.lineTo(8, -12); c.closePath(); c.fill();
    wheel(c, -8, -2.5, 3.4, t * 12, '#22252a', '#9aa1ab', 2); wheel(c, 8, -2.5, 3.4, t * 12, '#22252a', '#9aa1ab', 2);
    const on = Math.floor(t * 6) % 2;
    c.fillStyle = on ? '#ff4a3a' : '#3a8bff'; c.fillRect(-2, -21, 2.6, 2.6); c.fillStyle = on ? '#3a8bff' : '#ff4a3a'; c.fillRect(1, -21, 2.6, 2.6);
    c.fillStyle = on ? 'rgba(255,74,58,0.25)' : 'rgba(58,139,255,0.25)'; c.beginPath(); c.arc(1, -20, 7, 0, TAU); c.fill();
  } else { // boat / cart
    ell(c, 0, 2, 13, 4, 'rgba(30,20,40,0.25)', false);
    c.translate(0, Math.sin(t * 2.4 + id) * 1.2);
    c.scale(d, 1);
    limb(c, [0, -8, 0, -27], 1.5, '#5d4630');
    c.beginPath(); c.moveTo(1, -27); c.quadraticCurveTo(12 + Math.sin(t * 3) * 1.5, -19, 1, -10); c.closePath(); solid(c, '#f3ead8', 0, false);
    c.fillStyle = col; c.fillRect(-1.5, -30, 6, 3.2);
    c.beginPath(); c.moveTo(-15, -8); c.quadraticCurveTo(0, 3, 16, -9); c.lineTo(11, -1); c.quadraticCurveTo(0, 4, -10, -1); c.closePath(); solid(c, '#8a5a34');
    c.fillStyle = col; c.fillRect(-13, -6.5, 26, 1.4);
  }
  c.restore();
}
