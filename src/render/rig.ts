// Cut-out rigs for the painted enemy sprites.
//
// Each painted sprite is one flat picture, so the renderer rigs it once (per zoom) from its own pixels and bakes a
// short cycle of posed frames from it:
//   1. Analysis. The opaque mask is labelled into connected parts. Scanning up from the feet, the rows where two or
//      more ground-touching parts stay separate are the legs; where they merge is the hip line. Each leg gets a hip
//      pivot at its top and a knee halfway down. Above the hips the body gets a neck (the head is the top ~36%), two
//      shoulders at the edges of the torso core, and the pelvis.
//   2. Skinning. The sprite is cut into layers (each leg, then the body, which overlaps the hip joints so they never
//      show a seam) and every layer is covered by a triangle mesh. Each mesh vertex carries weights for the bones
//      near it (thigh/shin for legs; torso, head, front and back arm for the body), blended smoothly across joints.
//   3. Posing. Per frame each bone gets a 2D transform (thighs swing about the hips, shins bend at the knees in the
//      swing phase, the pelvis dips at each footfall and the legs compress under it, the torso leans and counter-
//      rotates, arms swing against the legs, the head nods a beat behind). Vertices are skinned by linear blending
//      and every triangle is drawn with its own affine texture map; the frame is then dropped so the lowest foot
//      touches the ground.
// Riders, gliders, hoverers, hoppers and boats get rigs of their own (a rider leaning and bobbing over a sprung
// vehicle, a glider pushing and swaying, a drone tilting with a lagging top, a spring that compresses and throws the
// body up, a boat's deck and rigging swaying behind its hull). Frames are baked once and reused, so drawing a rigged
// enemy costs one image draw, the same as an unrigged one.
import type { Motion } from './figures';

/** Posed frames per cycle. */
export const RIG_FRAMES = 12;

type M = [number, number, number, number, number, number]; // canvas affine: x' = a x + c y + e, y' = b x + d y + f
const I: M = [1, 0, 0, 1, 0, 0];
function mul(p: M, q: M): M { // p ∘ q (q first)
  return [p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1], p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3], p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5]];
}
function rotAbout(x: number, y: number, a: number): M {
  const c = Math.cos(a), s = Math.sin(a);
  return [c, s, -s, c, x - c * x + s * y, y - s * x - c * y];
}
function scaleAbout(x: number, y: number, sx: number, sy: number): M { return [sx, 0, 0, sy, x - sx * x, y - sy * y]; }
const tr = (dx: number, dy: number): M => [1, 0, 0, 1, dx, dy];
const sstep = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

interface Leg { cx: number; hipY: number; kneeX: number; kneeY: number; footY: number; feet: [number, number][]; x0: number; x1: number; mask: Uint8Array; side: number }
interface Layer {
  img: HTMLCanvasElement;
  /** mesh vertices (source positions), weights per bone, triangles (vertex index triples) */
  vx: Float32Array; vy: Float32Array; w: Float32Array[]; tris: Uint16Array;
  bones: string[];
}
export interface Rig {
  w: number; h: number; motion: Motion;
  /** body bbox and joints, canvas px */
  top: number; bottom: number; left: number; right: number; cx: number;
  hipY: number; neckY: number; shY: number; core: number; headX: number;
  legs: Leg[];
  layers: Layer[];
  /** margin added around the posed frame so swinging parts never clip */
  m: number;
  /** rowed boat: oars are stroked over the hull */
  oars: boolean;
}

const ALPHA = 60;

