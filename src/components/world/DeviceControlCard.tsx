import { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Cpu,
  Download,
  Droplets,
  Gauge,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Thermometer,
  Upload,
} from 'lucide-react';

import { checkAquaponicSalinityCompatibility } from '@/data/aquacultureSpecies';
import { assetBySlug } from '@/data/assets';
import {
  hardwareVariantById,
  hardwareVariantsForSlug,
} from '@/data/hardwareCatalog';
import {
  buildAiHardwareResearchPrompt,
  exportHardwareConfigJson,
  validateHardwareConfigPayload,
} from '@/lib/hardwareConfig';
import {
  computeLeafVpdKPa,
  defaultDeviceConfigForSlug,
  estimateLedPpfdAndDli,
} from '@/lib/worldInspection';
import type {
  Environment,
  EnvironmentAssetInstance,
  EquipmentInstanceConfig,
  ExhaustRouting,
} from '@/types';

export interface DeviceControlCardProps {
  instance: EnvironmentAssetInstance;
  environment: Environment | null;
  onUpdateConfig: (instanceId: string, patch: Partial<EquipmentInstanceConfig>) => void;
  onUpdateEnvironmentSetpoints: (patch: NonNullable<Environment['setpoints']>) => void;
}

const CLIMATE_DEVICE_SLUGS = new Set([
  'hvac-unit',
  'heater-unit',
  'dehumidifier',
  'humidifier',
  'exhaust-fan',
  'clip-fan',
  'co2-tank',
  'sensor-node',
]);

const EXHAUST_ROUTING_SLUGS = new Set(['exhaust-fan', 'clip-fan', 'hvac-unit']);
const HYDRO_DEVICE_SLUGS = new Set([
  'nutrient-reservoir',
  'fish-tank',
  'shrimp-raceway',
  'drum-filter',
  'air-blower',
  'paddlewheel-aerator',
]);
const PHOTOPERIOD_PRESETS: ReadonlyArray<{ label: string; hours: number }> = [
  { label: '24/0', hours: 24 },
  { label: '18/6', hours: 18 },
  { label: '12/12', hours: 12 },
];

type SpecFieldKey =
  | 'watts'
  | 'ppfUmolS'
  | 'efficacyUmolJ'
  | 'cfm'
  | 'litresPerDay'
  | 'heatingKw'
  | 'coolingKw'
  | 'reservoirL';

const SPEC_FIELD_META: Readonly<Record<SpecFieldKey, { label: string; step: string }>> = {
  watts: { label: 'Watts (W)', step: '5' },
  ppfUmolS: { label: 'PPF (µmol/s)', step: '10' },
  efficacyUmolJ: { label: 'Efficacy (µmol/J)', step: '0.1' },
  cfm: { label: 'Airflow (CFM)', step: '10' },
  litresPerDay: { label: 'Capacity (L/day)', step: '1' },
  heatingKw: { label: 'Heating (kW)', step: '0.1' },
  coolingKw: { label: 'Cooling (kW)', step: '0.1' },
  reservoirL: { label: 'Tank Volume (L)', step: '10' },
};

const SPEC_FIELDS_BY_SLUG: Readonly<Record<string, readonly SpecFieldKey[]>> = {
  'grow-light': ['watts', 'ppfUmolS', 'efficacyUmolJ'],
  'exhaust-fan': ['watts', 'cfm'],
  'clip-fan': ['watts', 'cfm'],
  humidifier: ['watts', 'litresPerDay'],
  dehumidifier: ['watts', 'litresPerDay'],
  'hvac-unit': ['watts', 'coolingKw', 'heatingKw'],
  'heater-unit': ['watts', 'heatingKw'],
  'co2-tank': ['watts', 'heatingKw'],
  'nutrient-reservoir': ['watts', 'reservoirL'],
  'fish-tank': ['watts', 'reservoirL'],
  'shrimp-raceway': ['watts', 'reservoirL'],
  'drum-filter': ['watts'],
  'air-blower': ['watts', 'cfm'],
  'paddlewheel-aerator': ['watts'],
};

const SELECT_CLS =
  'h-7 w-full rounded-md border border-border/80 bg-background px-2 text-xs text-foreground focus:border-primary focus:outline-none';
