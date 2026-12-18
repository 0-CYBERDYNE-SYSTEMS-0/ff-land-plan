import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const previewOrigin = `http://127.0.0.1:${Number(process.env.PORT ?? 4173)}`;

async function blockExternalRequests(page: Page) {
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(previewOrigin) || url.startsWith('data:') || url.startsWith('blob:')) {
      return route.continue();
    }
    return route.abort('internetdisconnected');
  });
}

async function auditAccessibleNames(page: Page, routeLabel: string) {
  const issues = await page.evaluate((label) => {
    const problems: string[] = [];
    const controls = document.querySelectorAll<HTMLElement>('button, a[href]');
    for (const el of controls) {
      if (el.getAttribute('aria-hidden') === 'true') continue;
      if (el.closest('[aria-hidden="true"]')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 1 || rect.height <= 1) continue;
      const style = window.getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none') continue;
      if (el.classList.contains('sr-only') && document.activeElement !== el) continue;

      const ariaLabel = el.getAttribute('aria-label')?.trim() ?? '';
      const labelledBy = el.getAttribute('aria-labelledby');
      const labelledByText = labelledBy
        ? labelledBy
            .split(/\s+/)
            .map((id) => document.getElementById(id)?.textContent?.trim() ?? '')
            .join(' ')
            .trim()
        : '';
      const title = el.getAttribute('title')?.trim() ?? '';
      const text = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      const name = ariaLabel || labelledByText || text || title;
      if (!name) {
        problems.push(`[${label}] Unnamed <${el.tagName.toLowerCase()}> html=${el.outerHTML.slice(0, 140)}`);
      }
      if (el.tagName === 'BUTTON' && el.closest('a[href]')) {
        problems.push(`[${label}] Nested <button> inside <a>: "${name}"`);
      }
      if (el.tagName === 'A' && el.closest('button')) {
        problems.push(`[${label}] Nested <a> inside <button>: "${name}"`);
      }
    }
    return problems;
  }, routeLabel);
  expect(issues, `Accessibility audit issues on ${routeLabel}`).toEqual([]);
}

function rectsOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  const pad = 1;
  return !(
    a.x + a.width <= b.x + pad ||
    b.x + b.width <= a.x + pad ||
    a.y + a.height <= b.y + pad ||
    b.y + b.height <= a.y + pad
  );
}

test('O-01/O-03/O-04/R-09: welcome card dismiss, offline bundled help, and allowlisted diagnostics', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  await blockExternalRequests(page);
  await page.setViewportSize({ width: 1440, height: 900 });

  const t0 = Date.now();
  await page.goto('/ff-land-plan/#/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Farm Dashboard' })).toBeVisible();
  const dashboardMs = Date.now() - t0;

  const welcome = page.getByTestId('beta-welcome-card');
  await expect(welcome).toBeVisible();
  await expect(welcome).toContainText('nine represented growing worlds');
  await expect(welcome).toContainText('Reference-model agreement is not measured-trial accuracy');
  await expect(welcome).toContainText('no live hardware or vendor connection is promised');

  // Dismiss and verify persistence across reload (O-01).
  await page.getByTestId('btn-dismiss-beta-welcome').click();
  await expect(welcome).toHaveCount(0);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Farm Dashboard' })).toBeVisible();
  await expect(page.getByTestId('beta-welcome-card')).toHaveCount(0);

  // Open bundled offline help with external network aborted (O-03).
  await page.getByTestId('btn-open-help-footer').click();
  const dialog = page.getByTestId('beta-help-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Never clear browser site data as your first troubleshooting step');
  await expect(dialog).toContainText('full keyboard painting on the pointer-based 2D Blueprint canvas is not yet implemented');
  await expect(dialog).toContainText('Backup schema:');
  await expect(dialog).toContainText('v2');
  await expect(dialog).toContainText('IndexedDB:');
  await expect(dialog).toContainText('v4');
  await expect(dialog).toContainText('Open-Meteo');

  // Diagnostics tab allowlist & redaction + clipboard denial fallback (O-04).
  await page.getByTestId('tab-beta-feedback').click();
  await page.locator('#beta-feedback-note').fill(
    'Issue near 45.5231, -122.6765 calling https://secret.example.test/api?token=abc123',
  );
  const previewText = await page.getByTestId('diagnostic-preview-text').inputValue();
  const parsed = JSON.parse(previewText) as Record<string, unknown>;
  expect(parsed.format).toBe('farmfriend-diagnostic-summary');
  expect(parsed.coarsePage).toBe('dashboard');
  expect(parsed.backupFormatVersion).toBe(2);
  expect(parsed.idbSchemaVersion).toBe(4);
  expect(previewText).not.toContain('45.5231');
  expect(previewText).not.toContain('secret.example.test');
  expect(previewText).not.toContain('abc123');
  expect(previewText).toContain('[redacted-coord]');
  expect(previewText).toContain('[redacted-url]');

  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error('denied')) },
    });
  });
  await page.getByTestId('btn-copy-diagnostics').click();
  await expect(dialog).toContainText('Clipboard access was denied');

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(pageErrors).toEqual([]);
  console.log('[R-11]', JSON.stringify({ dashboardOfflineColdMs: dashboardMs }));
});

