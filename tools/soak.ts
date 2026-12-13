// Deep probe, tower x enemy-role matrix, random-action soak and Valley Builder fuzz (TD brief, section 10).
// Imported by tools/tests.ts. Also runs on its own for a longer soak:
//   node tools/run.mjs tools/soak.ts [gameSeconds=1300] [seed=1]
// Everything drives the real sim and save code; the fuzzer's own random numbers never touch the sim's RNG.
import type { EraId, Lane, Priority, Role, WaveDef } from '../src/types';
import { ERA_ORDER } from '../src/types';
import { ERAS, MAP_ERA } from '../src/data/eras';
import { MAPS, MAP_LIST, fullRiverCamp, posAt, savedSitesFit } from '../src/data/maps';
import type { BuiltMap } from '../src/data/maps';
import { TOWER, TOWERS, statsOf } from '../src/data/towers';
import { TESTS, WEEKLIES, testConfig, weeklyConfig, previewConfig } from '../src/data/challenges';
import { Battle, DT, MAX_OPEN_WAVES, SPEEDS } from '../src/sim/battle';
import type { BattleConfig, Enemy, SimEvent, Tower } from '../src/sim/battle';
import { botPlan } from '../src/sim/bot';
import type { BotOptions } from '../src/sim/bot';
import { makeProbe, probeStep } from '../src/sim/probe';
import type { Probe } from '../src/sim/probe';
import type { TStats, TowerDef } from '../src/types';
import * as S from '../src/meta/save';
import * as V from '../src/meta/valley';

// ── small helpers ────────────────────────────────────────────────────────────
/** The fuzzer's own seeded random numbers (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed | 0 || 1;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pick = <T>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
const ROLES: Role[] = ['runner', 'scout', 'guard', 'heavy', 'courier', 'boss'];
const LANES: Lane[] = ['land', 'water', 'elev'];
const eraRoster = (era: EraId) => [...ERAS[era].towers, ERAS[era].support];
const spawnAt = (b: Battle, role: Role, r: number, s: number, hp: number): Enemy =>
  (b as any).spawn({ role, r, hp, form: false, w: b.st.wave }, s) as Enemy;

/** Seconds a tower may stand idle with a reachable enemy inside its reach before the deep probe reports it. */
export const IDLE_LIMIT = 8;

/** Towers whose job is to hit whatever is inside their reach (not supports, crews, traps or signals). */
function attacker(d: TowerDef, s: TStats): boolean {
  if (d.kind === 'support' || d.kind === 'block' || s.uses !== undefined) return false;
  if (d.kind === 'zone') return !s.hold && ((s.dmg || 0) > 0 || (s.burn || 0) > 0);
  return (s.dmg || 0) > 0;
}
/** Kinds that work from their rally point on the road rather than from the tower itself. */
const anchoredKind = (d: TowerDef, s: TStats) => d.kind === 'zone' || d.kind === 'block' || d.kind === 'patrol' || (d.kind === 'burst' && !!s.pulse);
/** Is a reachable enemy inside this tower's reach, by the same shapes the sim tests with? */
function inReach(b: Battle, t: Tower, d: TowerDef, s: TStats, e: Enemy): boolean {
  if (e.hp <= 0 || !d.hits.includes(e.lane)) return false;
  if (d.kind === 'zone' || (d.kind === 'burst' && s.pulse)) return Math.hypot(e.x - t.rx, e.y - t.ry) <= (s.radius || 60);
  const inRange = Math.hypot(e.x - t.x, e.y - t.y) <= b.rangeOf(t);
  if (d.kind === 'patrol' && !s.fly) return inRange && e.r === t.rr && e.s >= t.s0 && e.s <= t.s1;
  return inRange;
}

// ── deep probe ───────────────────────────────────────────────────────────────
/**
 * The sim's probe (bad numbers, over-max health, stuck units, unending waves, double endings) plus:
 * a tower that can hit an enemy inside its reach must attack something within IDLE_LIMIT s; no tower damages a
 * lane it cannot reach (burns already set keep ticking); no damage comes from a sold tower; the meter, kills,
 * supplies and gate health stay consistent with the events of each step. Survives retries and resumes.
 */
export interface Watch {
  p: Probe; idle: Map<number, number>; problems: string[]; maxStepEvents: number; steps: number; hooked: Battle | null; recent: number[]; maxFrame8: number;
  /** false for a battle saved before the damage meter existed (its earlier kills are not on the meter) */
  exactMeter: boolean;
}
export function watch(b: Battle, problems: string[] = []): Watch {
  const p = makeProbe(b);
  p.problems = problems;
  const w: Watch = { p, idle: new Map(), problems, maxStepEvents: 0, steps: 0, hooked: null, recent: [], maxFrame8: 0, exactMeter: true };
  hook(w, b);
  return w;
}
/** Point the watch at another Battle object (after a resume) and forget per-enemy tracking (after a retry). */
export function rewatch(w: Watch, b: Battle) {
  w.p.b = b; w.p.track.clear(); w.p.ended.clear(); w.p.waveT = 0; w.idle.clear();
  hook(w, b);
}
function hook(w: Watch, b: Battle) {
  if (w.hooked === b) return;
  w.hooked = b;
  const hurt = (b as any).hurt as (e: Enemy, hit: number, t: Tower | null, k?: number, key?: string) => number;
  (b as any).hurt = function (this: Battle, e: Enemy, hit: number, t: Tower | null, k?: number, key?: string) {
    if (t && e.hp > 0 && hit > 0) {
      const burning = e.burn > 0 && e.burnBy === t.id; // a burn set earlier keeps ticking wherever the unit walks
      if (!burning && !TOWER[t.def].hits.includes(e.lane) && !(TOWER[t.def].support === 'guardpost' && e.lane === 'land')) bad(w, `${t.def} hit a ${e.role} on the ${e.lane} lane it cannot reach`);
      if (!this.st.towers.includes(t)) bad(w, `damage from a ${t.def} that is no longer on the map`);
    }
    return hurt.call(this, e, hit, t, k, key);
  };
}
function bad(w: Watch, m: string) {
  const st = w.p.b.st;
  if (w.problems.length < 60) w.problems.push(`${st.cfg.mapId} w${st.wave} t${st.tick}: ${m}`);
}

