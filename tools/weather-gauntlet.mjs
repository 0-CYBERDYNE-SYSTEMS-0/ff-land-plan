#!/usr/bin/env node
/**
 * FarmFriend 12-Scenario Deterministic Weather Gauntlet Runner (CDP + WebGL).
 *
 * Drives Playwright's full Chromium ("Google Chrome for Testing") over CDP to:
 *  1. Capture all 12 canonical weather presets (+ optional diagnostic shader masks
 *     and 6-frame motion sweeps) with frozen deterministic clock (`?fffreeze=1`).
 *  2. Read `#ff-weather-probe` + `#ff-probe` (zero console/WebGL errors) + Perf HUD
 *     metrics (FPS, draw calls, triangles).
 *  3. Optionally run `threejs-visual-validation/scripts/measure.py` for quantitative
 *     `p1` black-level, `8x8` local contrast, saturation, and veil-audit telemetry.
 *  4. Emit a structured JSON telemetry report for the Herdr RSI critic/ratchet loop.
 *
 * Usage:
 *   node tools/weather-gauntlet.mjs --out "$TMPDIR/ff-weather-gauntlet" [--base http://localhost:5173] [--only heavy-rainstorm,snowfall-accumulation] [--debug-masks] [--motion]
 */
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';

const SCENARIOS = [
  { id: 'clear-noon', farmId: 1, fftime: 0.50 },
  { id: 'golden-hour', farmId: 1, fftime: 0.83 },
  { id: 'dawn-frost-dew', farmId: 1, fftime: 0.25 },
  { id: 'dense-fog', farmId: 1, fftime: 0.34 },
  { id: 'light-drizzle', farmId: 1, fftime: 0.46 },
  { id: 'heavy-rainstorm', farmId: 1, fftime: 0.52 },
  { id: 'thunderstorm-hail', farmId: 1, fftime: 0.64 },
  { id: 'snowfall-accumulation', farmId: 1, fftime: 0.48 },
  { id: 'freezing-rain-glaze', farmId: 1, fftime: 0.44 },
  { id: 'heatwave-drought', farmId: 4, fftime: 0.56 },
  { id: 'clear-night-fullmoon', farmId: 1, fftime: 0.05 },
  { id: 'greenhouse-storm-interior', farmId: 7, fftime: 0.50 },
];

const DEBUG_MASK_SPECS = [
  { id: 'heavy-rainstorm', farmId: 1, fftime: 0.52, dbg: 'wetnessMask' },
  { id: 'heavy-rainstorm', farmId: 1, fftime: 0.52, dbg: 'puddleRipples' },
  { id: 'snowfall-accumulation', farmId: 1, fftime: 0.48, dbg: 'snowMask' },
  { id: 'snowfall-accumulation', farmId: 1, fftime: 0.48, dbg: 'snowNormals' },
  { id: 'dawn-frost-dew', farmId: 1, fftime: 0.25, dbg: 'frostMask' },
];

function parseArgs(argv) {
  const get = (flag, fallback) => {
    const idx = argv.indexOf(flag);
    return idx !== -1 && argv[idx + 1] ? argv[idx + 1] : fallback;
  };
  const onlyRaw = get('--only', '');
  return {
    outDir: resolve(get('--out', join(process.env.TMPDIR || '/tmp', 'ff-weather-gauntlet'))),
    baseUrl: get('--base', 'http://localhost:5173').replace(/\/+$/, ''),
    only: onlyRaw ? new Set(onlyRaw.split(',').map((s) => s.trim()).filter(Boolean)) : null,
    debugMasks: argv.includes('--debug-masks'),
    motion: argv.includes('--motion'),
    settleMs: Number(get('--settle-ms', '2600')),
    width: Number(get('--width', '1280')),
    height: Number(get('--height', '720')),
  };
}

function findMeasurePy() {
  const candidates = [
    join(homedir(), '.agents/skills/threejs-visual-validation/scripts/measure.py'),
    join(homedir(), '.gemini/config/skills/threejs-visual-validation/scripts/measure.py'),
  ];
  return candidates.find((p) => existsSync(p)) ?? null;
}

function runMeasure(measurePy, pngPath) {
  if (!measurePy) return null;
  const res = spawnSync('python3', [measurePy, pngPath], { encoding: 'utf8', timeout: 20000 });
  if (res.status !== 0) return { error: (res.stderr || res.stdout || 'measure failed').trim() };
  return { raw: res.stdout.trim() };
}

