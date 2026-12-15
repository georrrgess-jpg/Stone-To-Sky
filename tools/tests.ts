// Automated checks for Stone to Sky. Run with `npm test` (node tools/run.mjs tools/tests.ts).
// Everything here drives the same rules the game uses: the deterministic battle sim, the test bot
// and the save/progress functions. Bot wins are simulated balance checks, not human playtests.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { EraId, Role, Tier, WaveDef } from '../src/types';
import { ERA_ORDER, INSERTED_ERAS, TIERS, TIER_WEIGHT } from '../src/types';
import { ENEMY, ERAS, ERA_ECON, ERA_HP, ERA_STEP, ITEM, ITEMS, MAP_ERA, itemsOfEra } from '../src/data/eras';
import { MAPS, MAP_LIST, fullRiverCamp, grantAfter, savedSitesFit, validateMaps } from '../src/data/maps';
import type { BuiltMap } from '../src/data/maps';
import { HUD_SCREENS, hudHard, hudProblems, siteFaults, siteGapOk, viewFor } from '../src/data/maps';
import { TOWER, TOWERS, statsOf } from '../src/data/towers';
import { TESTS, WEEKLIES, testConfig, weeklyConfig, previewConfig } from '../src/data/challenges';
import { Battle, mitigate, normalizeState, roleArmor, EARLY_AFTER, MAX_OPEN_WAVES } from '../src/sim/battle';
import type { BattleConfig, Enemy, SimEvent, State } from '../src/sim/battle';
import { botPlan, botPlay, botBest } from '../src/sim/bot';
import { makeProbe, probeStep } from '../src/sim/probe';
import type { BotOptions } from '../src/sim/bot';
import { deepProbeBattle, towerMatrix, soak, valleyFuzz, watch, watchStep } from './soak';
import { ARMOR_FLOOR, EARLY_WAVE_HP, PUSH_CAP, PUSH_SHARE, STUCK_LEAK, STUN_IMMUNE, GUARD_SHIELD } from '../src/data/eras';
import { towerPower } from '../src/data/towers';
import * as S from '../src/meta/save';
import * as V from '../src/meta/valley';
import type { Outcome, Save } from '../src/meta/save';
import { ALL_UI_IDS, ERA_DECISION, ERA_LANDMARK, ERA_NAME, ITEM_TEXT, MAP_BUILDING, MAP_NAME, PROJECT_TEXT, ROLE_TEXT, TOWER_TEXT, t } from '../src/strings';

// ── tiny harness ─────────────────────────────────────────────────────────────
let passed = 0;
const failures: string[] = [];
const notes: string[] = [];
const t0 = Date.now();
/** TESTS=word runs only the tests whose name contains it (for quick local checks; npm test runs them all). */
const PICK = process.env.TESTS || '';
function test(name: string, fn: () => void) {
  if (PICK && !name.includes(PICK)) return;
  const s = Date.now();
  try { fn(); passed++; console.log(`PASS  ${name}  (${Date.now() - s} ms)`); }
  catch (e) { failures.push(name); console.log(`FAIL  ${name}\n      ${(e as Error).message.split('\n').join('\n      ')}`); }
}
function ok(cond: unknown, msg: string): asserts cond { if (!cond) throw new Error(msg); }
function eq(a: unknown, b: unknown, msg: string) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(`${msg}: got ${x.length > 300 ? x.slice(0, 300) + '…' : x}, expected ${y.length > 300 ? y.slice(0, 300) + '…' : y}`);
}
const near = (a: number, b: number, tol: number, msg: string) => ok(Math.abs(a - b) <= tol, `${msg}: got ${a.toFixed(4)}, expected ${b} ± ${tol}`);
const note = (s: string) => notes.push(s);

// ── helpers ──────────────────────────────────────────────────────────────────
const eraRoster = (era: EraId) => [...ERAS[era].towers, ERAS[era].support];
/** A battle where waves are trivially weak and the gate cannot fall: for arithmetic and rule checks. */
function easy(mapId: string, extra: Partial<BattleConfig> = {}): Battle {
  const era = MAP_ERA[mapId];
  return new Battle(MAPS[mapId], { mapId, mode: 'story', seed: 11, roster: eraRoster(era), hpMul: 0.01, health: 9999, ...extra });
}
function freeSites(b: Battle): string[] { return b.st.sitesOpen.filter((id) => !b.towerAt(id)); }
/** Best free spot for a tower by road coverage. */
function bestSpot(b: Battle, def: string, skip: string[] = []): string {
  let best = '', score = -1;
  for (const id of freeSites(b)) {
    if (skip.includes(id)) continue;
    const s = b.site(id)!;
    const c = b.coverage(def, s.x, s.y).total;
    if (c > score) { score = c; best = id; }
  }
  return best;
}
function playWave(b: Battle) { ok(b.startWave(), 'wave should start'); b.runWave(600); b.events.length = 0; }
const lite = (st: State) => JSON.stringify({ ...st, stats: { ...st.stats, retries: 0 } });
const cleanStats = (): Outcome['stats'] => ({ leaks: [], spent: 100, sold: 0, maxTowers: 1, dupKind: false, usedSupport: false, finals: 0, retries: 0, proofs: {} });
let clock = 1_700_000_000_000;
/** Bank a perfect win on a map through the same function the result screen uses. */
function win(s: Save, map: string, o: Partial<Outcome> = {}) {
  return S.applyOutcome(s, { map, mode: S.cleared(s, map) ? 'replay' : 'story', won: true, health: 20, healthMax: 20, project: MAPS[map].projects ? 0 : -1, supplies: 9999, stats: cleanStats(), ...o }, clock++);
}
const chestsIn = (r: S.Reward[]) => r.filter((x) => x.kind === 'chest').length;
const noSave = () => { /* tests keep saves in memory */ };
const winPerfect = win;
/** Clear a whole era by one district route. */
function clearEra(s: Save, era: EraId, district: 1 | 2 = 1) { const m = ERAS[era].maps; for (const id of [m[0], m[district], m[3], m[4]]) win(s, id); }
function storyCfg(mapId: string, seed = 7): BattleConfig { return { mapId, mode: 'story', seed, roster: S.arrivalRoster(mapId) }; }

// ═════════════════════════════════════════════════════════════════════════════
// 1. Definitions
// ═════════════════════════════════════════════════════════════════════════════
test('definitions: validateMaps() reports no problems', () => eq(validateMaps(), [], 'map problems'));

test('definitions: every road comes in from the edge of the painting (none starts in open grass)', () => {
  // 4:3 screens show the whole painting height, so a road that starts inside it is seen beginning in the field.
  // N1 starts in the top-left corner (40 px from both edges), which reads as the edge. The three older N2 maps are the
  // same latent case and are left as they were (changing N2 would move their forks, channels and balance).
  const EDGE = 45, KNOWN = ['copper_hill', 'dry_dock', 'river_park'];
  const bad: string[] = [];
  for (const m of MAP_LIST) for (const r of m.built) {
    const [x, y] = r.pts[0];
    if (Math.min(x, y, 1600 - x, 900 - y) > EDGE && !KNOWN.includes(m.id)) bad.push(`${m.id}/${r.id} starts at ${Math.round(x)},${Math.round(y)}`);
  }
  eq(bad, [], 'roads starting inside the painting');
});
test('definitions: 11 eras x 5 maps = 55 distinct layouts, in chronological order', () => {
  eq(ERA_ORDER, ['stone', 'bronze', 'ancient', 'norse', 'middle', 'renaissance', 'sail', 'steam', 'jazz', 'modern', 'future'], 'eras in history order');
  const year = (e: EraId) => { const [n, era] = ERAS[e].year.split(' '); return era === 'BCE' ? -Number(n) : Number(n); };
  for (let i = 1; i < ERA_ORDER.length; i++) ok(year(ERA_ORDER[i]) > year(ERA_ORDER[i - 1]), ERA_ORDER[i] + ' comes after ' + ERA_ORDER[i - 1]);
  for (let i = 1; i < ERA_ORDER.length; i++) ok(ERA_HP[ERA_ORDER[i]] > ERA_HP[ERA_ORDER[i - 1]] && ERA_ECON[ERA_ORDER[i]].start > ERA_ECON[ERA_ORDER[i - 1]].start, ERA_ORDER[i] + ' toughness and income sit between its neighbours');
  eq(MAP_LIST.length, 55, 'maps');
  for (const e of ERA_ORDER) { eq(ERAS[e].maps.length, 5, e + ' maps'); for (const id of ERAS[e].maps) ok(MAPS[id] && MAPS[id].era === e, `${id} belongs to ${e}`); }
  const roads = new Set(MAP_LIST.map((m) => JSON.stringify(m.routes.map((r) => r.pts)) + '|' + JSON.stringify(m.cam) + '|' + (m.rule || '')));
  const spots = new Set(MAP_LIST.map((m) => JSON.stringify(m.sites.map((x) => [x.x, x.y]))));
  eq(roads.size, 55, 'distinct road layouts');
  eq(spots.size, 55, 'distinct build-spot layouts');
  eq(new Set(MAP_LIST.map((m) => MAP_NAME[m.id])).size, 55, 'distinct map names');
  const slots = ['arrival', 'districtA', 'districtB', 'next', 'finale'];
  for (const e of ERA_ORDER) eq(ERAS[e].maps.map((id) => MAPS[id].slot), slots, e + ' slot order');
  for (const m of MAP_LIST) {
    if (m.lesson) { ok(!m.projects, 'the lesson has no project'); continue; }
    ok(m.projects && m.projects.length === 2 && m.projects[0].id !== m.projects[1].id, `${m.id} offers two different projects`);
    eq(m.projectAfter, Math.floor(m.waves.length / 2) - 1, `${m.id} project comes after the midpoint wave`);
  }
});

test('definitions: 44 towers, 88 final upgrades, 11 support buildings', () => {
  const combat = TOWERS.filter((d) => d.kind !== 'support'), sup = TOWERS.filter((d) => d.kind === 'support');
  eq(combat.length, 44, 'combat towers'); eq(sup.length, 11, 'support buildings');
  eq(new Set(TOWERS.map((d) => d.id)).size, 55, 'unique tower ids');
  const finals = combat.flatMap((d) => d.finals);
  eq(finals.length, 88, 'final upgrades');
  eq(new Set(finals.map((f) => f.id)).size, 88, 'unique final ids');
  for (const d of combat) {
    eq(d.finals.map((f) => f.id), [d.id + '_a', d.id + '_b'], d.id + ' final ids');
    ok(JSON.stringify(statsOf(d.id, 2, 0)) !== JSON.stringify(statsOf(d.id, 2, 1)), `${d.id}: the two finals differ`);
    ok(JSON.stringify(statsOf(d.id, 1, -1)) !== JSON.stringify(statsOf(d.id, 0, -1)), `${d.id}: the basic upgrade changes something`);
    ok(d.cost > 0 && d.upCost > 0 && d.finalCost > 0, d.id + ' prices');
  }
  for (const e of ERA_ORDER) {
    eq(ERAS[e].towers.map((id) => [TOWER[id].era, TOWER[id].slot]), [[e, 0], [e, 1], [e, 2], [e, 3]], e + ' tower slots');
    ok(TOWER[ERAS[e].support].kind === 'support' && TOWER[ERAS[e].support].era === e, e + ' support');
    ok(sup.filter((d) => d.era === e).length === 1, e + ' has one support building');
  }
});

test('definitions: 132 finds, 12 per era in 5/4/2/1 tiers', () => {
  eq(ITEMS.length, 132, 'items'); eq(new Set(ITEMS.map((i) => i.id)).size, 132, 'unique item ids');
  for (const e of ERA_ORDER) {
    const it = itemsOfEra(e);
    eq(it.length, 12, e + ' items');
    eq(TIERS.map((tier) => it.filter((i) => i.tier === tier).length), [5, 4, 2, 1], e + ' tier counts');
    eq(new Set(it.filter((i) => i.kind !== 'civic').map((i) => i.slot)).size, 7, e + ' display slots are distinct');
  }
  eq(TIERS.map((x) => TIER_WEIGHT[x]), [55, 30, 12, 3], 'tier weights');
});

test('definitions: every id has its text in the shared strings file', () => {
  const missing: string[] = [];
  const need = (cond: unknown, what: string) => { if (!cond) missing.push(what); };
  for (const d of TOWERS) {
    const tx = TOWER_TEXT[d.id];
    need(tx && tx[0] && tx[1], 'tower ' + d.id);
    if (d.kind !== 'support') need(tx && tx[2] && tx[3] && tx[4] && tx[5], 'final upgrades of ' + d.id);
  }
  for (const m of MAP_LIST) {
    need(MAP_NAME[m.id], 'map name ' + m.id); need(MAP_BUILDING[m.id], 'map building ' + m.id);
    for (const p of m.projects || []) need(PROJECT_TEXT[p.id] && PROJECT_TEXT[p.id][0] && PROJECT_TEXT[p.id][1], 'project ' + p.id);
    for (const w of m.waves) if (w.note) need(ALL_UI_IDS.includes(w.note), `wave note ${w.note} (${m.id})`);
  }
  for (const e of ERA_ORDER) {
    need(ERA_NAME[e], 'era name ' + e); need(ERA_LANDMARK[e] && ERA_LANDMARK[e].length === 3 && ERA_LANDMARK[e].every(Boolean), 'landmark ' + e); need(ERA_DECISION[e], 'decision ' + e);
    need(ITEM_TEXT[e] && ITEM_TEXT[e].length === 12 && ITEM_TEXT[e].every((x) => x[0] && x[1]), 'item text ' + e);
    need(new Set(ITEM_TEXT[e].map((x) => x[0])).size === 12, 'skin names are distinct ' + e);
    need(itemsOfEra(e).every((i) => i.towers.length > 0 && i.towers.every((tw) => TOWER[tw] && TOWER[tw].era === e)), 'skins fit towers of their age ' + e);
  }
  for (const r of Object.keys(ENEMY)) need(ROLE_TEXT[r] && ROLE_TEXT[r].every(Boolean), 'role ' + r);
  for (const b of S.BOONS) need(ALL_UI_IDS.some((id) => id.endsWith('.' + b) || id.endsWith(b)), 'boon text ' + b);
  // every literal t('id') in the source resolves
  const files: string[] = [];
  const walk = (dir: string) => { for (const f of readdirSync(dir)) { const p = join(dir, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith('.ts')) files.push(p); } };
  walk('src');
  let used = 0;
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    for (const m of text.matchAll(/\bt\('([A-Za-z0-9_.]+)'\s*[,)]/g)) { used++; if (!ALL_UI_IDS.includes(m[1])) missing.push(`ui text '${m[1]}' used in ${f}`); }
  }
  ok(used > 100, 'expected to find the UI text lookups');
  eq(t('title'), 'Stone to Sky', 'title');
  eq(Array.from(new Set(missing)), [], 'missing text');
});

// ═════════════════════════════════════════════════════════════════════════════
// 2. Supplies
// ═════════════════════════════════════════════════════════════════════════════
test('supplies: River Camp lesson is 180, Sling 80, Lookout 100, grants 60 then 80, no project', () => {
  const m = MAPS.river_camp;
  ok(m.lesson && !m.projects, 'lesson without projects'); eq(m.waves.length, 3, 'lesson waves');
  eq([TOWER.sling.cost, TOWER.lookout.cost], [80, 100], 'prices');
  const b = new Battle(m, { mapId: 'river_camp', mode: 'story', seed: 3, roster: ['sling', 'lookout'], noProject: true });
  eq([b.st.supplies, b.st.health], [180, 20], 'start');
  ok(b.place('sling', bestSpot(b, 'sling')), 'sling placed'); eq(b.st.supplies, 100, 'after Sling');
  eq(b.canPlace('lookout', freeSites(b)[0]), 'ok', 'Lookout is affordable at 100');
  playWave(b); eq([b.st.phase, b.st.wave, b.st.supplies], ['plan', 1, 160], 'after wave 1 (+60)'); ok(!b.projectReady(), 'no project');
  ok(b.place('lookout', bestSpot(b, 'lookout')), 'lookout placed'); eq(b.st.supplies, 60, 'after Lookout');
  playWave(b); eq([b.st.phase, b.st.wave, b.st.supplies], ['plan', 2, 140], 'after wave 2 (+80)'); ok(!b.projectReady(), 'no project');
  playWave(b); eq([b.st.phase, b.st.supplies], ['won', 140], 'last wave pays nothing');
  ok(b.st.health >= 12, `a Sling and a Lookout hold the lesson comfortably (gate ${b.st.health}/20)`);
});

test('supplies: every map starts and pays what its data says', () => {
  for (const m of MAP_LIST) {
    if (m.lesson) continue;
    eq([m.start, m.grant, m.health], [ERA_ECON[m.era].start, ERA_ECON[m.era].grant, 20], m.id + ' economy');
    const b = easy(m.id);
    eq(b.st.supplies, m.start, m.id + ' start');
    const def = ERAS[m.era].towers[0];
    ok(b.place(def, bestSpot(b, def)), m.id + ' first tower');
    const before = b.st.supplies;
    eq(before, m.start - TOWER[def].cost, m.id + ' after first tower');
    playWave(b);
    eq([b.st.phase, b.st.supplies], ['plan', before + m.grant], m.id + ' grant after wave 1');
    eq(grantAfter(m, m.waves.length - 1), 0, m.id + ' last wave pays nothing');
  }
  eq([MAPS.mill_creek.start, MAPS.mill_creek.grant], [340, 100], 'Mill Creek budget');
});

test('supplies: Mill Creek worked example from the brief adds up', () => {
  eq([TOWER.archer.cost, TOWER.gatehouse.cost, TOWER.tarpit.cost, TOWER.catapult.cost, TOWER.watermill.cost, TOWER.archer.upCost, TOWER.archer.finalCost], [180, 160, 150, 240, 120, 90, 180], 'Mill Creek prices');
  const b = easy('mill_creek', { roster: S.arrivalRoster('mill_creek') });
  const a = b.place('archer', bestSpot(b, 'archer'))!; b.place('gatehouse', bestSpot(b, 'gatehouse'));
  eq(b.st.supplies, 0, 'Archer Tower + Gatehouse spend the opening 340');
  playWave(b); playWave(b); eq(b.st.supplies, 200, 'after two waves');
  ok(b.place('tarpit', bestSpot(b, 'tarpit')), 'Tar Pit after wave two'); eq(b.st.supplies, 50, 'after Tar Pit');
  playWave(b); ok(b.upgrade(a.id), 'improve the Archer Tower after wave three'); eq(b.st.supplies, 60, 'after the upgrade');
  playWave(b); playWave(b); ok(b.upgrade(a.id, 0), 'final upgrade after wave five'); eq(b.st.supplies, 80, 'after the final upgrade');
  playWave(b); eq(b.st.supplies, 180, 'midpoint leaves 180');
  ok(b.projectReady(), 'the project choice arrives at the midpoint');
  b.chooseProject(1); eq(b.st.supplies, 180, 'the project is free');
  eq(b.canPlace('watermill', freeSites(b)[0]), 'ok', 'the Water Mill is affordable with either project');
  eq(b.st.stats.spent, 340 + 150 + 90 + 180, 'spending total');
});

test('supplies: build, upgrade and final costs are exact', () => {
  for (const era of ERA_ORDER) {
    const b = easy(ERAS[era].maps[1], { start: 5000 });
    let sum = 0;
    for (const id of ERAS[era].towers) {
      const d = TOWER[id];
      const tw = b.place(id, bestSpot(b, id)); ok(tw, id + ' placed');
      ok(b.upgrade(tw.id), id + ' upgrade'); ok(!b.upgrade(tw.id), id + ' final needs a branch'); ok(b.upgrade(tw.id, 1), id + ' final');
      ok(!b.upgrade(tw.id, 0), id + ' has only one basic and one final upgrade');
      sum += d.cost + d.upCost + d.finalCost;
      eq(tw.spent, d.cost + d.upCost + d.finalCost, id + ' spent');
      eq([tw.lvl, tw.branch], [2, 1], id + ' level');
    }
    eq([b.st.supplies, b.st.stats.spent], [5000 - sum, sum], era + ' totals');
    const poor = easy(ERAS[era].maps[1], { start: TOWER[ERAS[era].towers[0]].cost - 1 });
    eq(poor.canPlace(ERAS[era].towers[0], freeSites(poor)[0]), 'cost', 'cannot overspend');
    ok(!poor.place(ERAS[era].towers[0], freeSites(poor)[0]), 'unaffordable build is refused'); eq(poor.st.towers.length, 0, 'nothing built');
  }
});