const INPUT_CLS =
  'h-7 w-full rounded-md border border-border/80 bg-background px-2 text-xs tabular-nums text-foreground focus:border-primary focus:outline-none';
const LABEL_CLS = 'text-[10px] font-medium uppercase tracking-wide text-muted-foreground';

function parseOptionalNumber(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : undefined;
}

function vpdToneClass(vpdKPa: number): string {
  if (vpdKPa < 0.4) return 'border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300';
  if (vpdKPa <= 1.6) return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300';
  return 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300';
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback preview handles clipboard-restricted browsers cleanly.
  }
  return false;
}

export function DeviceControlCard({
  instance,
  environment,
  onUpdateConfig,
  onUpdateEnvironmentSetpoints,
}: DeviceControlCardProps) {
  const [specsOpen, setSpecsOpen] = useState(false);
  const [customModelHint, setCustomModelHint] = useState('');
  const [jsonPreview, setJsonPreview] = useState<{ label: string; text: string } | null>(null);
  const [copyNotice, setCopyNotice] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importErrors, setImportErrors] = useState<string[]>([]);

  const slug = instance.slug;
  const variants = hardwareVariantsForSlug(slug);
  const selectedVariant = hardwareVariantById(instance.config?.variantId) ?? variants[0];
  const mergedConfig: EquipmentInstanceConfig = {
    ...defaultDeviceConfigForSlug(slug, environment?.setpoints),
    ...(selectedVariant?.defaultConfig ?? {}),
    ...(instance.config ?? {}),
  };

  const isLightDevice = slug === 'grow-light';
  const isClimateDevice = CLIMATE_DEVICE_SLUGS.has(slug);
  const isHydroDevice = HYDRO_DEVICE_SLUGS.has(slug);
  const hasExhaustRouting = EXHAUST_ROUTING_SLUGS.has(slug);
  const specFields = SPEC_FIELDS_BY_SLUG[slug] ?? [];

  const lightPhysics = isLightDevice ? assetBySlug(slug)?.physics : undefined;
  const ledFootprintM2 =
    selectedVariant?.footprintM2 ??
    (lightPhysics?.kind === 'light'
      ? lightPhysics.footprintM2
      : Math.max(0.25, instance.widthM * instance.depthM));
  const ledMetrics = isLightDevice
    ? estimateLedPpfdAndDli(
        mergedConfig.watts ?? 0,
        mergedConfig.efficacyUmolJ ?? 0,
        ledFootprintM2,
        mergedConfig.dimmerPct ?? 100,
        mergedConfig.photoperiodH ?? 18,
      )
    : null;

  const dayTempC = mergedConfig.dayTempC ?? environment?.setpoints?.coolC ?? 24;
  const nightTempC = mergedConfig.nightTempC ?? environment?.setpoints?.heatC ?? 20;
  const targetRhPct = mergedConfig.targetRhPct ?? environment?.setpoints?.rhMaxPct ?? 60;
  const leafTempOffsetC = mergedConfig.leafTempOffsetC ?? -1.5;
  const canopyVpdKPa = isClimateDevice
    ? computeLeafVpdKPa(dayTempC, targetRhPct, leafTempOffsetC)
    : 0;

  const syncRoomSetpoints = () => {
    const patch: NonNullable<Environment['setpoints']> = {
      coolC: mergedConfig.dayTempC ?? dayTempC,
      heatC: mergedConfig.nightTempC ?? nightTempC,
      rhMaxPct: mergedConfig.targetRhPct ?? targetRhPct,
    };
    if (slug === 'co2-tank' && environment?.setpoints?.co2Ppm !== undefined) {
      patch.co2Ppm = environment.setpoints.co2Ppm;
    }
    onUpdateEnvironmentSetpoints(patch);
  };

  const handleCopyPrompt = async () => {
    const prompt = buildAiHardwareResearchPrompt(slug, mergedConfig, customModelHint);
    const copied = await copyText(prompt);
    setCopyNotice(copied ? 'Prompt copied' : 'Prompt ready below');
    setJsonPreview({ label: 'AI Research Prompt', text: prompt });
  };

  const handleExportJson = async () => {
    const json = exportHardwareConfigJson({ slug, config: mergedConfig });
    const copied = await copyText(json);
    setCopyNotice(copied ? 'JSON copied' : 'JSON ready below');
    setJsonPreview({ label: 'Exported Hardware JSON', text: json });
  };

  const handleApplyImport = () => {
    const result = validateHardwareConfigPayload(importText, slug);
    if (!result.ok) {
      setImportErrors(result.errors);
      return;
    }
    const variantDefaults = result.config.variantId
      ? hardwareVariantById(result.config.variantId)?.defaultConfig ?? {}
      : {};
    onUpdateConfig(instance.id, { ...variantDefaults, ...result.config });
    setImportErrors([]);
    setCopyNotice('Config imported');
    setImportOpen(false);
    setImportText('');
  };

  return (
    <section className="flex flex-col gap-2.5 rounded-lg border border-border/70 bg-muted/25 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
          {isLightDevice ? (
            <Sun className="h-3.5 w-3.5 text-amber-500" />
          ) : isHydroDevice ? (
            <Droplets className="h-3.5 w-3.5 text-cyan-500" />
          ) : isClimateDevice ? (
            <Thermometer className="h-3.5 w-3.5 text-rose-500" />
          ) : (
            <Cpu className="h-3.5 w-3.5 text-primary" />
          )}
          <span>Hardware Control Faceplate</span>
        </div>
        <span className="rounded bg-background/80 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
          {slug}
        </span>
      </div>

      {variants.length > 0 && (
        <div className="flex flex-col gap-1">
          <label htmlFor="inspector-variant" className={LABEL_CLS}>Variant Archetype</label>
          <select
            id="inspector-variant"
            className={SELECT_CLS}
            value={mergedConfig.variantId ?? selectedVariant?.id ?? ''}
            onChange={(e) => {
              const nextVariant = hardwareVariantById(e.target.value);
              if (!nextVariant) return;
              onUpdateConfig(instance.id, { ...nextVariant.defaultConfig, specSource: 'default' });
            }}
          >
            {variants.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>
          {selectedVariant && (
            <p className="text-[10px] leading-snug text-muted-foreground">{selectedVariant.summary}</p>
          )}
        </div>
      )}

      {isLightDevice && ledMetrics && (
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <label htmlFor="inspector-led-dimmer" className={LABEL_CLS}>LED Dimmer</label>
              <span className="font-mono text-[11px] font-semibold tabular-nums text-foreground">
                {Math.round(mergedConfig.dimmerPct ?? 100)}%
              </span>
            </div>
            <input
              id="inspector-led-dimmer"
              type="range"
              min={0}
              max={100}
              step={1}
              value={mergedConfig.dimmerPct ?? 100}
              onChange={(e) => onUpdateConfig(instance.id, { dimmerPct: Number(e.target.value) })}
              className="h-1.5 w-full cursor-pointer accent-amber-500"
            />
          </div>

          <div className="flex flex-col gap-1">
            <span className={LABEL_CLS}>Photoperiod</span>
            <div className="grid grid-cols-3 gap-1">
              {PHOTOPERIOD_PRESETS.map((preset) => {
                const active = (mergedConfig.photoperiodH ?? 18) === preset.hours;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => onUpdateConfig(instance.id, { photoperiodH: preset.hours })}
                    className={`h-7 rounded-md border text-[11px] font-semibold tabular-nums transition-colors ${
                      active
                        ? 'border-amber-500/70 bg-amber-500/20 text-amber-800 dark:text-amber-200'
                        : 'border-border/70 bg-background text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="inspector-auto-flip" className={LABEL_CLS}>Auto-Flip Date</label>
            <input
              id="inspector-auto-flip"
              type="date"
              className={INPUT_CLS}
              value={mergedConfig.autoFlipDate ?? ''}
              onChange={(e) =>
                onUpdateConfig(instance.id, { autoFlipDate: e.target.value || undefined })
              }
            />
          </div>

          <div className="grid grid-cols-2 gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 p-2">
            <div>
              <div className="text-[10px] text-amber-800/80 dark:text-amber-200/80">PPFD</div>
              <div className="text-xs font-semibold tabular-nums text-foreground">
                {ledMetrics.ppfdUmol}{' '}
                <span className="text-[10px] font-normal text-muted-foreground">µmol/m²/s</span>
              </div>
            </div>
            <div>
              <div className="text-[10px] text-amber-800/80 dark:text-amber-200/80">DLI</div>
              <div className="text-xs font-semibold tabular-nums text-foreground">
                {ledMetrics.dliMol}{' '}
                <span className="text-[10px] font-normal text-muted-foreground">mol/m²/d</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {isClimateDevice && (
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between rounded-md border px-2 py-1.5 text-[11px] font-semibold">
            <span className="flex items-center gap-1 text-muted-foreground">
              <Gauge className="h-3.5 w-3.5" />
              Canopy VPD
            </span>
            <span className={`rounded border px-1.5 py-0.5 tabular-nums ${vpdToneClass(canopyVpdKPa)}`}>
              {canopyVpdKPa.toFixed(2)} kPa
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <label htmlFor="inspector-day-temp" className={LABEL_CLS}>Day Temp (°C)</label>
              <input
                id="inspector-day-temp"
                type="number"
                step="0.5"
                className={INPUT_CLS}
                value={mergedConfig.dayTempC ?? ''}
                onChange={(e) =>
                  onUpdateConfig(instance.id, { dayTempC: parseOptionalNumber(e.target.value) })
                }
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="inspector-night-temp" className={LABEL_CLS}>Night Temp (°C)</label>
              <input
                id="inspector-night-temp"
                type="number"
                step="0.5"
                className={INPUT_CLS}
                value={mergedConfig.nightTempC ?? ''}
                onChange={(e) =>
                  onUpdateConfig(instance.id, { nightTempC: parseOptionalNumber(e.target.value) })
                }
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="inspector-target-rh" className={LABEL_CLS}>Target RH %</label>
              <input
                id="inspector-target-rh"
                type="number"
                min={0}
                max={100}
                step="1"
                className={INPUT_CLS}
                value={mergedConfig.targetRhPct ?? ''}
                onChange={(e) =>
                  onUpdateConfig(instance.id, { targetRhPct: parseOptionalNumber(e.target.value) })
                }
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="inspector-leaf-offset" className={LABEL_CLS}>Leaf Offset (°C)</label>
              <input
                id="inspector-leaf-offset"
                type="number"
                step="0.5"
                className={INPUT_CLS}
                value={mergedConfig.leafTempOffsetC ?? -1.5}
                onChange={(e) =>
                  onUpdateConfig(instance.id, { leafTempOffsetC: parseOptionalNumber(e.target.value) })
                }
              />
            </div>
          </div>

          {hasExhaustRouting && (
            <div className="flex flex-col gap-1">
              <span className={LABEL_CLS}>Exhaust Routing</span>
              <div className="grid grid-cols-2 gap-1">
                {(['parent-room', 'outdoor'] as const satisfies readonly ExhaustRouting[]).map((route) => {
                  const active = (mergedConfig.exhaustRouting ?? 'parent-room') === route;
                  return (
                    <button
                      key={route}
                      type="button"
                      onClick={() => onUpdateConfig(instance.id, { exhaustRouting: route })}
                      className={`h-7 rounded-md border text-[11px] font-medium transition-colors ${
                        active
                          ? 'border-primary/70 bg-primary/15 text-foreground'
                          : 'border-border/70 bg-background text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {route === 'parent-room' ? 'Parent Room' : 'Outdoor'}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={syncRoomSetpoints}
            className="h-7 w-full rounded-md border border-border/80 bg-background px-2.5 text-[11px] font-medium text-foreground transition-colors hover:bg-accent"
          >
            Sync to Room Setpoints
          </button>
        </div>
      )}

      {isHydroDevice && (
        <div className="grid grid-cols-2 gap-2">
          <div className="flex flex-col gap-1">
            <label htmlFor="inspector-ec" className={LABEL_CLS}>Target EC (mS/cm)</label>
            <input
              id="inspector-ec"
              type="number"
              min={0}
              step="0.1"
              className={INPUT_CLS}
              value={mergedConfig.targetEcMsCm ?? ''}
              onChange={(e) =>
                onUpdateConfig(instance.id, { targetEcMsCm: parseOptionalNumber(e.target.value) })
              }
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="inspector-ph" className={LABEL_CLS}>Target pH</label>
            <input
              id="inspector-ph"
              type="number"
              min={0}
              max={14}
              step="0.1"
              className={INPUT_CLS}
              value={mergedConfig.targetPh ?? ''}
              onChange={(e) =>
                onUpdateConfig(instance.id, { targetPh: parseOptionalNumber(e.target.value) })
              }
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="inspector-water-temp" className={LABEL_CLS}>Water Temp (°C)</label>
            <input
              id="inspector-water-temp"
              type="number"
              step="0.5"
              className={INPUT_CLS}
              value={mergedConfig.waterTempC ?? ''}
              onChange={(e) =>
                onUpdateConfig(instance.id, { waterTempC: parseOptionalNumber(e.target.value) })
              }
            />
          </div>
          {(slug === 'fish-tank' || slug === 'shrimp-raceway') && (
            <>
              <div className="flex flex-col gap-1">
                <label htmlFor="inspector-salinity" className={LABEL_CLS}>Salinity (ppt)</label>
                <input
                  id="inspector-salinity"
                  type="number"
                  min={0}
                  step="0.5"
                  className={INPUT_CLS}
                  value={mergedConfig.salinityPpt ?? ''}
                  onChange={(e) =>
                    onUpdateConfig(instance.id, { salinityPpt: parseOptionalNumber(e.target.value) })
                  }
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="inspector-do" className={LABEL_CLS}>Target DO (mg/L)</label>
                <input
                  id="inspector-do"
                  type="number"
                  min={0}
                  step="0.1"
                  className={INPUT_CLS}
                  value={mergedConfig.targetDoMgL ?? ''}
                  onChange={(e) =>
                    onUpdateConfig(instance.id, { targetDoMgL: parseOptionalNumber(e.target.value) })
                  }
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="inspector-feed" className={LABEL_CLS}>Feed Rate (% BW/d)</label>
                <input
                  id="inspector-feed"
                  type="number"
                  min={0}
                  step="0.1"
                  className={INPUT_CLS}
                  value={mergedConfig.feedingRatePctBw ?? ''}
                  onChange={(e) =>
                    onUpdateConfig(instance.id, { feedingRatePctBw: parseOptionalNumber(e.target.value) })
                  }
                />
              </div>
              {typeof mergedConfig.salinityPpt === 'number' && Number.isFinite(mergedConfig.salinityPpt) && (() => {
                const standardCheck = checkAquaponicSalinityCompatibility(mergedConfig.salinityPpt, 'lettuce');
                const halophyteCheck = checkAquaponicSalinityCompatibility(mergedConfig.salinityPpt, 'salicornia');
                const badgeClass =
                  standardCheck.severity === 'ok'
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : standardCheck.severity === 'warning'
                      ? 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      : 'border-red-500/40 bg-red-500/15 text-red-700 dark:text-red-300';
                const badgeText =
                  standardCheck.severity === 'ok'
                    ? 'Freshwater aquaponics OK'
                    : standardCheck.severity === 'warning'
                      ? 'Brackish caution (halophytes preferred)'
                      : halophyteCheck.compatible
                        ? 'Marine (>2 ppt) — non-halophytes blocked; halophytes OK'
                        : 'Extreme salinity — non-halophytes & halophytes blocked';
                return (
                  <div
                    data-testid="device-salinity-guardrail"
                    title={`${standardCheck.message} ${halophyteCheck.message}`}
                    className={`col-span-2 rounded-md border px-2 py-1 text-[10px] font-semibold ${badgeClass}`}
                  >
                    {badgeText}
                  </div>
                );
              })()}
            </>
          )}
        </div>
      )}

      {specFields.length > 0 && (
        <div className="rounded-md border border-border/60 bg-background/50">
          <button
            type="button"
            onClick={() => setSpecsOpen((v) => !v)}
            className="flex h-7 w-full items-center justify-between px-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground hover:text-foreground"
          >
            <span className="flex items-center gap-1">
              <SlidersHorizontal className="h-3 w-3" />
              Engineering Specs
            </span>
            {specsOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
          </button>
          {specsOpen && (
            <div className="grid grid-cols-2 gap-2 border-t border-border/60 p-2">
              {specFields.map((field) => (
                <div key={field} className="flex flex-col gap-1">
                  <label htmlFor={`inspector-spec-${field}`} className={LABEL_CLS}>
                    {SPEC_FIELD_META[field].label}
                  </label>
                  <input
                    id={`inspector-spec-${field}`}
                    type="number"
                    min={0}
                    step={SPEC_FIELD_META[field].step}
                    className={INPUT_CLS}
                    value={mergedConfig[field] ?? ''}
                    onChange={(e) =>
                      onUpdateConfig(instance.id, {
                        [field]: parseOptionalNumber(e.target.value),
                        specSource: 'custom',
                      })
                    }
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-col gap-2 border-t border-border/60 pt-2">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            <Sparkles className="h-3 w-3 text-sky-500" />
            AI-Friendly JSON Config
          </span>
          {copyNotice && (
            <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
              {copyNotice}
            </span>
          )}
        </div>

        <input
          type="text"
          value={customModelHint}
          onChange={(e) => setCustomModelHint(e.target.value)}
          placeholder="Optional equipment model hint"
          aria-label="Equipment model hint for AI research prompt"
          className={INPUT_CLS}
        />

        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            data-testid="hardware-copy-ai-prompt"
            onClick={() => void handleCopyPrompt()}
            className="flex h-7 flex-1 items-center justify-center gap-1 rounded-md border border-sky-500/40 bg-sky-500/10 px-2 text-[10px] font-semibold text-sky-800 transition-colors hover:bg-sky-500/20 dark:text-sky-200"
          >
            <Copy className="h-3 w-3" />
            <span>Copy AI Research Prompt</span>
          </button>
          <button
            type="button"
            data-testid="hardware-export-json"
            onClick={() => void handleExportJson()}
            className="flex h-7 items-center justify-center gap-1 rounded-md border border-border/80 bg-background px-2 text-[10px] font-medium text-foreground transition-colors hover:bg-accent"
          >
            <Download className="h-3 w-3" />
            <span>Export JSON</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setImportOpen((v) => !v);
              setImportErrors([]);
            }}
            className="flex h-7 items-center justify-center gap-1 rounded-md border border-border/80 bg-background px-2 text-[10px] font-medium text-foreground transition-colors hover:bg-accent"
          >
            <Upload className="h-3 w-3" />
            <span>Import JSON</span>
          </button>
        </div>

        {jsonPreview && (
          <div className="flex flex-col gap-1 rounded-md border border-border/70 bg-background/80 p-1.5">
            <div className="flex items-center justify-between text-[10px] text-muted-foreground">
              <span>{jsonPreview.label}</span>
              <button
                type="button"
                onClick={() => setJsonPreview(null)}
                className="underline hover:text-foreground"
              >
                Hide
              </button>
            </div>
            <textarea
              readOnly
              rows={5}
              value={jsonPreview.text}
              onFocus={(e) => e.currentTarget.select()}
              className="w-full resize-y rounded border border-border/60 bg-muted/40 p-1.5 font-mono text-[10px] leading-snug text-foreground"
            />
          </div>
        )}

        {importOpen && (
          <div className="flex flex-col gap-1.5 rounded-md border border-border/70 bg-background/80 p-2">
            <textarea
              data-testid="hardware-import-json-input"
              rows={5}
              value={importText}
              onChange={(e) => {
                setImportText(e.target.value);
                if (importErrors.length > 0) setImportErrors([]);
              }}
              placeholder='Paste ff-hardware-config/v1 JSON here...'
              className="w-full resize-y rounded border border-border/70 bg-background p-1.5 font-mono text-[10px] leading-snug text-foreground focus:border-primary focus:outline-none"
            />
            {importErrors.length > 0 && (
              <ul className="flex flex-col gap-0.5 rounded border border-red-500/40 bg-red-500/10 p-1.5 text-[10px] text-red-700 dark:text-red-300">
                {importErrors.map((err, i) => (
                  <li key={`${i}:${err}`}>{err}</li>
                ))}
              </ul>
            )}
            <div className="flex justify-end gap-1">
              <button
                type="button"
                onClick={() => {
                  setImportOpen(false);
                  setImportErrors([]);
                }}
                className="h-6 rounded border border-border/70 px-2 text-[10px] text-muted-foreground hover:text-foreground"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApplyImport}
                className="h-6 rounded bg-primary px-2.5 text-[10px] font-semibold text-primary-foreground hover:bg-primary/90"
              >
                Apply JSON
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
