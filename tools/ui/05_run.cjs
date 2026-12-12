module.exports = async (page, shot, errs) => {
  const L = require('./lib.cjs')(page);
  await require('./progress.cjs')(page, 2);
  await page.waitForTimeout(300);
  const auto = async (label) => { for (let i = 0; i < 30; i++) { const s = await L.state(); if (!s || s.phase !== 'plan') break; await page.evaluate(() => { const a = window.stoneToSky; const b = a.screen.b; if (b.projectReady()) b.chooseProject(0); a.dev.botPlan(b, {}); a.screen.speed = 8; a.screen.refresh(true); }); await page.tap('#start-wave'); await L.waitPhase(['plan', 'won', 'lost']); } const s = await L.state(); console.log(label, s.phase, s.wave, s.health); await page.waitForTimeout(1200); };
  const tapText = async (scope, re) => { for (const b of await page.$$(scope)) { const tx = await b.textContent(); if (re.test(tx) && await b.isVisible()) { await b.tap(); await page.waitForTimeout(450); return tx; } } return null; };
  // three-map run
  await page.evaluate(() => window.stoneToSky.home('challenges')); await page.waitForTimeout(400);
  await tapText('.page .tabs .tab', /Run/);
  console.log('run chips', await L.text('.chip'));
  const chips = await page.$$('.chip.pickable'); if (chips.length >= 2) { await chips[0].tap(); await page.waitForTimeout(150); const c2 = await page.$$('.chip.pickable'); await c2[1].tap(); await page.waitForTimeout(150); }
  await shot('run_pick'); console.log('start run:', await tapText('.page .btn', /Start Run/));
  for (let leg = 0; leg < 3; leg++) { await page.waitForTimeout(600); s = await L.state(); if (!s) { console.log('no battle for leg', leg); break; } await auto('leg ' + leg); await shot('run_leg' + leg); console.log(await L.text('.overlay:not(.hidden) .btn'), await L.text('.overlay:not(.hidden) .proj, .overlay:not(.hidden) .boon'), await L.text('.reward')); const picked = await tapText('.overlay:not(.hidden) .btn, .overlay:not(.hidden) .proj', /./); console.log('tapped', picked); await page.waitForTimeout(500); if (leg < 2) console.log('next:', await tapText('.overlay:not(.hidden) .btn', /Next|Continue/)); }
  console.log('runs', await page.evaluate(() => JSON.stringify(window.stoneToSky.save.runs)), await page.evaluate(() => JSON.stringify(window.stoneToSky.save.run)));
};
