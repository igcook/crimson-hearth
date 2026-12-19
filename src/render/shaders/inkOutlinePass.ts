import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { PALETTE } from '../../data/palette';

const InkOutlineShader = {
  uniforms: {
    tDiffuse: { value: null },
    tDepth: { value: null },
    tNormal: { value: null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uInkColor: { value: new THREE.Color(PALETTE.ink) },
    uDepthThreshold: { value: 0.0095 },
    uNormalThreshold: { value: 0.40 },
    uInkStrength: { value: 0.85 },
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
    uniform sampler2D tDepth;
    uniform sampler2D tNormal;
    uniform vec2 uResolution;
    uniform vec3 uInkColor;
    uniform float uDepthThreshold;
    uniform float uNormalThreshold;
    uniform float uInkStrength;
    varying vec2 vUv;

    void main() {
      vec2 texel = 1.0 / uResolution;
      vec4 base = texture2D(tDiffuse, vUv);

      // Orthographic camera depth is already linear in [0, 1]
      float dC = texture2D(tDepth, vUv).r;
      float dL = texture2D(tDepth, vUv + vec2(-texel.x, 0.0)).r;
      float dR = texture2D(tDepth, vUv + vec2( texel.x, 0.0)).r;
      float dU = texture2D(tDepth, vUv + vec2(0.0,  texel.y)).r;
      float dD = texture2D(tDepth, vUv + vec2(0.0, -texel.y)).r;

      float depthDiff = max(
        max(abs(dC - dL), abs(dC - dR)),
        max(abs(dC - dU), abs(dC - dD))
      );

      // 4-tap Roberts Cross on view-space normal buffer
      vec3 nTL = texture2D(tNormal, vUv + vec2(-texel.x * 0.6,  texel.y * 0.6)).rgb * 2.0 - 1.0;
      vec3 nTR = texture2D(tNormal, vUv + vec2( texel.x * 0.6,  texel.y * 0.6)).rgb * 2.0 - 1.0;
      vec3 nBL = texture2D(tNormal, vUv + vec2(-texel.x * 0.6, -texel.y * 0.6)).rgb * 2.0 - 1.0;
      vec3 nBR = texture2D(tNormal, vUv + vec2( texel.x * 0.6, -texel.y * 0.6)).rgb * 2.0 - 1.0;

      vec3 nd1 = nTL - nBR;
      vec3 nd2 = nTR - nBL;
      float normalEdge = sqrt(dot(nd1, nd1) + dot(nd2, nd2));

      float dMask = smoothstep(uDepthThreshold * 0.7, uDepthThreshold * 1.4, depthDiff);
      float nMask = smoothstep(uNormalThreshold * 0.85, uNormalThreshold * 1.45, normalEdge);

      float edge = clamp(max(dMask, nMask * 0.85), 0.0, 1.0);

      // Do not darken very bright emissive HDR cores (keeps flames & crimson crystals glowing)
      float lum = dot(base.rgb, vec3(0.299, 0.587, 0.114));
      float emissiveProtect = 1.0 - smoothstep(1.22, 2.05, lum);

      // Gently attenuate crispness at the farthest background depth
      float distAtten = 1.0 - smoothstep(0.68, 0.98, dC) * 0.45;
      vec3 finalCol = mix(base.rgb, uInkColor, edge * uInkStrength * emissiveProtect * distAtten);
      gl_FragColor = vec4(finalCol, base.a);
    }
  `,
};

export class InkOutlinePass extends Pass {
  private normalTarget: THREE.WebGLRenderTarget;
  private depthTexture: THREE.DepthTexture;
  private normalMaterial: THREE.MeshNormalMaterial;
  private fsQuad: FullScreenQuad;
  private shaderMat: THREE.ShaderMaterial;
  private scene: THREE.Scene;
  private camera: THREE.Camera;
  private hiddenMeshes: THREE.Object3D[] = [];

  constructor(scene: THREE.Scene, camera: THREE.Camera, width: number, height: number) {
    super();
    this.scene = scene;
    this.camera = camera;

    this.depthTexture = new THREE.DepthTexture(width, height);
    this.depthTexture.type = THREE.UnsignedIntType;
    this.depthTexture.format = THREE.DepthFormat;

    this.normalTarget = new THREE.WebGLRenderTarget(width, height, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: true,
      depthTexture: this.depthTexture,
    });

    this.normalMaterial = new THREE.MeshNormalMaterial({
      flatShading: true,
    });

    this.shaderMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(InkOutlineShader.uniforms),
      vertexShader: InkOutlineShader.vertexShader,
      fragmentShader: InkOutlineShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.shaderMat.uniforms.uResolution.value.set(width, height);
    this.shaderMat.uniforms.tDepth.value = this.depthTexture;
    this.shaderMat.uniforms.tNormal.value = this.normalTarget.texture;

    this.fsQuad = new FullScreenQuad(this.shaderMat);
  }

  public setSize(width: number, height: number): void {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    this.normalTarget.setSize(w, h);
    this.shaderMat.uniforms.uResolution.value.set(w, h);
  }

  public render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget
  ): void {
    // Hide transparent VFX / outline-excluded objects during normal & depth pass
    this.hiddenMeshes.length = 0;
    this.scene.traverse((obj) => {
      if (obj.visible && obj.userData.skipOutline) {
        obj.visible = false;
        this.hiddenMeshes.push(obj);
      }
    });

    const prevTarget = renderer.getRenderTarget();
    const prevOverride = this.scene.overrideMaterial;
    const prevClearColor = new THREE.Color();
    renderer.getClearColor(prevClearColor);
    const prevClearAlpha = renderer.getClearAlpha();

    this.scene.overrideMaterial = this.normalMaterial;
    renderer.setRenderTarget(this.normalTarget);
    renderer.setClearColor(0x8080ff, 1.0);
    renderer.clear();
    renderer.render(this.scene, this.camera);

    this.scene.overrideMaterial = prevOverride;
    renderer.setClearColor(prevClearColor, prevClearAlpha);

    for (const obj of this.hiddenMeshes) {
      obj.visible = true;
    }

    // Apply edge detection pass
    this.shaderMat.uniforms.tDiffuse.value = readBuffer.texture;
    this.shaderMat.uniforms.tDepth.value = this.depthTexture;
    this.shaderMat.uniforms.tNormal.value = this.normalTarget.texture;

    if (this.renderToScreen) {
      renderer.setRenderTarget(null);
      this.fsQuad.render(renderer);
    } else {
      renderer.setRenderTarget(writeBuffer);
      this.fsQuad.render(renderer);
    }

    if (prevTarget !== writeBuffer) {
      // leave target set by composer
    }
  }

  public dispose(): void {
    this.normalTarget.dispose();
    this.depthTexture.dispose();
    this.normalMaterial.dispose();
    this.shaderMat.dispose();
    this.fsQuad.dispose();
  }
}
