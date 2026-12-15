// Quick win-rate / lives-lost measurement across maps for several bot skill levels. Usage: node tools/run.mjs tools/measure.ts [--only=a,b] [--seeds=N]
import { MAP_LIST } from '../src/data/maps';
import { arrivalRoster } from '../src/meta/save';
import { botPlay, botBest, BotOptions } from '../src/sim/bot';
import { ERA_HP } from '../src/data/eras';
import { BALANCE } from '../src/gen/balance';
const args = process.argv.slice(2);
const only = (args.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const NS = +((args.find((a) => a.startsWith('--seeds=')) || '').slice(8) || 3);
const SCALE = +((args.find((a) => a.startsWith('--scale=')) || '').slice(8) || 1);
const SEEDS = [7, 11, 23, 31, 47, 59].slice(0, NS);
const levels: Record<string, (m: any, s: number, v: number) => any> = {
  lazy: (m, s, v) => botPlay(m, cfg(m, s), { style: 'lazy', vary: v, project: 0 }),
  weak: (m, s, v) => botPlay(m, cfg(m, s), { style: 'mixed', noFinals: true, vary: v + 3, project: v % 2 }),
  mixed: (m, s, v) => botPlay(m, cfg(m, s), { style: 'mixed', vary: v, project: v % 2 }),
  early: (m, s, v) => botPlay(m, cfg(m, s), { style: 'mixed', early: true, earlyUntil: 0.4, earlyMax: 1, vary: v, project: v % 2 }),
  strong: (m, s, v) => botBest(m, cfg(m, s), { vary: v, project: v % 2 }),
};
const only2 = (args.find((a) => a.startsWith('--levels=')) || '').slice(9).split(',').filter(Boolean);
const DIF = (args.find((a) => a.startsWith('--diff=')) || '').slice(7) || undefined;
function cfg(m: any, seed: number) { return { difficulty: DIF as any, mapId: m.id, mode: 'story' as const, seed, roster: arrivalRoster(m.id), hpMul: ERA_HP[m.era as keyof typeof ERA_HP] * (BALANCE[m.id] ?? 1) * (m.lesson ? 1 : SCALE) * (m.lesson ? 0.5 : 1) }; }
const agg: Record<string, { w: number; n: number; lost: number; hp: number }> = {};
const byEra: Record<string, Record<string, { w: number; n: number }>> = {};
for (const m of MAP_LIST) {
  if (only.length && !only.includes(m.id)) continue;
  const row: string[] = [];
  for (const [name, fn] of Object.entries(levels)) {
    if (only2.length && !only2.includes(name)) continue;
    let w = 0, lost = 0, hp = 0;
    SEEDS.forEach((s, i) => { const r = fn(m, s, i); if (r.won) w++; lost += (r.healthMax - r.health) / r.healthMax; hp += r.healthMax - r.health; });
    const a = (agg[name] ||= { w: 0, n: 0, lost: 0, hp: 0 }); a.w += w; a.n += SEEDS.length; a.lost += lost; a.hp += hp;
    const e = ((byEra[m.era] ||= {})[name] ||= { w: 0, n: 0 }); e.w += w; e.n += SEEDS.length;
    row.push(`${name} ${w}/${SEEDS.length} -${Math.round(100 * lost / SEEDS.length)}%`);
  }
  console.log(m.id.padEnd(14), m.era.padEnd(8), row.join(' | '));
}
for (const [k, a] of Object.entries(agg)) console.log('TOTAL', k, `win ${(100 * a.w / a.n).toFixed(0)}%  avg gate lost ${(100 * a.lost / a.n).toFixed(0)}%`);
for (const [era, o] of Object.entries(byEra)) console.log('ERA', era.padEnd(8), Object.entries(o).map(([k, e]) => `${k} ${Math.round(100 * e.w / e.n)}%`).join(' '));