/** One step under the deep probe. Returns this step's events. */
export function watchStep(w: Watch): SimEvent[] {
  const b = w.p.b;
  b.events.length = 0; // events from player actions are not part of the step
  const sup0 = b.st.supplies, hp0 = b.st.health, kills0 = b.st.stats.kills;
  let evs: SimEvent[] = [];
  const step = b.step;
  b.step = function (this: Battle) { step.call(this); evs = this.events.slice(); };
  try { probeStep(w.p); } finally { delete (b as any).step; }
  w.steps++;
  if (evs.length > w.maxStepEvents) w.maxStepEvents = evs.length;
  // the UI drains events once per frame of up to 8 steps, and the sim keeps at most 400 waiting
  w.recent.push(evs.length); if (w.recent.length > 8) w.recent.shift();
  const frame8 = w.recent.reduce((a, x) => a + x, 0);
  if (frame8 > w.maxFrame8) w.maxFrame8 = frame8;
  const st = b.st;
  // supplies move during a wave only by wave grants; health only by leaks; kills only by kill events
  const grants = evs.filter((e) => e.type === 'wave_clear').reduce((a, e) => a + (e.a || 0), 0);
  if (st.supplies - sup0 !== grants) bad(w, `supplies moved by ${st.supplies - sup0} in a step that paid ${grants}`);
  const leaked = evs.filter((e) => e.type === 'leak').reduce((a, e) => a + (e.n || 0), 0);
  if (st.phase !== 'lost' ? st.health !== hp0 - leaked : st.health !== 0) bad(w, `gate went ${hp0} -> ${st.health} with ${leaked} leaked`);
  if (st.stats.kills - kills0 !== evs.filter((e) => e.type === 'kill').length) bad(w, 'kill count and kill events disagree');
  // idle towers
  for (const t of st.towers) {
    const d = TOWER[t.def], s = b.stats(t);
    if (!attacker(d, s)) continue;
    let any = false, hit = false;
    for (const e of st.enemies) if (inReach(b, t, d, s, e)) { any = true; if (e.hitT === st.tick) hit = true; }
    if (d.kind !== 'zone') hit = t.shotAt === st.tick;
    if (!any || hit) { w.idle.set(t.id, 0); continue; }
    const v = (w.idle.get(t.id) || 0) + DT;
    w.idle.set(t.id, v);
    const limit = Math.max(IDLE_LIMIT, s.cd / 0.45 + 2);
    if (v > limit && v - DT <= limit) bad(w, `${t.def} #${t.id} stood idle ${limit.toFixed(1)} s with a reachable enemy in reach`);
  }
  if (w.steps % 15 === 0) sane(b, w.problems, 'step', w.exactMeter);
  return evs;
}

/** Plain-data checks on a battle state. Cheap enough to run after every action. */
export function sane(b: Battle, out: string[], tag: string, exactMeter = true) {
  const st = b.st;
  const bad = (m: string) => { if (out.length < 60) out.push(`${tag} ${st.cfg.mapId} w${st.wave} ${st.phase} t${st.tick}: ${m}`); };
  if (!Number.isInteger(st.supplies) || st.supplies < 0) bad(`supplies ${st.supplies}`);
  if (!Number.isInteger(st.health) || st.health < 0 || st.health > st.healthMax) bad(`gate ${st.health}/${st.healthMax}`);
  const leakCost = st.stats.leaks.reduce((a, l) => a + l.cost, 0);
  if (st.phase !== 'lost' && st.health !== st.healthMax - leakCost) bad(`gate ${st.health} is not ${st.healthMax} minus ${leakCost} leaked`);
  if (st.wave < 0 || st.wave > b.totalWaves || (st.phase === 'won') !== (st.wave === b.totalWaves)) bad(`wave index ${st.wave} of ${b.totalWaves}`);
  if (st.phase === 'plan' && (st.open.length || st.enemies.length)) bad('planning with a wave still out');
  if (st.phase === 'wave') {
    if (!st.open.length || st.open.length > MAX_OPEN_WAVES) bad(`${st.open.length} open waves`);
    for (let i = 1; i < st.open.length; i++) if (st.open[i].w <= st.open[i - 1].w) bad('open waves out of order');
    if (st.open.some((o) => o.w > st.wave)) bad('an open wave ahead of the wave counter');
    for (const e of st.enemies) if (!st.open.some((o) => o.w === e.wave)) bad(`enemy ${e.id} belongs to closed wave ${e.wave}`);
    for (let i = st.spawnIdx; i < st.spawns.length; i++) if (!st.open.some((o) => o.w === st.spawns[i].w)) { bad(`a pending spawn of closed wave ${st.spawns[i].w}`); break; }
  }
  if (st.spawnIdx < 0 || st.spawnIdx > st.spawns.length) bad('spawn index out of range');
  const ids = new Set<number>(), sites = new Set<string>(), linked = new Set<number>();
  for (const t of st.towers) {
    if (ids.has(t.id) || t.id >= st.nextId) bad(`tower id ${t.id} reused or ahead of nextId`);
    ids.add(t.id);
    if (t.site) { if (sites.has(t.site)) bad(`two towers on ${t.site}`); sites.add(t.site); if (!st.sitesOpen.includes(t.site)) bad(`${t.def} on closed spot ${t.site}`); if (!b.site(t.site)) bad(`${t.def} on unknown spot ${t.site}`); }
    else if (!t.free) bad(`bought ${t.def} with no spot`);
    if (![0, 1, 2].includes(t.lvl) || (t.lvl < 2 ? t.branch !== -1 : t.branch !== 0 && t.branch !== 1)) bad(`${t.def} level ${t.lvl} branch ${t.branch}`);
    if (!Number.isInteger(t.spent) || t.spent < 0 || (t.free && t.spent)) bad(`${t.def} spent ${t.spent}`);
    if (TOWER[t.def].kind === 'support' && t.lvl) bad('an upgraded support building');
  }
  for (const t of st.towers) if (TOWER[t.def].kind === 'support') {
    if (new Set(t.links).size !== t.links.length || t.links.length > b.linkCap(t)) bad(`${t.def} links ${t.links} over cap ${b.linkCap(t)}`);
    for (const id of t.links) {
      const x = b.tower(id);
      if (!x || TOWER[x.def].kind === 'support') bad(`${t.def} linked to missing or support tower ${id}`);
      if (linked.has(id)) bad(`tower ${id} linked to two supports`);
      linked.add(id);
    }
  }
  for (const p of st.purchases) if (!b.tower(p.tower) || !Number.isInteger(p.cost) || p.cost < 0) { bad(`stale or bad purchase ${JSON.stringify(p)}`); break; }
  if (st.freeSwitch < 0 || st.freeMove < 0 || st.reserve < 0 || (st.freeSells || 0) < 0) bad('a free-use counter went negative');
  const eids = new Set<number>();
  for (const e of st.enemies) {
    if (eids.has(e.id) || e.id >= st.nextId) bad(`enemy id ${e.id} reused`);
    eids.add(e.id);
    if (st.phase === 'wave' && !(e.hp > 0)) bad(`dead enemy ${e.id} left on the road`);
    if (e.hp > e.max + 1e-6 || e.s < 0 || e.s > b.routes[e.r].len + 1e-6) bad(`enemy ${e.id} hp ${e.hp}/${e.max} at ${e.s}`);
  }
  const mk = Object.values(st.dmg).reduce((a, d) => a + d.kills, 0);
  if (exactMeter ? mk !== st.stats.kills : mk > st.stats.kills) bad(`meter books ${mk} kills, stats ${st.stats.kills}`);
  const nf = nonFinite(st, 'st');
  if (nf) bad(`non-finite number at ${nf}`);
}
function nonFinite(x: unknown, path: string): string {
  if (typeof x === 'number') return Number.isFinite(x) ? '' : path;
  if (x && typeof x === 'object') {
    if (Array.isArray(x)) { for (let i = 0; i < x.length; i++) { const r = nonFinite(x[i], path + '[' + i + ']'); if (r) return r; } }
    else for (const k of Object.keys(x)) { const r = nonFinite((x as any)[k], path + '.' + k); if (r) return r; }
  }
  return '';
}

