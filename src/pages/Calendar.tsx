import { Link } from 'wouter';
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, CalendarDays, Leaf, Snowflake, Sprout } from 'lucide-react';

import { apiFetch } from '@/lib/api';
import { getActiveFarmPlan } from '@/lib/activePlan';
import {
  actionsThisWeek,
  buildPlantingCalendar,
  calendarPercent,
  frostDoy,
  monthDayLabel,
  type CalendarAction,
} from '@/lib/calendar';
import { isValidMonthDay } from '@/lib/frost';
import { createDefaultPlan } from '@/lib/plan';
import { useFarm } from '@/hooks/useFarms';
import { useNavigation } from '@/hooks/useNavigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import type { Crop } from '@/types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const ACTION_TONE: Record<CalendarAction['type'], string> = {
  sow_indoor: 'bg-teal',
  transplant: 'bg-jade ring-1 ring-inset ring-foreground/35',
  direct_sow: 'bg-primary',
  harvest: 'bg-terracotta',
};

const ACTION_BADGE: Record<CalendarAction['type'], 'default' | 'secondary' | 'terracotta' | 'outline'> = {
  sow_indoor: 'secondary',
  transplant: 'default',
  direct_sow: 'default',
  harvest: 'terracotta',
};

const LEGEND: { type: CalendarAction['type']; label: string }[] = [
  { type: 'sow_indoor', label: 'Sow indoors' },
  { type: 'direct_sow', label: 'Direct sow' },
  { type: 'transplant', label: 'Transplant' },
  { type: 'harvest', label: 'Harvest' },
];

