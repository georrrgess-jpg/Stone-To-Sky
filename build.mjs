// Stone to Sky build script. Usage: node build.mjs [--watch] [--serve]
import { build, context } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';

const args = new Set(process.argv.slice(2));
const dev = args.has('--watch') || args.has('--serve');
const out = process.env.OUT || 'dist';

function copyStatic() {
  mkdirSync(out, { recursive: true });
  if (existsSync('assets')) cpSync('assets', join(out, 'assets'), { recursive: true });
  mkdirSync(join(out, 'fonts'), { recursive: true });
  const fonts = [
    ['@fontsource/lilita-one/files/lilita-one-latin-400-normal.woff2', 'lilita.woff2'],
    ['@fontsource/nunito/files/nunito-latin-700-normal.woff2', 'nunito-700.woff2'],
    ['@fontsource/nunito/files/nunito-latin-900-normal.woff2', 'nunito-900.woff2'],
    ['@fontsource/lora/files/lora-latin-600-italic.woff2', 'lora-600i.woff2'],
  ];
  for (const [src, name] of fonts) cpSync(join('node_modules', src), join(out, 'fonts', name));
  const css = readFileSync('src/styles.css', 'utf8');
  writeFileSync(join(out, 'styles.css'), css);
  writeFileSync(join(out, 'index.html'), readFileSync('index.html', 'utf8'));
}

const options = {
  entryPoints: ['src/main.ts'],
  bundle: true,
  format: 'iife',
  target: 'es2020',
  outfile: join(out, 'game.js'),
  minify: !dev,
  sourcemap: dev ? 'inline' : false,
  define: { __DEV__: dev ? 'true' : 'false' },
  logLevel: 'info',
};

if (!dev) rmSync(out, { recursive: true, force: true });
copyStatic();

if (args.has('--watch') || args.has('--serve')) {
  const ctx = await context(options);
  await ctx.rebuild();
  if (args.has('--watch')) await ctx.watch();
  if (args.has('--serve')) {
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.json': 'application/json', '.svg': 'image/svg+xml' };
    const port = Number(process.env.PORT || 5173);
    createServer((req, res) => {
      let p = normalize(decodeURIComponent((req.url || '/').split('?')[0]));
      if (p === '/' || p === '\\') p = '/index.html';
      const file = join(out, p);
      if (!file.startsWith(out) || !existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(readFileSync(file));
    }).listen(port, () => console.log(`Stone to Sky dev server: http://localhost:${port}`));
  }
} else {
  await build(options);
}
