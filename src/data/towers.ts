// All 44 combat towers (88 final upgrades) and 11 support buildings.
import type { EraId, FinalDef, Lane, Mod, ProofKey, TStats, TowerDef, TowerKind } from '../types';

type Mat = TowerDef['material'];
const LAND: Lane[] = ['land'];
const ALL: Lane[] = ['land', 'water', 'elev'];
const LW: Lane[] = ['land', 'water'];

const ERA_COSTS: Record<EraId, { up: number; fin: number }> = {
  stone: { up: 60, fin: 80 }, bronze: { up: 70, fin: 100 }, ancient: { up: 80, fin: 120 }, norse: { up: 85, fin: 150 }, middle: { up: 90, fin: 180 },
  renaissance: { up: 100, fin: 190 }, sail: { up: 110, fin: 200 }, steam: { up: 130, fin: 240 }, jazz: { up: 140, fin: 260 }, modern: { up: 150, fin: 280 }, future: { up: 170, fin: 320 },
};

function fin(tower: string, ab: 'a' | 'b', proof: ProofKey, proofN: number, mods: Mod): FinalDef {
  return { id: `${tower}_${ab}`, mods, proof, proofN };
}

/**
 * Damage dealers start at this share of their listed damage and the basic upgrade restores it (x 1 / L0_DMG on top
 * of its own gain), so an upgraded tower is the same as before while an unupgraded one is weaker: building only new
 * towers and never upgrading falls behind (TD brief 7: a lazy build should lose; upgrades beat a second tower).
 */
export const L0_DMG = 0.8;
const dealerKind = (kind: TowerKind, base: TStats) => kind !== 'zone' && kind !== 'block' && base.uses === undefined && !(kind === 'beam' && !base.ramp);

function tower(
  id: string, era: EraId, slot: number, kind: TowerKind, cost: number, material: Mat, proj: string,
  base: TStats, up: Mod, finals: FinalDef[], hits: Lane[] = LAND,
): TowerDef {
  const c = ERA_COSTS[era];
  if (dealerKind(kind, base) && base.dmg > 0) {
    base = { ...base, dmg: Math.round(base.dmg * L0_DMG * 100) / 100 };
    up = { ...up, mul: { ...(up.mul || {}), dmg: ((up.mul && up.mul.dmg) || 1) / L0_DMG } };
  }
  return { id, era, slot, kind, cost, upCost: c.up, finalCost: c.fin, base, up, finals, hits, proj, material };
}

function support(id: string, era: EraId, cost: number, material: Mat, type: NonNullable<TowerDef['support']>, base: TStats): TowerDef {
  return { id, era, slot: 4, kind: 'support', cost, upCost: 0, finalCost: 0, base, up: {}, finals: [], hits: ALL, proj: 'none', material, support: type };
}

/**
 * The basic upgrade is a clear jump: +60% of the listed damage, 10% faster, 12% more reach; damage dealers start
 * at L0_DMG of their listed damage, so the upgrade doubles their damage (about 2.5x output on the road).
 * Each final upgrade is a big, distinct change in its own specialty (often a new behaviour: armor piercing,
 * chain, splash, more crews, longer stuns). Every upgrade is at least as supply-efficient as building a second
 * tower of the same kind (checked with towerPower in tools/tests.ts).
 */
const UP_DMG: Mod = { mul: { dmg: 1.6, cd: 0.9, range: 1.12 } };
/** Pulse towers work around themselves: the reach that grows is their radius. */
const UP_PULSE: Mod = { mul: { dmg: 1.6, cd: 0.9, radius: 1.12 } };

