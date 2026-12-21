/**
 * Architectural PBR Gothic-Arch Commercial High Tunnel (Hoophouse).
 *
 * Features:
 * - Automatically orients tunnel length along the LONG axis (`alongX = widthM > depthM`)
 *   so arches, purlins, valley gutters, and crop rows align cleanly with the interior
 *   camera sightline — zero transverse poly strips cutting across eye level!
 * - Odd-count multi-bay gutter-connected Gothic arches (`1` or `3` bays across span)
 *   with high commercial eave headroom (`hipH ≈ 2.1 m` on multi-bay halls, well above
 *   1.7 m standing eye level and crop trellises) so the central Gothic nave arches
 *   unobstructed directly over the central aisle.
 * - Real CC0 Poly Haven cedar PBR baseboards, hipboards, and framed doorway jambs.
 * - Gleaming galvanized steel tubular Gothic arch bows (`TubeGeometry`), ridge &
 *   mid-slope purlins, diagonal end-bay wind braces, and overhead crop-wire rails.
 * - Rolled-up translucent poly side curtains tucked neatly on galvanized crank pipes
 *   strictly along the two outer exterior sidewalls.
 * - Luminous diffused double-poly curved roof skin + framed polycarbonate Gothic
 *   end-walls with twin propped-open entrance doors at the far gable end.
 * - ZERO fake soil mounds or floor slabs.
 */
import * as THREE from 'three';
import { getPbrTextureSet } from '@/three/pbrAssets';
import { attachGlazingWeatherShader } from '@/three/weatherSurface';
import {
  addBox,
  addCylinder,
  addPlane,
  addStrut,
  addTube,
  createShellAssembly,
  mergeShellAssembly,
  resolveShellHeight,
  type ShellSpec,
} from './common';

/** Sample a graceful Gothic-arch point along t in [0..1] across a single bay span. */
function gothicArchXY(t: number, baySpan: number, hipH: number, peakH: number): [number, number] {
  const half = baySpan / 2;
  const u = (t - 0.5) * 2; // -1..+1
  const absU = Math.abs(u);
  // Pointed Gothic catenary profile: crisp snow-shedding ridge peak & broad shoulder clearance
  const s = u * half;
  const rise = peakH - hipH;
  const y = hipH + rise * Math.pow(Math.max(0, 1 - Math.pow(absU, 1.55)), 0.82);
  return [s, y];
}

