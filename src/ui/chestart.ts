// River Chest art + opening animation. Self-contained: inline SVG, DOM and one injected <style id="chestart-css">.
// Parts of the chest are separate SVG groups so the latch, catches, hinge/lid, inlaid waves and glow animate independently.
import type { EraId, Tier } from '../types';

export const TIER_COLOR: Record<Tier, string> = { common: '#2bb6b0', rare: '#2f5fd0', epic: '#8b4fd9', legendary: '#f5b52e' };
const TIER_LIGHT: Record<Tier, string> = { common: '#a9f3ec', rare: '#c3d4ff', epic: '#e2cdff', legendary: '#ffd95e' };
const TIER_DARK: Record<Tier, string> = { common: '#157f7c', rare: '#1b3d99', epic: '#5b2aa6', legendary: '#c7821a' };

const NS = 'http://www.w3.org/2000/svg';
const PLUM = '#4a1d3a';
type P2 = [number, number];

interface Skin {
  body: string; bodyShade: string; bodyHi: string;
  lid: string; lidShade: string; lidHi: string;
  trim: string; trimShade: string; trimHi: string;
  lining: string; accent: string;
  ring: string; ringHi: string;
  dome: number;   // lid height above the rim
  sq: number;     // 1 = round barrel, lower = boxier lid
  round: number;  // bottom corner rounding of the case
  lidStyle: 'tiles' | 'weave' | 'bands' | 'marble' | 'planks' | 'rivets' | 'ribbed' | 'smooth';
  bodyStyle: 'scroll' | 'weave' | 'bands' | 'inlay' | 'planks' | 'rivets' | 'ribbed' | 'seam';
  brackets: boolean; strap: boolean;
}

const SKINS: Record<EraId, Skin> = {
  stone: { body: '#bd8d50', bodyShade: '#93673a', bodyHi: '#d9b074', lid: '#ae7f47', lidShade: '#845c30', lidHi: '#cfa163', trim: '#e6cb93', trimShade: '#c4a469', trimHi: '#f6e6bd', lining: '#6f4326', accent: '#b8492e', ring: '#c9995a', ringHi: '#ecca8f', dome: 46, sq: 0.85, round: 6, lidStyle: 'weave', bodyStyle: 'weave', brackets: false, strap: false },
  bronze: { body: '#cb7550', bodyShade: '#a15538', bodyHi: '#e59a73', lid: '#bd6644', lidShade: '#934a30', lidHi: '#dc8964', trim: '#cf9b43', trimShade: '#a3762a', trimHi: '#eec676', lining: '#6a3628', accent: '#2f6fa8', ring: '#cf9b43', ringHi: '#f3d48a', dome: 56, sq: 1, round: 4, lidStyle: 'bands', bodyStyle: 'bands', brackets: false, strap: false },
  ancient: { body: '#f0e9dd', bodyShade: '#cdc3b1', bodyHi: '#ffffff', lid: '#e8e0d2', lidShade: '#c4b9a6', lidHi: '#ffffff', trim: '#e2b33d', trimShade: '#b98a26', trimHi: '#f8dc80', lining: '#8c2e2a', accent: '#b8392e', ring: '#e2b33d', ringHi: '#fbe9a4', dome: 42, sq: 0.7, round: 2, lidStyle: 'marble', bodyStyle: 'inlay', brackets: false, strap: false },
  middle: { body: '#1f8f88', bodyShade: '#146a69', bodyHi: '#3ab8ab', lid: '#cb523b', lidShade: '#9d392b', lidHi: '#e67c60', trim: '#f2b632', trimShade: '#cc8c1e', trimHi: '#ffdc72', lining: '#b23a30', accent: '#f2b632', ring: '#f2b632', ringHi: '#ffe58f', dome: 68, sq: 1, round: 3, lidStyle: 'tiles', bodyStyle: 'scroll', brackets: true, strap: false },
  sail: { body: '#70462a', bodyShade: '#50301b', bodyHi: '#91603b', lid: '#7c4f2f', lidShade: '#58361f', lidHi: '#9d6d43', trim: '#dca844', trimShade: '#ae7e29', trimHi: '#f7d37a', lining: '#7c2a2c', accent: '#dcc591', ring: '#dca844', ringHi: '#fbe39a', dome: 62, sq: 1, round: 3, lidStyle: 'planks', bodyStyle: 'planks', brackets: true, strap: true },
  steam: { body: '#2f7054', bodyShade: '#204f3b', bodyHi: '#4a9673', lid: '#2b684d', lidShade: '#1d4937', lidHi: '#448a69', trim: '#d8a846', trimShade: '#a87b2a', trimHi: '#f3cf78', lining: '#3b2a2c', accent: '#d8a846', ring: '#d8a846', ringHi: '#f9e09a', dome: 38, sq: 0.5, round: 2, lidStyle: 'rivets', bodyStyle: 'rivets', brackets: true, strap: false },
  modern: { body: '#2f72bb', bodyShade: '#224f88', bodyHi: '#5596de', lid: '#2b69ae', lidShade: '#1e497d', lidHi: '#4f8dd3', trim: '#bcc7d1', trimShade: '#8b98a5', trimHi: '#eef2f5', lining: '#25344b', accent: '#f08a2c', ring: '#dfe6ec', ringHi: '#ffffff', dome: 32, sq: 0.42, round: 12, lidStyle: 'ribbed', bodyStyle: 'ribbed', brackets: false, strap: false },
  future: { body: '#f4f0e7', bodyShade: '#d5cec1', bodyHi: '#ffffff', lid: '#f8f4ec', lidShade: '#d9d2c4', lidHi: '#ffffff', trim: '#f08a2c', trimShade: '#c96a18', trimHi: '#ffb872', lining: '#ffdf9c', accent: '#f08a2c', ring: '#fbf7ef', ringHi: '#ffffff', dome: 78, sq: 1, round: 30, lidStyle: 'smooth', bodyStyle: 'seam', brackets: false, strap: false },
};

// ---------- geometry (viewBox 0 0 320 260) ----------
const n1 = (v: number) => (Math.round(v * 10) / 10).toString();
const pp = (p: P2) => n1(p[0]) + ',' + n1(p[1]);
const pathOf = (pts: P2[], close = true) => 'M' + pts.map(pp).join('L') + (close ? 'Z' : '');
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** point on the front face: xf 0..1 left→right, yf 0..1 top→bottom */
function front(xf: number, yf: number): P2 { const xl = 72 + 8 * yf, xr = 292 - 8 * yf; return [lerp(xl, xr, xf), 130 + 108 * yf]; }
/** point on the visible left side face: df 0 = front edge, 1 = back edge */
function side(df: number, yf: number): P2 { const fx = 72 + 8 * yf, fy = 130 + 108 * yf, bx = 34 + 12 * yf, by = 112 + 104 * yf; return [lerp(fx, bx, df), lerp(fy, by, df)]; }
/** point on the lid barrel: xf along the chest, t 0 = front rim … PI = back rim */
function lidPt(sk: Skin, xf: number, t: number): P2 {
  const c = Math.cos(t), s = Math.max(0, Math.sin(t));
  const u = (1 - Math.sign(c) * Math.pow(Math.abs(c), sk.sq)) / 2, v = Math.pow(s, sk.sq);
  return [72 + 220 * xf - 38 * u, 130 - 18 * u - sk.dome * v];
}
function horizon(sk: Skin): number { let bt = 1.5, by = 1e9; for (let i = 20; i <= 60; i++) { const t = (Math.PI * i) / 60, y = lidPt(sk, 0, t)[1]; if (y < by) { by = y; bt = t; } } return bt; }
function arc(sk: Skin, xf: number, t0: number, t1: number, n = 14): P2[] { const out: P2[] = []; for (let i = 0; i <= n; i++) out.push(lidPt(sk, xf, lerp(t0, t1, i / n))); return out; }
const bandT = (sk: Skin, t0: number, t1: number) => pathOf([...arc(sk, 0, t0, t1, 6).reverse(), ...arc(sk, 1, t0, t1, 6)].reverse());
const bandX = (sk: Skin, x0: number, x1: number, t0: number, t1: number) => pathOf([...arc(sk, x0, t0, t1), ...arc(sk, x1, t0, t1).reverse()]);

