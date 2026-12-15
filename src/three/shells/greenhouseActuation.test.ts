import * as THREE from 'three';
import { afterEach, expect, it } from 'vitest';
import { buildShell, releaseShellCache } from '../shell';
import { computeGreenhouseActuationTargets, updateGreenhouseActuators } from './greenhouse';

const hot = { tempC: 33, vpdKPa: 3, directSolarWm2: 900, precipIntensity01: 0, windSpeedKmh: 12 };
const cool = { ...hot, tempC: 18, vpdKPa: 1 };
const off = { ventOpen01: 0, shadeDeploy01: 0, misting01: 0 };

afterEach(releaseShellCache);

it('responds independently to heat, irradiance, humidity and weather lockouts', () => {
  const compute = computeGreenhouseActuationTargets;
  expect(compute(hot)).toEqual({ ventOpen01: 1, shadeDeploy01: 1, misting01: 1 });
  expect(compute(cool)).toEqual(off);
  expect(compute({ ...hot, directSolarWm2: 0 }).shadeDeploy01).toBe(0);
  expect(compute({ ...hot, tempC: 26 }).ventOpen01).toBeCloseTo(0.5);
  expect(compute({ ...hot, vpdKPa: 1.65 }).misting01).toBe(0);
  expect(compute({ ...cool, vpdKPa: undefined, rhPct: 99 }).ventOpen01).toBe(1);
  for (const input of [{ ...hot, precipIntensity01: 0.26 }, { ...hot, windSpeedKmh: 46 },
    { ...hot, tempC: 11, vpdKPa: 0.05 }]) {
    expect(compute(input).ventOpen01).toBe(0);
  }
  expect(updateGreenhouseActuators(null, hot, 1)).toEqual(off);
});

it.each([[18, 12], [12, 18]])('moves vents, linked stays, screens and a single mist batch in a %s × %s shell', (widthM, heightM) => {
  const shell = buildShell({ farmId: 1, widthM, heightM, cellM: 0.25, ground: {}, planting: {},
    allowOutsideBeds: false, updatedAt: '2026-06-01' }, new THREE.Scene(), 'greenhouse-glass')!;
  const rig = shell.root.userData.greenhouseActuators;
  expect(rig).toBe(shell.root.children[0].userData.greenhouseActuators);
  expect(rig.vents.length).toBeGreaterThan(3);
  expect(rig.shades).toHaveLength(3);
  expect(rig.mist).toBeInstanceOf(THREE.InstancedMesh);
  const current = updateGreenhouseActuators(shell, cool, 0, true);
  expect(current).toEqual(off);
  const closed = rig.vents[0].pivot.quaternion.clone();
  const closedLength = rig.vents[0].stay.scale.y;
  expect(rig.mist.visible).toBe(false);
  for (const shade of rig.shades) expect(shade.visible).toBe(false);
  expect(updateGreenhouseActuators(shell, hot, 0.1)).toBe(current);
  expect(current.ventOpen01).toBeGreaterThan(0);
  expect(current.ventOpen01).toBeLessThan(1);
  expect(rig.mist.material.uniforms.time.value).toBeGreaterThan(0);
  expect(updateGreenhouseActuators(shell, hot, 0, true)).toEqual(computeGreenhouseActuationTargets(hot));
  expect(rig.mist.visible).toBe(true);
  expect(rig.mist.material.opacity).toBeGreaterThan(0);
  expect(rig.mist.material.uniforms.time.value).toBe(0);
  expect(closed.angleTo(rig.vents[0].pivot.quaternion)).toBeCloseTo(0.36);
  expect(rig.vents[0].stay.scale.y).toBeGreaterThan(closedLength);
  for (const shade of rig.shades) {
    expect(shade.visible).toBe(true);
    expect(shade.scale.x).toBe(1);
    expect(shade.material).toBe(rig.shades[0].material);
  }
  for (const { pivot, tip, stay, length } of rig.vents) {
    const end = new THREE.Vector3(0, length * stay.scale.y / 2, 0).applyQuaternion(stay.quaternion).add(stay.position);
    expect(end.distanceTo(tip.clone().applyQuaternion(pivot.quaternion).add(pivot.position))).toBeLessThan(1e-6);
  }
  shell.root.updateMatrixWorld(true);
  shell.root.traverse(object => expect(object.matrixWorld.elements.every(Number.isFinite)).toBe(true));
  expect(updateGreenhouseActuators(shell, cool, 0, true)).toEqual(off);
});
