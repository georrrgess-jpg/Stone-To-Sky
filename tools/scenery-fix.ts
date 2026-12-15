// Plans era-specific road shapes around painted obstacles (boulders, bushes, walls, banks), printing the entries for
// ERA_SHAPES / ERA_LANDING in src/data/maps.ts. A stretch of a road that fails roadClear is re-routed with a shortest
// path over the 8 px mask grid (cheapest detour from the original line, boat lanes stay in clear water, a lane may switch
// from water to land on a shore cell), then the control points are rebuilt around it.
//   node tools/run.mjs tools/scenery-fix.ts [--era=future] [--only=C,N2]
import { MAP_LIST, SHAPES, ERA_SHAPES, roadClear, roadExempt } from '../src/data/maps';
import type { EraId, Pt } from '../src/types';

const args = process.argv.slice(2);
const ERA = (args.find((a) => a.startsWith('--era=')) || '').slice(6);
const ONLY = (args.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const GW = 200, GH = 113, CELL = 8;
const seen = new Set<string>();
const shapes: Record<string, Record<string, Pt[]>> = {}, landings: Record<string, Record<string, Pt>> = {};
const cc = (i: number, j: number): Pt => [(i + 0.5) * CELL, (j + 0.5) * CELL];
const clearGrid: Record<string, Uint8Array> = {};
function grid(era: EraId, boat: boolean): Uint8Array {
  const k = era + boat;
  if (clearGrid[k]) return clearGrid[k];
  const g = new Uint8Array(GW * GH);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) { const [x, y] = cc(i, j); g[j * GW + i] = roadClear(era, x, y, boat) ? 1 : 0; }
  return (clearGrid[k] = g);
}