/** Builds the rig of a baked sprite (a canvas with the feet on row `foot`). Null when the sprite is too small or empty. */
export function buildRig(src: HTMLCanvasElement, motion: Motion, key = ''): Rig | null {
  const W = src.width, H = src.height;
  if (W < 8 || H < 10) return null;
  const sc = src.getContext('2d', { willReadFrequently: true } as CanvasRenderingContext2DSettings) as CanvasRenderingContext2D | null;
  if (!sc) return null;
  let data: ImageData;
  try { data = sc.getImageData(0, 0, W, H); } catch { return null; }
  const px = data.data, on = new Uint8Array(W * H);
  let top = H, bottom = -1, left = W, right = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (px[(y * W + x) * 4 + 3] > ALPHA) { on[y * W + x] = 1; if (y < top) top = y; if (y > bottom) bottom = y; if (x < left) left = x; if (x > right) right = x; }
  if (bottom - top < 10 || right - left < 6) return null;
  const bh = bottom - top + 1, bw = right - left + 1;
  let sx = 0, sn = 0;
  for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) if (on[y * W + x]) { sx += x; sn++; }
  const cx = sn ? sx / sn : (left + right) / 2;

  // ── legs: ground-touching parts that stay apart, scanned up from the feet
  let legs: Leg[] = [];
  let hipY = bottom - bh * 0.28;
  if (motion === 'walk' || motion === 'stomp') {
    const found = findLegs(on, W, top, bottom, left, right);
    if (found) { legs = found.legs; hipY = found.hipY; }
  }
  const upH = Math.max(4, hipY - top);
  const neckY = top + upH * 0.36;
  const shY = neckY + upH * 0.1;
  // torso core: the width of the body at the waist (the run that holds the centre), so arms stick out beyond it
  let core = bw * 0.22;
  {
    const y = Math.round(Math.min(bottom, Math.max(top, hipY - upH * 0.2)));
    let a = Math.round(cx), b = Math.round(cx);
    while (a > left && on[y * W + a - 1]) a--;
    while (b < right && on[y * W + b + 1]) b++;
    if (on[y * W + Math.round(cx)]) core = Math.max(bw * 0.12, Math.min(bw * 0.32, (b - a) / 2));
  }
  let hx = 0, hn = 0;
  for (let y = top; y < neckY; y++) for (let x = left; x <= right; x++) if (on[y * W + x]) { hx += x; hn++; }
  const headX = hn ? hx / hn : cx;
  const m = Math.ceil(Math.max(4, bh * 0.14));
  const rig: Rig = { w: W, h: H, motion, top, bottom, left, right, cx, hipY, neckY, shY, core, headX, legs, layers: [], m, oars: motion === 'boat' && /_(stone|bronze|ancient|norse|middle|renaissance)_/.test(key) };

  // ── layers: each leg (behind), then the body over the hip joints
  const ov = Math.max(2, bh * 0.05);
  const bodyMask = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) bodyMask[i] = on[i] || px[i * 4 + 3] > 0 ? 1 : 0;
  for (const L of legs) {
    // the leg owns its part below the hips and its column of the overlap band just above them
    const lm = new Uint8Array(W * H);
    for (let y = Math.floor(hipY - ov); y < H; y++) for (let x = Math.max(0, L.x0 - 1); x <= Math.min(W - 1, L.x1 + 1); x++) {
      const i = y * W + x;
      if (y >= hipY ? L.mask[i] || (px[i * 4 + 3] > 0 && near(L.mask, W, H, x, y)) : px[i * 4 + 3] > 0) lm[i] = 1;
    }
    for (let i = 0; i < W * H; i++) if (L.mask[i]) bodyMask[i] = 0; // below the band the body no longer holds the leg
    for (let y = Math.ceil(hipY); y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (bodyMask[i] && !on[i] && near(L.mask, W, H, x, y)) bodyMask[i] = 0; }
    const by = Math.floor(hipY - ov);
    rig.layers.push(layer(src, lm, W, H, L.x0 - 2, by, L.x1 + 2, H - 1, ['thigh', 'shin'], (x, y) => {
      const s = sstep(L.kneeY - bh * 0.06, L.kneeY + bh * 0.06, y);
      return [1 - s, s];
    }));
  }
  // keep the overlap band in the body too, so the hip joint is always covered
  for (const L of legs) for (let y = Math.floor(hipY - ov); y < Math.ceil(hipY + ov) && y < H; y++) for (let x = L.x0; x <= L.x1; x++) { const i = y * W + x; if (px[i * 4 + 3] > 0) bodyMask[i] = 1; }
  const bones = bodyBones(motion);
  rig.layers.push(layer(src, bodyMask, W, H, 0, 0, W - 1, H - 1, bones, (x, y) => bodyWeights(rig, motion, x, y)));
  return rig;
}

