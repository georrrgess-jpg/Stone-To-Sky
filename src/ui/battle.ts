// Battle screen: HUD, tower cards, selection panel, building projects, pause and results.
// The HUD is built once and patched in place: each part keeps a signature of its inputs and is only rebuilt when
// that changes, so kills, shots and leaks never rebuild the card rail or the tower panel.
import type { Priority, Role } from '../types';
import type { App, Screen } from '../app';
import { ENEMY, ERAS, MAP_ERA } from '../data/eras';
import { TOWER, statsOf } from '../data/towers';
import { Outcome, Reward, advanceRun, applyOutcome, cleared, liveRandom, nextStoryMap, rosterFor, skinMap } from '../meta/save';
import { BattleView } from '../render/world';
import { spriteEl, towerSprite } from '../render/assets';
import { Battle, DT, Enemy, SPEEDS, Tower, roleBadges } from '../sim/battle';
import { audio } from '../audio';
import { ERA_LANDMARK, MAP_BUILDING, ROLE_TEXT, eraRoleName, finalLine, finalName, mapName, projectLine, projectName, roleName, t, towerLine, towerName, towerShort } from '../strings';
import { badgeIcons, btn, clear, h, icon, altBoss, roleChip, setText, setSkin, foeName, towerRoles, roleTag } from './dom';
import { lastHarvest, withPerks } from '../meta/valley';
import { harvestIcon } from './builder';
import { Tips, TipSpec } from './tips';
import { Tour, takeTour, tourSeen } from './tour';

export const RULE_TEXT: Record<string, string> = { channels: 'rule.channels', crossing: 'rule.crossing', crossing1: 'rule.crossing', formation: 'rule.formation', tide: 'rule.tide', fleet: 'rule.tide', rail: 'rule.rail', platforms: 'rule.platforms', marks: 'rule.marks', power: 'rule.power', blackout: 'rule.blackout', outage: 'rule.blackout', ram: 'rule.ram', crawler: 'rule.crawler', escort: 'rule.converge', longships: 'rule.longships', searaid: 'rule.searaid', festival: 'rule.festival', float: 'rule.float', streetcar: 'rule.streetcar', airship: 'rule.airship' };
/** Era rules a finale keeps on top of its own (see applyRule in data/maps.ts). */
const RULE_ALSO: Record<string, string> = { float: 'festival', airship: 'streetcar', searaid: 'longships' };
/**
 * Text keys for every rule a battle really has. A finale keeps its era rule; festival nights start at wave 6,
 * so a shorter battle (a tower test) does not mention them.
 */
export function ruleKeys(rule: string | undefined, waves: number): string[] {
  if (!rule) return [];
  const out: string[] = [];
  for (const r of [rule, RULE_ALSO[rule]]) {
    if (!r || !RULE_TEXT[r]) continue;
    if (r === 'festival' && waves < 6) continue;
    out.push(RULE_TEXT[r]);
  }
  return out;
}
const PRIOS: Priority[] = ['first', 'strong', 'crowd'];
const PER_SEC = new Set(['zone', 'beam', 'patrol', 'block']);
/** Special stats shown in the upgrade preview: key, label id and how to print a value. */
const SPECIAL: [string, string, (v: number) => string][] = [
  ['burst', 'stat.burst', (v) => '×' + v], ['crews', 'stat.crews', (v) => String(v)], ['chain', 'stat.chain', (v) => '×' + v], ['pierce', 'stat.pierce', (v) => String(v)],
  ['ap', 'stat.ap', (v) => String(Math.round(v * 10) / 10)], ['splash', 'stat.splash', (v) => String(Math.round(v))], ['stagger', 'stat.stun', (v) => v.toFixed(1) + 's'],
  ['slow', 'stat.slow', (v) => Math.round((1 - v) * 100) + '%'], ['burn', 'stat.burn', (v) => Math.round(v) + '/s'], ['mark', 'stat.mark', (v) => v.toFixed(1) + 's'],
  ['push', 'stat.push', (v) => String(Math.round(v))], ['radius', 'stat.radius', (v) => String(Math.round(v))], ['guards', 'stat.guards', (v) => String(v)],
  ['hold', 'stat.hold', (v) => String(Math.round(v * 10) / 10)], ['uses', 'stat.uses', (v) => String(v)],
];
const r1 = (v: number) => (Math.abs(v) >= 10 ? String(Math.round(v)) : String(Math.round(v * 10) / 10));

/** Short names for the long stat labels, shown on phones where the full word would squeeze the numbers. */
const SHORT_STAT: Record<string, string> = { 'stat.dmg': 'stat.s.dmg', 'stat.dps': 'stat.s.dps', 'stat.range': 'stat.s.range', 'stat.rate': 'stat.s.rate', 'stat.ap': 'stat.s.ap', 'stat.uses': 'stat.s.uses' };
/** One stat line: label, old value, new value (new stats show only the new value). */
export function deltaChips(def: string, lvl: number, br: number, nl: number, nb: number, max = 5): HTMLElement {
  const a = statsOf(def, lvl, br) as unknown as Record<string, number>, b = statsOf(def, nl, nb) as unknown as Record<string, number>;
  const perSec = PER_SEC.has(TOWER[def].kind);
  const rows: HTMLElement[] = [];
  const add = (label: string, va: number | undefined, vb: number | undefined, fmt: (v: number) => string, betterLow = false) => {
    if (vb === undefined || vb === va || rows.length >= max) return;
    const up = va === undefined ? true : betterLow ? vb < va : vb > va;
    rows.push(h('span', { class: 'dl ' + (up ? 'up' : 'down') }, h('small', null, SHORT_STAT[label] ? [h('span', { class: 'dl-l' }, t(label)), h('span', { class: 'dl-s' }, t(SHORT_STAT[label]))] : t(label)), va !== undefined ? h('em', null, fmt(va)) : null, va !== undefined ? h('i', { class: 'dl-ar', 'aria-hidden': 'true' }) : null, h('b', null, (va === undefined ? '+' : '') + fmt(vb))));
  };
  if (a.dmg > 0 || b.dmg > 0) add(perSec ? 'stat.dps' : 'stat.dmg', a.dmg, b.dmg, r1);
  add('stat.range', Math.round(a.range), Math.round(b.range), (v) => String(v));
  if (!perSec && a.cd > 0 && b.cd > 0) add('stat.rate', Math.round(100 / a.cd) / 100, Math.round(100 / b.cd) / 100, (v) => v.toFixed(2));
  for (const [k, label, fmt] of SPECIAL) add(label, a[k], b[k], fmt, k === 'slow');
  return h('span', { class: 'deltas' }, rows);
}
/** The same comparison as deltaChips, said in words: "Hits harder, reaches farther and attacks faster." */
function plainFx(def: string, lvl: number, br: number, nl: number, nb: number): string {
  const a = statsOf(def, lvl, br) as unknown as Record<string, number>, b = statsOf(def, nl, nb) as unknown as Record<string, number>;
  const perSec = PER_SEC.has(TOWER[def].kind);
  const out: string[] = [];
  const cmp = (key: string, va: number | undefined, vb: number | undefined, lowBetter = false) => {
    if (vb === undefined || va === vb || out.length >= 4) return;
    const up = va === undefined || (lowBetter ? vb < va : vb > va);
    if (up) out.push(t('fx.' + key)); else if (key === 'dmg' || key === 'range' || key === 'rate') out.push(t('fx.down.' + key));
  };
  cmp('dmg', a.dmg, b.dmg);
  cmp('range', Math.round(a.range), Math.round(b.range));
  if (!perSec && a.cd > 0 && b.cd > 0) cmp('rate', a.cd, b.cd, true);
  for (const k of ['burst', 'crews', 'chain', 'pierce', 'ap', 'splash', 'stagger', 'slow', 'burn', 'mark', 'push', 'radius', 'guards', 'hold', 'uses']) cmp(k, a[k], b[k], k === 'slow');
  if (!out.length) return '';
  const last = out.pop()!;
  const txt = out.length ? out.join(', ') + ' ' + t('fx.and') + ' ' + last : last;
  return txt.charAt(0).toUpperCase() + txt.slice(1) + '.';
}
/** Current key numbers for the panel header line. */
function statLine(def: string, lvl: number, br: number): HTMLElement {
  const s = statsOf(def, lvl, br), perSec = PER_SEC.has(TOWER[def].kind);
  const parts: [string, string][] = [];
  if (s.dmg > 0) parts.push([t(perSec ? 'stat.dps' : 'stat.dmg'), r1(s.dmg) + (s.burst && s.burst > 1 ? '×' + s.burst : '')]);
  if (s.range) parts.push([t('stat.range'), String(Math.round(s.range))]);
  if (!perSec && s.cd > 0) parts.push([t('stat.rate'), (1 / s.cd).toFixed(2)]);
  return h('div', { class: 'panel-stats' }, parts.map(([k, v]) => h('span', null, h('small', null, k), h('b', null, v))));
}

export class BattleScreen implements Screen {
  el: HTMLElement;
  b: Battle;
  view: BattleView;
  paused = false;
  speed = 1;
  private acc = 0;
  private done = false;
  /** paused by a tip that waits for "Got it" */
  private held = false;
  private panelSx = 0;
  private drag: { def: string; x: number; y: number; moved: boolean; id: number; held?: boolean } | null = null;
  private els: Record<string, HTMLElement> = {};
  private sig: Record<string, string> = {};
  private down: { x: number; y: number } | null = null;
  private off: (() => void)[] = [];
  private tips: Tips;
  private tour: Tour | null = null;
  private prevSup = -1;
  private meterOn: boolean;
  private meterAt = 0;
  private meterRows: { el: HTMLElement; key: string; spr: HTMLElement; name: HTMLElement; bar: HTMLElement; val: HTMLElement }[] = [];
  private roleQ: Role[] = [];
  private roleTimer = 0;
  /** supplies counter: the number shown ticks toward the real one */
  private supShown = -1; private supFrom = 0; private supTo = 0; private supT0 = 0;
  /** tower card tooltip (hold on touch, hover with a mouse) */
  private ttTimer = 0; private ttEl: HTMLElement | null = null;
  /** enemy info card: the enemy shown and when the card leaves */
  private foeId = 0; private foeTimer = 0;
  private panelFlash = false;
  private callTimer = 0;

