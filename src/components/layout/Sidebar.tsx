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
  const { theme, toggle } = useTheme();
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
      // The primary section's heading already renders in the top bar beside
      // the + button — just render the farms.
      return items;
    }
    return (
      <details className="group mt-1">
        <summary className="mx-2 px-3 py-1.5 flex items-center justify-between gap-2 rounded-md text-xs font-semibold text-muted-foreground uppercase tracking-wider cursor-pointer hover:bg-muted list-none [&::-webkit-details-marker]:hidden">
          {heading}
          <ChevronRight className="w-3 h-3 flex-shrink-0 opacity-60 transition-transform group-open:rotate-90" />
        </summary>
        {items}
      </details>
    );
  };

  return (
    <aside
      data-testid="desktop-sidebar"
      style={widthPx !== undefined ? { width: `${widthPx}px` } : undefined}
      className="hidden lg:flex flex-col w-64 border-r border-border bg-card flex-shrink-0 overflow-hidden"
    >
      <div className="flex items-center gap-3 px-4 py-4 border-b border-border min-w-0">
        <div className="text-primary shrink-0">
          <Logo size={36} />
        </div>
        <div className="min-w-0">
          <div className="font-bold text-sm leading-tight truncate">FarmFriend</div>
          <div className="text-xs text-muted-foreground truncate">Farm planner and simulator</div>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto py-3 space-y-0.5">
        {PRIMARY_LINKS.map((link) => {
          const active = location === link.href;
          return (
            <Link
              key={link.href}
              href={link.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex items-center gap-2.5 mx-2 px-3 py-2 rounded-md text-sm transition-colors',
                active
                  ? 'bg-primary/15 text-primary font-medium'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              <link.icon className="w-4 h-4 flex-shrink-0" />
              <span className="truncate">{link.label}</span>
            </Link>
          );
        })}

        <div className="mx-2 my-2 border-t border-border" />

        <div className="px-3 py-1.5 flex items-center justify-between gap-2 min-w-0">
          <span className="truncate text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            {hasUserGardens ? 'My Gardens' : 'Gardens & Examples'}
          </span>
          <Button asChild variant="ghost" size="icon" className="h-6 w-6 shrink-0">
            <Link href="/farms/new" aria-label="Create new farm" data-testid="btn-new-farm">
              <Plus className="w-3.5 h-3.5" />
            </Link>
          </Button>
        </div>

        {farms.length === 0 && (
          <div className="mx-2 px-3 py-3 rounded-md border border-dashed border-border text-xs text-muted-foreground text-center">
            No gardens yet.
            <br />
            Click + to add one.
          </div>
        )}

        {hasUserGardens && farmSection(userFarms, 'My Gardens', false)}
        {hasUserGardens && demoFarms.length > 0 && farmSection(demoFarms, 'Examples', true)}
        {!hasUserGardens && farmSection(farms, 'Gardens & Examples', false)}
      </nav>

      <div className="border-t border-border px-4 py-3 flex items-center gap-2">
        <Button
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs"
          onClick={toggleUnits}
          data-testid="btn-units-toggle"
          aria-label="Toggle measurement units"
          title="Toggle units (m/°C ↔ ft/°F)"
        >
          {units === 'imperial' ? 'ft · °F' : 'm · °C'}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 ml-auto"
          onClick={toggle}
          data-testid="btn-theme-toggle"
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </Button>
      </div>
    </aside>
  );
}
