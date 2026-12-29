import * as THREE from 'three';
import type { TimeOfDay, TrainSpec } from '../types/sim';
import { createVolumetricHeadlightBeams } from './VolumetricLight';

export interface TrainRig {
  cars: THREE.Group[];
  headlightBeam: THREE.SpotLight;
  headlightTarget: THREE.Object3D;
  headlightMeshes: THREE.Mesh[];
  setHeadlights: (on: boolean) => void;
  setLeadExteriorVisible: (visible: boolean) => void;
  updateDynamic: (speedMs: number, dt: number, notch: number, timeS: number) => void;
}

export interface CockpitRig {
  group: THREE.Group;
  leverPivot: THREE.Group;
  wiperLeft: THREE.Group;
  wiperRight: THREE.Group;
  speedBarMesh: THREE.Mesh;
  update: (notch: number, speedRatio: number, wipersOn: boolean, timeS: number) => void;
}

function createDestinationTexture(text: string, bg: string, fg: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = fg;
  ctx.font = 'bold 28px "Noto Sans JP", "Inter", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 33);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Subtle micro-grain paint roughness variation so train clearcoat paint
 * feels like real metallic lacquer rather than a flat plastic shader.
 */
function createPaintMicroNoise(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = 225 + Math.floor(Math.random() * 28);
    img.data[i * 4] = v;
    img.data[i * 4 + 1] = v;
    img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 2);
  return tex;
}

/**
 * Creates a rounded, contoured high-poly railway carbody cross-section
 * extruded along Z, replacing plain rectangular placeholder boxes.
 */
