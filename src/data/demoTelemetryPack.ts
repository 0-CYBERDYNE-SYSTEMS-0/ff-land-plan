import type { FarmCell, NdviEstimate, ScenarioType, Sensor, SensorReading, SensorType, Simulation } from '@/types';

export const DEMO_TELEMETRY_ANCHOR_MS = Math.floor(Date.now() / 60_000) * 60_000;

// Kept independent of seed.ts so the compact store can replay any saved anchor.
interface Profile {
  environmentId: string;
  zone: string;
  crops: number[];
  moisture: number;
  nitrogen: number;
  ndvi: number;
  low: number;
  high: number;
  rh: number;
  lightHours?: number;
  rain?: boolean;
}

const profiles: Record<number, Profile> = {
  1: { environmentId: 'demo:v3:1:base', zone: 'North meadow', crops: [1, 2], moisture: 52, nitrogen: 63, ndvi: 0.71, low: 11, high: 24, rh: 66, rain: true },
  2: { environmentId: 'demo:v3:2:base', zone: 'Wheat canopy', crops: [3], moisture: 38, nitrogen: 57, ndvi: 0.68, low: 10, high: 26, rh: 61, rain: true },
  3: { environmentId: 'demo:v3:3:base', zone: 'Backyard beds', crops: [1, 2, 5, 9], moisture: 53, nitrogen: 64, ndvi: 0.69, low: 12, high: 25, rh: 65, rain: true },
  4: { environmentId: 'demo:v3:4:base', zone: 'Market rows', crops: [26, 3, 1], moisture: 43, nitrogen: 70, ndvi: 0.73, low: 11, high: 27, rh: 61, rain: true },
  5: { environmentId: 'demo:v3:5:base', zone: 'Tent canopy', crops: [5, 41, 40, 2, 15], moisture: 63, nitrogen: 76, ndvi: 0.79, low: 18.6, high: 23.5, rh: 67, lightHours: 16 },
  6: { environmentId: 'demo:v3:6:base', zone: 'Fruiting hall', crops: [48, 49, 50], moisture: 68, nitrogen: 42, ndvi: 0, low: 16.6, high: 17.2, rh: 92, lightHours: 10 },
  7: { environmentId: 'demo:v3:7:base', zone: 'Venlo canopy', crops: [1, 6, 22, 30, 2, 15, 5], moisture: 61, nitrogen: 74, ndvi: 0.81, low: 16.1, high: 23.5, rh: 70 },
  8: { environmentId: 'demo:v3:8:base', zone: 'High tunnel', crops: [1, 5, 6, 2, 15], moisture: 46, nitrogen: 68, ndvi: 0.76, low: 9.6, high: 28, rh: 68 },
  9: { environmentId: 'demo:v3:9:warehouse-tiered', zone: 'Warehouse racks', crops: [2, 5], moisture: 77, nitrogen: 80, ndvi: 0.84, low: 18.8, high: 22.2, rh: 67, lightHours: 16 },
  101: { environmentId: 'compound:homestead', zone: 'Homestead guild', crops: [1, 2, 5, 15], moisture: 52, nitrogen: 66, ndvi: 0.69, low: 10, high: 26, rh: 66, rain: true },
  102: { environmentId: 'demo:v5:102:tent', zone: 'Tent A canopy', crops: [51, 53, 54], moisture: 54, nitrogen: 73, ndvi: 0.81, low: 20.2, high: 25.3, rh: 56, lightHours: 12 },
  103: { environmentId: 'demo:v4:103:shrimp-ras', zone: 'RAS hall', crops: [], moisture: 0, nitrogen: 0, ndvi: 0, low: 28.5, high: 29.3, rh: 76, lightHours: 12 },
  104: { environmentId: 'demo:v4:104:aquaponics', zone: 'Raft canopy', crops: [2, 5], moisture: 96, nitrogen: 72, ndvi: 0.78, low: 20, high: 28, rh: 72 },
  105: { environmentId: 'demo:v4:105:aqua-pond', zone: 'Pond bank', crops: [1, 6, 5, 42, 23, 27, 45, 44, 2, 41, 17], moisture: 68, nitrogen: 41, ndvi: 0.17, low: 20, high: 32, rh: 69, rain: true },
  106: { environmentId: 'demo:v4:106:mushroom-house', zone: 'Fruiting house', crops: [48, 50, 49], moisture: 70, nitrogen: 42, ndvi: 0, low: 16.1, high: 16.6, rh: 94, lightHours: 10 },
  107: { environmentId: 'demo:v4:107:shade-house', zone: 'Shade nursery', crops: [57, 58, 62, 56, 60, 59, 61], moisture: 57, nitrogen: 55, ndvi: 0.69, low: 16, high: 26, rh: 73, rain: true },
  108: { environmentId: 'demo:v4:108:walipini', zone: 'Walipini beds', crops: [1, 6, 17, 5, 33, 15, 18, 2, 16, 11], moisture: 51, nitrogen: 66, ndvi: 0.66, low: 6, high: 22, rh: 72 },
  109: { environmentId: 'demo:v4:109:urban-terrace', zone: 'Rooftop pots', crops: [1, 6, 5, 41, 37, 2, 30], moisture: 44, nitrogen: 59, ndvi: 0.52, low: 20, high: 34, rh: 53, rain: true },
  110: { environmentId: 'demo:v4:110:orchard', zone: 'Orchard understory', crops: [32, 31, 30, 40, 46, 45, 61], moisture: 48, nitrogen: 57, ndvi: 0.8, low: 9, high: 25, rh: 57, rain: true },
  111: { environmentId: 'demo:v4:111:houseplant', zone: 'Cabinet shelf', crops: [67, 66, 64, 68, 63, 69], moisture: 49, nitrogen: 43, ndvi: 0.67, low: 19.8, high: 24, rh: 68, lightHours: 14 },
  112: { environmentId: 'demo:v4:112:container', zone: 'Container aisle', crops: [2, 15, 5, 16], moisture: 78, nitrogen: 77, ndvi: 0.83, low: 18, high: 21.2, rh: 63, lightHours: 16 },
};
const farmIds = Object.keys(profiles).map(Number);

