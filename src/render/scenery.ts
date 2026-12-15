// Map dressing: era roads baked into the static layer, build pads, and light ambient life
// (water shimmer and foam, wind-swayed tufts and flowers, butterflies, bird flocks, cloud shadows, chimney smoke,
// drifting leaves, era touches in the sky and on the river, fireflies and sky lanterns on night maps).
// Nothing here covers the road or the build pads, and drifting extras stop in reduced motion and lite mode.
import type { EraId } from '../types';
import { BuiltMap, Route, WORLD_H, WORLD_W, isOpenGround, isWater, nearestOn, posAt, unpackBits } from '../data/maps';
import { MASK_H, MASK_W, WATER_MASK } from '../gen/masks';
import { OUT, shade } from './figures';
import { glowSprite, sparkle } from './fx';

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
export function paintRoads(c: Ctx, map: BuiltMap, style: string, contrast: boolean, bg?: HTMLImageElement | HTMLCanvasElement) {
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
  // a boat lane ends at a landing stage on the bank, so the crew steps ashore onto the road
  for (const r of map.built) for (const [, b] of r.water) if (b > 0 && b < r.len - 40) landingStage(c, posAt(r, b), map.era, contrast);
  if (bg && !contrast) hideRoadsBehind(c, map, bg); // a road that cannot go round a painted rock, bush or vine row passes behind it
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

/** A small plank jetty reaching from the bank into the water where a boat lane ends (a stone quay in the Modern age). */
function landingStage(c: Ctx, p: Pt, era: EraId, contrast: boolean) {
  const stone = era === 'modern' || era === 'future';
  c.save(); c.translate(p.x, p.y); c.rotate(p.a); c.lineJoin = 'round';
  // the stage runs back along the lane (into the water) from the landing point
  const L = 38, W = 13;
  c.fillStyle = 'rgba(20,40,60,0.28)'; c.fillRect(-L + 2, -W + 3, L + 6, W * 2);
  c.fillStyle = stone ? '#b9b4a8' : '#a9784a'; c.strokeStyle = OUT; c.lineWidth = contrast ? 2.4 : 1.6;
  c.beginPath(); c.rect(-L, -W, L + 4, W * 2); c.fill(); c.stroke();
  c.strokeStyle = stone ? 'rgba(90,86,78,0.6)' : 'rgba(70,46,26,0.65)'; c.lineWidth = 1;
  for (let x = -L + 6; x < 3; x += 6) { c.beginPath(); c.moveTo(x, -W); c.lineTo(x, W); c.stroke(); }
  c.fillStyle = stone ? '#8d897f' : '#5d4630'; c.strokeStyle = OUT; c.lineWidth = 1.2;
  for (const [x, y] of [[-L, -W], [-L, W], [-L / 2, -W], [-L / 2, W]]) { c.beginPath(); c.arc(x, y, 2.6, 0, TAU); c.fill(); c.stroke(); }
  c.restore();
}

/**
 * Roads that cannot avoid a painted boulder, bush, tree, wall or vine row pass behind it: the painting is drawn again over
 * the road wherever the ground mask says "not meadow" within the road's reach. Skipped at the bridge, the gate and the
 * right edge, and never run in high contrast.
 */
export function hideRoadsBehind(c: Ctx, map: BuiltMap, bg: HTMLImageElement | HTMLCanvasElement) {
  const era = map.era, cw = WORLD_W / MASK_W, chh = WORLD_H / MASK_H;
  const hit = new Set<number>();
  let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  for (const r of map.built) for (const run of roadRuns(r, 6)) for (const p of run) {
    const ci = Math.floor(p.x / cw), cj = Math.floor(p.y / chh);
    for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) {
      const I = ci + di, J = cj + dj;
      if (I < 0 || J < 0 || I >= MASK_W || J >= MASK_H) continue;
      const cx = (I + 0.5) * cw, cy = (J + 0.5) * chh;
      if (Math.hypot(cx - p.x, cy - p.y) > 22 || hit.has(J * MASK_W + I)) continue;
      if ((cx > 1040 && cy > 470 && cy < 640) || (cx > 1380 && cy > 380 && cy < 640) || cx > 1560) continue; // the painted bridge, its dirt approach and the gate
      if (isOpenGround(era, cx, cy) || isWater(era, cx, cy)) continue;
      hit.add(J * MASK_W + I);
      x0 = Math.min(x0, I); y0 = Math.min(y0, J); x1 = Math.max(x1, I); y1 = Math.max(y1, J);
    }
  }
  if (!hit.size || !bg.width) return;
  const k = Math.min(2.5, Math.max(1, c.getTransform().a)), bx = x0 * cw, by = y0 * chh, bw = (x1 - x0 + 1) * cw, bh = (y1 - y0 + 1) * chh;
  const m = document.createElement('canvas'); m.width = x1 - x0 + 1; m.height = y1 - y0 + 1;
  const mc = m.getContext('2d')!; mc.fillStyle = '#fff';
  for (const id of hit) mc.fillRect((id % MASK_W) - x0, ((id / MASK_W) | 0) - y0, 1, 1);
  const occ = document.createElement('canvas'); occ.width = Math.ceil(bw * k); occ.height = Math.ceil(bh * k);
  const oc = occ.getContext('2d')!;
  oc.imageSmoothingEnabled = true; oc.imageSmoothingQuality = 'high';
  oc.drawImage(m, 0, 0, occ.width, occ.height);
  oc.globalCompositeOperation = 'source-in';
  const sx = bg.width / WORLD_W, sy = bg.height / WORLD_H;
  oc.drawImage(bg, bx * sx, by * sy, bw * sx, bh * sy, 0, 0, occ.width, occ.height);
  c.drawImage(occ, bx, by, bw, bh);
}

