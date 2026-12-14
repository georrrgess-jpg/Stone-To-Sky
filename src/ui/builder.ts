// Valley Builder page: Harvest balance, the daily Harvest Basket and tasks, and six building plots per era
// with levels, costs and perks. Built buildings stand in the home valley (render/buildings.ts).
import type { EraId } from '../types';
import { ERA_ORDER } from '../types';
import { ERAS } from '../data/eras';
import {
  BuildCheck, MAX_LEVEL, PERK_STEP, PLOTS, PLOT_PERK, PlotId, basketReady, basketSize, buildPlot, canBuild, claimBasket, claimTask, dayKey,
  ensureDaily, eraPerks, nextStreak, plotCost, plotLevel, plotNeeds, plotOpen,
} from '../meta/valley';
import { BUILD_ANIM, paintBuilding } from '../render/buildings';
import { eraIsNew } from '../meta/save';
import { ERA_NAME, mapName, plotName, t } from '../strings';
import { btn, clear, countTo, h, icon, scrollTabs, setSkin, showOnTab } from './dom';
import type { HomeScreen } from './home';

// ── icons (inline SVG, same frame as ui/dom icons) ───────────────────────────
const SVG: Record<string, string> = {
  harvest: '<path d="M12 21.5V9.5M12 21.5L7.6 11M12 21.5l4.4-10.5" stroke="#8a5a1e" stroke-width="1.7" fill="none" stroke-linecap="round"/>'
    + '<ellipse cx="12" cy="6.2" rx="2.4" ry="4.4" fill="#f6b93b" stroke="#4a2242" stroke-width="1.1"/>'
    + '<ellipse cx="7" cy="8.6" rx="2.2" ry="4" transform="rotate(-28 7 8.6)" fill="#f6c94b" stroke="#4a2242" stroke-width="1.1"/>'
    + '<ellipse cx="17" cy="8.6" rx="2.2" ry="4" transform="rotate(28 17 8.6)" fill="#f6c94b" stroke="#4a2242" stroke-width="1.1"/>'
    + '<path d="M8.8 15.6h6.4" stroke="#d8432e" stroke-width="2.6" stroke-linecap="round"/>',
  build: '<path d="M3.5 12L12 5l8.5 7v8.5h-17z" fill="currentColor"/><path d="M10 20.5v-5h4v5" fill="var(--paper)" opacity=".7"/>'
    + '<path d="M15.5 3.5l5 5-1.6 1.6-5-5z" fill="currentColor"/><path d="M17.5 7.5l-5.5 5.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  basket: '<path d="M3 10h18l-2.2 10H5.2z" fill="#c98a3c" stroke="#4a2242" stroke-width="1.3" stroke-linejoin="round"/>'
    + '<path d="M6.5 10a5.5 5.5 0 0111 0" fill="none" stroke="#8a5a1e" stroke-width="2"/>'
    + '<path d="M5 13.5h14M6 17h12" stroke="#8a5a1e" stroke-width="1.2"/>'
    + '<circle cx="9" cy="8.6" r="2.1" fill="#e2553a"/><circle cx="12.5" cy="8" r="2.1" fill="#f6b93b"/><circle cx="15.6" cy="8.8" r="2" fill="#7cb342"/>',
};
export function vbIcon(name: 'harvest' | 'build' | 'basket', size = 20): HTMLElement {
  return h('span', { class: 'ic', style: `width:${size}px;height:${size}px`, html: `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${SVG[name]}</svg>` });
}
export const harvestIcon = (size = 20) => vbIcon('harvest', size);

