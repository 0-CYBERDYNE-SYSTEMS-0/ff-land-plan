import { useState } from 'react';
import { apiFetch } from '@/lib/api';
import { ENV_RECORDS_ENABLED, TWIN_ENABLED } from '@/lib/featureFlags';
import type { SiteWeatherBiasRecord } from '@/lib/weather/assimilation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RadioTower } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { buildEnvSeries, isoDayNumber } from '@/lib/sim/environment';
import type { DailyEnvironment } from '@/lib/sim/types';
import { fitSiteWeatherBias, parseEcowitt, parseTempest } from '@/lib/weather/assimilation';
import type { ObservationInput } from '@/types';

const signed = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`;

// The fitter returns neutral defaults for unpaired metrics. Show only actual comparisons.
function compareStation(days: DailyEnvironment[], readings: ObservationInput[]) {
  const paired = days.filter(d => d.provenance.tMinC.startsWith('open-meteo-'));
  const samples = new Map<string, number>();
  for (const o of readings) {
    if (o.quality === 'suspect') continue;
    const key = o.date + o.metric;
    samples.set(key, (samples.get(key) ?? 0) + 1);
  }
  const bias = fitSiteWeatherBias(paired, readings);
  const metrics = [];
  if (paired.some(d => (samples.get(d.date + 'airTempC') ?? 0) >= 2)) {
    metrics.push(['Low temperature', signed(bias.deltaTMinC) + ' °C'], ['High temperature', signed(bias.deltaTMaxC) + ' °C']);
  }
  if (paired.some(d => d.rhMeanPct != null && samples.has(d.date + 'rhPct'))) {
    metrics.push(['Relative humidity', signed(bias.deltaRhPct) + ' pp']);
  }
  if (paired.some(d => (d.windSpeedMaxKmh ?? 0) > 0 && samples.has(d.date + 'windSpeedKmh'))) {
    metrics.push(['Wind shelter factor', bias.windShelterFactor.toFixed(2) + '×']);
  }
  const pairedDays = paired.filter(d => (samples.get(d.date + 'airTempC') ?? 0) >= 2
    || (d.rhMeanPct != null && samples.has(d.date + 'rhPct'))
    || ((d.windSpeedMaxKmh ?? 0) > 0 && samples.has(d.date + 'windSpeedKmh'))).length;
  return { metrics, bias, pairedDays };
}

export function stationComparison(days: DailyEnvironment[], readings: ObservationInput[]) {
  return compareStation(days, readings).metrics;
}

type Calibration = Omit<SiteWeatherBiasRecord, 'farmId' | 'updatedAt'>;

function Comparison({ readings, lat, lng, save, pending }: {
  readings: ObservationInput[]; lat: number; lng: number; save: (bias: Calibration) => void; pending: boolean;
}) {
  const dates = readings.map(r => r.date).sort();
  const start = dates[0];
  const count = isoDayNumber(dates[dates.length - 1]) - isoDayNumber(start) + 1;
  const { data, isLoading } = useQuery({
    queryKey: ['station-reference', lat, lng, start, count],
    queryFn: () => buildEnvSeries(start, count, { lat, lng, tempDeltaC: 0, precipMultiplier: 1, climateNormals: null }),
    staleTime: 2 * 3600_000,
  });
  if (isLoading) return <p>Matching readings to Open-Meteo dates…</p>;
  const { metrics, bias, pairedDays } = compareStation(data ?? [], readings);
  if (!metrics.length) return <p>No comparable weather data. Check the dates and connection. Temperature needs two readings on the same day.</p>;
  return (
    <>
      <p className="text-xs text-muted-foreground">Site bias compared with Open-Meteo for matching dates. Humidity is in percentage points.</p>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {metrics.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <Button size="sm" disabled={pending} onClick={() => save({
        ...bias, pairedDays, source: readings[0].source === 'sensor' ? 'tempest' : 'ecowitt',
      })}>Save &amp; apply calibration</Button>
    </>
  );
}

export function StationImport({ farmId, lat, lng }: { farmId: number; lat: number; lng: number }) {
  const client = useQueryClient();
  const queryKey = ['site-weather-bias', farmId];
  const { data: saved, error: loadError } = useQuery({
    queryKey, queryFn: () => apiFetch.getSiteWeatherBias(farmId),
  });
  const calibration = useMutation({
    mutationFn: async (bias: Calibration | null) => {
      if (bias) await apiFetch.saveSiteWeatherBias(farmId, bias);
      else await apiFetch.deleteSiteWeatherBias(farmId);
    },
    onSuccess: () => Promise.all([
      client.invalidateQueries({ queryKey }),
      client.invalidateQueries({ queryKey: ['weather', farmId] }),
    ]),
  });
  const log = useMutation({
    mutationFn: async (rows: ObservationInput[]) => {
      let environmentId: string | undefined;
      if (ENV_RECORDS_ENABLED) {
        const selected = await apiFetch.getSelectedEnvironmentId(farmId);
        const worlds = selected ? [] : (await apiFetch.getSitePlan(farmId))?.environments ?? [];
        if (worlds.length > 1) throw new Error('Select a growing world before saving readings.');
        environmentId = selected ?? worlds[0]?.id;
      }
      for (const row of rows) await apiFetch.addObservation({ ...row, environmentId });
    },
    onSettled: () => client.invalidateQueries({ queryKey: ['observations', farmId] }),
  });
  const [text, setText] = useState('');
  const [readings, setReadings] = useState<ObservationInput[]>();
  const [error, setError] = useState('');
  const update = (value: string) => {
    log.reset();
    setText(value);
    setError('');
    setReadings(undefined);
  };
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-sm"><RadioTower className="size-4 text-primary" />On-farm weather station</CardTitle>
        <p className="text-xs text-muted-foreground">Paste or upload WeatherFlow Tempest JSON or Ecowitt/Ambient CSV. Readings stay in this tab until you save them. Only coordinates and dates are used to fetch reference weather.</p>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {saved && <div className="space-y-2">
          <p>Active calibration · {saved.source} · {saved.pairedDays} paired days</p>
          <p>Low {signed(saved.deltaTMinC)} °C · High {signed(saved.deltaTMaxC)} °C · Humidity {signed(saved.deltaRhPct)} pp · Wind {saved.windShelterFactor.toFixed(2)}×</p>
          <Button size="sm" variant="outline" disabled={calibration.isPending}
            onClick={() => calibration.mutate(null)}>Clear calibration</Button>
        </div>}
        {(loadError || calibration.error) && <p role="alert">{(loadError ?? calibration.error)?.message}</p>}
        <Textarea aria-label="Station readings" placeholder="Paste JSON or CSV here" spellCheck={false}
          value={text} onChange={e => update(e.target.value)} className="font-mono text-xs" />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <input type="file" accept=".json,.csv" aria-label="Upload station file"
            className="min-w-0 max-w-full text-xs file:mr-2 file:rounded-md file:border file:bg-card file:px-3 file:py-2 file:text-foreground"
            onChange={async e => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              try {
                update(await file.text());
              } catch {
                update('');
                setError('Could not read this file. Try pasting the readings instead.');
              }
            }} />
          <Button size="sm" disabled={!text.trim()} onClick={() => {
            const parse = /^[\[{]/.test(text.trimStart()) ? parseTempest : parseEcowitt;
            const result = parse(text.trim(), farmId);
            setReadings(result);
            setError(result.length ? '' : 'No valid readings found. Check the station format, dates and measurement columns.');
          }}>Compare readings</Button>
        </div>
        <div aria-live="polite" className="space-y-2">
          {error && <p className="text-destructive">{error}</p>}
          {!!readings?.length && readings[0].farmId === farmId && (
            <>
              <p className="font-medium">{readings.length} {readings.length === 1 ? 'reading' : 'readings'} parsed</p>
              <Comparison readings={readings} lat={lat} lng={lng} save={calibration.mutate} pending={calibration.isPending} />
              {TWIN_ENABLED && <Button size="sm" variant="outline" disabled={log.isPending || log.isSuccess}
                onClick={() => log.mutate(readings)}>{log.isSuccess ? 'Saved to Twin log' : 'Save readings to Twin log'}</Button>}
              {log.error && <p role="alert">{log.error.message}</p>}
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
