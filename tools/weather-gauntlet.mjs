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
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { inflateSync } from 'node:zlib';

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

const pondCamera = '20.6,3.2,14.6,16.5,0.12,9.5';
const POND_CHECK_SPECS = [
  { id: 'pond-rain-ripples', preset: 'heavy-rainstorm', farmId: 2, fftime: 0.52, camera: pondCamera },
  { id: 'pond-winter-ice', preset: 'snowfall-accumulation', farmId: 2, fftime: 0.48, camera: pondCamera },
];

const roofCamera = '14,11,5,6.8,1.4,-0.5';
const ROOF_CHECK_SPECS = [
  { id: 'shed-coop-roof-snow', preset: 'snowfall-accumulation', farmId: 1, fftime: 0.48, camera: roofCamera },
  { id: 'shed-coop-roof-snowMask', preset: 'snowfall-accumulation', farmId: 1, fftime: 0.48, camera: roofCamera, dbg: 'snowMask' },
  { id: 'shed-coop-roof-frostMask', preset: 'dawn-frost-dew', farmId: 1, fftime: 0.25, camera: roofCamera, dbg: 'frostMask' },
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

/**
 * Zero-dependency pure-Node PNG decoder + quantitative visual telemetry
 * (p1 black-level, p50 median luma, p99 highlight luma, mean saturation,
 * 8x8 local contrast, sky-band luma, plot-center luma, and frame-to-frame
 * temporal motion diff). Replaces external numpy-dependent scripts so Gate B/C
 * metrics ALWAYS populate cleanly on every developer & CI machine!
 */
function decodePngRgba(pngPath) {
  const buf = readFileSync(pngPath);
  if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47) {
    throw new Error(`Invalid PNG header: ${pngPath}`);
  }
  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorType = 6;
  const idats = [];
  let off = 8;
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const dataStart = off + 8;
    const dataEnd = dataStart + len;
    if (type === 'IHDR') {
      width = buf.readUInt32BE(dataStart);
      height = buf.readUInt32BE(dataStart + 4);
      bitDepth = buf[dataStart + 8];
      colorType = buf[dataStart + 9];
    } else if (type === 'IDAT') {
      idats.push(buf.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }
    off = dataEnd + 4;
  }
  if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2)) {
    throw new Error(`Unsupported PNG format bitDepth=${bitDepth} colorType=${colorType}`);
  }
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = inflateSync(Buffer.concat(idats));
  const out = new Uint8Array(width * height * 4);
  const prev = new Uint8Array(stride);
  const cur = new Uint8Array(stride);

  const paeth = (a, b, c) => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };

  let src = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[src++];
    for (let x = 0; x < stride; x++) {
      const val = raw[src++];
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      let recon = val;
      if (filter === 1) recon = (val + a) & 0xff;
      else if (filter === 2) recon = (val + b) & 0xff;
      else if (filter === 3) recon = (val + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) recon = (val + paeth(a, b, c)) & 0xff;
      cur[x] = recon;
    }
    const rowOut = y * width * 4;
    for (let px = 0; px < width; px++) {
      const si = px * bpp;
      const di = rowOut + px * 4;
      out[di] = cur[si];
      out[di + 1] = cur[si + 1];
      out[di + 2] = cur[si + 2];
      out[di + 3] = bpp === 4 ? cur[si + 3] : 255;
    }
    prev.set(cur);
  }
  return { width, height, data: out };
}

