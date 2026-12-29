import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

export interface PostPipelineUpdate {
  camera: THREE.PerspectiveCamera;
  sunDirection: THREE.Vector3;
  fogColor: THREE.Color;
  sunTintColor: THREE.Color;
  speedKmh: number;
  isCockpit: boolean;
  isSubway: boolean;
}

/**
 * Combined depth-aware SSAO (4) + Height Volumetric Fog & Sun Light Rays (9)
 * + Velocity Motion Blur keeping the train sharp (10).
 * Reads from a dedicated HDR scene+depth render target (zero WebGL feedback loop!),
 * then feeds into selective Emissive Bloom (11) and ACES OutputPass (12).
 */
const AtmosphericMotionShader = {
  uniforms: {
    tDiffuse: { value: null },
    tSceneColor: { value: null },
    tDepth: { value: null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uCameraNear: { value: 0.15 },
    uCameraFar: { value: 3600.0 },
    uInvProjMatrix: { value: new THREE.Matrix4() },
    uCameraWorldMatrix: { value: new THREE.Matrix4() },
    uSunScreenPos: { value: new THREE.Vector2(0.7, 0.7) },
    uSunDirWorld: { value: new THREE.Vector3(0.4, 0.24, -0.88) },
    uSunVisible: { value: 1.0 },
    uFogColor: { value: new THREE.Color('#D6E2EB') },
    uSunTint: { value: new THREE.Color('#FFD59E') },
    uFogEnabled: { value: 1.0 },
    uBlurStrength: { value: 0.0 },
    uIsCockpit: { value: 1.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    #include <packing>
    uniform sampler2D tSceneColor;
    uniform sampler2D tDepth;
    uniform vec2 uResolution;
    uniform float uCameraNear;
    uniform float uCameraFar;
    uniform mat4 uInvProjMatrix;
    uniform mat4 uCameraWorldMatrix;
    uniform vec2 uSunScreenPos;
    uniform vec3 uSunDirWorld;
    uniform float uSunVisible;
    uniform vec3 uFogColor;
    uniform vec3 uSunTint;
    uniform float uFogEnabled;
    uniform float uBlurStrength;
    uniform float uIsCockpit;
    varying vec2 vUv;

    float getViewZ(vec2 uv) {
      float fragCoordZ = texture2D(tDepth, uv).x;
      return perspectiveDepthToViewZ(fragCoordZ, uCameraNear, uCameraFar);
    }

    vec3 reconstructWorldPos(vec2 uv, float rawDepth) {
      vec4 ndc = vec4(uv * 2.0 - 1.0, rawDepth * 2.0 - 1.0, 1.0);
      vec4 viewPos = uInvProjMatrix * ndc;
      viewPos /= viewPos.w;
      vec4 worldPos = uCameraWorldMatrix * viewPos;
      return worldPos.xyz;
    }

    void main() {
      float rawDepth = texture2D(tDepth, vUv).x;
      float viewZ = perspectiveDepthToViewZ(rawDepth, uCameraNear, uCameraFar);
      float dist = -viewZ;

      // ---- 10. Velocity Motion Blur (subtle lower-peripheral speed streak, buildings & train stay razor-sharp) ----
      vec3 baseColor = texture2D(tSceneColor, vUv).rgb;
      if (uBlurStrength > 0.002) {
        vec2 centerVec = vUv - vec2(0.5, 0.52);
        float radial = length(centerVec);
        float trainMask = 1.0;
        if (uIsCockpit > 0.5) {
          trainMask = smoothstep(2.0, 5.0, dist) * smoothstep(0.24, 0.68, radial);
        } else {
          // Only blur close lower-edge rushing trackbed/ground, keep train & buildings sharp
          float lowerEdge = smoothstep(0.45, 0.08, vUv.y);
          float centerEllipse = length((vUv - vec2(0.5, 0.48)) * vec2(1.2, 1.5));
          trainMask = smoothstep(0.36, 0.72, centerEllipse) * lowerEdge;
        }

        float blurAmt = uBlurStrength * trainMask;
        if (blurAmt > 0.001) {
          vec2 dir = normalize(centerVec + vec2(0.0001)) * blurAmt * 0.0055;
          vec3 accum = baseColor;
          accum += texture2D(tSceneColor, clamp(vUv - dir * 0.4, 0.0, 1.0)).rgb;
          accum += texture2D(tSceneColor, clamp(vUv - dir * 0.8, 0.0, 1.0)).rgb;
          accum += texture2D(tSceneColor, clamp(vUv - dir * 1.2, 0.0, 1.0)).rgb;
          baseColor = accum * 0.25;
        }
      }

      // ---- 4. Screen-Space Ambient Occlusion (SSAO) darkening corners & wheel arches ----
      if (rawDepth < 0.9985 && dist < 85.0) {
        float ao = 0.0;
        vec2 texel = 1.0 / uResolution;
        float radiusPx = clamp(120.0 / max(dist, 3.0), 3.0, 10.0);

        const float golden = 2.39996323;
        for (int i = 0; i < 8; i++) {
          float fi = float(i);
          float angle = fi * golden;
          float r = (fi + 1.0) / 8.0 * radiusPx;
          vec2 offset = vec2(cos(angle), sin(angle)) * r * texel;
          vec2 suv = clamp(vUv + offset, 0.0, 1.0);
          float sampleRaw = texture2D(tDepth, suv).x;
          // Never let sky pixels create a dark halo around silhouettes!
          if (sampleRaw < 0.9985) {
            float sampleZ = perspectiveDepthToViewZ(sampleRaw, uCameraNear, uCameraFar);
            float diff = sampleZ - viewZ; // positive if sample is closer to camera
            float rangeCheck = smoothstep(0.0, 1.0, 1.1 / max(abs(diff), 0.001));
            ao += step(0.06, diff) * rangeCheck;
          }
        }
        float aoFactor = 1.0 - (ao / 8.0) * 0.34;
        baseColor *= clamp(aoFactor, 0.66, 1.0);
      }

      // ---- 7. Volumetric Height Fog + Henyey-Greenstein Mie Scattering ----
      vec3 camPos = (uCameraWorldMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      vec3 sunDirNorm = normalize(uSunDirWorld);
      vec3 pixelWorldPos = reconstructWorldPos(vUv, min(rawDepth, 0.9995));
      vec3 viewDir = normalize(pixelWorldPos - camPos);
      float cosTheta = dot(viewDir, sunDirNorm);

      // Henyey-Greenstein forward scattering phase function (g = 0.72)
      float g = 0.72;
      float g2 = g * g;
      float hgPhase = (1.0 - g2) / (4.0 * 3.14159265 * pow(max(1.0 + g2 - 2.0 * g * cosTheta, 0.001), 1.5));
      float mieGlow = clamp(hgPhase * 0.24, 0.0, 1.25);

      if (uFogEnabled > 0.5) {
        float geoMask = 1.0 - smoothstep(0.9982, 0.9997, rawDepth);
        if (geoMask > 0.001) {
          // Gentle low-lying ground mist (thickest near y=0..6, clear up high)
          float heightFactor = exp(-max(pixelWorldPos.y, 0.0) * 0.085);
          float distFactor = 1.0 - exp(-max(0.0, dist - 22.0) * 0.00078 * (0.28 + 1.35 * heightFactor));
          float fogAmount = clamp(distFactor * 0.56, 0.0, 0.64) * geoMask;

          vec3 scatteredFog = mix(uFogColor, uSunTint, clamp(mieGlow * 0.68, 0.0, 0.85));
          baseColor = mix(baseColor, scatteredFog, fogAmount);
        }
      }

      // ---- 7b. Dithered 16-Sample Volumetric Sun Shafts (Crepuscular God Rays) ----
      if (uFogEnabled > 0.5 && uSunVisible > 0.5) {
        // Interleaved Gradient Noise jitter eliminates radial ray-march banding
        float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));

        const int NUM_SAMPLES = 16;
        const float DENSITY = 0.82;
        const float DECAY = 0.92;
        vec2 deltaUv = (vUv - uSunScreenPos) * (DENSITY / float(NUM_SAMPLES));
        vec2 sampleUv = vUv - deltaUv * dither;

        float illuminationDecay = 1.0;
        float shaftAccum = 0.0;
        for (int i = 0; i < NUM_SAMPLES; i++) {
          sampleUv -= deltaUv;
          vec2 clampedUv = clamp(sampleUv, 0.0, 1.0);
          float sampleDepth = texture2D(tDepth, clampedUv).x;
          // Unoccluded sky pixels transmit volumetric sun shafts past buildings, gantries & Mt. Fuji
          float skyTransmit = smoothstep(0.9965, 0.9998, sampleDepth);
          shaftAccum += skyTransmit * illuminationDecay;
          illuminationDecay *= DECAY;
        }
        shaftAccum /= float(NUM_SAMPLES);

        float sunDist = length((vUv - uSunScreenPos) * vec2(uResolution.x / uResolution.y, 1.0));
        float radialFalloff = exp(-sunDist * 1.65);
        float forwardBoost = 0.45 + 0.55 * clamp(mieGlow, 0.0, 1.0);
        baseColor += uSunTint * shaftAccum * radialFalloff * forwardBoost * 0.34;
      }

      gl_FragColor = vec4(baseColor, 1.0);
    }
  `,
};

export class PostPipeline {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private composer: EffectComposer;
  private sceneTarget: THREE.WebGLRenderTarget;
  private composerTarget: THREE.WebGLRenderTarget;
  private atmPass: ShaderPass;
  private bloomPass: UnrealBloomPass;
  private tmpVec = new THREE.Vector3();

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    _camera: THREE.PerspectiveCamera,
    width: number,
    height: number
  ) {
    this.renderer = renderer;
    this.scene = scene;

    // Dedicated offscreen HDR color + depth target (completely separate from EffectComposer!)
    this.sceneTarget = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.sceneTarget.depthTexture = new THREE.DepthTexture(width, height);
    this.sceneTarget.depthTexture.type = THREE.UnsignedIntType;

    // Separate HDR ping-pong target for EffectComposer (no depthTexture -> zero feedback loop)
    this.composerTarget = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });

    this.composer = new EffectComposer(renderer, this.composerTarget);

    // Pass 1: SSAO (4) + Height Volumetric Fog & Sun Rays (9) + Velocity Motion Blur (10)
    this.atmPass = new ShaderPass(AtmosphericMotionShader);
    this.atmPass.uniforms.tSceneColor.value = this.sceneTarget.texture;
    this.atmPass.uniforms.tDepth.value = this.sceneTarget.depthTexture;
    this.atmPass.uniforms.uResolution.value.set(width, height);
    this.composer.addPass(this.atmPass);

    // Pass 2: Selective Emissive Bloom (11) — high threshold 2.2 so ONLY true HDR emissives bloom!
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.32,
      0.35,
      2.2
    );
    this.composer.addPass(this.bloomPass);

    // Pass 3: ACES Filmic Tone Mapping applied LAST (12)
    const outputPass = new OutputPass();
    this.composer.addPass(outputPass);
  }

  public resize(width: number, height: number): void {
    this.sceneTarget.setSize(width, height);
    this.composer.setSize(width, height);
    this.atmPass.uniforms.uResolution.value.set(width, height);
    this.bloomPass.resolution.set(width, height);
  }

  public render(params: PostPipelineUpdate): void {
    const { camera, sunDirection, fogColor, sunTintColor, speedKmh, isCockpit, isSubway } = params;

    // 1) Render HDR scene + depth into dedicated sceneTarget
    this.renderer.setRenderTarget(this.sceneTarget);
    this.renderer.clear();
    this.renderer.render(this.scene, camera);
    this.renderer.setRenderTarget(null);

    // 2) Update uniforms for SSAO, Volumetric Height Fog, Sun Rays, and Motion Blur
    const u = this.atmPass.uniforms;
    u.uCameraNear.value = camera.near;
    u.uCameraFar.value = camera.far;
    u.uInvProjMatrix.value.copy(camera.projectionMatrixInverse);
    u.uCameraWorldMatrix.value.copy(camera.matrixWorld);
    u.uSunDirWorld.value.copy(sunDirection);
    u.uFogColor.value.copy(fogColor);
    u.uSunTint.value.copy(sunTintColor);
    u.uFogEnabled.value = isSubway ? 0.0 : 1.0;
    u.uIsCockpit.value = isCockpit ? 1.0 : 0.0;
    u.uBlurStrength.value = THREE.MathUtils.clamp((speedKmh - 95) / 215, 0, 1);

    this.tmpVec.copy(camera.position).addScaledVector(sunDirection, 1800).project(camera);
    const sunInFront = this.tmpVec.z < 1.0 && this.tmpVec.z > -1.0;
    u.uSunVisible.value = sunInFront ? 1.0 : 0.0;
    u.uSunScreenPos.value.set(this.tmpVec.x * 0.5 + 0.5, this.tmpVec.y * 0.5 + 0.5);

    // 3) Run post-processing stack: Atm/SSAO/MotionBlur -> Selective Bloom -> ACES OutputPass
    this.composer.render();
  }

  public dispose(): void {
    this.sceneTarget.dispose();
    this.composerTarget.dispose();
    this.composer.dispose();
  }
}
