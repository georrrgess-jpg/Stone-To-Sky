// Fit sweep: visits every screen and reports UI that overlaps, leaves the screen, has its text cut off, or is too small to tap.
// usage: URL=... node tools/ui/run.cjs <name> <w> <h> tools/ui/overlap.cjs   (one line per problem; a scene with none prints "clean")
//   SAFE=44         emulate iPhone left/right safe-area insets (sets --sl/--sr on :root)
//   ONLY=home,wave  run only scenes whose label contains one of these words
//   SHOTS=1         screenshot every scene into tools/ui/shots/<name>_<scene>.png
//   PLANT=1         self-test: plants a small button, clipped text, an off-screen pill and an overlap first
//   TAP=32          minimum touch target (px) for the SMALL report; TAP=0 turns it off
// Lines:  OFF   element (or its text) reaches past the viewport and no scroller holds it
//         HIT   two UI elements cover each other by more than 6x6 px (only within the topmost layer)
//         CLIP  text cut off by a box that hides overflow (ellipsis and line-clamp are treated as intended)
//         SMALL a tappable control narrower or shorter than TAP px
module.exports = async (page, shot, errs) => {
  const SAFE = +(process.env.SAFE || 0), TAP = process.env.TAP === undefined ? 32 : +process.env.TAP;
  const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
  const want = (label) => !ONLY.length || ONLY.some((w) => label.includes(w));
  const wait = (ms) => page.waitForTimeout(ms);
  const ev = (fn, arg) => page.evaluate(fn, arg);
  await require('./progress.cjs')(page, 11);
  const setSafe = () => ev((s) => { if (s) { document.documentElement.style.setProperty('--sl', s + 'px'); document.documentElement.style.setProperty('--sr', s + 'px'); } window.dispatchEvent(new Event('resize')); }, SAFE);
  await setSafe(); await wait(200);
  let issues = 0;
  const check = async (label) => {
    // let entrance animations (slides, pops) finish so boxes are measured where they settle
    await ev(() => Promise.race([new Promise((r) => setTimeout(r, 2500)), Promise.all(document.getAnimations().filter((a) => { const t = a.effect && a.effect.getComputedTiming(); return t && Number.isFinite(t.endTime) && a.playState === 'running'; }).map((a) => a.finished.catch(() => 0)))]));
    if (SHOTS()) await shot(label.replace(/\W+/g, '_'));
    let rep = await ev(([TAP, SAFE]) => {
      const vw = innerWidth, vh = innerHeight, out = [];
      const vis = (e) => { const r = e.getBoundingClientRect(); if (r.width < 4 || r.height < 4) return false; for (let p = e; p && p !== document.body; p = p.parentElement) { const cs = getComputedStyle(p); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.05 || p.classList.contains('hidden')) return false; } return true; };
      const nm = (e) => (e.id ? '#' + e.id : '') + '.' + [...e.classList].slice(0, 2).join('.') + (e.tagName === 'BUTTON' || e.children.length === 0 ? '[' + (e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 14) + ']' : '');
      const clipTo = (e) => { let r = e.getBoundingClientRect(); r = { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p); if (o.overflowX !== 'visible' || o.overflowY !== 'visible') { const q = p.getBoundingClientRect(); r = { left: Math.max(r.left, q.left), top: Math.max(r.top, q.top), right: Math.min(r.right, q.right), bottom: Math.min(r.bottom, q.bottom) }; } } return r; };
      const sticky = (e) => { for (let p = e; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).position === 'sticky') return true; return false; };
      const scroller = (e) => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p); if (/(auto|scroll)/.test(o.overflowX + o.overflowY)) return p; } return null; };
      // topmost modal layer: things behind it are dimmed and not part of the layout under test
      const modals = [...document.querySelectorAll('#ui .reveal-host, #ui .overlay.center, #ui .overlay.win, #ui .overlay.lose, #ui .host.brief')].filter(vis);
      const top = modals.length ? modals.sort((a, b) => (+getComputedStyle(a).zIndex || 0) - (+getComputedStyle(b).zIndex || 0) || (a.compareDocumentPosition(b) & 4 ? -1 : 1))[modals.length - 1] : null;
      const live = (e) => !top || top.contains(e);
      const sel = '#ui button, #ui .pill, #ui .panel, #ui .dock, #ui .rail, #ui .card, #ui .playcard, #ui .hud-bl > *, #ui .hud-tl > *, #ui .hud-tr > *, #ui .sheet, #ui .tip, #ui .banner, #ui .toast, #ui .hint, #ui .node-name, #ui .coming, #ui .brief-col, #ui .era-card, #ui .page, #ui .home-title, #ui .tag, #ui .newrole';
      const els = [...document.querySelectorAll(sel)].filter((e) => vis(e) && live(e));
      // a scroller only "holds" an element when the element is clipped by it (inside its box or scrolled within it)
      for (const e of els) { const r = e.getBoundingClientRect(); if (r.left < -2 || r.top < -2 || r.right > vw + 2 || r.bottom > vh + 2) { if (!scroller(e)) out.push('OFF ' + nm(e) + ' ' + [r.left, r.top, r.right, r.bottom].map(Math.round)); } }
      // safe area: with insets on, nothing tappable may sit inside the notch strip (pages and sheets may paint there)
      if (SAFE) for (const e of els) { if (!/BUTTON/.test(e.tagName) && !e.matches('.card, .pill, .era-card')) continue; const r = clipTo(e); if (r.right - r.left < 4 || r.bottom - r.top < 4) continue; if (r.left < SAFE - 2 || r.right > vw - SAFE + 2) out.push('NOTCH ' + nm(e) + ' ' + [r.left, r.right].map(Math.round)); }
      for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
        const a = els[i], b = els[j]; if (a.contains(b) || b.contains(a)) continue;
        if (a.matches('.page') || b.matches('.page')) { const o = a.matches('.page') ? b : a; if (o.closest('.page') || !o.closest('.dock, .hud-tl, .hud-tr')) continue; } // the page only competes with the dock and corner HUD
        // by design: the tower panel may cover the bottom-left battle buttons and forecast while it is open (battle.ts placePanel)
        if ((a.closest('.panel') && b.closest('.hud-bl')) || (b.closest('.panel') && a.closest('.hud-bl'))) continue;
        // a sticky footer (Play / Replay) floats over the sheet content that scrolls under it
        if (scroller(a) && scroller(a) === scroller(b) && sticky(a) !== sticky(b)) continue;
        const ra = clipTo(a), rb = clipTo(b);
        const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left), h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
        if (w > 6 && h > 6) {
          // items in the same scroller that are clipped away from each other do not collide on screen
          const sa = scroller(a), sb = scroller(b);
          if (sa && sa === sb) { const s = sa.getBoundingClientRect(); const cut = (r) => r.bottom < s.top || r.top > s.bottom || r.right < s.left || r.left > s.right; if (cut(ra) || cut(rb)) continue; }
          out.push('HIT ' + nm(a) + ' x ' + nm(b) + ' ' + Math.round(w) + 'x' + Math.round(h));
        }
      }
      // clipped text: measure the text itself and compare it with every ancestor that hides overflow
      const tw = document.createTreeWalker(document.querySelector('#ui'), NodeFilter.SHOW_TEXT);
      const seen = new Set();
      for (let n = tw.nextNode(); n; n = tw.nextNode()) {
        if (!n.nodeValue.trim()) continue;
        const el = n.parentElement; if (seen.has(el) || !vis(el) || !live(el)) continue; seen.add(el);
        if (el.closest('.tag, .float, .floater, [aria-hidden="true"], .rv-stage, svg')) continue;
        const rg = document.createRange(); rg.selectNodeContents(n); const rects = [...rg.getClientRects()].filter((r) => r.width > 1);
        if (!rects.length) continue;
        const tr = { left: Math.min(...rects.map((r) => r.left)), right: Math.max(...rects.map((r) => r.right)), top: Math.min(...rects.map((r) => r.top)), bottom: Math.max(...rects.map((r) => r.bottom)) };
        const txt = '[' + n.nodeValue.trim().slice(0, 16) + ']';
        let reported = false; // also set when the text is cut on purpose (ellipsis, line clamp) or can be scrolled to
        for (let p = el; p && p.id !== 'ui'; p = p.parentElement) {
          const cs = getComputedStyle(p);
          if (cs.textOverflow === 'ellipsis' || cs.webkitLineClamp !== 'none' && cs.webkitLineClamp) { reported = true; break; } // truncation by design
          const ox = cs.overflowX, oy = cs.overflowY;
          if (/(auto|scroll)/.test(ox + oy)) { reported = true; break; } // scrollers show the rest on scroll
          if (ox === 'visible' && oy === 'visible') continue;
          const r = p.getBoundingClientRect();
          const dx = ox !== 'visible' ? Math.max(r.left - tr.left, tr.right - r.right) : 0, dy = oy !== 'visible' ? Math.max(r.top - tr.top, tr.bottom - r.bottom) : 0;
          if (dx > 2 || dy > 3) { out.push('CLIP ' + nm(el) + txt + ' by ' + nm(p) + ' ' + Math.round(Math.max(dx, dy)) + 'px'); reported = true; break; }
        }
        if (!reported && !scroller(el) && (tr.left < -2 || tr.right > vw + 2 || tr.top < -2 || tr.bottom > vh + 2)) out.push('OFF text ' + nm(el) + txt);
      }
      // touch targets
      if (TAP) for (const e of document.querySelectorAll('#ui button, #ui [role="button"], #ui .card, #ui .seg-b, #ui .tab, #ui input, #ui select, #ui .tile')) {
        if (!vis(e) || !live(e) || e.disabled) continue;
        const r = e.getBoundingClientRect(), s = scroller(e);
        if (s) { const q = s.getBoundingClientRect(); if (r.bottom < q.top || r.top > q.bottom || r.right < q.left || r.left > q.right) continue; }
        if (Math.min(r.width, r.height) < TAP - 0.5) out.push('SMALL ' + nm(e) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
      }
      return { out: [...new Set(out)], n: els.length, top: top ? nm(top) : '' };
    }, [TAP, SAFE]);
    const info = rep; rep = info.out;
    issues += rep.length;
    for (const l of rep) console.log(label + ': ' + l);
    if (!rep.length) console.log(label + ': clean (' + info.n + ' boxes' + (info.top ? ', layer ' + info.top : '') + ')');
  };
  const SHOTS = () => !!process.env.SHOTS;
  const home = async (tab, ms = 700) => { await ev((t) => { const a = window.stoneToSky; a.save.battle = null; a.home(t); }, tab); await setSafe(); await wait(ms); };
  const scene = async (label, fn) => { if (!want(label)) return; try { await fn(); await check(label); } catch (e) { console.log(label + ': SCENE FAILED ' + String(e.message || e).split('\n')[0]); } };

  // self-test (PLANT=1): plant one defect of each kind on the valley; every check must report it
  if (process.env.PLANT) await scene('home planted', async () => { await home(undefined, 300); await ev(() => {
    const tl = document.querySelector('.hud-tl'), b = document.createElement('button'); b.textContent = 'x'; b.style.cssText = 'width:20px;height:20px'; tl.append(b);
    const c = document.createElement('div'); c.className = 'pill'; c.style.cssText = 'position:absolute;left:45%;top:45%;width:44px;height:30px;overflow:hidden;white-space:nowrap'; c.textContent = 'A long label that is cut off'; document.querySelector('.home').append(c);
    const o = c.cloneNode(true); o.style.left = 'calc(100% - 20px)'; o.style.top = '30%'; o.textContent = 'off'; document.querySelector('.home').append(o);
    const h2 = c.cloneNode(true); h2.style.left = 'calc(45% + 10px)'; h2.style.top = 'calc(45% + 10px)'; h2.textContent = 'hit'; document.querySelector('.home').append(h2); }); await wait(200); });
  // the valley in several eras (after the markers' entrance pop)
  await scene('home stone', async () => { await home(undefined, 300); await ev(() => window.stoneToSky.screen.setEra('stone')); await wait(1700); });
  for (const era of ['jazz', 'sail', 'future']) await scene('home ' + era, async () => { await home(undefined, 200); await ev((e) => window.stoneToSky.screen.setEra(e), era); await wait(1700); });
  // every dock page and the side pages
  for (const t of ['build', 'towers', 'chests', 'challenges', 'settings', 'guide', 'timeline']) await scene('page ' + t, async () => { await home(undefined, 200); await ev(() => window.stoneToSky.screen.setEra('stone')); await home(t, 900); });
  await scene('page challenges tabs', async () => { await home('challenges', 700); const tabs = await page.$$('.page .tabs .tab'); if (tabs.length > 1) { await tabs[tabs.length - 1].click(); await wait(400); } });
  // chests: the odds sheet, then the reveal
  await scene('chests odds', async () => { await home('chests', 700); for (const b of await page.$$('.page .btn')) { if (/Odds/i.test(await b.textContent())) { await b.click(); break; } } await wait(400); });
  await scene('chests reveal', async () => { await ev(() => { const a = window.stoneToSky; for (const k of Object.keys(a.save.chests)) a.save.chests[k].unopened = Math.max(a.save.chests[k].unopened || 0, 3); }); await home('chests', 700); const o = await page.$('#open-chest'); if (o) await o.click(); await wait(1600); });
  await scene('chests reveal end', async () => { const sk = await page.$('.reveal-host .rv-skip'); if (sk && await sk.isVisible()) { await sk.click(); } await wait(900); });
  const shut = async () => { for (let i = 0; i < 3 && await page.$('.reveal-host'); i++) { const l = await page.$('.reveal-host .rv-later'); if (l && await l.isVisible()) await l.click(); else await ev(() => document.querySelectorAll('.reveal-host').forEach((e) => e.remove())); await wait(400); } };
  await shut();
  // the map briefing on the valley
  await scene('valley brief', async () => { await home(undefined, 200); await ev(() => { const a = window.stoneToSky; a.screen.briefing(a.dev.ERAS.jazz.maps[2]); }); await wait(700); });

  // battles: start (brief), planned, wave, tower panel, upgrade panel, pause, victory, defeat
  const battle = async (era, idx) => { await ev(([era, idx]) => { const a = window.stoneToSky; a.save.battle = null; const id = a.dev.ERAS[era].maps[idx]; a.startBattle({ mapId: id, mode: 'replay', seed: 11, roster: a.dev.meta.rosterFor(a.save, id) }); }, [era, idx]); await setSafe(); await wait(900); };
  const plan = async () => { for (let i = 0; i < 6; i++) { await ev(() => { const a = window.stoneToSky; const b = a.screen.b; if (b.projectReady()) b.chooseProject(0); a.dev.botPlan(b, {}); a.screen.refresh(true); }); await wait(200); } };
  const selectTower = (lvl) => ev((lvl) => { const a = window.stoneToSky, s = a.screen, b = s.b; b.st.supplies = 99999; const tws = b.st.towers.filter((t) => !b.tower(t.id) || true); const tw = tws.find((t) => { const d = a.dev.TOWER ? a.dev.TOWER[t.def] : null; return !d || d.kind !== 'support'; }) || tws[0]; if (!tw) return 'none'; for (let i = tw.lvl; i < lvl; i++) b.upgrade(tw.id, 0); s.select(0); s.select(tw.id); return tw.def + ':' + tw.lvl; }, lvl);
  for (const [era, idx] of [['stone', 1], ['jazz', 4], ['sail', 2], ['future', 3]]) {
    if (!['brief', 'planned', 'wave', 'panel', 'upgrade', 'pause'].some((w) => want(era + ' ' + w))) continue;
    await battle(era, idx); await check(era + ' brief');
    await plan(); if (want(era + ' planned')) await check(era + ' planned');
    await scene(era + ' panel plan', async () => { await selectTower(0); await wait(400); });
    await ev(() => window.stoneToSky.screen.select(0));
    await page.tap('#start-wave').catch(() => page.click('#start-wave').catch(() => {})); await wait(4500);
    await scene(era + ' wave', async () => {});
    // the speed tip and a new-enemy card at the same moment (the first wave of a fresh save shows both)
    await scene(era + ' wave tip+foe', async () => { await ev(() => { const s = window.stoneToSky.screen; s.queueRole('runner'); s.tips.show({ id: 'speed', anchor: () => document.querySelector('.speed') }); }); await wait(700); });
    await ev(() => { const s = window.stoneToSky.screen; s.tips.hide(); s.dropRole && s.dropRole(); });
    await scene(era + ' wave panel', async () => { await selectTower(0); await wait(400); });
    await scene(era + ' wave upgrade', async () => { await selectTower(1); await wait(400); });
    await scene(era + ' wave final', async () => { await selectTower(2); await wait(400); });
    await scene(era + ' pause', async () => { await ev(() => { const s = window.stoneToSky.screen; s.select(0); s.pause(true); }); await wait(500); });
    await ev(() => { const s = window.stoneToSky.screen; if (s.paused) s.pause(false); });
  }
  for (const [era, idx, won] of [['stone', 2, true], ['future', 1, true], ['jazz', 3, false], ['stone', 0, false]]) {
    const label = era + (won ? ' victory' : ' defeat');
    await scene(label, async () => { await battle(era, idx); await plan(); await ev((won) => window.stoneToSky.screen.finish(won), won); await wait(3200); });
  }
  await ev(() => { const a = window.stoneToSky; a.save.battle = null; a.home(); });
  console.log('total issues: ' + issues);
};
