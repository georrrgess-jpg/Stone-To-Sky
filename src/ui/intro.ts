// Opening sequence, shot like a film title.
// Night over the valley with letterbox bars; dawn breaks and the painting warms into view while the camera dollies
// across the river. The eleven ages sweep past behind a light seam, each named in a lower-third caption, and a tower
// from each age rises along the bottom. "Stone" falls into place letter by letter (with dust and a small shake), the
// sun climbs behind "to" throwing god rays and a lens flare, and "Sky" rises in a dawn gradient with a halo. A
// specular sweep crosses the title, the tagline fades up, the bars open and "Tap to begin" appears.
//
// The title is painted on the canvas (see logo.ts): gradient text in CSS breaks in iOS Safari when animated.
// An invisible DOM heading keeps the layout (and the accessible name); the canvas letters are drawn on its boxes.
//
// Timeline (first launch, seconds from the first painting being ready):
//   0.0-2.6  dawn: night tint lifts, stars fade, mist thins       0.0-5.6 camera dolly across the river
//   1.6-4.25 ten age wipes, 0.25 s apart, with captions           2.1-2.6 "Stone" falls    2.55 sun rises
//   2.85-3.3 "Sky" rises        4.0 tagline     4.45 title sweep     5.3 bars open and "Tap to begin"
// Later launches play a 2.4 s version (no age sweep); reduced motion shows the final frame at once.
// A tap or key during the sequence skips to the end and goes in once loading is done.
import type { EraId } from '../types';
import { ERA_ORDER } from '../types';
import { ERAS } from '../data/eras';
import { audio } from '../audio';
import { bgPath, drawSprite, image, loaded } from '../render/assets';
import { ERA_NAME, t } from '../strings';
import { h } from './dom';
import { fontFor, glyph, titleFonts, type GlyphArt, type Part } from './logo';

export interface IntroOpts { era: EraId; reduced: boolean; short: boolean; instant: boolean; onBegin: () => void }
export interface Intro { progress(done: number, total: number): void; loaded(): void }

/** The tower that rises for each age, in timeline order (one recognisable silhouette per age). */
const LINEUP_BY_ERA: Record<EraId, string> = { stone: 'lookout', bronze: 'bow', ancient: 'bolt', norse: 'axethrower', middle: 'archer', renaissance: 'loggia', sail: 'cannon', steam: 'signalbox', jazz: 'hangar', modern: 'skyguard', future: 'laser' };
const LINEUP: string[] = ERA_ORDER.map((e) => LINEUP_BY_ERA[e]);
const ease = {
  outCubic: (x: number) => 1 - Math.pow(1 - x, 3),
  outQuint: (x: number) => 1 - Math.pow(1 - x, 5),
  inOutSine: (x: number) => -(Math.cos(Math.PI * x) - 1) / 2,
  outBack: (x: number, c = 1.5) => 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2),
};
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const canvas = (w: number, hh: number) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(hh)); return c; };

interface Letter { el: HTMLElement; c: string; part: Part; d: number; i: number; g?: GlyphArt; x: number; base: number; landed: boolean }

