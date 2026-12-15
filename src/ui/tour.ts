// Guided walkthroughs: a dimmed screen with a spotlight on the real control being explained, a short line of text,
// a step counter (2/6) and Back / Next / Skip. Tours are plain DOM over the screen: they never touch the simulation.
// First runs start on their own once (save.seen['tour:<id>']); the Help page replays any of them. Off for automated checks.
import type { App } from '../app';
import { btn, h, icon } from './dom';

export type TourId = 'valley' | 'battle';
export interface TourStep { sel: string; title: string; text: string; ic: string; side?: 'l' | 'r' | 't' | 'b'; pad?: number }

export const TOURS: Record<TourId, { name: string; blurb: string; ic: string; steps: TourStep[] }> = {
  valley: {
    name: 'The valley', blurb: 'Map, ages and menus.', ic: 'valley',
    steps: [
      { sel: '.pill-era', title: 'Your age', text: 'You start in the Stone Age. Tap here to visit the timeline and other ages.', ic: 'timeline', pad: 4 },
      { sel: '.pill-num:not(.pill-harvest)', title: 'Stars', text: 'Win battles to earn stars. Stars open new ages.', ic: 'star', pad: 4 },
      { sel: '.playcard', title: 'Next battle', text: 'This is your next map. Tap Play to read the briefing and start.', ic: 'play', side: 't', pad: 4 },
      { sel: '.dock [data-tab="towers"]', title: 'Towers', text: 'See every tower, its upgrades, and try any of them in a free practice battle.', ic: 'towers' },
      { sel: '.dock [data-tab="chests"]', title: 'Chests and skins', text: 'Wins earn chests. Each one holds a skin that changes how a tower looks in battle.', ic: 'chests' },
      { sel: '.dock [data-tab="build"]', title: 'Build', text: 'Spend Harvest on valley buildings. They help every battle in their age.', ic: 'build' },
      { sel: '.hud-tr .btn:last-child', title: 'Help', text: 'Stuck? The Help page explains everything and replays these tours.', ic: 'book', pad: 4 },
    ],
  },
  battle: {
    name: 'Battle basics', blurb: 'Supplies, gate, waves, speed.', ic: 'play',
    steps: [
      { sel: '.rail', title: 'Towers', text: 'Tap a tower card, then a glowing spot to build. You can also drag the card onto a spot. Hold a card to read about it.', ic: 'towers', side: 'l', pad: 4 },
      { sel: '.pill-sup', title: 'Supplies', text: 'Towers cost supplies. You earn more by defeating enemies and clearing waves.', ic: 'supplies', pad: 4 },
      { sel: '.pill-gate', title: 'Gate health', text: 'Enemies that reach the gate cost health. Lose it all and the battle is lost.', ic: 'gate', pad: 4 },
      { sel: '.pill-map', title: 'Wave progress', text: 'Shows which wave is next and how many remain. Clear them all to win.', ic: 'wave', pad: 4 },
      { sel: '.forecast', title: 'What is coming', text: 'These are the enemy types in the next wave, and how many. Plan your towers around them.', ic: 'skull', side: 't', pad: 4 },
      { sel: '#start-wave', title: 'Start the wave', text: 'Planning is free and has no timer. Press this when you are ready.', ic: 'play', side: 't', pad: 4 },
      { sel: '.speed', title: 'Speed and pause', text: 'Play at 2x or 3x speed. Results are the same. Pause is next to it.', ic: 'speed', pad: 4 },
      { sel: '', title: 'Upgrades', text: 'Tap a built tower to open its panel. It shows each stat before and after an upgrade, then you pick one of two final upgrades.', ic: 'up' },
    ],
  },
};

export const tourSeen = (app: App, id: TourId) => !!app.save.seen['tour:' + id];
/** A tour waiting for the next screen to start it (set by the Help page's replay buttons). */
let pending: TourId | '' = '';
export const queueTour = (id: TourId) => { pending = id; };
export const takeTour = (id: TourId) => { if (pending === id) { pending = ''; return true; } return false; };

const vis = (e: Element | null): e is HTMLElement => !!e && !!(e as HTMLElement).offsetParent && (e as HTMLElement).getBoundingClientRect().width > 0;