const fill = (d: string, f: string, sw = 3, extra = '') => `<path d="${d}" fill="${f}" stroke="${PLUM}" stroke-width="${sw}" stroke-linejoin="round" ${extra}/>`;
const tone = (d: string, f: string, op: number) => `<path d="${d}" fill="${f}" opacity="${op}"/>`;
const line = (d: string, c: string, sw: number, op = 1) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" opacity="${op}"/>`;
const rivet = (p: P2, sk: Skin, r = 3.2) => `<circle cx="${n1(p[0])}" cy="${n1(p[1])}" r="${r}" fill="${sk.trimHi}" stroke="${PLUM}" stroke-width="1.6"/>`;
const quadF = (x0: number, x1: number, y0: number, y1: number) => pathOf([front(x0, y0), front(x1, y0), front(x1, y1), front(x0, y1)]);
const quadS = (d0: number, d1: number, y0: number, y1: number) => pathOf([side(d0, y0), side(d1, y0), side(d1, y1), side(d0, y1)]);

/** closed polygon with per-corner rounding */
function roundPoly(pts: P2[], radii: number[]): string {
  let d = '';
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[(i + n - 1) % n], b = pts[(i + 1) % n], r = radii[i] || 0;
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const ra = Math.min(r, la / 2), rb = Math.min(r, lb / 2);
    const p0: P2 = [p[0] + ((a[0] - p[0]) / la) * ra, p[1] + ((a[1] - p[1]) / la) * ra];
    const p1: P2 = [p[0] + ((b[0] - p[0]) / lb) * rb, p[1] + ((b[1] - p[1]) / lb) * rb];
    d += (i ? 'L' : 'M') + pp(p0) + (r > 0.5 ? 'Q' + pp(p) + ' ' + pp(p1) : '');
  }
  return d + 'Z';
}

let uid = 0;

function bodyMarkup(sk: Skin, id: string): string {
  const r = sk.round;
  const A = front(0, 0), B = front(1, 0), A2 = front(0, 1), B2 = front(1, 1), C = side(1, 0), C2 = side(1, 1);
  const frontD = roundPoly([A, B, B2, A2], [0, 0, r, r]);
  const sideD = roundPoly([C, A, A2, C2], [0, 0, r, r]);
  let s = '';
  // inside of the case, seen when the lid is back
  s += fill(pathOf([C, [254, 112], B, A]), sk.lining, 3);
  s += tone(pathOf([C, [254, 112], [262, 116], [44, 116]]), PLUM, 0.35);
  // side face
  s += `<clipPath id="${id}s"><path d="${sideD}"/></clipPath><clipPath id="${id}f"><path d="${frontD}"/></clipPath>`;
  s += fill(sideD, sk.bodyShade, 3);
  let sd = '';
  if (sk.bodyStyle === 'weave') { for (let i = 1; i < 5; i++) sd += line(pathOf([side(i / 5, 0), side(i / 5, 1)], false), PLUM, 1.5, 0.35); for (let j = 1; j < 6; j++) sd += line(pathOf([side(0, j / 6), side(1, j / 6)], false), PLUM, 1.5, 0.35); }
  if (sk.bodyStyle === 'planks') for (const y of [0.38, 0.64]) sd += line(pathOf([side(0, y), side(1, y)], false), PLUM, 1.8, 0.5);
  if (sk.bodyStyle === 'ribbed') for (let i = 1; i < 4; i++) sd += line(pathOf([side(i / 4, 0.16), side(i / 4, 0.84)], false), PLUM, 1.6, 0.35);
  if (sk.bodyStyle === 'bands') sd += tone(quadS(0, 1, 0.44, 0.58), sk.accent, 0.75);
  if (sk.bodyStyle === 'inlay') sd += line(pathOf([side(0.18, 0.24), side(0.82, 0.24), side(0.82, 0.78), side(0.18, 0.78)]), sk.accent, 3, 0.8);
  if (sk.bodyStyle !== 'seam') { sd += fill(quadS(0, 1, 0, 0.13), sk.trimShade, 2); sd += fill(quadS(0, 1, 0.87, 1), sk.trimShade, 2); }
  else sd += tone(quadS(0, 1, 0, 0.07), sk.trimShade, 1);
  if (sk.bodyStyle === 'weave') sd += fill(quadS(0.38, 0.62, 0, 1), sk.trimShade, 2);
  s += `<g clip-path="url(#${id}s)">${sd}</g>`;
  if (sk.bodyStyle === 'planks') { const h0 = side(0.24, 0.36), h1 = side(0.78, 0.36), hc = side(0.5, 0.78); const d = `M${pp(h0)}Q${pp(hc)} ${pp(h1)}`; s += line(d, PLUM, 9) + line(d, sk.accent, 5) + rivet(h0, sk, 3.6) + rivet(h1, sk, 3.6); }
  if (sk.bodyStyle === 'rivets') for (let i = 0; i < 3; i++) { s += rivet(side(0.2 + i * 0.3, 0.065), sk, 2.4); s += rivet(side(0.2 + i * 0.3, 0.935), sk, 2.4); }
  // front face
  s += fill(frontD, sk.body, 3);
  let fd = '';
  fd += tone(quadF(0, 1, 0.13, 0.2), sk.bodyHi, 0.55);
  fd += tone(quadF(0, 1, 0.74, 0.87), sk.bodyShade, 0.5);
  if (sk.bodyStyle === 'weave') {
    for (let i = 1; i < 14; i++) fd += line(pathOf([front(i / 14, 0), front(i / 14, 1)], false), PLUM, 1.5, 0.32);
    for (let j = 1; j < 7; j++) fd += line(pathOf([front(0, j / 7), front(1, j / 7)], false), PLUM, 1.5, 0.32);
    for (let i = 0; i < 14; i++) for (let j = 0; j < 7; j++) if ((i + j) % 2 === 0) fd += tone(pathOf([front((i + 0.2) / 14, (j + 0.2) / 7), front((i + 0.8) / 14, (j + 0.2) / 7), front((i + 0.8) / 14, (j + 0.45) / 7), front((i + 0.2) / 14, (j + 0.45) / 7)]), sk.bodyHi, 0.45);
  }
  if (sk.bodyStyle === 'bands') {
    fd += tone(quadF(0, 1, 0.3, 0.36), '#f6e7c6', 0.9); fd += tone(quadF(0, 1, 0.66, 0.72), '#f6e7c6', 0.9);
    fd += tone(quadF(0, 1, 0.4, 0.62), sk.accent, 0.9);
    const z: P2[] = []; for (let i = 0; i <= 22; i++) z.push(front(i / 22, i % 2 ? 0.45 : 0.57));
    fd += line(pathOf(z, false), '#f6e7c6', 3);
  }
  if (sk.bodyStyle === 'inlay') {
    fd += line('M96,150 q30,18 22,44 M250,152 q-16,30 6,62 M120,228 q14,-16 40,-10', '#a79d8c', 1.6, 0.6);
    fd += line(pathOf([front(0.07, 0.24), front(0.93, 0.24), front(0.93, 0.78), front(0.07, 0.78)]), sk.accent, 4.5);
    for (const [x, y] of [[0.07, 0.24], [0.93, 0.24], [0.93, 0.78], [0.07, 0.78]] as P2[]) { const c = front(x, y); fd += `<rect x="${n1(c[0] - 6)}" y="${n1(c[1] - 6)}" width="12" height="12" fill="${sk.accent}" stroke="${PLUM}" stroke-width="1.6"/>`; }
  }
  if (sk.bodyStyle === 'planks') for (const y of [0.38, 0.64]) fd += line(pathOf([front(0, y), front(1, y)], false), PLUM, 2, 0.55);
  if (sk.bodyStyle === 'rivets') { fd += line(pathOf([front(0.1, 0.2), front(0.9, 0.2), front(0.9, 0.8), front(0.1, 0.8)]), PLUM, 2, 0.4); fd += tone(quadF(0.1, 0.9, 0.2, 0.26), sk.bodyHi, 0.5); }
  if (sk.bodyStyle === 'ribbed') for (let i = 1; i < 12; i++) if (i < 4 || i > 8) fd += line(pathOf([front(i / 12, 0.2), front(i / 12, 0.8)], false), PLUM, 2, 0.38) + line(pathOf([front(i / 12 + 0.012, 0.2), front(i / 12 + 0.012, 0.8)], false), sk.bodyHi, 1.6, 0.7);
  if (sk.bodyStyle === 'seam') { fd += tone(quadF(0, 1, 0, 0.07), sk.trim, 1); fd += line(pathOf([front(0, 0.07), front(1, 0.07)], false), PLUM, 2, 0.8); fd += tone(pathOf([front(0.05, 0.14), front(0.2, 0.14), front(0.12, 0.6), front(0.05, 0.6)]), '#ffffff', 0.7); fd += `<circle cx="104" cy="214" r="4" fill="${sk.trim}"/><circle cx="262" cy="214" r="4" fill="${sk.trim}"/>`; }
  if (sk.bodyStyle !== 'seam') {
    fd += fill(quadF(0, 1, 0, 0.13), sk.trim, 2) + tone(quadF(0, 1, 0, 0.045), sk.trimHi, 0.8);
    fd += fill(quadF(0, 1, 0.87, 1), sk.trim, 2) + tone(quadF(0, 1, 0.955, 1), sk.trimShade, 0.8);
  }
  if (sk.bodyStyle === 'weave') for (const x of [0.13, 0.81]) { fd += fill(quadF(x, x + 0.06, 0, 1), sk.trim, 2); for (let k = 0; k < 9; k++) fd += line(pathOf([front(x, k / 9), front(x + 0.06, (k + 0.6) / 9)], false), PLUM, 1.5, 0.5); }
  if (sk.strap) for (const x of [0.2, 0.74]) fd += fill(quadF(x, x + 0.06, 0, 1), sk.trim, 2);
  if (sk.brackets) for (const cx of [0, 1]) for (const cy of [0, 1]) { const x0 = cx ? 0.915 : 0, y0 = cy ? 0.64 : 0; fd += fill(quadF(x0, x0 + 0.085, y0, y0 + 0.36), sk.trim, 2); }
  if (sk.bodyStyle === 'ribbed') for (const cx of [0, 1]) for (const cy of [0, 1]) { const x0 = cx ? 0.9 : -0.02, y0 = cy ? 0.78 : -0.02; fd += `<path d="${quadF(x0, x0 + 0.12, y0, y0 + 0.24)}" fill="${sk.trim}" stroke="${PLUM}" stroke-width="2"/>`; }
  s += `<g clip-path="url(#${id}f)">${fd}</g>`;
  s += `<path d="${frontD}" fill="none" stroke="${PLUM}" stroke-width="3" stroke-linejoin="round"/>`;
  if (sk.bodyStyle === 'scroll') {
    const sc = (m: number) => { const X = (x: number) => n1(m > 0 ? x : 364 - x); return `M${X(88)},210 C${X(98)},178 ${X(128)},170 ${X(138)},186 C${X(143)},196 ${X(132)},203 ${X(125)},196 M${X(88)},210 C${X(106)},222 ${X(136)},218 ${X(146)},204`; };
    for (const m of [1, -1]) s += line(sc(m), PLUM, 9.5) + line(sc(m), sk.trim, 5) ;
  }
  if (sk.brackets) for (const cx of [0, 1]) for (const cy of [0, 1]) { const x = cx ? 0.957 : 0.043; s += rivet(front(x, cy ? 0.935 : 0.065), sk) + rivet(front(x, cy ? 0.7 : 0.3), sk); }
  if (sk.bodyStyle === 'rivets') for (let i = 1; i < 10; i++) { if (i > 3 && i < 7) continue; s += rivet(front(i / 10, 0.065), sk, 2.6) + rivet(front(i / 10, 0.935), sk, 2.6); }
  if (sk.bodyStyle === 'bands') for (const x of [0.05, 0.95]) for (const y of [0.065, 0.935]) s += rivet(front(x, y), sk, 3.4);
  // escutcheon with the three inlaid waves
  s += `<rect x="147" y="193" width="70" height="43" rx="7" fill="${sk.bodyStyle === 'seam' ? '#e9e2d4' : sk.trimShade}" stroke="${PLUM}" stroke-width="2.5"/>`;
  s += `<rect x="151.5" y="197.5" width="61" height="34" rx="4.5" fill="${PLUM}" opacity="0.5"/>`;
  [203.5, 214.5, 225.5].forEach((y, i) => { s += `<path class="ch-wave ch-wave${i + 1}" d="M156,${y} q4.3,-5 8.7,0 t8.7,0 t8.7,0 t8.7,0 t8.7,0 t8.7,0" fill="none" stroke-width="3.4" stroke-linecap="round"/>`; });
  return s;
}

