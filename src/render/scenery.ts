// Map dressing: era roads baked into the static layer, build pads, and light ambient life
// (water shimmer and foam, wind-swayed tufts and flowers, butterflies, birds, cloud shadows, chimney smoke).
// Nothing here covers the road or the build pads, and drifting extras stop in reduced motion and lite mode.
import type { EraId } from '../types';
import { BuiltMap, Route, WORLD_H, WORLD_W, isOpenGround, nearestOn, posAt, unpackBits } from '../data/maps';
import { MASK_H, MASK_W, WATER_MASK } from '../gen/masks';
import { OUT, shade } from './figures';

type Ctx = CanvasRenderingContext2D;
const TAU = Math.PI * 2;

export const ROAD: Record<string, { edge: string; fill: string; mark: string }> = {
  dirt: { edge: '#8c6a3d', fill: '#cfab72', mark: '#b8925c' }, clay: { edge: '#8f5a34', fill: '#d9a26a', mark: '#c08a55' },
  paved: { edge: '#8a8679', fill: '#d6d0bf', mark: '#b5ae9c' }, cobble: { edge: '#6e665b', fill: '#b9ae98', mark: '#978c78' },
  plank: { edge: '#6b4a2c', fill: '#b98d58', mark: '#8f6a3e' }, gravel: { edge: '#5d5850', fill: '#a8a297', mark: '#7d776d' },
  asphalt: { edge: '#3a3d43', fill: '#62676f', mark: '#f1e6b8' }, smart: { edge: '#aab6bb', fill: '#eef2f3', mark: '#34b7c9' },
  corduroy: { edge: '#7a5a34', fill: '#c9a36a', mark: '#8f6a3e' }, flagstone: { edge: '#8a7458', fill: '#dccaa6', mark: '#a8916e' },
  tram: { edge: '#3a3d43', fill: '#6c7077', mark: '#c9ced6' },
};
/**
 * The road look the renderer paints for an era. The inserted eras get their own surfaces (Norse log road, Renaissance
 * flagstones, Jazz Age tarmac with streetcar rails); the era data's road id still names the base material.
 */
const ERA_ROAD: Partial<Record<EraId, string>> = { norse: 'corduroy', renaissance: 'flagstone', jazz: 'tram' };
export const roadStyleFor = (era: EraId, base: string) => ERA_ROAD[era] || base;
export const onDeck = (x: number, y: number) => x > 1226 && x < 1500 && y > 512 && y < 592;

function rng(seed: number) { let s = (seed >>> 0) || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function hash(str: string) { let h = 2166136261; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619); return h >>> 0; }

interface Pt { x: number; y: number; a: number }
/** Dry stretches of a route, sampled every `step` units (water lanes and the painted deck are skipped). */
export function roadRuns(r: Route, step = 6): Pt[][] {
  const runs: Pt[][] = [];
  let cur: Pt[] = [];
  const wet = (s: number) => r.water.some(([a, b]) => s >= a && s <= b);
  for (let s = 0; s <= r.len; s += step) {
    const p = posAt(r, s);
    // only the crossing itself is skipped (the deck runs east-west); where a route turns up off the bridge's end
    // towards the gate it is still road, so it must not be cut into loose pieces
    if (wet(s) || (onDeck(p.x, p.y) && Math.abs(Math.cos(p.a)) > 0.8)) { if (cur.length > 1) runs.push(cur); cur = []; continue; }
    cur.push(p);
  }
  if (cur.length > 1) runs.push(cur);
  return runs;
}
function pathRun(c: Ctx, run: Pt[], off = 0) {
  c.beginPath();
  for (let i = 0; i < run.length; i++) { const p = run[i]; const x = p.x - Math.sin(p.a) * off, y = p.y + Math.cos(p.a) * off; i ? c.lineTo(x, y) : c.moveTo(x, y); }
}
/** Point at distance `off` across the road (positive = right of travel). */
const across = (p: Pt, off: number, along = 0) => ({ x: p.x - Math.sin(p.a) * off + Math.cos(p.a) * along, y: p.y + Math.cos(p.a) * off + Math.sin(p.a) * along });