test('B-01/B-04/B-05/R-06: workspace backup download, preview/cancel, invalid reject, and fresh-profile restore', async ({ browser, page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  await blockExternalRequests(page);
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.goto('/ff-land-plan/#/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Farm Dashboard' })).toBeVisible();

  // Seed personal farm + measured & synthetic observations + 1 run with non-id key.
  await page.evaluate(async () => {
    localStorage.setItem('ff-pro:v1', JSON.stringify({
      sampleDataInitialized: true,
      demoSeedsVersion: 1,
      deletedSampleFarmIds: [1, 2, 3, 4, 5, 6, 7, 8, 9],
      farms: [{
        id: 42,
        name: 'Playwright Patch',
        lat: 45.5,
        lng: -122.6,
        areHa: 0.01,
        soilType: 'loam',
        createdAt: '2026-01-01',
        description: null,
      }],
      customCrops: [],
      cells: [],
      sensors: [],
      readings: {},
      simulations: [],
      ndvi: {},
      plans: {
        42: {
          farmId: 42,
          widthM: 5,
          heightM: 4,
          cellM: 0.25,
          allowOutsideBeds: true,
          ground: {},
          planting: { '1,1': 1 },
          updatedAt: '2026-06-01',
        },
      },
      sites: {},
      selectedEnvironmentIds: {},
      alertReads: {},
      simRuns: [],
      counters: { farm: 43, crop: 1000, sensor: 1, reading: 100, sim: 1 },
    }));
    localStorage.setItem('ff-pro:idb-runs-authoritative:v1', '1');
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
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['runs', 'observations'], 'readwrite');
      tx.objectStore('runs').put({ id: 'run:42:base', farmId: 42, label: 'PW Base' }, 'custom-run-key');
      tx.objectStore('observations').put({
        id: 'obs:42:m', farmId: 42, metric: 'airTempC', value: 22, date: '2026-06-02', source: 'csv', evidenceOrigin: 'measured', datasetId: 'pw-site',
      }, 'obs:42:m');
      tx.objectStore('observations').put({
        id: 'obs:42:s', farmId: 42, metric: 'airTempC', value: 19, date: '2026-06-03', source: 'csv', evidenceOrigin: 'synthetic',
      }, 'obs:42:s');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  });

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('card-farm-42')).toBeVisible();

  // Trigger real browser download and inspect actual file bytes (R-06).
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('btn-export-backup-footer').click(),
  ]);
  const downloadedPath = await download.path();
  expect(downloadedPath).toBeTruthy();
  expect(download.suggestedFilename()).toMatch(/^farmfriend-workspace-.*\.json$/);
  const rawJson = readFileSync(downloadedPath!, 'utf8');
  const bundle = JSON.parse(rawJson) as {
    format: string;
    version: number;
    mediaExcludedNote: string;
    authoritativeStoresManifest: Array<{ store: string; count: number }>;
    appState: { farms: Array<{ id: number; name: string }> };
    stores: { runs: Array<{ key: string }>; observations: Array<{ value: { evidenceOrigin: string } }> };
  };
  expect(bundle.format).toBe('farmfriend-workspace');
  expect(bundle.version).toBe(2);
  expect(bundle.mediaExcludedNote).toContain('ff-pro-media');
  expect(bundle.authoritativeStoresManifest.map((m) => m.store)).toEqual([
    'runs', 'seasons', 'ensembles', 'observations', 'calibrations',
  ]);
  expect(bundle.appState.farms.some((f) => f.name === 'Playwright Patch')).toBe(true);
  expect(bundle.stores.runs[0]?.key).toBe('custom-run-key');
  expect(bundle.stores.observations.map((o) => o.value.evidenceOrigin).sort()).toEqual(['measured', 'synthetic']);

  // B-04: invalid JSON fails safely without mutating workspace.
  await page.getByTestId('input-restore-backup-file').setInputFiles({
    name: 'bad.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{not valid json'),
  });
  const badDialog = page.getByTestId('workspace-restore-dialog');
  await expect(badDialog).toContainText('Your current workspace has not been changed.');
  await page.getByTestId('btn-cancel-restore').click();
  await expect(badDialog).toHaveCount(0);
  await expect(page.getByTestId('card-farm-42')).toBeVisible();

  // B-05: valid preview can be cancelled with zero reload/mutation.
  await page.getByTestId('input-restore-backup-file').setInputFiles(downloadedPath!);
  await expect(page.getByTestId('workspace-restore-dialog')).toContainText('Replaces local workspace in this browser');
  await expect(page.getByTestId('workspace-restore-dialog')).toContainText('1 measured/site, 1 synthetic');
  await page.getByTestId('btn-cancel-restore').click();
  await expect(page.getByTestId('workspace-restore-dialog')).toHaveCount(0);

  // Restore actual downloaded file into a brand-new isolated browser context (B-01 / R-06).
  const freshContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const freshPage = await freshContext.newPage();
  const freshErrors: string[] = [];
  freshPage.on('pageerror', (err) => freshErrors.push(err.message));
  await blockExternalRequests(freshPage);
  try {
    await freshPage.goto(`${previewOrigin}/ff-land-plan/#/`, { waitUntil: 'domcontentloaded' });
    await expect(freshPage.getByRole('heading', { name: 'Farm Dashboard' })).toBeVisible();
    await expect(freshPage.getByTestId('card-farm-42')).toHaveCount(0);

    await freshPage.getByTestId('input-restore-backup-file').setInputFiles(downloadedPath!);
    await expect(freshPage.getByTestId('workspace-restore-dialog')).toContainText('Preview workspace restore');
    await Promise.all([
      freshPage.waitForEvent('load'),
      freshPage.getByTestId('btn-confirm-restore').click(),
    ]);
    await expect(freshPage.getByTestId('card-farm-42')).toBeVisible({ timeout: 15_000 });

    const restoredIdb = await freshPage.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('ff-pro-data');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      try {
        const run = await new Promise<unknown>((resolve, reject) => {
          const req = db.transaction('runs', 'readonly').objectStore('runs').get('custom-run-key');
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        const obs = await new Promise<Array<{ evidenceOrigin?: string }>>((resolve, reject) => {
          const req = db.transaction('observations', 'readonly').objectStore('observations').getAll();
          req.onsuccess = () => resolve(req.result as Array<{ evidenceOrigin?: string }>);
          req.onerror = () => reject(req.error);
        });
        return { run, origins: obs.map((o) => o.evidenceOrigin).sort() };
      } finally {
        db.close();
      }
    });
    expect(restoredIdb.run).toMatchObject({ id: 'run:42:base', label: 'PW Base' });
    expect(restoredIdb.origins).toEqual(['measured', 'synthetic']);
    expect(freshErrors).toEqual([]);
  } finally {
    await freshContext.close();
  }
  expect(pageErrors).toEqual([]);
});

