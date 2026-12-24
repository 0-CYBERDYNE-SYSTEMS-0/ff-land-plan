import { Link, useLocation } from 'wouter';
import { CalendarDays, ChevronRight, CloudSun, FlaskConical, Map, Activity } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Farm } from '@/types';

const farmLinks = (farmId: number) => [
  { href: `/farms/${farmId}/map`, icon: Map, label: 'Design & 3D' },
  { href: `/farms/${farmId}/calendar`, icon: CalendarDays, label: 'Calendar' },
  { href: `/farms/${farmId}/weather`, icon: CloudSun, label: 'Weather' },
  { href: `/farms/${farmId}/simulations`, icon: FlaskConical, label: 'Simulations' },
  // Muted so regular home gardeners aren't drawn into the IoT/LoRa/NDVI
  // screens before they add sensors (still fully reachable).
  { href: `/farms/${farmId}/monitoring`, icon: Activity, label: 'Sensors (Optional)', muted: true },
];

export function FarmNav({ farm }: { farm: Farm }) {
  const [location] = useLocation();
  const links = farmLinks(farm.id);
  const farmActive = links.some((link) => link.href === location);

  return (
    <details className="group mt-1" open={farmActive}>
      <summary
        className={cn(
          'mx-2 flex cursor-pointer list-none items-center justify-between gap-2 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-card/70 hover:text-foreground [&::-webkit-details-marker]:hidden',
          farmActive ? 'text-foreground' : 'text-muted-foreground',
        )}
      >
        <span className="truncate">{farm.name}</span>
        <ChevronRight className="h-3 w-3 flex-shrink-0 opacity-60 transition-transform group-open:rotate-90" />
      </summary>
      <div className="mt-0.5 space-y-0.5">
        {links.map((link) => {
          const active = location === link.href;
          const muted = 'muted' in link && link.muted && !active;
          return (
            <Link
              key={link.href}
              href={link.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'relative mx-2 flex items-center gap-2.5 rounded-lg py-1.5 pl-4 pr-3 text-sm transition-[background-color,color,box-shadow]',
                active
                  ? 'border border-card-border bg-card font-semibold text-foreground shadow-xs before:absolute before:bottom-1.5 before:left-0 before:top-1.5 before:w-[3px] before:rounded-r-full before:bg-terracotta'
                  : 'text-muted-foreground hover:bg-card/65 hover:text-foreground',
                muted && 'text-xs opacity-65',
              )}
            >
              <link.icon className={cn('h-3.5 w-3.5 flex-shrink-0', active ? 'text-primary' : 'text-muted-foreground')} />
              <span className="truncate">{link.label}</span>
              {active && <ChevronRight className="ml-auto h-3 w-3 text-terracotta opacity-80" />}
            </Link>
          );
        })}
      </div>
    </details>
  );
}