/** Paint every road of a map into the static layer: shadow, kerb, surface, era texture, markings. */
export function paintRoads(c: Ctx, map: BuiltMap, style: string, contrast: boolean) {
  const st = ROAD[style] || ROAD.dirt;
  const all = map.built.map((r) => ({ r, runs: roadRuns(r) }));
  c.lineJoin = 'round'; c.lineCap = 'round';
  // 1 soft shadow and outer edge
  for (const { runs } of all) for (const run of runs) {
    pathRun(c, run);
    if (contrast) { c.strokeStyle = '#1b1030'; c.lineWidth = 48; c.stroke(); }
    else { c.save(); c.translate(0, 3); c.strokeStyle = 'rgba(40,28,20,0.22)'; c.lineWidth = 50; c.stroke(); c.restore(); }
  }
  for (const { runs } of all) for (const run of runs) { pathRun(c, run); c.strokeStyle = st.edge; c.lineWidth = 39; c.stroke(); }
  // 2 surface with a worn, lighter crown
  for (const { runs } of all) for (const run of runs) {
    pathRun(c, run); c.strokeStyle = st.fill; c.lineWidth = 31; c.stroke();
    if (style !== 'asphalt' && style !== 'tram') { c.globalAlpha = 0.45; c.strokeStyle = shade(st.fill, 0.16); c.lineWidth = 16; c.stroke(); c.globalAlpha = 1; }
  }
  // 3 texture
  for (const { r, runs } of all) {
    const R = rng(hash(map.id + r.id));
    for (const run of runs) texture(c, run, style, st, R);
  }
  // 4 markings
  for (const { runs } of all) for (const run of runs) {
    if (style === 'asphalt') {
      c.setLineDash([]); c.lineCap = 'butt';
      for (const off of [-12.5, 12.5]) { pathRun(c, run, off); c.strokeStyle = 'rgba(240,236,224,0.85)'; c.lineWidth = 1.5; c.stroke(); }
      for (const off of [-17.2, 17.2]) { pathRun(c, run, off); c.strokeStyle = '#f4f1ea'; c.lineWidth = 3.2; c.setLineDash([7, 7]); c.stroke(); c.strokeStyle = '#c2372f'; c.lineDashOffset = 7; c.stroke(); c.lineDashOffset = 0; }
      pathRun(c, run); c.strokeStyle = st.mark; c.lineWidth = 2.2; c.setLineDash([12, 12]); c.stroke(); c.setLineDash([]); c.lineCap = 'round';
    } else if (style === 'tram') { // pale kerbs and a pair of steel streetcar rails down the middle
      c.setLineDash([]);
      for (const off of [-16.2, 16.2]) { pathRun(c, run, off); c.strokeStyle = '#cfc8b8'; c.lineWidth = 2.6; c.stroke(); }
      for (const off of [-5.5, 5.5]) { pathRun(c, run, off); c.strokeStyle = 'rgba(30,30,34,0.75)'; c.lineWidth = 3.2; c.stroke(); c.strokeStyle = '#c9ced6'; c.lineWidth = 1.3; c.stroke(); }
    } else if (style === 'smart') {
      for (const off of [-12.5, 12.5]) { pathRun(c, run, off); c.strokeStyle = 'rgba(52,183,201,0.22)'; c.lineWidth = 6; c.stroke(); c.strokeStyle = 'rgba(80,215,235,0.95)'; c.lineWidth = 1.8; c.stroke(); }
      pathRun(c, run); c.strokeStyle = 'rgba(52,183,201,0.6)'; c.lineWidth = 2; c.setLineDash([2, 10]); c.stroke(); c.setLineDash([]);
    } else {
      // bevel: a thin light line along the upper edge
      pathRun(c, run, -15); c.strokeStyle = 'rgba(255,248,225,0.28)'; c.lineWidth = 1.4; c.stroke();
    }
    if (contrast) { pathRun(c, run); c.strokeStyle = '#fff7c2'; c.lineWidth = 3; c.setLineDash([10, 14]); c.stroke(); c.setLineDash([]); }
  }
  // boat lanes: a dotted wake with small floats
  for (const { r } of all) {
    c.strokeStyle = contrast ? '#ffffff' : 'rgba(255,255,255,0.55)'; c.lineWidth = contrast ? 4 : 2.5; c.setLineDash([3, 13]);
    for (const [a, b] of r.water) { c.beginPath(); for (let s = a; s <= b; s += 9) { const p = posAt(r, s); s === a ? c.moveTo(p.x, p.y) : c.lineTo(p.x, p.y); } c.stroke(); }
    c.setLineDash([]);
    for (const [a, b] of r.water) for (let s = a + 60; s < b - 30; s += 150) {
      const p = posAt(r, s);
      for (const off of [-20, 20]) { const q = across(p, off); c.fillStyle = off < 0 ? '#e8463a' : '#f4f1ea'; c.strokeStyle = OUT; c.lineWidth = 1.2; c.beginPath(); c.arc(q.x, q.y, 3, 0, TAU); c.fill(); c.stroke(); }
    }
  }
}

