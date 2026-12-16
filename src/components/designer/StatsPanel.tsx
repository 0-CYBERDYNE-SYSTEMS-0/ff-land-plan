import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useUnits } from '@/hooks/useUnits';
import { formatArea, formatMass, formatVolume } from '@/lib/units';
import type { PlanEditor } from './usePlanEditor';

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md bg-muted px-2 py-1.5">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="font-semibold">{value}</div>
    </div>
  );
}

export function StatsPanel({ editor }: { editor: PlanEditor }) {
  const { stats } = editor;
  const { units } = useUnits();
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">Plan Stats</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {stats && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Metric label="Planted" value={formatArea(stats.plantedAreaM2, units)} />
              <Metric label="Beds" value={formatArea(stats.bedAreaM2, units)} />
              <Metric label="Paths/infra" value={formatArea(stats.infrastructureAreaM2, units)} />
              <Metric label="Yield" value={formatMass(stats.totalYieldKg, units)} />
              <Metric label="Water" value={`${formatVolume(stats.totalWaterLDay, units)}/day`} />
              <Metric label="Families" value={String(stats.families.length)} />
            </div>
            <div className="space-y-2">
              {stats.perCrop.map((stat) => (
                <div key={stat.crop.id} className="rounded-md border border-border p-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 font-medium">
                      <span className="mr-1">{stat.crop.emoji}</span>{stat.crop.name}
                    </div>
                    <Badge variant="secondary">
                      {stat.plants === 0 ? '< 1 plant' : `≈${stat.plants} ${stat.plants === 1 ? 'plant' : 'plants'}`}
                    </Badge>
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {stat.plants === 0
                      ? `${formatArea(stat.areaM2, units)} painted · Paint a slightly larger area for 1 full plant`
                      : `${formatArea(stat.areaM2, units)} · ${formatMass(stat.yieldKg, units)} yield · ${formatVolume(stat.waterLDay, units)}/day`}
                  </div>
                </div>
              ))}
              {stats.perCrop.length === 0 && <p className="text-xs text-muted-foreground">No crops painted yet.</p>}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
