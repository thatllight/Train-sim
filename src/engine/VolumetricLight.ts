import * as THREE from 'three';

export interface VolumetricBeamRig {
  group: THREE.Group;
  setVisible: (visible: boolean) => void;
  update: (timeS: number) => void;
}

/**
 * Creates a pair of 3D volumetric light cones for the train's twin headlights
 * using a custom additive Fresnel + axial falloff + drifting atmospheric mist shader.
 */
export function createVolumetricHeadlightBeams(
  halfSpacingX: number,
  heightY: number,
  frontZ: number,
  intensity: number,
  colorHex = '#FFF1CC'
): VolumetricBeamRig {
  const group = new THREE.Group();
  const beamLength = 34;
  const coneRadius = 3.2;

  // Open-ended cone aligned along -Z (train forward direction), apex at z = 0, mouth at z = -beamLength
  const coneGeo = new THREE.CylinderGeometry(0.14, coneRadius, beamLength, 24, 1, true);
  coneGeo.rotateX(Math.PI / 2);
  coneGeo.translate(0, 0, -beamLength * 0.5);

  const beamMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: intensity },
      uTime: { value: 0 },
      uLength: { value: beamLength },
    },
    vertexShader: /* glsl */ `
      uniform float uLength;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying float vAxial;
      varying vec3 vWorldPos;

      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        vAxial = clamp(-position.z / uLength, 0.0, 1.0);
        vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uTime;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying float vAxial;
      varying vec3 vWorldPos;

      void main() {
        // Soft Fresnel edge fade so the cone edges never look geometric
        float fresnel = pow(abs(dot(normalize(vNormalView), normalize(vViewDir))), 2.15);

        // Smooth fade-in near lamp lens & inverse-square-like fade-out along beam length
        float nearFade = smoothstep(0.0, 0.07, vAxial);
        float farFade = pow(1.0 - vAxial, 1.75);

        // Subtle volumetric dust / mist density shimmer drifting through the beam
        float mist = 0.85
          + 0.1 * sin(vWorldPos.x * 0.45 + vWorldPos.z * 0.35 + uTime * 1.4)
          + 0.05 * cos(vWorldPos.y * 0.9 - uTime * 1.9);

        float alpha = fresnel * nearFade * farFade * mist * uIntensity;
        gl_FragColor = vec4(uColor * alpha, alpha);
      }
    `,
  });

  for (const side of [-1, 1]) {
    const beam = new THREE.Mesh(coneGeo, beamMat);
    beam.position.set(side * halfSpacingX, heightY, frontZ);
    // Slight downward tilt toward the rails ahead
    beam.rotation.x = -0.045;
    beam.renderOrder = 4;
    group.add(beam);
  }

  return {
    group,
    setVisible: (visible: boolean) => {
      group.visible = visible;
    },
    update: (timeS: number) => {
      beamMat.uniforms.uTime.value = timeS;
    },
  };
}
