/**
 * Photoreal GPU Precipitation, Sky-Occluded Splashes, World-Space Ground Mist,
 * and Deterministic Branching HDR Lightning System for World3D.
 *
 * Replaces the legacy CPU-loop Points/Torus prototype with:
 *  - Camera-wrapped GPU InstancedBufferGeometry volumes (zero CPU particle loops,
 *    zero Math.random, 1 draw call per active precipitation class, 0 instances when dry)
 *  - Exact enclosure & outdoor-building roof exclusion so ZERO rain/snow/splashes
 *    ever appear inside greenhouses, hoophouses, cold frames, sheds, or barns
 *  - Velocity-slanted uneven-capsule rain/drizzle streaks, 3D swirling snowflakes,
 *    and bouncing opaque hailstones (`WMO 96/99`)
 *  - Sky-occluded procedural crown-splash rings placed on upward outdoor surfaces
 *  - Altitude-decaying world-space valley/ground mist banks (obeying the 5-term veil audit)
 *  - Deterministic midpoint-displacement branching HDR lightning bolts + flash light
 *    + distance-delayed thunder event hook for `audio.ts`.
 *
 * 100% deterministic (Mulberry32 PRNG) and 100% Node/Vitest-safe.
 */
import * as THREE from 'three';
import type { PlanState } from '@/types';
import type { CanonicalWeatherState } from '@/lib/weather/canonical';
import type { PartitionedEnclosureWeather } from '@/lib/weather/enclosure';
import { parseKey } from '@/lib/plan';
import { WORLD_SHADER_UNIFORMS } from '@/three/materials';
import { outdoorCellSurfaceY, outdoorGradeY } from '@/three/pbrAssets';
import { FLAT_TERRAIN_FIELD, type TerrainElevationField } from '@/three/terrainField';

export interface WeatherData {
  precipMm: number;
  cloudCover: number;
  tempC: number;
  humidity: number;
  windSpeedKmh: number;
  weatherCode: number;
}

export interface ThunderEvent {
  distanceM: number;
  intensity: number;
}

export interface WeatherFXFrameResult {
  lightningFlash: number;
  lightningDir: THREE.Vector3;
  thunderEvent: ThunderEvent | null;
}

export interface WeatherFXDiagnostics {
  activeRainCount: number;
  activeSnowCount: number;
  activeHailCount: number;
  activeSplashCount: number;
  mistActive: boolean;
  lightningFlash: number;
  excluded: boolean;
}

export interface WeatherFX {
  rainGroup: THREE.Group;
  snowGroup: THREE.Group;
  /** Recompute sky-occluded splash anchors & roof exclusion boxes whenever plan changes. */
  setPlanContext: (plan: PlanState, enclosed: boolean, terrainField?: TerrainElevationField) => void;
  /** Legacy compatibility updater (wraps simplified WeatherData). */
  update: (dt: number, weather: WeatherData) => void;
  /** Full canonical weather + enclosure + camera updater (zero per-frame allocations). */
  updateFromWeather: (args: {
    dt: number;
    time: number;
    partitioned: PartitionedEnclosureWeather;
    cameraPos: THREE.Vector3;
    skyLuminance: number;
    fogEnabled?: boolean;
    freezeClock?: boolean;
  }) => WeatherFXFrameResult;
  getDiagnostics: () => WeatherFXDiagnostics;
  dispose: () => void;
}

const MAX_RAIN = 4200;
const MAX_EXTERIOR_RAIN = 9000;
const MAX_SNOW = 2800;
const MAX_HAIL = 960;
const MAX_SPLASHES = 520;
const MIST_BANK_COUNT = 26;

const COVERED_ROOF_SLUGS = new Set([
  'greenhouse',
  'polytunnel',
  'cold-frame',
  'shed',
  'barn',
  'chicken-coop',
  'grow-tent',
]);

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeInstancedQuad(maxCount: number, seedBase: number): THREE.InstancedBufferGeometry {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3),
  );
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);

  const rng = mulberry32(seedBase);
  const aSeed = new Float32Array(maxCount * 3);
  const aRand = new Float32Array(maxCount);
  for (let i = 0; i < maxCount; i++) {
    aSeed[i * 3 + 0] = rng();
    aSeed[i * 3 + 1] = rng();
    aSeed[i * 3 + 2] = rng();
    aRand[i] = rng();
  }
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(aSeed, 3));
  geo.setAttribute('aRand', new THREE.InstancedBufferAttribute(aRand, 1));
  geo.instanceCount = 0;
  return geo;
}

// ---------------------------------------------------------------------------
// 1. Camera-Wrapped GPU Rain / Drizzle / Freezing-Rain Streaks
// ---------------------------------------------------------------------------