function near(mask: Uint8Array, W: number, H: number, x: number, y: number): boolean {
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < W && Y < H && mask[Y * W + X]) return true; }
  return false;
}

/** Scans up from the feet for parts that touch the ground and stay apart: the legs, and the hip line where they join. */
function findLegs(on: Uint8Array, W: number, top: number, bottom: number, left: number, right: number): { legs: Leg[]; hipY: number } | null {
  const bh = bottom - top + 1, bw = right - left + 1;
  const ground = bottom - Math.max(2, bh * 0.07);
  const lab = new Int32Array(W * H0(on, W));
  let best: { y: number; comps: Comp[] } | null = null;
  // scan candidate hip rows upward; the legs are the parts below the row that touch the ground
  for (let y = Math.round(bottom - bh * 0.12); y >= Math.round(bottom - bh * 0.6); y -= 1) {
    const comps = label(on, lab, W, y, bottom, left, right).filter((c) => c.maxY >= ground && c.h >= bh * 0.1 && c.w <= bw * 0.45 && c.n >= 6);
    if (comps.length >= 2) best = { y, comps };
    else if (best) break;
  }
  if (!best || best.y > bottom - bh * 0.14) return null;
  const hipY = best.y;
  const legs: Leg[] = best.comps.sort((a, b) => a.cx - b.cx).slice(0, 8).map((c, i, all) => {
    const mask = new Uint8Array(on.length); for (const k of c.idx) mask[k] = 1;
    const kneeY = hipY + (c.maxY - hipY) * 0.5;
    // the knee sits on the leg as drawn (a leg drawn swung back has its knee well behind the hip)
    let kx = 0, kn = 0, fx0 = Infinity, fx1 = -Infinity;
    for (const k of c.idx) {
      const X = k % W, Y = (k - X) / W;
      if (Math.abs(Y - kneeY) <= 1.5) { kx += X; kn++; }
      if (Y >= c.maxY - 2) { if (X < fx0) fx0 = X; if (X > fx1) fx1 = X; }
    }
    return {
      cx: c.topX, hipY, kneeX: kn ? kx / kn : c.cx, kneeY, footY: c.maxY, x0: c.x0, x1: c.x1, mask,
      feet: [[fx0, c.maxY], [fx1, c.maxY], [(fx0 + fx1) / 2, c.maxY]] as [number, number][],
      side: all.length === 2 ? (i === 0 ? -1 : 1) : i % 2 ? 1 : -1,
    };
  });
  return { legs, hipY };
}
function H0(on: Uint8Array, W: number) { return on.length / W; }
interface Comp { n: number; x0: number; x1: number; maxY: number; minY: number; w: number; h: number; cx: number; topX: number; idx: number[] }
/** Connected parts of the mask within rows y0..y1 (4-neighbour flood fill). */
function label(on: Uint8Array, lab: Int32Array, W: number, y0: number, y1: number, left: number, right: number): Comp[] {
  lab.fill(0);
  const out: Comp[] = [];
  const stack: number[] = [];
  let id = 0;
  for (let y = y0; y <= y1; y++) for (let x = left; x <= right; x++) {
    const i0 = y * W + x;
    if (!on[i0] || lab[i0]) continue;
    id++;
    const idx: number[] = [];
    let n = 0, x0 = x, x1 = x, minY = y, maxY = y, sx = 0, tx = 0, tn = 0;
    stack.push(i0); lab[i0] = id;
    while (stack.length) {
      const i = stack.pop()!, X = i % W, Y = (i - X) / W;
      idx.push(i); n++; sx += X;
      if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y > maxY) maxY = Y;
      if (Y < minY) { minY = Y; tx = 0; tn = 0; }
      if (Y === minY) { tx += X; tn++; }
      if (X > left && on[i - 1] && !lab[i - 1]) { lab[i - 1] = id; stack.push(i - 1); }
      if (X < right && on[i + 1] && !lab[i + 1]) { lab[i + 1] = id; stack.push(i + 1); }
      if (Y > y0 && on[i - W] && !lab[i - W]) { lab[i - W] = id; stack.push(i - W); }
      if (Y < y1 && on[i + W] && !lab[i + W]) { lab[i + W] = id; stack.push(i + W); }
    }
    out.push({ n, x0, x1, minY, maxY, w: x1 - x0 + 1, h: maxY - minY + 1, cx: sx / n, topX: tn ? tx / tn : sx / n, idx });
  }
  return out;
}

