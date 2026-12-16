import { afterEach, describe, expect, it, vi } from 'vitest';
import { cropLibrary } from '@/data/crops';
import {
  clearByokConfig,
  computeDaylightSummary,
  estimateUsdaZoneFromMonthlyTmin,
  extractContextWithAi,
  extractPhotoContext,
  getByokConfig,
  hydrateLocationContext,
  parseFarmerNote,
  saveByokConfig,
} from './contextCapture';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('parseFarmerNote (deterministic offline NLP)', () => {
  const refDate = new Date('2026-05-15T12:00:00.000Z');

  it('extracts surface, feet/meter dimensions snapped to 0.25m, location, and crops', () => {
    const parsed = parseFarmerNote(
      'Setting up a 4x4 grow tent in Portland, OR with basil, tomatoes, and strawberries.',
      cropLibrary,
      refDate,
    );
    expect(parsed.surface).toBe('tent');
    expect(parsed.dimensionsM).toEqual({ widthM: 1.25, heightM: 1.25 });
    expect(parsed.locationHint).toBe('Portland, OR');
    expect(parsed.mentionedCrops.map((c) => c.name)).toEqual(['Basil', 'Tomato', 'Strawberry']);
    expect(parsed.dateIso).toBe('2026-05-15');
  });

  it('parses metric, feet, quote-foot, and "by" dimension formats cleanly', () => {
    expect(parseFarmerNote('4 by 8 ft raised bed', cropLibrary, refDate).dimensionsM).toEqual({ widthM: 1.25, heightM: 2.5 });
    expect(parseFarmerNote('12x8 feet backyard garden', cropLibrary, refDate).dimensionsM).toEqual({ widthM: 3.75, heightM: 2.5 });
    expect(parseFarmerNote('3m x 2m greenhouse', cropLibrary, refDate).dimensionsM).toEqual({ widthM: 3, heightM: 2 });
    expect(parseFarmerNote("10' x 6' hoophouse near Austin", cropLibrary, refDate)).toMatchObject({
      surface: 'hoophouse',
      dimensionsM: { widthM: 3, heightM: 1.75 },
      locationHint: 'Austin',
    });
  });

  it('extracts temperature, RH, VPD, CO2, DLI, soil moisture, soil temp, and harvest yields', () => {
    const parsed = parseFarmerNote(
      'Yesterday tent was 77F, 58% RH, VPD 1.25 kPa, CO2 900 ppm, DLI 22 mol, soil temp 68F, 45% soil moisture. Harvested 3.5 lbs of tomatoes.',
      cropLibrary,
      refDate,
    );
    expect(parsed.dateIso).toBe('2026-05-14');
    const byMetric = new Map(parsed.observations.map((o) => [o.metric, o]));
    expect(byMetric.get('airTempC')?.value).toBeCloseTo(25, 1);
    expect(byMetric.get('soilTempC')?.value).toBeCloseTo(20, 1);
    expect(byMetric.get('rhPct')?.value).toBe(58);
    expect(byMetric.get('vpdKPa')?.value).toBe(1.25);
    expect(byMetric.get('co2Ppm')?.value).toBe(900);
    expect(byMetric.get('dliMol')?.value).toBe(22);
    expect(byMetric.get('soilMoistureFrac')?.value).toBeCloseTo(0.45, 3);
    expect(byMetric.get('yieldKg')?.value).toBeCloseTo(3.5 * 0.45359237, 3);
    expect(byMetric.get('yieldKg')?.unit).toBe('kg');
  });

  it('extracts irrigation, fertilization, compost, soil hints, and natural dates', () => {
    const parsed = parseFarmerNote(
      'May 12: watered 1 inch, fertilized 80 kg/ha, clay soil with pH 6.4 and 4.5% organic matter.',
      cropLibrary,
      refDate,
    );
    expect(parsed.dateIso).toBe('2026-05-12');
    expect(parsed.interventions).toEqual([
      expect.objectContaining({ kind: 'irrigate', amount: 25.4, unit: 'mm', date: '2026-05-12' }),
      expect.objectContaining({ kind: 'fertilize', amount: 80, unit: 'kg/ha', date: '2026-05-12' }),
    ]);
    expect(parsed.soilHints).toEqual({
      soilType: 'clay',
      ph: 6.4,
      organicMatterPct: 4.5,
    });

    const compostNote = parseFarmerNote('2026-06-01: watered 20 mm and added compost to sandy loam bed', cropLibrary, refDate);
    expect(compostNote.dateIso).toBe('2026-06-01');
    expect(compostNote.soilHints?.soilType).toBe('loam');
    expect(compostNote.interventions).toEqual([
      expect.objectContaining({ kind: 'irrigate', amount: 20, unit: 'mm' }),
      expect.objectContaining({ kind: 'fertilize', amount: 40, unit: 'kg/ha' }),
    ]);
  });
});

