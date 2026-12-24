import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Box,
  CalendarDays,
  ChartNoAxesColumn,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CloudSun,
  FlaskConical,
  Leaf,
  Map as MapIcon,
  Mountain,
  Pencil,
  Plus,
  Sprout,
  Trash2,
} from 'lucide-react';

import { apiFetch } from '@/lib/api';
import { isSeedDemoFarm } from '@/data/seed';
import { getActiveFarmPlan } from '@/lib/activePlan';
import { computeStats } from '@/lib/plan';
import { drawPlanThumbnail } from '@/lib/renderPlan';
import { useDeleteFarm, useFarms } from '@/hooks/useFarms';
import { useTheme } from '@/hooks/useTheme';
import { useUnits } from '@/hooks/useUnits';
import { formatArea, formatDim, formatMass, formatTemp } from '@/lib/units';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { BetaWelcomeCard } from '@/components/shared/BetaWelcomeCard';
import { WeatherIcon } from '@/components/weather/WeatherIcon';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import type { Alert, Crop, Farm, PlanState, PlanSurface } from '@/types';

const WEATHER_STALE_MS = 15 * 60 * 1000;

const SURFACE_LABEL: Record<PlanSurface, string> = {
  outdoor: 'Outdoor',
  greenhouse: 'Greenhouse',
  hoophouse: 'Hoophouse',
  tent: 'Grow Tent',
  indoor: 'Indoor Room',
  warehouse: 'Vertical Farm',
};

function useFarmWeather(farmId: number | undefined) {
  return useQuery({
    queryKey: ['weather', farmId],
    queryFn: () => apiFetch.getWeather(farmId!),
    enabled: !!farmId,
    staleTime: WEATHER_STALE_MS,
  });
}

function useFarmAlerts(farmId: number | undefined) {
  return useQuery<Alert[]>({
    queryKey: ['alerts', farmId],
    queryFn: () => apiFetch.listAlerts(farmId!),
    enabled: !!farmId,
    staleTime: WEATHER_STALE_MS,
  });
}

const ENCLOSED_SURFACES: ReadonlySet<PlanSurface> = new Set([
  'greenhouse',
  'hoophouse',
  'tent',
  'indoor',
  'warehouse',
]);

function WeatherPill({ farmId, surface }: { farmId: number; surface: PlanSurface }) {
  const { units } = useUnits();
  const { data } = useFarmWeather(farmId);
  if (!data) return <span className="text-xs text-muted-foreground">Loading weather…</span>;
  const c = data.current;
  if (ENCLOSED_SURFACES.has(surface)) {
    return (
      <div className="flex items-center gap-2 text-xs">
        <span className="flex items-center gap-1 font-medium tabular-nums text-foreground">
          <WeatherIcon code={c.weatherCode} className="w-3.5 h-3.5" />
          Sheltered · {formatTemp(c.tempC, units, 0)} out
        </span>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="flex items-center gap-1 font-medium tabular-nums text-foreground">
        <WeatherIcon code={c.weatherCode} className="w-3.5 h-3.5" />
        {formatTemp(c.tempC, units, 1)}
      </span>
      <span className="text-muted-foreground truncate">{c.weatherDesc}</span>
    </div>
  );
}

/** Crisp live mini-blueprint preview rendered from the farm's actual PlanState. */
function PlanThumbnail({ plan, cropById }: { plan: PlanState | null; cropById: Map<number, Crop> }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { theme } = useTheme();
  const { units } = useUnits();
  const isEmpty =
    !plan || (Object.keys(plan.planting).length === 0 && Object.keys(plan.ground).length === 0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !plan || isEmpty) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = 320;
    const h = 112;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawPlanThumbnail(ctx, plan, cropById, w, h, theme === 'dark');
  }, [plan, cropById, theme, isEmpty]);

  if (!plan || isEmpty) {
    return (
      <div className="relative flex h-28 w-full items-center justify-center rounded-lg border border-dashed border-border bg-background/75">
        <span className="px-2 text-center text-[11px] text-muted-foreground">
          Empty plot — click Design to start
        </span>
      </div>
    );
  }

  return (
    <div className="relative overflow-hidden rounded-lg border border-border/80 bg-background">
      <canvas
        ref={canvasRef}
        className="block h-28 w-full object-cover transition-transform duration-300 group-hover:scale-[1.015]"
        aria-hidden="true"
      />
      <div className="pointer-events-none absolute bottom-1.5 right-1.5 rounded-md border border-card-border/80 bg-card/90 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-muted-foreground shadow-xs backdrop-blur-sm">
        {formatDim(plan.widthM, plan.heightM, units)}
      </div>
    </div>
  );
}