// ── build pads ───────────────────────────────────────────────────────────────
const padCache = new Map<string, HTMLCanvasElement>();
const PW = 33, PH = 20; // pad half-size drawn inside (units)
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
  c.fillStyle = 'rgba(40,26,50,0.28)'; c.beginPath(); c.ellipse(0, 4.5, rx + 3, ry + 2.5, 0, 0, TAU); c.fill();
  // the plot is a low raised slab: its side shows below the top face, darker, with a lit lip
  const side = PAD_SIDE[era] || '#7a6a58';
  c.fillStyle = side; c.beginPath(); c.ellipse(0, 3, rx, ry, 0, 0, Math.PI); c.lineTo(-rx, 0); c.ellipse(0, 0, rx, ry, 0, Math.PI, 0, true); c.closePath(); c.fill();
  c.strokeStyle = 'rgba(40,26,50,0.45)'; c.lineWidth = 1; c.beginPath(); c.ellipse(0, 3, rx, ry, 0, 0, Math.PI); c.stroke();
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
  // soft top-left highlight, a lit back rim and a faint shade on the near half so the face reads as gently domed
  c.fillStyle = 'rgba(255,255,240,0.16)'; c.beginPath(); c.ellipse(-6, -4, rx * 0.55, ry * 0.45, 0, 0, TAU); c.fill();
  c.strokeStyle = 'rgba(255,252,235,0.55)'; c.lineWidth = 1.2; c.beginPath(); c.ellipse(0, 0, rx - 1.5, ry - 1, 0, Math.PI * 1.08, Math.PI * 1.92); c.stroke();
  c.fillStyle = 'rgba(40,26,50,0.08)'; c.beginPath(); c.ellipse(0, 0, rx, ry, 0, Math.PI * 0.05, Math.PI * 0.95); c.ellipse(0, 2, rx * 0.8, ry * 0.55, 0, Math.PI * 0.95, Math.PI * 0.05, true); c.closePath(); c.fill();
}
/** The colour of each era's plot side (the slab's edge below its top face). */
const PAD_SIDE: Partial<Record<EraId, string>> = {
  stone: '#8c6a3d', bronze: '#8f5a34', ancient: '#9a958a', norse: '#6b4a2c', middle: '#6e665b', renaissance: '#a8916e',
  sail: '#6b4a2c', steam: '#4a4440', jazz: '#2a7d72', modern: '#4a4f57', future: '#7fb9c4',
};

/**
 * Baked into the static layer once per map: soft sunlight from the upper left, a cool shade toward the lower right and
 * a gentle darkening at the painting's far edges, so the scene has one consistent light. Night maps get a deeper dusk.
 */
export function paintLight(c: Ctx, night: boolean) {
  c.save();
  c.beginPath(); c.rect(0, 0, WORLD_W, WORLD_H); c.clip();
  c.globalCompositeOperation = 'soft-light';
  const sun = c.createRadialGradient(WORLD_W * 0.22, -WORLD_H * 0.1, 60, WORLD_W * 0.3, WORLD_H * 0.15, WORLD_W * 0.85);
  sun.addColorStop(0, night ? 'rgba(170,190,255,0.35)' : 'rgba(255,236,170,0.55)'); sun.addColorStop(0.55, 'rgba(255,230,180,0.12)'); sun.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = sun; c.fillRect(0, 0, WORLD_W, WORLD_H);
  const shade = c.createLinearGradient(WORLD_W * 0.35, WORLD_H * 0.3, WORLD_W, WORLD_H);
  shade.addColorStop(0, 'rgba(40,30,90,0)'); shade.addColorStop(1, night ? 'rgba(30,24,80,0.55)' : 'rgba(50,40,110,0.32)');
  c.fillStyle = shade; c.fillRect(0, 0, WORLD_W, WORLD_H);
  c.globalCompositeOperation = 'source-over';
  const edge = c.createRadialGradient(WORLD_W / 2, WORLD_H / 2, WORLD_H * 0.55, WORLD_W / 2, WORLD_H / 2, WORLD_W * 0.62);
  edge.addColorStop(0, 'rgba(30,20,40,0)'); edge.addColorStop(1, night ? 'rgba(20,14,40,0.32)' : 'rgba(30,20,40,0.16)');
  c.fillStyle = edge; c.fillRect(0, 0, WORLD_W, WORLD_H);
  c.restore();
}

// ── era landmark on the river islet ─────────────────────────────────────────
/**
 * Every era's painting keeps the Stone Age standing stone on the little river islet (upper left). From the Middle Ages
 * on it is built over, baked into the static layer once: a tower in the era's style stands on the islet and fully
 * covers the old stone (a lighthouse for the age of sail, a clock tower for steam, a radio mast, a glowing pylon...).
 */