function lidOutMarkup(sk: Skin, id: string): string {
  const th = horizon(sk), tb = Math.asin(Math.min(0.9, Math.pow(13 / sk.dome, 1 / sk.sq)));
  const surf = pathOf([...arc(sk, 1, 0, th), ...arc(sk, 0, 0, th).reverse()]);
  const cap = arc(sk, 0, 0, Math.PI, 22);
  const M: P2 = [53, 121];
  const capIn = cap.map((p): P2 => [M[0] + (p[0] - M[0]) * 0.7, M[1] + (p[1] - M[1]) * 0.7]);
  let s = '';
  // end cap
  s += fill(pathOf(cap), sk.lidStyle === 'smooth' ? sk.lidShade : sk.trimShade, 3);
  if (sk.lidStyle !== 'smooth') {
    s += fill(pathOf(capIn), sk.lidShade, 2);
    if (sk.lidStyle === 'tiles') s += line(`M${pp(capIn[6])}L${pp(capIn[16])}M${pp(capIn[3])}L${pp(capIn[19])}M${n1((capIn[6][0] + capIn[16][0]) / 2)},${n1((capIn[6][1] + capIn[16][1]) / 2)}L${pp(capIn[11])}`, PLUM, 1.6, 0.5);
    if (sk.lidStyle === 'rivets') for (const i of [4, 11, 18]) s += rivet([M[0] + (cap[i][0] - M[0]) * 0.85, M[1] + (cap[i][1] - M[1]) * 0.85], sk, 2.2);
  }
  // barrel surface
  s += `<clipPath id="${id}l"><path d="${surf}"/></clipPath>`;
  s += fill(surf, sk.lid, 3);
  let d = '';
  d += tone(bandT(sk, th * 0.52, th * 0.76), sk.lidHi, 0.55);
  d += tone(bandT(sk, tb, tb + th * 0.14), sk.lidShade, 0.55);
  const row = (t: number) => pathOf([lidPt(sk, 0, t), lidPt(sk, 1, t)], false);
  const seam = (x: number, t0: number, t1: number) => pathOf(arc(sk, x, t0, t1, 4), false);
  if (sk.lidStyle === 'tiles') {
    const rows = [tb, lerp(tb, th, 0.36), lerp(tb, th, 0.7), th];
    for (let k = 1; k < 3; k++) d += line(row(rows[k]), PLUM, 2.2, 0.75);
    for (let k = 0; k < 3; k++) for (let i = 0; i < 6; i++) { const x = (i + (k % 2 ? 0.5 : 0)) / 6; if (x > 0.02) d += line(seam(x, rows[k], rows[k + 1]), PLUM, 2.2, 0.75); }
  }
  if (sk.lidStyle === 'weave') {
    for (let k = 1; k < 6; k++) d += line(row(lerp(tb, th, k / 6)), PLUM, 1.5, 0.34);
    for (let i = 1; i < 14; i++) d += line(seam(i / 14, tb, th), PLUM, 1.5, 0.34);
    for (const x of [0.13, 0.81]) { d += fill(bandX(sk, x, x + 0.06, 0, th), sk.trim, 2); for (let k = 0; k < 7; k++) d += line(pathOf([lidPt(sk, x, (th * k) / 7), lidPt(sk, x + 0.06, (th * (k + 0.6)) / 7)], false), PLUM, 1.5, 0.5); }
  }
  if (sk.lidStyle === 'bands') { d += tone(bandT(sk, lerp(tb, th, 0.3), lerp(tb, th, 0.52)), sk.accent, 0.9); d += tone(bandT(sk, lerp(tb, th, 0.2), lerp(tb, th, 0.25)), '#f6e7c6', 0.9); d += tone(bandT(sk, lerp(tb, th, 0.57), lerp(tb, th, 0.62)), '#f6e7c6', 0.9); }
  if (sk.lidStyle === 'marble') { d += tone(bandT(sk, lerp(tb, th, 0.34), lerp(tb, th, 0.5)), sk.accent, 0.95); d += line(`M${pp(lidPt(sk, 0.2, th * 0.3))}Q${pp(lidPt(sk, 0.3, th * 0.7))} ${pp(lidPt(sk, 0.42, th * 0.9))}M${pp(lidPt(sk, 0.7, th * 0.25))}Q${pp(lidPt(sk, 0.78, th * 0.6))} ${pp(lidPt(sk, 0.74, th * 0.95))}`, '#a79d8c', 1.6, 0.6); }
  if (sk.lidStyle === 'planks') { for (let k = 1; k < 4; k++) d += line(row(lerp(tb, th, k / 4)), PLUM, 2, 0.55); for (const x of [0.2, 0.74]) d += fill(bandX(sk, x, x + 0.06, 0, th), sk.trim, 2); }
  if (sk.lidStyle === 'rivets') { d += line(row(lerp(tb, th, 0.5)), PLUM, 2, 0.4); for (const x of [0.33, 0.67]) d += line(seam(x, tb, th), PLUM, 2, 0.4); }
  if (sk.lidStyle === 'ribbed') for (let i = 1; i < 12; i++) d += line(seam(i / 12, tb + 0.02, th), PLUM, 2, 0.36) + line(seam(i / 12 + 0.012, tb + 0.02, th), sk.lidHi, 1.6, 0.7);
  if (sk.lidStyle === 'smooth') { d += tone(bandX(sk, 0.06, 0.2, th * 0.3, th * 0.8), '#ffffff', 0.8); d += tone(bandT(sk, tb, tb + 0.05), sk.trimShade, 0.5); }
  if (sk.brackets) { d += fill(bandX(sk, -0.01, 0.055, 0, th), sk.trim, 2) + fill(bandX(sk, 0.945, 1.01, 0, th), sk.trim, 2); }
  // rim band
  d += fill(bandT(sk, 0, tb), sk.trim, 2) + tone(bandT(sk, tb * 0.62, tb), sk.trimHi, 0.8);
  s += `<g clip-path="url(#${id}l)">${d}</g>`;
  s += `<path d="${surf}" fill="none" stroke="${PLUM}" stroke-width="3" stroke-linejoin="round"/>`;
  if (sk.brackets || sk.lidStyle === 'rivets') for (let i = 1; i < 10; i++) { if (i > 3 && i < 7) continue; if (sk.lidStyle !== 'rivets' && i !== 1 && i !== 9) continue; s += rivet(lidPt(sk, i / 10, tb * 0.5), sk, 2.6); }
  if (sk.lidStyle === 'ribbed') { s += fill(bandX(sk, -0.01, 0.1, 0, th * 0.42), sk.trim, 2) + fill(bandX(sk, 0.9, 1.0, 0, th * 0.42), sk.trim, 2); const h0 = lidPt(sk, 0.38, th * 0.9), h1 = lidPt(sk, 0.62, th * 0.9); s += line(`M${pp(h0)}v-9h${n1(h1[0] - h0[0])}v9`, PLUM, 8) + line(`M${pp(h0)}v-9h${n1(h1[0] - h0[0])}v9`, sk.trimShade, 4); }
  return s;
}