function humanFrostDate(monthDay: string): string {
  if (!isValidMonthDay(monthDay)) return monthDay;
  const [month, day] = monthDay.split('-').map(Number);
  // A fixed leap year keeps MM-DD formatting stable without inventing a season.
  return new Date(2000, month - 1, day).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function Calendar({ farmId }: { farmId: number }) {
  const navigate = useNavigation();
  const { data: farm, isLoading: farmLoading } = useFarm(farmId);
  const { data: plan, isLoading: planLoading } = useQuery({
    queryKey: ['plan', farmId],
    queryFn: () => getActiveFarmPlan(farmId),
  });
  const { data: crops = [], isLoading: cropsLoading } = useQuery<Crop[]>({
    queryKey: ['crops'],
    queryFn: () => apiFetch.listCrops(),
  });

  const effectivePlan = useMemo(() => farm ? plan ?? createDefaultPlan(farm.id) : null, [farm, plan]);
  const actions = useMemo(() => {
    if (!farm || !effectivePlan) return [];
    return buildPlantingCalendar(farm, effectivePlan, crops);
  }, [crops, effectivePlan, farm]);
  const weekActions = useMemo(() => actionsThisWeek(actions), [actions]);
  const frost = farm ? frostDoy(farm) : { last: null, first: null };
  const todayPercent = calendarPercent(new Date().getMonth() * 30.42 + new Date().getDate());

  // One track per crop: pack overlapping lifecycle windows into lanes so no
  // window hides another on the same row.
  const cropTracks = useMemo(() => {
    const byCrop = new Map<number, CalendarAction[]>();
    for (const action of actions) {
      const list = byCrop.get(action.crop.id) ?? [];
      list.push(action);
      byCrop.set(action.crop.id, list);
    }
    return [...byCrop.values()]
      .map((list) => {
        const sorted = [...list].sort((a, b) => a.startDoy - b.startDoy);
        const lanes: CalendarAction[][] = [];
        for (const action of sorted) {
          const lane = lanes.findIndex((items) =>
            items.every((item) => action.startDoy > item.endDoy || action.endDoy < item.startDoy),
          );
          if (lane === -1) lanes.push([action]);
          else lanes[lane].push(action);
        }
        return { crop: list[0].crop, lanes, firstDoy: sorted[0].startDoy };
      })
      .sort((a, b) => a.firstDoy - b.firstDoy);
  }, [actions]);

  if (farmLoading || planLoading || cropsLoading) {
    return <div className="p-6"><Skeleton className="h-[70vh] w-full" /></div>;
  }
  if (!farm || !effectivePlan) return <div className="p-6">Farm not found.</div>;

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="icon" aria-label="Back to dashboard" onClick={() => navigate('/')}>
          <ArrowLeft className="w-4 h-4" />
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold flex items-center gap-2">
            <CalendarDays className="w-5 h-5 text-primary" /> Planting Calendar
          </h1>
          <p className="text-sm text-muted-foreground truncate">
            {farm.name} · {actions.length > 0 ? `${actions.length} seasonal windows` : 'No planned crops yet'}
          </p>
        </div>
        {farm.lastFrost && farm.firstFrost ? (
          <Link
            href={`/farms/${farm.id}/edit`}
            title="Edit frost dates"
            className="rounded-md focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
          >
            <Badge variant="secondary" className="gap-1 cursor-pointer hover:bg-secondary/70">
              <Snowflake className="w-3 h-3" />
              {humanFrostDate(farm.lastFrost)} → {humanFrostDate(farm.firstFrost)}
            </Badge>
          </Link>
        ) : (
          <Badge variant="secondary" className="gap-1">
            <Snowflake className="w-3 h-3" />
            Frost-free
          </Badge>
        )}
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm flex items-center gap-2">
            <Sprout className="w-4 h-4" /> This week
          </CardTitle>
        </CardHeader>
        <CardContent>
          {weekActions.length > 0 ? (
            <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
              {weekActions.map((action) => (
                <ActionCard key={`${action.crop.id}-${action.type}-${action.start.toISOString()}`} action={action} />
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No sow, transplant, or harvest windows are active this week.</p>
          )}
        </CardContent>
      </Card>

      {actions.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="py-16 text-center space-y-3">
            <Leaf className="w-8 h-8 text-muted-foreground mx-auto" />
            <div>
              <h2 className="font-semibold">Design a plot to build a calendar</h2>
              <p className="text-sm text-muted-foreground mt-1">
                The calendar is generated from crops painted in the Plot Designer.
              </p>
            </div>
            <Link href={`/farms/${farm.id}/map`}>
              <Button size="sm">Open Plot Designer</Button>
            </Link>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <CardTitle className="text-sm">Year timeline</CardTitle>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                {LEGEND.map((item) => (
                  <span key={item.type} className="flex items-center gap-1.5">
                    <span className={`h-2.5 w-2.5 rounded-sm ${ACTION_TONE[item.type]}`} />
                    {item.label}
                  </span>
                ))}
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-2 overflow-x-auto">
            <p className="text-[11px] text-muted-foreground sm:hidden">Scroll timeline →</p>
            <div className="min-w-[880px] space-y-0.5">
              <div className="relative ml-48 h-11 border-b border-border">
                <div className="grid grid-cols-12 text-xs text-muted-foreground">
                  {MONTHS.map((month) => (
                    <div key={month} className="border-l border-border/60 pl-1 first:border-l-0">{month}</div>
                  ))}
                </div>
                <Marker left={todayPercent} label="Today" tone="bg-terracotta" />
                {frost.last && <Marker left={calendarPercent(frost.last)} label="Last frost" tone="bg-teal" />}
                {frost.first && <Marker left={calendarPercent(frost.first)} label="First frost" tone="bg-teal" />}
              </div>
              {cropTracks.map(({ crop, lanes }) => (
                <div key={crop.id} className="grid grid-cols-[12rem_1fr] items-center gap-2 rounded-sm py-0.5 even:bg-muted/30">
                  <div className="min-w-0 text-sm">
                    <div className="truncate font-medium">
                      <span className="mr-1">{crop.emoji}</span>{crop.name}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      {lanes.flat().map((action) => action.label).join(' · ')}
                    </div>
                  </div>
                  <div
                    className="relative rounded bg-muted"
                    style={{ height: `${Math.max(24, lanes.length * 14 + 6)}px` }}
                  >
                    <div className="pointer-events-none absolute inset-0 grid grid-cols-12" aria-hidden="true">
                      {MONTHS.map((month) => (
                        <div key={month} className="border-l border-border/35 first:border-l-0" />
                      ))}
                    </div>
                    {lanes.map((laneActions, laneIndex) =>
                      laneActions.map((action) => {
                        const left = calendarPercent(action.startDoy);
                        const width = Math.max(1.5, calendarPercent(action.endDoy) - left);
                        return (
                          <div
                            key={`${action.type}-${action.start.toISOString()}`}
                            className={`absolute rounded ${ACTION_TONE[action.type]}`}
                            style={{ left: `${left}%`, width: `${width}%`, top: 3 + laneIndex * 14, height: 9 }}
                            title={`${action.label}: ${monthDayLabel(action.start)} - ${monthDayLabel(action.end)}`}
                          />
                        );
                      }),
                    )}
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function ActionCard({ action }: { action: CalendarAction }) {
  return (
    <div className="rounded-md border border-border p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-medium truncate">
            <span className="mr-1">{action.crop.emoji}</span>{action.crop.name}
          </div>
          <div className="text-xs text-muted-foreground">
            {monthDayLabel(action.start)} - {monthDayLabel(action.end)}
          </div>
        </div>
        <Badge variant={ACTION_BADGE[action.type]}>{action.label}</Badge>
      </div>
      {action.frostRisk && (
        <div className="mt-2 text-xs text-amber-700 dark:text-amber-300">
          Frost risk this week; protect tender starts.
        </div>
      )}
    </div>
  );
}

function Marker({ left, label, tone }: { left: number; label: string; tone: string }) {
  return (
    <div className="absolute top-0 bottom-0" style={{ left: `${left}%` }}>
      <div className={`h-full w-px ${tone}`} />
      <div className="absolute bottom-0.5 left-0 -translate-x-1/2 whitespace-nowrap rounded bg-card px-0.5 text-[10px] text-muted-foreground">
        {label}
      </div>
    </div>
  );
}
