// Valley Builder: Harvest (the second, permanent currency), the six building plots per era with their
// small battle perks, the daily Harvest Basket and the three daily tasks.
// Pure data + functions on the save, so everything can be tested without a browser.
// The Harvest balance only ever changes through earn() and spend() below.
import type { EraId } from '../types';
import { ERA_ORDER } from '../types';
import { ERAS, ERA_STEP } from '../data/eras';
import type { BattleConfig, BattlePerks } from '../sim/battle';
import type { Outcome, Save } from './save';

// ── Plots, levels and perks ──────────────────────────────────────────────────
/** Plot ids are stable save keys (`${era}:${plot}`): never rename them. Listed in unlock order. */
export const PLOTS = ['homes', 'store', 'wall', 'forge', 'market', 'shrine'] as const;
export type PlotId = typeof PLOTS[number];
export const MAX_LEVEL = 3;
export type PerkKind = 'start' | 'grant' | 'dmg' | 'health' | 'sells' | 'fest';
export const PLOT_PERK: Record<PlotId, PerkKind> = { homes: 'start', store: 'grant', wall: 'health', forge: 'dmg', market: 'sells', shrine: 'fest' };
/**
 * Perk value at each level (index = level). Kept small on purpose: at full level the two income perks
 * together (start share + wave grant share) add less than the forge's damage share (TD lessons: income snowballs).
 * start: share of the map's starting supplies · grant: share of each wave grant · dmg: tower damage share ·
 * health: gate health · sells: sales per battle that refund in full · fest: replay-track steps (see festBonus).
 */
export const PERK_STEP: Record<PerkKind, number[]> = {
  start: [0, 0.03, 0.05, 0.08],
  grant: [0, 0.02, 0.03, 0.05],
  dmg: [0, 0.02, 0.04, 0.06],
  health: [0, 1, 2, 3],
  sells: [0, 1, 2, 3],
  fest: [0, 0, 0, 1],
};
/** The most any era's buildings can add to one battle (the level-3 values). */
export const PERK_CAP: Required<BattlePerks> = { start: 0.08, grant: 0.05, dmg: 0.06, health: 3, sells: 3 };
/** Harvest to reach each level (index = level); scaled per plot and era. */
export const LEVEL_COST = [0, 30, 70, 140];
const PLOT_MUL: Record<PlotId, number> = { homes: 1, store: 1, wall: 1.15, forge: 1.3, market: 1.15, shrine: 1.5 };
const round5 = (x: number) => Math.max(5, Math.round(x / 5) * 5);
export function plotCost(era: EraId, plot: PlotId, toLevel: number): number {
  if (toLevel < 1 || toLevel > MAX_LEVEL) return 0;
  // ERA_STEP, not the place in ERA_ORDER: inserting the Norse Age, Renaissance and Jazz Age kept every older price
  return round5(LEVEL_COST[toLevel] * PLOT_MUL[plot] * (1 + 0.12 * ERA_STEP[era]));
}
export const plotKey = (era: EraId, plot: PlotId) => `${era}:${plot}`;
export const plotLevel = (s: Save, era: EraId, plot: PlotId) => s.valley.plots[plotKey(era, plot)] || 0;

const cleared = (s: Save, map: string) => !!s.maps[map] && s.maps[map].wins > 0;
/**
 * The one era unlock rule (save.ts eraOpen uses it too): the first era, any era whose previous era's finale is won,
 * and any era the v5 migration kept open for a player who had reached it before the new eras were inserted
 * (`eraPass`), so inserting an era never locks anything a player already had.
 */
