import { expect, it } from 'vitest';
import { computeWindowLightDay, type WindowAspect } from './windowSolar';

const sill = { aspect: 'south' as const, latDeg: 45, dayOfYear: 81, outdoorDliMol: 32, distanceFromWindowM: 0.3 };

it.each([45, 0, -45])('orders window exposure by hemisphere at latitude %s', (latDeg) => {
  for (const dayOfYear of [81, 172, 355]) {
    const dli = (aspect: WindowAspect) => computeWindowLightDay({ ...sill, aspect, latDeg, dayOfYear }).naturalWindowDliMol;
    expect(dli(latDeg >= 0 ? 'south' : 'north')).toBeGreaterThan(dli('east'));
    expect(dli('east')).toBeCloseTo(dli('west'));
    expect(dli('west')).toBeGreaterThan(dli(latDeg >= 0 ? 'north' : 'south'));
  }
});

it('attenuates light behind glass, curtains and on a deep shelf', () => {
  const near = computeWindowLightDay(sill);
  const far = computeWindowLightDay({ ...sill, distanceFromWindowM: 2.5 });
  expect(far.naturalWindowDliMol).toBeLessThan(near.naturalWindowDliMol / 3);
  expect(far.peakWindowPpfdUmol).toBeLessThan(near.peakWindowPpfdUmol);
  const filtered = computeWindowLightDay({ ...sill, windowTransmittance: 0.375, curtainFactor: 0.5 });
  expect(filtered.naturalWindowDliMol).toBeCloseTo(near.naturalWindowDliMol / 4);
  expect(computeWindowLightDay({ ...sill, dayOfYear: 355 }).naturalWindowDliMol)
    .toBeGreaterThan(computeWindowLightDay({ ...sill, dayOfYear: 172 }).naturalWindowDliMol);
});

it('adds the cabinet LED dose independently of the window peak', () => {
  const shelf = { ...sill, aspect: 'north' as const, distanceFromWindowM: 2.5 };
  const natural = computeWindowLightDay(shelf);
  const lit = computeWindowLightDay({ ...shelf, supplementalPpfdUmol: 150, supplementalPhotoperiodH: 12 });
  expect(lit.supplementalDliMol).toBeCloseTo(6.48);
  expect(lit.totalDliMol).toBeCloseTo(natural.totalDliMol + 6.48);
  expect(lit.peakWindowPpfdUmol).toBe(natural.peakWindowPpfdUmol);
  expect(natural.lightClass).toBe('low');
  expect(lit.lightClass).toBe('bright-indirect');
  expect(computeWindowLightDay(sill).lightClass).toBe('direct-sun');
  expect(computeWindowLightDay({ ...sill, curtainFactor: 0.2 }).lightClass).toBe('medium');
});

it('bounds nonfinite and extreme inputs deterministically', () => {
  const invalid = {
    ...sill, latDeg: Infinity, dayOfYear: NaN, distanceFromWindowM: -Infinity, outdoorDliMol: NaN,
    supplementalPhotoperiodH: Infinity, supplementalPpfdUmol: -500, curtainFactor: NaN,
  };
  expect(computeWindowLightDay(invalid)).toEqual(computeWindowLightDay(invalid));
  expect(computeWindowLightDay(invalid)).toMatchObject({ totalDliMol: 0, peakWindowPpfdUmol: 0 });
  expect(computeWindowLightDay({ ...sill, supplementalPpfdUmol: 100, supplementalPhotoperiodH: 99 })
    .supplementalDliMol).toBeCloseTo(8.64);
});
