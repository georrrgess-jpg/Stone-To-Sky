// Permanent progress: versioned save, unlock rules, stars, tower progress and River Chests.
// Everything here is pure data + functions so it can be tested without a browser.
// Battle snapshots live beside (never inside) the reward records.
import type { EraId, Tier } from '../types';
import { ERA_ORDER, INSERTED_ERAS, TIERS, TIER_WEIGHT } from '../types';
import { ERAS, ITEM, MAP_ERA, itemsOfEra } from '../data/eras';
import { MAPS } from '../data/maps';
import { TOWER } from '../data/towers';
import { ValleyState, bankHarvest, dayKey, emptyValley, eraUnlocked, festBonus, normValley, track } from './valley';

export const SAVE_VERSION = 6;
export const SAVE_KEY = 'stone-to-sky.save';
export const CHEST_CAP = 12;

export interface MapRecord { wins: number; stars: [boolean, boolean, boolean]; projects: number[]; show: number; best?: { health: number; spent: number } }
export interface Pending { n: number; item: string; viewed: boolean }
export interface ChestState { unopened: number; opened: number; owned: string[]; replay: number; replayPaid: number; pin: string; pending: Pending | null; log: { n: number; item: string }[] }
export interface RunState { era: EraId; maps: string[]; leg: number; boons: string[]; retries: number; health: number; spent: number; offer: string[] }
export interface RunRecord { done: boolean; best?: { health: number; spent: number; date: string }; clean?: { health: number; spent: number; date: string } }
export interface Settings { music: number; sfx: number; mute: boolean; /** Music and Sounds switches (settings page) */ musicOn: boolean; sfxOn: boolean; reduced: boolean; contrast: boolean; fast: boolean; haptics: boolean; pauseInspect: boolean }
export interface Save {
  v: number;
  created: number;
  maps: Record<string, MapRecord>;
  towers: string[];
  proofs: Record<string, boolean>;      // final upgrade id -> used its effect in a win
  tests: Record<string, boolean>;       // tower id -> test passed
  payouts: Record<string, boolean>;     // chest source ids already credited
  chests: Record<string, ChestState>;
  equipped: Record<string, string>;     // `skin:${towerId}` -> item id
  runs: Record<string, RunRecord>;
  run: RunState | null;
  weekly: { stamps: string[]; best: Record<string, { health: number; spent: number }> };
  landmark: Record<string, number>;     // era -> chosen finish (0 | 1)
  seen: Record<string, boolean>;
  goal: string;
  era: EraId;
  settings: Settings;
  valley: ValleyState;                  // Valley Builder: Harvest, plots, daily basket and tasks (meta/valley.ts)
  /** Eras kept open by the v5 migration for players who had reached them before the Norse Age, Renaissance and
   *  Jazz Age were inserted (they no longer wait for the inserted era's finale). Empty for new players. */
  eraPass: EraId[];
  /** Inserted eras a migrated player was already past: shown as new on the timeline until seen (markEraSeen). */
  newEras: EraId[];
  battle: unknown | null;               // { st, snapshot, mid } of an interrupted match
}

export type Reward =
  | { kind: 'building'; map: string }
  | { kind: 'tower'; tower: string }
  | { kind: 'map'; map: string }
  | { kind: 'era'; era: EraId }
  | { kind: 'badge'; era: EraId }
  | { kind: 'star'; index: number }
  | { kind: 'chest'; era: EraId; source: string }
  | { kind: 'banner'; tower: string }
  | { kind: 'mastery'; tower: string }
  | { kind: 'bothPlans'; map: string }
  | { kind: 'replay'; era: EraId; n: number }
  | { kind: 'run'; era: EraId; record: boolean }
  | { kind: 'stamp'; id: string; set: boolean }
  | { kind: 'starGoal'; era: EraId; n: number };

const emptyChest = (): ChestState => ({ unopened: 0, opened: 0, owned: [], replay: 0, replayPaid: 0, pin: '', pending: null, log: [] });