// ═════════════════════════════════════════════════════════════════════════════
// 3. Determinism
// ═════════════════════════════════════════════════════════════════════════════
const DET_MAPS = ['reed_creek', 'copper_hill', 'twin_roads', 'castle_siege', 'night_fleet', 'last_train', 'blackout', 'sky_city'];
test('determinism: same seed gives the same battle; 1x and 2x give identical outcomes', () => {
  let differ = 0;
  for (const id of DET_MAPS) {
    const a = botPlay(MAPS[id], storyCfg(id, 7), {}, 1);
    const again = botPlay(MAPS[id], storyCfg(id, 7), {}, 1);
    const fast = botPlay(MAPS[id], storyCfg(id, 7), {}, 2);
    const fast3 = botPlay(MAPS[id], storyCfg(id, 7), {}, 3);
    eq(JSON.stringify(again.st), JSON.stringify(a.st), id + ' repeat run');
    eq([fast.won, fast.health, fast.waves, fast.st.supplies, fast.ticks], [a.won, a.health, a.waves, a.st.supplies, a.ticks], id + ' 2x outcome');
    eq(JSON.stringify(fast.st), JSON.stringify(a.st), id + ' 2x full state');
    eq(JSON.stringify(fast3.st), JSON.stringify(a.st), id + ' 3x full state');
    const other = botPlay(MAPS[id], storyCfg(id, 99), {}, 1);
    if (JSON.stringify(other.st) !== JSON.stringify(a.st)) differ++;
  }
  note(`determinism: ${DET_MAPS.length} maps identical at 1x/2x/3x; a different seed changed the battle on ${differ} of them`);
});

// ═════════════════════════════════════════════════════════════════════════════
// 4. Both district routes and unlock rules
// ═════════════════════════════════════════════════════════════════════════════
for (const district of [1, 2] as const) {
  test(`routes: the whole campaign opens through district ${district === 1 ? 'A' : 'B'}`, () => {
    const s = S.newSave();
    let wins = 0;
    for (let i = 0; i < ERA_ORDER.length; i++) {
      const era = ERA_ORDER[i], e = ERAS[era], m = e.maps;
      ok(S.eraOpen(s, era), era + ' open');
      eq(S.rosterFor(s, m[0]), e.towers.slice(0, 2), era + ' arrival roster'); eq(S.rosterFor(s, m[0]), S.arrivalRoster(m[0]), era + ' matches the balance roster');
      eq(m.map((id) => S.mapOpen(s, id)), [true, false, false, false, false], era + ' only the arrival is open');
      eq(S.nextStoryMap(s), m[0], era + ' next story map');
      const r0 = win(s, m[0]); wins++;
      ok(r0.some((r) => r.kind === 'tower' && r.tower === e.towers[2]) && r0.some((r) => r.kind === 'tower' && r.tower === e.support), era + ' arrival grants slot 3 tower + support');
      eq(chestsIn(r0), 1, era + ' arrival chest');
      eq(m.map((id) => S.mapOpen(s, id)), [true, true, true, false, false], era + ' both districts open');
      eq(S.rosterFor(s, m[district]), [...e.towers.slice(0, 3), e.support], era + ' district roster'); eq(S.rosterFor(s, m[district]), S.arrivalRoster(m[district]), era + ' district balance roster');
      const r1 = win(s, m[district]); wins++;
      ok(r1.some((r) => r.kind === 'tower' && r.tower === e.towers[3]), era + ' first district grants the fourth tower');
      eq(m.map((id) => S.mapOpen(s, id)), [true, true, true, true, false], era + ' next map open, other district still playable');
      eq(S.rosterFor(s, m[3]), [...e.towers, e.support], era + ' full roster'); eq(S.rosterFor(s, m[3]), S.arrivalRoster(m[3]), era + ' next balance roster');
      win(s, m[3]); wins++;
      ok(S.mapOpen(s, m[4]), era + ' finale open');
      if (i + 1 < ERA_ORDER.length) ok(!S.eraOpen(s, ERA_ORDER[i + 1]), 'next era still closed before the finale');
      const r4 = win(s, m[4]); wins++;
      ok(r4.some((r) => r.kind === 'badge'), era + ' badge'); ok(S.hasBadge(s, era), era + ' badge saved');
      if (i + 1 < ERA_ORDER.length) { ok(r4.some((r) => r.kind === 'era' && r.era === ERA_ORDER[i + 1]), 'next era reward'); ok(S.eraOpen(s, ERA_ORDER[i + 1]), 'next era open'); }
      ok(!S.cleared(s, m[3 - district]) && S.mapOpen(s, m[3 - district]), era + ' the other district stays playable');
    }
    eq(wins, 44, 'shortest campaign');
    eq(S.nextStoryMap(s), '', 'campaign complete');
    // the skipped districts can still be played and pay their own chest, but grant no extra tower
    const r = win(s, ERAS.stone.maps[3 - district]);
    eq(chestsIn(r), 1, 'late district clear still pays a chest'); ok(!r.some((x) => x.kind === 'tower'), 'no tower is locked behind the other district');
    eq(s.towers.length, 55, 'all towers unlocked');
  });
}
test('routes: first River Camp win unlocks Thorns and a River Chest', () => {
  const s = S.newSave();
  eq(s.towers, ['sling', 'lookout'], 'starting towers');
  const r = win(s, 'river_camp');
  ok(r.some((x) => x.kind === 'tower' && x.tower === 'thorns'), 'Thorns'); eq(chestsIn(r), 1, 'chest'); eq(s.chests.stone.unopened, 1, 'chest stored');
  ok(r[0].kind === 'building', 'town building first');
  eq(win(s, 'river_camp').filter((x) => x.kind === 'chest' || x.kind === 'tower'), [], 'a repeat win pays nothing twice');
  const lost = S.newSave(); eq(S.applyOutcome(lost, { map: 'river_camp', mode: 'story', won: false, health: 0, healthMax: 20, project: -1, supplies: 0, stats: cleanStats() }), [], 'a loss banks nothing');
  ok(!S.cleared(lost, 'river_camp'), 'loss leaves the map uncleared');
});

// ═════════════════════════════════════════════════════════════════════════════
// 5. Every chapter is completable with the roster available on arrival
// ═════════════════════════════════════════════════════════════════════════════
const oneProjectOnly: string[] = [];
test('chapters: all 55 maps are winnable with the arrival roster and with either project (test bot)', () => {
  const lost: string[] = [];
  const lines: string[] = [];
  for (const m of MAP_LIST) {
    const res = (m.projects ? [0, 1] : [0]).map((p) => botPlay(m, storyCfg(m.id), { project: p }));
    const wins = res.map((r) => r.won);
    lines.push(`${m.id}:${res.map((r, i) => (m.projects ? 'AB'[i] : '-') + (r.won ? r.health : 'x')).join('/')}`);
    if (!wins.some(Boolean)) lost.push(m.id);
    else if (wins.includes(false)) oneProjectOnly.push(`${m.id} (bot wins only with project ${'AB'[wins.indexOf(true)]}: ${m.projects![wins.indexOf(true)].id})`);
  }
  note('chapters (gate health left, project A/B): ' + lines.join('  '));
  eq(lost, [], 'maps the bot cannot win with either project');
  eq(oneProjectOnly, [], 'maps the bot wins with only one of the two projects');
});
test('chapters: the eight-wave River Camp replay is winnable with the four Stone Age defenses', () => {
  const m = fullRiverCamp();
  eq([m.waves.length, m.lesson, !!m.projects, m.start], [8, false, false, ERA_ECON.stone.start], 'full River Camp shape');
  const r = botPlay(m, { mapId: 'river_camp', mode: 'replay', seed: 7, roster: eraRoster('stone') });
  ok(r.won, 'bot wins full River Camp');
});
test('balance: a lazy build (cheapest damage tower only, never upgraded) loses the finales; the mixed plan wins them', () => {
  // TD brief 7: lazy should lose almost everywhere after the first maps (tools/balance.ts checks every map and seed)
  const finales = ERA_ORDER.map((e) => ERAS[e].maps[4]);
  const lazyWins = finales.filter((id) => botPlay(MAPS[id], storyCfg(id), { style: 'lazy', project: 0 }).won);
  ok(lazyWins.length <= 1, `lazy wins at most one of the ${finales.length} finales (won: ${lazyWins.join(', ') || 'none'})`);
  const strong = botBest(MAPS.city_gate, storyCfg('city_gate'), { project: 0 }), mixed = botPlay(MAPS.city_gate, storyCfg('city_gate'), { project: 0 });
  ok(strong.won && strong.health >= mixed.health, 'the strong plan set does at least as well as the mixed plan');
});

// ═════════════════════════════════════════════════════════════════════════════
// 6–8. Branch swaps, selling, undo
// ═════════════════════════════════════════════════════════════════════════════
test('branch swaps: first switch in a battle is free, later ones cost 25% of the final upgrade', () => {
  for (const era of ERA_ORDER) {
    const id = ERAS[era].towers[0], d = TOWER[id];
    const b = easy(ERAS[era].maps[1], { start: 5000 });
    const tw = b.place(id, bestSpot(b, id))!;
    ok(!b.switchBranch(tw.id), 'nothing to switch before the final upgrade');
    b.upgrade(tw.id); b.upgrade(tw.id, 0);
    const before = b.st.supplies;
    eq(b.switchCost(tw), 0, 'first switch is free');
    ok(b.switchBranch(tw.id), 'switch'); eq([tw.branch, b.st.supplies], [1, before], id + ' free switch');
    eq(b.stats(tw), statsOf(id, 2, 1), id + ' now uses the other branch');
    const fee = Math.round(d.finalCost * 0.25);
    eq(b.switchCost(tw), fee, id + ' second switch price');
    ok(b.switchBranch(tw.id), 'second switch'); eq([tw.branch, b.st.supplies], [0, before - fee], id + ' paid switch');
    eq(b.stats(tw), statsOf(id, 2, 0), id + ' back on the first branch');
    b.startWave(); ok(!b.switchBranch(tw.id), 'no switching during a wave'); b.runWave(600);
    const broke = easy(ERAS[era].maps[1], { start: d.cost + d.upCost + d.finalCost });
    const t2 = broke.place(id, bestSpot(broke, id))!; broke.upgrade(t2.id); broke.upgrade(t2.id, 1);
    ok(broke.switchBranch(t2.id), 'free switch with no supplies'); ok(!broke.switchBranch(t2.id), 'paid switch refused without supplies'); eq(t2.branch, 0, 'branch unchanged after refusal');
    const boon = easy(ERAS[era].maps[1], { start: 5000, boons: ['swap'] });
    const t3 = boon.place(id, bestSpot(boon, id))!; boon.upgrade(t3.id); boon.upgrade(t3.id, 0);
    boon.switchBranch(t3.id); eq(boon.switchCost(t3), 0, 'the swap boost gives a second free switch'); boon.switchBranch(t3.id); eq(boon.switchCost(t3), fee, 'then the fee applies');
  }
});

test('selling: full refund in the same planning break, 75% (rounded down) afterwards', () => {
  const b = easy('reed_creek', { start: 1000 });
  const a = b.place('sling', bestSpot(b, 'sling'))!;
  b.upgrade(a.id);
  eq(b.sellValue(a), 140, 'fresh tower sells for everything spent');
  ok(b.sell(a.id), 'sell'); eq([b.st.supplies, b.st.towers.length, b.st.stats.sold], [1000, 0, 0], 'full refund, not counted as a sale');
  const k = b.place('lookout', bestSpot(b, 'lookout'))!; b.place('sling', bestSpot(b, 'sling'));
  playWave(b);
  const have = b.st.supplies;
  eq(b.sellValue(k), 75, 'a tower that has stood a wave sells for 75%');
  b.upgrade(k.id);
  eq(b.sellValue(k), 75 + 60, 'an upgrade bought this break is still refunded in full');
  ok(b.sell(k.id), 'sell'); eq([b.st.supplies, b.st.stats.sold], [have + 75, 1], '75% back plus this break\'s upgrade');
  const odd = easy('reed_creek', { start: 1000 });
  const th = odd.place('thorns', bestSpot(odd, 'thorns'))!; odd.place('sling', bestSpot(odd, 'sling'));
  playWave(odd); odd.upgrade(th.id); playWave(odd);
  eq(odd.sellValue(th), Math.floor((60 + 60) * 0.75), 'total cost counts');
  const d = TOWER.archer; const mid = easy('mill_creek', { start: 2000 });
  const ar = mid.place('archer', bestSpot(mid, 'archer'))!; playWave(mid);
  eq(mid.sellValue(ar), Math.floor(d.cost * 0.75), 'rounded down');
  const sold = mid.st.towers.length; mid.sell(ar.id); eq(mid.st.towers.length, sold - 1, 'tower removed'); ok(freeSites(mid).includes(ar.site), 'spot is free again');
});

test('undo: refunds and reverts build, upgrade, final and switch; unavailable once the wave starts', () => {
  const b = easy('reed_creek', { start: 1000 });
  ok(!b.canUndo(), 'nothing to undo at first');
  const a = b.place('sling', bestSpot(b, 'sling'))!;
  b.upgrade(a.id); b.upgrade(a.id, 0); b.switchBranch(a.id);
  eq([a.lvl, a.branch, b.st.supplies, b.st.freeSwitch], [2, 1, 1000 - 220, 0], 'after four purchases');
  ok(b.undo(), 'undo switch'); eq([a.branch, b.st.freeSwitch, b.st.supplies], [0, 1, 780], 'switch undone, free switch returned');
  ok(b.undo(), 'undo final'); eq([a.lvl, a.branch, b.st.supplies, b.st.stats.finals, a.spent], [1, -1, 860, 0, 140], 'final undone');
  eq(b.stats(a), statsOf('sling', 1, -1), 'stats back to the basic upgrade');
  ok(b.undo(), 'undo upgrade'); eq([a.lvl, b.st.supplies, a.spent], [0, 920, 80], 'upgrade undone');
  ok(b.undo(), 'undo build'); eq([b.st.towers.length, b.st.supplies, b.st.stats.spent], [0, 1000, 0], 'build undone');
  ok(!b.undo(), 'nothing left to undo');
  // paid switch undo
  const c = b.place('lookout', bestSpot(b, 'lookout'))!; b.upgrade(c.id); b.upgrade(c.id, 1); b.switchBranch(c.id); b.switchBranch(c.id);
  const paid = b.st.supplies; ok(b.undo(), 'undo paid switch'); eq([b.st.supplies, c.branch], [paid + 20, 0], 'paid switch refunded');
  b.place('sling', bestSpot(b, 'sling'));
  b.startWave();
  ok(!b.canUndo() && !b.undo(), 'no undo during the wave');
  b.runWave(600);
  ok(!b.canUndo() && !b.undo(), 'earlier breaks cannot be undone');
  const n = b.st.towers.length; b.place('thorns', bestSpot(b, 'thorns')); ok(b.canUndo(), 'new purchase can be undone'); b.undo(); eq(b.st.towers.length, n, 'only the new purchase is undone');
});

test('targeting: First, Strongest and Crowd choose different targets', () => {
  const m = MAPS.reed_creek, r = m.routes[0].id;
  const run = (waves: WaveDef[], prio: 'first' | 'strong' | 'crowd') => {
    const b = new Battle(m, { mapId: m.id, mode: 'story', seed: 1, roster: ['lookout'], waves, hpMul: 60, health: 9999, noProject: true, start: 1000 }); // nothing can die
    const tw = b.place('lookout', bestSpot(b, 'lookout'))!;
    eq(tw.prio, 'first', 'towers start on First');
    b.setPriority(tw.id, prio);
    b.startWave();
    const hurt: Record<number, number> = {}; const role: Record<number, Role> = {};
    while (b.st.phase === 'wave') { b.step(); for (const e of b.st.enemies) { hurt[e.id] = e.max - e.hp; role[e.id] = e.role; } }
    const ids = Object.keys(hurt).map(Number).sort((x, y) => x - y);
    return { lead: hurt[ids[0]], heavy: ids.filter((i) => role[i] === 'heavy').reduce((a, i) => a + hurt[i], 0), rest: ids.slice(1).reduce((a, i) => a + hurt[i], 0) };
  };
  const tail: WaveDef = { groups: [{ t: 0, role: 'runner', n: 1, gap: 1, route: r }] };
  // a heavy sets off first and a pack of runners overtakes it: First follows the leaders, Strongest stays on the heavy
  const mixed: WaveDef[] = [{ groups: [{ t: 0, role: 'heavy', n: 1, gap: 1, route: r }, { t: 2, role: 'runner', n: 6, gap: 0.28, route: r }] }, tail];
  const f1 = run(mixed, 'first'), s1 = run(mixed, 'strong');
  ok(s1.heavy > f1.heavy * 1.5, `Strongest stays on the heavy (damage to it: strongest ${s1.heavy.toFixed(0)}, first ${f1.heavy.toFixed(0)})`);
  // one runner leads a tight pack: First shoots the leader, Crowd shoots into the pack
  const lone: WaveDef[] = [{ groups: [{ t: 0, role: 'runner', n: 1, gap: 1, route: r }, { t: 3, role: 'runner', n: 7, gap: 0.28, route: r }] }, tail];
  const f2 = run(lone, 'first'), c2 = run(lone, 'crowd');
  ok(f2.lead > c2.lead * 1.5 && c2.rest > f2.rest * 1.5, `Crowd leaves the lone leader for the pack (damage to the leader: first ${f2.lead.toFixed(0)}, crowd ${c2.lead.toFixed(0)})`);
  eq(new Battle(m, { mapId: m.id, mode: 'story', seed: 1, roster: ['rockdrop'], start: 1000 }).place('rockdrop', m.sites[0].id)!.prio, 'crowd', 'burst towers start on Crowd');
});

// ═════════════════════════════════════════════════════════════════════════════
// 9. Building projects
// ═════════════════════════════════════════════════════════════════════════════
test('projects: offered once after the midpoint wave, free, changeable until the next wave, then locked', () => {
  for (const id of ['reed_creek', 'mill_creek', 'high_water', 'canal_gate', 'sky_bridge']) {
    const m = MAPS[id];
    const b = easy(id);
    const def = ERAS[m.era].towers[0];
    b.place(def, bestSpot(b, def));
    let offers = 0;
    for (let w = 0; w < m.waves.length && b.st.phase === 'plan'; w++) {
      if (b.projectReady()) {
        offers++;
        eq(b.st.wave, m.projectAfter! + 1, id + ' offered right after the midpoint wave');
        ok(!b.startWave(), id + ' the wave waits for the choice');
        const pre = lite(b.st);
        const supplies = b.st.supplies;
        b.chooseProject(0); eq([b.st.project, b.st.supplies], [0, supplies], id + ' project A is free');
        b.undoProject(); eq(lite(b.st), pre, id + ' undo restores the exact state'); ok(b.projectReady(), id + ' choice is offered again after undo');
        b.chooseProject(1); eq(b.st.project, 1, id + ' project B');
        b.chooseProject(0); eq(b.st.project, 0, id + ' changed to A before the wave');
        b.chooseProject(1); eq([b.st.project, b.st.supplies], [1, supplies], id + ' and back to B');
        ok(!b.projectLocked(), id + ' still open before the wave');
        const committed = lite(b.st);
        ok(b.startWave(), id + ' wave starts once chosen');
        for (let i = 0; i < 20; i++) b.step();
        ok(b.retryWave(), 'retry'); eq(lite(b.st), committed, id + ' a wave retry keeps the committed project'); eq(b.st.project, 1, id + ' project kept');
        b.undoProject(); b.chooseProject(1); // still changeable after a retry, before the wave restarts
        playWave(b);
        if (b.st.phase !== 'plan') break;
        ok(b.projectLocked() && !b.projectReady(), id + ' locked after the next wave');
        const locked = lite(b.st);
        b.chooseProject(0); b.undoProject();
        eq(lite(b.st), locked, id + ' cannot change the project after the next wave');
        continue;
      }
      ok(b.st.project < 0 || offers === 1, id + ' no early project');
      playWave(b);
    }
    eq(offers, 1, id + ' offered exactly once');
    eq(b.st.phase, 'won', id + ' finished');
  }
  const lesson = new Battle(MAPS.river_camp, { mapId: 'river_camp', mode: 'story', seed: 1, roster: ['sling', 'lookout'], hpMul: 0.01 });
  lesson.place('sling', bestSpot(lesson, 'sling'));
  while (lesson.st.phase === 'plan') { ok(!lesson.projectReady(), 'the lesson never offers a project'); lesson.chooseProject(0); eq(lesson.st.project, -1, 'the lesson has nothing to choose'); playWave(lesson); }
  const none = easy('reed_creek', { noProject: true }); none.place('sling', bestSpot(none, 'sling'));
  while (none.st.phase === 'plan') { ok(!none.projectReady(), 'tests and trials have no project'); playWave(none); }
});