/** The bot plays a whole battle under the deep probe (deciding early calls per step, like botPlay). */
export function deepProbeBattle(map: BuiltMap, cfg: BattleConfig, opt: BotOptions = {}): { won: boolean; problems: string[]; seconds: number; maxStepEvents: number; maxFrame8: number } {
  const b = new Battle(map, cfg);
  const w = watch(b);
  let guard = 200;
  while (b.st.phase !== 'won' && b.st.phase !== 'lost' && guard-- > 0) {
    if (b.st.phase === 'plan') { botPlan(b, opt); b.startWave(); sane(b, w.problems, 'start'); }
    let n = Math.round(700 / DT), open = b.st.open.length;
    while (b.st.phase === 'wave' && n-- > 0) {
      watchStep(w);
      if (b.st.phase !== 'wave') break;
      if (opt.early && b.st.health >= b.st.healthMax && b.st.enemies.length <= 3 && b.canCallEarly()) b.callEarly();
      if (opt.early && b.st.open.length !== open) { open = b.st.open.length; botPlan(b, opt); }
    }
    if (b.st.phase === 'wave') { bad(w, 'a wave never ended'); break; }
  }
  sane(b, w.problems, 'end');
  return { won: b.st.phase === 'won', problems: w.problems, seconds: w.steps * DT, maxStepEvents: w.maxStepEvents, maxFrame8: w.maxFrame8 };
}

// ── tower x enemy-role matrix ────────────────────────────────────────────────
/** A quiet battle for one tower: a wave that stays open (its only group is far in the future), no grants, a huge gate. */
function rig(m: BuiltMap, def: string): Battle {
  const waves: WaveDef[] = [{ groups: [{ t: 1e5, role: 'runner', n: 1, gap: 1, route: m.routes[0].id }] }];
  return new Battle(m, { mapId: m.id, mode: 'story', seed: 5, roster: [def], waves, start: 1e6, health: 1e6, noProject: true, noGrant: true, hpMul: 1 });
}
interface Spot { m: BuiltMap; site: string; r: number; s: number; len: number }
/** Road stretches on one lane, sampled every 12 px. */
function laneRuns(b: Battle, ri: number, lane: Lane, inside: (x: number, y: number) => boolean): { a: number; b: number }[] {
  const out: { a: number; b: number }[] = [];
  const len = b.routes[ri].len;
  let from = -1;
  for (let s = 0; s <= len; s += 12) {
    const p = posAt(b.routes[ri], s);
    const okHere = b.laneAt(ri, s) === lane && inside(p.x, p.y);
    if (okHere && from < 0) from = s;
    if ((!okHere || s + 12 > len) && from >= 0) { out.push({ a: from, b: s }); from = -1; }
  }
  return out;
}
/** Where an enemy walking on `lane` spends longest inside the tower's reach (anchored kinds: walking past the rally point). */
function bestSpot(def: string, lane: Lane, rigs: Map<string, Battle>): Spot | null {
  const d = TOWER[def], s0 = statsOf(def, 0, -1);
  let best: Spot | null = null;
  for (const m of MAP_LIST) {
    if (lane === 'water' && !m.built.some((r) => r.water.length)) continue;
    if (lane === 'elev' && !m.built.some((r) => r.elev.length)) continue;
    let b = rigs.get(m.id + ':' + def);
    if (!b) { b = rig(m, def); rigs.set(m.id + ':' + def, b); }
    for (const site of m.sites) {
      const pos = b.site(site.id)!;
      if (anchoredKind(d, s0)) {
        const t = b.place(def, site.id)!; const rr = t.rr, rs = t.rs; b.sell(t.id);
        if (b.laneAt(rr, rs) !== lane) continue;
        const run = laneRuns(b, rr, lane, () => true).find((x) => x.a <= rs + 12 && x.b >= rs - 12);
        if (!run) continue;
        const from = Math.max(run.a, rs - 150);
        const len = (rs - from) + Math.min(run.b - rs, 100);
        if (!best || len > best.len) best = { m, site: site.id, r: rr, s: from, len };
      } else {
        const reach = s0.range * 0.92;
        for (let ri = 0; ri < b.routes.length; ri++) {
          for (const run of laneRuns(b, ri, lane, (x, y) => Math.hypot(x - pos.x, y - pos.y) <= reach)) {
            if (!best || run.b - run.a > best.len) best = { m, site: site.id, r: ri, s: run.a, len: run.b - run.a };
          }
        }
      }
    }
  }
  return best && best.len >= 36 ? best : null;
}
/**
 * A point on a lane the tower cannot hit, inside its reach, and a bait the tower can hit walking right past it (so
 * splashes, chains, lines and zones land next to the blind unit). Closest bait wins.
 */
