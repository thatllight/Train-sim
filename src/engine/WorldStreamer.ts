import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { getTrackPoint, isRiverBridgeAt, isRuralSectionAt } from '../sim/trackMath';
import type { DriveMode, RouteDef, StationDef, StationPhase, TimeOfDay } from '../types/sim';
import { createLeafyTreeGeometries, createShrubGeometry } from './ProceduralFoliage';
import {
  createBridgeTrussBayGeometry,
  createCatenaryGantryGeometry,
  createJapaneseHouseGeometry,
  createJapaneseTowerGeometry,
  createMountainGeometry,
  createRailProfileGeometry,
  createStreetLampGeometry,
  createToriiGateGeometry,
  createTraditionalMinkaGeometry,
  createViaductPierGeometry,
} from './ProceduralModels';
import {
  createAsphaltPbr,
  createBallastPbr,
  createBuildingFacadePbr,
  createSubwayTilePbr,
  createTerrainNoisePbr,
  type BuildingFacadePbrSet,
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

  // Shared procedural geometries for high-FPS GPU InstancedMesh rendering
  private sleeperGeo = new THREE.BoxGeometry(2.45, 0.14, 0.24);
  private railSegGeo = createRailProfileGeometry(5.25);
  private gantryGeo = createCatenaryGantryGeometry();
  private viaductPierGeo = createViaductPierGeometry();
  private bridgeTrussGeo = createBridgeTrussBayGeometry(25);
  private streetLampGeo = createStreetLampGeometry();
  private lampBulbGeo = new THREE.BoxGeometry(0.36, 0.08, 0.18);
  private neonSignGeo = new THREE.BoxGeometry(1, 1, 2.2);
  private soundBarrierGeo = new THREE.BoxGeometry(0.22, 1.45, 5.15);
  private deckGeo = new THREE.BoxGeometry(10.8, 0.75, 5.45, 8, 1, 4);
  private treeTrunkGeo: THREE.BufferGeometry;
  private treeLeavesGeo: THREE.BufferGeometry;
  private shrubGeo: THREE.BufferGeometry;
  private towerGeo = createJapaneseTowerGeometry();
  private houseGeo = createJapaneseHouseGeometry();
  private minkaGeo = createTraditionalMinkaGeometry();
  private toriiGeo = createToriiGateGeometry();
  private mountainGeo = createMountainGeometry();
  // 4.8m overlapping tunnel segments every 4m -> airtight smooth curved tunnels!
  private tilePanelGeo = new THREE.BoxGeometry(0.32, 4.9, 4.85);
  private tunnelCeilingGeo = new THREE.BoxGeometry(12.2, 0.45, 4.85);
  private tunnelRibGeo = new THREE.BoxGeometry(12.0, 0.28, 0.35);
  private tunnelLightGeo = new THREE.BoxGeometry(0.42, 0.12, 2.4);

  private asphaltPbr: PbrTextureSet;
  private ballastPbr: PbrTextureSet;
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
  private minkaMat: THREE.MeshStandardMaterial;
  private toriiMat: THREE.MeshStandardMaterial;
  private mountainMat: THREE.MeshStandardMaterial;
  private sakuraMat: THREE.MeshStandardMaterial;
  private greenTreeMat: THREE.MeshStandardMaterial;
  private trunkMat: THREE.MeshStandardMaterial;
  private tunnelWallMat: THREE.MeshStandardMaterial;
  private tunnelLightMat: THREE.MeshBasicMaterial;
  private lampBulbMat: THREE.MeshBasicMaterial;
  private neonMats: THREE.MeshBasicMaterial[];
  private stopLineTex: THREE.CanvasTexture;
  private facadePbr: BuildingFacadePbrSet;
  private waterMat: THREE.MeshPhysicalMaterial;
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

    // Build realistic branching trees & embankment shrubs!
    const leafy = createLeafyTreeGeometries();
    this.treeTrunkGeo = leafy.trunkGeo;
    this.treeLeavesGeo = leafy.leavesGeo;
    this.shrubGeo = createShrubGeometry();

    this.facadePbr = createBuildingFacadePbr(timeOfDay);
    this.stopLineTex = createStopLineTexture();

    const wetness = timeOfDay === 'night' ? 0.65 : timeOfDay === 'sunset' ? 0.5 : 0.35;
    this.asphaltPbr = createAsphaltPbr(
      timeOfDay === 'night' ? '#252B36' : '#4A5059',
      wetness,
      4,
      4
    );
    this.ballastPbr = createBallastPbr(3, 4);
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
      aoMap: this.concretePbr.aoMap,
      aoMapIntensity: 0.6,
      roughness: 0.88,
    });
    this.railMat = new THREE.MeshStandardMaterial({
      color: '#B6C0CC',
      metalness: 0.92,
      roughness: 0.22,
      envMapIntensity: 1.4,
    });
    this.concreteMat = new THREE.MeshStandardMaterial({
      map: this.concretePbr.map,
      normalMap: this.concretePbr.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: this.concretePbr.roughnessMap,
      aoMap: this.concretePbr.aoMap,
      aoMapIntensity: 0.65,
      displacementMap: this.concretePbr.displacementMap,
      displacementScale: 0.03,
      displacementBias: -0.015,
      roughness: 1.0,
    });
    this.ballastMat = new THREE.MeshStandardMaterial({
      map: this.ballastPbr.map,
      normalMap: this.ballastPbr.normalMap,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughnessMap: this.ballastPbr.roughnessMap,
      aoMap: this.ballastPbr.aoMap,
      aoMapIntensity: 0.8,
      displacementMap: this.ballastPbr.displacementMap,
      displacementScale: 0.055,
      displacementBias: -0.03,
      roughness: 1.0,
    });
    this.lampBulbMat = new THREE.MeshBasicMaterial({
      color:
        timeOfDay === 'night'
          ? new THREE.Color(2.6, 2.1, 1.25)
          : timeOfDay === 'sunset'
            ? new THREE.Color(2.1, 1.6, 0.9)
            : new THREE.Color('#D5DCE4'),
      toneMapped: timeOfDay === 'day',
    });
    this.mastMat = new THREE.MeshStandardMaterial({
      color: '#737D89',
      metalness: 0.68,
      roughness: 0.36,
      envMapIntensity: 1.25,
    });
    this.buildingMat = new THREE.MeshStandardMaterial({
      map: this.facadePbr.map,
      normalMap: this.facadePbr.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: this.facadePbr.roughnessMap,
      metalnessMap: this.facadePbr.metalnessMap,
      aoMap: this.facadePbr.aoMap,
      aoMapIntensity: 0.65,
      emissive: timeOfDay === 'night' ? '#FFE4A8' : timeOfDay === 'sunset' ? '#FFCC8A' : '#000000',
      emissiveMap: this.facadePbr.emissiveMap,
      emissiveIntensity: timeOfDay === 'night' ? 1.55 : timeOfDay === 'sunset' ? 0.55 : 0,
      roughness: 1.0,
      metalness: 1.0,
      envMapIntensity: 1.35,
    });
    this.buildingAltMat = new THREE.MeshStandardMaterial({
      map: this.facadePbr.map,
      normalMap: this.facadePbr.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: this.facadePbr.roughnessMap,
      metalnessMap: this.facadePbr.metalnessMap,
      aoMap: this.facadePbr.aoMap,
      aoMapIntensity: 0.55,
      color: timeOfDay === 'night' ? '#A4B4CC' : '#E8E3DC',
      emissive: timeOfDay === 'night' ? '#B9E2FF' : timeOfDay === 'sunset' ? '#FFD5A0' : '#000000',
      emissiveMap: this.facadePbr.emissiveMap,
      emissiveIntensity: timeOfDay === 'night' ? 1.35 : timeOfDay === 'sunset' ? 0.4 : 0,
      roughness: 1.0,
      metalness: 0.9,
      envMapIntensity: 1.25,
    });
    this.sakuraMat = new THREE.MeshStandardMaterial({
      color: timeOfDay === 'night' ? '#B27C8E' : '#F6B8CE',
      roughness: 0.76,
      side: THREE.DoubleSide,
    });
    this.greenTreeMat = new THREE.MeshStandardMaterial({
      color: timeOfDay === 'night' ? '#1E3C28' : '#3C7E46',
      roughness: 0.8,
      side: THREE.DoubleSide,
    });
    this.trunkMat = new THREE.MeshStandardMaterial({
      color: '#4E392C',
      normalMap: this.concretePbr.normalMap,
      roughness: 0.94,
    });
    this.tunnelWallMat = new THREE.MeshStandardMaterial({
      map: this.tilePbr.map,
      normalMap: this.tilePbr.normalMap,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughnessMap: this.tilePbr.roughnessMap,
      aoMap: this.tilePbr.aoMap,
      aoMapIntensity: 0.75,
      roughness: 1.0,
      metalness: 0.14,
      envMapIntensity: 1.15,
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
    this.waterMat = new THREE.MeshPhysicalMaterial({
      color: timeOfDay === 'night' ? '#0C1F38' : timeOfDay === 'sunset' ? '#8C5E4E' : '#1E649B',
      normalMap: this.grassPbr.normalMap,
      normalScale: new THREE.Vector2(0.24, 0.24),
      roughness: 0.06,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      ior: 1.333,
      reflectivity: 0.96,
      envMapIntensity: 1.65,
    });
    this.trussMat = new THREE.MeshStandardMaterial({
      color: '#C23B2B',
      roughness: 0.36,
      metalness: 0.62,
      envMapIntensity: 1.25,
    });
    this.minkaMat = new THREE.MeshStandardMaterial({
      map: this.facadePbr.map,
      normalMap: this.facadePbr.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      aoMap: this.facadePbr.aoMap,
      aoMapIntensity: 0.55,
      color: timeOfDay === 'night' ? '#8C7A68' : timeOfDay === 'sunset' ? '#D6C2A8' : '#E8DFD1',
      emissive: timeOfDay === 'night' ? '#FFCA78' : timeOfDay === 'sunset' ? '#FFB964' : '#000000',
      emissiveMap: this.facadePbr.emissiveMap,
      emissiveIntensity: timeOfDay === 'night' ? 1.4 : timeOfDay === 'sunset' ? 0.55 : 0,
      roughness: 0.86,
      metalness: 0.05,
    });
    this.toriiMat = new THREE.MeshStandardMaterial({
      color: timeOfDay === 'night' ? '#A8261B' : '#D9381E',
      roughness: 0.42,
      metalness: 0.08,
    });
    this.mountainMat = new THREE.MeshStandardMaterial({
      map: this.grassPbr.map,
      normalMap: this.grassPbr.normalMap,
      normalScale: new THREE.Vector2(1.15, 1.15),
      aoMap: this.grassPbr.aoMap,
      aoMapIntensity: 0.6,
      color: timeOfDay === 'night' ? '#172924' : timeOfDay === 'sunset' ? '#495E46' : '#3E6B47',
      roughness: 0.92,
      metalness: 0.02,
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

    // 2) Instanced Vignoles I-Profile Rails & Displaced Trackbed Deck
    const segCount = 20;
    const segLen = CHUNK_LENGTH / segCount;
    const rails = new THREE.InstancedMesh(this.railSegGeo, this.railMat, segCount * 4);
    rails.castShadow = true;
    rails.receiveShadow = true;
    const deckMesh = new THREE.InstancedMesh(
      this.deckGeo,
      this.route.environment === 'shinkansen' ? this.concreteMat : this.ballastMat,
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
    const gantries = new THREE.InstancedMesh(this.gantryGeo, this.mastMat, mastCount);
    gantries.castShadow = true;
    gantries.receiveShadow = true;

    const pillarTransforms: Array<{ x: number; y: number; z: number; h: number; heading: number }> = [];

    for (let i = 0; i < mastCount; i++) {
      const s = startS + (i + 0.5) * (CHUNK_LENGTH / mastCount);
      const pt = getTrackPoint(this.route, s);
      const rightX = -pt.dz;
      const rightZ = pt.dx;

      dummy.position.set(pt.x, pt.y, pt.z);
      dummy.rotation.set(0, -pt.heading, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      gantries.setMatrixAt(i, dummy.matrix);

      // Only place chamfered concrete viaduct T-piers when elevated above ground level!
      if (pt.y > 1.6) {
        for (const sideOffset of [-2.8, 7.2]) {
          pillarTransforms.push({
            x: pt.x + rightX * sideOffset * 0.72,
            y: (pt.y - 0.5) * 0.5,
            z: pt.z + rightZ * sideOffset * 0.72,
            h: Math.max(0.5, pt.y - 0.4),
            heading: pt.heading,
          });
        }
      }
    }

    gantries.instanceMatrix.needsUpdate = true;
    group.add(gantries);

    if (pillarTransforms.length > 0) {
      const pillars = new THREE.InstancedMesh(
        this.viaductPierGeo,
        this.concreteMat,
        pillarTransforms.length
      );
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

      // Instanced Shinkansen / elevated concrete acoustic sound barriers along viaduct edges
      if (this.route.environment === 'shinkansen') {
        const barrierSegs = 20;
        const step = CHUNK_LENGTH / barrierSegs;
        const validBarriers: Array<{ x: number; y: number; z: number; heading: number }> = [];
        for (let i = 0; i < barrierSegs; i++) {
          const s = startS + (i + 0.5) * step;
          if (this.isInsideAnyStation(s)) continue;
          const pt = getTrackPoint(this.route, s);
          if (pt.y <= 1.6) continue;
          const rx = -pt.dz;
          const rz = pt.dx;
          for (const edge of [-3.1, 7.5]) {
            validBarriers.push({
              x: pt.x + rx * edge,
              y: pt.y + 0.65,
              z: pt.z + rz * edge,
              heading: pt.heading,
            });
          }
        }
        if (validBarriers.length > 0) {
          const barriers = new THREE.InstancedMesh(
            this.soundBarrierGeo,
            this.concreteMat,
            validBarriers.length
          );
          barriers.castShadow = true;
          barriers.receiveShadow = true;
          for (let i = 0; i < validBarriers.length; i++) {
            const b = validBarriers[i];
            dummy.position.set(b.x, b.y, b.z);
            dummy.rotation.set(0, -b.heading, 0);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            barriers.setMatrixAt(i, dummy.matrix);
          }
          barriers.instanceMatrix.needsUpdate = true;
          group.add(barriers);
        }
      }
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

    // Japanese coastal residential houses & cafés on the inland (right) side (GPU instanced + instanceColor)
    const houseCount = 20;
    const houses = new THREE.InstancedMesh(this.houseGeo, this.buildingAltMat, houseCount);
    houses.castShadow = true;
    houses.receiveShadow = true;
    const instCol = new THREE.Color();
    for (let i = 0; i < houseCount; i++) {
      const s = startS + rand() * CHUNK_LENGTH;
      const pt = getTrackPoint(this.route, s);
      const rx = -pt.dz;
      const rz = pt.dx;
      const lateral = 13 + rand() * 95;
      const w = 6 + rand() * 7;
      const d = 6 + rand() * 7;
      const h = 5 + rand() * 8;

      dummy.position.set(pt.x + rx * lateral, h / 2, pt.z + rz * lateral);
      dummy.rotation.set(0, -pt.heading, 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      houses.setMatrixAt(i, dummy.matrix);
      instCol.setHSL(0.08 + rand() * 0.06, 0.14 + rand() * 0.12, 0.78 + rand() * 0.18);
      houses.setColorAt(i, instCol);
    }
    houses.instanceMatrix.needsUpdate = true;
    if (houses.instanceColor) houses.instanceColor.needsUpdate = true;
    group.add(houses);

    // Branching leafy coastal pines & sakura trees + embankment shrubs (GPU instanced + instanceColor)
    const treeCount = 16;
    const isCoastalSakura = Math.abs(Math.floor(startS / 100)) % 3 === 0;
    const trunks = new THREE.InstancedMesh(this.treeTrunkGeo, this.trunkMat, treeCount);
    const leaves = new THREE.InstancedMesh(
      this.treeLeavesGeo,
      isCoastalSakura ? this.sakuraMat : this.greenTreeMat,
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
      instCol.setRGB(0.86 + rand() * 0.24, 0.86 + rand() * 0.22, 0.86 + rand() * 0.2);
      leaves.setColorAt(i, instCol);
    }
    trunks.instanceMatrix.needsUpdate = true;
    leaves.instanceMatrix.needsUpdate = true;
    if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
    group.add(trunks, leaves);

    const shrubCount = 24;
    const shrubs = new THREE.InstancedMesh(this.shrubGeo, this.greenTreeMat, shrubCount);
    shrubs.receiveShadow = true;
    for (let i = 0; i < shrubCount; i++) {
      const s = startS + rand() * CHUNK_LENGTH;
      const pt = getTrackPoint(this.route, s);
      const rx = -pt.dz;
      const rz = pt.dx;
      const lateral = i % 3 === 0 ? -(7.2 + rand() * 3.5) : 9.5 + rand() * 28;
      const sc = 0.75 + rand() * 0.7;
      dummy.position.set(pt.x + rx * lateral, 0, pt.z + rz * lateral);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(sc, sc * (0.8 + rand() * 0.35), sc);
      dummy.updateMatrix();
      shrubs.setMatrixAt(i, dummy.matrix);
      instCol.setRGB(0.78 + rand() * 0.3, 0.84 + rand() * 0.24, 0.76 + rand() * 0.2);
      shrubs.setColorAt(i, instCol);
    }
    shrubs.instanceMatrix.needsUpdate = true;
    if (shrubs.instanceColor) shrubs.instanceColor.needsUpdate = true;
    group.add(shrubs);

    // Instanced seaside promenade streetlamps
    const lampCount = 5;
    const lamps = new THREE.InstancedMesh(this.streetLampGeo, this.mastMat, lampCount);
    const bulbs = new THREE.InstancedMesh(this.lampBulbGeo, this.lampBulbMat, lampCount);
    lamps.castShadow = true;
    for (let i = 0; i < lampCount; i++) {
      const s = startS + (i + 0.5) * (CHUNK_LENGTH / lampCount);
      const pt = getTrackPoint(this.route, s);
      const rx = -pt.dz;
      const rz = pt.dx;
      dummy.position.set(pt.x - rx * 7.2, pt.y, pt.z - rz * 7.2);
      dummy.rotation.set(0, -pt.heading, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      lamps.setMatrixAt(i, dummy.matrix);

      dummy.position.set(pt.x - rx * 5.98, pt.y + 5.96, pt.z - rz * 5.98);
      dummy.updateMatrix();
      bulbs.setMatrixAt(i, dummy.matrix);
    }
    lamps.instanceMatrix.needsUpdate = true;
    bulbs.instanceMatrix.needsUpdate = true;
    group.add(lamps, bulbs);

    // Forested Kamakura / Shonan coastal hills along the inland (right) side
    const hillCount = 3;
    const hills = new THREE.InstancedMesh(this.mountainGeo, this.mountainMat, hillCount);
    for (let i = 0; i < hillCount; i++) {
      const s = startS + (i + 0.5) * (CHUNK_LENGTH / hillCount);
      const pt = getTrackPoint(this.route, s);
      const rx = -pt.dz;
      const rz = pt.dx;
      const lat = 175 + rand() * 115;
      const rad = 90 + rand() * 65;
      const h = 38 + rand() * 48;
      dummy.position.set(pt.x + rx * lat, -2, pt.z + rz * lat);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(rad, h, rad);
      dummy.updateMatrix();
      hills.setMatrixAt(i, dummy.matrix);
      instCol.setHSL(0.35 + rand() * 0.06, 0.25, 0.75 + rand() * 0.2);
      hills.setColorAt(i, instCol);
    }
    hills.instanceMatrix.needsUpdate = true;
    if (hills.instanceColor) hills.instanceColor.needsUpdate = true;
    group.add(hills);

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
   * Dense multi-ring Japanese cityscapes (54 procedural towers per 100m chunk extending 230m out)
   * with GPU InstancedMesh, per-instance architectural color tints, instanced neon signs,
   * streetlamps, and branching leafy Sakura trees!
   */
  private buildDenseUrbanScenery(
    group: THREE.Group,
    startS: number,
    rand: () => number,
    dummy: THREE.Object3D
  ): void {
    // Ring 1 (Close urban street towers) + Ring 2 (Deep city skyline blocks)
    const countA = 28;
    const countB = 26;
    const buildingsA = new THREE.InstancedMesh(this.towerGeo, this.buildingMat, countA);
    const buildingsB = new THREE.InstancedMesh(this.towerGeo, this.buildingAltMat, countB);
    buildingsA.castShadow = true;
    buildingsA.receiveShadow = true;
    buildingsB.receiveShadow = true;

    const instCol = new THREE.Color();
    const neonBuckets: Array<Array<{ x: number; y: number; z: number; w: number; h: number; heading: number }>> =
      this.neonMats.map(() => []);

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
      instCol.setHSL(0.56 + (rand() - 0.5) * 0.12, 0.08 + rand() * 0.1, 0.8 + rand() * 0.2);
      buildingsA.setColorAt(i, instCol);

      if (Math.abs(lateral) < 34 && rand() > 0.35) {
        const matIdx = Math.floor(rand() * this.neonMats.length);
        neonBuckets[matIdx].push({
          x: pt.x + rightX * (isLeft ? lateral + bw * 0.52 : lateral - bw * 0.52),
          y: 9 + rand() * Math.min(24, bh - 8),
          z: bz,
          w: 0.4,
          h: 3.5 + rand() * 5.5,
          heading: pt.heading,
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
      instCol.setHSL(0.08 + rand() * 0.5, 0.06 + rand() * 0.08, 0.78 + rand() * 0.2);
      buildingsB.setColorAt(i, instCol);
    }

    buildingsA.instanceMatrix.needsUpdate = true;
    buildingsB.instanceMatrix.needsUpdate = true;
    if (buildingsA.instanceColor) buildingsA.instanceColor.needsUpdate = true;
    if (buildingsB.instanceColor) buildingsB.instanceColor.needsUpdate = true;
    group.add(buildingsA, buildingsB);

    // GPU-instanced Neon Signs (1 draw call per neon color instead of per-sign meshes!)
    for (let m = 0; m < neonBuckets.length; m++) {
      const bucket = neonBuckets[m];
      if (bucket.length === 0) continue;
      const neonInst = new THREE.InstancedMesh(this.neonSignGeo, this.neonMats[m], bucket.length);
      for (let i = 0; i < bucket.length; i++) {
        const nb = bucket[i];
        dummy.position.set(nb.x, nb.y, nb.z);
        dummy.rotation.set(0, -nb.heading, 0);
        dummy.scale.set(nb.w, nb.h, 1);
        dummy.updateMatrix();
        neonInst.setMatrixAt(i, dummy.matrix);
      }
      neonInst.instanceMatrix.needsUpdate = true;
      group.add(neonInst);
    }

    // Instanced trackside urban streetlamps
    const lampCount = 6;
    const lamps = new THREE.InstancedMesh(this.streetLampGeo, this.mastMat, lampCount);
    const bulbs = new THREE.InstancedMesh(this.lampBulbGeo, this.lampBulbMat, lampCount);
    lamps.castShadow = true;
    for (let i = 0; i < lampCount; i++) {
      const s = startS + (i + 0.5) * (CHUNK_LENGTH / lampCount);
      const pt = getTrackPoint(this.route, s);
      const rx = -pt.dz;
      const rz = pt.dx;
      const side = i % 2 === 0 ? -1 : 1;
      const lat = side === -1 ? -8.4 : 12.8;
      dummy.position.set(pt.x + rx * lat, 0, pt.z + rz * lat);
      dummy.rotation.set(0, -pt.heading + (side === 1 ? Math.PI : 0), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      lamps.setMatrixAt(i, dummy.matrix);

      const bulbLat = lat - side * 1.22;
      dummy.position.set(pt.x + rx * bulbLat, 5.96, pt.z + rz * bulbLat);
      dummy.updateMatrix();
      bulbs.setMatrixAt(i, dummy.matrix);
    }
    lamps.instanceMatrix.needsUpdate = true;
    bulbs.instanceMatrix.needsUpdate = true;
    group.add(lamps, bulbs);

    // Real branching leafy Sakura trees along Tokyo embankments (GPU instanced + color tint)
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
      instCol.setRGB(0.9 + rand() * 0.14, 0.82 + rand() * 0.18, 0.86 + rand() * 0.16);
      leaves.setColorAt(i, instCol);
    }
    trunks.instanceMatrix.needsUpdate = true;
    leaves.instanceMatrix.needsUpdate = true;
    if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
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
   * with GPU-instanced Warren river trusses, procedural houses/towers, shrubs & branching trees!
   */
  private buildShinkansenScenery(
    group: THREE.Group,
    startS: number,
    rand: () => number,
    dummy: THREE.Object3D
  ): void {
    const midPt = getTrackPoint(this.route, startS + CHUNK_LENGTH * 0.5);
    const isRiver = isRiverBridgeAt(this.route, startS + 50);
    const instCol = new THREE.Color();

    if (isRiver) {
      const riverWater = new THREE.Mesh(
        new THREE.PlaneGeometry(360, CHUNK_LENGTH + 8),
        this.waterMat
      );
      riverWater.rotation.set(-Math.PI / 2, 0, -midPt.heading);
      riverWater.position.set(midPt.x, 0.12, midPt.z);
      riverWater.receiveShadow = true;
      group.add(riverWater);

      // Single GPU InstancedMesh for all 4 procedural Warren steel bridge truss bays!
      const trussCount = 4;
      const trusses = new THREE.InstancedMesh(this.bridgeTrussGeo, this.trussMat, trussCount);
      trusses.castShadow = true;
      trusses.receiveShadow = true;
      for (let i = 0; i < trussCount; i++) {
        const s = startS + (i + 0.5) * (CHUNK_LENGTH / trussCount);
        const pt = getTrackPoint(this.route, s);
        const rightX = -pt.dz;
        const rightZ = pt.dx;

        dummy.position.set(pt.x + rightX * 2.2, pt.y, pt.z + rightZ * 2.2);
        dummy.rotation.set(0, -pt.heading, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        trusses.setMatrixAt(i, dummy.matrix);
      }
      trusses.instanceMatrix.needsUpdate = true;
      group.add(trusses);
      return;
    }

    const isRural = isRuralSectionAt(this.route, startS + 50);

    if (isRural) {
      const rx = -midPt.dz;
      const rz = midPt.dx;
      const chunkNum = Math.abs(Math.floor(startS / 100));

      // Assign distinct non-overlapping land-use zones for left (-1) and right (+1) near-fields:
      // 'paddy' (24..104m), 'lake' (36..152m), or 'village' (traditional Japanese Inaka hamlet)
      type RuralZone = 'paddy' | 'lake' | 'village';
      const mod = chunkNum % 4;
      const leftZone: RuralZone =
        mod === 0 ? 'lake' : mod === 1 ? 'paddy' : mod === 2 ? 'village' : 'paddy';
      const rightZone: RuralZone =
        mod === 0 ? 'village' : mod === 1 ? 'paddy' : mod === 2 ? 'paddy' : 'village';
      const zoneFor = (side: -1 | 1): RuralZone => (side === -1 ? leftZone : rightZone);

      const paddyMat = new THREE.MeshStandardMaterial({
        map: this.ricePbr.map,
        normalMap: this.ricePbr.normalMap,
        aoMap: this.ricePbr.aoMap,
        aoMapIntensity: 0.5,
        color: this.timeOfDay === 'night' ? '#253D2A' : this.timeOfDay === 'sunset' ? '#7E9147' : '#79B34C',
        roughness: 0.34, // Water-filled rice paddy sheen
        metalness: 0.14,
      });
      const bundMat = new THREE.MeshStandardMaterial({ color: '#5A6D43', roughness: 0.92 });

      const minkaPlacements: Array<{ x: number; z: number; heading: number; w: number; h: number; d: number }> = [];
      const treePlacements: Array<{ x: number; z: number; sc: number; rotY: number }> = [];
      const shrubPlacements: Array<{ x: number; z: number; sc: number; rotY: number }> = [];
      const toriiPlacements: Array<{ x: number; z: number; heading: number }> = [];

      for (const side of [-1, 1] as const) {
        const zone = zoneFor(side);

        if (zone === 'lake') {
          const lakeGeo = new THREE.CircleGeometry(62, 28);
          const lake = new THREE.Mesh(lakeGeo, this.waterMat);
          lake.rotation.x = -Math.PI / 2;
          lake.scale.set(1.2, 0.85, 1);
          lake.position.set(midPt.x + rx * side * 96, 0.07, midPt.z + rz * side * 96);
          group.add(lake);

          // Trees strictly behind the lakeshore (lateral > 160m)
          for (let i = 0; i < 6; i++) {
            const s = startS + rand() * CHUNK_LENGTH;
            const pt = getTrackPoint(this.route, s);
            const rrx = -pt.dz;
            const rrz = pt.dx;
            const lat = side * (162 + rand() * 34);
            treePlacements.push({
              x: pt.x + rrx * lat,
              z: pt.z + rrz * lat,
              sc: 1.0 + rand() * 0.8,
              rotY: rand() * Math.PI * 2,
            });
          }
        } else if (zone === 'paddy') {
          // Pure terraced green rice paddies spanning lateral 24..104m (width 80m, center 64m)
          // ZERO houses, ZERO trees, ZERO shrubs spawn inside this paddy zone!
          const paddy = new THREE.Mesh(new THREE.PlaneGeometry(80, CHUNK_LENGTH * 0.92), paddyMat);
          paddy.rotation.set(-Math.PI / 2, 0, -midPt.heading);
          paddy.position.set(midPt.x + rx * side * 64, 0.05, midPt.z + rz * side * 64);
          paddy.receiveShadow = true;
          group.add(paddy);

          // Raised earth divider ridges (Aze)
          for (const zOff of [-CHUNK_LENGTH * 0.23, CHUNK_LENGTH * 0.23]) {
            const bPt = getTrackPoint(this.route, startS + CHUNK_LENGTH * 0.5 + zOff);
            const brx = -bPt.dz;
            const brz = bPt.dx;
            const bund = new THREE.Mesh(new THREE.BoxGeometry(80, 0.22, 1.2), bundMat);
            bund.position.set(bPt.x + brx * side * 64, 0.11, bPt.z + brz * side * 64);
            bund.rotation.y = -bPt.heading;
            group.add(bund);
          }

          // Low shrubs strictly along the railway embankment (11..18m, well clear of paddy at 24m)
          for (let i = 0; i < 6; i++) {
            const s = startS + rand() * CHUNK_LENGTH;
            const pt = getTrackPoint(this.route, s);
            const rrx = -pt.dz;
            const rrz = pt.dx;
            const lat = side * (11.5 + rand() * 6.0);
            shrubPlacements.push({
              x: pt.x + rrx * lat,
              z: pt.z + rrz * lat,
              sc: 0.7 + rand() * 0.55,
              rotY: rand() * Math.PI * 2,
            });
          }

          // Forested hillside tree line strictly BEHIND the rice paddies (116..185m)
          for (let i = 0; i < 12; i++) {
            const s = startS + rand() * CHUNK_LENGTH;
            const pt = getTrackPoint(this.route, s);
            const rrx = -pt.dz;
            const rrz = pt.dx;
            const lat = side * (116 + rand() * 68);
            treePlacements.push({
              x: pt.x + rrx * lat,
              z: pt.z + rrz * lat,
              sc: 1.0 + rand() * 0.9,
              rotY: rand() * Math.PI * 2,
            });
          }

          // Occasional solitary hillside farmhouse well behind the paddies (122..155m)
          if (rand() > 0.35) {
            const s = startS + 25 + rand() * 50;
            const pt = getTrackPoint(this.route, s);
            const rrx = -pt.dz;
            const rrz = pt.dx;
            const lat = side * (122 + rand() * 32);
            minkaPlacements.push({
              x: pt.x + rrx * lat,
              z: pt.z + rrz * lat,
              heading: pt.heading,
              w: 9 + rand() * 3,
              h: 6.8 + rand() * 2,
              d: 8 + rand() * 3,
            });
          }
        } else {
          // Traditional Rural Japanese Village (Inaka / Satoyama) with Minka farmhouses,
          // village gardens, sakura/cedar trees & iconic vermilion Shinto Torii shrine gate!
          const villageHouses = 5 + Math.floor(rand() * 4);
          for (let i = 0; i < villageHouses; i++) {
            const s = startS + 10 + (i / villageHouses) * (CHUNK_LENGTH - 20) + (rand() - 0.5) * 6;
            const pt = getTrackPoint(this.route, s);
            const rrx = -pt.dz;
            const rrz = pt.dx;
            const lat = side * (24 + (i % 2) * 26 + rand() * 24);
            minkaPlacements.push({
              x: pt.x + rrx * lat,
              z: pt.z + rrz * lat,
              heading: pt.heading + (rand() - 0.5) * 0.25,
              w: 8.5 + rand() * 4.5,
              h: 6.2 + rand() * 2.8,
              d: 7.5 + rand() * 4.0,
            });
          }

          // Iconic red Shinto Torii gate at village hillside shrine entrance
          if (chunkNum % 2 === 0 || rand() > 0.45) {
            const s = startS + 30 + rand() * 40;
            const pt = getTrackPoint(this.route, s);
            const rrx = -pt.dz;
            const rrz = pt.dx;
            const lat = side * (32 + rand() * 28);
            toriiPlacements.push({
              x: pt.x + rrx * lat,
              z: pt.z + rrz * lat,
              heading: pt.heading + (side === -1 ? Math.PI / 2 : -Math.PI / 2),
            });
          }

          // Village garden & shrine cedar/sakura trees (never overlapping paddies)
          for (let i = 0; i < 14; i++) {
            const s = startS + rand() * CHUNK_LENGTH;
            const pt = getTrackPoint(this.route, s);
            const rrx = -pt.dz;
            const rrz = pt.dx;
            const lat = side * (16 + rand() * 140);
            treePlacements.push({
              x: pt.x + rrx * lat,
              z: pt.z + rrz * lat,
              sc: 0.95 + rand() * 0.85,
              rotY: rand() * Math.PI * 2,
            });
          }

          for (let i = 0; i < 10; i++) {
            const s = startS + rand() * CHUNK_LENGTH;
            const pt = getTrackPoint(this.route, s);
            const rrx = -pt.dz;
            const rrz = pt.dx;
            const lat = side * (12 + rand() * 64);
            shrubPlacements.push({
              x: pt.x + rrx * lat,
              z: pt.z + rrz * lat,
              sc: 0.75 + rand() * 0.7,
              rotY: rand() * Math.PI * 2,
            });
          }
        }
      }

      // Instanced Traditional Minka Farmhouses
      if (minkaPlacements.length > 0) {
        const minkas = new THREE.InstancedMesh(this.minkaGeo, this.minkaMat, minkaPlacements.length);
        minkas.castShadow = true;
        minkas.receiveShadow = true;
        for (let i = 0; i < minkaPlacements.length; i++) {
          const m = minkaPlacements[i];
          dummy.position.set(m.x, m.h * 0.5, m.z);
          dummy.rotation.set(0, -m.heading, 0);
          dummy.scale.set(m.w, m.h, m.d);
          dummy.updateMatrix();
          minkas.setMatrixAt(i, dummy.matrix);
          instCol.setHSL(0.07 + rand() * 0.04, 0.16 + rand() * 0.1, 0.72 + rand() * 0.22);
          minkas.setColorAt(i, instCol);
        }
        minkas.instanceMatrix.needsUpdate = true;
        if (minkas.instanceColor) minkas.instanceColor.needsUpdate = true;
        group.add(minkas);
      }

      // Instanced Vermilion Shinto Torii Gates
      if (toriiPlacements.length > 0) {
        const toriis = new THREE.InstancedMesh(this.toriiGeo, this.toriiMat, toriiPlacements.length);
        toriis.castShadow = true;
        for (let i = 0; i < toriiPlacements.length; i++) {
          const t = toriiPlacements[i];
          dummy.position.set(t.x, 0, t.z);
          dummy.rotation.set(0, -t.heading, 0);
          dummy.scale.set(1.15, 1.15, 1.15);
          dummy.updateMatrix();
          toriis.setMatrixAt(i, dummy.matrix);
        }
        toriis.instanceMatrix.needsUpdate = true;
        group.add(toriis);
      }

      // Instanced Branching Trees (guaranteed clear of paddies & lakes!)
      if (treePlacements.length > 0) {
        const trunks = new THREE.InstancedMesh(this.treeTrunkGeo, this.trunkMat, treePlacements.length);
        const leaves = new THREE.InstancedMesh(
          this.treeLeavesGeo,
          chunkNum % 4 === 2 ? this.sakuraMat : this.greenTreeMat,
          treePlacements.length
        );
        leaves.castShadow = true;
        for (let i = 0; i < treePlacements.length; i++) {
          const t = treePlacements[i];
          dummy.position.set(t.x, 0, t.z);
          dummy.rotation.set(0, t.rotY, 0);
          dummy.scale.set(t.sc, t.sc, t.sc);
          dummy.updateMatrix();
          trunks.setMatrixAt(i, dummy.matrix);
          leaves.setMatrixAt(i, dummy.matrix);
          instCol.setRGB(0.82 + rand() * 0.28, 0.84 + rand() * 0.24, 0.8 + rand() * 0.22);
          leaves.setColorAt(i, instCol);
        }
        trunks.instanceMatrix.needsUpdate = true;
        leaves.instanceMatrix.needsUpdate = true;
        if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
        group.add(trunks, leaves);
      }

      // Instanced Embankment & Village Shrubs (guaranteed clear of paddies!)
      if (shrubPlacements.length > 0) {
        const shrubs = new THREE.InstancedMesh(this.shrubGeo, this.greenTreeMat, shrubPlacements.length);
        shrubs.receiveShadow = true;
        for (let i = 0; i < shrubPlacements.length; i++) {
          const sh = shrubPlacements[i];
          dummy.position.set(sh.x, 0, sh.z);
          dummy.rotation.set(0, sh.rotY, 0);
          dummy.scale.set(sh.sc, sh.sc * 0.85, sh.sc);
          dummy.updateMatrix();
          shrubs.setMatrixAt(i, dummy.matrix);
          instCol.setRGB(0.76 + rand() * 0.3, 0.84 + rand() * 0.22, 0.72 + rand() * 0.2);
          shrubs.setColorAt(i, instCol);
        }
        shrubs.instanceMatrix.needsUpdate = true;
        if (shrubs.instanceColor) shrubs.instanceColor.needsUpdate = true;
        group.add(shrubs);
      }

      // Scenic Japanese Countryside Mountain Ranges (Yama / Hakone / Alps foothills) on both sides!
      const mtnCount = 6;
      const mountains = new THREE.InstancedMesh(this.mountainGeo, this.mountainMat, mtnCount);
      mountains.receiveShadow = true;
      for (let i = 0; i < mtnCount; i++) {
        const s = startS + (i / mtnCount) * CHUNK_LENGTH + rand() * 18;
        const pt = getTrackPoint(this.route, s);
        const rrx = -pt.dz;
        const rrz = pt.dx;
        const side = i % 2 === 0 ? -1 : 1;
        const lateral = side * (225 + rand() * 175);
        const radius = 115 + rand() * 110;
        const height = 52 + rand() * 98;
        dummy.position.set(pt.x + rrx * lateral, -3, pt.z + rrz * lateral);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.set(radius, height, radius * (0.85 + rand() * 0.35));
        dummy.updateMatrix();
        mountains.setMatrixAt(i, dummy.matrix);
        // Natural Japanese cedar-green & misty blue-green mountain variation
        instCol.setHSL(0.36 + rand() * 0.08, 0.22 + rand() * 0.14, 0.72 + rand() * 0.26);
        mountains.setColorAt(i, instCol);
      }
      mountains.instanceMatrix.needsUpdate = true;
      if (mountains.instanceColor) mountains.instanceColor.needsUpdate = true;
      group.add(mountains);

      return;
    }

    // Urban / Station Approach: Dense two-tier Japanese towns & suburbs extending 210m out
    const nearCount = 18;
    const farCount = 18;
    const nearHouses = new THREE.InstancedMesh(this.houseGeo, this.buildingMat, nearCount);
    const farHouses = new THREE.InstancedMesh(this.towerGeo, this.buildingAltMat, farCount);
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
      const h = 6 + rand() * 12;

      dummy.position.set(pt.x + rightX * lateral, h / 2, pt.z + rightZ * lateral);
      dummy.rotation.set(0, -pt.heading, 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      nearHouses.setMatrixAt(i, dummy.matrix);
      instCol.setHSL(0.08 + rand() * 0.08, 0.1 + rand() * 0.1, 0.8 + rand() * 0.18);
      nearHouses.setColorAt(i, instCol);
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
      const h = 9 + rand() * 22;

      dummy.position.set(pt.x + rightX * lateral, h / 2, pt.z + rightZ * lateral);
      dummy.rotation.set(0, -pt.heading, 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      farHouses.setMatrixAt(i, dummy.matrix);
      instCol.setHSL(0.56 + (rand() - 0.5) * 0.14, 0.07 + rand() * 0.08, 0.78 + rand() * 0.2);
      farHouses.setColorAt(i, instCol);
    }
    nearHouses.instanceMatrix.needsUpdate = true;
    farHouses.instanceMatrix.needsUpdate = true;
    if (nearHouses.instanceColor) nearHouses.instanceColor.needsUpdate = true;
    if (farHouses.instanceColor) farHouses.instanceColor.needsUpdate = true;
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
      instCol.setRGB(0.84 + rand() * 0.24, 0.86 + rand() * 0.22, 0.82 + rand() * 0.2);
      leaves.setColorAt(i, instCol);
    }
    trunks.instanceMatrix.needsUpdate = true;
    leaves.instanceMatrix.needsUpdate = true;
    if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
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
    this.sleeperGeo.dispose();
    this.railSegGeo.dispose();
    this.gantryGeo.dispose();
    this.viaductPierGeo.dispose();
    this.bridgeTrussGeo.dispose();
    this.streetLampGeo.dispose();
    this.lampBulbGeo.dispose();
    this.neonSignGeo.dispose();
    this.soundBarrierGeo.dispose();
    this.deckGeo.dispose();
    this.treeTrunkGeo.dispose();
    this.treeLeavesGeo.dispose();
    this.shrubGeo.dispose();
    this.towerGeo.dispose();
    this.houseGeo.dispose();
    this.minkaGeo.dispose();
    this.toriiGeo.dispose();
    this.mountainGeo.dispose();
    this.asphaltPbr.dispose();
    this.ballastPbr.dispose();
    this.concretePbr.dispose();
    this.grassPbr.dispose();
    this.ricePbr.dispose();
    this.tilePbr.dispose();
    this.facadePbr.dispose();
    this.stopLineTex.dispose();
  }
}