function createSculptedCarBodyGeometry(width: number, height: number, length: number): THREE.BufferGeometry {
  const hw = width * 0.5;
  const shape = new THREE.Shape();
  // Tumblehome lower skirt -> curved waist -> rounded roof crown
  shape.moveTo(-hw * 0.88, 0);
  shape.lineTo(hw * 0.88, 0);
  shape.quadraticCurveTo(hw, 0.16, hw, 0.55);
  shape.lineTo(hw, height - 0.58);
  shape.quadraticCurveTo(hw, height - 0.08, hw * 0.72, height);
  shape.lineTo(-hw * 0.72, height);
  shape.quadraticCurveTo(-hw, height - 0.08, -hw, height - 0.58);
  shape.lineTo(-hw, 0.55);
  shape.quadraticCurveTo(-hw, 0.16, -hw * 0.88, 0);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: true,
    bevelSegments: 3,
    steps: 1,
    bevelSize: 0.06,
    bevelThickness: 0.08,
    curveSegments: 10,
  });
  geo.translate(0, 0, -length * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a smooth, high-poly lofted N700S Shinkansen aerodynamic duckbill nose
 * extending from z = 0 (flush with main carbody) forward to z = -noseLength!
 */
function createShinkansenNoseGeometry(
  width: number,
  height: number,
  noseLength: number
): THREE.BufferGeometry {
  const rings = 22;
  const segs = 24;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const hw = width * 0.5 + 0.06; // matches ExtrudeGeometry bevel outer edge
  const bodyH = height;

  for (let r = 0; r <= rings; r++) {
    const t = r / rings; // 0 = rear seam (flush with body), 1 = aerodynamic nose tip
    const z = -t * noseLength;

    // Width tapers smoothly with N700S aero-double-wing profile
    const widthScale = Math.pow(1 - Math.pow(t, 1.85), 0.55);
    // Roof drops steeply over the cockpit (t=0.25..0.55) then flattens into the duckbill snout
    const roofDrop =
      t < 0.25
        ? t * 0.22
        : 0.055 + Math.pow((t - 0.25) / 0.75, 1.15) * 0.72;
    const hTop = Math.max(0.28, bodyH * (1 - roofDrop));
    // Lower chin curves gently upward at the very tip
    const hBot = Math.pow(t, 2.8) * 0.34;
    const ringH = Math.max(0.12, hTop - hBot);
    const ringHalfW = Math.max(0.08, hw * widthScale);

    for (let s = 0; s <= segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);

      // Superellipse cross-section: flat bottom, gently rounded sides & sleek crown
      const sx = Math.sign(ca) * Math.pow(Math.abs(ca), 0.72) * ringHalfW;
      const rawY = Math.sign(sa) * Math.pow(Math.abs(sa), 0.78);
      const sy = hBot + (rawY * 0.5 + 0.5) * ringH;

      positions.push(sx, sy, z);
      uvs.push(s / segs, t);
    }
  }

  const stride = segs + 1;
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const a = r * stride + s;
      const b = a + 1;
      const c = (r + 1) * stride + s;
      const d = c + 1;
      // Outward-facing CCW winding when looking from outside the nose toward the center axis
      indices.push(a, d, b);
      indices.push(a, c, d);
    }
  }

  // Solid front tip cap so the nose tip has zero opening
  const tipCenterIdx = positions.length / 3;
  const tipBot = 0.34;
  const tipTop = Math.max(0.28, bodyH * (1 - (0.055 + 0.72)));
  positions.push(0, (tipBot + tipTop) * 0.5, -noseLength - 0.04);
  uvs.push(0.5, 1.0);
  const lastRingStart = rings * stride;
  for (let s = 0; s < segs; s++) {
    indices.push(lastRingStart + s, tipCenterIdx, lastRingStart + s + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a detailed high-poly bogie truck with wheel arches, axle boxes,
 * suspension springs, and 4 separate spinning steel wheels.
 */
function buildDetailedBogie(
  trackGauge: number,
  frameMat: THREE.Material,
  wheelMat: THREE.Material,
  discMat: THREE.Material,
  outWheels: THREE.Mesh[]
): THREE.Group {
  const bogie = new THREE.Group();

  // Side bogie beams & recessed wheel arches
  for (const side of [-1, 1]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.34, 2.7), frameMat);
    beam.position.set(side * (trackGauge + 0.18), 0.52, 0);
    beam.castShadow = true;
    bogie.add(beam);

    // Coil spring dampers
    const spring = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.32, 10), frameMat);
    spring.position.set(side * (trackGauge + 0.18), 0.74, 0);
    bogie.add(spring);
  }

  // Cross bolster
  const bolster = new THREE.Mesh(new THREE.BoxGeometry(trackGauge * 2 + 0.3, 0.24, 0.55), frameMat);
  bolster.position.set(0, 0.58, 0);
  bogie.add(bolster);

  // Two wheelsets (front & rear axles) with separate high-poly spinning wheels
  const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.14, 20);
  wheelGeo.rotateZ(Math.PI / 2);
  const flangeGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.03, 20);
  flangeGeo.rotateZ(Math.PI / 2);
  const discGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.16, 14);
  discGeo.rotateZ(Math.PI / 2);
  const axleGeo = new THREE.CylinderGeometry(0.08, 0.08, trackGauge * 2 + 0.25, 10);
  axleGeo.rotateZ(Math.PI / 2);

  for (const zOff of [-1.05, 1.05]) {
    const axle = new THREE.Mesh(axleGeo, frameMat);
    axle.position.set(0, 0.44, zOff);
    bogie.add(axle);

    for (const side of [-1, 1]) {
      const wheel = new THREE.Mesh(wheelGeo, wheelMat);
      wheel.position.set(side * trackGauge, 0.44, zOff);
      wheel.castShadow = true;

      const flange = new THREE.Mesh(flangeGeo, wheelMat);
      flange.position.x = -side * 0.06;
      wheel.add(flange);

      const disc = new THREE.Mesh(discGeo, discMat);
      wheel.add(disc);

      bogie.add(wheel);
      outWheels.push(wheel);
    }
  }

  return bogie;
}

