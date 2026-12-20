export type WindowAspect = 'north' | 'east' | 'south' | 'west';

function bounded(n: number | undefined, fallback: number, max: number, min = 0) {
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n!)) : fallback;
}

export function computeWindowLightDay(opts: {
  aspect: WindowAspect;
  latDeg: number;
  dayOfYear: number;
  outdoorDliMol: number;
  distanceFromWindowM: number;
  windowTransmittance?: number;
  curtainFactor?: number;
  supplementalPpfdUmol?: number;
  supplementalPhotoperiodH?: number;
}) {
  const lat = bounded(opts.latDeg, 0, 90, -90);
  const day = bounded(opts.dayOfYear, 81, 366, 1);
  const declination = 23.44 * Math.sin(2 * Math.PI * (day - 81) / 365);
  const noonAltitude = Math.max(0, 90 - Math.abs(lat - declination)) * Math.PI / 180;
  const facingSun = opts.aspect === (lat >= 0 ? 'south' : 'north');
  const side = opts.aspect === 'east' || opts.aspect === 'west';
  // Approximate vertical glazing exposure with a diffuse floor. Low winter
  // sun strikes equator-facing panes closer to normal incidence.
  const exposure = facingSun ? 0.56 + 0.34 * Math.cos(noonAltitude) : side ? 0.44 : 0.18;
  const distance = bounded(opts.distanceFromWindowM, 0, 1000);
  const viewFactor = 1 / (1 + (distance / 1.2) ** 2);
  const naturalWindowDliMol = bounded(opts.outdoorDliMol, 0, 100) * exposure * viewFactor
    * bounded(opts.windowTransmittance, 0.75, 1) * bounded(opts.curtainFactor, 1, 1);
  const supplementalDliMol = bounded(opts.supplementalPpfdUmol, 0, 10000)
    * bounded(opts.supplementalPhotoperiodH, 12, 24) * 0.0036;
  const totalDliMol = naturalWindowDliMol + supplementalDliMol;
  const lightClass: 'low' | 'medium' | 'bright-indirect' | 'direct-sun' =
    totalDliMol < 2 ? 'low' : totalDliMol < 5 ? 'medium' : totalDliMol < 12 ? 'bright-indirect' : 'direct-sun';
  // Integrate a half-sine daylight profile to estimate the window-only peak.
  const cosHour = -Math.tan(lat * Math.PI / 180) * Math.tan(declination * Math.PI / 180);
  const daylightH = Math.max(1, 24 * Math.acos(Math.max(-1, Math.min(1, cosHour))) / Math.PI);
  const peakWindowPpfdUmol = naturalWindowDliMol * 1e6 * Math.PI / (2 * daylightH * 3600);
  return { naturalWindowDliMol, supplementalDliMol, totalDliMol, lightClass, peakWindowPpfdUmol };
}
