// Eras, enemy roles and the 132 collectible finds (12 per era).
import type { EnemyDef, EraDef, EraId, ItemDef, Role, Tier } from '../types';
import { ERA_ORDER } from '../types';

export const ERAS: Record<EraId, EraDef> = {
  stone: { id: 'stone', year: '3500 BCE', maps: ['river_camp', 'reed_creek', 'orchard_path', 'stone_bend', 'last_harvest'], towers: ['sling', 'lookout', 'thorns', 'rockdrop'], support: 'workshop', road: 'dirt', landmark: 'granary', legendary: 'Harvest Tree' },
  bronze: { id: 'bronze', year: '1400 BCE', maps: ['clay_dock', 'canal_walk', 'copper_hill', 'low_fields', 'high_water'], towers: ['bow', 'reedtrap', 'firepot', 'canal'], support: 'storehouse', road: 'clay', landmark: 'dock', legendary: 'Bird Dock' },
  ancient: { id: 'ancient', year: '150 CE', maps: ['old_road', 'stone_road', 'east_market', 'twin_roads', 'city_gate'], towers: ['roadguard', 'shieldwall', 'bolt', 'flag'], support: 'guardpost', road: 'paved', landmark: 'arches', legendary: 'Grand Arch' },
  norse: { id: 'norse', year: '900 CE', maps: ['birch_shore', 'boat_shed', 'barley_field', 'rune_ford', 'dragon_raid'], towers: ['axethrower', 'shieldring', 'longship', 'beacon'], support: 'longhouse', road: 'dirt', landmark: 'mead_hall', legendary: 'Dragon Hall' },
  middle: { id: 'middle', year: '1300 CE', maps: ['orchard_wall', 'mill_creek', 'west_bank', 'toll_bridge', 'castle_siege'], towers: ['archer', 'gatehouse', 'tarpit', 'catapult'], support: 'watermill', road: 'cobble', landmark: 'wall', legendary: 'Golden Mill' },
  renaissance: { id: 'renaissance', year: '1500 CE', maps: ['lemon_grove', 'water_wheel', 'vineyard_lane', 'shop_bridge', 'carnival_night'], towers: ['loggia', 'pikesquare', 'sunmirror', 'fireworks'], support: 'printhouse', road: 'paved', landmark: 'dome', legendary: 'Great Dome' },
  sail: { id: 'sail', year: '1650 CE', maps: ['port_office', 'dry_dock', 'salt_yard', 'canal_gate', 'night_fleet'], towers: ['dockguard', 'volley', 'cannon', 'chaingate'], support: 'dockcrane', road: 'plank', landmark: 'light', legendary: 'Tide Clock' },
  steam: { id: 'steam', year: '1880 CE', maps: ['brick_yard', 'rail_pass', 'pump_street', 'train_yard', 'last_train'], towers: ['crewhouse', 'steampress', 'railcart', 'signalbox'], support: 'trainshed', road: 'gravel', landmark: 'station', legendary: 'Grand Station' },
  jazz: { id: 'jazz', year: '1925 CE', maps: ['bandstand_park', 'boathouse', 'victory_garden', 'streetcar_line', 'air_show'], towers: ['hangar', 'klaxon', 'fireengine', 'mooringmast'], support: 'garage', road: 'asphalt', landmark: 'theatre', legendary: 'Grand Theatre' },
  modern: { id: 'modern', year: '2000 CE', maps: ['ring_road', 'stadium', 'east_station', 'crossroads', 'blackout'], towers: ['patrolcar', 'spotlight', 'skyguard', 'radio'], support: 'controlroom', road: 'asphalt', landmark: 'hall', legendary: 'River Stage' },
  future: { id: 'future', year: '2180 CE', maps: ['roof_garden', 'sky_bridge', 'river_park', 'sea_wall', 'sky_city'], towers: ['drone', 'pulse', 'laser', 'rail'], support: 'powerhub', road: 'smart', landmark: 'archive', legendary: 'Sky Garden' },
};

export const eraIndex = (e: EraId) => ERA_ORDER.indexOf(e);
/**
 * Difficulty / price step per era. The first eight eras keep the steps they had before the Norse Age, Renaissance and
 * Jazz Age were inserted (their place in ERA_ORDER moved, their numbers did not); the inserted eras sit halfway
 * between their neighbours. Used for balance targets and Valley Builder prices instead of the position in ERA_ORDER.
 */
