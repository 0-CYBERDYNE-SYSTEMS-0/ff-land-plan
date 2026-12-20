import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQueryClient } from '@tanstack/react-query';
import { useCreateFarm, useFarm, useUpdateFarm } from '@/hooks/useFarms';
import { useNavigation } from '@/hooks/useNavigation';
import { useUnits } from '@/hooks/useUnits';
import { apiFetch } from '@/lib/api';
import { feetToMeters, formatArea, formatDim, metersToFeet } from '@/lib/units';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  ArrowLeft,
  Camera,
  Check,
  Factory,
  House,
  LandPlot,
  Loader2,
  LocateFixed,
  MapPin,
  Mic,
  MicOff,
  Ruler,
  Save,
  Search,
  Sparkles,
  Sun,
  Tent,
  Warehouse,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { cropLibrary } from '@/data/crops';
import { fetchClimateNormals } from '@/lib/climate';
import { extractPhotoContext, hydrateLocationContext, parseFarmerNote } from '@/lib/contextCapture';
import { estimateFrostDates, isValidMonthDay } from '@/lib/frost';
import { formatLocationLabel, requestBrowserLocation, sanitizeLocationLabel } from '@/lib/geolocation';
import { searchPlaces, type GeocodeResult } from '@/lib/geocode';
import { fetchSoilProfile } from '@/lib/soil';
import { ParcelMapPicker } from '@/components/farm/ParcelMapPicker';
import type { ClimatePreset } from '@/lib/geo/climatePresets';
import { fetchUsTerrainAndAerial } from '@/lib/geo/terrainFetch';
import { saveTerrain } from '@/lib/geo/terrainStore';
import { maxDimForSurface, recommendedCellM } from '@/lib/plan';
import { saveUnderlayBlobWithStatus } from '@/lib/underlayStore';
import type { PlanSurface, SoilType } from '@/types';

const soilTypes: SoilType[] = ['loam', 'clay', 'sandy', 'silt', 'peat', 'chalky'];

const SURFACES: PlanSurface[] = ['outdoor', 'greenhouse', 'hoophouse', 'tent', 'indoor', 'warehouse'];

const SURFACE_OPTIONS: Array<{
  value: PlanSurface;
  label: string;
  icon: typeof Sun;
  widthM: number;
  heightM: number;
}> = [
  { value: 'outdoor', label: 'Backyard / Outdoor', icon: Sun, widthM: 10, heightM: 8 },
  { value: 'greenhouse', label: 'Greenhouse', icon: House, widthM: 6, heightM: 4 },
  { value: 'hoophouse', label: 'Hoophouse / Tunnel', icon: LandPlot, widthM: 10, heightM: 4 },
  { value: 'tent', label: 'Grow Tent', icon: Tent, widthM: 1.25, heightM: 1.25 },
  { value: 'indoor', label: 'Indoor Grow Room', icon: Factory, widthM: 4, heightM: 3 },
  { value: 'warehouse', label: 'Vertical Farm', icon: Warehouse, widthM: 12, heightM: 8 },
];

const OUTDOOR_QUICK_SIZES: Array<{ label: string; widthM: number; heightM: number }> = [
  { label: 'Backyard', widthM: 10, heightM: 8 },
  { label: 'Homestead', widthM: 24, heightM: 16 },
  { label: 'Small Farm', widthM: 80, heightM: 60 },
  { label: 'Acreage', widthM: 160, heightM: 120 },
];

const QUICK_SIZES: Array<{ label: string; widthM: number; heightM: number }> = [
  { label: 'Small', widthM: 4, heightM: 3 },
  { label: 'Backyard', widthM: 10, heightM: 8 },
  { label: 'Homestead', widthM: 18, heightM: 12 },
];

const TENT_PRESETS: Array<{ label: string; widthM: number; heightM: number }> = [
  { label: '2×4 ft', widthM: 0.75, heightM: 1.25 },
  { label: '4×4 ft', widthM: 1.25, heightM: 1.25 },
  { label: '5×5 ft', widthM: 1.5, heightM: 1.5 },
  { label: '4×8 ft', widthM: 1.25, heightM: 2.5 },
  { label: '8×8 ft', widthM: 2.5, heightM: 2.5 },
];

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const monthDayLabel = (md: string): string => {
  const [m, d] = md.split('-').map(Number);
  return `${MONTHS_SHORT[(m ?? 1) - 1]} ${d}`;
};

const schema = z.object({
  name: z.string().min(1, 'Required'),
  description: z.string().optional().nullable(),
  lat: z.coerce.number().min(-90, 'Latitude must be between -90 and 90').max(90, 'Latitude must be between -90 and 90'),
  lng: z.coerce.number().min(-180, 'Longitude must be between -180 and 180').max(180, 'Longitude must be between -180 and 180'),
  locationLabel: z.string().max(120).optional().nullable(),
  elevationM: z.coerce.number().optional().nullable(),
  soilType: z.enum(soilTypes as [SoilType, ...SoilType[]]).optional().nullable(),
  lastFrost: z
    .string()
    .refine((v) => v === '' || isValidMonthDay(v), 'Use MM-DD, e.g. 04-15')
    .optional()
    .nullable(),
  firstFrost: z
    .string()
    .refine((v) => v === '' || isValidMonthDay(v), 'Use MM-DD, e.g. 10-15')
    .optional()
    .nullable(),
  widthM: z.coerce.number().min(0.5, 'Min 0.5 m'),
  heightM: z.coerce.number().min(0.5, 'Min 0.5 m'),
  surface: z.enum(SURFACES as [PlanSurface, ...PlanSurface[]]),
}).superRefine((data, ctx) => {
  const maxDim = maxDimForSurface(data.surface);
  if (data.widthM > maxDim) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['widthM'], message: `Max ${maxDim} m` });
  }
  if (data.heightM > maxDim) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['heightM'], message: `Max ${maxDim} m` });
  }
});

