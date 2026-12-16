import { describe, expect, it } from 'vitest';
import { doyToMonthDay, estimateFrostDates, isValidMonthDay, monthDayToDoy } from './frost';

// Season length in days implied by an estimated frost pair (mid-January wrap
// handled by the +365 % 365 in monthDayToDoy maths below).
function seasonDays(lat: number, elevationM = 0): number {
  const { lastFrost, firstFrost } = estimateFrostDates(lat, elevationM);
  if (!lastFrost || !firstFrost) return 0;
  const last = monthDayToDoy(lastFrost);
  const first = monthDayToDoy(firstFrost);
  return first > last ? first - last : first + 365 - last;
}

describe('estimateFrostDates', () => {
  it('gives Portland (45.5°N) a realistic late-Apr → mid-Oct season', () => {
    const { lastFrost, firstFrost } = estimateFrostDates(45.5231, 0);
    // 177-day season centred on Jul 22 (endpoints rounded to whole days).
    expect(lastFrost).toBe('04-24');
    expect(firstFrost).toBe('10-19');
    expect(seasonDays(45.5231)).toBeGreaterThanOrEqual(177);
    expect(seasonDays(45.5231)).toBeLessThanOrEqual(179);
  });

  it('gives Austin (30.3°N) a long ~9-month season', () => {
    const { lastFrost, firstFrost } = estimateFrostDates(30.2672, 0);
    expect(lastFrost).toBe('03-13');
    expect(firstFrost).toBe('11-30');
    expect(seasonDays(30.2672)).toBeGreaterThanOrEqual(262);
    expect(seasonDays(30.2672)).toBeLessThanOrEqual(264);
  });

  it('shortens the season as latitude climbs', () => {
    const warm = seasonDays(30);
    const temperate = seasonDays(45.5);
    const cold = seasonDays(55);
    expect(temperate).toBeLessThan(warm);
    expect(cold).toBeLessThan(temperate);
    // Brief targets: ~124 days at 55°N (late May → late Sep).
    expect(seasonDays(55)).toBeCloseTo(124, 0);
    expect(estimateFrostDates(55)).toEqual({ lastFrost: '05-21', firstFrost: '09-22' });
  });

  it('treats the tropics (|lat| < 15) as frost-free', () => {
    expect(estimateFrostDates(5)).toEqual({ lastFrost: null, firstFrost: null });
    expect(estimateFrostDates(-12)).toEqual({ lastFrost: null, firstFrost: null });
  });

  it('mirrors the season for the Southern Hemisphere', () => {
    // -37°S: last frost around the start of SH spring, first in mid-autumn.
    const { lastFrost, firstFrost } = estimateFrostDates(-37);
    expect(lastFrost).toBe('10-01');
    expect(firstFrost).toBe('05-14');
    // Southern Hemisphere: the first frost (autumn) falls earlier in the
    // calendar year than the last frost (late spring).
    expect(monthDayToDoy(lastFrost!)).toBeGreaterThan(monthDayToDoy(firstFrost!));
  });

  it('pulls the season in with elevation (~2 days per 100 m)', () => {
    const sea = seasonDays(45.5231, 0);
    const alpine = seasonDays(45.5231, 1000);
    expect(alpine).toBeLessThan(sea);
    expect(alpine).toBeCloseTo(sea - 20, 0);
    expect(estimateFrostDates(45.5231, 1000)).toEqual({ lastFrost: '05-04', firstFrost: '10-09' });
    // Negative elevation (below sea level) does not extend the season.
    expect(seasonDays(45.5231, -200)).toBe(sea);
  });

  it('always returns valid MM-DD strings inside the season band', () => {
    for (const lat of [15.5, 25, 35, 45.5, 50, 55, 60, 67]) {
      const { lastFrost, firstFrost } = estimateFrostDates(lat, 500);
      expect(isValidMonthDay(lastFrost!)).toBe(true);
      expect(isValidMonthDay(firstFrost!)).toBe(true);
    }
  });
});

describe('isValidMonthDay', () => {
  it('accepts real calendar dates incl. Feb 29', () => {
    expect(isValidMonthDay('04-15')).toBe(true);
    expect(isValidMonthDay('01-01')).toBe(true);
    expect(isValidMonthDay('12-31')).toBe(true);
    expect(isValidMonthDay('02-29')).toBe(true);
  });

  it('rejects malformed or impossible dates', () => {
    expect(isValidMonthDay('')).toBe(false);
    expect(isValidMonthDay('4-15')).toBe(false);
    expect(isValidMonthDay('04-15 ')).toBe(false);
    expect(isValidMonthDay('13-01')).toBe(false);
    expect(isValidMonthDay('00-10')).toBe(false);
    expect(isValidMonthDay('04-31')).toBe(false);
    expect(isValidMonthDay('02-30')).toBe(false);
    expect(isValidMonthDay('abcd')).toBe(false);
  });
});

describe('doy ↔ MM-DD round trip', () => {
  it('is stable on a non-leap reference year', () => {
    expect(doyToMonthDay(1)).toBe('01-01');
    expect(doyToMonthDay(121)).toBe('05-01');
    expect(doyToMonthDay(365)).toBe('12-31');
    for (let doy = 1; doy <= 365; doy += 1) {
      expect(monthDayToDoy(doyToMonthDay(doy))).toBe(doy);
    }
  });
});