function blindSpot(def: string, lane: Lane, rigs: Map<string, Battle>): (Spot & { dist: number; bait?: { r: number; s: number } }) | null {
  const d = TOWER[def], s0 = statsOf(def, 0, -1);
  let best: (Spot & { dist: number; bait?: { r: number; s: number } }) | null = null;
  for (const m of MAP_LIST) {
    if (lane === 'water' && !m.built.some((r) => r.water.length)) continue;
    if (lane === 'elev' && !m.built.some((r) => r.elev.length)) continue;
    let b = rigs.get(m.id + ':' + def);
    if (!b) { b = rig(m, def); rigs.set(m.id + ':' + def, b); }
    for (const site of m.sites) {
      const t = b.place(def, site.id)!;
      const anchored = anchoredKind(d, s0);
      const ax = anchored ? t.rx : t.x, ay = anchored ? t.ry : t.y, rr = t.rr, rs = t.rs;
      b.sell(t.id);
      const reach = d.kind === 'zone' || (d.kind === 'burst' && s0.pulse) ? (s0.radius || 60) * 0.85 : anchored ? 28 : s0.range * 0.85;
      // bait points: anchored kinds walk past the rally; others anywhere the tower can hit inside its range
      const baits: { r: number; s: number; x: number; y: number }[] = [];
      if (anchored) { if (d.hits.includes(b.laneAt(rr, rs))) { const p = posAt(b.routes[rr], rs); baits.push({ r: rr, s: rs, x: p.x, y: p.y }); } }
      else for (let ri = 0; ri < b.routes.length; ri++) for (let s = 0; s <= b.routes[ri].len; s += 12) {
        const p = posAt(b.routes[ri], s);
        if (d.hits.includes(b.laneAt(ri, s)) && Math.hypot(p.x - t.x, p.y - t.y) <= s0.range * 0.8) baits.push({ r: ri, s, x: p.x, y: p.y });
      }
      for (let ri = 0; ri < b.routes.length; ri++) {
        const r = b.routes[ri];
        for (let s = 0; s <= r.len; s += 8) {
          if (b.laneAt(ri, s) !== lane) continue;
          const p = posAt(r, s);
          if (Math.hypot(p.x - ax, p.y - ay) > reach) continue;
          let bait: { r: number; s: number } | undefined, dist = 1e6;
          for (const q of baits) { const dd = Math.hypot(q.x - p.x, q.y - p.y); if (dd < dist) { dist = dd; bait = { r: q.r, s: Math.max(0, q.s - (anchored ? 150 : 60)) }; } }
          if (!best || dist < best.dist) best = { m, site: site.id, r: ri, s, len: 0, dist, bait };
        }
      }
    }
  }
  return best;
}
/** Crews let scouts slip past (only chains catch them): the one designed gap in the matrix. */
const designedMiss = (def: string, role: Role) => TOWER[def].kind === 'block' && TOWER[def].proj !== 'chain' && role === 'scout';

export interface MatrixResult { problems: string[]; cells: number; runs: number; blind: number; misses: string[]; skipped: string[] }
/**
 * Every combat tower x every enemy role x every lane the tower can reach: the tower damages it, the damage is booked
 * on that tower, and a kill is paid exactly once (no leak, one kill event, one meter kill). Every lane a tower cannot
 * reach: a unit standing there inside its reach is never damaged, even while the tower fights next to it.
 */
