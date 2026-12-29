import * as THREE from 'three';
import type { RouteDef, TimeOfDay } from '../types/sim';

export interface EnvironmentRig {
  update: (playerPos: THREE.Vector3, routeProgress: number) => void;
  dispose: () => void;
}

function createSkyTexture(timeOfDay: TimeOfDay): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 512);

  if (timeOfDay === 'day') {
    grad.addColorStop(0.0, '#1D5DA6');
    grad.addColorStop(0.45, '#59A1DE');
    grad.addColorStop(0.76, '#B8DDF5');
    grad.addColorStop(1.0, '#E3EFF7');
  } else if (timeOfDay === 'sunset') {
    grad.addColorStop(0.0, '#182346');
    grad.addColorStop(0.32, '#5F3A67');
    grad.addColorStop(0.58, '#C85B48');
    grad.addColorStop(0.8, '#F4A359');
    grad.addColorStop(1.0, '#FAD59B');
  } else {
    grad.addColorStop(0.0, '#040711');
    grad.addColorStop(0.5, '#0A1226');
    grad.addColorStop(0.85, '#15223B');
    grad.addColorStop(1.0, '#1E2D45');
  }

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 32, 512);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildMtFujiMesh(timeOfDay: TimeOfDay): THREE.Group {
  const fujiGroup = new THREE.Group();

  // Base volcanic cone with smooth iconic Fuji profile
  const geo = new THREE.ConeGeometry(780, 440, 48, 12, false);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  const baseColor =
    timeOfDay === 'day'
      ? new THREE.Color('#3F5475')
      : timeOfDay === 'sunset'
        ? new THREE.Color('#473554')
        : new THREE.Color('#141E30');
  const midColor =
    timeOfDay === 'day'
      ? new THREE.Color('#5A7094')
      : timeOfDay === 'sunset'
        ? new THREE.Color('#7C4E62')
        : new THREE.Color('#1E2A42');
  const snowColor =
    timeOfDay === 'day'
      ? new THREE.Color('#F7FAFF')
      : timeOfDay === 'sunset'
        ? new THREE.Color('#FFD2B2')
        : new THREE.Color('#90A9C9');

  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);

    // Flatten the summit slightly to create Mt. Fuji's signature crater silhouette
    let ny = y;
    if (ny > 196) {
      ny = 196 + (ny - 196) * 0.14;
    }

    // Gentle radial ridging & natural concave volcanic slope
    const normH = (ny + 220) / 440; // 0 at base, ~0.95 at summit
    const flare = 1 + Math.pow(1 - normH, 2.2) * 0.32;
    const angle = Math.atan2(z, x);
    const ridge = 1 + Math.sin(angle * 9) * 0.025 + Math.cos(angle * 15) * 0.015;

    pos.setXYZ(i, x * flare * ridge, ny, z * flare * ridge);

    // Irregular snowline
    const snowLine = 0.62 + Math.sin(angle * 7) * 0.055 + Math.cos(angle * 13) * 0.03;
    if (normH >= snowLine) {
      const blend = Math.min(1, (normH - snowLine) / 0.09);
      tmp.copy(midColor).lerp(snowColor, blend);
    } else {
      const blend = Math.min(1, normH / snowLine);
      tmp.copy(baseColor).lerp(midColor, blend);
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.02,
    fog: false, // Keep Mt. Fuji crisp & majestic through horizon haze
  });

  const cone = new THREE.Mesh(geo, mat);
  cone.position.y = 185;
  fujiGroup.add(cone);

  // Subtle distant mountain range foothills flanking Fuji
  const ridgeGeo = new THREE.ConeGeometry(420, 145, 24);
  const ridgeMat = new THREE.MeshStandardMaterial({
    color: timeOfDay === 'day' ? '#4F6C82' : timeOfDay === 'sunset' ? '#4D3B56' : '#111A2B',
    roughness: 0.95,
    fog: false,
  });
  const leftHill = new THREE.Mesh(ridgeGeo, ridgeMat);
  leftHill.position.set(-640, 50, 180);
  fujiGroup.add(leftHill);

  const rightHill = new THREE.Mesh(ridgeGeo, ridgeMat);
  rightHill.position.set(660, 42, 120);
  fujiGroup.add(rightHill);

  return fujiGroup;
}