function lidInMarkup(sk: Skin): string {
  const top = 112 - (58 + sk.dome * 0.38), rr = sk.dome > 70 ? 36 : sk.sq < 0.6 ? 10 : 22;
  const o = `M30,113L24,${n1(top + rr)}Q24,${n1(top)} ${24 + rr},${n1(top - 1)}L${268 - rr},${n1(top - 5)}Q268,${n1(top - 5)} 267,${n1(top + rr - 4)}L260,113Z`;
  const i = `M42,112L37,${n1(top + rr + 6)}Q37,${n1(top + 11)} ${33 + rr},${n1(top + 10)}L${262 - rr},${n1(top + 7)}Q256,${n1(top + 7)} 255.5,${n1(top + rr + 3)}L249,112Z`;
  let s = fill(o, sk.lidStyle === 'smooth' ? sk.lid : sk.trim, 3) + fill(i, sk.lining, 2);
  s += tone(`M42,112L40,86L251.5,86L249,112Z`, PLUM, 0.24);
  s += line(`M48,${n1(top + 34)}Q146,${n1(top + 20)} 247,${n1(top + 30)}`, '#ffffff', 3, 0.2);
  s += line(`M45,${n1(top + 56)}Q146,${n1(top + 44)} 250,${n1(top + 52)}`, '#ffffff', 2.5, 0.13);
  return s;
}

function claspMarkup(sk: Skin, id: string): string {
  const cx = 182, cy = 136;
  let s = `<circle cx="${cx}" cy="${cy}" r="30" fill="${sk.ring}" stroke="${PLUM}" stroke-width="3"/>`;
  s += `<path d="M159.5,123 A26,26 0 0 1 187,110.5" fill="none" stroke="${sk.ringHi}" stroke-width="3.2" stroke-linecap="round"/>`;
  s += `<circle cx="${cx}" cy="${cy}" r="22" fill="#e2952a" stroke="${PLUM}" stroke-width="2.2"/>`;
  s += `<clipPath id="${id}c"><circle cx="${cx}" cy="${cy}" r="20.8"/></clipPath><g clip-path="url(#${id}c)">`;
  s += `<path d="M160,137h44v24h-44z" fill="#c9781c" opacity="0.55"/>`;
  for (const a of [-158, -124, -90, -56, -22]) { const r = (a * Math.PI) / 180; s += `<path d="M${n1(cx + Math.cos(r) * 12.5)},${n1(cy + 2 + Math.sin(r) * 12.5)}L${n1(cx + Math.cos(r) * 17.5)},${n1(cy + 2 + Math.sin(r) * 17.5)}" stroke="#fff0a8" stroke-width="2.8" stroke-linecap="round"/>`; }
  s += `<path d="M172.5,138 a9.5,9.5 0 0 1 19,0z" fill="#ffe27a" stroke="${PLUM}" stroke-width="1.6" stroke-linejoin="round"/>`;
  for (const y of [142.5, 148, 153.5]) s += `<path d="M161,${y} q3.5,-3.6 7,0 t7,0 t7,0 t7,0 t7,0 t7,0" fill="none" stroke="#1c8f8a" stroke-width="2.5" stroke-linecap="round"/>`;
  s += `</g>`;
  return s;
}

function catchMarkup(sk: Skin, x: number): string {
  const c = sk.bodyStyle === 'ribbed' ? sk.accent : sk.trim;
  return `<rect x="${x - 8}" y="118" width="16" height="26" rx="3.5" fill="${c}" stroke="${PLUM}" stroke-width="2.4"/><rect x="${x - 3.5}" y="122" width="7" height="9" rx="2" fill="${PLUM}" opacity="0.55"/><circle cx="${x}" cy="138.5" r="2.4" fill="${sk.trimHi}" stroke="${PLUM}" stroke-width="1.3"/>`;
}

/** Static chest drawing. Parts: ch-body, ch-lid (ch-lid-in / ch-lid-out), ch-hinge, ch-clasp, ch-catch (two), ch-wave1..3, ch-glow. */
export function chestSVG(era: EraId, state: 'closed' | 'open' = 'closed'): SVGSVGElement {
  ensureCss();
  const sk = SKINS[era] || SKINS.middle;
  const id = 'ch' + ++uid;
  const svg = document.createElementNS(NS, 'svg') as SVGSVGElement;
  svg.setAttribute('viewBox', '0 0 320 260');
  svg.setAttribute('class', 'ch-svg ch-era-' + era + (state === 'open' ? ' ch-unlatched ch-open' : ''));
  svg.setAttribute('aria-hidden', 'true');
  svg.style.setProperty('--ch-wave-off', sk.bodyStyle === 'seam' ? '#bfb6a4' : sk.trim);
  let s = `<defs><radialGradient id="${id}g" cx="50%" cy="78%" r="62%"><stop offset="0" stop-color="#fffbe0" stop-opacity="0.98"/><stop offset="0.45" stop-color="#ffd966" stop-opacity="0.7"/><stop offset="1" stop-color="#ffb52e" stop-opacity="0"/></radialGradient>`;
  s += `<radialGradient id="${id}a" cx="50%" cy="50%" r="50%"><stop offset="0.55" stop-color="${sk.accent}" stop-opacity="0.5"/><stop offset="1" stop-color="${sk.accent}" stop-opacity="0"/></radialGradient>`;
  s += `<clipPath id="${id}o"><path d="M-40,-60H360V130H72L34,112H-40Z"/></clipPath></defs>`;
  if (era === 'future') s += `<ellipse class="ch-aura" cx="166" cy="236" rx="172" ry="34" fill="url(#${id}a)"/>`;
  s += `<ellipse class="ch-shadow" cx="166" cy="239" rx="132" ry="13" fill="${PLUM}" opacity="0.22"/>`;
  s += `<g class="ch-lid ch-lid-in">${lidInMarkup(sk)}</g>`;
  s += `<g class="ch-hinge">${[84, 206].map(x => `<rect x="${x - 11}" y="104" width="22" height="15" rx="3" fill="${sk.trim}" stroke="${PLUM}" stroke-width="2.2"/><path d="M${x - 11},111.5h22" stroke="${PLUM}" stroke-width="1.6" opacity="0.6"/>`).join('')}</g>`;
  s += `<g class="ch-body">${bodyMarkup(sk, id)}</g>`;
  s += `<g class="ch-glow" clip-path="url(#${id}o)"><ellipse cx="163" cy="112" rx="128" ry="92" fill="url(#${id}g)"/><ellipse cx="163" cy="122" rx="104" ry="13" fill="#fffbe0" opacity="0.9"/></g>`;
  s += `<g class="ch-lid ch-lid-out">${lidOutMarkup(sk, id)}</g>`;
  s += `<g class="ch-catch ch-catch-l">${catchMarkup(sk, 127)}</g><g class="ch-catch ch-catch-r">${catchMarkup(sk, 237)}</g>`;
  s += `<g class="ch-clasp">${claspMarkup(sk, id)}</g>`;
  svg.innerHTML = s;
  if (state === 'open') svg.querySelectorAll('.ch-wave').forEach(w => w.classList.add('ch-lit'));
  return svg;
}

