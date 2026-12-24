import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Clock,
  Droplets,
  Leaf,
  Plus,
  Search,
  Snowflake,
  Sun,
  Thermometer,
  TrendingUp,
  X,
} from 'lucide-react';

import { apiFetch } from '@/lib/api';
import { useFarms } from '@/hooks/useFarms';
import { useUnits } from '@/hooks/useUnits';
import { formatMass, formatSpacing, formatTempRange, type UnitSystem } from '@/lib/units';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { CropIcon } from '@/components/crops/CropIcon';
import { CropIllustration } from '@/components/crops/CropIllustration';
import { EmptyState } from '@/components/shared/EmptyState';
import type { Crop, CropCategory, FrostTolerance } from '@/types';

const CATEGORIES: { value: CropCategory | 'all'; label: string }[] = [
  { value: 'all', label: 'All Crops' },
  { value: 'vegetable', label: 'Vegetables' },
  { value: 'grain', label: 'Grains' },
  { value: 'fruit', label: 'Fruits' },
  { value: 'herb', label: 'Herbs' },
  { value: 'cover_crop', label: 'Cover Crops' },
  { value: 'flower', label: 'Flowers' },
  { value: 'fungus', label: 'Fungi' },
];

const NITROGEN_TONE: Record<string, string> = {
  low: 'text-primary font-medium',
  medium: 'text-teal font-medium',
  high: 'text-terracotta font-medium',
};
const SUN_TONE: Record<string, string> = {
  full: 'text-terracotta',
  partial: 'text-teal',
  shade: 'text-muted-foreground',
};

const NITROGEN_LABEL: Record<string, string> = {
  high: 'Heavy feeder',
  medium: 'Moderate feed',
  low: 'Light feeder',
};

function formatGrowthDays(days: number): string {
  if (days >= 730 && days % 365 === 0) return `${days / 365} yr`;
  return `${days.toLocaleString()}d`;
}

// formatMass rounds to one decimal, which erases sub-50 g plants (radish,
// wheat). Show those in grams/ounces so the yield line never reads "0 kg".
function perPlantYield(kg: number, units: UnitSystem): string {
  if (kg >= 0.05) return `${formatMass(kg, units)} / plant`;
  return units === 'imperial'
    ? `${Math.max(1, Math.round(kg * 35.274))} oz / plant`
    : `${Math.round(kg * 1000)} g / plant`;
}

const FROST_FILTERS: { value: FrostTolerance | 'all'; label: string }[] = [
  { value: 'all', label: 'All Frost' },
  { value: 'tender', label: 'Tender' },
  { value: 'half-hardy', label: 'Half-hardy' },
  { value: 'hardy', label: 'Hardy' },
];

