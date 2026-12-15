// Canvas renderer for the valley and battles. Reads simulation state; never changes it.
// Visual-only state (walk phases, facing, turret aim, build/sell animations, particles) lives here,
// keyed by entity id, and is driven by wall-clock time and sim events.
import type { EraId, Role } from '../types';
import { BOSS_AURA, ERAS, ERA_COLOR, GUARD_AURA } from '../data/eras';
import { BuiltMap, Route, WORLD_H, WORLD_W, posAt } from '../data/maps';
import { TOWER, statsOf } from '../data/towers';
import type { Battle, Enemy, SimEvent, Tower } from '../sim/battle';
import { DT } from '../sim/battle';
import { bgPath, drawSprite, image, loaded, spriteRect, towerSprite } from './assets';
import { EnemyLook, OUT, ROLE_SCALE, drawEnemySprite, drawFigure, drawPatrol, enemyLook, figureTop, paintFigure, shade, strideOf } from './figures';
import { RIG_FRAMES } from './rig';
import { Baked, FRAMES, FigCache, POSE_DAZED, POSE_IDLE, POSE_WALK, TINT_FIRE, TINT_FROST, TINT_HASTE, TINT_NONE, TINT_SHIELD, TINT_WHITE } from './figcache';
import { BOSS_PLAIN_NAME, eraRoleName, t as txt, towerName } from '../strings';
import { audio } from '../audio';
import { CAP_LITE, CAP_NORMAL, PK, Particles, beamSprite, drawHalo, drawRim, glowSprite, rimSprite, sparkle } from './fx';
import { Ambient, onDeck, padSprite, paintLandmark, paintLight, paintRoads, roadStyleFor } from './scenery';
import { paintBuilding } from './buildings';
import { applySkin, towerTierLook } from './skins';
import { drawSkinSprite } from './skinart';

type Ctx = CanvasRenderingContext2D;
const TAU = Math.PI * 2;
export interface Cam { x: number; y: number; w: number; h: number }
export interface BattleView {
  battle: Battle; selected: number; placing: string; hoverSite: string; linkFor: number; moving: number; previewProject: number;
  alpha: number; skins?: Record<string, string>; trim: string; crew: string; contrast: boolean; reduced: boolean; prev: Map<number, { x: number; y: number }>; hint: string;
}
export interface ValleyProp { key: string; x: number; y: number; w: number; h: number; glow?: boolean; bob?: boolean }
/** A Valley Builder building (render/buildings.ts). `at` = frame-clock seconds when it was built, to play the build animation. */
export interface ValleyPlot { plot: string; lvl: number; x: number; y: number; at?: number; scale?: number }
export interface ValleyView { era: EraId; props: ValleyProp[]; villagers: number; decor: string[]; reduced: boolean; trim: string; plots?: ValleyPlot[] }
interface Fx { type: string; x: number; y: number; t: number; dur: number; a?: number; b?: number; s?: string; n?: number; c?: string; slot?: number }
/** An enemy health bar, queued while enemies draw and painted in one pass above every sprite. */
interface Bar { x: number; by: number; w: number; h: number; f: number; trail: number; a: number }

const ARC: Record<string, number> = { stone: 26, ball: 34, shell: 10, net: 30, rock: 0, pot: 46, boulder: 90, axe: 18, firearrow: 22, bolt: 6, water: 30, rocket: 120, sandbag: 0, thorn: 14, tar: 50, bomb: 70, zap: 0, press: 40, pulse: 0, signal: 110 };
/** Firework bloom colours (Renaissance rockets). */
const BLOOM = ['#ff5a5a', '#ffd36a', '#7ee0ff', '#b58ad9', '#8be07a'];
/** Shots that leave without a muzzle flash (thrown, loosed or sprayed). */
const NO_FLASH = new Set(['arrow', 'stone', 'javelin', 'net', 'axe', 'firearrow', 'bolt', 'water']);
const BRANCH = ['#34b7c9', '#f08a24'];
const BRANCH_RGB = ['52,183,201', '240,138,36'];
/** Towers that never fire in the sim (traps, blockers, patrols) still throw visual-only missiles at enemies in reach. */
const AMBIENT: Record<string, string> = { thorns: 'thorn', reedtrap: 'net', tarpit: 'tar', canal: 'javelin', longship: 'axe', shieldwall: 'javelin', shieldring: 'axe', gatehouse: 'arrow', pikesquare: 'javelin', flag: 'stone', chaingate: 'bolt', crewhouse: 'musket', radio: 'zap', hangar: 'bomb', patrolcar: 'musket', drone: 'zap' };
/** Area hits heavy enough for a tiny camera shake. */
/** Shots whose muzzle flash also throws a soft glow. */
const BIG_FLASH = new Set(['ball', 'shell', 'musket', 'rocket', 'rail', 'railshot', 'laser']);
const BIG_HIT = new Set(['ball', 'shell', 'boulder', 'rock', 'rocket', 'pot', 'sandbag', 'press']);
/** Tower kinds whose crews turn to face their target. */
const AIMS = new Set(['shot', 'line', 'beam']);
/** Small missiles that fly as a spread at upgraded tiers. */
const VOLLEY = new Set(['arrow', 'javelin', 'bolt', 'firearrow', 'axe', 'musket', 'stone', 'thorn', 'zap']);
const TURN_RATE = 7; // rad/s, smooth turret turning (TD brief 5.2)
const ease = (u: number) => 1 - (1 - u) * (1 - u) * (1 - u);
/** Seconds of a tower's build animation before the tower itself drops in (the plot is marked out and scaffolded first). */
const BUILD_LEAD = 0.1;
function bounce(u: number) { const n = 7.5625, d = 2.75; if (u < 1 / d) return n * u * u; if (u < 2 / d) return n * (u -= 1.5 / d) * u + 0.75; if (u < 2.5 / d) return n * (u -= 2.25 / d) * u + 0.9375; return n * (u -= 2.625 / d) * u + 0.984375; }
function poly4(c: Ctx, ax: number, ay: number, bx: number, by: number, cx: number, cy: number) { c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.lineTo(cx, cy); c.closePath(); }
function angDiff(a: number, b: number) { let d = b - a; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return d; }

