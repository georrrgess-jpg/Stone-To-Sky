// Image loading and sprite helpers. All art is local to the page.
import type { EraId } from '../types';
import { ERA_ORDER } from '../types';
import { SPRITES, SPRITE_SHEETS, SpriteRect } from '../gen/sprites';

const images: Record<string, HTMLImageElement> = {};
export function image(path: string): HTMLImageElement {
  let im = images[path];
  if (!im) { im = images[path] = new Image(); im.decoding = 'async'; im.src = 'assets/' + path; }
  return im;
}
export const loaded = (im: HTMLImageElement) => im.complete && im.naturalWidth > 0;
export function whenLoaded(paths: string[], onProgress?: (done: number, total: number) => void): Promise<void> {
  let done = 0;
  return Promise.all(paths.map((p) => new Promise<void>((res) => {
    const im = image(p);
    const fin = () => { done++; if (onProgress) onProgress(done, paths.length); res(); };
    if (im.complete) fin(); else { im.addEventListener('load', fin, { once: true }); im.addEventListener('error', fin, { once: true }); }
  }))).then(() => undefined);
}
export const bgPath = (era: EraId) => `bg/${era}.webp`;
export const allAssetPaths = () => [...ERA_ORDER.map(bgPath), ...SPRITE_SHEETS];

export function spriteRect(key: string): SpriteRect | null {
  return SPRITES[key] || SPRITES[key.replace(/_[ab]$/, '')] || null;
}
/** Sprite key for a tower at a level / branch. */
export function towerSprite(def: string, lvl: number, branch: number): string {
  return lvl >= 2 && branch >= 0 ? `${def}_${branch === 0 ? 'a' : 'b'}` : def;
}
/** Draw a sprite so it fits a box, bottom-centre anchored at (x, y). Returns false if art is missing. */
export function drawSprite(ctx: CanvasRenderingContext2D, key: string, x: number, y: number, maxW: number, maxH: number, sx = 1, sy = 1): boolean {
  const r = spriteRect(key);
  if (!r) return false;
  const im = image(r.sheet);
  if (!loaded(im)) return false;
  const k = Math.min(maxW / r.w, maxH / r.h);
  const w = r.w * k * sx, h = r.h * k * sy;
  ctx.drawImage(im, r.x, r.y, r.w, r.h, x - w / 2, y - h, w, h);
  return true;
}
/** A DOM element showing one sprite, scaled to fit a box (CSS px). Falls back to a plain tile. */
export function spriteEl(key: string, boxW: number, boxH: number, cls = ''): HTMLElement {
  const el = document.createElement('div');
  el.className = 'spr ' + cls;
  el.style.width = boxW + 'px'; el.style.height = boxH + 'px';
  const r = spriteRect(key);
  if (!r) { el.classList.add('spr-missing'); return el; }
  const inner = document.createElement('div');
  const paint = () => {
    const im = image(r.sheet);
    const k = Math.min(boxW / r.w, boxH / r.h);
    inner.style.cssText = `position:absolute;left:${(boxW - r.w * k) / 2}px;top:${boxH - r.h * k}px;width:${r.w * k}px;height:${r.h * k}px;` +
      `background-image:url(assets/${r.sheet});background-repeat:no-repeat;background-size:${im.naturalWidth * k}px ${im.naturalHeight * k}px;background-position:${-r.x * k}px ${-r.y * k}px;`;
  };
  const im = image(r.sheet);
  if (loaded(im)) paint(); else im.addEventListener('load', paint, { once: true });
  el.appendChild(inner);
  return el;
}
