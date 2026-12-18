import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const CORE_LOOP_FLAG_KEYS = [
  'VITE_FF_ENV_RECORDS',
  'VITE_FF_ENV_CLIMATE',
  'VITE_FF_ASSET_PHYSICS',
  'VITE_FF_TIMELINE',
  'VITE_FF_CAMPAIGN',
  'VITE_FF_TWIN',
] as const;

function parseOptBool(name: string, raw: string | undefined): boolean | undefined {
  if (raw === undefined || raw === '') return undefined;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  throw new Error(`Invalid boolean value for ${name}: expected "true" or "false".`);
}

function resolveProfileForVite(
  env: Record<string, string | undefined>,
  mode: string,
  requireExplicitBetaFlags: boolean,
): 'standard' | 'demo' | 'beta' {
  const betaRaw = parseOptBool('VITE_FF_SIMULATOR_BETA', env.VITE_FF_SIMULATOR_BETA);
  if (mode === 'beta' && betaRaw === false) {
    throw new Error('Conflicting beta configuration: mode is "beta" while VITE_FF_SIMULATOR_BETA is "false".');
  }
  const simulatorBeta = betaRaw === true || mode === 'beta';
  const parsed = new Map<string, boolean | undefined>();
  for (const key of CORE_LOOP_FLAG_KEYS) parsed.set(key, parseOptBool(key, env[key]));
  if (simulatorBeta) {
    const disabled = CORE_LOOP_FLAG_KEYS.filter((k) => parsed.get(k) === false);
    if (disabled.length > 0) {
      throw new Error(`Conflicting beta configuration: required core-loop flag(s) disabled: ${disabled.join(', ')}.`);
    }
    if (requireExplicitBetaFlags) {
      const missing = CORE_LOOP_FLAG_KEYS.filter((k) => parsed.get(k) !== true);
      if (missing.length > 0) {
        throw new Error(`Incomplete beta configuration: explicitly set to "true": ${missing.join(', ')}.`);
      }
    }
    if ((env.VITE_API_BASE_URL ?? '').trim().length > 0) {
      throw new Error('Conflicting beta configuration: VITE_API_BASE_URL must be empty for the local simulator beta profile.');
    }
    return 'beta';
  }
  if (mode === 'demo' || CORE_LOOP_FLAG_KEYS.every((k) => parsed.get(k) === true)) return 'demo';
  return 'standard';
}

function readSourceSha(): string {
  const fromEnv = process.env.GITHUB_SHA || process.env.FF_SOURCE_SHA;
  if (fromEnv && /^[0-9a-f]{7,40}$/i.test(fromEnv)) return fromEnv;
  try {
    return execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString('utf8').trim();
  } catch {
    return 'unknown';
  }
}

function readAppVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(path.resolve(import.meta.dirname, './package.json'), 'utf8')) as { version?: string };
    return typeof pkg.version === 'string' && pkg.version ? pkg.version : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

function betaProfileGuardPlugin(): Plugin {
  return {
    name: 'ff-beta-profile-guard',
    config(_userConfig, env) {
      if (env.mode === 'test' || process.env.VITEST) return {};
      const loaded = loadEnv(env.mode, import.meta.dirname, 'VITE_');
      const merged: Record<string, string | undefined> = {
        VITE_FF_SIMULATOR_BETA: process.env.VITE_FF_SIMULATOR_BETA ?? loaded.VITE_FF_SIMULATOR_BETA,
        VITE_API_BASE_URL: process.env.VITE_API_BASE_URL ?? loaded.VITE_API_BASE_URL,
      };
      for (const key of CORE_LOOP_FLAG_KEYS) {
        merged[key] = process.env[key] ?? loaded[key];
      }
      const profile = resolveProfileForVite(
        merged,
        env.mode,
        env.command === 'build' && (env.mode === 'beta' || merged.VITE_FF_SIMULATOR_BETA === 'true'),
      );
      return {
        define: {
          __FF_APP_VERSION__: JSON.stringify(readAppVersion()),
          __FF_SOURCE_SHA__: JSON.stringify(readSourceSha()),
          __FF_BUILD_UTC__: JSON.stringify(process.env.FF_BUILD_UTC ?? new Date().toISOString()),
          __FF_PROFILE__: JSON.stringify(profile),
        },
      };
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), betaProfileGuardPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: path.resolve(import.meta.dirname, 'index.html'),
        gallery: path.resolve(import.meta.dirname, 'gallery.html'),
        showcase: path.resolve(import.meta.dirname, 'showcase.html'),
      },
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three') || id.includes('node_modules/camera-controls')) {
            return 'three';
          }
          if (id.includes('node_modules/recharts')) {
            return 'recharts';
          }
        },
      },
    },
  },
  server: {
    port: 5173,
    host: true,
  },
  preview: {
    port: 4173,
    host: true,
  },
});