function measureCanvasRegion(pngPath, crop) {
  const { width, height, data } = decodePngRgba(pngPath);
  const x0 = crop ? Math.max(0, Math.floor(crop.x)) : 0;
  const y0 = crop ? Math.max(0, Math.floor(crop.y)) : 0;
  const x1 = crop ? Math.min(width, Math.ceil(crop.x + crop.width)) : width;
  const y1 = crop ? Math.min(height, Math.ceil(crop.y + crop.height)) : height;
  const cw = Math.max(1, x1 - x0);
  const ch = Math.max(1, y1 - y0);

  const hist = new Uint32Array(256);
  const tileSum = new Float64Array(64);
  const tileCnt = new Uint32Array(64);
  let total = 0;
  let lumaSum = 0;
  let satSum = 0;
  let skySum = 0;
  let skyCnt = 0;
  let centerSum = 0;
  let centerCnt = 0;

  for (let y = y0; y < y1; y += 2) {
    const ny = (y - y0) / ch;
    const ty = Math.min(7, Math.floor(ny * 8));
    for (let x = x0; x < x1; x += 2) {
      const nx = (x - x0) / cw;
      const tx = Math.min(7, Math.floor(nx * 8));
      const di = (y * width + x) * 4;
      const r = data[di] / 255;
      const g = data[di + 1] / 255;
      const b = data[di + 2] / 255;
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      const sat = mx > 1e-4 ? (mx - mn) / mx : 0;
      const bin = Math.min(255, Math.max(0, Math.round(luma * 255)));
      hist[bin]++;
      lumaSum += luma;
      satSum += sat;
      total++;
      const ti = ty * 8 + tx;
      tileSum[ti] += luma;
      tileCnt[ti]++;
      if (ny >= 0.08 && ny <= 0.26) {
        skySum += luma;
        skyCnt++;
      }
      if (nx >= 0.30 && nx <= 0.72 && ny >= 0.42 && ny <= 0.80) {
        centerSum += luma;
        centerCnt++;
      }
    }
  }

  const pct = (p) => {
    const target = total * p;
    let acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      if (acc >= target) return Number((i / 255).toFixed(4));
    }
    return 1;
  };
  const tileMeans = [];
  for (let i = 0; i < 64; i++) {
    if (tileCnt[i] > 0) tileMeans.push(tileSum[i] / tileCnt[i]);
  }
  const meanTile = tileMeans.reduce((a, b) => a + b, 0) / Math.max(1, tileMeans.length);
  const tileVar = tileMeans.reduce((a, v) => a + (v - meanTile) * (v - meanTile), 0) / Math.max(1, tileMeans.length);

  return {
    p1: pct(0.01),
    p50: pct(0.50),
    p99: pct(0.99),
    meanLuma: Number((lumaSum / Math.max(1, total)).toFixed(4)),
    meanSat: Number((satSum / Math.max(1, total)).toFixed(4)),
    localContrast8x8: Number(Math.sqrt(tileVar).toFixed(4)),
    skyBandLuma: Number((skySum / Math.max(1, skyCnt)).toFixed(4)),
    plotCenterLuma: Number((centerSum / Math.max(1, centerCnt)).toFixed(4)),
  };
}