const rainVertexShader = /* glsl */ `
  uniform float uWorldTime;
  uniform vec2 uWindVec;
  uniform vec3 uCameraPos;
  uniform vec3 uVolume;
  uniform float uFallSpeed;
  uniform float uStreakWidth;
  uniform float uStreakLen;
  uniform float uGradeY;
  uniform vec4 uExclusionRect;
  uniform float uHasExclusion;
  attribute vec3 aSeed;
  attribute float aRand;
  varying vec2 vUv;
  varying float vAlpha;
  varying vec2 vRainXZ;
  varying vec3 vViewDir;

  void main() {
    vUv = uv;
    vec3 vol = uVolume;
    vec3 origin = uCameraPos - vec3(vol.x * 0.5, vol.y * 0.35, vol.z * 0.5);
    float speed = uFallSpeed * (0.72 + 0.56 * aRand);
    vec3 vel = vec3(uWindVec.x * 0.72, -speed, uWindVec.y * 0.72);
    vec3 pos = mod(aSeed * vol + vel * uWorldTime - origin, vol) + origin;

    // Exclude precipitation below terrain grade or inside enclosed shell footprint!
    float inExcl = 0.0;
    if (uHasExclusion > 0.5) {
      inExcl = step(uExclusionRect.x, pos.x) * step(pos.x, uExclusionRect.z)
             * step(uExclusionRect.y, pos.z) * step(pos.z, uExclusionRect.w);
    }
    float aboveGround = step(uGradeY - 0.05, pos.y);
    float camDist = length(pos - uCameraPos);
    // Keep foreground drops safely back from the lens so NO raindrop turns into a wide ribbon!
    float nearFade = smoothstep(3.2, 6.8, camDist);
    float farFade = 1.0 - smoothstep(vol.x * (uHasExclusion > 0.5 ? 0.50 : 0.36), vol.x * (uHasExclusion > 0.5 ? 0.62 : 0.52), camDist);
    float vis = (1.0 - inExcl) * aboveGround * nearFade * farFade;

    // Velocity-aligned cylindrical billboard with razor-thin angular cap
    vec3 vAxis = normalize(-vel);
    vec3 toCam = normalize(uCameraPos - pos);
    vec3 side = normalize(cross(vAxis, toCam) + vec3(1e-4, 0.0, 0.0));
    float baseW = uStreakWidth * (0.65 + 0.50 * aRand);
    float angCap = uHasExclusion > 0.5 ? 0.00155 : 0.00105;
    float w = min(baseW, camDist * angCap) * vis;
    float h = min(uStreakLen * (0.65 + 0.72 * aRand), camDist * 0.11) * vis;
    vec3 world = pos + side * (position.x * w) + vAxis * (position.y * h);

    vRainXZ = world.xz;
    vViewDir = toCam;
    vAlpha = vis * (0.48 + 0.46 * aRand);
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`;

const rainFragmentShader = /* glsl */ `
  uniform float uOpacity;
  uniform vec3 uColor;
  uniform vec3 uSunDir;
  uniform float uLightningFlash;
  varying vec2 vUv;
  varying float vAlpha;
  varying vec3 vViewDir;

  uniform float uHasExclusion;
  uniform vec4 uExclusionRect;
  varying vec2 vRainXZ;

  void main() {
    // A tilted streak with an exterior center can still cross the glazing.
    if (uHasExclusion > 0.5 && all(greaterThanEqual(vRainXZ, uExclusionRect.xy))
        && all(lessThanEqual(vRainXZ, uExclusionRect.zw))) discard;
    if (vAlpha <= 0.005 || uOpacity <= 0.004) discard;
    // Uneven tapered capsule drop streak (brighter head near bottom, soft motion-blurred tail upward)
    float dx = abs(vUv.x - 0.5) * 2.0;
    float core = smoothstep(1.0, 0.10, dx);
    float taper = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.22, vUv.y);
    float headBoost = 1.0 + 0.48 * smoothstep(0.35, 0.08, vUv.y);
    // Subtle sun forward-scattering shimmer when backlit rain aligns with sun direction
    float scatter = pow(max(dot(-vViewDir, normalize(uSunDir)), 0.0), 6.0) * smoothstep(0.0, 0.25, uSunDir.y);
    float a = core * taper * vAlpha * uOpacity * (0.90 + 0.35 * scatter);
    if (a <= 0.004) discard;
    vec3 col = uColor * (headBoost + 0.45 * scatter) + vec3(0.55, 0.68, 0.95) * uLightningFlash * 0.85;
    gl_FragColor = vec4(col, clamp(a, 0.0, 0.56));
  }
`;

// ---------------------------------------------------------------------------
// 2. Camera-Wrapped GPU Swirling Snowflakes
// ---------------------------------------------------------------------------

const snowVertexShader = /* glsl */ `
  uniform float uWorldTime;
  uniform vec2 uWindVec;
  uniform vec3 uCameraPos;
  uniform vec3 uVolume;
  uniform float uFallSpeed;
  uniform float uFlakeSize;
  uniform float uGradeY;
  uniform vec4 uExclusionRect;
  uniform float uHasExclusion;
  attribute vec3 aSeed;
  attribute float aRand;
  varying vec2 vUv;
  varying float vAlpha;
  varying float vRand;

  void main() {
    vUv = uv;
    vRand = aRand;
    vec3 vol = uVolume;
    vec3 origin = uCameraPos - vec3(vol.x * 0.5, vol.y * 0.38, vol.z * 0.5);
    float speed = uFallSpeed * (0.58 + 0.72 * aRand);
    float phase = aRand * 6.2831853;
    float t = uWorldTime;
    vec3 flutter = vec3(
      sin(t * 0.85 + phase) + 0.35 * sin(t * 1.9 + phase * 1.7),
      0.0,
      cos(t * 0.72 + phase) + 0.35 * cos(t * 1.6 + phase * 1.3)
    ) * (0.42 + 0.58 * aRand) * 0.65;

    vec3 disp = vec3(uWindVec.x * 0.55, -speed, uWindVec.y * 0.55) * t + flutter;
    vec3 pos = mod(aSeed * vol + disp - origin, vol) + origin;

    float inExcl = 0.0;
    if (uHasExclusion > 0.5) {
      inExcl = step(uExclusionRect.x, pos.x) * step(pos.x, uExclusionRect.z)
             * step(uExclusionRect.y, pos.z) * step(pos.z, uExclusionRect.w);
    }
    float aboveGround = step(uGradeY - 0.05, pos.y);
    float camDist = length(pos - uCameraPos);
    float nearFade = smoothstep(2.4, 5.8, camDist);
    float farFade = 1.0 - smoothstep(vol.x * 0.34, vol.x * 0.50, camDist);
    float vis = (1.0 - inExcl) * aboveGround * nearFade * farFade;

    float baseSz = uFlakeSize * (0.50 + 0.85 * aRand);
    float sz = min(baseSz, camDist * 0.0058) * vis;
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up    = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 world = pos + right * (position.x * sz) + up * (position.y * sz);

    vAlpha = vis * (0.58 + 0.42 * aRand);
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`;

