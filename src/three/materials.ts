/**
 * Shared PBR material upgrades and world-space atmospheric shader hooks.
 *
 * Converts matte creative Lambert materials into physically-based materials
 * with believable surface contrast (gleaming greenhouse glass, brushed steel
 * racks, reflective mylar, satin warehouse concrete, matte timber/soil),
 * boosts emissive LED strips into HDR radiance for selective UnrealBloom, and
 * injects physically motivated drifting cloud shadows onto outdoor terrain and
 * foliage (attenuating direct sunlight while preserving cool sky fill).
 */
import * as THREE from 'three';

export type VoxelMaterialRole = 'wood' | 'metal' | 'glass' | 'concrete' | 'mylar' | 'shell' | 'equipment';

/** Shared GPU uniforms driving drifting cloud shadows and coupled weather wetness
 *  across outdoor terrain, countryside, and foliage. */
export const WORLD_SHADER_UNIFORMS = {
  uCloudTime: { value: 0 },
  /** Real elapsed seconds for smooth GPU grass/foliage wind animation. */
  uWorldTime: { value: 0 },
  /** Wind intensity scalar (0.25 calm .. 1.35 gusty) derived from live weather. */
  uWindStrength: { value: 0.45 },
  /** 0 indoors or at night; ~0.18..0.34 on sunlit outdoor days. */
  uCloudShadowStrength: { value: 0.22 },
  /** 0 dry; up to 1 during rain/showers (darkens outdoor soil/wood & lowers roughness). */
  uWetness: { value: 0 },
};

/** Advance drifting cloud-shadow & surface-wetness uniforms in place (zero allocations). */
export function updateWorldShaderUniforms(
  time: number,
  windSpeedKmh: number,
  cloudCoverPct: number,
  sunElevation: number,
  outdoor: boolean,
  wetness01 = 0,
): void {
  const driftRate = 0.012 + Math.min(0.03, windSpeedKmh * 0.0008);
  WORLD_SHADER_UNIFORMS.uCloudTime.value = time * driftRate;
  WORLD_SHADER_UNIFORMS.uWorldTime.value = time;
  WORLD_SHADER_UNIFORMS.uWindStrength.value = outdoor
    ? Math.max(0.22, Math.min(1.35, 0.28 + windSpeedKmh / 24))
    : 0.06;
  const targetWet = outdoor ? Math.max(0, Math.min(1, wetness01)) : 0;
  WORLD_SHADER_UNIFORMS.uWetness.value += (targetWet - WORLD_SHADER_UNIFORMS.uWetness.value) * 0.08;
  if (!outdoor || sunElevation <= 0.04) {
    WORLD_SHADER_UNIFORMS.uCloudShadowStrength.value = 0;
    return;
  }
  const sunWeight = Math.min(1, (sunElevation - 0.04) / 0.35);
  // Subtle dappled patches on clear days, richer cloud sweeps on partly cloudy days,
  // softening gently under solid overcast where diffuse sky dominates anyway.
  const cover01 = Math.max(0, Math.min(1, cloudCoverPct / 100));
  const cloudMod = cover01 < 0.7 ? 0.16 + cover01 * 0.28 : Math.max(0.12, 0.36 - (cover01 - 0.7) * 0.65);
  WORLD_SHADER_UNIFORMS.uCloudShadowStrength.value = sunWeight * cloudMod;
}

const METAL_SLUGS = new Set([
  'plant-rack',
  'hvac-unit',
  'clip-fan',
  'co2-tank',
  'ibc-tote',
  'water-tap',
  'rain-barrel',
  'irrigation-line',
  'grow-light',
  'hydro-channel',
]);

export function materialRoleForSlug(slug: string): VoxelMaterialRole {
  if (METAL_SLUGS.has(slug)) return 'metal';
  if (slug === 'greenhouse' || slug === 'polytunnel' || slug === 'cold-frame') return 'glass';
  if (slug === 'grow-tent') return 'mylar';
  return 'wood';
}