export function buildTrainConsist(
  spec: TrainSpec,
  timeOfDay: TimeOfDay,
  isSubway: boolean
): TrainRig {
  const cars: THREE.Group[] = [];
  const headlightMeshes: THREE.Mesh[] = [];
  const spinningWheels: THREE.Mesh[] = [];
  const pantographSparks: THREE.Mesh[] = [];

  const paintNoise = createPaintMicroNoise();
  const windowGlow = isSubway || timeOfDay === 'night' ? 1.35 : timeOfDay === 'sunset' ? 0.55 : 0.1;

  // 7. Physical Material with Clear Coat over metallic automotive/railway paint
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: spec.primaryColor,
    roughness: spec.noseStyle === 'shinkansen' ? 0.22 : 0.28,
    roughnessMap: paintNoise,
    metalness: spec.noseStyle === 'commuter' ? 0.78 : 0.34,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    ior: 1.52,
    reflectivity: 0.95,
    envMapIntensity: 1.35,
  });

  const secondaryMat = new THREE.MeshPhysicalMaterial({
    color: spec.secondaryColor,
    roughness: 0.3,
    metalness: 0.48,
    clearcoat: 0.9,
    clearcoatRoughness: 0.1,
    ior: 1.5,
    envMapIntensity: 1.25,
  });

  const accentMat = new THREE.MeshPhysicalMaterial({
    color: spec.accentColor,
    roughness: 0.22,
    metalness: 0.28,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    ior: 1.52,
    envMapIntensity: 1.3,
  });

  const roofMat = new THREE.MeshStandardMaterial({
    color: spec.noseStyle === 'shinkansen' ? '#E4E9F0' : '#7C8692',
    roughness: 0.54,
    metalness: 0.36,
    envMapIntensity: 1.0,
  });

  const bogieMat = new THREE.MeshStandardMaterial({
    color: '#1C2026',
    roughness: 0.78,
    metalness: 0.48,
  });

  const wheelSteelMat = new THREE.MeshStandardMaterial({
    color: '#9BA5B2',
    roughness: 0.24,
    metalness: 0.94,
    envMapIntensity: 1.45,
  });

  const brakeDiscMat = new THREE.MeshStandardMaterial({
    color: '#5B6470',
    roughness: 0.42,
    metalness: 0.82,
    envMapIntensity: 1.2,
  });

  // Separate physical glass windows
  const windowMat = new THREE.MeshPhysicalMaterial({
    color: isSubway || timeOfDay === 'night' ? '#FFE9B8' : '#162436',
    emissive: '#FFD27D',
    emissiveIntensity: windowGlow,
    roughness: 0.04,
    metalness: 0.12,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    ior: 1.52,
    reflectivity: 1.0,
    envMapIntensity: 1.6,
  });

  const darkGlassMat = new THREE.MeshPhysicalMaterial({
    color: '#0C1520',
    roughness: 0.04,
    metalness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    ior: 1.52,
    reflectivity: 1.0,
    envMapIntensity: 1.65,
  });

  // 11. HDR Emissive lights (> 1.0 so ONLY these bright emissives bloom!)
  const headlightMat = new THREE.MeshStandardMaterial({
    color: '#FFFFFF',
    emissive: '#FFF4CC',
    emissiveIntensity: 3.4,
    toneMapped: false,
  });

  const taillightMat = new THREE.MeshStandardMaterial({
    color: '#FF3B3B',
    emissive: '#FF1E1E',
    emissiveIntensity: 2.8,
    toneMapped: false,
  });

  // HDR Pantograph electric arc / spark flame (> white, blooms selectively)
  const sparkMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.4, 3.1, 4.5), // HDR electric blue-white plasma
    toneMapped: false,
    transparent: true,
    opacity: 0.92,
  });

  const destLabels: Record<string, string> = {
    metro: '銀座線 渋谷',
    yamanote: '山手線 内回り',
    chuo: '中央線 快速',
    osaka323: '大阪環状線',
    enoden: '江ノ電 藤沢',
    shinkansen: 'のぞみ N700S',
    e5_hayabusa: 'はやぶさ E5',
    e7_kagayaki: 'かがやき E7',
    kyushu800: 'つばめ 800',
    h5_hokkaido: 'はやぶさ H5',
  };
  const destLabel = destLabels[spec.id] ?? spec.japaneseName;
  const destTex = createDestinationTexture(destLabel, '#0E1217', spec.accentColor);
  const destMat = new THREE.MeshBasicMaterial({ map: destTex });

  const { carLength: L, carWidth: W, carHeight: H } = spec;
  const gauge = spec.id === 'shinkansen' ? 0.72 : 0.56;

  for (let i = 0; i < spec.carCount; i++) {
    const car = new THREE.Group();
    const isLead = i === 0;
    const isTail = i === spec.carCount - 1;

    // 6. Detailed Bogies & Separate Spinning Wheels (front & rear per car)
    const frontBogie = buildDetailedBogie(gauge, bogieMat, wheelSteelMat, brakeDiscMat, spinningWheels);
    frontBogie.position.z = -L * 0.32;
    car.add(frontBogie);

    const rearBogie = buildDetailedBogie(gauge, bogieMat, wheelSteelMat, brakeDiscMat, spinningWheels);
    rearBogie.position.z = L * 0.32;
    car.add(rearBogie);

    // Underbody equipment boxes between bogies
    const underEquip = new THREE.Mesh(
      new THREE.BoxGeometry(W * 0.68, 0.46, L * 0.36),
      bogieMat
    );
    underEquip.position.set(0, 0.56, 0);
    underEquip.castShadow = true;
    car.add(underEquip);

    // Inter-car flexible gangway bellows (between cars)
    if (!isTail) {
      const gangway = new THREE.Mesh(
        new THREE.BoxGeometry(W * 0.62, H * 0.68, 0.65),
        bogieMat
      );
      gangway.position.set(0, 0.85 + H * 0.34, L * 0.5 + 0.15);
      car.add(gangway);
    }

    // Sculpted beveled high-poly main body
    const noseLen = spec.noseStyle === 'shinkansen' ? 7.4 : 0;
    const noseOffset = spec.noseStyle === 'shinkansen' && (isLead || isTail) ? noseLen : 0;
    const mainLen = L - 0.55 - noseOffset;
    const bodyGeo = createSculptedCarBodyGeometry(W, H - 0.72, mainLen);
    const mainBody = new THREE.Mesh(bodyGeo, bodyMat);
    mainBody.position.y = 0.82;
    if (isLead && noseOffset > 0) mainBody.position.z = noseOffset / 2;
    if (isTail && noseOffset > 0) mainBody.position.z = -noseOffset / 2;
    mainBody.castShadow = true;
    mainBody.receiveShadow = true;
    car.add(mainBody);

    // Roof HVAC units (detailed multi-part)
    for (const zOff of [-mainLen * 0.25, mainLen * 0.25]) {
      const hvac = new THREE.Mesh(
        new THREE.BoxGeometry(W * 0.54, 0.28, 2.8),
        roofMat
      );
      hvac.position.set(0, H + 0.22, mainBody.position.z + zOff);
      hvac.castShadow = true;
      car.add(hvac);
    }

    // Articulated Scissor Pantograph + HDR Spark Emitter on alternating cars
    if (i % 2 === 1) {
      const pantoGroup = new THREE.Group();
      pantoGroup.position.set(0, H + 0.18, 0);

      const pantoBase = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.14, 1.3), bogieMat);
      pantoGroup.add(pantoBase);

      const lowerArm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.9, 0.1), wheelSteelMat);
      lowerArm.position.set(0, 0.45, -0.2);
      lowerArm.rotation.x = 0.48;
      pantoGroup.add(lowerArm);

      const upperArm = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.9, 0.09), wheelSteelMat);
      upperArm.position.set(0, 1.05, 0.05);
      upperArm.rotation.x = -0.48;
      pantoGroup.add(upperArm);

      const collectorHead = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.06, 0.16), wheelSteelMat);
      collectorHead.position.set(0, 1.44, 0.22);
      pantoGroup.add(collectorHead);

      // HDR emissive electric arc spark/flame at contact wire
      const spark = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 1), sparkMat);
      spark.position.set(0, 1.54, 0.22);
      spark.visible = false;
      pantoGroup.add(spark);
      pantographSparks.push(spark);

      car.add(pantoGroup);
    }

    // Side livery stripes, door seams & recessed physical glass windows
    // Note: ExtrudeGeometry bevelSize=0.06 expands exterior wall to W/2 + 0.06
    const outerX = W / 2 + 0.065;
    for (const side of [-1, 1]) {
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(0.04, spec.noseStyle === 'shinkansen' ? 0.28 : 0.36, mainLen * 0.99),
        accentMat
      );
      stripe.position.set(
        side * (outerX + 0.01),
        spec.noseStyle === 'shinkansen' ? 1.82 : 1.5,
        mainBody.position.z
      );
      car.add(stripe);

      if (spec.noseStyle === 'shinkansen') {
        const thinStripe = new THREE.Mesh(
          new THREE.BoxGeometry(0.04, 0.11, mainLen * 0.99),
          accentMat
        );
        thinStripe.position.set(side * (outerX + 0.01), 1.46, mainBody.position.z);
        car.add(thinStripe);
      }

      // Separate framed glass windows
      const winCount = spec.noseStyle === 'shinkansen' ? 8 : 5;
      const winSpan = mainLen * 0.84;
      const winStep = winSpan / winCount;
      const winW = winStep * 0.64;
      const winH = spec.noseStyle === 'shinkansen' ? 0.66 : 0.94;
      for (let w = 0; w < winCount; w++) {
        const wz = mainBody.position.z - winSpan / 2 + winStep * (w + 0.5);
        const frame = new THREE.Mesh(
          new THREE.BoxGeometry(0.04, winH + 0.09, winW + 0.09),
          bogieMat
        );
        frame.position.set(side * (outerX + 0.005), 2.46, wz);
        car.add(frame);

        const winMesh = new THREE.Mesh(
          new THREE.BoxGeometry(0.05, winH, winW),
          windowMat
        );
        winMesh.position.set(side * (outerX + 0.018), 2.46, wz);
        car.add(winMesh);
      }
    }

    // Helper to build a sleek N700S aerodynamic nose assembly pointing along -Z
    const buildN700SNose = (isRearTail: boolean) => {
      const noseGroup = new THREE.Group();
      const noseGeo = createShinkansenNoseGeometry(W, H - 0.72, noseLen);
      const noseMesh = new THREE.Mesh(noseGeo, bodyMat);
      noseMesh.position.y = 0.82;
      noseMesh.castShadow = true;
      noseMesh.receiveShadow = true;
      noseGroup.add(noseMesh);

      // Swept panoramic tinted cockpit windshield sitting cleanly on the upper slope
      const canopy = new THREE.Mesh(
        new THREE.BoxGeometry(W * 0.68, 0.52, 1.95),
        darkGlassMat
      );
      canopy.position.set(0, 2.74, -2.05);
      canopy.rotation.x = -0.34;
      noseGroup.add(canopy);

      // Sweeping JR Central twin blue aero side stripes tapering along the duckbill nose
      for (const side of [-1, 1]) {
        const aeroStripe = new THREE.Mesh(
          new THREE.BoxGeometry(0.06, 0.24, noseLen * 0.62),
          accentMat
        );
        aeroStripe.position.set(side * (W * 0.44), 1.72, -noseLen * 0.3);
        aeroStripe.rotation.y = side * -0.14;
        noseGroup.add(aeroStripe);

        // Recessed LED headlight / taillight pods on the N700S cheeks
        const pod = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.72), bogieMat);
        pod.position.set(side * 0.92, 2.02, -3.55);
        pod.rotation.y = side * -0.18;
        pod.rotation.x = -0.22;
        noseGroup.add(pod);

        const lamp = new THREE.Mesh(
          new THREE.BoxGeometry(0.32, 0.11, 0.52),
          isRearTail ? taillightMat : headlightMat
        );
        lamp.position.set(side * 0.92, 2.05, -3.65);
        lamp.rotation.y = side * -0.18;
        lamp.rotation.x = -0.22;
        noseGroup.add(lamp);
        if (!isRearTail) headlightMeshes.push(lamp);
      }

      return noseGroup;
    };

    // Helper to build a crisp, proud front/rear cab face with panoramic front window,
    // wipers, LED destination sign, and headlights/taillights (never buried in bevel!)
    const buildCabEndFace = (isRearTail: boolean) => {
      const cabGroup = new THREE.Group();
      const lampMat = isRearTail ? taillightMat : headlightMat;

      if (spec.noseStyle === 'commuter') {
        // JR East E235 / E233 / JR West 323 modern front face with colored outer frame + black glass mask
        const outerFrame = new THREE.Mesh(
          new THREE.BoxGeometry(W * 1.0, H - 0.84, 0.14),
          accentMat
        );
        outerFrame.position.set(0, 0.82 + (H - 0.72) / 2, -0.04);
        cabGroup.add(outerFrame);

        const blackFace = new THREE.Mesh(
          new THREE.BoxGeometry(W * 0.86, H - 1.12, 0.16),
          secondaryMat
        );
        blackFace.position.set(0, 0.84 + (H - 0.72) / 2, -0.08);
        cabGroup.add(blackFace);

        // Large panoramic front window (clearly visible glossy dark glass + subtle silver frame)
        const winFrame = new THREE.Mesh(
          new THREE.BoxGeometry(W * 0.82, 1.24, 0.08),
          wheelSteelMat
        );
        winFrame.position.set(0, 2.52, -0.15);
        cabGroup.add(winFrame);

        const frontGlass = new THREE.Mesh(
          new THREE.BoxGeometry(W * 0.76, 1.14, 0.1),
          darkGlassMat
        );
        frontGlass.position.set(0, 2.52, -0.17);
        cabGroup.add(frontGlass);

        // Center divider mullion & exterior windshield wipers
        const mullion = new THREE.Mesh(
          new THREE.BoxGeometry(0.06, 1.14, 0.12),
          bogieMat
        );
        mullion.position.set(0.18, 2.52, -0.18);
        cabGroup.add(mullion);

        for (const wx of [-0.45, 0.52]) {
          const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.58, 0.03), bogieMat);
          wiper.position.set(wx, 2.25, -0.23);
          wiper.rotation.z = -0.35;
          cabGroup.add(wiper);
        }

        // Glowing LED destination board
        const destBoard = new THREE.Mesh(new THREE.PlaneGeometry(1.42, 0.34), destMat);
        destBoard.rotation.y = Math.PI;
        destBoard.position.set(0, 3.28, -0.19);
        cabGroup.add(destBoard);

        // Upper twin LED headlights / taillights
        for (const side of [-1, 1]) {
          const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.1), lampMat);
          hl.position.set(side * 0.96, 3.28, -0.18);
          cabGroup.add(hl);
          if (!isRearTail) headlightMeshes.push(hl);
        }
      } else {
        // Tokyo Metro 1000 Ginza Line rounded warm-orange front with panoramic window & classic round lamps
        const facePlate = new THREE.Mesh(
          new THREE.BoxGeometry(W * 0.98, H - 0.8, 0.16),
          bodyMat
        );
        facePlate.position.set(0, 0.82 + (H - 0.72) / 2, -0.05);
        cabGroup.add(facePlate);

        const winFrame = new THREE.Mesh(
          new THREE.BoxGeometry(W * 0.84, 1.12, 0.08),
          wheelSteelMat
        );
        winFrame.position.set(0, 2.44, -0.14);
        cabGroup.add(winFrame);

        const frontGlass = new THREE.Mesh(
          new THREE.BoxGeometry(W * 0.78, 1.02, 0.1),
          darkGlassMat
        );
        frontGlass.position.set(0, 2.44, -0.16);
        cabGroup.add(frontGlass);

        const destBoard = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.32), destMat);
        destBoard.rotation.y = Math.PI;
        destBoard.position.set(0, 3.12, -0.18);
        cabGroup.add(destBoard);

        for (const side of [-1, 1]) {
          const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.12, 18), wheelSteelMat);
          bezel.rotation.x = Math.PI / 2;
          bezel.position.set(side * 0.78, 1.38, -0.15);
          cabGroup.add(bezel);

          const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.14, 18), lampMat);
          hl.rotation.x = Math.PI / 2;
          hl.position.set(side * 0.78, 1.38, -0.17);
          cabGroup.add(hl);
          if (!isRearTail) headlightMeshes.push(hl);
        }
      }

      return cabGroup;
    };

    // Lead car front face / aerodynamic nose
    if (isLead) {
      const frontCapZ = mainBody.position.z - mainLen * 0.5 - 0.06;
      if (spec.noseStyle === 'shinkansen') {
        const leadNose = buildN700SNose(false);
        leadNose.position.z = mainBody.position.z - mainLen * 0.5 + 0.04;
        car.add(leadNose);
      } else {
        const frontCab = buildCabEndFace(false);
        frontCab.position.z = frontCapZ;
        car.add(frontCab);
      }
    }

    // Tail car aerodynamic rear nose (Shinkansen) or rear cab with front/rear window & taillights
    if (isTail) {
      const backCapZ = mainBody.position.z + mainLen * 0.5 + 0.06;
      if (spec.noseStyle === 'shinkansen') {
        const tailNose = buildN700SNose(true);
        tailNose.rotation.y = Math.PI;
        tailNose.position.z = mainBody.position.z + mainLen * 0.5 - 0.04;
        car.add(tailNose);
      } else {
        const rearCab = buildCabEndFace(true);
        rearCab.rotation.y = Math.PI;
        rearCab.position.z = backCapZ;
        car.add(rearCab);
      }
    }

    cars.push(car);
  }

  // Real SpotLight attached to lead car for headlights with shadow mapping at night & in tunnels
  const headlightBeam = new THREE.SpotLight(
    '#FFF3D1',
    isSubway || timeOfDay === 'night' ? 120 : 20,
    240,
    Math.PI / 5.2,
    0.52,
    1.15
  );
  headlightBeam.position.set(0, 2.05, -L / 2 - 0.3);
  if (isSubway || timeOfDay === 'night') {
    headlightBeam.castShadow = true;
    headlightBeam.shadow.mapSize.set(1024, 1024);
    headlightBeam.shadow.camera.near = 1.5;
    headlightBeam.shadow.camera.far = 160;
    headlightBeam.shadow.bias = -0.0004;
    headlightBeam.shadow.normalBias = 0.03;
  }

  const headlightTarget = new THREE.Object3D();
  headlightTarget.position.set(0, 0.5, -L / 2 - 65);

  cars[0].add(headlightBeam);
  cars[0].add(headlightTarget);
  headlightBeam.target = headlightTarget;

  // 7. 3D Volumetric Headlight Light Cones (Fresnel edge fade + mist turbulence)
  const volIntensity = isSubway
    ? 0.42
    : timeOfDay === 'night'
      ? 0.38
      : timeOfDay === 'sunset'
        ? 0.22
        : 0.08;
  const volHalfX = spec.noseStyle === 'shinkansen' ? 0.72 : 0.84;
  const volY = spec.noseStyle === 'shinkansen' ? 1.55 : 2.15;
  const volumetricBeams = createVolumetricHeadlightBeams(
    volHalfX,
    volY,
    -L / 2 - 0.15,
    volIntensity,
    '#FFF2CC'
  );
  cars[0].add(volumetricBeams.group);

  const setHeadlights = (on: boolean) => {
    headlightBeam.visible = on;
    volumetricBeams.setVisible(on);
    for (const m of headlightMeshes) {
      const mat = m.material as THREE.MeshStandardMaterial;
      mat.emissiveIntensity = on ? 3.4 : 0.04;
    }
  };

  // Hide lead car exterior in cockpit mode so the nose/glass never clips the camera
  const setLeadExteriorVisible = (visible: boolean) => {
    if (cars[0]) {
      cars[0].visible = visible;
    }
  };

  const updateDynamic = (speedMs: number, dt: number, notch: number, timeS: number) => {
    volumetricBeams.update(timeS);

    // Rotate all separate steel wheels proportionally to linear track speed (r = 0.42m)
    const wheelDelta = (speedMs * dt) / 0.42;
    for (let i = 0; i < spinningWheels.length; i++) {
      spinningWheels[i].rotation.x -= wheelDelta;
    }

    // Occasional bright HDR electric pantograph sparks when accelerating at speed
    const canSpark = notch >= 2 && speedMs > 12;
    for (let i = 0; i < pantographSparks.length; i++) {
      const spark = pantographSparks[i];
      const pulse = Math.sin(timeS * 31.7 + i * 7.3) * Math.sin(timeS * 13.1 + i * 2.1);
      const active = canSpark && pulse > 0.78;
      spark.visible = active;
      if (active) {
        const s = 0.75 + (pulse - 0.78) * 3.8;
        spark.scale.set(s, s * 1.35, s);
        spark.rotation.y = timeS * 18;
      }
    }
  };

  return {
    cars,
    headlightBeam,
    headlightTarget,
    headlightMeshes,
    setHeadlights,
    setLeadExteriorVisible,
    updateDynamic,
  };
}

