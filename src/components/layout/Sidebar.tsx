import { Link, useLocation } from 'wouter';
import { ChevronRight, LayoutDashboard, Leaf, Plus, Sun, Moon } from 'lucide-react';

import { useTheme } from '@/hooks/useTheme';
import { useFarms } from '@/hooks/useFarms';
import { useUnits } from '@/hooks/useUnits';
import { isSeedDemoFarm } from '@/data/seed';
import type { Farm } from '@/types';
import { Button } from '@/components/ui/button';
import { Logo } from './Logo';
import { FarmNav } from './FarmNav';
import { cn } from '@/lib/utils';

const PRIMARY_LINKS = [
  { href: '/', icon: LayoutDashboard, label: 'Dashboard' },
  { href: '/crops', icon: Leaf, label: 'Crop Library' },
] as const;

// Seeded showcase farms live in src/data/seed.ts (1..9 core + 101..112 showcase);
// anything else belongs to the user.
const isDemoFarm = (farm: Farm) => isSeedDemoFarm(farm.id);

export function Sidebar({ widthPx }: { widthPx?: number }) {
  const { theme, isManualOverride, toggle, resetToSystem } = useTheme();
  const { units, toggleUnits } = useUnits();
  const [location] = useLocation();
  const { data: farms = [] } = useFarms();

  const userFarms = farms.filter((farm) => !isDemoFarm(farm));
  const demoFarms = farms.filter(isDemoFarm);
  const hasUserGardens = userFarms.length > 0;

  const farmSection = (list: Farm[], heading: string, collapsible: boolean) => {
    const items = (
      <>
        {list.map((farm) => (
          <FarmNav key={farm.id} farm={farm} />
        ))}
      </>
    );
    if (!collapsible) {
      return items;
    }
    return (
      <details className="group mt-1">
        <summary className="mx-2 flex cursor-pointer list-none items-center justify-between gap-2 rounded-md px-3 py-1.5 text-xs font-semibold text-muted-foreground transition-colors hover:bg-card/70 hover:text-foreground [&::-webkit-details-marker]:hidden">
          {heading}
          <ChevronRight className="h-3 w-3 flex-shrink-0 opacity-60 transition-transform group-open:rotate-90" />
        </summary>
        {items}
      </details>
    );
  };

  return (
    <aside
      data-testid="desktop-sidebar"
      style={widthPx !== undefined ? { width: `${widthPx}px` } : undefined}
      className="hidden lg:flex w-64 flex-shrink-0 flex-col overflow-hidden border-r border-sidebar-border bg-sidebar text-sidebar-foreground"
    >
      <div className="flex min-w-0 items-center gap-3 border-b border-sidebar-border px-4 py-3.5">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-card-border bg-card shadow-xs">
          <Logo size={26} />
        </div>
        <div className="min-w-0">
          <div className="truncate text-[15px] font-bold leading-tight tracking-tight text-foreground">
            FarmFriend
          </div>
          <div className="truncate text-[11px] text-muted-foreground">
            Farm planner and simulator
          </div>
        </div>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto py-3">
        {PRIMARY_LINKS.map((link) => {
          const active = location === link.href;
          return (
            <Link
              key={link.href}
              href={link.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'relative mx-2 flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-[background-color,color,box-shadow]',
                active
                  ? 'border border-card-border bg-card font-semibold text-foreground shadow-xs before:absolute before:bottom-1.5 before:left-0 before:top-1.5 before:w-[3px] before:rounded-r-full before:bg-terracotta'
                  : 'text-muted-foreground hover:bg-card/65 hover:text-foreground',
              )}
            >
              <link.icon className={cn('h-4 w-4 flex-shrink-0', active ? 'text-teal' : 'text-muted-foreground')} />
              <span className="truncate">{link.label}</span>
            </Link>
          );
        })}

        <div className="mx-3 my-2.5 border-t border-sidebar-border" />

        <div className="flex min-w-0 items-center justify-between gap-2 px-4 py-1">
          <span className="truncate text-xs font-semibold text-muted-foreground">
            {hasUserGardens ? 'My gardens' : 'Gardens & examples'}
          </span>
          <Button
            asChild
            variant="ghost"
            size="icon"
            className="h-6 w-6 shrink-0 rounded-md hover:bg-card hover:text-primary"
          >
            <Link href="/farms/new" aria-label="Create new farm" data-testid="btn-new-farm">
              <Plus className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>

        {farms.length === 0 && (
          <div className="mx-2 rounded-lg border border-dashed border-sidebar-border bg-card/45 px-3 py-3 text-center text-xs text-muted-foreground">
            No gardens yet.
            <br />
            Click + to add one.
          </div>
        )}

        {hasUserGardens && farmSection(userFarms, 'My gardens', false)}
        {hasUserGardens && demoFarms.length > 0 && farmSection(demoFarms, 'Examples', true)}
        {!hasUserGardens && farmSection(farms, 'Gardens & examples', false)}
      </nav>

      <div className="flex items-center gap-2 border-t border-sidebar-border bg-card/40 px-4 py-2.5">
        <Button
          variant="outline"
          size="sm"
          className="h-7 px-2.5 text-xs font-semibold tabular-nums"
          onClick={toggleUnits}
          data-testid="btn-units-toggle"
          aria-label="Toggle measurement units"
          title="Toggle units (m/°C ↔ ft/°F)"
        >
          {units === 'imperial' ? 'ft · °F' : 'm · °C'}
        </Button>
        <div className="ml-auto flex items-center gap-1">
          {isManualOverride && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-[11px] text-muted-foreground hover:bg-card hover:text-foreground"
              onClick={resetToSystem}
              data-testid="btn-theme-system"
              aria-label="Auto (use system theme)"
              title="Clear manual theme override and follow system light/dark preference"
            >
              Auto
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 hover:bg-card"
            onClick={(event) => {
              if (event.shiftKey) resetToSystem();
              else toggle();
            }}
            data-testid="btn-theme-toggle"
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={
              isManualOverride
                ? 'Switch theme (or click Auto to follow system theme)'
                : 'Following system theme — click to override'
            }
          >
            {theme === 'dark' ? <Sun className="h-4 w-4 text-terracotta" /> : <Moon className="h-4 w-4" />}
          </Button>
        </div>
      </div>
    </aside>
  );
}
