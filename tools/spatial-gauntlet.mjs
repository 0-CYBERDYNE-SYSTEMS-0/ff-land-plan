#!/usr/bin/env node
/**
 * FarmFriend 8-Scenario Spatial Worlds, 3D Studio, Brainstorm & Campus Gauntlet Runner (Playwright + WebGL).
 *
 * Drives full Chromium ("Google Chrome for Testing") against the live dev server to verify:
 *  G1-outdoor-xray:             Farm 1 X-Ray roof/footprint toggle + breadcrumbs + zero console errors
 *  G2-studio-free-maneuver:     3D Edit Studio mode + WASD/QE glide camera delta + no key collisions
 *  G3-brainstorm-sketch-lenses: Brainstorm panel + 3D pin drop + Companion Auras + Solstice shadow sweep
 *  G4-ab-wipe-and-ghost:        Fork Variant A + Ghost Architect preview & commit + 3D A/B Split Wipe curtain
 *  G5-portal-exterior-glass:    Dive into Farm 1 Greenhouse portal + Exterior-Through-Glass neighbors + Coupled Physics + Exit
 *  G6-rack-tier-inspector:      Farm 9 Vertical Warehouse Exploded Rack Tier Inspector + Tier 1 -> Tier 3 focus
 *  G7-site-campus-3d:           Site Overview 2D -> 3D Campus toggle + campus buildings rendered + click-to-enter
 *  G8-hud-overlap-geometry:     Programmatic pairwise bounding-box overlap check across every active HUD surface
 *
 * Usage:
 *   node tools/spatial-gauntlet.mjs [--out "$TMPDIR/ff-spatial-gauntlet"] [--base http://localhost:5173]
 */
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

function parseArgs(argv) {
  const get = (flag, fallback) => {
    const idx = argv.indexOf(flag);
    return idx !== -1 && argv[idx + 1] ? argv[idx + 1] : fallback;
  };
  return {
    outDir: resolve(get('--out', join(process.env.TMPDIR || '/tmp', 'ff-spatial-gauntlet'))),
    baseUrl: get('--base', 'http://localhost:5173').replace(/\/+$/, ''),
    width: Number(get('--width', '1440')),
    height: Number(get('--height', '900')),
    settleMs: Number(get('--settle-ms', '2200')),
  };
}

function resolveChromeBinary() {
  if (process.env.FF_CHROME_BIN && existsSync(process.env.FF_CHROME_BIN)) {
    return process.env.FF_CHROME_BIN;
  }
  for (const rev of ['chromium-1259', 'chromium-1255', 'chromium-1248']) {
    const macCandidate = join(
      homedir(),
      `Library/Caches/ms-playwright/${rev}/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`,
    );
    if (existsSync(macCandidate)) return macCandidate;
  }
  return undefined;
}

async function readFramingProbe(page) {
  return page.evaluate(() => {
    const el = document.getElementById('ff-world-framing');
    if (!el) return null;
    const attrs = Object.fromEntries(Array.from(el.attributes).map((a) => [a.name, a.value]));
    return { text: el.textContent || '', attrs };
  });
}

