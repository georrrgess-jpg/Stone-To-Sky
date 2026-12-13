// One-time contextual tips (TD brief 4): each appears once, the first time it applies, pointing at the control it
// explains. Shown tips are remembered in save.seen as 'tip:<id>'. Bubbles never take taps except their own button,
// so they cannot steal a tap meant for the map or a card. A blocking tip waits for "Got it" (the battle pauses).
import type { App } from '../app';
import { t } from '../strings';
import { h, icon } from './dom';

export type TipId = 'build' | 'start' | 'upgrade' | 'speed' | 'early' | 'projects' | 'chests' | 'builder' | 'meter' | 'sell' | 'hold' | 'enemy' | 'pg_towers' | 'pg_challenges' | 'pg_timeline';
/** The picture in each tip's badge. */
const TIP_ICON: Record<TipId, string> = { build: 'towers', start: 'play', upgrade: 'up', speed: 'speed', early: 'early', projects: 'flag', chests: 'chests', builder: 'valley', meter: 'bars', sell: 'sell', hold: 'info', enemy: 'skull', pg_towers: 'eye', pg_challenges: 'challenges', pg_timeline: 'timeline' };
export interface TipSpec { id: TipId; anchor: () => Element | null; block?: boolean; ttl?: number; side?: 'l' | 'r' | 't' | 'b' }

export const tipSeen = (app: App, id: TipId) => !!app.save.seen['tip:' + id];
/** Tips are off while automated checks drive the game (see App.auto). */
export const tipsOn = (app: App) => !app.auto;

export class Tips {
  el: HTMLElement | null = null;
  cur: TipSpec | null = null;
  private timer = 0;
  private done: (() => void) | null = null;
  constructor(private app: App, private host: HTMLElement) {}
  /** Show a tip if it has never been shown and nothing else is showing. Returns true when it appears. */
  show(spec: TipSpec, onDone?: () => void): boolean {
    const app = this.app;
    if (!tipsOn(app) || tipSeen(app, spec.id) || this.cur) return false;
    const a = spec.anchor();
    if (!a || !(a as HTMLElement).offsetParent) return false;
    app.save.seen['tip:' + spec.id] = true;
    app.persist();
    this.cur = spec; this.done = onDone || null;
    const ok = h('button', { class: 'btn primary tip-ok', type: 'button', onclick: () => this.hide() }, h('span', null, t('tip.gotIt')));
    const el = (this.el = h('div', { class: 'tip' + (spec.block ? ' block' : ''), role: 'status' }, h('i', { class: 'tip-arrow' }), h('span', { class: 'tip-ic' }, icon(TIP_ICON[spec.id], 18)), h('p', null, t('tip.' + spec.id)), ok));
    this.host.append(el);
    this.place();
    // anchors inside sheets are still sliding in: measure again once their entry animation has finished
    setTimeout(() => { if (this.el === el) this.place(); }, 340);
    if (!spec.block) this.timer = window.setTimeout(() => this.hide(), spec.ttl || 9000);
    return true;
  }
  /** Close the showing tip (or only if it is the given one). */
  hide(id?: TipId) {
    if (!this.cur || (id && this.cur.id !== id)) return;
    clearTimeout(this.timer);
    const el = this.el, fn = this.done;
    this.el = null; this.cur = null; this.done = null;
    if (el) { el.classList.add('out'); setTimeout(() => el.remove(), 220); }
    if (fn) fn();
  }
  /** Keep the bubble beside its anchor, inside the screen (measured after rendering). */
  place() {
    const el = this.el, spec = this.cur;
    if (!el || !spec) return;
    const a = spec.anchor();
    if (!a || !(a as HTMLElement).offsetParent) { this.hide(); return; }
    const r = a.getBoundingClientRect(), box = this.host.getBoundingClientRect(), me = el.getBoundingClientRect();
    const W = box.width, H = box.height, ax = r.left - box.left + r.width / 2, ay = r.top - box.top + r.height / 2, gap = 12;
    // prefer the side with the most room: left of right-edge controls, above bottom controls, below top ones
    let side: 'l' | 'r' | 't' | 'b';
    if (spec.side) side = spec.side; else if (ax > W * 0.72) side = 'l'; else if (ax < W * 0.18 && ay > H * 0.25 && ay < H * 0.75) side = 'r'; else side = ay > H * 0.5 ? 't' : 'b';
    let x = 0, y = 0;
    if (side === 'l') { x = r.left - box.left - me.width - gap; y = ay - me.height / 2; }
    else if (side === 'r') { x = r.right - box.left + gap; y = ay - me.height / 2; }
    else if (side === 't') { x = ax - me.width / 2; y = r.top - box.top - me.height - gap; }
    else { x = ax - me.width / 2; y = r.bottom - box.top + gap; }
    x = Math.max(8, Math.min(W - me.width - 8, x)); y = Math.max(8, Math.min(H - me.height - 8, y));
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    el.dataset.side = side;
    const arrow = el.firstElementChild as HTMLElement;
    if (side === 'l' || side === 'r') arrow.style.cssText = `top:${Math.round(Math.max(14, Math.min(me.height - 14, ay - y)))}px`;
    else arrow.style.cssText = `left:${Math.round(Math.max(16, Math.min(me.width - 16, ax - x)))}px`;
  }
}
