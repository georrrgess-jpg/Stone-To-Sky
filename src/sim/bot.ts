// A simple greedy player used for headless balance checks and automated tests.
// It only uses the same actions a person has. It is not a stand-in for human playtesting.
import { TOWER, towerPower } from '../data/towers';
import { Battle, BattleConfig, State } from './battle';
import { BuiltMap } from '../data/maps';

export interface BotOptions {
  project?: number; branch?: number; noFinals?: boolean;
  /** call the next wave early when the gate is untouched and the road is nearly clear (spending the bonus at once) */
  early?: boolean;
  /** early calls only before this share of the waves (default 1 = any wave but the last) */
  earlyUntil?: number;
  /** early calls only with at most this many enemies still on the road (default 3) */
  earlyMax?: number;
  /** 'strong' only: open cheap, then reach for the dearest dealers (default true) */
  dear?: boolean;
  /**
   * Build style for balance checks (TD brief 7):
   * 'mixed' (default) a sensible mix of the roster; 'lazy' only the cheapest damage tower, never upgraded, no support;
   * 'strong' best-in-slot towers, the better final by the value yardstick (see STRONG_PLANS and botBest);
   * 'rush' saves for the most expensive damage tower first (should do worse early).
   */
  style?: BotStyle;
  /** 'lazy' only, for slot tests (TD brief 7.4): also build one of this tower once two dealers stand */
  slot?: string;
  /** 0 / absent = the plain bot; any other number seeds small differences in where it builds (another player) */
  vary?: number;
}
export type BotStyle = 'lazy' | 'mixed' | 'strong' | 'rush';

/** A damage dealer, as opposed to helpers that slow, hold or push (zones, crews, plain beams, signals). */
export function isHelper(id: string): boolean {
  const d = TOWER[id];
  return d.kind === 'support' || d.kind === 'zone' || d.kind === 'block' || d.base.uses !== undefined || (d.kind === 'beam' && !d.base.ramp);
}
/** The cheapest damage tower in a roster (what a lazy player spams). */
export function cheapestDealer(roster: string[]): string | undefined {
  return roster.filter((id) => !isHelper(id)).sort((a, c) => TOWER[a].cost - TOWER[c].cost || a.localeCompare(c))[0];
}
/** The final upgrade the value yardstick rates higher (what a strong player picks). */
export function betterBranch(id: string): number {
  return towerPower(id, 2, 1) / towerPower(id, 2, 0) > 1.0001 ? 1 : 0;
}