function symbolInner(tier: Tier, color: string, outline: string): string {
  const wave = (y: number) => { const d = `M5,${y} q3.7,-4.6 7.4,0 t7.4,0 t7.4,0`; return `<path d="${d}" fill="none" stroke="${outline}" stroke-width="5.6" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round"/>`; };
  if (tier === 'common') return wave(17);
  if (tier === 'rare') return wave(13) + wave(21);
  if (tier === 'epic') return wave(9.5) + wave(17) + wave(24.5);
  let s = '';
  for (const a of [-160, -125, -90, -55, -20]) { const r = (a * Math.PI) / 180; s += `<path d="M${n1(16 + Math.cos(r) * 8.5)},${n1(14 + Math.sin(r) * 8.5)}L${n1(16 + Math.cos(r) * 12)},${n1(14 + Math.sin(r) * 12)}" stroke="${outline}" stroke-width="4.4" stroke-linecap="round"/><path d="M${n1(16 + Math.cos(r) * 8.5)},${n1(14 + Math.sin(r) * 8.5)}L${n1(16 + Math.cos(r) * 12)},${n1(14 + Math.sin(r) * 12)}" stroke="${color}" stroke-width="2.2" stroke-linecap="round"/>`; }
  s += `<path d="M9.5,14.5 a6.5,6.5 0 0 1 13,0z" fill="${color}" stroke="${outline}" stroke-width="1.5" stroke-linejoin="round"/>`;
  const w = (y: number) => { const d = `M6,${y} q3.3,-3.4 6.6,0 t6.6,0 t6.6,0`; return `<path d="${d}" fill="none" stroke="${outline}" stroke-width="4.2" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round"/>`; };
  return s + w(19) + w(23.5) + w(28);
}

/** Tier symbol: common = one wave, rare = two, epic = three, legendary = rising sun over three waves. */
export function tierSymbol(tier: Tier, size = 32): SVGSVGElement {
  ensureCss();
  const svg = document.createElementNS(NS, 'svg') as SVGSVGElement;
  svg.setAttribute('viewBox', '0 0 32 32'); svg.setAttribute('width', String(size)); svg.setAttribute('height', String(size));
  svg.setAttribute('class', 'ch-tier ch-tier-' + tier); svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = symbolInner(tier, TIER_COLOR[tier], PLUM);
  return svg;
}

/** Archive tile used in the strip: neutral patterned back, or face-up with the tier colour and symbol. */
export function archiveTile(face?: Tier): HTMLElement {
  ensureCss();
  const t = document.createElement('div');
  t.className = 'rv-tile';
  t.innerHTML = `<div class="rv-tback"><svg viewBox="0 0 32 32" aria-hidden="true">${symbolInner('legendary', '#8a5a6e', 'none')}</svg></div>`;
  if (face) {
    const f = document.createElement('div'); f.className = 'rv-tface'; f.style.background = `linear-gradient(160deg, ${TIER_LIGHT[face]} 0%, ${TIER_COLOR[face]} 55%, ${TIER_DARK[face]} 100%)`;
    f.innerHTML = `<svg viewBox="0 0 32 32" aria-hidden="true">${symbolInner(face, '#fffaf0', PLUM)}</svg>`;
    t.appendChild(f); t.classList.add('rv-sel');
  }
  return t;
}

export interface RevealOpts {
  era: EraId; tier: Tier;
  /** element showing the found item; it is placed in a box and scaled to fit (width/height 100%, object-fit contain) */
  miniature: HTMLElement;
  itemName: string; tierName: string; destination: string;
  labels: { skip: string; equip: string; later: string };
  reducedMotion: boolean;
  /** 'clasp' | 'lid' | 'wave1' | 'wave2' | 'wave3' | 'tile' | 'settle' | 'assemble' | 'tier' | 'done' */
  onBeat?: (beat: string) => void;
  onChoice: (choice: 'equip' | 'later') => void;
}

const STATES = ['rv-s2', 'rv-s3', 'rv-s4', 'rv-s5', 'rv-s6', 'rv-s7'];

