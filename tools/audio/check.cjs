// Audio behaviour check in headless Chromium (nobody listens: it reads the audio log and counters).
// usage: build, serve, then  URL=http://localhost:5304/index.html node tools/audio/check.cjs [w] [h]
// Walks: home theme -> match opens on the calm layer -> wave (battle track) -> cleared (calm, battle position kept)
// -> next wave (battle resumes where it was) -> boss -> a burst of combat sounds (rate limits) -> defeat combo
// -> victory sting -> theme. Prints the decisions and fails (exit 1) when an expected step is missing.
const { chromium } = require('playwright');
(async () => {
  const [w = 844, h = 342] = process.argv.slice(2).map(Number);
  const base = process.env.URL || 'http://localhost:5304/index.html';
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  page.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
  await page.goto(base + (base.includes('?') ? '&' : '?') + 'music&audiolog');
  await page.waitForFunction(() => !document.querySelector('.splash'), null, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(500);
  await page.touchscreen.tap(Math.round(w / 2), Math.round(h / 2)); // the gesture that unlocks audio
  await page.waitForTimeout(600);
  const dbg = () => page.evaluate(() => { const d = window.stoneToSky.audioDebug(); return { music: d.music, calm: d.calm, boss: d.boss, sting: d.sting, state: d.state, resume: d.resume, stats: d.stats, samples: d.samples.length }; });
  const wait = (ms) => page.waitForTimeout(ms);
  const fails = [];
  const expect = async (what, ok) => { const d = await dbg(); const pass = ok(d); console.log((pass ? 'ok   ' : 'FAIL ') + what + '  ' + JSON.stringify({ music: d.music, calm: d.calm, boss: d.boss, sting: d.sting })); if (!pass) fails.push(what); return d; };

  await page.evaluate(() => window.stoneToSky.home());
  await wait(1500);
  await expect('home plays the theme', (d) => d.music === 'theme' && d.state === 'running');

  await page.evaluate(() => { const a = window.stoneToSky; a.startBattle({ mapId: 'river_camp', mode: 'replay', seed: 7, roster: a.dev.meta.rosterFor(a.save, 'river_camp') }); });
  await wait(2500);
  await expect('match opens on the calm layer', (d) => d.music === 'plan_early' && d.calm);

  const startWave = () => page.evaluate(() => { const a = window.stoneToSky, b = a.screen.b; a.dev.botPlan(b, {}); b.startWave(); });
  await startWave();
  await wait(3000);
  await expect('wave start blends to the battle track', (d) => d.music === 'battle_early' && !d.calm);
  // play on for a while, then clear the wave quickly
  await wait(4000);
  await page.evaluate(() => { const b = window.stoneToSky.screen.b; for (const e of b.st.enemies) e.hp = 0; });
  await page.evaluate(() => { const b = window.stoneToSky.screen.b; let n = 0; while (b.st.phase === 'wave' && n++ < 30 * 120) { for (const e of b.st.enemies) e.hp = 0; b.step(); } });
  await wait(800);
  await expect('just cleared: battle track holds while the chime rings', (d) => d.music === 'battle_early');
  await wait(2600);
  const d1 = await expect('cleared: calm layer back, battle position kept', (d) => d.music === 'plan_early' && d.resume.battle_early > 3);

  await startWave();
  await wait(2600);
  await expect('next wave: battle track resumes where it stopped', (d) => d.music === 'battle_early');
  // and once more after a longer pause: the parked track resumes from its stored position
  const clear = async () => {
    await page.evaluate(() => { const b = window.stoneToSky.screen.b; let n = 0; while (b.st.phase === 'wave' && n++ < 30 * 120) { for (const e of b.st.enemies) e.hp = 0; b.step(); } });
  };
  await wait(3000); await clear(); await wait(6000);
  await expect('second clear: calm layer', (d) => d.music === 'plan_early');
  await startWave(); await wait(2600);
  await expect('third wave: battle track', (d) => d.music === 'battle_early');
  const log1 = await page.evaluate(() => window.stoneToSky.audioDebug().log.filter((l) => /(play battle_early from|back to battle_early)/.test(l)));
  console.log((log1.length ? 'ok   ' : 'FAIL ') + 'resume log: ' + (log1[log1.length - 1] || 'none') + ' (kept ' + (d1.resume.battle_early || 0).toFixed(1) + 's)');
  if (!log1.length) fails.push('resume');

  // boss: mark a live enemy as a boss (the app checks roles a few times a second)
  await page.evaluate(() => { const b = window.stoneToSky.screen.b; const e = b.st.enemies.find((x) => x.hp > 0); if (e) e.role = 'boss'; });
  await wait(2500);
  await expect('boss on the field: boss track', (d) => d.music === 'boss' && d.boss);

  // a busy moment: 300 combat sounds in 1.5 s
  const before = (await dbg()).stats;
  await page.evaluate(() => new Promise((ok) => {
    const a = window.stoneToSky, names = ['hit_soft', 'hit_hard', 'shot_arrow', 'poof', 'shot_sling', 'zap'];
    let i = 0; const t = setInterval(() => { for (let k = 0; k < 2; k++) a.sfx(names[(i + k) % names.length], { vol: 0.6 }); if (++i >= 150) { clearInterval(t); ok(); } }, 10);
  }));
  const after = (await dbg()).stats;
  const played = after.played - before.played, dropped = (after.gap - before.gap) + (after.combat - before.combat) + (after.voices - before.voices);
  console.log('busy burst: 300 asked (app limiter takes some first), played ' + played + ', held back by audio ' + dropped + ' ' + JSON.stringify(after));
  if (played > 30) fails.push('busy burst played too many: ' + played);

  // a run of defeats close together: the rising combo tone
  await page.evaluate(() => new Promise((ok) => {
    const a = window.stoneToSky; let i = 0;
    const t = setInterval(() => { a.simEvents([{ type: 'kill', x: 800, y: 450 }], performance.now() / 1000); if (++i >= 8) { clearInterval(t); ok(); } }, 180);
  }));
  const combos = await page.evaluate(() => window.stoneToSky.audioDebug().log.filter((l) => /sfx combo/.test(l)).length);
  console.log((combos >= 4 ? 'ok   ' : 'FAIL ') + 'combo tones for 8 quick defeats: ' + combos);
  if (combos < 4) fails.push('combo');

  // big moments duck the music
  await page.evaluate(() => window.stoneToSky.sfx('final'));
  const ducks = await page.evaluate(() => window.stoneToSky.audioDebug().log.filter((l) => /duck /.test(l)).slice(-3));
  console.log((ducks.length ? 'ok   ' : 'FAIL ') + 'ducks: ' + ducks.join(' | '));
  if (!ducks.length) fails.push('duck');

  // victory sting, then the theme
  await page.evaluate(() => window.stoneToSky.sfx('win'));
  await wait(800);
  await expect('victory sting plays over silence', (d) => d.sting === 'victory' && !d.music);
  await page.evaluate(() => window.stoneToSky.home());
  await wait(11000);
  await expect('after the sting: theme (resumed)', (d) => d.music === 'theme' && !d.sting);

  const log = await page.evaluate(() => window.stoneToSky.audioDebug().log.filter((l) => !/ sfx /.test(l)));
  console.log('--- music log ---\n' + log.slice(-40).join('\n'));
  console.log(errs.length ? 'console errors:\n' + errs.join('\n') : 'no console errors');
  console.log(fails.length ? 'FAILED: ' + fails.join(', ') : 'ALL OK');
  await browser.close();
  process.exit(fails.length ? 1 : 0);
})();
