import { readFileSync } from 'node:fs';
import { expect, test, type Page, type Locator } from '@playwright/test';

const origin = 'http://127.0.0.1:' + Number(process.env.PORT ?? 4173);
const base = origin + '/ff-land-plan/#';
const map = base + '/farms/1/map';
const simulations = base + '/farms/1/simulations';
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const errors = new WeakMap<Page, string[]>();

async function guard(page: Page) {
  const failures: string[] = [];
  errors.set(page, failures);
  page.on('pageerror', e => failures.push(e.message));
  await page.route(url => /^https?:$/.test(url.protocol) && url.origin !== origin, route => route.abort('internetdisconnected'));
}
test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 0.25, actionTimeout: 10000 });
test.beforeEach(async ({ page }) => guard(page));
test.afterEach(async ({ page }) => { expect(errors.get(page)).toEqual([]); });

async function world(page: Page) {
  // Check the mounted scene, without continuously rasterizing software WebGL.
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 1000));
  await button(page, 'World').click({ timeout: 20000 });
  await expect.poll(async () => {
    if (!await page.locator('canvas[data-engine]').isVisible()) await page.clock.fastForward(350);
    return page.locator('canvas[data-engine]').isVisible();
  }, { timeout: 20000 }).toBe(true);
  await expect(button(page, '3D Edit')).toBeVisible({ timeout: 10000 });
}

test('R-01 S-01 nine seeded worlds in Blueprint and World', async ({ page }) => {
  // All 9 worlds mount WebGL on 2-core SwiftShader CI (historically ~1.8m vs 120s).
  test.setTimeout(240000);
  await page.clock.install();
  const fixture = JSON.parse(readFileSync('quality/beta/fixtures/environments/nine-worlds-paired.json', 'utf8'));
  expect(new Set(fixture.cases.map((c: { archetype: string }) => c.archetype))).toEqual(new Set([
    'open-field', 'garden-beds', 'greenhouse-glass', 'hoophouse', 'cold-frame',
    'grow-tent', 'grow-room', 'warehouse-vertical', 'container-farm',
    'shrimp-ras', 'aquaponics-house', 'aquaculture-pond',
    'garage', 'mushroom-house', 'shade-house', 'passive-solar-greenhouse',
    'urban-terrace', 'orchard-food-forest', 'houseplant-zone',
  ]));
  for (let id = 1; id <= 9; id++) {
    const url = base + '/farms/' + id + '/map';
    await page.goto(url);
    await expect(page.locator('canvas[tabindex="0"]')).toBeVisible();
    await expect(page.locator('h1')).toHaveText(/\S/);
    await expect(page.getByText('Ready', { exact: true })).toBeVisible();
    await world(page);
    await expect(page).toHaveURL(url);
    await button(page, 'Blueprint').click();
    await page.clock.resume();
  }
});

function frozenRun(version: 1 | 2) {
  const dayCount = version === 1 ? 120 : 180;
  const startDate = '2026-01-01';
  const id = 'frozen-' + version;
  return {
    id, label: id, farmId: 1, createdAt: startDate, status: 'complete',
    config: {
      farmId: 1, seed: 1, scenario: 'baseline', startDate, dayCount, interventions: [],
      tempDeltaC: 0, precipMultiplier: 1, cropModelVersion: 'crop-model-v' + version,
      basePlan: { farmId: 1, widthM: 2, heightM: 2, cellM: 0.25, allowOutsideBeds: true,
        ground: {}, planting: {}, updatedAt: startDate },
      modelInputs: version === 1 ? { model: 'run-inputs-v1', crops: [], soil: null } : {
        model: 'run-inputs-v2', crops: [], cropParameters: [], parameterSetVersion: 'crop-parameters-v3',
        qualification: { status: 'qualified', reasons: [] }, soil: { awcMmPerCm: 1.5, organicMatterPct: 2 },
      },
    },
    envSeries: Array.from({ length: dayCount }, (_, i) => ({
      date: new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10),
      provenance: { tMinC: 'model-estimate', tMaxC: 'model-estimate', precipMm: 'model-estimate', etoMm: 'model-estimate' },
      tMinC: 12, tMaxC: 24, precipMm: 0, etoMm: 2, gddBase10C: 8,
    })),
    summary: {
      daysSimulated: dayCount, rainMm: 0, irrigatedMm: 0, etoMmTotal: dayCount * 2, totalYieldKg: 0,
      yieldBasis: version === 1 ? 'fresh-matter' : 'dry-matter', yieldKgByCrop: {}, stressCellDays: 0,
      waterUseMm: 0, stressDays: { water: 0, heat: 0, cold: 0, nitrogen: 0 }, outbreakDays: 0,
      meanNitrogenKgHa: 0, harvestReadyDay: null, matureCells: 0, cellCount: 0, eventCounts: {},
    },
  };
}