/** Builds the full-screen reveal inside `host` and starts it. */
export function playReveal(host: HTMLElement, opts: RevealOpts): { skip(): void; destroy(): void } {
  ensureCss();
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement, text?: string) => { const e = document.createElement(tag); e.className = cls; if (text != null) e.textContent = text; if (parent) parent.appendChild(e); return e; };
  const root = el('div', 'rv-root rv-t-' + opts.tier);
  root.style.setProperty('--tier', TIER_COLOR[opts.tier]); root.style.setProperty('--tl', TIER_LIGHT[opts.tier]); root.style.setProperty('--td', TIER_DARK[opts.tier]);
  root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', opts.tierName + ': ' + opts.itemName);
  const inner = el('div', 'rv-inner', root);
  const stage = el('div', 'rv-stage', inner);
  const fx = el('div', 'rv-fx', stage);
  el('div', 'rv-halo', fx);
  if (opts.tier === 'common') { el('div', 'rv-flash', fx); el('div', 'rv-enamel', fx); }
  if (opts.tier === 'rare') { el('div', 'rv-ring rv-loop', fx); el('div', 'rv-ring2', fx); }
  if (opts.tier === 'legendary') el('div', 'rv-rays rv-loop', fx);
  if (opts.tier === 'epic') for (const sideCls of ['rv-rib-l', 'rv-rib-r']) { const r = el('div', 'rv-rib ' + sideCls, fx); r.innerHTML = `<svg viewBox="0 0 60 120" preserveAspectRatio="none" aria-hidden="true"><path d="M52,4 C10,18 54,44 20,62 C-4,76 40,92 14,116" fill="none" stroke="${PLUM}" stroke-width="15" stroke-linecap="round"/><path d="M52,4 C10,18 54,44 20,62 C-4,76 40,92 14,116" fill="none" stroke="#8b4fd9" stroke-width="10" stroke-linecap="round"/><path d="M40,12 C20,24 46,42 24,58" fill="none" stroke="#c7a6ff" stroke-width="3.5" stroke-linecap="round" opacity="0.8"/></svg>`; }
  const chestBox = el('div', 'rv-chest', stage);
  const chest = chestSVG(opts.era, 'closed'); chestBox.appendChild(chest);
  const strip = el('div', 'rv-strip', stage); const track = el('div', 'rv-track', strip);
  const SEL = 7; let selTile: HTMLElement | null = null;
  for (let i = 0; i < 10; i++) { const t = archiveTile(i === SEL ? opts.tier : undefined); if (i === SEL) selTile = t; track.appendChild(t); }
  const mini = el('div', 'rv-mini', stage); el('div', 'rv-card', mini);
  const miniIn = el('div', 'rv-mini-in', mini); miniIn.appendChild(opts.miniature);
  const fx2 = el('div', 'rv-fx2', stage);
  // deterministic scatter so a retried reveal looks the same
  let seed = 7 + opts.itemName.length * 13; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const bits = opts.tier === 'legendary' ? 20 : opts.tier === 'epic' ? 10 : 0;
  const cols = opts.tier === 'legendary' ? ['#f5b52e', '#ffe27a', '#fbf1dc', '#d8553a'] : ['#8b4fd9', '#c7a6ff', '#fbf1dc'];
  for (let i = 0; i < bits; i++) { const b = el('div', 'rv-bit rv-loop', fx2); b.style.left = (4 + rnd() * 92).toFixed(1) + '%'; b.style.top = (2 + rnd() * 52).toFixed(1) + '%'; b.style.background = cols[i % cols.length]; b.style.setProperty('--r', (rnd() * 360).toFixed(0) + 'deg'); b.style.animationDelay = (-rnd() * 3).toFixed(2) + 's'; b.style.animationDuration = (2.6 + rnd() * 1.6).toFixed(2) + 's'; if (i % 3 === 0) b.classList.add('rv-bit-long'); }
  if (opts.tier === 'legendary') for (let i = 0; i < 4; i++) { const sp = el('div', 'rv-spark rv-loop', fx2); sp.style.left = [14, 82, 24, 74][i] + '%'; sp.style.top = [12, 8, 40, 36][i] + '%'; sp.style.animationDelay = (-i * 0.45) + 's'; }

  const info = el('div', 'rv-info', inner);
  const sym = el('div', 'rv-sym', info); sym.appendChild(tierSymbol(opts.tier, 32));
  const banner = el('div', 'rv-banner', info); el('span', 'rv-btail rv-btail-l', banner); el('span', 'rv-btail rv-btail-r', banner); el('span', 'rv-bmain', banner, opts.tierName);
  el('div', 'rv-name', info, opts.itemName);
  el('div', 'rv-dest', info, opts.destination);
  const btns = el('div', 'rv-btns', info);
  const later = el('button', 'rv-btn rv-later', btns, opts.labels.later); later.type = 'button';
  const equip = el('button', 'rv-btn rv-equip', btns, opts.labels.equip); equip.type = 'button';
  const skipBtn = el('button', 'rv-skip', root, opts.labels.skip); skipBtn.type = 'button';

  let done = false, chosen = false, dead = false;
  const timers: number[] = [];
  const beat = (b: string) => { if (!dead && opts.onBeat) { try { opts.onBeat(b); } catch { /* host callback */ } } };
  const choose = (c: 'equip' | 'later') => { if (!done || chosen || dead) return; chosen = true; later.disabled = equip.disabled = true; opts.onChoice(c); };
  later.addEventListener('click', () => choose('later'));
  equip.addEventListener('click', () => choose('equip'));

  const layout = () => {
    const cs = getComputedStyle(root);
    const W = root.clientWidth - parseFloat(cs.paddingLeft || '0') - parseFloat(cs.paddingRight || '0');
    const H = root.clientHeight - parseFloat(cs.paddingTop || '0') - parseFloat(cs.paddingBottom || '0');
    if (W <= 0 || H <= 0) return;
    const land = W / H >= 1.15;
    const u = (land ? Math.min(W * 0.5, H * 0.96) : Math.min(W * 0.92, H * 0.5)) / 100;
    const fs = Math.max(12, Math.min(22, u * 4.1));
    root.classList.toggle('rv-port', !land);
    root.style.setProperty('--u', u.toFixed(3) + 'px'); root.style.setProperty('--fs', fs.toFixed(2) + 'px');
    root.style.setProperty('--iw', Math.max(160, land ? Math.min(W - u * 104 - 20, fs * 24) : Math.min(W * 0.92, fs * 24)).toFixed(1) + 'px');
  };
  host.appendChild(root);
  layout();
  let ro: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(layout); ro.observe(root); } else window.addEventListener('resize', layout);

  const litWave = (i: number) => chest.querySelector('.ch-wave' + i)?.classList.add('ch-lit');
  const finish = () => {
    if (done || dead) return; done = true;
    timers.forEach(t => clearTimeout(t)); timers.length = 0;
    chest.classList.add('ch-unlatched', 'ch-open'); [1, 2, 3].forEach(litWave);
    selTile?.classList.add('rv-up'); miniIn.classList.add('mini-signature');
    root.classList.add('rv-s1', ...STATES, 'rv-done');
    beat('done');
  };
  const jump = () => { if (done || dead) return; root.classList.remove('rv-anim'); finish(); };

  skipBtn.addEventListener('click', jump);
  if (opts.reducedMotion) { root.classList.add('rv-still'); jump(); }
  else {
    void root.offsetWidth; // commit start styles before the first transition
    root.classList.add('rv-anim');
    const at = (ms: number, fn: () => void) => { timers.push(window.setTimeout(() => { if (!done && !dead) fn(); }, ms)); };
    at(0, () => { root.classList.add('rv-s1'); chest.classList.add('ch-unlatched'); beat('clasp'); });
    at(350, () => { root.classList.add('rv-s2'); chest.classList.add('ch-open'); beat('lid'); });
    [450, 600, 750].forEach((ms, i) => at(ms, () => { litWave(i + 1); beat('wave' + (i + 1)); }));
    [470, 560, 660, 780].forEach(ms => at(ms, () => beat('tile')));
    at(880, () => selTile?.classList.add('rv-up'));
    at(980, () => beat('settle'));
    at(1050, () => { root.classList.add('rv-s3'); miniIn.classList.add('mini-signature'); beat('assemble'); });
    at(1450, () => { root.classList.add('rv-s4'); beat('tier'); });
    at(1620, () => root.classList.add('rv-s5'));
    at(1780, () => root.classList.add('rv-s6'));
    at(1920, () => root.classList.add('rv-s7'));
    at(2100, finish);
  }
  return {
    skip: jump,
    destroy() { if (dead) return; dead = true; timers.forEach(t => clearTimeout(t)); timers.length = 0; if (ro) ro.disconnect(); else window.removeEventListener('resize', layout); root.remove(); },
  };
}

function ensureCss(): void {
  if (typeof document === 'undefined' || document.getElementById('chestart-css')) return;
  const st = document.createElement('style'); st.id = 'chestart-css'; st.textContent = CSS; document.head.appendChild(st);
}

