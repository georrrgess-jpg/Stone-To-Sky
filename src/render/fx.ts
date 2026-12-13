// Small pooled particles for dust, debris, sparks, smoke, embers and coins. Purely visual.
type Ctx = CanvasRenderingContext2D;
const TAU = Math.PI * 2;

export const PK = { Dot: 0, Puff: 1, Spark: 2, Coin: 3, Chip: 4, Ember: 5, Ring: 6, Star: 7, Glow: 8 } as const;
type PKind = number;
interface P { k: PKind; x: number; y: number; z: number; vx: number; vy: number; vz: number; g: number; life: number; max: number; size: number; grow: number; col: string; rot: number; vr: number; drag: number }

/** A soft round glow in one colour, baked once (64 px) and stretched: used for glows, fireflies and lights. */
const glowCache = new Map<string, HTMLCanvasElement>();
export function glowSprite(col: string): HTMLCanvasElement {
  let cv = glowCache.get(col);
  if (cv) return cv;
  cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const g = cv.getContext('2d')!, gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.6)'); gr.addColorStop(0.65, 'rgba(255,255,255,0.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  g.globalCompositeOperation = 'source-in'; g.fillStyle = col; g.fillRect(0, 0, 64, 64);
  glowCache.set(col, cv);
  return cv;
}
/** A four-point sparkle path. */
export function sparkle(c: Ctx, x: number, y: number, r: number, rot = 0) {
  const ri = r * 0.28;
  c.beginPath();
  for (let i = 0; i < 8; i++) { const a = rot + (i * Math.PI) / 4, rr = i % 2 ? ri : r; c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  c.closePath();
}
/** Chip colours thrown up by a building of each material. */
export const CHIPS: Record<string, string[]> = {
  wood: ['#a87a48', '#7a5232', '#c9a06a'], clay: ['#c0623a', '#d9a26a', '#8f5a34'], stone: ['#9a948c', '#6e665b', '#c9c2b4'],
  iron: ['#7d828c', '#4a4f57', '#b5bac2'], steel: ['#8d939a', '#5a6068', '#c9ced6'], tech: ['#c3d0db', '#7ee8f2', '#5e7a90'],
};

/** Normal and lite-mode particle caps (TD brief 8). */
export const CAP_NORMAL = 420, CAP_LITE = 120;

export class Particles {
  private list: P[] = [];
  private pool: P[] = [];
  cap = CAP_NORMAL;
  private seed = 7;
  /** Cheap visual-only random numbers (never used by the simulation). */
  rnd(): number { this.seed = (this.seed * 1664525 + 1013904223) >>> 0; return this.seed / 4294967296; }
  get count() { return this.list.length; }
  clear() { this.pool.push(...this.list); this.list.length = 0; }

  /** z is height above the ground point (x, y); gravity pulls z back to 0, then the particle rests. */
  add(k: PKind, x: number, y: number, o: { z?: number; vx?: number; vy?: number; vz?: number; g?: number; life?: number; size?: number; grow?: number; col?: string; vr?: number; drag?: number }) {
    if (this.list.length >= this.cap) return;
    const p = this.pool.pop() || ({} as P);
    p.k = k; p.x = x; p.y = y; p.z = o.z || 0; p.vx = o.vx || 0; p.vy = o.vy || 0; p.vz = o.vz || 0; p.g = o.g ?? 0;
    p.life = 0; p.max = o.life || 0.6; p.size = o.size || 3; p.grow = o.grow || 0; p.col = o.col || '#ffffff';
    p.rot = this.rnd() * TAU; p.vr = o.vr || 0; p.drag = o.drag ?? 0;
    this.list.push(p);
  }
  /** A ring of dust puffs, e.g. where something lands. */
  dust(x: number, y: number, n: number, r: number, col = 'rgba(214,190,150,0.9)', spread = 40) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + this.rnd() * 0.5;
      this.add(PK.Puff, x + Math.cos(a) * r, y + Math.sin(a) * r * 0.5, { vx: Math.cos(a) * spread * (0.6 + this.rnd() * 0.6), vy: Math.sin(a) * spread * 0.4, vz: 8 + this.rnd() * 14, life: 0.5 + this.rnd() * 0.35, size: 5 + this.rnd() * 4, grow: 10, col, drag: 3 });
    }
  }
  debris(x: number, y: number, n: number, col: string, power = 90, z = 6) {
    for (let i = 0; i < n; i++) {
      const a = this.rnd() * TAU, v = power * (0.4 + this.rnd() * 0.7);
      this.add(PK.Chip, x, y, { z, vx: Math.cos(a) * v * 0.6, vy: Math.sin(a) * v * 0.3, vz: 60 + this.rnd() * power, g: 420, life: 0.55 + this.rnd() * 0.3, size: 2 + this.rnd() * 2.2, col, vr: (this.rnd() - 0.5) * 18, drag: 1 });
    }
  }
  sparks(x: number, y: number, z: number, n: number, col: string, power = 120) {
    for (let i = 0; i < n; i++) {
      const a = this.rnd() * TAU, v = power * (0.5 + this.rnd() * 0.7);
      this.add(PK.Spark, x, y, { z, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.5, vz: Math.sin(a) * v * 0.6 + 30, g: 200, life: 0.22 + this.rnd() * 0.18, size: 1.6, col, drag: 2 });
    }
  }
  coins(x: number, y: number, z: number, n: number) {
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (this.rnd() - 0.5) * 1.6;
      this.add(PK.Coin, x, y, { z, vx: Math.cos(a) * 40 * (0.5 + this.rnd()), vy: (this.rnd() - 0.5) * 16, vz: 110 + this.rnd() * 70, g: 360, life: 0.9 + this.rnd() * 0.3, size: 3.6, col: '#f6c12e', vr: 8 + this.rnd() * 6 });
    }
  }
  /** Twinkling four-point stars that float up (build shine, upgrades, sparkle). */
  stars(x: number, y: number, z: number, n: number, col = '#fff6c8', spread = 40, rise = 40) {
    for (let i = 0; i < n; i++) {
      const a = this.rnd() * TAU, r = spread * (0.3 + this.rnd() * 0.7);
      this.add(PK.Star, x + Math.cos(a) * r, y + Math.sin(a) * r * 0.35, { z: z + this.rnd() * spread * 0.8, vz: rise * (0.5 + this.rnd()), vx: Math.cos(a) * 8, life: 0.55 + this.rnd() * 0.45, size: 3 + this.rnd() * 3, col, vr: (this.rnd() - 0.5) * 4, drag: 1.2 });
    }
  }
  /** Wood, stone or metal chips thrown out when something lands or breaks. */
  chips(x: number, y: number, n: number, material: string, power = 80) {
    const cols = CHIPS[material] || CHIPS.wood;
    for (let i = 0; i < n; i++) this.debris(x, y, 1, cols[i % cols.length], power, 6 + this.rnd() * 10);
  }
  /** A flat ring spreading over the ground. */
  ring(x: number, y: number, r: number, col: string, grow: number, life = 0.45) { this.add(PK.Ring, x, y, { size: r, life, col, grow }); }
  /** A soft glow that swells and fades. */
  glow(x: number, y: number, z: number, size: number, col: string, life = 0.4, vz = 0) { this.add(PK.Glow, x, y, { z, size, life, col, grow: size * 0.6, vz, drag: 0.5 }); }
  smoke(x: number, y: number, z: number, col = 'rgba(235,232,226,0.7)', size = 5, life = 1.6) {
    this.add(PK.Puff, x, y, { z, vx: 6 + this.rnd() * 6, vy: 0, vz: 14 + this.rnd() * 8, life, size, grow: 9, col, drag: 0.4 });
  }

  update(dt: number) {
    const L = this.list;
    let w = 0;
    for (let i = 0; i < L.length; i++) {
      const p = L[i];
      p.life += dt;
      if (p.life >= p.max) { this.pool.push(p); continue; }
      const dr = p.drag ? Math.max(0, 1 - p.drag * dt) : 1;
      p.vx *= dr; p.vy *= dr;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.g) { p.vz -= p.g * dt; }
      else if (p.drag) p.vz *= dr;
      p.z += p.vz * dt;
      if (p.z < 0 && p.g) { p.z = 0; p.vz = -p.vz * 0.35; p.vx *= 0.6; p.vy *= 0.6; p.vr *= 0.5; }
      p.rot += p.vr * dt;
      p.size += p.grow * dt;
      L[w++] = p;
    }
    L.length = w;
  }

  draw(c: Ctx) {
    for (const p of this.list) {
      const u = p.life / p.max, a = 1 - u;
      const x = p.x, y = p.y - p.z;
      switch (p.k) {
        case PK.Puff: c.globalAlpha = a * a; c.fillStyle = p.col; c.beginPath(); c.arc(x, y, p.size, 0, TAU); c.fill(); break;
        case PK.Dot: c.globalAlpha = a; c.fillStyle = p.col; c.beginPath(); c.arc(x, y, p.size * (0.4 + a * 0.6), 0, TAU); c.fill(); break;
        case PK.Spark: c.globalAlpha = a; c.strokeStyle = p.col; c.lineWidth = p.size; c.lineCap = 'round'; c.beginPath(); c.moveTo(x, y); c.lineTo(x - p.vx * 0.03, y + p.vz * 0.03 - p.vy * 0.03); c.stroke(); break;
        case PK.Ember: c.globalAlpha = a; c.fillStyle = p.col; c.beginPath(); c.arc(x, y, p.size * a + 0.5, 0, TAU); c.fill(); break;
        case PK.Chip: c.globalAlpha = Math.min(1, a * 2); c.fillStyle = p.col; c.save(); c.translate(x, y); c.rotate(p.rot); c.fillRect(-p.size, -p.size * 0.6, p.size * 2, p.size * 1.2); c.restore(); break;
        case PK.Coin: {
          c.globalAlpha = Math.min(1, a * 2.5);
          const sx = Math.abs(Math.cos(p.rot));
          c.fillStyle = '#b07a1e'; c.beginPath(); c.ellipse(x, y + 0.6, p.size * sx + 0.5, p.size, 0, 0, TAU); c.fill();
          c.fillStyle = p.col; c.beginPath(); c.ellipse(x, y, p.size * sx + 0.3, p.size * 0.92, 0, 0, TAU); c.fill();
          c.fillStyle = '#fff3b0'; c.fillRect(x - 0.6 * sx, y - p.size * 0.5, 1.2 * sx + 0.2, p.size * 0.5);
          break;
        }
        case PK.Ring: c.globalAlpha = a; c.strokeStyle = p.col; c.lineWidth = 2.5 * a + 0.5; c.beginPath(); c.ellipse(x, y, p.size, p.size * 0.6, 0, 0, TAU); c.stroke(); break;
        case PK.Star: { const s = p.size * Math.sin(Math.min(1, u * 1.15) * Math.PI); if (s < 0.2) break; c.globalAlpha = 1; c.fillStyle = p.col; sparkle(c, x, y, s, p.rot); c.fill(); c.fillStyle = '#ffffff'; c.beginPath(); c.arc(x, y, s * 0.22, 0, TAU); c.fill(); break; }
        case PK.Glow: { const s = p.size; c.globalAlpha = a * 0.9; c.drawImage(glowSprite(p.col), x - s, y - s, s * 2, s * 2); break; }
      }
    }
    c.globalAlpha = 1;
  }
}

