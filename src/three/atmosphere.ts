/**
 * Living world atmosphere layer for World3D.
 *
 * Adds four low-cost, high-impact visual layers (all deterministic, zero rAF
 * allocations, cleanly disposed on teardown):
 *
 * 1. Stylized rolling countryside valley + distant voxel trees framing open
 *    and glazed worlds so farms sit inside a living landscape instead of a void.
 * 2. Dramatic interior lighting for sealed rooms/warehouses/tents: view-faded
 *    volumetric LED light shafts, soft floor glow pools, and PBR aisle fill lights.
 * 3. Warm amber dusk/night lantern accents on barns, sheds, coops & greenhouses
 *    that wake automatically at golden hour and glow under starry skies.
 * 4. One GPU-animated particle system (sunlit pollen by day, glowing HDR
 *    fireflies at twilight/night, whisper-light dust motes inside indoor bays).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PlanState, PlanSurface } from '@/types';
import type { SkyState } from '@/three/sky';
import { parseKey } from '@/lib/plan';
import { attachCloudShadows } from '@/three/materials';

export interface WorldAtmosphere {
  root: THREE.Group;
  update: (time: number, sky: SkyState, surface: PlanSurface) => void;
  dispose: () => void;
}

const SEALED_SURFACES: ReadonlySet<PlanSurface> = new Set(['tent', 'indoor', 'warehouse']);
const LANTERN_SLUGS = new Set(['barn', 'shed', 'coop', 'greenhouse', 'polytunnel']);

/** Deterministic Mulberry32 PRNG (no Math.random anywhere in 3D builders). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smoothNoise2(x: number, z: number): number {
  return (
    Math.sin(x * 0.043 + 1.2) * Math.cos(z * 0.039 - 0.7) * 0.55 +
    Math.sin((x + z) * 0.024 + 2.4) * 0.35 +
    Math.cos((x * 0.078 - z * 0.066) + 0.5) * 0.18
  );
}

/** Find contiguous regions of a structure slug so each barn/shed gets one lantern. */
function structureCentroids(plan: PlanState): Array<{ slug: string; x: number; z: number; area: number }> {
  const bySlug = new Map<string, string[]>();
  for (const [k, slug] of Object.entries(plan.ground)) {
    if (!LANTERN_SLUGS.has(slug)) continue;
    let arr = bySlug.get(slug);
    if (!arr) {
      arr = [];
      bySlug.set(slug, arr);
    }
    arr.push(k);
  }

  const out: Array<{ slug: string; x: number; z: number; area: number }> = [];
  const offsetX = -(plan.widthM / 2);
  const offsetZ = -(plan.heightM / 2);

  for (const [slug, keys] of bySlug) {
    const remaining = new Set(keys);
    while (remaining.size > 0) {
      const start = remaining.values().next().value!;
      remaining.delete(start);
      const queue = [start];
      let sumX = 0;
      let sumZ = 0;
      let count = 0;
      while (queue.length > 0) {
        const cur = queue.pop()!;
        const [cx, cz] = parseKey(cur);
        sumX += cx;
        sumZ += cz;
        count++;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const nk = `${cx + dx},${cz + dz}`;
          if (remaining.has(nk)) {
            remaining.delete(nk);
            queue.push(nk);
          }
        }
      }
      out.push({
        slug,
        x: (sumX / count + 0.5) * plan.cellM + offsetX,
        z: (sumZ / count + 0.5) * plan.cellM + offsetZ,
        area: count * plan.cellM * plan.cellM,
      });
    }
  }
  out.sort((a, b) => b.area - a.area);
  return out;
}

/** Shared deterministic valley height function so terrain and hillside trees sit flush. */
function valleyElevation(x: number, z: number, halfW: number, halfH: number): number {
  const dx = Math.max(0, Math.abs(x) - halfW);
  const dz = Math.max(0, Math.abs(z) - halfH);
  const edgeDist = Math.hypot(dx, dz);
  if (edgeDist <= 0.15) return -0.18;
  const t = Math.min(1, edgeDist / 165);
  const n = smoothNoise2(x, z);
  return -0.10 + Math.pow(t, 1.4) * (6.2 + n * 5.0) + Math.max(0, n) * Math.min(1, edgeDist / 22) * 1.25;
}