function texture(c: Ctx, run: Pt[], style: string, st: { edge: string; fill: string; mark: string }, R: () => number) {
  const n = run.length;
  if (style === 'dirt' || style === 'clay') {
    c.globalAlpha = 0.5; c.strokeStyle = shade(st.fill, -0.16); c.lineWidth = 2.6;
    for (const off of [-7, 7]) { pathRun(c, run, off); c.stroke(); }
    c.globalAlpha = 1;
    for (let i = 0; i < n; i += 1) {
      const p = run[i];
      if (R() < 0.7) { const q = across(p, (R() - 0.5) * 26, R() * 6); c.fillStyle = R() < 0.5 ? shade(st.fill, -0.22) : shade(st.fill, 0.22); c.beginPath(); c.ellipse(q.x, q.y, 0.9 + R() * 1.3, 0.7 + R() * 0.9, p.a, 0, TAU); c.fill(); }
      if (style === 'clay' && R() < 0.05) { const q = across(p, (R() - 0.5) * 18); c.strokeStyle = shade(st.fill, -0.25); c.lineWidth = 0.9; c.beginPath(); c.moveTo(q.x, q.y); c.lineTo(q.x + 4, q.y + 2); c.lineTo(q.x + 6, q.y - 1); c.lineTo(q.x + 10, q.y + 1); c.stroke(); }
      if (R() < 0.12) { const side = R() < 0.5 ? -1 : 1; const q = across(p, side * (16 + R() * 3)); c.strokeStyle = '#6f9a3a'; c.lineWidth = 1.2; c.beginPath(); for (let k = -1; k <= 1; k++) { c.moveTo(q.x + k * 1.6, q.y); c.lineTo(q.x + k * 2.6, q.y - 4 - R() * 2); } c.stroke(); }
    }
  } else if (style === 'paved') {
    c.strokeStyle = st.mark; c.lineWidth = 1.1;
    for (let i = 0; i < n; i += 3) {
      const p = run[i]; const a = across(p, -15), b = across(p, 15);
      c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
      if (i + 3 < n) { const off = (i / 3) % 2 ? -7.5 : 7.5; const m1 = across(p, off), m2 = across(run[i + 3], off); c.beginPath(); c.moveTo(m1.x, m1.y); c.lineTo(m2.x, m2.y); c.stroke(); }
      if (R() < 0.35) { const q = across(p, (R() < 0.5 ? -7.5 : 7.5) + (R() - 0.5) * 3, 9); c.fillStyle = R() < 0.5 ? 'rgba(255,255,255,0.18)' : 'rgba(80,70,50,0.10)'; c.fillRect(q.x - 5, q.y - 4, 10, 8); }
    }
  } else if (style === 'cobble') {
    for (let i = 0; i < n; i++) {
      const p = run[i];
      for (let j = -12.5 + (i % 2) * 2.6; j <= 12.6; j += 5.2) {
        const q = across(p, j);
        c.fillStyle = shade(st.fill, (R() - 0.5) * 0.24); c.beginPath(); c.ellipse(q.x, q.y, 2.4, 2, p.a, 0, TAU); c.fill();
        c.strokeStyle = st.mark; c.lineWidth = 0.7; c.stroke();
      }
    }
  } else if (style === 'plank') {
    for (let i = 0; i < n; i++) {
      const p = run[i];
      const a = across(p, -15, -2.7), b = across(p, 15, -2.7), cc = across(p, 15, 2.7), d = across(p, -15, 2.7);
      c.fillStyle = shade(st.fill, (R() - 0.5) * 0.2); c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.lineTo(cc.x, cc.y); c.lineTo(d.x, d.y); c.closePath(); c.fill();
      c.strokeStyle = st.mark; c.lineWidth = 0.9; c.stroke();
      if (i % 2 === 0) { c.fillStyle = '#5d4630'; for (const off of [-11, 11]) { const q = across(p, off); c.beginPath(); c.arc(q.x, q.y, 0.8, 0, TAU); c.fill(); } }
    }
  } else if (style === 'gravel') {
    const cols = [shade(st.fill, -0.28), shade(st.fill, 0.24), '#8a8478', shade(st.fill, -0.12)];
    for (let i = 0; i < n; i++) {
      const p = run[i];
      for (let k = 0; k < 4; k++) { const q = across(p, (R() - 0.5) * 28, (R() - 0.5) * 6); c.fillStyle = cols[(R() * 4) | 0]; c.fillRect(q.x - 0.9, q.y - 0.7, 1.8, 1.4); }
    }
  } else if (style === 'asphalt') {
    for (let i = 0; i < n; i++) {
      const p = run[i];
      if (R() < 0.5) { const q = across(p, (R() - 0.5) * 24); c.fillStyle = R() < 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.10)'; c.fillRect(q.x - 0.8, q.y - 0.8, 1.6, 1.6); }
      if (R() < 0.02) { const q = across(p, (R() - 0.5) * 16); c.fillStyle = 'rgba(30,32,36,0.25)'; c.beginPath(); c.ellipse(q.x, q.y, 6 + R() * 6, 4 + R() * 3, p.a, 0, TAU); c.fill(); }
    }
  } else if (style === 'corduroy') { // a dirt track laid with split logs every few steps
    for (let i = 0; i < n; i++) {
      const p = run[i];
      if (i % 3 === 0) { // split logs of uneven length, close together like a causeway
        const l0 = -14 + R() * 2.5, l1 = 14 - R() * 2.5, g = (R() - 0.5) * 1.4;
        const a = across(p, l0, g), b = across(p, l1, -g);
        c.lineCap = 'round'; c.strokeStyle = 'rgba(80,55,35,0.75)'; c.lineWidth = 6.6; c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
        c.strokeStyle = shade('#b8895a', (R() - 0.5) * 0.24); c.lineWidth = 5; c.stroke();
        c.strokeStyle = 'rgba(255,240,210,0.3)'; c.lineWidth = 1.2; const a2 = across(p, l0 + 1.5, g - 1.2), b2 = across(p, l1 - 1.5, -g - 1.2); c.beginPath(); c.moveTo(a2.x, a2.y); c.lineTo(b2.x, b2.y); c.stroke();
      } else if (R() < 0.6) { const q = across(p, (R() - 0.5) * 24, R() * 5); c.fillStyle = R() < 0.5 ? shade(st.fill, -0.2) : shade(st.fill, 0.2); c.beginPath(); c.ellipse(q.x, q.y, 1 + R() * 1.2, 0.8 + R() * 0.8, p.a, 0, TAU); c.fill(); }
      if (R() < 0.1) { const side = R() < 0.5 ? -1 : 1; const q = across(p, side * (16 + R() * 3)); c.strokeStyle = '#6f9a3a'; c.lineWidth = 1.2; c.beginPath(); for (let k = -1; k <= 1; k++) { c.moveTo(q.x + k * 1.6, q.y); c.lineTo(q.x + k * 2.6, q.y - 4 - R() * 2); } c.stroke(); }
    }
  } else if (style === 'flagstone') { // large worn slabs in staggered courses, with a kerb of narrow stones
    for (let i = 0; i + 3 < n; i += 3) {
      const p = run[i], q = run[i + 3];
      const cuts = i % 2 ? [-15, -4, 6, 15] : [-15, 1, 15];
      for (let k = 0; k + 1 < cuts.length; k++) {
        const a = across(p, cuts[k] + 0.6, 0), b = across(p, cuts[k + 1] - 0.6, 0), cc = across(q, cuts[k + 1] - 0.6, 0), d = across(q, cuts[k] + 0.6, 0);
        c.fillStyle = shade(st.fill, (R() - 0.5) * 0.18); c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.lineTo(cc.x, cc.y); c.lineTo(d.x, d.y); c.closePath(); c.fill();
        c.strokeStyle = st.mark; c.lineWidth = 0.9; c.stroke();
        if (R() < 0.25) { const m = across(p, (cuts[k] + cuts[k + 1]) / 2 + (R() - 0.5) * 4, 6 + R() * 6); c.strokeStyle = 'rgba(110,90,60,0.35)'; c.lineWidth = 0.7; c.beginPath(); c.moveTo(m.x, m.y); c.lineTo(m.x + 3, m.y + 1.5); c.lineTo(m.x + 5, m.y - 0.5); c.stroke(); }
      }
    }
    for (const off of [-16.4, 16.4]) { pathRun(c, run, off); c.strokeStyle = '#efe4cc'; c.lineWidth = 2.4; c.setLineDash([5, 1.6]); c.stroke(); c.setLineDash([]); }
  } else if (style === 'tram') {
    for (let i = 0; i < n; i++) {
      const p = run[i];
      if (i % 2 === 0) { // granite setts between the rails
        for (const off of [-2.6, 2.6]) { const q = across(p, off); c.fillStyle = shade('#8d8a84', (R() - 0.5) * 0.25); c.fillRect(q.x - 2.2, q.y - 1.8, 4.4, 3.6); }
      }
      if (R() < 0.4) { const q = across(p, (R() < 0.5 ? -1 : 1) * (9 + R() * 5)); c.fillStyle = R() < 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.10)'; c.fillRect(q.x - 0.8, q.y - 0.8, 1.6, 1.6); }
    }
  } else if (style === 'smart') {
    c.strokeStyle = 'rgba(150,170,178,0.55)'; c.lineWidth = 0.9;
    for (let i = 0; i < n; i += 4) { const p = run[i]; const a = across(p, -11), b = across(p, 11); c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); }
  }
}

