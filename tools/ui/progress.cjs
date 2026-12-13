// Gives the save story progress through `eras` eras (all five maps each) using the game's own result rules.
module.exports = (page, eras = 11, opts = {}) => page.evaluate(([eras, opts]) => {
  const a = window.stoneToSky, d = a.dev, s = a.save;
  const order = Object.keys(d.ERAS).slice(0, eras);
  const stats = { leaks: [], spent: 500, sold: 0, kills: 0, maxTowers: 6, dupKind: false, usedSupport: true, finals: 2, retries: 0, early: 0, proofs: {} };
  for (const e of order) for (const m of d.ERAS[e].maps) { if (opts.stop === m) return; d.meta.applyOutcome(s, { map: m, mode: 'story', won: true, health: opts.health || 20, healthMax: 20, project: 0, supplies: 100, stats }); }
  s.seen.lesson = true; a.persist(); a.home();
}, [eras, opts]);
