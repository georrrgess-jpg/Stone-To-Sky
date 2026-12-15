// Tower skins: chest page, loadout, reveal and skins worn in a battle. Run with run.cjs (needs a server on dist).
module.exports = async (page, shot, errs) => {
  const L = require('./lib.cjs')(page);
  await require('./progress.cjs')(page, 2);
  await page.evaluate(() => { const a = window.stoneToSky, s = a.save; s.chests.stone.owned = ['stone_0', 'stone_1', 'stone_2', 'stone_3', 'stone_4', 'stone_5', 'stone_6', 'stone_7', 'stone_9']; s.chests.stone.opened = 9; s.chests.stone.unopened = 2; a.persist(); a.home(); });
  await page.waitForTimeout(400);
  await page.click('.dock-b[data-tab="chests"]'); await page.waitForTimeout(900); await shot('chests');
  await page.click('.coll-grid .tile:nth-child(10)'); await page.waitForTimeout(500); await shot('detail');
  await page.click('.sheet.item .btn.primary'); await page.waitForTimeout(400);
  for (const b of await page.$$('.page .btn')) { if (/Tower Skins/.test(await b.textContent())) { await b.click(); break; } }
  await page.waitForTimeout(600); await shot('loadout');
  console.log('equipped', await page.evaluate(() => JSON.stringify(window.stoneToSky.save.equipped)));
  await page.click('.sheet.loadout .btn.primary'); await page.waitForTimeout(300);
  await page.click('#open-chest'); await page.waitForTimeout(2600); await shot('reveal');
  await page.waitForTimeout(2500); await shot('reveal2');
  for (let i = 0; i < 6 && (await page.$('.reveal-host')); i++) { for (const b of await page.$$('.reveal-host button')) { if (/Later|Skip/.test(await b.textContent()) && (await b.isVisible())) { await b.click().catch(() => {}); break; } } await page.waitForTimeout(700); }
  await page.evaluate(() => { const a = window.stoneToSky; a.save.equipped = { 'skin:roadguard': 'ancient_11', 'skin:shieldwall': 'ancient_9', 'skin:bolt': 'ancient_5', 'skin:flag': 'ancient_0' }; a.persist(); a.home(); });
  await page.waitForTimeout(400);
  await page.tap('.playcard .btn'); await page.waitForTimeout(400);
  await page.tap('.host.brief .btn.primary'); await page.waitForTimeout(1000);
  let s = await L.state();
  const near = (x, y) => s.sites.slice().sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
  const defs = await page.$$eval('.card[data-tower]', (c) => c.map((e) => e.getAttribute('data-tower')));
  console.log('cards', defs.join(','));
  const pts = [[700, 330], [1000, 520], [450, 420]];
  for (let i = 0; i < 3 && i < defs.length; i++) { await L.place(defs[i], near(...pts[i]).id).catch((e) => console.log('place fail', e.message)); await page.waitForTimeout(300); }
  await page.waitForTimeout(1500); await shot('battle');
};
