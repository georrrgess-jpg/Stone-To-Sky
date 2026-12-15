// Valley home: the living map, district markers joined by a path, dock, Play card and the map briefing.
import type { EraId } from '../types';
import { logoCanvas, titleFonts } from './logo';
import { ERA_ORDER } from '../types';
import type { App, Screen } from '../app';
import { ERAS, ENEMY, ITEM, MAP_ERA } from '../data/eras';
import { MAPS, WORLD_H, WORLD_W, isOpenGround } from '../data/maps';
import { STAMP_DECOR } from '../data/challenges';
import { TOWER } from '../data/towers';
import { chestSources, chestsReady, cleared, eraIsNew, eraOpen, eraStars, hasBadge, mapOpen, markEraSeen, nextStoryMap, rosterFor } from '../meta/save';
import { ruleKeys } from './battle';
import { ValleyProp, ValleyView } from '../render/world';
import { spriteEl } from '../render/assets';
import { roleBadges } from '../sim/battle';
import { ERA_DECISION, ERA_NAME, MAP_BUILDING, eraRoleName, mapName, projectName, t, towerName } from '../strings';
import { badgeIcons, btn, clear, countTo, h, icon, altBoss, installPress, roleChip, stars, setSkin, foeName, towerRoles, roleTag } from './dom';
import { openChallenges, openChests, openGuide, openSettings, openTimeline, openTowers } from './menus';
import { eraPerkLines, harvestIcon, openBuilder, vbIcon } from './builder';
import { PLOTS, PlotId, builderNews, dayKey, plotKey, plotLevel, withPerks } from '../meta/valley';
import type { ValleyPlot } from '../render/world';
import { Tips } from './tips';
import { Tour, TourId, takeTour, tourSeen } from './tour';

const NODE: [number, number][] = [[660, 452], [352, 330], [486, 612], [934, 522], [1300, 610]];
/** The story path between district markers: arrival → either district → meeting map → finale. */
const EDGES: [number, number][] = [[0, 1], [0, 2], [1, 3], [2, 3], [3, 4]];
const BUILDING = (era: EraId) => { const e = ERAS[era]; return [e.support, e.towers[1] + '_b', e.towers[2] + '_a', 'gate_' + era, 'legend_' + era]; };
/** Valley Builder plot centres (homes, store, wall, forge, market, shrine) on the open meadow every valley shares. */
const PLOT_AT: [number, number][] = [[540, 500], [790, 540], [640, 640], [340, 520], [420, 420], [240, 410]];
const plotCache: Record<string, [number, number][]> = {};
/** The six building plots for an era: the fixed centres, nudged onto open ground if an era's painting needs it. */
/** Points along the dotted story path (the same gentle curves home draws), in world units. */
const PATH_PTS: [number, number][] = EDGES.flatMap(([i, j]) => {
  const a = NODE[i], b = NODE[j], ay = a[1] - 8, by = b[1] - 8;
  const mx = (a[0] + b[0]) / 2, my = (ay + by) / 2, dx = b[0] - a[0], dy = by - ay, cx = mx - dy * 0.14, cy = my + dx * 0.14;
  return Array.from({ length: 25 }, (_, k): [number, number] => { const u = k / 24, v = 1 - u; return [v * v * a[0] + 2 * u * v * cx + u * u * b[0], v * v * ay + 2 * u * v * cy + u * u * by]; });
});
/** Painted dressing the ground mask reads as open grass (fences, hay racks, formal gardens, a bandstand), in world
 *  units [left, top, right, bottom]: no plot or find stands on it. Checked against each era's painting. */
const PAINTED: Partial<Record<EraId, [number, number, number, number][]>> = {
  norse: [[170, 515, 320, 745], [300, 570, 475, 745]], // hay rack and the barley field fence
  renaissance: [[0, 480, 300, 760], [300, 565, 475, 760], [140, 715, 580, 900]], // formal lemon garden and the vineyard
  jazz: [[0, 470, 395, 745], [395, 570, 475, 745], [0, 360, 225, 470]], // bandstand, greenhouse, picket fence and the park trees
};
const onPainted = (era: EraId, l: number, t: number, r: number, b: number) => (PAINTED[era] || []).some((q) => l < q[2] && r > q[0] && t < q[3] && b > q[1]);
/** Whether a building standing on (x, y) would cover a district marker (circle and name) or the story path. */
function plotClear(x: number, y: number, path = true): boolean {
  const l = x - 50, r = x + 50, t = y - 100, b = y + 14;
  if (NODE.some((n) => l < n[0] + 72 && r > n[0] - 72 && t < n[1] + 44 && b > n[1] - 80)) return false;
  return !path || !PATH_PTS.some((p) => p[0] > l - 6 && p[0] < r + 6 && p[1] > t - 4 && p[1] < b + 6);
}
/** The six building plots for an era: the preferred centres, moved to the nearest open ground that keeps clear of the
 *  district markers, the path between them and the other plots. */
