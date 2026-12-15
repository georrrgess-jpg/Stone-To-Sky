import { MAPS } from '../src/data/maps';
import { arrivalRoster } from '../src/meta/save';
import { botPlay, botBest } from '../src/sim/bot';
import { ERA_HP, ERAS } from '../src/data/eras';
import { BALANCE } from '../src/gen/balance';
for (const id of process.argv.slice(2)) {
  const m = MAPS[id]; let k = BALANCE[id]; let n = 0;
  const cfg = (seed: number) => ({ mapId: id, mode: 'story' as const, seed, roster: arrivalRoster(id) });
  const run = () => botPlay(m, { mapId: id, mode: 'run', seed: 7, roster: [...ERAS[m.era].towers, ERAS[m.era].support], leg: 0 } as any, { project: 0 }).won;
  const ok = () => [0, 1].every((p) => botPlay(m, cfg(7), { project: p }).won && botBest(m, cfg(7), { project: p }).won) && (id !== 'water_wheel' || run());
  while (!ok() && n++ < 40) { k = Math.round(k * 0.97 * 1000) / 1000; BALANCE[id] = k; }
  console.log(id, 'k', Math.round(k * 100) / 100, 'steps', n);
}