export function buildDemoCells(): FarmCell[] {
  return farmIds.flatMap(farmId => {
    const p = profiles[farmId]!;
    return Array.from({ length: 128 }, (_, i) => {
      const x = i % 16;
      const y = Math.floor(i / 16);
      const cell = { id: farmId * 1000 + i, farmId, x, y, z: 0 };
      if (farmId <= 2) return {
        ...cell, cropId: i % 3 === 0 ? (i % 2 === 0 ? 1 : 2) : null,
        soilMoisture: 30 + ((i * 7) % 40), nitrogenLevel: 40 + ((i * 11) % 50),
      };
      const lane = farmId === 105 ? x > 1 && x < 14 && y > 0 && y < 7 : x === 7 || x === 8;
      return {
        ...cell,
        cropId: lane || !p.crops.length ? null : p.crops[(y + Math.floor(x / 4)) % p.crops.length]!,
        soilMoisture: p.moisture && Math.min(100, p.moisture + (3 * x + y) % 11 - 5),
        nitrogenLevel: p.nitrogen && p.nitrogen + (x + 3 * y) % 15 - 7,
      };
    });
  });
}

const units: Record<SensorType, string> = {
  temperature: '°C', humidity: '%', soil_moisture: '%', rainfall: 'mm', ndvi_proxy: 'index',
};

