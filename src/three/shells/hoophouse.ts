/**
 * Architectural PBR Gothic-Arch / Quonset Commercial High Tunnel (Hoophouse).
 *
 * Features:
 * - Smooth curved galvanized steel Gothic tubular arch bows (`TubeGeometry`,
 *   Ø4.5 cm, ~1.4 m spacing) with ridge & mid-slope purlins.
 * - Automatic multi-bay gutter-connected Gothic arches when widthM >= 12 m
 *   (so Farm 8's 30×16 m tunnel has real standing headroom & galvanized valley
 *   gutters instead of a flattened pancake!).
 * - Cedar baseboard (0.18 m) & hipboard (~1.0 m) with rolled-up translucent
 *   poly side curtains wrapped on horizontal steel crank pipes along both flanks.
 * - Tensioned smooth translucent double-poly curved roof skin (opacity 0.28).
 * - Framed polycarbonate end-walls with twin entrance doors on south (+Z).
 * - ZERO fake soil mounds or floor slabs.
 */
import * as THREE from 'three';
import {
  addBox,
  addCylinder,
  addPlane,
  addTube,
  createShellAssembly,
  resolveShellHeight,
  type ShellSpec,
} from './common';

/** Sample a graceful Gothic-arch point along t in [0..1] across a single bay width. */
function gothicArchXY(t: number, bayW: number, hipH: number, peakH: number): [number, number] {
  const half = bayW / 2;
  const u = (t - 0.5) * 2; // -1..+1
  const absU = Math.abs(u);
  // Subtle Gothic pointed-catenary arch profile: crisp ridge peak with broad shoulder clearance
  const x = u * half;
  const rise = peakH - hipH;
  const y = hipH + rise * Math.pow(Math.max(0, 1 - Math.pow(absU, 1.55)), 0.82);
  return [x, y];
}

