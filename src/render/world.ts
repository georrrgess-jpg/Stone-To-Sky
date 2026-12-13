// Canvas renderer for the valley and battles. Reads simulation state; never changes it.
// Visual-only state (walk phases, facing, turret aim, build/sell animations, particles) lives here,
// keyed by entity id, and is driven by wall-clock time and sim events.
import type { EraId, Role } from '../types';
import { ERAS, ERA_COLOR, GUARD_AURA } from '../data/eras';
import { BuiltMap, Route, WORLD_H, WORLD_W, posAt } from '../data/maps';
import { TOWER, statsOf } from '../data/towers';
import type { Battle, Enemy, SimEvent, Tower } from '../sim/battle';
import { DT } from '../sim/battle';
import { bgPath, drawSprite, image, loaded, spriteRect, towerSprite } from './assets';
import { OUT, ROLE_SCALE, drawFigure, drawPatrol, figureTop, paintFigure, shade, strideOf } from './figures';
import { FRAMES, FigCache, POSE_DAZED, POSE_IDLE, POSE_WALK } from './figcache';
import { CAP_LITE, CAP_NORMAL, PK, Particles } from './fx';
import { Ambient, onDeck, padSprite, paintRoads, roadStyleFor } from './scenery';
import { paintBuilding } from './buildings';

type Ctx = CanvasRenderingContext2D;
const TAU = Math.PI * 2;
export interface Cam { x: number; y: number; w: number; h: number }
export interface BattleView {
  battle: Battle; selected: number; placing: string; hoverSite: string; linkFor: number; moving: number; previewProject: number;
  alpha: number; trim: string; crew: string; contrast: boolean; reduced: boolean; prev: Map<number, { x: number; y: number }>; hint: string;
}
export interface ValleyProp { key: string; x: number; y: number; w: number; h: number; glow?: boolean; bob?: boolean }
/** A Valley Builder building (render/buildings.ts). `at` = frame-clock seconds when it was built, to play the build animation. */
export interface ValleyPlot { plot: string; lvl: number; x: number; y: number; at?: number; scale?: number }
export interface ValleyView { era: EraId; props: ValleyProp[]; villagers: number; decor: string[]; reduced: boolean; trim: string; plots?: ValleyPlot[] }
interface Fx { type: string; x: number; y: number; t: number; dur: number; a?: number; b?: number; s?: string; n?: number; c?: string }

const ARC: Record<string, number> = { stone: 26, ball: 34, shell: 10, net: 30, rock: 0, pot: 46, boulder: 90, axe: 18, firearrow: 22, bolt: 6, water: 30, rocket: 120, sandbag: 0 };
/** Firework bloom colours (Renaissance rockets). */
const BLOOM = ['#ff5a5a', '#ffd36a', '#7ee0ff', '#b58ad9', '#8be07a'];
/** Shots that leave without a muzzle flash (thrown, loosed or sprayed). */
const NO_FLASH = new Set(['arrow', 'stone', 'javelin', 'net', 'axe', 'firearrow', 'bolt', 'water']);
const BRANCH = ['#34b7c9', '#f08a24'];
/** Tower kinds whose crews turn to face their target. */
const AIMS = new Set(['shot', 'line', 'beam']);
const TURN_RATE = 7; // rad/s, smooth turret turning (TD brief 5.2)
const ease = (u: number) => 1 - (1 - u) * (1 - u) * (1 - u);
function bounce(u: number) { const n = 7.5625, d = 2.75; if (u < 1 / d) return n * u * u; if (u < 2 / d) return n * (u -= 1.5 / d) * u + 0.75; if (u < 2.5 / d) return n * (u -= 2.25 / d) * u + 0.9375; return n * (u -= 2.625 / d) * u + 0.984375; }
function poly4(c: Ctx, ax: number, ay: number, bx: number, by: number, cx: number, cy: number) { c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.lineTo(cx, cy); c.closePath(); }
function angDiff(a: number, b: number) { let d = b - a; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return d; }

