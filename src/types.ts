// Shared types for Stone to Sky. IDs here are stable save keys: never rename them.

export type EraId = 'stone' | 'bronze' | 'ancient' | 'norse' | 'middle' | 'renaissance' | 'sail' | 'steam' | 'jazz' | 'modern' | 'future';
/** Chronological order. Norse Age, Renaissance and Jazz Age were inserted in save v5 (see meta/save.ts migrate). */
export const ERA_ORDER: EraId[] = ['stone', 'bronze', 'ancient', 'norse', 'middle', 'renaissance', 'sail', 'steam', 'jazz', 'modern', 'future'];
/** The eras added after the first release, in the middle of history. */
export const INSERTED_ERAS: EraId[] = ['norse', 'renaissance', 'jazz'];

export type Tier = 'common' | 'rare' | 'epic' | 'legendary';
export const TIERS: Tier[] = ['common', 'rare', 'epic', 'legendary'];
export const TIER_WEIGHT: Record<Tier, number> = { common: 55, rare: 30, epic: 12, legendary: 3 };

export type Role = 'runner' | 'guard' | 'scout' | 'heavy' | 'courier' | 'boss';
export type Priority = 'first' | 'strong' | 'crowd';
export type TowerKind = 'shot' | 'zone' | 'burst' | 'block' | 'beam' | 'patrol' | 'line' | 'support';
export type Lane = 'land' | 'water' | 'elev';

/** Numbers that describe a tower at one level. Units: world px, seconds, hit points. */
export interface TStats {
  range: number;
  dmg: number;       // per hit, or per second for zone / beam / patrol / block
  cd: number;        // seconds between attacks, or respawn time for block crews
  burst?: number;    // shots per volley
  crews?: number;    // separate targets per volley
  stagger?: number;  // stun seconds on hit
  splash?: number;   // splash radius around the hit
  push?: number;     // knock back along the road
  slow?: number;     // speed factor while slowed (0.5 = half speed)
  slowT?: number;    // slow duration after leaving / after hit
  burn?: number;     // damage per second
  burnT?: number;
  mark?: number;     // mark seconds (marked units take more damage)
  radius?: number;   // zone / burst radius
  hold?: number;     // enemies one guard can hold, or hold seconds for traps
  guards?: number;   // guards / patrol units
  ghp?: number;      // guard stamina
  ramp?: number;     // beam bonus gained per second on one target
  rampMax?: number;
  delay?: number;    // seconds before a burst lands
  patch?: number;    // seconds a burning / sticky patch stays
  uses?: number;     // uses per wave
  pierce?: number;   // enemies a line shot can pass through
  lineBonus?: number;// extra damage per extra enemy on the line
  straight?: number; // bonus on straight roads
  vsFast?: number; vsHeavy?: number; vsWater?: number; vsLand?: number; vsElev?: number;
  links?: number;    // support links
  speed?: number;    // patrol speed
  fly?: boolean;     // patrol ignores roads
  pulse?: boolean;   // burst fires around itself on a fixed rhythm
  move?: number;     // free moves per planning break (rail cart)
  parked?: number;   // bonus after staying a full wave
  global?: boolean;  // block crews deploy anywhere on the map
  beams?: number;    // simultaneous beam targets
  ap?: number;       // armor piercing: armor points ignored per hit (see armorOf in sim/battle.ts)
  chain?: number;    // a hit jumps on to this many nearby enemies at reduced damage
}

/** Keys the sim reports when a final upgrade does its special thing. */
/** Wave-preview and new-enemy-card badges. */
export type Badge = 'armored' | 'fast' | 'boss' | 'boat';

export type ProofKey = 'crew2' | 'stagger' | 'hit' | 'slowed' | 'held' | 'multi3' | 'push' | 'burn' | 'marked' | 'ramp' | 'pierce3' | 'kill' | 'far' | 'burst2' | 'moved' | 'parked' | 'held2';

export type NumStat = Exclude<keyof TStats, 'fly' | 'pulse' | 'global'>;
/** A change to tower numbers: `set` replaces, `mul` multiplies. */
export interface Mod { set?: Partial<TStats>; mul?: Partial<Record<NumStat, number>> }

export interface FinalDef {
  id: string;            // `${towerId}_a` | `${towerId}_b`
  mods: Mod;
  proof: ProofKey;       // what counts as "used its effect"
  proofN: number;        // how many times in one battle
}

