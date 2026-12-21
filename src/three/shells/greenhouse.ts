/**
 * Architectural PBR Venlo Glass Greenhouse Shell.
 *
 * Features:
 * - Automatically orients Venlo ridge bays along the LONG axis (`alongX = widthM > depthM`)
 *   with an odd bay count (1, 3, 5…) so the central glazed nave spans directly over the
 *   central walkway with ZERO structural columns obstructing the interior sightline!
 * - Weathered brick knee wall (0.55 m) topped with CC0 Poly Haven cast-stone concrete
 *   coping sill (interrupted cleanly at the glazed double entrance doorway).
 * - Slim 4 cm anodized satin silver-aluminum mullions at ~0.65 m pitch, overhead
 *   galvanized heating/irrigation boom rails, and crystal-clear sky-reflecting low-iron
 *   horticultural glass panes.
 * - Multi-bay Venlo gutter-connected pitched roofs with valley gutters, truss tie-chords,
 *   and alternating hinged open ridge ventilation sashes on push-rod stays.
 * - Glazed aluminum double entrance doors propped neatly ajar at the far gable end.
 * - ZERO floor slab covering `ground.ts`.
 */
import * as THREE from 'three';
import type { ShellGroup } from '../shell';
import { smoothstep, vaporPressureDeficitKPa } from '@/lib/weather/canonical';
import { getPbrTextureSet } from '@/three/pbrAssets';
import { getShellTextures } from '@/three/shellTextures';
import { attachGlazingWeatherShader } from '@/three/weatherSurface';
import {
  addBox,
  addCylinder,
  addPlane,
  addStrut,
  createShellAssembly,
  mergeShellAssembly,
  resolveShellHeight,
  type ShellSpec,
} from './common';

export interface GreenhouseActuationInput {
  tempC: number;
  rhPct?: number;
  vpdKPa?: number;
  precipIntensity01: number;
  windSpeedKmh: number;
  directSolarWm2: number;
}

export interface GreenhouseActuationTargets {
  ventOpen01: number;
  shadeDeploy01: number;
  misting01: number;
}

interface GreenhouseActuators {
  alongX: boolean;
  slopeAngle: number;
  vents: { pivot: THREE.Group; stay: THREE.Mesh; base: THREE.Vector3; tip: THREE.Vector3; length: number; side: number }[];
  shades: THREE.Mesh[];
  mist: THREE.InstancedMesh<THREE.ConeGeometry, THREE.ShaderMaterial> | null;
  current: GreenhouseActuationTargets;
  target: GreenhouseActuationTargets;
}

function targets(): GreenhouseActuationTargets {
  return { ventOpen01: 0, shadeDeploy01: 0, misting01: 0 };
}

function resolveTargets(input: GreenhouseActuationInput, out: GreenhouseActuationTargets) {
  const { tempC, precipIntensity01, windSpeedKmh, directSolarWm2 } = input;
  const vpd = input.vpdKPa ?? vaporPressureDeficitKPa(tempC, input.rhPct ?? 70);
  out.ventOpen01 = precipIntensity01 > 0.25 || windSpeedKmh > 45 || tempC < 12
    ? 0 : Math.max(smoothstep(22, 30, tempC), 1 - smoothstep(0.1, 0.45, vpd));
  out.shadeDeploy01 = smoothstep(550, 850, directSolarWm2) * smoothstep(26, 31, tempC);
  out.misting01 = smoothstep(1.65, 2.7, vpd) * smoothstep(25, 30, tempC);
  return out;
}

export function computeGreenhouseActuationTargets(input: GreenhouseActuationInput): GreenhouseActuationTargets {
  return resolveTargets(input, targets());
}

const inactive = Object.freeze(targets());
const up = new THREE.Vector3(0, 1, 0);
const direction = new THREE.Vector3();
const maxPitch = 0.36;

