import * as THREE from 'three';
import type { MapBounds, Vec2 } from '../types';
import type { RenderEngine } from './engine';

const YAW = Math.PI / 4; // 45 deg
const PITCH = THREE.MathUtils.degToRad(38); // slightly steeper for crisp TD lane readability
const DIST = 68;

const MIN_ZOOM = 13;
const MAX_ZOOM = 78;

export class CameraController {
  private engine: RenderEngine;
  private domElement: HTMLElement;
  private bounds: MapBounds = { minX: -20, maxX: 20, minZ: -14, maxZ: 14 };
  private homeCenter: Vec2 = { x: 0, z: 0 };
  private homeZoom = 27;

  private target = new THREE.Vector3(0, 0, 0);
  private desiredTarget = new THREE.Vector3(0, 0, 0);
  private currentZoom = 27;
  private desiredZoom = 27;

  private keys = new Set<string>();
  private dragging = false;
  private dragLastWorld = new THREE.Vector3();
  private dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private raycaster = new THREE.Raycaster();
  private shakeIntensity = 0;

  // Precomputed camera offset from target
  private readonly offset: THREE.Vector3;
  private readonly forwardXZ: THREE.Vector3;
  private readonly rightXZ: THREE.Vector3;

  private listeners: Array<() => void> = [];

  constructor(engine: RenderEngine) {
    this.engine = engine;
    this.domElement = engine.renderer.domElement;

    const horiz = Math.cos(PITCH) * DIST;
    this.offset = new THREE.Vector3(
      Math.sin(YAW) * horiz,
      Math.sin(PITCH) * DIST,
      Math.cos(YAW) * horiz
    );

    this.forwardXZ = new THREE.Vector3(-Math.sin(YAW), 0, -Math.cos(YAW)).normalize();
    this.rightXZ = new THREE.Vector3(Math.cos(YAW), 0, -Math.sin(YAW)).normalize();

    this.attachEvents();
    this.applyCameraImmediate();
  }

  public configure(bounds: MapBounds, center: Vec2, defaultZoom: number): void {
    this.bounds = bounds;
    this.homeCenter = { ...center };
    this.homeZoom = THREE.MathUtils.clamp(defaultZoom, MIN_ZOOM, MAX_ZOOM);
    this.desiredTarget.set(center.x, 0, center.z);
    this.target.copy(this.desiredTarget);
    this.desiredZoom = this.homeZoom;
    this.currentZoom = this.homeZoom;
    this.applyCameraImmediate();
  }

  public recenter(): void {
    this.desiredTarget.set(this.homeCenter.x, 0, this.homeCenter.z);
    this.desiredZoom = this.homeZoom;
  }

  public addShake(amount: number): void {
    this.shakeIntensity = Math.min(1.0, Math.max(this.shakeIntensity, amount));
  }

  public raycastGround(clientX: number, clientY: number, out = new THREE.Vector3()): boolean {
    const rect = this.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.engine.camera);
    return this.raycaster.ray.intersectPlane(this.dragPlane, out) !== null;
  }

  public update(dt: number): void {
    // Keyboard pan (WASD / Arrow Keys)
    const panSpeed = this.currentZoom * 0.85;
    let dx = 0;
    let dz = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) dz += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) dz -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) dx += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) dx -= 1;

    if (dx !== 0 || dz !== 0) {
      const len = Math.hypot(dx, dz);
      dx /= len;
      dz /= len;
      this.desiredTarget.addScaledVector(this.rightXZ, dx * panSpeed * dt);
      this.desiredTarget.addScaledVector(this.forwardXZ, dz * panSpeed * dt);
      this.clampDesiredTarget();
    }

    const damp = 1 - Math.exp(-10 * dt);
    this.target.lerp(this.desiredTarget, damp);
    this.currentZoom = THREE.MathUtils.lerp(this.currentZoom, this.desiredZoom, damp);

    if (Math.abs(this.engine.frustumSize - this.currentZoom) > 0.005) {
      this.engine.setFrustumSize(this.currentZoom);
    }

    let shakeX = 0;
    let shakeZ = 0;
    if (this.shakeIntensity > 0.005) {
      shakeX = (Math.random() - 0.5) * this.shakeIntensity * 0.7;
      shakeZ = (Math.random() - 0.5) * this.shakeIntensity * 0.7;
      this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 3.8);
    }

    this.engine.camera.position.set(
      this.target.x + this.offset.x + shakeX,
      this.target.y + this.offset.y,
      this.target.z + this.offset.z + shakeZ
    );
    this.engine.camera.lookAt(this.target.x + shakeX, 0, this.target.z + shakeZ);
  }

  private clampDesiredTarget(): void {
    const padX = 1.0;
    const padZ = 1.0;
    this.desiredTarget.x = THREE.MathUtils.clamp(
      this.desiredTarget.x,
      this.bounds.minX + padX,
      this.bounds.maxX - padX
    );
    this.desiredTarget.z = THREE.MathUtils.clamp(
      this.desiredTarget.z,
      this.bounds.minZ + padZ,
      this.bounds.maxZ - padZ
    );
  }

  private applyCameraImmediate(): void {
    this.engine.setFrustumSize(this.currentZoom);
    this.engine.camera.position.copy(this.target).add(this.offset);
    this.engine.camera.lookAt(this.target);
  }

  private attachEvents(): void {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      this.keys.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      this.keys.delete(e.code);
    };
    const onBlur = () => this.keys.clear();

    const onPointerDown = (e: PointerEvent) => {
      // RMB or MMB pan
      if (e.button === 1 || e.button === 2) {
        if (this.raycastGround(e.clientX, e.clientY, this.dragLastWorld)) {
          this.dragging = true;
          this.domElement.setPointerCapture?.(e.pointerId);
        }
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!this.dragging) return;
      const cur = new THREE.Vector3();
      if (this.raycastGround(e.clientX, e.clientY, cur)) {
        // Compute delta in screen-relative world plane without feedback jitter
        const deltaX = this.dragLastWorld.x - cur.x;
        const deltaZ = this.dragLastWorld.z - cur.z;
        this.desiredTarget.x += deltaX;
        this.desiredTarget.z += deltaZ;
        this.target.x += deltaX;
        this.target.z += deltaZ;
        this.clampDesiredTarget();
        this.target.x = this.desiredTarget.x;
        this.target.z = this.desiredTarget.z;
        this.engine.camera.position.copy(this.target).add(this.offset);
        this.engine.camera.lookAt(this.target);
        // Re-sample cursor after immediate shift
        this.raycastGround(e.clientX, e.clientY, this.dragLastWorld);
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      if (this.dragging && (e.button === 1 || e.button === 2)) {
        this.dragging = false;
        this.domElement.releasePointerCapture?.(e.pointerId);
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY > 0 ? 1.1 : 0.91;
      this.desiredZoom = THREE.MathUtils.clamp(this.desiredZoom * factor, MIN_ZOOM, MAX_ZOOM);
    };
    const onContext = (e: MouseEvent) => e.preventDefault();

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    this.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    this.domElement.addEventListener('wheel', onWheel, { passive: false });
    this.domElement.addEventListener('contextmenu', onContext);

    this.listeners.push(() => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      this.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      this.domElement.removeEventListener('wheel', onWheel);
      this.domElement.removeEventListener('contextmenu', onContext);
    });
  }

  public dispose(): void {
    for (const off of this.listeners) off();
    this.listeners.length = 0;
  }
}
