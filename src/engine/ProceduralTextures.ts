import * as THREE from 'three';

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Tileable 2D periodic hash so noise wraps seamlessly across UV boundaries
 * with zero visible seams, then domain-warped to eliminate visible tiling.
 */
function hash2(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let n = x * 374761393 + y * 668265263 + seed * 1442695041;
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoise2D(u: number, v: number, freq: number, seed: number): number {
  const x = u * freq;
  const y = v * freq;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const n00 = hash2(ix, iy, freq, seed);
  const n10 = hash2(ix + 1, iy, freq, seed);
  const n01 = hash2(ix, iy + 1, freq, seed);
  const n11 = hash2(ix + 1, iy + 1, freq, seed);

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

/**
 * Layered FBM combining big soft patches (low freq) + fine micro-grain (high freq)
 * with domain warping so repetition never reads as a grid.
 */
function fbmWarped(u: number, v: number, baseFreq: number, octaves: number, seed: number): number {
  const warpX = (valueNoise2D(u, v, baseFreq, seed + 17) - 0.5) * 0.12;
  const warpY = (valueNoise2D(u, v, baseFreq, seed + 53) - 0.5) * 0.12;
  const wu = u + warpX;
  const wv = v + warpY;

  let total = 0;
  let amp = 0.52;
  let norm = 0;
  let freq = baseFreq;

  for (let o = 0; o < octaves; o++) {
    total += valueNoise2D(wu, wv, freq, seed + o * 31) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return total / norm;
}

/**
 * Generates a tangent-space normal map from a floating-point height buffer via Sobel gradients.
 */
function buildNormalMapFromHeight(
  height: Float32Array,
  size: number,
  strength: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;

  const at = (x: number, y: number) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return height[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = at(x - 1, y - 1);
      const t = at(x, y - 1);
      const tr = at(x + 1, y - 1);
      const l = at(x - 1, y);
      const r = at(x + 1, y);
      const bl = at(x - 1, y + 1);
      const b = at(x, y + 1);
      const br = at(x + 1, y + 1);

      const dX = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dY = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dZ = 1.0;
      const invLen = 1 / Math.hypot(dX, dY, dZ);

      const idx = (y * size + x) * 4;
      d[idx] = Math.round((-dX * invLen * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((-dY * invLen * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((dZ * invLen * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function finalizeTexture(canvas: HTMLCanvasElement, repeatX: number, repeatY: number, isColor: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 1) Asphalt / Viaduct PBR set:
 *    - Big soft weathered patches + fine aggregate grain (zero visible tiling)
 *    - Cracked asphalt normal map
 *    - Wet/puddle roughness mask: dry = 0.85, damp = 0.20, puddles = 0.03
 */
export function createAsphaltPbr(
  baseHex: string,
  wetness = 0.45,
  repeatX = 2,
  repeatY = 4
): PbrTextureSet {
  const size = 256;
  const baseCol = new THREE.Color(baseHex);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = y * size + x;
      const idx = i * 4;

      // Big soft patches + fine aggregate grain
      const bigPatch = fbmWarped(u, v, 3, 3, 11);
      const grain = valueNoise2D(u, v, 64, 97) * 0.5 + valueNoise2D(u, v, 128, 131) * 0.5;

      // Sharp crack filaments from ridged noise
      const crackRaw = Math.abs(fbmWarped(u, v, 6, 3, 211) - 0.5) * 2.0;
      const crack = crackRaw < 0.055 ? (1 - crackRaw / 0.055) : 0;

      // Puddle mask: low-frequency basin determines wet & puddle zones
      const puddleField = fbmWarped(u, v, 2, 3, 307);
      const puddleThreshold = 0.68 - wetness * 0.22;
      const dampThreshold = puddleThreshold - 0.14;

      let roughness = 0.85; // Dry asphalt
      let wetDarken = 1.0;
      let puddleFlatten = 1.0;

      if (puddleField > puddleThreshold) {
        // Mirror-like puddle close to 0 roughness
        roughness = 0.03;
        wetDarken = 0.66;
        puddleFlatten = 0.05;
      } else if (puddleField > dampThreshold) {
        // Damp asphalt transition around 0.20
        const t = (puddleField - dampThreshold) / (puddleThreshold - dampThreshold);
        roughness = 0.85 * (1 - t) + 0.2 * t;
        wetDarken = 1.0 - t * 0.26;
        puddleFlatten = 1.0 - t * 0.5;
      }

      const shade = (0.82 + bigPatch * 0.28 + (grain - 0.5) * 0.16 - crack * 0.35) * wetDarken;
      aImg.data[idx] = Math.min(255, Math.max(0, Math.round(baseCol.r * 255 * shade)));
      aImg.data[idx + 1] = Math.min(255, Math.max(0, Math.round(baseCol.g * 255 * shade)));
      aImg.data[idx + 2] = Math.min(255, Math.max(0, Math.round(baseCol.b * 255 * shade)));
      aImg.data[idx + 3] = 255;

      const rByte = Math.round(roughness * 255);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      // Heightfield for normal map (cracks sink deep, puddles flatten)
      height[i] = (bigPatch * 0.35 + grain * 0.3 - crack * 0.95) * puddleFlatten;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = finalizeTexture(albedoCanvas, repeatX, repeatY, true);
  const roughnessMap = finalizeTexture(roughCanvas, repeatX, repeatY, false);
  const normalMap = buildNormalMapFromHeight(height, size, 2.8);
  normalMap.repeat.set(repeatX, repeatY);

  return {
    map,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * 2) Rock / Volcanic Terrain PBR set (used for Mt. Fuji & rocky embankments)
 */
export function createRockPbr(repeatX = 4, repeatY = 4): PbrTextureSet {
  const size = 256;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = y * size + x;
      const idx = i * 4;

      const patch = fbmWarped(u, v, 4, 4, 503);
      const ridge = 1.0 - Math.abs(fbmWarped(u, v, 8, 3, 619) - 0.5) * 2.0;
      const grain = valueNoise2D(u, v, 64, 709);

      const shade = 0.72 + patch * 0.32 + ridge * 0.14 + (grain - 0.5) * 0.12;
      const c = Math.min(255, Math.max(0, Math.round(shade * 235)));
      aImg.data[idx] = c;
      aImg.data[idx + 1] = c;
      aImg.data[idx + 2] = Math.min(255, Math.round(c * 1.03));
      aImg.data[idx + 3] = 255;

      const rByte = Math.round((0.78 + (1 - ridge) * 0.18) * 255);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      height[i] = patch * 0.5 + ridge * 0.45 + grain * 0.15;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = finalizeTexture(albedoCanvas, repeatX, repeatY, true);
  const roughnessMap = finalizeTexture(roughCanvas, repeatX, repeatY, false);
  const normalMap = buildNormalMapFromHeight(height, size, 3.6);
  normalMap.repeat.set(repeatX, repeatY);

  return {
    map,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * 3) Organic Grass / Rice Paddy noise-broken PBR set (big soft patches + fine grain)
 */
export function createTerrainNoisePbr(
  baseHex: string,
  secondaryHex: string,
  repeatX = 6,
  repeatY = 3
): PbrTextureSet {
  const size = 256;
  const c1 = new THREE.Color(baseHex);
  const c2 = new THREE.Color(secondaryHex);
  const tmp = new THREE.Color();

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = y * size + x;
      const idx = i * 4;

      const patch = fbmWarped(u, v, 3, 4, 821);
      const grain = valueNoise2D(u, v, 64, 907);

      tmp.copy(c1).lerp(c2, patch);
      const micro = 0.88 + grain * 0.24;

      aImg.data[idx] = Math.min(255, Math.round(tmp.r * 255 * micro));
      aImg.data[idx + 1] = Math.min(255, Math.round(tmp.g * 255 * micro));
      aImg.data[idx + 2] = Math.min(255, Math.round(tmp.b * 255 * micro));
      aImg.data[idx + 3] = 255;

      const rByte = Math.round((0.75 + (1 - patch) * 0.2) * 255);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      height[i] = patch * 0.5 + grain * 0.35;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = finalizeTexture(albedoCanvas, repeatX, repeatY, true);
  const roughnessMap = finalizeTexture(roughCanvas, repeatX, repeatY, false);
  const normalMap = buildNormalMapFromHeight(height, size, 1.6);
  normalMap.repeat.set(repeatX, repeatY);

  return {
    map,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * 4) Subway Ceramic Tile PBR set with grout normal grooves & damp streaks
 */
export function createSubwayTilePbr(): PbrTextureSet {
  const size = 256;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = y * size + x;
      const idx = i * 4;

      const tileX = (x % 32) / 32;
      const tileY = (y % 16) / 16;
      const isGrout = tileX < 0.08 || tileY < 0.12;

      const grime = fbmWarped(u, v, 4, 3, 409);
      const grain = valueNoise2D(u, v, 64, 433);
      const damp = fbmWarped(u, v, 2, 3, 467);

      const base = isGrout ? 0.36 : 0.72 + grime * 0.22 + (grain - 0.5) * 0.08;
      aImg.data[idx] = Math.round(base * 135);
      aImg.data[idx + 1] = Math.round(base * 148);
      aImg.data[idx + 2] = Math.round(base * 162);
      aImg.data[idx + 3] = 255;

      const rough = isGrout ? 0.92 : damp > 0.58 ? 0.18 : 0.62;
      const rByte = Math.round(rough * 255);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      height[i] = isGrout ? 0.05 : 0.85 + grain * 0.12;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = finalizeTexture(albedoCanvas, 3, 2, true);
  const roughnessMap = finalizeTexture(roughCanvas, 3, 2, false);
  const normalMap = buildNormalMapFromHeight(height, size, 3.2);
  normalMap.repeat.set(3, 2);

  return {
    map,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}