/**
 * Build a faceted pastoral valley skirt starting cleanly outside the farm's
 * rectangular plinth and rolling gently outward into distant sunlit hills.
 */
function buildCountrysideTerrain(
  halfW: number,
  halfH: number,
  disposables: { geos: THREE.BufferGeometry[]; mats: THREE.Material[] },
): THREE.Mesh {
  const segsAround = 80;
  const rings = 15;
  // Ring 0 tucks 35 cm UNDER the earthen plinth so zero sky gap ever peeks through
  const ringOffsets = [-0.35, 0.45, 2.6, 6.5, 12, 19, 28, 39, 53, 69, 87, 107, 129, 151, 175];

  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const meadowNear = new THREE.Color('#5a863e');
  const meadowMid = new THREE.Color('#4c763b');
  const hillWarm = new THREE.Color('#749849');
  const cloverPatch = new THREE.Color('#649144');
  const hillDistant = new THREE.Color('#486b4a');
  const borderSoil = new THREE.Color('#3f5830');
  const tmpColor = new THREE.Color();

  for (let r = 0; r < rings; r++) {
    const dist = ringOffsets[r]!;
    const tRing = Math.max(0, (r - 1) / (rings - 2));
    // Morph cleanly from exact farm rectangle under the plinth out to a wide circular horizon
    const roundness = r <= 1 ? 0 : Math.min(1, tRing * 1.75);
    const baseRadius = Math.max(halfW, halfH) + Math.max(0, dist);

    for (let s = 0; s < segsAround; s++) {
      const a = (s / segsAround) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const padW = Math.max(0.5, halfW + dist);
      const padH = Math.max(0.5, halfH + dist);
      const scaleRect = Math.min(
        Math.abs(ca) > 1e-5 ? padW / Math.abs(ca) : 1e9,
        Math.abs(sa) > 1e-5 ? padH / Math.abs(sa) : 1e9,
      );
      const rx = ca * scaleRect;
      const rz = sa * scaleRect;
      const cx = ca * baseRadius;
      const cz = sa * baseRadius;

      const x = rx * (1 - roundness) + cx * roundness;
      const z = rz * (1 - roundness) + cz * roundness;
      const y = r === 0 ? -0.22 : r === 1 ? -0.10 : valleyElevation(x, z, halfW, halfH);

      positions.push(x, y, z);

      // Stylized painterly valley patchwork & subtle border contact darkening
      if (r === 0) {
        tmpColor.copy(borderSoil);
      } else {
        const n = smoothNoise2(x, z);
        const band = 0.5 + 0.5 * Math.sin(x * 0.068 - z * 0.052 + n * 2.2);
        const patch = 0.5 + 0.5 * Math.cos(x * 0.11 + z * 0.095 - n * 1.6);
        tmpColor.copy(meadowNear).lerp(meadowMid, tRing * 0.68);
        tmpColor.lerp(hillWarm, band * 0.28 * (1 - tRing * 0.45));
        tmpColor.lerp(cloverPatch, patch * 0.18 * (1 - tRing * 0.6));
        tmpColor.lerp(hillDistant, Math.pow(tRing, 1.5) * 0.68);
        if (r === 1) tmpColor.multiplyScalar(0.86); // gentle ground AO hug around plinth wall
      }
      colors.push(tmpColor.r, tmpColor.g, tmpColor.b);
    }
  }

  // CCW upward-facing winding (+Y normals): as `a` increases clockwise in XZ,
  // (i0 -> i1 -> i2) crosses (+tangent) x (+radial) = +Y upward!
  for (let r = 0; r < rings - 1; r++) {
    for (let s = 0; s < segsAround; s++) {
      const sNext = (s + 1) % segsAround;
      const i0 = r * segsAround + s;
      const i1 = r * segsAround + sNext;
      const i2 = (r + 1) * segsAround + s;
      const i3 = (r + 1) * segsAround + sNext;
      indices.push(i0, i1, i2, i1, i3, i2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = attachCloudShadows(new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.96,
    metalness: 0.0,
    flatShading: true,
    envMapIntensity: 0.25,
  }));

  disposables.geos.push(geo);
  disposables.mats.push(mat);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'CountrysideTerrain';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

/**
 * Scatter ~72 stylized voxel hillside trees in 2 InstancedMeshes (trunks + crowns)
 * seated cleanly on the rolling valley hills, keeping the near sightline open.
 */
function buildCountrysideTrees(
  halfW: number,
  halfH: number,
  seed: number,
  disposables: { geos: THREE.BufferGeometry[]; mats: THREE.Material[] },
): THREE.Group {
  const rand = mulberry32(seed ^ 0x51a7f3);
  const placements: Array<{ x: number; y: number; z: number; s: number; rotY: number; tint: THREE.Color }> = [];
  const palette = [
    new THREE.Color('#3f6e33'),
    new THREE.Color('#355f2e'),
    new THREE.Color('#4f7c37'),
    new THREE.Color('#62843a'),
    new THREE.Color('#2f532c'),
  ];

  const outerMin = Math.max(halfW, halfH) + 12;
  for (let attempt = 0; attempt < 340 && placements.length < 72; attempt++) {
    const angle = rand() * Math.PI * 2;
    const dist = outerMin + Math.pow(rand(), 0.82) * 72;
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;
    // Leave a generous grassy apron around the farm border
    if (Math.abs(x) < halfW + 9 && Math.abs(z) < halfH + 9) continue;
    // Keep front-right default camera sightline clean & uncluttered
    if (x > 0 && z > 0 && dist < outerMin + 24) continue;

    const groundY = valleyElevation(x, z, halfW, halfH);
    const s = 0.65 + rand() * 0.62;
    const tint = palette[Math.floor(rand() * palette.length)]!.clone();
    placements.push({ x, y: groundY - 0.12, z, s, rotY: rand() * Math.PI * 2, tint });
  }

  const group = new THREE.Group();
  group.name = 'CountrysideTrees';
  if (placements.length === 0) return group;

  const trunkGeo = new THREE.BoxGeometry(0.42, 1.35, 0.42);
  trunkGeo.translate(0, 0.68, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#5b402c', roughness: 0.95, metalness: 0, envMapIntensity: 0.25 });

  // Graceful 3-tier voxel conifer/oak silhouette
  const tier1 = new THREE.BoxGeometry(2.1, 1.0, 2.1);
  tier1.translate(0, 1.75, 0);
  const tier2 = new THREE.BoxGeometry(1.55, 0.95, 1.55);
  tier2.translate(0, 2.65, 0);
  const tier3 = new THREE.BoxGeometry(0.95, 0.72, 0.95);
  tier3.translate(0, 3.4, 0);
  const crownGeo = mergeGeometries([tier1, tier2, tier3], false) ?? tier1;
  if (crownGeo !== tier1) tier1.dispose();
  tier2.dispose();
  tier3.dispose();
  const crownMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.92,
    metalness: 0,
    envMapIntensity: 0.25,
  });

  disposables.geos.push(trunkGeo, crownGeo);
  disposables.mats.push(trunkMat, crownMat);

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, placements.length);
  const crowns = new THREE.InstancedMesh(crownGeo, crownMat, placements.length);
  trunks.castShadow = false;
  trunks.receiveShadow = true;
  crowns.castShadow = false;
  crowns.receiveShadow = true;
  trunks.frustumCulled = false;
  crowns.frustumCulled = false;

  // Soft contact-shadow disc beneath each hillside tree so distant trees look rooted
  const shadowGeo = new THREE.CircleGeometry(1.35, 10);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x162412,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  disposables.geos.push(shadowGeo);
  disposables.mats.push(shadowMat);
  const shadows = new THREE.InstancedMesh(shadowGeo, shadowMat, placements.length);
  shadows.frustumCulled = false;

  const dummy = new THREE.Object3D();
  for (let i = 0; i < placements.length; i++) {
    const p = placements[i]!;
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(0, p.rotY, 0);
    dummy.scale.set(p.s, p.s * (0.9 + (i % 3) * 0.14), p.s);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    crowns.setMatrixAt(i, dummy.matrix);
    crowns.setColorAt(i, p.tint);

    dummy.position.set(p.x, p.y + 0.22, p.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(p.s, 1, p.s);
    dummy.updateMatrix();
    shadows.setMatrixAt(i, dummy.matrix);
  }
  trunks.instanceMatrix.needsUpdate = true;
  crowns.instanceMatrix.needsUpdate = true;
  shadows.instanceMatrix.needsUpdate = true;
  if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;

  group.add(shadows, trunks, crowns);
  return group;
}

/**
 * Physically-grounded overhead PBR LED point lights for sealed indoor growing
 * facilities (tent, grow room, warehouse, container). Positioned cleanly
 * beneath the ceiling LED zone so diamond Mylar, steel racks, and crops catch
 * crisp specular highlights with zero floating volumetric cones.
 */
function buildInteriorLighting(
  plan: PlanState,
  surface: PlanSurface,
  ceilingM: number,
  disposables: { geos: THREE.BufferGeometry[]; mats: THREE.Material[] },
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'InteriorLighting';

  // Full-spectrum warm-white LED for grow tents, neutral-warm for grow rooms, crisp daylight for warehouses
  const lightColor = surface === 'tent'
    ? new THREE.Color('#fff5e4')
    : surface === 'warehouse'
      ? new THREE.Color('#d8eeff')
      : new THREE.Color('#fdf8ef');

  const cols = surface === 'tent'
    ? Math.max(1, Math.min(2, Math.round(plan.widthM / 2.2)))
    : Math.max(1, Math.min(3, Math.round(plan.widthM / 10)));
  const rows = surface === 'tent'
    ? 1
    : Math.max(1, Math.min(4, Math.round(plan.heightM / 7)));

  const positions: Array<[number, number]> = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const fx = ((c + 0.5) / cols - 0.5) * plan.widthM * (surface === 'tent' ? 0.65 : 0.72);
      const fz = surface === 'tent'
        ? Math.min(plan.heightM * 0.06, 0.12)
        : ((r + 0.5) / rows - 0.5) * plan.heightM * 0.72;
      positions.push([fx, fz]);
    }
  }

  // Tall commercial warehouse halls keep whisper-subtle high-bay Fresnel light shafts
  // and soft floor bounce pools; compact grow tents & indoor grow rooms use clean
  // overhead warm-white PBR point lights only (zero floating purple cylinder cones!).
  if (surface === 'warehouse') {
    const shaftH = Math.max(1.6, Math.min(ceilingM * 0.82, 3.8));
    const coneGeo = new THREE.CylinderGeometry(0.45, 2.1, shaftH, 16, 1, true);
    coneGeo.translate(0, -shaftH / 2, 0);

    const coneMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: lightColor },
        uOpacity: { value: 0.042 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          vViewPos = -mvPos.xyz;
          mat3 nMat = mat3(modelViewMatrix * instanceMatrix);
          vNormalV = normalize(nMat * normal);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          vec3 V = normalize(vViewPos);
          float edge = pow(abs(dot(normalize(vNormalV), V)), 1.85);
          float vert = smoothstep(0.0, 0.72, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
          gl_FragColor = vec4(uColor, edge * vert * uOpacity);
        }
      `,
    });

    const poolGeo = new THREE.PlaneGeometry(5.0, 5.0);
    poolGeo.rotateX(-Math.PI / 2);
    const poolMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: lightColor },
        uOpacity: { value: 0.075 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float d = length((vUv - 0.5) * 2.0);
          float glow = exp(-d * d * 2.8) * smoothstep(1.0, 0.2, d);
          gl_FragColor = vec4(uColor, glow * uOpacity);
        }
      `,
    });

    disposables.geos.push(coneGeo, poolGeo);
    disposables.mats.push(coneMat, poolMat);

    const shafts = new THREE.InstancedMesh(coneGeo, coneMat, positions.length);
    shafts.name = 'InteriorLightShafts';
    shafts.frustumCulled = false;
    shafts.renderOrder = 3;

    const pools = new THREE.InstancedMesh(poolGeo, poolMat, positions.length);
    pools.name = 'InteriorFloorPools';
    pools.frustumCulled = false;
    pools.renderOrder = 1;

    const dummy = new THREE.Object3D();
    const topY = Math.max(1.8, ceilingM - 0.36);
    for (let i = 0; i < positions.length; i++) {
      const [fx, fz] = positions[i]!;
      dummy.position.set(fx, topY, fz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      shafts.setMatrixAt(i, dummy.matrix);

      dummy.position.set(fx, 0.018, fz);
      dummy.updateMatrix();
      pools.setMatrixAt(i, dummy.matrix);
    }
    shafts.instanceMatrix.needsUpdate = true;
    pools.instanceMatrix.needsUpdate = true;
    group.add(shafts, pools);
  }

  // Up to 3 clean shadowless overhead PointLights beneath the ceiling LED bars
  const lightCount = Math.min(3, positions.length);
  const lightY = surface === 'tent'
    ? Math.max(0.85, ceilingM - 0.44)
    : Math.max(1.5, ceilingM - 0.55);
  const lightDist = surface === 'tent'
    ? Math.max(4.5, Math.max(plan.widthM, plan.heightM) * 2.0)
    : Math.max(8, Math.max(plan.widthM, plan.heightM) * 0.82);
  const intensity = surface === 'warehouse' ? 1.85 : surface === 'tent' ? 1.45 : 1.55;

  for (let i = 0; i < lightCount; i++) {
    const idx = Math.floor(((i + 0.5) / lightCount) * positions.length);
    const [fx, fz] = positions[Math.min(positions.length - 1, idx)]!;
    const pl = new THREE.PointLight(lightColor, intensity, lightDist, 1.45);
    pl.position.set(fx, lightY, fz);
    pl.castShadow = false;
    group.add(pl);
  }

  // Subtle low-intensity warm fill at canopy level inside grow tents so quilted Mylar walls gleam
  if (surface === 'tent') {
    const fill = new THREE.PointLight('#fff8ec', 0.65, Math.max(3.6, Math.max(plan.widthM, plan.heightM) * 1.6), 1.6);
    fill.position.set(0, Math.min(lightY * 0.62, 0.95), plan.heightM * 0.18);
    fill.castShadow = false;
    group.add(fill);
  }

  return group;
}