// ── cached tower dressing: light beams, halo rings and tier rims (baked once per colour and zoom) ──
const beamCache = new Map<string, HTMLCanvasElement>();
/** A soft vertical column of light (48 x 256): a white core in a coloured haze, fading out at the top and the foot. */
export function beamSprite(col: string): HTMLCanvasElement {
  let cv = beamCache.get(col);
  if (cv) return cv;
  cv = document.createElement('canvas'); cv.width = 48; cv.height = 256;
  const g = cv.getContext('2d')!;
  const h = g.createLinearGradient(0, 0, 48, 0);
  h.addColorStop(0, 'rgba(255,255,255,0)'); h.addColorStop(0.22, col); h.addColorStop(0.42, '#ffffff'); h.addColorStop(0.58, '#ffffff'); h.addColorStop(0.78, col); h.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = h; g.fillRect(0, 0, 48, 256);
  const v = g.createLinearGradient(0, 0, 0, 256);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(0.45, 'rgba(0,0,0,0.55)'); v.addColorStop(0.88, 'rgba(0,0,0,1)'); v.addColorStop(1, 'rgba(0,0,0,0.25)');
  g.globalCompositeOperation = 'destination-in'; g.fillStyle = v; g.fillRect(0, 0, 48, 256);
  beamCache.set(col, cv);
  return cv;
}
const haloCache = new Map<string, HTMLCanvasElement>();
/**
 * A glowing elliptical ring (128 x 64, ring radii 56 x 24), baked once per colour. The top half of the canvas is the
 * back of the ring and the bottom half its front, so a ring round a tower can be drawn in two passes around the sprite.
 */
