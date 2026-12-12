// Valley home: the living map, district markers, dock, Play card and the map briefing.
import type { EraId } from '../types';
import { ERA_ORDER } from '../types';
import type { App, Screen } from '../app';
import { ERAS, ITEM, itemsOfEra } from '../data/eras';
import { MAPS, WORLD_H, WORLD_W, isOpenGround } from '../data/maps';
import { STAMP_DECOR } from '../data/challenges';
import { TOWER } from '../data/towers';
import { chestsReady, cleared, eraOpen, eraStars, hasBadge, isEquipped, mapOpen, nextStoryMap, rosterFor } from '../meta/save';
import { ValleyProp, ValleyView } from '../render/world';
import { spriteEl } from '../render/assets';
import { ERA_DECISION, ERA_NAME, MAP_BUILDING, mapName, projectName, roleName, t, towerName } from '../strings';
import { btn, clear, h, icon, roleChip, stars } from './dom';
import { openChallenges, openChests, openSettings, openTimeline, openTowers } from './menus';

const NODE: [number, number][] = [[660, 452], [352, 330], [486, 612], [934, 522], [1300, 610]];
const BUILDING = (era: EraId) => { const e = ERAS[era]; return [e.support, e.towers[1] + '_b', e.towers[2] + '_a', 'gate_' + era, 'legend_' + era]; };
const spotCache: Record<string, [number, number][]> = {};
/** Open-meadow display spots for collection finds, the same every visit. */
function spots(era: EraId): [number, number][] {
  if (spotCache[era]) return spotCache[era];
  const out: [number, number][] = [];
  for (let y = 322; y <= 640; y += 92) for (let x = 190 + ((y / 92) % 2) * 50; x <= 1150; x += 104) {
    if (!isOpenGround(era, x, y, 26)) continue;
    if (NODE.some((n) => Math.hypot(n[0] - x, n[1] - 30 - y) < 104)) continue;
    out.push([x, y]);
  }
  // spread: walk the list with a fixed stride so neighbours are not filled first
  const picked: [number, number][] = [];
  for (let i = 0, k = 0; i < out.length; i++) { k = (k + 7) % out.length; while (picked.includes(out[k])) k = (k + 1) % out.length; picked.push(out[k]); }
  return (spotCache[era] = picked);
}

export class HomeScreen implements Screen {
  el: HTMLElement;
  era: EraId;
  host: HTMLElement;
  private nodes: HTMLElement;
  private view!: ValleyView;
  private E: Record<string, HTMLElement> = {};

