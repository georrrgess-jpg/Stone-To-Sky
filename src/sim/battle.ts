// Deterministic battle simulation. Fixed 30 Hz steps, plain-JSON state, no rendering.
// The renderer and UI read `st` and drain `events`; they never change the outcome.
import type { Badge, Lane, Priority, ProofKey, Role, SiteDef, TStats, WaveDef, WaveGroup } from '../types';
import {
  ENEMY, GUARD_AURA, GUARD_SHIELD, MARK_BONUS, BOSS_AURA, BOSS_HASTE, FORMATION_R, FORMATION_SHIELD, ERAS, ERA_HP,
  ARMOR_FLOOR, FAST_SPEED, STUN_IMMUNE, SLOW_FLOOR, PUSH_CAP, PUSH_HALF, PUSH_SHARE, STUCK_LEAK, WAVE_LIMIT, EARLY_WAVE_HP, BOAT_GAP, DIFFICULTY, Difficulty,
} from '../data/eras';
import { TOWER, statsOf } from '../data/towers';
import { BuiltMap, Route, grantAfter, nearestOn, posAt } from '../data/maps';

export const DT = 1 / 30;
export const TIDE_PERIOD = 9;
/**
 * Game speeds. Speed only changes how many fixed steps the UI runs per real second
 * (3x = three DT steps per DT of real time; the UI's frame loop already accumulates
 * `dt * speed` and caps steps per frame). Every timer in the sim counts game time (DT per step),
 * so 1x, 2x and 3x give identical battles.
 */
export const SPEEDS = [1, 2, 3] as const;
/** Most waves that can run at once: the current one plus two called early. */
export const MAX_OPEN_WAVES = 3;
/** Seconds into a wave after which the next one may be called early even if it is still spawning. */
export const EARLY_AFTER = 12;
/** Seconds between calling a wave early and its first group setting out. */
export const EARLY_GAP = 1;
const PUSH_DECAY = Math.pow(0.5, DT / PUSH_HALF);
/** Road distance (px) before a streetcar crossing in which units stop while the car passes. */
export const CROSS_BAND = 34;

export type Mode = 'story' | 'replay' | 'test' | 'run' | 'weekly' | 'preview';
export interface BattleConfig {
  mapId: string; mode: Mode; seed: number;
  roster: string[];
  waves?: WaveDef[];
  start?: number; health?: number; hpMul?: number;
  /** story / replay only; absent = normal (see DIFFICULTY in data/eras.ts) */
  difficulty?: Difficulty;
  noProject?: boolean; noGrant?: boolean;
  preset?: { tower: string; site: string; lvl?: number; branch?: number }[];
  openSites?: string[];
  boons?: string[];
  testTower?: string;
  runId?: string; leg?: number;
  challengeId?: string;
  /** Valley Builder perks (meta/valley.ts). Only story and replay battles use them; see perksOf. */
  perks?: BattlePerks;
}
/** Small permanent bonuses from the home valley's buildings. Shares are fractions (0.05 = 5%). */
export interface BattlePerks {
  start?: number;   // share of the map's starting supplies added at the start (rounded to 5)
  grant?: number;   // share added to each wave grant
  dmg?: number;     // share added to all tower damage
  health?: number;  // extra gate health
  sells?: number;   // sales per battle that refund in full
}
/** The perks a battle actually uses: tower tests, weeklies, runs and previews stay perk-free so they stay fair. */
/** Difficulty numbers a battle uses: story and replay only (tests, weeklies, runs and previews stay fair). */
export function difficultyOf(cfg: BattleConfig) {
  return DIFFICULTY[(cfg.mode === 'story' || cfg.mode === 'replay') && cfg.difficulty && DIFFICULTY[cfg.difficulty] ? cfg.difficulty : 'normal'];
}
export function perksOf(cfg: BattleConfig): BattlePerks {
  return cfg.perks && (cfg.mode === 'story' || cfg.mode === 'replay') ? cfg.perks : {};
}

export interface Guard { hp: number; x: number; y: number; r: number; s: number; down: number; held: number[]; on: boolean }
export interface Patrol { x: number; y: number; s: number; a: number }
export interface Tower {
  id: number; def: string; site: string; x: number; y: number; lvl: number; branch: number; prio: Priority;
  cd: number; spent: number; builtWave: number; fresh: boolean; free: boolean;
  links: number[]; mode: number;
  rr: number; rs: number; rx: number; ry: number; s0: number; s1: number; straight: number;
  guards: Guard[]; pats: Patrol[]; snares: { id: number; t: number }[];
  ramp: number; rampId: number; queue: { t: number; n: number; x: number; y: number; id: number }[];
  uses: number; idle: number; bonus: number; bonusT: number; boostT: number;
  parked: number; moves: number; midMove: number;
  kills: number; dealt: number; shotAt: number; aim: number; dim: boolean;
}
export interface Enemy {
  id: number; role: Role; r: number; s: number; hp: number; max: number; spd: number; leak: number; power: number;
  slowF: number; slowT: number; stun: number; burn: number; burnT: number; mark: number;
  held: number; x: number; y: number; a: number; lane: Lane; form: boolean; push: number;
  forked: boolean; pauseAt: number; paused: number; split: boolean; zt: number[]; wave: number; hitT: number;
  /** stun immunity left (s) · decaying push-back total (px) · tower that set the burn · least road left so far · seconds without progress */
  stunImm: number; pushAcc: number; burnBy: number; prog: number; still: number;
}
/** A spawn order: time on the battle clock, role, road, hit points, formation, wave index. */
export interface Spawn { t: number; role: Role; r: number; hp: number; form: boolean; w: number }
/** A running wave: index, battle-clock start, early-call bonus it paid. */
export interface OpenWave { w: number; t0: number; bonus: number }
/** Damage meter line: health actually removed and kills, per tower id (kept after a sale) or 'hazard'. */
export interface DmgEntry { def: string; dmg: number; kills: number }
export interface Shot { k: string; x: number; y: number; tx: number; ty: number; t: number; dur: number; id: number; from: number; dmg: number; burst: boolean; n: number }
export interface Patch { x: number; y: number; r: number; dps: number; t: number; from: number }
export interface Purchase { kind: 'build' | 'up' | 'final' | 'switch'; tower: number; cost: number; prevBranch?: number }
export interface Leak { wave: number; role: Role; route: number; cost: number }

export interface State {
  v: number; cfg: BattleConfig;
  tick: number; wave: number; phase: 'plan' | 'wave' | 'won' | 'lost';
  waveT: number; spawnIdx: number; spawns: Spawn[];
  /** waves running now, oldest first (more than one after an early call) */
  open: OpenWave[];
  /** damage meter: key = tower id (as text) or 'hazard' */
  dmg: Record<string, DmgEntry>;
  /** enemy roles that have appeared in this battle (a 'newRole' event marks each first sighting) */
  seen: Role[];
  supplies: number; health: number; healthMax: number; rng: number; nextId: number;
  towers: Tower[]; enemies: Enemy[]; shots: Shot[]; patches: Patch[];
  project: number; projectDue: boolean; projectTower: number; freeMove: number;
  sitesOpen: string[]; channel: number; reserve: number; blackout: string;
  tideT: number; tide: number;
  purchases: Purchase[]; freeSwitch: number; extraLink: number;
  /** full-refund sales left (Valley Builder market perk); absent in older saves = 0 */
  freeSells?: number;
  stats: { leaks: Leak[]; spent: number; sold: number; kills: number; maxTowers: number; dupKind: boolean; usedSupport: boolean; finals: number; retries: number; early: number; proofs: Record<string, number> };
}

/**
 * Events for the renderer, UI and audio. Besides the long-standing ones: 'newRole' (s = role, first sighting in this
 * battle), 'early' (n = wave called early, a = bonus supplies), 'wave_clear' (n = wave, a = grant; one per wave, also
 * while a later wave is still running), 'kill' / 'leak' carry the enemy id.
 */
export interface SimEvent { type: string; x?: number; y?: number; a?: number; b?: number; id?: number; s?: string; n?: number }

/** Damage a hit does through armor: at least ARMOR_FLOOR of it always lands. */
export function mitigate(hit: number, armor: number): number {
  return Math.max(ARMOR_FLOOR * hit, hit - Math.max(0, armor));
}
/** Base armor points of a role (before the era scale). */
export const roleArmor = (role: Role): number => ENEMY[role].armor || 0;
/** Preview badges for a role (route-independent ones; 'boat' depends on the road). */
export function roleBadges(role: Role): Badge[] {
  const out: Badge[] = [];
  if (roleArmor(role) > 0) out.push('armored');
  if (ENEMY[role].speed >= FAST_SPEED) out.push('fast');
  if (role === 'boss') out.push('boss');
  return out;
}
const STATE_V = 2;
/** Fill fields added after a battle was saved (save v1 battles) so it loads and plays on. */
export function normalizeState(st: State): State {
  const a = st as any;
  if (!a.open) a.open = st.phase === 'wave' ? [{ w: st.wave, t0: 0, bonus: 0 }] : [];
  if (!a.dmg) a.dmg = {};
  if (!a.seen) a.seen = Array.from(new Set(st.enemies.map((e) => e.role)));
  if (st.stats.early === undefined) st.stats.early = 0;
  for (const sp of st.spawns) if ((sp as any).w === undefined) sp.w = st.wave;
  for (const e of st.enemies) {
    const x = e as any;
    if (x.stunImm === undefined) { e.stunImm = 0; e.pushAcc = 0; e.burnBy = 0; e.still = 0; e.prog = 1e9; }
  }
  st.v = STATE_V;
  return st;
}

const PROJ_SPEED: Record<string, number> = { stone: 430, arrow: 620, javelin: 520, musket: 1500, ball: 520, shell: 900, net: 560, axe: 560, firearrow: 620, water: 700 };

