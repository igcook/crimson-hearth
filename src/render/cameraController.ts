import * as THREE from 'three';
import { BASE_FRUSTUM_HEIGHT, CAMERA_DISTANCE, CAMERA_OFFSET_DIR, type Engine } from './engine';
import type { MapDefinition } from '../types';

export const MIN_VIEW_HEIGHT = 11;
export const MAX_VIEW_HEIGHT = 62;

export interface CameraCallbacks {
  onClick?: (clientX: number, clientY: number) => void;
  onRightClick?: (clientX: number, clientY: number) => void;
  onHover?: (clientX: number, clientY: number, ground: THREE.Vector3 | null) => void;
  onHoverEnd?: () => void;
}

export interface AutoPanConfig {
  enabled: boolean;
  centerX: number;
  centerZ: number;
  radiusX: number;
  radiusZ: number;
  speed: number;
  viewHeight: number;
}

const PAN_KEYS = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

/**
 * Smooth orthographic camera rig: WASD/arrow pan, 1:1 RMB/MMB ground drag,
 * exponential wheel zoom (14–44u frustum height) clamped to map bounds,
 * recenter on R and damped shake trauma for combat impacts.
 */
export class CameraController {
  private engine: Engine;
  private dom: HTMLElement;
  private hvBounds: MapDefinition['hvBounds'];
  private homeX: number;
  private homeZ: number;
  private homeViewHeight: number;
  private callbacks: CameraCallbacks;

  readonly target = new THREE.Vector3();
  readonly current = new THREE.Vector3();
  viewHeight: number;
  targetViewHeight: number;

  private keys = new Set<string>();
  private desiredVel = new THREE.Vector2();
  private vel = new THREE.Vector2();

  // Drag state
  private dragPointerId: number | null = null;
  private dragButton: number | null = null;
  private dragMoved = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private lastGround = new THREE.Vector3();
  private hasLastGround = false;

  // Left-click detection
  private leftDownX = 0;
  private leftDownY = 0;
  private leftDownTime = 0;
  private leftDownId: number | null = null;

  // Smoothing / animation
  private recentering = false;
  private recenterX = 0;
  private recenterZ = 0;
  private recenterViewHeight = 28;
  private trauma = 0;
  private shakeTime = 0;
  private elapsed = 0;
  private zoomDirty = true;

  autoPan: AutoPanConfig = {
    enabled: false,
    centerX: 0,
    centerZ: 0,
    radiusX: 2,
    radiusZ: 1.2,
    speed: 0.12,
    viewHeight: 30,
  };

  constructor(engine: Engine, dom: HTMLElement, map: MapDefinition, callbacks: CameraCallbacks = {}) {
    this.engine = engine;
    this.dom = dom;
    this.hvBounds = map.hvBounds;
    this.callbacks = callbacks;
    this.homeX = map.cameraStart.x;
    this.homeZ = map.cameraStart.z;
    this.homeViewHeight = map.cameraStart.viewHeight;
    this.viewHeight = this.homeViewHeight;
    this.targetViewHeight = this.homeViewHeight;
    this.target.set(this.homeX, 0, this.homeZ);
    this.current.copy(this.target);
    this.zoomDirty = true;

    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('pointermove', this.onPointerMove);
    dom.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('pointercancel', this.onPointerCancel);
    dom.addEventListener('pointerleave', this.onPointerLeave);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    dom.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);