/** Build a smooth lofted curved poly roof mesh for one Gothic arch bay spanning runM. */
function buildCurvedBaySkin(
  bayCs: number,
  baySpan: number,
  runM: number,
  hipH: number,
  peakH: number,
  archSegs: number,
  alongX: boolean,
): THREE.BufferGeometry {
  const halfRun = runM / 2;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let ri = 0; ri <= 1; ri++) {
    const r = ri === 0 ? -halfRun : halfRun;
    for (let ai = 0; ai <= archSegs; ai++) {
      const t = ai / archSegs;
      const [ls, y] = gothicArchXY(t, baySpan, hipH, peakH);
      if (alongX) {
        positions.push(r, y, bayCs + ls);
      } else {
        positions.push(bayCs + ls, y, r);
      }
      uvs.push(t, ri);
    }
  }

  const row = archSegs + 1;
  for (let ai = 0; ai < archSegs; ai++) {
    const a = ai;
    const b = ai + 1;
    const c = row + ai;
    const d = row + ai + 1;
    indices.push(a, c, b, b, c, d);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function makeArchHoophouseShell(spec: ShellSpec): THREE.Group {
  const H = resolveShellHeight(spec, 3.2, 1.6);
  const asm = createShellAssembly('arch:hoophouse', spec, H, 'south');
  const { root, frame, wallNorth, wallSouth, wallEast, wallWest, roof, widthM, depthM, scale } = asm;

  // Always orient the tunnel along the LONG axis so arches & gutters run parallel
  // to the interior camera sightline (X on Farm 8's 30×16 m tunnel).
  const alongX = widthM > depthM;
  const runM = alongX ? widthM : depthM;
  const spanM = alongX ? depthM : widthM;
  const halfRun = runM / 2;
  const halfSpan = spanM / 2;

  const sideNegWall = alongX ? wallNorth : wallWest;
  const sidePosWall = alongX ? wallSouth : wallEast;
  const endNegWall = alongX ? wallWest : wallNorth;
  const endPosWall = alongX ? wallEast : wallSouth;

  // Odd bay count across spanM (1 or 3) so the central Gothic nave arches
  // directly over the central aisle (cross = 0) with zero center valley/posts.
  const rawBays = spanM >= 13 ? Math.max(3, Math.round(spanM / 5.5)) : 1;
  const bays = rawBays > 1 && rawBays % 2 === 0 ? rawBays + 1 : rawBays;
  const baySpan = spanM / bays;

  // High commercial eave/gutter clearance on multi-bay halls (~2.11 m on H=3.2 m)
  // keeps every valley gutter & poly arch cleanly above 1.70 m standing eye height.
  const hipH = bays > 1
    ? Math.min(2.12, Math.max(1.25, H * 0.66))
    : Math.min(1.55, Math.max(0.85, H * 0.48));
  const baseH = Math.min(0.18, hipH * 0.20);
  // Exterior roll-up side-curtain hipboard sits at authentic waist/chest ventilation height
  const curtainTopH = Math.min(1.22, hipH * 0.68);
  const bowR = 0.024 * (0.7 + 0.3 * scale); // Ø4.8 cm galvanized tubular steel arch

  // Coordinate mappers from canonical (s = across span, y = height, r = along run) → world (x, y, z)
  const pt = (s: number, y: number, r: number): THREE.Vector3 =>
    alongX ? new THREE.Vector3(r, y, s) : new THREE.Vector3(s, y, r);

  const boxSR = (
    parent: THREE.Object3D,
    wS: number,
    hY: number,
    dR: number,
    s: number,
    y: number,
    r: number,
    mat: THREE.Material,
    tilesPerMeter?: number,
  ) => {
    if (alongX) {
      addBox(parent, dR, hY, wS, r, y, s, mat, tilesPerMeter ? { tilesPerMeter } : undefined);
    } else {
      addBox(parent, wS, hY, dR, s, y, r, mat, tilesPerMeter ? { tilesPerMeter } : undefined);
    }
  };

  const runCyl = (
    parent: THREE.Object3D,
    rad: number,
    len: number,
    segs: number,
    s: number,
    y: number,
    r: number,
    mat: THREE.Material,
  ) => {
    if (alongX) {
      addCylinder(parent, rad, rad, len, segs, r, y, s, mat, { rotZ: Math.PI / 2 });
    } else {
      addCylinder(parent, rad, rad, len, segs, s, y, r, mat, { rotX: Math.PI / 2 });
    }
  };

  const vertCyl = (
    parent: THREE.Object3D,
    rad: number,
    len: number,
    segs: number,
    s: number,
    y: number,
    r: number,
    mat: THREE.Material,
  ) => {
    if (alongX) {
      addCylinder(parent, rad, rad, len, segs, r, y, s, mat);
    } else {
      addCylinder(parent, rad, rad, len, segs, s, y, r, mat);
    }
  };

  // --- Calibrated PBR Materials ---------------------------------------------
  const cedarTex = getPbrTextureSet('cedar', 1, 1);
  const galvMat = new THREE.MeshStandardMaterial({
    color: '#d4dde6',
    roughness: 0.24,
    metalness: 0.88,
    envMapIntensity: 1.40,
  });
  const wireMat = new THREE.MeshStandardMaterial({
    color: '#adb7c2',
    roughness: 0.30,
    metalness: 0.85,
    envMapIntensity: 1.15,
  });
  const cedarMat = new THREE.MeshStandardMaterial({
    color: cedarTex.map ? '#d4b38e' : '#9c6b42',
    map: cedarTex.map,
    normalMap: cedarTex.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: cedarTex.roughnessMap,
    roughness: 0.84,
    metalness: 0.02,
    envMapIntensity: 0.42,
  });
  const polyMat = attachGlazingWeatherShader(
    new THREE.MeshStandardMaterial({
      color: '#f2f8fc',
      transparent: true,
      opacity: 0.20,
      roughness: 0.26,
      metalness: 0.04,
      envMapIntensity: 1.25,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    { isPoly: true, cacheId: 'shell-hoophouse' },
  );
  const rolledPolyMat = new THREE.MeshStandardMaterial({
    color: '#e9f1f7',
    roughness: 0.38,
    metalness: 0.04,
    envMapIntensity: 0.65,
  });
  const polycarbMat = new THREE.MeshStandardMaterial({
    color: '#e4f2fa',
    transparent: true,
    opacity: 0.23,
    roughness: 0.14,
    metalness: 0.08,
    envMapIntensity: 1.38,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const windMeshMat = new THREE.MeshStandardMaterial({
    color: '#252c34',
    transparent: true,
    opacity: 0.18,
    roughness: 0.90,
    metalness: 0.02,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  // --- 1. Galvanized Gothic Steel Arch Skeleton + Cedar Side Trim (`frame`) -
  const bowCount = Math.max(3, Math.min(17, Math.round(runM / 1.95) + 1));
  const archSamples = 18;

  // Outer sidewalls ONLY: cedar baseboard, cedar hipboard, and rolled-up poly side curtains on crank pipes
  for (const side of [-1, 1]) {
    const ws = side * (halfSpan - 0.025);
    // Cedar baseboard & roll-up ventilation hipboard + anodized aluminum wiggle-wire lock channels
    boxSR(frame, 0.042, baseH, runM, ws, baseH / 2, 0, cedarMat, 0.85);
    boxSR(frame, 0.042, 0.085, runM, ws, curtainTopH, 0, cedarMat, 0.85);
    const channelS = ws + side * 0.022;
    boxSR(frame, 0.014, 0.026, runM - 0.04, channelS, baseH - 0.012, 0, galvMat);
    boxSR(frame, 0.014, 0.026, runM - 0.04, channelS, curtainTopH + 0.024, 0, galvMat);
    // Top eave rail when hipH sits above the roll-up hipboard
    if (hipH - curtainTopH > 0.22) {
      boxSR(frame, 0.048, 0.055, runM, ws, hipH, 0, galvMat);
    }
    // Rolled-up translucent poly side curtain bundle resting neatly on galvanized crank pipe
    const curtainY = curtainTopH - 0.10;
    const curtainS = side * (halfSpan - 0.055);
    runCyl(frame, 0.044 * (0.7 + 0.3 * scale), runM - 0.08, 12, curtainS, curtainY, 0, rolledPolyMat);
    runCyl(frame, 0.014, runM, 8, curtainS, curtainY, 0, galvMat);
    // Hand-crank handle + anti-billow vertical curtain retainer ropes spaced along the sidewall
    boxSR(frame, 0.016, 0.14, 0.016, curtainS, curtainY - 0.06, halfRun - 0.03, galvMat);
    if (runM >= 4 && curtainTopH - baseH > 0.35) {
      const cordCount = Math.max(2, Math.min(8, Math.round(runM / 3.8)));
      for (let c = 1; c < cordCount; c++) {
        const cr = -halfRun + (c / cordCount) * runM;
        vertCyl(frame, 0.005, curtainTopH - baseH, 5, ws - side * 0.014, (curtainTopH + baseH) * 0.5, cr, wireMat);
      }
    }
  }

  // High overhead valley gutters & interior steel posts between multi-bay arches
  for (let b = 1; b < bays; b++) {
    const gs = -halfSpan + b * baySpan;
    // Galvanized steel valley rain gutter tucked high overhead at y = hipH (~2.11 m)
    boxSR(frame, 0.12, 0.068, runM, gs, hipH, 0, galvMat);
    // Slender interior stanchion posts spaced generously along the gutter line (clear of beds!)
    const postCount = Math.max(3, Math.min(7, Math.round(runM / 5.0) + 1));
    for (let i = 0; i < postCount; i++) {
      const pr = -halfRun + (i / (postCount - 1)) * runM;
      const rAdj = i === 0 ? pr + bowR : i === postCount - 1 ? pr - bowR : pr;
      vertCyl(frame, bowR * 1.12, hipH, 8, gs, hipH / 2, rAdj, galvMat);
      // Galvanized steel baseplate shoe
      boxSR(frame, 0.09, 0.016, 0.09, gs, 0.008, rAdj, galvMat);
    }
  }

  // Curved Gothic arches, longitudinal ridge/shoulder purlins, crop-support wires & end wind braces
  for (let b = 0; b < bays; b++) {
    const bayCs = -halfSpan + (b + 0.5) * baySpan;
    const negS = -halfSpan + b * baySpan;
    const posS = negS + baySpan;

    // Ridge purlin + 2 mid-slope purlins running full tunnel length
    runCyl(frame, bowR * 0.82, runM, 8, bayCs, H - bowR, 0, galvMat);
    for (const ptFrac of [0.26, 0.74]) {
      const [ps, py] = gothicArchXY(ptFrac, baySpan, hipH, H);
      runCyl(frame, bowR * 0.64, runM, 8, bayCs + ps, py - bowR * 0.55, 0, galvMat);
    }
    // High overhead crop-trellis support wire purlin running along the bay chord (above eye level)
    if (baySpan >= 3.0 && hipH >= 1.55) {
      runCyl(frame, 0.007, runM - 0.08, 6, bayCs - baySpan * 0.26, hipH + 0.05, 0, wireMat);
      runCyl(frame, 0.007, runM - 0.08, 6, bayCs + baySpan * 0.26, hipH + 0.05, 0, wireMat);
    }

    for (let i = 0; i < bowCount; i++) {
      const br = -halfRun + (i / (bowCount - 1)) * runM;
      const rAdj = i === 0 ? br + bowR : i === bowCount - 1 ? br - bowR : br;

      // Vertical straight ground-post legs + swaged anchor sleeves on the two outer sidewalls (0..hipH)
      if (b === 0) {
        vertCyl(frame, bowR, hipH, 8, negS + bowR, hipH / 2, rAdj, galvMat);
        vertCyl(frame, bowR * 1.28, Math.min(0.28, baseH + 0.12), 8, negS + bowR, Math.min(0.14, (baseH + 0.12) / 2), rAdj, wireMat);
      }
      if (b === bays - 1) {
        vertCyl(frame, bowR, hipH, 8, posS - bowR, hipH / 2, rAdj, galvMat);
        vertCyl(frame, bowR * 1.28, Math.min(0.28, baseH + 0.12), 8, posS - bowR, Math.min(0.14, (baseH + 0.12) / 2), rAdj, wireMat);
      }

      // Smooth curved Gothic tubular steel arch bow
      const pts: THREE.Vector3[] = [];
      for (let s = 0; s <= archSamples; s++) {
        const [ls, y] = gothicArchXY(s / archSamples, baySpan - bowR * 2, hipH, H - bowR);
        pts.push(pt(bayCs + ls, y, rAdj));
      }
      addTube(frame, pts, bowR, 20, 7, galvMat);

      // Galvanized ridge & shoulder U-bolt cross-connector clamps on every second bow
      if (i % 2 === 0 && baySpan >= 2.2) {
        boxSR(frame, 0.06, 0.055, 0.055, bayCs, H - bowR * 1.1, rAdj, wireMat);
        for (const ptFrac of [0.26, 0.74]) {
          const [ps, py] = gothicArchXY(ptFrac, baySpan, hipH, H);
          boxSR(frame, 0.05, 0.048, 0.048, bayCs + ps, py - bowR * 0.65, rAdj, wireMat);
        }
      }

      // High collar-tie chord across wide bays (well above eye height) for structural authenticity
      if (baySpan >= 3.8 && hipH >= 1.85 && i > 0 && i < bowCount - 1 && i % 2 === 0) {
        const [ls1, y1] = gothicArchXY(0.20, baySpan - bowR * 2, hipH, H - bowR);
        const [ls2, y2] = gothicArchXY(0.80, baySpan - bowR * 2, hipH, H - bowR);
        addStrut(frame, pt(bayCs + ls1, y1, rAdj), pt(bayCs + ls2, y2, rAdj), 0.009, galvMat, 6);
      }

      // Diagonal wind-bracing struts on the first & last outer bays
      if ((i === 0 || i === bowCount - 2) && runM >= 4.0) {
        const nextR = -halfRun + ((i + 1) / (bowCount - 1)) * runM;
        const rEnd = i + 1 === bowCount - 1 ? nextR - bowR : nextR;
        if (b === 0) {
          addStrut(frame, pt(negS + bowR, baseH + 0.08, rAdj), pt(negS + bowR, hipH - 0.06, rEnd), 0.011, galvMat, 6);
        }
        if (b === bays - 1) {
          addStrut(frame, pt(posS - bowR, baseH + 0.08, rAdj), pt(posS - bowR, hipH - 0.06, rEnd), 0.011, galvMat, 6);
        }
      }
    }
  }

  // --- 2. Outer Sidewall Windbreak Skirts & Upper Shoulder Poly (`sideNegWall`, `sidePosWall`)
  const skirtH = Math.max(0.05, curtainTopH - baseH - 0.14);
  const upperPolyH = Math.max(0, hipH - curtainTopH - 0.04);
  const addSidePanel = (parent: THREE.Object3D, sCoord: number, h: number, midY: number, mat: THREE.Material) => {
    if (alongX) {
      addPlane(parent, runM, h, 0, midY, sCoord, mat, { rotY: sCoord > 0 ? 0 : Math.PI });
    } else {
      addPlane(parent, runM, h, sCoord, midY, 0, mat, { rotY: sCoord > 0 ? Math.PI / 2 : -Math.PI / 2 });
    }
  };
  if (skirtH > 0.05) {
    const skirtMidY = baseH + skirtH / 2;
    addSidePanel(sidePosWall, halfSpan - 0.012, skirtH, skirtMidY, windMeshMat);
    addSidePanel(sideNegWall, -halfSpan + 0.012, skirtH, skirtMidY, windMeshMat);
  }
  if (upperPolyH > 0.05) {
    const upperMidY = curtainTopH + 0.02 + upperPolyH / 2;
    addSidePanel(sidePosWall, halfSpan - 0.014, upperPolyH, upperMidY, polyMat);
    addSidePanel(sideNegWall, -halfSpan + 0.014, upperPolyH, upperMidY, polyMat);
  }

  // --- 3. Framed Polycarbonate Gable End-Walls (`endNegWall`, `endPosWall`) -
  const buildEndWall = (parent: THREE.Object3D, rPos: number, withDoor: boolean) => {
    const doorW = Math.min(1.65, baySpan * 0.44);
    const doorH = Math.min(2.10, H * 0.72);
    const doorBay = Math.floor(bays / 2);

    for (let b = 0; b < bays; b++) {
      const bayCs = -halfSpan + (b + 0.5) * baySpan;
      const shape = new THREE.Shape();
      shape.moveTo(-baySpan / 2, 0);
      shape.lineTo(baySpan / 2, 0);
      shape.lineTo(baySpan / 2, hipH);
      for (let s = archSamples; s >= 0; s--) {
        const [ls, y] = gothicArchXY(s / archSamples, baySpan, hipH, H);
        shape.lineTo(ls, y);
      }
      shape.lineTo(-baySpan / 2, 0);
      shape.closePath();

      // Carve central twin doorway out of the center bay on the entrance end-wall
      if (withDoor && b === doorBay && doorW > 0.35 && doorH > 0.6) {
        const hole = new THREE.Path();
        hole.moveTo(-doorW / 2, 0.02);
        hole.lineTo(doorW / 2, 0.02);
        hole.lineTo(doorW / 2, doorH);
        hole.lineTo(-doorW / 2, doorH);
        hole.closePath();
        shape.holes.push(hole);

        // Cedar & steel framed doorway jambs + lintel
        boxSR(frame, 0.055, doorH, 0.055, bayCs - doorW / 2, doorH / 2, rPos, cedarMat, 0.85);
        boxSR(frame, 0.055, doorH, 0.055, bayCs + doorW / 2, doorH / 2, rPos, cedarMat, 0.85);
        boxSR(frame, doorW + 0.11, 0.06, 0.055, bayCs, doorH, rPos, cedarMat, 0.85);
        // Vertical studs rising from door posts up to the Gothic arch + peak gable exhaust shutter
        for (const side of [-1, 1]) {
          const ss = side * (doorW / 2);
          const tArch = (ss / baySpan) + 0.5;
          const [, topY] = gothicArchXY(tArch, baySpan, hipH, H);
          if (topY > doorH + 0.05) {
            boxSR(parent, 0.045, topY - doorH, 0.045, bayCs + ss, (topY + doorH) / 2, rPos, cedarMat, 0.85);
          }
        }
        const louverH = Math.min(0.42, (H - doorH) * 0.48);
        const louverW = Math.min(0.75, doorW * 0.55);
        if (louverH >= 0.22 && louverW >= 0.32) {
          const ly = doorH + 0.08 + louverH * 0.5;
          boxSR(parent, louverW, louverH, 0.04, bayCs, ly, rPos, galvMat);
          for (let sl = -1; sl <= 1; sl++) {
            boxSR(parent, louverW - 0.06, 0.018, 0.052, bayCs, ly + sl * (louverH * 0.24), rPos, wireMat);
          }
        }
        // Twin polycarbonate doors propped open cleanly inward (stays strictly inside footprint!)
        const leafW = doorW * 0.48;
        for (const side of [-1, 1]) {
          const leaf = new THREE.Group();
          const hingeS = bayCs + side * (doorW / 2 - 0.02);
          if (alongX) {
            // End wall at x = rPos (+halfW); local Z runs across span, rotY swings inward toward -X
            leaf.position.set(rPos, 0, hingeS);
            leaf.rotation.y = side * 1.2;
            const lz = -side * (leafW / 2);
            addBox(leaf, 0.032, 0.045, leafW, 0, 0.05, lz, cedarMat, { tilesPerMeter: 0.85 });
            addBox(leaf, 0.032, 0.045, leafW, 0, doorH - 0.04, lz, cedarMat, { tilesPerMeter: 0.85 });
            addBox(leaf, 0.032, 0.036, leafW, 0, doorH * 0.48, lz, cedarMat, { tilesPerMeter: 0.85 });
            addBox(leaf, 0.032, doorH - 0.04, 0.045, 0, doorH / 2, -side * (leafW - 0.02), cedarMat, { tilesPerMeter: 0.85 });
            addBox(leaf, 0.032, doorH - 0.04, 0.045, 0, doorH / 2, -side * 0.02, cedarMat, { tilesPerMeter: 0.85 });
            addPlane(leaf, leafW - 0.06, doorH - 0.10, 0, doorH / 2, lz, polycarbMat, { rotY: Math.PI / 2 });
          } else {
            leaf.position.set(hingeS, 0, rPos);
            leaf.rotation.y = side * -1.2;
            const lx = -side * (leafW / 2);
            addBox(leaf, leafW, 0.045, 0.032, lx, 0.05, 0, cedarMat, { tilesPerMeter: 0.85 });
            addBox(leaf, leafW, 0.045, 0.032, lx, doorH - 0.04, 0, cedarMat, { tilesPerMeter: 0.85 });
            addBox(leaf, leafW, 0.036, 0.032, lx, doorH * 0.48, 0, cedarMat, { tilesPerMeter: 0.85 });
            addBox(leaf, 0.045, doorH - 0.04, 0.032, -side * (leafW - 0.02), doorH / 2, 0, cedarMat, { tilesPerMeter: 0.85 });
            addBox(leaf, 0.045, doorH - 0.04, 0.032, -side * 0.02, doorH / 2, 0, cedarMat, { tilesPerMeter: 0.85 });
            addPlane(leaf, leafW - 0.06, doorH - 0.10, lx, doorH / 2, 0, polycarbMat);
          }
          parent.add(leaf);
        }
      } else {
        // Horizontal transom + vertical end-wall cedar framing studs
        boxSR(parent, baySpan - 0.08, 0.045, 0.045, bayCs, hipH, rPos, cedarMat, 0.85);
        for (const frac of [-0.25, 0, 0.25]) {
          const ss = frac * baySpan;
          const [, topY] = gothicArchXY(frac + 0.5, baySpan, hipH, H);
          boxSR(parent, 0.045, topY - 0.04, 0.045, bayCs + ss, topY / 2, rPos, cedarMat, 0.85);
        }
      }

      const endGeo = new THREE.ShapeGeometry(shape);
      const endMesh = new THREE.Mesh(endGeo, polycarbMat);
      if (alongX) {
        endMesh.position.set(rPos, 0, bayCs);
        endMesh.rotation.y = -Math.PI / 2;
      } else {
        endMesh.position.set(bayCs, 0, rPos);
      }
      parent.add(endMesh);
    }
  };

  buildEndWall(endNegWall, -halfRun + 0.02, false);
  buildEndWall(endPosWall, halfRun - 0.02, true);

  // --- 4. Smooth Curved Double-Poly Roof Skin (`roof`) ----------------------
  for (let b = 0; b < bays; b++) {
    const bayCs = -halfSpan + (b + 0.5) * baySpan;
    const skinGeo = buildCurvedBaySkin(bayCs, baySpan, runM, hipH, H, archSamples, alongX);
    const skinMesh = new THREE.Mesh(skinGeo, polyMat);
    skinMesh.receiveShadow = false;
    skinMesh.castShadow = false;
    roof.add(skinMesh);
  }

  mergeShellAssembly(asm);
  return root;
}
