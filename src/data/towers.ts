// All 32 combat towers (64 final upgrades) and 8 support buildings.
import type { EraId, FinalDef, Lane, Mod, ProofKey, TStats, TowerDef, TowerKind } from '../types';

type Mat = TowerDef['material'];
const LAND: Lane[] = ['land'];
const ALL: Lane[] = ['land', 'water', 'elev'];
const LW: Lane[] = ['land', 'water'];

const ERA_COSTS: Record<EraId, { up: number; fin: number }> = {
  stone: { up: 60, fin: 80 }, bronze: { up: 70, fin: 100 }, ancient: { up: 80, fin: 120 }, middle: { up: 90, fin: 180 },
  sail: { up: 110, fin: 200 }, steam: { up: 130, fin: 240 }, modern: { up: 150, fin: 280 }, future: { up: 170, fin: 320 },
};

function fin(tower: string, ab: 'a' | 'b', proof: ProofKey, proofN: number, mods: Mod): FinalDef {
  return { id: `${tower}_${ab}`, mods, proof, proofN };
}

function tower(
  id: string, era: EraId, slot: number, kind: TowerKind, cost: number, material: Mat, proj: string,
  base: TStats, up: Mod, finals: FinalDef[], hits: Lane[] = LAND,
): TowerDef {
  const c = ERA_COSTS[era];
  return { id, era, slot, kind, cost, upCost: c.up, finalCost: c.fin, base, up, finals, hits, proj, material };
}

function support(id: string, era: EraId, cost: number, material: Mat, type: NonNullable<TowerDef['support']>, base: TStats): TowerDef {
  return { id, era, slot: 4, kind: 'support', cost, upCost: 0, finalCost: 0, base, up: {}, finals: [], hits: ALL, proj: 'none', material, support: type };
}

const UP_DMG: Mod = { mul: { dmg: 1.4 } };

