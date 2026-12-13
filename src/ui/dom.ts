// Tiny DOM helpers and the shared icon set (inline SVG, drawn for this game).
import type { EraId, Role } from '../types';
import { drawFigure } from '../render/figures';
import { TOWER } from '../data/towers';
import { BOSS_PLAIN_NAME, eraRoleName, t } from '../strings';

type Child = Node | string | null | undefined | false;
type Attrs = Record<string, string | number | boolean | ((e: any) => void) | undefined>;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Attrs | null, ...kids: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (k === 'html') el.innerHTML = String(v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'style') el.style.cssText = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids.flat()) if (kid) el.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
  return el;
}
export const clear = (el: Element) => { while (el.firstChild) el.removeChild(el.firstChild); };

const P = (d: string, extra = '') => `<path d="${d}" ${extra}/>`;
const ICONS: Record<string, string> = {
  valley: P('M3 19l5-9 4 6 3-4 6 7z', 'fill="currentColor"') + '<circle cx="17" cy="6" r="2.5" fill="currentColor"/>',
  towers: P('M6 21V9H4V4h3v2h2V4h6v2h2V4h3v5h-2v12z', 'fill="currentColor"') + P('M10.5 21v-5a1.5 1.5 0 013 0v5z', 'fill="var(--ink)" opacity=".55"'),
  chests: P('M3 11a5 5 0 015-5h8a5 5 0 015 5v8H3z', 'fill="currentColor"') + P('M3 11h18', 'stroke="var(--ink)" stroke-width="1.6" opacity=".55"') + '<circle cx="12" cy="12.5" r="2.2" fill="var(--gold)" stroke="var(--ink)" stroke-width="1"/>',
  challenges: P('M7 3h10v5a5 5 0 01-10 0zM4 4h3v3a2 2 0 01-3 0zM17 4h3v3a2 2 0 01-3 0zM10.5 13h3v4h3v3h-9v-3h3z', 'fill="currentColor"'),
  settings: '<circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" stroke-width="2.4"/>' + P('M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1', 'stroke="currentColor" stroke-width="2.6" stroke-linecap="round"'),
  pause: P('M7 5h3.5v14H7zM13.5 5H17v14h-3.5z', 'fill="currentColor"'),
  play: P('M8 5l11 7-11 7z', 'fill="currentColor"'),
  supplies: P('M4 9l8-5 8 5v9l-8 4-8-4z', 'fill="#c98a3c" stroke="#5a2d4a" stroke-width="1.5"') + P('M4 9l8 4 8-4M12 13v9', 'stroke="#5a2d4a" stroke-width="1.5" fill="none"'),
  gate: P('M4 21V10a8 8 0 0116 0v11z', 'fill="#d8432e" stroke="#5a2d4a" stroke-width="1.5"') + P('M12 3v18M4 13h16', 'stroke="#5a2d4a" stroke-width="1.4"'),
  star: P('M12 2.5l2.9 6.1 6.6.8-4.9 4.5 1.3 6.6L12 17.2 6.1 20.5l1.3-6.6L2.5 9.4l6.6-.8z', 'fill="currentColor"'),
  lock: P('M6 11h12v9H6z', 'fill="currentColor"') + P('M8.5 11V8a3.5 3.5 0 017 0v3', 'fill="none" stroke="currentColor" stroke-width="2.2"'),
  undo: P('M9 7L4 12l5 5M4 12h10a5 5 0 010 10h-2', 'fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" transform="translate(0 -3)"'),
  close: P('M6 6l12 12M18 6L6 18', 'stroke="currentColor" stroke-width="3" stroke-linecap="round"'),
  back: P('M14 5l-7 7 7 7', 'fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"'),
  check: P('M5 12.5l4.5 4.5L19 7.5', 'fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"'),
  up: P('M12 4l7 8h-4.5v8h-5v-8H5z', 'fill="currentColor"'),
  sell: '<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2.4"/>' + P('M8 12h8', 'stroke="currentColor" stroke-width="2.6" stroke-linecap="round"'),
  link: P('M9.5 14.5l5-5M8 11l-2 2a3.5 3.5 0 005 5l2-2M16 13l2-2a3.5 3.5 0 00-5-5l-2 2', 'fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"'),
  move: P('M12 3l3 3h-2v5h5V9l3 3-3 3v-2h-5v5h2l-3 3-3-3h2v-5H6v2l-3-3 3-3v2h5V6H9z', 'fill="currentColor"'),
  target: '<circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" stroke-width="2.2"/><circle cx="12" cy="12" r="2.5" fill="currentColor"/>',
  swap: P('M5 8h12l-3-3M19 16H7l3 3', 'fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"'),
  flag: P('M6 21V4M6 5h11l-2.5 3.5L17 12H6', 'fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"'),
  pin: P('M12 21s6-6.2 6-11a6 6 0 10-12 0c0 4.8 6 11 6 11z', 'fill="currentColor"') + '<circle cx="12" cy="10" r="2.2" fill="var(--paper)"/>',
  sound: P('M4 9.5h3.5L12 6v12l-4.5-3.5H4z', 'fill="currentColor"') + P('M15 9a4 4 0 010 6M17.5 6.5a7.5 7.5 0 010 11', 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"'),
  wave: P('M2 13c2.5-4 5-4 7.5 0s5 4 7.5 0 3.5-3 5-1.5', 'fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"'),
  retry: P('M5 12a7 7 0 107-7H8M8 5l3-3M8 5l3 3', 'fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"'),
  timeline: P('M3 12h18M6 12V8M12 12V6M18 12V8', 'stroke="currentColor" stroke-width="2.6" stroke-linecap="round"') + '<circle cx="6" cy="6" r="2" fill="currentColor"/><circle cx="12" cy="4" r="2" fill="currentColor"/><circle cx="18" cy="6" r="2" fill="currentColor"/>',
  eye: P('M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z', 'fill="none" stroke="currentColor" stroke-width="2.2"') + '<circle cx="12" cy="12" r="3" fill="currentColor"/>',
  // badges, speed, meter and target priority
  shield: P('M12 2.5l8 3v6c0 5-3.4 8.6-8 10-4.6-1.4-8-5-8-10v-6z', 'fill="#7d8ea3" stroke="#3a2a40" stroke-width="1.6" stroke-linejoin="round"') + P('M12 5.2v14', 'stroke="#c9d4e0" stroke-width="2" opacity=".8"'),
  bolt: P('M13.5 2L5 13.5h6L9.5 22 19 9.5h-6.2z', 'fill="#f6b93b" stroke="#3a2a40" stroke-width="1.5" stroke-linejoin="round"'),
  crown: P('M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z', 'fill="#f6b93b" stroke="#3a2a40" stroke-width="1.6" stroke-linejoin="round"') + '<circle cx="12" cy="14.5" r="1.8" fill="#d8432e"/>',
  boat: P('M2.5 14h19l-3 6h-13z', 'fill="#8a5a2e" stroke="#3a2a40" stroke-width="1.5" stroke-linejoin="round"') + P('M12 3v11M12 4l6 8h-6z', 'fill="#fbf3df" stroke="#3a2a40" stroke-width="1.4" stroke-linejoin="round"'),
  speed: P('M3 6l8 6-8 6zM12 6l8 6-8 6z', 'fill="currentColor"'),
  bars: P('M4 20V12M10 20V5M16 20v-9M22 20H2', 'stroke="currentColor" stroke-width="3" stroke-linecap="round"'),
  first: P('M4 12h11M11 6l6 6-6 6', 'fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"') + P('M20 4v16', 'stroke="currentColor" stroke-width="2.6" stroke-linecap="round"'),
  strong: P('M3 10h3v4H3zM18 10h3v4h-3zM6 7.5h3v9H6zM15 7.5h3v9h-3zM9 11h6v2H9z', 'fill="currentColor"'),
  crowd: '<circle cx="12" cy="7" r="3.2" fill="currentColor"/><circle cx="6" cy="15.5" r="3.2" fill="currentColor"/><circle cx="18" cy="15.5" r="3.2" fill="currentColor"/>',
  early: P('M3 6l7 6-7 6zM11 6l7 6-7 6z', 'fill="currentColor"') + P('M20.5 5v14', 'stroke="currentColor" stroke-width="2.6" stroke-linecap="round"'),
  info: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.4"/>' + P('M12 11v6', 'stroke="currentColor" stroke-width="2.6" stroke-linecap="round"') + '<circle cx="12" cy="7.5" r="1.6" fill="currentColor"/>',
  sun: '<circle cx="12" cy="13" r="4.6" fill="#f6b93b"/>' + P('M12 3.5v2.5M4.5 7l1.8 1.6M19.5 7l-1.8 1.6M2.5 14H5M19 14h2.5', 'stroke="#f6b93b" stroke-width="2.2" stroke-linecap="round"'),
  // tower roles and the field guide
  splash: '<circle cx="12" cy="12" r="3.6" fill="currentColor"/>' + P('M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4M5.3 5.3l2.8 2.8M15.9 15.9l2.8 2.8M5.3 18.7l2.8-2.8M15.9 8.1l2.8-2.8', 'stroke="currentColor" stroke-width="2.4" stroke-linecap="round"'),
  snow: P('M12 2.5v19M3.8 7.2l16.4 9.6M3.8 16.8l16.4-9.6M9.5 4l2.5 2.5L14.5 4M9.5 20l2.5-2.5 2.5 2.5', 'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"'),
  net: P('M4 4l16 16M20 4L4 20M12 3v18M3 12h18', 'stroke="currentColor" stroke-width="1.8" stroke-linecap="round"') + '<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2.2"/>',
  pierce: P('M2.5 12h15M13 6.5l6 5.5-6 5.5', 'fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"') + '<circle cx="7" cy="7" r="2" fill="currentColor"/><circle cx="7" cy="17" r="2" fill="currentColor"/>',
  beam: P('M3 19L17 5', 'stroke="currentColor" stroke-width="3.4" stroke-linecap="round"') + '<circle cx="18.5" cy="5.5" r="3" fill="currentColor"/>' + P('M4 9l2 1M9 4l1 2', 'stroke="currentColor" stroke-width="2" stroke-linecap="round"'),
  push: P('M14 5l-7 7 7 7M20 5l-7 7 7 7', 'fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"'),
  fire: P('M12 2.5c1 3.5 5.5 5.5 5.5 11a5.5 5.5 0 01-11 0c0-2.6 1.4-4.2 2.6-5.4.2 1.8 1 2.9 2.2 3.3C10.6 8.6 11 5.2 12 2.5z', 'fill="currentColor"'),
  air: P('M3 9h11a3 3 0 10-3-3M3 13h15a3 3 0 11-3 3M3 17h7', 'fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"'),
  plus: P('M12 4v16M4 12h16', 'stroke="currentColor" stroke-width="3.4" stroke-linecap="round"'),
  stun: P('M12 3l1.8 4.4 4.7.3-3.6 3 1.2 4.6L12 12.8l-4.1 2.5 1.2-4.6-3.6-3 4.7-.3z', 'fill="currentColor"') + P('M5 19.5c2-1.6 4.4-1.6 7 0s5 1.6 7 0', 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"'),
  book: P('M3.5 5.5c2.8-1.4 5.6-1.4 8.5.5v14c-2.9-1.9-5.7-1.9-8.5-.5z', 'fill="currentColor"') + P('M20.5 5.5c-2.8-1.4-5.6-1.4-8.5.5v14c2.9-1.9 5.7-1.9 8.5-.5z', 'fill="currentColor" opacity=".7"'),
  heart: P('M12 20.5S3.5 15 3.5 9.2A4.3 4.3 0 0112 7.3a4.3 4.3 0 018.5 1.9C20.5 15 12 20.5 12 20.5z', 'fill="currentColor"'),
  map: P('M3 6l6-2.5 6 2.5 6-2.5v14.5l-6 2.5-6-2.5-6 2.5z', 'fill="currentColor" opacity=".35"') + P('M9 3.5v14.5M15 6v14.5M3 6l6-2.5 6 2.5 6-2.5v14.5l-6 2.5-6-2.5-6 2.5z', 'fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"'),
  note: P('M9 17.5V5.5l10-2v12', 'fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"') + '<ellipse cx="6.6" cy="17.6" rx="3" ry="2.4" fill="currentColor"/><ellipse cx="16.6" cy="15.6" rx="3" ry="2.4" fill="currentColor"/>',
  buzz: P('M8.5 3.5h7a1.5 1.5 0 011.5 1.5v14a1.5 1.5 0 01-1.5 1.5h-7A1.5 1.5 0 017 19V5a1.5 1.5 0 011.5-1.5z', 'fill="none" stroke="currentColor" stroke-width="2.2"') + P('M3.5 8.5v7M20.5 8.5v7', 'stroke="currentColor" stroke-width="2.2" stroke-linecap="round"'),
  skull: P('M12 3a7.5 7.5 0 00-7.5 7.5c0 2.6 1.3 4.4 3 5.5V19h9v-3c1.7-1.1 3-2.9 3-5.5A7.5 7.5 0 0012 3z', 'fill="currentColor"') + '<circle cx="9" cy="11" r="1.9" fill="var(--paper)"/><circle cx="15" cy="11" r="1.9" fill="var(--paper)"/>',
};
/** What a tower does, read from its data: a main role first, then lanes it also reaches (water, raised roads). */
export interface RoleTag { id: string; ic: string }
const ROLE_ICON: Record<string, string> = { single: 'target', splash: 'splash', slows: 'snow', snares: 'net', blocks: 'shield', support: 'link', patrol: 'move', pierce: 'pierce', beam: 'beam', marks: 'eye', pushes: 'push', burns: 'fire', air: 'air', boats: 'boat', stuns: 'stun' };
const roleCache: Record<string, RoleTag[]> = {};
export function towerRoles(def: string): RoleTag[] {
  if (roleCache[def]) return roleCache[def];
  const d = TOWER[def];
  if (!d) return [];
  const b = d.base;
  let main = 'single';
  if (d.kind === 'support') main = 'support';
  else if (d.kind === 'block') main = 'blocks';
  else if (d.kind === 'zone') main = b.hold ? 'snares' : 'slows';
  else if (d.kind === 'burst') main = b.slow ? 'slows' : b.push ? 'pushes' : b.burn ? 'burns' : 'splash';
  else if (d.kind === 'patrol') main = 'patrol';
  else if (d.kind === 'line') main = 'pierce';
  else if (d.kind === 'beam') main = b.mark ? 'marks' : 'beam';
  else if (b.splash) main = 'splash';
  else if (b.push) main = 'pushes';
  else if (b.burn) main = 'burns';
  else if (b.stagger) main = 'stuns';
  const out: RoleTag[] = [{ id: main, ic: ROLE_ICON[main] }];
  if (d.kind !== 'support') {
    if (d.hits.includes('elev')) out.push({ id: 'air', ic: ROLE_ICON.air });
    else if (d.hits.includes('water')) out.push({ id: 'boats', ic: ROLE_ICON.boats });
  }
  return (roleCache[def] = out);
}
/** A coloured role chip: icon plus the role's name (the name hides in tight spots through CSS). */
export function roleTag(r: RoleTag, size = 13, text = true): HTMLElement {
  return h('span', { class: 'rtag rt-' + r.id, title: t('role.' + r.id) }, icon(r.ic, size), text ? h('span', null, t('role.' + r.id)) : null);
}
/** The interface skin follows the era on screen: panels, pills and buttons change material (styles.css [data-era]). */
export function setSkin(era: EraId) { const root = document.documentElement; if (root.dataset.era !== era) root.dataset.era = era; }
/** Enemy name as players should read it: the boss of a map without the era's special finale vehicle has a plain name. */
export function foeName(era: EraId, role: string, rule?: string, plural = false): string {
  if (role === 'boss' && !altBoss(rule) && BOSS_PLAIN_NAME[era]) return BOSS_PLAIN_NAME[era]!;
  return eraRoleName(era, role, plural);
}
export function icon(name: string, size = 20): HTMLElement {
  return h('span', { class: 'ic', style: `width:${size}px;height:${size}px`, html: `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${ICONS[name] || ''}</svg>` });
}
export function btn(label: string | null, cls: string, onclick: (e: Event) => void, ic?: string, attrs: Attrs = {}): HTMLButtonElement {
  return h('button', { class: 'btn ' + cls, type: 'button', onclick, ...attrs }, ic ? icon(ic, 18) : null, label ? h('span', null, label) : null);
}
/** A small canvas showing one enemy role in the era's colours. */
/** A map whose boss is the era's alternative finale vehicle (carnival float, airship). Keep in step with world.ts. */
export function altBoss(rule?: string): boolean { return rule === 'float' || rule === 'airship'; }
export function roleChip(role: Role, era: EraId, size = 30, alt = false): HTMLCanvasElement {
  const cv = h('canvas', { class: 'role-chip', width: size * 2, height: size * 2, style: `width:${size}px;height:${size}px` });
  const c = cv.getContext('2d')!;
  const tall = role === 'boss' && alt; // the float's sun mask and the airship's balloon need a taller box
  const k = (size * 2) / (tall ? 124 : role === 'boss' ? 100 : role === 'heavy' ? 58 : 44);
  c.scale(k, k);
  drawFigure(c, tall ? 60 : role === 'boss' ? 46 : role === 'heavy' ? 26 : 20, tall ? 112 : role === 'boss' ? 82 : role === 'heavy' ? 54 : 40, { role, era, t: 0.2, id: 1, dir: 1, moving: false, alt: tall });
  return cv;
}
/** Small icons for forecast badges (armored, fast, boss, boat), each with its name as a tooltip. */
export const BADGE_ICON: Record<string, string> = { armored: 'shield', fast: 'bolt', boss: 'crown', boat: 'boat' };
export function badgeIcons(badges: string[], size = 14, title?: (b: string) => string): HTMLElement {
  return h('span', { class: 'badges' }, badges.map((b) => { const i = icon(BADGE_ICON[b] || 'info', size); i.classList.add('bdg', 'bdg-' + b); if (title) i.title = title(b); return i; }));
}
/** Replace an element's text only when it changed (avoids layout work in per-frame patches). */
export function setText(el: Element, text: string) { if (el.textContent !== text) el.textContent = text; }
export function stars(have: boolean[], size = 16): HTMLElement {
  return h('span', { class: 'stars' }, have.map((on) => { const s = icon('star', size); s.classList.add(on ? 'on' : 'off'); return s; }));
}
/** Keep the chosen tab in view in a scrolling tab strip (era tabs on a narrow phone). */
export function showOnTab(root: HTMLElement) {
  for (const tab of root.querySelectorAll<HTMLElement>('.tabs .tab.on')) {
    const strip = tab.parentElement!, tr = tab.getBoundingClientRect(), sr = strip.getBoundingClientRect();
    if (tr.left < sr.left || tr.right > sr.right) strip.scrollLeft += tr.left - sr.left - (sr.width - tr.width) / 2;
  }
}
/** Things that answer a press with the shared feel: a squash (CSS :active), a soft ripple from the finger, a springy
 *  release and a tiny haptic tick on touch. Rail cards are left out: they are dragged, and their own feedback is in battle. */
const PRESS_FEEL = '.btn, .dock-b, .tab, .tile, .node, .era-card, .pill-era, .pill-harvest, .pill-goal, .chip.pickable, .seg-b, .proj, .switch, .pc-step';
let pressRoot: HTMLElement | null = null;
/** Install the press feel once on the interface root. `tick` gives the haptic (it checks the player's setting). */
export function installPress(root: HTMLElement, tick: () => void, calm: () => boolean) {
  if (pressRoot === root) return;
  pressRoot = root;
  let held: HTMLElement | null = null;
  root.addEventListener('pointerdown', (ev) => {
    const el = ev.target instanceof Element ? ev.target.closest<HTMLElement>(PRESS_FEEL) : null;
    if (!el || (el as HTMLButtonElement).disabled || !root.contains(el)) return;
    held = el;
    if (ev.pointerType === 'touch') tick();
    if (calm() || el.closest('.in-battle .rail')) return;
    // one ripple per press, clipped to the control's own shape by a wrapper (badges on the control stay unclipped)
    const r = el.getBoundingClientRect();
    if (r.width < 24 || r.height < 18) return;
    let box = el.querySelector<HTMLElement>(':scope > .rip-box');
    if (!box) { box = h('u', { class: 'rip-box', 'aria-hidden': 'true' }); el.append(box); }
    const d = Math.ceil(Math.hypot(r.width, r.height) * 2);
    const dot = h('u', { class: 'rip', style: `left:${Math.round(ev.clientX - r.left - d / 2)}px;top:${Math.round(ev.clientY - r.top - d / 2)}px;width:${d}px;height:${d}px` });
    box.append(dot);
    setTimeout(() => dot.remove(), 620);
  }, { passive: true });
  const up = () => {
    const el = held; held = null;
    if (!el || calm()) return;
    // the springy release: a short overshoot on the separate `scale` property, so it never fights the CSS :active
    // squash (transform) or restarts an entrance animation the control is playing
    // map markers are placed with a transform, which `scale` would multiply: they keep the plain squash
    if (el.animate && !el.classList.contains('node')) el.animate([{ scale: '0.95' }, { scale: '1.06', offset: 0.45 }, { scale: '1' }], { duration: 380, easing: 'cubic-bezier(.2,.8,.2,1)' });
  };
  root.addEventListener('pointerup', up, { passive: true });
  root.addEventListener('pointercancel', () => { held = null; }, { passive: true });
}
/** Count a number up (or down) to its new value over a short time; the element bumps when it lands. */
export function countTo(el: HTMLElement, to: number, ms = 650, calm = false) {
  const from = parseInt(el.dataset.n ?? el.textContent ?? '', 10);
  el.dataset.n = String(to);
  if (calm || !Number.isFinite(from) || from === to || typeof requestAnimationFrame === 'undefined') { setText(el, String(to)); return; }
  const t0 = performance.now(), d = to - from, id = (el as HTMLElement & { _ct?: number })._ct = ((el as HTMLElement & { _ct?: number })._ct || 0) + 1;
  const step = (now: number) => {
    if ((el as HTMLElement & { _ct?: number })._ct !== id) return;
    const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3);
    setText(el, String(Math.round(from + d * e)));
    if (k < 1) requestAnimationFrame(step);
    else { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
  };
  requestAnimationFrame(step);
}
/** A sideways tab strip: the chosen tab scrolls into view, and soft fades at the edges show when more tabs sit off screen. */
export function scrollTabs(el: HTMLElement): HTMLElement {
  const cue = () => { const m = el.scrollWidth - el.clientWidth; el.classList.toggle('fade-r', m > 2 && el.scrollLeft < m - 2); el.classList.toggle('fade-l', m > 2 && el.scrollLeft > 2); };
  el.addEventListener('scroll', cue, { passive: true });
  requestAnimationFrame(() => {
    const on = el.querySelector('.on') as HTMLElement | null;
    if (on && el.scrollWidth > el.clientWidth) el.scrollLeft = Math.max(0, on.offsetLeft - el.offsetLeft - (el.clientWidth - on.offsetWidth) / 2);
    cue();
  });
  return el;
}
