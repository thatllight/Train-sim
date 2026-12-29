import * as THREE from 'three';
import { gpsToTile, gpsToWorld, JAPAN_LANDMARKS, tileBoundsWorld } from '../sim/geo';
import type { TimeOfDay } from '../types/sim';

const TILE_ZOOM = 15; // ~1.2km per tile — crisp aerial Tokyo & Tokaido detail
const TILE_RADIUS = 2; // 5x5 grid (~6km x 6km live satellite floor around train)

/**
 * Streams 1:1 real-world Japanese aerial photography tiles from GSI Japan
 * (Geospatial Information Authority of Japan — 国土地理院 seamlessphoto, free & no API key)
 * directly underneath the 3D tracks, plus iconic Tokyo landmarks at their exact GPS locations.
 */
export class JapanMapTiles {
  private scene: THREE.Scene;
  private timeOfDay: TimeOfDay;
  private tiles = new Map<string, THREE.Mesh>();
  private landmarksGroup = new THREE.Group();
  private loader = new THREE.TextureLoader();
  private lastCenterKey = '';
  private fallbackMat: THREE.MeshStandardMaterial;

  constructor(scene: THREE.Scene, timeOfDay: TimeOfDay, isSubway: boolean) {
    this.scene = scene;
    this.timeOfDay = timeOfDay;
    this.loader.setCrossOrigin('anonymous');

    this.fallbackMat = new THREE.MeshStandardMaterial({
      color: timeOfDay === 'night' ? '#121821' : timeOfDay === 'sunset' ? '#495443' : '#4C6447',
      roughness: 0.92,
    });

    if (!isSubway) {
      this.buildTokyoLandmarks();
      this.scene.add(this.landmarksGroup);
    }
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

  public update(lat: number, lon: number, isSubway: boolean): void {
    if (isSubway) return;

    const { tx, ty } = gpsToTile(lat, lon, TILE_ZOOM);
    const centerKey = `${tx}_${ty}`;
    if (centerKey === this.lastCenterKey) return;
    this.lastCenterKey = centerKey;

    const needed = new Set<string>();
    for (let dx = -TILE_RADIUS; dx <= TILE_RADIUS; dx++) {
      for (let dy = -TILE_RADIUS; dy <= TILE_RADIUS; dy++) {
        needed.add(`${tx + dx}_${ty + dy}`);
      }
    }

    // Dispose tiles outside active 5x5 satellite window
    for (const [key, mesh] of this.tiles.entries()) {
      if (!needed.has(key)) {
        this.scene.remove(mesh);
        mesh.geometry.dispose();
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (mat !== this.fallbackMat) {
          mat.map?.dispose();
          mat.dispose();
        }
        this.tiles.delete(key);
      }
    }

    // Load missing 1:1 satellite tiles from GSI Japan (国土地理院)
    for (const key of needed) {
      if (this.tiles.has(key)) continue;
      const [sx, sy] = key.split('_').map(Number);
      const bounds = tileBoundsWorld(sx, sy, TILE_ZOOM);

      const geo = new THREE.PlaneGeometry(bounds.widthM + 1.5, bounds.heightM + 1.5);
      const mesh = new THREE.Mesh(geo, this.fallbackMat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(bounds.centerX, -0.05, bounds.centerZ);
      mesh.receiveShadow = true;

      this.tiles.set(key, mesh);
      this.scene.add(mesh);

      const gsiUrl = `https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/${TILE_ZOOM}/${sx}/${sy}.jpg`;
      this.loader.load(
        gsiUrl,
        (tex) => {
          if (!this.tiles.has(key)) {
            tex.dispose();
            return;
          }
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = 4;
          const tint =
            this.timeOfDay === 'night'
              ? '#4B5A75'
              : this.timeOfDay === 'sunset'
                ? '#E8C4A8'
                : '#FFFFFF';
          mesh.material = new THREE.MeshStandardMaterial({
            map: tex,
            color: tint,
            roughness: 0.92,
            metalness: 0.02,
          });
        },
        undefined,
        () => {
          // Graceful fallback: keep procedural ground tint if offline/blocked
        }
      );
    }
  }

  public dispose(): void {
    for (const mesh of this.tiles.values()) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (mat !== this.fallbackMat) {
        mat.map?.dispose();
        mat.dispose();
      }
    }
    this.tiles.clear();
    this.scene.remove(this.landmarksGroup);
    this.fallbackMat.dispose();
  }
}
