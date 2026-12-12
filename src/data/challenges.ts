// Tower tests (32), weekly challenges and their battle setups.
import type { EraId } from '../types';
import { ERA_ORDER } from '../types';
import { ERAS } from './eras';
import { TOWER } from './towers';
import { MAPS, testWaves } from './maps';
import type { BattleConfig } from '../sim/battle';
import { BALANCE } from '../gen/balance';

export interface TowerTest { id: string; tower: string; helper: string; map: string; budget: number; era: EraId }
const TEST_MAP_SLOT = [1, 2, 3, 0];
const TEST_MAP: Record<string, string> = { spotlight: 'ring_road' };
export const TESTS: TowerTest[] = [];
for (const era of ERA_ORDER) {
  const e = ERAS[era];
  e.towers.forEach((tower, k) => {
    const dealer = (id: string) => { const d = TOWER[id]; return !(d.kind === 'zone' || d.kind === 'block' || d.base.uses !== undefined || (d.kind === 'beam' && !d.base.ramp)); };
    const helper = e.towers.find((id) => id !== tower && dealer(id)) || e.towers[(k + 1) % 4];
    const d = TOWER[tower];
    TESTS.push({ id: `test_${tower}`, tower, helper, map: TEST_MAP[tower] || e.maps[TEST_MAP_SLOT[k]], era, budget: d.cost + d.upCost + d.finalCost + TOWER[helper].cost + TOWER[helper].upCost + 40 });
  });
}
export const TEST: Record<string, TowerTest> = Object.fromEntries(TESTS.map((t) => [t.tower, t]));

export function testConfig(tower: string, seed: number): BattleConfig {
  const t = TEST[tower];
  const m = MAPS[t.map];
  return {
    mapId: t.map, mode: 'test', seed, roster: [t.tower, t.helper], waves: testWaves(m, 'test'), start: t.budget, health: 10,
    hpMul: m.hpMul * (BALANCE[t.id] ?? 0.8), noProject: true, noGrant: true, testTower: tower,
  };
}
/** A free practice wave for any tower. Nothing is saved. */
export function previewConfig(tower: string, seed: number): BattleConfig {
  const d = TOWER[tower];
  const e = ERAS[d.era];
  const map = e.maps[0];
  const m = MAPS[map];
  const helper = d.kind === 'support' ? [e.towers[0], e.towers[1]] : [];
  return { mapId: map, mode: 'preview', seed, roster: [tower, ...helper], waves: testWaves(m, 'preview'), start: 9999, health: 99, hpMul: m.hpMul * 0.9, noProject: true, noGrant: true, testTower: tower };
}

export interface Weekly { id: string; map: string; roster: string[]; budget: number; twist: string }
/** Authored weekly challenges. One is featured each week; all stay in the archive. */
export const WEEKLIES: Weekly[] = [
  { id: 'w01', map: 'reed_creek', roster: ['sling', 'thorns'], budget: 420, twist: 'Slings and Thorns only.' },
  { id: 'w02', map: 'canal_walk', roster: ['reedtrap', 'firepot'], budget: 520, twist: 'No arrows this week.' },
  { id: 'w03', map: 'stone_road', roster: ['shieldwall', 'bolt'], budget: 620, twist: 'Hold the line with two towers.' },
  { id: 'w04', map: 'mill_creek', roster: ['archer', 'tarpit', 'watermill'], budget: 760, twist: 'The mill does the heavy lifting.' },
  { id: 'w05', map: 'orchard_path', roster: ['lookout', 'rockdrop'], budget: 460, twist: 'High ground only.' },
  { id: 'w06', map: 'dry_dock', roster: ['dockguard', 'cannon'], budget: 900, twist: 'Guns on the quay.' },
  { id: 'w07', map: 'rail_pass', roster: ['railcart', 'steampress'], budget: 1050, twist: 'Keep the cart rolling.' },
  { id: 'w08', map: 'west_bank', roster: ['gatehouse', 'catapult'], budget: 820, twist: 'Stop them, then drop stones.' },
  { id: 'w09', map: 'stadium', roster: ['spotlight', 'skyguard', 'controlroom'], budget: 1250, twist: 'Mark it, then net it.' },
  { id: 'w10', map: 'copper_hill', roster: ['bow', 'canal'], budget: 560, twist: 'Bows and boats.' },
  { id: 'w11', map: 'sky_bridge', roster: ['drone', 'laser'], budget: 1450, twist: 'Wings and one long beam.' },
  { id: 'w12', map: 'east_market', roster: ['roadguard', 'flag', 'guardpost'], budget: 700, twist: 'Rally the road crews.' },
];
export const WEEKLY: Record<string, Weekly> = Object.fromEntries(WEEKLIES.map((w) => [w.id, w]));
export function weeklyConfig(id: string, seed: number): BattleConfig {
  const w = WEEKLY[id];
  const m = MAPS[w.map];
  return { mapId: w.map, mode: 'weekly', seed, roster: w.roster, waves: testWaves(m, 'weekly'), start: w.budget, health: 10, hpMul: m.hpMul * (BALANCE[w.id] ?? 0.8), noProject: true, noGrant: true, challengeId: id };
}
/** The featured challenge changes every Monday (UTC) and cycles through the authored list. */
export function featuredWeekly(now = Date.now()): Weekly {
  const week = Math.floor((now / 86400000 + 3) / 7);
  return WEEKLIES[((week % WEEKLIES.length) + WEEKLIES.length) % WEEKLIES.length];
}
/** Town decorations earned by each set of four stamps. */
export const STAMP_DECOR = ['kites', 'lanterns', 'bunting'];