function bodyBones(motion: Motion): string[] {
  switch (motion) {
    case 'walk': case 'stomp': return ['torso', 'head', 'armF', 'armB', 'skirtF', 'skirtB'];
    case 'ride': case 'glide': return ['base', 'rider', 'head'];
    case 'hover': return ['base', 'top'];
    case 'hop': return ['spring', 'body', 'head'];
    default: return ['hull', 'rig'];
  }
}
/** Bone weights of a body vertex at (x, y), in the order of bodyBones. */
function bodyWeights(r: Rig, motion: Motion, x: number, y: number): number[] {
  const bh = r.bottom - r.top, upH = r.hipY - r.top;
  switch (motion) {
    case 'walk': case 'stomp': {
      const head = 1 - sstep(r.neckY - upH * 0.08, r.neckY + upH * 0.08, y);
      // arms: what lies beyond the torso core between the shoulders and the hips
      const out = Math.abs(x - r.cx) - r.core;
      const lat = sstep(0, r.core * 0.9 + 2, out);
      const band = sstep(r.neckY, r.shY + upH * 0.05, y) * (1 - sstep(r.hipY + bh * 0.05, r.hipY + bh * 0.25, y));
      const arm = lat * band * (1 - head);
      // with no separate legs, the lower body sways like a robe or a pair of legs inside one
      const skirt = r.legs.length ? 0 : sstep(r.hipY - bh * 0.05, r.bottom, y) * (1 - arm);
      const torso = Math.max(0, 1 - head - arm - skirt);
      return [torso, head, x > r.cx ? arm : 0, x <= r.cx ? arm : 0, x > r.cx ? skirt : 0, x <= r.cx ? skirt : 0];
    }
    case 'ride': case 'glide': {
      const splitY = r.top + bh * (motion === 'glide' ? 0.8 : 0.55);
      const rider = 1 - sstep(splitY - bh * 0.06, splitY + bh * 0.08, y);
      const head = rider * (1 - sstep(r.top + bh * 0.18, r.top + bh * 0.3, y));
      return [1 - rider, rider - head, head];
    }
    case 'hover': { const t = 1 - sstep(r.top + bh * 0.2, r.bottom, y); return [1 - t, t]; }
    case 'hop': {
      const spring = sstep(r.bottom - bh * 0.42, r.bottom - bh * 0.25, y);
      const head = (1 - spring) * (1 - sstep(r.top + bh * 0.25, r.top + bh * 0.38, y));
      return [spring, 1 - spring - head, head];
    }
    default: { const rg = 1 - sstep(r.top + bh * 0.35, r.bottom - bh * 0.3, y); return [1 - rg, rg]; }
  }
}