export function newSave(): Save {
  const chests: Record<string, ChestState> = {};
  for (const e of ERA_ORDER) chests[e] = emptyChest();
  return {
    v: SAVE_VERSION, created: Date.now(), maps: {}, towers: ['sling', 'lookout'], proofs: {}, tests: {}, payouts: {}, chests, equipped: {},
    runs: {}, run: null, weekly: { stamps: [], best: {} }, landmark: {}, seen: {}, goal: '', era: 'stone',
    settings: { music: 0.5, sfx: 0.8, mute: false, musicOn: true, sfxOn: true, reduced: false, contrast: false, fast: false, haptics: true, pauseInspect: false },
    valley: emptyValley(),
    eraPass: [], newEras: [],
    battle: null,
  };
}

/** Bring any older save up to the current shape. Never drops earned progress. */
export function migrate(raw: unknown): Save {
  const base = newSave();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, any>;
  let v = typeof r.v === 'number' ? r.v : 1;
  // v1 -> v2: `cleared: string[]` became per-map records; chest counts were plain numbers.
  if (v < 2) {
    const maps: Record<string, MapRecord> = {};
    for (const id of Array.isArray(r.cleared) ? (r.cleared as string[]) : []) maps[id] = { wins: 1, stars: [true, false, false], projects: [], show: 0 };
    r.maps = { ...maps, ...(r.maps || {}) };
    const chests: Record<string, ChestState> = {};
    for (const e of ERA_ORDER) {
      const old = (r.chests || {})[e];
      chests[e] = typeof old === 'number' ? { ...emptyChest(), unopened: old } : { ...emptyChest(), ...(old || {}) };
    }
    r.chests = chests;
    delete r.cleared;
    v = 2;
  }
  // v2 -> v3: replay track, weekly stamp book and separate landmark choice were added; a battle in
  // the old snapshot format cannot be resumed and is dropped (permanent progress is untouched).
  if (v < 3) {
    for (const e of ERA_ORDER) { const c = (r.chests || {})[e]; if (c && typeof c === 'object') { c.replay = c.replay || 0; c.replayPaid = c.replayPaid || 0; c.log = c.log || []; c.pending = c.pending || null; c.pin = c.pin || ''; } }
    r.weekly = r.weekly || { stamps: [], best: {} };
    r.landmark = r.landmark || {};
    r.battle = null;
    v = 3;
  }
  // v3 -> v4: the Valley Builder (Harvest, building plots, daily basket and tasks) starts empty.
  if (v < 4) { r.valley = r.valley || emptyValley(); v = 4; }
  // v4 -> v5: the Norse Age, Renaissance and Jazz Age were inserted between older eras. Every older era the player
  // had reached keeps its place (eraPass), so nothing they had is locked behind a new era's finale. An inserted era
  // opens like any other (its previous era's finale won), which for a player already past it is at once; those are
  // listed in newEras so the timeline can show them as new.
  if (v < 5) {
    const maps = r.maps && typeof r.maps === 'object' ? (r.maps as Record<string, { wins?: number }>) : {};
    const won = (id: string) => !!maps[id] && typeof maps[id] === 'object' && (maps[id].wins || 0) > 0;
    const old = ERA_ORDER.filter((e) => !INSERTED_ERAS.includes(e));
    const pass = new Set<EraId>(Array.isArray(r.eraPass) ? r.eraPass : []);
    old.forEach((e, i) => { if (i > 0 && (won(ERAS[old[i - 1]].maps[4]) || ERAS[e].maps.some(won))) pass.add(e); });
    r.eraPass = ERA_ORDER.filter((e) => pass.has(e));
    r.newEras = INSERTED_ERAS.filter((e) => { const i = ERA_ORDER.indexOf(e); return won(ERAS[ERA_ORDER[i - 1]].maps[4]) && !ERAS[e].maps.some(won); });
    v = 5;
  }
  // v5 -> v6: chest finds became tower skins; old equipped decorations are worn as skins (normEquipped), nothing is refunded.
  if (v < 6) v = 6;
  const s: Save = { ...base, ...r, v: SAVE_VERSION } as Save;
  s.settings = { ...base.settings, ...(r.settings || {}) };
  // saves from before the separate Music and Sounds switches: an old full mute turns both off
  { const rs = (r.settings || {}) as Partial<Settings>; if (typeof rs.musicOn !== 'boolean') s.settings.musicOn = !s.settings.mute; if (typeof rs.sfxOn !== 'boolean') s.settings.sfxOn = !s.settings.mute; }
  s.valley = normValley(r.valley);
  // A damaged field falls back to its default instead of costing the whole save.
  const isObj = (x: unknown) => !!x && typeof x === 'object' && !Array.isArray(x);
  for (const k of ['maps', 'proofs', 'tests', 'payouts', 'equipped', 'runs', 'landmark', 'seen'] as const) if (!isObj(s[k])) (s as any)[k] = base[k];
  if (!isObj(s.weekly) || !Array.isArray(s.weekly.stamps) || !isObj(s.weekly.best)) s.weekly = base.weekly;
  if (!Array.isArray(s.towers)) s.towers = base.towers;
  s.chests = { ...base.chests };
  for (const e of ERA_ORDER) {
    const old = (r.chests || {})[e];
    s.chests[e] = { ...emptyChest(), ...(isObj(old) ? old : {}) };
    if (!Array.isArray(s.chests[e].owned)) s.chests[e].owned = [];
    if (!Array.isArray(s.chests[e].log)) s.chests[e].log = [];
    if (typeof s.chests[e].unopened !== 'number' || !(s.chests[e].unopened >= 0)) s.chests[e].unopened = 0;
  }
  // Repair anything that points at content that no longer exists.
  for (const id of Object.keys(s.maps)) if (!MAPS[id] || !isObj(s.maps[id]) || !Array.isArray(s.maps[id].stars)) delete s.maps[id];
  s.towers = Array.from(new Set([...(s.towers || []), 'sling', 'lookout'])).filter((id) => TOWER[id]);
  for (const e of ERA_ORDER) {
    const c = s.chests[e];
    c.owned = Array.from(new Set(c.owned.filter((id) => ITEM[id] && ITEM[id].era === e)));
    c.opened = c.owned.length;
    c.unopened = Math.max(0, Math.min(c.unopened, CHEST_CAP - c.owned.length));
    if (c.pending && !c.owned.includes(c.pending.item)) c.pending = null;
  }
  normEquipped(s);
  if (!ERA_ORDER.includes(s.era)) s.era = 'stone';
  s.eraPass = Array.isArray(s.eraPass) ? ERA_ORDER.filter((e) => s.eraPass.includes(e) && e !== 'stone') : [];
  s.newEras = Array.isArray(s.newEras) ? INSERTED_ERAS.filter((e) => s.newEras.includes(e)) : [];
  if (s.battle && !resumable(s.battle)) s.battle = null;
  grantUnlocks(s);
  return s;
}