const CSS = `
.ch-svg{display:block;overflow:visible}
.ch-svg .ch-lid-out{transform-origin:144px 112px;transform:scaleY(1)}
.ch-svg .ch-lid-in{transform-origin:144px 113px;transform:scaleY(0);opacity:0}
.ch-svg .ch-glow{opacity:0}
.ch-svg .ch-clasp{transform-origin:182px 136px;transform:translateY(0px) rotate(0deg)}
.ch-svg .ch-catch-l{transform-origin:127px 142px;transform:rotate(0deg)}
.ch-svg .ch-catch-r{transform-origin:237px 142px;transform:rotate(0deg)}
.ch-svg .ch-wave{stroke:var(--ch-wave-off,#cc8c1e)}
.ch-svg .ch-wave.ch-lit{stroke:#fff3b0;filter:drop-shadow(0 0 2.5px #ffd75e)}
.ch-svg.ch-unlatched .ch-clasp{transform:translateY(25px) rotate(360deg)}
.ch-svg.ch-unlatched .ch-catch-l{transform:rotate(-150deg)}
.ch-svg.ch-unlatched .ch-catch-r{transform:rotate(150deg)}
.ch-svg.ch-open .ch-lid-out{transform:scaleY(0);opacity:0}
.ch-svg.ch-open .ch-lid-in{transform:scaleY(1);opacity:1}
.ch-svg.ch-open .ch-glow{opacity:1}
.rv-anim .ch-clasp{transition:transform .32s cubic-bezier(.3,1.5,.5,1)}
.rv-anim .ch-catch-l{transition:transform .2s cubic-bezier(.3,1.7,.5,1) .02s}
.rv-anim .ch-catch-r{transition:transform .2s cubic-bezier(.3,1.7,.5,1) .13s}
.rv-anim .ch-lid-out{transition:transform .2s cubic-bezier(.5,0,.9,.5),opacity .01s .2s}
.rv-anim .ch-lid-in{transition:transform .3s cubic-bezier(.2,1.5,.4,1) .17s,opacity .01s .17s}
.rv-anim .ch-glow{transition:opacity .35s .2s}
.rv-anim .ch-wave{transition:stroke .12s}

.rv-root{position:absolute;inset:0;overflow:hidden;z-index:50;box-sizing:border-box;font-family:'Nunito',system-ui,-apple-system,'Segoe UI',sans-serif;color:#4a1d3a;--u:4px;--fs:15px;--iw:300px;--tier:#2bb6b0;--tl:#a9f3ec;--td:#157f7c;
 background:radial-gradient(125% 125% at 30% 60%,rgba(255,226,150,.93) 0%,rgba(226,134,80,.92) 36%,rgba(112,46,82,.95) 68%,rgba(58,20,44,.97) 100%);
 padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);touch-action:manipulation;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}
.rv-root *{box-sizing:border-box}
.rv-inner{position:relative;width:100%;height:100%;display:flex;align-items:center;justify-content:center;gap:calc(var(--u)*3)}
.rv-port .rv-inner{flex-direction:column;gap:calc(var(--u)*1)}
.rv-stage{position:relative;flex:none;width:calc(var(--u)*100);height:calc(var(--u)*100);transform:translateX(calc(var(--iw)/2 + var(--u)*1.5))}
.rv-s4 .rv-stage,.rv-port .rv-stage{transform:none}
.rv-anim .rv-stage{transition:transform .4s cubic-bezier(.3,.9,.3,1)}
.rv-chest{position:absolute;left:19%;width:62%;bottom:3%}
.rv-chest svg{width:100%;height:auto}
.rv-strip{position:absolute;left:2%;width:96%;top:50%;height:calc(var(--u)*16);overflow:hidden;opacity:0;pointer-events:none;-webkit-mask-image:linear-gradient(90deg,transparent,#000 15%,#000 85%,transparent);mask-image:linear-gradient(90deg,transparent,#000 15%,#000 85%,transparent)}
.rv-track{position:absolute;left:0;top:calc(var(--u)*1);display:flex;gap:calc(var(--u)*2);transform:translateX(calc(var(--u)*100))}
.rv-tile{position:relative;flex:none;width:calc(var(--u)*14);height:calc(var(--u)*14);border-radius:calc(var(--u)*2.4);border:calc(var(--u)*.7) solid #4a1d3a;background:#f3e3c3;overflow:hidden;box-shadow:0 calc(var(--u)*.7) 0 rgba(58,20,44,.45)}
.rv-tback{position:absolute;inset:0;display:grid;place-items:center;background-color:#f3e3c3;background-image:repeating-linear-gradient(45deg,rgba(74,29,58,.15) 0 2px,transparent 2px 9px),repeating-linear-gradient(-45deg,rgba(74,29,58,.15) 0 2px,transparent 2px 9px)}
.rv-tback svg{width:62%;height:62%;opacity:.55}
.rv-tface{position:absolute;inset:0;display:grid;place-items:center;opacity:0}
.rv-tface svg{width:78%;height:78%}
.rv-tile.rv-up .rv-tface{opacity:1}
.rv-s2 .rv-strip{opacity:1}
.rv-s2 .rv-track{transform:translateX(calc(var(--u)*-71))}
.rv-s3 .rv-tile{opacity:0}
.rv-s3 .rv-tile.rv-sel{transform:translateY(calc(var(--u)*-20)) scale(1.5)}
.rv-s4 .rv-strip{visibility:hidden}
.rv-anim .rv-strip{transition:opacity .1s}
.rv-anim .rv-track{transition:transform .6s cubic-bezier(.1,.72,.25,1) .05s}
.rv-anim .rv-tile{transition:opacity .2s,transform .34s cubic-bezier(.3,0,.6,1)}
.rv-anim .rv-tile.rv-up{animation:rv-flip .16s ease-in-out}
.rv-anim .rv-tile.rv-up .rv-tface{transition:opacity .01s .08s}
@keyframes rv-flip{0%,100%{transform:scaleX(1)}50%{transform:scaleX(.05)}}

.rv-mini{position:absolute;left:24%;width:52%;top:5%;height:43%;opacity:0;transform:translateY(calc(var(--u)*30)) scale(.25,.06);transform-origin:50% 62%;pointer-events:none}
.rv-s3 .rv-mini{opacity:1;transform:none}
.rv-anim.rv-s3 .rv-mini{animation:rv-unfold .62s cubic-bezier(.3,.9,.4,1) both}
@keyframes rv-unfold{0%{opacity:0;transform:translateY(calc(var(--u)*30)) scale(.25,.06)}28%{opacity:1;transform:translateY(calc(var(--u)*13)) scale(.92,.1)}60%{opacity:1;transform:translateY(calc(var(--u)*-2)) scale(.97,1.08)}80%{transform:translateY(0) scale(1.03,.97)}100%{opacity:1;transform:none}}
.rv-card{position:absolute;inset:10% 6%;border-radius:calc(var(--u)*2.4);border:calc(var(--u)*.7) solid #4a1d3a;background:#fbf1dc linear-gradient(90deg,transparent 32.6%,rgba(74,29,58,.28) 33%,transparent 33.8%,transparent 65.6%,rgba(74,29,58,.28) 66%,transparent 66.8%);opacity:0}
.rv-anim.rv-s3 .rv-card{animation:rv-card .62s linear both}
@keyframes rv-card{0%{opacity:0}12%,42%{opacity:1}72%,100%{opacity:0}}
.rv-mini-in{position:relative;width:100%;height:100%;display:flex;align-items:flex-end;justify-content:center;filter:drop-shadow(0 calc(var(--u)*.9) calc(var(--u)*1.1) rgba(58,20,44,.45))}
.rv-mini-in>*{display:block;width:100%;height:100%;max-width:100%;max-height:100%;object-fit:contain}
.rv-anim.rv-s3 .rv-mini-in{animation:rv-ink .62s linear both}
@keyframes rv-ink{0%,30%{opacity:0}62%,100%{opacity:1}}
.rv-anim.rv-s3 .rv-mini-in.mini-signature>*{animation:rv-sig .55s ease-in-out .36s 1}
@keyframes rv-sig{0%,100%{transform:none}30%{transform:translateY(-5%) rotate(-2.5deg) scale(1.04)}65%{transform:translateY(1.5%) rotate(1.5deg)}}
.rv-root.rv-t-legendary.rv-s4:not(.rv-still) .rv-mini-in>*{animation:rv-bob 2.8s ease-in-out infinite}
@keyframes rv-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-3.5%)}}

.rv-fx,.rv-fx2{position:absolute;inset:0;pointer-events:none}
.rv-halo{position:absolute;left:50%;top:27%;width:calc(var(--u)*74);height:calc(var(--u)*74);margin:calc(var(--u)*-37) 0 0 calc(var(--u)*-37);border-radius:50%;background:radial-gradient(closest-side,rgba(255,250,225,.95) 0%,var(--tl) 34%,transparent 72%);opacity:0;transform:scale(.6)}
.rv-s4 .rv-halo{opacity:.8;transform:none}
.rv-anim .rv-halo{transition:opacity .35s,transform .45s cubic-bezier(.2,1.4,.4,1)}
.rv-flash,.rv-enamel,.rv-ring,.rv-ring2,.rv-rays{position:absolute;left:50%;top:27%;border-radius:50%;opacity:0}
.rv-flash{width:calc(var(--u)*60);height:calc(var(--u)*60);margin:calc(var(--u)*-30) 0 0 calc(var(--u)*-30);background:radial-gradient(closest-side,#eafffb 0%,#2bb6b0 60%,transparent 100%)}
.rv-anim.rv-s4 .rv-flash{animation:rv-flash .5s ease-out both}
@keyframes rv-flash{0%{opacity:.95;transform:scale(.3)}100%{opacity:0;transform:scale(1.55)}}
.rv-enamel{width:calc(var(--u)*52);height:calc(var(--u)*52);margin:calc(var(--u)*-26) 0 0 calc(var(--u)*-26);border:calc(var(--u)*1.3) solid #2bb6b0;box-shadow:0 0 0 calc(var(--u)*.5) rgba(74,29,58,.55),inset 0 0 0 calc(var(--u)*.5) rgba(234,255,251,.8);transform:scale(.7)}
.rv-s4 .rv-enamel{opacity:.9;transform:none}
.rv-anim .rv-enamel{transition:opacity .25s,transform .4s cubic-bezier(.2,1.5,.4,1)}
.rv-ring{width:calc(var(--u)*54);height:calc(var(--u)*54);margin:calc(var(--u)*-27) 0 0 calc(var(--u)*-27);background:conic-gradient(from 0deg,#2f5fd0,#b9cdff 12%,#2f5fd0 26%,#1b3d99 48%,#7fa0f5 60%,#2f5fd0 76%,#1b3d99 90%,#2f5fd0);-webkit-mask-image:radial-gradient(closest-side,transparent 80%,#000 81.5%,#000 98%,transparent 100%);mask-image:radial-gradient(closest-side,transparent 80%,#000 81.5%,#000 98%,transparent 100%);transform:scale(.6)}
.rv-ring2{width:calc(var(--u)*54);height:calc(var(--u)*54);margin:calc(var(--u)*-27) 0 0 calc(var(--u)*-27);border:calc(var(--u)*.6) solid rgba(74,29,58,.6);transform:scale(.6)}
.rv-s4 .rv-ring{opacity:1;transform:none}.rv-s4 .rv-ring2{opacity:1;transform:none}
.rv-anim .rv-ring,.rv-anim .rv-ring2{transition:opacity .25s,transform .45s cubic-bezier(.2,1.5,.4,1)}
.rv-root.rv-s4:not(.rv-still) .rv-ring{animation:rv-spin 9s linear .45s infinite}
.rv-rays{width:calc(var(--u)*118);height:calc(var(--u)*118);margin:calc(var(--u)*-59) 0 0 calc(var(--u)*-59);background:repeating-conic-gradient(from 0deg,rgba(255,226,122,.85) 0 8deg,transparent 8deg 22.5deg);-webkit-mask-image:radial-gradient(closest-side,#000 0%,#000 30%,transparent 78%);mask-image:radial-gradient(closest-side,#000 0%,#000 30%,transparent 78%);transform:scale(.4)}
.rv-s4 .rv-rays{opacity:.9;transform:none}
.rv-anim .rv-rays{transition:opacity .3s,transform .5s cubic-bezier(.2,1.3,.4,1)}
.rv-root.rv-s4:not(.rv-still) .rv-rays{animation:rv-spin 26s linear .5s infinite}
@keyframes rv-spin{to{transform:rotate(360deg)}}
.rv-rib{position:absolute;top:8%;width:calc(var(--u)*13);height:calc(var(--u)*40);opacity:0;transform-origin:50% 0;transform:scaleY(.1)}
.rv-rib svg{width:100%;height:100%;overflow:visible}
.rv-rib-l{left:10%}.rv-rib-r{right:10%;transform:scaleX(-1) scaleY(.1)}
.rv-s4 .rv-rib-l{opacity:1;transform:none}.rv-s4 .rv-rib-r{opacity:1;transform:scaleX(-1)}
.rv-anim .rv-rib{transition:opacity .2s,transform .5s cubic-bezier(.2,1.4,.4,1)}
.rv-bit{position:absolute;width:calc(var(--u)*2.1);height:calc(var(--u)*2.1);border-radius:calc(var(--u)*.4);border:calc(var(--u)*.3) solid rgba(74,29,58,.7);opacity:0;transform:rotate(var(--r,20deg))}
.rv-bit-long{width:calc(var(--u)*1.5);height:calc(var(--u)*3.6)}
.rv-s4 .rv-bit{opacity:.95}
.rv-root.rv-s4:not(.rv-still) .rv-bit{animation:rv-fall 3s linear infinite}
@keyframes rv-fall{0%{opacity:0;transform:translate(0,calc(var(--u)*-14)) rotate(var(--r,20deg))}12%{opacity:.95}80%{opacity:.95}100%{opacity:0;transform:translate(calc(var(--u)*5),calc(var(--u)*46)) rotate(calc(var(--r,20deg) + 300deg))}}
.rv-spark{position:absolute;width:calc(var(--u)*5);height:calc(var(--u)*5);opacity:0;background:#fff8d2;clip-path:polygon(50% 0,60% 40%,100% 50%,60% 60%,50% 100%,40% 60%,0 50%,40% 40%)}
.rv-s4 .rv-spark{opacity:.9}
.rv-root.rv-s4:not(.rv-still) .rv-spark{animation:rv-twinkle 1.8s ease-in-out infinite}
@keyframes rv-twinkle{0%,100%{transform:scale(.4);opacity:.2}50%{transform:scale(1);opacity:1}}

.rv-info{flex:0 1 auto;width:var(--iw);max-width:100%;min-width:0;display:flex;flex-direction:column;align-items:center;gap:.5em;font-size:var(--fs);text-align:center}
.rv-info>*{opacity:0;transform:translateY(.7em)}
.rv-anim .rv-info>*{transition:opacity .22s,transform .3s cubic-bezier(.2,1.5,.4,1)}
.rv-s4 .rv-sym,.rv-s4 .rv-banner,.rv-s5 .rv-name,.rv-s6 .rv-dest,.rv-s7 .rv-btns{opacity:1;transform:none}
.rv-sym{width:2.9em;height:2.9em;border-radius:50%;background:#fbf1dc;border:.16em solid #4a1d3a;display:grid;place-items:center;box-shadow:0 .16em 0 #4a1d3a;margin-bottom:-.9em;position:relative;z-index:2}
.rv-sym svg{width:2.1em;height:2.1em}
.rv-t-legendary .rv-sym{background:#fff3c4}
.rv-banner{position:relative;display:inline-block;max-width:calc(100% - 2em);font:400 1.55em/1 'Lilita One','Passion One','Arial Black',Impact,sans-serif;letter-spacing:.05em;text-transform:uppercase}
.rv-bmain{position:relative;display:block;padding:.5em 1.1em .34em;background:#6b2d50;border:.11em solid #4a1d3a;border-radius:.28em;color:var(--tl);text-shadow:0 .07em 0 rgba(42,12,32,.75);box-shadow:inset 0 -.2em 0 rgba(0,0,0,.2),inset 0 .12em 0 rgba(255,255,255,.14);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border-bottom-color:var(--td)}
.rv-btail{position:absolute;top:.34em;bottom:-.3em;width:1.25em;background:#4f1f3d;border:.1em solid #4a1d3a}
.rv-btail-l{left:-.82em;clip-path:polygon(0 0,100% 0,100% 100%,0 100%,38% 50%)}
.rv-btail-r{right:-.82em;clip-path:polygon(0 0,100% 0,62% 50%,100% 100%,0 100%)}
.rv-name{max-width:100%;background:#fbf1dc;border:.09em solid #4a1d3a;border-radius:.5em;padding:.26em .8em .2em;font:400 1.75em/1.08 'Lilita One','Passion One','Arial Black',Impact,sans-serif;color:#4a1d3a;box-shadow:0 .12em 0 #4a1d3a;overflow-wrap:anywhere}
.rv-dest{max-width:100%;font:italic 600 1.02em/1.25 'Lora',Georgia,'Times New Roman',serif;color:#fff6e2;text-shadow:0 1px 2px rgba(58,20,44,.75),0 0 8px rgba(58,20,44,.45);padding:0 .4em}
.rv-btns{display:flex;gap:.8em;width:100%;justify-content:center;margin-top:.25em;pointer-events:none}
.rv-done .rv-btns{pointer-events:auto}
.rv-btn{flex:1 1 0;min-width:0;max-width:10.5em;min-height:44px;padding:.42em .5em .34em;font:400 1.4em/1 'Lilita One','Passion One','Arial Black',Impact,sans-serif;letter-spacing:.04em;text-transform:uppercase;color:#4a1d3a;border:.11em solid #4a1d3a;border-radius:.55em;box-shadow:0 .16em 0 #4a1d3a;cursor:pointer;-webkit-appearance:none;appearance:none;margin:0}
.rv-later{background:#fbf1dc}
.rv-equip{background:linear-gradient(#ffe066,#f7c22f 60%,#eea91f)}
.rv-btn:active{transform:translateY(.12em);box-shadow:0 .04em 0 #4a1d3a}
.rv-btn:focus-visible,.rv-skip:focus-visible{outline:3px solid #fff;outline-offset:2px}
.rv-skip{position:absolute;top:calc(10px + env(safe-area-inset-top));right:calc(12px + env(safe-area-inset-right));min-width:72px;min-height:44px;padding:0 16px;font:400 17px/1 'Lilita One','Passion One','Arial Black',Impact,sans-serif;letter-spacing:.04em;text-transform:uppercase;color:#4a1d3a;background:#fbf1dc;border:2px solid #4a1d3a;border-radius:22px;box-shadow:0 3px 0 #4a1d3a;cursor:pointer;-webkit-appearance:none;appearance:none;z-index:5}
.rv-done .rv-skip{display:none}
.rv-port .rv-info{gap:.4em}
`;
