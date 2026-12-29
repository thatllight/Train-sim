import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { TrainSpec } from '../types/sim';

const gltfLoader = new GLTFLoader();

/**
 * Loads an external free .glb / .gltf 3D train model (e.g. from TurboSquid Free / Sketchfab CC0),
 * automatically normalizes its bounding box to match the train car dimensions, aligns it along -Z,
 * enables shadow casting, and enhances painted surfaces with clearcoat.
 */
export async function loadCustomTrainModel(
  url: string,
  spec: TrainSpec
): Promise<THREE.Group | null> {
  return new Promise((resolve) => {
    gltfLoader.load(
      url,
      (gltf) => {
        const root = gltf.scene;
        const box = new THREE.Box3().setFromObject(root);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);

        if (size.lengthSq() < 1e-6) {
          resolve(null);
          return;
        }

        // If the model's longest axis is X instead of Z, rotate 90° so it points along the rails (-Z)
        const wrapper = new THREE.Group();
        if (size.x > size.z * 1.25) {
          root.rotation.y = Math.PI / 2;
          box.setFromObject(root);
          box.getSize(size);
          box.getCenter(center);
        }

        // Normalize scale so car length matches TrainSpec.carLength
        const scale = spec.carLength / Math.max(0.1, size.z);
        root.scale.setScalar(scale);

        // Recompute bounds and sit wheels cleanly on rail top (y = 0.22)
        box.setFromObject(root);
        box.getCenter(center);
        root.position.set(-center.x, 0.22 - box.min.y, -center.z);

        root.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
        });

        wrapper.add(root);
        resolve(wrapper);
      },
      undefined,
      () => resolve(null)
    );
  });
}
