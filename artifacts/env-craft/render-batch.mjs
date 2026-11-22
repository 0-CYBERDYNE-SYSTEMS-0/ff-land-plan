#!/usr/bin/env node
/**
 * Batch renderer for the environment-craft overhaul (untracked scratch tool).
 * Usage: node render-batch.mjs <outDir> <listFile> [--plan]
 * listFile: one `id|url-suffix` per line; url suffix appended after showcase.html#
 * Renders 3 shots concurrently.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const [outDir, listFile] = process.argv.slice(2, 4);
const jobs = readFileSync(listFile, 'utf8')
  .split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
  .map((l) => {
    const [id, suffix] = l.split('|');
    return { id, suffix };
  });
mkdirSync(outDir, { recursive: true });

const CONC = 3;
let i = 0;
function runNext() {
  if (i >= jobs.length) return;
  const { id, suffix } = jobs[i++];
  const out = join(outDir, `${id}.png`);
  const url = `http://localhost:5173/showcase.html#${suffix}&spin=0`;
  console.log(`[${new Date().toISOString()}] shot ${id} -> ${out}`);
  const res = spawnSync('node', ['tools/appshot.mjs', url, out, '1440x548',
    '--expect', 'showcase-ready 1', '--vt', '9000'], {
    stdio: 'inherit', cwd: '/Users/scrimwiggins/Dev/ff-land-plan',
    env: {
      ...process.env,
      FF_CHROME_BIN: '/Users/scrimwiggins/Library/Caches/ms-playwright/chromium-1248/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
    },
  });
  console.log(`[${id}] exit ${res.status}`);
  runNext();
}
for (let k = 0; k < CONC; k++) runNext();
