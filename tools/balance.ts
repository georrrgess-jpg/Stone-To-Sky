// Headless balance pass (TD brief 7). Simulated checks with a test bot, not human playtests.
//
// 1. Three build styles play every story map (src/sim/bot.ts): LAZY (only the cheapest damage tower, no upgrades),
//    MIXED (the sensible default plan) and STRONG (best over STRONG_PLANS: best-in-slot towers, better finals,
//    careful early calls). Each runs three seeded variants (seed 7/11/23 with bot variation 0/1/2) and both projects.
// 2. Per map it finds the toughest enemy multiplier at which every MIXED run wins with a floor of gate health and the
//    average is at the era's target (later eras a little tighter, finales tighter still), then keeps a margin.
// 3. It reports value per supply per tower (damage meter / supply spent), lazy, strong, rush and max-perk results,
//    the wave curve, tower tests and weeklies, and writes src/gen/balance.ts (unless --report).
//
// Usage: node tools/run.mjs tools/balance.ts [--report] [--no-tune] [--only=map1,map2] [--log=file]
//   --only also takes 'vps', 'challenges' (all tests and weeklies), single challenge ids (test_sling, w01),
//   'era:<id>' (that era's maps and tower tests), 'river_camp_full' and 'runs' (three-map run legs, report only).
import { writeFileSync } from 'node:fs';
import { MAP_LIST, MAPS, fullRiverCamp, validateMaps, BuiltMap } from '../src/data/maps';
import { arrivalRoster } from '../src/meta/save';
import { botPlay, botBest, BotOptions, BotResult, isHelper, cheapestDealer } from '../src/sim/bot';
import { TESTS, WEEKLIES, testConfig, weeklyConfig } from '../src/data/challenges';
import { BattleConfig } from '../src/sim/battle';
import { ERA_HP, ERAS, ERA_STEP } from '../src/data/eras';
import { TOWER } from '../src/data/towers';
import { BALANCE } from '../src/gen/balance';
import { PERK_CAP } from '../src/meta/valley';
import { ERA_ORDER } from '../src/types';

