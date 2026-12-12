// Canvas renderer for the valley and battles. Reads simulation state; never changes it.
import type { EraId } from '../types';
import { ERAS, ERA_COLOR } from '../data/eras';
import { BuiltMap, Route, WORLD_H, WORLD_W, posAt, unpackBits } from '../data/maps';
import { TOWER, statsOf } from '../data/towers';
import { MASK_H, MASK_W, WATER_MASK } from '../gen/masks';
import type { Battle, Enemy, SimEvent, Tower } from '../sim/battle';
import { bgPath, drawSprite, image, loaded, towerSprite } from './assets';
import { drawFigure, drawPatrol } from './figures';

type Ctx = CanvasRenderingContext2D;
export interface Cam { x: number; y: number; w: number; h: number }
export interface BattleView {
  battle: Battle; selected: number; placing: string; hoverSite: string; linkFor: number; moving: number; previewProject: number;
  alpha: number; trim: string; crew: string; contrast: boolean; reduced: boolean; prev: Map<number, { x: number; y: number }>; hint: string;
}
export interface ValleyProp { key: string; x: number; y: number; w: number; h: number; glow?: boolean; bob?: boolean }
export interface ValleyView { era: EraId; props: ValleyProp[]; villagers: number; decor: string[]; reduced: boolean; trim: string }
interface Fx { type: string; x: number; y: number; t: number; dur: number; a?: number; b?: number; s?: string; n?: number }

const ROAD: Record<string, { edge: string; fill: string; mark: string }> = {
  dirt: { edge: '#8c6a3d', fill: '#cfab72', mark: '#b8925c' }, clay: { edge: '#8f5a34', fill: '#d9a26a', mark: '#c08a55' },
  paved: { edge: '#8a8679', fill: '#d6d0bf', mark: '#b5ae9c' }, cobble: { edge: '#6e665b', fill: '#b9ae98', mark: '#978c78' },
  plank: { edge: '#6b4a2c', fill: '#b98d58', mark: '#8f6a3e' }, gravel: { edge: '#5d5850', fill: '#a8a297', mark: '#7d776d' },
  asphalt: { edge: '#3a3d43', fill: '#62676f', mark: '#f1e6b8' }, smart: { edge: '#aab6bb', fill: '#eef2f3', mark: '#34b7c9' },
};
const onDeck = (x: number, y: number) => x > 1226 && x < 1500 && y > 512 && y < 592;
const ARC: Record<string, number> = { stone: 26, ball: 34, shell: 10, net: 30, rock: 0, pot: 46, boulder: 90 };

export class World {
  canvas: HTMLCanvasElement; ctx: Ctx;
  w = 1; h = 1; dpr = 1;
  era: EraId = 'stone'; cam: Cam = { x: 0, y: 0, w: WORLD_W, h: WORLD_H };
  pad = { l: 0, t: 0, r: 0, b: 0 };
  scale = 1; vx = 0; vy = 0;
  private layer = document.createElement('canvas');
  private layerKey = '';
  private fx: Fx[] = [];
  private beams = new Map<number, { x: number; y: number; a: number; b: number; n: number; s: string; at: number }>();
  private glints: { x: number; y: number; p: number }[] = [];
  private glintEra = '';
  map: BuiltMap | null = null;
  shake = 0;

  constructor(canvas: HTMLCanvasElement) { this.canvas = canvas; this.ctx = canvas.getContext('2d')!; }

  resize(): boolean {
    const r = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    if (w === this.w && h === this.h && dpr === this.dpr) return false;
    this.w = w; this.h = h; this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
    this.fit();
    return true;
  }
  setView(era: EraId, cam: Cam, map: BuiltMap | null, pad = { l: 0, t: 0, r: 0, b: 0 }) {
    this.era = era; this.cam = cam; this.map = map; this.pad = pad; this.fx = []; this.beams.clear();
    this.fit();
  }
  /** Fit the camera rectangle inside the free part of the screen, showing more valley where there is room. */
  fit() {
    const fw = Math.max(50, this.w - this.pad.l - this.pad.r), fh = Math.max(50, this.h - this.pad.t - this.pad.b);
    this.scale = Math.max(Math.min(fw / this.cam.w, fh / this.cam.h), this.w / WORLD_W, this.h / WORLD_H);
    const cx = this.cam.x + this.cam.w / 2, cy = this.cam.y + this.cam.h / 2;
    const vw = this.w / this.scale, vh = this.h / this.scale;
    this.vx = Math.max(0, Math.min(WORLD_W - vw, cx - (this.pad.l + fw / 2) / this.scale));
    this.vy = Math.max(0, Math.min(WORLD_H - vh, cy - (this.pad.t + fh / 2) / this.scale));
    this.layerKey = '';
  }
  /** Figures are drawn larger on small screens so groups stay readable at a glance. */
  get figK() { return Math.max(1, Math.min(1.6, 0.7 / this.scale)); }
  toWorld(px: number, py: number) { const r = this.canvas.getBoundingClientRect(); return { x: (px - r.left) / this.scale + this.vx, y: (py - r.top) / this.scale + this.vy }; }
  toScreen(x: number, y: number) { return { x: (x - this.vx) * this.scale, y: (y - this.vy) * this.scale }; }

  event(e: SimEvent, now: number) {
    if (e.type === 'beam') { this.beams.set(e.id || 0, { x: e.x!, y: e.y!, a: e.a!, b: e.b!, n: e.n || 0, s: e.s || '', at: now }); return; }
    const dur: Record<string, number> = { hit: 0.25, burst: 0.5, kill: 0.5, leak: 0.9, place: 0.5, upgrade: 0.7, final: 0.9, line: 0.22, stun: 0.5, boost: 0.6, snare: 0.5, block: 0.3, sell: 0.4, detour: 0.8, mark: 0.5, runner: 0.7, boss_call: 1.2, boss_split: 0.9, guard_down: 0.5, shot: 0.12, wave_clear: 1.4, tide: 1.2, undo: 0.4, project: 1 };
    if (!dur[e.type] || e.x === undefined) return;
    if (this.fx.length > 140) this.fx.shift();
    this.fx.push({ type: e.type, x: e.x, y: e.y!, t: 0, dur: dur[e.type], a: e.a, b: e.b, s: e.s, n: e.n });
    if (e.type === 'leak') this.shake = 0.35;
  }
  floatText(x: number, y: number, text: string) { this.fx.push({ type: 'text', x, y, t: 0, dur: 1.3, s: text }); }