// ── build pads ───────────────────────────────────────────────────────────────
const padCache = new Map<string, HTMLCanvasElement>();
const PW = 33, PH = 18; // pad half-size drawn inside (units)
/** An era-styled build pad baked at `k` pixels per world unit. */
export function padSprite(era: EraId, k: number): HTMLCanvasElement {
  const kq = Math.round(k * 20) / 20;
  const key = era + kq;
  let cv = padCache.get(key);
  if (cv) return cv;
  cv = document.createElement('canvas');
  cv.width = Math.ceil(PW * 2 * kq) + 4; cv.height = Math.ceil(PH * 2 * kq) + 6;
  const c = cv.getContext('2d')!;
  c.setTransform(kq, 0, 0, kq, cv.width / 2, cv.height / 2 - 1);
  paintPad(c, era);
  padCache.set(key, cv);
  return cv;
}
function paintPad(c: Ctx, era: EraId) {
  const R = rng(hash(era));
  const rx = 27, ry = 14;
  c.fillStyle = 'rgba(40,26,50,0.28)'; c.beginPath(); c.ellipse(0, 3, rx + 3, ry + 2.5, 0, 0, TAU); c.fill();
  const disc = (fill: string, rim: string) => { c.beginPath(); c.ellipse(0, 0, rx, ry, 0, 0, TAU); c.fillStyle = fill; c.fill(); c.strokeStyle = rim; c.lineWidth = 2; c.stroke(); };
  switch (era) {
    case 'stone': {
      disc('#d9bf8c', '#8c6a3d');
      for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; const x = Math.cos(a) * (rx - 1), y = Math.sin(a) * (ry - 0.5); c.fillStyle = shade('#a9a194', (R() - 0.5) * 0.3); c.beginPath(); c.ellipse(x, y, 4.2, 3, a * 0.3, 0, TAU); c.fill(); c.strokeStyle = '#5d564c'; c.lineWidth = 1; c.stroke(); }
      break;
    }
    case 'bronze': {
      disc('#dcae7c', '#8f5a34');
      c.strokeStyle = '#a8683c'; c.lineWidth = 1; for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU; c.beginPath(); c.moveTo(Math.cos(a) * (rx - 5), Math.sin(a) * (ry - 3)); c.lineTo(Math.cos(a) * rx, Math.sin(a) * ry); c.stroke(); }
      c.beginPath(); c.ellipse(0, 0, rx - 5, ry - 3, 0, 0, TAU); c.stroke();
      break;
    }
    case 'ancient': {
      c.beginPath(); for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + TAU / 16; c.lineTo(Math.cos(a) * rx * 1.04, Math.sin(a) * ry * 1.04); } c.closePath();
      c.fillStyle = '#ece6d6'; c.fill(); c.strokeStyle = '#8a8679'; c.lineWidth = 2; c.stroke();
      c.strokeStyle = '#c2372f'; c.lineWidth = 1.2; c.beginPath(); c.ellipse(0, 0, rx - 8, ry - 4.5, 0, 0, TAU); c.stroke();
      break;
    }
    case 'norse': { // a round timber platform with a rope rim
      c.save(); c.beginPath(); c.ellipse(0, 0, rx, ry, 0, 0, TAU); c.clip();
      for (let y = -ry; y < ry; y += 5) { c.fillStyle = shade('#b98d58', (R() - 0.5) * 0.22); c.fillRect(-rx, y, rx * 2, 4.4); }
      c.restore();
      c.beginPath(); c.ellipse(0, 0, rx, ry, 0, 0, TAU); c.strokeStyle = '#6b4a2c'; c.lineWidth = 3.2; c.stroke();
      c.strokeStyle = '#d9c6a0'; c.lineWidth = 1.4; c.setLineDash([3, 2]); c.stroke(); c.setLineDash([]);
      for (const [x, y] of [[-rx + 4, 0], [rx - 4, 0], [0, -ry + 2], [0, ry - 2]]) { c.fillStyle = '#c8432e'; c.beginPath(); c.arc(x, y, 2, 0, TAU); c.fill(); c.strokeStyle = OUT; c.lineWidth = 0.8; c.stroke(); }
      break;
    }
    case 'renaissance': { // a marble rosette: pale disc, terracotta ring, a star inlay
      disc('#efe6d6', '#a8916e');
      c.strokeStyle = '#c86a42'; c.lineWidth = 2.2; c.beginPath(); c.ellipse(0, 0, rx - 5, ry - 3, 0, 0, TAU); c.stroke();
      c.fillStyle = 'rgba(47,95,208,0.55)'; c.beginPath(); for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU, r = i % 2 ? 0.28 : 0.6; c.lineTo(Math.cos(a) * rx * r, Math.sin(a) * ry * r); } c.closePath(); c.fill();
      c.fillStyle = '#e6c25a'; c.beginPath(); c.ellipse(0, 0, 3, 1.8, 0, 0, TAU); c.fill();
      break;
    }
    case 'jazz': { // a terrazzo disc with a gold sunburst inlay and a teal rim
      disc('#e8e0cc', '#2a9d8f');
      c.strokeStyle = '#d9b25a'; c.lineWidth = 1.3; c.beginPath();
      for (let i = 0; i < 9; i++) { const a = Math.PI + (i / 8) * Math.PI; c.moveTo(0, ry * 0.45); c.lineTo(Math.cos(a) * rx * 0.85, ry * 0.45 + Math.sin(a) * ry * 1.05); } c.stroke();
      c.fillStyle = '#d9b25a'; c.beginPath(); c.ellipse(0, ry * 0.45, 5, 2.6, 0, Math.PI, 0); c.fill();
      for (let i = 0; i < 14; i++) { const a = R() * TAU, r = R() * 0.8; c.fillStyle = ['#c2372f', '#2a9d8f', '#59606a'][i % 3]; c.fillRect(Math.cos(a) * rx * r, Math.sin(a) * ry * r, 1.2, 1.2); }
      break;
    }
    case 'middle': {
      disc('#b9ae98', '#6e665b');
      for (let y = -ry + 3; y <= ry - 3; y += 5) for (let x = -rx + 4 + ((y + 20) % 10 ? 2.5 : 0); x <= rx - 4; x += 5.5) {
        if ((x * x) / (rx * rx) + (y * y) / (ry * ry) > 0.8) continue;
        c.fillStyle = shade('#b9ae98', (R() - 0.5) * 0.25); c.beginPath(); c.ellipse(x, y, 2.5, 2, 0, 0, TAU); c.fill(); c.strokeStyle = '#978c78'; c.lineWidth = 0.7; c.stroke();
      }
      break;
    }
    case 'sail': {
      c.save(); c.beginPath(); c.ellipse(0, 0, rx, ry, 0, 0, TAU); c.clip();
      for (let x = -rx; x < rx; x += 6) { c.fillStyle = shade('#b98d58', (R() - 0.5) * 0.2); c.fillRect(x, -ry, 5.4, ry * 2); }
      c.restore();
      c.beginPath(); c.ellipse(0, 0, rx, ry, 0, 0, TAU); c.strokeStyle = '#d9c9a0'; c.lineWidth = 3; c.stroke(); c.strokeStyle = '#6b4a2c'; c.lineWidth = 1; c.stroke();
      break;
    }
    case 'steam': {
      disc('#8d8a84', '#4a4440');
      c.fillStyle = '#d9b25a'; for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; c.beginPath(); c.arc(Math.cos(a) * (rx - 3.5), Math.sin(a) * (ry - 2.2), 1.1, 0, TAU); c.fill(); }
      c.strokeStyle = '#6b6560'; c.lineWidth = 1; c.beginPath(); c.moveTo(-rx + 6, 0); c.lineTo(rx - 6, 0); c.stroke();
      break;
    }
    case 'modern': {
      disc('#c9c6bd', '#62676f');
      c.save(); c.beginPath(); c.ellipse(0, 0, rx, ry, 0, 0, TAU); c.clip();
      c.lineWidth = 3.4; for (let i = 0; i < 20; i++) { const a = (i / 20) * TAU; c.strokeStyle = i % 2 ? '#2b2f36' : '#f0c23a'; c.beginPath(); c.ellipse(0, 0, rx - 1.4, ry - 1.1, 0, a, a + TAU / 20); c.stroke(); }
      c.restore();
      break;
    }
    case 'future': {
      c.beginPath(); for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; c.lineTo(Math.cos(a) * rx * 1.06, Math.sin(a) * ry * 1.1); } c.closePath();
      c.fillStyle = '#e6eef0'; c.fill(); c.strokeStyle = 'rgba(52,183,201,0.35)'; c.lineWidth = 5; c.stroke(); c.strokeStyle = '#34b7c9'; c.lineWidth = 1.6; c.stroke();
      c.strokeStyle = 'rgba(52,183,201,0.45)'; c.lineWidth = 1; c.beginPath(); for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; c.moveTo(0, 0); c.lineTo(Math.cos(a) * rx * 0.6, Math.sin(a) * ry * 0.6); } c.stroke();
      break;
    }
  }
  // soft top-left highlight
  c.fillStyle = 'rgba(255,255,240,0.16)'; c.beginPath(); c.ellipse(-6, -4, rx * 0.55, ry * 0.45, 0, 0, TAU); c.fill();
}

