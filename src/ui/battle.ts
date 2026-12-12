// Battle screen: HUD, tower cards, selection panel, building projects, pause and results.
import type { Priority, Role } from '../types';
import type { App, Screen } from '../app';
import { ENEMY, ERAS, MAP_ERA } from '../data/eras';
import { TOWER } from '../data/towers';
import { Outcome, Reward, advanceRun, applyOutcome, cleared, liveRandom, nextStoryMap, rosterFor } from '../meta/save';
import { BattleView } from '../render/world';
import { spriteEl, towerSprite } from '../render/assets';
import { Battle, DT, Tower } from '../sim/battle';
import { ERA_LANDMARK, MAP_BUILDING, finalLine, finalName, mapName, projectLine, projectName, roleName, t, towerLine, towerName } from '../strings';
import { btn, clear, h, icon, roleChip, stars } from './dom';

const RULE_TEXT: Record<string, string> = { channels: 'rule.channels', crossing: 'rule.crossing', crossing1: 'rule.crossing', formation: 'rule.formation', tide: 'rule.tide', fleet: 'rule.tide', rail: 'rule.rail', platforms: 'rule.platforms', marks: 'rule.marks', power: 'rule.power', blackout: 'rule.blackout', outage: 'rule.blackout', ram: 'rule.ram', crawler: 'rule.crawler', escort: 'rule.converge' };
const PRIOS: Priority[] = ['first', 'strong', 'crowd'];

export class BattleScreen implements Screen {
  el: HTMLElement;
  b: Battle;
  view: BattleView;
  paused = false;
  speed = 1;
  private acc = 0;
  private done = false;
  private drag: { def: string; x: number; y: number; moved: boolean; id: number } | null = null;
  private els: Record<string, HTMLElement> = {};
  private sig = '';
  private down: { x: number; y: number } | null = null;
  private off: (() => void)[] = [];