test('projects: every one of the 108 project options has its effect', () => {
  const seen: Record<string, number> = {};
  for (const m of MAP_LIST) {
    if (!m.projects) continue;
    m.projects.forEach((p, i) => {
      seen[p.type] = (seen[p.type] || 0) + 1;
      const tag = `${m.id} ${p.id}`;
      const def = ERAS[m.era].towers[0];
      const b = easy(m.id, { start: 5000 });
      const base = { sites: b.st.sitesOpen.length, health: b.st.health, towers: b.st.towers.length, move: b.st.freeMove, supplies: b.st.supplies };
      b.chooseProject(i);
      eq(b.st.project, i, tag + ' chosen');
      if (p.type === 'sites') {
        ok((p.sites || []).length >= 2, tag + ' opens two spots'); eq(b.st.sitesOpen.length, base.sites + p.sites!.length, tag + ' spots opened'); eq(b.st.freeMove, base.move + 1, tag + ' one free move');
        const tw = b.place(def, p.sites![0]); ok(tw, tag + ' can build on a new spot');
        const first = b.place(def, bestSpot(b, def, p.sites))!; b.undo();
        void first;
        b.undoProject(); eq([b.st.sitesOpen.length, b.st.towers.length, b.st.supplies, b.st.freeMove], [base.sites, 0, base.supplies, base.move], tag + ' undo closes the spots and refunds the tower');
      } else if (p.type === 'wall') {
        eq([b.st.health, b.st.healthMax], [base.health + (p.amount || 5), base.health + (p.amount || 5)], tag + ' gate health');
        b.undoProject(); eq([b.st.health, b.st.healthMax], [base.health, base.health], tag + ' undo');
      } else if (p.type === 'link') {
        const sup = b.tower(b.st.projectTower);
        ok(sup && sup.free && sup.def === ERAS[m.era].support, tag + ' adds a free support building'); ok(b.linkCap(sup) >= 2, tag + ' links two towers');
        const tw = b.place(def, bestSpot(b, def))!;
        if (Math.hypot(tw.x - sup.x, tw.y - sup.y) <= b.rangeOf(sup)) ok(sup.links.includes(tw.id), tag + ' links a tower in reach');
        ok(!b.sell(sup.id), tag + ' the free building cannot be sold');
        b.undo(); b.undoProject(); eq(b.st.towers.length, base.towers, tag + ' undo removes it');
      } else if (p.type === 'supply') {
        b.place(def, bestSpot(b, def));
        const before = b.st.supplies; playWave(b);
        eq(b.st.supplies, before + m.grant + Math.round(m.grant * (p.amount || 0.25)), tag + ' bigger wave grant');
      } else if (p.type === 'range') {
        const sites = b.st.sitesOpen.map((s) => b.site(s)!).sort((a, c) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(c.x - p.x, c.y - p.y));
        const tw = b.place(def, sites[0].id)!;
        if (Math.hypot(tw.x - p.x, tw.y - p.y) < 190) ok(b.rangeOf(tw) > b.stats(tw).range, tag + ' longer range near the project');
        else note(`${tag}: no build spot within reach of the range project (nearest ${Math.round(Math.hypot(tw.x - p.x, tw.y - p.y))} px)`);
      } else if (p.type === 'slow' || p.type === 'hazard') {
        ok(m.routes.some((r) => r.id === p.route) && p.from! < p.to!, tag + ' has a road stretch');
        // one runner walks the affected road with and without the project
        const waves: WaveDef[] = [{ groups: [{ t: 0, role: 'runner', n: 1, gap: 1, route: p.route! }] }, { groups: [{ t: 0, role: 'runner', n: 1, gap: 1, route: p.route! }] }];
        // without the Jazz Age streetcar crossings, whose fixed timetable can swallow a slow-down's few seconds
        const mm: BuiltMap = m.crossings ? { ...m, crossings: undefined } : m;
        const run = (withProject: boolean) => {
          const x = new Battle(mm, { mapId: m.id, mode: 'story', seed: 5, roster: eraRoster(m.era), waves, health: 50, noProject: true });
          if (withProject) x.chooseProject(i);
          x.startWave();
          let hp = 1;
          while (x.st.phase === 'wave' && x.st.tick < 30 * 900) { x.step(); const e = x.st.enemies[0]; if (e) hp = e.hp / e.max; }
          return { ticks: x.st.tick, hp };
        };
        const off = run(false), on = run(true);
        eq(off.hp, 1, tag + ' an undefended runner is unhurt without the project');
        if (p.type === 'slow') ok(on.ticks > off.ticks + 20 && on.hp === 1, `${tag} slows the stretch (${off.ticks} -> ${on.ticks} ticks)`);
        else ok(on.hp < 0.8 && on.ticks === off.ticks, `${tag} wears units down (runner left with ${(on.hp * 100).toFixed(0)}% health)`);
      }
    });
  }
  eq(Object.values(seen).reduce((a, c) => a + c, 0), 108, 'project options');
  eq(Object.keys(seen).sort(), ['hazard', 'link', 'range', 'sites', 'slow', 'supply', 'wall'], 'project kinds in use');
});

// ═════════════════════════════════════════════════════════════════════════════
// 10. Retry, loss recovery, resume
// ═════════════════════════════════════════════════════════════════════════════
test('retry: restores the wave-start snapshot exactly and replays to the same result', () => {
  for (const id of ['reed_creek', 'toll_bridge', 'night_fleet']) {
    const b = new Battle(MAPS[id], storyCfg(id));
    for (let w = 0; w < 3; w++) { botPlan(b); playWave(b); }
    botPlan(b);
    const start = lite(b.st);
    const mark = { supplies: b.st.supplies, health: b.st.health, towers: JSON.stringify(b.st.towers) };
    ok(b.startWave(), 'start');
    for (let i = 0; i < 240 && b.st.phase === 'wave'; i++) b.step();
    ok(b.retryWave(), 'retry');
    eq(lite(b.st), start, id + ' state after retry');
    eq([b.st.supplies, b.st.health, JSON.stringify(b.st.towers), b.st.phase, b.st.stats.retries], [mark.supplies, mark.health, mark.towers, 'plan', 1], id + ' supplies, gate, towers');
    playWave(b); const first = lite(b.st);
    ok(b.retryWave(), 'retry after the wave'); eq(lite(b.st), start, id + ' second retry'); eq(b.st.stats.retries, 2, 'retries counted');
    playWave(b); eq(lite(b.st), first, id + ' the replayed wave ends the same way');
  }
});

test('loss recovery: retry wave and restart from the project both give a playable battle', () => {
  const id = 'reed_creek', m = MAPS[id];
  // an undefended wave is lost
  const b = new Battle(m, { ...storyCfg(id), health: 3 });
  const start = lite(b.st);
  playWave(b);
  eq([b.st.phase, b.st.health], ['lost', 0], 'undefended wave is lost');
  ok(b.st.stats.leaks.length >= 3 && b.st.stats.leaks.every((l) => l.cost >= 1 && l.wave === 0), 'the leaks that caused it are recorded');
  ok(!b.startWave(), 'no wave can start after a loss');
  ok(b.retryWave(), 'retry'); eq(lite(b.st), start, 'back at the start of the lost wave'); eq(b.st.stats.retries, 1, 'retry counted');
  // a real battle: lose late, retry, then win
  const c = new Battle(m, storyCfg(id));
  while (c.st.phase === 'plan' && c.st.wave < m.projectAfter! + 1) { botPlan(c); playWave(c); }
  ok(c.projectReady(), 'reached the project');
  const atChoice = lite(c.st);
  c.chooseProject(0); botPlan(c); playWave(c); botPlan(c);
  const before = lite(c.st);
  for (const tw of c.st.towers.slice()) c.sell(tw.id); // throw the wave away
  c.st.health = 1;
  playWave(c);
  eq(c.st.phase, 'lost', 'lost after selling everything');
  ok(c.retryWave(), 'retry'); eq(c.st.phase, 'plan', 'planning again');
  ok(c.st.towers.length === 0 && c.st.health === 1, 'retry returns to how that wave was started');
  ok(c.restartFromProject(), 'restart from the project choice');
  eq(lite(c.st), atChoice, 'back at the project choice with the earlier build');
  ok(c.projectReady() && c.st.project === -1, 'the other plan can be tried');
  void before;
  c.chooseProject(1);
  while (c.st.phase === 'plan') { botPlan(c, { project: 1 }); playWave(c); }
  eq([c.st.phase, c.st.project], ['won', 1], 'won with the other project after recovering');
  ok(c.st.stats.retries >= 2, 'retries are remembered for the retry-free record');
  ok(!new Battle(m, storyCfg(id)).retryWave(), 'nothing to retry before the first wave');
});

test('resume: a battle saved mid-wave continues to the identical result', () => {
  for (const id of ['orchard_path', 'city_gate', 'crossroads']) {
    const cfg = storyCfg(id);
    const a = new Battle(MAPS[id], cfg);
    for (let w = 0; w < 4; w++) { botPlan(a); playWave(a); }
    botPlan(a); a.startWave();
    for (let i = 0; i < 150 && a.st.phase === 'wave'; i++) a.step();
    eq(a.st.phase, 'wave', id + ' saved mid-wave');
    const saved = JSON.stringify({ st: a.st, snapshot: a.snapshot, mid: a.midSnapshot });
    const back = JSON.parse(saved);
    const b = new Battle(MAPS[id], back.st.cfg, back.st); b.snapshot = back.snapshot; b.midSnapshot = back.mid;
    eq(JSON.stringify(b.st), JSON.stringify(a.st), id + ' restored state');
    const finish = (x: Battle) => { x.runWave(600); while (x.st.phase === 'plan') { botPlan(x); playWave(x); } return JSON.stringify(x.st); };
    eq(finish(b), finish(a), id + ' resumed battle ends identically');
    // resuming at the wave start instead (after an interruption) is also available
    const c = new Battle(MAPS[id], back.st.cfg, JSON.parse(saved).st); c.snapshot = back.snapshot;
    ok(c.retryWave(), 'wave-start restore after resume'); eq([c.st.phase, c.st.wave], ['plan', 4], id + ' resumes at the wave start');
  }
});

// ═════════════════════════════════════════════════════════════════════════════
// 11. Gate health and leak costs
// ═════════════════════════════════════════════════════════════════════════════
test('gate: 20 health; leaks cost runner 1, heavy 3, boss 10; win needs 1 left', () => {
  eq((Object.keys(ENEMY) as Role[]).map((r) => [r, ENEMY[r].leak]), [['runner', 1], ['scout', 1], ['guard', 1], ['heavy', 3], ['courier', 1], ['boss', 10]], 'leak costs');
  for (const m of MAP_LIST) eq(m.health, 20, m.id + ' gate health');
  const m = MAPS.reed_creek, r = m.routes[0].id;
  const one = (role: Role, n = 1): WaveDef => ({ groups: [{ t: 0, role, n, gap: 1.5, route: r }] });
  const b = new Battle(m, { mapId: m.id, mode: 'story', seed: 2, roster: eraRoster('stone'), waves: [one('runner'), one('heavy'), one('boss'), one('scout'), one('guard'), one('courier'), one('runner', 3)], noGrant: true, noProject: true });
  eq([b.st.health, b.st.healthMax], [20, 20], 'start');
  const seen: number[] = [];
  while (b.st.phase === 'plan') { playWave(b); seen.push(b.st.health); }
  eq(seen, [19, 16, 6, 5, 4, 3, 0], 'gate after each leak');
  eq(b.st.phase, 'lost', 'falls at zero');
  eq(b.st.stats.leaks.map((l) => l.cost), [1, 3, 10, 1, 1, 1, 1, 1, 1], 'recorded leak costs');
  const c = new Battle(m, { mapId: m.id, mode: 'story', seed: 2, roster: eraRoster('stone'), waves: [one('boss'), one('heavy', 3)], noGrant: true, noProject: true });
  playWave(c); playWave(c);
  eq([c.st.phase, c.st.health], ['won', 1], 'a win needs at least 1 gate health after the last group');
  const g = new Battle(m, { mapId: m.id, mode: 'run', seed: 2, roster: eraRoster('stone'), boons: ['gate', 'supply', 'move', 'link'] });
  eq([g.st.health, g.st.supplies, g.st.freeMove, g.st.extraLink], [23, m.start + 60, 1, 1], 'run boosts');
});

// ═════════════════════════════════════════════════════════════════════════════
// 12. Save migration
// ═════════════════════════════════════════════════════════════════════════════
test('save: v1 and v2 saves migrate without losing progress; bad data falls back to a new save', () => {
  const v1 = { cleared: ['river_camp', 'reed_creek', 'old_map_that_was_cut'], towers: ['sling', 'lookout', 'thorns', 'retired_tower'], chests: { stone: 2, bronze: 0 }, settings: { music: 0.3, mute: true }, era: 'stone' };
  const a = S.migrate(JSON.parse(JSON.stringify(v1)));
  eq(a.v, S.SAVE_VERSION, 'v1 -> current');
  ok(S.cleared(a, 'river_camp') && S.cleared(a, 'reed_creek') && !a.maps.old_map_that_was_cut, 'cleared maps kept, unknown map dropped');
  eq(a.maps.river_camp.stars, [true, false, false], 'win star kept');
  eq(a.chests.stone.unopened, 2, 'unopened chests kept');
  ok(['sling', 'lookout', 'thorns', 'workshop', 'rockdrop'].every((id) => a.towers.includes(id)) && !a.towers.includes('retired_tower'), 'towers kept, earned unlocks granted, unknown tower dropped');
  eq([a.settings.music, a.settings.mute, a.settings.sfx, a.settings.reduced], [0.3, true, 0.8, false], 'settings merged with defaults');
  ok(a.weekly && Array.isArray(a.weekly.stamps) && a.landmark && a.runs && a.chests.future, 'new fields exist');
  eq(S.nextStoryMap(a), 'stone_bend', 'the next step is still clear');

  const v2 = {
    v: 2, created: 5, era: 'bronze', towers: ['sling', 'lookout', 'thorns', 'workshop', 'rockdrop', 'bow', 'reedtrap'],
    maps: { river_camp: { wins: 3, stars: [true, true, true], projects: [], show: 0 }, reed_creek: { wins: 1, stars: [true, false, true], projects: [1], show: 1 }, stone_bend: { wins: 1, stars: [true, false, false], projects: [0], show: 0 }, last_harvest: { wins: 1, stars: [true, true, false], projects: [0], show: 0 } },
    chests: { stone: { unopened: 1, opened: 3, owned: ['stone_0', 'stone_5', 'stone_11', 'bronze_2', 'gone_9'], pin: 'stone_9' }, bronze: { unopened: 99, opened: 0, owned: [] } },
    payouts: { 'clear:river_camp': true, 'clear:reed_creek': true }, proofs: { sling_a: true }, tests: { sling: true }, equipped: { 'stone:trim': 'stone_5' },
    battle: { old: 'format' }, settings: { fast: true },
  };
  const b = S.migrate(JSON.parse(JSON.stringify(v2)));
  eq(b.v, S.SAVE_VERSION, 'v2 -> current');
  eq(b.maps.reed_creek, v2.maps.reed_creek, 'map records kept'); eq(S.eraStars(b, 'stone'), 8, 'stars kept');
  eq(b.chests.stone.owned, ['stone_0', 'stone_5', 'stone_11'], 'owned finds kept, strays dropped'); eq(b.chests.stone.opened, 3, 'opening count matches');
  eq([b.chests.stone.unopened, b.chests.stone.pin, b.chests.stone.replay, b.chests.stone.replayPaid, b.chests.stone.pending, b.chests.stone.log], [1, 'stone_9', 0, 0, null, []], 'chest record upgraded');
  eq(b.chests.bronze.unopened, 12, 'unopened count is capped at 12');
  eq([b.payouts['clear:reed_creek'], b.proofs.sling_a, b.tests.sling, b.equipped['skin:sling'], b.created, b.era, b.settings.fast], [true, true, true, 'stone_5', 5, 'bronze', true], 'other progress kept');
  eq(b.battle, null, 'an old-format battle is dropped, progress untouched');
  // chest finds became tower skins: old equipped decorations are worn as skins, never refunded, strays dropped
  const v5 = { v: 5, created: 1, chests: { stone: { unopened: 0, opened: 3, owned: ['stone_2', 'stone_4', 'stone_11'], pin: '', replay: 0, replayPaid: 0, pending: null, log: [] } }, equipped: { 'stone:civic3': 'stone_2', 'stone:trim': 'stone_11', 'stone:roof': 'stone_9', 'bronze:boat': 'nope' } };
  const m5 = S.migrate(JSON.parse(JSON.stringify(v5)));
  eq(m5.chests.stone.owned, ['stone_2', 'stone_4', 'stone_11'], 'owned finds survive the skin change');
  eq([m5.equipped['skin:thorns'], m5.equipped['skin:sling'], m5.equipped['skin:workshop']], ['stone_11', 'stone_11', 'stone_11'], 'the rarest old decoration is worn across its towers');
  eq(Object.keys(m5.equipped).every((k) => k.startsWith('skin:')), true, 'no old slot keys remain');
  eq(JSON.stringify(S.migrate(JSON.parse(JSON.stringify(m5)))), JSON.stringify(m5), 'skin equips are stable under migrate');
  S.equip(m5, 'stone_2'); S.equip(m5, 'stone_11', false);
  eq([m5.equipped['skin:thorns'], m5.equipped['skin:sling'], S.isEquipped(m5, 'stone_2'), S.isEquipped(m5, 'stone_11')], ['stone_2', undefined, true, false], 'equip sets one skin per tower, unequip clears only its own');
  S.equipOn(m5, 'sling', 'stone_2'); S.equipOn(m5, 'thorns', 'stone_9');
  eq([m5.equipped['skin:sling'], m5.equipped['skin:thorns']], [undefined, 'stone_2'], 'a skin only fits its own towers and unowned skins are refused');
  ok(S.eraOpen(b, 'bronze') && b.towers.includes('bow') && b.towers.includes('reedtrap'), 'next era still open');

  const cur = S.newSave(); clearEra(cur, 'stone'); S.openChest(cur, 'stone', S.seededRandom(4), undefined, noSave);
  const round = S.migrate(JSON.parse(JSON.stringify(cur)));
  eq(JSON.stringify(round), JSON.stringify(cur), 'a current save is unchanged by migrate');
  const future = S.migrate({ ...JSON.parse(JSON.stringify(cur)), v: 9, somethingNew: { a: 1 }, chests: { ...JSON.parse(JSON.stringify(cur.chests)), mars: { unopened: 3 } } });
  ok(S.cleared(future, 'last_harvest') && future.chests.stone.owned.length === 1, 'a save with unknown extra fields still loads');

  for (const bad of [null, undefined, 42, 'text', [], {}]) { const n = S.migrate(bad); eq([n.v, n.towers, Object.keys(n.maps).length], [S.SAVE_VERSION, ['sling', 'lookout'], 0], 'empty or wrong data gives a new save'); }
  // one damaged field does not cost the rest of the save
  const hurt = JSON.parse(JSON.stringify(cur)); hurt.proofs = null; hurt.weekly = 7; hurt.chests.bronze = 'oops'; hurt.chests.ancient = { owned: 'oops', unopened: -4 }; hurt.maps.reed_creek = 5; delete hurt.chests.future;
  const mended = S.migrate(hurt);
  ok(S.cleared(mended, 'last_harvest') && !mended.maps.reed_creek && mended.chests.stone.owned.length === 1, 'healthy fields survive a damaged neighbour');
  eq([mended.proofs, mended.weekly, mended.chests.bronze.owned, mended.chests.ancient.owned, mended.chests.ancient.unopened, mended.chests.future.unopened], [{}, { stamps: [], best: {} }, [], [], 0, 0], 'damaged fields reset to defaults');
  const broken = S.migrate({ v: 3, maps: null, towers: null, chests: { stone: { owned: 'oops' } } } as unknown);
  eq([broken.maps, broken.towers, broken.chests.stone.owned], [{}, ['sling', 'lookout'], []], 'a badly damaged save still loads');
  const oldBroken = S.migrate({ v: 2, maps: { river_camp: { wins: 1, stars: [true, false, false], projects: [], show: 0 } } });
  ok(S.cleared(oldBroken, 'river_camp') && oldBroken.towers.includes('thorns'), 'a v2 save with missing sections still migrates');
});
test('save: storage round trip, corrupt JSON and blocked storage', () => {
  const store: Record<string, string> = {};
  (globalThis as any).localStorage = { getItem: (k: string) => (k in store ? store[k] : null), setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } };
  eq(S.loadSave().towers, ['sling', 'lookout'], 'no save yet');
  const s = S.newSave(); win(s, 'river_camp'); ok(S.persist(s), 'persist');
  eq(JSON.stringify(S.loadSave()), JSON.stringify(s), 'load returns what was saved');
  store[S.SAVE_KEY] = '{"v":3,"maps":{"river_camp"';
  const fresh = S.loadSave(); eq([fresh.v, Object.keys(fresh.maps).length], [S.SAVE_VERSION, 0], 'corrupt JSON falls back to a new save');
  store[S.SAVE_KEY] = 'null'; eq(Object.keys(S.loadSave().maps).length, 0, 'null save');
  (globalThis as any).localStorage = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } };
  ok(!S.persist(s), 'persist reports blocked storage'); ok(S.cleared(S.loadSave(), 'river_camp'), 'the session copy is used when storage is blocked');
  S.eraseSave(); eq(Object.keys(S.loadSave().maps).length, 0, 'erase clears the session copy');
  delete (globalThis as any).localStorage;
});

