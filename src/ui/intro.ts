// Opening sequence: the valley painting fades in through morning mist, the camera slides across the river, the eleven
// ages sweep past while a tower from each age rises along the bottom, and the title assembles from carved stone to
// glowing sky. Then "Tap to begin" (which also starts the audio). Loading progress stays visible underneath.
//
// Timeline (first launch, seconds from the first painting being ready):
//   0.0-1.4  valley fades in, mist thins          0.0-5.6  camera pans across the river, slow push out
//   1.6-4.25 ten wipes, 0.25 s apart: Bronze Age ... Future (a tower from each age rises as its age passes)
//   2.1-2.6  "Stone" letters drop in               2.6 "to" + rising sun     2.8-3.3 "Sky" letters rise and glow
//   4.25-4.95 painting settles back on your age    4.0 tagline     4.5-5.3 light sweep and logo shine
//   5.3      "Tap to begin" (or as soon as loading finishes, if later)
// Later launches play a 2.4 s version (no age sweep); reduced motion shows the final frame at once.
// A tap or key during the sequence skips straight into the game once loading is done.
import type { EraId } from '../types';
import { ERA_ORDER } from '../types';
import { ERAS } from '../data/eras';
import { audio } from '../audio';
import { bgPath, drawSprite, image, loaded } from '../render/assets';
import { ERA_NAME, t } from '../strings';
import { h } from './dom';

export interface IntroOpts { era: EraId; reduced: boolean; short: boolean; instant: boolean; onBegin: () => void }
export interface Intro { progress(done: number, total: number): void; loaded(): void }

/** The tower that rises for each age, in timeline order (one recognisable silhouette per age). */
const LINEUP_BY_ERA: Record<EraId, string> = { stone: 'lookout', bronze: 'bow', ancient: 'bolt', norse: 'axethrower', middle: 'archer', renaissance: 'loggia', sail: 'cannon', steam: 'signalbox', jazz: 'hangar', modern: 'skyguard', future: 'laser' };
const LINEUP: string[] = ERA_ORDER.map((e) => LINEUP_BY_ERA[e]);
const ease = {
  outCubic: (x: number) => 1 - Math.pow(1 - x, 3),
  inOutSine: (x: number) => -(Math.cos(Math.PI * x) - 1) / 2,
  outBack: (x: number) => { const c = 1.5; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); },
};
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** Title letters: each has an ink/shadow layer behind a gradient face. */
function word(text: string, cls: string, d0: number, step: number): HTMLElement {
  return h('span', { class: 'w ' + cls }, [...text].map((c, i) => h('span', { class: 'l', style: `--d:${(d0 + i * step).toFixed(3)}s` }, h('span', { class: 'sh', 'aria-hidden': 'true' }, c), h('span', { class: 'fc' }, c))));
}

