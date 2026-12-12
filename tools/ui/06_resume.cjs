module.exports = async (page, shot, errs) => {
  const L = require('./lib.cjs')(page);
  await require('./progress.cjs')(page, 1, { stop: 'stone_bend' });
  await page.evaluate(() => { const a = window.stoneToSky; a.persist(); a.home(); });
  await page.waitForTimeout(300);
  await page.tap('#play'); await page.waitForTimeout(400); await shot('brief2');
  console.log('brief', await L.text('.host.brief .sheet-head b'), await L.text('.host.brief .label'), await L.text('.host.brief .btn'));
  await page.tap('.host.brief .btn.primary'); await page.waitForTimeout(700);
  await page.evaluate(() => { const a = window.stoneToSky; a.dev.botPlan(a.screen.b, {}); a.screen.refresh(true); });
  await page.tap('#start-wave'); await page.waitForTimeout(2500);
  let s = await L.state(); console.log('before reload', s.phase, s.wave, s.supplies, s.towers.length, s.tick);
  await page.reload(); await page.waitForFunction(() => !document.querySelector('.splash')); await page.waitForTimeout(700);
  await shot('resume_home'); console.log('play card', await L.text('.playcard'));
  await page.tap('#play'); await page.waitForTimeout(600); await shot('resumed');
  s = await L.state(); console.log('after resume', s && s.phase, s && s.wave, s && s.supplies, s && s.towers.length, s && s.tick, await L.text('.overlay:not(.hidden) .btn'));
  await page.evaluate(() => { const a = window.stoneToSky; a.save.settings.reduced = true; a.save.settings.contrast = true; a.applySettings(); a.screen.view.contrast = true; a.screen.view.reduced = true; });
  for (const b of await page.$$('.overlay:not(.hidden) .btn')) { if (/Resume/.test(await b.textContent())) { await b.tap(); break; } }
  await page.waitForTimeout(1500); await shot('contrast');
  console.log('html class', await page.evaluate(() => document.documentElement.className));
};
