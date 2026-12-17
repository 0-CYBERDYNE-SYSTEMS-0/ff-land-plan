import { useMemo, useState } from 'react';
import { Map as MapIcon, Search } from 'lucide-react';

import { assetBySlug, assetLibrary } from '@/data/assets';
import { archetypes } from '@/creative/archetypes';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { ASSET_PHYSICS_ENABLED, ENV_CLIMATE_ENABLED } from '@/lib/featureFlags';
import type { AssetCategory, GardenAsset } from '@/types';
import type { PlanEditor } from './usePlanEditor';

// Recently-used ring: last 6 selections, persisted as a JSON array of slugs.
// Slugs that no longer exist in the library drop out of the ring gracefully.
const RECENT_ASSETS_KEY = 'ff-pro:recent-assets';
const RECENT_CAP = 6;

function loadRecentAssetSlugs(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_ASSETS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === 'string').slice(0, RECENT_CAP)
      : [];
  } catch {
    return [];
  }
}

const ASSET_CATEGORIES: AssetCategory[] = ['growing', 'equipment', 'infrastructure', 'life'];
const ENCLOSED_CATEGORIES: AssetCategory[] = ['equipment', 'growing', 'infrastructure', 'life'];

// Structures that only make sense outdoors. Hidden inside enclosed spaces
// unless the user opts in with "Show outdoor items".
const OUTDOOR_ONLY_SLUGS = new Set([
  'barn', 'chicken-coop', 'beehive', 'pond', 'scarecrow', 'hay-bale', 'fruit-tree',
  'picket-fence', 'fence', 'gate', 'greenhouse', 'polytunnel', 'grow-tent',
]);

const CATEGORY_LABELS: Record<AssetCategory, string> = {
  growing: 'Growing',
  equipment: 'Equipment (indoor)',
  infrastructure: 'Infrastructure',
  life: 'Life',
};

function assetEffectLine(asset: GardenAsset): string | null {
  const physics = asset.physics;
  if (!physics) return null;
  switch (physics.kind) {
    case 'light': {
      if (!ENV_CLIMATE_ENABLED) return 'Climate effect unavailable while environment climate is off';
      const photoperiodH = physics.photoperiodH ?? 18;
      const dli = physics.watts * physics.efficacyUmolJ / Math.max(0.01, physics.footprintM2)
        * photoperiodH * 3600 / 1_000_000;
      return `Asset default +${dli.toFixed(1)} DLI at ${photoperiodH} h/day · ${physics.watts} W · model estimate`;
    }
    case 'fan': return ENV_CLIMATE_ENABLED
      ? `Capacity +${physics.achBoost} ACH · mixing ${physics.mixing.toFixed(2)} · model estimate`
      : 'Climate effect unavailable while environment climate is off';
    case 'hvac': return ENV_CLIMATE_ENABLED
      ? `Capacity up to ${physics.heatingKw} kW heat / ${physics.coolingKw} kW cooling · ${physics.electricalKw} kW draw`
      : 'Climate effect unavailable while environment climate is off';
    case 'dehumidifier': return ENV_CLIMATE_ENABLED
      ? `Capacity ${physics.litresPerDay} L/day at high RH · model estimate`
      : 'Climate effect unavailable while environment climate is off';
    case 'humidifier': return ENV_CLIMATE_ENABLED
      ? `Fogger ${physics.litresPerDay} L/day up to ${physics.targetRhPct}% RH · model estimate`
      : 'Climate effect unavailable while environment climate is off';
    case 'co2': return ENV_CLIMATE_ENABLED
      ? `Capacity target ${physics.targetPpm} ppm · ${physics.kgPerDay} kg/day · model estimate`
      : 'Climate effect unavailable while environment climate is off';
    case 'rack': return `${physics.tiers} configured tiers · adjust before placement`;
    case 'soilless': return `Soilless roots · ${physics.reservoirL} L built-in capacity`;
    case 'water-store': return `${physics.litres} L storage · model estimate`;
    case 'sensor': return `Telemetry channels: ${physics.channels.join(', ')}`;
    case 'nursery': return 'Propagation support · no climate capacity assumed';
  }
}

