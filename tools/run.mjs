// Bundles a TypeScript tool for Node and runs it: `node tools/run.mjs tools/balance.ts`.
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const entry = process.argv[2];
if (!entry) { console.error('usage: node tools/run.mjs <tool.ts> [args]'); process.exit(2); }
const outdir = path.resolve('node_modules/.cache/tools');
mkdirSync(outdir, { recursive: true });
const outfile = path.join(outdir, path.basename(entry).replace(/\.ts$/, '.mjs'));
await build({ entryPoints: [entry], outfile, bundle: true, platform: 'node', format: 'esm', target: 'node18', define: { __DEV__: 'true' }, logLevel: 'warning' });
const r = spawnSync(process.execPath, [outfile, ...process.argv.slice(3)], { stdio: 'inherit' });
process.exit(r.status ?? 1);