interface EVis { ph: number; lx: number; ly: number; face: number; fx: number; flipT: number; lean: number; la: number; born: number; trail: number; hpAt: number; lastHp: number; hitAt: number; lastHitT: number; seen: number; x: number; y: number; role: Role; variant: number; boat: boolean }
interface TVis { def: string; lvl: number; branch: number; x: number; y: number; aim: number; face: number; flipT: number; built: number; lvlAt: number; seen: number; muzzle: number; dusted: boolean }
interface Corpse { role: Role; variant: number; boat: boolean; face: number; x: number; y: number; t0: number; frame: number }
interface Ghost { key: string; x: number; y: number; t0: number; face: number }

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
  map: BuiltMap | null = null;
  /** Kept for callers; the renderer no longer shakes the whole screen (TD brief 8). */
  shake = 0;
  /** Lite mode: fewer particles and no drifting extras. Turns on by itself when frames get slow. */
  lite = false;
  /** Screen boxes covered by HUD controls (set by the battle screen): entry markers move along the road out from under them. */
  avoid: { l: number; t: number; r: number; b: number }[] = [];
  /** Average drawBattle time in ms (exponential moving average). */
  frameMs = 0;
  private frames = 0;
  private parts = new Particles();
  private amb = new Ambient();
  private figs = new FigCache();
  private evis = new Map<number, EVis>();
  private tvis = new Map<number, TVis>();
  private corpses: Corpse[] = [];
  private ghosts: Ghost[] = [];
  private placed = new Map<number, number>();
  private frameNo = 0;
  private gateHit = -9;
  private gateHealth = -1;
  private viewAt = 0;
  private mouse: { x: number; y: number } | null = null;
  private outlines = new Map<string, HTMLCanvasElement>();
  private now = 0;
  /** The map's boss is the era's alternative finale vehicle (carnival float, airship). */
  private bossAlt = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d')!;
    canvas.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') this.mouse = this.toWorld(e.clientX, e.clientY); else this.mouse = null; });
    canvas.addEventListener('pointerleave', () => { this.mouse = null; });
  }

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
    const same = this.map === map && this.era === era;
    this.era = era; this.cam = cam; this.map = map; this.pad = pad; this.fx = []; this.beams.clear();
    if (!same) { this.evis.clear(); this.tvis.clear(); this.corpses = []; this.ghosts = []; this.parts.clear(); this.gateHealth = -1; }
    this.viewAt = this.now;
    this.fit();
  }
  /** Fit the camera rectangle inside the free part of the screen, showing more valley where there is room. */
  fit() {
    const fw = Math.max(50, this.w - this.pad.l - this.pad.r), fh = Math.max(50, this.h - this.pad.t - this.pad.b);
    const cx = this.cam.x + this.cam.w / 2, cy = this.cam.y + this.cam.h / 2;
    if (!this.map) {
      this.scale = Math.max(Math.min(fw / this.cam.w, fh / this.cam.h), this.w / WORLD_W, this.h / WORLD_H);
      const vw = this.w / this.scale, vh = this.h / this.scale;
      this.vx = Math.max(0, Math.min(WORLD_W - vw, cx - (this.pad.l + fw / 2) / this.scale));
      this.vy = Math.max(0, Math.min(WORLD_H - vh, cy - (this.pad.t + fh / 2) / this.scale));
    } else {
      // Battle: the free area (the screen minus the card rail and top controls) should hold the gate and every road
      // inside the painting. The screen must stay on the painting everywhere except the strip under the card rail,
      // which may run past its edge (filled plain): that lets the camera pull back far enough to show the gate
      // instead of hiding it under the cards.
      const box = this.focusBox(this.map);
      const railRight = this.pad.r >= this.pad.b;
      const cw = railRight ? this.w - this.pad.r : this.w, ch = railRight ? this.h : this.h - this.pad.b;
      const floor = Math.max(cw / WORLD_W, ch / WORLD_H);
      this.scale = Math.max(floor, Math.min(fw / this.cam.w, fh / this.cam.h, fw / box.w, fh / box.h));
      const sw = fw / this.scale, sh = fh / this.scale;
      // content that fits is kept whole (as near the camera's centre as allowed); when it does not, the gate and the
      // build spots win and the far road ends are what slips out of view
      const must = this.mustBox(this.map);
      const place = (a: number, b: number, c: number, span: number, ma: number, mb: number) => {
        if (b - a <= span) return Math.min(a, Math.max(b - span, c - span / 2));
        if (mb - ma > span) return (ma + mb - span) / 2;
        const s0 = Math.max(a, Math.min(b - span, c - span / 2));
        return Math.min(ma, Math.max(mb - span, s0));
      };
      this.vx = Math.max(0, Math.min(WORLD_W - cw / this.scale, place(box.x, box.x + box.w, cx, sw, must.x, must.x + must.w) - this.pad.l / this.scale));
      this.vy = Math.max(0, Math.min(WORLD_H - ch / this.scale, place(box.y, box.y + box.h, cy, sh, must.y, must.y + must.h) - this.pad.t / this.scale));
    }
    this.layerKey = '';
  }
  /** What a battle view cannot do without: the gate with its chip and every build spot with the tower standing on it. */
  private mustBox(m: BuiltMap): Cam {
    const g = m.gate;
    let x0 = g.x - 70, x1 = g.x + 60, y0 = g.y - 120, y1 = g.y + 40;
    for (const st of [...m.sites, ...m.projectSites]) { x0 = Math.min(x0, st.x - 34); x1 = Math.max(x1, st.x + 34); y0 = Math.min(y0, st.y - 70); y1 = Math.max(y1, st.y + 20); }
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(WORLD_W, x1); y1 = Math.min(WORLD_H, y1);
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  /** What a battle view should show: the map's camera, every road inside the painting and the gate with its chip. */
  private focusBox(m: BuiltMap): Cam {
    let x0 = this.cam.x, y0 = this.cam.y, x1 = this.cam.x + this.cam.w, y1 = this.cam.y + this.cam.h;
    const add = (x: number, y: number) => { if (x < 0 || y < 0 || x > WORLD_W || y > WORLD_H) return; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); };
    for (const r of m.built) for (const p of r.pts) add(p[0], p[1]);
    const g = m.gate;
    add(Math.max(0, g.x - 70), Math.max(0, g.y - 120)); add(Math.min(WORLD_W, g.x + 60), Math.min(WORLD_H, g.y + 40));
    // roads end right at the painting's edge: a little room around them reads as "coming in" rather than cut off
    x0 = Math.max(0, x0 - 20); y0 = Math.max(0, y0 - 30); x1 = Math.min(WORLD_W, x1 + 20); y1 = Math.min(WORLD_H, y1 + 20);
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  /** Figures are drawn larger on small screens so groups stay readable at a glance. */
  get figK() { return Math.max(1, Math.min(1.7, 0.78 / this.scale)); }
  toWorld(px: number, py: number) { const r = this.canvas.getBoundingClientRect(); return { x: (px - r.left) / this.scale + this.vx, y: (py - r.top) / this.scale + this.vy }; }
  toScreen(x: number, y: number) { return { x: (x - this.vx) * this.scale, y: (y - this.vy) * this.scale }; }
  private reducedNow = false;

  // ── sim events → effects ───────────────────────────────────────────────────
  event(e: SimEvent, now: number) {
    if (e.type === 'beam') { this.beams.set(e.id || 0, { x: e.x!, y: e.y!, a: e.a!, b: e.b!, n: e.n || 0, s: e.s || '', at: now }); return; }
    const P = this.parts, calm = this.reducedNow;
    switch (e.type) {
      case 'place': if (e.id) this.placed.set(e.id, now); break;
      case 'kill': this.onKill(e, now); break;
      case 'leak': this.gateHit = now; this.fx.push({ type: 'gatehit', x: e.x!, y: e.y!, t: 0, dur: 0.9, n: e.n }); return;
      case 'sell': case 'undo': this.onRemove(e, now, e.type === 'sell'); break;
      case 'shot': this.onShot(e); break;
      case 'hit': if (!calm) this.impact(e.s || '', e.x!, e.y!, false, 0); break;
      case 'burst': if (!calm) this.impact(e.s || '', e.x!, e.y!, true, e.a || 50); break;
      case 'upgrade': case 'final': {
        const tv = e.id ? this.tvis.get(e.id) : undefined;
        if (tv) tv.lvlAt = now;
        if (!calm && e.x !== undefined) {
          P.sparks(e.x, e.y!, 60, e.type === 'final' ? 26 : 14, e.type === 'final' ? '#fff1a0' : '#ffe08a', 160);
          P.dust(e.x, e.y! + 6, 8, 26, 'rgba(255,236,170,0.8)', 50);
        }
        break;
      }
      case 'wave_clear': if (this.map && !calm) { const g = this.map.gate; P.coins(g.x - 30, g.y, 30, 8); } break;
    }
    const dur: Record<string, number> = { hit: 0.25, burst: 0.5, leak: 0.9, place: 0.5, upgrade: 0.8, final: 1.1, line: 0.25, stun: 0.5, boost: 0.6, snare: 0.5, block: 0.3, sell: 0.4, detour: 0.8, mark: 0.5, runner: 0.7, boss_call: 1.2, boss_split: 0.9, guard_down: 0.5, wave_clear: 1.4, tide: 1.2, undo: 0.4, project: 1 };
    if (!dur[e.type] || e.x === undefined) return;
    if (this.fx.length > 160) this.fx.shift();
    let col: string | undefined;
    if (e.type === 'final' && e.id) { const t = this.tvis.get(e.id); if (t) col = BRANCH[Math.max(0, t.branch)]; }
    this.fx.push({ type: e.type, x: e.x, y: e.y!, t: 0, dur: dur[e.type], a: e.a, b: e.b, s: e.s, n: e.n, c: col });
  }
  floatText(x: number, y: number, text: string) { this.fx.push({ type: 'text', x, y, t: 0, dur: 1.3, s: text }); }

  private onKill(e: SimEvent, now: number) {
    let best: EVis | null = null, bid = -1, bd = 60;
    for (const [id, v] of this.evis) { if (v.role !== e.s) continue; const d = Math.hypot(v.x - e.x!, v.y - e.y!); if (d < bd) { bd = d; best = v; bid = id; } }
    const x = best ? best.x : e.x!, y = best ? best.y : e.y!;
    if (best) { this.evis.delete(bid); this.corpses.push({ role: best.role, variant: best.variant, boat: best.boat, face: best.face, x, y, t0: now, frame: Math.floor((best.ph % 1) * FRAMES) }); }
    if (this.corpses.length > 40) this.corpses.shift();
    if (this.reducedNow) return;
    const P = this.parts, big = e.s === 'boss' ? 3 : e.s === 'heavy' ? 1.6 : 1;
    P.dust(x, y, Math.round(5 * big), 6 * big, 'rgba(245,236,214,0.85)', 30 * big);
    if (e.s === 'boss') P.debris(x, y, 18, '#6b4a2c', 140, 20);
  }
  private onRemove(e: SimEvent, now: number, sold: boolean) {
    let best: TVis | null = null, bd = 6;
    for (const v of this.tvis.values()) { const d = Math.hypot(v.x - e.x!, v.y - e.y!); if (d < bd) { bd = d; best = v; } }
    if (best) this.ghosts.push({ key: towerSprite(best.def, best.lvl, best.branch), x: best.x, y: best.y, t0: now, face: best.face });
    if (this.reducedNow) return;
    this.parts.dust(e.x!, e.y! + 6, 10, 28, 'rgba(214,190,150,0.9)', 50);
    if (sold) this.parts.coins(e.x!, e.y!, 50, 7);
  }
  private onShot(e: SimEvent) {
    const tv = e.id ? this.tvis.get(e.id) : undefined;
    if (tv) tv.muzzle = this.now;
    if (this.reducedNow || !tv) return;
    const s = e.s || '';
    if (s === 'rocket') { const m = this.muzzle(tv); this.parts.smoke(m.x, m.y + 46, 40, 'rgba(236,232,224,0.7)', 5, 1.1); this.parts.sparks(m.x, m.y + 30, 30, 6, '#ffd36a', 60); }
    if (s === 'musket' || s === 'ball' || s === 'shell') {
      const m = this.muzzle(tv);
      for (let i = 0; i < (s === 'musket' ? 1 : 3); i++) this.parts.smoke(m.x + this.parts.rnd() * 6, m.y + 46, 46 + this.parts.rnd() * 4, 'rgba(236,232,224,0.75)', s === 'musket' ? 4 : 6, 0.9);
    }
  }
  private muzzle(tv: TVis) { return { x: tv.x + Math.cos(tv.aim) * 15, y: tv.y - 46 + Math.sin(tv.aim) * 8 }; }
  private impact(k: string, x: number, y: number, burst: boolean, r: number) {
    const P = this.parts;
    switch (k) {
      case 'arrow': case 'javelin': case 'bolt': P.sparks(x, y, 14, 4, '#fff6d8', 90); P.debris(x, y, 2, '#c9a56b', 50, 14); break;
      case 'stone': P.dust(x, y, 3, 4, 'rgba(200,185,160,0.8)', 26); P.debris(x, y, 3, '#8f8a84', 60, 12); break;
      case 'musket': P.sparks(x, y, 14, 6, '#ffe08a', 120); break;
      case 'net': P.add(PK.Ring, x, y - 12, { size: 12, life: 0.35, col: 'rgba(240,230,200,0.9)', grow: 30 }); break;
      case 'ball': case 'shell': P.sparks(x, y, 10, 10, '#ffb84a', 150); P.dust(x, y, burst ? 8 : 5, burst ? r * 0.4 : 8, 'rgba(120,110,100,0.75)', 50); P.debris(x, y, 5, '#5d564c', 90); break;
      case 'rock': case 'boulder': P.dust(x, y, 10, r * 0.45, 'rgba(206,186,150,0.9)', 70); P.debris(x, y, 8, '#8f8a84', 120); break;
      case 'pot': for (let i = 0; i < 10; i++) { const a = P.rnd() * TAU; P.add(PK.Ember, x + Math.cos(a) * r * 0.4, y + Math.sin(a) * r * 0.25, { vz: 30 + P.rnd() * 50, vx: Math.cos(a) * 30, life: 0.6 + P.rnd() * 0.4, size: 2.4, col: P.rnd() < 0.5 ? '#ffb040' : '#ff7a2a', drag: 1 }); } P.dust(x, y, 5, r * 0.3, 'rgba(90,70,60,0.6)', 30); break;
      case 'press': P.dust(x, y, 10, r * 0.5, 'rgba(250,250,250,0.85)', 80); break;
      case 'pulse': P.add(PK.Ring, x, y, { size: r * 0.5, life: 0.4, col: 'rgba(110,230,245,0.9)', grow: r * 1.4 }); break;
      case 'axe': P.sparks(x, y, 14, 5, '#fff6d8', 100); P.debris(x, y, 3, '#a87a48', 60, 14); break;
      case 'firearrow': P.sparks(x, y, 14, 6, '#ffb040', 90); for (let i = 0; i < 4; i++) P.add(PK.Ember, x, y, { z: 10, vz: 30 + P.rnd() * 30, vx: (P.rnd() - 0.5) * 40, life: 0.5, size: 2, col: '#ff8a2a', drag: 1 }); break;
      case 'water': for (let i = 0; i < 8; i++) { const a = P.rnd() * TAU; P.add(PK.Ember, x, y, { z: 8, vz: 40 + P.rnd() * 40, vx: Math.cos(a) * 50, life: 0.45, size: 2.2, col: P.rnd() < 0.5 ? '#bfe6ff' : '#6fb6ef', drag: 0.6 }); } if (burst) P.add(PK.Ring, x, y, { size: r * 0.3, life: 0.35, col: 'rgba(170,215,250,0.9)', grow: r }); break;
      case 'rocket': for (let i = 0; i < 18; i++) { const a = (i / 18) * TAU; P.add(PK.Ember, x, y - 20, { z: 20, vz: Math.sin(a) * 70 + 20, vx: Math.cos(a) * 80, life: 0.7 + P.rnd() * 0.3, size: 2.4, col: BLOOM[i % BLOOM.length], drag: 1.2 }); } P.dust(x, y, 5, r * 0.3, 'rgba(120,110,120,0.5)', 30); break;
      case 'sandbag': P.dust(x, y, 12, r * 0.5, 'rgba(214,196,150,0.9)', 80); P.debris(x, y, 6, '#b79a62', 90); break;
      case 'horn': P.add(PK.Ring, x, y, { size: r * 0.4, life: 0.45, col: 'rgba(255,214,90,0.9)', grow: r * 1.3 }); break;
      default: if (burst) P.dust(x, y, 6, r * 0.4, 'rgba(214,190,150,0.8)', 40);
    }
  }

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
    // past the painting's edge (only ever under the card rail or top controls) stays a plain dark fill
    c.fillStyle = '#2e2236'; c.fillRect(this.vx - 4, this.vy - 4, this.w / this.scale + 8, this.h / this.scale + 8);
    const bg = image(bgPath(this.era));
    if (loaded(bg)) c.drawImage(bg, 0, 0, WORLD_W, WORLD_H);
    else { c.fillStyle = '#9dc35a'; c.fillRect(0, 0, WORLD_W, WORLD_H); }
    if (this.map) { c.save(); c.beginPath(); c.rect(0, 0, WORLD_W, WORLD_H); c.clip(); paintRoads(c, this.map, roadStyleFor(this.era, ERAS[this.era].road), contrast); c.restore(); }
  }

  private begin(contrast: boolean, dt: number): Ctx {
    this.buildLayer(contrast);
    const c = this.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(this.layer, 0, 0);
    const k = this.scale * this.dpr;
    this.shake = 0; void dt;
    c.setTransform(k, 0, 0, k, -this.vx * k, -this.vy * k);
    return c;
  }
  private get view() { return { x: this.vx, y: this.vy, w: this.w / this.scale, h: this.h / this.scale }; }

  // ── valley (home) ──────────────────────────────────────────────────────────
  drawValley(v: ValleyView, now: number, dt: number) {
    this.now = now; this.reducedNow = v.reduced;
    this.amb.setup(v.era, null);
    const c = this.begin(false, dt);
    this.amb.water(c, now, v.reduced);
    const things: { y: number; draw: () => void }[] = [];
    for (const p of v.props) things.push({ y: p.y, draw: () => {
      const bob = p.bob && !v.reduced ? Math.sin(now * 1.6 + p.x) * 1.5 : 0;
      if (p.glow) { const g = c.createRadialGradient(p.x, p.y - p.h * 0.4, 4, p.x, p.y - p.h * 0.4, p.w * 0.8); g.addColorStop(0, 'rgba(255,224,130,0.55)'); g.addColorStop(1, 'rgba(255,224,130,0)'); c.fillStyle = g; c.fillRect(p.x - p.w, p.y - p.h * 1.3, p.w * 2, p.h * 1.8); }
      c.fillStyle = 'rgba(30,20,40,0.22)'; c.beginPath(); c.ellipse(p.x, p.y - 2, p.w * 0.42, p.w * 0.12, 0, 0, TAU); c.fill();
      drawSprite(c, p.key, p.x, p.y + bob, p.w, p.h);
    } });
    for (const p of v.plots || []) things.push({ y: p.y, draw: () => paintBuilding(c, v.era, p.plot, p.lvl, p.x, p.y, { t: now, calm: v.reduced, age: p.at === undefined ? -1 : now - p.at, scale: p.scale }) });
    // villagers stroll between fixed points
    for (let i = 0; i < v.villagers; i++) {
      const ax = 380 + ((i * 197) % 640), ay = 360 + ((i * 131) % 190);
      const span = 70 + (i % 3) * 30;
      const ph = v.reduced ? i : now * 0.25 + i * 1.9;
      const x = ax + Math.sin(ph) * span, y = ay + Math.sin(ph * 0.7 + i) * 14;
      const walk = v.reduced ? 0 : ((Math.abs(Math.sin(ph)) * span) / (strideOf('villager') * 1.15) + i * 0.3) % 1;
      things.push({ y, draw: () => drawFigure(c, x, y, { role: 'villager', era: v.era, t: now, id: i, dir: Math.cos(ph) >= 0 ? 1 : -1, moving: !v.reduced, col: ['#c9773a', '#3f8f86', '#b9652f', '#7a5aa8', '#d9a441'][i % 5], col2: '#5d4630', scale: 1.15, ph: walk }) });
    }
    things.sort((a, b) => a.y - b.y).forEach((q) => q.draw());
    // weekly decorations
    if (v.decor.includes('kites')) for (let i = 0; i < 3; i++) { const x = 520 + i * 170 + Math.sin(now * 0.6 + i) * 20, y = 170 + i * 26 + Math.cos(now * 0.8 + i) * 10; c.strokeStyle = 'rgba(255,255,255,0.7)'; c.lineWidth = 1; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x - 20, y + 90, x - 30 + i * 12, y + 190); c.stroke(); c.fillStyle = ['#f08a24', '#34b7c9', '#c2372f'][i]; c.beginPath(); c.moveTo(x, y - 14); c.lineTo(x + 10, y); c.lineTo(x, y + 16); c.lineTo(x - 10, y); c.fill(); }
    if (v.decor.includes('bunting')) { c.lineWidth = 1.5; c.strokeStyle = '#5d4630'; c.beginPath(); c.moveTo(1235, 520); c.quadraticCurveTo(1360, 540, 1490, 548); c.stroke(); for (let i = 0; i < 12; i++) { const u = i / 11, x = 1235 + 255 * u, y = 520 + 28 * u + Math.sin(u * 3.14) * 9; c.fillStyle = ['#f08a24', '#34b7c9', '#f6c12e', '#c2372f'][i % 4]; c.beginPath(); c.moveTo(x - 5, y); c.lineTo(x + 5, y); c.lineTo(x, y + 10 + Math.sin(now * 4 + i) * 1.5); c.fill(); } }
    if (v.decor.includes('lanterns')) for (let i = 0; i < 6; i++) { const x = 1090 + i * 34, y = 498 + (i % 2) * 8; const g = c.createRadialGradient(x, y, 1, x, y, 16); g.addColorStop(0, 'rgba(255,214,120,0.9)'); g.addColorStop(1, 'rgba(255,214,120,0)'); c.fillStyle = g; c.fillRect(x - 16, y - 16, 32, 32); c.fillStyle = '#f6c12e'; c.beginPath(); c.arc(x, y, 3.4 + Math.sin(now * 3 + i) * 0.4, 0, TAU); c.fill(); }
    if (!v.reduced) {
      this.amb.smoke(dt, (x, y) => this.parts.smoke(x, y + 40, 40, 'rgba(238,236,232,0.55)', 6, 2.6));
      this.parts.update(dt); this.parts.draw(c);
      this.amb.sky(c, now, this.view);
    }
  }

  // ── battle ─────────────────────────────────────────────────────────────────
  drawBattle(v: BattleView, now: number, dt: number) {
    const t0 = performance.now();
    this.now = now; this.reducedNow = v.reduced; this.frameNo++;
    const b = v.battle, st = b.st, m = b.map;
    this.amb.setup(m.era, m);
    this.bossAlt = m.rule === 'float' || m.rule === 'airship'; // keep in step with altBoss() in ui/dom.ts
    this.parts.cap = this.lite ? CAP_LITE : CAP_NORMAL;
    const fs = this.figK * 1.05;
    this.figs.reset(this.scale * this.dpr * fs, m.era);
    this.figs.budget = 18;
    const calm = v.reduced, extras = !v.reduced && !this.lite;
    const c = this.begin(v.contrast, dt);
    this.amb.water(c, now, calm);
    const planning = st.phase === 'plan';
    const proj = st.project >= 0 && m.projects ? m.projects[st.project] : null;
    const ghost = v.previewProject >= 0 && m.projects ? m.projects[v.previewProject] : null;
    // ground effects
    for (const p of [proj, ghost]) if (p && (p.type === 'slow' || p.type === 'hazard')) this.stretch(c, b.routes.find((r) => r.id === p.route)!, p.from!, p.to!, p.type === 'slow' ? 'rgba(70,120,190,0.5)' : 'rgba(215,90,50,0.5)', p === ghost && p !== proj ? 0.5 + 0.3 * Math.sin(now * 5) : 1);
    if (m.channels) m.channels.forEach((ch, i) => this.stretch(c, b.routes.find((r) => r.id === ch.route)!, ch.from, ch.to, i === st.channel ? 'rgba(60,150,210,0.6)' : 'rgba(60,150,210,0.14)', 1));
    if (st.blackout && m.blackoutZones) { const z = m.blackoutZones.find((q) => q.id === st.blackout); if (z) { c.fillStyle = 'rgba(20,14,40,0.42)'; c.beginPath(); c.arc(z.x, z.y, z.r, 0, TAU); c.fill(); c.strokeStyle = 'rgba(20,14,40,0.6)'; c.lineWidth = 2; c.setLineDash([6, 6]); c.stroke(); c.setLineDash([]); } }
    if (m.era === 'future') this.laneGlow(c, b, now, calm);
    if (m.crossings) for (const cr of m.crossings) this.crossingGround(c, b, cr, now, calm);
    for (const t of st.towers) {
      const d = TOWER[t.def];
      if (d.kind === 'zone') this.zone(c, b, t, now, calm);
    }
    for (const p of st.patches) {
      const a = Math.min(1, p.t);
      c.fillStyle = `rgba(240,120,40,${0.28 * a})`; c.beginPath(); c.arc(p.x, p.y, p.r, 0, TAU); c.fill();
      c.strokeStyle = `rgba(255,170,60,${0.5 * a})`; c.lineWidth = 2; c.stroke();
      if (!calm) for (let i = 0; i < 6; i++) { const fx = p.x + Math.sin(i * 2.4 + p.x) * p.r * 0.6, fy = p.y + Math.cos(i * 1.7) * p.r * 0.5, fh = 8 + Math.sin(now * 12 + i * 2) * 4; c.fillStyle = `rgba(255,${150 + i * 14},40,${0.8 * a})`; c.beginPath(); c.moveTo(fx - 4, fy); c.quadraticCurveTo(fx, fy - fh * 2, fx + 4, fy); c.fill(); }
    }
    // guard auras: the area in which guards shield others (same circle the sim tests)
    for (const e of st.enemies) if (e.role === 'guard' && e.hp > 0) {
      const p = this.lerpPos(v, e);
      c.fillStyle = 'rgba(200,225,255,0.08)'; c.strokeStyle = 'rgba(220,235,255,0.35)'; c.lineWidth = 1.5;
      c.beginPath(); c.arc(p.x, p.y, GUARD_AURA, 0, TAU); c.fill(); c.stroke();
    }
    if (extras) this.amb.ground(c, now, false); else this.amb.ground(c, now, true);
    // incoming routes while planning
    if (planning && st.wave < b.totalWaves) this.entries(c, b, now, calm);
    // selection / placement overlays
    const sel = b.tower(v.selected);
    if (sel) this.reach(c, b, sel.def, sel.x, sel.y, sel.lvl, sel.branch, '#ffffff', now, sel);
    const hov = v.placing && v.hoverSite ? b.site(v.hoverSite) : null;
    if (hov) this.reach(c, b, v.placing, hov.x, hov.y, 0, -1, b.canPlace(v.placing, hov.id) === 'ok' ? '#ffffff' : '#ff7a6a', now);
    this.pads(c, b, v, now, ghost);
    // entities, back to front
    const things: { y: number; draw: () => void }[] = [];
    if (!m.gate.painted) things.push({ y: m.gate.y + 30, draw: () => { const hit = now - this.gateHit; const sx = hit < 0.4 && !calm ? Math.sin(hit * 60) * 3 * (1 - hit / 0.4) : 0; drawSprite(c, 'gate_' + m.era, m.gate.x + 26 + sx, m.gate.y + 44, 190, 150); } });
    for (const p of [proj, ghost]) if (p && p.type !== 'sites' && p.type !== 'link') things.push({ y: p.y, draw: () => { c.globalAlpha = p === ghost && p !== proj ? 0.6 : 1; this.projectIcon(c, p.type, p.x, p.y, now); c.globalAlpha = 1; } });
    if (m.crossings) for (const cr of m.crossings) {
      things.push({ y: cr.y + 2, draw: () => this.streetcar(c, b, cr, now, calm) });
      const sg = this.signalAt(b, cr);
      things.push({ y: sg.y, draw: () => this.signal(c, b, cr, sg.x, sg.py, now, calm) });
    }
    const hoverId = this.hoverTower(b);
    for (const t of st.towers) { const tv = this.towerVis(b, t, now, dt); things.push({ y: t.y, draw: () => this.tower(c, b, t, tv, v, now, hoverId === t.id) }); }
    for (const id of [...this.tvis.keys()]) if (this.tvis.get(id)!.seen !== this.frameNo) this.tvis.delete(id);
    for (const g of this.ghosts) things.push({ y: g.y, draw: () => this.ghostDraw(c, g, now) });
    this.ghosts = this.ghosts.filter((g) => now - g.t0 < 0.6);
    if (hov && !b.towerAt(hov.id)) things.push({ y: hov.y, draw: () => { c.globalAlpha = 0.55 + 0.15 * Math.sin(now * 5); drawSprite(c, v.placing, hov.x, hov.y + 20, 120, 128); c.globalAlpha = 1; } });
    for (const e of st.enemies) {
      const p = this.lerpPos(v, e);
      const ev = this.enemyVis(e, p.x, p.y, now, dt, st.phase === 'wave');
      things.push({ y: p.y, draw: () => this.enemy(c, e, ev, p.x, p.y, st.tick, now, fs) });
    }
    for (const id of [...this.evis.keys()]) if (this.evis.get(id)!.seen !== this.frameNo) this.evis.delete(id);
    for (const k of this.corpses) things.push({ y: k.y, draw: () => this.corpse(c, k, now, fs) });
    this.corpses = this.corpses.filter((k) => now - k.t0 < 0.75);
    for (const t of st.towers) {
      const d = TOWER[t.def];
      for (const g of t.guards) if (g.on) things.push({ y: g.y, draw: () => {
        let dir = -1;
        if (g.held.length) { const e = st.enemies.find((q) => q.id === g.held[0]); if (e) dir = e.x >= g.x ? 1 : -1; }
        const fight = g.held.length > 0 && !calm;
        drawFigure(c, g.x, g.y - (fight ? Math.abs(Math.sin(now * 9 + t.id)) * 1.2 : 0), { role: d.proj === 'patrol' ? 'flag' : 'crew', era: m.era, t: now, id: t.id, dir, moving: fight, col: v.crew, col2: '#f3ead8', scale: 1.1 * this.figK, ph: fight ? (now * 2.2) % 1 : 0 });
      } });
      const pk = d.id === 'longship' ? 'longship' : d.proj === 'plane' ? (t.lvl >= 2 && t.branch === 1 ? 'plane2' : 'plane') : d.proj;
      t.pats.forEach((p, i) => things.push({ y: p.y, draw: () => drawPatrol(c, pk, p.x, p.y, p.a, now, v.trim, t.id * 7 + i) }));
    }
    things.sort((a, q) => a.y - q.y).forEach((q) => q.draw());
    // links
    for (const t of st.towers) if (TOWER[t.def].kind === 'support') {
      const focus = v.selected === t.id || v.linkFor === t.id || t.links.includes(v.selected);
      for (const id of t.links) { const o = b.tower(id); if (!o) continue; c.strokeStyle = focus ? 'rgba(255,214,90,0.95)' : 'rgba(255,214,90,0.4)'; c.lineWidth = focus ? 4 : 2.5; c.setLineDash([8, 8]); c.lineDashOffset = calm ? 0 : -now * 30; c.beginPath(); c.moveTo(t.x, t.y - 30); c.quadraticCurveTo((t.x + o.x) / 2, Math.min(t.y, o.y) - 80, o.x, o.y - 30); c.stroke(); c.setLineDash([]); c.lineDashOffset = 0; }
      if (v.linkFor === t.id) { const R = b.rangeOf(t); c.strokeStyle = 'rgba(255,214,90,0.8)'; c.lineWidth = 2; c.setLineDash([4, 6]); c.beginPath(); c.arc(t.x, t.y, R, 0, TAU); c.stroke(); c.setLineDash([]); }
    }
    this.shots(c, b, v, now);
    this.beamsDraw(c, b, now);
    if (!calm) {
      this.parts.update(dt * (this.lite ? 1.4 : 1));
      if (extras) this.amb.smoke(dt, (x, y) => this.parts.smoke(x, y + 40, 40, 'rgba(238,236,232,0.5)', 6, 2.4));
    }
    this.parts.draw(c);
    this.effects(c, dt, now, calm);
    this.gateChip(c, b, now, calm);
    if (extras) this.amb.sky(c, now, this.view);
    // tide marker
    if (m.rule === 'tide' || m.rule === 'fleet') { const u = (st.tideT / 9); const x = 1105 + (st.tide ? 1 - u : u) * 60; c.fillStyle = '#f3ead8'; c.strokeStyle = '#28507a'; c.lineWidth = 2; c.beginPath(); c.roundRect(1100, 596, 72, 10, 5); c.fill(); c.stroke(); c.fillStyle = '#34b7c9'; c.beginPath(); c.arc(x, 601, 7, 0, TAU); c.fill(); c.stroke(); }
    // frame cost: switch to lite mode if drawing averages over ~30 ms, or if whole frames (raster and compositing
    // included, which the draw timer cannot see) average over ~36 ms, i.e. under about 28 frames a second (a phone locked
    // to 30 frames a second stays just under that)
    const t1 = performance.now(), ms = t1 - t0;
    this.frames++;
    this.frameMs = this.frames < 10 ? ms : this.frameMs * 0.95 + ms * 0.05;
    const gap = this.lastT ? t1 - this.lastT : 0;
    this.lastT = t1;
    if (gap > 0 && gap < 250) this.gapMs = this.gapMs ? this.gapMs * 0.95 + gap * 0.05 : gap; // pauses and hidden tabs are skipped
    if (!this.lite && this.frames > 90 && (this.frameMs > 30 || this.gapMs > 36)) this.lite = true;
  }
  /** Smoothed time between drawn battle frames in ms (what the player sees), next to frameMs (draw cost only). */
  gapMs = 0;
  private lastT = 0;
  private lerpPos(v: BattleView, e: Enemy) { const pv = v.prev.get(e.id); return pv ? { x: pv.x + (e.x - pv.x) * v.alpha, y: pv.y + (e.y - pv.y) * v.alpha } : { x: e.x, y: e.y }; }

  private firstVisible(r: Route): number {
    const l = this.vx + (this.pad.l + 30) / this.scale, rr = this.vx + (this.w - this.pad.r - 30) / this.scale;
    const t = this.vy + (this.pad.t + 40) / this.scale, bb = this.vy + (this.h - this.pad.b - 30) / this.scale;
    const covered = (x: number, y: number) => { const sx = (x - this.vx) * this.scale, sy = (y - this.vy) * this.scale; return this.avoid.some((q) => sx > q.l - 24 && sx < q.r + 24 && sy > q.t - 30 && sy < q.b + 16); };
    for (let s = 0; s < r.len; s += 20) { const p = posAt(r, s); if (p.x > l && p.x < rr && p.y > t && p.y < bb && !covered(p.x, p.y)) return s; }
    return 0;
  }
  private stretch(c: Ctx, r: Route, from: number, to: number, col: string, alpha: number) {
    if (!r) return;
    c.globalAlpha = alpha; c.strokeStyle = col; c.lineWidth = 34; c.lineCap = 'round'; c.beginPath();
    for (let s = from * r.len; s <= to * r.len; s += 10) { const p = posAt(r, s); s === from * r.len ? c.moveTo(p.x, p.y) : c.lineTo(p.x, p.y); }
    c.stroke(); c.globalAlpha = 1;
  }
  /** Jazz Age streetcar crossings: rails across the road, a signal post and a timing dial (same clock the sim tests). */
  private crossPhase(b: Battle, cr: NonNullable<BuiltMap['crossings']>[number]) { const st = b.st; return st.phase === 'wave' ? (((st.waveT + cr.off) % cr.period) + cr.period) % cr.period : -1; }
  /** Direction the streetcar runs: across the road, or along it where the crossing is on the painted bridge (whose deck carries the rails). */
  private crossAxis(b: Battle, cr: NonNullable<BuiltMap['crossings']>[number]) { const r = b.routes[b.routeIndex(cr.route)]; const p = posAt(r, cr.at * r.len); return onDeck(cr.x, cr.y) ? p.a : p.a + Math.PI / 2; }
  private crossingGround(c: Ctx, b: Battle, cr: NonNullable<BuiltMap['crossings']>[number], now: number, calm: boolean) {
    const ax = this.crossAxis(b, cr), ux = Math.cos(ax), uy = Math.sin(ax), vx = -uy, vy = ux;
    c.lineCap = 'butt';
    if (!onDeck(cr.x, cr.y)) for (const off of [-5.5, 5.5]) {
      const x0 = cr.x + vx * off - ux * 44, y0 = cr.y + vy * off - uy * 44, x1 = cr.x + vx * off + ux * 44, y1 = cr.y + vy * off + uy * 44;
      c.strokeStyle = 'rgba(30,30,34,0.7)'; c.lineWidth = 3.4; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
      c.strokeStyle = '#d9dde2'; c.lineWidth = 1.4; c.stroke();
    }
    const ph = this.crossPhase(b, cr), on = ph >= 0 && ph < cr.dur;
    // a stop line on the near side, in the band where walkers wait
    c.strokeStyle = on ? 'rgba(240,80,60,0.85)' : 'rgba(245,240,225,0.6)'; c.lineWidth = 2.4; c.setLineDash([5, 4]);
    const deck = onDeck(cr.x, cr.y), w0 = deck ? -50 : -20; // the stop line sits before the car's path
    const lx = deck ? cr.x + ux * w0 : cr.x + vx * 20, ly = deck ? cr.y + uy * w0 : cr.y + vy * 20, px = deck ? vx : ux, py = deck ? vy : uy;
    c.beginPath(); c.moveTo(lx - px * 16, ly - py * 16); c.lineTo(lx + px * 16, ly + py * 16); c.stroke(); c.setLineDash([]);
    void now; void calm;
  }
  /**
   * Where the crossing's signal post stands: beside the road on whichever side no tower sprite covers. If towers cover
   * both sides, the post is sorted in front of the tower so walkers' wait is always readable.
   */
  private signalAt(b: Battle, cr: NonNullable<BuiltMap['crossings']>[number]): { x: number; py: number; y: number } {
    const ax = this.crossAxis(b, cr), deck = onDeck(cr.x, cr.y);
    const sides = deck ? [[-Math.sin(ax) * 26, Math.cos(ax) * 26], [Math.sin(ax) * 26, -Math.cos(ax) * 26]] : [[Math.cos(ax) * 30, Math.sin(ax) * 30], [-Math.cos(ax) * 30, -Math.sin(ax) * 30]];
    // a tower sprite (122 x 132, feet at y + 22) covers the post if the post's lamps fall inside it
    const cover = (x: number, y: number) => { let front = -1; for (const t of b.st.towers) if (Math.abs(x - t.x) < 56 && y - 36 < t.y + 22 && y > t.y - 104) front = Math.max(front, t.y + 1); return front; };
    let best: { x: number; py: number; y: number } | null = null;
    for (const [dx, dy] of sides) {
      const x = cr.x + dx, py = cr.y + dy + 6, f = cover(x, py);
      if (f < 0) return { x, py, y: py };
      if (!best || f < best.y) best = { x, py, y: Math.max(py, f) };
    }
    return best!;
  }
  /** The signal post: red lamps blink while the car passes, green otherwise, with a dial counting down to the next car. */
  private signal(c: Ctx, b: Battle, cr: NonNullable<BuiltMap['crossings']>[number], sx: number, sy: number, now: number, calm: boolean) {
    const ph = this.crossPhase(b, cr), on = ph >= 0 && ph < cr.dur;
    c.strokeStyle = OUT; c.lineWidth = 3.4; c.beginPath(); c.moveTo(sx, sy); c.lineTo(sx, sy - 30); c.stroke(); c.strokeStyle = '#2b2f36'; c.lineWidth = 1.8; c.stroke();
    c.fillStyle = '#2b2f36'; c.beginPath(); c.roundRect(sx - 7, sy - 36, 14, 8, 3); c.fill();
    const blink = on && (calm || Math.floor(now * 4) % 2 === 0);
    c.fillStyle = on ? (blink ? '#ff4a3a' : '#5a2a2a') : '#3a4a3a'; c.beginPath(); c.arc(sx - 3.4, sy - 32, 2.4, 0, TAU); c.fill();
    c.fillStyle = on ? (blink ? '#5a2a2a' : '#ff4a3a') : '#6fe07a'; c.beginPath(); c.arc(sx + 3.4, sy - 32, 2.4, 0, TAU); c.fill();
    if (!on) { // a small dial counting down to the next car
      const u = ph < 0 ? 0 : (ph - cr.dur) / (cr.period - cr.dur);
      c.strokeStyle = 'rgba(40,20,50,0.55)'; c.lineWidth = 3; c.beginPath(); c.arc(sx, sy - 44, 5, 0, TAU); c.stroke();
      if (ph >= 0) { c.strokeStyle = '#f6c12e'; c.lineWidth = 2.4; c.beginPath(); c.arc(sx, sy - 44, 5, -Math.PI / 2, -Math.PI / 2 + u * TAU); c.stroke(); }
    }
  }
  private streetcar(c: Ctx, b: Battle, cr: NonNullable<BuiltMap['crossings']>[number], now: number, calm: boolean) {
    const ph = this.crossPhase(b, cr), on = ph >= 0 && ph < cr.dur;
    if (!on) return;
    const ax = this.crossAxis(b, cr), ux = Math.cos(ax), uy = Math.sin(ax);
    const deck = onDeck(cr.x, cr.y);
    // the green streetcar rolling across along the rails
    const u = ph / cr.dur, along = deck ? -50 + u * 100 : -70 + u * 140;
    const x = cr.x + ux * along, y = cr.y + uy * along;
    const dir = ux >= 0 ? 1 : -1;
    c.save(); c.translate(x, y + 2); c.scale(dir, 1);
    c.fillStyle = 'rgba(30,20,40,0.28)'; c.beginPath(); c.ellipse(0, 2, 30, 5, 0, 0, TAU); c.fill();
    c.strokeStyle = OUT; c.lineWidth = 1.4; c.beginPath(); c.moveTo(4, -30); c.lineTo(-8, -44); c.stroke();
    c.fillStyle = '#3f8a5a'; c.beginPath(); c.roundRect(-28, -28, 56, 24, 5); c.fill(); c.stroke();
    c.fillStyle = '#f1e6c8'; c.fillRect(-27, -16, 54, 4); c.fillStyle = '#2c6040'; c.beginPath(); c.roundRect(-30, -31, 60, 5, 2.5); c.fill(); c.stroke();
    c.fillStyle = 'rgba(200,232,240,0.9)'; for (let k = 0; k < 5; k++) c.fillRect(-24 + k * 10, -25, 7, 7);
    c.fillStyle = '#ffe08a'; c.beginPath(); c.arc(27, -8, 2, 0, TAU); c.fill();
    for (const wx of [-16, 16]) { c.fillStyle = '#22252a'; c.beginPath(); c.arc(wx, -3, 3.6, 0, TAU); c.fill(); }
    c.restore();
  }
  /** Future roads: light pulses running along the lanes toward the gate. */
  private laneGlow(c: Ctx, b: Battle, now: number, calm: boolean) {
    if (calm) return;
    c.fillStyle = 'rgba(120,235,250,0.85)';
    for (const r of b.routes) for (let s = (now * 90) % 120; s < r.len; s += 120) {
      if (r.water.some(([a, q]) => s >= a && s <= q)) continue;
      const p = posAt(r, s);
      for (const off of [-12.5, 12.5]) { const x = p.x - Math.sin(p.a) * off, y = p.y + Math.cos(p.a) * off; c.beginPath(); c.ellipse(x, y, 4.5, 1.6, p.a, 0, TAU); c.fill(); }
    }
  }
  /** Zone towers: the patch of road they work on, drawn as the exact circle the sim tests. */
  private zone(c: Ctx, b: Battle, t: Tower, now: number, calm: boolean) {
    const d = TOWER[t.def];
    const s = b.stats(t);
    const R = s.radius || 60;
    const x = t.rx, y = t.ry;
    if (d.proj === 'tar') {
      c.fillStyle = 'rgba(35,28,30,0.55)'; c.beginPath(); c.arc(x, y, R, 0, TAU); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.10)'; c.beginPath(); c.ellipse(x - R * 0.3, y - R * 0.3, R * 0.4, R * 0.18, -0.3, 0, TAU); c.fill();
      if (!calm) for (let i = 0; i < 4; i++) { const u = (now * 0.6 + i * 0.25) % 1; const bx = x + Math.cos(i * 2.3) * R * 0.55, by = y + Math.sin(i * 1.9) * R * 0.45; c.strokeStyle = `rgba(90,80,80,${1 - u})`; c.lineWidth = 1.4; c.beginPath(); c.arc(bx, by, 2 + u * 4, 0, TAU); c.stroke(); }
    } else if (d.proj === 'net') {
      c.fillStyle = 'rgba(190,170,110,0.32)'; c.beginPath(); c.arc(x, y, R, 0, TAU); c.fill();
      c.save(); c.beginPath(); c.arc(x, y, R, 0, TAU); c.clip();
      c.strokeStyle = 'rgba(120,96,50,0.45)'; c.lineWidth = 1.2; c.beginPath();
      for (let k = -R; k <= R; k += 10) { c.moveTo(x + k - R, y - R); c.lineTo(x + k + R, y + R); c.moveTo(x + k + R, y - R); c.lineTo(x + k - R, y + R); }
      c.stroke(); c.restore();
    } else {
      c.fillStyle = 'rgba(90,60,40,0.30)'; c.beginPath(); c.arc(x, y, R, 0, TAU); c.fill();
      if (d.proj === 'thorns') this.thorns(c, x, y, R);
    }
    c.strokeStyle = 'rgba(255,245,220,0.35)'; c.lineWidth = 1.5; c.setLineDash([5, 7]); c.beginPath(); c.arc(x, y, R, 0, TAU); c.stroke(); c.setLineDash([]);
  }
  private thorns(c: Ctx, x: number, y: number, r: number) {
    c.lineCap = 'round';
    for (let i = 0; i < 16; i++) {
      const a = i * 2.4, d = (0.2 + ((i * 37) % 70) / 100) * r, px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
      c.strokeStyle = OUT; c.lineWidth = 3.2; c.beginPath(); c.moveTo(px - 6, py + 3); c.quadraticCurveTo(px, py - 8, px + 6, py + 3); c.stroke();
      c.strokeStyle = '#7a4a34'; c.lineWidth = 1.8; c.stroke();
      c.fillStyle = '#e8d6b0'; c.beginPath(); c.moveTo(px - 1, py - 4); c.lineTo(px + 1.5, py - 7.5); c.lineTo(px + 1.6, py - 3.6); c.fill();
    }
  }
  /** Entry chevrons and an incoming-count chip where each active route comes into view. */
  private entries(c: Ctx, b: Battle, now: number, calm: boolean) {
    const per = new Map<number, number>();
    for (const g of b.forecast(b.st.wave)) per.set(g.route, (per.get(g.route) || 0) + g.n);
    for (const [ri, n] of per) {
      const r = b.routes[ri];
      const s0 = this.firstVisible(r);
      for (let i = 0; i < 4; i++) {
        const s = 30 + ((calm ? i * 45 : now * 60 + i * 45) % 180);
        const p = posAt(r, Math.min(r.len * 0.35, s0 + s));
        c.save(); c.translate(p.x, p.y); c.rotate(p.a);
        c.globalAlpha = 0.95 - ((s - 30) / 180) * 0.7;
        c.fillStyle = '#fff3c4'; c.strokeStyle = '#5a2d4a'; c.lineWidth = 2.5; c.lineJoin = 'round';
        c.beginPath(); c.moveTo(-10, -11); c.lineTo(8, 0); c.lineTo(-10, 11); c.lineTo(-4, 0); c.closePath(); c.fill(); c.stroke();
        c.restore();
      }
      c.globalAlpha = 1;
      const p = posAt(r, s0 + 14);
      const pulse = calm ? 0 : (now * 1.2) % 1;
      c.strokeStyle = `rgba(194,55,47,${0.8 * (1 - pulse)})`; c.lineWidth = 3; c.beginPath(); c.arc(p.x, p.y, 16 + pulse * 18, 0, TAU); c.stroke();
      const label = '×' + n;
      c.font = '900 15px Nunito, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      const w = c.measureText(label).width + 14;
      c.fillStyle = '#4a2242'; c.beginPath(); c.roundRect(p.x - w / 2, p.y - 32, w, 20, 10); c.fill();
      c.strokeStyle = '#fff3c4'; c.lineWidth = 1.5; c.stroke();
      c.fillStyle = '#fff3c4'; c.fillText(label, p.x, p.y - 21.5);
      c.textBaseline = 'alphabetic';
    }
  }
  /** Reach ring and the stretch of road a tower would cover: the same circle and centre the sim tests. */
  private reach(c: Ctx, b: Battle, def: string, x: number, y: number, lvl: number, branch: number, col: string, now: number, t?: Tower) {
    const d = TOWER[def];
    const s = statsOf(def, lvl, branch);
    const cov = b.coverage(def, x, y, lvl, branch);
    const onRoad = d.kind === 'zone' || (d.kind === 'burst' && (s.pulse || s.uses !== undefined));
    let R = cov.range, cx = cov.cx, cy = cov.cy;
    if (t) { if (onRoad) { cx = t.rx; cy = t.ry; } else R = b.rangeOf(t); }
    else if (!onRoad) R = b.rangeOf({ def, lvl, branch, x, y } as unknown as Tower);
    R = Math.min(R, 900);
    c.fillStyle = col === '#ffffff' ? 'rgba(255,255,255,0.10)' : 'rgba(255,120,100,0.10)'; c.beginPath(); c.arc(cx, cy, R, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(40,20,50,0.35)'; c.lineWidth = 4.5; c.stroke();
    c.strokeStyle = col; c.lineWidth = 2.5; c.setLineDash([9, 7]); c.lineDashOffset = this.reducedNow ? 0 : -now * 12; c.stroke(); c.setLineDash([]); c.lineDashOffset = 0;
    c.strokeStyle = 'rgba(255,240,150,0.7)'; c.lineWidth = 12; c.lineCap = 'round';
    for (const sp of cov.spans) { const r = b.routes[sp.r]; c.beginPath(); for (let q = sp.a; q <= sp.b; q += 12) { const p = posAt(r, q); q === sp.a ? c.moveTo(p.x, p.y) : c.lineTo(p.x, p.y); } c.stroke(); }
    if (d.kind === 'support') for (const o of b.st.towers) if (TOWER[o.def].kind !== 'support' && Math.hypot(o.x - x, o.y - y) <= R) { c.strokeStyle = 'rgba(255,214,90,0.9)'; c.lineWidth = 3; c.setLineDash([6, 6]); c.beginPath(); c.moveTo(x, y - 20); c.lineTo(o.x, o.y - 20); c.stroke(); c.setLineDash([]); }
  }
  /** Era-styled build pads; they pulse while a card is picked and show whether it is affordable. */
  private pads(c: Ctx, b: Battle, v: BattleView, now: number, ghost: { type: string; sites?: string[] } | null) {
    const st = b.st, m = b.map;
    const openIds = new Set(st.sitesOpen);
    const k = this.scale * this.dpr;
    const spr = padSprite(m.era, k);
    const pw = spr.width / k, ph = spr.height / k;
    for (const s of [...m.sites, ...m.projectSites]) {
      const open = openIds.has(s.id), isGhost = !open && ghost && ghost.type === 'sites' && (ghost.sites || []).includes(s.id);
      if (!open && !isGhost) continue;
      if (b.towerAt(s.id)) continue;
      const active = !!(v.placing || v.moving) && open;
      const can = v.placing ? b.canPlace(v.placing, s.id) === 'ok' : true;
      const pulse = active && !this.reducedNow ? 0.5 + 0.5 * Math.sin(now * 5 + s.x * 0.05) : active ? 1 : 0;
      c.globalAlpha = isGhost ? 0.55 + 0.25 * Math.sin(now * 5) : active || !planningOrIdle(st.phase) ? 1 : 0.92;
      if (active) { // glow under the pad
        c.fillStyle = can ? `rgba(255,230,120,${0.25 + pulse * 0.25})` : 'rgba(230,80,60,0.22)';
        c.beginPath(); c.ellipse(s.x, s.y, 34 + pulse * 4, 19 + pulse * 2, 0, 0, TAU); c.fill();
      }
      c.drawImage(spr, s.x - pw / 2, s.y - ph / 2 + 1, pw, ph);
      if (active) {
        c.strokeStyle = can ? '#fff6c8' : '#ff8a7a'; c.lineWidth = 2.6; c.beginPath(); c.ellipse(s.x, s.y, 28, 14.5, 0, 0, TAU); c.stroke();
        if (!this.reducedNow && can) { c.strokeStyle = `rgba(255,255,255,${0.7 - pulse * 0.7})`; c.lineWidth = 2; c.beginPath(); c.ellipse(s.x, s.y, 28 + pulse * 12, 14.5 + pulse * 6, 0, 0, TAU); c.stroke(); }
        // plus sign or a lock-style bar when it costs too much
        c.lineCap = 'round'; c.strokeStyle = OUT; c.lineWidth = 5;
        if (can) { c.beginPath(); c.moveTo(s.x - 6, s.y); c.lineTo(s.x + 6, s.y); c.moveTo(s.x, s.y - 5); c.lineTo(s.x, s.y + 5); c.stroke(); c.strokeStyle = '#fff6c8'; c.lineWidth = 2.6; c.stroke(); }
        else { c.beginPath(); c.moveTo(s.x - 6, s.y); c.lineTo(s.x + 6, s.y); c.stroke(); c.strokeStyle = '#ff8a7a'; c.lineWidth = 2.6; c.stroke(); }
      }
      if (v.hoverSite === s.id && active) { c.fillStyle = 'rgba(255,255,255,0.35)'; c.beginPath(); c.ellipse(s.x, s.y, 27, 14, 0, 0, TAU); c.fill(); }
      c.globalAlpha = 1;
    }
  }
  private projectIcon(c: Ctx, type: string, x: number, y: number, now: number) {
    c.fillStyle = 'rgba(30,20,40,0.25)'; c.beginPath(); c.ellipse(x, y + 2, 26, 9, 0, 0, TAU); c.fill();
    c.fillStyle = '#f3ead8'; c.strokeStyle = '#5a2d4a'; c.lineWidth = 3;
    if (type === 'wall') { c.beginPath(); c.roundRect(x - 30, y - 34, 60, 34, 4); c.fill(); c.stroke(); for (let i = -1; i <= 1; i++) { c.fillRect(x + i * 20 - 7, y - 44, 14, 12); c.strokeRect(x + i * 20 - 7, y - 44, 14, 12); } }
    else if (type === 'supply') { c.beginPath(); c.roundRect(x - 24, y - 30, 48, 30, 5); c.fill(); c.stroke(); c.fillStyle = '#f08a24'; c.beginPath(); c.moveTo(x - 30, y - 30); c.lineTo(x, y - 52); c.lineTo(x + 30, y - 30); c.closePath(); c.fill(); c.stroke(); }
    else if (type === 'range') { c.fillRect(x - 4, y - 70, 8, 70); c.strokeRect(x - 4, y - 70, 8, 70); const g = c.createRadialGradient(x, y - 74, 2, x, y - 74, 26); g.addColorStop(0, 'rgba(255,220,120,0.95)'); g.addColorStop(1, 'rgba(255,220,120,0)'); c.fillStyle = g; c.fillRect(x - 26, y - 100, 52, 52); c.fillStyle = '#f6c12e'; c.beginPath(); c.arc(x, y - 74, 7 + Math.sin(now * 6) * 1.2, 0, TAU); c.fill(); c.stroke(); }
    else { c.beginPath(); c.moveTo(x, y - 34); c.lineTo(x + 20, y); c.lineTo(x - 20, y); c.closePath(); c.fill(); c.stroke(); c.fillStyle = '#5a2d4a'; c.fillRect(x - 2, y - 24, 4, 12); c.fillRect(x - 2, y - 9, 4, 4); }
  }

  // ── towers ─────────────────────────────────────────────────────────────────
  private towerVis(b: Battle, t: Tower, now: number, dt: number): TVis {
    let tv = this.tvis.get(t.id);
    const placedAt = this.placed.get(t.id);
    if (!tv) {
      tv = { def: t.def, lvl: t.lvl, branch: t.branch, x: t.x, y: t.y, aim: t.aim || Math.PI / 2, face: Math.cos(t.aim || 0) < 0 ? -1 : 1, flipT: -9, built: placedAt !== undefined && now - placedAt < 1 ? placedAt : -9, lvlAt: -9, seen: 0, muzzle: -9, dusted: false };
      this.tvis.set(t.id, tv);
    } else if (placedAt !== undefined && placedAt > tv.built && (tv.x !== t.x || tv.y !== t.y)) { tv.built = placedAt; tv.dusted = false; } // moved
    if (placedAt !== undefined && now - placedAt > 2) this.placed.delete(t.id);
    if (t.lvl !== tv.lvl || t.branch !== tv.branch) { if (t.lvl >= tv.lvl) tv.lvlAt = now; tv.lvl = t.lvl; tv.branch = t.branch; }
    tv.def = t.def; tv.x = t.x; tv.y = t.y; tv.seen = this.frameNo;
    // smooth aim: follow the sim's aim right after a shot, otherwise the leading enemy in reach
    const d = TOWER[t.def];
    if (AIMS.has(d.kind) || d.kind === 'burst') {
      let goal = t.aim;
      const since = (b.st.tick - t.shotAt) * DT;
      if (since > 0.5 && b.st.phase === 'wave') {
        const R = b.rangeOf(t), R2 = R * R; let best: Enemy | null = null, bs = -1;
        for (const e of b.st.enemies) { const dx = e.x - t.x, dy = e.y - t.y; if (dx * dx + dy * dy > R2 || !d.hits.includes(e.lane)) continue; const f = e.s / b.routes[e.r].len; if (f > bs) { bs = f; best = e; } }
        if (best) goal = Math.atan2(best.y - t.y, best.x - t.x);
      }
      const diff = angDiff(tv.aim, goal), step = TURN_RATE * dt;
      tv.aim += Math.abs(diff) <= step ? diff : Math.sign(diff) * step;
      const cx = Math.cos(tv.aim);
      if (AIMS.has(d.kind) && ((tv.face > 0 && cx < -0.3) || (tv.face < 0 && cx > 0.3))) { tv.face = -tv.face; tv.flipT = now; }
    }
    return tv;
  }
  private spriteBox(key: string) { const r = spriteRect(key); if (!r) return { w: 100, h: 110 }; const k = Math.min(122 / r.w, 132 / r.h); return { w: r.w * k, h: r.h * k }; }
  private hoverTower(b: Battle): number {
    if (!this.mouse) return 0;
    const p = this.mouse;
    for (const t of b.st.towers) { const bx = this.spriteBox(towerSprite(t.def, t.lvl, t.branch)); if (Math.abs(p.x - t.x) < bx.w * 0.4 && p.y < t.y + 22 && p.y > t.y + 22 - bx.h * 0.9) return t.id; }
    return 0;
  }
  /** A white silhouette of a sprite grown by a few pixels, baked once per sprite and zoom. */
  private outline(key: string, w: number, h: number): HTMLCanvasElement | null {
    const r = spriteRect(key); if (!r) return null;
    const im = image(r.sheet); if (!loaded(im)) return null;
    const k = this.scale * this.dpr;
    const ck = key + '|' + k.toFixed(3) + '|' + w.toFixed(1);
    let cv = this.outlines.get(ck);
    if (cv) return cv;
    const pw = Math.ceil(w * k), phh = Math.ceil(h * k), g = 4;
    const sil = document.createElement('canvas'); sil.width = pw + g * 2; sil.height = phh + g * 2;
    const s = sil.getContext('2d')!; s.drawImage(im, r.x, r.y, r.w, r.h, g, g, pw, phh); s.globalCompositeOperation = 'source-in'; s.fillStyle = '#ffffff'; s.fillRect(0, 0, sil.width, sil.height);
    cv = document.createElement('canvas'); cv.width = sil.width; cv.height = sil.height;
    const o = cv.getContext('2d')!;
    for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; o.drawImage(sil, Math.cos(a) * 3, Math.sin(a) * 3); }
    if (this.outlines.size > 60) this.outlines.clear();
    this.outlines.set(ck, cv);
    return cv;
  }
  private tower(c: Ctx, b: Battle, t: Tower, tv: TVis, v: BattleView, now: number, hover: boolean) {
    const st = b.st;
    const d = TOWER[t.def];
    const calm = this.reducedNow;
    const selected = v.selected === t.id;
    const key = towerSprite(t.def, t.lvl, t.branch);
    const box = this.spriteBox(key);
    const trim = ERA_COLOR[d.era].trim;
    // animation terms
    const bu = (now - tv.built) / 0.55;
    const drop = bu < 1 && !calm ? -(1 - bounce(Math.max(0, bu))) * 70 : 0;
    if (bu >= 0.36 && bu < 1 && !tv.dusted && !calm) { tv.dusted = true; this.parts.dust(t.x, t.y + 10, 12, 34, 'rgba(214,190,150,0.95)', 60); this.parts.debris(t.x, t.y + 8, 6, '#8a6a45', 70); }
    const pu = (now - tv.lvlAt) / 0.6;
    const pop = pu < 1 && pu >= 0 && !calm ? Math.sin(pu * Math.PI) * (1 - pu) * 0.22 : 0;
    const since = (st.tick - t.shotAt) * DT;
    const kick = since >= 0 && since < 0.2 && st.phase === 'wave' ? 1 - since / 0.2 : 0;
    let wind = 0;
    if ((d.kind === 'shot' || d.kind === 'burst' || d.kind === 'line') && st.phase === 'wave' && t.cd > 0 && t.cd < 0.25 && since > 0.25) wind = 1 - t.cd / 0.25;
    const lvlS = (t.lvl >= 1 ? 1.08 : 1) * (1 + pop);
    const breathe = calm || d.kind === 'support' ? 0 : Math.sin(now * 2.2 + t.id * 1.3) * 0.006;
    const sx = lvlS * (1 + kick * 0.05 - wind * 0.03), sy = lvlS * (1 - kick * 0.07 + wind * 0.04 + breathe);
    const fl = (now - tv.flipT) / 0.18;
    const faceX = AIMS.has(d.kind) ? (fl < 1 && !calm ? tv.face * Math.max(0.15, Math.abs(Math.cos(fl * Math.PI / 2 + Math.PI / 2)) ) * (fl < 0.5 ? -1 : 1) : tv.face) : 1;
    const recoilX = kick && !calm ? -Math.cos(tv.aim) * kick * 3 : 0;
    // ground: era plinth, contact shadow, upgrade rings and aura
    if (d.kind !== 'zone') { const k = this.scale * this.dpr, spr = padSprite(d.era, k * 1.3), pw = spr.width / k, ph = spr.height / k; c.drawImage(spr, t.x - pw / 2, t.y + 10 - ph / 2, pw, ph); }
    c.fillStyle = 'rgba(30,20,40,0.30)'; c.beginPath(); c.ellipse(t.x, t.y + 8, 42 * lvlS, 14 * lvlS, 0, 0, TAU); c.fill();
    if (t.lvl >= 2) {
      const col = BRANCH[Math.max(0, t.branch)];
      const g = c.createRadialGradient(t.x, t.y - 30, 6, t.x, t.y - 30, 82);
      const a = calm ? 0.34 : 0.3 + 0.1 * Math.sin(now * 2.4 + t.id);
      g.addColorStop(0, hexA(col, a)); g.addColorStop(1, hexA(col, 0));
      c.fillStyle = g; c.fillRect(t.x - 84, t.y - 114, 168, 156);
      if (!calm && !this.lite && this.frameNo % 9 === t.id % 9) this.parts.add(PK.Ember, t.x + (this.parts.rnd() - 0.5) * 70, t.y + 4 + (this.parts.rnd() - 0.5) * 16, { vz: 26 + this.parts.rnd() * 14, life: 1.1, size: 2, col, drag: 0.3 });
    }
    this.towerRings(c, t, trim, now, calm, false);
    if (selected || hover || (v.linkFor && d.kind !== 'support' && this.linkable(b, v, t))) {
      const col = selected ? '#ffffff' : v.linkFor ? '#ffd65a' : 'rgba(255,255,255,0.75)';
      c.strokeStyle = col; c.lineWidth = 3.5; c.beginPath(); c.ellipse(t.x, t.y + 7, 50 + (calm ? 0 : Math.sin(now * 5) * 2), 19, 0, 0, TAU); c.stroke();
    }
    // sprite (with outline glow when selected or hovered)
    c.save();
    c.translate(t.x + recoilX, t.y + 22 + drop);
    c.scale(sx * faceX, sy);
    if (bu < 1 && !calm) c.globalAlpha = Math.min(1, 0.3 + bu * 2);
    if (selected || hover) {
      const o = this.outline(key, box.w, box.h);
      if (o) { const k = this.scale * this.dpr; c.globalAlpha = selected ? 0.95 : 0.6; c.drawImage(o, -box.w / 2 - 4 / k, -box.h - 4 / k, o.width / k, o.height / k); c.globalAlpha = 1; }
    }
    const ok = drawSprite(c, key, 0, 0, 122, 132);
    if (!ok) { c.fillStyle = '#8a6a4a'; c.beginPath(); c.roundRect(-30, -92, 60, 86, 8); c.fill(); }
    if (t.dim) { c.globalAlpha = 0.45; c.fillStyle = '#140e28'; c.beginPath(); c.ellipse(0, -box.h * 0.45, box.w * 0.45, box.h * 0.5, 0, 0, TAU); c.fill(); c.globalAlpha = 1; }
    c.restore();
    c.globalAlpha = 1;
    this.towerRings(c, t, trim, now, calm, true);
    const top = t.y + 22 + drop - box.h * sy;
    // level 1: era banner and a golden finial; level 2: branch emblem
    if (t.lvl >= 1) this.bunting(c, t.x, t.y + 22 + drop - box.h * sy * 0.42, box.w * 0.4 * lvlS, trim, now, t.id, calm);
    if (t.lvl >= 2) this.emblem(c, t.x, top - 10, BRANCH[Math.max(0, t.branch)], t.branch, now, calm);
    else if (t.lvl >= 1) { c.fillStyle = '#f6d36a'; c.strokeStyle = OUT; c.lineWidth = 1.6; star(c, t.x, top - 6, 5.5, 2.4); c.fill(); c.stroke(); }
    // pennant in the player's trim colour
    if (d.kind !== 'zone') { const px = t.x + box.w * 0.36 * lvlS, py = t.y - 70 * lvlS + drop; const fw = calm ? 0 : Math.sin(now * 6 + t.id) * 2.5; c.strokeStyle = '#4a3222'; c.lineWidth = 2; c.beginPath(); c.moveTo(px, py + 26); c.lineTo(px, py); c.stroke(); c.fillStyle = v.trim; c.strokeStyle = OUT; c.lineWidth = 1.2; c.beginPath(); c.moveTo(px, py); c.quadraticCurveTo(px + 9, py + 2 + fw, px + 18, py + 1 - fw); c.lineTo(px + 18, py + 9 - fw); c.quadraticCurveTo(px + 9, py + 11 + fw, px, py + 10); c.closePath(); c.fill(); c.stroke(); }
    // idle life: smoke from kilns and engines, a glow on tech towers
    if (!calm && !this.lite) this.idle(c, t, d.material, d.proj, now, top);
    // muzzle flash
    const mf = (now - tv.muzzle) / 0.11;
    if (mf >= 0 && mf < 1 && !calm && AIMS.has(d.kind)) {
      const m = this.muzzle(tv), r = (d.proj === 'ball' || d.proj === 'shell' ? 13 : d.proj === 'musket' ? 9 : 6) * (1 - mf * 0.4) * (t.lvl >= 2 ? 1.3 : 1);
      if (!NO_FLASH.has(d.proj)) {
        c.fillStyle = `rgba(255,236,160,${1 - mf})`; star(c, m.x, m.y, r, r * 0.45, tv.aim); c.fill();
        c.fillStyle = `rgba(255,255,255,${1 - mf})`; c.beginPath(); c.arc(m.x, m.y, r * 0.35, 0, TAU); c.fill();
      } else { c.strokeStyle = `rgba(255,255,255,${0.8 * (1 - mf)})`; c.lineWidth = 2; c.beginPath(); c.arc(m.x, m.y, 5 + mf * 8, tv.aim - 0.8, tv.aim + 0.8); c.stroke(); }
    }
    // level pips
    for (let i = 0; i < t.lvl; i++) { const px = t.x - 8 + i * 16, py = t.y + 20; c.fillStyle = i === 1 ? BRANCH[Math.max(0, t.branch)] : '#f6c12e'; c.strokeStyle = '#5a2d4a'; c.lineWidth = 2; c.beginPath(); c.moveTo(px, py - 7); c.lineTo(px + 6, py); c.lineTo(px, py + 7); c.lineTo(px - 6, py); c.closePath(); c.fill(); c.stroke(); c.fillStyle = 'rgba(255,255,255,0.5)'; c.beginPath(); c.moveTo(px, py - 5); c.lineTo(px + 3, py - 1); c.lineTo(px, py); c.closePath(); c.fill(); }
    if (t.boostT > 0 || t.bonus > 0) { c.strokeStyle = `rgba(255,214,90,${0.6 + 0.4 * Math.sin(now * 10)})`; c.lineWidth = 3; c.beginPath(); c.arc(t.x, t.y - 40, 40, 0, TAU); c.stroke(); }
    if (st.phase === 'plan' && b.canMove(t) && d.id === 'railcart') { c.fillStyle = '#34b7c9'; c.beginPath(); c.arc(t.x - 34, t.y - 70, 7, 0, TAU); c.fill(); }
    // respawning crews
    for (const g of t.guards) if (!g.on) { const u = 1 - Math.max(0, g.down) / (b.stats(t).cd || 6); c.strokeStyle = 'rgba(40,20,50,0.5)'; c.lineWidth = 6; c.beginPath(); c.arc(g.x, g.y - 12, 9, 0, TAU); c.stroke(); c.strokeStyle = 'rgba(255,255,255,0.95)'; c.lineWidth = 4; c.beginPath(); c.arc(g.x, g.y - 12, 9, -1.57, -1.57 + u * TAU); c.stroke(); }
  }
  /** Upgrade rings round the base: the back half is drawn before the sprite and the front half after it. */
  private towerRings(c: Ctx, t: Tower, trim: string, now: number, calm: boolean, front: boolean) {
    const a0 = front ? 0 : Math.PI, a1 = front ? Math.PI : TAU;
    if (t.lvl >= 1) {
      const glow = calm ? 0.6 : 0.5 + 0.25 * Math.sin(now * 3 + t.id);
      c.lineCap = 'butt';
      c.strokeStyle = hexA(trim, glow * 0.55); c.lineWidth = 7; c.beginPath(); c.ellipse(t.x, t.y + 9, 50, 18, 0, a0, a1); c.stroke();
      c.strokeStyle = '#f6d36a'; c.lineWidth = 2.2; c.stroke();
    }
    if (t.lvl >= 2) {
      c.strokeStyle = BRANCH[Math.max(0, t.branch)]; c.lineWidth = 3.4; c.setLineDash([10, 6]); c.lineDashOffset = calm ? 0 : -now * 14;
      c.beginPath(); c.ellipse(t.x, t.y + 9, 57, 21, 0, a0, a1); c.stroke(); c.setLineDash([]); c.lineDashOffset = 0;
    }
    c.lineCap = 'round';
  }
  private linkable(b: Battle, v: BattleView, t: Tower) { const s = b.tower(v.linkFor); return !!s && Math.hypot(t.x - s.x, t.y - s.y) <= b.rangeOf(s); }
  /** Level 1 trim: a garland of small flags in the era colour draped across the sprite. */
  private bunting(c: Ctx, x: number, y: number, hw: number, col: string, now: number, id: number, calm: boolean) {
    const sag = 7, sw = calm ? 0 : Math.sin(now * 2.6 + id) * 0.8;
    const at = (u: number) => ({ x: x - hw + u * hw * 2, y: y + Math.sin(u * Math.PI) * sag });
    c.strokeStyle = OUT; c.lineWidth = 1.2; c.beginPath(); c.moveTo(x - hw, y); c.quadraticCurveTo(x, y + sag * 2, x + hw, y); c.stroke();
    const n = 7;
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n, p = at(u);
      c.fillStyle = i % 2 ? '#f6d36a' : col;
      c.beginPath(); c.moveTo(p.x - 3.4, p.y); c.lineTo(p.x + 3.4, p.y); c.lineTo(p.x + sw, p.y + 7.5); c.closePath(); c.fill(); c.lineWidth = 0.9; c.stroke();
    }
    for (const u of [0, 1]) { const p = at(u); c.fillStyle = '#f6d36a'; c.beginPath(); c.arc(p.x, p.y, 2.2, 0, TAU); c.fill(); c.lineWidth = 1; c.stroke(); }
  }
  private emblem(c: Ctx, x: number, y: number, col: string, branch: number, now: number, calm: boolean) {
    const bob = calm ? 0 : Math.sin(now * 2.2) * 1.5;
    y += bob;
    c.fillStyle = hexA(col, 0.35); c.beginPath(); c.arc(x, y, 14, 0, TAU); c.fill();
    c.fillStyle = col; c.strokeStyle = OUT; c.lineWidth = 2;
    c.beginPath(); c.moveTo(x - 9, y - 9); c.lineTo(x + 9, y - 9); c.lineTo(x + 9, y + 1); c.quadraticCurveTo(x + 8, y + 8, x, y + 11); c.quadraticCurveTo(x - 8, y + 8, x - 9, y + 1); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#fff6d8';
    if (branch === 0) { star(c, x, y, 5.5, 2.4); c.fill(); }
    else { c.beginPath(); c.moveTo(x, y - 6); c.lineTo(x + 4.5, y); c.lineTo(x, y + 6); c.lineTo(x - 4.5, y); c.closePath(); c.fill(); }
  }
  private idle(c: Ctx, t: Tower, mat: string, proj: string, now: number, top: number) {
    if (proj === 'workshop' || proj === 'press' || proj === 'shell' || t.def === 'crewhouse' || t.def === 'trainshed') {
      if (this.frameNo % 14 === t.id % 14) this.parts.smoke(t.x - 10 + (t.id % 3) * 8, t.y, t.y - top - 8, 'rgba(236,232,226,0.6)', 4.5, 1.8);
    }
    if (t.def === 'longhouse' || t.def === 'printhouse') {
      if (this.frameNo % 16 === t.id % 16) this.parts.smoke(t.x + (t.def === 'longhouse' ? 6 : 18), t.y, t.y - top - 4, 'rgba(236,232,226,0.55)', 4.5, 1.8);
    }
    if (t.def === 'beacon') { // the fire basket on top flickers and throws the odd ember
      const f = 0.5 + 0.3 * Math.sin(now * 13 + t.id) + 0.2 * Math.sin(now * 29);
      const g = c.createRadialGradient(t.x, top + 14, 2, t.x, top + 14, 30); g.addColorStop(0, `rgba(255,190,80,${0.45 * f})`); g.addColorStop(1, 'rgba(255,150,40,0)');
      c.fillStyle = g; c.fillRect(t.x - 30, top - 16, 60, 60);
      if (this.frameNo % 7 === t.id % 7) this.parts.add(PK.Ember, t.x + (this.parts.rnd() - 0.5) * 14, t.y, { z: t.y - top - 12, vz: 34, vx: (this.parts.rnd() - 0.5) * 16, life: 0.9, size: 1.8, col: '#ffb040', drag: 0.5 });
    }
    if (t.def === 'sunmirror' && Math.sin(now * 1.3 + t.id) > 0.92) { c.fillStyle = 'rgba(255,252,230,0.9)'; star(c, t.x - 6, top + 30, 6, 1.8, now); c.fill(); }
    if (mat === 'tech') { const a = 0.35 + 0.25 * Math.sin(now * 3 + t.id); c.fillStyle = `rgba(110,230,245,${a})`; c.beginPath(); c.arc(t.x, top + 16, 4 + Math.sin(now * 3 + t.id) * 1.2, 0, TAU); c.fill(); }
  }
  private ghostDraw(c: Ctx, g: Ghost, now: number) {
    const u = (now - g.t0) / 0.6; if (u >= 1) return;
    c.save(); c.beginPath(); c.rect(g.x - 90, g.y - 200, 180, 222); c.clip();
    c.globalAlpha = 1 - u;
    c.translate(g.x, g.y + 22 + ease(u) * 60); c.scale(g.face * (1 - u * 0.1), 1 - u * 0.2);
    drawSprite(c, g.key, 0, 0, 122, 132);
    c.restore(); c.globalAlpha = 1;
  }

  // ── enemies ────────────────────────────────────────────────────────────────
  private enemyVis(e: Enemy, x: number, y: number, now: number, dt: number, running: boolean): EVis {
    let ev = this.evis.get(e.id);
    if (!ev) {
      const fresh = running && now - this.viewAt > 0.5;
      ev = { ph: (e.id * 0.37) % 1, lx: x, ly: y, face: Math.cos(e.a) < 0 ? -1 : 1, fx: Math.cos(e.a), flipT: -9, lean: 0, la: e.a, born: fresh ? now : -9, trail: e.hp / e.max, hpAt: -9, lastHp: e.hp, hitAt: -9, lastHitT: e.hitT, seen: 0, x, y, role: e.role, variant: e.id % 3, boat: e.lane === 'water' };
      this.evis.set(e.id, ev);
    }
    const d = Math.hypot(x - ev.lx, y - ev.ly);
    const fs = this.figK * 1.05;
    if (d < 60) ev.ph += d / (strideOf(e.role) * fs);
    ev.lx = x; ev.ly = y; ev.x = x; ev.y = y; ev.seen = this.frameNo; ev.boat = e.lane === 'water';
    // facing with hysteresis so near-vertical roads do not flicker
    ev.fx += (Math.cos(e.a) - ev.fx) * Math.min(1, dt * 8);
    if ((ev.face > 0 && ev.fx < -0.25) || (ev.face < 0 && ev.fx > 0.25)) { ev.face = -ev.face; ev.flipT = now; }
    // lean into turns
    const omega = dt > 0 ? angDiff(ev.la, e.a) / dt : 0; ev.la = e.a;
    const want = Math.max(-0.22, Math.min(0.22, omega * 0.06)) * ev.face;
    ev.lean += (want - ev.lean) * Math.min(1, dt * 6);
    // hits: flash on discrete hits, not on continuous damage
    if (e.hitT !== ev.lastHitT) { if (e.hitT - ev.lastHitT > 4) ev.hitAt = now; ev.lastHitT = e.hitT; }
    // health bar drain
    const f = Math.max(0, e.hp / e.max);
    if (e.hp < ev.lastHp) ev.hpAt = now;
    ev.lastHp = e.hp;
    if (now - ev.hpAt > 0.3) ev.trail += (f - ev.trail) * Math.min(1, dt * 5);
    if (ev.trail < f) ev.trail = f;
    return ev;
  }
  private drawBaked(c: Ctx, role: Role, ev: { variant: number; boat: boolean }, frame: number, pose: number, flash: boolean, fs: number) {
    const alt = role === 'boss' && this.bossAlt;
    const bk = this.figs.get(role, ev.variant, frame, pose, ev.boat, flash, alt);
    c.scale(fs, fs);
    if (bk) { const k = this.figs.scale; c.drawImage(bk.cv, -bk.ox / k, -bk.oy / k, bk.w / k, bk.h / k); }
    else paintFigure(c, { role, era: this.era, variant: ev.variant, ph: frame / FRAMES, moving: pose === POSE_WALK, boat: ev.boat, dazed: pose === POSE_DAZED, alt });
  }
  private enemy(c: Ctx, e: Enemy, ev: EVis, x: number, y: number, tick: number, now: number, fs: number) {
    const calm = this.reducedNow;
    const moving = e.stun <= 0 && !e.held && e.paused <= 0 && e.push <= 0;
    const rs = ROLE_SCALE[e.role] || 1;
    const water = e.lane === 'water';
    const spawnA = Math.min(1, (now - ev.born) / 0.4);
    let yy = y;
    if (e.lane === 'elev') { c.fillStyle = 'rgba(30,20,40,0.2)'; c.beginPath(); c.ellipse(x, y + 14, 12 * rs, 4, 0, 0, TAU); c.fill(); yy -= 6; }
    // ground marks: shadow, slow ring, boat wake
    if (water) {
      if (!calm) {
        const bx = x - ev.face * 18 * fs * rs;
        c.strokeStyle = 'rgba(255,255,255,0.65)'; c.lineWidth = 1.6; c.lineCap = 'round';
        for (let i = 0; i < 3; i++) { const u = ((now * 1.6 + i / 3 + e.id * 0.1) % 1); const wx = bx - ev.face * u * 22, sp = 3 + u * 9; c.globalAlpha = (1 - u) * 0.8; c.beginPath(); c.moveTo(wx, yy + 2 - sp); c.quadraticCurveTo(wx + ev.face * 4, yy + 2, wx, yy + 2 + sp); c.stroke(); }
        c.globalAlpha = 1;
      }
    } else { c.fillStyle = 'rgba(30,20,40,0.28)'; c.beginPath(); c.ellipse(x, yy + 1, (e.role === 'boss' ? 40 : 9) * rs * fs, (e.role === 'boss' ? 9 : 3.3) * rs * fs, 0, 0, TAU); c.fill(); }
    if (e.slowT > 0 && e.slowF < 1) { c.strokeStyle = 'rgba(110,180,240,0.9)'; c.fillStyle = 'rgba(80,150,220,0.25)'; c.lineWidth = 2; c.beginPath(); c.ellipse(x, yy + 1, 13 * rs * fs, 5 * rs * fs, 0, 0, TAU); c.fill(); c.stroke(); }
    // body
    const hit = now - ev.hitAt;
    const flash = hit < 0.09 && tick - e.hitT < 6;
    const sq = hit < 0.2 && !calm ? 1 - hit / 0.2 : 0;
    const pose = e.stun > 0 ? POSE_DAZED : moving ? POSE_WALK : POSE_IDLE;
    const frame = pose === POSE_WALK ? Math.floor(((ev.ph % 1) + 1) % 1 * FRAMES) % FRAMES : 0;
    const fl = (now - ev.flipT) / 0.14;
    const turn = fl < 1 && !calm ? Math.max(0.2, Math.abs(Math.cos(fl * Math.PI))) : 1;
    const bob = water && !calm ? Math.sin(now * 2.4 + e.id) * 1.4 : 0;
    const roll = water && !calm ? Math.sin(now * 1.9 + e.id * 0.7) * 0.06 : 0;
    const wob = e.stun > 0 && !calm ? Math.sin(now * 9 + e.id) * 0.08 : 0;
    c.save();
    c.translate(x - ev.face * sq * 2.5, yy + bob - (1 - spawnA) * 6);
    c.rotate((calm ? 0 : ev.lean) + roll + wob);
    c.scale(ev.face * turn * (1 + sq * 0.12), 1 - sq * 0.1);
    if (spawnA < 1) c.globalAlpha = spawnA;
    this.drawBaked(c, e.role, ev, frame, pose, flash, fs);
    c.restore();
    c.globalAlpha = 1;
    // status overlays
    // some bosses are taller than the rest: the float's sun mask, the airship's balloon, the dragon ship's sail
    const topU = e.role === 'boss' && this.bossAlt ? (this.era === 'renaissance' ? 104 : 98) * rs : e.role === 'boss' && this.era === 'norse' ? 90 * rs : figureTop(e.role);
    const top = yy - topU * fs - (water ? 5 * fs : 0);
    const mid = (yy + top) / 2;
    if (e.burnT > 0) {
      for (let i = 0; i < 3; i++) {
        const fh = (calm ? 7 : 7 + Math.sin(now * 16 + e.id + i * 2) * 3) * rs, fx = x + (i - 1) * 4 * rs, fy = mid + 6 + (i === 1 ? -4 : 0);
        c.fillStyle = 'rgba(255,120,30,0.9)'; c.beginPath(); c.moveTo(fx - 3.5, fy); c.quadraticCurveTo(fx - 1, fy - fh * 1.3, fx + 0.5, fy - fh * 1.7); c.quadraticCurveTo(fx + 1.5, fy - fh, fx + 3.5, fy); c.fill();
        c.fillStyle = 'rgba(255,220,90,0.95)'; c.beginPath(); c.moveTo(fx - 1.6, fy); c.quadraticCurveTo(fx, fy - fh * 0.9, fx + 1.6, fy); c.fill();
      }
      if (!calm && !this.lite && this.frameNo % 6 === e.id % 6) this.parts.add(PK.Ember, x, mid, { z: 10, vz: 30, vx: (this.parts.rnd() - 0.5) * 20, life: 0.6, size: 1.6, col: '#ffb040', drag: 1 });
    }
    if (e.mark > 0) {
      const a = calm ? 0 : now * 2;
      c.strokeStyle = OUT; c.lineWidth = 4; c.beginPath(); c.arc(x, mid, 14 * rs, 0, TAU); c.stroke();
      c.strokeStyle = '#ffe14a'; c.lineWidth = 2.2; c.beginPath(); c.arc(x, mid, 14 * rs, 0, TAU); c.stroke();
      c.beginPath(); for (let i = 0; i < 4; i++) { const q = a + i * Math.PI / 2; c.moveTo(x + Math.cos(q) * 10 * rs, mid + Math.sin(q) * 10 * rs); c.lineTo(x + Math.cos(q) * 19 * rs, mid + Math.sin(q) * 19 * rs); } c.stroke();
    }
    if (e.stun > 0) for (let i = 0; i < 3; i++) { const a = (calm ? 0 : now * 6) + i * 2.1; c.fillStyle = '#fff3a0'; c.strokeStyle = OUT; c.lineWidth = 1; star(c, x + Math.cos(a) * 9 * rs, top - 3 + Math.sin(a) * 3, 3.2, 1.4); c.fill(); c.stroke(); }
    // health bar: only when damaged, with a drain trail
    const f = Math.max(0, e.hp / e.max);
    if (f < 1) {
      const w = (e.role === 'boss' ? 56 : e.role === 'heavy' ? 30 : 22) * Math.min(1.25, fs);
      const by = top - 8;
      c.fillStyle = 'rgba(40,20,50,0.8)'; c.beginPath(); c.roundRect(x - w / 2 - 1.5, by - 1.5, w + 3, 7, 3.5); c.fill();
      if (ev.trail > f) { c.fillStyle = '#fff1c4'; c.beginPath(); c.roundRect(x - w / 2, by, w * ev.trail, 4, 2); c.fill(); }
      c.fillStyle = e.role === 'boss' ? '#e0483c' : f > 0.5 ? '#7ed957' : f > 0.25 ? '#f6c12e' : '#f0643c';
      c.beginPath(); c.roundRect(x - w / 2, by, Math.max(2, w * f), 4, 2); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.35)'; c.fillRect(x - w / 2 + 1, by + 0.5, Math.max(0, w * f - 2), 1.2);
    }
    if (e.form) { c.fillStyle = '#f3ead8'; c.strokeStyle = OUT; c.lineWidth = 1.2; c.beginPath(); c.moveTo(x, top - 17); c.lineTo(x + 5, top - 11); c.lineTo(x - 5, top - 11); c.closePath(); c.fill(); c.stroke(); }
  }
  private corpse(c: Ctx, k: Corpse, now: number, fs: number) {
    const u = (now - k.t0) / 0.75; if (u >= 1) return;
    const fall = ease(Math.min(1, u / 0.45));
    c.save();
    c.translate(k.x, k.y);
    c.globalAlpha = 1 - Math.max(0, (u - 0.4) / 0.6);
    if (k.role === 'boss') { c.translate(0, fall * 6); c.scale(k.face, 1 - fall * 0.25); }
    else { c.rotate(-k.face * fall * 1.35); c.scale(k.face, 1); }
    this.drawBaked(c, k.role, k, 0, POSE_DAZED, u < 0.08, fs);
    c.restore(); c.globalAlpha = 1;
    if (u > 0.3 && u < 0.32 + 0.02 && !this.reducedNow) this.parts.dust(k.x - k.face * 12, k.y, 3, 4, 'rgba(245,236,214,0.7)', 20);
  }

  // ── projectiles and beams ─────────────────────────────────────────────────
  private shots(c: Ctx, b: Battle, v: BattleView, now: number) {
    const lag = (1 - v.alpha) * DT;
    for (const sh of b.st.shots) {
      if (sh.k === 'signal') continue;
      const u = Math.max(0, Math.min(1, (sh.t - lag) / sh.dur));
      const src = b.tower(sh.from);
      const lvl = src ? src.lvl : 0, br = src ? src.branch : -1;
      const big = lvl >= 2 ? 1.3 : lvl >= 1 ? 1.12 : 1;
      if (sh.k === 'horn') { // klaxon blast: sound rings rolling out over the exact circle that will be hit
        const R = src ? (b.stats(src).radius || 90) : 90;
        c.strokeStyle = `rgba(255,214,90,${0.25 + u * 0.55})`; c.lineWidth = 2; c.setLineDash([6, 5]); c.beginPath(); c.arc(sh.tx, sh.ty, R, 0, TAU); c.stroke(); c.setLineDash([]);
        for (let k = 0; k < 3; k++) { const q = (u + k / 3) % 1; c.strokeStyle = `rgba(255,236,160,${0.8 * (1 - q)})`; c.lineWidth = 3 * (1 - q) + 1; c.beginPath(); c.arc(sh.tx, sh.ty, R * q, 0, TAU); c.stroke(); }
        continue;
      }
      if (sh.k === 'press' || sh.k === 'pulse') { // area warnings: the exact circle that will be hit
        const R = src ? (b.stats(src).radius || 50) : 50;
        c.strokeStyle = sh.k === 'pulse' ? `rgba(110,230,245,${0.3 + u * 0.6})` : `rgba(255,255,255,${0.3 + u * 0.6})`; c.lineWidth = 2;
        c.beginPath(); c.arc(sh.tx, sh.ty, R, 0, TAU); c.stroke();
        c.fillStyle = sh.k === 'pulse' ? `rgba(110,230,245,${0.12 * u})` : `rgba(255,255,255,${0.14 * u})`; c.beginPath(); c.arc(sh.tx, sh.ty, R * u, 0, TAU); c.fill();
        continue;
      }
      const pos = (q: number) => {
        if (sh.k === 'rock') return { x: sh.tx, y: sh.ty - (1 - q) * 130 };
        if (sh.k === 'sandbag') return { x: sh.tx, y: sh.ty - (1 - q * q) * 170 };
        return { x: sh.x + (sh.tx - sh.x) * q, y: sh.y + (sh.ty - sh.y) * q - Math.sin(q * Math.PI) * (ARC[sh.k] ?? 0) };
      };
      const p = pos(u), pb = pos(Math.max(0, u - 0.04));
      const ang = Math.atan2(p.y - pb.y, p.x - pb.x) || Math.atan2(sh.ty - sh.y, sh.tx - sh.x);
      if (sh.k === 'sandbag') { // the airship drifting over the drop point
        const bx = sh.tx - 40 + u * 80, by = sh.ty - 186;
        c.fillStyle = '#d9dde2'; c.strokeStyle = OUT; c.lineWidth = 1.4; c.beginPath(); c.ellipse(bx, by, 22, 8, 0, 0, TAU); c.fill(); c.stroke();
        c.fillStyle = '#c2372f'; c.fillRect(bx - 22, by - 1, 44, 2); c.fillStyle = '#3f5a4a'; c.fillRect(bx - 6, by + 7, 12, 4);
      }
      if (sh.k === 'rock' || sh.k === 'boulder' || sh.k === 'pot' || sh.k === 'sandbag' || sh.k === 'rocket') { // landing shadow
        const tx = sh.tx, ty = sh.ty; c.fillStyle = 'rgba(30,20,40,0.28)'; c.beginPath(); c.ellipse(tx, ty, (14 * u + 4) * big, (6 * u + 2) * big, 0, 0, TAU); c.fill();
      }
      if (lvl >= 2 && !this.reducedNow) { const col = BRANCH[Math.max(0, br)]; c.fillStyle = hexA(col, 0.35); c.beginPath(); c.arc(p.x, p.y, 9 * big, 0, TAU); c.fill(); }
      // trail
      if (!this.reducedNow && u > 0.02) {
        const tc = sh.k === 'pot' || sh.k === 'firearrow' ? 'rgba(255,170,60,' : sh.k === 'rocket' ? 'rgba(255,214,110,' : sh.k === 'water' ? 'rgba(150,205,250,' : sh.k === 'ball' || sh.k === 'boulder' || sh.k === 'rock' || sh.k === 'stone' ? 'rgba(235,228,215,' : sh.k === 'musket' || sh.k === 'shell' ? 'rgba(255,236,170,' : 'rgba(255,255,255,';
        c.lineCap = 'round';
        for (let i = 1; i <= 4; i++) { const qa = pos(Math.max(0, u - i * 0.035)), qb = pos(Math.max(0, u - (i - 1) * 0.035)); c.strokeStyle = tc + (0.5 * (1 - i / 5)) + ')'; c.lineWidth = (sh.k === 'ball' || sh.k === 'boulder' ? 5 : 2.6) * big * (1 - i / 6); c.beginPath(); c.moveTo(qa.x, qa.y); c.lineTo(qb.x, qb.y); c.stroke(); }
      }
      const x = p.x, y = p.y;
      switch (sh.k) {
        case 'arrow': case 'javelin': {
          const L = (sh.k === 'arrow' ? 13 : 18) * big;
          c.save(); c.translate(x, y); c.rotate(ang);
          c.strokeStyle = OUT; c.lineWidth = sh.k === 'arrow' ? 3.4 : 4.4; c.lineCap = 'round'; c.beginPath(); c.moveTo(-L, 0); c.lineTo(0, 0); c.stroke();
          c.strokeStyle = sh.k === 'arrow' ? '#f3ead8' : '#d9c9a8'; c.lineWidth = sh.k === 'arrow' ? 1.8 : 2.6; c.stroke();
          c.fillStyle = '#c9ced6'; c.beginPath(); c.moveTo(4, 0); c.lineTo(-1, -2.6); c.lineTo(-1, 2.6); c.closePath(); c.fill(); c.strokeStyle = OUT; c.lineWidth = 1; c.stroke();
          c.fillStyle = sh.k === 'arrow' ? '#c2372f' : '#8a6a45'; c.beginPath(); c.moveTo(-L, 0); c.lineTo(-L - 3, -3); c.lineTo(-L + 3, 0); c.lineTo(-L - 3, 3); c.closePath(); c.fill();
          c.restore();
          break;
        }
        case 'axe': { // a spinning hand axe
          const rot = this.reducedNow ? 0.6 : now * 18 + sh.from;
          c.save(); c.translate(x, y); c.rotate(rot); c.scale(big, big);
          c.strokeStyle = OUT; c.lineWidth = 3.6; c.lineCap = 'round'; c.beginPath(); c.moveTo(-7, 0); c.lineTo(6, 0); c.stroke(); c.strokeStyle = '#a87a48'; c.lineWidth = 2; c.stroke();
          c.fillStyle = '#d9dde2'; c.beginPath(); c.moveTo(3, -1); c.quadraticCurveTo(4, -7, 9, -6.5); c.lineTo(8.5, 1.5); c.closePath(); c.fill(); c.strokeStyle = OUT; c.lineWidth = 1.2; c.stroke();
          c.restore();
          break;
        }
        case 'firearrow': case 'bolt': {
          const L = (sh.k === 'bolt' ? 9 : 13) * big;
          c.save(); c.translate(x, y); c.rotate(ang);
          c.strokeStyle = OUT; c.lineWidth = sh.k === 'bolt' ? 4.4 : 3.4; c.lineCap = 'round'; c.beginPath(); c.moveTo(-L, 0); c.lineTo(0, 0); c.stroke();
          c.strokeStyle = sh.k === 'bolt' ? '#8a6a45' : '#f3ead8'; c.lineWidth = sh.k === 'bolt' ? 2.6 : 1.8; c.stroke();
          c.fillStyle = '#c9ced6'; c.beginPath(); c.moveTo(4.5, 0); c.lineTo(-1, -3); c.lineTo(-1, 3); c.closePath(); c.fill(); c.strokeStyle = OUT; c.lineWidth = 1; c.stroke();
          if (sh.k === 'bolt') { c.fillStyle = '#2f5fd0'; poly4(c, -L, -3, -L + 4, 0, -L, 3); c.fill(); }
          else { const fl = this.reducedNow ? 0 : Math.sin(now * 30 + sh.from) * 1.4; c.fillStyle = 'rgba(255,140,40,0.95)'; c.beginPath(); c.ellipse(1, 0, 5 + fl, 3.2, 0, 0, TAU); c.fill(); c.fillStyle = '#fff1a0'; c.beginPath(); c.arc(1.5, 0, 1.5, 0, TAU); c.fill(); }
          c.restore();
          break;
        }
        case 'water': { // a hose jet: a curving stream from the nozzle to the drop front
          c.lineCap = 'round';
          const q0 = Math.max(0, u - 0.4);
          c.beginPath(); for (let k = 0; k <= 6; k++) { const q = pos(q0 + (u - q0) * (k / 6)); k ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y); }
          c.strokeStyle = 'rgba(70,140,220,0.55)'; c.lineWidth = 6 * big; c.stroke();
          c.strokeStyle = 'rgba(200,235,255,0.95)'; c.lineWidth = 2.4 * big; c.stroke();
          c.fillStyle = '#e8f6ff'; c.beginPath(); c.arc(x, y, 3 * big, 0, TAU); c.fill();
          break;
        }
        case 'rocket': { // a paper rocket on a stick, fizzing sparks behind
          c.save(); c.translate(x, y); c.rotate(ang); c.scale(big, big);
          c.strokeStyle = '#8a6a45'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(-6, 0); c.lineTo(-16, 0); c.stroke();
          c.fillStyle = sh.from % 2 ? '#c2372f' : '#2f5fd0'; c.strokeStyle = OUT; c.lineWidth = 1.2; c.beginPath(); c.roundRect(-6, -2.6, 10, 5.2, 1.2); c.fill(); c.stroke();
          c.fillStyle = '#f3ead8'; c.fillRect(-3, -2.6, 2, 5.2);
          c.fillStyle = '#e6c25a'; c.beginPath(); c.moveTo(4, -2.6); c.lineTo(8, 0); c.lineTo(4, 2.6); c.closePath(); c.fill(); c.stroke();
          c.restore();
          if (!this.reducedNow && !this.lite && this.frameNo % 2 === 0) this.parts.add(PK.Ember, x - Math.cos(ang) * 8, y - Math.sin(ang) * 8 + 10, { z: 10, vz: -10, vx: -Math.cos(ang) * 30, life: 0.35, size: 1.8, col: BLOOM[(this.frameNo >> 1) % BLOOM.length], drag: 1 });
          break;
        }
        case 'sandbag': {
          c.save(); c.translate(x, y); c.scale(big, big);
          c.fillStyle = '#c9a86a'; c.strokeStyle = OUT; c.lineWidth = 1.3; c.beginPath(); c.moveTo(-5, -4); c.quadraticCurveTo(-7, 6, 0, 6); c.quadraticCurveTo(7, 6, 5, -4); c.closePath(); c.fill(); c.stroke();
          c.fillStyle = '#8a6a45'; c.fillRect(-2.5, -6, 5, 2.4); c.fillStyle = 'rgba(80,50,30,0.5)'; c.fillRect(-3, 0, 6, 1.2);
          c.restore();
          break;
        }
        case 'musket': case 'shell': {
          const L = (sh.k === 'shell' ? 24 : 20) * big;
          c.strokeStyle = 'rgba(255,200,90,0.5)'; c.lineWidth = (sh.k === 'shell' ? 7 : 5) * big; c.lineCap = 'round'; c.beginPath(); c.moveTo(x - Math.cos(ang) * L, y - Math.sin(ang) * L); c.lineTo(x, y); c.stroke();
          c.strokeStyle = 'rgba(255,248,210,0.98)'; c.lineWidth = (sh.k === 'shell' ? 3.4 : 2.2) * big; c.stroke();
          if (sh.k === 'shell') { c.fillStyle = '#ff9a3a'; c.beginPath(); c.arc(x, y, 3.4 * big, 0, TAU); c.fill(); }
          break;
        }
        case 'net': {
          const r = (7 + u * 5) * big, rot = this.reducedNow ? 0 : now * 8;
          c.save(); c.translate(x, y); c.rotate(rot);
          c.strokeStyle = OUT; c.lineWidth = 2.8; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.stroke();
          c.strokeStyle = '#efe6cf'; c.lineWidth = 1.4; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.moveTo(-r, 0); c.lineTo(r, 0); c.moveTo(0, -r); c.lineTo(0, r); c.moveTo(-r * 0.7, -r * 0.7); c.lineTo(r * 0.7, r * 0.7); c.stroke();
          c.restore();
          break;
        }
        case 'pot': {
          const r = 6 * big;
          c.fillStyle = '#c0623a'; c.strokeStyle = OUT; c.lineWidth = 1.5; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); c.stroke();
          c.fillStyle = '#8a3f22'; c.fillRect(x - r * 0.7, y - r * 0.2, r * 1.4, r * 0.4);
          const fl = this.reducedNow ? 0 : Math.sin(now * 20) * 1.2;
          c.fillStyle = '#ffb040'; c.beginPath(); c.moveTo(x - 3, y - r + 1); c.quadraticCurveTo(x, y - r - 9 - fl, x + 3, y - r + 1); c.fill();
          c.fillStyle = '#fff1a0'; c.beginPath(); c.arc(x, y - r - 1, 1.6, 0, TAU); c.fill();
          break;
        }
        default: {
          const r = (sh.k === 'boulder' ? 9.5 : sh.k === 'rock' ? 11 : sh.k === 'ball' ? 5.5 : 4) * big;
          const col = sh.k === 'ball' ? '#2b2b30' : sh.k === 'stone' ? '#9a948c' : '#8f8a84';
          c.fillStyle = col; c.strokeStyle = OUT; c.lineWidth = 1.5; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); c.stroke();
          c.fillStyle = 'rgba(30,10,40,0.25)'; c.beginPath(); c.arc(x + r * 0.25, y + r * 0.25, r * 0.75, 0, TAU); c.fill();
          c.fillStyle = 'rgba(255,255,255,0.45)'; c.beginPath(); c.arc(x - r * 0.35, y - r * 0.35, r * 0.3, 0, TAU); c.fill();
          if (sh.k === 'boulder' || sh.k === 'rock') { const a = this.reducedNow ? 0 : now * 9; c.strokeStyle = 'rgba(60,50,40,0.6)'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6); c.lineTo(x + Math.cos(a + 2) * r * 0.4, y + Math.sin(a + 2) * r * 0.4); c.stroke(); }
        }
      }
    }
  }
  private beamsDraw(c: Ctx, b: Battle, now: number) {
    for (const [id, bm] of this.beams) {
      if (now - bm.at > 0.09) { this.beams.delete(id); continue; }
      const laser = bm.s === 'laser';
      const sun = bm.s === 'sunbeam';
      const tw = b.st.towers.find((q) => q.x === bm.x && q.y === bm.y);
      const tv = tw ? this.tvis.get(tw.id) : undefined;
      const sx = tv ? this.muzzle(tv).x : bm.x, sy = tv ? this.muzzle(tv).y - 20 : bm.y - 66;
      const flick = this.reducedNow ? 0 : Math.sin(now * 60) * 0.8;
      if (sun) { // focused sunlight: a warm golden shaft that thickens as it ramps, a glint on the mirror
        const tx = bm.a, ty = bm.b - 14, ang = Math.atan2(ty - sy, tx - sx), L = Math.hypot(tx - sx, ty - sy);
        c.save(); c.translate(sx, sy); c.rotate(ang);
        const g = c.createLinearGradient(0, 0, L, 0); g.addColorStop(0, 'rgba(255,246,200,0.75)'); g.addColorStop(1, 'rgba(255,214,90,0.55)');
        const wv = 4 + bm.n * 8 + flick;
        c.fillStyle = g; c.beginPath(); c.moveTo(0, -wv * 0.8); c.lineTo(L, -wv * 0.35); c.lineTo(L, wv * 0.35); c.lineTo(0, wv * 0.8); c.closePath(); c.fill();
        c.strokeStyle = 'rgba(255,255,240,0.95)'; c.lineWidth = 1.4 + bm.n * 1.6; c.beginPath(); c.moveTo(0, 0); c.lineTo(L, 0); c.stroke();
        c.restore();
        c.fillStyle = 'rgba(255,240,170,0.5)'; c.beginPath(); c.ellipse(tx, ty + 12, 12 + bm.n * 10, 6 + bm.n * 4, 0, 0, TAU); c.fill();
        c.fillStyle = '#fffbe6'; star(c, sx, sy, 7 + flick * 2, 2.4, now * 2); c.fill();
        if (!this.reducedNow && !this.lite && this.frameNo % 4 === 0) this.parts.sparks(tx, ty + 14, 14, 1, '#fff1a0', 60);
      } else if (laser) {
        c.lineCap = 'round';
        c.strokeStyle = `rgba(255,${110 - bm.n * 60},60,0.35)`; c.lineWidth = 9 + bm.n * 9 + flick; c.beginPath(); c.moveTo(sx, sy); c.lineTo(bm.a, bm.b - 14); c.stroke();
        c.strokeStyle = `rgba(255,${120 - bm.n * 60},60,0.95)`; c.lineWidth = 3 + bm.n * 4; c.stroke();
        c.strokeStyle = 'rgba(255,255,255,0.95)'; c.lineWidth = 1.5; c.stroke();
        c.fillStyle = 'rgba(255,220,180,0.9)'; c.beginPath(); c.arc(bm.a, bm.b - 14, 4 + bm.n * 4 + flick, 0, TAU); c.fill();
        if (!this.reducedNow && !this.lite && this.frameNo % 3 === 0) this.parts.sparks(bm.a, bm.b, 14, 1, '#ffd0a0', 80);
      } else { // spotlight cone
        const ang = Math.atan2(bm.b - sy, bm.a - sx), L = Math.hypot(bm.a - sx, bm.b - sy);
        c.save(); c.translate(sx, sy); c.rotate(ang);
        const g = c.createLinearGradient(0, 0, L, 0); g.addColorStop(0, 'rgba(255,248,200,0.6)'); g.addColorStop(1, 'rgba(255,248,200,0.15)');
        c.fillStyle = g; c.beginPath(); c.moveTo(0, -3); c.lineTo(L, -16); c.lineTo(L, 16); c.lineTo(0, 3); c.closePath(); c.fill();
        c.restore();
        c.fillStyle = 'rgba(255,244,190,0.35)'; c.beginPath(); c.ellipse(bm.a, bm.b, 22, 11, 0, 0, TAU); c.fill();
      }
    }
  }

  // ── gate health ────────────────────────────────────────────────────────────
  private gateChip(c: Ctx, b: Battle, now: number, calm: boolean) {
    const st = b.st, g = b.map.gate;
    if (this.gateHealth < 0) this.gateHealth = st.health;
    this.gateHealth += (st.health - this.gateHealth) * 0.15;
    const hit = now - this.gateHit;
    const shk = hit < 0.45 && !calm ? Math.sin(hit * 50) * 3 * (1 - hit / 0.45) : 0;
    const w = 76;
    const x = Math.min(g.x - 20, this.vx + (this.w - this.pad.r) / this.scale - w / 2 - 8) + shk, y = Math.max(g.y - 96, this.vy + this.pad.t / this.scale + 20);
    const f = Math.max(0, Math.min(1, st.health / Math.max(1, st.healthMax))), fs = Math.max(0, Math.min(1, this.gateHealth / Math.max(1, st.healthMax)));
    const red = hit < 0.6;
    c.fillStyle = red ? '#7a1f2a' : '#4a2242'; c.strokeStyle = '#fff3c4'; c.lineWidth = 2;
    c.beginPath(); c.roundRect(x - w / 2, y - 13, w, 26, 13); c.fill(); c.stroke();
    // little gate icon
    c.fillStyle = '#e0483c'; c.strokeStyle = OUT; c.lineWidth = 1.5; c.beginPath(); c.moveTo(x - w / 2 + 8, y + 7); c.lineTo(x - w / 2 + 8, y - 3); c.arc(x - w / 2 + 14, y - 3, 6, Math.PI, 0); c.lineTo(x - w / 2 + 20, y + 7); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#fff3c4'; c.fillRect(x - w / 2 + 13.2, y - 2, 1.6, 9);
    // bar
    const bx = x - w / 2 + 25, bw = w - 31;
    c.fillStyle = 'rgba(0,0,0,0.35)'; c.beginPath(); c.roundRect(bx, y - 4, bw, 8, 4); c.fill();
    if (fs > f) { c.fillStyle = '#fff1c4'; c.beginPath(); c.roundRect(bx, y - 4, bw * fs, 8, 4); c.fill(); }
    c.fillStyle = f > 0.5 ? '#7ed957' : f > 0.25 ? '#f6c12e' : '#f0643c'; c.beginPath(); c.roundRect(bx, y - 4, Math.max(3, bw * f), 8, 4); c.fill();
    c.font = '900 11px Nunito, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineWidth = 3; c.strokeStyle = 'rgba(40,20,50,0.9)';
    c.strokeText(String(st.health), bx + bw / 2, y + 0.5); c.fillStyle = '#ffffff'; c.fillText(String(st.health), bx + bw / 2, y + 0.5);
    c.textBaseline = 'alphabetic';
  }

  private effects(c: Ctx, dt: number, now: number, reduced: boolean) {
    for (const f of this.fx) {
      f.t += dt;
      const u = Math.min(1, f.t / f.dur), inv = 1 - u;
      switch (f.type) {
        case 'hit': c.fillStyle = `rgba(255,255,255,${inv * 0.9})`; c.beginPath(); c.arc(f.x, f.y - 14, 3 + u * 6, 0, TAU); c.fill(); break;
        case 'burst': { const r = (f.a || 50) * (0.4 + 0.6 * ease(u)); const col = f.s === 'rocket' ? ['255,90,90', '255,211,106', '126,224,255', '181,138,217'][Math.floor(f.x + f.y) & 3] : f.s === 'horn' ? '255,214,90' : f.s === 'water' ? '150,205,250' : f.s === 'pot' ? '255,150,50' : f.s === 'pulse' ? '90,220,240' : f.s === 'press' ? '235,235,235' : f.s === 'ball' || f.s === 'shell' ? '255,190,90' : '230,205,160'; c.strokeStyle = `rgba(${col},${inv})`; c.lineWidth = 5 * inv + 1; c.beginPath(); c.arc(f.x, f.y, r, 0, TAU); c.stroke(); if (u < 0.3 && (f.s === 'ball' || f.s === 'shell' || f.s === 'pot')) { c.fillStyle = `rgba(255,236,170,${1 - u / 0.3})`; c.beginPath(); c.arc(f.x, f.y - 6, (f.a || 50) * 0.35, 0, TAU); c.fill(); } break; }
        case 'gatehit': { c.strokeStyle = `rgba(230,60,50,${inv})`; c.lineWidth = 5; c.beginPath(); c.arc(f.x, f.y - 20, 12 + u * 40, 0, TAU); c.stroke(); const label = '-' + (f.n || 1); c.font = '900 20px Nunito, sans-serif'; c.textAlign = 'center'; c.lineWidth = 5; c.strokeStyle = `rgba(74,20,30,${inv})`; c.fillStyle = `rgba(255,120,100,${Math.min(1, inv * 2)})`; c.strokeText(label, f.x, f.y - 40 - u * 30); c.fillText(label, f.x, f.y - 40 - u * 30); break; }
        case 'place': case 'sell': case 'undo': c.strokeStyle = `rgba(245,236,214,${inv})`; c.lineWidth = 4; c.beginPath(); c.ellipse(f.x, f.y + 6, 30 + u * 34, 12 + u * 14, 0, 0, TAU); c.stroke(); break;
        case 'upgrade': case 'final': case 'boost': {
          const col = f.c || (f.type === 'final' ? '#ffc85a' : '#ffe25a');
          c.strokeStyle = hexA(col, inv); c.lineWidth = 4 * inv + 1; c.beginPath(); c.ellipse(f.x, f.y + 6, 30 + u * 40, 11 + u * 15, 0, 0, TAU); c.stroke();
          if (!reduced && f.type !== 'boost') { // rising light rays
            for (let i = 0; i < (f.type === 'final' ? 7 : 4); i++) { const ox = (i - (f.type === 'final' ? 3 : 1.5)) * 13, h = 40 + ((i * 37) % 30); c.strokeStyle = hexA(col, inv * 0.7); c.lineWidth = 4; c.beginPath(); c.moveTo(f.x + ox, f.y - 10 - u * 30); c.lineTo(f.x + ox, f.y - 10 - u * 30 - h * inv); c.stroke(); }
          }
          if (reduced || f.type === 'boost') { c.strokeStyle = hexA(col, inv); c.lineWidth = 3; c.beginPath(); c.arc(f.x, f.y - 40, 40, 0, TAU); c.stroke(); }
          break;
        }
        case 'line': {
          const rail = f.s === 'railshot';
          c.lineCap = 'round';
          if (rail) { c.strokeStyle = `rgba(80,210,255,${inv * 0.4})`; c.lineWidth = 16 * inv + 2; c.beginPath(); c.moveTo(f.x, f.y); c.lineTo(f.a!, f.b!); c.stroke(); }
          c.strokeStyle = rail ? `rgba(160,240,255,${inv})` : `rgba(240,230,200,${inv})`; c.lineWidth = rail ? 6 * inv + 1 : 3; c.beginPath(); c.moveTo(f.x, f.y); c.lineTo(f.a!, f.b!); c.stroke();
          if (rail) { c.strokeStyle = `rgba(255,255,255,${inv})`; c.lineWidth = 1.5; c.stroke(); }
          break;
        }
        case 'stun': case 'snare': case 'block': c.strokeStyle = `rgba(255,243,160,${inv})`; c.lineWidth = 2.5; c.beginPath(); c.arc(f.x, f.y - 14, 8 + u * 10, 0, TAU); c.stroke(); break;
        case 'detour': c.strokeStyle = `rgba(52,183,201,${inv})`; c.lineWidth = 6 * inv + 1; c.beginPath(); c.arc(f.x, f.y, (f.a || 100) * u, 0, TAU); c.stroke(); break;
        case 'mark': c.strokeStyle = `rgba(255,225,74,${inv})`; c.lineWidth = 3; c.beginPath(); c.arc(f.x, f.y - 16, 26 - u * 12, 0, TAU); c.stroke(); break;
        case 'runner': { const x = f.x + (f.a! - f.x) * u, y = f.y + (f.b! - f.y) * u; c.fillStyle = '#f6c12e'; c.strokeStyle = OUT; c.lineWidth = 1.5; c.beginPath(); c.arc(x, y - 30 - Math.sin(u * 3.14) * 30, 6, 0, TAU); c.fill(); c.stroke(); break; }
        case 'boss_call': case 'boss_split': c.strokeStyle = `rgba(194,55,47,${inv})`; c.lineWidth = 5; c.beginPath(); c.arc(f.x, f.y - 30, 20 + u * 90, 0, TAU); c.stroke(); break;
        case 'guard_down': c.fillStyle = `rgba(245,236,214,${inv})`; c.beginPath(); c.arc(f.x, f.y - 10 - u * 14, 8 * inv + 2, 0, TAU); c.fill(); break;
        case 'text': c.font = '900 22px Nunito, sans-serif'; c.textAlign = 'center'; c.lineWidth = 5; c.strokeStyle = `rgba(74,34,66,${inv})`; c.fillStyle = `rgba(255,236,150,${Math.min(1, inv * 2)})`; c.strokeText(f.s!, f.x, f.y - 40 - u * 34); c.fillText(f.s!, f.x, f.y - 40 - u * 34); break;
      }
    }
    this.fx = this.fx.filter((f) => f.t < f.dur);
  }
}

function planningOrIdle(phase: string) { return phase === 'plan'; }
const hexCache = new Map<string, string>();
/** '#rrggbb' + alpha → rgba() string. */
function hexA(hex: string, a: number): string {
  let base = hexCache.get(hex);
  if (!base) { const n = parseInt(hex.slice(1), 16); base = `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`; hexCache.set(hex, base); }
  return `rgba(${base},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}
function star(c: Ctx, x: number, y: number, r: number, ri: number, rot = -Math.PI / 2) {
  c.beginPath();
  for (let i = 0; i < 10; i++) { const a = rot + (i * Math.PI) / 5, rr = i % 2 ? ri : r; c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  c.closePath();
}
void shade;