async function records(page: Page, store: string, seed: ReturnType<typeof frozenRun>[] = []) {
  return page.evaluate(async ({ store, seed }) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('ff-pro-data', 4);
      req.onupgradeneeded = () => {
        for (const name of ['runs', 'seasons', 'ensembles', 'observations', 'calibrations', 'restoreJournal']) {
          if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    if (seed.length) localStorage.setItem('ff-pro:idb-runs-authoritative:v1', '1');
    const tx = db.transaction(store, seed.length ? 'readwrite' : 'readonly');
    const table = tx.objectStore(store);
    for (const run of seed) table.put(run, run.id);
    const all = table.getAll();
    db.close();
    return new Promise<unknown[]>((resolve, reject) => {
      tx.oncomplete = () => resolve(all.result);
      tx.onabort = () => reject(tx.error);
    });
  }, { store, seed });
}

async function seedRuns(page: Page, runs: ReturnType<typeof frozenRun>[]) {
  await page.goto(map);
  await expect(button(page, 'Blueprint')).toBeVisible();
  await records(page, 'runs', runs);
  await page.goto('about:blank');
  await page.goto(simulations);
}

test('R-02 X-07 compare mixed models, horizons and yield bases', async ({ page }) => {
  await seedRuns(page, [frozenRun(1), frozenRun(2)]);
  for (const id of [1, 2]) await page.getByLabel('Select frozen-' + id + ' for comparison').check();
  const panel = page.getByTestId('compare-panel');
  await expect(panel).toContainText('Yield values use different mass bases and are not compared.');
  const warnings = panel.getByTestId('compare-context-warnings');
  for (const text of ['modelVersion differs', 'horizon differs', 'Treat raw differences as benchmarks. A single cause cannot be inferred.']) {
    await expect(warnings).toContainText(text);
  }
  await button(page, 'Compare A/B in world').click();
  await expect(page).toHaveURL(/\?ffrun=frozen-1&ffghost=frozen-2#\/farms\/1\/map/);
});

test('R-03 generic CSV cannot self-certify measured provenance', async ({ page }) => {
  await page.goto(map);
  await button(page, 'Capture').click();
  await page.getByRole('tab', { name: /Sensor \/ Soil CSV/ }).click();
  await page.locator('input[accept=".csv,text/csv"]').setInputFiles({
    name: 'reading.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Date,Temperature (°C),evidenceOrigin,source\n2026-04-15,21,measured,measured\n'),
  });
  await button(page, 'Import 1 observations').click();
  await expect.poll(() => records(page, 'observations')).toContainEqual(expect.objectContaining({
    metric: 'airTempC', value: 21, evidenceOrigin: 'unknown',
  }));
});

test('R-04 long horizon and immutable frozen replay', async ({ page }) => {
  test.setTimeout(60000);
  const run = frozenRun(1);
  await seedRuns(page, [run]);
  const toggle = page.getByTestId('btn-new-simulation');
  await toggle.click();
  const days = page.getByTestId('input-duration');
  for (const value of ['3650', '9999']) {
    await days.fill(value);
    await expect(days).toHaveValue('3650');
  }
  await toggle.click();
  await button(page, 'Open in world').click();
  await expect(page).toHaveURL(/\?ffrun=frozen-1&ffview=world#\/farms\/1\/map/);
  await expect(page.locator('canvas[data-engine]')).toBeVisible({ timeout: 25000 });
  await page.goBack();
  await expect(page).toHaveURL(simulations);
  expect(await records(page, 'runs')).toEqual([run]);
});

async function planStats(page: Page) {
  await page.getByRole('tab', { name: /Insights/ }).click();
  await expect(page.getByText('Plan Stats', { exact: true })).toBeVisible();
  const stats = (await page.locator('body').innerText()).match(/Planted\n([^\n]+)[\s\S]*?Yield\n([^\n]+)/);
  expect(stats).toBeTruthy();
  return {
    planted: stats![1], yield: stats![2], heading: await page.locator('h1').innerText(), url: page.url(),
    world: await page.evaluate(() => JSON.parse(localStorage['ff-pro:v1']).selectedEnvironmentIds[1]),
  };
}

test('R-05 switching views preserves planting, yield and selected world', async ({ page }) => {
  test.setTimeout(60000);
  await page.goto(map);
  await page.clock.install();
  const before = await planStats(page);
  expect(before.world).toBeTruthy();
  await world(page);
  await button(page, 'Blueprint').click();
  expect(await planStats(page)).toEqual(before);
});

async function download(page: Page, trigger: Locator) {
  const [file] = await Promise.all([page.waitForEvent('download'), trigger.click()]);
  return readFileSync(await file.path());
}

test('R-06 exported map, schedule and editable plan bytes', async ({ page }) => {
  await page.goto(map);
  async function exported(name: string) {
    await button(page, 'Export').click();
    return download(page, page.getByRole('menuitem', { name }));
  }
  const png = await exported('Export PNG image');
  expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect(png.toString('ascii', 12, 16)).toBe('IHDR');
  for (const offset of [16, 20]) expect(png.readUInt32BE(offset)).toBeGreaterThan(100);
  const [header, ...rows] = (await exported('Export CSV schedule')).toString().split(/\r?\n/);
  expect(header).toMatch(/crop/i);
  expect(rows.some(row => row.includes('Tomato'))).toBe(true);
  const { plan } = JSON.parse((await exported('Export plan JSON')).toString());
  for (const layer of [plan.planting, plan.ground]) expect(Object.keys(layer).length).toBeGreaterThan(0);
});

test('R-08 restore v1, reload, export v2 and visit deep links', async ({ page }) => {
  await page.goto(base + '/');
  const backup = page.getByTestId('btn-export-backup-footer');
  const { appState } = JSON.parse((await download(page, backup)).toString());
  appState.farms.push({ ...appState.farms[0], id: 42, name: 'Legacy Patch' });
  appState.counters.farm = 43;
  appState.plans[42] = { farmId: 42, widthM: 5, heightM: 4, cellM: 0.25, allowOutsideBeds: true,
    ground: {}, planting: { '1,1': 1 }, updatedAt: '2026-06-01' };
  const legacy = { format: 'farmfriend-workspace-backup', version: 1, appState,
    stores: { runs: [], seasons: [], observations: [], calibrations: [] } };
  await page.getByTestId('input-restore-backup-file').setInputFiles({
    name: 'legacy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(legacy)),
  });
  await expect(page.getByTestId('workspace-restore-dialog')).toContainText('Legacy v1');
  await Promise.all([page.waitForEvent('load'), page.getByTestId('btn-confirm-restore').click()]);
  await expect(page.getByTestId('card-farm-42')).toContainText('Legacy Patch');
  const current = JSON.parse((await download(page, backup)).toString());
  expect(current).toMatchObject({ format: 'farmfriend-workspace', version: 2 });
  expect(current.appState.plans[42].planting).toEqual({ '1,1': 1 });
  for (const path of ['/crops', '/farms/7/map', '/farms/7/simulations', '/farms/1/calendar', '/farms/1/weather', '/farms/1/monitoring']) {
    await page.goto(base + path);
    await expect(page.locator('h1')).toHaveText(/\S/);
    await expect(page).toHaveURL(base + path);
  }
});

test('R-09 delayed weather, offline cache and first offline visit', async ({ page, browser }) => {
  const url = base + '/farms/1/weather';
  const time = '2026-05-01T12:00';
  let offline = false;
  await page.route('https://api.open-meteo.com/v1/forecast?*', async route => {
    if (offline) return route.abort('internetdisconnected');
    await new Promise(resolve => setTimeout(resolve, 450));
    await route.fulfill({ json: {
      current: { time, temperature_2m: 23, apparent_temperature: 22, relative_humidity_2m: 60,
        wind_speed_10m: 5, precipitation: 0, cloud_cover: 0, weather_code: 0 },
      hourly: { time: [time], uv_index: [3], soil_temperature_0cm: [17], soil_moisture_0_to_1cm: [0.23] },
      daily: { time: ['2026-05-01', '2026-05-02'], temperature_2m_max: [25, 25],
        temperature_2m_min: [12, 12], precipitation_sum: [0, 0], weather_code: [0, 0] },
    } });
  });
  await page.goto(url);
  const temp = page.getByText('23.0°C', { exact: true });
  await expect(temp).toBeVisible();
  await expect(page.getByText(/^Clear/i).first()).toBeVisible();
  offline = true;
  await page.reload();
  await expect(page.getByText('Cached', { exact: true })).toBeVisible();
  await expect(temp).toBeVisible();
  const fresh = await browser.newPage();
  try {
    await guard(fresh);
    await fresh.goto(url);
    await expect(fresh.getByText('Weather data unavailable')).toBeVisible({ timeout: 10000 });
    expect(errors.get(fresh)).toEqual([]);
  } finally {
    await fresh.close();
  }
});

test('R-11 modest network cold and warm loads and durable local save', async ({ page, context }) => {
  test.setTimeout(60000);
  const session = await context.newCDPSession(page);
  await session.send('Network.enable');
  await session.send('Network.emulateNetworkConditions', {
    offline: false, latency: 150, downloadThroughput: 200_000, uploadThroughput: 93_750,
  });
  async function load(warm: boolean) {
    const start = Date.now();
    if (warm) await page.reload({ waitUntil: 'commit' });
    else await page.goto(map, { waitUntil: 'commit' });
    await expect(button(page, 'Blueprint')).toBeVisible({ timeout: 20000 });
    return Date.now() - start;
  }
  const coldMs = await load(false);
  const warmMs = await load(true);
  await button(page, 'Settings').click();
  await page.getByRole('spinbutton').first().fill('19');
  const before = await page.evaluate(() => localStorage['ff-pro:v1']);
  expect(JSON.parse(before).farms).toHaveLength(21);
  const start = Date.now();
  await button(page, 'Apply').click();
  await page.waitForFunction(() => JSON.parse(localStorage['ff-pro:v1']).sites[1]?.environments[0].widthM === 19);
  const saveMs = Date.now() - start;

  console.log('[R-11-EXT]', JSON.stringify({ coldMs, warmMs, saveMs, coldUnder5s: coldMs < 5000, warmUnder5s: warmMs < 5000 }));
  expect(Math.max(coldMs, warmMs)).toBeLessThan(20000);
  expect(saveMs).toBeLessThan(2000);
});