describe('photo EXIF, daylight, hardiness zone & BYOK AI adapter', () => {
  it('never throws when photo has no EXIF metadata', async () => {
    const dummy = new File([new Uint8Array([0, 1, 2, 3])], 'blank.jpg', { type: 'image/jpeg' });
    const result = await extractPhotoContext(dummy);
    expect(result.hasExif).toBe(false);
    expect(result.hasGps).toBe(false);
    expect(result.latitude).toBeNull();
    expect(result.location).toBeNull();
  });

  it('computes accurate SunCalc daylight hours & solar noon altitude in degrees', () => {
    const summer = computeDaylightSummary(45.5231, -122.6765, new Date('2026-06-21T12:00:00.000Z'));
    expect(summer.daylightHours).not.toBeNull();
    expect(summer.daylightHours!).toBeGreaterThan(15);
    expect(summer.daylightHours!).toBeLessThan(16.5);
    expect(summer.solarNoonAltitudeDeg).not.toBeNull();
    expect(summer.solarNoonAltitudeDeg!).toBeGreaterThan(65);
    expect(summer.solarNoonAltitudeDeg!).toBeLessThan(70);
  });

  it('derives approximate USDA zone from ERA5 winter monthly tmin and hydrates US PHZM zone', async () => {
    const monthly = Array.from({ length: 12 }, (_, idx) => ({
      month: idx + 1,
      tminC: idx === 0 ? -4 : 10,
      tmaxC: 20,
      precipMm: 50,
      et0Mm: 40,
    }));
    expect(estimateUsdaZoneFromMonthlyTmin(monthly)).toBe('8a');

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('bigdatacloud.net')) {
        return new Response(JSON.stringify({
          city: 'Portland',
          principalSubdivision: 'Oregon',
          countryName: 'United States',
          countryCode: 'US',
          postcode: '97209',
        }), { status: 200 });
      }
      if (url.includes('phzmapi.org/97209.json')) {
        return new Response(JSON.stringify({ zone: '8b' }), { status: 200 });
      }
      return new Response('', { status: 500 });
    }));

    const hydrated = await hydrateLocationContext(45.5231, -122.6765, new Date('2026-06-21T12:00:00.000Z'));
    expect(hydrated.place?.city).toBe('Portland');
    expect(hydrated.hardinessZone).toBe('8b');
    expect(hydrated.hardinessZoneSource).toBe('usda-phzm');
    expect(hydrated.daylight.daylightHours).toBeGreaterThan(15);
  });

  it('persists optional BYOK config and sends verified CORS headers for Gemini, Anthropic, and keyless Ollama', async () => {
    const backing = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => backing.get(k) ?? null,
      setItem: (k: string, v: string) => backing.set(k, v),
      removeItem: (k: string) => backing.delete(k),
      clear: () => backing.clear(),
      key: () => null,
      length: 0,
    });

    saveByokConfig({ provider: 'gemini', apiKey: 'test-key-123', model: 'gemini-2.5-flash' });
    expect(getByokConfig()).toEqual({ provider: 'gemini', apiKey: 'test-key-123', model: 'gemini-2.5-flash' });

    const fetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({
      candidates: [{
        content: {
          parts: [{
            text: JSON.stringify({
              surface: 'greenhouse',
              dimensionsM: { widthM: 4, heightM: 3 },
              crops: ['Tomato', 'Basil'],
              summary: 'Compact backyard glasshouse.',
            }),
          }],
        },
      }],
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const aiResult = await extractContextWithAi({ text: 'my glasshouse', crops: cropLibrary });
    expect(aiResult.surface).toBe('greenhouse');
    expect(aiResult.dimensionsM).toEqual({ widthM: 4, heightM: 3 });
    expect(aiResult.mentionedCrops.map((c) => c.name)).toEqual(['Tomato', 'Basil']);
    expect(aiResult.summary).toBe('Compact backyard glasshouse.');
    const geminiInit = fetchMock.mock.calls[0]?.[1];
    expect((geminiInit?.headers as Record<string, string>)['x-goog-api-key']).toBe('test-key-123');

    // Verify Anthropic CORS header.
    const anthropicFetch = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({
      content: [{ text: '{"surface":"tent","summary":"Tent"}' }],
    }), { status: 200 }));
    vi.stubGlobal('fetch', anthropicFetch);
    await extractContextWithAi({
      text: 'tent',
      crops: cropLibrary,
      config: { provider: 'anthropic', apiKey: 'ant-key', model: 'claude-sonnet-4-20250514' },
    });
    const antInit = anthropicFetch.mock.calls[0]?.[1];
    expect((antInit?.headers as Record<string, string>)['anthropic-dangerous-direct-browser-access']).toBe('true');

    // Verify keyless local Ollama call.
    const ollamaFetch = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({
      choices: [{ message: { content: '{"surface":"indoor","summary":"Local"}' } }],
    }), { status: 200 }));
    vi.stubGlobal('fetch', ollamaFetch);
    const localResult = await extractContextWithAi({
      text: 'grow room',
      crops: cropLibrary,
      config: { provider: 'ollama', apiKey: '', model: 'llama3.2-vision' },
    });
    expect(localResult.surface).toBe('indoor');
    expect(String(ollamaFetch.mock.calls[0]?.[0])).toBe('http://localhost:11434/v1/chat/completions');

    clearByokConfig();
    expect(getByokConfig()).toBeNull();
  });
});