function measureMotionSequence(framePaths, crop) {
  const frames = framePaths.map((p) => decodePngRgba(p));
  const pairs = [];
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1];
    const b = frames[i];
    const x0 = crop ? Math.max(0, Math.floor(crop.x)) : 0;
    const y0 = crop ? Math.max(0, Math.floor(crop.y)) : 0;
    const x1 = crop ? Math.min(a.width, Math.ceil(crop.x + crop.width)) : a.width;
    const y1 = crop ? Math.min(a.height, Math.ceil(crop.y + crop.height)) : a.height;
    let absSum = 0;
    let changed = 0;
    let total = 0;
    for (let y = y0; y < y1; y += 2) {
      for (let x = x0; x < x1; x += 2) {
        const di = (y * a.width + x) * 4;
        const d =
          (Math.abs(a.data[di] - b.data[di]) +
            Math.abs(a.data[di + 1] - b.data[di + 1]) +
            Math.abs(a.data[di + 2] - b.data[di + 2])) /
          (3 * 255);
        absSum += d;
        if (d > 0.04) changed++;
        total++;
      }
    }
    pairs.push({
      pair: `${i - 1}->${i}`,
      meanAbsDiff: Number((absSum / Math.max(1, total)).toFixed(4)),
      changedFrac: Number((changed / Math.max(1, total)).toFixed(4)),
    });
  }
  return pairs;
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
      const perf = document.getElementById('ff-perf-hud');
      const canvas = document.querySelector('canvas');
      const r = canvas ? canvas.getBoundingClientRect() : null;
      return {
        weatherProbe: wp
          ? {
              text: wp.textContent || '',
              attrs: Object.fromEntries(Array.from(wp.attributes).map((a) => [a.name, a.value])),
            }
          : null,
        bootProbe: bp ? bp.textContent || '' : null,
        perfText: perf ? (perf.textContent || '').trim() : null,
        canvasBox: r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null,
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
  let motionMetrics = null;
  let flickerMetrics = null;
  const chosen = opts.only ? SCENARIOS.filter((s) => opts.only.has(s.id)) : SCENARIOS;

  try {
    for (const sc of chosen) {
      const url = `${opts.baseUrl}/?ffview=world&ffweather=${sc.id}&fftime=${sc.fftime}&fffreeze=1&ffdebug=1#/farms/${sc.farmId}/map`;
      const pngPath = join(opts.outDir, `${sc.id}.png`);
      const cap = await captureOne(page, url, pngPath, opts.settleMs);
      const metrics = measureCanvasRegion(pngPath, cap.canvasBox);
      const entry = { ...sc, pngPath, ...cap, metrics };
      results.push(entry);
      const status = cap.ok ? 'PASS' : 'FAIL';
      console.log(`[${status}] ${sc.id} (farm ${sc.farmId}) ${cap.weatherProbe?.text ?? 'no-probe'} | ${cap.perfText ?? 'no-perf'} | p1=${metrics.p1} luma=${metrics.meanLuma} c8=${metrics.localContrast8x8}`);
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
      for (const ps of [...POND_CHECK_SPECS, ...ROOF_CHECK_SPECS]) {
        if (opts.only && !opts.only.has(ps.id)) continue;
        const mask = ps.dbg ? `&ffweatherDbg=${ps.dbg}` : '';
        const url = `${opts.baseUrl}/?ffview=world&ffweather=${ps.preset}&fftime=${ps.fftime}&ffcam=${ps.camera}${mask}&fffreeze=1&ffdebug=1#/farms/${ps.farmId}/map`;
        const pngPath = join(opts.outDir, `${ps.id}.png`);
        const cap = await captureOne(page, url, pngPath, opts.settleMs);
        const metrics = measureCanvasRegion(pngPath, cap.canvasBox);
        results.push({ ...ps, pngPath, ...cap, metrics });
        console.log(`[DETAIL ${cap.ok ? 'PASS' : 'FAIL'}] ${ps.id} (farm ${ps.farmId}) | luma=${metrics.meanLuma} c8=${metrics.localContrast8x8}`);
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
      const motionPaths = [];
      if (box) {
        // Start orbit drag in the open countryside margin (bottom-left of canvas) so raycasting
        // NEVER clicks/selects a planted farm cell or spawns floating crop hover tooltips!
        const startX = box.x + 36;
        const startY = box.y + box.height - 96;
        await page.mouse.move(startX, startY);
        await page.mouse.down();
        for (let step = 0; step < 6; step++) {
          await page.mouse.move(startX + (step + 1) * 32, startY - step * 4, { steps: 4 });
          await page.waitForTimeout(180);
          const fp = join(motionDir, `orbit-${step}.png`);
          await page.screenshot({ path: fp });
          motionPaths.push(fp);
        }
        await page.mouse.up();
        motionMetrics = measureMotionSequence(motionPaths, box);

        // Gate C sub-pixel stability check (frozen clock + 1px micro-nudge)
        const flickUrl = `${opts.baseUrl}/?ffview=world&ffweather=clear-noon&fftime=0.50&fffreeze=1#/farms/1/map`;
        await page.goto(flickUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page.waitForSelector('canvas', { timeout: 20000 });
        await page.waitForTimeout(1400);
        const f0 = join(motionDir, 'flicker-0.png');
        const f1 = join(motionDir, 'flicker-1.png');
        await page.screenshot({ path: f0 });
        await page.mouse.move(startX, startY);
        await page.mouse.down();
        await page.mouse.move(startX + 1, startY, { steps: 1 });
        await page.mouse.up();
        await page.waitForTimeout(160);
        await page.screenshot({ path: f1 });
        flickerMetrics = measureMotionSequence([f0, f1], box)[0] ?? null;
      }
      console.log(`[MOTION] captured 6 stepped orbit frames + Gate C sub-pixel check (${flickerMetrics ? `diff=${flickerMetrics.meanAbsDiff}` : 'n/a'}) in ${motionDir}`);
    }
  } finally {
    await browser.close();
  }

  const reportPath = join(opts.outDir, 'report.json');
  writeFileSync(reportPath, JSON.stringify({ generatedAt: new Date().toISOString(), results, motionMetrics, flickerMetrics }, null, 2));
  const failures = results.filter((r) => !r.ok);
  console.log(`Gauntlet complete: ${results.length - failures.length}/${results.length} clean. Report: ${reportPath}`);
  if (failures.length > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