  // ── static layer: painted valley + roads ───────────────────────────────────
  private buildLayer(contrast: boolean) {
    const key = [this.era, this.map ? this.map.id : '-', this.w, this.h, this.dpr, this.vx | 0, this.vy | 0, this.scale.toFixed(4), contrast, loaded(image(bgPath(this.era)))].join('|');
    if (key === this.layerKey) return;
    this.layerKey = key;
    const L = this.layer;
    L.width = this.canvas.width; L.height = this.canvas.height;
    const c = L.getContext('2d')!;
    const k = this.scale * this.dpr;
    c.setTransform(k, 0, 0, k, -this.vx * k, -this.vy * k);
    const bg = image(bgPath(this.era));
    if (loaded(bg)) c.drawImage(bg, 0, 0, WORLD_W, WORLD_H);
    else { c.fillStyle = '#9dc35a'; c.fillRect(0, 0, WORLD_W, WORLD_H); }
    if (this.map) for (const pass of [0, 1, 2]) for (const r of this.map.built) this.road(c, r, ERAS[this.era].road, pass, contrast);
  }
  private road(c: Ctx, r: Route, style: string, pass: number, contrast: boolean) {
    const st = ROAD[style];
    const runs: { x: number; y: number }[][] = [];
    let cur: { x: number; y: number }[] = [];
    const wet = (s: number) => r.water.some(([a, b]) => s >= a && s <= b);
    for (let s = 0; s <= r.len; s += 7) {
      const p = posAt(r, s);
      if (wet(s) || onDeck(p.x, p.y)) { if (cur.length > 1) runs.push(cur); cur = []; continue; }
      cur.push(p);
    }
    if (cur.length > 1) runs.push(cur);
    c.lineJoin = 'round'; c.lineCap = 'round';
    for (const run of runs) {
      c.beginPath(); run.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
      if (pass === 0) { c.strokeStyle = contrast ? '#1b1030' : 'rgba(40,30,20,0.28)'; c.lineWidth = contrast ? 46 : 44; c.stroke(); c.strokeStyle = st.edge; c.lineWidth = 38; c.stroke(); }
      else if (pass === 1) { c.strokeStyle = st.fill; c.lineWidth = 31; c.stroke(); }
      else {
        c.strokeStyle = st.mark;
        if (style === 'asphalt' || style === 'smart') { c.lineWidth = style === 'smart' ? 3 : 2.2; c.setLineDash(style === 'smart' ? [] : [12, 12]); c.stroke(); c.setLineDash([]); }
        else if (style === 'plank' || style === 'paved') { c.lineWidth = 29; c.setLineDash(style === 'plank' ? [1.6, 11] : [1.4, 19]); c.lineCap = 'butt'; c.stroke(); c.setLineDash([]); c.lineCap = 'round'; }
        else { c.lineWidth = 2.4; c.setLineDash([2, 17]); c.globalAlpha = 0.8; c.translate(6, 5); c.stroke(); c.translate(-13, -9); c.stroke(); c.translate(7, 4); c.setLineDash([]); c.globalAlpha = 1; }
        if (contrast) { c.strokeStyle = '#fff7c2'; c.lineWidth = 3; c.setLineDash([10, 14]); c.stroke(); c.setLineDash([]); }
      }
    }
    if (pass === 2) { // boat lanes: a dotted wake
      c.strokeStyle = contrast ? '#ffffff' : 'rgba(255,255,255,0.55)'; c.lineWidth = contrast ? 4 : 2.5; c.setLineDash([3, 13]);
      for (const [a, b] of r.water) { c.beginPath(); for (let s = a; s <= b; s += 9) { const p = posAt(r, s); s === a ? c.moveTo(p.x, p.y) : c.lineTo(p.x, p.y); } c.stroke(); }
      c.setLineDash([]);
    }
  }

  private begin(contrast: boolean, dt: number): Ctx {
    this.buildLayer(contrast);
    const c = this.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(this.layer, 0, 0);
    const k = this.scale * this.dpr;
    let sx = 0, sy = 0;
    if (this.shake > 0) { this.shake -= dt; sx = Math.sin(this.shake * 90) * 4 * this.shake; sy = Math.cos(this.shake * 70) * 3 * this.shake; }
    c.setTransform(k, 0, 0, k, (-this.vx + sx) * k, (-this.vy + sy) * k);
    return c;
  }
  private water(c: Ctx, t: number, reduced: boolean) {
    if (this.glintEra !== this.era) {
      this.glintEra = this.era;
      const bits = unpackBits(WATER_MASK[this.era] || WATER_MASK.middle, MASK_W * MASK_H);
      this.glints = [];
      let seed = 12345;
      const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
      for (let i = 0; i < 4000 && this.glints.length < 70; i++) {
        const cx = Math.floor(rnd() * MASK_W), cy = Math.floor(rnd() * MASK_H);
        if (bits[cy * MASK_W + cx] && bits[cy * MASK_W + Math.min(MASK_W - 1, cx + 1)] && bits[Math.max(0, cy - 1) * MASK_W + cx]) this.glints.push({ x: (cx + rnd()) * (WORLD_W / MASK_W), y: (cy + rnd()) * (WORLD_H / MASK_H), p: rnd() * 6.28 });
      }
    }
    c.strokeStyle = '#ffffff'; c.lineCap = 'round'; c.lineWidth = 1.8;
    for (const g of this.glints) {
      const a = reduced ? 0.35 : 0.5 + 0.5 * Math.sin(t * 1.7 + g.p);
      if (a < 0.15) continue;
      const dx = reduced ? 0 : ((t * 9 + g.p * 20) % 26) - 13;
      c.globalAlpha = a * 0.6;
      c.beginPath(); c.moveTo(g.x - 7 + dx * 0.5, g.y + dx * 0.25); c.quadraticCurveTo(g.x + dx * 0.5, g.y - 2.5 + dx * 0.25, g.x + 7 + dx * 0.5, g.y + dx * 0.25); c.stroke();
    }
    c.globalAlpha = 1;
  }

