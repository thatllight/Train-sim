import * as THREE from 'three';
import { gpsToWorld, JAPAN_LANDMARKS } from '../sim/geo';
import type { RouteDef, TimeOfDay } from '../types/sim';
import { createAsphaltPbr, createTerrainNoisePbr, type PbrTextureSet } from './ProceduralTextures';

/**
 * Provides a crisp, seamless, high-detail ground plane following the player
 * across the 1:1 GPS Japan world (zero blurry low-res satellite smudge!),
 * plus iconic 3D Tokyo landmarks at their exact real WGS84 GPS coordinates.
 */
export class JapanMapTiles {
  private scene: THREE.Scene;
  private timeOfDay: TimeOfDay;
  private groundMesh: THREE.Mesh | null = null;
  private groundPbr: PbrTextureSet | null = null;
  private landmarksGroup = new THREE.Group();

  constructor(scene: THREE.Scene, route: RouteDef, timeOfDay: TimeOfDay) {
    this.scene = scene;
    this.timeOfDay = timeOfDay;

    if (route.environment !== 'subway') {
      this.buildCrispGround(route);
      this.buildTokyoLandmarks();
      this.scene.add(this.landmarksGroup);
    }
  }

  private buildCrispGround(route: RouteDef): void {
    const isUrban = route.environment === 'urban';
    if (isUrban) {
      // Crisp Tokyo asphalt & city block surface with cracks & wet puddles
      this.groundPbr = createAsphaltPbr(
        this.timeOfDay === 'night' ? '#242A34' : '#4D535E',
        this.timeOfDay === 'night' ? 0.55 : 0.3,
        64,
        64
      );
    } else {
      // Lush Japanese Tokaido countryside grass & terraced green fields
      this.groundPbr = createTerrainNoisePbr(
        this.timeOfDay === 'night' ? '#17281C' : this.timeOfDay === 'sunset' ? '#4C6438' : '#4E7D44',
        this.timeOfDay === 'night' ? '#203524' : this.timeOfDay === 'sunset' ? '#6B7E42' : '#6F9F52',
        72,
        72
      );
    }

    const dispScale = isUrban ? 0.08 : 1.85;
    const mat = new THREE.MeshStandardMaterial({
      map: this.groundPbr.map,
      normalMap: this.groundPbr.normalMap,
      normalScale: new THREE.Vector2(isUrban ? 0.65 : 0.35, isUrban ? 0.65 : 0.35),
      roughnessMap: this.groundPbr.roughnessMap,
      aoMap: this.groundPbr.aoMap,
      aoMapIntensity: isUrban ? 0.55 : 0.45,
      displacementMap: this.groundPbr.displacementMap,
      displacementScale: dispScale,
      displacementBias: -dispScale,
      roughness: 1.0,
      metalness: isUrban ? 0.06 : 0.02,
    });

    const geo = new THREE.PlaneGeometry(3600, 3600, 128, 128);
    this.groundMesh = new THREE.Mesh(geo, mat);
    this.groundMesh.rotation.x = -Math.PI / 2;
    this.groundMesh.position.y = -0.05;
    this.groundMesh.receiveShadow = true;
    this.scene.add(this.groundMesh);
  }

