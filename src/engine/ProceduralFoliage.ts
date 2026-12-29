import * as THREE from 'three';

function mergeGeometriesSimple(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;

  for (const g of geos) {
    totalVerts += g.attributes.position.count;
    totalIndices += g.index ? g.index.count : g.attributes.position.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const indices = new Uint32Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;

  for (const g of geos) {
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    const count = pos.count;

    for (let i = 0; i < count; i++) {
      positions[(vOffset + i) * 3] = pos.getX(i);
      positions[(vOffset + i) * 3 + 1] = pos.getY(i);
      positions[(vOffset + i) * 3 + 2] = pos.getZ(i);

      if (norm) {
        normals[(vOffset + i) * 3] = norm.getX(i);
        normals[(vOffset + i) * 3 + 1] = norm.getY(i);
        normals[(vOffset + i) * 3 + 2] = norm.getZ(i);
      }
    }

    if (g.index) {
      const idx = g.index;
      for (let i = 0; i < idx.count; i++) {
        indices[iOffset + i] = idx.getX(i) + vOffset;
      }
      iOffset += idx.count;
    } else {
      for (let i = 0; i < count; i++) {
        indices[iOffset + i] = vOffset + i;
      }
      iOffset += count;
    }

    vOffset += count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

/**
 * Creates a realistic branching 3D tree with a tapered trunk, 5 diverging limbs,
 * and 72 individual angled leaf/sakura fronds clustered organically at the branch tips.
 * Merged into 2 BufferGeometries (trunk + leaves) for 60 FPS InstancedMesh rendering!
 */
export function createLeafyTreeGeometries(): {
  trunkGeo: THREE.BufferGeometry;
  leavesGeo: THREE.BufferGeometry;
} {
  const trunkParts: THREE.BufferGeometry[] = [];
  const leafParts: THREE.BufferGeometry[] = [];

  // Main tapered trunk
  const mainTrunk = new THREE.CylinderGeometry(0.14, 0.3, 3.2, 7);
  mainTrunk.translate(0, 1.6, 0);
  trunkParts.push(mainTrunk);

  // 5 angled diverging limbs radiating from upper trunk
  const branchSpecs = [
    { yaw: 0.2, tilt: 0.52, len: 2.0, yBase: 2.4 },
    { yaw: 1.5, tilt: 0.48, len: 1.9, yBase: 2.55 },
    { yaw: 2.8, tilt: 0.56, len: 2.1, yBase: 2.35 },
    { yaw: 4.1, tilt: 0.5, len: 1.85, yBase: 2.6 },
    { yaw: 5.3, tilt: 0.45, len: 1.95, yBase: 2.75 },
  ];

  // Helper to create an individual diamond-shaped leaf frond
  const makeLeafCard = (
    cx: number,
    cy: number,
    cz: number,
    rx: number,
    ry: number,
    rz: number,
    w: number,
    h: number
  ) => {
    const leaf = new THREE.PlaneGeometry(w, h, 1, 1);
    const p = leaf.attributes.position;
    // Taper corners slightly into a natural organic leaf silhouette
    p.setX(0, -w * 0.45);
    p.setX(1, w * 0.45);
    p.setX(2, -w * 0.35);
    p.setX(3, w * 0.35);
    leaf.rotateX(rx);
    leaf.rotateY(ry);
    leaf.rotateZ(rz);
    leaf.translate(cx, cy, cz);
    leaf.computeVertexNormals();
    return leaf;
  };

  const mat = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();

  for (let b = 0; b < branchSpecs.length; b++) {
    const bs = branchSpecs[b];
    const limb = new THREE.CylinderGeometry(0.05, 0.12, bs.len, 6);
    limb.translate(0, bs.len * 0.5, 0);
    e.set(bs.tilt, bs.yaw, 0, 'YXZ');
    q.setFromEuler(e);
    mat.compose(new THREE.Vector3(0, bs.yBase, 0), q, new THREE.Vector3(1, 1, 1));
    limb.applyMatrix4(mat);
    trunkParts.push(limb);

    // Branch tip world coordinate
    const tip = new THREE.Vector3(0, bs.len, 0).applyQuaternion(q);
    tip.y += bs.yBase;

    // Scatter 13 individual leaves/petals in a burst around each branch tip
    for (let l = 0; l < 13; l++) {
      const a1 = (l / 13) * Math.PI * 2 + b * 0.7;
      const a2 = ((l * 5) % 13) / 13;
      const rad = 0.25 + a2 * 1.15;
      const lx = tip.x + Math.cos(a1) * rad;
      const ly = tip.y + (a2 - 0.35) * 1.15;
      const lz = tip.z + Math.sin(a1) * rad;

      const rx = (a2 - 0.5) * 1.4;
      const ry = a1 + b;
      const rz = ((l % 3) - 1) * 0.45;
      const lw = 0.52 + (l % 3) * 0.14;
      const lh = 0.62 + ((l + 1) % 3) * 0.16;
      leafParts.push(makeLeafCard(lx, ly, lz, rx, ry, rz, lw, lh));
    }
  }

  // Crown apex cluster of 10 individual leaves
  for (let l = 0; l < 10; l++) {
    const a1 = (l / 10) * Math.PI * 2;
    const rad = 0.2 + (l % 3) * 0.38;
    leafParts.push(
      makeLeafCard(
        Math.cos(a1) * rad,
        4.65 + (l % 2) * 0.45,
        Math.sin(a1) * rad,
        0.4 + (l % 3) * 0.3,
        a1,
        0.2,
        0.65,
        0.72
      )
    );
  }

  return {
    trunkGeo: mergeGeometriesSimple(trunkParts),
    leavesGeo: mergeGeometriesSimple(leafParts),
  };
}