export function startIntro(ui: HTMLElement, o: IntroOpts): Intro {
  // automated checks: a plain loading card, gone as soon as the art is in
  if (o.instant) {
    const bar = h('i');
    const el = h('div', { class: 'intro splash plain' }, h('div', { class: 'intro-plain' }, h('b', null, t('title')), h('small', null, t('loading')), h('span', { class: 'intro-load' }, bar)));
    ui.appendChild(el);
    return {
      progress: (d, n) => { bar.style.width = Math.round((d / n) * 100) + '%'; },
      loaded: () => { o.onBegin(); el.classList.add('leaving'); setTimeout(() => el.remove(), 450); },
    };
  }
  const full = !o.short && !o.reduced;
  const K = full ? 1 : 0.42; // time scale for the title on later launches
  const DS = full ? 1 : 0.62; // duration scale for each letter's motion
  const T0 = full ? 2.1 : 0.35; // title start
  const PROMPT = o.reduced ? 0 : full ? 5.3 : 2.4;
  const SUN_T = T0 + 0.45 * K, SWEEP_T = T0 + 2.35 * K;

  // ── invisible DOM title: layout, accessible name, and the boxes the canvas letters are drawn on ──
  const letters: Letter[] = [];
  const word = (text: string, part: Part, d0: number, step: number, ...pre: HTMLElement[]) =>
    h('span', { class: 'w ' + part }, ...pre, ...[...text].map((c, i) => { const el = h('span', { class: 'l' }, c); letters.push({ el, c, part, d: d0 + i * step, i, x: 0, base: 0, landed: false }); return el; }));
  const sunAnchor = h('span', { class: 'sun', 'aria-hidden': 'true' });
  const words = t('title').split(' ');
  const ttl = h('h1', { class: 'ttl', 'aria-label': t('title') },
    word(words[0] || 'Stone', 'stone', T0, 0.085 * K), word(words[1] || 'to', 'to', T0 + 0.5 * K, 0.04 * K, sunAnchor), word(words.slice(2).join(' ') || 'Sky', 'sky', T0 + 0.75 * K, 0.11 * K));
  const stoneN = letters.filter((l) => l.part === 'stone').length;
  const tag = h('p', { class: 'intro-tag', style: `--d:${(T0 + 1.9 * K).toFixed(3)}s` }, h('span', null, t('intro.tag')));
  const eraYear = h('small'), eraName = h('b');
  const eraChip = h('p', { class: 'intro-era' }, eraYear, eraName);
  const bar = h('i');
  const loadTxt = h('small', null, t('loading'));
  const load = h('div', { class: 'intro-loading' }, loadTxt, h('span', { class: 'intro-load' }, bar));
  const tap = h('button', { class: 'intro-tap', type: 'button' }, h('span', null, t('tapToStart')));
  const skip = h('small', { class: 'intro-skip' }, t('intro.skip'));
  const flash = h('i', { class: 'intro-flash', 'aria-hidden': 'true' });
  const el = h('div', { class: 'intro splash' + (o.reduced ? ' calm done' : '') + (full ? ' full' : ' short'), role: 'dialog', 'aria-label': t('title') },
    h('canvas', { class: 'intro-cv' }), eraChip, h('div', { class: 'intro-stage' }, h('div', { class: 'ttl-box' }, ttl), tag), h('div', { class: 'intro-foot' }, load, tap), full ? skip : null, flash);
  ui.appendChild(el);
  const cv = el.querySelector('canvas') as HTMLCanvasElement;
  const ctx = cv.getContext('2d')!;

  // ── pre-rendered layers ──
  let W = 0, H = 0, dpr = 1;
  const mist = canvas(256, 256);
  { const m = mist.getContext('2d')!; const g = m.createRadialGradient(128, 128, 4, 128, 128, 127); g.addColorStop(0, 'rgba(255,248,232,0.95)'); g.addColorStop(0.55, 'rgba(255,246,228,0.5)'); g.addColorStop(1, 'rgba(255,246,228,0)'); m.fillStyle = g; m.fillRect(0, 0, 256, 256); }
  // god rays: soft wedges radiating from the centre
  const rays = canvas(768, 768);
  {
    const r = rays.getContext('2d')!, c = 384;
    const g = r.createRadialGradient(c, c, 0, c, c, c); g.addColorStop(0, 'rgba(255,238,190,0.9)'); g.addColorStop(0.35, 'rgba(255,226,160,0.35)'); g.addColorStop(1, 'rgba(255,220,150,0)');
    r.fillStyle = g;
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2 + Math.sin(i * 7.3) * 0.08, w = 0.035 + ((i * 37) % 10) / 160;
      r.globalAlpha = 0.35 + ((i * 53) % 10) / 16;
      r.beginPath(); r.moveTo(c, c); r.arc(c, c, c * (0.7 + ((i * 29) % 10) / 33), a - w, a + w); r.closePath(); r.fill();
    }
  }
  // sun: halo and bright disc
  const sunArt = canvas(256, 256);
  {
    const s = sunArt.getContext('2d')!;
    let g = s.createRadialGradient(128, 128, 0, 128, 128, 128); g.addColorStop(0, 'rgba(255,240,200,0.95)'); g.addColorStop(0.22, 'rgba(255,214,120,0.7)'); g.addColorStop(0.5, 'rgba(255,180,90,0.18)'); g.addColorStop(1, 'rgba(255,170,80,0)');
    s.fillStyle = g; s.fillRect(0, 0, 256, 256);
    g = s.createRadialGradient(120, 118, 4, 128, 128, 40); g.addColorStop(0, '#fffdf2'); g.addColorStop(0.6, '#ffe58f'); g.addColorStop(1, '#ffc24a');
    s.fillStyle = g; s.beginPath(); s.arc(128, 128, 38, 0, Math.PI * 2); s.fill();
  }
  let vignette: HTMLCanvasElement | null = null;
  const vig = () => {
    if (vignette) return vignette;
    const v = canvas(W / 2, H / 2);
    const c = v.getContext('2d')!, g = c.createRadialGradient(v.width / 2, v.height * 0.42, Math.min(v.width, v.height) * 0.22, v.width / 2, v.height * 0.5, Math.max(v.width, v.height) * 0.72);
    g.addColorStop(0, 'rgba(30,16,38,0)'); g.addColorStop(1, 'rgba(30,16,38,0.7)'); c.fillStyle = g; c.fillRect(0, 0, v.width, v.height);
    return (vignette = v);
  };
  let sheen: HTMLCanvasElement | null = null;
  let fsz = 80;
  let tb = { x: 0, y: 0, w: 1, h: 1 }; // title bounds, CSS px
  let sun = { x: 0, y: 0, r: 30 };

  // pollen near the ground, embers rising around the title once "Sky" lights up, stars before dawn
  const motes = o.reduced ? [] : Array.from({ length: 56 }, (_, i) => ({ x: Math.random(), y: 0.35 + Math.random() * 0.65, s: 0.6 + Math.random() * 1.8, v: 0.008 + Math.random() * 0.02, p: Math.random() * 6.28, ember: i % 4 === 0, z: 0.4 + Math.random() * 0.9 }));
  const stars = full ? Array.from({ length: 60 }, () => ({ x: Math.random(), y: Math.random() * 0.6, s: 0.4 + Math.random() * 1.2, p: Math.random() * 6.28 })) : [];
  const dust: { x: number; y: number; vx: number; vy: number; t: number; s: number }[] = [];

  const order: EraId[] = full ? [...ERA_ORDER] : [o.era];
  const WIPE0 = 1.6, WIPE_DUR = 0.4, WIPE_GAP = (4.25 - WIPE0 - WIPE_DUR) / Math.max(1, ERA_ORDER.length - 2), SETTLE = WIPE0 + (ERA_ORDER.length - 2) * WIPE_GAP + WIPE_DUR;
  const pan = (tt: number) => (full ? 0.1 + 0.78 * ease.inOutSine(clamp01(tt / 5.6)) : 0.42 + 0.12 * ease.inOutSine(clamp01(tt / 2.6)));
  const zoom = (tt: number) => (full ? 1.3 - 0.17 * ease.outCubic(clamp01(tt / 4.6)) : 1.18 - 0.05 * ease.outCubic(clamp01(tt / 2.4))) + (o.reduced ? 0 : 0.008 * Math.sin(tt * 0.35));

  // ── layout: canvas size, letter art and positions from the DOM boxes ──
  const fit = () => {
    const r = el.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    vignette = null;
    const px = parseFloat(getComputedStyle(ttl).fontSize) || 80;
    fsz = px;
    const meas = canvas(4, 4).getContext('2d')!;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const l of letters) {
      const b = l.el.getBoundingClientRect();
      meas.font = fontFor(l.part, px);
      const m = meas.measureText(l.c), fs = l.part === 'to' ? px * 0.5 : px;
      const fa = m.fontBoundingBoxAscent || fs * 0.9, fd = m.fontBoundingBoxDescent || fs * 0.22;
      l.g = glyph(l.c, l.part, px, dpr);
      l.x = b.left - r.left; l.base = b.top - r.top + (b.height - (fa + fd)) / 2 + fa;
      x0 = Math.min(x0, l.x - l.g.ox); x1 = Math.max(x1, l.x - l.g.ox + l.g.w); y0 = Math.min(y0, l.base - l.g.oy); y1 = Math.max(y1, l.base - l.g.oy + l.g.h);
    }
    tb = { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
    sheen = canvas(tb.w * dpr, tb.h * dpr);
    const s = sunAnchor.getBoundingClientRect();
    sun = { x: s.left - r.left + s.width / 2, y: s.top - r.top + s.height / 2, r: Math.max(12, s.width / 2) };
    if (o.reduced || !running) draw(clock);
  };

  const paint = (era: EraId, tt: number, alpha: number) => {
    const im = image(bgPath(era));
    if (!loaded(im) || alpha <= 0) return false;
    const z = o.reduced ? 1.08 : zoom(tt), k = Math.max(W / im.naturalWidth, H / im.naturalHeight) * z;
    const dw = im.naturalWidth * k, dh = im.naturalHeight * k;
    const x = -(dw - W) * (o.reduced ? 0.5 : pan(tt)), y = -(dh - H) * 0.42;
    ctx.globalAlpha = alpha;
    ctx.drawImage(im, x, y, dw, dh);
    ctx.globalAlpha = 1;
    return true;
  };
  const wipe = (era: EraId, tt: number, p: number) => {
    // a slanted seam of light sweeping left to right reveals the next age
    const slant = H * 0.35, edge = -slant + (W + slant * 2) * ease.inOutSine(p);
    ctx.save();
    ctx.beginPath(); ctx.moveTo(-10, -10); ctx.lineTo(edge + slant, -10); ctx.lineTo(edge - slant, H + 10); ctx.lineTo(-10, H + 10); ctx.closePath(); ctx.clip();
    paint(era, tt, 1);
    ctx.restore();
    const len = Math.hypot(H, 2 * slant), nx = H / len, ny = (2 * slant) / len, bw = 70;
    const band = ctx.createLinearGradient(edge - nx * bw, H / 2 - ny * bw, edge + nx * bw, H / 2 + ny * bw);
    const a = 0.75 * Math.sin(p * Math.PI);
    band.addColorStop(0, 'rgba(255,226,170,0)'); band.addColorStop(0.42, `rgba(255,226,170,${(a * 0.4).toFixed(3)})`); band.addColorStop(0.5, `rgba(255,248,225,${a.toFixed(3)})`); band.addColorStop(0.58, `rgba(255,226,170,${(a * 0.4).toFixed(3)})`); band.addColorStop(1, 'rgba(255,226,170,0)');
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = band;
    ctx.beginPath(); ctx.moveTo(edge + slant - bw * 1.4, -10); ctx.lineTo(edge + slant + bw * 1.4, -10); ctx.lineTo(edge - slant + bw * 1.4, H + 10); ctx.lineTo(edge - slant - bw * 1.4, H + 10); ctx.closePath(); ctx.fill();
    ctx.restore();
  };
  let lastEraLabel = '';
  const setEra = (e: EraId | '') => {
    const s = e ? e : '';
    if (s === lastEraLabel) return;
    lastEraLabel = s;
    const swap = !!s && eraChip.classList.contains('on');
    if (e) { eraYear.textContent = ERAS[e].year; eraName.textContent = ERA_NAME[e]; }
    if (swap) { const odd = eraChip.classList.contains('ta'); eraChip.classList.toggle('ta', !odd); eraChip.classList.toggle('tb', odd); return; }
    eraChip.classList.remove('on', 'ta', 'tb'); void eraChip.offsetWidth; if (s) eraChip.classList.add('on');
  };

  // ── letter motion ──
  const landAt = (l: Letter) => l.d + 0.55 * 0.5 * DS;
  const pose = (l: Letter, tt: number) => {
    const fs = fsz;
    if (o.reduced) return { y: 0, sx: 1, sy: 1, a: 1, glow: l.part === 'sky' ? 0.5 : 0 };
    if (l.part === 'stone') {
      const dur = 0.5 * DS, p = (tt - l.d) / dur;
      if (p <= 0) return null;
      const f = p / 0.55;
      if (f < 1) return { y: -(1 - f * f) * fs * 0.9, sx: 0.96, sy: 1.06, a: clamp01(f * 2.4), glow: 0 };
      const r = clamp01((p - 0.55) / 0.45), sq = Math.pow(1 - r, 3), since = tt - landAt(l);
      return { y: -Math.sin(r * Math.PI) * fs * 0.05 * (1 - r), sx: 1 + 0.1 * sq, sy: 1 - 0.13 * sq, a: 1, glow: Math.max(0, 1 - since / 0.4) * 0.8 };
    }
    if (l.part === 'to') {
      const p = clamp01((tt - l.d) / (0.45 * DS));
      if (p <= 0) return null;
      const e = ease.outBack(p, 1.8);
      return { y: (1 - e) * fs * 0.15, sx: 0.5 + 0.5 * e, sy: 0.5 + 0.5 * e, a: clamp01(p * 2.5), glow: 0 };
    }
    const p = clamp01((tt - l.d) / (0.75 * DS));
    if (p <= 0) return null;
    const e = ease.outBack(p, 1.6), s = 0.7 + 0.3 * e;
    const breathe = 0.5 + 0.12 * Math.sin(tt * 2.1 + l.i * 0.9);
    return { y: (1 - e) * fs * 0.55, sx: s, sy: s, a: clamp01(p * 3), glow: p < 0.6 ? p / 0.6 : 1 - (1 - breathe) * clamp01((p - 0.6) / 0.4) };
  };
  const sweep = (tt: number) => {
    if (o.reduced) return -1;
    const d = 0.95 * Math.max(0.7, K);
    let s = (tt - SWEEP_T) / d;
    if (s > 0 && s < 1) return s;
    if (readyAt !== null) { const k = Math.floor((tt - readyAt - 1.4) / 5.5); if (k >= 0) { s = (tt - (readyAt + 1.4 + k * 5.5)) / 1.1; if (s > 0 && s < 1) return s; } }
    return -1;
  };

  let lastTT = 0;
  function draw(tt: number) {
    const dt = Math.max(0, Math.min(0.05, tt - lastTT)); lastTT = tt;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#1e1126'; ctx.fillRect(0, 0, W, H);
    // shake as "Stone" lands (the last letter hits hardest)
    let amp = 0;
    if (full) letters.forEach((l, i) => { if (l.part !== 'stone') return; const s = tt - landAt(l); if (s > 0 && s < 0.3) amp += (i === stoneN - 1 ? 3.2 : 1.1) * (1 - s / 0.3); });
    const shx = amp ? Math.sin(tt * 91) * amp : 0, shy = amp ? Math.cos(tt * 73) * amp * 0.7 : 0;
    ctx.setTransform(dpr, 0, 0, dpr, shx * dpr, shy * dpr);

    const fade = o.reduced ? 1 : ease.outCubic(clamp01(tt / (full ? 1.4 : 0.6)));
    let base: EraId = order[0];
    if (full) {
      for (let i = 1; i < order.length; i++) if (tt >= WIPE0 + (i - 1) * WIPE_GAP + WIPE_DUR) base = order[i];
      paint(base, tt, fade);
      let label: EraId | '' = tt > 0.5 && tt < WIPE0 ? order[0] : '';
      for (let i = 1; i < order.length; i++) {
        const s = WIPE0 + (i - 1) * WIPE_GAP, p = (tt - s) / WIPE_DUR;
        if (p > 0 && p < 1) wipe(order[i], tt, p);
        if (tt >= s && tt < SETTLE) label = order[i];
      }
      if (tt >= SETTLE && o.era !== base) paint(o.era, tt, ease.inOutSine(clamp01((tt - SETTLE) / 0.7)));
      setEra(label);
    } else paint(o.era, tt, fade);

    // dawn: a night tint that lifts, with stars fading out
    const dawn = o.reduced ? 1 : ease.outCubic(clamp01(tt / (full ? 2.8 : 1)));
    if (dawn < 1) {
      ctx.fillStyle = `rgba(24,14,48,${(0.72 * (1 - dawn)).toFixed(3)})`; ctx.fillRect(-10, -10, W + 20, H + 20);
      ctx.fillStyle = '#fff6dc';
      for (const s of stars) { const a = (1 - dawn) * (0.5 + 0.5 * Math.sin(tt * 3 + s.p)); if (a < 0.03) continue; ctx.globalAlpha = a; ctx.fillRect(s.x * W, s.y * H, s.s, s.s); }
      ctx.globalAlpha = 1;
    }
    // mist: two layers drifting at different speeds, thinning as the morning clears
    if (!o.reduced) {
      const thick = full ? 1 - 0.82 * ease.inOutSine(clamp01(tt / 2.4)) : 0.5 - 0.35 * clamp01(tt / 1.2);
      for (let i = 0; i < 7; i++) {
        const layer = i % 2, sp = layer ? 26 : 11, w = W * (0.9 + (i % 3) * 0.3), hh = H * (0.35 + (i % 2) * 0.15);
        const x = ((i * 0.37 * W + tt * sp * (layer ? 1.6 : 1)) % (W + w)) - w * 0.6, y = H * (0.25 + (i % 4) * 0.19) - hh / 2;
        ctx.globalAlpha = thick * (layer ? 0.32 : 0.42);
        ctx.drawImage(mist, x, y, w, hh);
      }
      ctx.globalAlpha = 1;
    }

    // sun behind "to": warm light over the picture, god rays, halo
    const sp = o.reduced ? 1 : ease.outCubic(clamp01((tt - SUN_T) / (1.1 * DS)));
    const sx = sun.x, sy = sun.y + (1 - sp) * sun.r * 3;
    if (sp > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const warm = ctx.createRadialGradient(sx, sy, 0, sx, sy, Math.max(W, H) * 0.75);
      warm.addColorStop(0, `rgba(255,190,110,${(0.14 * sp).toFixed(3)})`); warm.addColorStop(1, 'rgba(255,170,90,0)');
      ctx.fillStyle = warm; ctx.fillRect(-10, -10, W + 20, H + 20);
      const R = Math.max(W, H) * 1.15;
      ctx.translate(sx, sy); ctx.rotate(tt * 0.05);
      ctx.globalAlpha = 0.1 * sp; ctx.drawImage(rays, -R, -R, R * 2, R * 2);
      ctx.rotate(-tt * 0.11); ctx.globalAlpha = 0.06 * sp; ctx.drawImage(rays, -R * 0.8, -R * 0.8, R * 1.6, R * 1.6);
      ctx.restore();
      const sr = sun.r * 2.6;
      ctx.globalAlpha = sp * 0.9; ctx.drawImage(sunArt, sx - sr, sy - sr, sr * 2, sr * 2); ctx.globalAlpha = 1;
    }

    // a tower from each age rises along the bottom, above the lower letterbox bar
    const barH = o.reduced ? 0 : H * (full ? 0.1 : 0.07) * (1 - ease.inOutSine(readyAt === null ? 0 : clamp01((tt - readyAt) / 0.9)));
    const n = LINEUP.length, gap0 = W / (n + 1.8), th = Math.min(H * 0.19, 92, gap0 * 1.05), gap = Math.min(gap0, th * 1.25), row0 = W / 2 - gap * (n - 1) / 2, px = o.reduced ? 0 : -(pan(tt) - 0.5) * 36;
    const ground = H - barH - 4;
    for (let i = 0; i < n; i++) {
      const at = full ? WIPE0 - 0.25 + (i - 1) * WIPE_GAP + (i === 0 ? 0.05 : 0) : 0.3 + i * (0.49 / (n - 1));
      const p = o.reduced ? 1 : clamp01((tt - at) / 0.55);
      if (p <= 0) continue;
      const x = row0 + gap * i + px, y = ground + (1 - ease.outBack(p)) * th * 0.9;
      ctx.globalAlpha = clamp01(p * 1.6) * 0.45;
      ctx.fillStyle = '#22122a'; ctx.beginPath(); ctx.ellipse(x, ground - 2, th * 0.34, th * 0.07, 0, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = clamp01(p * 1.6);
      drawSprite(ctx, LINEUP[i], x, y, th * 0.95, th);
    }
    ctx.globalAlpha = 1;

    // motes and embers
    const sky = clamp01((tt - (T0 + 0.8 * K)) / 0.8);
    for (const m of motes) {
      const life = (m.p + tt * m.v * 6) % 1;
      const x = ((m.x + tt * m.v * m.z + Math.sin(tt * 1.3 + m.p) * 0.01) % 1) * W + px * m.z;
      const y = (m.ember ? 0.62 - life * 0.42 : m.y - life * 0.12) * H;
      const a = Math.sin(life * Math.PI) * (m.ember ? sky : 0.8) * fade;
      if (a <= 0.02) continue;
      ctx.globalAlpha = a;
      ctx.fillStyle = m.ember ? '#ffb347' : '#fff3c4';
      ctx.beginPath(); ctx.arc(x, y, m.s * (m.ember ? 1.3 : 1) * m.z, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // title letters
    for (const l of letters) {
      if (!l.g) continue;
      const q = pose(l, tt);
      if (!q) continue;
      if (l.part === 'stone' && !l.landed && tt >= landAt(l)) {
        l.landed = true;
        if (tt - landAt(l) < 0.12 && !o.reduced) for (let k = 0; k < 7; k++) dust.push({ x: l.x + l.g.adv * (0.1 + Math.random() * 0.8), y: l.base, vx: (Math.random() - 0.5) * 70, vy: -12 - Math.random() * 26, t: 0, s: fsz * (0.12 + Math.random() * 0.14) });
      }
      const g = l.g, cx = l.x + g.adv / 2;
      ctx.save();
      ctx.translate(cx, l.base + q.y); ctx.scale(q.sx, q.sy);
      ctx.globalAlpha = q.a;
      ctx.drawImage(g.art, -g.adv / 2 - g.ox, -g.oy, g.w, g.h);
      if (q.glow > 0.01) { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = q.a * q.glow * (l.part === 'sky' ? 0.42 : 0.6); ctx.drawImage(g.glow, -g.adv / 2 - g.ox, -g.oy, g.w, g.h); }
      ctx.restore();
    }
    // dust from the landings
    for (let i = dust.length - 1; i >= 0; i--) {
      const d = dust[i];
      d.t += dt; d.x += d.vx * dt; d.y += d.vy * dt; d.vy += 18 * dt; d.vx *= 0.97;
      if (d.t > 0.9) { dust.splice(i, 1); continue; }
      ctx.globalAlpha = 0.5 * (1 - d.t / 0.9);
      const s = d.s * (1 + d.t * 1.6);
      ctx.drawImage(mist, d.x - s, d.y - s * 0.6, s * 2, s * 1.2);
    }
    ctx.globalAlpha = 1;

    // specular sweep across the letters
    const sw = sweep(tt);
    if (sw > 0 && sheen) {
      const s = sheen.getContext('2d')!;
      s.setTransform(dpr, 0, 0, dpr, -tb.x * dpr, -tb.y * dpr);
      s.globalCompositeOperation = 'source-over'; s.clearRect(tb.x, tb.y, tb.w, tb.h);
      for (const l of letters) if (l.g) s.drawImage(l.g.face, l.x - l.g.ox, l.base - l.g.oy, l.g.w, l.g.h);
      s.globalCompositeOperation = 'source-in';
      const c = tb.x - tb.w * 0.3 + tb.w * 1.6 * ease.inOutSine(sw), bw = Math.max(30, tb.w * 0.09);
      const g = s.createLinearGradient(c - bw, tb.y, c + bw, tb.y + tb.h * 0.5);
      g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,250,0.95)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      s.fillStyle = g; s.fillRect(tb.x, tb.y, tb.w, tb.h);
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.85 * Math.sin(sw * Math.PI); ctx.drawImage(sheen, tb.x, tb.y, tb.w, tb.h); ctx.restore();
    }

    // lens flare from the sun towards the centre, and a light sweep over the whole frame
    if (!o.reduced) {
      const fl = clamp01((tt - SUN_T - 0.7 * DS) / 0.7) * (0.85 + 0.15 * Math.sin(tt * 1.7));
      if (fl > 0.01) {
        const vx = W / 2 - sx, vy = H * 0.55 - sy, m = Math.min(W, H);
        const parts: [number, number, string, number][] = [[0.55, 0.035, '255,220,150', 0.16], [1.0, 0.07, '150,230,235', 0.08], [1.35, 0.02, '255,240,200', 0.22], [1.7, 0.11, '255,190,120', 0.06], [2.05, 0.045, '170,240,230', 0.1]];
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        for (const [k, r, col, a] of parts) {
          const fx = sx + vx * k, fy = sy + vy * k, rr = r * m;
          const g = ctx.createRadialGradient(fx, fy, 0, fx, fy, rr);
          g.addColorStop(0, `rgba(${col},${(a * fl).toFixed(3)})`); g.addColorStop(0.75, `rgba(${col},${(a * fl * 0.6).toFixed(3)})`); g.addColorStop(1, `rgba(${col},0)`);
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(fx, fy, rr, 0, Math.PI * 2); ctx.fill();
        }
        // a thin horizontal streak through the sun
        const st = ctx.createLinearGradient(sx - W * 0.4, 0, sx + W * 0.4, 0);
        st.addColorStop(0, 'rgba(255,220,160,0)'); st.addColorStop(0.5, `rgba(255,236,200,${(0.22 * fl).toFixed(3)})`); st.addColorStop(1, 'rgba(255,220,160,0)');
        ctx.fillStyle = st; ctx.fillRect(sx - W * 0.4, sy - 1.5, W * 0.8, 3);
        ctx.restore();
      }
      const ls = (tt - (T0 + 2.25 * K)) / (0.9 * Math.max(0.6, K));
      if (ls > 0 && ls < 1) {
        const cx = -W * 0.3 + W * 1.6 * ease.inOutSine(ls), g = ctx.createLinearGradient(cx - W * 0.18, 0, cx + W * 0.18, H * 0.4);
        g.addColorStop(0, 'rgba(255,245,220,0)'); g.addColorStop(0.5, `rgba(255,245,220,${(0.18 * Math.sin(ls * Math.PI)).toFixed(3)})`); g.addColorStop(1, 'rgba(255,245,220,0)');
        ctx.fillStyle = g; ctx.fillRect(-10, -10, W + 20, H + 20);
      }
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.drawImage(vig(), 0, 0, W, H);
    // letterbox bars with a thin gold edge
    if (barH > 0.5) {
      ctx.fillStyle = '#0f0814'; ctx.fillRect(0, 0, W, barH); ctx.fillRect(0, H - barH, W, barH);
      const edge = ctx.createLinearGradient(0, 0, W, 0);
      edge.addColorStop(0, 'rgba(246,185,59,0)'); edge.addColorStop(0.5, 'rgba(246,185,59,0.45)'); edge.addColorStop(1, 'rgba(246,185,59,0)');
      ctx.fillStyle = edge; ctx.fillRect(0, barH - 1, W, 1); ctx.fillRect(0, H - barH, W, 1);
    }
  }

  // clock: starts once the first painting is ready (or after 1.2 s), so the fade is never wasted on an empty frame
  let clock = 0, running = !o.reduced, started = false, last = 0, isLoaded = false, ready = false, wantBegin = false, gone = false;
  let readyAt: number | null = null;
  const firstIm = image(bgPath(order[0]));
  const t0 = performance.now();
  const showPrompt = () => { if (ready || !isLoaded) return; ready = true; readyAt = clock; el.classList.add('ready'); };
  const toEnd = () => {
    for (const l of letters) l.landed = true;
    clock = Math.max(clock, full ? 6 : 3);
    el.classList.add('done', 'go'); started = true;
    if (full) setEra('');
  };
  const begin = () => {
    if (gone) return;
    gone = true;
    o.onBegin();
    el.classList.add('leaving');
    // keep drawing through the exit so the light and embers stay alive under the fade
    setTimeout(() => { running = false; el.remove(); }, o.reduced ? 120 : 900);
  };
  const tick = (now: number) => {
    if (!el.isConnected) return;
    if (!started) { if (loaded(firstIm) || now - t0 > 1200) { started = true; last = now; el.classList.add('go'); } }
    else { clock += Math.min(0.05, (now - last) / 1000); last = now; }
    if (clock >= PROMPT) showPrompt();
    draw(clock);
    if (running) requestAnimationFrame(tick);
  };
  // the browser still sends a click after the tap that began the game; it must not land on the valley that just opened
  const swallowClick = () => {
    const eat = (ev: Event) => { ev.stopPropagation(); ev.preventDefault(); done(); };
    const done = () => { window.removeEventListener('click', eat, true); window.removeEventListener('pointerup', later, true); window.removeEventListener('pointercancel', later, true); };
    const later = () => setTimeout(done, 400);
    window.addEventListener('click', eat, true);
    window.addEventListener('pointerup', later, true);
    window.addEventListener('pointercancel', later, true);
    setTimeout(done, 4000);
  };
  const onTap = (e: Event) => {
    if (gone) return;
    e.preventDefault();
    if (e.type === 'pointerdown') swallowClick();
    audio.init(); // the tap is the user gesture that unlocks audio
    if (ready || isLoaded) { begin(); return; }
    toEnd(); wantBegin = true; // still loading: jump to the finished title and go in when ready
    if (!running) draw(clock);
  };
  el.addEventListener('pointerdown', onTap);
  const onKey = (e: KeyboardEvent) => { if (!el.isConnected) { window.removeEventListener('keydown', onKey); return; } if (e.key === 'Tab') return; onTap(e); };
  window.addEventListener('keydown', onKey);
  window.addEventListener('resize', () => { if (el.isConnected) fit(); });
  fit();
  titleFonts().then(() => { if (el.isConnected) fit(); });
  if (o.reduced) { el.classList.add('go'); clock = 9; draw(clock); if (!loaded(firstIm)) firstIm.addEventListener('load', () => draw(clock), { once: true }); }
  else requestAnimationFrame(tick);
  if (full) setTimeout(() => skip.classList.add('on'), 900);

  return {
    progress: (d, n) => { const p = Math.round((d / n) * 100); bar.style.width = p + '%'; loadTxt.textContent = t('loading') + '  ' + p + '%'; },
    loaded: () => {
      isLoaded = true;
      el.classList.add('loaded');
      if (o.reduced) { draw(clock); showPrompt(); }
      else if (clock >= PROMPT) showPrompt();
      if (wantBegin) begin();
    },
  };
}
