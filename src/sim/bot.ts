// A simple greedy player used for headless balance checks and automated tests.
// It only uses the same actions a person has. It is not a stand-in for human playtesting.
import { TOWER } from '../data/towers';
import { Battle, BattleConfig, State } from './battle';
import { BuiltMap } from '../data/maps';

export interface BotOptions { project?: number; branch?: number; noFinals?: boolean }

function bestSite(b: Battle, def: string): { site: string; score: number } | null {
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
    if (!best || score > best.score) best = { site: id, score };
  }
  return best;
}

/** Spend supplies for the coming wave. */
export function botPlan(b: Battle, opt: BotOptions = {}) {
  const st = b.st;
  if (b.projectReady()) b.chooseProject(opt.project ?? 0);
  const roster = st.cfg.roster.filter((id) => TOWER[id].kind !== 'support');
  const support = st.cfg.roster.find((id) => TOWER[id].kind === 'support');
  let guard = 40;
  while (guard-- > 0) {
    const mine = st.towers.filter((t) => !t.free);
    const combat = mine.filter((t) => TOWER[t.def].kind !== 'support');
    const wantTowers = Math.min(st.sitesOpen.length, 2 + Math.floor(st.wave * 0.6) + (b.routes.length > 2 ? 1 : 0));
    // 1. a support building once two towers stand
    if (support && combat.length >= 2 && !mine.some((t) => t.def === support) && st.supplies >= TOWER[support].cost) {
      const s = bestSite(b, support);
      if (s && b.place(support, s.site)) continue;
    }
    // 2. widen the build: damage first, helpers (slows, crews, signals) at most half as many
    if (combat.length < wantTowers) {
      const helper = (id: string) => { const d = TOWER[id]; return d.kind === 'zone' || d.kind === 'block' || d.base.uses !== undefined || (d.kind === 'beam' && !d.base.ramp); };
      const helpers = combat.filter((t) => helper(t.def)).length;
      const dealers = combat.length - helpers;
      const anyDealer = roster.some((id) => !helper(id));
      const counts = roster.filter((id) => !anyDealer || !helper(id) || helpers < Math.ceil(dealers / 2)).map((id) => ({ id, n: combat.filter((t) => t.def === id).length }));
      counts.sort((a, c) => a.n - c.n || Number(helper(a.id)) - Number(helper(c.id)) || TOWER[a.id].cost - TOWER[c.id].cost);
      let placed = false;
      for (const c of counts) {
        if (st.supplies < TOWER[c.id].cost) continue;
        const s = bestSite(b, c.id);
        if (s && s.score > 40 && b.place(c.id, s.site)) { placed = true; break; }
      }
      if (placed) continue;
      // saving for a dealer beats sinking supplies into upgrades while a road is open
      if (dealers < Math.min(3, b.routes.length + 1) && anyDealer) break;
    }
    // 3. deepen: upgrade the tower doing the most work
    const ups = combat.filter((t) => t.lvl < 2 && !(opt.noFinals && t.lvl === 1) && st.supplies >= b.upgradeCost(t)).sort((a, c) => c.dealt - a.dealt || a.id - c.id);
    if (ups.length) {
      const t = ups[0];
      const branch = opt.branch ?? (t.id % 2);
      if (b.upgrade(t.id, t.lvl === 1 ? branch : -1)) continue;
    }
    // 4. anything else affordable
    let placed = false;
    for (const id of [...roster].sort((a, c) => TOWER[c].cost - TOWER[a].cost)) {
      if (st.supplies < TOWER[id].cost) continue;
      const s = bestSite(b, id);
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
  let guard = 200;
  while (b.st.phase !== 'won' && b.st.phase !== 'lost' && guard-- > 0) {
    if (b.st.phase === 'plan') { botPlan(b, opt); b.startWave(); }
    let frames = 30 * 400;
    while (b.st.phase === 'wave' && frames-- > 0) { for (let i = 0; i < speed && b.st.phase === 'wave'; i++) { b.step(); ticks++; } b.events.length = 0; }
    if (b.st.phase === 'wave') break; // stuck
  }
  return { won: b.st.phase === 'won', health: b.st.health, healthMax: b.st.healthMax, waves: b.st.wave, st: b.st, ticks };
}