export function towerMatrix(): MatrixResult {
  const res: MatrixResult = { problems: [], cells: 0, runs: 0, blind: 0, misses: [], skipped: [] };
  const bad = (m: string) => { if (res.problems.length < 60) res.problems.push(m); };
  const rigs = new Map<string, Battle>();
  const combat = TOWERS.filter((d) => d.kind !== 'support' && (statsOf(d.id, 0, -1).dmg || 0) > 0);
  for (const d of combat) {
    for (const lane of LANES) {
      if (!d.hits.includes(lane)) continue;
      const spot = bestSpot(d.id, lane, rigs);
      if (!spot) { res.skipped.push(`${d.id}/${lane}`); continue; }
      for (const role of ROLES) {
        res.cells++;
        const tag = `${d.id} vs ${role} on ${lane} (${spot.m.id} ${spot.site})`;
        // 1. it gets hurt, while on that lane, and the meter books it on this tower (a short stream of three,
        //    so a fixed-rhythm pulse gets a fair chance at a fast unit)
        const b = rig(spot.m, d.id);
        const t = b.place(d.id, spot.site)!;
        b.startWave();
        const stream: Enemy[] = [];
        let hurt = false;
        for (let i = 0; i < 30 * 25 && !hurt; i++) {
          if (i % 27 === 0 && stream.length < 3) stream.push(spawnAt(b, role, spot.r, spot.s, 1e6));
          if (stream.length === 3 && !stream.some((x) => b.st.enemies.includes(x))) break;
          const hp = stream.map((x) => x.hp);
          b.step();
          stream.forEach((x, k) => { if (x.hp < hp[k] && x.hp > 0 && x.lane === lane) hurt = true; });
          b.events.length = 0;
        }
        res.runs++;
        if (designedMiss(d.id, role)) { if (hurt) bad(`${tag}: crews are not meant to catch scouts`); else res.misses.push(`${d.id}/${role}`); continue; }
        if (!hurt) { bad(`${tag}: never damaged it`); continue; }
        const line = b.st.dmg[String(t.id)];
        if (!line || line.def !== d.id || !(line.dmg > 0) || Math.abs(line.dmg - t.dealt) > 1e-6) bad(`${tag}: damage not booked on the tower (${JSON.stringify(b.st.dmg)})`);
        if (Object.keys(b.st.dmg).some((k) => k !== String(t.id))) bad(`${tag}: damage booked elsewhere: ${Object.keys(b.st.dmg)}`);
        // 2. a unit with almost no health dies to it, and the kill is paid exactly once
        const c = rig(spot.m, d.id);
        const tc = c.place(d.id, spot.site)!;
        c.startWave();
        const units: Enemy[] = [];
        const ends = new Map<number, string[]>();
        let allKills = 0;
        for (let i = 0; i < 30 * 30; i++) {
          if (i % 27 === 0 && units.length < 3) units.push(spawnAt(c, role, spot.r, spot.s, 0.001));
          c.step();
          for (const ev of c.events) {
            if (ev.type === 'kill') allKills++;
            if ((ev.type === 'kill' || ev.type === 'leak') && ev.id !== undefined) ends.set(ev.id, [...(ends.get(ev.id) || []), ev.type]);
          }
          c.events.length = 0;
          if (units.length === 3 && !units.some((x) => c.st.enemies.includes(x)) && i > 30 * 3) break;
        }
        res.runs++;
        const lc = c.st.dmg[String(tc.id)];
        const kills = units.filter((x) => (ends.get(x.id) || []).join() === 'kill').length;
        for (const x of units) if ((ends.get(x.id) || []).length !== 1) bad(`${tag}: unit ${x.id} ended ${JSON.stringify(ends.get(x.id) || [])}`);
        if (kills < 1) bad(`${tag}: none of three nearly dead units was killed`);
        if (!lc || lc.kills !== tc.kills || lc.kills < 1 || c.st.stats.kills !== allKills || c.st.stats.kills !== Object.values(c.st.dmg).reduce((a, x) => a + x.kills, 0)) bad(`${tag}: kill booked ${lc ? lc.kills : 0} on the meter, ${tc.kills} on the tower, ${c.st.stats.kills} in stats, ${allKills} events`);
        if (allKills === kills && lc && Math.abs(lc.dmg - 0.001 * kills) > 1e-9) bad(`${tag}: booked ${lc.dmg} for ${kills} kills of units with 0.001 health`);
      }
    }
    // lanes it cannot reach
    for (const lane of LANES) {
      if (d.hits.includes(lane)) continue;
      const spot = blindSpot(d.id, lane, rigs);
      if (!spot) continue;
      res.blind++;
      const b = rig(spot.m, d.id);
      const t = b.place(d.id, spot.site)!;
      b.startWave();
      const victim = spawnAt(b, 'runner', spot.r, spot.s, 1e6);
      victim.spd = 0;
      if (spot.bait) spawnAt(b, 'heavy', spot.bait.r, spot.bait.s, 1e6);
      for (let i = 0; i < 30 * 12; i++) { b.step(); b.events.length = 0; }
      res.runs++;
      if (victim.hp < 1e6) bad(`${d.id} (hits ${d.hits}) damaged a unit on the ${lane} lane at ${spot.m.id} ${spot.site} (${(1e6 - victim.hp).toFixed(1)})`);
      if (spot.bait && !(t.dealt > 0)) res.skipped.push(`${d.id}/${lane} blind check: bait not hit`);
    }
  }
  return res;
}

// ── random-action soak ───────────────────────────────────────────────────────
type Act = { k: string; at: number; d?: string; s?: string; id?: number; n?: number; p?: Priority };
/** Apply one logged player action (shared by the soak and its replay). */
function applyAct(b: Battle, a: Act): unknown {
  switch (a.k) {
    case 'place': return b.place(a.d!, a.s!);
    case 'up': return b.upgrade(a.id!, a.n);
    case 'switch': return b.switchBranch(a.id!);
    case 'sell': return b.sell(a.id!);
    case 'undo': return b.undo();
    case 'early': return b.callEarly();
    case 'start': return b.startWave();
    case 'retry': return b.retryWave();
    case 'restart': return b.restartFromProject();
    case 'project': b.chooseProject(a.n!); return true;
    case 'unproject': b.undoProject(); return true;
    case 'prio': b.setPriority(a.id!, a.p!); return true;
    case 'mode': b.setMode(a.id!, a.n!); return true;
    case 'link': return b.toggleLink(a.id!, a.n!);
    case 'move': return b.move(a.id!, a.s!);
    case 'channel': b.setChannel(a.n!); return true;
    case 'reserve': return b.useReserve();
    case 'bot': botPlan(b, { style: (['mixed', 'strong', 'lazy', 'rush'] as const)[a.n || 0] }); return true;
  }
  return undefined;
}
const BOOL_ACTS = new Set(['up', 'switch', 'sell', 'undo', 'early', 'start', 'link', 'move', 'reserve']);