export const ERA_STEP: Record<EraId, number> = { stone: 0, bronze: 1, ancient: 2, norse: 2.5, middle: 3, renaissance: 3.5, sail: 4, steam: 5, jazz: 5.5, modern: 6, future: 7 };
export const MAP_ERA: Record<string, EraId> = {};
for (const e of ERA_ORDER) for (const m of ERAS[e].maps) MAP_ERA[m] = e;
export const ALL_MAP_IDS: string[] = ERA_ORDER.flatMap((e) => ERAS[e].maps);

/** Base enemy numbers before the map's balance multiplier. */
export const ENEMY: Record<Role, EnemyDef> = {
  runner: { role: 'runner', hp: 30, speed: 56, leak: 1, power: 1, size: 1 },
  scout: { role: 'scout', hp: 17, speed: 84, leak: 1, power: 0, size: 0.85 },
  guard: { role: 'guard', hp: 78, speed: 44, leak: 1, power: 2, size: 1.15, armor: 3 },
  heavy: { role: 'heavy', hp: 230, speed: 30, leak: 3, power: 4, size: 1.5, armor: 8 },
  courier: { role: 'courier', hp: 38, speed: 62, leak: 1, power: 1, size: 1 },
  boss: { role: 'boss', hp: 1500, speed: 21, leak: 10, power: 10, size: 2.3, armor: 10 },
};
export const GUARD_AURA = 46;      // world px
export const GUARD_SHIELD = 0.65;  // damage factor for units near a guard
export const MARK_BONUS = 1.3;
export const BOSS_AURA = 85;
export const BOSS_HASTE = 1.25;
export const FORMATION_R = 60;
export const FORMATION_SHIELD = 0.7;

// ── Combat rules (one source of truth; the sim reads only these) ─────────────
/** Every hit keeps at least this share of its damage, however thick the armor. */
export const ARMOR_FLOOR = 0.3;
/** Fastest walking speed (world px / s) that still counts as normal; above it a role is 'fast' in previews. */
export const FAST_SPEED = 70;
/** Seconds a unit cannot be stunned again after a stun ends (bosses x1.5). */
export const STUN_IMMUNE = 2;
/** Slows never take a unit below this share of its speed. */
export const SLOW_FLOOR = 0.3;
/** Push-back a unit can take before it stops moving back; the running total halves every PUSH_HALF seconds. */
export const PUSH_CAP = 440;
export const PUSH_HALF = 4;
/** A push never takes a unit back more than this share of the way it has walked. */
export const PUSH_SHARE = 0.6;
/** A unit with no forward progress for this long leaks (a wave can always end). */
export const STUCK_LEAK = 60;
/** Seconds after its start a wave's remaining units leak, as a last-resort limit. */
export const WAVE_LIMIT = 480;
/** Enemy toughness on the first three waves of every story map (a gentle start). */
export const EARLY_WAVE_HP = [0.65, 0.8, 0.95];
/** Boats set out at least this far apart (world px per unit of size), so a fleet reads as separate hulls, not one stack. */
export const BOAT_GAP = 60;

/** How enemy toughness grows from era to era (income and tower power grow with it). */
export const ERA_HP: Record<EraId, number> = { stone: 1, bronze: 1.1, ancient: 1.2, norse: 1.27, middle: 1.35, renaissance: 1.4, sail: 1.45, steam: 1.6, jazz: 1.7, modern: 1.8, future: 2.2 };
export const ERA_ECON: Record<EraId, { start: number; grant: number }> = {
  stone: { start: 240, grant: 80 }, bronze: { start: 270, grant: 90 }, ancient: { start: 300, grant: 95 }, norse: { start: 320, grant: 98 }, middle: { start: 340, grant: 100 },
  renaissance: { start: 370, grant: 108 }, sail: { start: 400, grant: 115 }, steam: { start: 460, grant: 130 }, jazz: { start: 490, grant: 140 }, modern: { start: 520, grant: 150 }, future: { start: 600, grant: 170 },
};