/** Build a smooth lofted curved poly roof mesh for one Gothic arch bay spanning depthM. */
function buildCurvedBaySkin(
  bayCx: number,
  bayW: number,
  depthM: number,
  hipH: number,
  peakH: number,
  archSegs: number,
): THREE.BufferGeometry {
  const halfD = depthM / 2;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let zi = 0; zi <= 1; zi++) {
    const z = zi === 0 ? -halfD : halfD;
    for (let ai = 0; ai <= archSegs; ai++) {
      const t = ai / archSegs;
      const [lx, y] = gothicArchXY(t, bayW, hipH, peakH);
      positions.push(bayCx + lx, y, z);
      uvs.push(t, zi);
    }
  }

  const row = archSegs + 1;
  for (let ai = 0; ai < archSegs; ai++) {
    const a = ai;
    const b = ai + 1;
    const c = row + ai;
    const d = row + ai + 1;
    indices.push(a, c, b, b, c, d);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function makeArchHoophouseShell(spec: ShellSpec): THREE.Group {
  const H = resolveShellHeight(spec, 3.2, 1.6);
  const asm = createShellAssembly('arch:hoophouse', spec, H, 'south');
  const { root, frame, wallNorth, wallSouth, wallEast, wallWest, roof, widthM, depthM, halfW, halfD, scale } = asm;

  // Multi-bay gutter-connected arches automatically when widthM >= 12 m
  const bays = widthM >= 12 ? Math.max(2, Math.round(widthM / 7.5)) : 1;
  const bayW = widthM / bays;
  const hipH = Math.min(1.05, H * 0.36);
  const baseH = Math.min(0.18, hipH * 0.25);
  const bowR = 0.022 * (0.7 + 0.3 * scale); // Ø4.4 cm galvanized tubular steel arch

  // --- Calibrated PBR Materials ---------------------------------------------
  const galvMat = new THREE.MeshStandardMaterial({
    color: '#c2ccd6',
    roughness: 0.28,
    metalness: 0.85,
    envMapIntensity: 1.25,
  });
  const cedarMat = new THREE.MeshStandardMaterial({
    color: '#9b6a42',
    roughness: 0.86,
    metalness: 0.02,
  });
  const polyMat = new THREE.MeshStandardMaterial({
    color: '#eef6fb',
    transparent: true,
    opacity: 0.28,
    roughness: 0.22,
    metalness: 0.06,
    envMapIntensity: 1.15,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const rolledPolyMat = new THREE.MeshStandardMaterial({
    color: '#e6eff5',
    roughness: 0.42,
    metalness: 0.04,
  });
  const polycarbMat = new THREE.MeshStandardMaterial({
    color: '#e0eff8',
    transparent: true,
    opacity: 0.30,
    roughness: 0.14,
    metalness: 0.08,
    envMapIntensity: 1.3,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const windMeshMat = new THREE.MeshStandardMaterial({
    color: '#2a3038',
    transparent: true,
    opacity: 0.22,
    roughness: 0.90,
    metalness: 0.02,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  // --- 1. Curved Galvanized Steel Arch Skeleton + Cedar Base/Hipboards (`frame`)
  const bowCount = Math.max(3, Math.min(14, Math.round(depthM / 1.45) + 1));
  const archSamples = 16;

  // Outer East & West cedar baseboards, hipboards, and rolled-up poly side curtains on crank pipes
  for (const side of [-1, 1]) {
    const wx = side * (halfW - 0.025);
    // Cedar baseboard & hipboard
    addBox(frame, 0.04, baseH, depthM, wx, baseH / 2, 0, cedarMat);
    addBox(frame, 0.04, 0.09, depthM, wx, hipH, 0, cedarMat);
    // Rolled-up translucent poly side curtain bundle resting neatly on galvanized crank pipe
    const curtainY = hipH - 0.12;
    const curtainX = side * (halfW - 0.055);
    addCylinder(frame, 0.045 * (0.7 + 0.3 * scale), 0.045 * (0.7 + 0.3 * scale), depthM - 0.06, 12, curtainX, curtainY, 0, rolledPolyMat, { rotX: Math.PI / 2 });
    addCylinder(frame, 0.014, 0.014, depthM, 8, curtainX, curtainY, 0, galvMat, { rotX: Math.PI / 2 });
    // Hand-crank handle tucked neatly at south end
    addBox(frame, 0.016, 0.14, 0.016, curtainX, curtainY - 0.06, halfD - 0.03, galvMat);
  }

  // Valley gutters & interior steel posts between multi-bay arches
  for (let b = 1; b < bays; b++) {
    const gx = -halfW + b * bayW;
    addBox(frame, 0.12, 0.065, depthM, gx, hipH, 0, galvMat);
    const postCount = Math.max(2, Math.min(6, Math.round(depthM / 3.2) + 1));
    for (let i = 0; i < postCount; i++) {
      const pz = -halfD + (i / (postCount - 1)) * depthM;
      addCylinder(frame, bowR * 1.15, bowR * 1.15, hipH, 8, gx, hipH / 2, pz, galvMat);
    }
  }

  // Arches & longitudinal purlins per bay
  for (let b = 0; b < bays; b++) {
    const bayCx = -halfW + (b + 0.5) * bayW;
    const leftX = -halfW + b * bayW;
    const rightX = leftX + bayW;

    // Ridge purlin + 2 mid-slope purlins
    addCylinder(frame, bowR * 0.8, bowR * 0.8, depthM, 8, bayCx, H - bowR, 0, galvMat, { rotX: Math.PI / 2 });
    for (const pt of [0.25, 0.75]) {
      const [px, py] = gothicArchXY(pt, bayW, hipH, H);
      addCylinder(frame, bowR * 0.65, bowR * 0.65, depthM, 8, bayCx + px, py - bowR * 0.6, 0, galvMat, { rotX: Math.PI / 2 });
    }

    for (let i = 0; i < bowCount; i++) {
      const bz = -halfD + (i / (bowCount - 1)) * depthM;
      const zAdj = i === 0 ? bz + bowR : i === bowCount - 1 ? bz - bowR : bz;

      // Vertical straight ground-post legs on outer walls (0..hipH)
      if (b === 0) addCylinder(frame, bowR, bowR, hipH, 8, leftX + bowR, hipH / 2, zAdj, galvMat);
      if (b === bays - 1) addCylinder(frame, bowR, bowR, hipH, 8, rightX - bowR, hipH / 2, zAdj, galvMat);

      // Smooth curved Gothic tubular steel arch bow
      const pts: THREE.Vector3[] = [];
      for (let s = 0; s <= archSamples; s++) {
        const [lx, y] = gothicArchXY(s / archSamples, bayW - bowR * 2, hipH, H - bowR);
        pts.push(new THREE.Vector3(bayCx + lx, y, zAdj));
      }
      addTube(frame, pts, bowR, 18, 7, galvMat);
    }
  }

  // --- 2. Side Wall Windbreak Skirts (`wallEast`, `wallWest`) ---------------
  const skirtH = Math.max(0.05, hipH - baseH - 0.16);
  if (skirtH > 0.05) {
    const skirtMidY = baseH + skirtH / 2;
    addPlane(wallEast, depthM, skirtH, halfW - 0.012, skirtMidY, 0, windMeshMat, { rotY: Math.PI / 2 });
    addPlane(wallWest, depthM, skirtH, -halfW + 0.012, skirtMidY, 0, windMeshMat, { rotY: -Math.PI / 2 });
  }

  // --- 3. Framed Polycarbonate End-Walls (`wallNorth`, `wallSouth`) ---------
  const buildEndWall = (parent: THREE.Object3D, zPos: number, withDoor: boolean) => {
    const doorW = Math.min(1.6, bayW * 0.44);
    const doorH = Math.min(2.05, H * 0.72);
    const doorBay = Math.floor(bays / 2);

    for (let b = 0; b < bays; b++) {
      const bayCx = -halfW + (b + 0.5) * bayW;
      const shape = new THREE.Shape();
      shape.moveTo(-bayW / 2, 0);
      shape.lineTo(bayW / 2, 0);
      shape.lineTo(bayW / 2, hipH);
      for (let s = archSamples; s >= 0; s--) {
        const [lx, y] = gothicArchXY(s / archSamples, bayW, hipH, H);
        shape.lineTo(lx, y);
      }
      shape.lineTo(-bayW / 2, 0);
      shape.closePath();

      // Carve central twin doorway out of the center bay on the south end-wall
      if (withDoor && b === doorBay && doorW > 0.35 && doorH > 0.6) {
        const hole = new THREE.Path();
        hole.moveTo(-doorW / 2, 0.02);
        hole.lineTo(doorW / 2, 0.02);
        hole.lineTo(doorW / 2, doorH);
        hole.lineTo(-doorW / 2, doorH);
        hole.closePath();
        shape.holes.push(hole);

        // Cedar & steel framed doorway jambs + lintel + twin hinged polycarbonate door leaves
        addBox(frame, 0.055, doorH, 0.055, bayCx - doorW / 2, doorH / 2, zPos, cedarMat);
        addBox(frame, 0.055, doorH, 0.055, bayCx + doorW / 2, doorH / 2, zPos, cedarMat);
        addBox(frame, doorW + 0.11, 0.06, 0.055, bayCx, doorH, zPos, cedarMat);
        // Vertical studs rising from door posts up to the arch
        for (const side of [-1, 1]) {
          const sx = side * (doorW / 2);
          const tArch = (sx / bayW) + 0.5;
          const [, topY] = gothicArchXY(tArch, bayW, hipH, H);
          if (topY > doorH + 0.05) {
            addBox(parent, 0.045, topY - doorH, 0.045, bayCx + sx, (topY + doorH) / 2, zPos, cedarMat);
          }
        }
        // Twin polycarbonate doors propped open slightly inward (stays strictly inside footprint!)
        const leafW = doorW * 0.48;
        for (const side of [-1, 1]) {
          const leaf = new THREE.Group();
          leaf.position.set(bayCx + side * (doorW / 2 - 0.02), 0, zPos);
          leaf.rotation.y = side * -1.2;
          const lx = -side * (leafW / 2);
          addBox(leaf, leafW, 0.045, 0.032, lx, 0.05, 0, cedarMat);
          addBox(leaf, leafW, 0.045, 0.032, lx, doorH - 0.04, 0, cedarMat);
          addBox(leaf, leafW, 0.036, 0.032, lx, doorH * 0.48, 0, cedarMat);
          addBox(leaf, 0.045, doorH - 0.04, 0.032, -side * (leafW - 0.02), doorH / 2, 0, cedarMat);
          addBox(leaf, 0.045, doorH - 0.04, 0.032, -side * 0.02, doorH / 2, 0, cedarMat);
          addPlane(leaf, leafW - 0.06, doorH - 0.10, lx, doorH / 2, 0, polycarbMat);
          parent.add(leaf);
        }
      } else {
        // Horizontal transom + vertical end-wall framing studs
        addBox(parent, bayW - 0.08, 0.045, 0.045, bayCx, hipH, zPos, cedarMat);
        for (const frac of [-0.25, 0, 0.25]) {
          const sx = frac * bayW;
          const [, topY] = gothicArchXY(frac + 0.5, bayW, hipH, H);
          addBox(parent, 0.045, topY - 0.04, 0.045, bayCx + sx, topY / 2, zPos, cedarMat);
        }
      }

      const endGeo = new THREE.ShapeGeometry(shape);
      const endMesh = new THREE.Mesh(endGeo, polycarbMat);
      endMesh.position.set(bayCx, 0, zPos);
      parent.add(endMesh);
    }
  };

  buildEndWall(wallNorth, -halfD + 0.02, false);
  buildEndWall(wallSouth, halfD - 0.02, true);

  // --- 4. Smooth Curved Double-Poly Roof Skin (`roof`) ----------------------
  for (let b = 0; b < bays; b++) {
    const bayCx = -halfW + (b + 0.5) * bayW;
    const skinGeo = buildCurvedBaySkin(bayCx, bayW, depthM, hipH, H, archSamples);
    const skinMesh = new THREE.Mesh(skinGeo, polyMat);
    skinMesh.receiveShadow = false;
    skinMesh.castShadow = false;
    roof.add(skinMesh);
  }

  return root;
}
