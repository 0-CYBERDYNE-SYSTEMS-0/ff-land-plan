import * as THREE from 'three';
import CameraControls from 'camera-controls';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { loadDaylightHdri } from '@/three/pbrAssets';

export interface VisualMoodOptions {
  environmentIntensity?: number;
  exposure?: number;
  bloomStrength?: number;
  bloomThreshold?: number;
  bloomEnabled?: boolean;
  gradeEnabled?: boolean;
  vignetteStrength?: number;
  aoIntensity?: number;
}

/**
 * Half-resolution GTAO pass that excludes the sky dome and transparent/additive
 * surfaces (greenhouse glazing, light shafts, decals) from its normal/depth
 * pre-pass so contact ambient occlusion reaches cleanly through glass without
 * creating horizon barcodes or muddy sky rings.
 */
class SceneSafeGTAOPass extends GTAOPass {
  private _hiddenForGtao: THREE.Object3D[] = [];

  override setSize(width: number, height: number): void {
    super.setSize(
      Math.max(1, Math.floor(width * 0.5)),
      Math.max(1, Math.floor(height * 0.5)),
    );
  }

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
    deltaTime: number,
    maskActive: boolean,
  ): void {
    this._hiddenForGtao.length = 0;
    this.scene.traverse((obj) => {
      if (!obj.visible) return;
      if (
        obj.name === 'SkyDome' ||
        obj.name === 'MeadowGrassBlades' ||
        obj.name === 'MeadowWildflowers' ||
        obj.userData?.skipGtao === true
      ) {
        obj.visible = false;
        this._hiddenForGtao.push(obj);
        return;
      }
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mat = mesh.material;
      const isSkip = Array.isArray(mat)
        ? mat.every((m) => m.transparent || m.depthWrite === false || m.alphaTest > 0)
        : Boolean(mat && (mat.transparent || mat.depthWrite === false || mat.alphaTest > 0));
      if (isSkip) {
        obj.visible = false;
        this._hiddenForGtao.push(obj);
      }
    });
    try {
      super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
    } finally {
      for (let i = 0; i < this._hiddenForGtao.length; i++) {
        this._hiddenForGtao[i]!.visible = true;
      }
      this._hiddenForGtao.length = 0;
    }
  }
}

export interface Engine {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: CameraControls;
  canvas: HTMLCanvasElement;
  /** True when backed by a software WebGL rasterizer (e.g. SwiftShader/llvmpipe). */
  isSoftwareRenderer: boolean;
  addUpdate: (fn: (dt: number) => void) => void;
  removeUpdate: (fn: (dt: number) => void) => void;
  dispose: () => void;
  resize: (width: number, height: number) => void;
  setBounds: (options: { minDistance?: number; maxDistance?: number; maxPolarAngle?: number }) => void;
  setClip: (options: { near?: number; far?: number }) => void;
  setFov: (fovDeg: number) => void;
  setTargetBounds: (bounds: { minX: number; maxX: number; minZ: number; maxZ: number } | null) => void;
  setVisualMood: (options: VisualMoodOptions) => void;
  /** Re-bake a throttled sun-stripped PMREM environment map from the live sky + cloud
   *  materials so puddles, pond water, glass, and metal reflect real weather skies.
   *  Safe no-op on Safari/iOS WebKit & software renderers (keeps HDRI / RoomEnvironment). */
  syncDynamicSkyIBL: (
    skyMaterial: THREE.ShaderMaterial,
    cloudMaterial: THREE.ShaderMaterial | null,
    signature: string,
    midCloudMaterial?: THREE.ShaderMaterial | null,
  ) => void;
  resetView: (opts?: { distance?: number }) => void;
}

/** Build a dark-neutral indoor studio/bay PMREM scene (low overhead strips +
 *  subtle warm-ivory rack bounce, zero outdoor sky sun) for sealed facilities. */