test('O-02/O-05/R-05/R-10/R-11: accessible names, no nested interactives, 390px and 200% zoom header layout', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  await blockExternalRequests(page);
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.goto('/ff-land-plan/#/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Farm Dashboard' })).toBeVisible();
  await auditAccessibleNames(page, 'dashboard-1440');

  // Navigate to FarmForm via UI link (no dev query strings) and audit names.
  await page.getByTestId('btn-add-farm').click();
  await expect(page.getByRole('heading', { name: 'Add a Garden' })).toBeVisible();
  await auditAccessibleNames(page, 'farm-new-1440');

  // Navigate back to Dashboard and open Blueprint via welcome card without query strings.
  await page.getByRole('button', { name: 'Back to dashboard' }).click();
  await expect(page.getByTestId('beta-welcome-card')).toBeVisible();
  const tMap = Date.now();
  await page.getByRole('link', { name: /Open Blueprint & 3D/i }).click();
  await expect(page.getByRole('button', { name: 'Blueprint', exact: true })).toBeVisible({ timeout: 15_000 });
  const blueprintMs = Date.now() - tMap;
  expect(new URL(page.url()).search).toBe('');
  await auditAccessibleNames(page, 'plot-designer-1440');

  // 390x844 mobile viewport: title and view toggle do not overlap; title not crushed.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(100);
  await auditAccessibleNames(page, 'plot-designer-390');
  const headingBox390 = await page.locator('h1').first().boundingBox();
  const backBox390 = await page.getByRole('button', { name: 'Back to dashboard' }).boundingBox();
  const bpBox390 = await page.getByRole('button', { name: 'Blueprint', exact: true }).boundingBox();
  expect(headingBox390).not.toBeNull();
  expect(headingBox390!.width).toBeGreaterThanOrEqual(100);
  if (backBox390) expect(rectsOverlap(headingBox390!, backBox390)).toBe(false);
  if (bpBox390) expect(rectsOverlap(headingBox390!, bpBox390)).toBe(false);

  // 720x450 viewport (1440x900 at 200% zoom equivalent).
  await page.setViewportSize({ width: 720, height: 450 });
  await page.waitForTimeout(100);
  const headingBox200 = await page.locator('h1').first().boundingBox();
  const bpBox200 = await page.getByRole('button', { name: 'Blueprint', exact: true }).boundingBox();
  expect(headingBox200).not.toBeNull();
  expect(headingBox200!.width).toBeGreaterThanOrEqual(100);
  if (bpBox200) expect(rectsOverlap(headingBox200!, bpBox200)).toBe(false);

  // Navigate to Simulations via header button without dev query strings.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: 'Simulate', exact: true }).click();
  await expect(page).toHaveURL(/#\/farms\/\d+\/simulations$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(pageErrors).toEqual([]);
  console.log('[R-11]', JSON.stringify({ blueprintNavMs: blueprintMs }));
});