export function plotSpots(era: EraId): [number, number][] {
  if (plotCache[era]) return plotCache[era];
  const out: [number, number][] = [];
  const apart = (x: number, y: number) => out.every((q) => Math.abs(q[0] - x) > 104 || Math.abs(q[1] - y) > 100);
  // left of x 270 sits under the dock and the bottom right under the Play card on phones
  const find = (x: number, y: number, path: boolean, ground: number) => {
    let best: [number, number] | null = null, bd = 1e9;
    for (let py = 320; py <= 740; py += 10) for (let px = 270; px <= 1340; px += 10) {
      if (px > 1080 && py > 640) continue;
      const d = Math.hypot(px - x, (py - y) * 1.3);
      if (d >= bd || !apart(px, py) || !plotClear(px, py, path) || !isOpenGround(era, px, py, ground) || onPainted(era, px - 50, py - 100, px + 50, py + 14)) continue;
      best = [px, py]; bd = d;
    }
    return best;
  };
  for (const [x, y] of PLOT_AT) out.push(find(x, y, true, 36) || find(x, y, true, 24) || find(x, y, false, 24) || [x, y]);
  return (plotCache[era] = out);
}
const spotCache: Record<string, [number, number][]> = {};
/** Open-meadow display spots for collection finds, clear of district markers and building plots, the same every visit. */
export function findSpots(era: EraId): [number, number][] {
  if (spotCache[era]) return spotCache[era];
  const plots = plotSpots(era);
  const cand: [number, number][] = [];
  for (let y = 322; y <= 680; y += 23) for (let x = 190; x <= 1150; x += 26) {
    if (!isOpenGround(era, x, y, 26) || onPainted(era, x - 40, y - 80, x + 40, y + 10)) continue;
    if (NODE.some((n) => Math.hypot(n[0] - x, n[1] - 30 - y) < 104)) continue;
    if (plots.some((p) => Math.hypot(p[0] - x, (p[1] - y) * 1.25) < 105)) continue;
    cand.push([x, y]);
  }
  // spread: farthest-point picks, starting from the left, so neighbours are not filled first
  const out: [number, number][] = [];
  while (cand.length) {
    let bi = -1, bs = -1;
    cand.forEach((p, i) => { const sc = out.length ? Math.min(...out.map((q) => Math.hypot(q[0] - p[0], (q[1] - p[1]) * 1.3))) : 1e6 - p[0]; if (sc > bs) { bs = sc; bi = i; } });
    if (bs < 88) break;
    out.push(cand.splice(bi, 1)[0]);
  }
  return (spotCache[era] = out);
}
const SVGNS = 'http://www.w3.org/2000/svg';

export class HomeScreen implements Screen {
  el: HTMLElement;
  era: EraId;
  host: HTMLElement;
  private nodes: HTMLElement;
  private paths: SVGSVGElement;
  private view!: ValleyView;
  private E: Record<string, HTMLElement> = {};
  tips: Tips;
  tour: Tour | null = null;
  private touring = false;
  private offKey: () => void;
  /** plots built or upgraded since the valley was last shown: they play their build animation on return */
  private fresh = new Set<string>();