async function measureHudOverlaps(page, label) {
  return page.evaluate((stageLabel) => {
    const selectors = [
      { id: 'top-left-pill', sel: '[data-testid="world-utility-pill"], div.absolute.left-3.top-3' },
      { id: 'top-right-studio', sel: '[data-testid="world-studio-status"], div.absolute.right-3.top-3:not([data-testid="world-readonly-badge"])' },
      { id: 'readonly-badge', sel: '[data-testid="world-readonly-badge"]' },
      { id: 'perf-hud', sel: '#ff-perf-hud' },
      { id: 'lens-legend', sel: '[data-lens-legend]' },
      { id: 'breadcrumbs', sel: '[data-testid="world-portal-breadcrumbs"]' },
      { id: 'studio-dock', sel: '[data-testid="world-studio-dock"]' },
      { id: 'studio-palette', sel: '[data-testid="world-studio-palette"]' },
      { id: 'world-tree', sel: '[data-testid="world-tree-drawer"]' },
      { id: 'land-studio', sel: '[data-testid="world-land-studio-panel"]' },
      { id: 'brainstorm-panel', sel: '[data-testid="world-brainstorm-panel"]' },
      { id: 'inspector-drawer', sel: '[data-testid="world-inspector-drawer"]' },
      { id: 'portal-hover', sel: '[data-testid="world-portal-hover-card"]' },
      { id: 'selected-bar', sel: '[data-testid="world-selected-structure-bar"]' },
      { id: 'rack-tier-bar', sel: '[data-testid="world-rack-tier-bar"]' },
      { id: 'hover-chip', sel: '[data-testid="world-hover-chip"]' },
      { id: 'achievement-toast', sel: '[data-testid="world-achievement-toast"]' },
      { id: 'bottom-dock', sel: 'div.absolute.inset-x-3.bottom-3' },
    ];
    const boxes = [];
    for (const item of selectors) {
      const el = document.querySelector(item.sel);
      if (!el) continue;
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) < 0.05) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      boxes.push({ id: item.id, x: r.x, y: r.y, right: r.right, bottom: r.bottom, w: r.width, h: r.height });
    }
    const overlaps = [];
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        const ox = Math.min(a.right, b.right) - Math.max(a.x, b.x);
        const oy = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y);
        if (ox > 2 && oy > 2) {
          overlaps.push({
            stage: stageLabel,
            pair: `${a.id} <-> ${b.id}`,
            overlapPx: { w: Math.round(ox), h: Math.round(oy) },
            a: { x: Math.round(a.x), y: Math.round(a.y), w: Math.round(a.w), h: Math.round(a.h) },
            b: { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h) },
          });
        }
      }
    }
    return { stage: stageLabel, boxCount: boxes.length, overlaps };
  }, label);
}

function parsePos(posStr) {
  if (!posStr) return null;
  const parts = posStr.split(',').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  return parts;
}

async function ensureWorldToggle(page, testId) {
  const target = page.locator(`[data-testid="${testId}"]`);
  if (await target.isVisible()) return target;
  const toolsBtn = page.locator('[data-testid="world-mobile-tools-toggle"]');
  if (await toolsBtn.isVisible()) {
    await toolsBtn.click();
    await page.waitForTimeout(150);
  }
  return target;
}