    this.applyCamera();
  }

  dispose(): void {
    const dom = this.dom;
    dom.removeEventListener('pointerdown', this.onPointerDown);
    dom.removeEventListener('pointermove', this.onPointerMove);
    dom.removeEventListener('pointerup', this.onPointerUp);
    dom.removeEventListener('pointercancel', this.onPointerCancel);
    dom.removeEventListener('pointerleave', this.onPointerLeave);
    dom.removeEventListener('wheel', this.onWheel);
    dom.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.keys.clear();
    dom.classList.remove('camera-dragging');
  }

  setCallbacks(callbacks: CameraCallbacks): void {
    this.callbacks = callbacks;
  }

  get isDragging(): boolean {
    return this.dragPointerId !== null;
  }

  /** Smoothly fly back to the map's home framing. */
  recenter(viewHeight?: number): void {
    this.recentering = true;
    this.recenterX = this.homeX;
    this.recenterZ = this.homeZ;
    this.recenterViewHeight = viewHeight ?? this.homeViewHeight;
    this.autoPan.enabled = false;
  }

  /** Fly to an arbitrary point (used when switching / focusing). */
  centerOn(x: number, z: number, viewHeight?: number, instant = false): void {
    this.recentering = true;
    this.recenterX = x;
    this.recenterZ = z;
    this.recenterViewHeight = viewHeight ?? this.targetViewHeight;
    if (instant) {
      this.recentering = false;
      this.target.set(x, 0, z);
      this.current.copy(this.target);
      this.targetViewHeight = this.clampViewHeight(this.recenterViewHeight);
      this.viewHeight = this.targetViewHeight;
      this.zoomDirty = true;
      this.applyCamera();
    }
  }

  /** Whether screen shake is enabled (user setting). */
  shakeEnabled = true;

  /** Add trauma for camera micro-shake (0..1). */
  addShake(amount: number): void {
    if (!this.shakeEnabled) return;
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** Clamp the camera target inside the map's screen-aligned (h, v) rectangle. */
  private clampBounds(): void {
    const m = 0.4;
    const inv = Math.SQRT1_2;
    const h = (this.target.x + this.target.z) * inv;
    const v = (this.target.x - this.target.z) * inv;
    const hc = THREE.MathUtils.clamp(h, this.hvBounds.minH + m, this.hvBounds.maxH - m);
    const vc = THREE.MathUtils.clamp(v, this.hvBounds.minV + m, this.hvBounds.maxV - m);
    this.target.x = (hc + vc) * inv;
    this.target.z = (hc - vc) * inv;
  }

  private clampViewHeight(v: number): number {
    return THREE.MathUtils.clamp(v, MIN_VIEW_HEIGHT, MAX_VIEW_HEIGHT);
  }

  private isTypingTarget(t: EventTarget | null): boolean {
    if (!(t instanceof HTMLElement)) return false;
    const tag = t.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
  }

  private onContextMenu = (e: Event): void => {
    e.preventDefault();
  };

  private onPointerDown = (e: PointerEvent): void => {
    this.autoPan.enabled = false;
    if (e.button === 0) {
      this.leftDownX = e.clientX;
      this.leftDownY = e.clientY;
      this.leftDownTime = performance.now();
      this.leftDownId = e.pointerId;
      return;
    }
    if (e.button === 1 || e.button === 2) {
      e.preventDefault();
      this.recentering = false;
      this.dragPointerId = e.pointerId;
      this.dragButton = e.button;
      this.dragMoved = false;
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
      const ground = this.engine.groundPointFromClient(e.clientX, e.clientY);
      if (ground) {
        this.lastGround.copy(ground);
        this.hasLastGround = true;
      } else {
        this.hasLastGround = false;
      }
      try {
        this.dom.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      this.dom.classList.add('camera-dragging');
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (this.dragPointerId === e.pointerId) {
      const dx = e.clientX - this.dragStartX;
      const dy = e.clientY - this.dragStartY;
      if (Math.hypot(dx, dy) > 5) this.dragMoved = true;
      const ground = this.engine.groundPointFromClient(e.clientX, e.clientY);
      if (ground) {
        if (this.hasLastGround) {
          // Drag the terrain 1:1 with the pointer: grab point stays under cursor.
          const gx = ground.x;
          const gz = ground.z;
          this.target.x -= gx - this.lastGround.x;
          this.target.z -= gz - this.lastGround.z;
          this.clampBounds();
          this.current.x = this.target.x;
          this.current.z = this.target.z;
        }
        this.lastGround.copy(ground);
        this.hasLastGround = true;
      }
    }
    if (this.callbacks.onHover) {
      const ground = this.engine.groundPointFromClient(e.clientX, e.clientY);
      this.callbacks.onHover(e.clientX, e.clientY, ground);
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (this.leftDownId === e.pointerId && e.button === 0) {
      this.leftDownId = null;
      const moved = Math.hypot(e.clientX - this.leftDownX, e.clientY - this.leftDownY);
      const elapsed = performance.now() - this.leftDownTime;
      if (moved <= 6 && elapsed < 650) {
        this.callbacks.onClick?.(e.clientX, e.clientY);
      }
    }
    if (this.dragPointerId === e.pointerId) {
      const isRightClick = !this.dragMoved && this.dragButton === 2;
      this.endDrag(e.pointerId);
      if (isRightClick) this.callbacks.onRightClick?.(e.clientX, e.clientY);
    }
  };

  private onPointerCancel = (e: PointerEvent): void => {
    if (this.leftDownId === e.pointerId) this.leftDownId = null;
    if (this.dragPointerId === e.pointerId) this.endDrag(e.pointerId);
  };

  private endDrag(pointerId: number): void {
    this.dragPointerId = null;
    this.dragButton = null;
    this.hasLastGround = false;
    this.dom.classList.remove('camera-dragging');
    try {
      this.dom.releasePointerCapture(pointerId);
    } catch {
      /* ignore */
    }
  }

  private onPointerLeave = (): void => {
    this.callbacks.onHoverEnd?.();
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.recentering = false;
    this.autoPan.enabled = false;
    const delta = Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 140);
    const factor = Math.exp(delta * 0.00135);
    this.targetViewHeight = this.clampViewHeight(this.targetViewHeight * factor);
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.isTypingTarget(e.target)) return;
    if (PAN_KEYS.has(e.code)) {
      this.keys.add(e.code);
      this.recentering = false;
      this.autoPan.enabled = false;
      if (e.code.startsWith('Arrow')) e.preventDefault();
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onBlur = (): void => {
    this.keys.clear();
    this.desiredVel.set(0, 0);
  };

  /** Per-frame visual update (runs even while the sim is paused). */
  update(dt: number): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    this.elapsed += safeDt;

    if (this.autoPan.enabled) {
      const t = this.elapsed * this.autoPan.speed;
      this.target.x = this.autoPan.centerX + Math.sin(t) * this.autoPan.radiusX;
      this.target.z = this.autoPan.centerZ + Math.cos(t * 0.73) * this.autoPan.radiusZ;
      this.clampBounds();
      this.targetViewHeight = this.autoPan.viewHeight;
      this.recentering = false;
    }

    if (this.recentering) {
      const k = 1 - Math.exp(-5.5 * safeDt);
      this.target.x += (this.recenterX - this.target.x) * k;
      this.target.z += (this.recenterZ - this.target.z) * k;
      this.targetViewHeight += (this.recenterViewHeight - this.targetViewHeight) * k;
      if (
        Math.abs(this.target.x - this.recenterX) < 0.015 &&
        Math.abs(this.target.z - this.recenterZ) < 0.015 &&
        Math.abs(this.targetViewHeight - this.recenterViewHeight) < 0.02
      ) {
        this.recentering = false;
      }
    }

    // Keyboard panning relative to the camera's ground axes.
    let ix = 0;
    let iz = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) iz += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) iz -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) ix += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) ix -= 1;
    if (ix !== 0 || iz !== 0) {
      this.recentering = false;
      const len = Math.hypot(ix, iz);
      ix /= len;
      iz /= len;
      // Screen-right = world (+x, +z), screen-up = world (+x, -z)
      const inv = Math.SQRT1_2;
      const dirX = (ix + iz) * inv;
      const dirZ = (ix - iz) * inv;
      const panSpeed = 15.5 * (this.targetViewHeight / BASE_FRUSTUM_HEIGHT);
      this.desiredVel.set(dirX * panSpeed, dirZ * panSpeed);
    } else {
      this.desiredVel.set(0, 0);
    }
    const velK = 1 - Math.exp(-12 * safeDt);
    this.vel.x += (this.desiredVel.x - this.vel.x) * velK;
    this.vel.y += (this.desiredVel.y - this.vel.y) * velK;
    if (Math.abs(this.vel.x) > 0.001 || Math.abs(this.vel.y) > 0.001) {
      this.target.x += this.vel.x * safeDt;
      this.target.z += this.vel.y * safeDt;
      this.clampBounds();
    }

    // Smooth exponential follow for target + zoom.
    const follow = 1 - Math.exp(-10 * safeDt);
    if (!this.autoPan.enabled || Math.abs(this.current.x - this.target.x) > 0.0001) {
      this.current.x += (this.target.x - this.current.x) * follow;
    }
    this.current.y = 0;
    this.current.z += (this.target.z - this.current.z) * follow;

    this.targetViewHeight = this.clampViewHeight(this.targetViewHeight);
    const prevHeight = this.viewHeight;
    this.viewHeight += (this.targetViewHeight - this.viewHeight) * follow;
    if (Math.abs(this.viewHeight - prevHeight) > 0.00001) this.zoomDirty = true;

    // Shake decay.
    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - safeDt * 2.4);
      this.shakeTime += safeDt * 46;
    }

    this.applyCamera();
  }

  private applyCamera(): void {
    const cam = this.engine.camera;
    const shakeAmp = this.trauma * this.trauma * 0.42;
    const sx = Math.sin(this.shakeTime * 1.31 + 0.4) * shakeAmp;
    const sy = Math.sin(this.shakeTime * 1.73 + 1.9) * shakeAmp * 0.7;
    const sz = Math.cos(this.shakeTime * 1.11 + 2.3) * shakeAmp;

    cam.position.set(
      this.current.x + CAMERA_OFFSET_DIR.x * CAMERA_DISTANCE + sx,
      this.current.y + CAMERA_OFFSET_DIR.y * CAMERA_DISTANCE + sy,
      this.current.z + CAMERA_OFFSET_DIR.z * CAMERA_DISTANCE + sz,
    );
    cam.lookAt(this.current.x + sx * 0.45, 0.35, this.current.z + sz * 0.45);

    if (this.zoomDirty) {
      cam.zoom = BASE_FRUSTUM_HEIGHT / this.viewHeight;
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      this.zoomDirty = false;
    } else {
      cam.updateMatrixWorld();
    }
  }
}
