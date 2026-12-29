import * as THREE from 'three';
import { gpsToWorld, JAPAN_LANDMARKS } from '../sim/geo';
import type { RouteDef, TimeOfDay } from '../types/sim';
import { createRockPbr, type PbrTextureSet } from './ProceduralTextures';

export interface EnvironmentRig {
  sunDirection: THREE.Vector3;
  fogColor: THREE.Color;
  sunTintColor: THREE.Color;
  update: (playerPos: THREE.Vector3, forwardDir: THREE.Vector3, routeProgress: number) => void;
  dispose: () => void;
}

function createSkyTexture(timeOfDay: TimeOfDay): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 512);

  if (timeOfDay === 'day') {
    grad.addColorStop(0.0, '#1B5599');
    grad.addColorStop(0.44, '#569AD6');
    grad.addColorStop(0.75, '#BDDDF2');
    grad.addColorStop(1.0, '#F6E8D2'); // warm low-sun horizon haze
  } else if (timeOfDay === 'sunset') {
    grad.addColorStop(0.0, '#141D3B');
    grad.addColorStop(0.32, '#59345E');
    grad.addColorStop(0.58, '#C85B45');
    grad.addColorStop(0.8, '#F4A359');
    grad.addColorStop(1.0, '#FCE0AC');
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

function buildMtFujiMesh(timeOfDay: TimeOfDay, rockPbr: PbrTextureSet): THREE.Group {
  const fujiGroup = new THREE.Group();

  const geo = new THREE.ConeGeometry(780, 440, 88, 32, false);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  const baseColor =
    timeOfDay === 'day'
      ? new THREE.Color('#425777')
      : timeOfDay === 'sunset'
        ? new THREE.Color('#4B3654')
        : new THREE.Color('#141E30');
  const midColor =
    timeOfDay === 'day'
      ? new THREE.Color('#5F7599')
      : timeOfDay === 'sunset'
        ? new THREE.Color('#825164')
        : new THREE.Color('#1E2A42');
  const snowColor =
    timeOfDay === 'day'
      ? new THREE.Color('#FFF8EE')
      : timeOfDay === 'sunset'
        ? new THREE.Color('#FFD2B2')
        : new THREE.Color('#90A9C9');

  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);

    let ny = y;
    if (ny > 196) {
      ny = 196 + (ny - 196) * 0.14;
    }

    const normH = (ny + 220) / 440;
    const flare = 1 + Math.pow(1 - normH, 2.2) * 0.32;
    const angle = Math.atan2(z, x);
    const ridge = 1 + Math.sin(angle * 9) * 0.025 + Math.cos(angle * 15) * 0.015;

    pos.setXYZ(i, x * flare * ridge, ny, z * flare * ridge);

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

  // 1 & 2. Procedural volcanic rock noise + normal + displacement map on Mt. Fuji slopes
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: rockPbr.map,
    normalMap: rockPbr.normalMap,
    normalScale: new THREE.Vector2(1.55, 1.55),
    roughnessMap: rockPbr.roughnessMap,
    aoMap: rockPbr.aoMap,
    aoMapIntensity: 0.55,
    displacementMap: rockPbr.displacementMap,
    displacementScale: 16.0,
    displacementBias: -8.0,
    roughness: 0.9,
    metalness: 0.03,
    fog: false,
  });

  const cone = new THREE.Mesh(geo, mat);
  cone.position.y = 185;
  fujiGroup.add(cone);

  const ridgeGeo = new THREE.ConeGeometry(420, 145, 24);
  const ridgeMat = new THREE.MeshStandardMaterial({
    color: timeOfDay === 'day' ? '#4F6C82' : timeOfDay === 'sunset' ? '#4D3B56' : '#111A2B',
    normalMap: rockPbr.normalMap,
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

/**
 * Generates a physically-based HDR PMREM cubemap (Image-Based Lighting)
 * for authentic sky, sun, horizon, and tunnel fluorescent reflections on
 * metallic train clearcoat, glass facades, steel rails, and water.
 */
function buildProceduralIbl(
  renderer: THREE.WebGLRenderer,
  timeOfDay: TimeOfDay,
  isSubway: boolean,
  sunDirection: THREE.Vector3
): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileCubemapShader();

  const iblScene = new THREE.Scene();
  const tempDisposables: Array<{ dispose: () => void }> = [];

  if (isSubway) {
    iblScene.background = new THREE.Color('#0A0E16');

    // Overhead HDR fluorescent tube strips for authentic linear reflections on subway cars & damp tiles
    const stripGeo = new THREE.BoxGeometry(0.9, 0.25, 22);
    const stripMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 3.5, 4.0) });
    tempDisposables.push(stripGeo, stripMat);
    for (const sx of [-4.5, 0, 4.5]) {
      const strip = new THREE.Mesh(stripGeo, stripMat);
      strip.position.set(sx, 8.5, 0);
      iblScene.add(strip);
    }

    // Subtle warm ceramic wall bounce panels
    const wallGeo = new THREE.PlaneGeometry(24, 10);
    const wallMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.32, 0.36, 0.44),
      side: THREE.DoubleSide,
    });
    tempDisposables.push(wallGeo, wallMat);
    for (const wx of [-9, 9]) {
      const wall = new THREE.Mesh(wallGeo, wallMat);
      wall.position.set(wx, 1.5, 0);
      wall.rotation.y = Math.PI / 2;
      iblScene.add(wall);
    }
  } else {
    // Procedural HDR sky + ground bounce dome
    const skyIblGeo = new THREE.SphereGeometry(50, 32, 20);
    const skyIblMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {
        uZenith: {
          value:
            timeOfDay === 'day'
              ? new THREE.Color(0.28, 0.62, 1.25)
              : timeOfDay === 'sunset'
                ? new THREE.Color(0.14, 0.18, 0.45)
                : new THREE.Color(0.03, 0.06, 0.14),
        },
        uHorizon: {
          value:
            timeOfDay === 'day'
              ? new THREE.Color(1.25, 1.35, 1.45)
              : timeOfDay === 'sunset'
                ? new THREE.Color(1.85, 0.92, 0.45)
                : new THREE.Color(0.12, 0.18, 0.32),
        },
        uGround: {
          value:
            timeOfDay === 'day'
              ? new THREE.Color(0.24, 0.28, 0.24)
              : timeOfDay === 'sunset'
                ? new THREE.Color(0.22, 0.14, 0.16)
                : new THREE.Color(0.05, 0.07, 0.11),
        },
        uSunDir: { value: sunDirection.clone() },
        uSunColor: {
          value:
            timeOfDay === 'day'
              ? new THREE.Color(12.0, 10.2, 7.2)
              : timeOfDay === 'sunset'
                ? new THREE.Color(14.0, 6.8, 2.4)
                : new THREE.Color(2.4, 3.0, 4.4),
        },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uGround;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 col = h >= 0.0
            ? mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.55))
            : mix(uHorizon * 0.65, uGround, pow(clamp(-h, 0.0, 1.0), 0.45));

          // Intense HDR sun specular lobe + atmospheric Mie halo for sharp IBL highlights
          float sunCos = max(dot(d, normalize(uSunDir)), 0.0);
          col += uSunColor * pow(sunCos, 96.0);
          col += uSunColor * 0.12 * pow(sunCos, 8.0);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    tempDisposables.push(skyIblGeo, skyIblMat);
    iblScene.add(new THREE.Mesh(skyIblGeo, skyIblMat));

    // At night, add warm Tokyo city-light bounce accents around the horizon
    if (timeOfDay === 'night') {
      const cityGeo = new THREE.BoxGeometry(2.5, 1.2, 2.5);
      const cityMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 1.0, 0.65) });
      tempDisposables.push(cityGeo, cityMat);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const m = new THREE.Mesh(cityGeo, cityMat);
        m.position.set(Math.cos(a) * 28, -1.5, Math.sin(a) * 28);
        iblScene.add(m);
      }
    }
  }

  const envRT = pmrem.fromScene(iblScene, 0.02);
  for (const d of tempDisposables) d.dispose();
  pmrem.dispose();
  return envRT;
}