// ═════════════════════════════════════════════════════════════════════════════
// 13. River Chests
// ═════════════════════════════════════════════════════════════════════════════
function withChests(era: EraId, n: number): Save { const s = S.newSave(); for (let i = 0; i < n; i++) S.credit(s, era, `t:${era}:${i}`); return s; }
test('chests: live odds are 55/30/12/3 over the tiers that still have unowned finds', () => {
  const s = withChests('middle', 12);
  let o = S.chestOdds(s, 'middle');
  eq(o.map((r) => [r.tier, r.items.length]), [['common', 5], ['rare', 4], ['epic', 2], ['legendary', 1]], 'full pool');
  o.forEach((r, i) => near(r.p, [0.55, 0.3, 0.12, 0.03][i], 1e-12, r.tier));
  near(o.reduce((a, r) => a + r.p, 0), 1, 1e-12, 'sums to 100%');
  near(o[1].each, 0.075, 1e-12, 'a specific Rare on the first opening is 7.5%');
  s.chests.middle.owned = itemsOfEra('middle').filter((i) => i.tier === 'common').map((i) => i.id);
  o = S.chestOdds(s, 'middle');
  eq(o.map((r) => r.tier), ['rare', 'epic', 'legendary'], 'Common is exhausted');
  near(o[0].p, 30 / 45, 1e-12, 'Rare 30/45'); near(o[1].p, 12 / 45, 1e-12, 'Epic 12/45'); near(o[2].p, 3 / 45, 1e-12, 'Legendary 3/45');
  for (let mask = 0; mask < 16; mask++) {
    const x = withChests('sail', 1);
    x.chests.sail.owned = itemsOfEra('sail').filter((i) => !(mask & (1 << TIERS.indexOf(i.tier)))).map((i) => i.id);
    const rows = S.chestOdds(x, 'sail');
    if (!rows.length) continue;
    const sum = rows.reduce((a, r) => a + TIER_WEIGHT[r.tier], 0);
    near(rows.reduce((a, r) => a + r.p, 0), 1, 1e-12, 'odds sum for mask ' + mask);
    for (const r of rows) { near(r.p, TIER_WEIGHT[r.tier] / sum, 1e-12, 'renormalised ' + r.tier); near(r.each * r.items.length, r.p, 1e-12, 'even split inside the tier'); ok(r.items.every((id) => !x.chests.sail.owned.includes(id)), 'only unowned finds are listed'); }
  }
});

test('chests: opening six is Your Pick; twelve openings give twelve unique finds; a thirteenth is impossible', () => {
  for (const era of ERA_ORDER) for (const seed of [1, 2, 3]) {
    const s = withChests(era, 12);
    eq([s.chests[era].unopened, S.chestRoom(s, era)], [12, 0], 'twelve chests credited');
    ok(!S.credit(s, era, 'one-too-many'), 'a thirteenth chest is not credited'); ok(s.payouts['one-too-many'], 'but its milestone is marked complete'); eq(s.chests[era].unopened, 12, 'still twelve');
    const rnd = S.seededRandom(seed * 977 + ERA_ORDER.indexOf(era));
    const got: string[] = [];
    for (let n = 1; n <= 12; n++) {
      eq(S.openingNumber(s, era), n, 'opening number');
      eq(S.isPick(s, era), n === 6, 'only opening six is a pick');
      let p: S.Pending | null;
      if (n === 6) {
        const before = JSON.stringify(s);
        eq(S.openChest(s, era, rnd, undefined, noSave), null, 'opening six waits for a choice');
        eq(S.openChest(s, era, rnd, got[0], noSave), null, 'an owned find cannot be picked');
        eq(S.openChest(s, era, rnd, 'stone_99', noSave), null, 'an unknown find cannot be picked');
        eq(JSON.stringify(s), before, 'backing out of the pick changes nothing');
        const want = S.unowned(s, era).find((i) => i.tier === 'legendary') || S.unowned(s, era)[seed % S.unowned(s, era).length];
        p = S.openChest(s, era, rnd, want.id, noSave);
        ok(p && p.item === want.id, 'the chosen find is granted');
      } else p = S.openChest(s, era, rnd, undefined, noSave);
      ok(p && p.n === n && !p.viewed, `opening ${n} result`);
      ok(!got.includes(p.item) && ITEM[p.item].era === era, `opening ${n} is a new find of this era`);
      got.push(p.item);
      eq([s.chests[era].unopened, s.chests[era].owned.length, s.chests[era].opened], [12 - n, n, n], 'debit and find recorded together');
      S.markViewed(s, era, noSave);
    }
    eq(got.slice().sort(), itemsOfEra(era).map((i) => i.id).sort(), era + ' complete set');
    eq(S.openChest(s, era, rnd, undefined, noSave), null, 'nothing left to open');
    ok(!S.credit(s, era, 'after-complete'), 'a complete set takes no more chests'); eq(s.chests[era].unopened, 0, 'none waiting');
    eq(S.chestOdds(s, era), [], 'no odds once complete');
    eq(s.chests[era].log.map((l) => l.n), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 'opening log');
  }
  // the final opening is certain whatever the dice say
  for (const x of [0, 0.5, 0.999999]) {
    const s = withChests('steam', 1); const all = itemsOfEra('steam').map((i) => i.id);
    s.chests.steam.owned = all.filter((id) => id !== 'steam_3');
    eq(S.openChest(s, 'steam', () => x, undefined, noSave)!.item, 'steam_3', 'last piece');
  }
  const none = S.newSave(); eq(S.openChest(none, 'stone', S.seededRandom(1), undefined, noSave), null, 'no chest, no opening');
  eq(S.chestsReady(withChests('bronze', 3)), 3, 'ready count for the Chests tab');
});

test('chests: debit and find are saved together before the reveal; an interrupted reveal resumes with the same find', () => {
  const s = withChests('ancient', 3);
  s.chests.ancient.pin = 'ancient_7';
  let stored = '';
  const p = S.openChest(s, 'ancient', S.seededRandom(21), undefined, (x) => { stored = JSON.stringify(x); })!;
  ok(stored, 'the save happens inside the opening');
  const disk = JSON.parse(stored) as Save;
  eq([disk.chests.ancient.unopened, disk.chests.ancient.owned, disk.chests.ancient.pending], [2, [p.item], { n: 1, item: p.item, viewed: false }], 'saved before any reveal: debit, find, opening number and unviewed flag');
  // crash + reload
  const back = S.migrate(JSON.parse(stored));
  const again = S.interruptedReveal(back);
  eq(again, { era: 'ancient', pending: { n: 1, item: p.item, viewed: false } }, 'reload finds the unviewed reveal');
  // repeat taps / retried transaction return the same result and debit nothing more
  let saves = 0;
  for (const seed of [1, 2, 3]) eq(S.openChest(back, 'ancient', S.seededRandom(seed), undefined, () => { saves++; }), again!.pending, 'retry returns the saved result');
  eq([back.chests.ancient.unopened, back.chests.ancient.owned.length, saves], [2, 1, 0], 'no second debit');
  S.markViewed(back, 'ancient', () => { saves++; });
  eq([S.interruptedReveal(back), back.chests.ancient.owned, saves], [null, [p.item], 1], 'viewing clears the flag and keeps the find (Equip and Later both keep it)');
  S.equip(back, p.item); if (ITEM[p.item].kind !== 'civic') ok(S.isEquipped(back, p.item), 'equip'); S.equip(back, p.item, false); ok(back.chests.ancient.owned.includes(p.item), 'unequip keeps ownership');
  const next = S.openChest(back, 'ancient', S.seededRandom(5), undefined, noSave)!;
  ok(next.n === 2 && next.item !== p.item, 'the next opening is a new transaction');
  // a pinned favourite that drops is unpinned
  const pin = withChests('ancient', 1); pin.chests.ancient.pin = 'ancient_11'; pin.chests.ancient.owned = itemsOfEra('ancient').map((i) => i.id).filter((id) => id !== 'ancient_11');
  S.openChest(pin, 'ancient', S.seededRandom(1), undefined, noSave); eq(pin.chests.ancient.pin, '', 'pin cleared when the favourite drops');
  // an interrupted reveal survives alongside a battle snapshot and is not part of it
  const mix = withChests('stone', 1); mix.battle = { st: { any: 'thing' } }; S.openChest(mix, 'stone', S.seededRandom(2), undefined, noSave);
  ok(!JSON.stringify(mix.battle).includes('pending'), 'reward records live outside the battle snapshot');
});

test('chests: seeded openings follow 55/30/12/3 and split evenly inside a tier', () => {
  const N = 40000;
  const tier: Record<Tier, number> = { common: 0, rare: 0, epic: 0, legendary: 0 };
  const item: Record<string, number> = {};
  const base = JSON.stringify(withChests('middle', 1));
  const rnd = S.seededRandom(20240607);
  for (let i = 0; i < N; i++) {
    const s = JSON.parse(base) as Save;
    const p = S.openChest(s, 'middle', rnd, undefined, noSave)!;
    tier[ITEM[p.item].tier]++; item[p.item] = (item[p.item] || 0) + 1;
  }
  near(tier.common / N, 0.55, 0.01, 'Common'); near(tier.rare / N, 0.30, 0.01, 'Rare'); near(tier.epic / N, 0.12, 0.008, 'Epic'); near(tier.legendary / N, 0.03, 0.005, 'Legendary');
  for (const it of itemsOfEra('middle')) near((item[it.id] || 0) / N, TIER_WEIGHT[it.tier] / 100 / itemsOfEra('middle').filter((x) => x.tier === it.tier).length, 0.006, it.id);
  // different seeds give different sequences; live random stays in range
  const seq = (seed: number) => { const s = withChests('sail', 5); const r = S.seededRandom(seed); return [1, 2, 3, 4, 5].map(() => { const p = S.openChest(s, 'sail', r, undefined, noSave)!; S.markViewed(s, 'sail', noSave); return p.item; }).join(','); };
  eq(seq(5), seq(5), 'a seed repeats'); ok(new Set([1, 2, 3, 4, 5, 6, 7, 8].map(seq)).size > 4, 'seeds differ');
  for (let i = 0; i < 2000; i++) { const x = S.liveRandom(); ok(x >= 0 && x < 1, 'live random in [0,1)'); }
  // depleted tier: Common exhausted (three Rare, two Epic and the Legendary remain)
  const dep = withChests('middle', 1); dep.chests.middle.owned = [...itemsOfEra('middle').filter((i) => i.tier === 'common').map((i) => i.id), 'middle_5']; // six owned, so this is opening seven
  const depBase = JSON.stringify(dep); const t2: Record<string, number> = {};
  for (let i = 0; i < 20000; i++) { const s = JSON.parse(depBase) as Save; const p = S.openChest(s, 'middle', rnd, undefined, noSave)!; t2[ITEM[p.item].tier] = (t2[ITEM[p.item].tier] || 0) + 1; }
  ok(!t2.common, 'no Common once exhausted'); near(t2.rare / 20000, 30 / 45, 0.012, 'Rare 30/45'); near(t2.epic / 20000, 12 / 45, 0.012, 'Epic 12/45'); near(t2.legendary / 20000, 3 / 45, 0.007, 'Legendary 3/45');
});

// ═════════════════════════════════════════════════════════════════════════════
// 14. All 132 finds are attainable
// ═════════════════════════════════════════════════════════════════════════════
test('collection: every era pays exactly 12 chests from its 12 sources and opens into all 12 finds (132 total)', () => {
  const s = S.newSave();
  const all: string[] = [];
  for (const era of ERA_ORDER) {
    const e = ERAS[era], m = e.maps;
    let chests = 0;
    const by: Record<string, number> = {};
    const bank = (r: S.Reward[]) => { for (const x of r) if (x.kind === 'chest' && x.era === era) { chests++; by[x.source] = (by[x.source] || 0) + 1; } };
    for (const id of [m[0], m[1], m[2], m[3]]) bank(win(s, id));                     // 4 clears; ten stars arrive with the fourth
    ok(S.eraStars(s, era) >= 10 && s.payouts[`stars10:${era}`], era + ' ten stars reached');
    bank(win(s, m[1], { mode: 'replay', project: 1 }));                               // the other project on one map
    for (const tw of e.towers) bank(S.applyOutcome(s, { map: m[1], mode: 'test', won: true, health: 10, healthMax: 10, project: -1, supplies: 0, stats: cleanStats(), testTower: tw }, clock++)); // 4 tower tests
    bank(win(s, m[4]));                                                               // finale
    ok(S.startRun(s, era, [m[0], m[2]]), era + ' run starts');
    for (let leg = 0; leg < 3; leg++) bank(S.advanceRun(s, { map: s.run!.maps[leg], mode: 'run', won: true, health: 20, healthMax: 20, project: -1, supplies: 0, stats: cleanStats() }, S.seededRandom(leg), clock++));
    eq(by, { clear: 5, stars: 1, other: 1, test: 4, run: 1 }, era + ' chest sources');
    eq([chests, s.chests[era].unopened], [12, 12], era + ' twelve chests');
    const src = S.chestSources(s, era);
    eq([src.length, src.every((x) => x.done)], [12, true], era + ' all twelve sources paid');
    // nothing more can be earned here, by any route
    for (let i = 0; i < 9; i++) eq(chestsIn(win(s, m[i % 5])), 0, era + ' replays add nothing at the cap');
    eq(s.chests[era].unopened + s.chests[era].owned.length, 12, era + ' cap holds');
    const rnd = S.seededRandom(ERA_ORDER.indexOf(era) + 100);
    for (let n = 1; n <= 12; n++) {
      const pick = n === 6 ? S.unowned(s, era)[0].id : undefined;
      const p = S.openChest(s, era, rnd, pick, noSave); ok(p, `${era} opening ${n}`); S.markViewed(s, era, noSave);
    }
    eq(s.chests[era].owned.slice().sort(), itemsOfEra(era).map((i) => i.id).sort(), era + ' full set');
    all.push(...s.chests[era].owned);
  }
  eq([all.length, new Set(all).size], [132, 132], 'all 132 finds collected');
  eq(Object.keys(s.tests).length, 44, 'all 44 tower tests passed along the way');
});

test('collection: simultaneous payouts award independently, and stop cleanly at the cap', () => {
  const s = S.newSave(); const m = ERAS.stone.maps;
  win(s, m[0]); win(s, m[1]); win(s, m[2]);
  eq([S.eraStars(s, 'stone'), s.chests.stone.unopened], [9, 3], 'three clears');
  const r = win(s, m[3]);
  eq(r.filter((x) => x.kind === 'chest').map((x) => (x as { source: string }).source).sort(), ['clear', 'stars'], 'one result can pay two chests');
  ok(r.some((x) => x.kind === 'starGoal' && x.n === 10) , 'ten-star goal announced'); eq(s.chests.stone.unopened, 5, 'both stored');
  // the same double payout at 11 of 12
  const c = S.newSave(); win(c, m[0]); win(c, m[1]); win(c, m[2]);
  c.chests.stone.owned = ['stone_0', 'stone_1', 'stone_2', 'stone_5', 'stone_6', 'stone_7', 'stone_9', 'stone_11']; c.chests.stone.opened = 8;
  eq(c.chests.stone.unopened + c.chests.stone.owned.length, 11, 'at 11 of 12');
  const r2 = win(c, m[3]);
  eq(chestsIn(r2), 1, 'only the chest that fits is awarded');
  ok(c.payouts[`clear:${m[3]}`] && c.payouts['stars10:stone'], 'both milestones are marked complete');
  ok(r2.some((x) => x.kind === 'building') && r2.some((x) => x.kind === 'map') && r2.some((x) => x.kind === 'starGoal'), 'every other reward still arrives');
  eq(c.chests.stone.unopened + c.chests.stone.owned.length, 12, 'cap holds');
  eq(chestsIn(win(c, m[4])), 0, 'no more chests offered there'); ok(S.eraOpen(c, 'bronze') && c.towers.includes('bow'), 'the campaign still moves on');
});

test('collection: the replay track pays one chest per three full replay wins, only after the finale, never past the cap', () => {
  const s = S.newSave(); const m = ERAS.stone.maps;
  const win = (sv: Save, map: string, o: Partial<Outcome> = {}) => winPerfect(sv, map, { health: 12, stats: { ...cleanStats(), leaks: [{ cost: 1 }, { cost: 1 }, { cost: 1 }, { cost: 1 }, { cost: 1 }], sold: 1, maxTowers: 9, dupKind: true, finals: 3 }, ...o }); // one-star wins: only the replay track is under test
  win(s, m[0]); win(s, m[1]); win(s, m[3]);
  for (let i = 0; i < 4; i++) { const r = win(s, m[0]); ok(!r.some((x) => x.kind === 'replay' || x.kind === 'chest'), 'replays before the finale do not count'); }
  eq([s.chests.stone.replay, s.chests.stone.unopened], [0, 3], 'no progress before the finale');
  win(s, m[4]);
  const base = s.chests.stone.unopened;
  eq(base, 4, 'four chests from four story maps');
  const track: number[] = [];
  let paid = 0;
  for (let i = 0; i < 6; i++) { const r = win(s, m[i % 2]); const rp = r.find((x) => x.kind === 'replay') as { n: number } | undefined; track.push(rp ? rp.n : 0); paid += chestsIn(r); }
  eq(track, [1, 2, 3, 1, 2, 3], 'visible 0-3 track resets when paid'); eq([paid, s.chests.stone.unopened, s.chests.stone.replay], [2, base + 2, 0], 'six replays after the finale reach chest six from four');
  // not replays: run legs, tower tests, losses
  S.applyOutcome(s, { map: m[0], mode: 'test', won: true, health: 10, healthMax: 10, project: -1, supplies: 0, stats: cleanStats(), testTower: 'sling' }, clock++);
  S.applyOutcome(s, { map: m[0], mode: 'run', won: true, health: 20, healthMax: 20, project: -1, supplies: 0, stats: cleanStats() }, clock++);
  S.applyOutcome(s, { map: m[0], mode: 'replay', won: false, health: 0, healthMax: 20, project: -1, supplies: 0, stats: cleanStats() }, clock++);
  S.applyOutcome(s, { map: m[0], mode: 'preview', won: true, health: 20, healthMax: 20, project: -1, supplies: 0, stats: cleanStats() }, clock++);
  eq(s.chests.stone.replay, 0, 'tests, run legs, losses and previews do not move the track');
  // other-project milestone is credited on a replay as well as the track
  const r = win(s, m[1], { project: 1 });
  ok(r.some((x) => x.kind === 'bothPlans') && r.some((x) => x.kind === 'chest' && x.source === 'other') && r.some((x) => x.kind === 'replay'), 'other-project milestone and track both credit');
  // fill to the cap by replays alone
  let guard = 200; while (S.chestRoom(s, 'stone') > 0 && guard-- > 0) win(s, m[guard % 4]);
  eq([S.chestRoom(s, 'stone'), s.chests.stone.unopened + s.chests.stone.owned.length], [0, 12], 'the track can finish the set');
  const before = JSON.stringify(s.chests.stone);
  for (let i = 0; i < 7; i++) eq(win(s, m[i % 4]).filter((x) => x.kind === 'chest' || x.kind === 'replay'), [], 'no track or chests at the cap');
  eq(JSON.stringify(s.chests.stone), before, 'chest state unchanged at the cap');
  eq(new Set(Object.keys(s.payouts).filter((k) => k.startsWith('replay:'))).size, s.chests.stone.replayPaid, 'each replay chest has its own completion id');
});

test('collection: stars, both-plans display and crew banners', () => {
  const s = S.newSave();
  const r = win(s, 'river_camp', { health: 15, stats: { ...cleanStats(), leaks: [{ cost: 1 }, { cost: 1 }, { cost: 1 }, { cost: 1 }] } });
  eq(s.maps.river_camp.stars, [true, false, false], 'a scrappy win earns one star'); eq(r.filter((x) => x.kind === 'star').length, 1, 'star reward');
  win(s, 'river_camp', { health: 20 }); eq(s.maps.river_camp.stars, [true, true, true], 'full gate health and the named challenge add stars later');
  eq(S.eraStars(s, 'stone'), 3, 'era stars');
  win(s, 'reed_creek', { project: 1 }); eq([s.maps.reed_creek.projects, s.maps.reed_creek.show], [[1], 1], 'first winning project is recorded');
  const both = win(s, 'reed_creek', { project: 0 });
  ok(both.some((x) => x.kind === 'bothPlans'), 'both plans'); eq([s.maps.reed_creek.projects, s.maps.reed_creek.show], [[1, 0], 1], 'the original is not overwritten');
  eq(chestsIn(win(s, 'orchard_path', { project: 0 })) + chestsIn(win(s, 'orchard_path', { project: 1 })), 1, 'the other-project chest pays once per era');
  // banners: both final upgrades must show their effect in winning battles
  ok(!S.hasBanner(s, 'sling'), 'no banner yet');
  let out = win(s, 'river_camp', { stats: { ...cleanStats(), proofs: { sling_a: TOWER.sling.finals[0].proofN - 1, sling_b: TOWER.sling.finals[1].proofN } } });
  ok(!S.hasBanner(s, 'sling') && s.proofs.sling_b && !s.proofs.sling_a, 'one effect short');
  S.applyOutcome(s, { map: 'river_camp', mode: 'replay', won: false, health: 0, healthMax: 20, project: -1, supplies: 0, stats: { ...cleanStats(), proofs: { sling_a: 99 } } });
  ok(!s.proofs.sling_a, 'a loss proves nothing');
  out = win(s, 'reed_creek', { stats: { ...cleanStats(), proofs: { sling_a: TOWER.sling.finals[0].proofN } } });
  ok(out.some((x) => x.kind === 'banner' && x.tower === 'sling') && S.hasBanner(s, 'sling'), 'banner earned across two maps');
  for (const o of ['maxTowers', 'noSell', 'noLeak3', 'oneKind', 'noSupport', 'spend', 'noFinal', 'fast']) void o;
  const ch = (map: string, st: Partial<Outcome['stats']>, supplies = 0) => S.challengeMet({ map, mode: 'story', won: true, health: 1, healthMax: 20, project: 0, supplies, stats: { ...cleanStats(), ...st } });
  eq([ch('reed_creek', { maxTowers: 5 }), ch('reed_creek', { maxTowers: 6 })], [true, false], 'max towers');
  eq([ch('orchard_path', { sold: 0 }), ch('orchard_path', { sold: 1 })], [true, false], 'no selling');
  eq([ch('river_camp', { leaks: [{ cost: 1 }, { cost: 1 }, { cost: 3 }] }), ch('river_camp', { leaks: [{ cost: 1 }, { cost: 1 }, { cost: 1 }, { cost: 1 }] })], [true, false], 'no more than three through');
  eq([ch('stone_bend', { dupKind: false }), ch('stone_bend', { dupKind: true })], [true, false], 'one of each kind');
  eq([ch('low_fields', { finals: 1 }), ch('low_fields', { finals: 2 })], [true, false], 'one final upgrade');
});

