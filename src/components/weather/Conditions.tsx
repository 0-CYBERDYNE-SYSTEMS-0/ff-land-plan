import { CloudRain, Gauge, Layers } from 'lucide-react';
import type { WeatherCurrent, WeatherNowcastPoint } from '@/types';
import { useUnits } from '@/hooks/useUnits';
import { formatRain, formatTemp, formatWind } from '@/lib/units';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

const directions = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const visibility = (m: number) => `${Number((m / 1000).toFixed(2))} km`;

export function Conditions({ current: c }: { current: WeatherCurrent }) {
  const { units } = useUnits();
  const wind = c.windDirDeg;
  const layers = [
    c.cloudCoverLow != null && `Low ${c.cloudCoverLow}%`,
    c.cloudCoverMid != null && `Mid ${c.cloudCoverMid}%`,
    c.cloudCoverHigh != null && `High ${c.cloudCoverHigh}%`,
  ].filter(Boolean);
  const hasSnowDepth = c.snowDepthM != null && c.snowDepthM > 0;
  const lowSunNote = c.uvIndex === 0 ? 'Night / no direct sun' : undefined;
  const readings = [
    ['Wind speed', formatWind(c.windSpeedKmh, units), wind != null && `From ${directions[Math.round(wind / 22.5) % 16]} · ${wind}°`],
    ['Gusts', c.windGustsKmh != null && formatWind(c.windGustsKmh, units)],
    ['Dew point', c.dewPointC != null && formatTemp(c.dewPointC, units)],
    ['Wet-bulb temperature', c.wetBulbC != null && formatTemp(c.wetBulbC, units)],
    ['VPD', c.vpdKPa != null && `${c.vpdKPa.toFixed(2)} kPa`],
    ['Visibility', c.visibilityM != null && visibility(c.visibilityM)],
    ['Barometric pressure', c.pressureHpa != null && `${c.pressureHpa} hPa`],
    ['UV Index', c.uvIndex.toFixed(1)],
    ['Solar radiation · GHI', c.shortwaveWm2 != null && `${c.shortwaveWm2} W/m²`, c.shortwaveWm2 === 0 && lowSunNote],
    ['Solar radiation · DNI', c.directNormalWm2 != null && `${c.directNormalWm2} W/m²`, c.directNormalWm2 === 0 && lowSunNote],
    ['Cloud Cover', `${c.cloudCover}%`, layers.join(' · ')],
    ['Snow depth', hasSnowDepth && `${Number((c.snowDepthM! * 100).toFixed(1))} cm`],
  ];
  const depths = [
    { tempDepth: '0', temp: c.soilTempC, depth: '0–1', moisture: c.soilMoisture },
    { tempDepth: '6', temp: c.soilTemp6cmC, depth: '3–9', moisture: c.soilMoisture3to9Pct },
    { tempDepth: '18', temp: c.soilTemp18cmC, depth: '9–27', moisture: c.soilMoisture9to27Pct },
  ];

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-sm"><Gauge className="size-4 text-primary" />Current conditions</CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-2 gap-4 tabular-nums md:grid-cols-4">
          {readings.map(([label, value, detail]) => value && (
            <div key={String(label)} className={label === 'Cloud Cover' && !hasSnowDepth ? 'col-span-2 md:col-span-2' : undefined}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="flex flex-wrap items-center gap-1.5 text-base font-semibold">
                {value}
                {label === 'VPD' && c.vpdKPa != null && (
                  <Badge variant="secondary" title="Optimal range 0.4–1.2 kPa">
                    {c.vpdKPa < 0.4 ? 'Low' : c.vpdKPa > 1.2 ? 'High' : 'Optimal'}
                  </Badge>
                )}
              </dd>
              {detail && <dd className="text-xs text-muted-foreground">{detail}</dd>}
            </div>
          ))}
        </dl>
        <div className="mt-5 grid gap-5 border-t pt-4 sm:grid-cols-2">
          <div>
            <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold"><Layers className="size-4 text-primary" />Soil Temp</h3>
            {depths.map(({ tempDepth, temp }) => temp != null && (
              <div key={tempDepth} className="flex justify-between py-1 text-sm tabular-nums">
                <span className="text-muted-foreground">{tempDepth} cm</span>{formatTemp(temp, units)}
              </div>
            ))}
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold">Soil Moisture</h3>
            {depths.map(({ depth, moisture }) => moisture != null && (
              <div key={depth} className="flex items-center gap-3 py-1 text-sm tabular-nums">
                <span className="w-16 text-muted-foreground">{depth} cm</span>
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
                  <div className="h-full rounded-full bg-blue-500" style={{ width: `${moisture}%` }} />
                </div>
                <span className="w-12 text-right">{Math.round(moisture)}%</span>
              </div>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export function Nowcast({ points }: { points: WeatherNowcastPoint[] }) {
  const { units } = useUnits();
  const showVisibility = points.some(p => p.visibilityM != null);
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-sm"><CloudRain className="size-4 text-blue-500" />Next 6 hours · 15-minute intervals</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto pb-2" tabIndex={0} aria-label="15-minute nowcast">
          <table className="w-full whitespace-nowrap text-right text-xs tabular-nums">
            <thead><tr>
              <th className="sticky left-0 bg-card pr-3 text-left">Local time</th>
              {points.map(p => <th key={p.time} className="px-3 py-2">{p.time.slice(11, 16)}</th>)}
            </tr></thead>
            <tbody>
              {['Precipitation', 'Wind', ...(showVisibility ? ['Visibility'] : [])].map(label => (
                <tr key={label} className="border-t">
                  <th className="sticky left-0 bg-card pr-3 text-left font-medium text-muted-foreground">{label}</th>
                  {points.map(p => (
                    <td key={p.time} className={label === 'Precipitation' && p.precipMm > 0 ? 'bg-blue-500/10 px-3 py-2 text-blue-600 dark:text-blue-300' : 'px-3 py-2'}>
                      {label === 'Precipitation' ? formatRain(p.precipMm, units) : label === 'Wind'
                        ? formatWind(p.windSpeedKmh, units) : p.visibilityM != null ? visibility(p.visibilityM) : '—'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