/** A layer: the masked part of the source and a triangle mesh over its box. */
function layer(src: HTMLCanvasElement, mask: Uint8Array, W: number, H: number, x0: number, y0: number, x1: number, y1: number, bones: string[], wf: (x: number, y: number) => number[]): Layer {
  x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0)); x1 = Math.min(W - 1, Math.ceil(x1)); y1 = Math.min(H - 1, Math.ceil(y1));
  const img = document.createElement('canvas'); img.width = W; img.height = H;
  const c = img.getContext('2d')!;
  c.drawImage(src, 0, 0);
  const id = c.getImageData(0, 0, W, H), d = id.data;
  for (let i = 0; i < W * H; i++) if (!mask[i]) d[i * 4 + 3] = 0;
  c.putImageData(id, 0, 0);
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  const cols = Math.max(2, Math.min(10, Math.round(bw / 6))), rows = Math.max(3, Math.min(16, Math.round(bh / 5)));
  const nv = (cols + 1) * (rows + 1);
  const vx = new Float32Array(nv), vy = new Float32Array(nv);
  const w = bones.map(() => new Float32Array(nv));
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const k = j * (cols + 1) + i, X = x0 + (bw * i) / cols, Y = y0 + (bh * j) / rows;
    vx[k] = X; vy[k] = Y;
    const ws = wf(X, Y);
    let s = 0; for (const v of ws) s += v;
    for (let b = 0; b < bones.length; b++) w[b][k] = s > 0 ? ws[b] / s : b === 0 ? 1 : 0;
  }
  // triangles over cells that hold any pixel of the layer
  const tl: number[] = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const cx0 = Math.floor(x0 + (bw * i) / cols), cx1 = Math.ceil(x0 + (bw * (i + 1)) / cols), cy0 = Math.floor(y0 + (bh * j) / rows), cy1 = Math.ceil(y0 + (bh * (j + 1)) / rows);
    let any = false;
    for (let y = Math.max(0, cy0); y <= Math.min(H - 1, cy1) && !any; y++) for (let x = Math.max(0, cx0); x <= Math.min(W - 1, cx1); x++) if (d[(y * W + x) * 4 + 3] > 0) { any = true; break; }
    if (!any) continue;
    const a = j * (cols + 1) + i, b = a + 1, e = a + cols + 1, f = e + 1;
    tl.push(a, b, f, a, f, e);
  }
  return { img, vx, vy, w, tris: new Uint16Array(tl), bones };
}

