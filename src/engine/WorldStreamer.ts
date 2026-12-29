import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { getTrackPoint, isRiverBridgeAt, isRuralSectionAt } from '../sim/trackMath';
import type { DriveMode, RouteDef, StationDef, StationPhase, TimeOfDay } from '../types/sim';
import { createLeafyTreeGeometries } from './ProceduralFoliage';
import {
  createAsphaltPbr,
  createSubwayTilePbr,
  createTerrainNoisePbr,
  type PbrTextureSet,
} from './ProceduralTextures';

const CHUNK_LENGTH = 100;
const CHUNKS_BEHIND = 7;  // 700m behind train -> nothing ever visibly despawns in Chase View, while staying 60 FPS!
const CHUNKS_AHEAD = 10;  // 1.0 km ahead visibility

interface AnimatedPassenger {
  mesh: THREE.Group;
  side: -1 | 1; // -1 = left platform, +1 = right platform
  role: 'boarding' | 'alighting' | 'waiting';
  baseX: number;
  baseZ: number;
  phaseOffset: number;
}

interface StationActors {
  stationId: string;
  passengers: AnimatedPassenger[];
  screenDoors: Array<{ mesh: THREE.Mesh; closedZ: number; openDir: number }>;
}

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
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle =
    timeOfDay === 'night' ? '#1E2533' : timeOfDay === 'sunset' ? '#B9B0A8' : '#CFD6DE';
  ctx.fillRect(0, 0, 256, 512);

  const rand = mulberry32(42);
  for (let y = 12; y < 500; y += 28) {
    ctx.fillStyle =
      timeOfDay === 'night' ? '#151B26' : timeOfDay === 'sunset' ? '#998E86' : '#AEB8C4';
    ctx.fillRect(0, y + 18, 256, 5);

    for (let x = 10; x < 246; x += 28) {
      const lit = rand() < (timeOfDay === 'night' ? 0.62 : timeOfDay === 'sunset' ? 0.32 : 0.04);
      if (lit) {
        ctx.fillStyle = rand() > 0.35 ? '#FFE5A0' : '#C8E6FF';
      } else {
        ctx.fillStyle =
          timeOfDay === 'night' ? '#111722' : timeOfDay === 'sunset' ? '#4F6075' : '#4C6A87';
      }
      ctx.fillRect(x, y, 18, 16);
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
  ctx.font = 'bold 28px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(station.code, 59, 59);

  ctx.fillStyle = '#14181F';
  ctx.font = 'bold 48px "Noto Sans JP", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(station.japaneseName, 114, 54);

  ctx.fillStyle = '#3A424E';
  ctx.font = '600 24px "Inter", sans-serif';
  ctx.fillText(station.name.toUpperCase(), 116, 92);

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

function buildCommuterMesh(coatColor: string, pantsColor: string): THREE.Group {
  const person = new THREE.Group();
  const coatMat = new THREE.MeshStandardMaterial({ color: coatColor, roughness: 0.8 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: pantsColor, roughness: 0.85 });
  const skinMat = new THREE.MeshStandardMaterial({ color: '#F0C9A8', roughness: 0.7 });
  const hairMat = new THREE.MeshStandardMaterial({ color: '#1B1E24', roughness: 0.9 });

  // Legs
  for (const lx of [-0.09, 0.09]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.74, 0.14), pantsMat);
    leg.position.set(lx, 0.37, 0);
    leg.castShadow = true;
    person.add(leg);
  }
  // Torso / Jacket
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.62, 0.22), coatMat);
  torso.position.y = 1.05;
  torso.castShadow = true;
  person.add(torso);

  // Head + Hair
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 10), skinMat);
  head.position.y = 1.52;
  person.add(head);

  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.135, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
    hairMat
  );
  hair.position.y = 1.54;
  person.add(hair);

  return person;
}

export class WorldStreamer {
  private scene: THREE.Scene;
  private route: RouteDef;
  private timeOfDay: TimeOfDay;
  private driveMode: DriveMode;
  private chunks = new Map<number, THREE.Group>();
  private stationActors = new Map<string, StationActors>();
  private currentCenterChunk = -999;

  private planarReflector: Reflector | null = null;

  // Shared geometries for high-FPS InstancedMesh rendering
  private sleeperGeo = new THREE.BoxGeometry(2.45, 0.14, 0.24);
  private railSegGeo = new THREE.BoxGeometry(0.11, 0.16, 5.25);
  private mastPoleGeo = new THREE.BoxGeometry(0.24, 6.4, 0.24);
  private mastBeamGeo = new THREE.BoxGeometry(9.6, 0.22, 0.22);
  private treeTrunkGeo: THREE.BufferGeometry;
  private treeLeavesGeo: THREE.BufferGeometry;
  private buildingGeo = new THREE.BoxGeometry(1, 1, 1);
  // 4.8m overlapping tunnel segments every 4m -> airtight smooth curved tunnels!
  private tilePanelGeo = new THREE.BoxGeometry(0.32, 4.9, 4.85);
  private tunnelCeilingGeo = new THREE.BoxGeometry(12.2, 0.45, 4.85);
  private tunnelRibGeo = new THREE.BoxGeometry(12.0, 0.28, 0.35);
  private tunnelLightGeo = new THREE.BoxGeometry(0.42, 0.12, 2.4);

  private asphaltPbr: PbrTextureSet;
  private concretePbr: PbrTextureSet;
  private grassPbr: PbrTextureSet;
  private ricePbr: PbrTextureSet;
  private tilePbr: PbrTextureSet;

  private sleeperMat: THREE.MeshStandardMaterial;
  private railMat: THREE.MeshStandardMaterial;
  private concreteMat: THREE.MeshStandardMaterial;
  private ballastMat: THREE.MeshStandardMaterial;
  private mastMat: THREE.MeshStandardMaterial;
  private buildingMat: THREE.MeshStandardMaterial;
  private buildingAltMat: THREE.MeshStandardMaterial;
  private sakuraMat: THREE.MeshStandardMaterial;
  private greenTreeMat: THREE.MeshStandardMaterial;
  private trunkMat: THREE.MeshStandardMaterial;
  private tunnelWallMat: THREE.MeshStandardMaterial;
  private tunnelLightMat: THREE.MeshBasicMaterial;
  private neonMats: THREE.MeshBasicMaterial[];
  private stopLineTex: THREE.CanvasTexture;
  private windowTex: THREE.CanvasTexture;
  private waterMat: THREE.MeshStandardMaterial;
  private trussMat: THREE.MeshStandardMaterial;