function CropCard({
  crop,
  cropBySlug,
  units,
  targetFarmId,
}: {
  crop: Crop;
  cropBySlug: Map<string, Crop>;
  units: UnitSystem;
  targetFarmId: number;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Card
      role="button"
      tabIndex={0}
      aria-expanded={open}
      className="cursor-pointer transition-[border-color,box-shadow] duration-150 hover:border-teal/45 hover:shadow-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      onClick={() => setOpen((o) => !o)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          setOpen((o) => !o);
        }
      }}
      data-testid={`card-crop-${crop.id}`}
    >
      <CardContent className="pt-4 pb-3 space-y-3">
        <div className="flex items-start gap-3">
          <div
            className="w-10 h-10 rounded-xl border border-border/65 flex items-center justify-center flex-shrink-0 shadow-xs"
            style={{ background: (crop.colorHex || '#42B67E') + '1c' }}
          >
            <CropIllustration
              crop={crop}
              className="w-7 h-7"
              fallback={
                crop.emoji ? (
                  <span className="text-lg">{crop.emoji}</span>
                ) : (
                  <CropIcon category={crop.category} className="w-4 h-4" style={{ color: crop.colorHex || '#42B67E' }} />
                )
              }
            />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-1">
              <div>
                <h3 className="font-semibold text-sm">{crop.name}</h3>
                {crop.scientificName && <p className="text-xs text-muted-foreground italic">{crop.scientificName}</p>}
              </div>
              <div className="flex items-center gap-1 flex-shrink-0">
                <Badge variant="secondary" className="text-xs capitalize">
                  {crop.category.replace('_', ' ')}
                </Badge>
                {crop.isCustom && (
                  <Badge variant="outline" className="text-xs">
                    Custom
                  </Badge>
                )}
              </div>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <div
            className="flex items-center gap-1 whitespace-nowrap tabular-nums text-muted-foreground"
            title={`${crop.growthDays.toLocaleString()} days`}
          >
            <Clock className="w-3 h-3 shrink-0" /> {formatGrowthDays(crop.growthDays)}
          </div>
          <div className={`flex items-center gap-1 whitespace-nowrap ${NITROGEN_TONE[crop.nitrogenNeed] ?? ''}`}>
            <Leaf className="w-3 h-3 shrink-0" /> {NITROGEN_LABEL[crop.nitrogenNeed] ?? crop.nitrogenNeed}
          </div>
          <div className={`flex items-center gap-1 whitespace-nowrap ${SUN_TONE[crop.sunRequirement ?? 'full'] ?? ''}`}>
            <Sun className="w-3 h-3 shrink-0" /> {crop.sunRequirement}
          </div>
        </div>
        <div className="flex flex-wrap gap-1">
          {crop.family && <Badge variant="outline" className="text-xs">{crop.family}</Badge>}
          {crop.frostTolerance && (
            <Badge variant="secondary" className="text-xs gap-1">
              <Snowflake className="w-3 h-3" /> {crop.frostTolerance}
            </Badge>
          )}
          {crop.spacingCm && (
            <Badge variant="outline" className="text-xs">
              {formatSpacing(crop.spacingCm, crop.rowSpacingCm, units)}
            </Badge>
          )}
        </div>
        {open && (
          <div className="border-t border-border pt-3 space-y-3">
            {crop.description && <p className="text-xs text-muted-foreground leading-relaxed">{crop.description}</p>}
            <div className="grid grid-cols-2 gap-2">
              {[
                { icon: Droplets, label: 'Water need', val: `${crop.waterNeedMmDay} mm/day`, color: 'text-teal' },
                {
                  icon: TrendingUp,
                  label: 'Yield',
                  val: (crop.yieldKgPerPlant ?? 0) > 0 ? perPlantYield(crop.yieldKgPerPlant ?? 0, units) : `${crop.yieldTonHa} t/ha`,
                  color: 'text-primary',
                },
                {
                  icon: Thermometer,
                  label: 'Temp range',
                  val: formatTempRange(crop.minTempC, crop.maxTempC, units),
                  color: 'text-terracotta',
                },
                { icon: Sun, label: 'Sunlight', val: crop.sunRequirement ?? 'full', color: 'text-terracotta' },
              ].map((s) => (
                <div key={s.label} className="rounded-lg border border-border/60 bg-background/80 px-2.5 py-1.5">
                  <div className="flex items-center gap-1 text-xs text-muted-foreground mb-0.5">
                    <s.icon className={`w-3 h-3 ${s.color}`} /> {s.label}
                  </div>
                  <div className="text-xs font-semibold tabular-nums">{s.val}</div>
                </div>
              ))}
            </div>
            <Button
              asChild
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={(event) => event.stopPropagation()}
            >
              <a href={`/?crop=${crop.id}#/farms/${targetFarmId}/map`}>Plant in garden →</a>
            </Button>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <div className="font-medium mb-1">Companions</div>
                <div className="flex flex-wrap gap-1">
                  {(crop.companions ?? []).slice(0, 6).map((slug) => (
                    <Badge key={slug} variant="secondary" className="text-xs">{cropBySlug.get(slug)?.name ?? slug}</Badge>
                  ))}
                  {(crop.companions ?? []).length === 0 && <span className="text-muted-foreground">None listed</span>}
                </div>
              </div>
              <div>
                <div className="font-medium mb-1">Keep away</div>
                <div className="flex flex-wrap gap-1">
                  {(crop.antagonists ?? []).slice(0, 6).map((slug) => (
                    <Badge key={slug} variant="outline" className="text-xs">{cropBySlug.get(slug)?.name ?? slug}</Badge>
                  ))}
                  {(crop.antagonists ?? []).length === 0 && <span className="text-muted-foreground">None listed</span>}
                </div>
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

const SCHEMA = z.object({
  name: z.string().min(1, 'Required'),
  category: z.enum(['vegetable', 'grain', 'fruit', 'herb', 'cover_crop', 'flower', 'fungus']),
  growthDays: z.coerce.number().min(1, 'At least 1 day'),
  waterNeedMmDay: z.coerce.number().min(0, 'Cannot be negative'),
  yieldTonHa: z.coerce.number().min(0, 'Cannot be negative'),
  colorHex: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex color like #4CAF50'),
});
type FormValues = z.infer<typeof SCHEMA>;

export function Crops() {
  const qc = useQueryClient();
  const { units } = useUnits();
  const { data: farms } = useFarms();
  const targetFarmId = farms?.[0]?.id ?? 1;
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<CropCategory | 'all'>('all');
  const [familyFilter, setFamilyFilter] = useState('all');
  const [frostFilter, setFrostFilter] = useState<FrostTolerance | 'all'>('all');
  const { data: crops = [], isLoading } = useQuery<Crop[]>({
    queryKey: ['crops'],
    queryFn: () => apiFetch.listCrops(),
  });

  const form = useForm<FormValues>({
    resolver: zodResolver(SCHEMA),
    defaultValues: {
      name: '',
      category: 'vegetable',
      growthDays: 60,
      waterNeedMmDay: 5,
      yieldTonHa: 10,
      colorHex: '#4CAF50',
    },
  });

  const create = useMutation({
    mutationFn: (v: FormValues) =>
      apiFetch.createCrop({
        ...v,
        scientificName: null,
        nitrogenNeed: 'medium',
        sunRequirement: 'full',
        minTempC: 10,
        maxTempC: 30,
        description: null,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crops'] });
      toast.success('Crop added to library');
      setOpen(false);
      form.reset();
    },
  });

  const filtered = crops.filter((c) => {
    const matchesText = !search ||
      c.name.toLowerCase().includes(search.toLowerCase()) ||
      (c.scientificName ?? '').toLowerCase().includes(search.toLowerCase()) ||
      (c.family ?? '').toLowerCase().includes(search.toLowerCase());
    const matchesCategory = filter === 'all' || c.category === filter;
    const matchesFamily = familyFilter === 'all' || c.family === familyFilter;
    const matchesFrost = frostFilter === 'all' || c.frostTolerance === frostFilter;
    return matchesText && matchesCategory && matchesFamily && matchesFrost;
  });

  const counts = crops.reduce<Record<string, number>>((acc, c) => {
    acc[c.category] = (acc[c.category] ?? 0) + 1;
    return acc;
  }, {});

  const families = [...new Set(crops.map((c) => c.family).filter((f): f is string => !!f))].sort();
  const cropBySlug = new Map(crops.map((crop) => [crop.slug, crop]).filter((entry): entry is [string, Crop] => !!entry[0]));

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold">Crop Library</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {crops.length} crops with growth models, water needs, and yield data
          </p>
        </div>
        <Button size="sm" onClick={() => setOpen((v) => !v)} className="gap-1.5" data-testid="btn-add-crop">
          <Plus className="w-4 h-4" /> Add Custom Crop
        </Button>
      </div>

      {open && (
        <Card className="border-primary/20 bg-primary/5">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">New Custom Crop</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={form.handleSubmit((v) => create.mutate(v))}
              className="space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Name</Label>
                  <Input
                    {...form.register('name')}
                    className="h-8 text-sm"
                    aria-invalid={form.formState.errors.name ? true : undefined}
                    data-testid="input-crop-name"
                  />
                  {/* OPS-005: invalid input used to fail the resolver with zero
                      feedback — the form just silently did nothing. */}
                  {form.formState.errors.name && (
                    <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Category</Label>
                  <Select value={form.watch('category')} onValueChange={(v) => form.setValue('category', v as CropCategory)}>
                    <SelectTrigger className="h-8 text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CATEGORIES.filter((c) => c.value !== 'all').map((c) => (
                        <SelectItem key={c.value} value={c.value}>
                          {c.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Growth days</Label>
                  <Input type="number" {...form.register('growthDays', { valueAsNumber: true })} className="h-8 text-sm" />
                  {form.formState.errors.growthDays && (
                    <p className="text-xs text-destructive">{form.formState.errors.growthDays.message}</p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Yield (t/ha)</Label>
                  <Input type="number" step="0.1" {...form.register('yieldTonHa', { valueAsNumber: true })} className="h-8 text-sm" />
                  {form.formState.errors.yieldTonHa && (
                    <p className="text-xs text-destructive">{form.formState.errors.yieldTonHa.message}</p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Water (mm/day)</Label>
                  <Input type="number" step="0.5" {...form.register('waterNeedMmDay', { valueAsNumber: true })} className="h-8 text-sm" />
                  {form.formState.errors.waterNeedMmDay && (
                    <p className="text-xs text-destructive">{form.formState.errors.waterNeedMmDay.message}</p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Color</Label>
                  <input type="color" {...form.register('colorHex')} className="h-8 w-full rounded-md border border-input cursor-pointer" />
                </div>
              </div>
              <div className="flex gap-2">
                <Button type="submit" size="sm" disabled={create.isPending} data-testid="btn-save-crop">
                  Save Crop
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <Input
              placeholder="Search crops..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 pl-8 text-sm"
              data-testid="input-crop-search"
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <Select value={familyFilter} onValueChange={setFamilyFilter}>
            <SelectTrigger className="h-8 w-44 text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Families</SelectItem>
              {families.map((family) => (
                <SelectItem key={family} value={family}>{family}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={frostFilter} onValueChange={(v) => setFrostFilter(v as FrostTolerance | 'all')}>
            <SelectTrigger className="h-8 w-36 text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FROST_FILTERS.map((f) => (
                <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((c) => (
            <button
              key={c.value}
              onClick={() => setFilter(c.value)}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                filter === c.value
                  ? 'border-primary-border bg-primary text-primary-foreground shadow-xs'
                  : 'border-border/80 bg-card text-muted-foreground hover:border-teal/45 hover:text-foreground'
              }`}
            >
              {c.label}
              {c.value !== 'all' && counts[c.value] ? <span className="ml-1 opacity-75 tabular-nums">{counts[c.value]}</span> : null}
            </button>
          ))}
        </div>
      </div>

      <p className="text-xs text-muted-foreground tabular-nums">
        {filtered.length} crop{filtered.length !== 1 ? 's' : ''} {search || filter !== 'all' || familyFilter !== 'all' || frostFilter !== 'all' ? 'matching' : 'available'}
      </p>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((c) => (
            <CropCard key={c.id} crop={c} cropBySlug={cropBySlug} units={units} targetFarmId={targetFarmId} />
          ))}
        </div>
      )}

      {filtered.length === 0 && !isLoading && (
        <EmptyState
          icon={<Leaf className="w-8 h-8 text-muted-foreground" />}
          title="No crops found"
          description="Try a different search or add a custom crop."
        />
      )}
    </div>
  );
}