export const TOWERS: TowerDef[] = [
  // ───────── Stone Age ─────────
  tower('sling', 'stone', 0, 'shot', 80, 'wood', 'stone',
    { range: 150, dmg: 10, cd: 0.85, stagger: 0.22 }, UP_DMG, [
      fin('sling', 'a', 'crew2', 10, { set: { crews: 2 }, mul: { dmg: 0.8 } }),
      fin('sling', 'b', 'stagger', 5, { set: { stagger: 0.95 }, mul: { dmg: 1.9, cd: 1.25 } }),
    ]),
  tower('lookout', 'stone', 1, 'shot', 100, 'wood', 'arrow',
    { range: 255, dmg: 15, cd: 1.35 }, UP_DMG, [
      fin('lookout', 'a', 'far', 10, { set: { range: 345 }, mul: { dmg: 1.45 } }),
      fin('lookout', 'b', 'hit', 40, { mul: { cd: 0.5, dmg: 1.1 } }),
    ]),
  tower('thorns', 'stone', 2, 'zone', 60, 'wood', 'thorns',
    { range: 95, dmg: 2, cd: 0, radius: 62, slow: 0.6, slowT: 0.3 }, { set: { slow: 0.52, dmg: 4 } }, [
      fin('thorns', 'a', 'slowed', 25, { set: { radius: 104 } }),
      fin('thorns', 'b', 'slowed', 15, { set: { slow: 0.36, dmg: 9, slowT: 1.2 } }),
    ]),
  tower('rockdrop', 'stone', 3, 'burst', 120, 'wood', 'rock',
    { range: 112, dmg: 48, cd: 3.4, radius: 52, delay: 0.45 }, UP_DMG, [
      fin('rockdrop', 'a', 'multi3', 5, { set: { radius: 66, stagger: 0.5 }, mul: { dmg: 2, cd: 1.15 } }),
      fin('rockdrop', 'b', 'burst2', 10, { set: { burst: 2 }, mul: { dmg: 1.05 } }),
    ]),
  support('workshop', 'stone', 100, 'clay', 'workshop', { range: 200, dmg: 0, cd: 5, links: 1 }),

  // ───────── Bronze Age ─────────
  tower('bow', 'bronze', 0, 'shot', 90, 'clay', 'arrow',
    { range: 185, dmg: 7.5, cd: 1.1, burst: 2 }, UP_DMG, [
      fin('bow', 'a', 'hit', 50, { mul: { cd: 0.6 } }),
      fin('bow', 'b', 'crew2', 15, { set: { crews: 2 }, mul: { dmg: 0.8 } }),
    ]),
  tower('reedtrap', 'bronze', 1, 'zone', 80, 'wood', 'net',
    { range: 95, dmg: 0, cd: 1.6, radius: 58, hold: 1.3, guards: 1 }, { set: { hold: 1.8, cd: 1.3 } }, [
      fin('reedtrap', 'a', 'held', 10, { set: { hold: 3.2 } }),
      fin('reedtrap', 'b', 'held2', 6, { set: { radius: 96, guards: 3 } }),
    ]),
  tower('firepot', 'bronze', 2, 'burst', 110, 'clay', 'pot',
    { range: 175, dmg: 14, cd: 2.6, radius: 46, delay: 0.6, patch: 3, burn: 9 }, { mul: { dmg: 1.4, burn: 1.4 } }, [
      fin('firepot', 'a', 'burn', 20, { set: { patch: 4.6 }, mul: { burn: 2 } }),
      fin('firepot', 'b', 'multi3', 6, { set: { radius: 80 }, mul: { dmg: 1.3 } }),
    ]),
  tower('canal', 'bronze', 3, 'patrol', 130, 'clay', 'boat',
    { range: 155, dmg: 13, cd: 0, radius: 30, speed: 70, guards: 1 }, UP_DMG, [
      fin('canal', 'a', 'hit', 40, { set: { speed: 155 }, mul: { dmg: 1.25 } }),
      fin('canal', 'b', 'hit', 40, { set: { range: 245, guards: 2 } }),
    ]),
  support('storehouse', 'bronze', 110, 'clay', 'storehouse', { range: 200, dmg: 0, cd: 2.5, links: 1 }),

  // ───────── Ancient Times ─────────
  tower('roadguard', 'ancient', 0, 'shot', 110, 'stone', 'javelin',
    { range: 175, dmg: 14, cd: 1.0, straight: 0.5 }, UP_DMG, [
      fin('roadguard', 'a', 'far', 12, { set: { range: 255, straight: 0.8 } }),
      fin('roadguard', 'b', 'hit', 50, { mul: { cd: 0.55 } }),
    ]),
  tower('shieldwall', 'ancient', 1, 'block', 120, 'stone', 'guard',
    { range: 85, dmg: 3, cd: 7, guards: 2, hold: 2, ghp: 16 }, { mul: { ghp: 1.4, dmg: 1.4 } }, [
      fin('shieldwall', 'a', 'held', 14, { set: { guards: 4 } }),
      fin('shieldwall', 'b', 'held', 20, { set: { hold: 3, dmg: 7 }, mul: { ghp: 2.5 } }),
    ]),
  tower('bolt', 'ancient', 2, 'line', 150, 'stone', 'bolt',
    { range: 240, dmg: 26, cd: 2.2, pierce: 4 }, UP_DMG, [
      fin('bolt', 'a', 'pierce3', 6, { set: { range: 345, pierce: 6 } }),
      fin('bolt', 'b', 'stagger', 6, { set: { stagger: 0.4 }, mul: { dmg: 2, cd: 1.15 } }),
    ]),
  tower('flag', 'ancient', 3, 'block', 140, 'stone', 'patrol',
    { range: 200, dmg: 5, cd: 6, guards: 1, hold: 3, ghp: 18, speed: 90 }, { mul: { ghp: 1.4, dmg: 1.4 } }, [
      fin('flag', 'a', 'held', 14, { set: { cd: 2.5, speed: 165 } }),
      fin('flag', 'b', 'held2', 6, { set: { guards: 2 } }),
    ]),
  support('guardpost', 'ancient', 120, 'stone', 'guardpost', { range: 230, dmg: 4, cd: 5, links: 2, hold: 1, ghp: 14 }),

  // ───────── Middle Ages ─────────
  tower('archer', 'middle', 0, 'shot', 180, 'stone', 'arrow',
    { range: 210, dmg: 22, cd: 0.8 }, UP_DMG, [
      fin('archer', 'a', 'crew2', 20, { set: { crews: 2, range: 232 }, mul: { dmg: 0.85 } }),
      fin('archer', 'b', 'stagger', 8, { set: { stagger: 0.3, vsHeavy: 1.3 }, mul: { dmg: 3.2, cd: 1.9 } }),
    ]),
  tower('gatehouse', 'middle', 1, 'block', 160, 'stone', 'guard',
    { range: 85, dmg: 6, cd: 6, guards: 2, hold: 2, ghp: 20 }, { mul: { ghp: 1.4, dmg: 1.4 } }, [
      fin('gatehouse', 'a', 'held', 16, { set: { guards: 4 } }),
      fin('gatehouse', 'b', 'held', 16, { set: { cd: 2 }, mul: { ghp: 1.3 } }),
    ]),
  tower('tarpit', 'middle', 2, 'zone', 150, 'wood', 'tar',
    { range: 95, dmg: 3, cd: 0, radius: 60, slow: 0.5, slowT: 1.5 }, { set: { slow: 0.44, dmg: 6 } }, [
      fin('tarpit', 'a', 'burn', 20, { set: { burn: 12, burnT: 3 } }),
      fin('tarpit', 'b', 'slowed', 25, { set: { radius: 102, slow: 0.4 } }),
    ]),
  tower('catapult', 'middle', 3, 'burst', 240, 'wood', 'boulder',
    { range: 330, dmg: 70, cd: 4.5, radius: 70, delay: 1.1 }, UP_DMG, [
      fin('catapult', 'a', 'multi3', 6, { set: { radius: 82, stagger: 0.6 }, mul: { dmg: 2.1 } }),
      fin('catapult', 'b', 'burst2', 8, { set: { burst: 3, radius: 50 }, mul: { dmg: 0.55 } }),
    ]),
  support('watermill', 'middle', 120, 'wood', 'watermill', { range: 240, dmg: 0, cd: 0, links: 2 }),

  // ───────── Age of Sail ─────────
  tower('dockguard', 'sail', 0, 'shot', 170, 'wood', 'musket',
    { range: 200, dmg: 20, cd: 0.9 }, UP_DMG, [
      fin('dockguard', 'a', 'far', 20, { set: { vsWater: 1.8, range: 252 } }),
      fin('dockguard', 'b', 'far', 20, { set: { vsLand: 1.6 }, mul: { cd: 0.8 } }),
    ], LW),
  tower('volley', 'sail', 1, 'shot', 190, 'iron', 'musket',
    { range: 180, dmg: 9, cd: 3.0, burst: 5 }, UP_DMG, [
      fin('volley', 'a', 'hit', 80, { set: { cd: 1.9 } }),
      fin('volley', 'b', 'hit', 80, { set: { burst: 8 } }),
    ], LW),
  tower('cannon', 'sail', 2, 'shot', 230, 'iron', 'ball',
    { range: 240, dmg: 42, cd: 2.8, splash: 45, push: 30 }, UP_DMG, [
      fin('cannon', 'a', 'push', 20, { set: { push: 85, stagger: 0.3 } }),
      fin('cannon', 'b', 'multi3', 8, { set: { splash: 86 }, mul: { dmg: 1.25 } }),
    ], LW),
  tower('chaingate', 'sail', 3, 'block', 200, 'iron', 'chain',
    { range: 90, dmg: 2, cd: 8, guards: 1, hold: 1, ghp: 30 }, { mul: { ghp: 1.5 } }, [
      fin('chaingate', 'a', 'held', 10, { set: { guards: 2 } }),
      fin('chaingate', 'b', 'held', 12, { set: { cd: 3 } }),
    ], LW),
  support('dockcrane', 'sail', 150, 'wood', 'dockcrane', { range: 240, dmg: 0, cd: 9, links: 1 }),

  // ───────── Steam Age ─────────
  tower('crewhouse', 'steam', 0, 'block', 200, 'stone', 'guard',
    { range: 85, dmg: 8, cd: 3, guards: 2, hold: 2, ghp: 22 }, { mul: { ghp: 1.4, dmg: 1.4 } }, [
      fin('crewhouse', 'a', 'held', 20, { set: { cd: 0.8 } }),
      fin('crewhouse', 'b', 'held', 20, { set: { guards: 4 } }),
    ]),
  tower('steampress', 'steam', 1, 'burst', 220, 'iron', 'press',
    { range: 95, dmg: 34, cd: 2.4, radius: 85, delay: 0.25, pulse: true }, UP_DMG, [
      fin('steampress', 'a', 'burst2', 12, { set: { burst: 2 }, mul: { dmg: 0.7 } }),
      fin('steampress', 'b', 'stagger', 8, { set: { stagger: 0.7 }, mul: { dmg: 2.2, cd: 1.5 } }),
    ]),
  tower('railcart', 'steam', 2, 'shot', 260, 'iron', 'shell',
    { range: 220, dmg: 30, cd: 0.7, move: 1 }, UP_DMG, [
      fin('railcart', 'a', 'moved', 2, { set: { move: 2 } }),
      fin('railcart', 'b', 'parked', 40, { set: { parked: 0.6 } }),
    ]),
  tower('signalbox', 'steam', 3, 'burst', 240, 'iron', 'signal',
    { range: 150, dmg: 0, cd: 1, radius: 110, push: 220, uses: 1, delay: 0.2 }, { set: { push: 280 } }, [
      fin('signalbox', 'a', 'push', 8, { set: { push: 430 } }),
      fin('signalbox', 'b', 'push', 12, { set: { uses: 3 } }),
    ]),
  support('trainshed', 'steam', 180, 'iron', 'trainshed', { range: 250, dmg: 0, cd: 0, links: 1 }),

  // ───────── Modern Age ─────────
  tower('patrolcar', 'modern', 0, 'patrol', 240, 'steel', 'car',
    { range: 190, dmg: 30, cd: 0, radius: 34, speed: 110, guards: 1 }, UP_DMG, [
      fin('patrolcar', 'a', 'hit', 60, { set: { speed: 245 }, mul: { dmg: 1.2 } }),
      fin('patrolcar', 'b', 'hit', 60, { set: { guards: 2 } }),
    ]),
  tower('spotlight', 'modern', 1, 'beam', 200, 'steel', 'light',
    { range: 230, dmg: 6, cd: 0, mark: 3, beams: 1 }, { set: { mark: 4 }, mul: { dmg: 1.5 } }, [
      fin('spotlight', 'a', 'marked', 25, { set: { beams: 3 } }),
      fin('spotlight', 'b', 'marked', 25, { set: { mark: 10, range: 292 } }),
    ], ALL),
  tower('skyguard', 'modern', 2, 'shot', 280, 'steel', 'net',
    { range: 300, dmg: 46, cd: 1.3, vsElev: 2 }, UP_DMG, [
      fin('skyguard', 'a', 'far', 20, { set: { range: 410 } }),
      fin('skyguard', 'b', 'hit', 60, { mul: { cd: 0.5 } }),
    ], ALL),
  tower('radio', 'modern', 3, 'block', 300, 'steel', 'patrol',
    { range: 9999, dmg: 10, cd: 7, guards: 1, hold: 3, ghp: 30, speed: 210, global: true }, { mul: { ghp: 1.4, dmg: 1.4 } }, [
      fin('radio', 'a', 'held', 20, { set: { cd: 2.5 } }),
      fin('radio', 'b', 'held', 24, { set: { guards: 2 } }),
    ]),
  support('controlroom', 'modern', 220, 'steel', 'controlroom', { range: 9999, dmg: 0, cd: 4, links: 3, mark: 4 }),

  // ───────── The Future ─────────
  tower('drone', 'future', 0, 'patrol', 280, 'tech', 'drone',
    { range: 230, dmg: 34, cd: 0, radius: 30, speed: 150, guards: 2, fly: true }, UP_DMG, [
      fin('drone', 'a', 'hit', 80, { set: { guards: 4 }, mul: { dmg: 0.7 } }),
      fin('drone', 'b', 'multi3', 10, { set: { guards: 1, radius: 56 }, mul: { dmg: 3.2 } }),
    ], ALL),
  tower('pulse', 'future', 1, 'burst', 260, 'tech', 'pulse',
    { range: 110, dmg: 16, cd: 2.2, radius: 100, slow: 0.5, slowT: 1.6, delay: 0.15, pulse: true }, UP_DMG, [
      fin('pulse', 'a', 'slowed', 40, { set: { slowT: 3.6, slow: 0.4 } }),
      fin('pulse', 'b', 'multi3', 10, { set: { radius: 172 } }),
    ], ALL),
  tower('laser', 'future', 2, 'beam', 320, 'tech', 'laser',
    { range: 240, dmg: 30, cd: 0, ramp: 0.5, rampMax: 2.5, beams: 1 }, UP_DMG, [
      fin('laser', 'a', 'ramp', 4, { set: { ramp: 1.5 } }),
      fin('laser', 'b', 'ramp', 3, { set: { rampMax: 5 } }),
    ], ALL),
  tower('rail', 'future', 3, 'line', 360, 'tech', 'railshot',
    { range: 420, dmg: 80, cd: 3.2, pierce: 8, lineBonus: 0.2 }, UP_DMG, [
      fin('rail', 'a', 'pierce3', 8, { set: { pierce: 16, lineBonus: 0.4 } }),
      fin('rail', 'b', 'stagger', 8, { set: { pierce: 3, stagger: 0.5 }, mul: { dmg: 2.2 } }),
    ], ALL),
  support('powerhub', 'future', 240, 'tech', 'powerhub', { range: 270, dmg: 0, cd: 0, links: 3 }),
];

export const TOWER: Record<string, TowerDef> = Object.fromEntries(TOWERS.map((d) => [d.id, d]));

function applyMod(s: TStats, m: Mod): TStats {
  const out: any = { ...s };
  if (m.mul) for (const k in m.mul) if (out[k] !== undefined) out[k] = out[k] * (m.mul as any)[k];
  if (m.set) Object.assign(out, m.set);
  return out;
}

const statCache = new Map<string, TStats>();
/** Numbers for a tower at level 0 (new), 1 (upgraded) or 2 (final, with branch 0 | 1). */
export function statsOf(id: string, lvl: number, branch: number): TStats {
  const key = id + ':' + lvl + ':' + branch;
  let s = statCache.get(key);
  if (s) return s;
  const d = TOWER[id];
  s = d.base;
  if (lvl >= 1) s = applyMod(s, d.up);
  if (lvl >= 2 && d.finals[branch]) s = applyMod(s, d.finals[branch].mods);
  statCache.set(key, s);
  return s;
}

export function towersOfEra(era: EraId): TowerDef[] {
  return TOWERS.filter((d) => d.era === era).sort((a, b) => a.slot - b.slot);
}
