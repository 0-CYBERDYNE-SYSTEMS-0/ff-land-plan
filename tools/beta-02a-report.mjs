import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../quality/beta/evidence/', import.meta.url));
function requireField(ok, message) {
  if (!ok) throw new Error(message);
}
const text = value => typeof value === 'string' && value.trim().length > 0;

function read(name) {
  const raw = readFileSync(dir + name, 'utf8');
  // JSON.parse checks grammar but silently overwrites duplicate names. Scan
  // complete string tokens so braces, colons and escaped quotes in prose are inert.
  const data = JSON.parse(raw);
  const scopes = [];
  for (const [token, key] of raw.matchAll(/"(?:[^"\\]|\\.)*"\s*(:)?|[{}]/g)) {
    if (token === '{') scopes.push(new Set());
    else if (token === '}') scopes.pop();
    else if (key) {
      const field = JSON.parse(token.slice(0, -1));
      const names = scopes.at(-1);
      requireField(!names.has(field), name + ': duplicate key ' + field);
      names.add(field);
    }
  }
  requireField(data?.schemaVersion === 1, name + ': unsupported schemaVersion');
  return data;
}

function unique(rows, field) {
  requireField(Array.isArray(rows) && rows.length > 0, 'Expected records for ' + field);
  const ids = new Set();
  for (const row of rows) {
    const id = row[field];
    requireField((field === 'cropId' ? Number.isInteger(id) && id > 0 : text(id)) && !ids.has(id),
      'Missing or duplicate ' + field + ': ' + id);
    ids.add(id);
  }
}

function counts(rows) {
  unique(rows, 'id');
  const result = { measured: 0, 'reference-model': 0, synthetic: 0, unverified: 0 };
  for (const { classification } of rows) {
    requireField(text(classification), 'Missing classification');
    // A parameter citation or development study alone is not a model comparison.
    if (/^measured\b/i.test(classification)) result.measured++;
    else if (/^reference-model\b/i.test(classification)) result['reference-model']++;
    else if (/\bsynthetic\b/i.test(classification)) result.synthetic++;
    else result.unverified++;
  }
  return result;
}

function report() {
  const manifest = read('model-coverage.json');
  const summary = manifest.coverageSummary;
  const crops = manifest.cropCoverage;
  const roots = read('fao56-root-reference-coverage.json').catalogCoverage;
  unique(crops, 'cropId');
  unique(crops, 'slug');
  unique(roots, 'cropId');
  requireField(crops.length === 50 && roots.length === crops.length, 'Incomplete catalog');
  for (const crop of crops) {
    const root = roots.find(r => r.cropId === crop.cropId);
    requireField(root?.cropSlug === crop.slug && ['reference-only', 'unverified-no-direct-match'].includes(root.status),
      'Invalid root reference for ' + crop.slug);
    requireField(text(crop.catalogCategory) && ['thermal', 'production', 'rootZone'].every(k => text(crop.v2Baseline?.[k]?.status)),
      'Missing coverage for ' + crop.slug);
  }
  const calculated = {
    builtInCatalogCrops: crops.length,
    existingThermalTableEntries: crops.filter(c => c.v2Baseline.thermal.status === 'literature-reference-only').length,
    completeV2ProductionParameterSets: crops.filter(c => c.v2Baseline.production.status === 'complete').length,
    completeV2RootZoneParameterSets: crops.filter(c => c.v2Baseline.rootZone.status === 'complete').length,
    fao56Table22DirectCommonRootReferenceCrops: roots.filter(r => r.status === 'reference-only').length,
    fao56Table22ExplicitlyUnmatchedBuiltInCrops: roots.filter(r => r.status === 'unverified-no-direct-match').length,
  };
  for (const [key, n] of Object.entries(calculated)) requireField(summary?.[key] === n, 'Coverage mismatch: ' + key);
  for (const k of ['thermalEntriesWithRetrievedSourceArtifact', 'measuredValidationClaims', 'referenceAgreementClaims']) {
    requireField(Number.isInteger(summary[k]) && summary[k] >= 0, 'Invalid ' + k);
  }
  requireField(text(summary.overallAccuracyStatus), 'Missing overall accuracy status');
  const results = readdirSync(dir).filter(name => name.endsWith('-result.json')).sort().map(file => {
    const r = read(file);
    const id = r.fixtureId ?? r.id;
    const status = r.status ?? r.acceptance?.status ?? r.acceptance?.subcaseStatus
      ?? r.acceptance?.candidateStatus ?? r.execution?.status;
    requireField(text(id) && text(status), file + ': missing fixture ID or disposition');
    const classification = r.classification ?? (/\bsynthetic\b/i.test(id) ? 'synthetic' : undefined);
    requireField(text(classification), file + ': missing classification');
    return { id, file, classification, status };
  });
  const evidenceRecords = counts(manifest.evidenceRecords);
  const fixtures = counts(manifest.fixtures);
  const resultCounts = counts(results);
  return {
    overallAccuracyStatus: summary.overallAccuracyStatus,
    measuredValidationClaims: summary.measuredValidationClaims,
    referenceAgreementClaims: summary.referenceAgreementClaims,
    catalog: { ...calculated, thermalEntriesWithRetrievedSourceArtifact: summary.thermalEntriesWithRetrievedSourceArtifact,
      fungi: crops.filter(c => c.catalogCategory === 'fungus').length },
    evidenceRecords, fixtures, resultCounts, results,
  };
}

function markdown(data) {
  const lines = ['# BETA-02A evidence', '', '**Overall accuracy: ' + data.overallAccuracyStatus + '**', '',
    'Measured validation claims: ' + data.measuredValidationClaims + '. Reference agreement claims: ' + data.referenceAgreementClaims + '.',
    'Measured source records are not held-out validations. Parameter and method citations alone count as unverified.',
    'Synthetic fixtures test software. Registrations and recorded results are counted separately.', '',
    '| Group | Measured | Reference-model | Synthetic | Unverified |', '|---|---:|---:|---:|---:|'];
  for (const key of ['evidenceRecords', 'fixtures', 'resultCounts']) {
    lines.push('| ' + key + ' | ' + Object.values(data[key]).join(' | ') + ' |');
  }
  lines.push('', '## Catalog', '');
  for (const [key, n] of Object.entries(data.catalog)) lines.push('- ' + key + ': ' + n);
  lines.push('', '## Recorded results', '', '| Fixture | Recorded disposition |', '|---|---|');
  for (const { id, status } of data.results) lines.push('| ' + id + ' | ' + status.replaceAll('|', '\\|').replace(/\s+/g, ' ') + ' |');
  return lines.join('\n');
}

try {
  let out;
  let json = false;
  const args = process.argv.slice(2);
  while (args.length) {
    const arg = args.shift();
    if (arg === '--json') json = true;
    else if (arg === '--out') {
      out = args.shift();
      requireField(text(out) && !out.startsWith('--'), 'Expected output path');
    } else requireField(arg === '--check', 'Unknown argument ' + arg);
  }
  // Validate in every mode, including --check, before writing any output.
  const data = report();
  const output = (json ? JSON.stringify(data, null, 2) : markdown(data)) + '\n';
  if (out) writeFileSync(out, output);
  else process.stdout.write(output);
} catch (error) {
  console.error('BETA-02A:', error.message);
  process.exitCode = 1;
}