// ── perk text ────────────────────────────────────────────────────────────────
/** What one plot does at a level, in words. */
export function perkText(plot: PlotId, lvl: number): string {
  const kind = PLOT_PERK[plot], v = PERK_STEP[kind][Math.max(0, Math.min(MAX_LEVEL, lvl))] || 0;
  switch (kind) {
    case 'start': case 'grant': case 'dmg': return t('perk.' + kind, { n: Math.round(v * 100) });
    case 'health': return t('perk.health', { n: v });
    case 'sells': return v > 1 ? t('perk.sells', { n: v }) : t('perk.sells1');
    case 'fest': return lvl >= 3 ? t('perk.fest') : lvl === 2 ? t('perk.fest1') : t('perk.fest0');
  }
}
/** The battle perks an era's buildings give right now, as short lines (for the builder and the map briefing). */
export function eraPerkLines(s: HomeScreen['app']['save'], era: EraId): string[] {
  const p = eraPerks(s, era), out: string[] = [];
  if (p.start) out.push(t('perk.start', { n: Math.round(p.start * 100) }));
  if (p.grant) out.push(t('perk.grant', { n: Math.round(p.grant * 100) }));
  if (p.dmg) out.push(t('perk.dmg', { n: Math.round(p.dmg * 100) }));
  if (p.health) out.push(t('perk.health', { n: p.health }));
  if (p.sells) out.push(p.sells > 1 ? t('perk.sells', { n: p.sells }) : t('perk.sells1'));
  return out;
}

// ── thumbnails ───────────────────────────────────────────────────────────────
function thumb(era: EraId, plot: PlotId, lvl: number, ghost: boolean, animate: boolean, calm: boolean): HTMLCanvasElement {
  const W = 132, H = 96;
  const cv = h('canvas', { class: 'vb-thumb' + (ghost ? ' ghost' : ''), width: W * 2, height: H * 2, style: `width:${W}px;height:${H}px` });
  const c = cv.getContext('2d');
  if (!c) return cv;
  const draw = (age: number, tt: number) => {
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, W * 2, H * 2); c.setTransform(2, 0, 0, 2, 0, 0);
    paintBuilding(c, era, plot, Math.max(1, lvl), W / 2, H - 16, { t: tt, calm: calm || ghost, age, scale: plot === 'shrine' ? 0.64 : 0.84 });
  };
  if (!animate || calm) { draw(-1, 0.6); return cv; }
  const t0 = performance.now();
  const step = (now: number) => {
    if (!cv.isConnected && now - t0 > 100) return;
    const age = (now - t0) / 1000;
    draw(age, age + 0.6);
    if (age < BUILD_ANIM + 0.1) requestAnimationFrame(step);
  };
  draw(0, 0.6);
  requestAnimationFrame(step);
  return cv;
}
function confetti(): HTMLElement {
  const box = h('span', { class: 'vb-confetti', 'aria-hidden': 'true' });
  for (let i = 0; i < 14; i++) box.append(h('i', { style: `--a:${(i * 360) / 14}deg;--d:${44 + (i % 3) * 16}px;--c:${['#f6b93b', '#1f9aa3', '#d8432e', '#5aa846', '#fff'][i % 5]};animation-delay:${(i % 4) * 0.03}s` }));
  return box;
}