// ═════════════════════════════════════════════════════════════════════════════
// 15. Tower tests, previews and weekly challenges
// ═════════════════════════════════════════════════════════════════════════════
test('challenges: all 44 tower tests are winnable (test bot) and pay once', () => {
  eq(TESTS.length, 44, 'tests'); eq(new Set(TESTS.map((x) => x.tower)).size, 44, 'one per tower');
  const lost: string[] = [], oneBranch: string[] = [];
  for (const tt of TESTS) {
    const cfg = testConfig(tt.tower, 7);
    eq([cfg.mode, cfg.testTower, cfg.noProject, cfg.noGrant, cfg.roster.includes(tt.tower), MAP_ERA[cfg.mapId]], ['test', tt.tower, true, true, true, tt.era], tt.id + ' setup');
    ok(cfg.start! >= TOWER[tt.tower].cost + TOWER[tt.tower].upCost + TOWER[tt.tower].finalCost, tt.id + ' budget covers the tower and both upgrades');
    const res = [0, 1].map((branch) => botPlay(MAPS[cfg.mapId], cfg, { branch }).won);
    if (!res.some(Boolean)) lost.push(tt.id);
    else if (res.includes(false)) oneBranch.push(`${tt.tower}:${'AB'[res.indexOf(true)]}`);
  }
  if (oneBranch.length) note(`tower tests the bot passes with only one of the two final upgrades (${oneBranch.length} of ${TESTS.length}): ${oneBranch.join(' ')}`);
  eq(lost, [], 'tower tests the bot cannot pass');
  const s = S.newSave();
  const o: Outcome = { map: 'reed_creek', mode: 'test', won: true, health: 8, healthMax: 10, project: -1, supplies: 0, stats: cleanStats(), testTower: 'sling' };
  const r1 = S.applyOutcome(s, o), r2 = S.applyOutcome(s, o);
  ok(r1.some((x) => x.kind === 'mastery') && chestsIn(r1) === 1 && r2.length === 0, 'first pass pays mastery and a chest, later passes nothing');
  ok(!S.cleared(s, 'reed_creek') && S.eraStars(s, 'stone') === 0, 'a test does not clear the map or earn stars');
});
test('challenges: tower previews are free practice with no payouts', () => {
  for (const d of TOWERS) {
    const cfg = previewConfig(d.id, 3);
    ok(cfg.mode === 'preview' && cfg.roster.includes(d.id) && cfg.start! >= 9999, d.id + ' preview setup');
    const b = new Battle(MAPS[cfg.mapId], cfg); ok(b.place(d.id, bestSpot(b, d.id)), d.id + ' can be placed in a preview');
    if (d.kind !== 'support') { const tw = b.st.towers[0]; ok(b.upgrade(tw.id) && b.upgrade(tw.id, 0) && b.switchBranch(tw.id), d.id + ' both branches can be tried'); }
  }
  const s = S.newSave(); const before = JSON.stringify(s);
  S.applyOutcome(s, { map: 'river_camp', mode: 'preview', won: true, health: 99, healthMax: 99, project: -1, supplies: 0, stats: { ...cleanStats(), proofs: { sling_a: 99 } }, testTower: 'sling' });
  eq(JSON.stringify(s), before, 'a preview cannot alter the save');
});
test('challenges: all 12 weekly challenges are winnable (test bot); stamps fill the book', () => {
  eq(WEEKLIES.length, 12, 'weeklies');
  const lost: string[] = [], oneBranch: string[] = [];
  for (const w of WEEKLIES) {
    const cfg = weeklyConfig(w.id, 7);
    ok(w.roster.every((id) => TOWER[id]) && MAPS[w.map], w.id + ' definitions');
    const res = [0, 1].map((branch) => botPlay(MAPS[cfg.mapId], cfg, { branch }).won);
    if (!res.some(Boolean)) lost.push(w.id);
    else if (res.includes(false)) oneBranch.push(`${w.id}:${'AB'[res.indexOf(true)]}`);
  }
  if (oneBranch.length) note(`weekly challenges the bot wins with only one of the two final-upgrade habits (${oneBranch.length} of 12): ${oneBranch.join(' ')}`);
  eq(lost, [], 'weekly challenges the bot cannot win');
  const s = S.newSave(); const sets: boolean[] = [];
  for (const w of WEEKLIES) { const r = S.applyOutcome(s, { map: w.map, mode: 'weekly', won: true, health: 7, healthMax: 10, project: -1, supplies: 0, stats: cleanStats(), challengeId: w.id }); const st = r.find((x) => x.kind === 'stamp') as { set: boolean }; ok(st, w.id + ' stamp'); sets.push(st.set); }
  eq(sets.filter(Boolean).length, 3, 'three sets of four stamps'); eq(s.weekly.stamps.length, 12, 'twelve stamps');
  eq(S.applyOutcome(s, { map: 'reed_creek', mode: 'weekly', won: true, health: 9, healthMax: 10, project: -1, supplies: 0, stats: cleanStats(), challengeId: 'w01' }), [], 'a repeat stamps nothing'); eq(s.weekly.best.w01.health, 9, 'but a better result is kept');
  eq(chestsIn(S.applyOutcome(S.newSave(), { map: 'reed_creek', mode: 'weekly', won: true, health: 9, healthMax: 10, project: -1, supplies: 0, stats: cleanStats(), challengeId: 'w01' })), 0, 'weeklies pay no chests');
});

// ═════════════════════════════════════════════════════════════════════════════
// 16. Three-map runs
// ═════════════════════════════════════════════════════════════════════════════
test('runs: open after the first finale; three legs with boosts; the run chest pays once per era', () => {
  const s = S.newSave(); const m = ERAS.stone.maps;
  ok(!S.runsOpen(s), 'closed at first');
  win(s, m[0]); win(s, m[1]); win(s, m[3]);
  ok(!S.runsOpen(s) && !S.startRun(s, 'stone', [m[0], m[1]]), 'closed before the finale');
  win(s, m[4]);
  ok(S.runsOpen(s), 'open after the first finale');
  ok(!S.startRun(s, 'bronze', ['clay_dock', 'canal_walk']), 'an era needs its own finale cleared');
  ok(!S.startRun(s, 'stone', [m[0], m[0]]), 'the two maps must differ');
  ok(!S.startRun(s, 'stone', [m[0], m[2]]), 'maps must be cleared');
  ok(!S.startRun(s, 'stone', [m[0], m[4]]), 'the finale cannot be picked');
  ok(!S.startRun(s, 'stone', [m[0], 'clay_dock']), 'maps must be from that era');
  const chestsBefore = s.chests.stone.unopened, mapsBefore = JSON.stringify(s.maps);
  const run = S.startRun(s, 'stone', [m[3], m[0]])!;
  eq([run.maps, run.leg, run.boons], [[m[3], m[0], m[4]], 0, []], 'the finale is always the third leg');
  const leg = (i: number, retries = 0) => S.advanceRun(s, { map: s.run!.maps[i], mode: 'run', won: true, health: 18, healthMax: 20, project: 0, supplies: 0, stats: { ...cleanStats(), retries, spent: 500 } }, S.seededRandom(i + 3), clock++);
  eq(S.advanceRun(s, { map: m[3], mode: 'run', won: false, health: 0, healthMax: 20, project: 0, supplies: 0, stats: cleanStats() }, S.seededRandom(1)), [], 'a lost leg banks nothing'); eq(s.run!.leg, 0, 'still on the first leg');
  eq(leg(0), [], 'no rewards mid-run');
  eq([s.run!.leg, s.run!.offer.length, new Set(s.run!.offer).size, s.run!.offer.every((b) => S.BOONS.includes(b))], [1, 3, 3, true], 'three distinct boosts offered');
  const pick = s.run!.offer[0]; s.run!.boons.push(pick);
  leg(1);
  ok(s.run!.leg === 2 && s.run!.offer.length === 3 && !s.run!.offer.includes(pick), 'second offer leaves out the boost already taken');
  s.run!.boons.push(s.run!.offer[1]);
  const end = leg(2);
  ok(end.some((x) => x.kind === 'run' && x.record) && chestsIn(end) === 1, 'run complete: record and chest');
  eq([s.run, s.runs.stone.done, s.runs.stone.best!.health, s.runs.stone.clean!.health, s.chests.stone.unopened], [null, true, 54, 54, chestsBefore + 1], 'run recorded');
  eq(JSON.stringify(s.maps), mapsBefore, 'run legs do not change map records or the replay track'); eq(s.chests.stone.replay, 0, 'track untouched');
  S.startRun(s, 'stone', [m[0], m[1]]); leg(0, 1); leg(1); const second = leg(2);
  ok(second.some((x) => x.kind === 'run') && chestsIn(second) === 0, 'a second run pays no second chest');
  eq(s.runs.stone.clean!.health, 54, 'a run with a retry does not replace the retry-free record');
  // run battles: full era roster, normal supplies and gate, boosts apply, River Camp is the eight-wave version without a project
  const rc = fullRiverCamp();
  const b = new Battle(rc, { mapId: 'river_camp', mode: 'run', seed: 4, roster: eraRoster('stone'), boons: ['supply'] });
  eq([b.st.supplies, b.st.health, b.totalWaves], [ERA_ECON.stone.start + 60, 20, 8], 'run leg at River Camp');
  b.place('sling', bestSpot(b, 'sling')); const easyRun = new Battle(rc, { mapId: 'river_camp', mode: 'run', seed: 4, roster: eraRoster('stone'), hpMul: 0.01, health: 9999 });
  easyRun.place('sling', bestSpot(easyRun, 'sling')); while (easyRun.st.phase === 'plan') { ok(!easyRun.projectReady(), 'no project at River Camp'); playWave(easyRun); }
  eq(easyRun.st.phase, 'won', 'run leg finishes');
});

// ═════════════════════════════════════════════════════════════════════════════
// Extra: every final upgrade can show its effect (crew banners gate the tower tests and their chests)
// ═════════════════════════════════════════════════════════════════════════════
test('banners: each of the 88 final upgrades can prove its effect in a real battle', () => {
  const missing: string[] = [];
  for (const d of TOWERS) {
    if (d.kind === 'support') continue;
    const e = ERAS[d.era];
    for (const br of [0, 1]) {
      const f = d.finals[br];
      let best = 0, where = '';
      for (const mapId of [e.maps[3], e.maps[1], e.maps[2], e.maps[4], e.maps[0]]) {
        const m = MAPS[mapId];
        const b = new Battle(m, { mapId, mode: 'replay', seed: 9, roster: eraRoster(d.era), start: 99999, health: 99999, noProject: true });
        const used: string[] = [];
        for (let k = 0; k < 3; k++) {
          const spot = bestSpot(b, d.id); if (!spot) break;
          const tw = b.place(d.id, spot); if (!tw) break;
          b.upgrade(tw.id); b.upgrade(tw.id, br); used.push(spot);
        }
        const sup = b.place(e.support, bestSpot(b, e.support));
        void sup;
        while (b.st.phase === 'plan') {
          // rail carts prove "moved" by moving between waves, like a player would
          if (f.proof === 'moved') for (const tw of b.st.towers) if (tw.def === d.id && b.canMove(tw)) { const to = freeSites(b).map((id) => ({ id, c: b.coverage(d.id, b.site(id)!.x, b.site(id)!.y).total })).sort((x, y) => y.c - x.c)[0]; if (to && to.c > 30) b.move(tw.id, to.id); }
          b.startWave(); b.runWave(900); b.events.length = 0;
        }
        const n = b.st.stats.proofs[f.id] || 0;
        if (n > best) { best = n; where = mapId; }
        if (n >= f.proofN) break;
      }
      if (best < f.proofN) missing.push(`${f.id} (${f.proof}: best ${Math.floor(best)} of ${f.proofN}${where ? ' on ' + where : ''})`);
    }
  }
  eq(missing, [], 'final upgrades whose effect never triggered enough');
});

// ═════════════════════════════════════════════════════════════════════════════
// 17. Combat rules and battle flow (TD brief: armor floor, crowd-control caps, early calls, damage meter, probe)
// ═════════════════════════════════════════════════════════════════════════════
/** A battle with one hand-made wave list and no towers; `spawnOne` puts an enemy on the first road. */
function bare(mapId: string, waves?: WaveDef[]): Battle {
  const m = MAPS[mapId], r = m.routes[0].id;
  const w = waves || [{ groups: [{ t: 0, role: 'runner', n: 1, gap: 1, route: r }] }, { groups: [{ t: 0, role: 'runner', n: 1, gap: 1, route: r }] }];
  return new Battle(m, { mapId, mode: 'story', seed: 3, roster: eraRoster(m.era), waves: w, health: 9999, noProject: true, start: 5000 });
}
const spawnOne = (b: Battle, role: Role, s = 600, extra: Partial<Enemy> = {}): Enemy => {
  const e: Enemy = (b as any).spawn({ role, r: 0, hp: 1e6, form: false, w: b.st.wave }, s);
  Object.assign(e, extra);
  return e;
};
const hurtOf = (b: Battle) => (b as any).hurt.bind(b) as (e: Enemy, hit: number, t: unknown, k?: number, key?: string) => number;

test('combat: armor lets at least 30% through; piercing and shields go through one damage function', () => {
  eq([mitigate(10, 0), mitigate(10, 5), mitigate(10, 9), mitigate(10, 100), mitigate(10, -3)], [10, 5, 3, 3, 10], 'max(30% of hit, hit - armor)');
  eq(ARMOR_FLOOR, 0.3, 'floor');
  ok(roleArmor('heavy') > roleArmor('guard') && roleArmor('guard') > 0 && roleArmor('boss') > 0 && roleArmor('runner') === 0 && roleArmor('scout') === 0, 'guards, heavies and bosses wear armor');
  for (const mapId of ['reed_creek', 'roof_garden']) {
    const b = bare(mapId), hurt = hurtOf(b);
    const heavy = spawnOne(b, 'heavy', 300), runner = spawnOne(b, 'runner', 900);
    const arm = b.armorOf(heavy);
    ok(arm === roleArmor('heavy') * b.armorMul && arm > 0, mapId + ' armorOf reads the role and the era scale');
    near(hurt(heavy, 10, null), mitigate(10, arm), 1e-9, mapId + ' a weak hit on a heavy');
    near(hurt(heavy, 1000, null), 1000 - arm, 1e-9, mapId + ' a big hit loses only the armor');
    near(hurt(runner, 10, null), 10, 1e-9, mapId + ' runners have no armor');
    // per-second sources: armor comes off the per-second amount, then the step share applies
    near(hurt(heavy, 30, null, 1 / 30), mitigate(30, arm) / 30, 1e-9, mapId + ' damage over time');
  }
  // armor piercing: a Rock Drop (ap 2) loses less to a heavy than a Sling of the same hit
  const b = bare('reed_creek'), hurt = hurtOf(b);
  const sling = b.place('sling', bestSpot(b, 'sling'))!, rock = b.place('rockdrop', bestSpot(b, 'rockdrop'))!;
  ok((b.stats(rock).ap || 0) > 0 && !b.stats(sling).ap, 'rock drop pierces, sling does not');
  const h1 = spawnOne(b, 'heavy', 300), h2 = spawnOne(b, 'heavy', 300);
  near(hurt(h1, 10, sling), mitigate(10, roleArmor('heavy') * b.armorMul), 1e-9, 'sling vs heavy');
  near(hurt(h2, 10, rock), mitigate(10, (roleArmor('heavy') - b.stats(rock).ap!) * b.armorMul), 1e-9, 'rock drop vs heavy');
  // guard aura and formation shields never stack: the stronger one applies once
  const c = bare('reed_creek'), hc = hurtOf(c);
  const guard = spawnOne(c, 'guard', 700), shielded = spawnOne(c, 'runner', 705, { form: true });
  for (let i = 0; i < 4; i++) spawnOne(c, 'runner', 700 + i * 4, { form: true });
  near(hc(shielded, 10, null), 10 * GUARD_SHIELD, 1e-9, 'guard aura and formation: one shield, not both');
  near(hc(guard, 100, null), 100 - c.armorOf(guard), 1e-9, 'guards do not shield guards');
});

test('combat: a stun gives brief immunity, so nothing can be chain-stunned', () => {
  const b = bare('reed_creek');
  ok(b.startWave(), 'start'); b.step();
  const e = b.st.enemies[0], stun = (x: Enemy, s: number) => (b as any).stunE(x, s) as boolean;
  ok(stun(e, 1), 'first stun lands');
  ok(!stun(e, 1), 'no second stun while stunned');
  for (let i = 0; i < 31; i++) b.step();
  eq(e.stun <= 0, true, 'the stun wore off');
  ok(!stun(e, 1) && e.stunImm > STUN_IMMUNE - 0.2, 'still immune just after it wore off');
  for (let i = 0; i < Math.ceil(STUN_IMMUNE * 30) + 1; i++) b.step();
  ok(stun(e, 1), `stunnable again after ${STUN_IMMUNE} s`);
  ok(STUN_IMMUNE >= 1.5 && STUN_IMMUNE <= 4, 'immunity in the 1.5-4 s band');
  // a heavy-stagger Sling on a runner stream: stunned far less than half the time
  const m = MAPS.reed_creek, r = m.routes[0].id;
  const c = new Battle(m, { mapId: m.id, mode: 'story', seed: 3, roster: ['sling'], waves: [{ groups: [{ t: 0, role: 'runner', n: 3, gap: 1, route: r }] }, { groups: [{ t: 0, role: 'runner', n: 1, gap: 1, route: r }] }], hpMul: 200, health: 9999, noProject: true, start: 5000 });
  for (let k = 0; k < 3; k++) { const t = c.place('sling', bestSpot(c, 'sling'))!; c.upgrade(t.id); c.upgrade(t.id, 1); }
  c.startWave();
  let stunned = 0, near0 = 0;
  while (c.st.phase === 'wave') {
    c.step();
    for (const x of c.st.enemies) if (c.st.towers.some((t) => Math.hypot(t.x - x.x, t.y - x.y) < c.rangeOf(t))) { near0++; if (x.stun > 0) stunned++; }
  }
  ok(near0 > 60 && stunned / near0 < 0.45, `three staggering slings stun a runner ${(100 * stunned / Math.max(1, near0)).toFixed(0)}% of its time in range`);
});

test('combat: push-back tires, stops at its cap, never takes a unit most of the way home, keeps spacing', () => {
  const b = bare('reed_creek');
  ok(b.startWave(), 'start'); b.step();
  const len = b.routes[0].len;
  const e = spawnOne(b, 'runner', len * 0.8);
  const a1 = b.pushBack(e, 300), a2 = b.pushBack(e, 300);
  ok(a1 === 300 && a2 > 0 && a2 < a1 * 0.6, `a second push moves less (${a1} then ${a2.toFixed(0)})`);
  let total = a1 + a2;
  for (let i = 0; i < 10; i++) total += b.pushBack(e, 300);
  ok(total <= PUSH_CAP + 1e-6 && e.pushAcc <= PUSH_CAP + 1e-6, `capped at ${PUSH_CAP} (got ${total.toFixed(0)})`);
  eq(b.pushBack(e, 300), 0, 'no push past the cap');
  for (let i = 0; i < 30 * 8; i++) b.step();
  ok(e.pushAcc < PUSH_CAP * 0.3, `the push total wears off (${e.pushAcc.toFixed(0)} left after 8 s)`);
  ok(b.pushBack(e, 100) > 0, 'pushable again once it has worn off');
  const young = spawnOne(b, 'runner', 100);
  ok(b.pushBack(young, 300) <= 100 * PUSH_SHARE + 1e-9, 'a unit near the start goes back at most 60% of its way');
  // two units pushed by the same wave keep their spacing
  const x = spawnOne(b, 'runner', len * 0.5), y = spawnOne(b, 'runner', len * 0.5 + 40);
  b.pushBack(x, 150); b.pushBack(y, 150);
  for (let i = 0; i < 30; i++) b.step();
  near(y.s - x.s, 40, 1e-6, 'spacing after the push');
});