  constructor(public app: App, b: Battle) {
    this.b = b;
    const era = b.map.era;
    this.speed = app.save.settings.fast ? 2 : 1;
    audio.setSpeed(this.speed);
    this.meterOn = !!app.save.seen['ui:meter'];
    setSkin(era);
    this.view = { battle: b, selected: 0, placing: '', hoverSite: '', linkFor: 0, moving: 0, previewProject: -1, alpha: 1, skins: skinMap(app.save), trim: app.trim(era), crew: app.crew(era), contrast: app.save.settings.contrast, reduced: app.save.settings.reduced, prev: new Map(), hint: '' };
    const E = this.els;
    this.el = h('div', { class: 'battle' },
      // a soft tray behind the card rail (and the safe-area strip beside it), so that edge reads as part of the HUD
      (E.tray = h('div', { class: 'rail-tray', 'aria-hidden': 'true' })),
      (E.tl = h('div', { class: 'hud hud-tl' },
        h('div', { class: 'pill pill-map' }, h('b', null, mapName(b.map.id)), h('span', { class: 'wave-line' }, (E.waveN = h('span', null, '')), (E.stack = h('em', { class: 'stack hidden' }, ''))), (E.pips = h('span', { class: 'wave-pips', 'aria-hidden': 'true' }))))),
      h('div', { class: 'hud hud-tr' },
        (E.sup = h('div', { class: 'pill pill-num pill-sup', title: t('supplies') }, icon('supplies', 22), h('span', { class: 'pill-txt' }, (E.supN = h('b', null, '0')), h('small', null, t('cap.supplies'))))),
        (E.gate = h('div', { class: 'pill pill-num pill-gate', title: t('gateHealth') }, icon('gate', 22), h('span', { class: 'pill-txt' }, (E.gateN = h('b', null, '0')), h('small', null, t('cap.gate'))),
          (E.gateBar = h('i', { class: 'gate-bar' }, h('i', { class: 'gb-trail' }), h('i', { class: 'gb-fill' }))))),
        (E.speed = btn('1×', 'round speed capd', () => this.cycleSpeed(), undefined, { 'aria-label': t('speed'), title: t('speed') + ' (F)' })),
        (E.meterB = btn(null, 'round meter-b capd', () => this.toggleMeter(), 'bars', { 'aria-label': t('meter'), title: t('meter') + ' (M)' })),
        (E.pauseB = btn(null, 'round capd', () => this.pause(true), 'pause', { 'aria-label': t('pause') }))),
      (E.side = h('div', { class: 'side-l' }, (E.role = h('div', { class: 'newrole hidden', 'aria-live': 'polite', role: 'button', title: t('close') })), (E.foe = h('div', { class: 'newrole foe-card hidden', role: 'button', title: t('close') })), (E.meter = h('div', { class: 'meter hidden' })))),
      (E.sideR = h('div', { class: 'side-r' })),
      (E.hint = h('div', { class: 'hint hidden' })),
      (E.rail = h('div', { class: 'rail' })),
      (E.bl = h('div', { class: 'hud hud-bl' })),
      (E.panel = h('div', { class: 'panel hidden' })),
      (E.tag = h('div', { class: 'tw-tag hidden', 'aria-hidden': 'true' })),
      (E.call = h('div', { class: 'wave-call hidden', 'aria-live': 'polite' })),
      (E.tipHost = h('div', { class: 'tip-host' })),
      (E.over = h('div', { class: 'overlay hidden' })));
    E.speedT = E.speed.lastElementChild as HTMLElement;
    E.speed.append(h('small', { class: 'cap' }, t('cap.speed')));
    E.meterB.append(h('small', { class: 'cap' }, t('cap.damage')));
    E.pauseB.append(h('small', { class: 'cap' }, t('cap.pause')));
    this.tips = new Tips(app, E.tipHost);
    const cv = app.world.canvas;
    const on = <K extends keyof HTMLElementEventMap>(target: EventTarget, type: K, fn: (e: HTMLElementEventMap[K]) => void) => { target.addEventListener(type, fn as EventListener); this.off.push(() => target.removeEventListener(type, fn as EventListener)); };
    on(cv, 'pointerdown', (e) => { this.down = { x: e.clientX, y: e.clientY }; });
    on(cv, 'pointermove', (e) => { if (this.view.placing || this.view.moving) this.hover(e.clientX, e.clientY); });
    on(cv, 'pointerup', (e) => { if (this.down && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) < 14) this.tap(e.clientX, e.clientY); this.down = null; });
    on(window, 'keydown', (e) => this.key(e as KeyboardEvent));
    // card drags are tracked on the window so a re-rendered card cannot drop the gesture
    on(window, 'pointermove', (e) => {
      const g = this.drag; if (!g || g.id !== (e as PointerEvent).pointerId) return;
      const pe = e as PointerEvent, v = this.view;
      if (!g.moved && Math.hypot(pe.clientX - g.x, pe.clientY - g.y) > 12) {
        clearTimeout(this.ttTimer); this.hideTT();
        if (g.held) { this.drag = null; return; }
        if (this.b.st.supplies < TOWER[g.def].cost) { this.drag = null; this.deny(); return; }
        g.moved = true; v.placing = g.def; v.selected = 0; this.refresh(true);
      }
      if (g.moved) this.hover(pe.clientX, pe.clientY);
    });
    on(window, 'pointerup', (e) => {
      const g = this.drag; if (!g || g.id !== (e as PointerEvent).pointerId) return;
      this.drag = null;
      clearTimeout(this.ttTimer);
      const pe = e as PointerEvent;
      if (g.held) { window.setTimeout(() => this.hideTT(), 900); return; }
      if (!g.moved) { this.pick(g.def); return; }
      const s = this.siteAt(pe.clientX, pe.clientY, 70);
      if (s) this.build(g.def, s); else this.cancel();
    });
    on(window, 'pointercancel', () => { clearTimeout(this.ttTimer); this.hideTT(); if (this.drag) { this.drag = null; this.cancel(); } });
    // the new-enemy card leaves on a tap, and so does the enemy info card
    E.role.addEventListener('click', () => this.dropRole());
    E.foe.addEventListener('click', () => this.hideFoe());
    if (b.map.lesson && b.st.towers.length === 0 && b.st.wave === 0) this.view.placing = 'sling';
    this.refresh(true);
    if (b.st.phase === 'wave') this.pause(true);
    // guided first-run tour on the lesson map (and replays from the Help page); never during automated checks
    const wantTour = takeTour('battle') || (!app.auto && b.map.lesson && b.st.cfg.mode === 'story' && !tourSeen(app, 'battle'));
    if (wantTour && b.st.phase === 'plan') window.setTimeout(() => this.runTour(), 450);
  }
  private runTour() {
    if (this.tour || this.done || !this.el.isConnected) return;
    this.tips.hide();
    const tr = new Tour(this.app, this.el, 'battle', () => { this.tour = null; this.held = false; this.tips.place(); }, this.el);
    if (!tr.ok) return;
    this.tour = tr; this.held = true; tr.start();
  }
  /** The card rail sits along the bottom on squarer screens (same rule as the stylesheet), whatever its length. */
  private railBottom() { return window.matchMedia('(max-aspect-ratio: 3/2)').matches; }
  destroy() { this.off.forEach((f) => f()); this.app.world.shake = 0; this.app.world.avoid = []; clearTimeout(this.roleTimer); clearTimeout(this.ttTimer); clearTimeout(this.foeTimer); clearTimeout(this.callTimer); this.tips.hide(); this.tour?.end(); }
  /**
   * Short side rails: every card must show without scrolling. When the cards' natural height does not fit, they get a
   * compact layout (smaller art, the name dropped below about 50 px a card) sized from the room there is.
   */
  /** The rail's visible box: its padding (room for card lift and glow so nothing is clipped) is not part of the HUD it takes up. */
  private railRect() {
    const e = this.els.rail, r = e.getBoundingClientRect(), cs = getComputedStyle(e);
    const pl = parseFloat(cs.paddingLeft) || 0, pr = parseFloat(cs.paddingRight) || 0, pt = parseFloat(cs.paddingTop) || 0, pb = parseFloat(cs.paddingBottom) || 0;
    const left = r.left + pl, right = r.right - pr, top = r.top + pt, bottom = r.bottom - pb;
    return { left, right, top, bottom, x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) } as DOMRect;
  }
  private fitRail() {
    const R = this.els.rail, n = R.childElementCount;
    R.classList.remove('fit', 'noname'); R.style.removeProperty('--cz');
    if (!n || this.railBottom()) return;
    const cs = getComputedStyle(R), pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    const room = R.clientHeight - pad; // the padding is room for the cards' lift and glow, not space for cards
    if (room <= 0 || R.scrollHeight - pad <= room + 1) return;
    const gap = 3, per = (room - gap * (n - 1)) / n;
    // compact card: 4 px padding, the art (46 px tall at zoom 1), a 10 px name line, a 13 px cost tab overlapping the art by 3
    const noname = per < 52;
    const z = Math.max(0.36, Math.min(0.8, (per - 4 - 10 - (noname ? 0 : 10)) / 46));
    R.classList.add('fit'); R.classList.toggle('noname', noname);
    R.style.setProperty('--cz', z.toFixed(3));
  }
  /** The tray behind the rail runs to the screen edge (through the safe-area inset), the full height or width. */
  private placeTray() {
    const T = this.els.tray, r = this.railRect(), ui = this.el.getBoundingClientRect();
    if (!r.width) { T.style.display = 'none'; return; }
    T.style.display = '';
    const bottom = this.railBottom();
    T.classList.toggle('bottom', bottom);
    if (bottom) { T.style.left = '0'; T.style.width = ''; T.style.top = Math.round(r.top - ui.top - 10) + 'px'; }
    else { T.style.left = Math.round(r.left - ui.left - 10) + 'px'; T.style.top = '0'; }
  }
  resize() {
    this.fitRail();
    this.placeTray();
    const r = this.railRect(), ui = this.el.getBoundingClientRect();
    const bottom = this.railBottom();
    this.app.world.setView(this.b.map.era, this.b.map.cam, this.b.map, bottom ? { l: 6, t: 44, r: 6, b: ui.bottom - r.top + 4 } : { l: 6, t: 44, r: ui.right - r.left + 4, b: 6 });
    this.placePanel();
    this.placeTag();
    this.tips.place();
    this.tour?.place();
    this.syncAvoid();
    this.fitCardNames();
  }
  /** Tighten the type of any tower name that would be cut off on its card (Mooring Mast on some screens). */
  private fitCardNames() {
    // the full name's own box against the room inside the card: scrollWidth misses sub-pixel overflow that still shows an ellipsis
    const over = (n: HTMLElement) => {
      const f = n.querySelector('.nm-full') as HTMLElement | null, card = n.parentElement;
      if (!f || !card) return false;
      // the room is the card's inner width (the name box itself shrinks to its text), less the name's own padding
      const cs = getComputedStyle(n), cc = getComputedStyle(card);
      const room = card.getBoundingClientRect().width - parseFloat(cc.paddingLeft) - parseFloat(cc.paddingRight) - parseFloat(cc.borderLeftWidth) - parseFloat(cc.borderRightWidth) - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      return f.getBoundingClientRect().width > room - 0.5; // within half a pixel the browser already shows an ellipsis
    };
    const fit = () => this.els.rail.querySelectorAll<HTMLElement>('.card-name').forEach((n) => {
      n.classList.remove('long', 'short');
      if (!n.clientWidth) return;
      if (over(n)) n.classList.add('long');
      if (over(n)) n.classList.add('short');
    });
    requestAnimationFrame(fit);
    if (document.fonts && document.fonts.status !== 'loaded') document.fonts.ready.then(() => requestAnimationFrame(fit));
  }
  /** True while a boss's sprite box overlaps the map label in the top-left corner. */
  private bossUnderLabel(): boolean {
    const w = this.app.world;
    let r: DOMRect | null = null, ui: DOMRect | null = null;
    for (const e of this.b.st.enemies) {
      if (e.role !== 'boss' || e.hp <= 0) continue;
      if (!r) { r = this.els.tl.getBoundingClientRect(); ui = w.canvas.getBoundingClientRect(); }
      const a = w.toScreen(e.x - 72, e.y - 125), z = w.toScreen(e.x + 78, e.y + 12);
      if (a.x + ui!.left < r.right && z.x + ui!.left > r.left && a.y + ui!.top < r.bottom && z.y + ui!.top > r.top) return true;
    }
    return false;
  }
  /** Tell the renderer which screen boxes the HUD covers, so road entry markers show beside them, not under them. */
  private syncAvoid() {
    const ui = this.el.getBoundingClientRect();
    this.app.world.avoid = [this.els.bl, this.els.tl, this.el.querySelector('.hud-tr') as HTMLElement].filter((e) => e && e.childElementCount)
      .map((e) => { const r = e.getBoundingClientRect(); return { l: r.left - ui.left, t: r.top - ui.top, r: r.right - ui.left, b: r.bottom - ui.top }; }).filter((q) => q.r > q.l);
  }

  // ── frame loop ─────────────────────────────────────────────────────────────
  frame(now: number, dt: number) {
    const b = this.b, st = b.st;
    if (!this.paused && !this.held && st.phase === 'wave') {
      this.acc += dt * this.speed;
      let n = 0;
      while (this.acc >= DT && n++ < 8 && st.phase === 'wave') {
        this.view.prev.clear();
        for (const e of b.st.enemies) this.view.prev.set(e.id, { x: e.x, y: e.y });
        b.step();
        this.acc -= DT;
      }
      if (n >= 8) this.acc = 0;
      this.view.alpha = Math.min(1, this.acc / DT);
    } else this.view.alpha = 1;
    if (b.events.length) {
      for (const e of b.events) {
        if (e.type === 'wave_clear') {
          if (e.a) this.app.world.floatText(b.map.gate.x - 40, b.map.gate.y, '+' + e.a);
          // a wave can clear while a later one is still running: only tidy up once the field is quiet
          if (st.phase === 'plan') { this.view.selected = 0; this.app.stash(); }
        }
        if (e.type === 'leak') this.gateHit(e.n || 1);
        if (e.type === 'newRole' && e.s) this.queueRole(e.s as Role);
        if (e.type === 'win' || e.type === 'lose') this.finish(e.type === 'win');
        if (e.type === 'retry') this.app.world.setView(b.map.era, b.map.cam, b.map, this.app.world.pad);
      }
      this.app.simEvents(b.events, now);
      b.events.length = 0;
    }
    this.app.world.drawBattle(this.view, now, dt);
    this.refresh(false);
    if (this.meterOn && now - this.meterAt > 0.25) { this.meterAt = now; this.patchMeter(); }
  }
  setSpeed(s: number) {
    this.speed = s; this.app.save.settings.fast = s >= 2; audio.setSpeed(s);
    this.app.sfx('tap'); this.tips.hide('speed'); this.refresh(true);
  }
  private cycleSpeed() { const i = SPEEDS.indexOf(this.speed as 1 | 2 | 3); this.setSpeed(SPEEDS[(i + 1) % SPEEDS.length]); }
  pause(on: boolean) {
    if (this.done) return;
    this.paused = on;
    if (on) this.showPause(); else this.closeOver();
  }
  private key(e: KeyboardEvent) {
    if (this.done) return;
    if (this.held && (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape')) { e.preventDefault(); this.tips.hide(); return; }
    if (e.key === ' ') { e.preventDefault(); if (this.b.st.phase === 'plan') this.startWave(); else this.pause(!this.paused); }
    else if (e.key === 'Escape') { if (this.view.placing || this.view.selected || this.view.linkFor || this.view.moving) this.cancel(); else this.pause(!this.paused); }
    else if (this.paused) return;
    else if (e.key === 'u' || e.key === 'z') this.undo();
    else if (e.key === 'f') this.cycleSpeed();
    else if (e.key === 'm') this.toggleMeter();
    else if (e.key === 'e' || e.key === 'n') this.callEarly();
    else if (/^[1-5]$/.test(e.key)) { const id = this.cards()[parseInt(e.key, 10) - 1]; if (id) this.pick(id); }
  }

  // ── map input ──────────────────────────────────────────────────────────────
  private siteAt(cx: number, cy: number, r = 48): string {
    const p = this.app.world.toWorld(cx, cy);
    let best = '', bd = r;
    for (const id of this.b.st.sitesOpen) { const s = this.b.site(id); if (!s) continue; const d = Math.hypot(s.x - p.x, (s.y - p.y) * 1.3); if (d < bd && !this.b.towerAt(id)) { bd = d; best = id; } }
    return best;
  }
  private towerAt(cx: number, cy: number): Tower | null {
    const p = this.app.world.toWorld(cx, cy);
    let best: Tower | null = null, bd = 1e9;
    for (const tw of this.b.st.towers) { const dx = Math.abs(tw.x - p.x), dy = p.y - tw.y; if (dx < 52 && dy > -112 && dy < 30) { const d = dx + Math.abs(dy + 40) * 0.5; if (d < bd) { bd = d; best = tw; } } }
    return best;
  }
  private padFx(site: string, ok: boolean) { const d = this.b.site(site); if (d) this.app.world.padTap(site, d.x, d.y, ok); }
  /** The tower cards bounce one after another: "pick one of these". */
  private nudgeRail() {
    if (this.app.save.settings.reduced) return;
    [...this.els.rail.children].forEach((c, i) => { const e = c as HTMLElement; e.style.setProperty('--nd', i * 60 + 'ms'); e.classList.remove('nudge'); void e.offsetWidth; e.classList.add('nudge'); });
  }
  private hover(cx: number, cy: number) { this.view.hoverSite = this.siteAt(cx, cy, 70); }
  private tap(cx: number, cy: number) {
    if (this.done || this.paused || this.held) return;
    const b = this.b, v = this.view;
    if (v.placing) { const s = this.siteAt(cx, cy); if (s) { this.padFx(s, b.canPlace(v.placing, s) === 'ok'); this.build(v.placing, s); } else if (!b.map.lesson || b.st.towers.length) { const tw = this.towerAt(cx, cy); this.cancel(); if (tw) this.select(tw.id); } else this.say('line.pickSpot'); return; }
    if (v.moving) { const s = this.siteAt(cx, cy); if (s && b.move(v.moving, s)) { v.moving = 0; v.hoverSite = ''; this.refresh(true); } else this.cancel(); return; }
    // lesson, first build: a tap on a free spot with no card chosen builds the only tower on offer
    if (b.map.lesson && b.st.towers.length === 0 && b.st.wave === 0 && b.st.phase === 'plan') { const s = this.siteAt(cx, cy); if (s) { this.build('sling', s); return; } }
    const tw = this.towerAt(cx, cy);
    // a free spot tapped with no tower chosen: the spot responds and the cards nudge, so it is clear what to do next
    if (!tw && !v.linkFor && (b.st.phase === 'plan' || b.st.phase === 'wave')) { const s = this.siteAt(cx, cy, 44); if (s && !b.towerAt(s)) { this.padFx(s, true); this.nudgeRail(); this.say('line.pickCard'); return; } }
    if (v.linkFor) { if (tw && tw.id !== v.linkFor && b.toggleLink(v.linkFor, tw.id)) { this.refresh(true); } else { v.linkFor = 0; this.refresh(true); } return; }
    if (tw) this.select(tw.id === v.selected ? 0 : tw.id);
    else { this.select(0); const foe = this.enemyAt(cx, cy); if (foe) this.showFoe(foe); }
  }
  /** The living enemy under a tap (sprites stand on their feet: the hit box reaches up from the road). */
  private enemyAt(cx: number, cy: number): Enemy | null {
    const p = this.app.world.toWorld(cx, cy);
    let best: Enemy | null = null, bd = 1e9;
    for (const e of this.b.st.enemies) {
      if (e.hp <= 0) continue;
      const k = e.role === 'boss' ? 2.2 : ENEMY[e.role].size, dx = Math.abs(e.x - p.x), dy = p.y - e.y;
      if (dx < 24 * k + 10 && dy > -58 * k - 10 && dy < 16) { const d = dx + Math.abs(dy + 24 * k) * 0.6; if (d < bd) { bd = d; best = e; } }
    }
    return best;
  }
  /** Enemy info card: its name in this age, badges, health, what it costs at the gate and how to stop it. */
  private showFoe(e: Enemy) {
    const F = this.els.foe, era = this.b.map.era, role = e.role, badges: string[] = roleBadges(role);
    clearTimeout(this.foeTimer);
    this.foeId = e.id;
    clear(F);
    F.append(h('div', { class: 'nr-art' }, roleChip(role, era, 48, altBoss(this.b.map.rule))),
      h('div', { class: 'nr-text' }, h('small', null, roleName(role)), h('b', null, foeName(era, role, this.b.map.rule)),
        badges.length ? h('span', { class: 'nr-badges' }, badges.map((x) => h('span', { class: 'tag' }, badgeIcons([x], 13), t('badge.' + x)))) : null,
        h('span', { class: 'foe-hp', title: t('foe.health') }, h('i', { style: `width:${Math.round((100 * e.hp) / e.max)}%` })),
        h('span', { class: 'foe-tip' }, icon('info', 13), ROLE_TEXT[role] ? ROLE_TEXT[role][2] : ''),
        e.leak > 1 ? h('small', { class: 'nr-gate' }, icon('gate', 13), t('line.costsGate', { n: e.leak })) : null));
    if (this.els.role.parentElement && F.parentElement !== this.els.role.parentElement) this.els.role.after(F);
    F.classList.remove('hidden', 'out');
    this.app.sfx('pop');
    this.tips.hide('enemy');
    this.foeTimer = window.setTimeout(() => this.hideFoe(), 5200);
  }
  private hideFoe() {
    const F = this.els.foe;
    clearTimeout(this.foeTimer);
    if (F.classList.contains('hidden')) return;
    this.foeId = 0;
    F.classList.add('out'); this.foeTimer = window.setTimeout(() => { F.classList.add('hidden'); clear(F); }, 300);
  }
  /** Keep the enemy card's health bar live; it leaves shortly after its enemy is gone. */
  private patchFoe() {
    if (!this.foeId) return;
    const e = this.b.st.enemies.find((x) => x.id === this.foeId);
    const bar = this.els.foe.querySelector('.foe-hp i') as HTMLElement | null;
    if (!e || e.hp <= 0) { this.foeId = 0; if (bar) bar.style.width = '0%'; clearTimeout(this.foeTimer); this.foeTimer = window.setTimeout(() => this.hideFoe(), 700); return; }
    if (bar) bar.style.width = Math.round((100 * e.hp) / e.max) + '%';
  }
  /** Tower card tooltip: name, role, what it does and its key numbers, beside the card. */
  private showTT(def: string, card: HTMLElement) {
    this.hideTT();
    const d = TOWER[def], el = h('div', { class: 'ttip', role: 'tooltip' },
      h('div', { class: 'tt-head' }, h('b', null, towerName(def)), h('span', { class: 'card-cost' }, icon('supplies', 12), String(d.cost))),
      h('span', { class: 'rtags' }, towerRoles(def).map((r) => roleTag(r, 12))),
      h('p', null, towerLine(def)),
      d.kind !== 'support' ? statLine(def, 0, -1) : null);
    this.el.append(el);
    this.ttEl = el;
    const ui = this.el.getBoundingClientRect(), r = card.getBoundingClientRect(), w = el.offsetWidth, hh = el.offsetHeight;
    let x: number, y: number;
    if (this.railBottom()) { x = r.left - ui.left + r.width / 2 - w / 2; y = r.top - ui.top - hh - 10; }
    else { x = r.left - ui.left - w - 10; y = r.top - ui.top + r.height / 2 - hh / 2; }
    // stay below the top controls, and beside an open tower panel rather than over it
    const hud = Math.max(this.els.tl.getBoundingClientRect().bottom, (this.el.querySelector('.hud-tr') as HTMLElement).getBoundingClientRect().bottom) - ui.top + 6;
    const P = this.els.panel;
    if (!P.classList.contains('hidden') && !this.railBottom()) {
      const pr = P.getBoundingClientRect();
      if (x < pr.right - ui.left && x + w > pr.left - ui.left) x = pr.left - ui.left - w - 10;
    }
    x = Math.max(6, Math.min(ui.width - w - 6, x)); y = Math.max(hud, Math.min(ui.height - hh - 6, y));
    el.style.left = Math.round(x) + 'px'; el.style.top = Math.round(y) + 'px';
    this.el.classList.add('tt-on'); // the map rule line fades while the tooltip is up
    this.tips.hide('hold');
  }
  private hideTT() { this.el.classList.remove('tt-on'); if (this.ttEl) { this.ttEl.remove(); this.ttEl = null; } }
  /** The selected tower's name tag, above its sprite on the map. */
  private placeTag() {
    const T = this.els.tag, tw = this.b.tower(this.view.selected);
    if (!tw || T.classList.contains('hidden')) return;
    const p = this.app.world.toScreen(tw.x, tw.y - 112), ui = this.el.getBoundingClientRect();
    const tw2 = T.offsetWidth / 2, th = T.offsetHeight;
    const x = Math.max(tw2 + 4, Math.min(ui.width - tw2 - 4, p.x));
    let y = Math.max(th + 4, p.y), below = false;
    // never over the top controls (map name, supplies, speed): drop the tag under the tower instead
    for (const el of [this.els.tl, this.el.querySelector('.hud-tr') as HTMLElement | null]) {
      if (!el) continue;
      const r = el.getBoundingClientRect(), l = r.left - ui.left, rt = r.right - ui.left, b = r.bottom - ui.top;
      if (x + tw2 > l && x - tw2 < rt && y - th < b) below = true;
    }
    if (below) y = this.app.world.toScreen(tw.x, tw.y + 26).y;
    const tf = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, ${below ? '0%' : '-100%'})`;
    T.style.transform = tf; T.style.setProperty('--tf', tf);
  }
  private cancel() { const v = this.view; v.placing = ''; v.hoverSite = ''; v.linkFor = 0; v.moving = 0; v.selected = 0; this.refresh(true); }
  private say(id: string, vars?: Record<string, string | number>) { this.app.toast(t(id, vars)); }
  private select(id: number) { this.view.selected = id; this.view.linkFor = 0; this.view.moving = 0; if (id) { this.app.sfx('tap'); this.app.clearToast(); } this.refresh(true); }
  private pick(def: string) {
    if (this.b.st.supplies < TOWER[def].cost) { this.deny(); this.shake(this.els.rail.querySelector(`[data-tower="${def}"]`)); return; }
    this.view.selected = 0; this.view.linkFor = 0; this.view.moving = 0;
    // in the lesson's first build the hint says "tap a tower, then a spot": tapping the chosen card keeps it chosen
    const firstLesson = this.b.map.lesson && this.b.st.towers.length === 0 && this.b.st.wave === 0;
    this.view.placing = this.view.placing === def && !firstLesson ? '' : def; this.view.hoverSite = '';
    this.app.sfx('tap'); this.refresh(true);
  }
  private build(def: string, site: string) {
    const r = this.b.canPlace(def, site);
    if (r !== 'ok') { this.app.sfx('invalid'); this.say(r === 'cost' ? 'line.invalid' : 'line.siteTaken'); return; }
    this.b.place(def, site);
    this.app.buzz();
    const card = this.els.rail.querySelector(`[data-tower="${def}"]`);
    if (card && !this.app.save.settings.reduced) { card.classList.remove('used'); void (card as HTMLElement).offsetWidth; card.classList.add('used'); }
    this.view.placing = ''; this.view.hoverSite = '';
    this.tips.hide('build');
    this.refresh(true);
  }
  private undo() { const back = this.undoRefund(); if (this.b.undo()) { this.view.selected = 0; if (back) this.floatOn(this.els.sup, '+' + back, 'up'); this.refresh(true); } }
  private startWave() {
    const b = this.b;
    if (b.st.phase !== 'plan' || this.done) return;
    if (b.projectReady()) { this.showProject(); return; }
    this.cancel();
    if (b.startWave()) { this.callWave(b.st.wave); this.acc = 0; this.tips.hide('start'); this.app.stash(); this.refresh(true); }
  }
  private callEarly() {
    const b = this.b;
    if (this.done || !b.canCallEarly()) return;
    const bonus = b.earlyBonus(), next = b.st.open.length ? b.st.open[b.st.open.length - 1].w + 1 : b.st.wave + 1;
    if (b.callEarly()) { this.callWave(next); this.tips.hide('early'); if (bonus) this.floatOn(this.els.sup, '+' + bonus, 'up'); this.refresh(true); }
  }

  // ── small HUD effects ──────────────────────────────────────────────────────
  private floatOn(host: HTMLElement, text: string, cls: string) {
    const f = h('i', { class: 'float-n ' + cls }, text);
    host.append(f);
    setTimeout(() => f.remove(), 1300);
  }
  private shake(el: Element | null) { if (!el) return; el.classList.remove('nope'); void (el as HTMLElement).offsetWidth; el.classList.add('nope'); }
  /** Gate damage shows on the health chip only (a flash and a floating -N), never as a screen shake or tint. */
  private gateHit(n: number) {
    const g = this.els.gate;
    g.classList.remove('hit', 'bump'); void g.offsetWidth; g.classList.add('hit', 'bump');
    this.floatOn(g, '-' + n, 'down');
  }
  private queueRole(role: Role) {
    const key = 'role:' + role, s = this.app.save;
    if (s.seen[key]) return;
    s.seen[key] = true;
    this.roleQ.push(role);
    if (this.els.role.classList.contains('hidden')) this.nextRole();
  }
  private dropRole() {
    const R = this.els.role;
    if (R.classList.contains('hidden') || R.classList.contains('out')) return;
    clearTimeout(this.roleTimer);
    R.classList.add('out'); this.roleTimer = window.setTimeout(() => this.nextRole(), 250);
  }
  /** Place the card on the side away from where enemies walk in (route starts), below the top controls. */
  private roleSide() {
    const w = this.app.world, ui = this.el.getBoundingClientRect();
    const xs = this.b.map.built.map((r) => Math.max(0, Math.min(ui.width, w.toScreen(r.pts[0][0], r.pts[0][1]).x)));
    const avg = xs.reduce((a, x) => a + x, 0) / Math.max(1, xs.length);
    const right = avg < ui.width / 2;
    const rail = this.railRect();
    const sideRail = !this.railBottom() && rail.width > 0;
    const host = right ? this.els.sideR : this.els.side;
    if (right) host.style.right = Math.round((sideRail ? ui.right - rail.left : 0) + 8) + 'px';
    if (this.els.role.parentElement !== host) host.prepend(this.els.role);
  }
  /** New-enemy card: shown once per role, ever; a tap closes it, otherwise it leaves by itself. Hidden under a tower panel. */
  private nextRole() {
    const R = this.els.role, role = this.roleQ.shift();
    clearTimeout(this.roleTimer);
    if (!role) { R.classList.add('hidden'); clear(R); return; }
    const era = this.b.map.era, d = ENEMY[role];
    const badges: string[] = roleBadges(role);
    clear(R);
    R.append(h('div', { class: 'nr-art' }, roleChip(role, era, 52, altBoss(this.b.map.rule))),
      h('div', { class: 'nr-text' }, h('small', null, t('newEnemy')), h('b', null, foeName(era, role, this.b.map.rule)),
        badges.length ? h('span', { class: 'nr-badges' }, badges.map((x) => h('span', { class: 'tag' }, badgeIcons([x], 13), t('badge.' + x)))) : null,
        h('p', null, ROLE_TEXT[role] ? ROLE_TEXT[role][2] : ''),
        d.leak > 1 ? h('small', { class: 'nr-gate' }, icon('gate', 13), t('line.costsGate', { n: d.leak })) : null));
    this.roleSide();
    // a passing tip gives way to the new-enemy card (tips that pause the battle stay until "Got it")
    if (this.tips.cur && !this.tips.cur.block) this.tips.hide();
    R.classList.remove('hidden', 'out');
    this.app.persist();
    this.roleTimer = window.setTimeout(() => { R.classList.add('out'); this.roleTimer = window.setTimeout(() => this.nextRole(), 350); }, 6000);
  }

  // ── damage meter ───────────────────────────────────────────────────────────
  private toggleMeter() {
    this.meterOn = !this.meterOn;
    this.app.save.seen['ui:meter'] = this.meterOn;
    this.tips.hide('meter');
    this.app.sfx('tap');
    this.refresh(true);
    if (this.meterOn) this.patchMeter();
  }
  private baseName(key: string, def: string): string {
    if (key === 'hazard') return t('meter.hazard');
    const tw = this.b.tower(parseInt(key, 10));
    return tw && tw.lvl >= 2 ? finalName(tw.def, tw.branch) : towerName(def);
  }
  /** Meter and results name: towers that share a name get a number in build order ("Long Shot 2"). */
  private meterName(key: string, def: string): string {
    const name = this.baseName(key, def);
    if (key === 'hazard') return name;
    const same = Object.entries(this.b.st.dmg || {}).filter(([k, e]) => k !== 'hazard' && this.baseName(k, e.def) === name).map(([k]) => parseInt(k, 10)).sort((a, c) => a - c);
    return same.length > 1 ? name + ' #' + (same.indexOf(parseInt(key, 10)) + 1) : name;
  }
  /** Live meter: five fixed rows updated in place a few times a second. */
  private patchMeter() {
    const M = this.els.meter, st = this.b.st;
    if (!this.meterRows.length) {
      clear(M);
      M.append(h('div', { class: 'meter-head' }, icon('bars', 14), h('b', null, t('meter.title'))));
      for (let i = 0; i < 5; i++) {
        const spr = h('span', { class: 'm-spr' }), name = h('span', { class: 'm-name' }), bar = h('i'), val = h('b', { class: 'num' });
        const el = h('div', { class: 'm-row hidden' }, spr, h('span', { class: 'm-mid' }, name, h('span', { class: 'm-bar' }, bar)), val);
        M.append(el);
        const row = { el, key: '', spr, name, bar, val };
        // a tap on a row points out that tower on the map (selects it)
        el.addEventListener('click', () => { const tw = this.b.tower(parseInt(row.key, 10)); if (tw && !this.done) this.select(tw.id); });
        this.meterRows.push(row);
      }
      M.append(h('small', { class: 'm-none muted' }, t('meter.none')));
    }
    const list = Object.entries(st.dmg || {}).filter(([, e]) => e.dmg >= 1).sort((a, b) => b[1].dmg - a[1].dmg).slice(0, 5);
    const top = list.length ? list[0][1].dmg : 1;
    this.meterRows.forEach((r, i) => {
      const it = list[i];
      r.el.classList.toggle('hidden', !it);
      if (!it) return;
      const [key, e] = it;
      if (r.key !== key) {
        r.key = key; clear(r.spr);
        const tw = this.b.tower(parseInt(key, 10));
        r.spr.append(key === 'hazard' ? icon('flag', 18) : spriteEl(tw ? towerSprite(tw.def, tw.lvl, tw.branch) : e.def, 22, 20));
      }
      setText(r.name, this.meterName(key, e.def));
      r.bar.style.width = Math.max(3, Math.round((e.dmg / top) * 100)) + '%';
      setText(r.val, String(Math.round(e.dmg)));
    });
    (M.lastElementChild as HTMLElement).classList.toggle('hidden', list.length > 0);
  }

  // ── HUD ────────────────────────────────────────────────────────────────────
  private cards(): string[] {
    const b = this.b;
    let ids = b.st.cfg.roster;
    if (b.map.lesson && b.st.towers.length === 0 && b.st.wave === 0) ids = ids.filter((id) => id === 'sling');
    return ids;
  }
  private hintText(): string {
    const b = this.b, st = b.st, m = b.map;
    if (st.phase !== 'plan') { const w = b.waves[st.wave]; return w && w.blackout ? t('rule.blackout') : ''; }
    if (m.lesson && st.cfg.mode === 'story') {
      if (st.towers.length === 0) return t('line.firstBuild');
      if (st.wave === 0) return st.towers.length === 1 && st.supplies >= 80 ? t('line.dragToo') : t('line.startWave');
      if (st.wave === 1 && !st.towers.some((x) => x.lvl > 0)) return t('line.upgradeNow');
      if (st.wave === 2 && st.purchases.length) return t('line.undoHint');
    }
    if (b.projectReady()) return t('line.project');
    const w = b.waves[st.wave - 1];
    if (w && w.note && w.note !== 'line.newWave') return t(w.note);
    if (st.wave === 0) { const rk = ruleKeys(m.rule, b.totalWaves); if (rk.length) return rk.map((k) => t(k)).join(' '); }
    if (st.wave === 0 && m.lesson) return t('line.newWave');
    if (st.wave === b.totalWaves - 1) return t('line.lastWave');
    if (st.cfg.mode === 'preview') return t('tw.previewNote');
    return '';
  }
  /** Patch the HUD. Cheap enough to call every frame: each part rebuilds only when its own inputs change. */
  refresh(force: boolean) {
    const b = this.b, st = b.st, v = this.view, E = this.els, m = b.map;
    const changed = (k: string, s: string) => { if (!force && this.sig[k] === s) return false; this.sig[k] = s; return true; };
    // numbers and pills (text patches only)
    this.tickSupplies(st.supplies);
    setText(E.gateN, String(st.health));
    E.gate.classList.toggle('low', st.health <= 5);
    if (changed('gate', st.health + '/' + st.healthMax)) {
      const f = Math.max(0, Math.min(1, st.health / Math.max(1, st.healthMax)));
      E.gateBar.style.setProperty('--f', f.toFixed(3));
      E.gate.classList.toggle('mid', f <= 0.5 && f > 0.25); E.gate.classList.toggle('crit', f <= 0.25);
    }
    setText(E.speedT, this.speed + '×');
    E.speed.classList.toggle('on', this.speed > 1);
    E.meterB.classList.toggle('on', this.meterOn);
    E.meter.classList.toggle('hidden', !this.meterOn);
    E.role.classList.toggle('under', !!v.selected);
    E.foe.classList.toggle('under', !!v.selected);
    if (this.foeId) this.patchFoe();
    const open = st.open ? st.open.length : 0;
    setText(E.waveN, t('waveOf', { a: Math.min(st.wave + 1, b.totalWaves), b: b.totalWaves }));
    E.stack.classList.toggle('hidden', open < 2);
    if (open >= 2) { setText(E.stack, '×' + open); E.stack.title = t('line.wavesOpen', { n: open }); }
    this.patchPips();
    // the map label turns see-through while a boss (and its health bar) passes under it, e.g. as a finale boss enters
    E.tl.classList.toggle('see-through', this.bossUnderLabel());
    // no hint while a tower panel or a sheet is open: the sheet title already says it
    const hint = v.selected || !E.over.classList.contains('hidden') ? '' : this.hintText();
    if (changed('hint', hint)) { E.hint.textContent = hint; E.hint.classList.toggle('hidden', !hint); }
    // tower cards: built once per roster, then classes patched; a short pulse when supplies reach a price
    const ids = this.cards();
    const dense = ids.length > 4 && window.innerHeight < 470;
    if (changed('rail', ids.join(',') + dense)) {
      clear(E.rail);
      E.rail.classList.toggle('dense', dense);
      for (const id of ids) {
        const d = TOWER[id];
        const role = towerRoles(id)[0];
        const card = h('button', { class: 'card', type: 'button', 'aria-label': t('line.builds', { name: towerName(id) }) + ', ' + t('role.' + role.id) + ', ' + d.cost, 'data-tower': id },
          h('span', { class: 'card-role' }, roleTag(role, 11, false)),
          spriteEl(id, 52, 46), h('span', { class: 'card-name' }, h('span', { class: 'nm-full' }, towerName(id)), h('span', { class: 'nm-short' }, towerShort(id))), h('span', { class: 'card-cost' }, icon('supplies', 12), String(d.cost)));
        card.addEventListener('pointerdown', (e) => {
          this.drag = { def: id, x: e.clientX, y: e.clientY, moved: false, id: e.pointerId };
          // hold to learn what the tower does (a quick tap still picks it)
          clearTimeout(this.ttTimer);
          this.ttTimer = window.setTimeout(() => { const g = this.drag; if (g && g.def === id && !g.moved) { g.held = true; this.showTT(id, card); } }, 430);
        });
        card.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'mouse') return; clearTimeout(this.ttTimer); this.ttTimer = window.setTimeout(() => { if (!this.drag) this.showTT(id, card); }, 380); });
        card.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'mouse') return; clearTimeout(this.ttTimer); if (!this.drag || !this.drag.held) this.hideTT(); });
        card.addEventListener('contextmenu', (e) => e.preventDefault());
        E.rail.append(card);
      }
      this.fitRail();
      this.placeTray();
      this.fitCardNames();
      this.prevSup = -1;
    }
    if (this.prevSup !== st.supplies || force) {
      E.rail.querySelectorAll<HTMLElement>('.card').forEach((card) => {
        const cost = TOWER[card.dataset.tower!].cost;
        card.classList.toggle('poor', st.supplies < cost);
        if (this.prevSup >= 0 && this.prevSup < cost && st.supplies >= cost && !this.app.save.settings.reduced) { card.classList.remove('can'); void card.offsetWidth; card.classList.add('can'); }
      });
      if (this.prevSup >= 0 && st.supplies > this.prevSup && st.phase !== 'plan') { /* wave grants float at the gate already */ }
      this.prevSup = st.supplies;
    }
    E.rail.querySelectorAll<HTMLElement>('.card').forEach((card) => card.classList.toggle('on', v.placing === card.dataset.tower));
    // bottom-left: forecast and actions
    const plan = st.phase === 'plan' && !this.done;
    const early = !this.done && b.canCallEarly();
    const blSig = [st.phase, st.wave, this.done, b.projectReady(), b.canUndo(), st.purchases.length, st.project, st.projectDue, st.channel, early, early ? b.earlyBonus() : 0, st.blackout, st.reserve, st.supplies >= 0 && plan ? this.undoRefund() : 0].join('|');
    if (changed('bl', blSig)) { this.renderBottom(plan, early); this.sig.panel = ''; this.syncAvoid(); }
    // tower panel: rebuilt when the selected tower or its affordable options change
    const sel = b.tower(v.selected);
    const d = sel ? TOWER[sel.def] : null;
    const pSig = sel && d ? [sel.id, sel.lvl, sel.branch, sel.prio, sel.links.length, sel.mode, v.moving, v.linkFor, st.phase, st.freeMove, sel.moves, st.supplies >= d.upCost, st.supplies >= d.finalCost, st.supplies >= b.switchCost(sel), b.sellValue(sel), sel.fresh, b.canMove(sel)].join('|') : '';
    if (changed('panel', pSig)) this.renderPanel();
    if (!force) this.checkTips(); else requestAnimationFrame(() => this.checkTips());
  }
  /** The supplies number counts toward its new value and bumps; money spent floats off the pill. */
  private tickSupplies(sup: number) {
    const E = this.els, now = performance.now();
    if (this.supShown < 0 || this.app.save.settings.reduced) { this.supShown = this.supTo = sup; setText(E.supN, String(sup)); return; }
    if (sup !== this.supTo) {
      if (sup < this.supTo) this.floatOn(E.sup, '-' + (this.supTo - sup), 'down spend');
      this.supFrom = this.supShown; this.supTo = sup; this.supT0 = now;
      E.sup.classList.remove('bump'); void E.sup.offsetWidth; E.sup.classList.add('bump');
    }
    if (this.supShown !== this.supTo) {
      const k = Math.min(1, (now - this.supT0) / 380);
      this.supShown = k >= 1 ? this.supTo : Math.round(this.supFrom + (this.supTo - this.supFrom) * (1 - (1 - k) ** 3));
      setText(E.supN, String(this.supShown));
    }
  }
  /** True when a wave sends a boss. */
  private bossWave(i: number) { const w = this.b.waves[i]; return !!w && w.groups.some((g) => g.role === 'boss'); }
  /**
   * Round track under the map name: one pip per wave (boss waves are crowned), cleared ones filled, the running ones
   * glowing, the next one outlined. Rebuilt only when the wave count changes, classes patched when the state does.
   */
  private patchPips() {
    const b = this.b, st = b.st, P = this.els.pips, n = b.totalWaves;
    if (P.childElementCount !== n) {
      clear(P);
      P.classList.toggle('many', n > 12);
      for (let i = 0; i < n; i++) P.append(h('i', { class: this.bossWave(i) ? 'boss' : '' }));
    }
    const op = st.phase !== 'plan' && st.open ? st.open : [];
    // cheap key first (this runs every frame): phase, wave, open waves and the end of the battle
    const key = st.phase + st.wave + ':' + (op.length ? op[0].w + '-' + op[op.length - 1].w + 'x' + op.length : '') + this.done;
    if (this.sig.pips === key) return;
    this.sig.pips = key;
    const open = op.map((o) => o.w), first = open.length ? Math.min(...open) : st.wave;
    for (let i = 0; i < n; i++) {
      const p = P.children[i] as HTMLElement, run = open.includes(i);
      p.classList.toggle('done', i < first && !run || (this.done && st.phase === 'won'));
      p.classList.toggle('run', run);
      p.classList.toggle('next', st.phase === 'plan' && i === st.wave && !this.done);
    }
  }
  /** A ribbon that drops in when a wave starts ("Wave 4 of 10", a boss warning on boss waves) and leaves by itself. */
  private callWave(i: number) {
    const C = this.els.call, b = this.b;
    if (i >= b.totalWaves) return;
    clearTimeout(this.callTimer);
    const boss = this.bossWave(i), last = i === b.totalWaves - 1;
    clear(C);
    C.className = 'wave-call' + (boss ? ' boss' : last ? ' last' : '');
    C.append(h('span', { class: 'wc-ribbon' }, boss ? icon('crown', 18) : icon('wave', 18), h('b', null, t('waveOf', { a: i + 1, b: b.totalWaves })),
      boss || last ? h('small', null, boss ? t('badge.boss') : t('line.lastWave')) : null));
    if (this.app.save.settings.reduced) C.classList.add('still');
    // on short screens the field is crowded (enemy cards, the boss bar): the ribbon sits in the free top band between
    // the map label and the top-right pills when it fits there
    C.style.left = ''; C.style.top = '';
    C.classList.remove('band');
    const ui = this.el.getBoundingClientRect(), l = this.els.tl.getBoundingClientRect().right - ui.left, rr = (this.el.querySelector('.hud-tr') as HTMLElement).getBoundingClientRect().left - ui.left;
    const cw = (C.firstElementChild as HTMLElement).offsetWidth;
    if (ui.height < 480 && rr - l > cw + 12) { C.classList.add('band'); C.style.left = Math.round((l + rr) / 2) + 'px'; }
    this.callTimer = window.setTimeout(() => { C.classList.add('out'); this.callTimer = window.setTimeout(() => { C.classList.add('hidden'); clear(C); }, 380); }, 1500);
  }
  private undoRefund(): number { const p = this.b.st.purchases; return p.length ? p[p.length - 1].cost : 0; }
  private renderBottom(plan: boolean, early: boolean) {
    const b = this.b, st = b.st, m = b.map, E = this.els;
    clear(E.bl);
    const strip = (wave: number, label: string) => {
      const fc = b.forecast(wave);
      const chips = h('div', { class: 'forecast', 'aria-label': label }, h('small', { class: 'fc-label' }, label));
      let lastRoute = -1;
      for (const g of fc) {
        if (lastRoute >= 0 && g.route !== lastRoute) chips.append(h('i', { class: 'sep' }));
        lastRoute = g.route;
        const leak = ENEMY[g.role as Role].leak;
        chips.append(h('span', { class: 'fc', title: foeName(m.era, g.role, m.rule, true) + (g.badges.length ? ' · ' + g.badges.map((x) => t('badge.' + x)).join(', ') : '') },
          h('span', { class: 'fc-art' }, roleChip(g.role as Role, m.era, 28, altBoss(m.rule)), g.badges.length ? badgeIcons(g.badges, 12) : null),
          h('b', null, '×' + g.n), leak > 1 ? h('em', null, '-' + leak) : null));
      }
      return chips;
    };
    if (plan) {
      const row = h('div', { class: 'row' });
      const go = btn(b.projectReady() ? t('line.project') : t('startWave'), 'primary big start-b' + (st.towers.length && !b.projectReady() ? ' go' : ''), () => this.startWave(), b.projectReady() ? 'flag' : 'play', { id: 'start-wave' });
      // which wave this sends, on a small medal (a crown when it is a boss wave)
      if (!b.projectReady()) go.append(h('small', { class: 'sw-n' + (this.bossWave(st.wave) ? ' boss' : ''), title: t('waveOf', { a: st.wave + 1, b: b.totalWaves }) }, String(st.wave + 1)));
      row.append(go);
      if (b.canUndo()) {
        const last = st.purchases[st.purchases.length - 1];
        const u = btn(t('undo'), 'ghost undo-b', () => this.undo(), 'undo', { title: t('undoLast', { what: t('undo.' + last.kind) }) + ' (U)' });
        if (last.cost) u.append(h('small', { class: 'refund' }, '+' + last.cost));
        row.append(u);
      }
      if (st.project >= 0 && !st.projectDue && st.wave === (m.projectAfter ?? -9) + 1 && m.projects) row.append(btn(projectName(m.projects[st.project].id), 'ghost', () => { b.undoProject(); this.showProject(); }, 'swap', { title: t('line.projectUndo') }));
      if (m.channels) row.append(btn(t('line.channel') + ' ' + (st.channel + 1), 'ghost', () => { b.setChannel(1 - st.channel); this.refresh(true); }, 'wave'));
      E.bl.append(strip(st.wave, t('line.forecast')), row);
    } else if (st.phase === 'wave') {
      if (early) {
        const bonus = b.earlyBonus();
        const eb = btn(t('callEarly'), 'primary early-b', () => this.callEarly(), 'early', { id: 'call-early', title: t('callEarly') + ' (E)' });
        if (bonus) eb.append(h('small', { class: 'bonus' }, icon('supplies', 13), t('line.earlyBonus', { n: bonus })));
        E.bl.append(strip(st.wave + 1, t('line.nextWave')), h('div', { class: 'row' }, eb));
      }
      if (st.blackout && st.reserve > 0) E.bl.append(btn(t('line.reserve'), 'primary', () => { if (b.useReserve()) this.say('line.reserveUsed'); this.refresh(true); }, 'flag'));
    }
  }
  private renderPanel() {
    const b = this.b, st = b.st, P = this.els.panel, v = this.view;
    const tw = b.tower(v.selected);
    clear(P);
    P.classList.toggle('hidden', !tw);
    const T = this.els.tag;
    T.classList.toggle('hidden', !tw);
    if (!tw) { this.tips.hide('upgrade'); this.tips.hide('sell'); return; }
    const flash = this.panelFlash && !this.app.save.settings.reduced;
    if (flash) { P.classList.remove('lvlup'); void P.offsetWidth; P.classList.add('lvlup'); }
    this.panelFlash = false;
    // sit on the side away from the tower
    this.panelSx = this.app.world.toScreen(tw.x, tw.y).x;
    const d = TOWER[tw.def];
    const plan = st.phase === 'plan';
    const title = tw.lvl >= 2 ? finalName(tw.def, tw.branch) : towerName(tw.def);
    // tier track: three diamonds on a line (I, II, III); the next one glows when it can be bought
    const nextCost = tw.lvl === 0 ? d.upCost : tw.lvl === 1 ? d.finalCost : 0;
    const pips = h('span', { class: 'lvl-pips tier-track', title: t('tw.level', { n: tw.lvl + 1 }) }, [0, 1, 2].map((i) => h('i', { class: (i <= tw.lvl ? 'on' : '') + (i === tw.lvl + 1 ? ' nx' + (st.supplies >= nextCost ? ' can' : '') : '') + (i === tw.lvl && flash ? ' got' : '') }, h('em', null, ['I', 'II', 'III'][i]))));
    P.classList.toggle('maxed', d.kind !== 'support' && tw.lvl >= 2);
    P.classList.toggle('br-a', tw.lvl >= 2 && tw.branch === 0); P.classList.toggle('br-b', tw.lvl >= 2 && tw.branch === 1);
    P.append(h('div', { class: 'panel-head' }, h('span', { class: 'panel-medal' + (flash ? ' burst' : '') }, spriteEl(towerSprite(tw.def, tw.lvl, tw.branch), 46, 42), tw.lvl >= 2 ? h('span', { class: 'medal-crown' }, icon('crown', 14)) : null),
      h('div', { class: 'panel-title' }, h('b', null, title),
        h('span', { class: 'panel-sub' }, towerRoles(tw.def).map((r) => roleTag(r, 11)), d.kind !== 'support' ? h('span', { class: 'lvl-line' }, pips, h('span', { class: 'lvl-txt' }, tw.lvl >= 2 ? t('lvl.max') : t('lvl.of', { a: tw.lvl + 1, b: 3 }))) : null),
        h('span', { class: 'panel-desc' }, tw.lvl >= 2 ? finalLine(tw.def, tw.branch) : towerLine(tw.def))),
      h('div', { class: 'panel-head-r' }, btn(null, 'round small', () => this.select(0), 'close', { 'aria-label': t('close') }))));
    // name tag over the tower on the map
    clear(T); T.append(h('span', null, title));
    if (d.kind !== 'support') T.append(h('span', { class: 'lvl-pips' }, [0, 1, 2].map((i) => h('i', { class: i <= tw.lvl ? 'on' : '' }))));
    requestAnimationFrame(() => this.placeTag());
    if (d.kind !== 'support') P.append(statLine(tw.def, tw.lvl, tw.branch));
    // the middle part scrolls on short screens; priority and Sell sit in a footer that always stays in view
    const acts = h('div', { class: 'panel-acts panel-body' }), pin = h('div', { class: 'panel-acts panel-pin' });
    if (d.kind !== 'support') {
      if (tw.lvl === 0) {
        const up = this.costBtn(t('upgrade'), d.upCost, 'up', () => { if (b.upgrade(tw.id)) { this.tips.hide('upgrade'); this.panelFlash = true; this.refresh(true); } else { this.deny(); this.shake(up); } });
        up.classList.add('upbig');
        up.querySelector('.cb-label')!.append(h('small', { class: 'up-to' }, t('tw.level', { n: 2 })));
        up.append(deltaChips(tw.def, 0, -1, 1, -1, 4));
        const said = plainFx(tw.def, 0, -1, 1, -1);
        if (said) up.append(h('span', { class: 'up-plain' }, said));
        acts.append(up, h('div', { class: 'panel-note' }, t('tw.thenPick')),
          h('div', { class: 'peeks' }, [0, 1].map((br) => h('div', { class: 'peek ' + (br ? 'fb' : 'fa') }, spriteEl(towerSprite(tw.def, 2, br), 30, 28), h('span', null, h('b', null, finalName(tw.def, br)), h('small', null, finalLine(tw.def, br)))))));
      }
      if (tw.lvl === 1) {
        acts.append(h('div', { class: 'panel-note' }, t('pickUpgrade')));
        // the two finals side by side: art on a branch-coloured halo, name, what it does, the stat changes and the price
        const pair = h('div', { class: 'finals' });
        for (const br of [0, 1]) pair.append(h('button', { class: 'btn final ' + (br ? 'fb' : 'fa') + (st.supplies < d.finalCost ? ' poor' : ''), type: 'button', onclick: (ev: Event) => { if (b.upgrade(tw.id, br)) { this.panelFlash = true; this.refresh(true); } else { this.deny(); this.shake(ev.currentTarget as Element); } } },
          h('span', { class: 'final-art' }, spriteEl(towerSprite(tw.def, 2, br), 44, 40)), h('span', { class: 'final-text' }, h('b', null, finalName(tw.def, br)), h('small', null, finalLine(tw.def, br)), deltaChips(tw.def, 1, -1, 2, br, 3)), h('span', { class: 'card-cost' }, icon('supplies', 12), String(d.finalCost))));
        acts.append(pair);
      }
      if (tw.lvl === 2 && plan) {
        const c = b.switchCost(tw);
        const sw = this.costBtn(t('switch') + ': ' + finalName(tw.def, 1 - tw.branch), c, 'swap', () => { if (b.switchBranch(tw.id)) this.refresh(true); else this.deny(); });
        sw.classList.add('switch-b');
        // say what a switch does: the other final upgrade replaces this one (the first switch in a battle costs nothing)
        sw.querySelector('.cb-label')!.append(h('small', { class: 'up-to' }, t('tw.switchSub')));
        acts.append(sw);
      }
      if (['shot', 'line', 'burst', 'beam', 'patrol'].includes(d.kind) && !d.base.pulse && d.base.uses === undefined) {
        pin.append(h('div', { class: 'seg prio', role: 'group', 'aria-label': t('target') }, PRIOS.map((p) => h('button', { class: 'seg-b' + (tw.prio === p ? ' on' : ''), type: 'button', title: t('prio.' + p), 'aria-pressed': String(tw.prio === p), onclick: () => { b.setPriority(tw.id, p); this.app.sfx('tap'); this.refresh(true); } }, icon(p, 16), h('span', null, t(p))))));
      }
    } else {
      acts.append(h('div', { class: 'panel-note' }, t('links', { a: tw.links.length, b: b.linkCap(tw) })));
      acts.append(btn(v.linkFor === tw.id ? t('line.pickTower') : t('link'), v.linkFor === tw.id ? 'primary' : 'ghost', () => { v.linkFor = v.linkFor === tw.id ? 0 : tw.id; this.refresh(true); }, 'link'));
      if (d.support === 'powerhub') acts.append(h('div', { class: 'seg' }, [0, 1].map((mode) => h('button', { class: 'seg-b' + (tw.mode === mode ? ' on' : ''), type: 'button', onclick: () => { b.setMode(tw.id, mode); this.refresh(true); } }, t(mode ? 'line.powerThree' : 'line.powerOne')))));
    }
    const row = h('div', { class: 'row panel-foot' });
    if (b.canMove(tw)) row.append(btn(st.freeMove > 0 || tw.moves > 0 ? t('moveFree') : t('move'), v.moving === tw.id ? 'primary' : 'ghost', () => { v.moving = v.moving === tw.id ? 0 : tw.id; if (v.moving) this.say('line.moveSpot'); this.refresh(true); }, 'move'));
    if (!tw.free) {
      const val = b.sellValue(tw), full = val >= tw.spent, mixed = !full && val > Math.floor(tw.spent * 0.75);
      const sell = btn(t('sell') + ' +' + val, 'ghost danger sell-b', () => { if (b.sell(tw.id)) { v.selected = 0; this.floatOn(this.els.sup, '+' + val, 'up'); this.refresh(true); } }, 'sell', { title: full ? t('line.sellFull') : mixed ? t('line.sellMixed') : '' });
      sell.append(h('small', { class: 'sell-note' + (full ? ' full' : '') }, full ? t('sell.full') : mixed ? t('sell.mixed') : t('sell.part')));
      row.append(sell);
    }
    pin.append(row);
    if (acts.childElementCount) P.append(acts);
    P.append(pin);
    acts.addEventListener('scroll', () => this.panelCue(), { passive: true });
    this.placePanel();
  }
  /** Measure after rendering: keep the panel between the top controls and whatever bar sits under it. */
  private placePanel() {
    const P = this.els.panel;
    if (P.classList.contains('hidden')) return;
    const ui = this.el.getBoundingClientRect(), E = this.els;
    // the panel may cover the forecast strip; it stops above the bottom-left buttons
    const blRow = E.bl.querySelector(':scope > .row, :scope > .btn') as HTMLElement | null;
    const rail = this.railRect(), bl = blRow ? blRow.getBoundingClientRect() : null;
    const tops = [E.tl.getBoundingClientRect(), (this.el.querySelector('.hud-tr') as HTMLElement).getBoundingClientRect()];
    const top = Math.max(...tops.map((r) => r.bottom - ui.top)) + 6;
    const sideRail = !this.railBottom() && rail.width > 0;
    P.style.width = '';
    let w = P.offsetWidth;
    const pad = 8, sx = this.panelSx;
    // phones with a notch: keep clear of the safe-area insets, measured from where the corner controls sit
    const padL = Math.max(pad, tops[0].left - ui.left), padR = Math.max(pad, ui.right - tops[1].right);
    // pick the side that keeps the selected tower (about 40 px each way) in view
    const xr = sideRail ? rail.left - ui.left - pad - w : ui.width - padR - w;
    const gapL = sx - 40 - (padL + w), gapR = xr - (sx + 40);
    const left = gapR < 0 && gapL >= 0;
    P.classList.toggle('left', left);
    let x0 = left ? padL : xr;
    // short screens: when the panel only clips the edge of the bottom-left buttons, narrow it rather than lifting it above them
    if (!left && bl && bl.width) {
      const ov = bl.right - ui.left + 6 - x0;
      if (ov > 0 && ov < 70 && w - ov >= 220) { w -= ov; x0 += ov; P.style.width = Math.round(w) + 'px'; }
    }
    const x1 = x0 + w;
    let bottom = ui.height - pad;
    for (const r of [rail, bl]) if (r && r.width && r.left - ui.left < x1 && r.right - ui.left > x0 && r.top - ui.top > top + 60) bottom = Math.min(bottom, r.top - ui.top - 6);
    // the smallest frames: too little room above the bottom-left buttons for the panel's header, choices and Sell
    // row, so it covers them while it is open (they are back as soon as it closes)
    if (bottom - top < 150 && !this.railBottom()) bottom = ui.height - pad;
    P.style.left = Math.round(x0) + 'px'; P.style.right = 'auto'; P.style.top = 'auto';
    P.style.bottom = Math.round(ui.height - bottom) + 'px';
    P.style.maxHeight = Math.round(bottom - top) + 'px';
    this.panelCue();
  }
  /** A soft fade at the bottom of the scrolling part when more options sit below. */
  private panelCue() {
    const body = this.els.panel.querySelector('.panel-body') as HTMLElement | null;
    if (!body) return;
    // re-measured as the panel settles (fonts, sprites and the card pop-in change its height), so a stale fade never covers the cost tabs
    const upd = () => body.classList.toggle('more', body.scrollHeight - body.scrollTop - body.clientHeight > 4);
    upd(); requestAnimationFrame(upd); setTimeout(upd, 450);
  }
  private costBtn(label: string, cost: number, ic: string, fn: () => void): HTMLElement {
    return h('button', { class: 'btn primary wide' + (this.b.st.supplies < cost ? ' poor' : ''), type: 'button', onclick: fn }, icon(ic, 18), h('span', { class: 'cb-label' }, label), h('span', { class: 'card-cost' }, cost ? icon('supplies', 12) : null, cost ? String(cost) : t('free')));
  }
  private deny() { this.app.sfx('invalid'); this.say('line.invalid'); }

  // ── one-time tips ──────────────────────────────────────────────────────────
  private checkTips() {
    const cur = this.tips.cur;
    // the speed and enemy tips are about the running wave: they leave with it
    if (cur && !cur.block && (cur.id === 'speed' || cur.id === 'enemy') && this.b.st.phase !== 'wave') this.tips.hide();
    if (this.done || this.paused || this.tips.cur) return;
    // one popup at a time: tips wait while a new-enemy card is up
    if (!this.els.role.classList.contains('hidden')) return;
    const b = this.b, st = b.st, m = b.map, E = this.els, lesson = m.lesson && st.cfg.mode === 'story';
    const show = (spec: TipSpec) => this.tips.show(spec);
    if (st.phase === 'plan' && !this.els.over.classList.contains('hidden')) return;
    if (st.phase === 'plan') {
      if (!lesson && st.towers.length === 0) show({ id: 'build', anchor: () => E.rail.querySelector('.card:not(.poor)') || E.rail.firstElementChild });
      else if (!lesson && st.wave === 0 && st.towers.length > 0 && !this.view.selected) show({ id: 'start', anchor: () => document.getElementById('start-wave') });
      else if (!lesson && st.wave >= 2 && Object.keys(st.dmg || {}).length) show({ id: 'meter', anchor: () => E.meterB });
      if (!lesson && this.view.selected) {
        const tw = b.tower(this.view.selected);
        if (tw && tw.lvl === 0 && TOWER[tw.def].kind !== 'support') show({ id: 'upgrade', anchor: () => E.panel.querySelector('.upbig') });
        else if (tw && st.wave >= 1) show({ id: 'sell', anchor: () => E.panel.querySelector('.sell-b') });
      }
      if (!lesson && !this.view.selected && st.wave >= 1 && st.towers.length) show({ id: 'hold', anchor: () => E.rail.querySelector('.card') });
    } else if (st.phase === 'wave') {
      if (b.canCallEarly()) {
        // one of the two tips that pause the battle until "Got it"
        if (this.tips.show({ id: 'early', block: true, anchor: () => document.getElementById('call-early') }, () => { this.held = false; })) this.held = true;
      } else if (st.waveT > 1.5) {
        if (!show({ id: 'speed', anchor: () => E.speed }) && st.waveT > 6 && !lesson) {
          // point at an enemy on the road: a hidden marker stands where it is
          const foe = st.enemies.find((x) => x.hp > 0);
          if (foe) {
            const p = this.app.world.toScreen(foe.x, foe.y - 30);
            let mk = this.el.querySelector('.foe-mark') as HTMLElement | null;
            if (!mk) { mk = h('i', { class: 'foe-mark', style: 'position:absolute;width:2px;height:2px;pointer-events:none' }); this.el.append(mk); }
            mk.style.left = Math.round(p.x) + 'px'; mk.style.top = Math.round(p.y) + 'px';
            show({ id: 'enemy', anchor: () => mk, ttl: 6000 });
          }
        }
      }
    }
  }

  // ── overlays ───────────────────────────────────────────────────────────────
  private openOver(cls: string, ...kids: (Node | null)[]): HTMLElement {
    const O = this.els.over;
    clear(O); O.className = 'overlay ' + cls;
    const box = h('div', { class: 'sheet', role: 'dialog' }, ...kids);
    O.append(box);
    this.els.hint.classList.add('hidden'); this.sig.hint = '';
    return box;
  }
  private closeOver() { this.els.over.className = 'overlay hidden'; clear(this.els.over); this.view.previewProject = -1; this.tips.hide('projects'); }
  private showProject() {
    const b = this.b, m = b.map;
    if (!m.projects) return;
    this.view.selected = 0;
    this.refresh(true);
    const cards = m.projects.map((p, i) => {
      const c = h('button', { class: 'proj', type: 'button' }, h('b', null, projectName(p.id)), h('span', null, projectLine(p.id)), h('em', null, t('choose')));
      const show = () => { this.view.previewProject = i; cards.forEach((x, k) => x.classList.toggle('on', k === i)); };
      c.addEventListener('pointerenter', show); c.addEventListener('pointerdown', show); c.addEventListener('focus', show);
      c.addEventListener('click', () => { b.chooseProject(i); this.closeOver(); this.say('line.projectUndo'); this.refresh(true); });
      return c;
    });
    this.openOver('low', h('div', { class: 'sheet-title' }, t('line.project'), h('small', null, t('line.holdPreview'))), h('div', { class: 'proj-row' }, cards));
    this.view.previewProject = 0; cards[0].classList.add('on');
    // the second tip that waits for "Got it" (planning time, so nothing is running anyway)
    requestAnimationFrame(() => this.tips.show({ id: 'projects', block: true, side: 't', anchor: () => this.els.over.querySelector('.sheet') }));
  }
  private showPause() {
    const b = this.b, s = this.app.save.settings;
    const soundOn = (s.musicOn !== false || s.sfxOn !== false) && !s.mute; // the Music and Sounds switches together
    const exit = () => { this.app.stash(); this.leave(); };
    this.tips.hide();
    const st = b.st, chip = (ic: string, label: string, value: string, cls = '') => h('span', { class: 'ps-chip' + cls }, icon(ic, 18), h('span', null, h('small', null, label), h('b', null, value)));
    this.openOver('center pause', h('div', { class: 'sheet-title' }, t('paused'), h('small', null, mapName(b.map.id))),
      // where the battle stands: the wave, the gate and the supplies
      h('div', { class: 'pause-stats' }, chip('wave', t('wave'), Math.min(st.wave + 1, b.totalWaves) + ' / ' + b.totalWaves),
        chip('gate', t('cap.gate'), st.health + ' / ' + st.healthMax, st.health <= st.healthMax * 0.25 ? ' bad' : ''), chip('supplies', t('cap.supplies'), String(st.supplies))),
      h('div', { class: 'col' },
        btn(t('resume'), 'primary big', () => this.pause(false), 'play'),
        b.snapshot && b.st.phase === 'wave' ? btn(t('retryWave'), 'ghost', () => { b.retryWave(); this.paused = false; this.closeOver(); this.refresh(true); }, 'retry') : null,
        b.midSnapshot ? btn(t('restartFromBuild'), 'ghost', () => { b.restartFromProject(); this.paused = false; this.closeOver(); this.refresh(true); }, 'swap') : null,
        btn(t('restart'), 'ghost', () => this.restart(), 'retry'),
        btn(t('backToValley'), 'ghost', exit, 'valley'),
        h('div', { class: 'row two' },
          btn(t('set.sound') + ': ' + t(soundOn ? 'set.on' : 'set.off'), 'ghost', () => { const on = !soundOn; s.musicOn = on; s.sfxOn = on; s.mute = false; this.app.applySettings(); this.app.persist(); this.showPause(); }, 'sound'),
          btn(t('set.contrast') + ': ' + t(s.contrast ? 'set.on' : 'set.off'), 'ghost', () => { s.contrast = !s.contrast; this.view.contrast = s.contrast; this.showPause(); }, 'eye')),
        b.st.cfg.mode !== 'preview' ? h('small', { class: 'muted center' }, t('line.saved')) : null));
  }
  private restart() { const cfg = { ...this.b.st.cfg, seed: (this.b.st.cfg.seed * 31 + 7) | 0 }; this.app.save.battle = null; this.app.startBattle(cfg); }
  private leave() {
    const mode = this.b.st.cfg.mode;
    this.app.home(mode === 'test' || mode === 'weekly' || mode === 'run' ? 'challenges' : mode === 'preview' ? 'towers' : undefined);
  }
  private outcome(won: boolean): Outcome {
    const st = this.b.st;
    return { map: st.cfg.mapId, mode: st.cfg.mode, won, health: st.health, healthMax: st.healthMax, project: st.project, supplies: st.supplies, stats: st.stats, testTower: st.cfg.testTower, challengeId: st.cfg.challengeId,
      key: [st.cfg.mapId, st.cfg.mode, st.cfg.seed, st.cfg.leg ?? 0].join(':'), wavesDone: won ? this.b.totalWaves : st.open && st.open.length ? st.open[0].w : st.wave };
  }
  /** MVP card and damage bars from the meter (health actually removed, sold towers included). */
  private damageReport(): HTMLElement | null {
    const st = this.b.st;
    const list = Object.entries(st.dmg || {}).filter(([, e]) => e.dmg >= 1).sort((a, b) => b[1].dmg - a[1].dmg);
    if (!list.length) return null;
    const total = list.reduce((a, [, e]) => a + e.dmg, 0), top = list[0][1].dmg;
    const [k0, e0] = list[0];
    const tw0 = this.b.tower(parseInt(k0, 10));
    const mvp = h('div', { class: 'mvp' },
      h('div', { class: 'mvp-art' }, k0 === 'hazard' ? icon('flag', 40) : spriteEl(tw0 ? towerSprite(tw0.def, tw0.lvl, tw0.branch) : e0.def, 64, 58), icon('crown', 22)),
      h('div', null, h('small', { class: 'label' }, t('res.mvp')), h('b', null, this.meterName(k0, e0.def)),
        h('span', null, Math.round(e0.dmg) + ' ' + t('meter').toLowerCase() + (e0.kills ? ' · ' + t('meter.kills', { n: e0.kills }) : '')),
        h('small', { class: 'muted' }, t('res.share', { n: Math.round((100 * e0.dmg) / total) }))));
    const bars = h('div', { class: 'dbars' }, h('small', { class: 'label' }, t('res.damage')), list.slice(0, 6).map(([k, e], i) => {
      const tw = this.b.tower(parseInt(k, 10));
      return h('div', { class: 'dbar', style: `--w:${Math.max(3, Math.round((e.dmg / top) * 100))}%;--i:${i}` },
        k === 'hazard' ? icon('flag', 18) : spriteEl(tw ? towerSprite(tw.def, tw.lvl, tw.branch) : e.def, 24, 22),
        h('span', { class: 'dbar-name' }, this.meterName(k, e.def)), h('span', { class: 'dbar-bar' }, h('i')), h('b', { class: 'num' }, String(Math.round(e.dmg))));
    }));
    return h('div', { class: 'dmg-report' }, mvp, bars);
  }
  private finish(won: boolean) {
    if (this.done) return;
    this.done = true;
    this.tips.hide(); this.held = false;
    const app = this.app, save = app.save, b = this.b, st = b.st, cfg = st.cfg, era = MAP_ERA[cfg.mapId];
    this.view.selected = 0; this.view.placing = '';
    this.refresh(true);
    if (!won) { app.sfx('lose'); this.showLoss(); return; }
    save.battle = null;
    const o = this.outcome(true);
    const harvest0 = save.valley.harvest;
    const rewards: Reward[] = cfg.mode === 'run' ? advanceRun(save, o, liveRandom) : applyOutcome(save, o);
    const harvestGot = save.valley.harvest - harvest0, harvestFirst = !!lastHarvest()?.first;
    if (cfg.mode === 'story' && b.map.lesson) save.seen.lesson = true;
    app.persist();
    app.sfx('win');
    const rec = save.maps[cfg.mapId];
    const list = h('div', { class: 'rewards' });
    const add = (ic: string, label: string, value: string, art?: HTMLElement, cls = '') => list.append(h('div', { class: 'reward' + cls }, art || icon(ic, 22), h('span', null, h('small', null, label), h('b', null, value))));
    let chests = 0;
    if (harvestGot > 0) add('', t('res.harvest'), '+' + harvestGot + (harvestFirst ? '  · ' + t('res.harvestFirst') : ''), harvestIcon(24), ' reward-harvest');
    for (const r of rewards) {
      if (r.kind === 'building') add('valley', t('res.newBuilding'), MAP_BUILDING[r.map] || mapName(r.map));
      else if (r.kind === 'tower') add('towers', t('res.newTower'), towerName(r.tower), spriteEl(r.tower, 40, 36), ' reward-big');
      else if (r.kind === 'map') add('flag', t('res.newDistrict'), mapName(r.map));
      else if (r.kind === 'era') add('timeline', t('res.newDistrict'), ERAS[r.era].year + ' · ' + mapName(ERAS[r.era].maps[0]), undefined, ' reward-big');
      else if (r.kind === 'badge') add('star', t('res.badge'), ERA_LANDMARK[r.era][0]);
      else if (r.kind === 'banner') add('flag', t('res.banner'), towerName(r.tower));
      else if (r.kind === 'mastery') add('challenges', t('res.mastered'), towerName(r.tower));
      else if (r.kind === 'bothPlans') add('swap', t('res.bothPlans'), mapName(r.map));
      else if (r.kind === 'replay') add('wave', t('ch.replayTrack'), t('res.replayCount', { a: r.n }));
      else if (r.kind === 'run') add('challenges', t('run'), r.record ? t('res.record') : t('cl.solved'));
      else if (r.kind === 'stamp') add('check', t('res.stamp'), t('weekly'));
      else if (r.kind === 'starGoal') add('star', t('stars'), r.n + ' / 15');
      else if (r.kind === 'chest') chests++;
    }
    if (chests) add('chests', chests > 1 ? t('res.chests', { n: chests }) : t('res.chest'), t('line.chestFound'), undefined, ' reward-big');
    const next = nextStoryMap(save);
    // the clear next action comes first and is the only primary button
    const acts = h('div', { class: 'row wrap res-acts' });
    const run = save.run;
    let boons: HTMLElement | null = null;
    if (cfg.mode === 'run' && run && run.leg < 3) {
      const row = h('div', { class: 'proj-row' });
      for (const boon of run.offer) row.append(h('button', { class: 'proj boon', type: 'button', onclick: () => { run.boons.push(boon); run.offer = []; app.persist(); app.startBattle({ mapId: run.maps[run.leg], mode: 'run', seed: (Date.now() & 0xfffff) | 1, roster: [...ERAS[run.era].towers, ERAS[run.era].support], boons: [boon], noProject: run.maps[run.leg] === 'river_camp', leg: run.leg }); } }, h('b', null, t('boon.' + boon)), h('span', null, t('boon.' + boon + '.d'))));
      boons = h('div', { class: 'col boons' }, h('div', { class: 'sheet-title small' }, t('cl.boon')), row);
    } else {
      const story = cfg.mode === 'story' || cfg.mode === 'replay';
      const goNext = story && next && next !== cfg.mapId ? () => app.startBattle(withPerks(save, { mapId: next, mode: 'story', seed: (Date.now() & 0xfffff) | 1, roster: rosterFor(save, next) })) : null;
      if (chests) acts.append(btn(t('openChest'), 'primary big hero', () => app.home('chests:' + era + ':open'), 'chests'));
      if (goNext) acts.append(btn(t('nextMap') + ': ' + mapName(next), chests ? 'ghost' : 'primary big hero', goNext, 'play'));
      // with nothing new to open or play, going back is the clear next step and gets the primary style
      acts.append(btn(story ? t('backToValley') : t('back'), chests || goNext ? 'ghost' : 'primary big', () => this.leave(), 'valley'));
    }
    const story = cfg.mode === 'story' || cfg.mode === 'replay';
    const starRow = story
      ? h('div', { class: 'star-row' }, [t('res.starWin'), t('res.starFull'), t('star.' + b.map.challenge.type, { n: b.map.challenge.n || 0 }).replace(/\.$/, '')].map((label, i) => h('div', { class: 'star-cell' + (rec && rec.stars[i] ? ' on' : ''), style: `--i:${i}` }, icon('star', 34), h('small', null, label))))
      : null;
    const badge = rewards.find((r) => r.kind === 'badge');
    const finish = badge ? h('div', { class: 'col' }, h('div', { class: 'sheet-title small' }, t('res.landmark')), h('div', { class: 'seg' }, [1, 2].map((i) => h('button', { class: 'seg-b' + ((save.landmark[era] || 0) === i - 1 ? ' on' : ''), type: 'button', onclick: (e: Event) => { save.landmark[era] = i - 1; app.persist(); (e.currentTarget as HTMLElement).parentElement!.querySelectorAll('.seg-b').forEach((x, k) => x.classList.toggle('on', k === i - 1)); } }, ERA_LANDMARK[era][i])))) : null;
    const flawless = st.health >= st.healthMax ? h('div', { class: 'ribbon' }, icon('check', 16), t('res.flawless')) : null;
    const report = this.damageReport();
    setTimeout(() => {
      this.openOver('center win', h('div', { class: 'sheet-title' }, t('youWon'), h('small', null, mapName(cfg.mapId) + (cfg.mode === 'run' ? ' · ' + t('cl.runLeg', { a: (cfg.leg || 0) + 1 }) : ''))),
        starRow, flawless, h('div', { class: 'res-grid' + (report ? '' : ' one') }, h('div', { class: 'col' }, list, finish), report), boons, boons ? null : acts);
      // a short burst of confetti in the age's colours behind the sheet, and slow light rays (fixed count, CSS only)
      if (!save.settings.reduced) {
        const cols = ['var(--gold)', 'var(--acc)', 'var(--red)', 'var(--cta-1)', 'var(--green)', '#fff'];
        const conf = h('div', { class: 'confetti', 'aria-hidden': 'true' });
        for (let i = 0; i < 18; i++) conf.append(h('i', { style: `--x:${((i * 37) % 100) - 50};--d:${(i % 6) * 0.07}s;--r:${(i * 53) % 360}deg;--c:${cols[i % cols.length]};--s:${0.8 + ((i * 7) % 5) * 0.12}` }));
        this.els.over.prepend(h('div', { class: 'win-rays', 'aria-hidden': 'true' }), conf);
      }
      const lit = rec ? rec.stars.filter(Boolean).length : 0;
      for (let i = 0; i < lit; i++) setTimeout(() => app.sfx('star', { pitch: i }), 380 + i * 260);
      if (rewards.some((r) => r.kind === 'tower' || r.kind === 'era')) setTimeout(() => app.sfx('unlock'), 1100);
    }, 700);
  }
  private showLoss() {
    const b = this.b, st = b.st;
    // leaks are booked on each enemy's own wave: count every wave still on the road
    const from = st.open && st.open.length ? st.open[0].w : st.wave;
    const by: Record<string, number> = {};
    for (const l of st.stats.leaks) if (l.wave >= from) by[l.role] = (by[l.role] || 0) + 1;
    const worst = Object.entries(by).sort((a, c) => c[1] * ENEMY[c[0] as Role].leak - a[1] * ENEMY[a[0] as Role].leak)[0];
    const line = worst ? (worst[1] === 1 ? t('line.lossOne', { who: foeName(b.map.era, worst[0], b.map.rule), w: from + 1 }) : t('line.loss', { n: worst[1], who: foeName(b.map.era, worst[0], b.map.rule, true), w: from + 1 })) : '';
    // Harvest earned so far is kept (no stars); a retry that then wins only pays the difference
    const save = this.app.save, harvest0 = save.valley.harvest, lost = this.outcome(false);
    if (lost.mode === 'run') advanceRun(save, lost, liveRandom); else applyOutcome(save, lost);
    this.app.persist();
    const kept = save.valley.harvest - harvest0;
    const again = () => { this.done = false; this.paused = false; this.closeOver(); this.refresh(true); };
    // how far it got, what it cost the enemy, and one concrete hint for the next try
    const chip = (ic: string | HTMLElement, label: string, value: string) => h('span', { class: 'ps-chip' }, typeof ic === 'string' ? icon(ic, 18) : ic, h('span', null, h('small', null, label), h('b', null, value)));
    const stats = h('div', { class: 'pause-stats loss-stats' }, chip('wave', t('res.reached'), Math.min(from + 1, b.totalWaves) + ' / ' + b.totalWaves),
      chip('skull', t('res.defeated'), String(st.stats.kills)), kept > 0 ? chip(harvestIcon(18), t('res.harvestKept'), '+' + kept) : chip('towers', t('res.built'), String(st.towers.length)));
    const hint = worst && ROLE_TEXT[worst[0]] ? ROLE_TEXT[worst[0]][2] : t('res.lossHint');
    // one clear primary: retry the wave when it can, otherwise play the map again
    const retry = !!b.snapshot;
    setTimeout(() => this.openOver('center lose', h('div', { class: 'sheet-title' }, t('res.lost'), line ? h('small', null, line) : null),
      h('div', { class: 'loss-top' }, worst ? h('div', { class: 'loss-who' }, roleChip(worst[0] as Role, b.map.era, 54, altBoss(b.map.rule))) : null,
        h('p', { class: 'loss-tip' }, icon('info', 16), h('span', null, hint))),
      stats,
      h('div', { class: 'col loss-acts' },
        retry ? btn(t('retryWave'), 'primary big hero', () => { b.retryWave(); again(); }, 'retry') : null,
        h('div', { class: 'row two' },
          b.midSnapshot ? btn(t('restartFromBuild'), 'ghost', () => { b.restartFromProject(); again(); }, 'swap') : null,
          btn(t('restart'), retry ? 'ghost' : 'primary big hero', () => this.restart(), 'retry'),
          btn(t('backToValley'), 'ghost', () => { this.app.save.battle = null; this.app.persist(); this.leave(); }, 'valley')))), 600);
  }
}
export const makeBattle = (app: App, b: Battle) => new BattleScreen(app, b);
export { cleared };
