import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

/**
 * Full-screen depth + normal edge-detection pass (Sobel 3x3 on both buffers).
 * Runs right after the HDR RenderPass so silhouettes & hard facet edges get
 * crisp near-black comic ink outlines before bloom + ACES tone mapping.
 */
const InkOutlineShader = {
  name: 'InkOutlineShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tNormal: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
    uNear: { value: 0.1 },
    uFar: { value: 200 },
    uDepthThreshold: { value: 0.032 },
    uNormalThreshold: { value: 1.35 },
    uStrength: { value: 0.94 },
    uInk: { value: new THREE.Color('#08070D') },
    uFade: { value: 0.25 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tNormal;
    uniform sampler2D tDepth;
    uniform vec2 uTexel;
    uniform float uNear;
    uniform float uFar;
    uniform float uDepthThreshold;
    uniform float uNormalThreshold;
    uniform float uStrength;
    uniform vec3 uInk;
    uniform float uFade;
    varying vec2 vUv;

    // Orthographic depth is linear in NDC: [near, far].
    float viewDepth(vec2 uv) {
      float d = texture2D(tDepth, uv).x;
      return d * (uFar - uNear) + uNear;
    }
    vec3 nrm(vec2 uv) {
      return texture2D(tNormal, uv).xyz * 2.0 - 1.0;
    }

    void main() {
      vec4 color = texture2D(tDiffuse, vUv);
      vec2 o = uTexel * 0.92;

      float dC = viewDepth(vUv);

      float d00 = viewDepth(vUv + vec2(-o.x, -o.y));
      float d10 = viewDepth(vUv + vec2( 0.0, -o.y));
      float d20 = viewDepth(vUv + vec2( o.x, -o.y));
      float d01 = viewDepth(vUv + vec2(-o.x,  0.0));
      float d21 = viewDepth(vUv + vec2( o.x,  0.0));
      float d02 = viewDepth(vUv + vec2(-o.x,  o.y));
      float d12 = viewDepth(vUv + vec2( 0.0,  o.y));
      float d22 = viewDepth(vUv + vec2( o.x,  o.y));

      float dGx = (d20 + 2.0 * d21 + d22) - (d00 + 2.0 * d01 + d02);
      float dGy = (d02 + 2.0 * d12 + d22) - (d00 + 2.0 * d10 + d20);
      float dEdge = sqrt(dGx * dGx + dGy * dGy) / max(dC, 0.0001);

      vec3 n00 = nrm(vUv + vec2(-o.x, -o.y));
      vec3 n10 = nrm(vUv + vec2( 0.0, -o.y));
      vec3 n20 = nrm(vUv + vec2( o.x, -o.y));
      vec3 n01 = nrm(vUv + vec2(-o.x,  0.0));
      vec3 n21 = nrm(vUv + vec2( o.x,  0.0));
      vec3 n02 = nrm(vUv + vec2(-o.x,  o.y));
      vec3 n12 = nrm(vUv + vec2( 0.0,  o.y));
      vec3 n22 = nrm(vUv + vec2( o.x,  o.y));

      vec3 nGx = (n20 + 2.0 * n21 + n22) - (n00 + 2.0 * n01 + n02);
      vec3 nGy = (n02 + 2.0 * n12 + n22) - (n00 + 2.0 * n10 + n20);
      float nEdge = sqrt(dot(nGx, nGx) + dot(nGy, nGy));

      float depthInk = smoothstep(uDepthThreshold, uDepthThreshold * 1.9, dEdge);
      float normalInk = smoothstep(uNormalThreshold, uNormalThreshold * 1.75, nEdge);
      float edge = max(depthInk, normalInk);

      // Don't draw outlines in the far background or too close to the camera plane.
      float bg = step(uFar * 0.93, dC);
      float nearCut = 1.0 - step(uNear * 1.5, dC);
      edge *= (1.0 - bg) * (1.0 - nearCut);

      // Soft fade for sub-pixel silhouettes keeps outlines crisp without noise.
      edge = smoothstep(uFade, 0.9, edge);

      vec3 inked = mix(color.rgb, uInk, clamp(edge * uStrength, 0.0, 1.0));
      gl_FragColor = vec4(inked, color.a);
    }
  `,
};

export class InkOutlinePass extends ShaderPass {
  constructor() {
    super(InkOutlineShader);
    this.uniforms.uInk.value = new THREE.Color('#08070D');
  }

  override setSize(width: number, height: number): void {
    super.setSize(width, height);
    this.uniforms.uTexel.value.set(1 / Math.max(1, width), 1 / Math.max(1, height));
  }

  setCamera(camera: THREE.OrthographicCamera): void {
    this.uniforms.uNear.value = camera.near;
    this.uniforms.uFar.value = camera.far;
  }

  setBuffers(normalTexture: THREE.Texture, depthTexture: THREE.Texture): void {
    this.uniforms.tNormal.value = normalTexture;
    this.uniforms.tDepth.value = depthTexture;
  }
}