  // ── valley (home) ──────────────────────────────────────────────────────────
  drawValley(v: ValleyView, now: number, dt: number) {
    const c = this.begin(false, dt);
    this.water(c, now, v.reduced);
    const things: { y: number; draw: () => void }[] = [];
    for (const p of v.props) things.push({ y: p.y, draw: () => {
      const bob = p.bob && !v.reduced ? Math.sin(now * 1.6 + p.x) * 1.5 : 0;
      if (p.glow) { const g = c.createRadialGradient(p.x, p.y - p.h * 0.4, 4, p.x, p.y - p.h * 0.4, p.w * 0.8); g.addColorStop(0, 'rgba(255,224,130,0.55)'); g.addColorStop(1, 'rgba(255,224,130,0)'); c.fillStyle = g; c.fillRect(p.x - p.w, p.y - p.h * 1.3, p.w * 2, p.h * 1.8); }
      c.fillStyle = 'rgba(30,20,40,0.22)'; c.beginPath(); c.ellipse(p.x, p.y - 2, p.w * 0.42, p.w * 0.12, 0, 0, 6.2832); c.fill();
      drawSprite(c, p.key, p.x, p.y + bob, p.w, p.h);
    } });
    // villagers stroll between fixed points
    for (let i = 0; i < v.villagers; i++) {
      const ax = 380 + ((i * 197) % 640), ay = 360 + ((i * 131) % 190);
      const span = 70 + (i % 3) * 30;
      const ph = v.reduced ? i : now * 0.25 + i * 1.9;
      const x = ax + Math.sin(ph) * span, y = ay + Math.sin(ph * 0.7 + i) * 14;
      things.push({ y, draw: () => drawFigure(c, x, y, { role: 'villager', era: v.era, t: now, id: i, dir: Math.cos(ph) >= 0 ? 1 : -1, moving: !v.reduced, col: ['#c9773a', '#3f8f86', '#b9652f', '#7a5aa8', '#d9a441'][i % 5], col2: '#5d4630', scale: 1.15 }) });
    }
    things.sort((a, b) => a.y - b.y).forEach((q) => q.draw());
    // weekly decorations
    if (v.decor.includes('kites')) for (let i = 0; i < 3; i++) { const x = 520 + i * 170 + Math.sin(now * 0.6 + i) * 20, y = 170 + i * 26 + Math.cos(now * 0.8 + i) * 10; c.strokeStyle = 'rgba(255,255,255,0.7)'; c.lineWidth = 1; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x - 20, y + 90, x - 30 + i * 12, y + 190); c.stroke(); c.fillStyle = ['#f08a24', '#34b7c9', '#c2372f'][i]; c.beginPath(); c.moveTo(x, y - 14); c.lineTo(x + 10, y); c.lineTo(x, y + 16); c.lineTo(x - 10, y); c.fill(); }
    if (v.decor.includes('bunting')) { c.lineWidth = 1.5; c.strokeStyle = '#5d4630'; c.beginPath(); c.moveTo(1235, 520); c.quadraticCurveTo(1360, 540, 1490, 548); c.stroke(); for (let i = 0; i < 12; i++) { const u = i / 11, x = 1235 + 255 * u, y = 520 + 28 * u + Math.sin(u * 3.14) * 9; c.fillStyle = ['#f08a24', '#34b7c9', '#f6c12e', '#c2372f'][i % 4]; c.beginPath(); c.moveTo(x - 5, y); c.lineTo(x + 5, y); c.lineTo(x, y + 10 + Math.sin(now * 4 + i) * 1.5); c.fill(); } }
    if (v.decor.includes('lanterns')) for (let i = 0; i < 6; i++) { const x = 1090 + i * 34, y = 498 + (i % 2) * 8; const g = c.createRadialGradient(x, y, 1, x, y, 16); g.addColorStop(0, 'rgba(255,214,120,0.9)'); g.addColorStop(1, 'rgba(255,214,120,0)'); c.fillStyle = g; c.fillRect(x - 16, y - 16, 32, 32); c.fillStyle = '#f6c12e'; c.beginPath(); c.arc(x, y, 3.4 + Math.sin(now * 3 + i) * 0.4, 0, 6.2832); c.fill(); }
    // birds
    if (!v.reduced) for (let i = 0; i < 3; i++) { const x = ((now * 22 + i * 520) % (WORLD_W + 200)) - 100, y = 90 + i * 34 + Math.sin(now + i) * 12, f = Math.sin(now * 9 + i) * 5; c.strokeStyle = 'rgba(60,40,70,0.75)'; c.lineWidth = 2; c.beginPath(); c.moveTo(x - 8, y - f); c.quadraticCurveTo(x - 3, y - 3, x, y); c.quadraticCurveTo(x + 3, y - 3, x + 8, y - f); c.stroke(); }
  }

  // ── battle ─────────────────────────────────────────────────────────────────
  drawBattle(v: BattleView, now: number, dt: number) {
    const b = v.battle, st = b.st, m = b.map;
    const c = this.begin(v.contrast, dt);
    this.water(c, now, v.reduced);
    const planning = st.phase === 'plan';
    const proj = st.project >= 0 && m.projects ? m.projects[st.project] : null;
    const ghost = v.previewProject >= 0 && m.projects ? m.projects[v.previewProject] : null;
    // ground effects
    for (const p of [proj, ghost]) if (p && (p.type === 'slow' || p.type === 'hazard')) this.stretch(c, b.routes.find((r) => r.id === p.route)!, p.from!, p.to!, p.type === 'slow' ? 'rgba(70,120,190,0.5)' : 'rgba(215,90,50,0.5)', p === ghost && p !== proj ? 0.5 + 0.3 * Math.sin(now * 5) : 1);
    if (m.channels) m.channels.forEach((ch, i) => this.stretch(c, b.routes.find((r) => r.id === ch.route)!, ch.from, ch.to, i === st.channel ? 'rgba(60,150,210,0.6)' : 'rgba(60,150,210,0.14)', 1));
    if (st.blackout && m.blackoutZones) { const z = m.blackoutZones.find((q) => q.id === st.blackout); if (z) { c.fillStyle = 'rgba(20,14,40,0.42)'; c.beginPath(); c.ellipse(z.x, z.y, z.r, z.r * 0.8, 0, 0, 6.2832); c.fill(); } }
    for (const t of st.towers) {
      const d = TOWER[t.def];
      if (d.kind === 'zone') { const s = b.stats(t); const col = d.proj === 'tar' ? 'rgba(35,28,30,0.55)' : d.proj === 'net' ? 'rgba(190,170,110,0.4)' : 'rgba(90,60,40,0.4)'; c.fillStyle = col; c.beginPath(); c.ellipse(t.rx, t.ry, s.radius || 60, (s.radius || 60) * 0.62, 0, 0, 6.2832); c.fill(); if (d.proj === 'thorns') this.thorns(c, t.rx, t.ry, s.radius || 60); }
    }
    for (const p of st.patches) { const a = Math.min(1, p.t); c.fillStyle = `rgba(240,120,40,${0.3 * a})`; c.beginPath(); c.ellipse(p.x, p.y, p.r, p.r * 0.62, 0, 0, 6.2832); c.fill(); if (!v.reduced) for (let i = 0; i < 5; i++) { const fx = p.x + Math.sin(i * 2.4 + p.x) * p.r * 0.6, fy = p.y + Math.cos(i * 1.7) * p.r * 0.3, fh = 8 + Math.sin(now * 12 + i * 2) * 4; c.fillStyle = `rgba(255,${150 + i * 14},40,${0.8 * a})`; c.beginPath(); c.moveTo(fx - 4, fy); c.quadraticCurveTo(fx, fy - fh * 2, fx + 4, fy); c.fill(); } }
    // incoming direction arrows while planning
    if (planning && st.wave < b.totalWaves) for (const g of b.forecast(st.wave)) { const r = b.routes[g.route]; for (let i = 0; i < 3; i++) { const s = 40 + ((now * 60 + i * 60) % 180); const p = posAt(r, Math.min(r.len * 0.3, this.firstVisible(r) + s)); c.save(); c.translate(p.x, p.y); c.rotate(p.a); c.globalAlpha = 0.85 - ((s - 40) / 180) * 0.6; c.fillStyle = '#fff3c4'; c.strokeStyle = '#5a2d4a'; c.lineWidth = 2; c.beginPath(); c.moveTo(-9, -9); c.lineTo(7, 0); c.lineTo(-9, 9); c.lineTo(-4, 0); c.closePath(); c.fill(); c.stroke(); c.restore(); } }
    // selection / placement overlays
    const sel = b.tower(v.selected);
    if (sel) this.reach(c, b, sel.def, sel.x, sel.y, sel.lvl, sel.branch, '#ffffff', b.rangeOf(sel));
    const hov = v.placing && v.hoverSite ? b.site(v.hoverSite) : null;
    if (hov) this.reach(c, b, v.placing, hov.x, hov.y, 0, -1, b.canPlace(v.placing, hov.id) === 'ok' ? '#ffffff' : '#ff7a6a');
    // build spots
    const openIds = new Set(st.sitesOpen);
    const sites = [...m.sites, ...m.projectSites];
    for (const s of sites) {
      const open = openIds.has(s.id), isGhost = !open && ghost && ghost.type === 'sites' && (ghost.sites || []).includes(s.id);
      if (!open && !isGhost) continue;
      if (b.towerAt(s.id)) continue;
      const active = (v.placing || v.moving) && open;
      const pulse = active ? 0.5 + 0.5 * Math.sin(now * 5 + s.x) : 0;
      c.globalAlpha = isGhost ? 0.55 + 0.25 * Math.sin(now * 5) : 1;
      c.fillStyle = 'rgba(40,26,50,0.25)'; c.beginPath(); c.ellipse(s.x, s.y + 3, 30, 16, 0, 0, 6.2832); c.fill();
      c.fillStyle = active ? `rgba(255,236,150,${0.75 + pulse * 0.25})` : 'rgba(226,205,160,0.9)'; c.beginPath(); c.ellipse(s.x, s.y, 27, 14, 0, 0, 6.2832); c.fill();
      c.strokeStyle = active ? '#fff' : '#8c6a3d'; c.lineWidth = active ? 3 : 2; c.setLineDash(active ? [] : [5, 5]); c.stroke(); c.setLineDash([]);
      if (active) { c.strokeStyle = `rgba(255,255,255,${0.6 - pulse * 0.6})`; c.lineWidth = 2; c.beginPath(); c.ellipse(s.x, s.y, 27 + pulse * 12, 14 + pulse * 6, 0, 0, 6.2832); c.stroke(); }
      if (v.hoverSite === s.id && active) { c.fillStyle = 'rgba(255,255,255,0.5)'; c.beginPath(); c.ellipse(s.x, s.y, 27, 14, 0, 0, 6.2832); c.fill(); }
      c.globalAlpha = 1;
    }
    // ghost tower while hovering a spot
    // entities, back to front
    const things: { y: number; draw: () => void }[] = [];
    if (!m.gate.painted) things.push({ y: m.gate.y + 30, draw: () => { drawSprite(c, 'gate_' + m.era, m.gate.x + 26, m.gate.y + 44, 190, 150); } });
    for (const p of [proj, ghost]) if (p && p.type !== 'sites' && p.type !== 'link') things.push({ y: p.y, draw: () => { c.globalAlpha = p === ghost && p !== proj ? 0.6 : 1; this.projectIcon(c, p.type, p.x, p.y, now); c.globalAlpha = 1; } });
    for (const t of st.towers) things.push({ y: t.y, draw: () => this.tower(c, b, t, v, now) });
    if (hov && !b.towerAt(hov.id)) things.push({ y: hov.y, draw: () => { c.globalAlpha = 0.7; drawSprite(c, v.placing, hov.x, hov.y + 20, 120, 128); c.globalAlpha = 1; } });
    for (const e of st.enemies) {
      const pv = v.prev.get(e.id);
      const x = pv ? pv.x + (e.x - pv.x) * v.alpha : e.x, y = pv ? pv.y + (e.y - pv.y) * v.alpha : e.y;
      things.push({ y, draw: () => this.enemy(c, e, x, y, st.tick, now, m.era) });
    }
    for (const t of st.towers) {
      const d = TOWER[t.def];
      for (const g of t.guards) if (g.on) things.push({ y: g.y, draw: () => drawFigure(c, g.x, g.y, { role: d.proj === 'patrol' ? 'flag' : 'crew', era: m.era, t: now, id: t.id, dir: -1, moving: false, col: v.crew, col2: '#f3ead8', scale: 1.1 * this.figK }) });
      for (const p of t.pats) things.push({ y: p.y, draw: () => drawPatrol(c, d.proj, p.x, p.y, p.a, now, v.trim, t.id) });
    }
    things.sort((a, q) => a.y - q.y).forEach((q) => q.draw());
    // links
    for (const t of st.towers) if (TOWER[t.def].kind === 'support') {
      const focus = v.selected === t.id || v.linkFor === t.id || t.links.includes(v.selected);
      for (const id of t.links) { const o = b.tower(id); if (!o) continue; c.strokeStyle = focus ? 'rgba(255,214,90,0.95)' : 'rgba(255,214,90,0.4)'; c.lineWidth = focus ? 4 : 2.5; c.setLineDash([8, 8]); c.lineDashOffset = v.reduced ? 0 : -now * 30; c.beginPath(); c.moveTo(t.x, t.y - 30); c.quadraticCurveTo((t.x + o.x) / 2, Math.min(t.y, o.y) - 80, o.x, o.y - 30); c.stroke(); c.setLineDash([]); }
      if (v.linkFor === t.id) { c.strokeStyle = 'rgba(255,214,90,0.8)'; c.lineWidth = 2; c.setLineDash([4, 6]); c.beginPath(); c.ellipse(t.x, t.y, b.rangeOf(t), b.rangeOf(t) * 0.8, 0, 0, 6.2832); c.stroke(); c.setLineDash([]); }
    }
    this.shots(c, b, now);
    this.effects(c, dt, now, v.reduced);
    // tide marker
    if (m.rule === 'tide' || m.rule === 'fleet') { const u = (st.tideT / 9); const x = 1105 + (st.tide ? 1 - u : u) * 60; c.fillStyle = '#f3ead8'; c.strokeStyle = '#28507a'; c.lineWidth = 2; c.beginPath(); c.roundRect(1100, 596, 72, 10, 5); c.fill(); c.stroke(); c.fillStyle = '#34b7c9'; c.beginPath(); c.arc(x, 601, 7, 0, 6.2832); c.fill(); c.stroke(); }
  }
  private firstVisible(r: Route): number {
    for (let s = 0; s < r.len; s += 20) { const p = posAt(r, s); if (p.x > this.vx + 20 && p.x < this.vx + this.w / this.scale - 20 && p.y > this.vy + 20 && p.y < this.vy + this.h / this.scale - 20) return s; }
    return 0;
  }
  private stretch(c: Ctx, r: Route, from: number, to: number, col: string, alpha: number) {
    if (!r) return;
    c.globalAlpha = alpha; c.strokeStyle = col; c.lineWidth = 34; c.lineCap = 'round'; c.beginPath();
    for (let s = from * r.len; s <= to * r.len; s += 10) { const p = posAt(r, s); s === from * r.len ? c.moveTo(p.x, p.y) : c.lineTo(p.x, p.y); }
    c.stroke(); c.globalAlpha = 1;
  }
  private thorns(c: Ctx, x: number, y: number, r: number) {
    c.strokeStyle = '#5a3a2a'; c.lineWidth = 2;
    for (let i = 0; i < 14; i++) { const a = i * 2.4, d = (0.25 + ((i * 37) % 60) / 100) * r, px = x + Math.cos(a) * d, py = y + Math.sin(a) * d * 0.6; c.beginPath(); c.moveTo(px - 5, py + 3); c.lineTo(px, py - 5); c.lineTo(px + 5, py + 3); c.stroke(); }
  }
  /** Reach ring and the stretch of road a tower would cover. */
  private reach(c: Ctx, b: Battle, def: string, x: number, y: number, lvl: number, branch: number, col: string, rangeOverride?: number) {
    const cov = b.coverage(def, x, y, lvl, branch);
    const R = rangeOverride && TOWER[def].kind !== 'zone' ? Math.min(rangeOverride, 600) : cov.range;
    c.fillStyle = 'rgba(255,255,255,0.10)'; c.strokeStyle = col; c.lineWidth = 2.5; c.setLineDash([9, 7]);
    c.beginPath(); c.arc(cov.cx, cov.cy, R, 0, 6.2832); c.fill(); c.stroke(); c.setLineDash([]);
    c.strokeStyle = 'rgba(255,240,150,0.7)'; c.lineWidth = 12; c.lineCap = 'round';
    for (const sp of cov.spans) { const r = b.routes[sp.r]; c.beginPath(); for (let s = sp.a; s <= sp.b; s += 12) { const p = posAt(r, s); s === sp.a ? c.moveTo(p.x, p.y) : c.lineTo(p.x, p.y); } c.stroke(); }
    if (TOWER[def].kind === 'support') for (const t of b.st.towers) if (TOWER[t.def].kind !== 'support' && Math.hypot(t.x - x, t.y - y) <= statsOf(def, 0, -1).range) { c.strokeStyle = 'rgba(255,214,90,0.9)'; c.lineWidth = 3; c.setLineDash([6, 6]); c.beginPath(); c.moveTo(x, y - 20); c.lineTo(t.x, t.y - 20); c.stroke(); c.setLineDash([]); }
  }
  private projectIcon(c: Ctx, type: string, x: number, y: number, now: number) {
    c.fillStyle = 'rgba(30,20,40,0.25)'; c.beginPath(); c.ellipse(x, y + 2, 26, 9, 0, 0, 6.2832); c.fill();
    c.fillStyle = '#f3ead8'; c.strokeStyle = '#5a2d4a'; c.lineWidth = 3;
    if (type === 'wall') { c.beginPath(); c.roundRect(x - 30, y - 34, 60, 34, 4); c.fill(); c.stroke(); for (let i = -1; i <= 1; i++) { c.fillRect(x + i * 20 - 7, y - 44, 14, 12); c.strokeRect(x + i * 20 - 7, y - 44, 14, 12); } }
    else if (type === 'supply') { c.beginPath(); c.roundRect(x - 24, y - 30, 48, 30, 5); c.fill(); c.stroke(); c.fillStyle = '#f08a24'; c.beginPath(); c.moveTo(x - 30, y - 30); c.lineTo(x, y - 52); c.lineTo(x + 30, y - 30); c.closePath(); c.fill(); c.stroke(); }
    else if (type === 'range') { c.fillRect(x - 4, y - 70, 8, 70); c.strokeRect(x - 4, y - 70, 8, 70); const g = c.createRadialGradient(x, y - 74, 2, x, y - 74, 26); g.addColorStop(0, 'rgba(255,220,120,0.95)'); g.addColorStop(1, 'rgba(255,220,120,0)'); c.fillStyle = g; c.fillRect(x - 26, y - 100, 52, 52); c.fillStyle = '#f6c12e'; c.beginPath(); c.arc(x, y - 74, 7 + Math.sin(now * 6) * 1.2, 0, 6.2832); c.fill(); c.stroke(); }
    else { c.beginPath(); c.moveTo(x, y - 34); c.lineTo(x + 20, y); c.lineTo(x - 20, y); c.closePath(); c.fill(); c.stroke(); c.fillStyle = '#5a2d4a'; c.fillRect(x - 2, y - 24, 4, 12); c.fillRect(x - 2, y - 9, 4, 4); }
  }
  private tower(c: Ctx, b: Battle, t: Tower, v: BattleView, now: number) {
    const st = b.st;
    const d = TOWER[t.def];
    const since = (st.tick - t.shotAt) / 30;
    const kick = since >= 0 && since < 0.18 ? 1 - since / 0.18 : 0;
    const selected = v.selected === t.id;
    c.fillStyle = 'rgba(30,20,40,0.26)'; c.beginPath(); c.ellipse(t.x, t.y + 6, 46, 16, 0, 0, 6.2832); c.fill();
    if (selected || (v.linkFor && d.kind !== 'support' && Math.hypot(t.x - (b.tower(v.linkFor)?.x || 0), t.y - (b.tower(v.linkFor)?.y || 0)) <= b.rangeOf(b.tower(v.linkFor)!))) { c.strokeStyle = selected ? '#ffffff' : '#ffd65a'; c.lineWidth = 3.5; c.beginPath(); c.ellipse(t.x, t.y + 6, 50 + Math.sin(now * 5) * 2, 19, 0, 0, 6.2832); c.stroke(); }
    if (t.dim) c.filter = 'brightness(0.55) saturate(0.6)';
    const ok = drawSprite(c, towerSprite(t.def, t.lvl, t.branch), t.x, t.y + 22, 122, 132, 1 + kick * 0.05, 1 - kick * 0.06);
    c.filter = 'none';
    if (!ok) { c.fillStyle = '#8a6a4a'; c.beginPath(); c.roundRect(t.x - 30, t.y - 70, 60, 86, 8); c.fill(); }
    // pennant in the player's trim colour
    if (d.kind !== 'zone') { const px = t.x + 30, py = t.y - 86; const fw = v.reduced ? 0 : Math.sin(now * 6 + t.id) * 2.5; c.strokeStyle = '#4a3222'; c.lineWidth = 2; c.beginPath(); c.moveTo(px, py + 26); c.lineTo(px, py); c.stroke(); c.fillStyle = v.trim; c.beginPath(); c.moveTo(px, py); c.quadraticCurveTo(px + 9, py + 2 + fw, px + 18, py + 1 - fw); c.lineTo(px + 18, py + 9 - fw); c.quadraticCurveTo(px + 9, py + 11 + fw, px, py + 10); c.fill(); }
    // level pips
    for (let i = 0; i < t.lvl; i++) { const px = t.x - 8 + i * 16, py = t.y + 18; c.fillStyle = i === 1 ? (t.branch === 0 ? '#34b7c9' : '#f08a24') : '#f6c12e'; c.strokeStyle = '#5a2d4a'; c.lineWidth = 2; c.beginPath(); c.moveTo(px, py - 7); c.lineTo(px + 6, py); c.lineTo(px, py + 7); c.lineTo(px - 6, py); c.closePath(); c.fill(); c.stroke(); }
    if (t.boostT > 0 || t.bonus > 0) { c.strokeStyle = `rgba(255,214,90,${0.6 + 0.4 * Math.sin(now * 10)})`; c.lineWidth = 3; c.beginPath(); c.arc(t.x, t.y - 40, 40, 0, 6.2832); c.stroke(); }
    if (st.phase === 'plan' && b.canMove(t) && d.id === 'railcart') { c.fillStyle = '#34b7c9'; c.beginPath(); c.arc(t.x - 34, t.y - 70, 7, 0, 6.2832); c.fill(); }
    // respawning crews
    for (const g of t.guards) if (!g.on) { const u = 1 - Math.max(0, g.down) / (b.stats(t).cd || 6); c.strokeStyle = 'rgba(255,255,255,0.9)'; c.lineWidth = 4; c.beginPath(); c.arc(g.x, g.y - 12, 9, -1.57, -1.57 + u * 6.2832); c.stroke(); }
  }
  private enemy(c: Ctx, e: Enemy, x: number, y: number, tick: number, now: number, era: EraId) {
    const moving = e.stun <= 0 && !e.held && e.paused <= 0;
    const hit = tick - e.hitT < 3;
    if (e.slowT > 0 && e.slowF < 1) { c.fillStyle = 'rgba(80,150,220,0.35)'; c.beginPath(); c.ellipse(x, y + 1, 13, 5, 0, 0, 6.2832); c.fill(); }
    if (e.lane === 'elev') { c.fillStyle = 'rgba(30,20,40,0.2)'; c.beginPath(); c.ellipse(x, y + 14, 12, 4, 0, 0, 6.2832); c.fill(); y -= 6; }
    drawFigure(c, x, y, { role: e.role, era, t: now, id: e.id, dir: Math.cos(e.a) >= 0 ? 1 : -1, moving, boat: e.lane === 'water', hit, scale: (e.role === 'boss' ? 1.25 : 1.05) * this.figK });
    const top = y - (e.role === 'boss' ? 84 : e.role === 'heavy' ? 60 : 44);
    if (e.burnT > 0) { c.fillStyle = 'rgba(255,140,40,0.9)'; const fh = 8 + Math.sin(now * 14 + e.id) * 3; c.beginPath(); c.moveTo(x - 4, y - 16); c.quadraticCurveTo(x, y - 18 - fh * 1.6, x + 4, y - 16); c.fill(); }
    if (e.mark > 0) { c.strokeStyle = '#ffe14a'; c.lineWidth = 2.2; c.beginPath(); c.arc(x, y - 18, 15, 0, 6.2832); c.moveTo(x - 20, y - 18); c.lineTo(x - 10, y - 18); c.moveTo(x + 10, y - 18); c.lineTo(x + 20, y - 18); c.stroke(); }
    if (e.stun > 0) for (let i = 0; i < 3; i++) { const a = now * 6 + i * 2.1; c.fillStyle = '#fff3a0'; c.beginPath(); c.arc(x + Math.cos(a) * 9, top + 4 + Math.sin(a) * 3, 2.2, 0, 6.2832); c.fill(); }
    if (e.hp < e.max) { const w = e.role === 'boss' ? 54 : e.role === 'heavy' ? 30 : 22; c.fillStyle = 'rgba(40,20,50,0.75)'; c.beginPath(); c.roundRect(x - w / 2 - 1, top - 1, w + 2, 6, 3); c.fill(); c.fillStyle = e.role === 'boss' ? '#c2372f' : '#7ed957'; c.beginPath(); c.roundRect(x - w / 2, top, Math.max(2, w * Math.max(0, e.hp / e.max)), 4, 2); c.fill(); }
    if (e.form) { c.fillStyle = '#f3ead8'; c.beginPath(); c.moveTo(x, top - 9); c.lineTo(x + 5, top - 3); c.lineTo(x - 5, top - 3); c.fill(); }
  }
  private shots(c: Ctx, b: Battle, now: number) {
    for (const sh of b.st.shots) {
      const u = Math.min(1, sh.t / sh.dur);
      if (sh.k === 'press' || sh.k === 'pulse' || sh.k === 'signal') continue;
      let x = sh.x + (sh.tx - sh.x) * u, y = sh.y + (sh.ty - sh.y) * u;
      if (sh.k === 'rock') { x = sh.tx; y = sh.ty - (1 - u) * 130; c.fillStyle = 'rgba(30,20,40,0.3)'; c.beginPath(); c.ellipse(sh.tx, sh.ty, 16 * u + 4, 7 * u + 2, 0, 0, 6.2832); c.fill(); }
      else y -= Math.sin(u * Math.PI) * (ARC[sh.k] ?? 0);
      const ang = Math.atan2(sh.ty - sh.y, sh.tx - sh.x);
      if (sh.k === 'arrow' || sh.k === 'javelin') { c.strokeStyle = sh.k === 'arrow' ? '#f3ead8' : '#d9c9a8'; c.lineWidth = sh.k === 'arrow' ? 2.2 : 3; c.beginPath(); c.moveTo(x - Math.cos(ang) * 13, y - Math.sin(ang) * 13); c.lineTo(x, y); c.stroke(); c.fillStyle = '#5d4630'; c.beginPath(); c.arc(x, y, 2, 0, 6.2832); c.fill(); }
      else if (sh.k === 'musket' || sh.k === 'shell') { c.strokeStyle = 'rgba(255,236,170,0.95)'; c.lineWidth = sh.k === 'shell' ? 4 : 2.4; c.beginPath(); c.moveTo(x - Math.cos(ang) * 22, y - Math.sin(ang) * 22); c.lineTo(x, y); c.stroke(); }
      else if (sh.k === 'net') { c.strokeStyle = '#efe6cf'; c.lineWidth = 1.5; c.beginPath(); c.arc(x, y, 7 + u * 5, 0, 6.2832); c.moveTo(x - 9, y); c.lineTo(x + 9, y); c.moveTo(x, y - 9); c.lineTo(x, y + 9); c.stroke(); }
      else { const r = sh.k === 'boulder' ? 9 : sh.k === 'rock' ? 11 : sh.k === 'ball' ? 5.5 : sh.k === 'pot' ? 6 : 4; c.fillStyle = sh.k === 'ball' ? '#2b2b30' : sh.k === 'pot' ? '#c0623a' : '#8f8a84'; c.beginPath(); c.arc(x, y, r, 0, 6.2832); c.fill(); if (sh.k === 'pot') { c.fillStyle = '#ffb040'; c.beginPath(); c.arc(x, y - 6, 3 + Math.sin(now * 20) * 1, 0, 6.2832); c.fill(); } }
    }
  }
  private effects(c: Ctx, dt: number, now: number, reduced: boolean) {
    for (const [id, bm] of this.beams) {
      if (now - bm.at > 0.09) { this.beams.delete(id); continue; }
      const laser = bm.s === 'laser';
      c.strokeStyle = laser ? `rgba(255,${120 - bm.n * 60},60,0.95)` : 'rgba(255,244,190,0.55)'; c.lineWidth = laser ? 3 + bm.n * 5 : 9;
      c.beginPath(); c.moveTo(bm.x, bm.y - 70); c.lineTo(bm.a, bm.b - 14); c.stroke();
      if (laser) { c.strokeStyle = 'rgba(255,255,255,0.9)'; c.lineWidth = 1.5; c.stroke(); }
      else { c.fillStyle = 'rgba(255,244,190,0.35)'; c.beginPath(); c.ellipse(bm.a, bm.b, 22, 11, 0, 0, 6.2832); c.fill(); }
    }
    for (const f of this.fx) {
      f.t += dt;
      const u = Math.min(1, f.t / f.dur), inv = 1 - u;
      switch (f.type) {
        case 'hit': c.fillStyle = `rgba(255,255,255,${inv})`; c.beginPath(); c.arc(f.x, f.y - 14, 4 + u * 7, 0, 6.2832); c.fill(); break;
        case 'burst': { const r = (f.a || 50) * (0.4 + 0.6 * u); const col = f.s === 'pot' ? '255,150,50' : f.s === 'pulse' ? '90,220,240' : f.s === 'press' ? '235,235,235' : '230,205,160'; c.strokeStyle = `rgba(${col},${inv})`; c.lineWidth = 5 * inv + 1; c.beginPath(); c.ellipse(f.x, f.y, r, r * 0.62, 0, 0, 6.2832); c.stroke(); if (!reduced) for (let i = 0; i < 6; i++) { const a = i * 1.05 + f.x; c.fillStyle = `rgba(${col},${inv * 0.9})`; c.beginPath(); c.arc(f.x + Math.cos(a) * r * 0.8, f.y + Math.sin(a) * r * 0.5 - u * 16, 4 * inv + 1, 0, 6.2832); c.fill(); } break; }
        case 'kill': if (!reduced) for (let i = 0; i < 5; i++) { const a = i * 1.26 + f.y; c.fillStyle = `rgba(245,236,214,${inv})`; c.beginPath(); c.arc(f.x + Math.cos(a) * u * 16, f.y - 12 + Math.sin(a) * u * 10 - u * 8, 4.5 * inv + 0.5, 0, 6.2832); c.fill(); } break;
        case 'leak': c.strokeStyle = `rgba(230,60,50,${inv})`; c.lineWidth = 6; c.beginPath(); c.arc(f.x, f.y - 20, 12 + u * 50, 0, 6.2832); c.stroke(); break;
        case 'place': case 'sell': case 'undo': c.strokeStyle = `rgba(245,236,214,${inv})`; c.lineWidth = 4; c.beginPath(); c.ellipse(f.x, f.y + 6, 30 + u * 34, 12 + u * 14, 0, 0, 6.2832); c.stroke(); break;
        case 'upgrade': case 'final': case 'boost': if (!reduced) for (let i = 0; i < (f.type === 'final' ? 10 : 6); i++) { const a = i * 0.9, r = 22 + u * 44; c.fillStyle = `rgba(255,${f.type === 'final' ? 200 : 226},90,${inv})`; c.beginPath(); c.arc(f.x + Math.cos(a) * r, f.y - 46 + Math.sin(a) * r * 0.7 - u * 20, 3.2, 0, 6.2832); c.fill(); } else { c.strokeStyle = `rgba(255,220,90,${inv})`; c.lineWidth = 3; c.beginPath(); c.arc(f.x, f.y - 40, 40, 0, 6.2832); c.stroke(); } break;
        case 'line': c.strokeStyle = f.s === 'railshot' ? `rgba(120,230,255,${inv})` : `rgba(240,230,200,${inv})`; c.lineWidth = f.s === 'railshot' ? 7 * inv + 1 : 3; c.beginPath(); c.moveTo(f.x, f.y); c.lineTo(f.a!, f.b!); c.stroke(); break;
        case 'stun': case 'snare': case 'block': c.strokeStyle = `rgba(255,243,160,${inv})`; c.lineWidth = 2.5; c.beginPath(); c.arc(f.x, f.y - 14, 8 + u * 10, 0, 6.2832); c.stroke(); break;
        case 'detour': c.strokeStyle = `rgba(52,183,201,${inv})`; c.lineWidth = 6 * inv + 1; c.beginPath(); c.ellipse(f.x, f.y, (f.a || 100) * u, (f.a || 100) * u * 0.62, 0, 0, 6.2832); c.stroke(); break;
        case 'mark': c.strokeStyle = `rgba(255,225,74,${inv})`; c.lineWidth = 3; c.beginPath(); c.arc(f.x, f.y - 16, 26 - u * 12, 0, 6.2832); c.stroke(); break;
        case 'runner': { const x = f.x + (f.a! - f.x) * u, y = f.y + (f.b! - f.y) * u; c.fillStyle = '#f6c12e'; c.beginPath(); c.arc(x, y - 30 - Math.sin(u * 3.14) * 30, 6, 0, 6.2832); c.fill(); break; }
        case 'boss_call': case 'boss_split': c.strokeStyle = `rgba(194,55,47,${inv})`; c.lineWidth = 5; c.beginPath(); c.arc(f.x, f.y - 30, 20 + u * 90, 0, 6.2832); c.stroke(); break;
        case 'guard_down': c.fillStyle = `rgba(245,236,214,${inv})`; c.beginPath(); c.arc(f.x, f.y - 10 - u * 14, 8 * inv + 2, 0, 6.2832); c.fill(); break;
        case 'shot': if (f.s === 'musket' || f.s === 'ball' || f.s === 'shell') { c.fillStyle = `rgba(255,230,160,${inv})`; c.beginPath(); c.arc(f.x, f.y - 46, 9 * inv + 2, 0, 6.2832); c.fill(); c.fillStyle = `rgba(230,230,230,${inv * 0.6})`; c.beginPath(); c.arc(f.x + 6, f.y - 52 - u * 10, 8 + u * 6, 0, 6.2832); c.fill(); } break;
        case 'text': c.font = '900 22px Nunito, sans-serif'; c.textAlign = 'center'; c.lineWidth = 5; c.strokeStyle = `rgba(74,34,66,${inv})`; c.fillStyle = `rgba(255,236,150,${Math.min(1, inv * 2)})`; c.strokeText(f.s!, f.x, f.y - 40 - u * 34); c.fillText(f.s!, f.x, f.y - 40 - u * 34); break;
      }
    }
    this.fx = this.fx.filter((f) => f.t < f.dur);
  }
}
