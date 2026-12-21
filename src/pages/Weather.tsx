import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowLeft,
  CloudRain,
  Droplets,
  Loader2,
  LocateFixed,
  MapPin,
  RefreshCw,
  Sun,
  Wind,
  Sprout,
  Waves,
} from 'lucide-react';
import { useNavigation } from '@/hooks/useNavigation';
import { useUnits } from '@/hooks/useUnits';

import { apiFetch } from '@/lib/api';
import { getActiveFarmPlan } from '@/lib/activePlan';
import { formatRain, formatTemp, formatWind } from '@/lib/units';
import { toast } from 'sonner';
import { useFarm, useUpdateFarm } from '@/hooks/useFarms';
import { hydrateLocationContext } from '@/lib/contextCapture';
import { estimateFrostDates } from '@/lib/frost';
import { formatLocationLabel, requestBrowserLocation } from '@/lib/geolocation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Conditions, Nowcast } from '@/components/weather/Conditions';
import { EnsembleForecast, SevereAlerts } from '@/components/weather/ForecastCards';
import { StationImport } from '@/components/weather/StationImport';
import { WeatherIcon } from '@/components/weather/WeatherIcon';
import { SoilProfileCard } from '@/components/weather/SoilProfileCard';
import { fetchAirQuality } from '@/lib/airquality';
import { fetchFloodRisk } from '@/lib/flood';
import { fetchDiseasePressure } from '@/lib/disease';

const WEATHER_STALE_MS = 15 * 60 * 1000;

// Ozone leaf-injury guard: CAMS ozone in μg/m³; sustained levels ≥ 100 signal
// visible foliar injury on sensitive crops — the EU ambient-ozone target value
// for vegetation protection is ≈ 120 μg/m³ (18 h mean, Directive 2004/107/EC),
// so 100 is a conservative early-warning line below it.
const OZONE_LEAF_RISK_UG_M3 = 100;

function EnvironmentCard({ lat, lng }: { lat: number; lng: number }) {
  const air = useQuery({
    queryKey: ['air-quality', lat, lng],
    queryFn: () => fetchAirQuality(lat, lng),
    staleTime: 60 * 60 * 1000, // module caches 1 h — match it (hostile defaults trap)
  });
  const flood = useQuery({
    queryKey: ['flood-risk', lat, lng],
    queryFn: () => fetchFloodRisk(lat, lng),
    staleTime: 12 * 60 * 60 * 1000, // module caches 12 h
  });

  if (air.isLoading || flood.isLoading) {
    return (
      <Card>
        <CardHeader className="pb-2">
          <Skeleton className="h-5 w-36" />
        </CardHeader>
        <CardContent className="space-y-2">
          <Skeleton className="h-4 w-56" />
          <Skeleton className="h-4 w-40" />
        </CardContent>
      </Card>
    );
  }

  const ozone = air.data?.ozoneUgM3 ?? null;
  const fr = flood.data;
  if (ozone === null && !fr) return null; // both sources unavailable — hide entirely

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm flex items-center gap-2">
          <Wind className="w-4 h-4 text-primary" /> Environment
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {ozone !== null && (
          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Ozone</span>
            <span className="font-medium">{ozone.toFixed(0)} μg/m³</span>
            {ozone >= OZONE_LEAF_RISK_UG_M3 && (
              <Badge variant="secondary" className="text-amber-600">
                leaf-damage risk for sensitive crops
              </Badge>
            )}
          </div>
        )}
        {fr && (
          <div className="flex items-start gap-2 text-sm">
            <Waves className="w-4 h-4 text-blue-500 mt-0.5" />
            <div>
              <span className="text-muted-foreground">Regional river flow</span>{' '}
              <span className={fr.riskLevel === 'high' ? 'text-amber-600' : 'text-muted-foreground'}>
                {fr.riskLevel === 'low' ? 'Near-normal' : 'Elevated'} nearby river flow (
                {fr.dischargeM3s.toFixed(2)} m³/s) — regional GloFAS indicator, not a yard-level warning
              </span>
            </div>
          </div>
        )}
        <div className="text-xs text-muted-foreground">CAMS · Copernicus / GloFAS · Copernicus</div>
      </CardContent>
    </Card>
  );
}

