/**
 * Surface-aware procedural weather audio atmosphere using Web Audio API.
 *
 * Synthesizes 100% asset-free soundscapes coupled to the live weather state:
 *  - Gusting wind with dynamic bandpass formant modulation
 *  - Surface-aware rainfall acoustics: soft soil patter outdoors vs resonant glass
 *    drumming in greenhouses vs taut poly-film hum in hoophouses vs deep muffled
 *    metal-roof thrum inside warehouses/containers
 *  - Distance-delayed thunder crack + sub-bass roll triggered by lightning strikes
 *  - Weather/time/temperature-gated dawn/daytime birds (silenced at night, in
 *    freezing winter, or during storms) + warm-night crickets.
 */
import type { AcousticRoofSurface } from '@/lib/weather/enclosure';
import type { PrecipKind } from '@/lib/weather/canonical';

export interface AudioAtmosphere {
  start: () => void;
  stop: () => void;
  updateParams: (params: AudioParams) => void;
  triggerThunder: (distanceM: number, intensity?: number) => void;
  dispose: () => void;
}

export interface AudioParams {
  windSpeed: number; // km/h (0-100)
  precipMm: number; // mm/h (0-50)
  tempC: number;
  gustiness01?: number;
  precipKind?: PrecipKind;
  acousticSurface?: AcousticRoofSurface;
  rainMuffleFactor?: number;
  isNight?: boolean;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createAudioAtmosphere(): AudioAtmosphere {
  let ctx: AudioContext | null = null;
  let running = false;

  let masterGain: GainNode | null = null;
  let windNode: AudioBufferSourceNode | null = null;
  let windGain: GainNode | null = null;
  let windFilter: BiquadFilterNode | null = null;
  let rainNode: AudioBufferSourceNode | null = null;
  let rainGain: GainNode | null = null;
  let rainFilter: BiquadFilterNode | null = null;
  let birdNode: OscillatorNode | null = null;
  let birdGain: GainNode | null = null;
  let noiseBufLong: AudioBuffer | null = null;

  const rng = mulberry32(0x7a12f4c1);
  let currentParams: AudioParams = { windSpeed: 0, precipMm: 0, tempC: 15 };
  let chirpTimeout: ReturnType<typeof setTimeout> | null = null;
  const thunderTimers = new Set<ReturnType<typeof setTimeout>>();

  function createNoiseBuffer(duration: number, pinkTilt = false): AudioBuffer {
    const sampleRate = ctx!.sampleRate;
    const length = Math.floor(sampleRate * duration);
    const buffer = ctx!.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = rng() * 2 - 1;
      if (pinkTilt) {
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.08) * 2.2));
      } else {
        data[i] = white;
      }
    }
    return buffer;
  }

  function start(): void {
    if (running) return;
    ctx = new AudioContext();
    masterGain = ctx.createGain();
    masterGain.gain.value = 0.30;
    masterGain.connect(ctx.destination);
    running = true;

    noiseBufLong = createNoiseBuffer(4, true);

    // Wind: pink-tilted noise through dynamic resonant lowpass formant
    windNode = ctx.createBufferSource();
    windNode.buffer = noiseBufLong;
    windNode.loop = true;
    windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 280;
    windFilter.Q.value = 1.4;
    windGain = ctx.createGain();
    windGain.gain.value = 0;
    windNode.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(masterGain);
    windNode.start();

    // Rain: white noise shaped by surface-aware resonant filter (soil / glass / poly / metal)
    const rainBuf = createNoiseBuffer(2.5, false);
    rainNode = ctx.createBufferSource();
    rainNode.buffer = rainBuf;
    rainNode.loop = true;
    rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'lowpass';
    rainFilter.frequency.value = 900;
    rainFilter.Q.value = 0.7;
    rainGain = ctx.createGain();
    rainGain.gain.value = 0;
    rainNode.connect(rainFilter);
    rainFilter.connect(rainGain);
    rainGain.connect(masterGain);
    rainNode.start();

    // Birds: soft frequency-swept daytime/fair-weather chirps
    birdNode = ctx.createOscillator();
    birdGain = ctx.createGain();
    birdGain.gain.value = 0;
    birdNode.type = 'sine';
    birdNode.frequency.value = 2100;
    birdNode.connect(birdGain);
    birdGain.connect(masterGain);
    birdNode.start();

    scheduleChirps();
    updateParams(currentParams);
  }

  function scheduleChirps(): void {
    if (!running || !birdNode || !birdGain || !ctx) return;
    const nextDelay = 2.5 + rng() * 6.5;
    chirpTimeout = setTimeout(() => {
      if (!running || !birdNode || !birdGain || !ctx) return;
      const p = currentParams;
      const outdoorQuiet =
        !p.isNight &&
        p.tempC > 4 &&
        p.precipMm < 1.2 &&
        p.windSpeed < 34 &&
        (p.acousticSurface === undefined || p.acousticSurface === 'soil' || p.acousticSurface === 'glass');
      if (outdoorQuiet) {
        const now = ctx.currentTime;
        const startHz = 1600 + rng() * 1400;
        birdNode.frequency.setValueAtTime(startHz, now);
        birdNode.frequency.exponentialRampToValueAtTime(startHz * (0.72 + rng() * 0.65), now + 0.11);
        const vol = p.acousticSurface === 'glass' ? 0.012 : 0.026;
        birdGain.gain.setValueAtTime(0, now);
        birdGain.gain.linearRampToValueAtTime(vol, now + 0.02);
        birdGain.gain.linearRampToValueAtTime(0, now + 0.16);
      }
      scheduleChirps();
    }, nextDelay * 1000);
  }

  function triggerThunder(distanceM: number, intensity = 0.85): void {
    if (!running || !ctx || !masterGain || !noiseBufLong) return;
    const delayMs = Math.max(120, Math.min(6000, (distanceM / 343) * 1000));
    const timer = setTimeout(() => {
      thunderTimers.delete(timer);
      if (!running || !ctx || !masterGain || !noiseBufLong) return;
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = noiseBufLong;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      // Close strikes have sharp high-mid crack; distant strikes are pure sub-bass roll
      const prox = Math.max(0.15, 1 - distanceM / 1800);
      lp.frequency.setValueAtTime(140 + prox * 520, now);
      lp.frequency.exponentialRampToValueAtTime(65, now + 2.6);
      const gain = ctx.createGain();
      const peak = Math.min(0.45, 0.18 + prox * 0.28) * intensity * (currentParams.rainMuffleFactor ?? 1);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peak, now + 0.06);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 3.1);
      src.connect(lp);
      lp.connect(gain);
      gain.connect(masterGain);
      src.start(now);
      src.stop(now + 3.2);
    }, delayMs);
    thunderTimers.add(timer);
  }

  function updateParams(params: AudioParams): void {
    currentParams = params;
    if (!ctx || !running) return;
    const now = ctx.currentTime;
    const ramp = 0.8;
    const muffle = params.rainMuffleFactor ?? 1.0;

    if (windGain && windFilter) {
      const gust = 1 + (params.gustiness01 ?? 0) * 0.35;
      const windVol = Math.min(params.windSpeed / 55, 1) * 0.16 * gust * Math.max(0.25, muffle);
      windGain.gain.linearRampToValueAtTime(windVol, now + ramp);
      windFilter.frequency.linearRampToValueAtTime(220 + Math.min(params.windSpeed, 65) * 7.5, now + ramp);
    }

    if (rainGain && rainFilter) {
      const isSnowOnly = params.precipKind === 'snow';
      const isHail = params.precipKind === 'hail';
      const effPrecip = isSnowOnly ? params.precipMm * 0.12 : params.precipMm;
      const rainVol = Math.min(effPrecip / 6, 1) * (isHail ? 0.22 : 0.15) * muffle;
      rainGain.gain.linearRampToValueAtTime(rainVol, now + ramp);

      // Surface-specific acoustic coloration
      const surf = params.acousticSurface ?? 'soil';
      let baseHz = 750;
      let q = 0.6;
      if (surf === 'glass') {
        baseHz = isHail ? 2400 : 1450;
        q = 1.6;
      } else if (surf === 'poly') {
        baseHz = isHail ? 1700 : 1050;
        q = 1.3;
      } else if (surf === 'metal') {
        baseHz = 420;
        q = 1.9;
      } else if (surf === 'sealed') {
        baseHz = 260;
        q = 0.8;
      }
      rainFilter.frequency.linearRampToValueAtTime(baseHz + Math.min(effPrecip, 20) * 35, now + ramp);
      rainFilter.Q.linearRampToValueAtTime(q, now + ramp);
    }

    if (masterGain) {
      masterGain.gain.linearRampToValueAtTime(0.30, now + ramp);
    }
  }

  function stop(): void {
    running = false;
    if (chirpTimeout) {
      clearTimeout(chirpTimeout);
      chirpTimeout = null;
    }
    for (const t of thunderTimers) clearTimeout(t);
    thunderTimers.clear();
    try { windNode?.stop(); } catch { /* noop */ }
    try { rainNode?.stop(); } catch { /* noop */ }
    try { birdNode?.stop(); } catch { /* noop */ }
    ctx?.close();
    ctx = null;
    noiseBufLong = null;
  }

  function dispose(): void {
    stop();
  }

  return { start, stop, updateParams, triggerThunder, dispose };
}
