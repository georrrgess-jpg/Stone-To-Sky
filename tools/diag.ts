// Diagnostic: play maps with the bot and print where things leak. `node tools/run.mjs tools/diag.ts [mul] [map...]`
import { MAP_LIST, MAPS } from '../src/data/maps';
import { arrivalRoster } from '../src/meta/save';
import { botPlay } from '../src/sim/bot';
import { ERA_HP } from '../src/data/eras';
import { TOWER } from '../src/data/towers';

const mul = parseFloat(process.argv[2] || '0.5');
const only = process.argv.slice(3);
for (const m of MAP_LIST) {
  if (only.length && !only.includes(m.id)) continue;
  const roster = arrivalRoster(m.id);
  const r = botPlay(m, { mapId: m.id, mode: 'story', seed: 7, roster, hpMul: ERA_HP[m.era] * mul }, { project: 0 });
  const by: Record<string, number> = {};
  for (const l of r.st.stats.leaks) { const k = `${m.routes[l.route].id}/${l.role}`; by[k] = (by[k] || 0) + 1; }
  const towers = r.st.towers.map((t) => `${t.def}${t.lvl}${t.branch >= 0 ? 'ab'[t.branch] : ''}@${t.site}:${Math.round(t.dealt)}`).join(' ');
  console.log(`${m.id.padEnd(14)} ${r.won ? 'WON ' + r.health : 'LOST@' + r.waves} routes ${m.built.map((q) => q.id + ':' + Math.round(q.len)).join(',')} sites ${m.sites.map((s) => s.id + '(' + s.x + ',' + s.y + ')').join(' ')}`);
  console.log(`   leaks ${JSON.stringify(by)} spent ${r.st.stats.spent} left ${r.st.supplies}`);
  console.log(`   ${towers}`);
  void TOWER;
}