function DiseasePressureCard({ lat, lng }: { lat: number; lng: number }) {
  const disease = useQuery({
    queryKey: ['disease-pressure', lat, lng],
    queryFn: () => fetchDiseasePressure(lat, lng),
    staleTime: 60 * 60 * 1000, // module caches 1 h — match it (hostile defaults trap)
  });

  if (disease.isLoading) {
    return (
      <Card>
        <CardHeader className="pb-2">
          <Skeleton className="h-5 w-40" />
        </CardHeader>
        <CardContent className="space-y-2">
          <Skeleton className="h-4 w-56" />
          <Skeleton className="h-4 w-64" />
        </CardContent>
      </Card>
    );
  }

  const dp = disease.data;
  if (!dp) return null; // source unavailable — hide entirely

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm flex items-center gap-2">
          <Sprout className="w-4 h-4 text-primary" /> Disease pressure
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">7-day blight/mildew index</span>
          <span className="font-medium">{dp.index} / 100</span>
          <Badge
            variant={dp.riskLevel === 'high' ? 'destructive' : 'secondary'}
            className={dp.riskLevel === 'high' ? 'capitalize' : dp.riskLevel === 'moderate' ? 'text-amber-600 capitalize' : 'capitalize'}
          >
            {dp.riskLevel}
          </Badge>
        </div>
        {dp.riskLevel === 'high' && (
          <div className="text-sm">
            Scout solanaceae and cucurbits for blight/mildew; avoid overhead watering
          </div>
        )}
        <div className="text-xs text-muted-foreground">
          Computed from Open-Meteo hourly forecast (RH ≥ 90 %, 10–25 °C)
        </div>
      </CardContent>
    </Card>
  );
}

