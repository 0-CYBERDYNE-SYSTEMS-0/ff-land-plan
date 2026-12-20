import { describe, expect, it } from 'vitest';
import * as THREE from 'three';

import { HARDWARE_VARIANTS } from '@/data/hardwareCatalog';
import { makeRealEquipment } from '@/three/realEquipment';
import { makeRealEquipmentVariant } from '@/three/realEquipmentVariants';

function measure(root: THREE.Object3D): {
  size: THREE.Vector3;
  box: THREE.Box3;
  vertexCount: number;
  meshCount: number;
  allPhotoreal: boolean;
} {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  box.getSize(size);
  let vertexCount = 0;
  let meshCount = 0;
  let allPhotoreal = true;
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    meshCount += 1;
    const pos = node.geometry.getAttribute('position');
    if (pos) vertexCount += pos.count;
    const mats = Array.isArray(node.material) ? node.material : [node.material];
    for (const mat of mats) {
      if (!mat.userData?.photoreal) allPhotoreal = false;
    }
  });
  return { size, box, vertexCount, meshCount, allPhotoreal };
}

function signature(stats: ReturnType<typeof measure>): string {
  const ratioXY = stats.size.x / Math.max(0.01, stats.size.y);
  const ratioXZ = stats.size.x / Math.max(0.01, stats.size.z);
  return `${ratioXY.toFixed(2)}:${ratioXZ.toFixed(2)}:${stats.vertexCount}`;
}

describe('makeRealEquipmentVariant', () => {
  it('returns null for unknown variant IDs or mismatched slugs', () => {
    expect(makeRealEquipmentVariant('humidifier', 'does-not-exist')).toBeNull();
    expect(makeRealEquipmentVariant('humidifier', 'led-bar-array')).toBeNull();
  });

  it('builds every catalog variant grounded, non-empty, and photoreal-tagged', () => {
    for (const spec of HARDWARE_VARIANTS) {
      const obj = makeRealEquipmentVariant(spec.slug, spec.id);
      expect(obj, `${spec.id} should build`).not.toBeNull();
      const stats = measure(obj!);
      expect(stats.meshCount, `${spec.id} meshes`).toBeGreaterThan(0);
      expect(stats.vertexCount, `${spec.id} vertices`).toBeGreaterThan(24);
      expect(stats.allPhotoreal, `${spec.id} photoreal materials`).toBe(true);
      expect(stats.box.min.y, `${spec.id} min.y >= -0.02`).toBeGreaterThanOrEqual(-0.02);
      expect(stats.box.min.y, `${spec.id} min.y <= 0.05`).toBeLessThanOrEqual(0.05);
      expect(stats.size.x, `${spec.id} width > 0`).toBeGreaterThan(0.2);
      expect(stats.size.y, `${spec.id} height > 0`).toBeGreaterThan(0.2);
      expect(stats.size.z, `${spec.id} depth > 0`).toBeGreaterThan(0.2);
    }
  });

  it('delegates through makeRealEquipment when hardwareVariantId is set', () => {
    const obj = makeRealEquipment('humidifier', { hardwareVariantId: 'humidifier-fogger' });
    expect(obj).not.toBeNull();
    expect(obj?.userData.hardwareVariantId).toBe('humidifier-fogger');
  });

  it('produces distinct silhouettes across humidifier, LED, exhaust fan, and dehumidifier variants', () => {
    const sigOf = (slug: string, id: string) => signature(measure(makeRealEquipmentVariant(slug, id)!));

    // Humidifiers: ultrasonic tower vs wick console vs centrifugal fogger
    const humSigs = new Set([
      sigOf('humidifier', 'humidifier-ultrasonic'),
      sigOf('humidifier', 'humidifier-wick'),
      sigOf('humidifier', 'humidifier-fogger'),
    ]);
    expect(humSigs.size).toBe(3);

    // Grow lights: bar-array vs quantum-board vs strip-rack vs clone-bar
    const ledSigs = new Set([
      sigOf('grow-light', 'led-bar-array'),
      sigOf('grow-light', 'led-quantum-board'),
      sigOf('grow-light', 'led-strip-rack'),
      sigOf('grow-light', 'led-clone-bar'),
    ]);
    expect(ledSigs.size).toBe(4);

    // Exhaust fans: inline duct vs shuttered louver
    expect(sigOf('exhaust-fan', 'fan-inline-duct-6')).not.toBe(
      sigOf('exhaust-fan', 'fan-louver-exhaust'),
    );

    // Dehumidifiers: compact floor vs commercial overhead
    expect(sigOf('dehumidifier', 'dehum-compact-floor')).not.toBe(
      sigOf('dehumidifier', 'dehum-commercial-overhead'),
    );
  });
});
