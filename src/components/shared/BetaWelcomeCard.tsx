import { useState } from 'react';
import { Link } from 'wouter';
import { ArrowRight, FlaskConical, HelpCircle, Layers, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { dispatchOpenBetaHelp } from '@/lib/betaDiagnostics';

const DISMISS_KEY = 'ff-beta:welcome-dismissed:v1';

function readDismissed(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

interface BetaWelcomeCardProps {
  firstFarmId?: number;
}

export function BetaWelcomeCard({ firstFarmId }: BetaWelcomeCardProps) {
  const [dismissed, setDismissed] = useState<boolean>(() => readDismissed());

  if (dismissed) return null;

  const handleDismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // Nonessential UI preference; storage failure must never block editing.
    }
  };

  const mapHref = firstFarmId !== undefined ? `/farms/${firstFarmId}/map` : '/farms/new';
  const simHref = firstFarmId !== undefined ? `/farms/${firstFarmId}/simulations` : '/farms/new';

  return (
    <Card
      className="relative overflow-hidden border-card-border bg-card before:absolute before:inset-x-0 before:top-0 before:h-[3px] before:bg-[linear-gradient(90deg,hsl(var(--teal)),hsl(var(--primary)),hsl(var(--terracotta)))]"
      data-testid="beta-welcome-card"
    >
      <CardHeader className="flex flex-row items-start justify-between gap-2 px-4 pt-3.5 pb-2 space-y-0">
        <div className="min-w-0 space-y-0.5">
          <CardTitle className="text-sm font-semibold leading-tight text-foreground">
            Welcome to the FarmFriend simulator beta
          </CardTitle>
          <p className="max-w-4xl text-xs leading-relaxed text-muted-foreground">
            FarmFriend simulates crop and management choices across 19 represented growing worlds, including species defaults and reference-only cultivars, independent and site-context scenarios, shared water/power assumptions, and multiseason/perennial runs.
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-6 w-6 shrink-0"
          onClick={handleDismiss}
          aria-label="Dismiss welcome card"
          data-testid="btn-dismiss-beta-welcome"
        >
          <X className="h-3.5 w-3.5" />
        </Button>
      </CardHeader>
      <CardContent className="space-y-3 px-4 pb-3.5 pt-0 text-xs leading-relaxed text-muted-foreground">
        <div className="grid grid-cols-1 gap-3 border-y border-border/65 py-2.5 md:grid-cols-2">
          <div className="space-y-0.5 border-l-2 border-teal/65 pl-3">
            <div className="font-semibold text-foreground">Local storage &amp; external lookups</div>
            <p className="text-[11px] leading-snug">
              Workspace data stays in this browser on this device with no account or automatic cloud sync. Download a workspace backup JSON before clearing browser data or switching profiles. Optional weather, soil, and location lookups send coordinates or search text to named public providers (see Help).
            </p>
          </div>
          <div className="space-y-0.5 border-l-2 border-terracotta/65 pl-3">
            <div className="font-semibold text-foreground">Estimates, evidence &amp; observations</div>
            <p className="text-[11px] leading-snug">
              Results are estimates, not guarantees. Reference-model agreement is not measured-trial accuracy; synthetic fixtures test software only; site observations support held-out accuracy for that site only. Observations are manual or CSV import only — no live hardware or vendor connection is promised.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <Button asChild size="sm" className="h-7 gap-1.5 px-3 text-xs">
            <Link href={mapHref}>
              <Layers className="h-3.5 w-3.5" /> 1. Open Blueprint &amp; 3D <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
          <Button asChild size="sm" variant="secondary" className="h-7 gap-1.5 px-3 text-xs">
            <Link href={simHref}>
              <FlaskConical className="h-3.5 w-3.5" /> 2. Run &amp; compare scenarios
            </Link>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 gap-1.5 px-3 text-xs"
            onClick={() => dispatchOpenBetaHelp('help')}
          >
            <HelpCircle className="h-3.5 w-3.5 text-terracotta" /> 3. Help, backup &amp; feedback
          </Button>
          <span className="text-[11px] text-muted-foreground sm:ml-auto">
            No sample IDs or developer query strings required.
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