/** The returned readings belong to the shell and are reused on every frame. */
export function updateGreenhouseActuators(shell: ShellGroup | null, input: GreenhouseActuationInput,
  dt: number, freezeClock = false): GreenhouseActuationTargets {
  const rig: GreenhouseActuators | undefined = shell?.root.userData.greenhouseActuators;
  if (!rig) return inactive;
  const { current, alongX, vents, shades, mist } = rig;
  const goal = resolveTargets(input, rig.target);
  const blend = freezeClock ? 1 : 1 - Math.exp(-2.5 * Math.max(0, dt));
  current.ventOpen01 = freezeClock ? goal.ventOpen01 : current.ventOpen01 + (goal.ventOpen01 - current.ventOpen01) * blend;
  current.shadeDeploy01 = freezeClock ? goal.shadeDeploy01 : current.shadeDeploy01 + (goal.shadeDeploy01 - current.shadeDeploy01) * blend;
  current.misting01 = freezeClock ? goal.misting01 : current.misting01 + (goal.misting01 - current.misting01) * blend;

  const pitch = rig.slopeAngle - maxPitch * current.ventOpen01;
  for (let i = 0; i < vents.length; i++) {
    const { pivot, stay, base, tip, length, side } = vents[i];
    if (alongX) pivot.rotation.x = side * pitch;
    else pivot.rotation.z = -side * pitch;
    direction.copy(tip).applyQuaternion(pivot.quaternion).add(pivot.position).sub(base);
    stay.position.copy(base).addScaledVector(direction, 0.5);
    stay.scale.y = direction.length() / length;
    stay.quaternion.setFromUnitVectors(up, direction.normalize());
  }
  for (let i = 0; i < shades.length; i++) {
    const shade = shades[i];
    shade.visible = current.shadeDeploy01 > 0.02;
    shade.scale.x = current.shadeDeploy01;
  }
  if (mist) {
    mist.visible = current.misting01 > 0.02;
    const uniforms = mist.material.uniforms;
    uniforms.opacity.value = mist.material.opacity = 0.19 * current.misting01;
    uniforms.time.value = freezeClock ? 0 : uniforms.time.value + dt;
  }
  return current;
}

