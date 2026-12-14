// River Chest art + opening animation. Self-contained: inline SVG, DOM and one injected <style id="chestart-css">.
// chestSVG() draws one static SVG (chest page; idle bob, metal glints, keyhole/seam glow when the parent is .chest-box.ready,
// rattle on tap). playReveal() builds the same art as stacked layers so the lid can swing on a real CSS 3D hinge.
import type { EraId, Tier } from '../types';
import { audio } from '../audio';

export const TIER_COLOR: Record<Tier, string> = { common: '#2bb6b0', rare: '#2f5fd0', epic: '#8b4fd9', legendary: '#f5b52e' };
const TIER_LIGHT: Record<Tier, string> = { common: '#a9f3ec', rare: '#c3d4ff', epic: '#e2cdff', legendary: '#ffd95e' };
const TIER_DARK: Record<Tier, string> = { common: '#157f7c', rare: '#1b3d99', epic: '#5b2aa6', legendary: '#c7821a' };
const TIER_LEVEL: Record<Tier, number> = { common: 0, rare: 1, epic: 2, legendary: 3 };

const NS = 'http://www.w3.org/2000/svg';
const PLUM = '#4a1d3a';
const ROPE = '#dcbb7e', ROPE_D = '#9c7440';
type P2 = [number, number];

interface Skin {
  body: string; bodyShade: string; bodyHi: string;
  lid: string; lidShade: string; lidHi: string;
  trim: string; trimShade: string; trimHi: string;
  lining: string; accent: string;
  ring: string; ringHi: string;
  gem: string;
  dome: number;   // lid height above the rim
  sq: number;     // 1 = round barrel, lower = boxier lid
  round: number;  // bottom corner rounding of the case
  lidStyle: 'tiles' | 'weave' | 'bands' | 'marble' | 'planks' | 'rivets' | 'ribbed' | 'smooth';
  bodyStyle: 'scroll' | 'weave' | 'bands' | 'inlay' | 'planks' | 'rivets' | 'ribbed' | 'seam';
  brackets: boolean; strap: boolean;
  rope?: boolean; grain?: boolean; curls?: boolean; gauge?: boolean; meander?: boolean; patina?: boolean; hard?: boolean; gloss?: boolean;
}

const SKINS_BASE: Record<Exclude<EraId, 'norse' | 'renaissance' | 'jazz'>, Skin> = {
  stone: { body: '#bd8d50', bodyShade: '#93673a', bodyHi: '#d9b074', lid: '#ae7f47', lidShade: '#845c30', lidHi: '#cfa163', trim: '#e6cb93', trimShade: '#c4a469', trimHi: '#f6e6bd', lining: '#6f4326', accent: '#b8492e', ring: '#c9995a', ringHi: '#ecca8f', gem: '#3fb7ad', dome: 46, sq: 0.85, round: 6, lidStyle: 'weave', bodyStyle: 'weave', brackets: false, strap: false, rope: true },
  bronze: { body: '#cb7550', bodyShade: '#a15538', bodyHi: '#e59a73', lid: '#bd6644', lidShade: '#934a30', lidHi: '#dc8964', trim: '#cf9b43', trimShade: '#a3762a', trimHi: '#eec676', lining: '#6a3628', accent: '#2f6fa8', ring: '#cf9b43', ringHi: '#f3d48a', gem: '#2fa3c0', dome: 56, sq: 1, round: 4, lidStyle: 'bands', bodyStyle: 'bands', brackets: false, strap: false, patina: true },
  ancient: { body: '#f0e9dd', bodyShade: '#cdc3b1', bodyHi: '#ffffff', lid: '#e8e0d2', lidShade: '#c4b9a6', lidHi: '#ffffff', trim: '#d6a23c', trimShade: '#a87a22', trimHi: '#f8dc80', lining: '#8c2e2a', accent: '#b8392e', ring: '#e2b33d', ringHi: '#fbe9a4', gem: '#c2372f', dome: 42, sq: 0.7, round: 2, lidStyle: 'marble', bodyStyle: 'inlay', brackets: false, strap: false, meander: true },
  middle: { body: '#1f8f88', bodyShade: '#146a69', bodyHi: '#3ab8ab', lid: '#cb523b', lidShade: '#9d392b', lidHi: '#e67c60', trim: '#f2b632', trimShade: '#cc8c1e', trimHi: '#ffdc72', lining: '#b23a30', accent: '#f2b632', ring: '#f2b632', ringHi: '#ffe58f', gem: '#d8432e', dome: 68, sq: 1, round: 3, lidStyle: 'tiles', bodyStyle: 'scroll', brackets: true, strap: false },
  sail: { body: '#70462a', bodyShade: '#50301b', bodyHi: '#91603b', lid: '#7c4f2f', lidShade: '#58361f', lidHi: '#9d6d43', trim: '#dca844', trimShade: '#ae7e29', trimHi: '#f7d37a', lining: '#7c2a2c', accent: '#dcc591', ring: '#dca844', ringHi: '#fbe39a', gem: '#2f6fd0', dome: 62, sq: 1, round: 3, lidStyle: 'planks', bodyStyle: 'planks', brackets: true, strap: false, grain: true, curls: true },
  steam: { body: '#3f6457', bodyShade: '#2b463d', bodyHi: '#5d8676', lid: '#3a5d51', lidShade: '#28433a', lidHi: '#55806f', trim: '#d8a846', trimShade: '#a87b2a', trimHi: '#f3cf78', lining: '#3b2a2c', accent: '#d8a846', ring: '#d8a846', ringHi: '#f9e09a', gem: '#d8432e', dome: 38, sq: 0.5, round: 2, lidStyle: 'rivets', bodyStyle: 'rivets', brackets: true, strap: false, gauge: true },
  modern: { body: '#2f72bb', bodyShade: '#224f88', bodyHi: '#5596de', lid: '#2b69ae', lidShade: '#1e497d', lidHi: '#4f8dd3', trim: '#bcc7d1', trimShade: '#8b98a5', trimHi: '#f4f7fa', lining: '#25344b', accent: '#f08a2c', ring: '#dfe6ec', ringHi: '#ffffff', gem: '#f08a2c', dome: 32, sq: 0.42, round: 12, lidStyle: 'ribbed', bodyStyle: 'ribbed', brackets: false, strap: false, gloss: true },
  future: { body: '#f4f0e7', bodyShade: '#d5cec1', bodyHi: '#ffffff', lid: '#f8f4ec', lidShade: '#d9d2c4', lidHi: '#ffffff', trim: '#f08a2c', trimShade: '#c96a18', trimHi: '#ffb872', lining: '#ffdf9c', accent: '#f08a2c', ring: '#fbf7ef', ringHi: '#ffffff', gem: '#55e6f2', dome: 78, sq: 1, round: 30, lidStyle: 'smooth', bodyStyle: 'seam', brackets: false, strap: false, hard: true, gloss: true },
};
const SKINS: Record<EraId, Skin> = {
  ...SKINS_BASE,
  // Norse: tarred oak planks with iron straps and amber
  norse: { body: '#6b4a30', bodyShade: '#4a321f', bodyHi: '#8c6643', lid: '#5f4129', lidShade: '#422c1b', lidHi: '#805c3b', trim: '#8f9aa3', trimShade: '#646e77', trimHi: '#c9d1d7', lining: '#6c2a22', accent: '#c8432e', ring: '#9aa4ac', ringHi: '#dde3e7', gem: '#e3a22a', dome: 50, sq: 0.8, round: 3, lidStyle: 'planks', bodyStyle: 'bands', brackets: true, strap: true, grain: true },
  // Renaissance: walnut cassone with gilded scrolls and a lapis gem
  renaissance: { body: '#7a3b2c', bodyShade: '#58281d', bodyHi: '#9c5741', lid: '#86432f', lidShade: '#5f2d20', lidHi: '#a86048', trim: '#e0b450', trimShade: '#b0862e', trimHi: '#f8dc8a', lining: '#2f4f8a', accent: '#e0b450', ring: '#e0b450', ringHi: '#fde7a0', gem: '#2f5fc0', dome: 44, sq: 0.72, round: 2, lidStyle: 'marble', bodyStyle: 'scroll', brackets: false, strap: false, curls: true },
  // Jazz Age: black lacquer with chrome deco ribs and an emerald
  jazz: { body: '#22252b', bodyShade: '#14161a', bodyHi: '#3c414a', lid: '#2a2d34', lidShade: '#191b20', lidHi: '#464b55', trim: '#d9c27a', trimShade: '#a8924c', trimHi: '#f6e7aa', lining: '#7a1f2e', accent: '#d9c27a', ring: '#d8dde2', ringHi: '#ffffff', gem: '#2bb37a', dome: 36, sq: 0.5, round: 6, lidStyle: 'ribbed', bodyStyle: 'ribbed', brackets: false, strap: false, gloss: true },
};

