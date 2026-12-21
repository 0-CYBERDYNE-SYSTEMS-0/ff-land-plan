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
    <Card className="border-primary/35 bg-card" data-testid="beta-welcome-card">
      <CardHeader className="flex flex-row items-start justify-between gap-2 px-3.5 pt-2.5 pb-1.5 space-y-0">
        <div className="min-w-0 space-y-0.5">
          <CardTitle className="text-sm font-semibold leading-tight">Welcome to the FarmFriend simulator beta</CardTitle>
          <p className="text-[11px] text-muted-foreground leading-snug max-w-4xl">
            FarmFriend simulates crop and management choices across nine represented growing worlds, including species defaults and reference-only cultivars, independent and site-context scenarios, shared water/power assumptions, and multiseason/perennial runs.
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
      <CardContent className="space-y-2 px-3.5 pb-2.5 pt-0 text-[11px] text-muted-foreground leading-snug">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          <div className="rounded-md border border-border/80 bg-muted/30 px-2.5 py-2 space-y-0.5">
            <div className="font-semibold text-foreground">Local storage &amp; external lookups</div>
            <p>
              Workspace data stays in this browser on this device with no account or automatic cloud sync. Download a workspace backup JSON before clearing browser data or switching profiles. Optional weather, soil, and location lookups send coordinates or search text to named public providers (see Help).
            </p>
          </div>
          <div className="rounded-md border border-border/80 bg-muted/30 px-2.5 py-2 space-y-0.5">
            <div className="font-semibold text-foreground">Estimates, evidence &amp; observations</div>
            <p>
              Results are estimates, not guarantees. Reference-model agreement is not measured-trial accuracy; synthetic fixtures test software only; site observations support held-out accuracy for that site only. Observations are manual or CSV import only — no live hardware or vendor connection is promised.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <Button asChild size="sm" className="h-7 gap-1 px-2.5 text-[11px]">
            <Link href={mapHref}>
              <Layers className="h-3 w-3" /> 1. Open Blueprint &amp; 3D <ArrowRight className="h-3 w-3" />
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline" className="h-7 gap-1 px-2.5 text-[11px]">
            <Link href={simHref}>
              <FlaskConical className="h-3 w-3" /> 2. Run &amp; compare scenarios
            </Link>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 gap-1 px-2.5 text-[11px]"
            onClick={() => dispatchOpenBetaHelp('help')}
          >
            <HelpCircle className="h-3 w-3" /> 3. Help, backup &amp; feedback
          </Button>
          <span className="text-[10px] text-muted-foreground sm:ml-auto">
            No sample IDs or developer query strings required.
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
