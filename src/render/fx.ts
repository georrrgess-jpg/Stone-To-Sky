// Small pooled particles for dust, debris, sparks, smoke, embers and coins. Purely visual.
type Ctx = CanvasRenderingContext2D;
const TAU = Math.PI * 2;

export const PK = { Dot: 0, Puff: 1, Spark: 2, Coin: 3, Chip: 4, Ember: 5, Ring: 6 } as const;
type PKind = number;
interface P { k: PKind; x: number; y: number; z: number; vx: number; vy: number; vz: number; g: number; life: number; max: number; size: number; grow: number; col: string; rot: number; vr: number; drag: number }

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
      }
    }
    c.globalAlpha = 1;
  }
}
