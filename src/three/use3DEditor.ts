import type { MutableRefObject } from 'react';
import { useCallback, useRef } from 'react';
import * as THREE from 'three';

import { bresenhamCells, type PlanEditor } from '@/components/designer/usePlanEditor';
import { auditEnvironmentGeometry, type EnvironmentIssue } from '@/lib/environmentPhysics';
import { growingTargetKey } from '@/lib/growingTargets';
import { cellKey, planCols, planRows } from '@/lib/plan';
import {
  moveOrResizeEquipmentInstance,
  type GridBounds,
  type MovableStructure,
} from '@/lib/spatialMutations';
import type { StructurePortalCandidate } from '@/lib/structurePortals';
import { raycastStructurePortals } from '@/three/portalTransition';
import { pickSpatialTarget, type SpatialPickResult } from '@/three/spatialEditor';
import { hitTestGizmoHandle, type GizmoHandle } from '@/three/studioGizmo';
import { FLAT_TERRAIN_FIELD, type TerrainElevationField } from '@/three/terrainField';
import type { Environment, GrowingTargetRef, PlanState } from '@/types';

interface RaycastResult {
  x: number;
  y: number;
  key: string;
}

export interface StructureDragPreview {
  rect: {
    worldCenterX: number;
    worldCenterZ: number;
    widthM: number;
    heightM: number;
    elevationM: number;
    approxHeightM: number;
  };
  label: string;
  valid: boolean;
  issues?: EnvironmentIssue[];
}

export interface Use3DEditorOptions {
  getBaseY?: () => number;
  terrainFieldRef?: MutableRefObject<TerrainElevationField>;
  onHoverPick?: (pick: SpatialPickResult | null) => void;
  onHoverPortal?: (portal: StructurePortalCandidate | null) => void;
  selectedStructure?: MovableStructure | null;
  allowStructureEdit?: boolean;
  onSelectStructure?: (structure: MovableStructure | null) => void;
  onSelectPick?: (pick: SpatialPickResult | null) => void;
  onEnterPortal?: (portal: StructurePortalCandidate) => void;
  onDragStructurePreview?: (preview: StructureDragPreview | null) => void;
  onSetOrbitPaused?: (paused: boolean) => void;
  onSketchClick?: (xM: number, yM: number, elevationM: number) => boolean;
}

// Module-level scratch set: reused by every pointer event so hover + paint +
// gizmo drags avoid per-move allocations.
const sharedRaycaster = new THREE.Raycaster();
const sharedGroundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const sharedNDC = new THREE.Vector2();
const sharedHitPoint = new THREE.Vector3();

function fmtMeters(v: number): string {
  const r = Math.round(v * 100) / 100;
  return Number.isInteger(r) ? `${r}` : r.toFixed(2).replace(/0$/, '');
}

