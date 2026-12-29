import * as THREE from 'three';

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  displacementMap: THREE.CanvasTexture;
  aoMap: THREE.CanvasTexture;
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

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  isColor: boolean
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Converts a floating-point heightfield into:
 * - displacementMap (normalized 0..255 grayscale for GPU vertex displacement)
 * - aoMap (cavity ambient occlusion darkening recessed cracks, grout & stone crevices)
 */
function buildDisplacementAndAoMaps(
  height: Float32Array,
  size: number,
  repeatX: number,
  repeatY: number,
  aoContrast = 0.65
): { displacementMap: THREE.CanvasTexture; aoMap: THREE.CanvasTexture } {
  let minH = Infinity;
  let maxH = -Infinity;
  for (let i = 0; i < height.length; i++) {
    const h = height[i];
    if (h < minH) minH = h;
    if (h > maxH) maxH = h;
  }
  const span = Math.max(1e-4, maxH - minH);

  const dispCanvas = document.createElement('canvas');
  dispCanvas.width = size;
  dispCanvas.height = size;
  const dCtx = dispCanvas.getContext('2d')!;
  const dImg = dCtx.createImageData(size, size);

  const aoCanvas = document.createElement('canvas');
  aoCanvas.width = size;
  aoCanvas.height = size;
  const aoCtx = aoCanvas.getContext('2d')!;
  const aoImg = aoCtx.createImageData(size, size);

  for (let i = 0; i < size * size; i++) {
    const norm = Math.min(1, Math.max(0, (height[i] - minH) / span));
    const dByte = Math.round(norm * 255);
    // Cavity AO: raised areas are bright (1.0), crevices darken proportionally
    const aoVal = 1.0 - (1.0 - norm) * aoContrast;
    const aoByte = Math.round(Math.min(1, Math.max(0.18, aoVal)) * 255);

    const idx = i * 4;
    dImg.data[idx] = dByte;
    dImg.data[idx + 1] = dByte;
    dImg.data[idx + 2] = dByte;
    dImg.data[idx + 3] = 255;

    aoImg.data[idx] = aoByte;
    aoImg.data[idx + 1] = aoByte;
    aoImg.data[idx + 2] = aoByte;
    aoImg.data[idx + 3] = 255;
  }

  dCtx.putImageData(dImg, 0, 0);
  aoCtx.putImageData(aoImg, 0, 0);

  return {
    displacementMap: finalizeTexture(dispCanvas, repeatX, repeatY, false),
    aoMap: finalizeTexture(aoCanvas, repeatX, repeatY, false),
  };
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
  normalMap.anisotropy = 8;
  const { displacementMap, aoMap } = buildDisplacementAndAoMaps(height, size, repeatX, repeatY, 0.7);

  return {
    map,
    normalMap,
    roughnessMap,
    displacementMap,
    aoMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
      displacementMap.dispose();
      aoMap.dispose();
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
  normalMap.anisotropy = 8;
  const { displacementMap, aoMap } = buildDisplacementAndAoMaps(height, size, repeatX, repeatY, 0.72);

  return {
    map,
    normalMap,
    roughnessMap,
    displacementMap,
    aoMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
      displacementMap.dispose();
      aoMap.dispose();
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
  normalMap.anisotropy = 8;
  const { displacementMap, aoMap } = buildDisplacementAndAoMaps(height, size, repeatX, repeatY, 0.45);

  return {
    map,
    normalMap,
    roughnessMap,
    displacementMap,
    aoMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
      displacementMap.dispose();
      aoMap.dispose();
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
  normalMap.anisotropy = 8;
  const { displacementMap, aoMap } = buildDisplacementAndAoMaps(height, size, 3, 2, 0.78);

  return {
    map,
    normalMap,
    roughnessMap,
    displacementMap,
    aoMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
      displacementMap.dispose();
      aoMap.dispose();
    },
  };
}

/**
 * 5) Crushed Railway Granite Ballast PBR set with strong stone heightfield displacement & crevice AO
 */
export function createBallastPbr(repeatX = 3, repeatY = 6): PbrTextureSet {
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

      // Multi-scale angular crushed stones
      const stonesLarge = valueNoise2D(u, v, 24, 1103);
      const stonesMed = valueNoise2D(u, v, 48, 1217);
      const grit = valueNoise2D(u, v, 96, 1301);
      const stain = fbmWarped(u, v, 3, 3, 1409);

      const h = stonesLarge * 0.5 + stonesMed * 0.35 + grit * 0.15;
      height[i] = h;

      // Slight granite mineral tint variation (warm grey, cool basalt, pale quartz)
      const base = 76 + h * 72 - (1 - stain) * 18;
      const warmShift = (stonesLarge - 0.5) * 16;
      aImg.data[idx] = Math.min(255, Math.max(0, Math.round(base + warmShift)));
      aImg.data[idx + 1] = Math.min(255, Math.max(0, Math.round(base + warmShift * 0.4)));
      aImg.data[idx + 2] = Math.min(255, Math.max(0, Math.round(base - warmShift * 0.3 + 4)));
      aImg.data[idx + 3] = 255;

      const rByte = Math.round((0.84 + (1 - h) * 0.14) * 255);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = finalizeTexture(albedoCanvas, repeatX, repeatY, true);
  const roughnessMap = finalizeTexture(roughCanvas, repeatX, repeatY, false);
  const normalMap = buildNormalMapFromHeight(height, size, 4.2);
  normalMap.repeat.set(repeatX, repeatY);
  normalMap.anisotropy = 8;
  const { displacementMap, aoMap } = buildDisplacementAndAoMaps(height, size, repeatX, repeatY, 0.85);

  return {
    map,
    normalMap,
    roughnessMap,
    displacementMap,
    aoMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
      displacementMap.dispose();
      aoMap.dispose();
    },
  };
}

export interface BuildingFacadePbrSet extends PbrTextureSet {
  metalnessMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
}

/**
 * 6) Full PBR Architectural Building Facade set:
 *    - Albedo map: concrete spandrels + tinted glass windows
 *    - Roughness map: glass panes = 0.08 (glossy reflection), concrete mullions = 0.86 (matte)
 *    - Metalness map: aluminum frames & glass curtain-wall sheen = 0.52, concrete = 0.04
 *    - Normal & AO map: recessed window reveals & cornice shadow lines
 *    - Emissive map: ONLY lit interior rooms glow (zero bleed onto concrete walls)
 */
export function createBuildingFacadePbr(timeOfDay: 'day' | 'sunset' | 'night'): BuildingFacadePbrSet {
  const width = 256;
  const heightPx = 512;

  const mkCanvas = () => {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = heightPx;
    return c;
  };

  const albedoCanvas = mkCanvas();
  const roughCanvas = mkCanvas();
  const metalCanvas = mkCanvas();
  const emissiveCanvas = mkCanvas();

  const aCtx = albedoCanvas.getContext('2d')!;
  const rCtx = roughCanvas.getContext('2d')!;
  const mCtx = metalCanvas.getContext('2d')!;
  const eCtx = emissiveCanvas.getContext('2d')!;

  // Base concrete / cladding
  aCtx.fillStyle =
    timeOfDay === 'night' ? '#212938' : timeOfDay === 'sunset' ? '#BFB6AC' : '#D5DCE4';
  aCtx.fillRect(0, 0, width, heightPx);

  // Matte concrete roughness (0.86 -> 220) & dielectric metalness (0.04 -> 10)
  rCtx.fillStyle = '#DCDCDC';
  rCtx.fillRect(0, 0, width, heightPx);
  mCtx.fillStyle = '#0A0A0A';
  mCtx.fillRect(0, 0, width, heightPx);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, width, heightPx);

  const heightBuf = new Float32Array(width * heightPx);
  heightBuf.fill(0.85);

  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let y = 12; y < heightPx - 12; y += 28) {
    // Horizontal floor spandrel ledge
    aCtx.fillStyle =
      timeOfDay === 'night' ? '#171E2A' : timeOfDay === 'sunset' ? '#9B9088' : '#B2BCC8';
    aCtx.fillRect(0, y + 19, width, 5);

    // Slight protruding ledge in heightfield
    for (let ly = y + 19; ly < Math.min(heightPx, y + 24); ly++) {
      for (let lx = 0; lx < width; lx++) {
        heightBuf[ly * width + lx] = 1.0;
      }
    }

    for (let x = 10; x < width - 10; x += 28) {
      const litProb = timeOfDay === 'night' ? 0.62 : timeOfDay === 'sunset' ? 0.3 : 0.04;
      const lit = rand() < litProb;

      // Window glass albedo
      if (lit) {
        const warm = rand() > 0.32;
        aCtx.fillStyle = warm ? '#FFE5A0' : '#CBE8FF';
        eCtx.fillStyle = warm ? '#FFD982' : '#A8D8FF';
        eCtx.fillRect(x + 1, y + 1, 16, 14);
      } else {
        aCtx.fillStyle =
          timeOfDay === 'night' ? '#101826' : timeOfDay === 'sunset' ? '#495D75' : '#3E5E80';
      }
      aCtx.fillRect(x, y, 18, 16);

      // Glossy glass roughness (0.08 -> 20) + reflective glass/frame metalness (0.55 -> 140)
      rCtx.fillStyle = '#141414';
      rCtx.fillRect(x, y, 18, 16);
      mCtx.fillStyle = '#8C8C8C';
      mCtx.fillRect(x, y, 18, 16);

      // Recessed window pocket in heightfield for normalMap & cavity AO
      for (let wy = y; wy < Math.min(heightPx, y + 16); wy++) {
        for (let wx = x; wx < Math.min(width, x + 18); wx++) {
          heightBuf[wy * width + wx] = 0.22;
        }
      }
    }
  }

  // Generate normal & AO maps for rectangular 256x512 facade
  const normCanvas = mkCanvas();
  const nCtx = normCanvas.getContext('2d')!;
  const nImg = nCtx.createImageData(width, heightPx);
  const aoCanvas = mkCanvas();
  const aoCtx = aoCanvas.getContext('2d')!;
  const aoImg = aoCtx.createImageData(width, heightPx);
  const dispCanvas = mkCanvas();
  const dCtx = dispCanvas.getContext('2d')!;
  const dImg = dCtx.createImageData(width, heightPx);

  const at = (x: number, y: number) => {
    const wx = ((x % width) + width) % width;
    const wy = ((y % heightPx) + heightPx) % heightPx;
    return heightBuf[wy * width + wx];
  };

  for (let y = 0; y < heightPx; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const idx = i * 4;
      const dX = (at(x + 1, y) - at(x - 1, y)) * 2.4;
      const dY = (at(x, y + 1) - at(x, y - 1)) * 2.4;
      const inv = 1 / Math.hypot(dX, dY, 1.0);
      nImg.data[idx] = Math.round((-dX * inv * 0.5 + 0.5) * 255);
      nImg.data[idx + 1] = Math.round((-dY * inv * 0.5 + 0.5) * 255);
      nImg.data[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      nImg.data[idx + 3] = 255;

      const h = heightBuf[i];
      const aoB = Math.round((0.55 + h * 0.45) * 255);
      aoImg.data[idx] = aoB;
      aoImg.data[idx + 1] = aoB;
      aoImg.data[idx + 2] = aoB;
      aoImg.data[idx + 3] = 255;

      const dB = Math.round(h * 255);
      dImg.data[idx] = dB;
      dImg.data[idx + 1] = dB;
      dImg.data[idx + 2] = dB;
      dImg.data[idx + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);
  aoCtx.putImageData(aoImg, 0, 0);
  dCtx.putImageData(dImg, 0, 0);

  const map = finalizeTexture(albedoCanvas, 1, 1, true);
  const roughnessMap = finalizeTexture(roughCanvas, 1, 1, false);
  const metalnessMap = finalizeTexture(metalCanvas, 1, 1, false);
  const emissiveMap = finalizeTexture(emissiveCanvas, 1, 1, true);
  const normalMap = finalizeTexture(normCanvas, 1, 1, false);
  const aoMap = finalizeTexture(aoCanvas, 1, 1, false);
  const displacementMap = finalizeTexture(dispCanvas, 1, 1, false);

  return {
    map,
    normalMap,
    roughnessMap,
    metalnessMap,
    emissiveMap,
    displacementMap,
    aoMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
      metalnessMap.dispose();
      emissiveMap.dispose();
      displacementMap.dispose();
      aoMap.dispose();
    },
  };
}