export function buildCockpitInterior(spec: TrainSpec): CockpitRig {
  const group = new THREE.Group();

  const consoleMat = new THREE.MeshStandardMaterial({
    color: '#1A1E24',
    roughness: 0.62,
    metalness: 0.28,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: '#2E3542',
    roughness: 0.45,
    metalness: 0.48,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: spec.accentColor,
    emissive: spec.accentColor,
    emissiveIntensity: 0.85,
    roughness: 0.28,
  });
  const wiperMat = new THREE.MeshStandardMaterial({
    color: '#121519',
    roughness: 0.4,
    metalness: 0.6,
  });

  // Low-profile ergonomic dashboard positioned neatly at bottom edge of viewport
  // so the driver has an unobstructed panoramic view of the rails, stop zone & Mt. Fuji
  const desk = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.42, 0.72), consoleMat);
  desk.position.set(0, -0.68, -0.92);
  desk.rotation.x = 0.2;
  group.add(desk);

  // Compact instrument binnacle
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.16, 0.36), trimMat);
  hood.position.set(0, -0.47, -1.04);
  group.add(hood);

  // Glowing cockpit speed bar on console
  const speedBarBg = new THREE.Mesh(
    new THREE.BoxGeometry(0.72, 0.038, 0.03),
    new THREE.MeshBasicMaterial({ color: '#0A0F15' })
  );
  speedBarBg.position.set(0, -0.46, -0.86);
  speedBarBg.rotation.x = -0.35;
  group.add(speedBarBg);

  const speedBarMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.68, 0.026, 0.034),
    new THREE.MeshBasicMaterial({ color: spec.accentColor })
  );
  speedBarMesh.position.set(0, -0.46, -0.855);
  speedBarMesh.rotation.x = -0.35;
  group.add(speedBarMesh);

  // Slimmer A-pillars pushed slightly wider for a crisp, expansive windshield view
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.48, 0.14), consoleMat);
    pillar.position.set(side * 1.32, 0.06, -1.08);
    pillar.rotation.z = side * 0.06;
    group.add(pillar);
  }
  const topBar = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.14, 0.2), consoleMat);
  topBar.position.set(0, 0.78, -1.04);
  group.add(topBar);

  // Master controller lever (left side of desk, moves smoothly with notch)
  const leverBase = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.1, 0.32), trimMat);
  leverBase.position.set(-0.62, -0.48, -0.8);
  group.add(leverBase);

  const leverPivot = new THREE.Group();
  leverPivot.position.set(-0.62, -0.44, -0.8);
  const leverStem = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.2, 8), trimMat);
  leverStem.position.y = 0.1;
  leverPivot.add(leverStem);
  const leverHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.17, 10), accentMat);
  leverHandle.rotation.z = Math.PI / 2;
  leverHandle.position.y = 0.19;
  leverPivot.add(leverHandle);
  group.add(leverPivot);

  // Dual animated windshield wipers parked neatly at windshield base
  const makeWiper = (xPos: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(xPos, -0.48, -1.12);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.54, 0.016), wiperMat);
    arm.position.y = 0.27;
    pivot.add(arm);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.013, 0.34, 0.02), wiperMat);
    blade.position.set(0.016, 0.42, 0);
    pivot.add(blade);
    return pivot;
  };

  const wiperLeft = makeWiper(-0.54);
  const wiperRight = makeWiper(0.34);
  wiperLeft.rotation.z = -1.12;
  wiperRight.rotation.z = -1.12;
  group.add(wiperLeft);
  group.add(wiperRight);

  const cabLight = new THREE.PointLight('#BFD8FF', 0.85, 3.0);
  cabLight.position.set(0, 0.2, -0.5);
  group.add(cabLight);

  const update = (notch: number, speedRatio: number, wipersOn: boolean, timeS: number) => {
    const targetAngle = -notch * 0.13;
    leverPivot.rotation.x += (targetAngle - leverPivot.rotation.x) * 0.18;

    const s = Math.max(0.02, Math.min(1, speedRatio));
    speedBarMesh.scale.x = s;
    speedBarMesh.position.x = -0.34 * (1 - s);

    const targetWiper = wipersOn ? -0.15 + Math.sin(timeS * 3.1) * 0.75 : -1.14;
    wiperLeft.rotation.z += (targetWiper - wiperLeft.rotation.z) * 0.15;
    wiperRight.rotation.z += (targetWiper - wiperRight.rotation.z) * 0.15;
  };

  return {
    group,
    leverPivot,
    wiperLeft,
    wiperRight,
    speedBarMesh,
    update,
  };
}
