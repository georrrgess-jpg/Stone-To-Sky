// Dumps map geometry as JSON for visual checks: `node tools/run.mjs tools/dump.ts out.json`
import { writeFileSync } from 'node:fs';
import { MAP_LIST, posAt, isOpenGround } from '../src/data/maps';
const out = MAP_LIST.map((m) => ({
  id: m.id, era: m.era, cam: m.cam, gate: m.gate, rule: m.rule || '',
  routes: m.built.map((r) => { const pts: number[][] = []; for (let s = 0; s <= r.len; s += 10) { const p = posAt(r, s); pts.push([Math.round(p.x), Math.round(p.y)]); } return { id: r.id, pts, water: r.water, len: r.len }; }),
  sites: m.sites, projectSites: m.projectSites, projects: (m.projects || []).map((p) => ({ id: p.id, type: p.type, x: p.x, y: p.y })),
}));
const grid: Record<string, string[]> = {};
for (const era of ['stone', 'middle', 'modern', 'future'] as const) { const rows: string[] = []; for (let y = 0; y < 900; y += 20) { let row = ''; for (let x = 0; x < 1600; x += 20) row += isOpenGround(era, x, y, 0) ? '1' : '0'; rows.push(row); } grid[era] = rows; }
writeFileSync(process.argv[2], JSON.stringify({ maps: out, grid }));
