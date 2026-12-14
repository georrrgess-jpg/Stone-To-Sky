// Entry point: play the opening while the local art loads, then hand over to the app.
import { App } from './app';
import { allAssetPaths, bgPath, whenLoaded } from './render/assets';
import { makeBattle } from './ui/battle';
import { makeHome } from './ui/home';
import { startIntro } from './ui/intro';
import { guardScroll } from './ui/scrollguard';
import { botPlan } from './sim/bot';
import * as meta from './meta/save';
import { ERAS } from './data/eras';
import { rigSheet } from './render/rigsheet';
import { chestSVG, playReveal } from './ui/chestart';
import { ERA_ORDER } from './types';

declare const __DEV__: boolean;

function boot() {
  guardScroll();
  const canvas = document.getElementById('world') as HTMLCanvasElement;
  const ui = document.getElementById('ui') as HTMLElement;
  const app = new App(canvas, ui);
  app.makers = { home: makeHome, battle: makeBattle };
  // test hook: lets the automated UI checks hand planning to the test bot
  (window as unknown as { stoneToSky: App }).stoneToSky = app;
  (app as unknown as { dev: unknown }).dev = { botPlan, meta, ERAS, rigSheet, chestSVG, revealTest: (era: string, tier: string) => { const host = document.createElement('div'); host.style.cssText = 'position:fixed;inset:0;z-index:9999'; document.body.append(host); const mini = document.createElement('div'); mini.style.cssText = 'background:radial-gradient(circle,#ffe27a,#c7821a);border-radius:50%'; const c = playReveal(host, { era: era as never, tier: tier as never, miniature: mini, itemName: 'Test Find', tierName: tier, destination: 'Somewhere nice', labels: { skip: 'Skip', equip: 'Equip', later: 'Later' }, reducedMotion: false, onChoice: () => { c.destroy(); host.remove(); } }); return c; } };
  const s = app.save;
  const reduced = s.settings.reduced || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const intro = startIntro(ui, {
    era: meta.eraOpen(s, s.era) ? s.era : 'stone',
    reduced,
    short: !!s.seen.intro,
    instant: app.auto && !/[?&]intro\b/.test(location.search),
    onBegin: () => {
      if (!app.auto) { s.seen.intro = true; app.persist(); }
      app.start();
      app.sfx('unlock');
    },
  });
  // the opening shows Stone Age first, then sweeps through every age: load the paintings in that order
  const first = bgPath(s.era);
  const order = [bgPath('stone'), first, ...ERA_ORDER.map(bgPath)];
  const paths = [...new Set([...order, ...allAssetPaths()])];
  const fonts = (document as Document & { fonts?: { ready: Promise<unknown> } }).fonts;
  Promise.all([
    whenLoaded(paths, (done, total) => intro.progress(done, total)),
    Promise.race([fonts ? fonts.ready : Promise.resolve(), new Promise((r) => setTimeout(r, 2500))]),
  ]).then(() => {
    intro.loaded();
    if (app.problems.length && typeof __DEV__ !== 'undefined' && __DEV__) console.warn('Map checks:', app.problems);
  });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