export function use3DEditor(
  editor: PlanEditor,
  onHoverCell?: (cell: { x: number; y: number; key: string } | null) => void,
  options: Use3DEditorOptions = {},
) {
  const {
    planRef,
    canonicalPlanRef,
    tool,
    activeAsset,
    applyBrushAt,
    applyRect,
    applyLineCells,
    applyFillAt,
    pickAt,
    replacePlan,
    setRectPreview,
    setSelectedKey,
    selectTarget,
    moveStructureRegion,
    resizeStructureRegion,
    moveEquipmentInstance,
  } = editor;

  const optionsRef = useRef(options);
  optionsRef.current = options;

  const dragRef = useRef<{
    kind: 'paint' | 'rect' | 'line' | 'select-click' | 'gizmo-move' | 'gizmo-resize' | null;
    before: PlanState | null;
    beforeEnvironment?: Environment | null;
    targetBefore?: GrowingTargetRef;
    changed: boolean;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    downClientX: number;
    downClientY: number;
    downPick?: SpatialPickResult | null;
    gizmoHandle?: GizmoHandle;
    gizmoStructure?: MovableStructure;
    gizmoStartCellX?: number;
    gizmoStartCellY?: number;
    gizmoDx?: number;
    gizmoDy?: number;
    gizmoNextBounds?: GridBounds;
    gizmoNextRect?: { x: number; y: number; widthM: number; depthM: number };
  }>({
    kind: null,
    before: null,
    changed: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    downClientX: 0,
    downClientY: 0,
  });

  const onHoverCellRef = useRef(onHoverCell);
  onHoverCellRef.current = onHoverCell;
  const lastHoverKeyRef = useRef<string | null>(null);
  const lastHoverPortalRef = useRef<string | null>(null);

  const activeCanonicalPlan = useCallback((): PlanState | null => {
    return (editor.featureEnabled ? canonicalPlanRef.current : null) ?? planRef.current;
  }, [canonicalPlanRef, editor.featureEnabled, planRef]);

  const intersectPlaneCell = useCallback((
    camera: THREE.Camera,
    ndcX: number,
    ndcY: number,
    planeY: number,
    clampToGrid = false,
  ): RaycastResult | null => {
    const plan = activeCanonicalPlan();
    if (!plan) return null;
    sharedRaycaster.setFromCamera(sharedNDC.set(ndcX, ndcY), camera);
    sharedGroundPlane.constant = -planeY;
    if (!sharedRaycaster.ray.intersectPlane(sharedGroundPlane, sharedHitPoint)) return null;

    const offsetX = -(plan.widthM / 2);
    const offsetZ = -(plan.heightM / 2);
    const cellM = plan.cellM;
    const cols = planCols(plan);
    const rows = planRows(plan);
    let x = Math.floor((sharedHitPoint.x - offsetX) / cellM);
    let y = Math.floor((sharedHitPoint.z - offsetZ) / cellM);
    if (clampToGrid) {
      x = Math.max(0, Math.min(cols - 1, x));
      y = Math.max(0, Math.min(rows - 1, y));
    } else if (x < 0 || y < 0 || x >= cols || y >= rows) {
      return null;
    }
    return { x, y, key: cellKey(x, y) };
  }, [activeCanonicalPlan]);

  const getCellFromRaycast = useCallback((camera: THREE.Camera, _scene: THREE.Scene, ndcX: number, ndcY: number): RaycastResult | null => {
    const plan = activeCanonicalPlan();
    if (!plan) return null;
    const baseY = optionsRef.current.getBaseY?.() ?? 0;
    const tf = optionsRef.current.terrainFieldRef?.current ?? FLAT_TERRAIN_FIELD;
    sharedRaycaster.setFromCamera(sharedNDC.set(ndcX, ndcY), camera);

    // Belt-and-braces: if a prior gizmo drag was interrupted without pointerup, restore orbit first.
    if (dragRef.current.kind === 'gizmo-move' || dragRef.current.kind === 'gizmo-resize') {
      optionsRef.current.onSetOrbitPaused?.(false);
      optionsRef.current.onDragStructurePreview?.(null);
      dragRef.current.kind = null;
    }

    if (tf.isSloped && (plan.surface ?? 'outdoor') === 'outdoor') {
      const hit = tf.raycastTerrain(sharedRaycaster.ray, baseY);
      if (hit) {
        const x = Math.floor((hit.wx + plan.widthM / 2) / plan.cellM);
        const y = Math.floor((hit.wz + plan.heightM / 2) / plan.cellM);
        if (x >= 0 && y >= 0 && x < planCols(plan) && y < planRows(plan)) {
          return { x, y, key: cellKey(x, y) };
        }
      }
      return null;
    }

    const pick = pickSpatialTarget(
      sharedRaycaster.ray,
      plan,
      editor.environment,
      editor.movableStructures,
      editor.activeTarget,
      baseY,
      { preferFloor: tool !== 'select' },
    );
    return pick?.cell ?? null;
  }, [activeCanonicalPlan, editor.activeTarget, editor.environment, editor.movableStructures, tool]);

  const rectPreviewColor = () =>
    editor.rectMode === 'asset' && activeAsset ? activeAsset.colorHex : editor.activeCrop?.colorHex ?? '#22c55e';

  const handlePointerDown = useCallback((
    camera: THREE.Camera,
    scene: THREE.Scene,
    ndcX: number,
    ndcY: number,
    clientX = 0,
    clientY = 0,
  ) => {
    const plan = planRef.current;
    const canonical = activeCanonicalPlan();
    if (!plan || !canonical) return;

    const baseY = optionsRef.current.getBaseY?.() ?? 0;
    sharedRaycaster.setFromCamera(sharedNDC.set(ndcX, ndcY), camera);

    // Belt-and-braces: if a prior gizmo drag was interrupted without pointerup, restore orbit first.
    if (dragRef.current.kind === 'gizmo-move' || dragRef.current.kind === 'gizmo-resize') {
      optionsRef.current.onSetOrbitPaused?.(false);
      optionsRef.current.onDragStructurePreview?.(null);
      dragRef.current.kind = null;
    }

    // 1. Select mode: check gizmo handles on the currently selected structure FIRST
    //    ONLY when direct 3D structure editing is explicitly enabled (3D Studio Edit Mode).
    //    Default 3D mode stays strictly read-only so left-drag always orbits the camera.
    if (tool === 'select') {
      const selectedStructure = optionsRef.current.allowStructureEdit
        ? (optionsRef.current.selectedStructure ?? null)
        : null;
      if (selectedStructure) {
        const handle = hitTestGizmoHandle(sharedRaycaster.ray, selectedStructure, baseY);
        if (handle) {
          const hitCell = intersectPlaneCell(camera, ndcX, ndcY, baseY + selectedStructure.elevationM, true);
          if (hitCell) {
            optionsRef.current.onSetOrbitPaused?.(true);
            dragRef.current = {
              kind: handle === 'move' ? 'gizmo-move' : 'gizmo-resize',
              before: structuredClone(canonical),
              beforeEnvironment: editor.environment ? structuredClone(editor.environment) : null,
              changed: false,
              startX: hitCell.x,
              startY: hitCell.y,
              lastX: hitCell.x,
              lastY: hitCell.y,
              downClientX: clientX,
              downClientY: clientY,
              gizmoHandle: handle,
              gizmoStructure: selectedStructure,
              gizmoStartCellX: hitCell.x,
              gizmoStartCellY: hitCell.y,
              gizmoDx: 0,
              gizmoDy: 0,
              gizmoNextBounds: { ...selectedStructure.bounds },
              gizmoNextRect: {
                x: selectedStructure.xM,
                y: selectedStructure.yM,
                widthM: selectedStructure.widthM,
                depthM: selectedStructure.heightM,
              },
            };
            return;
          }
        }
      }

      // Otherwise record a candidate click without blocking orbit drag.
      const tf = optionsRef.current.terrainFieldRef?.current ?? FLAT_TERRAIN_FIELD;
      let pick = pickSpatialTarget(
        sharedRaycaster.ray,
        canonical,
        editor.environment,
        editor.movableStructures,
        editor.activeTarget,
        baseY,
      );
      if (tf.isSloped && (canonical.surface ?? 'outdoor') === 'outdoor' && (!pick || pick.kind === 'floor')) {
        const hit = tf.raycastTerrain(sharedRaycaster.ray, baseY);
        if (hit) {
          const x = Math.floor((hit.wx + canonical.widthM / 2) / canonical.cellM);
          const y = Math.floor((hit.wz + canonical.heightM / 2) / canonical.cellM);
          if (x >= 0 && y >= 0 && x < planCols(canonical) && y < planRows(canonical)) {
            pick = {
              kind: 'floor',
              cell: { x, y, key: cellKey(x, y) },
              elevationM: tf.offsetAt(hit.wx, hit.wz),
              hitPoint: new THREE.Vector3(hit.wx, hit.wy, hit.wz),
            };
          }
        }
      }
      dragRef.current = {
        kind: 'select-click',
        before: null,
        changed: false,
        startX: pick?.cell.x ?? 0,
        startY: pick?.cell.y ?? 0,
        lastX: pick?.cell.x ?? 0,
        lastY: pick?.cell.y ?? 0,
        downClientX: clientX,
        downClientY: clientY,
        downPick: pick,
      };
      return;
    }

    // 2. Active painting / editing tools
    const pick = pickSpatialTarget(
      sharedRaycaster.ray,
      canonical,
      editor.environment,
      editor.movableStructures,
      editor.activeTarget,
      baseY,
      { preferFloor: true },
    );
    const cell = pick?.cell ?? getCellFromRaycast(camera, scene, ndcX, ndcY);
    if (!cell) return;

    // Auto-switch target level when directly clicking a rack/bench shelf with crop brush:
    // selectTarget is async (flushes autosave + swaps planRef), so switch first and let
    // the next stroke paint cleanly on the newly focused tier instead of the old target.
    if (pick?.kind === 'growing-level' && tool === 'brush') {
      const targetKey = growingTargetKey(pick.target);
      if (targetKey !== editor.activeTargetKey) {
        selectTarget(targetKey);
        return;
      }
    }

    if (tool === 'pick') {
      pickAt(cell.key);
      return;
    }
    if (tool === 'fill') {
      applyFillAt(cell.x, cell.y);
      return;
    }

    const before = structuredClone(plan);
    dragRef.current = {
      kind: tool === 'rect' ? 'rect' : tool === 'line' ? 'line' : 'paint',
      before,
      beforeEnvironment: editor.environment ? structuredClone(editor.environment) : null,
      targetBefore: editor.activeTarget,
      changed: false,
      startX: cell.x,
      startY: cell.y,
      lastX: cell.x,
      lastY: cell.y,
      downClientX: clientX,
      downClientY: clientY,
    };

    if (lastHoverKeyRef.current !== null) {
      lastHoverKeyRef.current = null;
      onHoverCellRef.current?.(null);
      optionsRef.current.onHoverPick?.(null);
    }

    if (tool === 'rect') {
      setRectPreview({ x0: cell.x, y0: cell.y, x1: cell.x, y1: cell.y, color: rectPreviewColor(), kind: 'rect' });
    } else if (tool === 'line') {
      setRectPreview({
        x0: cell.x,
        y0: cell.y,
        x1: cell.x,
        y1: cell.y,
        color: rectPreviewColor(),
        kind: 'line',
        cells: bresenhamCells(cell.x, cell.y, cell.x, cell.y),
      });
    } else {
      applyBrushAt(cell.x, cell.y);
      dragRef.current.changed = true;
    }
  }, [
    activeCanonicalPlan,
    activeAsset,
    applyBrushAt,
    applyFillAt,
    editor.activeCrop,
    editor.activeTarget,
    editor.activeTargetKey,
    editor.environment,
    editor.movableStructures,
    editor.rectMode,
    getCellFromRaycast,
    intersectPlaneCell,
    pickAt,
    planRef,
    selectTarget,
    setRectPreview,
    tool,
  ]);

  const handlePointerMove = useCallback((camera: THREE.Camera, scene: THREE.Scene, ndcX: number, ndcY: number) => {
    const drag = dragRef.current;
    const canonical = activeCanonicalPlan();
    const baseY = optionsRef.current.getBaseY?.() ?? 0;

    // Live gizmo move / resize drag preview
    if ((drag.kind === 'gizmo-move' || drag.kind === 'gizmo-resize') && drag.gizmoStructure && canonical) {
      const s = drag.gizmoStructure;
      const hitCell = intersectPlaneCell(camera, ndcX, ndcY, baseY + s.elevationM, true);
      if (!hitCell) return;

      const cols = planCols(canonical);
      const rows = planRows(canonical);
      const cellM = canonical.cellM > 0 ? canonical.cellM : 0.25;
      const offsetX = -(canonical.widthM / 2);
      const offsetZ = -(canonical.heightM / 2);

      let nextBounds: GridBounds = { ...s.bounds };
      if (drag.kind === 'gizmo-move') {
        const rawDx = hitCell.x - (drag.gizmoStartCellX ?? hitCell.x);
        const rawDy = hitCell.y - (drag.gizmoStartCellY ?? hitCell.y);
        const dx = Math.max(-s.bounds.minCx, Math.min(cols - 1 - s.bounds.maxCx, rawDx)) || 0;
        const dy = Math.max(-s.bounds.minCz, Math.min(rows - 1 - s.bounds.maxCz, rawDy)) || 0;
        drag.gizmoDx = dx;
        drag.gizmoDy = dy;
        nextBounds = {
          minCx: s.bounds.minCx + dx,
          minCz: s.bounds.minCz + dy,
          maxCx: s.bounds.maxCx + dx,
          maxCz: s.bounds.maxCz + dy,
        };
      } else {
        const h = drag.gizmoHandle;
        if (h === 'e') nextBounds.maxCx = Math.max(s.bounds.minCx, Math.min(cols - 1, hitCell.x));
        else if (h === 'w') nextBounds.minCx = Math.min(s.bounds.maxCx, Math.max(0, hitCell.x));
        else if (h === 's') nextBounds.maxCz = Math.max(s.bounds.minCz, Math.min(rows - 1, hitCell.y));
        else if (h === 'n') nextBounds.minCz = Math.min(s.bounds.maxCz, Math.max(0, hitCell.y));
      }

      const prevBounds = drag.gizmoNextBounds;
      if (
        prevBounds &&
        prevBounds.minCx === nextBounds.minCx &&
        prevBounds.maxCx === nextBounds.maxCx &&
        prevBounds.minCz === nextBounds.minCz &&
        prevBounds.maxCz === nextBounds.maxCz
      ) {
        return;
      }

      drag.gizmoNextBounds = nextBounds;
      const xM = Math.round(nextBounds.minCx * cellM * 1000) / 1000;
      const yM = Math.round(nextBounds.minCz * cellM * 1000) / 1000;
      const widthM = Math.round((nextBounds.maxCx - nextBounds.minCx + 1) * cellM * 1000) / 1000;
      const heightM = Math.round((nextBounds.maxCz - nextBounds.minCz + 1) * cellM * 1000) / 1000;
      drag.gizmoNextRect = { x: xM, y: yM, widthM, depthM: heightM };

      const movedOrResized =
        nextBounds.minCx !== s.bounds.minCx ||
        nextBounds.maxCx !== s.bounds.maxCx ||
        nextBounds.minCz !== s.bounds.minCz ||
        nextBounds.maxCz !== s.bounds.maxCz;
      drag.changed = movedOrResized;

      let valid = true;
      let issues: EnvironmentIssue[] | undefined;
      if (s.kind === 'equipment-instance' && s.instanceId && editor.environment) {
        const previewRes = moveOrResizeEquipmentInstance(editor.environment, s.instanceId, drag.gizmoNextRect);
        issues = previewRes.issues;
        valid = !previewRes.issues.some((i) => i.severity === 'error');
      } else if (s.kind === 'ground-region' && drag.kind === 'gizmo-resize') {
        // Flag overlapping foreign ground structures in red before commit
        let blocked = 0;
        for (let x = nextBounds.minCx; x <= nextBounds.maxCx; x++) {
          for (let z = nextBounds.minCz; z <= nextBounds.maxCz; z++) {
            const existing = canonical.ground[cellKey(x, z)];
            if (existing !== undefined && existing !== s.slug) blocked++;
          }
        }
        valid = blocked === 0;
        if (editor.environment) issues = auditEnvironmentGeometry(editor.environment);
      } else if (editor.environment && s.kind === 'ground-region') {
        issues = auditEnvironmentGeometry(editor.environment);
      }

      const verb = drag.kind === 'gizmo-move' ? 'Move' : 'Resize';
      optionsRef.current.onDragStructurePreview?.({
        rect: {
          worldCenterX: xM + widthM / 2 + offsetX,
          worldCenterZ: yM + heightM / 2 + offsetZ,
          widthM,
          heightM,
          elevationM: s.elevationM,
          approxHeightM: s.approxHeightM,
        },
        label: `${verb} ${s.label} · ${fmtMeters(widthM)} × ${fmtMeters(heightM)} m${!valid ? ' · Blocked!' : ''}`,
        valid,
        issues,
      });
      return;
    }

    if (drag.kind === 'select-click') return;

    if (!drag.kind) {
      if (!canonical) return;
      sharedRaycaster.setFromCamera(sharedNDC.set(ndcX, ndcY), camera);

      const portalHit = tool === 'select'
        ? raycastStructurePortals(sharedRaycaster.ray, editor.structurePortals, baseY)
        : null;
      const nextPortalKey = portalHit?.portal.regionKey ?? null;
      if (nextPortalKey !== lastHoverPortalRef.current) {
        lastHoverPortalRef.current = nextPortalKey;
        optionsRef.current.onHoverPortal?.(portalHit?.portal ?? null);
      }

      const tf = optionsRef.current.terrainFieldRef?.current ?? FLAT_TERRAIN_FIELD;
      let pick = pickSpatialTarget(
        sharedRaycaster.ray,
        canonical,
        editor.environment,
        editor.movableStructures,
        editor.activeTarget,
        baseY,
        { preferFloor: tool !== 'select' },
      );
      if (tf.isSloped && (canonical.surface ?? 'outdoor') === 'outdoor' && (!pick || pick.kind === 'floor')) {
        const hit = tf.raycastTerrain(sharedRaycaster.ray, baseY);
        if (hit) {
          const x = Math.floor((hit.wx + canonical.widthM / 2) / canonical.cellM);
          const y = Math.floor((hit.wz + canonical.heightM / 2) / canonical.cellM);
          if (x >= 0 && y >= 0 && x < planCols(canonical) && y < planRows(canonical)) {
            pick = {
              kind: 'floor',
              cell: { x, y, key: cellKey(x, y) },
              elevationM: tf.offsetAt(hit.wx, hit.wz),
              hitPoint: new THREE.Vector3(hit.wx, hit.wy, hit.wz),
            };
          }
        }
      }
      if (!pick) {
        if (lastHoverKeyRef.current !== null) {
          lastHoverKeyRef.current = null;
          optionsRef.current.onHoverPick?.(null);
          onHoverCellRef.current?.(null);
        }
        return;
      }
      const hoverSig = `${pick.kind}:${pick.cell.key}:${pick.elevationM.toFixed(2)}`;
      if (hoverSig !== lastHoverKeyRef.current) {
        lastHoverKeyRef.current = hoverSig;
        // Write pick BEFORE cell callback so consumers reading hoverPickRef inside onHoverCell see the live pick.
        optionsRef.current.onHoverPick?.(pick);
        onHoverCellRef.current?.(pick.cell);
      }
      return;
    }

    const cell = getCellFromRaycast(camera, scene, ndcX, ndcY);
    if (!cell) return;

    drag.lastX = cell.x;
    drag.lastY = cell.y;

    if (drag.kind === 'paint') {
      applyBrushAt(cell.x, cell.y);
      drag.changed = true;
    }
    if (drag.kind === 'rect') {
      setRectPreview({ x0: drag.startX, y0: drag.startY, x1: cell.x, y1: cell.y, color: rectPreviewColor(), kind: 'rect' });
    }
    if (drag.kind === 'line') {
      setRectPreview({
        x0: drag.startX,
        y0: drag.startY,
        x1: cell.x,
        y1: cell.y,
        color: rectPreviewColor(),
        kind: 'line',
        cells: bresenhamCells(drag.startX, drag.startY, cell.x, cell.y),
      });
    }
  }, [
    activeCanonicalPlan,
    activeAsset,
    applyBrushAt,
    editor.activeCrop,
    editor.activeTarget,
    editor.environment,
    editor.movableStructures,
    editor.rectMode,
    editor.structurePortals,
    getCellFromRaycast,
    intersectPlaneCell,
    setRectPreview,
    tool,
  ]);

  const handlePointerUp = useCallback((
    camera: THREE.Camera,
    scene: THREE.Scene,
    ndcX?: number,
    ndcY?: number,
    clientX = 0,
    clientY = 0,
  ) => {
    const drag = dragRef.current;
    const plan = planRef.current;

    if (drag.kind === 'gizmo-move' || drag.kind === 'gizmo-resize') {
      optionsRef.current.onSetOrbitPaused?.(false);
      optionsRef.current.onDragStructurePreview?.(null);
      const s = drag.gizmoStructure;
      if (drag.changed && s) {
        if (s.kind === 'equipment-instance' && s.instanceId && drag.gizmoNextRect) {
          void moveEquipmentInstance(s.instanceId, drag.gizmoNextRect);
        } else if (s.kind === 'ground-region') {
          if (drag.kind === 'gizmo-move' && (drag.gizmoDx || drag.gizmoDy)) {
            void moveStructureRegion(s.cells, drag.gizmoDx ?? 0, drag.gizmoDy ?? 0).then((res) => {
              if (res?.changed) {
                const nextRegionKey = `${s.slug}@${res.bounds.minCx},${res.bounds.minCz}`;
                optionsRef.current.onSelectStructure?.({
                  ...s,
                  id: `ground:${nextRegionKey}`,
                  regionKey: nextRegionKey,
                  bounds: res.bounds,
                  cells: res.newCells,
                });
              }
            });
          } else if (drag.kind === 'gizmo-resize' && drag.gizmoNextBounds) {
            void resizeStructureRegion(s.slug, s.bounds, drag.gizmoNextBounds).then((res) => {
              if (res?.changed) {
                optionsRef.current.onSelectStructure?.({
                  ...s,
                  id: `ground:${res.regionKey}`,
                  regionKey: res.regionKey,
                  bounds: res.bounds,
                  widthM: res.widthM,
                  heightM: res.heightM,
                });
              }
            });
          }
        }
      }
      dragRef.current = { kind: null, before: null, changed: false, startX: 0, startY: 0, lastX: 0, lastY: 0, downClientX: 0, downClientY: 0 };
      return;
    }

    if (drag.kind === 'select-click') {
      const movedPx = Math.hypot(clientX - drag.downClientX, clientY - drag.downClientY);
      if (movedPx < 6) {
        if (optionsRef.current.onSketchClick && ndcX !== undefined && ndcY !== undefined) {
          const canonical = activeCanonicalPlan();
          if (canonical) {
            const baseY = optionsRef.current.getBaseY?.() ?? 0;
            const target = editor.activeTarget;
            const activeTargetElev = target.kind === 'growing-level'
              ? (editor.environment?.layout?.growingSpaces
                  .find((s) => s.id === target.growingSpaceId)
                  ?.levels.find((l) => l.id === target.levelId)?.elevationM ?? 0)
              : 0;
            const elevationM = drag.downPick?.kind === 'growing-level'
              ? drag.downPick.elevationM
              : activeTargetElev;
            sharedRaycaster.setFromCamera(sharedNDC.set(ndcX, ndcY), camera);
            sharedGroundPlane.constant = -(baseY + elevationM);
            if (sharedRaycaster.ray.intersectPlane(sharedGroundPlane, sharedHitPoint)) {
              const xM = Math.max(0, Math.min(canonical.widthM, sharedHitPoint.x + canonical.widthM / 2));
              const yM = Math.max(0, Math.min(canonical.heightM, sharedHitPoint.z + canonical.heightM / 2));
              if (optionsRef.current.onSketchClick(xM, yM, elevationM)) {
                dragRef.current = { kind: null, before: null, changed: false, startX: 0, startY: 0, lastX: 0, lastY: 0, downClientX: 0, downClientY: 0 };
                return;
              }
            }
          }
        }
        const pick = drag.downPick;
        if (pick?.kind === 'growing-level') {
          selectTarget(growingTargetKey(pick.target));
          setSelectedKey(pick.cell.key);
          optionsRef.current.onSelectStructure?.(null);
        } else if (pick?.kind === 'structure') {
          optionsRef.current.onSelectStructure?.(pick.structure);
          setSelectedKey(pick.cell.key);
        } else if (pick?.kind === 'floor') {
          optionsRef.current.onSelectStructure?.(null);
          setSelectedKey(pick.cell.key);
        } else {
          optionsRef.current.onSelectStructure?.(null);
        }
        optionsRef.current.onSelectPick?.(pick ?? null);
      }
      dragRef.current = { kind: null, before: null, changed: false, startX: 0, startY: 0, lastX: 0, lastY: 0, downClientX: 0, downClientY: 0 };
      return;
    }

    if (drag.kind === 'rect' || drag.kind === 'line') {
      const released = ndcX !== undefined && ndcY !== undefined
        ? getCellFromRaycast(camera, scene, ndcX, ndcY)
        : null;
      const endX = released?.x ?? drag.lastX;
      const endY = released?.y ?? drag.lastY;
      if (drag.kind === 'rect') {
        drag.changed = applyRect(drag.startX, drag.startY, endX, endY) || drag.changed;
      } else {
        drag.changed = applyLineCells(drag.startX, drag.startY, endX, endY) || drag.changed;
      }
      setRectPreview(null);
    }

    if (drag.changed && drag.before && plan) {
      if (editor.featureEnabled && drag.beforeEnvironment && editor.dragRef.current.environmentChanged) {
        void editor.commitExternalEnvironmentMutation(drag.beforeEnvironment, drag.targetBefore ?? { kind: 'floor' }).catch(() => undefined);
      } else {
        replacePlan(structuredClone(plan), { save: true, recordHistory: drag.before });
      }
      editor.dragRef.current.environmentChanged = false;
    }

    dragRef.current = { kind: null, before: null, changed: false, startX: 0, startY: 0, lastX: 0, lastY: 0, downClientX: 0, downClientY: 0 };
  }, [
    applyLineCells,
    applyRect,
    editor.activeTarget,
    editor.commitExternalEnvironmentMutation,
    editor.dragRef,
    editor.environment,
    editor.featureEnabled,
    getCellFromRaycast,
    moveEquipmentInstance,
    moveStructureRegion,
    planRef,
    replacePlan,
    resizeStructureRegion,
    selectTarget,
    setRectPreview,
    setSelectedKey,
  ]);

  const handleDoubleClick = useCallback((camera: THREE.Camera, _scene: THREE.Scene, ndcX: number, ndcY: number) => {
    if (tool !== 'select') return;
    const baseY = optionsRef.current.getBaseY?.() ?? 0;
    sharedRaycaster.setFromCamera(sharedNDC.set(ndcX, ndcY), camera);

    // Belt-and-braces: if a prior gizmo drag was interrupted without pointerup, restore orbit first.
    if (dragRef.current.kind === 'gizmo-move' || dragRef.current.kind === 'gizmo-resize') {
      optionsRef.current.onSetOrbitPaused?.(false);
      optionsRef.current.onDragStructurePreview?.(null);
      dragRef.current.kind = null;
    }
    const hit = raycastStructurePortals(sharedRaycaster.ray, editor.structurePortals, baseY);
    if (hit) {
      optionsRef.current.onEnterPortal?.(hit.portal);
    }
  }, [editor.structurePortals, tool]);

  const handlePointerCancel = useCallback(() => {
    const drag = dragRef.current;
    if (drag.kind === 'gizmo-move' || drag.kind === 'gizmo-resize') {
      optionsRef.current.onSetOrbitPaused?.(false);
      optionsRef.current.onDragStructurePreview?.(null);
    }
    if (drag.kind === 'rect' || drag.kind === 'line') {
      setRectPreview(null);
    }
    dragRef.current = {
      kind: null,
      before: null,
      changed: false,
      startX: 0,
      startY: 0,
      lastX: 0,
      lastY: 0,
      downClientX: 0,
      downClientY: 0,
    };
  }, [setRectPreview]);

  const handlePointerLeave = useCallback(() => {
    if (lastHoverKeyRef.current !== null) {
      lastHoverKeyRef.current = null;
      optionsRef.current.onHoverPick?.(null);
      onHoverCellRef.current?.(null);
    }
    if (lastHoverPortalRef.current !== null) {
      lastHoverPortalRef.current = null;
      optionsRef.current.onHoverPortal?.(null);
    }
  }, []);

  return {
    getCellFromRaycast,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    handleDoubleClick,
    handlePointerLeave,
  };
}