export interface TowerDef {
  id: string;
  era: EraId;
  slot: number;          // 0-3 combat towers in unlock order, 4 = support
  kind: TowerKind;
  cost: number; upCost: number; finalCost: number;
  base: TStats;
  up: Mod;
  finals: FinalDef[];    // two for combat towers, none for supports
  hits: Lane[];          // which lanes it can reach
  proj: string;          // projectile / effect style for the renderer
  material: 'wood' | 'clay' | 'stone' | 'iron' | 'steel' | 'tech';
  support?: 'workshop' | 'storehouse' | 'guardpost' | 'watermill' | 'dockcrane' | 'trainshed' | 'controlroom' | 'powerhub';
}

export interface EnemyDef {
  role: Role;
  hp: number; speed: number; leak: number;
  power: number;         // how fast it wears down a blocking crew
  size: number;
  armor?: number;        // armor points (era-scaled in the sim); every hit keeps at least 30%
}

export type Pt = [number, number];

export interface RouteDef {
  id: string;
  pts: Pt[];
  water?: [number, number][];  // [fromFraction, toFraction] stretches travelled by boat
  elev?: [number, number][];   // raised stretches
  forks?: { at: number; to: string; toAt: number }[]; // fractions along this route / the other route
}

export interface SiteDef { id: string; x: number; y: number; rail?: boolean; group?: string }

export type ProjectType = 'sites' | 'link' | 'slow' | 'supply' | 'wall' | 'hazard' | 'range';
export interface ProjectDef {
  id: string;            // stable payout id part
  type: ProjectType;
  x: number; y: number;  // where the building appears
  sites?: string[];      // sites it opens
  route?: string; from?: number; to?: number; // stretch for slow / hazard
  amount?: number;
  icon: string;
}

export interface WaveGroup { t: number; role: Role; n: number; gap: number; route: string; hpMul?: number; formation?: boolean }
export interface WaveDef { groups: WaveGroup[]; note?: string; routes?: string[]; blackout?: string; tide?: number }

export type MapSlot = 'arrival' | 'districtA' | 'districtB' | 'next' | 'finale';
export type ChallengeType = 'maxTowers' | 'noSell' | 'noLeak3' | 'oneKind' | 'noSupport' | 'spend' | 'noFinal' | 'fast';
export interface StarChallenge { type: ChallengeType; n?: number }

export interface MapDef {
  id: string;
  era: EraId;
  slot: MapSlot;
  cam: { x: number; y: number; w: number; h: number };
  routes: RouteDef[];
  sites: SiteDef[];
  gate: { x: number; y: number; painted?: boolean };
  start: number; grant: number; health: number;
  waves: WaveDef[];
  projects?: [ProjectDef, ProjectDef];
  projectAfter?: number;         // wave index after which the choice appears
  challenge: StarChallenge;
  rule?: string;                 // era / finale rule id
  hpMul: number;                 // balance multiplier
  lesson?: boolean;
  channels?: { id: string; route: string; from: number; to: number }[];
  blackoutZones?: { id: string; x: number; y: number; r: number }[];
  boss?: { hp: number; pauses?: number[]; spawn?: WaveGroup[]; split?: boolean };
  /** Jazz Age streetcar crossings: while the car passes (every `period` s for `dur` s, shifted by `off`), units just
   *  before the crossing wait. `at` = fraction along `route`; x, y = where it is drawn. See Battle.crossWait. */
  crossings?: { id: string; route: string; at: number; period: number; dur: number; off: number; x: number; y: number }[];
}

export interface ItemDef {
  id: string;            // `${era}_${index}`
  era: EraId; tier: Tier; index: number;
  slot: string;          // 'skin' (tower cosmetic)
  kind: 'civic' | 'finish' | 'scene' | 'landmark'; // legacy names of the rarity bands
  towers: string[];      // tower ids this skin dresses (equipping it sets all of them)
}

export interface EraDef {
  id: EraId;
  year: string;
  maps: string[];        // arrival, districtA, districtB, next, finale
  towers: string[];      // four combat towers in unlock order
  support: string;
  road: 'dirt' | 'clay' | 'paved' | 'cobble' | 'plank' | 'gravel' | 'asphalt' | 'smart';
  landmark: string;
  legendary: string;
}
