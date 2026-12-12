import * as THREE from 'three';
import CameraControls from 'camera-controls';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

export interface VisualMoodOptions {
  environmentIntensity?: number;
  bloomStrength?: number;
  vignetteStrength?: number;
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
  resetView: (opts?: { distance?: number }) => void;
}

/** Subtle display-space finishing pass: soft edge vignette + gentle vibrance polish. */
const CinemaGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uVignette: { value: 0.13 },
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
    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 col = tex.rgb;
      // Gentle vibrance boost (lifts muted midtones slightly without clipping saturated hues)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float sat = max(col.r, max(col.g, col.b)) - min(col.r, min(col.g, col.b));
      col = mix(vec3(luma), col, 1.0 + 0.06 * (1.0 - sat));
      // Soft photographic lens vignette
      vec2 centered = (vUv - 0.5) * vec2(1.15, 1.0);
      float vig = smoothstep(0.42, 1.06, length(centered));
      col *= 1.0 - vig * uVignette;
      gl_FragColor = vec4(col, tex.a);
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
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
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
  // (and multisampled RGBA16F renderbuffers). Framebuffers are initialized
  // lazily on first render, so probe upfront and fall back to direct rendering
  // when support is absent.
  const supportsFloatColorBuffer = renderer.extensions.has('EXT_color_buffer_float');

  // --- Procedural PBR Reflection Environment (PMREM) ----------------------
  // Gives greenhouse glass, brushed steel grow racks, reflective mylar, and
  // concrete warehouse floors believable ambient reflections at zero runtime cost.
  let envRT: THREE.WebGLRenderTarget | null = null;
  if (supportsFloatColorBuffer) {
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      envRT = pmrem.fromScene(roomEnv, 0.04);
      scene.environment = envRT.texture;
      scene.environmentIntensity = 0.42;
      roomEnv.dispose();
      pmrem.dispose();
    } catch {
      // Non-fatal fallback on constrained contexts
    }
  }

  // --- HDR Post-Processing (Selective UnrealBloom + ACES + Subtle Vignette)
  let composer: EffectComposer | null = null;
  let composerRT: THREE.WebGLRenderTarget | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let gradePass: ShaderPass | null = null;
  if (supportsFloatColorBuffer) {
    try {
      const pr = renderer.getPixelRatio();
      const samples = isSoftwareRenderer ? 0 : Math.min(4, renderer.capabilities.maxSamples);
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
      // Threshold > 0.96 in linear HDR space: diffuse grass/walls never bloom;
      // ONLY HDR LED bars, golden sun glints, water sparkles & dusk lanterns glow!
      bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, width), Math.max(1, height)),
        0.26,
        0.48,
        0.96,
      );
      composer.addPass(bloomPass);
      composer.addPass(new OutputPass());
      gradePass = new ShaderPass(CinemaGradeShader);
      composer.addPass(gradePass);
      renderer.info.autoReset = false;
    } catch {
      composer?.dispose();
      composerRT?.dispose();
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
  let disposed = false;
  const updateFns = new Set<(dt: number) => void>();
  let targetBounds: TargetBounds | null = null;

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
      const cy = Math.max(0, tmpTarget.y);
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
      composer.render();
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
    if (options.bloomStrength !== undefined && bloomPass) {
      bloomPass.strength = options.bloomStrength;
    }
    if (options.vignetteStrength !== undefined && gradePass) {
      gradePass.uniforms.uVignette!.value = options.vignetteStrength;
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
    cancelAnimationFrame(rafId);
    controls.dispose();
    if (composer) {
      bloomPass?.dispose();
      gradePass?.dispose();
      composer.dispose();
      composerRT?.dispose();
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
    resetView,
  };
}
