// Entry point: load local art, then hand over to the app.
import { App } from './app';
import { allAssetPaths, bgPath, whenLoaded } from './render/assets';
import { makeBattle } from './ui/battle';
import { makeHome } from './ui/home';
import { h } from './ui/dom';
import { t } from './strings';
import { botPlan } from './sim/bot';
import * as meta from './meta/save';
import { ERAS } from './data/eras';

declare const __DEV__: boolean;

function boot() {
  const canvas = document.getElementById('world') as HTMLCanvasElement;
  const ui = document.getElementById('ui') as HTMLElement;
  const bar = h('i');
  const splash = h('div', { class: 'splash' }, h('h1', null, t('title')), h('p', null, t('loading')), h('div', { class: 'bar' }, bar));
  ui.appendChild(splash);
  const app = new App(canvas, ui);
  app.makers = { home: makeHome, battle: makeBattle };
  // test hook: lets the automated UI checks hand planning to the test bot
  (window as unknown as { stoneToSky: App }).stoneToSky = app;
  (app as unknown as { dev: unknown }).dev = { botPlan, meta, ERAS };
  const first = bgPath(app.save.era);
  const fonts = (document as Document & { fonts?: { ready: Promise<unknown> } }).fonts;
  Promise.all([
    whenLoaded([first, ...allAssetPaths().filter((p) => p !== first)], (done, total) => { bar.style.width = Math.round((done / total) * 100) + '%'; }),
    Promise.race([fonts ? fonts.ready : Promise.resolve(), new Promise((r) => setTimeout(r, 2500))]),
  ]).then(() => {
    splash.classList.add('out');
    setTimeout(() => splash.remove(), 450);
    app.start();
    if (app.problems.length && typeof __DEV__ !== 'undefined' && __DEV__) console.warn('Map checks:', app.problems);
  });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