// ── ambient life ─────────────────────────────────────────────────────────────
interface Tuft { x: number; y: number; h: number; p: number; f: string }
interface Glint { x: number; y: number; p: number; foam: boolean }
/** Hand-picked chimney / stack points on each painted valley (world units). */
const SMOKE: Partial<Record<EraId, [number, number][]>> = {
  stone: [[1230, 92], [1418, 160]],
  bronze: [[1211, 162]],
  norse: [[1140, 138], [1213, 168], [1288, 112]],
  middle: [[1031, 154]],
  renaissance: [[1194, 186], [1034, 156]],
  jazz: [[1214, 168]],
  steam: [[867, 127], [1228, 60], [1193, 225]],
};

export class Ambient {
  private key = '';
  glints: Glint[] = [];
  tufts: Tuft[] = [];
  private cloud: HTMLCanvasElement | null = null;
  private smokeT = 0;
  smokePts: [number, number][] = [];

  setup(era: EraId, map: BuiltMap | null) {
    const key = era + (map ? map.id : '-');
    if (key === this.key) return;
    this.key = key;
    const bits = unpackBits(WATER_MASK[era] || WATER_MASK.middle, MASK_W * MASK_H);
    const wet = (cx: number, cy: number) => cx >= 0 && cy >= 0 && cx < MASK_W && cy < MASK_H && bits[cy * MASK_W + cx] === 1;
    const R = rng(hash(key) || 12345);
    this.glints = [];
    for (let i = 0; i < 5000 && this.glints.length < 80; i++) {
      const cx = Math.floor(R() * MASK_W), cy = Math.floor(R() * MASK_H);
      if (wet(cx, cy) && wet(cx + 1, cy) && wet(cx, cy - 1) && wet(cx - 1, cy)) this.glints.push({ x: (cx + R()) * (WORLD_W / MASK_W), y: (cy + R()) * (WORLD_H / MASK_H), p: R() * TAU, foam: false });
    }
    // foam where water meets the bank
    let foam = 0;
    for (let i = 0; i < 8000 && foam < 90; i++) {
      const cx = Math.floor(R() * MASK_W), cy = Math.floor(R() * MASK_H);
      if (!wet(cx, cy)) continue;
      if (wet(cx - 1, cy) && wet(cx + 1, cy) && wet(cx, cy - 1) && wet(cx, cy + 1)) continue;
      this.glints.push({ x: (cx + 0.5) * (WORLD_W / MASK_W), y: (cy + 0.5) * (WORLD_H / MASK_H), p: R() * TAU, foam: true }); foam++;
    }
    // tufts and flowers beside the roads, on open meadow away from build spots
    this.tufts = [];
    if (map) {
      const flowers = ['#f6c12e', '#f4f1ea', '#e8735a', '#b58ad9', '#f2a2c0'];
      const sites = [...map.sites, ...map.projectSites];
      for (const r of map.built) for (let s = 30; s < r.len - 30; s += 34) {
        const p = posAt(r, s);
        for (const side of [-1, 1]) {
          if (R() < 0.45) continue;
          const off = side * (27 + R() * 16);
          const x = p.x - Math.sin(p.a) * off + (R() - 0.5) * 10, y = p.y + Math.cos(p.a) * off + (R() - 0.5) * 6;
          if (!isOpenGround(era, x, y)) continue;
          if (sites.some((q) => Math.hypot(q.x - x, q.y - y) < 40)) continue;
          if (map.built.some((o) => nearestOn(o, x, y).d < 24)) continue;
          this.tufts.push({ x, y, h: 5 + R() * 4, p: R() * TAU, f: R() < 0.4 ? flowers[(R() * flowers.length) | 0] : '' });
        }
      }
    }
    this.smokePts = SMOKE[era] || [];
  }