export function startIntro(ui: HTMLElement, o: IntroOpts): Intro {
  // automated checks: a plain loading card, gone as soon as the art is in (the old behaviour)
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
  const T0 = full ? 2.1 : 0.35; // title start
  const PROMPT = o.reduced ? 0 : full ? 5.3 : 2.4;
  const cv = h('canvas', { class: 'intro-cv' });
  const ttlKids = () => [word('Stone', 'stone', T0, 0.075 * K), h('span', { class: 'w to', style: `--d:${(T0 + 0.5 * K).toFixed(3)}s` }, h('span', { class: 'sun', 'aria-hidden': 'true', html: '<svg viewBox="-50 -50 100 100"><g class="rays">' + Array.from({ length: 12 }, (_, i) => `<path d="M0 -46 L5 -30 L-5 -30 Z" transform="rotate(${i * 30})"/>`).join('') + '</g><circle r="22"/></svg>' }), h('span', { class: 'sh' }, 'to'), h('span', { class: 'fc' }, 'to')), word('Sky', 'sky', T0 + 0.7 * K, 0.1 * K)];
  const ttl = h('h1', { class: 'ttl', 'aria-label': t('title') }, ttlKids());
  const shine = h('div', { class: 'ttl ttl-shine', 'aria-hidden': 'true', style: `--d:${(T0 + 2.45 * K).toFixed(3)}s` }, ttlKids());
  const glow = h('i', { class: 'intro-glow', style: `--d:${(T0 + 0.75 * K).toFixed(3)}s` });
  const tag = h('p', { class: 'intro-tag', style: `--d:${(T0 + 1.9 * K).toFixed(3)}s` }, t('intro.tag'));
  const eraChip = h('p', { class: 'intro-era' });
  const bar = h('i');
  const loadTxt = h('small', null, t('loading'));
  const load = h('div', { class: 'intro-loading' }, loadTxt, h('span', { class: 'intro-load' }, bar));
  const tap = h('button', { class: 'intro-tap', type: 'button' }, h('span', null, t('tapToStart')));
  const skip = h('small', { class: 'intro-skip' }, t('intro.skip'));
  const el = h('div', { class: 'intro splash' + (o.reduced ? ' calm done' : '') + (full ? ' full' : ' short'), role: 'dialog', 'aria-label': t('title') },
    cv, eraChip, h('div', { class: 'intro-stage' }, glow, h('div', { class: 'ttl-box' }, ttl, shine), tag), h('div', { class: 'intro-foot' }, load, tap), full ? skip : null);
  ui.appendChild(el);

  const ctx = cv.getContext('2d')!;
  let W = 0, H = 0, dpr = 1;
  const fit = () => {
    const r = el.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    vignette = null;
    if (o.reduced || !running) draw(clock);
  };
  // pre-rendered soft layers
  const mist = document.createElement('canvas'); mist.width = 256; mist.height = 256;
  { const m = mist.getContext('2d')!; const g = m.createRadialGradient(128, 128, 4, 128, 128, 127); g.addColorStop(0, 'rgba(255,248,232,0.95)'); g.addColorStop(0.55, 'rgba(255,246,228,0.5)'); g.addColorStop(1, 'rgba(255,246,228,0)'); m.fillStyle = g; m.fillRect(0, 0, 256, 256); }
  let vignette: HTMLCanvasElement | null = null;
  const vig = () => {
    if (vignette) return vignette;
    const v = document.createElement('canvas'); v.width = Math.round(W / 2); v.height = Math.round(H / 2);
    const c = v.getContext('2d')!, g = c.createRadialGradient(v.width / 2, v.height * 0.42, Math.min(v.width, v.height) * 0.25, v.width / 2, v.height * 0.5, Math.max(v.width, v.height) * 0.75);
    g.addColorStop(0, 'rgba(43,26,51,0)'); g.addColorStop(1, 'rgba(43,26,51,0.62)'); c.fillStyle = g; c.fillRect(0, 0, v.width, v.height);
    return (vignette = v);
  };
  // pollen near the ground, embers around the title once "Sky" lights up
  const motes = o.reduced ? [] : Array.from({ length: 64 }, (_, i) => ({ x: Math.random(), y: 0.35 + Math.random() * 0.65, s: 0.6 + Math.random() * 1.8, v: 0.008 + Math.random() * 0.02, p: Math.random() * 6.28, ember: i % 4 === 0, z: 0.4 + Math.random() * 0.9 }));

  const order: EraId[] = full ? [...ERA_ORDER] : [o.era];
  // the ten wipes end at the same moment for any number of ages (eleven ages: 0.25 s apart)
  const WIPE0 = 1.6, WIPE_DUR = 0.4, WIPE_GAP = (4.25 - WIPE0 - WIPE_DUR) / Math.max(1, ERA_ORDER.length - 2), SETTLE = WIPE0 + (ERA_ORDER.length - 2) * WIPE_GAP + WIPE_DUR;
  const pan = (tt: number) => (full ? 0.1 + 0.78 * ease.inOutSine(clamp01(tt / 5.6)) : 0.42 + 0.12 * ease.inOutSine(clamp01(tt / 2.6)));
  const zoom = (tt: number) => (full ? 1.3 - 0.17 * ease.outCubic(clamp01(tt / 4.6)) : 1.18 - 0.05 * ease.outCubic(clamp01(tt / 2.4)));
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
    // a slanted edge sweeping left to right, with a warm light band on it
    const slant = H * 0.35, edge = -slant + (W + slant * 2) * ease.inOutSine(p);
    ctx.save();
    ctx.beginPath(); ctx.moveTo(-10, -10); ctx.lineTo(edge + slant, -10); ctx.lineTo(edge - slant, H + 10); ctx.lineTo(-10, H + 10); ctx.closePath(); ctx.clip();
    paint(era, tt, 1);
    ctx.restore();
    // the band follows the slanted edge: its gradient runs across the edge line
    const len = Math.hypot(H, 2 * slant), nx = H / len, ny = (2 * slant) / len, bw = 56;
    const band = ctx.createLinearGradient(edge - nx * bw, H / 2 - ny * bw, edge + nx * bw, H / 2 + ny * bw);
    band.addColorStop(0, 'rgba(255,236,190,0)'); band.addColorStop(0.5, `rgba(255,240,205,${(0.6 * Math.sin(p * Math.PI)).toFixed(3)})`); band.addColorStop(1, 'rgba(255,236,190,0)');
    ctx.fillStyle = band;
    ctx.beginPath(); ctx.moveTo(edge + slant - bw * 1.4, -10); ctx.lineTo(edge + slant + bw * 1.4, -10); ctx.lineTo(edge - slant + bw * 1.4, H + 10); ctx.lineTo(edge - slant - bw * 1.4, H + 10); ctx.closePath(); ctx.fill();
  };
  let lastEraLabel = '';
  const setEra = (e: EraId | '') => {
    const s = e ? ERAS[e].year + '  ·  ' + ERA_NAME[e] : '';
    if (s === lastEraLabel) return;
    lastEraLabel = s;
    const swap = !!s && eraChip.classList.contains('on');
    eraChip.textContent = s;
    if (swap) { // ages change every 0.25 s: swap the text with a small nudge at full opacity instead of fading in again
      const odd = eraChip.classList.contains('ta');
      eraChip.classList.toggle('ta', !odd); eraChip.classList.toggle('tb', odd);
      return;
    }
    eraChip.classList.remove('on', 'ta', 'tb'); void eraChip.offsetWidth; if (s) eraChip.classList.add('on');
  };
  function draw(tt: number) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#2b1a33'; ctx.fillRect(0, 0, W, H);
    const fade = o.reduced ? 1 : ease.outCubic(clamp01(tt / (full ? 1.4 : 0.6)));
    // base painting, then the age wipes, then settle back on the player's age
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
    // mist: two layers drifting at different speeds (parallax), thinning as the morning clears
    if (!o.reduced) {
      const thick = full ? 1 - 0.82 * ease.inOutSine(clamp01(tt / 2.4)) : 0.5 - 0.35 * clamp01(tt / 1.2);
      for (let i = 0; i < 7; i++) {
        const layer = i % 2, sp = layer ? 26 : 11, w = W * (0.7 + (i % 3) * 0.25), hh = H * (0.45 + (i % 2) * 0.2);
        const x = ((i * 0.37 * W + tt * sp * (layer ? 1.6 : 1)) % (W + w)) - w * 0.6, y = H * (0.25 + (i % 4) * 0.19) - hh / 2;
        ctx.globalAlpha = thick * (layer ? 0.55 : 0.75);
        ctx.drawImage(mist, x, y, w, hh);
      }
      ctx.globalAlpha = 1;
    }
    // a tower from each age rises along the bottom as its age passes
    const n = LINEUP.length, gap0 = W / (n + 1.8), th = Math.min(H * 0.2, 96, gap0 * 1.05), gap = Math.min(gap0, th * 1.25), row0 = W / 2 - gap * (n - 1) / 2, px = o.reduced ? 0 : -(pan(tt) - 0.5) * 36;
    for (let i = 0; i < n; i++) {
      const at = full ? WIPE0 - 0.25 + (i - 1) * WIPE_GAP + (i === 0 ? 0.05 : 0) : 0.3 + i * (0.49 / (n - 1));
      const p = o.reduced ? 1 : clamp01((tt - at) / 0.55);
      if (p <= 0) continue;
      const x = row0 + gap * i + px, y = H - 6 + (1 - ease.outBack(p)) * th * 0.9;
      ctx.globalAlpha = clamp01(p * 1.6) * 0.45;
      ctx.fillStyle = '#2b1a33'; ctx.beginPath(); ctx.ellipse(x, H - 8, th * 0.34, th * 0.07, 0, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = clamp01(p * 1.6);
      drawSprite(ctx, LINEUP[i], x, y, th * 0.95, th);
    }
    ctx.globalAlpha = 1;
    // motes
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
    // light sweep across the whole picture as the title completes
    if (!o.reduced) {
      const ls = (tt - (T0 + 2.35 * K)) / (0.85 * Math.max(0.6, K));
      if (ls > 0 && ls < 1) {
        const cx = -W * 0.3 + W * 1.6 * ease.inOutSine(ls), g = ctx.createLinearGradient(cx - W * 0.18, 0, cx + W * 0.18, H * 0.4);
        g.addColorStop(0, 'rgba(255,245,220,0)'); g.addColorStop(0.5, `rgba(255,245,220,${(0.22 * Math.sin(ls * Math.PI)).toFixed(3)})`); g.addColorStop(1, 'rgba(255,245,220,0)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      }
    }
    ctx.drawImage(vig(), 0, 0, W, H);
  }

  // clock: starts once the first painting is ready (or after 1.2 s), so the fade is never wasted on an empty frame
  let clock = 0, running = !o.reduced, started = false, last = 0, isLoaded = false, ready = false, wantBegin = false, gone = false;
  const firstIm = image(bgPath(order[0]));
  const t0 = performance.now();
  const showPrompt = () => { if (ready || !isLoaded) return; ready = true; el.classList.add('ready'); };
  const toEnd = () => {
    clock = Math.max(clock, full ? 6 : 3);
    el.classList.add('done', 'go'); started = true;
    if (full) setEra('');
  };
  const begin = () => {
    if (gone) return;
    gone = true; running = false;
    o.onBegin();
    el.classList.add('leaving');
    setTimeout(() => el.remove(), o.reduced ? 120 : 750);
  };
  const tick = (now: number) => {
    if (gone) return;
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