export interface SoakResult {
  problems: string[]; seconds: number; steps: number; battles: number; frames: number;
  actions: Record<string, number>; done: Record<string, number>; replays: number; resumes: number;
  maxStepEvents: number; maxFrameEvents: number; outcomes: Record<string, number>;
  /** battles started per map id */
  maps: Record<string, number>;
}
function pickBattle(r: () => number, eras?: EraId[]): { map: BuiltMap; cfg: BattleConfig } {
  const k = r(), seed = Math.floor(r() * 1e6);
  if (eras) {
    // only these eras: their tower tests, previews of their towers, and their story / replay maps
    if (k < 0.15) { const t = pick(r, TESTS.filter((x) => eras.includes(x.era))); const cfg = testConfig(t.tower, seed); return { map: MAPS[cfg.mapId], cfg }; }
    if (k < 0.2) { const cfg = previewConfig(pick(r, TOWERS.filter((d) => eras.includes(d.era))).id, seed); return { map: MAPS[cfg.mapId], cfg }; }
  } else if (k < 0.1) { const t = pick(r, TESTS); const cfg = testConfig(t.tower, seed); return { map: MAPS[cfg.mapId], cfg }; }
  if (!eras && k < 0.18) { const w = pick(r, WEEKLIES); const cfg = weeklyConfig(w.id, seed); return { map: MAPS[cfg.mapId], cfg }; }
  if (!eras && k < 0.22) { const cfg = previewConfig(pick(r, TOWERS).id, seed); return { map: MAPS[cfg.mapId], cfg }; }
  if (!eras && k < 0.27) { return { map: fullRiverCamp(), cfg: { mapId: 'river_camp', mode: r() < 0.5 ? 'run' : 'replay', seed, roster: eraRoster('stone'), boons: r() < 0.5 ? ['gate', 'supply', 'move', 'link', 'swap'].filter(() => r() < 0.5) : undefined } }; }
  const m = pick(r, eras ? MAP_LIST.filter((x) => eras.includes(x.era)) : MAP_LIST);
  const cfg: BattleConfig = { mapId: m.id, mode: r() < 0.7 ? 'story' : 'replay', seed, roster: r() < 0.5 ? S.arrivalRoster(m.id) : eraRoster(m.era), hpMul: m.hpMul * pick(r, [0.4, 0.8, 1, 1, 1.4]) };
  if (r() < 0.4) cfg.perks = { start: pick(r, [0, 0.05, 0.08]), grant: pick(r, [0, 0.03, 0.05]), dmg: pick(r, [0, 0.04, 0.06]), health: pick(r, [0, 1, 3]), sells: pick(r, [0, 1, 3]) };
  return { map: m, cfg };
}

/**
 * Random player actions at random moments, with random frame times and speeds, for `seconds` of battle time.
 * Every action and step is checked (money rules for each action, the deep probe for each step, a plain-data check
 * after each action). Each battle's action log is then replayed one step at a time at 1x with no saves: the final
 * state must match exactly, so speed, frame timing and save-and-resume never change a battle.
 */
