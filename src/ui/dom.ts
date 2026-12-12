// Tiny DOM helpers and the shared icon set (inline SVG, drawn for this game).
import type { EraId, Role } from '../types';
import { drawFigure } from '../render/figures';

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
};
export function icon(name: string, size = 20): HTMLElement {
  return h('span', { class: 'ic', style: `width:${size}px;height:${size}px`, html: `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${ICONS[name] || ''}</svg>` });
}
export function btn(label: string | null, cls: string, onclick: (e: Event) => void, ic?: string, attrs: Attrs = {}): HTMLButtonElement {
  return h('button', { class: 'btn ' + cls, type: 'button', onclick, ...attrs }, ic ? icon(ic, 18) : null, label ? h('span', null, label) : null);
}
/** A small canvas showing one enemy role in the era's colours. */
export function roleChip(role: Role, era: EraId, size = 30): HTMLCanvasElement {
  const cv = h('canvas', { class: 'role-chip', width: size * 2, height: size * 2, style: `width:${size}px;height:${size}px` });
  const c = cv.getContext('2d')!;
  const k = (size * 2) / (role === 'boss' ? 100 : role === 'heavy' ? 58 : 44);
  c.scale(k, k);
  drawFigure(c, role === 'boss' ? 46 : role === 'heavy' ? 26 : 20, role === 'boss' ? 82 : role === 'heavy' ? 54 : 40, { role, era, t: 0.2, id: 1, dir: 1, moving: false });
  return cv;
}
export function stars(have: boolean[], size = 16): HTMLElement {
  return h('span', { class: 'stars' }, have.map((on) => { const s = icon('star', size); s.classList.add(on ? 'on' : 'off'); return s; }));
}
