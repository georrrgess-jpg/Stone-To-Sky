// Automated checks for Stone to Sky. Run with `npm test` (node tools/run.mjs tools/tests.ts).
// Everything here drives the same rules the game uses: the deterministic battle sim, the test bot
// and the save/progress functions. Bot wins are simulated balance checks, not human playtests.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { EraId, Role, Tier, WaveDef } from '../src/types';
import { ERA_ORDER, TIERS, TIER_WEIGHT } from '../src/types';
import { ENEMY, ERAS, ERA_ECON, ITEM, ITEMS, MAP_ERA, itemsOfEra } from '../src/data/eras';
import { MAPS, MAP_LIST, fullRiverCamp, grantAfter, validateMaps } from '../src/data/maps';
import type { BuiltMap } from '../src/data/maps';
import { TOWER, TOWERS, statsOf } from '../src/data/towers';
import { TESTS, WEEKLIES, testConfig, weeklyConfig, previewConfig } from '../src/data/challenges';
import { Battle } from '../src/sim/battle';
import type { BattleConfig, State } from '../src/sim/battle';
import { botPlan, botPlay } from '../src/sim/bot';
import * as S from '../src/meta/save';
import type { Outcome, Save } from '../src/meta/save';
import { ALL_UI_IDS, ERA_DECISION, ERA_LANDMARK, ERA_NAME, ITEM_TEXT, MAP_BUILDING, MAP_NAME, PROJECT_TEXT, ROLE_TEXT, TOWER_TEXT, t } from '../src/strings';