/** Bone transforms of a rig at cycle phase u (0..1). */
function pose(r: Rig, u: number): Record<string, M> {
  const a = u * Math.PI * 2, s = Math.sin(a), co = Math.cos(a);
  const bh = r.bottom - r.top, upH = r.hipY - r.top;
  const out: Record<string, M> = {};
  switch (r.motion) {
    case 'walk': case 'stomp': {
      const heavy = r.motion === 'stomp';
      const legA = heavy ? 0.3 : 0.5, bob = bh * (heavy ? 0.045 : 0.042);
      // the pelvis is lowest when the stride is widest (footfall) and highest as the legs pass
      const dip = bob * Math.abs(s);
      const lean = heavy ? 0.045 : 0.1, twist = (heavy ? 0.04 : 0.07) * Math.sin(2 * a);
      const torso = mul(mul(tr(0, dip), scaleAbout(r.cx, r.hipY, 1 + 0.018 * Math.abs(co), 1 - 0.022 * Math.abs(s))), rotAbout(r.cx, r.hipY, lean + twist * 0.5));
      out.torso = torso;
      // the head nods a beat behind the step and keeps the eyes level against the lean
      out.head = mul(torso, rotAbout(r.headX, r.neckY, -lean * 0.6 + (heavy ? 0.03 : 0.05) * Math.sin(2 * a - 0.9)));
      // arms swing against the legs about the shoulders
      const armA = (heavy ? 0.22 : 0.45) * s;
      out.armF = mul(torso, rotAbout(r.cx + r.core * 0.6, r.shY, armA));
      out.armB = mul(torso, rotAbout(r.cx - r.core * 0.6, r.shY, -(heavy ? 0.22 : 0.45) * Math.sin(a - 0.35)));
      out.skirtF = mul(torso, rotAbout(r.cx, r.hipY, -0.14 * s));
      out.skirtB = mul(torso, rotAbout(r.cx, r.hipY, 0.14 * s));
      r.legs.forEach((L, i) => {
        const ph = a + (L.side > 0 ? 0 : Math.PI) + (r.legs.length > 2 ? Math.floor(i / 2) * 0.9 : 0);
        const sl = Math.sin(ph), cl = Math.cos(ph);
        // negative = foot forward (facing right); the back swing is shorter, as the art already draws legs mid-stride
        const swing = -legA * sl * (sl < 0 ? 0.65 : 1);
        // the knee folds as the foot comes through, never while the leg is far behind (that would stretch the shin)
        const knee = (heavy ? 0.35 : 0.7) * Math.max(0, cl) * Math.max(0, sl + 0.35) / 1.35;
        // the hip rides with the pelvis: the leg compresses under the dip instead of tearing at the joint
        const legLen = Math.max(1, L.footY - L.hipY);
        const base = scaleAbout(L.cx, L.footY, 1, 1 - dip / legLen);
        const thigh = mul(base, rotAbout(L.cx, L.hipY, swing));
        out['thigh' + i] = thigh;
        out['shin' + i] = mul(thigh, rotAbout(L.kneeX, L.kneeY, knee));
      });
      break;
    }
    case 'ride': case 'glide': {
      const glide = r.motion === 'glide';
      // the vehicle rides its springs; the rider leans into it, bobbing a little behind
      const bounce = bh * (glide ? 0.02 : 0.03) * Math.abs(Math.sin(2 * a));
      const base = mul(scaleAbout(r.cx, r.bottom, 1, 1 - 0.04 * Math.abs(Math.sin(2 * a))), rotAbout(r.cx, r.bottom, 0.025 * Math.sin(2 * a + 0.5)));
      const pivotY = r.top + bh * (glide ? 0.8 : 0.55);
      const rider = mul(tr(0, bounce * 1.6), rotAbout(r.cx, pivotY, (glide ? 0.14 : 0.08) * s + (glide ? 0.05 : 0.03)));
      out.base = base; out.rider = rider;
      out.head = mul(rider, rotAbout(r.headX, r.top + bh * 0.25, 0.05 * Math.sin(a - 0.8)));
      break;
    }
    case 'hover': {
      out.base = mul(tr(0, bh * 0.025 * Math.sin(2 * a)), rotAbout(r.cx, r.bottom, 0.07 * s));
      out.top = mul(out.base, rotAbout(r.cx, r.top + bh * 0.6, 0.12 * Math.sin(a - 0.9)));
      break;
    }
    case 'hop': {
      // the spring compresses on landing (u near 0) and stretches at take-off; the body rides it
      const c = Math.max(0, co), st = Math.max(0, -co);
      const sy = 1 - 0.4 * c + 0.16 * st;
      const springTop = r.bottom - bh * 0.35;
      out.spring = scaleAbout(r.cx, r.bottom, 1 + 0.08 * c, sy);
      const drop = (springTop - r.bottom) * (sy - 1);
      out.body = mul(tr(0, -drop), rotAbout(r.cx, springTop, 0.05 * s));
      out.head = mul(out.body, rotAbout(r.headX, r.top + bh * 0.3, -0.07 * c + 0.04 * st));
      break;
    }
    default: { // boat: masts, sails and crew sway a beat behind the hull
            out.hull = mul(tr(0, bh * 0.03 * Math.sin(2 * a)), rotAbout(r.cx, r.bottom, 0.055 * Math.sin(a)));
      out.rig = mul(out.hull, rotAbout(r.cx, r.bottom - bh * 0.3, 0.08 * Math.sin(a - 1.1)));
      break;
    }
  }
  return out;
}