/**
 * 7) Authentic Traditional Japanese Minka / Machiya Wall PBR set:
 *    - White/cream shikkui plaster upper walls
 *    - Dark yakisugi cedar timber pillars, crossbeams & lower wainscoting
 *    - Warm paper shoji sliding doors (glowing softly amber at dusk & night)
 */
export function createTraditionalHousePbr(
  timeOfDay: 'day' | 'sunset' | 'night'
): BuildingFacadePbrSet {
  const size = 256;
  const mk = () => {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    return c;
  };

  const albedoCanvas = mk();
  const roughCanvas = mk();
  const metalCanvas = mk();
  const emissiveCanvas = mk();

  const aCtx = albedoCanvas.getContext('2d')!;
  const rCtx = roughCanvas.getContext('2d')!;
  const mCtx = metalCanvas.getContext('2d')!;
  const eCtx = emissiveCanvas.getContext('2d')!;

  // Warm Japanese shikkui plaster base
  aCtx.fillStyle =
    timeOfDay === 'night' ? '#8C857A' : timeOfDay === 'sunset' ? '#EADCC8' : '#F3ECE0';
  aCtx.fillRect(0, 0, size, size);

  // Matte plaster roughness (0.88), non-metallic
  rCtx.fillStyle = '#E0E0E0';
  rCtx.fillRect(0, 0, size, size);
  mCtx.fillStyle = '#050505';
  mCtx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  // Lower dark yakisugi cedar wood wainscoting (bottom 35%)
  const woodColor = timeOfDay === 'night' ? '#241B15' : '#4A3628';
  const beamColor = timeOfDay === 'night' ? '#1B1410' : '#36261B';
  aCtx.fillStyle = woodColor;
  aCtx.fillRect(0, 166, size, 90);

  // Vertical wooden planks on lower wainscoting
  aCtx.fillStyle = beamColor;
  for (let x = 0; x < size; x += 16) {
    aCtx.fillRect(x, 166, 2, 90);
  }

  // Timber structural corner & mid pillars + horizontal lintel beams (nuki)
  aCtx.fillStyle = beamColor;
  for (const px of [0, 82, 170, 246]) {
    aCtx.fillRect(px, 0, 10, size);
  }
  aCtx.fillRect(0, 0, size, 12);
  aCtx.fillRect(0, 88, size, 10);
  aCtx.fillRect(0, 162, size, 10);

  // Ground-floor Shoji sliding doors (2 wide bays) with wooden kumiko lattice
  const shojiPaper =
    timeOfDay === 'night' ? '#FFD98E' : timeOfDay === 'sunset' ? '#FFE4A8' : '#F7F2E4';
  const shojiGlow =
    timeOfDay === 'night' ? '#FFCA6E' : timeOfDay === 'sunset' ? '#FFB966' : '#000000';

  const drawShoji = (x: number, y: number, w: number, h: number) => {
    // Dark wood outer frame
    aCtx.fillStyle = beamColor;
    aCtx.fillRect(x - 3, y - 3, w + 6, h + 6);

    // Translucent rice-paper shoji pane
    aCtx.fillStyle = shojiPaper;
    aCtx.fillRect(x, y, w, h);
    if (timeOfDay !== 'day') {
      eCtx.fillStyle = shojiGlow;
      eCtx.fillRect(x + 2, y + 2, w - 4, h - 4);
    }

    // Fine wooden kumiko grid bars
    aCtx.fillStyle = beamColor;
    for (let gx = x + 12; gx < x + w; gx += 12) {
      aCtx.fillRect(gx, y, 2, h);
    }
    for (let gy = y + 14; gy < y + h; gy += 14) {
      aCtx.fillRect(x, gy, w, 2);
    }

    // Slightly smoother roughness for paper/glass
    rCtx.fillStyle = '#909090';
    rCtx.fillRect(x, y, w, h);
  };

  // Lower-floor shoji doors & upper-floor traditional wooden lattice windows
  drawShoji(18, 104, 58, 54);
  drawShoji(98, 104, 66, 54);
  drawShoji(186, 104, 54, 54);

  // Upper-floor small lattice window (mushiko-mado)
  drawShoji(28, 28, 42, 42);
  drawShoji(188, 28, 42, 42);

  // Heightfield for normal/AO relief (timber beams raised, shoji recessed)
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const isBeam =
        y < 12 ||
        (y >= 88 && y < 98) ||
        (y >= 162 && y < 172) ||
        x < 10 ||
        (x >= 82 && x < 92) ||
        (x >= 170 && x < 180) ||
        x >= 246;
      const isShojiY = (y >= 104 && y < 158) || (y >= 28 && y < 70);
      height[y * size + x] = isBeam ? 0.95 : isShojiY ? 0.25 : 0.65;
    }
  }

  const map = finalizeTexture(albedoCanvas, 1, 1, true);
  const roughnessMap = finalizeTexture(roughCanvas, 1, 1, false);
  const metalnessMap = finalizeTexture(metalCanvas, 1, 1, false);
  const emissiveMap = finalizeTexture(emissiveCanvas, 1, 1, true);
  const normalMap = buildNormalMapFromHeight(height, size, 2.2);
  normalMap.anisotropy = 8;
  const { displacementMap, aoMap } = buildDisplacementAndAoMaps(height, size, 1, 1, 0.55);

  return {
    map,
    normalMap,
    roughnessMap,
    metalnessMap,
    emissiveMap,
    displacementMap,
    aoMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
      metalnessMap.dispose();
      emissiveMap.dispose();
      displacementMap.dispose();
      aoMap.dispose();
    },
  };
}

