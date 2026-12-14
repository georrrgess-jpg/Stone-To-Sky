// Loudness of every sound effect as the game plays it: each one rendered alone, offline, through the effects chain
// (samples, synth layers, per-sound trims and the level the game asks for), measured before the master compressor.
// usage: build, serve, then  URL=http://localhost:5400/index.html node tools/audio/sfxmeter.cjs [--json]
// Prints peak dBFS and the loudest 400 ms (K-weighted, about momentary LUFS), and the category target it is held to.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const src = fs.readFileSync(path.join(__dirname, '../../src/audio.ts'), 'utf8');
const names = [...src.match(/export type SfxName =([\s\S]*?);/)[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).filter((n) => n !== 'win' && n !== 'lose');
// the level each sound is asked for by the game (src/app.ts and the screens)
const VOL = { hit_soft: 0.5, hit_hard: 0.7, burn: 0.7, poof: 0.6, combo: 0.65, block: 0.6, stun: 0.5, bell: 0.6, coin: 0.6, shot_beam: 0.5, zap: 0.5 };
for (const n of names) if (n.startsWith('shot_') && n !== 'shot_beam' || n === 'drop') VOL[n] = 0.7;
/** category → target loudest-400 ms level (LUFS, before the master): busy sounds low, rewards and alarms highest. */
const CAT = (n) =>
  n === 'poof' ? ['defeat', -31] :
  /^(hit_|splash|burn|block|stun|zap|combo|shot_beam)/.test(n) ? ['combat-hit', -36] :
  /^(shot_|drop)/.test(n) ? ['combat-shot', -33] :
  /^(tap|click|pop|whoosh|back|invalid|ding|link|undo|chest_tile|chest_clasp|chest_wave|coin)$/.test(n) ? ['interface', -33] :
  /^(boss_arrive|wave_start|wave_clear|gate_hit|leak|horn|bell)$/.test(n) ? ['alarm', -25] :
  /^(final|chest_legend|chest_epic|unlock|star)$/.test(n) ? ['big reward', -23] :
  ['reward', -26];
const TRIM = Object.fromEntries([...(src.match(/const TRIM: [^=]+= \{([\s\S]*?)\};/) || ['', ''])[1].matchAll(/([a-z_]+): ([0-9.]+)/g)].map((m) => [m[1], +m[2]]));
(async () => {
  const base = process.env.URL || 'http://localhost:5400/index.html';
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage();
  await page.goto(base);
  await page.waitForFunction(() => window.stoneToSky && window.stoneToSky.audioSfxMeter, null, { timeout: 20000 });
  const r = await page.evaluate(([n, v, post]) => window.stoneToSky.audioSfxMeter(n, v, !post), [names.filter((n) => !/^(l_|knock|motif)/.test(n)), VOL, process.argv.includes('--post')]);
  await browser.close();
  const rows = Object.entries(r).map(([n, m]) => { const [cat, tgt] = CAT(n); return { n, cat, tgt, ...m, off: m.lufs - tgt }; });
  if (process.argv.includes('--json')) { console.log(JSON.stringify(rows)); return; }
  if (process.argv.includes('--trims')) { // the trims that would put every sound on its target, peaks kept under -4 dBFS
    const out = rows.map((x) => { let db = -x.off; db = Math.min(db, -4 - x.peak); const k = Math.max(0.2, Math.min(3, (TRIM[x.n] ?? 1) * Math.pow(10, db / 20))); return x.n + ': ' + k.toFixed(2); });
    console.log('{ ' + out.join(', ') + ' }'); return;
  }
  console.log('sound'.padEnd(14), 'peak'.padStart(7), 'LUFSm'.padStart(7), 'target'.padStart(7), 'off'.padStart(6), ' category');
  for (const x of rows) console.log(x.n.padEnd(14), x.peak.toFixed(1).padStart(7), x.lufs.toFixed(1).padStart(7), String(x.tgt).padStart(7), (x.off >= 0 ? '+' : '') + x.off.toFixed(1).padStart(5), ' ' + x.cat);
  const bad = rows.filter((x) => Math.abs(x.off) > 3 || x.peak > -3);
  console.log(bad.length ? 'outside ±3 dB of target or peak above -3 dBFS: ' + bad.map((x) => x.n).join(' ') : 'all within ±3 dB of target, peaks under -3 dBFS');
})();
