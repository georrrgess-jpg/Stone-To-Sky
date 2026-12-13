// Finds UI elements that overlap each other or leave the screen, on the main screens, at the current viewport.
// usage: node tools/ui/run.cjs <name> <w> <h> tools/ui/overlap.cjs   (prints one line per problem)
module.exports = async (page, shot, errs) => {
  await require('./progress.cjs')(page, 11);
  const check = async (label) => {
    const rep = await page.evaluate(() => {
      const vw = innerWidth, vh = innerHeight, out = [];
      const sel = '#ui button, #ui .pill, #ui .panel, #ui .dock, #ui .rail, #ui .card, #ui .playcard, #ui .hud-bl > *, #ui .sheet, #ui .tip, #ui .banner, #ui .toast, #ui .node-name, #ui .coming, #ui .brief-col, #ui .era-card';
      const els = [...document.querySelectorAll(sel)].filter((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 4 && r.height > 4 && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity > 0.05 && !e.closest('.hidden'); });
      const nm = (e) => (e.id ? '#' + e.id : '') + '.' + [...e.classList].slice(0, 2).join('.') + (e.tagName === 'BUTTON' ? '[' + (e.textContent || '').trim().slice(0, 12) + ']' : '');
      for (const e of els) { const r = e.getBoundingClientRect(); if (r.left < -2 || r.top < -2 || r.right > vw + 2 || r.bottom > vh + 2) { let scr = false; for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p); if (/(auto|scroll)/.test(o.overflowX + o.overflowY)) { scr = true; break; } } if (!scr) out.push('OFF ' + nm(e) + ' ' + [r.left, r.top, r.right, r.bottom].map(Math.round)); } }
      for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
        const a = els[i], b = els[j]; if (a.contains(b) || b.contains(a)) continue;
        const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
        const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left), h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
        if (w > 6 && h > 6) out.push('HIT ' + nm(a) + ' x ' + nm(b) + ' ' + Math.round(w) + 'x' + Math.round(h));
      }
      return out;
    });
    for (const l of rep) console.log(label + ': ' + l);
    if (!rep.length) console.log(label + ': clean');
  };
  await page.evaluate(() => window.stoneToSky.home()); await page.waitForTimeout(1700); await check('home'); // after the markers' entrance pop
  for (const era of ['jazz', 'future']) { await page.evaluate((e) => { const a = window.stoneToSky; a.home(); a.screen.setEra(e); }, era); await page.waitForTimeout(1700); await check('home ' + era); }
  await page.evaluate(() => { const a = window.stoneToSky; a.home(); a.screen.setEra('stone'); }); await page.waitForTimeout(400);
  for (const t of ['build', 'towers', 'chests', 'challenges']) { await page.evaluate((t) => window.stoneToSky.home(t), t); await page.waitForTimeout(800); await check(t); }
  await page.evaluate(() => window.stoneToSky.home()); await page.waitForTimeout(400);
  for (const [era, idx] of [['stone', 1], ['jazz', 4], ['sail', 2]]) {
    await page.evaluate(([era, idx]) => { const a = window.stoneToSky; const id = a.dev.ERAS[era].maps[idx]; a.startBattle({ mapId: id, mode: 'replay', seed: 11, roster: a.dev.meta.rosterFor(a.save, id) }); }, [era, idx]);
    await page.waitForTimeout(800); await check(era + ' brief');
    for (let i = 0; i < 6; i++) { await page.evaluate(() => { const a = window.stoneToSky; const b = a.screen.b; if (b.projectReady()) b.chooseProject(0); a.dev.botPlan(b, {}); a.screen.refresh(true); }); await page.waitForTimeout(250); }
    await check(era + ' planned');
    await page.tap('#start-wave').catch(() => {}); await page.waitForTimeout(5000); await check(era + ' wave');
    await page.evaluate(() => { const a = window.stoneToSky; a.save.battle = null; a.home(); }); await page.waitForTimeout(300);
  }
};