function FarmCard({
  farm,
  crops,
  cropById,
  isDemo = false,
}: {
  farm: Farm;
  crops: Crop[];
  cropById: Map<number, Crop>;
  isDemo?: boolean;
}) {
  const { data: cells = [] } = useQuery({
    queryKey: ['cells', farm.id],
    queryFn: () => apiFetch.listCells(farm.id),
  });
  const { data: plan = null } = useQuery({
    queryKey: ['plan', farm.id],
    queryFn: () => getActiveFarmPlan(farm.id),
  });
  const { data: alerts = [] } = useFarmAlerts(farm.id);
  const deleteFarm = useDeleteFarm();
  const qc = useQueryClient();

  const { units } = useUnits();
  const planStats = useMemo(() => (plan ? computeStats(plan, crops) : null), [crops, plan]);
  const plannedPlants = planStats?.perCrop.reduce((sum, stat) => sum + stat.plants, 0) ?? 0;
  const legacyPlanted = cells.filter((c) => c.cropId).length;
  const plantedDisplay = planStats
    ? `≈${plannedPlants.toLocaleString()}`
    : legacyPlanted > 0
      ? String(legacyPlanted)
      : 'Empty plot';
  const plantedLabel = planStats || legacyPlanted > 0 ? 'plants' : '';
  const coverage = planStats && plan
    ? Math.min(100, Math.round((planStats.plantedAreaM2 / (plan.widthM * plan.heightM)) * 100))
    : cells.length > 0 ? Math.min(100, Math.round((legacyPlanted / cells.length) * 100)) : 0;
  const unread = alerts.filter((a) => !a.isRead).length;
  const critical = alerts.filter((a) => !a.isRead && a.severity === 'critical').length;
  const surface = plan?.surface ?? 'outdoor';
  const worldUrl = `${import.meta.env.BASE_URL}?ffview=world#/farms/${farm.id}/map`;

  return (
    <Card
      className="group flex flex-col overflow-hidden transition-[border-color,box-shadow] duration-200 hover:border-teal/45 hover:shadow-card-hover"
      data-testid={`card-farm-${farm.id}`}
    >
      <CardHeader className="px-4 pt-3.5 pb-2">
        <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1.5">
          <div className="min-w-[140px] flex-1">
            <div className="flex items-center gap-2">
              <CardTitle className="text-base truncate">{farm.name}</CardTitle>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5 truncate">
              {farm.locationLabel
                ? (farm.description ? `${farm.locationLabel} · ${farm.description}` : farm.locationLabel)
                : (farm.description ?? `${farm.lat.toFixed(4)}, ${farm.lng.toFixed(4)}`)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1 flex-shrink-0">
            {isDemo && (
              <Badge variant="outline" className="text-[10px] font-medium px-1.5 h-5 text-muted-foreground">
                Sample
              </Badge>
            )}
            <Badge
              variant={ENCLOSED_SURFACES.has(surface) ? 'secondary' : 'outline'}
              className={
                ENCLOSED_SURFACES.has(surface)
                  ? 'text-[10px] font-medium px-1.5 h-5'
                  : 'border-primary/25 bg-accent/80 text-[10px] font-medium px-1.5 h-5 text-accent-foreground'
              }
            >
              {SURFACE_LABEL[surface] ?? 'Outdoor'}
            </Badge>
            {critical > 0 && (
              <Badge variant="destructive" className="text-[10px] px-1.5 h-5 tabular-nums">
                {critical} critical
              </Badge>
            )}
            {unread > 0 && critical === 0 && (
              <Badge variant="terracotta" className="text-[10px] px-1.5 h-5 tabular-nums">
                {unread}
              </Badge>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col space-y-2.5 px-4 pb-3.5">
        <Link href={`/farms/${farm.id}/map`} className="block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <PlanThumbnail plan={plan} cropById={cropById} />
        </Link>

        <div className="flex items-center justify-between gap-2">
          <WeatherPill farmId={farm.id} surface={surface} />
          <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
            {coverage}% planted
          </span>
        </div>

        <Progress value={coverage} className="h-1.5" />

        <div className="grid grid-cols-3 gap-1.5">
          <div className="rounded-lg border border-border/55 bg-background/75 px-2 py-1.5 text-center">
            <div className="text-xs font-semibold tabular-nums">{plantedDisplay}</div>
            {plantedLabel && <div className="text-[10px] text-muted-foreground">{plantedLabel}</div>}
          </div>
          <div className="rounded-lg border border-border/55 bg-background/75 px-2 py-1.5 text-center">
            <div className="text-xs font-semibold tabular-nums">
              {planStats ? formatMass(planStats.totalYieldKg, units) : '—'}
            </div>
            <div className="text-[10px] text-muted-foreground">est. yield</div>
          </div>
          <div className="rounded-lg border border-border/55 bg-background/75 px-2 py-1.5 text-center">
            <div className="text-xs font-semibold capitalize truncate">{farm.soilType ?? 'loam'}</div>
            <div className="text-[10px] text-muted-foreground truncate">
              {plan
                ? formatArea(plan.widthM * plan.heightM, units)
                : `${farm.areHa} ha`}
            </div>
          </div>
        </div>

        <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
          <Button asChild variant="default" size="sm" className="flex-1 min-w-20 text-xs gap-1.5 h-8">
            <Link href={`/farms/${farm.id}/map`}>
              <MapIcon className="w-3.5 h-3.5" /> Design
            </Link>
          </Button>
          <Button asChild variant="secondary" size="sm" className="flex-1 min-w-20 text-xs gap-1.5 h-8">
            <a href={worldUrl}>
              <Box className="w-3.5 h-3.5" /> 3D World
            </a>
          </Button>
          <Button asChild variant="outline" size="sm" className="flex-1 min-w-20 text-xs gap-1.5 h-8">
            <Link href={`/farms/${farm.id}/simulations`}>
              <FlaskConical className="w-3.5 h-3.5 text-terracotta" /> Simulate
            </Link>
          </Button>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0"
          >
            <Link href={`/farms/${farm.id}/calendar`} aria-label={`Calendar for ${farm.name}`} title="Calendar">
              <CalendarDays className="w-3.5 h-3.5" />
            </Link>
          </Button>
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0"
          >
            <Link
              href={`/farms/${farm.id}/weather`}
              aria-label={`Weather for ${farm.name}`}
              title="Weather"
              data-testid={`btn-weather-${farm.id}`}
            >
              <CloudSun className="w-3.5 h-3.5" />
            </Link>
          </Button>
          <Button asChild variant="ghost" size="sm" className="h-8 w-8 p-0">
            <Link href={`/farms/${farm.id}/edit`} aria-label={`Edit ${farm.name}`} title="Edit farm">
              <Pencil className="w-3.5 h-3.5" />
            </Link>
          </Button>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto h-8 w-8 p-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                aria-label={`Delete ${farm.name}`}
                title="Delete farm"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete {farm.name}?</AlertDialogTitle>
                <AlertDialogDescription>
                  This removes all cells, sensors, and data. This cannot be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  onClick={async () => {
                    await deleteFarm.mutateAsync(farm.id);
                    qc.invalidateQueries({ queryKey: ['alerts'] });
                    qc.invalidateQueries({ queryKey: ['cells'] });
                    qc.invalidateQueries({ queryKey: ['plan'] });
                    toast.success('Farm deleted');
                  }}
                >
                  Delete
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </CardContent>
    </Card>
  );
}

function ActiveAlertsBanner({ farms }: { farms: Farm[] }) {
  const first = farms[0];
  const { data: alerts = [] } = useFarmAlerts(first?.id);
  const markAll = useMutation({
    mutationFn: () => apiFetch.markAllAlertsRead(first.id),
  });
  const qc = useQueryClient();
  const unread = alerts.filter((a) => !a.isRead);
  if (unread.length === 0) return null;

  return (
    <Card className="border-terracotta-border bg-terracotta-muted/50">
      <CardHeader className="px-4 py-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-xs font-semibold flex items-center gap-1.5 text-terracotta-ink">
            <AlertTriangle className="w-3.5 h-3.5 text-terracotta" />
            Active Alerts ({unread.length})
          </CardTitle>
          <Button
            variant="ghost"
            size="sm"
            className="text-xs h-6 px-2"
            onClick={async () => {
              await markAll.mutateAsync();
              qc.invalidateQueries({ queryKey: ['alerts'] });
            }}
          >
            Mark all read
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-1.5 px-4 pb-2.5 pt-0">
        {unread.slice(0, 4).map((a) => (
          <div key={a.id} className="flex items-start gap-2 text-xs leading-snug">
            {a.severity === 'critical' ? (
              <AlertTriangle className="w-3.5 h-3.5 text-destructive flex-shrink-0 mt-0.5" />
            ) : a.severity === 'warning' ? (
              <AlertTriangle className="w-3.5 h-3.5 text-terracotta flex-shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 text-primary flex-shrink-0 mt-0.5" />
            )}
            <span className="text-muted-foreground">{a.message}</span>
          </div>
        ))}
        {unread.length > 4 && (
          <p className="text-[11px] text-muted-foreground tabular-nums">+ {unread.length - 4} more alerts</p>
        )}
      </CardContent>
    </Card>
  );
}

const SHORTCUTS = (farmId: number | undefined) => [
  { icon: Leaf, label: 'Crop Library', href: '/crops', well: 'bg-accent text-primary' },
  { icon: CalendarDays, label: 'Calendar', href: `/farms/${farmId}/calendar`, well: 'bg-accent text-accent-foreground' },
  { icon: ChartNoAxesColumn, label: 'Simulations', href: `/farms/${farmId}/simulations`, well: 'bg-secondary text-teal' },
  { icon: CloudSun, label: 'Weather', href: `/farms/${farmId}/weather`, well: 'bg-terracotta-muted text-terracotta' },
];

// Seeded showcase farms ship with fixed ids 1..9 (src/data/seed.ts); anything
// else belongs to the user.
const isDemoFarm = (farm: Farm) => isSeedDemoFarm(farm.id);

export function Dashboard() {
  const { data: farms = [], isLoading } = useFarms();
  const { data: crops = [] } = useQuery<Crop[]>({
    queryKey: ['crops'],
    queryFn: () => apiFetch.listCrops(),
  });
  const [demoOpen, setDemoOpen] = useState(false);
  const cropById = useMemo(() => new Map(crops.map((c) => [c.id, c])), [crops]);
  const userFarms = useMemo(
    () =>
      farms
        .filter((f) => !isDemoFarm(f))
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
    [farms],
  );
  const demoFarms = useMemo(() => farms.filter(isDemoFarm), [farms]);
  const totalHa = useMemo(
    () => farms.reduce((sum, f) => sum + (Number.isFinite(f.areHa) ? f.areHa : 0), 0),
    [farms],
  );

  if (isLoading) {
    return (
      <div className="p-4 sm:p-6 space-y-4">
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-48" />
        ))}
      </div>
    );
  }

  const firstFarmId = userFarms[0]?.id ?? demoFarms[0]?.id;

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight">Farm Dashboard</h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5 tabular-nums">
            {farms.length === 0
              ? 'Add your first farm to get started'
              : `${userFarms.length} garden${userFarms.length !== 1 ? 's' : ''} · ${demoFarms.length} demo worlds · ${totalHa.toFixed(2)} ha total`}
          </p>
        </div>
        <Button asChild size="sm" className="gap-1.5" data-testid="btn-add-farm">
          <Link href="/farms/new">
            <Plus className="w-4 h-4" /> Add Garden
          </Link>
        </Button>
      </div>

      <BetaWelcomeCard firstFarmId={firstFarmId} />

      {farms.length > 0 && <ActiveAlertsBanner farms={farms} />}

      {farms.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="py-12 text-center space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto">
              <Sprout className="w-8 h-8 text-primary" />
            </div>
            <div>
              <h2 className="font-semibold">Start planning your farm</h2>
              <p className="text-sm text-muted-foreground mt-1 max-w-sm mx-auto">
                Map beds, paths, and crops; check weather and frost dates; and explore seasonal what-if scenarios before planting.
              </p>
            </div>
            <div className="flex gap-3 justify-center flex-wrap">
              {['Live weather', 'Plot designer', 'Interactive 3D worlds', 'Yield simulations'].map((tag) => (
                <Badge key={tag} variant="secondary" className="text-xs">
                  {tag}
                </Badge>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button asChild className="gap-2" data-testid="btn-get-started">
                <Link href="/farms/new">
                  <Mountain className="w-4 h-4" /> Start on Real Land
                </Link>
              </Button>
              <Button asChild variant="outline" className="gap-2">
                <Link href="/farms/new">
                  <Plus className="w-4 h-4" /> Climate Sandbox
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          {userFarms.length === 0 ? (
            <Card className="border-secondary-border bg-gradient-to-r from-secondary/65 via-card to-terracotta-muted/45">
              <CardContent className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
                <div className="min-w-56 max-w-xl">
                  <h2 className="text-sm font-semibold flex items-center gap-1.5 text-foreground">
                    <Mountain className="w-4 h-4 text-teal" />
                    Start on Real Land
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5 leading-snug">
                    Search your address on a satellite map, pull real 3D slopes &amp; treelines, or try a Climate Sandbox preset in one click.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button asChild size="sm" className="gap-1.5" data-testid="btn-start-real-land">
                    <Link href="/farms/new">
                      <Mountain className="w-3.5 h-3.5" /> Start on Real Land
                    </Link>
                  </Button>
                  <Button asChild size="sm" variant="outline" className="gap-1.5">
                    <Link href="/farms/new">
                      <Sprout className="w-3.5 h-3.5 text-primary" /> Climate Sandbox
                    </Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : (
            <section className="space-y-2.5">
              <h2 className="text-sm font-semibold tracking-tight text-foreground">
                Your gardens
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {userFarms.map((farm) => (
                  <FarmCard key={farm.id} farm={farm} crops={crops} cropById={cropById} />
                ))}
                <Link href="/farms/new">
                  <Card className="border-dashed cursor-pointer hover:border-teal/50 hover:bg-secondary/25 transition-colors h-full min-h-64 flex items-center justify-center">
                    <CardContent className="text-center pt-6">
                      <Plus className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
                      <p className="text-sm font-medium text-muted-foreground">Add another garden</p>
                    </CardContent>
                  </Card>
                </Link>
              </div>
            </section>
          )}

          {demoFarms.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-semibold tracking-tight text-foreground">
                  {userFarms.length === 0 ? 'Explore demo worlds' : `Demo worlds (${demoFarms.length})`}
                </h2>
                {userFarms.length > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 gap-1.5 text-xs"
                    onClick={() => setDemoOpen((open) => !open)}
                    aria-expanded={demoOpen}
                  >
                    {demoOpen ? (
                      <>
                        <ChevronUp className="w-3.5 h-3.5" /> Hide Demo Worlds
                      </>
                    ) : (
                      <>
                        <ChevronDown className="w-3.5 h-3.5" /> Show Demo Worlds
                      </>
                    )}
                  </Button>
                )}
              </div>
              {(userFarms.length === 0 || demoOpen) && (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {demoFarms.map((farm) => (
                    <FarmCard key={farm.id} farm={farm} crops={crops} cropById={cropById} isDemo />
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}

      {farms.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {SHORTCUTS(firstFarmId).map((s) => (
            <Link key={s.href} href={s.href}>
              <Card className="cursor-pointer transition-[border-color,box-shadow] duration-150 hover:border-teal/45 hover:shadow-card-hover">
                <CardContent className="py-3 flex items-center gap-3">
                  <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${s.well}`}>
                    <s.icon className="w-4 h-4" />
                  </span>
                  <span className="text-sm font-medium">{s.label}</span>
                  <ChevronRight className="w-4 h-4 text-muted-foreground ml-auto" />
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
