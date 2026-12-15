// Static tower power report: yardstick power per supply at each level, per tower, relative to era median.
import { TOWERS, towerPower } from '../src/data/towers';
const rows: any[] = [];
for (const d of TOWERS) {
  if (d.kind === 'support') continue;
  const p0 = towerPower(d.id, 0, 0), p1 = towerPower(d.id, 1, 0), a = towerPower(d.id, 2, 0), b = towerPower(d.id, 2, 1);
  rows.push({ id: d.id, era: d.era, kind: d.kind, cost: d.cost, r1: p1 / p0, rA: a / p0, rB: b / p0, bA: a / b });
}
const med: Record<string, number> = {};
for (const e of [...new Set(rows.map((r) => r.era))]) { const xs = rows.filter((r) => r.era === e).map((r) => r.id); }
for (const r of rows) { const d = TOWERS.find((t) => t.id === r.id)!; const c1 = d.cost + d.upCost, c2 = d.cost + d.upCost + d.finalCost;
  console.log(r.id.padEnd(11), r.era.padEnd(11), r.kind.padEnd(7), String(r.cost).padStart(4), 'L1x', r.r1.toFixed(2), `(cost x${(c1 / d.cost).toFixed(2)})`, 'FA x', r.rA.toFixed(2), 'FB x', r.rB.toFixed(2), `(cost x${(c2 / d.cost).toFixed(2)})`, 'A/B', r.bA.toFixed(2), 'L0 p/s', (towerPower(d.id,0,0)/d.cost).toFixed(3)); }