export function createEnvironment(
  scene: THREE.Scene,
  route: RouteDef,
  timeOfDay: TimeOfDay
): EnvironmentRig {
  const disposables: Array<{ dispose: () => void }> = [];

  if (route.environment === 'subway') {
    scene.background = new THREE.Color('#090C11');
    scene.fog = new THREE.FogExp2('#090C11', 0.0085);

    const ambient = new THREE.AmbientLight('#8DA4C4', 0.75);
    scene.add(ambient);

    const dir = new THREE.DirectionalLight('#DCE8FF', 0.7);
    dir.position.set(5, 20, 10);
    scene.add(dir);

    return {
      update: () => {},
      dispose: () => {},
    };
  }

  // Outdoor sky dome
  const skyTex = createSkyTexture(timeOfDay);
  disposables.push(skyTex);

  const skyGeo = new THREE.SphereGeometry(2600, 24, 16);
  const skyMat = new THREE.MeshBasicMaterial({
    map: skyTex,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  disposables.push(skyGeo, skyMat);

  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  scene.add(skyDome);

  // Atmospheric Fog matching horizon
  const fogColor =
    timeOfDay === 'day' ? '#C7DFEF' : timeOfDay === 'sunset' ? '#E49B6B' : '#0D1729';
  scene.background = new THREE.Color(fogColor);
  scene.fog = new THREE.FogExp2(fogColor, timeOfDay === 'night' ? 0.00145 : 0.00105);

  // Lighting tailored to Time of Day
  const hemiSky =
    timeOfDay === 'day' ? '#B9DCFF' : timeOfDay === 'sunset' ? '#FFAE70' : '#243B64';
  const hemiGround =
    timeOfDay === 'day' ? '#4C5A4C' : timeOfDay === 'sunset' ? '#3B2838' : '#0C111C';
  const hemiIntensity = timeOfDay === 'day' ? 0.9 : timeOfDay === 'sunset' ? 0.75 : 0.42;

  const hemiLight = new THREE.HemisphereLight(hemiSky, hemiGround, hemiIntensity);
  scene.add(hemiLight);

  const sunColor =
    timeOfDay === 'day' ? '#FFF8EB' : timeOfDay === 'sunset' ? '#FF9A52' : '#7BA4E8';
  const sunIntensity = timeOfDay === 'day' ? 1.45 : timeOfDay === 'sunset' ? 1.3 : 0.45;
  const sunLight = new THREE.DirectionalLight(sunColor, sunIntensity);
  sunLight.position.set(
    timeOfDay === 'sunset' ? 280 : 180,
    timeOfDay === 'sunset' ? 90 : 260,
    -140
  );
  scene.add(sunLight);

  // Glowing Sun or Moon disc in sky
  const orbGeo = new THREE.CircleGeometry(timeOfDay === 'night' ? 42 : 76, 28);
  const orbMat = new THREE.MeshBasicMaterial({
    color: timeOfDay === 'day' ? '#FFFDF2' : timeOfDay === 'sunset' ? '#FFC478' : '#E3EEFF',
    fog: false,
    depthWrite: false,
  });
  disposables.push(orbGeo, orbMat);
  const celestialOrb = new THREE.Mesh(orbGeo, orbMat);
  scene.add(celestialOrb);

  // Mount Fuji with dynamic parallax (prominent on Tokaido Shinkansen)
  let fujiGroup: THREE.Group | null = null;
  if (route.hasMtFuji) {
    fujiGroup = buildMtFujiMesh(timeOfDay);
    scene.add(fujiGroup);
  }

  const update = (playerPos: THREE.Vector3, routeProgress: number) => {
    skyDome.position.copy(playerPos);

    if (timeOfDay === 'sunset') {
      celestialOrb.position.set(playerPos.x + 880, 290, playerPos.z - 1650);
    } else if (timeOfDay === 'day') {
      celestialOrb.position.set(playerPos.x + 700, 920, playerPos.z - 1500);
    } else {
      celestialOrb.position.set(playerPos.x - 520, 620, playerPos.z - 1600);
    }
    celestialOrb.lookAt(playerPos);

    if (fujiGroup) {
      // Dynamic parallax: Mt. Fuji slowly shifts across the right-forward horizon
      // and grows subtly larger as the player travels toward Shin-Fuji
      const lateralX = 480 - routeProgress * 340;
      const forwardZ = -1950 + routeProgress * 240;
      const scale = 0.82 + routeProgress * 0.22;
      fujiGroup.position.set(playerPos.x + lateralX, -28, playerPos.z + forwardZ);
      fujiGroup.scale.setScalar(scale);
    }
  };

  const dispose = () => {
    for (const d of disposables) d.dispose();
  };

  return { update, dispose };
}
