// Deliberate module-level singleton: there is exactly one 3D world per app,
// so a single input-mode flag is authoritative. Whatever captures input
// (e.g. flight, walk, or studio free-maneuver) must reset the mode on teardown.

export type InputMode = 'default' | 'flight' | 'walk' | 'studio';

let current: InputMode = 'default';

export function setInputMode(mode: InputMode): void {
  current = mode;
}

export function getInputMode(): InputMode {
  return current;
}

/** True only when pointer-locked flight/walk owns the entire keyboard. */
export function isInputCaptured(): boolean {
  return current === 'flight' || current === 'walk';
}

/** True when non-pointer-lock 3D Studio WASD/Q/E navigation owns movement keys. */
export function isStudioNavActive(): boolean {
  return current === 'studio';
}