  constructor(public app: App, b: Battle) {
    this.b = b;
    const era = b.map.era;
    this.speed = app.save.settings.fast ? 2 : 1;
    this.view = { battle: b, selected: 0, placing: '', hoverSite: '', linkFor: 0, moving: 0, previewProject: -1, alpha: 1, trim: app.trim(era), crew: app.crew(era), contrast: app.save.settings.contrast, reduced: app.save.settings.reduced, prev: new Map(), hint: '' };
    const E = this.els;
    this.el = h('div', { class: 'battle' },
      (E.tl = h('div', { class: 'hud hud-tl' })),
      h('div', { class: 'hud hud-tr' },
        (E.sup = h('div', { class: 'pill pill-num', title: t('supplies') }, icon('supplies', 22), (E.supN = h('b', null, '0')))),
        (E.gate = h('div', { class: 'pill pill-num', title: t('gateHealth') }, icon('gate', 22), (E.gateN = h('b', null, '0')))),
        (E.speed = btn('1×', 'round', () => this.setSpeed(this.speed === 1 ? 2 : 1), undefined, { 'aria-label': 'Speed' })),
        btn(null, 'round', () => this.pause(true), 'pause', { 'aria-label': t('pause') })),
      (E.hint = h('div', { class: 'hint' })),
      (E.rail = h('div', { class: 'rail' })),
      (E.bl = h('div', { class: 'hud hud-bl' })),
      (E.panel = h('div', { class: 'panel hidden' })),
      (E.over = h('div', { class: 'overlay hidden' })));
    const cv = app.world.canvas;
    const on = <K extends keyof HTMLElementEventMap>(target: EventTarget, type: K, fn: (e: HTMLElementEventMap[K]) => void) => { target.addEventListener(type, fn as EventListener); this.off.push(() => target.removeEventListener(type, fn as EventListener)); };
    on(cv, 'pointerdown', (e) => { this.down = { x: e.clientX, y: e.clientY }; });
    on(cv, 'pointermove', (e) => { if (this.view.placing || this.view.moving) this.hover(e.clientX, e.clientY); });
    on(cv, 'pointerup', (e) => { if (this.down && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) < 14) this.tap(e.clientX, e.clientY); this.down = null; });
    on(window, 'keydown', (e) => this.key(e as KeyboardEvent));
    // card drags are tracked on the window so a rebuilt card rail cannot drop the gesture
    on(window, 'pointermove', (e) => {
      const g = this.drag; if (!g || g.id !== (e as PointerEvent).pointerId) return;
      const pe = e as PointerEvent, v = this.view;
      if (!g.moved && Math.hypot(pe.clientX - g.x, pe.clientY - g.y) > 12) {
        if (this.b.st.supplies < TOWER[g.def].cost) { this.drag = null; this.deny(); return; }
        g.moved = true; v.placing = g.def; v.selected = 0; this.refresh(true);
      }
      if (g.moved) this.hover(pe.clientX, pe.clientY);
    });
    on(window, 'pointerup', (e) => {
      const g = this.drag; if (!g || g.id !== (e as PointerEvent).pointerId) return;
      this.drag = null;
      const pe = e as PointerEvent;
      if (!g.moved) { this.pick(g.def); return; }
      const s = this.siteAt(pe.clientX, pe.clientY, 70);
      if (s) this.build(g.def, s); else this.cancel();
    });
    on(window, 'pointercancel', () => { if (this.drag) { this.drag = null; this.cancel(); } });
    if (b.map.lesson && b.st.towers.length === 0 && b.st.wave === 0) this.view.placing = 'sling';
    this.refresh(true);
    if (b.st.phase === 'wave') this.pause(true);
  }
  destroy() { this.off.forEach((f) => f()); this.app.world.shake = 0; }
  resize() {
    const r = this.els.rail.getBoundingClientRect(), ui = this.el.getBoundingClientRect();
    const bottom = r.width > r.height * 1.5;
    this.app.world.setView(this.b.map.era, this.b.map.cam, this.b.map, bottom ? { l: 6, t: 44, r: 6, b: ui.bottom - r.top + 4 } : { l: 6, t: 44, r: ui.right - r.left + 4, b: 6 });
  }

  // ── frame loop ─────────────────────────────────────────────────────────────
  frame(now: number, dt: number) {
    const b = this.b, st = b.st;
    if (!this.paused && st.phase === 'wave') {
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
        if (e.type === 'wave_clear') { if (e.a) this.app.world.floatText(b.map.gate.x - 40, b.map.gate.y, '+' + e.a); this.view.selected = 0; this.app.stash(); }
        if (e.type === 'win' || e.type === 'lose') this.finish(e.type === 'win');
        if (e.type === 'retry') this.app.world.setView(b.map.era, b.map.cam, b.map, this.app.world.pad);
      }
      this.app.simEvents(b.events, now);
      b.events.length = 0;
    }
    this.app.world.drawBattle(this.view, now, dt);
    this.refresh(false);
  }
  setSpeed(s: number) { this.speed = s; this.app.save.settings.fast = s === 2; this.app.sfx('tap'); this.refresh(true); }
  pause(on: boolean) {
    if (this.done) return;
    this.paused = on;
    if (on) this.showPause(); else this.closeOver();
  }
  private key(e: KeyboardEvent) {
    if (this.done) return;
    if (e.key === ' ') { e.preventDefault(); if (this.b.st.phase === 'plan') this.startWave(); else this.pause(!this.paused); }
    else if (e.key === 'Escape') { if (this.view.placing || this.view.selected || this.view.linkFor || this.view.moving) this.cancel(); else this.pause(!this.paused); }
    else if (e.key === 'u' || e.key === 'z') this.undo();
    else if (e.key === 'f') this.setSpeed(this.speed === 1 ? 2 : 1);
    else if (/^[1-5]$/.test(e.key)) { const id = this.cards()[parseInt(e.key, 10) - 1]; if (id) this.pick(id); }
  }

  // ── map input ──────────────────────────────────────────────────────────────
  private siteAt(cx: number, cy: number, r = 48): string {
    const p = this.app.world.toWorld(cx, cy);
    let best = '', bd = r;
    for (const id of this.b.st.sitesOpen) { const s = this.b.site(id)!; const d = Math.hypot(s.x - p.x, (s.y - p.y) * 1.3); if (d < bd && !this.b.towerAt(id)) { bd = d; best = id; } }
    return best;
  }
  private towerAt(cx: number, cy: number): Tower | null {
    const p = this.app.world.toWorld(cx, cy);
    let best: Tower | null = null, bd = 1e9;
    for (const tw of this.b.st.towers) { const dx = Math.abs(tw.x - p.x), dy = p.y - tw.y; if (dx < 52 && dy > -112 && dy < 30) { const d = dx + Math.abs(dy + 40) * 0.5; if (d < bd) { bd = d; best = tw; } } }
    return best;
  }
  private hover(cx: number, cy: number) { this.view.hoverSite = this.siteAt(cx, cy, 70); }
  private tap(cx: number, cy: number) {
    if (this.done || this.paused) return;
    const b = this.b, v = this.view;
    if (v.placing) { const s = this.siteAt(cx, cy); if (s) this.build(v.placing, s); else if (!b.map.lesson || b.st.towers.length) { const tw = this.towerAt(cx, cy); this.cancel(); if (tw) this.select(tw.id); } else this.say('line.pickSpot'); return; }
    if (v.moving) { const s = this.siteAt(cx, cy); if (s && b.move(v.moving, s)) { v.moving = 0; v.hoverSite = ''; this.refresh(true); } else this.cancel(); return; }
    const tw = this.towerAt(cx, cy);
    if (v.linkFor) { if (tw && tw.id !== v.linkFor && b.toggleLink(v.linkFor, tw.id)) { this.refresh(true); } else { v.linkFor = 0; this.refresh(true); } return; }
    if (tw) this.select(tw.id === v.selected ? 0 : tw.id); else this.select(0);
  }
  private cancel() { const v = this.view; v.placing = ''; v.hoverSite = ''; v.linkFor = 0; v.moving = 0; v.selected = 0; this.refresh(true); }
  private say(id: string, vars?: Record<string, string | number>) { this.app.toast(t(id, vars)); }
  private select(id: number) { this.view.selected = id; this.view.linkFor = 0; this.view.moving = 0; if (id) this.app.sfx('tap'); this.refresh(true); }
  private pick(def: string) {
    if (this.b.st.supplies < TOWER[def].cost) { this.app.sfx('invalid'); this.say('line.invalid'); return; }
    this.view.selected = 0; this.view.linkFor = 0; this.view.moving = 0;
    this.view.placing = this.view.placing === def ? '' : def; this.view.hoverSite = '';
    this.app.sfx('tap'); this.refresh(true);
  }
  private build(def: string, site: string) {
    const r = this.b.canPlace(def, site);
    if (r !== 'ok') { this.app.sfx('invalid'); this.say(r === 'cost' ? 'line.invalid' : 'line.siteTaken'); return; }
    this.b.place(def, site);
    this.app.buzz();
    this.view.placing = ''; this.view.hoverSite = '';
    this.refresh(true);
  }
  private undo() { if (this.b.undo()) { this.view.selected = 0; this.refresh(true); } }
  private startWave() {
    const b = this.b;
    if (b.st.phase !== 'plan' || this.done) return;
    if (b.projectReady()) { this.showProject(); return; }
    this.cancel();
    if (b.startWave()) { this.acc = 0; this.app.stash(); this.refresh(true); }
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
    if (st.wave === 0 && m.rule && RULE_TEXT[m.rule]) return t(RULE_TEXT[m.rule]);
    if (st.wave === 0 && m.lesson) return t('line.newWave');
    if (st.wave === b.totalWaves - 1) return t('line.lastWave');
    if (st.cfg.mode === 'preview') return t('tw.previewNote');
    return '';
  }
  /** Rebuild HUD parts whose inputs changed. Cheap enough to call every frame. */
  refresh(force: boolean) {
    const b = this.b, st = b.st, v = this.view, E = this.els;
    const sel = b.tower(v.selected);
    const sig = [st.phase, st.wave, st.supplies, st.health, st.towers.length, v.selected, v.placing, v.linkFor, v.moving, st.purchases.length, st.project, st.projectDue, this.speed, st.channel, st.reserve, st.blackout, sel ? sel.lvl + ':' + sel.branch + ':' + sel.prio + ':' + sel.links.length + ':' + sel.mode : '', st.freeMove].join('|');
    if (!force && sig === this.sig) return;
    this.sig = sig;
    E.supN.textContent = String(st.supplies);
    E.gateN.textContent = String(st.health);
    E.gate.classList.toggle('low', st.health <= 5);
    E.speed.firstElementChild!.textContent = this.speed + '×';
    E.speed.classList.toggle('on', this.speed === 2);
    const m = b.map;
    clear(E.tl);
    E.tl.append(h('div', { class: 'pill pill-map' }, h('b', null, mapName(m.id)), h('span', null, t('waveOf', { a: Math.min(st.wave + 1, b.totalWaves), b: b.totalWaves }))));
    const hint = this.hintText();
    E.hint.textContent = hint; E.hint.classList.toggle('hidden', !hint);
    // tower cards
    clear(E.rail);
    E.rail.classList.toggle('dense', this.cards().length > 4 && window.innerHeight < 470);
    for (const id of this.cards()) {
      const d = TOWER[id];
      const afford = st.supplies >= d.cost;
      const card = h('button', { class: 'card' + (v.placing === id ? ' on' : '') + (afford ? '' : ' poor'), type: 'button', 'aria-label': t('line.builds', { name: towerName(id) }) + ', ' + d.cost, 'data-tower': id },
        spriteEl(id, 52, 46), h('span', { class: 'card-name' }, towerName(id)), h('span', { class: 'card-cost' }, icon('supplies', 12), String(d.cost)));
      card.addEventListener('pointerdown', (e) => { this.drag = { def: id, x: e.clientX, y: e.clientY, moved: false, id: e.pointerId }; });
      E.rail.append(card);
    }
    // bottom-left: forecast, start, undo, rule buttons
    clear(E.bl);
    if (st.phase === 'plan' && !this.done) {
      const fc = b.forecast(st.wave);
      const chips = h('div', { class: 'forecast', 'aria-label': t('line.forecast') });
      let lastRoute = -1;
      for (const g of fc) { if (lastRoute >= 0 && g.route !== lastRoute) chips.append(h('i', { class: 'sep' })); lastRoute = g.route; chips.append(h('span', { class: 'fc', title: roleName(g.role, true) }, roleChip(g.role as Role, m.era, 26), h('b', null, '×' + g.n), ENEMY[g.role as Role].leak > 1 ? h('em', null, '-' + ENEMY[g.role as Role].leak) : null)); }
      const row = h('div', { class: 'row' });
      row.append(btn(b.projectReady() ? t('line.project') : t('startWave'), 'primary big', () => this.startWave(), b.projectReady() ? 'flag' : 'play', { id: 'start-wave' }));
      if (b.canUndo()) row.append(btn(t('undo'), 'ghost', () => this.undo(), 'undo'));
      if (st.project >= 0 && !st.projectDue && st.wave === (m.projectAfter ?? -9) + 1 && m.projects) row.append(btn(projectName(m.projects[st.project].id), 'ghost', () => { b.undoProject(); this.showProject(); }, 'swap', { title: t('line.projectUndo') }));
      if (m.channels) row.append(btn(t('line.channel') + ' ' + (st.channel + 1), 'ghost', () => { b.setChannel(1 - st.channel); this.refresh(true); }, 'wave'));
      E.bl.append(chips, row);
    } else if (st.phase === 'wave' && st.blackout && st.reserve > 0) {
      E.bl.append(btn(t('line.reserve'), 'primary', () => { if (b.useReserve()) this.say('line.reserveUsed'); this.refresh(true); }, 'flag'));
    }
    this.renderPanel();
  }
  private renderPanel() {
    const b = this.b, st = b.st, P = this.els.panel, v = this.view;
    const tw = b.tower(v.selected);
    clear(P);
    P.classList.toggle('hidden', !tw);
    if (!tw) return;
    // sit on the side away from the tower
    const sx = this.app.world.toScreen(tw.x, tw.y).x;
    P.classList.toggle('left', sx > this.app.world.w * 0.5);
    const d = TOWER[tw.def];
    const plan = st.phase === 'plan';
    const title = tw.lvl >= 2 ? finalName(tw.def, tw.branch) : towerName(tw.def);
    P.append(h('div', { class: 'panel-head' }, spriteEl(towerSprite(tw.def, tw.lvl, tw.branch), 44, 40), h('div', null, h('b', null, title), h('span', null, tw.lvl >= 2 ? finalLine(tw.def, tw.branch) : towerLine(tw.def))), btn(null, 'round small', () => this.select(0), 'close', { 'aria-label': t('close') })));
    const acts = h('div', { class: 'panel-acts' });
    if (d.kind !== 'support') {
      if (tw.lvl === 0) acts.append(this.costBtn(t('upgrade'), d.upCost, 'up', () => { if (b.upgrade(tw.id)) this.refresh(true); else this.deny(); }));
      if (tw.lvl === 1) {
        acts.append(h('div', { class: 'panel-note' }, t('pickUpgrade')));
        for (const br of [0, 1]) acts.append(h('button', { class: 'btn final ' + (br ? 'fb' : 'fa') + (st.supplies < d.finalCost ? ' poor' : ''), type: 'button', onclick: () => { if (b.upgrade(tw.id, br)) this.refresh(true); else this.deny(); } },
          spriteEl(towerSprite(tw.def, 2, br), 40, 36), h('span', { class: 'final-text' }, h('b', null, finalName(tw.def, br)), h('small', null, finalLine(tw.def, br))), h('span', { class: 'card-cost' }, icon('supplies', 12), String(d.finalCost))));
      }
      if (tw.lvl === 2 && plan) { const c = b.switchCost(tw); acts.append(this.costBtn(t('switch') + ': ' + finalName(tw.def, 1 - tw.branch), c, 'swap', () => { if (b.switchBranch(tw.id)) this.refresh(true); else this.deny(); })); }
      if (['shot', 'line', 'burst', 'beam', 'patrol'].includes(d.kind) && !d.base.pulse && d.base.uses === undefined) {
        acts.append(h('div', { class: 'seg', role: 'group', 'aria-label': t('target') }, PRIOS.map((p) => h('button', { class: 'seg-b' + (tw.prio === p ? ' on' : ''), type: 'button', onclick: () => { b.setPriority(tw.id, p); this.app.sfx('tap'); this.refresh(true); } }, t(p)))));
      }
    } else {
      acts.append(h('div', { class: 'panel-note' }, t('links', { a: tw.links.length, b: b.linkCap(tw) })));
      acts.append(btn(v.linkFor === tw.id ? t('line.pickTower') : t('link'), v.linkFor === tw.id ? 'primary' : 'ghost', () => { v.linkFor = v.linkFor === tw.id ? 0 : tw.id; this.refresh(true); }, 'link'));
      if (d.support === 'powerhub') acts.append(h('div', { class: 'seg' }, [0, 1].map((mode) => h('button', { class: 'seg-b' + (tw.mode === mode ? ' on' : ''), type: 'button', onclick: () => { b.setMode(tw.id, mode); this.refresh(true); } }, t(mode ? 'line.powerThree' : 'line.powerOne')))));
    }
    const row = h('div', { class: 'row' });
    if (b.canMove(tw)) row.append(btn(st.freeMove > 0 || tw.moves > 0 ? t('moveFree') : t('move'), v.moving === tw.id ? 'primary' : 'ghost', () => { v.moving = v.moving === tw.id ? 0 : tw.id; if (v.moving) this.say('line.moveSpot'); this.refresh(true); }, 'move'));
    if (!tw.free) row.append(btn(t('sell') + ' +' + b.sellValue(tw), 'ghost danger', () => { if (b.sell(tw.id)) { v.selected = 0; this.refresh(true); } }, 'sell', { title: tw.fresh ? t('line.sellFull') : '' }));
    acts.append(row);
    P.append(acts);
  }
  private costBtn(label: string, cost: number, ic: string, fn: () => void): HTMLElement {
    return h('button', { class: 'btn primary wide' + (this.b.st.supplies < cost ? ' poor' : ''), type: 'button', onclick: fn }, icon(ic, 18), h('span', null, label), h('span', { class: 'card-cost' }, cost ? icon('supplies', 12) : null, cost ? String(cost) : t('free')));
  }
  private deny() { this.app.sfx('invalid'); this.say('line.invalid'); }

  // ── overlays ───────────────────────────────────────────────────────────────
  private openOver(cls: string, ...kids: (Node | null)[]): HTMLElement {
    const O = this.els.over;
    clear(O); O.className = 'overlay ' + cls;
    const box = h('div', { class: 'sheet', role: 'dialog' }, ...kids);
    O.append(box);
    return box;
  }
  private closeOver() { this.els.over.className = 'overlay hidden'; clear(this.els.over); this.view.previewProject = -1; }
  private showProject() {
    const b = this.b, m = b.map;
    if (!m.projects) return;
    this.view.selected = 0;
    const cards = m.projects.map((p, i) => {
      const c = h('button', { class: 'proj', type: 'button' }, h('b', null, projectName(p.id)), h('span', null, projectLine(p.id)), h('em', null, t('choose')));
      const show = () => { this.view.previewProject = i; cards.forEach((x, k) => x.classList.toggle('on', k === i)); };
      c.addEventListener('pointerenter', show); c.addEventListener('pointerdown', show); c.addEventListener('focus', show);
      c.addEventListener('click', () => { b.chooseProject(i); this.closeOver(); this.say('line.projectUndo'); this.refresh(true); });
      return c;
    });
    this.openOver('low', h('div', { class: 'sheet-title' }, t('line.project'), h('small', null, t('line.holdPreview'))), h('div', { class: 'proj-row' }, cards));
    this.view.previewProject = 0; cards[0].classList.add('on');
  }
  private showPause() {
    const b = this.b, s = this.app.save.settings;
    const exit = () => { this.app.stash(); this.leave(); };
    this.openOver('center', h('div', { class: 'sheet-title' }, t('paused')),
      h('div', { class: 'col' },
        btn(t('resume'), 'primary big', () => this.pause(false), 'play'),
        b.snapshot && b.st.phase === 'wave' ? btn(t('retryWave'), 'ghost', () => { b.retryWave(); this.paused = false; this.closeOver(); this.refresh(true); }, 'retry') : null,
        b.midSnapshot ? btn(t('restartFromBuild'), 'ghost', () => { b.restartFromProject(); this.paused = false; this.closeOver(); this.refresh(true); }, 'swap') : null,
        btn(t('restart'), 'ghost', () => this.restart(), 'retry'),
        h('div', { class: 'row' },
          btn(t('set.sound') + ': ' + t(s.mute ? 'set.off' : 'set.on'), 'ghost', () => { s.mute = !s.mute; this.app.applySettings(); this.showPause(); }, 'sound'),
          btn(t('set.contrast') + ': ' + t(s.contrast ? 'set.on' : 'set.off'), 'ghost', () => { s.contrast = !s.contrast; this.view.contrast = s.contrast; this.showPause(); }, 'eye')),
        btn(t('backToValley'), 'ghost', exit, 'valley'),
        b.st.cfg.mode !== 'preview' ? h('small', { class: 'muted' }, t('line.saved')) : null));
  }
  private restart() { const cfg = { ...this.b.st.cfg, seed: (this.b.st.cfg.seed * 31 + 7) | 0 }; this.app.save.battle = null; this.app.startBattle(cfg); }
  private leave() {
    const mode = this.b.st.cfg.mode;
    this.app.home(mode === 'test' || mode === 'weekly' || mode === 'run' ? 'challenges' : mode === 'preview' ? 'towers' : undefined);
  }
  private outcome(won: boolean): Outcome {
    const st = this.b.st;
    return { map: st.cfg.mapId, mode: st.cfg.mode, won, health: st.health, healthMax: st.healthMax, project: st.project, supplies: st.supplies, stats: st.stats, testTower: st.cfg.testTower, challengeId: st.cfg.challengeId };
  }
  private finish(won: boolean) {
    if (this.done) return;
    this.done = true;
    const app = this.app, save = app.save, b = this.b, st = b.st, cfg = st.cfg, era = MAP_ERA[cfg.mapId];
    this.view.selected = 0; this.view.placing = '';
    if (!won) { app.sfx('lose'); this.showLoss(); return; }
    save.battle = null;
    const o = this.outcome(true);
    const rewards: Reward[] = cfg.mode === 'run' ? advanceRun(save, o, liveRandom) : applyOutcome(save, o);
    if (cfg.mode === 'story' && b.map.lesson) save.seen.lesson = true;
    app.persist();
    app.sfx('win');
    const rec = save.maps[cfg.mapId];
    const list = h('div', { class: 'rewards' });
    const add = (ic: string, label: string, value: string, art?: HTMLElement) => list.append(h('div', { class: 'reward' }, art || icon(ic, 22), h('span', null, h('small', null, label), h('b', null, value))));
    let chests = 0;
    for (const r of rewards) {
      if (r.kind === 'building') add('valley', t('res.newBuilding'), MAP_BUILDING[r.map] || mapName(r.map));
      else if (r.kind === 'tower') add('towers', t('res.newTower'), towerName(r.tower), spriteEl(r.tower, 40, 36));
      else if (r.kind === 'map') add('flag', t('res.newDistrict'), mapName(r.map));
      else if (r.kind === 'era') add('timeline', t('res.newDistrict'), ERAS[r.era].year + ' · ' + mapName(ERAS[r.era].maps[0]));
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
    if (chests) add('chests', chests > 1 ? t('res.chests', { n: chests }) : t('res.chest'), t('line.chestFound'));
    const next = nextStoryMap(save);
    const acts = h('div', { class: 'row wrap' });
    const run = save.run;
    if (cfg.mode === 'run' && run && run.leg < 3) {
      list.append(h('div', { class: 'sheet-title small' }, t('cl.boon')));
      const row = h('div', { class: 'proj-row' });
      for (const boon of run.offer) row.append(h('button', { class: 'proj', type: 'button', onclick: () => { run.boons.push(boon); run.offer = []; app.persist(); app.startBattle({ mapId: run.maps[run.leg], mode: 'run', seed: (Date.now() & 0xfffff) | 1, roster: [...ERAS[run.era].towers, ERAS[run.era].support], boons: [boon], noProject: run.maps[run.leg] === 'river_camp', leg: run.leg }); } }, h('b', null, t('boon.' + boon)), h('span', null, t('boon.' + boon + '.d'))));
      list.append(row);
    } else {
      if (chests) acts.append(btn(t('openChest'), 'primary', () => app.home('chests:' + era + ':open'), 'chests'), btn(t('later'), 'ghost', () => app.home(), undefined));
      if ((cfg.mode === 'story' || cfg.mode === 'replay') && next && next !== cfg.mapId) acts.append(btn(t('nextMap') + ': ' + mapName(next), chests ? 'ghost' : 'primary', () => app.startBattle({ mapId: next, mode: 'story', seed: (Date.now() & 0xfffff) | 1, roster: rosterFor(save, next) }), 'play'));
      if (!chests) acts.append(btn(cfg.mode === 'story' || cfg.mode === 'replay' ? t('backToValley') : t('back'), 'ghost', () => this.leave(), 'valley'));
    }
    const starRow = cfg.mode === 'story' || cfg.mode === 'replay'
      ? h('div', { class: 'star-row' }, [t('res.starWin'), t('res.starFull'), t('star.' + b.map.challenge.type, { n: b.map.challenge.n || 0 })].map((label, i) => h('div', { class: 'star-cell' + (rec && rec.stars[i] ? ' on' : '') }, icon('star', 26), h('small', null, label))))
      : null;
    const badge = rewards.find((r) => r.kind === 'badge');
    const finish = badge ? h('div', { class: 'col' }, h('div', { class: 'sheet-title small' }, t('res.landmark')), h('div', { class: 'seg' }, [1, 2].map((i) => h('button', { class: 'seg-b' + ((save.landmark[era] || 0) === i - 1 ? ' on' : ''), type: 'button', onclick: (e: Event) => { save.landmark[era] = i - 1; app.persist(); (e.currentTarget as HTMLElement).parentElement!.querySelectorAll('.seg-b').forEach((x, k) => x.classList.toggle('on', k === i - 1)); } }, ERA_LANDMARK[era][i])))) : null;
    setTimeout(() => {
      this.openOver('center win', h('div', { class: 'sheet-title' }, t('youWon'), h('small', null, mapName(cfg.mapId) + (cfg.mode === 'run' ? ' · ' + t('cl.runLeg', { a: (cfg.leg || 0) + 1 }) : ''))), starRow, list, finish, acts);
      rewards.filter((r) => r.kind === 'star').forEach((_, i) => setTimeout(() => app.sfx('star'), 250 + i * 220));
      if (rewards.some((r) => r.kind === 'tower' || r.kind === 'era')) setTimeout(() => app.sfx('unlock'), 900);
    }, 700);
  }
  private showLoss() {
    const b = this.b, st = b.st;
    const by: Record<string, number> = {};
    for (const l of st.stats.leaks) if (l.wave === st.wave) by[l.role] = (by[l.role] || 0) + 1;
    const worst = Object.entries(by).sort((a, c) => c[1] * ENEMY[c[0] as Role].leak - a[1] * ENEMY[a[0] as Role].leak)[0];
    const line = worst ? (worst[1] === 1 ? t('line.lossOne', { who: roleName(worst[0]), w: st.wave + 1 }) : t('line.loss', { n: worst[1], who: roleName(worst[0], true), w: st.wave + 1 })) : '';
    setTimeout(() => this.openOver('center lose', h('div', { class: 'sheet-title' }, t('res.lost'), h('small', null, line)),
      worst ? h('div', { class: 'loss-who' }, roleChip(worst[0] as Role, b.map.era, 54)) : null,
      h('div', { class: 'col' },
        b.snapshot ? btn(t('retryWave'), 'primary big', () => { b.retryWave(); this.done = false; this.paused = false; this.closeOver(); this.refresh(true); }, 'retry') : null,
        b.midSnapshot ? btn(t('restartFromBuild'), 'ghost', () => { b.restartFromProject(); this.done = false; this.paused = false; this.closeOver(); this.refresh(true); }, 'swap') : null,
        btn(t('restart'), 'ghost', () => this.restart(), 'retry'),
        btn(t('backToValley'), 'ghost', () => { this.app.save.battle = null; this.app.persist(); this.leave(); }, 'valley'))), 600);
  }
}
export const makeBattle = (app: App, b: Battle) => new BattleScreen(app, b);
export { cleared };