const snowFragmentShader = /* glsl */ `
  uniform float uOpacity;
  uniform vec3 uColor;
  varying vec2 vUv;
  varying float vAlpha;
  varying float vRand;

  void main() {
    if (vAlpha <= 0.005 || uOpacity <= 0.004) discard;
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;
    // Soft feathered optical snow flurry disc (never rigid star icons)
    float a = exp(-r * r * 3.4) * smoothstep(1.0, 0.35, r) * vAlpha * uOpacity;
    if (a <= 0.005) discard;
    gl_FragColor = vec4(uColor, clamp(a, 0.0, 0.88));
  }
`;

// ---------------------------------------------------------------------------
// 3. Camera-Wrapped GPU Bouncing Hailstones (WMO 96/99)
// ---------------------------------------------------------------------------

const hailVertexShader = /* glsl */ `
  uniform float uWorldTime;
  uniform vec2 uWindVec;
  uniform vec3 uCameraPos;
  uniform vec3 uVolume;
  uniform float uGradeY;
  uniform vec4 uExclusionRect;
  uniform float uHasExclusion;
  attribute vec3 aSeed;
  attribute float aRand;
  varying vec2 vUv;
  varying float vAlpha;

  void main() {
    vUv = uv;
    vec3 vol = uVolume;
    vec3 origin = uCameraPos - vec3(vol.x * 0.5, vol.y * 0.35, vol.z * 0.5);
    float fallSpeed = 14.5 * (0.8 + 0.45 * aRand);
    vec3 disp = vec3(uWindVec.x * 0.62, -fallSpeed, uWindVec.y * 0.62) * uWorldTime;
    vec3 pos = mod(aSeed * vol + disp - origin, vol) + origin;

    // Lively parabolic ground-impact ricochet near gradeY so hailstones visibly bounce on lawn & paths
    float lowBand = pos.y - uGradeY;
    if (lowBand < 0.72 && lowBand >= -0.20) {
      float bPhase = fract(uWorldTime * (3.6 + aRand * 2.4) + aRand * 9.0);
      pos.y = uGradeY + 0.04 + 4.0 * bPhase * (1.0 - bPhase) * (0.38 + 0.34 * aRand);
    }

    float inExcl = 0.0;
    if (uHasExclusion > 0.5) {
      inExcl = step(uExclusionRect.x, pos.x) * step(pos.x, uExclusionRect.z)
             * step(uExclusionRect.y, pos.z) * step(pos.z, uExclusionRect.w);
    }
    float aboveGround = step(uGradeY - 0.02, pos.y);
    float camDist = length(pos - uCameraPos);
    float vis = (1.0 - inExcl) * aboveGround * smoothstep(2.4, 5.2, camDist) * (1.0 - smoothstep(vol.x * 0.36, vol.x * 0.50, camDist));

    float baseSz = 0.046 + 0.040 * aRand;
    float sz = min(baseSz, camDist * 0.0072) * vis;
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up    = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 world = pos + right * (position.x * sz) + up * (position.y * sz);

    vAlpha = vis;
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`;

const hailFragmentShader = /* glsl */ `
  uniform float uOpacity;
  uniform vec3 uColor;
  varying vec2 vUv;
  varying float vAlpha;

  void main() {
    if (vAlpha <= 0.005 || uOpacity <= 0.004) discard;
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;
    // Opaque icy hail pellet with crisp bright top specular + cool slate-blue underside
    float topSpec = smoothstep(0.55, 0.08, length(p - vec2(-0.24, 0.28)));
    vec3 baseCol = mix(uColor * vec3(0.72, 0.80, 0.90), vec3(1.18, 1.24, 1.32), topSpec * 0.82);
    float a = smoothstep(1.0, 0.55, r) * vAlpha * uOpacity;
    gl_FragColor = vec4(baseCol, clamp(a, 0.0, 0.98));
  }
`;

// ---------------------------------------------------------------------------
// 4. Sky-Occluded Procedural Crown Rain Splashes (Single InstancedMesh)
// ---------------------------------------------------------------------------

const splashVertexShader = /* glsl */ `
  uniform float uWorldTime;
  uniform float uRainRate;
  attribute vec3 aAnchor;
  attribute float aPhase;
  attribute float aHardness;
  varying vec2 vUv;
  varying float vLife;
  varying float vHardness;

  void main() {
    vUv = uv;
    vHardness = aHardness;
    float speed = 2.8 + fract(aPhase * 13.7) * 1.4;
    float life = fract(uWorldTime * speed * (0.7 + 0.5 * uRainRate) + aPhase);
    vLife = life;

    // Realistic 3.5..10 cm splash micro-rings (slightly smaller on absorbent turf/soil)
    float surfScale = mix(0.72, 1.05, aHardness);
    float scale = (0.035 + 0.065 * life) * surfScale * step(0.02, uRainRate);
    vec3 world = aAnchor + vec3(position.x * scale, 0.012 + sin(life * 3.14159) * 0.018 * surfScale, position.y * scale);
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`;

const splashFragmentShader = /* glsl */ `
  uniform float uRainRate;
  uniform vec3 uColor;
  varying vec2 vUv;
  varying float vLife;
  varying float vHardness;

  void main() {
    if (uRainRate <= 0.02) discard;
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    float ringR = 0.22 + vLife * 0.72;
    float ring = exp(-pow((r - ringR) * 5.8, 2.0));
    float ang = atan(p.y, p.x);
    float crown = mix(0.72 + 0.28 * sin(ang * 6.0), 1.0, vLife);
    float fade = (1.0 - vLife) * smoothstep(0.0, 0.08, vLife);
    float surfAlpha = mix(0.32, 0.85, vHardness);
    float a = ring * crown * fade * clamp(uRainRate * surfAlpha, 0.0, 0.72);
    if (a <= 0.005) discard;
    gl_FragColor = vec4(uColor * 1.12, a);
  }
`;

// ---------------------------------------------------------------------------
// 5. Altitude-Decaying World-Space Ground Mist / Valley Fog Banks
// ---------------------------------------------------------------------------

