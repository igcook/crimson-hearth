import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { PALETTE } from '../data/palette';
import type { MapTheme } from '../types';
import { InkOutlinePass } from './shaders/inkOutlinePass';
import { VignetteGradePass } from './shaders/vignetteGradePass';

export class RenderEngine {
  public readonly container: HTMLElement;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.OrthographicCamera;
  public readonly composer: EffectComposer;
  public readonly inkOutlinePass: InkOutlinePass;
  public readonly bloomPass: UnrealBloomPass;
  public readonly gradePass: VignetteGradePass;
  public readonly dirLight: THREE.DirectionalLight;
  public readonly rimLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public frustumSize = 32;

  private onResizeBound: () => void;

  constructor(container: HTMLElement) {
    this.container = container;
    const width = Math.max(1, container.clientWidth || window.innerWidth);
    const height = Math.max(1, container.clientHeight || window.innerHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.setClearColor(PALETTE.void, 1.0);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(PALETTE.void);
    this.scene.fog = new THREE.FogExp2(PALETTE.void, 0.0038);

    const aspect = width / height;
    this.camera = new THREE.OrthographicCamera(
      (-this.frustumSize * aspect) / 2,
      (this.frustumSize * aspect) / 2,
      this.frustumSize / 2,
      -this.frustumSize / 2,
      1,
      240
    );

    // Classic moonlit key light + warm-cool atmospheric balance
    this.hemiLight = new THREE.HemisphereLight(PALETTE.hemiSky, PALETTE.hemiGround, 1.12);
    this.scene.add(this.hemiLight);

    this.dirLight = new THREE.DirectionalLight(PALETTE.moonLight, 2.4);
    this.dirLight.position.set(-28, 44, -18);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(2048, 2048);
    this.dirLight.shadow.camera.near = 4;
    this.dirLight.shadow.camera.far = 148;
    const sc = 52;
    this.dirLight.shadow.camera.left = -sc;
    this.dirLight.shadow.camera.right = sc;
    this.dirLight.shadow.camera.top = sc;
    this.dirLight.shadow.camera.bottom = -sc;
    this.dirLight.shadow.bias = -0.00042;
    this.dirLight.shadow.normalBias = 0.035;
    this.scene.add(this.dirLight);
    this.scene.add(this.dirLight.target);

    // Cool moonlight back-rim fill + faint warm village bounce
    this.rimLight = new THREE.DirectionalLight(0x6d82c4, 0.68);
    this.rimLight.position.set(30, 22, 26);
    this.scene.add(this.rimLight);

    // HDR HalfFloat render target for EffectComposer
    const dpr = this.renderer.getPixelRatio();
    const rtW = Math.max(1, Math.floor(width * dpr));
    const rtH = Math.max(1, Math.floor(height * dpr));
    const renderTarget = new THREE.WebGLRenderTarget(rtW, rtH, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      colorSpace: THREE.LinearSRGBColorSpace,
      samples: 0,
    });

    this.composer = new EffectComposer(this.renderer, renderTarget);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);

    const renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(renderPass);

    this.inkOutlinePass = new InkOutlinePass(this.scene, this.camera, rtW, rtH);
    this.composer.addPass(this.inkOutlinePass);

    // CRITICAL: threshold > 1.06 so only HDR emissive materials bloom cleanly
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.68, 0.36, 1.08);
    this.composer.addPass(this.bloomPass);

    // Subtle Hades split-tone grade + vignette
    this.gradePass = new VignetteGradePass();
    this.composer.addPass(this.gradePass);

    const outputPass = new OutputPass();
    this.composer.addPass(outputPass);

    this.onResizeBound = () => this.resize();
    window.addEventListener('resize', this.onResizeBound);
  }

  public applyMapTheme(theme: MapTheme): void {
    const fog = this.scene.fog as THREE.FogExp2 | null;
    if (theme === 'ravine') {
      this.scene.background = new THREE.Color(0x070c17);
      if (fog) {
        fog.color.setHex(0x070c17);
        fog.density = 0.0042;
      }
      this.hemiLight.color.setHex(0x4b74b8);
      this.hemiLight.groundColor.setHex(0x101c30);
      this.hemiLight.intensity = 1.1;
      this.dirLight.color.setHex(0xb6d4ff);
      this.dirLight.intensity = 2.35;
      this.rimLight.color.setHex(0x4e8ed4);
      this.rimLight.intensity = 0.85;
    } else if (theme === 'crossroads') {
      this.scene.background = new THREE.Color(0x0c0916);
      if (fog) {
        fog.color.setHex(0x0c0916);
        fog.density = 0.0038;
      }
      this.hemiLight.color.setHex(0x6d68ad);
      this.hemiLight.groundColor.setHex(0x211428);
      this.hemiLight.intensity = 1.12;
      this.dirLight.color.setHex(0xd4ccff);
      this.dirLight.intensity = 2.35;
      this.rimLight.color.setHex(0xc88d5e);
      this.rimLight.intensity = 0.75;
    } else if (theme === 'cathedral') {
      this.scene.background = new THREE.Color(0x110912);
      if (fog) {
        fog.color.setHex(0x110912);
        fog.density = 0.0045;
      }
      this.hemiLight.color.setHex(0x8c566e);
      this.hemiLight.groundColor.setHex(0x240c16);
      this.hemiLight.intensity = 1.08;
      this.dirLight.color.setHex(0xffd6cc);
      this.dirLight.intensity = 2.4;
      this.rimLight.color.setHex(0xd94868);
      this.rimLight.intensity = 0.95;
    } else {
      this.scene.background = new THREE.Color(PALETTE.void);
      if (fog) {
        fog.color.setHex(PALETTE.void);
        fog.density = 0.0038;
      }
      this.hemiLight.color.setHex(PALETTE.hemiSky);
      this.hemiLight.groundColor.setHex(PALETTE.hemiGround);
      this.hemiLight.intensity = 1.12;
      this.dirLight.color.setHex(PALETTE.moonLight);
      this.dirLight.intensity = 2.45;
      this.rimLight.color.setHex(0x8294d4);
      this.rimLight.intensity = 0.72;
    }
  }

  public setFrustumSize(size: number): void {
    this.frustumSize = size;
    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    const aspect = width / height;
    this.camera.left = (-size * aspect) / 2;
    this.camera.right = (size * aspect) / 2;
    this.camera.top = size / 2;
    this.camera.bottom = -size / 2;
    this.camera.updateProjectionMatrix();
  }

  public projectToScreen(worldPos: THREE.Vector3): { x: number; y: number } {
    const v = worldPos.clone().project(this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    return {
      x: ((v.x + 1) * 0.5) * rect.width + rect.left,
      y: ((-v.y + 1) * 0.5) * rect.height + rect.top,
    };
  }

  public resize(): void {
    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);
    this.inkOutlinePass.setSize(Math.floor(width * dpr), Math.floor(height * dpr));
    this.bloomPass.setSize(width, height);
    this.setFrustumSize(this.frustumSize);
  }

  public render(): void {
    this.composer.render();
  }

  public dispose(): void {
    window.removeEventListener('resize', this.onResizeBound);
    this.inkOutlinePass.dispose();
    this.gradePass.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