interface EVis { ph: number; lx: number; ly: number; face: number; fx: number; flipT: number; lean: number; la: number; born: number; trail: number; hpAt: number; lastHp: number; hitAt: number; lastHitT: number; seen: number; x: number; y: number; role: Role; variant: number; boat: boolean; look: EnemyLook | null; buff: number }
interface TVis { def: string; lvl: number; branch: number; x: number; y: number; aim: number; face: number; flipT: number; built: number; lvlAt: number; seen: number; muzzle: number; dusted: boolean; shone: boolean }
interface Corpse { role: Role; variant: number; boat: boolean; face: number; x: number; y: number; t0: number; frame: number; look: EnemyLook | null }
/** Scratch pose of a painted enemy (reused every call). */
interface Pose { dx: number; dy: number; rot: number; sx: number; sy: number; pop: number; fade: number; turn: number; sq: number; lift: number; flash: number }
interface Ghost { key: string; x: number; y: number; t0: number; face: number; sold: boolean; mat: string; puffed?: boolean }
/** A coin thrown out of a sold tower: it bursts up in the world, then flies to the supplies counter on screen. */
interface Flyer { x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number; hx: number; hy: number; home: number; spin: number }
/** Money moved by a purchase or a sale, resolved against the battle on the next frame (the sim event carries no amount). */
interface Money { type: string; x: number; y: number; id: number; fx?: Fx }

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
  /** Whether the last defeated enemy was a boat (the defeat sound adds a splash). */
  lastKillBoat = false;
  private pz: Pose = { dx: 0, dy: 0, rot: 0, sx: 1, sy: 1, pop: 1, fade: 1, turn: 1, sq: 0, lift: 0, flash: 0 };
  private tvis = new Map<number, TVis>();
  private corpses: Corpse[] = [];
  private ghosts: Ghost[] = [];
  private placed = new Map<number, number>();
  /** When each build spot was last tapped (seconds on the world clock): drives the press, ripple and sparkle on the pad. */
  private padTaps = new Map<string, number>();
  private frameNo = 0;
  private gateHit = -9;
  private gateHealth = -1;
  private viewAt = 0;
  private mouse: { x: number; y: number } | null = null;
  private outlines = new Map<string, HTMLCanvasElement>();
  private now = 0;
  /** The map's boss is the era's alternative finale vehicle (carnival float, airship). */
  private bossAlt = false;
  // ── juice: camera shake, screen overlays, money labels and flying coins (all visual only) ──
  private shakeAmp = 0; private shakeEnd = 0; private shakeDur = 1;
  private shakeX = 0; private shakeY = 0;
  private money: Money[] = [];
  private lastSup = -1;
  private flyers: Flyer[] = [];
  private coinSfxAt = -9;
  private bossAt = -9; private waveAt = -9; private gateFlashAt = -9; private bigHitAt = -9;
  private vign = new Map<string, HTMLCanvasElement>();
  /** Many enemies on the field: the purely decorative muzzle glows and trail particles are skipped to keep frames short. */
  private busy = false;
  private bars: Bar[] = [];
  /** The boss on the field this frame (health, drain trail, fade-in), for the screen-space boss bar. */
  private bossHud: { f: number; trail: number; a: number } | null = null;
  private whites = new Map<string, HTMLCanvasElement>();
  /**
   * Where sold coins fly to, in viewport CSS pixels: by default the battle HUD's supplies counter. The battle screen may
   * replace this hook; returning null makes the coins fade where they land.
   */
  coinTarget: () => { x: number; y: number; el?: HTMLElement } | null = () => {
    const el = document.querySelector('.pill-sup') as HTMLElement | null;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (!r.width) return null;
    const ic = el.querySelector('svg, i, img') as HTMLElement | null, q = ic ? ic.getBoundingClientRect() : r;
    return { x: q.left + q.width / 2, y: q.top + q.height / 2, el };
  };
  /** A small camera shake (CSS px). Ignored in reduced motion; a weaker shake never cuts a stronger one short. */
  kick(amp: number, dur: number) {
    if (this.reducedNow) return;
    const left = Math.max(0, this.shakeEnd - this.now) / this.shakeDur * this.shakeAmp;
    if (amp < left) return;
    this.shakeAmp = amp; this.shakeDur = dur; this.shakeEnd = this.now + dur;
  }

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d')!;
    canvas.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') this.mouse = this.toWorld(e.clientX, e.clientY); else this.mouse = null; });
    canvas.addEventListener('pointerleave', () => { this.mouse = null; });
  }

  resize(): boolean {
    const r = this.canvas.getBoundingClientRect();
    // lite mode also renders fewer pixels: on a slow phone the fill rate at 2x density is most of the frame
    const dpr = Math.min(window.devicePixelRatio || 1, this.lite ? LITE_DPR : 2);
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
    if (!same) { this.evis.clear(); this.tvis.clear(); this.corpses = []; this.ghosts = []; this.parts.clear(); this.gateHealth = -1; this.flyers = []; this.money = []; this.lastSup = -1; this.bossAt = this.waveAt = this.gateFlashAt = -9; }
    this.shakeEnd = 0;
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
  /** A build spot was tapped: a ripple, a few sparkles and a squash-and-spring on the pad. `ok` is false for a spot that cannot be used now. */
  padTap(id: string, x: number, y: number, ok = true) {
    const st = { x, y };
    this.padTaps.set(id, this.now);
    if (this.reducedNow) return;
    const P = this.parts, col = ok ? 'rgba(255,240,170,0.95)' : 'rgba(255,140,120,0.9)';
    P.ring(st.x, st.y, 14, col, 70, 0.5);
    P.ring(st.x, st.y, 8, col, 46, 0.38);
    if (ok) { P.sparks(st.x, st.y - 4, 10, 5, '#fff2b0', 70); P.dust(st.x, st.y + 4, 4, 8, 'rgba(230,210,160,0.7)', 20); }
  }

  // ── sim events → effects ───────────────────────────────────────────────────
  event(e: SimEvent, now: number) {
    if (e.type === 'beam') { this.beams.set(e.id || 0, { x: e.x!, y: e.y!, a: e.a!, b: e.b!, n: e.n || 0, s: e.s || '', at: now }); return; }
    const P = this.parts, calm = this.reducedNow;
    switch (e.type) {
      case 'place': if (e.id) { this.placed.set(e.id, now); this.money.push({ type: 'place', x: e.x!, y: e.y!, id: e.id }); } break;
      case 'kill': this.onKill(e, now); break;
      case 'leak': this.onLeak(e, now); return;
      case 'sell': case 'undo': this.onRemove(e, now, e.type === 'sell'); this.money.push({ type: e.type, x: e.x!, y: e.y!, id: 0 }); break;
      case 'shot': this.onShot(e); break;
      case 'hit': if (!calm) this.impact(e.s || '', e.x!, e.y!, false, 0); break;
      case 'burst': if (!calm) { this.impact(e.s || '', e.x!, e.y!, true, e.a || 50); if (BIG_HIT.has(e.s || '') && (e.a || 0) >= 55 && now - this.bigHitAt > 0.6) { this.bigHitAt = now; this.kick(1.5, 0.15); } } break;
      case 'wave_start': this.waveAt = now; break;
      case 'upgrade': case 'final': {
        const tv = e.id ? this.tvis.get(e.id) : undefined;
        if (tv) tv.lvlAt = now;
        if (e.id) this.money.push({ type: e.type, x: e.x!, y: e.y!, id: e.id });
        if (!calm && e.x !== undefined) {
          const fin = e.type === 'final';
          P.sparks(e.x, e.y!, 60, fin ? 26 : 14, fin ? '#fff1a0' : '#ffe08a', 160);
          P.dust(e.x, e.y! + 6, 8, 26, 'rgba(255,236,170,0.8)', 50);
          P.stars(e.x, e.y! + 4, 30, this.lite ? 4 : fin ? 12 : 7, fin ? '#fff6c8' : '#ffe9a0', 44, 60);
          if (!fin) { P.ring(e.x, e.y! + 8, 24, 'rgba(255,224,138,0.9)', 90, 0.55); P.glow(e.x, e.y!, 50, 46, 'rgba(255,224,138,0.8)', 0.45); }
        }
        break;
      }
      case 'wave_clear': if (this.map && !calm) { const g = this.map.gate; P.coins(g.x - 30, g.y, 30, 8); } break;
    }
    const dur: Record<string, number> = { hit: 0.25, burst: 0.5, leak: 0.9, place: 0.7, upgrade: 0.8, final: 1.1, line: 0.25, stun: 0.5, boost: 0.6, snare: 0.5, block: 0.3, sell: 0.4, detour: 0.8, mark: 0.5, runner: 0.7, boss_call: 1.2, boss_split: 0.9, guard_down: 0.5, wave_clear: 1.4, tide: 1.2, undo: 0.4, project: 1 };
    if (!dur[e.type] || e.x === undefined) return;
    if (this.fx.length > 160) this.fx.shift();
    const f: Fx = { type: e.type, x: e.x, y: e.y!, t: 0, dur: dur[e.type], a: e.a, b: e.b, s: e.s, n: e.n };
    this.fx.push(f);
    // a final upgrade's colour is its branch, known from the battle on the next frame (settleMoney)
    if (e.type === 'final' && e.id) { const q = this.money[this.money.length - 1]; if (q && q.id === e.id) q.fx = f; }
  }
  floatText(x: number, y: number, text: string) { this.fx.push({ type: 'text', x, y, t: 0, dur: 1.3, s: text, slot: this.slot(x, y) }); }
  /** Floating labels starting near one spot at about the same time stack one line apart instead of on top of each other. */
  private slot(x: number, y: number): number {
    const used = new Set<number>();
    for (const f of this.fx) if ((f.type === 'money' || f.type === 'text' || f.type === 'gatehit') && f.t < f.dur * 0.6 && Math.abs(f.x - x) < 70 && Math.abs(f.y - y) < 70) used.add(f.slot || 0);
    let n = 0; while (used.has(n) && n < 3) n++;
    return n;
  }
  /** Screen-pixel size factor for floating labels (they keep a readable size whatever the zoom). */
  private get labelK() { return Math.max(0.9, Math.min(2.4, 1 / this.scale)); }
  /** A floating money label (with a coin) rising from a spot: +gain in gold, -cost in cream. */
  private moneyLabel(x: number, y: number, amount: number) {
    if (this.fx.length > 160) this.fx.shift();
    this.fx.push({ type: 'money', x, y, t: 0, dur: 1.25, n: amount, s: (amount > 0 ? '+' : '−') + Math.abs(amount), slot: this.slot(x, y) });
  }
  /** Money moved since last frame: labels for builds, upgrades and refunds, coins flying home from a sale. */
  private settleMoney(b: Battle) {
    const st = b.st;
    for (const q of this.money) {
      if (q.type === 'final') { // the branch colour for the ring, rays and glow
        const t = b.tower(q.id), col = BRANCH[Math.max(0, t ? t.branch : 0)];
        if (q.fx) q.fx.c = col;
        if (!this.reducedNow) { this.parts.ring(q.x, q.y + 8, 24, hexA(col, 0.9), 100, 0.6); this.parts.glow(q.x, q.y, 50, 54, hexA(col, 0.85), 0.5); }
      }
      let amt = 0;
      if (q.type === 'place') { const t = b.tower(q.id); if (t && !t.free) amt = -t.spent; }
      else if (q.type === 'upgrade' || q.type === 'final') { for (let i = st.purchases.length - 1; i >= 0; i--) if (st.purchases[i].tower === q.id) { amt = -st.purchases[i].cost; break; } }
      else if (this.lastSup >= 0) amt = Math.max(0, st.supplies - this.lastSup);
      if (!amt) continue;
      this.moneyLabel(q.x, q.y, amt);
      if (q.type === 'sell' && !this.reducedNow) this.coinBurst(q.x, q.y, Math.min(9, 3 + Math.round(amt / 25)));
    }
    this.money.length = 0;
    this.lastSup = st.supplies;
  }
  private coinBurst(x: number, y: number, n: number) {
    const P = this.parts;
    for (let i = 0; i < n && this.flyers.length < 40; i++) {
      const a = -Math.PI / 2 + (P.rnd() - 0.5) * 2.2, k = Math.max(1, Math.min(2.2, 0.75 / this.scale));
      this.flyers.push({ x: x + (P.rnd() - 0.5) * 16, y: y + (P.rnd() - 0.5) * 6, z: 30 + P.rnd() * 20, vx: Math.cos(a) * (50 + P.rnd() * 60) * k, vy: (P.rnd() - 0.5) * 30 * k, vz: (190 + P.rnd() * 110) * k, t: -i * 0.04, hx: 0, hy: 0, home: 0.36 + P.rnd() * 0.14, spin: P.rnd() * TAU });
    }
  }
  /** Coins: up and out with gravity, then home in on the supplies counter (screen space) and make it pulse. */
  private drawFlyers(c: Ctx, dt: number) {
    if (!this.flyers.length) return;
    const tgt = this.coinTarget(), cr = this.canvas.getBoundingClientRect();
    const tx = tgt ? tgt.x - cr.left : null, ty = tgt ? tgt.y - cr.top : 0;
    const d = this.dpr;
    c.setTransform(d, 0, 0, d, 0, 0);
    let arrived = 0;
    for (const f of this.flyers) {
      f.t += dt; f.spin += dt * 14;
      if (f.t < 0) continue;
      let sx: number, sy: number, r = 5.2;
      if (f.t < f.home || tx === null) {
        f.vz -= 620 * Math.max(1, Math.min(2.2, 0.75 / this.scale)) * dt; f.x += f.vx * dt; f.y += f.vy * dt; f.z = Math.max(0, f.z + f.vz * dt);
        if (f.z === 0 && f.vz < 0) { f.vz *= -0.4; f.vx *= 0.5; }
        const p = this.toScreen(f.x, f.y - f.z); sx = p.x + this.shakeX; sy = p.y + this.shakeY; f.hx = sx; f.hy = sy;
        if (tx === null && f.t > 1.1) f.t = 99;
      } else {
        const u = Math.min(1, (f.t - f.home) / 0.5), e = u * u * (3 - 2 * u);
        sx = f.hx + (tx - f.hx) * e; sy = f.hy + (ty - f.hy) * e - Math.sin(u * Math.PI) * 50;
        r *= 1 - u * 0.25;
        if (u >= 1) { f.t = 99; arrived++; continue; }
      }
      const w = Math.abs(Math.cos(f.spin));
      c.globalAlpha = f.t > 1.4 ? 0 : 1;
      c.fillStyle = '#9a6a16'; c.beginPath(); c.ellipse(sx, sy + 0.8, r * w + 0.6, r, 0, 0, TAU); c.fill();
      c.fillStyle = '#f6c12e'; c.beginPath(); c.ellipse(sx, sy, r * w + 0.4, r * 0.92, 0, 0, TAU); c.fill();
      c.fillStyle = '#fff3b0'; c.fillRect(sx - 0.8 * w, sy - r * 0.55, 1.6 * w + 0.3, r * 0.6);
    }
    c.globalAlpha = 1;
    this.flyers = this.flyers.filter((f) => f.t < 50);
    if (arrived && tgt) {
      if (this.now - this.coinSfxAt > 0.09) { this.coinSfxAt = this.now; audio.sfx('coin', { vol: 0.32, pitch: Math.min(4, arrived) }); }
      if (tgt.el && tgt.el.animate) tgt.el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.16)', filter: 'brightness(1.35)' }, { transform: 'scale(1)' }], { duration: 220, easing: 'ease-out' });
    }
  }
  /** The gate is hit: a shake, a red flash at the screen edges, splinters and dust at the gate. */
  private onLeak(e: SimEvent, now: number) {
    this.gateHit = now; this.gateFlashAt = now;
    this.fx.push({ type: 'gatehit', x: e.x!, y: e.y!, t: 0, dur: 0.9, n: e.n, slot: this.slot(e.x!, e.y!) });
    if (this.reducedNow || !this.map) return;
    const g = this.map.gate, big = (e.n || 1) >= 3;
    this.kick(big ? 4 : 2.6, big ? 0.42 : 0.3);
    this.parts.chips(g.x, g.y + 10, big ? 10 : 6, ERAS[this.era] && ['steam', 'jazz', 'modern', 'future'].includes(this.era) ? 'iron' : 'wood', 110);
    this.parts.dust(g.x, g.y + 14, big ? 10 : 6, 22, 'rgba(214,190,150,0.9)', 60);
    this.parts.ring(g.x, g.y + 10, 20, 'rgba(255,120,100,0.9)', 120, 0.5);
  }

  private onKill(e: SimEvent, now: number) {
    let best: EVis | null = null, bid = -1, bd = 60;
    for (const [id, v] of this.evis) { if (v.role !== e.s) continue; const d = Math.hypot(v.x - e.x!, v.y - e.y!); if (d < bd) { bd = d; best = v; bid = id; } }
    const x = best ? best.x : e.x!, y = best ? best.y : e.y!;
    this.lastKillBoat = !!best && !!best.boat;
    if (best) { this.evis.delete(bid); this.corpses.push({ role: best.role, variant: best.variant, boat: best.boat, face: best.face, x, y, t0: now, frame: Math.floor((best.ph % 1) * FRAMES), look: best.look }); }
    if (this.corpses.length > 40) this.corpses.shift();
    if (this.reducedNow) return;
    this.deathPoof(x, y, e.s || '', best ? best.look : null, best ? best.boat : false);
  }
  private onRemove(e: SimEvent, now: number, sold: boolean) {
    let best: TVis | null = null, bd = 6;
    for (const v of this.tvis.values()) { const d = Math.hypot(v.x - e.x!, v.y - e.y!); if (d < bd) { bd = d; best = v; } }
    if (best) this.ghosts.push({ key: towerSprite(best.def, best.lvl, best.branch), x: best.x, y: best.y, t0: now, face: best.face, sold, mat: TOWER[best.def] ? TOWER[best.def].material : 'wood' });
    if (this.reducedNow) return;
    this.parts.dust(e.x!, e.y! + 6, 12, 28, 'rgba(214,190,150,0.9)', 60);
    this.parts.ring(e.x!, e.y! + 8, 20, 'rgba(245,236,214,0.85)', 80, 0.5);
    if (best) this.parts.chips(e.x!, e.y! + 4, 7, TOWER[best.def] ? TOWER[best.def].material : 'wood', 70);
    if (sold) this.parts.stars(e.x!, e.y!, 40, 5, '#ffe08a', 34, 40);
  }
  private onShot(e: SimEvent) {
    const tv = e.id ? this.tvis.get(e.id) : undefined;
    if (tv) tv.muzzle = this.now;
    if (this.reducedNow || !tv) return;
    const s = e.s || '';
    this.lastTier.set(s, { lvl: tv.lvl, br: tv.branch });
    this.launch(tv, s);
    if (BIG_FLASH.has(s) && !this.lite && !this.busy && this.parts.count < 200) { const m = this.muzzle(tv); this.parts.glow(m.x, m.y + 46, 46, s === 'ball' || s === 'shell' ? 22 : 13, s === 'laser' || s === 'pulse' || s === 'rail' || s === 'railshot' ? 'rgba(120,230,255,0.9)' : 'rgba(255,214,120,0.9)', 0.16); }
    if (s === 'rocket') { const m = this.muzzle(tv); this.parts.smoke(m.x, m.y + 46, 40, 'rgba(236,232,224,0.7)', 5, 1.1); this.parts.sparks(m.x, m.y + 30, 30, 6, '#ffd36a', 60); }
    if (s === 'musket' || s === 'ball' || s === 'shell') {
      const m = this.muzzle(tv);
      for (let i = 0; i < (s === 'musket' ? 1 : 3); i++) this.parts.smoke(m.x + this.parts.rnd() * 6, m.y + 46, 46 + this.parts.rnd() * 4, 'rgba(236,232,224,0.75)', s === 'musket' ? 4 : 6, 0.9);
    }
  }
  private lastTier = new Map<string, { lvl: number; br: number }>();
  /** Launch animation: the release puff for each missile (string twang, sling whirl, hurl dust, spray, backblast), bigger and branch-coloured with tier. */
  private launch(tv: TVis, s: string) {
    if (this.lite || this.busy || this.parts.count > 220) return;
    const P = this.parts, m = this.muzzle(tv), fx = m.x, fy = m.y + 46, ca = Math.cos(tv.aim), sa = Math.sin(tv.aim), L = tv.lvl;
    const tc = L >= 2 ? (tv.branch === 1 ? '#f08a24' : '#34b7c9') : L === 1 ? '#ffe08a' : '#ffffff';
    switch (s) {
      case 'arrow': case 'bolt': case 'firearrow': case 'javelin': P.add(PK.Ring, m.x, m.y, { size: 4, life: 0.22, col: 'rgba(255,255,255,0.8)', grow: 22 + L * 6 }); P.sparks(m.x, m.y, 10, 2 + L, tc, 70); break;
      case 'stone': case 'axe': P.dust(m.x, m.y, 3, 4 + L, 'rgba(220,205,180,0.8)', 26); P.sparks(m.x, m.y, 8, 2, tc, 60); break;
      case 'net': P.dust(m.x, m.y, 4, 5, 'rgba(240,235,220,0.8)', 28); break;
      case 'water': for (let i = 0; i < 5 + L * 2; i++) P.add(PK.Ember, m.x, m.y, { z: 8, vz: 20 + P.rnd() * 20, vx: ca * 60 + (P.rnd() - 0.5) * 30, life: 0.3, size: 2, col: '#cfeaff', drag: 0.6 }); break;
      case 'boulder': case 'rock': case 'pot': case 'sandbag': P.dust(fx, fy, 6 + L * 2, 8 + L * 2, 'rgba(210,190,150,0.85)', 40); P.sparks(fx, fy - 6, 10, 3, tc, 60); break;
      case 'ball': case 'shell': case 'musket': P.sparks(m.x + ca * 6, m.y + sa * 3, 10, 6, tc === '#ffffff' ? '#ffd36a' : tc, 150); break;
      case 'laser': case 'pulse': case 'rail': case 'railshot': case 'zap': P.add(PK.Ring, m.x, m.y, { size: 5, life: 0.25, col: 'rgba(120,230,255,0.9)', grow: 30 + L * 8 }); break;
      case 'press': case 'signal': case 'horn': P.dust(fx, fy, 5, 8, 'rgba(250,250,250,0.85)', 40); break;
      default: break;
    }
  }
  private muzzle(tv: TVis) { return { x: tv.x + Math.cos(tv.aim) * 15, y: tv.y - 46 + Math.sin(tv.aim) * 8 }; }
  private impact(k: string, x: number, y: number, burst: boolean, r: number) {
    const P = this.parts, tier = this.lastTier.get(k);
    if (tier && tier.lvl >= 1 && !this.lite && P.count < 220) { // upgraded shots land harder: a gold ring, then branch-coloured sparks at a final
      const col = tier.lvl >= 2 ? (tier.br === 1 ? '#f08a24' : '#34b7c9') : '#ffe08a';
      P.add(PK.Ring, x, y - 8, { size: 8, life: 0.32, col: tier.lvl >= 2 ? hexA(col, 0.9) : 'rgba(255,224,138,0.85)', grow: 26 + tier.lvl * 12 });
      if (tier.lvl >= 2) P.sparks(x, y - 8, 14, 6, col, 110);
    }
    switch (k) {
      case 'thorn': P.debris(x, y, 4, '#5f8f3a', 50, 12); P.sparks(x, y, 6, 3, '#c9e08a', 70); break;
      case 'tar': P.dust(x, y, 6, 6, 'rgba(30,26,34,0.85)', 30); P.debris(x, y, 4, '#1e1a22', 50, 10); break;
      case 'zap': P.sparks(x, y, 12, 4, '#9ff0ff', 110); P.add(PK.Ring, x, y - 10, { size: 5, life: 0.25, col: 'rgba(110,230,245,0.9)', grow: 22 }); break;
      case 'bomb': P.dust(x, y, 9, 18, 'rgba(120,110,100,0.8)', 60); P.sparks(x, y, 12, 8, '#ffb84a', 130); break;
      case 'signal': P.sparks(x, y, 14, 6, '#ff7a50', 100); break;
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
    // past the painting's edge (only ever under the card rail, its tray and a safe-area inset): the painting mirrored
    // across the edge with a flat tint, so that strip reads as more valley rather than an empty dark band
    const vw = this.w / this.scale, vh = this.h / this.scale;
    c.fillStyle = '#2e2236'; c.fillRect(this.vx - 4, this.vy - 4, vw + 8, vh + 8);
    const bg = image(bgPath(this.era));
    if (loaded(bg)) {
      c.drawImage(bg, 0, 0, WORLD_W, WORLD_H);
      const R = this.vx + vw > WORLD_W + 0.5, B = this.vy + vh > WORLD_H + 0.5;
      const mirror = (x: number, y: number, w: number, h: number, sx: number, sy: number) => {
        c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
        c.translate(sx < 0 ? 2 * WORLD_W : 0, sy < 0 ? 2 * WORLD_H : 0); c.scale(sx, sy); c.drawImage(bg, 0, 0, WORLD_W, WORLD_H); c.restore();
      };
      const x1 = this.vx + vw + 4, y1 = this.vy + vh + 4;
      if (R) mirror(WORLD_W, this.vy - 4, x1 - WORLD_W, Math.min(WORLD_H, y1) - this.vy + 4, -1, 1);
      if (B) mirror(this.vx - 4, WORLD_H, Math.min(WORLD_W, x1) - this.vx + 4, y1 - WORLD_H, 1, -1);
      if (R && B) mirror(WORLD_W, WORLD_H, x1 - WORLD_W, y1 - WORLD_H, -1, -1);
      // the mirrored strip is only a flat, slight tint (no gradient): it reads as more valley under the card rail
      c.fillStyle = 'rgba(34,20,40,0.14)';
      if (R) c.fillRect(WORLD_W, this.vy - 4, x1 - WORLD_W, y1 - this.vy + 4);
      if (B) c.fillRect(this.vx - 4, WORLD_H, Math.min(WORLD_W, x1) - this.vx + 4, y1 - WORLD_H);
    } else { c.fillStyle = '#9dc35a'; c.fillRect(0, 0, WORLD_W, WORLD_H); }
    if (loaded(bg) && this.map) paintLandmark(c, this.era); // later eras build over the Stone Age standing stone
    if (this.map) { c.save(); c.beginPath(); c.rect(0, 0, WORLD_W, WORLD_H); c.clip(); paintRoads(c, this.map, roadStyleFor(this.era, ERAS[this.era].road), contrast, loaded(bg) ? (bg as HTMLImageElement) : undefined); c.restore(); }
    if (this.map && !contrast) paintLight(c, this.amb.night); // one soft light over painting and roads, baked here once
  }

  private begin(contrast: boolean, dt: number): Ctx {
    this.buildLayer(contrast);
    const c = this.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    // camera shake: a few CSS pixels, fading out; the uncovered strip is filled dark
    let ox = 0, oy = 0;
    if (this.now < this.shakeEnd && !this.reducedNow) {
      const f = (this.shakeEnd - this.now) / this.shakeDur, a = this.shakeAmp * f * f;
      ox = Math.sin(this.now * 83) * a; oy = Math.cos(this.now * 61) * a * 0.75;
      c.fillStyle = '#2e2236'; c.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }
    this.shakeX = ox; this.shakeY = oy;
    c.drawImage(this.layer, Math.round(ox * this.dpr), Math.round(oy * this.dpr));
    const k = this.scale * this.dpr;
    this.shake = 0; void dt;
    c.setTransform(k, 0, 0, k, -this.vx * k + ox * this.dpr, -this.vy * k + oy * this.dpr);
    return c;
  }
  private get view() { return { x: this.vx, y: this.vy, w: this.w / this.scale, h: this.h / this.scale }; }

  // ── valley (home) ──────────────────────────────────────────────────────────
  drawValley(v: ValleyView, now: number, dt: number) {
    this.now = now; this.reducedNow = v.reduced;
    this.amb.setup(v.era, null);
    const c = this.begin(false, dt);
    this.amb.water(c, now, v.reduced);
    this.amb.ground(c, now, v.reduced || this.lite);
    this.amb.boats(c, now, v.reduced);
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
      this.amb.smoke(dt, (x, y) => this.parts.smoke(x, y + 40, 40, this.amb.smokeCol, 6, 2.6));
      this.parts.update(dt); this.parts.draw(c);
      if (!this.lite) this.amb.sky(c, now, this.view);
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
    if (this.lite && this.dpr > LITE_DPR) this.resize(); // lite just switched on: drop to the lighter pixel density once
    const fs = this.figK * 1.05;
    this.figs.reset(this.scale * this.dpr * fs, m.era);
    this.figs.budget = 18;
    this.figs.rigBudget = this.lite ? 3 : 6;
    const calm = v.reduced, extras = !v.reduced && !this.lite;
    this.busy = st.enemies.length > 40;
    this.bars.length = 0; this.bossHud = null;
    this.settleMoney(b);
    const c = this.begin(v.contrast, dt);
    this.amb.water(c, now, calm);
    this.gateGlow(c, b, now, calm);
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
    if (hov && !b.towerAt(hov.id)) things.push({ y: hov.y, draw: () => this.placeGhost(c, b, v.placing, hov, now) });
    for (const e of st.enemies) {
      const p = this.lerpPos(v, e);
      if (e.lane === 'water') { // boats spread a little across the channel (drawing only) so a fleet does not read as one hull
        const off = (((e.id * 7) % 5) - 2) * 4.5;
        p.x -= Math.sin(e.a) * off; p.y += Math.cos(e.a) * off;
      }
      const ev = this.enemyVis(e, p.x, p.y, now, dt, st.phase === 'wave', b);
      things.push({ y: p.y, draw: () => this.enemy(c, e, ev, p.x, p.y, st.tick, now, fs) });
    }
    for (const id of [...this.evis.keys()]) if (this.evis.get(id)!.seen !== this.frameNo) this.evis.delete(id);
    things.push({ y: -1e9, draw: () => this.enemyHalos(c, b, now, fs) });
    for (const k of this.corpses) things.push({ y: k.y, draw: () => this.corpse(c, k, now, fs) });
    this.corpses = this.corpses.filter((k) => now - k.t0 < 0.75);
    for (const t of st.towers) {
      const d = TOWER[t.def];
      for (const g of t.guards) if (g.on) things.push({ y: g.y, draw: () => {
        let dir = -1;
        if (g.held.length) { const e = st.enemies.find((q) => q.id === g.held[0]); if (e) dir = e.x >= g.x ? 1 : -1; }
        const fight = g.held.length > 0 && !calm;
        drawFigure(c, g.x, g.y - (fight ? Math.abs(Math.sin(now * 9 + t.id)) * 1.2 : calm ? 0 : Math.max(0, Math.sin(now * 2.3 + t.id * 1.7 + g.x * 0.05)) * 1.1), { role: d.proj === 'patrol' ? 'flag' : 'crew', era: m.era, t: now, id: t.id, dir, moving: fight, col: v.crew, col2: '#f3ead8', scale: 1.1 * this.figK, ph: fight ? (now * 2.2) % 1 : 0 });
      } });
      const pk = d.id === 'longship' ? 'longship' : d.proj === 'plane' ? (t.lvl >= 2 && t.branch === 1 ? 'plane2' : 'plane') : d.proj;
      t.pats.forEach((p, i) => things.push({ y: p.y, draw: () => drawPatrol(c, pk, p.x, p.y, p.a, now, v.trim, t.id * 7 + i) }));
    }
    things.sort((a, q) => a.y - q.y).forEach((q) => q.draw());
    // links
    for (const t of st.towers) if (TOWER[t.def].kind === 'support') {
      const focus = v.selected === t.id || v.linkFor === t.id || t.links.includes(v.selected);
      for (const id of t.links) { const o = b.tower(id); if (!o) continue; c.strokeStyle = focus ? 'rgba(255,214,90,0.95)' : 'rgba(255,214,90,0.4)'; c.lineWidth = focus ? 4 : 2.5; c.setLineDash([8, 8]); c.lineDashOffset = calm ? 0 : -now * 30; c.beginPath(); c.moveTo(t.x, t.y - 30); c.quadraticCurveTo((t.x + o.x) / 2, Math.min(t.y, o.y) - 80, o.x, o.y - 30); c.stroke(); c.setLineDash([]); c.lineDashOffset = 0;
        if (!calm) for (let k = 0; k < 2; k++) { // pulses of power run along the link from the support to the buffed tower
          const q = (now * 0.7 + k * 0.5 + t.id * 0.13) % 1, mx = (t.x + o.x) / 2, my = Math.min(t.y, o.y) - 80, a = (1 - q) * (1 - q), bq = 2 * (1 - q) * q, cq = q * q;
          const px = a * t.x + bq * mx + cq * o.x, py = a * (t.y - 30) + bq * my + cq * (o.y - 30);
          c.fillStyle = 'rgba(255,236,160,0.95)'; c.beginPath(); c.arc(px, py, 4, 0, TAU); c.fill(); c.globalAlpha = 0.5; c.drawImage(glowSprite('rgb(255,214,90)'), px - 11, py - 11, 22, 22); c.globalAlpha = 1;
        }
      }
      if (v.linkFor === t.id) { const R = b.rangeOf(t); c.strokeStyle = 'rgba(255,214,90,0.8)'; c.lineWidth = 2; c.setLineDash([4, 6]); c.beginPath(); c.arc(t.x, t.y, R, 0, TAU); c.stroke(); c.setLineDash([]); }
    }
    this.shots(c, b, v, now);
    this.beamsDraw(c, b, now);
    if (!calm) {
      this.parts.update(dt * (this.lite ? 1.4 : 1));
      if (extras) this.amb.smoke(dt, (x, y) => this.parts.smoke(x, y + 40, 40, this.amb.smokeCol, 6, 2.4));
    }
    this.parts.draw(c);
    for (const q of this.bars) { c.globalAlpha = q.a; this.healthBar(c, q.x, q.by, q.w, q.h, q.f, q.trail); }
    c.globalAlpha = 1;
    this.effects(c, dt, now, calm);
    this.gateChip(c, b, now, calm);
    if (extras) this.amb.sky(c, now, this.view);
    // tide marker
    if (m.rule === 'tide' || m.rule === 'fleet') { const u = (st.tideT / 9); const x = 1105 + (st.tide ? 1 - u : u) * 60; c.fillStyle = '#f3ead8'; c.strokeStyle = '#28507a'; c.lineWidth = 2; c.beginPath(); c.roundRect(1100, 596, 72, 10, 5); c.fill(); c.stroke(); c.fillStyle = '#34b7c9'; c.beginPath(); c.arc(x, 601, 7, 0, TAU); c.fill(); c.stroke(); }
    // screen space: coins flying to the counter, then edge flashes, the boss shadow and the wave sweep
    this.drawFlyers(c, dt);
    this.overlays(c, now, calm);
    this.bossHudDraw(c, now, calm);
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
      // a glossy spill rather than a hole: soft toward its edge, an amber lip and highlights
      const g = c.createRadialGradient(x, y, R * 0.15, x, y, R);
      g.addColorStop(0, 'rgba(38,26,22,0.62)'); g.addColorStop(0.7, 'rgba(48,32,24,0.48)'); g.addColorStop(1, 'rgba(70,46,26,0.22)');
      c.fillStyle = g; c.beginPath(); c.arc(x, y, R, 0, TAU); c.fill();
      c.strokeStyle = 'rgba(176,116,52,0.45)'; c.lineWidth = 2; c.beginPath(); c.arc(x, y, R - 2, 0, TAU); c.stroke();
      c.fillStyle = 'rgba(255,240,215,0.22)'; c.beginPath(); c.ellipse(x - R * 0.3, y - R * 0.32, R * 0.38, R * 0.13, -0.3, 0, TAU); c.fill();
      c.fillStyle = 'rgba(255,240,215,0.16)'; c.beginPath(); c.ellipse(x + R * 0.28, y + R * 0.2, R * 0.16, R * 0.06, -0.3, 0, TAU); c.fill();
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
    // a soft disc that brightens toward its rim, so the edge of the reach reads at a glance on any ground
    const ok = col === '#ffffff', rg = c.createRadialGradient(cx, cy, R * 0.15, cx, cy, R);
    rg.addColorStop(0, ok ? 'rgba(255,250,225,0.04)' : 'rgba(255,120,100,0.05)'); rg.addColorStop(0.78, ok ? 'rgba(255,248,215,0.12)' : 'rgba(255,120,100,0.12)'); rg.addColorStop(1, ok ? 'rgba(255,244,200,0.26)' : 'rgba(255,120,100,0.26)');
    c.fillStyle = rg; c.beginPath(); c.arc(cx, cy, R, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(40,20,50,0.35)'; c.lineWidth = 4.5; c.stroke();
    c.strokeStyle = col; c.lineWidth = 2.5; c.setLineDash([9, 7]); c.lineDashOffset = this.reducedNow ? 0 : -now * 12; c.stroke(); c.setLineDash([]); c.lineDashOffset = 0;
    if (!t && !this.reducedNow) { // placing: a ring pulses out from the spot to the edge of the reach
      const q = (now * 0.8) % 1;
      c.strokeStyle = col === '#ffffff' ? `rgba(255,248,210,${0.55 * (1 - q)})` : `rgba(255,140,120,${0.5 * (1 - q)})`; c.lineWidth = 3 * (1 - q) + 1;
      c.beginPath(); c.arc(cx, cy, R * (0.12 + 0.88 * ease(q)), 0, TAU); c.stroke();
    }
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
      // tap: the pad squashes down and springs back, a gold rim flashes and spreads
      const tapAge = now - (this.padTaps.get(s.id) ?? -9), tapping = !this.reducedNow && tapAge >= 0 && tapAge < 0.55;
      const hov = v.hoverSite === s.id && active && !this.reducedNow;
      if (tapping) {
        const u = tapAge / 0.55, sq = 1 - 0.22 * Math.sin(Math.min(1, u / 0.25) * Math.PI / 2) * (1 - ease(Math.max(0, (u - 0.25) / 0.75)));
        c.save(); c.translate(s.x, s.y + ph * 0.25); c.scale(1 + (1 - sq) * 0.6, sq); c.translate(-s.x, -s.y - ph * 0.25);
        c.drawImage(spr, s.x - pw / 2, s.y - ph / 2 + 1, pw, ph); c.restore();
        c.strokeStyle = `rgba(255,246,200,${(1 - u).toFixed(3)})`; c.lineWidth = 3 * (1 - u) + 1; c.beginPath(); c.ellipse(s.x, s.y, 28 + u * 22, 14.5 + u * 11, 0, 0, TAU); c.stroke();
      } else if (hov) {
        const lift = 2 + Math.sin(now * 6) * 0.8;
        c.fillStyle = 'rgba(30,18,36,0.25)'; c.beginPath(); c.ellipse(s.x, s.y + 4, 27, 11, 0, 0, TAU); c.fill();
        c.drawImage(spr, s.x - pw / 2, s.y - ph / 2 + 1 - lift, pw, ph);
      } else c.drawImage(spr, s.x - pw / 2, s.y - ph / 2 + 1, pw, ph);
      if (active) {
        c.strokeStyle = can ? '#fff6c8' : '#ff8a7a'; c.lineWidth = 2.6;
        if (can && !this.reducedNow) { // a slowly turning dashed ring says "this spot is ready"
          c.save(); c.setLineDash([9, 7]); c.lineDashOffset = -now * 14; c.beginPath(); c.ellipse(s.x, s.y, 28 + (hov ? 3 : 0), 14.5 + (hov ? 1.5 : 0), 0, 0, TAU); c.stroke(); c.restore();
        } else { c.beginPath(); c.ellipse(s.x, s.y, 28, 14.5, 0, 0, TAU); c.stroke(); }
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
      tv = { def: t.def, lvl: t.lvl, branch: t.branch, x: t.x, y: t.y, aim: t.aim || Math.PI / 2, face: Math.cos(t.aim || 0) < 0 ? -1 : 1, flipT: -9, built: placedAt !== undefined && now - placedAt < 1 ? placedAt : -9, lvlAt: -9, seen: 0, muzzle: -9, dusted: false, shone: false };
      this.tvis.set(t.id, tv);
    } else if (placedAt !== undefined && placedAt > tv.built && (tv.x !== t.x || tv.y !== t.y)) { tv.built = placedAt; tv.dusted = false; tv.shone = false; } // moved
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
    // build (about 0.9 s, visual only): a construction ring sweeps round the plot while scaffold poles shoot up; the
    // tower drops in on a light streak, squashes on touch-down and settles as the scaffold falls away; a shine crosses it
    const T = calm ? 9 : now - tv.built;
    const bu = (T - BUILD_LEAD) / 0.5;
    const drop = T < 0.62 ? (bu < 0 ? -110 : -(1 - bounce(bu)) * 96) : 0;
    if (bu >= 0.36 && T < 0.62 && !tv.dusted) {
      tv.dusted = true;
      const P = this.parts, lite = this.lite;
      P.dust(t.x, t.y + 10, lite ? 6 : 14, 34, 'rgba(214,190,150,0.95)', 80);
      P.chips(t.x, t.y + 8, lite ? 4 : 9, d.material, 90);
      P.ring(t.x, t.y + 10, 26, 'rgba(255,246,220,0.9)', 120, 0.5);
      if (!lite) { P.ring(t.x, t.y + 10, 18, hexA(trim, 0.85), 70, 0.6); P.glow(t.x, t.y + 6, 10, 44, 'rgba(255,240,200,0.8)', 0.3); P.stars(t.x, t.y, 50, 6, '#fff6c8', 40, 50); }
      this.kick(1.2, 0.14);
    }
    if (T >= 0.8 && T < 1.2 && !tv.shone) { // finished: a little crown of sparkles at the top
      tv.shone = true;
      if (!this.lite) { this.parts.stars(t.x, t.y, box.h * 0.8, 5, '#fffbe0', 26, 30); this.parts.glow(t.x, t.y, box.h * 0.75, 22, hexA(trim, 0.8), 0.35); }
    }
    const land = (bu - 0.36) / 0.4;
    const squash = land > 0 && land < 1 && !calm ? Math.sin(land * Math.PI) * (1 - land) : 0;
    // upgrade: a quick pop past full size that settles with a small wobble
    const pu = (now - tv.lvlAt) / 0.8;
    const pop = pu < 1 && pu >= 0 && !calm ? Math.sin(pu * Math.PI * 2.5) * Math.exp(-pu * 4) * 0.3 : 0;
    let flash = 0;
    if (!calm) {
      if (bu >= 0.36 && bu < 1) flash = Math.max(0, 1 - (bu - 0.36) / 0.4) * 0.7;
      const pf = now - tv.lvlAt; if (pf >= 0 && pf < 0.35) flash = Math.max(flash, (1 - pf / 0.35) * 0.85);
    }
    const since = (st.tick - t.shotAt) * DT;
    const kick = since >= 0 && since < 0.2 && st.phase === 'wave' ? 1 - since / 0.2 : 0;
    let wind = 0;
    if ((d.kind === 'shot' || d.kind === 'burst' || d.kind === 'line') && st.phase === 'wave' && t.cd > 0 && t.cd < 0.25 && since > 0.25) wind = 1 - t.cd / 0.25;
    const lvlS = (1 + 0.055 * Math.min(2, t.lvl)) * (1 + pop); // each level stands a little taller
    const breathe = calm ? 0 : Math.sin(now * 2.2 + t.id * 1.3) * (d.kind === 'support' ? 0.006 : 0.011);
    const sx = lvlS * (1 + kick * 0.06 - wind * 0.04 + squash * 0.2), sy = lvlS * (1 - kick * 0.08 + wind * 0.05 + breathe - squash * 0.24 + pop * 0.35);
    const fl = (now - tv.flipT) / 0.18;
    const faceX = AIMS.has(d.kind) ? (fl < 1 && !calm ? tv.face * Math.max(0.15, Math.abs(Math.cos(fl * Math.PI / 2 + Math.PI / 2)) ) * (fl < 0.5 ? -1 : 1) : tv.face) : 1;
    const recoilX = kick && !calm ? -Math.cos(tv.aim) * kick * 3 : 0;
    const k = this.scale * this.dpr, building = T < 1.3;
    const brCol = BRANCH[Math.max(0, t.branch)], tierCol = t.lvl >= 2 ? brCol : '#ffe08a';
    // ground: era plinth, contact shadow, tier rim, aura
    if (d.kind !== 'zone') {
      // each tier stands on a wider, taller plinth: a stepped dais (stone, then gilded for a final) under the era plot
      if (t.lvl >= 1) this.dais(c, t.x, t.y + 10, t.lvl >= 2, brCol, trim);
      const pk = 1 + 0.1 * Math.min(2, t.lvl), spr = padSprite(d.era, k * 1.3), pw = spr.width / k * pk, ph = spr.height / k * pk;
      c.drawImage(spr, t.x - pw / 2, t.y + 10 - ph / 2 - (t.lvl >= 1 ? 3 + t.lvl : 0), pw, ph);
    }
    if (building) this.buildDecal(c, t.x, t.y, T, trim);
    const fallK = 1 + drop / 160;
    c.fillStyle = 'rgba(30,20,40,0.30)'; c.beginPath(); c.ellipse(t.x, t.y + 8, 42 * lvlS * fallK, 14 * lvlS * fallK, 0, 0, TAU); c.fill();
    if (t.lvl >= 2) { // final: a breathing glow in the branch colour behind the tower, and embers drifting up from the base
      const a = calm ? 0.42 : 0.36 + 0.12 * Math.sin(now * 2.4 + t.id);
      c.globalAlpha = a; c.drawImage(glowSprite(brCol), t.x - 92, t.y - 118, 184, 168); c.globalAlpha = 1;
      if (!calm && !this.lite && this.frameNo % 9 === t.id % 9) this.parts.add(PK.Ember, t.x + (this.parts.rnd() - 0.5) * 70, t.y + 4 + (this.parts.rnd() - 0.5) * 16, { vz: 26 + this.parts.rnd() * 14, life: 1.1, size: 2, col: brCol, drag: 0.3 });
    }
    const up = now - tv.lvlAt, upOn = !calm && up >= 0 && up < 1.3 && t.lvl >= 1;
    if (upOn) this.upBeam(c, t.x, t.y, up, t.lvl >= 2, tierCol, false);
    this.towerRings(c, t, trim, now, calm, false);
    if (upOn) this.climbRings(c, t.x, t.y, up, box.h * lvlS, tierCol, false);
    if (building) this.scaffold(c, t.x, t.y, T, d.material, false);
    if (selected || hover || (v.linkFor && d.kind !== 'support' && this.linkable(b, v, t))) {
      const col = selected ? '#ffffff' : v.linkFor ? '#ffd65a' : 'rgba(255,255,255,0.75)';
      c.strokeStyle = col; c.lineWidth = 3.5; c.beginPath(); c.ellipse(t.x, t.y + 7, 50 + (calm ? 0 : Math.sin(now * 5) * 2), 19, 0, 0, TAU); c.stroke();
    }
    if (T < BUILD_LEAD) { this.scaffold(c, t.x, t.y, T, d.material, true); return; } // the tower has not dropped in yet
    // sprite (with outline glow when selected or hovered)
    c.save();
    c.translate(t.x + recoilX, t.y + 22 + drop);
    c.scale(sx * faceX, sy);
    if (bu < 1 && !calm) c.globalAlpha = Math.min(1, 0.3 + bu * 2);
    if (selected || hover) {
      const o = this.outline(key, box.w, box.h);
      if (o) { c.globalAlpha = selected ? 0.95 : 0.6; c.drawImage(o, -box.w / 2 - 4 / k, -box.h - 4 / k, o.width / k, o.height / k); c.globalAlpha = 1; }
    }
    if (bu >= 0 && bu < 0.36 && !calm) { // falling: a pale streak trails above the tower
      const wcv = this.white(key, box.w, box.h);
      if (wcv) { c.globalAlpha = 0.3 * (1 - bu / 0.36); c.drawImage(wcv, -box.w * 0.32, -box.h * 1.75, box.w * 0.64, box.h * 1.1); c.globalAlpha = Math.min(1, 0.3 + bu * 2); }
    }
    const sk = v.skins && v.skins[t.def];
    const ok = (sk && drawSkinSprite(c, sk, key, 0, 0, 122, 132, now, calm, this.lite, t.id)) || drawSprite(c, key, 0, 0, 122, 132);
    if (!ok) { c.fillStyle = '#8a6a4a'; c.beginPath(); c.roundRect(-30, -92, 60, 86, 8); c.fill(); }
    if (flash > 0.02 && ok) { // added light, so the tower glows brighter instead of washing out pale
      const wcv = this.white(key, box.w, box.h);
      if (wcv) { c.globalCompositeOperation = 'lighter'; c.globalAlpha = flash * 0.55; c.drawImage(wcv, -box.w / 2, -box.h, box.w, box.h); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; }
    }
    if (ok && !calm && ((T > 0.5 && T < 0.92) || (up > 0.25 && up < 0.75 && t.lvl >= 1))) { // a shine sweeps across the new or upgraded tower
      const q = T < 0.92 ? (T - 0.5) / 0.42 : (up - 0.25) / 0.5, wcv = this.white(key, box.w, box.h);
      if (wcv) {
        const bx = -box.w * 0.9 + q * box.w * 1.8, bw = box.w * 0.16;
        c.save(); c.beginPath(); c.moveTo(bx - bw, 0); c.lineTo(bx + bw, 0); c.lineTo(bx + bw + box.h * 0.45, -box.h); c.lineTo(bx - bw + box.h * 0.45, -box.h); c.closePath(); c.clip();
        c.globalAlpha = 0.7 * Math.sin(q * Math.PI); c.drawImage(wcv, -box.w / 2, -box.h, box.w, box.h); c.restore();
      }
    }
    if (t.dim) { c.globalAlpha = 0.45; c.fillStyle = '#140e28'; c.beginPath(); c.ellipse(0, -box.h * 0.45, box.w * 0.45, box.h * 0.5, 0, 0, TAU); c.fill(); c.globalAlpha = 1; }
    c.restore();
    c.globalAlpha = 1;
    this.towerRings(c, t, trim, now, calm, true);
    if (upOn) { this.climbRings(c, t.x, t.y, up, box.h * lvlS, tierCol, true); this.upBeam(c, t.x, t.y, up, t.lvl >= 2, tierCol, true); }
    if (building) this.scaffold(c, t.x, t.y, T, d.material, true);
    const top = t.y + 22 + drop - box.h * sy;
    // level 1: era banner and a golden finial; level 2: branch emblem
    if (t.lvl >= 1) this.bunting(c, t.x, t.y + 22 + drop - box.h * sy * 0.42, box.w * 0.4 * lvlS, trim, now, t.id, calm);
    if (t.lvl >= 2) this.emblem(c, t.x, top - 10, BRANCH[Math.max(0, t.branch)], t.branch, now, calm);
    else if (t.lvl >= 1) { c.fillStyle = '#f6d36a'; c.strokeStyle = OUT; c.lineWidth = 2; star(c, t.x, top - 8, 8, 3.4); c.fill(); c.stroke(); c.fillStyle = 'rgba(255,252,225,0.85)'; c.beginPath(); c.arc(t.x - 1.5, top - 9.5, 1.8, 0, TAU); c.fill(); }
    // pennant in the player's trim colour
    if (d.kind !== 'zone') { const pk = Math.max(1, Math.min(1.7, 0.7 / this.scale)); this.pennant(c, t, v.trim, t.x + box.w * 0.36 * lvlS, t.y - 70 * lvlS + drop, now, calm, pk); }
    if (t.lvl >= 1 || (v.skins && v.skins[t.def])) this.tierOrnaments(c, t, d, tv, v, now, box.h * sy, box.w * 0.4 * lvlS, t.y + 22 + drop, calm);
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
  /**
   * The flag on each tower: a pennant in the player's trim colour, edged in gold after the first upgrade; after a final
   * upgrade a larger swallowtail banner in the branch colour with a gold knob.
   */
  private pennant(c: Ctx, t: Tower, trim: string, px: number, py: number, now: number, calm: boolean, k = 1) {
    // k: grown on small screens so the flag (and its upgrade edge) still reads at phone scale
    c.save(); c.translate(px, py + 26); c.scale(k, k); px = 0; py = -26;
    const w1 = calm ? 0 : Math.sin(now * 6 + t.id) * 2.2, w2 = calm ? 0 : Math.sin(now * 6 + t.id - 1.3) * 2.8;
    const big = t.lvl >= 2, L = big ? 24 : t.lvl >= 1 ? 21 : 18, H = big ? 15 : t.lvl >= 1 ? 12 : 10, pole = big ? 32 : 26;
    c.lineCap = 'round';
    c.strokeStyle = OUT; c.lineWidth = 3.2; c.beginPath(); c.moveTo(px, py + pole); c.lineTo(px, py - 2); c.stroke();
    c.strokeStyle = big ? '#c99a3a' : '#6b4a2c'; c.lineWidth = 1.8; c.stroke();
    c.fillStyle = big ? BRANCH[Math.max(0, t.branch)] : trim;
    c.beginPath(); c.moveTo(px, py);
    c.quadraticCurveTo(px + L * 0.5, py + 2 + w1, px + L, py + 1 - w2);
    if (big) { c.lineTo(px + L * 0.72, py + H * 0.5 + w1 * 0.5); c.lineTo(px + L, py + H - w2); }
    else c.lineTo(px + L, py + H - w2);
    c.quadraticCurveTo(px + L * 0.5, py + H + 1 + w1, px, py + H);
    c.closePath(); c.fill();
    if (t.lvl >= 1) { c.strokeStyle = OUT; c.lineWidth = 4.4; c.stroke(); c.strokeStyle = '#f6d36a'; c.lineWidth = 2.6; c.stroke(); }
    else { c.strokeStyle = OUT; c.lineWidth = 1; c.stroke(); }
    if (big) { // a pale stripe and the knob
      c.strokeStyle = 'rgba(255,248,220,0.75)'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(px + 2, py + H * 0.5); c.quadraticCurveTo(px + L * 0.4, py + H * 0.5 + 1 + w1 * 0.6, px + L * 0.62, py + H * 0.5 + w1 * 0.4); c.stroke();
      c.fillStyle = '#f6d36a'; c.strokeStyle = OUT; c.lineWidth = 1; c.beginPath(); c.arc(px, py - 3, 2.8, 0, TAU); c.fill(); c.stroke();
    } else if (t.lvl >= 1) { c.fillStyle = '#dfe5ec'; c.strokeStyle = OUT; c.lineWidth = 1; c.beginPath(); c.arc(px, py - 3, 2.4, 0, TAU); c.fill(); c.stroke(); }
    c.restore();
  }
  /** A pale silhouette of a sprite at the current zoom (build shine, upgrade flash, sale pop), baked once. */
  private white(key: string, w: number, h: number): HTMLCanvasElement | null {
    const r = spriteRect(key); if (!r) return null;
    const im = image(r.sheet); if (!loaded(im)) return null;
    const k = this.scale * this.dpr, ck = key + '|' + k.toFixed(3);
    let cv = this.whites.get(ck);
    if (cv) return cv;
    cv = document.createElement('canvas'); cv.width = Math.max(1, Math.ceil(w * k)); cv.height = Math.max(1, Math.ceil(h * k));
    const s = cv.getContext('2d')!;
    s.drawImage(im, r.x, r.y, r.w, r.h, 0, 0, cv.width, cv.height);
    s.globalCompositeOperation = 'source-in'; s.fillStyle = '#fffbe6'; s.fillRect(0, 0, cv.width, cv.height);
    if (this.whites.size > 48) this.whites.clear();
    this.whites.set(ck, cv);
    return cv;
  }
  /**
   * The tier rim round the base (baked, see fx.rimSprite): the back half is drawn before the sprite, the front half after
   * it. A final tower also has three motes of light circling it; a glint runs along the front of any upgraded rim now and
   * then.
   */
  private towerRings(c: Ctx, t: Tower, trim: string, now: number, calm: boolean, front: boolean) {
    if (t.lvl < 1) return;
    const k = this.scale * this.dpr, br = BRANCH[Math.max(0, t.branch)];
    drawRim(c, rimSprite(t.lvl >= 2 ? 2 : 1, trim, br, k), t.x, t.y + 9, front);
    if (calm) return;
    if (t.lvl >= 2 && !this.lite) for (let i = 0; i < 3; i++) {
      const a = now * 1.1 + (i * TAU) / 3 + t.id, sn = Math.sin(a);
      if ((sn >= 0) !== front) continue;
      const x = t.x + Math.cos(a) * 60, y = t.y + 9 + sn * 23 - 6 - Math.sin(now * 3 + i) * 3;
      c.drawImage(glowSprite(br), x - 8, y - 8, 16, 16);
      c.fillStyle = '#ffffff'; c.beginPath(); c.arc(x, y, 1.6, 0, TAU); c.fill();
    }
    const g = (now * 0.27 + t.id * 0.37) % 1;
    if (front && g < 0.22) { // a glint runs along the front of the rim
      const q = g / 0.22, a = Math.PI * (0.05 + q * 0.9), x = t.x + Math.cos(a) * 50, y = t.y + 9 + Math.sin(a) * 18, r = 5.5 * Math.sin(q * Math.PI);
      c.fillStyle = 'rgba(255,255,240,0.95)'; sparkle(c, x, y, r, q * 2); c.fill();
    }
  }
  /**
   * Tier pieces drawn on top of the sprite so each upgrade reads at a glance (see towerTierLook): level 1 adds side braziers,
   * a plaque shield on each flank and one extra crew; a final adds a larger gilded plaque with a branch gem, a second crew,
   * a tall glowing spire and a turning rune ring. A registered skin may recolour or add ornaments (skins.ts).
   */
  private tierOrnaments(c: Ctx, t: Tower, d: (typeof TOWER)[string], tv: TVis, v: BattleView, now: number, H: number, W: number, by: number, calm: boolean) {
    let L = towerTierLook(d, t.lvl, t.branch);
    L = applySkin(c, d, v.skins && v.skins[t.def], t.lvl, now, L, H);
    if (t.lvl < 1) return;
    const fin = t.lvl >= 2, lite = this.lite, fire = !calm && now - tv.muzzle < 0.25 ? 1 - (now - tv.muzzle) / 0.25 : 0;
    const wob = calm ? 0 : Math.sin(now * 7 + t.id);
    for (const sd of [-1, 1]) {
      const bx = t.x + sd * (W + 8 + (fin ? 5 : 0));
      // brazier: post, bowl, flame
      c.fillStyle = L.plateDark; c.strokeStyle = OUT; c.lineWidth = 1.4; c.fillRect(bx - 1.6, by - 20, 3.2, 20); c.strokeRect(bx - 1.6, by - 20, 3.2, 20);
      c.fillStyle = L.plate; c.beginPath(); c.moveTo(bx - 6, by - 24); c.lineTo(bx + 6, by - 24); c.lineTo(bx + 3.5, by - 18); c.lineTo(bx - 3.5, by - 18); c.closePath(); c.fill(); c.stroke();
      const fh = (fin ? 11 : 8) + (calm ? 0 : Math.sin(now * 14 + sd + t.id) * 2);
      c.fillStyle = hexA(L.col, 0.9); c.beginPath(); c.moveTo(bx - 4, by - 24); c.quadraticCurveTo(bx - 1 + wob * 0.8, by - 24 - fh * 0.7, bx + wob, by - 24 - fh); c.quadraticCurveTo(bx + 2, by - 24 - fh * 0.5, bx + 4, by - 24); c.fill();
      c.fillStyle = '#fff6c8'; c.beginPath(); c.ellipse(bx, by - 25, 1.8, fin ? 4 : 3, 0, 0, TAU); c.fill();
      if (!lite && !calm) { c.globalAlpha = 0.5; c.drawImage(glowSprite(L.col), bx - 14, by - 40, 28, 28); c.globalAlpha = 1; }
      // flank plaque: a round shield, bigger and gilded with a branch gem at a final
      const px = t.x + sd * (W - 4), py = by - H * 0.36, r = fin ? 10 : 8;
      c.fillStyle = L.plate; c.strokeStyle = OUT; c.lineWidth = 1.6; c.beginPath(); c.arc(px, py, r, 0, TAU); c.fill(); c.stroke();
      c.strokeStyle = L.col; c.lineWidth = 1.6; c.beginPath(); c.arc(px, py, r - 2.4, 0, TAU); c.stroke();
      c.fillStyle = fin ? L.col : L.rivet; c.beginPath(); c.arc(px, py, fin ? 3.2 : 2, 0, TAU); c.fill();
      if (fin) { c.fillStyle = 'rgba(255,255,255,0.8)'; c.beginPath(); c.arc(px - 1, py - 1, 1, 0, TAU); c.fill(); }
    }
    // extra crew standing at the foot (towers whose crews are the weapon draw their own)
    if (d.kind === 'shot' || d.kind === 'burst' || d.kind === 'line' || d.kind === 'beam' || d.kind === 'support') {
      for (let i = 0; i < L.crew; i++) {
        const sd = i === 0 ? -1 : 1, hop = fire ? Math.abs(Math.sin(fire * 3.1)) * 3 : calm ? 0 : Math.max(0, Math.sin(now * 2.1 + i * 2 + t.id)) * 1.1;
        drawFigure(c, t.x + sd * (W * 0.62 + 6), by + 9 - hop, { role: 'crew', era: d.era, t: now, id: t.id * 3 + i, dir: tv.face * (i ? -1 : 1), moving: fire > 0, col: v.crew, col2: '#f3ead8', scale: 0.85 * this.figK, ph: fire ? (now * 2.4) % 1 : 0 });
      }
    }
    if (fin) {
      const top = by - H, sh = 20 + (calm ? 0 : Math.sin(now * 3 + t.id) * 2);
      // spire: a gilded needle with a branch gem and a soft halo
      c.fillStyle = '#e9cf86'; c.strokeStyle = OUT; c.lineWidth = 1.4; c.beginPath(); c.moveTo(t.x - 3, top + 2); c.lineTo(t.x, top - sh); c.lineTo(t.x + 3, top + 2); c.closePath(); c.fill(); c.stroke();
      c.fillStyle = L.col; c.beginPath(); c.moveTo(t.x, top - sh - 7); c.lineTo(t.x + 4, top - sh - 1); c.lineTo(t.x, top - sh + 4); c.lineTo(t.x - 4, top - sh - 1); c.closePath(); c.fill(); c.stroke();
      if (!calm) { c.globalAlpha = 0.55 + 0.25 * Math.sin(now * 4 + t.id); c.drawImage(glowSprite(L.col), t.x - 22, top - sh - 26, 44, 44); c.globalAlpha = 1; }
      // rune ring turning round the upper body
      if (!lite) {
        const ry = by - H * 0.62, a0 = calm ? 0 : now * 1.4 + t.id;
        c.strokeStyle = hexA(L.col, 0.85); c.lineWidth = 2; c.setLineDash([7, 6]); c.lineDashOffset = -a0 * 14;
        c.beginPath(); c.ellipse(t.x, ry, W * 1.15, 10, 0, 0, TAU); c.stroke(); c.setLineDash([]); c.lineDashOffset = 0;
      }
    }
  }
  /** The stepped dais under an upgraded tower: a stone step for level 1, a gilded one edged in the branch colour for a final. */
  private dais(c: Ctx, x: number, y: number, fin: boolean, br: string, trim: string) {
    const rx = fin ? 50 : 45, ry = fin ? 19 : 17, h = fin ? 9 : 6;
    c.fillStyle = 'rgba(30,20,40,0.32)'; c.beginPath(); c.ellipse(x, y + h + 2, rx + 3, ry + 2, 0, 0, TAU); c.fill();
    c.fillStyle = fin ? '#9a7430' : '#7d7262'; c.beginPath(); c.ellipse(x, y + h, rx, ry, 0, 0, Math.PI); c.lineTo(x - rx, y); c.ellipse(x, y, rx, ry, 0, Math.PI, 0, true); c.closePath(); c.fill();
    c.strokeStyle = OUT; c.lineWidth = 1.6; c.stroke();
    c.fillStyle = fin ? '#e9cf86' : '#cbbfa6'; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, TAU); c.fill();
    c.strokeStyle = fin ? br : trim; c.lineWidth = fin ? 3 : 2; c.beginPath(); c.ellipse(x, y, rx - 3, ry - 1.5, 0, 0, TAU); c.stroke();
    c.strokeStyle = 'rgba(255,250,230,0.6)'; c.lineWidth = 1.2; c.beginPath(); c.ellipse(x, y, rx, ry, 0, Math.PI * 1.1, Math.PI * 1.9); c.stroke();
  }
  /** Build: a ring in the era trim sweeps round the plot with ticks popping in behind it, then fades. */
  private buildDecal(c: Ctx, x: number, y: number, T: number, trim: string) {
    const td = T - 0.28; // after touch-down a ring of trodden earth stays round the base for a moment
    if (td > 0 && td < 1) { c.fillStyle = `rgba(74,52,30,${(0.26 * (1 - td)).toFixed(3)})`; c.beginPath(); c.ellipse(x, y + 10, 50 + td * 6, 19 + td * 2, 0, 0, TAU); c.fill(); }
    const a = T < 0.55 ? 1 : Math.max(0, 1 - (T - 0.55) / 0.35);
    if (a <= 0) return;
    const s = ease(Math.min(1, T / 0.24)), a0 = -Math.PI / 2, a1 = a0 + s * TAU, cy = y + 9;
    c.globalAlpha = a * 0.22; c.fillStyle = trim; c.beginPath(); c.ellipse(x, cy, 46 * s, 17 * s, 0, 0, TAU); c.fill();
    c.globalAlpha = a; c.lineCap = 'round';
    c.beginPath(); c.ellipse(x, cy, 47, 17.5, 0, a0, a1);
    c.strokeStyle = 'rgba(40,20,50,0.55)'; c.lineWidth = 5.5; c.stroke();
    c.strokeStyle = trim; c.lineWidth = 3.4; c.stroke();
    c.strokeStyle = '#fffbe6'; c.lineWidth = 1.2; c.stroke();
    for (let i = 0; i < 8; i++) { // ticks round the ring, each popping out as the sweep passes it
      const ai = a0 + (i / 8) * TAU, q = (s * TAU - (i / 8) * TAU) / 0.9;
      if (q <= 0) continue;
      const L = 7 * Math.min(1, q), ca = Math.cos(ai), sa = Math.sin(ai);
      c.strokeStyle = '#fffbe6'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(x + ca * 51, cy + sa * 19); c.lineTo(x + ca * (51 + L), cy + sa * (19 + L * 0.38)); c.stroke();
    }
    c.globalAlpha = 1;
  }
  /** Build: four scaffold poles shoot up round the plot, hold while the tower lands, then topple outward and fade. */
  private scaffold(c: Ctx, x: number, y: number, T: number, mat: string, front: boolean) {
    if (T > 0.62) return;
    const rise = ease(Math.min(1, T / 0.2)), q = Math.max(0, (T - 0.34) / 0.28), fall = q * q;
    const H = 88 * rise, a = 1 - q;
    const col = mat === 'wood' || mat === 'clay' ? '#a8763e' : mat === 'stone' ? '#b8ad98' : mat === 'tech' ? '#9fe4ee' : '#7d848e';
    const pts = front ? [[-34, 13], [34, 13]] : [[-28, -4], [28, -4]];
    c.globalAlpha = a; c.lineCap = 'round';
    const tops: [number, number][] = [];
    for (const [px, py] of pts) {
      const sgn = px < 0 ? -1 : 1, ang = sgn * fall * 1.1, bx = x + px, by = y + py;
      const tx = bx + Math.sin(ang) * H, ty = by - Math.cos(ang) * H;
      tops.push([tx, ty]);
      c.strokeStyle = OUT; c.lineWidth = 4.4; c.beginPath(); c.moveTo(bx, by); c.lineTo(tx, ty); c.stroke();
      c.strokeStyle = col; c.lineWidth = 2.4; c.stroke();
    }
    if (q < 0.4 && H > 20) { // two cross bars between the pair
      for (const f of [0.42, 0.82]) {
        const [b0, b1] = pts, l = [x + b0[0] + (tops[0][0] - x - b0[0]) * f, y + b0[1] + (tops[0][1] - y - b0[1]) * f], r = [x + b1[0] + (tops[1][0] - x - b1[0]) * f, y + b1[1] + (tops[1][1] - y - b1[1]) * f];
        c.strokeStyle = OUT; c.lineWidth = 3.6; c.beginPath(); c.moveTo(l[0], l[1]); c.lineTo(r[0], r[1]); c.stroke();
        c.strokeStyle = col; c.lineWidth = 1.8; c.stroke();
      }
      if (mat === 'tech') for (const [tx, ty] of tops) c.drawImage(glowSprite('rgb(126,232,242)'), tx - 7, ty - 7, 14, 14);
    }
    c.globalAlpha = 1;
  }
  /** Upgrade: three halo rings climb the tower, the back half of each behind the sprite and the front half before it. */
  private climbRings(c: Ctx, x: number, y: number, up: number, h: number, col: string, front: boolean) {
    for (let i = 0; i < 3; i++) {
      const q = (up - i * 0.12) / 0.62;
      if (q <= 0 || q >= 1) continue;
      const e = ease(q), r = 54 - e * 22;
      c.globalAlpha = Math.sin(q * Math.PI) * 0.95;
      drawHalo(c, col, x, y + 9 - e * h * 0.95, r, r * 0.38, front);
    }
    c.globalAlpha = 1;
  }
  /** Upgrade: a column of light through the tower (taller and brighter for a final); the front pass is a faint narrow core. */
  private upBeam(c: Ctx, x: number, y: number, up: number, fin: boolean, col: string, front: boolean) {
    const D = fin ? 1.25 : 0.9, u = up / D;
    if (u >= 1) return;
    const env = Math.sin(Math.min(1, u * 5) * Math.PI * 0.5) * (1 - u * u);
    const w = (fin ? 74 : 50) * (0.6 + 0.4 * Math.min(1, u * 4)), h = (fin ? 380 : 250) * (0.55 + 0.45 * ease(Math.min(1, u * 3)));
    c.globalAlpha = env * (front ? 0.35 : 0.9);
    const ww = front ? w * 0.45 : w;
    c.drawImage(beamSprite(col), x - ww / 2, y + 16 - h, ww, h);
    c.globalAlpha = 1;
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
  /**
   * A removed tower: a sold one pops and flashes, then splits down the middle and its two halves topple outward into a
   * puff of dust (the coins fly to the counter separately); an undone one just sinks away.
   */
  private ghostDraw(c: Ctx, g: Ghost, now: number) {
    const u = (now - g.t0) / 0.6; if (u >= 1) return;
    if (g.sold && !this.reducedNow) {
      const p = Math.min(1, u / 0.14), q = Math.max(0, (u - 0.14) / 0.86), e = ease(q);
      if (q > 0.3 && !g.puffed) {
        g.puffed = true;
        this.parts.dust(g.x, g.y + 8, this.lite ? 5 : 10, 30, 'rgba(214,190,150,0.9)', 70);
        if (!this.lite) this.parts.chips(g.x, g.y - 20, 6, g.mat, 80);
      }
      const bx = this.spriteBox(g.key), wcv = this.white(g.key, bx.w, bx.h), sc = 1 + Math.sin(p * Math.PI) * 0.1;
      for (const side of [-1, 1]) {
        c.save();
        c.translate(g.x + side * (2 + e * 16), g.y + 22 + e * 24);
        c.rotate(side * e * e * 0.55);
        c.scale(g.face * sc * (1 - e * 0.2), sc * (1 - e * 0.3));
        c.beginPath(); c.rect(side < 0 ? -bx.w : 0, -bx.h - 12, bx.w, bx.h + 24); c.clip();
        c.globalAlpha = 1 - q * q * q;
        drawSprite(c, g.key, 0, 0, 122, 132);
        if (wcv) { c.globalAlpha = Math.max(0, 0.85 - u * 2.4); c.drawImage(wcv, -bx.w / 2, -bx.h, bx.w, bx.h); }
        c.restore();
      }
    } else {
      c.save(); c.beginPath(); c.rect(g.x - 90, g.y - 200, 180, 222); c.clip();
      c.globalAlpha = 1 - u;
      c.translate(g.x, g.y + 22 + ease(u) * 60); c.scale(g.face * (1 - u * 0.1), 1 - u * 0.2);
      drawSprite(c, g.key, 0, 0, 122, 132);
      c.restore();
    }
    c.globalAlpha = 1;
  }
  /** The tower being placed, hovering over its spot with its name and price above it. */
  private placeGhost(c: Ctx, b: Battle, def: string, site: { id: string; x: number; y: number }, now: number) {
    const calm = this.reducedNow, ok = b.canPlace(def, site.id) === 'ok', x = site.x, y = site.y;
    const hover = calm ? -6 : -8 + Math.sin(now * 4) * 3;
    c.fillStyle = 'rgba(30,20,40,0.22)'; c.beginPath(); c.ellipse(x, y + 8, 36 + hover * 0.6, 12, 0, 0, TAU); c.fill();
    c.globalAlpha = ok ? 0.62 + 0.14 * Math.sin(now * 5) : 0.42;
    drawSprite(c, def, x, y + 20 + hover, 120, 128);
    c.globalAlpha = 1;
    // name and price, in screen pixels
    const px = Math.max(0.9, Math.min(2.4, 1 / this.scale)), box = this.spriteBox(def);
    const name = towerName(def), cost = String(TOWER[def] ? TOWER[def].cost : '');
    c.font = `900 ${(12 * px).toFixed(1)}px Nunito, sans-serif`; c.textBaseline = 'middle'; c.textAlign = 'left';
    const nw = c.measureText(name).width, cw = c.measureText(cost).width, r = 5 * px, gap = 6 * px;
    const W = nw + gap + r * 2 + 3 * px + cw + 16 * px, Hh = 20 * px;
    const ly = Math.max(this.vy + 52 * px, y + 20 + hover - box.h - 14 * px), lx = x - W / 2;
    c.fillStyle = 'rgba(36,18,44,0.88)'; c.beginPath(); c.roundRect(lx, ly - Hh / 2, W, Hh, Hh / 2); c.fill();
    c.strokeStyle = ok ? 'rgba(255,236,170,0.9)' : 'rgba(255,130,110,0.9)'; c.lineWidth = 1.4 * px; c.stroke();
    c.fillStyle = '#fff3dc'; c.fillText(name, lx + 8 * px, ly + 0.5);
    const cx = lx + 8 * px + nw + gap + r;
    c.fillStyle = '#f6c12e'; c.beginPath(); c.arc(cx, ly, r, 0, TAU); c.fill();
    c.fillStyle = ok ? '#ffd84a' : '#ff8a7a'; c.fillText(cost, cx + r + 3 * px, ly + 0.5);
    c.textBaseline = 'alphabetic';
  }

  // ── enemies ────────────────────────────────────────────────────────────────
  // Painted enemies (figures.ts enemyLook) get their motion here: step bob, footfall squash and rocking on foot, a
  // chugging shake on wheels, a hover on a sine for flyers, rocking and a wake on water. Tinted variants come from
  // figcache (hit flash, frost, fire, shield and haste halos). Code-drawn figures (the carnival float) keep the old path.
  private enemyVis(e: Enemy, x: number, y: number, now: number, dt: number, running: boolean, b: Battle): EVis {
    let ev = this.evis.get(e.id);
    const boat = e.lane === 'water';
    if (!ev) {
      const fresh = running && now - this.viewAt > 0.5;
      ev = { ph: (e.id * 0.37) % 1, lx: x, ly: y, face: Math.cos(e.a) < 0 ? -1 : 1, fx: Math.cos(e.a), flipT: -9, lean: 0, la: e.a, born: fresh ? now : -9, trail: e.hp / e.max, hpAt: -9, lastHp: e.hp, hitAt: -9, lastHitT: e.hitT, seen: 0, x, y, role: e.role, variant: e.id % 3, boat, look: enemyLook(this.era, e.role, e.id, boat, e.role === 'boss' && this.bossAlt), buff: TINT_NONE };
      this.evis.set(e.id, ev);
      if (fresh && !this.reducedNow && !this.lite) this.parts.dust(x, y, e.role === 'boss' ? 10 : 4, e.role === 'boss' ? 16 : 5, 'rgba(240,232,214,0.75)', e.role === 'boss' ? 50 : 22);
      if (fresh && e.role === 'boss' && now - this.bossAt > 4) { this.bossAt = now; this.kick(3, 1.1); }
    }
    if (ev.boat !== boat) { ev.boat = boat; ev.look = enemyLook(this.era, e.role, e.id, boat, e.role === 'boss' && this.bossAlt); }
    const d = Math.hypot(x - ev.lx, y - ev.ly);
    const fs = this.figK * 1.05;
    if (d < 60) ev.ph += d / ((ev.look ? ev.look.stride : strideOf(e.role)) * fs);
    ev.lx = x; ev.ly = y; ev.x = x; ev.y = y; ev.seen = this.frameNo;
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
    // shielded by a guard or a formation (the sim's own test, read only), or hurried along by a boss
    if (ev.look && this.frameNo % 4 === e.id % 4) {
      ev.buff = TINT_NONE;
      if (b.shieldOf(e) < 1) ev.buff = TINT_SHIELD;
      else if (e.role !== 'boss') for (const q of b.st.enemies) if (q.role === 'boss' && q.hp > 0 && Math.hypot(q.x - e.x, q.y - e.y) < BOSS_AURA) { ev.buff = TINT_HASTE; break; }
    }
    return ev;
  }
  private drawBaked(c: Ctx, role: Role, ev: { variant: number; boat: boolean }, frame: number, pose: number, flash: boolean, fs: number) {
    const alt = role === 'boss' && this.bossAlt;
    const bk = this.figs.get(role, ev.variant, frame, pose, ev.boat, flash, alt);
    c.scale(fs, fs);
    if (bk) { const k = this.figs.scale; c.drawImage(bk.cv, -bk.ox / k, -bk.oy / k, bk.w / k, bk.h / k); }
    else paintFigure(c, { role, era: this.era, variant: ev.variant, ph: frame / FRAMES, moving: pose === POSE_WALK, boat: ev.boat, dazed: pose === POSE_DAZED, alt });
  }
  /** One prerendered sprite variant in a context already scaled to figure units (feet at the origin). */
  private blit(c: Ctx, bk: Baked, alpha: number) {
    if (alpha <= 0.01) return;
    const k = this.figs.scale;
    c.globalAlpha = alpha;
    c.drawImage(bk.cv, -bk.ox / k, -bk.oy / k, bk.w / k, bk.h / k);
  }
  /** Motion of a painted enemy this frame (step bob, squash, rocking, hover, hop, rocking boat, hit squash, spawn pop). */
  /**
   * Which posed frame of the enemy's rig to show (see rig.ts), or -1 for the still sprite: walkers, stompers and
   * hoppers step with the distance they cover; riders, gliders, hoverers and boats cycle with time.
   */
  private rigFrame(e: Enemy, ev: EVis, L: EnemyLook, now: number): number {
    if (this.reducedNow) return -1;
    const moving = e.stun <= 0 && !e.held && e.paused <= 0 && e.push <= 0;
    const frac = (x: number) => ((x % 1) + 1) % 1;
    let u: number;
    switch (L.motion) {
      case 'walk': case 'stomp': case 'hop': if (!moving) return -1; u = frac(ev.ph); break;
      case 'ride': case 'glide': u = frac(now * (moving ? 1.5 : 0.5) + e.id * 0.37); break;
      case 'hover': u = frac(now * 1.1 + e.id * 0.37); break;
      default: u = frac(now * 0.5 + e.id * 0.37);
    }
    return Math.floor(u * RIG_FRAMES) % RIG_FRAMES;
  }
  private bodyPose(e: Enemy, ev: EVis, L: EnemyLook, now: number, fs: number, tick: number, rigged = false): Pose {
    const P = this.pz, calm = this.reducedNow;
    const moving = e.stun <= 0 && !e.held && e.paused <= 0 && e.push <= 0;
    const H = L.h * fs;
    const a = ev.ph * TAU;
    const spawnU = Math.min(1, (now - ev.born) / 0.38);
    const slowK = e.slowT > 0 && e.slowF < 1 ? Math.max(0.35, e.slowF) : 1; // idle cycles slow down too
    let dy = 0, dx = 0, rot = 0, sx = 1, sy = 1;
    if (!calm) switch (L.motion) {
      case 'walk': case 'stomp': {
        const heavy = L.motion === 'stomp';
        if (moving && rigged) { dy = 0; rot = heavy ? 0.01 : 0.02; } // the rig steps, dips and leans by itself
        else if (moving) {
          const st = Math.abs(Math.sin(a)), contact = Math.pow(1 - st, 5);
          dy = -st * H * (heavy ? 0.03 : 0.05);
          sy = 1 - contact * (heavy ? 0.07 : 0.05); sx = 1 + contact * (heavy ? 0.05 : 0.035);
          rot = Math.sin(a) * (heavy ? 0.035 : 0.055) + (heavy ? 0.02 : 0.045);
        } else { const br = Math.sin(now * 2.6 * slowK + e.id); sy = 1 + br * 0.02; sx = 1 - br * 0.01; }
        break;
      }
      case 'ride':
        if (moving) { dy = -Math.abs(Math.sin(a * 2)) * H * 0.012; dx = Math.sin(now * 47 + e.id) * 0.35 * fs; rot = Math.sin(now * 29 + e.id) * 0.012; sy = 1 + Math.sin(a * 4) * 0.012; }
        else sy = 1 + Math.sin(now * 3 * slowK + e.id) * 0.008;
        break;
      case 'glide':
        if (moving) { dy = -Math.abs(Math.sin(a)) * H * 0.02; rot = 0.05 + Math.sin(a) * 0.025; }
        else sy = 1 + Math.sin(now * 2.6 * slowK + e.id) * 0.015;
        break;
      case 'hover': dy = Math.sin(now * 2.2 * slowK + e.id) * H * 0.045; rot = Math.sin(now * 1.4 * slowK + e.id) * 0.05 + (moving ? 0.04 : 0); break;
      case 'hop': {
        if (moving) {
          const u = ((ev.ph % 1) + 1) % 1, air = Math.sin(u * Math.PI);
          dy = -air * H * 0.2;
          if (rigged) { /* the spring compresses and stretches in the rig */ } else if (u < 0.1 || u > 0.94) { sy = 0.86; sx = 1.1; } else { sy = 1 + air * 0.06; sx = 1 - air * 0.03; }
        } else { const br = Math.abs(Math.sin(now * 3 * slowK + e.id)); sy = 1 - br * 0.05; sx = 1 + br * 0.03; }
        break;
      }
      case 'boat': dy = Math.sin(now * 2.4 + e.id) * fs; rot = Math.sin(now * 1.9 + e.id * 0.7) * 0.055; break;
    }
    const hit = now - ev.hitAt;
    P.sq = hit < 0.2 && !calm ? 1 - hit / 0.2 : 0;
    P.flash = calm ? 0 : hit < 0.12 && tick - e.hitT < 8 ? 0.5 * (1 - hit / 0.12) : 0; // a tint over the art, never a white blob
    const fl = (now - ev.flipT) / 0.14;
    P.turn = fl < 1 && !calm ? Math.max(0.2, Math.abs(Math.cos(fl * Math.PI))) : 1;
    P.rot = (calm ? 0 : ev.lean) + (rot + (e.stun > 0 && !calm ? Math.sin(now * 9 + e.id) * 0.08 : 0)) * ev.face;
    P.dx = dx; P.dy = dy; P.sx = sx; P.sy = sy;
    P.pop = calm || spawnU >= 1 ? 1 : 0.3 + 0.7 * backOut(spawnU);
    P.fade = Math.min(1, spawnU * (calm ? 2 : 2.5));
    P.lift = L.lift * fs;
    return P;
  }
  /** Moves the context to a posed painted enemy, in figure units with the feet at the origin. */
  private poseTo(c: Ctx, P: Pose, x: number, yy: number, face: number, fs: number) {
    c.translate(x + P.dx - face * P.sq * 2.5, yy + P.dy - P.lift);
    c.rotate(P.rot);
    c.scale(face * P.turn * P.sx * P.pop * (1 + P.sq * 0.12) * fs, P.sy * P.pop * (1 - P.sq * 0.1) * fs);
  }
  /**
   * Soft halos of shielded and hasted enemies, drawn before every body (a pre-pass) so a halo never washes over the
   * unit standing behind it.
   */
  private enemyHalos(c: Ctx, b: Battle, now: number, fs: number) {
    for (const e of b.st.enemies) {
      const ev = this.evis.get(e.id);
      if (!ev || !ev.look || ev.buff === TINT_NONE) continue;
      const fr = this.rigFrame(e, ev, ev.look, now);
      const ph = fr >= 0 ? this.figs.posed(ev.look, ev.buff, fr) : null;
      const halo = ph || this.figs.sprite(ev.look, ev.buff);
      if (!halo) continue;
      const P = this.bodyPose(e, ev, ev.look, now, fs, b.st.tick, !!ph);
      c.save();
      this.poseTo(c, P, ev.x, ev.y - (e.lane === 'elev' ? 6 : 0), ev.face, fs);
      this.blit(c, halo, P.fade * (this.reducedNow ? 0.6 : 0.55 + 0.25 * Math.sin(now * 4 + e.id)));
      c.restore();
    }
    c.globalAlpha = 1;
  }
  /** Draws a painted enemy body with its motion; returns the height of its top above the ground point (world units). */
  private paintedEnemy(c: Ctx, e: Enemy, ev: EVis, L: EnemyLook, x: number, yy: number, tick: number, now: number, fs: number): number {
    const calm = this.reducedNow;
    const fr = this.rigFrame(e, ev, L, now);
    const posed = fr >= 0 ? this.figs.posed(L, TINT_NONE, fr) : null;
    const P = this.bodyPose(e, ev, L, now, fs, tick, !!posed);
    const H = L.h * fs, W = L.w * fs, pop = P.pop, dy = P.dy;
    // ground marks: a soft shadow (fainter and smaller under flyers), or a wake behind boats
    if (L.motion === 'boat') {
      // a pale foam ring at the waterline: boats stand out from dark water and the brown banks
      c.globalAlpha = pop; c.fillStyle = 'rgba(225,242,255,0.28)'; c.strokeStyle = 'rgba(255,255,255,0.7)'; c.lineWidth = 1.6;
      c.beginPath(); c.ellipse(x, yy + 1, W * 0.44, Math.max(3, W * 0.1), 0, 0, TAU); c.fill(); c.stroke(); c.globalAlpha = 1;
      if (!calm) {
        const bx = x - ev.face * W * 0.36;
        c.strokeStyle = 'rgba(255,255,255,0.65)'; c.lineWidth = 1.6; c.lineCap = 'round';
        for (let i = 0; i < 3; i++) { const u = ((now * 1.6 + i / 3 + e.id * 0.1) % 1); const wx = bx - ev.face * u * W * 0.4, sp = (3 + u * 9) * (W / 60); c.globalAlpha = (1 - u) * 0.75 * pop; c.beginPath(); c.moveTo(wx, yy + 1 - sp); c.quadraticCurveTo(wx + ev.face * 4, yy + 1, wx, yy + 1 + sp); c.stroke(); }
        c.fillStyle = 'rgba(255,255,255,0.35)'; c.globalAlpha = pop; c.beginPath(); c.ellipse(x + ev.face * W * 0.3, yy + 1, W * 0.12, 2 * fs, 0, 0, TAU); c.fill();
        c.globalAlpha = 1;
      }
    } else {
      const air = L.motion === 'hover' ? 0.62 : L.motion === 'hop' ? 1 + dy / (H * 0.5) : 1; // a hop shrinks the shadow in the air
      const sw = Math.min(W * 0.36, H * 0.5) * air * pop;
      c.fillStyle = L.motion === 'hover' ? 'rgba(30,20,40,0.16)' : 'rgba(30,20,40,0.3)';
      c.beginPath(); c.ellipse(x, yy + 1, sw, sw * 0.3, 0, 0, TAU); c.fill();
    }
    if (e.slowT > 0 && e.slowF < 1) { const rw = Math.min(W * 0.42, H * 0.6); c.strokeStyle = 'rgba(110,180,240,0.85)'; c.fillStyle = 'rgba(80,150,220,0.2)'; c.lineWidth = 1.6; c.beginPath(); c.ellipse(x, yy + 1, rw, rw * 0.36, 0, 0, TAU); c.fill(); c.stroke(); }
    // body
    const fade = P.fade;
    c.save();
    this.poseTo(c, P, x, yy, ev.face, fs);
    const base = posed || this.figs.sprite(L, TINT_NONE);
    // tints follow the pose they cover: posed tints with a posed body, still ones with the still sprite
    const tint = (k: number) => (posed ? this.figs.posed(L, k, fr) : this.figs.sprite(L, k));
    if (base) {
      this.blit(c, base, fade);
      if (e.slowT > 0 && e.slowF < 1) { const t = tint(TINT_FROST); if (t) this.blit(c, t, 0.42 * fade); }
      if (e.burnT > 0) { const t = tint(TINT_FIRE); if (t) this.blit(c, t, (calm ? 0.3 : 0.22 + 0.16 * Math.sin(now * 23 + e.id * 3)) * fade); }
      if (P.flash > 0) { const t = tint(TINT_WHITE); if (t) this.blit(c, t, P.flash * fade); }
    } else { c.globalAlpha = fade; drawEnemySprite(c, L, 0); }
    c.restore();
    c.globalAlpha = 1;
    return (L.h + L.lift) * fs;
  }
  private enemy(c: Ctx, e: Enemy, ev: EVis, x: number, y: number, tick: number, now: number, fs: number) {
    const calm = this.reducedNow;
    const moving = e.stun <= 0 && !e.held && e.paused <= 0 && e.push <= 0;
    const rs = ROLE_SCALE[e.role] || 1;
    const water = e.lane === 'water';
    const spawnA = Math.min(1, (now - ev.born) / 0.4);
    let yy = y;
    if (e.lane === 'elev') { c.fillStyle = 'rgba(30,20,40,0.2)'; c.beginPath(); c.ellipse(x, y + 14, 12 * rs, 4, 0, 0, TAU); c.fill(); yy -= 6; }
    let topH: number;
    if (ev.look) topH = this.paintedEnemy(c, e, ev, ev.look, x, yy, tick, now, fs);
    else {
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
      // some bosses are taller than the rest: the float's sun mask
      const topU = e.role === 'boss' && this.bossAlt ? (this.era === 'renaissance' ? 104 : 98) * rs : e.role === 'boss' && this.era === 'norse' ? 90 * rs : figureTop(e.role);
      topH = topU * fs + (water ? 5 * fs : 0);
    }
    // status overlays
    const top = yy - topH;
    const mid = ev.look ? yy - topH * 0.45 : (yy + top) / 2;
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
    const f = Math.max(0, e.hp / e.max);
    if (e.role === 'boss') this.bossBar(x, top, f, ev.trail, fs, spawnA);
    else if (f < 1) {
      // sized in screen pixels with a floor so it reads on a phone (and a little thicker on short screens)
      const k = Math.min(1.4, fs), px = 1 / this.scale, ph = this.h < 500 ? 1.2 : 1;
      const h = Math.max(3.4 * k, 3.6 * px) * ph, w = Math.max((e.role === 'heavy' ? 24 : 18) * k, (e.role === 'heavy' ? 26 : 20) * px);
      this.bars.push({ x, by: top - 4 - h, w, h, f, trail: ev.trail, a: 1 });
    }
    if (e.form) { c.fillStyle = '#f3ead8'; c.strokeStyle = OUT; c.lineWidth = 1.2; c.beginPath(); c.moveTo(x, top - 17); c.lineTo(x + 5, top - 11); c.lineTo(x - 5, top - 11); c.closePath(); c.fill(); c.stroke(); }
  }
  /** A small rounded, outlined health bar coloured by what is left (green, amber, red), with a pale drain trail. */
  private healthBar(c: Ctx, x: number, by: number, w: number, h: number, f: number, trail: number) {
    const x0 = x - w / 2, px = 1 / this.scale, pd = 1.3 * px;
    // a dark backing with a thin pale rim, so the bar stands out on brown towers and rocks alike
    c.fillStyle = 'rgba(0,0,0,0.55)'; c.beginPath(); c.roundRect(x0 - pd, by - pd, w + pd * 2, h + pd * 2, (h + pd * 2) / 2); c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.85)'; c.lineWidth = px; c.stroke();
    if (trail > f) { c.fillStyle = '#fff1c4'; c.beginPath(); c.roundRect(x0, by, w * Math.min(1, trail), h, h / 2); c.fill(); }
    c.fillStyle = hpColour(f);
    c.beginPath(); c.roundRect(x0, by, Math.max(h, w * f), h, h / 2); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.38)'; c.fillRect(x0 + h / 2, by + h * 0.15, Math.max(0, w * f - h), Math.max(1, h * 0.3));
  }
  /**
   * A boss: a wider bar over it (kept inside the view when it enters at an edge) and the screen-space boss bar with its
   * name, top centre under the HUD (bossHudDraw).
   */
  private bossBar(x: number, top: number, f: number, trail: number, fs: number, a: number) {
    const px = 1 / this.scale;
    const w = Math.max(44 * Math.min(1.3, fs), 44 * px), h = Math.max(4.5 * Math.min(1.3, fs), 4.5 * px) * (this.h < 500 ? 1.2 : 1);
    const l = this.vx + (this.pad.l + 6) * px + w / 2, r = this.vx + (this.w - this.pad.r - 6) * px - w / 2;
    const bx = r > l ? Math.max(l, Math.min(r, x)) : x;
    this.bars.push({ x: bx, by: Math.max(top - 6 * px, this.vy + 30 * px), w, h, f, trail, a });
    if (!this.bossHud || f > this.bossHud.f) this.bossHud = { f, trail, a };
  }
  private bossName() { return (!this.bossAlt && BOSS_PLAIN_NAME[this.era]) || eraRoleName(this.era, 'boss'); }
  /**
   * Screen space: the boss bar, centred over the free part of the screen and pushed below any HUD box above it, and a
   * name banner that pops in when a boss arrives.
   */
  private bossHudDraw(c: Ctx, now: number, calm: boolean) {
    const bh = this.bossHud;
    const d = this.dpr; c.setTransform(d, 0, 0, d, 0, 0);
    const L = this.pad.l, R = this.w - this.pad.r, cx = (L + R) / 2;
    const name = this.bossName();
    if (bh) {
      const bw = Math.max(120, Math.min(300, (R - L) * 0.46)), bh2 = this.h < 500 ? 9 : 10;
      let y = 22; // the bar's top; the name plate sits above it
      for (const q of this.avoid) if (q.r > cx - bw / 2 - 8 && q.l < cx + bw / 2 + 8) y = Math.max(y, q.b + 22);
      if (y > this.h * 0.45) y = 22; // nowhere free at the top: overlap rather than sink into the field
      c.globalAlpha = bh.a;
      c.font = '900 12px Nunito, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      const tag = txt('badge.boss').toUpperCase(), tw = c.measureText(name).width;
      c.font = '900 9px Nunito, sans-serif'; const gw = c.measureText(tag).width;
      const pw = tw + gw + 30, x0 = cx - pw / 2, py = y - 18;
      c.fillStyle = 'rgba(28,12,34,0.9)'; c.beginPath(); c.roundRect(x0, py, pw, 16, 8); c.fill();
      c.strokeStyle = 'rgba(255,214,106,0.9)'; c.lineWidth = 1.2; c.stroke();
      c.fillStyle = '#c2372f'; c.beginPath(); c.roundRect(x0 + 3, py + 3, gw + 10, 10, 5); c.fill();
      c.fillStyle = '#fff3dc'; c.fillText(tag, x0 + 8 + gw / 2, py + 8.5);
      c.font = '900 12px Nunito, sans-serif'; c.fillStyle = '#ffd36a'; c.fillText(name, x0 + gw + 19 + tw / 2, py + 8.5);
      // the bar itself, in screen pixels, on a dark plate with a gold rim; a crowned disc caps its left end
      c.fillStyle = 'rgba(28,12,34,0.9)'; c.beginPath(); c.roundRect(cx - bw / 2 - 5, y - 4, bw + 10, bh2 + 8, (bh2 + 8) / 2); c.fill();
      c.strokeStyle = 'rgba(255,214,106,0.85)'; c.lineWidth = 1.2; c.stroke();
      const s0 = this.scale; this.scale = 1;
      this.healthBar(c, cx + 6, y, bw - 12, bh2, bh.f, bh.trail);
      this.scale = s0;
      c.fillStyle = 'rgba(30,12,30,0.5)'; for (let i = 1; i < 4; i++) c.fillRect(cx + 6 - (bw - 12) / 2 + ((bw - 12) * i) / 4 - 0.5, y + 1.5, 1, bh2 - 3);
      const dx = cx - bw / 2 - 2, dy = y + bh2 / 2, pulse = calm ? 0 : Math.max(0, Math.sin(now * 4)) * 0.08;
      c.save(); c.translate(dx, dy); c.scale(1 + pulse, 1 + pulse);
      c.fillStyle = '#c2372f'; c.strokeStyle = '#ffd36a'; c.lineWidth = 1.5; c.beginPath(); c.arc(0, 0, 9, 0, TAU); c.fill(); c.stroke();
      c.fillStyle = '#ffd36a'; c.strokeStyle = 'rgba(40,10,20,0.9)'; c.lineWidth = 1; c.beginPath(); c.moveTo(-5.5, 3.5); c.lineTo(-5.5, -3); c.lineTo(-2.7, 0); c.lineTo(0, -4.5); c.lineTo(2.7, 0); c.lineTo(5.5, -3); c.lineTo(5.5, 3.5); c.closePath(); c.fill(); c.stroke();
      c.restore();
      c.globalAlpha = 1;
    }
    // arrival banner: a ribbon with the boss's name, popping in and fading after two seconds
    const u = (now - this.bossAt) / 2.2;
    if (u >= 0 && u < 1) {
      const a = u < 0.12 ? u / 0.12 : u > 0.75 ? (1 - u) / 0.25 : 1, k = calm ? 1 : 0.7 + 0.3 * backOut(Math.min(1, u / 0.18));
      const y = Math.round(this.h * 0.3);
      c.save(); c.translate(cx, y); c.scale(k, k); c.globalAlpha = a;
      c.font = '900 22px Nunito, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      const w = Math.min(R - L - 20, c.measureText(name).width + 70);
      c.fillStyle = 'rgba(28,12,34,0.88)'; c.beginPath(); c.moveTo(-w / 2 - 14, 0); c.lineTo(-w / 2, -19); c.lineTo(w / 2, -19); c.lineTo(w / 2 + 14, 0); c.lineTo(w / 2, 19); c.lineTo(-w / 2, 19); c.closePath(); c.fill();
      c.strokeStyle = '#c2372f'; c.lineWidth = 2.5; c.stroke();
      c.font = '900 10px Nunito, sans-serif'; c.fillStyle = '#ff8a78'; c.fillText(txt('badge.boss').toUpperCase(), 0, -9);
      c.font = '900 18px Nunito, sans-serif'; c.lineWidth = 4; c.lineJoin = 'round'; c.strokeStyle = 'rgba(40,10,20,0.95)'; c.strokeText(name, 0, 6); c.fillStyle = '#ffd36a'; c.fillText(name, 0, 6);
      c.restore();
    }
    c.globalAlpha = 1; c.textBaseline = 'alphabetic';
  }
  /** The kill burst: dust, a soft white poof rising and a ring; bigger for heavies and bosses. */
  private deathPoof(x: number, y: number, role: string, L: EnemyLook | null, boat: boolean) {
    const P = this.parts, big = role === 'boss' ? 3 : role === 'heavy' ? 1.6 : 1;
    const fs = this.figK * 1.05, h = L ? L.h * fs : 36 * fs, z = (L ? L.lift * fs : 0) + h * 0.35;
    if (!boat) P.dust(x, y, Math.round(5 * big), 6 * big, 'rgba(245,236,214,0.85)', 30 * big);
    const n = this.lite ? 3 : Math.round(5 + big * 2);
    for (let i = 0; i < n; i++) {
      const q = (i / n) * TAU + P.rnd() * 0.6;
      P.add(PK.Puff, x + Math.cos(q) * 4 * big, y, { z: z + Math.sin(q) * h * 0.2, vx: Math.cos(q) * 34 * big, vy: Math.sin(q) * 10, vz: 18 + P.rnd() * 22, life: 0.45 + P.rnd() * 0.25, size: (4 + P.rnd() * 3) * Math.sqrt(big), grow: 14, col: boat ? 'rgba(235,246,255,0.9)' : 'rgba(255,252,244,0.92)', drag: 3 });
    }
    P.add(PK.Ring, x, y, { z: 1, life: 0.4, size: 8 * big, grow: 60 * Math.sqrt(big), col: boat ? 'rgba(220,240,255,0.8)' : 'rgba(255,246,222,0.8)' });
    if (!this.lite) P.sparks(x, y, z, Math.round(4 * big), '#fff1a0', 90 * Math.sqrt(big));
    if (role === 'boss') P.debris(x, y, 18, '#6b4a2c', 140, 20);
  }
  private corpse(c: Ctx, k: Corpse, now: number, fs: number) {
    const u = (now - k.t0) / 0.75; if (u >= 1) return;
    if (k.look) { this.paintedCorpse(c, k, k.look, u, fs); return; }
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
  /** A painted enemy's death: a white flash and a quick pop, then it squashes flat and fades (flyers drop first). */
  private paintedCorpse(c: Ctx, k: Corpse, L: EnemyLook, u: number, fs: number) {
    const calm = this.reducedNow;
    const fade = calm ? 1 - u : 1 - Math.max(0, (u - 0.25) / 0.5);
    if (fade <= 0) return;
    const q = ease(Math.min(1, Math.max(0, u - 0.06) / 0.3));
    const popK = !calm && u < 0.06 ? 1 + (u / 0.06) * 0.08 : 1;
    const sy = calm ? 1 : popK * (1 - 0.62 * q), sx = calm ? 1 : popK * (1 + 0.32 * q);
    const lift = L.lift * fs * (calm ? 1 : 1 - ease(Math.min(1, u / 0.3)));
    c.save();
    c.translate(k.x, k.y - lift);
    c.scale(k.face * sx, sy);
    c.scale(fs, fs);
    const base = this.figs.sprite(L, TINT_NONE);
    if (base) {
      this.blit(c, base, fade);
      const wh = this.figs.sprite(L, TINT_WHITE);
      if (wh && !calm) this.blit(c, wh, Math.max(0, 0.9 - u * 3.2) * fade);
    } else { c.globalAlpha = fade; drawEnemySprite(c, L, 0); }
    c.restore(); c.globalAlpha = 1;
  }

  // ── projectiles and beams ─────────────────────────────────────────────────
  private shots(c: Ctx, b: Battle, v: BattleView, now: number) {
    const lag = (1 - v.alpha) * DT;
    const vis = this.ambientShots(b, now), all = vis.length ? [...b.st.shots, ...vis] : b.st.shots;
    for (const sh of all) {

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
        { // the projectile itself: an energy orb or a steam ball travelling from the tower to the drop point
          const ox = sh.x + (sh.tx - sh.x) * u, oy = sh.y + (sh.ty - sh.y) * u - Math.sin(u * Math.PI) * (sh.k === 'press' ? 40 : 14), cl = sh.k === 'pulse' ? '110,230,245' : lvl >= 2 ? BRANCH_RGB[Math.max(0, br)] : '245,245,245', rr = (6 + lvl * 1.6) * big;
          c.fillStyle = `rgba(${cl},0.35)`; c.beginPath(); c.arc(ox, oy, rr * 1.9, 0, TAU); c.fill(); c.fillStyle = `rgba(${cl},0.95)`; c.beginPath(); c.arc(ox, oy, rr, 0, TAU); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(ox, oy, rr * 0.4, 0, TAU); c.fill();
        }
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
      if (lvl >= 1 && !this.reducedNow) { const col = lvl >= 2 ? BRANCH[Math.max(0, br)] : '#ffe08a'; c.fillStyle = hexA(col, lvl >= 2 ? 0.35 : 0.28); c.beginPath(); c.arc(p.x, p.y, (lvl >= 2 ? 9 : 6.5) * big, 0, TAU); c.fill(); if (lvl >= 2 && !this.lite) { c.globalAlpha = 0.5; c.drawImage(glowSprite(col), p.x - 16 * big, p.y - 16 * big, 32 * big, 32 * big); c.globalAlpha = 1; } }
      // trail
      if (!this.reducedNow && u > 0.02) {
        const tc = lvl >= 2 ? `rgba(${BRANCH_RGB[Math.max(0, br)]},` : sh.k === 'pot' || sh.k === 'firearrow' ? 'rgba(255,170,60,' : sh.k === 'rocket' ? 'rgba(255,214,110,' : sh.k === 'water' ? 'rgba(150,205,250,' : sh.k === 'ball' || sh.k === 'boulder' || sh.k === 'rock' || sh.k === 'stone' ? 'rgba(235,228,215,' : sh.k === 'musket' || sh.k === 'shell' ? 'rgba(255,236,170,' : 'rgba(255,255,255,';
        c.lineCap = 'round';
        const nT = 4 + lvl * 2; for (let i = 1; i <= nT; i++) { const qa = pos(Math.max(0, u - i * 0.035)), qb = pos(Math.max(0, u - (i - 1) * 0.035)); c.strokeStyle = tc + ((lvl >= 2 ? 0.7 : 0.5) * (1 - i / (nT + 1))) + ')'; c.lineWidth = (sh.k === 'ball' || sh.k === 'boulder' ? 5 : 2.6) * big * (1 - i / (nT + 2)); c.beginPath(); c.moveTo(qa.x, qa.y); c.lineTo(qb.x, qb.y); c.stroke(); }
      }
      const x = p.x, y = p.y;
      // trail particles: smoke behind cannonballs and boulders, embers behind fire
      if (!this.reducedNow && !this.lite && !this.busy && u > 0.04 && u < 0.97 && (this.frameNo + sh.from) % 3 === 0 && this.parts.count < 240) {
        const P = this.parts;
        if (sh.k === 'ball' || sh.k === 'shell' || sh.k === 'boulder') P.add(PK.Puff, x, y + 30, { z: 30, vz: 8, vx: (P.rnd() - 0.5) * 8, life: 0.5, size: (sh.k === 'boulder' ? 4.5 : 2.8) * big, grow: 8, col: sh.k === 'shell' ? 'rgba(120,112,108,0.55)' : 'rgba(214,208,198,0.6)', drag: 1 });
        else if (sh.k === 'firearrow' || sh.k === 'pot') P.add(PK.Ember, x, y + 20, { z: 20, vz: 16, vx: (P.rnd() - 0.5) * 18, life: 0.42, size: 1.9, col: P.rnd() < 0.5 ? '#ffb040' : '#ff7a2a', drag: 1 });
        else if (sh.k === 'water' && P.rnd() < 0.5) P.add(PK.Ember, x, y + 10, { z: 10, vz: -20, vx: (P.rnd() - 0.5) * 24, g: 200, life: 0.35, size: 1.6, col: '#cfeaff', drag: 0.5 });
      }
      const nv = lvl >= 1 && VOLLEY.has(sh.k) && !this.lite ? 1 + lvl : 1; // more missiles per shot at higher tiers
      for (let vi = 0; vi < nv; vi++) {
      const x = vi ? pos(Math.max(0, u - vi * 0.05)).x + Math.cos(ang + 1.57) * (vi % 2 ? 6 : -6) : p.x, y = vi ? pos(Math.max(0, u - vi * 0.05)).y + Math.sin(ang + 1.57) * (vi % 2 ? 6 : -6) : p.y;
      if (vi && u < vi * 0.05) continue;
      switch (sh.k) {
        case 'thorn': { // a barbed green spike
          c.save(); c.translate(x, y); c.rotate(ang); c.scale(big, big);
          c.fillStyle = '#5f8f3a'; c.strokeStyle = OUT; c.lineWidth = 1.2; c.beginPath(); c.moveTo(7, 0); c.lineTo(-3, -3); c.lineTo(-2, 0); c.lineTo(-3, 3); c.closePath(); c.fill(); c.stroke();
          c.fillStyle = '#c9e08a'; c.fillRect(-1, -0.7, 5, 1.4); c.restore(); break;
        }
        case 'tar': { // a lobbed blob of black tar with a drip
          const r = 6 * big; c.fillStyle = '#1e1a22'; c.strokeStyle = OUT; c.lineWidth = 1.2; c.beginPath(); c.ellipse(x, y, r, r * 0.85, 0, 0, TAU); c.fill(); c.stroke();
          c.beginPath(); c.ellipse(x - 1, y + r * 0.9 + (this.reducedNow ? 0 : Math.sin(now * 14) * 1), 1.8, 3, 0, 0, TAU); c.fill();
          c.fillStyle = 'rgba(255,255,255,0.4)'; c.beginPath(); c.arc(x - r * 0.35, y - r * 0.35, r * 0.25, 0, TAU); c.fill(); break;
        }
        case 'bomb': { // a finned bomb dropped from a plane
          c.save(); c.translate(x, y); c.rotate(ang + 1.2); c.scale(big, big);
          c.fillStyle = '#3b4048'; c.strokeStyle = OUT; c.lineWidth = 1.3; c.beginPath(); c.ellipse(0, 0, 7, 3.6, 0, 0, TAU); c.fill(); c.stroke();
          c.fillStyle = '#c2372f'; c.beginPath(); c.moveTo(-6, 0); c.lineTo(-10, -4); c.lineTo(-8, 0); c.lineTo(-10, 4); c.closePath(); c.fill(); c.restore(); break;
        }
        case 'zap': case 'pulse': case 'press': case 'signal': { // pulse bolt, energy orb, steam ball, flare
          const col = sh.k === 'zap' || sh.k === 'pulse' ? '110,230,245' : sh.k === 'press' ? '245,245,245' : '255,120,80', r = (sh.k === 'zap' ? 3.2 : 6.5) * big;
          c.fillStyle = `rgba(${col},0.35)`; c.beginPath(); c.arc(x, y, r * 2, 0, TAU); c.fill();
          c.fillStyle = `rgba(${col},0.95)`; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
          c.fillStyle = '#fff'; c.beginPath(); c.arc(x, y, r * 0.45, 0, TAU); c.fill();
          if (sh.k === 'zap') { c.strokeStyle = `rgba(${col},0.9)`; c.lineWidth = 2.4; c.lineCap = 'round'; c.beginPath(); c.moveTo(x - Math.cos(ang) * 12, y - Math.sin(ang) * 12); c.lineTo(x, y); c.stroke(); }
          break;
        }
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
          if (sh.k === 'boulder' || sh.k === 'rock' || sh.k === 'stone') { const a = this.reducedNow ? 0 : now * (sh.k === 'stone' ? 16 : 9) + sh.from; c.strokeStyle = 'rgba(60,50,40,0.6)'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6); c.lineTo(x + Math.cos(a + 2) * r * 0.4, y + Math.sin(a + 2) * r * 0.4); c.stroke(); }
        }
      }
      }
    }
  }
  private ambLast = new Map<number, number>();
  private vshots: { k: string; x: number; y: number; tx: number; ty: number; at: number; dur: number; from: number }[] = [];
  /**
   * Visual-only missiles for towers that never shoot in the sim: traps, blockers and patrols hurl a period-matched
   * missile at the first enemy in reach. Uses wall-clock phase only (no sim state, no sim RNG) and returns Shot-shaped records.
   */
  private ambientShots(b: Battle, now: number) {
    const out: { k: string; x: number; y: number; tx: number; ty: number; t: number; dur: number; id: number; from: number; dmg: number; burst: boolean; n: number; vis: boolean }[] = [];
    if (this.reducedNow) { this.vshots.length = 0; return out; }
    const st = b.st;
    if (st.phase === 'wave' && this.vshots.length < 20) for (const t of st.towers) {
      const k = AMBIENT[t.def]; if (!k) continue;
      const per = (this.busy ? 1.6 : 1.1) * (t.lvl >= 1 ? 0.85 : 1), idx = Math.floor(now / per + t.id * 0.37);
      if (this.ambLast.get(t.id) === idx) continue;
      this.ambLast.set(t.id, idx);
      const R = Math.max(60, b.rangeOf(t) || 110); let best: Enemy | null = null, bd = R * R;
      for (const e of st.enemies) { if (e.hp <= 0) continue; const dx = e.x - t.x, dy = e.y - t.y, dd = dx * dx + dy * dy; if (dd < bd) { bd = dd; best = e; } }
      if (!best) continue;
      const dist = Math.sqrt(bd), g = t.pats && t.pats[0] && TOWER[t.def].kind === 'patrol' ? t.pats[0] : null;
      const ox = g ? g.x : t.x, oy = g ? g.y - 14 : t.y - 40;
      this.vshots.push({ k, x: ox, y: oy, tx: best.x, ty: best.y, at: now, dur: Math.max(0.12, dist / (k === 'musket' ? 900 : k === 'zap' ? 800 : 480)), from: t.id });
      const tv = this.tvis.get(t.id); if (tv) tv.muzzle = now;
    }
    this.vshots = this.vshots.filter((q) => { if (now - q.at < q.dur) return true; this.impact(q.k, q.tx, q.ty, false, 0); return false; });
    const lag = (1 - 1) * DT; void lag;
    for (const q of this.vshots) out.push({ k: q.k, x: q.x, y: q.y, tx: q.tx, ty: q.ty, t: now - q.at, dur: q.dur, id: 0, from: q.from, dmg: 0, burst: false, n: 0, vis: true });
    return out;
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
        if (!this.reducedNow) { const gs = 16 + bm.n * 12 + flick * 3; c.globalAlpha = 0.7; c.drawImage(glowSprite('rgb(255,120,70)'), bm.a - gs, bm.b - 14 - gs, gs * 2, gs * 2); c.globalAlpha = 1; }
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

  // ── gate glow and screen overlays ─────────────────────────────────────────
  /** A warm glow breathing round the gate; it turns red and quickens when the gate is low. */
  private gateGlow(c: Ctx, b: Battle, now: number, calm: boolean) {
    const g = b.map.gate, st = b.st;
    const f = st.health / Math.max(1, st.healthMax), low = f < 0.35;
    const p = calm ? 0.5 : 0.5 + 0.5 * Math.sin(now * (low ? 5 : 1.6));
    const hit = Math.max(0, 1 - (now - this.gateHit) / 0.5);
    const R = 110 + p * 14;
    c.globalAlpha = (low ? 0.32 : 0.22) + p * 0.12 + hit * 0.4;
    c.drawImage(glowSprite(low || hit > 0 ? 'rgb(255,90,70)' : 'rgb(255,214,130)'), g.x - R, g.y - 40 - R * 0.7, R * 2, R * 1.4);
    c.globalAlpha = 1;
  }
  /** A vignette in one colour (clear centre, coloured edges), baked once and stretched over the screen. */
  private vignette(col: string): HTMLCanvasElement {
    let cv = this.vign.get(col);
    if (cv) return cv;
    cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const g = cv.getContext('2d')!, gr = g.createRadialGradient(64, 64, 30, 64, 64, 92);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,1)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    g.globalCompositeOperation = 'source-in'; g.fillStyle = col; g.fillRect(0, 0, 128, 128);
    this.vign.set(col, cv);
    return cv;
  }
  /** Screen-space moments: red edges when the gate is hit, a dark closing-in when a boss arrives, a light sweep at wave start. */
  private overlays(c: Ctx, now: number, calm: boolean) {
    const d = this.dpr, W = this.w, H = this.h;
    c.setTransform(d, 0, 0, d, 0, 0);
    if (this.amb.night && !this.lite) { c.globalAlpha = 0.42; c.drawImage(this.vignette('rgb(18,20,58)'), -W * 0.06, -H * 0.1, W * 1.12, H * 1.2); }
    const bu = now - this.bossAt;
    if (bu >= 0 && bu < 2.6) {
      const a = (bu < 0.35 ? bu / 0.35 : bu < 1.6 ? 1 : 1 - (bu - 1.6)) * (calm ? 0.45 : 0.85);
      c.globalAlpha = a; c.drawImage(this.vignette('rgb(24,8,30)'), 0, -H * 0.04, W, H * 1.08);
    }
    const gu = (now - this.gateFlashAt) / 0.6;
    if (gu >= 0 && gu < 1 && !calm) { const q = Math.max(0, (gu - 0.12) / 0.88); c.globalAlpha = 0.9 * (1 - q) * (1 - q); c.drawImage(this.vignette('rgb(225,30,30)'), 0, -H * 0.04, W, H * 1.08); }
    const wu = (now - this.waveAt) / 0.85;
    if (wu >= 0 && wu < 1 && !calm && !this.lite) {
      const x = -W * 0.3 + wu * W * 1.6, bw = Math.max(90, W * 0.16);
      const gr = c.createLinearGradient(x - bw, 0, x + bw, 0);
      gr.addColorStop(0, 'rgba(255,246,210,0)'); gr.addColorStop(0.5, 'rgba(255,246,210,0.22)'); gr.addColorStop(1, 'rgba(255,246,210,0)');
      c.globalAlpha = Math.sin(wu * Math.PI);
      c.save(); c.transform(1, 0, -0.35, 1, H * 0.17, 0); c.fillStyle = gr; c.fillRect(x - bw, 0, bw * 2, H); c.restore();
    }
    c.globalAlpha = 1;
  }

  // ── gate health ────────────────────────────────────────────────────────────
  private gateChip(c: Ctx, b: Battle, now: number, calm: boolean) {
    const st = b.st, g = b.map.gate;
    if (this.gateHealth < 0) this.gateHealth = st.health;
    this.gateHealth += (st.health - this.gateHealth) * 0.15;
    const hit = now - this.gateHit;
    // drawn at a steady size on screen (about 64 x 22 px on a phone, a little larger on big screens)
    const k = Math.max(0.9, Math.min(2.4, 0.86 / this.scale));
    const shk = hit < 0.45 && !calm ? Math.sin(hit * 50) * 3 * k * (1 - hit / 0.45) : 0;
    const w = 66 * k, hh = 22 * k;
    const x = Math.min(g.x - 20, this.vx + (this.w - this.pad.r) / this.scale - w / 2 - 8 / this.scale) + shk;
    const y = Math.max(g.y - 84 - hh / 2, this.vy + this.pad.t / this.scale + hh / 2 + 6 / this.scale);
    const f = Math.max(0, Math.min(1, st.health / Math.max(1, st.healthMax))), fs = Math.max(0, Math.min(1, this.gateHealth / Math.max(1, st.healthMax)));
    const red = hit < 0.6, low = f <= 0.25;
    const x0 = x - w / 2, y0 = y - hh / 2;
    // low gate: a red ring breathes out from the chip
    if (low && !calm) { const q = (now * 1.1) % 1; c.strokeStyle = `rgba(240,90,60,${0.75 * (1 - q)})`; c.lineWidth = 2.5 * k; c.beginPath(); c.roundRect(x0 - q * 7 * k, y0 - q * 5 * k, w + q * 14 * k, hh + q * 10 * k, hh / 2 + q * 5 * k); c.stroke(); }
    // plate: dark plum (red when just hit) with a gold rim and a soft drop shadow
    c.fillStyle = 'rgba(20,10,26,0.35)'; c.beginPath(); c.roundRect(x0, y0 + 2 * k, w, hh, hh / 2); c.fill();
    c.fillStyle = red ? '#8a2230' : '#3e1a38'; c.beginPath(); c.roundRect(x0, y0, w, hh, hh / 2); c.fill();
    c.strokeStyle = red ? '#ffd0b8' : '#f2c46a'; c.lineWidth = 1.6 * k; c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.12)'; c.beginPath(); c.roundRect(x0 + 2 * k, y0 + 1.5 * k, w - 4 * k, hh * 0.42, hh * 0.3); c.fill();
    // gate badge on the left: a round enamel disc with a little arched door, beating when the gate is low
    const bxc = x0 + hh / 2, bs = (low && !calm ? 1 + 0.12 * Math.max(0, Math.sin(now * 7)) : 1) * (red && !calm ? 1.12 : 1);
    c.save(); c.translate(bxc, y); c.scale(bs * k, bs * k);
    c.fillStyle = low ? '#ffb2a2' : '#f3e2bf'; c.strokeStyle = '#2a1226'; c.lineWidth = 1.4; c.beginPath(); c.arc(0, 0, 9.5, 0, TAU); c.fill(); c.stroke();
    c.fillStyle = '#d8432e'; c.beginPath(); c.moveTo(-5, 6); c.lineTo(-5, -1); c.arc(0, -1, 5, Math.PI, 0); c.lineTo(5, 6); c.closePath(); c.fill(); c.stroke();
    c.strokeStyle = '#2a1226'; c.lineWidth = 1; c.beginPath(); c.moveTo(0, -5.5); c.lineTo(0, 6); c.moveTo(-5, 1.5); c.lineTo(5, 1.5); c.stroke();
    c.restore();
    // bar: a pale trail drains behind the colour; ticks split it into quarters
    const bx = x0 + hh + 2 * k, bw = w - hh - 7 * k, by = y - 3.5 * k, bh = 7 * k;
    c.fillStyle = 'rgba(0,0,0,0.45)'; c.beginPath(); c.roundRect(bx, by, bw, bh, bh / 2); c.fill();
    if (fs > f) { c.fillStyle = '#fff1c4'; c.beginPath(); c.roundRect(bx, by, bw * fs, bh, bh / 2); c.fill(); }
    c.fillStyle = hpColour(f); c.beginPath(); c.roundRect(bx, by, Math.max(bh, bw * f), bh, bh / 2); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.4)'; c.fillRect(bx + bh / 2, by + bh * 0.18, Math.max(0, bw * f - bh), bh * 0.28);
    c.fillStyle = 'rgba(30,12,30,0.55)'; for (let i = 1; i < 4; i++) c.fillRect(bx + (bw * i) / 4 - 0.5 * k, by + 1 * k, 1 * k, bh - 2 * k);
    // the number, outlined so it reads over the bar
    c.font = `900 ${(10.5 * k).toFixed(1)}px Nunito, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.lineWidth = 3 * k; c.strokeStyle = 'rgba(30,12,30,0.95)';
    c.strokeText(String(st.health), bx + bw / 2, y + 0.5 * k); c.fillStyle = '#ffffff'; c.fillText(String(st.health), bx + bw / 2, y + 0.5 * k);
    c.textBaseline = 'alphabetic';
  }

  /** A rising label (wave reward, gate damage): screen-pixel sized with a dark outline and soft shadow so it reads on any ground. */
  private floater(f: Fx, text: string, y0: number, u: number, reduced: boolean, fill: string, edge: string) {
    const c = this.ctx, px = 1 / this.scale, k = this.labelK * (reduced ? 1 : 0.7 + 0.3 * backOut(Math.min(1, f.t / 0.2)));
    const a = u < 0.6 ? 1 : 1 - (u - 0.6) / 0.4;
    const y = y0 - (f.slot || 0) * 22 * px - (reduced ? 0 : ease(u) * 34 * px);
    c.globalAlpha = a; c.font = `900 ${(17 * k).toFixed(1)}px Nunito, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillText(text, f.x + 1.2 * px, y + 2 * px);
    c.lineWidth = 5 * k; c.strokeStyle = edge; c.strokeText(text, f.x, y);
    c.fillStyle = fill; c.fillText(text, f.x, y);
    c.globalAlpha = 1; c.textBaseline = 'alphabetic';
  }
  private effects(c: Ctx, dt: number, now: number, reduced: boolean) {
    for (const f of this.fx) {
      f.t += dt;
      const u = Math.min(1, f.t / f.dur), inv = 1 - u;
      switch (f.type) {
        case 'hit': c.fillStyle = `rgba(255,255,255,${inv * 0.9})`; c.beginPath(); c.arc(f.x, f.y - 14, 3 + u * 6, 0, TAU); c.fill(); break;
        case 'burst': { const r = (f.a || 50) * (0.4 + 0.6 * ease(u)); const col = f.s === 'rocket' ? ['255,90,90', '255,211,106', '126,224,255', '181,138,217'][Math.floor(f.x + f.y) & 3] : f.s === 'horn' ? '255,214,90' : f.s === 'water' ? '150,205,250' : f.s === 'pot' ? '255,150,50' : f.s === 'pulse' ? '90,220,240' : f.s === 'press' ? '235,235,235' : f.s === 'ball' || f.s === 'shell' ? '255,190,90' : '230,205,160'; c.strokeStyle = `rgba(${col},${inv})`; c.lineWidth = 5 * inv + 1; c.beginPath(); c.arc(f.x, f.y, r, 0, TAU); c.stroke(); if (u < 0.3 && (f.s === 'ball' || f.s === 'shell' || f.s === 'pot')) { c.fillStyle = `rgba(255,236,170,${1 - u / 0.3})`; c.beginPath(); c.arc(f.x, f.y - 6, (f.a || 50) * 0.35, 0, TAU); c.fill(); } break; }
        case 'gatehit': { c.strokeStyle = `rgba(230,60,50,${inv})`; c.lineWidth = 5; c.beginPath(); c.arc(f.x, f.y - 20, 12 + u * 40, 0, TAU); c.stroke(); this.floater(f, '-' + (f.n || 1), f.y - 40, u, reduced, '#ff8a78', 'rgba(60,8,18,0.95)'); break; }
        case 'place': { // the landing shock ring arrives when the dropped tower touches down
          const q = Math.max(0, (f.t - 0.28) / (f.dur - 0.28)); if (q <= 0) break;
          c.strokeStyle = `rgba(245,236,214,${1 - q})`; c.lineWidth = 4 * (1 - q) + 1; c.beginPath(); c.ellipse(f.x, f.y + 8, 30 + ease(q) * 46, 12 + ease(q) * 18, 0, 0, TAU); c.stroke(); break;
        }
        case 'sell': case 'undo': c.strokeStyle = `rgba(245,236,214,${inv})`; c.lineWidth = 4; c.beginPath(); c.ellipse(f.x, f.y + 6, 30 + u * 34, 12 + u * 14, 0, 0, TAU); c.stroke(); break;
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
          else if (f.s === 'bolt') { // a heavy ballista bolt streaks along the line with a wake
            const q = Math.min(1, u * 3), ex = f.x + (f.a! - f.x) * q, ey = f.y + (f.b! - f.y) * q, an = Math.atan2(f.b! - f.y, f.a! - f.x);
            c.save(); c.translate(ex, ey); c.rotate(an); c.strokeStyle = OUT; c.lineWidth = 5; c.beginPath(); c.moveTo(-22, 0); c.lineTo(0, 0); c.stroke(); c.strokeStyle = '#8a6a45'; c.lineWidth = 3; c.stroke();
            c.fillStyle = '#c9ced6'; c.beginPath(); c.moveTo(8, 0); c.lineTo(0, -4); c.lineTo(0, 4); c.closePath(); c.fill(); c.strokeStyle = OUT; c.lineWidth = 1; c.stroke(); c.fillStyle = '#2f5fd0'; c.fillRect(-24, -3, 5, 6); c.restore();
          }
          break;
        }
        case 'stun': case 'snare': case 'block': c.strokeStyle = `rgba(255,243,160,${inv})`; c.lineWidth = 2.5; c.beginPath(); c.arc(f.x, f.y - 14, 8 + u * 10, 0, TAU); c.stroke(); break;
        case 'detour': c.strokeStyle = `rgba(52,183,201,${inv})`; c.lineWidth = 6 * inv + 1; c.beginPath(); c.arc(f.x, f.y, (f.a || 100) * u, 0, TAU); c.stroke(); break;
        case 'mark': c.strokeStyle = `rgba(255,225,74,${inv})`; c.lineWidth = 3; c.beginPath(); c.arc(f.x, f.y - 16, 26 - u * 12, 0, TAU); c.stroke(); break;
        case 'runner': { const x = f.x + (f.a! - f.x) * u, y = f.y + (f.b! - f.y) * u; c.fillStyle = '#f6c12e'; c.strokeStyle = OUT; c.lineWidth = 1.5; c.beginPath(); c.arc(x, y - 30 - Math.sin(u * 3.14) * 30, 6, 0, TAU); c.fill(); c.stroke(); break; }
        case 'boss_call': case 'boss_split': c.strokeStyle = `rgba(194,55,47,${inv})`; c.lineWidth = 5; c.beginPath(); c.arc(f.x, f.y - 30, 20 + u * 90, 0, TAU); c.stroke(); break;
        case 'guard_down': c.fillStyle = `rgba(245,236,214,${inv})`; c.beginPath(); c.arc(f.x, f.y - 10 - u * 14, 8 * inv + 2, 0, TAU); c.fill(); break;
        case 'money': { // pops in, rises and fades; sized in screen pixels so it reads on a phone
          // starts above the tower and its name tag (which hangs over the tower top), one line up per earlier label here
          const px = 1 / this.scale, k = (reduced ? 1 : 0.6 + 0.4 * backOut(Math.min(1, f.t / 0.22))) * this.labelK;
          const up = reduced ? 0 : ease(u) * 46 * px, gain = (f.n || 0) > 0;
          const y = Math.max(this.vy + (this.pad.t + 26) * px, f.y - 112 - 36 * px - (f.slot || 0) * 22 * px) - up;
          const a = u < 0.65 ? 1 : 1 - (u - 0.65) / 0.35;
          c.globalAlpha = a; c.font = `900 ${(15 * k).toFixed(1)}px Nunito, sans-serif`; c.textAlign = 'left'; c.textBaseline = 'middle';
          const tw = c.measureText(f.s!).width, r = 6.5 * k, x0 = f.x - (tw + r * 2 + 3 * k) / 2;
          if (gain) { // a coin for rewards
            c.fillStyle = '#9a6a16'; c.beginPath(); c.arc(x0 + r, y + 1, r, 0, TAU); c.fill();
            c.fillStyle = '#f6c12e'; c.beginPath(); c.arc(x0 + r, y, r * 0.9, 0, TAU); c.fill();
            c.fillStyle = '#fff3b0'; c.fillRect(x0 + r - 0.8 * k, y - r * 0.5, 1.6 * k, r);
          } else { // spending: the supplies crate, as on the HUD and the rail
            const h = r * 0.95;
            c.fillStyle = '#5a3412'; c.fillRect(x0 - 0.5 * k, y - h - 0.5 * k + 1, r * 2 + k, h * 2 + k);
            c.fillStyle = '#c98a3e'; c.fillRect(x0 + 0.6 * k, y - h + 0.6 * k, r * 2 - 1.2 * k, h * 2 - 1.2 * k);
            c.strokeStyle = '#7a4a1c'; c.lineWidth = 1.3 * k; c.beginPath();
            c.moveTo(x0 + 0.6 * k, y); c.lineTo(x0 + r * 2 - 0.6 * k, y);
            c.moveTo(x0 + 1.2 * k, y - h + 1.2 * k); c.lineTo(x0 + r * 2 - 1.2 * k, y + h - 1.2 * k); c.stroke();
          }
          c.lineWidth = 4.5 * k; c.lineJoin = 'round'; c.strokeStyle = gain ? 'rgba(74,44,10,0.95)' : 'rgba(60,26,50,0.92)'; c.strokeText(f.s!, x0 + r * 2 + 3 * k, y + 0.5);
          c.fillStyle = gain ? '#ffd84a' : '#fff1dc'; c.fillText(f.s!, x0 + r * 2 + 3 * k, y + 0.5);
          c.textBaseline = 'alphabetic'; c.globalAlpha = 1;
          break;
        }
        case 'text': this.floater(f, f.s!, f.y - 40, u, reduced, '#ffe27a', 'rgba(52,22,8,0.95)'); break;
      }
    }
    this.fx = this.fx.filter((f) => f.t < f.dur);
  }
}

/** Pixel density cap in lite mode (full mode caps at 2). */
const LITE_DPR = 1.4;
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

// ── enemy drawing helpers ────────────────────────────────────────────────────
/** Ease out with a small overshoot (spawn pop-in). */
function backOut(u: number) { const k = 1.9; const v = u - 1; return 1 + (k + 1) * v * v * v + k * v * v; }
/** Health colour: green when full, amber at half, red when nearly gone. */
const HP_COL: string[] = [];
function hpColour(f: number): string {
  const i = Math.round(Math.max(0, Math.min(1, f)) * 24);
  return HP_COL[i] || (HP_COL[i] = `hsl(${Math.round((i / 24) * 110)},${78 - Math.round((i / 24) * 10)}%,${50 + Math.round((i / 24) * 4)}%)`);
}