/**
 * Warm amber dusk/night lantern accents on outdoor barns, sheds, coops, and
 * greenhouses — zero cost during daylight, cozy HDR glow at golden hour & night.
 */
interface DuskLanternRig {
  group: THREE.Group;
  haloMat: THREE.ShaderMaterial;
  lights: THREE.PointLight[];
}

function buildDuskLanterns(
  plan: PlanState,
  disposables: { geos: THREE.BufferGeometry[]; mats: THREE.Material[] },
): DuskLanternRig | null {
  const centroids = structureCentroids(plan);
  if (centroids.length === 0) return null;

  const group = new THREE.Group();
  group.name = 'DuskLanterns';

  const haloGeo = new THREE.PlaneGeometry(1.5, 1.5);
  const haloMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uIntensity: { value: 0 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        // Camera-facing billboard per instance
        vec4 worldCenter = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec4 mvCenter = viewMatrix * worldCenter;
        mvCenter.xy += position.xy;
        gl_Position = projectionMatrix * mvCenter;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uIntensity;
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        if (uIntensity <= 0.01) discard;
        float d = length((vUv - 0.5) * 2.0);
        float core = exp(-d * d * 7.5);
        float halo = exp(-d * d * 2.2) * 0.42;
        float flicker = 0.94 + 0.06 * sin(uTime * 4.7);
        // HDR amber core (>1.3) triggers soft UnrealBloom lantern glow at dusk/night
        vec3 col = mix(vec3(1.0, 0.52, 0.14), vec3(1.65, 1.25, 0.65), core) * flicker;
        float alpha = clamp((core + halo) * uIntensity, 0.0, 1.0);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  disposables.geos.push(haloGeo);
  disposables.mats.push(haloMat);

  const halos = new THREE.InstancedMesh(haloGeo, haloMat, centroids.length);
  halos.frustumCulled = false;
  halos.renderOrder = 4;

  const dummy = new THREE.Object3D();
  const lights: THREE.PointLight[] = [];

  for (let i = 0; i < centroids.length; i++) {
    const c = centroids[i]!;
    const y = c.slug === 'barn' ? 1.55 : c.slug === 'greenhouse' || c.slug === 'polytunnel' ? 1.05 : 0.95;
    dummy.position.set(c.x, y, c.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    halos.setMatrixAt(i, dummy.matrix);

    if (lights.length < 3) {
      const pl = new THREE.PointLight(0xffa042, 0, 11, 1.6);
      pl.position.set(c.x, y + 0.35, c.z);
      pl.castShadow = false;
      group.add(pl);
      lights.push(pl);
    }
  }
  halos.instanceMatrix.needsUpdate = true;
  group.add(halos);

  return { group, haloMat, lights };
}

/**
 * One GPU-animated atmospheric particle cloud (140 particles, 1 draw call,
 * 0 ms CPU): sunlit golden pollen by day, glowing HDR fireflies at twilight/night,
 * whisper-light mist/dust motes inside indoor lighting bays.
 */
function buildAtmosphereParticles(
  plan: PlanState,
  sealed: boolean,
  ceilingM: number,
  disposables: { geos: THREE.BufferGeometry[]; mats: THREE.Material[] },
): { points: THREE.Points; mat: THREE.ShaderMaterial } {
  const count = sealed ? 90 : 130;
  const rand = mulberry32((plan.farmId * 2654435761) ^ (sealed ? 911 : 313));
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count * 3); // [phase, speed, size]

  const spanX = plan.widthM * (sealed ? 0.88 : 1.15);
  const spanZ = plan.heightM * (sealed ? 0.88 : 1.15);
  const maxY = sealed ? Math.max(1.4, ceilingM - 0.35) : 3.2;

  for (let i = 0; i < count; i++) {
    const o = i * 3;
    positions[o + 0] = (rand() - 0.5) * spanX;
    positions[o + 1] = 0.25 + rand() * (maxY - 0.25);
    positions[o + 2] = (rand() - 0.5) * spanZ;
    phases[o + 0] = rand() * Math.PI * 2;
    phases[o + 1] = 0.45 + rand() * 0.85;
    phases[o + 2] = 0.7 + rand() * 0.9;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 3));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uNightWeight: { value: 0 },
      uIndoor: { value: sealed ? 1 : 0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aPhase;
      uniform float uTime;
      uniform float uNightWeight;
      uniform float uIndoor;
      varying float vPulse;
      void main() {
        vec3 p = position;
        float t = uTime * aPhase.y + aPhase.x;
        p.x += sin(t * 0.72) * (uIndoor > 0.5 ? 0.22 : 0.45);
        p.y += sin(t * 1.15 + aPhase.x) * (uIndoor > 0.5 ? 0.14 : 0.26);
        p.z += cos(t * 0.64) * (uIndoor > 0.5 ? 0.22 : 0.45);
        vPulse = 0.45 + 0.55 * sin(t * (uNightWeight > 0.3 ? 2.4 : 1.1) + aPhase.x * 2.0);
        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        float baseSize = mix(18.0, 32.0, uNightWeight) * aPhase.z * (uIndoor > 0.5 ? 0.72 : 1.0);
        gl_PointSize = clamp(baseSize / max(1.0, -mvPos.z), 1.5, 9.0);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uNightWeight;
      uniform float uIndoor;
      varying float vPulse;
      void main() {
        float d = length((gl_PointCoord - 0.5) * 2.0);
        if (d > 1.0) discard;
        float glow = exp(-d * d * 4.5);
        // Day: delicate warm sunlit pollen; Dusk/Night: HDR glowing golden fireflies; Indoor: soft mist motes
        vec3 dayCol = vec3(1.0, 0.96, 0.80);
        vec3 fireflyCol = vec3(1.65, 1.30, 0.42);
        vec3 indoorCol = vec3(1.0, 0.96, 0.88);
        vec3 col = uIndoor > 0.5 ? indoorCol : mix(dayCol, fireflyCol, uNightWeight);
        float alpha = glow * vPulse * (uIndoor > 0.5 ? 0.14 : mix(0.28, 0.85, uNightWeight));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  disposables.geos.push(geo);
  disposables.mats.push(mat);

  const points = new THREE.Points(geo, mat);
  points.name = 'AtmosphereParticles';
  points.frustumCulled = false;
  points.renderOrder = 4;
  return { points, mat };
}

export function buildAtmosphere(
  plan: PlanState,
  scene: THREE.Scene,
  ceilingM = 3.2,
  surfaceOverride?: PlanSurface,
): WorldAtmosphere {
  const surface = surfaceOverride ?? plan.surface ?? 'outdoor';
  const sealed = SEALED_SURFACES.has(surface);
  const root = new THREE.Group();
  root.name = 'WorldAtmosphere';

  const disposables = { geos: [] as THREE.BufferGeometry[], mats: [] as THREE.Material[] };
  const halfW = Math.max(1, plan.widthM / 2);
  const halfH = Math.max(1, plan.heightM / 2);

  let lanternRig: DuskLanternRig | null = null;

  if (!sealed) {
    // Stylized living pastoral valley + hillside trees for open & glazed worlds
    const valley = buildCountrysideTerrain(halfW, halfH, disposables);
    const trees = buildCountrysideTrees(halfW, halfH, plan.farmId * 9973 + Math.round(plan.widthM * 31), disposables);
    root.add(valley, trees);

    if (surface === 'outdoor') {
      lanternRig = buildDuskLanterns(plan, disposables);
      if (lanternRig) root.add(lanternRig.group);
    }
  } else {
    // Clean overhead full-spectrum PBR point lights (plus subtle high-bay shafts in warehouses)
    const interior = buildInteriorLighting(plan, surface, ceilingM, disposables);
    root.add(interior);
  }

  const particles = buildAtmosphereParticles(plan, sealed, ceilingM, disposables);
  root.add(particles.points);

  scene.add(root);

  function update(time: number, sky: SkyState, currentSurface: PlanSurface): void {
    const isSealed = SEALED_SURFACES.has(currentSurface);
    const sunY = sky.sunDirection.y;
    // Smooth dusk/night factor: 0 in full day, ramps through golden hour -> 1 at night
    const nightWeight = isSealed ? 0 : Math.max(0, Math.min(1, (0.18 - sunY) / 0.22));

    particles.mat.uniforms.uTime!.value = time;
    particles.mat.uniforms.uNightWeight!.value = nightWeight;
    particles.mat.uniforms.uIndoor!.value = isSealed ? 1 : 0;

    if (lanternRig) {
      lanternRig.haloMat.uniforms.uTime!.value = time;
      lanternRig.haloMat.uniforms.uIntensity!.value = nightWeight;
      const lightPower = nightWeight * 5.2;
      for (let i = 0; i < lanternRig.lights.length; i++) {
        lanternRig.lights[i]!.intensity = lightPower;
      }
    }
  }

  function dispose(): void {
    root.traverse((obj) => {
      if ((obj as THREE.InstancedMesh).isInstancedMesh) {
        (obj as THREE.InstancedMesh).dispose();
      }
    });
    root.removeFromParent();
    for (const g of disposables.geos) g.dispose();
    for (const m of disposables.mats) m.dispose();
    disposables.geos.length = 0;
    disposables.mats.length = 0;
  }

  return { root, update, dispose };
}