  constructor(public app: App, open?: string) {
    const s = app.save;
    if (!eraOpen(s, s.era)) s.era = 'stone';
    this.era = s.era;
    const E = this.E;
    this.el = h('div', { class: 'home' },
      h('div', { class: 'hud hud-tl' }, (E.era = h('button', { class: 'pill pill-era', type: 'button', onclick: () => this.open('timeline') })), (E.stars = h('div', { class: 'pill pill-num' }))),
      h('div', { class: 'hud hud-tr' }, btn(null, 'round', () => this.open('settings'), 'settings', { 'aria-label': t('nav.settings') })),
      (E.dock = h('nav', { class: 'dock', 'aria-label': 'Main' })),
      (this.nodes = h('div', { class: 'nodes' })),
      (E.play = h('div', { class: 'playcard' })),
      (this.host = h('div', { class: 'host hidden' })));
    this.render();
    if (open) this.open(open);
  }
  setEra(era: EraId) { this.era = era; this.app.save.era = era; this.app.persist(); this.render(); this.resize(); }
  resize() {
    const dock = this.E.dock.getBoundingClientRect(), ui = this.el.getBoundingClientRect();
    const side = dock.height > dock.width;
    this.app.world.setView(this.era, { x: 0, y: 0, w: WORLD_W, h: WORLD_H }, null, side ? { l: dock.right - ui.left, t: 0, r: 0, b: 0 } : { l: 0, t: 0, r: 0, b: ui.bottom - dock.top });
    this.place();
  }
  frame(now: number, dt: number) {
    this.app.world.drawValley(this.view, now, dt);
    const ready = chestsReady(this.app.save);
    if (ready !== this.badgeN) {
      this.badgeN = ready;
      const b = this.E.dock.querySelector('[data-tab="chests"]');
      if (b) { b.querySelector('.badge')?.remove(); if (ready) b.append(h('i', { class: 'badge' }, String(ready))); }
    }
  }
  private badgeN = -1;
  private place() {
    const w = this.app.world;
    this.nodes.querySelectorAll<HTMLElement>('.node').forEach((n) => { const p = w.toScreen(parseFloat(n.dataset.x!), parseFloat(n.dataset.y!)); n.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`; });
  }
  render() {
    const app = this.app, s = app.save, era = this.era, e = ERAS[era], E = this.E;
    // valley props: buildings for cleared maps, then collection finds on display
    const props: ValleyProp[] = [];
    const sprites = BUILDING(era);
    e.maps.forEach((id, i) => { if (cleared(s, id)) props.push({ key: sprites[i], x: NODE[i][0], y: NODE[i][1] - 6, w: i === 4 ? 170 : 124, h: i === 4 ? 160 : 118, glow: i === 4 }); });
    const sp = spots(era);
    const owned = s.chests[era].owned;
    itemsOfEra(era).forEach((it, i) => {
      if (!owned.includes(it.id) || i >= sp.length) return;
      if (it.kind !== 'civic' && it.kind !== 'landmark' && !isEquipped(s, it.id)) return;
      props.push({ key: 'item_' + it.id, x: sp[i][0], y: sp[i][1], w: it.kind === 'landmark' ? 150 : 92, h: it.kind === 'landmark' ? 150 : 92, glow: it.kind === 'landmark', bob: it.slot === 'boat' });
    });
    const decor = STAMP_DECOR.slice(0, Math.floor(s.weekly.stamps.length / 4));
    this.view = { era, props, villagers: 2 + e.maps.filter((m) => cleared(s, m)).length * 2, decor, reduced: s.settings.reduced, trim: app.trim(era) };
    // top pills
    clear(E.era); E.era.append(icon('timeline', 18), h('span', null, h('b', null, ERA_NAME[era]), h('small', null, e.year)));
    clear(E.stars); E.stars.append(icon('star', 18), h('b', null, eraStars(s, era) + '/15'));
    if (hasBadge(s, era)) E.stars.append(icon('check', 14));
    // dock
    clear(E.dock);
    const ready = chestsReady(s); this.badgeN = ready;
    for (const [id, ic] of [['valley', 'valley'], ['towers', 'towers'], ['chests', 'chests'], ['challenges', 'challenges']] as const) {
      E.dock.append(h('button', { class: 'dock-b' + (id === 'valley' ? ' on' : ''), type: 'button', 'data-tab': id, onclick: () => (id === 'valley' ? this.close() : this.open(id)) }, icon(ic, 26), h('span', null, t('nav.' + id)), id === 'chests' && ready ? h('i', { class: 'badge' }, String(ready)) : null));
    }
    // district markers
    clear(this.nodes);
    const next = nextStoryMap(s);
    e.maps.forEach((id, i) => {
      const open = mapOpen(s, id), done = cleared(s, id), rec = s.maps[id];
      const n = h('button', { class: 'node' + (done ? ' done' : open ? ' open' : ' locked') + (id === next ? ' next' : ''), type: 'button', 'data-x': NODE[i][0], 'data-y': NODE[i][1] + (done ? 14 : -10), 'data-map': id, 'aria-label': mapName(id), onclick: () => (open ? this.briefing(id) : app.toast(t('tw.lockedBy', { name: mapName(e.maps[i === 4 ? 3 : i === 3 ? 1 : 0]) }))) },
        h('span', { class: 'node-dot' }, done ? stars(rec.stars, 11) : icon(open ? (i === 4 ? 'flag' : 'play') : 'lock', 16)),
        h('span', { class: 'node-name' }, mapName(id)));
      this.nodes.append(n);
    });
    // play card
    clear(E.play);
    if (s.battle) {
      E.play.append(h('small', null, mapName((s.battle as any).cfg.mapId)), btn(t('resume'), 'primary big', () => { if (!app.resumeBattle()) this.render(); }, 'play', { id: 'play' }));
    } else if (next) {
      const here = ERAS[era].maps.includes(next);
      E.play.append(h('small', null, here ? mapName(next) : ERA_NAME[ERA_ORDER.find((x) => ERAS[x].maps.includes(next))!]),
        btn(t('play'), 'primary big', () => { if (!here) { this.setEra(ERA_ORDER.find((x) => ERAS[x].maps.includes(next))!); } this.briefing(next); }, 'play', { id: 'play' }));
    } else E.play.append(h('small', null, t('allCleared')), btn(t('nav.challenges'), 'primary big', () => this.open('challenges'), 'challenges', { id: 'play' }));
    if (s.goal && TOWER[s.goal]) E.play.prepend(h('button', { class: 'pill pill-goal', type: 'button', onclick: () => this.open('towers') }, icon('pin', 14), h('span', null, t('tryTower') + ': ' + towerName(s.goal))));
    this.place();
  }
  open(what: string) {
    const [name, a, b2] = what.split(':');
    clear(this.host); this.host.className = 'host';
    this.E.dock.querySelectorAll('.dock-b').forEach((x) => x.classList.toggle('on', (x as HTMLElement).dataset.tab === name));
    if (name === 'towers') openTowers(this, a as EraId);
    else if (name === 'chests') openChests(this, a as EraId, b2 === 'open');
    else if (name === 'challenges') openChallenges(this);
    else if (name === 'settings') openSettings(this);
    else if (name === 'timeline') openTimeline(this);
    this.app.sfx('tap');
  }
  close() {
    clear(this.host); this.host.className = 'host hidden';
    this.E.dock.querySelectorAll('.dock-b').forEach((x) => x.classList.toggle('on', (x as HTMLElement).dataset.tab === 'valley'));
    this.render();
  }
  /** Map briefing: what is coming, what you have, what it builds. One tap to play. */
  briefing(id: string) {
    const app = this.app, s = app.save, m = MAPS[id], era = m.era, rec = s.maps[id];
    const roster = rosterFor(s, id);
    const roles = Array.from(new Set(m.waves.flatMap((w) => w.groups.map((g) => g.role))));
    const start = () => app.startBattle({ mapId: id, mode: cleared(s, id) ? 'replay' : 'story', seed: (Date.now() & 0xfffff) | 1, roster, noProject: id === 'river_camp' });
    
    clear(this.host); this.host.className = 'host brief';
    const both = rec && rec.projects.length > 1 && m.projects;
    this.host.append(h('div', { class: 'sheet', role: 'dialog' },
      h('div', { class: 'sheet-head' }, h('div', null, h('b', null, mapName(id)), h('small', null, ERA_NAME[era] + ' · ' + t('waves', { n: cleared(s, id) && id === 'river_camp' ? 8 : m.waves.length }))), rec ? stars(rec.stars, 18) : null, btn(null, 'round small', () => this.close(), 'close', { 'aria-label': t('close') })),
      h('div', { class: 'brief-grid' },
        h('div', { class: 'brief-col' },
          h('small', { class: 'label' }, t('res.newBuilding')), h('p', null, MAP_BUILDING[id] || ''),
          h('small', { class: 'label' }, t('line.challenge')), h('p', null, t('star.' + m.challenge.type, { n: m.challenge.n || 0 })),
          m.projects ? h('small', { class: 'label' }, t('line.project')) : null,
          m.projects ? h('p', null, m.projects.map((p, i) => projectName(p.id) + (rec && rec.projects.includes(i) ? ' ✓' : '')).join('  ·  ')) : null,
          both ? h('div', { class: 'seg' }, m.projects!.map((p, i) => h('button', { class: 'seg-b' + (rec.show === i ? ' on' : ''), type: 'button', onclick: (ev: Event) => { rec.show = i; app.persist(); (ev.currentTarget as HTMLElement).parentElement!.querySelectorAll('.seg-b').forEach((x, k) => x.classList.toggle('on', k === i)); } }, projectName(p.id)))) : null),
        h('div', { class: 'brief-col' },
          h('small', { class: 'label' }, t('nav.towers')), h('div', { class: 'chips' }, roster.map((tid) => h('span', { class: 'chip', title: towerName(tid) }, spriteEl(tid, 40, 36), h('small', null, towerName(tid))))),
          h('small', { class: 'label' }, t('line.forecast')), h('div', { class: 'chips' }, roles.map((r) => h('span', { class: 'chip', title: roleName(r) }, roleChip(r, era, 34), h('small', null, roleName(r, true))))),
          h('p', { class: 'muted' }, ERA_DECISION[era]))),
      h('div', { class: 'row end' }, btn(cleared(s, id) ? t('replay') : t('play'), 'primary big', () => start(), 'play', { id: 'brief-play' }))));
    app.sfx('tap');
  }
}
export const makeHome = (app: App, open?: string) => new HomeScreen(app, open);
export { ITEM };
