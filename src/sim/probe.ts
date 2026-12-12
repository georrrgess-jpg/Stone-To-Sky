// Probe: watches every enemy on every step and reports anything that breaks the battle's promises
// (TD brief, section 10). Used by tests; it only reads the battle and drains its events.
import { DT, Battle, BattleConfig, Enemy } from './battle';
import { botPlan, BotOptions } from './bot';
import { BuiltMap } from '../data/maps';
import { WAVE_LIMIT } from '../data/eras';

/** Seconds a unit may stand still while nothing holds it before the probe calls it stuck. */
export const PROBE_STUCK = 6;

interface Track { r: number; s: number; still: number }
export interface Probe { b: Battle; track: Map<number, Track>; ended: Map<number, string>; problems: string[]; waveT: number }

export function makeProbe(b: Battle): Probe { return { b, track: new Map(), ended: new Map(), problems: [], waveT: 0 }; }

function held(b: Battle, e: Enemy): boolean { return e.stun > 0 || !!e.held || e.push > 0 || e.paused > 0 || b.jammed(e); }

/** Run one battle step and check it. Problems are collected (at most 40). */
export function probeStep(p: Probe) {
  const b = p.b;
  const before = new Set(b.st.enemies.map((e) => e.id));
  b.step();
  const st = b.st;
  const bad = (m: string) => { if (p.problems.length < 40) p.problems.push(`${st.cfg.mapId} w${st.wave} t${st.tick}: ${m}`); };
  // every enemy that left the road ended exactly one way (a kill or a leak), and only once
  for (const ev of b.events) {
    if ((ev.type === 'kill' || ev.type === 'leak') && ev.id !== undefined) {
      if (p.ended.has(ev.id)) bad(`enemy ${ev.id} ended twice (${p.ended.get(ev.id)} then ${ev.type})`);
      p.ended.set(ev.id, ev.type);
    }
  }
  b.events.length = 0;
  const alive = new Set<number>();
  for (const e of st.enemies) {
    alive.add(e.id);
    if (!Number.isFinite(e.hp) || !Number.isFinite(e.s) || !Number.isFinite(e.x) || !Number.isFinite(e.y)) bad(`enemy ${e.id} (${e.role}) has a bad number: hp ${e.hp} s ${e.s}`);
    if (e.hp > e.max + 1e-6) bad(`enemy ${e.id} (${e.role}) has ${e.hp} of ${e.max} health`);
    if (e.slowF < 0 || e.pushAcc < -1e-9) bad(`enemy ${e.id} has a negative slow or push total`);
    const tr = p.track.get(e.id);
    if (!tr || tr.r !== e.r || e.s > tr.s + 1e-6 || held(b, e)) p.track.set(e.id, { r: e.r, s: e.s, still: 0 });
    else {
      tr.still += DT;
      if (tr.still > PROBE_STUCK && tr.still - DT <= PROBE_STUCK) bad(`enemy ${e.id} (${e.role}) stuck ${PROBE_STUCK} s at ${e.s.toFixed(0)} on road ${e.r} with nothing holding it`);
    }
  }
  for (const id of before) if (!alive.has(id) && !p.ended.has(id)) bad(`enemy ${id} vanished without a kill or a leak`);
  for (const id of Array.from(p.track.keys())) if (!alive.has(id)) p.track.delete(id);
  if (!Number.isFinite(st.supplies) || !Number.isFinite(st.health)) bad(`supplies ${st.supplies} / health ${st.health} not finite`);
  if (st.phase === 'wave') {
    p.waveT += DT;
    if (p.waveT > WAVE_LIMIT + 120 && p.waveT - DT <= WAVE_LIMIT + 120) bad(`wave still running after ${Math.round(p.waveT)} s`);
  } else p.waveT = 0;
}

/** Book-keeping checks for a finished battle: meter totals match the kill count, no stray state. */
export function probeEnd(p: Probe) {
  const st = p.b.st;
  const bad = (m: string) => { if (p.problems.length < 40) p.problems.push(`${st.cfg.mapId} end: ${m}`); };
  const kills = Object.values(st.dmg).reduce((a, d) => a + d.kills, 0);
  if (kills !== st.stats.kills) bad(`damage meter books ${kills} kills, stats say ${st.stats.kills}`);
  for (const [k, d] of Object.entries(st.dmg)) if (!Number.isFinite(d.dmg) || d.dmg < 0) bad(`meter line ${k} has ${d.dmg}`);
  const leaked = Array.from(p.ended.values()).filter((x) => x === 'leak').length;
  if (leaked !== st.stats.leaks.length) bad(`${leaked} leak events, ${st.stats.leaks.length} leaks recorded`);
  if ((st.phase === 'won' || st.phase === 'plan') && st.open.length) bad('waves left open outside a wave');
}

/** Bot plays a whole battle under the probe. */
export function probeBattle(map: BuiltMap, cfg: BattleConfig, opt: BotOptions = {}): { won: boolean; problems: string[]; b: Battle } {
  const b = new Battle(map, cfg);
  const p = makeProbe(b);
  let guard = 200;
  while (b.st.phase !== 'won' && b.st.phase !== 'lost' && guard-- > 0) {
    if (b.st.phase === 'plan') { botPlan(b, opt); b.startWave(); }
    let n = Math.round((WAVE_LIMIT + 200) / DT);
    while (b.st.phase === 'wave' && n-- > 0) {
      probeStep(p);
      if (opt.early && b.st.health >= b.st.healthMax && b.st.enemies.length <= 3 && b.canCallEarly()) b.callEarly();
    }
    if (b.st.phase === 'wave') { p.problems.push(`${cfg.mapId}: a wave never ended`); break; }
  }
  probeEnd(p);
  return { won: b.st.phase === 'won', problems: p.problems, b };
}