function rnd(st: State): number {
  let t = (st.rng = (st.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export class Battle {
  st!: State;
  map: BuiltMap;
  routes: Route[];
  waves: WaveDef[];
  events: SimEvent[] = [];
  snapshot: string | null = null;   // start of the current wave
  midSnapshot: string | null = null; // just before the building project was chosen
  hpMul: number;
  /** era scale for armor points (armor grows with enemy toughness between eras) */
  armorMul = 1;
  /** tower damage factor from the Valley Builder forge perk (1 = none) */
  dmgMul = 1;

  constructor(map: BuiltMap, cfg: BattleConfig, saved?: State) {
    this.map = map;
    this.routes = map.built;
    this.waves = cfg.waves || map.waves;
    const dif = difficultyOf(saved ? saved.cfg : cfg);
    this.hpMul = (cfg.hpMul ?? map.hpMul) * dif.hp;
    this.armorMul = ERA_HP[map.era] || 1;
    this.dmgMul = 1 + Math.max(0, perksOf(saved ? saved.cfg : cfg).dmg || 0);
    if (saved) { this.st = normalizeState(saved); return; }
    const perks = perksOf(cfg);
    const boons = cfg.boons || [];
    const health = Math.max(1, Math.round((cfg.health ?? map.health) * dif.health)) + (boons.includes('gate') ? 3 : 0) + Math.max(0, Math.floor(perks.health || 0));
    this.st = {
      v: STATE_V, cfg, tick: 0, wave: 0, phase: 'plan', waveT: 0, spawnIdx: 0, spawns: [], open: [], dmg: {}, seen: [],
      supplies: (dif.start === 1 ? (cfg.start ?? map.start) : Math.round(((cfg.start ?? map.start) * dif.start) / 5) * 5) + (boons.includes('supply') ? 60 : 0) + Math.round(((cfg.start ?? map.start) * Math.max(0, perks.start || 0)) / 5) * 5, health, healthMax: health, rng: cfg.seed | 0, nextId: 1,
      towers: [], enemies: [], shots: [], patches: [],
      project: -1, projectDue: false, projectTower: 0, freeMove: boons.includes('move') ? 1 : 0,
      sitesOpen: (cfg.openSites || map.sites.map((s) => s.id)).slice(), channel: 0, reserve: map.rule === 'blackout' ? 1 : 0, blackout: '',
      tideT: 0, tide: 0, purchases: [], freeSwitch: 1 + (boons.includes('swap') ? 1 : 0), extraLink: boons.includes('link') ? 1 : 0,
      stats: { leaks: [], spent: 0, sold: 0, kills: 0, maxTowers: 0, dupKind: false, usedSupport: false, finals: 0, retries: 0, early: 0, proofs: {} },
    };
    if ((perks.sells || 0) >= 1) this.st.freeSells = Math.floor(perks.sells!);
    for (const p of cfg.preset || []) {
      const t = this.place(p.tower, p.site, true);
      if (t) { t.lvl = p.lvl || 0; t.branch = p.branch ?? -1; t.fresh = false; this.refresh(t); }
    }
    this.st.purchases = [];
  }

  // ── helpers ────────────────────────────────────────────────────────────────
  get totalWaves() { return this.waves.length; }
  site(id: string): SiteDef | undefined { return this.map.sites.find((s) => s.id === id) || this.map.projectSites.find((s) => s.id === id); }
  towerAt(siteId: string): Tower | undefined { return this.st.towers.find((t) => t.site === siteId); }
  tower(id: number): Tower | undefined { return this.st.towers.find((t) => t.id === id); }
  stats(t: Tower): TStats { return statsOf(t.def, t.lvl, t.branch); }
  emit(e: SimEvent) { if (this.events.length < 400) this.events.push(e); }
  proof(t: Tower, key: ProofKey, n = 1) {
    if (t.lvl < 2) return;
    const f = TOWER[t.def].finals[t.branch];
    if (!f || f.proof !== key) return;
    this.st.stats.proofs[f.id] = (this.st.stats.proofs[f.id] || 0) + n;
  }
  activeRoutes(waveIdx: number): string[] {
    const one = (i: number) => { const w = this.waves[Math.min(i, this.waves.length - 1)]; return w && w.routes ? w.routes : this.map.routes.map((r) => r.id); };
    const st = this.st;
    if (st && st.open && st.open.length > 1 && waveIdx === st.wave) return Array.from(new Set(st.open.flatMap((o) => one(o.w))));
    return one(waveIdx);
  }
  routeIndex(id: string) { const i = this.map.routes.findIndex((r) => r.id === id); return i < 0 ? 0 : i; }

  rangeOf(t: Tower): number {
    let r = this.stats(t).range;
    const pr = this.st.project >= 0 && this.map.projects ? this.map.projects[this.st.project] : null;
    if (pr && pr.type === 'range' && Math.hypot(pr.x - t.x, pr.y - t.y) < 190) r *= 1 + (pr.amount || 0.25);
    return r;
  }
  linkCap(t: Tower): number {
    const d = TOWER[t.def];
    let n = this.stats(t).links || 0;
    if (t.free) n = Math.max(n, 2);
    return n + (d.kind === 'support' ? this.st.extraLink : 0);
  }
  supportOf(t: Tower): Tower | undefined { return this.st.towers.find((s) => TOWER[s.def].kind === 'support' && s.links.includes(t.id)); }

  /** What a tower would cover from a spot: reach, and the road stretches inside it. */
  coverage(defId: string, x: number, y: number, lvl = 0, branch = -1): { range: number; spans: { r: number; a: number; b: number }[]; total: number; cx: number; cy: number } {
    const s = statsOf(defId, lvl, branch);
    const range = Math.min(s.range, 600);
    const d = TOWER[defId];
    const onRoad = d.kind === 'zone' || (d.kind === 'burst' && (s.pulse || s.uses !== undefined));
    const reach = onRoad ? (s.radius || 60) : range;
    if (onRoad) { // these work from the nearest bit of road
      let best = 1e9, bx = x, by = y;
      for (const r of this.routes) { const n = nearestOn(r, x, y); if (n.d < best) { best = n.d; bx = n.x; by = n.y; } }
      x = bx; y = by;
    }
    const spans: { r: number; a: number; b: number }[] = [];
    let total = 0;
    this.routes.forEach((r, ri) => {
      let from = -1;
      for (let d = 0; d <= r.len; d += 12) {
        const p = posAt(r, d);
        const inside = Math.hypot(p.x - x, p.y - y) <= reach;
        if (inside && from < 0) from = d;
        if ((!inside || d + 12 > r.len) && from >= 0) { spans.push({ r: ri, a: from, b: d }); total += d - from; from = -1; }
      }
    });
    return { range: reach, spans, total, cx: x, cy: y };
  }

  private refresh(t: Tower) {
    const s = this.stats(t);
    const d = TOWER[t.def];
    // nearest road point and the stretch within reach
    let best = 1e9;
    this.routes.forEach((r, ri) => {
      if (!this.activeRoutes(this.st.wave).includes(r.id) && this.routes.length > 1) return;
      const n = nearestOn(r, t.x, t.y);
      const lane = this.laneAt(ri, n.s);
      if (!d.hits.includes(lane) && d.kind !== 'support') return;
      if (n.d < best) { best = n.d; t.rr = ri; t.rs = n.s; t.rx = n.x; t.ry = n.y; }
    });
    if (best > 1e8) { const n = nearestOn(this.routes[0], t.x, t.y); t.rr = 0; t.rs = n.s; t.rx = n.x; t.ry = n.y; }
    const r = this.routes[t.rr];
    const range = this.rangeOf(t);
    let s0 = t.rs, s1 = t.rs;
    while (s0 > 0) { const p = posAt(r, s0 - 12); if (Math.hypot(p.x - t.x, p.y - t.y) > range) break; s0 -= 12; }
    while (s1 < r.len) { const p = posAt(r, s1 + 12); if (Math.hypot(p.x - t.x, p.y - t.y) > range) break; s1 += 12; }
    t.s0 = Math.max(0, s0); t.s1 = Math.min(r.len - 20, s1);
    const a = posAt(r, t.s0), b = posAt(r, t.s1);
    t.straight = t.s1 - t.s0 > 40 ? Math.min(1, Math.hypot(b.x - a.x, b.y - a.y) / (t.s1 - t.s0)) : 0;
    t.straight = Math.max(0, (t.straight - 0.8) / 0.2);
    // crews
    if (d.kind === 'block' || d.support === 'guardpost') {
      const want = d.support === 'guardpost' ? 1 : s.guards || 1;
      while (t.guards.length < want) t.guards.push({ hp: s.ghp || 10, x: t.rx, y: t.ry, r: t.rr, s: t.rs, down: 0, held: [], on: true });
      while (t.guards.length > want) { const g = t.guards.pop()!; this.release(g); }
      if (!s.speed && d.support !== 'guardpost') t.guards.forEach((g, i) => { const gs = Math.max(10, t.rs - i * 24); const p = posAt(r, gs); g.r = t.rr; g.s = gs; g.x = p.x; g.y = p.y; });
    }
    if (d.kind === 'patrol') {
      const want = s.guards || 1;
      while (t.pats.length < want) t.pats.push({ x: t.rx, y: t.ry, s: t.rs, a: 0 });
      while (t.pats.length > want) t.pats.pop();
    }
    t.moves = s.move || 0;
  }

  laneAt(ri: number, s: number): Lane {
    const r = this.routes[ri];
    for (const [a, b] of r.water) if (s >= a && s <= b) return 'water';
    for (const [a, b] of r.elev) if (s >= a && s <= b) return 'elev';
    return 'land';
  }

  // ── player actions ─────────────────────────────────────────────────────────
  canPlace(defId: string, siteId: string): 'ok' | 'taken' | 'closed' | 'cost' | 'roster' {
    if (!this.st.cfg.roster.includes(defId)) return 'roster';
    if (!this.st.sitesOpen.includes(siteId)) return 'closed';
    if (this.towerAt(siteId)) return 'taken';
    if (this.st.supplies < TOWER[defId].cost) return 'cost';
    return 'ok';
  }
  place(defId: string, siteId: string, free = false): Tower | null {
    const site = this.site(siteId);
    if (!site) return null;
    if (!free && this.canPlace(defId, siteId) !== 'ok') return null;
    const d = TOWER[defId];
    const t: Tower = {
      id: this.st.nextId++, def: defId, site: siteId, x: site.x, y: site.y, lvl: 0, branch: -1,
      prio: d.kind === 'burst' ? 'crowd' : 'first', cd: 0.3, spent: free ? 0 : d.cost, builtWave: this.st.wave, fresh: this.st.phase !== 'wave', free,
      links: [], mode: 0, rr: 0, rs: 0, rx: site.x, ry: site.y, s0: 0, s1: 0, straight: 0,
      guards: [], pats: [], snares: [], ramp: 0, rampId: 0, queue: [], uses: 0, idle: 0, bonus: 0, bonusT: 0, boostT: 0,
      parked: 0, moves: 0, midMove: 0, kills: 0, dealt: 0, shotAt: -99, aim: 0, dim: false,
    };
    this.st.towers.push(t);
    this.refresh(t);
    if (!free) { this.st.supplies -= d.cost; this.st.stats.spent += d.cost; this.st.purchases.push({ kind: 'build', tower: t.id, cost: d.cost }); }
    if (d.kind === 'support') { this.st.stats.usedSupport = this.st.stats.usedSupport || !free; this.autoLink(t); }
    else for (const s of this.st.towers) if (TOWER[s.def].kind === 'support' && s.links.length < this.linkCap(s)) this.autoLink(s);
    const kinds = this.st.towers.filter((x) => !x.free).map((x) => x.def);
    if (new Set(kinds).size !== kinds.length) this.st.stats.dupKind = true;
    this.st.stats.maxTowers = Math.max(this.st.stats.maxTowers, this.st.towers.filter((x) => !x.free).length);
    this.emit({ type: 'place', x: t.x, y: t.y, id: t.id, s: d.material });
    return t;
  }
  private autoLink(sup: Tower) {
    const cap = this.linkCap(sup);
    const range = this.rangeOf(sup);
    const cands = this.st.towers
      .filter((t) => TOWER[t.def].kind !== 'support' && !this.supportOf(t) && Math.hypot(t.x - sup.x, t.y - sup.y) <= range)
      .sort((a, b) => Math.hypot(a.x - sup.x, a.y - sup.y) - Math.hypot(b.x - sup.x, b.y - sup.y));
    for (const c of cands) { if (sup.links.length >= cap) break; sup.links.push(c.id); }
  }
  /** Link or unlink a tower to a support building. Each tower takes one support. */
  toggleLink(supId: number, towerId: number): boolean {
    const sup = this.tower(supId), t = this.tower(towerId);
    if (!sup || !t || TOWER[sup.def].kind !== 'support' || TOWER[t.def].kind === 'support') return false;
    const i = sup.links.indexOf(towerId);
    if (i >= 0) { sup.links.splice(i, 1); this.emit({ type: 'link', x: t.x, y: t.y }); return true; }
    if (Math.hypot(t.x - sup.x, t.y - sup.y) > this.rangeOf(sup)) return false;
    const other = this.supportOf(t);
    if (other) other.links.splice(other.links.indexOf(towerId), 1);
    if (sup.links.length >= this.linkCap(sup)) sup.links.shift();
    sup.links.push(towerId);
    this.emit({ type: 'link', x: t.x, y: t.y });
    return true;
  }
  upgradeCost(t: Tower): number { const d = TOWER[t.def]; return t.lvl === 0 ? d.upCost : t.lvl === 1 ? d.finalCost : 0; }
  canUpgrade(t: Tower): boolean { const d = TOWER[t.def]; return d.kind !== 'support' && t.lvl < 2 && this.st.supplies >= this.upgradeCost(t); }
  upgrade(id: number, branch = -1): boolean {
    const t = this.tower(id);
    if (!t || !this.canUpgrade(t)) return false;
    if (t.lvl === 1 && branch !== 0 && branch !== 1) return false;
    const cost = this.upgradeCost(t);
    this.st.supplies -= cost; this.st.stats.spent += cost; t.spent += cost;
    if (t.lvl === 0) { t.lvl = 1; this.st.purchases.push({ kind: 'up', tower: id, cost }); this.emit({ type: 'upgrade', x: t.x, y: t.y, id }); }
    else { t.lvl = 2; t.branch = branch; this.st.stats.finals++; this.st.purchases.push({ kind: 'final', tower: id, cost }); this.emit({ type: 'final', x: t.x, y: t.y, id }); }
    this.refresh(t);
    return true;
  }
  switchCost(t: Tower): number { return this.st.freeSwitch > 0 ? 0 : Math.round(TOWER[t.def].finalCost * 0.25); }
  switchBranch(id: number): boolean {
    const t = this.tower(id);
    if (!t || t.lvl < 2 || this.st.phase !== 'plan') return false;
    const cost = this.switchCost(t);
    if (this.st.supplies < cost) return false;
    if (cost === 0) this.st.freeSwitch--; else { this.st.supplies -= cost; this.st.stats.spent += cost; }
    this.st.purchases.push({ kind: 'switch', tower: id, cost, prevBranch: t.branch });
    t.branch = t.branch === 0 ? 1 : 0; t.ramp = 0;
    this.refresh(t);
    this.emit({ type: 'final', x: t.x, y: t.y, id });
    return true;
  }
  /** Purchases made in this planning break refund in full; anything older returns 75%, rounded down. Purchases made during a wave have fought: 75%. */
  sellValue(t: Tower): number {
    if (t.fresh || (this.st.freeSells || 0) > 0) return t.spent;
    const now = this.st.phase !== 'plan' ? 0 : this.st.purchases.filter((p) => p.tower === t.id && (p.kind === 'up' || p.kind === 'final')).reduce((a, p) => a + p.cost, 0);
    return Math.floor((t.spent - now) * 0.75) + now;
  }
  sell(id: number): boolean {
    const t = this.tower(id);
    if (!t || t.free) return false;
    this.st.supplies += this.sellValue(t);
    if (!t.fresh) { this.st.stats.sold++; if ((this.st.freeSells || 0) > 0) this.st.freeSells!--; }
    this.removeTower(t);
    this.st.purchases = this.st.purchases.filter((p) => p.tower !== id);
    this.emit({ type: 'sell', x: t.x, y: t.y });
    return true;
  }
  private removeTower(t: Tower) {
    for (const g of t.guards) this.release(g);
    this.st.towers = this.st.towers.filter((x) => x !== t);
    for (const s of this.st.towers) { const i = s.links.indexOf(t.id); if (i >= 0) s.links.splice(i, 1); }
  }
  /** Undo the latest purchase of this planning break for a full refund. */
  canUndo(): boolean { return this.st.phase === 'plan' && this.st.purchases.length > 0; }
  undo(): boolean {
    if (!this.canUndo()) return false;
    const p = this.st.purchases.pop()!;
    const t = this.tower(p.tower);
    if (!t) return false;
    this.st.supplies += p.cost; this.st.stats.spent -= p.cost;
    if (p.kind === 'build') this.removeTower(t);
    else if (p.kind === 'up') { t.lvl = 0; t.spent -= p.cost; this.refresh(t); }
    else if (p.kind === 'final') { t.lvl = 1; t.branch = -1; t.spent -= p.cost; this.st.stats.finals--; this.refresh(t); }
    else if (p.kind === 'switch') { t.branch = p.prevBranch ?? 0; if (p.cost === 0) this.st.freeSwitch++; this.refresh(t); }
    this.emit({ type: 'undo', x: t.x, y: t.y });
    return true;
  }
  canMove(t: Tower): boolean {
    if (t.free) return false;
    if (this.st.phase === 'plan') return this.st.freeMove > 0 || t.moves > 0;
    if (this.st.phase !== 'wave') return false;
    if (t.def !== 'railcart') return false;
    const shed = this.supportOf(t);
    return (t.lvl === 2 && t.branch === 0 && t.midMove === 0) || (!!shed && TOWER[shed.def].support === 'trainshed' && shed.uses === 0);
  }
  move(id: number, siteId: string): boolean {
    const t = this.tower(id), site = this.site(siteId);
    if (!t || !site || !this.canMove(t) || this.towerAt(siteId) || !this.st.sitesOpen.includes(siteId)) return false;
    if (this.st.phase === 'plan') { if (t.moves > 0) t.moves--; else this.st.freeMove--; }
    else { const shed = this.supportOf(t); if (t.lvl === 2 && t.branch === 0 && t.midMove === 0) t.midMove = 1; else if (shed) shed.uses = 1; }
    t.site = siteId; t.x = site.x; t.y = site.y; t.parked = 0; t.ramp = 0;
    for (const g of t.guards) this.release(g);
    const keep = t.moves;
    this.refresh(t); t.moves = keep;
    for (const s of this.st.towers) if (s.links.includes(t.id) && Math.hypot(t.x - s.x, t.y - s.y) > this.rangeOf(s)) s.links.splice(s.links.indexOf(t.id), 1);
    this.proof(t, 'moved');
    this.emit({ type: 'place', x: t.x, y: t.y, id: t.id, s: TOWER[t.def].material });
    return true;
  }
  setPriority(id: number, p: Priority) { const t = this.tower(id); if (t) t.prio = p; }
  setMode(id: number, mode: number) { const t = this.tower(id); if (t) { t.mode = mode; this.emit({ type: 'link', x: t.x, y: t.y }); } }
  setChannel(i: number) { if (this.st.phase === 'plan' && this.map.channels) { this.st.channel = i; this.emit({ type: 'project' }); } }
  useReserve(): boolean { if (this.st.reserve > 0 && this.st.blackout) { this.st.reserve--; this.st.blackout = ''; this.emit({ type: 'unlock' }); return true; } return false; }

  // ── building projects ──────────────────────────────────────────────────────
  projectReady(): boolean { return this.st.projectDue && this.st.project < 0 && this.st.phase === 'plan'; }
  chooseProject(i: number) {
    if (!this.map.projects || this.st.phase !== 'plan' || this.projectLocked()) return;
    if (this.st.project >= 0) this.undoProject();
    if (!this.midSnapshot) this.midSnapshot = JSON.stringify(this.st);
    const p = this.map.projects[i];
    this.st.project = i; this.st.projectDue = false;
    if (p.type === 'sites') { for (const s of p.sites || []) if (!this.st.sitesOpen.includes(s)) this.st.sitesOpen.push(s); this.st.freeMove += 1; }
    if (p.type === 'wall') { this.st.health += p.amount || 5; this.st.healthMax += p.amount || 5; }
    if (p.type === 'link') {
      const sup = ERAS[this.map.era].support;
      const t: Tower = {
        id: this.st.nextId++, def: sup, site: '', x: p.x, y: p.y, lvl: 0, branch: -1, prio: 'first', cd: 0, spent: 0, builtWave: this.st.wave, fresh: false, free: true,
        links: [], mode: 0, rr: 0, rs: 0, rx: p.x, ry: p.y, s0: 0, s1: 0, straight: 0, guards: [], pats: [], snares: [], ramp: 0, rampId: 0, queue: [],
        uses: 0, idle: 0, bonus: 0, bonusT: 0, boostT: 0, parked: 0, moves: 0, midMove: 0, kills: 0, dealt: 0, shotAt: -99, aim: 0, dim: false,
      };
      this.st.towers.push(t); this.refresh(t); this.autoLink(t); this.st.projectTower = t.id;
    }
    this.emit({ type: 'project', x: p.x, y: p.y });
  }
  /** Reversible until the next wave starts. */
  undoProject() {
    const i = this.st.project;
    if (i < 0 || !this.map.projects || this.st.phase !== 'plan' || this.projectLocked()) return;
    const p = this.map.projects[i];
    if (p.type === 'sites') {
      // towers on the project's spots were bought in this break: refund them like an undo (no stale purchases left behind)
      for (const s of p.sites || []) { const t = this.towerAt(s); if (t) { this.st.supplies += t.spent; this.st.stats.spent -= t.spent; this.st.purchases = this.st.purchases.filter((q) => q.tower !== t.id); this.removeTower(t); } }
      this.st.sitesOpen = this.st.sitesOpen.filter((s) => !(p.sites || []).includes(s));
      this.st.freeMove = Math.max(0, this.st.freeMove - 1);
    }
    if (p.type === 'wall') { this.st.health -= p.amount || 5; this.st.healthMax -= p.amount || 5; }
    if (p.type === 'link') { const t = this.tower(this.st.projectTower); if (t) { this.removeTower(t); if (t.id === this.st.nextId - 1) this.st.nextId--; } this.st.projectTower = 0; }
    this.st.project = -1; this.st.projectDue = true;
  }
  projectLocked(): boolean { return this.st.project >= 0 && !this.st.projectDue && this.st.wave > (this.map.projectAfter ?? 99) + 1; }

  // ── wave flow ──────────────────────────────────────────────────────────────
  startWave(): boolean {
    if (this.st.phase !== 'plan' || this.projectReady()) return false;
    this.snapshot = JSON.stringify(this.st);
    const st = this.st;
    const w = this.waves[st.wave];
    st.spawns = [];
    for (const g of w.groups) this.queueGroup(g, 0, st.wave);
    st.spawns.sort((a, b) => a.t - b.t);
    st.spawnIdx = 0; st.waveT = 0; st.phase = 'wave'; st.purchases = [];
    st.open = [{ w: st.wave, t0: 0, bonus: 0 }];
    st.blackout = w.blackout || '';
    for (const t of st.towers) { t.fresh = false; t.uses = 0; t.midMove = 0; t.queue = []; this.refresh(t); t.moves = 0; }
    this.emit({ type: 'wave_start', n: st.wave });
    return true;
  }
  /** Toughness factor for a wave: the first three waves of a map's own script are lighter (x0.65, 0.8, 0.95). Hand-made wave lists (tests, weeklies) are unchanged. */
  waveHpMul(w: number): number {
    const mode = this.st.cfg.mode;
    if (this.st.cfg.waves || (mode !== 'story' && mode !== 'replay' && mode !== 'run')) return 1;
    return EARLY_WAVE_HP[w] ?? 1;
  }
  private queueGroup(g: WaveGroup, at: number, w: number) {
    const ri = this.routeIndex(g.route);
    const base = ENEMY[g.role];
    const bossMul = g.role === 'boss' && this.map.boss ? this.map.boss.hp : 1;
    const hp = base.hp * this.hpMul * (g.hpMul || 1) * bossMul * this.waveHpMul(w);
    // a road that starts on the river launches boats: keep them far enough apart to read as separate hulls
    const r = this.routes[ri], boat = !!r && r.water.some(([a]) => a <= 0);
    const gap = boat ? Math.max(g.gap, (BOAT_GAP * base.size) / base.speed) : g.gap;
    for (let i = 0; i < g.n; i++) this.st.spawns.push({ t: at + g.t + i * gap, role: g.role, r: ri, hp, form: !!g.formation, w });
  }
  /** Sort only the spawns that have not set out yet (the spawned prefix stays put). */
  private sortPending() {
    const st = this.st;
    const tail = st.spawns.slice(st.spawnIdx).sort((a, b) => a.t - b.t);
    st.spawns = st.spawns.slice(0, st.spawnIdx).concat(tail);
  }
  private spawn(sp: { role: Role; r: number; hp: number; form: boolean; w?: number }, s = 0): Enemy {
    const base = ENEMY[sp.role];
    const p = posAt(this.routes[sp.r], s);
    const e: Enemy = {
      id: this.st.nextId++, role: sp.role, r: sp.r, s, hp: sp.hp, max: sp.hp, spd: base.speed, leak: base.leak, power: base.power,
      slowF: 1, slowT: 0, stun: 0, burn: 0, burnT: 0, mark: 0, held: 0, x: p.x, y: p.y, a: p.a, lane: this.laneAt(sp.r, s), form: sp.form, push: 0,
      forked: false, pauseAt: 0, paused: 0, split: false, zt: [], wave: sp.w ?? this.st.wave, hitT: -99,
      stunImm: 0, pushAcc: 0, burnBy: 0, prog: this.routes[sp.r].len - s, still: 0,
    };
    this.st.enemies.push(e);
    if (!this.st.seen.includes(e.role)) { this.st.seen.push(e.role); this.emit({ type: 'newRole', s: e.role, x: e.x, y: e.y, id: e.id }); }
    return e;
  }
  /** Restore the start of the current wave (planning, with the build as it was). */
  retryWave(): boolean {
    if (!this.snapshot) return false;
    const retries = this.st.stats.retries + 1;
    this.st = normalizeState(JSON.parse(this.snapshot));
    this.st.stats.retries = retries;
    this.events = [{ type: 'retry' }];
    return true;
  }
  /** Go back to the building-project choice to try the other plan. */
  restartFromProject(): boolean {
    if (!this.midSnapshot) return false;
    const retries = this.st.stats.retries + 1;
    this.st = normalizeState(JSON.parse(this.midSnapshot));
    this.st.stats.retries = retries;
    this.midSnapshot = null; this.snapshot = null;
    this.events = [{ type: 'retry' }];
    return true;
  }
  waveBusy(): boolean { return this.st.spawnIdx < this.st.spawns.length || this.st.enemies.length > 0; }

  /** Summary of an upcoming wave for the forecast, with badges (armored, fast, boss, boat) per entry. */
  forecast(i: number): { route: number; role: Role; n: number; badges: Badge[] }[] {
    const w = this.waves[i];
    if (!w) return [];
    const out: { route: number; role: Role; n: number; badges: Badge[] }[] = [];
    for (const g of w.groups) {
      const r = this.routeIndex(g.route);
      const f = out.find((o) => o.route === r && o.role === g.role);
      if (f) f.n += g.n;
      else {
        const badges = roleBadges(g.role);
        if (this.routes[r] && this.routes[r].water.length) badges.push('boat');
        out.push({ route: r, role: g.role, n: g.n, badges });
      }
    }
    return out;
  }
  /** Armor points of an enemy right now. The one place armor is read: every damage source goes through hurt(). */
  armorOf(e: Enemy): number { return roleArmor(e.role) * this.armorMul; }

  // ── calling the next wave early ────────────────────────────────────────────
  /** Waves still running, oldest first. */
  openWaves(): OpenWave[] { return this.st.open; }
  private pendingFor(w: number): boolean {
    const st = this.st;
    for (let i = st.spawnIdx; i < st.spawns.length; i++) if (st.spawns[i].w === w) return true;
    return false;
  }
  /**
   * The next wave can be called while one is running once the newest wave has finished sending its groups
   * (or has run EARLY_AFTER seconds), with at most MAX_OPEN_WAVES running. Not in the lesson, not past the
   * building-project choice, and not after the last wave.
   */
  canCallEarly(): boolean {
    const st = this.st;
    if (st.phase !== 'wave' || this.map.lesson || st.cfg.mode === 'preview') return false;
    const next = st.wave + 1;
    if (next >= this.waves.length || st.open.length >= MAX_OPEN_WAVES) return false;
    if (!st.cfg.noProject && this.map.projects && st.project < 0 && st.wave === this.map.projectAfter) return false;
    const newest = st.open[st.open.length - 1];
    if (!newest) return false;
    return !this.pendingFor(newest.w) || st.waveT - newest.t0 >= EARLY_AFTER;
  }
  /** Supplies paid right away for calling the next wave now: grows with the wave, halved for each wave already stacked. */
  earlyBonus(): number {
    if (!this.canCallEarly() || this.st.cfg.noGrant) return 0;
    const next = this.st.wave + 1;
    const base = this.map.grant * (0.15 + 0.25 * next / Math.max(1, this.waves.length - 1));
    return Math.floor(Math.round(base) / 2 ** (this.st.open.length - 1));
  }
  /** Send the next wave now. Its grant is paid when its own enemies are gone; a retry goes back to the oldest open wave. */
  callEarly(): boolean {
    if (!this.canCallEarly()) return false;
    const st = this.st;
    const bonus = this.earlyBonus();
    const next = st.wave + 1;
    const at = st.waveT + EARLY_GAP;
    for (const g of this.waves[next].groups) this.queueGroup(g, at, next);
    this.sortPending();
    st.open.push({ w: next, t0: at, bonus });
    st.wave = next;
    st.supplies += bonus;
    st.stats.early++;
    const w = this.waves[next];
    if (w.blackout) st.blackout = w.blackout;
    for (const t of st.towers) {
      t.uses = 0;
      const d = TOWER[t.def];
      if (d.kind !== 'block' && d.support !== 'guardpost' && d.kind !== 'patrol') { const keep = t.moves; this.refresh(t); t.moves = keep; }
    }
    this.emit({ type: 'early', n: next, a: bonus });
    this.emit({ type: 'wave_start', n: next });
    return true;
  }

  // ── stepping ───────────────────────────────────────────────────────────────
  step() {
    const st = this.st;
    if (st.phase !== 'wave') return;
    st.tick++; st.waveT += DT;
    while (st.spawnIdx < st.spawns.length && st.spawns[st.spawnIdx].t <= st.waveT) this.spawn(st.spawns[st.spawnIdx++]);
    st.tideT += DT;
    if (st.tideT >= TIDE_PERIOD) { st.tideT -= TIDE_PERIOD; st.tide = 1 - st.tide; this.onTide(); }
    this.stepEnemies();
    this.stepTowers();
    this.stepShots();
    this.stepPatches();
    this.safety();
    // deaths and leaks were booked as they happened (kill() / leakOut()); drop them now
    if (st.enemies.some((e) => e.hp <= 0)) { st.enemies = st.enemies.filter((e) => e.hp > 0); this.cleanHeld(); }
    if (st.health <= 0) { st.health = 0; st.phase = 'lost'; this.emit({ type: 'lose' }); return; }
    this.closeWaves();
  }
  /** A wave can always end: units with no progress for STUCK_LEAK seconds, or still out WAVE_LIMIT seconds after their wave began, leak. */
  private safety() {
    const st = this.st;
    for (const e of st.enemies) {
      if (e.hp <= 0) continue;
      const left = this.left(e);
      if (left < e.prog - 0.01) { e.prog = left; e.still = 0; } else e.still += DT;
      const o = st.open.find((x) => x.w === e.wave);
      if (e.still >= STUCK_LEAK || (o && st.waveT - o.t0 >= WAVE_LIMIT)) this.leakOut(e);
    }
  }
  /** Close every running wave whose own groups have all set out and whose own enemies are gone; each pays its own grant. */
  private closeWaves() {
    const st = this.st;
    for (const o of st.open.slice()) {
      if (this.pendingFor(o.w) || st.enemies.some((e) => e.wave === o.w)) continue;
      if (st.open.length === 1) { if (st.shots.some((x) => x.burst)) continue; this.endWave(o.w); return; }
      st.open.splice(st.open.indexOf(o), 1);
      const grant = this.grantFor(o.w);
      st.supplies += grant;
      this.emit({ type: 'wave_clear', n: o.w, a: grant });
    }
  }
  private grantFor(w: number): number {
    const st = this.st;
    let grant = st.cfg.noGrant ? 0 : Math.round(grantAfter({ ...this.map, waves: this.waves } as BuiltMap, w) * difficultyOf(st.cfg).grant);
    const pr = st.project >= 0 && this.map.projects ? this.map.projects[st.project] : null;
    if (pr && pr.type === 'supply' && grant > 0) grant += Math.round(this.map.grant * (pr.amount || 0.25));
    const pg = perksOf(st.cfg).grant || 0;
    if (pg > 0 && grant > 0) grant += Math.round(grant * pg);
    return grant;
  }
  /** The last running wave is over: back to planning (or the battle is won). */
  private endWave(closing: number) {
    const st = this.st;
    const cleared = st.wave;
    st.open = [];
    st.shots = []; st.patches = [];
    for (const t of st.towers) {
      for (const g of t.guards) { this.release(g); g.down = 0; g.hp = this.stats(t).ghp || 10; g.on = true; }
      t.snares = []; t.queue = []; t.ramp = 0; t.parked++; t.dim = false; t.bonus = 0;
    }
    st.blackout = '';
    if (cleared >= this.waves.length - 1) {
      // a stacked older wave that closes last still pays its grant before the win
      if (closing < cleared) { const g = this.grantFor(closing); st.supplies += g; this.emit({ type: 'wave_clear', n: closing, a: g }); }
      st.wave = this.waves.length; st.phase = 'won'; this.emit({ type: 'win' }); return;
    }
    const grant = this.grantFor(closing);
    st.supplies += grant;
    st.wave = cleared + 1; st.phase = 'plan'; st.purchases = [];
    for (const t of st.towers) { this.refresh(t); }
    if (!st.cfg.noProject && this.map.projects && st.project < 0 && cleared === this.map.projectAfter) st.projectDue = true;
    this.emit({ type: 'wave_clear', n: closing, a: grant });
  }
  private onTide() {
    this.emit({ type: 'tide', n: this.st.tide });
    for (const s of this.st.towers) if (TOWER[s.def].support === 'dockcrane') for (const id of s.links) { const t = this.tower(id); if (t) { t.cd = 0; t.boostT = 2; this.emit({ type: 'boost', x: t.x, y: t.y }); } }
  }

  private cleanHeld() {
    const alive = new Set(this.st.enemies.map((e) => e.id));
    for (const t of this.st.towers) { for (const g of t.guards) g.held = g.held.filter((id) => alive.has(id)); t.snares = t.snares.filter((s) => alive.has(s.id)); }
  }
  private release(g: Guard) {
    for (const id of g.held) { const e = this.st.enemies.find((x) => x.id === id); if (e) e.held = 0; }
    g.held = [];
  }

  private stepEnemies() {
    const st = this.st;
    const bosses = st.enemies.filter((e) => e.role === 'boss');
    const pr = st.project >= 0 && this.map.projects ? this.map.projects[st.project] : null;
    const ch = this.map.channels ? this.map.channels[st.channel] : null;
    for (const e of st.enemies) {
      const r = this.routes[e.r];
      if (e.hp <= 0) continue;
      if (e.burnT > 0) { e.burnT -= DT; this.hurt(e, e.burn, this.tower(e.burnBy) || null, DT, e.burnBy ? String(e.burnBy) : 'other'); if (e.burnT <= 0) e.burn = 0; if (e.hp <= 0) continue; }
      if (e.mark > 0) e.mark -= DT;
      if (e.slowT > 0) { e.slowT -= DT; if (e.slowT <= 0) e.slowF = 1; }
      if (e.pushAcc > 0) e.pushAcc *= PUSH_DECAY;
      if (e.stunImm > 0 && e.stun <= 0) e.stunImm -= DT;
      if (e.push > 0) { // knocked back along the road
        const d = Math.min(e.push, 260 * DT); e.push -= d; e.s = Math.max(0, e.s - d);
      } else if (e.stun > 0) e.stun -= DT;
      else if (e.paused > 0) e.paused -= DT;
      else if (!e.held && !this.jammed(e) && !this.crossWait(e)) {
        let v = e.spd * Math.max(SLOW_FLOOR, e.slowF);
        if (e.role !== 'boss') for (const b of bosses) if (Math.hypot(b.x - e.x, b.y - e.y) < BOSS_AURA) { v *= BOSS_HASTE; break; }
        if (e.mark > 0 && (e.role === 'runner' || e.role === 'scout' || e.role === 'courier')) v *= 0.8;
        const f = e.s / r.len;
        if (pr && pr.type === 'slow' && pr.route === r.id && f >= pr.from! && f <= pr.to!) v *= pr.amount || 0.7;
        if (pr && pr.type === 'hazard' && pr.route === r.id && f >= pr.from! && f <= pr.to!) { this.hurt(e, (pr.amount || 5) * this.hpMul, null, DT, 'hazard'); if (e.hp <= 0) continue; }
        if (ch && ch.route === r.id && f >= ch.from && f <= ch.to) v *= 0.62;
        e.s += v * DT;
      }
      // couriers change roads at the marked fork
      if (e.role === 'courier' && !e.forked) for (const fk of r.forks) if (e.s >= fk.s) {
        const ti = this.routeIndex(fk.to); e.forked = true;
        const here = posAt(r, e.s); const n = nearestOn(this.routes[ti], here.x, here.y);
        e.r = ti; e.s = n.d < 90 ? n.s : fk.toS * this.routes[ti].len; e.prog = this.left(e); e.still = 0; break;
      }
      const rr = this.routes[e.r];
      // finale bosses: the ram stops to call escorts, the crawler splits
      if (e.role === 'boss' && this.map.boss) {
        const b = this.map.boss;
        if (b.pauses && e.pauseAt < b.pauses.length && e.s / rr.len >= b.pauses[e.pauseAt]) {
          e.pauseAt++; e.paused = 5;
          for (const g of b.spawn || []) this.queueGroup({ ...g, hpMul: 1.6 }, st.waveT + 0.5, e.wave);
          this.sortPending();
          this.emit({ type: 'boss_call', x: e.x, y: e.y });
        }
        if (b.split && !e.split && e.hp < e.max * 0.55) {
          e.split = true; e.spd *= 0.8;
          for (let i = 0; i < 7; i++) this.spawn({ role: 'scout', r: e.r, hp: ENEMY.scout.hp * this.hpMul * 2.2, form: false, w: e.wave }, Math.max(0, e.s - 10 - i * 14));
          this.emit({ type: 'boss_split', x: e.x, y: e.y });
        }
      }
      if (e.s >= rr.len) { this.leakOut(e); continue; }
      const p = posAt(rr, e.s);
      e.x = p.x; e.y = p.y; e.a = p.a; e.lane = this.laneAt(e.r, e.s);
    }
  }
  /** The one place a unit reaches the gate (or is written off by the safety rules): costs gate health, books the leak once. */
  private leakOut(e: Enemy) {
    if (e.hp <= 0) return;
    const st = this.st;
    st.health -= e.leak; e.hp = 0;
    st.stats.leaks.push({ wave: e.wave, role: e.role, route: e.r, cost: e.leak });
    this.emit({ type: 'leak', x: e.x, y: e.y, n: e.leak, s: e.role, id: e.id });
  }
  /** Queue behind a unit held by a chain. Public for the probe. */
  jammed(e: Enemy): boolean {
    for (const t of this.st.towers) {
      if (TOWER[t.def].proj !== 'chain') continue;
      for (const g of t.guards) for (const id of g.held) {
        const h = this.st.enemies.find((x) => x.id === id);
        if (h && h !== e && h.r === e.r && h.s > e.s && h.s - e.s < 26 + 0) return true;
        if (h && h !== e && Math.hypot(h.x - e.x, h.y - e.y) < 22 && h.s >= e.s) return true;
      }
    }
    return false;
  }

  /** Streetcar crossings (Jazz Age): road distance of each crossing on a route, worked out once. */
  private crossS: Record<string, number> | null = null;
  /**
   * Seconds a unit still has to wait at a streetcar crossing (0 = free to walk). Land units other than bosses that
   * are within CROSS_BAND px before a crossing wait while the car passes: every `period` s of battle clock the car
   * takes `dur` s, shifted by `off`. Deterministic: it only reads the wave clock.
   */
  crossWait(e: Enemy): number {
    const cs = this.map.crossings;
    if (!cs || !cs.length || e.role === 'boss' || e.lane !== 'land') return 0;
    if (!this.crossS) { this.crossS = {}; for (const c of cs) { const r = this.routes[this.routeIndex(c.route)]; this.crossS[c.id] = c.at * r.len; } }
    const rid = this.routes[e.r].id;
    for (const c of cs) {
      if (c.route !== rid) continue;
      const at = this.crossS[c.id];
      if (e.s < at - CROSS_BAND || e.s >= at) continue;
      const ph = (((this.st.waveT + c.off) % c.period) + c.period) % c.period;
      if (ph < c.dur) return c.dur - ph;
    }
    return 0;
  }

  /** Shield factor from nearby guards or a formation. They never stack: the stronger one applies. Guards do not shield guards. */
  shieldOf(e: Enemy): number {
    let f = 1;
    if (e.role !== 'guard') for (const g of this.st.enemies) if (g.role === 'guard' && g.hp > 0 && g !== e && Math.hypot(g.x - e.x, g.y - e.y) < GUARD_AURA) { f = GUARD_SHIELD; break; }
    if (e.form && f > FORMATION_SHIELD) { let n = 0; for (const o of this.st.enemies) if (o.form && o !== e && o.hp > 0 && Math.hypot(o.x - e.x, o.y - e.y) < FORMATION_R) n++; if (n >= 3) f = FORMATION_SHIELD; }
    return f;
  }
  /** Damage meter line for a source, created on first use (kept after the tower is sold). */
  private entry(key: string, def: string): DmgEntry {
    let m = this.st.dmg[key];
    if (!m) m = this.st.dmg[key] = { def, dmg: 0, kills: 0 };
    return m;
  }
  private keyOf(t: Tower | null): string { return t ? String(t.id) : 'other'; }
  /**
   * The one damage function. `hit` is damage per hit, or per second when `k` is DT (zones, beams, crews, burns,
   * patches, hazards: armor is then taken off the per-second amount). Order: armor (with the source's piercing,
   * at least 30% lands), then the guard / formation shield, then marks. Books the health actually removed on the
   * source's meter line and pays the kill exactly once.
   */
  private hurt(e: Enemy, hit: number, t: Tower | null, k = 1, key = this.keyOf(t)): number {
    if (e.hp <= 0 || !(hit > 0)) return 0;
    if (t) hit *= this.dmgMul;
    const ap = t ? this.stats(t).ap || 0 : 0;
    let d = mitigate(hit, this.armorOf(e) - ap * this.armorMul) * k;
    d *= this.shieldOf(e);
    if (e.mark > 0) { d *= MARK_BONUS; if (t) { const sup = this.supportOf(t); if (sup && TOWER[sup.def].support === 'controlroom') d *= 1.2; } }
    const removed = Math.min(e.hp, d);
    e.hp -= d; e.hitT = this.st.tick;
    const line = this.entry(key, t ? t.def : key === 'hazard' ? 'hazard' : this.st.dmg[key]?.def || 'other');
    line.dmg += removed;
    if (t) t.dealt += removed;
    if (e.hp <= 0) this.kill(e, t, line);
    return removed;
  }
  /** The one place a kill is paid: stats, tower and meter line, proof, event. Called once per enemy. */
  private kill(e: Enemy, t: Tower | null, line: DmgEntry) {
    e.hp = Math.min(e.hp, 0);
    this.st.stats.kills++;
    line.kills++;
    if (t) { t.kills++; this.proof(t, 'kill'); }
    this.emit({ type: 'kill', x: e.x, y: e.y, s: e.role, id: e.id });
  }
  /** Stun with immunity: a unit just stunned cannot be stunned again until STUN_IMMUNE s (bosses x1.5) after it wears off. */
  private stunE(e: Enemy, secs: number): boolean {
    if (secs <= 0 || e.stunImm > 0) return false;
    e.stun = Math.max(e.stun, secs);
    e.stunImm = STUN_IMMUNE * (e.role === 'boss' ? 1.5 : 1);
    return true;
  }
  /**
   * Push a unit back along the road. Each unit moves its own distance (a group keeps its spacing); pushes tire
   * (the running total halves every PUSH_HALF s and halves later pushes as it grows), stop past PUSH_CAP, and never
   * take a unit more than PUSH_SHARE of the way back towards its start.
   */
  pushBack(e: Enemy, amount: number): number {
    if (amount <= 0 || e.pushAcc >= PUSH_CAP) return 0;
    let a = amount / (1 + e.pushAcc / (PUSH_CAP / 2));
    a = Math.min(a, PUSH_CAP - e.pushAcc, Math.max(0, e.s * PUSH_SHARE - e.push));
    if (a <= 0) return 0;
    e.push += a; e.pushAcc += a;
    return a;
  }
  private status(e: Enemy, s: TStats, t: Tower) {
    if (s.stagger) {
      const k = e.role === 'boss' ? 0.3 : e.role === 'heavy' ? 0.5 : 1;
      if (this.stunE(e, s.stagger * k)) {
        if (e.role === 'heavy' || e.role === 'boss' || e.role === 'guard') this.proof(t, 'stagger');
        this.emit({ type: 'stun', x: e.x, y: e.y });
      }
    }
    if (s.slow && TOWER[t.def].kind !== 'zone') { if (!e.zt.includes(t.id)) { e.zt.push(t.id); this.proof(t, 'slowed'); } e.slowF = Math.max(SLOW_FLOOR, Math.min(e.slowF, s.slow)); e.slowT = Math.max(e.slowT, s.slowT || 1); }
    if (s.push) { const k = e.role === 'boss' ? 0.25 : e.role === 'heavy' ? 0.5 : 1; if (this.pushBack(e, s.push * k) > 0) this.proof(t, 'push'); }
    if (s.mark) { if (e.mark <= 0) this.proof(t, 'marked'); e.mark = Math.max(e.mark, s.mark); }
    // fire arrows (Norse beacon): a direct hit from a tower with burn and no burning patch sets the unit alight
    if (s.burn && !s.patch && TOWER[t.def].kind !== 'zone' && e.hp > 0) this.ignite(e, s.burn, s.burnT || 2, t);
  }
  /** Where a unit will be `secs` from now (road position + speed x time, counting stun, holds, pushes and slows). */
  predict(e: Enemy, secs: number): { x: number; y: number } {
    if (e.held || this.jammed(e)) return { x: e.x, y: e.y };
    let t = secs;
    let s = e.s - Math.min(e.push, 260 * t);
    t -= e.push / 260;
    if (t > 0 && e.stun > 0) t -= e.stun;
    if (t > 0 && e.paused > 0) t -= e.paused;
    if (t > 0) t -= this.crossWait(e);
    if (t > 0) {
      const slowed = Math.min(t, Math.max(0, e.slowT));
      s += e.spd * (Math.max(SLOW_FLOOR, e.slowF) * slowed + (t - slowed));
    }
    const p = posAt(this.routes[e.r], Math.max(0, Math.min(this.routes[e.r].len, s)));
    return { x: p.x, y: p.y };
  }

  /** Enemies a tower can reach, best target first. */
  private targets(t: Tower, range: number, prio: Priority = t.prio): Enemy[] {
    const hits = TOWER[t.def].hits;
    const out: Enemy[] = [];
    const r2 = range * range;
    for (const e of this.st.enemies) {
      if (e.hp <= 0 || !hits.includes(e.lane)) continue;
      const dx = e.x - t.x, dy = e.y - t.y;
      if (dx * dx + dy * dy <= r2) out.push(e);
    }
    if (out.length < 2) return out;
    if (prio === 'strong') out.sort((a, b) => b.hp - a.hp || a.id - b.id);
    else if (prio === 'crowd') {
      const crowd = new Map<number, number>();
      for (const e of out) { let n = 0; for (const o of this.st.enemies) if (Math.hypot(o.x - e.x, o.y - e.y) < 55) n++; crowd.set(e.id, n); }
      out.sort((a, b) => crowd.get(b.id)! - crowd.get(a.id)! || this.left(a) - this.left(b) || a.id - b.id);
    } else out.sort((a, b) => this.left(a) - this.left(b) || a.id - b.id);
    return out;
  }
  private left(e: Enemy): number { return this.routes[e.r].len - e.s; }

  /** Rate and damage multipliers from support buildings, projects and blackouts. */
  private boost(t: Tower): { rate: number; dmg: number } {
    let rate = 1, dmg = 1;
    const sup = this.supportOf(t);
    if (sup) {
      const type = TOWER[sup.def].support;
      if (type === 'watermill') rate *= 1.33;
      else if (type === 'trainshed' && t.def !== 'railcart') rate *= 1.2;
      else if (type === 'powerhub') dmg *= sup.mode === 0 ? (sup.links[0] === t.id ? 1.6 : 1) : 1.2;
    }
    if (t.boostT > 0) dmg *= 2;
    const s = this.stats(t);
    if (s.parked && t.parked >= 1) dmg *= 1 + s.parked;
    if (s.straight) dmg *= 1 + s.straight * t.straight;
    t.dim = false;
    if (this.st.blackout && this.map.blackoutZones) {
      const z = this.map.blackoutZones.find((b) => b.id === this.st.blackout);
      if (z && Math.hypot(z.x - t.x, z.y - t.y) < z.r) { rate *= 0.45; t.dim = true; }
    }
    return { rate, dmg };
  }
  /** Workshop and Storehouse: the next attack counts twice. */
  private takeBonus(t: Tower): number {
    if (t.bonus > 0) { t.bonus = 0; this.emit({ type: 'boost', x: t.x, y: t.y }); return 2; }
    const sup = this.supportOf(t);
    if (sup && TOWER[sup.def].support === 'storehouse' && t.idle >= TOWER[sup.def].base.cd) { this.emit({ type: 'boost', x: t.x, y: t.y }); return 2; }
    return 1;
  }
  private vs(s: TStats, e: Enemy, t: Tower): number {
    let m = 1;
    if (s.vsWater && e.lane === 'water') { m *= s.vsWater; this.proof(t, 'far'); }
    if (s.vsLand && e.lane === 'land') { m *= s.vsLand; this.proof(t, 'far'); }
    if (s.vsElev && e.lane === 'elev') m *= s.vsElev;
    if (s.vsHeavy && (e.role === 'heavy' || e.role === 'boss')) m *= s.vsHeavy;
    return m;
  }

  private stepTowers() {
    const st = this.st;
    for (const t of st.towers) {
      const d = TOWER[t.def];
      const s = this.stats(t);
      const b = this.boost(t);
      const range = this.rangeOf(t);
      if (t.boostT > 0) t.boostT -= DT;
      t.idle += DT;
      if (t.cd > 0) t.cd -= DT * b.rate;
      // queued follow-up shots (bursts, double drops)
      if (t.queue.length) {
        for (const q of t.queue) q.t -= DT;
        while (t.queue.length && t.queue[0].t <= 0) {
          const q = t.queue.shift()!;
          // a follow-up drop re-aims at where its target will be when it lands
          if (d.kind === 'burst' && !s.pulse && q.id && q.n === 2) { const e = st.enemies.find((x) => x.id === q.id && x.hp > 0); if (e) { const p = this.predict(e, s.delay || 0.5); q.x = p.x; q.y = p.y; } q.n = 1; }
          this.fire(t, s, b.dmg, q.id, q.x, q.y, q.n);
        }
      }
      switch (d.kind) {
        case 'shot': {
          if (t.cd > 0) break;
          const list = this.targets(t, range);
          if (!list.length) break;
          const bonus = this.takeBonus(t);
          const crews = s.crews || 1;
          const shots = s.burst || 1;
          const base = TOWER[t.def].base.range;
          for (let c = 0; c < crews; c++) {
            const e = list[Math.min(c, list.length - 1)];
            if (c > 0 && list.length > 1) this.proof(t, 'crew2');
            if (Math.hypot(e.x - t.x, e.y - t.y) > base) this.proof(t, 'far');
            for (let k = 0; k < shots * bonus; k++) {
              if (k === 0 && c === 0) this.fire(t, s, b.dmg, e.id, e.x, e.y, 0);
              else t.queue.push({ t: c * 0.1 + k * 0.11, n: 0, x: e.x, y: e.y, id: e.id });
            }
          }
          t.queue.sort((a, c) => a.t - c.t);
          if (d.id === 'dockguard') { const lane = list[0].lane === 'water' ? 1 : 0; if (lane !== t.mode) { t.mode = lane; t.cd += 0.5; } }
          t.cd += s.cd; t.idle = 0; t.aim = Math.atan2(list[0].y - t.y, list[0].x - t.x); t.shotAt = st.tick;
          break;
        }
        case 'line': {
          if (t.cd > 0) break;
          const list = this.targets(t, range);
          if (!list.length) break;
          const e = list[0];
          const ang = Math.atan2(e.y - t.y, e.x - t.x);
          const ex = t.x + Math.cos(ang) * range, ey = t.y + Math.sin(ang) * range;
          const hit: { e: Enemy; u: number }[] = [];
          for (const o of st.enemies) {
            if (o.hp <= 0 || !d.hits.includes(o.lane)) continue;
            const u = ((o.x - t.x) * (ex - t.x) + (o.y - t.y) * (ey - t.y)) / (range * range);
            if (u < 0 || u > 1) continue;
            const px = t.x + (ex - t.x) * u, py = t.y + (ey - t.y) * u;
            if (Math.hypot(o.x - px, o.y - py) < 17) hit.push({ e: o, u });
          }
          hit.sort((a, c) => a.u - c.u);
          const got = hit.slice(0, s.pierce || 1);
          const bonus = this.takeBonus(t);
          const dmg = s.dmg * b.dmg * bonus * (1 + (s.lineBonus || 0) * (got.length - 1));
          for (const h of got) { this.hurt(h.e, dmg * this.vs(s, h.e, t), t); this.status(h.e, s, t); this.proof(t, 'hit'); }
          if (got.length >= 3) this.proof(t, 'pierce3');
          t.cd += s.cd; t.idle = 0; t.aim = ang; t.shotAt = st.tick;
          this.emit({ type: 'line', x: t.x, y: t.y - 40, a: ex, b: ey, s: d.proj, id: t.id });
          break;
        }
        case 'zone': {
          const rad = s.radius || 60;
          if (s.hold) { // trap: snares units as it resets
            t.snares = t.snares.filter((n) => (n.t -= DT) > 0);
            if (t.cd <= 0 && t.snares.length < (s.guards || 1)) {
              const cand = st.enemies.filter((e) => e.hp > 0 && e.lane === 'land' && e.role !== 'boss' && e.stunImm <= 0 && !e.zt.includes(t.id) && Math.hypot(e.x - t.rx, e.y - t.ry) < rad).sort((a, c) => a.s - c.s || a.id - c.id);
              const room = (s.guards || 1) - t.snares.length;
              const take = cand.slice(0, room);
              for (const e of take) { e.zt.push(t.id); this.stunE(e, s.hold * (e.role === 'heavy' ? 0.5 : 1)); t.snares.push({ id: e.id, t: s.hold }); this.proof(t, 'held'); this.emit({ type: 'snare', x: e.x, y: e.y }); }
              if (take.length) { t.cd = s.cd; t.shotAt = st.tick; if (t.snares.length >= 2) this.proof(t, 'held2'); }
            }
            break;
          }
          for (const e of st.enemies) {
            if (e.hp <= 0 || !d.hits.includes(e.lane)) continue;
            if (Math.hypot(e.x - t.rx, e.y - t.ry) > rad) continue;
            if (!e.zt.includes(t.id)) { e.zt.push(t.id); this.proof(t, 'slowed'); }
            const k = e.role === 'boss' ? 0.5 : 1;
            if (s.slow) { e.slowF = Math.max(SLOW_FLOOR, Math.min(e.slowF, 1 - (1 - s.slow) * k)); e.slowT = Math.max(e.slowT, s.slowT || 0.3); }
            if (s.dmg) this.hurt(e, s.dmg * b.dmg * b.rate, t, DT);
            if (s.burn && e.hp > 0) this.ignite(e, s.burn * b.dmg, s.burnT || 2, t);
          }
          break;
        }
        case 'burst': {
          if (t.cd > 0) break;
          if (s.uses !== undefined) { // signal box: send the group round the detour
            if (t.uses >= s.uses) break;
            const near = st.enemies.filter((e) => e.hp > 0 && e.lane === 'land' && Math.hypot(e.x - t.rx, e.y - t.ry) < (s.radius || 100));
            if (near.length >= 4 || near.some((e) => e.role === 'heavy' || e.role === 'boss')) {
              t.uses++; t.cd = 2.5; t.shotAt = st.tick;
              for (const e of near) if (this.pushBack(e, (s.push || 200) * (e.role === 'boss' ? 0.3 : e.role === 'heavy' ? 0.6 : 1)) > 0) this.proof(t, 'push');
              this.emit({ type: 'detour', x: t.rx, y: t.ry, a: s.radius });
            }
            break;
          }
          let ax = t.rx, ay = t.ry, id = 0;
          if (s.pulse) { if (!st.enemies.length) { t.cd = 0; break; } }
          else {
            const list = this.targets(t, range);
            if (!list.length) break;
            const e = list[0];
            const p = this.predict(e, s.delay || 0.5); // aim where it will be when the drop lands
            ax = p.x; ay = p.y; id = e.id; t.aim = Math.atan2(ay - t.y, ax - t.x);
          }
          const bonus = this.takeBonus(t);
          const n = (s.burst || 1) * bonus;
          this.fire(t, s, b.dmg, id, ax, ay, n > 1 ? 1 : 0);
          for (let k = 1; k < n; k++) {
            const spread = t.def === 'catapult' ? (k % 2 ? 62 : -62) * Math.ceil(k / 2) : 0;
            const q = spread ? posAt(this.routes[t.rr], nearestOn(this.routes[t.rr], ax, ay).s + spread) : { x: ax, y: ay };
            t.queue.push({ t: k * 0.32, n: spread || s.pulse ? 1 : 2, x: s.pulse ? ax : q.x, y: s.pulse ? ay : q.y, id });
          }
          t.cd += s.cd; t.idle = 0; t.shotAt = st.tick;
          break;
        }
        case 'beam': {
          const list = this.targets(t, range);
          const n = s.beams || 1;
          if (!list.length) { t.ramp = Math.max(0, t.ramp - DT * 2); t.rampId = 0; break; }
          if (s.ramp) {
            const e = list.find((x) => x.id === t.rampId) || list[0];
            if (e.id !== t.rampId) { t.rampId = e.id; t.ramp = 0; }
            const was = t.ramp;
            t.ramp = Math.min(s.rampMax || 2, t.ramp + s.ramp * DT * b.rate);
            if (was < (s.rampMax || 2) && t.ramp >= (s.rampMax || 2)) this.proof(t, 'ramp');
            this.hurt(e, s.dmg * (1 + t.ramp) * b.dmg * b.rate * this.vs(s, e, t), t, DT);
            t.aim = Math.atan2(e.y - t.y, e.x - t.x);
            this.emit({ type: 'beam', x: t.x, y: t.y, a: e.x, b: e.y, id: t.id, n: t.ramp / (s.rampMax || 2), s: d.proj });
          } else {
            list.sort((a, c) => (a.mark > 0 ? 1 : 0) - (c.mark > 0 ? 1 : 0) || c.spd - a.spd || this.left(a) - this.left(c));
            for (let i = 0; i < Math.min(n, list.length); i++) {
              const e = list[i];
              if (s.mark) { if (e.mark <= 0.05) this.proof(t, 'marked'); e.mark = Math.max(e.mark, s.mark); }
              this.hurt(e, s.dmg * b.dmg * b.rate, t, DT);
              this.emit({ type: 'beam', x: t.x, y: t.y, a: e.x, b: e.y, id: t.id * 10 + i, n: 0.3, s: d.proj });
            }
            t.aim = Math.atan2(list[0].y - t.y, list[0].x - t.x);
          }
          t.idle = 0; t.shotAt = st.tick;
          break;
        }
        case 'patrol': {
          const route = this.routes[t.rr];
          // a ground crew stays on its own road: it only chases enemies it can actually reach from there
          const reach = (s.radius || 30) + 8;
          const list = s.fly ? this.targets(t, range) : this.targets(t, range).filter((e) => {
            if (e.r === t.rr) return true;
            const n = nearestOn(route, e.x, e.y);
            return n.d <= reach && n.s >= t.s0 - reach && n.s <= t.s1 + reach;
          });
          t.pats.forEach((p, i) => {
            const e = list.length ? list[Math.min(i, list.length - 1)] : null;
            const v = (s.speed || 80) * DT;
            if (s.fly) {
              const hx = e ? e.x : t.x + Math.cos(st.tick * 0.03 + i * 2.1) * 46, hy = e ? e.y : t.y - 30 + Math.sin(st.tick * 0.03 + i * 2.1) * 22;
              const dx = hx - p.x, dy = hy - p.y, dist = Math.hypot(dx, dy);
              if (dist > 1) { const m = Math.min(v, dist); p.x += (dx / dist) * m; p.y += (dy / dist) * m; p.a = Math.atan2(dy, dx); }
            } else {
              let goal = t.rs;
              if (e) goal = e.r === t.rr ? e.s : nearestOn(route, e.x, e.y).s;
              goal = Math.max(t.s0, Math.min(t.s1, goal)) - i * 18;
              const ds = goal - p.s;
              p.s += Math.abs(ds) < v ? ds : Math.sign(ds) * v;
              const q = posAt(route, p.s); p.x = q.x; p.y = q.y; p.a = ds >= 0 ? q.a : q.a + Math.PI;
            }
            let hitN = 0;
            for (const o of st.enemies) {
              if (o.hp <= 0 || !d.hits.includes(o.lane)) continue;
              if (Math.hypot(o.x - p.x, o.y - p.y) <= (s.radius || 30)) { this.hurt(o, s.dmg * b.dmg * b.rate * this.vs(s, o, t), t, DT); hitN++; if (st.tick % 10 === 0) this.proof(t, 'hit'); }
            }
            if (hitN >= 3 && st.tick % 15 === 0) this.proof(t, 'multi3');
            if (hitN) { t.shotAt = st.tick; t.idle = 0; }
          });
          break;
        }
        case 'block': this.stepGuards(t, s, b, range, d.proj === 'chain'); break;
        case 'support': this.stepSupport(t, s, range); break;
      }
    }
  }
  /** Set a burn (the strongest one wins; the tower that set it gets the damage). */
  private ignite(e: Enemy, dps: number, secs: number, t: Tower) {
    if (e.burnT <= 0) this.proof(t, 'burn');
    if (dps >= e.burn) { e.burn = dps; e.burnBy = t.id; this.entry(String(t.id), t.def); }
    e.burnT = Math.max(e.burnT, secs);
  }

  private stepGuards(t: Tower, s: TStats, b: { rate: number; dmg: number }, range: number, chain: boolean) {
    const st = this.st;
    const hits = TOWER[t.def].hits;
    const mobile = !!s.speed;
    const want = mobile ? this.targets(t, s.global ? 1e5 : range).filter((e) => !e.held && e.role !== 'scout') : [];
    t.guards.forEach((g, gi) => {
      if (!g.on) { g.down -= DT * b.rate; if (g.down <= 0) { g.on = true; g.hp = s.ghp || 10; if (mobile) { g.x = t.x; g.y = t.y + 10; } this.emit({ type: 'guard_up', x: g.x, y: g.y }); } return; }
      if (mobile && !g.held.length) { // walk out to meet the leader
        const e = want[gi] || want[0];
        const gx = e ? posAt(this.routes[e.r], e.s + 16).x : t.rx, gy = e ? posAt(this.routes[e.r], e.s + 16).y : t.ry;
        const dx = gx - g.x, dy = gy - g.y, dist = Math.hypot(dx, dy);
        const v = (s.speed || 90) * DT;
        if (dist > 1) { const m = Math.min(v, dist); g.x += (dx / dist) * m; g.y += (dy / dist) * m; }
      }
      const cap = s.hold || 1;
      if (g.held.length < cap) for (const e of st.enemies) {
        if (g.held.length >= cap) break;
        if (e.hp <= 0 || e.held || !hits.includes(e.lane) || e.push > 0) continue;
        if (!chain && e.role === 'scout') continue;
        if (Math.hypot(e.x - g.x, e.y - g.y) < 17) { e.held = t.id * 100 + gi + 1; g.held.push(e.id); this.proof(t, 'held'); if (g.held.length >= 2) this.proof(t, 'held2'); this.emit({ type: 'block', x: g.x, y: g.y }); }
      }
      let wear = 0;
      for (const id of g.held) { const e = st.enemies.find((x) => x.id === id); if (!e) continue; wear += Math.max(0.5, e.power); this.hurt(e, s.dmg * b.dmg, t, DT); }
      if (wear) { g.hp -= wear * DT; t.shotAt = st.tick; }
      if (g.hp <= 0) { this.release(g); g.on = false; g.down = s.cd; this.emit({ type: 'guard_down', x: g.x, y: g.y }); }
    });
  }

  private stepSupport(t: Tower, s: TStats, _range: number) {
    const type = TOWER[t.def].support;
    const linked = t.links.map((id) => this.tower(id)).filter(Boolean) as Tower[];
    if (type === 'workshop') {
      t.bonusT += DT;
      if (t.bonusT >= s.cd && linked.length) { t.bonusT = 0; for (const l of linked) { l.bonus = 1; if (['zone', 'beam', 'patrol', 'block'].includes(TOWER[l.def].kind)) l.boostT = 1.5; } this.emit({ type: 'runner', x: t.x, y: t.y, a: linked[0].x, b: linked[0].y }); }
    } else if (type === 'storehouse') {
      for (const l of linked) if (['zone', 'beam', 'patrol', 'block'].includes(TOWER[l.def].kind) && l.idle > s.cd && l.boostT <= 0 && this.st.enemies.some((e) => Math.hypot(e.x - l.x, e.y - l.y) < this.rangeOf(l))) l.boostT = 2;
    } else if (type === 'controlroom') {
      t.bonusT += DT;
      if (t.bonusT >= s.cd) { t.bonusT = 0; for (const l of linked) { const e = this.targets(l, Math.min(this.rangeOf(l), 420), 'first')[0]; if (e) { e.mark = Math.max(e.mark, s.mark || 4); this.emit({ type: 'mark', x: e.x, y: e.y }); } } }
    } else if (type === 'guardpost') {
      const g = t.guards[0];
      if (!g) return;
      const a = linked[0], b2 = linked[1];
      if (!g.on) { g.down -= DT; if (g.down <= 0) { g.on = true; g.hp = s.ghp || 14; } return; }
      if (a && !g.held.length) {
        const tx = b2 && t.mode === 1 ? b2.rx : a.rx, ty = b2 && t.mode === 1 ? b2.ry : a.ry;
        const dx = tx - g.x, dy = ty - g.y, dist = Math.hypot(dx, dy);
        if (dist < 3) { if (b2) { t.bonusT += DT; if (t.bonusT > 2.5) { t.bonusT = 0; t.mode = 1 - t.mode; } } }
        else { const m = Math.min(70 * DT, dist); g.x += (dx / dist) * m; g.y += (dy / dist) * m; }
      }
      if (g.held.length < (s.hold || 1)) for (const e of this.st.enemies) {
        if (e.hp <= 0 || e.held || e.lane !== 'land' || e.role === 'scout') continue;
        if (Math.hypot(e.x - g.x, e.y - g.y) < 17) { e.held = t.id * 100 + 1; g.held.push(e.id); this.emit({ type: 'block', x: g.x, y: g.y }); break; }
      }
      let wear = 0;
      for (const id of g.held) { const e = this.st.enemies.find((x) => x.id === id); if (!e) continue; wear += Math.max(0.5, e.power); this.hurt(e, s.dmg, t, DT); }
      g.hp -= wear * DT;
      if (g.hp <= 0) { this.release(g); g.on = false; g.down = s.cd; }
    }
  }

  private fire(t: Tower, s: TStats, dmgMul: number, id: number, x: number, y: number, n: number) {
    const d = TOWER[t.def];
    const burst = d.kind === 'burst';
    let dur: number;
    if (burst) dur = s.delay || 0.5;
    else dur = Math.max(0.05, Math.hypot(x - t.x, y - t.y) / (PROJ_SPEED[d.proj] || 520));
    this.st.shots.push({ k: d.proj, x: t.x, y: t.y - 46, tx: x, ty: y, t: 0, dur, id, from: t.id, dmg: s.dmg * dmgMul, burst, n });
    this.emit({ type: 'shot', x: t.x, y: t.y, a: x, b: y, s: d.proj, id: t.id });
  }

  private stepShots() {
    const st = this.st;
    for (const sh of st.shots) {
      sh.t += DT;
      const t = this.tower(sh.from);
      if (!sh.burst && sh.id) { const e = st.enemies.find((x) => x.id === sh.id); if (e && e.hp > 0) { sh.tx = e.x; sh.ty = e.y; } }
      if (sh.t < sh.dur) continue;
      if (!t) continue;
      const s = this.stats(t);
      if (sh.burst) {
        const rad = s.radius || 50;
        let n = 0;
        for (const e of st.enemies) {
          if (e.hp <= 0 || !TOWER[t.def].hits.includes(e.lane)) continue;
          if (Math.hypot(e.x - sh.tx, e.y - sh.ty) > rad) continue;
          n++; this.hurt(e, sh.dmg, t); this.status(e, s, t); this.proof(t, 'hit');
        }
        if (n >= 3) this.proof(t, 'multi3');
        if (n >= 1 && sh.n === 1) this.proof(t, 'burst2', 0.5);
        if (s.patch) { st.patches.push({ x: sh.tx, y: sh.ty, r: rad, dps: (s.burn || 0), t: s.patch, from: t.id }); this.entry(String(t.id), t.def); }
        this.emit({ type: 'burst', x: sh.tx, y: sh.ty, a: rad, s: sh.k, n });
      } else {
        const e = st.enemies.find((x) => x.id === sh.id && x.hp > 0);
        if (e) {
          this.hurt(e, sh.dmg * this.vs(s, e, t), t); this.status(e, s, t); this.proof(t, 'hit');
          if (s.parked && t.parked >= 1) this.proof(t, 'parked');
          this.emit({ type: 'hit', x: e.x, y: e.y, s: sh.k });
          if (s.chain) this.chainFrom(e, sh, s, t);
        }
        if (s.splash) {
          let n = e ? 1 : 0;
          for (const o of st.enemies) {
            if (o === e || o.hp <= 0 || !TOWER[t.def].hits.includes(o.lane)) continue;
            if (Math.hypot(o.x - sh.tx, o.y - sh.ty) <= s.splash) { n++; this.hurt(o, sh.dmg * 0.7, t); this.status(o, s, t); }
          }
          if (n >= 3) this.proof(t, 'multi3');
          this.emit({ type: 'burst', x: sh.tx, y: sh.ty, a: s.splash, s: sh.k, n });
        }
      }
    }
    st.shots = st.shots.filter((sh) => sh.t < sh.dur);
  }

  /** Chain: the hit jumps to the nearest unhit enemies within 90 px of the last one, 60% damage each jump. */
  private chainFrom(first: Enemy, sh: Shot, s: TStats, t: Tower) {
    const hits = TOWER[t.def].hits;
    const done = [first.id];
    let at: { x: number; y: number } = first, dmg = sh.dmg * 0.6;
    for (let j = 0; j < (s.chain || 0); j++) {
      let best: Enemy | null = null, bd = 90;
      for (const o of this.st.enemies) {
        if (o.hp <= 0 || done.includes(o.id) || !hits.includes(o.lane)) continue;
        const dd = Math.hypot(o.x - at.x, o.y - at.y);
        if (dd < bd) { bd = dd; best = o; }
      }
      if (!best) break;
      done.push(best.id);
      this.hurt(best, dmg * this.vs(s, best, t), t);
      this.emit({ type: 'line', x: at.x, y: at.y, a: best.x, b: best.y, s: 'chainhit', id: t.id });
      if (done.length >= 3) this.proof(t, 'multi3');
      at = best; dmg *= 0.8;
    }
  }

  private stepPatches() {
    const st = this.st;
    for (const p of st.patches) {
      p.t -= DT;
      const t = this.tower(p.from) || null;
      for (const e of st.enemies) {
        if (e.hp <= 0 || e.lane !== 'land') continue;
        if (Math.hypot(e.x - p.x, e.y - p.y) > p.r) continue;
        if (t && !e.zt.includes(-t.id)) { e.zt.push(-t.id); this.proof(t, 'burn'); }
        this.hurt(e, p.dps, t, DT, String(p.from));
      }
    }
    st.patches = st.patches.filter((p) => p.t > 0);
  }

  /** Run to the end of the current wave (used by tests and the balance bot). */
  runWave(maxSeconds = 240) {
    let n = Math.round(maxSeconds / DT);
    while (this.st.phase === 'wave' && n-- > 0) this.step();
  }
}
