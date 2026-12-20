import * as THREE from 'three';
import type { BrainstormPin, BrainstormStroke, Crop, PlanState } from '@/types';
import type { GhostArchitectProposal } from '@/lib/brainstorm';
import { companionSetsFor, parseKey, spacingViolationSet } from '@/lib/plan';

const colors = { amber: 0xf59e0b, sky: 0x0ea5e9, emerald: 0x10b981, rose: 0xf43f5e };
const translucent = { transparent: true, depthWrite: false, toneMapped: false };

function clear(group: THREE.Group, visible: boolean) {
  group.traverse((object) => {
    if (object === group) return;
    if (object instanceof THREE.InstancedMesh) object.dispose();
    if (object instanceof THREE.Sprite) {
      object.material.map?.dispose();
      object.material.dispose();
    }
    if (object instanceof THREE.Mesh || object instanceof THREE.Line) {
      object.geometry.dispose();
      if (Array.isArray(object.material)) {
        object.material.forEach((m) => m.dispose());
      } else {
        object.material.dispose();
      }
    }
  });
  group.clear();
  group.visible = visible;
}

function makePinLabelSprite(text: string, colorHex: number): THREE.Sprite | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 72;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const trimmed = text.trim() || 'Pin';
  const display = trimmed.length > 22 ? `${trimmed.slice(0, 21)}…` : trimmed;

  // Rounded dark-slate frosted pill with crisp accent dot & legible white text
  const r = 20;
  const pad = 6;
  const w = canvas.width - pad * 2;
  const h = canvas.height - pad * 2;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.beginPath();
  ctx.moveTo(pad + r, pad);
  ctx.lineTo(pad + w - r, pad);
  ctx.quadraticCurveTo(pad + w, pad, pad + w, pad + r);
  ctx.lineTo(pad + w, pad + h - r);
  ctx.quadraticCurveTo(pad + w, pad + h, pad + w - r, pad + h);
  ctx.lineTo(pad + r, pad + h);
  ctx.quadraticCurveTo(pad, pad + h, pad, pad + h - r);
  ctx.lineTo(pad, pad + r);
  ctx.quadraticCurveTo(pad, pad, pad + r, pad);
  ctx.closePath();
  ctx.fillStyle = 'rgba(15, 23, 42, 0.90)';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.stroke();

  // Colored pin accent dot
  ctx.beginPath();
  ctx.arc(pad + 26, canvas.height / 2, 8.5, 0, Math.PI * 2);
  ctx.fillStyle = `#${colorHex.toString(16).padStart(6, '0')}`;
  ctx.fill();

  // Label text
  ctx.font = '600 24px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.textBaseline = 'middle';
  ctx.fillText(display, pad + 46, canvas.height / 2 + 1, w - 58);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;

  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.name = 'pin-label';
  sprite.scale.set(1.38, 0.31, 1);
  sprite.renderOrder = 110;
  return sprite;
}

