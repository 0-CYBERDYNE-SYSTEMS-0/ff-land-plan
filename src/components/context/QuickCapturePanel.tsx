import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Camera,
  Check,
  ChevronDown,
  Download,
  Eye,
  FileSpreadsheet,
  KeyRound,
  Layers,
  Loader2,
  MapPin,
  Mic,
  MicOff,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { apiFetch } from '@/lib/api';
import {
  clearByokConfig,
  DEFAULT_BYOK_MODELS,
  extractContextWithAi,
  extractPhotoContext,
  getByokConfig,
  parseFarmerNote,
  saveByokConfig,
  type ByokAiConfig,
  type ByokProvider,
  type ParsedGardenContext,
  type PhotoContextResult,
} from '@/lib/contextCapture';
import { TWIN_ENABLED } from '@/lib/featureFlags';
import { formatLocationLabel } from '@/lib/geolocation';
import {
  guessObservationMetric,
  guessObservationUnit,
  mapObservationCsv,
  observationMetricLabel,
  parseObservationCsv,
  type ObservationCsvMetricColumn,
  type ParsedObservationCsv,
} from '@/lib/observationCsv';
import {
  detectSensorCsvPreset,
  enrichObservationsWithVpd,
  type DetectedSensorCsvPreset,
  type SoilLabSnapshot,
} from '@/lib/sensorCsvPresets';
import { deriveSoilType } from '@/lib/soil';
import {
  deleteCapturedPhoto,
  deleteVoiceNote,
  listCapturedPhotos,
  listVoiceNotes,
  saveCapturedPhoto,
  saveVoiceNote,
  type CapturedPhotoRecord,
  type VoiceNoteRecord,
} from '@/lib/underlayStore';
import { cn } from '@/lib/utils';
import type { Crop, Observation, SoilType } from '@/types';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike | undefined;
  };
}

interface SpeechRecognitionInstanceLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstanceLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export interface AppliedLocationPatch {
  lat: number;
  lng: number;
  elevationM?: number | null;
  city?: string | null;
  region?: string | null;
  country?: string | null;
  hardinessZone?: string | null;
  lastFrost?: string | null;
  firstFrost?: string | null;
  soilType?: SoilType | null;
  soilLabel?: string | null;
}

export interface QuickCapturePanelProps {
  farmId?: number;
  environmentId?: string;
  crops: Crop[];
  defaultTab?: 'photo' | 'voice' | 'csv';
  onClose?: () => void;
  onApplyLocation?: (patch: AppliedLocationPatch) => void;
  onApplyParsedContext?: (ctx: ParsedGardenContext) => void;
  onApplySoilLab?: (snapshot: SoilLabSnapshot) => void;
  onTracePhoto?: (file: File) => void;
  onObservationsImported?: (count: number) => void;
}

const PROVIDER_LABELS: Record<ByokProvider, string> = {
  gemini: 'Google Gemini',
  openrouter: 'OpenRouter',
  anthropic: 'Anthropic Claude',
  openai: 'OpenAI',
  ollama: 'Local Ollama (No key)',
};

const SURFACE_LABELS: Record<string, string> = {
  outdoor: 'Backyard / Outdoor',
  greenhouse: 'Greenhouse',
  hoophouse: 'Hoophouse',
  tent: 'Grow Tent',
  indoor: 'Indoor Grow Room',
  warehouse: 'Vertical Warehouse',
};

function isImageFile(file: File): boolean {
  return file.type.startsWith('image/') || /\.(?:jpe?g|png|webp|heic|heif|gif|bmp)$/i.test(file.name);
}

function isCsvFile(file: File): boolean {
  return file.type.includes('csv') || /\.csv$/i.test(file.name);
}

