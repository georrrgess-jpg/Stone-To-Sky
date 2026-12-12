// Audits every build spot on all 40 maps and dumps geometry for the contact sheets.
//   node tools/run.mjs tools/placement.ts [out.json]        report (exit code 1 when a hard rule fails)
//   python3 -I tools/art/mapsheet.py out.json assets/bg <dir>   then draw the sheets from the JSON
// Hard rules: open painted ground (no water, rock, tree, building), clear of every road, the bridge and the gate,
// inside the map's camera, not under a HUD control on the 844x390 and 667x375 phones or the 1024x768 tablet,
// spaced from every other spot and from project buildings. Soft (reported): a spot the 4:3 view crops off its
// sides, a road with thin coverage, a spot count outside 9 to 13.
import { writeFileSync } from 'node:fs';
import {
  MAP_LIST, HUD_SCREENS, COVER_R, SITE_FOOT, ROAD_CLEAR, SITE_GAP, AVOID, AVOID_POLY,
  posAt, siteFaults, siteGapOk, hudProblems, roadSamples, viewFor, isOpenGround, isWater, type BuiltMap,
} from '../src/data/maps';

const t0 = performance.now();
const maps = MAP_LIST; // building the list already ran the generator; time it separately below
const out = process.argv[2];

interface Row { id: string; era: string; hard: string[]; soft: string[] }
const rows: Row[] = [];
const dump: unknown[] = [];

function audit(m: BuiltMap): Row {
  const hard: string[] = [], soft: string[] = [];
  const gate: [number, number] = [m.gate.x, m.gate.y];
  const all = [...m.sites, ...m.projectSites];
  for (const s of all) {
    const f = siteFaults(m.era, m.built, m.cam, gate, s.x, s.y);
    if (f.length) hard.push(`${s.id}(${s.x},${s.y}) ${f.join('+')}`);
    for (const p of hudProblems(m.cam, s.x, s.y)) if (p.screen.soft && p.what === 'off') soft.push(`${s.id} cropped on ${p.screen.name}`);
  }
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) if (!siteGapOk(all[i], all[j])) hard.push(`${all[i].id}/${all[j].id} overlap`);
  if (new Set(all.map((s) => s.id)).size !== all.length) hard.push('duplicate site ids');
  for (const p of m.projects || []) {
    if (p.type !== 'range' && p.type !== 'supply' && p.type !== 'wall' && p.type !== 'link') continue;
    const f = siteFaults(m.era, m.built, m.cam, gate, p.x, p.y, [], true, p.type === 'wall' ? 40 : undefined);
    if (f.length) hard.push(`project ${p.id} ${f.join('+')}`);
    for (const s of all) if (!siteGapOk(s, p, { x: 84, y: 64 })) hard.push(`project ${p.id} on ${s.id}`);
  }
  // every road coverable. Over the road a phone player can see (on screen, not under a control): `reach` is the
  // share within reach of a spot; `best` is the share any legal spot could reach (what the art, the HUD and the
  // camera allow at all). The generator is judged on reach / best; a low `best` is a framing note, not a spot fault.
  const dot = { rx: 4, ry: 4, up: 4 };
  const samples = roadSamples(m.built, m.cam).filter((q) => !hudProblems(m.cam, q.x, q.y, dot).some((p) => !p.screen.soft));
  const free = freeCells(m);
  m.built.forEach((r, ri) => {
    const own = samples.filter((q) => q.r === ri);
    if (!own.length) { soft.push(`${r.id}: no visible road of its own (hidden by the HUD or shared trunk only)`); return; }
    const within = (pts: { x: number; y: number }[], q: { x: number; y: number }, d: number) => pts.some((s) => Math.hypot(s.x - q.x, s.y - q.y) < d);
    const reach = own.filter((q) => within(all, q, COVER_R)).length / own.length;
    const best = own.filter((q) => within(free.map(([x, y]) => ({ x, y })), q, COVER_R)).length / own.length;
    const near = all.filter((s) => own.some((q) => Math.hypot(s.x - q.x, s.y - q.y) < 150)).length;
    const line = `${r.id}: ${(reach * 100).toFixed(0)}% of visible road covered (best possible ${(best * 100).toFixed(0)}%), ${near} spots near`;
    const share = best > 0 ? reach / best : 1;
    if (share < 0.8 || (near < 2 && best > 0.5 && reach < 0.9)) hard.push(line);
    else if (share < 0.95 || best < 0.6 || near < 3) soft.push(line);
  });
  const n = m.sites.length;
  if (n < 9 || n > 13) soft.push(`${n} starting spots (+${m.projectSites.length} from a project)`);
  return { id: m.id, era: m.era, hard, soft };
}

