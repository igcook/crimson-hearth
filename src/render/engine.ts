import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { InkOutlinePass } from './shaders/inkOutlinePass';
import { PALETTE } from '../data/palette';
import type { MapBounds } from '../types';

export const BASE_FRUSTUM_HEIGHT = 28;
export const CAMERA_YAW = (-45 * Math.PI) / 180;
export const CAMERA_PITCH = (-38 * Math.PI) / 180;
/**
 * Direction FROM the camera target TOWARD the camera, normalized.
 * South-west corner (x-, z+) looking north-east: screen-right = world SE,
 * screen-up = world NE. Every map is authored in screen-aligned (h, v) space.
 */
export const CAMERA_OFFSET_DIR = new THREE.Vector3(
  Math.cos(CAMERA_PITCH) * Math.sin(CAMERA_YAW),
  -Math.sin(CAMERA_PITCH),
  Math.cos(CAMERA_PITCH) * Math.cos(CAMERA_YAW),
).normalize();
export const CAMERA_DISTANCE = 64;

export type ResizeListener = (width: number, height: number, aspect: number) => void;

/**
 * Owns the WebGL2 renderer, orthographic camera, HDR EffectComposer and the
 * InkOutline normal/depth pre-pass. Survives world swaps so no WebGL context
 * churn occurs when restarting or switching maps.
 */
