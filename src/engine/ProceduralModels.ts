import * as THREE from 'three';

/**
 * Merges multiple BufferGeometries preserving position, normal, and UV attributes
 * so complex procedural assemblies can be rendered in a single GPU InstancedMesh draw call.
 */
export function mergeProceduralGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;

  for (const g of geos) {
    if (!g.attributes.normal) g.computeVertexNormals();
    totalVerts += g.attributes.position.count;
    totalIndices += g.index ? g.index.count : g.attributes.position.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices = new Uint32Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;

  for (const g of geos) {
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    const uv = g.attributes.uv;
    const count = pos.count;

    for (let i = 0; i < count; i++) {
      const vi3 = (vOffset + i) * 3;
      positions[vi3] = pos.getX(i);
      positions[vi3 + 1] = pos.getY(i);
      positions[vi3 + 2] = pos.getZ(i);

      if (norm) {
        normals[vi3] = norm.getX(i);
        normals[vi3 + 1] = norm.getY(i);
        normals[vi3 + 2] = norm.getZ(i);
      }

      const vi2 = (vOffset + i) * 2;
      if (uv) {
        uvs[vi2] = uv.getX(i);
        uvs[vi2 + 1] = uv.getY(i);
      } else {
        uvs[vi2] = 0;
        uvs[vi2 + 1] = 0;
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
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Procedural Japanese urban office / zakkyo tower (unit-normalized [-0.5..+0.5]
 * so it drops seamlessly into instanced scaling):
 * - Ground-floor podium base
 * - Main windowed tower shaft with cornice band
 * - Setback mechanical penthouse + rooftop HVAC / water tank + antenna mast
 */
export function createJapaneseTowerGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Ground-floor podium
  const podium = new THREE.BoxGeometry(1.02, 0.14, 1.02);
  podium.translate(0, -0.43, 0);
  parts.push(podium);

  // Main tower shaft
  const shaft = new THREE.BoxGeometry(0.96, 0.72, 0.96);
  shaft.translate(0, 0.0, 0);
  parts.push(shaft);

  // Upper cornice ledge
  const cornice = new THREE.BoxGeometry(1.02, 0.04, 1.02);
  cornice.translate(0, 0.37, 0);
  parts.push(cornice);

  // Setback upper tier
  const upperTier = new THREE.BoxGeometry(0.76, 0.12, 0.76);
  upperTier.translate(0, 0.44, 0);
  parts.push(upperTier);

  // Rooftop mechanical penthouse
  const penthouse = new THREE.BoxGeometry(0.36, 0.08, 0.34);
  penthouse.translate(0.14, 0.54, -0.1);
  parts.push(penthouse);

  // Rooftop water tank / chiller unit
  const tank = new THREE.CylinderGeometry(0.08, 0.08, 0.07, 8);
  tank.translate(-0.18, 0.535, 0.14);
  parts.push(tank);

  // Rooftop spire / antenna mast
  const mast = new THREE.CylinderGeometry(0.012, 0.022, 0.16, 6);
  mast.translate(0.14, 0.64, -0.1);
  parts.push(mast);

  return mergeProceduralGeometries(parts);
}

/**
 * Procedural Japanese suburban / coastal house (machiya / modern home, unit-normalized):
 * - Main walled house body
 * - Overhanging hipped kawara roof with ridge cap
 * - Subtle side porch eaves
 */
export function createJapaneseHouseGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Main residential body
  const body = new THREE.BoxGeometry(0.92, 0.68, 0.92);
  body.translate(0, -0.16, 0);
  parts.push(body);

  // First-floor eaves overhang
  const eaves = new THREE.BoxGeometry(1.04, 0.045, 1.04);
  eaves.translate(0, 0.19, 0);
  parts.push(eaves);

  // Hipped pitched Japanese roof
  const roof = new THREE.ConeGeometry(0.76, 0.32, 4);
  roof.rotateY(Math.PI / 4);
  roof.translate(0, 0.36, 0);
  parts.push(roof);

  // Roof ridge beam cap
  const ridge = new THREE.BoxGeometry(0.34, 0.045, 0.08);
  ridge.translate(0, 0.51, 0);
  parts.push(ridge);

  return mergeProceduralGeometries(parts);
}

/**
 * Procedural Vignoles I-profile steel railway rail extruded along Z.
 * Authentic flat foot, slender web, and rounded rail head for close-up realism.
 */
export function createRailProfileGeometry(length: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  // Cross-section centered at x = 0, bottom at y = -0.08, top at y = +0.085
  shape.moveTo(-0.068, -0.08);
  shape.lineTo(0.068, -0.08);
  shape.lineTo(0.068, -0.062);
  shape.lineTo(0.018, -0.042);
  shape.lineTo(0.018, 0.036);
  shape.lineTo(0.04, 0.048);
  shape.lineTo(0.04, 0.076);
  shape.quadraticCurveTo(0.0, 0.088, -0.04, 0.076);
  shape.lineTo(-0.04, 0.048);
  shape.lineTo(-0.018, 0.036);
  shape.lineTo(-0.018, -0.042);
  shape.lineTo(-0.068, -0.062);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: false,
    steps: 1,
    curveSegments: 4,
  });
  geo.translate(0, 0, -length * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Procedural overhead railway catenary portal gantry:
 * - Twin steel H-section masts with base plates
 * - Upper + lower truss crossbeams with diagonal web bracing
 * - Four vertical ceramic insulator droppers above both tracks
 * Positioned relative to track center (x = 0 for left track, x = 4.4 for right track).
 */
export function createCatenaryGantryGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Twin side masts at x = -2.8 and x = +7.2
  for (const mx of [-2.8, 7.2]) {
    const pole = new THREE.BoxGeometry(0.26, 6.5, 0.26);
    pole.translate(mx, 3.25, 0);
    parts.push(pole);

    const plinth = new THREE.BoxGeometry(0.56, 0.45, 0.56);
    plinth.translate(mx, 0.22, 0);
    parts.push(plinth);

    // Diagonal knee brace connecting mast to overhead beam
    const brace = new THREE.BoxGeometry(0.12, 1.35, 0.12);
    const dir = mx < 2.2 ? 1 : -1;
    brace.rotateZ(-dir * 0.78);
    brace.translate(mx + dir * 0.55, 5.45, 0);
    parts.push(brace);
  }

  // Twin horizontal truss chords spanning both tracks (x = -2.8 .. 7.2, center = 2.2)
  const lowerChord = new THREE.BoxGeometry(10.2, 0.16, 0.18);
  lowerChord.translate(2.2, 5.85, 0);
  parts.push(lowerChord);

  const upperChord = new THREE.BoxGeometry(10.2, 0.16, 0.18);
  upperChord.translate(2.2, 6.45, 0);
  parts.push(upperChord);

  // Diagonal truss web members between upper and lower chords
  for (let i = 0; i < 8; i++) {
    const cx = -2.1 + i * 1.22;
    const diag = new THREE.BoxGeometry(0.08, 0.85, 0.08);
    diag.rotateZ(i % 2 === 0 ? 0.72 : -0.72);
    diag.translate(cx, 6.15, 0);
    parts.push(diag);
  }

  // Vertical insulator droppers & contact wire steady arms over left (0.0) & right (4.4) tracks
  for (const tx of [0.0, 4.4]) {
    const dropper = new THREE.CylinderGeometry(0.055, 0.055, 0.65, 6);
    dropper.translate(tx, 5.5, 0);
    parts.push(dropper);

    const insulator = new THREE.CylinderGeometry(0.11, 0.11, 0.22, 8);
    insulator.translate(tx, 5.52, 0);
    parts.push(insulator);
  }

  return mergeProceduralGeometries(parts);
}

/**
 * Procedural reinforced-concrete Japanese viaduct T-pier (unit height [-0.5..+0.5]):
 * - Chamfered concrete column shaft
 * - Flared structural T-capital supporting deck girders
 * - Base footing plinth
 */
export function createViaductPierGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Octagonal / chamfered main column shaft
  const shaft = new THREE.CylinderGeometry(0.82, 0.92, 0.78, 8);
  shaft.rotateY(Math.PI / 8);
  shaft.translate(0, -0.02, 0);
  parts.push(shaft);

  // Flared T-head capital
  const capital = new THREE.BoxGeometry(2.3, 0.15, 1.85);
  capital.translate(0, 0.425, 0);
  parts.push(capital);

  // Ground footing plinth
  const base = new THREE.BoxGeometry(2.05, 0.12, 2.05);
  base.translate(0, -0.44, 0);
  parts.push(base);

  return mergeProceduralGeometries(parts);
}