// ── Storage ──────────────────────────────────────────────────────────────────
/** A saved battle can only be resumed while it is still being played (planning or a wave). */
export function resumable(battle: unknown): boolean {
  const st = battle && typeof battle === 'object' ? (battle as { st?: { phase?: unknown } }).st : null;
  return !!st && typeof st === 'object' && (st.phase === 'plan' || st.phase === 'wave');
}
let memory: string | null = null;
export function loadSave(): Save {
  let text: string | null = null;
  try { text = localStorage.getItem(SAVE_KEY); } catch { text = memory; }
  if (!text) return newSave();
  try { return migrate(JSON.parse(text)); } catch { return newSave(); }
}
export function persist(s: Save): boolean {
  // a won or lost battle is never kept: Resume would open a finished match with no way on
  if (s.battle && !resumable(s.battle)) s.battle = null;
  const text = JSON.stringify(s);
  memory = text;
  try { localStorage.setItem(SAVE_KEY, text); return true; } catch { return false; }
}
export function eraseSave() { memory = null; try { localStorage.removeItem(SAVE_KEY); } catch { /* storage unavailable */ } }

// ── Unlock rules ─────────────────────────────────────────────────────────────
export const cleared = (s: Save, map: string) => !!s.maps[map] && s.maps[map].wins > 0;
/** Whether an era can be played (see eraUnlocked in meta/valley.ts: chain of finales, or kept open by the v5 migration). */
export function eraOpen(s: Save, era: EraId): boolean { return eraUnlocked(s, era); }
/** An inserted era the player was already past when it arrived, not yet looked at (timeline "new" marker). */
export const eraIsNew = (s: Save, era: EraId) => s.newEras.includes(era) && eraOpen(s, era);
/** The player has looked at a new era (timeline or its first map): drop its "new" marker. */
export function markEraSeen(s: Save, era: EraId) { s.newEras = s.newEras.filter((e) => e !== era); }
export function mapOpen(s: Save, map: string): boolean {
  const era = MAP_ERA[map];
  if (!eraOpen(s, era)) return false;
  const m = ERAS[era].maps;
  const i = m.indexOf(map);
  if (i === 0) return true;
  if (i === 1 || i === 2) return cleared(s, m[0]);
  if (i === 3) return cleared(s, m[1]) || cleared(s, m[2]);
  return cleared(s, m[3]);
}
/** Towers a player has when arriving at a map for the first time (used for balance checks). */
export function arrivalRoster(map: string): string[] {
  const era = MAP_ERA[map];
  const e = ERAS[era];
  const i = e.maps.indexOf(map);
  if (i === 0) return e.towers.slice(0, 2);
  if (i <= 2) return [...e.towers.slice(0, 3), e.support];
  return [...e.towers, e.support];
}
/** Towers the player may bring to a map right now. */
export function rosterFor(s: Save, map: string): string[] {
  const e = ERAS[MAP_ERA[map]];
  return [...e.towers, e.support].filter((id) => s.towers.includes(id));
}
/** Apply every guaranteed unlock the save has earned. Returns what was newly added. */
export function grantUnlocks(s: Save): string[] {
  const added: string[] = [];
  const add = (id: string) => { if (!s.towers.includes(id)) { s.towers.push(id); added.push(id); } };
  for (const era of ERA_ORDER) {
    if (!eraOpen(s, era)) continue;
    const e = ERAS[era];
    add(e.towers[0]); add(e.towers[1]);
    if (cleared(s, e.maps[0])) { add(e.towers[2]); add(e.support); }
    if (cleared(s, e.maps[1]) || cleared(s, e.maps[2])) add(e.towers[3]);
  }
  return added;
}
/** An inserted era that a migrated player had already gone past (a later era is kept open by eraPass). */
export function eraBehind(s: Save, era: EraId): boolean {
  if (!INSERTED_ERAS.includes(era) || !Array.isArray(s.eraPass)) return false;
  return ERA_ORDER.slice(ERA_ORDER.indexOf(era) + 1).some((e) => s.eraPass.includes(e));
}
/** The next story map to play, or '' when the campaign is complete. */
export function nextStoryMap(s: Save): string {
  // a migrated player's own campaign comes first; inserted eras they were already past come after it. "Past" is read
  // from eraPass (fixed by the v5 migration), not from newEras, so merely looking at a new era never moves Play.
  const order = [...ERA_ORDER.filter((e) => !eraBehind(s, e)), ...ERA_ORDER.filter((e) => eraBehind(s, e))];
  for (const era of order) {
    if (!eraOpen(s, era)) continue;
    const m = ERAS[era].maps;
    if (!cleared(s, m[0])) return m[0];
    if (!cleared(s, m[1]) && !cleared(s, m[2])) return m[1];
    if (!cleared(s, m[3])) return m[3];
    if (!cleared(s, m[4])) return m[4];
  }
  return '';
}
export function eraStars(s: Save, era: EraId): number {
  let n = 0;
  for (const id of ERAS[era].maps) if (s.maps[id]) n += s.maps[id].stars.filter(Boolean).length;
  return n;
}
export const hasBadge = (s: Save, era: EraId) => cleared(s, ERAS[era].maps[4]);
export function hasBanner(s: Save, tower: string): boolean {
  const d = TOWER[tower];
  return d.finals.length === 2 && !!s.proofs[d.finals[0].id] && !!s.proofs[d.finals[1].id];
}