/**
 * 8) Authentic Japanese Kawara Dark Glazed Ceramic Roof Tile PBR set:
 *    - Ribbed charcoal-slate clay roof tiles with scalloped horizontal courses
 *    - Crisp normal grooves & slight glazed ceramic sheen
 */
export function createKawaraRoofPbr(repeatX = 3, repeatY = 3): PbrTextureSet {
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
    const course = (y % 24) / 24;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = y * size + x;
      const idx = i * 4;

      // Curved barrel-tile vertical ribs + overlapping horizontal course step
      const rib = Math.cos(((x % 16) / 16) * Math.PI * 2) * 0.5 + 0.5;
      const step = course < 0.14 ? 0.15 : 0.45 + course * 0.55;
      const weather = fbmWarped(u, v, 4, 3, 1601);

      const h = rib * 0.55 + step * 0.45;
      height[i] = h;

      // Traditional Japanese ibushi-kawara smoked charcoal-blue ceramic clay
      const shade = 44 + h * 34 + (weather - 0.5) * 14;
      aImg.data[idx] = Math.min(255, Math.max(0, Math.round(shade * 0.94)));
      aImg.data[idx + 1] = Math.min(255, Math.max(0, Math.round(shade * 0.98)));
      aImg.data[idx + 2] = Math.min(255, Math.max(0, Math.round(shade * 1.1)));
      aImg.data[idx + 3] = 255;

      // Slight ceramic tile glaze sheen on raised ridges, matte in overlaps
      const rough = 0.42 + (1 - h) * 0.44;
      const rByte = Math.round(rough * 255);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = finalizeTexture(albedoCanvas, repeatX, repeatY, true);
  const roughnessMap = finalizeTexture(roughCanvas, repeatX, repeatY, false);
  const normalMap = buildNormalMapFromHeight(height, size, 3.4);
  normalMap.repeat.set(repeatX, repeatY);
  normalMap.anisotropy = 8;
  const { displacementMap, aoMap } = buildDisplacementAndAoMaps(height, size, repeatX, repeatY, 0.72);

  return {
    map,
    normalMap,
    roughnessMap,
    displacementMap,
    aoMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
      displacementMap.dispose();
      aoMap.dispose();
    },
  };
}
