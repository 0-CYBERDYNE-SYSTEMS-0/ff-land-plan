import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { DoorOpen, RotateCcw } from 'lucide-react';

import { archetypes } from '@/creative/archetypes';
import { computeEffectiveTerrainState } from '@/lib/geo/earthworks';
import { loadTerrain, TERRAIN_UPDATED_EVENT, type StoredTerrain } from '@/lib/geo/terrainStore';
import { loadUnderlayBlob } from '@/lib/underlayStore';
import { createEngine } from '@/three/engine';
import { createSky } from '@/three/sky';
import {
  buildSiteCampusScene,
  raycastSiteCampus,
  type SiteBuildingHitbox,
} from '@/three/siteWorld';
import { createTerrainElevationField, FLAT_TERRAIN_FIELD } from '@/three/terrainField';
import type { Environment } from '@/types';

export interface SiteCampus3DProps {
  environments: Environment[];
  selectedEnvironmentId: string | null;
  onEnterWorld: (environmentId: string) => void;
}

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();

function fmtM(v: number): string {
  const r = Math.round(v * 100) / 100;
  return Number.isInteger(r) ? `${r}` : r.toFixed(2).replace(/0$/, '');
}

export default function SiteCampus3D({
  environments,
  selectedEnvironmentId,
  onEnterWorld,
}: SiteCampus3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hovered, setHovered] = useState<SiteBuildingHitbox | null>(null);
  const [buildingCount, setBuildingCount] = useState(0);
  const onEnterRef = useRef(onEnterWorld);
  onEnterRef.current = onEnterWorld;
  const resetViewRef = useRef<(() => void) | null>(null);
  const campusRef = useRef<ReturnType<typeof buildSiteCampusScene> | null>(null);
  const selectedIdRef = useRef(selectedEnvironmentId);
  selectedIdRef.current = selectedEnvironmentId;

  const envSig = environments
    .map((e) => `${e.id}:${e.label}:${e.archetype}:${e.x}:${e.y}:${e.widthM}x${e.heightM}:${e.layout?.usableHeightM ?? ''}:${e.parentEnvironmentId ?? ''}`)
    .join('|');
  const farmId = environments[0]?.farmId;
  const [storedTerrain, setStoredTerrain] = useState<StoredTerrain | null>(null);
  const [satelliteBlob, setSatelliteBlob] = useState<Blob | null>(null);

  useEffect(() => {
    if (farmId === undefined) {
      setStoredTerrain(null);
      setSatelliteBlob(null);
      return;
    }
    let cancelled = false;
    const refresh = () => {
      void loadTerrain(farmId)
        .then((rec) => {
          if (!cancelled) setStoredTerrain(rec);
        })
        .catch(() => {
          if (!cancelled) setStoredTerrain(null);
        });
      void loadUnderlayBlob(farmId)
        .then((stored) => {
          if (!cancelled) setSatelliteBlob(stored?.blob ?? null);
        })
        .catch(() => {
          if (!cancelled) setSatelliteBlob(null);
        });
    };
    refresh();
    const onUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ farmId?: number }>).detail;
      if (detail?.farmId === farmId) refresh();
    };
    window.addEventListener(TERRAIN_UPDATED_EVENT, onUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener(TERRAIN_UPDATED_EVENT, onUpdated);
    };
  }, [farmId]);

  const terrainSig = storedTerrain
    ? `${storedTerrain.farmId}|${storedTerrain.fetchedAt}|${storedTerrain.width}x${storedTerrain.height}|${storedTerrain.earthworks?.strokes.length ?? 0}|${storedTerrain.earthworks?.updatedAt ?? ''}`
    : '';

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    container.appendChild(canvas);

    const engine = createEngine(canvas, 'light');
    engine.scene.background = null;
    engine.scene.fog = new THREE.FogExp2(0xd6e8f8, 0.0042);

    const sky = createSky(engine.scene, {
      shadowMapSize: engine.isSoftwareRenderer ? 1024 : 2048,
    });

    const terrainField = storedTerrain
      ? (() => {
          const strokes = storedTerrain.earthworks?.strokes ?? [];
          const eff = strokes.length > 0
            ? computeEffectiveTerrainState(storedTerrain, strokes).effectiveHeights
            : storedTerrain.heights;
          return createTerrainElevationField({
            heights: eff,
            width: storedTerrain.width,
            height: storedTerrain.height,
            widthM: storedTerrain.georef.widthM,
            heightM: storedTerrain.georef.heightM,
            baseElevationM: storedTerrain.minElevationM,
            exaggeration: 1,
            key: `campus:${terrainSig}`,
          });
        })()
      : FLAT_TERRAIN_FIELD;

    let satTexture: THREE.Texture | null = null;
    let satUrl: string | null = null;
    let disposed = false;
    if (satelliteBlob && typeof URL !== 'undefined' && typeof Image !== 'undefined') {
      satUrl = URL.createObjectURL(satelliteBlob);
      const tex = new THREE.Texture();
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      const img = new Image();
      img.onload = () => {
        if (disposed) return;
        tex.image = img;
        tex.needsUpdate = true;
      };
      img.src = satUrl;
      satTexture = tex;
    }

    const campus = buildSiteCampusScene(environments, engine.scene, {
      terrainField,
      satelliteTexture: satTexture,
    });
    campusRef.current = campus;
    setBuildingCount(campus.items.length);
    campus.setSelected(selectedIdRef.current);

    const span = Math.max(12, campus.campusWidthM, campus.campusDepthM);
    const shadowTarget = new THREE.Vector3();
    const syncShadow = () => {
      engine.controls.getTarget(shadowTarget);
      sky.syncShadowToCamera(engine.camera.position, shadowTarget, span + 8, span + 8, false);
    };
    sky.update(0.42, 0.2);

    const fitCamera = () => {
      const dist = Math.max(12, span * 1.12);
      engine.setFov(45);
      engine.setClip({ near: 0.25, far: Math.max(250, span * 14) });
      engine.setBounds({
        minDistance: 4,
        maxDistance: Math.max(45, span * 3),
        maxPolarAngle: Math.PI * 0.44,
      });
      engine.controls.setLookAt(
        dist * 0.68,
        Math.max(7, dist * 0.54),
        dist * 0.72,
        0,
        0.8,
        0,
        false,
      );
      engine.controls.update(0);
      syncShadow();
    };
    fitCamera();
    engine.controls.addEventListener('update', syncShadow);
    resetViewRef.current = fitCamera;

    let pointerDownX = 0;
    let pointerDownY = 0;
    let lastHoverId: string | null = null;

    const pickAtEvent = (e: MouseEvent | PointerEvent): SiteBuildingHitbox | null => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      ndc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(ndc, engine.camera);
      return raycastSiteCampus(raycaster.ray, campus.items);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      pointerDownX = e.clientX;
      pointerDownY = e.clientY;
    };

    const onPointerMove = (e: PointerEvent) => {
      const hit = pickAtEvent(e);
      const nextId = hit?.environmentId ?? null;
      if (nextId !== lastHoverId) {
        lastHoverId = nextId;
        campus.setHovered(nextId);
        setHovered(hit);
        canvas.style.cursor = hit ? 'pointer' : 'grab';
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.button !== 0) return;
      if (Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY) >= 6) return;
      const hit = pickAtEvent(e);
      if (hit) onEnterRef.current(hit.environmentId);
    };

    const onPointerLeave = () => {
      if (lastHoverId !== null) {
        lastHoverId = null;
        campus.setHovered(null);
        setHovered(null);
      }
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointerleave', onPointerLeave);

    const resize = () => {
      const rect = container.getBoundingClientRect();
      engine.resize(Math.max(1, Math.floor(rect.width)), Math.max(1, Math.floor(rect.height)));
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    return () => {
      disposed = true;
      resetViewRef.current = null;
      engine.controls.removeEventListener('update', syncShadow);
      ro.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      campus.dispose();
      campusRef.current = null;
      satTexture?.dispose();
      if (satUrl) URL.revokeObjectURL(satUrl);
      sky.dispose();
      engine.dispose();
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
    };
  }, [envSig, terrainSig, satelliteBlob]);

  useEffect(() => {
    campusRef.current?.setSelected(selectedEnvironmentId);
  }, [selectedEnvironmentId]);

  return (
    <div
      ref={containerRef}
      data-testid="site-campus-3d"
      data-buildings={String(buildingCount)}
      className="relative h-[58dvh] min-h-[340px] w-full overflow-hidden rounded-lg border border-border bg-muted/30"
    >
      {/* Top-left campus legend & reset view */}
      <div className="pointer-events-auto absolute left-3 top-3 z-10 flex items-center gap-2 rounded-lg border border-border/80 bg-background/95 px-2.5 py-1.5 text-xs shadow-md backdrop-blur-md">
        <span className="font-semibold text-foreground">
          3D Site Campus · {buildingCount} world{buildingCount === 1 ? '' : 's'}
        </span>
        <span className="hidden text-muted-foreground sm:inline">· Click any structure to enter</span>
        <button
          type="button"
          onClick={() => resetViewRef.current?.()}
          title="Reset campus view"
          className="ml-1 flex items-center gap-1 rounded-md border border-border bg-muted/50 px-1.5 py-0.5 text-[11px] font-medium text-foreground hover:bg-accent"
        >
          <RotateCcw className="h-3 w-3" />
          <span>Reset</span>
        </button>
      </div>

      {/* Hover callout */}
      {hovered && (
        <div
          data-testid="site-campus-hover-card"
          className="pointer-events-none absolute bottom-3 left-3 z-10 flex items-center gap-2.5 rounded-xl border border-emerald-500/50 bg-background/95 px-3 py-2 text-xs shadow-lg backdrop-blur-md"
        >
          <DoorOpen className="h-4 w-4 text-emerald-600" />
          <div>
            <div className="font-semibold text-foreground">{hovered.label}</div>
            <div className="font-mono text-[11px] text-muted-foreground">
              {archetypes[hovered.archetype].label} · {fmtM(hovered.widthM)} × {fmtM(hovered.depthM)} m · {hovered.plantedCount} planted · Click to enter
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