const mistVertexShader = /* glsl */ `
  uniform float uWorldTime;
  uniform vec2 uWindVec;
  uniform vec3 uCameraPos;
  attribute vec4 aBank; // xyz center, w radius
  attribute float aPhase;
  varying vec2 vUv;
  varying float vFade;
  varying float vPhase;

  void main() {
    vUv = uv;
    vPhase = aPhase;
    // Gentle world-space horizontal drift wrapping around valley perimeter
    vec2 drift = uWindVec * (uWorldTime * 0.12);
    vec3 center = aBank.xyz;
    center.x += sin(uWorldTime * 0.08 + aPhase * 6.283) * 2.4 + mod(drift.x + 28.0, 56.0) - 28.0;
    center.z += cos(uWorldTime * 0.07 + aPhase * 6.283) * 2.4 + mod(drift.y + 28.0, 56.0) - 28.0;

    // Ground-hugging organic billow with varied heights (never forms a flat horizontal horizon line!)
    vec3 toCam = uCameraPos - center;
    float dist = length(toCam);
    vec3 horizRight = normalize(cross(vec3(0.0, 1.0, 0.0), vec3(toCam.x, 0.0, toCam.z) + vec3(1e-4, 0.0, 0.0)));
    float w = aBank.w * 2.6;
    float h = aBank.w * (0.34 + 0.30 * fract(aPhase * 7.3));
    vec3 world = center + horizRight * (position.x * w) + vec3(0.0, (position.y + 0.5) * h + 0.12, 0.0);

    // Smooth camera-proximity dissolve so walking into mist never clips hard card edges
    vFade = smoothstep(4.0, 13.0, dist);
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`;

const mistFragmentShader = /* glsl */ `
  uniform float uMistDensity;
  uniform vec3 uMistColor;
  uniform vec3 uSunColor;
  uniform float uLightningFlash;
  varying vec2 vUv;
  varying float vFade;
  varying float vPhase;

  float mHash(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
  }

  float mNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mHash(i), mHash(i + vec2(1.0, 0.0)), u.x),
      mix(mHash(i + vec2(0.0, 1.0)), mHash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    if (uMistDensity <= 0.01 || vFade <= 0.005) discard;
    // Soft radial + vertical height-envelope fade eliminates hard billow cuts against hillside ridges
    float radialX = smoothstep(0.50, 0.08, abs(vUv.x - 0.5));
    float baseFade = smoothstep(0.0, 0.28, vUv.y);
    float altDecay = exp(-vUv.y * 4.4) * smoothstep(1.0, 0.22, vUv.y);
    float wispy = mNoise(vUv * vec2(3.2, 2.4) + vec2(vPhase * 7.1, 2.3)) * 0.65
                + mNoise(vUv * vec2(6.8, 4.8) - vec2(vPhase * 3.2, 1.7)) * 0.35;
    float a = radialX * baseFade * altDecay * smoothstep(0.24, 0.82, wispy) * vFade * uMistDensity * 0.28;
    if (a <= 0.004) discard;
    vec3 col = mix(uMistColor, uSunColor * 0.86 + uMistColor * 0.24, vUv.y * 0.30)
             + vec3(0.55, 0.68, 0.95) * uLightningFlash * 0.45;
    gl_FragColor = vec4(col, clamp(a, 0.0, 0.26));
  }
`;

// ---------------------------------------------------------------------------
// 6. Deterministic Branching HDR Lightning Geometry Builder
// ---------------------------------------------------------------------------

function buildBranchingLightningGeometry(seed: number): THREE.BufferGeometry {
  const rng = mulberry32(seed);
  const positions: number[] = [];

  const pushSeg = (a: THREE.Vector3, b: THREE.Vector3, halfW: number) => {
    // Emit two crossed ribbon quads so the bolt reads solidly from any orbit azimuth
    for (const axis of [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1)]) {
      const dx = axis.x * halfW;
      const dz = axis.z * halfW;
      positions.push(
        a.x - dx, a.y, a.z - dz,
        a.x + dx, a.y, a.z + dz,
        b.x + dx, b.y, b.z + dz,
        a.x - dx, a.y, a.z - dz,
        b.x + dx, b.y, b.z + dz,
        b.x - dx, b.y, b.z - dz,
      );
    }
  };

  const subdivide = (a: THREE.Vector3, b: THREE.Vector3, depth: number, jitter: number, width: number) => {
    if (depth === 0) {
      pushSeg(a, b, width);
      return;
    }
    const mid = a.clone().lerp(b, 0.5);
    mid.x += (rng() - 0.5) * jitter;
    mid.z += (rng() - 0.5) * jitter;
    subdivide(a, mid, depth - 1, jitter * 0.54, width);
    subdivide(mid, b, depth - 1, jitter * 0.54, width * 0.94);

    // Spawn prominent forked secondary branches on upper/mid segments
    if (depth >= 2 && rng() < 0.85) {
      const sideSign = rng() < 0.5 ? -1 : 1;
      const branchEnd = mid.clone().add(
        new THREE.Vector3(sideSign * (3.2 + rng() * 5.8), -(5.5 + rng() * 10.5), (rng() - 0.5) * 6.5),
      );
      subdivide(mid, branchEnd, depth - 2, jitter * 0.48, width * 0.58);
    }
  };

  subdivide(new THREE.Vector3(0, 44, 0), new THREE.Vector3((rng() - 0.5) * 5, 0, (rng() - 0.5) * 5), 4, 7.2, 0.25);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geo;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