/**
 * Procedural steel Warren railway river bridge truss bay (25m span).
 * Single merged BufferGeometry for GPU InstancedMesh rendering!
 */
export function createBridgeTrussBayGeometry(spanLength = 25): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const halfSpan = spanLength * 0.5;
  const h = 6.2;

  for (const side of [-5.2, 5.2]) {
    // Top & bottom longitudinal chords
    const topChord = new THREE.BoxGeometry(0.42, 0.42, spanLength);
    topChord.translate(side, h, 0);
    parts.push(topChord);

    const botChord = new THREE.BoxGeometry(0.44, 0.44, spanLength);
    botChord.translate(side, 0.25, 0);
    parts.push(botChord);

    // End & mid vertical posts
    for (const zOff of [-halfSpan + 0.25, 0, halfSpan - 0.25]) {
      const post = new THREE.BoxGeometry(0.38, h, 0.38);
      post.translate(side, h * 0.5, zOff);
      parts.push(post);
    }

    // Warren diagonal web struts (4 diagonals per 25m bay)
    const subSpan = spanLength / 4;
    const diagLen = Math.hypot(subSpan, h - 0.4);
    const diagAngle = Math.atan2(subSpan, h - 0.4);
    for (let i = 0; i < 4; i++) {
      const zMid = -halfSpan + (i + 0.5) * subSpan;
      const diag = new THREE.BoxGeometry(0.26, diagLen, 0.26);
      diag.rotateX(i % 2 === 0 ? diagAngle : -diagAngle);
      diag.translate(side, h * 0.5, zMid);
      parts.push(diag);
    }
  }

  // Overhead portal cross-beams & X-bracing
  for (const zOff of [-halfSpan + 0.3, 0, halfSpan - 0.3]) {
    const cross = new THREE.BoxGeometry(10.8, 0.36, 0.36);
    cross.translate(0, h, zOff);
    parts.push(cross);
  }

  return mergeProceduralGeometries(parts);
}

/**
 * Procedural trackside Japanese railway streetlamp / station yard lamp post
 * (pole + curved arm + luminaire head).
 */
export function createStreetLampGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  const pole = new THREE.CylinderGeometry(0.06, 0.1, 6.2, 6);
  pole.translate(0, 3.1, 0);
  parts.push(pole);

  const arm = new THREE.BoxGeometry(1.35, 0.08, 0.08);
  arm.translate(0.62, 6.1, 0);
  parts.push(arm);

  const hood = new THREE.BoxGeometry(0.45, 0.12, 0.22);
  hood.translate(1.22, 6.04, 0);
  parts.push(hood);

  return mergeProceduralGeometries(parts);
}
