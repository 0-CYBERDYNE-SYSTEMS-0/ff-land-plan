#!/usr/bin/env node
/**
 * Generate an immutable production candidate manifest and SHA-256 artifact
 * digest (BETA-05 / SPEC-05-RELEASE-QUALIFICATION.md).
 *
 * Excludes beta-manifest.json itself from the digest so the manifest hash stays
 * self-consistent and deterministic for identical built bytes.
 */
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

function parseArgs(argv) {
  const opts = { dist: 'dist', profile: 'beta', out: null, basePath: '/' };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dist') opts.dist = argv[++i];
    else if (arg === '--profile') opts.profile = argv[++i];
    else if (arg === '--out') opts.out = argv[++i];
    else if (arg === '--base') opts.basePath = argv[++i];
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return opts;
}

function readGit(cmd, fallback = 'unknown') {
  try {
    return execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'] }).toString('utf8').trim();
  } catch {
    return fallback;
  }
}

function walkFiles(dir, root = dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, root));
    else if (entry.isFile()) out.push(relative(root, full).split('\\').join('/'));
  }
  return out.sort();
}

function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

function loadEvidenceRefs() {
  const refs = [];
  const covPath = resolve('quality/beta/evidence/model-coverage.json');
  if (existsSync(covPath)) {
    const cov = JSON.parse(readFileSync(covPath, 'utf8'));
    refs.push({
      id: 'model-coverage-manifest',
      path: 'quality/beta/evidence/model-coverage.json',
      sha256: sha256File(covPath),
      evidenceClass: 'catalog-and-fixture-manifest',
      overallAccuracyStatus: cov?.coverageSummary?.overallAccuracyStatus ?? 'UNVERIFIED',
      measuredValidationClaims: cov?.coverageSummary?.measuredValidationClaims ?? 0,
      referenceAgreementClaims: cov?.coverageSummary?.referenceAgreementClaims ?? 0,
      note: 'Synthetic fixtures verify software behavior only; they are not independent scientific validation.',
    });
  }
  const obsPath = resolve('quality/beta/fixtures/observations/manifest.json');
  if (existsSync(obsPath)) {
    refs.push({
      id: 'beta-02e-synthetic-observations',
      path: 'quality/beta/fixtures/observations/manifest.json',
      sha256: sha256File(obsPath),
      evidenceClass: 'synthetic-software-fixture',
      note: 'Deterministic analytic synthetic CSV fixtures for importer/calibration workflow testing only.',
    });
  }
  const zenodoPath = resolve('quality/beta/fixtures/observations/published-measured/zenodo-16745911-provenance.json');
  if (existsSync(zenodoPath)) {
    refs.push({
      id: 'zenodo-16745911-tomato-T4-excerpt',
      path: 'quality/beta/fixtures/observations/published-measured/zenodo-16745911-provenance.json',
      sha256: sha256File(zenodoPath),
      evidenceClass: 'published-measured-observation-excerpt',
      note: 'CC BY 4.0 weekly sampling dates (not continuous daily forcing or full crop-model holdout).',
    });
  }
  const envPath = resolve('quality/beta/fixtures/environments/nine-worlds-paired.json');
  if (existsSync(envPath)) {
    refs.push({
      id: 'beta-02b-nine-worlds-paired',
      path: 'quality/beta/fixtures/environments/nine-worlds-paired.json',
      sha256: sha256File(envPath),
      evidenceClass: 'synthetic-software-fixture',
      note: 'Synthetic paired causal fixtures across all nine growing-world archetypes.',
    });
  }
  return refs;
}

function readSchemaVersions() {
  const src = readFileSync(resolve('src/lib/betaProfile.ts'), 'utf8');
  const grab = (name, fallback) => {
    const m = new RegExp(`export const ${name} = (\\d+);`).exec(src);
    return m ? Number(m[1]) : fallback;
  };
  return {
    storeSchemaVersion: grab('STORE_SCHEMA_VERSION', 1),
    backupFormatVersion: grab('BACKUP_FORMAT_VERSION', 1),
    idbSchemaVersion: grab('IDB_SCHEMA_VERSION', 3),
  };
}

