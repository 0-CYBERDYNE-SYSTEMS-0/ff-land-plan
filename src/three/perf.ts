import * as THREE from 'three';

export interface PerfHUD {
  visible: boolean;
  update: (renderer: THREE.WebGLRenderer, dt: number) => void;
  dispose: () => void;
}

/** Creates a lightweight FPS counter + draw-call display in the corner of the canvas. */
export function createPerfHUD(canvas: HTMLCanvasElement): PerfHUD {
  const container = document.createElement('div');
  container.id = 'ff-perf-hud';
  container.style.position = 'absolute';
  container.style.top = '64px';
  container.style.right = '12px';
  container.style.padding = '5px 10px';
  container.style.background = 'rgba(15, 23, 20, 0.66)';
  container.style.backdropFilter = 'blur(8px)';
  container.style.setProperty('-webkit-backdrop-filter', 'blur(8px)');
  container.style.border = '1px solid rgba(255, 255, 255, 0.14)';
  container.style.color = '#86efac';
  container.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
  container.style.fontSize = '10.5px';
  container.style.letterSpacing = '0.02em';
  container.style.lineHeight = '1.35';
  container.style.borderRadius = '9999px';
  container.style.pointerEvents = 'none';
  container.style.zIndex = '100';
  container.style.display = 'none';
  container.textContent = 'FPS: -- | Draws: --';

  const parent = canvas.parentElement;
  if (parent) {
    parent.style.position = 'relative';
    parent.appendChild(container);
  }

  let fps = 0;
  let frameCount = 0;
  let elapsed = 0;

  let visible = false;

  function update(renderer: THREE.WebGLRenderer, dt: number) {
    frameCount++;
    elapsed += dt;
    if (elapsed >= 1) {
      fps = Math.round(frameCount / elapsed);
      frameCount = 0;
      elapsed = 0;
    }

    const info = renderer.info;
    container.textContent = `FPS: ${fps} | Draws: ${info.render.calls} | Tris: ${info.render.triangles}`;
  }

  function dispose() {
    if (container.parentNode) container.parentNode.removeChild(container);
  }

  return {
    get visible() { return visible; },
    set visible(v: boolean) {
      visible = v;
      container.style.display = v ? 'block' : 'none';
    },
    update,
    dispose,
  };
}
