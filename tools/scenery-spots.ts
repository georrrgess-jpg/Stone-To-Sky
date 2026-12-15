// After a road was re-routed (ERA_SHAPES), nudges any build spot that now breaks a hard placement rule to the nearest legal
// ground (the optimiser's layout is otherwise kept as it was). Prints the moves; --write edits the SPOTS table in
// src/data/maps.ts. Then run tools/placement.ts to confirm.
//   node tools/run.mjs tools/scenery-spots.ts [--write]
import { readFileSync, writeFileSync } from 'node:fs';
import { MAP_LIST, HUD_SCREENS, siteFaults, siteGapOk, hudProblems, hudHard, viewFor } from '../src/data/maps';
import type { Pt } from '../src/types';

const WRITE = process.argv.includes('--write');
let text = readFileSync('src/data/maps.ts', 'utf8');
let moved = 0;
for (const m of MAP_LIST) {
  const gate: Pt = [m.gate.x, m.gate.y];
  const all = [...m.sites, ...m.projectSites];
  const views = HUD_SCREENS.map((sc) => viewFor(m.cam, sc, m.built, gate, all));
  const faulty = (x: number, y: number) => siteFaults(m.era, m.built, m.cam, gate, x, y, [], false, undefined, null).length > 0 || hudHard(hudProblems(views, x, y));
  const bad = all.filter((s) => faulty(s.x, s.y));
  if (!bad.length) continue;
  let line = text.split('\n').find((l) => l.startsWith(`  ${m.id}: {`)) || '';
  const orig = line;
  for (const s of bad) {
    let best: Pt | null = null, bd = 1e9;
    for (let dy = -360; dy <= 360; dy += 8) for (let dx = -360; dx <= 360; dx += 8) {
      const d = Math.hypot(dx, dy); if (d >= bd) continue;
      const x = Math.round(s.x + dx), y = Math.round(s.y + dy);
      if (faulty(x, y)) continue;
      // the battle view fits the spots, so moving one can push another spot or a project building under the HUD
      const v2 = HUD_SCREENS.map((sc) => viewFor(m.cam, sc, m.built, gate, all.map((o) => (o === s ? { x, y } : o))));
      if (all.some((o) => o !== s && hudHard(hudProblems(v2, o.x, o.y))) || (m.projects || []).some((q) => ['range', 'supply', 'wall', 'link'].includes(q.type) && hudHard(hudProblems(v2, q.x, q.y, { rx: 30, ry: 18, up: 50 })))) continue;
      if (all.some((o) => o !== s && !siteGapOk(o, { x, y }))) continue;
      if ((m.projects || []).some((p) => !siteGapOk({ x, y }, p, { x: 84, y: 64 }))) continue;
      best = [x, y]; bd = d;
    }
    if (!best) { console.log(`${m.id}: no legal spot near ${s.id}(${s.x},${s.y})`); continue; }
    console.log(`${m.id}: ${s.id} (${s.x},${s.y}) -> (${best[0]},${best[1]})`);
    line = line.replace(`[${s.x}, ${s.y}]`, `[${best[0]}, ${best[1]}]`);
    s.x = best[0]; s.y = best[1]; moved++;
  }
  if (WRITE && line !== orig) text = text.replace(orig, line);
}
if (WRITE) writeFileSync('src/data/maps.ts', text);
console.log(moved + ' spots moved' + (WRITE ? ' and written' : ''));