// A profile day runs from local midnight to 23:00, independent of host timezone.
function sample(sensor: Pick<Sensor, 'farmId' | 'sensorType' | 'environmentId' | 'name'>, h: number): number {
  const p = profiles[sensor.farmId]!;
  const solar = Math.cos((h - 15) * Math.PI / 12);
  const lit = p.lightHours ? Number(h >= 6 && h < 6 + p.lightHours) : (1 + solar) / 2;
  const cycle = Math.sin(h * Math.PI / 3);
  const id = sensor.environmentId;
  switch (sensor.sensorType) {
    case 'temperature':
      if (id === 'demo:v3:1:greenhouse') return 24.3 + 4 * Math.sin((h - 11) * Math.PI / 12);
      if (id === 'demo:v3:3:cold-frame') return 3.4 + 18 * Math.max(0, solar);
      if (id === 'demo:v5:102:room') return 19.1 + 2.1 * lit + 0.3 * cycle;
      if (id === 'demo:v5:102:rdwc-tent') return 20.5 + 4.2 * Number(h >= 4) + 0.5 * solar;
      if (id === 'compound:walipini') return 14 + 7 * solar;
      if (sensor.farmId === 104 && sensor.name === 'Culture tank water') return 26 + 0.65 * solar - 0.14 * cycle;
      if (id === 'compound:shrimp' || sensor.farmId === 103) return 28.8 + 0.36 * solar - 0.12 * cycle;
      if (sensor.farmId === 105) return 26 + 2.4 * Math.cos((h - 17) * Math.PI / 12) - 0.25 * cycle;
      return p.low + (p.high - p.low) * lit + 0.35 * cycle;
    case 'humidity': return p.rh + (0.5 - lit) * (p.lightHours ? 5 : 23) + 2 * cycle;
    case 'soil_moisture': {
      const interval = p.lightHours ? 6 : 12;
      return p.moisture + 4 - 8 * ((h + 1) % interval) / (interval - 1) - (sensor.farmId <= 2 ? 4 : 0);
    }
    case 'rainfall': return h === 4 ? 0.6 : h === 5 ? 1.4 : h === 6 ? 0.3 : 0;
    case 'ndvi_proxy': return p.ndvi + 0.015 * solar + 0.004 * cycle;
  }
}

export function buildDemoSensors(anchorMs = DEMO_TELEMETRY_ANCHOR_MS): Sensor[] {
  const sensors: Sensor[] = [];
  function add(farmId: number, name: string, sensorType: SensorType, environmentId = profiles[farmId]!.environmentId) {
    const id = sensors.length + 1;
    const minutes = [12, 5, 30][id - 1] ?? 5 + (id * 7) % 41;
    const sensor = { farmId, name, sensorType, environmentId };
    sensors.push({
      id, ...sensor, isActive: true, lastValue: Number(sample(sensor, 23).toFixed(3)),
      lastUnit: units[sensorType], lastReadingAt: new Date(anchorMs - minutes * 60_000).toISOString(),
    });
  }
  add(1, 'North Probe', 'soil_moisture');
  add(1, 'Greenhouse Temp', 'temperature', 'demo:v3:1:greenhouse');
  add(2, 'Field A LoRa', 'soil_moisture');
  for (const id of farmIds) {
    const p = profiles[id]!;
    add(id, id === 103 ? 'West Raceway Water Temp' : id === 105 ? 'Pond Water Temp' : p.zone + ' temperature', 'temperature');
    add(id, p.zone + ' RH', 'humidity');
    if (id > 2 && p.moisture && ![9, 104, 112].includes(id)) add(id, p.zone + ' moisture', 'soil_moisture');
    if (p.rain) add(id, p.zone + ' rain gauge', 'rainfall');
    if (p.ndvi) add(id, p.zone + ' reflectance', 'ndvi_proxy');
  }
  add(3, 'Under-sash temperature', 'temperature', 'demo:v3:3:cold-frame');
  add(101, 'Passive house temperature', 'temperature', 'compound:walipini');
  add(101, 'Raceway water temperature', 'temperature', 'compound:shrimp');
  add(102, 'Lung room temperature', 'temperature', 'demo:v5:102:room');
  add(102, 'Tent B canopy temperature', 'temperature', 'demo:v5:102:rdwc-tent');
  add(104, 'Culture tank water', 'temperature');
  return sensors;
}

export function buildDemoReadings(sensors = buildDemoSensors(), anchorMs = DEMO_TELEMETRY_ANCHOR_MS): Record<number, SensorReading[]> {
  return Object.fromEntries(sensors.map(sensor => {
    const parsedEnd = sensor.lastReadingAt ? Date.parse(sensor.lastReadingAt) : Number.NaN;
    const endMs = Number.isFinite(parsedEnd) ? parsedEnd : anchorMs;
    return [sensor.id, Array.from({ length: 24 }, (_, i) => ({
      id: sensor.id * 100 + i, sensorId: sensor.id, value: Number(sample(sensor, i).toFixed(3)),
      recordedAt: new Date(endMs - (23 - i) * 3_600_000).toISOString(),
    }))];
  }));
}

