import { expect, it } from 'vitest';
import * as THREE from 'three';
import { makeEnvironment } from '@/lib/environment-model';
import { extractMovableStructures } from '@/lib/spatialMutations';
import { pickSpatialTarget } from './spatialEditor';

const env = makeEnvironment(1, {
  archetype: 'warehouse-vertical', widthM: 4, heightM: 4, cellM: 0.25,
  layout: {
    access: [], reservations: [],
    growingSpaces: [{
      id: 'rack', kind: 'rack', label: 'Rack', x: 1, y: 1, widthM: 1, depthM: 1,
      levels: [
        { id: 'low', label: 'Low', elevationM: 0.5 },
        { id: 'high', label: 'High', elevationM: 1.5 },
      ],
    }],
  },
}, 'test');
const plan = { ...env.plan, ground: { '5,5': 'shed' } };
const structures = extractMovableStructures(plan);
const floor = { kind: 'floor' } as const;
const down = (x: number, z: number) => new THREE.Ray(new THREE.Vector3(x, 5, z), new THREE.Vector3(0, -1, 0));

it('picks the nearest deck before a taller building, including the base offset', () => {
  const hit = pickSpatialTarget(down(-0.6, -0.6), plan, env, structures, floor, 0.1);
  expect(hit).toMatchObject({
    kind: 'growing-level', target: { growingSpaceId: 'rack', levelId: 'high' },
    spaceLabel: 'Rack', levelLabel: 'High', cell: { key: '5,5' },
  });
  expect(hit?.hitPoint.y).toBeCloseTo(1.6);
});

it('selects the nearest structure and honors both bypass flags', () => {
  const ray = down(-0.6, -0.6);
  const lifted = { ...structures[0], elevationM: 1 };
  expect(pickSpatialTarget(ray, plan, null, [...structures, lifted], floor, 0))
    .toMatchObject({ kind: 'structure', elevationM: 1 });
  for (const opts of [{ skipStructures: true }, { preferFloor: true }]) {
    expect(pickSpatialTarget(ray, plan, null, structures, floor, 0, opts)?.kind).toBe('floor');
  }
});

it('uses active elevation outside the rack and rejects off-plan hits', () => {
  const target = { kind: 'growing-level', growingSpaceId: 'rack', levelId: 'low' } as const;
  expect(pickSpatialTarget(down(2, 2), plan, env, [], target, 0.25))
    .toMatchObject({ kind: 'floor', cell: { key: '15,15' }, hitPoint: { y: 0.75 } });
  expect(pickSpatialTarget(down(2.1, 0), plan, env, [], floor, 0)).toBeNull();
});

it('prefers a nearer foreground structure over a distant rack deck on an oblique ray', () => {
  // Foreground shed sits at x=0..0.5 m (world -2..-1.5), rack is further east at x=1..2 m (world -1..0).
  const fgPlan = { ...env.plan, ground: { '0,5': 'shed', '1,5': 'shed' } };
  const fgStructures = extractMovableStructures(fgPlan);
  const oblique = new THREE.Ray(
    new THREE.Vector3(-3, 2.2, -0.6),
    new THREE.Vector3(2.4, -0.7, 0).normalize(),
  );
  const hit = pickSpatialTarget(oblique, fgPlan, env, fgStructures, floor, 0);
  expect(hit?.kind).toBe('structure');
});

it('picks a raised bed and an in-ground bed cleanly', () => {
  const bedPlan = {
    ...env.plan,
    ground: {
      '2,2': 'raised-bed',
      '3,2': 'raised-bed',
      '10,2': 'inground-bed',
    },
  };
  const bedStructures = extractMovableStructures(bedPlan);
  // 2,2 is u=0.5..0.75 (world -1.5..-1.25), z=0.5..0.75 (world -1.5..-1.25).
  const raisedHit = pickSpatialTarget(down(-1.35, -1.35), bedPlan, null, bedStructures, floor, 0.11);
  expect(raisedHit).toMatchObject({
    kind: 'structure',
    structure: { kind: 'ground-region', slug: 'raised-bed' },
    cell: { x: 2, y: 2, key: '2,2' },
    elevationM: 0,
  });
  expect(raisedHit?.hitPoint.y).toBeCloseTo(0.56);

  // 10,2 is u=2.5..2.75 (world 0.5..0.75), z=0.5..0.75 (world -1.5..-1.25).
  const ingroundHit = pickSpatialTarget(down(0.6, -1.35), bedPlan, null, bedStructures, floor, 0.11);
  expect(ingroundHit).toMatchObject({
    kind: 'structure',
    structure: { kind: 'ground-region', slug: 'inground-bed' },
    cell: { x: 10, y: 2, key: '10,2' },
  });
});

