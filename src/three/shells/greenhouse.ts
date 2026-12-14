/**
 * Architectural PBR Venlo Glass Greenhouse Shell.
 *
 * Features:
 * - Weathered brick knee wall (0.55 m) with cast-stone sill coping (interrupted
 *   cleanly at the south double entrance doorway).
 * - Slim 4 cm white/anodized-aluminum mullions at ~0.65 m pitch & smooth
 *   low-roughness architectural glass panes (zero 10 cm voxel stair-steps).
 * - Automatic multi-bay Venlo gutter-connected pitched roofs when widthM >= 10 m
 *   with valley gutters, interior columns, and real standing headroom everywhere.
 * - Hinged open ridge ventilation sashes on galvanized push-rod stays.
 * - Glazed aluminum double entrance door on south (+Z) wall.
 * - ZERO floor slab covering `ground.ts`.
 */
import * as THREE from 'three';
import { getShellTextures } from '@/three/shellTextures';
import {
  addBox,
  addPlane,
  addStrut,
  createShellAssembly,
  resolveShellHeight,
  type ShellSpec,
} from './common';

export function makeArchGreenhouseShell(spec: ShellSpec): THREE.Group {
  const H = resolveShellHeight(spec, 2.9, 1.6);
  const asm = createShellAssembly('arch:greenhouse', spec, H, 'south');
  const { root, frame, wallNorth, wallSouth, wallEast, wallWest, roof, widthM, depthM, halfW, halfD, scale } = asm;
  const tex = getShellTextures();

  // Multi-bay Venlo gutter-connected roofs when width >= 14 m. Always choose an
  // odd bay count (1, 3, 5…) so the central bay spans cleanly over the doorway
  // and central walkway at X = 0 instead of dropping a column in the sightline.
  const rawBays = widthM >= 14 ? Math.max(3, Math.round(widthM / 6.5)) : 1;
  const bays = rawBays > 1 && rawBays % 2 === 0 ? rawBays + 1 : rawBays;
  const bayW = widthM / bays;
  const ridgeRise = Math.min(0.65, Math.max(0.28, bayW * 0.16));
  const eaveH = Math.max(1.2, Math.min(H - 0.28, Math.max(2.0 * scale, H - ridgeRise)));
  const actualRise = Math.max(0.25, H - eaveH);
  const kneeH = Math.min(0.55, eaveH * 0.26);
  const wallT = 0.08 * (0.65 + 0.35 * scale);
  const mullionW = 0.04 * (0.7 + 0.3 * scale);

  // --- Calibrated PBR Materials ---------------------------------------------
  const brickMat = new THREE.MeshStandardMaterial({
    color: tex.brick.map ? '#ffffff' : '#8c4a38',
    map: tex.brick.map,
    bumpMap: tex.brick.bumpMap,
    bumpScale: 0.010,
    roughness: 0.88,
    metalness: 0.02,
  });
  const sillMat = new THREE.MeshStandardMaterial({
    color: '#c7ccd2',
    roughness: 0.74,
    metalness: 0.06,
  });
  const aluMat = new THREE.MeshStandardMaterial({
    color: '#e2e7ee',
    roughness: 0.32,
    metalness: 0.64,
    envMapIntensity: 1.15,
  });
  const darkAluMat = new THREE.MeshStandardMaterial({
    color: '#9aa4b0',
    roughness: 0.36,
    metalness: 0.72,
    envMapIntensity: 1.1,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#d8f0fb',
    transparent: true,
    opacity: 0.24,
    roughness: 0.08,
    metalness: 0.14,
    envMapIntensity: 1.55,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  // --- 1. Always-Visible Structural Aluminum Skeleton (`frame`) -------------
  const colSz = 0.065 * (0.7 + 0.3 * scale);
  const rafterCount = Math.max(2, Math.min(14, Math.round(depthM / 1.8) + 1));

  // Corner & valley gutter posts + top eave/valley beams
  for (let b = 0; b <= bays; b++) {
    const gx = -halfW + b * bayW;
    const isOuter = b === 0 || b === bays;
    const beamX = isOuter ? gx + (b === 0 ? colSz / 2 : -colSz / 2) : gx;

    // Longitudinal eave / Venlo valley gutter beam along Z
    addBox(frame, isOuter ? colSz : 0.11, 0.075, depthM, beamX, eaveH, 0, isOuter ? aluMat : darkAluMat);

    // Structural stanchion columns along Z (fewer interior posts so growing bays stay clear)
    const postStep = isOuter ? Math.max(1, Math.floor((rafterCount - 1) / 6)) : Math.max(2, Math.floor((rafterCount - 1) / 3));
    for (let i = 0; i < rafterCount; i++) {
      if (i !== 0 && i !== rafterCount - 1 && i % postStep !== 0) continue;
      const gz = -halfD + (i / (rafterCount - 1)) * depthM;
      const pz = gz === -halfD ? gz + colSz / 2 : gz === halfD ? gz - colSz / 2 : gz;
      addBox(frame, colSz, eaveH, colSz, beamX, eaveH / 2, pz, aluMat);
    }
  }

  // Per-bay ridge beams, pitched roof rafters & horizontal tie-chord trusses
  const slopeHalfW = bayW / 2;
  const slopeLen = Math.hypot(slopeHalfW, actualRise);
  const slopeAngle = Math.atan2(actualRise, slopeHalfW);

  for (let b = 0; b < bays; b++) {
    const bayCx = -halfW + (b + 0.5) * bayW;
    const leftX = -halfW + b * bayW;
    const rightX = leftX + bayW;

    // Ridge beam running along Z
    addBox(frame, 0.06, 0.07, depthM, bayCx, H - 0.02, 0, aluMat);

    for (let i = 0; i < rafterCount; i++) {
      const rz = -halfD + (i / (rafterCount - 1)) * depthM;
      const zAdj = i === 0 ? rz + 0.025 : i === rafterCount - 1 ? rz - 0.025 : rz;
      // Left & right pitched rafters
      addBox(frame, slopeLen, 0.045, 0.04, bayCx - slopeHalfW / 2, eaveH + actualRise / 2, zAdj, aluMat, { rotZ: slopeAngle });
      addBox(frame, slopeLen, 0.045, 0.04, bayCx + slopeHalfW / 2, eaveH + actualRise / 2, zAdj, aluMat, { rotZ: -slopeAngle });
      // Slim Venlo truss tie chord + central king-post on interior frames
      if (bayW >= 2.2) {
        addBox(frame, bayW - 0.08, 0.026, 0.026, bayCx, eaveH + 0.02, zAdj, darkAluMat);
        addBox(frame, 0.026, actualRise - 0.06, 0.026, bayCx, eaveH + actualRise / 2, zAdj, darkAluMat);
      }
      // Subtle diagonal purlin rods
      if (i === 0 || i === rafterCount - 1) {
        addStrut(frame, new THREE.Vector3(leftX + 0.06, eaveH, zAdj), new THREE.Vector3(bayCx, H - 0.04, zAdj), 0.008, darkAluMat);
        addStrut(frame, new THREE.Vector3(rightX - 0.06, eaveH, zAdj), new THREE.Vector3(bayCx, H - 0.04, zAdj), 0.008, darkAluMat);
      }
    }
  }

  // Helper: add glazed wall segment with brick knee wall, stone coping sill, 0.65m mullions & smooth glass
  const addGlazedSegment = (
    parent: THREE.Object3D,
    side: 'north' | 'south' | 'east' | 'west',
    spanCenter: number,
    spanLen: number,
    outerCoord: number,
  ) => {
    if (spanLen <= 0.05) return;
    const glassH = eaveH - kneeH - 0.04;
    const glassMidY = kneeH + 0.02 + glassH / 2;
    const mCount = Math.max(1, Math.min(28, Math.round(spanLen / 0.65)));
    const step = spanLen / mCount;

    if (side === 'north' || side === 'south') {
      const sign = side === 'south' ? -1 : 1;
      const wallZ = outerCoord + sign * (wallT / 2);
      const glassZ = outerCoord + sign * (wallT * 0.5);
      // Weathered brick knee wall + cast-stone sill cap
      addBox(parent, spanLen, kneeH, wallT, spanCenter, kneeH / 2, wallZ, brickMat, { tilesPerMeter: 1.6 });
      addBox(parent, spanLen + 0.01, 0.032, wallT + 0.022, spanCenter, kneeH + 0.016, wallZ, sillMat);
      // Smooth crystal-clear glass glazing sheet
      addPlane(parent, spanLen, glassH, spanCenter, glassMidY, glassZ, glassMat, { rotY: side === 'south' ? 0 : Math.PI });
      // Slim 4 cm vertical aluminum mullions + horizontal transom bar
      addBox(parent, spanLen, 0.032, 0.032, spanCenter, kneeH + glassH * 0.55, glassZ, aluMat);
      for (let i = 0; i <= mCount; i++) {
        const mx = spanCenter - spanLen / 2 + i * step;
        addBox(parent, mullionW, glassH, 0.036, mx, glassMidY, glassZ, aluMat);
      }
    } else {
      const sign = side === 'east' ? -1 : 1;
      const wallX = outerCoord + sign * (wallT / 2);
      const glassX = outerCoord + sign * (wallT * 0.5);
      addBox(parent, wallT, kneeH, spanLen, wallX, kneeH / 2, spanCenter, brickMat, { tilesPerMeter: 1.6 });
      addBox(parent, wallT + 0.022, 0.032, spanLen + 0.01, wallX, kneeH + 0.016, spanCenter, sillMat);
      addPlane(parent, spanLen, glassH, glassX, glassMidY, spanCenter, glassMat, { rotY: side === 'east' ? Math.PI / 2 : -Math.PI / 2 });
      addBox(parent, 0.032, 0.032, spanLen, glassX, kneeH + glassH * 0.55, spanCenter, aluMat);
      for (let i = 0; i <= mCount; i++) {
        const mz = spanCenter - spanLen / 2 + i * step;
        addBox(parent, 0.036, glassH, mullionW, glassX, glassMidY, mz, aluMat);
      }
    }
  };

  // Helper: triangular glazed Venlo gable pediment for each bay on North & South walls
  const addGableTriangles = (parent: THREE.Object3D, zPos: number) => {
    for (let b = 0; b < bays; b++) {
      const bayCx = -halfW + (b + 0.5) * bayW;
      const shape = new THREE.Shape();
      shape.moveTo(-slopeHalfW, 0);
      shape.lineTo(slopeHalfW, 0);
      shape.lineTo(0, actualRise);
      shape.closePath();
      const geo = new THREE.ShapeGeometry(shape);
      const mesh = new THREE.Mesh(geo, glassMat);
      mesh.position.set(bayCx, eaveH, zPos);
      parent.add(mesh);

      // Vertical gable mullions inside triangle
      const gSteps = Math.max(2, Math.min(8, Math.round(bayW / 0.85)));
      for (let k = 1; k < gSteps; k++) {
        const frac = k / gSteps;
        const gx = -slopeHalfW + frac * bayW;
        const gh = actualRise * (1 - Math.abs(gx) / slopeHalfW);
        if (gh > 0.06) {
          addBox(parent, mullionW * 0.85, gh, 0.032, bayCx + gx, eaveH + gh / 2, zPos, aluMat);
        }
      }
    }
  };

  // --- 2. Four Glazed Walls with Brick Knee Wall ----------------------------
  addGlazedSegment(wallNorth, 'north', 0, widthM, -halfD);
  addGableTriangles(wallNorth, -halfD + wallT * 0.5);

  addGlazedSegment(wallEast, 'east', 0, depthM, halfW);
  addGlazedSegment(wallWest, 'west', 0, depthM, -halfW);

  // South (+Z) wall with glazed double entrance door centered in bay 0 (or center)
  const doorW = Math.min(1.35, widthM * 0.42);
  const doorH = Math.min(eaveH - 0.10, 2.05);
  const leftSpan = (widthM - doorW) / 2;
  if (leftSpan > 0.15) {
    addGlazedSegment(wallSouth, 'south', -halfW + leftSpan / 2, leftSpan, halfD);
    addGlazedSegment(wallSouth, 'south', halfW - leftSpan / 2, leftSpan, halfD);
    // Transom glass above double door
    if (eaveH - doorH > 0.08) {
      addPlane(wallSouth, doorW, eaveH - doorH, 0, doorH + (eaveH - doorH) / 2, halfD - wallT * 0.5, glassMat);
    }
  } else {
    addGlazedSegment(wallSouth, 'south', 0, widthM, halfD);
  }
  addGableTriangles(wallSouth, halfD - wallT * 0.5);

  // Glazed double entrance door jambs & open leaves (in `frame` so doorway reads crisp)
  const doorZ = halfD - wallT * 0.5;
  addBox(frame, 0.055, doorH, 0.055, -doorW / 2, doorH / 2, doorZ, aluMat);
  addBox(frame, 0.055, doorH, 0.055, doorW / 2, doorH / 2, doorZ, aluMat);
  addBox(frame, doorW + 0.06, 0.055, 0.055, 0, doorH, doorZ, aluMat);
  // Twin glazed door leaves standing neatly ajar inside the jambs (inside footprint so Box3 stays exact!)
  const leafW = doorW * 0.48;
  for (const side of [-1, 1]) {
    const leafGroup = new THREE.Group();
    leafGroup.position.set(side * (doorW / 2 - 0.025), 0, doorZ);
    leafGroup.rotation.y = side * -1.15; // swung inward cleanly inside footprint
    const cx = -side * (leafW / 2);
    addBox(leafGroup, leafW, 0.045, 0.032, cx, 0.04, 0, aluMat);
    addBox(leafGroup, leafW, 0.045, 0.032, cx, doorH - 0.03, 0, aluMat);
    addBox(leafGroup, leafW, 0.032, 0.032, cx, kneeH, 0, aluMat);
    addBox(leafGroup, 0.04, doorH - 0.04, 0.032, -side * (leafW - 0.02), doorH / 2, 0, aluMat);
    addBox(leafGroup, 0.04, doorH - 0.04, 0.032, -side * 0.02, doorH / 2, 0, aluMat);
    addPlane(leafGroup, leafW - 0.06, doorH - 0.12, cx, doorH / 2, 0, glassMat);
    // Stainless door handle pull
    addBox(leafGroup, 0.018, 0.14, 0.045, -side * (leafW - 0.07), 1.0, 0, darkAluMat);
    wallSouth.add(leafGroup);
  }

  // --- 3. Multi-Bay Venlo Sloped Glass Roof + Hinged Open Ridge Vents -------
  const roofBarCount = Math.max(3, Math.min(24, Math.round(depthM / 0.85)));
  const roofBarStep = depthM / roofBarCount;
  const ventPitch = 0.36; // ~21° propped-open ridge vent tilt

  for (let b = 0; b < bays; b++) {
    const bayCx = -halfW + (b + 0.5) * bayW;
    // Left and right smooth roof glazing panes
    for (const side of [-1, 1]) {
      const midX = bayCx + side * (slopeHalfW / 2);
      const midY = eaveH + actualRise / 2;
      const paneGroup = new THREE.Group();
      paneGroup.position.set(midX, midY, 0);
      paneGroup.rotation.z = -side * slopeAngle;
      addPlane(paneGroup, slopeLen, depthM, 0, 0, 0, glassMat, { rotX: -Math.PI / 2 });

      // Crisp 3.5 cm aluminum roof glazing bars along the slope
      for (let i = 1; i < roofBarCount; i++) {
        const bz = -halfD + i * roofBarStep;
        addBox(paneGroup, slopeLen, 0.026, 0.026, 0, 0.01, bz, aluMat);
      }
      roof.add(paneGroup);

      // Alternating hinged open ridge vents propped up on slender galvanized stays
      const ventCount = Math.max(1, Math.min(4, Math.floor(depthM / 3.2)));
      const ventLen = Math.min(1.3, depthM * 0.28);
      const ventDepth = Math.min(0.62, slopeLen * 0.42);
      for (let v = 0; v < ventCount; v++) {
        if ((v + b + (side > 0 ? 1 : 0)) % 2 !== 0 && ventCount > 1) continue;
        const vz = ((v + 0.5) / ventCount - 0.5) * (depthM - 1.2);
        const ventPivot = new THREE.Group();
        ventPivot.position.set(bayCx, H, vz);
        ventPivot.rotation.z = -side * (slopeAngle - ventPitch);
        const vx = side * (ventDepth / 2);
        addBox(ventPivot, ventDepth, 0.024, 0.026, vx, 0, -ventLen / 2, aluMat);
        addBox(ventPivot, ventDepth, 0.024, 0.026, vx, 0, ventLen / 2, aluMat);
        addBox(ventPivot, 0.026, 0.024, ventLen, side * ventDepth, 0, 0, aluMat);
        addPlane(ventPivot, ventDepth - 0.03, ventLen - 0.03, vx, 0, 0, glassMat, { rotX: -Math.PI / 2 });
        roof.add(ventPivot);

        // Slender push-rod vent stay connecting eave slope to propped sash tip
        const tipX = bayCx + side * Math.cos(slopeAngle - ventPitch) * ventDepth;
        const tipY = H - Math.sin(slopeAngle - ventPitch) * ventDepth;
        const baseX = bayCx + side * Math.cos(slopeAngle) * ventDepth;
        const baseY = H - Math.sin(slopeAngle) * ventDepth;
        addStrut(roof, new THREE.Vector3(baseX, baseY, vz), new THREE.Vector3(tipX, tipY, vz), 0.006, darkAluMat);
      }
    }
  }

  return root;
}
