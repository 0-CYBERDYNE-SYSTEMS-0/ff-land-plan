#!/usr/bin/env node
/**
 * Release-gate inventory checker for lightweight runtime artwork.
 *
 * Compares dist/beta-manifest.json against an optional --baseline manifest and
 * scans src/lib/cropArtManifest.ts + src/three/worldArt.ts for referenced
 * runtime paths under art/.
 *
 * Fails (exit 1) when any shipped file under art/ is:
 *   - unreferenced / orphaned (not referenced by runtime art manifest sources),
 *   - a duplicate SHA-256 of another file in the dist manifest, or
 *   - named like a raw/master/source/trial grid or *.psd file.
 *
 * Also sums new art/** bytes plus positive logical-entry bundle growth
 * (normalizing dist/assets/<name>-<hash>.(js|css) -> <name>.(js|css), ignoring
 * negative deltas and unrelated deletions so deletions give zero credit) and
 * enforces:
 *   --mode pilot  <= 750,000 bytes
 *   --mode full   <= 8,000,000 bytes
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const MODE_LIMITS = {
  pilot: 750_000,
  full: 8_000_000,
};

const DEFAULT_SOURCES = [
  'src/lib/cropArtManifest.ts',
  'src/three/worldArt.ts',
];

const FORBIDDEN_TOKEN_RE = /(?:^|[-_./\s])(raw|master|source|trial)(?:\d*|s?)(?:$|[-_./\s])/i;
const PSD_EXT_RE = /\.psd$/i;
const ART_PATH_RE = /(?:^|[^A-Za-z0-9_-])art\/([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*\.[A-Za-z0-9]+)/g;

function usage() {
  console.error(
    'Usage: node tools/check-art-inventory.mjs --baseline <manifest.json> [--manifest <path>] [--mode pilot|full] [--sources <a,b>] [--json]',
  );
}

function parseArgs(argv) {
  const opts = {
    manifest: 'dist/beta-manifest.json',
    baseline: null,
    mode: 'pilot',
    sources: [...DEFAULT_SOURCES],
    json: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--manifest') {
      if (i + 1 >= argv.length || argv[i + 1]?.startsWith('--')) throw new Error('Missing value for --manifest');
      opts.manifest = argv[++i];
    } else if (arg === '--baseline') {
      if (i + 1 >= argv.length || argv[i + 1]?.startsWith('--')) throw new Error('Missing value for --baseline');
      opts.baseline = argv[++i];
    } else if (arg === '--mode') {
      if (i + 1 >= argv.length || argv[i + 1]?.startsWith('--')) throw new Error('Missing value for --mode');
      opts.mode = argv[++i];
    } else if (arg === '--sources') {
      if (i + 1 >= argv.length || argv[i + 1]?.startsWith('--')) throw new Error('Missing value for --sources');
      const value = argv[++i] ?? '';
      opts.sources = value.split(',').map((s) => s.trim()).filter(Boolean);
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--help' || arg === '-h') {
      usage();
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (!opts.manifest) throw new Error('Missing value for --manifest');
  if (opts.baseline === '') throw new Error('Missing value for --baseline');
  if (opts.sources.length === 0) {
    throw new Error('--sources must specify at least one runtime art manifest source file');
  }
  if (!Object.prototype.hasOwnProperty.call(MODE_LIMITS, opts.mode)) {
    throw new Error(`Invalid --mode "${opts.mode}". Expected one of: ${Object.keys(MODE_LIMITS).join(', ')}`);
  }
  return opts;
}

function normalizeDistPath(relPath) {
  return relPath
    .replace(/\\/g, '/')
    .replace(/^\.?\//, '')
    .replace(/^dist\//, '');
}

function logicalEntryKey(relPath) {
  const normalized = normalizeDistPath(relPath);
  const match = /^assets\/(.+)-[A-Za-z0-9_-]{8}\.(js|css)$/.exec(normalized);
  if (match) return `${match[1]}.${match[2]}`;
  return normalized;
}

function stripComments(source) {
  return source.replace(
    /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,
    (match, quoted) => quoted ?? '',
  );
}

function collectReferencedArtPaths(sourcePaths) {
  const referenced = new Set();
  const missingSources = [];

  for (const sourcePath of sourcePaths) {
    const abs = resolve(sourcePath);
    if (!existsSync(abs)) {
      missingSources.push(sourcePath);
      continue;
    }
    const content = stripComments(readFileSync(abs, 'utf8'));
    ART_PATH_RE.lastIndex = 0;
    let match;
    while ((match = ART_PATH_RE.exec(content)) !== null) {
      referenced.add(`art/${match[1]}`);
    }
  }

  return { referenced, missingSources };
}

function loadManifest(manifestPath) {
  const abs = resolve(manifestPath);
  if (!existsSync(abs)) {
    throw new Error(`Manifest not found: ${abs}`);
  }
  const parsed = JSON.parse(readFileSync(abs, 'utf8'));
  if (!parsed || typeof parsed !== 'object' || !parsed.files || typeof parsed.files !== 'object') {
    throw new Error(`Invalid manifest format (missing "files" object): ${abs}`);
  }
  const files = new Map();
  for (const [rawKey, entry] of Object.entries(parsed.files)) {
    const key = normalizeDistPath(rawKey);
    if (key === 'beta-manifest.json') continue;
    const bytes = Number(entry?.bytes);
    const sha256 = typeof entry?.sha256 === 'string' ? entry.sha256 : null;
    if (!Number.isFinite(bytes) || bytes < 0) {
      throw new Error(`Invalid byte count for "${key}" in ${abs}`);
    }
    files.set(key, { bytes, sha256 });
  }
  return {
    path: abs,
    sourceSha: typeof parsed.sourceSha === 'string' ? parsed.sourceSha : null,
    files,
  };
}

function isForbiddenArtPath(relPath) {
  if (PSD_EXT_RE.test(relPath)) return 'matches forbidden *.psd extension';
  const tokenMatch = FORBIDDEN_TOKEN_RE.exec(relPath);
  if (tokenMatch) return `matches forbidden source-grid token "${tokenMatch[1]}"`;
  return null;
}

function printTable(report) {
  const lines = [];
  lines.push(`ART INVENTORY CHECK: ${report.ok ? 'PASS' : 'FAIL'} (mode=${report.mode}, limit=${report.limitBytes.toLocaleString()} bytes)`);
  lines.push(`Manifest: ${report.manifest}${report.sourceSha ? ` (${report.sourceSha.slice(0, 12)})` : ''}`);
  lines.push(`Baseline: ${report.baseline ?? '(none)'}${report.baselineSha ? ` (${report.baselineSha.slice(0, 12)})` : ''}`);
  lines.push(`Sources:  ${report.sources.join(', ')}`);
  if (report.missingSources.length > 0) {
    lines.push(`Missing sources: ${report.missingSources.join(', ')}`);
  }
  lines.push('');
  lines.push('Summary');
  lines.push('-------');
  lines.push(`  Shipped art/** files:      ${report.counts.shippedArtFiles} (${report.bytes.totalArtBytes.toLocaleString()} bytes)`);
  lines.push(`  Referenced art/** paths:   ${report.counts.referencedArtPaths}`);
  lines.push(`  Added art/** bytes:        ${report.bytes.addedArtBytes.toLocaleString()}`);
  lines.push(`  Positive bundle growth:    ${report.bytes.positiveBundleGrowthBytes.toLocaleString()}`);
  lines.push(`  Total additional bytes:    ${report.bytes.totalAdditionalBytes.toLocaleString()} / ${report.limitBytes.toLocaleString()}`);

  if (report.missingFromDist.length > 0) {
    lines.push('');
    lines.push(`Referenced but missing from dist: ${report.missingFromDist.join(', ')}`);
  }

  if (report.bundleGrowth.length > 0) {
    lines.push('');
    lines.push('Positive bundle growth by logical entry');
    lines.push('---------------------------------------');
    for (const item of report.bundleGrowth) {
      lines.push(
        `  ${item.entry.padEnd(40)} ${String(item.baselineBytes).padStart(10)} -> ${String(item.currentBytes).padStart(10)}  (+${item.deltaBytes.toLocaleString()})`,
      );
    }
  }

  if (report.violations.length > 0) {
    lines.push('');
    lines.push('Violations');
    lines.push('----------');
    for (const v of report.violations) {
      lines.push(`  [${v.code}] ${v.message}`);
    }
  }

  lines.push('');
  lines.push(JSON.stringify(report));
  console.log(lines.join('\n'));
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const limitBytes = MODE_LIMITS[opts.mode];
  const current = loadManifest(opts.manifest);
  const baseline = opts.baseline ? loadManifest(opts.baseline) : null;
  const { referenced, missingSources } = collectReferencedArtPaths(opts.sources);

  const artEntries = [...current.files.entries()]
    .filter(([rel]) => rel.startsWith('art/'))
    .sort(([a], [b]) => a.localeCompare(b));

  const bySha = new Map();
  for (const [rel, entry] of current.files.entries()) {
    if (!entry.sha256) continue;
    const list = bySha.get(entry.sha256) ?? [];
    list.push(rel);
    bySha.set(entry.sha256, list);
  }

  const violations = [];
  const orphanedArt = [];
  const duplicateArt = [];
  const forbiddenArt = [];
  let totalArtBytes = 0;

  if (!baseline) {
    violations.push({
      code: 'MISSING_BASELINE',
      message: '--baseline <manifest.json> is required to measure logical bundle growth against release budgets',
    });
  }
  for (const src of missingSources) {
    violations.push({
      code: 'MISSING_SOURCE',
      file: src,
      message: `Runtime art manifest source not found: ${src}`,
    });
  }

  for (const [rel, entry] of artEntries) {
    totalArtBytes += entry.bytes;

    if (!referenced.has(rel)) {
      orphanedArt.push(rel);
      violations.push({
        code: 'ORPHANED_ART',
        file: rel,
        message: `${rel} is shipped under dist/art/ but not referenced by runtime art manifests`,
      });
    }

    const forbiddenReason = isForbiddenArtPath(rel);
    if (forbiddenReason) {
      forbiddenArt.push({ file: rel, reason: forbiddenReason });
      violations.push({
        code: 'FORBIDDEN_ART_NAME',
        file: rel,
        message: `${rel} ${forbiddenReason}`,
      });
    }

    if (!entry.sha256) {
      violations.push({
        code: 'MISSING_SHA256',
        file: rel,
        message: `${rel} is missing a sha256 digest in the manifest`,
      });
    } else {
      const peers = (bySha.get(entry.sha256) ?? []).filter((peer) => peer !== rel);
      if (peers.length > 0) {
        duplicateArt.push({ file: rel, sha256: entry.sha256, duplicatesWith: peers });
        violations.push({
          code: 'DUPLICATE_SHA256',
          file: rel,
          message: `${rel} duplicates SHA-256 ${entry.sha256.slice(0, 12)} of ${peers.join(', ')}`,
        });
      }
    }
  }

  const missingFromDist = [...referenced]
    .filter((rel) => !current.files.has(rel))
    .sort();
  for (const rel of missingFromDist) {
    violations.push({
      code: 'MISSING_REFERENCED_ART',
      file: rel,
      message: `${rel} is referenced by runtime art manifests but missing from ${opts.manifest}`,
    });
  }

  const addedArt = [];
  let addedArtBytes = 0;
  for (const [rel, entry] of artEntries) {
    const baseBytes = baseline?.files.get(rel)?.bytes ?? 0;
    const delta = entry.bytes - baseBytes;
    if (delta > 0) {
      addedArtBytes += delta;
      addedArt.push({ file: rel, baselineBytes: baseBytes, currentBytes: entry.bytes, deltaBytes: delta });
    }
  }

  const bundleGrowth = [];
  let positiveBundleGrowthBytes = 0;
  if (baseline) {
    const baseLogical = new Map();
    for (const [rel, entry] of baseline.files.entries()) {
      if (rel.startsWith('art/')) continue;
      const key = logicalEntryKey(rel);
      baseLogical.set(key, (baseLogical.get(key) ?? 0) + entry.bytes);
    }

    const currLogical = new Map();
    for (const [rel, entry] of current.files.entries()) {
      if (rel.startsWith('art/')) continue;
      const key = logicalEntryKey(rel);
      currLogical.set(key, (currLogical.get(key) ?? 0) + entry.bytes);
    }

    for (const [entry, currentBytes] of [...currLogical.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      const baselineBytes = baseLogical.get(entry) ?? 0;
      const deltaBytes = currentBytes - baselineBytes;
      if (deltaBytes > 0) {
        positiveBundleGrowthBytes += deltaBytes;
        bundleGrowth.push({ entry, baselineBytes, currentBytes, deltaBytes });
      }
    }
  }

  const totalAdditionalBytes = addedArtBytes + positiveBundleGrowthBytes;
  if (totalAdditionalBytes > limitBytes) {
    violations.push({
      code: 'BUDGET_EXCEEDED',
      message: `Additional bytes ${totalAdditionalBytes.toLocaleString()} exceed --mode ${opts.mode} limit ${limitBytes.toLocaleString()}`,
    });
  }

  const report = {
    ok: violations.length === 0,
    mode: opts.mode,
    limitBytes,
    manifest: opts.manifest,
    sourceSha: current.sourceSha,
    baseline: opts.baseline,
    baselineSha: baseline?.sourceSha ?? null,
    sources: opts.sources,
    missingSources,
    counts: {
      shippedArtFiles: artEntries.length,
      referencedArtPaths: referenced.size,
      orphanedArt: orphanedArt.length,
      duplicateArt: duplicateArt.length,
      forbiddenArt: forbiddenArt.length,
    },
    bytes: {
      totalArtBytes,
      addedArtBytes,
      positiveBundleGrowthBytes,
      totalAdditionalBytes,
    },
    artFiles: artEntries.map(([file, entry]) => ({ file, bytes: entry.bytes, sha256: entry.sha256 })),
    addedArt,
    bundleGrowth,
    orphanedArt,
    duplicateArt,
    forbiddenArt,
    missingFromDist,
    violations,
  };

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    printTable(report);
  }

  if (!report.ok) {
    process.exit(1);
  }
}

try {
  main();
} catch (error) {
  console.error(`ART INVENTORY CHECK ERROR: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
