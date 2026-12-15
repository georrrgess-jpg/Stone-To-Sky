// Wave curve: share of runs leaking at each wave (mixed bot) and lazy bot's death wave, over all story maps.
import { MAP_LIST } from '../src/data/maps';
import { arrivalRoster } from '../src/meta/save';
import { botPlay } from '../src/sim/bot';
import { ERA_HP } from '../src/data/eras';
import { BALANCE } from '../src/gen/balance';
const leak: number[] = [], runs: number[] = []; const lazyEnd: number[] = [];
for (const m of MAP_LIST) { if (m.lesson) continue;
  for (const [i, s] of [7, 11, 23, 31].entries()) {
    const cfg = { mapId: m.id, mode: 'story' as const, seed: s, roster: arrivalRoster(m.id), hpMul: ERA_HP[m.era as keyof typeof ERA_HP] * (BALANCE[m.id] ?? 1) };
    const r = botPlay(m, cfg, { style: 'mixed', vary: i, project: i % 2 });
    const n = m.waves.length; for (let w = 0; w < n; w++) { const f = (w + 0.5) / n; const b = Math.min(9, Math.floor(f * 10)); runs[b] = (runs[b] || 0) + 1 / Math.ceil(n / 10); }
    for (const l of r.st.stats.leaks as any[]) { const w = l.wave ?? l.w ?? 0; const b = Math.min(9, Math.floor(((w + 0.5) / n) * 10)); leak[b] = (leak[b] || 0) + (l.n || 1); }
    const z = botPlay(m, cfg, { style: 'lazy', vary: i, project: 0 }); if (!z.won) lazyEnd.push((z.waves + 1) / n);
  } }
console.log('leaks per decile of map progress', leak.map((x) => x || 0).join(' '));
console.log('lazy death at share of waves: mean', (lazyEnd.reduce((a, b) => a + b, 0) / lazyEnd.length).toFixed(2), 'n', lazyEnd.length);