export function haloSprite(col: string): HTMLCanvasElement {
  let cv = haloCache.get(col);
  if (cv) return cv;
  cv = document.createElement('canvas'); cv.width = 128; cv.height = 64;
  const g = cv.getContext('2d')!;
  for (const [w, a] of [[11, 0.12], [7, 0.25], [4, 0.6]] as const) { g.globalAlpha = a; g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.ellipse(64, 32, 56, 24, 0, 0, TAU); g.stroke(); }
  g.globalAlpha = 0.95; g.strokeStyle = '#ffffff'; g.lineWidth = 1.6; g.beginPath(); g.ellipse(64, 32, 56, 24, 0, 0, TAU); g.stroke();
  haloCache.set(col, cv);
  return cv;
}
/** Draw the back (top) or front (bottom) half of a halo ring centred at (x, y) with radii rx, ry. */
export function drawHalo(c: Ctx, col: string, x: number, y: number, rx: number, ry: number, front: boolean) {
  const cv = haloSprite(col), sx = rx / 56, sy = ry / 24;
  if (front) c.drawImage(cv, 0, 32, 128, 32, x - 64 * sx, y, 128 * sx, 32 * sy);
  else c.drawImage(cv, 0, 0, 128, 32, x - 64 * sx, y - 32 * sy, 128 * sx, 32 * sy);
}

