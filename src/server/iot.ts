import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import type { ObservationInput } from '@/types';
import { parseEcowitt, parseTempest } from '@/lib/weather/assimilation';
import { canonicalizeObservations } from '@/lib/sim/observations';
import { check, environmentFor, farmFor, type FarmStore, type ServerState } from './store';

export function authorizeWebhook(headers: IncomingHttpHeaders, token = process.env.FF_WEBHOOK_TOKEN) {
  if (!token) return;
  const digest = (s: string) => createHash('sha256').update(s).digest();
  const bearer = /^Bearer (.+)$/i.exec(headers.authorization ?? '')?.[1];
  const candidate = headers['x-ff-webhook-token'] ?? bearer;
  check(typeof candidate === 'string' && timingSafeEqual(digest(candidate), digest(token)), 'Unauthorized', 401);
}

export function addObservations(state: ServerState, farmId: number, inputs: ObservationInput[]) {
  farmFor(state, farmId);
  check(inputs.length, 'No valid measurements');
  const observations = canonicalizeObservations(inputs.map(input => {
    if (input.environmentId !== undefined) environmentFor(state, farmId, input.environmentId);
    return { ...input, farmId, id: 'obs:' + randomUUID() };
  }));
  state.observations = state.observations.concat(observations);
  return { ingestedCount: observations.length, observations };
}

interface IngestOptions { store: FarmStore; environmentId?: string }

export function ingestReadings(farmId: number, inputs: ObservationInput[], opts: IngestOptions) {
  return opts.store.write(state => {
    const environmentId = opts.environmentId ?? state.selectedEnvironmentIds[farmId];
    return addObservations(state, farmId, inputs.map(o => ({ ...o, environmentId })));
  });
}

export function ingestTempestWebhook(farmId: number, payload: unknown, opts: IngestOptions) {
  return ingestReadings(farmId, parseTempest(payload, farmId), opts);
}

export function ingestEcowittWebhook(farmId: number, payload: unknown, contentType: string, opts: IngestOptions) {
  const data = contentType.includes('application/x-www-form-urlencoded')
    ? Object.fromEntries(new URLSearchParams(String(payload))) : payload;
  return ingestReadings(farmId, parseEcowitt(data, farmId), opts);
}

const units = {
  airTempC: '°C', rhPct: '%', vpdKPa: 'kPa', co2Ppm: 'ppm', dliMol: 'mol/m²/day',
  soilMoistureFrac: 'fraction', soilTempC: '°C', precipMm: 'mm', windSpeedKmh: 'km/h',
  windDirDeg: '°', leafWetness01: 'fraction', snowDepthCm: 'cm', ndvi: 'index',
} as const;

export interface MqttMessage {
  topic: string;
  payload: Partial<Record<keyof typeof units, number>>;
  environmentId?: string;
  date?: string;
  at?: string;
}

export function ingestMqttPayload(farmId: number, message: MqttMessage, opts: IngestOptions) {
  check(message?.topic?.trim() && message.payload && typeof message.payload === 'object');
  const at = message.at ?? (message.date ? undefined : new Date().toISOString());
  const date = message.date ?? at!.slice(0, 10);
  const inputs: ObservationInput[] = [];
  for (const metric of Object.keys(units) as (keyof typeof units)[]) {
    const value = message.payload[metric];
    if (value !== undefined) inputs.push({ farmId, metric, value, unit: units[metric], source: 'sensor', date, at });
  }
  return ingestReadings(farmId, inputs, { store: opts.store, environmentId: message.environmentId ?? opts.environmentId });
}
