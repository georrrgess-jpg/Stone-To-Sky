module.exports = async (page, shot, errs) => {
  const L = require('./lib.cjs')(page);
  const touch = process.env.MOUSE ? false : true;
  const tapEl = async (el) => touch ? el.tap() : el.click();
  const tapSel = async (sel) => tapEl(await page.$(sel));
  await require('./progress.cjs')(page, 5); // through the Middle Ages (fifth era)
  await page.evaluate(() => { const a = window.stoneToSky; a.startBattle({ mapId: 'mill_creek', mode: 'replay', seed: 5, roster: a.dev.meta.rosterFor(a.save, 'mill_creek') }); });
  await page.waitForTimeout(600);
  let s = await L.state(); const sup0 = s.supplies;
  const cards = await page.evaluate(() => [...document.querySelectorAll('.card')].map(c => c.dataset.tower));
  console.log('start', sup0, cards);
  const site = s.sites[Math.floor(s.sites.length / 2)];
  await L.place(cards[0], site.id, touch); s = await L.state(); console.log('placed', s.supplies, s.towers.length);
  await shot('sel0');
  await L.tapWorld(site.x, site.y, touch); await page.waitForTimeout(250); await shot('sel1');
  console.log('panel', await L.text('.panel .btn'));
  await page.evaluate(() => { window.stoneToSky.screen.b.st.supplies = 2000; window.stoneToSky.screen.refresh(true); });
  let acts = await page.$$('.panel .panel-acts .btn'); await tapEl(acts[0]); await page.waitForTimeout(250);
  s = await L.state(); console.log('after upgrade', s.supplies); await shot('sel2');
  console.log('panel', await L.text('.panel .btn'));
  const fa = await page.$('.panel .btn.final.fa'); await tapEl(fa); await page.waitForTimeout(250);
  s = await L.state(); console.log('after final A', s.supplies, JSON.stringify(s.towers)); await shot('sel3');
  console.log('panel', await L.text('.panel .btn'));
  const sw = async () => { for (const b of await page.$$('.panel .btn')) { const tx = await b.textContent(); if (/Switch|Swap|Change/i.test(tx)) { await tapEl(b); await page.waitForTimeout(200); return tx; } } return 'no switch button'; };
  console.log('switch 1:', await sw(), (await L.state()).supplies, JSON.stringify((await L.state()).towers[0]));
  console.log('switch 2:', await sw(), (await L.state()).supplies, JSON.stringify((await L.state()).towers[0]));
  const seg = await page.$$('.panel .seg-b'); if (seg.length) { await tapEl(seg[1]); await page.waitForTimeout(150); console.log('prio', await page.evaluate(() => window.stoneToSky.screen.b.st.towers[0].prio)); }
  // undo chain
  const undo = async () => { for (const b of await page.$$('.hud-bl .btn')) { if (/Undo/.test(await b.textContent())) { await tapEl(b); await page.waitForTimeout(150); return true; } } return false; };
  let n = 0; while (await undo() && n < 10) { n++; console.log('undo', n, (await L.state()).supplies, (await L.state()).towers.length); }
  // sell: same break = full refund
  await L.place(cards[0], site.id, touch); const before = (await L.state()).supplies;
  await L.tapWorld(site.x, site.y, touch); await page.waitForTimeout(200);
  for (const b of await page.$$('.panel .btn')) { if (/Sell/.test(await b.textContent())) { console.log('sell label', await b.textContent()); await tapEl(b); break; } }
  await page.waitForTimeout(200); console.log('after sell', before, '->', (await L.state()).supplies, (await L.state()).towers.length);
  // pause
  await tapSel('.hud-tr .btn.round:last-child'); await page.waitForTimeout(300); await shot('pause'); console.log('pause', await L.text('.overlay .btn'));
  for (const b of await page.$$('.overlay .btn')) { if (/Resume|Continue/.test(await b.textContent())) { await tapEl(b); break; } }
  await page.waitForTimeout(200);
  // lose on purpose
  await page.evaluate(() => { const b = window.stoneToSky.screen.b; b.st.supplies = 0; b.st.health = 2; window.stoneToSky.screen.speed = 8; });
  await page.waitForTimeout(300); if (touch) await page.tap('#start-wave'); else await page.click('#start-wave'); await L.waitPhase(['lost', 'plan', 'won']); await page.waitForTimeout(900); await shot('loss');
  console.log('loss', (await L.state()).phase, await L.text('.overlay .btn'), await L.text('.loss-who'));
  for (const b of await page.$$('.overlay .btn')) { if (/Retry|Try/.test(await b.textContent())) { await tapEl(b); break; } }
  await page.waitForTimeout(400); s = await L.state(); console.log('after retry', s.phase, s.wave, s.health, s.supplies); await shot('retry');
};