export function Weather({ farmId }: { farmId: number }) {
  const navigate = useNavigation();
  const { units } = useUnits();
  const { data: farm } = useFarm(farmId);
  const updateFarm = useUpdateFarm();
  const [locating, setLocating] = useState(false);

  const handleUseMyLocation = async () => {
    if (!farm || locating) return;
    setLocating(true);
    try {
      const fix = await requestBrowserLocation();
      const loc = await hydrateLocationContext(fix.lat, fix.lng).catch(() => null);
      const label = formatLocationLabel({
        city: loc?.place?.city,
        region: loc?.place?.region,
        country: loc?.place?.country,
      });
      const fallbackFrost = estimateFrostDates(fix.lat, fix.elevationM ?? farm.elevationM ?? 0);
      await updateFarm.mutateAsync({
        id: farm.id,
        patch: {
          lat: fix.lat,
          lng: fix.lng,
          locationLabel: label,
          ...(fix.elevationM !== null ? { elevationM: fix.elevationM } : {}),
          lastFrost: loc?.climateNormals ? (loc.climateNormals.lastFrost ?? null) : (fallbackFrost.lastFrost ?? null),
          firstFrost: loc?.climateNormals ? (loc.climateNormals.firstFrost ?? null) : (fallbackFrost.firstFrost ?? null),
          ...(loc?.soilProfile?.soilType ? { soilType: loc.soilProfile.soilType } : {}),
        },
      });
      toast.success(
        label
          ? `Updated farm location to ${label}`
          : `Updated farm location to ${fix.lat.toFixed(4)}, ${fix.lng.toFixed(4)}`,
      );
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLocating(false);
    }
  };
  const { data: plan } = useQuery({
    queryKey: ['plan', farmId],
    queryFn: () => getActiveFarmPlan(farmId),
  });
  // Missing surface = 'outdoor' (PlanState contract).
  const surface = plan?.surface ?? 'outdoor';

  const weather = useQuery({
    queryKey: ['weather', farmId],
    queryFn: () => apiFetch.getWeather(farmId),
    staleTime: WEATHER_STALE_MS,
  });
  const forecast = useQuery({
    queryKey: ['forecast', farmId],
    queryFn: () => apiFetch.getForecast(farmId),
    staleTime: WEATHER_STALE_MS,
  });
  const history = useQuery({
    queryKey: ['weather-history', farmId],
    queryFn: () => apiFetch.getWeatherHistory(farmId, 24),
    staleTime: WEATHER_STALE_MS,
  });

  const c = weather.data?.current;

  const chartData = history.data
    ? [...history.data].reverse().map((p, i) => ({ time: `${i}h`, temp: p.tempC, humidity: p.humidity, moisture: p.soilMoisture }))
    : [];

  const growingScore = c ? Math.max(0, Math.min(100, 100 - Math.abs((c.tempC - 22) * 3))) : 0;
  const indicators = c
    ? [
        {
          label: 'Growing Conditions',
          score: growingScore,
          desc: growingScore >= 70 ? 'Good' : growingScore >= 40 ? 'Fair' : 'Stressful',
          color: growingScore >= 70 ? 'text-green-600' : growingScore >= 40 ? 'text-amber-600' : 'text-red-500',
          bar: growingScore >= 70 ? 'bg-green-500' : growingScore >= 40 ? 'bg-amber-500' : 'bg-red-500',
        },
        {
          label: 'Irrigation Need',
          score: c.soilMoisture ? Math.max(0, Math.min(100, 100 - c.soilMoisture * 1.5)) : 0,
          desc: c.soilMoisture > 45 ? 'Low' : c.soilMoisture > 30 ? 'Moderate' : 'High',
          color: c.soilMoisture > 45 ? 'text-green-600' : c.soilMoisture > 30 ? 'text-amber-600' : 'text-red-500',
          bar: c.soilMoisture > 45 ? 'bg-green-500' : c.soilMoisture > 30 ? 'bg-amber-500' : 'bg-red-500',
        },
        {
          label: 'Frost Risk',
          score: c.tempC < 2 ? 90 : c.tempC < 5 ? 45 : 10,
          desc: c.tempC < 2 ? 'High' : c.tempC < 5 ? 'Moderate' : 'Low',
          color: c.tempC < 2 ? 'text-red-500' : c.tempC < 5 ? 'text-amber-600' : 'text-green-600',
          bar: c.tempC < 2 ? 'bg-red-500' : c.tempC < 5 ? 'bg-amber-500' : 'bg-green-500',
        },
      ]
    : [];

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" aria-label="Back to dashboard" onClick={() => navigate('/')}>
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <div>
            <h1 className="text-xl font-bold flex items-center gap-2">
              Live Weather
              {weather.data?.cached && (
                <Badge variant="secondary" className="text-xs">
                  Cached
                </Badge>
              )}
            </h1>
            <p className="text-sm text-muted-foreground flex flex-wrap items-center gap-1.5 mt-0.5">
              <MapPin className="w-3.5 h-3.5 shrink-0" />
              <span>
                {farm?.name}
                {farm?.locationLabel
                  ? ` — ${farm.locationLabel} (${farm.lat.toFixed(4)}, ${farm.lng.toFixed(4)})`
                  : farm
                    ? ` — ${farm.lat.toFixed(4)}, ${farm.lng.toFixed(4)}`
                    : ''}
              </span>
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="live-pulse w-2 h-2 rounded-full bg-primary block" />
            Open-Meteo API
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleUseMyLocation()}
            disabled={!farm || locating || updateFarm.isPending}
            className="gap-1.5 text-xs"
            data-testid="btn-weather-use-my-location"
          >
            {locating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LocateFixed className="w-3.5 h-3.5" />}
            Use my location
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => weather.refetch()}
            disabled={weather.isFetching}
            className="gap-1.5 text-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${weather.isFetching ? 'animate-spin' : ''}`} /> Refresh
          </Button>
        </div>
      </div>

      {surface !== 'outdoor' && (
        <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-300">
          This is a sheltered/indoor space — outdoor weather at your location is shown below for reference.
        </div>
      )}

      {farm && <SevereAlerts lat={farm.lat} lng={farm.lng} />}

      {weather.isLoading ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : c ? (
        <>
          <Card className="bg-gradient-to-r from-primary/10 to-primary/5 border-primary/20">
            <CardContent className="py-5">
              <div className="flex flex-wrap items-center gap-6">
                <div className="float-anim">
                  <WeatherIcon code={c.weatherCode} className="w-14 h-14" />
                </div>
                <div>
                  <div className="text-4xl font-bold tabular-nums">{formatTemp(c.tempC, units)}</div>
                  <div className="text-lg text-muted-foreground">{c.weatherDesc}</div>
                  <div className="text-sm text-muted-foreground tabular-nums">Feels like {formatTemp(c.feelsLikeC, units)}</div>
                </div>
                <div className="sm:ml-auto grid grid-cols-2 gap-3 text-sm tabular-nums">
                  <div className="flex items-center gap-1.5">
                    <Droplets className="w-4 h-4 text-blue-400" />
                    <span>{c.humidity.toFixed(0)}% RH</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Wind className="w-4 h-4 text-slate-400" />
                    <span>{formatWind(c.windSpeedKmh, units)}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <CloudRain className="w-4 h-4 text-blue-500" />
                    <span>{formatRain(c.precipMm, units)}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Sun className="w-4 h-4 text-yellow-500" />
                    <span>UV {c.uvIndex.toFixed(0)}</span>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <Conditions current={c} />
          {!!weather.data?.nowcast15m?.length && <Nowcast points={weather.data.nowcast15m} />}

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <Sprout className="w-4 h-4 text-primary" /> Agricultural Indicators
              </CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {indicators.map((m) => (
                <div key={m.label}>
                  <div className="flex items-center justify-between text-sm mb-1">
                    <span className="text-muted-foreground">{m.label}</span>
                    <span className={`font-medium ${m.color}`}>{m.desc}</span>
                  </div>
                  <div className="h-2 rounded-full bg-secondary overflow-hidden">
                    <div
                      className={`h-full ${m.bar} transition-all`}
                      style={{ width: `${m.score ?? 0}%` }}
                    />
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </>
      ) : (
        <Card>
          <CardContent className="py-8 text-center text-muted-foreground text-sm">
            Weather data unavailable
          </CardContent>
        </Card>
      )}

      {farm && <SoilProfileCard lat={farm.lat} lng={farm.lng} />}

      {farm && <EnvironmentCard lat={farm.lat} lng={farm.lng} />}

      {farm && <DiseasePressureCard lat={farm.lat} lng={farm.lng} />}

      {chartData.length > 1 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Temperature History (last 24 readings)</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={140}>
              <AreaChart data={chartData} margin={{ top: 5, right: 5, bottom: 0, left: -20 }}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                <XAxis dataKey="time" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} />
                <Tooltip
                  contentStyle={{
                    background: 'hsl(var(--popover))',
                    border: '1px solid hsl(var(--border))',
                    borderRadius: 6,
                    fontSize: 12,
                  }}
                  labelStyle={{ color: 'hsl(var(--foreground))' }}
                />
                <Area
                  type="monotone"
                  dataKey="temp"
                  stroke="hsl(var(--chart-3))"
                  fill="hsl(var(--chart-3) / 0.1)"
                  strokeWidth={2}
                  name="Temp (°C)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      )}

      {forecast.data && forecast.data.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">7-Day Forecast</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
              {forecast.data.map((d, i) => (
                <div
                  key={d.date}
                  className={`flex flex-col items-center gap-1.5 p-2 rounded-lg transition-colors ${
                    i === 0 ? 'bg-primary/10 border border-primary/20' : 'hover:bg-muted'
                  }`}
                >
                  <span className="text-xs text-muted-foreground font-medium">
                    {i === 0
                      ? 'Today'
                      : new Date(d.date + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short' })}
                  </span>
                  <WeatherIcon code={d.weatherCode} className="w-5 h-5" />
                  <div className="text-center tabular-nums">
                    <div className="text-xs font-semibold">{formatTemp(d.maxTempC, units, 0)}</div>
                    <div className="text-xs text-muted-foreground">{formatTemp(d.minTempC, units, 0)}</div>
                  </div>
                  {d.precipMm > 0 && (
                    <span className="text-xs text-blue-500 flex items-center gap-0.5 tabular-nums">
                      <Droplets className="w-3 h-3" />
                      {formatRain(d.precipMm, units)}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
      {farm && <EnsembleForecast lat={farm.lat} lng={farm.lng} />}
      {farm && <StationImport key={farmId} farmId={farmId} lat={farm.lat} lng={farm.lng} />}
      <p className="text-xs text-muted-foreground">
        Weather, forecast, soil, and UV data from Open-Meteo under CC BY 4.0.
      </p>
    </div>
  );
}
