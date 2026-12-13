// Walks all eleven eras: each era's valley (via the timeline), then one finale battle per era with the full roster,
// bot-planned, screenshot mid-wave. MAPIDX=0..4 picks another map of each era; ERAS=norse,jazz limits the walk.
module.exports = async (page, shot, errs) => {
  const L = require('./lib.cjs')(page);
  const all = await page.evaluate(() => Object.keys(window.stoneToSky.dev.ERAS));
  await require('./progress.cjs')(page, all.length);
  if (all.length !== 11) errs.push('expected 11 eras, found ' + all.length);
  const eras = process.env.ERAS ? process.env.ERAS.split(',') : all;
  const which = process.env.MAPIDX ? +process.env.MAPIDX : 4;
  const touch = !process.env.MOUSE;
  const tap = async (sel) => { const el = await page.$(sel); if (!el) throw new Error('missing ' + sel); if (touch) await el.tap(); else await el.click(); };
  // every era's valley, reached through the timeline like a player would
  for (const e of eras) {
    await tap('.pill-era'); await page.waitForTimeout(450);
    const card = await page.$(`.era-card[data-era="${e}"]`);
    if (!card) { errs.push('no timeline card for ' + e); continue; }
    await card.scrollIntoViewIfNeeded(); if (touch) await card.tap(); else await card.click();
    await page.waitForTimeout(600);
    const pill = (await L.text('.pill-era b'))[0];
    const nodes = await L.text('.node-name');
    console.log('valley', e, pill, nodes.length, nodes.join(' / '));
    if (nodes.length !== 5) errs.push(e + ': expected 5 map markers, got ' + nodes.length);
    await shot('home_' + e);
  }
  for (const e of eras) {
    await page.evaluate(([e, which]) => { const a = window.stoneToSky; const id = a.dev.ERAS[e].maps[which]; a.startBattle({ mapId: id, mode: 'replay', seed: 11, roster: a.dev.meta.rosterFor(a.save, id) }); }, [e, which]);
    await page.waitForTimeout(500);
    const step = async (n) => { for (let i = 0; i < n; i++) { await page.evaluate(() => { const a = window.stoneToSky; const b = a.screen.b; if (b.projectReady()) b.chooseProject(0); a.dev.botPlan(b, {}); a.screen.speed = 8; a.screen.refresh(true); }); await page.tap('#start-wave'); await L.waitPhase(['plan', 'won', 'lost']); const s = await L.state(); if (s.phase !== 'plan') return false; } return true; };
    await shot('bat_' + e + '_0');
    if (await step(5)) {
      await page.evaluate(() => { const a = window.stoneToSky; const b = a.screen.b; if (b.projectReady()) b.chooseProject(0); a.dev.botPlan(b, {}); a.screen.speed = 1; a.screen.refresh(true); });
      await page.tap('#start-wave'); await page.waitForTimeout(6500); await shot('bat_' + e + '_1');
    }
    const s = await L.state(); console.log(e, s.phase, s.wave, s.health, s.towers.length, await L.text('.card-name'));
    await page.evaluate(() => { const a = window.stoneToSky; a.save.battle = null; a.home(); }); await page.waitForTimeout(300);
  }
};