export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera: THREE.OrthographicCamera;
  readonly composer: EffectComposer;
  readonly inkPass: InkOutlinePass;
  readonly bloomPass: UnrealBloomPass;
  readonly canvas: HTMLCanvasElement;

  private container: HTMLElement;
  private scene: THREE.Scene | null = null;
  private normalTarget: THREE.WebGLRenderTarget;
  private normalMaterial: THREE.MeshNormalMaterial;
  private resizeListeners = new Set<ResizeListener>();
  private width = 1;
  private height = 1;
  private pixelRatio = 1;
  private raycaster = new THREE.Raycaster();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private tmpColor = new THREE.Color();
  private _ndc = new THREE.Vector2();
  private _groundPoint = new THREE.Vector3();
  private _hitPoint = new THREE.Vector3();

  constructor(container: HTMLElement) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    });
    this.canvas = this.renderer.domElement;
    this.canvas.classList.add('game-canvas');
    this.canvas.setAttribute('tabindex', '0');
    container.appendChild(this.canvas);

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Shadow maps are refreshed on a throttle (see render()) so the CPU cost
    // of re-submitting the whole scene into the depth pass is roughly halved.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.setClearColor(new THREE.Color(PALETTE.void), 1);

    const rect = container.getBoundingClientRect();
    this.width = Math.max(1, Math.floor(rect.width || window.innerWidth));
    this.height = Math.max(1, Math.floor(rect.height || window.innerHeight));
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 1.75);

    const aspect = this.width / this.height;
    this.camera = new THREE.OrthographicCamera(
      (-BASE_FRUSTUM_HEIGHT / 2) * aspect,
      (BASE_FRUSTUM_HEIGHT / 2) * aspect,
      BASE_FRUSTUM_HEIGHT / 2,
      -BASE_FRUSTUM_HEIGHT / 2,
      0.1,
      220,
    );
    this.camera.layers.enable(1);
    this.camera.position.copy(CAMERA_OFFSET_DIR).multiplyScalar(CAMERA_DISTANCE);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();

    // HDR half-float composer targets (MSAA for clean ink strokes at 1x DPI).
    const hdrTarget = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      samples: 2,
    });
    hdrTarget.texture.name = 'CrimsonHearth.HDR';
    this.composer = new EffectComposer(this.renderer, hdrTarget);

    const renderPass = new RenderPass(new THREE.Scene(), this.camera);
    renderPass.clearColor = new THREE.Color(PALETTE.void);
    renderPass.clearAlpha = 1;
    this.composer.addPass(renderPass);

    this.inkPass = new InkOutlinePass();
    this.inkPass.setCamera(this.camera);
    this.composer.addPass(this.inkPass);

    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.65, 0.35, 1.05);
    this.composer.addPass(this.bloomPass);

    const outputPass = new OutputPass();
    this.composer.addPass(outputPass);

    // View-space normals + linear depth buffer for the outline pass.
    const depthTexture = new THREE.DepthTexture(1, 1);
    depthTexture.minFilter = THREE.NearestFilter;
    depthTexture.magFilter = THREE.NearestFilter;
    this.normalTarget = new THREE.WebGLRenderTarget(1, 1, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: true,
      stencilBuffer: false,
      depthTexture,
    });
    this.normalTarget.texture.name = 'CrimsonHearth.Normals';
    this.normalMaterial = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
    this.inkPass.setBuffers(this.normalTarget.texture, this.normalTarget.depthTexture!);

    this.applySize();
    window.addEventListener('resize', this.handleResize);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(container);
    }
  }

  private resizeObserver: ResizeObserver | null = null;
  /** Refresh the shadow map every Nth frame (1 = every frame). */
  private shadowInterval = 2;
  private shadowFrame = 0;

  get aspect(): number {
    return this.width / Math.max(1, this.height);
  }

  get canvasWidth(): number {
    return this.width;
  }

  get canvasHeight(): number {
    return this.height;
  }

  get pixelRatioValue(): number {
    return this.pixelRatio;
  }

  getScene(): THREE.Scene | null {
    return this.scene;
  }

  setScene(scene: THREE.Scene): void {
    this.scene = scene;
    // Keep the RenderPass pointing at the active scene.
    const renderPass = this.composer.passes[0] as RenderPass;
    renderPass.scene = scene;
  }

  onResize(listener: ResizeListener): () => void {
    this.resizeListeners.add(listener);
    return () => this.resizeListeners.delete(listener);
  }

  private handleResize = (): void => {
    const rect = this.container.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width || window.innerWidth));
    const h = Math.max(1, Math.floor(rect.height || window.innerHeight));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 1.75);
    this.applySize();
  };

  private applySize(): void {
    const aspect = this.width / this.height;
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(this.width, this.height, false);
    this.composer.setPixelRatio(this.pixelRatio);
    this.composer.setSize(this.width, this.height);
    this.camera.left = (-BASE_FRUSTUM_HEIGHT / 2) * aspect;
    this.camera.right = (BASE_FRUSTUM_HEIGHT / 2) * aspect;
    this.camera.top = BASE_FRUSTUM_HEIGHT / 2;
    this.camera.bottom = -BASE_FRUSTUM_HEIGHT / 2;
    this.camera.updateProjectionMatrix();

    const pw = Math.max(1, Math.floor(this.width * this.pixelRatio));
    const ph = Math.max(1, Math.floor(this.height * this.pixelRatio));
    this.normalTarget.setSize(pw, ph);
    this.inkPass.setBuffers(this.normalTarget.texture, this.normalTarget.depthTexture!);
    this.inkPass.setCamera(this.camera);
    for (const listener of this.resizeListeners) listener(this.width, this.height, aspect);
  }

  /** Update the camera projection after an ortho zoom / aspect change. */
  refreshProjection(): void {
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  /**
   * Render the active scene: normal+depth pre-pass (layer 0 only), then the
   * EffectComposer chain RenderPass -> InkOutline -> UnrealBloom -> Output.
   */
  render(delta: number): void {
    if (!this.scene) return;
    const scene = this.scene;
    const camera = this.camera;
    const renderer = this.renderer;

    // --- Pre-pass: view-space normals + depth for opaque layer-0 geometry ---
    const prevMask = camera.layers.mask;
    camera.layers.set(0);
    const prevBg = scene.background;
    scene.background = null;
    scene.overrideMaterial = this.normalMaterial;
    const prevAutoClear = renderer.autoClear;
    // Skip the shadow-map render during the normal/depth prepass; it will be
    // refreshed once by the main composer RenderPass right after.
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.autoClear = true;
    renderer.setRenderTarget(this.normalTarget);
    renderer.getClearColor(this.tmpColor);
    const prevAlpha = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, true);
    renderer.render(scene, camera);
    renderer.setClearColor(this.tmpColor, prevAlpha);
    renderer.setRenderTarget(null);
    scene.overrideMaterial = null;
    scene.background = prevBg;
    renderer.autoClear = prevAutoClear;
    renderer.shadowMap.autoUpdate = prevShadowAuto;
    camera.layers.mask = prevMask;

    // --- Main HDR pipeline ---
    this.shadowFrame++;
    if (this.shadowFrame >= this.shadowInterval) {
      this.shadowFrame = 0;
      renderer.shadowMap.needsUpdate = true;
    }
    this.inkPass.setCamera(camera);
    this.composer.render(delta);
  }

  /** Project a client-space pointer onto the Y=0 ground plane. */
  groundPointFromClient(clientX: number, clientY: number): THREE.Vector3 | null {
    const rect = this.canvas.getBoundingClientRect();
    this._ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this._ndc, this.camera);
    const hit = this.raycaster.ray.intersectPlane(this.groundPlane, this._hitPoint);
    if (!hit) return null;
    this._groundPoint.copy(hit);
    return this._groundPoint;
  }

  /** Project a world position to CSS pixels relative to the viewport. */
  projectToScreen(x: number, y: number, z: number, out?: { x: number; y: number }): { x: number; y: number } {
    const v = this._groundPoint.set(x, y, z).project(this.camera);
    const rect = this.canvas.getBoundingClientRect();
    const target = out ?? { x: 0, y: 0 };
    target.x = rect.left + (v.x * 0.5 + 0.5) * rect.width;
    target.y = rect.top + (-v.y * 0.5 + 0.5) * rect.height;
    return target;
  }

  /** Raycast against a list of objects (used for optional hover picking). */
  raycast(objects: THREE.Object3D[]): THREE.Intersection[] {
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(this._ndc, this.camera);
    return this.raycaster.intersectObjects(objects, true);
  }

  setNdcFromClient(clientX: number, clientY: number, out: THREE.Vector2): THREE.Vector2 {
    const rect = this.canvas.getBoundingClientRect();
    out.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    return out;
  }

  dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.resizeObserver?.disconnect();
    this.resizeListeners.clear();
    this.normalTarget.depthTexture?.dispose();
    this.normalTarget.dispose();
    this.normalMaterial.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }
}