  constructor(
    scene: THREE.Scene,
    route: RouteDef,
    timeOfDay: TimeOfDay,
    driveMode: DriveMode = 'station'
  ) {
    this.scene = scene;
    this.route = route;
    this.timeOfDay = timeOfDay;
    this.driveMode = driveMode;

    // Build realistic branching trees with individual leaves!
    const leafy = createLeafyTreeGeometries();
    this.treeTrunkGeo = leafy.trunkGeo;
    this.treeLeavesGeo = leafy.leavesGeo;

    this.windowTex = createWindowTexture(timeOfDay);
    this.stopLineTex = createStopLineTexture();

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
    this.grassPbr = createTerrainNoisePbr('#46763E', '#5E8E49', 8, 3);
    this.ricePbr = createTerrainNoisePbr('#6EA344', '#88BC52', 4, 4);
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
      roughness: 1.0,
    });
    this.ballastMat = new THREE.MeshStandardMaterial({
      map: this.asphaltPbr.map,
      normalMap: this.asphaltPbr.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: this.asphaltPbr.roughnessMap,
      roughness: 1.0,
    });
    this.mastMat = new THREE.MeshStandardMaterial({
      color: '#6C7580',
      metalness: 0.55,
      roughness: 0.45,
    });
    this.buildingMat = new THREE.MeshStandardMaterial({
      map: this.windowTex,
      normalMap: this.concretePbr.normalMap,
      normalScale: new THREE.Vector2(0.32, 0.32),
      emissive: timeOfDay === 'night' ? '#FFE4A8' : timeOfDay === 'sunset' ? '#FFCC8A' : '#000000',
      emissiveMap: this.windowTex,
      emissiveIntensity: timeOfDay === 'night' ? 1.45 : timeOfDay === 'sunset' ? 0.35 : 0,
      roughness: 0.7,
    });
    this.buildingAltMat = new THREE.MeshStandardMaterial({
      map: this.windowTex,
      color: timeOfDay === 'night' ? '#A4B4CC' : '#E8E3DC',
      emissive: timeOfDay === 'night' ? '#B9E2FF' : '#000000',
      emissiveMap: this.windowTex,
      emissiveIntensity: timeOfDay === 'night' ? 1.15 : 0,
      roughness: 0.62,
    });
    this.sakuraMat = new THREE.MeshStandardMaterial({
      color: timeOfDay === 'night' ? '#B27C8E' : '#F6B8CE',
      roughness: 0.78,
      side: THREE.DoubleSide,
    });
    this.greenTreeMat = new THREE.MeshStandardMaterial({
      color: timeOfDay === 'night' ? '#1E3C28' : '#3C7E46',
      roughness: 0.82,
      side: THREE.DoubleSide,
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

    this.initPlanarReflector();
    this.update(0);
  }

  private initPlanarReflector(): void {
    const reflGeo = new THREE.PlaneGeometry(10.4, 160);
    const maxAlpha = this.timeOfDay === 'night' ? 0.4 : this.timeOfDay === 'sunset' ? 0.26 : 0.16;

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
          float wetness = 1.0 - smoothstep( 0.04, 0.45, rough );
          if ( wetness < 0.02 ) discard;

          vec2 projUv = vUv.xy / vUv.w;
          float blur = rough * 0.012;
          vec3 refl = texture2D( tDiffuse, projUv ).rgb * 0.4;
          refl += texture2D( tDiffuse, projUv + vec2( blur, 0.0 ) ).rgb * 0.15;
          refl += texture2D( tDiffuse, projUv - vec2( blur, 0.0 ) ).rgb * 0.15;
          refl += texture2D( tDiffuse, projUv + vec2( 0.0, blur ) ).rgb * 0.15;
          refl += texture2D( tDiffuse, projUv - vec2( 0.0, blur ) ).rgb * 0.15;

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

  /**
   * Animates platform screen doors and boarding/alighting Japanese commuters
   * whenever the train stops at a station in Station Mode!
   */
  public updateStationAnimations(
    stationPhase: StationPhase,
    dwellRemainingS: number,
    activeStationId: string | null,
    timeS: number
  ): void {
    for (const actors of this.stationActors.values()) {
      const isActive =
        activeStationId === actors.stationId &&
        (stationPhase === 'doors_open' || stationPhase === 'departing');

      // Normalized door open progress (0 = closed, 1 = open)
      const doorOpenFactor = isActive
        ? stationPhase === 'doors_open'
          ? 1.0
          : Math.min(1, dwellRemainingS / 1.0)
        : 0.0;

      // Slide glass platform screen doors open/closed smoothly
      for (const sd of actors.screenDoors) {
        const targetZ = sd.closedZ + sd.openDir * 1.15 * doorOpenFactor;
        sd.mesh.position.z += (targetZ - sd.mesh.position.z) * 0.16;
      }

      // Animate commuters boarding into train doors & alighting onto platform
      const dwellProgress = isActive ? Math.max(0, Math.min(1, 1 - dwellRemainingS / 5.2)) : 0;
      for (const p of actors.passengers) {
        if (isActive && p.role === 'boarding') {
          // Walk smoothly from platform toward the open train door (x = side * 1.95)
          const walkT = Math.min(1, dwellProgress * 1.45);
          const targetX = p.baseX * (1 - walkT) + p.side * 1.75 * walkT;
          p.mesh.position.x = targetX;
          p.mesh.position.y = 1.15 + Math.abs(Math.sin(timeS * 8 + p.phaseOffset)) * 0.06;
          p.mesh.visible = walkT < 0.92;
        } else if (isActive && p.role === 'alighting') {
          // Step out of the train door onto the platform & walk away toward exit
          const walkT = Math.min(1, dwellProgress * 1.35);
          p.mesh.visible = walkT > 0.08;
          p.mesh.position.x = p.side * (1.85 + walkT * 2.8);
          p.mesh.position.y = 1.15 + Math.abs(Math.sin(timeS * 8 + p.phaseOffset)) * 0.06;
        } else {
          // Idle waiting commuters subtly shifting weight
          if (p.role === 'alighting') {
            p.mesh.visible = false;
          } else {
            p.mesh.visible = true;
            p.mesh.position.x = p.baseX;
            p.mesh.position.y = 1.15 + Math.sin(timeS * 1.8 + p.phaseOffset) * 0.015;
          }
        }
      }
    }
  }

  public update(playerDistanceM: number): void {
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

  private isInsideAnyStation(s: number): boolean {
    for (const st of this.route.stations) {
      // Platform spans from st.distanceM - 18 behind stop line to st.distanceM + platformLength
      if (s >= st.distanceM - st.platformLength * 0.88 && s <= st.distanceM + 24) {
        return true;
      }
    }
    return false;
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

    // 2) Instanced Rails & Trackbed Deck
    const segCount = 20;
    const segLen = CHUNK_LENGTH / segCount;
    const rails = new THREE.InstancedMesh(this.railSegGeo, this.railMat, segCount * 4);
    const deckGeo = new THREE.BoxGeometry(10.8, 0.75, segLen + 0.45);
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

      const gauge = this.route.environment === 'shinkansen' ? 0.72 : 0.56;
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
      if (this.route.environment === 'coastal') {
        this.buildCoastalEnoshimaScenery(group, startS, rand, dummy);
      } else if (this.route.environment === 'urban') {
        this.buildDenseUrbanScenery(group, startS, rand, dummy);
      } else {
        this.buildShinkansenScenery(group, startS, rand, dummy);
      }
    }

    // 4) Stations inside this chunk
    for (const station of this.route.stations) {
      if (
        station.distanceM >= startS - 10 &&
        station.distanceM < startS + CHUNK_LENGTH - 10
      ) {
        this.buildStation(group, station, rand);
      }
    }

    return group;
  }

  /**
   * Fixed airtight curved subway tunnel:
   * - Dense 4m overlapping segments (4.85m long) + structural arch ribs so curves NEVER show gaps!
   * - Automatically opens up around station caverns so tunnel walls never cut through platforms!
   */
  private buildSubwayTunnel(group: THREE.Group, startS: number, dummy: THREE.Object3D): void {
    const segs = 25;
    const step = CHUNK_LENGTH / segs;

    const validS: number[] = [];
    for (let i = 0; i < segs; i++) {
      const s = startS + (i + 0.5) * step;
      if (!this.isInsideAnyStation(s)) {
        validS.push(s);
      }
    }

    if (validS.length > 0) {
      const walls = new THREE.InstancedMesh(this.tilePanelGeo, this.tunnelWallMat, validS.length * 2);
      const ceiling = new THREE.InstancedMesh(this.tunnelCeilingGeo, this.concreteMat, validS.length);
      const ribs = new THREE.InstancedMesh(this.tunnelRibGeo, this.concreteMat, validS.length);
      const lights = new THREE.InstancedMesh(
        this.tunnelLightGeo,
        this.tunnelLightMat,
        Math.ceil(validS.length / 2)
      );

      let wi = 0;
      let li = 0;
      for (let i = 0; i < validS.length; i++) {
        const s = validS[i];
        const pt = getTrackPoint(this.route, s);
        const rightX = -pt.dz;
        const rightZ = pt.dx;

        for (const sideOffset of [-3.4, 7.8]) {
          dummy.position.set(pt.x + rightX * sideOffset, pt.y + 2.5, pt.z + rightZ * sideOffset);
          dummy.rotation.set(0, -pt.heading, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          walls.setMatrixAt(wi++, dummy.matrix);
        }

        dummy.position.set(pt.x + rightX * 2.2, pt.y + 4.95, pt.z + rightZ * 2.2);
        dummy.updateMatrix();
        ceiling.setMatrixAt(i, dummy.matrix);

        dummy.position.set(pt.x + rightX * 2.2, pt.y + 4.68, pt.z + rightZ * 2.2);
        dummy.updateMatrix();
        ribs.setMatrixAt(i, dummy.matrix);

        if (i % 2 === 0 && li < lights.count) {
          dummy.position.set(pt.x + rightX * 0.1, pt.y + 4.56, pt.z + rightZ * 0.1);
          dummy.updateMatrix();
          lights.setMatrixAt(li++, dummy.matrix);
        }
      }
      walls.instanceMatrix.needsUpdate = true;
      ceiling.instanceMatrix.needsUpdate = true;
      ribs.instanceMatrix.needsUpdate = true;
      lights.instanceMatrix.needsUpdate = true;
      group.add(walls, ceiling, ribs, lights);
    }

    if (Math.abs(Math.floor(startS / 100)) % 2 === 1 && !this.isInsideAnyStation(startS + 40)) {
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
    poles.castShadow = true;
    beams.castShadow = true;

    const pillarTransforms: Array<{ x: number; y: number; z: number; h: number; heading: number }> = [];

    let pi = 0;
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

        // Only place concrete viaduct pillars when elevated above ground level!
        if (pt.y > 1.6) {
          pillarTransforms.push({
            x: pt.x + rightX * sideOffset * 0.72,
            y: (pt.y - 0.5) * 0.5,
            z: pt.z + rightZ * sideOffset * 0.72,
            h: Math.max(0.5, pt.y - 0.4),
            heading: pt.heading,
          });
        }
      }

      dummy.position.set(pt.x + rightX * 2.2, pt.y + 6.1, pt.z + rightZ * 2.2);
      dummy.rotation.set(0, -pt.heading, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      beams.setMatrixAt(i, dummy.matrix);
    }

    poles.instanceMatrix.needsUpdate = true;
    beams.instanceMatrix.needsUpdate = true;
    group.add(poles, beams);

    if (pillarTransforms.length > 0) {
      const unitPillarGeo = new THREE.BoxGeometry(1.5, 1.0, 1.5);
      const pillars = new THREE.InstancedMesh(unitPillarGeo, this.concreteMat, pillarTransforms.length);
      pillars.castShadow = true;
      pillars.receiveShadow = true;
      for (let i = 0; i < pillarTransforms.length; i++) {
        const p = pillarTransforms[i];
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(0, -p.heading, 0);
        dummy.scale.set(1, p.h, 1);
        dummy.updateMatrix();
        pillars.setMatrixAt(i, dummy.matrix);
      }
      pillars.instanceMatrix.needsUpdate = true;
      group.add(pillars);
    }
  }

  /**
   * Iconic Enoshima Line (Enoden) ground-level coastal scenery:
   * - Sparkling blue Sagami Bay / Pacific Ocean along the coast
   * - Sandy beach strip & coastal seawall promenade
   * - Cozy Kamakura houses, seaside pines/sakura & Japanese Fumikiri level crossings!
   */
  private buildCoastalEnoshimaScenery(
    group: THREE.Group,
    startS: number,
    rand: () => number,
    dummy: THREE.Object3D
  ): void {
    const midPt = getTrackPoint(this.route, startS + CHUNK_LENGTH * 0.5);
    const rightX = -midPt.dz;
    const rightZ = midPt.dx;

    // Sparkling Sagami Bay ocean water on the left (south/ocean) side of the coastal track
    const ocean = new THREE.Mesh(
      new THREE.PlaneGeometry(340, CHUNK_LENGTH + 14),
      this.waterMat
    );
    ocean.rotation.set(-Math.PI / 2, 0, -midPt.heading);
    ocean.position.set(midPt.x - rightX * 195, 0.04, midPt.z - rightZ * 195);
    group.add(ocean);

    // Golden coastal sandy beach strip between seawall and ocean
    const beach = new THREE.Mesh(
      new THREE.PlaneGeometry(24, CHUNK_LENGTH + 10),
      new THREE.MeshStandardMaterial({
        color: this.timeOfDay === 'night' ? '#4C463B' : '#DFCFA8',
        roughness: 0.92,
      })
    );
    beach.rotation.set(-Math.PI / 2, 0, -midPt.heading);
    beach.position.set(midPt.x - rightX * 18, 0.06, midPt.z - rightZ * 18);
    beach.receiveShadow = true;
    group.add(beach);

    // Japanese coastal residential houses & cafés on the inland (right) side
    const houseCount = 20;
    const houses = new THREE.InstancedMesh(this.buildingGeo, this.buildingAltMat, houseCount);
    houses.castShadow = true;
    houses.receiveShadow = true;
    for (let i = 0; i < houseCount; i++) {
      const s = startS + rand() * CHUNK_LENGTH;
      const pt = getTrackPoint(this.route, s);
      const rx = -pt.dz;
      const rz = pt.dx;
      const lateral = 13 + rand() * 95;
      const w = 6 + rand() * 7;
      const d = 6 + rand() * 7;
      const h = 5 + rand() * 9;

      dummy.position.set(pt.x + rx * lateral, h / 2, pt.z + rz * lateral);
      dummy.rotation.set(0, -pt.heading, 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      houses.setMatrixAt(i, dummy.matrix);
    }
    houses.instanceMatrix.needsUpdate = true;
    group.add(houses);

    // Branching leafy coastal pines & sakura trees
    const treeCount = 16;
    const trunks = new THREE.InstancedMesh(this.treeTrunkGeo, this.trunkMat, treeCount);
    const leaves = new THREE.InstancedMesh(
      this.treeLeavesGeo,
      Math.abs(Math.floor(startS / 100)) % 3 === 0 ? this.sakuraMat : this.greenTreeMat,
      treeCount
    );
    leaves.castShadow = true;
    for (let i = 0; i < treeCount; i++) {
      const s = startS + rand() * CHUNK_LENGTH;
      const pt = getTrackPoint(this.route, s);
      const rx = -pt.dz;
      const rz = pt.dx;
      const lateral = i % 4 === 0 ? -(8.5 + rand() * 4) : 11 + rand() * 70;
      const sc = 0.8 + rand() * 0.55;

      dummy.position.set(pt.x + rx * lateral, 0, pt.z + rz * lateral);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      leaves.setMatrixAt(i, dummy.matrix);
    }
    trunks.instanceMatrix.needsUpdate = true;
    leaves.instanceMatrix.needsUpdate = true;
    group.add(trunks, leaves);

    // Iconic Kamakurakokomae-style yellow/black Fumikiri level crossing every 200m!
    if (Math.abs(Math.floor(startS / 100)) % 2 === 1 && !this.isInsideAnyStation(startS + 50)) {
      const pt = getTrackPoint(this.route, startS + 50);
      const rx = -pt.dz;
      const rz = pt.dx;
      const cross = new THREE.Group();
      cross.position.set(pt.x + rx * 2.2, pt.y, pt.z + rz * 2.2);
      cross.rotation.y = -pt.heading;

      const roadStrip = new THREE.Mesh(
        new THREE.BoxGeometry(24, 0.14, 5.2),
        this.ballastMat
      );
      roadStrip.position.y = 0.05;
      cross.add(roadStrip);

      const postMat = new THREE.MeshStandardMaterial({ color: '#FACC15', roughness: 0.5 });
      const redLampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.25, 0.2), toneMapped: false });
      for (const side of [-4.6, 5.8]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.2, 0.18), postMat);
        post.position.set(side, 1.6, 2.8);
        cross.add(post);

        const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.16, 10), redLampMat);
        lamp.position.set(side, 2.5, 2.95);
        cross.add(lamp);
      }
      group.add(cross);
    }
  }

  /**
   * Dense multi-ring Japanese cityscapes (54 buildings per 100m chunk extending 230m out on both sides)
   * so there is ZERO empty void at the edges, plus branching leafy Sakura trees!
   */
  private buildDenseUrbanScenery(
    group: THREE.Group,
    startS: number,
    rand: () => number,
    dummy: THREE.Object3D
  ): void {
    // Ring 1 (Close urban street buildings) + Ring 2 (Deep city skyline blocks)
    const countA = 28;
    const countB = 26;
    const buildingsA = new THREE.InstancedMesh(this.buildingGeo, this.buildingMat, countA);
    const buildingsB = new THREE.InstancedMesh(this.buildingGeo, this.buildingAltMat, countB);
    buildingsA.castShadow = true;
    buildingsA.receiveShadow = true;
    buildingsB.receiveShadow = true;

    const neonBoxes: Array<{ x: number; y: number; z: number; w: number; h: number; matIdx: number }> = [];

    for (let i = 0; i < countA; i++) {
      const s = startS + rand() * CHUNK_LENGTH;
      const pt = getTrackPoint(this.route, s);
      const rightX = -pt.dz;
      const rightZ = pt.dx;
      const isLeft = i % 2 === 0;
      const lateral = isLeft ? -(14 + rand() * 56) : 18 + rand() * 56;

      const bw = 9 + rand() * 14;
      const bd = 9 + rand() * 14;
      const bh = 14 + rand() * 54;

      const bx = pt.x + rightX * lateral;
      const bz = pt.z + rightZ * lateral;
      dummy.position.set(bx, bh / 2, bz);
      dummy.rotation.set(0, -pt.heading, 0);
      dummy.scale.set(bw, bh, bd);
      dummy.updateMatrix();
      buildingsA.setMatrixAt(i, dummy.matrix);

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

    for (let i = 0; i < countB; i++) {
      const s = startS + rand() * CHUNK_LENGTH;
      const pt = getTrackPoint(this.route, s);
      const rightX = -pt.dz;
      const rightZ = pt.dx;
      const isLeft = i % 2 === 0;
      const lateral = isLeft ? -(72 + rand() * 165) : 76 + rand() * 165;

      const bw = 12 + rand() * 20;
      const bd = 12 + rand() * 20;
      const bh = 18 + rand() * 72;

      dummy.position.set(pt.x + rightX * lateral, bh / 2, pt.z + rightZ * lateral);
      dummy.rotation.set(0, -pt.heading, 0);
      dummy.scale.set(bw, bh, bd);
      dummy.updateMatrix();
      buildingsB.setMatrixAt(i, dummy.matrix);
    }

    buildingsA.instanceMatrix.needsUpdate = true;
    buildingsB.instanceMatrix.needsUpdate = true;
    group.add(buildingsA, buildingsB);

    for (const nb of neonBoxes) {
      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(nb.w, nb.h, 2.2),
        this.neonMats[nb.matIdx]
      );
      sign.position.set(nb.x, nb.y, nb.z);
      group.add(sign);
    }

    // Real branching leafy Sakura trees along Tokyo embankments
    const treeCount = 14;
    const trunks = new THREE.InstancedMesh(this.treeTrunkGeo, this.trunkMat, treeCount);
    const leaves = new THREE.InstancedMesh(this.treeLeavesGeo, this.sakuraMat, treeCount);
    leaves.castShadow = true;
    for (let i = 0; i < treeCount; i++) {
      const s = startS + (i + 0.5) * (CHUNK_LENGTH / treeCount);
      const pt = getTrackPoint(this.route, s);
      const rightX = -pt.dz;
      const rightZ = pt.dx;
      const lateral = i % 2 === 0 ? -(9.5 + rand() * 4) : 13.5 + rand() * 4;
      const sc = 0.85 + rand() * 0.45;

      dummy.position.set(pt.x + rightX * lateral, 0, pt.z + rightZ * lateral);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      leaves.setMatrixAt(i, dummy.matrix);
    }
    trunks.instanceMatrix.needsUpdate = true;
    leaves.instanceMatrix.needsUpdate = true;
    group.add(trunks, leaves);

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

  /**
   * Dense Japanese suburban & countryside corridor for Shinkansen lines
   * with wide town/building depth (up to 210m out) + branching leafy trees!
   */
  private buildShinkansenScenery(
    group: THREE.Group,
    startS: number,
    rand: () => number,
    dummy: THREE.Object3D
  ): void {
    const midPt = getTrackPoint(this.route, startS + CHUNK_LENGTH * 0.5);
    const isRiver = isRiverBridgeAt(this.route, startS + 50);

    if (isRiver) {
      const riverWater = new THREE.Mesh(
        new THREE.PlaneGeometry(360, CHUNK_LENGTH + 8),
        this.waterMat
      );
      riverWater.rotation.set(-Math.PI / 2, 0, -midPt.heading);
      riverWater.position.set(midPt.x, 0.12, midPt.z);
      riverWater.receiveShadow = true;
      group.add(riverWater);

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

    const isRural = isRuralSectionAt(this.route, startS + 50);

    if (isRural) {
      const rx = -midPt.dz;
      const rz = midPt.dx;
      const chunkNum = Math.abs(Math.floor(startS / 100));

      // Shimmering Japanese Lakes & Ponds (Seen) on alternating rural chunks!
      if (chunkNum % 3 === 0) {
        const lakeSide = chunkNum % 6 === 0 ? -1 : 1;
        const lakeGeo = new THREE.CircleGeometry(78, 28);
        const lake = new THREE.Mesh(lakeGeo, this.waterMat);
        lake.rotation.x = -Math.PI / 2;
        lake.scale.set(1.35, 0.85, 1);
        lake.position.set(midPt.x + rx * lakeSide * 98, 0.08, midPt.z + rz * lakeSide * 98);
        group.add(lake);
      }

      // Terraced Green Rice Paddies (Reisfelder) with raised earth bunds (Aze)
      const paddyMat = new THREE.MeshStandardMaterial({
        map: this.ricePbr.map,
        color: this.timeOfDay === 'night' ? '#253D2A' : this.timeOfDay === 'sunset' ? '#7E9147' : '#79B34C',
        roughness: 0.42, // Slight water-filled paddy sheen
        metalness: 0.1,
      });
      const bundMat = new THREE.MeshStandardMaterial({ color: '#5A6D43', roughness: 0.92 });

      for (const side of [-1, 1]) {
        // Don't overlap the lake if this side has a lake
        if (chunkNum % 3 === 0 && ((chunkNum % 6 === 0 && side === -1) || (chunkNum % 6 !== 0 && side === 1))) {
          continue;
        }
        const paddy = new THREE.Mesh(new THREE.PlaneGeometry(115, CHUNK_LENGTH * 0.9), paddyMat);
        paddy.rotation.set(-Math.PI / 2, 0, -midPt.heading);
        paddy.position.set(midPt.x + rx * side * 78, 0.05, midPt.z + rz * side * 78);
        paddy.receiveShadow = true;
        group.add(paddy);

        // Raised paddy divider ridge
        const bund = new THREE.Mesh(new THREE.BoxGeometry(115, 0.25, 1.4), bundMat);
        bund.position.set(midPt.x + rx * side * 78, 0.12, midPt.z + rz * side * 78);
        bund.rotation.y = -midPt.heading;
        group.add(bund);
      }

      // Sparse traditional rural Japanese farmhouses
      const farmCount = 6;
      const farms = new THREE.InstancedMesh(this.buildingGeo, this.buildingAltMat, farmCount);
      farms.castShadow = true;
      farms.receiveShadow = true;
      for (let i = 0; i < farmCount; i++) {
        const s = startS + rand() * CHUNK_LENGTH;
        const pt = getTrackPoint(this.route, s);
        const rrx = -pt.dz;
        const rrz = pt.dx;
        const side = i % 2 === 0 ? -1 : 1;
        const lateral = side * (26 + rand() * 140);
        dummy.position.set(pt.x + rrx * lateral, 3.2, pt.z + rrz * lateral);
        dummy.rotation.set(0, -pt.heading, 0);
        dummy.scale.set(8 + rand() * 4, 6.4, 7 + rand() * 4);
        dummy.updateMatrix();
        farms.setMatrixAt(i, dummy.matrix);
      }
      farms.instanceMatrix.needsUpdate = true;
      group.add(farms);

      // Abundant branching leafy forests & sakura clusters along lakeshores & hillsides
      const treeCount = 34;
      const trunks = new THREE.InstancedMesh(this.treeTrunkGeo, this.trunkMat, treeCount);
      const leaves = new THREE.InstancedMesh(
        this.treeLeavesGeo,
        chunkNum % 4 === 1 ? this.sakuraMat : this.greenTreeMat,
        treeCount
      );
      leaves.castShadow = true;
      for (let i = 0; i < treeCount; i++) {
        const s = startS + rand() * CHUNK_LENGTH;
        const pt = getTrackPoint(this.route, s);
        const rrx = -pt.dz;
        const rrz = pt.dx;
        const lateral = (i % 2 === 0 ? -1 : 1) * (14 + rand() * 165);
        const sc = 0.95 + rand() * 0.9;
        dummy.position.set(pt.x + rrx * lateral, 0, pt.z + rrz * lateral);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.set(sc, sc, sc);
        dummy.updateMatrix();
        trunks.setMatrixAt(i, dummy.matrix);
        leaves.setMatrixAt(i, dummy.matrix);
      }
      trunks.instanceMatrix.needsUpdate = true;
      leaves.instanceMatrix.needsUpdate = true;
      group.add(trunks, leaves);
      return;
    }

    // Urban / Station Approach: Dense two-tier Japanese towns & suburbs extending 210m out
    const nearCount = 18;
    const farCount = 18;
    const nearHouses = new THREE.InstancedMesh(this.buildingGeo, this.buildingMat, nearCount);
    const farHouses = new THREE.InstancedMesh(this.buildingGeo, this.buildingAltMat, farCount);
    nearHouses.castShadow = true;
    nearHouses.receiveShadow = true;
    farHouses.receiveShadow = true;

    for (let i = 0; i < nearCount; i++) {
      const s = startS + rand() * CHUNK_LENGTH;
      const pt = getTrackPoint(this.route, s);
      const rightX = -pt.dz;
      const rightZ = pt.dx;
      const isLeft = i % 2 === 0;
      const lateral = isLeft ? -(17 + rand() * 72) : 21 + rand() * 72;
      const w = 7 + rand() * 9;
      const d = 7 + rand() * 9;
      const h = 6 + rand() * 14;

      dummy.position.set(pt.x + rightX * lateral, h / 2, pt.z + rightZ * lateral);
      dummy.rotation.set(0, -pt.heading, 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      nearHouses.setMatrixAt(i, dummy.matrix);
    }

    for (let i = 0; i < farCount; i++) {
      const s = startS + rand() * CHUNK_LENGTH;
      const pt = getTrackPoint(this.route, s);
      const rightX = -pt.dz;
      const rightZ = pt.dx;
      const isLeft = i % 2 === 0;
      const lateral = isLeft ? -(92 + rand() * 125) : 96 + rand() * 125;
      const w = 9 + rand() * 14;
      const d = 9 + rand() * 14;
      const h = 7 + rand() * 20;

      dummy.position.set(pt.x + rightX * lateral, h / 2, pt.z + rightZ * lateral);
      dummy.rotation.set(0, -pt.heading, 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      farHouses.setMatrixAt(i, dummy.matrix);
    }
    nearHouses.instanceMatrix.needsUpdate = true;
    farHouses.instanceMatrix.needsUpdate = true;
    group.add(nearHouses, farHouses);

    const treeCount = 22;
    const trunks = new THREE.InstancedMesh(this.treeTrunkGeo, this.trunkMat, treeCount);
    const leaves = new THREE.InstancedMesh(
      this.treeLeavesGeo,
      Math.abs(Math.floor(startS / 100)) % 4 === 0 ? this.sakuraMat : this.greenTreeMat,
      treeCount
    );
    leaves.castShadow = true;
    for (let i = 0; i < treeCount; i++) {
      const s = startS + rand() * CHUNK_LENGTH;
      const pt = getTrackPoint(this.route, s);
      const rightX = -pt.dz;
      const rightZ = pt.dx;
      const lateral = (i % 2 === 0 ? -1 : 1) * (13 + rand() * 145);
      const sc = 0.9 + rand() * 0.85;

      dummy.position.set(pt.x + rightX * lateral, 0, pt.z + rightZ * lateral);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      leaves.setMatrixAt(i, dummy.matrix);
    }
    trunks.instanceMatrix.needsUpdate = true;
    leaves.instanceMatrix.needsUpdate = true;
    group.add(trunks, leaves);
  }

  /**
   * Builds authentic Japanese stations:
   * - Subway routes get full enclosed underground tiled station halls, wide vaulted ceilings,
   *   colored line bands, central pillars, benches, and sliding glass Platform Screen Doors!
   * - Surface routes get detailed elevated platforms, canopies, station signage, and stop beacons!
   * - In Station Mode, animated 3D Japanese commuters wait, board, and alight!
   */
  private buildStation(group: THREE.Group, station: StationDef, rand: () => number): void {
    const pt = getTrackPoint(this.route, station.distanceM);
    const stationGroup = new THREE.Group();
    stationGroup.position.set(pt.x, pt.y, pt.z);
    stationGroup.rotation.y = -pt.heading;

    const pLen = station.platformLength;
    const isSubway = this.route.environment === 'subway';

    const platMat = new THREE.MeshStandardMaterial({
      map: this.concretePbr.map,
      normalMap: this.concretePbr.normalMap,
      roughnessMap: this.concretePbr.roughnessMap,
      roughness: 0.92,
      color: isSubway ? '#E2E7EE' : '#D4DBE3',
    });
    const yellowMat = new THREE.MeshStandardMaterial({ color: '#F5C400', roughness: 0.55 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: '#2F3845', roughness: 0.58 });
    const lineStripeMat = new THREE.MeshStandardMaterial({ color: this.route.lineColor, roughness: 0.4 });
    const screenGlassMat = new THREE.MeshPhysicalMaterial({
      color: '#C5E4F7',
      transparent: true,
      opacity: 0.42,
      roughness: 0.1,
      metalness: 0.1,
    });
    const doorFrameMat = new THREE.MeshStandardMaterial({ color: '#D0D7E0', metalness: 0.5, roughness: 0.35 });

    const zCenter = pLen * 0.42;
    const actors: StationActors = {
      stationId: station.id,
      passengers: [],
      screenDoors: [],
    };

    // Full enclosed underground Tokyo Metro station cavern!
    if (isSubway) {
      // Wide station hall ceiling spanning both platforms & tracks
      const hallCeiling = new THREE.Mesh(
        new THREE.BoxGeometry(17.2, 0.45, pLen + 14),
        new THREE.MeshStandardMaterial({ color: '#2A313C', roughness: 0.75 })
      );
      hallCeiling.position.set(2.2, 5.25, zCenter);
      stationGroup.add(hallCeiling);

      // Recessed warm/white station ceiling light strips
      for (const lx of [-3.6, 2.2, 7.8]) {
        const strip = new THREE.Mesh(
          new THREE.BoxGeometry(0.45, 0.08, pLen * 0.94),
          this.tunnelLightMat
        );
        strip.position.set(lx, 4.98, zCenter);
        stationGroup.add(strip);
      }

      // Ceramic tiled station backwalls + colored Ginza Line horizontal band
      for (const wx of [-6.3, 10.7]) {
        const backWall = new THREE.Mesh(
          new THREE.BoxGeometry(0.35, 5.4, pLen + 14),
          this.tunnelWallMat
        );
        backWall.position.set(wx, 2.6, zCenter);
        stationGroup.add(backWall);

        const stripe = new THREE.Mesh(
          new THREE.BoxGeometry(0.4, 0.48, pLen + 12),
          lineStripeMat
        );
        stripe.position.set(wx + (wx < 0 ? 0.05 : -0.05), 2.75, zCenter);
        stationGroup.add(stripe);
      }
    }

    const suitColors = ['#1F2937', '#334155', '#1E3A5F', '#4B5563', '#6B2138', '#3F4E4F', '#C7B8A1'];
    const pantsColors = ['#111827', '#1E293B', '#27272A'];

    const buildSide = (side: -1 | 1) => {
      const xBase = side === -1 ? -4.3 : 4.3;

      const deck = new THREE.Mesh(new THREE.BoxGeometry(4.8, 1.15, pLen), platMat);
      deck.position.set(xBase, 0.56, zCenter);
      deck.receiveShadow = true;
      deck.castShadow = !isSubway;
      stationGroup.add(deck);

      const tactile = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.04, pLen), yellowMat);
      tactile.position.set(xBase - side * 2.02, 1.16, zCenter);
      stationGroup.add(tactile);

      // REAL GROUNDED STATION ARCHITECTURE (never floating in mid-air!)
      if (!isSubway) {
        if (pt.y > 1.2) {
          // Full multi-story Japanese station building (駅舎) extending all the way from ground (y=0) to platform!
          const underH = pt.y + 0.1;
          const stationBase = new THREE.Mesh(
            new THREE.BoxGeometry(16.8, underH, pLen * 0.96),
            new THREE.MeshStandardMaterial({ color: '#BFC7D0', roughness: 0.78 })
          );
          stationBase.position.set(2.2, -underH * 0.5, zCenter);
          stationBase.castShadow = true;
          stationBase.receiveShadow = true;
          stationGroup.add(stationBase);

          // Ground-floor illuminated glass station entrance & ticket concourse on both street sides
          const concourseGlassMat = new THREE.MeshStandardMaterial({
            color: '#9CC7E6',
            emissive: '#FFE8B8',
            emissiveIntensity: this.timeOfDay === 'night' ? 1.3 : 0.35,
            roughness: 0.2,
            metalness: 0.35,
          });
          for (const sideDir of [-1, 1]) {
            const glassHall = new THREE.Mesh(
              new THREE.BoxGeometry(0.25, Math.min(3.8, underH * 0.7), pLen * 0.58),
              concourseGlassMat
            );
            glassHall.position.set(2.2 + sideDir * 8.45, -underH + Math.min(2.0, underH * 0.38), zCenter);
            stationGroup.add(glassHall);

            // Colored JR station exterior fascia band
            const fascia = new THREE.Mesh(
              new THREE.BoxGeometry(0.3, 0.55, pLen * 0.96),
              lineStripeMat
            );
            fascia.position.set(2.2 + sideDir * 8.48, -0.35, zCenter);
            stationGroup.add(fascia);
          }
        } else {
          // Ground-level Japanese Station House (e.g. Enoshima Line / Kamakura / ground-level urban station)
          const houseSide = station.platformSide === 'right' ? 1 : -1;
          const houseX = houseSide * 8.8;
          const stationHouse = new THREE.Mesh(
            new THREE.BoxGeometry(5.6, 4.2, Math.min(26, pLen * 0.55)),
            new THREE.MeshStandardMaterial({ color: '#E8E0D2', roughness: 0.82 })
          );
          stationHouse.position.set(houseX, 2.1, zCenter);
          stationHouse.castShadow = true;
          stationHouse.receiveShadow = true;
          stationGroup.add(stationHouse);

          // Traditional pitched Japanese station roof
          const pitchedRoof = new THREE.Mesh(
            new THREE.ConeGeometry(4.6, 2.1, 4),
            new THREE.MeshStandardMaterial({ color: '#2F3B4A', roughness: 0.65 })
          );
          pitchedRoof.rotation.y = Math.PI / 4;
          pitchedRoof.scale.set(1.0, 1.0, Math.min(3.2, pLen / 18));
          pitchedRoof.position.set(houseX, 5.15, zCenter);
          pitchedRoof.castShadow = true;
          stationGroup.add(pitchedRoof);
        }

        // Full station roof overhang & steel support columns along the platform
        const canopy = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.28, pLen * 0.94), canopyMat);
        canopy.position.set(xBase, 4.45, zCenter);
        canopy.castShadow = true;
        stationGroup.add(canopy);

        // Exterior platform backscreen wall (glass + steel) so it feels like a real Japanese station
        const backScreen = new THREE.Mesh(
          new THREE.BoxGeometry(0.18, 3.2, pLen * 0.94),
          screenGlassMat
        );
        backScreen.position.set(xBase + side * 2.35, 2.75, zCenter);
        stationGroup.add(backScreen);

        for (let z = 6; z < pLen * 0.86; z += 16) {
          const col = new THREE.Mesh(new THREE.BoxGeometry(0.32, 3.4, 0.32), doorFrameMat);
          col.position.set(xBase + side * 1.4, 2.8, z);
          col.castShadow = true;
          stationGroup.add(col);

          const bench = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.48, 2.6), canopyMat);
          bench.position.set(xBase + side * 1.6, 1.38, z + 5);
          stationGroup.add(bench);
        }

        const lightStrip = new THREE.Mesh(
          new THREE.BoxGeometry(0.35, 0.08, pLen * 0.88),
          this.tunnelLightMat
        );
        lightStrip.position.set(xBase, 4.28, zCenter);
        stationGroup.add(lightStrip);
      } else {
        // Subway station structural steel columns & waiting benches
        for (let z = 6; z < pLen * 0.85; z += 18) {
          const col = new THREE.Mesh(new THREE.BoxGeometry(0.42, 4.1, 0.42), doorFrameMat);
          col.position.set(xBase + side * 0.6, 3.15, z);
          stationGroup.add(col);

          const bench = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.48, 2.8), canopyMat);
          bench.position.set(xBase + side * 1.4, 1.38, z + 5);
          stationGroup.add(bench);
        }

        // Authentic Tokyo Metro glass Platform Screen Doors (ホームドア) along platform edge!
        const edgeX = xBase - side * 2.28;
        for (let z = 4; z < pLen * 0.82; z += 7.5) {
          // Fixed glass screen wall
          const fixedWall = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.35, 4.2), screenGlassMat);
          fixedWall.position.set(edgeX, 1.82, z);
          stationGroup.add(fixedWall);

          const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 7.5), lineStripeMat);
          topRail.position.set(edgeX, 2.52, z + 1.6);
          stationGroup.add(topRail);

          // Sliding glass door leaf pair
          for (const dir of [-1, 1]) {
            const doorLeaf = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.3, 1.4), doorFrameMat);
            const closedZ = z + 3.05 + dir * 0.72;
            doorLeaf.position.set(edgeX, 1.8, closedZ);
            stationGroup.add(doorLeaf);
            actors.screenDoors.push({ mesh: doorLeaf, closedZ, openDir: dir });
          }
        }
      }

      // Station Name Signage facing the player
      const signTex = createStationSignTexture(station, this.route.lineColor);
      const signMat = new THREE.MeshBasicMaterial({ map: signTex });
      for (const zOff of [10, 45]) {
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.06), signMat);
        sign.position.set(xBase - side * 0.4, 3.45, zOff);
        stationGroup.add(sign);
      }

      // Spawn animated Japanese commuters on platforms in Station Mode!
      if (this.driveMode === 'station') {
        const commuterCount = 10;
        for (let c = 0; c < commuterCount; c++) {
          const coat = suitColors[Math.floor(rand() * suitColors.length)];
          const pants = pantsColors[Math.floor(rand() * pantsColors.length)];
          const person = buildCommuterMesh(coat, pants);

          const role: 'boarding' | 'alighting' | 'waiting' =
            c < 4 ? 'boarding' : c < 7 ? 'alighting' : 'waiting';
          const zPos = 5 + (c / commuterCount) * Math.min(72, pLen * 0.72) + (rand() - 0.5) * 3;
          const baseX = xBase - side * (0.4 + rand() * 1.15);

          person.position.set(baseX, 1.15, zPos);
          // Face toward the track
          person.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;
          if (role === 'alighting') person.visible = false;
          stationGroup.add(person);

          actors.passengers.push({
            mesh: person,
            side,
            role,
            baseX,
            baseZ: zPos,
            phaseOffset: rand() * Math.PI * 2,
          });
        }
      }
    };

    if (station.platformSide === 'left' || station.platformSide === 'both') {
      buildSide(-1);
    }
    if (station.platformSide === 'right' || station.platformSide === 'both') {
      buildSide(1);
    }

    this.stationActors.set(station.id, actors);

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

    const pLight = new THREE.PointLight('#FFF3DC', isSubway ? 32 : 18, 55);
    pLight.position.set(0, 4.2, 14);
    stationGroup.add(pLight);

    group.add(stationGroup);
  }

  public dispose(): void {
    for (const group of this.chunks.values()) {
      this.scene.remove(group);
    }
    this.chunks.clear();
    this.stationActors.clear();
    if (this.planarReflector) {
      this.scene.remove(this.planarReflector);
      this.planarReflector.dispose();
    }
    this.treeTrunkGeo.dispose();
    this.treeLeavesGeo.dispose();
    this.asphaltPbr.dispose();
    this.concretePbr.dispose();
    this.grassPbr.dispose();
    this.ricePbr.dispose();
    this.tilePbr.dispose();
    this.windowTex.dispose();
    this.stopLineTex.dispose();
  }
}