test('waves: lighter first three waves on every map (x0.65, 0.8, 0.95); hand-made waves unchanged', () => {
  eq(EARLY_WAVE_HP, [0.65, 0.8, 0.95], 'factors');
  for (const m of MAP_LIST) {
    const b = new Battle(m, storyCfg(m.id));
    eq([0, 1, 2, 3].map((w) => b.waveHpMul(w)), [0.65, 0.8, 0.95, 1], m.id + ' wave factors');
    ok(b.startWave(), 'start');
    const g = m.waves[0].groups.slice().sort((a, c) => a.t - c.t)[0];
    const sp = b.st.spawns[0];
    near(sp.hp, ENEMY[sp.role].hp * m.hpMul * (g.hpMul || 1) * (sp.role === 'boss' && m.boss ? m.boss.hp : 1) * 0.65, 1e-6, m.id + ' first spawn is lighter');
  }
  eq(new Battle(MAPS.reed_creek, testConfig('sling', 1)).waveHpMul(0), 1, 'tower tests keep their own waves');
});

test('waves: calling the next wave early stacks at most two, pays a halving bonus, and each wave pays its own grant', () => {
  const m = MAPS.reed_creek;
  const b = easy(m.id, { noProject: true, hpMul: 1 }); // no towers: every enemy walks to the gate (9999 health)
  const before = lite(b.st), start = b.st.supplies;
  ok(!b.canCallEarly(), 'not during planning');
  ok(b.startWave(), 'start');
  ok(!b.canCallEarly(), 'not while the first group is still setting out');
  let n = 0;
  while (!b.canCallEarly() && n++ < 30 * 60) b.step();
  ok(b.st.spawnIdx >= b.st.spawns.length || b.st.waveT >= EARLY_AFTER, 'allowed once the wave has sent its groups (or after a while)');
  const exp1 = Math.round(m.grant * (0.15 + 0.25 * 1 / (m.waves.length - 1)));
  eq(b.earlyBonus(), exp1, 'bonus for the first stacked wave');
  ok(b.callEarly(), 'call wave 2');
  eq([b.st.supplies, b.st.wave, b.st.open.map((o) => o.w), b.st.stats.early], [start + exp1, 1, [0, 1], 1], 'bonus paid now, wave 2 running alongside wave 1');
  const events: SimEvent[] = b.events.splice(0);
  ok(events.some((e) => e.type === 'early' && e.n === 1 && e.a === exp1), 'early event');
  n = 0;
  while (!b.canCallEarly() && n++ < 30 * 60) b.step();
  const exp2 = Math.floor(Math.round(m.grant * (0.15 + 0.25 * 2 / (m.waves.length - 1))) / 2);
  eq(b.earlyBonus(), exp2, 'halved for the wave already stacked');
  ok(b.callEarly(), 'call wave 3');
  eq(b.st.open.length, MAX_OPEN_WAVES, 'three running');
  ok(!b.canCallEarly() && !b.callEarly() && b.earlyBonus() === 0, 'no more than two stacked');
  const clears: { n: number; a: number }[] = [];
  while (b.st.phase === 'wave') {
    b.step();
    for (const e of b.events) if (e.type === 'wave_clear') {
      clears.push({ n: e.n!, a: e.a! });
      ok(!b.st.enemies.some((x) => x.wave === e.n && x.hp > 0) && !b.st.spawns.slice(b.st.spawnIdx).some((s) => s.w === e.n), `wave ${e.n! + 1} paid only when its own enemies were gone`);
    }
    b.events.length = 0;
  }
  eq(clears.map((c) => c.n).sort(), [0, 1, 2], 'each wave paid once');
  ok(clears.every((c) => c.a === grantAfter(m, c.n)), 'each wave paid its own grant');
  eq([b.st.phase, b.st.wave, b.st.open.length, b.st.supplies], ['plan', 3, 0, start + exp1 + exp2 + 3 * m.grant], 'back to planning before wave 4 with every payment');
  // retry goes back to the start of the oldest open wave
  const c = easy(m.id, { noProject: true, hpMul: 1 });
  c.startWave(); n = 0;
  while (!c.canCallEarly() && n++ < 30 * 60) c.step();
  c.callEarly(); for (let i = 0; i < 90; i++) c.step();
  ok(c.retryWave(), 'retry');
  eq(lite(c.st), before, 'retry restores the oldest open wave start (bonus undone)');
  // a loss while two waves run also retries the oldest
  const d = easy(m.id, { noProject: true, hpMul: 1, health: 6 });
  d.startWave(); n = 0;
  while (!d.canCallEarly() && n++ < 30 * 60) d.step();
  d.callEarly(); d.runWave(600);
  eq(d.st.phase, 'lost', 'lost with two waves out');
  ok(d.retryWave() && d.st.wave === 0 && d.st.phase === 'plan', 'retry from the oldest open wave');
  // the project choice is never skipped by an early call
  const p = easy(m.id, { hpMul: 1 });
  while (p.st.wave < m.projectAfter!) { p.startWave(); p.runWave(600); }
  p.startWave(); n = 0;
  while (p.st.phase === 'wave' && n++ < 30 * 60) { ok(!p.canCallEarly(), 'no early call into the project choice'); p.step(); }
  // not in the lesson, and 1x / 2x / 3x stay identical when the bot calls early
  const lesson = new Battle(MAPS.river_camp, { mapId: 'river_camp', mode: 'story', seed: 1, roster: ['sling', 'lookout'], health: 9999 });
  lesson.startWave(); for (let i = 0; i < 30 * 30; i++) lesson.step();
  ok(!lesson.canCallEarly(), 'the lesson keeps its own pace');
  for (const id of ['reed_creek', 'twin_roads', 'night_fleet', 'sky_city']) {
    const a = botPlay(MAPS[id], storyCfg(id, 7), { early: true }, 1), x2 = botPlay(MAPS[id], storyCfg(id, 7), { early: true }, 2), x3 = botPlay(MAPS[id], storyCfg(id, 7), { early: true }, 3);
    ok(a.st.stats.early > 0, id + ' the bot called early');
    eq(JSON.stringify(x2.st), JSON.stringify(a.st), id + ' 2x with early calls');
    eq(JSON.stringify(x3.st), JSON.stringify(a.st), id + ' 3x with early calls');
  }
});

test('damage meter: books health actually removed per tower, kills once, keeps sold towers and hazards', () => {
  const b = easy('stone_bend', { start: 5000, noProject: true }); // enemies at 1% health: almost every hit overkills
  for (const id of ['sling', 'lookout', 'rockdrop', 'thorns']) b.place(id, bestSpot(b, id));
  const maxHp = new Map<number, number>();
  let leaked = 0;
  for (let w = 0; w < 3; w++) {
    b.startWave();
    while (b.st.phase === 'wave') { b.step(); for (const e of b.st.enemies) maxHp.set(e.id, e.max); for (const ev of b.events) if (ev.type === 'leak') leaked++; b.events.length = 0; }
    if (w === 1) {
      const t = b.st.towers.slice().sort((x, y) => y.dealt - x.dealt)[0];
      ok(t.dealt > 0 && b.sell(t.id), 'sell the busiest tower');
      ok(!b.tower(t.id) && b.st.dmg[String(t.id)]?.def === t.def && b.st.dmg[String(t.id)].dmg > 0, `the sold ${t.def} keeps its meter line`);
    }
  }
  eq(leaked, 0, 'nothing leaked');
  const booked = Object.values(b.st.dmg).reduce((a, d) => a + d.dmg, 0);
  const total = Array.from(maxHp.values()).reduce((a, x) => a + x, 0);
  near(booked, total, 1e-6 * total, 'the meter books exactly the health removed (no overkill)');
  eq(Object.values(b.st.dmg).reduce((a, d) => a + d.kills, 0), b.st.stats.kills, 'kills booked once');
  eq(b.st.stats.kills, maxHp.size, 'every enemy killed once');
  for (const t of b.st.towers) if (b.st.dmg[String(t.id)]) near(t.dealt, b.st.dmg[String(t.id)].dmg, 1e-6, t.def + ' tower total matches its meter line');
  // a hazard project has its own line
  const hz = MAP_LIST.find((m) => m.projects && m.projects.some((p) => p.type === 'hazard'))!;
  const i = hz.projects!.findIndex((p) => p.type === 'hazard');
  const route = hz.projects![i].route!;
  const h = new Battle(hz, { mapId: hz.id, mode: 'story', seed: 5, roster: eraRoster(hz.era), waves: [{ groups: [{ t: 0, role: 'runner', n: 3, gap: 1, route }] }, { groups: [{ t: 0, role: 'runner', n: 1, gap: 1, route }] }], health: 99, noProject: true });
  h.chooseProject(i); h.startWave(); h.runWave(600);
  ok(h.st.dmg.hazard && h.st.dmg.hazard.def === 'hazard' && h.st.dmg.hazard.dmg > 0, hz.id + ' hazard damage is listed separately');
});

test('probe: the bot plays all 55 maps four ways (mixed, mixed + early calls, lazy, strong + early) with no stuck, idle, broken or unending waves', () => {
  // deep probe (tools/soak.ts): the sim's probe (bad numbers, over-max health, a unit stuck 6 s with nothing holding
  // it, unending waves, units ending twice or vanishing) plus: no tower idle 8 s with a reachable enemy in its reach,
  // no damage to a lane a tower cannot reach or from a sold tower, supplies / gate / kills match each step's events
  const problems: string[] = [];
  let secs = 0, frame8 = 0;
  const plans: BotOptions[] = [{}, { early: true }, { style: 'lazy' }, { style: 'strong', early: true }];
  for (const m of MAP_LIST) for (const opt of plans) { const r = deepProbeBattle(m, storyCfg(m.id), opt); problems.push(...r.problems); secs += r.seconds; frame8 = Math.max(frame8, r.maxFrame8); }
  eq(problems.slice(0, 8), [], 'probe findings');
  ok(frame8 < 300, `events in one UI frame (8 steps) stay well under the sim's 400-event queue (worst ${frame8})`);
  note(`deep probe: ${MAP_LIST.length * plans.length} battles, ${Math.round(secs)} game seconds watched; worst UI frame ${frame8} events`);
  // the deep probe notices a tower that will not fire, and damage to a lane a tower cannot reach
  const c = bare('reed_creek');
  const sl = c.place('sling', bestSpot(c, 'sling'))!;
  c.startWave();
  const w = watch(c);
  (c as any).spawn({ role: 'runner', r: sl.rr, hp: 1e6, form: false, w: 0 }, sl.rs);
  c.st.enemies.forEach((x) => { x.spd = 0; x.s = sl.rs; x.x = sl.rx; x.y = sl.ry; });
  for (let i = 0; i < 30 * 10; i++) { sl.cd = 99; watchStep(w); }
  ok(w.problems.some((x) => x.includes('idle')), 'a tower that never fires at a unit in its reach is reported: ' + w.problems.slice(0, 2));
  const target = c.st.enemies[0]; target.lane = 'water';
  (c as any).hurt(target, 5, sl);
  ok(w.problems.some((x) => x.includes('cannot reach')), 'a hit on a lane the tower cannot reach is reported');
  // the probe does notice a frozen unit, and the sim writes it off as a leak after STUCK_LEAK seconds
  const b = bare('reed_creek');
  b.startWave(); b.step();
  const e = b.st.enemies[0]; e.spd = 0;
  const p = makeProbe(b);
  let leakAt = -1;
  while (b.st.phase === 'wave' && b.st.waveT < STUCK_LEAK + 5) { probeStep(p); if (leakAt < 0 && !b.st.enemies.includes(e)) leakAt = b.st.waveT; }
  ok(p.problems.some((x) => x.includes('stuck')), 'probe reports the frozen unit');
  ok(leakAt > STUCK_LEAK - 1 && leakAt < STUCK_LEAK + 1 && b.st.stats.leaks.length === 1, `frozen unit leaks after ${STUCK_LEAK} s (at ${leakAt.toFixed(1)} s)`);
});

// ═════════════════════════════════════════════════════════════════════════════
// TD brief 10: tower x role matrix, random-action soak, Valley fuzz (tools/soak.ts)
// ═════════════════════════════════════════════════════════════════════════════
test('matrix: every combat tower damages every enemy role on every lane it can reach, books it on itself, is paid each kill once, and never touches a lane it cannot reach', () => {
  const r = towerMatrix();
  eq(r.problems.slice(0, 8), [], 'matrix findings');
  eq(r.skipped, [], 'every tower and lane found a road to test on');
  eq(r.misses.slice().sort(), ['crewhouse/scout', 'flag/scout', 'gatehouse/scout', 'pikesquare/scout', 'radio/scout', 'shieldring/scout', 'shieldwall/scout'], 'the one designed gap: crews let scouts slip past (chains catch them)');
  const combat = TOWERS.filter((d) => d.kind !== 'support' && (statsOf(d.id, 0, -1).dmg || 0) > 0);
  eq(r.cells, combat.reduce((a, d) => a + d.hits.length * 6, 0), 'cells = combat towers x 6 roles x reachable lanes');
  ok(r.blind >= 40, `lanes a tower cannot reach were checked (${r.blind})`);
  note(`matrix: ${combat.length} combat towers, ${r.cells} tower x role x lane cells, ${r.blind} blind-lane checks, ${r.runs} runs`);
});

test('soak: 3 x 1,300 game seconds of random builds, upgrades, switches, sales, undos, early calls, speed and frame changes, retries and save-resume never throw or corrupt a battle; a 1x replay of each ends identically', () => {
  let secs = 0, battles = 0, resumes = 0, replays = 0, frames = 0;
  const done: Record<string, number> = {}, problems: string[] = [];
  for (const seed of [1, 2, 3]) {
    const r = soak(seed, 1300);
    problems.push(...r.problems); secs += r.seconds; battles += r.battles; resumes += r.resumes; replays += r.replays; frames += r.frames;
    for (const [k, n] of Object.entries(r.done)) done[k] = (done[k] || 0) + n;
  }
  eq(problems.slice(0, 6), [], 'soak findings');
  ok(secs >= 3 * 1300 - 1, `game seconds ${secs.toFixed(0)}`);
  for (const k of ['place', 'up', 'switch', 'sell', 'undo', 'early', 'retry', 'start', 'bot', 'prio', 'project']) ok((done[k] || 0) > 0, `the soak really did "${k}"`);
  ok(resumes >= 20 && replays === battles, `save-resumes ${resumes}, replays ${replays} of ${battles}`);
  note(`soak: ${battles} battles, ${Math.round(secs)} game s in ${frames} frames, ${resumes} save-resumes, ${done.retry} retries, ${done.early} early calls, ${done.sell} sales; each battle replayed identically one step at a time at 1x`);
});

test('soak: random play limited to the Norse Age, Renaissance and Jazz Age (story, replay, their tower tests and previews) never throws or corrupts a battle and replays identically', () => {
  const r = soak(4, 1800, INSERTED_ERAS);
  eq(r.problems.slice(0, 6), [], 'soak findings in the inserted eras');
  const eras = new Set(Object.keys(r.maps).map((id) => MAP_ERA[id]));
  for (const e of INSERTED_ERAS) ok(eras.has(e), `the soak played ${e} maps (${Object.keys(r.maps).join(', ')})`);
  ok(Object.keys(r.maps).every((id) => INSERTED_ERAS.includes(MAP_ERA[id])), 'only inserted-era maps were picked');
  ok(r.replays === r.battles && r.battles >= 6, `replays ${r.replays} of ${r.battles} battles`);
  note(`inserted-era soak: ${r.battles} battles on ${Object.keys(r.maps).length} maps, ${Math.round(r.seconds)} game s, ${r.resumes} save-resumes`);
});
test('runs: a three-map run in each inserted era is won by the test bot leg by leg, with a boost after each leg, and pays its chest once', () => {
  for (const e of INSERTED_ERAS) {
    const s = S.newSave();
    for (const x of ERA_ORDER) { clearEra(s, x); if (x === e) break; }
    const m = ERAS[e].maps;
    const run = S.startRun(s, e, [m[1], m[3]])!;
    ok(!!run, `${e}: run starts after its finale`);
    eq(run.maps, [m[1], m[3], m[4]], `${e}: the finale is the third leg`);
    const chests = s.chests[e].unopened;
    for (let leg = 0; leg < 3; leg++) {
      const id = s.run!.maps[leg];
      const r = botPlay(MAPS[id], { mapId: id, mode: 'run', seed: 7 + leg, roster: eraRoster(e), boons: [...s.run!.boons], leg }, { project: leg % 2 });
      ok(r.won, `${e}: run leg ${leg + 1} (${id}) won by the mixed bot with boosts ${s.run!.boons.join('/') || 'none'}`);
      S.advanceRun(s, { map: id, mode: 'run', won: true, health: r.health, healthMax: r.healthMax, project: leg % 2, supplies: 0, stats: { ...cleanStats() } }, S.seededRandom(leg + 1), clock++);
      if (leg < 2) { ok(s.run!.offer.length === 3, `${e}: three boosts offered after leg ${leg + 1}`); s.run!.boons.push(s.run!.offer[0]); s.run!.offer = []; }
    }
    eq([s.run, s.runs[e].done, s.chests[e].unopened], [null, true, chests + 1], `${e}: run recorded with one chest`);
  }
});
test('balance: in the inserted eras a lazy build (cheapest damage tower, never upgraded) loses most runs on almost every map, and every finale', () => {
  const PLAYERS = [{ seed: 7, vary: 0 }, { seed: 11, vary: 1 }, { seed: 23, vary: 2 }];
  const majority: string[] = [], finaleWins: string[] = [];
  for (const e of INSERTED_ERAS) for (const id of ERAS[e].maps) {
    const wins = PLAYERS.filter((pl) => botPlay(MAPS[id], storyCfg(id, pl.seed), { style: 'lazy', project: 0, vary: pl.vary }).won).length;
    if (wins * 2 > PLAYERS.length) majority.push(`${id} ${wins}/3`);
    if (id === ERAS[e].maps[4] && wins) finaleWins.push(`${id} ${wins}/3`);
  }
  ok(majority.length <= 1, `lazy wins most runs on at most one of the 15 inserted-era maps (${majority.join(', ') || 'none'})`);
  eq(finaleWins, [], 'lazy wins no inserted-era finale');
  note(`inserted eras, lazy majority wins: ${majority.join(', ') || 'none'}`);
});
test('balance: each inserted era sits between its neighbours in toughness, income and price steps', () => {
  for (const e of INSERTED_ERAS) {
    const i = ERA_ORDER.indexOf(e), a = ERA_ORDER[i - 1], b = ERA_ORDER[i + 1];
    const between = (x: number, lo: number, hi: number, what: string) => ok(x > lo && x < hi, `${e} ${what} ${x} lies between ${a} ${lo} and ${b} ${hi}`);
    between(ERA_HP[e], ERA_HP[a], ERA_HP[b], 'enemy toughness');
    between(ERA_ECON[e].start, ERA_ECON[a].start, ERA_ECON[b].start, 'starting supplies');
    between(ERA_ECON[e].grant, ERA_ECON[a].grant, ERA_ECON[b].grant, 'wave grant');
    between(ERA_STEP[e], ERA_STEP[a], ERA_STEP[b], 'price step');
    const cost = (x: EraId) => ERAS[x].towers.reduce((n, id) => n + TOWER[id].cost, 0) / 4;
    ok(cost(e) >= cost(a) * 0.85 && cost(e) <= cost(b) * 1.15, `${e} average tower price ${cost(e)} fits between ${a} ${cost(a)} and ${b} ${cost(b)}`);
  }
});
test('valley: random use over many days (clock sometimes set back) keeps every Harvest, plot, basket, task and perk rule', () => {
  for (const seed of [1, 2, 3, 4]) {
    const r = valleyFuzz(seed, 3000);
    eq(r.problems.slice(0, 6), [], 'seed ' + seed);
    ok((r.done.build || 0) > 100 && (r.done.battle || 0) > 100 && (r.done.basket || 0) > 50, 'it built, banked battles and claimed baskets');
  }
});

test('selling: a tower built or improved during a wave has fought and sells for 75%; purchases in the planning break refund in full', () => {
  const b = easy('reed_creek', { start: 3000, noProject: true });
  const old = b.place('sling', bestSpot(b, 'sling'))!;
  b.startWave(); for (let i = 0; i < 45; i++) b.step();
  eq(b.st.phase, 'wave', 'mid-wave');
  const mid = b.place('lookout', bestSpot(b, 'lookout'))!;
  ok(mid && !mid.fresh, 'built during the wave (not fresh)');
  eq(b.sellValue(mid), Math.floor(mid.spent * 0.75), 'built mid-wave: 75% during the wave');
  ok(b.upgrade(old.id), 'improve during the wave');
  eq(b.sellValue(old), Math.floor(old.spent * 0.75), 'an upgrade bought mid-wave: 75% of everything');
  b.runWave(600); eq(b.st.phase, 'plan', 'wave over');
  eq([b.sellValue(mid), b.sellValue(old)], [Math.floor(mid.spent * 0.75), Math.floor(old.spent * 0.75)], 'still 75% in the next break');
  const fresh = b.place('sling', bestSpot(b, 'sling'))!;
  ok(b.upgrade(fresh.id), 'improve a new tower');
  eq(b.sellValue(fresh), fresh.spent, 'bought in this break: full refund');
  ok(b.upgrade(mid.id), 'improve an older tower in the break');
  eq(b.sellValue(mid), Math.floor((mid.spent - TOWER.lookout.upCost) * 0.75) + TOWER.lookout.upCost, 'older part 75%, this break\'s upgrade in full');
  const sup = b.st.supplies, v = b.sellValue(mid);
  ok(b.sell(mid.id), 'sell'); eq(b.st.supplies - sup, v, 'pays what the button shows');
});