it('picks a bare planted crop patch on the floor with accurate cell and hitPoint', () => {
  const plantedPlan = {
    ...env.plan,
    ground: {},
    planting: { '8,10': 1 },
  };
  // Cell 8,10 center: u = 2.125 (world +0.125), v = 2.625 (world +0.625).
  const hit = pickSpatialTarget(down(0.125, 0.625), plantedPlan, null, [], floor, 0.11);
  expect(hit).toMatchObject({
    kind: 'floor',
    cell: { x: 8, y: 10, key: '8,10' },
    elevationM: 0,
  });
  expect(hit?.hitPoint.x).toBeCloseTo(0.125);
  expect(hit?.hitPoint.y).toBeCloseTo(0.11);
  expect(hit?.hitPoint.z).toBeCloseTo(0.625);
});

it('picks controllable equipment instances including wall-edge HVAC and overhead grow lights', () => {
  const eqEnv = makeEnvironment(2, {
    archetype: 'warehouse-vertical',
    widthM: 4,
    heightM: 4,
    cellM: 0.25,
    layout: {
      access: [],
      reservations: [],
      growingSpaces: [{
        id: 'rack-1',
        kind: 'rack',
        label: 'Rack 1',
        x: 1,
        y: 1,
        widthM: 1,
        depthM: 1,
        levels: [
          { id: 't1', label: 'Tier 1', elevationM: 0.6 },
          { id: 't2', label: 'Tier 2', elevationM: 1.4 },
        ],
      }],
    },
  }, 'eq-test');
  eqEnv.instances = [
    {
      id: 'hvac-1',
      slug: 'hvac-unit',
      x: 0,
      y: 0.25,
      widthM: 0.5,
      depthM: 0.5,
      mount: { kind: 'environment', elevationM: 1.8 },
    },
    {
      id: 'led-over-rack',
      slug: 'grow-light',
      x: 1.25,
      y: 1.25,
      widthM: 0.5,
      depthM: 0.25,
      mount: { kind: 'environment', elevationM: 1.9 },
    },
  ];
  const eqStructures = extractMovableStructures(eqEnv.plan, eqEnv);

  // Wall-edge HVAC at x=0..0.5 (world -2..-1.5), y=0.25..0.75 (world -1.75..-1.25), elev 1.8.
  // Ray strikes right on the west boundary x=-2 to verify edge clamping too.
  const hvacHit = pickSpatialTarget(down(-2.0, -1.5), eqEnv.plan, eqEnv, eqStructures, floor, 0);
  expect(hvacHit).toMatchObject({
    kind: 'structure',
    structure: { kind: 'equipment-instance', slug: 'hvac-unit', instanceId: 'hvac-1' },
    elevationM: 1.8,
  });
  expect(hvacHit?.hitPoint.y).toBeCloseTo(2.45);

  // Overhead LED light strictly above the rack's highest tier (1.9 > 1.4) beats the deck below it.
  const ledHit = pickSpatialTarget(down(-0.5, -0.625), eqEnv.plan, eqEnv, eqStructures, floor, 0);
  expect(ledHit).toMatchObject({
    kind: 'structure',
    structure: { kind: 'equipment-instance', slug: 'grow-light', instanceId: 'led-over-rack' },
    elevationM: 1.9,
  });
});