/** A fixed hash in [0, 1) for the bot's seeded choices (the sim's own RNG is never touched). */
function hash01(...xs: (number | string)[]): number {
  let h = 0x811c9dc5;
  for (const x of xs) for (const ch of String(x) + '|') { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

function bestSite(b: Battle, def: string, vary = 0): { site: string; score: number } | null {
  let best: { site: string; score: number } | null = null;
  const d = TOWER[def];
  for (const id of b.st.sitesOpen) {
    if (b.towerAt(id)) continue;
    const s = b.site(id)!;
    let score: number;
    if (d.kind === 'support') {
      score = b.st.towers.filter((t) => TOWER[t.def].kind !== 'support' && !b.supportOf(t) && Math.hypot(t.x - s.x, t.y - s.y) <= d.base.range).length * 100;
      if (score === 0) continue;
    } else {
      const c = b.coverage(def, s.x, s.y);
      if (c.total < 30) continue;
      // weigh each road by how little cover it has and how much it has leaked
      const active = b.activeRoutes(b.st.wave);
      score = 0;
      for (const sp of c.spans) {
        const rid = b.routes[sp.r].id;
        if (!d.hits.includes(b.laneAt(sp.r, (sp.a + sp.b) / 2))) continue;
        let have = 0;
        for (const t of b.st.towers) if (TOWER[t.def].kind !== 'support') for (const q of b.coverage(t.def, t.x, t.y, t.lvl, t.branch).spans) if (q.r === sp.r) have += q.b - q.a;
        const leaks = b.st.stats.leaks.filter((l) => l.route === sp.r).length;
        score += (sp.b - sp.a) * (active.includes(rid) ? 1 : 0.3) * (1 + leaks * 0.5) / (1 + have / 220);
      }
      for (const t of b.st.towers) if (t.def === def && Math.hypot(t.x - s.x, t.y - s.y) < 170) score *= 0.6;
    }
    if (vary) score *= 0.75 + 0.5 * hash01(vary, id, def, b.st.wave);
    if (!best || score > best.score) best = { site: id, score };
  }
  return best;
}

/** Lazy: only the cheapest damage tower, as many as fit, never upgraded, no support. */
function lazyPlan(b: Battle, opt: BotOptions) {
  const st = b.st;
  if (b.projectReady()) b.chooseProject(opt.project ?? 0);
  const id = cheapestDealer(st.cfg.roster);
  if (!id) return;
  if (opt.slot && opt.slot !== id && !st.towers.some((t) => t.def === opt.slot) && st.towers.filter((t) => t.def === id).length >= 2) {
    if (st.supplies < TOWER[opt.slot].cost) return; // save for it
    const s = bestSite(b, opt.slot, opt.vary);
    if (s) b.place(opt.slot, s.site);
  }
  let guard = 40;
  while (guard-- > 0 && st.supplies >= TOWER[id].cost) {
    const s = bestSite(b, id, opt.vary);
    if (!s || s.score <= 40 || !b.place(id, s.site)) break;
  }
}

/** Rush: save for the most expensive damage tower before anything else, then play like mixed. */
function rushPlan(b: Battle, opt: BotOptions) {
  const st = b.st;
  const top = st.cfg.roster.filter((id) => !isHelper(id)).sort((a, c) => TOWER[c].cost - TOWER[a].cost)[0];
  if (top && !st.towers.some((t) => t.def === top)) {
    if (b.projectReady()) b.chooseProject(opt.project ?? 0);
    if (st.supplies < TOWER[top].cost) return; // keep saving
    const s = bestSite(b, top, opt.vary);
    if (s) b.place(top, s.site);
  }
  mixedPlan(b, { ...opt, style: 'mixed' });
}

/** Spend supplies for the coming wave. */
export function botPlan(b: Battle, opt: BotOptions = {}) {
  const style = opt.style || 'mixed';
  if (style === 'lazy') return lazyPlan(b, opt);
  if (style === 'rush') return rushPlan(b, opt);
  return mixedPlan(b, opt);
}

function mixedPlan(b: Battle, opt: BotOptions) {
  const st = b.st;
  const strong = opt.style === 'strong';
  const pickBranch = (def: string, id: number) => opt.branch ?? (strong ? betterBranch(def) : id % 2);
  if (b.projectReady()) b.chooseProject(opt.project ?? 0);
  const roster = st.cfg.roster.filter((id) => TOWER[id].kind !== 'support');
  const support = st.cfg.roster.find((id) => TOWER[id].kind === 'support');
  let guard = 40;
  while (guard-- > 0) {
    const mine = st.towers.filter((t) => !t.free);
    const combat = mine.filter((t) => TOWER[t.def].kind !== 'support');
    const wantTowers = Math.min(st.sitesOpen.length, 2 + Math.floor(st.wave * 0.6) + (b.routes.length > 2 ? 1 : 0));
    // a core that covers every road comes before upgrades; past it, upgrades (better value per supply) come first
    const core = Math.min(wantTowers, 2 + (b.routes.length > 1 ? 1 : 0) + Math.floor(st.wave / 4));
    // 1. a support building once two towers stand
    if (support && combat.length >= 2 && !mine.some((t) => t.def === support) && st.supplies >= TOWER[support].cost) {
      const s = bestSite(b, support, opt.vary);
      if (s && b.place(support, s.site)) continue;
    }
    // 2. deepen once the core stands: upgrade the tower doing the most work
    if (combat.length >= core) {
      const ups = combat.filter((t) => t.lvl < 2 && !(opt.noFinals && t.lvl === 1) && st.supplies >= b.upgradeCost(t)).sort((a, c) => c.dealt - a.dealt || a.id - c.id);
      if (ups.length) {
        const t = ups[0];
        if (b.upgrade(t.id, t.lvl === 1 ? pickBranch(t.def, t.id) : -1)) continue;
      }
    }
    // 3. widen the build: cheap damage first, helpers (slows, crews, signals) at most half as many
    if (combat.length < wantTowers) {
      const helper = (id: string) => { const d = TOWER[id]; return d.kind === 'zone' || d.kind === 'block' || d.base.uses !== undefined || (d.kind === 'beam' && !d.base.ramp); };
      const helpers = combat.filter((t) => helper(t.def)).length;
      const dealers = combat.length - helpers;
      const anyDealer = roster.some((id) => !helper(id));
      const counts = roster.filter((id) => !anyDealer || !helper(id) || helpers < Math.ceil(dealers / 2)).map((id) => ({ id, n: combat.filter((t) => t.def === id).length }));
      // a strong player opens cheap, then reaches for the best-in-slot (dearer) dealers
      const dear = strong && opt.dear !== false && combat.length >= 2 ? -1 : 1;
      counts.sort((a, c) => a.n - c.n || Number(helper(a.id)) - Number(helper(c.id)) || dear * (TOWER[a.id].cost - TOWER[c.id].cost));
      let placed = false;
      for (const c of counts) {
        if (st.supplies < TOWER[c.id].cost) continue;
        const s = bestSite(b, c.id, opt.vary);
        if (s && s.score > 40 && b.place(c.id, s.site)) { placed = true; break; }
      }
      if (placed) continue;
      // saving for a dealer beats sinking supplies into upgrades while a road is open
      if (dealers < Math.min(3, b.routes.length + 1) && anyDealer) break;
    }
    // 4. deepen anything left
    const ups = combat.filter((t) => t.lvl < 2 && !(opt.noFinals && t.lvl === 1) && st.supplies >= b.upgradeCost(t)).sort((a, c) => c.dealt - a.dealt || a.id - c.id);
    if (ups.length) {
      const t = ups[0];
      if (b.upgrade(t.id, t.lvl === 1 ? pickBranch(t.def, t.id) : -1)) continue;
    }
    // 5. anything else affordable
    let placed = false;
    for (const id of [...roster].sort((a, c) => TOWER[c].cost - TOWER[a].cost)) {
      if (st.supplies < TOWER[id].cost) continue;
      const s = bestSite(b, id, opt.vary);
      if (s && s.score > 40 && b.place(id, s.site)) { placed = true; break; }
    }
    if (!placed) break;
  }
}

export interface BotResult { won: boolean; health: number; healthMax: number; waves: number; st: State; ticks: number }
/** Play a whole battle. `speed` only changes how many steps run per "frame" – the outcome must not depend on it. */
export function botPlay(map: BuiltMap, cfg: BattleConfig, opt: BotOptions = {}, speed = 1): BotResult {
  const b = new Battle(map, cfg);
  let ticks = 0;
  const early = !!opt.early;
  let guard = 200;
  while (b.st.phase !== 'won' && b.st.phase !== 'lost' && guard-- > 0) {
    if (b.st.phase === 'plan') { botPlan(b, opt); b.startWave(); }
    let frames = 30 * 400;
    let open = b.st.open.length;
    while (b.st.phase === 'wave' && frames-- > 0) {
      for (let i = 0; i < speed && b.st.phase === 'wave'; i++) {
        b.step(); ticks++;
        // decided per step, not per frame, so the outcome does not depend on the speed
        if (b.st.phase !== 'wave') break;
        if (early && b.st.health >= b.st.healthMax && b.st.enemies.length <= (opt.earlyMax ?? 3) && b.st.wave < b.totalWaves * (opt.earlyUntil ?? 1) - 1 && b.canCallEarly()) b.callEarly();
        // a player who calls early also spends the bonus (and any grant paid mid-wave) right away
        if (early && b.st.open.length !== open) { open = b.st.open.length; botPlan(b, opt); }
      }
      b.events.length = 0;
    }
    if (b.st.phase === 'wave') break; // stuck
  }
  return { won: b.st.phase === 'won', health: b.st.health, healthMax: b.st.healthMax, waves: b.st.wave, st: b.st, ticks };
}

/**
 * A skilled player tries a map more than one way. 'Strong' is the best result over these plans: best-in-slot towers
 * with the better finals (with and without careful early calls, dear or cheap openings) and the mixed plan with
 * each final. Simulated checks, not human playtests.
 */
export const STRONG_PLANS: BotOptions[] = [
  { style: 'strong' },
  { style: 'strong', early: true, earlyUntil: 0.3, earlyMax: 1 },
  { style: 'strong', dear: false },
  { style: 'mixed', branch: 0 },
  { style: 'mixed', branch: 1 },
];
/** Best result over several plans (won first, then gate health); extra options (project, vary, branch) apply to all. */
export function botBest(map: BuiltMap, cfg: BattleConfig, opt: BotOptions = {}, plans: BotOptions[] = STRONG_PLANS): BotResult & { plan: number } {
  let best: (BotResult & { plan: number }) | null = null;
  plans.forEach((p, i) => {
    const r = botPlay(map, cfg, { ...p, ...opt });
    if (!best || Number(r.won) - Number(best.won) > 0 || (r.won === best.won && r.health > best.health)) best = { ...r, plan: i };
  });
  return best!;
}