export function buildDemoNdvi(anchorIso = new Date(DEMO_TELEMETRY_ANCHOR_MS).toISOString()): Record<number, NdviEstimate> {
  const estimates: Record<number, NdviEstimate> = {};
  for (const farmId of farmIds) {
    const p = profiles[farmId]!;
    if (!p.ndvi) continue;
    const ndviGrid = Array.from({ length: 128 }, (_, i) => {
      const x = i % 16;
      const y = Math.floor(i / 16);
      const open = farmId === 105 ? x > 1 && x < 14 && y > 0 && y < 7 : x === 7 || x === 8;
      const ndvi = (open ? p.ndvi * 0.36 : p.ndvi) + 0.04 * Math.sin(x * 1.8) + 0.02 * Math.cos(y);
      return { x, y, ndvi: Math.max(0, Math.min(1, ndvi)) };
    });
    estimates[farmId] = { farmId, timestamp: anchorIso, ndviGrid };
  }
  return estimates;
}

// Scenario fixtures from the three world packs. Units match SimulationResults.
type Scenario = [name: string, type: ScenarioType, days: number, deltaC: number, rain: number, boost: number,
  yieldTonHa: number, waterUseMm: number, carbonKgHa: number, profitUsdHa: number, stressScore: number];
const scenarios: Record<number, Scenario[]> = {
  2: [
    ["Wheat and intercrop baseline", "baseline", 150, 0, 1, 0, 22.8, 468, 1420, 3480, 19],
    ["Wheat and intercrop precision irrigation", "optimal", 150, 0, 1.2, 2, 29.4, 492, 1780, 4860, 8],
    ["Wheat and intercrop dry summer", "drought", 150, 2, 0.5, 0, 14.6, 312, 1040, 1520, 65],
    ["Wheat and intercrop warmer spring", "climate_change", 150, 2, 0.8, 0, 20.1, 515, 1310, 2890, 34],
  ],
  3: [
    ["Overwintered Salad Frame (Nov–Mar)", "baseline", 120, 0, 1, 0, 26.5, 105, 640, 31200, 15],
    ["Night Quilt + Auto Wax-Piston Vent", "optimal", 120, 1.5, 1, 1, 34.2, 118, 760, 41800, 7],
    ["Unvented Sunny Spring Spike (>28 °C)", "heat_stress", 120, 5, 0.8, 0, 14.8, 145, 480, 15400, 66],
    ["Backyard summer drought", "drought", 120, 2, 0.5, 0, 19.8, 278, 720, 14600, 61],
  ],
  4: [
    ["Market field baseline", "baseline", 150, 0, 1, 0, 12.4, 512, 1890, 2460, 21],
    ["Market field precision irrigation", "optimal", 150, 0, 1.2, 2, 16.2, 548, 2340, 3540, 9],
    ["Market field dry summer", "drought", 150, 2, 0.5, 0, 7.4, 342, 1320, 780, 73],
    ["Market field warmer spring", "climate_change", 150, 2, 0.8, 0, 11.1, 565, 1740, 2010, 36],
  ],
  5: [
    ["Tent 90d Baseline (16h LED + NFT)", "baseline", 90, 0, 1, 0, 58.4, 145, 460, 8420, 14],
    ["Tuned VPD + 900 ppm CO₂ Enrichment", "optimal", 90, 0, 1.05, 1, 76.2, 132, 540, 11650, 6],
    ["Unvented Summer Room Heat Spike", "heat_stress", 90, 4.5, 0.8, 0, 36.8, 215, 390, 4120, 64],
    ["2050 Warm Summer Building Baseline", "climate_change", 90, 2.2, 0.9, 0, 49.6, 172, 435, 6780, 31],
  ],
  6: [
    ["Commercial 96-Rack Fruiting Baseline", "baseline", 90, 0, 1, 0, 162, 185, 110, 24600, 14],
    ["Zoned FAE + 92% Ultrasonic Fogger", "optimal", 90, 0, 1.1, 1, 204.5, 210, 125, 33800, 6],
    ["FAE Damper Failure + Summer Heat", "heat_stress", 90, 5.5, 0.75, 0, 84, 160, 85, 7200, 74],
    ["2050 High-Enthalpy Intake Air", "climate_change", 90, 2.4, 0.95, 0, 144, 205, 105, 19800, 28],
  ],
  7: [
    ["Venlo Standard Year-Round Schedule", "baseline", 120, 0, 1, 0, 185, 380, 420, 148000, 14],
    ["CO₂ 1000 ppm + Solar-Pulse Steering", "optimal", 120, 0.5, 1, 2, 232, 415, 540, 196500, 7],
    ["PNW Heat Dome (+6 °C, Shade & Mist Active)", "heat_stress", 120, 6, 0.6, 0, 146.5, 525, 350, 109000, 46],
    ["2040 Mild-Winter / Hot-Summer Shift", "climate_change", 120, 2.5, 0.85, 1, 174, 455, 400, 136500, 26],
  ],
  8: [
    ["Passive Roll-Up Season (Apr–Oct)", "baseline", 150, 0, 1, 0, 112, 460, 920, 84500, 19],
    ["Grafted Rootstock + Shade-Over-Poly + Fertigation", "optimal", 150, -1, 1.1, 2, 144, 490, 1140, 114200, 9],
    ["July Heatwave (>34 °C Tunnel Spike)", "heat_stress", 150, 5, 0.7, 0, 78.5, 610, 710, 51800, 62],
    ["Well-Yield Curtailment (60% Drip Ration)", "drought", 150, 2, 0.6, 0, 71, 295, 660, 45400, 68],
  ],
  9: [
    ["4-Tier PFAL Warehouse Baseline", "baseline", 90, 0, 1, 0, 86, 82, 480, 14200, 8],
    ["6-Tier Vertical Expansion + 2.9 µmol/J LEDs", "optimal", 90, 0, 1, 1, 134.5, 78, 590, 24800, 4],
    ["AHU Chiller Derate + Tipburn Event", "heat_stress", 90, 5, 0.85, 0, 51.5, 124, 380, 4600, 66],
    ["2050 PNW Summer Grid & Cooling Load", "climate_change", 90, 2.5, 0.95, 0, 81.8, 88, 465, 12400, 15],
  ],
  101: [
    ["9-World Compound Baseline", "baseline", 120, 0, 1, 0, 34.6, 318, 1240, 26400, 14],
    ["KNF Living Soil + Lung-Room VPD Optimal", "optimal", 120, 0, 1.2, 2, 43.2, 294, 1580, 35800, 6],
    ["PNW Heat Dome (+3 °C / Dry Summer)", "heat_stress", 120, 3, 0.5, 0, 27.8, 412, 1020, 21100, 34],
    ["Willamette +2 °C Dry-Summer Climate Shift", "climate_change", 120, 2, 0.8, 0, 32.1, 365, 1150, 24200, 22],
  ],
  102: [
    ["Lung-Room Dual-Tent Baseline", "baseline", 95, 0, 1, 0, 5.35, 380, 520, 18400, 12],
    ["Staggered Photoperiod + CO₂", "optimal", 95, 0, 1, 1, 6.75, 360, 610, 24800, 5],
    ["PNW Heat Dome (+6 °C Garage)", "heat_stress", 95, 6, 0.85, 0, 3.6, 485, 440, 9850, 58],
    ["2050 Warmer PNW Winters & Summers", "climate_change", 95, 2.4, 0.95, 0, 4.85, 415, 495, 15600, 24],
  ],
  103: [
    ["Gulf Coast Biofloc Baseline", "baseline", 105, 0, 1, 0, 3.38, 148, 210, 28400, 14],
    ["Pure-O₂ Cone + Staggered Thinning Optimal", "optimal", 105, 0, 1.2, 2, 4.18, 112, 185, 37900, 6],
    ["Gulf Coast Hurricane Heat & Blower Outage", "heat_stress", 105, 3, 0.9, 0, 1.62, 225, 260, 6100, 76],
    ["Gulf Coast +2 °C Humidity & Chiller Load", "climate_change", 105, 2, 0.8, 0, 3.12, 182, 245, 23900, 26],
  ],
  104: [
    ["UVI Freshwater Raft Baseline", "baseline", 90, 0, 1, 0, 64.2, 165, 420, 24800, 15],
    ["Chelated Fe-DTPA + RO Blending Optimal", "optimal", 90, 0, 1.2, 2, 78.6, 142, 485, 32600, 7],
    ["Phoenix 45 °C Monsoon Heat Stress", "heat_stress", 90, 3, 0.9, 0, 38.4, 274, 310, 11200, 62],
    ["Sonoran Desert +2 °C & RO Shortage", "climate_change", 90, 2, 0.8, 0, 53.8, 218, 380, 19400, 31],
  ],
  105: [
    ["Central TX Aerated Polyculture Baseline", "baseline", 180, 0, 1, 0, 18.6, 615, 920, 8450, 22],
    ["20% Floating Wetland Cover + Split Aeration Optimal", "optimal", 180, 0, 1.2, 2, 24.1, 528, 1180, 11900, 11],
    ["Central TX Flash Drought & 40 °C Heatwave", "drought", 180, 2, 0.5, 0, 10.4, 940, 640, 2850, 74],
    ["Edwards Plateau +2 °C Climate Shift", "climate_change", 180, 2, 0.8, 0, 15.2, 745, 810, 6120, 39],
  ],
  106: [
    ["94% RH High-FAE Fruiting Baseline", "baseline", 90, 0, 1, 0, 188, 165, 115, 31400, 10],
    ["ERV Heat-Recovery + 8\" CO₂ Purge", "optimal", 90, 0, 1.05, 1, 228, 175, 130, 40200, 4],
    ["Fogger Outage (Low-RH Drying Event)", "drought", 90, 1.5, 0.45, 0, 92, 85, 75, 10200, 72],
    ["Puget Sound Summer Heat Wave (+4.5 °C)", "heat_stress", 90, 4.5, 0.9, 0, 124, 215, 95, 16800, 56],
  ],
  107: [
    ["Sacramento 50% Shade Summer Season", "baseline", 120, 0, 1, 0, 16.8, 390, 780, 68500, 17],
    ["VPD-Triggered Mist + Aluminet 50% Cloth", "optimal", 120, -1.5, 1.05, 2, 21.4, 355, 920, 91200, 8],
    ["Central Valley 43 °C Extreme Heatwave", "heat_stress", 120, 5.5, 0.5, 0, 11.2, 520, 590, 39400, 58],
    ["Irrigation Cutback (55% Water Allocation)", "drought", 120, 2, 0.55, 0, 10.6, 235, 540, 36800, 63],
  ],
  108: [
    ["Boulder Passive Winter–Spring Cycle (120 d)", "baseline", 120, 0, 1, 0, 48.5, 215, 1420, 54000, 16],
    ["Night Thermal Curtain + Soil Bio-Heat", "optimal", 120, 2, 1, 2, 64, 240, 1680, 74500, 8],
    ["Chinook Overheat Spike (Vents Jammed)", "heat_stress", 120, 5.5, 0.75, 0, 34.2, 310, 1120, 33200, 54],
    ["Higher Front Range Variability + Cold Snaps", "climate_change", 120, 2.2, 0.85, 1, 52.8, 255, 1480, 59800, 22],
  ],
  109: [
    ["Brooklyn Rooftop Fabric-Pot Season (120 d)", "baseline", 120, 0, 1, 0, 46, 540, 520, 62000, 24],
    ["Straw Mulch + Windbreak Slat + Dual-Pulse Drip", "optimal", 120, -0.5, 1.1, 2, 59.5, 475, 640, 83400, 11],
    ["NYC July UHI Heat Dome (+4.5 °C)", "heat_stress", 120, 4.5, 0.7, 0, 28.4, 690, 390, 31500, 67],
    ["2040 Hotter NYC Nights + Intense Cloudbursts", "climate_change", 120, 2.3, 1.15, 1, 41.2, 595, 495, 54200, 34],
  ],
  110: [
    ["Foothills Multi-Strata Guild Baseline", "baseline", 180, 0, 1, 0, 14.8, 438, 1640, 4820, 21],
    ["Contour Swale + Woodchip Mulch Optimal", "optimal", 180, 0, 1.2, 2, 18.9, 412, 2120, 6450, 9],
    ["Front Range Drought & Chinook Desiccation", "drought", 180, 2, 0.5, 0, 8.9, 315, 1180, 2140, 66],
    ["Rocky Mountain +2 °C False-Spring Freeze Risk", "climate_change", 180, 2, 0.8, 0, 11.6, 485, 1490, 3480, 44],
  ],
  111: [
    ["Sealed Cabinet 70% RH + 14 h LED Bars", "baseline", 120, 0, 1, 0, 14.2, 165, 310, 48500, 9],
    ["RO Water + Semi-Hydro LECA + Orchid Night Drop", "optimal", 120, -0.5, 1, 1, 18.4, 155, 380, 66000, 4],
    ["Dry Winter Furnace Air (Cabinet Unsealed, 32% RH)", "drought", 120, 1.5, 0.45, 0, 7.6, 220, 185, 19200, 69],
    ["Unfiltered West/South Summer Window Spike", "heat_stress", 120, 4.5, 0.8, 0, 10.1, 210, 240, 29800, 48],
  ],
  112: [
    ["Boston 90d R-28 Container Baseline", "baseline", 90, 0, 1, 0, 112, 92, 420, 16800, 9],
    ["High-Density 5-Tier + 1,200 ppm CO₂", "optimal", 90, 0, 1, 1, 146.5, 86, 490, 23400, 4],
    ["HVAC Condenser Fault (Sealed Box Heat)", "heat_stress", 90, 6.5, 0.85, 0, 54, 148, 310, 3100, 76],
    ["2050 Warmer New England Summer", "climate_change", 90, 2.6, 0.95, 0, 106.5, 98, 410, 14900, 16],
  ],
};

