// The "Stone to Sky" wordmark, painted on canvas.
// Gradient text through CSS background-clip is unreliable in iOS Safari once letters are animated or sit under a
// filter (letters render pale or vanish), so the lettering is drawn here instead: a chunky ink extrusion, an ink
// outline, a gradient face with a carved texture (stone) or a dawn gradient (sky), and a soft top highlight.
// The intro animates the letters one by one; the home screen shows the same mark as one small canvas.

export type Part = 'stone' | 'to' | 'sky';

export const INK = '#3b1d3e';
const NIGHT = '#22122a';

export const fontFor = (part: Part, px: number) =>
  part === 'to' ? `italic 600 ${px * 0.5}px Lora, Georgia, serif` : `${px}px "Lilita One", "Trebuchet MS", sans-serif`;

/** Resolves once the two title faces are usable on canvas (or after a short wait if the browser cannot tell). */
export function titleFonts(): Promise<void> {
  const f = (document as Document & { fonts?: FontFaceSet }).fonts;
  if (!f) return Promise.resolve();
  const all = Promise.all([f.load('40px "Lilita One"'), f.load('italic 600 20px Lora')]).then(() => undefined, () => undefined);
  return Promise.race([all, new Promise<void>((r) => setTimeout(r, 1500))]);
}

export interface GlyphArt {
  /** ink, extrusion and face, ready to draw */
  art: HTMLCanvasElement;
  /** face only (used as a mask for light sweeps) */
  face: HTMLCanvasElement;
  /** soft glow around the letter */
  glow: HTMLCanvasElement;
  /** baseline origin inside the canvases, in CSS px */
  ox: number; oy: number;
  /** canvas size in CSS px */
  w: number; h: number;
  /** advance width in CSS px */
  adv: number;
}

const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };

function faceFill(g: CanvasRenderingContext2D, part: Part, fs: number, oy: number) {
  const top = oy - fs * 0.78, bot = oy + fs * 0.08;
  const lg = g.createLinearGradient(0, top, 0, bot);
  if (part === 'stone') { lg.addColorStop(0, '#fffaf0'); lg.addColorStop(0.36, '#e6dcc4'); lg.addColorStop(0.55, '#b9ab90'); lg.addColorStop(0.78, '#9a8c73'); lg.addColorStop(1, '#7c705c'); }
  else if (part === 'sky') { lg.addColorStop(0, '#fffef4'); lg.addColorStop(0.28, '#ffeaa6'); lg.addColorStop(0.5, '#ffc24a'); lg.addColorStop(0.76, '#8fe3e6'); lg.addColorStop(1, '#3fbccb'); }
  else { lg.addColorStop(0, '#fffdf0'); lg.addColorStop(1, '#f2deae'); }
  return lg;
}