const rimCache = new Map<string, HTMLCanvasElement>();
/** Rim radii and the size of the baked rim canvas, in world units (the rim's centre is the canvas centre). */
export const RIM = { rx: 50, ry: 18, w: 136, h: 64 } as const;
/**
 * The ring of metal and gems round a tower's base, one look per tier: a polished silver rim with three rivets and two
 * trim-coloured studs after the first upgrade; a gold rim inside a branch-coloured band set with four gems after the
 * final one. Baked once per tier, colours and zoom; the top half of the canvas is the back and the bottom half the front.
 */
export function rimSprite(tier: number, trim: string, branch: string, k: number): HTMLCanvasElement {
  const kq = Math.max(0.25, Math.round(k * 10) / 10);
  const key = tier + trim + branch + kq;
  let cv = rimCache.get(key);
  if (cv) return cv;
  cv = document.createElement('canvas');
  cv.width = Math.ceil(RIM.w * kq); cv.height = Math.ceil(RIM.h * kq);
  const c = cv.getContext('2d')!;
  c.setTransform(kq, 0, 0, kq, cv.width / 2, cv.height / 2);
  const gold = tier >= 2, rx = RIM.rx, ry = RIM.ry;
  const ell = (a: number, b: number, dy = 0) => { c.beginPath(); c.ellipse(0, dy, a, b, 0, 0, TAU); };
  if (gold) { // the outer band in the branch colour, with a dark edge and a pale inner line
    ell(rx + 8, ry + 4); c.strokeStyle = 'rgba(40,20,50,0.75)'; c.lineWidth = 6.5; c.stroke();
    c.strokeStyle = branch; c.lineWidth = 4.2; c.stroke();
    ell(rx + 8, ry + 3.4, -0.6); c.strokeStyle = 'rgba(255,255,255,0.55)'; c.lineWidth = 1.1; c.stroke();
  }
  ell(rx, ry); c.strokeStyle = hexToRgba(trim, 0.32); c.lineWidth = 13; c.stroke(); // a soft trim-coloured halo
  c.strokeStyle = 'rgba(40,20,50,0.85)'; c.lineWidth = 8; c.stroke();
  c.strokeStyle = gold ? '#e2a92e' : '#aeb9c6'; c.lineWidth = 5.6; c.stroke();
  ell(rx, ry - 0.6, -0.8); c.strokeStyle = gold ? '#fff0a8' : '#f4f8fc'; c.lineWidth = 1.8; c.stroke();
  ell(rx, ry + 0.4, 1.6); c.strokeStyle = gold ? 'rgba(140,80,10,0.55)' : 'rgba(60,70,90,0.45)'; c.lineWidth = 1.2; c.stroke();
  // studs on the front: rivets, and gems at the quarter points
  for (let i = 0; i < 5; i++) {
    const q = Math.PI * (0.1 + i * 0.2), x = Math.cos(q) * rx, y = Math.sin(q) * ry;
    const gem = i % 2 === 1;
    if (gem) gemAt(c, x, y, gold ? 3.6 : 3, gold ? branch : trim);
    else { c.fillStyle = gold ? '#fff6c8' : '#ffffff'; c.beginPath(); c.arc(x, y, 1.8, 0, TAU); c.fill(); c.strokeStyle = 'rgba(40,20,50,0.6)'; c.lineWidth = 0.7; c.stroke(); }
  }
  if (gold) for (const q of [0, Math.PI, Math.PI * 1.5]) gemAt(c, Math.cos(q) * (rx + 8), Math.sin(q) * (ry + 4), 4.4, q === Math.PI * 1.5 ? '#ffd84a' : branch); // the front centre is left for the level pips
  rimCache.set(key, cv);
  if (rimCache.size > 80) rimCache.delete(rimCache.keys().next().value as string);
  return cv;
}
/** A small faceted gem with a dark outline and a white glint. */
export function gemAt(c: Ctx, x: number, y: number, r: number, col: string) {
  c.beginPath(); c.moveTo(x, y - r * 1.15); c.lineTo(x + r, y); c.lineTo(x, y + r * 1.15); c.lineTo(x - r, y); c.closePath();
  c.fillStyle = col; c.fill(); c.strokeStyle = 'rgba(40,20,50,0.9)'; c.lineWidth = 1.1; c.stroke();
  c.fillStyle = 'rgba(255,255,255,0.75)'; c.beginPath(); c.moveTo(x, y - r * 0.85); c.lineTo(x + r * 0.45, y - r * 0.1); c.lineTo(x, y); c.closePath(); c.fill();
}
function hexToRgba(hex: string, a: number) {
  if (hex[0] !== '#' || hex.length < 7) return hex;
  return `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${a})`;
}
/** Draw the back (top) or front (bottom) half of a tier rim centred at (x, y). */
export function drawRim(c: Ctx, cv: HTMLCanvasElement, x: number, y: number, front: boolean) {
  const W = RIM.w, H = RIM.h, hh = cv.height / 2;
  if (front) c.drawImage(cv, 0, hh, cv.width, hh, x - W / 2, y, W, H / 2);
  else c.drawImage(cv, 0, 0, cv.width, hh, x - W / 2, y - H / 2, W, H / 2);
}