// ── page ─────────────────────────────────────────────────────────────────────
export function openBuilder(home: HomeScreen, era?: EraId, fx?: { plot: PlotId; lvl: number }) {
  const app = home.app, s = app.save, day = dayKey(Date.now()), calm = s.settings.reduced;
  ensureDaily(s, day);
  const cur: EraId = era && ERAS[era] ? era : home.era;
  setSkin(cur);
  const oldBody = home.host.querySelector('.page.builder .page-body') as HTMLElement | null;
  const keepScroll = oldBody ? oldBody.scrollTop : 0;
  // the Harvest balance counts from what it showed before a claim or a build
  const oldBal = home.host.querySelector('.page.builder .vb-bal b') as HTMLElement | null;
  const prevBal = oldBal ? parseInt(oldBal.dataset.n || oldBal.textContent || '', 10) : undefined;
  const again = (f?: { plot: PlotId; lvl: number }) => openBuilder(home, cur, f);
  const v = s.valley;

  // daily basket
  const ready = basketReady(s, day);
  const streak = ready ? nextStreak(s, day) : v.basket.streak;
  const dots = h('div', { class: 'vb-streak', 'aria-label': t('vb.streak', { n: streak }) },
    Array.from({ length: 7 }, (_, i) => h('i', { class: (i < streak - (ready ? 1 : 0) ? 'on' : '') + (ready && i === streak - 1 ? ' next' : '') + (i === 6 ? ' big' : '') })));
  const basket = h('div', { class: 'vb-card vb-basket' + (ready ? ' ready' : '') },
    h('div', { class: 'vb-card-head' }, vbIcon('basket', 34), h('div', null, h('b', null, t('vb.basket')), h('small', null, t('vb.streak', { n: streak })))),
    dots,
    ready
      ? btn(t('vb.claim') + '  +' + basketSize(streak), 'primary', () => { const n = claimBasket(s, day); if (n) { app.persist(); app.sfx('coin'); app.buzz(15); app.toast('+' + n + ' ' + t('harvest')); again(); } }, undefined, { 'data-act': 'basket' })
      : h('small', { class: 'muted' }, icon('check', 14), ' ' + t('vb.claimed') + ' · ' + t('vb.basketNext')),
    h('small', { class: 'muted vb-line' }, t('vb.basketLine')));
  // daily tasks
  const tasks = h('div', { class: 'vb-card vb-tasks' },
    h('div', { class: 'vb-card-head' }, h('div', null, h('b', null, t('vb.tasks')), h('small', null, t('vb.tasksNew')))),
    v.daily.tasks.map((tk, i) => {
      const done = tk.n >= tk.goal;
      return h('div', { class: 'vb-task' + (tk.claimed ? ' claimed' : done ? ' done' : '') },
        h('div', { class: 'vb-task-text' }, h('span', null, t('task.' + tk.id, { n: tk.goal })),
          h('span', { class: 'vb-bar' }, h('i', { style: `width:${Math.round((100 * tk.n) / tk.goal)}%` })), h('small', null, tk.n + ' / ' + tk.goal)),
        tk.claimed ? h('span', { class: 'vb-got' }, icon('check', 18))
          : done ? btn('+' + tk.reward, 'primary small-btn', () => { if (claimTask(s, day, i)) { app.persist(); app.sfx('coin'); app.buzz(15); again(); } }, undefined, { 'data-act': 'task' })
            : h('span', { class: 'vb-reward' }, harvestIcon(16), '+' + tk.reward));
    }));

  // era tabs: badge = plots you can build now
  const tabs = scrollTabs(h('div', { class: 'tabs era-tabs', role: 'tablist' }, ERA_ORDER.map((e) => {
    const n = PLOTS.filter((p) => canBuild(s, e, p) === 'ok').length;
    const open = plotOpen(s, e, 'homes');
    return h('button', { class: 'tab' + (e === cur ? ' on' : '') + (open ? '' : ' dim'), type: 'button', role: 'tab', 'data-era': e, onclick: () => openBuilder(home, e) }, ERA_NAME[e], eraIsNew(s, e) ? h('span', { class: 'new-tag' }, t('tl.new')) : null, n ? h('i', { class: 'badge' }, String(n)) : null);
  })));
  const lines = eraPerkLines(s, cur);
  const summary = h('div', { class: 'vb-sum' }, h('small', { class: 'label' }, t('vb.perks', { era: ERA_NAME[cur] })),
    h('div', { class: 'chips' }, lines.length ? lines.map((x) => h('span', { class: 'tag' }, x)) : h('span', { class: 'muted' }, t('vb.noPerks'))));

  // plots
  const cards = PLOTS.map((plot) => {
    const lvl = plotLevel(s, cur, plot), check: BuildCheck = canBuild(s, cur, plot);
    const cost = plotCost(cur, plot, lvl + 1), open = check !== 'locked';
    const isFx = !!fx && fx.plot === plot;
    const need = plotNeeds(cur, plot);
    const pips = h('span', { class: 'vb-pips', 'aria-label': t('vb.level', { n: lvl }) }, Array.from({ length: MAX_LEVEL }, (_, i) => h('i', { class: i < lvl ? 'on' : '' })));
    let act: HTMLElement;
    if (check === 'locked') act = h('small', { class: 'lockline' }, icon('lock', 12), plotOpen(s, cur, 'homes') ? t('vb.lockedBy', { name: need.map(mapName).join(' / ') }) : t('vb.eraLocked'));
    else if (check === 'max') act = h('span', { class: 'tag gold' }, icon('check', 14), t('vb.max'));
    else {
      const b = btn(null, check === 'ok' ? 'primary vb-buy' : 'ghost poor vb-buy', () => {
        if (canBuild(s, cur, plot) !== 'ok') { app.sfx('invalid'); app.toast(t('vb.need', { n: plotCost(cur, plot, plotLevel(s, cur, plot) + 1) - s.valley.harvest })); return; }
        const n = buildPlot(s, cur, plot, day);
        if (!n) return;
        app.persist();
        app.sfx(n >= MAX_LEVEL ? 'final' : n === 1 ? 'place' : 'upgrade', { material: 'wood' });
        setTimeout(() => app.sfx('coin', { vol: 0.5 }), 180);
        app.buzz(25);
        home.built(cur, plot);
        app.toast(n === 1 ? t('vb.built', { name: plotName(cur, plot) }) : t('vb.upgraded', { name: plotName(cur, plot), n }));
        again({ plot, lvl: n });
      }, undefined, { 'data-plot': plot });
      b.append(h('span', null, lvl ? t('vb.upgrade') : t('vb.build')), h('span', { class: 'vb-cost' }, harvestIcon(16), String(cost)));
      act = h('div', { class: 'col vb-act' }, b, check === 'cost' ? h('small', { class: 'muted' }, t('vb.need', { n: cost - v.harvest })) : null);
    }
    const card = h('article', { class: 'vb-plot' + (open ? '' : ' locked') + (lvl >= MAX_LEVEL ? ' max' : '') + (check === 'ok' ? ' can' : '') + (isFx ? ' vb-pop' : ''), 'data-plot': plot },
      h('div', { class: 'vb-art' }, thumb(cur, plot, lvl, lvl === 0, isFx, calm), open ? null : h('span', { class: 'vb-lock' }, icon('lock', 22)), isFx && !calm ? confetti() : null),
      h('div', { class: 'vb-info' },
        h('div', { class: 'vb-name' }, h('h3', null, plotName(cur, plot)), pips),
        lvl ? h('p', { class: 'vb-perk' }, h('small', null, t('vb.now')), perkText(plot, lvl)) : null,
        lvl < MAX_LEVEL ? h('p', { class: 'vb-perk next' }, h('small', null, t('vb.next')), perkText(plot, lvl + 1)) : null,
        act,
        isFx ? btn(t('vb.show'), 'ghost', () => home.close(), 'eye') : null));
    return card;
  });

  clear(home.host);
  const bal = h('b', { 'data-n': String(prevBal ?? v.harvest) }, String(prevBal ?? v.harvest));
  const el = h('div', { class: 'page builder' + (oldBody ? ' again' : '') },
    h('i', { class: 'page-motes', 'aria-hidden': 'true' }),
    h('div', { class: 'page-head' }, btn(null, 'round small', () => home.close(), 'back', { 'aria-label': t('back') }),
      h('div', { class: 'page-title' }, h('span', { class: 'pt-emblem', 'aria-hidden': 'true' }, vbIcon('build', 22)), h('div', { class: 'pt-text' }, h('h2', null, t('vb.title')), h('small', { class: 'page-sub' }, t('pg.builder')))),
      h('span', { class: 'pill pill-num vb-bal', title: t('harvest') }, harvestIcon(22), bal)),
    h('div', { class: 'page-body' },
      h('div', { class: 'vb-daily' }, basket, tasks),
      tabs, summary,
      h('div', { class: 'vb-grid' }, cards),
      h('p', { class: 'muted vb-foot' }, harvestIcon(14), ' ' + t('vb.earn')),
      h('p', { class: 'muted vb-foot' }, t('vb.fair'))));
  home.host.append(el);
  showOnTab(el);
  const body = el.querySelector('.page-body') as HTMLElement;
  if (keepScroll) body.scrollTop = keepScroll;
  if (prevBal !== undefined && prevBal !== v.harvest) countTo(bal, v.harvest, 700, calm);
  if (fx) { const c = el.querySelector(`.vb-plot[data-plot="${fx.plot}"]`) as HTMLElement | null; if (c && c.scrollIntoView) c.scrollIntoView({ block: 'nearest' }); }
}