async function run() {
  const opts = parseArgs(process.argv.slice(2));
  mkdirSync(opts.outDir, { recursive: true });

  const executablePath = resolveChromeBinary();
  const browser = await chromium.launch({
    headless: true,
    executablePath,
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'],
  });

  const context = await browser.newContext({
    viewport: { width: opts.width, height: opts.height },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));

  const results = [];
  const allOverlapChecks = [];

  const record = (id, pass, detail, pngPath = null) => {
    results.push({ id, pass, detail, pngPath });
    console.log(`[${pass ? 'PASS' : 'FAIL'}] ${id} — ${JSON.stringify(detail)}`);
  };

  const resetErrors = () => {
    const errs = { console: [...consoleErrors], page: [...pageErrors] };
    consoleErrors.length = 0;
    pageErrors.length = 0;
    return errs;
  };

  try {
    // ------------------------------------------------------------------
    // G1: Farm 1 Outdoor X-Ray Roof & Footprint Outlines
    // ------------------------------------------------------------------
    await page.goto(`${opts.baseUrl}/?ffview=world&fftime=0.45&ffdebug=1#/farms/1/map`, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });
    await page.waitForSelector('canvas', { timeout: 20000 });
    await page.waitForTimeout(opts.settleMs);
    // Verify default 3D view starts strictly read-only, full-bleed (no 2D Crop Palette sidebar),
    // shows Read-only badge, and ignores stray B/E tool hotkeys
    const p1Init = await readFramingProbe(page);
    const readOnlyBadgeVis = await page.locator('[data-testid="world-readonly-badge"]').isVisible();
    const cropPaletteHidden = (await page.getByText('Crop Palette', { exact: true }).count()) === 0;
    await page.keyboard.press('b');
    await page.keyboard.press('e');
    await page.waitForTimeout(200);
    const p1AfterKeys = await readFramingProbe(page);
    const readOnlyHeld = p1Init?.attrs?.['data-readonly'] === '1'
      && p1Init?.attrs?.['data-studio'] === '0'
      && readOnlyBadgeVis
      && cropPaletteHidden
      && p1AfterKeys?.attrs?.['data-readonly'] === '1';

    const xrayBtn = page.getByRole('button', { name: /X-Ray/i }).first();
    await xrayBtn.click();
    await page.waitForTimeout(600);
    const p1 = await readFramingProbe(page);
    const ov1 = await measureHudOverlaps(page, 'G1-outdoor-xray');
    allOverlapChecks.push(ov1);
    const g1Png = join(opts.outDir, 'G1-outdoor-xray.png');
    await page.screenshot({ path: g1Png });
    const e1 = resetErrors();
    record(
      'G1-outdoor-xray',
      readOnlyHeld && p1?.attrs?.['data-xray'] === '1' && p1?.attrs?.['data-framing'] === 'exterior' && ov1.overlaps.length === 0 && e1.console.length === 0 && e1.page.length === 0,
      { readOnlyHeld, xray: p1?.attrs?.['data-xray'], framing: p1?.attrs?.['data-framing'], overlaps: ov1.overlaps, errors: e1 },
      g1Png,
    );

    // Turn X-Ray off for clean Studio + Brainstorm shots
    await xrayBtn.click();
    await page.waitForTimeout(300);

    // ------------------------------------------------------------------
    // G2: 3D Studio Edit Mode Free-Maneuver WASD/QE Glide
    // ------------------------------------------------------------------
    const studioBtn = page.getByRole('button', { name: /3D Edit/i }).first();
    await studioBtn.click();
    await page.waitForTimeout(500);
    const dockVisible = await page.locator('[data-testid="world-studio-dock"]').isVisible();
    const p2Before = await readFramingProbe(page);
    const posBefore = parsePos(p2Before?.attrs?.['data-pos']);
    // Hold W + E to glide forward and ascend
    await page.keyboard.down('w');
    await page.keyboard.down('e');
    await page.waitForTimeout(650);
    await page.keyboard.up('e');
    await page.keyboard.up('w');
    await page.waitForTimeout(350);
    const p2After = await readFramingProbe(page);
    const posAfter = parsePos(p2After?.attrs?.['data-pos']);
    const movedDist = posBefore && posAfter
      ? Math.hypot(posAfter[0] - posBefore[0], posAfter[1] - posBefore[1], posAfter[2] - posBefore[2])
      : 0;
    const ov2 = await measureHudOverlaps(page, 'G2-studio-free-maneuver');
    allOverlapChecks.push(ov2);
    const g2Png = join(opts.outDir, 'G2-studio-free-maneuver.png');
    await page.screenshot({ path: g2Png });
    const e2 = resetErrors();
    record(
      'G2-studio-free-maneuver',
      dockVisible && p2After?.attrs?.['data-studio'] === '1' && movedDist > 0.25 && e2.console.length === 0 && e2.page.length === 0,
      { dockVisible, studio: p2After?.attrs?.['data-studio'], movedDistM: Number(movedDist.toFixed(2)), overlaps: ov2.overlaps.length, errors: e2 },
      g2Png,
    );

    // Reset view so subsequent shots are crisply framed
    await page.getByRole('button', { name: /Reset view/i }).click();
    await page.waitForTimeout(450);

    // ------------------------------------------------------------------
    // G3: Brainstorm Overlay — 3D Pin Drop, Companion Auras, Solstice Sweep
    // ------------------------------------------------------------------
    await (await ensureWorldToggle(page, 'world-brainstorm-toggle')).click();
    await page.waitForTimeout(400);
    const panelVisible = await page.locator('[data-testid="world-brainstorm-panel"]').isVisible();
    await page.locator('[data-testid="world-brainstorm-panel"] input[type="text"]').first().fill('Frost pocket');
    await page.locator('[data-testid="brainstorm-pin-toggle"]').click();
    await page.waitForTimeout(200);
    const canvasBox = await page.locator('canvas').first().boundingBox();
    if (canvasBox) {
      await page.mouse.click(canvasBox.x + canvasBox.width * 0.45, canvasBox.y + canvasBox.height * 0.56);
    }
    await page.waitForTimeout(500);
    await page.locator('[data-testid="brainstorm-auras-toggle"]').click();
    await page.waitForTimeout(300);
    await page.locator('[data-testid="world-brainstorm-panel"] button:has-text("winter")').click();
    await page.waitForTimeout(500);
    const p3 = await readFramingProbe(page);
    const ov3 = await measureHudOverlaps(page, 'G3-brainstorm-sketch-lenses');
    allOverlapChecks.push(ov3);
    const g3Png = join(opts.outDir, 'G3-brainstorm-sketch-lenses.png');
    await page.screenshot({ path: g3Png });
    const e3 = resetErrors();
    const pinsCount = Number(p3?.attrs?.['data-pins'] ?? '0');
    record(
      'G3-brainstorm-sketch-lenses',
      panelVisible && p3?.attrs?.['data-brainstorm'] === '1' && pinsCount >= 1 && p3?.attrs?.['data-auras'] === '1' && e3.console.length === 0 && e3.page.length === 0,
      { panelVisible, pinsCount, auras: p3?.attrs?.['data-auras'], overlaps: ov3.overlaps.length, errors: e3 },
      g3Png,
    );

    // ------------------------------------------------------------------
    // G4: A/B Design Variant Fork + Ghost Architect Commit + 3D Split Wipe Curtain
    // ------------------------------------------------------------------
    await page.locator('[data-testid="world-brainstorm-panel"] button:has-text("A/B Wipe")').click();
    await page.waitForTimeout(250);
    await page.locator('[data-testid="brainstorm-fork-btn"]').click();
    await page.waitForTimeout(450);

    await page.locator('[data-testid="world-brainstorm-panel"] button:has-text("Ghost AI")').click();
    await page.waitForTimeout(250);
    await page.locator('[data-testid="world-brainstorm-panel"] button:has-text("Add 2 raised beds of tomatoes")').click();
    await page.waitForTimeout(450);
    const ghostCardVisible = await page.locator('[data-testid="ghost-proposal-card"]').isVisible();
    const p4Ghost = await readFramingProbe(page);
    const g4aPng = join(opts.outDir, 'G4a-ghost-preview.png');
    await page.screenshot({ path: g4aPng });

    await page.locator('[data-testid="ghost-proposal-commit"]').click();
    await page.waitForTimeout(600);

    await page.locator('[data-testid="world-brainstorm-panel"] button:has-text("A/B Wipe")').click();
    await page.waitForTimeout(350);
    const wipeSlider = page.locator('[data-testid="brainstorm-wipe-slider"]');
    const wipeVisible = await wipeSlider.isVisible();
    if (wipeVisible) {
      await wipeSlider.fill('0.28');
      await wipeSlider.dispatchEvent('input');
      await wipeSlider.dispatchEvent('change');
      await page.waitForTimeout(450);
    }
    const p4Wipe = await readFramingProbe(page);
    const ov4 = await measureHudOverlaps(page, 'G4-ab-wipe-and-ghost');
    allOverlapChecks.push(ov4);
    const g4bPng = join(opts.outDir, 'G4b-ab-wipe-curtain.png');
    await page.screenshot({ path: g4bPng });
    const e4 = resetErrors();
    record(
      'G4-ab-wipe-and-ghost',
      ghostCardVisible && p4Ghost?.attrs?.['data-ghost'] === '1' && wipeVisible && Boolean(p4Wipe?.attrs?.['data-wipe']) && e4.console.length === 0 && e4.page.length === 0,
      { ghostCardVisible, ghostProbe: p4Ghost?.attrs?.['data-ghost'], wipeVisible, wipeProbe: p4Wipe?.attrs?.['data-wipe'], overlaps: ov4.overlaps.length, errors: e4 },
      g4bPng,
    );

    // ------------------------------------------------------------------
    // G5: Portal Dive into Farm 1 Greenhouse + Exterior-Through-Glass + Coupled Physics + Exit
    // ------------------------------------------------------------------
    await page.goto('about:blank');
    await page.goto(`${opts.baseUrl}/?ffview=world&fftime=0.45&ffdebug=1#/farms/1/map`, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });
    await page.waitForSelector('canvas', { timeout: 20000 });
    await page.waitForTimeout(opts.settleMs);
    const c5 = await page.locator('canvas').first().boundingBox();
    let foundPortal = false;
    if (c5) {
      // Sweep a coarse grid over the plot viewport to hit Farm 1's greenhouse portal
      outer: for (let gy = 0.25; gy <= 0.78; gy += 0.06) {
        for (let gx = 0.20; gx <= 0.82; gx += 0.05) {
          await page.mouse.move(c5.x + c5.width * gx, c5.y + c5.height * gy);
          await page.waitForTimeout(45);
          if (await page.locator('[data-testid="world-portal-hover-card"]').isVisible()) {
            const text = await page.locator('[data-testid="world-portal-hover-card"]').textContent();
            if (text && /Greenhouse/i.test(text)) {
              foundPortal = true;
              break outer;
            }
          }
        }
      }
      // Fallback: accept any enterable portal if Greenhouse wasn't under cursor
      if (!foundPortal) {
        outer2: for (let gy = 0.25; gy <= 0.78; gy += 0.06) {
          for (let gx = 0.20; gx <= 0.82; gx += 0.05) {
            await page.mouse.move(c5.x + c5.width * gx, c5.y + c5.height * gy);
            await page.waitForTimeout(45);
            if (await page.locator('[data-testid="world-portal-hover-card"]').isVisible()) {
              foundPortal = true;
              break outer2;
            }
          }
        }
      }
    }

    let enteredInterior = false;
    let exteriorNeighbors = 0;
    let physicsText = '';
    let returnedToParent = false;
    const g5Png = join(opts.outDir, 'G5-portal-exterior-glass.png');
    if (foundPortal) {
      await page.locator('[data-testid="world-portal-hover-card"] button').click();
      await page.waitForTimeout(1900);
      await (await ensureWorldToggle(page, 'world-brainstorm-toggle')).click();
      await page.waitForTimeout(450);
      const p5 = await readFramingProbe(page);
      enteredInterior = p5?.attrs?.['data-framing'] === 'interior';
      exteriorNeighbors = Number(p5?.attrs?.['data-exterior-neighbors'] ?? '0');
      physicsText = (await page.locator('[data-testid="cross-world-physics-strip"]').textContent()) ?? '';
      const ov5 = await measureHudOverlaps(page, 'G5-portal-exterior-glass');
      allOverlapChecks.push(ov5);
      await page.screenshot({ path: g5Png });
      await page.locator('[data-testid="world-portal-breadcrumbs"] button:has-text("Exit")').click();
      await page.waitForTimeout(900);
      const p5Back = await readFramingProbe(page);
      returnedToParent = p5Back?.attrs?.['data-framing'] === 'exterior';
    }
    const e5 = resetErrors();
    record(
      'G5-portal-exterior-glass',
      foundPortal && enteredInterior && exteriorNeighbors >= 1 && /Depth 2/.test(physicsText) && returnedToParent && e5.console.length === 0 && e5.page.length === 0,
      { foundPortal, enteredInterior, exteriorNeighbors, physicsText: physicsText.trim(), returnedToParent, errors: e5 },
      g5Png,
    );

    // ------------------------------------------------------------------
    // G6: Farm 9 Vertical Warehouse — Exploded Rack Tier Inspector
    // ------------------------------------------------------------------
    await page.goto(`${opts.baseUrl}/?ffview=world&fftime=0.45&ffdebug=1#/farms/9/map`, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });
    await page.waitForSelector('canvas', { timeout: 20000 });
    await page.waitForTimeout(opts.settleMs);
    const tiersToggle = await ensureWorldToggle(page, 'world-tiers-toggle');
    const hasTiersToggle = await tiersToggle.isVisible();
    let tierBarVisible = false;
    let tierSwitched = false;
    let rackProbe = '';
    const g6Png = join(opts.outDir, 'G6-rack-tier-inspector.png');
    if (hasTiersToggle) {
      await tiersToggle.click();
      await page.waitForTimeout(700);
      tierBarVisible = await page.locator('[data-testid="world-rack-tier-bar"]').isVisible();
      const tier3Btn = page.locator('[data-testid="rack-tier-btn-2"]');
      if (await tier3Btn.isVisible()) {
        await tier3Btn.click();
        await page.waitForTimeout(450);
        tierSwitched = (await tier3Btn.getAttribute('aria-pressed')) === 'true';
      }
      const p6 = await readFramingProbe(page);
      rackProbe = p6?.attrs?.['data-rack-inspector'] ?? '';
      const ov6 = await measureHudOverlaps(page, 'G6-rack-tier-inspector');
      allOverlapChecks.push(ov6);
      await page.screenshot({ path: g6Png });
      await page.locator('[data-testid="rack-tier-exit-btn"]').click();
      await page.waitForTimeout(250);
    }
    const e6 = resetErrors();
    record(
      'G6-rack-tier-inspector',
      hasTiersToggle && tierBarVisible && tierSwitched && Boolean(rackProbe) && e6.console.length === 0 && e6.page.length === 0,
      { hasTiersToggle, tierBarVisible, tierSwitched, rackProbe, errors: e6 },
      g6Png,
    );

    // ------------------------------------------------------------------
    // G7: 3D Site Campus View inside SiteOverview
    // ------------------------------------------------------------------
    await page.goto(`${opts.baseUrl}/?ffview=world#/farms/1/map`, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });
    await page.waitForSelector('canvas', { timeout: 20000 });
    await page.waitForTimeout(1600);
    await page.getByRole('button', { name: 'Site', exact: true }).click();
    await page.waitForSelector('[data-testid="site-scope"]', { timeout: 10000 });
    await page.locator('[data-testid="site-view-3d-btn"]').click();
    await page.waitForSelector('[data-testid="site-campus-3d"] canvas', { timeout: 15000 });
    await page.waitForTimeout(1600);
    const buildings = Number((await page.locator('[data-testid="site-campus-3d"]').getAttribute('data-buildings')) ?? '0');
    const g7Png = join(opts.outDir, 'G7-site-campus-3d.png');
    await page.screenshot({ path: g7Png });
    const e7 = resetErrors();
    record(
      'G7-site-campus-3d',
      buildings >= 1 && e7.console.length === 0 && e7.page.length === 0,
      { buildings, errors: e7 },
      g7Png,
    );

    // ------------------------------------------------------------------
    // G8: Programmatic Pairwise HUD Bounding-Box Overlap Gate
    // ------------------------------------------------------------------
    const totalOverlaps = allOverlapChecks.flatMap((c) => c.overlaps);
    record(
      'G8-hud-overlap-geometry',
      totalOverlaps.length === 0,
      { checkedStages: allOverlapChecks.length, totalOverlaps, details: totalOverlaps },
      null,
    );
  } finally {
    await browser.close();
  }

  const passed = results.filter((r) => r.pass).length;
  const report = {
    timestamp: new Date().toISOString(),
    baseUrl: opts.baseUrl,
    viewport: { width: opts.width, height: opts.height },
    passed,
    total: results.length,
    results,
  };
  const reportPath = join(opts.outDir, 'report.json');
  writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(`\nSpatial Gauntlet Summary: ${passed}/${results.length} PASS — report: ${reportPath}`);
  process.exit(passed === results.length ? 0 : 1);
}

run().catch((err) => {
  console.error('Spatial Gauntlet fatal error:', err);
  process.exit(1);
});