export function paintLandmark(c: Ctx, era: EraId) {
  const L = LANDMARK[era]; if (!L) return;
  // the stone spans about x 425..502, y 92..216 in world units; the body covers it with a margin
  const cx = 464, by = 219, ty = 90, bw = 47, tw = L.taper;
  c.save();
  c.lineJoin = 'round'; c.lineCap = 'round';
  // a footing on the islet and its shadow
  c.fillStyle = 'rgba(30,24,40,0.28)'; c.beginPath(); c.ellipse(cx + 6, by + 3, bw + 16, 9, 0, 0, TAU); c.fill();
  c.fillStyle = L.base; c.strokeStyle = OUT; c.lineWidth = 2.4;
  c.beginPath(); c.moveTo(cx - bw - 6, by + 2); c.lineTo(cx - bw - 6, by - 8); c.lineTo(cx + bw + 6, by - 8); c.lineTo(cx + bw + 6, by + 2); c.closePath(); c.fill(); c.stroke();
  // the body: a tapered shaft, lit from the left, shaded on the right
  const body = () => { c.beginPath(); c.moveTo(cx - bw, by - 8); c.lineTo(cx - tw, ty); c.lineTo(cx + tw, ty); c.lineTo(cx + bw, by - 8); c.closePath(); };
  body(); c.fillStyle = L.body; c.fill();
  c.save(); body(); c.clip();
  c.fillStyle = L.dark; c.beginPath(); c.moveTo(cx + bw * 0.35, by - 8); c.lineTo(cx + tw * 0.35, ty); c.lineTo(cx + tw + 2, ty); c.lineTo(cx + bw + 2, by - 8); c.closePath(); c.fill();
  c.fillStyle = 'rgba(255,255,255,0.22)'; c.beginPath(); c.moveTo(cx - bw + 4, by - 8); c.lineTo(cx - tw + 3, ty); c.lineTo(cx - tw + 9, ty); c.lineTo(cx - bw + 12, by - 8); c.closePath(); c.fill();
  L.detail(c, cx, by - 8, ty, bw, tw);
  c.restore();
  body(); c.strokeStyle = OUT; c.lineWidth = 2.6; c.stroke();
  L.top(c, cx, ty, tw);
  c.restore();
}
interface Landmark { body: string; dark: string; base: string; taper: number; detail: (c: Ctx, cx: number, by: number, ty: number, bw: number, tw: number) => void; top: (c: Ctx, cx: number, ty: number, tw: number) => void }
const at = (by: number, ty: number, f: number) => by + (ty - by) * f;
const half = (bw: number, tw: number, f: number) => bw + (tw - bw) * f;
function bands(c: Ctx, cx: number, by: number, ty: number, bw: number, tw: number, fs: number[], col: string, h: number) {
  c.fillStyle = col;
  for (const f of fs) { const y = at(by, ty, f), w = half(bw, tw, f) + 2; c.fillRect(cx - w, y - h / 2, w * 2, h); }
}
function windows(c: Ctx, cx: number, by: number, ty: number, fs: number[], col: string, w = 9, h = 13) {
  for (const f of fs) { const y = at(by, ty, f); c.fillStyle = col; c.beginPath(); c.roundRect(cx - w / 2, y - h / 2, w, h, [w / 2, w / 2, 1, 1]); c.fill(); c.strokeStyle = OUT; c.lineWidth = 1.4; c.stroke(); }
}
function outlineFill(c: Ctx, fill: string, lw = 2.2) { c.fillStyle = fill; c.fill(); c.strokeStyle = OUT; c.lineWidth = lw; c.stroke(); }
const LANDMARK: Partial<Record<EraId, Landmark>> = {
  ancient: { // a sandstone obelisk with a gilded tip and carved marks
    body: '#e6cc96', dark: '#bf9e64', base: '#9a958a', taper: 30,
    detail: (c, cx, by, ty) => {
      c.strokeStyle = 'rgba(120,84,40,0.6)'; c.lineWidth = 1.6;
      for (let i = 0; i < 6; i++) { const y = at(by, ty, 0.14 + i * 0.13); c.beginPath(); if (i % 3 === 0) c.arc(cx, y, 4, 0, TAU); else if (i % 3 === 1) { c.moveTo(cx - 6, y); c.lineTo(cx + 6, y); c.moveTo(cx, y - 5); c.lineTo(cx, y + 5); } else { c.moveTo(cx - 5, y + 4); c.lineTo(cx, y - 4); c.lineTo(cx + 5, y + 4); } c.stroke(); }
    },
    top: (c, cx, ty, tw) => {
      c.beginPath(); c.moveTo(cx - tw, ty); c.lineTo(cx, ty - 34); c.lineTo(cx + tw, ty); c.closePath(); outlineFill(c, '#f2c94c');
      c.fillStyle = 'rgba(255,255,255,0.4)'; c.beginPath(); c.moveTo(cx - tw + 6, ty - 2); c.lineTo(cx - 2, ty - 30); c.lineTo(cx - 4, ty - 2); c.closePath(); c.fill();
    },
  },
  middle: { // a keep tower with battlements and a pennant
    body: '#bdb29c', dark: '#8e8473', base: '#8e8473', taper: 40,
    detail: (c, cx, by, ty, bw, tw) => {
      c.strokeStyle = 'rgba(80,70,60,0.45)'; c.lineWidth = 1.2;
      for (let i = 1; i < 9; i++) { const f = i / 9, y = at(by, ty, f), w = half(bw, tw, f); c.beginPath(); c.moveTo(cx - w, y); c.lineTo(cx + w, y); c.stroke(); for (let x = -w + ((i % 2) * 9); x < w; x += 18) { c.beginPath(); c.moveTo(cx + x, y); c.lineTo(cx + x, y + (by - ty) / 9); c.stroke(); } }
      windows(c, cx, by, ty, [0.35, 0.72], '#3a2c3c', 8, 14);
    },
    top: (c, cx, ty, tw) => {
      c.beginPath(); const w = tw + 6; c.moveTo(cx - w, ty + 4); c.lineTo(cx - w, ty - 12);
      for (let i = 0; i < 5; i++) { const x0 = cx - w + (i * 2 * w) / 5, x1 = x0 + w / 5; c.lineTo(x0, ty - 12); c.lineTo(x0, ty - 20); c.lineTo(x1, ty - 20); c.lineTo(x1, ty - 12); }
      c.lineTo(cx + w, ty - 12); c.lineTo(cx + w, ty + 4); c.closePath(); outlineFill(c, '#c9bea8');
      c.strokeStyle = OUT; c.lineWidth = 2.2; c.beginPath(); c.moveTo(cx, ty - 20); c.lineTo(cx, ty - 50); c.stroke();
      c.beginPath(); c.moveTo(cx, ty - 50); c.lineTo(cx + 24, ty - 44); c.lineTo(cx, ty - 37); c.closePath(); outlineFill(c, '#c2372f', 1.6);
    },
  },
  renaissance: { // a marble campanile with a terracotta band and a dome
    body: '#efe6d6', dark: '#cbbd9f', base: '#a8916e', taper: 36,
    detail: (c, cx, by, ty, bw, tw) => {
      bands(c, cx, by, ty, bw, tw, [0.3, 0.64], '#c86a42', 5);
      c.strokeStyle = 'rgba(150,130,100,0.5)'; c.lineWidth = 1.2; for (const dx of [-24, -12, 12, 24]) { c.beginPath(); c.moveTo(cx + dx * 1.1, by); c.lineTo(cx + dx * 0.85, ty); c.stroke(); }
      windows(c, cx, by, ty, [0.48, 0.83], '#4a3a52', 10, 15);
    },
    top: (c, cx, ty, tw) => {
      c.beginPath(); c.rect(cx - tw - 4, ty - 6, (tw + 4) * 2, 8); outlineFill(c, '#e6dccb');
      c.beginPath(); c.ellipse(cx, ty - 6, tw - 4, tw - 6, 0, Math.PI, 0); c.closePath(); outlineFill(c, '#c86a42');
      c.fillStyle = 'rgba(255,255,255,0.35)'; c.beginPath(); c.ellipse(cx - 10, ty - 18, 6, 9, -0.4, 0, TAU); c.fill();
      c.beginPath(); c.arc(cx, ty - tw - 2, 5, 0, TAU); outlineFill(c, '#e6c25a', 1.6);
    },
  },
  sail: { // a lighthouse: white and red bands, a gallery and a lit lantern
    body: '#f4f0e6', dark: '#cfc6b4', base: '#8a7a68', taper: 32,
    detail: (c, cx, by, ty, bw, tw) => {
      c.fillStyle = '#c8432e';
      for (const [f0, f1] of [[0.18, 0.38], [0.58, 0.78]]) { const y0 = at(by, ty, f0), y1 = at(by, ty, f1); c.fillRect(cx - bw - 2, y1, (bw + 2) * 2, y0 - y1); }
      void tw; windows(c, cx, by, ty, [0.48, 0.88], '#3a4a62', 8, 12);
    },
    top: (c, cx, ty, tw) => {
      c.beginPath(); c.rect(cx - tw - 8, ty - 6, (tw + 8) * 2, 7); outlineFill(c, '#3b3f47');
      c.beginPath(); c.rect(cx - 18, ty - 32, 36, 26); outlineFill(c, '#fff1a8');
      c.drawImage(glowSprite('rgb(255,230,140)'), cx - 40, ty - 58, 80, 80);
      c.strokeStyle = OUT; c.lineWidth = 1.4; c.beginPath(); c.moveTo(cx - 6, ty - 32); c.lineTo(cx - 6, ty - 6); c.moveTo(cx + 6, ty - 32); c.lineTo(cx + 6, ty - 6); c.stroke();
      c.beginPath(); c.moveTo(cx - 24, ty - 32); c.lineTo(cx, ty - 54); c.lineTo(cx + 24, ty - 32); c.closePath(); outlineFill(c, '#c8432e');
      c.beginPath(); c.arc(cx, ty - 56, 3.5, 0, TAU); outlineFill(c, '#3b3f47', 1.2);
    },
  },
  steam: { // a brick clock tower with a slate spire
    body: '#b0603f', dark: '#86452c', base: '#5b524a', taper: 38,
    detail: (c, cx, by, ty, bw, tw) => {
      c.strokeStyle = 'rgba(60,24,16,0.4)'; c.lineWidth = 1;
      for (let i = 1; i < 14; i++) { const f = i / 14, y = at(by, ty, f), w = half(bw, tw, f); c.beginPath(); c.moveTo(cx - w, y); c.lineTo(cx + w, y); c.stroke(); }
      bands(c, cx, by, ty, bw, tw, [0.5], '#d9c7a0', 5);
      windows(c, cx, by, ty, [0.25], '#2e2a33', 10, 18);
      const y = at(by, ty, 0.8); c.beginPath(); c.arc(cx, y, 15, 0, TAU); outlineFill(c, '#f4ecd8', 2);
      c.strokeStyle = OUT; c.lineWidth = 2; c.beginPath(); c.moveTo(cx, y); c.lineTo(cx, y - 10); c.moveTo(cx, y); c.lineTo(cx + 7, y + 3); c.stroke();
    },
    top: (c, cx, ty, tw) => {
      c.beginPath(); c.rect(cx - tw - 5, ty - 6, (tw + 5) * 2, 8); outlineFill(c, '#d9c7a0');
      c.beginPath(); c.moveTo(cx - tw - 2, ty - 6); c.lineTo(cx, ty - 58); c.lineTo(cx + tw + 2, ty - 6); c.closePath(); outlineFill(c, '#4f5866');
      c.fillStyle = 'rgba(255,255,255,0.18)'; c.beginPath(); c.moveTo(cx - tw + 6, ty - 8); c.lineTo(cx - 2, ty - 52); c.lineTo(cx - 8, ty - 8); c.closePath(); c.fill();
      c.strokeStyle = OUT; c.lineWidth = 2; c.beginPath(); c.moveTo(cx, ty - 58); c.lineTo(cx, ty - 72); c.stroke();
    },
  },
  jazz: { // an art-deco spire: stepped cream tower with gold fins
    body: '#ece0c4', dark: '#c9b78f', base: '#2a7d72', taper: 30,
    detail: (c, cx, by, ty, bw, tw) => {
      c.strokeStyle = '#d9b25a'; c.lineWidth = 3; for (const dx of [-0.55, 0, 0.55]) { c.beginPath(); c.moveTo(cx + dx * bw, by); c.lineTo(cx + dx * tw, ty); c.stroke(); }
      bands(c, cx, by, ty, bw, tw, [0.12, 0.88], '#2a9d8f', 6);
      windows(c, cx, by, ty, [0.4, 0.65], '#36404f', 7, 14);
    },
    top: (c, cx, ty, tw) => {
      for (let i = 0; i < 3; i++) { const w = tw - 4 - i * 8, y = ty - i * 11; c.beginPath(); c.rect(cx - w, y - 11, w * 2, 11); outlineFill(c, i % 2 ? '#d9b25a' : '#ece0c4'); }
      c.beginPath(); c.moveTo(cx - 6, ty - 33); c.lineTo(cx, ty - 62); c.lineTo(cx + 6, ty - 33); c.closePath(); outlineFill(c, '#d9b25a');
    },
  },
  modern: { // a concrete radio tower with a striped mast
    body: '#cdcac2', dark: '#a3a198', base: '#62676f', taper: 26,
    detail: (c, cx, by, ty, bw, tw) => {
      c.fillStyle = '#5c7fa3'; for (const f of [0.2, 0.42, 0.64]) { const y = at(by, ty, f), w = half(bw, tw, f) - 8; c.fillRect(cx - w, y - 5, w * 2, 9); }
      bands(c, cx, by, ty, bw, tw, [0.86], '#62676f', 5);
    },
    top: (c, cx, ty, tw) => {
      c.beginPath(); c.ellipse(cx, ty - 4, tw + 12, 8, 0, 0, TAU); outlineFill(c, '#e6e4de');
      for (let i = 0; i < 5; i++) { c.beginPath(); c.rect(cx - 3.5, ty - 12 - (i + 1) * 12, 7, 12); outlineFill(c, i % 2 ? '#f4f1ea' : '#d6402f', 1.4); }
      c.beginPath(); c.arc(cx, ty - 76, 4, 0, TAU); outlineFill(c, '#ff5a4a', 1.2);
      c.drawImage(glowSprite('rgb(255,90,74)'), cx - 12, ty - 88, 24, 24);
    },
  },
  future: { // a white pylon ringed in light, an orb floating above it
    body: '#eef4f5', dark: '#bfd2d6', base: '#7fb9c4', taper: 24,
    detail: (c, cx, by, ty, bw, tw) => {
      bands(c, cx, by, ty, bw, tw, [0.22, 0.5, 0.78], '#5fd8e6', 4);
      c.fillStyle = 'rgba(95,216,230,0.28)'; c.beginPath(); c.moveTo(cx - 5, by); c.lineTo(cx - 3, ty); c.lineTo(cx + 3, ty); c.lineTo(cx + 5, by); c.closePath(); c.fill();
    },
    top: (c, cx, ty, tw) => {
      c.beginPath(); c.ellipse(cx, ty, tw + 6, 7, 0, 0, TAU); outlineFill(c, '#dfeef0');
      c.drawImage(glowSprite('rgb(110,226,240)'), cx - 36, ty - 64, 72, 72);
      c.beginPath(); c.arc(cx, ty - 28, 10, 0, TAU); outlineFill(c, '#bff4fa', 1.6);
      c.fillStyle = '#ffffff'; c.beginPath(); c.arc(cx - 3, ty - 31, 3, 0, TAU); c.fill();
    },
  },
};