/** Renders the rig at phase u into a new canvas (the source size plus the margin on every side). */
export function posedFrame(r: Rig, u: number): HTMLCanvasElement {
  const P = pose(r, u), m = r.m, ua = u * Math.PI * 2;
  const bhh = r.bottom - r.top, fl = bhh * (r.motion === 'boat' ? 0.05 : r.motion === 'hover' ? 0.02 : 0.035);
  const cv = document.createElement('canvas'); cv.width = r.w + m * 2; cv.height = r.h + m * 2;
  const c = cv.getContext('2d')!;
  // skin every layer
  const skinned = r.layers.map((L, li) => {
    const n = L.vx.length, X = new Float32Array(n), Y = new Float32Array(n);
    const isLeg = li < r.legs.length;
    const mats = L.bones.map((b) => P[isLeg ? b + li : b] || I);
    for (let k = 0; k < n; k++) {
      let x = 0, y = 0;
      for (let b = 0; b < mats.length; b++) {
        const wt = L.w[b][k]; if (wt <= 0) continue;
        const M_ = mats[b], sx = L.vx[k], sy = L.vy[k];
        x += wt * (M_[0] * sx + M_[2] * sy + M_[4]); y += wt * (M_[1] * sx + M_[3] * sy + M_[5]);
      }
      if (!isLeg && fl > 0) { // secondary motion: the trailing edge (cloak, hair, banner, tail) ripples, more the further back and up
        const back = Math.max(0, (r.cx - L.vx[k]) / Math.max(1, (r.cx - r.left)));
        const up = 1 - Math.min(1, Math.max(0, (L.vy[k] - r.top) / Math.max(1, r.bottom - r.top)));
        const ph = ua * 2 - L.vx[k] * 0.09 - L.vy[k] * 0.05;
        y += Math.sin(ph) * fl * (back * back) * (0.4 + up) * 0.5;
        x += Math.cos(ph) * fl * back * 0.3;
      }
      if (!isLeg) {
        const vx = L.vx[k], vy = L.vy[k];
        const low = sstep(r.bottom - bhh * 0.38, r.bottom - bhh * 0.04, vy), hi = 1 - sstep(r.top, r.top + bhh * 0.3, vy);
        const fx = (vx - r.left) / Math.max(1, r.right - r.left);
        if ((r.motion === 'walk' || r.motion === 'stomp') && !r.legs.length) { // legless bodies (mammoths, mechs, spiders): feet lift in turn, the body rolls over them
          y -= Math.max(0, Math.sin(ua + fx * 6.3)) * bhh * (r.motion === 'stomp' ? 0.07 : 0.05) * low;
          x += Math.sin(ua + fx * 3) * bhh * 0.012 * low;
          y += Math.sin(ua * 2 + fx * 2) * bhh * 0.012 * hi;
        } else if (r.motion === 'ride' || r.motion === 'glide') { // wheels / skates take the bumps one after another
          y -= Math.max(0, Math.sin(ua * 2 - fx * 7)) * bhh * 0.03 * low;
        } else if (r.motion === 'boat') { // swell passing under the hull, bow lifting first
          y += Math.sin(ua - fx * 5) * bhh * 0.025 * low;
        } else if (r.motion === 'hover') { // rotors: blades foreshorten as they spin, thrusters pulse
          x = r.cx + (x - r.cx) * (1 + 0.18 * Math.sin(ua * 6) * hi);
          y += Math.sin(ua * 3 + fx * 4) * bhh * 0.012 * low;
        } else if (r.motion === 'hop') { // ears / arms flap on the landing
          x += Math.sin(ua * 2 - 1) * bhh * 0.02 * hi * (fx - 0.5);
        }
      }
      X[k] = x; Y[k] = y;
    }
    return { X, Y };
  });
  // the planted foot stays on the ground: drop (or raise) the frame so the lowest leg vertex meets the feet line
  let dy = 0;
  if (r.legs.length) {
    // the toe, heel and sole of each foot, carried by its shin
    let low = -Infinity;
    r.legs.forEach((L, li) => { const S = P['shin' + li] || I; for (const [x, y] of L.feet) { const Y = S[1] * x + S[3] * y + S[5]; if (Y > low) low = Y; } });
    if (isFinite(low)) dy = Math.max(-m, Math.min(m, r.bottom - low));
  }
  c.translate(m, m + dy);
  const base = c.getTransform();
  r.layers.forEach((L, li) => {
    const { X, Y } = skinned[li], t = L.tris;
    for (let q = 0; q < t.length; q += 3) {
      const i0 = t[q], i1 = t[q + 1], i2 = t[q + 2];
      triangle(c, base, L.img, L.vx[i0], L.vy[i0], L.vx[i1], L.vy[i1], L.vx[i2], L.vy[i2], X[i0], Y[i0], X[i1], Y[i1], X[i2], Y[i2]);
    }
  });
  if (r.oars) { // oar strokes: blades dip, pull back along the water and lift out again
    const bw = r.right - r.left, n = 4, hy = r.bottom - bhh * 0.3 + bhh * 0.03 * Math.sin(2 * ua);
    c.lineCap = 'round';
    for (let i = 0; i < n; i++) {
      const gx = r.left + bw * (0.3 + 0.5 * (i / (n - 1))), ph = ua + i * 0.5, st = Math.sin(ph), len = bhh * 0.42;
      const ang = 0.75 + st * 0.55, ex = gx - Math.sin(ang) * len * 0.9, ey = hy + Math.cos(ang) * len * 0.5;
      c.strokeStyle = '#4b3220'; c.lineWidth = Math.max(1.5, bhh * 0.02);
      c.beginPath(); c.moveTo(gx, hy); c.lineTo(ex, ey); c.stroke();
      c.fillStyle = '#7a5532'; c.beginPath(); c.ellipse(ex, ey, bhh * 0.045, bhh * 0.02, ang, 0, Math.PI * 2); c.fill();
    }
  }
  c.setTransform(1, 0, 0, 1, 0, 0);
  return cv;
}