  constructor(public app: App, open?: string) {
    const s = app.save;
    if (!eraOpen(s, s.era)) s.era = 'stone';
    this.era = s.era;
    const E = this.E;
    this.paths = document.createElementNS(SVGNS, 'svg') as SVGSVGElement;
    this.paths.setAttribute('class', 'paths'); this.paths.setAttribute('aria-hidden', 'true');
    this.el = h('div', { class: 'home' },
      h('div', { class: 'hud hud-tl' }, (E.era = h('button', { class: 'pill pill-era', type: 'button', onclick: () => this.open('timeline') })), (E.stars = h('div', { class: 'pill pill-num', title: t('stars') })),
        (E.harvest = h('button', { class: 'pill pill-num pill-harvest', type: 'button', title: t('harvest'), 'aria-label': t('harvest'), onclick: () => this.open('build') }))),
      h('div', { class: 'hud hud-tr' }, btn(null, 'round', () => this.open('settings'), 'settings', { 'aria-label': t('nav.settings') }), btn(null, 'round', () => this.open('guide'), 'book', { 'aria-label': t('guide.title'), title: t('guide.title') })),
      (E.title = h('div', { class: 'home-title', 'aria-hidden': 'true' })),
      (E.dock = h('nav', { class: 'dock', 'aria-label': 'Main' })),
      (this.nodes = h('div', { class: 'nodes' })),
      (E.play = h('div', { class: 'playcard' })),
      (this.host = h('div', { class: 'host hidden' })),
      (E.tipHost = h('div', { class: 'tip-host' })));
    this.tips = new Tips(app, E.tipHost);
    installPress(app.ui, () => app.buzz(8), () => app.save.settings.reduced);
    const onKey = (e: KeyboardEvent) => this.key(e);
    window.addEventListener('keydown', onKey);
    this.offKey = () => window.removeEventListener('keydown', onKey);
    this.render();
    if (open) this.open(open);
    else if (!app.save.settings.reduced) { this.el.classList.add('enter'); setTimeout(() => { this.el.classList.remove('enter'); this.place(); }, 1600); }
  }
  destroy() { this.offKey(); this.tips.hide(); this.tour?.end(); }
  /** Esc closes the top-most thing: a sheet over a page, then the page or briefing. */
  private key(e: KeyboardEvent) {
    if (e.key !== 'Escape' || document.querySelector('.reveal-host')) return;
    const sheet = this.host.querySelector('.overlay');
    if (sheet) { sheet.remove(); this.app.sfx('back'); return; }
    if (!this.host.classList.contains('hidden')) { this.close(); this.app.sfx('back'); }
  }
  setEra(era: EraId) {
    const s = this.app.save, fresh = eraIsNew(s, era);
    // an inserted age the player was already past is marked new until they first open it
    if (fresh) markEraSeen(s, era);
    this.era = era; s.era = era; this.app.persist(); this.render(); this.resize();
    if (fresh) this.app.toast(t('tl.newAge') + ': ' + ERA_NAME[era] + ' · ' + ERAS[era].year);
  }
  resize() {
    const dock = this.E.dock.getBoundingClientRect(), ui = this.el.getBoundingClientRect();
    const side = dock.height > dock.width;
    this.app.world.setView(this.era, { x: 0, y: 0, w: WORLD_W, h: WORLD_H }, null, side ? { l: dock.right - ui.left, t: 0, r: 0, b: 0 } : { l: 0, t: 0, r: 0, b: ui.bottom - dock.top });
    this.place();
    this.tips.place();
    this.tour?.place();
  }
  /** Run a guided tour over the valley (first run, or replayed from Help). */
  runTour(id: TourId) {
    if (this.tour || this.touring) return;
    this.touring = true;
    if (!this.host.classList.contains('hidden')) this.close();
    setTimeout(() => {
      if (!this.el.isConnected || this.tour) { this.touring = false; return; }
      const tr = new Tour(this.app, this.el, id, () => { this.tour = null; this.touring = false; }, this.el);
      this.tour = tr; tr.start();
    }, this.app.save.settings.reduced ? 0 : 260);
  }
  frame(now: number, dt: number) {
    this.app.world.drawValley(this.view, now, dt);
    const ready = chestsReady(this.app.save);
    if (ready !== this.badgeN) {
      this.badgeN = ready;
      const b = this.E.dock.querySelector('[data-tab="chests"]');
      if (b) { b.querySelector('.badge')?.remove(); if (ready) b.append(h('i', { class: 'badge' }, String(ready))); }
    }
    // the Build badge and the Harvest pill follow claims and builds made on the builder page
    if (now - this.newsAt > 0.3) {
      this.newsAt = now;
      const s = this.app.save, news = builderNews(s, dayKey(Date.now()));
      if (news !== this.newsN) {
        this.newsN = news;
        const b = this.E.dock.querySelector('[data-tab="build"]');
        if (b) { b.querySelector('.badge')?.remove(); if (news) b.append(h('i', { class: 'badge' }, String(news))); }
      }
      if (s.valley.harvest !== this.harvestN) { this.harvestN = s.valley.harvest; const v = this.E.harvest.querySelector('b'); if (v) countTo(v, s.valley.harvest, 650, s.settings.reduced); }
    }
  }
  private badgeN = -1;
  private newsN = -1;
  private newsAt = 0;
  private harvestN = -1;
  private place() {
    const w = this.app.world;
    const nodes = [...this.nodes.querySelectorAll<HTMLElement>('.node')];
    const put = (n: HTMLElement, dx: number, dy: number) => {
      const p = w.toScreen(parseFloat(n.dataset.x!), parseFloat(n.dataset.y!)), dot = n.querySelector('.node-dot') as HTMLElement | null;
      n.style.transform = `translate(${Math.round(p.x + dx)}px, ${Math.round(p.y + dy)}px) translate(-50%, ${-Math.round((dot ? dot.offsetHeight : 44) / 2)}px)`;
    };
    nodes.forEach((n) => put(n, 0, 0));
    this.fitTitle();
    this.fitPlay();
    // a marker the play card still covers (short screens) moves up and left until its name plate clears the card;
    // then every marker is kept inside the free part of the screen: clear of the edges, the dock and the top controls
    const shift: [number, number][] = NODE.map(() => [0, 0]);
    const P = this.E.play, ui = this.el.getBoundingClientRect();
    if (nodes.length && ui.width) {
      // measure the settled layout: jump the entrance animations (marker pop, card slide) to their end, then put them back
      const live = [P, ...nodes].flatMap((e) => (e && e.getAnimations ? e.getAnimations() : [])).filter((x) => Number.isFinite(Number(x.effect?.getComputedTiming().endTime)));
      const keep = live.map((x) => x.currentTime);
      live.forEach((x) => { x.currentTime = Number(x.effect!.getComputedTiming().endTime); });
      const chip = P.querySelector('.pc-step, .pill-goal') as HTMLElement | null;
      const avoid = [P && P.offsetWidth ? P.getBoundingClientRect() : null, chip && chip.offsetWidth ? chip.getBoundingClientRect() : null].filter((x): x is DOMRect => !!x);
      const boxes = nodes.map((n) => { const nm = n.querySelector('.node-name') as HTMLElement | null, fl = n.querySelector('.node-flag') as HTMLElement | null, a = n.getBoundingClientRect(), q = nm ? nm.getBoundingClientRect() : a, f = fl ? fl.getBoundingClientRect() : a; return { L: Math.min(a.left, q.left), R: Math.max(a.right, q.right), T: Math.min(a.top, q.top, f.top), B: Math.max(a.bottom, q.bottom) }; });
      const d = this.E.dock.getBoundingClientRect(), side = d.height > d.width;
      const tl = (this.el.querySelector('.hud-tl') as HTMLElement).getBoundingClientRect(), tr = (this.el.querySelector('.hud-tr') as HTMLElement).getBoundingClientRect();
      live.forEach((x, k) => { x.currentTime = keep[k]; });
      const minX = (side && d.width ? d.right : ui.left) + 4, maxX = ui.right - 4, maxY = (!side && d.height ? d.top : ui.bottom) - 3;
      nodes.forEach((n, k) => {
        const i = +(n.style.getPropertyValue('--n') || 0), { L, R, T, B } = boxes[k];
        let dx = 0, dy = 0;
        for (const r of avoid) {
          if (R + dx <= r.left || L + dx >= r.right || B + dy <= r.top || T + dy >= r.bottom) continue;
          dy = Math.min(dy, -Math.min(B - r.top + 6, Math.max(0, T - ui.top - 60)));
          dx = Math.min(dx, P.classList.contains('pc-left') ? 0 : -Math.max(0, Math.min(R - r.left + 4, 40)));
        }
        // inside the screen and clear of the dock
        if (L + dx < minX) dx = minX - L;
        if (R + dx > maxX) dx = maxX - R;
        if (B + dy > maxY) dy = maxY - B;
        // under the top pills and buttons, never behind them
        for (const q of [tl, tr]) if (L + dx < q.right && R + dx > q.left && T + dy < q.bottom + 2 && B + dy > q.top) dy = Math.max(dy, q.bottom + 2 - T);
        if (dx || dy) { shift[i] = [Math.round(dx), Math.round(dy)]; put(n, shift[i][0], shift[i][1]); }
      });
    }
    // the path: gentle curves between marker centres, redrawn only on layout changes
    const box = this.nodes.getBoundingClientRect();
    this.paths.setAttribute('viewBox', `0 0 ${Math.round(box.width) || 1} ${Math.round(box.height) || 1}`);
    this.paths.querySelectorAll<SVGPathElement>('path[data-a]').forEach((p) => {
      const ia = +p.dataset.a!, ib = +p.dataset.b!, a = NODE[ia], b = NODE[ib];
      const pa = w.toScreen(a[0], a[1] - 8), pb = w.toScreen(b[0], b[1] - 8);
      pa.x += shift[ia][0]; pa.y += shift[ia][1]; pb.x += shift[ib][0]; pb.y += shift[ib][1];
      const mx = (pa.x + pb.x) / 2, my = (pa.y + pb.y) / 2, dx = pb.x - pa.x, dy = pb.y - pa.y;
      const cx = mx - dy * 0.14, cy = my + dx * 0.14;
      p.setAttribute('d', `M${pa.x.toFixed(1)} ${pa.y.toFixed(1)} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${pb.x.toFixed(1)} ${pb.y.toFixed(1)}`);
    });
  }
  /** The title sits in the gap between the top-left pills and the top-right buttons: smaller, or hidden, when that gap is narrow. */
  private fitTitle() {
    const T = this.E.title;
    if (!T) return;
    const ui = this.el.getBoundingClientRect(), l = (this.el.querySelector('.hud-tl') as HTMLElement).getBoundingClientRect(), r = (this.el.querySelector('.hud-tr') as HTMLElement).getBoundingClientRect();
    T.classList.remove('tiny'); T.style.visibility = '';
    const gap = r.left - l.right - 16;
    if (T.offsetWidth > gap) T.classList.add('tiny');
    if (T.offsetWidth > gap) { T.style.visibility = 'hidden'; return; }
    // centre on the screen when that fits, else in the gap
    const half = T.offsetWidth / 2, mid = ui.width / 2;
    const x = mid - half >= l.right - ui.left + 8 && mid + half <= r.left - ui.left - 8 ? mid : l.right - ui.left + 8 + gap / 2;
    T.style.left = Math.round(x) + 'px';
  }
  /** The play card sits bottom right; if that covers a map marker, try the bottom left (past the dock). */
  private fitPlay(again = false) {
    const P = this.E.play;
    if (!P) return;
    P.classList.remove('pc-left'); P.style.left = '';
    const step = P.querySelector('.pc-step, .pill-goal') as HTMLElement | null;
    if (step && !again) step.style.display = '';
    const ui = this.el.getBoundingClientRect(), d = this.E.dock.getBoundingClientRect(), side = d.height > d.width;
    // with the dock along the bottom, sit just above it
    P.style.bottom = side || !d.height ? '' : Math.round(ui.bottom - d.top + 6) + 'px';
    const cover = () => {
      const chip = P.querySelector('.pc-step, .pill-goal') as HTMLElement | null;
      const rs = [P.getBoundingClientRect(), ...(chip && chip.offsetWidth ? [chip.getBoundingClientRect()] : [])];
      let a = 0;
      this.nodes.querySelectorAll('.node-dot, .node-name').forEach((e) => {
        const q = e.getBoundingClientRect();
        for (const r of rs) { const w = Math.min(r.right, q.right) - Math.max(r.left, q.left), hh = Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top); if (w > 0 && hh > 0) a += w * hh; }
      });
      return a;
    };
    const a0 = cover();
    if (!a0) return;
    P.classList.add('pc-left');
    P.style.left = Math.round((side ? d.right - ui.left : 0) + 12) + 'px';
    if (cover() >= a0) { P.classList.remove('pc-left'); P.style.left = ''; }
    // still covering a marker: the small next-step chip above the card gives way (the dock badges say the same)
    if (!again && step && step.offsetWidth && cover() > 0) { step.style.display = 'none'; this.fitPlay(true); }
  }
  render() {
    const app = this.app, s = app.save, era = this.era, e = ERAS[era], E = this.E;
    // valley props: buildings for cleared maps, then collection finds on display
    const props: ValleyProp[] = [];
    const sprites = BUILDING(era);
    // the third district's building stands just below the Houses plot: tall ones (Sun Mirror, Sky Guard) are kept lower so they stay clear
    e.maps.forEach((id, i) => { if (cleared(s, id)) props.push({ key: sprites[i], x: NODE[i][0], y: NODE[i][1] - 6, w: i === 4 ? 170 : 124, h: i === 4 ? 160 : i === 2 ? 92 : 118, glow: i === 4 }); });
    // chest finds are tower skins now (worn in battle), so no scenery is placed for them
    const decor = STAMP_DECOR.slice(0, Math.floor(s.weekly.stamps.length / 4));
    // Valley Builder buildings (fresh ones rise with dust when the valley comes back into view)
    const plots: ValleyPlot[] = [];
    const ps = plotSpots(era), nowS = performance.now() / 1000;
    PLOTS.forEach((p, i) => {
      const lvl = plotLevel(s, era, p);
      if (!lvl) return;
      const key = plotKey(era, p);
      plots.push({ plot: p, lvl, x: ps[i][0], y: ps[i][1], scale: 1.15, at: this.fresh.has(key) ? nowS + 0.25 : undefined });
    });
    this.fresh.clear();
    this.view = { era, props, villagers: 2 + e.maps.filter((m) => cleared(s, m)).length * 2 + plotLevel(s, era, 'homes'), decor, reduced: s.settings.reduced, trim: app.trim(era), plots };
    setSkin(era);
    // title: the game's name in stone-to-sky lettering, the age and its year on a ribbon
    const words = t('title').split(' ');
    const logo = h('div', { class: 'logo' });
    clear(E.title); E.title.append(logo, h('div', { class: 'era-ribbon' }, ERA_NAME[era] + ' · ' + e.year));
    const paintLogo = () => { const px = parseFloat(getComputedStyle(logo).fontSize) || 26; clear(logo); logo.append(logoCanvas(px, t('title'), [words[0], words[1] || '', words.slice(2).join(' ')])); };
    paintLogo(); titleFonts().then(() => { if (logo.isConnected) paintLogo(); });
    // top pills
    clear(E.era); E.era.append(icon('timeline', 18), h('span', null, h('b', null, ERA_NAME[era]), h('small', null, e.year)));
    // a new age waiting on the timeline: a dot on the era pill until it is opened
    if (ERA_ORDER.some((x) => x !== era && eraIsNew(s, x))) E.era.append(h('i', { class: 'badge dot', 'aria-label': t('tl.new') }));
    if (eraIsNew(s, era)) { markEraSeen(s, era); app.persist(); }
    // numbers carry a small caption so a new player knows what each counts
    clear(E.stars); E.stars.append(icon('star', 18), h('span', { class: 'pill-txt' }, h('b', null, eraStars(s, era) + '/15'), h('small', null, t('stars'))));
    // the era badge is a small crown, so a part count (14/15) is never shown next to a check mark
    if (hasBadge(s, era)) E.stars.append(h('span', { class: 'pill-badge', title: t('res.badge') }, icon('crown', 13)));
    clear(E.harvest); E.harvest.append(harvestIcon(20), h('span', { class: 'pill-txt' }, h('b', { 'data-n': String(s.valley.harvest) }, String(s.valley.harvest)), h('small', null, t('harvest'))));
    // dock: every tab badge is the same red count bubble
    clear(E.dock);
    const ready = chestsReady(s); this.badgeN = ready;
    const news = builderNews(s, dayKey(Date.now())); this.newsN = news; this.harvestN = s.valley.harvest;
    for (const [id, ic] of [['valley', 'valley'], ['build', 'build'], ['towers', 'towers'], ['chests', 'chests'], ['challenges', 'challenges']] as const) {
      E.dock.append(h('button', { class: 'dock-b' + (id === 'valley' ? ' on' : ''), type: 'button', 'data-tab': id, 'aria-label': t('nav.' + id), onclick: () => (id === 'valley' ? this.close() : this.open(id)) }, id === 'build' ? vbIcon('build', 26) : icon(ic, 26), h('span', null, t('nav.' + id)),
        id === 'chests' && ready ? h('i', { class: 'badge' }, String(ready)) : id === 'build' && news ? h('i', { class: 'badge' }, String(news)) : null));
    }
    // district markers and the path joining them
    clear(this.nodes);
    clear(this.paths as unknown as HTMLElement);
    const next = nextStoryMap(s);
    for (const [a, b] of EDGES) {
      const ma = e.maps[a], mb = e.maps[b];
      const state = cleared(s, mb) && cleared(s, ma) ? 'done' : mb === next && cleared(s, ma) ? 'next' : mapOpen(s, mb) && cleared(s, ma) ? 'open' : 'locked';
      for (const layer of ['under', 'over']) {
        const p = document.createElementNS(SVGNS, 'path');
        p.setAttribute('class', 'pth ' + layer + ' ' + state); p.dataset.a = String(a); p.dataset.b = String(b);
        this.paths.appendChild(p);
      }
    }
    this.nodes.append(this.paths as unknown as HTMLElement);
    const trim = app.trim(era);
    e.maps.forEach((id, i) => {
      const open = mapOpen(s, id), done = cleared(s, id), rec = s.maps[id];
      const n = h('button', { class: 'node' + (done ? ' done' : open ? ' open' : ' locked') + (id === next ? ' next' : '') + (i === 4 ? ' finale' : ''), type: 'button', style: `--n:${i};--trim:${trim}`, 'data-x': NODE[i][0], 'data-y': NODE[i][1] + (done ? 9 : -8), 'data-map': id, 'aria-label': mapName(id), onclick: () => (open ? this.briefing(id) : app.toast(i === 0 && ERA_ORDER.indexOf(era) > 0 ? t('tl.locked', { name: mapName(ERAS[ERA_ORDER[ERA_ORDER.indexOf(era) - 1]].maps[4]) }) : t('tw.lockedBy', { name: mapName(e.maps[i === 4 ? 3 : i === 3 ? 1 : 0]) }))) },
        id === next ? h('span', { class: 'node-flag' }, t('nextUp')) : null,
        h('span', { class: 'node-dot' }, !open ? icon('lock', 18) : i === 4 && !done ? icon('crown', 24) : h('b', { class: 'nd-n' }, String(i + 1)), done ? stars(rec.stars, 10) : null),
        h('span', { class: 'node-name' }, mapName(id)));
      this.nodes.append(n);
    });
    // play card: what plays next, with the building it will add, then one big button
    clear(E.play);
    const card = (map: string, sub: string, go?: () => void) => {
      const me = MAP_ERA[map], won = ERAS[me].maps.filter((m) => cleared(s, m)).length;
      // the whole card is a tap target for the same action as its Play button
      return h('div', { class: 'pc-card', title: t('home.tapPlay'), onclick: go },
        h('span', { class: 'pc-art' }, spriteEl(BUILDING(me)[ERAS[me].maps.indexOf(map)], 58, 52)),
        h('span', { class: 'pc-info' }, h('small', null, (s.battle ? t('home.resume') : ERAS[me].maps.indexOf(map) === 4 ? t('home.finale') : t('home.next')) + ' · ' + ERA_NAME[me]), h('b', null, mapName(map)), h('span', null, icon('wave', 14), sub),
          h('span', { class: 'pc-prog', title: t('home.progress') }, h('span', { class: 'pc-bar' }, h('i', { style: `width:${won * 20}%` }), [1, 2, 3, 4].map((k) => h('b', { style: `left:${k * 20}%` }))), t('home.maps', { a: won, b: 5 }))));
    };
    if (s.battle) {
      const sb = s.battle as { cfg: { mapId: string }; st: { wave: number } };
      const go = () => { if (!app.resumeBattle()) this.render(); };
      if (MAPS[sb.cfg.mapId]) E.play.append(card(sb.cfg.mapId, t('wave') + ' ' + (sb.st.wave + 1), go));
      E.play.append(btn(t('resume'), 'primary big hero', go, 'play', { id: 'play' }));
    } else if (next) {
      const here = ERAS[era].maps.includes(next);
      const m = MAPS[next];
      const go = () => { if (!here) { this.setEra(ERA_ORDER.find((x) => ERAS[x].maps.includes(next))!); } this.briefing(next); };
      // a map in another age says which age it is in, even when the card's small header line is hidden
      E.play.append(card(next, (here ? '' : ERA_NAME[MAP_ERA[next]] + ' · ') + t('waves', { n: m.waves.length }), go), btn(t('play'), 'primary big hero', go, 'play', { id: 'play' }));
    } else E.play.append(h('small', { class: 'pc-done' }, t('allCleared')), btn(t('nav.challenges'), 'primary big', () => this.open('challenges'), 'challenges', { id: 'play' }));
    if (s.goal && TOWER[s.goal]) E.play.prepend(h('button', { class: 'pill pill-goal', type: 'button', onclick: () => this.open('towers') }, icon('pin', 14), h('span', null, t('tryTower') + ': ' + towerName(s.goal))));
    else {
      // the next thing worth doing besides the battle: chests waiting, then something to build
      const nb = builderNews(s, dayKey(Date.now()));
      const step = ready ? { ic: 'chests', txt: ready > 1 ? t('step.chests', { n: ready }) : t('step.chest'), go: 'chests' } : nb && s.valley.harvest > 0 ? { ic: 'build', txt: t('step.build'), go: 'build' } : null;
      if (step) E.play.prepend(h('button', { class: 'pill pc-step', type: 'button', onclick: () => this.open(step.go) }, step.ic === 'build' ? vbIcon('build', 14) : icon(step.ic, 14), h('span', null, step.txt), icon('back', 12)));
    }
    // the card waits for its final spot (measured again next frame) so it never jumps from one corner to the other
    E.play.style.visibility = 'hidden';
    this.place();
    requestAnimationFrame(() => { this.place(); E.play.style.visibility = ''; this.homeTips(); }); // again once fonts and the card have their final size
  }
  /** One-time tips on the valley: the first chest and the first Harvest worth spending. */
  private homeTips() {
    if (!this.host.classList.contains('hidden') || !this.el.isConnected) return;
    const s = this.app.save;
    if (this.touring) return;
    if (takeTour('valley')) { this.runTour('valley'); return; }
    if (!this.app.auto && !tourSeen(this.app, 'valley') && !cleared(s, 'river_camp') && !this.tour) { this.runTour('valley'); return; }
    if (chestsReady(s) > 0) this.tips.show({ id: 'chests', anchor: () => this.E.dock.querySelector('[data-tab="chests"]') });
    else if (builderNews(s, dayKey(Date.now())) > 0 && s.valley.harvest > 0) this.tips.show({ id: 'builder', anchor: () => this.E.dock.querySelector('[data-tab="build"]') });
  }
  open(what: string) {
    const [name, a, b2] = what.split(':');
    this.tips.hide();
    if (this.closing) { clearTimeout(this.closing); this.closing = 0; }
    clear(this.host); this.host.className = 'host';
    this.E.dock.querySelectorAll('.dock-b').forEach((x) => x.classList.toggle('on', (x as HTMLElement).dataset.tab === name));
    if (name === 'towers') openTowers(this, a as EraId);
    else if (name === 'chests') openChests(this, a as EraId, b2 === 'open');
    else if (name === 'challenges') openChallenges(this);
    else if (name === 'settings') openSettings(this);
    else if (name === 'timeline') openTimeline(this);
    else if (name === 'build') openBuilder(this, (a as EraId) || this.era);
    else if (name === 'guide') openGuide(this, a as EraId);
    this.app.sfx('tap');
  }
  /** The builder reports a new or upgraded building; it rises in the valley when the page closes. */
  built(era: EraId, plot: PlotId) { this.fresh.add(plotKey(era, plot)); }
  private closing = 0;
  close() {
    this.E.dock.querySelectorAll('.dock-b').forEach((x) => x.classList.toggle('on', (x as HTMLElement).dataset.tab === 'valley'));
    const page = this.host.querySelector('.page, .host.brief > .sheet, .sheet') as HTMLElement | null;
    const finish = () => { this.closing = 0; clear(this.host); this.host.className = 'host hidden'; this.render(); };
    // a short slide out (skipped with reduced motion)
    if (page && !this.app.save.settings.reduced && !this.closing) {
      page.classList.add('out'); this.host.classList.add('leaving');
      this.closing = window.setTimeout(finish, 170);
    } else if (!this.closing) finish();
  }
  /** Map briefing: what is coming, what you have, the star goals and what a win brings. One tap to play. */
  briefing(id: string) {
    const app = this.app, s = app.save, m = MAPS[id], era = m.era, rec = s.maps[id];
    const roster = rosterFor(s, id);
    const firstClear = !cleared(s, id);
    const start = () => app.startBattle(withPerks(s, { mapId: id, mode: firstClear ? 'story' : 'replay', seed: (Date.now() & 0xfffff) | 1, roster, noProject: id === 'river_camp' }));
    const perks = eraPerkLines(s, era);
    // enemies: total count per role over the whole map, with badges
    const count: Record<string, number> = {};
    for (const w of m.waves) for (const g of w.groups) count[g.role] = (count[g.role] || 0) + g.n;
    const roles = Object.keys(count) as (keyof typeof ENEMY)[];
    // rewards a first win brings
    const e = ERAS[era], idx = e.maps.indexOf(id);
    const rewards: HTMLElement[] = [];
    const rw = (art: HTMLElement, label: string, value: string) => rewards.push(h('div', { class: 'brw' }, art, h('span', null, h('small', null, label), h('b', null, value))));
    if (firstClear) {
      if (MAP_BUILDING[id]) rw(spriteEl(BUILDING(era)[idx], 34, 30), t('res.newBuilding'), MAP_BUILDING[id]);
      const newTowers = (idx === 0 ? [e.towers[2], e.support] : idx <= 2 ? [e.towers[3]] : []).filter((x) => !s.towers.includes(x));
      for (const tw of newTowers) rw(spriteEl(tw, 34, 30), t('res.newTower'), towerName(tw));
      if (idx === 4) { const ne = ERA_ORDER[ERA_ORDER.indexOf(era) + 1]; if (ne) rw(icon('timeline', 26), t('res.newDistrict'), ERA_NAME[ne]); }
      if (chestSources(s, era).some((x) => x.kind === 'map' && x.ref === id && !x.done)) rw(icon('chests', 26), t('brief.firstWin'), t('brief.chest'));
    } else if (hasBadge(s, era)) rw(icon('wave', 26), t('ch.replayTrack'), t('brief.replay'));
    rw(harvestIcon(26), t('res.harvest'), firstClear ? t('brief.firstWin') : t('replay'));
    const goalRow = (on: boolean, label: string) => h('div', { class: 'goal' + (on ? ' on' : '') }, icon('star', 18), h('span', null, label));
    const both = rec && rec.projects.length > 1 && m.projects;
    if (this.closing) { clearTimeout(this.closing); this.closing = 0; }
    clear(this.host); this.host.className = 'host brief';
    this.tips.hide();
    const sheet = h('div', { class: 'sheet brief-sheet', role: 'dialog', 'aria-label': mapName(id) },
      h('div', { class: 'sheet-head' }, h('div', null, h('b', null, mapName(id)), h('small', null, ERA_NAME[era] + ' · ' + t('waves', { n: !firstClear && id === 'river_camp' ? 8 : m.waves.length }))), rec ? stars(rec.stars, 18) : null, btn(null, 'round small', () => this.close(), 'close', { 'aria-label': t('close') })),
      h('div', { class: 'brief-grid' },
        h('section', { class: 'brief-col' },
          h('small', { class: 'label' }, icon('skull', 14), t('brief.enemies')),
          h('div', { class: 'chips' }, roles.map((r) => { const bd = roleBadges(r); return h('span', { class: 'chip foe', title: foeName(era, r, m.rule) + (bd.length ? ' · ' + bd.map((x) => t('badge.' + x)).join(', ') : '') }, h('span', { class: 'fc-art' }, roleChip(r, era, 34, altBoss(m.rule)), bd.length ? badgeIcons(bd, 13) : null), h('small', null, foeName(era, r, m.rule, count[r] !== 1)), h('em', null, '×' + count[r])); })),
          h('p', { class: 'muted brief-decide' }, ERA_DECISION[era]),
          h('small', { class: 'label' }, icon('towers', 14), t('brief.towers')),
          h('div', { class: 'chips' }, roster.map((tid) => h('span', { class: 'chip tw-chip', title: towerName(tid) + ' · ' + t('role.' + towerRoles(tid)[0].id) }, h('span', { class: 'card-role' }, roleTag(towerRoles(tid)[0], 10, false)), spriteEl(tid, 38, 34), h('small', null, towerName(tid)))))),
        h('section', { class: 'brief-col' },
          ruleKeys(m.rule, m.waves.length).map((k, i) => h('div', { class: 'brief-rule' }, icon('info', 18), h('span', null, i === 0 ? h('small', null, t('brief.rule')) : null, t(k)))),
          h('small', { class: 'label' }, icon('star', 14), t('brief.goals')),
          h('div', { class: 'goals' }, goalRow(!!rec && rec.stars[0], t('res.starWin')), goalRow(!!rec && rec.stars[1], t('res.starFull')), goalRow(!!rec && rec.stars[2], t('star.' + m.challenge.type, { n: m.challenge.n || 0 }).replace(/\.$/, ''))),
          m.projects ? h('small', { class: 'label' }, icon('flag', 14), t('line.project')) : null,
          m.projects ? h('p', { class: 'brief-proj' }, m.projects.map((p, i) => projectName(p.id) + (rec && rec.projects.includes(i) ? ' ✓' : '')).join('  ·  ')) : null,
          both ? h('div', { class: 'seg' }, m.projects!.map((p, i) => h('button', { class: 'seg-b' + (rec.show === i ? ' on' : ''), type: 'button', onclick: (ev: Event) => { rec.show = i; app.persist(); (ev.currentTarget as HTMLElement).parentElement!.querySelectorAll('.seg-b').forEach((x, k) => x.classList.toggle('on', k === i)); } }, projectName(p.id)))) : null),
        h('section', { class: 'brief-col' },
          h('small', { class: 'label' }, icon('chests', 14), t('brief.rewards')),
          h('div', { class: 'brws' }, rewards),
          perks.length ? h('p', { class: 'brief-perks' }, vbIcon('build', 14), ' ' + perks.join(' · ')) : null)),
      // short screens: the rewards ride in the footer beside Play (their column is hidden there), so they never need a scroll
      h('div', { class: 'row end brief-foot' }, h('div', { class: 'brws brws-foot', 'aria-hidden': 'true' }, rewards.map((r) => r.cloneNode(true) as HTMLElement)),
        btn(firstClear ? t('play') : t('replay'), 'primary big', () => start(), 'play', { id: 'brief-play' })));
    this.host.append(sheet);
    // a tap on the dim backdrop closes the briefing
    this.host.onclick = (ev) => { if (ev.target === this.host) this.close(); };
    app.sfx('tap');
  }
}
export const makeHome = (app: App, open?: string) => new HomeScreen(app, open);
export { ITEM };