test('local photo log: save, preview, reload persistence, backup media-exclusion notice, and delete', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  await blockExternalRequests(page);
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.goto('/ff-land-plan/#/farms/1/map', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('button', { name: 'Capture', exact: true })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Capture', exact: true }).click();

  // Valid 1x1 PNG (no EXIF GPS -> offline, deterministic).
  const tinyPng = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
    'base64',
  );
  await page.getByTestId('input-quick-capture-photo').setInputFiles({
    name: 'north-bed.png',
    mimeType: 'image/png',
    buffer: tinyPng,
  });
  await expect(page.getByTestId('btn-save-photo-local')).toBeVisible();
  await page.getByTestId('btn-save-photo-local').click();

  const list = page.getByTestId('saved-photos-list');
  await expect(list).toBeVisible();
  await expect(list).toContainText('Saved local photos (1)');
  await expect(list).toContainText('north-bed.png');
  await expect(list).toContainText('excluded from JSON backups');

  // Open preview lightbox and close with Escape.
  await page.getByRole('button', { name: 'Preview north-bed.png' }).click();
  await expect(page.getByTestId('saved-photo-preview-dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('saved-photo-preview-dialog')).toHaveCount(0);

  // Reload and confirm persistence in IndexedDB ff-pro-media.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('button', { name: 'Capture', exact: true })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Capture', exact: true }).click();
  await expect(page.getByTestId('saved-photos-list')).toContainText('north-bed.png');

  // Export backup and verify concrete excluded-media count warning appears in toast.
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('btn-export-backup-footer').click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^farmfriend-workspace-.*\.json$/);
  await expect(page.getByText(/Excluded local media: 1 photo\(s\)/)).toBeVisible();

  // Delete saved photo and confirm the list disappears.
  await page.getByRole('button', { name: 'Delete saved photo north-bed.png' }).click();
  await expect(page.getByTestId('saved-photos-list')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