function freeCells(m: BuiltMap): number[][] {
  const cells: number[][] = [];
  for (let y = 7; y < 900; y += 14) for (let x = 7; x < 1600; x += 14) if (!siteFaults(m.era, m.built, m.cam, [m.gate.x, m.gate.y], x, y, [], false).length) cells.push([x, y]);
  return cells;
}

for (const m of maps) {
  const row = audit(m);
  rows.push(row);
  const bad = new Set(row.hard.map((h) => h.split('(')[0]));
  dump.push({
    id: m.id, era: m.era, cam: m.cam, gate: m.gate, rule: m.rule || '',
    routes: m.built.map((r) => { const pts: number[][] = []; for (let s = 0; s <= r.len; s += 10) { const p = posAt(r, s); pts.push([Math.round(p.x), Math.round(p.y)]); } return { id: r.id, pts, water: r.water, len: r.len }; }),
    sites: m.sites.map((s) => ({ ...s, bad: bad.has(s.id) })), projectSites: m.projectSites.map((s) => ({ ...s, bad: bad.has(s.id) })),
    projects: (m.projects || []).map((p) => ({ id: p.id, type: p.type, x: p.x, y: p.y })),
    views: HUD_SCREENS.map((s) => { const v = viewFor(m.cam, s); return { name: s.name, x: v.vx, y: v.vy, w: s.w / v.scale, h: s.h / v.scale, boxes: s.boxes.map((b) => [v.vx + b[0] / v.scale, v.vy + b[1] / v.scale, v.vx + b[2] / v.scale, v.vy + b[3] / v.scale]) }; }),
    hard: row.hard, soft: row.soft,
    // every grid point that passes all hard rules (green dots on the sheets), only when a sheet is wanted
    free: out ? freeCells(m) : [],
  });
}

let hardN = 0, softN = 0;
for (const r of rows) {
  hardN += r.hard.length; softN += r.soft.length;
  const sites = maps.find((m) => m.id === r.id)!;
  console.log(`${r.hard.length ? 'FAIL' : 'ok  '} ${r.id.padEnd(14)} ${String(sites.sites.length).padStart(2)}+${sites.projectSites.length}  ${r.hard.join('; ')}${r.soft.length ? '   (' + r.soft.join('; ') + ')' : ''}`);
}
const t1 = performance.now();
console.log(`\n${rows.length} maps, ${hardN} hard failures, ${softN} notes; audit ${(t1 - t0).toFixed(0)} ms`);
console.log(`rules: foot ${JSON.stringify(SITE_FOOT)} road ${JSON.stringify(ROAD_CLEAR)} gap ${JSON.stringify(SITE_GAP)} reach ${COVER_R}`);

if (out) {
  // open-ground / water grid per era at 8 px for the sheets, and the avoid zones
  const grid: Record<string, string[]> = {};
  for (const era of new Set(maps.map((m) => m.era))) {
    const rowsG: string[] = [];
    for (let y = 4; y < 900; y += 8) { let row = ''; for (let x = 4; x < 1600; x += 8) row += isWater(era, x, y) ? 'w' : isOpenGround(era, x, y) ? '1' : '0'; rowsG.push(row); }
    grid[era] = rowsG;
  }
  writeFileSync(out, JSON.stringify({ maps: dump, grid, avoid: AVOID, avoidPoly: AVOID_POLY, foot: SITE_FOOT }));
}
process.exitCode = hardN ? 1 : 0;