function buildSealedIndoorPmremScene(): { scene: THREE.Scene; dispose: () => void } {
  const s = new THREE.Scene();
  s.background = new THREE.Color('#0c1016');
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  const addPanel = (
    w: number, h: number, d: number,
    px: number, py: number, pz: number,
    color: THREE.ColorRepresentation, intensity = 1.0,
  ) => {
    const g = new THREE.BoxGeometry(w, h, d);
    const c = new THREE.Color(color).multiplyScalar(intensity);
    const m = new THREE.MeshBasicMaterial({ color: c, toneMapped: false });
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(px, py, pz);
    s.add(mesh);
    geos.push(g);
    mats.push(m);
  };

  // Matte enclosure envelope (dark slate walls/ceiling + satin concrete floor)
  addPanel(24, 0.2, 24, 0, -4.5, 0, '#1f242c', 1.0);
  addPanel(24, 0.2, 24, 0, 5.5, 0, '#141922', 1.0);
  addPanel(0.2, 10, 24, -12, 0.5, 0, '#171c26', 1.0);
  addPanel(0.2, 10, 24, 12, 0.5, 0, '#171c26', 1.0);
  addPanel(24, 10, 0.2, 0, 0.5, -12, '#171c26', 1.0);
  addPanel(24, 10, 0.2, 0, 0.5, 12, '#171c26', 1.0);

  // Soft overhead high-bay LED strip banks (neutral cool-daylight + warm fill)
  for (const x of [-4.5, 0, 4.5]) {
    addPanel(0.75, 0.12, 10.0, x, 4.9, 0, '#f2f7ff', 1.9);
  }
  // Subtle full-spectrum horticultural rack-face bounce along side bays
  addPanel(0.18, 2.2, 8.5, -8.8, 0.6, 0, '#ffe8dc', 0.95);
  addPanel(0.18, 2.2, 8.5, 8.8, 0.6, 0, '#e8f4ff', 0.85);

  return {
    scene: s,
    dispose: () => {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}

/** Display-space finishing pass: converts sRGB -> linear before applying an
 *  AgX Punchy-style contrast/toe lift, gamut-limited linear saturation (~1.16),
 *  and optical linear cos-4 lens vignette, then re-encodes sRGB cleanly. */
const CinemaGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uVignette: { value: 0.08 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uVignette;
    varying vec2 vUv;

    vec3 srgbToLinear(vec3 s) {
      vec3 lo = s / 12.92;
      vec3 hi = pow((s + 0.055) / 1.055, vec3(2.4));
      return mix(lo, hi, step(vec3(0.04045), s));
    }

    vec3 linearToSrgb(vec3 l) {
      vec3 lo = l * 12.92;
      vec3 hi = 1.055 * pow(max(l, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
      return mix(lo, hi, step(vec3(0.0031308), l));
    }

    vec3 saturateInGamut(vec3 c, float amount) {
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      vec3 d = c - vec3(l);
      vec3 up = (vec3(1.0) - vec3(l)) / max(d, vec3(1e-5));
      vec3 dn = vec3(l) / max(-d, vec3(1e-5));
      float lim = min(min(min(up.x, up.y), up.z), min(min(dn.x, dn.y), dn.z));
      float k = min(amount, max(lim, 1.0));
      return clamp(vec3(l) + d * k, 0.0, 1.0);
    }

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 lin = srgbToLinear(clamp(tex.rgb, 0.0, 1.0));
      // Gentle AgX Punchy power/slope lift in linear space (keeps overcast midtones luminous without crushing shadows)
      vec3 punched = pow(max(lin, vec3(0.0)), vec3(1.03)) * 1.055;
      lin = saturateInGamut(clamp(punched, 0.0, 1.0), 1.14);
      // Soft optical lens vignette applied in linear exposure space
      vec2 centered = (vUv - 0.5) * vec2(1.10, 1.0);
      float vig = smoothstep(0.52, 1.18, length(centered));
      lin *= 1.0 - vig * uVignette;
      vec3 outCol = clamp(linearToSrgb(clamp(lin, 0.0, 1.0)), 0.0, 1.0);
      gl_FragColor = vec4(outCol, tex.a);
    }
  `,
};

interface TargetBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

// Hoisted scratch for the per-frame target clamp — no allocation in animate().
const tmpTarget = new THREE.Vector3();
const TARGET_CLAMP_EPSILON = 1e-4;

/**
 * Two-mode mouse remap. Select tool (enabled): left=ROTATE, right=TRUCK.
 * Paint tools (disabled): the stroke owns the left drag (left=NONE) and the
 * camera stays reachable mid-paint via right=ROTATE. One-finger touch follows
 * the same boolean so painting gestures are never hijacked by the camera.
 */
export function setEngineOrbitEnabled(engine: Engine, enabled: boolean): void {
  engine.controls.mouseButtons.left = enabled ? CameraControls.ACTION.ROTATE : CameraControls.ACTION.NONE;
  engine.controls.mouseButtons.right = enabled ? CameraControls.ACTION.TRUCK : CameraControls.ACTION.ROTATE;
  engine.controls.touches.one = enabled ? CameraControls.ACTION.TOUCH_ROTATE : CameraControls.ACTION.NONE;
}

/**
 * Create a three.js engine with camera-controls, lights, and a rAF loop.
 *
 * @param canvas - The canvas element to render into.
 * @param theme  - 'light' or 'dark' to set the scene background.
 */
export function createEngine(canvas: HTMLCanvasElement, theme: 'light' | 'dark'): Engine {
  // --- Renderer -----------------------------------------------------------
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  let isSoftwareRenderer = false;
  try {
    const gl = renderer.getContext();
    let rendererStr = String(gl.getParameter(gl.RENDERER) ?? '');
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      const unmasked = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
      if (unmasked) rendererStr += ` ${String(unmasked)}`;
    }
    isSoftwareRenderer = /swiftshader|llvmpipe|mesa offscreen|software/i.test(rendererStr);
  } catch {
    // non-fatal — assume hardware GPU
  }

  // Initial size (caller should resize immediately after creation).
  const width = canvas.clientWidth || 1;
  const height = canvas.clientHeight || 1;
  renderer.setSize(width, height);

  // --- Camera -------------------------------------------------------------
  const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 500);

  // --- Scene --------------------------------------------------------------
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(theme === 'dark' ? '#1a1f2e' : '#e8f4f8');

  // WebGL2 requires EXT_color_buffer_float for HalfFloatType render targets
  // (and multisampled RGBA16F renderbuffers). On WebKit/Safari, GTAOPass's
  // HalfFloat + DepthStencil FBO or multisampled HalfFloat composer targets
  // can fail silently with INVALID_FRAMEBUFFER_OPERATION, so probe support
  // conservatively and fall back gracefully on the first render if a GL error occurs.
  const supportsFloatColorBuffer = renderer.extensions.has('EXT_color_buffer_float');
  const isSafari = typeof navigator !== 'undefined' &&
    /safari/i.test(navigator.userAgent) &&
    !/chrome|chromium|crios|android/i.test(navigator.userAgent);
  const isMobileTouch = typeof navigator !== 'undefined' &&
    /iphone|ipad|ipod|android/i.test(navigator.userAgent);

  // --- PBR Reflection Environment (PMREM: immediate RoomEnvironment fallback,
  // asynchronously upgraded to CC0 Poly Haven daylight HDRI, and on hardware
  // desktop GPUs dynamically re-baked from the sun-stripped sky + cloud dome) -
  let envRT: THREE.WebGLRenderTarget | null = null;
  let sealedEnvRT: THREE.WebGLRenderTarget | null = null;
  let hdriBaseRT: THREE.WebGLRenderTarget | null = null;
  let dynEnvRT: THREE.WebGLRenderTarget | null = null;
  let dynPmremGen: THREE.PMREMGenerator | null = null;
  let dynPmremScene: THREE.Scene | null = null;
  let dynSkyMesh: THREE.Mesh | null = null;
  let dynMidCloudMesh: THREE.Mesh | null = null;
  let dynCloudMesh: THREE.Mesh | null = null;
  let lastDynamicSig = '';
  let lastDynamicBakeMs = 0;
  let cancelHdriLoad: (() => void) | null = null;
  let disposed = false;
  if (supportsFloatColorBuffer) {
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      envRT = pmrem.fromScene(roomEnv, 0.04);
      scene.environment = envRT.texture;
      scene.environmentIntensity = 0.30;
      roomEnv.dispose();
      const sealedRoom = buildSealedIndoorPmremScene();
      sealedEnvRT = pmrem.fromScene(sealedRoom.scene, 0.05);
      sealedRoom.dispose();
      pmrem.dispose();
    } catch {
      // Non-fatal fallback on constrained contexts
    }
    cancelHdriLoad = loadDaylightHdri(renderer, (hdriTex, hdriRT) => {
      if (disposed) {
        hdriRT.dispose();
        return;
      }
      const prevHdri = hdriBaseRT;
      hdriBaseRT = hdriRT;
      if (!dynEnvRT && lastDynamicSig !== 'sealed') {
        const prevEnv = envRT;
        envRT = null;
        scene.environment = hdriTex;
        prevEnv?.dispose();
      }
      prevHdri?.dispose();
    });
  }

  function syncDynamicSkyIBL(
    skyMaterial: THREE.ShaderMaterial,
    cloudMaterial: THREE.ShaderMaterial | null,
    signature: string,
    midCloudMaterial: THREE.ShaderMaterial | null = null,
  ): void {
    if (disposed || !supportsFloatColorBuffer) return;
    if (signature === 'sealed') {
      // Bind dark-neutral indoor studio/bay PMREM on ALL platforms (even Safari/mobile/software)
      // so sealed facilities never reflect an outdoor sky or solar disc.
      const indoorTex = sealedEnvRT?.texture ?? envRT?.texture ?? null;
      if (indoorTex && scene.environment !== indoorTex) {
        scene.environment = indoorTex;
      }
      lastDynamicSig = 'sealed';
      return;
    }
    if (lastDynamicSig === 'sealed') {
      // Leaving a sealed facility: immediately restore outdoor IBL on all platforms
      // (including Safari/mobile/software and within the hardware rebake throttle)
      // and clear the 'sealed' marker so pending async HDRI upgrades can install.
      const outdoorTex = dynEnvRT?.texture ?? hdriBaseRT?.texture ?? envRT?.texture ?? null;
      if (outdoorTex && scene.environment !== outdoorTex) {
        scene.environment = outdoorTex;
      }
      lastDynamicSig = '';
    }
    if (isSoftwareRenderer || isSafari || isMobileTouch) return;
    const now = performance.now();
    if (signature === lastDynamicSig) return;
    if (lastDynamicBakeMs > 0 && now - lastDynamicBakeMs < 900) return;

    try {
      if (!dynPmremGen) {
        dynPmremGen = new THREE.PMREMGenerator(renderer);
        dynPmremGen.compileCubemapShader();
      }
      if (!dynPmremScene) {
        dynPmremScene = new THREE.Scene();
        dynSkyMesh = new THREE.Mesh(new THREE.SphereGeometry(20, 24, 14), skyMaterial);
        dynPmremScene.add(dynSkyMesh);
        if (midCloudMaterial) {
          const mGeo = new THREE.SphereGeometry(19, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.53);
          mGeo.scale(1, 0.54, 1);
          dynMidCloudMesh = new THREE.Mesh(mGeo, midCloudMaterial);
          dynPmremScene.add(dynMidCloudMesh);
        }
        if (cloudMaterial) {
          const cGeo = new THREE.SphereGeometry(18, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.53);
          cGeo.scale(1, 0.51, 1);
          dynCloudMesh = new THREE.Mesh(cGeo, cloudMaterial);
          dynPmremScene.add(dynCloudMesh);
        }
      } else {
        if (dynSkyMesh && dynSkyMesh.material !== skyMaterial) dynSkyMesh.material = skyMaterial;
        if (dynMidCloudMesh && midCloudMaterial && dynMidCloudMesh.material !== midCloudMaterial) {
          dynMidCloudMesh.material = midCloudMaterial;
        }
        if (dynCloudMesh && cloudMaterial && dynCloudMesh.material !== cloudMaterial) dynCloudMesh.material = cloudMaterial;
      }

      // Strip BOTH the physical solar disc AND Mie aureole/twilight glow during PMREM
      // baking so reflections match live weather skies with ZERO shadowless second sun!
      const showSunUniform = skyMaterial.uniforms.uShowSunDisc;
      const stripGlowUniform = skyMaterial.uniforms.uStripSolarGlow;
      const prevShowSun = showSunUniform ? showSunUniform.value : 1.0;
      const prevStripGlow = stripGlowUniform ? stripGlowUniform.value : 0.0;
      if (showSunUniform) showSunUniform.value = 0.0;
      if (stripGlowUniform) stripGlowUniform.value = 1.0;
      const nextRT = dynPmremGen.fromScene(dynPmremScene, 0.02, 0.1, 100);
      if (showSunUniform) showSunUniform.value = prevShowSun;
      if (stripGlowUniform) stripGlowUniform.value = prevStripGlow;

      const prevDyn = dynEnvRT;
      dynEnvRT = nextRT;
      scene.environment = nextRT.texture;
      prevDyn?.dispose();
      if (envRT) {
        envRT.dispose();
        envRT = null;
      }
      lastDynamicSig = signature;
      lastDynamicBakeMs = now;
    } catch {
      // Non-fatal — keep HDRI / RoomEnvironment
    }
  }

  // --- HDR Post-Processing (Contact GTAO + Selective UnrealBloom + AgX + Grade)
  let composer: EffectComposer | null = null;
  let composerRT: THREE.WebGLRenderTarget | null = null;
  let gtaoPass: SceneSafeGTAOPass | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let gradePass: ShaderPass | null = null;
  if (supportsFloatColorBuffer) {
    try {
      const pr = renderer.getPixelRatio();
      const samples = (isSoftwareRenderer || isSafari || isMobileTouch)
        ? 0
        : Math.min(4, renderer.capabilities.maxSamples);
      composerRT = new THREE.WebGLRenderTarget(
        Math.max(1, Math.floor(width * pr)),
        Math.max(1, Math.floor(height * pr)),
        {
          type: THREE.HalfFloatType,
          samples,
        },
      );
      composer = new EffectComposer(renderer, composerRT);
      composer.setPixelRatio(pr);
      composer.setSize(width, height);
      composer.addPass(new RenderPass(scene, camera));
      // Hardware-only half-res contact GTAO for grounded bed corners, bench legs,
      // rack shelves, and crop bases (skipped on software rasterizers & Safari/iOS
      // WebKit where HalfFloat+DepthStencil FBOs can fail silently).
      if (!isSoftwareRenderer && !isSafari && !isMobileTouch) {
        gtaoPass = new SceneSafeGTAOPass(
          scene,
          camera,
          Math.max(1, Math.floor(width * pr * 0.5)),
          Math.max(1, Math.floor(height * pr * 0.5)),
        );
        gtaoPass.updateGtaoMaterial({
          radius: 0.56,
          distanceExponent: 1.9,
          thickness: 0.85,
          scale: 1.0,
          samples: 12,
          distanceFallOff: 1.0,
        });
        gtaoPass.updatePdMaterial({
          lumaPhi: 10,
          depthPhi: 2,
          normalPhi: 3,
          radius: 4,
          radiusExponent: 2,
          rings: 2,
          samples: 12,
        });
        gtaoPass.output = GTAOPass.OUTPUT.Default;
        gtaoPass.blendIntensity = 0.54;
        composer.addPass(gtaoPass);
      }
      // Threshold > 1.02 in linear HDR space: diffuse grass/walls never bloom;
      // ONLY HDR LED bars, golden sun glints, water sparkles & dusk lanterns glow!
      bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, width), Math.max(1, height)),
        0.18,
        0.42,
        1.02,
      );
      composer.addPass(bloomPass);
      composer.addPass(new OutputPass());
      gradePass = new ShaderPass(CinemaGradeShader);
      composer.addPass(gradePass);
      renderer.info.autoReset = false;
    } catch {
      renderer.setRenderTarget(null);
      gtaoPass?.dispose();
      composer?.dispose();
      composerRT?.dispose();
      gtaoPass = null;
      composer = null;
      composerRT = null;
      bloomPass = null;
      gradePass = null;
      renderer.info.autoReset = true;
    }
  }

  // --- Lights -------------------------------------------------------------
  // Ambient + subtle sky/earth hemisphere bounce only. THE directional sun is
  // owned by createSky() (time-driven); engine deliberately adds NO static
  // directional so there is exactly one sun in the scene.
  const ambientLight = new THREE.AmbientLight(0xffffff, 0.45);
  scene.add(ambientLight);
  const hemiLight = new THREE.HemisphereLight(0xcfe8ff, 0x6b563c, 0.35);
  hemiLight.name = 'HemiBounce';
  scene.add(hemiLight);

  // --- Controls -----------------------------------------------------------
  CameraControls.install({ THREE });
  const controls = new CameraControls(camera, canvas);
  controls.mouseButtons.left = CameraControls.ACTION.ROTATE;
  controls.mouseButtons.right = CameraControls.ACTION.TRUCK;
  controls.touches.one = CameraControls.ACTION.TOUCH_ROTATE;
  controls.touches.two = CameraControls.ACTION.TOUCH_ZOOM_TRUCK;
  // Dampen the wheel dolly: one notch used to jump the camera inside
  // structures, after which orbit/Fit could not recover (target inside
  // geometry). Slower dolly + smooth damping keeps zooms readable.
  // dollyToCursor stays FALSE: cursor-targeted dolly re-introduces that
  // camera-inside-geometry regression; setTargetBounds + the per-frame clamp
  // below are the guardrail for truck/rotate instead.
  controls.dollyToCursor = false;
  controls.smoothTime = 0.25;

  // --- rAF loop -----------------------------------------------------------
  const timer = new THREE.Timer();
  let rafId = 0;
  const updateFns = new Set<(dt: number) => void>();
  let targetBounds: TargetBounds | null = null;

  let composerVerified = false;

  function disableComposerFallback(): void {
    if (!composer) return;
    // Restore default canvas framebuffer before disposing offscreen FBOs so a
    // direct fallback render never writes into a stale/disposed render target.
    renderer.setRenderTarget(null);
    gtaoPass?.dispose();
    bloomPass?.dispose();
    gradePass?.dispose();
    composer.dispose();
    composerRT?.dispose();
    gtaoPass = null;
    bloomPass = null;
    gradePass = null;
    composer = null;
    composerRT = null;
    renderer.info.autoReset = true;
  }

  function animate() {
    if (disposed) return;
    rafId = requestAnimationFrame(animate);

    timer.update();
    const delta = timer.getDelta();
    controls.update(delta);
    // Target clamp guardrail. Skipped while flight owns the camera:
    // controls.enabled is false then, and flight.ts clamps via its own bounds.
    if (controls.enabled && targetBounds) {
      controls.getTarget(tmpTarget);
      const cx = Math.min(targetBounds.maxX, Math.max(targetBounds.minX, tmpTarget.x));
      const cy = Math.max(0.24, tmpTarget.y);
      const cz = Math.min(targetBounds.maxZ, Math.max(targetBounds.minZ, tmpTarget.z));
      if (
        Math.abs(cx - tmpTarget.x) > TARGET_CLAMP_EPSILON ||
        Math.abs(cy - tmpTarget.y) > TARGET_CLAMP_EPSILON ||
        Math.abs(cz - tmpTarget.z) > TARGET_CLAMP_EPSILON
      ) {
        controls.setTarget(cx, cy, cz, false);
      }
      // No direct camera.position floor here: controls.update() rewrites the
      // camera from its internal spherical each frame, so a one-frame write
      // never accumulates. The below-ground floor is owned by maxPolarAngle /
      // minDistance in World3D's setBounds.
    }
    for (const fn of updateFns) fn(delta);
    if (composer) {
      renderer.info.reset();
      try {
        const gl = !composerVerified ? renderer.getContext() : null;
        if (gl) {
          // Clear any stale GL errors before probing the first composer pass
          while (gl.getError() !== gl.NO_ERROR) { /* drain */ }
        }
        composer.render();
        if (gl) {
          const glErr = gl.getError();
          composerVerified = true;
          if (glErr === gl.INVALID_FRAMEBUFFER_OPERATION) {
            disableComposerFallback();
            renderer.render(scene, camera);
          }
        }
      } catch {
        disableComposerFallback();
        renderer.render(scene, camera);
      }
    } else {
      renderer.render(scene, camera);
    }
  }

  animate();

  // --- Resize handler -----------------------------------------------------
  function resize(newWidth: number, newHeight: number) {
    renderer.setSize(newWidth, newHeight);
    camera.aspect = newWidth / newHeight;
    camera.updateProjectionMatrix();
    if (composer) {
      composer.setSize(newWidth, newHeight);
      bloomPass?.resolution.set(Math.max(1, newWidth), Math.max(1, newHeight));
    }
  }

  function setVisualMood(options: VisualMoodOptions) {
    if (options.environmentIntensity !== undefined) {
      scene.environmentIntensity = options.environmentIntensity;
    }
    if (options.exposure !== undefined) {
      renderer.toneMappingExposure = options.exposure;
    }
    if (options.bloomStrength !== undefined && bloomPass) {
      bloomPass.strength = options.bloomStrength;
    }
    if (options.bloomThreshold !== undefined && bloomPass) {
      bloomPass.threshold = options.bloomThreshold;
    }
    if (options.bloomEnabled !== undefined && bloomPass) {
      bloomPass.enabled = options.bloomEnabled;
    }
    if (options.gradeEnabled !== undefined && gradePass) {
      gradePass.enabled = options.gradeEnabled;
    }
    if (options.vignetteStrength !== undefined && gradePass) {
      gradePass.uniforms.uVignette!.value = options.vignetteStrength;
    }
    if (options.aoIntensity !== undefined && gtaoPass) {
      gtaoPass.blendIntensity = options.aoIntensity;
    }
  }

  // --- Camera bounds ------------------------------------------------------
  function setBounds(options: { minDistance?: number; maxDistance?: number; maxPolarAngle?: number }) {
    if (options.minDistance !== undefined) controls.minDistance = options.minDistance;
    if (options.maxDistance !== undefined) controls.maxDistance = options.maxDistance;
    if (options.maxPolarAngle !== undefined) controls.maxPolarAngle = options.maxPolarAngle;
    controls.update(0);
  }

  // World-rect guardrail consumed by the animate() clamp; null disables it.
  function setTargetBounds(bounds: TargetBounds | null) {
    targetBounds = bounds;
  }

  // Near/far clip planes. Enclosed environments pull the near plane in (10 cm
  // voxels read up close) while far stays past the 200 m sky dome, so sky,
  // clouds and moon never get clipped.
  function setClip(options: { near?: number; far?: number }) {
    let changed = false;
    if (options.near !== undefined && options.near !== camera.near) {
      camera.near = options.near;
      changed = true;
    }
    if (options.far !== undefined && options.far !== camera.far) {
      camera.far = options.far;
      changed = true;
    }
    if (changed) camera.updateProjectionMatrix();
  }

  function setFov(fovDeg: number) {
    if (Number.isFinite(fovDeg) && fovDeg > 10 && fovDeg < 120 && Math.abs(camera.fov - fovDeg) > 1e-3) {
      camera.fov = fovDeg;
      camera.updateProjectionMatrix();
    }
  }

  // Escape hatch when the camera ends up inside geometry: restore the default
  // isometric framing around the world origin.
  function resetView(opts?: { distance?: number }) {
    const d = opts?.distance ?? 12;
    controls.setPosition(d * 0.7, d * 0.5, d * 0.7, false);
    controls.setTarget(0, 0, 0, false);
    controls.azimuthAngle = Math.PI / 4;
    controls.polarAngle = Math.PI / 3.5;
    controls.distance = d;
    controls.update(0);
  }

  // --- Dispose ------------------------------------------------------------
  function dispose() {
    disposed = true;
    cancelHdriLoad?.();
    cancelHdriLoad = null;
    cancelAnimationFrame(rafId);
    controls.dispose();
    if (composer) {
      gtaoPass?.dispose();
      bloomPass?.dispose();
      gradePass?.dispose();
      composer.dispose();
      composerRT?.dispose();
    }
    if (dynSkyMesh) {
      dynSkyMesh.geometry.dispose();
      dynSkyMesh = null;
    }
    if (dynMidCloudMesh) {
      dynMidCloudMesh.geometry.dispose();
      dynMidCloudMesh = null;
    }
    if (dynCloudMesh) {
      dynCloudMesh.geometry.dispose();
      dynCloudMesh = null;
    }
    dynPmremGen?.dispose();
    dynPmremGen = null;
    dynPmremScene = null;
    if (dynEnvRT) {
      scene.environment = null;
      dynEnvRT.dispose();
      dynEnvRT = null;
    }
    if (sealedEnvRT) {
      scene.environment = null;
      sealedEnvRT.dispose();
      sealedEnvRT = null;
    }
    if (hdriBaseRT) {
      scene.environment = null;
      hdriBaseRT.dispose();
      hdriBaseRT = null;
    }
    if (envRT) {
      scene.environment = null;
      envRT.dispose();
    }
    renderer.dispose();

    // Remove any remaining event listeners camera-controls may have attached.
    // The controls.dispose() call above removes most, but we also clear the
    // canvas reference to be safe.
    renderer.forceContextLoss();
  }

  return {
    renderer,
    scene,
    camera,
    controls,
    canvas,
    isSoftwareRenderer,
    addUpdate: (fn) => { updateFns.add(fn); },
    removeUpdate: (fn) => { updateFns.delete(fn); },
    dispose,
    resize,
    setBounds,
    setClip,
    setFov,
    setTargetBounds,
    setVisualMood,
    syncDynamicSkyIBL,
    resetView,
  };
}
