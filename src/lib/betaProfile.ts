/**
 * Central product-profile resolution and build-time configuration validation
 * (BETA-02 / SPEC-02-RELEASE-SCOPE.md). Keeps standard, demo, and beta profiles
 * explicit without introducing a permissions service.
 */

export type ProductProfile = 'standard' | 'demo' | 'beta';

export const CORE_LOOP_FLAG_KEYS = [
  'VITE_FF_ENV_RECORDS',
  'VITE_FF_ENV_CLIMATE',
  'VITE_FF_ASSET_PHYSICS',
  'VITE_FF_TIMELINE',
  'VITE_FF_CAMPAIGN',
  'VITE_FF_TWIN',
] as const;

export type CoreLoopFlagKey = (typeof CORE_LOOP_FLAG_KEYS)[number];

export interface ProfileEnv {
  MODE?: string;
  VITE_FF_SIMULATOR_BETA?: string;
  VITE_API_BASE_URL?: string;
  VITE_FF_ENV_RECORDS?: string;
  VITE_FF_ENV_CLIMATE?: string;
  VITE_FF_ASSET_PHYSICS?: string;
  VITE_FF_TIMELINE?: string;
  VITE_FF_CAMPAIGN?: string;
  VITE_FF_TWIN?: string;
}

export interface EffectiveFlags {
  envRecords: boolean;
  envClimate: boolean;
  assetPhysics: boolean;
  timeline: boolean;
  campaign: boolean;
  twin: boolean;
}

export interface ResolvedBuildProfile {
  profile: ProductProfile;
  simulatorBeta: boolean;
  apiMode: 'local' | 'remote';
  flags: EffectiveFlags;
}

export interface BuildIdentity {
  appVersion: string;
  sourceSha: string;
  buildUtc: string;
  profile: ProductProfile;
  apiMode: 'local' | 'remote';
  storeSchemaVersion: number;
  backupFormatVersion: number;
  idbSchemaVersion: number;
  interactive3DRole: string;
  flags: EffectiveFlags;
}

function parseOptionalBoolFlag(name: string, raw: string | undefined): boolean | undefined {
  if (raw === undefined || raw === '') return undefined;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  throw new Error(`Invalid boolean value for ${name}: expected "true" or "false".`);
}

/**
 * Resolve and validate effective product profile and flags from env values.
 * Rejects unknown flag strings, disabled/missing core-loop flags under beta,
 * and non-empty VITE_API_BASE_URL in the local-only simulator beta profile.
 */
export function resolveBuildProfile(
  env: ProfileEnv,
  options: { requireExplicitBetaFlags?: boolean } = {},
): ResolvedBuildProfile {
  const betaRaw = parseOptionalBoolFlag('VITE_FF_SIMULATOR_BETA', env.VITE_FF_SIMULATOR_BETA);
  const simulatorBeta = betaRaw === true || env.MODE === 'beta';

  if (env.MODE === 'beta' && betaRaw === false) {
    throw new Error('Conflicting beta configuration: mode is "beta" while VITE_FF_SIMULATOR_BETA is "false".');
  }

  const parsedFlags = {} as Record<CoreLoopFlagKey, boolean | undefined>;
  for (const key of CORE_LOOP_FLAG_KEYS) {
    parsedFlags[key] = parseOptionalBoolFlag(key, env[key]);
  }

  const hasRemoteApi = typeof env.VITE_API_BASE_URL === 'string' && env.VITE_API_BASE_URL.trim().length > 0;

  if (simulatorBeta) {
    const disabled = CORE_LOOP_FLAG_KEYS.filter((key) => parsedFlags[key] === false);
    if (disabled.length > 0) {
      throw new Error(`Conflicting beta configuration: required core-loop flag(s) disabled: ${disabled.join(', ')}.`);
    }
    if (options.requireExplicitBetaFlags) {
      const missing = CORE_LOOP_FLAG_KEYS.filter((key) => parsedFlags[key] !== true);
      if (missing.length > 0) {
        throw new Error(`Incomplete beta configuration: explicitly set to "true": ${missing.join(', ')}.`);
      }
    }
    if (hasRemoteApi) {
      throw new Error('Conflicting beta configuration: VITE_API_BASE_URL must be empty for the local simulator beta profile.');
    }
  }

  const flags: EffectiveFlags = {
    envRecords: parsedFlags.VITE_FF_ENV_RECORDS !== false,
    envClimate: parsedFlags.VITE_FF_ENV_CLIMATE !== false,
    assetPhysics: parsedFlags.VITE_FF_ASSET_PHYSICS !== false,
    timeline: parsedFlags.VITE_FF_TIMELINE !== false,
    campaign: parsedFlags.VITE_FF_CAMPAIGN !== false,
    twin: parsedFlags.VITE_FF_TWIN !== false,
  };

  const allExplicitTrue = CORE_LOOP_FLAG_KEYS.every((key) => parsedFlags[key] === true);
  const profile: ProductProfile = simulatorBeta
    ? 'beta'
    : env.MODE === 'demo' || allExplicitTrue
      ? 'demo'
      : 'standard';

  return {
    profile,
    simulatorBeta,
    apiMode: hasRemoteApi ? 'remote' : 'local',
    flags,
  };
}

declare const __FF_APP_VERSION__: string | undefined;
declare const __FF_SOURCE_SHA__: string | undefined;
declare const __FF_BUILD_UTC__: string | undefined;
declare const __FF_PROFILE__: ProductProfile | undefined;

export const STORE_SCHEMA_VERSION = 1;
export const BACKUP_FORMAT_VERSION = 2;
export const IDB_SCHEMA_VERSION = 4;
export const INTERACTIVE_3D_ROLE = 'required-blueprint-integrated-threejs-playback-and-comparison';

function currentImportEnv(): ProfileEnv {
  const meta = (import.meta as unknown as { env?: ProfileEnv }).env;
  return meta ?? {};
}

export function getRuntimeProfile(): ResolvedBuildProfile {
  try {
    return resolveBuildProfile(currentImportEnv());
  } catch {
    return {
      profile: 'standard',
      simulatorBeta: false,
      apiMode: 'local',
      flags: {
        envRecords: true,
        envClimate: true,
        assetPhysics: true,
        timeline: true,
        campaign: true,
        twin: true,
      },
    };
  }
}

export function getBuildIdentity(): BuildIdentity {
  const resolved = getRuntimeProfile();
  return {
    appVersion: typeof __FF_APP_VERSION__ === 'string' ? __FF_APP_VERSION__ : '1.0.0-dev',
    sourceSha: typeof __FF_SOURCE_SHA__ === 'string' ? __FF_SOURCE_SHA__ : 'dev-uncommitted',
    buildUtc: typeof __FF_BUILD_UTC__ === 'string' ? __FF_BUILD_UTC__ : '1970-01-01T00:00:00.000Z',
    profile: typeof __FF_PROFILE__ === 'string' ? __FF_PROFILE__ : resolved.profile,
    apiMode: resolved.apiMode,
    storeSchemaVersion: STORE_SCHEMA_VERSION,
    backupFormatVersion: BACKUP_FORMAT_VERSION,
    idbSchemaVersion: IDB_SCHEMA_VERSION,
    interactive3DRole: INTERACTIVE_3D_ROLE,
    flags: resolved.flags,
  };
}