const TIER_OF_INDEX: Tier[] = ['common', 'common', 'common', 'common', 'common', 'rare', 'rare', 'rare', 'rare', 'epic', 'epic', 'legendary'];
/** Display slot per item index. Finishes that change battle visuals are 'trim' (tower pennants) and 'crew' (blocking crews). */
const SLOTS: Record<EraId, string[]> = {
  stone: ['civic1', 'civic2', 'civic3', 'civic4', 'civic5', 'trim', 'fence', 'roof', 'crew', 'scene1', 'scene2', 'landmark'],
  bronze: ['civic1', 'civic2', 'civic3', 'civic4', 'civic5', 'trim', 'craft', 'crew', 'boat', 'scene1', 'scene2', 'landmark'],
  ancient: ['civic1', 'civic2', 'civic3', 'civic4', 'civic5', 'trim', 'crew', 'roof', 'arch', 'scene1', 'scene2', 'landmark'],
  norse: ['civic1', 'civic2', 'civic3', 'civic4', 'civic5', 'boat', 'trim', 'roof', 'crew', 'scene1', 'scene2', 'landmark'],
  middle: ['civic1', 'civic2', 'civic3', 'civic4', 'civic5', 'trim', 'crew', 'craft', 'roof', 'scene1', 'scene2', 'landmark'],
  renaissance: ['civic1', 'civic2', 'civic3', 'civic4', 'civic5', 'trim', 'boat', 'crew', 'craft', 'scene1', 'scene2', 'landmark'],
  sail: ['civic1', 'civic2', 'civic3', 'civic4', 'civic5', 'craft', 'crew', 'trim', 'boat', 'scene1', 'scene2', 'landmark'],
  steam: ['civic1', 'civic2', 'civic3', 'civic4', 'civic5', 'craft', 'trim', 'crew', 'roof', 'scene1', 'scene2', 'landmark'],
  jazz: ['civic1', 'civic2', 'civic3', 'civic4', 'civic5', 'trim', 'craft', 'stage', 'boat', 'scene1', 'scene2', 'landmark'],
  modern: ['civic1', 'civic2', 'civic3', 'civic4', 'civic5', 'trim', 'craft', 'roof', 'boat', 'scene1', 'scene2', 'landmark'],
  future: ['civic1', 'civic2', 'civic3', 'civic4', 'civic5', 'trim', 'craft', 'boat', 'crew', 'scene1', 'scene2', 'landmark'],
};
/** Colour a finish gives to pennants / crews in battle. */
export const FINISH_COLOR: Record<string, string> = {
  stone_5: '#d8432e', stone_8: '#4f9a4a', bronze_5: '#c98a2b', bronze_7: '#d8432e', ancient_5: '#f4efe6', ancient_6: '#2f6fd0',
  middle_5: '#2f6fd0', middle_6: '#e8b021', sail_7: '#d9a441', sail_6: '#2f5fd0', steam_6: '#b5432e', steam_7: '#2f6fd0',
  modern_5: '#e8452e', future_5: '#f6f3ee', future_8: '#f08a24',
  norse_6: '#c8432e', norse_8: '#8a6a4a', renaissance_5: '#d98a7a', renaissance_7: '#2f5fd0', jazz_5: '#2a9d8f',
};

export const ITEMS: ItemDef[] = [];
for (const era of ERA_ORDER) {
  for (let i = 0; i < 12; i++) {
    const tier = TIER_OF_INDEX[i];
    ITEMS.push({ id: `${era}_${i}`, era, tier, index: i, slot: SLOTS[era][i], kind: tier === 'common' ? 'civic' : tier === 'rare' ? 'finish' : tier === 'epic' ? 'scene' : 'landmark' });
  }
}
export const ITEM: Record<string, ItemDef> = Object.fromEntries(ITEMS.map((i) => [i.id, i]));
export const itemsOfEra = (era: EraId) => ITEMS.filter((i) => i.era === era);

/** Default pennant / crew colours per era when no finish is equipped. */
export const ERA_COLOR: Record<EraId, { trim: string; crew: string; enemy: string; enemy2: string }> = {
  stone: { trim: '#e0703a', crew: '#c9773a', enemy: '#a8553a', enemy2: '#56301f' },
  bronze: { trim: '#2f8fa8', crew: '#b9652f', enemy: '#8f4a3a', enemy2: '#4a2a22' },
  ancient: { trim: '#c2372f', crew: '#c2372f', enemy: '#6f7d8f', enemy2: '#3f4a5c' },
  norse: { trim: '#b8432e', crew: '#3a6ea5', enemy: '#7a6a58', enemy2: '#3e3328' },
  middle: { trim: '#d8432e', crew: '#d8432e', enemy: '#7c8494', enemy2: '#4a4f5e' },
  renaissance: { trim: '#2f5fd0', crew: '#d8a42e', enemy: '#8a4a5a', enemy2: '#4a2a33' },
  sail: { trim: '#28507a', crew: '#28507a', enemy: '#8a5a3c', enemy2: '#4b3327' },
  steam: { trim: '#2f7a55', crew: '#3a6ea5', enemy: '#6b5a4e', enemy2: '#3b322d' },
  jazz: { trim: '#2a9d8f', crew: '#c8432e', enemy: '#5f6a7a', enemy2: '#33394a' },
  modern: { trim: '#f08a24', crew: '#2f6fd0', enemy: '#6f7a66', enemy2: '#3e4638' },
  future: { trim: '#f08a24', crew: '#f6c12e', enemy: '#7d8a6a', enemy2: '#3f463a' },
};