const ROLE_PBR: Record<
  Exclude<VoxelMaterialRole, 'shell' | 'equipment'>,
  { roughness: number; metalness: number; envMapIntensity: number }
> = {
  wood: { roughness: 0.86, metalness: 0.02, envMapIntensity: 0.45 },
  metal: { roughness: 0.46, metalness: 0.36, envMapIntensity: 0.55 },
  glass: { roughness: 0.10, metalness: 0.14, envMapIntensity: 1.55 },
  concrete: { roughness: 0.66, metalness: 0.06, envMapIntensity: 0.48 },
  mylar: { roughness: 0.40, metalness: 0.46, envMapIntensity: 0.55 },
};

/**
 * Upgrade a creative voxel material (usually MeshLambertMaterial or
 * MeshBasicMaterial) to calibrated PBR contrast + HDR glow for light fixtures.
 * Returns a NEW material (caller disposes or keeps original per ownership rules).
 */
export function upgradeVoxelMaterial(
  src: THREE.Material,
  role: VoxelMaterialRole = 'wood',
): THREE.Material {
  // Emissive / unlit LED strips & glow plates stay MeshBasicMaterial so they
  // glow cleanly; lift them mildly into HDR radiance (>1.0) so selective
  // UnrealBloom wraps ONLY actual fixtures in photographic light halos.
  if (src instanceof THREE.MeshBasicMaterial) {
    const basic = src.clone();
    if (!basic.transparent && (role === 'shell' || role === 'equipment' || role === 'metal' || role === 'mylar')) {
      basic.color.multiplyScalar(1.14);
      basic.toneMapped = false;
    }
    return basic;
  }

  // Transparent glazing (greenhouse glass, polytunnel film, cold-frame lid):
  // crisp specular sky sheen + subtle reflections.
  if (src.transparent) {
    const lam = src as THREE.MeshLambertMaterial;
    const pbr = ROLE_PBR.glass;
    return new THREE.MeshStandardMaterial({
      color: lam.color ? lam.color.clone() : new THREE.Color(0xffffff),
      vertexColors: Boolean(lam.vertexColors),
      transparent: true,
      opacity: lam.opacity,
      depthWrite: lam.depthWrite,
      side: lam.side,
      roughness: pbr.roughness,
      metalness: pbr.metalness,
      envMapIntensity: pbr.envMapIntensity,
    });
  }

  if (src instanceof THREE.MeshLambertMaterial) {
    const resolved: Exclude<VoxelMaterialRole, 'shell' | 'equipment'> =
      role === 'shell' ? 'concrete' : role === 'equipment' ? 'metal' : role;
    const pbr = ROLE_PBR[resolved];
    return new THREE.MeshStandardMaterial({
      color: src.color.clone(),
      map: src.map ?? null,
      vertexColors: src.vertexColors,
      side: src.side,
      roughness: pbr.roughness,
      metalness: pbr.metalness,
      envMapIntensity: pbr.envMapIntensity,
    });
  }

  return src;
}

/**
 * GLSL snippet computing soft animated world-space cloud shadows (0..1)
 * using 2-octave smooth value noise drifting smoothly across XZ.
 */
export const CLOUD_SHADOW_GLSL_PARS = /* glsl */ `
uniform float uCloudTime;
uniform float uCloudShadowStrength;
varying vec2 vCloudXZ;

float ffHash2(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}

float ffNoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(ffHash2(i), ffHash2(i + vec2(1.0, 0.0)), u.x),
    mix(ffHash2(i + vec2(0.0, 1.0)), ffHash2(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float ffCloudFactor(vec2 xz) {
  if (uCloudShadowStrength <= 0.001) return 1.0;
  vec2 p = xz * 0.048 + vec2(uCloudTime * 1.15, uCloudTime * 0.52);
  float n = ffNoise2(p) * 0.68 + ffNoise2(p * 2.15 - vec2(uCloudTime * 0.4, 0.0)) * 0.32;
  float shade = smoothstep(0.46, 0.78, n);
  return 1.0 - shade * uCloudShadowStrength;
}
`;