export function AssetPalette({ editor }: { editor: PlanEditor }) {
  const { activeAssetSlug, setActiveAssetSlug, tool, setTool, rectMode, setRectMode, surface, paletteCategories } = editor;
  const [assetSearch, setAssetSearch] = useState('');
  const [showOutdoor, setShowOutdoor] = useState(false);
  const [recentSlugs, setRecentSlugs] = useState<string[]>(loadRecentAssetSlugs);
  const isEnclosed = surface !== 'outdoor';
  const isAssetTool = tool === 'asset' ||
    ((tool === 'rect' || tool === 'line' || tool === 'fill') && rectMode === 'asset');
  const categories = isEnclosed ? ENCLOSED_CATEGORIES : ASSET_CATEGORIES;

  const selectAsset = (slug: string) => {
    setActiveAssetSlug(slug);
    if (tool === 'rect' || tool === 'line' || tool === 'fill') {
      if (rectMode !== 'asset') setRectMode('asset');
    } else if (tool !== 'asset') {
      setTool('asset');
    }
    // Dedupe + most-recent-first, capped at 6, mirrored to localStorage.
    const next = [slug, ...recentSlugs.filter((value) => value !== slug)].slice(0, RECENT_CAP);
    setRecentSlugs(next);
    try {
      localStorage.setItem(RECENT_ASSETS_KEY, JSON.stringify(next));
    } catch {
      // Storage unavailable (private mode) — ring still works for the session.
    }
  };

  const query = assetSearch.trim().toLowerCase();
  const racksAvailable = editor.archetype ? archetypes[editor.archetype].tierPlanningAvailable : true;
  const activeAsset = assetBySlug(activeAssetSlug);
  const rackMax = editor.maxRackTiers;
  const hasUnstoredHydro = (editor.environment?.instances ?? []).some((instance) => {
    const physics = assetBySlug(instance.slug)?.physics;
    return physics?.kind === 'soilless' && physics.reservoirL === 0;
  }) && !(editor.environment?.instances ?? []).some((instance) => {
    const physics = assetBySlug(instance.slug)?.physics;
    return physics?.kind === 'water-store' && physics.litres > 0;
  }) && ASSET_PHYSICS_ENABLED;
  const outdoorHidden = (asset: GardenAsset) =>
    isEnclosed && !showOutdoor && OUTDOOR_ONLY_SLUGS.has(asset.slug);
  const assetAllowed = (asset: GardenAsset) =>
    (!asset.physics || ASSET_PHYSICS_ENABLED) &&
    (asset.slug !== 'plant-rack' || racksAvailable) &&
    (!paletteCategories || paletteCategories.includes(asset.category)) &&
    (!asset.surfaces || asset.surfaces.includes(surface)) &&
    !outdoorHidden(asset);
  const filteredAssets = useMemo(() => {
    // Surface-aware palette: assets tagged with `surfaces` only appear when the
    // plan canvas matches (e.g. grow lights on tent/indoor/greenhouse).
    const onSurface = assetLibrary.filter(
      (asset) => (!asset.physics || ASSET_PHYSICS_ENABLED) &&
        (asset.slug !== 'plant-rack' || racksAvailable) &&
        (!paletteCategories || paletteCategories.includes(asset.category)) &&
        (!asset.surfaces || asset.surfaces.includes(surface)) &&
        !(isEnclosed && !showOutdoor && OUTDOOR_ONLY_SLUGS.has(asset.slug)),
    );
    if (!query) return onSurface;
    return onSurface.filter((asset) =>
      asset.label.toLowerCase().includes(query) ||
      asset.slug.toLowerCase().includes(query) ||
      asset.description.toLowerCase().includes(query),
    );
  }, [isEnclosed, paletteCategories, query, racksAvailable, showOutdoor, surface]);

  const recentAssets = recentSlugs
    .map((slug) => assetBySlug(slug))
    .filter((asset): asset is GardenAsset => !!asset && assetAllowed(asset));

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm flex items-center gap-2">
          <MapIcon className="w-4 h-4" /> Assets
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {recentAssets.length > 0 && (
          <div className="space-y-1">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Recent</div>
            <div className="flex flex-wrap gap-1">
              {recentAssets.map((asset) => (
                <button
                  key={asset.slug}
                  type="button"
                  onClick={() => selectAsset(asset.slug)}
                  title={asset.description}
                  className={cn(
                    'flex min-w-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] hover:bg-muted',
                    isAssetTool && activeAssetSlug === asset.slug ? 'border-primary bg-primary/10' : 'border-border bg-muted/40',
                  )}
                >
                  <span>{asset.emoji}</span>
                  <span className="max-w-20 truncate">{asset.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="relative">
          <Search className="absolute left-2 top-2.5 w-3.5 h-3.5 text-muted-foreground" />
          <Input value={assetSearch} onChange={(e) => setAssetSearch(e.target.value)} placeholder="Search assets…" className="h-8 pl-7 text-sm" />
        </div>
        {!isEnclosed && (
          <p className="text-[10px] leading-snug text-muted-foreground">
            Animals ship with their structures — barn: cow · pig · sheep, coop: hens + rooster,
            hive: bees, pond: ducks; planted beds draw butterflies.
          </p>
        )}
        {editor.environment && !ASSET_PHYSICS_ENABLED && (
          <p role="status" className="rounded bg-muted px-2 py-1.5 text-[11px] text-muted-foreground">
            Physics-enabled equipment editing is off. Existing equipment remains visible; its simulated effects are inactive.
          </p>
        )}
        {editor.environment && ASSET_PHYSICS_ENABLED && !ENV_CLIMATE_ENABLED && (
          <p role="status" className="rounded bg-muted px-2 py-1.5 text-[11px] text-muted-foreground">
            Climate equipment can be placed, but its climate effects stay inactive while environment climate is off.
          </p>
        )}
        {editor.planningProfile?.supportedSystems.includes('racks') && !racksAvailable && (
          <p className="rounded bg-amber-500/10 px-2 py-1 text-[10px] text-amber-800 dark:text-amber-200">
            Rack and tier editing is unavailable here; place a floor bench or hydro surface instead.
          </p>
        )}
        {ASSET_PHYSICS_ENABLED && activeAsset?.physics?.kind === 'rack' && (
          <label className="flex items-center justify-between gap-3 rounded-md border border-border px-2 py-1.5 text-xs">
            <span>Rack growing tiers</span>
            <Input
              aria-label="Rack growing tiers"
              type="number"
              min={1}
              max={rackMax}
              step={1}
              value={editor.rackTierCount}
              onChange={(event) => editor.setRackTierCount(Math.min(rackMax, Math.max(1, Number(event.target.value) || 1)))}
              className="h-7 w-16 px-2 text-xs"
            />
          </label>
        )}
        {hasUnstoredHydro && (
          <p role="status" className="rounded bg-amber-500/10 px-2 py-1.5 text-[11px] text-amber-900 dark:text-amber-200">
            Hydro capacity is unspecified. Add an external water store; no reservoir capacity is assumed.
          </p>
        )}
        {categories.map((category) => {
          const entries = filteredAssets.filter((asset) => asset.category === category);
          if (entries.length === 0) return null;
          return (
            <div key={category} className="space-y-1.5">
              <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{CATEGORY_LABELS[category]}</div>
              <div className="grid grid-cols-2 gap-2">
                {entries.map((asset) => (
                  <button
                    key={asset.slug}
                    type="button"
                    onClick={() => selectAsset(asset.slug)}
                    className={cn(
                      'flex min-w-0 items-center gap-2 rounded-md border px-2 py-1.5 text-left text-xs hover:bg-muted',
                      isAssetTool && activeAssetSlug === asset.slug ? 'border-primary bg-primary/10' : 'border-border',
                    )}
                    title={asset.description}
                  >
                    <span className="h-4 w-4 rounded-sm" style={{ background: asset.colorHex }} />
                    <span className="min-w-0">
                      <span className="block truncate">{asset.emoji} {asset.label}</span>
                      {ASSET_PHYSICS_ENABLED && assetEffectLine(asset) && (
                        <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">{assetEffectLine(asset)}</span>
                      )}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          );
        })}
        {filteredAssets.length === 0 && (
          <p className="text-xs text-muted-foreground">No assets match “{assetSearch}”.</p>
        )}
        {isEnclosed && (
          <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
            <input
              type="checkbox"
              checked={showOutdoor}
              onChange={(event) => setShowOutdoor(event.target.checked)}
            />
            Show outdoor items
          </label>
        )}
      </CardContent>
    </Card>
  );
}
