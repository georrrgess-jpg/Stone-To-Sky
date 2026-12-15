// Scenery audit: do roads, walkers, boats, tufts and project buildings agree with the painted terrain?
//   node tools/run.mjs tools/scenery-audit.ts [--only=a,b] [--v]     (exit code 1 when a hard rule fails)
// Rules: land walkers stay off water (except on the painted bridge deck), boats stay on water, roads sit on ground
// that is not rock, tree or building paint (short gaps allowed), ambient tufts stay off roads, water and pads,
// project buildings stay out of water and off every road.
import { MAP_LIST, isWater, nearestOn, posAt, roadClear } from '../src/data/maps';
import { Ambient, onDeck as onBridgeDeck } from '../src/render/scenery';

const args = process.argv.slice(2);
const ONLY = (args.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const V = args.includes('--v');
/** Runs of road over painted obstacles: under OBST px is a brush with a verge; up to HARD px (a road from the bottom edge that must
 *  cross a painted hedge or vine rows) the painting is drawn over the road (render/scenery.ts hides it behind the obstacle)
 *  and is only listed with --v; beyond HARD it fails. */
const OBST = 36, HARD = 300;
const bad: string[] = [];
let checks = 0;
const log = (id: string, msg: string) => { bad.push(id + ': ' + msg); };

for (const m of MAP_LIST) {
  if (ONLY.length && !ONLY.includes(m.id)) continue;
  const era = m.era;
  for (const r of m.built) {
    let wetLand = 0, dryBoat = 0, firstWet = '', firstDry = '', run = 0, maxRun = 0, maxAt = '', st = '';
    for (let s = 0; s <= r.len; s += 6) {
      const p = posAt(r, s);
      if (p.x < 0 || p.x > 1600 || p.y < 0 || p.y > 900) continue;
      checks++;
      const boat = r.water.some(([a, b]) => s >= a && s <= b);
      const wet = isWater(era, p.x, p.y);
      if (boat && !wet && p.y > 56) { dryBoat++; firstDry = firstDry || `${Math.round(p.x)},${Math.round(p.y)}`; }
      if (!boat && wet && !onBridgeDeck(p.x, p.y) && p.x < 1380 && p.y < 880) { wetLand++; firstWet = firstWet || `${Math.round(p.x)},${Math.round(p.y)}`; }
      // the gate end of a road (last 70 px) and the painted bridge are exempt; the rest needs clear ground (or clear water for boats)
      if (r.len - s < 70 || roadClear(era, p.x, p.y, boat)) { run = 0; continue; }
      if (!run) st = `${Math.round(p.x)},${Math.round(p.y)}`;
      run += 6; if (run > maxRun) { maxRun = run; maxAt = st; }
    }
    if (wetLand >= 3) log(m.id, `road ${r.id}: ${wetLand} land samples in water, first ${firstWet}`);
    if (dryBoat >= 3) log(m.id, `boat lane ${r.id}: ${dryBoat} water samples on dry ground, first ${firstDry}`);
    if (maxRun >= HARD || (V && maxRun >= OBST)) log(m.id, `road ${r.id}: ${maxRun}px over rock, trees, bank or walls from ${maxAt}`);
  }
  // project buildings
  for (const pr of m.projects || []) {
    checks++;
    if (isWater(era, pr.x, pr.y) && pr.type !== 'hazard') log(m.id, `project ${pr.id} stands in water at ${pr.x},${pr.y}`);
    const d = Math.min(...m.built.map((r) => nearestOn(r, pr.x, pr.y).d));
    if (d < 34 && pr.type !== 'hazard' && pr.type !== 'slow' && pr.type !== 'wall' && !onBridgeDeck(pr.x, pr.y)) log(m.id, `project ${pr.id} is ${Math.round(d)}px from a road`);
  }
}
// ambient scenery per map
const amb = new Ambient();
for (const m of MAP_LIST) {
  if (ONLY.length && !ONLY.includes(m.id)) continue;
  amb.setup(m.era, m);
  const sites = [...m.sites, ...m.projectSites];
  let n = 0;
  for (const t of amb.tufts) {
    checks++;
    const wet = isWater(m.era, t.x, t.y), road = Math.min(...m.built.map((r) => nearestOn(r, t.x, t.y).d)), pad = sites.some((q) => Math.hypot((q.x - t.x) / 40, (q.y - t.y) / 24) < 1);
    if (wet || road < 22 || pad) n++;
  }
  if (n) log(m.id, `${n} tufts on road, water or pad`);
  for (const g of amb.smokePts) if (isWater(m.era, g[0], g[1])) log(m.id, 'smoke source over water');
}
console.log(bad.length ? bad.join('\n') : 'clean');
console.log(`${checks} checks, ${bad.length} problems`);
process.exit(bad.length ? 1 : 0);