it('picks a nested grow-tent instance inside a warehouse and prioritizes it when in the foreground', () => {
  const whEnv = makeEnvironment(3, {
    archetype: 'warehouse-vertical',
    widthM: 6,
    heightM: 6,
    cellM: 0.25,
    layout: {
      access: [],
      reservations: [],
      growingSpaces: [{
        id: 'far-rack',
        kind: 'rack',
        label: 'Far Rack',
        x: 3.5,
        y: 2,
        widthM: 1.5,
        depthM: 1.5,
        levels: [{ id: 'top', label: 'Top', elevationM: 1.5 }],
      }],
    },
  }, 'warehouse');
  whEnv.instances = [
    {
      id: 'nested-tent-1',
      slug: 'grow-tent',
      x: 1,
      y: 2,
      widthM: 1.5,
      depthM: 1.5,
      mount: { kind: 'floor' },
    },
  ];
  const whStructures = extractMovableStructures(whEnv.plan, whEnv);

  // Top-down hit inside grow-tent footprint: u=1.75 (world -1.25), v=2.75 (world -0.25).
  const topHit = pickSpatialTarget(down(-1.25, -0.25), whEnv.plan, whEnv, whStructures, floor, 0);
  expect(topHit).toMatchObject({
    kind: 'structure',
    structure: { kind: 'equipment-instance', slug: 'grow-tent', instanceId: 'nested-tent-1' },
  });
  expect(topHit?.hitPoint.y).toBeCloseTo(2.05);

  // Oblique ray passing through the foreground grow-tent before reaching the distant rack deck.
  const oblique = new THREE.Ray(
    new THREE.Vector3(-2.6, 1.5, -0.25),
    new THREE.Vector3(3.6, 0, 0).normalize(),
  );
  const fgHit = pickSpatialTarget(oblique, whEnv.plan, whEnv, whStructures, floor, 0);
  expect(fgHit).toMatchObject({
    kind: 'structure',
    structure: { kind: 'equipment-instance', slug: 'grow-tent', instanceId: 'nested-tent-1' },
  });
});

it('picks the nearest shelf on a 4-tier rack without being swallowed by the rack enclosure', () => {
  const rackEnv = makeEnvironment(4, {
    archetype: 'warehouse-vertical',
    widthM: 4,
    heightM: 4,
    cellM: 0.25,
    layout: {
      access: [],
      reservations: [],
      growingSpaces: [{
        id: 'multi-rack',
        kind: 'rack',
        label: 'Multi Rack',
        x: 1,
        y: 1,
        widthM: 1,
        depthM: 1,
        levels: [
          { id: 'l1', label: 'Tier 1', elevationM: 0.2 },
          { id: 'l2', label: 'Tier 2', elevationM: 0.65 },
          { id: 'l3', label: 'Tier 3', elevationM: 1.1 },
          { id: 'l4', label: 'Tier 4', elevationM: 1.55 },
        ],
      }],
    },
  }, 'rack-test');
  rackEnv.instances = [
    {
      id: 'multi-rack-inst',
      slug: 'plant-rack',
      x: 1,
      y: 1,
      widthM: 1,
      depthM: 1,
      mount: { kind: 'floor' },
    },
  ];
  const rackStructures = extractMovableStructures(rackEnv.plan, rackEnv);

  // Straight-down hits top tier 4 (1.55 m), beating the enclosing plant-rack box (height 2.0 m).
  const topTierHit = pickSpatialTarget(down(-0.6, -0.6), rackEnv.plan, rackEnv, rackStructures, floor, 0);
  expect(topTierHit).toMatchObject({
    kind: 'growing-level',
    target: { growingSpaceId: 'multi-rack', levelId: 'l4' },
    levelLabel: 'Tier 4',
    elevationM: 1.55,
  });

  // Side-angle ray aiming cleanly into Tier 2 (0.65 m) from outside the rack hits Tier 2 first.
  const midRay = new THREE.Ray(
    new THREE.Vector3(-1.5, 0.85, -0.5),
    new THREE.Vector3(1.0, -0.2, 0).normalize(),
  );
  const midTierHit = pickSpatialTarget(midRay, rackEnv.plan, rackEnv, rackStructures, floor, 0);
  expect(midTierHit).toMatchObject({
    kind: 'growing-level',
    target: { growingSpaceId: 'multi-rack', levelId: 'l2' },
    levelLabel: 'Tier 2',
    elevationM: 0.65,
  });
});