export class Tour {
  private el: HTMLElement;
  private spot: HTMLElement;
  private dim: HTMLElement;
  private card: HTMLElement;
  private steps: TourStep[];
  private i = 0;
  private onKey: (e: KeyboardEvent) => void;
  constructor(private app: App, private host: HTMLElement, private id: TourId, private onEnd: () => void, private root: ParentNode = host) {
    this.steps = TOURS[id].steps.filter((s) => !s.sel || vis(this.find(s)));
    this.spot = h('i', { class: 'tour-spot', 'aria-hidden': 'true' });
    this.card = h('div', { class: 'tour-card', role: 'dialog', 'aria-live': 'polite' });
    this.dim = h('i', { class: 'tour-dim', 'aria-hidden': 'true' });
    this.el = h('div', { class: 'tour', 'data-tour': id }, this.dim, this.spot, this.card);
    this.onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.end(); }
      else if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); this.go(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); this.go(-1); }
    };
  }
  /** True when at least one step has something on screen to point at. */
  get ok() { return this.steps.length > 0; }
  private find(s: TourStep): HTMLElement | null { if (!s.sel) return null; for (const q of s.sel.split(',')) { const e = this.root.querySelector(q.trim()); if (vis(e)) return e; } return null; }
  start() {
    if (!this.ok) { this.onEnd(); return; }
    this.host.append(this.el);
    window.addEventListener('keydown', this.onKey, true);
    this.render();
  }
  private go(d: number) {
    const n = this.i + d;
    if (n >= this.steps.length) { this.end(true); return; }
    if (n < 0) return;
    this.i = n; this.app.sfx('tap'); this.render();
  }
  end(done = false) {
    this.app.save.seen['tour:' + this.id] = true;
    this.app.persist();
    window.removeEventListener('keydown', this.onKey, true);
    this.el.remove();
    if (done) this.app.sfx('back');
    this.onEnd();
  }
  private render() {
    const s = this.steps[this.i], n = this.steps.length, last = this.i === n - 1;
    const dots = h('span', { class: 'tour-dots', 'aria-hidden': 'true' }, this.steps.map((_, k) => h('i', { class: k === this.i ? 'on' : k < this.i ? 'done' : '' })));
    this.card.replaceChildren(
      h('div', { class: 'tour-head' }, h('span', { class: 'tour-ic' }, icon(s.ic, 20)), h('b', null, s.title), h('span', { class: 'tour-n', title: 'Step' }, `${this.i + 1}/${n}`)),
      h('p', null, s.text),
      h('div', { class: 'tour-foot' }, dots,
        h('span', { class: 'tour-btns' },
          last ? null : btn('Skip', 'ghost tour-skip', () => this.end(), undefined),
          this.i ? btn('Back', 'ghost', () => this.go(-1), 'back') : null,
          btn(last ? 'Done' : 'Next', 'primary', () => this.go(1), last ? 'check' : 'play'))));
    this.place();
  }
  /** Re-measure after a resize or while the anchor moves. */
  place() {
    const s = this.steps[this.i];
    if (!s) return;
    const a = this.find(s);
    const box = this.host.getBoundingClientRect(), W = box.width, H = box.height;
    if (!a) { this.spot.style.opacity = '0'; this.dim.style.clipPath = ''; this.card.style.transform = `translate(${Math.round((W - this.card.offsetWidth) / 2)}px, ${Math.round((H - this.card.offsetHeight) / 2)}px)`; return; }
    const r = a.getBoundingClientRect(), pad = s.pad ?? 6;
    const sx = r.left - box.left - pad, sy = r.top - box.top - pad, sw = r.width + pad * 2, sh = r.height + pad * 2;
    Object.assign(this.spot.style, { opacity: '1', width: Math.round(sw) + 'px', height: Math.round(sh) + 'px', transform: `translate(${Math.round(sx)}px, ${Math.round(sy)}px)` });
    const x0 = Math.max(0, sx), y0 = Math.max(0, sy), x1 = Math.min(W, sx + sw), y1 = Math.min(H, sy + sh);
    this.dim.style.clipPath = `polygon(evenodd, 0 0, ${W}px 0, ${W}px ${H}px, 0 ${H}px, 0 0, ${x0}px ${y0}px, ${x0}px ${y1}px, ${x1}px ${y1}px, ${x1}px ${y0}px, ${x0}px ${y0}px)`;
    const cw = this.card.offsetWidth, ch = this.card.offsetHeight, gap = 12;
    const room = { l: sx, r: W - sx - sw, t: sy, b: H - sy - sh };
    const fits = (k: 'l' | 'r' | 't' | 'b') => (k === 'l' || k === 'r' ? room[k] >= cw + gap : room[k] >= ch + gap);
    const side = s.side && fits(s.side) ? s.side : (['b', 't', 'l', 'r'] as const).find(fits) || 'b';
    let x = 0, y = 0;
    if (side === 'l') { x = sx - cw - gap; y = sy + sh / 2 - ch / 2; }
    else if (side === 'r') { x = sx + sw + gap; y = sy + sh / 2 - ch / 2; }
    else if (side === 't') { x = sx + sw / 2 - cw / 2; y = sy - ch - gap; }
    else { x = sx + sw / 2 - cw / 2; y = sy + sh + gap; }
    x = Math.max(8, Math.min(W - cw - 8, x)); y = Math.max(8, Math.min(H - ch - 8, y));
    // no side has room (tiny screens): sit on the far half so the spotlit control stays visible
    if (!fits(side) && !(room.l >= cw + gap || room.r >= cw + gap || room.t >= ch + gap || room.b >= ch + gap)) y = sy + sh / 2 > H / 2 ? 8 : H - ch - 8;
    this.card.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }
}