/** Draws one textured triangle: source triangle s → destination triangle d, clipped (grown 0.6 px against seams). */
function triangle(c: CanvasRenderingContext2D, base: DOMMatrix, img: HTMLCanvasElement,
  s0x: number, s0y: number, s1x: number, s1y: number, s2x: number, s2y: number,
  d0x: number, d0y: number, d1x: number, d1y: number, d2x: number, d2y: number) {
  const den = (s1x - s0x) * (s2y - s0y) - (s2x - s0x) * (s1y - s0y);
  if (Math.abs(den) < 1e-6) return;
  const a = ((d1x - d0x) * (s2y - s0y) - (d2x - d0x) * (s1y - s0y)) / den;
  const b = ((d1y - d0y) * (s2y - s0y) - (d2y - d0y) * (s1y - s0y)) / den;
  const cc = ((d2x - d0x) * (s1x - s0x) - (d1x - d0x) * (s2x - s0x)) / den;
  const d = ((d2y - d0y) * (s1x - s0x) - (d1y - d0y) * (s2x - s0x)) / den;
  const e = d0x - a * s0x - cc * s0y, f = d0y - b * s0x - d * s0y;
  const mx = (d0x + d1x + d2x) / 3, my = (d0y + d1y + d2y) / 3;
  const grow = (x: number, y: number): [number, number] => { const dx = x - mx, dy = y - my, l = Math.hypot(dx, dy) || 1; return [x + (dx / l) * 0.6, y + (dy / l) * 0.6]; };
  const [p0x, p0y] = grow(d0x, d0y), [p1x, p1y] = grow(d1x, d1y), [p2x, p2y] = grow(d2x, d2y);
  c.save();
  c.setTransform(base);
  c.beginPath(); c.moveTo(p0x, p0y); c.lineTo(p1x, p1y); c.lineTo(p2x, p2y); c.closePath(); c.clip();
  c.transform(a, b, cc, d, e, f);
  c.drawImage(img, 0, 0);
  c.restore();
}
