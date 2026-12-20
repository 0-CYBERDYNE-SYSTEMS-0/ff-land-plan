import { computeHydrology, type HydrologyResult } from './hydrology';

interface RunRequest {
  type: 'run';
  dem: Float32Array;
  width: number;
  height: number;
  xStepM: number;
  yStepM: number;
  restrictionDepthCm?: number | null;
}

type WorkerResponse =
  | { type: 'result'; result: HydrologyResult }
  | { type: 'error'; message: string };

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<RunRequest>) => void) | null;
  postMessage: (message: WorkerResponse, transfer?: Transferable[]) => void;
};

workerScope.onmessage = ({ data }) => {
  if (data.type !== 'run') return;
  try {
    const result = computeHydrology(
      data.dem,
      data.width,
      data.height,
      data.xStepM,
      data.yStepM,
      { restrictionDepthCm: data.restrictionDepthCm },
    );
    const transfer: Transferable[] = [
      result.slopeDeg.buffer,
      result.aspectDeg.buffer,
      result.flowAreaM2.buffer,
      result.twi.buffer,
      result.twiPct.buffer,
      result.pondingDepthM.buffer,
      result.relElev01.buffer,
    ];
    if (result.seepScore) transfer.push(result.seepScore.buffer);
    workerScope.postMessage({ type: 'result', result }, transfer);
  } catch (error) {
    workerScope.postMessage({
      type: 'error',
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