test('projects: swapping away from new build spots refunds what stood there like an undo; Undo keeps working', () => {
  const m = MAP_LIST.find((x) => x.projects && x.projects.some((p) => p.type === 'sites'))!;
  const i = m.projects!.findIndex((p) => p.type === 'sites');
  const b = easy(m.id, { start: 5000 });
  while (!b.projectReady() && b.st.phase === 'plan') playWave(b);
  ok(b.projectReady(), m.id + ' project offered');
  b.chooseProject(i);
  const def = ERAS[m.era].towers[0];
  const other = b.place(def, bestSpot(b, def, m.projects![i].sites))!;
  const before = [b.st.supplies, b.st.stats.spent];
  const t = b.place(def, m.projects![i].sites![0])!;
  ok(t && b.upgrade(t.id), 'build and improve on a new spot');
  b.chooseProject(1 - i);
  eq([b.st.supplies, b.st.stats.spent, !!b.tower(t.id)], [...before, false], 'refunded in full and the spending total restored');
  ok(b.st.purchases.every((p) => b.tower(p.tower)), 'no purchases left over for the removed tower');
  ok(b.undo() && !b.tower(other.id), 'Undo still takes back the last real purchase');
});

test('save: v4 -> v5 inserts the Norse Age, Renaissance and Jazz Age without locking anything a player had', () => {
  const OLD: EraId[] = ['stone', 'bronze', 'ancient', 'middle', 'sail', 'steam', 'modern', 'future'];
  /** A v4 save (before the inserted eras) that cleared the old eras up to and including `upTo`. */
  const v4 = (upTo: EraId | '', extra: string[] = []) => {
    const s = S.newSave();
    s.eraPass = OLD.slice(1); // stand-in for the v4 unlock chain while the fixture is built
    for (const e of OLD) { if (!upTo) break; clearEra(s, e); if (e === upTo) break; }
    for (const id of extra) win(s, id);
    const reachedOld = upTo ? OLD.slice(0, OLD.indexOf(upTo) + 2) : ['stone'];
    s.eraPass = []; S.openChest(s, 'stone', S.seededRandom(3), undefined, noSave);
    s.towers = s.towers.filter((id) => reachedOld.includes(TOWER[id].era)); // a v4 player never had inserted-era towers
    const raw: any = JSON.parse(JSON.stringify(s)); raw.v = 4; delete raw.eraPass; delete raw.newEras;
    return { s, raw };
  };
  eq(ERA_ORDER.filter((e) => !INSERTED_ERAS.includes(e)), OLD, 'the old eras keep their order around the inserted ones');
  OLD.forEach((e, i) => eq(ERA_STEP[e], i, `${e} keeps its old price step (Valley plot prices unchanged)`));
  const cases: [EraId, EraId[], string][] = [['middle', ['norse', 'renaissance'], 'sail'], ['steam', ['norse', 'renaissance', 'jazz'], 'modern'], ['future', ['norse', 'renaissance', 'jazz'], 'norse']];
  for (const [upTo, fresh, nextEra] of cases) {
    const { s, raw } = v4(upTo);
    const m = S.migrate(raw);
    eq(m.v, S.SAVE_VERSION, `cleared ${upTo}: current version`);
    eq([m.maps, m.chests, m.payouts, m.proofs], [s.maps, s.chests, s.payouts, s.proofs], `cleared ${upTo}: maps, chests and proofs kept`);
    ok(s.towers.every((id) => m.towers.includes(id)), `cleared ${upTo}: every tower kept`);
    const reached = OLD.slice(0, OLD.indexOf(upTo) + 2);
    for (const e of reached) ok(S.eraOpen(m, e), `cleared ${upTo}: ${e} still open`);
    for (const id of Object.keys(s.maps)) if (s.maps[id].wins > 0) ok(S.mapOpen(m, id), `cleared ${upTo}: won map ${id} still open`);
    eq(m.newEras, fresh, `cleared ${upTo}: inserted eras behind the player are new`);
    for (const e of fresh) { ok(S.eraOpen(m, e) && S.eraIsNew(m, e) && V.eraUnlocked(m, e), `cleared ${upTo}: ${e} playable at once and shown as new`); ok(V.plotOpen(m, e, 'homes'), `${e} Valley plots open`); }
    for (const e of INSERTED_ERAS.filter((x) => !fresh.includes(x))) ok(!S.eraOpen(m, e), `cleared ${upTo}: ${e} not yet reached`);
    eq(ERAS[MAP_ERA[S.nextStoryMap(m)]].id, nextEra, `cleared ${upTo}: the story continues in ${nextEra}`);
    eq(JSON.stringify(S.migrate(JSON.parse(JSON.stringify(m)))), JSON.stringify(m), `cleared ${upTo}: migrating again changes nothing`);
    S.grantUnlocks(m);
    for (const e of fresh) ok(m.towers.includes(ERAS[e].towers[0]) && m.towers.includes(ERAS[e].towers[1]), `${e} first two towers granted`);
    S.markEraSeen(m, fresh[0]); ok(!S.eraIsNew(m, fresh[0]) && S.eraOpen(m, fresh[0]), 'looking at a new era drops its marker, it stays open');
    for (const e of fresh) S.markEraSeen(m, e);
    eq(ERAS[MAP_ERA[S.nextStoryMap(m)]].id, nextEra, `cleared ${upTo}: looking at the new eras does not move Play off the player's own campaign`);
  }
  {
    // part-way through the Middle Ages (Norse new behind the player): looking at Norse keeps Play on the Middle Ages
    const { raw: r2 } = v4('ancient', [ERAS.middle.maps[0]]);
    const p = S.migrate(r2); const before = S.nextStoryMap(p);
    eq(MAP_ERA[before], 'middle', 'part-Middle: Play stays in the Middle Ages');
    S.markEraSeen(p, 'norse'); eq(S.nextStoryMap(p), before, 'part-Middle: looking at the Norse Age does not change Play');
  }
  // a player in the middle of the Ancient era goes through the new eras in order, like a new player
  const { raw } = v4('bronze', [ERAS.ancient.maps[0]]);
  const m = S.migrate(raw);
  eq([m.newEras, S.eraOpen(m, 'ancient'), S.eraOpen(m, 'norse'), S.eraOpen(m, 'middle')], [[], true, false, false], 'mid-Ancient: Norse and Middle wait');
  clearEra(m, 'ancient');
  eq([S.eraOpen(m, 'norse'), S.eraOpen(m, 'middle'), S.eraIsNew(m, 'norse'), S.nextStoryMap(m)], [true, false, false, ERAS.norse.maps[0]], 'clearing Ancient opens the Norse Age next');
  clearEra(m, 'norse'); ok(S.eraOpen(m, 'middle') && !S.eraOpen(m, 'renaissance'), 'the Norse finale opens the Middle Ages');
  // a brand-new player: chronological, nothing new
  const n = S.newSave(); for (const e of ['stone', 'bronze', 'ancient', 'norse', 'middle'] as EraId[]) { ok(S.eraOpen(n, e), `${e} reached in order`); clearEra(n, e); }
  ok(S.eraOpen(n, 'renaissance') && !S.eraOpen(n, 'sail') && n.newEras.length === 0, 'new players meet the Renaissance before the Age of Sail');
  const run = S.startRun(n, 'norse', [ERAS.norse.maps[0], ERAS.norse.maps[1]]);
  eq(run && run.maps, [ERAS.norse.maps[0], ERAS.norse.maps[1], 'dragon_raid'], 'three-map runs include the inserted eras');
  n.run = null;
  // damaged fields are repaired
  const bad: any = JSON.parse(JSON.stringify(n)); bad.eraPass = ['mars', 'sail', 'stone']; bad.newEras = 'x';
  const fixed = S.migrate(bad); eq([fixed.eraPass, fixed.newEras], [['sail'], []], 'unknown and stone entries dropped');
});
test('rules: Jazz Age streetcars hold walkers at crossings on a fixed timetable; bosses and boats do not wait', () => {
  const m = MAPS.streetcar_line;
  ok(!!m.crossings && m.crossings.length === m.routes.length, 'one crossing per road');
  const run = () => {
    const b = easy('streetcar_line');
    let waited = 0, moved = 0;
    for (let w = 0; w < 3 && b.st.phase === 'plan'; w++) {
      ok(b.startWave(), 'wave starts');
      for (let i = 0; i < 30 * 120 && (b.st.phase as string) === 'wave'; i++) {
        const before = b.st.enemies.map((e) => ({ e, s: e.s, w: b.crossWait(e) }));
        for (const x of before) if (x.w > 0) ok(x.w <= 3 + 1e-6 && x.e.role !== 'boss' && x.e.lane === 'land', 'only land units wait, at most the car time');
        b.step(); b.events.length = 0;
        for (const x of before) if (x.w > 0.1 && x.e.hp > 0 && b.st.enemies.includes(x.e)) { waited++; if (x.e.s > x.s + 1e-9) moved++; }
      }
    }
    return { waited, moved, st: lite(b.st) };
  };
  const a = run(), c = run();
  ok(a.waited > 0, 'walkers waited at a crossing');
  eq(a.moved, 0, 'a waiting walker does not move forward');
  eq(a.st, c.st, 'deterministic');
  const boss = { role: 'boss', lane: 'land', s: 0, r: 0 } as unknown as Enemy;
  eq(easy('air_show').crossWait(boss), 0, 'bosses never wait');
  eq(easy('river_camp').crossWait({ role: 'grunt', lane: 'land', s: 0, r: 0 } as unknown as Enemy), 0, 'maps without crossings never wait');
});
test('rules: Beacon fire arrows set targets alight; Renaissance festival nights pack every third wave from wave 6', () => {
  const b = easy('birch_shore', { roster: ['beacon'], hpMul: 1 });
  const bt = b.place('beacon', bestSpot(b, 'beacon'), true)!;
  ok(!!bt, 'beacon placed');
  ok(b.startWave(), 'wave starts');
  let lit = false;
  for (let i = 0; i < 30 * 90 && b.st.phase === 'wave' && !lit; i++) { b.step(); b.events.length = 0; lit = b.st.enemies.some((e) => e.burnBy === bt.id && e.burnT > 0); }
  ok(lit, 'a target burns from a beacon hit');
  const plain = MAPS.lemon_grove;
  for (let i = 0; i < plain.waves.length; i++) {
    const packed = i >= 5 && (i - 5) % 3 === 0;
    eq(plain.waves[i].note === 'line.festival', packed, `wave ${i + 1} festival note`);
  }
  for (const id of [...ERAS.norse.maps, ...ERAS.renaissance.maps, ...ERAS.jazz.maps]) {
    const mm = MAPS[id];
    ok(!!mm.rule && t(`rule.${mm.rule}`) !== `rule.${mm.rule}`, `${id}: rule ${mm.rule} has briefing text`);
    if (id === ERAS[mm.era].maps[4]) ok(mm.waves[mm.waves.length - 1].groups.some((g) => g.role === 'boss'), `${id}: finale boss`);
  }
  for (const e of INSERTED_ERAS) ok(!!TOWER[ERAS[e].support].support, `${e} support building reuses a support type`);
});
test('save: v1, v2 and v3 saves all reach the current version with an empty valley; migrating twice changes nothing; a saved battle resumes only while its spots fit', () => {
  const v1 = { cleared: ['river_camp', 'reed_creek'], towers: ['sling', 'lookout', 'thorns'], chests: { stone: 2 }, settings: { music: 0.3 }, era: 'stone' };
  const v2 = { v: 2, era: 'stone', towers: ['sling', 'lookout', 'thorns'], maps: { river_camp: { wins: 1, stars: [true, false, false], projects: [], show: 0 } }, chests: { stone: { unopened: 1, opened: 0, owned: [] } }, battle: { old: 1 } };
  const s3 = S.newSave(); clearEra(s3, 'stone');
  const v3: any = JSON.parse(JSON.stringify(s3)); v3.v = 3; delete v3.valley;
  for (const [name, raw] of [['v1', v1], ['v2', v2], ['v3', v3]] as const) {
    const a = S.migrate(JSON.parse(JSON.stringify(raw)));
    eq([a.v, a.valley], [S.SAVE_VERSION, V.emptyValley()], name + ' reaches the current version with an empty valley');
    eq(JSON.stringify(S.migrate(JSON.parse(JSON.stringify(a)))), JSON.stringify(a), name + ' migrating again changes nothing');
    ok(S.cleared(a, 'river_camp') && a.towers.includes('thorns'), name + ' progress kept');
  }
  // a v3 save holding a battle interrupted mid-wave in the old (state v1) format
  const id = 'orchard_path';
  const x = new Battle(MAPS[id], storyCfg(id));
  for (let w = 0; w < 2; w++) { botPlan(x); playWave(x); }
  botPlan(x); x.startWave();
  for (let i = 0; i < 200 && x.st.phase === 'wave'; i++) x.step();
  const old: any = JSON.parse(JSON.stringify(x.st));
  old.v = 1; delete old.open; delete old.dmg; delete old.seen;
  for (const e of old.enemies) { delete e.stunImm; delete e.pushAcc; delete e.burnBy; delete e.prog; delete e.still; }
  for (const sp of old.spawns) delete sp.w;
  v3.battle = { cfg: old.cfg, st: old, snapshot: x.snapshot, mid: null };
  const m = S.migrate(JSON.parse(JSON.stringify(v3)));
  const sb = m.battle as { cfg: BattleConfig; st: any; snapshot: string };
  ok(sb && sb.st.v === 1, 'the v3 -> v4 step keeps an interrupted battle');
  // the app's resume rule (app.ts resumeBattle): state v1 or v2 whose spots still fit the map
  ok((sb.st.v === 1 || sb.st.v === 2) && savedSitesFit(MAPS[id], sb.st), 'it fits the map, so it resumes');
  const y = new Battle(MAPS[id], sb.cfg, JSON.parse(JSON.stringify(sb.st))); y.snapshot = sb.snapshot;
  const w = watch(y); w.exactMeter = false; // kills made before the save are not on the (newer) damage meter
  while (y.st.phase === 'wave') watchStep(w);
  eq(w.problems, [], 'the resumed wave plays on cleanly'); eq(y.st.phase, 'plan', 'and ends');
  ok(y.retryWave() && y.st.wave === 2, 'the wave-start copy still works after resuming');
  const moved = JSON.parse(JSON.stringify(sb.st)); moved.towers[0].x += 30;
  const gone = JSON.parse(JSON.stringify(sb.st)); gone.sitesOpen.push('s99');
  ok(!savedSitesFit(MAPS[id], moved) && !savedSitesFit(MAPS[id], gone), 'a battle whose spots moved or vanished is dropped instead');
});

test('save: a battle that ends (lost or won) is never kept for Resume, even when the save holds the live state', () => {
  const id = 'reed_creek', s = S.newSave(); win(s, 'river_camp');
  const b = new Battle(MAPS[id], { ...storyCfg(id), health: 1 });
  b.startWave();
  // app.stash() keeps a reference to the live state, not a copy
  s.battle = { cfg: b.st.cfg, st: b.st, snapshot: b.snapshot, mid: b.midSnapshot };
  S.persist(s); ok(S.loadSave().battle !== null, 'a battle in a wave is kept'); // no localStorage here: the session copy is used
  for (let i = 0; i < 30 * 300 && b.st.phase === 'wave'; i++) b.step();
  eq(b.st.phase, 'lost', 'with no towers and 1 gate health the battle is lost');
  S.persist(s);
  ok(s.battle === null && S.loadSave().battle === null, 'the lost battle is dropped from the save, so Home offers no frozen Resume');
  ok(b.retryWave() && b.st.phase === 'plan', 'Retry Wave on the loss sheet still works on the live battle');
  const lostRaw: any = JSON.parse(JSON.stringify(s)); lostRaw.battle = { cfg: b.st.cfg, st: { ...JSON.parse(JSON.stringify(b.st)), phase: 'lost' }, snapshot: b.snapshot, mid: null };
  eq(S.migrate(lostRaw).battle, null, 'a lost battle already on a device is dropped on load');
  lostRaw.battle.st.phase = 'won';
  eq(S.migrate(lostRaw).battle, null, 'and so is a won one');
  lostRaw.battle.st.phase = 'plan';
  ok(S.migrate(lostRaw).battle !== null && S.resumable(S.migrate(lostRaw).battle), 'a battle in planning is kept');
});

test('waves: no early call in previews or past the last wave; challenges pay no early bonus', () => {
  const pc = previewConfig('sling', 1), pv = new Battle(MAPS[pc.mapId], pc);
  pv.startWave();
  for (let i = 0; i < 30 * 20 && pv.st.phase === 'wave'; i++) { ok(!pv.canCallEarly() && !pv.callEarly(), 'previews keep their own pace'); pv.step(); }
  const tc = testConfig('sling', 1), tb = new Battle(MAPS[tc.mapId], { ...tc, health: 999 });
  tb.startWave();
  let n = 0;
  while (!tb.canCallEarly() && n++ < 30 * 60 && tb.st.phase === 'wave') tb.step();
  ok(tb.canCallEarly(), 'a tower test can call early');
  const s0 = tb.st.supplies;
  eq(tb.earlyBonus(), 0, 'no bonus where waves pay no grant'); ok(tb.callEarly(), 'call'); eq(tb.st.supplies, s0, 'nothing paid');
  const e = easy('reed_creek', { noProject: true, hpMul: 1 });
  while (e.st.wave < e.totalWaves - 1) { e.startWave(); e.runWave(600); }
  e.startWave();
  for (let i = 0; i < 30 * 30 && e.st.phase === 'wave'; i++) { ok(!e.canCallEarly(), 'nothing to call during the last wave'); e.step(); }
});

test('forecast: badges for armored, fast, boss and boat groups; a newRole event marks each first sighting', () => {
  const seen = new Set<string>();
  for (const m of MAP_LIST) for (let i = 0; i < m.waves.length; i++) for (const f of new Battle(m, storyCfg(m.id)).forecast(i)) {
    for (const bd of f.badges) seen.add(bd);
    eq(f.badges.includes('armored'), roleArmor(f.role) > 0, `${m.id} ${f.role} armored badge`);
    eq(f.badges.includes('boss'), f.role === 'boss', `${m.id} boss badge`);
    eq(f.badges.includes('fast'), f.role === 'scout', `${m.id} ${f.role} fast badge`);
  }
  eq(Array.from(seen).sort(), ['armored', 'boat', 'boss', 'fast'], 'all four badges appear somewhere');
  const id = 'castle_siege';
  const b = new Battle(MAPS[id], storyCfg(id));
  const firsts: string[] = [];
  const spawned = new Set<string>();
  while (b.st.phase !== 'won' && b.st.phase !== 'lost') {
    botPlan(b); b.startWave();
    while (b.st.phase === 'wave') { b.step(); for (const e of b.st.enemies) spawned.add(e.role); for (const ev of b.events) if (ev.type === 'newRole') firsts.push(ev.s!); b.events.length = 0; }
  }
  eq(firsts.length, new Set(firsts).size, 'each role announced once');
  eq(firsts.slice().sort(), Array.from(spawned).sort(), 'every role that appeared was announced');
  eq(b.st.seen.slice().sort(), Array.from(spawned).sort(), 'seen roles kept in the battle state');
});

test('upgrades: each basic and final upgrade is at least as supply-efficient as a second tower', () => {
  const short: string[] = [];
  for (const d of TOWERS) {
    if (d.kind === 'support') continue;
    const p0 = towerPower(d.id, 0, -1);
    if (towerPower(d.id, 1, -1) / p0 < 1 + d.upCost / d.cost - 1e-9) short.push(`${d.id} basic`);
    for (const br of [0, 1]) if (towerPower(d.id, 2, br) / p0 < (d.cost + d.upCost + d.finalCost) / d.cost - 1e-9) short.push(d.finals[br].id);
    // the basic upgrade is a felt jump in raw damage, and range does not shrink at any level
    const s0 = statsOf(d.id, 0, -1), s1 = statsOf(d.id, 1, -1);
    if (s0.dmg > 0 && s1.dmg / s0.dmg < 1.35 && d.kind !== 'zone') short.push(`${d.id} basic damage +${Math.round((s1.dmg / s0.dmg - 1) * 100)}%`);
    for (const br of [0, 1]) if (statsOf(d.id, 2, br).range < s1.range - 1e-9 && d.kind !== 'zone') short.push(`${d.finals[br].id} loses range`);
  }
  eq(short, [], 'upgrades below a second tower\'s value');
});