  private buildTokyoLandmarks(): void {
    const night = this.timeOfDay === 'night';

    // 1) Tokyo Tower (35.6586° N, 139.7454° E — 333m)
    const ttPos = gpsToWorld(JAPAN_LANDMARKS.tokyoTower.lat, JAPAN_LANDMARKS.tokyoTower.lon);
    const tower = new THREE.Group();
    tower.position.set(ttPos.x, 0, ttPos.z);

    const redMat = new THREE.MeshStandardMaterial({
      color: '#E63928',
      emissive: night ? '#FF5522' : '#000000',
      emissiveIntensity: night ? 1.5 : 0,
      roughness: 0.45,
    });
    const whiteMat = new THREE.MeshStandardMaterial({
      color: '#F5F7FA',
      emissive: night ? '#FFE2B8' : '#000000',
      emissiveIntensity: night ? 1.2 : 0,
      roughness: 0.45,
    });

    const base = new THREE.Mesh(new THREE.ConeGeometry(28, 165, 4), redMat);
    base.position.y = 82;
    base.rotation.y = Math.PI / 4;
    tower.add(base);

    const deck1 = new THREE.Mesh(new THREE.BoxGeometry(22, 14, 22), whiteMat);
    deck1.position.y = 150;
    tower.add(deck1);

    const upper = new THREE.Mesh(new THREE.ConeGeometry(12, 155, 4), whiteMat);
    upper.position.y = 232;
    upper.rotation.y = Math.PI / 4;
    tower.add(upper);

    const spire = new THREE.Mesh(
      new THREE.CylinderGeometry(0.6, 2.2, 60, 8),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.5, 0.35), toneMapped: false })
    );
    spire.position.y = 310;
    tower.add(spire);
    this.landmarksGroup.add(tower);

    // 2) Tokyo Skytree (35.7101° N, 139.8107° E — 634m)
    const stPos = gpsToWorld(JAPAN_LANDMARKS.tokyoSkytree.lat, JAPAN_LANDMARKS.tokyoSkytree.lon);
    const skytree = new THREE.Group();
    skytree.position.set(stPos.x, 0, stPos.z);

    const skyMat = new THREE.MeshStandardMaterial({
      color: '#DCE4EE',
      emissive: night ? '#4895EF' : '#000000',
      emissiveIntensity: night ? 0.9 : 0,
      roughness: 0.38,
      metalness: 0.35,
    });
    const stShaft = new THREE.Mesh(new THREE.CylinderGeometry(9, 34, 490, 12), skyMat);
    stShaft.position.y = 245;
    skytree.add(stShaft);

    const temboDeck = new THREE.Mesh(new THREE.CylinderGeometry(24, 20, 26, 16), skyMat);
    temboDeck.position.y = 350;
    skytree.add(temboDeck);

    const stSpire = new THREE.Mesh(
      new THREE.CylinderGeometry(1.2, 5.5, 150, 10),
      new THREE.MeshBasicMaterial({
        color: night ? new THREE.Color(0.5, 1.8, 2.6) : new THREE.Color('#DCE4EE'),
        toneMapped: !night,
      })
    );
    stSpire.position.y = 560;
    skytree.add(stSpire);
    this.landmarksGroup.add(skytree);

    // 3) Tokyo Metropolitan Government Building (Shinjuku Tocho — 35.6896° N, 139.6916° E — 243m)
    const tochoPos = gpsToWorld(JAPAN_LANDMARKS.shinjukuTocho.lat, JAPAN_LANDMARKS.shinjukuTocho.lon);
    const tocho = new THREE.Group();
    tocho.position.set(tochoPos.x, 0, tochoPos.z);
    const tochoMat = new THREE.MeshStandardMaterial({
      color: '#637080',
      emissive: night ? '#FFE2A8' : '#000000',
      emissiveIntensity: night ? 0.45 : 0,
      roughness: 0.5,
    });
    const tochoBase = new THREE.Mesh(new THREE.BoxGeometry(58, 155, 34), tochoMat);
    tochoBase.position.y = 77.5;
    tocho.add(tochoBase);
    for (const side of [-1, 1]) {
      const twin = new THREE.Mesh(new THREE.BoxGeometry(22, 95, 30), tochoMat);
      twin.position.set(side * 16, 198, 0);
      tocho.add(twin);
    }
    this.landmarksGroup.add(tocho);
  }

  public update(playerX: number, playerZ: number): void {
    if (!this.groundMesh || !this.groundPbr) return;
    // Snap ground mesh smoothly in 60m world increments so textures stay world-locked without sliding!
    const snap = 56.25; // 3600 / 64 = exact texture tile size
    const gx = Math.round(playerX / snap) * snap;
    const gz = Math.round(playerZ / snap) * snap;
    this.groundMesh.position.set(gx, -0.05, gz);
  }

  public dispose(): void {
    if (this.groundMesh) {
      this.scene.remove(this.groundMesh);
      this.groundMesh.geometry.dispose();
      (this.groundMesh.material as THREE.Material).dispose();
    }
    this.groundPbr?.dispose();
    this.scene.remove(this.landmarksGroup);
  }
}
