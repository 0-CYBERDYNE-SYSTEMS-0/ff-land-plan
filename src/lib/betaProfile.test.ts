import { describe, expect, it } from 'vitest';
import { CORE_LOOP_FLAG_KEYS, getBuildIdentity, resolveBuildProfile } from './betaProfile';

const ALL_TRUE = Object.fromEntries(CORE_LOOP_FLAG_KEYS.map((k) => [k, 'true'])) as Record<string, string>;

describe('betaProfile (BETA-02 S-03)', () => {
  it('resolves standard profile with defaults enabled and beta false', () => {
    const resolved = resolveBuildProfile({});
    expect(resolved.profile).toBe('standard');
    expect(resolved.simulatorBeta).toBe(false);
    expect(resolved.apiMode).toBe('local');
    expect(Object.values(resolved.flags).every(Boolean)).toBe(true);
  });

  it('resolves demo profile when all six flags are explicitly true without beta', () => {
    const resolved = resolveBuildProfile(ALL_TRUE);
    expect(resolved.profile).toBe('demo');
    expect(resolved.simulatorBeta).toBe(false);
  });

  it('resolves beta profile when VITE_FF_SIMULATOR_BETA=true and all six flags are true with empty API URL', () => {
    const resolved = resolveBuildProfile(
      { ...ALL_TRUE, VITE_FF_SIMULATOR_BETA: 'true', VITE_API_BASE_URL: '' },
      { requireExplicitBetaFlags: true },
    );
    expect(resolved.profile).toBe('beta');
    expect(resolved.simulatorBeta).toBe(true);
    expect(resolved.apiMode).toBe('local');
  });

  it('rejects disabled or missing flags and remote API URL in beta mode', () => {
    expect(() => resolveBuildProfile({ ...ALL_TRUE, VITE_FF_SIMULATOR_BETA: 'true', VITE_FF_TWIN: 'false' }))
      .toThrow(/VITE_FF_TWIN/);
    expect(() => resolveBuildProfile({ VITE_FF_SIMULATOR_BETA: 'true' }, { requireExplicitBetaFlags: true }))
      .toThrow(/explicitly set to "true"/);
    expect(() => resolveBuildProfile({ ...ALL_TRUE, VITE_FF_SIMULATOR_BETA: 'true', VITE_API_BASE_URL: 'https://example.test' }))
      .toThrow(/VITE_API_BASE_URL/);
    expect(() => resolveBuildProfile({ ...ALL_TRUE, MODE: 'beta', VITE_FF_SIMULATOR_BETA: 'false' }))
      .toThrow(/Conflicting beta configuration/);
  });

  it('rejects unknown boolean flag values and exposes safe build identity without secrets', () => {
    expect(() => resolveBuildProfile({ VITE_FF_TWIN: 'yes' })).toThrow(/Invalid boolean/);
    expect(() => resolveBuildProfile({ VITE_FF_SIMULATOR_BETA: '1' })).toThrow(/Invalid boolean/);
    const identity = getBuildIdentity();
    expect(identity.apiMode).toBe('local');
    expect(identity.interactive3DRole).toContain('required');
    expect(JSON.stringify(identity)).not.toMatch(/http:\/\/|https:\/\/|apiKey|token/i);
  });
});