  /** Water: drifting glints on open water and pulsing foam along the banks. */
  water(c: Ctx, t: number, still: boolean) {
    c.strokeStyle = '#ffffff'; c.lineCap = 'round';
    for (const g of this.glints) {
      if (g.foam) {
        const a = still ? 0.4 : 0.35 + 0.35 * Math.sin(t * 1.3 + g.p);
        c.globalAlpha = a; c.lineWidth = 1.6;
        const r = 3 + (still ? 0 : Math.sin(t * 0.9 + g.p) * 1.2);
        c.beginPath(); c.arc(g.x, g.y, r, Math.PI * 1.1 + g.p * 0.2, Math.PI * 1.9 + g.p * 0.2); c.stroke();
        continue;
      }
      const a = still ? 0.35 : 0.5 + 0.5 * Math.sin(t * 1.7 + g.p);
      if (a < 0.15) continue;
      const dx = still ? 0 : ((t * 9 + g.p * 20) % 26) - 13;
      c.globalAlpha = a * 0.6; c.lineWidth = 1.8;
      c.beginPath(); c.moveTo(g.x - 7 + dx * 0.5, g.y + dx * 0.25); c.quadraticCurveTo(g.x + dx * 0.5, g.y - 2.5 + dx * 0.25, g.x + 7 + dx * 0.5, g.y + dx * 0.25); c.stroke();
      if (!still && a > 0.85) { c.globalAlpha = (a - 0.85) * 5; c.fillStyle = '#ffffff'; c.beginPath(); c.arc(g.x + dx * 0.5, g.y - 3 + dx * 0.25, 1.3, 0, TAU); c.fill(); }
    }
    c.globalAlpha = 1;
  }