export function eraUnlocked(s: Save, era: EraId): boolean {
  const i = ERA_ORDER.indexOf(era);
  if (i <= 0) return i === 0;
  return cleared(s, ERAS[ERA_ORDER[i - 1]].maps[4]) || (Array.isArray(s.eraPass) && s.eraPass.includes(era));
}
const eraIsOpen = eraUnlocked;
/** The map whose first win opens a plot ('' = open with the era). */
export function plotNeeds(era: EraId, plot: PlotId): string[] {
  const m = ERAS[era].maps;
  switch (plot) {
    case 'homes': case 'store': return [];
    case 'wall': return [m[0]];
    case 'forge': return [m[1], m[2]];
    case 'market': return [m[3]];
    case 'shrine': return [m[4]];
  }
}
export function plotOpen(s: Save, era: EraId, plot: PlotId): boolean {
  if (!eraIsOpen(s, era)) return false;
  const need = plotNeeds(era, plot);
  return !need.length || need.some((m) => cleared(s, m));
}
export type BuildCheck = 'ok' | 'locked' | 'max' | 'cost';
export function canBuild(s: Save, era: EraId, plot: PlotId): BuildCheck {
  if (!plotOpen(s, era, plot)) return 'locked';
  const lvl = plotLevel(s, era, plot);
  if (lvl >= MAX_LEVEL) return 'max';
  return s.valley.harvest >= plotCost(era, plot, lvl + 1) ? 'ok' : 'cost';
}
/** Build or upgrade one plot. Returns the new level, or 0 when nothing changed. */
export function buildPlot(s: Save, era: EraId, plot: PlotId, day = dayKey(Date.now())): number {
  if (canBuild(s, era, plot) !== 'ok') return 0;
  const lvl = plotLevel(s, era, plot) + 1;
  if (!spend(s, plotCost(era, plot, lvl))) return 0;
  s.valley.plots[plotKey(era, plot)] = lvl;
  track(s, day, 'build', 1);
  return lvl;
}
/** Anything buildable right now (for the dock badge). */
export function anyBuildable(s: Save): boolean {
  return ERA_ORDER.some((e) => PLOTS.some((p) => canBuild(s, e, p) === 'ok'));
}
/** Perk values an era's buildings give, capped. */
export function eraPerks(s: Save, era: EraId): Required<BattlePerks> & { fest: number } {
  const v = (p: PlotId) => PERK_STEP[PLOT_PERK[p]][Math.min(MAX_LEVEL, plotLevel(s, era, p))] || 0;
  return {
    start: Math.min(PERK_CAP.start, v('homes')), grant: Math.min(PERK_CAP.grant, v('store')), dmg: Math.min(PERK_CAP.dmg, v('forge')),
    health: Math.min(PERK_CAP.health, v('wall')), sells: Math.min(PERK_CAP.sells, v('market')), fest: v('shrine'),
  };
}
/** Story and replay battles get the era's perks; tower tests, weeklies, runs and previews never do. */
export const perkModes = (mode: string) => mode === 'story' || mode === 'replay';
export function withPerks(s: Save, cfg: BattleConfig): BattleConfig {
  if (!perkModes(cfg.mode)) { if (!cfg.perks) return cfg; const c = { ...cfg }; delete c.perks; return c; }
  const era = ERA_ORDER.find((e) => ERAS[e].maps.includes(cfg.mapId));
  if (!era) return cfg;
  const p = eraPerks(s, era);
  const perks: BattlePerks = {};
  for (const k of ['start', 'grant', 'dmg', 'health', 'sells'] as const) if (p[k] > 0) perks[k] = p[k];
  return Object.keys(perks).length ? { ...cfg, perks } : cfg;
}
/**
 * Level-3 shrine: every second replay win after the finale moves the replay chest track one extra step.
 * Called once per counted replay win; returns true when the extra step applies.
 */
export function festBonus(s: Save, era: EraId): boolean {
  if (eraPerks(s, era).fest <= 0) return false;
  const n = (s.valley.fest[era] || 0) + 1;
  s.valley.fest[era] = n;
  return n % 2 === 0;
}

// ── Harvest ──────────────────────────────────────────────────────────────────
export interface DailyTask { id: string; goal: number; n: number; reward: number; claimed: boolean }
export interface ValleyState {
  harvest: number;                       // balance
  total: number;                         // lifetime Harvest earned
  plots: Record<string, number>;         // `${era}:${plot}` -> level 1-3
  firstWin: Record<string, string>;      // map -> day of its last win (first win of a day pays x1.5)
  fest: Record<string, number>;          // era -> replay wins counted by the shrine
  basket: { last: string; streak: number };
  daily: { date: string; tasks: DailyTask[] };
  /** what the latest battle has already paid, so a loss, retry and win still pays once in total */
  paid: { key: string; n: number; kills: number; waves: number; finals: number; early: number; won: boolean };
}
export const emptyValley = (): ValleyState => ({
  harvest: 0, total: 0, plots: {}, firstWin: {}, fest: {}, basket: { last: '', streak: 0 }, daily: { date: '', tasks: [] },
  paid: { key: '', n: 0, kills: 0, waves: 0, finals: 0, early: 0, won: false },
});
/** Repair or fill a stored valley record (save migration). Keeps every valid field. */
export function normValley(raw: unknown): ValleyState {
  const base = emptyValley();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const r = raw as Record<string, any>;
  const num = (x: unknown, d = 0) => (typeof x === 'number' && isFinite(x) && x >= 0 ? Math.floor(x) : d);
  const rec = (x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, any>) : {});
  const v: ValleyState = { ...base, ...r } as ValleyState;
  v.harvest = num(r.harvest); v.total = Math.max(v.harvest, num(r.total));
  v.plots = {};
  for (const [k, lvl] of Object.entries(rec(r.plots))) {
    const [era, plot] = k.split(':');
    if (ERA_ORDER.includes(era as EraId) && (PLOTS as readonly string[]).includes(plot) && num(lvl) > 0) v.plots[k] = Math.min(MAX_LEVEL, num(lvl));
  }
  v.firstWin = {}; for (const [k, d] of Object.entries(rec(r.firstWin))) if (typeof d === 'string') v.firstWin[k] = d;
  v.fest = {}; for (const [k, n] of Object.entries(rec(r.fest))) if (num(n) > 0) v.fest[k] = num(n);
  const b = rec(r.basket); v.basket = { last: typeof b.last === 'string' ? b.last : '', streak: Math.min(7, num(b.streak)) };
  const d = rec(r.daily);
  v.daily = { date: typeof d.date === 'string' ? d.date : '', tasks: Array.isArray(d.tasks) ? d.tasks.filter((x: any) => x && TASKS[x.id]).map((x: any) => ({ id: x.id, goal: TASKS[x.id].goal, n: Math.min(TASKS[x.id].goal, num(x.n)), reward: TASKS[x.id].reward, claimed: !!x.claimed })) : [] };
  const p = rec(r.paid);
  v.paid = { key: typeof p.key === 'string' ? p.key : '', n: num(p.n), kills: num(p.kills), waves: num(p.waves), finals: num(p.finals), early: num(p.early), won: !!p.won };
  return v;
}
/** The one way Harvest is added. */
export function earn(s: Save, n: number): number {
  const add = Math.max(0, Math.floor(n || 0));
  s.valley.harvest += add; s.valley.total += add;
  return add;
}
/** The one way Harvest is taken. Returns false (and changes nothing) when there is not enough. */
export function spend(s: Save, n: number): boolean {
  const cost = Math.max(0, Math.floor(n || 0));
  if (s.valley.harvest < cost) return false;
  s.valley.harvest -= cost;
  return true;
}