/**
 * Attach world-space drifting cloud shadows, multi-scale organic surface grain
 * (breaking up repeating 25 cm tiles & broad meadow triangles), specular AA,
 * and coupled live rain wetness to a MeshStandardMaterial.
 */
export function attachCloudShadows(mat: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  mat.customProgramCacheKey = () => `ff-ground-cloud-std-v2:${mat.map ? 'm' : 'v'}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uCloudTime = WORLD_SHADER_UNIFORMS.uCloudTime;
    shader.uniforms.uCloudShadowStrength = WORLD_SHADER_UNIFORMS.uCloudShadowStrength;
    shader.uniforms.uWetness = WORLD_SHADER_UNIFORMS.uWetness;

    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying vec2 vCloudXZ;\nvarying vec3 vWorldNormalG;\nvoid main() {')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  vec4 ffGroundWPos = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    ffGroundWPos = instanceMatrix * ffGroundWPos;
  #endif
  ffGroundWPos = modelMatrix * ffGroundWPos;
  vCloudXZ = ffGroundWPos.xz;
  mat3 ffNMat = mat3(modelMatrix);
  #ifdef USE_INSTANCING
    ffNMat = ffNMat * mat3(instanceMatrix);
  #endif
  vWorldNormalG = normalize(ffNMat * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `uniform float uWetness;
varying vec3 vWorldNormalG;
${CLOUD_SHADOW_GLSL_PARS}
void main() {`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  // World-space multi-scale organic macro/micro breakup: removes flat tiling
  // monotony across beds, grass, and the surrounding valley skirt.
  float ffMacro = ffNoise2(vCloudXZ * 0.22) * 0.65 + ffNoise2(vCloudXZ * 0.68 + 17.3) * 0.35;
  float ffMicro = ffNoise2(vCloudXZ * 5.8 + 4.1);
  float ffVar = (ffMacro - 0.5) * 0.15 + (ffMicro - 0.5) * 0.07;
  diffuseColor.rgb *= (1.0 + ffVar);
  float ffUp = clamp(vWorldNormalG.y, 0.0, 1.0);
  float ffPuddle = smoothstep(0.56, 0.80, ffMacro) * ffUp * uWetness;
  // Coupled rain wetness darkens absorbent soil/wood/turf surfaces smoothly
  diffuseColor.rgb *= (1.0 - (0.24 * uWetness + 0.14 * ffPuddle) * ffUp);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
  // Subtle roughness texture + wet-surface glossy sheen + specular AA
  float ffRoughVar = (ffNoise2(vCloudXZ * 3.4 + 9.2) - 0.5) * 0.10;
  float ffUpR = clamp(vWorldNormalG.y, 0.0, 1.0);
  float ffPuddleR = smoothstep(0.56, 0.80, ffNoise2(vCloudXZ * 0.22) * 0.65 + ffNoise2(vCloudXZ * 0.68 + 17.3) * 0.35) * ffUpR * uWetness;
  roughnessFactor = clamp(roughnessFactor + ffRoughVar - (0.34 * uWetness + 0.38 * ffPuddleR) * ffUpR, 0.08, 0.98);
  vec3 ffDNx = dFdx(vNormal);
  vec3 ffDNy = dFdy(vNormal);
  float ffSpecVar = max(dot(ffDNx, ffDNx), dot(ffDNy, ffDNy));
  roughnessFactor = clamp(sqrt(roughnessFactor * roughnessFactor + ffSpecVar * 0.35), 0.08, 0.98);`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
  reflectedLight.directDiffuse *= ffCloudFactor(vCloudXZ);`,
      );
  };
  return mat;
}
