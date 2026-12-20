import { computeHydrology, type HydrologyOptions, type HydrologyResult } from './hydrology';

const SYNC_CELL_LIMIT = 4096;

type WorkerResponse =
  | { type: 'result'; result: HydrologyResult }
  | { type: 'error'; message: string };

export interface ComputeHydrologyAsyncOptions extends HydrologyOptions {
  signal?: AbortSignal;
}

function abortError(): Error {
  const error = new Error('Hydrology calculation cancelled.');
  error.name = 'AbortError';
  return error;
}

/**
 * Compute terrain hydrology synchronously for small DEMs (`<= 4096` cells) or
 * environments without Web Workers, otherwise offload to `hydrology.worker.ts`
 * with abort support and deterministic cleanup.
 */
export function computeHydrologyAsync(
  dem: Float32Array,
  width: number,
  height: number,
  xStepM: number,
  yStepM: number,
  options: ComputeHydrologyAsyncOptions = {},
): Promise<HydrologyResult> {
  if (options.signal?.aborted) return Promise.reject(abortError());

  if (width * height <= SYNC_CELL_LIMIT || typeof Worker === 'undefined') {
    try {
      return Promise.resolve(
        computeHydrology(dem, width, height, xStepM, yStepM, {
          restrictionDepthCm: options.restrictionDepthCm,
        }),
      );
    } catch (error) {
      return Promise.reject(error);
    }
  }

  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./hydrology.worker.ts', import.meta.url), { type: 'module' });
    let settled = false;

    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      options.signal?.removeEventListener('abort', onAbort);
      worker.terminate();
      callback();
    };

    const onAbort = () => finish(() => reject(abortError()));
    options.signal?.addEventListener('abort', onAbort, { once: true });

    worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
      if (data.type === 'result') {
        finish(() => resolve(data.result));
      } else {
        finish(() => reject(new Error(data.message)));
      }
    };
    worker.onerror = (event) => finish(() => reject(new Error(event.message || 'Hydrology worker failed.')));

    // Clone the input buffer before transfer so the caller retains its DEM array.
    const demCopy = dem.slice();
    worker.postMessage(
      {
        type: 'run',
        dem: demCopy,
        width,
        height,
        xStepM,
        yStepM,
        restrictionDepthCm: options.restrictionDepthCm,
      },
      [demCopy.buffer],
    );
  });
}