/** `eras` limits the random battles to those eras (story, replay, their tower tests and previews). */
export function soak(seed: number, seconds: number, eras?: EraId[]): SoakResult {
  const r = rng(seed);
  const res: SoakResult = { problems: [], seconds: 0, steps: 0, battles: 0, frames: 0, actions: {}, done: {}, replays: 0, resumes: 0, maxStepEvents: 0, maxFrameEvents: 0, outcomes: {}, maps: {} };
  const problems = res.problems;
  while (res.seconds < seconds && problems.length < 40) {
    const { map, cfg } = pickBattle(r, eras);
    let b = new Battle(map, cfg);
    const w = watch(b, problems);
    const log: Act[] = [];
    let steps = 0, speed: number = pick(r, SPEEDS), acc = 0, planFrames = 0, battleSteps = 0;
    const budget = Math.min(seconds - res.seconds, 60 + r() * 180) / DT;
    res.battles++; res.maps[cfg.mapId] = (res.maps[cfg.mapId] || 0) + 1;
    const say = (m: string) => { if (problems.length < 60) problems.push(`soak ${cfg.mapId} ${cfg.mode} seed ${cfg.seed} w${b.st.wave} ${b.st.phase}: ${m}`); };
    const act = (a: Omit<Act, 'at'>) => {
      const full = { ...a, at: steps } as Act;
      res.actions[a.k] = (res.actions[a.k] || 0) + 1;
      const st = b.st, sup = st.supplies, before = JSON.stringify(st);
      // what the rules say this action may cost or pay
      const tw = a.id !== undefined ? b.tower(a.id) : undefined;
      const expect =
        a.k === 'place' ? -TOWER[a.d!].cost :
        a.k === 'up' && tw ? -b.upgradeCost(tw) :
        a.k === 'switch' && tw ? -b.switchCost(tw) :
        a.k === 'sell' && tw ? b.sellValue(tw) :
        a.k === 'undo' && st.purchases.length ? st.purchases[st.purchases.length - 1].cost :
        a.k === 'early' ? b.earlyBonus() : null;
      if (a.k === 'sell' && tw && !tw.free) {
        const v = b.sellValue(tw);
        if (v > tw.spent || v < Math.floor(tw.spent * 0.75)) say(`sell value ${v} for a tower that cost ${tw.spent}`);
        if (st.phase !== 'plan' && v > Math.floor(tw.spent * 0.75) && !(st.freeSells || 0)) say(`full refund (${v} of ${tw.spent}) for a ${tw.def} sold during a wave`);
      }
      let out: unknown;
      try { out = applyAct(b, full); } catch (e) { say(`${a.k} threw ${(e as Error).stack}`); return; }
      log.push(full);
      const okDone = a.k === 'place' ? !!out : BOOL_ACTS.has(a.k) ? out === true : true;
      if (okDone) res.done[a.k] = (res.done[a.k] || 0) + 1;
      if (expect !== null && (a.k === 'place' || BOOL_ACTS.has(a.k))) {
        const delta = b.st.supplies - sup;
        if (okDone && delta !== expect) say(`${a.k} ${JSON.stringify(a)} moved supplies by ${delta}, rules say ${expect}`);
      }
      if (!okDone && (a.k === 'place' || BOOL_ACTS.has(a.k)) && JSON.stringify(b.st) !== before) say(`a refused ${a.k} ${JSON.stringify(a)} still changed the battle`);
      if (a.k === 'retry' || a.k === 'restart') rewatch(w, b);
      sane(b, problems, 'after ' + a.k);
    };
    const resume = () => {
      if (cfg.mode === 'preview') return;
      res.resumes++;
      const raw = JSON.stringify({ cfg: b.st.cfg, st: b.st, snapshot: b.snapshot, mid: b.midSnapshot });
      const sb = JSON.parse(raw);
      if (!savedSitesFit(map, sb.st)) say('a fresh save does not fit its own map (resume would drop it)');
      if (sb.st.v !== 2) say(`saved battle state version ${sb.st.v}`);
      const nb = new Battle(map, sb.cfg, sb.st); nb.snapshot = sb.snapshot; nb.midSnapshot = sb.mid;
      if (JSON.stringify(nb.st) !== JSON.stringify(b.st)) say('resuming changed the battle state');
      b = nb; rewatch(w, b);
      log.push({ k: 'resume', at: steps });
    };
    const randomTower = () => (b.st.towers.length ? pick(r, b.st.towers) : undefined);
    const randomAction = (plan: boolean) => {
      const x = r(), st = b.st;
      const t = randomTower();
      if (x < 0.08 && plan) act({ k: 'bot', n: Math.floor(r() * 4) });
      else if (x < 0.3) act({ k: 'place', d: pick(r, cfg.roster), s: pick(r, st.sitesOpen) });
      else if (x < 0.45 && t) act({ k: 'up', id: t.id, n: pick(r, [-1, 0, 1]) });
      else if (x < 0.5 && t) act({ k: 'switch', id: t.id });
      else if (x < 0.545 && t) act({ k: 'sell', id: t.id });
      else if (x < 0.64) act({ k: 'undo' });
      else if (x < 0.68 && t) act({ k: 'prio', id: t.id, p: pick(r, ['first', 'strong', 'crowd'] as Priority[]) });
      else if (x < 0.7 && t) act({ k: 'mode', id: t.id, n: pick(r, [0, 1]) });
      else if (x < 0.74 && t && st.towers.length > 1) act({ k: 'link', id: t.id, n: pick(r, st.towers).id });
      else if (x < 0.78 && t) act({ k: 'move', id: t.id, s: pick(r, st.sitesOpen) });
      // projects only where the UI offers them: the choice when it is due, and the swap in the same break
      else if (x < 0.84 && map.projects && (b.projectReady() || (st.project >= 0 && !st.projectDue && st.wave === (map.projectAfter ?? -9) + 1))) act({ k: r() < 0.75 ? 'project' : 'unproject', n: pick(r, [0, 1]) });
      else if (x < 0.86 && map.channels) act({ k: 'channel', n: pick(r, [0, 1]) });
      else if (x < 0.88) act({ k: 'reserve' });
      else if (x < 0.93 && !plan) act({ k: 'early' });
      else if (x < 0.95) resume();
      else if (x < 0.965 && b.snapshot) act({ k: 'retry' });
      else if (x < 0.97 && b.midSnapshot) act({ k: 'restart' });
      else { speed = pick(r, SPEEDS); log.push({ k: 'speed', at: steps, n: speed }); res.actions.speed = (res.actions.speed || 0) + 1; }
    };
    while (battleSteps < budget && problems.length < 40) {
      const st = b.st;
      if (st.phase === 'won') break;
      if (st.phase === 'lost') {
        const x = r();
        if (x < 0.6 && b.snapshot) act({ k: 'retry' });
        else if (x < 0.8 && b.midSnapshot) act({ k: 'restart' });
        else break;
        continue;
      }
      res.frames++;
      if (st.phase === 'plan') {
        planFrames++;
        const n = 1 + Math.floor(r() * 4);
        for (let i = 0; i < n && b.st.phase === 'plan'; i++) randomAction(true);
        if (b.st.phase !== 'plan') continue;
        if (r() < 0.3 || planFrames > 8) {
          if (b.projectReady()) act({ k: 'project', n: pick(r, [0, 1]) });
          act({ k: 'start' });
          planFrames = 0; acc = 0;
        }
        continue;
      }
      // a frame during a wave: maybe an action, then the UI's fixed-step loop (at most 8 steps per frame)
      if (r() < 0.06) randomAction(false);
      if (b.st.phase !== 'wave') continue;
      acc += (0.008 + r() * 0.092) * speed;
      let n = 0, frameEvents = 0;
      while (acc >= DT && n++ < 8 && b.st.phase === 'wave') {
        const evs = watchStep(w);
        frameEvents += evs.length;
        acc -= DT; steps++; battleSteps++;
      }
      if (n >= 8) acc = 0;
      if (frameEvents > res.maxFrameEvents) res.maxFrameEvents = frameEvents;
    }
    res.steps += battleSteps; res.seconds += battleSteps * DT;
    res.maxStepEvents = Math.max(res.maxStepEvents, w.maxStepEvents);
    res.outcomes[b.st.phase] = (res.outcomes[b.st.phase] || 0) + 1;
    sane(b, problems, 'end');
    // replay the same actions one step at a time at 1x, without saves or speed changes
    try {
      const x = new Battle(map, cfg);
      let k = 0, i = 0;
      for (;;) {
        while (i < log.length && log[i].at === k) { if (log[i].k !== 'resume' && log[i].k !== 'speed') applyAct(x, log[i]); i++; }
        if (k >= steps) break;
        if (x.st.phase !== 'wave') { say(`replay left the wave early at step ${k} of ${steps}`); break; }
        x.step(); x.events.length = 0; k++;
      }
      res.replays++;
      if (JSON.stringify(x.st) !== JSON.stringify(b.st) || x.snapshot !== b.snapshot || x.midSnapshot !== b.midSnapshot) say(`a 1x replay of ${log.length} actions over ${steps} steps ended differently`);
    } catch (e) { say(`replay threw ${(e as Error).stack}`); }
  }
  return res;
}

// ── Valley Builder fuzz ──────────────────────────────────────────────────────
/**
 * Random Valley Builder use over many days (clock sometimes set back): building, spending, baskets, daily tasks
 * and banked battles. Harvest only moves by the amounts each rule reports, never goes negative, plot levels stay
 * 0-3 and only open plots are built, perks stay capped, the same battle never pays twice, and every save survives
 * a migrate round trip unchanged.
 */