export const TOWERS: TowerDef[] = [
  // ───────── Stone Age ─────────
  tower('sling', 'stone', 0, 'shot', 80, 'wood', 'stone',
    { range: 150, dmg: 10, cd: 0.85, stagger: 0.22 }, { mul: { dmg: 1.6, cd: 0.9, range: 1.12 }, set: { stagger: 0.3 } }, [
      fin('sling', 'a', 'crew2', 10, { set: { crews: 2 }, mul: { dmg: 0.85 } }),
      fin('sling', 'b', 'stagger', 5, { set: { stagger: 0.95, ap: 2 }, mul: { dmg: 1.8, cd: 1.3 } }),
    ]),
  tower('lookout', 'stone', 1, 'shot', 100, 'wood', 'arrow',
    { range: 255, dmg: 13.5, cd: 1.35 }, UP_DMG, [
      fin('lookout', 'a', 'far', 10, { set: { ap: 2 }, mul: { range: 1.22, dmg: 1.35 } }),
      fin('lookout', 'b', 'hit', 40, { mul: { cd: 0.55, dmg: 1.1 } }),
    ]),
  tower('thorns', 'stone', 2, 'zone', 60, 'wood', 'thorns',
    { range: 95, dmg: 2, cd: 0, radius: 62, slow: 0.6, slowT: 0.3 }, { set: { slow: 0.5, dmg: 4 }, mul: { radius: 1.1 } }, [
      fin('thorns', 'a', 'slowed', 25, { mul: { radius: 1.55, dmg: 1.2 } }),
      fin('thorns', 'b', 'slowed', 15, { set: { slow: 0.36, dmg: 8, slowT: 1.2 } }),
    ]),
  tower('rockdrop', 'stone', 3, 'burst', 120, 'wood', 'rock',
    { range: 112, dmg: 48, cd: 3.4, radius: 52, delay: 0.45, ap: 2 }, UP_DMG, [
      fin('rockdrop', 'a', 'multi3', 5, { set: { stagger: 0.5 }, mul: { dmg: 1.7, cd: 1.15, radius: 1.25 } }),
      fin('rockdrop', 'b', 'burst2', 10, { set: { burst: 2 }, mul: { dmg: 1.05 } }),
    ]),
  support('workshop', 'stone', 100, 'clay', 'workshop', { range: 200, dmg: 0, cd: 5, links: 1 }),

  // ───────── Bronze Age ─────────
  tower('bow', 'bronze', 0, 'shot', 90, 'clay', 'arrow',
    { range: 185, dmg: 7.5, cd: 1.1, burst: 2 }, { mul: { dmg: 1.6, cd: 0.9, range: 1.12 }, set: { ap: 1 } }, [
      fin('bow', 'a', 'hit', 50, { mul: { cd: 0.58 } }),
      fin('bow', 'b', 'crew2', 15, { set: { crews: 2 }, mul: { dmg: 0.8 } }),
    ]),
  tower('reedtrap', 'bronze', 1, 'zone', 80, 'wood', 'net',
    { range: 95, dmg: 0, cd: 1.6, radius: 58, hold: 1.3, guards: 1 }, { set: { hold: 1.8, cd: 1.2 }, mul: { radius: 1.1 } }, [
      fin('reedtrap', 'a', 'held', 10, { set: { hold: 3.2 }, mul: { radius: 1.2 } }),
      fin('reedtrap', 'b', 'held2', 6, { set: { guards: 2 }, mul: { radius: 1.45 } }),
    ]),
  tower('firepot', 'bronze', 2, 'burst', 110, 'clay', 'pot',
    { range: 175, dmg: 7, cd: 2.6, radius: 42, delay: 0.6, patch: 2.4, burn: 2.6 }, { mul: { dmg: 1.6, burn: 1.6, cd: 0.9, range: 1.12 } }, [
      fin('firepot', 'a', 'burn', 20, { set: { patch: 4 }, mul: { burn: 1.7 } }),
      fin('firepot', 'b', 'multi3', 6, { mul: { radius: 1.45, dmg: 1.3 } }),
    ]),
  tower('canal', 'bronze', 3, 'patrol', 130, 'clay', 'boat',
    { range: 155, dmg: 16, cd: 0, radius: 30, speed: 70, guards: 1 }, { mul: { dmg: 1.6, range: 1.12 } }, [
      fin('canal', 'a', 'hit', 40, { set: { speed: 155 }, mul: { dmg: 1.25 } }),
      fin('canal', 'b', 'hit', 40, { set: { guards: 2 }, mul: { range: 1.3 } }),
    ]),
  support('storehouse', 'bronze', 110, 'clay', 'storehouse', { range: 200, dmg: 0, cd: 2.5, links: 1 }),

  // ───────── Ancient Times ─────────
  tower('roadguard', 'ancient', 0, 'shot', 110, 'stone', 'javelin',
    { range: 175, dmg: 14, cd: 1.0, straight: 0.5 }, UP_DMG, [
      fin('roadguard', 'a', 'far', 12, { set: { straight: 0.8, ap: 3 }, mul: { range: 1.3 } }),
      fin('roadguard', 'b', 'hit', 50, { mul: { cd: 0.55 } }),
    ]),
  tower('shieldwall', 'ancient', 1, 'block', 120, 'stone', 'guard',
    { range: 85, dmg: 3, cd: 7, guards: 2, hold: 2, ghp: 16 }, { mul: { ghp: 1.4, dmg: 1.4 } }, [
      fin('shieldwall', 'a', 'held', 14, { set: { guards: 4 }, mul: { dmg: 1.3, ghp: 1.2 } }),
      fin('shieldwall', 'b', 'held', 20, { set: { hold: 3, dmg: 6 }, mul: { ghp: 1.8 } }),
    ]),
  tower('bolt', 'ancient', 2, 'line', 150, 'stone', 'bolt',
    { range: 240, dmg: 26, cd: 2.2, pierce: 4, ap: 3 }, UP_DMG, [
      fin('bolt', 'a', 'pierce3', 6, { set: { pierce: 6 }, mul: { range: 1.28 } }),
      fin('bolt', 'b', 'stagger', 6, { set: { stagger: 0.4 }, mul: { dmg: 2, cd: 1.15 } }),
    ]),
  tower('flag', 'ancient', 3, 'block', 140, 'stone', 'patrol',
    { range: 200, dmg: 5, cd: 6, guards: 1, hold: 3, ghp: 18, speed: 90 }, { mul: { ghp: 1.4, dmg: 1.4 } }, [
      fin('flag', 'a', 'held', 14, { set: { cd: 2.5, speed: 165 } }),
      fin('flag', 'b', 'held2', 6, { set: { guards: 2 } }),
    ]),
  support('guardpost', 'ancient', 120, 'stone', 'guardpost', { range: 230, dmg: 4, cd: 5, links: 2, hold: 1, ghp: 14 }),

  // ───────── Norse Age ─────────
  tower('axethrower', 'norse', 0, 'shot', 140, 'wood', 'axe',
    { range: 180, dmg: 13, cd: 0.95, ap: 1 }, { mul: { dmg: 1.846, cd: 0.9, range: 1.12 } }, [
      fin('axethrower', 'a', 'crew2', 15, { set: { crews: 2 }, mul: { dmg: 0.85 } }),
      fin('axethrower', 'b', 'stagger', 6, { set: { stagger: 0.35, ap: 4 }, mul: { dmg: 2.4, cd: 1.5 } }),
    ], LW),
  tower('shieldring', 'norse', 1, 'block', 140, 'wood', 'guard',
    { range: 85, dmg: 4.5, cd: 6.5, guards: 2, hold: 2, ghp: 18 }, { mul: { ghp: 1.4, dmg: 1.4 } }, [
      fin('shieldring', 'a', 'held', 16, { set: { guards: 4 }, mul: { dmg: 1.3, ghp: 1.2 } }),
      fin('shieldring', 'b', 'held2', 8, { set: { hold: 3, dmg: 8 }, mul: { ghp: 2 } }),
    ]),
  tower('longship', 'norse', 2, 'patrol', 160, 'wood', 'boat',
    { range: 165, dmg: 19, cd: 0, radius: 30, speed: 80, guards: 1 }, { mul: { dmg: 1.6, range: 1.12 } }, [
      fin('longship', 'a', 'hit', 40, { set: { speed: 170 }, mul: { dmg: 1.2 } }),
      fin('longship', 'b', 'multi3', 8, { set: { radius: 46 }, mul: { dmg: 1.35, range: 1.15 } }),
    ], LW),
  tower('beacon', 'norse', 3, 'shot', 170, 'wood', 'firearrow',
    { range: 200, dmg: 12, cd: 1.1, burn: 6, burnT: 2.5 }, { mul: { dmg: 1.6, burn: 1.6, cd: 0.9, range: 1.12 } }, [
      fin('beacon', 'a', 'burn', 25, { set: { crews: 2 }, mul: { burn: 1.7, dmg: 0.9 } }),
      fin('beacon', 'b', 'hit', 60, { set: { burst: 2 }, mul: { range: 1.2, burn: 1.15 } }),
    ], LW),
  support('longhouse', 'norse', 120, 'wood', 'workshop', { range: 210, dmg: 0, cd: 6, links: 2 }),

  // ───────── Middle Ages ─────────
  tower('archer', 'middle', 0, 'shot', 180, 'stone', 'arrow',
    { range: 210, dmg: 22, cd: 0.8 }, UP_DMG, [
      fin('archer', 'a', 'crew2', 20, { set: { crews: 2 }, mul: { dmg: 1.1, range: 1.08 } }),
      fin('archer', 'b', 'stagger', 8, { set: { stagger: 0.3, vsHeavy: 1.3, ap: 4 }, mul: { dmg: 3.2, cd: 1.9 } }),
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
    { range: 330, dmg: 70, cd: 4.5, radius: 70, delay: 1.1, ap: 3 }, UP_DMG, [
      fin('catapult', 'a', 'multi3', 6, { set: { radius: 82, stagger: 0.6 }, mul: { dmg: 1.7 } }),
      fin('catapult', 'b', 'burst2', 8, { set: { burst: 3, radius: 62 }, mul: { dmg: 0.95 } }),
    ]),
  support('watermill', 'middle', 120, 'wood', 'watermill', { range: 240, dmg: 0, cd: 0, links: 2 }),

  // ───────── Renaissance ─────────
  tower('loggia', 'renaissance', 0, 'shot', 180, 'stone', 'bolt',
    { range: 205, dmg: 7.5, cd: 1.05, burst: 2, ap: 0 }, { mul: { dmg: 1.92, cd: 0.9, range: 1.12 } }, [
      fin('loggia', 'a', 'crew2', 20, { set: { crews: 2 }, mul: { dmg: 0.85 } }),
      fin('loggia', 'b', 'hit', 30, { set: { burst: 1, ap: 7, vsHeavy: 1.5 }, mul: { dmg: 3, cd: 1.6, range: 1.1 } }),
    ], LW),
  tower('pikesquare', 'renaissance', 1, 'block', 170, 'stone', 'guard',
    { range: 85, dmg: 7, cd: 6, guards: 2, hold: 2, ghp: 22 }, { mul: { ghp: 1.4, dmg: 1.4 } }, [
      fin('pikesquare', 'a', 'held', 18, { set: { guards: 4 }, mul: { dmg: 1.2, ghp: 1.15 } }),
      fin('pikesquare', 'b', 'held2', 8, { set: { hold: 3 }, mul: { dmg: 1.8, ghp: 1.3 } }),
    ]),
  tower('sunmirror', 'renaissance', 2, 'beam', 210, 'stone', 'sunbeam',
    { range: 200, dmg: 13, cd: 0, ramp: 0.8, rampMax: 2.2, beams: 1, ap: 3 }, { mul: { dmg: 1.6, range: 1.12 } }, [
      fin('sunmirror', 'a', 'ramp', 3, { set: { rampMax: 3.2, ramp: 1 }, mul: { range: 1.15 } }),
      fin('sunmirror', 'b', 'ramp', 5, { set: { ramp: 1.6 }, mul: { dmg: 1.2 } }),
    ], LW),
  tower('fireworks', 'renaissance', 3, 'burst', 230, 'wood', 'rocket',
    { range: 270, dmg: 50, cd: 3.8, radius: 62, delay: 0.9, ap: 2 }, UP_DMG, [
      fin('fireworks', 'a', 'burst2', 8, { set: { burst: 3 }, mul: { dmg: 0.85, radius: 0.9 } }),
      fin('fireworks', 'b', 'multi3', 6, { set: { stagger: 0.5 }, mul: { dmg: 1.9, radius: 1.35, cd: 1.25 } }),
    ], LW),
  support('printhouse', 'renaissance', 140, 'stone', 'controlroom', { range: 240, dmg: 0, cd: 4, links: 2, mark: 3 }),

  // ───────── Age of Sail ─────────
  tower('dockguard', 'sail', 0, 'shot', 170, 'wood', 'musket',
    { range: 200, dmg: 20, cd: 0.9 }, UP_DMG, [
      fin('dockguard', 'a', 'far', 20, { set: { vsWater: 2 }, mul: { range: 1.125 } }),
      fin('dockguard', 'b', 'far', 20, { set: { vsLand: 1.6 }, mul: { cd: 0.75 } }),
    ], LW),
  tower('volley', 'sail', 1, 'shot', 190, 'iron', 'musket',
    { range: 180, dmg: 17, cd: 2.5, burst: 5 }, UP_DMG, [
      fin('volley', 'a', 'hit', 80, { mul: { cd: 0.6 } }),
      fin('volley', 'b', 'hit', 80, { set: { burst: 8 } }),
    ], LW),
  tower('cannon', 'sail', 2, 'shot', 230, 'iron', 'ball',
    { range: 240, dmg: 42, cd: 2.8, splash: 45, push: 30, ap: 4 }, UP_DMG, [
      fin('cannon', 'a', 'push', 20, { set: { push: 85, stagger: 0.3 } }),
      fin('cannon', 'b', 'multi3', 8, { set: { splash: 86 }, mul: { dmg: 1.25 } }),
    ], LW),
  tower('chaingate', 'sail', 3, 'block', 200, 'iron', 'chain',
    { range: 90, dmg: 2, cd: 8, guards: 1, hold: 1, ghp: 30 }, { mul: { ghp: 1.5, dmg: 1.5 } }, [
      fin('chaingate', 'a', 'held', 10, { set: { guards: 2 } }),
      fin('chaingate', 'b', 'held', 12, { set: { cd: 3 } }),
    ], LW),
  support('dockcrane', 'sail', 150, 'wood', 'dockcrane', { range: 240, dmg: 0, cd: 9, links: 1 }),

  // ───────── Steam Age ─────────
  tower('crewhouse', 'steam', 0, 'block', 200, 'stone', 'guard',
    { range: 85, dmg: 8, cd: 3, guards: 2, hold: 2, ghp: 22 }, { mul: { ghp: 1.4, dmg: 1.4 } }, [
      fin('crewhouse', 'a', 'held', 20, { set: { cd: 0.8 }, mul: { ghp: 1.2 } }),
      fin('crewhouse', 'b', 'held', 20, { set: { guards: 4 } }),
    ]),
  tower('steampress', 'steam', 1, 'burst', 220, 'iron', 'press',
    { range: 95, dmg: 34, cd: 2.4, radius: 85, delay: 0.25, pulse: true }, UP_PULSE, [
      fin('steampress', 'a', 'burst2', 12, { set: { burst: 2 }, mul: { dmg: 0.8 } }),
      fin('steampress', 'b', 'stagger', 8, { set: { stagger: 0.7 }, mul: { dmg: 2.2, cd: 1.5 } }),
    ]),
  tower('railcart', 'steam', 2, 'shot', 260, 'iron', 'shell',
    { range: 220, dmg: 30, cd: 0.7, move: 1, ap: 3 }, UP_DMG, [
      fin('railcart', 'a', 'moved', 2, { set: { move: 2 }, mul: { dmg: 1.25 } }),
      fin('railcart', 'b', 'parked', 40, { set: { parked: 0.6 } }),
    ]),
  tower('signalbox', 'steam', 3, 'burst', 240, 'iron', 'signal',
    { range: 150, dmg: 0, cd: 1, radius: 110, push: 220, uses: 1, delay: 0.2 }, { set: { push: 300 }, mul: { radius: 1.15 } }, [
      fin('signalbox', 'a', 'push', 8, { set: { push: 520 }, mul: { radius: 1.3 } }),
      fin('signalbox', 'b', 'push', 12, { set: { uses: 3 } }),
    ]),
  support('trainshed', 'steam', 180, 'iron', 'trainshed', { range: 250, dmg: 0, cd: 0, links: 1 }),

  // ───────── Jazz Age ─────────
  tower('hangar', 'jazz', 0, 'patrol', 240, 'steel', 'plane',
    { range: 220, dmg: 16, cd: 0, radius: 32, speed: 140, guards: 1, fly: true }, { mul: { dmg: 1.6, range: 1.12, speed: 1.1 } }, [
      fin('hangar', 'a', 'hit', 60, { set: { guards: 2 }, mul: { dmg: 0.9 } }),
      fin('hangar', 'b', 'multi3', 8, { set: { speed: 260, radius: 40 }, mul: { dmg: 1.3 } }),
    ], ALL),
  tower('klaxon', 'jazz', 1, 'burst', 220, 'steel', 'horn',
    { range: 105, dmg: 15, cd: 2.4, radius: 95, slow: 0.6, slowT: 1.4, mark: 2.5, delay: 0.15, pulse: true }, { mul: { dmg: 1.85, cd: 0.9, radius: 1.12 } }, [
      fin('klaxon', 'a', 'multi3', 10, { set: { radius: 160 }, mul: { dmg: 1.1 } }),
      fin('klaxon', 'b', 'marked', 30, { set: { mark: 6, slow: 0.45, slowT: 2.2 }, mul: { dmg: 1.2 } }),
    ], ALL),
  tower('fireengine', 'jazz', 2, 'shot', 210, 'steel', 'water',
    { range: 180, dmg: 18, cd: 1.1, push: 25, slow: 0.7, slowT: 1 }, UP_DMG, [
      fin('fireengine', 'a', 'push', 20, { set: { splash: 50, push: 60 } }),
      fin('fireengine', 'b', 'crew2', 20, { set: { crews: 2 }, mul: { dmg: 1.15 } }),
    ], LW),
  tower('mooringmast', 'jazz', 3, 'burst', 270, 'steel', 'sandbag',
    { range: 320, dmg: 60, cd: 4.2, radius: 66, delay: 1.2, ap: 3 }, UP_DMG, [
      fin('mooringmast', 'a', 'multi3', 6, { set: { stagger: 0.4 }, mul: { dmg: 1.6, radius: 1.25 } }),
      fin('mooringmast', 'b', 'burst2', 8, { set: { burst: 2 }, mul: { dmg: 1.15 } }),
    ], ALL),
  support('garage', 'jazz', 180, 'steel', 'watermill', { range: 240, dmg: 0, cd: 0, links: 2 }),

  // ───────── Modern Age ─────────
  tower('patrolcar', 'modern', 0, 'patrol', 240, 'steel', 'car',
    { range: 190, dmg: 30, cd: 0, radius: 34, speed: 110, guards: 1 }, { mul: { dmg: 1.6, range: 1.12, speed: 1.1 } }, [
      fin('patrolcar', 'a', 'hit', 60, { set: { speed: 245 }, mul: { dmg: 1.2 } }),
      fin('patrolcar', 'b', 'hit', 60, { set: { guards: 2 } }),
    ]),
  tower('spotlight', 'modern', 1, 'beam', 200, 'steel', 'light',
    { range: 230, dmg: 6, cd: 0, mark: 3, beams: 1 }, { set: { mark: 4 }, mul: { dmg: 1.5, range: 1.12 } }, [
      fin('spotlight', 'a', 'marked', 25, { set: { beams: 3 } }),
      fin('spotlight', 'b', 'marked', 25, { set: { mark: 10, range: 292 }, mul: { dmg: 1.4 } }),
    ], ALL),
  tower('skyguard', 'modern', 2, 'shot', 280, 'steel', 'net',
    { range: 300, dmg: 46, cd: 1.3, vsElev: 2, ap: 3 }, UP_DMG, [
      fin('skyguard', 'a', 'far', 20, { set: { chain: 1 }, mul: { range: 1.22 } }),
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
    { range: 230, dmg: 9, cd: 0, radius: 30, speed: 150, guards: 2, fly: true }, { mul: { dmg: 1.6, range: 1.12, speed: 1.1 } }, [
      fin('drone', 'a', 'hit', 80, { set: { guards: 4 }, mul: { dmg: 1.15 } }),
      fin('drone', 'b', 'multi3', 10, { set: { guards: 1, radius: 56 }, mul: { dmg: 3.2 } }),
    ], ALL),
  tower('pulse', 'future', 1, 'burst', 260, 'tech', 'pulse',
    { range: 110, dmg: 19, cd: 2.2, radius: 100, slow: 0.5, slowT: 1.6, delay: 0.15, pulse: true }, UP_PULSE, [
      fin('pulse', 'a', 'slowed', 40, { set: { slowT: 3.6, slow: 0.35 }, mul: { dmg: 1.2 } }),
      fin('pulse', 'b', 'multi3', 10, { set: { radius: 172 }, mul: { dmg: 1.15 } }),
    ], ALL),
  tower('laser', 'future', 2, 'beam', 320, 'tech', 'laser',
    { range: 240, dmg: 27, cd: 0, ramp: 0.5, rampMax: 2.5, beams: 1, ap: 6 }, { mul: { dmg: 1.6, range: 1.12 } }, [
      fin('laser', 'a', 'ramp', 4, { set: { ramp: 1.5, rampMax: 3.2 } }),
      fin('laser', 'b', 'ramp', 3, { set: { rampMax: 6, ramp: 1.25 }, mul: { dmg: 1.2 } }),
    ], ALL),
  tower('rail', 'future', 3, 'line', 360, 'tech', 'railshot',
    { range: 420, dmg: 80, cd: 3.2, pierce: 8, lineBonus: 0.2, ap: 8 }, UP_DMG, [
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

/**
 * A rough value yardstick for one tower at a level, used to keep upgrades worth their price (tests compare
 * ratios only, never absolute numbers across towers). It multiplies output per second, reach, area and control.
 * Rule it checks: an upgrade is at least as supply-efficient as a second tower of the same kind, i.e.
 * power(1) / power(0) >= 1 + upCost / cost and power(2, b) / power(0) >= (cost + upCost + finalCost) / cost.
 */
export function towerPower(id: string, lvl: number, branch: number): number {
  const d = TOWER[id];
  const s = statsOf(id, lvl, branch);
  const k = d.kind;
  const signal = s.uses !== undefined;
  let p = 1;
  if (k === 'shot' || k === 'line' || k === 'burst') p *= (s.dmg > 0 ? s.dmg : 1) * (s.burst || 1) * (s.crews || 1) / Math.max(0.05, s.cd);
  else if (k === 'zone') p *= 1 + s.dmg + (s.burn || 0) * 0.7;
  else if (k === 'beam') {
    let ramp = 1;
    if (s.ramp) { let a = 0; for (let t = 0; t < 4; t += 0.1) a += 1 + Math.min(s.rampMax || 2, s.ramp * t); ramp = a / 40; }
    p *= s.dmg * (s.beams || 1) * ramp;
  } else if (k === 'patrol') p *= s.dmg * (s.guards || 1) * Math.sqrt((s.speed || 80) / 60) * ((s.radius || 30) / 30);
  else if (k === 'block') p *= (s.dmg + 2) * (s.guards || 1) * (s.hold || 1) * (s.ghp || 10) / (s.cd + 4) * (s.speed ? Math.sqrt(s.speed / 90) : 1);
  const onRoad = k === 'zone' || s.pulse || signal;
  if (k !== 'block' || s.speed) p *= onRoad ? (s.radius || 60) : Math.min(s.range, 600);
  if (k === 'burst' && !onRoad) p *= s.radius || 50;
  if (s.splash) p *= 1 + s.splash / 45;
  if (k === 'line') p *= Math.sqrt(s.pierce || 1) * (1 + (s.lineBonus || 0));
  if (s.chain) p *= 1 + 0.6 * s.chain;
  if (s.ap) p *= 1 + 0.06 * s.ap;
  if (s.stagger) p *= 1 + s.stagger;
  if (s.slow) p *= 1 + (1 / s.slow - 1) * Math.min(1, (s.slowT || 0.3) + 0.5);
  if (s.push) p *= signal ? s.push * (s.uses || 1) : 1 + s.push / 100;
  if (s.mark) p *= 1 + s.mark * 0.15;
  if (k === 'zone' && s.hold) p *= s.hold * (s.guards || 1) / Math.max(0.5, s.cd);
  if (s.patch) p *= 1 + s.patch * 0.15;
  if (k !== 'zone' && s.burn) p *= 1 + s.burn * (s.patch || 1) / Math.max(1, s.dmg) * 0.3;
  for (const v of [s.vsWater, s.vsLand, s.vsElev, s.vsHeavy]) if (v) p *= 1 + (v - 1) * 0.5;
  if (s.parked) p *= 1 + s.parked * 0.8;
  if (s.move) p *= 1 + 0.15 * s.move;
  if (s.straight) p *= 1 + s.straight * 0.5;
  return p;
}
