import { useQuery } from '@tanstack/react-query';
import { ChartSpline, TriangleAlert } from 'lucide-react';
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { fetchEnsembleForecast, fetchNwsAlerts } from '@/lib/weather/providers';
import { useUnits } from '@/hooks/useUnits';
import { cToF } from '@/lib/units';

interface Location {
  lat: number;
  lng: number;
}

export function SevereAlerts({ lat, lng }: Location) {
  const { data } = useQuery({
    queryKey: ['nws-alerts', lat, lng],
    queryFn: () => fetchNwsAlerts(lat, lng),
    staleTime: 30 * 60_000,
    refetchInterval: 30 * 60_000,
  });
  if (!data?.length) return null;
  return (
    <Card className="border-destructive/50">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-sm text-destructive">
          <TriangleAlert className="size-4" /> Severe weather alerts · NOAA NWS
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {data.map(alert => (
          <div key={alert.id}>
            <div className="font-semibold">{alert.event} · {alert.severity}</div>
            {alert.headline !== alert.event && <p>{alert.headline}</p>}
            {alert.expires && <p className="text-xs text-muted-foreground">Expires {new Date(alert.expires).toLocaleString()}</p>}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export function EnsembleForecast({ lat, lng }: Location) {
  const { units } = useUnits();
  const { data } = useQuery({
    queryKey: ['ensemble-forecast', lat, lng],
    queryFn: () => fetchEnsembleForecast(lat, lng),
    staleTime: 2 * 3600_000,
  });
  if (!data?.length) return null;
  const imperial = units === 'imperial';
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-sm">
          <ChartSpline className="size-4 text-primary" />16-day ensemble forecast
        </CardTitle>
        <p className="text-xs text-muted-foreground">The line shows the median (P50). Shading spans the middle 80% of Open-Meteo forecasts (P10–P90).</p>
      </CardHeader>
      <CardContent className="grid gap-5 md:grid-cols-2">
        {(['tempC', 'precipMm'] as const).map(metric => {
          const temp = metric === 'tempC';
          const unit = temp ? (imperial ? '°F' : '°C') : (imperial ? 'in' : 'mm');
          const color = temp ? '#ea7a29' : '#3182ce';
          const convert = (v: number) => Number((imperial ? (temp ? cToF(v) : v / 25.4) : v).toFixed(temp ? 1 : 2));
          const series = data.map(day => ({
            date: day.date.slice(5).replace('-', '/'),
            range: [convert(day[metric].p10), convert(day[metric].p90)],
            median: convert(day[metric].p50),
          }));
          return (
            <div key={metric} className="min-w-0">
              <h3 className="mb-2 text-xs font-medium">{temp ? 'Daily mean temperature' : 'Daily precipitation'} ({unit})</h3>
              <ResponsiveContainer width="100%" height={160}>
                <ComposedChart data={series} margin={{ right: 12, top: 8 }}>
                  <CartesianGrid vertical={false} strokeDasharray="3 3" className="stroke-border" />
                  <XAxis dataKey="date" tick={{ fontSize: 10 }} minTickGap={16} />
                  <YAxis domain={[temp ? 'auto' : 0, 'auto']} width={36} tick={{ fontSize: 10 }} />
                  <Tooltip contentStyle={{ background: 'hsl(var(--popover))', borderRadius: 6, fontSize: 12 }}
                    formatter={value => `${Array.isArray(value) ? value.join(' – ') : value} ${unit}`} />
                  <Area dataKey="range" name="P10–P90" stroke="none" fill={color} fillOpacity={0.2} isAnimationActive={false} />
                  <Line dataKey="median" name="P50" stroke={color} strokeWidth={2} dot={false} isAnimationActive={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
