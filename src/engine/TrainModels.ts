import * as THREE from 'three';
import type { TimeOfDay, TrainSpec } from '../types/sim';

export interface TrainRig {
  cars: THREE.Group[];
  headlightBeam: THREE.SpotLight;
  headlightTarget: THREE.Object3D;
  headlightMeshes: THREE.Mesh[];
  setHeadlights: (on: boolean) => void;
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

export function buildTrainConsist(
  spec: TrainSpec,
  timeOfDay: TimeOfDay,
  isSubway: boolean
): TrainRig {
  const cars: THREE.Group[] = [];
  const headlightMeshes: THREE.Mesh[] = [];
  const windowGlow = isSubway || timeOfDay === 'night' ? 0.85 : timeOfDay === 'sunset' ? 0.45 : 0.12;

  const bodyMat = new THREE.MeshStandardMaterial({
    color: spec.primaryColor,
    roughness: spec.noseStyle === 'shinkansen' ? 0.2 : 0.32,
    metalness: spec.noseStyle === 'commuter' ? 0.65 : 0.25,
  });

  const secondaryMat = new THREE.MeshStandardMaterial({
    color: spec.secondaryColor,
    roughness: 0.4,
    metalness: 0.35,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: spec.accentColor,
    roughness: 0.3,
    metalness: 0.2,
  });

  const roofMat = new THREE.MeshStandardMaterial({
    color: spec.noseStyle === 'shinkansen' ? '#ECEFF4' : '#8A939E',
    roughness: 0.55,
    metalness: 0.3,
  });

  const bogieMat = new THREE.MeshStandardMaterial({
    color: '#22262C',
    roughness: 0.75,
    metalness: 0.4,
  });

  const windowMat = new THREE.MeshStandardMaterial({
    color: isSubway || timeOfDay === 'night' ? '#FFE9B8' : '#1E2D3D',
    emissive: '#FFD685',
    emissiveIntensity: windowGlow,
    roughness: 0.15,
    metalness: 0.6,
  });

  const darkGlassMat = new THREE.MeshStandardMaterial({
    color: '#111923',
    roughness: 0.1,
    metalness: 0.85,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: '#FFF8E0',
    emissive: '#FFF5CC',
    emissiveIntensity: 2.2,
  });

  const taillightMat = new THREE.MeshStandardMaterial({
    color: '#C81E1E',
    emissive: '#FF2A2A',
    emissiveIntensity: 1.4,
  });

  const destLabel =
    spec.id === 'metro'
      ? '銀座線 渋谷'
      : spec.id === 'yamanote'
        ? '山手線 内回り'
        : 'のぞみ N700S';
  const destTex = createDestinationTexture(
    destLabel,
    '#0E1217',
    spec.id === 'yamanote' ? '#80C342' : spec.id === 'metro' ? '#FFB020' : '#4CC9F0'
  );
  const destMat = new THREE.MeshBasicMaterial({ map: destTex });

  const { carLength: L, carWidth: W, carHeight: H } = spec;

  for (let i = 0; i < spec.carCount; i++) {
    const car = new THREE.Group();
    const isLead = i === 0;
    const isTail = i === spec.carCount - 1;

    // Undercarriage & bogies
    const chassis = new THREE.Mesh(
      new THREE.BoxGeometry(W * 0.86, 0.55, L * 0.92),
      bogieMat
    );
    chassis.position.y = 0.55;
    car.add(chassis);

    // Main car body (shortened slightly at front/back if Shinkansen lead/tail)
    const noseOffset = spec.noseStyle === 'shinkansen' && (isLead || isTail) ? 3.2 : 0;
    const mainLen = L - 0.5 - noseOffset;
    const mainBody = new THREE.Mesh(
      new THREE.BoxGeometry(W, H - 0.75, mainLen),
      bodyMat
    );
    mainBody.position.y = 0.82 + (H - 0.75) / 2;
    if (isLead && noseOffset > 0) mainBody.position.z = noseOffset / 2;
    if (isTail && noseOffset > 0) mainBody.position.z = -noseOffset / 2;
    car.add(mainBody);

    // Roof shell + AC units
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(W * 0.9, 0.28, mainLen * 0.96),
      roofMat
    );
    roof.position.set(0, H + 0.12, mainBody.position.z);
    car.add(roof);

    if (i % 2 === 1) {
      // Pantograph on alternating cars
      const pantoBase = new THREE.Mesh(
        new THREE.BoxGeometry(0.9, 0.12, 1.1),
        bogieMat
      );
      pantoBase.position.set(0, H + 0.3, 0);
      car.add(pantoBase);

      const pantoArm = new THREE.Mesh(
        new THREE.BoxGeometry(1.15, 0.08, 0.12),
        roofMat
      );
      pantoArm.position.set(0, H + 0.82, 0);
      car.add(pantoArm);
    }

    // Side livery stripes (both sides)
    for (const side of [-1, 1]) {
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, spec.noseStyle === 'shinkansen' ? 0.26 : 0.34, mainLen * 0.99),
        accentMat
      );
      stripe.position.set(
        side * (W / 2 + 0.01),
        spec.noseStyle === 'shinkansen' ? 1.75 : 1.45,
        mainBody.position.z
      );
      car.add(stripe);

