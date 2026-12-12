module.exports = async (page, shot, errs) => {
  const L = require('./lib.cjs')(page);
  await page.tap('.playcard .btn'); await page.waitForTimeout(400);
  await page.tap('.host.brief .btn.primary'); await page.waitForTimeout(1000);
  let s = await L.state();
  const near = (x, y) => s.sites.slice().sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
  const a = near(700, 330);
  await L.tapWorld(a.x, a.y); await page.waitForTimeout(400); await shot('placed1');
  s = await L.state(); console.log('after place', s.supplies, s.towers.length, await L.text('.hint'), await L.text('.card'));
  const st = await page.$('.hud-bl .btn.primary'); await st.tap(); await page.waitForTimeout(2500); await shot('wave1');
  await page.tap('.hud-tr .btn.round'); // speed
  await L.waitPhase(['plan', 'won', 'lost']); await shot('plan2');
  s = await L.state(); console.log('after w1', s.phase, s.wave, s.supplies, s.health, await L.text('.hint'), await L.text('.card'));
  // drag-release placement of Lookout
  const c = await page.$('.card[data-tower="lookout"]');
  if (c) {
    const bx = await c.boundingBox(); const b2 = near(1000, 520); const p = await L.pt(b2.x, b2.y);
    await page.mouse.move(bx.x + bx.width / 2, bx.y + bx.height / 2); await page.mouse.down();
    await page.mouse.move(p[0] + 40, p[1] + 30, { steps: 6 }); await page.mouse.move(p[0], p[1], { steps: 4 }); await page.waitForTimeout(150); await shot('drag');
    await page.mouse.up(); await page.waitForTimeout(300);
  } else errs.push('no lookout card');
  s = await L.state(); console.log('after drag', s.supplies, s.towers.map(t => t.def));
  await shot('placed2');
  await (await page.$('.hud-bl .btn.primary')).tap();
  await L.waitPhase(['plan', 'won', 'lost']);
  s = await L.state(); console.log('after w2', s.phase, s.wave, s.supplies, s.health, await L.text('.hint'));
  // select tower: tap it, show panel
  const t0 = s.towers[0]; const site = s.sites.find(x => x.id === t0.site);
  await L.tapWorld(site.x, site.y); await page.waitForTimeout(300); await shot('panel');
  console.log('panel', await L.text('.panel .btn'));
  const up = await page.$('.panel .panel-acts .btn'); if (up) await up.tap(); await page.waitForTimeout(300);
  s = await L.state(); console.log('after upgrade', s.supplies, JSON.stringify(s.towers));
  await L.tapWorld(400, 700); await page.waitForTimeout(200);
  await (await page.$('.hud-bl .btn.primary')).tap();
  await L.waitPhase(['won', 'lost']); await page.waitForTimeout(1800); await shot('win');
  s = await L.state(); console.log('end', s.phase, s.health, await L.text('.overlay .btn'), await L.text('.reward'));
};
