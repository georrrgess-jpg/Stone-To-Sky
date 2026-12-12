// Drives the built game in headless Chromium with real touch or mouse input.
// usage: npm run build && npx http-server dist -p 5199 (or any static server), then
//   node tools/ui/run.cjs <name> <width> <height> tools/ui/01_lesson.cjs   (MOUSE=1 for mouse input, URL=... for another address)
// Needs Playwright (not a project dependency). Screenshots go to tools/ui/shots/.
const { chromium } = require('playwright');
const path = require('path');
require('fs').mkdirSync(path.join(__dirname, 'shots'), { recursive: true });
(async () => {
  const [name, w, h, stepsFile] = process.argv.slice(2);
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: +w, height: +h }, hasTouch: true, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', (e) => errs.push('PAGEERROR: ' + e.message + '\n' + (e.stack || '').split('\n').slice(0, 4).join('\n')));
  await page.goto(process.env.URL || 'http://localhost:5199/index.html');
  await page.waitForFunction(() => !document.querySelector('.splash'), null, { timeout: 20000 }).catch(() => errs.push('splash never left'));
  await page.waitForTimeout(600);
  const shot = async (n) => page.screenshot({ path: path.join(__dirname, 'shots', `${name}_${n}.png`) });
  if (stepsFile) await require(path.resolve(stepsFile))(page, shot, errs); else await shot('home');
  console.log(errs.length ? errs.join('\n') : 'no console errors');
  await browser.close();
})();