const args = process.argv.slice(2);
const REPORT_ONLY = args.includes('--report');
/** --no-tune: skip the story-map tuning (for example value per supply over some eras only: --only=vps,era:x --no-tune). */
const NO_TUNE = args.includes('--no-tune');
const ONLY0 = (args.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const ONLY = ONLY0.flatMap((x) => x.startsWith('era:') ? [...ERAS[x.slice(4) as keyof typeof ERAS].maps, ...ERAS[x.slice(4) as keyof typeof ERAS].towers.map((t) => 'test_' + t)] : [x]);
const LOG = (args.find((a) => a.startsWith('--log=')) || '').slice(6);

/** Three seeded players: battle seed and bot variation. */
const PLAYERS = [{ seed: 7, vary: 0 }, { seed: 11, vary: 1 }, { seed: 23, vary: 2 }];
/** Mixed must keep at least this share of gate health on every run (worst seed and project)... */
const FLOOR = 0.3, FLOOR_FINALE = 0.25;
/** ...and this average share: later eras a little harder, finales harder still, arrivals a little gentler. */
function targetMean(m: BuiltMap): number {
  const i = ERA_STEP[m.era]; // not the place in ERA_ORDER: the eras inserted later sit between their neighbours
  const slot = ERAS[m.era].maps.indexOf(m.id);
  return 0.74 - 0.025 * i - (slot === 4 ? 0.06 : 0) + (slot === 0 ? 0.04 : 0);
}
/** Kept below the bot's limit so small rule changes do not tip a map over. */
const MARGIN = 0.96;

const out: Record<string, number> = {};
const lines: string[] = [];
const log = (s = '') => { lines.push(s); console.log(s); };
const pct = (h: number, max: number) => Math.round((100 * h) / max);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

const problems = validateMaps();
if (problems.length) log('VALIDATION ' + JSON.stringify(problems));

function storyCfg(m: BuiltMap, k: number, seed: number, extra: Partial<BattleConfig> = {}): BattleConfig {
  return { mapId: m.id, mode: 'story', seed, roster: arrivalRoster(m.id), hpMul: ERA_HP[m.era] * k * (m.lesson ? 0.5 : 1), ...extra };
}
function runs(m: BuiltMap, k: number, opt: BotOptions, extra: Partial<BattleConfig> = {}): (BotResult & { p: number })[] {
  const res: (BotResult & { p: number })[] = [];
  for (const p of m.projects ? [0, 1] : [0]) for (const pl of PLAYERS) res.push({ ...botPlay(m, storyCfg(m, k, pl.seed, extra), { ...opt, project: p, vary: pl.vary }), p });
  return res;
}
/** Largest k in [lo, hi] for which ok(k) holds (ok assumed to hold below its limit). */
function bisect(ok: (k: number) => boolean, lo: number, hi: number, steps = 10): number {
  if (!ok(lo)) return 0;
  if (ok(hi)) return hi;
  for (let i = 0; i < steps; i++) { const mid = Math.sqrt(lo * hi); if (ok(mid)) lo = mid; else hi = mid; }
  return lo;
}

// ── 1. Value per supply (economy first) ─────────────────────────────────────
function valuePerSupply() {
  const agg: Record<string, { dmg: number; spent: number; n: number }> = {};
  for (const m of MAP_LIST) {
    if (m.lesson || (ONLY.length && !ONLY.includes(m.id))) continue;
    const roster = [...ERAS[m.era].towers, ERAS[m.era].support];
    for (const p of [0, 1]) for (const pl of PLAYERS) for (const branch of [0, 1]) {
      const r = botPlay(m, { mapId: m.id, mode: 'story', seed: pl.seed, roster }, { project: p, vary: pl.vary, branch });
      for (const t of r.st.towers) {
        if (t.free || TOWER[t.def].kind === 'support') continue;
        const a = (agg[t.def] ||= { dmg: 0, spent: 0, n: 0 });
        a.dmg += r.st.dmg[String(t.id)]?.dmg || 0; a.spent += t.spent; a.n++;
      }
    }
  }
  log('VALUE PER SUPPLY (damage meter / supply spent, full era roster, mixed bot, both finals; x = share of the era median of damage dealers; * = helper, expected lower)');
  for (const era of ERA_ORDER) {
    const rows = ERAS[era].towers.map((id) => ({ id, v: agg[id] && agg[id].spent ? agg[id].dmg / agg[id].spent : 0, n: agg[id]?.n || 0 }));
    const d = rows.filter((r) => !isHelper(r.id) && r.n).map((r) => r.v).sort((a, b) => a - b);
    if (!d.length) continue;
    const med = d.length % 2 ? d[(d.length - 1) / 2] : (d[d.length / 2 - 1] + d[d.length / 2]) / 2;
    log(`  ${era.padEnd(8)} ` + rows.map((r) => {
      const x = r.v / med, flag = !isHelper(r.id) && r.n >= 10 && (x < 0.6 || x > 1.6) ? ' !' : '';
      return `${(r.id + (isHelper(r.id) ? '*' : '')).padEnd(12)}${r.v.toFixed(1).padStart(5)} ${x.toFixed(2)}x n${r.n}${flag}`;
    }).join(' | '));
  }
  log();
}

// ── 2. Story maps ────────────────────────────────────────────────────────────
interface Row { id: string; era: string; k: number; how: string; lazy: string; lazyWins: number; perkWins: number; mixedMin: number; mixedMean: number; mixedA: number; mixedB: number; strong: number; strongA: number; strongB: number; rushEarly: number; mixedEarly: number; leakEarly: number; leakLate: number; total: number; target: number }
const rows: Row[] = [];
/** Lowest acceptable average for mixed when the multiplier is pushed up so that lazy loses. */
const MEAN_FLOOR = 0.45;
/** Toughness at which a style first lets anything through in the map's first three waves (early strength). */
function earlyLimit(m: BuiltMap, opt: BotOptions): number {
  const waves = m.waves.slice(0, 3);
  const clean = (k: number) => botPlay(m, storyCfg(m, k, 7, { waves, noProject: true }), opt).st.stats.leaks.length === 0;
  return bisect(clean, 0.05, 12, 8);
}
function tuneMap(m: BuiltMap) {
  const target = m.lesson ? 0.9 : targetMean(m);
  const slot = ERAS[m.era].maps.indexOf(m.id);
  const floor = m.lesson ? 0.9 : slot === 4 ? FLOOR_FINALE : FLOOR;
  const cache = new Map<number, (BotResult & { p: number })[]>();
  const mixedAt = (k: number) => { let r = cache.get(k); if (!r) { r = runs(m, k, {}); cache.set(k, r); } return r; };
  const hard = (k: number) => { const rs = mixedAt(k); return rs.every((r) => r.won && r.health >= Math.ceil(r.healthMax * floor)) && mean(rs.map((r) => r.health / r.healthMax)) >= (m.lesson ? target : MEAN_FLOOR); };
  // the lesson must also hold with either opening and no upgrades (lazy = Slings only)
  const ok = (k: number) => hard(k) && mean(mixedAt(k).map((r) => r.health / r.healthMax)) >= target
    && (!m.lesson || runs(m, k, { style: 'lazy' }).every((r) => r.won && r.health >= Math.ceil(r.healthMax * floor)));
  const lazyLoses = (k: number) => { const rs = runs(m, k, { style: 'lazy' }); return rs.filter((r) => r.won).length * 2 < rs.length; };
  const kT = bisect(ok, 0.1, m.lesson ? 4 : 6);
  let k = kT ? Math.round(kT * MARGIN * 100) / 100 : 0.1, how = 'target';
  // on a finale the push must leave the boss stoppable: the strong plans (either project) keep it from the gate
  const bossStopped = (x: number) => (m.projects ? [0, 1] : [0]).every((p) => !botBest(m, storyCfg(m, x, 7), { project: p }).st.stats.leaks.some((l) => l.role === 'boss'));
  const pushOk = (x: number) => hard(x) && (slot !== 4 || bossStopped(x));
  if (!m.lesson && !lazyLoses(k)) {
    // push the multiplier up until lazy loses, as far as mixed still meets its floors (and a finale boss can be stopped)
    const kH = bisect(pushOk, Math.max(kT, 0.1), 6);
    const kL = bisect((x) => !lazyLoses(x), k, 8);
    const want = Math.round(kL * 1.03 * 100) / 100;
    if (want <= kH * 0.98) { k = Math.max(k, want); how = 'pushed'; }
    else { k = Math.max(k, Math.round(kH * 0.97 * 100) / 100); how = 'LAZY WINS'; }
  }
  // results are not perfectly monotonic (a boss leak is a cliff): step down until the floors hold at the chosen value
  for (let i = 0; i < 12 && !hard(k); i++) { k = Math.round(k * 0.97 * 100) / 100; if (how === 'target') how = 'stepped'; }
  out[m.id] = k;
  const mixed = runs(m, k, {});
  const lazy = runs(m, k, { style: 'lazy' });
  const perks = runs(m, k, { style: 'lazy' }, { perks: { ...PERK_CAP } });
  const strong = (m.projects ? [0, 1] : [0]).map((p) => botBest(m, storyCfg(m, k, 7), { project: p }));
  const h = (rs: BotResult[]) => rs.map((r) => (r.won ? r.health / r.healthMax : 0));
  const third = Math.ceil(m.waves.length / 3);
  const leakIn = (a: number, b: number) => mean(mixed.map((r) => r.st.stats.leaks.filter((l) => l.wave >= a && l.wave < b).reduce((s, l) => s + l.cost, 0)));
  const byP = (rs: (BotResult & { p: number })[], p: number) => { const x = rs.filter((r) => r.p === p); return x.length ? Math.min(...h(x)) : -1; };
  rows.push({
    id: m.id, era: m.era, k, how, target,
    lazy: lazy.map((r) => (r.won ? String(pct(r.health, r.healthMax)) : 'x' + r.waves)).join(','), lazyWins: lazy.filter((r) => r.won).length, perkWins: perks.filter((r) => r.won).length,
    mixedMin: Math.min(...h(mixed)), mixedMean: mean(h(mixed)), mixedA: byP(mixed, 0), mixedB: byP(mixed, 1),
    strong: Math.max(...h(strong)), strongA: h(strong)[0], strongB: strong.length > 1 ? h(strong)[1] : -1,
    rushEarly: m.lesson ? 0 : earlyLimit(m, { style: 'rush' }), mixedEarly: m.lesson ? 0 : earlyLimit(m, {}),
    leakEarly: leakIn(0, third), leakLate: leakIn(m.waves.length - third, m.waves.length), total: lazy.length,
  });
}

if (!ONLY.length || ONLY.includes('vps')) valuePerSupply();
if (!NO_TUNE) for (const m of MAP_LIST) if (!ONLY.length || ONLY.includes(m.id)) tuneMap(m);

const P = (x: number) => (x < 0 ? '  - ' : x === 0 ? 'LOSS' : String(Math.round(x * 100)).padStart(3) + '%');
if (rows.length) {
log('STORY MAPS (gate health left; mixed = worst / average of 3 players x 2 projects; A/B = worst per project; lazy = each run, x = lost at wave)');
log('map           era      mul  (how)       target | mixed min  avg  A    B    | strong A    B    | lazy wins (runs)              | lazy+max perks | mixed leaks first/last third | early strength rush vs mixed');
for (const r of rows) {
  log(`${r.id.padEnd(13)} ${r.era.padEnd(8)} ${r.k.toFixed(2).padStart(4)} (${r.how.padEnd(9)}) ${P(r.target)}  | ${P(r.mixedMin)} ${P(r.mixedMean)} ${P(r.mixedA)} ${P(r.mixedB)} | ${P(r.strongA)} ${P(r.strongB)} | ${String(r.lazyWins).padStart(1)}/${r.total} (${r.lazy})`.padEnd(132) +
    ` | ${r.perkWins}/${r.total}            | ${r.leakEarly.toFixed(1).padStart(4)} / ${r.leakLate.toFixed(1).padEnd(5)}               | ${r.rushEarly.toFixed(2)} vs ${r.mixedEarly.toFixed(2)}`);
}
const story = rows.filter((r) => r.id !== 'river_camp');
const afterFirst = story.filter((r) => r.era !== 'stone');
log();
log('SUMMARY');
log(`  mixed wins every run on ${story.filter((r) => r.mixedMin > 0).length}/${story.length} maps; average gate health ${Math.round(mean(story.map((r) => r.mixedMean)) * 100)}% (band 40-85%: ${story.filter((r) => r.mixedMean >= 0.4 && r.mixedMean <= 0.85).length}/${story.length})`);
log(`  both projects winnable by mixed on ${story.filter((r) => r.mixedA > 0 && (r.mixedB > 0 || r.mixedB < 0)).length}/${story.length}`);
log(`  strong wins on ${story.filter((r) => r.strong > 0).length}/${story.length}, at or above mixed average on ${story.filter((r) => r.strong >= r.mixedMean - 1e-9).length}`);
log(`  multiplier set by: target ${story.filter((r) => r.how === 'target' || r.how === 'stepped').length}, pushed so lazy loses ${story.filter((r) => r.how === 'pushed').length}, lazy still wins ${story.filter((r) => r.how === 'LAZY WINS').length}`);
log(`  lazy wins a majority of runs on ${afterFirst.filter((r) => r.lazyWins * 2 > r.total).length}/${afterFirst.length} maps after the first era (any win: ${afterFirst.filter((r) => r.lazyWins > 0).length}); stone era ${story.filter((r) => r.era === 'stone' && r.lazyWins * 2 > r.total).length}/${story.filter((r) => r.era === 'stone').length}`);
log(`  lazy with max Valley perks wins a majority on ${story.filter((r) => r.perkWins * 2 > r.total).length}/${story.length} maps`);
log(`  rush (dearest tower first) is weaker than mixed in the first three waves on ${story.filter((r) => r.rushEarly < r.mixedEarly).length}/${story.length} maps (toughness before the first leak), the same on ${story.filter((r) => r.rushEarly === r.mixedEarly).length}`);
log(`  mixed leaks in the first vs last third of waves: ${mean(story.map((r) => r.leakEarly)).toFixed(2)} vs ${mean(story.map((r) => r.leakLate)).toFixed(2)} gate health per run`);
log('  mixed average gate health by era: ' + ERA_ORDER.map((e) => `${e} ${Math.round(mean(story.filter((r) => r.era === e).map((r) => r.mixedMean)) * 100)}%`).join(', '));
log('  enemy toughness by era (era scale x map multiplier, average): ' + ERA_ORDER.map((e) => `${e} ${mean(story.filter((r) => r.era === e).map((r) => r.k * ERA_HP[e])).toFixed(2)}`).join(', '));
log();
}

// ── 3. Replay River Camp, tower tests, weeklies ─────────────────────────────
function tuneChallenge(id: string, m: BuiltMap, cfgOf: (k: number) => BattleConfig, target: number) {
  // both final upgrades must win with the mixed bot (the automated test), one comfortably
  const run = (k: number) => [0, 1].map((b) => botPlay(m, cfgOf(k), { branch: b }));
  const ok = (k: number) => { const rs = run(k); return rs.every((r) => r.won && r.health >= Math.ceil(r.healthMax * FLOOR)) && rs.some((r) => r.health >= Math.ceil(r.healthMax * target)); };
  let lim = bisect(ok, 0.08, 8);
  let note = '';
  if (!lim) { const lenient = (k: number) => run(k).some((r) => r.won && r.health >= Math.ceil(r.healthMax * target)); lim = bisect(lenient, 0.08, 8); note = lim ? ' ONE FINAL ONLY' : ' NOT WINNABLE'; }
  const k = Math.round(Math.max(lim, 0.08) * MARGIN * 100) / 100;
  out[id] = k;
  const rs = run(k);
  const st = [0, 1].map((b) => botBest(m, cfgOf(k), { branch: b }));
  log(`${id.padEnd(16)} x${k.toFixed(2)}  mixed A:${rs[0].won ? pct(rs[0].health, rs[0].healthMax) + '%' : 'LOSS'} B:${rs[1].won ? pct(rs[1].health, rs[1].healthMax) + '%' : 'LOSS'}  strong A:${st[0].won ? pct(st[0].health, st[0].healthMax) + '%' : 'LOSS'} B:${st[1].won ? pct(st[1].health, st[1].healthMax) + '%' : 'LOSS'}${note}`);
}
const pickC = (id: string) => !ONLY.length || ONLY.includes('challenges') || ONLY.includes(id);
if (!ONLY.length || ONLY.includes('challenges') || ONLY.some((x) => x.startsWith('test_') || /^w\d\d$/.test(x) || x === 'river_camp_full')) {
  log('REPLAY, TOWER TESTS AND WEEKLIES (gate health left with each final upgrade)');
  if (pickC('river_camp_full')) {
    const m = fullRiverCamp();
    const run = (k: number) => PLAYERS.map((pl) => botPlay(m, { mapId: m.id, mode: 'replay', seed: pl.seed, roster: arrivalRoster('reed_creek'), noProject: true, hpMul: ERA_HP.stone * k }, { vary: pl.vary }));
    const ok = (k: number) => { const rs = run(k); return rs.every((r) => r.won && r.health >= Math.ceil(r.healthMax * FLOOR)) && mean(rs.map((r) => r.health / r.healthMax)) >= 0.8; };
    const k = Math.round(bisect(ok, 0.1, 4) * MARGIN * 100) / 100;
    out.river_camp_full = k;
    const rs = run(k);
    const lz = PLAYERS.map((pl) => botPlay(m, { mapId: m.id, mode: 'replay', seed: pl.seed, roster: arrivalRoster('reed_creek'), noProject: true, hpMul: ERA_HP.stone * k }, { style: 'lazy', vary: pl.vary }));
    log(`river_camp_full  x${k.toFixed(2)}  mixed ${rs.map((r) => (r.won ? pct(r.health, r.healthMax) + '%' : 'LOSS')).join(' ')}  lazy ${lz.map((r) => (r.won ? pct(r.health, r.healthMax) + '%' : 'LOSS')).join(' ')}`);
  }
  for (const t of TESTS) {
    if (!pickC(t.id)) continue;
    const m: BuiltMap = MAPS[t.map];
    const base = ERA_HP[m.era] * (out[t.map] ?? BALANCE[t.map] ?? 1);
    tuneChallenge(t.id, m, (k) => ({ ...testConfig(t.tower, 7), hpMul: base * k }), 0.5);
  }
  for (const w of WEEKLIES) {
    if (!pickC(w.id)) continue;
    const m: BuiltMap = MAPS[w.map];
    const base = ERA_HP[m.era] * (out[w.map] ?? BALANCE[w.map] ?? 1);
    tuneChallenge(w.id, m, (k) => ({ ...weeklyConfig(w.id, 7), hpMul: base * k }), 0.5);
  }
  log();
}

// ── 4. Three-map runs (report only: run legs use the story multipliers, the full era roster and no Valley perks) ──
if (!ONLY.length || ONLY.includes('runs')) {
  log('THREE-MAP RUNS (each era map as a run leg with no boost: mixed wins / runs and average gate health; lazy wins; full era roster)');
  for (const era of ERA_ORDER) {
    const cells = ERAS[era].maps.map((id) => {
      const m = MAPS[id];
      const go = (opt: BotOptions) => [0, 1].flatMap((p) => PLAYERS.map((pl) => botPlay(m, { mapId: id, mode: 'run', seed: pl.seed, roster: [...ERAS[era].towers, ERAS[era].support], hpMul: ERA_HP[era] * (out[id] ?? BALANCE[id] ?? 1), leg: 0 }, { ...opt, project: p, vary: pl.vary })));
      const mx = go({}), lz = go({ style: 'lazy' });
      return `${id} ${mx.filter((r) => r.won).length}/${mx.length} ${Math.round(100 * mean(mx.map((r) => (r.won ? r.health / r.healthMax : 0))))}% lazy ${lz.filter((r) => r.won).length}`;
    });
    log(`  ${era.padEnd(11)} ` + cells.join(' | '));
  }
  log();
}

log('Lazy builds only: ' + ERA_ORDER.map((e) => `${e} ${ERAS[e].maps.map((id) => cheapestDealer(arrivalRoster(id))).filter((x, i, a) => a.indexOf(x) === i).join('/')}`).join(', '));
log('These are simulated checks with a test bot, not human playtests.');

if (!REPORT_ONLY) {
  const all = { ...BALANCE, ...out };
  const body = Object.entries(all).map(([k, v]) => `  ${k}: ${v},`).join('\n');
  writeFileSync('src/gen/balance.ts', `// Generated by tools/balance.ts from headless bot runs (simulated checks, not human playtests).\n// Enemy toughness multiplier per map, tower test and weekly challenge.\nexport const BALANCE: Record<string, number> = {\n${body}\n};\n`);
  log('wrote src/gen/balance.ts');
}
if (LOG) writeFileSync(LOG, lines.join('\n') + '\n');
