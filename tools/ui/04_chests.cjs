module.exports = async (page, shot, errs) => {
  const L = require('./lib.cjs')(page);
  await require('./progress.cjs')(page, 2);
  await page.waitForTimeout(400); await shot('home');
  await page.click('.dock-b[data-tab="chests"]'); await page.waitForTimeout(400); await shot('chests');
  const st = () => page.evaluate(() => { const c = window.stoneToSky.save.chests.stone; return JSON.stringify({ un: c.unopened, op: c.opened, owned: c.owned.length, pending: c.pending }); });
  console.log('start', await st());
  // open one with full reveal, reload mid-reveal
  await page.click('#open-chest'); await page.waitForTimeout(700); await shot('reveal_mid');
  console.log('mid reveal', await st());
  await page.reload(); await page.waitForFunction(() => !document.querySelector('.splash')); await page.waitForTimeout(900);
  await shot('after_reload'); console.log('after reload', await st(), 'reveal showing:', !!(await page.$('.reveal-host')), await L.text('.dock-b .badge'));
  
  await page.waitForTimeout(400);
  const skip = async () => { if (!(await page.$('.reveal-host'))) return; const sk = await page.$('.reveal-host .rv-skip'); if (sk && (await sk.boundingBox()) && (await sk.boundingBox()).width > 0) { await sk.click(); await page.waitForTimeout(450); } await page.click('.reveal-host .rv-later'); await page.waitForTimeout(250); };
  await skip(); await page.waitForTimeout(400); console.log('after first', await st());
  for (let i = 0; i < 4; i++) { await page.click('#open-chest'); await page.waitForTimeout(200); await skip(); await page.waitForTimeout(300); }
  console.log('after five', await st(), await L.text('#open-chest'));
  await page.click('#open-chest'); await page.waitForTimeout(500); await shot('pick');
  console.log('pick tiles', (await page.$$('.pick-grid .tile')).length, await L.text('.sheet.pick .btn'));
  const tiles = await page.$$('.pick-grid .tile'); await tiles[tiles.length - 1].click(); await page.waitForTimeout(250); await shot('pick_sel');
  for (const b of await page.$$('.sheet.pick .btn')) { if (/Choose/.test(await b.textContent())) { await b.click(); break; } }
  await page.waitForTimeout(2600); await shot('pick_reveal'); await skip(); await page.waitForTimeout(300);
  console.log('after six', await st());
  // odds
  for (const b of await page.$$('.page .btn')) { if (/Odds/.test(await b.textContent())) { await b.click(); break; } }
  await page.waitForTimeout(300); await shot('odds'); console.log('odds', await L.text('.odds-row'));
};