// ── Chests ───────────────────────────────────────────────────────────────────
export function chestRoom(s: Save, era: EraId): number { const c = s.chests[era]; return CHEST_CAP - c.owned.length - c.unopened; }
/** Credit one chest for a unique completion id. Returns true when a chest was actually added. */
export function credit(s: Save, era: EraId, payoutId: string): boolean {
  if (s.payouts[payoutId]) return false;
  s.payouts[payoutId] = true;
  if (chestRoom(s, era) <= 0) return false; // milestone is still marked complete
  s.chests[era].unopened++;
  return true;
}
export const unowned = (s: Save, era: EraId) => itemsOfEra(era).filter((i) => !s.chests[era].owned.includes(i.id));
/** Which opening comes next (1-12). */
export const openingNumber = (s: Save, era: EraId) => s.chests[era].owned.length + 1;
export const isPick = (s: Save, era: EraId) => openingNumber(s, era) === 6;
export interface OddsRow { tier: Tier; p: number; each: number; items: string[] }
/** Live odds for the next ordinary opening: tier weights among tiers that still hold unowned items. */
export function chestOdds(s: Save, era: EraId): OddsRow[] {
  const left = unowned(s, era);
  const rows = TIERS.map((tier) => ({ tier, items: left.filter((i) => i.tier === tier).map((i) => i.id) })).filter((r) => r.items.length);
  const sum = rows.reduce((a, r) => a + TIER_WEIGHT[r.tier], 0);
  return rows.map((r) => ({ tier: r.tier, items: r.items, p: TIER_WEIGHT[r.tier] / sum, each: TIER_WEIGHT[r.tier] / sum / r.items.length }));
}
/**
 * Open one chest. The debit, the item and its unviewed flag are written together and saved
 * before any reveal plays. Calling again while a reveal is pending returns the same result.
 * Opening six needs `pick`; without it nothing changes and null is returned.
 */