function cells(
  group: THREE.Group, plan: PlanState, keys: string[], y: number, color: number,
  height: number, radius = 0,
) {
  if (!keys.length) return;
  const size = plan.cellM;
  const width = size * (height > 0.2 ? 0.54 : 0.95);
  const geometry = radius
    ? new THREE.RingGeometry((radius - 0.065) * size, radius * size, 32).rotateX(-Math.PI / 2)
    : new THREE.BoxGeometry(width, height, width);
  const material = new THREE.MeshBasicMaterial({
    ...translucent, color, opacity: radius ? 0.92 : 0.48, side: THREE.DoubleSide,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, keys.length);
  mesh.frustumCulled = false;
  const matrix = new THREE.Matrix4();
  keys.forEach((key, i) => {
    const [x, z] = parseKey(key);
    mesh.setMatrixAt(i, matrix.makeTranslation(
      (x + 0.5) * size - plan.widthM / 2, y + height / 2, (z + 0.5) * size - plan.heightM / 2,
    ));
  });
  mesh.instanceMatrix.needsUpdate = true;
  group.add(mesh);
}

export function createBrainstormOverlay3D(scene: THREE.Scene) {
  const root = new THREE.Group();
  scene.add(root);
  function layer(name: string) {
    const group = new THREE.Group();
    group.name = 'brainstorm-' + name;
    root.add(group);
    return group;
  }
  const pins = layer('pins');
  const strokes = layer('strokes');
  const auras = layer('auras');
  const ghost = layer('ghost');
  const wipe = layer('ab-wipe');

  return {
    syncPins(items: readonly BrainstormPin[], plan: PlanState, baseY: number, visible: boolean) {
      clear(pins, visible);
      if (!visible || !items.length) return;
      const stems = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.012, 0.012, 0.55, 8),
        new THREE.MeshBasicMaterial({ color: 0xfff7dc }), items.length);
      stems.frustumCulled = false;
      const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.085, 16, 10),
        new THREE.MeshBasicMaterial({ toneMapped: false }), items.length);
      heads.frustumCulled = false;
      const matrix = new THREE.Matrix4();
      const color = new THREE.Color();
      const spriteScale = Math.max(0.32, Math.min(1.0, Math.min(plan.widthM, plan.heightM) / 6.0));
      items.forEach((pin, i) => {
        const x = pin.xM - plan.widthM / 2;
        const z = pin.yM - plan.heightM / 2;
        const y = baseY + (pin.elevationM ?? 0);
        const hex = colors[pin.color ?? 'amber'];
        stems.setMatrixAt(i, matrix.makeTranslation(x, y + 0.275, z));
        heads.setMatrixAt(i, matrix.makeTranslation(x, y + 0.55, z));
        heads.setColorAt(i, color.setHex(hex));
        const label = makePinLabelSprite(pin.text, hex);
        if (label) {
          label.scale.set(1.38 * spriteScale, 0.31 * spriteScale, 1);
          label.position.set(x, y + 0.55 + 0.33 * spriteScale, z);
          pins.add(label);
        }
      });
      stems.instanceMatrix.needsUpdate = true;
      heads.instanceMatrix.needsUpdate = true;
      if (heads.instanceColor) heads.instanceColor.needsUpdate = true;
      pins.add(stems, heads);
    },
    syncStrokes(items: readonly BrainstormStroke[], plan: PlanState, baseY: number, visible: boolean) {
      clear(strokes, visible);
      if (!visible) return;
      for (const stroke of items) {
        if (stroke.points.length < 2) continue;
        const strokeY = baseY + (stroke.elevationM ?? 0) + 0.065;
        const points = stroke.points.map(p =>
          new THREE.Vector3(p.xM - plan.widthM / 2, strokeY, p.yM - plan.heightM / 2));
        strokes.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),
          new THREE.LineBasicMaterial({ color: colors[stroke.color ?? 'sky'], toneMapped: false })));
      }
    },
    syncCompanionAuras(plan: PlanState, cropById: ReadonlyMap<number, Crop>, visible: boolean, baseY: number) {
      clear(auras, visible);
      if (!visible) return;
      const good = new Set<string>();
      const bad = new Set<string>();
      for (const id of new Set(Object.values(plan.planting))) {
        const sets = companionSetsFor(id, plan);
        sets.good.forEach(key => good.add(key));
        sets.bad.forEach(key => bad.add(key));
      }
      const spacing = spacingViolationSet(plan, new Map(cropById));
      const y = baseY + 0.045;
      cells(auras, plan, [...good], y, colors.emerald, 0, 0.31);
      cells(auras, plan, [...bad], y, colors.rose, 0, 0.4);
      cells(auras, plan, [...spacing], y, colors.amber, 0, 0.49);
    },
    syncGhostProposal(proposal: GhostArchitectProposal | null, plan: PlanState, baseY: number) {
      clear(ghost, !!proposal);
      if (!proposal) return;
      cells(ghost, plan, proposal.addedGround.map(g => g.key), baseY, 0x22d3ee, 0.16);
      cells(ghost, plan, proposal.addedPlanting.map(p => p.key), baseY, colors.emerald, 0.48);
    },
    syncVariantCompare(variant: PlanState | null, base: PlanState, baseY: number, wipeSplit01: number) {
      clear(wipe, !!variant);
      if (!variant) return;
      const split = (THREE.MathUtils.clamp(wipeSplit01, 0, 1) - 0.5) * base.widthM;
      const curtainGeo = new THREE.PlaneGeometry(base.heightM, 2.4);
      const curtain = new THREE.Mesh(
        curtainGeo,
        new THREE.MeshBasicMaterial({ ...translucent, color: 0x38bdf8, opacity: 0.2, side: THREE.DoubleSide }),
      );
      curtain.rotation.y = Math.PI / 2;
      curtain.position.set(split, baseY + 1.2, 0);
      const frame = new THREE.LineSegments(
        new THREE.EdgesGeometry(curtainGeo),
        new THREE.LineBasicMaterial({ color: 0x7dd3fc, toneMapped: false }),
      );
      curtain.add(frame);
      wipe.add(curtain);
      for (const field of ['ground', 'planting'] as const) {
        const keys = new Set([...Object.keys(base[field]), ...Object.keys(variant[field])]);
        const changed = [...keys].filter(key => base[field][key] !== variant[field][key] &&
          (parseKey(key)[0] + 0.5) * base.cellM - base.widthM / 2 >= split);
        const ground = field === 'ground';
        cells(wipe, base, changed, baseY, ground ? 0x2563eb : colors.emerald, ground ? 0.12 : 0.4);
      }
    },
    dispose() {
      for (const group of [pins, strokes, auras, ghost, wipe]) clear(group, false);
      root.removeFromParent();
    },
  };
}