/** Earning rules. Win bonus = WIN x (0.6 + 0.2 x stars this battle). */
export const HARVEST = { kills: 5, wave: 2, win: 20, replay: 0.6, firstOfDay: 1.5 } as const;
export interface HarvestPay { kind: 'harvest'; n: number; first: boolean }
let last: HarvestPay | null = null;
/** What the latest bankHarvest call paid (for the result sheets; display only). */
export const lastHarvest = () => last;
/** Harvest a battle is worth so far (before what it already paid). Previews pay nothing. */
export function battleHarvest(o: Outcome, stars: number, firstToday: boolean): number {
  if (o.mode === 'preview') return 0;
  const kills = o.stats.kills || 0;
  const waves = o.wavesDone ?? 0;
  let base = Math.floor(kills / HARVEST.kills) + waves * HARVEST.wave;
  if (o.won) base += Math.round(HARVEST.win * (0.6 + 0.2 * Math.max(0, Math.min(3, stars))));
  let mul = o.mode === 'replay' ? HARVEST.replay : 1;
  if (firstToday) mul *= HARVEST.firstOfDay;
  return Math.round(base * mul);
}
/**
 * Bank a battle's Harvest (wins and losses). A battle is identified by `o.key`: a later call for the same battle
 * (a loss, then Retry Wave and a win) pays only what the battle is now worth beyond what it already paid.
 * Also moves the daily tasks. `stars` = stars earned in this battle (wins only).
 */
export function bankHarvest(s: Save, o: Outcome, stars: number, now = Date.now()): HarvestPay | null {
  if (o.mode === 'preview') return null;
  const v = s.valley, day = dayKey(now);
  ensureDaily(s, day);
  const story = o.mode === 'story' || o.mode === 'replay';
  const first = o.won && story && v.firstWin[o.map] !== day;
  const worth = battleHarvest(o, stars, first);
  const prev = o.key && v.paid.key === o.key ? v.paid : { key: o.key || '', n: 0, kills: 0, waves: 0, finals: 0, early: 0, won: false };
  const kills = o.stats.kills || 0, waves = o.wavesDone ?? 0, finals = o.stats.finals || 0, early = o.stats.early || 0;
  const pay = earn(s, Math.max(0, worth - prev.n));
  // daily tasks move by what is new since the last call for this battle
  track(s, day, 'kills', Math.max(0, kills - prev.kills));
  track(s, day, 'waves', Math.max(0, waves - prev.waves));
  track(s, day, 'final', Math.max(0, finals - prev.finals));
  track(s, day, 'early', Math.max(0, early - prev.early));
  if (o.won && !prev.won) {
    if (story || o.mode === 'run') { track(s, day, 'win', 1); track(s, day, 'wins', 1); }
    if (story && stars >= 3) track(s, day, 'stars3', 1);
    if (o.health >= o.healthMax) track(s, day, 'perfect', 1);
    if (o.mode === 'test' || o.mode === 'weekly' || o.mode === 'run') track(s, day, 'challenge', 1);
  }
  if (first) v.firstWin[o.map] = day;
  v.paid = { key: o.key || '', n: Math.max(prev.n, worth), kills: Math.max(prev.kills, kills), waves: Math.max(prev.waves, waves), finals: Math.max(prev.finals, finals), early: Math.max(prev.early, early), won: prev.won || o.won };
  last = { kind: 'harvest', n: pay, first };
  return last;
}