for (const m of MAP_LIST) for (const r of m.built) {
  const key = m.era + '/' + r.id + '/' + JSON.stringify(r.water);
  if (seen.has(key) || (ERA && m.era !== ERA) || (ONLY.length && !ONLY.includes(r.id))) continue;
  seen.add(key);
  const era = m.era, N = Math.floor(r.len / 8);
  const P: Pt[] = [], boat: boolean[] = [];
  for (let i = 0; i <= N; i++) {
    const s = (i / N) * r.len;
    let k = 0; while (k < r.cum.length - 2 && r.cum[k + 1] < s) k++;
    const u = (s - r.cum[k]) / ((r.cum[k + 1] - r.cum[k]) || 1);
    P.push([r.pts[k][0] + (r.pts[k + 1][0] - r.pts[k][0]) * u, r.pts[k][1] + (r.pts[k + 1][1] - r.pts[k][1]) * u]);
    boat.push(r.water.some(([a, b]) => s >= a && s <= b));
  }
  const pinTail = Math.ceil(70 / 8);
  const okAt = (i: number) => i >= N - pinTail || roadClear(era, P[i][0], P[i][1], boat[i]);
  const badIdx: number[] = []; for (let i = 0; i <= N; i++) if (!okAt(i)) badIdx.push(i);
  if (!badIdx.length) continue;
  // merge bad samples into runs (gaps under 7 samples join), then widen to clear anchors
  const runs: [number, number][] = [];
  for (const i of badIdx) { const l = runs[runs.length - 1]; if (l && i - l[1] < 7) l[1] = i; else runs.push([i, i]); }
  const anchorOk = (i: number) => i <= 0 || i >= N - pinTail || (okAt(i) && okAt(i - 1) && okAt(i + 1));
  const reps: { a: number; b: number; pts: Pt[] }[] = [];
  for (const [a0, b0] of runs) {
    let a = a0, b = b0;
    while (a > 0 && !(anchorOk(a) && a0 - a >= 4)) a--;
    while (b < N && !(anchorOk(b) && b - b0 >= 4)) b++;
    // windows merge when they touch the previous replacement
    const prev = reps[reps.length - 1];
    if (prev && a <= prev.b + 2) { prev.b = Math.max(prev.b, b); a = prev.a; reps.pop(); }
    // the planning box
    const xs = P.slice(a, b + 1).map((p) => p[0]), ys = P.slice(a, b + 1).map((p) => p[1]);
    const i0 = Math.max(0, Math.floor((Math.min(...xs) - 200) / CELL)), i1 = Math.max(i0, Math.min(GW - 1, Math.floor((Math.max(...xs) + 200) / CELL)));
    const j0 = Math.max(0, Math.floor((Math.min(...ys) - 200) / CELL)), j1 = Math.max(j0, Math.min(GH - 1, Math.floor((Math.max(...ys) + 200) / CELL)));
    const bw = i1 - i0 + 1, bh = j1 - j0 + 1;
    const gl = grid(era, false), gb = grid(era, true);
    // distance of each cell to the original line (sampled)
    const dev = new Float32Array(bw * bh).fill(1e9);
    for (let q = Math.max(0, a - 12); q <= Math.min(N, b + 12); q++) {
      const ci = Math.floor(P[q][0] / CELL), cj = Math.floor(P[q][1] / CELL);
      for (let dj = -26; dj <= 26; dj++) for (let di = -26; di <= 26; di++) {
        const I = ci + di - i0, J = cj + dj - j0;
        if (I < 0 || J < 0 || I >= bw || J >= bh) continue;
        const d = Math.hypot(di, dj) * CELL; if (d < dev[J * bw + I]) dev[J * bw + I] = d;
      }
    }
    const startPhase = boat[a] ? 0 : 1, goalPhase = boat[b] ? 0 : 1;
    // a lane lands near where it did: the first land sample after its water part
    let li = a; while (li < b && boat[li]) li++;
    const L = P[li];
    const walk = (i: number, j: number, ph: number) => (ph === 0 ? gb : gl)[(j + j0) * GW + i + i0] === 1;
    const shore = (i: number, j: number) => {
      let w = false, l = false;
      for (let dj = -5; dj <= 5; dj++) for (let di = -5; di <= 5; di++) { const I = i + i0 + di, J = j + j0 + dj; if (I < 0 || J < 0 || I >= GW || J >= GH) continue; if (gb[J * GW + I]) w = true; if (gl[J * GW + I]) l = true; }
      return w && l;
    };
    const cl = (v: number, hi: number) => Math.max(0, Math.min(hi, v));
    const start: [number, number] = [cl(Math.floor(P[a][0] / CELL) - i0, bw - 1), cl(Math.floor(P[a][1] / CELL) - j0, bh - 1)];
    const goal: [number, number] = [cl(Math.floor(P[b][0] / CELL) - i0, bw - 1), cl(Math.floor(P[b][1] / CELL) - j0, bh - 1)];
    const inb = (i: number, j: number) => i >= 0 && j >= 0 && i < bw && j < bh;
    const dist = new Float64Array(bw * bh * 2).fill(1e12), from = new Int32Array(bw * bh * 2).fill(-1);
    // binary heap
    const heap: [number, number][] = [];
    const push = (c: number, id: number) => { heap.push([c, id]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
    const pop = () => { const t = heap[0], l = heap.pop()!; if (heap.length) { heap[0] = l; let k = 0; for (;;) { let c = 2 * k + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[k][0] <= heap[c][0]) break; [heap[k], heap[c]] = [heap[c], heap[k]]; k = c; } } return t; };
    const sid = (i: number, j: number, ph: number) => ((j * bw + i) << 1) | ph;
    dist[sid(start[0], start[1], startPhase)] = 0; push(0, sid(start[0], start[1], startPhase));
    let found = -1;
    while (heap.length) {
      const [c, id] = pop();
      if (c > dist[id]) continue;
      const ph = id & 1, cell = id >> 1, i = cell % bw, j = (cell / bw) | 0;
      if (i === goal[0] && j === goal[1] && ph === goalPhase) { found = id; break; }
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const I = i + di, J = j + dj;
        if (!inb(I, J)) continue;
        const exempt = (I === goal[0] && J === goal[1]) || (I === start[0] && J === start[1]);
        if (!exempt && !walk(I, J, ph)) continue;
        // a diagonal step needs one open side
        if (di && dj && !exempt && (!walk(i + di, j, ph) && !walk(i, j + dj, ph))) continue;
        const step = Math.hypot(di, dj) * (1 + dev[J * bw + I] / 40);
        const n = sid(I, J, ph);
        if (c + step < dist[n]) { dist[n] = c + step; from[n] = id; push(c + step, n); }
      }
      // landing: from clear water step ashore onto clear land within 6 cells (across the bank)
      if (ph === 0 && goalPhase === 1) for (let dj = -6; dj <= 6; dj++) for (let di = -6; di <= 6; di++) {
        const I = i + di, J = j + dj;
        if (!inb(I, J) || Math.hypot(cc(I + i0, J + j0)[0] - L[0], cc(I + i0, J + j0)[1] - L[1]) > 90 || !(walk(I, J, 1) || (I === goal[0] && J === goal[1]))) continue;
        const n = sid(I, J, 1), cost = c + 1 + Math.hypot(di, dj) * 1.5;
        if (cost < dist[n]) { dist[n] = cost; from[n] = id; push(cost, n); }
      }
    }
    if (found < 0) { console.error(`no path ${era} ${r.id} samples ${a}-${b} at ${P[a].map(Math.round)} start ${start} goal ${goal} phases ${startPhase}>${goalPhase} box ${i0},${j0} ${bw}x${bh} startOk ${walk(start[0], start[1], startPhase)} goalOk ${walk(goal[0], goal[1], goalPhase)}`); continue; }
    const path: { p: Pt; ph: number }[] = [];
    for (let id = found; id >= 0; id = from[id]) { const cell = id >> 1; path.push({ p: cc((cell % bw) + i0, ((cell / bw) | 0) + j0), ph: id & 1 }); }
    path.reverse();
    const sw = path.findIndex((q, k) => k > 0 && q.ph !== path[k - 1].ph);
    // string-pull: drop vertices whose neighbours see each other over clear ground
    const seeOk = (p: Pt, q: Pt, ph: number) => { const L = Math.hypot(q[0] - p[0], q[1] - p[1]); for (let t = 0; t <= L; t += 3) if (!roadClear(era, p[0] + ((q[0] - p[0]) * t) / L, p[1] + ((q[1] - p[1]) * t) / L, ph === 0)) return false; return true; };
    const pts: Pt[] = [P[a]];
    let k = 0;
    const lastIdx = path.length - 1;
    while (k < lastIdx) {
      let n = k + 1;
      for (let t = Math.min(lastIdx, k + 40); t > k + 1; t--) if (path[t].ph === path[k].ph && (sw < 0 || t <= sw - 1 || k >= sw) && seeOk(path[k].p, path[t].p, path[k].ph)) { n = t; break; }
      pts.push(path[n].p); k = n;
    }
    pts[pts.length - 1] = P[b];
    if (sw >= 0) (landings[era] = landings[era] || {})[r.id] = [Math.round(path[sw - 1].p[0]), Math.round(path[sw - 1].p[1])];
    // keep control points no further apart than 70 px
    const dense: Pt[] = [];
    for (let q = 0; q < pts.length; q++) {
      dense.push(pts[q]);
      if (q + 1 < pts.length) { const L = Math.hypot(pts[q + 1][0] - pts[q][0], pts[q + 1][1] - pts[q][1]), n = Math.floor(L / 70); for (let t = 1; t <= n; t++) dense.push([pts[q][0] + ((pts[q + 1][0] - pts[q][0]) * t) / (n + 1), pts[q][1] + ((pts[q + 1][1] - pts[q][1]) * t) / (n + 1)]);}
    }
    reps.push({ a, b, pts: dense.map((p) => [Math.round(p[0]), Math.round(p[1])] as Pt) });
  }
  if (!reps.length) continue;
  const def = (ERA_SHAPES[era] && ERA_SHAPES[era]![r.id]) || SHAPES[r.id];
  const idxOf = (c: Pt) => { let bi = 0, bd = 1e9; P.forEach((p, i) => { const d = Math.hypot(p[0] - c[0], p[1] - c[1]); if (d < bd) { bd = d; bi = i; } }); return bi; };
  const out: Pt[] = [];
  let ri = 0;
  def.forEach((c, ci) => {
    const idx = idxOf(c);
    while (ri < reps.length && reps[ri].a <= idx) { if (idx > reps[ri].b) { out.push(...reps[ri].pts); ri++; } else break; }
    if (!reps.some((q) => idx >= q.a && idx <= q.b)) out.push(c);
  });
  while (ri < reps.length) out.push(...reps[ri++].pts);
  (shapes[era] = shapes[era] || {})[r.id] = out;
}
console.log('SHAPES');
for (const e of Object.keys(shapes)) { console.log(`  ${e}: {`); for (const id of Object.keys(shapes[e])) console.log(`    ${id}: ${JSON.stringify(shapes[e][id])},`); console.log('  },'); }
console.log('LANDING');
for (const e of Object.keys(landings)) { console.log(`  ${e}: {`); for (const id of Object.keys(landings[e])) console.log(`    ${id}: ${JSON.stringify(landings[e][id])},`); console.log('  },'); }