// ── ambient life ─────────────────────────────────────────────────────────────
interface Tuft { x: number; y: number; h: number; p: number; f: string }
interface Glint { x: number; y: number; p: number; foam: boolean }
interface River { pts: { x: number; y: number }[]; len: number[]; total: number }
/** Maps whose rule makes them evening or night scenes: fireflies and lanterns come out. */
const NIGHT_RULES = new Set(['festival', 'float', 'fleet', 'blackout', 'outage']);
/** Colours of the leaves or petals blowing across each era. */
const LEAF: Record<EraId, string[]> = {
  stone: ['#9bbf4a', '#d9b84a'], bronze: ['#c9a44a', '#9bbf4a'], ancient: ['#a8c86a', '#f2f0e6'], norse: ['#d98a3a', '#c9a44a'],
  middle: ['#9bbf4a', '#d98a3a'], renaissance: ['#f2a2c0', '#f7d6e0'], sail: ['#f4f1ea', '#cfe6f2'], steam: ['#8a8680', '#6b6762'],
  jazz: ['#e8b04a', '#d96a3a'], modern: ['#9bbf4a', '#e8d04a'], future: ['#7ee8f2', '#ffffff'],
};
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
  /** Night or festival-evening map (fireflies, lanterns, dusk edges). */
  night = false;
  private era: EraId = 'stone';
  private festival = false;
  private rivers: River[] = [];
  private flies: { x: number; y: number; p: number }[] = [];
  /** Colour of chimney smoke (soot-grey in the Steam Age). */
  smokeCol = 'rgba(238,236,232,0.55)';

  setup(era: EraId, map: BuiltMap | null) {
    const key = era + (map ? map.id : '-');
    if (key === this.key) return;
    this.key = key;
    this.era = era;
    this.night = !!map && NIGHT_RULES.has(String(map.rule || ''));
    this.festival = !!map && (map.rule === 'festival' || map.rule === 'float');
    this.smokeCol = era === 'steam' ? 'rgba(150,146,142,0.6)' : 'rgba(238,236,232,0.55)';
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
    else { // the home valley: meadow tufts scattered over open ground
      const flowers = ['#f6c12e', '#f4f1ea', '#e8735a', '#b58ad9', '#f2a2c0'];
      for (let i = 0; i < 900 && this.tufts.length < 110; i++) {
        const x = 60 + R() * (WORLD_W - 120), y = 250 + R() * (WORLD_H - 300);
        if (!isOpenGround(era, x, y)) continue;
        this.tufts.push({ x, y, h: 5 + R() * 4, p: R() * TAU, f: R() < 0.35 ? flowers[(R() * flowers.length) | 0] : '' });
      }
    }
    this.smokePts = SMOKE[era] || [];
    // river centre lines (for boats on the home valley): the middle of the widest wet run on each mask row, chained
    // where consecutive rows line up, lightly smoothed
    this.rivers = [];
    if (!map) {
      // scan rows (good for rivers running up and down) and columns (left and right); keep the two longest paths
      const cell = WORLD_W / MASK_W, found: River[] = [];
      for (const byRow of [true, false]) {
        const N = byRow ? MASK_H : MASK_W, M = byRow ? MASK_W : MASK_H;
        let chain: { x: number; y: number }[] = [];
        const flush = () => {
          if (chain.length > 14) {
            const ch = chain, pts = ch.map((_, i) => { let sx = 0, sy = 0, n = 0; for (let j = Math.max(0, i - 3); j <= Math.min(ch.length - 1, i + 3); j++) { sx += ch[j].x; sy += ch[j].y; n++; } return { x: sx / n, y: sy / n }; }).slice(2, -2);
            const len = [0]; for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
            if (len[len.length - 1] > 200) found.push({ pts, len, total: len[len.length - 1] });
          }
          chain = [];
        };
        for (let i = 2; i < N - 3; i++) {
          let best = 0, bm = -1, run = 0;
          for (let j = 0; j <= M; j++) { const w = j < M && (byRow ? wet(j, i) : wet(i, j)); if (w) run++; else { if (run > best) { best = run; bm = j - run / 2; } run = 0; } }
          const p = byRow ? { x: bm * cell, y: (i + 0.5) * cell } : { x: (i + 0.5) * cell, y: bm * cell };
          const last = chain[chain.length - 1];
          if (best >= 5 && best <= 26 && (!last || Math.hypot(p.x - last.x, p.y - last.y) < cell * 6)) chain.push(p);
          else { flush(); if (best >= 5 && best <= 26) chain.push(p); }
        }
        flush();
      }
      found.sort((p, q) => q.total - p.total);
      for (const r of found) {
        if (this.rivers.length >= 2) break;
        // skip a path that mostly retraces one already chosen
        const near = r.pts.filter((p) => this.rivers.some((o) => o.pts.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 40))).length;
        if (near < r.pts.length * 0.4) this.rivers.push(r);
      }
    }
    // fireflies drift over the meadows on night maps
    this.flies = [];
    if (this.night) for (let i = 0; i < 400 && this.flies.length < 22; i++) {
      const x = R() * WORLD_W, y = 200 + R() * (WORLD_H - 240);
      if (isOpenGround(era, x, y) && (!map || !map.built.some((o) => nearestOn(o, x, y).d < 30))) this.flies.push({ x, y, p: R() * TAU });
    }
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
      if (!still && a > 0.85) { c.globalAlpha = (a - 0.85) * 6.6; c.fillStyle = '#ffffff'; sparkle(c, g.x + dx * 0.5, g.y - 3 + dx * 0.25, 2 + (a - 0.85) * 22, t * 0.6 + g.p); c.fill(); }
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
    const k = Math.max(1, Math.min(1.9, view.w / 1000)); // extras stay readable when zoomed out on a phone
    this.leaves(c, t, view, k);
    this.flocks(c, t, view, k);
    this.eraSky(c, t, view, k);
    if (this.night) this.nightLife(c, t, view, k);
  }

  /** Two small flocks in loose V formation crossing the view, wings flapping out of step (gulls in the Age of Sail). */
  private flocks(c: Ctx, t: number, view: { x: number; y: number; w: number; h: number }, k: number) {
    const gull = this.era === 'sail' || this.era === 'norse';
    c.lineWidth = 1.8 * k; c.lineCap = 'round'; c.lineJoin = 'round';
    for (let f = 0; f < 2; f++) {
      const span = view.w + 500, dir = f ? -1 : 1;
      const u = ((t * (26 + f * 7) + f * 900) % span);
      const cx = dir > 0 ? view.x - 250 + u : view.x + view.w + 250 - u, cy = view.y + view.h * (0.12 + f * 0.13) + Math.sin(t * 0.3 + f * 2) * 18;
      c.strokeStyle = gull ? 'rgba(250,250,246,0.92)' : 'rgba(54,36,62,0.72)';
      c.beginPath();
      for (let i = 0; i < 5; i++) {
        const row = Math.ceil(i / 2), side = i === 0 ? 0 : i % 2 ? 1 : -1;
        const x = cx - dir * row * 15 * k + Math.sin(t * 1.3 + i) * 2, y = cy + side * row * 9 * k + Math.cos(t * 1.1 + i * 2) * 2;
        const fl = Math.sin(t * 8.5 + i * 1.9 + f) * 4.5 * k, s = 7 * k;
        c.moveTo(x - s, y - fl); c.quadraticCurveTo(x - s * 0.4, y - 2.6 * k, x, y); c.quadraticCurveTo(x + s * 0.4, y - 2.6 * k, x + s, y - fl);
      }
      c.stroke();
    }
  }
  /** Leaves (petals in the Renaissance, soot in the Steam Age, motes in the Future) tumbling on the breeze. */
  private leaves(c: Ctx, t: number, view: { x: number; y: number; w: number; h: number }, k: number) {
    const cols = LEAF[this.era];
    for (let i = 0; i < 7; i++) {
      const sp = 30 + (i % 3) * 9, span = view.w + 120;
      const x = view.x - 60 + ((t * sp + i * 337) % span), y = view.y + ((i * 173 + t * (14 + i * 2)) % (view.h + 60)) - 30 + Math.sin(t * 1.4 + i) * 16;
      const rot = t * (1.6 + i * 0.3) + i, w = Math.cos(t * 3 + i) * 3.4 * k;
      c.fillStyle = cols[i % cols.length]; c.globalAlpha = 0.85;
      if (this.era === 'future') { c.globalAlpha = 0.5 + 0.4 * Math.sin(t * 4 + i); c.beginPath(); c.arc(x, y, 1.6 * k, 0, TAU); c.fill(); continue; }
      c.save(); c.translate(x, y); c.rotate(rot); c.beginPath(); c.ellipse(0, 0, Math.abs(w) + 0.6, 2 * k, 0, 0, TAU); c.fill(); c.restore();
    }
    c.globalAlpha = 1;
  }
  /** Era touches overhead: an airship (Jazz Age), a jet with a contrail (Modern), drones (Future), kites on festival maps. */
  private eraSky(c: Ctx, t: number, view: { x: number; y: number; w: number; h: number }, k: number) {
    if (this.era === 'jazz') {
      const span = view.w + 600, x = view.x - 300 + ((t * 11 + span * 0.42) % span), y = view.y + view.h * 0.16 + Math.sin(t * 0.4) * 6;
      c.fillStyle = 'rgba(20,20,40,0.08)'; c.beginPath(); c.ellipse(x, y + view.h * 0.45, 70 * k, 14 * k, 0, 0, TAU); c.fill();
      c.save(); c.translate(x, y); c.scale(k * 1.3, k * 1.3);
      c.fillStyle = '#c9ced6'; c.strokeStyle = OUT; c.lineWidth = 1.6; c.beginPath(); c.ellipse(0, 0, 46, 14, 0, 0, TAU); c.fill(); c.stroke();
      c.fillStyle = 'rgba(255,255,255,0.55)'; c.beginPath(); c.ellipse(-6, -6, 32, 4, 0, 0, TAU); c.fill();
      c.strokeStyle = 'rgba(80,90,110,0.45)'; c.lineWidth = 1; for (const q of [-24, -8, 8, 24]) { c.beginPath(); c.moveTo(q, -13); c.quadraticCurveTo(q + 2, 0, q, 13); c.stroke(); }
      c.fillStyle = '#c2372f'; c.fillRect(-40, -1.5, 80, 3);
      c.fillStyle = '#a8aeb6'; c.strokeStyle = OUT; c.lineWidth = 1.2; c.beginPath(); c.moveTo(-40, -4); c.lineTo(-54, -14); c.lineTo(-50, 0); c.lineTo(-54, 14); c.lineTo(-40, 4); c.closePath(); c.fill(); c.stroke();
      c.fillStyle = '#3f5a4a'; c.beginPath(); c.roundRect(-10, 13, 20, 6, 2); c.fill(); c.stroke();
      c.fillStyle = '#ffe08a'; for (let i = 0; i < 3; i++) c.fillRect(-7 + i * 5.5, 15, 3, 2);
      const pr = Math.sin(t * 40) * 3; c.strokeStyle = 'rgba(40,40,50,0.7)'; c.beginPath(); c.moveTo(12, 16 - pr); c.lineTo(12, 16 + pr); c.stroke();
      c.restore();
    } else if (this.era === 'modern') {
      const period = 34, u = (t % period) / period; if (u < 0.5) {
        const q = u / 0.5, x = view.x - 80 + q * (view.w + 160), y = view.y + view.h * 0.1 + q * view.h * 0.05;
        c.strokeStyle = 'rgba(255,255,255,0.55)'; c.lineWidth = 3 * k; c.lineCap = 'round'; c.beginPath(); c.moveTo(Math.max(view.x - 80, x - 260 * k), y - 12 * k); c.lineTo(x - 12 * k, y - 0.6 * k); c.stroke();
        c.save(); c.translate(x, y); c.scale(k, k); c.fillStyle = '#f4f6f8'; c.strokeStyle = OUT; c.lineWidth = 1;
        c.beginPath(); c.ellipse(0, 0, 11, 2.4, 0.05, 0, TAU); c.fill(); c.stroke();
        c.beginPath(); c.moveTo(-2, 0); c.lineTo(-7, 6); c.lineTo(-4, 6); c.lineTo(3, 0); c.closePath(); c.fill(); c.stroke();
        c.beginPath(); c.moveTo(-9, -1); c.lineTo(-12, -6); c.lineTo(-10, -6); c.lineTo(-6, -1); c.closePath(); c.fill(); c.stroke();
        c.restore();
      }
    } else if (this.era === 'future') {
      for (let i = 0; i < 3; i++) {
        const x = view.x + view.w * (0.2 + 0.3 * i) + Math.sin(t * (0.31 + i * 0.07) + i * 2) * view.w * 0.16, y = view.y + view.h * (0.18 + 0.08 * i) + Math.sin(t * (0.53 + i * 0.1) + i) * 26;
        c.save(); c.translate(x, y); c.scale(k * 1.8, k * 1.8); c.rotate(Math.sin(t * 0.9 + i) * 0.12);
        c.fillStyle = 'rgba(20,30,50,0.10)'; c.beginPath(); c.ellipse(0, 60, 12, 3, 0, 0, TAU); c.fill();
        c.strokeStyle = OUT; c.lineWidth = 1.6; c.beginPath(); c.moveTo(-11, 0); c.lineTo(11, 0); c.stroke();
        c.fillStyle = '#e6eef0'; c.beginPath(); c.roundRect(-5, -3, 10, 6, 2.5); c.fill(); c.stroke();
        c.fillStyle = 'rgba(200,240,250,0.55)'; for (const sx of [-11, 11]) { c.beginPath(); c.ellipse(sx, -1.5, 5.5 * Math.abs(Math.sin(t * 50 + sx)), 1.2, 0, 0, TAU); c.fill(); }
        c.fillStyle = Math.sin(t * 5 + i * 2) > 0.4 ? '#ff5a4a' : '#7ee8f2'; c.beginPath(); c.arc(0, 3.4, 1.4, 0, TAU); c.fill();
        c.restore();
      }
    }
    if (this.festival) for (let i = 0; i < 2; i++) { // kites over the festival
      const x = view.x + view.w * (0.3 + i * 0.4) + Math.sin(t * 0.6 + i) * 22, y = view.y + view.h * 0.16 + Math.cos(t * 0.8 + i) * 10;
      c.strokeStyle = 'rgba(255,255,255,0.6)'; c.lineWidth = 1; c.beginPath(); c.moveTo(x, y + 12 * k); c.quadraticCurveTo(x - 20, y + 80, x - 26, y + 150); c.stroke();
      c.fillStyle = ['#c2372f', '#2f5fd0'][i]; c.strokeStyle = OUT; c.beginPath(); c.moveTo(x, y - 12 * k); c.lineTo(x + 9 * k, y); c.lineTo(x, y + 13 * k); c.lineTo(x - 9 * k, y); c.closePath(); c.fill(); c.stroke();
    }
  }
  /** Night maps: fireflies blinking over the grass, and on festival evenings paper lanterns floating up. */
  private nightLife(c: Ctx, t: number, view: { x: number; y: number; w: number; h: number }, k: number) {
    const gold = glowSprite('rgb(255,232,140)');
    for (const f of this.flies) {
      const x = f.x + Math.sin(t * 0.5 + f.p) * 20, y = f.y + Math.sin(t * 0.7 + f.p * 1.3) * 12 - 10;
      const a = Math.max(0, Math.sin(t * 1.7 + f.p * 3));
      if (a < 0.05) continue;
      c.globalAlpha = a * 0.9; c.drawImage(gold, x - 9 * k, y - 9 * k, 18 * k, 18 * k);
      c.fillStyle = '#fffbd0'; c.beginPath(); c.arc(x, y, 1.3 * k, 0, TAU); c.fill();
    }
    if (this.festival) {
      const warm = glowSprite('rgb(255,150,60)');
      for (let i = 0; i < 5; i++) {
        const span = view.h + 120, u = ((t * (9 + i * 2) + i * 140) % span);
        const x = view.x + view.w * (0.12 + i * 0.19) + Math.sin(t * 0.5 + i) * 14, y = view.y + view.h + 40 - u;
        c.globalAlpha = Math.min(1, u / 80, (span - u) / 80) * 0.9;
        c.drawImage(warm, x - 16 * k, y - 18 * k, 32 * k, 32 * k);
        c.fillStyle = '#f08a3a'; c.strokeStyle = 'rgba(90,30,20,0.8)'; c.lineWidth = 0.8;
        c.beginPath(); c.roundRect(x - 3.4 * k, y - 4.5 * k, 6.8 * k, 8 * k, 2 * k); c.fill(); c.stroke();
        c.fillStyle = '#ffe9a0'; c.fillRect(x - 1.6 * k, y - 2.5 * k, 3.2 * k, 4 * k);
      }
    }
    c.globalAlpha = 1;
  }

  /** Home valley: an era boat working up and down each river (longship, gondola, galleon, paddle steamer and so on). */
  boats(c: Ctx, t: number, still: boolean) {
    this.rivers.forEach((rv, i) => {
      const speed = 13 + i * 3, per = rv.total * 2;
      const d = still ? rv.total * 0.4 : (t * speed + i * 517) % per, s = d < rv.total ? d : per - d, dir0 = d < rv.total ? 1 : -1;
      let j = 1; while (j < rv.pts.length - 1 && rv.len[j] < s) j++;
      const a = rv.pts[j - 1], b = rv.pts[j], q = (s - rv.len[j - 1]) / Math.max(1e-3, rv.len[j] - rv.len[j - 1]);
      const x = a.x + (b.x - a.x) * q, y = a.y + (b.y - a.y) * q, dx = (b.x - a.x) * dir0;
      drawBoat(c, this.era, x, y, dx >= 0 ? 1 : -1, t + i * 3, still);
    });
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

/** A small era boat on the river, facing `dir`, waterline at (x, y): hull, rig, crew and a wake. */
function drawBoat(c: Ctx, era: EraId, x: number, y: number, dir: number, t: number, still: boolean) {
  const bob = still ? 0 : Math.sin(t * 2.1) * 1.2, roll = still ? 0 : Math.sin(t * 1.6) * 0.04;
  // wake and ripples
  if (!still) {
    c.strokeStyle = 'rgba(255,255,255,0.7)'; c.lineWidth = 1.5; c.lineCap = 'round';
    for (let i = 0; i < 3; i++) { const u = (t * 0.9 + i / 3) % 1, wx = x - dir * (22 + u * 34), sp = 3 + u * 10; c.globalAlpha = 0.8 * (1 - u); c.beginPath(); c.moveTo(wx, y - sp * 0.5); c.quadraticCurveTo(wx + dir * 5, y, wx, y + sp * 0.5); c.stroke(); }
    c.globalAlpha = 1;
  }
  c.fillStyle = 'rgba(20,40,70,0.25)'; c.beginPath(); c.ellipse(x, y + 1.5, 36, 6, 0, 0, TAU); c.fill();
  c.save(); c.translate(x, y + bob); c.rotate(roll); c.scale(dir * 1.35, 1.35);
  c.strokeStyle = OUT; c.lineWidth = 1.3; c.lineJoin = 'round';
  const hull = (col: string, len: number, h: number, curl: number) => {
    c.fillStyle = col; c.beginPath(); c.moveTo(-len, -h - curl); c.quadraticCurveTo(-len + 4, 2, 0, 2); c.quadraticCurveTo(len - 4, 2, len, -h - curl * 1.2); c.lineTo(len - 6, -h); c.lineTo(-len + 6, -h); c.closePath(); c.fill(); c.stroke();
  };
  const person = (px: number, col: string) => { c.fillStyle = col; c.beginPath(); c.roundRect(px - 2.4, -h0 - 9, 4.8, 8, 2); c.fill(); c.stroke(); c.fillStyle = '#e8b890'; c.beginPath(); c.arc(px, -h0 - 11, 2.4, 0, TAU); c.fill(); c.stroke(); };
  const mast = (h: number) => { c.strokeStyle = '#5d4630'; c.lineWidth = 1.8; c.beginPath(); c.moveTo(0, -4); c.lineTo(0, -h); c.stroke(); c.strokeStyle = OUT; c.lineWidth = 1.3; };
  const squareSail = (h: number, col: string, stripe?: string) => {
    const fill = still ? 0 : Math.sin(t * 1.3) * 1.5;
    c.fillStyle = col; c.beginPath(); c.moveTo(-11, -h + 2); c.quadraticCurveTo(-0 + 4 + fill, -h * 0.6, -11, -10); c.lineTo(11, -10); c.quadraticCurveTo(15 + fill, -h * 0.6, 11, -h + 2); c.closePath(); c.fill();
    if (stripe) { c.save(); c.clip(); c.fillStyle = stripe; for (let i = -10; i < 12; i += 7) c.fillRect(i, -h, 3.5, h); c.restore(); }
    c.stroke();
  };
  let h0 = 5;
  switch (era) {
    case 'stone': h0 = 3; hull('#8a5a32', 20, 3, 1); person(4, '#b9652f'); c.strokeStyle = '#5d4630'; c.lineWidth = 1.4; { const sw = still ? 0 : Math.sin(t * 3) * 4; c.beginPath(); c.moveTo(6, -10); c.lineTo(12 + sw, 4); c.stroke(); } break;
    case 'bronze': h0 = 4; hull('#d9b86a', 22, 4, 6); mast(28); squareSail(28, '#f3ead8'); break;
    case 'ancient': h0 = 5; hull('#8a5a32', 25, 5, 4); c.fillStyle = '#e8d6a0'; c.fillRect(-18, -7, 36, 2); for (let i = 0; i < 5; i++) { const sw = still ? 0 : Math.sin(t * 3 + i * 0.3) * 3; c.strokeStyle = '#5d4630'; c.lineWidth = 1; c.beginPath(); c.moveTo(-14 + i * 7, -3); c.lineTo(-16 + i * 7 + sw, 6); c.stroke(); } c.strokeStyle = OUT; mast(30); squareSail(30, '#c2372f'); break;
    case 'norse': h0 = 5; hull('#9a6a44', 26, 5, 10);
      c.fillStyle = '#c8432e'; c.beginPath(); c.arc(26, -17, 3.4, 0, TAU); c.fill(); c.stroke(); // dragon head
      for (let i = 0; i < 5; i++) { c.fillStyle = i % 2 ? '#d9b25a' : '#c8432e'; c.beginPath(); c.arc(-14 + i * 7, -6, 2.8, 0, TAU); c.fill(); c.stroke(); }
      mast(32); squareSail(32, '#f4f1ea', '#c2372f'); break;
    case 'middle': h0 = 7; hull('#7a5232', 22, 7, 3); c.fillStyle = '#9a6a44'; c.fillRect(-20, -12, 8, 5); c.strokeRect(-20, -12, 8, 5); mast(32); squareSail(30, '#efe6cf'); c.fillStyle = '#2f5fa8'; c.beginPath(); c.moveTo(0, -32); c.lineTo(8, -30); c.lineTo(0, -28); c.fill(); break;
    case 'renaissance': h0 = 3; hull('#22202a', 24, 3, 9); c.fillStyle = '#e6c25a'; c.beginPath(); c.arc(24, -14, 1.8, 0, TAU); c.fill();
      c.fillStyle = '#c2372f'; c.beginPath(); c.roundRect(-6, -9, 10, 6, 2); c.fill(); c.stroke();
      person(-14, '#f4f1ea'); c.fillStyle = '#2f5fd0'; c.fillRect(-16.4, -h0 - 7, 4.8, 1.6);
      { const sw = still ? 0 : Math.sin(t * 1.4) * 0.25; c.save(); c.translate(-12, -h0 - 8); c.rotate(0.5 + sw); c.strokeStyle = '#5d4630'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, 22); c.stroke(); c.restore(); }
      break;
    case 'sail': h0 = 8; hull('#6b4a2c', 28, 8, 4); c.fillStyle = '#d9c9a0'; c.fillRect(-24, -10, 46, 2);
      for (const mx of [-7, 9]) { c.save(); c.translate(mx, 0); mast(40); squareSail(38, '#f7f2e4'); c.restore(); }
      c.fillStyle = '#f7f2e4'; c.beginPath(); c.moveTo(14, -36); c.lineTo(32, -10); c.lineTo(14, -10); c.closePath(); c.fill(); c.stroke();
      c.fillStyle = '#c2372f'; c.beginPath(); c.moveTo(-7, -42); c.lineTo(3, -40); c.lineTo(-7, -38); c.fill(); break;
    case 'steam': h0 = 7; hull('#3a3d43', 26, 7, 2); c.fillStyle = '#f1e6c8'; c.beginPath(); c.roundRect(-16, -16, 26, 9, 2); c.fill(); c.stroke();
      c.fillStyle = '#c2372f'; c.fillRect(-4, -28, 5, 12); c.strokeRect(-4, -28, 5, 12);
      c.fillStyle = '#8a5a32'; c.beginPath(); c.arc(-22, -3, 7, Math.PI, 0); c.fill(); c.stroke();
      if (!still) for (let i = 0; i < 4; i++) { const u = (t * 0.6 + i / 4) % 1; c.fillStyle = `rgba(120,116,112,${0.55 * (1 - u)})`; c.beginPath(); c.arc(-1.5 - u * 18, -32 - u * 26, 3 + u * 7, 0, TAU); c.fill(); }
      break;
    case 'jazz': h0 = 4; hull('#a8683c', 22, 4, 2); c.fillStyle = '#f1e6c8'; c.fillRect(-18, -6, 34, 1.6); c.fillStyle = 'rgba(200,232,240,0.9)'; c.beginPath(); c.moveTo(0, -4); c.lineTo(5, -11); c.lineTo(9, -4); c.fill(); c.stroke(); person(-6, '#c2372f'); break;
    case 'modern': h0 = 4; hull('#f4f6f8', 22, 4, 1); c.fillStyle = '#e0533a'; c.fillRect(-20, -3, 40, 1.8); c.fillStyle = 'rgba(134,192,224,0.9)'; c.beginPath(); c.moveTo(-2, -4); c.lineTo(4, -10); c.lineTo(10, -4); c.fill(); c.stroke(); person(-8, '#2b2f36'); break;
    case 'future': { h0 = 4; c.drawImage(glowSprite('rgb(126,232,242)'), -26, -8, 52, 18); c.fillStyle = '#e6eef0'; c.beginPath(); c.ellipse(0, -4, 20, 5, 0, 0, TAU); c.fill(); c.stroke(); c.fillStyle = 'rgba(126,232,242,0.85)'; c.beginPath(); c.ellipse(2, -8, 8, 4, 0, Math.PI, 0); c.fill(); c.stroke(); break; }
  }
  c.restore();
}
