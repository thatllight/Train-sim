import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { getTrackPoint, isRiverBridgeAt } from '../sim/trackMath';
import type { RouteDef, StationDef, TimeOfDay } from '../types/sim';
import {
  createAsphaltPbr,
  createSubwayTilePbr,
  createTerrainNoisePbr,
  type PbrTextureSet,
} from './ProceduralTextures';

const CHUNK_LENGTH = 100;
const CHUNKS_BEHIND = 2;
const CHUNKS_AHEAD = 11;

function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createWindowTexture(timeOfDay: TimeOfDay): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = timeOfDay === 'night' ? '#171D28' : '#3C4655';
  ctx.fillRect(0, 0, 128, 256);

  const rand = mulberry32(42);
  for (let y = 10; y < 246; y += 16) {
    for (let x = 8; x < 120; x += 18) {
      const lit = rand() < (timeOfDay === 'night' ? 0.68 : timeOfDay === 'sunset' ? 0.35 : 0.08);
      if (lit) {
        ctx.fillStyle = rand() > 0.35 ? '#FFE59E' : '#B9E2FF';
      } else {
        ctx.fillStyle = timeOfDay === 'night' ? '#0F141D' : '#62748A';
      }
      ctx.fillRect(x, y, 11, 9);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStationSignTexture(station: StationDef, lineColor: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#F7F8FA';
  ctx.fillRect(0, 0, 512, 160);

  ctx.fillStyle = lineColor;
  ctx.fillRect(0, 108, 512, 22);

  ctx.fillStyle = lineColor;
  ctx.fillRect(22, 22, 74, 72);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 30px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(station.code, 59, 59);

  ctx.fillStyle = '#14181F';
  ctx.font = 'bold 52px "Noto Sans JP", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(station.japaneseName, 116, 54);

  ctx.fillStyle = '#3A424E';
  ctx.font = '600 26px "Inter", sans-serif';
  ctx.fillText(station.name.toUpperCase(), 118, 92);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStopLineTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#10B981';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 54, 256, 20);
  ctx.fillStyle = '#064E3B';
  ctx.font = 'bold 28px "Inter", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('STOP 停車', 128, 28);
  ctx.fillText('HALTEBEREICH', 128, 100);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class WorldStreamer {
  private scene: THREE.Scene;
  private route: RouteDef;
  private timeOfDay: TimeOfDay;
  private chunks = new Map<number, THREE.Group>();
  private currentCenterChunk = -999;

  // 8. Planar Reflection mirror plane tracking the wet road/viaduct puddle surface
  private planarReflector: Reflector | null = null;

  // Shared geometries & materials for high-FPS InstancedMesh rendering
  private sleeperGeo = new THREE.BoxGeometry(2.45, 0.14, 0.24);
  private railSegGeo = new THREE.BoxGeometry(0.11, 0.16, 5.15);
  private mastPoleGeo = new THREE.BoxGeometry(0.24, 6.4, 0.24);
  private mastBeamGeo = new THREE.BoxGeometry(9.6, 0.22, 0.22);
  private pillarGeo = new THREE.BoxGeometry(1.5, 11.5, 1.5);
  private treeTrunkGeo = new THREE.CylinderGeometry(0.22, 0.34, 2.8, 6);
  private treeCrownGeo = new THREE.DodecahedronGeometry(2.2, 0);
  private buildingGeo = new THREE.BoxGeometry(1, 1, 1);
  private tilePanelGeo = new THREE.BoxGeometry(0.25, 4.2, 9.6);
  private tunnelLightGeo = new THREE.BoxGeometry(0.45, 0.12, 3.2);

  // 1, 2, 3. Procedural Noise + Normal + Roughness PBR sets
  private asphaltPbr: PbrTextureSet;
  private concretePbr: PbrTextureSet;
  private grassPbr: PbrTextureSet;
  private ricePbr: PbrTextureSet;
  private tilePbr: PbrTextureSet;

  private sleeperMat: THREE.MeshStandardMaterial;
  private railMat: THREE.MeshStandardMaterial;
  private concreteMat: THREE.MeshStandardMaterial;
  private ballastMat: THREE.MeshStandardMaterial;
  private urbanRoadMat: THREE.MeshStandardMaterial;
  private mastMat: THREE.MeshStandardMaterial;
  private buildingMat: THREE.MeshStandardMaterial;
  private sakuraMat: THREE.MeshStandardMaterial;
  private greenTreeMat: THREE.MeshStandardMaterial;
  private trunkMat: THREE.MeshStandardMaterial;
  private tunnelWallMat: THREE.MeshStandardMaterial;
  private tunnelLightMat: THREE.MeshBasicMaterial;
  private neonMats: THREE.MeshBasicMaterial[];
  private stopLineTex: THREE.CanvasTexture;
  private windowTex: THREE.CanvasTexture;
  private grassMat: THREE.MeshStandardMaterial;
  private riceFieldMat: THREE.MeshStandardMaterial;
  private waterMat: THREE.MeshStandardMaterial;
  private trussMat: THREE.MeshStandardMaterial;

  constructor(scene: THREE.Scene, route: RouteDef, timeOfDay: TimeOfDay) {
    this.scene = scene;
    this.route = route;
    this.timeOfDay = timeOfDay;

    this.windowTex = createWindowTexture(timeOfDay);
    this.stopLineTex = createStopLineTexture();

    // 1, 2, 3: Generate non-tiling noise, normal maps, and dry/wet/puddle roughness masks
    const wetness = timeOfDay === 'night' ? 0.65 : timeOfDay === 'sunset' ? 0.5 : 0.35;
    this.asphaltPbr = createAsphaltPbr(
      timeOfDay === 'night' ? '#252B36' : '#4A5059',
      wetness,
      4,
      4
    );
    this.concretePbr = createAsphaltPbr(
      route.environment === 'subway' ? '#3B424D' : '#8C929A',
      wetness * 0.8,
      2,
      2
    );
    this.grassPbr = createTerrainNoisePbr(
      timeOfDay === 'night' ? '#17281C' : timeOfDay === 'sunset' ? '#4C6236' : '#46763E',
      timeOfDay === 'night' ? '#213626' : timeOfDay === 'sunset' ? '#63733D' : '#5E8E49',
      8,
      3
    );
    this.ricePbr = createTerrainNoisePbr(
      timeOfDay === 'night' ? '#1B2D1E' : timeOfDay === 'sunset' ? '#687C39' : '#6EA344',
      timeOfDay === 'night' ? '#253C27' : timeOfDay === 'sunset' ? '#819344' : '#88BC52',
      4,
      4
    );
    this.tilePbr = createSubwayTilePbr();

    this.sleeperMat = new THREE.MeshStandardMaterial({
      color: route.environment === 'shinkansen' ? '#A4ACB5' : '#4E443B',
      normalMap: this.concretePbr.normalMap,
      roughness: 0.88,
    });
    this.railMat = new THREE.MeshStandardMaterial({
      color: '#9BA5B0',
      metalness: 0.72,
      roughness: 0.42,
    });
    this.concreteMat = new THREE.MeshStandardMaterial({
      map: this.concretePbr.map,
      normalMap: this.concretePbr.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: this.concretePbr.roughnessMap,
      roughness: 1.0, // Driven directly by roughnessMap (0.85 dry -> 0.2 wet -> 0.03 puddle)
    });
    this.ballastMat = new THREE.MeshStandardMaterial({
      map: this.asphaltPbr.map,
      normalMap: this.asphaltPbr.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: this.asphaltPbr.roughnessMap,
      roughness: 1.0,
    });
    this.urbanRoadMat = new THREE.MeshStandardMaterial({
      map: this.asphaltPbr.map,
      normalMap: this.asphaltPbr.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: this.asphaltPbr.roughnessMap,
      roughness: 1.0,
      metalness: 0.08,
    });
    this.mastMat = new THREE.MeshStandardMaterial({
      color: '#6C7580',
      metalness: 0.55,
      roughness: 0.45,
    });
    this.buildingMat = new THREE.MeshStandardMaterial({
      map: this.windowTex,
      normalMap: this.concretePbr.normalMap,
      normalScale: new THREE.Vector2(0.35, 0.35),
      emissive: timeOfDay === 'night' ? '#FFE4A8' : timeOfDay === 'sunset' ? '#FFCC8A' : '#000000',
      emissiveMap: this.windowTex,
      emissiveIntensity: timeOfDay === 'night' ? 1.45 : timeOfDay === 'sunset' ? 0.35 : 0,
      roughness: 0.72,
    });
    this.sakuraMat = new THREE.MeshStandardMaterial({
      color: timeOfDay === 'night' ? '#9C6C7D' : '#F4B6C9',
      roughness: 0.85,
    });
    this.greenTreeMat = new THREE.MeshStandardMaterial({
      color: timeOfDay === 'night' ? '#1E3626' : '#3E7A48',
      roughness: 0.88,
    });
    this.trunkMat = new THREE.MeshStandardMaterial({ color: '#4E392C', roughness: 0.95 });
    this.tunnelWallMat = new THREE.MeshStandardMaterial({
      map: this.tilePbr.map,
      normalMap: this.tilePbr.normalMap,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap: this.tilePbr.roughnessMap,
      roughness: 1.0,
      metalness: 0.12,
    });

    // 11. HDR Emissive tunnel lights & Tokyo neon signs (> 1.0 so they bloom cleanly!)
    this.tunnelLightMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.85, 1.95, 2.2),
      toneMapped: false,
    });
    this.neonMats = [
      new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 0.45, 0.75), toneMapped: false }),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 2.2, 2.8), toneMapped: false }),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.75, 0.2), toneMapped: false }),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0.65, 2.4, 0.55), toneMapped: false }),
    ];

    this.grassMat = new THREE.MeshStandardMaterial({
      map: this.grassPbr.map,
      normalMap: this.grassPbr.normalMap,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughnessMap: this.grassPbr.roughnessMap,
      roughness: 1.0,
    });
    this.riceFieldMat = new THREE.MeshStandardMaterial({
      map: this.ricePbr.map,
      normalMap: this.ricePbr.normalMap,
      normalScale: new THREE.Vector2(0.16, 0.16),
      roughness: 0.65,
      metalness: 0.06,
    });
    this.waterMat = new THREE.MeshStandardMaterial({
      color: timeOfDay === 'night' ? '#0C1F38' : timeOfDay === 'sunset' ? '#A46F5A' : '#2C6FA8',
      normalMap: this.grassPbr.normalMap,
      normalScale: new THREE.Vector2(0.2, 0.2),
      roughness: 0.14,
      metalness: 0.45,
    });
    this.trussMat = new THREE.MeshStandardMaterial({
      color: '#C23B2B',
      roughness: 0.42,
      metalness: 0.48,
    });

    // 8. Planar Reflection masked by puddle roughness (only wet puddles reflect, never a solid blue slab!)
    this.initPlanarReflector();

    this.update(0);
  }

  private initPlanarReflector(): void {
    const reflGeo = new THREE.PlaneGeometry(10.4, 160);
    const maxAlpha = this.timeOfDay === 'night' ? 0.42 : this.timeOfDay === 'sunset' ? 0.28 : 0.18;

    // Custom roughness-masked & slightly blurred planar reflection shader
    const puddleShader = {
      name: 'PuddleReflectorShader',
      uniforms: {
        color: { value: null },
        tDiffuse: { value: null },
        textureMatrix: { value: null },
        tRoughness: { value: this.asphaltPbr.roughnessMap },
        uMaxAlpha: { value: maxAlpha },
      },
      vertexShader: /* glsl */ `
        uniform mat4 textureMatrix;
        varying vec4 vUv;
        varying vec2 vWorldUv;
        void main() {
          vUv = textureMatrix * vec4( position, 1.0 );
          vWorldUv = uv * vec2( 2.0, 22.0 );
          gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 color;
        uniform sampler2D tDiffuse;
        uniform sampler2D tRoughness;
        uniform float uMaxAlpha;
        varying vec4 vUv;
        varying vec2 vWorldUv;

        void main() {
          float rough = texture2D( tRoughness, vWorldUv ).r;
          // Only damp/puddle areas (rough < 0.45) show planar reflection; dry concrete stays matte
          float wetness = 1.0 - smoothstep( 0.04, 0.45, rough );
          if ( wetness < 0.02 ) discard;

          // Blur the planar reflection proportionally to surface roughness
          vec2 projUv = vUv.xy / vUv.w;
          float blur = rough * 0.012;
          vec3 refl = texture2D( tDiffuse, projUv ).rgb * 0.4;
          refl += texture2D( tDiffuse, projUv + vec2( blur, 0.0 ) ).rgb * 0.15;
          refl += texture2D( tDiffuse, projUv - vec2( blur, 0.0 ) ).rgb * 0.15;
          refl += texture2D( tDiffuse, projUv + vec2( 0.0, blur ) ).rgb * 0.15;
          refl += texture2D( tDiffuse, projUv - vec2( 0.0, blur ) ).rgb * 0.15;

          // Clamp HDR reflection so the reflected sun never causes nuclear bloom on the tracks
          refl = min( refl * color, vec3( 0.95 ) );
          gl_FragColor = vec4( refl, wetness * uMaxAlpha );
        }
      `,
    };

    const reflector = new Reflector(reflGeo, {
      clipBias: 0.004,
      textureWidth: 512,
      textureHeight: 512,
      color: this.timeOfDay === 'night' ? 0x6f84a8 : 0x8a95a2,
      shader: puddleShader,
    });
    reflector.rotation.x = -Math.PI / 2;

    const mat = reflector.material as THREE.ShaderMaterial;
    mat.transparent = true;
    mat.depthWrite = false;

    this.planarReflector = reflector;
    this.scene.add(reflector);
  }

  public update(playerDistanceM: number): void {
    // Keep planar reflection plane aligned beneath the train on the wet deck
    if (this.planarReflector) {
      const pt = getTrackPoint(this.route, playerDistanceM + 25);
      const rightX = -pt.dz;
      const rightZ = pt.dx;
      this.planarReflector.position.set(
        pt.x + rightX * 2.2,
        pt.y + 0.035,
        pt.z + rightZ * 2.2
      );
      this.planarReflector.rotation.set(-Math.PI / 2, 0, pt.heading);
    }

    const centerChunk = Math.floor(playerDistanceM / CHUNK_LENGTH);
    if (centerChunk === this.currentCenterChunk) return;
    this.currentCenterChunk = centerChunk;

    const minChunk = Math.max(-2, centerChunk - CHUNKS_BEHIND);
    const maxChunk = Math.min(
      Math.ceil(this.route.totalLengthM / CHUNK_LENGTH) + 3,
      centerChunk + CHUNKS_AHEAD
    );

    for (const [idx, group] of this.chunks.entries()) {
      if (idx < minChunk || idx > maxChunk) {
        this.scene.remove(group);
        this.chunks.delete(idx);
      }
    }

    for (let idx = minChunk; idx <= maxChunk; idx++) {
      if (!this.chunks.has(idx)) {
        const chunkGroup = this.buildChunk(idx);
        this.chunks.set(idx, chunkGroup);
        this.scene.add(chunkGroup);
      }
    }
  }

  private buildChunk(chunkIndex: number): THREE.Group {
    const group = new THREE.Group();
    const startS = chunkIndex * CHUNK_LENGTH;
    const rand = mulberry32(chunkIndex * 7919 + this.route.id.charCodeAt(0) * 131);
    const dummy = new THREE.Object3D();

    // 1) Instanced Sleepers
    const sleeperStep = 1.4;
    const sleeperSamples = Math.floor(CHUNK_LENGTH / sleeperStep);
    const sleepers = new THREE.InstancedMesh(
      this.sleeperGeo,
      this.sleeperMat,
      sleeperSamples * 2
    );
    sleepers.receiveShadow = true;
    let si = 0;
    for (let i = 0; i < sleeperSamples; i++) {
      const s = startS + i * sleeperStep;
      const pt = getTrackPoint(this.route, s);
      const rightX = -pt.dz;
      const rightZ = pt.dx;

      dummy.position.set(pt.x, pt.y + 0.06, pt.z);
      dummy.rotation.set(0, -pt.heading, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      sleepers.setMatrixAt(si++, dummy.matrix);

      dummy.position.set(pt.x + rightX * 4.4, pt.y + 0.06, pt.z + rightZ * 4.4);
      dummy.updateMatrix();
      sleepers.setMatrixAt(si++, dummy.matrix);
    }
    sleepers.instanceMatrix.needsUpdate = true;
    group.add(sleepers);

    // 2) Instanced Rails & Normal-Mapped/Roughness-Masked Trackbed Deck
    const segCount = 20;
    const segLen = CHUNK_LENGTH / segCount;
    const rails = new THREE.InstancedMesh(this.railSegGeo, this.railMat, segCount * 4);
    const deckGeo = new THREE.BoxGeometry(10.8, 0.75, segLen + 0.25);
    const deckMesh = new THREE.InstancedMesh(
      deckGeo,
      this.route.environment === 'subway' ? this.ballastMat : this.concreteMat,
      segCount
    );
    deckMesh.receiveShadow = true;
    deckMesh.castShadow = this.route.environment !== 'subway';

    let ri = 0;
    for (let i = 0; i < segCount; i++) {
      const s = startS + (i + 0.5) * segLen;
      const pt = getTrackPoint(this.route, s);
      const rightX = -pt.dz;
      const rightZ = pt.dx;

      dummy.position.set(pt.x + rightX * 2.2, pt.y - 0.36, pt.z + rightZ * 2.2);
      dummy.rotation.set(0, -pt.heading, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      deckMesh.setMatrixAt(i, dummy.matrix);

      const gauge = this.route.id === 'tokaido' ? 0.72 : 0.56;
      const railOffsets = [-gauge, gauge, 4.4 - gauge, 4.4 + gauge];
      for (const off of railOffsets) {
        dummy.position.set(pt.x + rightX * off, pt.y + 0.19, pt.z + rightZ * off);
        dummy.updateMatrix();
        rails.setMatrixAt(ri++, dummy.matrix);
      }
    }
    rails.instanceMatrix.needsUpdate = true;
    deckMesh.instanceMatrix.needsUpdate = true;
    group.add(deckMesh, rails);

    // 3) Environment-specific architecture
    if (this.route.environment === 'subway') {
      this.buildSubwayTunnel(group, startS, dummy);
    } else {
      this.buildOverheadMastsAndPillars(group, startS, dummy);
      if (this.route.environment === 'urban') {
        this.buildTokyoUrbanScenery(group, startS, rand, dummy);
      } else {
        this.buildTokaidoScenery(group, startS, rand, dummy);
      }
    }

    // 4) Stations inside this chunk
    for (const station of this.route.stations) {
      if (
        station.distanceM >= startS - 10 &&
        station.distanceM < startS + CHUNK_LENGTH - 10
      ) {
        this.buildStation(group, station);
      }
    }

    return group;
  }

  private buildSubwayTunnel(group: THREE.Group, startS: number, dummy: THREE.Object3D): void {
    const segs = 10;
    const step = CHUNK_LENGTH / segs;

    const walls = new THREE.InstancedMesh(this.tilePanelGeo, this.tunnelWallMat, segs * 2);
    const ceiling = new THREE.InstancedMesh(
      new THREE.BoxGeometry(11.6, 0.4, step + 0.3),
      this.concreteMat,
      segs
    );
    const lights = new THREE.InstancedMesh(this.tunnelLightGeo, this.tunnelLightMat, segs);

    let wi = 0;
    for (let i = 0; i < segs; i++) {
      const s = startS + (i + 0.5) * step;
      const pt = getTrackPoint(this.route, s);
      const rightX = -pt.dz;
      const rightZ = pt.dx;

      for (const sideOffset of [-3.3, 7.7]) {
        dummy.position.set(pt.x + rightX * sideOffset, pt.y + 2.4, pt.z + rightZ * sideOffset);
        dummy.rotation.set(0, -pt.heading, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        walls.setMatrixAt(wi++, dummy.matrix);
      }

      dummy.position.set(pt.x + rightX * 2.2, pt.y + 4.7, pt.z + rightZ * 2.2);
      dummy.updateMatrix();
      ceiling.setMatrixAt(i, dummy.matrix);

      dummy.position.set(pt.x + rightX * 0.1, pt.y + 4.42, pt.z + rightZ * 0.1);
      dummy.updateMatrix();
      lights.setMatrixAt(i, dummy.matrix);
    }
    walls.instanceMatrix.needsUpdate = true;
    ceiling.instanceMatrix.needsUpdate = true;
    lights.instanceMatrix.needsUpdate = true;
    group.add(walls, ceiling, lights);

    if (Math.abs(Math.floor(startS / 100)) % 2 === 1) {
      const pt = getTrackPoint(this.route, startS + 40);
      const rightX = -pt.dz;
      const rightZ = pt.dx;
      const sigGroup = new THREE.Group();
      sigGroup.position.set(pt.x - rightX * 2.55, pt.y + 2.8, pt.z - rightZ * 2.55);
      sigGroup.rotation.y = -pt.heading;

      const housing = new THREE.Mesh(
        new THREE.BoxGeometry(0.35, 1.0, 0.3),
        new THREE.MeshStandardMaterial({ color: '#181C22' })
      );
      sigGroup.add(housing);
      const lamp = new THREE.Mesh(
        new THREE.CircleGeometry(0.11, 12),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 2.8, 1.1), toneMapped: false })
      );
      lamp.position.set(0, 0.22, 0.16);
      sigGroup.add(lamp);
      group.add(sigGroup);
    }
  }

  private buildOverheadMastsAndPillars(
    group: THREE.Group,
    startS: number,
    dummy: THREE.Object3D
  ): void {
    const mastCount = 3;
    const poles = new THREE.InstancedMesh(this.mastPoleGeo, this.mastMat, mastCount * 2);
    const beams = new THREE.InstancedMesh(this.mastBeamGeo, this.mastMat, mastCount);
    const pillars = new THREE.InstancedMesh(this.pillarGeo, this.concreteMat, mastCount * 2);
    poles.castShadow = true;
    beams.castShadow = true;
    pillars.castShadow = true;
    pillars.receiveShadow = true;

    let pi = 0;
    let pli = 0;
    for (let i = 0; i < mastCount; i++) {
      const s = startS + (i + 0.5) * (CHUNK_LENGTH / mastCount);
      const pt = getTrackPoint(this.route, s);
      const rightX = -pt.dz;
      const rightZ = pt.dx;

      for (const sideOffset of [-2.8, 7.2]) {
        dummy.position.set(pt.x + rightX * sideOffset, pt.y + 3.1, pt.z + rightZ * sideOffset);
        dummy.rotation.set(0, -pt.heading, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        poles.setMatrixAt(pi++, dummy.matrix);

        dummy.position.set(pt.x + rightX * sideOffset * 0.72, pt.y - 6.1, pt.z + rightZ * sideOffset * 0.72);
        dummy.updateMatrix();
        pillars.setMatrixAt(pli++, dummy.matrix);
      }

      dummy.position.set(pt.x + rightX * 2.2, pt.y + 6.1, pt.z + rightZ * 2.2);
      dummy.updateMatrix();
      beams.setMatrixAt(i, dummy.matrix);
    }
    poles.instanceMatrix.needsUpdate = true;
    beams.instanceMatrix.needsUpdate = true;
    pillars.instanceMatrix.needsUpdate = true;
    group.add(poles, beams, pillars);
  }

  private buildTokyoUrbanScenery(
    group: THREE.Group,
    startS: number,
    rand: () => number,
    dummy: THREE.Object3D
  ): void {
    const midPt = getTrackPoint(this.route, startS + CHUNK_LENGTH * 0.5);

    // Cracked, wet/puddle roughness-masked urban asphalt
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(240, CHUNK_LENGTH + 4),
      this.urbanRoadMat
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(midPt.x, 0, midPt.z);
    ground.receiveShadow = true;
    group.add(ground);

    const bldgCount = 16;
    const buildings = new THREE.InstancedMesh(this.buildingGeo, this.buildingMat, bldgCount);
    buildings.castShadow = true;
    buildings.receiveShadow = true;
    const neonBoxes: Array<{ x: number; y: number; z: number; w: number; h: number; matIdx: number }> = [];

    for (let i = 0; i < bldgCount; i++) {
      const s = startS + rand() * CHUNK_LENGTH;
      const pt = getTrackPoint(this.route, s);
      const rightX = -pt.dz;
      const rightZ = pt.dx;
      const isLeft = i % 2 === 0;
      const lateral = isLeft ? -(14 + rand() * 44) : 18 + rand() * 44;

      const bw = 9 + rand() * 14;
      const bd = 9 + rand() * 14;
      const bh = 16 + rand() * 52;

      const bx = pt.x + rightX * lateral;
      const bz = pt.z + rightZ * lateral;
      dummy.position.set(bx, bh / 2, bz);
      dummy.rotation.set(0, -pt.heading, 0);
      dummy.scale.set(bw, bh, bd);
      dummy.updateMatrix();
      buildings.setMatrixAt(i, dummy.matrix);

      if (Math.abs(lateral) < 34 && rand() > 0.35) {
        neonBoxes.push({
          x: pt.x + rightX * (isLeft ? lateral + bw * 0.52 : lateral - bw * 0.52),
          y: 9 + rand() * Math.min(24, bh - 8),
          z: bz,
          w: 0.4,
          h: 3.5 + rand() * 5.5,
          matIdx: Math.floor(rand() * this.neonMats.length),
        });
      }
    }
    buildings.instanceMatrix.needsUpdate = true;
    group.add(buildings);

    for (const nb of neonBoxes) {
      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(nb.w, nb.h, 2.2),
        this.neonMats[nb.matIdx]
      );
      sign.position.set(nb.x, nb.y, nb.z);
      group.add(sign);
    }

    const treeCount = 12;
    const trunks = new THREE.InstancedMesh(this.treeTrunkGeo, this.trunkMat, treeCount);
    const crowns = new THREE.InstancedMesh(this.treeCrownGeo, this.sakuraMat, treeCount);
    crowns.castShadow = true;
    for (let i = 0; i < treeCount; i++) {
      const s = startS + (i + 0.5) * (CHUNK_LENGTH / treeCount);
      const pt = getTrackPoint(this.route, s);
      const rightX = -pt.dz;
      const rightZ = pt.dx;
      const lateral = i % 2 === 0 ? -9.5 : 13.5;

      dummy.position.set(pt.x + rightX * lateral, 1.4, pt.z + rightZ * lateral);
      dummy.rotation.set(0, rand() * Math.PI, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      dummy.position.set(pt.x + rightX * lateral, 3.8, pt.z + rightZ * lateral);
      const sc = 0.85 + rand() * 0.5;
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      crowns.setMatrixAt(i, dummy.matrix);
    }
    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
    group.add(trunks, crowns);

    if (Math.abs(Math.floor(startS / 100)) % 3 === 1) {
      const pt = getTrackPoint(this.route, startS + 50);
      const rightX = -pt.dz;
      const rightZ = pt.dx;
      const bridge = new THREE.Mesh(
        new THREE.BoxGeometry(19, 0.9, 3.2),
        this.concreteMat
      );
      bridge.position.set(pt.x + rightX * 2.2, pt.y + 7.4, pt.z + rightZ * 2.2);
      bridge.rotation.y = -pt.heading;
      bridge.castShadow = true;
      group.add(bridge);
    }
  }

  private buildTokaidoScenery(
    group: THREE.Group,
    startS: number,
    rand: () => number,
    dummy: THREE.Object3D
  ): void {
    const midPt = getTrackPoint(this.route, startS + CHUNK_LENGTH * 0.5);
    const isRiver = isRiverBridgeAt(this.route, startS + 50);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(520, CHUNK_LENGTH + 4),
      isRiver ? this.waterMat : this.grassMat
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(midPt.x, 0, midPt.z);
    ground.receiveShadow = true;
    group.add(ground);

    if (isRiver) {
      const trussCount = 4;
      for (let i = 0; i < trussCount; i++) {
        const s = startS + (i + 0.5) * (CHUNK_LENGTH / trussCount);
        const pt = getTrackPoint(this.route, s);
        const rightX = -pt.dz;
        const rightZ = pt.dx;

        const archGroup = new THREE.Group();
        archGroup.position.set(pt.x + rightX * 2.2, pt.y, pt.z + rightZ * 2.2);
        archGroup.rotation.y = -pt.heading;

        for (const side of [-5.2, 5.2]) {
          const beam = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 25), this.trussMat);
          beam.position.set(side, 6.2, 0);
          beam.castShadow = true;
          archGroup.add(beam);

          const post = new THREE.Mesh(new THREE.BoxGeometry(0.42, 6.4, 0.42), this.trussMat);
          post.position.set(side, 3.1, 0);
          post.castShadow = true;
          archGroup.add(post);
        }
        const topCross = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.35, 0.35), this.trussMat);
        topCross.position.set(0, 6.2, 0);
        archGroup.add(topCross);
        group.add(archGroup);
      }
      return;
    }

    for (const side of [-1, 1]) {
      const paddy = new THREE.Mesh(
        new THREE.PlaneGeometry(85, CHUNK_LENGTH * 0.86),
        this.riceFieldMat
      );
      paddy.rotation.x = -Math.PI / 2;
      paddy.position.set(midPt.x + side * 68, 0.08, midPt.z);
      paddy.receiveShadow = true;
      group.add(paddy);
    }

    const houseCount = 12;
    const houses = new THREE.InstancedMesh(this.buildingGeo, this.buildingMat, houseCount);
    houses.castShadow = true;
    houses.receiveShadow = true;
    for (let i = 0; i < houseCount; i++) {
      const s = startS + rand() * CHUNK_LENGTH;
      const pt = getTrackPoint(this.route, s);
      const rightX = -pt.dz;
      const rightZ = pt.dx;
      const isLeft = i % 2 === 0;
      const lateral = isLeft ? -(18 + rand() * 85) : 22 + rand() * 85;
      const w = 7 + rand() * 7;
      const d = 7 + rand() * 8;
      const h = 5 + rand() * 8;

      dummy.position.set(pt.x + rightX * lateral, h / 2, pt.z + rightZ * lateral);
      dummy.rotation.set(0, -pt.heading, 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      houses.setMatrixAt(i, dummy.matrix);
    }
    houses.instanceMatrix.needsUpdate = true;
    group.add(houses);

    const treeCount = 14;
    const trunks = new THREE.InstancedMesh(this.treeTrunkGeo, this.trunkMat, treeCount);
    const crowns = new THREE.InstancedMesh(
      this.treeCrownGeo,
      Math.abs(Math.floor(startS / 100)) % 4 === 0 ? this.sakuraMat : this.greenTreeMat,
      treeCount
    );
    crowns.castShadow = true;
    for (let i = 0; i < treeCount; i++) {
      const s = startS + rand() * CHUNK_LENGTH;
      const pt = getTrackPoint(this.route, s);
      const rightX = -pt.dz;
      const rightZ = pt.dx;
      const lateral = (i % 2 === 0 ? -1 : 1) * (14 + rand() * 65);

      dummy.position.set(pt.x + rightX * lateral, 1.4, pt.z + rightZ * lateral);
      dummy.rotation.set(0, rand() * Math.PI, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      const sc = 0.9 + rand() * 0.7;
      dummy.position.set(pt.x + rightX * lateral, 3.8, pt.z + rightZ * lateral);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      crowns.setMatrixAt(i, dummy.matrix);
    }
    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
    group.add(trunks, crowns);
  }

  private buildStation(group: THREE.Group, station: StationDef): void {
    const pt = getTrackPoint(this.route, station.distanceM);
    const stationGroup = new THREE.Group();
    stationGroup.position.set(pt.x, pt.y, pt.z);
    stationGroup.rotation.y = -pt.heading;

    const pLen = station.platformLength;
    const platMat = new THREE.MeshStandardMaterial({
      map: this.concretePbr.map,
      normalMap: this.concretePbr.normalMap,
      roughnessMap: this.concretePbr.roughnessMap,
      roughness: 0.95,
      color: '#D4DBE3',
    });
    const yellowMat = new THREE.MeshStandardMaterial({ color: '#F5C400', roughness: 0.6 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: '#2F3845', roughness: 0.58 });

    const zCenter = pLen * 0.42;

    const buildSide = (side: -1 | 1) => {
      const xBase = side === -1 ? -4.3 : 4.3;

      const deck = new THREE.Mesh(new THREE.BoxGeometry(4.6, 1.15, pLen), platMat);
      deck.position.set(xBase, 0.56, zCenter);
      deck.receiveShadow = true;
      deck.castShadow = true;
      stationGroup.add(deck);

      const tactile = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.04, pLen), yellowMat);
      tactile.position.set(xBase - side * 1.95, 1.16, zCenter);
      stationGroup.add(tactile);

      const canopy = new THREE.Mesh(new THREE.BoxGeometry(4.9, 0.22, pLen * 0.92), canopyMat);
      canopy.position.set(xBase, 4.35, zCenter);
      canopy.castShadow = true;
      stationGroup.add(canopy);

      const lightStrip = new THREE.Mesh(
        new THREE.BoxGeometry(0.35, 0.08, pLen * 0.85),
        this.tunnelLightMat
      );
      lightStrip.position.set(xBase, 4.22, zCenter);
      stationGroup.add(lightStrip);

      const signTex = createStationSignTexture(station, this.route.lineColor);
      const signMat = new THREE.MeshBasicMaterial({ map: signTex });
      for (const zOff of [10, 45]) {
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.06), signMat);
        sign.position.set(xBase - side * 0.4, 3.45, zOff);
        stationGroup.add(sign);
      }
    };

    if (station.platformSide === 'left' || station.platformSide === 'both') {
      buildSide(-1);
    }
    if (station.platformSide === 'right' || station.platformSide === 'both') {
      buildSide(1);
    }

    const stopZone = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 4.2),
      new THREE.MeshBasicMaterial({ map: this.stopLineTex })
    );
    stopZone.rotation.x = -Math.PI / 2;
    stopZone.position.set(0, 0.26, 0);
    stationGroup.add(stopZone);

    const beaconPole = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 2.8, 0.14),
      new THREE.MeshBasicMaterial({ color: '#10B981' })
    );
    beaconPole.position.set(-2.15, 1.6, 0);
    stationGroup.add(beaconPole);

    const beaconTop = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 0.55, 0.18),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 2.2, 1.3), toneMapped: false })
    );
    beaconTop.position.set(-2.15, 3.0, 0);
    stationGroup.add(beaconTop);

    const pLight = new THREE.PointLight('#FFF3DC', 18, 45);
    pLight.position.set(0, 4.0, 12);
    stationGroup.add(pLight);

    group.add(stationGroup);
  }

  public dispose(): void {
    for (const group of this.chunks.values()) {
      this.scene.remove(group);
    }
    this.chunks.clear();
    if (this.planarReflector) {
      this.scene.remove(this.planarReflector);
      this.planarReflector.dispose();
    }
    this.asphaltPbr.dispose();
    this.concretePbr.dispose();
    this.grassPbr.dispose();
    this.ricePbr.dispose();
    this.tilePbr.dispose();
    this.windowTex.dispose();
    this.stopLineTex.dispose();
  }
}