export function makeArchGreenhouseShell(spec: ShellSpec): THREE.Group {
  const H = resolveShellHeight(spec, 2.9, 1.6);
  const asm = createShellAssembly('arch:greenhouse', spec, H, 'south');
  const { root, frame, wallNorth, wallSouth, wallEast, wallWest, roof, widthM, depthM, halfW, halfD, scale } = asm;
  const tex = getShellTextures();
  const concreteTex = getPbrTextureSet('concrete', 1, 1);

  // Orient Venlo ridges along the LONG axis so valley columns parallel the benches
  // and the central walkway stays 100% column-free.
  const alongX = widthM > depthM;
  const runM = alongX ? widthM : depthM;
  const spanM = alongX ? depthM : widthM;
  const halfRun = runM / 2;
  const halfSpan = spanM / 2;

  const endNegWall = alongX ? wallWest : wallNorth;
  const endPosWall = alongX ? wallEast : wallSouth;

  // Multi-bay Venlo gutter-connected roofs when span >= 10 m, ALWAYS odd (1, 3, 5…)
  // so the central bay spans cleanly over the center aisle (cross = 0).
  const rawBays = spanM >= 10 ? Math.max(3, Math.round(spanM / 5.0)) : 1;
  const bays = rawBays > 1 && rawBays % 2 === 0 ? rawBays + 1 : rawBays;
  const baySpan = spanM / bays;
  const ridgeRise = Math.min(0.68, Math.max(0.28, baySpan * 0.16));
  const eaveH = Math.max(1.2, Math.min(H - 0.28, Math.max(2.05 * scale, H - ridgeRise)));
  const actualRise = Math.max(0.25, H - eaveH);
  const kneeH = Math.min(0.55, eaveH * 0.26);
  const wallT = 0.08 * (0.65 + 0.35 * scale);
  const mullionW = 0.04 * (0.7 + 0.3 * scale);

  // Coordinate mappers from canonical (s = across bays, y = height, r = along ridges) → world (x, y, z)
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
  ) => {
    if (alongX) {
      addBox(parent, dR, hY, wS, r, y, s, mat);
    } else {
      addBox(parent, wS, hY, dR, s, y, r, mat);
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

  // --- Calibrated PBR Materials ---------------------------------------------
  const brickMat = new THREE.MeshStandardMaterial({
    color: tex.brick.map ? '#ffffff' : '#8c4a38',
    map: tex.brick.map,
    bumpMap: tex.brick.bumpMap,
    bumpScale: 0.014,
    roughness: 0.86,
    metalness: 0.02,
    envMapIntensity: 0.38,
  });
  const sillMat = new THREE.MeshStandardMaterial({
    color: concreteTex.map ? '#dedcd4' : '#cfd3d8',
    map: concreteTex.map,
    normalMap: concreteTex.normalMap,
    normalScale: new THREE.Vector2(0.42, 0.42),
    roughness: 0.72,
    metalness: 0.05,
    envMapIntensity: 0.50,
  });
  const aluMat = new THREE.MeshStandardMaterial({
    color: '#e8edf2',
    roughness: 0.24,
    metalness: 0.72,
    envMapIntensity: 1.35,
  });
  const darkAluMat = new THREE.MeshStandardMaterial({
    color: '#9fa9b6',
    roughness: 0.28,
    metalness: 0.78,
    envMapIntensity: 1.25,
  });
  const glassMat = attachGlazingWeatherShader(
    new THREE.MeshStandardMaterial({
      color: '#dcf2fd',
      transparent: true,
      opacity: 0.22,
      roughness: 0.06,
      metalness: 0.0,
      envMapIntensity: 1.72,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    { isPoly: false, cacheId: 'shell-greenhouse' },
  );

  // --- 1. Always-Visible Structural Anodized Aluminum Skeleton (`frame`) ----
  const colSz = 0.065 * (0.7 + 0.3 * scale);
  const rafterCount = Math.max(2, Math.min(16, Math.round(runM / 1.85) + 1));

  // Corner & valley gutter posts + top eave/valley beams running along `runM`
  for (let b = 0; b <= bays; b++) {
    const gs = -halfSpan + b * baySpan;
    const isOuter = b === 0 || b === bays;
    const beamS = isOuter ? gs + (b === 0 ? colSz / 2 : -colSz / 2) : gs;

    // Longitudinal eave / Venlo valley gutter beam + folded anodized lip flanges
    boxSR(frame, isOuter ? colSz : 0.11, 0.078, runM, beamS, eaveH, 0, isOuter ? aluMat : darkAluMat);
    if (!isOuter) {
      boxSR(frame, 0.014, 0.036, runM, beamS - 0.056, eaveH + 0.044, 0, aluMat);
      boxSR(frame, 0.014, 0.036, runM, beamS + 0.056, eaveH + 0.044, 0, aluMat);
    }

    // Structural stanchion columns along the gutter line (outer walls & bay boundaries, NEVER center aisle)
    const postStep = isOuter ? Math.max(1, Math.floor((rafterCount - 1) / 6)) : Math.max(2, Math.floor((rafterCount - 1) / 3));
    for (let i = 0; i < rafterCount; i++) {
      if (i !== 0 && i !== rafterCount - 1 && i % postStep !== 0) continue;
      const gr = -halfRun + (i / (rafterCount - 1)) * runM;
      const pr = gr === -halfRun ? gr + colSz / 2 : gr === halfRun ? gr - colSz / 2 : gr;
      boxSR(frame, colSz, eaveH, colSz, beamS, eaveH / 2, pr, aluMat);
      // Anodized steel baseplate anchor
      boxSR(frame, colSz + 0.04, 0.016, colSz + 0.04, beamS, 0.008, pr, darkAluMat);
      // Galvanized rainwater downspout on the service-end outer & valley columns
      if (i === 0 && eaveH >= 1.5 && runM >= 4) {
        const pipeS = isOuter ? beamS + (b === 0 ? colSz * 0.65 : -colSz * 0.65) : beamS + colSz * 0.65;
        const pipeR = pr + colSz * 0.45;
        if (alongX) {
          addCylinder(frame, 0.022, 0.022, eaveH - 0.08, 8, pipeR, (eaveH - 0.08) / 2, pipeS, darkAluMat);
        } else {
          addCylinder(frame, 0.022, 0.022, eaveH - 0.08, 8, pipeS, (eaveH - 0.08) / 2, pipeR, darkAluMat);
        }
      }
    }
  }

  // Per-bay ridge beams, pitched roof rafters, Venlo truss tie-chords & overhead rail pipes
  const slopeHalfW = baySpan / 2;
  const slopeLen = Math.hypot(slopeHalfW, actualRise);
  const slopeAngle = Math.atan2(actualRise, slopeHalfW);

  const rig: GreenhouseActuators = {
    alongX, slopeAngle, vents: [], shades: [], mist: null, current: targets(), target: targets(),
  };
  root.userData.greenhouseActuators = rig;
  rig.current.ventOpen01 = 1;
  const shadeMat = new THREE.MeshStandardMaterial({
    color: '#fffef5', roughness: 0.95, transparent: true, opacity: 0.58, side: THREE.DoubleSide, depthWrite: false,
  });
  const shadeWidth = baySpan * 0.95;
  // Translate the mesh's local origin to the gutter so deployment unrolls across the bay.
  const shadeGeo = new THREE.PlaneGeometry(shadeWidth, runM * 0.98).translate(shadeWidth / 2, 0, 0);
  const nozzles = Math.min(16, Math.ceil(runM / 2.4));
  if (baySpan >= 2.6 && eaveH >= 1.9) {
    const mistMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { time: { value: 0 }, opacity: { value: 0 } },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
        }`,
      fragmentShader: `
        varying vec2 vUv;
        uniform float time, opacity;
        void main() {
          float spray = 0.78 + 0.22 * sin(24.0 * vUv.y + time * 5.0 + 6.283 * vUv.x);
          gl_FragColor = vec4(0.87, 0.96, 1., opacity * spray * smoothstep(0., 0.95, vUv.y));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    rig.mist = new THREE.InstancedMesh(new THREE.ConeGeometry(0.23, 0.72, 10, 1, true), mistMat, bays * 2 * nozzles);
    rig.mist.visible = false;
    frame.add(rig.mist);
  }

  for (let b = 0; b < bays; b++) {
    const bayCs = -halfSpan + (b + 0.5) * baySpan;
    const negS = -halfSpan + b * baySpan;
    const posS = negS + baySpan;

    const shade = new THREE.Mesh(shadeGeo, shadeMat);
    shade.position.copy(pt(bayCs - shadeWidth / 2, eaveH - 0.08, 0));
    shade.rotation.set(-Math.PI / 2, alongX ? -Math.PI / 2 : 0, 0, 'YXZ');
    shade.visible = false;
    shade.scale.x = 0;
    rig.shades.push(shade);
    roof.add(shade);

    // Ridge beam + galvanized rack-and-pinion ridge-vent torque drive shaft running along `runM`
    boxSR(frame, 0.06, 0.072, runM, bayCs, H - 0.02, 0, aluMat);
    if (runM >= 4 && actualRise >= 0.3) {
      runCyl(frame, 0.011, runM - 0.24, 8, bayCs, H - 0.095, 0, darkAluMat);
      // High-wire tomato/cucumber crop-support tension cables stretched under truss tie-chord
      if (baySpan >= 2.6 && eaveH >= 1.9) {
        runCyl(frame, 0.005, runM - 0.16, 6, bayCs - baySpan * 0.14, eaveH - 0.02, 0, darkAluMat);
        runCyl(frame, 0.005, runM - 0.16, 6, bayCs + baySpan * 0.14, eaveH - 0.02, 0, darkAluMat);
      }
    }

    // Slender overhead galvanized Dutch Venlo heating/irrigation rail pipes tucked high under eave
    if (rig.mist) {
      for (let rail = 0; rail < 2; rail++) {
        const s = bayCs + (rail ? 1 : -1) * baySpan * 0.28;
        for (let n = 0; n < nozzles; n++) {
          const r = -halfRun + runM * (n + 0.5) / nozzles;
          // Seat the cone apex on the underside of the irrigation pipe.
          const center = pt(s, eaveH - 0.045 - 0.014 - 0.36, r);
          rig.mist.setMatrixAt((b * 2 + rail) * nozzles + n, new THREE.Matrix4().makeTranslation(center));
        }
      }
      rig.mist.instanceMatrix.needsUpdate = true;
      runCyl(frame, 0.014, runM - 0.12, 8, bayCs - baySpan * 0.28, eaveH - 0.045, 0, darkAluMat);
      runCyl(frame, 0.014, runM - 0.12, 8, bayCs + baySpan * 0.28, eaveH - 0.045, 0, darkAluMat);
    }

    for (let i = 0; i < rafterCount; i++) {
      const rr = -halfRun + (i / (rafterCount - 1)) * runM;
      const rAdj = i === 0 ? rr + 0.025 : i === rafterCount - 1 ? rr - 0.025 : rr;

      // Left & right pitched aluminum rafters
      if (alongX) {
        addBox(frame, 0.04, 0.045, slopeLen, rAdj, eaveH + actualRise / 2, bayCs - slopeHalfW / 2, aluMat, { rotX: -slopeAngle });
        addBox(frame, 0.04, 0.045, slopeLen, rAdj, eaveH + actualRise / 2, bayCs + slopeHalfW / 2, aluMat, { rotX: slopeAngle });
      } else {
        addBox(frame, slopeLen, 0.045, 0.04, bayCs - slopeHalfW / 2, eaveH + actualRise / 2, rAdj, aluMat, { rotZ: slopeAngle });
        addBox(frame, slopeLen, 0.045, 0.04, bayCs + slopeHalfW / 2, eaveH + actualRise / 2, rAdj, aluMat, { rotZ: -slopeAngle });
      }

      // Slim Venlo truss tie chord + central king-post on interior frames
      if (baySpan >= 2.2) {
        boxSR(frame, baySpan - 0.08, 0.026, 0.026, bayCs, eaveH + 0.02, rAdj, darkAluMat);
        boxSR(frame, 0.026, actualRise - 0.06, 0.026, bayCs, eaveH + actualRise / 2, rAdj, darkAluMat);
      }

      // Diagonal gable bracing rods at both ends
      if (i === 0 || i === rafterCount - 1) {
        addStrut(frame, pt(negS + 0.06, eaveH, rAdj), pt(bayCs, H - 0.04, rAdj), 0.008, darkAluMat);
        addStrut(frame, pt(posS - 0.06, eaveH, rAdj), pt(bayCs, H - 0.04, rAdj), 0.008, darkAluMat);
      }
    }
  }

  // Helper: add glazed wall segment with brick knee wall, stone coping sill, 0.65m mullions & glass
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
      addBox(parent, spanLen, kneeH, wallT, spanCenter, kneeH / 2, wallZ, brickMat, { tilesPerMeter: 1.6 });
      addBox(parent, spanLen + 0.01, 0.034, wallT + 0.024, spanCenter, kneeH + 0.017, wallZ, sillMat, { tilesPerMeter: 0.7 });
      addPlane(parent, spanLen, glassH, spanCenter, glassMidY, glassZ, glassMat, { rotY: side === 'south' ? 0 : Math.PI });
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
      addBox(parent, wallT + 0.024, 0.034, spanLen + 0.01, wallX, kneeH + 0.017, spanCenter, sillMat, { tilesPerMeter: 0.7 });
      addPlane(parent, spanLen, glassH, glassX, glassMidY, spanCenter, glassMat, { rotY: side === 'east' ? Math.PI / 2 : -Math.PI / 2 });
      addBox(parent, 0.032, 0.032, spanLen, glassX, kneeH + glassH * 0.55, spanCenter, aluMat);
      for (let i = 0; i <= mCount; i++) {
        const mz = spanCenter - spanLen / 2 + i * step;
        addBox(parent, 0.036, glassH, mullionW, glassX, glassMidY, mz, aluMat);
      }
    }
  };

  // Helper: triangular glazed Venlo gable pediment for each bay on the two gable end-walls
  const addGableTriangles = (parent: THREE.Object3D, rPos: number) => {
    for (let b = 0; b < bays; b++) {
      const bayCs = -halfSpan + (b + 0.5) * baySpan;
      const shape = new THREE.Shape();
      shape.moveTo(-slopeHalfW, 0);
      shape.lineTo(slopeHalfW, 0);
      shape.lineTo(0, actualRise);
      shape.closePath();
      const geo = new THREE.ShapeGeometry(shape);
      const mesh = new THREE.Mesh(geo, glassMat);
      if (alongX) {
        mesh.position.set(rPos, eaveH, bayCs);
        mesh.rotation.y = -Math.PI / 2;
      } else {
        mesh.position.set(bayCs, eaveH, rPos);
      }
      parent.add(mesh);

      // Vertical gable mullions inside triangle
      const gSteps = Math.max(2, Math.min(8, Math.round(baySpan / 0.85)));
      for (let k = 1; k < gSteps; k++) {
        const frac = k / gSteps;
        const gs = -slopeHalfW + frac * baySpan;
        const gh = actualRise * (1 - Math.abs(gs) / slopeHalfW);
        if (gh > 0.06) {
          boxSR(parent, mullionW * 0.85, gh, 0.032, bayCs + gs, eaveH + gh / 2, rPos, aluMat);
        }
      }
    }
  };

  // --- 2. Four Glazed Walls with Brick Knee Wall & Entrance Double Doors ----
  const doorW = Math.min(1.45, spanM * 0.42);
  const doorH = Math.min(eaveH - 0.10, 2.08);
  const sideSpan = (spanM - doorW) / 2;

  if (alongX) {
    // Long brick+glass sidewalls on North & South; gabled end-walls on West & East (doors on East)
    addGlazedSegment(wallNorth, 'north', 0, widthM, -halfD);
    addGlazedSegment(wallSouth, 'south', 0, widthM, halfD);
    addGlazedSegment(wallWest, 'west', 0, depthM, -halfW);
    addGableTriangles(endNegWall, -halfW + wallT * 0.5);

    if (sideSpan > 0.15) {
      addGlazedSegment(wallEast, 'east', -halfD + sideSpan / 2, sideSpan, halfW);
      addGlazedSegment(wallEast, 'east', halfD - sideSpan / 2, sideSpan, halfW);
      if (eaveH - doorH > 0.08) {
        addPlane(wallEast, doorW, eaveH - doorH, halfW - wallT * 0.5, doorH + (eaveH - doorH) / 2, 0, glassMat, { rotY: Math.PI / 2 });
      }
    } else {
      addGlazedSegment(wallEast, 'east', 0, depthM, halfW);
    }
    addGableTriangles(endPosWall, halfW - wallT * 0.5);

    // Glazed double entrance door jambs, gravel threshold sill & propped-open leaves on East (+X) end-wall
    const doorX = halfW - wallT * 0.5;
    addBox(frame, 0.14, 0.022, doorW + 0.10, doorX, 0.011, 0, sillMat, { tilesPerMeter: 0.8 });
    addBox(frame, 0.055, doorH, 0.055, doorX, doorH / 2, -doorW / 2, aluMat);
    addBox(frame, 0.055, doorH, 0.055, doorX, doorH / 2, doorW / 2, aluMat);
    addBox(frame, 0.055, 0.055, doorW + 0.06, doorX, doorH, 0, aluMat);
    if (eaveH - doorH > 0.08) {
      addBox(wallEast, 0.032, eaveH - doorH, 0.032, doorX, doorH + (eaveH - doorH) / 2, 0, aluMat);
    }
    const leafW = doorW * 0.48;
    const muntinY1 = kneeH + (doorH - kneeH) * 0.35;
    const muntinY2 = kneeH + (doorH - kneeH) * 0.68;
    for (const side of [-1, 1]) {
      const leafGroup = new THREE.Group();
      leafGroup.position.set(doorX, 0, side * (doorW / 2 - 0.025));
      leafGroup.rotation.y = side * 1.15; // swung inward cleanly toward -X
      const cz = -side * (leafW / 2);
      addBox(leafGroup, 0.032, 0.045, leafW, 0, 0.04, cz, aluMat);
      addBox(leafGroup, 0.032, 0.045, leafW, 0, doorH - 0.03, cz, aluMat);
      addBox(leafGroup, 0.032, 0.034, leafW, 0, kneeH, cz, aluMat);
      // Lower kick-plate glazing panel + horizontal door muntins dividing leaf into 3 crisp panes
      addBox(leafGroup, 0.016, Math.max(0.08, kneeH - 0.06), leafW - 0.07, 0, (kneeH + 0.04) * 0.5, cz, darkAluMat);
      addBox(leafGroup, 0.028, 0.024, leafW - 0.04, 0, muntinY1, cz, aluMat);
      addBox(leafGroup, 0.028, 0.024, leafW - 0.04, 0, muntinY2, cz, aluMat);
      addBox(leafGroup, 0.032, doorH - 0.04, 0.04, 0, doorH / 2, -side * (leafW - 0.02), aluMat);
      addBox(leafGroup, 0.032, doorH - 0.04, 0.04, 0, doorH / 2, -side * 0.02, aluMat);
      addPlane(leafGroup, leafW - 0.06, doorH - kneeH - 0.06, 0, (doorH + kneeH) * 0.5, cz, glassMat, { rotY: Math.PI / 2 });
      // Latch escutcheon & lever pull handle visible from both interior and exterior
      const hz = -side * (leafW - 0.07);
      addBox(leafGroup, 0.042, 0.16, 0.038, 0, 1.0, hz, darkAluMat);
      addBox(leafGroup, 0.075, 0.022, 0.095, 0, 0.99, hz + side * 0.025, darkAluMat);
      wallEast.add(leafGroup);
    }
  } else {
    // Classic Z-oriented orientation for square / portrait footprints
    addGlazedSegment(wallNorth, 'north', 0, widthM, -halfD);
    addGableTriangles(wallNorth, -halfD + wallT * 0.5);
    addGlazedSegment(wallEast, 'east', 0, depthM, halfW);
    addGlazedSegment(wallWest, 'west', 0, depthM, -halfW);

    if (sideSpan > 0.15) {
      addGlazedSegment(wallSouth, 'south', -halfW + sideSpan / 2, sideSpan, halfD);
      addGlazedSegment(wallSouth, 'south', halfW - sideSpan / 2, sideSpan, halfD);
      if (eaveH - doorH > 0.08) {
        addPlane(wallSouth, doorW, eaveH - doorH, 0, doorH + (eaveH - doorH) / 2, halfD - wallT * 0.5, glassMat);
      }
    } else {
      addGlazedSegment(wallSouth, 'south', 0, widthM, halfD);
    }
    addGableTriangles(wallSouth, halfD - wallT * 0.5);

    const doorZ = halfD - wallT * 0.5;
    addBox(frame, doorW + 0.10, 0.022, 0.14, 0, 0.011, doorZ, sillMat, { tilesPerMeter: 0.8 });
    addBox(frame, 0.055, doorH, 0.055, -doorW / 2, doorH / 2, doorZ, aluMat);
    addBox(frame, 0.055, doorH, 0.055, doorW / 2, doorH / 2, doorZ, aluMat);
    addBox(frame, doorW + 0.06, 0.055, 0.055, 0, doorH, doorZ, aluMat);
    if (eaveH - doorH > 0.08) {
      addBox(wallSouth, 0.032, eaveH - doorH, 0.032, 0, doorH + (eaveH - doorH) / 2, doorZ, aluMat);
    }
    const leafW = doorW * 0.48;
    const muntinY1 = kneeH + (doorH - kneeH) * 0.35;
    const muntinY2 = kneeH + (doorH - kneeH) * 0.68;
    for (const side of [-1, 1]) {
      const leafGroup = new THREE.Group();
      leafGroup.position.set(side * (doorW / 2 - 0.025), 0, doorZ);
      leafGroup.rotation.y = side * -1.15;
      const cx = -side * (leafW / 2);
      addBox(leafGroup, leafW, 0.045, 0.032, cx, 0.04, 0, aluMat);
      addBox(leafGroup, leafW, 0.045, 0.032, cx, doorH - 0.03, 0, aluMat);
      addBox(leafGroup, leafW, 0.034, 0.032, cx, kneeH, 0, aluMat);
      addBox(leafGroup, leafW - 0.07, Math.max(0.08, kneeH - 0.06), 0.016, cx, (kneeH + 0.04) * 0.5, 0, darkAluMat);
      addBox(leafGroup, leafW - 0.04, 0.024, 0.028, cx, muntinY1, 0, aluMat);
      addBox(leafGroup, leafW - 0.04, 0.024, 0.028, cx, muntinY2, 0, aluMat);
      addBox(leafGroup, 0.04, doorH - 0.04, 0.032, -side * (leafW - 0.02), doorH / 2, 0, aluMat);
      addBox(leafGroup, 0.04, doorH - 0.04, 0.032, -side * 0.02, doorH / 2, 0, aluMat);
      addPlane(leafGroup, leafW - 0.06, doorH - kneeH - 0.06, cx, (doorH + kneeH) * 0.5, 0, glassMat);
      const hx = -side * (leafW - 0.07);
      addBox(leafGroup, 0.038, 0.16, 0.042, hx, 1.0, 0, darkAluMat);
      addBox(leafGroup, 0.095, 0.022, 0.075, hx + side * 0.025, 0.99, 0, darkAluMat);
      wallSouth.add(leafGroup);
    }
  }

  // --- 3. Multi-Bay Venlo Sloped Glass Roof + Hinged Open Ridge Vents -------
  const roofBarCount = Math.max(3, Math.min(26, Math.round(runM / 0.85)));
  const roofBarStep = runM / roofBarCount;
  const ventPitch = maxPitch; // ~21° propped-open ridge vent tilt

  for (let b = 0; b < bays; b++) {
    const bayCs = -halfSpan + (b + 0.5) * baySpan;
    for (const side of [-1, 1]) {
      const midS = bayCs + side * (slopeHalfW / 2);
      const midY = eaveH + actualRise / 2;
      const paneGroup = new THREE.Group();
      // Alternating hinged open ridge vents propped up on slender galvanized stays
      const ventCount = Math.max(1, Math.min(5, Math.floor(runM / 3.4)));
      const ventLen = Math.min(1.35, runM * 0.28);
      const ventDepth = Math.min(0.62, slopeLen * 0.42);
      const openings: number[] = [];
      for (let v = 0; v < ventCount; v++) {
        if ((v + b + (side > 0 ? 1 : 0)) % 2 !== 0 && ventCount > 1) continue;
        openings.push(((v + 0.5) / ventCount - 0.5) * (runM - 1.2));
      }

      // Trace the ridge with notches under the sashes. One sheet per slope.
      const outline = new THREE.Shape();
      const ridge = -side * slopeLen / 2;
      const sill = ridge + side * ventDepth;
      const edge = (r: number, across: number) =>
        outline.lineTo(alongX ? r : across, alongX ? -across : -r);
      outline.moveTo(alongX ? -halfRun : ridge, alongX ? -ridge : halfRun);
      for (const vr of openings) {
        edge(vr - ventLen / 2, ridge);
        edge(vr - ventLen / 2, sill);
        edge(vr + ventLen / 2, sill);
        edge(vr + ventLen / 2, ridge);
      }
      edge(halfRun, ridge);
      edge(halfRun, -ridge);
      edge(-halfRun, -ridge);
      const pane = new THREE.Mesh(new THREE.ShapeGeometry(outline), glassMat);
      pane.rotation.x = -Math.PI / 2;
      paneGroup.add(pane);
      const barInset = (r: number) => openings.some(vr => Math.abs(vr - r) < ventLen / 2) ? ventDepth : 0;
      if (alongX) {
        paneGroup.position.set(0, midY, midS);
        paneGroup.rotation.x = side * slopeAngle;
        for (let i = 1; i < roofBarCount; i++) {
          const bx = -halfRun + i * roofBarStep;
          const inset = barInset(bx);
          addBox(paneGroup, 0.026, 0.026, slopeLen - inset, bx, 0.01, side * inset / 2, aluMat);
        }
      } else {
        paneGroup.position.set(midS, midY, 0);
        paneGroup.rotation.z = -side * slopeAngle;
        for (let i = 1; i < roofBarCount; i++) {
          const bz = -halfRun + i * roofBarStep;
          const inset = barInset(bz);
          addBox(paneGroup, slopeLen - inset, 0.026, 0.026, side * inset / 2, 0.01, bz, aluMat);
        }
      }
      roof.add(paneGroup);

      for (const vr of openings) {
        const ventPivot = new THREE.Group();
        const vs = side * (ventDepth / 2);
        if (alongX) {
          ventPivot.position.set(vr, H, bayCs);
          ventPivot.rotation.x = side * (slopeAngle - ventPitch);
          addBox(ventPivot, 0.026, 0.024, ventDepth, -ventLen / 2, 0, vs, aluMat);
          addBox(ventPivot, 0.026, 0.024, ventDepth, ventLen / 2, 0, vs, aluMat);
          addBox(ventPivot, ventLen, 0.024, 0.026, 0, 0, side * ventDepth, aluMat);
          addPlane(ventPivot, ventLen - 0.03, ventDepth - 0.03, 0, 0, vs, glassMat, { rotX: -Math.PI / 2 });
        } else {
          ventPivot.position.set(bayCs, H, vr);
          ventPivot.rotation.z = -side * (slopeAngle - ventPitch);
          addBox(ventPivot, ventDepth, 0.024, 0.026, vs, 0, -ventLen / 2, aluMat);
          addBox(ventPivot, ventDepth, 0.024, 0.026, vs, 0, ventLen / 2, aluMat);
          addBox(ventPivot, 0.026, 0.024, ventLen, side * ventDepth, 0, 0, aluMat);
          addPlane(ventPivot, ventDepth - 0.03, ventLen - 0.03, vs, 0, 0, glassMat, { rotX: -Math.PI / 2 });
        }
        roof.add(ventPivot);

        const tipS = bayCs + side * Math.cos(slopeAngle - ventPitch) * ventDepth;
        const tipY = H - Math.sin(slopeAngle - ventPitch) * ventDepth;
        const baseS = bayCs + side * Math.cos(slopeAngle) * ventDepth;
        const baseY = H - Math.sin(slopeAngle) * ventDepth;
        const base = pt(baseS, baseY - 0.035, vr);
        const end = pt(tipS, tipY, vr);
        const stay = addStrut(roof, base, end, 0.006, darkAluMat)!;
        rig.vents.push({ pivot: ventPivot, stay, base, tip: pt(side * ventDepth, 0, 0), length: base.distanceTo(end), side });
      }
    }
  }

  // Merge static repeated mullions/rafters/roof bars while preserving animated actuators.
  const animated = new Set<THREE.Object3D>();
  for (const v of rig.vents) {
    animated.add(v.pivot);
    animated.add(v.stay);
  }
  for (const s of rig.shades) animated.add(s);
  if (rig.mist) animated.add(rig.mist);
  mergeShellAssembly(asm, animated);

  return root;
}