export function openChest(s: Save, era: EraId, rnd: () => number, pick?: string, save: (s: Save) => void = persist): Pending | null {
  const c = s.chests[era];
  if (c.pending && !c.pending.viewed) return c.pending;
  if (c.unopened <= 0) return null;
  const left = unowned(s, era);
  if (!left.length) return null;
  const n = c.owned.length + 1;
  let item: string;
  if (n === 6) {
    if (!pick || !left.some((i) => i.id === pick)) return null;
    item = pick;
  } else if (left.length === 1) item = left[0].id;
  else {
    const rows = chestOdds(s, era);
    let x = rnd();
    let row = rows[rows.length - 1];
    for (const r of rows) { if (x < r.p) { row = r; break; } x -= r.p; }
    item = row.items[Math.min(row.items.length - 1, Math.floor(rnd() * row.items.length))];
  }
  c.unopened--; c.opened = n; c.owned.push(item);
  c.pending = { n, item, viewed: false };
  c.log.push({ n, item });
  if (c.pin === item) c.pin = '';
  track(s, dayKey(Date.now()), 'chest', 1); // daily task
  save(s);
  return c.pending;
}
export function markViewed(s: Save, era: EraId, save: (s: Save) => void = persist) { const c = s.chests[era]; if (c.pending) { c.pending = null; save(s); } }
/** An unviewed reveal that was interrupted, if any. */
export function interruptedReveal(s: Save): { era: EraId; pending: Pending } | null {
  for (const e of ERA_ORDER) { const p = s.chests[e].pending; if (p && !p.viewed) return { era: e, pending: p }; }
  return null;
}
export const chestsReady = (s: Save) => ERA_ORDER.reduce((n, e) => n + s.chests[e].unopened, 0);
export function liveRandom(): number {
  try { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 4294967296; } catch { return Math.random(); }
}
export function seededRandom(seed: number): () => number {
  let a = seed | 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** Tower skins: `equipped['skin:<towerId>']` is the item id worn by that tower type (one skin per tower type). */
export const skinKey = (tower: string) => 'skin:' + tower;
/** Equip (or take off) a skin on every tower it dresses. */
export function equip(s: Save, itemId: string, on = true) {
  const it = ITEM[itemId];
  if (!it || !s.chests[it.era].owned.includes(itemId)) return;
  for (const tw of it.towers) { const k = skinKey(tw); if (on) s.equipped[k] = itemId; else if (s.equipped[k] === itemId) delete s.equipped[k]; }
}
/** Put a skin on one tower only ('' takes it off). */
export function equipOn(s: Save, tower: string, itemId: string) {
  const it = ITEM[itemId];
  if (!itemId) { delete s.equipped[skinKey(tower)]; return; }
  if (it && it.towers.includes(tower) && s.chests[it.era].owned.includes(itemId)) s.equipped[skinKey(tower)] = itemId;
}
export const isEquipped = (s: Save, itemId: string) => { const it = ITEM[itemId]; return !!it && it.towers.every((tw) => s.equipped[skinKey(tw)] === itemId); };
export const skinOf = (s: Save, tower: string): string => s.equipped[skinKey(tower)] || '';
/** Tower id -> worn skin id, for the battle renderer. */
export const skinMap = (s: Save): Record<string, string> => { const m: Record<string, string> = {}; for (const k of Object.keys(s.equipped)) if (k.startsWith('skin:')) m[k.slice(5)] = s.equipped[k]; return m; };
/** Owned skins that fit a tower, rarest first. */
export const skinsFor = (s: Save, tower: string) => (TOWER[tower] ? itemsOfEra(TOWER[tower].era) : []).filter((i) => i.towers.includes(tower) && s.chests[i.era].owned.includes(i.id)).sort((a, b) => b.index - a.index);
/** Rebuild `equipped` after load: v5 and older kept `era:slot` -> decoration; those finds are now skins and are worn where they fit (rarest wins). */
function normEquipped(s: Save) {
  const next: Record<string, string> = {}, legacy: string[] = [];
  for (const [k, id] of Object.entries(s.equipped)) {
    const it = ITEM[id as string];
    if (!it || !s.chests[it.era].owned.includes(id)) continue;
    if (k.startsWith('skin:')) { if (it.towers.includes(k.slice(5))) next[k] = id; } else legacy.push(id);
  }
  legacy.sort((a, b) => ITEM[b].index - ITEM[a].index);
  for (const id of legacy) for (const tw of ITEM[id].towers) if (!next[skinKey(tw)]) next[skinKey(tw)] = id;
  s.equipped = next;
}

/** Every way to earn a chest in an era, with whether it has been paid. */
export function chestSources(s: Save, era: EraId): { id: string; kind: 'map' | 'test' | 'other' | 'run' | 'stars'; ref: string; done: boolean }[] {
  const e = ERAS[era];
  return [
    ...e.maps.map((m) => ({ id: `clear:${m}`, kind: 'map' as const, ref: m, done: !!s.payouts[`clear:${m}`] })),
    ...e.towers.map((t) => ({ id: `test:${t}`, kind: 'test' as const, ref: t, done: !!s.payouts[`test:${t}`] })),
    { id: `other:${era}`, kind: 'other' as const, ref: era, done: !!s.payouts[`other:${era}`] },
    { id: `run:${era}`, kind: 'run' as const, ref: era, done: !!s.payouts[`run:${era}`] },
    { id: `stars10:${era}`, kind: 'stars' as const, ref: era, done: !!s.payouts[`stars10:${era}`] },
  ];
}

// ── Results ──────────────────────────────────────────────────────────────────
export interface Outcome {
  map: string; mode: 'story' | 'replay' | 'test' | 'run' | 'weekly' | 'preview';
  won: boolean; health: number; healthMax: number; project: number; supplies: number;
  stats: { leaks: { cost: number }[]; spent: number; sold: number; maxTowers: number; dupKind: boolean; usedSupport: boolean; finals: number; retries: number; proofs: Record<string, number>; kills?: number; early?: number };
  testTower?: string; challengeId?: string;
  /** Harvest inputs: a stable id for this battle (a later call for the same battle pays only the difference) and waves cleared */
  key?: string; wavesDone?: number;
}
export function challengeMet(o: Outcome): boolean {
  const m = MAPS[o.map];
  const c = m.challenge;
  const st = o.stats;
  switch (c.type) {
    case 'maxTowers': return st.maxTowers <= (c.n || 5);
    case 'noSell': return st.sold === 0;
    case 'noLeak3': return st.leaks.length <= 3;
    case 'oneKind': return !st.dupKind;
    case 'noSupport': return !st.usedSupport;
    case 'spend': return o.supplies >= (c.n || 100);
    case 'noFinal': return st.finals <= 1;
    case 'fast': return st.retries === 0;
  }
}
/** Stars a won battle earns for the Harvest win bonus (story / replay: the map's three stars; challenges count as two). */
export function starsEarned(o: Outcome): number {
  if (!o.won) return 0;
  if (o.mode !== 'story' && o.mode !== 'replay') return 2;
  return 1 + (o.health >= o.healthMax ? 1 : 0) + (challengeMet(o) ? 1 : 0);
}
function bankProofs(s: Save, o: Outcome, out: Reward[]) {
  for (const [fid, n] of Object.entries(o.stats.proofs)) {
    const tower = fid.slice(0, -2);
    const d = TOWER[tower];
    if (!d) continue;
    const f = d.finals.find((x) => x.id === fid);
    if (!f || n < f.proofN || s.proofs[fid]) continue;
    const had = hasBanner(s, tower);
    s.proofs[fid] = true;
    if (!had && hasBanner(s, tower)) out.push({ kind: 'banner', tower });
  }
}
/**
 * Bank a finished battle. Guaranteed unlocks are applied first, then chests are credited by
 * unique completion id, so the same milestone can never pay twice.
 */
export function applyOutcome(s: Save, o: Outcome, now = Date.now()): Reward[] {
  const out: Reward[] = [];
  // Harvest is banked for wins and losses alike (run legs in advanceRun); see meta/valley.ts
  if (o.mode !== 'run') bankHarvest(s, o, starsEarned(o), now);
  if (!o.won || o.mode === 'preview') return out;
  const era = MAP_ERA[o.map];
  const e = ERAS[era];
  bankProofs(s, o, out);
  if (o.mode === 'test' && o.testTower) {
    if (!s.tests[o.testTower]) { s.tests[o.testTower] = true; out.push({ kind: 'mastery', tower: o.testTower }); }
    if (credit(s, era, `test:${o.testTower}`)) out.push({ kind: 'chest', era, source: 'test' });
    return out;
  }
  if (o.mode === 'weekly' && o.challengeId) {
    const first = !s.weekly.stamps.includes(o.challengeId);
    if (first) s.weekly.stamps.push(o.challengeId);
    const b = s.weekly.best[o.challengeId];
    if (!b || o.health > b.health || (o.health === b.health && o.stats.spent < b.spent)) s.weekly.best[o.challengeId] = { health: o.health, spent: o.stats.spent };
    if (first) out.push({ kind: 'stamp', id: o.challengeId, set: s.weekly.stamps.length % 4 === 0 });
    return out;
  }
  if (o.mode === 'run') return out; // run legs are banked by advanceRun
  // story / replay
  const first = !cleared(s, o.map);
  const finaleDone = cleared(s, e.maps[4]);
  const rec = s.maps[o.map] || (s.maps[o.map] = { wins: 0, stars: [false, false, false], projects: [], show: 0 });
  const starsBefore = eraStars(s, era);
  rec.wins++;
  const earn = [true, o.health >= o.healthMax, challengeMet(o)];
  earn.forEach((ok, i) => { if (ok && !rec.stars[i]) { rec.stars[i] = true; out.push({ kind: 'star', index: i }); } });
  if (!rec.best || o.health > rec.best.health || (o.health === rec.best.health && o.stats.spent < rec.best.spent)) rec.best = { health: o.health, spent: o.stats.spent };
  if (o.project >= 0 && !rec.projects.includes(o.project)) {
    rec.projects.push(o.project);
    if (rec.projects.length === 1) rec.show = o.project;
    else { out.push({ kind: 'bothPlans', map: o.map }); if (credit(s, era, `other:${era}`)) out.push({ kind: 'chest', era, source: 'other' }); }
  }
  if (first) {
    out.unshift({ kind: 'building', map: o.map });
    for (const t of grantUnlocks(s)) out.push({ kind: 'tower', tower: t });
    const i = e.maps.indexOf(o.map);
    if (i === 0) { out.push({ kind: 'map', map: e.maps[1] }, { kind: 'map', map: e.maps[2] }); }
    else if ((i === 1 || i === 2) && !(cleared(s, e.maps[1]) && cleared(s, e.maps[2]))) out.push({ kind: 'map', map: e.maps[3] });
    else if (i === 3) out.push({ kind: 'map', map: e.maps[4] });
    else if (i === 4) {
      out.push({ kind: 'badge', era });
      const ni = ERA_ORDER.indexOf(era) + 1;
      if (ni < ERA_ORDER.length) out.push({ kind: 'era', era: ERA_ORDER[ni] });
    }
    if (credit(s, era, `clear:${o.map}`)) out.push({ kind: 'chest', era, source: 'clear' });
  } else if (finaleDone && o.mode === 'replay' && chestRoom(s, era) > 0) {
    // Full campaign replays after the finale: every third win pays a chest.
    const c = s.chests[era];
    c.replay++;
    if (festBonus(s, era)) c.replay++; // level-3 shrine: an extra step every second replay win
    out.push({ kind: 'replay', era, n: Math.min(3, c.replay) });
    if (c.replay >= 3) { c.replay = Math.max(0, c.replay - 3); c.replayPaid++; if (credit(s, era, `replay:${era}:${c.replayPaid}:${now}`)) out.push({ kind: 'chest', era, source: 'replay' }); }
  }
  const starsNow = eraStars(s, era);
  for (const goal of [6, 10, 15]) if (starsBefore < goal && starsNow >= goal) out.push({ kind: 'starGoal', era, n: goal });
  if (starsNow >= 10 && credit(s, era, `stars10:${era}`)) out.push({ kind: 'chest', era, source: 'stars' });
  return out;
}

// ── Three-map runs ───────────────────────────────────────────────────────────
export const BOONS = ['move', 'link', 'swap', 'supply', 'gate'];
export const runsOpen = (s: Save) => ERA_ORDER.some((e) => hasBadge(s, e));
export function startRun(s: Save, era: EraId, maps: [string, string]): RunState | null {
  const e = ERAS[era];
  if (!hasBadge(s, era) || maps[0] === maps[1]) return null;
  if (maps.some((m) => !e.maps.slice(0, 4).includes(m) || !cleared(s, m))) return null;
  s.run = { era, maps: [maps[0], maps[1], e.maps[4]], leg: 0, boons: [], retries: 0, health: 0, spent: 0, offer: [] };
  return s.run;
}
/** Three boosts to choose from after a leg, leaving out any the remaining maps cannot use. */
export function boonOffer(run: RunState, rnd: () => number): string[] {
  const pool = BOONS.filter((b) => !run.boons.includes(b));
  const out: string[] = [];
  while (out.length < 3 && pool.length) out.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
  return out;
}
/** Bank a won run leg. Returns rewards when the run is complete. */
export function advanceRun(s: Save, o: Outcome, rnd: () => number, now = Date.now()): Reward[] {
  const run = s.run;
  const out: Reward[] = [];
  if (o.mode === 'run') bankHarvest(s, o, starsEarned(o), now);
  if (!run || !o.won) return out;
  run.health += o.health; run.spent += o.stats.spent; run.retries += o.stats.retries;
  bankProofs(s, o, out);
  run.leg++;
  if (run.leg < 3) { run.offer = boonOffer(run, rnd); return out; }
  const rec = s.runs[run.era] || (s.runs[run.era] = { done: false });
  const score = { health: run.health, spent: run.spent, date: new Date(now).toISOString().slice(0, 10) };
  const better = (b?: { health: number; spent: number }) => !b || score.health > b.health || (score.health === b.health && score.spent < b.spent);
  let record = false;
  if (better(rec.best)) { rec.best = score; record = true; }
  if (run.retries === 0 && better(rec.clean)) { rec.clean = score; record = true; }
  rec.done = true;
  out.push({ kind: 'run', era: run.era, record });
  if (credit(s, run.era, `run:${run.era}`)) out.push({ kind: 'chest', era: run.era, source: 'run' });
  s.run = null;
  return out;
}

/** A short "what to do next" line id + variables for the home and result screens. */
export function nextGoal(s: Save): { id: string; map?: string } {
  const m = nextStoryMap(s);
  if (m) return { id: 'goal.map', map: m };
  return { id: 'goal.done' };
}