export function createEnvironment(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  route: RouteDef,
  timeOfDay: TimeOfDay
): EnvironmentRig {
  const disposables: Array<{ dispose: () => void }> = [];

  // 5. One warm directional sun at exactly 14 degrees above the horizon for long, soft shadows
  const elevRad = THREE.MathUtils.degToRad(14);
  const azimRad = THREE.MathUtils.degToRad(timeOfDay === 'night' ? -35 : 28);
  const sunDirection = new THREE.Vector3(
    Math.cos(elevRad) * Math.sin(azimRad),
    Math.sin(elevRad),
    -Math.cos(elevRad) * Math.cos(azimRad)
  ).normalize();

  // 6. Image-Based Lighting (PMREM HDR Environment Map for physical PBR reflections)
  const isSubway = route.environment === 'subway';
  const envRT = buildProceduralIbl(renderer, timeOfDay, isSubway, sunDirection);
  disposables.push(envRT);
  scene.environment = envRT.texture;
  scene.environmentIntensity = isSubway
    ? 0.78
    : timeOfDay === 'day'
      ? 0.92
      : timeOfDay === 'sunset'
        ? 0.85
        : 0.65;

  if (route.environment === 'subway') {
    const fogColor = new THREE.Color('#090C11');
    const sunTintColor = new THREE.Color('#1B2638');
    scene.background = fogColor;
    scene.fog = new THREE.FogExp2('#090C11', 0.0075);

    const ambient = new THREE.AmbientLight('#8DA4C4', 0.72);
    scene.add(ambient);

    const dir = new THREE.DirectionalLight('#DCE8FF', 0.75);
    dir.position.set(8, 18, 10);
    scene.add(dir);

    return {
      sunDirection,
      fogColor,
      sunTintColor,
      update: () => {},
      dispose: () => {
        for (const d of disposables) d.dispose();
      },
    };
  }

  // Outdoor sky dome
  const skyTex = createSkyTexture(timeOfDay);
  disposables.push(skyTex);

  const skyGeo = new THREE.SphereGeometry(2600, 28, 18);
  const skyMat = new THREE.MeshBasicMaterial({
    map: skyTex,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  disposables.push(skyGeo, skyMat);

  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  scene.add(skyDome);

  const fogColor = new THREE.Color(
    timeOfDay === 'day' ? '#D6E2EB' : timeOfDay === 'sunset' ? '#E49B6B' : '#0D1729'
  );
  const sunTintColor = new THREE.Color(
    timeOfDay === 'day' ? '#FFD59E' : timeOfDay === 'sunset' ? '#FF944D' : '#3B5E99'
  );
  scene.background = fogColor;
  // Base mild distance fog; detailed height-based volumetric fog + light rays run in post-processing!
  scene.fog = new THREE.FogExp2(fogColor.getHex(), timeOfDay === 'night' ? 0.0007 : 0.00045);

  // Hemisphere fill light
  const hemiSky =
    timeOfDay === 'day' ? '#B9DCFF' : timeOfDay === 'sunset' ? '#FFAE70' : '#243B64';
  const hemiGround =
    timeOfDay === 'day' ? '#4C5A4C' : timeOfDay === 'sunset' ? '#3B2838' : '#0C111C';
  const hemiIntensity = timeOfDay === 'day' ? 0.72 : timeOfDay === 'sunset' ? 0.62 : 0.38;

  const hemiLight = new THREE.HemisphereLight(hemiSky, hemiGround, hemiIntensity);
  scene.add(hemiLight);

  // 5. Warm directional sun at 14 degrees above the horizon with stabilized high-res soft shadows
  const sunColor =
    timeOfDay === 'day' ? '#FFE4B8' : timeOfDay === 'sunset' ? '#FF964A' : '#7BA4E8';
  const sunIntensity = timeOfDay === 'day' ? 2.2 : timeOfDay === 'sunset' ? 2.0 : 0.55;
  const sunLight = new THREE.DirectionalLight(sunColor, sunIntensity);
  sunLight.castShadow = true;
  const shadowMapSize = renderer.capabilities.maxTextureSize >= 8192 ? 4096 : 2048;
  sunLight.shadow.mapSize.width = shadowMapSize;
  sunLight.shadow.mapSize.height = shadowMapSize;
  sunLight.shadow.camera.near = 24;
  sunLight.shadow.camera.far = 315;
  const frustum = 88;
  sunLight.shadow.camera.left = -frustum;
  sunLight.shadow.camera.right = frustum;
  sunLight.shadow.camera.top = frustum;
  sunLight.shadow.camera.bottom = -frustum;
  sunLight.shadow.bias = -0.00035;
  sunLight.shadow.normalBias = 0.032;
  sunLight.shadow.radius = 2.8; // Crisp yet soft PCF shadow penumbra

  // Light-space basis for texel-snapped shadow camera stabilization (zero shadow swimming!)
  const worldUp = new THREE.Vector3(0, 1, 0);
  const lightRight = new THREE.Vector3().crossVectors(worldUp, sunDirection).normalize();
  const lightUp = new THREE.Vector3().crossVectors(sunDirection, lightRight).normalize();
  const shadowTexelSize = (frustum * 2) / shadowMapSize;
  const focusPos = new THREE.Vector3();

  const sunTarget = new THREE.Object3D();
  scene.add(sunLight);
  scene.add(sunTarget);
  sunLight.target = sunTarget;

  // 11. HDR Sun / Moon disc (> 1.0 so it blooms softly & ACES rolls it off cleanly)
  const orbGeo = new THREE.CircleGeometry(timeOfDay === 'night' ? 44 : 84, 32);
  const orbMat = new THREE.MeshBasicMaterial({
    color:
      timeOfDay === 'day'
        ? new THREE.Color(2.6, 2.25, 1.65)
        : timeOfDay === 'sunset'
          ? new THREE.Color(3.0, 1.65, 0.78)
          : new THREE.Color(1.4, 1.65, 2.1),
    toneMapped: false,
    fog: false,
    depthWrite: false,
  });
  disposables.push(orbGeo, orbMat);
  const celestialOrb = new THREE.Mesh(orbGeo, orbMat);
  scene.add(celestialOrb);

  // Mount Fuji with procedural rock normal & displacement map + dynamic parallax
  const rockPbr = createRockPbr(5, 5);
  disposables.push(rockPbr);

  let fujiGroup: THREE.Group | null = null;
  if (route.hasMtFuji) {
    fujiGroup = buildMtFujiMesh(timeOfDay, rockPbr);
    scene.add(fujiGroup);
  }

  const fujiWorld = gpsToWorld(JAPAN_LANDMARKS.mtFuji.lat, JAPAN_LANDMARKS.mtFuji.lon);

  const update = (playerPos: THREE.Vector3, forwardDir: THREE.Vector3, _routeProgress: number) => {
    skyDome.position.copy(playerPos);

    // Align shadow frustum 42m ahead along the train/camera heading & snap to light-space texels
    focusPos.set(
      playerPos.x + forwardDir.x * 42,
      4,
      playerPos.z + forwardDir.z * 42
    );
    const projR = Math.round(focusPos.dot(lightRight) / shadowTexelSize) * shadowTexelSize;
    const projU = Math.round(focusPos.dot(lightUp) / shadowTexelSize) * shadowTexelSize;
    const projD = focusPos.dot(sunDirection);
    sunTarget.position
      .copy(lightRight)
      .multiplyScalar(projR)
      .addScaledVector(lightUp, projU)
      .addScaledVector(sunDirection, projD);
    sunTarget.updateMatrixWorld();

    sunLight.position
      .copy(sunTarget.position)
      .addScaledVector(sunDirection, 155);

    // Position the HDR sun disc exactly along sunDirection
    celestialOrb.position
      .copy(playerPos)
      .addScaledVector(sunDirection, 1850);
    celestialOrb.lookAt(playerPos);

    if (fujiGroup) {
      // Exact 1:1 geographic bearing & distance from the player's real GPS position to Mt. Fuji!
      const dx = fujiWorld.x - playerPos.x;
      const dz = fujiWorld.z - playerPos.z;
      const realDistM = Math.max(8000, Math.hypot(dx, dz));
      const dirX = dx / realDistM;
      const dirZ = dz / realDistM;

      // Smoothly bring Mt. Fuji right beside the corridor near Odawara / Mishima / Shin-Fuji
      // so the train genuinely drives right past its towering snow-capped slopes with real parallax!
      const closeFactor = THREE.MathUtils.clamp(1 - (realDistM - 22000) / 62000, 0, 1);
      const smoothClose = closeFactor * closeFactor * (3 - 2 * closeFactor);
      const visualDist = THREE.MathUtils.lerp(1950, 940, smoothClose);
      const angularScale = THREE.MathUtils.clamp(
        0.52 + smoothClose * 0.92,
        0.48,
        1.52
      );
      fujiGroup.position.set(
        playerPos.x + dirX * visualDist,
        -22,
        playerPos.z + dirZ * visualDist
      );
      fujiGroup.scale.setScalar(angularScale);
    }
  };

  const dispose = () => {
    scene.environment = null;
    for (const d of disposables) d.dispose();
  };

  return { sunDirection, fogColor, sunTintColor, update, dispose };
}
