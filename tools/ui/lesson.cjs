// plays the lesson quickly; leaves the win sheet open
module.exports = async (page, L) => {
  await page.tap('.playcard .btn'); await page.waitForTimeout(300);
  await page.tap('.host.brief .btn.primary'); await page.waitForTimeout(800);
  let s = await L.state();
  const near = (x, y) => s.sites.slice().sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
  const a = near(700, 330); await L.tapWorld(a.x, a.y);
  await page.tap('.hud-tr .btn.round');
  await page.tap('#start-wave'); await L.waitPhase(['plan']);
  const b2 = near(1000, 520); await L.card('lookout'); await L.tapWorld(b2.x, b2.y);
  await page.tap('#start-wave'); await L.waitPhase(['plan']);
  await page.tap('#start-wave'); await L.waitPhase(['won', 'lost']); await page.waitForTimeout(1500);
};