type FormValues = z.infer<typeof schema>;

const clampDim = (v: number, surface: PlanSurface): number => Math.min(maxDimForSurface(surface), Math.max(0.5, v));

export function FarmForm({ farmId }: { farmId?: number }) {
  const navigate = useNavigation();
  const isEdit = !!farmId;
  const { data: farm, isLoading } = useFarm(farmId);
  const createFarm = useCreateFarm();
  const updateFarm = useUpdateFarm();
  const { units, toggleUnits } = useUnits();
  const qc = useQueryClient();
  const [placeQuery, setPlaceQuery] = useState('');
  const [placeResults, setPlaceResults] = useState<GeocodeResult[]>([]);
  const [placeLoading, setPlaceLoading] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [localDataBadge, setLocalDataBadge] = useState<string | null>(null);
  const [hydratingLocal, setHydratingLocal] = useState(false);
  const hydrateSeqRef = useRef(0);
  // Quick Start from Photo or Voice strip state
  const quickPhotoRef = useRef<HTMLInputElement>(null);
  const [quickNote, setQuickNote] = useState('');
  const [quickPhotoBusy, setQuickPhotoBusy] = useState(false);
  const [quickPhotoBadge, setQuickPhotoBadge] = useState<string | null>(null);
  const [quickMicActive, setQuickMicActive] = useState(false);
  const quickRecRef = useRef<{ stop: () => void } | null>(null);
  // True once the user edits the plot size (inputs or quick-picks), so later
  // space-type picks stop overwriting their chosen dimensions.
  const [dimsTouched, setDimsTouched] = useState(false);
  const [flatBlankSandbox, setFlatBlankSandbox] = useState(false);
  const [autoFetchTerrain, setAutoFetchTerrain] = useState(true);
  const [openInWorld, setOpenInWorld] = useState(true);
  const [fetchingSite, setFetchingSite] = useState(false);

  const defaultFrost = estimateFrostDates(45.5231, 0);

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: '',
      description: '',
      lat: 45.5231,
      lng: -122.6765,
      locationLabel: '',
      elevationM: 0,
      soilType: 'loam',
      lastFrost: defaultFrost.lastFrost ?? '',
      firstFrost: defaultFrost.firstFrost ?? '',
      widthM: 10,
      heightM: 8,
      surface: 'outdoor',
    },
  });

  // CRIT-001 guards: a rapid re-Enter during the sub-second window after a
  // valid submit (React's onSubmit already detached mid-unmount, the <form>
  // still connected) fires a NATIVE submission that unloads the document
  // mid-save — the proven trigger of the localStorage wipe. The capture-phase
  // listener below lives exactly as long as the <form> element itself, so no
  // implicit submission can ever navigate the tab; the ref guard stops the
  // logical double-create while the handler is still armed.
  const formRef = useRef<HTMLFormElement>(null);
  const submittedRef = useRef(false);
  useEffect(() => {
    const el = formRef.current;
    if (!el) return;
    const preventNativeSubmit = (e: SubmitEvent) => e.preventDefault();
    el.addEventListener('submit', preventNativeSubmit, true);
    return () => el.removeEventListener('submit', preventNativeSubmit, true);
  }, []);

  useEffect(() => {
    if (farm) {
      const fallbackFrost = estimateFrostDates(farm.lat, farm.elevationM ?? 0);
      form.reset({
        name: farm.name,
        description: farm.description ?? '',
        // Round for display: legacy stores hold Float32 artifacts like
        // 45.523101806640625 (audit X-008).
        lat: +farm.lat.toFixed(6),
        lng: +farm.lng.toFixed(6),
        locationLabel: farm.locationLabel ?? '',
        elevationM: farm.elevationM ?? 0,
        soilType: farm.soilType ?? 'loam',
        lastFrost: farm.lastFrost !== undefined ? farm.lastFrost ?? '' : fallbackFrost.lastFrost ?? '',
        firstFrost: farm.firstFrost !== undefined ? farm.firstFrost ?? '' : fallbackFrost.firstFrost ?? '',
        widthM: 10,
        heightM: 8,
        surface: 'outdoor',
      });
      setPlaceQuery(farm.locationLabel ?? '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [farm?.id]);

  const watchSurface = form.watch('surface');
  const watchLat = form.watch('lat');
  const watchLng = form.watch('lng');
  const watchWidthM = form.watch('widthM');
  const watchHeightM = form.watch('heightM');
  const watchSoil = form.watch('soilType');
  const watchLastFrost = form.watch('lastFrost');
  const watchFirstFrost = form.watch('firstFrost');
  const watchLocationLabel = form.watch('locationLabel');
  const activeMaxDimM = maxDimForSurface(watchSurface);
  const activeCellM = recommendedCellM(watchWidthM, watchHeightM, watchSurface);

  const applySurface = (surface: PlanSurface) => {
    form.setValue('surface', surface);
    const maxForNext = maxDimForSurface(surface);
    if (!dimsTouched) {
      const preset = SURFACE_OPTIONS.find((s) => s.value === surface)!;
      form.setValue('widthM', preset.widthM);
      form.setValue('heightM', preset.heightM);
    } else {
      if (form.getValues('widthM') > maxForNext) form.setValue('widthM', maxForNext);
      if (form.getValues('heightM') > maxForNext) form.setValue('heightM', maxForNext);
    }
  };

  const setDims = (widthM: number, heightM: number) => {
    const surface = form.getValues('surface');
    form.setValue('widthM', clampDim(widthM, surface));
    form.setValue('heightM', clampDim(heightM, surface));
  };

  const handleSelectClimatePreset = (preset: ClimatePreset) => {
    form.setValue('lat', Number(preset.lat.toFixed(4)));
    form.setValue('lng', Number(preset.lng.toFixed(4)));
    form.setValue('locationLabel', preset.region);
    if (!form.getValues('name')) form.setValue('name', preset.label);
    setDims(preset.suggestedWidthM, preset.suggestedHeightM);
    setDimsTouched(true);
    setFlatBlankSandbox(false);
    setAutoFetchTerrain(true);
    setPlaceQuery(preset.region);
    setPlaceResults([]);
    applyFrostEstimate(preset.lat, form.getValues('elevationM') ?? 0);
    hydrateLocationFromServices(preset.lat, preset.lng);
  };

  const applyFrostEstimate = (lat = form.getValues('lat'), elevationM = form.getValues('elevationM') ?? 0) => {
    const frost = estimateFrostDates(lat, elevationM ?? 0);
    form.setValue('lastFrost', frost.lastFrost ?? '');
    form.setValue('firstFrost', frost.firstFrost ?? '');
    if (!frost.lastFrost || !frost.firstFrost) {
      toast.info('This latitude is treated as frost-free for calendar planning');
    }
  };

  const runPlaceSearch = async () => {
    if (placeQuery.trim().length < 2) return;
    try {
      setPlaceLoading(true);
      const results = await searchPlaces(placeQuery);
      setPlaceResults(results);
      if (results.length === 0) toast.info('No matching places found');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setPlaceLoading(false);
    }
  };

  const hydrateLocationFromServices = (lat: number, lng: number) => {
    const seq = ++hydrateSeqRef.current;
    setHydratingLocal(true);
    void Promise.all([
      fetchClimateNormals(lat, lng).catch(() => null),
      fetchSoilProfile(lat, lng).catch(() => null),
    ]).then(([normals, soil]) => {
      if (hydrateSeqRef.current !== seq) return;
      const updatedSources: string[] = [];
      if (normals) {
        form.setValue('lastFrost', normals.lastFrost ?? '');
        form.setValue('firstFrost', normals.firstFrost ?? '');
        updatedSources.push('ERA5');
      }
      if (soil?.soilType) {
        form.setValue('soilType', soil.soilType);
        updatedSources.push(soil.source === 'usda-sda' ? 'USDA soil' : 'SoilGrids');
      }
      if (updatedSources.length > 0) {
        setLocalDataBadge(`Updated from external ${updatedSources.join(' & ')} estimates`);
      }
    }).finally(() => {
      if (hydrateSeqRef.current === seq) setHydratingLocal(false);
    });
  };

  const applyPlace = (place: GeocodeResult) => {
    const label = formatLocationLabel({
      city: place.name,
      region: place.admin1,
      country: place.country,
    });
    form.setValue('lat', Number(place.latitude.toFixed(4)));
    form.setValue('lng', Number(place.longitude.toFixed(4)));
    form.setValue('locationLabel', label ?? '');
    form.setValue('elevationM', place.elevation ?? 0);
    if (!form.getValues('name')) form.setValue('name', place.name);
    applyFrostEstimate(place.latitude, place.elevation ?? 0);
    setPlaceQuery(label ?? place.name);
    setPlaceResults([]);
    setLocalDataBadge(null);
    hydrateLocationFromServices(place.latitude, place.longitude);
  };

  const handleUseMyLocation = async () => {
    if (locatingGps) return;
    setLocatingGps(true);
    const seq = ++hydrateSeqRef.current;
    try {
      const fix = await requestBrowserLocation();
      if (hydrateSeqRef.current !== seq) return;
      form.setValue('lat', fix.lat);
      form.setValue('lng', fix.lng);
      form.setValue('locationLabel', '');
      if (fix.elevationM !== null) form.setValue('elevationM', fix.elevationM);
      setPlaceResults([]);
      applyFrostEstimate(fix.lat, fix.elevationM ?? 0);
      setLocalDataBadge(null);
      setHydratingLocal(true);

      const loc = await hydrateLocationContext(fix.lat, fix.lng).catch(() => null);
      if (hydrateSeqRef.current !== seq) return;

      const label = formatLocationLabel({
        city: loc?.place?.city,
        region: loc?.place?.region,
        country: loc?.place?.country,
      });
      if (label) {
        form.setValue('locationLabel', label);
        setPlaceQuery(label);
        if (!form.getValues('name')) {
          form.setValue('name', `${loc?.place?.city ?? label.split(',')[0]} Garden`);
        }
      }
      const updatedSources: string[] = [];
      if (loc?.climateNormals) {
        form.setValue('lastFrost', loc.climateNormals.lastFrost ?? '');
        form.setValue('firstFrost', loc.climateNormals.firstFrost ?? '');
        updatedSources.push('ERA5');
      }
      if (loc?.soilProfile?.soilType) {
        form.setValue('soilType', loc.soilProfile.soilType);
        updatedSources.push(loc.soilProfile.source === 'usda-sda' ? 'USDA soil' : 'SoilGrids');
      }
      const badgeParts = [
        loc?.hardinessZone ? `Zone ${loc.hardinessZone.toUpperCase()}` : null,
        updatedSources.length > 0 ? `Updated from external ${updatedSources.join(' & ')} estimates` : null,
      ].filter(Boolean);
      if (badgeParts.length > 0) setLocalDataBadge(badgeParts.join(' · '));
      toast.success(label ? `Location set to ${label}` : `Location set to ${fix.lat.toFixed(4)}, ${fix.lng.toFixed(4)}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLocatingGps(false);
      if (hydrateSeqRef.current === seq) setHydratingLocal(false);
    }
  };

  const handleQuickPhoto = async (file: File) => {
    setQuickPhotoBusy(true);
    setQuickPhotoBadge(null);
    const seq = ++hydrateSeqRef.current;
    try {
      const ctx = await extractPhotoContext(file);
      if (hydrateSeqRef.current !== seq) return;
      if (!ctx.hasGps || ctx.latitude === null || ctx.longitude === null) {
        toast.info('Photo had no GPS metadata — use Place search or describe your garden.');
        return;
      }
      form.setValue('lat', Number(ctx.latitude.toFixed(4)));
      form.setValue('lng', Number(ctx.longitude.toFixed(4)));
      if (ctx.altitudeM !== null) form.setValue('elevationM', Math.round(ctx.altitudeM));
      const loc = ctx.location;
      const photoLabel = formatLocationLabel({
        city: loc?.place?.city,
        region: loc?.place?.region,
        country: loc?.place?.country,
      }) ?? sanitizeLocationLabel(loc?.place?.displayLabel);
      form.setValue('locationLabel', photoLabel ?? '');
      if (photoLabel) {
        setPlaceQuery(photoLabel);
        if (!form.getValues('name')) form.setValue('name', `${loc?.place?.city ?? photoLabel} Garden`);
      }
      if (loc?.climateNormals) {
        form.setValue('lastFrost', loc.climateNormals.lastFrost ?? '');
        form.setValue('firstFrost', loc.climateNormals.firstFrost ?? '');
      } else {
        applyFrostEstimate(ctx.latitude, ctx.altitudeM ?? 0);
      }
      if (loc?.soilProfile?.soilType) {
        form.setValue('soilType', loc.soilProfile.soilType);
      }
      const badgeParts = [
        loc?.place?.city ?? `${ctx.latitude.toFixed(2)}, ${ctx.longitude.toFixed(2)}`,
        loc?.hardinessZone ? `Zone ${loc.hardinessZone.toUpperCase()}` : null,
        loc?.soilProfile?.soilType ? `${loc.soilProfile.soilType} soil` : null,
        loc?.daylight.daylightHours ? `${loc.daylight.daylightHours}h daylight` : null,
      ].filter(Boolean);
      setQuickPhotoBadge(badgeParts.join(' · '));
      const photoSources: string[] = ['photo EXIF'];
      if (loc?.climateNormals) photoSources.push('external ERA5');
      if (loc?.soilProfile?.soilType) {
        photoSources.push(loc.soilProfile.source === 'usda-sda' ? 'external USDA soil' : 'external SoilGrids');
      }
      setLocalDataBadge(`Updated from ${photoSources.join(', ')} estimates`);
      toast.success('Auto-filled location, frost window & soil from photo!');
    } finally {
      setQuickPhotoBusy(false);
    }
  };

  const applyQuickNoteText = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) return;
    const parsed = parseFarmerNote(trimmed, cropLibrary);
    if (parsed.surface && !isEdit) {
      form.setValue('surface', parsed.surface);
      if (!parsed.dimensionsM && !dimsTouched) {
        const preset = SURFACE_OPTIONS.find((s) => s.value === parsed.surface);
        if (preset) setDims(preset.widthM, preset.heightM);
      }
    }
    if (parsed.dimensionsM && !isEdit) {
      setDims(parsed.dimensionsM.widthM, parsed.dimensionsM.heightM);
      setDimsTouched(true);
    }
    if (parsed.soilHints?.soilType) {
      form.setValue('soilType', parsed.soilHints.soilType);
    }
    if (!form.getValues('name')) {
      const surfaceLabel = parsed.surface
        ? SURFACE_OPTIONS.find((s) => s.value === parsed.surface)?.label ?? 'My Garden'
        : 'My Garden';
      form.setValue('name', parsed.locationHint ? `${parsed.locationHint.split(',')[0]} ${surfaceLabel}` : surfaceLabel);
    }
    if (parsed.mentionedCrops.length > 0 && !form.getValues('description')) {
      form.setValue('description', `Planned crops: ${parsed.mentionedCrops.map((c) => c.name).join(', ')}`);
    }
    if (parsed.locationHint) {
      setPlaceQuery(parsed.locationHint);
      try {
        const matches = await searchPlaces(parsed.locationHint);
        if (matches[0]) applyPlace(matches[0]);
      } catch {
        // Offline geocode fallback — leave placeQuery filled for manual retry.
      }
    }
    toast.success('Auto-filled garden details from your note!');
  };

  const toggleQuickMic = () => {
    if (quickMicActive) {
      quickRecRef.current?.stop();
      quickRecRef.current = null;
      setQuickMicActive(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0?: { transcript: string } }> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0?: { transcript: string } }> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const SpeechCtor = win.SpeechRecognition ?? win.webkitSpeechRecognition;
    if (!SpeechCtor) {
      toast.info('Voice dictation is unavailable in this browser — type your description instead.');
      return;
    }
    const rec = new SpeechCtor();
    rec.continuous = false;
    rec.interimResults = true;
    rec.lang = navigator.language || 'en-US';
    let finalTranscript = '';
    rec.onresult = (event) => {
      let current = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const chunk = event.results[i]?.[0]?.transcript ?? '';
        if (event.results[i]?.isFinal) finalTranscript += `${chunk} `;
        else current += chunk;
      }
      setQuickNote(`${finalTranscript}${current}`.trim());
    };
    rec.onerror = () => {
      setQuickMicActive(false);
      quickRecRef.current = null;
    };
    rec.onend = () => {
      setQuickMicActive(false);
      quickRecRef.current = null;
      if (finalTranscript.trim()) void applyQuickNoteText(finalTranscript.trim());
    };
    quickRecRef.current = rec;
    setQuickMicActive(true);
    rec.start();
  };

  const submit = form.handleSubmit(async (values) => {
    if (submittedRef.current) return; // rapid re-Enter double-submit guard
    submittedRef.current = true;
    const areHa = Math.max(0.0001, +(values.widthM * values.heightM / 10000).toFixed(4));
    const payload = {
      name: values.name,
      description: values.description || null,
      lat: values.lat,
      lng: values.lng,
      locationLabel: sanitizeLocationLabel(values.locationLabel),
      elevationM: values.elevationM ?? null,
      areHa,
      soilType: values.soilType ?? null,
      lastFrost: values.lastFrost || null,
      firstFrost: values.firstFrost || null,
    };
    try {
      if (isEdit && farmId) {
        await updateFarm.mutateAsync({ id: farmId, patch: payload });
        toast.success('Farm updated');
        navigate('/');
      } else {
        const created = await createFarm.mutateAsync(payload);
        const cellM = recommendedCellM(values.widthM, values.heightM, values.surface);
        await apiFetch.savePlan({
          farmId: created.id,
          widthM: values.widthM,
          heightM: values.heightM,
          cellM,
          surface: values.surface,
          allowOutsideBeds: values.surface === 'outdoor',
          planting: {},
          ground: {},
          updatedAt: new Date().toISOString(),
        });
        qc.invalidateQueries({ queryKey: ['plan', created.id] });
        qc.invalidateQueries({ queryKey: ['site-plan', created.id] });
        qc.invalidateQueries({ queryKey: ['selected-environment', created.id] });

        const shouldFetchTerrain = values.surface === 'outdoor' && autoFetchTerrain && !flatBlankSandbox;
        if (shouldFetchTerrain) {
          setFetchingSite(true);
          const toastId = toast.loading('Fetching real 3D terrain, satellite imagery & treeline…');
          try {
            const siteResult = await fetchUsTerrainAndAerial(
              {
                farmId: created.id,
                lat: values.lat,
                lng: values.lng,
                widthM: values.widthM,
                heightM: values.heightM,
              },
              { signal: AbortSignal.timeout(28_000) },
            );
            if (siteResult.terrain) await saveTerrain(siteResult.terrain);
            if (siteResult.aerial) {
              await saveUnderlayBlobWithStatus(created.id, siteResult.aerial.blob, siteResult.aerial.meta);
            }
            if (siteResult.status === 'ok') {
              toast.success('Real terrain, satellite & landscape features ready!', { id: toastId });
            } else if (siteResult.status === 'partial') {
              toast.warning(`Created farm with partial site data (${siteResult.errors[0] ?? 'check connection'}).`, { id: toastId });
            } else {
              toast.warning('Created farm — terrain/satellite unavailable offline. Refresh anytime in Land Studio.', { id: toastId });
            }
          } catch {
            toast.warning('Created farm — terrain/satellite fetch timed out or offline. Refresh anytime in Land Studio.', { id: toastId });
          } finally {
            setFetchingSite(false);
          }

          if (openInWorld) {
            try {
              sessionStorage.setItem('ff-open-world-once', String(created.id));
            } catch {
              // Ignore storage restrictions in private/headless browsers.
            }
          }
        } else {
          toast.success('Garden created — start placing beds and plants!');
        }
        navigate(`/farms/${created.id}/map`);
      }
    } catch (e) {
      submittedRef.current = false; // failed save: let the user retry
      toast.error((e as Error).message);
    }
  });

  // Plot size rendered in the active unit system; stored internally in metres.
  const dimInput = (meters: number) =>
    units === 'imperial' ? +metersToFeet(meters).toFixed(1) : +meters.toFixed(2);
  const dimUnit = units === 'imperial' ? 'ft' : 'm';
  const dimFromInput = (value: number) => (units === 'imperial' ? feetToMeters(value) : value);

  if (isEdit && isLoading) {
    return (
      <div className="p-6 max-w-3xl mx-auto space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  const climateSummary = (() => {
    const frost = watchLastFrost && watchFirstFrost
      ? `Est. frost-free: ${monthDayLabel(watchLastFrost)} – ${monthDayLabel(watchFirstFrost)}`
      : 'Frost-free climate';
    const placePrefix = watchLocationLabel ? `${watchLocationLabel} · ` : '';
    return `${placePrefix}${frost} · ${watchSoil ?? 'loam'} soil`;
  })();

  return (
    <div className="p-6 max-w-3xl mx-auto space-y-5">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" aria-label="Back to dashboard" onClick={() => navigate('/')}>
          <ArrowLeft className="w-4 h-4" />
        </Button>
        <div>
          <h1 className="text-xl font-bold">{isEdit ? 'Edit Garden' : 'Add a Garden'}</h1>
          <p className="text-sm text-muted-foreground">
            {isEdit
              ? 'Update your garden details'
              : 'Pick a space, size it, and you are planting in about 30 seconds.'}
          </p>
        </div>
      </div>

      <form ref={formRef} onSubmit={submit} className="space-y-4" noValidate>
        {!isEdit && (
          <Card className="border-primary/30 bg-primary/5">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-primary" />
                Quick Start from Photo or Voice
                <Badge variant="secondary" className="text-[10px]">0 keys needed</Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 gap-1.5 bg-background"
                  disabled={quickPhotoBusy}
                  onClick={() => quickPhotoRef.current?.click()}
                >
                  {quickPhotoBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
                  Drop or pick yard/tent photo
                </Button>
                <input
                  ref={quickPhotoRef}
                  type="file"
                  accept="image/*,.heic,.heif"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) void handleQuickPhoto(file);
                  }}
                />
                <div className="flex flex-1 min-w-[220px] items-center gap-1.5">
                  <Input
                    value={quickNote}
                    onChange={(e) => setQuickNote(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void applyQuickNoteText(quickNote);
                      }
                    }}
                    placeholder='Or say/type: "4x4 grow tent in Portland with basil and tomatoes"'
                    className="h-8 text-xs bg-background"
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant={quickMicActive ? 'destructive' : 'outline'}
                    className="h-8 w-8 shrink-0 bg-background"
                    aria-label={quickMicActive ? 'Stop voice dictation' : 'Dictate garden setup'}
                    title={quickMicActive ? 'Stop listening' : 'Speak your garden setup'}
                    onClick={toggleQuickMic}
                  >
                    {quickMicActive ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="h-8 px-2.5 text-xs shrink-0"
                    disabled={!quickNote.trim()}
                    onClick={() => void applyQuickNoteText(quickNote)}
                  >
                    Fill
                  </Button>
                </div>
              </div>
              {quickPhotoBadge && (
                <div className="flex items-center gap-1.5 text-xs text-primary">
                  <Check className="h-3.5 w-3.5 shrink-0" />
                  <span>Photo EXIF: {quickPhotoBadge}</span>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Name your garden</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="name" className="text-xs">
                Garden name
              </Label>
              <Input
                id="name"
                className="h-8 text-sm"
                data-testid="input-farm-name"
                placeholder="e.g. Backyard Raised Beds, Balcony Greenhouse"
                {...form.register('name')}
              />
              {form.formState.errors.name && (
                <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="description" className="text-xs">
                Short note (optional)
              </Label>
              <Textarea
                id="description"
                className="text-sm min-h-[60px]"
                placeholder="Optional — anything worth remembering about this spot?"
                {...form.register('description')}
              />
            </div>
          </CardContent>
        </Card>

        {!isEdit && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">What kind of space?</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {SURFACE_OPTIONS.map((option) => {
                  const selected = watchSurface === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => applySurface(option.value)}
                      aria-pressed={selected}
                      className={`flex flex-col items-center gap-1 rounded-md border px-2 py-3 text-center text-xs transition-colors ${
                        selected
                          ? 'border-primary bg-primary/10 text-primary font-medium'
                          : 'border-border text-muted-foreground hover:border-primary/40 hover:bg-muted/50'
                      }`}
                    >
                      <option.icon className="w-4 h-4" />
                      <span className="leading-tight">{option.label}</span>
                      <span className="text-[10px] text-muted-foreground">
                        {formatDim(option.widthM, option.heightM, units)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        )}

        {!isEdit && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <Ruler className="w-4 h-4 text-primary" />
                Plot size
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="grid grid-cols-2 gap-3 flex-1 min-w-40">
                  <div className="space-y-1.5">
                    <Label htmlFor="widthM" className="text-xs">
                      Width ({dimUnit})
                    </Label>
                    <Input
                      id="widthM"
                      type="number"
                      step={watchSurface === 'outdoor' && watchWidthM >= 40 ? '1' : '0.25'}
                      min={dimInput(0.5)}
                      max={dimInput(activeMaxDimM)}
                      className="h-8 text-sm"
                      data-testid="input-width"
                      value={dimInput(watchWidthM)}
                      onChange={(e) => {
                        const raw = Number.parseFloat(e.target.value);
                        if (Number.isFinite(raw)) {
                          setDims(dimFromInput(raw), watchHeightM);
                        }
                        setDimsTouched(true);
                      }}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="heightM" className="text-xs">
                      Length ({dimUnit})
                    </Label>
                    <Input
                      id="heightM"
                      type="number"
                      step={watchSurface === 'outdoor' && watchHeightM >= 40 ? '1' : '0.25'}
                      min={dimInput(0.5)}
                      max={dimInput(activeMaxDimM)}
                      className="h-8 text-sm"
                      data-testid="input-length"
                      value={dimInput(watchHeightM)}
                      onChange={(e) => {
                        const raw = Number.parseFloat(e.target.value);
                        if (Number.isFinite(raw)) {
                          setDims(watchWidthM, dimFromInput(raw));
                        }
                        setDimsTouched(true);
                      }}
                    />
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs"
                  onClick={toggleUnits}
                  aria-label="Toggle measurement units"
                >
                  {units === 'imperial' ? 'ft' : 'm'} / {units === 'imperial' ? 'm' : 'ft'}
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  {watchSurface === 'tent' ? 'Grow tent sizes:' : 'Quick pick:'}
                </span>
                {(watchSurface === 'tent' ? TENT_PRESETS : watchSurface === 'outdoor' ? OUTDOOR_QUICK_SIZES : QUICK_SIZES).map((size) => {
                  const activePreset = Math.abs(watchWidthM - size.widthM) < 0.05 && Math.abs(watchHeightM - size.heightM) < 0.05;
                  return (
                    <button
                      key={size.label}
                      type="button"
                      onClick={() => {
                        setDims(size.widthM, size.heightM);
                        setDimsTouched(true);
                      }}
                      className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
                        activePreset
                          ? 'border-primary bg-primary/10 text-primary font-medium'
                          : 'border-border text-muted-foreground hover:border-primary/40 hover:bg-muted/50'
                      }`}
                    >
                      {watchSurface === 'tent'
                        ? `${size.label}${units === 'metric' ? ` (${formatDim(size.widthM, size.heightM, 'metric')})` : ''}`
                        : `${size.label} ${formatDim(size.widthM, size.heightM, units)}`}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">
                Editable parcel footprint: {formatArea(watchWidthM * watchHeightM, units)} · {Math.round(activeCellM * 100)} cm grid cells (max {activeMaxDimM} m per side)
              </p>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <MapPin className="w-4 h-4 text-primary" />
              Location
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="place-search" className="text-xs">Place search</Label>
              <div className="flex flex-wrap gap-2">
                <div className="relative flex-1 min-w-[180px]">
                  <Search className="absolute left-2 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                  <Input
                    id="place-search"
                    value={placeQuery}
                    onChange={(e) => setPlaceQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        runPlaceSearch();
                      }
                    }}
                    placeholder="Town, city, or region"
                    className="h-8 pl-7 text-sm"
                  />
                </div>
                <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5" onClick={runPlaceSearch} disabled={placeLoading}>
                  {placeLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                  Search
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5"
                  onClick={() => void handleUseMyLocation()}
                  disabled={locatingGps}
                  data-testid="btn-use-my-location"
                >
                  {locatingGps ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LocateFixed className="h-3.5 w-3.5" />}
                  Use my location
                </Button>
              </div>
              {placeResults.length > 0 && (
                <div className="rounded-md border border-border bg-background p-1">
                  {placeResults.map((place) => (
                    <button
                      key={place.id}
                      type="button"
                      onClick={() => applyPlace(place)}
                      className="block w-full rounded-sm px-2 py-1.5 text-left text-sm hover:bg-muted"
                    >
                      <span className="font-medium">{place.name}</span>
                      <span className="text-muted-foreground">
                        {place.admin1 ? `, ${place.admin1}` : ''}{place.country ? `, ${place.country}` : ''}
                        {place.elevation !== null ? ` · ${Math.round(place.elevation)} m` : ''}
                      </span>
                    </button>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/60 px-2 py-1.5 text-xs text-muted-foreground">
                <span>{climateSummary}</span>
                {hydratingLocal ? (
                  <span className="flex items-center gap-1 text-[11px] text-primary">
                    <Loader2 className="h-3 w-3 animate-spin" /> Loading local ERA5 &amp; soil…
                  </span>
                ) : localDataBadge ? (
                  <Badge variant="secondary" className="text-[10px] font-normal">
                    {localDataBadge}
                  </Badge>
                ) : null}
              </div>

              <ParcelMapPicker
                lat={Number.isFinite(watchLat) ? watchLat : 45.5231}
                lng={Number.isFinite(watchLng) ? watchLng : -122.6765}
                widthM={watchWidthM}
                heightM={watchHeightM}
                maxDimM={activeMaxDimM}
                units={units}
                onChangeLocation={(next) => {
                  form.setValue('lat', Number(next.lat.toFixed(6)));
                  form.setValue('lng', Number(next.lng.toFixed(6)));
                  if (next.label !== undefined) {
                    form.setValue('locationLabel', next.label);
                    setPlaceQuery(next.label);
                  } else {
                    form.setValue('locationLabel', '');
                  }
                  if (next.elevationM !== undefined && next.elevationM !== null) {
                    form.setValue('elevationM', Math.round(next.elevationM));
                  }
                  applyFrostEstimate(next.lat, next.elevationM ?? form.getValues('elevationM') ?? 0);
                  hydrateLocationFromServices(next.lat, next.lng);
                }}
                onChangeDimensions={(w, h) => {
                  setDims(w, h);
                  setDimsTouched(true);
                }}
                onSelectPreset={handleSelectClimatePreset}
              />

              {!isEdit && watchSurface === 'outdoor' && (
                <div className="space-y-2 rounded-md border border-border/80 bg-muted/25 p-3 text-xs">
                  <label className="flex cursor-pointer items-center gap-2 font-medium text-foreground">
                    <input
                      type="checkbox"
                      checked={flatBlankSandbox}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setFlatBlankSandbox(checked);
                        if (checked) setAutoFetchTerrain(false);
                        else setAutoFetchTerrain(true);
                      }}
                      className="h-3.5 w-3.5 accent-primary"
                    />
                    <span>Flat Blank Sandbox (skip terrain fetch)</span>
                  </label>
                  <label className={`flex cursor-pointer items-center gap-2 ${flatBlankSandbox ? 'opacity-50' : 'text-foreground'}`}>
                    <input
                      type="checkbox"
                      checked={autoFetchTerrain && !flatBlankSandbox}
                      disabled={flatBlankSandbox}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setAutoFetchTerrain(checked);
                        if (!checked) setOpenInWorld(false);
                      }}
                      className="h-3.5 w-3.5 accent-primary"
                    />
                    <span>Fetch real 3D terrain, satellite &amp; treeline on create</span>
                  </label>
                  <label className={`flex cursor-pointer items-center gap-2 ${!autoFetchTerrain || flatBlankSandbox ? 'opacity-50' : 'text-foreground'}`}>
                    <input
                      type="checkbox"
                      checked={openInWorld && autoFetchTerrain && !flatBlankSandbox}
                      disabled={!autoFetchTerrain || flatBlankSandbox}
                      onChange={(e) => setOpenInWorld(e.target.checked)}
                      className="h-3.5 w-3.5 accent-primary"
                    />
                    <span>Open directly in 3D World</span>
                  </label>
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <details className="group rounded-md border border-border bg-card" {...(isEdit ? { open: true } : {})}>
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
            Customize coordinates, soil &amp; frost dates
            <span className="text-xs text-muted-foreground group-open:hidden">Show</span>
            <span className="hidden text-xs text-muted-foreground group-open:inline">Hide</span>
          </summary>
          <div className="space-y-3 border-t border-border px-4 py-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="lat" className="text-xs">
                  Latitude
                </Label>
                <Input
                  id="lat"
                  type="number"
                  step="0.0001"
                  className="h-8 text-sm"
                  aria-invalid={form.formState.errors.lat ? true : undefined}
                  data-testid="input-lat"
                  {...form.register('lat', { onChange: () => form.setValue('locationLabel', '') })}
                />
                {form.formState.errors.lat && (
                  <p className="text-xs text-destructive">{form.formState.errors.lat.message}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lng" className="text-xs">
                  Longitude
                </Label>
                <Input
                  id="lng"
                  type="number"
                  step="0.0001"
                  className="h-8 text-sm"
                  aria-invalid={form.formState.errors.lng ? true : undefined}
                  data-testid="input-lng"
                  {...form.register('lng', { onChange: () => form.setValue('locationLabel', '') })}
                />
                {form.formState.errors.lng && (
                  <p className="text-xs text-destructive">{form.formState.errors.lng.message}</p>
                )}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="elevationM" className="text-xs">
                  Elevation (m)
                </Label>
                <Input
                  id="elevationM"
                  type="number"
                  step="1"
                  className="h-8 text-sm"
                  {...form.register('elevationM')}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Soil type</Label>
                <Select
                  value={form.watch('soilType') ?? 'loam'}
                  onValueChange={(v) => form.setValue('soilType', v as SoilType)}
                >
                  <SelectTrigger className="h-8 text-sm" aria-label="Soil type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {soilTypes.map((s) => (
                      <SelectItem key={s} value={s} className="capitalize">
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="lastFrost" className="text-xs">
                  Last spring frost
                </Label>
                <Input id="lastFrost" placeholder="MM-DD" className="h-8 text-sm" {...form.register('lastFrost')} />
                {form.formState.errors.lastFrost && (
                  <p className="text-xs text-destructive">{form.formState.errors.lastFrost.message}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="firstFrost" className="text-xs">
                  First fall frost
                </Label>
                <Input id="firstFrost" placeholder="MM-DD" className="h-8 text-sm" {...form.register('firstFrost')} />
                {form.formState.errors.firstFrost && (
                  <p className="text-xs text-destructive">{form.formState.errors.firstFrost.message}</p>
                )}
              </div>
            </div>
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">
                Estimated from latitude or external climate normals, not measured site frost dates; edit or leave blank for frost-free climates.
              </p>
              <Button type="button" variant="outline" size="sm" className="h-8 whitespace-nowrap" onClick={() => applyFrostEstimate()}>
                Estimate from latitude
              </Button>
            </div>
          </div>
        </details>

        <div className="flex gap-2">
          <Button
            type="submit"
            className="gap-1.5"
            disabled={form.formState.isSubmitting || fetchingSite}
            data-testid="btn-save-farm"
          >
            {fetchingSite ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            {fetchingSite ? 'Fetching terrain…' : form.formState.isSubmitting ? 'Saving…' : isEdit ? 'Save changes' : 'Create garden'}
          </Button>
          <Button type="button" variant="outline" onClick={() => navigate('/')}>
            Cancel
          </Button>
        </div>
      </form>
    </div>
  );
}