const opts = parseArgs(process.argv.slice(2));
const distDir = resolve(opts.dist);
if (!existsSync(join(distDir, 'index.html'))) {
  throw new Error(`Missing ${join(distDir, 'index.html')}; run the Vite build first.`);
}

const pkg = JSON.parse(readFileSync(resolve('package.json'), 'utf8'));
const files = walkFiles(distDir).filter((rel) => rel !== 'beta-manifest.json');
const forbidden = files.filter((rel) => rel.includes('marketing/farmfriend-demo') || rel.endsWith('.env'));
if (forbidden.length > 0) {
  throw new Error(`Forbidden untracked/private files entered dist: ${forbidden.join(', ')}`);
}

const fileDigests = {};
let totalBytes = 0;
const treeHash = createHash('sha256');
for (const rel of files) {
  const full = join(distDir, rel);
  const digest = sha256File(full);
  const bytes = statSync(full).size;
  fileDigests[rel] = { sha256: digest, bytes };
  totalBytes += bytes;
  treeHash.update(`${rel}\0${bytes}\0${digest}\n`);
}

const untracked = readGit('git ls-files --others --exclude-standard', '')
  .split('\n')
  .filter(Boolean);
const trackedDirty = readGit('git status --porcelain --untracked-files=no', '')
  .split('\n')
  .filter(Boolean);

const manifest = {
  schemaVersion: 1,
  format: 'farmfriend-beta-candidate-manifest',
  appName: pkg.name,
  appVersion: pkg.version,
  license: pkg.license,
  sourceSha: process.env.GITHUB_SHA || process.env.FF_SOURCE_SHA || readGit('git rev-parse HEAD'),
  cleanTrackedCheckout: trackedDirty.length === 0,
  excludedUntrackedCount: untracked.length,
  marketingDirExcludedFromArtifact: !files.some((rel) => rel.includes('farmfriend-demo')),
  buildUtc: process.env.FF_BUILD_UTC ?? new Date().toISOString(),
  profile: opts.profile,
  basePath: opts.basePath,
  apiMode: (process.env.VITE_API_BASE_URL ?? '').trim().length > 0 ? 'remote' : 'local',
  interactive3DRole: 'required-blueprint-integrated-threejs-playback-and-comparison',
  flags: {
    envRecords: process.env.VITE_FF_ENV_RECORDS !== 'false',
    envClimate: process.env.VITE_FF_ENV_CLIMATE !== 'false',
    assetPhysics: process.env.VITE_FF_ASSET_PHYSICS !== 'false',
    timeline: process.env.VITE_FF_TIMELINE !== 'false',
    campaign: process.env.VITE_FF_CAMPAIGN !== 'false',
    twin: process.env.VITE_FF_TWIN !== 'false',
    simulatorBeta: opts.profile === 'beta' || process.env.VITE_FF_SIMULATOR_BETA === 'true',
  },
  schemas: readSchemaVersions(),
  simulatorContracts: {
    cropModels: ['crop-model-v1', 'crop-model-v2', 'crop-model-v3', 'crop-model-v4'],
    ordinaryNewRunDefault: 'crop-model-v1',
    climateModels: ['environment-v1', 'environment-v2'],
    assetPhysicsModels: ['assets-v1', 'assets-v2'],
    resourceLedgerModel: 'resources-v1',
    lifecycleModel: 'lifecycle-v1',
  },
  evidenceDatasets: loadEvidenceRefs(),
  artifact: {
    fileCount: files.length,
    totalBytes,
    digestAlgorithm: 'SHA-256',
    treeDigestSha256: treeHash.digest('hex'),
  },
  files: fileDigests,
};

const outPath = resolve(opts.out ?? join(distDir, 'beta-manifest.json'));
writeFileSync(outPath, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`BETA MANIFEST: ${outPath} (${files.length} files, ${totalBytes} bytes, sha256=${manifest.artifact.treeDigestSha256})`);