export interface LightingRig {
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  dispose(): void;
}

/**
 * Shared orthographic night rig: cool moonlit key light with a tight 2048px
 * shadow frustum matching the map + low hemisphere fill for moody shadows.
 */
export function addLightingRig(scene: THREE.Scene, bounds: MapBounds): LightingRig {
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cz = (bounds.minZ + bounds.maxZ) / 2;
  const w = bounds.maxX - bounds.minX;
  const d = bounds.maxZ - bounds.minZ;
  const halfSpan = Math.sqrt((w * 0.5) ** 2 + (d * 0.5) ** 2) * 0.78 + 3;

  const sun = new THREE.DirectionalLight('#B8C8FF', 1.6);
  sun.position.set(cx + 13, 25, cz + 11);
  sun.target.position.set(cx, 0, cz);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -halfSpan;
  sun.shadow.camera.right = halfSpan;
  sun.shadow.camera.top = halfSpan;
  sun.shadow.camera.bottom = -halfSpan;
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 80;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.045;
  sun.shadow.radius = 1.6;
  // Ortho shadow cameras don't rebuild their projection automatically after
  // changing left/right/top/bottom/near/far — do it explicitly.
  sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun);
  scene.add(sun.target);

  const hemi = new THREE.HemisphereLight('#3B4466', '#120E18', 0.55);
  scene.add(hemi);

  return {
    sun,
    hemi,
    dispose() {
      scene.remove(sun);
      scene.remove(sun.target);
      scene.remove(hemi);
      sun.shadow.map?.dispose();
      sun.dispose();
      hemi.dispose();
    },
  };
}
