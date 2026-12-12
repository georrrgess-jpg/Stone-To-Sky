module.exports = async (page, shot, errs) => {
  const L = require('./lib.cjs')(page);
  await require('./lesson.cjs')(page, L);
  const btns = await page.$$('.overlay .sheet .btn');
  for (const b of btns) { if ((await b.textContent()).includes('Next Map')) { await b.tap(); break; } }
  await page.waitForTimeout(900);
  const ready = () => page.evaluate(() => window.stoneToSky.screen.b.projectReady());
  const plan = () => page.evaluate(() => { const a = window.stoneToSky; if (!a.screen.b.projectReady()) a.dev.botPlan(a.screen.b, {}); a.screen.refresh(true); });
  const speed = (n) => page.evaluate((n) => { window.stoneToSky.screen.speed = n; }, n);
  let s;
  for (let i = 0; i < 20; i++) {
    s = await L.state(); if (s.phase !== 'plan') break;
    if (await ready()) {
      await shot('p0'); console.log('start label', await L.text('#start-wave'), await L.text('.hint'));
      await page.tap('#start-wave'); await page.waitForTimeout(400); await shot('p1');
      const pr = await page.$$('.overlay:not(.hidden) .proj'); console.log('projects', pr.length, await L.text('.overlay:not(.hidden) .proj'));
      const bb = await pr[1].boundingBox(); await page.mouse.move(bb.x + 30, bb.y + 20); await page.waitForTimeout(400); await shot('p2');
      await pr[1].tap(); await page.waitForTimeout(400); await shot('p3'); console.log('after pick', await L.text('.overlay:not(.hidden) .btn'), await L.text('.hud-bl .btn'), await page.evaluate(() => window.stoneToSky.screen.b.st.project));
      const cf = await page.$$('.overlay:not(.hidden) .btn.primary'); if (cf.length) { await cf[cf.length - 1].tap(); await page.waitForTimeout(300); }
      console.log('picked', await page.evaluate(() => window.stoneToSky.screen.b.st.project), await L.text('.hud-bl .btn'));
      await shot('p4');
      // undo the project via the swap button and choose the other
      const sw = await page.$$('.hud-bl .btn.ghost'); for (const b of sw) { const tx = await b.textContent(); if (!/Undo/.test(tx)) { await b.tap(); await page.waitForTimeout(300); console.log('undo project ->', await page.evaluate(() => window.stoneToSky.screen.b.st.project)); const pr2 = await page.$$('.overlay:not(.hidden) .proj'); await pr2[0].tap(); await page.waitForTimeout(200); const cf2 = await page.$$('.overlay:not(.hidden) .btn.primary'); if (cf2.length) await cf2[cf2.length - 1].tap(); await page.waitForTimeout(300); console.log('now', await page.evaluate(() => window.stoneToSky.screen.b.st.project)); break; } }
      await shot('p5');
    }
    await plan();
    await speed(i === 5 ? 1 : 8);
    await page.tap('#start-wave');
    if (i === 5) { await page.waitForTimeout(5000); await shot('w1'); await page.waitForTimeout(3000); await shot('w2'); await speed(8); }
    await L.waitPhase(['plan', 'won', 'lost']);
  }
  s = await L.state(); console.log('end', s.phase, s.health);
};