export function QuickCapturePanel({
  farmId,
  environmentId,
  crops,
  defaultTab = 'photo',
  onClose,
  onApplyLocation,
  onApplyParsedContext,
  onApplySoilLab,
  onTracePhoto,
  onObservationsImported,
}: QuickCapturePanelProps) {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'photo' | 'voice' | 'csv'>(defaultTab);
  const [draggingOver, setDraggingOver] = useState(false);

  // --- Photo / EXIF state ---
  const activeFarmIdRef = useRef(farmId);
  activeFarmIdRef.current = farmId;
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [photoLoading, setPhotoLoading] = useState(false);
  const [photoContext, setPhotoContext] = useState<PhotoContextResult | null>(null);
  const [savingPhotoAction, setSavingPhotoAction] = useState(false);
  const [savedPhotos, setSavedPhotos] = useState<CapturedPhotoRecord[]>([]);
  const [savedPhotoUrls, setSavedPhotoUrls] = useState<Record<string, string>>({});
  const [brokenPhotoIds, setBrokenPhotoIds] = useState<Set<string>>(new Set());
  const [viewingPhotoId, setViewingPhotoId] = useState<string | null>(null);

  // --- Voice / Note state ---
  const [noteText, setNoteText] = useState('');
  const [interimText, setInterimText] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [recordedAudioBlob, setRecordedAudioBlob] = useState<Blob | null>(null);
  const [aiOverrideContext, setAiOverrideContext] = useState<ParsedGardenContext | null>(null);
  const [excludedObsIndices, setExcludedObsIndices] = useState<Set<number>>(new Set());
  const [excludedCropIds, setExcludedCropIds] = useState<Set<number>>(new Set());
  const [savingNoteObs, setSavingNoteObs] = useState(false);
  const [voiceNotes, setVoiceNotes] = useState<VoiceNoteRecord[]>([]);
  const recordingRef = useRef(false);
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // --- Sensor / Soil CSV state ---
  const csvInputRef = useRef<HTMLInputElement>(null);
  const [csvFilename, setCsvFilename] = useState('');
  const [parsedCsv, setParsedCsv] = useState<ParsedObservationCsv | null>(null);
  const [csvPreset, setCsvPreset] = useState<DetectedSensorCsvPreset | null>(null);
  const [csvDateCol, setCsvDateCol] = useState(0);
  const [csvTimeCol, setCsvTimeCol] = useState<number | undefined>(undefined);
  const [csvDateOrder, setCsvDateOrder] = useState<'auto' | 'mdy' | 'dmy'>('auto');
  const [csvMetricCols, setCsvMetricCols] = useState<ObservationCsvMetricColumn[]>([]);
  const [deriveVpd, setDeriveVpd] = useState(true);
  const [importingCsv, setImportingCsv] = useState(false);

  // --- Optional BYOK AI state ---
  const [aiSectionOpen, setAiSectionOpen] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [savedByok, setSavedByok] = useState<ByokAiConfig | null>(() => getByokConfig());
  const [aiProvider, setAiProvider] = useState<ByokProvider>(() => savedByok?.provider ?? 'gemini');
  const [aiModel, setAiModel] = useState<string>(() => savedByok?.model ?? DEFAULT_BYOK_MODELS.gemini);
  const [aiApiKey, setAiApiKey] = useState<string>(() => savedByok?.apiKey ?? '');
  const [aiBaseUrl, setAiBaseUrl] = useState<string>(() => savedByok?.baseUrl ?? '');

  const speechSupported = useMemo(() => getSpeechRecognitionCtor() !== null, []);

  // Cleanup preview object URL & active recording on unmount.
  useEffect(() => () => {
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
  }, [photoPreviewUrl]);

  useEffect(() => () => {
    recordingRef.current = false;
    try { recognitionRef.current?.stop(); } catch { /* ignore */ }
    try { mediaRecorderRef.current?.stop(); } catch { /* ignore */ }
    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  // Load saved voice notes & photos for this farm.
  useEffect(() => {
    if (!farmId) {
      setVoiceNotes([]);
      setSavedPhotos([]);
      setViewingPhotoId(null);
      return;
    }
    let cancelled = false;
    void listVoiceNotes(farmId).then((notes) => {
      if (!cancelled) setVoiceNotes(notes);
    }).catch(() => undefined);
    void listCapturedPhotos(farmId).then((photos) => {
      if (!cancelled) {
        setSavedPhotos(photos);
        setBrokenPhotoIds(new Set());
      }
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [farmId]);

  // Maintain and cleanly revoke object URLs for saved photo thumbnails.
  useEffect(() => {
    const nextUrls: Record<string, string> = {};
    for (const photo of savedPhotos) {
      try {
        nextUrls[photo.id] = URL.createObjectURL(photo.blob);
      } catch {
        // Unreadable blob — fallback icon renders cleanly.
      }
    }
    setSavedPhotoUrls(nextUrls);
    return () => {
      for (const url of Object.values(nextUrls)) {
        URL.revokeObjectURL(url);
      }
    };
  }, [savedPhotos]);

  // Allow Escape to close the saved photo preview modal.
  useEffect(() => {
    if (!viewingPhotoId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setViewingPhotoId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewingPhotoId]);

  // --- Photo handlers ---
  const handlePhotoFile = useCallback(async (file: File) => {
    setActiveTab('photo');
    setPhotoFile(file);
    setPhotoPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
    setPhotoLoading(true);
    setPhotoContext(null);
    try {
      const ctx = await extractPhotoContext(file);
      setPhotoContext(ctx);
      if (ctx.hasGps) {
        toast.success(
          ctx.location?.place?.displayLabel
            ? `Photo GPS matched: ${ctx.location.place.displayLabel}`
            : 'Photo GPS & external site estimates loaded',
        );
      } else {
        toast.info('Photo loaded (no GPS metadata in image — you can still trace it on the 2D Blueprint).');
      }
    } finally {
      setPhotoLoading(false);
    }
  }, []);

  const applyPhotoLocationToFarm = async () => {
    if (!photoContext?.hasGps || photoContext.latitude === null || photoContext.longitude === null) return;
    const loc = photoContext.location;
    const patch: AppliedLocationPatch = {
      lat: Number(photoContext.latitude.toFixed(5)),
      lng: Number(photoContext.longitude.toFixed(5)),
      elevationM: photoContext.altitudeM,
      city: loc?.place?.city ?? null,
      region: loc?.place?.region ?? null,
      country: loc?.place?.country ?? null,
      hardinessZone: loc?.hardinessZone ?? null,
      lastFrost: loc?.climateNormals?.lastFrost ?? null,
      firstFrost: loc?.climateNormals?.firstFrost ?? null,
      soilType: loc?.soilProfile?.soilType ?? null,
      soilLabel: loc?.soilProfile?.name ?? null,
    };
    if (onApplyLocation) {
      onApplyLocation(patch);
      toast.success('Applied photo location, frost window & soil profile');
      return;
    }
    if (!farmId) return;
    setSavingPhotoAction(true);
    try {
      const locationLabel = formatLocationLabel({
        city: patch.city,
        region: patch.region,
        country: patch.country,
      });
      await apiFetch.updateFarm(farmId, {
        lat: patch.lat,
        lng: patch.lng,
        ...(locationLabel ? { locationLabel } : {}),
        ...(patch.elevationM !== null && patch.elevationM !== undefined ? { elevationM: patch.elevationM } : {}),
        ...(patch.lastFrost !== undefined ? { lastFrost: patch.lastFrost } : {}),
        ...(patch.firstFrost !== undefined ? { firstFrost: patch.firstFrost } : {}),
        ...(patch.soilType ? { soilType: patch.soilType } : {}),
      });
      await queryClient.invalidateQueries({ queryKey: ['farms'] });
      await queryClient.invalidateQueries({ queryKey: ['farms', farmId] });
      await queryClient.invalidateQueries({ queryKey: ['farm', farmId] });
      await queryClient.invalidateQueries({ queryKey: ['weather', farmId] });
      await queryClient.invalidateQueries({ queryKey: ['forecast', farmId] });
      await queryClient.invalidateQueries({ queryKey: ['weather-history', farmId] });
      await queryClient.invalidateQueries({ queryKey: ['alerts', farmId] });
      toast.success('Updated farm location, frost dates & soil from photo');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update farm.');
    } finally {
      setSavingPhotoAction(false);
    }
  };

  const savePhotoToLog = async () => {
    if (!farmId || !photoFile) return;
    const targetFarmId = farmId;
    const filename = photoFile.name;
    setSavingPhotoAction(true);
    try {
      const id = `photo:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const saved = await saveCapturedPhoto(targetFarmId, {
        id,
        createdAt: photoContext?.capturedAt ?? new Date().toISOString(),
        filename,
        blob: photoFile,
        ...(photoContext?.latitude !== null && photoContext?.latitude !== undefined ? { latitude: photoContext.latitude } : {}),
        ...(photoContext?.longitude !== null && photoContext?.longitude !== undefined ? { longitude: photoContext.longitude } : {}),
      });
      const { persisted, storage: _storage, ...record } = saved;
      void _storage;
      if (activeFarmIdRef.current === targetFarmId) {
        setSavedPhotos((prev) => [record, ...prev.filter((item) => item.id !== record.id)]);
      }
      if (persisted) {
        toast.success(`Saved “${filename}” to local farm photo log (this browser only; excluded from JSON backups).`);
      } else {
        toast.warning(`Saved “${filename}” for this session only — browser media storage is full or unavailable. Download it to keep a copy.`);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save photo locally.');
    } finally {
      setSavingPhotoAction(false);
    }
  };

  const downloadSavedPhoto = (photo: CapturedPhotoRecord) => {
    const existingUrl = savedPhotoUrls[photo.id];
    const url = existingUrl ?? URL.createObjectURL(photo.blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = photo.filename || `${photo.id}.jpg`;
    document.body.append(link);
    link.click();
    link.remove();
    if (!existingUrl) window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const traceSavedPhoto = (photo: CapturedPhotoRecord) => {
    if (!onTracePhoto) return;
    const file = new File([photo.blob], photo.filename || 'trace-photo.jpg', {
      type: photo.blob.type || 'image/jpeg',
    });
    setViewingPhotoId(null);
    onTracePhoto(file);
  };

  const removeSavedPhoto = async (photo: CapturedPhotoRecord) => {
    await deleteCapturedPhoto(photo.id);
    setSavedPhotos((prev) => prev.filter((item) => item.id !== photo.id));
    setViewingPhotoId((current) => (current === photo.id ? null : current));
    toast.info(`Deleted “${photo.filename}” from local photo log`);
  };

  // --- Voice / Note handlers ---
  const parsedNote = useMemo<ParsedGardenContext>(() => {
    if (aiOverrideContext) return aiOverrideContext;
    return parseFarmerNote(`${noteText} ${interimText}`.trim(), crops);
  }, [aiOverrideContext, crops, interimText, noteText]);

  const activeParsedContext = useMemo<ParsedGardenContext>(() => ({
    ...parsedNote,
    mentionedCrops: parsedNote.mentionedCrops.filter((c) => !excludedCropIds.has(c.cropId)),
    observations: parsedNote.observations.filter((_, idx) => !excludedObsIndices.has(idx)),
  }), [excludedCropIds, excludedObsIndices, parsedNote]);

  const stopRecording = useCallback(() => {
    recordingRef.current = false;
    setIsRecording(false);
    setInterimText('');
    try { recognitionRef.current?.stop(); } catch { /* ignore */ }
    recognitionRef.current = null;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try { mediaRecorderRef.current.stop(); } catch { /* ignore */ }
    }
    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    mediaStreamRef.current = null;
  }, []);

  const startRecording = useCallback(async () => {
    const SpeechCtor = getSpeechRecognitionCtor();
    if (!SpeechCtor) {
      toast.info('Live speech recognition is unavailable in this browser — type or paste your note below.');
      return;
    }
    setAiOverrideContext(null);
    setRecordedAudioBlob(null);
    recordingRef.current = true;
    setIsRecording(true);

    // Optional MediaRecorder audio backup alongside Web Speech API.
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!recordingRef.current) {
          stream.getTracks().forEach((t) => t.stop());
        } else {
          mediaStreamRef.current = stream;
          audioChunksRef.current = [];
          const recorder = new MediaRecorder(stream);
          recorder.ondataavailable = (event) => {
            if (event.data.size > 0) audioChunksRef.current.push(event.data);
          };
          recorder.onstop = () => {
            if (audioChunksRef.current.length > 0) {
              setRecordedAudioBlob(new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' }));
            }
          };
          recorder.start();
          mediaRecorderRef.current = recorder;
        }
      } catch {
        // Audio backup is best-effort; SpeechRecognition still works without it.
      }
    }

    const startSpeechSession = () => {
      if (!recordingRef.current) return;
      const recognition = new SpeechCtor();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = navigator.language || 'en-US';
      recognition.onresult = (event) => {
        let finalized = '';
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          const text = result?.[0]?.transcript ?? '';
          if (result?.isFinal) finalized += `${text} `;
          else interim += text;
        }
        if (finalized.trim()) {
          setNoteText((prev) => (prev.trim() ? `${prev.trim()} ${finalized.trim()}` : finalized.trim()));
        }
        setInterimText(interim.trim());
      };
      recognition.onerror = (event) => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          toast.error('Microphone permission denied.');
          stopRecording();
        }
      };
      recognition.onend = () => {
        if (recordingRef.current) {
          // Auto-restart while recording so long dictations never silently stop.
          window.setTimeout(startSpeechSession, 120);
        }
      };
      recognitionRef.current = recognition;
      try {
        recognition.start();
      } catch {
        stopRecording();
      }
    };

    startSpeechSession();
  }, [stopRecording]);

  const saveParsedNoteObservations = async () => {
    if (!farmId) return;
    const obsToSave = activeParsedContext.observations;
    if (obsToSave.length === 0) return;
    setSavingNoteObs(true);
    try {
      let saved = 0;
      for (const obs of obsToSave) {
        await apiFetch.addObservation({
          farmId,
          ...(environmentId ? { environmentId } : {}),
          metric: obs.metric,
          value: obs.value,
          unit: obs.unit,
          date: obs.date,
          source: 'manual',
        });
        saved += 1;
      }
      await queryClient.invalidateQueries({ queryKey: ['observations', farmId] });
      onObservationsImported?.(saved);
      toast.success(`Saved ${saved} observation${saved === 1 ? '' : 's'} from note`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save observations (enable Twin observations if off).');
    } finally {
      setSavingNoteObs(false);
    }
  };

  const handleSaveVoiceNote = async () => {
    if (!farmId || !noteText.trim()) return;
    const summaryParts: string[] = [];
    if (activeParsedContext.surface) summaryParts.push(SURFACE_LABELS[activeParsedContext.surface] ?? activeParsedContext.surface);
    if (activeParsedContext.dimensionsM) summaryParts.push(`${activeParsedContext.dimensionsM.widthM}×${activeParsedContext.dimensionsM.heightM} m`);
    if (activeParsedContext.mentionedCrops.length > 0) summaryParts.push(activeParsedContext.mentionedCrops.map((c) => c.name).join(', '));
    if (activeParsedContext.observations.length > 0) summaryParts.push(`${activeParsedContext.observations.length} obs`);
    if (activeParsedContext.interventions.length > 0) summaryParts.push(`${activeParsedContext.interventions.length} action(s)`);

    const saved = await saveVoiceNote(farmId, {
      id: `note:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
      transcript: noteText.trim(),
      ...(recordedAudioBlob ? { audioBlob: recordedAudioBlob } : {}),
      ...(summaryParts.length > 0 ? { parsedSummary: summaryParts.join(' · ') } : {}),
    });
    const { persisted, storage: _storage, ...noteRecord } = saved;
    void _storage;
    setVoiceNotes((prev) => [noteRecord, ...prev]);
    setRecordedAudioBlob(null);
    if (persisted) {
      toast.success('Voice note saved locally (this browser only; excluded from JSON backups).');
    } else {
      toast.warning('Voice note saved for this session only — browser media storage is full or unavailable.');
    }
  };

  // --- CSV handlers ---
  const handleCsvFile = useCallback(async (file: File) => {
    setActiveTab('csv');
    try {
      const text = await file.text();
      const parsed = parseObservationCsv(text);
      const preset = detectSensorCsvPreset(parsed);
      setCsvFilename(file.name);
      setParsedCsv(parsed);
      setCsvPreset(preset);

      if (preset && preset.kind === 'timeseries') {
        setCsvDateCol(preset.dateColumn);
        setCsvTimeCol(preset.timeColumn);
        setCsvDateOrder(preset.dateOrder);
        setCsvMetricCols(preset.metricColumns);
        toast.success(`Detected ${preset.label}`);
      } else if (preset && preset.kind === 'soil-lab') {
        setCsvDateCol(-1);
        setCsvTimeCol(undefined);
        setCsvDateOrder('auto');
        setCsvMetricCols([]);
        toast.success(`Detected ${preset.label}`);
      } else {
        const dateIndex = Math.max(0, parsed.headers.findIndex((h) => /date|time|timestamp/i.test(h)));
        const timeIndex = parsed.headers.findIndex((h, idx) => idx !== dateIndex && /^time(?:\s|$)/i.test(h.trim()));
        setCsvDateCol(dateIndex);
        setCsvTimeCol(timeIndex >= 0 ? timeIndex : undefined);
        setCsvDateOrder('auto');
        setCsvMetricCols(
          parsed.headers.flatMap((header, column) => {
            if (column === dateIndex || column === timeIndex) return [];
            const guessed = guessObservationMetric(header);
            return guessed ? [{ column, metric: guessed, unit: guessObservationUnit(header, guessed) }] : [];
          }),
        );
      }
    } catch (error) {
      setParsedCsv(null);
      setCsvPreset(null);
      setCsvFilename(file.name);
      toast.error(error instanceof Error ? error.message : 'Could not parse CSV file.');
    }
  }, []);

  const canDeriveCsvVpd = useMemo(() => {
    const hasTemp = csvMetricCols.some((c) => c.metric === 'airTempC');
    const hasRh = csvMetricCols.some((c) => c.metric === 'rhPct');
    const hasVpd = csvMetricCols.some((c) => c.metric === 'vpdKPa');
    return hasTemp && hasRh && !hasVpd;
  }, [csvMetricCols]);

  const mappedCsvResult = useMemo(() => {
    if (!parsedCsv || csvPreset?.kind === 'soil-lab' || csvDateCol < 0 || csvMetricCols.length === 0) return null;
    try {
      const base = mapObservationCsv(parsedCsv, farmId ?? 0, {
        dateColumn: csvDateCol,
        ...(csvTimeCol !== undefined ? { timeColumn: csvTimeCol } : {}),
        dateOrder: csvDateOrder,
        ...(environmentId ? { environmentId } : {}),
        metricColumns: csvMetricCols,
      });
      const observations = canDeriveCsvVpd && deriveVpd
        ? enrichObservationsWithVpd(base.observations)
        : base.observations;
      return { ...base, observations };
    } catch (error) {
      return {
        observations: [] as Omit<Observation, 'id'>[],
        errors: [error instanceof Error ? error.message : 'Incomplete CSV mapping.'],
        skippedValues: 0,
      };
    }
  }, [canDeriveCsvVpd, csvDateCol, csvDateOrder, csvMetricCols, csvTimeCol, deriveVpd, environmentId, farmId, parsedCsv, csvPreset?.kind]);

  const handleImportCsvObservations = async () => {
    if (!farmId || !mappedCsvResult || mappedCsvResult.observations.length === 0) return;
    setImportingCsv(true);
    try {
      let saved = 0;
      let failed = 0;
      const rows = mappedCsvResult.observations;
      for (let i = 0; i < rows.length; i += 25) {
        const batch = await Promise.allSettled(rows.slice(i, i + 25).map((obs) =>
          apiFetch.addObservation({
            ...obs,
            evidenceOrigin: obs.evidenceOrigin === 'synthetic' || obs.evidenceOrigin === 'reference-model'
              ? obs.evidenceOrigin
              : 'unknown',
          }),
        ));
        saved += batch.filter((r) => r.status === 'fulfilled').length;
        failed += batch.filter((r) => r.status === 'rejected').length;
      }
      await queryClient.invalidateQueries({ queryKey: ['observations', farmId] });
      onObservationsImported?.(saved);
      if (saved > 0) {
        toast.success(`Imported ${saved} observation${saved === 1 ? '' : 's'}${failed ? ` (${failed} failed)` : ''}`);
      } else {
        toast.error('Could not save observations. Make sure Twin observations are enabled.');
      }
    } finally {
      setImportingCsv(false);
    }
  };

  const handleApplySoilLab = async () => {
    const snap = csvPreset?.soilLabSnapshot;
    if (!snap) return;
    if (onApplySoilLab) {
      onApplySoilLab(snap);
      toast.success('Applied soil lab values');
      return;
    }
    if (!farmId) return;
    const derivedTexture = snap.sandPct !== undefined && snap.siltPct !== undefined && snap.clayPct !== undefined
      ? deriveSoilType({ sandPct: snap.sandPct, siltPct: snap.siltPct, clayPct: snap.clayPct })
      : null;
    try {
      const farm = await apiFetch.getFarm(farmId);
      const parts = [
        snap.ph !== undefined ? `pH ${snap.ph}` : null,
        snap.organicMatterPct !== undefined ? `OM ${snap.organicMatterPct}%` : null,
        snap.cecCmolKg !== undefined ? `CEC ${snap.cecCmolKg}` : null,
        snap.pPpm !== undefined ? `P ${snap.pPpm} ppm` : null,
        snap.kPpm !== undefined ? `K ${snap.kPpm} ppm` : null,
      ].filter(Boolean);
      const labNote = `${snap.labLabel}: ${parts.join(', ')}`;
      const nextDesc = farm.description ? `${farm.description}\n${labNote}` : labNote;
      await apiFetch.updateFarm(farmId, {
        ...(derivedTexture ? { soilType: derivedTexture } : {}),
        description: nextDesc,
      });
      await queryClient.invalidateQueries({ queryKey: ['farms'] });
      await queryClient.invalidateQueries({ queryKey: ['farm', farmId] });
      toast.success('Applied soil lab snapshot to farm');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update farm soil.');
    }
  };

  // --- BYOK AI handlers ---
  const handleSaveByok = () => {
    const next: ByokAiConfig = {
      provider: aiProvider,
      apiKey: aiApiKey.trim(),
      model: aiModel.trim() || DEFAULT_BYOK_MODELS[aiProvider],
      ...(aiBaseUrl.trim() ? { baseUrl: aiBaseUrl.trim() } : {}),
    };
    saveByokConfig(next);
    setSavedByok(next);
    toast.success(`Saved ${PROVIDER_LABELS[aiProvider]} settings locally`);
  };

  const handleClearByok = () => {
    clearByokConfig();
    setSavedByok(null);
    setAiApiKey('');
    toast.info('Cleared local AI settings');
  };

  const runByokScan = async (includePhoto: boolean) => {
    if (!savedByok) {
      setAiSectionOpen(true);
      toast.info('Configure an optional provider below to run AI extraction.');
      return;
    }
    setAiBusy(true);
    try {
      const result = await extractContextWithAi({
        text: noteText,
        photo: includePhoto ? photoFile : null,
        crops,
        config: savedByok,
      });
      setAiOverrideContext(result);
      setExcludedObsIndices(new Set());
      setExcludedCropIds(new Set());
      setActiveTab('voice');
      toast.success('AI extraction complete — review chips below before applying');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'AI extraction failed.');
    } finally {
      setAiBusy(false);
    }
  };

  // --- Panel-wide Drag & Drop ---
  const onDropFile = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDraggingOver(false);
    const file = event.dataTransfer.files?.[0];
    if (!file) return;
    if (isCsvFile(file)) {
      void handleCsvFile(file);
    } else if (isImageFile(file)) {
      void handlePhotoFile(file);
    } else {
      toast.error('Drop a photo (JPEG/PNG/HEIC) or sensor/soil CSV file.');
    }
  };

  return (
    <Card
      className={cn(
        'border-primary/30 shadow-md transition-colors',
        draggingOver && 'border-primary bg-primary/5 ring-2 ring-primary/30',
      )}
      onDragOver={(e) => {
        e.preventDefault();
        setDraggingOver(true);
      }}
      onDragLeave={() => setDraggingOver(false)}
      onDrop={onDropFile}
      data-testid="quick-capture-panel"
    >
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" />
            <CardTitle className="text-sm">Quick Context Capture</CardTitle>
            <Badge variant="secondary" className="text-[10px]">0 keys needed · optional lookups</Badge>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="hidden text-[11px] text-muted-foreground sm:inline">Drop a photo or CSV anywhere</span>
            {onClose && (
              <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={onClose} aria-label="Close Quick Capture">
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>
        <div className="mt-2 grid grid-cols-3 gap-1 rounded-md border border-border bg-muted/40 p-1" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'photo'}
            onClick={() => setActiveTab('photo')}
            className={cn(
              'flex items-center justify-center gap-1.5 rounded px-2 py-1.5 text-xs font-medium transition-colors',
              activeTab === 'photo' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Camera className="h-3.5 w-3.5" /> Photo / EXIF
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'voice'}
            onClick={() => setActiveTab('voice')}
            className={cn(
              'flex items-center justify-center gap-1.5 rounded px-2 py-1.5 text-xs font-medium transition-colors',
              activeTab === 'voice' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Mic className="h-3.5 w-3.5" /> Voice / Note
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'csv'}
            onClick={() => setActiveTab('csv')}
            className={cn(
              'flex items-center justify-center gap-1.5 rounded px-2 py-1.5 text-xs font-medium transition-colors',
              activeTab === 'csv' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" /> Sensor / Soil CSV
          </button>
        </div>
      </CardHeader>

      <CardContent className="space-y-3 text-xs">
        {/* TAB 1: PHOTO / EXIF */}
        {activeTab === 'photo' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed border-border bg-muted/30 p-3">
              <div className="space-y-0.5">
                <div className="font-medium text-foreground">Drop a yard, bed, aerial, or grow-tent photo</div>
                <p className="text-[11px] text-muted-foreground">
                  Reads JPEG &amp; iPhone HEIC EXIF GPS locally → optional lookup fills City, USDA Zone, 10-yr ERA5 frost, and soil estimates (excluded from JSON backups if saved).
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 gap-1.5"
                onClick={() => photoInputRef.current?.click()}
              >
                <Upload className="h-3.5 w-3.5" /> Choose photo
              </Button>
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*,.heic,.heif"
                data-testid="input-quick-capture-photo"
                aria-label="Choose a photo for EXIF lookup or local photo log"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void handlePhotoFile(file);
                }}
              />
            </div>

            {photoLoading && (
              <div className="flex items-center gap-2 rounded-md border border-border p-3 text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
                Reading EXIF metadata and fetching external climate &amp; soil estimates…
              </div>
            )}

            {photoFile && !photoLoading && (
              <div className="grid gap-3 rounded-md border border-border p-3 sm:grid-cols-[120px_minmax(0,1fr)]">
                {photoPreviewUrl && (
                  <img
                    src={photoPreviewUrl}
                    alt={photoFile.name}
                    className="h-28 w-full rounded object-cover border border-border"
                  />
                )}
                <div className="space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium truncate">{photoFile.name}</span>
                    {photoContext?.camera && <Badge variant="outline" className="text-[10px]">{photoContext.camera}</Badge>}
                    {photoContext?.capturedAt && (
                      <span className="text-[10px] text-muted-foreground">{photoContext.capturedAt.slice(0, 10)}</span>
                    )}
                  </div>

                  {photoContext?.hasGps ? (
                    <div className="grid gap-1.5 text-[11px] sm:grid-cols-2">
                      <div className="flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-primary shrink-0" />
                        <span className="truncate">
                          {photoContext.location?.place?.displayLabel
                            ?? `${photoContext.latitude?.toFixed(4)}, ${photoContext.longitude?.toFixed(4)}`}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Sun className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                        <span>
                          {photoContext.location?.daylight.daylightHours !== null && photoContext.location?.daylight.daylightHours !== undefined
                            ? `${photoContext.location.daylight.daylightHours}h daylight`
                            : 'Daylight N/A'}
                          {photoContext.location?.daylight.solarNoonAltitudeDeg !== null && photoContext.location?.daylight.solarNoonAltitudeDeg !== undefined
                            ? ` · ${photoContext.location.daylight.solarNoonAltitudeDeg}° noon sun`
                            : ''}
                        </span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">USDA Zone: </span>
                        <span className="font-medium uppercase">{photoContext.location?.hardinessZone ?? 'Unknown'}</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">ERA5 Frost: </span>
                        <span className="font-medium">
                          {photoContext.location?.climateNormals
                            ? photoContext.location.climateNormals.tropical
                              ? 'Frost-free'
                              : `${photoContext.location.climateNormals.lastFrost ?? '—'} to ${photoContext.location.climateNormals.firstFrost ?? '—'}`
                            : 'Unavailable'}
                        </span>
                      </div>
                      <div className="sm:col-span-2">
                        <span className="text-muted-foreground">Soil: </span>
                        <span className="font-medium">
                          {photoContext.location?.soilProfile
                            ? `${photoContext.location.soilProfile.name}${photoContext.location.soilProfile.soilType ? ` (${photoContext.location.soilProfile.soilType})` : ''}${photoContext.location.soilProfile.ph ? ` · pH ${photoContext.location.soilProfile.ph}` : ''}`
                            : 'Unavailable'}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[11px] text-muted-foreground">
                      No GPS coordinates found in EXIF (many messaging apps strip location). You can still trace this photo on the 2D Blueprint or run an optional AI scan.
                    </p>
                  )}

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {photoContext?.hasGps && (onApplyLocation || farmId) && (
                      <Button type="button" size="sm" className="h-7 gap-1 text-xs" disabled={savingPhotoAction} onClick={() => void applyPhotoLocationToFarm()}>
                        <Check className="h-3.5 w-3.5" /> Apply to farm
                      </Button>
                    )}
                    {onTracePhoto && (
                      <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => onTracePhoto(photoFile)}>
                        Trace on 2D Blueprint
                      </Button>
                    )}
                    {farmId && (
                      <Button type="button" size="sm" variant="outline" className="h-7 text-xs" disabled={savingPhotoAction} data-testid="btn-save-photo-local" onClick={() => void savePhotoToLog()}>
                        Save photo locally
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 gap-1 text-xs"
                      disabled={aiBusy}
                      onClick={() => void runByokScan(true)}
                    >
                      {aiBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                      AI Photo Scan (BYOK)
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {farmId && savedPhotos.length > 0 && (
              <div className="space-y-2 border-t border-border pt-2.5" data-testid="saved-photos-list">
                <div className="flex flex-wrap items-baseline justify-between gap-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Saved local photos ({savedPhotos.length})
                  </span>
                  <span className="text-[10px] text-muted-foreground">
                    This browser only (<code>ff-pro-media</code>) · excluded from JSON backups
                  </span>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {savedPhotos.map((photo) => {
                    const url = savedPhotoUrls[photo.id];
                    const broken = brokenPhotoIds.has(photo.id) || !url;
                    const sizeKb = Math.max(1, Math.round(photo.blob.size / 1024));
                    return (
                      <div key={photo.id} className="flex items-center gap-2 rounded-md border border-border/70 bg-muted/20 p-1.5" data-testid={`saved-photo-${photo.id}`}>
                        <button
                          type="button"
                          onClick={() => setViewingPhotoId(photo.id)}
                          aria-label={`View saved photo ${photo.filename}`}
                          className="h-12 w-12 shrink-0 overflow-hidden rounded border border-border bg-muted flex items-center justify-center focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        >
                          {broken ? (
                            <Camera className="h-4 w-4 text-muted-foreground" />
                          ) : (
                            <img
                              src={url}
                              alt={photo.filename}
                              className="h-full w-full object-cover"
                              onError={() => setBrokenPhotoIds((prev) => new Set(prev).add(photo.id))}
                            />
                          )}
                        </button>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[11px] font-medium text-foreground" title={photo.filename}>{photo.filename}</p>
                          <p className="text-[10px] text-muted-foreground">
                            {photo.createdAt.slice(0, 10)} · {sizeKb >= 1024 ? `${(sizeKb / 1024).toFixed(1)} MB` : `${sizeKb} KB`}
                            {photo.latitude !== undefined && photo.longitude !== undefined ? ' · GPS' : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-6 w-6 text-muted-foreground hover:text-foreground"
                            aria-label={`Preview ${photo.filename}`}
                            title="Preview photo"
                            onClick={() => setViewingPhotoId(photo.id)}
                          >
                            <Eye className="h-3 w-3" />
                          </Button>
                          {onTracePhoto && (
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-6 w-6 text-muted-foreground hover:text-foreground"
                              aria-label={`Trace ${photo.filename} on Blueprint`}
                              title="Trace on 2D Blueprint"
                              onClick={() => traceSavedPhoto(photo)}
                            >
                              <Layers className="h-3 w-3" />
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-6 w-6 text-muted-foreground hover:text-foreground"
                            aria-label={`Download ${photo.filename}`}
                            title="Download original photo"
                            onClick={() => downloadSavedPhoto(photo)}
                          >
                            <Download className="h-3 w-3" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-6 w-6 text-muted-foreground hover:text-destructive"
                            aria-label={`Delete saved photo ${photo.filename}`}
                            title="Delete saved photo"
                            onClick={() => void removeSavedPhoto(photo)}
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: VOICE / NOTE */}
        {activeTab === 'voice' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant={isRecording ? 'destructive' : 'default'}
                className="h-8 gap-1.5"
                onClick={() => {
                  if (isRecording) stopRecording();
                  else void startRecording();
                }}
              >
                {isRecording ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                {isRecording ? 'Stop Dictation' : 'Dictate Note'}
              </Button>
              {!speechSupported && (
                <span className="text-[11px] text-muted-foreground">Speech API unavailable in this browser — type or paste below.</span>
              )}
              {isRecording && (
                <span className="flex items-center gap-1.5 text-[11px] text-destructive font-medium">
                  <span className="h-2 w-2 rounded-full bg-destructive animate-pulse" /> Listening…
                </span>
              )}
              {savedByok && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="ml-auto h-8 gap-1 text-xs"
                  disabled={aiBusy || !noteText.trim()}
                  onClick={() => void runByokScan(false)}
                >
                  {aiBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  Enhance with AI
                </Button>
              )}
            </div>

            <Textarea
              value={interimText ? `${noteText}${noteText ? ' ' : ''}${interimText}` : noteText}
              onChange={(e) => {
                setAiOverrideContext(null);
                setNoteText(e.target.value);
                setExcludedObsIndices(new Set());
                setExcludedCropIds(new Set());
              }}
              placeholder='Try: "4x4 grow tent in Portland, OR with basil and tomatoes, 76F 58% RH, VPD 1.1 kPa, watered 1 inch, harvested 3.5 lbs tomatoes"'
              className="min-h-[78px] text-xs"
              aria-label="Farmer voice or text note"
            />

            {/* Live parsed chips */}
            {(parsedNote.surface || parsedNote.dimensionsM || parsedNote.locationHint || parsedNote.soilHints || parsedNote.mentionedCrops.length > 0 || parsedNote.observations.length > 0 || parsedNote.interventions.length > 0) && (
              <div className="space-y-2 rounded-md border border-border bg-muted/30 p-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Parsed ({parsedNote.dateIso}):</span>
                  {parsedNote.surface && (
                    <Badge variant="secondary" className="text-[10px]">{SURFACE_LABELS[parsedNote.surface] ?? parsedNote.surface}</Badge>
                  )}
                  {parsedNote.dimensionsM && (
                    <Badge variant="secondary" className="text-[10px]">
                      {parsedNote.dimensionsM.widthM} × {parsedNote.dimensionsM.heightM} m
                    </Badge>
                  )}
                  {parsedNote.locationHint && (
                    <Badge variant="secondary" className="text-[10px]">📍 {parsedNote.locationHint}</Badge>
                  )}
                  {parsedNote.soilHints && (
                    <Badge variant="secondary" className="text-[10px]">
                      Soil: {[
                        parsedNote.soilHints.soilType,
                        parsedNote.soilHints.ph !== undefined ? `pH ${parsedNote.soilHints.ph}` : null,
                        parsedNote.soilHints.organicMatterPct !== undefined ? `${parsedNote.soilHints.organicMatterPct}% OM` : null,
                      ].filter(Boolean).join(' · ')}
                    </Badge>
                  )}
                </div>

                {parsedNote.mentionedCrops.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-[10px] text-muted-foreground">Crops:</span>
                    {parsedNote.mentionedCrops.map((crop) => {
                      const excluded = excludedCropIds.has(crop.cropId);
                      return (
                        <button
                          key={crop.cropId}
                          type="button"
                          onClick={() => setExcludedCropIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(crop.cropId)) next.delete(crop.cropId);
                            else next.add(crop.cropId);
                            return next;
                          })}
                          className={cn(
                            'rounded-full border px-2 py-0.5 text-[10px] transition-colors',
                            excluded
                              ? 'border-border text-muted-foreground line-through opacity-50'
                              : 'border-primary/40 bg-primary/10 text-primary',
                          )}
                          title="Click to toggle crop"
                        >
                          {crop.name}
                        </button>
                      );
                    })}
                  </div>
                )}

                {parsedNote.observations.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[10px] text-muted-foreground">Observations (uncheck to skip):</div>
                    <div className="flex flex-wrap gap-1.5">
                      {parsedNote.observations.map((obs, idx) => {
                        const excluded = excludedObsIndices.has(idx);
                        return (
                          <label
                            key={`${obs.metric}:${idx}`}
                            className={cn(
                              'flex cursor-pointer items-center gap-1 rounded border px-2 py-0.5 text-[10px]',
                              excluded ? 'border-border opacity-50' : 'border-emerald-500/40 bg-emerald-500/10',
                            )}
                          >
                            <input
                              type="checkbox"
                              checked={!excluded}
                              onChange={() => setExcludedObsIndices((prev) => {
                                const next = new Set(prev);
                                if (next.has(idx)) next.delete(idx);
                                else next.add(idx);
                                return next;
                              })}
                            />
                            <span>{observationMetricLabel(obs.metric)}: <strong>{obs.value} {obs.unit}</strong></span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                {parsedNote.interventions.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] text-muted-foreground">Actions:</span>
                    {parsedNote.interventions.map((act, idx) => (
                      <Badge key={idx} variant="outline" className="text-[10px] capitalize">
                        {act.kind}: {act.amount} {act.unit}
                      </Badge>
                    ))}
                  </div>
                )}

                {parsedNote.summary && (
                  <p className="text-[11px] italic text-muted-foreground">{parsedNote.summary}</p>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {onApplyParsedContext && (
                <Button
                  type="button"
                  size="sm"
                  className="h-7 gap-1 text-xs"
                  disabled={!noteText.trim()}
                  onClick={() => {
                    onApplyParsedContext(activeParsedContext);
                    toast.success('Applied parsed context');
                  }}
                >
                  <Check className="h-3.5 w-3.5" /> Apply parsed details
                </Button>
              )}
              {farmId && activeParsedContext.observations.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant={onApplyParsedContext ? 'outline' : 'default'}
                  className="h-7 text-xs"
                  disabled={savingNoteObs || !TWIN_ENABLED}
                  title={!TWIN_ENABLED ? 'Enable Twin observations to save measurements' : undefined}
                  onClick={() => void saveParsedNoteObservations()}
                >
                  {savingNoteObs ? 'Saving…' : `Save ${activeParsedContext.observations.length} observation${activeParsedContext.observations.length === 1 ? '' : 's'}`}
                </Button>
              )}
              {farmId && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  disabled={!noteText.trim()}
                  onClick={() => void handleSaveVoiceNote()}
                >
                  Save note{recordedAudioBlob ? ' + audio' : ''}
                </Button>
              )}
            </div>

            {voiceNotes.length > 0 && (
              <div className="space-y-1 border-t border-border pt-2">
                <div className="flex flex-wrap items-baseline justify-between gap-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Saved local notes ({voiceNotes.length})</span>
                  <span className="text-[10px] text-muted-foreground">This browser only (<code>ff-pro-media</code>) · excluded from JSON backups</span>
                </div>
                {voiceNotes.slice(0, 4).map((note) => (
                  <div key={note.id} className="flex items-start justify-between gap-2 rounded border border-border/60 px-2 py-1.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11px]">{note.transcript}</p>
                      <p className="text-[10px] text-muted-foreground">
                        {note.createdAt.slice(0, 10)}{note.parsedSummary ? ` · ${note.parsedSummary}` : ''}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-6 w-6 shrink-0 text-muted-foreground hover:text-destructive"
                      aria-label="Delete saved note"
                      onClick={() => {
                        void deleteVoiceNote(note.id).then(() => {
                          setVoiceNotes((prev) => prev.filter((item) => item.id !== note.id));
                        });
                      }}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: SENSOR / SOIL CSV */}
        {activeTab === 'csv' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed border-border bg-muted/30 p-3">
              <div className="space-y-0.5">
                <div className="font-medium text-foreground">Drop a Smart Sensor or Soil Lab CSV</div>
                <p className="text-[11px] text-muted-foreground">
                  Auto-detects AC Infinity, Govee, SensorPush, Inkbird, Ecowitt, plus Logan Labs / Waypoint / MySoil reports.
                </p>
              </div>
              <Button type="button" size="sm" variant="outline" className="h-8 gap-1.5" onClick={() => csvInputRef.current?.click()}>
                <Upload className="h-3.5 w-3.5" /> Choose CSV
              </Button>
              <input
                ref={csvInputRef}
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void handleCsvFile(file);
                }}
              />
            </div>

            {parsedCsv && (
              <div className="space-y-2.5 rounded-md border border-border p-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium truncate">{csvFilename}</span>
                  {csvPreset && (
                    <Badge className="text-[10px]">Detected: {csvPreset.label}</Badge>
                  )}
                  {csvPreset?.inferredFahrenheit && (
                    <Badge variant="outline" className="text-[10px]">°F auto-inferred</Badge>
                  )}
                  <span className="ml-auto text-[10px] text-muted-foreground">{parsedCsv.rows.length} rows</span>
                </div>

                {csvPreset?.kind === 'soil-lab' && csvPreset.soilLabSnapshot ? (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-1.5 rounded bg-muted/40 p-2 text-[11px] sm:grid-cols-4">
                      {csvPreset.soilLabSnapshot.ph !== undefined && <div>pH: <strong>{csvPreset.soilLabSnapshot.ph}</strong></div>}
                      {csvPreset.soilLabSnapshot.organicMatterPct !== undefined && <div>OM: <strong>{csvPreset.soilLabSnapshot.organicMatterPct}%</strong></div>}
                      {csvPreset.soilLabSnapshot.cecCmolKg !== undefined && <div>CEC: <strong>{csvPreset.soilLabSnapshot.cecCmolKg}</strong></div>}
                      {csvPreset.soilLabSnapshot.pPpm !== undefined && <div>P: <strong>{csvPreset.soilLabSnapshot.pPpm} ppm</strong></div>}
                      {csvPreset.soilLabSnapshot.kPpm !== undefined && <div>K: <strong>{csvPreset.soilLabSnapshot.kPpm} ppm</strong></div>}
                      {csvPreset.soilLabSnapshot.caPpm !== undefined && <div>Ca: <strong>{csvPreset.soilLabSnapshot.caPpm} ppm</strong></div>}
                      {csvPreset.soilLabSnapshot.mgPpm !== undefined && <div>Mg: <strong>{csvPreset.soilLabSnapshot.mgPpm} ppm</strong></div>}
                      {csvPreset.soilLabSnapshot.sandPct !== undefined && csvPreset.soilLabSnapshot.siltPct !== undefined && csvPreset.soilLabSnapshot.clayPct !== undefined && (
                        <div>Texture: <strong>{csvPreset.soilLabSnapshot.sandPct}/{csvPreset.soilLabSnapshot.siltPct}/{csvPreset.soilLabSnapshot.clayPct}%</strong></div>
                      )}
                    </div>
                    {(onApplySoilLab || farmId) && (
                      <Button type="button" size="sm" className="h-7 text-xs" onClick={() => void handleApplySoilLab()}>
                        Apply soil lab values to farm
                      </Button>
                    )}
                  </div>
                ) : (
                  <>
                    {canDeriveCsvVpd && (
                      <label className="flex items-center gap-1.5 text-[11px]">
                        <input type="checkbox" checked={deriveVpd} onChange={(e) => setDeriveVpd(e.target.checked)} />
                        Also calculate derived VPD (kPa) from Temperature + Relative Humidity
                      </label>
                    )}

                    <div className="overflow-x-auto rounded border border-border">
                      <table className="w-full text-left text-[10px]">
                        <thead className="bg-muted/50">
                          <tr>
                            <th className="px-2 py-1 font-medium">Date</th>
                            {csvMetricCols.map((col) => (
                              <th key={col.column} className="px-2 py-1 font-medium">
                                {observationMetricLabel(col.metric)} ({col.unit})
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {parsedCsv.rows.slice(0, 5).map((row, idx) => (
                            <tr key={idx} className="border-t border-border/50">
                              <td className="px-2 py-1 font-mono">{row[csvDateCol] ?? ''}</td>
                              {csvMetricCols.map((col) => (
                                <td key={col.column} className="px-2 py-1 tabular-nums">{row[col.column] ?? ''}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[11px] text-muted-foreground">
                        {mappedCsvResult ? `${mappedCsvResult.observations.length} canonical readings ready` : 'No mappable columns found.'}
                        {mappedCsvResult && mappedCsvResult.errors.length > 0 && (
                          <span className="ml-1 text-destructive">· {mappedCsvResult.errors.length} issue(s): {mappedCsvResult.errors[0]}</span>
                        )}
                      </div>
                      {farmId && (
                        <Button
                          type="button"
                          size="sm"
                          className="h-7 text-xs"
                          disabled={importingCsv || !mappedCsvResult || mappedCsvResult.observations.length === 0 || !TWIN_ENABLED}
                          onClick={() => void handleImportCsvObservations()}
                        >
                          {importingCsv ? 'Importing…' : `Import ${mappedCsvResult?.observations.length ?? 0} observations`}
                        </Button>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {/* COLLAPSIBLE OPTIONAL BYOK AI ASSIST */}
        <div className="rounded-md border border-border/80 bg-muted/20">
          <button
            type="button"
            className="flex w-full items-center justify-between px-3 py-2 text-left text-[11px] font-medium"
            aria-expanded={aiSectionOpen}
            onClick={() => setAiSectionOpen((open) => !open)}
          >
            <span className="flex items-center gap-1.5">
              <KeyRound className="h-3.5 w-3.5 text-muted-foreground" />
              Optional AI Assist (BYOK / Local Ollama)
              {savedByok && <Badge variant="secondary" className="text-[9px]">{PROVIDER_LABELS[savedByok.provider]}</Badge>}
            </span>
            <ChevronDown className={cn('h-3.5 w-3.5 text-muted-foreground transition-transform', aiSectionOpen && 'rotate-180')} />
          </button>
          {aiSectionOpen && (
            <div className="space-y-2.5 border-t border-border/80 px-3 py-2.5">
              <p className="text-[11px] text-muted-foreground">
                0 keys needed by default — EXIF GPS, ERA5 frost, SSURGO soil, voice NLP, and sensor CSV presets all work locally for free. Add your own key (or keyless local Ollama) only if you want AI photo/note parsing; keys stay in your browser&apos;s localStorage.
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-[10px]">Provider</Label>
                  <Select
                    value={aiProvider}
                    onValueChange={(v) => {
                      const next = v as ByokProvider;
                      setAiProvider(next);
                      setAiModel(DEFAULT_BYOK_MODELS[next]);
                    }}
                  >
                    <SelectTrigger className="h-7 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {(Object.keys(PROVIDER_LABELS) as ByokProvider[]).map((provider) => (
                        <SelectItem key={provider} value={provider}>{PROVIDER_LABELS[provider]}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px]">Model</Label>
                  <Input value={aiModel} onChange={(e) => setAiModel(e.target.value)} className="h-7 text-xs" />
                </div>
                {aiProvider !== 'ollama' && (
                  <div className="space-y-1 sm:col-span-2">
                    <Label className="text-[10px]">API Key (stored locally in browser only)</Label>
                    <Input
                      type="password"
                      value={aiApiKey}
                      onChange={(e) => setAiApiKey(e.target.value)}
                      placeholder="Paste your provider API key"
                      className="h-7 text-xs"
                    />
                  </div>
                )}
                {(aiProvider === 'ollama' || aiProvider === 'openai') && (
                  <div className="space-y-1 sm:col-span-2">
                    <Label className="text-[10px]">Base URL (optional)</Label>
                    <Input
                      value={aiBaseUrl}
                      onChange={(e) => setAiBaseUrl(e.target.value)}
                      placeholder={aiProvider === 'ollama' ? 'http://localhost:11434' : 'https://api.openai.com'}
                      className="h-7 text-xs"
                    />
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button type="button" size="sm" className="h-7 text-xs" onClick={handleSaveByok}>
                  Save local AI settings
                </Button>
                {savedByok && (
                  <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={handleClearByok}>
                    Clear
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
      </CardContent>

      {viewingPhotoId && (() => {
        const photo = savedPhotos.find((item) => item.id === viewingPhotoId);
        if (!photo) return null;
        const url = savedPhotoUrls[photo.id];
        const broken = brokenPhotoIds.has(photo.id) || !url;
        const sizeKb = Math.max(1, Math.round(photo.blob.size / 1024));
        return (
          <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/70" aria-hidden="true" onClick={() => setViewingPhotoId(null)} />
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="saved-photo-preview-title"
              data-testid="saved-photo-preview-dialog"
              className="relative z-10 flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-border bg-card shadow-xl"
            >
              <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
                <div className="min-w-0">
                  <h3 id="saved-photo-preview-title" className="truncate text-sm font-semibold">{photo.filename}</h3>
                  <p className="text-[11px] text-muted-foreground">
                    {photo.createdAt.slice(0, 10)} · {sizeKb >= 1024 ? `${(sizeKb / 1024).toFixed(1)} MB` : `${sizeKb} KB`} · stored in this browser only (excluded from JSON backups)
                  </p>
                </div>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 shrink-0"
                  aria-label="Close photo preview"
                  onClick={() => setViewingPhotoId(null)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
              <div className="flex flex-1 items-center justify-center overflow-auto bg-muted/30 p-4">
                {broken ? (
                  <p className="text-xs text-muted-foreground text-center">
                    Preview unavailable in this browser (for example HEIC on non-Safari browsers). Use Download to open the original file.
                  </p>
                ) : (
                  <img
                    src={url}
                    alt={photo.filename}
                    className="max-h-[65dvh] max-w-full rounded object-contain"
                    onError={() => setBrokenPhotoIds((prev) => new Set(prev).add(photo.id))}
                  />
                )}
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-2.5">
                {onTracePhoto && (
                  <Button type="button" size="sm" variant="outline" className="h-8 gap-1.5 text-xs" onClick={() => traceSavedPhoto(photo)}>
                    <Layers className="h-3.5 w-3.5" /> Trace on 2D Blueprint
                  </Button>
                )}
                <Button type="button" size="sm" variant="outline" className="h-8 gap-1.5 text-xs" onClick={() => downloadSavedPhoto(photo)}>
                  <Download className="h-3.5 w-3.5" /> Download
                </Button>
                <Button type="button" size="sm" variant="destructive" className="h-8 gap-1.5 text-xs" onClick={() => void removeSavedPhoto(photo)}>
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </Button>
              </div>
            </div>
          </div>
        );
      })()}
    </Card>
  );
}