/** Paints one letter at `px` (the main title size, CSS px) for a device pixel ratio. */
export function glyph(c: string, part: Part, px: number, dpr: number, shadow = true): GlyphArt {
  const fs = part === 'to' ? px * 0.5 : px;
  const meas = canvas(4, 4).getContext('2d')!;
  meas.font = fontFor(part, px);
  const m = meas.measureText(c);
  const asc = m.actualBoundingBoxAscent || fs * 0.75, desc = m.actualBoundingBoxDescent || fs * 0.1;
  const left = m.actualBoundingBoxLeft || 0, right = m.actualBoundingBoxRight || m.width;
  const stroke = fs * (part === 'to' ? 0.2 : 0.16), depth = shadow ? fs * (part === 'to' ? 0.05 : 0.085) : fs * 0.05;
  const pad = stroke + (shadow ? fs * 0.3 : fs * 0.08);
  const w = left + right + pad * 2, hgt = asc + desc + pad * 2 + depth, ox = pad + left, oy = pad + asc;
  const make = () => { const cv = canvas(w * dpr, hgt * dpr); const g = cv.getContext('2d')!; g.scale(dpr, dpr); g.font = fontFor(part, px); g.textBaseline = 'alphabetic'; g.lineJoin = 'round'; g.miterLimit = 2; return [cv, g] as const; };

  // face: gradient, texture, top highlight, lower shade
  const [face, fg] = make();
  fg.fillStyle = faceFill(fg, part, fs, oy); fg.fillText(c, ox, oy);
  fg.globalCompositeOperation = 'source-atop';
  if (part === 'stone') {
    fg.strokeStyle = 'rgba(70,48,34,0.13)'; fg.lineWidth = Math.max(1, fs * 0.022);
    for (let x = -hgt; x < w + hgt; x += fs * 0.07) { fg.beginPath(); fg.moveTo(x, 0); fg.lineTo(x + hgt * 0.55, hgt); fg.stroke(); }
    // a few chisel flecks
    fg.fillStyle = 'rgba(255,255,255,0.22)';
    for (let i = 0; i < 6; i++) { const fx = ox + ((i * 37) % 100) / 100 * (right - left), fy = oy - asc * (0.2 + ((i * 53) % 70) / 100); fg.fillRect(fx, fy, fs * 0.05, fs * 0.018); }
  }
  const hl = fg.createLinearGradient(0, oy - asc, 0, oy - asc * 0.45);
  hl.addColorStop(0, 'rgba(255,255,255,0.55)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
  fg.fillStyle = hl; fg.fillRect(0, 0, w, oy - asc * 0.45);
  const sh = fg.createLinearGradient(0, oy - asc * 0.25, 0, oy + desc);
  sh.addColorStop(0, 'rgba(40,20,40,0)'); sh.addColorStop(1, 'rgba(40,20,40,0.22)');
  fg.fillStyle = sh; fg.fillRect(0, oy - asc * 0.25, w, hgt);

  // art: soft drop shadow, stepped extrusion, outline, face
  const [art, ag] = make();
  if (shadow) {
    ag.save(); ag.shadowColor = 'rgba(16,6,24,0.6)'; ag.shadowBlur = fs * 0.22 * dpr; ag.shadowOffsetY = fs * 0.14 * dpr;
    ag.fillStyle = NIGHT; ag.strokeStyle = NIGHT; ag.lineWidth = stroke; ag.strokeText(c, ox, oy + depth); ag.restore();
  }
  ag.strokeStyle = NIGHT; ag.fillStyle = NIGHT; ag.lineWidth = stroke;
  const steps = Math.max(2, Math.round(depth / Math.max(0.8, fs * 0.012)));
  for (let i = steps; i >= 1; i--) { const d = (depth * i) / steps; ag.strokeText(c, ox, oy + d); ag.fillText(c, ox, oy + d); }
  ag.strokeStyle = INK; ag.lineWidth = stroke; ag.strokeText(c, ox, oy);
  // a thin warm rim inside the outline
  ag.strokeStyle = part === 'sky' ? 'rgba(255,214,140,0.55)' : 'rgba(255,240,215,0.35)'; ag.lineWidth = Math.max(1, fs * 0.03); ag.strokeText(c, ox, oy - fs * 0.012);
  ag.drawImage(face, 0, 0, w, hgt);

  // glow: a blurred bright copy (drawn additively by the intro)
  const [glow, gg] = make();
  gg.shadowColor = part === 'sky' ? 'rgba(255,196,90,1)' : 'rgba(255,244,214,1)';
  gg.shadowBlur = fs * 0.3 * dpr; gg.fillStyle = part === 'sky' ? 'rgba(255,214,130,0.9)' : 'rgba(255,248,230,0.8)';
  gg.lineWidth = stroke; gg.strokeStyle = gg.fillStyle; gg.strokeText(c, ox, oy); gg.fillText(c, ox, oy);

  return { art, face, glow, ox, oy, w, h: hgt, adv: m.width };
}

/** Static wordmark on one canvas, sized for a title font size in CSS px. */
export function logoCanvas(px: number, label: string, words: [string, string, string]): HTMLCanvasElement {
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const parts: Part[] = ['stone', 'to', 'sky'];
  const gap = px * 0.17;
  const glyphs = parts.flatMap((p, wi) => [...words[wi]].map((c) => ({ p, g: glyph(c, p, px, dpr, false) })));
  let x = 0, maxUp = 0, maxDown = 0;
  const placed: { g: GlyphArt; x: number; base: number }[] = [];
  let prev: Part | null = null;
  for (const { p, g } of glyphs) {
    if (prev && prev !== p) x += gap;
    prev = p;
    const base = p === 'to' ? -px * 0.2 : 0;
    placed.push({ g, x, base });
    maxUp = Math.max(maxUp, g.oy - base); maxDown = Math.max(maxDown, g.h - g.oy + base);
    x += g.adv + px * 0.01;
  }
  const first = placed[0], last = placed[placed.length - 1];
  const left = first.g.ox, right = last.g.w - last.g.ox - last.g.adv;
  const W = x + left + Math.max(0, right), H = maxUp + maxDown;
  const cv = canvas(W * dpr, H * dpr);
  const g = cv.getContext('2d')!;
  g.scale(dpr, dpr);
  for (const p of placed) g.drawImage(p.g.art, left + p.x - p.g.ox, maxUp + p.base - p.g.oy, p.g.w, p.g.h);
  cv.style.width = W + 'px'; cv.style.height = H + 'px';
  cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', label);
  return cv;
}
