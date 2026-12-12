// Helpers that drive the game through real touch / mouse input.
module.exports = (page) => {
  const L = {};
  L.state = () => page.evaluate(() => {
    const a = window.stoneToSky, s = a.screen, b = s && s.b;
    if (!b) return null;
    const st = b.st;
    return { phase: st.phase, wave: st.wave, supplies: st.supplies, health: st.health, towers: st.towers.map(t => ({ id: t.id, def: t.def, site: t.site, level: t.level, branch: t.branch })), sites: b.map.sites.map(x => ({ id: x.id, x: x.x, y: x.y })), tick: st.tick, waves: b.waves ? b.waves.length : 0 };
  });
  L.pt = (x, y) => page.evaluate(([x, y]) => { const w = window.stoneToSky.world; const p = w.toScreen(x, y); const r = w.canvas.getBoundingClientRect(); return [p[0] !== undefined ? p[0] : p.x, p[1] !== undefined ? p[1] : p.y, r.left, r.top]; }, [x, y]);
  L.tapWorld = async (x, y, touch = true) => { const p = await L.pt(x, y); if (touch) await page.touchscreen.tap(p[0], p[1]); else await page.mouse.click(p[0], p[1]); await page.waitForTimeout(120); };
  L.card = async (def, touch = true) => { const c = await page.$(`.card[data-tower="${def}"]`); if (!c) throw new Error('no card ' + def); if (touch) await c.tap(); else await c.click(); await page.waitForTimeout(100); };
  L.place = async (def, siteId, touch = true) => { const s = await L.state(); const site = s.sites.find(x => x.id === siteId); await L.card(def, touch); await L.tapWorld(site.x, site.y, touch); };
  L.waitPhase = async (ph, ms = 240000) => { await page.waitForFunction((ph) => { const s = window.stoneToSky.screen; return s && s.b && ph.includes(s.b.st.phase); }, ph, { timeout: ms }); await page.waitForTimeout(250); };
  L.text = (sel) => page.evaluate((sel) => [...document.querySelectorAll(sel)].map(e => e.textContent.trim()), sel);
  return L;
};