// ── Days, the Harvest Basket and daily tasks ─────────────────────────────────
/** Local calendar day as YYYY-MM-DD. */
export function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function prevDay(day: string): string { return new Date(Date.parse(day + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10); }
/** Basket size by streak day (1-7); day 7 and on keep the top size. */
export const BASKET = [20, 25, 30, 35, 40, 45, 60];
export const basketReady = (s: Save, day: string) => s.valley.basket.last < day;
/** The streak the next claim would reach: +1 for consecutive days (up to 7); a missed day halves it instead of wiping it. */
export function nextStreak(s: Save, day: string): number {
  const b = s.valley.basket;
  if (!b.last) return 1;
  if (b.last === prevDay(day)) return Math.min(7, b.streak + 1);
  return Math.max(1, Math.floor(b.streak / 2));
}
export const basketSize = (streak: number) => BASKET[Math.max(1, Math.min(7, streak)) - 1];
/** Claim today's basket once. Returns the Harvest added (0 when already claimed today). */
export function claimBasket(s: Save, day: string): number {
  if (!basketReady(s, day)) return 0;
  const streak = nextStreak(s, day);
  s.valley.basket = { last: day, streak };
  return earn(s, basketSize(streak));
}

/** Daily task pool. `open` limits a task to players who can do it today. */
export const TASKS: Record<string, { goal: number; reward: number; open?: (s: Save) => boolean }> = {
  win: { goal: 1, reward: 25 },
  wins: { goal: 3, reward: 50 },
  kills: { goal: 120, reward: 30 },
  waves: { goal: 15, reward: 30 },
  final: { goal: 2, reward: 30, open: (s) => cleared(s, 'river_camp') },
  stars3: { goal: 1, reward: 40, open: (s) => cleared(s, 'river_camp') },
  perfect: { goal: 1, reward: 35 },
  early: { goal: 3, reward: 30, open: (s) => cleared(s, 'river_camp') },
  chest: { goal: 1, reward: 25, open: (s) => Object.keys(s.payouts).length > 0 },
  build: { goal: 1, reward: 20 },
  challenge: { goal: 1, reward: 40, open: (s) => cleared(s, ERAS.stone.maps[4]) },
};
const TASK_ORDER = Object.keys(TASKS);
function dayRandom(day: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < day.length; i++) { h ^= day.charCodeAt(i); h = Math.imul(h, 16777619); }
  let a = h | 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** Three tasks for a day: the same day always rolls the same three (among the tasks open to the player). */
export function rollTasks(s: Save, day: string): DailyTask[] {
  const rnd = dayRandom(day);
  const pool = TASK_ORDER.filter((id) => !TASKS[id].open || TASKS[id].open!(s));
  const out: DailyTask[] = [];
  while (out.length < 3 && pool.length) {
    const id = pool.splice(Math.floor(rnd() * pool.length), 1)[0];
    out.push({ id, goal: TASKS[id].goal, n: 0, reward: TASKS[id].reward, claimed: false });
  }
  return out;
}
/** Make sure today's tasks are rolled (a new day replaces yesterday's). */
export function ensureDaily(s: Save, day: string): DailyTask[] {
  if (s.valley.daily.date !== day) s.valley.daily = { date: day, tasks: rollTasks(s, day) };
  return s.valley.daily.tasks;
}
/** Move today's tasks of one kind. */
export function track(s: Save, day: string, id: string, n: number) {
  if (!(n > 0)) return;
  for (const tk of ensureDaily(s, day)) if (tk.id === id && !tk.claimed) tk.n = Math.min(tk.goal, tk.n + n);
}
/** Claim a finished task's Harvest once. Returns the Harvest added. */
export function claimTask(s: Save, day: string, index: number): number {
  const tk = ensureDaily(s, day)[index];
  if (!tk || tk.claimed || tk.n < tk.goal) return 0;
  tk.claimed = true;
  return earn(s, tk.reward);
}
/** Something waiting in the builder: basket, a finished task or an affordable building. */
export function builderNews(s: Save, day: string): number {
  let n = basketReady(s, day) ? 1 : 0;
  if (s.valley.daily.date === day) n += s.valley.daily.tasks.filter((x) => !x.claimed && x.n >= x.goal).length;
  return n + (anyBuildable(s) ? 1 : 0);
}