test('resume: a battle saved before these rules (state v1) loads and plays on', () => {
  const id = 'orchard_path';
  const a = new Battle(MAPS[id], storyCfg(id));
  for (let w = 0; w < 2; w++) { botPlan(a); playWave(a); }
  botPlan(a); a.startWave();
  for (let i = 0; i < 200 && a.st.phase === 'wave'; i++) a.step();
  const old: any = JSON.parse(JSON.stringify(a.st));
  old.v = 1; delete old.open; delete old.dmg; delete old.seen;
  for (const e of old.enemies) { delete e.stunImm; delete e.pushAcc; delete e.burnBy; delete e.prog; delete e.still; }
  for (const sp of old.spawns) delete sp.w;
  const b = new Battle(MAPS[id], old.cfg, old);
  eq([b.st.v, b.st.open.map((o) => o.w), typeof b.st.dmg], [2, [a.st.wave], 'object'], 'filled in');
  const p = makeProbe(b);
  while (b.st.phase === 'wave') probeStep(p);
  eq(p.problems, [], 'probe on the resumed wave');
  eq(b.st.phase, a.st.phase === 'wave' ? 'plan' : a.st.phase, 'the resumed wave ends');
  eq(normalizeState(JSON.parse(JSON.stringify(b.st))).v, 2, 'normalising twice is harmless');
});

// ═════════════════════════════════════════════════════════════════════════════
// Valley Builder: Harvest, plots and perks, daily basket and tasks (meta/valley.ts)
// ═════════════════════════════════════════════════════════════════════════════
const at = (day: string, hour = 12) => new Date(`${day}T${String(hour).padStart(2, '0')}:00:00`).getTime(); // local time
function battleOut(map: string, o: Partial<Outcome> = {}): Outcome {
  return { map, mode: 'story', won: true, health: 20, healthMax: 20, project: -1, supplies: 0, stats: { ...cleanStats(), kills: 0 }, ...o };
}
test('valley: a v3 save migrates with all progress kept and an empty valley; the current version round trips', () => {
  const s3 = S.newSave(); clearEra(s3, 'stone'); win(s3, 'clay_dock'); S.openChest(s3, 'stone', S.seededRandom(2), undefined, noSave);
  const old: any = JSON.parse(JSON.stringify(s3)); old.v = 3; delete old.valley;
  const m = S.migrate(old);
  eq(m.v, 5, 'version 5'); eq(S.SAVE_VERSION, 5, 'current version');
  eq([m.maps, m.towers, m.chests, m.payouts, m.proofs, m.era], [s3.maps, s3.towers, s3.chests, s3.payouts, s3.proofs, s3.era], 'v3 progress kept');
  eq(m.valley, V.emptyValley(), 'valley starts empty');
  // a v4 save with builder data is unchanged by migrate
  const s4 = S.newSave(); V.earn(s4, 500); V.buildPlot(s4, 'stone', 'homes', '2026-03-02'); V.claimBasket(s4, '2026-03-02');
  eq(JSON.stringify(S.migrate(JSON.parse(JSON.stringify(s4)))), JSON.stringify(s4), 'current version round trip');
  // damaged builder data is repaired without touching the rest
  const bad: any = JSON.parse(JSON.stringify(s4)); bad.valley.harvest = -50; bad.valley.plots = { 'stone:homes': 9, 'mars:homes': 2, 'stone:castle': 1 }; bad.valley.daily = 'x'; bad.valley.basket = null;
  const fixed = S.migrate(bad);
  eq([fixed.valley.harvest, fixed.valley.plots, fixed.valley.daily.tasks, fixed.valley.basket.last], [0, { 'stone:homes': 3 }, [], ''], 'damaged valley repaired');
  eq(S.migrate({ v: 3, maps: {} }).valley, V.emptyValley(), 'a v3 save without the field');
  ok(S.migrate({ v: 4, valley: 'oops' }).valley.harvest === 0, 'a broken valley field falls back to empty');
});
test('valley: Harvest pays once per battle; a loss keeps what it earned; first win of the day x1.5; replays pay less', () => {
  const s = S.newSave(), d1 = at('2026-03-02'), d2 = at('2026-03-03');
  // the money only changes through earn / spend
  eq([V.earn(s, 10.7), V.spend(s, 11), V.spend(s, 4), s.valley.harvest, s.valley.total], [10, false, true, 6, 10], 'earn and spend');
  V.spend(s, 6);
  // a loss first: 50 kills, 3 waves cleared -> 10 + 6 = 16, no win bonus, no first-win bonus
  const key = 'river_camp:story:77:0';
  S.applyOutcome(s, battleOut('river_camp', { won: false, health: 0, key, wavesDone: 3, stats: { ...cleanStats(), kills: 50 } }), d1);
  eq(s.valley.harvest, 16, 'a loss keeps what was earned so far');
  eq(S.cleared(s, 'river_camp'), false, 'no stars or clear on a loss');
  // Retry Wave, then a win of the same battle: worth (100 kills / 5) + 3 waves x 2 + win 20 x (0.6 + 0.2 x 3) = 20 + 6 + 24 = 50, x1.5 first win today = 75
  S.applyOutcome(s, battleOut('river_camp', { key, wavesDone: 3, stats: { ...cleanStats(), kills: 100 } }), d1 + 5);
  eq(s.valley.harvest, 75, 'the win pays only the difference: the battle pays 75 in total');
  eq(V.lastHarvest(), { kind: 'harvest', n: 59, first: true }, 'what the result sheet shows');
  S.applyOutcome(s, battleOut('river_camp', { key, wavesDone: 3, stats: { ...cleanStats(), kills: 100 } }), d1 + 6);
  eq(s.valley.harvest, 75, 'banking the same battle again pays nothing');
  // a second win on the same map and day: replay x0.6, no first-win bonus: 50 x 0.6 = 30
  S.applyOutcome(s, battleOut('river_camp', { mode: 'replay', key: 'river_camp:replay:5:0', wavesDone: 3, stats: { ...cleanStats(), kills: 100 } }), d1 + 7);
  eq(s.valley.harvest, 105, 'replay on the same day');
  // the next day the first win there pays x1.5 again: 50 x 0.6 x 1.5 = 45
  S.applyOutcome(s, battleOut('river_camp', { mode: 'replay', key: 'river_camp:replay:6:0', wavesDone: 3, stats: { ...cleanStats(), kills: 100 } }), d2);
  eq(s.valley.harvest, 150, 'first win of a new day');
  // stars scale the win bonus: 1 star (health lost, challenge missed) = 20 x 0.8 = 16, x1.5 first win
  const s2 = S.newSave();
  const missAll = { leaks: [{ cost: 1 }, { cost: 1 }, { cost: 1 }, { cost: 1 }], spent: 999, sold: 3, maxTowers: 99, dupKind: true, usedSupport: true, finals: 9, retries: 3, proofs: {}, kills: 0 };
  S.applyOutcome(s2, battleOut('reed_creek', { health: 5, key: 'a', supplies: 0, stats: missAll }), d1);
  eq(s2.valley.harvest, 24, 'one-star win');
  // challenges and runs pay (stars count as two); previews never pay
  const s3 = S.newSave();
  S.applyOutcome(s3, battleOut('reed_creek', { mode: 'test', testTower: 'sling', key: 't', wavesDone: 5, stats: { ...cleanStats(), kills: 25 } }), d1);
  eq(s3.valley.harvest, 5 + 10 + 20, 'tower test');
  S.applyOutcome(s3, battleOut('reed_creek', { mode: 'weekly', challengeId: 'w01', key: 'w', wavesDone: 5, stats: { ...cleanStats(), kills: 25 } }), d1);
  eq(s3.valley.harvest, 70, 'weekly');
  S.applyOutcome(s3, battleOut('reed_creek', { mode: 'preview', key: 'p', wavesDone: 5, stats: { ...cleanStats(), kills: 25 } }), d1);
  eq(s3.valley.harvest, 70, 'previews pay nothing');
  const s4 = S.newSave(); clearEra(s4, 'stone'); const h0 = s4.valley.harvest;
  ok(S.startRun(s4, 'stone', [ERAS.stone.maps[1], ERAS.stone.maps[3]]), 'run starts');
  S.applyOutcome(s4, battleOut(s4.run!.maps[0], { mode: 'run', key: 'r0', wavesDone: 5 }), d1);
  eq(s4.valley.harvest, h0, 'run legs are not banked by applyOutcome');
  S.advanceRun(s4, battleOut(s4.run!.maps[0], { mode: 'run', key: 'r0', wavesDone: 5 }), S.seededRandom(1), d1);
  eq(s4.valley.harvest, h0 + 10 + 20, 'run legs pay through advanceRun');
  S.advanceRun(s4, battleOut(s4.run!.maps[1], { mode: 'run', won: false, health: 0, key: 'r1', wavesDone: 2 }), S.seededRandom(1), d1);
  eq(s4.valley.harvest, h0 + 30 + 4, 'a lost run leg keeps its waves');
});
test('valley: plot costs rise per level, plots open with the story, three levels, perks capped', () => {
  for (const e of ERA_ORDER) for (const p of V.PLOTS) {
    const c = [1, 2, 3].map((l) => V.plotCost(e, p, l));
    ok(c[0] > 0 && c[0] < c[1] && c[1] < c[2] && c.every((x) => x % 5 === 0), `costs rise ${e}:${p} ${c}`);
    eq([V.plotCost(e, p, 0), V.plotCost(e, p, 4)], [0, 0], 'no level 0 or 4');
  }
  ok(V.plotCost('future', 'homes', 1) > V.plotCost('stone', 'homes', 1), 'later eras cost more');
  const s = S.newSave(), day = '2026-03-02';
  eq(V.PLOTS.map((p) => V.canBuild(s, 'stone', p)), ['cost', 'cost', 'locked', 'locked', 'locked', 'locked'], 'a new save: two plots open, nothing affordable');
  eq(V.canBuild(s, 'bronze', 'homes'), 'locked', 'later eras locked');
  eq(V.buildPlot(s, 'stone', 'homes', day), 0, 'cannot build without Harvest');
  V.earn(s, 10000);
  eq(V.buildPlot(s, 'stone', 'wall', day), 0, 'a locked plot cannot be built');
  const before = s.valley.harvest;
  eq([V.buildPlot(s, 'stone', 'homes', day), V.buildPlot(s, 'stone', 'homes', day), V.buildPlot(s, 'stone', 'homes', day), V.buildPlot(s, 'stone', 'homes', day)], [1, 2, 3, 0], 'three levels, then finished');
  eq(before - s.valley.harvest, V.plotCost('stone', 'homes', 1) + V.plotCost('stone', 'homes', 2) + V.plotCost('stone', 'homes', 3), 'each level paid once');
  eq(V.canBuild(s, 'stone', 'homes'), 'max', 'finished');
  win(s, 'river_camp'); eq(V.canBuild(s, 'stone', 'wall'), 'ok', 'the wall opens after River Camp');
  win(s, 'reed_creek'); win(s, 'stone_bend'); win(s, 'last_harvest');
  for (const p of V.PLOTS) while (V.buildPlot(s, 'stone', p, day)) { /* max it */ }
  const pk = V.eraPerks(s, 'stone');
  eq(pk, { ...V.PERK_CAP, fest: 1 }, 'a finished era gives exactly the capped perks');
  ok(pk.start + pk.grant <= pk.dmg + 0.08, 'income perks stay modest next to the damage perk');
  eq(V.eraPerks(s, 'bronze'), { start: 0, grant: 0, dmg: 0, health: 0, sells: 0, fest: 0 }, 'perks are per era');
  // the level-3 shrine moves the replay chest track an extra step every second replay win
  const c = s.chests.stone; c.unopened = 0; c.replay = 0;
  win(s, 'reed_creek'); win(s, 'reed_creek');
  eq(c.replay, 3 - 3, 'two replay wins with the shrine: 1 + 2 = 3 steps, which pays a chest');
});
test('valley: perks reach story and replay battles only; tests, weeklies, runs and previews stay perk-free', () => {
  const s = S.newSave(); clearEra(s, 'stone'); V.earn(s, 10000);
  for (const p of V.PLOTS) while (V.buildPlot(s, 'stone', p, '2026-03-02')) { /* max it */ }
  const base: BattleConfig = { mapId: 'reed_creek', mode: 'story', seed: 3, roster: eraRoster('stone') };
  const story = V.withPerks(s, base), replay = V.withPerks(s, { ...base, mode: 'replay' });
  eq(story.perks, { start: 0.08, grant: 0.05, dmg: 0.06, health: 3, sells: 3 }, 'story gets the era perks');
  eq(replay.perks, story.perks, 'replay too');
  for (const mode of ['test', 'weekly', 'run', 'preview'] as const) eq(V.withPerks(s, { ...base, mode, perks: story.perks }).perks, undefined, mode + ' never gets perks');
  eq(V.withPerks(s, { ...base, mapId: 'clay_dock' }).perks, undefined, 'another era has none');
  eq(V.withPerks(S.newSave(), base), base, 'nothing built: config unchanged');
  const m = MAPS.reed_creek;
  const plain = new Battle(m, base), perked = new Battle(m, story);
  eq([perked.st.supplies - plain.st.supplies, perked.st.health - plain.st.health, perked.st.freeSells, plain.st.freeSells, perked.dmgMul, plain.dmgMul],
    [Math.round((m.start * 0.08) / 5) * 5, 3, 3, undefined, 1.06, 1], 'start supplies, gate health, free sales, damage');
  // the sim ignores perks outside story / replay even if a config carries them
  for (const mode of ['test', 'weekly', 'run', 'preview'] as const) {
    const b = new Battle(m, { ...base, mode, perks: story.perks });
    eq([b.st.supplies, b.st.health, b.st.freeSells, b.dmgMul], [plain.st.supplies, plain.st.health, undefined, 1], mode + ' battle ignores perks');
  }
  // full-refund sales: the first two sales after their planning break refund in full, then 75%
  const e = easy('reed_creek', { perks: { sells: 2 } });
  const ids = freeSites(e).slice(0, 3).map((site) => e.place('sling', site)!.id);
  playWave(e);
  const t0 = e.tower(ids[0])!, full = t0.spent;
  eq([e.sellValue(t0), e.sell(ids[0]), e.sell(ids[1])], [full, true, true], 'two free sales');
  eq(e.sellValue(e.tower(ids[2])!), Math.floor(full * 0.75), 'then the usual 75%');
  // wave grant share and damage share
  const g0 = easy('reed_creek'), g1 = easy('reed_creek', { perks: { grant: 0.05 } });
  playWave(g0); playWave(g1);
  const grant = grantAfter(m, 0);
  eq(g1.st.supplies - g0.st.supplies, Math.round(grant * 0.05), 'wave grant share');
  const d0 = new Battle(m, { ...base, health: 9999, hpMul: 50 }), d1 = new Battle(m, { ...base, health: 9999, hpMul: 50, perks: { dmg: 0.06 } });
  for (const b of [d0, d1]) { b.place('sling', bestSpot(b, 'sling')); playWave(b); }
  const dealt = (b: Battle) => b.st.towers.reduce((a, t) => a + t.dealt, 0);
  ok(dealt(d1) > dealt(d0), `more damage with the forge perk (${dealt(d1).toFixed(0)} vs ${dealt(d0).toFixed(0)})`);
  // still deterministic with perks
  const r1 = new Battle(m, story), r2 = new Battle(m, story);
  botPlan(r1); botPlan(r2); playWave(r1); playWave(r2);
  eq(lite(r1.st), lite(r2.st), 'same config, same battle');
});
test('valley: the daily basket opens once per day; the streak grows to 7 and a missed day halves it', () => {
  const s = S.newSave();
  eq([V.basketReady(s, '2026-03-01'), V.claimBasket(s, '2026-03-01'), V.claimBasket(s, '2026-03-01'), V.basketReady(s, '2026-03-01')], [true, 20, 0, false], 'once per day');
  const got: number[] = [];
  for (let d = 2; d <= 9; d++) got.push(V.claimBasket(s, `2026-03-0${d}`.replace('-010', '-10')));
  eq(got, [25, 30, 35, 40, 45, 60, 60, 60], 'streak bonus up to day 7, then it stays');
  eq(s.valley.basket.streak, 7, 'streak 7');
  eq([V.claimBasket(s, '2026-03-12'), s.valley.basket.streak], [30, 3], 'a missed day halves the streak instead of wiping it');
  eq(V.claimBasket(s, '2026-03-11'), 0, 'an earlier date cannot be claimed again');
  eq([V.prevDay('2026-03-01'), V.prevDay('2026-01-01'), V.prevDay('2028-03-01')], ['2026-02-28', '2025-12-31', '2028-02-29'], 'calendar steps');
  eq(V.dayKey(at('2026-03-02', 23)), '2026-03-02', 'local calendar day');
});
test('valley: three daily tasks per date, the same for everyone on that date; they move with play and pay once', () => {
  const s = S.newSave(); clearEra(s, 'stone');
  const a = V.rollTasks(s, '2026-03-02'), b = V.rollTasks(JSON.parse(JSON.stringify(s)), '2026-03-02');
  eq(a, b, 'same date, same tasks'); eq(a.length, 3, 'three tasks'); eq(new Set(a.map((x) => x.id)).size, 3, 'all different');
  const days = Array.from({ length: 20 }, (_, i) => V.rollTasks(s, `2026-04-${String(i + 1).padStart(2, '0')}`).map((x) => x.id).join());
  ok(new Set(days).size > 10, 'tasks rotate between days');
  const fresh = S.newSave();
  for (let i = 1; i <= 28; i++) for (const tk of V.rollTasks(fresh, `2026-02-${String(i).padStart(2, '0')}`)) ok(!['final', 'stars3', 'early', 'chest', 'challenge'].includes(tk.id), 'a new player only gets tasks they can do: ' + tk.id);
  // play moves them: force a known set for the day
  const day = '2026-03-02', now = at(day);
  s.valley.daily = { date: day, tasks: ['kills', 'win', 'build'].map((id) => ({ id, goal: V.TASKS[id].goal, n: 0, reward: V.TASKS[id].reward, claimed: false })) };
  S.applyOutcome(s, battleOut('reed_creek', { mode: 'replay', won: false, health: 0, key: 'k1', wavesDone: 2, stats: { ...cleanStats(), kills: 70 } }), now);
  S.applyOutcome(s, battleOut('reed_creek', { mode: 'replay', key: 'k1', wavesDone: 9, stats: { ...cleanStats(), kills: 90 } }), now + 1);
  eq(s.valley.daily.tasks.map((x) => x.n), [90, 1, 0], 'kills counted once across loss and retry; the win counted');
  V.earn(s, 1000); V.buildPlot(s, 'stone', 'homes', day);
  eq(s.valley.daily.tasks.map((x) => x.n), [90, 1, 1], 'building moves the build task');
  const h = s.valley.harvest;
  eq([V.claimTask(s, day, 0), V.claimTask(s, day, 1), V.claimTask(s, day, 1), V.claimTask(s, day, 2)], [0, V.TASKS.win.reward, 0, V.TASKS.build.reward], 'finished tasks pay once; unfinished pay nothing');
  eq(s.valley.harvest - h, V.TASKS.win.reward + V.TASKS.build.reward, 'paid through earn');
  // a new day replaces the tasks
  const next = V.ensureDaily(s, '2026-03-03');
  eq([s.valley.daily.date, next.every((x) => x.n === 0 && !x.claimed)], ['2026-03-03', true], 'new day, new tasks');
  eq(V.builderNews(S.newSave(), day), 1, 'a new player sees the basket as news');
});

test('spots: 9 to 13 build spots per map (the lesson 7), on open ground, apart, and on screen clear of the HUD on every phone (the artifact phones included) in the view the game shows', () => {
  const names = HUD_SCREENS.map((x) => x.name);
  for (const n of ['844x342', '844x342i', '740x292', '667x260']) ok(names.includes(n), 'the audit covers the artifact phone ' + n);
  const bad: string[] = [];
  for (const m of MAP_LIST) {
    const n = m.sites.length;
    if (m.lesson ? n !== 7 : n < 9 || n > 13) bad.push(`${m.id}: ${n} spots`);
    const all = [...m.sites, ...m.projectSites], gate: [number, number] = [m.gate.x, m.gate.y];
    const views = HUD_SCREENS.map((x) => viewFor(m.cam, x, m.built, gate, all));
    for (const st of all) {
      const f = siteFaults(m.era, m.built, m.cam, gate, st.x, st.y, [], true, undefined, null);
      const hp = hudProblems(views, st.x, st.y);
      if (hudHard(hp)) f.push(hp.filter((p) => !p.screen.warn).map((p) => p.screen.name + ' ' + p.what).join(','));
      if (f.length) bad.push(`${m.id} ${st.id} ${f.join('+')}`);
    }
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) if (!siteGapOk(all[i], all[j])) bad.push(`${m.id} ${all[i].id}/${all[j].id} overlap`);
  }
  eq(bad, [], 'spot problems (tools/placement.ts has the full audit)');
});

// ── summary ──────────────────────────────────────────────────────────────────
console.log('');
for (const n of notes) console.log('NOTE  ' + n);
if (oneProjectOnly.length) console.log('NOTE  maps the bot wins with only one of the two projects: ' + oneProjectOnly.join('; '));
else console.log('NOTE  the bot wins every map with either project');
console.log(`\n${passed} passed, ${failures.length} failed  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
if (failures.length) { console.log('Failed: ' + failures.join(' | ')); process.exit(1); }