      if (spec.noseStyle === 'shinkansen') {
        const thinStripe = new THREE.Mesh(
          new THREE.BoxGeometry(0.06, 0.1, mainLen * 0.99),
          accentMat
        );
        thinStripe.position.set(side * (W / 2 + 0.01), 1.42, mainBody.position.z);
        car.add(thinStripe);
      }

      // Side windows
      const winCount = spec.noseStyle === 'shinkansen' ? 8 : 5;
      const winSpan = mainLen * 0.82;
      const winStep = winSpan / winCount;
      const winW = winStep * 0.62;
      const winH = spec.noseStyle === 'shinkansen' ? 0.62 : 0.92;
      for (let w = 0; w < winCount; w++) {
        const wz = mainBody.position.z - winSpan / 2 + winStep * (w + 0.5);
        const winMesh = new THREE.Mesh(
          new THREE.BoxGeometry(0.05, winH, winW),
          windowMat
        );
        winMesh.position.set(side * (W / 2 + 0.015), 2.38, wz);
        car.add(winMesh);
      }
    }

    // Lead car front face / nose
    if (isLead) {
      const frontZ = -L / 2 + 0.25;
      if (spec.noseStyle === 'shinkansen') {
        // Sculpted multi-stage aerodynamic N700S duckbill nose
        const noseMid = new THREE.Mesh(
          new THREE.BoxGeometry(W * 0.88, H * 0.58, 2.4),
          bodyMat
        );
        noseMid.position.set(0, 1.75, frontZ + 2.1);
        car.add(noseMid);

        const noseSlope = new THREE.Mesh(
          new THREE.CylinderGeometry(W * 0.28, W * 0.54, 4.2, 12),
          bodyMat
        );
        noseSlope.rotation.x = Math.PI / 2;
        noseSlope.scale.set(1.0, 1.0, 0.52);
        noseSlope.position.set(0, 1.42, frontZ + 0.9);
        car.add(noseSlope);

        // Aerodynamic cockpit canopy
        const canopy = new THREE.Mesh(
          new THREE.BoxGeometry(W * 0.66, 0.72, 1.7),
          darkGlassMat
        );
        canopy.rotation.x = 0.42;
        canopy.position.set(0, 2.55, frontZ + 2.4);
        car.add(canopy);

        // Blue nose sweep
        const noseStripe = new THREE.Mesh(
          new THREE.BoxGeometry(W * 0.92, 0.16, 2.3),
          accentMat
        );
        noseStripe.position.set(0, 1.55, frontZ + 1.9);
        car.add(noseStripe);

        // Twin N700S headlights
        for (const side of [-1, 1]) {
          const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.2), headlightMat);
          hl.position.set(side * 0.82, 1.9, frontZ + 0.7);
          car.add(hl);
          headlightMeshes.push(hl);
        }
      } else if (spec.noseStyle === 'commuter') {
        // JR East E235 iconic black face with luminous green frame
        const greenFrame = new THREE.Mesh(
          new THREE.BoxGeometry(W * 0.98, H - 0.85, 0.14),
          accentMat
        );
        greenFrame.position.set(0, 0.82 + (H - 0.75) / 2, frontZ - 0.04);
        car.add(greenFrame);

        const blackFace = new THREE.Mesh(
          new THREE.BoxGeometry(W * 0.84, H - 1.15, 0.16),
          secondaryMat
        );
        blackFace.position.set(0, 0.86 + (H - 0.75) / 2, frontZ - 0.08);
        car.add(blackFace);

        const windshield = new THREE.Mesh(
          new THREE.BoxGeometry(W * 0.76, 1.1, 0.08),
          darkGlassMat
        );
        windshield.position.set(0, 2.52, frontZ - 0.14);
        car.add(windshield);

        const destBoard = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.34), destMat);
        destBoard.rotation.y = Math.PI;
        destBoard.position.set(0, 3.22, frontZ - 0.17);
        car.add(destBoard);

        for (const side of [-1, 1]) {
          const hl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.08), headlightMat);
          hl.position.set(side * 0.96, 3.22, frontZ - 0.16);
          car.add(hl);
          headlightMeshes.push(hl);
        }
      } else {
        // Tokyo Metro 1000 Ginza Line rounded warm-orange face
        const facePlate = new THREE.Mesh(
          new THREE.BoxGeometry(W * 0.96, H - 0.82, 0.16),
          bodyMat
        );
        facePlate.position.set(0, 0.82 + (H - 0.75) / 2, frontZ - 0.05);
        car.add(facePlate);

        const windshield = new THREE.Mesh(
          new THREE.BoxGeometry(W * 0.8, 1.0, 0.08),
          darkGlassMat
        );
        windshield.position.set(0, 2.42, frontZ - 0.14);
        car.add(windshield);

        const destBoard = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.32), destMat);
        destBoard.rotation.y = Math.PI;
        destBoard.position.set(0, 3.1, frontZ - 0.15);
        car.add(destBoard);

        for (const side of [-1, 1]) {
          const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.1, 16), headlightMat);
          hl.rotation.x = Math.PI / 2;
          hl.position.set(side * 0.78, 1.38, frontZ - 0.15);
          car.add(hl);
          headlightMeshes.push(hl);
        }
      }
    }

    // Tail lights on last car
    if (isTail) {
      const backZ = L / 2 - 0.25;
      for (const side of [-1, 1]) {
        const tl = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.1), taillightMat);
        tl.position.set(side * 0.8, 1.5, backZ + 0.06);
        car.add(tl);
      }
    }

    cars.push(car);
  }

  // Real SpotLight attached to lead car for headlights
  const headlightBeam = new THREE.SpotLight('#FFF4D2', isSubway || timeOfDay === 'night' ? 95 : 18, 220, Math.PI / 5.5, 0.55, 1.2);
  headlightBeam.position.set(0, 2.1, -L / 2 - 0.2);

  const headlightTarget = new THREE.Object3D();
  headlightTarget.position.set(0, 0.6, -L / 2 - 60);

  cars[0].add(headlightBeam);
  cars[0].add(headlightTarget);
  headlightBeam.target = headlightTarget;

  const setHeadlights = (on: boolean) => {
    headlightBeam.visible = on;
    for (const m of headlightMeshes) {
      const mat = m.material as THREE.MeshStandardMaterial;
      mat.emissiveIntensity = on ? 2.4 : 0.05;
    }
  };

  return {
    cars,
    headlightBeam,
    headlightTarget,
    headlightMeshes,
    setHeadlights,
  };
}