async function captureOne(page, url, pngPath, settleMs) {
  const consoleErrors = [];
  const pageErrors = [];
  const onConsole = (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  };
  const onPageError = (err) => pageErrors.push(String(err));
  page.on('console', onConsole);
  page.on('pageerror', onPageError);

  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('canvas', { timeout: 20000 });
    await page.waitForTimeout(settleMs);

    const probe = await page.evaluate(() => {
      const wp = document.getElementById('ff-weather-probe');
      const bp = document.getElementById('ff-probe');
      const perf = Array.from(document.querySelectorAll('div,span')).find((el) =>
        /FPS\s+\d|Draws:\s*\d/i.test(el.textContent || ''),
      );
      return {
        weatherProbe: wp
          ? {
              text: wp.textContent || '',
              attrs: Object.fromEntries(Array.from(wp.attributes).map((a) => [a.name, a.value])),
            }
          : null,
        bootProbe: bp ? bp.textContent || '' : null,
        perfText: perf ? (perf.textContent || '').trim().slice(0, 180) : null,
      };
    });

    await page.screenshot({ path: pngPath, type: 'png' });
    return {
      ok: consoleErrors.length === 0 && pageErrors.length === 0,
      consoleErrors,
      pageErrors,
      ...probe,
    };
  } finally {
    page.off('console', onConsole);
    page.off('pageerror', onPageError);
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  mkdirSync(opts.outDir, { recursive: true });
  const measurePy = findMeasurePy();

  const launchOpts = {
    headless: true,
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'],
  };
  if (process.env.FF_CHROME_BIN && existsSync(process.env.FF_CHROME_BIN)) {
    launchOpts.executablePath = process.env.FF_CHROME_BIN;
  }

  const browser = await chromium.launch(launchOpts);
  const context = await browser.newContext({
    viewport: { width: opts.width, height: opts.height },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();

  const results = [];
  const chosen = opts.only ? SCENARIOS.filter((s) => opts.only.has(s.id)) : SCENARIOS;

  try {
    for (const sc of chosen) {
      const url = `${opts.baseUrl}/?ffview=world&ffweather=${sc.id}&fftime=${sc.fftime}&fffreeze=1&ffdebug=1#/farms/${sc.farmId}/map`;
      const pngPath = join(opts.outDir, `${sc.id}.png`);
      const cap = await captureOne(page, url, pngPath, opts.settleMs);
      const metrics = runMeasure(measurePy, pngPath);
      const entry = { ...sc, pngPath, ...cap, metrics };
      results.push(entry);
      const status = cap.ok ? 'PASS' : 'FAIL';
      console.log(`[${status}] ${sc.id} (farm ${sc.farmId}) ${cap.weatherProbe?.text ?? 'no-probe'} ${cap.perfText ?? ''}`);
      if (!cap.ok) {
        console.error(`  errors:`, cap.consoleErrors, cap.pageErrors);
      }
    }

    if (opts.debugMasks) {
      for (const spec of DEBUG_MASK_SPECS) {
        if (opts.only && !opts.only.has(spec.id)) continue;
        const url = `${opts.baseUrl}/?ffview=world&ffweather=${spec.id}&ffweatherDbg=${spec.dbg}&fftime=${spec.fftime}&fffreeze=1#/farms/${spec.farmId}/map`;
        const pngPath = join(opts.outDir, `${spec.id}__${spec.dbg}.png`);
        const cap = await captureOne(page, url, pngPath, opts.settleMs);
        results.push({ ...spec, pngPath, ...cap });
        console.log(`[MASK ${cap.ok ? 'PASS' : 'FAIL'}] ${spec.id}:${spec.dbg}`);
      }
    }

    if (opts.motion) {
      const motionDir = join(opts.outDir, 'motion');
      mkdirSync(motionDir, { recursive: true });
      const url = `${opts.baseUrl}/?ffview=world&ffweather=heavy-rainstorm&fftime=0.52&ffdebug=1#/farms/1/map`;
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForSelector('canvas', { timeout: 20000 });
      await page.waitForTimeout(1800);
      const box = await page.locator('canvas').boundingBox();
      if (box) {
        const cx = box.x + box.width * 0.5;
        const cy = box.y + box.height * 0.5;
        await page.mouse.move(cx, cy);
        await page.mouse.down();
        for (let step = 0; step < 6; step++) {
          await page.mouse.move(cx + step * 35, cy - step * 8, { steps: 3 });
          await page.waitForTimeout(180);
          await page.screenshot({ path: join(motionDir, `orbit-${step}.png`) });
        }
        await page.mouse.up();
      }
      console.log(`[MOTION] captured 6 stepped orbit frames in ${motionDir}`);
    }
  } finally {
    await browser.close();
  }

  const reportPath = join(opts.outDir, 'report.json');
  writeFileSync(reportPath, JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2));
  const failures = results.filter((r) => !r.ok);
  console.log(`Gauntlet complete: ${results.length - failures.length}/${results.length} clean. Report: ${reportPath}`);
  if (failures.length > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
