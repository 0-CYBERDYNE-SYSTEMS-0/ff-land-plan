#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: {
  seed: { type: 'string', default: '20260101' },
  out: { type: 'string' },
  check: { type: 'boolean' },
} });
const seed = Number(values.seed);
if (!/^-?\d+$/.test(values.seed) || !Number.isSafeInteger(seed)) throw new Error('Expected --seed <safe integer>');
const out = values.out ? resolve(values.out) : fileURLToPath(new URL('../quality/beta/fixtures/observations/', import.meta.url));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const json = data => JSON.stringify(data, null, 2) + '\n';

function mulberry32(initial) {
  let state = initial >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let n = Math.imul(state ^ (state >>> 15), state | 1);
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

const random = mulberry32(seed);
const worlds = ['open-field', 'garden-beds', 'greenhouse-glass', 'hoophouse', 'cold-frame',
  'grow-tent', 'grow-room', 'warehouse-vertical', 'container-farm'];
const date = day => new Date(Date.UTC(2025, 11, 18 + day)).toISOString().slice(0, 10);
const split = { train: [date(0), date(13)], holdout: [date(14), date(20)] };
const floor = { target: 'floor', growingSpaceId: '', levelId: '' };
const metrics = { 'Air temperature (°C)': ['airTempC', '°C'], 'Relative humidity (%)': ['rhPct', '%'],
  'DLI (mol/m²/day)': ['dliMol', 'mol/m²/day'], 'Soil moisture (%)': ['soilMoistureFrac', '%'] };
const files = new Map();
const fixtures = [];

function add(file, csv, details) {
  files.set(file, csv);
  fixtures.push({ file, sha256: sha256(csv), evidenceOrigin: 'synthetic', source: 'csv', ...details });
}

// Integer tenths and hundredths avoid platform-dependent trigonometry.
function truth(w, t, d) {
  const outdoor = 12 + d % 7;
  return {
    air: 15 + w + t + (d % 7) / 2,
    rh: 55 + (3 * d + w) % 15 - 2 * t,
    light: w === 2 ? outdoor * 0.7 : outdoor + t,
    moisture: 42 - 2 * (d % 5) + t,
    outdoor,
  };
}

// Opposite deviations stay within the same split. No holdout information
// enters the training mean. Each target consumes exactly ten PRNG draws.
function noiseSeries() {
  const noise = [];
  for (let i = 0; i < 10; i++) {
    const e = (Math.floor(random() * 41) - 20) / 100;
    noise.push(e, -e);
  }
  return [...noise, 0];
}

for (const [w, world] of worlds.entries()) {
  const environmentId = 'synthetic-' + world;
  const targets = [floor];
  if (['grow-room', 'warehouse-vertical', 'container-farm'].includes(world)) {
    for (const levelId of ['lower', 'upper']) {
      targets.push({ target: 'growing-level', growingSpaceId: environmentId + '-rack', levelId });
    }
  }
  const header = ['date', 'id', 'evidenceOrigin', 'environmentId', 'target', 'growingSpaceId', 'levelId',
    'quality', 'split', ...Object.keys(metrics), 'baselineC', 'outdoorMol'];
  const rows = [header.join(',')];
  const bias = world === 'greenhouse-glass' ? 2 : 0;
  const gap = world === 'open-field';
  const suspect = world === 'garden-beds';
  const expected = [];
  for (const [t, scope] of targets.entries()) {
    const noise = noiseSeries();
    for (let d = 0; d < 21; d++) {
      const base = truth(w, t, d);
      const flagged = suspect && d === 3;
      rows.push([date(d), [environmentId, t, date(d)].join(':'), 'synthetic', environmentId,
        scope.target, scope.growingSpaceId, scope.levelId, flagged ? 'suspect' : 'ok', d < 14 ? 'train' : 'holdout',
        (base.air + bias + noise[d] + (flagged ? 12 : 0)).toFixed(2), base.rh, base.light.toFixed(1),
        gap && d === 5 ? '' : base.moisture, base.air.toFixed(1), base.outdoor].join(','));
    }
    const train = noise.slice(0, 14).filter((_, i) => !(suspect && i === 3));
    const mean = a => a.reduce((sum, n) => sum + n, 0) / a.length;
    const fitted = mean(train) + bias;
    const residual = noise.slice(14).map(e => e + bias - fitted);
    expected.push({ targetIndex: t, trainingPairs: train.length, holdoutPairs: 7,
      trainBiasC: +fitted.toFixed(8), correctedHoldoutBiasC: +mean(residual).toFixed(8),
      correctedHoldoutMaeC: +mean(residual.map(Math.abs)).toFixed(8) });
  }
  add(environmentId + '.csv', rows.join('\n') + '\n', {
    valid: true, world, worldIndex: w, environmentId, targets, dateRange: [date(0), date(20)], split, metrics,
    rows: rows.length - 1, biasC: bias, missingness: gap ? 'd=5 soil moisture blank' : 'none',
    outliers: suspect ? 'd=3 air +12 °C, mark entire row suspect and omit from fitting and scores' : 'none',
    expectedImport: { observations: (rows.length - 1) * 4 - Number(gap), suspectObservations: suspect ? 4 : 0 },
    expectedAirScores: expected,
    ...(bias && { calibration: { coverTransmission: 0.7, trainingDliPairs: 14, holdoutDliPairs: 7,
      forcing: 'Use outdoorMol as natural DLI with zero supplemental PPFD and no clipping. Score against measured DLI.',
      controls: 'First 13 days are insufficient. With DLI only and all outdoorMol zero, transmission is unidentifiable.' } }),
  });
}

const edgeMetrics = { 'Air temperature (°F)': ['airTempC', '°F'], 'Yield (g)': ['yieldKg', 'g'],
  'Soil moisture (%)': ['soilMoistureFrac', '%'], 'DLI (mol/m²/day)': ['dliMol', 'mol/m²/day'] };
const leap = '2024-02-29,synthetic-leap,synthetic,"68","1,250",40,0,"leap, ""dark"""';
add('synthetic-edge-valid.csv', [
  ['date', 'id', 'evidenceOrigin', ...Object.keys(edgeMetrics), 'note'].join(','),
  leap,
  '2024-02-28,synthetic-before,synthetic,50,500,25,"","unknown light"',
  leap,
  '2024-03-01,synthetic-after,synthetic,77,250,30,12,"after leap day"',
].join('\n') + '\n', {
  valid: true, world: 'open-field', environmentId: 'synthetic-open-field', targets: [floor],
  dateRange: ['2024-02-28', '2024-03-01'], split: null, metrics: edgeMetrics, rows: 4,
  construction: 'Literal conversion examples, no bias, noise or outliers. DLI absent on Feb 28.',
  expectedImport: { beforeDedup: 15, observations: 11, identicalRows: [2, 4], reimportAdded: 0,
    leapDay: { airTempC: 20, yieldKg: 1.25, soilMoistureFrac: 0.4, dliMol: 0 } },
  expectedScore: 'Sort by date. Two unique known DLI values including zero. No fit from three dates.',
});

function invalid(name, header, rows, errors) {
  add('invalid/invalid-' + name + '.csv', [header, ...rows].join('\n') + '\n', {
    valid: false, world: 'open-field', environmentId: 'synthetic-open-field', targets: [floor],
    split: null, dateRange: null, construction: 'Literal rejection probes without stochastic noise or bias.',
    metrics: Object.fromEntries(Object.entries(metrics).filter(([label]) => header.split(',').includes(label))),
    expectedImport: { observations: 0, errors }, expectedScore: 'No pairs. Reject entire file.',
  });
}
invalid('dates', 'date,evidenceOrigin,Air temperature (°C)', [
  '2026-02-30,synthetic,19', '04/05/2026,synthetic,20',
], { 2: 'Impossible calendar date', 3: 'Ambiguous day/month in auto mode' });
invalid('values', 'date,evidenceOrigin,Air temperature (°C),Relative humidity (%),DLI (mol/m²/day)', [
  '2026-01-01,synthetic,NaN,,', '2026-01-02,synthetic,Infinity,,', '2026-01-03,synthetic,,,-1',
  '2026-01-04,synthetic,,150%,', '2026-01-05,synthetic,hot,,',
], { 2: 'NaN', 3: 'Infinity', 4: 'Negative DLI', 5: 'RH above 100%', 6: 'Nonnumeric air temperature' });
invalid('structure', 'date,evidenceOrigin,id,target,growingSpaceId,levelId,Air temperature (°C)', [
  '2026-01-01,synthetic,conflict,floor,,,20', '2026-01-01,synthetic,conflict,floor,,,21',
  '2026-01-02,synthetic,unknown,growing-level,missing-rack,missing-tier,18',
  '2026-01-03,synthetic,broken,floor,,,"23',
], { 3: 'Conflicts with row 2', 4: 'Unknown target', 5: 'Unclosed quote blocks parsing. Preview rows 2–4 separately for semantic checks.' });

files.set('manifest.json', json({
  generatorVersion: '1.0.0', seed, prng: 'Mulberry32 v1, unsigned 32-bit seed, world then target order',
  evidenceOrigin: 'synthetic', source: 'csv', timezone: 'UTC', siteId: 'synthetic-example',
  identity: 'Dataset file + row id + metric. Reject conflicting identities. Collapse identical repeats before scoring.',
  sampling: 'One daily sample per target on each inclusive date for each world. No interpolation. Edge and invalid files are literal probes.',
  truth: {
    indices: 'w = worldIndex, t = zero-based target index, d = days since 2025-12-18 UTC',
    airTempC: 'baselineC = 15 + w + t + (d mod 7)/2',
    rhPct: '55 + ((3*d + w) mod 15) - 2*t',
    dliMol: 'outdoorMol = 12 + (d mod 7). Interior DLI = 0.70*outdoorMol for greenhouse-glass, otherwise outdoorMol + t.',
    soilMoistureFrac: '(42 - 2*(d mod 5) + t)/100',
    measurement: 'Air = baselineC + biasC + noise + listed outlier. Other values exact unless blank.',
    noise: 'Ten successive pairs (+e,-e) then zero per target, e = (floor(41*U)-20)/100 °C. Each split has zero mean before exclusions.',
  },
  scoring: 'Per target, exclude suspect and missing. Fit mean air minus baselineC on train. Subtract fitted offset on holdout. Bias = mean residual, MAE = mean absolute residual, °C rounded to 8 decimals. Never import baselineC or outdoorMol as observations.',
  fixtures,
}));

if (values.check) {
  const changed = [];
  for (const [file, content] of files) {
    const path = join(out, file);
    try {
      if (!readFileSync(path).equals(Buffer.from(content))) changed.push(file);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      changed.push(file);
    }
  }
  for (const sub of ['', 'invalid']) {
    for (const name of readdirSync(join(out, sub))) {
      const file = join(sub, name);
      if (name.endsWith('.csv') && !files.has(file)) changed.push(file);
    }
  }
  if (changed.length) throw new Error('Fixture mismatch: ' + changed.join(', '));
  console.log('Verified byte-identical synthetic files:', files.size);
} else {
  for (const [file, content] of files) {
    mkdirSync(dirname(join(out, file)), { recursive: true });
    writeFileSync(join(out, file), content);
  }
  console.log('Generated synthetic files:', files.size);
}