// ── tiny harness ─────────────────────────────────────────────────────────────
let passed = 0;
const failures: string[] = [];
const notes: string[] = [];
const t0 = Date.now();
function test(name: string, fn: () => void) {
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

test('definitions: 8 eras x 5 maps = 40 distinct layouts', () => {
  eq(ERA_ORDER.length, 8, 'eras');
  eq(MAP_LIST.length, 40, 'maps');
  for (const e of ERA_ORDER) { eq(ERAS[e].maps.length, 5, e + ' maps'); for (const id of ERAS[e].maps) ok(MAPS[id] && MAPS[id].era === e, `${id} belongs to ${e}`); }
  const roads = new Set(MAP_LIST.map((m) => JSON.stringify(m.routes.map((r) => r.pts)) + '|' + JSON.stringify(m.cam) + '|' + (m.rule || '')));
  const spots = new Set(MAP_LIST.map((m) => JSON.stringify(m.sites.map((x) => [x.x, x.y]))));
  eq(roads.size, 40, 'distinct road layouts');
  eq(spots.size, 40, 'distinct build-spot layouts');
  eq(new Set(MAP_LIST.map((m) => MAP_NAME[m.id])).size, 40, 'distinct map names');
  const slots = ['arrival', 'districtA', 'districtB', 'next', 'finale'];
  for (const e of ERA_ORDER) eq(ERAS[e].maps.map((id) => MAPS[id].slot), slots, e + ' slot order');
  for (const m of MAP_LIST) {
    if (m.lesson) { ok(!m.projects, 'the lesson has no project'); continue; }
    ok(m.projects && m.projects.length === 2 && m.projects[0].id !== m.projects[1].id, `${m.id} offers two different projects`);
    eq(m.projectAfter, Math.floor(m.waves.length / 2) - 1, `${m.id} project comes after the midpoint wave`);
  }
});

test('definitions: 32 towers, 64 final upgrades, 8 support buildings', () => {
  const combat = TOWERS.filter((d) => d.kind !== 'support'), sup = TOWERS.filter((d) => d.kind === 'support');
  eq(combat.length, 32, 'combat towers'); eq(sup.length, 8, 'support buildings');
  eq(new Set(TOWERS.map((d) => d.id)).size, 40, 'unique tower ids');
  const finals = combat.flatMap((d) => d.finals);
  eq(finals.length, 64, 'final upgrades');
  eq(new Set(finals.map((f) => f.id)).size, 64, 'unique final ids');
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

test('definitions: 96 finds, 12 per era in 5/4/2/1 tiers', () => {
  eq(ITEMS.length, 96, 'items'); eq(new Set(ITEMS.map((i) => i.id)).size, 96, 'unique item ids');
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
    eq(ITEM_TEXT[e][11][0], ERAS[e].legendary, e + ' legendary name');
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
    eq(wins, 32, 'shortest campaign');
    eq(S.nextStoryMap(s), '', 'campaign complete');
    // the skipped districts can still be played and pay their own chest, but grant no extra tower
    const r = win(s, ERAS.stone.maps[3 - district]);
    eq(chestsIn(r), 1, 'late district clear still pays a chest'); ok(!r.some((x) => x.kind === 'tower'), 'no tower is locked behind the other district');
    eq(s.towers.length, 40, 'all towers unlocked');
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
test('chapters: all 40 maps are winnable with the arrival roster (test bot)', () => {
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
});
test('chapters: the eight-wave River Camp replay is winnable with the four Stone Age defenses', () => {
  const m = fullRiverCamp();
  eq([m.waves.length, m.lesson, !!m.projects, m.start], [8, false, false, ERA_ECON.stone.start], 'full River Camp shape');
  const r = botPlay(m, { mapId: 'river_camp', mode: 'replay', seed: 7, roster: eraRoster('stone') });
  ok(r.won, 'bot wins full River Camp');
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

test('projects: every one of the 78 project options has its effect', () => {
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
        const run = (withProject: boolean) => {
          const x = new Battle(m, { mapId: m.id, mode: 'story', seed: 5, roster: eraRoster(m.era), waves, health: 50, noProject: true });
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
  eq(Object.values(seen).reduce((a, c) => a + c, 0), 78, 'project options');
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
  eq([b.payouts['clear:reed_creek'], b.proofs.sling_a, b.tests.sling, b.equipped['stone:trim'], b.created, b.era, b.settings.fast], [true, true, true, 'stone_5', 5, 'bronze', true], 'other progress kept');
  eq(b.battle, null, 'an old-format battle is dropped, progress untouched');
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
// 14. All 96 finds are attainable
// ═════════════════════════════════════════════════════════════════════════════
test('collection: every era pays exactly 12 chests from its 12 sources and opens into all 12 finds (96 total)', () => {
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
  eq([all.length, new Set(all).size], [96, 96], 'all 96 finds collected');
  eq(Object.keys(s.tests).length, 32, 'all 32 tower tests passed along the way');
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
test('challenges: all 32 tower tests are winnable (test bot) and pay once', () => {
  eq(TESTS.length, 32, 'tests'); eq(new Set(TESTS.map((x) => x.tower)).size, 32, 'one per tower');
  const lost: string[] = [], oneBranch: string[] = [];
  for (const tt of TESTS) {
    const cfg = testConfig(tt.tower, 7);
    eq([cfg.mode, cfg.testTower, cfg.noProject, cfg.noGrant, cfg.roster.includes(tt.tower), MAP_ERA[cfg.mapId]], ['test', tt.tower, true, true, true, tt.era], tt.id + ' setup');
    ok(cfg.start! >= TOWER[tt.tower].cost + TOWER[tt.tower].upCost + TOWER[tt.tower].finalCost, tt.id + ' budget covers the tower and both upgrades');
    const res = [0, 1].map((branch) => botPlay(MAPS[cfg.mapId], cfg, { branch }).won);
    if (!res.some(Boolean)) lost.push(tt.id);
    else if (res.includes(false)) oneBranch.push(`${tt.tower}:${'AB'[res.indexOf(true)]}`);
  }
  if (oneBranch.length) note(`tower tests the bot passes with only one of the two final upgrades (${oneBranch.length} of 32): ${oneBranch.join(' ')}`);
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
test('banners: each of the 64 final upgrades can prove its effect in a real battle', () => {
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

// ── summary ──────────────────────────────────────────────────────────────────
console.log('');
for (const n of notes) console.log('NOTE  ' + n);
if (oneProjectOnly.length) console.log('NOTE  maps the bot wins with only one of the two projects: ' + oneProjectOnly.join('; '));
else console.log('NOTE  the bot wins every map with either project');
console.log(`\n${passed} passed, ${failures.length} failed  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
if (failures.length) { console.log('Failed: ' + failures.join(' | ')); process.exit(1); }