export function buildDemoSimulations(anchorMs = DEMO_TELEMETRY_ANCHOR_MS): Simulation[] {
  const simulations: Simulation[] = [
    {
      id: 1,
      farmId: 1,
      name: 'Spring Baseline',
      scenarioType: 'baseline',
      durationDays: 90,
      tempDeltaC: 0,
      precipMultiplier: 1,
      fertilizerBoost: 0,
      status: 'complete',
      results: JSON.stringify({
        yieldTonHa: 28.4,
        waterUseMm: 420,
        carbonKgHa: 850,
        profitUsdHa: 1280,
        stressScore: 18,
        summary: 'Standard weather assumptions produce a healthy 28.4 t/ha season.',
      }),
      createdAt: new Date(anchorMs - 1000 * 60 * 60 * 24 * 5).toISOString(),
    },
    {
      id: 2,
      farmId: 1,
      name: 'Drought Stress',
      scenarioType: 'drought',
      durationDays: 90,
      tempDeltaC: 2,
      precipMultiplier: 0.5,
      fertilizerBoost: 0,
      status: 'complete',
      results: JSON.stringify({
        yieldTonHa: 17.1,
        waterUseMm: 210,
        carbonKgHa: 640,
        profitUsdHa: 420,
        stressScore: 71,
        summary: 'Halved precipitation drops yield by ~40% and stresses crops severely.',
      }),
      createdAt: new Date(anchorMs - 1000 * 60 * 60 * 24 * 3).toISOString(),
    },
    {
      id: 3,
      farmId: 1,
      name: 'Optimal Inputs',
      scenarioType: 'optimal',
      durationDays: 90,
      tempDeltaC: 0,
      precipMultiplier: 1.2,
      fertilizerBoost: 2,
      status: 'complete',
      results: JSON.stringify({
        yieldTonHa: 36.8,
        waterUseMm: 510,
        carbonKgHa: 1080,
        profitUsdHa: 1920,
        stressScore: 8,
        summary: 'Optimal irrigation + fertilizer boosts yield 30% with minimal stress.',
      }),
      createdAt: new Date(anchorMs - 1000 * 60 * 60 * 24 * 1).toISOString(),
    },
  ];
  for (const farmId of farmIds.slice(1)) {
    for (const [name, scenarioType, durationDays, tempDeltaC, precipMultiplier, fertilizerBoost,
      yieldTonHa, waterUseMm, carbonKgHa, profitUsdHa, stressScore] of scenarios[farmId]!) {
      const id = simulations.length + 1;
      simulations.push({
        id, farmId, name, scenarioType, durationDays, tempDeltaC, precipMultiplier, fertilizerBoost,
        status: 'complete', createdAt: new Date(anchorMs - id * 3_600_000).toISOString(),
        results: JSON.stringify({ yieldTonHa, waterUseMm, carbonKgHa, profitUsdHa, stressScore,
          summary: `${name} projects ${yieldTonHa} t/ha over ${durationDays} days with ${waterUseMm} mm of water.`,
        }),
      });
    }
  }
  return simulations;
}
