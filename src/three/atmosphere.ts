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
import { CLOUD_SHADOW_GLSL_PARS, WORLD_SHADER_UNIFORMS, attachCloudShadows } from '@/three/materials';
import { getLeafCardTexture, getPbrTextureSet, outdoorGradeY } from '@/three/pbrAssets';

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
function valleyElevation(x: number, z: number, halfW: number, halfH: number, gradeY: number): number {
  const dx = Math.max(0, Math.abs(x) - halfW);
  const dz = Math.max(0, Math.abs(z) - halfH);
  const edgeDist = Math.hypot(dx, dz);
  const seamY = gradeY - 0.01;
  if (edgeDist <= 0.30) return seamY;
  const t = Math.min(1, (edgeDist - 0.30) / 165);
  const n = smoothNoise2(x, z);
  return seamY + Math.pow(t, 1.38) * (6.8 + n * 5.2) + Math.max(0, n) * Math.min(1, edgeDist / 24) * 1.32;
}

/**
 * Build a rolling pastoral valley landscape meeting the farm border seamlessly
 * at `outdoorGradeY - 0.01` (zero floating island drop) and flowing outward into
 * sun-dappled meadows and distant wooded hills with world-space CC0 grass PBR.
 */
function buildCountrysideTerrain(
  halfW: number,
  halfH: number,
  gradeY: number,
  disposables: { geos: THREE.BufferGeometry[]; mats: THREE.Material[] },
): THREE.Mesh {
  const segsAround = 84;
  const rings = 15;
  // Ring 0 tucks cleanly beneath the farm's beveled apron; Ring 1 meets farm grade smoothly
  const ringOffsets = [-0.22, 0.25, 2.2, 6.0, 11.5, 19, 28, 39, 53, 69, 87, 107, 129, 152, 178];

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const grassTex = getPbrTextureSet('grass', 1, 1);
  const hasGrassMap = Boolean(grassTex.map);

  // Linear-space colors calibrated to match realGround.ts's spring meadow border
  // seamlessly, drifting into warm sunlit pasture bands and cool misty hills.
  const meadowNear = new THREE.Color('#669242');
  const meadowMid = new THREE.Color('#56823a');
  const hillWarm = new THREE.Color('#78a048');
  const cloverPatch = new THREE.Color('#6a9845');
  const hillDistant = new THREE.Color('#4c7250');
  const tmpColor = new THREE.Color();

  for (let r = 0; r < rings; r++) {
    const dist = ringOffsets[r]!;
    const tRing = Math.max(0, (r - 1) / (rings - 2));
    // Morph cleanly from exact farm rectangle out to a wide circular horizon
    const roundness = r <= 1 ? 0 : Math.min(1, tRing * 1.72);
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
      const y = r === 0
        ? gradeY - 0.055
        : r === 1
          ? gradeY - 0.01
          : valleyElevation(x, z, halfW, halfH, gradeY);

      positions.push(x, y, z);
      uvs.push(x / 2.2, z / 2.2);

      // Gentle pastoral meadow patchwork seamless with the plot border
      if (r <= 1) {
        tmpColor.copy(meadowNear);
      } else {
        const n = smoothNoise2(x, z);
        const band = 0.5 + 0.5 * Math.sin(x * 0.068 - z * 0.052 + n * 2.2);
        const patch = 0.5 + 0.5 * Math.cos(x * 0.11 + z * 0.095 - n * 1.6);
        tmpColor.copy(meadowNear).lerp(meadowMid, tRing * 0.62);
        tmpColor.lerp(hillWarm, band * 0.26 * (1 - tRing * 0.45));
        tmpColor.lerp(cloverPatch, patch * 0.18 * (1 - tRing * 0.55));
        tmpColor.lerp(hillDistant, Math.pow(tRing, 1.45) * 0.62);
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
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: grassTex.map,
    normalMap: grassTex.normalMap,
    normalScale: new THREE.Vector2(0.78, 0.78),
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.24,
  });
  if (hasGrassMap) {
    // Use photographed grass_ground purely as micro-luminance detail over our
    // lush spring pasture vertex colors so the valley matches realGround.ts cleanly.
    mat.customProgramCacheKey = () => 'ff-countryside-pasture-v1';
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uCloudTime = WORLD_SHADER_UNIFORMS.uCloudTime;
      shader.uniforms.uCloudShadowStrength = WORLD_SHADER_UNIFORMS.uCloudShadowStrength;
      shader.vertexShader = shader.vertexShader
        .replace('void main() {', 'varying vec2 vCloudXZ;\nvoid main() {')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vec4 ffCWPos = modelMatrix * vec4(transformed, 1.0);\n  vCloudXZ = ffCWPos.xz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', `${CLOUD_SHADOW_GLSL_PARS}\nvoid main() {`)
        .replace(
          '#include <map_fragment>',
          `#ifdef USE_MAP
  vec3 rawP = texture2D(map, vMapUv).rgb;
  float pLum = dot(rawP, vec3(0.30, 0.58, 0.12));
  float pDet = clamp(0.62 + pLum * 3.6, 0.48, 1.42);
  diffuseColor.rgb *= pDet;
#endif`,
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
  reflectedLight.directDiffuse *= ffCloudFactor(vCloudXZ);`,
        );
    };
  } else {
    attachCloudShadows(mat);
  }

  disposables.geos.push(geo);
  disposables.mats.push(mat);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'CountrysideTerrain';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

/** Build a tapered organic bark trunk + 4 forked primary boughs for distant deciduous trees. */
function buildTreeTrunkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Root-flared base collar
  const base = new THREE.CylinderGeometry(0.18, 0.30, 0.55, 7, 1);
  base.translate(0, 0.275, 0);
  parts.push(base);

  // Main tapered trunk
  const main = new THREE.CylinderGeometry(0.11, 0.18, 1.55, 7, 1);
  main.translate(0, 1.28, 0);
  parts.push(main);

  // 4 forked primary limbs reaching naturally into the canopy lobes
  const limbs: ReadonlyArray<{ yaw: number; pitch: number; len: number; y0: number }> = [
    { yaw: 0.35, pitch: 0.56, len: 1.30, y0: 1.72 },
    { yaw: 1.92, pitch: 0.62, len: 1.22, y0: 1.82 },
    { yaw: 3.48, pitch: 0.52, len: 1.34, y0: 1.76 },
    { yaw: 5.05, pitch: 0.66, len: 1.16, y0: 1.86 },
  ];
  for (const lb of limbs) {
    const bough = new THREE.CylinderGeometry(0.036, 0.088, lb.len, 5, 1);
    bough.translate(0, lb.len * 0.5, 0);
    bough.rotateZ(lb.pitch);
    bough.rotateY(lb.yaw);
    bough.translate(0, lb.y0, 0);
    parts.push(bough);
  }

  const normalized = parts.map((g) => {
    const ni = g.index ? g.toNonIndexed() : g;
    if (!ni.getAttribute('normal')) ni.computeVertexNormals();
    if (ni !== g) g.dispose();
    return ni;
  });
  const merged = mergeGeometries(normalized, false) ?? normalized[0]!;
  for (const g of normalized) {
    if (g !== merged) g.dispose();
  }
  return merged;
}

/**
 * Build a lush deciduous/orchard tree crown geometry. Uses 28 crossed, curved,
 * alpha-cutout orchard foliage cards arranged in 5 organic canopy lobes with
 * outward spherical canopy normals and interior-to-sunlit AO vertex shading
 * (falling back to soft multi-lobe geometry in DOM-less Node/Vitest runs).
 */
function buildTreeCrownGeometry(hasLeafCard: boolean): THREE.BufferGeometry {
  const crownCenter = new THREE.Vector3(0, 3.05, 0);
  const innerCol = new THREE.Color('#5c7349');
  const midCol = new THREE.Color('#9ab67c');
  const outerCol = new THREE.Color('#edf4d8');
  const tmpCol = new THREE.Color();
  const tmpPos = new THREE.Vector3();
  const tmpNorm = new THREE.Vector3();

  const lobes: ReadonlyArray<[number, number, number, number]> = [
    [0.0, 3.15, 0.0, 1.42],
    [1.18, 2.58, 0.56, 1.24],
    [-1.14, 2.66, 0.62, 1.22],
    [0.36, 2.60, -1.16, 1.20],
    [-0.64, 2.52, -0.96, 1.14],
  ];

  const parts: THREE.BufferGeometry[] = [];
  const rand = mulberry32(0x7c31b5);

  if (hasLeafCard) {
    for (let li = 0; li < lobes.length; li++) {
      const [lx, ly, lz, lr] = lobes[li]!;
      const cardsInLobe = li === 0 ? 10 : 7;
      for (let c = 0; c < cardsInLobe; c++) {
        const theta = (c / cardsInLobe) * Math.PI * 2 + li * 0.9 + (rand() - 0.5) * 0.45;
        const elev = (rand() - 0.38) * 0.85;
        const r = lr * (0.24 + rand() * 0.62);
        const cx = lx + Math.cos(theta) * Math.cos(elev) * r;
        const cy = ly + Math.sin(elev) * r * 0.62;
        const cz = lz + Math.sin(theta) * Math.cos(elev) * r;

        const cardSize = lr * (0.96 + rand() * 0.34);
        // Slightly cupped 2x2 plane card tilted outward in all axes so silhouettes read as airy natural oaks/maples
        const rawCard = new THREE.PlaneGeometry(cardSize, cardSize * 0.86, 2, 2);
        const card = rawCard.index ? rawCard.toNonIndexed() : rawCard;
        if (card !== rawCard) rawCard.dispose();
        const pos = card.getAttribute('position');
        for (let v = 0; v < pos.count; v++) {
          const px = pos.getX(v);
          const py = pos.getY(v);
          const d2 = (px * px + py * py) / Math.max(0.01, cardSize * cardSize);
          pos.setZ(v, -d2 * cardSize * 0.22);
        }
        card.rotateX((rand() - 0.5) * 2.1);
        card.rotateY(theta + (rand() - 0.5) * 1.4);
        card.rotateZ((rand() - 0.5) * 1.5);
        card.translate(cx, cy, cz);

        // Spherical outward crown normals + radial/vertical canopy AO
        const pAttr = card.getAttribute('position');
        const nAttr = card.getAttribute('normal');
        const colArr = new Float32Array(pAttr.count * 3);
        for (let v = 0; v < pAttr.count; v++) {
          tmpPos.set(pAttr.getX(v), pAttr.getY(v), pAttr.getZ(v));
          tmpNorm.subVectors(tmpPos, crownCenter);
          const dist = tmpNorm.length();
          if (dist > 1e-4) tmpNorm.divideScalar(dist);
          else tmpNorm.set(0, 1, 0);
          tmpNorm.y = tmpNorm.y * 0.75 + 0.35;
          tmpNorm.normalize();
          nAttr.setXYZ(v, tmpNorm.x, tmpNorm.y, tmpNorm.z);

          const h01 = Math.max(0, Math.min(1, (tmpPos.y - 1.75) / 2.75));
          const rad01 = Math.max(0, Math.min(1, dist / 2.15));
          const lit = Math.max(0, Math.min(1, h01 * 0.62 + rad01 * 0.38));
          if (lit < 0.5) tmpCol.copy(innerCol).lerp(midCol, lit * 2);
          else tmpCol.copy(midCol).lerp(outerCol, (lit - 0.5) * 2);
          colArr[v * 3 + 0] = tmpCol.r;
          colArr[v * 3 + 1] = tmpCol.g;
          colArr[v * 3 + 2] = tmpCol.b;
        }
        card.setAttribute('color', new THREE.Float32BufferAttribute(colArr, 3));
        parts.push(card);
      }
    }
  } else {
    // Node/Vitest fallback: organic multi-lobe deciduous silhouette
    for (const [lx, ly, lz, lr] of lobes) {
      const rawLobe = new THREE.IcosahedronGeometry(lr * 0.85, 1);
      const lobe = rawLobe.index ? rawLobe.toNonIndexed() : rawLobe;
      if (lobe !== rawLobe) rawLobe.dispose();
      lobe.scale(1.0, 0.82, 1.0);
      lobe.translate(lx, ly, lz);
      const pAttr = lobe.getAttribute('position');
      const colArr = new Float32Array(pAttr.count * 3);
      for (let v = 0; v < pAttr.count; v++) {
        const h01 = Math.max(0, Math.min(1, (pAttr.getY(v) - 1.75) / 2.75));
        tmpCol.copy(innerCol).lerp(outerCol, h01);
        colArr[v * 3 + 0] = tmpCol.r;
        colArr[v * 3 + 1] = tmpCol.g;
        colArr[v * 3 + 2] = tmpCol.b;
      }
      lobe.setAttribute('color', new THREE.Float32BufferAttribute(colArr, 3));
      lobe.computeVertexNormals();
      parts.push(lobe);
    }
  }

  const merged = mergeGeometries(parts, false) ?? parts[0]!;
  for (const g of parts) {
    if (g !== merged) g.dispose();
  }
  return merged;
}

/**
 * Scatter ~76 realistic deciduous & orchard hillside trees in 2 InstancedMeshes
 * (tapered bark trunks+boughs + organic alpha-tested leaf-card crowns) seated
 * cleanly on the rolling valley hills, keeping the near sightline open.
 */
function buildCountrysideTrees(
  halfW: number,
  halfH: number,
  gradeY: number,
  seed: number,
  disposables: { geos: THREE.BufferGeometry[]; mats: THREE.Material[] },
): THREE.Group {
  const rand = mulberry32(seed ^ 0x51a7f3);
  const placements: Array<{ x: number; y: number; z: number; s: number; rotY: number; tint: THREE.Color }> = [];
  const leafTex = getLeafCardTexture('orchard');
  const hasLeafCard = Boolean(leafTex);

  const palette = hasLeafCard
    ? [
        new THREE.Color('#cde3b4'),
        new THREE.Color('#b8d69e'),
        new THREE.Color('#dce9b8'),
        new THREE.Color('#a9cb94'),
        new THREE.Color('#c4ddaa'),
      ]
    : [
        new THREE.Color('#3f6e33'),
        new THREE.Color('#355f2e'),
        new THREE.Color('#4f7c37'),
        new THREE.Color('#62843a'),
        new THREE.Color('#2f532c'),
      ];

  const outerMin = Math.max(halfW, halfH) + 10;
  for (let attempt = 0; attempt < 460 && placements.length < 118; attempt++) {
    const angle = rand() * Math.PI * 2;
    const dist = outerMin + Math.pow(rand(), 0.78) * 78;
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;
    // Leave a generous grassy apron around the farm border
    if (Math.abs(x) < halfW + 7 && Math.abs(z) < halfH + 7) continue;
    // Keep front-right default camera sightline clean & uncluttered
    if (x > 0 && z > 0 && dist < outerMin + 24) continue;

    const groundY = valleyElevation(x, z, halfW, halfH, gradeY);
    const s = 0.72 + rand() * 0.65;
    const tint = palette[Math.floor(rand() * palette.length)]!.clone();
    placements.push({ x, y: groundY - 0.14, z, s, rotY: rand() * Math.PI * 2, tint });
  }

  const group = new THREE.Group();
  group.name = 'CountrysideTrees';
  if (placements.length === 0) return group;

  const barkTex = getPbrTextureSet('bark', 1, 2);
  const trunkGeo = buildTreeTrunkGeometry();
  const trunkMat = new THREE.MeshStandardMaterial({
    color: barkTex.map ? '#d6ccc0' : '#5b402c',
    map: barkTex.map,
    normalMap: barkTex.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.94,
    metalness: 0,
    envMapIntensity: 0.25,
  });

  const crownGeo = buildTreeCrownGeometry(hasLeafCard);
  const crownMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: leafTex,
    alphaTest: hasLeafCard ? 0.42 : 0,
    vertexColors: true,
    roughness: 0.82,
    metalness: 0,
    side: hasLeafCard ? THREE.DoubleSide : THREE.FrontSide,
    envMapIntensity: 0.28,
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
  const shadowGeo = new THREE.CircleGeometry(1.55, 12);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x152311,
    transparent: true,
    opacity: 0.26,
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
    dummy.scale.set(p.s, p.s * (0.92 + (i % 3) * 0.13), p.s);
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

  // Physically-grounded overhead lighting for sealed indoor facilities:
  // Grow tents and compact grow rooms use wide shadow-casting downward SpotLights
  // centered beneath the LED bars (casting real soft shadows under racks/trays
  // with ZERO ceiling duct glare hotspot!). Large warehouses use clean aisle
  // point fills plus subtle high-bay light shafts above.
  const lightCount = surface === 'tent' ? 1 : Math.min(3, positions.length);
  const lightY = surface === 'tent'
    ? Math.max(0.95, ceilingM - 0.56)
    : Math.max(1.5, ceilingM - 0.55);
  const lightDist = surface === 'tent'
    ? Math.max(5.0, Math.max(plan.widthM, plan.heightM) * 2.4)
    : Math.max(8, Math.max(plan.widthM, plan.heightM) * 0.85);

  if (surface === 'tent' || surface === 'indoor') {
    const spotCount = surface === 'tent' ? 1 : Math.min(2, positions.length);
    for (let i = 0; i < spotCount; i++) {
      const idx = Math.floor(((i + 0.5) / spotCount) * positions.length);
      const [fx, fz] = surface === 'tent'
        ? [0, 0]
        : positions[Math.min(positions.length - 1, idx)]!;
      const spot = new THREE.SpotLight(
        lightColor,
        surface === 'tent' ? 6.2 : 5.0,
        lightDist,
        Math.PI * 0.44,
        0.86,
        1.5,
      );
      spot.position.set(fx, lightY, fz);
      spot.target.position.set(fx, 0, fz);
      spot.castShadow = true;
      spot.shadow.mapSize.set(1024, 1024);
      spot.shadow.camera.near = 0.25;
      spot.shadow.camera.far = Math.max(4, ceilingM + 2.5);
      spot.shadow.bias = -0.00035;
      spot.shadow.normalBias = 0.018;
      spot.shadow.radius = 3.0;
      group.add(spot, spot.target);
    }
    // Gentle warm upward/side canopy bounce inside tents so Mylar walls catch
    // realistic soft wrap-light without any mirror-like hotspot on the ducting.
    if (surface === 'tent') {
      const bounce = new THREE.PointLight('#fff0d6', 0.42, Math.max(3.5, Math.max(plan.widthM, plan.heightM) * 1.5), 1.8);
      bounce.position.set(0, Math.min(lightY * 0.52, 0.78), 0.1);
      bounce.castShadow = false;
      group.add(bounce);
    }
  } else {
    const intensity = 1.85;
    for (let i = 0; i < lightCount; i++) {
      const idx = Math.floor(((i + 0.5) / lightCount) * positions.length);
      const [fx, fz] = positions[Math.min(positions.length - 1, idx)]!;
      const pl = new THREE.PointLight(lightColor, intensity, lightDist, 1.45);
      pl.position.set(fx, lightY, fz);
      pl.castShadow = false;
      group.add(pl);
    }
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

  const gradeY = outdoorGradeY(plan.cellM);
  for (let i = 0; i < centroids.length; i++) {
    const c = centroids[i]!;
    const y = gradeY + (c.slug === 'barn' ? 1.55 : c.slug === 'greenhouse' || c.slug === 'polytunnel' ? 1.05 : 0.95);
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
    // Living pastoral valley + deciduous/orchard hillside trees for open & glazed worlds
    const gradeY = surface === 'outdoor' ? outdoorGradeY(plan.cellM) : outdoorGradeY(0.25);
    const valley = buildCountrysideTerrain(halfW, halfH, gradeY, disposables);
    const trees = buildCountrysideTrees(halfW, halfH, gradeY, plan.farmId * 9973 + Math.round(plan.widthM * 31), disposables);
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