export function buildCockpitInterior(spec: TrainSpec): CockpitRig {
  const group = new THREE.Group();

  const consoleMat = new THREE.MeshStandardMaterial({
    color: '#1C2026',
    roughness: 0.65,
    metalness: 0.25,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: '#2E3440',
    roughness: 0.5,
    metalness: 0.4,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: spec.accentColor,
    emissive: spec.accentColor,
    emissiveIntensity: 0.4,
    roughness: 0.3,
  });
  const wiperMat = new THREE.MeshStandardMaterial({
    color: '#14171B',
    roughness: 0.4,
    metalness: 0.6,
  });

  // Main slanted dashboard desk positioned below camera eye-level
  const desk = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.52, 0.78), consoleMat);
  desk.position.set(0, -0.62, -0.82);
  desk.rotation.x = 0.22;
  group.add(desk);

  // Instrument hood
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.22, 0.42), trimMat);
  hood.position.set(0, -0.36, -0.96);
  group.add(hood);

  // Glowing cockpit speed bar on console
  const speedBarBg = new THREE.Mesh(
    new THREE.BoxGeometry(0.76, 0.045, 0.03),
    new THREE.MeshBasicMaterial({ color: '#0B1117' })
  );
  speedBarBg.position.set(0, -0.35, -0.75);
  speedBarBg.rotation.x = -0.35;
  group.add(speedBarBg);

  const speedBarMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.72, 0.032, 0.035),
    new THREE.MeshBasicMaterial({ color: spec.accentColor })
  );
  speedBarMesh.position.set(0, -0.35, -0.745);
  speedBarMesh.rotation.x = -0.35;
  group.add(speedBarMesh);

  // Left & Right windshield pillars + top visor frame
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.4, 0.18), consoleMat);
    pillar.position.set(side * 1.18, 0.08, -1.05);
    pillar.rotation.z = side * 0.07;
    group.add(pillar);
  }
  const topBar = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.18, 0.24), consoleMat);
  topBar.position.set(0, 0.72, -1.02);
  group.add(topBar);

  // Master controller lever (left side of desk, moves with notch!)
  const leverBase = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.34), trimMat);
  leverBase.position.set(-0.62, -0.38, -0.72);
  group.add(leverBase);

  const leverPivot = new THREE.Group();
  leverPivot.position.set(-0.62, -0.34, -0.72);
  const leverStem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.22, 8), trimMat);
  leverStem.position.y = 0.11;
  leverPivot.add(leverStem);
  const leverHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.18, 10), accentMat);
  leverHandle.rotation.z = Math.PI / 2;
  leverHandle.position.y = 0.21;
  leverPivot.add(leverHandle);
  group.add(leverPivot);

  // Dual animated windshield wipers
  const makeWiper = (xPos: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(xPos, -0.38, -1.08);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.56, 0.018), wiperMat);
    arm.position.y = 0.28;
    pivot.add(arm);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.36, 0.022), wiperMat);
    blade.position.set(0.018, 0.44, 0);
    pivot.add(blade);
    return pivot;
  };

  const wiperLeft = makeWiper(-0.52);
  const wiperRight = makeWiper(0.32);
  wiperLeft.rotation.z = -0.95;
  wiperRight.rotation.z = -0.95;
  group.add(wiperLeft);
  group.add(wiperRight);

  // Subtle cab ambient light so dashboard is readable at night/subway
  const cabLight = new THREE.PointLight('#BFD8FF', 0.9, 3.0);
  cabLight.position.set(0, 0.25, -0.45);
  group.add(cabLight);

  const update = (notch: number, speedRatio: number, wipersOn: boolean, timeS: number) => {
    // Rotate master controller: P4 tilts forward (-0.55), B4/EB tilts back (+0.65)
    const targetAngle = -notch * 0.13;
    leverPivot.rotation.x += (targetAngle - leverPivot.rotation.x) * 0.18;

    // Update speed bar scale
    const s = Math.max(0.02, Math.min(1, speedRatio));
    speedBarMesh.scale.x = s;
    speedBarMesh.position.x = -0.36 * (1 - s);

    // Wipers sweep smoothly if toggled on
    const targetWiper = wipersOn ? -0.15 + Math.sin(timeS * 3.1) * 0.72 : -1.02;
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