// ---------- colour + geometry helpers (viewBox 0 0 320 260) ----------
const hex = (c: string): number[] => { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
function mix(a: string, b: string, t: number): string { const x = hex(a), y = hex(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join(''); }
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
const quadF = (x0: number, x1: number, y0: number, y1: number) => pathOf([front(x0, y0), front(x1, y0), front(x1, y1), front(x0, y1)]);
const quadS = (d0: number, d1: number, y0: number, y1: number) => pathOf([side(d0, y0), side(d1, y0), side(d1, y1), side(d0, y1)]);
const segF = (x0: number, y0: number, x1: number, y1: number) => pathOf([front(x0, y0), front(x1, y1)], false);
const segS = (d0: number, y0: number, d1: number, y1: number) => pathOf([side(d0, y0), side(d1, y1)], false);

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

/** One chest drawing: markup per layer plus the shared ids. `metal` collects the shapes the glint sweeps across. */
interface Art { id: string; sk: Skin; metal: string[]; era: EraId }
const M = (a: Art, f: 'mt' | 'mv' | 'bf' | 'bs' | 'lf' | 'gm' | 'rg') => `url(#${a.id}${f})`;
const rivet = (a: Art, p: P2, r = 3.2) => `<circle cx="${n1(p[0])}" cy="${n1(p[1])}" r="${r}" fill="${a.sk.trimHi}" stroke="${PLUM}" stroke-width="1.5"/><circle cx="${n1(p[0] - r * 0.3)}" cy="${n1(p[1] - r * 0.3)}" r="${n1(r * 0.35)}" fill="#fff" opacity="0.8"/>`;
const gem = (a: Art, p: P2, r = 4) => `<circle cx="${n1(p[0])}" cy="${n1(p[1])}" r="${n1(r + 1.4)}" fill="${a.sk.trimShade}" stroke="${PLUM}" stroke-width="1.5"/><circle cx="${n1(p[0])}" cy="${n1(p[1])}" r="${r}" fill="${M(a, 'gm')}" stroke="${PLUM}" stroke-width="1.2"/><path d="M${n1(p[0] - r * 0.55)},${n1(p[1] - r * 0.1)}a${n1(r * 0.55)},${n1(r * 0.55)} 0 0 1 ${n1(r * 0.6)},-${n1(r * 0.5)}" fill="none" stroke="#fff" stroke-width="${n1(Math.max(1, r * 0.32))}" stroke-linecap="round" opacity="0.9"/>`;
/** metal band: gradient fill, outline, top highlight; recorded for the glint */
function metalBand(a: Art, d: string, vertical = false, sw = 2): string { a.metal.push(d); return fill(d, M(a, vertical ? 'mv' : 'mt'), sw); }
function rope(d: string, w = 5.6): string {
  return line(d, PLUM, w + 3) + line(d, ROPE, w) + `<path d="${d}" fill="none" stroke="${ROPE_D}" stroke-width="${w}" stroke-dasharray="2.2 2.9" opacity="0.85"/>` + line(d, '#f6e2b4', 1.2, 0.55);
}
const knot = (p: P2) => `<ellipse cx="${n1(p[0])}" cy="${n1(p[1])}" rx="6" ry="5" fill="${ROPE}" stroke="${PLUM}" stroke-width="2"/><path d="M${n1(p[0] - 3.5)},${n1(p[1] - 2)}q3.5,4 7,0" fill="none" stroke="${ROPE_D}" stroke-width="1.6"/>`;

/** faceted cushion-cut gem in the skin's gem colour */
function facetGem(a: Art, c: P2, r: number): string {
  const ring = (k: number, dx = 0, dy = 0): P2[] => Array.from({ length: 8 }, (_, i) => { const q = Math.PI / 8 + (i * Math.PI) / 4; return [c[0] + dx + Math.cos(q) * r * 1.12 * k, c[1] + dy + Math.sin(q) * r * k] as P2; });
  const o = ring(1), t = ring(0.52, -r * 0.08, -r * 0.1);
  let s = fill(pathOf(o), M(a, 'gm'), 1.6);
  s += o.map((p, i) => line(pathOf([p, t[i]], false), PLUM, 0.8, 0.4)).join('');
  s += tone(pathOf(t), '#ffffff', 0.32) + `<path d="${pathOf(t)}" fill="none" stroke="${PLUM}" stroke-width="0.8" opacity="0.4"/>`;
  s += `<ellipse cx="${n1(c[0] - r * 0.38)}" cy="${n1(c[1] - r * 0.42)}" rx="${n1(r * 0.28)}" ry="${n1(r * 0.18)}" fill="#fff" opacity="0.9" transform="rotate(-30 ${n1(c[0] - r * 0.38)} ${n1(c[1] - r * 0.42)})"/>`;
  return s;
}
/** four-point twinkle star; animated by .ch-twinkle */
const twinkle = (p: P2, r: number, delay: number) => `<path class="ch-twinkle" style="animation-delay:${delay}s" d="M${n1(p[0])},${n1(p[1] - r)}Q${n1(p[0] + r * 0.18)},${n1(p[1] - r * 0.18)} ${n1(p[0] + r)},${n1(p[1])}Q${n1(p[0] + r * 0.18)},${n1(p[1] + r * 0.18)} ${n1(p[0])},${n1(p[1] + r)}Q${n1(p[0] - r * 0.18)},${n1(p[1] + r * 0.18)} ${n1(p[0] - r)},${n1(p[1])}Q${n1(p[0] - r * 0.18)},${n1(p[1] - r * 0.18)} ${n1(p[0])},${n1(p[1] - r)}Z" fill="#fffbe6"/>`;
/** ornate metal guard on a front corner (cx, cy: 0 = left/top, 1 = right/bottom) with a set gem */
function cornerGuard(a: Art, cx: number, cy: number): string {
  const P = (x: number, y: number) => front(cx ? 1 - x : x, cy ? 1 - y : y);
  const pts = [P(0, 0), P(0.13, 0), P(0.1, 0.05), P(0.05, 0.075), P(0.032, 0.16), P(0, 0.25)];
  const d = roundPoly(pts, [3, 2, 5, 4, 3, 2]);
  return metalBand(a, d, false, 2.2) + line(roundPoly([P(0.012, 0.03), P(0.085, 0.03), P(0.04, 0.05), P(0.02, 0.15)], [1, 2, 3, 1]), '#fff', 1.2, 0.45) + gem(a, P(0.026, 0.06), 2.8);
}
/** bun feet under the case; drawn behind the body so only their lower half shows */
function feetMarkup(a: Art): string {
  return ([[88, 239], [276, 239], [52, 217]] as P2[]).map(([x, y]) => { a.metal.push(`M${x - 13},${y - 8}h26v16h-26z`); return `<ellipse cx="${x}" cy="${y}" rx="13" ry="8" fill="${M(a, 'mt')}" stroke="${PLUM}" stroke-width="2.4"/><ellipse cx="${x - 4}" cy="${y - 2}" rx="5" ry="2.2" fill="#fff" opacity="0.45"/>`; }).join('');
}

/** era signature standing on the lid crest (it tilts with the lid) */
const sc = (m: string, x: number, y: number, k: number) => `<g transform="translate(${n1(x)} ${n1(y)}) scale(${k}) translate(${n1(-x)} ${n1(-y)})">${m}</g>`;
function eraCrest(a: Art, th: number): string {
  const sk = a.sk, era = a.era, N = n1;
  const C = (xf: number): P2 => lidPt(sk, xf, th);
  let s = '';
  if (era === 'stone') {
    for (const m of [-1, 1]) {
      const b = C(m < 0 ? 0.03 : 0.97), x = b[0], y = b[1] + 4; const st0 = s; s = '';
      s += fill(`M${N(x)},${N(y)}C${N(x + m * 4)},${N(y - 16)} ${N(x + m * 18)},${N(y - 30)} ${N(x + m * 32)},${N(y - 26)}C${N(x + m * 22)},${N(y - 20)} ${N(x + m * 17)},${N(y - 8)} ${N(x + m * 15)},${N(y + 6)}Z`, '#f1e6c8', 2.4);
      s += line(`M${N(x + m * 4)},${N(y - 4)}C${N(x + m * 8)},${N(y - 16)} ${N(x + m * 18)},${N(y - 24)} ${N(x + m * 27)},${N(y - 24)}`, '#ffffff', 1.4, 0.85);
      s += line(`M${N(x + m * 2)},${N(y - 2)}l${N(m * 12)},1`, ROPE_D, 3.4) + line(`M${N(x + m * 2)},${N(y - 2)}l${N(m * 12)},1`, ROPE, 1.6);
      s = st0 + sc(s, x, y + 6, 1.35);
    }
    const c = C(0.5);
    for (const f of [{ dx: -9, col: '#b8492e', r: -24 }, { dx: 0, col: '#e2952a', r: 0 }, { dx: 9, col: '#1f9aa3', r: 24 }]) {
      const fx = c[0] + f.dx, fy = c[1] - 10;
      s += `<ellipse cx="${N(fx)}" cy="${N(fy)}" rx="3.8" ry="13" fill="${f.col}" stroke="${PLUM}" stroke-width="1.8" transform="rotate(${f.r} ${N(fx - f.dx * 0.3)} ${N(c[1] + 3)})"/>` + `<path d="M${N(fx)},${N(fy - 10)}V${N(fy + 8)}" stroke="#fff" stroke-width="1" opacity="0.5" transform="rotate(${f.r} ${N(fx - f.dx * 0.3)} ${N(c[1] + 3)})"/>`;
    }
  }
  if (era === 'bronze') {
    for (const m of [-1, 1]) {
      const b = C(m < 0 ? 0.05 : 0.95), x = b[0], y = b[1] + 3;
      const st0 = s; s = '';
      const d = `M${N(x)},${N(y)}c${N(m * 2)},-14 ${N(m * 16)},-20 ${N(m * 24)},-12c${N(m * 8)},8 ${N(m * 2)},18 ${N(m * -8)},15c${N(m * -8)},-2 ${N(m * -8)},-11 ${N(m * -1)},-12`;
      s += line(d, PLUM, 8.6) + line(d, sk.trim, 5.2) + line(d, sk.trimHi, 1.4, 0.8);
      s = st0 + sc(s, x, y, 1.3);
    }
    const c = C(0.5), cx = c[0], cy = c[1] - 4;
    for (let k = 0; k < 9; k++) { const q = -Math.PI + (k + 0.5) * Math.PI / 9; const d = `M${N(cx + Math.cos(q) * 10)},${N(cy + Math.sin(q) * 10)}L${N(cx + Math.cos(q) * 18)},${N(cy + Math.sin(q) * 18)}`; s += line(d, PLUM, 5.4) + line(d, sk.trim, 3); }
    s += `<circle cx="${N(cx)}" cy="${N(cy)}" r="10" fill="${M(a, 'rg')}" stroke="${PLUM}" stroke-width="2.4"/><circle cx="${N(cx)}" cy="${N(cy)}" r="4.2" fill="${sk.accent}" stroke="${PLUM}" stroke-width="1.4"/>`;
  }
  if (era === 'ancient') {
    const l = C(0.24), r = C(0.76), c = C(0.5); const st0 = s; s = '';
    s += fill(pathOf([[l[0], l[1] + 3], [r[0], r[1] + 3], [c[0], c[1] - 28]]), '#f6f1e6', 2.6);
    s += tone(pathOf([[l[0] + 14, l[1] - 1], [r[0] - 14, r[1] - 1], [c[0], c[1] - 20]]), sk.lidShade, 0.55);
    s += metalBand(a, pathOf([[l[0] - 3, l[1] + 4], [r[0] + 3, r[1] + 4], [r[0] + 3, r[1] - 3], [l[0] - 3, l[1] - 3]]), false, 2);
    s += gem(a, [c[0], c[1] - 10], 4.2);
    for (const q of [[c[0], c[1] - 31, 3.6], [l[0] - 1, l[1] - 6, 3], [r[0] + 1, r[1] - 6, 3]]) s += `<circle cx="${N(q[0])}" cy="${N(q[1])}" r="${q[2]}" fill="${M(a, 'mt')}" stroke="${PLUM}" stroke-width="1.8"/>`;
    s = st0 + sc(s, c[0], c[1] + 4, 1.3);
  }
  if (era === 'norse') {
    for (const m of [-1, 1]) {
      const b = C(m < 0 ? 0.04 : 0.96), x = b[0], y = b[1] + 4;
      const st0 = s; s = '';
      const neck = `M${N(x)},${N(y)}C${N(x)},${N(y - 14)} ${N(x + m * 6)},${N(y - 22)} ${N(x + m * 2)},${N(y - 32)}`;
      s += line(neck, PLUM, 11) + line(neck, '#5b6068', 7) + line(neck, '#aab3bb', 1.6, 0.7);
      s += fill(pathOf([[x - m * 4, y - 30], [x - m * 2, y - 41], [x + m * 10, y - 43], [x + m * 26, y - 36], [x + m * 21, y - 29], [x + m * 9, y - 30]]), '#6a7078', 2.2);
      s += line(`M${N(x + m)},${N(y - 42)}Q${N(x - m * 4)},${N(y - 50)} ${N(x - m * 9)},${N(y - 56)}`, PLUM, 5) + line(`M${N(x + m)},${N(y - 42)}Q${N(x - m * 4)},${N(y - 50)} ${N(x - m * 9)},${N(y - 56)}`, '#c9d1d7', 2.4);
      s += `<circle cx="${N(x + m * 9)}" cy="${N(y - 37)}" r="2" fill="${sk.accent}" stroke="${PLUM}" stroke-width="1"/>` + `<path d="M${N(x + m * 22)},${N(y - 31)}l${N(-m * 2)},4l${N(-m * 3)},-4M${N(x + m * 14)},${N(y - 30)}l${N(-m * 2)},4l${N(-m * 3)},-4" fill="#fff" stroke="${PLUM}" stroke-width="1"/>`;
      s = st0 + sc(s, x, y + 4, 1.55);
    }
  }
  if (era === 'middle') {
    for (const xf of [0.15, 0.32, 0.68, 0.85]) { const p = C(xf); s += `<rect x="${N(p[0] - 7)}" y="${N(p[1] - 6)}" width="14" height="11" rx="1.5" fill="#e3dccb" stroke="${PLUM}" stroke-width="2"/><path d="M${N(p[0] - 7)},${N(p[1] - 0.5)}h14M${N(p[0])},${N(p[1] - 6)}v5.5" stroke="${PLUM}" stroke-width="1" opacity="0.4"/>`; }
    const c = C(0.5), x = c[0], y = c[1];
    s += line(`M${N(x)},${N(y + 2)}V${N(y - 42)}`, PLUM, 4.6) + line(`M${N(x)},${N(y + 2)}V${N(y - 42)}`, sk.trim, 2.2);
    s += `<g class="ch-flag">` + fill(pathOf([[x, y - 42], [x + 30, y - 39], [x + 21, y - 33], [x + 30, y - 27], [x, y - 26]]), sk.lid, 2.2) + `<circle cx="${N(x + 9)}" cy="${N(y - 34)}" r="3" fill="${sk.trim}" stroke="${PLUM}" stroke-width="1.2"/></g>`;
    s += `<circle cx="${N(x)}" cy="${N(y - 43)}" r="3.2" fill="${M(a, 'rg')}" stroke="${PLUM}" stroke-width="1.6"/>`;
  }
  if (era === 'renaissance') {
    const c = C(0.5), x = c[0], y = c[1] + 2; const st0 = s; s = '';
    const mirror = (d: (m: number) => string) => d(-1) + d(1);
    const petal = (m: number) => `M${N(x)},${N(y - 6)}C${N(x - m * 2)},${N(y - 10)} ${N(x - m * 18)},${N(y - 8)} ${N(x - m * 16)},${N(y - 22)}C${N(x - m * 8)},${N(y - 22)} ${N(x - m * 5)},${N(y - 14)} ${N(x)},${N(y - 14)}Z`;
    s += mirror((m) => fill(petal(m), M(a, 'mt'), 2));
    s += fill(`M${N(x)},${N(y - 4)}C${N(x - 8)},${N(y - 14)} ${N(x - 4)},${N(y - 26)} ${N(x)},${N(y - 34)}C${N(x + 4)},${N(y - 26)} ${N(x + 8)},${N(y - 14)} ${N(x)},${N(y - 4)}Z`, M(a, 'mt'), 2.2);
    s += `<rect x="${N(x - 9)}" y="${N(y - 9)}" width="18" height="5" rx="2" fill="${M(a, 'rg')}" stroke="${PLUM}" stroke-width="1.8"/>` + gem(a, [x, y - 6.5], 2.2);
    for (const m of [-1, 1]) { const p = C(m < 0 ? 0.2 : 0.8), d = `M${N(p[0])},${N(p[1] + 2)}c0,-8 ${N(m * 9)},-12 ${N(m * 13)},-6c${N(m * 3)},5 ${N(m * -3)},8 ${N(m * -6)},5`; s += line(d, PLUM, 6.2) + line(d, sk.trim, 3.2); }
    s = st0 + sc(s, x, y + 2, 1.45);
  }
  if (era === 'sail') {
    const c = C(0.5), cx = c[0], cy = c[1] - 10, R = 13; const st0 = s; s = '';
    for (let k = 0; k < 8; k++) { const q = (k * Math.PI) / 4, ex = cx + Math.cos(q) * (R + 6), ey = cy + Math.sin(q) * (R + 6); const d = `M${N(cx)},${N(cy)}L${N(ex)},${N(ey)}`; s += line(d, PLUM, 5.2) + line(d, sk.trim, 2.8) + `<circle cx="${N(ex)}" cy="${N(ey)}" r="2.8" fill="${sk.trimHi}" stroke="${PLUM}" stroke-width="1.4"/>`; }
    s += `<circle cx="${N(cx)}" cy="${N(cy)}" r="${R}" fill="none" stroke="${PLUM}" stroke-width="7"/><circle cx="${N(cx)}" cy="${N(cy)}" r="${R}" fill="none" stroke="${sk.trim}" stroke-width="3.6"/>`;
    s += `<circle cx="${N(cx)}" cy="${N(cy)}" r="5" fill="${M(a, 'rg')}" stroke="${PLUM}" stroke-width="2"/><circle cx="${N(cx)}" cy="${N(cy)}" r="1.8" fill="${sk.lining}"/>`;
    s = st0 + sc(s, cx, cy + R, 1.4);
  }
  if (era === 'steam') {
    for (const xf of [0.2, 0.8]) {
      const p = C(xf), x = p[0], y = p[1] + 3;
      s += `<rect x="${N(x - 5.5)}" y="${N(y - 24)}" width="11" height="27" rx="2" fill="${M(a, 'mv')}" stroke="${PLUM}" stroke-width="2.2"/><rect x="${N(x - 8)}" y="${N(y - 28)}" width="16" height="6" rx="2.5" fill="${M(a, 'mt')}" stroke="${PLUM}" stroke-width="2"/><rect x="${N(x - 6.5)}" y="${N(y - 12)}" width="13" height="4" rx="1.5" fill="${M(a, 'mt')}" stroke="${PLUM}" stroke-width="1.6"/>`;
      [0, 0.9, 1.8].forEach((dl) => { s += `<circle class="ch-puff" style="animation-delay:${dl}s" cx="${N(x)}" cy="${N(y - 30)}" r="5" fill="#f4f1e8"/>`; });
    }
    const c = C(0.5), x = c[0], y = c[1];
    s += `<rect x="${N(x - 2.6)}" y="${N(y - 12)}" width="5.2" height="14" fill="${M(a, 'mv')}" stroke="${PLUM}" stroke-width="1.8"/><circle cx="${N(x)}" cy="${N(y - 15)}" r="7" fill="${M(a, 'mt')}" stroke="${PLUM}" stroke-width="2"/><circle cx="${N(x)}" cy="${N(y - 15)}" r="4.4" fill="#f6ecd2" stroke="${PLUM}" stroke-width="1.2"/><path d="M${N(x)},${N(y - 15)}l3,-2.4" stroke="#d8432e" stroke-width="1.6" stroke-linecap="round"/>`;
  }
  if (era === 'modern') {
    const c = C(0.5), x = c[0], y = c[1]; const st0 = s; s = '';
    s += `<circle class="ch-beacon" cx="${N(x)}" cy="${N(y - 5)}" r="16" fill="#ff6a4a"/><rect x="${N(x - 12)}" y="${N(y - 3)}" width="24" height="6" rx="2" fill="${M(a, 'mt')}" stroke="${PLUM}" stroke-width="2"/><path d="M${N(x - 8.5)},${N(y - 3)}a8.5,8.5 0 0 1 17,0Z" fill="#e8452e" stroke="${PLUM}" stroke-width="2"/><path d="M${N(x - 5)},${N(y - 7)}a5,5 0 0 1 5,-3" stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round" opacity="0.8"/>`;
    s = st0 + sc(s, x, y + 3, 1.35);
    const p = C(0.84);
    s += line(`M${N(p[0])},${N(p[1] + 2)}V${N(p[1] - 22)}`, PLUM, 4) + line(`M${N(p[0])},${N(p[1] + 2)}V${N(p[1] - 22)}`, sk.trim, 1.8) + `<circle cx="${N(p[0])}" cy="${N(p[1] - 23)}" r="3" fill="${sk.accent}" stroke="${PLUM}" stroke-width="1.4"/>`;
  }
  if (era === 'jazz') {
    const c = C(0.5), cx = c[0], cy = c[1] - 8; const st0 = s; s = '';
    for (let k = 0; k < 7; k++) {
      const q0 = (-170 + k * 22.5) * Math.PI / 180, q1 = (-170 + (k + 1) * 22.5) * Math.PI / 180, R = 30;
      s += fill(pathOf([[cx, cy], [cx + Math.cos(q0) * R, cy + Math.sin(q0) * R], [cx + Math.cos(q1) * R, cy + Math.sin(q1) * R]]), k % 2 ? sk.trimHi : sk.trim, 1.6);
    }
    s += fill(roundPoly([[cx - 14, cy + 6], [cx + 14, cy + 6], [cx + 10, cy - 2], [cx - 10, cy - 2]], [2, 2, 1, 1]), M(a, 'mt'), 2) + fill(roundPoly([[cx - 18, cy + 12], [cx + 18, cy + 12], [cx + 14, cy + 5], [cx - 14, cy + 5]], [2, 2, 1, 1]), M(a, 'mt'), 2);
    s += gem(a, [cx, cy - 4], 3.6);
    s = st0 + sc(s, cx, cy + 12, 1.3);
  }
  if (era === 'future') {
    const c = C(0.5), x = c[0], y = c[1], cy = y - 26;
    s += `<g class="ch-float">`;
    for (const xf of [0.3, 0.7]) { const p = C(xf); s += line(`M${N(p[0])},${N(p[1] + 2)}V${N(cy + 3)}`, '#7ee7ff', 2.2, 0.8); }
    s += `<ellipse cx="${N(x)}" cy="${N(cy)}" rx="46" ry="9" fill="none" stroke="#59e6ff" stroke-width="7" opacity="0.28"/><ellipse cx="${N(x)}" cy="${N(cy)}" rx="46" ry="9" fill="none" stroke="${PLUM}" stroke-width="5.4"/><ellipse cx="${N(x)}" cy="${N(cy)}" rx="46" ry="9" fill="none" stroke="${sk.trim}" stroke-width="3"/><ellipse cx="${N(x)}" cy="${N(cy)}" rx="46" ry="9" fill="none" stroke="#fff" stroke-width="1" opacity="0.7" stroke-dasharray="6 9"/>`;
    for (const q of [-46, 46]) s += `<circle cx="${N(x + q)}" cy="${N(cy)}" r="4" fill="#59e6ff" stroke="${PLUM}" stroke-width="1.6"/>`;
    s += `<circle cx="${N(x)}" cy="${N(cy - 9)}" r="3.4" fill="#fff" stroke="${PLUM}" stroke-width="1.4"/></g>`;
  }
  return s;
}
/** era marks on the case front: cave-paint hands, luggage stickers */
function eraBody(a: Art): string {
  const N = n1; let s = '';
  if (a.era === 'stone') {
    const hand = (c: P2, sc: number, rot: number) => `<g transform="translate(${N(c[0])} ${N(c[1])}) rotate(${rot}) scale(${sc})" fill="#b8492e" opacity="0.88"><ellipse cx="0" cy="3" rx="6.5" ry="7"/><rect x="-7.6" y="-9" width="3.2" height="10" rx="1.6" transform="rotate(-14 -6 -4)"/><rect x="-3.4" y="-13" width="3.2" height="12" rx="1.6"/><rect x="0.8" y="-13" width="3.2" height="12" rx="1.6"/><rect x="4.8" y="-10" width="3.2" height="10" rx="1.6" transform="rotate(14 6.4 -5)"/><rect x="-11.6" y="0" width="3.2" height="8" rx="1.6" transform="rotate(-62 -10 4)"/></g>`;
    s += hand(front(0.11, 0.5), 0.9, -8) + hand(front(0.9, 0.42), 0.8, 10) + hand(front(0.82, 0.74), 0.62, -14);
  }
  if (a.era === 'modern') {
    for (const [x, y, w, h, c, r] of [[0.1, 0.34, 36, 22, '#f08a2c', -8], [0.86, 0.3, 30, 30, '#fff', 7], [0.09, 0.7, 30, 20, '#31b6a6', 5], [0.88, 0.7, 34, 18, '#ffd23f', -5]] as [number, number, number, number, string, number][]) {
      const p = front(x, y); s += `<rect x="${N(p[0] - w / 2)}" y="${N(p[1] - h / 2)}" width="${w}" height="${h}" rx="4" fill="${c}" stroke="${PLUM}" stroke-width="1.8" transform="rotate(${r} ${N(p[0])} ${N(p[1])})"/><path d="M${N(p[0] - w / 2 + 6)},${N(p[1])}h${w - 12}" stroke="${PLUM}" stroke-width="2" opacity="0.45" stroke-linecap="round" transform="rotate(${r} ${N(p[0])} ${N(p[1])})"/>`;
    }
  }
  return s;
}

function defsMarkup(a: Art): string {
  const { id, sk } = a;
  const st = (o: number, c: string, op = 1) => `<stop offset="${o}" stop-color="${c}"${op < 1 ? ` stop-opacity="${op}"` : ''}/>`;
  let s = '<defs>';
  s += `<linearGradient id="${id}bf" x1="0" y1="0" x2="0" y2="1">${st(0, sk.bodyHi)}${st(0.28, sk.body)}${st(0.72, sk.body)}${st(1, sk.bodyShade)}</linearGradient>`;
  s += `<linearGradient id="${id}bs" x1="0" y1="0" x2="0" y2="1">${st(0, mix(sk.bodyShade, sk.body, 0.3))}${st(0.6, sk.bodyShade)}${st(1, mix(sk.bodyShade, PLUM, 0.28))}</linearGradient>`;
  s += `<linearGradient id="${id}lf" x1="0" y1="0" x2="0" y2="1">${st(0, sk.lidHi)}${st(0.45, sk.lid)}${st(1, sk.lidShade)}</linearGradient>`;
  s += `<linearGradient id="${id}mt" x1="0" y1="0" x2="0" y2="1">${st(0, sk.trimHi)}${st(0.42, sk.trim)}${st(1, sk.trimShade)}</linearGradient>`;
  s += `<linearGradient id="${id}mv" x1="0" y1="0" x2="1" y2="0">${st(0, sk.trimShade)}${st(0.32, sk.trimHi)}${st(0.6, sk.trim)}${st(1, sk.trimShade)}</linearGradient>`;
  s += `<linearGradient id="${id}rg" x1="0" y1="0" x2="0.3" y2="1">${st(0, sk.ringHi)}${st(0.5, sk.ring)}${st(1, mix(sk.ring, PLUM, 0.3))}</linearGradient>`;
  s += `<radialGradient id="${id}gm" cx="0.35" cy="0.3" r="0.75">${st(0, '#ffffff')}${st(0.3, mix(sk.gem, '#ffffff', 0.35))}${st(0.7, sk.gem)}${st(1, mix(sk.gem, PLUM, 0.45))}</radialGradient>`;
  s += `<radialGradient id="${id}sh" cx="0.5" cy="0.5" r="0.5">${st(0, PLUM, 0.42)}${st(0.6, PLUM, 0.2)}${st(1, PLUM, 0)}</radialGradient>`;
  s += `<linearGradient id="${id}gl" x1="0" y1="0" x2="1" y2="0">${st(0, '#ffffff', 0)}${st(0.5, '#ffffff', 0.85)}${st(1, '#ffffff', 0)}</linearGradient>`;
  s += `<radialGradient id="${id}kg" cx="0.5" cy="0.5" r="0.5"><stop offset="0" style="stop-color:var(--seam,#ffe27a);stop-opacity:.95"/><stop offset="1" style="stop-color:var(--seam,#ffe27a);stop-opacity:0"/></radialGradient>`;
  s += `<linearGradient id="${id}bm" x1="0" y1="1" x2="0" y2="0"><stop offset="0" style="stop-color:#fffbe8;stop-opacity:.95"/><stop offset="0.25" style="stop-color:var(--seam,#ffe27a);stop-opacity:.75"/><stop offset="1" style="stop-color:var(--seam,#ffe27a);stop-opacity:0"/></linearGradient>`;
  s += `<radialGradient id="${id}g" cx="50%" cy="78%" r="62%"><stop offset="0" stop-color="#fffbe0" stop-opacity="0.98"/><stop offset="0.45" style="stop-color:var(--seam,#ffd966);stop-opacity:.75"/><stop offset="1" style="stop-color:var(--seam,#ffb52e);stop-opacity:0"/></radialGradient>`;
  s += `<radialGradient id="${id}a" cx="50%" cy="50%" r="50%">${st(0.3, sk.hard ? sk.gem : sk.accent, 0.55)}${st(1, sk.hard ? sk.gem : sk.accent, 0)}</radialGradient>`;
  s += `<clipPath id="${id}o"><path d="M-40,-60H360V130H72L34,112H-40Z"/></clipPath>`;
  return s + '</defs>';
}

function bodyMarkup(a: Art): string {
  const sk = a.sk, id = a.id, r = sk.round;
  const A = front(0, 0), B = front(1, 0), A2 = front(0, 1), B2 = front(1, 1), C = side(1, 0), C2 = side(1, 1);
  const frontD = roundPoly([A, B, B2, A2], [0, 0, r, r]);
  const sideD = roundPoly([C, A, A2, C2], [0, 0, r, r]);
  let s = '';
  // inside of the case, seen when the lid is back
  s += fill(pathOf([C, [254, 112], B, A]), sk.lining, 3);
  s += tone(pathOf([C, [254, 112], [262, 116], [44, 116]]), PLUM, 0.4);
  s += tone(pathOf([A, B, [284, 126], [70, 126]]), '#fff', 0.12);
  // side face
  s += `<clipPath id="${id}s"><path d="${sideD}"/></clipPath><clipPath id="${id}f"><path d="${frontD}"/></clipPath>`;
  s += fill(sideD, M(a, 'bs'), 3);
  let sd = '';
  if (sk.bodyStyle === 'weave') { for (let i = 1; i < 5; i++) sd += line(segS(i / 5, 0, i / 5, 1), PLUM, 1.5, 0.35); for (let j = 1; j < 6; j++) sd += line(segS(0, j / 6, 1, j / 6), PLUM, 1.5, 0.35); }
  if (sk.bodyStyle === 'planks') for (const y of [0.38, 0.64]) sd += line(segS(0, y, 1, y), PLUM, 1.8, 0.5);
  if (sk.grain) for (let k = 0; k < 6; k++) { const y = 0.1 + k * 0.15; sd += line(`M${pp(side(0, y))}Q${pp(side(0.5, y + 0.035))} ${pp(side(1, y - 0.01))}`, PLUM, 1, 0.22); }
  if (sk.bodyStyle === 'ribbed') for (let i = 1; i < 4; i++) sd += line(segS(i / 4, 0.16, i / 4, 0.84), PLUM, 1.6, 0.35);
  if (sk.bodyStyle === 'bands') sd += tone(quadS(0, 1, 0.44, 0.58), sk.accent, 0.75);
  if (sk.bodyStyle === 'inlay') sd += line(pathOf([side(0.18, 0.24), side(0.82, 0.24), side(0.82, 0.78), side(0.18, 0.78)]), sk.accent, 3, 0.8);
  if (sk.bodyStyle !== 'seam') { sd += metalBand(a, quadS(0, 1, 0, 0.13)); sd += metalBand(a, quadS(0, 1, 0.87, 1)); }
  else sd += tone(quadS(0, 1, 0, 0.07), sk.trimShade, 1);
  if (sk.hard) sd += line(segS(0.02, 0.5, 0.98, 0.5), sk.gem, 6, 0.25) + `<path class="ch-hl" d="${segS(0.02, 0.5, 0.98, 0.5)}" fill="none" stroke="${sk.gem}" stroke-width="2.2" stroke-linecap="round"/>`;
  s += `<g clip-path="url(#${id}s)">${sd}</g>`;
  if (sk.rope) { s += rope(segS(0, 0.5, 1, 0.5)); s += rope(segS(0.5, 0, 0.5, 1)); s += knot(side(0.5, 0.5)); }
  if (sk.bodyStyle === 'planks') {
    // rope becket handle between two brass cleats
    const h0 = side(0.26, 0.34), h1 = side(0.76, 0.34), hc = side(0.5, 0.78);
    s += rope(`M${pp(h0)}Q${pp(hc)} ${pp(h1)}`, 4.6);
    for (const p of [h0, h1]) s += `<rect x="${n1(p[0] - 5)}" y="${n1(p[1] - 6)}" width="10" height="12" rx="2.5" fill="${M(a, 'mt')}" stroke="${PLUM}" stroke-width="1.8"/>` + rivet(a, p, 2.2);
  }
  if (sk.bodyStyle === 'rivets') for (let i = 0; i < 3; i++) { s += rivet(a, side(0.2 + i * 0.3, 0.065), 2.4); s += rivet(a, side(0.2 + i * 0.3, 0.935), 2.4); }
  if (sk.gauge) {
    const g = side(0.5, 0.5);
    s += `<circle cx="${n1(g[0])}" cy="${n1(g[1])}" r="11" fill="${M(a, 'mt')}" stroke="${PLUM}" stroke-width="2.2"/><circle cx="${n1(g[0])}" cy="${n1(g[1])}" r="7.4" fill="#f6ecd2" stroke="${PLUM}" stroke-width="1.4"/>`;
    for (const ang of [-200, -150, -100, -50, 0]) { const q = (ang * Math.PI) / 180; s += `<path d="M${n1(g[0] + Math.cos(q) * 5)},${n1(g[1] + Math.sin(q) * 5)}L${n1(g[0] + Math.cos(q) * 6.6)},${n1(g[1] + Math.sin(q) * 6.6)}" stroke="${PLUM}" stroke-width="1.1"/>`; }
    s += `<path d="M${n1(g[0])},${n1(g[1])}L${n1(g[0] + 4.6)},${n1(g[1] - 3)}" stroke="#d8432e" stroke-width="1.8" stroke-linecap="round"/><circle cx="${n1(g[0])}" cy="${n1(g[1])}" r="1.6" fill="${PLUM}"/>`;
    s += line(`M${pp(side(0.12, 0.28))}H${n1(g[0] - 4)}V${n1(g[1] - 10)}`, PLUM, 5.5) + line(`M${pp(side(0.12, 0.28))}H${n1(g[0] - 4)}V${n1(g[1] - 10)}`, sk.trim, 3);
  }
  // front face
  s += fill(frontD, M(a, 'bf'), 3);
  let fd = '';
  fd += tone(quadF(0, 1, 0.13, 0.19), sk.bodyHi, 0.5);
  fd += tone(quadF(0, 1, 0.76, 0.87), sk.bodyShade, 0.45);
  if (sk.bodyStyle === 'weave') {
    for (let i = 1; i < 14; i++) fd += line(segF(i / 14, 0, i / 14, 1), PLUM, 1.5, 0.32);
    for (let j = 1; j < 7; j++) fd += line(segF(0, j / 7, 1, j / 7), PLUM, 1.5, 0.32);
    for (let i = 0; i < 14; i++) for (let j = 0; j < 7; j++) if ((i + j) % 2 === 0) fd += tone(pathOf([front((i + 0.2) / 14, (j + 0.2) / 7), front((i + 0.8) / 14, (j + 0.2) / 7), front((i + 0.8) / 14, (j + 0.45) / 7), front((i + 0.2) / 14, (j + 0.45) / 7)]), sk.bodyHi, 0.45);
  }
  if (sk.bodyStyle === 'bands') {
    fd += tone(quadF(0, 1, 0.3, 0.36), '#f6e7c6', 0.9); fd += tone(quadF(0, 1, 0.66, 0.72), '#f6e7c6', 0.9);
    fd += tone(quadF(0, 1, 0.4, 0.62), sk.accent, 0.9);
    fd += tone(quadF(0, 1, 0.4, 0.45), '#fff', 0.18);
    const z: P2[] = []; for (let i = 0; i <= 22; i++) z.push(front(i / 22, i % 2 ? 0.45 : 0.57));
    fd += line(pathOf(z, false), '#f6e7c6', 3);
  }
  if (sk.bodyStyle === 'inlay') {
    fd += line('M96,150 q30,18 22,44 M250,152 q-16,30 6,62 M120,228 q14,-16 40,-10 M200,160 q20,8 30,30', '#a79d8c', 1.6, 0.6);
    // fluted corner pilasters
    for (const x0 of [0.015, 0.905]) { fd += fill(quadF(x0, x0 + 0.08, 0.1, 0.9), sk.bodyHi, 1.6); for (let k = 1; k < 4; k++) fd += line(segF(x0 + k * 0.02, 0.14, x0 + k * 0.02, 0.86), sk.bodyShade, 1.6, 0.9); }
    fd += line(pathOf([front(0.12, 0.26), front(0.88, 0.26), front(0.88, 0.76), front(0.12, 0.76)]), sk.accent, 4.5);
    for (const [x, y] of [[0.12, 0.26], [0.88, 0.26], [0.88, 0.76], [0.12, 0.76]] as P2[]) { const c = front(x, y); fd += `<rect x="${n1(c[0] - 6)}" y="${n1(c[1] - 6)}" width="12" height="12" fill="${sk.accent}" stroke="${PLUM}" stroke-width="1.6"/>`; }
  }
  if (sk.bodyStyle === 'planks') for (const y of [0.38, 0.64]) fd += line(segF(0, y, 1, y), PLUM, 2, 0.55) + line(segF(0, y + 0.012, 1, y + 0.012), sk.bodyHi, 1.2, 0.5);
  if (sk.grain) for (let k = 0; k < 9; k++) { const y = 0.16 + k * 0.08 + (k % 3) * 0.01, w = k % 2 ? 0.02 : -0.018; fd += line(`M${pp(front(0, y))}C${pp(front(0.3, y + w))} ${pp(front(0.6, y - w))} ${pp(front(1, y + w * 0.5))}`, PLUM, 1, 0.2); }
  if (sk.bodyStyle === 'rivets') { fd += line(pathOf([front(0.1, 0.2), front(0.9, 0.2), front(0.9, 0.8), front(0.1, 0.8)]), PLUM, 2, 0.4); fd += tone(quadF(0.1, 0.9, 0.2, 0.26), sk.bodyHi, 0.5); fd += line(segF(0.5, 0.2, 0.5, 0.8), PLUM, 2, 0.3); }
  if (sk.bodyStyle === 'ribbed') for (let i = 1; i < 12; i++) if (i < 4 || i > 8) fd += line(segF(i / 12, 0.2, i / 12, 0.8), PLUM, 2, 0.38) + line(segF(i / 12 + 0.012, 0.2, i / 12 + 0.012, 0.8), sk.bodyHi, 1.6, 0.7);
  if (sk.bodyStyle === 'seam') { fd += tone(quadF(0, 1, 0, 0.07), sk.trim, 1); fd += line(segF(0, 0.07, 1, 0.07), PLUM, 2, 0.8); fd += `<circle cx="104" cy="214" r="4" fill="${sk.trim}"/><circle cx="262" cy="214" r="4" fill="${sk.trim}"/>`; }
  if (sk.gloss) fd += tone(pathOf([front(0.04, 0.12), front(0.16, 0.12), front(0.08, 0.7), front(0.02, 0.7)]), '#ffffff', sk.hard ? 0.75 : 0.28) + tone(pathOf([front(0.19, 0.12), front(0.23, 0.12), front(0.15, 0.6), front(0.12, 0.6)]), '#ffffff', sk.hard ? 0.5 : 0.18);
  if (sk.hard) for (const [x0, y0, x1, y1] of [[0.02, 0.52, 0.36, 0.52], [0.64, 0.52, 0.98, 0.52], [0.25, 0.12, 0.25, 0.9], [0.75, 0.12, 0.75, 0.9]]) { const d = segF(x0, y0, x1, y1); fd += line(d, sk.gem, 7, 0.22) + `<path class="ch-hl" d="${d}" fill="none" stroke="${sk.gem}" stroke-width="2.4" stroke-linecap="round"/>`; }
  if (sk.bodyStyle !== 'seam') {
    fd += metalBand(a, quadF(0, 1, 0, 0.13)) + tone(quadF(0, 1, 0, 0.03), '#fff', 0.45);
    fd += metalBand(a, quadF(0, 1, 0.87, 1)) + tone(quadF(0, 1, 0.87, 0.9), '#fff', 0.3);
  }
  if (sk.meander) for (const y0 of [0.065, 0.935]) { const z: string[] = []; for (let i = 0; i < 22; i++) { const p = front((i + 0.5) / 22, y0); z.push(`M${n1(p[0] - 3.2)},${n1(p[1] + 2.6)}v-5.2h6.4v3h-3.2`); } fd += line(z.join(''), PLUM, 1.5, 0.75); }
  if (sk.patina) for (const [x, y] of [[0.08, 0.06], [0.33, 0.95], [0.71, 0.05], [0.9, 0.93], [0.56, 0.94]] as P2[]) { const c = front(x, y); fd += `<ellipse cx="${n1(c[0])}" cy="${n1(c[1])}" rx="5" ry="2.6" fill="#5fae9a" opacity="0.55"/>`; }
  if (sk.bodyStyle === 'weave' && !sk.rope) for (const x of [0.13, 0.81]) fd += metalBand(a, quadF(x, x + 0.06, 0, 1), true);
  if (sk.strap) for (const x of [0.2, 0.74]) fd += metalBand(a, quadF(x, x + 0.06, 0, 1), true);
  if (sk.brackets) for (const cx of [0, 1]) for (const cy of [0, 1]) { const x0 = cx ? 0.915 : 0, y0 = cy ? 0.64 : 0; fd += metalBand(a, quadF(x0, x0 + 0.085, y0, y0 + 0.36), true); }
  if (sk.bodyStyle === 'ribbed') for (const cx of [0, 1]) for (const cy of [0, 1]) { const x0 = cx ? 0.9 : -0.02, y0 = cy ? 0.78 : -0.02; fd += metalBand(a, quadF(x0, x0 + 0.12, y0, y0 + 0.24)); }
  s += `<g clip-path="url(#${id}f)">${fd}</g>`;
  s += `<path d="${frontD}" fill="none" stroke="${PLUM}" stroke-width="3" stroke-linejoin="round"/>`;
  if (sk.rope) { for (const x of [0.16, 0.84]) s += rope(segF(x, 0, x, 1)); s += rope(segF(0, 0.5, 0.36, 0.5)) + rope(segF(0.64, 0.5, 1, 0.5)); for (const x of [0.16, 0.84]) s += knot(front(x, 0.5)); }
  if (sk.bodyStyle === 'scroll' || sk.curls) {
    const sc = (m: number) => { const X = (x: number) => n1(m > 0 ? x : 364 - x); return `M${X(88)},210 C${X(98)},178 ${X(128)},170 ${X(138)},186 C${X(143)},196 ${X(132)},203 ${X(125)},196 M${X(88)},210 C${X(106)},222 ${X(136)},218 ${X(146)},204`; };
    for (const m of [1, -1]) s += line(sc(m), PLUM, 9.5) + line(sc(m), sk.trim, 5) + line(sc(m), sk.trimHi, 1.6, 0.8);
  }
  if (sk.brackets) for (const cx of [0, 1]) for (const cy of [0, 1]) { const x = cx ? 0.957 : 0.043; s += rivet(a, front(x, cy ? 0.935 : 0.065)) + rivet(a, front(x, cy ? 0.7 : 0.3)); }
  if (sk.brackets && sk.bodyStyle === 'scroll') for (const x of [0.043, 0.957]) s += gem(a, front(x, 0.5), 3.4);
  if (sk.bodyStyle === 'rivets') for (let i = 1; i < 10; i++) { if (i > 3 && i < 7) continue; s += rivet(a, front(i / 10, 0.065), 2.6) + rivet(a, front(i / 10, 0.935), 2.6); }
  if (sk.bodyStyle === 'bands') for (const x of [0.05, 0.95]) for (const y of [0.065, 0.935]) s += rivet(a, front(x, y), 3.4);
  s += eraBody(a);
  // escutcheon with the three inlaid waves
  const plate = sk.bodyStyle === 'seam' ? '#e9e2d4' : M(a, 'mt');
  if (sk.bodyStyle !== 'seam') a.metal.push('M147,193h70v43h-70z');
  s += `<rect x="147" y="193" width="70" height="43" rx="7" fill="${plate}" stroke="${PLUM}" stroke-width="2.5"/>`;
  s += `<rect x="151.5" y="197.5" width="61" height="34" rx="4.5" fill="${PLUM}" opacity="0.55"/>`;
  s += `<path d="M153,199h58" stroke="#000" stroke-width="2" opacity="0.18"/>`;
  [203.5, 214.5, 225.5].forEach((y, i) => { s += `<path class="ch-wave ch-wave${i + 1}" d="M156,${y} q4.3,-5 8.7,0 t8.7,0 t8.7,0 t8.7,0 t8.7,0 t8.7,0" fill="none" stroke-width="3.4" stroke-linecap="round"/>`; });
  for (const cx of [0, 1]) for (const cy of [0, 1]) s += cornerGuard(a, cx, cy);
  if (sk.bodyStyle !== 'seam' && sk.bodyStyle !== 'ribbed') for (const [x, y] of [[150.5, 196.5], [213.5, 196.5], [150.5, 232.5], [213.5, 232.5]]) s += `<circle cx="${x}" cy="${y}" r="1.7" fill="${sk.trimHi}" stroke="${PLUM}" stroke-width="0.9"/>`;
  return s;
}

function lidOutMarkup(a: Art): string {
  const sk = a.sk, id = a.id;
  const th = horizon(sk), tb = Math.asin(Math.min(0.9, Math.pow(13 / sk.dome, 1 / sk.sq)));
  const surf = pathOf([...arc(sk, 1, 0, th), ...arc(sk, 0, 0, th).reverse()]);
  const cap = arc(sk, 0, 0, Math.PI, 22);
  const MC: P2 = [53, 121];
  const capIn = cap.map((p): P2 => [MC[0] + (p[0] - MC[0]) * 0.7, MC[1] + (p[1] - MC[1]) * 0.7]);
  let s = '';
  // end cap
  s += fill(pathOf(cap), sk.lidStyle === 'smooth' ? sk.lidShade : M(a, 'mt'), 3);
  if (sk.lidStyle !== 'smooth') a.metal.push(pathOf(cap));
  if (sk.lidStyle !== 'smooth') {
    s += fill(pathOf(capIn), sk.lidShade, 2);
    if (sk.lidStyle === 'tiles') s += line(`M${pp(capIn[6])}L${pp(capIn[16])}M${pp(capIn[3])}L${pp(capIn[19])}M${n1((capIn[6][0] + capIn[16][0]) / 2)},${n1((capIn[6][1] + capIn[16][1]) / 2)}L${pp(capIn[11])}`, PLUM, 1.6, 0.5);
    if (sk.lidStyle === 'rivets') for (const i of [4, 11, 18]) s += rivet(a, [MC[0] + (cap[i][0] - MC[0]) * 0.85, MC[1] + (cap[i][1] - MC[1]) * 0.85], 2.2);
    if (sk.gem && (sk.brackets || sk.meander)) s += gem(a, [MC[0] + (cap[11][0] - MC[0]) * 0.35, MC[1] + (cap[11][1] - MC[1]) * 0.35 + 2], 3);
  } else s += tone(pathOf(capIn), '#fff', 0.35);
  // barrel surface
  s += `<clipPath id="${id}l"><path d="${surf}"/></clipPath>`;
  s += fill(surf, M(a, 'lf'), 3);
  let d = '';
  d += tone(bandT(sk, th * 0.52, th * 0.76), sk.lidHi, 0.55);
  d += tone(bandT(sk, th * 0.6, th * 0.68), '#fff', 0.22);
  d += tone(bandT(sk, tb, tb + th * 0.14), sk.lidShade, 0.55);
  const row = (t: number) => pathOf([lidPt(sk, 0, t), lidPt(sk, 1, t)], false);
  const seam = (x: number, t0: number, t1: number) => pathOf(arc(sk, x, t0, t1, 4), false);
  if (sk.lidStyle === 'tiles') {
    const rows = [tb, lerp(tb, th, 0.36), lerp(tb, th, 0.7), th];
    for (let k = 1; k < 3; k++) d += line(row(rows[k]), PLUM, 2.2, 0.75) + line(row(rows[k] - 0.03), sk.lidHi, 1.4, 0.6);
    for (let k = 0; k < 3; k++) for (let i = 0; i < 6; i++) { const x = (i + (k % 2 ? 0.5 : 0)) / 6; if (x > 0.02) d += line(seam(x, rows[k], rows[k + 1]), PLUM, 2.2, 0.75); }
  }
  if (sk.lidStyle === 'weave') {
    for (let k = 1; k < 6; k++) d += line(row(lerp(tb, th, k / 6)), PLUM, 1.5, 0.34);
    for (let i = 1; i < 14; i++) d += line(seam(i / 14, tb, th), PLUM, 1.5, 0.34);
    if (!sk.rope) for (const x of [0.13, 0.81]) { d += metalBand(a, bandX(sk, x, x + 0.06, 0, th), true); for (let k = 0; k < 7; k++) d += line(pathOf([lidPt(sk, x, (th * k) / 7), lidPt(sk, x + 0.06, (th * (k + 0.6)) / 7)], false), PLUM, 1.5, 0.5); }
  }
  if (sk.lidStyle === 'bands') { d += tone(bandT(sk, lerp(tb, th, 0.3), lerp(tb, th, 0.52)), sk.accent, 0.9); d += tone(bandT(sk, lerp(tb, th, 0.2), lerp(tb, th, 0.25)), '#f6e7c6', 0.9); d += tone(bandT(sk, lerp(tb, th, 0.57), lerp(tb, th, 0.62)), '#f6e7c6', 0.9); }
  if (sk.lidStyle === 'marble') { d += tone(bandT(sk, lerp(tb, th, 0.34), lerp(tb, th, 0.5)), sk.accent, 0.95); d += line(`M${pp(lidPt(sk, 0.2, th * 0.3))}Q${pp(lidPt(sk, 0.3, th * 0.7))} ${pp(lidPt(sk, 0.42, th * 0.9))}M${pp(lidPt(sk, 0.7, th * 0.25))}Q${pp(lidPt(sk, 0.78, th * 0.6))} ${pp(lidPt(sk, 0.74, th * 0.95))}`, '#a79d8c', 1.6, 0.6); }
  if (sk.lidStyle === 'planks') {
    for (let k = 1; k < 4; k++) d += line(row(lerp(tb, th, k / 4)), PLUM, 2, 0.55);
    if (sk.grain) for (let k = 0; k < 4; k++) d += line(pathOf(arc(sk, 0.1 + k * 0.25, tb, th, 5).map((p, i): P2 => [p[0] + (i % 2 ? 3 : -2), p[1]]), false), PLUM, 1, 0.18);
    for (const x of [0.2, 0.74]) d += metalBand(a, bandX(sk, x, x + 0.06, 0, th), true);
  }
  if (sk.lidStyle === 'rivets') { d += line(row(lerp(tb, th, 0.5)), PLUM, 2, 0.4); for (const x of [0.33, 0.67]) d += line(seam(x, tb, th), PLUM, 2, 0.4); }
  if (sk.lidStyle === 'ribbed') for (let i = 1; i < 12; i++) d += line(seam(i / 12, tb + 0.02, th), PLUM, 2, 0.36) + line(seam(i / 12 + 0.012, tb + 0.02, th), sk.lidHi, 1.6, 0.7);
  if (sk.lidStyle === 'smooth') { d += tone(bandX(sk, 0.06, 0.2, th * 0.3, th * 0.8), '#ffffff', 0.8); d += tone(bandT(sk, tb, tb + 0.05), sk.trimShade, 0.5); }
  if (sk.hard) for (const [x, t0, t1] of [[0.25, tb, th], [0.75, tb, th]]) { const dd = seam(x, t0, t1); d += line(dd, sk.gem, 7, 0.22) + `<path class="ch-hl" d="${dd}" fill="none" stroke="${sk.gem}" stroke-width="2.4" stroke-linecap="round"/>`; }
  if (sk.hard) d += line(row(lerp(tb, th, 0.55)), sk.gem, 7, 0.2) + `<path class="ch-hl" d="${row(lerp(tb, th, 0.55))}" fill="none" stroke="${sk.gem}" stroke-width="2.2"/>`;
  if (sk.brackets) { d += metalBand(a, bandX(sk, -0.01, 0.055, 0, th), true) + metalBand(a, bandX(sk, 0.945, 1.01, 0, th), true); }
  // rim band
  d += metalBand(a, bandT(sk, 0, tb)) + tone(bandT(sk, tb * 0.62, tb), '#fff', 0.4);
  if (sk.meander) { const z: string[] = []; for (let i = 0; i < 22; i++) { const p = lidPt(sk, (i + 0.5) / 22, tb * 0.5); z.push(`M${n1(p[0] - 3.2)},${n1(p[1] + 2.4)}v-4.8h6.4v2.8h-3.2`); } d += line(z.join(''), PLUM, 1.4, 0.7); }
  d += line(row(th - 0.04), '#ffffff', 3, 0.35);
  s += `<g clip-path="url(#${id}l)">${d}</g>`;
  s += `<path d="${surf}" fill="none" stroke="${PLUM}" stroke-width="3" stroke-linejoin="round"/>`;
  for (const xf of [0.23, 0.77]) {
    const c = lidPt(sk, xf, th * 0.5);
    a.metal.push(`M${n1(c[0] - 10)},${n1(c[1] - 9)}h20v18h-20z`);
    for (const [dx, dy] of [[-6, 0], [6, 0], [0, -5.5], [0, 5.5]]) s += `<circle cx="${n1(c[0] + dx)}" cy="${n1(c[1] + dy)}" r="4.6" fill="${M(a, 'mt')}" stroke="${PLUM}" stroke-width="1.8"/>`;
    s += `<circle cx="${n1(c[0])}" cy="${n1(c[1])}" r="6.6" fill="${M(a, 'mt')}"/>` + facetGem(a, c, 4.6);
  }
  if (sk.rope) for (const x of [0.16, 0.84]) s += rope(pathOf(arc(sk, x, 0, th, 10), false));
  if (sk.brackets || sk.lidStyle === 'rivets') for (let i = 1; i < 10; i++) { if (i > 3 && i < 7) continue; if (sk.lidStyle !== 'rivets' && i !== 1 && i !== 9) continue; s += rivet(a, lidPt(sk, i / 10, tb * 0.5), 2.6); }
  if (sk.lidStyle === 'ribbed') { s += metalBand(a, bandX(sk, -0.01, 0.1, 0, th * 0.42)) + metalBand(a, bandX(sk, 0.9, 1.0, 0, th * 0.42)); const h0 = lidPt(sk, 0.38, th * 0.9), h1 = lidPt(sk, 0.62, th * 0.9); s += line(`M${pp(h0)}v-9h${n1(h1[0] - h0[0])}v9`, PLUM, 8) + line(`M${pp(h0)}v-9h${n1(h1[0] - h0[0])}v9`, sk.trimShade, 4) + line(`M${n1(h0[0])},${n1(h0[1] - 10)}h${n1(h1[0] - h0[0])}`, '#fff', 1.2, 0.8); }
  s += eraCrest(a, th);
  return s;
}

function lidInMarkup(a: Art): string {
  const sk = a.sk, id = a.id;
  const top = 112 - (58 + sk.dome * 0.38), rr = sk.dome > 70 ? 36 : sk.sq < 0.6 ? 10 : 22;
  const o = `M30,113L24,${n1(top + rr)}Q24,${n1(top)} ${24 + rr},${n1(top - 1)}L${268 - rr},${n1(top - 5)}Q268,${n1(top - 5)} 267,${n1(top + rr - 4)}L260,113Z`;
  const i = `M42,112L37,${n1(top + rr + 6)}Q37,${n1(top + 11)} ${33 + rr},${n1(top + 10)}L${262 - rr},${n1(top + 7)}Q256,${n1(top + 7)} 255.5,${n1(top + rr + 3)}L249,112Z`;
  let s = fill(o, sk.lidStyle === 'smooth' ? sk.lid : M(a, 'mt'), 3) + fill(i, sk.lining, 2);
  // quilted lining
  s += `<clipPath id="${id}q"><path d="${i}"/></clipPath><g clip-path="url(#${id}q)">`;
  let q = '';
  for (let k = -6; k < 12; k++) q += `M${36 + k * 22},112L${36 + k * 22 + 70},${n1(top)}M${36 + k * 22},${n1(top)}L${36 + k * 22 + 70},112`;
  s += line(q, PLUM, 1.4, 0.28);
  for (let k = 0; k < 11; k++) for (let j = 0; j < 3; j++) { const x = 47 + k * 22 + (j % 2 ? 11 : 0), y = 112 - 17.5 - j * 17.5; if (y > top + 6) s += `<circle cx="${x}" cy="${n1(y)}" r="1.8" fill="${mix(sk.lining, '#ffffff', 0.35)}" stroke="${PLUM}" stroke-width="0.8"/>`; }
  s += `</g>`;
  s += tone(`M42,112L40,86L251.5,86L249,112Z`, PLUM, 0.24);
  s += line(`M48,${n1(top + 34)}Q146,${n1(top + 20)} 247,${n1(top + 30)}`, '#ffffff', 3, 0.2);
  s += line(`M45,${n1(top + 56)}Q146,${n1(top + 44)} 250,${n1(top + 52)}`, '#ffffff', 2.5, 0.13);
  return s;
}

function claspMarkup(a: Art): string {
  const sk = a.sk, id = a.id, cx = 182, cy = 136;
  a.metal.push(`M${cx - 30},${cy}a30,30 0 1 0 60,0a30,30 0 1 0 -60,0Z`);
  const star: P2[] = Array.from({ length: 32 }, (_, i) => { const q = (i * Math.PI) / 16 - Math.PI / 2, rr = i % 2 ? 33 : i % 4 ? 38 : 42; return [cx + Math.cos(q) * rr, cy + Math.sin(q) * rr * 0.94] as P2; });
  let s = fill(pathOf(star), M(a, 'mt'), 2.4) + `<circle cx="${cx}" cy="${cy}" r="34" fill="none" stroke="${PLUM}" stroke-width="1.2" opacity="0.35"/>`;
  s += `<circle cx="${cx}" cy="${cy}" r="30" fill="${M(a, 'rg')}" stroke="${PLUM}" stroke-width="3"/>`;
  s += `<circle cx="${cx}" cy="${cy}" r="26.2" fill="none" stroke="${PLUM}" stroke-width="1.2" opacity="0.45"/>`;
  s += `<path d="M159.5,123 A26,26 0 0 1 187,110.5" fill="none" stroke="${sk.ringHi}" stroke-width="3.2" stroke-linecap="round"/>`;
  for (const ang of [-135, -45, 45, 135]) { const q = (ang * Math.PI) / 180; s += gem(a, [cx + Math.cos(q) * 26.4, cy + Math.sin(q) * 26.4], 2.6); }
  s += `<circle cx="${cx}" cy="${cy}" r="20.5" fill="#e2952a" stroke="${PLUM}" stroke-width="2.2"/>`;
  s += `<clipPath id="${id}c"><circle cx="${cx}" cy="${cy}" r="19.4"/></clipPath><g clip-path="url(#${id}c)">`;
  s += `<path d="M160,116h44v20h-44z" fill="#ffc45a" opacity="0.6"/><path d="M160,137h44v24h-44z" fill="#c9781c" opacity="0.55"/>`;
  for (const ang of [-158, -124, -90, -56, -22]) { const q = (ang * Math.PI) / 180; s += `<path d="M${n1(cx + Math.cos(q) * 11.5)},${n1(cy + 2 + Math.sin(q) * 11.5)}L${n1(cx + Math.cos(q) * 16.5)},${n1(cy + 2 + Math.sin(q) * 16.5)}" stroke="#fff0a8" stroke-width="2.8" stroke-linecap="round"/>`; }
  s += `<path d="M173,138 a9,9 0 0 1 18,0z" fill="#ffe27a" stroke="${PLUM}" stroke-width="1.6" stroke-linejoin="round"/>`;
  for (const y of [142.5, 148, 153.5]) s += `<path d="M161,${y} q3.5,-3.6 7,0 t7,0 t7,0 t7,0 t7,0 t7,0" fill="none" stroke="#1c8f8a" stroke-width="2.5" stroke-linecap="round"/>`;
  s += `</g>`;
  // keyhole under the medallion; it glows while chests are ready
  s += `<circle class="ch-keyglow" cx="${cx}" cy="172" r="22" fill="url(#${id}kg)"/>`;
  s += `<rect x="${cx - 7}" y="163" width="14" height="17" rx="3.5" fill="${M(a, 'rg')}" stroke="${PLUM}" stroke-width="1.8"/>`;
  s += `<path d="M${cx},167.2a2.3,2.3 0 0 1 1.3,4.2l1,4.6h-4.6l1,-4.6a2.3,2.3 0 0 1 1.3,-4.2z" fill="${PLUM}"/>`;
  s += `<path class="ch-keylight" d="M${cx},167.9a1.6,1.6 0 0 1 0.9,2.9l0.8,4.2h-3.4l0.8,-4.2a1.6,1.6 0 0 1 0.9,-2.9z" style="fill:var(--seam,#ffe27a)"/>`;
  return s;
}

function catchMarkup(a: Art, x: number): string {
  const sk = a.sk, c = sk.bodyStyle === 'ribbed' ? sk.accent : M(a, 'mv');
  a.metal.push(`M${x - 8},118h16v26h-16z`);
  return `<rect x="${x - 8}" y="118" width="16" height="26" rx="3.5" fill="${c}" stroke="${PLUM}" stroke-width="2.4"/><rect x="${x - 3.5}" y="122" width="7" height="9" rx="2" fill="${PLUM}" opacity="0.55"/><circle cx="${x}" cy="138.5" r="2.4" fill="${sk.trimHi}" stroke="${PLUM}" stroke-width="1.3"/>`;
}

/** Light leaking from the closed seam (ready glow on the shelf, escalating tease in the reveal). */
function seamMarkup(a: Art): string {
  const d = 'M34,112L72,130L292,130';
  let s = `<g class="ch-seam">`;
  s += `<path d="${d}" fill="none" style="stroke:var(--seam,#ffe27a)" stroke-width="12" stroke-linecap="round" stroke-linejoin="round" opacity="0.28"/>`;
  s += `<path d="${d}" fill="none" style="stroke:var(--seam,#ffe27a)" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round" opacity="0.7"/>`;
  s += `<path d="${d}" fill="none" stroke="#fffbe8" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
  [0.08, 0.24, 0.36, 0.64, 0.78, 0.93].forEach((x, i) => {
    const b = front(x, 0), lean = (x - 0.5) * 34, h = 46 + (i % 2) * 14;
    s += `<path class="ch-beam ch-beam${i + 1}" d="M${n1(b[0] - 4)},130L${n1(b[0] + 4)},130L${n1(b[0] + 11 + lean)},${130 - h}L${n1(b[0] - 11 + lean)},${130 - h}Z" fill="url(#${a.id}bm)"/>`;
  });
  s += `<path class="ch-beam ch-beam7" d="M49,118L57,122L40,${122 - 50}L24,${118 - 50}Z" fill="url(#${a.id}bm)"/>`;
  return s + '</g>';
}

function glintMarkup(a: Art): string {
  return `<clipPath id="${a.id}m">${a.metal.map((d) => `<path d="${d}"/>`).join('')}</clipPath><g class="ch-glints" clip-path="url(#${a.id}m)"><g transform="skewX(-22)"><rect class="ch-glint" x="-40" y="30" width="34" height="240" fill="url(#${a.id}gl)"/></g></g>`;
}

interface Layers { defs: string; shadow: string; lidIn: string; back: string; lidOut: string; seam: string; front: string; glint: string }
function layers(era: EraId): Layers {
  const sk = SKINS[era] || SKINS.middle;
  const a: Art = { id: 'ch' + ++uid, sk, metal: [], era };
  const id = a.id;
  const defs = defsMarkup(a);
  let shadow = '';
  if (sk.hard) shadow += `<ellipse class="ch-aura" cx="166" cy="238" rx="168" ry="30" fill="url(#${id}a)"/><ellipse cx="166" cy="240" rx="112" ry="8" fill="none" stroke="${sk.gem}" stroke-width="2.5" opacity="0.55"/>`;
  shadow += `<ellipse class="ch-shadow" cx="166" cy="240" rx="150" ry="17" fill="url(#${id}sh)"/>`;
  const lidIn = lidInMarkup(a);
  const hinge = [84, 206].map((x) => `<rect x="${x - 11}" y="104" width="22" height="15" rx="3" fill="${M(a, 'mt')}" stroke="${PLUM}" stroke-width="2.2"/><path d="M${x - 11},111.5h22" stroke="${PLUM}" stroke-width="1.6" opacity="0.6"/>`).join('');
  const back = `<g class="ch-feet">${feetMarkup(a)}</g><g class="ch-hinge">${hinge}</g><g class="ch-body">${bodyMarkup(a)}</g><g class="ch-glow" clip-path="url(#${id}o)"><ellipse cx="163" cy="112" rx="128" ry="92" fill="url(#${id}g)"/><ellipse cx="163" cy="122" rx="104" ry="13" fill="#fffbe0" opacity="0.9"/></g>`;
  const lidOut = lidOutMarkup(a);
  const seam = seamMarkup(a);
  const front = `<g class="ch-catch ch-catch-l">${catchMarkup(a, 127)}</g><g class="ch-catch ch-catch-r">${catchMarkup(a, 237)}</g><g class="ch-clasp">${claspMarkup(a)}</g>` + `<g class="ch-twinkles">${twinkle([158, 108], 7, 0)}${twinkle([80, 134], 5.5, 1.1)}${twinkle([276, 230], 5, 2)}${twinkle([lidPt(sk, 0.77, 0.6)[0] + 6, lidPt(sk, 0.77, 0.6)[1] - 6], 5, 0.6)}</g>`;
  return { defs, shadow, lidIn, back, lidOut, seam, front, glint: glintMarkup(a) };
}

function svgEl(cls: string, inner: string): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg') as SVGSVGElement;
  svg.setAttribute('viewBox', '0 0 320 260');
  svg.setAttribute('class', cls);
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = inner;
  return svg;
}
const waveOff = (era: EraId) => { const sk = SKINS[era] || SKINS.middle; return sk.bodyStyle === 'seam' ? '#bfb6a4' : sk.trimShade; };

/** Static chest drawing. Parts: ch-bob (idle), ch-body, ch-lid (ch-lid-in / ch-lid-out), ch-hinge, ch-clasp, ch-catch (two),
 *  ch-wave1..3, ch-glow, ch-seam, ch-keyglow, ch-glint. Idles by itself; rattles when tapped (closed only). */
export function chestSVG(era: EraId, state: 'closed' | 'open' = 'closed'): SVGSVGElement {
  ensureCss();
  const L = layers(era);
  const svg = svgEl('ch-svg ch-era-' + era + (state === 'open' ? ' ch-unlatched ch-open' : ''),
    L.defs + L.shadow + `<g class="ch-bob"><g class="ch-lid ch-lid-in">${L.lidIn}</g>${L.back}<g class="ch-lid ch-lid-out">${L.lidOut}</g>${L.seam}${L.front}${L.glint}</g>`);
  svg.style.setProperty('--ch-wave-off', waveOff(era));
  if (state === 'open') svg.querySelectorAll('.ch-wave').forEach((w) => w.classList.add('ch-lit'));
  else {
    let busy = 0;
    svg.addEventListener('pointerdown', () => {
      if (busy) return;
      svg.classList.remove('ch-poke'); void svg.getBoundingClientRect(); svg.classList.add('ch-poke');
      try { audio.sfx('chest_clasp', { vol: 0.45 }); } catch { /* audio is optional */ }
      busy = window.setTimeout(() => { busy = 0; svg.classList.remove('ch-poke'); }, 560);
    });
  }
  return svg;
}

function symbolInner(tier: Tier, color: string, outline: string): string {
  const wave = (y: number) => { const d = `M5,${y} q3.7,-4.6 7.4,0 t7.4,0 t7.4,0`; return `<path d="${d}" fill="none" stroke="${outline}" stroke-width="5.6" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round"/>`; };
  if (tier === 'common') return wave(17);
  if (tier === 'rare') return wave(13) + wave(21);
  if (tier === 'epic') return wave(9.5) + wave(17) + wave(24.5);
  let s = '';
  for (const ang of [-160, -125, -90, -55, -20]) { const r = (ang * Math.PI) / 180; s += `<path d="M${n1(16 + Math.cos(r) * 8.5)},${n1(14 + Math.sin(r) * 8.5)}L${n1(16 + Math.cos(r) * 12)},${n1(14 + Math.sin(r) * 12)}" stroke="${outline}" stroke-width="4.4" stroke-linecap="round"/><path d="M${n1(16 + Math.cos(r) * 8.5)},${n1(14 + Math.sin(r) * 8.5)}L${n1(16 + Math.cos(r) * 12)},${n1(14 + Math.sin(r) * 12)}" stroke="${color}" stroke-width="2.2" stroke-linecap="round"/>`; }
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

/** Archive tile used in the strip: carved back with the sun mark, or face-up with the tier colour and symbol. */
export function archiveTile(face?: Tier): HTMLElement {
  ensureCss();
  const t = document.createElement('div');
  t.className = 'rv-tile';
  t.innerHTML = `<div class="rv-tback"><svg viewBox="0 0 32 32" aria-hidden="true">${symbolInner('legendary', '#9a6a4e', 'none')}</svg></div>`;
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

// ---------- era unboxing: each age gets its own room, entrance, particles and signature effect ----------
interface FxCfg { room: [string, string]; pod: [string, string, string]; pal: string[]; amb: [string, number]; burst: [string, number][]; fall: [string, number] }
const FXC: Record<EraId, FxCfg> = {
  stone: { room: ['#4a2814', '#1a0c06'], pod: ['#8a6a44', '#52381f', '#2c1c0e'], pal: ['#ffb347', '#ff7a2f', '#ffd98a'], amb: ['ember', 16], burst: [['ember', 20], ['spark', 6], ['smoke', 5]], fall: ['leaf', 10] },
  bronze: { room: ['#14525a', '#06191d'], pod: ['#3a8f8a', '#1f5555', '#0f2c2e'], pal: ['#8ff0e4', '#f2b632', '#c3f7f0'], amb: ['bubble', 14], burst: [['drop', 20], ['coin', 8], ['spark', 6]], fall: ['coin', 8] },
  ancient: { room: ['#3a3552', '#10101c'], pod: ['#f0e8d4', '#b9ae96', '#6e6650'], pal: ['#ffe27a', '#fff7d6', '#d6a23c'], amb: ['spark', 12], burst: [['leaf', 18], ['spark', 8]], fall: ['leaf', 12] },
  norse: { room: ['#17365a', '#050c18'], pod: ['#7488a0', '#43546a', '#212c3a'], pal: ['#cfeaff', '#ffffff', '#8fd0ff'], amb: ['snow', 24], burst: [['rune', 9], ['spark', 8], ['snow', 10]], fall: ['snow', 18] },
  middle: { room: ['#521a24', '#16070b'], pod: ['#8e8e98', '#585862', '#2c2c34'], pal: ['#f2b632', '#cb523b', '#1f8f88', '#fff0c8'], amb: ['spark', 9], burst: [['confetti', 26], ['spark', 8]], fall: ['confetti', 18] },
  renaissance: { room: ['#5a1c2c', '#180810'], pod: ['#a65c3c', '#6c3524', '#3a1a10'], pal: ['#e0b450', '#f6c9d0', '#fde7a0', '#d98a7a'], amb: ['petal', 10], burst: [['ribbon', 14], ['petal', 14], ['spark', 6]], fall: ['petal', 14] },
  sail: { room: ['#0f3a66', '#040f1e'], pod: ['#8c6c48', '#5c422a', '#2c1e10'], pal: ['#c4ecff', '#ffffff', '#55c3de'], amb: ['bubble', 12], burst: [['drop', 24], ['bubble', 8]], fall: ['drop', 14] },
  steam: { room: ['#3a3a26', '#12110a'], pod: ['#8e6e3c', '#5c4626', '#2c2210'], pal: ['#ece6d4', '#d8a846', '#ffffff'], amb: ['smoke', 10], burst: [['smoke', 14], ['gear', 5], ['spark', 8]], fall: ['gear', 6] },
  modern: { room: ['#2a3c52', '#0a1018'], pod: ['#929daa', '#586374', '#2c343e'], pal: ['#f08a2c', '#5596de', '#ffffff', '#e8452e'], amb: ['spark', 9], burst: [['confetti', 32], ['spark', 8]], fall: ['confetti', 26] },
  jazz: { room: ['#2c1850', '#08040f'], pod: ['#caa94e', '#6e5c2c', '#2c240f'], pal: ['#d9c27a', '#f6e7aa', '#c85aa0', '#59d6c8'], amb: ['note', 12], burst: [['note', 14], ['spark', 8], ['confetti', 14]], fall: ['confetti', 18] },
  future: { room: ['#0a3644', '#020a10'], pod: ['#2e4e5a', '#183440', '#09181e'], pal: ['#59e6ff', '#f08a2c', '#ffffff'], amb: ['data', 18], burst: [['data', 20], ['spark', 10]], fall: ['data', 14] },
};
const FALLERS = new Set(['snow', 'leaf', 'petal', 'data', 'confetti', 'coin', 'drop', 'ribbon', 'gear']);
const mkEl = (tag: string, cls: string, parent?: HTMLElement): HTMLElement => { const e = document.createElement(tag); e.className = cls; if (parent) parent.appendChild(e); return e; };
function particle(kind: string, group: 'amb' | 'fall' | 'burst', i: number, host: HTMLElement, F: FxCfg, rnd: () => number): void {
  const p = mkEl('i', 'rv-p pk-' + kind + ' pg-' + group + (group === 'amb' && FALLERS.has(kind) ? ' dn' : ''), host), st = p.style;
  st.setProperty('--pc', F.pal[i % F.pal.length]); st.setProperty('--s', (0.7 + rnd() * 0.9).toFixed(2));
  if (kind === 'note') p.textContent = '♪♫♩'[i % 3]; else if (kind === 'rune') p.textContent = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺ'[i % 9]; else if (kind === 'data') p.textContent = rnd() < 0.5 ? '0' : '1';
  st.setProperty('--rot', ((rnd() * 2 - 1) * 220).toFixed(0) + 'deg');
  if (group === 'burst') {
    const ang = rnd() * Math.PI * 2, sp = 16 + rnd() * 44;
    st.setProperty('--dx', (Math.cos(ang) * sp * 1.25).toFixed(1)); st.setProperty('--dy', (-Math.abs(Math.sin(ang)) * sp * 1.05 - 8).toFixed(1));
    st.setProperty('--d', (1.1 + rnd() * 0.8).toFixed(2) + 's'); st.setProperty('--dl', (rnd() * 0.2).toFixed(2) + 's');
  } else {
    st.setProperty('--x', (3 + rnd() * 94).toFixed(1) + '%'); st.setProperty('--sx', ((rnd() * 2 - 1) * 8).toFixed(1));
    st.setProperty('--d', (group === 'amb' ? 5.5 + rnd() * 4 : 3 + rnd() * 2).toFixed(2) + 's'); st.setProperty('--dl', (-rnd() * 6).toFixed(2) + 's');
  }
}
/** behind the chest: room tint, ambient and falling particles, and the age's signature set pieces */
function eraBack(era: EraId, root: HTMLElement, bg: HTMLElement, fx: HTMLElement, inner: HTMLElement, rnd: () => number): void {
  const F = FXC[era]; root.classList.add('rv-era-' + era);
  const sv = (k: string, v: string) => root.style.setProperty(k, v);
  sv('--r1', F.room[0]); sv('--r2', F.room[1]); sv('--p1', F.pod[0]); sv('--p2', F.pod[1]); sv('--p3', F.pod[2]);
  const amb = mkEl('div', 'rv-eamb', bg); for (let i = 0; i < F.amb[1]; i++) particle(F.amb[0], 'amb', i, amb, F, rnd);
  const fall = mkEl('div', 'rv-efall'); root.insertBefore(fall, inner); for (let i = 0; i < F.fall[1]; i++) particle(F.fall[0], 'fall', i, fall, F, rnd);
  const X = (cls: string, parent: HTMLElement = fx) => mkEl('div', cls, parent);
  if (era === 'stone') for (const sd of ['l', 'r']) { const t = X('rx-torch ' + sd); X('rx-fglow', t); X('rx-stick', t); X('rx-flame', t); }
  if (era === 'bronze') for (let i = 0; i < 3; i++) X('rx-rip').style.animationDelay = (i * 0.9) + 's';
  if (era === 'ancient') { X('rx-col l'); X('rx-col r'); X('rx-lbeam'); }
  if (era === 'norse') { X('rx-bolt').innerHTML = '<svg viewBox="0 0 40 100" preserveAspectRatio="none"><path d="M24,0L8,44H20L10,100L34,36H22L30,0Z" fill="#eaf7ff"/></svg>'; X('rx-flash', root); }
  if (era === 'middle') for (const sd of ['l', 'r']) { const b = X('rx-ban ' + sd); X('rx-emb', b); }
  if (era === 'renaissance') { root.appendChild(mkEl('div', 'rx-cur l')); root.appendChild(mkEl('div', 'rx-cur r')); }
  if (era === 'sail') { X('rx-fog'); X('rx-sea s1'); X('rx-sea s2'); }
  if (era === 'steam') { X('rx-gear g1'); X('rx-gear g2'); X('rx-gear g3'); X('rx-pipe l'); X('rx-pipe r'); }
  if (era === 'modern') { X('rx-bm l'); X('rx-bm r'); X('rx-cam', root); }
  if (era === 'jazz') { X('rx-dsun'); for (let i = 0; i < 15; i++) { const q = Math.PI * (1 + i / 14), b = X('rx-bulb'); b.style.left = (50 + Math.cos(q) * 44).toFixed(1) + '%'; b.style.top = (62 + Math.sin(q) * 52).toFixed(1) + '%'; b.style.animationDelay = (i % 2 ? '-.6s' : '0s'); } }
  if (era === 'future') { X('rx-grid'); X('rx-hr h1'); X('rx-hr h2'); X('rx-scan'); }
}
/** in front of the chest: the burst that leaves the open lid */
function eraFront(era: EraId, fx2: HTMLElement, rnd: () => number): void {
  const F = FXC[era], host = mkEl('div', 'rv-eburst', fx2); let i = 0;
  for (const [kind, n] of F.burst) for (let k = 0; k < n; k++) particle(kind, 'burst', i++, host, F, rnd);
}

const STATES = ['rv-s2', 'rv-s3', 'rv-s4', 'rv-s5', 'rv-s6', 'rv-s7'];
const CONFETTI: Record<Tier, string[]> = {
  common: ['#2bb6b0', '#a9f3ec', '#fbf1dc', '#f5b52e'],
  rare: ['#2f5fd0', '#c3d4ff', '#fbf1dc', '#2bb6b0'],
  epic: ['#8b4fd9', '#e2cdff', '#fbf1dc', '#f08aa8'],
  legendary: ['#f5b52e', '#ffe27a', '#fff6d8', '#d8553a', '#ffd95e'],
};
const WATER = ['#9fe6f4', '#d4f7fc', '#55c3de', '#bff0f8'];

/** Builds the full-screen reveal inside `host` and starts it.
 *  Beats: clasp 0–0.35 s (rattle, seam glow tease), lid + waves + tile strip 0.35–1.05 s (3D hinge, light, water burst,
 *  strip spins and slows onto the find), miniature 1.05–2.1 s (rises with halo, sparkles, confetti; tier flourish from 1.45 s),
 *  then the tier banner, name and the Later / Equip buttons. */
export function playReveal(host: HTMLElement, opts: RevealOpts): { skip(): void; destroy(): void } {
  ensureCss();
  const tier = opts.tier, lvl = TIER_LEVEL[tier] ?? 0;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement, text?: string) => { const e = document.createElement(tag); e.className = cls; if (text != null) e.textContent = text; if (parent) parent.appendChild(e); return e; };
  // deterministic scatter so a retried reveal looks the same
  let seed = 7 + opts.itemName.length * 13 + lvl * 101; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const vars = (e: HTMLElement, v: Record<string, number | string>) => { for (const k in v) e.style.setProperty('--' + k, typeof v[k] === 'number' ? (v[k] as number).toFixed(2) : (v[k] as string)); };

  const root = el('div', 'rv-root rv-t-' + tier);
  vars(root, { tier: TIER_COLOR[tier], tl: TIER_LIGHT[tier], td: TIER_DARK[tier], seam: TIER_LIGHT[tier], k: [0.55, 0.8, 1, 1.3][lvl] });
  root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', opts.tierName + ': ' + opts.itemName);
  // ---- backdrop: dark stage, one tint per rarity step (the reveal climbs through them), motes and a vignette ----
  const ORDER: Tier[] = ['common', 'rare', 'epic', 'legendary'];
  const bg = el('div', 'rv-bg', root);
  ORDER.slice(0, lvl + 1).forEach((tr, i) => { const g = el('div', 'rv-bgt rv-bgt' + i, bg); g.style.setProperty('--ec', TIER_COLOR[tr]); g.style.setProperty('--el', TIER_LIGHT[tr]); });
  const motes = el('div', 'rv-motes', bg);
  for (let i = 0; i < 16; i++) { const m = el('i', '', motes); m.style.left = (3 + rnd() * 94).toFixed(1) + '%'; m.style.setProperty('--s', (0.6 + rnd() * 1.2).toFixed(2)); m.style.animationDelay = (-rnd() * 7).toFixed(2) + 's'; m.style.animationDuration = (5 + rnd() * 4).toFixed(2) + 's'; }
  el('div', 'rv-vig', root);
  const inner = el('div', 'rv-inner', root);
  const stage = el('div', 'rv-stage', inner);

  // ---- back effects (behind the chest) ----
  const fx = el('div', 'rv-fx', stage);
  eraBack(opts.era, root, bg, fx, inner, rnd);
  el('div', 'rv-cglow', fx);
  const rays = el('div', 'rv-rays', fx); el('div', 'rv-rays-in', rays); if (lvl === 3) el('div', 'rv-rays-in rv-rays-b', rays);
  el('div', 'rv-halo', fx);
  if (lvl === 3) { const sun = el('div', 'rv-sun', fx); el('div', 'rv-sun-ring', sun); }
  if (tier === 'common') { el('div', 'rv-flash', fx); el('div', 'rv-enamel', fx); }
  if (tier === 'rare') { el('div', 'rv-ring', fx); el('div', 'rv-ring2', fx); }
  if (tier === 'epic') for (const sideCls of ['rv-rib-l', 'rv-rib-r']) { const r = el('div', 'rv-rib ' + sideCls, fx); r.innerHTML = `<svg viewBox="0 0 60 120" preserveAspectRatio="none" aria-hidden="true"><path d="M52,4 C10,18 54,44 20,62 C-4,76 40,92 14,116" fill="none" stroke="${PLUM}" stroke-width="15" stroke-linecap="round"/><path d="M52,4 C10,18 54,44 20,62 C-4,76 40,92 14,116" fill="none" stroke="#8b4fd9" stroke-width="10" stroke-linecap="round"/><path d="M40,12 C20,24 46,42 24,58" fill="none" stroke="#c7a6ff" stroke-width="3.5" stroke-linecap="round" opacity="0.8"/></svg>`; }

  // ---- podium the chest lands on, with a rim lit by the current rarity ----
  const pod = el('div', 'rv-pod', stage); el('div', 'rv-pod-glow', pod); el('div', 'rv-pod-top', pod); el('div', 'rv-pod-rim', pod); el('div', 'rv-dust', pod);
  const esc = el('div', 'rv-esc', stage);
  const escSyms = ORDER.slice(0, lvl + 1).map((tr, i) => {
    const g = el('div', 'rv-eglow rv-eg' + i, esc); g.style.setProperty('--ec', TIER_COLOR[tr]); g.style.setProperty('--el', TIER_LIGHT[tr]);
    const r = el('div', 'rv-ering rv-er' + i, esc); r.style.setProperty('--el', TIER_LIGHT[tr]);
    const sy = el('div', 'rv-esym', esc); sy.style.setProperty('--ec', TIER_COLOR[tr]); sy.appendChild(tierSymbol(tr, 30)); return sy;
  });

  // ---- the chest, as stacked layers so the lid swings in 3D ----
  const chestBox = el('div', 'rv-chest', stage);
  const rig = el('div', 'rv-rig', chestBox);
  rig.style.setProperty('--ch-wave-off', waveOff(opts.era));
  const L = layers(opts.era);
  rig.appendChild(svgEl('ch-layer', L.defs + L.shadow));
  rig.appendChild(svgEl('ch-layer ch-li3', L.lidIn));
  rig.appendChild(svgEl('ch-layer', L.back));
  const mouth = el('div', 'rv-mouth', rig);
  el('div', 'rv-col', mouth); el('div', 'rv-fan', mouth);
  const crown = el('div', 'rv-crown', mouth);
  crown.innerHTML = `<svg viewBox="0 0 120 60" preserveAspectRatio="none" aria-hidden="true"><path d="M4,60 C10,44 6,30 14,22 C18,34 22,40 28,30 C30,16 34,6 40,2 C42,18 46,30 52,24 C56,12 60,8 64,0 C66,14 70,26 76,22 C80,12 86,8 90,4 C92,20 96,34 104,26 C108,22 112,30 110,40 C114,48 116,54 116,60Z" fill="#9fe6f4" stroke="${PLUM}" stroke-width="2.5" stroke-linejoin="round"/><path d="M18,52 C20,40 26,38 30,36 M46,46 C48,32 54,30 58,28 M80,48 C82,36 88,32 92,30" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity="0.85"/></svg>`;
  const drops = [10, 14, 18, 24][lvl];
  for (let i = 0; i < drops; i++) {
    const d = el('div', 'rv-drop', mouth);
    const sgn = i % 2 ? 1 : -1;
    vars(d, { dx: sgn * (4 + rnd() * 30), h: 16 + rnd() * 24, s: 1.3 + rnd() * 1.5 });
    d.style.animationDelay = (0.06 + rnd() * 0.16).toFixed(2) + 's';
    d.style.background = lvl === 3 && i % 3 === 0 ? '#ffd95e' : lvl > 0 && i % 5 === 0 ? TIER_LIGHT[tier] : WATER[i % WATER.length];
  }
  rig.appendChild(svgEl('ch-layer ch-lo3', L.lidOut));
  rig.appendChild(svgEl('ch-layer ch-seam3', L.seam));
  rig.appendChild(svgEl('ch-layer', L.front));


  // ---- miniature ----
  const mini = el('div', 'rv-mini', stage); el('div', 'rv-mshadow', mini);
  const miniIn = el('div', 'rv-mini-in', mini); miniIn.appendChild(opts.miniature);

  // ---- front effects ----
  const fx2 = el('div', 'rv-fx2', stage);
  eraFront(opts.era, fx2, rnd);
  const burst = el('div', 'rv-burst', fx2);
  el('div', 'rv-pulse', burst); if (lvl >= 2) el('div', 'rv-pulse rv-pulse2', burst);
  const sparks = [6, 8, 10, 14][lvl];
  for (let i = 0; i < sparks; i++) { const sp = el('div', 'rv-star', burst); const ang = (i / sparks) * Math.PI * 2 + rnd() * 0.4, dist = 18 + rnd() * 16; vars(sp, { dx: Math.cos(ang) * dist * 1.25, dy: Math.sin(ang) * dist * 0.85, s: 2.4 + rnd() * 2 }); sp.style.animationDelay = (rnd() * 0.08).toFixed(2) + 's'; if (i % 3 === 0) sp.style.background = TIER_LIGHT[tier]; }
  const conf = [8, 14, 22, 32][lvl], cols = CONFETTI[tier];
  for (let i = 0; i < conf; i++) {
    const c = el('div', 'rv-conf' + (i % 4 === 0 ? ' rv-conf-r' : ''), burst);
    vars(c, { dx: (rnd() * 2 - 1) * 46, up: 8 + rnd() * 22, fall: 30 + rnd() * 40, r: (rnd() * 2 - 1) * 720 + 'deg' });
    c.style.background = cols[i % cols.length];
    c.style.animationDelay = (rnd() * 0.18).toFixed(2) + 's'; c.style.animationDuration = (1.3 + rnd() * 0.7).toFixed(2) + 's';
  }
  const bits = lvl === 3 ? 14 : lvl === 2 ? 8 : 0;
  for (let i = 0; i < bits; i++) { const b = el('div', 'rv-bit', fx2); b.style.left = (4 + rnd() * 92).toFixed(1) + '%'; b.style.top = (2 + rnd() * 40).toFixed(1) + '%'; b.style.background = cols[i % cols.length]; b.style.setProperty('--r', (rnd() * 360).toFixed(0) + 'deg'); b.style.animationDelay = (-rnd() * 3).toFixed(2) + 's'; b.style.animationDuration = (2.6 + rnd() * 1.6).toFixed(2) + 's'; if (i % 3 === 0) b.classList.add('rv-bit-long'); }
  if (lvl === 3) {
    for (let i = 0; i < 9; i++) { const c = el('div', 'rv-coin', fx2); c.style.left = (8 + ((i * 37) % 84) + rnd() * 4).toFixed(1) + '%'; c.style.animationDelay = (-rnd() * 2.4).toFixed(2) + 's'; c.style.animationDuration = (2.2 + rnd() * 1).toFixed(2) + 's'; }
    for (let i = 0; i < 5; i++) { const sp = el('div', 'rv-spark', fx2); sp.style.left = [14, 84, 22, 76, 50][i] + '%'; sp.style.top = [10, 8, 40, 38, 2][i] + '%'; sp.style.animationDelay = (-i * 0.4) + 's'; }
  } else if (lvl >= 1) for (let i = 0; i < 2 + lvl; i++) { const sp = el('div', 'rv-spark', fx2); sp.style.left = [18, 80, 30, 70][i] + '%'; sp.style.top = [14, 10, 38, 36][i] + '%'; sp.style.animationDelay = (-i * 0.5) + 's'; }

  // ---- name card ----
  const info = el('div', 'rv-info', inner);
  const sym = el('div', 'rv-sym', info); sym.appendChild(tierSymbol(tier, 32));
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
    const pl = parseFloat(cs.paddingLeft || '0'), pr = parseFloat(cs.paddingRight || '0'), pt = parseFloat(cs.paddingTop || '0'), pb = parseFloat(cs.paddingBottom || '0');
    const W = root.clientWidth - pl - pr, H = root.clientHeight - pt - pb;
    if (W <= 0 || H <= 0) return;
    const land = W / H >= 1.15;
    const u = (land ? Math.min(W * 0.5, H * 0.96) : Math.min(W * 0.92, H * 0.5)) / 100;
    const fs = Math.max(12, Math.min(22, u * 4.1));
    root.classList.toggle('rv-port', !land);
    root.style.setProperty('--u', u.toFixed(3) + 'px'); root.style.setProperty('--fs', fs.toFixed(2) + 'px');
    root.style.setProperty('--iw', Math.max(160, land ? Math.min(W - u * 104 - 20, fs * 24) : Math.min(W * 0.92, fs * 24)).toFixed(1) + 'px');
    // light rays and halo fade out before the screen edge, so nothing is cut off on short screens
    const cx = pl + stage.offsetLeft + u * 50, cy = pt + stage.offsetTop + u * 26.5;
    const roomX = Math.min(cx, root.clientWidth - cx), roomY = Math.min(cy, root.clientHeight - cy);
    const rx = Math.max(u * 30, Math.min(u * 80, roomX - 2)), ry = Math.max(u * 22, Math.min(u * 62, roomY - 2));
    root.style.setProperty('--rx', rx.toFixed(1) + 'px'); root.style.setProperty('--ry', ry.toFixed(1) + 'px');
    root.style.setProperty('--hr', Math.min(u * 38, roomY * 1.3, roomX * 1.3).toFixed(1) + 'px');
  };
  host.appendChild(root);
  layout();
  let ro: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(layout); ro.observe(root); } else window.addEventListener('resize', layout);

  const litWave = (i: number) => rig.querySelector('.ch-wave' + i)?.classList.add('ch-lit');
  const finish = () => {
    if (done || dead) return; done = true;
    timers.forEach((t) => clearTimeout(t)); timers.length = 0;
    rig.classList.add('ch-unlatched', 'ch-open'); [1, 2, 3].forEach(litWave);
    miniIn.classList.add('mini-signature');
    escSyms.forEach((sy) => sy.classList.remove('on'));
    root.classList.add('rv-s0', 'rv-landed', ...ORDER.slice(0, lvl + 1).map((_, i) => 'rv-e' + i), 'rv-s1', ...STATES, 'rv-done');
    beat('done');
  };
  const jump = () => { if (done || dead) return; root.classList.remove('rv-anim'); finish(); };

  skipBtn.addEventListener('click', jump);
  if (opts.reducedMotion) { root.classList.add('rv-still'); jump(); }
  else {
    void root.offsetWidth; // commit start styles before the first transition
    root.classList.add('rv-anim');
    const at = (ms: number, fn: () => void) => { timers.push(window.setTimeout(() => { if (!done && !dead) fn(); }, ms)); };
    // drop onto the podium, then climb through the rarities up to the one inside, then the original opening
    at(0, () => root.classList.add('rv-s0'));
    at(330, () => { root.classList.add('rv-landed'); beat('drop'); });
    const STEP = 430, E0 = 560;
    for (let i = 0; i <= lvl; i++) at(E0 + i * STEP, () => { root.classList.add('rv-e' + i); escSyms.forEach((sy, j) => sy.classList.toggle('on', j === i)); beat('esc' + i); });
    const T = E0 + lvl * STEP + 470;
    at(T, () => { escSyms.forEach((sy) => sy.classList.remove('on')); root.classList.add('rv-s1'); rig.classList.add('ch-unlatched'); beat('clasp'); });
    at(T + 350, () => { root.classList.add('rv-s2'); rig.classList.add('ch-open'); beat('lid'); });
    [450, 600, 750].forEach((ms, i) => at(T + ms, () => { litWave(i + 1); beat('wave' + (i + 1)); }));
    at(T + 980, () => beat('settle'));
    at(T + 1050, () => { root.classList.add('rv-s3'); miniIn.classList.add('mini-signature'); beat('assemble'); });
    at(T + 1450, () => { root.classList.add('rv-s4'); beat('tier'); });
    at(T + 1620, () => root.classList.add('rv-s5'));
    at(T + 1780, () => root.classList.add('rv-s6'));
    at(T + 1920, () => root.classList.add('rv-s7'));
    at(T + 2100, finish);
  }
  return {
    skip: jump,
    destroy() { if (dead) return; dead = true; timers.forEach((t) => clearTimeout(t)); timers.length = 0; if (ro) ro.disconnect(); else window.removeEventListener('resize', layout); root.remove(); },
  };
}

function ensureCss(): void {
  if (typeof document === 'undefined' || document.getElementById('chestart-css')) return;
  const st = document.createElement('style'); st.id = 'chestart-css'; st.textContent = CSS; document.head.appendChild(st);
}

const U = (n: number) => `calc(var(--u)*${n})`;
const CSS = `
.ch-svg{display:block;overflow:visible;--seam:#fff0a0;-webkit-tap-highlight-color:transparent}
.ch-svg .ch-lid-in{opacity:0}
.ch-svg.ch-open .ch-lid-out{opacity:0}
.ch-svg.ch-open .ch-lid-in{opacity:1}
.ch-glow,.ch-seam,.ch-keyglow{opacity:0}
.ch-keylight{opacity:.25}
.ch-svg.ch-open .ch-glow{opacity:.85}
.ch-clasp{transform-origin:182px 136px;transform:translateY(0) rotate(0)}
.ch-catch-l{transform-origin:127px 142px}
.ch-catch-r{transform-origin:237px 142px}
.ch-wave{stroke:var(--ch-wave-off,#cc8c1e)}
.ch-wave.ch-lit{stroke:#fff3b0}
.ch-unlatched .ch-clasp{transform:translateY(25px) rotate(360deg)}
.ch-unlatched .ch-catch-l{transform:rotate(-150deg)}
.ch-unlatched .ch-catch-r{transform:rotate(150deg)}
.ch-beam{opacity:0}
.ch-hl{animation:ch-hl 2.4s ease-in-out infinite}
@keyframes ch-hl{0%,100%{opacity:.55}50%{opacity:1}}
/* idle on the shelf */
.ch-svg .ch-bob{animation:ch-bob 3.4s ease-in-out infinite}
@keyframes ch-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-5px)}}
.ch-svg .ch-shadow{transform-origin:166px 240px;animation:ch-shad 3.4s ease-in-out infinite}
@keyframes ch-shad{0%,100%{transform:scale(1);opacity:1}50%{transform:scale(.9);opacity:.75}}
.ch-svg .ch-glint{transform:translateX(0);animation:ch-glint 5.2s ease-in-out 1.2s infinite}
@keyframes ch-glint{0%,58%{transform:translateX(0)}84%,100%{transform:translateX(470px)}}
.chest-box.ready .ch-keyglow{animation:ch-key 1.9s ease-in-out infinite}
.chest-box.ready .ch-keylight{opacity:1}
.chest-box.ready .ch-seam{opacity:.5;animation:ch-seamp 1.9s ease-in-out infinite}
.chest-box.ready .ch-beam2,.chest-box.ready .ch-beam5,.chest-box.ready .ch-beam7{opacity:.55}
.chest-box.ready .ch-keyglow{opacity:.7}
@keyframes ch-key{0%,100%{opacity:.35}50%{opacity:.95}}
@keyframes ch-seamp{0%,100%{opacity:.3}50%{opacity:.9}}
.chest-box.ready:has(>.ch-svg){animation:none}
.ch-svg.ch-poke .ch-bob{animation:ch-poke .52s cubic-bezier(.3,.7,.4,1)}
.ch-svg.ch-poke .ch-seam{animation:ch-pokeseam .52s ease-out}
@keyframes ch-poke{0%{transform:none}12%{transform:translate(0,-7px) rotate(-3deg)}26%{transform:translate(2px,-3px) rotate(2.6deg)}40%{transform:translate(-2px,-4px) rotate(-2deg)}55%{transform:translate(1px,0) rotate(1.2deg)}72%{transform:translateY(1px) scale(1.02,.97)}100%{transform:none}}
@keyframes ch-pokeseam{0%{opacity:.2}20%{opacity:1}100%{opacity:.2}}
.ch-svg .ch-bob,.ch-svg .ch-glint{transform-box:view-box}
.ch-flag{transform-box:fill-box;transform-origin:0 50%;animation:ch-flagw 2.2s ease-in-out infinite alternate}
@keyframes ch-flagw{0%{transform:skewY(-5deg) scaleX(1)}100%{transform:skewY(5deg) scaleX(.9)}}
.ch-puff{transform-box:fill-box;transform-origin:center;opacity:0;animation:ch-puffa 2.7s ease-out infinite}
@keyframes ch-puffa{0%{opacity:0;transform:translate(0,0) scale(.4)}15%{opacity:.85}100%{opacity:0;transform:translate(6px,-30px) scale(2.4)}}
.ch-beacon{opacity:.1;animation:ch-bea 1.1s ease-in-out infinite alternate}
@keyframes ch-bea{to{opacity:.55}}
.ch-float{animation:ch-flt 3s ease-in-out infinite}
@keyframes ch-flt{0%,100%{transform:translateY(0)}50%{transform:translateY(-4px)}}
.ch-twinkle{transform-box:fill-box;transform-origin:center;opacity:0;animation:ch-tw 3s ease-in-out infinite}
@keyframes ch-tw{0%,60%,100%{opacity:0;transform:scale(.2) rotate(0)}75%{opacity:1;transform:scale(1) rotate(45deg)}88%{opacity:.4;transform:scale(.5) rotate(80deg)}}
html.reduced .ch-svg *,html.reduced .rv-root *{animation:none!important}

/* ---------- reveal ---------- */
.rv-root{position:absolute;inset:0;overflow:hidden;z-index:50;box-sizing:border-box;font-family:'Nunito',system-ui,-apple-system,'Segoe UI',sans-serif;color:${PLUM};--u:4px;--fs:15px;--iw:300px;--rx:200px;--ry:120px;--hr:140px;--tier:#2bb6b0;--tl:#a9f3ec;--td:#157f7c;--k:1;
 background:#0d0714;
 padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);touch-action:manipulation;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}
.rv-anim.rv-root{animation:rv-in .22s ease-out both}
@keyframes rv-in{from{opacity:0}}
.rv-root *{box-sizing:border-box}
.rv-inner{position:relative;width:100%;height:100%;display:flex;align-items:center;justify-content:center;gap:${U(3)}}
.rv-port .rv-inner{flex-direction:column;gap:${U(1)}}
.rv-stage{position:relative;flex:none;width:${U(100)};height:${U(100)};transform:translateX(calc(var(--iw)/2 + var(--u)*1.5))}
.rv-s4 .rv-stage,.rv-port .rv-stage{transform:none}
.rv-anim .rv-stage{transition:transform .4s cubic-bezier(.3,.9,.3,1)}
.rv-fx,.rv-fx2{position:absolute;inset:0;pointer-events:none}

/* chest rig */
.rv-chest{position:absolute;left:19%;width:62%;bottom:3%}
.rv-rig{position:relative;width:100%;aspect-ratio:320/260;perspective:${U(120)};perspective-origin:45% -10%;transform-origin:50% 92%}
.rv-rig>svg{position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible;display:block}
.rv-rig .ch-lo3,.rv-rig .ch-li3{transform-origin:45% 43.08%}
.rv-rig .ch-lo3{backface-visibility:hidden;-webkit-backface-visibility:hidden}
.rv-rig .ch-li3{transform:rotateX(-88deg);opacity:0}
.rv-rig.ch-open .ch-lo3{transform:rotateX(90deg);opacity:0}
.rv-rig.ch-open .ch-li3{transform:rotateX(9deg);opacity:1}
.rv-rig.ch-open .ch-glow{opacity:1}
.rv-rig .ch-seam3{opacity:0}
.rv-rig .ch-seam{opacity:1}
.rv-s3 .rv-rig .ch-glow{opacity:.7}
.rv-anim.rv-s1 .rv-rig{animation:rv-rattle .35s linear both}
@keyframes rv-rattle{0%{transform:scale(.94)}10%{transform:translateY(calc(var(--u)*-1.4*var(--k))) rotate(calc(-2.2deg*var(--k))) scale(1)}22%{transform:translateY(calc(var(--u)*-.4*var(--k))) rotate(calc(2.4deg*var(--k)))}34%{transform:rotate(calc(-2deg*var(--k)))}46%{transform:translateY(calc(var(--u)*-.8*var(--k))) rotate(calc(1.8deg*var(--k)))}58%{transform:rotate(calc(-1.4deg*var(--k)))}70%{transform:translateY(calc(var(--u)*-1.8*var(--k))) rotate(calc(.8deg*var(--k)))}86%{transform:translateY(calc(var(--u)*.5)) scale(1.03,.95)}100%{transform:none}}
.rv-anim .rv-rig .ch-clasp{transition:transform .3s cubic-bezier(.3,1.5,.5,1) .04s}
.rv-anim .rv-rig .ch-catch-l{transition:transform .2s cubic-bezier(.3,1.7,.5,1) .06s}
.rv-anim .rv-rig .ch-catch-r{transition:transform .2s cubic-bezier(.3,1.7,.5,1) .15s}
.rv-anim .rv-rig .ch-wave{transition:stroke .12s}
.rv-anim .rv-rig .ch-glow{transition:opacity .3s .1s}
.rv-anim.rv-s1 .rv-rig .ch-seam3{animation:rv-seam .5s ease-in both}
@keyframes rv-seam{0%{opacity:0}30%{opacity:calc(.35 + .2*var(--k))}45%{opacity:calc(.2 + .15*var(--k))}70%{opacity:1}100%{opacity:1}}
.rv-anim.rv-s2 .rv-rig .ch-seam3{animation:rv-seamout .2s ease-out both}
@keyframes rv-seamout{0%{opacity:1}100%{opacity:0}}
.rv-anim.rv-s1 .rv-rig .ch-keyglow{animation:ch-key .3s ease-in-out 2}
.rv-t-rare .ch-beam2,.rv-t-rare .ch-beam5,.rv-t-rare .ch-beam7,
.rv-t-epic .ch-beam1,.rv-t-epic .ch-beam3,.rv-t-epic .ch-beam4,.rv-t-epic .ch-beam6,.rv-t-epic .ch-beam7,
.rv-t-legendary .ch-beam{opacity:1}
.rv-anim.rv-s1 .rv-rig .ch-lo3{animation:rv-lift .35s linear both}
@keyframes rv-lift{0%,40%{transform:none}55%{transform:translateY(calc(-.4%*var(--k)))}62%{transform:none}84%{transform:translateY(calc(-.9%*var(--k)))}92%,100%{transform:none}}
.rv-anim.rv-s2 .rv-rig .ch-lo3{animation:rv-lo .6s both}
@keyframes rv-lo{0%{transform:translateY(0) rotateX(0);opacity:1;animation-timing-function:cubic-bezier(.2,.9,.4,1)}
 14%{transform:translateY(-2.8%) rotateX(18deg);animation-timing-function:ease-in-out}
 24%{transform:translateY(-2%) rotateX(12deg);animation-timing-function:cubic-bezier(.4,.1,.8,.7)}
 54%{transform:translateY(-1.5%) rotateX(88deg);opacity:1}
 55%,100%{transform:translateY(-1.5%) rotateX(90deg);opacity:0}}
.rv-anim.rv-s2 .rv-rig .ch-li3{animation:rv-li .6s both}
@keyframes rv-li{0%,54%{transform:rotateX(-88deg);opacity:0}
 55%{transform:rotateX(-86deg);opacity:1;animation-timing-function:cubic-bezier(.2,.5,.35,1)}
 80%{transform:rotateX(22deg);animation-timing-function:ease-in-out}
 91%{transform:rotateX(3deg);animation-timing-function:ease-in-out}
 100%{transform:rotateX(9deg);opacity:1}}

/* light and water out of the chest */
.rv-mouth{position:absolute;left:51%;top:46%;width:0;height:0}
.rv-col,.rv-fan,.rv-crown,.rv-drop{position:absolute;opacity:0;pointer-events:none}
.rv-col{left:${U(-20)};width:${U(40)};bottom:0;height:${U(66)};transform-origin:50% 100%;transform:scaleY(.1);
 background:linear-gradient(to top,rgba(255,252,235,.95) 0%,var(--tl) 30%,transparent 100%);clip-path:polygon(32% 100%,68% 100%,100% 0,0 0)}
.rv-fan{left:${U(-58)};width:${U(116)};bottom:0;height:${U(64)};transform-origin:50% 100%;transform:scale(.3);
 background:repeating-conic-gradient(from 270deg at 50% 100%,var(--tl) 0deg 4deg,transparent 4deg 13deg);
 -webkit-mask-image:radial-gradient(ellipse 50% 100% at 50% 100%,#000 12%,transparent 100%);mask-image:radial-gradient(ellipse 50% 100% at 50% 100%,#000 12%,transparent 100%)}
.rv-crown{left:${U(-17)};width:${U(34)};bottom:${U(-2)};height:${U(15)};transform-origin:50% 100%;transform:scaleY(0)}
.rv-crown svg{display:block;width:100%;height:100%;overflow:visible}
.rv-drop{left:calc(var(--u)*var(--s)*-.5);top:calc(var(--u)*var(--s)*-.5);width:calc(var(--u)*var(--s));height:calc(var(--u)*var(--s)*1.2);border-radius:50% 50% 50% 50%/62% 62% 38% 38%;border:${U(0.35)} solid rgba(74,29,58,.75);box-shadow:inset ${U(0.3)} ${U(0.3)} 0 rgba(255,255,255,.8)}
.rv-anim.rv-s2 .rv-col{animation:rv-col .9s ease-out .06s both}
@keyframes rv-col{0%{opacity:0;transform:scaleY(.1)}25%{opacity:1;transform:scaleY(1.05)}60%{opacity:.85;transform:scaleY(1)}100%{opacity:.5;transform:scaleY(1)}}
.rv-anim.rv-s3 .rv-col{animation:rv-colout .5s ease-out both}
@keyframes rv-colout{from{opacity:.5}to{opacity:.25}}
.rv-anim.rv-s2 .rv-fan{animation:rv-fan .9s cubic-bezier(.2,.9,.3,1) .08s both}
@keyframes rv-fan{0%{opacity:0;transform:scale(.3) rotate(-4deg)}30%{opacity:calc(.55 + .15*var(--k))}100%{opacity:calc(.25 + .15*var(--k));transform:scale(1) rotate(3deg)}}
.rv-anim.rv-s4 .rv-fan{animation:rv-fanout .5s ease-out both}
@keyframes rv-fanout{from{opacity:.4;transform:scale(1) rotate(3deg)}to{opacity:0;transform:scale(1.05) rotate(4deg)}}
.rv-anim.rv-s2 .rv-crown{animation:rv-crown .55s cubic-bezier(.2,.8,.4,1) .1s both}
@keyframes rv-crown{0%{opacity:0;transform:scaleY(0) scaleX(.6)}20%{opacity:1}45%{transform:scaleY(1.1) scaleX(1)}100%{opacity:0;transform:scaleY(.15) scaleX(1.15)}}
.rv-anim.rv-s2 .rv-drop{animation:rv-drop .8s linear both}
@keyframes rv-drop{0%{opacity:0;transform:translate(0,0) scale(.4)}
 6%{opacity:1}
 20%{transform:translate(calc(var(--u)*var(--dx)*.2),calc(var(--u)*var(--h)*-.75)) scale(1)}
 40%{transform:translate(calc(var(--u)*var(--dx)*.4),calc(var(--u)*var(--h)*-1)) scale(1)}
 60%{transform:translate(calc(var(--u)*var(--dx)*.6),calc(var(--u)*var(--h)*-.75)) scale(.95)}
 80%{opacity:1;transform:translate(calc(var(--u)*var(--dx)*.8),0) scale(.9)}
 100%{opacity:0;transform:translate(calc(var(--u)*var(--dx)),calc(var(--u)*var(--h)*1.25)) scale(.7)}}

/* tease glow behind the chest */
.rv-cglow{position:absolute;left:10%;width:80%;top:52%;height:44%;border-radius:50%;background:radial-gradient(closest-side,var(--tl) 0%,color-mix(in srgb,var(--tier) 60%,transparent) 45%,transparent 100%);opacity:0;transform:scale(.6)}
.rv-anim.rv-s1 .rv-cglow{animation:rv-cglow 1.1s ease-out both}
@keyframes rv-cglow{0%{opacity:0;transform:scale(.6)}30%{opacity:calc(.25*var(--k))}50%{opacity:calc(.75*var(--k));transform:scale(1.05)}100%{opacity:.25;transform:scale(1)}}

/* tile strip */
.rv-strip{position:absolute;left:2%;width:96%;top:15%;height:${U(16)};overflow:hidden;opacity:0;pointer-events:none;-webkit-mask-image:linear-gradient(90deg,transparent,#000 18%,#000 82%,transparent);mask-image:linear-gradient(90deg,transparent,#000 18%,#000 82%,transparent)}
.rv-track{position:absolute;left:0;top:${U(1)};display:flex;gap:${U(2)};transform:translateX(${U(100)})}
.rv-tile{position:relative;flex:none;width:${U(14)};height:${U(14)};border-radius:${U(2.4)};border:${U(0.7)} solid ${PLUM};background:#f3e3c3;overflow:hidden;box-shadow:0 ${U(0.7)} 0 rgba(58,20,44,.45)}
.rv-tback{position:absolute;inset:0;display:grid;place-items:center;background-color:#efd9b0;background-image:radial-gradient(circle at 30% 25%,rgba(255,255,255,.55),transparent 55%),repeating-linear-gradient(45deg,rgba(74,29,58,.13) 0 2px,transparent 2px 9px),repeating-linear-gradient(-45deg,rgba(74,29,58,.13) 0 2px,transparent 2px 9px);box-shadow:inset 0 0 0 ${U(0.6)} rgba(255,255,255,.35)}
.rv-tback svg{width:62%;height:62%;opacity:.6}
.rv-tface{position:absolute;inset:0;display:grid;place-items:center;opacity:0}
.rv-tface svg{width:78%;height:78%}
.rv-tile.rv-up .rv-tface{opacity:1}
.rv-tile.rv-sel.rv-up{box-shadow:0 0 0 ${U(0.6)} var(--tl),0 ${U(0.7)} 0 rgba(58,20,44,.45)}
.rv-slot{position:absolute;left:calc(50% - var(--u)*8.2);top:calc(15% + var(--u)*.2);width:${U(16.4)};height:${U(15.6)};border-radius:${U(3)};border:${U(0.6)} solid #fff4cf;box-shadow:0 0 0 ${U(0.5)} rgba(74,29,58,.6);opacity:0;pointer-events:none}
.rv-s2 .rv-strip,.rv-s2 .rv-slot{opacity:1}
.rv-s2 .rv-track{transform:translateX(${U(48 - 12 * 16 - 7)})}
.rv-s3 .rv-tile,.rv-s3 .rv-slot{opacity:0}
.rv-s3 .rv-tile.rv-sel{transform:translateY(${U(3)}) scale(1.7);opacity:0}
.rv-s4 .rv-strip{visibility:hidden}
.rv-anim .rv-strip,.rv-anim .rv-slot{transition:opacity .12s .1s}
.rv-anim.rv-s3 .rv-strip,.rv-anim.rv-s3 .rv-slot{transition:opacity .2s}
.rv-anim .rv-track{transition:transform .62s cubic-bezier(.06,.7,.2,1) .1s}
.rv-anim .rv-tile{transition:opacity .2s,transform .34s cubic-bezier(.3,0,.6,1)}
.rv-anim .rv-tile.rv-up{animation:rv-flip .18s ease-in-out}
.rv-anim .rv-tile.rv-up .rv-tface{transition:opacity .01s .09s}
@keyframes rv-flip{0%,100%{transform:scaleX(1)}50%{transform:scaleX(.05) scaleY(1.08)}}

/* miniature */
.rv-mini{position:absolute;left:24%;width:52%;top:5%;height:43%;opacity:0;transform:translateY(${U(42)}) scale(.15);transform-origin:50% 80%;pointer-events:none}
.rv-s3 .rv-mini{opacity:1;transform:none}
.rv-anim.rv-s3 .rv-mini{animation:rv-rise .62s cubic-bezier(.25,.9,.35,1) both}
@keyframes rv-rise{0%{opacity:0;transform:translateY(${U(42)}) scale(.15)}15%{opacity:1}55%{transform:translateY(${U(-3)}) scale(1.06,1.04)}78%{transform:translateY(${U(0.6)}) scale(.98,1.02)}100%{opacity:1;transform:none}}
.rv-mshadow{position:absolute;left:18%;right:18%;bottom:-2%;height:12%;border-radius:50%;background:radial-gradient(closest-side,rgba(58,20,44,.38),transparent)}
.rv-mini-in{position:relative;width:100%;height:100%;display:flex;align-items:flex-end;justify-content:center}
.rv-mini-in>*{display:block;width:100%;height:100%;max-width:100%;max-height:100%;object-fit:contain}
.rv-anim.rv-s3 .rv-mini-in.mini-signature>*{animation:rv-sig .55s ease-in-out .5s 1}
@keyframes rv-sig{0%,100%{transform:none}30%{transform:translateY(-5%) rotate(-2.5deg) scale(1.04)}65%{transform:translateY(1.5%) rotate(1.5deg)}}
.rv-root.rv-t-legendary.rv-s4:not(.rv-still) .rv-mini-in>*{animation:rv-bob 2.8s ease-in-out infinite}
@keyframes rv-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-3.5%)}}

/* halo, rays and tier flourishes, centred on the miniature */
.rv-halo{position:absolute;left:50%;top:26.5%;width:calc(var(--hr)*2);height:calc(var(--hr)*2);margin:calc(var(--hr)*-1) 0 0 calc(var(--hr)*-1);border-radius:50%;background:radial-gradient(closest-side,rgba(255,250,225,.95) 0%,var(--tl) 34%,color-mix(in srgb,var(--tier) 35%,transparent) 55%,transparent 72%);opacity:0;transform:scale(.4)}
.rv-s3 .rv-halo{opacity:.85;transform:none}
.rv-anim .rv-halo{transition:opacity .3s,transform .5s cubic-bezier(.2,1.4,.4,1)}
.rv-rays{position:absolute;left:50%;top:26.5%;width:calc(var(--rx)*2);height:calc(var(--ry)*2);margin:calc(var(--ry)*-1) 0 0 calc(var(--rx)*-1);opacity:0;transform:scale(.4);
 -webkit-mask-image:radial-gradient(closest-side,#000 0%,#000 45%,transparent 100%);mask-image:radial-gradient(closest-side,#000 0%,#000 45%,transparent 100%)}
.rv-rays-in{position:absolute;left:50%;top:50%;width:calc(max(var(--rx),var(--ry))*2.4);height:calc(max(var(--rx),var(--ry))*2.4);margin:calc(max(var(--rx),var(--ry))*-1.2) 0 0 calc(max(var(--rx),var(--ry))*-1.2);border-radius:50%;
 background:repeating-conic-gradient(from 0deg,color-mix(in srgb,var(--tl) 85%,transparent) 0 7deg,transparent 7deg 22.5deg)}
.rv-rays-b{background:repeating-conic-gradient(from 11deg,rgba(255,246,200,.7) 0 3deg,transparent 3deg 15deg)}
.rv-s4 .rv-rays{opacity:calc(.3 + .2*var(--k));transform:none}
.rv-t-legendary.rv-s3 .rv-rays{opacity:.95;transform:none}
.rv-anim .rv-rays{transition:opacity .3s,transform .55s cubic-bezier(.2,1.3,.4,1)}
.rv-root.rv-s3:not(.rv-still) .rv-rays-in{animation:rv-spin 24s linear infinite}
.rv-root.rv-s3:not(.rv-still) .rv-rays-b{animation:rv-spin 38s linear infinite reverse}
@keyframes rv-spin{to{transform:rotate(360deg)}}
.rv-sun{position:absolute;left:50%;top:26.5%;width:${U(42)};height:${U(42)};margin:${U(-21)} 0 0 ${U(-21)};border-radius:50%;opacity:0;transform:translateY(${U(14)}) scale(.5);
 background:radial-gradient(circle at 50% 45%,#fffbe0 0%,#ffe27a 38%,#f5b52e 62%,rgba(245,181,46,0) 72%)}
.rv-sun-ring{position:absolute;inset:16%;border-radius:50%;border:${U(0.8)} solid rgba(255,248,214,.9);box-shadow:0 0 0 ${U(0.5)} rgba(199,130,26,.6)}
.rv-s3 .rv-sun{opacity:1;transform:none}
.rv-anim .rv-sun{transition:opacity .25s,transform .7s cubic-bezier(.2,1.2,.4,1)}
.rv-root.rv-s4:not(.rv-still) .rv-sun{animation:rv-sunp 2.4s ease-in-out infinite}
@keyframes rv-sunp{0%,100%{transform:scale(1)}50%{transform:scale(1.06)}}
.rv-flash,.rv-enamel,.rv-ring,.rv-ring2{position:absolute;left:50%;top:26.5%;border-radius:50%;opacity:0}
.rv-flash{width:${U(60)};height:${U(60)};margin:${U(-30)} 0 0 ${U(-30)};background:radial-gradient(closest-side,#eafffb 0%,#2bb6b0 60%,transparent 100%)}
.rv-anim.rv-s4 .rv-flash{animation:rv-flash .5s ease-out both}
@keyframes rv-flash{0%{opacity:.8;transform:scale(.3)}100%{opacity:0;transform:scale(1.4)}}
.rv-enamel{width:${U(52)};height:${U(52)};margin:${U(-26)} 0 0 ${U(-26)};border:${U(1.3)} solid #2bb6b0;box-shadow:0 0 0 ${U(0.5)} rgba(74,29,58,.55),inset 0 0 0 ${U(0.5)} rgba(234,255,251,.8);transform:scale(.7)}
.rv-s4 .rv-enamel{opacity:.9;transform:none}
.rv-anim .rv-enamel{transition:opacity .25s,transform .4s cubic-bezier(.2,1.5,.4,1)}
.rv-ring{width:${U(54)};height:${U(54)};margin:${U(-27)} 0 0 ${U(-27)};background:conic-gradient(from 0deg,#2f5fd0,#b9cdff 12%,#2f5fd0 26%,#1b3d99 48%,#7fa0f5 60%,#2f5fd0 76%,#1b3d99 90%,#2f5fd0);-webkit-mask-image:radial-gradient(closest-side,transparent 80%,#000 81.5%,#000 98%,transparent 100%);mask-image:radial-gradient(closest-side,transparent 80%,#000 81.5%,#000 98%,transparent 100%);transform:scale(.6)}
.rv-ring2{width:${U(54)};height:${U(54)};margin:${U(-27)} 0 0 ${U(-27)};border:${U(0.6)} solid rgba(74,29,58,.6);transform:scale(.6)}
.rv-s4 .rv-ring,.rv-s4 .rv-ring2{opacity:1;transform:none}
.rv-anim .rv-ring,.rv-anim .rv-ring2{transition:opacity .25s,transform .45s cubic-bezier(.2,1.5,.4,1)}
.rv-root.rv-s4:not(.rv-still) .rv-ring{animation:rv-spin 9s linear .45s infinite}
.rv-rib{position:absolute;top:8%;width:${U(13)};height:${U(40)};opacity:0;transform-origin:50% 0;transform:scaleY(.1)}
.rv-rib svg{width:100%;height:100%;overflow:visible}
.rv-rib-l{left:10%}.rv-rib-r{right:10%;transform:scaleX(-1) scaleY(.1)}
.rv-s4 .rv-rib-l{opacity:1;transform:none}.rv-s4 .rv-rib-r{opacity:1;transform:scaleX(-1)}
.rv-anim .rv-rib{transition:opacity .2s,transform .5s cubic-bezier(.2,1.4,.4,1)}

/* bursts at the miniature */
.rv-burst{position:absolute;left:50%;top:26.5%;width:0;height:0}
.rv-pulse,.rv-star,.rv-conf{position:absolute;opacity:0}
.rv-pulse{left:${U(-20)};top:${U(-20)};width:${U(40)};height:${U(40)};border-radius:50%;border:${U(1.1)} solid var(--tl);box-shadow:0 0 0 ${U(0.4)} rgba(74,29,58,.35)}
.rv-anim.rv-s3 .rv-pulse{animation:rv-pulse .65s cubic-bezier(.2,.8,.4,1) both}
.rv-anim.rv-s3 .rv-pulse2{animation-delay:.16s}
@keyframes rv-pulse{0%{opacity:.95;transform:scale(.25)}100%{opacity:0;transform:scale(1.6)}}
.rv-star{left:calc(var(--u)*var(--s)*-.5);top:calc(var(--u)*var(--s)*-.5);width:calc(var(--u)*var(--s));height:calc(var(--u)*var(--s));background:#fffbe2;clip-path:polygon(50% 0,61% 39%,100% 50%,61% 61%,50% 100%,39% 61%,0 50%,39% 39%)}
.rv-anim.rv-s3 .rv-star{animation:rv-star .7s cubic-bezier(.2,.8,.4,1) both}
@keyframes rv-star{0%{opacity:0;transform:translate(0,0) scale(0) rotate(0)}15%{opacity:1}45%{transform:translate(calc(var(--u)*var(--dx)*.8),calc(var(--u)*var(--dy)*.8)) scale(1.1) rotate(45deg)}100%{opacity:0;transform:translate(calc(var(--u)*var(--dx)),calc(var(--u)*var(--dy))) scale(.2) rotate(90deg)}}
.rv-conf{left:${U(-0.6)};top:${U(-1.1)};width:${U(1.3)};height:${U(2.3)};border-radius:${U(0.3)};border:${U(0.25)} solid rgba(74,29,58,.55)}
.rv-conf-r{width:${U(1.8)};height:${U(1.8)};border-radius:50%}
.rv-anim.rv-s3 .rv-conf{animation-name:rv-conf;animation-fill-mode:both;animation-timing-function:linear}
@keyframes rv-conf{0%{opacity:0;transform:translate(0,0) rotate(0) scale(.3);animation-timing-function:cubic-bezier(.15,.8,.35,1)}
 8%{opacity:1}
 30%{transform:translate(calc(var(--u)*var(--dx)*.6),calc(var(--u)*var(--up)*-1)) rotate(calc(var(--r)*.35)) scale(1);animation-timing-function:cubic-bezier(.45,0,.75,.6)}
 85%{opacity:1}
 100%{opacity:0;transform:translate(calc(var(--u)*var(--dx)),calc(var(--u)*var(--fall))) rotate(var(--r)) scale(.9)}}
.rv-bit{position:absolute;width:${U(2.1)};height:${U(2.1)};border-radius:${U(0.4)};border:${U(0.3)} solid rgba(74,29,58,.7);opacity:0;transform:rotate(var(--r,20deg))}
.rv-bit-long{width:${U(1.5)};height:${U(3.6)}}
.rv-s4 .rv-bit{opacity:.95}
.rv-root.rv-s4:not(.rv-still) .rv-bit{animation:rv-fall 3s linear infinite}
@keyframes rv-fall{0%{opacity:0;transform:translate(0,${U(-14)}) rotate(var(--r,20deg))}12%{opacity:.95}80%{opacity:.95}100%{opacity:0;transform:translate(${U(5)},${U(46)}) rotate(calc(var(--r,20deg) + 300deg))}}
.rv-coin{position:absolute;top:0;width:${U(3.6)};height:${U(3.6)};margin-left:${U(-1.8)};border-radius:50%;background:radial-gradient(circle at 38% 34%,#fff6c8 0 18%,#ffd95e 30%,#f5b52e 62%,#c7821a 100%);border:${U(0.4)} solid ${PLUM};opacity:0}
.rv-root.rv-s4:not(.rv-still) .rv-coin{animation:rv-coin 2.6s linear infinite}
@keyframes rv-coin{0%{opacity:0;transform:translateY(${U(-8)}) scaleX(1)}10%{opacity:1}25%{transform:translateY(${U(10)}) scaleX(.15)}40%{transform:translateY(${U(28)}) scaleX(1)}55%{transform:translateY(${U(46)}) scaleX(.15)}70%{opacity:1;transform:translateY(${U(64)}) scaleX(1)}85%,100%{opacity:0;transform:translateY(${U(80)}) scaleX(.2)}}
.rv-spark{position:absolute;width:${U(5)};height:${U(5)};opacity:0;background:#fff8d2;clip-path:polygon(50% 0,60% 40%,100% 50%,60% 60%,50% 100%,40% 60%,0 50%,40% 40%)}
.rv-s4 .rv-spark{opacity:.9}
.rv-root.rv-s4:not(.rv-still) .rv-spark{animation:rv-twinkle 1.8s ease-in-out infinite}
@keyframes rv-twinkle{0%,100%{transform:scale(.4) rotate(0);opacity:.2}50%{transform:scale(1) rotate(45deg);opacity:1}}

/* name card */
.rv-info{flex:0 1 auto;width:var(--iw);max-width:100%;min-width:0;display:flex;flex-direction:column;align-items:center;gap:.5em;font-size:var(--fs);text-align:center;position:relative;z-index:2}
.rv-info>*{opacity:0;transform:translateY(.7em)}
.rv-anim .rv-info>*{transition:opacity .22s,transform .3s cubic-bezier(.2,1.5,.4,1)}
.rv-s4 .rv-sym,.rv-s4 .rv-banner,.rv-s5 .rv-name,.rv-s6 .rv-dest,.rv-s7 .rv-btns{opacity:1;transform:none}
.rv-anim .rv-banner{transform:scale(.4)}
.rv-anim.rv-s4 .rv-banner{transform:none;transition:opacity .15s,transform .38s cubic-bezier(.2,1.7,.4,1)}
.rv-sym{width:2.9em;height:2.9em;border-radius:50%;background:#fbf1dc;border:.16em solid ${PLUM};display:grid;place-items:center;box-shadow:0 .16em 0 ${PLUM},0 0 0 .3em color-mix(in srgb,var(--tl) 55%,transparent);margin-bottom:-.9em;position:relative;z-index:2}
.rv-sym svg{width:2.1em;height:2.1em}
.rv-t-legendary .rv-sym{background:#fff3c4}
.rv-banner{position:relative;display:inline-block;max-width:calc(100% - 2em);font:400 1.55em/1 'Lilita One','Passion One','Arial Black',Impact,sans-serif;letter-spacing:.05em;text-transform:uppercase}
.rv-bmain{position:relative;display:block;padding:.5em 1.1em .34em;background:linear-gradient(180deg,color-mix(in srgb,var(--tier) 80%,#fff) 0%,var(--tier) 45%,var(--td) 100%);border:.11em solid ${PLUM};border-radius:.28em;color:#fffaf0;text-shadow:0 .08em 0 rgba(42,12,32,.7);box-shadow:inset 0 -.2em 0 rgba(0,0,0,.2),inset 0 .12em 0 rgba(255,255,255,.3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rv-t-legendary .rv-bmain{color:${PLUM};text-shadow:0 .06em 0 rgba(255,250,220,.7)}
.rv-bmain::after{content:'';position:absolute;top:-20%;bottom:-20%;left:0;width:35%;background:linear-gradient(100deg,transparent,rgba(255,255,255,.7),transparent);transform:translateX(-150%) skewX(-18deg);opacity:0}
.rv-t-epic.rv-s4:not(.rv-still) .rv-bmain::after,.rv-t-legendary.rv-s4:not(.rv-still) .rv-bmain::after{opacity:1;animation:rv-shine 2.6s ease-in-out .35s infinite}
@keyframes rv-shine{0%{transform:translateX(-150%) skewX(-18deg)}45%,100%{transform:translateX(380%) skewX(-18deg)}}
.rv-btail{position:absolute;top:.34em;bottom:-.3em;width:1.25em;background:var(--td);border:.1em solid ${PLUM}}
.rv-btail::after{content:'';position:absolute;inset:0;background:rgba(42,12,32,.3)}
.rv-btail-l{left:-.82em;clip-path:polygon(0 0,100% 0,100% 100%,0 100%,38% 50%)}
.rv-btail-r{right:-.82em;clip-path:polygon(0 0,100% 0,62% 50%,100% 100%,0 100%)}
.rv-name{max-width:100%;background:linear-gradient(180deg,rgba(255,255,255,.28),rgba(255,255,255,0) 60%),var(--pat,none),var(--card,#fbf1dc);border:.1em solid var(--tier);border-top:.26em solid var(--tier);border-radius:.5em;padding:.22em .8em .2em;font:400 1.75em/1.08 'Lilita One','Passion One','Arial Black',Impact,sans-serif;color:var(--ink,${PLUM});box-shadow:0 0 0 .07em var(--frame-2,${PLUM}),inset 0 .06em 0 var(--frame-hi,rgba(255,255,255,.8)),0 .14em 0 .05em var(--frame-2,${PLUM}),0 0 .7em color-mix(in srgb,var(--tier) 55%,transparent);overflow-wrap:anywhere}
.rv-t-legendary .rv-name{background:linear-gradient(180deg,rgba(255,248,220,.55),rgba(251,234,184,.25)),var(--card,#fbf1dc)}
.rv-dest{max-width:100%;font:italic 600 1.02em/1.25 'Lora',Georgia,'Times New Roman',serif;color:#fff6e2;text-shadow:0 1px 2px rgba(58,20,44,.75),0 0 8px rgba(58,20,44,.45);padding:.1em .7em;border-radius:999px;background:rgba(58,20,44,.55)}
.rv-btns{display:flex;gap:.8em;width:100%;justify-content:center;margin-top:.25em;pointer-events:none}
.rv-done .rv-btns{pointer-events:auto}
.rv-btn{flex:1 1 0;min-width:0;max-width:10.5em;min-height:44px;padding:.42em .5em .34em;font:400 1.4em/1 'Lilita One','Passion One','Arial Black',Impact,sans-serif;letter-spacing:.04em;text-transform:uppercase;color:${PLUM};border:.11em solid ${PLUM};border-radius:.55em;box-shadow:0 .16em 0 ${PLUM};cursor:pointer;-webkit-appearance:none;appearance:none;margin:0}
.rv-later{background:var(--surf,#fbf1dc);color:var(--ink,${PLUM});border-color:var(--frame-2,${PLUM});box-shadow:inset 0 .06em 0 var(--frame-hi,rgba(255,255,255,.7)),0 .16em 0 var(--frame-2,${PLUM})}
.rv-equip{background:linear-gradient(180deg,var(--cta-1,#ffe066),var(--cta-2,#f7c22f) 60%,var(--cta-3,#eea91f));color:var(--cta-ink,${PLUM});border-color:var(--cta-edge,${PLUM});box-shadow:inset 0 .07em 0 rgba(255,255,255,.55),0 .16em 0 var(--cta-edge,${PLUM})}
.rv-btn:active{transform:translateY(.12em);box-shadow:0 .04em 0 ${PLUM}}
.rv-btn:focus-visible,.rv-skip:focus-visible{outline:3px solid #fff;outline-offset:2px}
.rv-skip{position:absolute;top:calc(10px + env(safe-area-inset-top));right:calc(12px + env(safe-area-inset-right));min-width:72px;min-height:44px;padding:0 16px;font:400 17px/1 'Lilita One','Passion One','Arial Black',Impact,sans-serif;letter-spacing:.04em;text-transform:uppercase;color:var(--ink,${PLUM});background:var(--surf,#fbf1dc);border:2px solid var(--frame-2,${PLUM});border-radius:22px;box-shadow:inset 0 1px 0 var(--frame-hi,rgba(255,255,255,.7)),0 3px 0 var(--frame-2,${PLUM});cursor:pointer;-webkit-appearance:none;appearance:none;z-index:5}
.rv-done .rv-skip{display:none}
.rv-port .rv-info{gap:.4em}

/* ---------- stage: dark room, rarity tints, motes, vignette ---------- */
.rv-bg{position:absolute;inset:0;pointer-events:none;background:radial-gradient(130% 95% at 50% 60%,#2c1a3c 0%,#170d22 52%,#07040b 100%)}
.rv-bg::before{content:'';position:absolute;inset:0;background:repeating-conic-gradient(from 0deg at 50% 62%,rgba(255,255,255,.035) 0 6deg,transparent 6deg 18deg);-webkit-mask-image:radial-gradient(closest-side at 50% 62%,#000,transparent);mask-image:radial-gradient(closest-side at 50% 62%,#000,transparent)}
.rv-bgt{position:absolute;inset:0;opacity:0;background:radial-gradient(75% 65% at 50% 62%,color-mix(in srgb,var(--ec) 62%,transparent) 0%,color-mix(in srgb,var(--ec) 20%,transparent) 45%,transparent 75%)}
.rv-anim .rv-bgt{transition:opacity .4s ease-out}
.rv-e0 .rv-bgt0,.rv-e1 .rv-bgt1,.rv-e2 .rv-bgt2,.rv-e3 .rv-bgt3{opacity:1}
.rv-s4:not(.rv-port) .rv-bgt{transform:translateX(calc(var(--iw)/-2));transition:opacity .4s,transform .4s cubic-bezier(.3,.9,.3,1)}
.rv-motes{position:absolute;inset:0;overflow:hidden}
.rv-motes i{position:absolute;bottom:-3%;width:calc(var(--u)*var(--s)*1.1);height:calc(var(--u)*var(--s)*1.1);border-radius:50%;background:var(--tl);box-shadow:0 0 calc(var(--u)*1.6) var(--tl);opacity:0;animation:rv-mote 7s linear infinite}
@keyframes rv-mote{0%{opacity:0;transform:translate(0,0)}15%{opacity:.7}70%{opacity:.45}100%{opacity:0;transform:translate(calc(var(--u)*6),-105vh)}}
.rv-still .rv-motes{display:none}
.rv-vig{position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse 75% 70% at 50% 55%,transparent 55%,rgba(0,0,0,.6) 100%)}

/* ---------- podium ---------- */
.rv-pod{--rc:#a9f3ec;--rd:#2bb6b0;position:absolute;left:10%;width:80%;bottom:-7%;height:17%;pointer-events:none}
.rv-pod-top{position:absolute;left:0;right:0;top:0;height:62%;border-radius:50%;background:radial-gradient(ellipse 60% 70% at 50% 40%,#5b4470 0%,#33233f 60%,#1f1428 100%);box-shadow:inset 0 calc(var(--u)*.5) 0 rgba(255,255,255,.12),0 calc(var(--u)*2.2) 0 #140c1b,0 calc(var(--u)*2.2) 0 calc(var(--u)*.2) rgba(0,0,0,.4)}
.rv-pod-rim{position:absolute;left:-1%;right:-1%;top:-3%;height:68%;border-radius:50%;border:calc(var(--u)*.7) solid var(--rc);box-shadow:0 0 calc(var(--u)*3) var(--rd),inset 0 0 calc(var(--u)*2.4) color-mix(in srgb,var(--rd) 70%,transparent);opacity:.35}
.rv-e0 .rv-pod-rim{opacity:1}
.rv-anim .rv-pod-rim{transition:border-color .3s,box-shadow .3s,opacity .3s}
.rv-pod-glow{position:absolute;left:5%;right:5%;bottom:45%;height:420%;background:radial-gradient(ellipse 50% 60% at 50% 100%,color-mix(in srgb,var(--rc) 55%,transparent),transparent 75%);opacity:0}
.rv-e0 .rv-pod-glow{opacity:.7}
.rv-anim .rv-pod-glow{transition:opacity .4s,background .3s}
.rv-s3 .rv-pod-glow{opacity:.35}
.rv-dust{position:absolute;left:10%;right:10%;top:5%;height:55%;border-radius:50%;border:calc(var(--u)*1.2) solid rgba(255,240,220,.55);opacity:0}
.rv-anim.rv-landed .rv-dust{animation:rv-dust .5s ease-out both}
@keyframes rv-dust{0%{opacity:.9;transform:scale(.6)}100%{opacity:0;transform:scale(1.35,1.5)}}
.rv-anim:not(.rv-s0) .rv-pod{opacity:0}
.rv-anim .rv-pod{transition:opacity .25s}
.rv-e0 .rv-pod{--rc:#a9f3ec;--rd:#2bb6b0}
.rv-e1 .rv-pod{--rc:#c3d4ff;--rd:#2f5fd0}
.rv-e2 .rv-pod{--rc:#e2cdff;--rd:#8b4fd9}
.rv-e3 .rv-pod{--rc:#ffd95e;--rd:#f5b52e}

/* ---------- drop and rarity climb ---------- */
.rv-anim:not(.rv-s0) .rv-chest{opacity:0}
.rv-anim.rv-s0 .rv-chest{animation:rv-dropin .46s both}
@keyframes rv-dropin{0%{opacity:0;transform:translateY(calc(var(--u)*-80)) scale(.9);animation-timing-function:cubic-bezier(.55,0,.9,.45)}
 12%{opacity:1}
 72%{transform:translateY(0) scale(1.1,.86);animation-timing-function:cubic-bezier(.2,.9,.4,1)}
 86%{transform:translateY(calc(var(--u)*-2)) scale(.96,1.05)}
 100%{opacity:1;transform:none}}
.rv-anim.rv-landed .rv-inner{animation:rv-thump .3s ease-out}
@keyframes rv-thump{0%{transform:translateY(0)}30%{transform:translateY(calc(var(--u)*1.2))}60%{transform:translateY(calc(var(--u)*-.4))}100%{transform:none}}
.rv-esc{position:absolute;inset:0;pointer-events:none}
.rv-s3 .rv-esc{opacity:.35}
.rv-anim .rv-esc{transition:opacity .4s}
.rv-eglow{position:absolute;left:50%;top:66%;width:calc(var(--u)*86);height:calc(var(--u)*70);margin:calc(var(--u)*-35) 0 0 calc(var(--u)*-43);border-radius:50%;background:radial-gradient(closest-side,color-mix(in srgb,var(--el) 85%,#fff) 0%,var(--ec) 38%,color-mix(in srgb,var(--ec) 30%,transparent) 65%,transparent 100%);opacity:0;transform:scale(.7)}
.rv-anim .rv-eglow{transition:opacity .35s,transform .45s cubic-bezier(.2,1.4,.4,1)}
.rv-e0 .rv-eg0,.rv-e1 .rv-eg1,.rv-e2 .rv-eg2,.rv-e3 .rv-eg3{opacity:.75;transform:none}
.rv-ering{position:absolute;left:50%;top:66%;width:calc(var(--u)*60);height:calc(var(--u)*40);margin:calc(var(--u)*-20) 0 0 calc(var(--u)*-30);border-radius:50%;border:calc(var(--u)*1.1) solid var(--el);box-shadow:0 0 calc(var(--u)*3) var(--el);opacity:0}
.rv-anim.rv-e0 .rv-er0,.rv-anim.rv-e1 .rv-er1,.rv-anim.rv-e2 .rv-er2,.rv-anim.rv-e3 .rv-er3{animation:rv-ering .7s cubic-bezier(.2,.8,.4,1) both}
@keyframes rv-ering{0%{opacity:1;transform:scale(.35)}100%{opacity:0;transform:scale(1.7)}}
.rv-esym{position:absolute;left:50%;top:8%;width:calc(var(--u)*14);height:calc(var(--u)*14);margin-left:calc(var(--u)*-7);border-radius:50%;display:grid;place-items:center;background:radial-gradient(circle at 40% 32%,#fff,#fbf1dc 60%,#ecdcbc);border:calc(var(--u)*.9) solid var(--ec);box-shadow:0 0 0 calc(var(--u)*.5) rgba(0,0,0,.35),0 0 calc(var(--u)*5) var(--ec);opacity:0;transform:translateY(calc(var(--u)*6)) scale(.3)}
.rv-esym svg{width:72%;height:72%}
.rv-anim .rv-esym{transition:opacity .16s,transform .32s cubic-bezier(.2,1.7,.4,1)}
.rv-esym.on{opacity:1;transform:none}
@keyframes rv-shk0{0%{transform:none}12%{transform:translateY(calc(var(--u)*-0.90)) rotate(-1.60deg) scale(1.02)}28%{transform:rotate(1.80deg)}44%{transform:translateY(calc(var(--u)*-0.50)) rotate(-1.40deg)}60%{transform:rotate(1.00deg)}76%{transform:scale(1.03,.96)}100%{transform:none}}
.rv-anim.rv-e0:not(.rv-s1) .rv-rig{animation:rv-shk0 .4s linear both}
@keyframes rv-shk1{0%{transform:none}12%{transform:translateY(calc(var(--u)*-1.35)) rotate(-2.40deg) scale(1.02)}28%{transform:rotate(2.70deg)}44%{transform:translateY(calc(var(--u)*-0.75)) rotate(-2.10deg)}60%{transform:rotate(1.50deg)}76%{transform:scale(1.03,.96)}100%{transform:none}}
.rv-anim.rv-e1:not(.rv-s1) .rv-rig{animation:rv-shk1 .4s linear both}
@keyframes rv-shk2{0%{transform:none}12%{transform:translateY(calc(var(--u)*-1.89)) rotate(-3.36deg) scale(1.02)}28%{transform:rotate(3.78deg)}44%{transform:translateY(calc(var(--u)*-1.05)) rotate(-2.94deg)}60%{transform:rotate(2.10deg)}76%{transform:scale(1.03,.96)}100%{transform:none}}
.rv-anim.rv-e2:not(.rv-s1) .rv-rig{animation:rv-shk2 .4s linear both}
@keyframes rv-shk3{0%{transform:none}12%{transform:translateY(calc(var(--u)*-2.52)) rotate(-4.48deg) scale(1.02)}28%{transform:rotate(5.04deg)}44%{transform:translateY(calc(var(--u)*-1.40)) rotate(-3.92deg)}60%{transform:rotate(2.80deg)}76%{transform:scale(1.03,.96)}100%{transform:none}}
.rv-anim.rv-e3:not(.rv-s1) .rv-rig{animation:rv-shk3 .4s linear both}
.rv-strip,.rv-slot{display:none}

/* ---------- era rooms, particles and signature effects ---------- */
.rv-bg{background:radial-gradient(130% 95% at 50% 60%,var(--r1,#2c1a3c) 0%,var(--r2,#170d22) 52%,#07040b 100%)}
.rv-pod-top{background:radial-gradient(ellipse 60% 70% at 50% 40%,var(--p1,#5b4470) 0%,var(--p2,#33233f) 60%,var(--p3,#1f1428) 100%)}
.rv-eamb,.rv-efall{position:absolute;inset:0;pointer-events:none;overflow:hidden}
.rv-efall{z-index:0}
.rv-eburst{position:absolute;left:50%;top:62%;width:0;height:0;pointer-events:none}
.rv-p{position:absolute;opacity:0;pointer-events:none;width:calc(var(--u)*var(--s)*var(--k,1.6));height:calc(var(--u)*var(--s)*var(--k2,var(--k,1.6)));background:var(--pc,#fff)}
.pg-amb{left:var(--x);bottom:-4%}.pg-amb.dn{bottom:auto;top:-4%}
.pg-fall{left:var(--x);top:-6%}
.pg-burst{left:0;top:0}
.rv-anim.rv-s0 .pg-amb{animation:rp-up var(--d,7s) linear var(--dl,0s) infinite}
.rv-anim.rv-s0 .pg-amb.dn{animation-name:rp-dn}
.rv-anim.rv-s4 .pg-fall{animation:rp-dn var(--d,4s) linear var(--dl,0s) infinite}
.rv-anim.rv-s2 .pg-burst{animation:rp-burst var(--d,1.3s) cubic-bezier(.15,.7,.35,1) var(--dl,0s) both}
@keyframes rp-up{0%{opacity:0;transform:translate(0,0) rotate(0)}12%{opacity:.9}85%{opacity:.7}100%{opacity:0;transform:translate(calc(var(--u)*var(--sx,4)),-105vh) rotate(var(--rot,60deg))}}
@keyframes rp-dn{0%{opacity:0;transform:translate(0,0) rotate(0)}10%{opacity:.9}50%{transform:translate(calc(var(--u)*var(--sx,4)),55vh) rotate(calc(var(--rot,60deg)*.5))}90%{opacity:.8}100%{opacity:0;transform:translate(calc(var(--u)*var(--sx,4)*-1),110vh) rotate(var(--rot,60deg))}}
@keyframes rp-burst{0%{opacity:0;transform:translate(0,0) scale(.3) rotate(0)}10%{opacity:1}55%{opacity:1;transform:translate(calc(var(--u)*var(--dx)*.8),calc(var(--u)*var(--dy))) scale(1) rotate(calc(var(--rot,90deg)*.6))}100%{opacity:0;transform:translate(calc(var(--u)*var(--dx)),calc(var(--u)*(var(--dy) + 36))) scale(.8) rotate(var(--rot,90deg))}}
.pk-ember{border-radius:50%;background:radial-gradient(circle,#fff6c8 0,var(--pc) 50%,transparent 75%);box-shadow:0 0 6px var(--pc)}
.pk-leaf{--k:1.2;--k2:2.4;border-radius:0 100% 0 100%;background:linear-gradient(135deg,#fff3b0,var(--pc))}
.pk-snow{--k:1.1;border-radius:50%;background:#fff;box-shadow:0 0 5px #fff}
.pk-drop{--k:1.1;--k2:1.8;border-radius:50% 50% 50% 50%/62% 62% 38% 38%;background:linear-gradient(180deg,#fff,var(--pc))}
.pk-note,.pk-rune,.pk-data{background:none;width:auto;height:auto;color:var(--pc);line-height:1;text-shadow:0 0 6px var(--pc);font-weight:900;font-size:calc(var(--u)*var(--s)*3.4);font-family:Georgia,serif}
.pk-data{font-family:monospace;font-size:calc(var(--u)*var(--s)*2.6)}
.pk-gear{--k:3;border-radius:50%;background:radial-gradient(circle,transparent 38%,var(--pc) 39% 70%,transparent 71%),repeating-conic-gradient(var(--pc) 0 11deg,transparent 11deg 22.5deg);-webkit-mask-image:radial-gradient(circle,transparent 37%,#000 38%,#000 97%,transparent 98%);mask-image:radial-gradient(circle,transparent 37%,#000 38%,#000 97%,transparent 98%)}
.pk-petal{--k:1.8;--k2:1.4;border-radius:80% 0 80% 0;background:linear-gradient(135deg,#fff,var(--pc))}
.pk-spark{--k:2.6;clip-path:polygon(50% 0,60% 40%,100% 50%,60% 60%,50% 100%,40% 60%,0 50%,40% 40%);background:#fff8d2}
.pk-bubble{--k:2;border-radius:50%;background:radial-gradient(circle at 35% 30%,rgba(255,255,255,.85),rgba(255,255,255,0) 45%);box-shadow:inset 0 0 0 1.5px var(--pc)}
.pk-smoke{--k:5;border-radius:50%;background:radial-gradient(circle,rgba(240,238,230,.85),rgba(240,238,230,0) 70%)}
.pk-confetti{--k:1;--k2:1.9;border-radius:1px}
.pk-ribbon{--k:.9;--k2:6;border-radius:2px;background:linear-gradient(180deg,#fff2c0,var(--pc))}
.pk-coin{--k:2.2;border-radius:50%;background:radial-gradient(circle at 38% 34%,#fff6c8 0 18%,#ffd95e 30%,#f5b52e 62%,#c7821a 100%)}
.rv-still .rv-p{display:none}

/* entrances: each age arrives its own way */
.rv-anim.rv-s0.rv-era-bronze .rv-chest{animation:rv-e-rise .6s both}
.rv-anim.rv-s0.rv-era-ancient .rv-chest{animation:rv-e-desc .5s both}
.rv-anim.rv-s0.rv-era-norse .rv-chest{animation:rv-e-strike .46s both}
.rv-anim.rv-s0.rv-era-middle .rv-chest{animation:rv-e-swing .5s both}
.rv-anim.rv-s0.rv-era-renaissance .rv-chest{animation:rv-e-flip .55s both}
.rv-anim.rv-s0.rv-era-sail .rv-chest{animation:rv-e-wave .6s both}
.rv-anim.rv-s0.rv-era-steam .rv-chest{animation:rv-e-pop .55s both}
.rv-anim.rv-s0.rv-era-modern .rv-chest{animation:rv-e-slide .5s both}
.rv-anim.rv-s0.rv-era-jazz .rv-chest{animation:rv-e-trap .55s both}
.rv-anim.rv-s0.rv-era-future .rv-chest{animation:rv-e-mat .6s both}
.rv-era-bronze.rv-landed .rv-inner,.rv-era-ancient.rv-landed .rv-inner,.rv-era-sail.rv-landed .rv-inner,.rv-era-future.rv-landed .rv-inner,.rv-era-renaissance.rv-landed .rv-inner,.rv-era-jazz.rv-landed .rv-inner{animation:none}
@keyframes rv-e-rise{0%{opacity:0;transform:translateY(calc(var(--u)*28)) scale(.8)}35%{opacity:1}75%{transform:translateY(calc(var(--u)*-3)) scale(1.04)}100%{opacity:1;transform:none}}
@keyframes rv-e-desc{0%{opacity:0;transform:translateY(calc(var(--u)*-62)) scale(1.18)}30%{opacity:1}100%{opacity:1;transform:none}}
@keyframes rv-e-strike{0%,26%{opacity:0;transform:none}28%{opacity:1;filter:brightness(6)}50%{filter:brightness(1.8)}100%{opacity:1;filter:none;transform:none}}
@keyframes rv-e-swing{0%{opacity:0;transform:translateY(calc(var(--u)*-80)) rotate(-10deg)}15%{opacity:1}65%{transform:translateY(0) rotate(5deg)}82%{transform:rotate(-3deg)}100%{opacity:1;transform:none}}
@keyframes rv-e-flip{0%{opacity:0;transform:perspective(calc(var(--u)*120)) rotateY(-100deg) scale(.6)}45%{opacity:1}75%{transform:perspective(calc(var(--u)*120)) rotateY(10deg) scale(1.06)}100%{opacity:1;transform:none}}
@keyframes rv-e-wave{0%{opacity:0;transform:translate(calc(var(--u)*-14),calc(var(--u)*24)) rotate(-14deg)}30%{opacity:1}55%{transform:translate(calc(var(--u)*4),calc(var(--u)*-3)) rotate(8deg)}78%{transform:rotate(-4deg)}100%{opacity:1;transform:none}}
@keyframes rv-e-pop{0%{opacity:0;transform:translateY(calc(var(--u)*30)) scale(1,.5)}25%{opacity:1}55%{transform:translateY(calc(var(--u)*-7)) scale(.94,1.1)}78%{transform:translateY(0) scale(1.06,.94)}100%{opacity:1;transform:none}}
@keyframes rv-e-slide{0%{opacity:0;transform:translateX(calc(var(--u)*-90)) skewX(14deg)}20%{opacity:1}70%{transform:translateX(calc(var(--u)*4)) skewX(-4deg)}100%{opacity:1;transform:none}}
@keyframes rv-e-trap{0%{opacity:0;transform:translateY(calc(var(--u)*36)) scale(.55) rotate(10deg)}30%{opacity:1}60%{transform:translateY(calc(var(--u)*-6)) scale(1.06) rotate(-5deg)}100%{opacity:1;transform:none}}
@keyframes rv-e-mat{0%{opacity:0;clip-path:inset(100% 0 0 0);filter:brightness(3) saturate(0)}60%{opacity:1;clip-path:inset(0 0 0 0);filter:brightness(1.6) hue-rotate(40deg)}80%{filter:brightness(1.2);transform:translateX(calc(var(--u)*1.2))}90%{transform:translateX(calc(var(--u)*-1))}100%{opacity:1;clip-path:inset(0);filter:none;transform:none}}

/* stone: torches */
.rx-torch{position:absolute;bottom:4%;width:calc(var(--u)*6);height:calc(var(--u)*42);opacity:0}
.rx-torch.l{left:5%}.rx-torch.r{right:5%}
.rv-s0 .rx-torch{opacity:1}.rv-anim .rx-torch{transition:opacity .4s}
.rx-stick{position:absolute;left:30%;width:40%;bottom:0;top:28%;background:linear-gradient(90deg,#5a3a20,#8a5a30 50%,#4a2e18);border-radius:3px;box-shadow:0 0 0 1.5px #2a180c}
.rx-flame{position:absolute;left:50%;top:0;width:calc(var(--u)*9);height:calc(var(--u)*13);margin-left:calc(var(--u)*-4.5);border-radius:50% 50% 50% 50%/70% 70% 30% 30%;background:radial-gradient(ellipse at 50% 85%,#fff6c0 0,#ffc247 38%,#e8582e 72%,rgba(232,88,46,0) 100%);transform-origin:50% 100%;animation:rx-flick .45s ease-in-out infinite alternate}
.rx-fglow{position:absolute;left:50%;top:-14%;width:calc(var(--u)*34);height:calc(var(--u)*34);margin-left:calc(var(--u)*-17);border-radius:50%;background:radial-gradient(closest-side,rgba(255,170,70,.55),transparent);animation:rx-flick .7s ease-in-out infinite alternate}
.rv-s2 .rx-flame{filter:brightness(1.4) saturate(1.2)}
@keyframes rx-flick{0%{transform:scale(1,.92) rotate(-3deg);opacity:.85}100%{transform:scale(.92,1.08) rotate(3deg);opacity:1}}
/* bronze: water rings on the floor */
.rx-rip{position:absolute;left:14%;width:72%;bottom:-6%;height:15%;border:2px solid rgba(160,240,235,.7);border-radius:50%;opacity:0}
.rv-anim.rv-s0 .rx-rip{animation:rx-rip 2.8s ease-out infinite}
@keyframes rx-rip{0%{opacity:.9;transform:scale(.45)}100%{opacity:0;transform:scale(1.35)}}
/* ancient: marble columns and a column of light */
.rx-col{position:absolute;bottom:2%;width:calc(var(--u)*10);height:68%;border-radius:3px 3px 0 0;background:repeating-linear-gradient(90deg,rgba(0,0,0,.18) 0 2px,transparent 2px 6px),linear-gradient(90deg,#c7bda6,#f6f1e6 40%,#b4a98f);box-shadow:0 0 0 1.5px rgba(60,50,30,.5);opacity:0}
.rx-col::before,.rx-col::after{content:'';position:absolute;left:-12%;right:-12%;height:6%;background:linear-gradient(180deg,#fff,#cfc4aa);box-shadow:0 0 0 1.5px rgba(60,50,30,.5)}
.rx-col::before{top:-3%}.rx-col::after{bottom:-2%}
.rx-col.l{left:3%}.rx-col.r{right:3%}
.rv-s0 .rx-col{opacity:.95}.rv-anim .rx-col{transition:opacity .5s}
.rx-lbeam{position:absolute;left:28%;width:44%;top:-30%;height:100%;background:linear-gradient(180deg,rgba(255,240,180,.6),rgba(255,240,180,0));clip-path:polygon(32% 0,68% 0,100% 100%,0 100%);opacity:0}
.rv-s0 .rx-lbeam{opacity:.5}.rv-s2 .rx-lbeam{opacity:1}.rv-anim .rx-lbeam{transition:opacity .5s}
/* norse: lightning */
.rx-bolt{position:absolute;left:40%;width:20%;top:-14%;height:74%;opacity:0;filter:drop-shadow(0 0 8px #8fd0ff) drop-shadow(0 0 18px #4a8fff)}
.rx-bolt svg{width:100%;height:100%}
.rx-flash{position:absolute;inset:0;background:#cfe8ff;opacity:0;pointer-events:none;z-index:2}
.rv-anim.rv-s0 .rx-bolt{animation:rx-bolt .5s both}
.rv-anim.rv-s0 .rx-flash{animation:rx-fl .5s both}
.rv-anim.rv-s3 .rx-flash{animation:rx-fl2 .5s both}
@keyframes rx-bolt{0%,24%{opacity:0}28%{opacity:1}36%{opacity:.15}44%{opacity:1}100%{opacity:0}}
@keyframes rx-fl{0%,24%{opacity:0}28%{opacity:.7}40%{opacity:.1}46%{opacity:.5}100%{opacity:0}}
@keyframes rx-fl2{0%{opacity:.55}100%{opacity:0}}
/* middle ages: hanging banners */
.rx-ban{position:absolute;top:-2%;width:calc(var(--u)*13);height:calc(var(--u)*44);background:linear-gradient(90deg,#8e2a22,#cb523b 40%,#8e2a22);clip-path:polygon(0 0,100% 0,100% 88%,50% 100%,0 88%);transform-origin:50% 0;animation:rx-sway 3.4s ease-in-out infinite alternate;border-top:calc(var(--u)*1.4) solid #f2b632;opacity:0}
.rx-ban.l{left:4%}.rx-ban.r{right:4%;animation-delay:-1.7s}
.rv-s0 .rx-ban{opacity:1}.rv-anim .rx-ban{transition:opacity .4s}
.rx-emb{position:absolute;left:50%;top:22%;width:calc(var(--u)*7);height:calc(var(--u)*7);margin-left:calc(var(--u)*-3.5);border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff2b0,#f2b632 60%,#c7821a);box-shadow:0 0 0 1.5px #5a1a10}
@keyframes rx-sway{0%{transform:rotate(-3deg)}100%{transform:rotate(3deg)}}
/* renaissance: velvet curtains part */
.rx-cur{position:absolute;top:0;bottom:0;width:52%;z-index:6;pointer-events:none;background:repeating-linear-gradient(90deg,#5a0f22 0 6%,#8d1f3a 6% 12%,#6a1228 12% 17%);box-shadow:inset 0 -14px 34px rgba(0,0,0,.55),inset 0 14px 30px rgba(0,0,0,.35);transition:transform .9s cubic-bezier(.6,0,.2,1)}
.rx-cur.l{left:0;transform:translateX(-86%);border-right:calc(var(--u)*1.2) solid #e0b450}
.rx-cur.r{right:0;transform:translateX(86%);border-left:calc(var(--u)*1.2) solid #e0b450}
.rv-anim:not(.rv-s0) .rx-cur{transform:none;transition:none}
/* age of sail: sea, swell and fog */
.rx-sea{position:absolute;left:-5%;width:220%;height:calc(var(--u)*16);background:var(--wc);-webkit-mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 40' preserveAspectRatio='none'%3E%3Cpath d='M0,20Q25,0 50,20T100,20V40H0Z'/%3E%3C/svg%3E") repeat-x;mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 40' preserveAspectRatio='none'%3E%3Cpath d='M0,20Q25,0 50,20T100,20V40H0Z'/%3E%3C/svg%3E") repeat-x;-webkit-mask-size:calc(var(--u)*25) 100%;mask-size:calc(var(--u)*25) 100%;animation:rx-sea 7s linear infinite}
.rx-sea.s1{--wc:rgba(36,110,160,.8);bottom:2%}
.rx-sea.s2{--wc:rgba(130,205,238,.6);bottom:-4%;animation-duration:4.6s;animation-direction:reverse}
@keyframes rx-sea{to{transform:translateX(calc(var(--u)*-25))}}
.rx-fog{position:absolute;left:-10%;width:120%;bottom:0;height:50%;background:radial-gradient(ellipse at 30% 70%,rgba(200,230,255,.35),transparent 60%),radial-gradient(ellipse at 75% 60%,rgba(200,230,255,.28),transparent 60%);animation:rx-fog 9s ease-in-out infinite alternate}
@keyframes rx-fog{to{transform:translateX(calc(var(--u)*10))}}
/* steam age: turning gears and pipes */
.rx-gear{position:absolute;border-radius:50%;--gc:rgba(190,150,80,.5);background:radial-gradient(circle,transparent 38%,var(--gc) 39% 70%,transparent 71%),repeating-conic-gradient(var(--gc) 0 11deg,transparent 11deg 22.5deg);-webkit-mask-image:radial-gradient(circle,transparent 37%,#000 38%,#000 97%,transparent 98%);mask-image:radial-gradient(circle,transparent 37%,#000 38%,#000 97%,transparent 98%);opacity:0}
.rv-s0 .rx-gear{opacity:1}.rv-anim .rx-gear{transition:opacity .5s}
.rx-gear.g1{width:calc(var(--u)*44);height:calc(var(--u)*44);left:-8%;top:6%;animation:rx-spin 24s linear infinite}
.rx-gear.g2{width:calc(var(--u)*30);height:calc(var(--u)*30);right:-4%;top:2%;animation:rx-spin 16s linear infinite reverse}
.rx-gear.g3{width:calc(var(--u)*22);height:calc(var(--u)*22);right:10%;top:38%;animation:rx-spin 11s linear infinite}
@keyframes rx-spin{to{transform:rotate(360deg)}}
.rx-pipe{position:absolute;bottom:0;width:calc(var(--u)*5);height:74%;background:linear-gradient(90deg,#6a5a34,#d6b668 45%,#5a4a2a);border-radius:3px;box-shadow:0 0 0 1.5px #2a200c;opacity:.85}
.rx-pipe.l{left:2%}.rx-pipe.r{right:2%}
.rx-pipe::before{content:'';position:absolute;left:-60%;right:-60%;top:30%;height:calc(var(--u)*3);background:linear-gradient(180deg,#e6c97a,#8a6e34);border-radius:2px;box-shadow:0 0 0 1.5px #2a200c}
/* modern: searchlights and a camera flash */
.rx-bm{position:absolute;bottom:-4%;width:calc(var(--u)*40);height:130%;background:linear-gradient(180deg,rgba(220,240,255,.4),rgba(220,240,255,0));clip-path:polygon(44% 100%,56% 100%,100% 0,0 0);transform-origin:50% 100%;opacity:0}
.rx-bm.l{left:-4%;transform:rotate(-14deg)}.rx-bm.r{right:-4%;transform:rotate(14deg)}
.rv-s0 .rx-bm{opacity:1}.rv-anim .rx-bm{transition:opacity .4s}
.rv-s0 .rx-bm.l{animation:rx-swl 4.4s ease-in-out infinite alternate}.rv-s0 .rx-bm.r{animation:rx-swr 5.2s ease-in-out infinite alternate}
@keyframes rx-swl{0%{transform:rotate(-20deg)}100%{transform:rotate(16deg)}}
@keyframes rx-swr{0%{transform:rotate(20deg)}100%{transform:rotate(-16deg)}}
.rx-cam{position:absolute;inset:0;background:#fff;opacity:0;pointer-events:none;z-index:2}
.rv-anim.rv-s3 .rx-cam{animation:rx-fl2 .5s ease-out both}
/* jazz: deco sunburst and marquee bulbs */
.rx-dsun{position:absolute;left:50%;top:60%;width:calc(var(--u)*140);height:calc(var(--u)*140);margin:calc(var(--u)*-70) 0 0 calc(var(--u)*-70);border-radius:50%;background:repeating-conic-gradient(from 0deg,rgba(217,194,122,.55) 0 4deg,transparent 4deg 15deg);-webkit-mask-image:radial-gradient(closest-side,transparent 18%,#000 40%,transparent 100%);mask-image:radial-gradient(closest-side,transparent 18%,#000 40%,transparent 100%);opacity:0}
.rv-s0 .rx-dsun{opacity:.9;animation:rx-pulse 3s ease-in-out infinite}.rv-anim .rx-dsun{transition:opacity .5s}
@keyframes rx-pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.06)}}
.rx-bulb{position:absolute;width:calc(var(--u)*2.2);height:calc(var(--u)*2.2);margin:calc(var(--u)*-1.1);border-radius:50%;background:#ffe9a8;box-shadow:0 0 8px 2px #ffd35a;opacity:0}
.rv-s0 .rx-bulb{animation:rx-blink 1.2s steps(2) infinite}
@keyframes rx-blink{0%{opacity:1}50%{opacity:.25}}
/* future: floor grid, hologram rings, scanner */
.rx-grid{position:absolute;left:-30%;right:-30%;bottom:-8%;height:46%;background:repeating-linear-gradient(90deg,rgba(89,230,255,.55) 0 1px,transparent 1px calc(var(--u)*8)),repeating-linear-gradient(0deg,rgba(89,230,255,.55) 0 1px,transparent 1px calc(var(--u)*6));transform:perspective(calc(var(--u)*60)) rotateX(62deg);transform-origin:50% 100%;-webkit-mask-image:linear-gradient(0deg,#000,transparent);mask-image:linear-gradient(0deg,#000,transparent);opacity:0}
.rv-s0 .rx-grid{opacity:.85}.rv-anim .rx-grid{transition:opacity .5s}
.rx-hr{position:absolute;left:50%;top:70%;border:2px solid rgba(89,230,255,.75);border-radius:50%;box-shadow:0 0 10px rgba(89,230,255,.6),inset 0 0 10px rgba(89,230,255,.4);opacity:0}
.rx-hr.h1{width:calc(var(--u)*78);height:calc(var(--u)*20);margin:calc(var(--u)*-10) 0 0 calc(var(--u)*-39)}
.rx-hr.h2{width:calc(var(--u)*58);height:calc(var(--u)*15);margin:calc(var(--u)*-7.5) 0 0 calc(var(--u)*-29)}
.rv-s0 .rx-hr{animation:rx-hr 2.2s ease-in-out infinite}.rv-s0 .rx-hr.h2{animation-delay:-1.1s}
.rv-s3 .rx-hr{animation:none;opacity:.25}
@keyframes rx-hr{0%{opacity:0;transform:translateY(calc(var(--u)*8)) scale(.8)}50%{opacity:.9}100%{opacity:0;transform:translateY(calc(var(--u)*-34)) scale(1.05)}}
.rx-scan{position:absolute;left:14%;width:72%;height:2px;background:#aff;box-shadow:0 0 12px 3px #59e6ff;top:92%;opacity:0}
.rv-anim.rv-s0 .rx-scan{animation:rx-scan .6s ease-in-out both}
.rv-anim.rv-s2 .rx-scan{animation:rx-scan2 .9s ease-out both}
@keyframes rx-scan{0%{opacity:1;top:94%}100%{opacity:0;top:40%}}
@keyframes rx-scan2{0%{opacity:1;top:44%}100%{opacity:0;top:90%}}
`;
