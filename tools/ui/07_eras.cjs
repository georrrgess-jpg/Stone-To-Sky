// one finale battle per era with full roster, bot-planned, screenshot mid-wave
module.exports = async (page, shot, errs) => {
  const L = require('./lib.cjs')(page);
  await require('./progress.cjs')(page, 8);
  const eras = await page.evaluate(() => Object.keys(window.stoneToSky.dev.ERAS));
  const which = process.env.MAPIDX ? +process.env.MAPIDX : 4;
  for (const e of eras) {
    await page.evaluate(([e, which]) => { const a = window.stoneToSky; const id = a.dev.ERAS[e].maps[which]; a.startBattle({ mapId: id, mode: 'replay', seed: 11, roster: a.dev.meta.rosterFor(a.save, id) }); }, [e, which]);
    await page.waitForTimeout(500);
    const step = async (n) => { for (let i = 0; i < n; i++) { await page.evaluate(() => { const a = window.stoneToSky; const b = a.screen.b; if (b.projectReady()) b.chooseProject(0); a.dev.botPlan(b, {}); a.screen.speed = 8; a.screen.refresh(true); }); await page.tap('#start-wave'); await L.waitPhase(['plan', 'won', 'lost']); const s = await L.state(); if (s.phase !== 'plan') return false; } return true; };
    await shot('bat_' + e + '_0');
    if (await step(5)) {
      await page.evaluate(() => { const a = window.stoneToSky; const b = a.screen.b; if (b.projectReady()) b.chooseProject(0); a.dev.botPlan(b, {}); a.screen.speed = 1; a.screen.refresh(true); });
      await page.tap('#start-wave'); await page.waitForTimeout(6500); await shot('bat_' + e + '_1');
      const s = await L.state(); const t0 = s.towers.find(t => t.level !== undefined) || s.towers[0];
    }
    const s = await L.state(); console.log(e, s.phase, s.wave, s.health, s.towers.length, await L.text('.card-name'));
    await page.evaluate(() => { const a = window.stoneToSky; a.save.battle = null; a.home(); }); await page.waitForTimeout(300);
  }
};