  /** Grass tufts and flowers swaying in a travelling gust. */
  ground(c: Ctx, t: number, still: boolean) {
    if (!this.tufts.length) return;
    const sway = (q: Tuft) => still ? 0 : Math.sin(t * 1.8 - q.x * 0.012 + q.p * 0.3) * 1.6 + Math.sin(t * 0.5 - q.x * 0.004) * 1.2;
    for (const col of ['#5f8f2e', '#86b847']) {
      c.strokeStyle = col; c.lineWidth = 1.4; c.lineCap = 'round'; c.beginPath();
      for (const q of this.tufts) {
        const s = sway(q);
        const o = col === '#5f8f2e' ? -1 : 1;
        for (let k = 0; k < 2; k++) { const bx = q.x + (k ? o * 2.2 : o * 0.6); c.moveTo(bx, q.y); c.quadraticCurveTo(bx + o * 1.2, q.y - q.h * 0.5, bx + o * (1.8 + k) + s, q.y - q.h * (k ? 0.8 : 1)); }
      }
      c.stroke();
    }
    for (const q of this.tufts) if (q.f) {
      const s = sway(q);
      c.fillStyle = q.f; c.beginPath(); c.arc(q.x + 0.4 + s, q.y - q.h - 1, 1.9, 0, TAU); c.fill();
      c.fillStyle = '#f6c12e'; c.beginPath(); c.arc(q.x + 0.4 + s, q.y - q.h - 1, 0.7, 0, TAU); c.fill();
    }
  }