export function createWeatherFX(scene: THREE.Scene): WeatherFX {
  const rainGroup = new THREE.Group();
  rainGroup.name = 'RainFX';
  scene.add(rainGroup);

  const snowGroup = new THREE.Group();
  snowGroup.name = 'SnowFX';
  scene.add(snowGroup);

  // 1. Rain Streaks Mesh
  const rainGeo = makeInstancedQuad(MAX_EXTERIOR_RAIN, 0x52a1f311);
  const rainMat = new THREE.ShaderMaterial({
    vertexShader: rainVertexShader,
    fragmentShader: rainFragmentShader,
    uniforms: {
      uWorldTime: WORLD_SHADER_UNIFORMS.uWorldTime,
      uWindVec: WORLD_SHADER_UNIFORMS.uWindVec,
      uCameraPos: { value: new THREE.Vector3() },
      uVolume: { value: new THREE.Vector3(28, 16, 28) },
      uFallSpeed: { value: 11.5 },
      uStreakWidth: { value: 0.016 },
      uStreakLen: { value: 0.48 },
      uGradeY: { value: 0.11 },
      uExclusionRect: WORLD_SHADER_UNIFORMS.uExclusionRect,
      uHasExclusion: WORLD_SHADER_UNIFORMS.uHasExclusion,
      uOpacity: { value: 0 },
      uColor: { value: new THREE.Color('#c8daf0') },
      uSunDir: WORLD_SHADER_UNIFORMS.uSunDir,
      uLightningFlash: WORLD_SHADER_UNIFORMS.uLightningFlash,
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const rainMesh = new THREE.Mesh(rainGeo, rainMat);
  rainMesh.name = 'RainStreaksGPU';
  rainMesh.frustumCulled = false;
  rainMesh.renderOrder = 6;
  rainGroup.add(rainMesh);

  // 2. Sky-Occluded Rain Splashes Mesh
  const splashGeo = new THREE.InstancedBufferGeometry();
  splashGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3),
  );
  splashGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  splashGeo.setIndex([0, 1, 2, 0, 2, 3]);
  const splashAnchors = new Float32Array(MAX_SPLASHES * 3);
  const splashPhases = new Float32Array(MAX_SPLASHES);
  const splashHardness = new Float32Array(MAX_SPLASHES);
  const defaultSplashRng = mulberry32(0x90210abc);
  for (let i = 0; i < MAX_SPLASHES; i++) {
    splashAnchors[i * 3 + 0] = (defaultSplashRng() - 0.5) * 16;
    splashAnchors[i * 3 + 1] = 0.12;
    splashAnchors[i * 3 + 2] = (defaultSplashRng() - 0.5) * 12;
    splashPhases[i] = defaultSplashRng();
    splashHardness[i] = 0.5;
  }
  const splashAnchorAttr = new THREE.InstancedBufferAttribute(splashAnchors, 3);
  const splashHardnessAttr = new THREE.InstancedBufferAttribute(splashHardness, 1);
  splashGeo.setAttribute('aAnchor', splashAnchorAttr);
  splashGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(splashPhases, 1));
  splashGeo.setAttribute('aHardness', splashHardnessAttr);
  splashGeo.instanceCount = 0;
  let validSplashCount = MAX_SPLASHES;

  const splashMat = new THREE.ShaderMaterial({
    vertexShader: splashVertexShader,
    fragmentShader: splashFragmentShader,
    uniforms: {
      uWorldTime: WORLD_SHADER_UNIFORMS.uWorldTime,
      uRainRate: WORLD_SHADER_UNIFORMS.uRainRate,
      uColor: { value: new THREE.Color('#dceafa') },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const splashMesh = new THREE.Mesh(splashGeo, splashMat);
  splashMesh.name = 'RainSplashesGPU';
  splashMesh.frustumCulled = false;
  splashMesh.renderOrder = 5;
  rainGroup.add(splashMesh);

  // 3. Snowflakes Mesh
  const snowGeo = makeInstancedQuad(MAX_SNOW, 0x88b31e05);
  const snowMat = new THREE.ShaderMaterial({
    vertexShader: snowVertexShader,
    fragmentShader: snowFragmentShader,
    uniforms: {
      uWorldTime: WORLD_SHADER_UNIFORMS.uWorldTime,
      uWindVec: WORLD_SHADER_UNIFORMS.uWindVec,
      uCameraPos: { value: new THREE.Vector3() },
      uVolume: { value: new THREE.Vector3(28, 16, 28) },
      uFallSpeed: { value: 2.0 },
      uFlakeSize: { value: 0.062 },
      uGradeY: { value: 0.11 },
      uExclusionRect: WORLD_SHADER_UNIFORMS.uExclusionRect,
      uHasExclusion: WORLD_SHADER_UNIFORMS.uHasExclusion,
      uOpacity: { value: 0 },
      uColor: { value: new THREE.Color('#f4f8ff') },
    },
    transparent: true,
    depthWrite: false,
  });
  const snowMesh = new THREE.Mesh(snowGeo, snowMat);
  snowMesh.name = 'SnowFlakesGPU';
  snowMesh.frustumCulled = false;
  snowMesh.renderOrder = 6;
  snowGroup.add(snowMesh);

  // 4. Bouncing Hailstones Mesh
  const hailGeo = makeInstancedQuad(MAX_HAIL, 0x11c0ffee);
  const hailMat = new THREE.ShaderMaterial({
    vertexShader: hailVertexShader,
    fragmentShader: hailFragmentShader,
    uniforms: {
      uWorldTime: WORLD_SHADER_UNIFORMS.uWorldTime,
      uWindVec: WORLD_SHADER_UNIFORMS.uWindVec,
      uCameraPos: { value: new THREE.Vector3() },
      uVolume: { value: new THREE.Vector3(24, 15, 24) },
      uGradeY: { value: 0.11 },
      uExclusionRect: WORLD_SHADER_UNIFORMS.uExclusionRect,
      uHasExclusion: WORLD_SHADER_UNIFORMS.uHasExclusion,
      uOpacity: { value: 0 },
      uColor: { value: new THREE.Color('#eef6ff') },
    },
    transparent: true,
    depthWrite: false,
  });
  const hailMesh = new THREE.Mesh(hailGeo, hailMat);
  hailMesh.name = 'HailStonesGPU';
  hailMesh.frustumCulled = false;
  hailMesh.renderOrder = 6;
  rainGroup.add(hailMesh);

  // 5. World-Space Ground Mist / Valley Fog Banks
  const mistGeo = new THREE.InstancedBufferGeometry();
  mistGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3),
  );
  mistGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  mistGeo.setIndex([0, 1, 2, 0, 2, 3]);
  const bankArr = new Float32Array(MIST_BANK_COUNT * 4);
  const bankPhases = new Float32Array(MIST_BANK_COUNT);
  const mistRng = mulberry32(0x771234aa);
  for (let i = 0; i < MIST_BANK_COUNT; i++) {
    const angle = (i / MIST_BANK_COUNT) * Math.PI * 2 + (mistRng() - 0.5) * 0.25;
    const dist = 12 + mistRng() * 34;
    bankArr[i * 4 + 0] = Math.cos(angle) * dist;
    bankArr[i * 4 + 1] = 0.05;
    bankArr[i * 4 + 2] = Math.sin(angle) * dist;
    bankArr[i * 4 + 3] = 6.5 + mistRng() * 7.5;
    bankPhases[i] = mistRng();
  }
  mistGeo.setAttribute('aBank', new THREE.InstancedBufferAttribute(bankArr, 4));
  mistGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(bankPhases, 1));
  mistGeo.instanceCount = MIST_BANK_COUNT;

  const mistMat = new THREE.ShaderMaterial({
    vertexShader: mistVertexShader,
    fragmentShader: mistFragmentShader,
    uniforms: {
      uWorldTime: WORLD_SHADER_UNIFORMS.uWorldTime,
      uWindVec: WORLD_SHADER_UNIFORMS.uWindVec,
      uCameraPos: { value: new THREE.Vector3() },
      uMistDensity: { value: 0 },
      uMistColor: { value: new THREE.Color('#cfdce8') },
      uSunColor: WORLD_SHADER_UNIFORMS.uSunColor,
      uLightningFlash: WORLD_SHADER_UNIFORMS.uLightningFlash,
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mistMesh = new THREE.Mesh(mistGeo, mistMat);
  mistMesh.name = 'GroundMistBanks';
  mistMesh.frustumCulled = false;
  mistMesh.visible = false;
  mistMesh.renderOrder = 4;
  rainGroup.add(mistMesh);

  // 6. Branching HDR Lightning Bolt Pool (3 pre-built deterministic silhouettes, 0 runtime allocs!)
  const boltGeos = [
    buildBranchingLightningGeometry(0x10101),
    buildBranchingLightningGeometry(0x20202),
    buildBranchingLightningGeometry(0x30303),
  ];
  const boltMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(3.4, 4.0, 5.4), // Intense HDR blue-white catches UnrealBloom crisply
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const boltMesh = new THREE.Mesh(boltGeos[0], boltMat);
  boltMesh.name = 'LightningBolt';
  boltMesh.visible = false;
  boltMesh.frustumCulled = false;
  boltMesh.renderOrder = 7;
  rainGroup.add(boltMesh);

  // Cached scratch state (zero per-frame allocations)
  const lightningDir = new THREE.Vector3(0.32, 0.85, -0.42).normalize();
  const frameResult: WeatherFXFrameResult = {
    lightningFlash: 0,
    lightningDir,
    thunderEvent: null,
  };
  let lastStrikeCycle = -1;
  let activeRainCount = 0;
  let activeSnowCount = 0;
  let activeHailCount = 0;
  let activeSplashCount = 0;
  let lastExcluded = false;

  function setPlanContext(
    plan: PlanState,
    enclosed: boolean,
    terrainField: TerrainElevationField = FLAT_TERRAIN_FIELD,
  ): void {
    const isSloped = !enclosed && terrainField.isSloped;
    const grade = outdoorGradeY(plan.cellM);
    const floorClipY = isSloped ? grade + terrainField.minRelM - 0.1 : grade;
    rainMat.uniforms.uGradeY!.value = floorClipY;
    snowMat.uniforms.uGradeY!.value = floorClipY;
    hailMat.uniforms.uGradeY!.value = floorClipY;

    if (enclosed) {
      validSplashCount = 0;
      splashGeo.instanceCount = 0;
      return;
    }

    // Collect ONLY open-sky outdoor cells (never under roofs!) for sky-occluded splash anchors
    const cols = Math.max(1, Math.round(plan.widthM / plan.cellM));
    const rows = Math.max(1, Math.round(plan.heightM / plan.cellM));
    const offsetX = -plan.widthM / 2;
    const offsetZ = -plan.heightM / 2;
    const openCells: Array<{ x: number; y: number; z: number; hardness: number }> = [];
    const hardSurfaceSlugs = new Set(['path-gravel', 'path-stone', 'path-woodchip', 'concrete']);

    for (let cx = 0; cx < cols; cx++) {
      for (let cz = 0; cz < rows; cz++) {
        const key = `${cx},${cz}`;
        const slug = plan.ground[key];
        if (slug && COVERED_ROOF_SLUGS.has(slug)) continue;
        if (slug === 'pond') continue; // pond owns its own water ripple shader
        openCells.push({
          x: (cx + 0.5) * plan.cellM + offsetX,
          y: outdoorCellSurfaceY(slug, plan.cellM),
          z: (cz + 0.5) * plan.cellM + offsetZ,
          hardness: slug && hardSurfaceSlugs.has(slug) ? 1.0 : 0.25,
        });
      }
    }
    // Also fallback if ground map has keys outside grid
    if (openCells.length === 0) {
      for (const [key, slug] of Object.entries(plan.ground)) {
        if (COVERED_ROOF_SLUGS.has(slug) || slug === 'pond') continue;
        const [cx, cz] = parseKey(key);
        openCells.push({
          x: (cx + 0.5) * plan.cellM + offsetX,
          y: outdoorCellSurfaceY(slug, plan.cellM),
          z: (cz + 0.5) * plan.cellM + offsetZ,
          hardness: hardSurfaceSlugs.has(slug) ? 1.0 : 0.25,
        });
      }
    }

    const rng = mulberry32(cols * 73856093 ^ rows * 19349663 ^ 0x51a5);
    const count = Math.min(MAX_SPLASHES, openCells.length);
    for (let i = 0; i < count; i++) {
      const cell = openCells[Math.floor(rng() * openCells.length)]!;
      const ax = cell.x + (rng() - 0.5) * plan.cellM * 0.85;
      const az = cell.z + (rng() - 0.5) * plan.cellM * 0.85;
      const tOff = isSloped ? terrainField.offsetAt(ax, az) : 0;
      splashAnchors[i * 3 + 0] = ax;
      splashAnchors[i * 3 + 1] = cell.y + tOff + 0.008;
      splashAnchors[i * 3 + 2] = az;
      splashHardness[i] = cell.hardness;
    }
    validSplashCount = count;
    splashAnchorAttr.needsUpdate = true;
    splashHardnessAttr.needsUpdate = true;
  }

  function updateFromWeather(args: {
    dt: number;
    time: number;
    partitioned: PartitionedEnclosureWeather;
    cameraPos: THREE.Vector3;
    skyLuminance: number;
    fogEnabled?: boolean;
    freezeClock?: boolean;
  }): WeatherFXFrameResult {
    const { time, partitioned, cameraPos, skyLuminance, fogEnabled = true, freezeClock = false } = args;
    const w: CanonicalWeatherState = partitioned.exterior;
    const { interior } = partitioned;
    const visibleAtAll = !interior.sealedOpaque;
    lastExcluded = !interior.precipAllowed;

    rainGroup.visible = visibleAtAll;
    snowGroup.visible = visibleAtAll;
    frameResult.lightningFlash = 0;
    frameResult.thunderEvent = null;

    if (!visibleAtAll) {
      rainGeo.instanceCount = 0;
      snowGeo.instanceCount = 0;
      hailGeo.instanceCount = 0;
      splashGeo.instanceCount = 0;
      mistMesh.visible = false;
      boltMesh.visible = false;
      activeRainCount = 0;
      activeSnowCount = 0;
      activeHailCount = 0;
      activeSplashCount = 0;
      return frameResult;
    }

    // Lighting-calibrated particle brightness (reads crisply at day & dusk, never neon at midnight!)
    const litLuma = Math.max(0.24, Math.min(1.0, skyLuminance * 0.85 + 0.22));
    (rainMat.uniforms.uCameraPos!.value as THREE.Vector3).copy(cameraPos);
    (snowMat.uniforms.uCameraPos!.value as THREE.Vector3).copy(cameraPos);
    (hailMat.uniforms.uCameraPos!.value as THREE.Vector3).copy(cameraPos);
    (mistMat.uniforms.uCameraPos!.value as THREE.Vector3).copy(cameraPos);

    // --- Rain / Drizzle / Freezing-Rain ---
    const isRainKind =
      w.precipKind === 'rain' ||
      w.precipKind === 'drizzle' ||
      w.precipKind === 'freezing-rain' ||
      w.precipKind === 'hail' ||
      w.precipKind === 'sleet';
    if (isRainKind && w.precipIntensity01 > 0.02) {
      const isDrizzle = w.precipKind === 'drizzle';
      const capacity = interior.precipAllowed ? MAX_RAIN : MAX_EXTERIOR_RAIN;
      activeRainCount = Math.round(capacity * Math.min(1, 0.25 + w.precipIntensity01 * 0.75));
      rainGeo.instanceCount = activeRainCount;
      // When inside a glazed greenhouse/hoophouse, widen the camera-wrapped rain box beyond the
      // excluded shell footprint so heavy exterior rain sheets visibly pour outside every window!
      if (!interior.precipAllowed) {
        (rainMat.uniforms.uVolume!.value as THREE.Vector3).set(40, 15, 40);
        rainMat.uniforms.uStreakWidth!.value = 0.012;
        rainMat.uniforms.uStreakLen!.value = 0.72;
        rainMat.uniforms.uOpacity!.value = 0.72;
      } else {
        (rainMat.uniforms.uVolume!.value as THREE.Vector3).set(26, 15, 26);
        rainMat.uniforms.uStreakWidth!.value = isDrizzle ? 0.0046 : 0.0058 + w.precipIntensity01 * 0.0026;
        rainMat.uniforms.uStreakLen!.value = isDrizzle ? 0.24 : 0.44 + w.precipIntensity01 * 0.34;
        rainMat.uniforms.uOpacity!.value = (isDrizzle ? 0.24 : 0.34 + w.precipIntensity01 * 0.28);
      }
      rainMat.uniforms.uFallSpeed!.value = isDrizzle ? 6.2 : 11.5 + w.precipIntensity01 * 5.0;
      (rainMat.uniforms.uColor!.value as THREE.Color).setRGB(0.78 * litLuma, 0.86 * litLuma, 0.96 * litLuma);
    } else {
      activeRainCount = 0;
      rainGeo.instanceCount = 0;
      rainMat.uniforms.uOpacity!.value = 0;
    }

    // --- Sky-Occluded Outdoor Splashes (strictly 0 indoors!) ---
    if (interior.precipAllowed && w.rainImpact01 > 0.05 && validSplashCount > 0) {
      activeSplashCount = Math.round(validSplashCount * Math.min(1, 0.25 + w.rainImpact01 * 0.75));
      splashGeo.instanceCount = activeSplashCount;
      (splashMat.uniforms.uColor!.value as THREE.Color).setRGB(0.84 * litLuma, 0.90 * litLuma, 0.98 * litLuma);
    } else {
      activeSplashCount = 0;
      splashGeo.instanceCount = 0;
    }

    // --- Snow ---
    const isSnowKind = w.precipKind === 'snow' || w.precipKind === 'sleet';
    if (isSnowKind && w.precipIntensity01 > 0.02) {
      activeSnowCount = Math.round(MAX_SNOW * Math.min(1, 0.22 + w.precipIntensity01 * 0.78));
      snowGeo.instanceCount = activeSnowCount;
      if (!interior.precipAllowed) {
        (snowMat.uniforms.uVolume!.value as THREE.Vector3).set(48, 22, 48);
      } else {
        (snowMat.uniforms.uVolume!.value as THREE.Vector3).set(26, 15, 26);
      }
      snowMat.uniforms.uFallSpeed!.value = 1.45 + w.precipIntensity01 * 1.15;
      snowMat.uniforms.uFlakeSize!.value = 0.032 + w.precipIntensity01 * 0.022;
      snowMat.uniforms.uOpacity!.value = 0.62 + w.precipIntensity01 * 0.26;
      (snowMat.uniforms.uColor!.value as THREE.Color).setRGB(0.94 * litLuma, 0.96 * litLuma, 1.0 * litLuma);
    } else {
      activeSnowCount = 0;
      snowGeo.instanceCount = 0;
      snowMat.uniforms.uOpacity!.value = 0;
    }

    // --- Hail ---
    if (w.hailIntensity01 > 0.05) {
      activeHailCount = Math.round(MAX_HAIL * Math.min(1, 0.35 + w.hailIntensity01 * 0.65));
      hailGeo.instanceCount = activeHailCount;
      hailMat.uniforms.uOpacity!.value = 0.78 + w.hailIntensity01 * 0.20;
      (hailMat.uniforms.uColor!.value as THREE.Color).setRGB(0.92 * litLuma, 0.96 * litLuma, 1.0 * litLuma);
    } else {
      activeHailCount = 0;
      hailGeo.instanceCount = 0;
      hailMat.uniforms.uOpacity!.value = 0;
    }

    // --- World-Space Altitude-Decaying Valley Mist ---
    const mistStrength = fogEnabled ? Math.max(w.groundMist01, w.fogDensity01 * 0.85) : 0;
    mistMesh.visible = mistStrength > 0.04;
    mistMat.uniforms.uMistDensity!.value = mistStrength;
    (mistMat.uniforms.uMistColor!.value as THREE.Color).setRGB(0.76 * litLuma, 0.82 * litLuma, 0.88 * litLuma);

    // --- Deterministic Branching HDR Lightning + Thunder Trigger ---
    if (w.lightningPerMin > 0.5) {
      const periodSec = Math.max(3.2, 60 / w.lightningPerMin);
      const cycle = Math.floor(time / periodSec);
      const localT = freezeClock ? 0.08 : (time - cycle * periodSec);
      // Double-flicker realistic leader + return-stroke envelope lasting ~0.34 s
      let flash = 0;
      if (localT < 0.09) flash = Math.sin((localT / 0.09) * Math.PI) * 0.95;
      else if (localT >= 0.13 && localT < 0.24) flash = Math.sin(((localT - 0.13) / 0.11) * Math.PI) * 0.65;
      else if (localT >= 0.24 && localT < 0.36) flash = Math.max(0, 1 - (localT - 0.24) / 0.12) * 0.28;

      frameResult.lightningFlash = flash;
      if (flash > 0.02) {
        const strikeSeed = freezeClock ? 42 : cycle * 7919 + 17;
        const srng = mulberry32(strikeSeed);
        // Frame bolt clearly in open left-center storm sky (never obscured behind top-right Perf HUD!)
        const angle = freezeClock ? -Math.PI * 0.80 : -Math.PI * 0.72 + (srng() - 0.5) * 0.9;
        const dist = freezeClock ? 32 : 34 + srng() * 24;
        const bx = Math.cos(angle) * dist;
        const bz = Math.sin(angle) * dist;
        boltMesh.geometry = boltGeos[Math.abs(strikeSeed) % boltGeos.length]!;
        boltMesh.position.set(bx, 0, bz);
        boltMesh.rotation.y = srng() * Math.PI;
        boltMesh.visible = true;
        boltMat.opacity = Math.min(1, flash * 1.15);
        lightningDir.set(bx, 32, bz).normalize();

        if (!freezeClock && cycle !== lastStrikeCycle) {
          lastStrikeCycle = cycle;
          frameResult.thunderEvent = {
            distanceM: 220 + srng() * 1100,
            intensity: 0.65 + srng() * 0.35,
          };
        }
      } else {
        boltMesh.visible = false;
        boltMat.opacity = 0;
      }
    } else {
      boltMesh.visible = false;
      boltMat.opacity = 0;
    }

    return frameResult;
  }

  // Legacy update stub preserved for any direct test/caller
  function update(_dt: number, weather: WeatherData): void {
    const rainInt = weather.tempC > 2 ? Math.min(1, weather.precipMm / 4) : 0;
    const snowInt = weather.tempC <= 2 && weather.precipMm > 0.1 ? Math.min(1, weather.precipMm / 4) : 0;
    rainGeo.instanceCount = Math.round(MAX_RAIN * rainInt);
    rainMat.uniforms.uOpacity!.value = rainInt * 0.5;
    snowGeo.instanceCount = Math.round(MAX_SNOW * snowInt);
    snowMat.uniforms.uOpacity!.value = snowInt * 0.7;
  }

  function getDiagnostics(): WeatherFXDiagnostics {
    return {
      activeRainCount,
      activeSnowCount,
      activeHailCount,
      activeSplashCount,
      mistActive: mistMesh.visible,
      lightningFlash: frameResult.lightningFlash,
      excluded: lastExcluded,
    };
  }

  function dispose(): void {
    rainGeo.dispose();
    rainMat.dispose();
    splashGeo.dispose();
    splashMat.dispose();
    snowGeo.dispose();
    snowMat.dispose();
    hailGeo.dispose();
    hailMat.dispose();
    mistGeo.dispose();
    mistMat.dispose();
    for (const g of boltGeos) g.dispose();
    boltMat.dispose();
    rainGroup.removeFromParent();
    snowGroup.removeFromParent();
  }

  return {
    rainGroup,
    snowGroup,
    setPlanContext,
    update,
    updateFromWeather,
    getDiagnostics,
    dispose,
  };
}
