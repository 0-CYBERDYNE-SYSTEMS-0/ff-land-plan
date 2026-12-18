import { describe, expect, it } from 'vitest';
import {
  applyTopologyDisposition,
  clearEnvironmentPlanting,
  closeSeasonIdempotent,
  reconcileSiteSeasonTotals,
  type SeasonHarvestCorrection,
  type SeasonPreview,
} from '@/lib/campaign';
import { isoDayNumber, isoFromDayNumber } from './environment';
import {
  createLifecycleState,
  describeMultiYearHorizon,
  fungalSubstrateResidualGM2,
  MAX_SIM_HORIZON_DAYS,
  REPRESENTATIVE_LIFECYCLE_PROFILES,
  stepLifecycleDay,
  withdrawLifecycleHarvest,
} from './lifecycle';
import type { Environment, SeasonSoilCarry } from '@/types';

describe('BETA-02D lifecycles, multi-year horizon & campaign totals (L-01..L-07, synthetic)', () => {
  it('L-01: annual single harvest senesces cleanly, blocks double payout, and clears planting for rotation', () => {
    const profile = REPRESENTATIVE_LIFECYCLE_PROFILES['annual-lettuce-head']!;
    let state = createLifecycleState(profile, { initialState: 'sown', initialStandingGM2: 2 });
    const start = isoDayNumber('2026-04-01');
    for (let i = 0; i < 60; i += 1) {
      state = stepLifecycleDay(state, {
        date: isoFromDayNumber(start + i),
        tMinC: 12,
        tMaxC: 22,
        netAssimilationGM2: 6,
      }, profile);
    }
    expect(state.phase).toBe('reproductive');
    expect(state.harvestableOrganGM2).toBeGreaterThan(0);

    const first = withdrawLifecycleHarvest(state, profile, 1);
    expect(first.accepted).toBe(true);
    expect(first.withdrawnGM2).toBeGreaterThan(0);
    expect(first.state.phase).toBe('senesced');
    expect(first.state.harvestableOrganGM2).toBe(0);

    const second = withdrawLifecycleHarvest(first.state, profile, 1);
    expect(second.accepted).toBe(false);
    expect(second.withdrawnGM2).toBe(0);
    expect(second.state.harvestedTotalGM2).toBe(first.state.harvestedTotalGM2);

    const env: Environment = {
      id: 'env:1',
      farmId: 1,
      archetype: 'garden-beds',
      label: 'Beds',
      x: 0,
      y: 0,
      widthM: 4,
      heightM: 4,
      cellM: 0.25,
      plan: {
        farmId: 1,
        widthM: 4,
        heightM: 4,
        cellM: 0.25,
        allowOutsideBeds: false,
        ground: { '0,0': 'raised-bed' },
        planting: { '0,0': 2 },
        updatedAt: '2026-06-01',
      },
    };
    const cleared = clearEnvironmentPlanting(env);
    expect(Object.keys(cleared.plan.planting)).toHaveLength(0);
    expect(cleared.plan.ground['0,0']).toBe('raised-bed');
  });

  it('L-02: repeat-harvest withdraws available mass, needs modeled assimilation to regrow, counts once', () => {
    const profile = REPRESENTATIVE_LIFECYCLE_PROFILES['repeat-leafy-herb']!;
    let state = createLifecycleState(profile, { initialState: 'transplanted', initialStandingGM2: 20, initialReservesGM2: 10 });
    const start = isoDayNumber('2026-05-01');
    for (let i = 0; i < 30; i += 1) {
      state = stepLifecycleDay(state, { date: isoFromDayNumber(start + i), tMinC: 14, tMaxC: 24, netAssimilationGM2: 5 }, profile);
    }
    const beforeCut = state.harvestableOrganGM2;
    const cut1 = withdrawLifecycleHarvest(state, profile, 0.8);
    expect(cut1.accepted).toBe(true);
    expect(cut1.withdrawnGM2).toBeCloseTo(beforeCut * 0.8, 12);
    expect(cut1.state.harvestableOrganGM2).toBeCloseTo(beforeCut * 0.2, 12);
    expect(cut1.state.phase).toBe('reproductive');

    // Zero assimilation -> zero regrowth.
    let dark = cut1.state;
    for (let i = 30; i < 40; i += 1) {
      dark = stepLifecycleDay(dark, { date: isoFromDayNumber(start + i), tMinC: 14, tMaxC: 24, netAssimilationGM2: 0 }, profile);
    }
    expect(dark.harvestableOrganGM2).toBe(cut1.state.harvestableOrganGM2);

    // Positive assimilation -> regrowth and second cut.
    let regrown = dark;
    for (let i = 40; i < 55; i += 1) {
      regrown = stepLifecycleDay(regrown, { date: isoFromDayNumber(start + i), tMinC: 14, tMaxC: 24, netAssimilationGM2: 5 }, profile);
    }
    expect(regrown.harvestableOrganGM2).toBeGreaterThan(dark.harvestableOrganGM2);
    const cut2 = withdrawLifecycleHarvest(regrown, profile, 1);
    expect(cut2.state.harvestCount).toBe(2);
    expect(cut2.state.harvestedTotalGM2).toBeCloseTo(cut1.withdrawnGM2 + cut2.withdrawnGM2, 12);
  });

  it('L-03: perennial preserves age/reserves across winter dormancy and resumes bearing in year 2', () => {
    const profile = REPRESENTATIVE_LIFECYCLE_PROFILES['perennial-strawberry-crown']!;
    let state = createLifecycleState(profile, {
      initialState: 'established',
      initialAgeDays: 90,
      initialStandingGM2: 30,
      initialReservesGM2: 25,
    });
    const start = isoDayNumber('2025-10-01');
    // 60 warm autumn establishment days.
    for (let i = 0; i < 60; i += 1) {
      state = stepLifecycleDay(state, { date: isoFromDayNumber(start + i), tMinC: 10, tMaxC: 18, netAssimilationGM2: 4, daylightHours: 12 }, profile);
    }
    const reservesBeforeWinter = state.reservesGM2;
    expect(reservesBeforeWinter).toBeGreaterThan(25);

    // 45 cold winter days spanning 2025-12-31 -> 2026-01-01 (no annual reset!).
    let sawDormant = false;
    for (let i = 60; i < 105; i += 1) {
      state = stepLifecycleDay(state, { date: isoFromDayNumber(start + i), tMinC: -2, tMaxC: 4, netAssimilationGM2: 0, daylightHours: 9 }, profile);
      if (state.dormant) sawDormant = true;
    }
    expect(sawDormant).toBe(true);
    expect(state.alive).toBe(true);
    expect(state.ageDays).toBe(90 + 105);
    expect(state.reservesGM2).toBe(reservesBeforeWinter);

    // 60 spring/summer days -> exits dormancy, produces harvest in year 2.
    for (let i = 105; i < 165; i += 1) {
      state = stepLifecycleDay(state, { date: isoFromDayNumber(start + i), tMinC: 12, tMaxC: 24, netAssimilationGM2: 6, daylightHours: 14 }, profile);
    }
    expect(state.dormant).toBe(false);
    expect(state.cyclesCompleted).toBe(1);
    expect(state.ageDays).toBe(90 + 165);
    expect(state.harvestableOrganGM2).toBeGreaterThan(0);
  });

  it('L-04: multi-year horizon includes leap day 2024-02-29, labels looped weather, and works in Southern Hemisphere', () => {
    expect(MAX_SIM_HORIZON_DAYS).toBe(3650);
    const start = isoDayNumber('2023-11-01');
    const dates = Array.from({ length: 800 }, (_, i) => isoFromDayNumber(start + i));
    const meta = describeMultiYearHorizon(dates, { weatherYearLooped: true });
    expect(meta.spansLeapDay).toBe(true);
    expect(meta.leapDates).toContain('2024-02-29');
    expect(meta.calendarYears).toEqual([2023, 2024, 2025, 2026]);
    expect(meta.assumptionNote).toMatch(/repeats a single source weather year/i);

    // Southern Hemisphere winter dormancy in June/July (no fixed Northern month rule).
    const profile = REPRESENTATIVE_LIFECYCLE_PROFILES['perennial-strawberry-crown']!;
    let south = createLifecycleState(profile, { initialState: 'established', initialReservesGM2: 20 });
    const juneStart = isoDayNumber('2026-06-01');
    for (let i = 0; i < 30; i += 1) {
      south = stepLifecycleDay(south, { date: isoFromDayNumber(juneStart + i), tMinC: 0, tMaxC: 5, netAssimilationGM2: 0, daylightHours: 9.5 }, profile);
    }
    expect(south.dormant).toBe(true);
  });

  it('L-05 & L-06: idempotent close-season, observed correction preserving prediction, topology block, and deduplicated site totals', () => {
    const preview: SeasonPreview = {
      harvests: [
        { date: '2026-07-01', cropId: 2, kg: 1.5, cell: '0,0', family: 'Asteraceae', environmentId: 'env:1', target: { kind: 'floor' } },
        { date: '2026-07-02', cropId: 2, kg: 0.8, cell: '0,0', family: 'Asteraceae', environmentId: 'env:2', target: { kind: 'growing-level', growingSpaceId: 'rack-1', levelId: 'tier-1' } },
      ],
      soil: [],
      runIds: ['run:1', 'run:2'],
      environmentIds: ['env:1', 'env:2'],
    };
    const meta = { farmId: 1, year: 2026, label: '2026', startDate: '2026-03-01', endDate: '2026-10-01', updatedAt: '2026-10-02T00:00:00.000Z' };
    const first = closeSeasonIdempotent(null, meta, preview);
    expect(first.changed).toBe(true);
    const second = closeSeasonIdempotent(first.record, { ...meta, updatedAt: '2026-10-03T00:00:00.000Z' }, preview);
    expect(second.changed).toBe(false);
    expect(second.record.updatedAt).toBe('2026-10-02T00:00:00.000Z');

    const correction: SeasonHarvestCorrection = {
      id: 'corr:1',
      seasonId: first.record.id,
      date: '2026-07-01',
      cropId: 2,
      environmentId: 'env:1',
      target: { kind: 'floor' },
      cell: '0,0',
      originalPredictedKg: 1.5,
      correctedObservedKg: 1.25,
      evidenceOrigin: 'measured',
      recordedAt: '2026-07-03T00:00:00.000Z',
    };
    const totals = reconcileSiteSeasonTotals([first.record, second.record], [correction]);
    expect(totals.uniqueHarvestCount).toBe(2);
    expect(totals.duplicateHarvestsSkipped).toBe(2);
    expect(totals.predictedTotalKg).toBe(2.3);
    expect(totals.correctedTotalKg).toBe(2.05);
    expect(totals.correctionsApplied).toBe(1);

    const carry: SeasonSoilCarry[] = [
      { environmentId: 'env:1', target: { kind: 'floor' }, soilIn: { organicMatterPct: 3, nPoolKgHa: 200, inoculum: {} }, soilOut: { organicMatterPct: 3, nPoolKgHa: 180, inoculum: {} } },
      { environmentId: 'env:deleted', target: { kind: 'floor' }, soilIn: { organicMatterPct: 3, nPoolKgHa: 200, inoculum: {} }, soilOut: { organicMatterPct: 3, nPoolKgHa: 150, inoculum: {} } },
    ];
    const blocked = applyTopologyDisposition(carry, new Set(['env:1|floor']), 'block');
    expect(blocked.ok).toBe(false);
    expect(blocked.orphaned).toHaveLength(1);
    const discarded = applyTopologyDisposition(carry, new Set(['env:1|floor']), 'discard-with-record');
    expect(discarded.ok).toBe(true);
    expect(discarded.retained).toHaveLength(1);
  });

  it('L-07 & A-03: fungal substrate/flush lifecycle ignores DLI/photosynthesis and conserves substrate mass; profiles labeled unvalidated', () => {
    const fungus = REPRESENTATIVE_LIFECYCLE_PROFILES['fungus-oyster-substrate']!;
    let dark = createLifecycleState(fungus, { initialSubstrateGM2: 500 });
    let lit = createLifecycleState(fungus, { initialSubstrateGM2: 500 });
    const start = isoDayNumber('2026-01-01');
    for (let i = 0; i < 45; i += 1) {
      const date = isoFromDayNumber(start + i);
      dark = stepLifecycleDay(dark, { date, tMinC: 16, tMaxC: 20, netAssimilationGM2: 0, dliMol: 0 }, fungus);
      lit = stepLifecycleDay(lit, { date, tMinC: 16, tMaxC: 20, netAssimilationGM2: 99, dliMol: 40 }, fungus);
    }
    expect(dark.harvestableOrganGM2).toBe(lit.harvestableOrganGM2);
    expect(dark.harvestableOrganGM2).toBeGreaterThan(0);
    expect(Math.abs(fungalSubstrateResidualGM2(dark))).toBeLessThanOrEqual(1e-12);
    expect(dark.harvestableOrganGM2).toBeLessThanOrEqual(dark.initialSubstrateGM2 * (fungus.biologicalEfficiency ?? 1) + 1e-12);

    // Picking the final flush off an exhausted substrate block succeeds and then exhausts cleanly.
    const flush1 = withdrawLifecycleHarvest(dark, fungus, 1);
    expect(flush1.accepted).toBe(true);
    expect(flush1.withdrawnGM2).toBeCloseTo(275, 10);
    expect(flush1.state.phase).toBe('exhausted');
    expect(withdrawLifecycleHarvest(flush1.state, fungus, 1).accepted).toBe(false);

    // Biennial stays vegetative until vernalized by chilling hours.
    const biennial = REPRESENTATIVE_LIFECYCLE_PROFILES['biennial-carrot-seed']!;
    let carrot = createLifecycleState(biennial, { initialState: 'sown', initialStandingGM2: 1 });
    for (let i = 0; i < 80; i += 1) {
      carrot = stepLifecycleDay(carrot, { date: isoFromDayNumber(start + i), tMinC: 16, tMaxC: 24, netAssimilationGM2: 5 }, biennial);
    }
    expect(carrot.vernalized).toBe(false);
    expect(carrot.phase).toBe('vegetative');
    for (let i = 80; i < 110; i += 1) {
      carrot = stepLifecycleDay(carrot, { date: isoFromDayNumber(start + i), tMinC: 2, tMaxC: 6, netAssimilationGM2: 0 }, biennial);
    }
    expect(carrot.vernalized).toBe(true);
    carrot = stepLifecycleDay(carrot, { date: isoFromDayNumber(start + 110), tMinC: 16, tMaxC: 24, netAssimilationGM2: 5 }, biennial);
    expect(carrot.phase).toBe('reproductive');

    for (const p of Object.values(REPRESENTATIVE_LIFECYCLE_PROFILES)) {
      expect(['unvalidated-estimate', 'reference-only']).toContain(p.evidenceStatus);
      expect(p.limitations.length).toBeGreaterThan(0);
    }
  });
});
