module.exports = async (page, shot, errs) => {
  const L = require('./lib.cjs')(page);
  await require('./progress.cjs')(page, 3);
  await page.waitForTimeout(400);
  const tab = async (name) => { await page.tap(`.dock-b[data-tab="${name}"]`); await page.waitForTimeout(450); };
  await tab('towers'); await shot('towers');
  await tab('chests'); await shot('chests');
  await page.tap('.page .btn.ghost'); await page.waitForTimeout(300); await shot('odds');
  console.log('odds', await L.text('.odds-row'));
  const close = await page.$('.sheet .btn.round, .overlay .btn.round'); if (close) await close.tap(); else await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  await tab('challenges'); await shot('chal_tests');
  const tabs = await page.$$('.page .tabs .tab'); console.log('tabs', await L.text('.page .tabs .tab'));
  for (const t of tabs) { const tx = await t.textContent(); if (/Run/.test(tx)) { await t.tap(); await page.waitForTimeout(300); await shot('chal_runs'); } }
  for (const t of await page.$$('.page .tabs .tab')) { const tx = await t.textContent(); if (/Week/.test(tx)) { await t.tap(); await page.waitForTimeout(300); await shot('chal_weekly'); } }
  await tab('valley');
  await page.tap('.hud-tr .btn.round'); await page.waitForTimeout(400); await shot('settings');
  await tab('valley');
  await page.tap('.pill-era'); await page.waitForTimeout(400); await shot('timeline');
};
