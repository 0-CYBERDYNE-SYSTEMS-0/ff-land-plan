import { describe, expect, it } from 'vitest';
import {
  feetToMeters,
  formatArea,
  formatDim,
  formatLength,
  formatMass,
  formatSpacing,
  formatTemp,
  formatVolume,
  metersToFeet,
} from './units';

describe('units', () => {
  it('formats metric defaults cleanly', () => {
    expect(formatDim(20, 12, 'metric')).toBe('20×12 m');
    expect(formatLength(2.5, 'metric')).toBe('2.5 m');
    expect(formatArea(24, 'metric')).toBe('24 m²');
    expect(formatTemp(20, 'metric', 0)).toBe('20°C');
    expect(formatMass(4.5, 'metric')).toBe('4.5 kg');
    expect(formatMass(0.03, 'metric')).toBe('30 g');
    expect(formatVolume(3.8, 'metric')).toBe('3.8 L');
    expect(formatSpacing(50, 90, 'metric')).toBe('50×90 cm');
  });

  it('converts cleanly to imperial units', () => {
    expect(formatDim(6, 4, 'imperial')).toBe('20×13 ft');
    expect(formatTemp(0, 'imperial', 0)).toBe('32°F');
    expect(formatTemp(20, 'imperial', 0)).toBe('68°F');
    expect(formatMass(10, 'imperial')).toBe('22 lb');
    expect(formatMass(0.03, 'imperial')).toBe('1 oz');
    expect(formatSpacing(30, 60, 'imperial')).toBe('12×24 in');
    expect(feetToMeters(metersToFeet(12))).toBeCloseTo(12, 4);
  });
});
