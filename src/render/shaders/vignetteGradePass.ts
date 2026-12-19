import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

const VignetteGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uVignetteStrength: { value: 0.42 },
    uVignetteRadius: { value: 0.80 },
    uSaturation: { value: 1.16 },
    uContrast: { value: 1.06 },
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
    uniform float uVignetteStrength;
    uniform float uVignetteRadius;
    uniform float uSaturation;
    uniform float uContrast;
    varying vec2 vUv;

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 col = tex.rgb;

      // Subtle cool-shadow / warm-highlight split toning (Hades atmosphere)
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      vec3 shadowTint = vec3(0.92, 0.94, 1.08);
      vec3 highTint = vec3(1.06, 1.01, 0.95);
      col *= mix(shadowTint, highTint, smoothstep(0.18, 0.78, lum));

      // Gentle saturation boost for vivid crimson & amber pop
      col = mix(vec3(lum), col, uSaturation);

      // Gentle S-curve contrast without crushing emissives
      col = mix(col, max(vec3(0.0), (col - 0.5) * uContrast + 0.5), 0.35);

      // Cinematic soft radial vignette
      vec2 centered = (vUv - 0.5) * vec2(1.06, 1.0);
      float dist = length(centered);
      float vig = 1.0 - smoothstep(uVignetteRadius * 0.55, uVignetteRadius * 1.15, dist) * uVignetteStrength;
      col *= vig;

      gl_FragColor = vec4(col, tex.a);
    }
  `,
};

export class VignetteGradePass extends Pass {
  private shaderMat: THREE.ShaderMaterial;
  private fsQuad: FullScreenQuad;

  constructor() {
    super();
    this.shaderMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(VignetteGradeShader.uniforms),
      vertexShader: VignetteGradeShader.vertexShader,
      fragmentShader: VignetteGradeShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.fsQuad = new FullScreenQuad(this.shaderMat);
  }

  public render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget
  ): void {
    this.shaderMat.uniforms.tDiffuse.value = readBuffer.texture;
    if (this.renderToScreen) {
      renderer.setRenderTarget(null);
      this.fsQuad.render(renderer);
    } else {
      renderer.setRenderTarget(writeBuffer);
      this.fsQuad.render(renderer);
    }
  }

  public dispose(): void {
    this.shaderMat.dispose();
    this.fsQuad.dispose();
  }
}