export function valleyFuzz(seed: number, ops: number): { problems: string[]; done: Record<string, number> } {
  const r = rng(seed);
  const problems: string[] = [], done: Record<string, number> = {};
  const s = S.newSave();
  let dayMs = Date.UTC(2026, 2, 1, 12);
  const bad = (m: string) => { if (problems.length < 40) problems.push(m); };
  const maps = MAP_LIST.map((m) => m.id);
  const keys: string[] = [];
  for (let i = 0; i < ops && problems.length < 40; i++) {
    if (r() < 0.12) dayMs += (r() < 0.1 ? -1 : 1 + Math.floor(r() * 2)) * 86400000;
    const day = V.dayKey(dayMs), h0 = s.valley.harvest, x = r();
    const plotsBefore = JSON.stringify(s.valley.plots);
    let expect: number | null = null, k = '';
    if (x < 0.25) {
      k = 'build'; const era = pick(r, ERA_ORDER), plot = pick(r, V.PLOTS);
      const can = V.canBuild(s, era, plot), lvl = V.plotLevel(s, era, plot);
      const got = V.buildPlot(s, era, plot, day);
      if ((got > 0) !== (can === 'ok')) bad(`build ${era}:${plot} returned ${got} when canBuild said ${can}`);
      if (got && (got !== lvl + 1 || !V.plotOpen(s, era, plot))) bad(`build ${era}:${plot} went ${lvl} -> ${got}`);
      expect = got ? -V.plotCost(era, plot, got) : 0;
    } else if (x < 0.35) { k = 'basket'; const ready = V.basketReady(s, day); expect = V.claimBasket(s, day); if (!ready && expect) bad('a basket paid twice in a day'); if (V.claimBasket(s, day)) bad('a second basket claim paid'); }
    else if (x < 0.45) { k = 'task'; const idx = Math.floor(r() * 3); const tk = V.ensureDaily(s, day)[idx]; const could = !!tk && !tk.claimed && tk.n >= tk.goal; expect = V.claimTask(s, day, idx); if (!!expect !== could) bad(`task ${tk && tk.id} paid ${expect}`); }
    else if (x < 0.5) { k = 'spend'; const n = Math.floor(r() * 200); const okS = V.spend(s, n); expect = okS ? -n : 0; if (okS !== (h0 >= n)) bad(`spend ${n} of ${h0} returned ${okS}`); }
    else if (x < 0.55) { k = 'earn'; const n = r() * 50 - 10; expect = V.earn(s, n); if (expect !== Math.max(0, Math.floor(n))) bad(`earn ${n} added ${expect}`); }
    else {
      k = 'battle';
      const map = pick(r, maps), mode = pick(r, ['story', 'story', 'replay', 'test', 'weekly', 'preview'] as const);
      const won = r() < 0.6;
      const key = r() < 0.4 && keys.length ? pick(r, keys) : `${map}:${mode}:${i}:0`;
      keys.push(key);
      const o: S.Outcome = {
        map, mode, won, health: won ? 1 + Math.floor(r() * 20) : 0, healthMax: 20, project: -1, supplies: 0, key, wavesDone: Math.floor(r() * 12),
        stats: { leaks: [], spent: 100, sold: 0, maxTowers: 3, dupKind: false, usedSupport: false, finals: Math.floor(r() * 3), retries: 0, proofs: {}, kills: Math.floor(r() * 200), early: Math.floor(r() * 3) },
        testTower: mode === 'test' ? pick(r, TESTS).tower : undefined, challengeId: mode === 'weekly' ? pick(r, WEEKLIES).id : undefined,
      };
      try {
        S.applyOutcome(s, o, dayMs);
        const again = s.valley.harvest;
        S.applyOutcome(s, JSON.parse(JSON.stringify(o)), dayMs);
        if (s.valley.harvest !== again) bad(`banking the same battle twice paid ${s.valley.harvest - again} more`);
      } catch (e) { bad(`applyOutcome threw ${(e as Error).message}`); }
      if (mode === 'preview' && s.valley.harvest !== h0) bad('a preview paid Harvest');
      if (s.valley.harvest < h0) bad('a battle took Harvest away');
    }
    done[k] = (done[k] || 0) + 1;
    const v = s.valley;
    if (expect !== null && v.harvest - h0 !== expect) bad(`${k}: Harvest moved ${v.harvest - h0}, the rule reported ${expect}`);
    if (!Number.isInteger(v.harvest) || v.harvest < 0 || v.harvest > v.total) bad(`Harvest ${v.harvest} (lifetime ${v.total})`);
    if (k !== 'build' && JSON.stringify(v.plots) !== plotsBefore) bad(`${k} changed the plots`);
    for (const [key, lvl] of Object.entries(v.plots)) if (!Number.isInteger(lvl) || lvl < 1 || lvl > V.MAX_LEVEL) bad(`plot ${key} at level ${lvl}`);
    for (const e of ERA_ORDER) { const p = V.eraPerks(s, e); for (const q of ['start', 'grant', 'dmg', 'health', 'sells'] as const) if (p[q] > V.PERK_CAP[q] + 1e-12 || p[q] < 0) bad(`${e} perk ${q} = ${p[q]}`); }
    if (v.basket.streak < 0 || v.basket.streak > 7) bad(`streak ${v.basket.streak}`);
    for (const tk of v.daily.tasks) if (tk.n < 0 || tk.n > tk.goal) bad(`task ${tk.id} at ${tk.n}/${tk.goal}`);
    for (const e of ERA_ORDER) { const c = s.chests[e]; if (c.unopened < 0 || c.unopened + c.owned.length > S.CHEST_CAP) bad(`${e} chests ${c.unopened} + ${c.owned.length}`); }
    if (i % 25 === 0) { const back = S.migrate(JSON.parse(JSON.stringify(s))); if (JSON.stringify(back) !== JSON.stringify(s)) bad(`migrate changed a current save after ${k}`); }
  }
  for (const e of ERA_ORDER) for (const mode of ['test', 'weekly', 'run', 'preview'] as const) {
    const m = ERAS[e].maps[0];
    if (V.withPerks(s, { mapId: m, mode, seed: 1, roster: [] }).perks) bad(`${mode} battles got perks`);
  }
  return { problems, done };
}

// ── run on its own ───────────────────────────────────────────────────────────
if (/soak\.(mjs|ts)$/.test(process.argv[1] || '')) {
  const secs = Number(process.argv[2] || 1300), seed = Number(process.argv[3] || 1);
  const t0 = Date.now();
  const res = soak(seed, secs);
  console.log(JSON.stringify({ ...res, problems: res.problems.length }, null, 1));
  for (const p of res.problems) console.log('PROBLEM ' + p);
  console.log(`soak: ${res.seconds.toFixed(0)} game s, ${res.battles} battles, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  process.exit(res.problems.length ? 1 : 0);
}