  /** Butterflies near flowers, birds high up, slow cloud shadows: skipped when motion is reduced. */
  sky(c: Ctx, t: number, view: { x: number; y: number; w: number; h: number }) {
    // cloud shadows
    if (!this.cloud) {
      const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128;
      const g = cv.getContext('2d')!; const gr = g.createRadialGradient(64, 64, 4, 64, 64, 62);
      gr.addColorStop(0, 'rgba(20,30,60,1)'); gr.addColorStop(0.55, 'rgba(20,30,60,0.55)'); gr.addColorStop(1, 'rgba(20,30,60,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128); this.cloud = cv;
    }
    c.globalAlpha = 0.085;
    for (let i = 0; i < 3; i++) {
      const span = WORLD_W + 700;
      const x = ((t * (9 + i * 3) + i * 610) % span) - 350, y = 140 + i * 260 + Math.sin(t * 0.05 + i) * 30;
      const w = 420 + i * 60, h = 200 + i * 30;
      c.drawImage(this.cloud, x - w / 2, y - h / 2, w, h);
      c.drawImage(this.cloud, x - w * 0.1, y - h * 0.65, w * 0.7, h * 0.7);
    }
    c.globalAlpha = 1;
    // butterflies
    const fl = this.tufts.filter((q) => q.f);
    for (let i = 0; i < Math.min(4, fl.length); i++) {
      const q = fl[(i * 7) % fl.length];
      const x = q.x + Math.sin(t * 0.7 + i * 2) * 26 + Math.sin(t * 2.3 + i) * 5, y = q.y - 16 + Math.cos(t * 0.9 + i) * 10 + Math.sin(t * 3.1 + i) * 3;
      const w = Math.abs(Math.sin(t * 16 + i)) * 3.4 + 0.4;
      c.fillStyle = ['#f6c12e', '#f4f1ea', '#f08a24', '#b58ad9'][i];
      c.beginPath(); c.ellipse(x - w * 0.6, y, w, 2.6, 0, 0, TAU); c.ellipse(x + w * 0.6, y, w, 2.6, 0, 0, TAU); c.fill();
      c.fillStyle = OUT; c.fillRect(x - 0.4, y - 2, 0.8, 4);
    }
    // birds
    for (let i = 0; i < 3; i++) {
      const x = view.x + ((t * 24 + i * 380) % (view.w + 200)) - 100, y = view.y + 50 + i * 30 + Math.sin(t * 0.8 + i) * 12, f = Math.sin(t * 9 + i) * 5;
      c.strokeStyle = 'rgba(60,40,70,0.7)'; c.lineWidth = 2; c.lineCap = 'round';
      c.beginPath(); c.moveTo(x - 8, y - f); c.quadraticCurveTo(x - 3, y - 3, x, y); c.quadraticCurveTo(x + 3, y - 3, x + 8, y - f); c.stroke();
    }
  }

  /** Chimney smoke: a few soft puffs rising from painted chimneys (particles supplied by the caller). */
  smoke(dt: number, emit: (x: number, y: number) => void) {
    if (!this.smokePts.length) return;
    this.smokeT += dt;
    if (this.smokeT < 0.45) return;
    this.smokeT = 0;
    for (const [x, y] of this.smokePts) emit(x, y);
  }
}
