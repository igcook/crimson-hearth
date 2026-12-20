import * as THREE from 'three';
import { HDR, PALETTE } from '../data/palette';
import type {
  BuildingType,
  EnemyType,
  PropDef,
  TowerBranch,
  TowerType,
} from '../types';
import {
  createCelMaterial,
  getCelUniforms,
  type CelMaterialOptions,
  type CelUniforms,
} from './shaders/celMaterial';
import {
  createBannerGeometry,
  createBannerWindMaterial,
  createBeaconBeamMaterial,
  createCauldronBoilMaterial,
  createGroundGlowMaterial,
  createHolyAuraMaterial,
} from './shaders/vfxShaders';

/* ================================================================== */
/* Shared mesh helpers                                                */
/* ================================================================== */

export function msh(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
  sx = 1,
  sy = 1,
  sz = 1,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function fx(mesh: THREE.Mesh, layer = 1): THREE.Mesh {
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.layers.set(layer);
  return mesh;
}

/** Triangular prism (pitched roof / tent) with ridge along local Z, base on y=0. */
function createPrismGeometry(width: number, height: number, depth: number): THREE.BufferGeometry {
  const w = width / 2;
  const d = depth / 2;
  const p: number[] = [];
  const push = (...v: number[]) => p.push(...v);
  const FL = [-w, 0, d];
  const FR = [w, 0, d];
  const RL = [-w, 0, -d];
  const RR = [w, 0, -d];
  const TF = [0, height, d];
  const TB = [0, height, -d];
  // Front gable
  push(...FL, ...FR, ...TF);
  // Back gable
  push(...RR, ...RL, ...TB);
  // Left roof slope
  push(...FL, ...TF, ...TB, ...FL, ...TB, ...RL);
  // Right roof slope
  push(...FR, ...RR, ...TB, ...FR, ...TB, ...TF);
  // Bottom
  push(...RL, ...RR, ...FR, ...RL, ...FR, ...FL);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geo.computeVertexNormals();
  return geo;
}

/* ================================================================== */
/* MeshKit — per-world geometry / material cache + disposal            */
/* ================================================================== */

export class MeshKit {
  private geos = new Map<string, THREE.BufferGeometry>();
  private mats = new Map<string, THREE.Material>();
  private owned = new Set<THREE.Material | THREE.BufferGeometry>();
  private timeMats: THREE.ShaderMaterial[] = [];

  geo<T extends THREE.BufferGeometry>(key: string, factory: () => T): T {
    let g = this.geos.get(key) as T | undefined;
    if (!g) {
      g = factory();
      this.geos.set(key, g);
    }
    return g;
  }

  trackMat<T extends THREE.Material>(m: T): T {
    this.owned.add(m);
    return m;
  }

  trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.owned.add(g);
    return g;
  }

  cel(key: string, opts: CelMaterialOptions): THREE.MeshToonMaterial {
    let m = this.mats.get(key) as THREE.MeshToonMaterial | undefined;
    if (!m) {
      m = createCelMaterial(opts);
      this.mats.set(key, m);
      this.owned.add(m);
    }
    return m;
  }

  /** Per-instance cel material (e.g. enemies needing their own hit-flash uniform). */
  celInstance(opts: CelMaterialOptions): { mat: THREE.MeshToonMaterial; uniforms: CelUniforms } {
    const mat = createCelMaterial(opts);
    this.trackMat(mat);
    return { mat, uniforms: getCelUniforms(mat)! };
  }

  hdr(key: string, color: THREE.ColorRepresentation, intensity: number): THREE.MeshBasicMaterial {
    let m = this.mats.get(key) as THREE.MeshBasicMaterial | undefined;
    if (!m) {
      const c = new THREE.Color(color).multiplyScalar(intensity);
      m = new THREE.MeshBasicMaterial({ color: c });
      this.mats.set(key, m);
      this.owned.add(m);
    }
    return m;
  }

  glow(key: string, color: THREE.ColorRepresentation, intensity: number): THREE.ShaderMaterial {
    let m = this.mats.get(key) as THREE.ShaderMaterial | undefined;
    if (!m) {
      m = createGroundGlowMaterial(color, intensity);
      this.mats.set(key, m);
      this.owned.add(m);
    }
    return m;
  }

  banner(key: string, color: THREE.ColorRepresentation, accent: THREE.ColorRepresentation, seed: number): THREE.ShaderMaterial {
    let m = this.mats.get(key) as THREE.ShaderMaterial | undefined;
    if (!m) {
      m = createBannerWindMaterial(color, accent, seed);
      this.mats.set(key, m);
      this.timeMats.push(m);
      this.owned.add(m);
    }
    return m;
  }

  aura(): THREE.ShaderMaterial {
    let m = this.mats.get('holyAura') as THREE.ShaderMaterial | undefined;
    if (!m) {
      m = createHolyAuraMaterial(PALETTE.holy, PALETTE.gold);
      this.mats.set('holyAura', m);
      this.timeMats.push(m);
      this.owned.add(m);
    }
    return m;
  }

  /** Cached holy-aura ground ring shader with custom (primary, accent) colours. */
  holyAura(colorA: THREE.ColorRepresentation, colorB: THREE.ColorRepresentation): THREE.ShaderMaterial {
    const ca = new THREE.Color(colorA).getHexString();
    const cb = new THREE.Color(colorB).getHexString();
    const key = `holyAura_${ca}_${cb}`;
    let m = this.mats.get(key) as THREE.ShaderMaterial | undefined;
    if (!m) {
      m = createHolyAuraMaterial(colorA, colorB);
      this.mats.set(key, m);
      this.timeMats.push(m);
      this.owned.add(m);
    }
    return m;
  }

  boil(variant: 'crimson' | 'scarlet' | 'tar'): THREE.ShaderMaterial {
    const key = `cauldronBoil_${variant}`;
    let m = this.mats.get(key) as THREE.ShaderMaterial | undefined;
    if (!m) {
      const params =
        variant === 'scarlet'
          ? { a: '#B3200A', b: '#FFD27A', i: 3.0 }
          : variant === 'tar'
            ? { a: '#260B42', b: '#C879FF', i: 2.7 }
            : { a: '#7A0A24', b: '#FF5A6E', i: 2.8 };
      m = createCauldronBoilMaterial(params.a, params.b, params.i);
      this.mats.set(key, m);
      this.timeMats.push(m);
      this.owned.add(m);
    }
    return m;
  }

  beam(key: string, color: THREE.ColorRepresentation): THREE.ShaderMaterial {
    const fullKey = `beaconBeam_${key}`;
    let m = this.mats.get(fullKey) as THREE.ShaderMaterial | undefined;
    if (!m) {
      m = createBeaconBeamMaterial(color);
      this.mats.set(fullKey, m);
      this.timeMats.push(m);
      this.owned.add(m);
    }
    return m;
  }

  shadowMat(opacity = 0.5): THREE.MeshBasicMaterial {
    const key = `shadow_${opacity}`;
    let m = this.mats.get(key) as THREE.MeshBasicMaterial | undefined;
    if (!m) {
      m = new THREE.MeshBasicMaterial({
        color: '#030308',
        transparent: true,
        opacity,
        depthWrite: false,
      });
      this.mats.set(key, m);
      this.owned.add(m);
    }
    return m;
  }

  updateTime(t: number): void {
    for (const m of this.timeMats) {
      m.uniforms.uTime.value = t;
    }
  }

  dispose(): void {
    for (const g of this.geos.values()) g.dispose();
    for (const m of this.mats.values()) m.dispose();
    for (const o of this.owned) o.dispose();
    this.geos.clear();
    this.mats.clear();
    this.owned.clear();
    this.timeMats.length = 0;
  }
}

/* Unit primitive shortcuts (cached per kit) */
const gBox = (k: MeshKit) => k.geo('unit_box', () => new THREE.BoxGeometry(1, 1, 1));
const gSphere = (k: MeshKit) => k.geo('unit_sphere', () => new THREE.SphereGeometry(0.5, 12, 9));
const gSphereLow = (k: MeshKit) => k.geo('unit_sphere_low', () => new THREE.SphereGeometry(0.5, 7, 5));
const gOcta = (k: MeshKit) => k.geo('unit_octa', () => new THREE.OctahedronGeometry(0.5, 0));
const gCyl6 = (k: MeshKit) => k.geo('unit_cyl6', () => new THREE.CylinderGeometry(0.5, 0.5, 1, 6));
const gCyl8 = (k: MeshKit) => k.geo('unit_cyl8', () => new THREE.CylinderGeometry(0.5, 0.5, 1, 8));
const gCyl12 = (k: MeshKit) => k.geo('unit_cyl12', () => new THREE.CylinderGeometry(0.5, 0.5, 1, 12));
const gCone4 = (k: MeshKit) => k.geo('unit_cone4', () => new THREE.ConeGeometry(0.5, 1, 4));
const gCone6 = (k: MeshKit) => k.geo('unit_cone6', () => new THREE.ConeGeometry(0.5, 1, 6));
const gCone8 = (k: MeshKit) => k.geo('unit_cone8', () => new THREE.ConeGeometry(0.5, 1, 8));
const gPlaneXZ = (k: MeshKit) => k.geo('unit_plane_xz', () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));

function shadowDisc(k: MeshKit, radius: number, opacity = 0.5): THREE.Mesh {
  const m = fx(new THREE.Mesh(gPlaneXZ(k), k.shadowMat(opacity)), 1);
  m.position.y = 0.026;
  m.scale.set(radius * 2, 1, radius * 2);
  m.renderOrder = 1;
  return m;
}

function addGroundGlow(k: MeshKit, parent: THREE.Object3D, x: number, z: number, radius: number, key: string, color: string, intensity: number, y = 0.04): THREE.Mesh {
  const m = fx(new THREE.Mesh(gPlaneXZ(k), k.glow(key, color, intensity)), 1);
  m.position.set(x, y, z);
  m.scale.set(radius * 2, 1, radius * 2);
  m.renderOrder = 2;
  parent.add(m);
  return m;
}

function addBanner(
  k: MeshKit,
  parent: THREE.Object3D,
  key: string,
  x: number,
  y: number,
  z: number,
  rotY: number,
  width: number,
  height: number,
  color: string,
  accent: string,
  seed: number,
): THREE.Mesh {
  const geo = k.geo(`banner_${width}_${height}`, () => createBannerGeometry(width, height));
  const mat = k.banner(key, color, accent, seed);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.y = rotY;
  m.castShadow = true;
  parent.add(m);
  return m;
}

function addPole(k: MeshKit, parent: THREE.Object3D, x: number, z: number, height: number, mat: THREE.Material, radius = 0.045): THREE.Mesh {
  const pole = msh(gCyl6(k), mat, x, height / 2, z, radius * 2, height, radius * 2);
  parent.add(pole);
  const tip = msh(gOcta(k), k.hdr('goldTip', PALETTE.gold, HDR.gold), x, height + 0.06, z, 0.14, 0.2, 0.14);
  tip.castShadow = false;
  parent.add(tip);
  return pole;
}

/* ================================================================== */
/* Shared model helpers (instance materials, HDR pulses, shielding)    */
/* ================================================================== */

/** Per-instance cel material that also registers its uniforms for hit-flash. */
function enemyMat(k: MeshKit, flash: CelUniforms[], opts: CelMaterialOptions): THREE.MeshToonMaterial {
  const inst = k.celInstance(opts);
  flash.push(inst.uniforms);
  return inst.mat;
}

interface PulseMat {
  mat: THREE.MeshBasicMaterial;
  base: THREE.Color;
  dim: THREE.Color;
}

/** Per-instance HDR basic material so builder ticks can dim / flare it independently. */
function pulseMat(k: MeshKit, color: THREE.ColorRepresentation, intensity: number, dimFactor = 0.2): PulseMat {
  const base = new THREE.Color(color).multiplyScalar(intensity);
  const mat = k.trackMat(new THREE.MeshBasicMaterial({ color: base.clone() }));
  return { mat, base, dim: base.clone().multiplyScalar(dimFactor) };
}

/** Dim toward the ember state and apply an additive brightness multiplier without allocating. */
function setPulse(p: PulseMat, dim: number, glow = 1): void {
  p.mat.color.copy(p.base).lerp(p.dim, dim).multiplyScalar(glow);
}

function smoothRange(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function lerpAngle(cur: number, target: number, k: number): number {
  let d = target - cur;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return cur + d * k;
}

const _zAxis = new THREE.Vector3(0, 0, 1);
const _barDir = new THREE.Vector3();

/** Orient a unit box mesh (gBox) as a bar between two points in the mesh's parent space. */
function setBar(mesh: THREE.Mesh, ax: number, ay: number, az: number, bx: number, by: number, bz: number, thickX: number, thickY: number): void {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const len = Math.hypot(dx, dy, dz) || 1e-4;
  mesh.position.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
  _barDir.set(dx / len, dy / len, dz / len);
  mesh.quaternion.setFromUnitVectors(_zAxis, _barDir);
  mesh.scale.set(thickX, thickY, len);
}

/** Additive fresnel absorb-shield bubble (Paladin / Dawnbringer Seraph). Layer 1, transparent, no depth write. */
function createAbsorbShieldMaterial(color: THREE.ColorRepresentation = '#FFE07A', accent: THREE.ColorRepresentation = '#FFF8DC'): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uPower: { value: 1 },
      uColor: { value: new THREE.Color(color) },
      uAccent: { value: new THREE.Color(accent) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying vec3 vPos;
      void main() {
        vPos = position;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uPower;
      uniform vec3 uColor;
      uniform vec3 uAccent;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying vec3 vPos;
      void main() {
        float ndv = abs(dot(normalize(vNormalV), normalize(vViewDir)));
        float fres = pow(1.0 - ndv, 2.4);
        vec3 p = normalize(vPos);
        float a = atan(p.z, p.x);
        float bands = smoothstep(0.86, 0.995, sin(p.y * 9.0 - uTime * 1.5) * 0.5 + 0.5);
        float runes = smoothstep(0.9, 0.998, sin(a * 6.0 + uTime * 0.8) * sin(p.y * 14.0 + uTime * 0.6) * 0.5 + 0.5);
        float pulse = 0.8 + 0.2 * sin(uTime * 3.1 + p.y * 3.0);
        float v = (0.07 + fres * 1.15 + bands * 0.16 + runes * 0.26) * pulse * uPower;
        vec3 col = mix(uColor, uAccent, clamp(fres * 0.6 + runes * 0.45, 0.0, 1.0));
        float alpha = clamp(v * 0.62, 0.0, 1.0);
        gl_FragColor = vec4(col * (0.65 + fres * 1.7) * pulse * 1.25, alpha);
      }
    `,
  });
}

/* ================================================================== */
/* Enemies                                                             */
/* ================================================================== */

export interface EnemyView {
  group: THREE.Group;
  bob: THREE.Group;
  flashUniforms: CelUniforms[];
  flameTip?: THREE.Object3D;
  auraMesh?: THREE.Mesh;
  /** Optional absorb-shield bubble (Templar Paladin) toggled by sceneSync. */
  shieldMesh?: THREE.Mesh;
  /** Optional glowing weapon / censer tip used for ambient sparks. */
  glowTip?: THREE.Object3D;
  tick(time: number, dt: number): void;
}

function buildEnemyLegacy(k: MeshKit, type: EnemyType): EnemyView {
  const group = new THREE.Group();
  const bob = new THREE.Group();
  group.add(bob);
  const flashUniforms: CelUniforms[] = [];
  let flameTip: THREE.Object3D | undefined;

  const tickFns: ((time: number, dt: number) => void)[] = [];

  if (type === 'militia') {
    const A = k.celInstance({ color: PALETTE.peasantBrown, rimColor: '#E8C9A8', rimStrength: 0.22 });
    const B = k.celInstance({ color: PALETTE.skin, rimColor: '#FFD9C0', rimStrength: 0.25 });
    flashUniforms.push(A.uniforms, B.uniforms);
    const wood = k.cel('woodLight', { color: PALETTE.woodLight, rimColor: '#FFD9A8', rimStrength: 0.15 });
    const iron = k.cel('iron', { color: '#2A2C38', rimColor: '#A8B4D8', rimStrength: 0.25 });
    const cloakGeo = k.geo('militia_cloak', () => new THREE.CylinderGeometry(0.11, 0.34, 0.75, 7));
    bob.add(msh(cloakGeo, A.mat, 0, 0.375, 0));
    // belt / shoulders
    bob.add(msh(gCyl8(k), k.cel('peasantBelt', { color: '#2A1D1A', rimStrength: 0.15 }), 0, 0.52, 0, 0.42, 0.07, 0.42));
    bob.add(msh(gSphere(k), B.mat, 0, 0.86, 0.01, 0.3, 0.3, 0.3));
    bob.add(msh(gCone6(k), A.mat, 0, 1.0, -0.01, 0.34, 0.2, 0.34, 0.1));
    // arms
    bob.add(msh(gBox(k), A.mat, -0.26, 0.63, 0.05, 0.1, 0.32, 0.12, 0, 0, -0.45));
    bob.add(msh(gBox(k), A.mat, 0.27, 0.64, 0.07, 0.1, 0.32, 0.12, 0, 0, 0.5));
    // pitchfork on right
    const fork = new THREE.Group();
    fork.position.set(0.37, 0.0, 0.1);
    fork.rotation.z = -0.1;
    fork.add(msh(gBox(k), wood, 0, 0.55, 0, 0.04, 1.05, 0.04));
    fork.add(msh(gBox(k), iron, 0, 1.05, 0, 0.22, 0.045, 0.045));
    for (const tx of [-0.09, 0, 0.09]) {
      fork.add(msh(gBox(k), iron, tx, 1.13, 0, 0.035, 0.17, 0.035));
    }
    bob.add(fork);
    group.add(shadowDisc(k, 0.38, 0.5));
    tickFns.push((t) => {
      bob.position.y = Math.abs(Math.sin(t * 11)) * 0.12;
      bob.rotation.z = Math.sin(t * 11) * 0.14;
    });
  } else if (type === 'torchbearer') {
    const A = k.celInstance({ color: PALETTE.humanRust, rimColor: '#FFB37A', rimStrength: 0.32 });
    const B = k.celInstance({ color: PALETTE.skin, rimColor: '#FFD9C0', rimStrength: 0.25 });
    flashUniforms.push(A.uniforms, B.uniforms);
    const scarf = k.cel('scarf', { color: '#D8A048', rimColor: '#FFE0A0', rimStrength: 0.3 });
    const coatGeo = k.geo('torch_coat', () => new THREE.CylinderGeometry(0.12, 0.31, 0.82, 7));
    const coat = msh(coatGeo, A.mat, 0, 0.43, 0.03, 1, 1, 1, 0.2);
    bob.add(coat);
    bob.add(msh(gSphere(k), B.mat, 0, 0.9, 0.18, 0.28, 0.28, 0.28));
    const ring = msh(k.geo('torch_scarfRing', () => new THREE.TorusGeometry(0.155, 0.05, 5, 10)), scarf, 0, 0.79, 0.13, 1, 1, 1, Math.PI / 2 + 0.2);
    bob.add(ring);
    bob.add(msh(gBox(k), scarf, -0.06, 0.68, -0.16, 0.1, 0.32, 0.05, -0.45, 0, 0.3));
    // outstretched right arm
    bob.add(msh(gBox(k), A.mat, 0.24, 0.75, 0.1, 0.095, 0.36, 0.1, 0, 0, -1.05));
    bob.add(msh(gSphere(k), B.mat, 0.43, 0.86, 0.12, 0.14, 0.14, 0.14));
    // torch
    const torch = new THREE.Group();
    torch.position.set(0.45, 0.87, 0.12);
    torch.rotation.z = -0.32;
    torch.add(msh(gCyl6(k), k.cel('woodDark', { color: PALETTE.woodDark, rimStrength: 0.15 }), 0, 0.27, 0, 0.09, 0.56, 0.09));
    const flame = msh(gOcta(k), k.hdr('torch', PALETTE.torch, HDR.torch), 0, 0.66, 0, 0.25, 0.36, 0.25);
    flame.castShadow = false;
    torch.add(flame);
    const flameCore = msh(gOcta(k), k.hdr('torchCore', PALETTE.torchBright, HDR.torchBright), 0, 0.62, 0, 0.13, 0.2, 0.13);
    flameCore.castShadow = false;
    torch.add(flameCore);
    const tip = new THREE.Object3D();
    tip.position.set(0, 0.72, 0);
    torch.add(tip);
    flameTip = tip;
    bob.add(torch);
    // orange glow pool beneath the runner
    const glow = fx(new THREE.Mesh(gPlaneXZ(k), k.glow('torchGroundGlow', PALETTE.torch, 0.95)), 1);
    glow.position.y = 0.035;
    glow.scale.set(2.5, 1, 2.5);
    glow.renderOrder = 2;
    group.add(glow);
    group.add(shadowDisc(k, 0.32, 0.45));
    tickFns.push((t) => {
      const s = Math.abs(Math.sin(t * 16));
      bob.position.y = s * 0.16;
      bob.rotation.x = 0.07;
      bob.rotation.z = Math.sin(t * 16) * 0.08;
      flame.rotation.y = t * 5.2;
      flame.rotation.x = Math.sin(t * 9.0) * 0.2;
      const fs = 0.9 + 0.18 * Math.sin(t * 21.0) + 0.08 * Math.sin(t * 37.0);
      flame.scale.set(0.25 * fs, 0.36 * (1.85 - fs) * 0.7 + 0.2, 0.25 * fs);
      flameCore.rotation.y = -t * 7.0;
    });
  } else if (type === 'knight') {
    const A = k.celInstance({ color: PALETTE.silver, rimColor: '#FFFFFF', rimStrength: 0.62 });
    const B = k.celInstance({ color: PALETTE.silverShade, rimColor: '#D6E2F0', rimStrength: 0.42 });
    flashUniforms.push(A.uniforms, B.uniforms);
    const dark = k.cel('knightDark', { color: '#1A1C26', rimColor: '#A8B4D8', rimStrength: 0.2 });
    const trim = k.cel('goldTrim', { color: PALETTE.goldAntique, rimColor: '#FFE8A8', rimStrength: 0.35 });
    const plume = k.cel('knightPlume', { color: '#B22A3A', rimColor: '#FF7A8A', rimStrength: 0.3 });
    // torso + waist
    bob.add(msh(gBox(k), A.mat, 0, 0.93, 0, 0.56, 0.62, 0.36));
    bob.add(msh(gBox(k), B.mat, 0, 0.64, 0, 0.44, 0.14, 0.33));
    bob.add(msh(gBox(k), A.mat, 0, 1.02, 0.2, 0.34, 0.3, 0.07));
    // tassets
    bob.add(msh(gBox(k), B.mat, -0.2, 0.5, 0.02, 0.22, 0.26, 0.3, 0, 0, -0.18));
    bob.add(msh(gBox(k), B.mat, 0.2, 0.5, 0.02, 0.22, 0.26, 0.3, 0, 0, 0.18));
    // legs
    bob.add(msh(gBox(k), dark, -0.15, 0.2, 0, 0.2, 0.38, 0.25));
    bob.add(msh(gBox(k), dark, 0.15, 0.2, 0, 0.2, 0.38, 0.25));
    // pauldrons
    bob.add(msh(gSphere(k), A.mat, -0.38, 1.21, 0, 0.36, 0.28, 0.38));
    bob.add(msh(gSphere(k), A.mat, 0.38, 1.21, 0, 0.36, 0.28, 0.38));
    // helmet
    bob.add(msh(k.geo('knight_helm', () => new THREE.CylinderGeometry(0.19, 0.22, 0.32, 8)), A.mat, 0, 1.42, 0));
    bob.add(msh(gBox(k), dark, 0, 1.43, 0.18, 0.28, 0.055, 0.07));
    bob.add(msh(gBox(k), dark, 0, 1.52, 0.2, 0.05, 0.16, 0.05));
    bob.add(msh(gBox(k), plume, 0, 1.66, -0.04, 0.07, 0.2, 0.36, -0.2));
    // tower shield (left)
    const shield = new THREE.Group();
    shield.position.set(-0.47, 0.88, 0.18);
    shield.rotation.y = -0.42;
    const hexGeo = k.geo('knight_shield', () => new THREE.CylinderGeometry(0.44, 0.44, 0.09, 6));
    const plate = msh(hexGeo, A.mat, 0, 0, 0, 0.78, 1, 1.04, Math.PI / 2);
    shield.add(plate);
    const plate2 = msh(hexGeo, B.mat, 0, 0, 0.055, 0.56, 0.3, 0.74, Math.PI / 2);
    shield.add(plate2);
    shield.add(msh(gOcta(k), trim, 0, 0, 0.11, 0.18, 0.24, 0.07));
    bob.add(shield);
    // broadsword (right)
    const sword = new THREE.Group();
    sword.position.set(0.45, 0.72, 0.2);
    sword.rotation.z = -0.28;
    sword.add(msh(gBox(k), B.mat, 0, 0.48, 0, 0.1, 0.86, 0.04));
    sword.add(msh(gBox(k), trim, 0, 0.06, 0, 0.3, 0.06, 0.08));
    sword.add(msh(gCyl6(k), dark, 0, -0.1, 0, 0.07, 0.24, 0.07));
    sword.add(msh(gOcta(k), trim, 0, -0.24, 0, 0.12, 0.12, 0.08));
    bob.add(sword);
    bob.add(msh(gBox(k), A.mat, 0.4, 0.9, 0.06, 0.14, 0.34, 0.16, 0, 0, -0.35));
    group.add(shadowDisc(k, 0.52, 0.55));
    tickFns.push((t) => {
      bob.position.y = Math.abs(Math.sin(t * 7)) * 0.07;
      bob.rotation.z = Math.sin(t * 7) * 0.035;
      bob.rotation.x = 0.02;
    });
  } else {
    // Witch Hunter
    const A = k.celInstance({ color: PALETTE.hunterCharcoal, rimColor: '#FFE7A0', rimStrength: 0.34 });
    const B = k.celInstance({ color: PALETTE.skinShade, rimColor: '#FFE7C0', rimStrength: 0.18 });
    flashUniforms.push(A.uniforms, B.uniforms);
    const hat = k.cel('hunterHat', { color: PALETTE.hunterHat, rimColor: '#FFE7A0', rimStrength: 0.22 });
    const gold = k.cel('hunterGold', { color: '#B88A32', rimColor: '#FFF0A8', rimStrength: 0.45 });
    const coatGeo = k.geo('hunter_coat', () => new THREE.CylinderGeometry(0.16, 0.42, 1.05, 7));
    bob.add(msh(coatGeo, A.mat, 0, 0.525, 0));
    bob.add(msh(gCyl8(k), A.mat, 0, 0.99, 0, 0.52, 0.16, 0.36));
    bob.add(msh(gSphere(k), B.mat, 0, 1.16, 0.03, 0.28, 0.3, 0.28));
    // wide-brimmed conical hat
    bob.add(msh(gCyl12(k), hat, 0, 1.32, 0, 1.04, 0.055, 1.04));
    bob.add(msh(k.geo('hunter_hatCone', () => new THREE.ConeGeometry(0.29, 0.48, 9)), hat, 0, 1.56, 0, 1, 1, 1, 0.06, 0.2, 0.04));
    bob.add(msh(gCyl12(k), gold, 0, 1.37, 0, 0.5, 0.05, 0.5));
    // arms
    bob.add(msh(gBox(k), A.mat, -0.26, 0.86, 0.03, 0.1, 0.42, 0.13, 0, 0, -0.3));
    bob.add(msh(gBox(k), A.mat, 0.3, 0.92, 0.12, 0.1, 0.38, 0.12, 0, 0, -0.88));
    // censer rod + swinging golden censer
    bob.add(msh(gBox(k), gold, 0.42, 1.1, 0.13, 0.035, 0.56, 0.035, 0, 0, -1.12));
    const censerPivot = new THREE.Group();
    censerPivot.position.set(0.66, 1.2, 0.13);
    censerPivot.add(msh(gBox(k), gold, 0, -0.16, 0, 0.025, 0.32, 0.025));
    const censer = msh(gOcta(k), k.hdr('holyCenser', PALETTE.gold, HDR.holy), 0, -0.4, 0, 0.24, 0.32, 0.24);
    censer.castShadow = false;
    censerPivot.add(censer);
    const censerCore = msh(gOcta(k), k.hdr('holyCenserCore', PALETTE.holy, HDR.holy), 0, -0.4, 0, 0.12, 0.16, 0.12);
    censerCore.castShadow = false;
    censerPivot.add(censerCore);
    bob.add(censerPivot);
    // rotating holy aura ground ring
    const auraGeo = k.geo('holy_aura_quad', () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
    const auraMesh = fx(new THREE.Mesh(auraGeo, k.aura()), 1);
    const auraSize = 4.8 * 2 * 1.12;
    auraMesh.scale.set(auraSize, 2, auraSize);
    auraMesh.position.y = 0.062;
    auraMesh.renderOrder = 3;
    group.add(auraMesh);
    group.add(shadowDisc(k, 0.46, 0.5));
    tickFns.push((t) => {
      bob.position.y = Math.sin(t * 3) * 0.028;
      bob.rotation.z = Math.sin(t * 2.1) * 0.035;
      bob.rotation.y = Math.sin(t * 1.7) * 0.05;
      censerPivot.rotation.x = Math.sin(t * 5) * 0.58;
      censer.rotation.y = t * 1.8;
      censerCore.rotation.y = -t * 2.2;
    });
    return {
      group,
      bob,
      flashUniforms,
      auraMesh,
      tick: (time, dt) => {
        for (const fn of tickFns) fn(time, dt);
      },
    };
  }

  return {
    group,
    bob,
    flashUniforms,
    flameTip,
    tick: (time, dt) => {
      for (const fn of tickFns) fn(time, dt);
    },
  };
}

/* ---------------- New figurines (Studio Edition) ---------------- */

function buildCrossbowman(k: MeshKit): EnemyView {
  const group = new THREE.Group();
  const bob = new THREE.Group();
  group.add(bob);
  const flash: CelUniforms[] = [];
  const leather = enemyMat(k, flash, { color: '#6B4A32', rimColor: '#FFC27A', rimStrength: 0.28 });
  const cloth = enemyMat(k, flash, { color: '#8A2E2A', rimColor: '#FFB07A', rimStrength: 0.26 });
  const skin = enemyMat(k, flash, { color: PALETTE.skin, rimColor: '#FFD9C0', rimStrength: 0.22 });
  const wood = k.cel('crossbowWood', { color: '#7A5235', rimColor: '#FFD9A8', rimStrength: 0.24, pattern: 'wood', patternScale: 2.2 });
  const iron = k.cel('iron', { color: '#20212C', rimColor: '#A8B4D8', rimStrength: 0.32 });
  const dark = k.cel('hunterLeatherDark', { color: '#2A1E1C', rimColor: '#C89A6A', rimStrength: 0.2 });
  const plume = k.cel('crossbowPlume', { color: '#E0A45C', rimColor: '#FFE0A8', rimStrength: 0.4 });
  const steel = k.cel('crossbowSteel', { color: '#8E9AB4', rimColor: '#FFFFFF', rimStrength: 0.45 });
  const gold = k.cel('goldTrim', { color: PALETTE.goldAntique, rimColor: '#FFE8A8', rimStrength: 0.35 });

  // legs + boots
  for (const s of [-1, 1]) {
    bob.add(msh(gBox(k), leather, s * 0.12, 0.26, 0, 0.15, 0.44, 0.17));
    bob.add(msh(gBox(k), dark, s * 0.12, 0.07, 0.04, 0.17, 0.14, 0.27));
  }
  // jerkin skirt, torso, bandolier strap
  bob.add(msh(k.geo('crossbow_skirt', () => new THREE.CylinderGeometry(0.17, 0.29, 0.32, 7)), leather, 0, 0.58, 0));
  bob.add(msh(gBox(k), leather, 0, 0.9, 0, 0.42, 0.42, 0.28));
  bob.add(msh(gBox(k), dark, 0, 0.92, 0.02, 0.065, 0.5, 0.31, 0, 0, 0.62));
  bob.add(msh(gCyl8(k), dark, 0, 0.7, 0.01, 0.46, 0.065, 0.36));
  bob.add(msh(gBox(k), gold, 0, 0.7, 0.175, 0.1, 0.08, 0.03));
  // tabard front & back with gold hem
  bob.add(msh(gBox(k), cloth, 0, 0.62, 0.185, 0.25, 0.54, 0.04, -0.06));
  bob.add(msh(gBox(k), gold, 0, 0.42, 0.205, 0.27, 0.055, 0.045, -0.06));
  bob.add(msh(gBox(k), cloth, 0, 0.66, -0.16, 0.24, 0.48, 0.04, 0.06));
  // shoulder pads
  for (const s of [-1, 1]) bob.add(msh(gSphere(k), leather, s * 0.25, 1.08, 0.01, 0.22, 0.2, 0.24));
  // head + plumed cap
  const head = new THREE.Group();
  head.position.set(0, 1.26, 0.02);
  head.add(msh(gSphere(k), skin, 0, 0, 0, 0.28, 0.3, 0.28));
  head.add(msh(gBox(k), dark, -0.06, 0.03, 0.145, 0.045, 0.03, 0.03));
  head.add(msh(gBox(k), dark, 0.06, 0.03, 0.145, 0.045, 0.03, 0.03));
  head.add(msh(k.geo('crossbow_cap', () => new THREE.CylinderGeometry(0.16, 0.2, 0.17, 8)), leather, 0, 0.17, -0.01));
  head.add(msh(gCyl12(k), leather, 0, 0.1, -0.02, 0.56, 0.045, 0.56, 0.14));
  const feather = msh(gCone6(k), plume, 0.08, 0.32, -0.14, 0.085, 0.36, 0.14, -0.95, 0, -0.42);
  head.add(feather);
  head.add(msh(gOcta(k), gold, 0.055, 0.14, 0.08, 0.07, 0.08, 0.05));
  bob.add(head);
  // quiver on back with fletched bolts
  const quiver = new THREE.Group();
  quiver.position.set(0.12, 0.95, -0.2);
  quiver.rotation.set(-0.12, 0, 0.34);
  quiver.add(msh(gCyl8(k), dark, 0, 0, 0, 0.17, 0.52, 0.15));
  quiver.add(msh(gCyl8(k), leather, 0, 0.26, 0, 0.19, 0.05, 0.17));
  for (let i = 0; i < 3; i++) {
    const fx0 = -0.05 + i * 0.05;
    const fz0 = (i % 2) * 0.03 - 0.015;
    quiver.add(msh(gCyl6(k), wood, fx0, 0.4, fz0, 0.028, 0.28, 0.028));
    quiver.add(msh(gCone6(k), i === 1 ? cloth : plume, fx0, 0.55, fz0, 0.075, 0.13, 0.075));
  }
  bob.add(quiver);
  // arms (left support, right trigger)
  bob.add(msh(gBox(k), leather, -0.22, 0.92, 0.13, 0.11, 0.36, 0.12, -0.95, 0, 0.16));
  bob.add(msh(gBox(k), leather, 0.23, 0.92, 0.1, 0.11, 0.36, 0.12, -0.82, 0, -0.2));
  // crossbow group (hands + weapon move together for the periodic aim twitch)
  const bow = new THREE.Group();
  bow.position.set(0.1, 0.9, 0.22);
  bow.add(msh(gBox(k), wood, 0, 0, 0.1, 0.075, 0.08, 0.62));
  bow.add(msh(gBox(k), dark, 0, -0.01, -0.23, 0.095, 0.12, 0.16));
  bow.add(msh(gBox(k), dark, 0, -0.03, 0.16, 0.085, 0.1, 0.14));
  bow.add(msh(gBox(k), iron, 0, 0, 0.4, 0.11, 0.1, 0.07));
  for (const s of [-1, 1]) {
    bow.add(msh(gBox(k), steel, s * 0.19, 0, 0.34, 0.42, 0.045, 0.06, 0, s * 0.34, 0));
    bow.add(msh(gBox(k), wood, s * 0.39, 0, 0.275, 0.06, 0.055, 0.07));
  }
  const stringL = msh(gBox(k), dark, 0, 0, 0, 0.018, 0.018, 0.4);
  const stringR = msh(gBox(k), dark, 0, 0, 0, 0.018, 0.018, 0.4);
  bow.add(stringL, stringR);
  const bolt = new THREE.Group();
  bolt.add(msh(gCyl6(k), wood, 0, 0, 0.28, 0.03, 0.72, 0.03, Math.PI / 2));
  bolt.add(msh(gCone6(k), steel, 0, 0, 0.7, 0.075, 0.16, 0.075, Math.PI / 2));
  bolt.add(msh(gBox(k), cloth, 0, 0.035, 0, 0.085, 0.02, 0.14, 0, 0, 0.5));
  bolt.add(msh(gBox(k), cloth, 0, -0.02, 0, 0.085, 0.02, 0.14, 0, 0, -0.5));
  bolt.position.y = 0.07;
  bow.add(bolt);
  bow.add(msh(gSphere(k), skin, 0, -0.05, 0.2, 0.13, 0.12, 0.13));
  bow.add(msh(gSphere(k), skin, 0, -0.03, -0.08, 0.12, 0.12, 0.12));
  bob.add(bow);
  group.add(shadowDisc(k, 0.42, 0.5));

  return {
    group,
    bob,
    flashUniforms: flash,
    tick: (t) => {
      const p = (t % 5.5) / 5.5;
      const aim = smoothRange(0.66, 0.8, p) * (1 - smoothRange(0.9, 1.0, p));
      const dp = (p - 0.86) / 0.026;
      const shot = Math.exp(-dp * dp);
      bob.position.y = Math.abs(Math.sin(t * 10.5)) * 0.09;
      bob.rotation.z = Math.sin(t * 10.5) * 0.055 - aim * 0.04;
      bob.rotation.x = 0.04 + aim * 0.055;
      head.rotation.y = Math.sin(t * 2.1) * 0.12;
      feather.rotation.z = -0.42 + Math.sin(t * 11.3) * 0.14;
      quiver.rotation.z = 0.34 + Math.sin(t * 10.5 + 0.6) * 0.045;
      bow.position.set(0.1 - aim * 0.09, 0.9 + aim * 0.09 - shot * 0.015, 0.22 + aim * 0.02 - shot * 0.055);
      bow.rotation.x = -aim * 0.14 + shot * 0.11;
      bow.rotation.z = shot * 0.05;
      const draw = aim * (1 - shot);
      const nockZ = 0.05 - draw * 0.25 + shot * 0.05;
      setBar(stringL, -0.37, 0, 0.28, 0, 0, nockZ, 0.018, 0.018);
      setBar(stringR, 0.37, 0, 0.28, 0, 0, nockZ, 0.018, 0.018);
      bolt.position.z = nockZ - 0.05;
      bolt.visible = shot < 0.4;
    },
  };
}

function buildZealot(k: MeshKit): EnemyView {
  const group = new THREE.Group();
  const bob = new THREE.Group();
  group.add(bob);
  const flash: CelUniforms[] = [];
  const skin = enemyMat(k, flash, { color: '#C79E86', rimColor: '#FF7A8A', rimStrength: 0.3 });
  const rag = enemyMat(k, flash, { color: '#43283A', rimColor: '#FF5A7A', rimStrength: 0.36 });
  const hood = enemyMat(k, flash, { color: '#2C1B28', rimColor: '#FF5A7A', rimStrength: 0.32 });
  const wrap = enemyMat(k, flash, { color: '#6E5A52', rimColor: '#FFD0B8', rimStrength: 0.18 });
  const wood = k.cel('zealotHandle', { color: '#5A3A28', rimColor: '#FFB07A', rimStrength: 0.22, pattern: 'wood', patternScale: 2.4 });
  const iron = k.cel('zealotIron', { color: '#24202A', rimColor: '#FF8A9A', rimStrength: 0.42 });
  const blood = k.hdr('zealotBlood', PALETTE.crimson, 2.8);

  // legs (wrapped rags) + bare feet
  for (const s of [-1, 1]) {
    bob.add(msh(gBox(k), wrap, s * 0.11, 0.25, 0, 0.15, 0.46, 0.17));
    bob.add(msh(gBox(k), skin, s * 0.11, 0.045, 0.05, 0.15, 0.1, 0.25));
  }
  // tattered waist strips (flutter independently)
  const stripGeo = k.geo('zealot_strip', () => new THREE.ConeGeometry(0.5, 1, 4));
  const stripData: { mesh: THREE.Mesh; a: number; i: number }[] = [];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.2;
    const len = 0.34 + (i % 3) * 0.06;
    const st = msh(stripGeo, i % 2 === 0 ? rag : hood, Math.cos(a) * 0.2, 0.47 - len * 0.44, Math.sin(a) * 0.19, 0.15, len, 0.075, Math.PI, 0, 0);
    bob.add(st);
    stripData.push({ mesh: st, a, i });
  }
  // dark loincloth + rope belt over the tattered waist strips
  bob.add(msh(gBox(k), hood, 0, 0.5, 0.16, 0.22, 0.34, 0.05, -0.06));
  bob.add(msh(gCyl8(k), wrap, 0, 0.68, 0, 0.46, 0.07, 0.33));
  // bare torso with lean rib / ab definition
  bob.add(msh(gBox(k), skin, 0, 0.88, 0, 0.4, 0.46, 0.26));
  for (const s of [-1, 1]) {
    bob.add(msh(gSphere(k), skin, s * 0.095, 0.965, 0.132, 0.18, 0.1, 0.07));
    bob.add(msh(gBox(k), wrap, 0, 0.82, 0.132, 0.14, 0.05, 0.03));
  }
  for (const s of [-1, 1]) {
    bob.add(msh(gBox(k), skin, s * 0.06, 0.73, 0.136, 0.085, 0.075, 0.045));
    bob.add(msh(gBox(k), skin, s * 0.06, 0.64, 0.136, 0.085, 0.07, 0.045));
  }
  // bandage straps wrapping the torso
  bob.add(msh(gBox(k), wrap, 0, 0.9, 0.005, 0.52, 0.065, 0.3, 0, 0, 0.58));
  bob.add(msh(gBox(k), wrap, 0, 0.78, 0.005, 0.5, 0.06, 0.295, 0, 0, -0.5));
  // glowing penance charm dangling from the neck
  const charm = msh(gOcta(k), blood, 0, 1.05, 0.16, 0.075, 0.11, 0.05);
  charm.castShadow = false;
  bob.add(charm);

  // hooded head
  bob.add(msh(gSphere(k), hood, 0, 1.32, -0.02, 0.36, 0.36, 0.36));
  bob.add(msh(gCone6(k), hood, 0.02, 1.47, -0.15, 0.3, 0.42, 0.34, -0.8));
  bob.add(msh(gSphere(k), skin, 0, 1.25, 0.075, 0.27, 0.29, 0.25));
  bob.add(msh(gBox(k), wrap, 0, 1.145, 0.175, 0.19, 0.055, 0.05));
  for (const s of [-1, 1]) {
    const eye = msh(gOcta(k), blood, s * 0.06, 1.275, 0.195, 0.05, 0.034, 0.03);
    eye.castShadow = false;
    bob.add(eye);
  }

  // twin flails (each swings on its own arm pivot)
  interface FlailRig { arm: THREE.Group; flail: THREE.Group; side: number; }
  const rigs: FlailRig[] = [];
  const linkGeo = k.geo('zealot_link', () => new THREE.TorusGeometry(0.045, 0.017, 5, 8));
  for (const s of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(s * 0.24, 1.06, 0.02);
    arm.add(msh(gBox(k), skin, s * 0.17, 0, 0, 0.34, 0.105, 0.11));
    arm.add(msh(gBox(k), wrap, s * 0.27, 0, 0, 0.1, 0.115, 0.12));
    arm.add(msh(gSphere(k), skin, s * 0.35, 0, 0, 0.13, 0.13, 0.13));
    const flail = new THREE.Group();
    flail.position.set(s * 0.36, 0, 0);
    flail.add(msh(gCyl6(k), wood, 0, -0.04, 0, 0.055, 0.36, 0.055));
    flail.add(msh(gCyl6(k), iron, 0, 0.14, 0, 0.07, 0.05, 0.07));
    for (let c = 0; c < 4; c++) {
      const link = msh(linkGeo, iron, (c % 2) * 0.014 - 0.007, -0.27 - c * 0.075, 0, 1, 1, 1, c % 2 === 0 ? 0 : Math.PI / 2, c % 2 === 0 ? 0 : Math.PI / 2, 0);
      flail.add(link);
    }
    const ball = new THREE.Group();
    ball.position.set(0, -0.64, 0);
    ball.add(msh(gOcta(k), iron, 0, 0, 0, 0.2, 0.22, 0.2));
    for (let sp = 0; sp < 5; sp++) {
      const a = (sp / 5) * Math.PI * 2;
      ball.add(msh(gCone6(k), iron, Math.cos(a) * 0.12, 0, Math.sin(a) * 0.12, 0.06, 0.16, 0.06, Math.sin(a) * 1.2, 0, -Math.cos(a) * 1.2));
    }
    const glint = msh(gOcta(k), blood, 0, 0, 0, 0.08, 0.1, 0.08);
    glint.castShadow = false;
    ball.add(glint);
    flail.add(ball);
    arm.add(flail);
    bob.add(arm);
    rigs.push({ arm, flail, side: s });
  }
  group.add(shadowDisc(k, 0.42, 0.48));

  return {
    group,
    bob,
    flashUniforms: flash,
    tick: (t) => {
      const w = t * 11.5;
      bob.position.y = Math.abs(Math.sin(t * 15.5)) * 0.2;
      bob.rotation.x = 0.15 + Math.sin(t * 7.75) * 0.045;
      bob.rotation.z = Math.sin(t * 7.75) * 0.13;
      bob.rotation.y = Math.sin(t * 7.75) * 0.1;
      for (const r of rigs) {
        const ph = r.side > 0 ? 0 : Math.PI * 0.85;
        r.arm.rotation.x = -0.25 + Math.sin(w + ph) * 1.0;
        r.arm.rotation.z = r.side * (0.16 + Math.cos(w + ph) * 0.34);
        r.arm.rotation.y = r.side * -0.22;
        r.flail.rotation.x = Math.sin(w + ph - 0.85) * 1.2 + 0.35;
        r.flail.rotation.z = Math.cos(w + ph - 0.85) * 0.55;
      }
      for (const sd of stripData) {
        sd.mesh.rotation.x = Math.PI - 0.1 + Math.cos(sd.a) * 0.16 + Math.sin(t * 19 + sd.i * 1.3) * 0.26;
        sd.mesh.rotation.z = Math.sin(sd.a) * 0.14 + Math.sin(t * 15 + sd.i) * 0.12;
        sd.mesh.rotation.y = -sd.a;
      }
    },
  };
}

function buildCleric(k: MeshKit): EnemyView {
  const group = new THREE.Group();
  const bob = new THREE.Group();
  group.add(bob);
  const flash: CelUniforms[] = [];
  const robe = enemyMat(k, flash, { color: '#D9D2C0', rimColor: '#FFE9A8', rimStrength: 0.3 });
  const gild = enemyMat(k, flash, { color: '#C9A24D', rimColor: '#FFF0A8', rimStrength: 0.42 });
  const skin = enemyMat(k, flash, { color: PALETTE.skinShade, rimColor: '#FFE9C8', rimStrength: 0.22 });
  const gold = k.cel('goldTrim', { color: PALETTE.goldAntique, rimColor: '#FFE8A8', rimStrength: 0.35 });
  const dark = k.cel('hunterLeatherDark', { color: '#2A1E1C', rimColor: '#C89A6A', rimStrength: 0.2 });
  const beard = k.cel('clericBeard', { color: '#E6E0D2', rimColor: '#FFF6D8', rimStrength: 0.3 });
  const staffMat = k.cel('clericStaff', { color: '#8A6428', rimColor: '#FFE08A', rimStrength: 0.42 });
  const haloMat = k.hdr('clericHalo', PALETTE.holyGold, 2.6);
  const emeraldMat = k.hdr('clericEmerald', PALETTE.emerald, 2.5);
  const censerMat = k.hdr('clericCenser', PALETTE.holy, 2.8);
  const pagesMat = k.hdr('clericPages', '#FFE9B8', 2.0);

  // long robe with gold hems and stole
  bob.add(msh(k.geo('cleric_robe', () => new THREE.CylinderGeometry(0.15, 0.42, 1.06, 8)), robe, 0, 0.64, 0));
  bob.add(msh(gCyl8(k), gild, 0, 0.13, 0, 0.86, 0.08, 0.86));
  bob.add(msh(gCyl8(k), gild, 0, 0.74, 0, 0.46, 0.07, 0.42));
  for (const s of [-1, 1]) bob.add(msh(gBox(k), gild, s * 0.075, 0.8, 0.275, 0.07, 0.68, 0.035, -0.13));
  const clasp = msh(gOcta(k), emeraldMat, 0, 1.04, 0.225, 0.09, 0.13, 0.05);
  clasp.castShadow = false;
  bob.add(clasp);
  // shoulders + sleeves
  for (const s of [-1, 1]) {
    bob.add(msh(gSphere(k), robe, s * 0.27, 1.13, 0.01, 0.26, 0.2, 0.28));
    bob.add(msh(gBox(k), robe, s * 0.3, 0.97, 0.07, 0.13, 0.42, 0.16, 0, 0, s * -0.36));
  }
  // tome held in the left hand (glowing pages)
  const tome = new THREE.Group();
  tome.position.set(-0.4, 0.86, 0.3);
  tome.rotation.set(-0.72, 0.25, 0.1);
  tome.add(msh(gBox(k), gild, 0, 0, 0, 0.3, 0.055, 0.36));
  const pages = msh(gBox(k), pagesMat, 0, 0.035, 0, 0.26, 0.022, 0.31);
  pages.castShadow = false;
  tome.add(pages);
  tome.add(msh(gBox(k), gold, 0, 0.055, 0.11, 0.27, 0.03, 0.04));
  bob.add(tome);
  bob.add(msh(gSphere(k), skin, -0.39, 0.9, 0.15, 0.13, 0.12, 0.13));
  // head, beard
  bob.add(msh(gSphere(k), skin, 0, 1.31, 0.03, 0.27, 0.3, 0.27));
  bob.add(msh(gCone6(k), beard, 0, 0.98, 0.12, 0.22, 0.34, 0.17, Math.PI));
  bob.add(msh(gBox(k), beard, 0, 1.2, 0.165, 0.16, 0.045, 0.04));
  // tall mitre (sways gently)
  const mitre = new THREE.Group();
  mitre.position.set(0, 1.44, 0);
  mitre.add(msh(gCyl8(k), gild, 0, 0.03, 0, 0.34, 0.08, 0.24));
  mitre.add(msh(gBox(k), robe, 0, 0.2, 0, 0.3, 0.28, 0.2));
  mitre.add(msh(gCone4(k), robe, 0, 0.48, 0, 0.3, 0.3, 0.2, 0, Math.PI / 4, 0));
  mitre.add(msh(gBox(k), gild, 0, 0.2, 0.104, 0.045, 0.24, 0.025));
  mitre.add(msh(gBox(k), gild, 0, 0.24, 0.106, 0.14, 0.04, 0.025));
  mitre.add(msh(gOcta(k), gold, 0, 0.66, 0, 0.07, 0.11, 0.07));
  bob.add(mitre);
  // floating halo ring above the mitre
  const halo = new THREE.Group();
  halo.position.set(0, 2.24, 0);
  halo.add(msh(k.geo('cleric_halo', () => new THREE.TorusGeometry(0.3, 0.035, 6, 24).rotateX(Math.PI / 2)), haloMat, 0, 0, 0));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    halo.add(msh(gOcta(k), haloMat, Math.cos(a) * 0.3, 0, Math.sin(a) * 0.3, 0.07, 0.11, 0.07));
  }
  halo.children.forEach((c) => { c.castShadow = false; });
  halo.rotation.set(0.1, 0, 0.06);
  bob.add(halo);
  // golden staff + ring finial + emerald + swinging censer
  const staff = new THREE.Group();
  staff.position.set(0.45, 0, 0.14);
  staff.add(msh(gCyl6(k), staffMat, 0, 0.96, 0, 0.07, 1.9, 0.07));
  staff.add(msh(gCyl8(k), gold, 0, 0.12, 0, 0.1, 0.08, 0.1));
  staff.add(msh(gCyl8(k), gold, 0, 1.82, 0, 0.13, 0.08, 0.13));
  staff.add(msh(k.geo('cleric_staffRing', () => new THREE.TorusGeometry(0.15, 0.035, 6, 16)), gold, 0, 1.99, 0));
  const gem = msh(gOcta(k), emeraldMat, 0, 1.99, 0, 0.15, 0.2, 0.1);
  gem.castShadow = false;
  staff.add(gem);
  for (const s of [-1, 1]) staff.add(msh(gCone6(k), gold, s * 0.19, 2.06, 0, 0.06, 0.2, 0.06, 0, 0, -s * 0.7));
  const censerPivot = new THREE.Group();
  censerPivot.position.set(0, 1.86, 0.1);
  censerPivot.add(msh(gBox(k), dark, 0, -0.14, 0, 0.022, 0.28, 0.022));
  censerPivot.add(msh(gCone6(k), gold, 0, -0.27, 0, 0.2, 0.12, 0.2));
  const cg = msh(gOcta(k), censerMat, 0, -0.39, 0, 0.21, 0.28, 0.21);
  cg.castShadow = false;
  censerPivot.add(cg);
  censerPivot.add(msh(k.geo('cleric_censerBelt', () => new THREE.TorusGeometry(0.1, 0.025, 5, 12).rotateX(Math.PI / 2)), gold, 0, -0.39, 0));
  censerPivot.add(msh(gCyl8(k), gold, 0, -0.52, 0, 0.12, 0.05, 0.12));
  staff.add(censerPivot);
  bob.add(staff);
  bob.add(msh(gSphere(k), skin, 0.45, 1.05, 0.15, 0.13, 0.13, 0.13));
  // distinct gold-emerald ground ward ring (3.6u ward radius, same scale convention as holy aura)
  const auraMesh = fx(new THREE.Mesh(k.geo('holy_aura_quad', () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), k.holyAura('#FFE9A8', '#5CFFB0')), 1);
  const auraSize = 3.6 * 2 * 1.12;
  auraMesh.scale.set(auraSize, 2, auraSize);
  auraMesh.position.y = 0.062;
  auraMesh.renderOrder = 3;
  group.add(auraMesh);
  group.add(shadowDisc(k, 0.48, 0.5));

  return {
    group,
    bob,
    flashUniforms: flash,
    auraMesh,
    tick: (t) => {
      bob.position.y = Math.sin(t * 2.4) * 0.018 + Math.abs(Math.sin(t * 5.2)) * 0.03;
      bob.rotation.z = Math.sin(t * 1.9) * 0.035;
      bob.rotation.y = Math.sin(t * 1.3) * 0.05;
      bob.rotation.x = 0.03;
      staff.position.y = Math.sin(t * 2.4 + 0.6) * 0.035;
      staff.rotation.z = Math.sin(t * 1.9 + 0.2) * 0.045;
      mitre.rotation.z = Math.sin(t * 1.9 + 0.5) * 0.045;
      halo.position.y = 2.24 + Math.sin(t * 2.6) * 0.035;
      halo.rotation.y = t * 1.25;
      halo.scale.setScalar(1 + Math.sin(t * 3.1) * 0.055);
      censerPivot.rotation.z = Math.sin(t * 2.6) * 0.4;
      censerPivot.rotation.x = Math.cos(t * 2.0) * 0.16;
      gem.rotation.y = t * 1.7;
      pages.scale.set(0.26 * (1 + Math.sin(t * 3.4) * 0.05), 0.022, 0.31);
    },
  };
}

function buildPaladin(k: MeshKit): EnemyView {
  const group = new THREE.Group();
  const bob = new THREE.Group();
  group.add(bob);
  const flash: CelUniforms[] = [];
  const plate = enemyMat(k, flash, { color: '#D2C9B0', rimColor: '#FFFFFF', rimStrength: 0.55 });
  const steel = enemyMat(k, flash, { color: '#5A6278', rimColor: '#C8D4F0', rimStrength: 0.32 });
  const gold = enemyMat(k, flash, { color: '#D4A53A', rimColor: '#FFF0A8', rimStrength: 0.52 });
  const tabard = enemyMat(k, flash, { color: '#E8E2D2', rimColor: '#FFE9A8', rimStrength: 0.25 });
  const plume = enemyMat(k, flash, { color: '#C22A38', rimColor: '#FF9A9A', rimStrength: 0.34 });
  const sunMat = k.hdr('paladinSun', PALETTE.gold, HDR.gold * 1.2);
  const eyeMat = k.hdr('paladinEyes', PALETTE.holy, 2.4);

  // thick armoured legs, greaves, knee cops, sabatons
  for (const s of [-1, 1]) {
    bob.add(msh(gBox(k), steel, s * 0.19, 0.25, 0, 0.25, 0.48, 0.29));
    bob.add(msh(gBox(k), plate, s * 0.19, 0.27, 0.14, 0.21, 0.34, 0.09));
    bob.add(msh(gSphere(k), gold, s * 0.19, 0.51, 0.16, 0.2, 0.15, 0.15));
    bob.add(msh(gBox(k), steel, s * 0.19, 0.06, 0.05, 0.24, 0.12, 0.36));
  }
  // flared tasset skirt, gold girdle, front tabard
  bob.add(msh(k.geo('paladin_skirt', () => new THREE.CylinderGeometry(0.34, 0.46, 0.32, 8)), plate, 0, 0.62, 0, 1, 1, 0.86));
  bob.add(msh(gCyl8(k), gold, 0, 0.78, 0, 0.78, 0.075, 0.64));
  bob.add(msh(gBox(k), tabard, 0, 0.54, 0.3, 0.3, 0.44, 0.04, -0.1));
  bob.add(msh(gBox(k), gold, 0, 0.38, 0.335, 0.32, 0.055, 0.045, -0.1));
  // barrel chest plate with gold cross + sun emblem
  bob.add(msh(gBox(k), plate, 0, 1.03, 0, 0.68, 0.58, 0.46));
  bob.add(msh(gBox(k), steel, 0, 0.72, 0, 0.56, 0.14, 0.4));
  bob.add(msh(gBox(k), plate, 0, 1.02, 0.235, 0.52, 0.44, 0.06));
  bob.add(msh(gBox(k), gold, 0, 1.05, 0.26, 0.075, 0.5, 0.045));
  bob.add(msh(gBox(k), gold, 0, 1.12, 0.26, 0.52, 0.075, 0.045));
  bob.add(msh(gCyl8(k), gold, 0, 1.1, 0.29, 0.34, 0.07, 0.34, Math.PI / 2));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    bob.add(msh(gCone6(k), i % 2 === 0 ? gold : tabard, Math.cos(a) * 0.21, 1.1 + Math.sin(a) * 0.21, 0.295, 0.055, i % 2 === 0 ? 0.15 : 0.1, 0.045, 0, 0, a - Math.PI / 2));
  }
  const sunCore = msh(gOcta(k), sunMat, 0, 1.1, 0.335, 0.12, 0.16, 0.06);
  sunCore.castShadow = false;
  bob.add(sunCore);
  // gorget + massive layered pauldrons
  bob.add(msh(gCyl8(k), steel, 0, 1.33, 0, 0.54, 0.13, 0.46));
  for (const s of [-1, 1]) {
    bob.add(msh(gSphere(k), plate, s * 0.48, 1.26, 0, 0.48, 0.36, 0.52));
    bob.add(msh(gSphere(k), steel, s * 0.56, 1.11, 0, 0.34, 0.24, 0.42));
    bob.add(msh(gCyl8(k), gold, s * 0.48, 1.42, 0, 0.32, 0.055, 0.38));
    bob.add(msh(gOcta(k), gold, s * 0.5, 1.49, 0, 0.1, 0.17, 0.1));
  }
  // crested great-helm
  bob.add(msh(k.geo('paladin_helm', () => new THREE.CylinderGeometry(0.23, 0.26, 0.42, 8)), plate, 0, 1.62, 0));
  bob.add(msh(gSphere(k), plate, 0, 1.83, 0, 0.5, 0.3, 0.5));
  bob.add(msh(gBox(k), steel, 0, 1.62, 0.235, 0.36, 0.05, 0.06));
  bob.add(msh(gBox(k), gold, 0, 1.64, 0.25, 0.055, 0.24, 0.045));
  bob.add(msh(gBox(k), gold, 0, 1.68, 0.25, 0.34, 0.05, 0.045));
  for (const s of [-1, 1]) {
    const eye = msh(gOcta(k), eyeMat, s * 0.1, 1.63, 0.262, 0.085, 0.04, 0.035);
    eye.castShadow = false;
    bob.add(eye);
  }
  bob.add(msh(gBox(k), gold, 0, 1.94, -0.02, 0.075, 0.26, 0.5));
  bob.add(msh(gOcta(k), gold, 0, 2.1, 0.19, 0.09, 0.14, 0.1));
  bob.add(msh(gSphere(k), plume, 0, 2.03, -0.1, 0.16, 0.15, 0.24));
  bob.add(msh(gSphere(k), plume, 0, 2.0, -0.26, 0.2, 0.18, 0.28));
  bob.add(msh(gSphere(k), plume, 0, 1.88, -0.4, 0.22, 0.2, 0.28));
  bob.add(msh(gSphere(k), plume, 0, 1.72, -0.44, 0.18, 0.22, 0.2));

  // sun-emblazoned tower shield (left arm)
  const shield = new THREE.Group();
  shield.position.set(-0.64, 0.92, 0.3);
  shield.rotation.set(-0.05, -0.3, 0.04);
  const shieldGeo = k.geo('paladin_shield', () => new THREE.CylinderGeometry(0.5, 0.5, 0.1, 6));
  shield.add(msh(shieldGeo, gold, 0, 0, -0.02, 0.98, 1, 1.36, Math.PI / 2));
  shield.add(msh(shieldGeo, plate, 0, 0, 0.02, 0.84, 1, 1.18, Math.PI / 2));
  const emblem = new THREE.Group();
  emblem.position.set(0, 0, 0.08);
  emblem.add(msh(gCyl8(k), gold, 0, 0, 0, 0.36, 0.06, 0.44, Math.PI / 2));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    emblem.add(msh(gCone6(k), gold, Math.cos(a) * 0.25, Math.sin(a) * 0.29, 0, 0.055, i % 2 === 0 ? 0.16 : 0.1, 0.045, 0, 0, a - Math.PI / 2));
  }
  const shieldSun = msh(gOcta(k), sunMat, 0, 0, 0.05, 0.13, 0.17, 0.05);
  shieldSun.castShadow = false;
  emblem.add(shieldSun);
  shield.add(emblem);
  bob.add(shield);

  // flanged golden mace (right arm)
  bob.add(msh(gBox(k), plate, 0.42, 1.08, 0.06, 0.24, 0.42, 0.26, 0, 0, -0.3));
  bob.add(msh(gBox(k), steel, 0.58, 0.92, 0.22, 0.2, 0.34, 0.22, -0.45, 0, -0.15));
  bob.add(msh(gSphere(k), gold, 0.62, 0.88, 0.36, 0.18, 0.18, 0.18));
  const mace = new THREE.Group();
  mace.position.set(0.62, 0.86, 0.38);
  mace.rotation.set(0.2, 0, -0.32);
  mace.add(msh(gCyl6(k), steel, 0, 0.24, 0, 0.075, 0.92, 0.075));
  mace.add(msh(gOcta(k), gold, 0, -0.24, 0, 0.13, 0.14, 0.13));
  mace.add(msh(gCyl8(k), gold, 0, 0.73, 0, 0.27, 0.08, 0.27));
  mace.add(msh(gCyl8(k), gold, 0, 0.99, 0, 0.2, 0.07, 0.2));
  mace.add(msh(gCyl8(k), steel, 0, 0.86, 0, 0.2, 0.24, 0.2));
  // six alternating silver / gold flanges radiate from the steel core
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    mace.add(msh(gBox(k), i % 2 === 0 ? plate : gold, Math.sin(a) * 0.12, 0.86, Math.cos(a) * 0.12, 0.075, 0.36, 0.23, 0, a, 0));
  }
  mace.add(msh(gCone6(k), gold, 0, 1.12, 0, 0.12, 0.22, 0.12));
  bob.add(mace);

  // translucent golden absorb-shield bubble (layer 1, additive, toggled by sceneSync)
  const bubbleGeo = k.geo('paladin_shield_bubble', () => new THREE.SphereGeometry(0.95, 22, 14));
  const bubbleMat = k.trackMat(createAbsorbShieldMaterial());
  const shieldMesh = new THREE.Mesh(bubbleGeo, bubbleMat);
  shieldMesh.position.y = 0.96;
  shieldMesh.scale.set(1.04, 1.06, 1.04);
  fx(shieldMesh, 1);
  shieldMesh.renderOrder = 4;
  shieldMesh.visible = true;
  group.add(shieldMesh);
  group.add(shadowDisc(k, 0.64, 0.55));

  return {
    group,
    bob,
    flashUniforms: flash,
    shieldMesh,
    tick: (t) => {
      const cyc = t * 4.4;
      bob.position.y = Math.abs(Math.sin(cyc)) * 0.075 - 0.02;
      bob.rotation.z = Math.sin(cyc) * 0.055;
      bob.rotation.x = 0.03 + Math.max(0, -Math.sin(cyc + 0.35)) * 0.03;
      shield.rotation.z = 0.04 + Math.sin(cyc + 0.4) * 0.035;
      emblem.rotation.z = Math.sin(t * 1.2) * 0.12;
      mace.rotation.z = -0.32 + Math.sin(cyc * 0.5) * 0.06;
      mace.rotation.x = 0.2 + Math.sin(cyc + 0.8) * 0.05;
      const pulse = 1 + Math.sin(t * 2.4) * 0.025;
      shieldMesh.scale.set(1.04 * pulse, 1.06 * pulse, 1.04 * pulse);
      shieldMesh.rotation.y = t * 0.16;
      bubbleMat.uniforms.uTime.value = t;
      bubbleMat.uniforms.uPower.value = 0.9 + 0.14 * Math.sin(t * 2.4 + 1.2);
    },
  };
}

function buildBatteringRam(k: MeshKit): EnemyView {
  const group = new THREE.Group();
  const bob = new THREE.Group();
  group.add(bob);
  const flash: CelUniforms[] = [];
  const wood = enemyMat(k, flash, { color: '#6B4526', rimColor: '#FFC27A', rimStrength: 0.26, pattern: 'wood', patternScale: 1.8 });
  const woodDark = enemyMat(k, flash, { color: '#3E2A1E', rimColor: '#D8A070', rimStrength: 0.2, pattern: 'wood', patternScale: 1.8 });
  const iron = enemyMat(k, flash, { color: '#23242F', rimColor: '#A8B4D8', rimStrength: 0.36 });
  const cloth = enemyMat(k, flash, { color: '#9E2230', rimColor: '#FFD166', rimStrength: 0.3 });
  const gold = enemyMat(k, flash, { color: '#C9A24D', rimColor: '#FFF0A8', rimStrength: 0.42 });
  const lanternMat = k.hdr('villageLantern', PALETTE.villageWarm, HDR.village * 1.15);
  const hdrGold = k.hdr('goldTip', PALETTE.gold, HDR.gold);
  const eyeMat = k.hdr('ramEyes', PALETTE.crimson, 2.6);

  // chassis tub + axles
  bob.add(msh(gBox(k), woodDark, 0, 0.52, 0, 0.94, 0.36, 1.5));
  bob.add(msh(gBox(k), wood, 0, 0.44, 0, 0.8, 0.14, 1.58));
  for (const z of [-0.5, 0.5]) bob.add(msh(gCyl8(k), iron, 0, 0.36, z, 0.09, 1.38, 0.09, 0, 0, Math.PI / 2));
  // side plank walls, iron ribs, corner irons, roundels, lanterns
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) bob.add(msh(gBox(k), i === 1 ? woodDark : wood, s * 0.47, 0.73 + i * 0.145, 0, 0.065, 0.135, 1.5));
    for (const z of [-0.66, 0, 0.66]) bob.add(msh(gBox(k), woodDark, s * 0.5, 0.88, z, 0.07, 0.5, 0.1));
    for (const z of [-0.36, 0.36]) bob.add(msh(gBox(k), iron, s * 0.505, 0.88, z, 0.045, 0.52, 0.13));
    bob.add(msh(gBox(k), iron, s * 0.47, 0.86, 0.76, 0.1, 0.68, 0.1));
    bob.add(msh(gBox(k), iron, s * 0.47, 0.86, -0.76, 0.1, 0.68, 0.1));
    const lant = msh(gOcta(k), lanternMat, s * 0.53, 0.62, 0.79, 0.15, 0.21, 0.15);
    lant.castShadow = false;
    bob.add(lant);
    bob.add(msh(gBox(k), iron, s * 0.5, 0.75, 0.79, 0.12, 0.06, 0.12));
    bob.add(msh(gCyl8(k), gold, s * 0.52, 0.94, 0.18, 0.4, 0.055, 0.4, 0, 0, Math.PI / 2));
    bob.add(msh(gCyl8(k), iron, s * 0.55, 0.94, 0.18, 0.18, 0.05, 0.18, 0, 0, Math.PI / 2));
  }
  // front & back panels + red heraldic drapes
  bob.add(msh(gBox(k), wood, 0, 0.88, 0.77, 0.9, 0.5, 0.07));
  bob.add(msh(gBox(k), wood, 0, 0.88, -0.77, 0.9, 0.5, 0.07));
  bob.add(msh(gBox(k), iron, 0, 0.66, 0.775, 0.94, 0.07, 0.09));
  bob.add(msh(gBox(k), cloth, -0.26, 1.2, 0.845, 0.3, 0.36, 0.035, 0, 0, 0.06));
  bob.add(msh(gBox(k), cloth, 0.26, 1.2, 0.845, 0.3, 0.36, 0.035, 0, 0, -0.06));
  bob.add(msh(gBox(k), gold, 0, 1.07, 0.85, 0.5, 0.05, 0.04));
  const sun = msh(gOcta(k), hdrGold, 0, 1.27, 0.87, 0.16, 0.2, 0.07);
  sun.castShadow = false;
  bob.add(sun);
  // pitched roof, ridge beam, iron straps, gold end caps, roof shields
  bob.add(msh(k.geo('ram_roof', () => createPrismGeometry(1.18, 0.5, 1.66)), woodDark, 0, 1.075, 0));
  bob.add(msh(gBox(k), wood, 0, 1.585, 0, 0.1, 0.1, 1.76));
  for (const z of [-0.52, 0, 0.52]) {
    bob.add(msh(gBox(k), iron, -0.3, 1.33, z, 0.8, 0.065, 0.11, 0, 0, 0.7));
    bob.add(msh(gBox(k), iron, 0.3, 1.33, z, 0.8, 0.065, 0.11, 0, 0, -0.7));
  }
  for (const z of [-0.85, 0.85]) bob.add(msh(gOcta(k), gold, 0, 1.6, z, 0.16, 0.18, 0.16));
  for (const s of [-1, 1]) {
    bob.add(msh(gBox(k), cloth, s * 0.33, 1.33, -0.16, 0.32, 0.045, 0.46, 0, 0, -s * 0.7));
    bob.add(msh(gOcta(k), hdrGold, s * 0.37, 1.37, -0.16, 0.07, 0.16, 0.16, 0, 0, -s * 0.7));
  }
  // four big rotating wheels
  const wheelGeo = k.geo('ram_wheel', () => new THREE.CylinderGeometry(0.34, 0.34, 0.15, 12));
  const rimGeo = k.geo('ram_wheel_rim', () => new THREE.TorusGeometry(0.345, 0.05, 6, 16).rotateY(Math.PI / 2));
  const hubGeo = k.geo('ram_wheel_hub', () => new THREE.CylinderGeometry(0.1, 0.1, 0.22, 8));
  const wheels: THREE.Group[] = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const wh = new THREE.Group();
      wh.position.set(sx * 0.63, 0.36, sz * 0.5);
      wh.add(msh(wheelGeo, woodDark, 0, 0, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      wh.add(msh(rimGeo, iron, 0, 0, 0));
      for (let sp = 0; sp < 3; sp++) wh.add(msh(gBox(k), wood, 0, 0, 0, 0.17, 0.085, 0.6, sp * (Math.PI / 3), 0, 0));
      wh.add(msh(hubGeo, iron, 0, 0, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      bob.add(wh);
      wheels.push(wh);
    }
  }
  // suspended ram log with iron bands and stylised beast head
  const ramPivot = new THREE.Group();
  ramPivot.position.set(0, 1.05, 0.16);
  ramPivot.add(msh(gBox(k), iron, 0, -0.12, -0.16, 0.035, 0.34, 0.035, 0.42, 0, 0));
  ramPivot.add(msh(gBox(k), iron, 0, -0.12, 0.16, 0.035, 0.34, 0.035, -0.42, 0, 0));
  ramPivot.add(msh(k.geo('ram_log', () => new THREE.CylinderGeometry(0.18, 0.21, 1.95, 10).rotateX(Math.PI / 2)), wood, 0, -0.3, 0.02));
  const bandGeo = k.geo('ram_logBand', () => new THREE.TorusGeometry(0.205, 0.035, 6, 14));
  for (const z of [-0.55, 0.42]) ramPivot.add(msh(bandGeo, iron, 0, -0.3, z));
  ramPivot.add(msh(gCyl8(k), iron, 0, -0.3, 1.0, 0.5, 0.3, 0.5, Math.PI / 2));
  ramPivot.add(msh(gCyl8(k), gold, 0, -0.3, 0.85, 0.52, 0.075, 0.52, Math.PI / 2));
  ramPivot.add(msh(gOcta(k), iron, 0, -0.3, 1.24, 0.36, 0.38, 0.46));
  ramPivot.add(msh(gCone6(k), iron, 0, -0.3, 1.52, 0.2, 0.26, 0.2, Math.PI / 2));
  for (const s of [-1, 1]) {
    ramPivot.add(msh(gCone6(k), gold, s * 0.2, -0.12, 1.16, 0.09, 0.3, 0.09, -0.3, 0, -s * 1.0));
    const eye = msh(gOcta(k), eyeMat, s * 0.14, -0.2, 1.33, 0.07, 0.055, 0.08);
    eye.castShadow = false;
    ramPivot.add(eye);
  }
  bob.add(ramPivot);
  // red/gold pennant banner on the roof peak
  bob.add(msh(gCyl6(k), woodDark, 0, 2.0, 0.86, 0.09, 1.1, 0.09));
  bob.add(msh(gOcta(k), hdrGold, 0, 2.58, 0.86, 0.15, 0.22, 0.15));
  addBanner(k, bob, 'ramBanner', 0.04, 2.48, 0.88, 0.16, 0.52, 0.82, '#B81E38', '#F2C24E', 77);
  group.add(shadowDisc(k, 1.05, 0.55));

  return {
    group,
    bob,
    flashUniforms: flash,
    tick: (t, dt) => {
      for (const w of wheels) w.rotation.x += dt * 3.6;
      bob.position.y = Math.abs(Math.sin(t * 5.6)) * 0.03;
      bob.rotation.z = Math.sin(t * 3.2) * 0.028;
      bob.rotation.x = Math.sin(t * 2.8 + 0.4) * 0.012;
      ramPivot.rotation.x = Math.sin(t * 2.8) * 0.075;
      ramPivot.position.z = 0.16 + Math.max(0, Math.sin(t * 2.8 + 0.45)) * 0.2;
    },
  };
}

function buildInquisitor(k: MeshKit): EnemyView {
  const group = new THREE.Group();
  const bob = new THREE.Group();
  group.add(bob);
  const flash: CelUniforms[] = [];
  const coat = enemyMat(k, flash, { color: '#2B2836', rimColor: '#FFE7A0', rimStrength: 0.36 });
  const coatDark = enemyMat(k, flash, { color: '#1A1824', rimColor: '#FFD166', rimStrength: 0.26 });
  const gild = enemyMat(k, flash, { color: '#C9A24D', rimColor: '#FFF6C8', rimStrength: 0.5 });
  const skin = enemyMat(k, flash, { color: '#CDB8A8', rimColor: '#FFF0C8', rimStrength: 0.24 });
  const hatMat = enemyMat(k, flash, { color: '#17161F', rimColor: '#FFE7A0', rimStrength: 0.32 });
  const censerGold = k.cel('inquisCenserGold', { color: '#B8862E', rimColor: '#FFF0A8', rimStrength: 0.55 });
  const bladeMat = k.cel('inquisBlade', { color: '#E8C46A', rimColor: '#FFFFFF', rimStrength: 0.62 });
  const hdrGold = k.hdr('inquisGoldHdr', PALETTE.gold, HDR.gold * 1.1);
  const censerFire = pulseMatAdd(k, PALETTE.holy, 3.0, 0.2, 0.86);
  const censerCore = pulseMat(k, '#FFFFFF', 3.5);
  const eyeMat = pulseMat(k, '#FFE36A', 3.5);

  // long charcoal greatcoat + gold hem, front braid, buttons
  bob.add(msh(k.geo('inquis_coat', () => new THREE.CylinderGeometry(0.26, 0.64, 1.62, 9)), coat, 0, 0.86, 0));
  bob.add(msh(gCyl8(k), gild, 0, 0.12, 0, 1.34, 0.065, 1.34));
  for (const s of [-1, 1]) bob.add(msh(gBox(k), gild, s * 0.12, 0.72, 0.45, 0.055, 0.88, 0.04, -0.22));
  for (const y of [0.86, 0.72, 0.6]) {
    const r = 0.26 + (0.38 * (1.67 - y)) / 1.62;
    bob.add(msh(gOcta(k), hdrGold, 0, y, r + 0.02, 0.075, 0.1, 0.05));
  }
  // long coat tails streaming behind (each sways on its own pivot)
  const cloakPivots: THREE.Group[] = [];
  for (let i = 0; i < 3; i++) {
    const px = (i - 1) * 0.24;
    const piv = new THREE.Group();
    piv.position.set(px, 1.34, -0.36 - Math.abs(i - 1) * 0.04);
    piv.rotation.x = 0.1 + Math.abs(i - 1) * 0.04;
    const len = 1.12 + (i === 1 ? 0.1 : 0);
    piv.add(msh(gBox(k), coat, 0, -len / 2, -0.02, 0.24, len, 0.055));
    piv.add(msh(gBox(k), gild, 0, -len - 0.01, -0.02, 0.26, 0.06, 0.065));
    bob.add(piv);
    cloakPivots.push(piv);
  }
  // broad shoulder mantle, chest armour, sun emblem
  bob.add(msh(gCyl8(k), coatDark, 0, 1.56, 0, 1.04, 0.24, 0.64));
  bob.add(msh(gCyl8(k), gild, 0, 1.45, 0, 1.06, 0.045, 0.66));
  bob.add(msh(gBox(k), coatDark, 0, 1.38, 0, 0.68, 0.46, 0.44));
  bob.add(msh(gBox(k), gild, 0, 1.36, 0.24, 0.075, 0.5, 0.045));
  bob.add(msh(gBox(k), gild, 0, 1.43, 0.24, 0.46, 0.07, 0.045));
  bob.add(msh(gCyl8(k), gild, 0, 1.52, 0.25, 0.2, 0.05, 0.2, Math.PI / 2));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    bob.add(msh(gCone6(k), gild, Math.cos(a) * 0.13, 1.52 + Math.sin(a) * 0.13, 0.25, 0.04, 0.1, 0.035, 0, 0, a - Math.PI / 2));
  }
  const emblemCore = msh(gOcta(k), hdrGold, 0, 1.52, 0.285, 0.08, 0.11, 0.05);
  emblemCore.castShadow = false;
  bob.add(emblemCore);
  // high collar wings
  for (const s of [-1, 1]) bob.add(msh(gBox(k), coatDark, s * 0.21, 1.86, -0.04, 0.13, 0.36, 0.26, 0.15, 0, -s * 0.28));
  // gaunt head, glowing eyes, furrowed brow
  bob.add(msh(gSphere(k), skin, 0, 2.02, 0.04, 0.32, 0.36, 0.32));
  for (const s of [-1, 1]) {
    bob.add(msh(gBox(k), coatDark, s * 0.08, 2.1, 0.19, 0.11, 0.028, 0.03, 0, 0, s * 0.3));
    bob.add(msh(gBox(k), coatDark, s * 0.078, 2.045, 0.186, 0.115, 0.078, 0.035, 0, 0, s * 0.14));
    const eye = msh(gOcta(k), eyeMat.mat, s * 0.078, 2.047, 0.21, 0.085, 0.052, 0.04);
    eye.castShadow = false;
    bob.add(eye);
  }
  bob.add(msh(gCone6(k), coatDark, 0, 1.86, 0.13, 0.13, 0.24, 0.1, Math.PI));
  // tall wide-brimmed hat with gold band, reliquary spikes, finial
  const hat = new THREE.Group();
  hat.position.set(0, 2.2, 0.02);
  hat.add(msh(gCyl12(k), hatMat, 0, 0.02, 0, 1.24, 0.075, 1.24));
  hat.add(msh(k.geo('inquis_hat_crown', () => new THREE.CylinderGeometry(0.3, 0.38, 0.62, 10)), hatMat, 0, 0.36, 0));
  hat.add(msh(gCyl12(k), gild, 0, 0.1, 0, 0.75, 0.065, 0.75));
  const hatGem = msh(gOcta(k), hdrGold, 0, 0.1, 0.365, 0.13, 0.15, 0.06);
  hatGem.castShadow = false;
  hat.add(hatGem);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    const rr = 0.35;
    hat.add(msh(gCone6(k), gild, Math.cos(a) * rr, 0.24, Math.sin(a) * rr, 0.07, 0.34 + (i % 2) * 0.1, 0.07, Math.sin(a) * 0.4, 0, -Math.cos(a) * 0.4));
    if (i % 2 === 0) {
      const rel = msh(gOcta(k), hdrGold, Math.cos(a) * (rr + 0.08), 0.5, Math.sin(a) * (rr + 0.08), 0.08, 0.13, 0.08);
      rel.castShadow = false;
      hat.add(rel);
    }
  }
  hat.add(msh(gCyl8(k), gild, 0, 0.69, 0, 0.42, 0.07, 0.42));
  hat.add(msh(gCone6(k), gild, 0, 0.86, 0, 0.22, 0.32, 0.22));
  const hatFinial = msh(gOcta(k), hdrGold, 0, 1.05, 0, 0.11, 0.18, 0.11);
  hatFinial.castShadow = false;
  hat.add(hatFinial);
  bob.add(hat);
  // ornate spiked pauldrons
  for (const s of [-1, 1]) {
    bob.add(msh(gSphere(k), coatDark, s * 0.58, 1.64, 0, 0.52, 0.38, 0.56));
    bob.add(msh(gSphere(k), gild, s * 0.6, 1.75, 0, 0.36, 0.2, 0.42));
    bob.add(msh(gCyl8(k), gild, s * 0.58, 1.53, 0, 0.5, 0.06, 0.56));
    for (let j = 0; j < 3; j++) {
      bob.add(msh(gCone6(k), gild, s * (0.66 + j * 0.05), 1.82 - Math.abs(j - 1) * 0.05, (j - 1) * 0.17, 0.085, 0.34 + (j === 1 ? 0.1 : 0), 0.085, 0, 0, -s * (0.55 + j * 0.08)));
    }
  }
  // left arm cradling the inquisitorial ledger
  bob.add(msh(gBox(k), coat, -0.58, 1.3, 0.08, 0.22, 0.52, 0.26, 0, 0, -0.2));
  bob.add(msh(gBox(k), coatDark, -0.66, 0.97, 0.2, 0.2, 0.38, 0.22, 0.75, 0, -0.1));
  bob.add(msh(gBox(k), gild, -0.68, 0.82, 0.3, 0.215, 0.06, 0.235));
  bob.add(msh(gSphere(k), skin, -0.68, 0.8, 0.4, 0.15, 0.15, 0.15));
  const ledger = new THREE.Group();
  ledger.position.set(-0.72, 0.76, 0.5);
  ledger.rotation.set(0.35, 0.35, 0.1);
  ledger.add(msh(gBox(k), coatDark, 0, 0, 0, 0.08, 0.32, 0.38));
  ledger.add(msh(gBox(k), gild, 0.045, 0, 0, 0.025, 0.28, 0.34));
  ledger.add(msh(gOcta(k), hdrGold, 0.062, 0, 0, 0.02, 0.14, 0.16));
  bob.add(ledger);
  // right arm extended, holding the chain of the burning golden censer
  bob.add(msh(gBox(k), coat, 0.58, 1.5, 0.12, 0.22, 0.46, 0.25, 0.35, 0, -0.32));
  bob.add(msh(gBox(k), coatDark, 0.72, 1.4, 0.36, 0.2, 0.2, 0.46, 0.22, 0, -0.08));
  bob.add(msh(gCyl8(k), gild, 0.75, 1.34, 0.56, 0.26, 0.06, 0.26, Math.PI / 2));
  bob.add(msh(gSphere(k), skin, 0.76, 1.34, 0.6, 0.16, 0.16, 0.16));
  const censerPivot = new THREE.Group();
  censerPivot.position.set(0.76, 1.3, 0.62);
  const chainGeo = k.geo('inquis_chainLink', () => new THREE.TorusGeometry(0.045, 0.018, 5, 10));
  for (let i = 0; i < 4; i++) {
    censerPivot.add(msh(chainGeo, censerGold, 0, -0.09 - i * 0.085, 0, 1, 1, 1, 0, i % 2 === 0 ? 0 : Math.PI / 2, 0));
  }
  const censerBody = new THREE.Group();
  censerBody.position.set(0, -0.58, 0);
  // gold lid + base dish frame an additive fiery shell with an opaque white-hot heart and dark grill bars
  censerBody.add(msh(gCone6(k), censerGold, 0, 0.19, 0, 0.34, 0.2, 0.34));
  censerBody.add(msh(gCyl8(k), gild, 0, -0.2, 0, 0.28, 0.06, 0.28));
  censerBody.add(msh(gCone6(k), censerGold, 0, -0.27, 0, 0.12, 0.16, 0.12, Math.PI));
  const cFire = msh(gOcta(k), censerFire.mat, 0, 0, 0, 0.32, 0.38, 0.32);
  cFire.castShadow = false;
  const cCore = msh(gOcta(k), censerCore.mat, 0, 0, 0, 0.15, 0.2, 0.15);
  cCore.castShadow = false;
  censerBody.add(cFire, cCore);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    censerBody.add(msh(gBox(k), coatDark, Math.cos(a) * 0.14, 0, Math.sin(a) * 0.14, 0.028, 0.34, 0.028, 0.2 * Math.sin(a), 0, -0.2 * Math.cos(a)));
  }
  const glowTip = new THREE.Object3D();
  censerBody.add(glowTip);
  censerPivot.add(censerBody);
  bob.add(censerPivot);
  // rotating ring of golden blades hovering behind the shoulders
  const halo = new THREE.Group();
  halo.position.set(0, 1.88, -0.5);
  halo.add(msh(k.geo('inquis_halo_ring', () => new THREE.TorusGeometry(0.92, 0.035, 6, 36)), bladeMat, 0, 0, 0));
  const innerRing = msh(k.geo('inquis_halo_inner', () => new THREE.TorusGeometry(0.68, 0.02, 5, 28)), hdrGold, 0, 0, 0);
  innerRing.castShadow = false;
  halo.add(innerRing);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const blade = msh(gOcta(k), i % 2 === 0 ? bladeMat : hdrGold, Math.cos(a) * 1.15, Math.sin(a) * 1.15, 0, 0.11, 0.44, 0.06, 0, 0, a - Math.PI / 2);
    blade.castShadow = i % 2 === 0;
    halo.add(blade);
    const studA = a + Math.PI / 10;
    const stud = msh(gOcta(k), hdrGold, Math.cos(studA) * 0.72, Math.sin(studA) * 0.72, 0.02, 0.075, 0.14, 0.05, 0, 0, studA - Math.PI / 2);
    stud.castShadow = false;
    halo.add(stud);
  }
  halo.rotation.x = 0.1;
  bob.add(halo);
  // grand golden holy aura (radius 6.0u, same quad scaling as the witch hunter aura).
  // sceneSync scales the whole group by ENEMIES.inquisitor.size (1.45), so divide the raw quad by 1.45:
  // world quad = 6.0 * 2 * 1.12 → world ring radius ≈ 5.78u, matching the 6.0u gameplay aura.
  const auraMesh = fx(new THREE.Mesh(k.geo('holy_aura_quad', () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), k.aura()), 1);
  const auraSize = (6.0 * 2 * 1.12) / 1.45;
  auraMesh.scale.set(auraSize, 2, auraSize);
  auraMesh.position.y = 0.062;
  auraMesh.renderOrder = 3;
  group.add(auraMesh);
  addGroundGlow(k, group, 0, 0, 2.3, 'inquisGroundGlow', PALETTE.gold, 0.34, 0.045);
  group.add(shadowDisc(k, 0.76, 0.55));

  return {
    group,
    bob,
    flashUniforms: flash,
    auraMesh,
    glowTip,
    tick: (t) => {
      bob.position.y = 0.02 + Math.sin(t * 1.5) * 0.055;
      bob.rotation.z = Math.sin(t * 1.1) * 0.03;
      bob.rotation.x = 0.035 + Math.sin(t * 0.9) * 0.015;
      hat.rotation.z = Math.sin(t * 1.4 + 0.4) * 0.05;
      hat.rotation.x = Math.sin(t * 1.1) * 0.035;
      for (let i = 0; i < cloakPivots.length; i++) {
        cloakPivots[i].rotation.x = 0.1 + Math.abs(i - 1) * 0.04 + Math.sin(t * 1.7 + i * 0.6) * 0.075;
        cloakPivots[i].rotation.z = Math.sin(t * 1.2 + i * 0.9) * 0.045;
      }
      censerPivot.rotation.x = 0.08 + Math.sin(t * 2.1) * 0.42;
      censerPivot.rotation.z = Math.cos(t * 1.55) * 0.27;
      censerBody.rotation.y = t * 1.4;
      const fire = 1 + 0.16 * Math.sin(t * 9.3) + 0.08 * Math.sin(t * 15.7);
      setPulse(censerFire, 0, fire);
      setPulse(censerCore, 0, 1 + 0.15 * Math.sin(t * 12.1 + 1));
      cFire.scale.set(0.32 * fire, 0.38 * fire, 0.32 * fire);
      setPulse(eyeMat, 0, 1 + 0.18 * Math.sin(t * 4.2) + 0.08 * Math.sin(t * 9.1));
      halo.rotation.z = t * 0.55;
      halo.position.y = 1.88 + Math.sin(t * 1.5) * 0.06;
      emblemCore.rotation.y = t * 1.8;
      ledger.rotation.x = 0.35 + Math.sin(t * 1.5) * 0.04;
    },
  };
}

/* ---------------- V2 enemies: Crusader Marshal & Dawnbringer Seraph ---------------- */

function buildCrusader(k: MeshKit): EnemyView {
  const group = new THREE.Group();
  const bob = new THREE.Group();
  // Raw model is drafted at ~2.6u then scaled to ~1.9u tall before sceneSync's 1.22 group scale.
  bob.scale.setScalar(0.72);
  group.add(bob);
  const flash: CelUniforms[] = [];
  const plate = enemyMat(k, flash, { color: '#C9C2A8', rimColor: '#FFF6D8', rimStrength: 0.5 });
  const steel = enemyMat(k, flash, { color: '#59617A', rimColor: '#C8D4F0', rimStrength: 0.34 });
  const gild = enemyMat(k, flash, { color: '#D4A53A', rimColor: '#FFF0A8', rimStrength: 0.55 });
  const cloth = enemyMat(k, flash, { color: '#9E2A26', rimColor: '#FFD166', rimStrength: 0.32 });
  const plume = enemyMat(k, flash, { color: '#E06A28', rimColor: '#FFE0A8', rimStrength: 0.42 });
  const dark = k.cel('crusaderDark', { color: '#1E1C28', rimColor: '#A8B4D8', rimStrength: 0.22 });
  const visorMat = pulseMat(k, '#FFE36A', 3.5);
  const hammerGlow = pulseMatAdd(k, '#FF8A2A', 3.0, 0.25, 0.86);
  const hdrGold = k.hdr('goldTip', PALETTE.gold, HDR.gold);
  const emberHdr = k.hdr('crusaderEmber', '#FF7A2A', 2.8);
  const noShadow = (m: THREE.Mesh): THREE.Mesh => { m.castShadow = false; return m; };

  // --- armoured legs, sabatons, greaves, knees & layered tassets
  for (const s of [-1, 1]) {
    bob.add(msh(gBox(k), steel, s * 0.21, 0.075, 0.05, 0.28, 0.15, 0.42));
    bob.add(msh(gBox(k), gild, s * 0.21, 0.09, 0.255, 0.24, 0.09, 0.12));
    bob.add(msh(gBox(k), steel, s * 0.21, 0.36, 0, 0.26, 0.46, 0.3));
    bob.add(msh(gBox(k), plate, s * 0.21, 0.37, 0.15, 0.22, 0.36, 0.08));
    bob.add(msh(gSphere(k), gild, s * 0.21, 0.6, 0.17, 0.25, 0.18, 0.18));
    bob.add(msh(gBox(k), steel, s * 0.22, 0.8, 0, 0.27, 0.3, 0.33));
    bob.add(msh(gBox(k), plate, s * 0.32, 0.78, 0.02, 0.14, 0.46, 0.42, 0, 0, -s * 0.2));
    bob.add(msh(gBox(k), gild, s * 0.4, 0.58, 0.02, 0.055, 0.44, 0.44, 0, 0, -s * 0.2));
    bob.add(msh(gBox(k), plate, s * 0.16, 0.78, -0.2, 0.34, 0.44, 0.12, 0.16, 0, 0));
  }
  bob.add(msh(gBox(k), plate, 0, 0.8, 0.2, 0.46, 0.4, 0.12, -0.14, 0, 0));

  // --- belt, gold-cross tabard, ember-gold hemmed cape (three swaying panels)
  bob.add(msh(gCyl8(k), gild, 0, 0.94, 0, 0.86, 0.11, 0.68));
  bob.add(msh(gOcta(k), hdrGold, 0, 0.94, 0.36, 0.12, 0.15, 0.06));
  bob.add(msh(gBox(k), cloth, 0, 0.68, 0.31, 0.36, 0.62, 0.055, -0.15, 0, 0));
  bob.add(msh(gBox(k), gild, 0, 0.38, 0.36, 0.38, 0.07, 0.06, -0.15, 0, 0));
  bob.add(msh(gBox(k), gild, 0, 0.7, 0.345, 0.07, 0.56, 0.035, -0.15, 0, 0));
  bob.add(msh(gBox(k), gild, 0, 0.78, 0.335, 0.3, 0.065, 0.035, -0.15, 0, 0));
  const capePivots: THREE.Group[] = [];
  for (let i = 0; i < 3; i++) {
    const px = (i - 1) * 0.26;
    const piv = new THREE.Group();
    piv.position.set(px, 1.5, -0.32 - Math.abs(i - 1) * 0.03);
    piv.rotation.x = 0.14 + Math.abs(i - 1) * 0.05;
    piv.rotation.z = (i - 1) * -0.08;
    const len = 1.12 + (i === 1 ? 0.1 : 0);
    piv.add(msh(gBox(k), cloth, 0, -len / 2, -0.02, 0.3, len, 0.055));
    piv.add(msh(gBox(k), gild, 0, -len - 0.01, -0.025, 0.32, 0.075, 0.07));
    piv.add(msh(gBox(k), gild, 0, -len * 0.55, -0.005, 0.06, len * 0.8, 0.03));
    piv.add(msh(gBox(k), gild, 0, -0.07, -0.005, 0.32, 0.075, 0.06));
    bob.add(piv);
    capePivots.push(piv);
  }

  // --- back-mounted tall banner pole with wind-animated crimson/gold banner
  bob.add(msh(gBox(k), gild, 0.3, 0.9, -0.32, 0.14, 0.16, 0.14));
  bob.add(msh(gBox(k), dark, 0.33, 1.2, -0.36, 0.06, 0.5, 0.06, -0.25, 0, 0));
  bob.add(msh(gCyl6(k), dark, 0.34, 1.98, -0.4, 0.085, 2.66, 0.085, -0.04, 0, -0.03));
  bob.add(msh(gCyl6(k), gild, 0.673, 3.18, -0.468, 0.05, 0.68, 0.05, 0, 0.2, Math.PI / 2));
  bob.add(msh(gOcta(k), hdrGold, 0.33, 3.36, -0.42, 0.14, 0.26, 0.14));
  for (const s of [-1, 1]) bob.add(msh(gOcta(k), gild, 0.673 + s * 0.33 * Math.cos(0.2), 3.18, -0.468 + s * 0.33 * Math.sin(0.2), 0.07, 0.11, 0.07));
  addBanner(k, bob, 'crusaderBanner', 0.645, 3.15, -0.465, 0.2, 0.62, 1.12, '#B81E38', '#F2C24E', 151);

  // --- torso: layered gold-trimmed cuirass with sun/cross heraldry
  bob.add(msh(gBox(k), steel, 0, 1.0, 0, 0.62, 0.16, 0.42));
  bob.add(msh(gBox(k), plate, 0, 1.24, 0, 0.8, 0.62, 0.52));
  bob.add(msh(gBox(k), plate, 0, 1.36, 0.03, 0.66, 0.36, 0.58));
  bob.add(msh(gBox(k), gild, 0, 1.26, 0.295, 0.1, 0.58, 0.05));
  bob.add(msh(gBox(k), gild, 0, 1.4, 0.295, 0.58, 0.1, 0.05));
  bob.add(msh(gCyl8(k), gild, 0, 1.28, 0.3, 0.34, 0.07, 0.34, Math.PI / 2));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    bob.add(msh(gCone6(k), gild, Math.cos(a) * 0.22, 1.28 + Math.sin(a) * 0.22, 0.305, 0.055, i % 2 === 0 ? 0.17 : 0.11, 0.045, 0, 0, a - Math.PI / 2));
  }
  const sunCore = noShadow(msh(gOcta(k), hdrGold, 0, 1.28, 0.345, 0.13, 0.18, 0.06));
  bob.add(sunCore);
  bob.add(msh(gCyl8(k), steel, 0, 1.58, 0, 0.6, 0.14, 0.52));
  bob.add(msh(gCyl8(k), gild, 0, 1.655, 0, 0.64, 0.05, 0.56));
  bob.add(msh(gBox(k), plate, 0, 1.7, -0.25, 0.64, 0.24, 0.1, -0.15, 0, 0));

  // --- heavy layered pauldrons with gold crests & twin spikes
  for (const s of [-1, 1]) {
    bob.add(msh(gSphere(k), plate, s * 0.57, 1.48, 0, 0.54, 0.4, 0.58));
    bob.add(msh(gSphere(k), steel, s * 0.65, 1.3, 0, 0.38, 0.26, 0.46));
    bob.add(msh(gCyl8(k), gild, s * 0.57, 1.65, 0, 0.4, 0.07, 0.44));
    bob.add(msh(gSphere(k), gild, s * 0.6, 1.72, 0, 0.3, 0.16, 0.34));
    for (const j of [-1, 1]) {
      bob.add(msh(gCone6(k), gild, s * (0.68 + j * 0.04), 1.84, j * 0.14, 0.095, 0.38, 0.095, 0, 0, -s * (0.5 + j * 0.15)));
    }
    bob.add(noShadow(msh(gOcta(k), hdrGold, s * 0.68, 1.52, 0.27, 0.08, 0.12, 0.05)));
  }

  // --- arms
  bob.add(msh(gBox(k), plate, -0.63, 1.3, 0.05, 0.24, 0.44, 0.28, 0, 0, 0.2));
  bob.add(msh(gSphere(k), gild, -0.67, 1.12, 0.14, 0.2, 0.2, 0.2));
  bob.add(msh(gBox(k), steel, -0.7, 1.0, 0.27, 0.22, 0.24, 0.42, 0.5, 0, 0.05));
  bob.add(msh(gSphere(k), gild, -0.72, 1.02, 0.48, 0.17, 0.17, 0.17));
  bob.add(msh(gBox(k), plate, 0.62, 1.32, 0.06, 0.24, 0.42, 0.28, 0, 0, -0.32));
  bob.add(msh(gSphere(k), gild, 0.68, 1.14, 0.1, 0.2, 0.2, 0.2));
  bob.add(msh(gBox(k), steel, 0.72, 1.06, 0.3, 0.22, 0.22, 0.42, 0.3, 0, -0.1));
  bob.add(msh(gSphere(k), gild, 0.74, 1.04, 0.5, 0.18, 0.18, 0.18));

  // --- horned / winged great-helm with gold crest, glowing T-visor & trailing ember plume
  const helm = new THREE.Group();
  helm.position.set(0, 1.88, 0.02);
  helm.add(msh(k.geo('crusader_helm', () => new THREE.CylinderGeometry(0.25, 0.275, 0.42, 8)), plate, 0, 0.02, 0));
  helm.add(msh(gSphere(k), plate, 0, 0.25, 0, 0.56, 0.36, 0.56));
  helm.add(msh(gBox(k), dark, 0, 0.04, 0.245, 0.42, 0.26, 0.07));
  helm.add(noShadow(msh(gBox(k), visorMat.mat, 0, 0.08, 0.284, 0.32, 0.055, 0.032)));
  helm.add(noShadow(msh(gBox(k), visorMat.mat, 0, 0.0, 0.286, 0.07, 0.24, 0.032)));
  helm.add(msh(gBox(k), gild, 0, 0.2, 0.25, 0.5, 0.065, 0.07));
  for (const s of [-1, 1]) {
    helm.add(msh(gBox(k), plate, s * 0.24, -0.02, 0.08, 0.085, 0.32, 0.34));
    helm.add(msh(gBox(k), gild, s * 0.275, -0.02, 0.08, 0.045, 0.34, 0.36));
    helm.add(msh(gCone6(k), gild, s * 0.34, 0.42, 0.06, 0.13, 0.5, 0.13, -0.2, 0, -s * 0.42));
    helm.add(msh(gCone6(k), gild, s * 0.5, 0.68, 0.02, 0.085, 0.42, 0.085, -0.35, 0, -s * 0.72));
    helm.add(msh(gOcta(k), gild, s * 0.48, 0.24, -0.14, 0.12, 0.58, 0.06, 0.35, 0, -s * 0.95));
    helm.add(msh(gOcta(k), gild, s * 0.62, 0.06, -0.16, 0.1, 0.46, 0.055, 0.35, 0, -s * 1.25));
    helm.add(msh(gOcta(k), plate, s * 0.58, 0.14, -0.1, 0.1, 0.42, 0.055, 0.3, 0, -s * 1.08));
  }
  helm.add(msh(gBox(k), gild, 0, 0.52, -0.05, 0.075, 0.34, 0.62));
  helm.add(msh(gOcta(k), gild, 0, 0.66, 0.25, 0.09, 0.16, 0.12));
  helm.add(msh(gSphere(k), plume, 0, 0.66, -0.22, 0.17, 0.16, 0.3));
  helm.add(msh(gSphere(k), plume, 0, 0.62, -0.4, 0.22, 0.19, 0.32));
  helm.add(msh(gSphere(k), plume, 0, 0.48, -0.56, 0.2, 0.2, 0.28));
  helm.add(msh(gSphere(k), plume, 0, 0.3, -0.62, 0.16, 0.2, 0.2));
  bob.add(helm);

  // --- huge sun/cross tower shield
  const shield = new THREE.Group();
  shield.position.set(-0.74, 1.1, 0.42);
  shield.rotation.set(-0.04, -0.34, 0.03);
  const shieldGeo = k.geo('crusader_shield', () => new THREE.CylinderGeometry(0.5, 0.5, 0.1, 6));
  shield.add(msh(shieldGeo, gild, 0, 0, -0.02, 1.28, 1, 1.86, Math.PI / 2));
  shield.add(msh(shieldGeo, plate, 0, 0, 0.02, 1.12, 1, 1.68, Math.PI / 2));
  shield.add(msh(shieldGeo, steel, 0, 0, 0.07, 0.78, 1, 1.14, Math.PI / 2));
  shield.add(msh(gBox(k), gild, 0, 0, 0.122, 0.085, 1.12, 0.035));
  shield.add(msh(gBox(k), gild, 0, 0.12, 0.122, 0.56, 0.085, 0.035));
  const emblem = new THREE.Group();
  emblem.position.set(0, 0.1, 0.15);
  emblem.add(msh(gCyl8(k), gild, 0, 0, 0, 0.4, 0.06, 0.46, Math.PI / 2));
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    emblem.add(msh(gCone6(k), gild, Math.cos(a) * 0.27, Math.sin(a) * 0.3, 0, 0.06, i % 2 === 0 ? 0.18 : 0.11, 0.045, 0, 0, a - Math.PI / 2));
  }
  emblem.add(noShadow(msh(gOcta(k), emberHdr, 0, 0, 0.05, 0.14, 0.18, 0.05)));
  shield.add(emblem);
  bob.add(shield);

  // --- massive flanged warhammer (glowTip at the head)
  const hammer = new THREE.Group();
  hammer.position.set(0.74, 1.04, 0.52);
  hammer.rotation.set(0.18, 0, -0.26);
  hammer.add(msh(gCyl6(k), steel, 0, 0.46, 0, 0.09, 1.56, 0.09));
  hammer.add(msh(gCyl8(k), dark, 0, 0, 0, 0.125, 0.32, 0.125));
  hammer.add(msh(gOcta(k), gild, 0, -0.34, 0, 0.17, 0.2, 0.17));
  for (const y of [-0.17, 0.15, 1.0]) hammer.add(msh(gCyl8(k), gild, 0, y, 0, 0.15, 0.07, 0.15));
  hammer.add(msh(gBox(k), plate, 0, 1.18, 0, 0.46, 0.42, 0.46));
  for (const s of [-1, 1]) {
    hammer.add(msh(gBox(k), gild, s * 0.3, 1.18, 0, 0.2, 0.52, 0.56));
    hammer.add(msh(gBox(k), steel, s * 0.42, 1.18, 0, 0.06, 0.42, 0.46));
    hammer.add(msh(gBox(k), plate, 0, 1.18, s * 0.3, 0.58, 0.5, 0.2));
    hammer.add(msh(gBox(k), gild, 0, 1.18, s * 0.42, 0.46, 0.42, 0.055));
    hammer.add(noShadow(msh(gOcta(k), hammerGlow.mat, 0, 1.18, s * 0.45, 0.18, 0.24, 0.05)));
  }
  hammer.add(msh(gCone6(k), gild, 0, 1.5, 0, 0.17, 0.34, 0.17));
  hammer.add(msh(gCone6(k), gild, 0, 0.86, 0, 0.15, 0.2, 0.15, Math.PI));
  const glowTip = new THREE.Object3D();
  glowTip.position.set(0, 1.22, 0);
  hammer.add(glowTip);
  bob.add(hammer);

  group.add(shadowDisc(k, 0.62, 0.55));

  return {
    group,
    bob,
    flashUniforms: flash,
    glowTip,
    tick: (t) => {
      const cyc = t * 5.0;
      const step = Math.abs(Math.sin(cyc));
      bob.position.y = step * 0.085 - 0.015;
      bob.rotation.z = Math.sin(cyc) * 0.045;
      bob.rotation.x = 0.02 + Math.max(0, -Math.sin(cyc + 0.3)) * 0.03;
      bob.rotation.y = Math.sin(cyc * 0.5) * 0.045;
      for (let i = 0; i < capePivots.length; i++) {
        capePivots[i].rotation.x = 0.14 + Math.abs(i - 1) * 0.05 + Math.sin(t * 2.4 + i * 0.7) * 0.075 + step * 0.03;
        capePivots[i].rotation.z = (i - 1) * -0.08 + Math.sin(t * 1.9 + i * 0.9) * 0.04;
      }
      hammer.rotation.z = -0.26 + Math.sin(cyc * 0.5 + 0.4) * 0.05;
      hammer.rotation.x = 0.18 + Math.sin(cyc + 0.9) * 0.045;
      hammer.position.y = 1.04 + Math.sin(cyc * 0.5) * 0.018;
      shield.rotation.z = 0.03 + Math.sin(cyc + 0.5) * 0.03;
      shield.rotation.y = -0.34 + Math.sin(t * 1.1) * 0.03;
      emblem.rotation.z = Math.sin(t * 1.3) * 0.1;
      helm.rotation.y = Math.sin(t * 0.9) * 0.07;
      helm.rotation.x = Math.sin(cyc * 0.5) * 0.03;
      setPulse(visorMat, 0, 1 + 0.16 * Math.sin(t * 4.6) + 0.08 * Math.sin(t * 9.3));
      setPulse(hammerGlow, 0, 1 + 0.2 * Math.sin(t * 7.4) + 0.1 * Math.sin(t * 13.1));
      sunCore.rotation.y = t * 1.6;
    },
  };
}

function buildSeraph(k: MeshKit): EnemyView {
  const group = new THREE.Group();
  const bob = new THREE.Group();
  // Drafted at ~4.4u raw; inner figure scale 0.86 gives a ~3.3u raw body before sceneSync's 1.8 boss scale.
  bob.scale.setScalar(0.86);
  group.add(bob);
  const flash: CelUniforms[] = [];
  const ivory = enemyMat(k, flash, { color: '#E7DDC4', rimColor: '#FFFFFF', rimStrength: 0.55 });
  const sSteel = enemyMat(k, flash, { color: '#8E8AA0', rimColor: '#FFF0D0', rimStrength: 0.35 });
  const gild = enemyMat(k, flash, { color: '#E2B44A', rimColor: '#FFF6D0', rimStrength: 0.6 });
  const cloth = enemyMat(k, flash, { color: '#B2263A', rimColor: '#FFD166', rimStrength: 0.32 });
  const feathI = enemyMat(k, flash, { color: '#EDE3CD', rimColor: '#FFE2B0', rimStrength: 0.42 });
  const feathG = enemyMat(k, flash, { color: '#E8C470', rimColor: '#FFF6D8', rimStrength: 0.5 });
  const feathW = enemyMat(k, flash, { color: '#FFF7E6', rimColor: '#FFFFFF', rimStrength: 0.5 });
  const bladeMat = enemyMat(k, flash, { color: '#FF9E3E', rimColor: '#FFE8A8', rimStrength: 0.78 });
  const dark = k.cel('seraphDark', { color: '#2A2434', rimColor: '#FFD9A8', rimStrength: 0.26 });
  const maskMat = pulseMat(k, '#FFF3C8', 3.6);
  const sunCore = pulseMat(k, '#FFE9A8', 3.5);
  const haloPulse = pulseMat(k, '#FFE08A', 3.0);
  const emberMat = instHdrAdd(k, '#FF7A2A', 3.0, 0.3, 0.88);
  const flameMat = instHdrAdd(k, '#FF7A2A', 2.9, 0.28, 0.86);
  const flameCoreMat = instHdrAdd(k, '#FFF2B8', 3.4, 0.3, 0.9);
  const hdrGold = k.hdr('goldTip', PALETTE.gold, HDR.gold);
  const noShadow = (m: THREE.Mesh): THREE.Mesh => { m.castShadow = false; return m; };

  // --- floating armoured skirt, crimson under-robe, gold ribs, front/back tabard sashes
  bob.add(msh(k.geo('seraph_skirt', () => new THREE.CylinderGeometry(0.4, 0.8, 1.3, 8)), ivory, 0, 1.3, 0));
  bob.add(msh(gCyl12(k), gild, 0, 0.63, 0, 1.74, 0.1, 1.74));
  bob.add(msh(k.geo('seraph_underRobe', () => new THREE.CylinderGeometry(0.34, 0.64, 0.62, 8)), cloth, 0, 0.46, 0));
  bob.add(msh(gCyl8(k), gild, 0, 0.15, 0, 0.92, 0.1, 0.92));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    bob.add(msh(gBox(k), gild, Math.sin(a) * 0.6, 1.3, Math.cos(a) * 0.6, 0.085, 1.22, 0.06, -0.3, a, 0));
  }
  bob.add(msh(gBox(k), cloth, 0, 1.04, 0.62, 0.34, 1.26, 0.06, -0.24, 0, 0));
  bob.add(msh(gBox(k), gild, 0, 0.43, 0.775, 0.36, 0.09, 0.065, -0.24, 0, 0));
  bob.add(msh(gBox(k), gild, 0, 1.04, 0.662, 0.06, 1.2, 0.04, -0.24, 0, 0));
  bob.add(msh(gBox(k), gild, 0, 1.64, 0.5, 0.36, 0.08, 0.05, -0.24, 0, 0));
  bob.add(noShadow(msh(gOcta(k), hdrGold, 0, 1.16, 0.68, 0.16, 0.22, 0.06, -0.24, 0, 0)));
  bob.add(msh(gBox(k), cloth, 0, 1.02, -0.62, 0.34, 1.28, 0.06, 0.24, 0, 0));
  bob.add(msh(gBox(k), gild, 0, 0.4, -0.775, 0.36, 0.09, 0.065, 0.24, 0, 0));
  bob.add(msh(gBox(k), gild, 0, 1.02, -0.662, 0.06, 1.22, 0.04, 0.24, 0, 0));
  bob.add(msh(gCyl12(k), gild, 0, 1.78, 0, 1.1, 0.12, 1.0));
  bob.add(msh(gCyl12(k), cloth, 0, 1.88, 0, 1.0, 0.14, 0.9));
  bob.add(noShadow(msh(gOcta(k), sunCore.mat, 0, 1.78, 0.51, 0.16, 0.2, 0.06)));

  // --- broad ivory cuirass with gold sun/cross
  bob.add(msh(gBox(k), sSteel, 0, 1.98, 0, 0.68, 0.16, 0.46));
  bob.add(msh(gBox(k), ivory, 0, 2.2, 0, 1.0, 0.76, 0.56));
  bob.add(msh(gBox(k), ivory, 0, 2.4, 0.02, 0.8, 0.42, 0.62));
  bob.add(msh(gBox(k), gild, 0, 2.28, 0.325, 0.1, 0.68, 0.05));
  bob.add(msh(gBox(k), gild, 0, 2.4, 0.33, 0.7, 0.1, 0.05));
  bob.add(msh(gCyl8(k), gild, 0, 2.3, 0.34, 0.36, 0.07, 0.36, Math.PI / 2));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    bob.add(msh(gCone6(k), gild, Math.cos(a) * 0.23, 2.3 + Math.sin(a) * 0.23, 0.345, 0.06, i % 2 === 0 ? 0.18 : 0.12, 0.045, 0, 0, a - Math.PI / 2));
  }
  bob.add(noShadow(msh(gOcta(k), sunCore.mat, 0, 2.3, 0.385, 0.14, 0.2, 0.06)));
  bob.add(msh(gCyl12(k), cloth, 0, 2.62, 0, 0.76, 0.16, 0.66));
  bob.add(msh(gCyl8(k), ivory, 0, 2.68, 0, 0.7, 0.15, 0.58));
  bob.add(msh(gCyl8(k), gild, 0, 2.75, 0, 0.72, 0.055, 0.6));
  for (const s of [-1, 1]) {
    bob.add(msh(gBox(k), ivory, s * 0.3, 2.86, -0.1, 0.2, 0.4, 0.36, -0.12, 0, -s * 0.28));
    bob.add(msh(gBox(k), gild, s * 0.37, 2.95, -0.11, 0.055, 0.34, 0.38, -0.12, 0, -s * 0.28));
  }

  // --- radiant layered pauldrons with gold shoulder fins
  for (const s of [-1, 1]) {
    bob.add(msh(gSphere(k), ivory, s * 0.78, 2.44, 0, 0.66, 0.48, 0.68));
    bob.add(msh(gSphere(k), sSteel, s * 0.86, 2.2, 0, 0.44, 0.28, 0.52));
    bob.add(msh(gSphere(k), gild, s * 0.8, 2.62, 0, 0.5, 0.26, 0.54));
    bob.add(msh(gCyl8(k), gild, s * 0.78, 2.33, 0, 0.62, 0.07, 0.7));
    bob.add(msh(gOcta(k), gild, s * 1.02, 2.86, -0.02, 0.13, 0.58, 0.07, 0, 0, -s * 0.72));
    bob.add(msh(gOcta(k), ivory, s * 1.18, 2.68, -0.01, 0.11, 0.48, 0.06, 0, 0, -s * 1.05));
    bob.add(msh(gOcta(k), gild, s * 1.2, 2.46, 0, 0.09, 0.38, 0.055, 0, 0, -s * 1.34));
    bob.add(noShadow(msh(gOcta(k), haloPulse.mat, s * 0.84, 2.56, 0.28, 0.11, 0.15, 0.05)));
  }

  // --- trailing crimson sash ribbons behind the shoulders
  const sashPivots: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const piv = new THREE.Group();
    piv.position.set(s * 0.24, 2.54, -0.5);
    piv.rotation.x = 0.22;
    piv.add(msh(gBox(k), cloth, 0, -0.7, -0.02, 0.2, 1.4, 0.05));
    piv.add(msh(gBox(k), gild, 0, -1.42, -0.02, 0.22, 0.08, 0.06));
    piv.add(msh(gBox(k), gild, 0, -0.7, 0.005, 0.045, 1.34, 0.02));
    bob.add(piv);
    sashPivots.push(piv);
  }

  // --- arms: left gauntlet extended in judgement, right arm raised gripping the burning greatsword
  bob.add(msh(gBox(k), ivory, -0.78, 2.24, 0.04, 0.28, 0.46, 0.32, 0, 0, 0.3));
  bob.add(msh(gSphere(k), gild, -0.84, 1.98, 0.12, 0.22, 0.22, 0.22));
  bob.add(msh(gBox(k), ivory, -0.9, 1.82, 0.3, 0.25, 0.25, 0.44, 0.42, 0, 0.1));
  bob.add(msh(gSphere(k), gild, -0.93, 1.72, 0.52, 0.24, 0.26, 0.22));
  bob.add(msh(gBox(k), ivory, -0.93, 1.6, 0.6, 0.2, 0.2, 0.12));
  bob.add(msh(gBox(k), gild, -0.93, 1.8, 0.62, 0.26, 0.07, 0.07));
  bob.add(msh(gBox(k), ivory, 0.76, 2.36, 0.06, 0.28, 0.46, 0.32, 0.25, 0, -0.42));
  bob.add(msh(gSphere(k), gild, 0.86, 2.2, 0.22, 0.22, 0.22, 0.22));
  bob.add(msh(gBox(k), ivory, 0.9, 2.16, 0.42, 0.24, 0.24, 0.42, 0.3, 0, -0.1));
  bob.add(msh(gSphere(k), gild, 0.94, 2.1, 0.58, 0.24, 0.24, 0.24));

  // --- burning greatsword (glowTip at its tip)
  const swordPivot = new THREE.Group();
  swordPivot.position.set(1.08, 2.16, 0.82);
  swordPivot.rotation.set(0.1, 0, -0.92);
  swordPivot.add(msh(gCyl8(k), dark, 0, -0.05, 0, 0.1, 0.5, 0.1));
  swordPivot.add(msh(gOcta(k), gild, 0, -0.34, 0, 0.18, 0.22, 0.18));
  swordPivot.add(msh(gBox(k), gild, 0, 0.26, 0, 0.78, 0.13, 0.18));
  for (const s of [-1, 1]) {
    swordPivot.add(msh(gOcta(k), gild, s * 0.44, 0.3, 0, 0.13, 0.24, 0.15, 0, 0, -s * 0.5));
    swordPivot.add(msh(gOcta(k), gild, s * 0.18, 0.27, 0, 0.1, 0.18, 0.16));
  }
  swordPivot.add(noShadow(msh(gOcta(k), sunCore.mat, 0, 0.28, 0.14, 0.13, 0.17, 0.06)));
  swordPivot.add(msh(gBox(k), bladeMat, 0, 1.42, 0, 0.28, 2.0, 0.075));
  swordPivot.add(msh(gBox(k), gild, 0, 1.42, 0, 0.075, 1.94, 0.11));
  swordPivot.add(msh(gBox(k), gild, 0, 0.45, 0, 0.32, 0.1, 0.11));
  swordPivot.add(msh(gCone4(k), bladeMat, 0, 2.66, 0, 0.28, 0.48, 0.075, 0, Math.PI / 4, 0));
  const flameBlades: { mesh: THREE.Mesh; sx: number; sy: number; sz: number; ph: number }[] = [];
  let fbIdx = 0;
  for (const s of [-1, 1]) {
    for (let j = 0; j < 3; j++) {
      const sx = 0.24, sy = 0.84, sz = 0.1;
      const fb = noShadow(msh(gOcta(k), flameMat.mat, s * 0.135, 0.92 + j * 0.6, 0, sx, sy, sz, 0, 0, 0.06 * s));
      swordPivot.add(fb);
      flameBlades.push({ mesh: fb, sx, sy, sz, ph: fbIdx * 1.37 });
      fbIdx++;
    }
  }
  const flameCore = noShadow(msh(gOcta(k), flameCoreMat.mat, 0, 1.56, 0, 0.17, 2.0, 0.1));
  swordPivot.add(flameCore);
  const tipGlow = noShadow(msh(gOcta(k), flameCoreMat.mat, 0, 2.9, 0, 0.2, 0.46, 0.12));
  swordPivot.add(tipGlow);
  const glowTip = new THREE.Object3D();
  glowTip.position.set(0, 2.95, 0);
  swordPivot.add(glowTip);
  bob.add(swordPivot);

  // --- spinning sun-ray halo behind the head
  const halo = new THREE.Group();
  halo.position.set(0, 3.06, -0.42);
  halo.add(msh(vTorus(k, 'seraph_halo_ring', 0.98, 0.045, 6, 40), gild, 0, 0, 0));
  halo.add(noShadow(msh(vTorus(k, 'seraph_halo_inner', 0.74, 0.03, 5, 32), haloPulse.mat, 0, 0, 0)));
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const long = i % 2 === 0;
    halo.add(msh(gOcta(k), long ? gild : haloPulse.mat, Math.cos(a) * 1.18, Math.sin(a) * 1.18, 0, long ? 0.13 : 0.08, long ? 0.6 : 0.36, 0.055, 0, 0, a - Math.PI / 2));
    const sa = a + Math.PI / 16;
    halo.add(noShadow(msh(gOcta(k), haloPulse.mat, Math.cos(sa) * 0.86, Math.sin(sa) * 0.86, 0.03, 0.07, 0.13, 0.045, 0, 0, sa - Math.PI / 2)));
  }
  bob.add(halo);

  // --- faceless radiant mask + sun-ray crown helm
  const head = new THREE.Group();
  head.position.set(0, 3.02, 0.04);
  head.add(noShadow(msh(gSphereLow(k), maskMat.mat, 0, 0.02, 0.1, 0.4, 0.56, 0.32)));
  head.add(msh(gBox(k), ivory, 0, 0.32, 0, 0.58, 0.2, 0.48));
  head.add(msh(gCone4(k), gild, 0, 0.52, -0.02, 0.3, 0.3, 0.26, 0, Math.PI / 4, 0));
  for (const s of [-1, 1]) {
    head.add(msh(gBox(k), ivory, s * 0.29, 0, 0.02, 0.18, 0.46, 0.4));
    head.add(msh(gBox(k), gild, s * 0.36, 0.06, 0, 0.07, 0.42, 0.42));
    head.add(msh(gBox(k), gild, s * 0.28, 0.14, 0.2, 0.09, 0.34, 0.12));
  }
  head.add(msh(gBox(k), ivory, 0, -0.3, 0.06, 0.4, 0.14, 0.36));
  head.add(msh(gBox(k), gild, 0, -0.22, 0.245, 0.5, 0.07, 0.1));
  for (let i = 0; i < 9; i++) {
    const a = -0.25 + (i / 8) * (Math.PI + 0.5);
    const long = i % 2 === 0;
    head.add(msh(gCone6(k), long ? gild : ivory, Math.cos(a) * 0.62, 0.12 + Math.sin(a) * 0.62 * 0.92, -0.02, 0.11, long ? 0.52 : 0.34, 0.08, 0, 0, a - Math.PI / 2));
  }
  head.add(msh(vTorus(k, 'seraph_crownBand', 0.4, 0.045, 6, 22), gild, 0, 0.1, 0.03));
  head.add(noShadow(msh(gOcta(k), sunCore.mat, 0, 0.44, 0.25, 0.12, 0.2, 0.07)));
  bob.add(head);

  // --- enormous layered wings: primaries (ivory w/ ember tips), gold secondaries, white coverts
  const buildWing = (): THREE.Group => {
    const root = new THREE.Group();
    const layer1 = new THREE.Group();
    for (let i = 0; i < 7; i++) {
      const t = i / 6;
      const phi = 1.12 - t * 1.5;
      const L = 2.4 - t * 0.5 + (i === 0 ? 0.12 : 0);
      const rx = 0.28 + t * 0.42;
      const ry = 0.08 - t * 0.08;
      const zz = -0.03 * i;
      const rz = phi - Math.PI / 2;
      layer1.add(msh(gOcta(k), feathI, rx + 0.12 + Math.cos(phi) * L * 0.5, ry + Math.sin(phi) * L * 0.5, zz, 0.3, L, 0.075, 0, 0, rz));
      layer1.add(noShadow(msh(gOcta(k), emberMat.mat, rx + 0.12 + Math.cos(phi) * (L + 0.08), ry + Math.sin(phi) * (L + 0.08), zz + 0.03, 0.13, 0.36, 0.06, 0, 0, rz)));
      layer1.add(msh(gOcta(k), gild, rx + 0.12 + Math.cos(phi) * 0.28, ry + Math.sin(phi) * 0.28, zz + 0.01, 0.2, 0.5, 0.09, 0, 0, rz));
    }
    const layer2 = new THREE.Group();
    for (let i = 0; i < 6; i++) {
      const t = i / 5;
      const phi = 0.95 - t * 1.28;
      const L = 1.78 - t * 0.46;
      const rx = 0.26 + t * 0.34;
      const ry = 0.06 - t * 0.06;
      layer2.add(msh(gOcta(k), feathG, rx + 0.1 + Math.cos(phi) * L * 0.5, ry + Math.sin(phi) * L * 0.5, 0.085 - 0.012 * i, 0.27, L, 0.07, 0, 0, phi - Math.PI / 2));
    }
    const layer3 = new THREE.Group();
    for (let i = 0; i < 5; i++) {
      const t = i / 4;
      const phi = 0.86 - t * 0.95;
      const L = 1.0 - t * 0.22;
      layer3.add(msh(gOcta(k), feathW, 0.22 + t * 0.22 + Math.cos(phi) * L * 0.5, 0.08 - t * 0.05 + Math.sin(phi) * L * 0.5, 0.16 - t * 0.015, 0.3, L, 0.075, 0, 0, phi - Math.PI / 2));
    }
    root.add(layer1, layer2, layer3);
    return root;
  };
  const wingR = buildWing();
  wingR.position.set(0.4, 2.44, -0.34);
  wingR.rotation.x = 0.08;
  wingR.scale.setScalar(0.86);
  bob.add(wingR);
  const wingL = wingR.clone(true);
  wingL.position.set(-0.4, 2.46, -0.34);
  wingL.scale.set(-0.86, 0.86, 0.86);
  bob.add(wingL);
  for (const s of [-1, 1]) {
    bob.add(msh(gSphere(k), ivory, s * 0.44, 2.46, -0.3, 0.44, 0.38, 0.42));
    bob.add(msh(gSphere(k), gild, s * 0.46, 2.58, -0.3, 0.34, 0.2, 0.34));
  }

  // --- floating embers / glowing feathers
  const floaters: { mesh: THREE.Mesh; r: number; y: number; speed: number; phase: number; amp: number }[] = [];
  for (let i = 0; i < 8; i++) {
    const m = noShadow(msh(gOcta(k), i % 2 === 0 ? emberMat.mat : flameCoreMat.mat, 0, 1.5, 0, 0.11, 0.2, 0.07));
    bob.add(m);
    floaters.push({ mesh: m, r: 1.3 + (i % 4) * 0.32, y: 1.2 + (i % 5) * 0.55, speed: 0.5 + (i % 3) * 0.25, phase: i * 0.9, amp: 0.18 + (i % 3) * 0.08 });
  }

  group.add(shadowDisc(k, 1.05, 0.45));

  // --- giant warm holy-gold aura: raw quad = (7.0u * 2 * 1.12) / 1.8 so that after sceneSync's 1.8 group scale
  //     the world quad is 7.0 * 2 * 1.12 (ring radius ≈ 6.74u, matching the 7.0u gameplay aura convention).
  const auraMesh = fx(new THREE.Mesh(k.geo('holy_aura_quad', () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), k.holyAura('#FFE9A8', '#FF8A3A')), 1);
  const auraSize = (7.0 * 2 * 1.12) / 1.8;
  auraMesh.scale.set(auraSize, 2, auraSize);
  auraMesh.position.y = 0.062;
  auraMesh.renderOrder = 3;
  group.add(auraMesh);

  // --- radiant absorb-shield bubble: geometry r 1.25 × base scale 1.34 = 1.675 raw (≈ 3.0u world), envelops armour + crown.
  //     sceneSync.syncShield owns visibility + pulsing scale; tick only drives shader uniforms.
  const bubbleMat = k.trackMat(createAbsorbShieldMaterial('#FFD36A', '#FFFFFF'));
  const shieldMesh = new THREE.Mesh(k.geo('seraph_shield_bubble', () => new THREE.SphereGeometry(1.25, 28, 18)), bubbleMat);
  shieldMesh.position.y = 1.94;
  shieldMesh.scale.setScalar(1.34);
  fx(shieldMesh, 1);
  shieldMesh.renderOrder = 4;
  shieldMesh.visible = true;
  group.add(shieldMesh);

  return {
    group,
    bob,
    flashUniforms: flash,
    auraMesh,
    shieldMesh,
    glowTip,
    tick: (t) => {
      // slow ominous hover
      bob.position.y = 0.12 + Math.sin(t * 1.1) * 0.07;
      bob.rotation.x = 0.03 + Math.sin(t * 0.8) * 0.012;
      bob.rotation.z = Math.sin(t * 0.7) * 0.02;
      bob.rotation.y = Math.sin(t * 0.55) * 0.04;
      // slow wing beats + layered feather ripple
      const flap = Math.sin(t * 1.3);
      const lift = 0.06 + flap * 0.11;
      wingR.rotation.z = lift;
      wingL.rotation.z = -lift;
      wingR.rotation.y = -0.1 + Math.cos(t * 1.3) * 0.05;
      wingL.rotation.y = 0.1 - Math.cos(t * 1.3) * 0.05;
      (wingR.children[1] as THREE.Object3D).rotation.z = Math.sin(t * 1.3 - 0.4) * 0.035;
      (wingR.children[2] as THREE.Object3D).rotation.z = Math.sin(t * 1.3 - 0.8) * 0.05;
      (wingL.children[1] as THREE.Object3D).rotation.z = -Math.sin(t * 1.3 - 0.4) * 0.035;
      (wingL.children[2] as THREE.Object3D).rotation.z = -Math.sin(t * 1.3 - 0.8) * 0.05;
      // halo spin + pulse
      halo.rotation.z = t * 0.5;
      halo.position.y = 3.06 + Math.sin(t * 1.3) * 0.04;
      halo.scale.setScalar(1 + 0.025 * Math.sin(t * 2.6));
      setPulse(haloPulse, 0, 1 + 0.12 * Math.sin(t * 3.4) + 0.05 * Math.sin(t * 7.1));
      // head sway
      head.rotation.y = Math.sin(t * 0.6) * 0.1;
      head.rotation.x = Math.sin(t * 0.9) * 0.03;
      // sword sweep + flame pulse
      swordPivot.rotation.x = 0.1 + Math.sin(t * 1.15 + 0.5) * 0.035;
      swordPivot.rotation.z = -0.92 + Math.sin(t * 0.9) * 0.045;
      swordPivot.position.y = 2.16 + Math.sin(t * 1.1 + 0.6) * 0.03;
      for (const fb of flameBlades) {
        fb.mesh.scale.set(fb.sx * (1 + 0.2 * Math.sin(t * 11 + fb.ph)), fb.sy * (1 + 0.08 * Math.sin(t * 7.3 + fb.ph)), fb.sz * (1 + 0.15 * Math.sin(t * 9.1 + fb.ph)));
      }
      flameCore.scale.set(0.17 * (1 + 0.14 * Math.sin(t * 8.6)), 2.0 * (1 + 0.05 * Math.sin(t * 6.2)), 0.1 * (1 + 0.2 * Math.sin(t * 10.3)));
      tipGlow.scale.set(0.2 * (1 + 0.2 * Math.sin(t * 12.3)), 0.46 * (1 + 0.1 * Math.sin(t * 9.4)), 0.12 * (1 + 0.2 * Math.sin(t * 10.7)));
      setPulse(flameMat, 0, 1 + 0.2 * Math.sin(t * 9.3) + 0.09 * Math.sin(t * 15.7));
      setPulse(flameCoreMat, 0, 1 + 0.15 * Math.sin(t * 12.1 + 1));
      setPulse(emberMat, 0, 1 + 0.16 * Math.sin(t * 5.4) + 0.07 * Math.sin(t * 9.7));
      setPulse(maskMat, 0, 1 + 0.07 * Math.sin(t * 3.1) + 0.04 * Math.sin(t * 7.3));
      setPulse(sunCore, 0, 1 + 0.1 * Math.sin(t * 4.2) + 0.05 * Math.sin(t * 8.9));
      for (let i = 0; i < sashPivots.length; i++) {
        sashPivots[i].rotation.x = 0.22 + Math.sin(t * 1.6 + i * 0.8) * 0.09 - flap * 0.05;
        sashPivots[i].rotation.z = Math.sin(t * 1.2 + i * 1.1) * 0.06;
      }
      for (const fl of floaters) {
        const a = t * fl.speed + fl.phase;
        fl.mesh.position.set(Math.cos(a) * fl.r, fl.y + Math.sin(t * 1.7 + fl.phase) * fl.amp, Math.sin(a) * fl.r * 0.8 - 0.15);
        fl.mesh.rotation.y = a * 1.5;
        const sc = 0.8 + 0.3 * Math.sin(t * 3.1 + fl.phase);
        fl.mesh.scale.set(0.11 * sc, 0.2 * sc, 0.07 * sc);
      }
      // shield bubble shader uniforms (visibility + scale driven by sceneSync.syncShield)
      bubbleMat.uniforms.uTime.value = t;
      bubbleMat.uniforms.uPower.value = 1.08 + 0.08 * Math.sin(t * 2.2);
    },
  };
}

export function buildEnemy(k: MeshKit, type: EnemyType): EnemyView {
  switch (type) {
    case 'crossbowman':
      return buildCrossbowman(k);
    case 'zealot':
      return buildZealot(k);
    case 'cleric':
      return buildCleric(k);
    case 'paladin':
      return buildPaladin(k);
    case 'battering_ram':
      return buildBatteringRam(k);
    case 'inquisitor':
      return buildInquisitor(k);
    case 'crusader':
      return buildCrusader(k);
    case 'seraph':
      return buildSeraph(k);
    default:
      return buildEnemyLegacy(k, type);
  }
}

/* ================================================================== */
/* Vampire Towers                                                      */
/* ================================================================== */

export interface TowerTickState {
  auraSlowed: boolean;
  beaconBoosted: boolean;
  beaconProtected: boolean;
  /** Tower is currently disabled by a crossbow bolt / inquisitor smite. */
  disabled?: boolean;
  /** 0..1 normalised beam ramp heat (beam tower lens glow). */
  beamHeat?: number;
  /** True while a continuous beam / flame cone is firing. */
  firing?: boolean;
  /** Aim yaw in radians for turret-like towers (ballista / furnace / beam head), if used. */
  aimYaw?: number;
}

export interface TowerView {
  group: THREE.Group;
  topY: number;
  recoil: number;
  /** Height of the beam emitter / muzzle above the tower origin (defaults to topY). */
  muzzleY?: number;
  tick(time: number, dt: number, st: TowerTickState): void;
}

function buildTowerPlinth(k: MeshKit): THREE.Group {
  const base = new THREE.Group();
  const obsidian = k.cel('obsidian', { color: PALETTE.obsidian, rimColor: '#FF5577', rimStrength: 0.38 });
  const obsidianLight = k.cel('obsidianLight', { color: PALETTE.obsidianLight, rimColor: '#C0CCFF', rimStrength: 0.3 });
  const octGeo = k.geo('tower_base_oct', () => new THREE.CylinderGeometry(0.84, 0.96, 0.26, 8));
  base.add(msh(octGeo, obsidian, 0, 0.13, 0));
  base.add(msh(gCyl8(k), obsidianLight, 0, 0.31, 0, 1.5, 0.12, 1.5, 0, Math.PI / 8));
  const ring = fx(
    new THREE.Mesh(
      k.geo('tower_rune_ring', () => new THREE.TorusGeometry(0.63, 0.028, 5, 26).rotateX(Math.PI / 2)),
      k.hdr('runeCrimson', PALETTE.crimson, 2.2),
    ),
    0,
  );
  ring.position.y = 0.385;
  ring.castShadow = false;
  base.add(ring);
  // 4 corner studs
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const stud = msh(gOcta(k), k.hdr('runeCrimson', PALETTE.crimson, 2.2), Math.cos(a) * 0.72, 0.2, Math.sin(a) * 0.72, 0.11, 0.14, 0.11);
    stud.castShadow = false;
    base.add(stud);
  }
  return base;
}

function buildSpireTower(k: MeshKit, level: 1 | 2 | 3, branch: TowerBranch | null): TowerView {
  const group = new THREE.Group();
  group.add(buildTowerPlinth(k));
  const obsidian = k.cel('obsidian', { color: PALETTE.obsidian, rimColor: '#FF5577', rimStrength: 0.38 });
  const obsidianLight = k.cel('obsidianLight', { color: PALETTE.obsidianLight, rimColor: '#C0CCFF', rimStrength: 0.3 });
  const crimson = k.hdr('crystalCrimson', PALETTE.crimson, HDR.crimson);
  const crimsonCore = k.hdr('crystalCore', '#FF6A82', HDR.crimsonCore);
  const status = new THREE.Group();
  let statusY = 3.9;
  const tickFns: ((time: number, dt: number, st: TowerTickState) => void)[] = [];
  let topY = 2.6;

  if (level === 3 && branch === 'A') {
    // Crimson Impale — twin curved obsidian blades around an elongated ruby lance.
    const column = k.geo('spire_impale_column', () => new THREE.CylinderGeometry(0.28, 0.5, 2.0, 6));
    group.add(msh(column, obsidian, 0, 1.36, 0, 1, 1, 1, 0, Math.PI / 6));
    group.add(msh(gCyl8(k), obsidianLight, 0, 0.72, 0, 1.02, 0.12, 1.02));
    group.add(msh(gCyl8(k), obsidianLight, 0, 2.32, 0, 0.78, 0.1, 0.78));
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const rib = msh(gBox(k), obsidianLight, Math.cos(a) * 0.36, 1.36, Math.sin(a) * 0.36, 0.1, 1.55, 0.1, 0.14 * Math.sin(a), 0, -0.14 * Math.cos(a));
      group.add(rib);
    }
    const bladeGroup = new THREE.Group();
    bladeGroup.position.y = 3.1;
    const R = 0.98;
    const arcLen = 2.25;
    const torusArc = k.geo('spire_blade_arc', () => new THREE.TorusGeometry(R, 0.095, 5, 14, arcLen));
    const bladeR = msh(torusArc, obsidian, -0.56, 0, 0, 1, 1, 1.45, 0, 0, -arcLen / 2);
    const bladeL = msh(torusArc, obsidian, 0.56, 0, 0, 1, 1, 1.45, 0, 0, Math.PI - arcLen / 2);
    bladeGroup.add(bladeL, bladeR);
    // blade edge glints
    const glintR = msh(torusArc, k.hdr('bladeGlint', PALETTE.crimson, 1.9), -0.56, 0, 0.075, 0.94, 0.32, 1.36, 0, 0, -arcLen / 2);
    const glintL = msh(torusArc, k.hdr('bladeGlint', PALETTE.crimson, 1.9), 0.56, 0, 0.075, 0.94, 0.32, 1.36, 0, 0, Math.PI - arcLen / 2);
    glintR.castShadow = false;
    glintL.castShadow = false;
    bladeGroup.add(glintR, glintL);
    group.add(bladeGroup);
    const lance = new THREE.Group();
    lance.position.y = 3.15;
    lance.add(msh(gOcta(k), crimson, 0, 0, 0, 0.4, 3.7, 0.4));
    const lanceCore = msh(gOcta(k), crimsonCore, 0, 0.05, 0, 0.2, 2.9, 0.2);
    lanceCore.castShadow = false;
    lance.add(lanceCore);
    group.add(lance);
    topY = 3.9;
    statusY = 4.55;
    let recoil = 0;
    tickFns.push((t, dt) => {
      lance.rotation.y = t * 1.2;
      lanceCore.rotation.y = -t * 1.8;
      const hover = Math.sin(t * 2.0) * 0.06;
      lance.position.y = 3.15 + hover;
      lance.scale.y = 1 + Math.sin(t * 5.2) * 0.025;
      bladeGroup.rotation.y = Math.sin(t * 0.9) * 0.1;
      if (recoil > 0) {
        recoil = Math.max(0, recoil - dt * 6.5);
        const r = recoil * recoil;
        lance.position.z = -r * 0.34;
        lance.scale.y = 1 - r * 0.12;
        bladeGroup.position.z = -r * 0.12;
      } else {
        lance.position.z = 0;
        bladeGroup.position.z = 0;
      }
    });
    statusY = 4.55;
    const view: TowerView = {
      group,
      topY,
      recoil: 0,
      tick: (t, dt, st) => {
        if (view.recoil > 0) {
          recoil = 1;
          view.recoil = 0;
        }
        for (const fn of tickFns) fn(t, dt, st);
      },
    };
    group.add(status);
    status.position.y = statusY;
    return view;
  }

  // Base shaft for Lv1 / Lv2 / Bat Roost (and Bat Roost variant)
  const isRoost = level === 3 && branch === 'B';
  const shaftH = isRoost ? 1.85 : level === 2 ? 1.75 : 1.5;
  const columnGeo = k.geo(`spire_column_${shaftH}`, () => new THREE.CylinderGeometry(0.24, 0.46, shaftH, 6));
  group.add(msh(columnGeo, obsidian, 0, 0.36 + shaftH / 2, 0, 1, 1, 1, 0, Math.PI / 6));
  group.add(msh(gCyl8(k), obsidianLight, 0, 0.62, 0, 1.0, 0.11, 1.0));
  group.add(msh(gCyl8(k), obsidianLight, 0, 0.36 + shaftH * 0.62, 0, 0.83, 0.1, 0.83));
  const ribCount = isRoost ? 4 : level === 2 ? 4 : 3;
  const ribH = shaftH * 0.86;
  for (let i = 0; i < ribCount; i++) {
    const a = (i * Math.PI * 2) / ribCount + 0.4;
    const tilt = isRoost ? 0.38 : 0.16;
    const rib = msh(gBox(k), obsidianLight, Math.cos(a) * (0.36 + (isRoost ? 0.15 : 0.02)), 0.5 + ribH * 0.5, Math.sin(a) * (0.36 + (isRoost ? 0.15 : 0.02)), 0.085, ribH, 0.085, tilt * Math.sin(a), 0, -tilt * Math.cos(a));
    group.add(rib);
  }
  const headY = 0.36 + shaftH + 0.52;

  if (isRoost) {
    // Gothic belfry cage crown + orbiting bats
    const cageY = 0.36 + shaftH + 0.2;
    group.add(msh(gCyl8(k), obsidianLight, 0, cageY - 0.15, 0, 1.14, 0.13, 1.14));
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      group.add(msh(gCyl6(k), obsidian, Math.cos(a) * 0.43, cageY + 0.36, Math.sin(a) * 0.43, 0.16, 0.92, 0.16));
      // arch braces
      group.add(msh(gBox(k), obsidian, Math.cos(a + 0.785) * 0.3, cageY + 0.75, Math.sin(a + 0.785) * 0.3, 0.07, 0.5, 0.07, 0, 0, 0));
    }
    const roof = msh(gCone4(k), obsidian, 0, cageY + 1.12, 0, 1.28, 0.72, 1.28, 0, Math.PI / 4);
    group.add(roof);
    group.add(msh(gCone6(k), obsidianLight, 0, cageY + 1.66, 0, 0.26, 0.6, 0.26));
    const orb = msh(gOcta(k), crimson, 0, cageY + 0.15, 0, 0.42, 0.56, 0.42);
    orb.castShadow = false;
    group.add(orb);
    const orbCore = msh(gOcta(k), crimsonCore, 0, cageY + 0.15, 0, 0.2, 0.28, 0.2);
    orbCore.castShadow = false;
    group.add(orbCore);
    // mini bats
    const bats: { grp: THREE.Group; wingL: THREE.Mesh; wingR: THREE.Mesh; phase: number }[] = [];
    const batBodyGeo = gOcta(k);
    const wingGeo = k.geo('bat_wing', () => new THREE.ConeGeometry(0.5, 1, 3));
    const batMat = k.cel('batMat', { color: '#181522', rimColor: '#FF5577', rimStrength: 0.4 });
    for (let i = 0; i < 4; i++) {
      const bat = new THREE.Group();
      bat.add(msh(batBodyGeo, batMat, 0, 0, 0, 0.15, 0.13, 0.26));
      const wingL = msh(wingGeo, batMat, -0.17, 0.02, 0, 0.34, 0.05, 0.3, 0, 0, Math.PI / 2);
      const wingR = msh(wingGeo, batMat, 0.17, 0.02, 0, 0.34, 0.05, 0.3, 0, 0, -Math.PI / 2);
      bat.add(wingL, wingR);
      const eye = msh(gOcta(k), k.hdr('batEye', PALETTE.crimson, 2.6), 0, 0.03, 0.13, 0.045, 0.045, 0.045);
      eye.castShadow = false;
      bat.add(eye);
      group.add(bat);
      bats.push({ grp: bat, wingL, wingR, phase: i * (Math.PI / 2) });
    }
    tickFns.push((t) => {
      orb.rotation.y = t * 1.6;
      orb.scale.setScalar(1 + Math.sin(t * 4.2) * 0.06);
      orbCore.rotation.y = -t * 2.4;
      for (const b of bats) {
        const a = t * 1.65 + b.phase;
        b.grp.position.set(Math.cos(a) * 0.92, cageY + 0.35 + Math.sin(t * 2.2 + b.phase) * 0.16, Math.sin(a) * 0.92);
        b.grp.rotation.y = -a;
        const flap = Math.sin(t * 16 + b.phase) * 0.7;
        b.wingL.rotation.y = 0;
        b.wingL.rotation.x = 0;
        b.wingL.rotation.z = Math.PI / 2 + flap;
        b.wingR.rotation.z = -Math.PI / 2 - flap;
      }
    });
    // shared status marker
    group.add(status);
    status.position.y = cageY + 2.3;
    const view: TowerView = {
      group,
      topY: 2.6,
      recoil: 0,
      tick: (t, dt, st) => {
        tickFns.forEach((fn) => fn(t, dt, st));
      },
    };
    return view;
  }

  // Lv1 / Lv2 floating crystal + optional outer shards
  const crystal = new THREE.Group();
  crystal.position.y = headY;
  crystal.add(msh(gOcta(k), crimson, 0, 0, 0, 0.56, 0.86, 0.56));
  const core = msh(gOcta(k), crimsonCore, 0, 0, 0, 0.22, 0.4, 0.22);
  core.castShadow = false;
  crystal.add(core);
  group.add(crystal);

  const shards: THREE.Mesh[] = [];
  if (level === 2) {
    for (let i = 0; i < 2; i++) {
      const shard = msh(gOcta(k), crimson, 0, headY - 0.1, 0, 0.22, 0.5, 0.22);
      shard.castShadow = false;
      group.add(shard);
      shards.push(shard);
    }
  }
  tickFns.push((t) => {
    crystal.position.y = headY + Math.sin(t * 2.2) * 0.115;
    crystal.rotation.y = t * 1.35;
    core.rotation.y = -t * 2.1;
    shards.forEach((s, i) => {
      const a = t * 1.7 + i * Math.PI;
      s.position.set(Math.cos(a) * 0.62, headY - 0.12 + Math.sin(t * 2.6 + i) * 0.12, Math.sin(a) * 0.62);
      s.rotation.y = a * 1.4;
    });
  });
  group.add(status);
  status.position.y = headY + 1.15;
  const view: TowerView = {
    group,
    topY: headY + 0.3,
    recoil: 0,
    tick: (t, dt, st) => {
      tickFns.forEach((fn) => fn(t, dt, st));
    },
  };
  return view;
}

function buildCauldronTower(k: MeshKit, level: 1 | 2 | 3, branch: TowerBranch | null): TowerView {
  const group = new THREE.Group();
  group.add(buildTowerPlinth(k));
  const iron = k.cel('iron', { color: '#20212C', rimColor: '#A8B4D8', rimStrength: 0.32 });
  const ironDark = k.cel('ironDark', { color: '#171822', rimColor: '#FF8866', rimStrength: 0.25 });
  const brass = k.cel('brass', { color: '#8A6428', rimColor: '#FFD166', rimStrength: 0.4 });
  const boil = k.boil(branch === 'A' ? 'scarlet' : branch === 'B' ? 'tar' : 'crimson');

  // Tripod legs leaning inward
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3 + 0.5;
    const leg = msh(gCyl6(k), iron, Math.cos(a) * 0.46, 0.52, Math.sin(a) * 0.46, 0.15, 1.12, 0.15);
    leg.lookAt(new THREE.Vector3(0, 1.25, 0));
    // lookAt aligns +Z; rotate so cylinder's Y axis tilts toward bowl
    leg.rotateX(Math.PI / 2);
    group.add(leg);
    // foot claw
    group.add(msh(gSphereLow(k), ironDark, Math.cos(a) * 0.58, 0.08, Math.sin(a) * 0.58, 0.24, 0.16, 0.24));
  }
  // Bowl (bottom hemisphere)
  const bowlGeo = k.geo('cauldron_bowl', () => new THREE.SphereGeometry(0.64, 18, 9, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2));
  const bowl = msh(bowlGeo, iron, 0, 1.04, 0);
  group.add(bowl);
  const rim = msh(k.geo('cauldron_rim', () => new THREE.TorusGeometry(0.64, 0.058, 6, 22)), ironDark, 0, 1.04, 0, 1, 1, 1, Math.PI / 2);
  group.add(rim);
  // Liquid surface
  const liquidGeo = k.geo('cauldron_liquid', () => new THREE.CircleGeometry(0.575, 28).rotateX(-Math.PI / 2));
  const liquid = new THREE.Mesh(liquidGeo, boil);
  liquid.position.y = 1.068;
  liquid.castShadow = false;
  liquid.receiveShadow = false;
  group.add(liquid);

  if (level >= 2) {
    // glowing rim rivets
    const rivetMat = k.hdr('runeCrimson', PALETTE.crimson, 2.2);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8;
      const r = msh(gOcta(k), rivetMat, Math.cos(a) * 0.68, 1.045, Math.sin(a) * 0.68, 0.11, 0.13, 0.11);
      r.castShadow = false;
      group.add(r);
    }
  }

  if (level === 3 && branch === 'A') {
    // 3 brass chimney vents around the rim
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3 + 0.25;
      const vent = new THREE.Group();
      vent.position.set(Math.cos(a) * 0.66, 1.13, Math.sin(a) * 0.66);
      vent.rotation.y = -a + Math.PI / 2;
      const tube = msh(k.geo('vent_tube', () => new THREE.CylinderGeometry(0.075, 0.1, 0.56, 6)), brass, 0, 0, 0, 1, 1, 1, 0.3);
      vent.add(tube);
      const lip = msh(k.geo('vent_lip', () => new THREE.TorusGeometry(0.085, 0.025, 5, 10)), brass, 0, 0.27, -0.085, 1, 1, 1, Math.PI / 2 + 0.3);
      vent.add(lip);
      const glow = msh(gOcta(k), k.hdr('ventGlow', '#FF6A2A', 2.8), 0, 0.22, -0.07, 0.09, 0.12, 0.09);
      glow.castShadow = false;
      vent.add(glow);
      group.add(vent);
    }
  }
  if (level === 3 && branch === 'B') {
    // jagged obsidian stalagmite spikes around the tripod base
    const spikeGeo = k.geo('tar_spike', () => new THREE.ConeGeometry(0.5, 1, 4));
    const spikeMat = k.cel('tarSpike', { color: '#241433', rimColor: PALETTE.violet, rimStrength: 0.55 });
    const angles = [0.15, 0.95, 1.8, 2.55, 3.4, 4.3, 5.15, 5.9];
    angles.forEach((a, i) => {
      const h = 0.45 + (i % 3) * 0.18;
      const r = i % 2 === 0 ? 0.78 : 0.68;
      group.add(msh(spikeGeo, spikeMat, Math.cos(a) * r, 0.36 + h * 0.5, Math.sin(a) * r, 0.26, h, 0.26, 0.1 * Math.sin(a), a, 0.12 * Math.cos(a)));
    });
  }

  // status marker
  const status = new THREE.Group();
  status.position.y = 2.35;
  group.add(status);

  let recoil = 1;
  const view: TowerView = {
    group,
    topY: 1.7,
    recoil: 0,
    tick: (_t, dt) => {
      if (view.recoil > 0) {
        recoil = 1;
        view.recoil = 0;
      }
      if (recoil > 0) recoil = Math.max(0, recoil - dt * 7);
      const r = recoil * recoil;
      bowl.scale.set(1 + r * 0.05, 1 - r * 0.08, 1 + r * 0.05);
      liquid.position.y = 1.068 - r * 0.03;
    },
  };
  return view;
}

function buildObeliskTower(k: MeshKit, level: 1 | 2 | 3, branch: TowerBranch | null): TowerView {
  const group = new THREE.Group();
  group.add(buildTowerPlinth(k));
  const stone = k.cel('monolith', { color: '#2B2C3E', rimColor: '#FF5577', rimStrength: 0.35 });
  const stone2 = k.cel('monolith2', { color: '#3A3C52', rimColor: '#FFD166', rimStrength: 0.35 });
  const crimson = k.hdr('crystalCrimson', PALETTE.crimson, HDR.crimson);
  const gold = k.hdr('beaconGold', PALETTE.gold, HDR.gold);
  const goldCloth = k.cel('goldTrim', { color: PALETTE.goldAntique, rimColor: '#FFE8A8', rimStrength: 0.35 });

  // Rune plinth cap
  group.add(msh(gCyl8(k), stone, 0, 0.44, 0, 1.2, 0.16, 1.2, 0, Math.PI / 8));
  // 4 rune glyph blocks
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const glyph = msh(gBox(k), k.hdr('runeCrimson', PALETTE.crimson, 2.2), Math.cos(a) * 0.55, 0.44, Math.sin(a) * 0.55, 0.07, 0.16, 0.2, 0, -a, 0);
    glyph.castShadow = false;
    group.add(glyph);
  }

  // 3 floating trapezoidal blocks
  const blockGeos = [
    k.geo('obelisk_block0', () => new THREE.CylinderGeometry(0.38, 0.48, 0.44, 4).rotateY(Math.PI / 4)),
    k.geo('obelisk_block1', () => new THREE.CylinderGeometry(0.3, 0.39, 0.4, 4).rotateY(Math.PI / 4)),
    k.geo('obelisk_block2', () => new THREE.CylinderGeometry(0.21, 0.3, 0.36, 4).rotateY(Math.PI / 4)),
  ];
  const blocks = blockGeos.map((geo, i) =>
    msh(geo, i % 2 === 0 ? stone : stone2, 0, [1.02, 1.57, 2.09][i], 0, 1, 1, 1, 0, i * 0.35, 0),
  );
  blocks.forEach((b) => group.add(b));

  // Level 2: glowing crimson veins between blocks
  const veinMat = k.hdr('veinCrimson', PALETTE.crimson, 2.6);
  if (level >= 2) {
    for (const y of [1.3, 1.84]) {
      const vein = msh(gOcta(k), veinMat, 0, y, 0, 0.26, 0.16, 0.26);
      vein.castShadow = false;
      group.add(vein);
    }
  }

  const orbiters: { grp: THREE.Group; radius: number; y: number; speed: number; phase: number }[] = [];
  const beaconRings: THREE.Mesh[] = [];
  const localTicks: ((t: number, dt: number) => void)[] = [];

  if (level === 3 && branch === 'A') {
    // Blood Tithe: 4 floating crimson chalices + top orb
    const cupGeo = k.geo('chalice_cup', () => new THREE.CylinderGeometry(0.16, 0.06, 0.22, 6));
    const stemGeo = k.geo('chalice_stem', () => new THREE.CylinderGeometry(0.035, 0.05, 0.16, 5));
    const baseGeo = k.geo('chalice_base', () => new THREE.CylinderGeometry(0.11, 0.13, 0.04, 6));
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      g.add(msh(cupGeo, stone2, 0, 0.02, 0));
      g.add(msh(gCyl6(k), goldCloth, 0, 0.14, 0, 0.36, 0.035, 0.36));
      const wine = msh(gCyl8(k), crimson, 0, 0.135, 0, 0.27, 0.035, 0.27);
      wine.castShadow = false;
      g.add(wine);
      g.add(msh(stemGeo, goldCloth, 0, -0.15, 0));
      g.add(msh(baseGeo, goldCloth, 0, -0.24, 0));
      g.rotation.x = 0.3;
      group.add(g);
      orbiters.push({ grp: g, radius: 0.92, y: 2.05 + (i % 2) * 0.55, speed: 1.15, phase: i * (Math.PI / 2) });
    }
    const orb = msh(gOcta(k), crimson, 0, 2.78, 0, 0.34, 0.46, 0.34);
    orb.castShadow = false;
    group.add(orb);
    localTicks.push((t) => {
      orb.rotation.y = t * 1.6;
      orb.scale.set(0.34 + Math.sin(t * 3.2) * 0.03, 0.46 + Math.sin(t * 3.2) * 0.04, 0.34 + Math.sin(t * 3.2) * 0.03);
      orb.position.y = 2.78 + Math.sin(t * 2.1) * 0.07;
    });
  } else if (level === 3 && branch === 'B') {
    // Coven Beacon: golden-crimson eclipse ring crown, beam + pulsing protective aura rings
    const crown = new THREE.Group();
    crown.position.y = 2.68;
    const ringGeo = k.geo('beacon_ring', () => new THREE.TorusGeometry(0.44, 0.07, 6, 26));
    crown.add(msh(ringGeo, goldCloth, 0, 0, 0, 1, 1, 1, Math.PI / 2));
    const innerRing = msh(k.geo('beacon_ring_inner', () => new THREE.TorusGeometry(0.3, 0.035, 5, 22)), gold, 0, 0.02, 0, 1, 1, 1, Math.PI / 2);
    innerRing.castShadow = false;
    crown.add(innerRing);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8;
      const ray = i % 2 === 0
        ? msh(gCone6(k), goldCloth, Math.cos(a) * 0.62, 0, Math.sin(a) * 0.62, 0.13, 0.34, 0.13, Math.PI / 2, -a + Math.PI / 2, 0)
        : msh(gCone6(k), crimson, Math.cos(a) * 0.54, 0, Math.sin(a) * 0.54, 0.08, 0.2, 0.08, Math.PI / 2, -a + Math.PI / 2, 0);
      if (i % 2 !== 0) ray.castShadow = false;
      crown.add(ray);
    }
    const eclipseOrb = msh(gOcta(k), gold, 0, 0.05, 0, 0.3, 0.42, 0.3);
    eclipseOrb.castShadow = false;
    crown.add(eclipseOrb);
    group.add(crown);
    localTicks.push((t) => {
      crown.rotation.y = t * 0.75;
      crown.position.y = 2.68 + Math.sin(t * 2.0) * 0.07;
      eclipseOrb.rotation.y = -t * 2.0;
    });

    // vertical soft light beam
    const beamGeo = k.geo('beacon_beam', () => new THREE.CylinderGeometry(1.25, 0.42, 8.5, 18, 1, true));
    const beamMesh = fx(new THREE.Mesh(beamGeo, k.beam('gold', PALETTE.gold)), 1);
    beamMesh.position.y = 2.8 + 4.25;
    beamMesh.renderOrder = 4;
    group.add(beamMesh);

    // pulsing protective gold aura rings on the ground at the true aura radius
    const ringGeo1 = k.geo('range_ring_thin', () => new THREE.TorusGeometry(1, 0.011, 4, 72).rotateX(Math.PI / 2));
    const auraMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(PALETTE.gold).multiplyScalar(1.6),
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    k.trackMat(auraMat);
    for (const r of [5.6, 3.6]) {
      const ring = fx(new THREE.Mesh(ringGeo1, auraMat), 1);
      ring.position.y = 0.07;
      ring.scale.set(r, 1, r);
      ring.renderOrder = 3;
      group.add(ring);
      beaconRings.push(ring);
    }
    localTicks.push((t) => {
      const pulse = 1 + Math.sin(t * 3.2) * 0.025;
      for (const ring of beaconRings) {
        const r = ring.userData.baseR ?? (ring.userData.baseR = ring.scale.x);
        ring.scale.set(r * pulse, 1, r * pulse);
      }
      auraMat.opacity = 0.4 + 0.2 * Math.sin(t * 3.2);
    });
  } else {
    // small crown crystal on Lv1/Lv2
    const gem = msh(gOcta(k), crimson, 0, 2.5, 0, 0.22, 0.34, 0.22);
    gem.castShadow = false;
    group.add(gem);
    localTicks.push((t) => {
      gem.rotation.y = t * 1.8;
      gem.position.y = 2.5 + Math.sin(t * 2.4) * 0.06;
    });
  }

  // status marker
  const status = new THREE.Group();
  status.position.y = 3.55;
  group.add(status);

  const view: TowerView = {
    group,
    topY: 2.5,
    recoil: 0,
    tick: (t, dt) => {
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i];
        const baseY = [1.02, 1.57, 2.09][i];
        const dir = i % 2 === 0 ? 1 : -1;
        b.rotation.y = dir * t * (0.42 + i * 0.16) + i * 0.35;
        b.position.y = baseY + Math.sin(t * 1.7 + i * 1.3) * (0.045 + i * 0.015);
        b.position.x = Math.sin(t * 0.9 + i) * 0.025;
      }
      for (const o of orbiters) {
        if (o.radius <= 0) continue;
        const a = t * o.speed + o.phase;
        o.grp.position.set(Math.cos(a) * o.radius, o.y + Math.sin(t * 2.4 + o.phase) * 0.12, Math.sin(a) * o.radius);
        o.grp.rotation.y = -a + Math.PI / 2;
      }
      for (const fn of localTicks) fn(t, dt);
    },
  };
  return view;
}

/* ================================================================== */
/* Studio Edition towers: Crimson Ray · Stormfang Coil · Bone          */
/* Ballista · Bloodflame Furnace (Lv1 / Lv2 / Branch 3A / 3B)          */
/* ================================================================== */

interface BuiltTower extends TowerView {
  /** Optional status-marker height override consumed by buildTower. */
  markerY?: number;
}

function instHdr(k: MeshKit, color: THREE.ColorRepresentation, intensity: number, dimFactor = 0.16): PulseMat {
  return pulseMat(k, color, intensity, dimFactor);
}

/** Additive transparent HDR shell: lets a bright opaque core show through its centre. */
function pulseMatAdd(k: MeshKit, color: THREE.ColorRepresentation, intensity: number, dimFactor = 0.18, opacity = 0.85): PulseMat {
  const base = new THREE.Color(color).multiplyScalar(intensity);
  const mat = k.trackMat(
    new THREE.MeshBasicMaterial({ color: base.clone(), transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  return { mat, base, dim: base.clone().multiplyScalar(dimFactor) };
}

function instHdrAdd(k: MeshKit, color: THREE.ColorRepresentation, intensity: number, dimFactor = 0.18, opacity = 0.85): PulseMat {
  return pulseMatAdd(k, color, intensity, dimFactor, opacity);
}

/** Cached horizontal torus (lying in the XZ plane). */
function hTorus(k: MeshKit, key: string, r: number, tube: number, radial = 6, tubular = 20, arc = Math.PI * 2): THREE.BufferGeometry {
  return k.geo(key, () => new THREE.TorusGeometry(r, tube, radial, tubular, arc).rotateX(Math.PI / 2));
}

/** Cached vertical torus (lying in the XY plane, facing +Z). */
function vTorus(k: MeshKit, key: string, r: number, tube: number, radial = 6, tubular = 20, arc = Math.PI * 2): THREE.BufferGeometry {
  return k.geo(key, () => new THREE.TorusGeometry(r, tube, radial, tubular, arc));
}

function buildBeamTower(k: MeshKit, level: 1 | 2 | 3, branch: TowerBranch | null): BuiltTower {
  const group = new THREE.Group();
  group.add(buildTowerPlinth(k));
  const obsidian = k.cel('obsidian', { color: PALETTE.obsidian, rimColor: '#FF5577', rimStrength: 0.38 });
  const obsidianLight = k.cel('obsidianLight', { color: PALETTE.obsidianLight, rimColor: '#C0CCFF', rimStrength: 0.3 });
  const gold = k.cel('goldTrim', { color: PALETTE.goldAntique, rimColor: '#FFE8A8', rimStrength: 0.35 });
  const hdrGold = k.hdr('goldTip', PALETTE.gold, HDR.gold);
  const hdrCrimson = k.hdr('crystalCrimson', PALETTE.crimson, HDR.crimson);
  const add = (m: THREE.Object3D): void => { group.add(m); };
  const isA = level === 3 && branch === 'A';
  const isB = level === 3 && branch === 'B';
  // Outer lens crystal is an additive shell so the opaque white-hot core glows through its centre
  const lensGlow = instHdrAdd(k, isA ? '#FF9A3A' : PALETTE.crimson, 2.7, 0.14, 0.72);
  const lensCore = instHdr(k, isA ? '#FFF2B8' : '#FF7E94', 3.8);
  const lensOcta = k.geo('beam_lens_octa', () => new THREE.OctahedronGeometry(0.5, 0));
  const noShadow = (m: THREE.Mesh): THREE.Mesh => { m.castShadow = false; return m; };

  let topY = 2.45;
  let muzzleY = 2.0;
  let markerY = 3.0;
  let tickFn: (t: number, dt: number, st: TowerTickState) => void = () => {};
  let dim = 0;
  let kick = 0;
  let fireAmt = 0;
  let heat = 0;

  if (level === 1) {
    // Lv1 — lens obelisk with hovering focusing ring + ruby lens
    add(msh(gCyl8(k), obsidianLight, 0, 0.46, 0, 1.28, 0.14, 1.28));
    add(msh(k.geo('beam_col1', () => new THREE.CylinderGeometry(0.26, 0.44, 1.14, 6)), obsidian, 0, 1.02, 0, 1, 1, 1, 0, Math.PI / 6));
    for (const a of [Math.PI / 2 - 1.2, Math.PI / 2 + 1.2, -Math.PI / 2]) {
      addLimb(k, group, obsidianLight, Math.cos(a) * 0.5, 0.5, Math.sin(a) * 0.5, Math.cos(a) * 0.27, 1.5, Math.sin(a) * 0.27, 0.2);
    }
    add(msh(gCyl8(k), obsidianLight, 0, 1.6, 0, 0.72, 0.1, 0.72));
    add(msh(gCyl8(k), gold, 0, 1.665, 0, 0.58, 0.06, 0.58));
    add(msh(hTorus(k, 'beam_cradle1', 0.33, 0.05, 6, 20), gold, 0, 1.75, 0));
    const lens = new THREE.Group();
    lens.position.set(0, 1.96, 0.03);
    lens.add(noShadow(msh(lensOcta, lensGlow.mat, 0, 0, 0, 0.36, 0.74, 0.36)));
    const core = noShadow(msh(lensOcta, lensCore.mat, 0, 0, 0, 0.17, 0.38, 0.17));
    lens.add(core);
    add(lens);
    const ringA = new THREE.Group();
    ringA.position.set(0, 1.96, 0.03);
    ringA.add(msh(hTorus(k, 'beam_focusRing1', 0.44, 0.035, 6, 26), hdrGold, 0, 0, 0));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      ringA.add(noShadow(msh(gOcta(k), hdrGold, Math.cos(a) * 0.44, 0, Math.sin(a) * 0.44, 0.08, 0.09, 0.12)));
    }
    add(ringA);
    topY = 2.42;
    muzzleY = 1.96;
    markerY = 2.95;
    tickFn = (t, dt) => {
      const rate = 1 - dim * 0.85;
      ringA.rotation.y += dt * 1.9 * rate;
      ringA.rotation.x = 0.26 + Math.sin(t * 1.3) * 0.12 + dim * 0.35;
      const pulse = 1 + 0.05 * Math.sin(t * 4.6) + heat * 0.16 + fireAmt * 0.08 + kick * 0.12;
      lens.position.y = 1.96 + Math.sin(t * 2.2) * 0.05 - dim * 0.08 + heat * 0.03;
      lens.position.z = 0.03 - kick * 0.1;
      lens.scale.set(pulse, 1 + heat * 0.2 + kick * 0.14, pulse);
      core.rotation.y = t * 2.6 * rate;
      ringA.scale.setScalar(1 + heat * 0.08 + kick * 0.14 + Math.sin(t * 3.1) * 0.03);
    };
  } else if (level === 2) {
    // Lv2 — double-ring lens array + floating shards
    add(msh(gCyl8(k), obsidianLight, 0, 0.46, 0, 1.5, 0.12, 1.5));
    add(msh(gCyl8(k), obsidian, 0, 0.56, 0, 1.2, 0.1, 1.2));
    for (const s of [-1, 1]) {
      add(msh(gCyl6(k), obsidian, s * 0.46, 0.98, -0.06, 0.26, 1.16, 0.26));
      add(msh(gCyl8(k), obsidianLight, s * 0.46, 1.58, -0.06, 0.34, 0.08, 0.34));
      add(msh(gCyl8(k), gold, s * 0.46, 0.7, -0.06, 0.34, 0.07, 0.34));
      add(msh(gBox(k), obsidianLight, s * 0.25, 1.42, -0.06, 0.36, 0.09, 0.12, 0, 0, s * 0.42));
      add(noShadow(msh(gOcta(k), hdrGold, s * 0.46, 1.71, -0.06, 0.12, 0.22, 0.12)));
    }
    add(msh(k.geo('beam_col2', () => new THREE.CylinderGeometry(0.24, 0.4, 1.32, 6)), obsidian, 0, 1.15, 0, 1, 1, 1, 0, Math.PI / 6));
    add(msh(gCyl8(k), gold, 0, 0.78, 0, 0.84, 0.08, 0.84));
    add(msh(gCyl8(k), gold, 0, 1.76, 0, 0.68, 0.075, 0.68));
    add(msh(gCyl8(k), obsidianLight, 0, 1.84, 0, 0.8, 0.09, 0.8));
    const lens = new THREE.Group();
    lens.position.set(0, 2.2, 0.06);
    lens.add(noShadow(msh(lensOcta, lensGlow.mat, 0, 0, 0, 0.42, 0.84, 0.42)));
    const core = noShadow(msh(lensOcta, lensCore.mat, 0, 0, 0, 0.2, 0.46, 0.2));
    lens.add(core);
    add(lens);
    const ringA = new THREE.Group();
    ringA.position.set(0, 2.2, 0.06);
    ringA.add(msh(hTorus(k, 'beam_focusRing2', 0.5, 0.04, 6, 28), gold, 0, 0, 0));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      ringA.add(noShadow(msh(gOcta(k), hdrGold, Math.cos(a) * 0.5, 0, Math.sin(a) * 0.5, 0.09, 0.09, 0.13)));
    }
    add(ringA);
    const ringB = new THREE.Group();
    ringB.position.set(0, 2.2, 0.06);
    ringB.add(msh(vTorus(k, 'beam_haloRing2', 0.64, 0.028, 6, 30), hdrGold, 0, 0, 0));
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      ringB.add(noShadow(msh(gOcta(k), hdrCrimson, Math.cos(a) * 0.64, Math.sin(a) * 0.64, 0, 0.1, 0.16, 0.1, 0, 0, a - Math.PI / 2)));
    }
    add(ringB);
    const shards: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const sh = noShadow(msh(gOcta(k), hdrCrimson, 0, 2.2, 0, 0.13, 0.4, 0.13));
      group.add(sh);
      shards.push(sh);
    }
    topY = 2.66;
    muzzleY = 2.2;
    markerY = 3.25;
    tickFn = (t, dt) => {
      const rate = 1 - dim * 0.85;
      ringA.rotation.y += dt * 1.7 * rate;
      ringA.rotation.x = 0.26 + Math.sin(t * 1.3) * 0.12 + dim * 0.35;
      ringB.rotation.z += dt * 1.15 * rate;
      ringB.rotation.x = Math.sin(t * 0.9) * 0.35;
      ringB.rotation.y = 0.35 + Math.sin(t * 0.7) * 0.25;
      const pulse = 1 + 0.05 * Math.sin(t * 4.6) + heat * 0.17 + fireAmt * 0.08 + kick * 0.12;
      lens.position.y = 2.2 + Math.sin(t * 2.2) * 0.05 - dim * 0.08 + heat * 0.03;
      lens.position.z = 0.06 - kick * 0.11;
      lens.scale.set(pulse, 1 + heat * 0.2 + kick * 0.14, pulse);
      core.rotation.y = t * 2.6 * rate;
      ringA.scale.setScalar(1 + heat * 0.07 + kick * 0.13 + Math.sin(t * 3.1) * 0.025);
      ringB.scale.setScalar(1 + heat * 0.05 + kick * 0.16 + Math.sin(t * 2.4) * 0.03);
      for (let i = 0; i < shards.length; i++) {
        const a = t * 1.45 * rate + i * ((Math.PI * 2) / 3);
        const s = shards[i];
        s.position.set(Math.cos(a) * 0.76, 2.2 + Math.sin(t * 2.5 + i * 2.1) * 0.16 - dim * 0.12, Math.sin(a) * 0.76);
        s.rotation.y = -a * 2.3;
        s.rotation.z = 0.22;
        const sp = 1 + 0.08 * Math.sin(t * 5.2 + i * 1.7) + heat * 0.12;
        s.scale.set(0.13 * sp, 0.4 * sp, 0.13 * sp);
      }
    };
  } else if (isA) {
    // 3A — Eclipse Ray: grand crescent solar-cannon cradle + blazing elongated sun-disc lens
    add(msh(gCyl8(k), obsidianLight, 0, 0.46, 0, 1.62, 0.16, 1.62));
    add(msh(hTorus(k, 'beam_eclipse_ring', 0.68, 0.045, 6, 30), gold, 0, 0.57, 0));
    add(msh(k.geo('beam_eclipse_col', () => new THREE.CylinderGeometry(0.3, 0.5, 1.24, 8)), obsidian, 0, 1.1, 0));
    add(msh(gCyl8(k), gold, 0, 0.74, 0, 1.06, 0.1, 1.06));
    add(msh(gCyl8(k), gold, 0, 1.64, 0, 0.8, 0.09, 0.8));
    add(msh(gCyl8(k), obsidianLight, 0, 1.74, 0, 0.9, 0.1, 0.9));
    for (const s of [-1, 1]) {
      addLimb(k, group, gold, s * 0.5, 0.64, 0.14, s * 0.34, 1.66, 0.1, 0.11);
      add(msh(gBox(k), obsidianLight, s * 0.62, 1.98, 0.0, 0.12, 0.56, 0.3, 0, 0, s * -0.52));
      add(noShadow(msh(gOcta(k), hdrCrimson, s * 0.73, 2.22, 0.08, 0.1, 0.2, 0.08, 0, 0, s * -0.5)));
      add(msh(gBox(k), gold, s * 0.26, 1.24, 0.36, 0.05, 0.56, 0.04, 0, 0, s * 0.1));
    }
    const rune = noShadow(msh(gBox(k), hdrCrimson, 0, 1.2, 0.39, 0.075, 0.5, 0.05));
    add(rune);
    // crescent cradle hugging the sun-disc
    const cradle = new THREE.Group();
    cradle.position.set(0, 2.46, 0);
    const arcGeo = k.geo('beam_eclipse_arc', () => new THREE.TorusGeometry(0.82, 0.085, 7, 28, 2.6).rotateZ(-Math.PI / 2 - 1.3));
    cradle.add(msh(arcGeo, gold, 0, 0, 0.02, 1, 1, 0.8));
    cradle.add(noShadow(msh(k.geo('beam_eclipse_inlay', () => new THREE.TorusGeometry(0.82, 0.032, 5, 28, 2.6).rotateZ(-Math.PI / 2 - 1.3)), hdrCrimson, 0, 0, -0.075, 1, 1, 0.6)));
    for (const s of [-1, 1]) {
      cradle.add(msh(gCone6(k), gold, s * 0.8, -0.24, 0.02, 0.17, 0.5, 0.17, 0, 0, -s * 0.42));
      cradle.add(msh(gOcta(k), gold, s * 0.9, 0.05, 0.02, 0.1, 0.18, 0.1));
    }
    add(cradle);
    // lens assembly at world y 2.46, z 0.14
    const lens = new THREE.Group();
    lens.position.set(0, 2.46, 0.14);
    const discGeo = k.geo('beam_sun_disc', () => new THREE.CylinderGeometry(0.34, 0.34, 0.14, 20).rotateX(Math.PI / 2));
    const haloDisc = noShadow(msh(k.geo('beam_sun_haloDisc', () => new THREE.CylinderGeometry(0.42, 0.42, 0.04, 20).rotateX(Math.PI / 2)), hdrCrimson, 0, 0, -0.07, 1, 1.5, 1));
    lens.add(haloDisc);
    const disc = noShadow(msh(discGeo, lensGlow.mat, 0, 0, 0, 1, 1.55, 1));
    const core = noShadow(msh(discGeo, lensCore.mat, 0, 0, 0.055, 0.56, 0.92, 0.56));
    lens.add(disc, core);
    const goldRing = new THREE.Group();
    goldRing.position.z = 0.02;
    goldRing.add(msh(vTorus(k, 'beam_sun_goldRing', 0.55, 0.05, 7, 30), gold, 0, 0, 0, 1, 1.28, 1));
    lens.add(goldRing);
    const crimsonRing = new THREE.Group();
    crimsonRing.position.z = -0.01;
    crimsonRing.add(noShadow(msh(vTorus(k, 'beam_sun_crimsonRing', 0.7, 0.035, 6, 32), hdrCrimson, 0, 0, 0, 1, 1.22, 1)));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      crimsonRing.add(msh(gCone6(k), gold, Math.cos(a) * 0.7, Math.sin(a) * 0.7 * 1.22, 0, 0.09, 0.24, 0.07, 0, 0, a - Math.PI / 2));
    }
    lens.add(crimsonRing);
    const corona = new THREE.Group();
    corona.position.z = -0.03;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const long = i % 2 === 0;
      corona.add(msh(gCone6(k), gold, Math.cos(a) * 0.82, Math.sin(a) * 0.86, 0, 0.08, long ? 0.3 : 0.18, 0.06, 0, 0, a - Math.PI / 2));
      if (long) corona.add(noShadow(msh(gOcta(k), hdrGold, Math.cos(a) * 0.66, Math.sin(a) * 0.72, 0.04, 0.07, 0.11, 0.05)));
    }
    lens.add(corona);
    add(lens);
    topY = 3.15;
    muzzleY = 2.46;
    markerY = 3.75;
    tickFn = (t, dt) => {
      const rate = 1 - dim * 0.85;
      goldRing.rotation.z += dt * 1.25 * rate;
      crimsonRing.rotation.z -= dt * 0.85 * rate;
      corona.rotation.z -= dt * 0.32 * rate;
      const heatPulse = heat * 0.13 + fireAmt * 0.05 + kick * 0.1 + 0.03 * Math.sin(t * 4.2);
      lens.position.y = 2.46 + Math.sin(t * 1.9) * 0.04 - dim * 0.1 + heat * 0.03;
      lens.position.z = 0.14 - kick * 0.14;
      lens.scale.set(1 + heatPulse, 1 + heatPulse * 1.3 + 0.025 * Math.sin(t * 4.2 + 0.6), 1);
      lens.rotation.x = -dim * 0.14;
      core.rotation.z = -t * 2.2 * rate;
      haloDisc.scale.set(1 + heat * 0.2 + kick * 0.18, 1.5 + heat * 0.2, 1);
    };
  } else if (isB) {
    // 3B — Prism of Ruin: triangular prism crystal + 3 obsidian prongs + 3 orbiting mini-prisms
    add(msh(gCyl8(k), obsidianLight, 0, 0.46, 0, 1.58, 0.16, 1.58));
    add(msh(k.geo('beam_prism_col', () => new THREE.CylinderGeometry(0.3, 0.46, 1.12, 6)), obsidian, 0, 1.0, 0, 1, 1, 1, 0, Math.PI / 6));
    add(msh(gCyl8(k), obsidianLight, 0, 0.72, 0, 1.06, 0.1, 1.06));
    add(msh(gCyl8(k), obsidianLight, 0, 1.52, 0, 0.76, 0.095, 0.76));
    add(msh(hTorus(k, 'beam_prism_collar', 0.36, 0.05, 6, 22), gold, 0, 1.59, 0));
    for (let i = 0; i < 3; i++) {
      const a = Math.PI / 2 + (i * Math.PI * 2) / 3;
      const cx = Math.cos(a), cz = Math.sin(a);
      addLimb(k, group, obsidian, cx * 0.66, 1.46, cz * 0.66, cx * 0.56, 2.04, cz * 0.56, 0.26);
      addLimb(k, group, obsidianLight, cx * 0.56, 2.04, cz * 0.56, cx * 0.36, 2.48, cz * 0.36, 0.2);
      add(noShadow(msh(gOcta(k), hdrGold, cx * 0.32, 2.54, cz * 0.32, 0.13, 0.24, 0.13)));
    }
    const prism = new THREE.Group();
    prism.position.set(0, 2.1, 0);
    const pOuter = noShadow(msh(k.geo('beam_prism_crystal', () => new THREE.CylinderGeometry(0.3, 0.3, 0.94, 3)), lensGlow.mat, 0, 0, 0));
    const pCore = noShadow(msh(k.geo('beam_prism_core', () => new THREE.CylinderGeometry(0.15, 0.15, 0.66, 3)), lensCore.mat, 0, 0, 0));
    prism.add(pOuter, pCore);
    prism.add(msh(hTorus(k, 'beam_prism_band', 0.335, 0.024, 5, 18), hdrGold, 0, 0, 0));
    for (const s of [-1, 1]) prism.add(noShadow(msh(gOcta(k), hdrGold, 0, s * 0.5, 0, 0.1, 0.16, 0.1)));
    add(prism);
    const miniGeo = k.geo('beam_mini_prism', () => new THREE.CylinderGeometry(0.11, 0.11, 0.42, 3));
    const miniCoreGeo = k.geo('beam_mini_prism_core', () => new THREE.CylinderGeometry(0.055, 0.055, 0.26, 3));
    const minis: THREE.Group[] = [];
    for (let i = 0; i < 3; i++) {
      const mg = new THREE.Group();
      mg.add(noShadow(msh(miniGeo, lensGlow.mat, 0, 0, 0)));
      mg.add(noShadow(msh(miniCoreGeo, lensCore.mat, 0, 0, 0)));
      mg.add(noShadow(msh(gOcta(k), hdrGold, 0, 0.25, 0, 0.07, 0.14, 0.07)));
      mg.add(noShadow(msh(gOcta(k), hdrGold, 0, -0.25, 0, 0.07, 0.14, 0.07)));
      add(mg);
      minis.push(mg);
    }
    topY = 2.66;
    muzzleY = 2.1;
    markerY = 3.3;
    tickFn = (t, dt) => {
      const rate = 1 - dim * 0.85;
      prism.rotation.y += dt * 1.15 * rate;
      prism.position.y = 2.1 + Math.sin(t * 1.8) * 0.05 - dim * 0.09 + heat * 0.03;
      prism.position.z = -kick * 0.06;
      const ps = 1 + 0.04 * Math.sin(t * 3.2) + heat * 0.15 + fireAmt * 0.08 + kick * 0.12;
      prism.scale.set(ps, ps + heat * 0.08, ps);
      pCore.rotation.y = -t * 2.5 * rate;
      for (let i = 0; i < minis.length; i++) {
        const a = t * 1.35 * rate + i * ((Math.PI * 2) / 3);
        const m = minis[i];
        m.position.set(Math.cos(a) * 0.76, 2.12 + Math.sin(t * 2.2 + i * 2.1) * 0.16 - dim * 0.14, Math.sin(a) * 0.76);
        m.rotation.set(0.22, -a * 2.6, 0.12);
        m.scale.setScalar(ps * (1 + 0.06 * Math.sin(t * 4.2 + i * 1.3)));
      }
    };
  } else {
    topY = 2.1;
  }

  const view: BuiltTower = {
    group,
    topY,
    recoil: 0,
    muzzleY,
    markerY,
    tick: (t, dt, st) => {
      if (view.recoil > 0) {
        kick = Math.max(kick, Math.min(1, view.recoil));
        view.recoil = 0;
      }
      kick = Math.max(0, kick - dt * 5.5);
      heat = Math.max(0, Math.min(1, st.beamHeat ?? 0));
      fireAmt += ((st.firing ? 1 : 0) - fireAmt) * Math.min(1, dt * 10);
      dim += ((st.disabled ? 1 : 0) - dim) * Math.min(1, dt * 8);
      setPulse(lensGlow, dim, 1 + heat * 0.5 + fireAmt * 0.35 + kick * 0.5);
      setPulse(lensCore, dim, 1 + heat * 0.55 + fireAmt * 0.4 + kick * 0.45);
      tickFn(t, dt, st);
    },
  };
  return view;
}

function buildTeslaTower(k: MeshKit, level: 1 | 2 | 3, branch: TowerBranch | null): BuiltTower {
  const group = new THREE.Group();
  group.add(buildTowerPlinth(k));
  const iron = k.cel('iron', { color: '#20212C', rimColor: '#A8B4D8', rimStrength: 0.32 });
  const ironDark = k.cel('ironDark', { color: '#171822', rimColor: '#FF8866', rimStrength: 0.25 });
  const obsidian = k.cel('obsidian', { color: PALETTE.obsidian, rimColor: '#FF5577', rimStrength: 0.38 });
  const obsidianLight = k.cel('obsidianLight', { color: PALETTE.obsidianLight, rimColor: '#C0CCFF', rimStrength: 0.3 });
  const copper = k.cel('teslaCopper', { color: '#9A5A32', rimColor: '#FFB37A', rimStrength: 0.42 });
  const copperDark = k.cel('teslaCopperDark', { color: '#6A3E24', rimColor: '#FF9A5A', rimStrength: 0.3 });
  const insulator = k.cel('teslaInsulator', { color: '#3A3F58', rimColor: '#9FD0FF', rimStrength: 0.36 });
  const flesh = k.cel('goreFlesh', { color: '#6E1B2A', rimColor: '#FF6A82', rimStrength: 0.5 });
  const fleshDark = k.cel('goreFleshDark', { color: '#3A0F1C', rimColor: '#FF3A5A', rimStrength: 0.35 });
  const bone = k.cel('bone', { color: '#D8CDB8', rimColor: '#FFF6E0', rimStrength: 0.28 });
  const hdrBlue = k.hdr('teslaBlue', '#6FB8FF', 3.0);
  const hdrCrimson = k.hdr('crystalCrimson', PALETTE.crimson, HDR.crimson);
  const add = (m: THREE.Object3D): void => { group.add(m); };
  const noShadow = (m: THREE.Mesh): THREE.Mesh => { m.castShadow = false; return m; };
  const orbGeo = k.geo('tesla_orb', () => new THREE.IcosahedronGeometry(0.5, 1));
  const makeOrb = (main: PulseMat, core: PulseMat, mainSize: number, coreSize: number): { g: THREE.Group; core: THREE.Mesh } => {
    const g = new THREE.Group();
    g.add(noShadow(msh(orbGeo, main.mat, 0, 0, 0, mainSize, mainSize, mainSize)));
    const cm = noShadow(msh(orbGeo, core.mat, 0, 0, 0, coreSize, coreSize, coreSize));
    g.add(cm);
    return { g, core: cm };
  };

  // additive orb shells with opaque white-hot cores visible inside
  const orbA = instHdrAdd(k, '#FF3E5C', 2.9, 0.12, 0.82);
  const orbB = instHdrAdd(k, '#5FA8FF', 2.8, 0.12, 0.82);
  const orbCore = instHdr(k, '#EAF4FF', 3.9, 0.1);
  const orbWhite = instHdrAdd(k, '#EAF4FF', 3.2, 0.12, 0.85);
  const lensGlow = instHdrAdd(k, '#FF1E42', 2.8, 0.1, 0.82);
  const lensCore = instHdr(k, '#FF9AB0', 3.4, 0.1);

  let topY = 1.95;
  let muzzleY = 1.58;
  let markerY = 2.6;
  let tickFn: (t: number, dt: number, st: TowerTickState) => void = () => {};
  let dim = 0;
  let kick = 0;
  let fireAmt = 0;

  if (level === 1) {
    // Lv1 — tripod coil, copper windings, orb caged between three prongs
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3 + 0.5;
      addLimb(k, group, iron, Math.cos(a) * 0.62, 0.46, Math.sin(a) * 0.62, Math.cos(a) * 0.13, 0.98, Math.sin(a) * 0.13, 0.2);
      add(msh(gSphereLow(k), ironDark, Math.cos(a) * 0.62, 0.42, Math.sin(a) * 0.62, 0.26, 0.18, 0.26));
    }
    add(msh(gCyl8(k), insulator, 0, 1.02, 0, 0.28, 0.92, 0.28));
    const coils: THREE.Mesh[] = [];
    const coilDefs: [number, number, number, string][] = [
      [0.26, 0.72, 0.05, 'tesla_coil1_a'],
      [0.33, 0.9, 0.055, 'tesla_coil1_b'],
      [0.26, 1.08, 0.05, 'tesla_coil1_c'],
    ];
    for (const [r, y, tube, key] of coilDefs) {
      const c = msh(hTorus(k, key, r, tube, 6, 20), copper, 0, y, 0);
      add(c);
      coils.push(c);
    }
    add(msh(gCyl8(k), copper, 0, 1.3, 0, 0.54, 0.09, 0.54));
    add(msh(gCyl8(k), ironDark, 0, 1.36, 0, 0.4, 0.06, 0.4));
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3 + Math.PI / 2 + Math.PI / 3;
      const cx = Math.cos(a), cz = Math.sin(a);
      addLimb(k, group, iron, cx * 0.26, 1.36, cz * 0.26, cx * 0.37, 1.62, cz * 0.37, 0.12);
      addLimb(k, group, iron, cx * 0.37, 1.62, cz * 0.37, cx * 0.22, 1.85, cz * 0.22, 0.1);
      add(noShadow(msh(gOcta(k), hdrBlue, cx * 0.21, 1.87, cz * 0.21, 0.09, 0.16, 0.09)));
    }
    const orb = makeOrb(orbA, orbCore, 0.34, 0.16);
    add(orb.g);
    topY = 1.95;
    muzzleY = 1.58;
    markerY = 2.6;
    tickFn = (t, dt) => {
      const rate = 1 - dim * 0.85;
      orb.g.position.set(Math.sin(t * 23) * 0.012, 1.58 + Math.sin(t * 2.4) * 0.03 + Math.sin(t * 17) * 0.012 - dim * 0.1, Math.cos(t * 19) * 0.012);
      orb.g.scale.setScalar(1 + 0.07 * Math.sin(t * 9.1) + fireAmt * 0.16 + kick * 0.24);
      orb.g.rotation.y += dt * 1.6 * rate;
      orb.core.rotation.x = t * 2.6 * rate;
      for (let i = 0; i < coils.length; i++) {
        coils[i].scale.setScalar(1 + 0.045 * Math.sin(t * 4.2 - i * 0.7) + fireAmt * 0.045);
      }
    };
  } else if (level === 2) {
    // Lv2 — stacked coil with six windings, four prongs and twin crimson / blue orbs
    add(msh(gCyl8(k), obsidianLight, 0, 0.46, 0, 1.5, 0.14, 1.5));
    add(msh(gCyl8(k), ironDark, 0, 0.62, 0, 1.14, 0.2, 1.14));
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      addLimb(k, group, iron, Math.cos(a) * 0.58, 0.62, Math.sin(a) * 0.58, Math.cos(a) * 0.22, 1.02, Math.sin(a) * 0.22, 0.17);
    }
    add(msh(gCyl8(k), obsidian, 0, 1.16, 0, 0.36, 1.24, 0.36));
    const coils: THREE.Mesh[] = [];
    const coilDefs: [number, number, number][] = [
      [0.48, 0.82, 0.052], [0.42, 0.99, 0.052], [0.36, 1.16, 0.05],
      [0.31, 1.33, 0.048], [0.27, 1.49, 0.045], [0.23, 1.64, 0.042],
    ];
    coilDefs.forEach(([r, y, tube], i) => {
      const c = msh(hTorus(k, `tesla_coil2_${i}`, r, tube, 6, 20), i % 2 === 0 ? copper : copperDark, 0, y, 0);
      add(c);
      coils.push(c);
    });
    add(msh(gCyl8(k), copper, 0, 1.8, 0, 0.54, 0.1, 0.54));
    add(msh(gCyl8(k), insulator, 0, 1.88, 0, 0.42, 0.08, 0.42));
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const cx = Math.cos(a), cz = Math.sin(a);
      addLimb(k, group, iron, cx * 0.24, 1.88, cz * 0.24, cx * 0.36, 2.12, cz * 0.36, 0.11);
      addLimb(k, group, iron, cx * 0.36, 2.12, cz * 0.36, cx * 0.24, 2.34, cz * 0.24, 0.09);
      add(noShadow(msh(gOcta(k), hdrBlue, cx * 0.23, 2.36, cz * 0.23, 0.085, 0.15, 0.085)));
    }
    const orbL = makeOrb(orbA, orbCore, 0.32, 0.15);
    const orbR = makeOrb(orbB, orbCore, 0.3, 0.15);
    add(orbL.g);
    add(orbR.g);
    topY = 2.46;
    muzzleY = 2.1;
    markerY = 3.15;
    tickFn = (t) => {
      const rate = 1 - dim * 0.85;
      const a = t * 1.7 * rate;
      const y = 2.11 + Math.sin(t * 2.6) * 0.04 - dim * 0.12;
      orbL.g.position.set(Math.cos(a) * 0.15, y + Math.sin(t * 19) * 0.008, Math.sin(a) * 0.15);
      orbR.g.position.set(Math.cos(a + Math.PI) * 0.15, y + Math.cos(t * 17) * 0.008, Math.sin(a + Math.PI) * 0.15);
      const s = 1 + 0.07 * Math.sin(t * 9.4) + fireAmt * 0.16 + kick * 0.24;
      orbL.g.scale.setScalar(s);
      orbR.g.scale.setScalar(s * (1 + 0.05 * Math.sin(t * 7.3 + 1.2)));
      orbL.g.rotation.y = t * 1.8 * rate;
      orbR.g.rotation.y = -t * 1.8 * rate;
      orbL.core.rotation.x = t * 2.8 * rate;
      orbR.core.rotation.x = -t * 2.8 * rate;
      for (let i = 0; i < coils.length; i++) {
        coils[i].scale.setScalar(1 + 0.05 * Math.sin(t * 4.4 - i * 0.55) + fireAmt * 0.05);
      }
    };
  } else if (level === 3 && branch === 'A') {
    // 3A Tempest Coil — towering spire, five rotating ring tiers, caged white-hot orb, forked antenna
    add(msh(gCyl8(k), obsidian, 0, 0.48, 0, 1.7, 0.2, 1.7));
    add(msh(gCyl8(k), obsidianLight, 0, 0.62, 0, 1.3, 0.12, 1.3));
    add(msh(k.geo('tesla_spire_col', () => new THREE.CylinderGeometry(0.26, 0.5, 1.76, 8)), obsidian, 0, 1.5, 0));
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      addLimb(k, group, iron, Math.cos(a) * 0.48, 0.7, Math.sin(a) * 0.48, Math.cos(a) * 0.3, 2.2, Math.sin(a) * 0.3, 0.12);
    }
    const tiers: THREE.Group[] = [];
    const tierDefs: [number, number][] = [[0.7, 0.92], [0.61, 1.2], [0.52, 1.48], [0.44, 1.76], [0.36, 2.04]];
    tierDefs.forEach(([r, y], i) => {
      const tg = new THREE.Group();
      tg.position.y = y;
      tg.add(msh(hTorus(k, `tesla_tier_${i}`, r, 0.05, 6, 22), i % 2 === 0 ? copper : copperDark, 0, 0, 0));
      for (let j = 0; j < 4; j++) {
        const a = (j / 4) * Math.PI * 2 + i * 0.4;
        tg.add(noShadow(msh(gOcta(k), hdrBlue, Math.cos(a) * r, 0.02, Math.sin(a) * r, 0.085, 0.13, 0.085)));
      }
      add(tg);
      tiers.push(tg);
    });
    add(msh(gCyl8(k), copper, 0, 2.4, 0, 0.78, 0.12, 0.78));
    add(msh(gCyl8(k), insulator, 0, 2.48, 0, 0.58, 0.08, 0.58));
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + Math.PI / 6;
      const cx = Math.cos(a), cz = Math.sin(a);
      addLimb(k, group, i % 2 === 0 ? iron : obsidianLight, cx * 0.34, 2.5, cz * 0.34, cx * 0.42, 2.72, cz * 0.42, 0.075);
      addLimb(k, group, i % 2 === 0 ? iron : obsidianLight, cx * 0.42, 2.72, cz * 0.42, cx * 0.26, 2.96, cz * 0.26, 0.065);
    }
    add(msh(gCyl8(k), copper, 0, 2.99, 0, 0.54, 0.09, 0.54));
    const whiteOrb = makeOrb(orbWhite, orbCore, 0.44, 0.2);
    add(whiteOrb.g);
    add(msh(gCyl6(k), iron, 0, 3.3, 0, 0.075, 0.52, 0.075));
    add(msh(gOcta(k), copper, 0, 3.08, 0, 0.17, 0.12, 0.17));
    for (const s of [-1, 1]) {
      addLimb(k, group, iron, 0, 3.44, 0, s * 0.28, 3.64, 0, 0.09);
      addLimb(k, group, iron, s * 0.28, 3.64, 0, s * 0.32, 3.82, 0, 0.075);
      add(noShadow(msh(gOcta(k), hdrBlue, s * 0.32, 3.9, 0, 0.11, 0.24, 0.11)));
      addLimb(k, group, iron, 0, 3.22, 0, s * 0.3, 3.27, 0, 0.06);
      add(noShadow(msh(gOcta(k), hdrBlue, s * 0.33, 3.3, 0, 0.08, 0.16, 0.08)));
    }
    add(noShadow(msh(gCone6(k), hdrBlue, 0, 3.68, 0, 0.08, 0.28, 0.08)));
    topY = 3.9;
    muzzleY = 2.7;
    markerY = 4.5;
    tickFn = (t, dt) => {
      const rate = 1 - dim * 0.85;
      for (let i = 0; i < tiers.length; i++) {
        const tg = tiers[i];
        tg.rotation.y += dt * (i % 2 === 0 ? 0.9 : -0.7) * rate;
        tg.position.y = tierDefs[i][1] + Math.sin(t * 2.2 + i * 0.8) * 0.025 - dim * 0.03 * i;
        tg.rotation.z = dim * 0.05 * (i % 2 === 0 ? 1 : -1);
        tg.scale.setScalar(1 + 0.04 * Math.sin(t * 4.2 - i * 0.6) + fireAmt * 0.045);
      }
      whiteOrb.g.position.set(Math.sin(t * 21) * 0.014, 2.7 + Math.sin(t * 2.1) * 0.03 - dim * 0.12, Math.cos(t * 17) * 0.014);
      whiteOrb.g.scale.setScalar(1 + 0.06 * Math.sin(t * 11) + fireAmt * 0.16 + kick * 0.24);
      whiteOrb.g.rotation.y = t * 1.4 * rate;
      whiteOrb.core.rotation.x = t * 2.4 * rate;
    };
  } else {
    // 3B Gore Arc — twisted crimson-flesh coil, iron clamps, blood-crystal capacitors, fanged maw orb
    add(msh(gCyl8(k), obsidianLight, 0, 0.46, 0, 1.5, 0.14, 1.5));
    add(msh(gCyl8(k), fleshDark, 0, 0.62, 0, 0.86, 0.34, 0.86));
    const knotGeo = k.geo('gore_knot', () => new THREE.TorusKnotGeometry(0.3, 0.098, 56, 7, 2, 3));
    const knotA = msh(knotGeo, flesh, 0, 1.42, 0, 1, 1.58, 1);
    const knotB = msh(knotGeo, fleshDark, 0, 0.88, 0, 0.86, 0.92, 0.86, 0.5, 0.6, 0.3);
    add(knotA);
    add(knotB);
    for (let i = 0; i < 3; i++) {
      add(msh(vTorus(k, 'gore_clamp', 0.47, 0.05, 6, 16, 2.1), iron, 0, 1.14 + i * 0.34, 0, 1, 1, 1, 0.35, (i * Math.PI * 2) / 3 + 0.4, 0.2));
    }
    add(msh(hTorus(k, 'gore_vein_1', 0.44, 0.022, 5, 20), hdrCrimson, 0, 1.2, 0));
    add(msh(hTorus(k, 'gore_vein_2', 0.36, 0.02, 5, 20), hdrCrimson, 0, 1.78, 0));
    const caps: THREE.Group[] = [];
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const cx = Math.cos(a), cz = Math.sin(a);
      const cy = i % 2 === 0 ? 1.05 : 1.5;
      addLimb(k, group, bone, cx * 0.34, cy, cz * 0.34, cx * 0.68, cy + 0.02, cz * 0.68, 0.13);
      const cap = new THREE.Group();
      cap.position.set(cx * 0.62, cy + 0.2, cz * 0.62);
      cap.add(noShadow(msh(gOcta(k), lensGlow.mat, 0, 0, 0, 0.22, 0.62, 0.22)));
      cap.add(noShadow(msh(gOcta(k), lensCore.mat, 0, 0, 0, 0.1, 0.34, 0.1)));
      cap.add(msh(hTorus(k, 'gore_capRing', 0.15, 0.035, 5, 12), iron, 0, 0, 0));
      add(cap);
      caps.push(cap);
    }
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const cx = Math.cos(a), cz = Math.sin(a);
      add(msh(gSphereLow(k), flesh, cx * 0.34, 2.02, cz * 0.34, 0.34, 0.28, 0.34));
      addLimb(k, group, bone, cx * 0.36, 2.04, cz * 0.36, cx * 0.48, 2.3, cz * 0.48, 0.17);
      addLimb(k, group, bone, cx * 0.48, 2.3, cz * 0.48, cx * 0.28, 2.58, cz * 0.28, 0.12);
      add(noShadow(msh(gOcta(k), hdrCrimson, cx * 0.25, 2.64, cz * 0.25, 0.09, 0.18, 0.09)));
    }
    const orb = makeOrb(orbA, orbCore, 0.42, 0.19);
    add(orb.g);
    topY = 2.68;
    muzzleY = 2.26;
    markerY = 3.3;
    tickFn = (t, dt) => {
      const rate = 1 - dim * 0.85;
      knotA.rotation.y += dt * 0.55 * rate;
      knotB.rotation.y -= dt * 0.8 * rate;
      const beat = Math.pow(Math.max(0, Math.sin(t * 3.4)), 3) + 0.55 * Math.pow(Math.max(0, Math.sin(t * 3.4 - 0.55)), 4);
      knotA.scale.set(1 + 0.02 * Math.sin(t * 3.4), 1.58 + 0.03 * beat, 1 + 0.02 * Math.sin(t * 3.4));
      for (let i = 0; i < caps.length; i++) {
        const cap = caps[i];
        const cy = i % 2 === 0 ? 1.05 : 1.5;
        cap.position.y = cy + 0.2 + Math.sin(t * 2.2 + i * 1.4) * 0.05 - dim * 0.12;
        cap.rotation.y = t * 1.3 * rate + i;
        cap.scale.setScalar(1 + 0.06 * Math.sin(t * 4.4 - i * 0.8) + fireAmt * 0.08 + kick * 0.1);
      }
      orb.g.position.set(Math.sin(t * 19) * 0.012, 2.26 + Math.sin(t * 2.2) * 0.03 - dim * 0.1, Math.cos(t * 15) * 0.012);
      orb.g.scale.setScalar(1 + beat * 0.1 + fireAmt * 0.16 + kick * 0.2);
      orb.g.rotation.y = t * 1.2 * rate;
      orb.core.rotation.x = t * 2.2 * rate;
      lensGlow.mat.color.copy(lensGlow.base).lerp(lensGlow.dim, dim).multiplyScalar(1 + 0.16 * Math.sin(t * 3.4) + 0.05 * Math.sin(t * 7.1) + fireAmt * 0.55 + kick * 0.4);
      lensCore.mat.color.copy(lensCore.base).lerp(lensCore.dim, dim).multiplyScalar(1 + 0.14 * Math.sin(t * 5.1) + fireAmt * 0.5 + kick * 0.4);
    };
  }

  const isGore = level === 3 && branch === 'B';
  const view: BuiltTower = {
    group,
    topY,
    recoil: 0,
    muzzleY,
    markerY,
    tick: (t, dt, st) => {
      if (view.recoil > 0) {
        kick = Math.max(kick, Math.min(1, view.recoil));
        view.recoil = 0;
      }
      kick = Math.max(0, kick - dt * 5.2);
      fireAmt += ((st.firing ? 1 : 0) - fireAmt) * Math.min(1, dt * 10);
      dim += ((st.disabled ? 1 : 0) - dim) * Math.min(1, dt * 8);
      if (!isGore) {
        setPulse(orbA, dim, 1 + fireAmt * 0.35 + kick * 0.5);
        setPulse(orbB, dim, 1 + fireAmt * 0.35 + kick * 0.5);
        setPulse(orbWhite, dim, 1 + fireAmt * 0.4 + kick * 0.55);
        setPulse(orbCore, dim, 1 + fireAmt * 0.45 + kick * 0.55);
      } else {
        setPulse(lensGlow, dim, 1 + fireAmt * 0.2);
        setPulse(lensCore, dim, 1 + fireAmt * 0.2);
      }
      tickFn(t, dt, st);
    },
  };
  return view;
}

/** Swept bow-limb arc lying in the XZ plane, attaching at (x0, y, z0) and curving back in -Z. */
function limbArcGeo(k: MeshKit, key: string, r: number, tube: number, sweep: number): THREE.BufferGeometry {
  return k.geo(key, () => new THREE.TorusGeometry(r, tube, 6, 16, sweep).rotateZ(-Math.PI / 2).rotateX(-Math.PI / 2));
}

function buildBallistaTower(k: MeshKit, level: 1 | 2 | 3, branch: TowerBranch | null): BuiltTower {
  const group = new THREE.Group();
  group.add(buildTowerPlinth(k));
  const bone = k.cel('ballistaBone', { color: '#D8CDB8', rimColor: '#FFF3E0', rimStrength: 0.32 });
  const wood = k.cel('ballistaWood', { color: '#5E3D26', rimColor: '#FFC27A', rimStrength: 0.24, pattern: 'wood', patternScale: 1.8 });
  const woodDark = k.cel('woodDark', { color: PALETTE.woodDark, rimStrength: 0.15 });
  const stone = k.cel('ballistaStone', { color: '#383D53', rimColor: '#B8C8FF', rimStrength: 0.26, pattern: 'stone', patternScale: 1.2 });
  const iron = k.cel('iron', { color: '#20212C', rimColor: '#A8B4D8', rimStrength: 0.33 });
  const gold = k.cel('goldTrim', { color: PALETTE.goldAntique, rimColor: '#FFE8A8', rimStrength: 0.38 });
  const rope = k.cel('ballistaRope', { color: '#9A8468', rimColor: '#FFE8C0', rimStrength: 0.22 });
  const obsidianLight = k.cel('obsidianLight', { color: PALETTE.obsidianLight, rimColor: '#C0CCFF', rimStrength: 0.3 });
  const hdrGold = k.hdr('goldTip', PALETTE.gold, HDR.gold);
  const hdrEye = k.hdr('ballistaEyes', PALETTE.crimson, 2.6);
  const boltTip = instHdr(k, '#FFE2A8', 3.0, 0.25);
  const add = (m: THREE.Object3D): void => { group.add(m); };
  const noShadow = (m: THREE.Mesh): THREE.Mesh => { m.castShadow = false; return m; };

  let topY = 1.7;
  let markerY = 2.35;
  let pivotY = 1.06;
  if (level === 1) pivotY = 1.06;
  else if (level === 2) pivotY = 1.12;
  else if (branch === 'A') pivotY = 1.18;
  else pivotY = 1.1;
  let muzzleY = pivotY + 0.25;
  const head = new THREE.Group();
  head.position.y = pivotY;
  add(head);

  let tickFn: (t: number, dt: number, st: TowerTickState) => void = () => {};
  let dim = 0;
  let kick = 0;
  let fireAmt = 0;
  let yaw = 0;
  let loaded = 1;
  let drumAngle = 0;
  let drumTarget = 0;
  let lastFiring = false;
  const isRepeater = level === 3 && branch === 'B';

  if (level === 1) {
    // Lv1 Bone Ballista — stone-and-bone pedestal, bone limbs, rope string, loaded bolt
    add(msh(gCyl8(k), stone, 0, 0.46, 0, 1.55, 0.16, 1.55));
    add(msh(gBox(k), stone, 0, 0.78, 0, 0.66, 0.52, 0.6));
    add(msh(gBox(k), obsidianLight, 0, 1.04, 0, 0.78, 0.08, 0.7));
    for (const s of [-1, 1]) {
      addLimb(k, group, bone, s * 0.44, 0.5, 0.22, s * 0.24, 1.04, 0.08, 0.18);
      addLimb(k, group, bone, s * 0.44, 0.5, -0.22, s * 0.24, 1.04, -0.08, 0.18);
    }
    const limbRoot = new THREE.Group();
    head.add(limbRoot);
    const yBow = 0.2, x0 = 0.07, z0 = 0.34, R = 0.95, sweep = 0.95;
    head.add(msh(gBox(k), wood, 0, 0.12, 0.1, 0.14, 0.14, 1.02));
    head.add(msh(gBox(k), woodDark, 0, 0.1, -0.34, 0.18, 0.2, 0.26));
    head.add(msh(gBox(k), iron, 0, 0.2, z0, 0.22, 0.3, 0.16));
    head.add(msh(gBox(k), iron, 0, 0.12, -0.14, 0.17, 0.17, 0.07));
    head.add(msh(gBox(k), gold, 0, 0.11, 0.6, 0.17, 0.17, 0.06));
    for (const s of [-1, 1]) {
      head.add(msh(gCone6(k), bone, s * 0.11, 0.27, 0.68, 0.09, 0.3, 0.09, Math.PI / 2, 0, s * -0.35));
    }
    const geo = limbArcGeo(k, 'ballista_limb1', R, 0.062, sweep);
    const limbR = msh(geo, bone, x0, yBow, z0 - R);
    const limbL = msh(geo, bone, -x0, yBow, z0 - R);
    limbL.scale.x = -1;
    limbRoot.add(limbL, limbR);
    const tipX = x0 + R * Math.sin(sweep);
    const tipZ = z0 - R * (1 - Math.cos(sweep));
    for (const s of [-1, 1]) {
      head.add(msh(gCyl8(k), iron, s * tipX, yBow, tipZ, 0.15, 0.08, 0.15));
      head.add(noShadow(msh(gOcta(k), hdrGold, s * tipX, yBow + 0.09, tipZ, 0.08, 0.13, 0.08)));
    }
    const nockY = yBow + 0.02;
    const stringL = msh(gBox(k), rope, 0, 0, 0, 0.03, 0.03, 1);
    const stringR = msh(gBox(k), rope, 0, 0, 0, 0.03, 0.03, 1);
    head.add(stringL, stringR);
    const bolt = new THREE.Group();
    bolt.add(msh(gCyl6(k), wood, 0, 0, 0.52, 0.055, 1.02, 0.055, Math.PI / 2));
    bolt.add(noShadow(msh(gOcta(k), boltTip.mat, 0, 0, 1.12, 0.13, 0.13, 0.32)));
    bolt.add(msh(gCone6(k), bone, 0, 0, 1.0, 0.13, 0.2, 0.13, Math.PI / 2));
    bolt.add(msh(gBox(k), rope, 0, 0.07, 0.07, 0.11, 0.02, 0.2, 0, 0, 0.45));
    bolt.add(msh(gBox(k), rope, 0, 0.07, 0.07, 0.11, 0.02, 0.2, 0, 0, -0.45));
    bolt.position.set(0, 0.235, 0);
    head.add(bolt);
    const restZ = z0 + 0.14;
    const drawLen = 0.68;
    topY = 1.7;
    muzzleY = pivotY + 0.24;
    markerY = 2.34;
    tickFn = (t) => {
      const nockZ = restZ - loaded * (1 - kick) * drawLen + kick * 0.12;
      setBar(stringL, -tipX, nockY, tipZ, 0, nockY, nockZ, 0.03, 0.03);
      setBar(stringR, tipX, nockY, tipZ, 0, nockY, nockZ, 0.03, 0.03);
      limbRoot.scale.set(1 + kick * 0.055 - fireAmt * 0.015, 1, 1 + kick * 0.02);
      limbRoot.rotation.x = kick * 0.03;
      bolt.position.z = nockZ;
      bolt.visible = kick < 0.2;
      bolt.position.y = 0.235 + Math.sin(t * 2.0) * 0.004;
    };
  } else if (level === 2) {
    // Lv2 Bone Ballista II — reinforced twin-limb bows, skull crest, rear winch
    add(msh(gCyl8(k), stone, 0, 0.46, 0, 1.62, 0.16, 1.62));
    add(msh(gCyl8(k), obsidianLight, 0, 0.55, 0, 1.34, 0.08, 1.34));
    for (const s of [-1, 1]) {
      add(msh(gBox(k), stone, s * 0.38, 0.82, 0, 0.24, 0.6, 0.6));
      add(msh(gBox(k), gold, s * 0.38, 1.12, 0, 0.28, 0.07, 0.66));
      addLimb(k, group, bone, s * 0.44, 0.56, 0.24, s * 0.26, 1.12, 0.06, 0.18);
      addLimb(k, group, bone, s * 0.44, 0.56, -0.24, s * 0.26, 1.12, -0.06, 0.18);
    }
    add(msh(gBox(k), woodDark, 0, 1.08, 0, 0.84, 0.12, 0.62));
    const limbRoot = new THREE.Group();
    head.add(limbRoot);
    const yBow = 0.2, x0 = 0.075, z0 = 0.4, R = 0.98, sweep = 1.02;
    head.add(msh(gBox(k), wood, 0, 0.12, 0.1, 0.15, 0.15, 1.2));
    head.add(msh(gBox(k), woodDark, 0, 0.1, -0.42, 0.2, 0.22, 0.3));
    for (const z of [-0.3, 0.14, 0.52]) head.add(msh(gBox(k), gold, 0, 0.12, z, 0.17, 0.17, 0.055));
    head.add(msh(gBox(k), iron, 0, 0.21, z0, 0.24, 0.32, 0.17));
    const geoOuter = limbArcGeo(k, 'ballista_limb2_outer', R, 0.065, sweep);
    const geoInner = limbArcGeo(k, 'ballista_limb2_inner', 0.82, 0.05, 0.86);
    for (const s of [-1, 1]) {
      const lo = msh(geoOuter, bone, s * x0, yBow, z0 - R);
      lo.scale.x = s;
      const li = msh(geoInner, iron, s * x0, yBow - 0.055, z0 - 0.82);
      li.scale.x = s;
      limbRoot.add(lo, li);
      head.add(msh(gBox(k), gold, s * (x0 + 0.02), yBow - 0.03, z0, 0.12, 0.24, 0.15));
    }
    const tipX = x0 + R * Math.sin(sweep);
    const tipZ = z0 - R * (1 - Math.cos(sweep));
    for (const s of [-1, 1]) {
      head.add(msh(gCyl8(k), iron, s * tipX, yBow, tipZ, 0.15, 0.08, 0.15));
      head.add(noShadow(msh(gOcta(k), hdrGold, s * tipX, yBow + 0.09, tipZ, 0.08, 0.13, 0.08)));
    }
    // skull crest with glowing eye sockets and horns
    const skull = new THREE.Group();
    skull.position.set(0, 0.46, z0 + 0.01);
    skull.add(msh(gSphere(k), bone, 0, 0.04, 0, 0.3, 0.3, 0.34));
    skull.add(msh(gBox(k), bone, 0, -0.06, 0.16, 0.18, 0.16, 0.18));
    for (const s of [-1, 1]) {
      skull.add(noShadow(msh(gOcta(k), hdrEye, s * 0.075, 0.06, 0.155, 0.06, 0.055, 0.04)));
      skull.add(msh(gCone6(k), bone, s * 0.18, 0.16, -0.02, 0.12, 0.36, 0.12, 0.2, 0, s * -0.95));
    }
    skull.add(msh(gCone6(k), bone, 0, -0.12, 0.2, 0.05, 0.14, 0.05, Math.PI, 0, 0.2));
    skull.add(msh(gCone6(k), bone, 0, -0.12, 0.2, 0.05, 0.14, 0.05, Math.PI, 0, -0.2));
    head.add(skull);
    // winch drum + crank arms at the rear
    const winch = new THREE.Group();
    winch.position.set(0, 0.24, -0.34);
    winch.add(msh(gCyl8(k), woodDark, 0, 0, 0, 0.2, 0.46, 0.2, 0, 0, Math.PI / 2));
    for (const s of [-1, 1]) {
      winch.add(msh(gCyl8(k), iron, s * 0.24, 0, 0, 0.22, 0.04, 0.22, 0, 0, Math.PI / 2));
      winch.add(msh(gBox(k), iron, s * 0.28, 0.1, 0, 0.05, 0.24, 0.07));
    }
    head.add(winch);
    const ropeCoil = msh(hTorus(k, 'ballista_ropes', 0.17, 0.035, 5, 14), rope, 0, 0.24, -0.34, 1.2, 1.4, 0.7, 0, 0, 0);
    head.add(ropeCoil);
    const nockY = yBow + 0.02;
    const stringL = msh(gBox(k), rope, 0, 0, 0, 0.032, 0.032, 1);
    const stringR = msh(gBox(k), rope, 0, 0, 0, 0.032, 0.032, 1);
    head.add(stringL, stringR);
    const bolt = new THREE.Group();
    bolt.add(msh(gCyl6(k), wood, 0, 0, 0.55, 0.065, 1.08, 0.065, Math.PI / 2));
    bolt.add(noShadow(msh(gOcta(k), boltTip.mat, 0, 0, 1.2, 0.15, 0.15, 0.36)));
    bolt.add(msh(gCone6(k), gold, 0, 0, 1.06, 0.15, 0.22, 0.15, Math.PI / 2));
    bolt.add(msh(gBox(k), gold, 0, 0.085, 0.08, 0.13, 0.022, 0.22, 0, 0, 0.42));
    bolt.add(msh(gBox(k), gold, 0, 0.085, 0.08, 0.13, 0.022, 0.22, 0, 0, -0.42));
    bolt.position.set(0, 0.245, 0);
    head.add(bolt);
    const restZ = z0 + 0.16;
    const drawLen = 0.74;
    topY = 1.94;
    muzzleY = pivotY + 0.245;
    markerY = 2.54;
    tickFn = (t) => {
      const nockZ = restZ - loaded * (1 - kick) * drawLen + kick * 0.13;
      setBar(stringL, -tipX, nockY, tipZ, 0, nockY, nockZ, 0.032, 0.032);
      setBar(stringR, tipX, nockY, tipZ, 0, nockY, nockZ, 0.032, 0.032);
      limbRoot.scale.set(1 + kick * 0.06 - fireAmt * 0.016, 1, 1 + kick * 0.022);
      limbRoot.rotation.x = kick * 0.03;
      winch.rotation.x = -(1 - loaded) * 2.6 + kick * 1.2;
      skull.rotation.x = kick * 0.1 + Math.sin(t * 1.6) * 0.015;
      bolt.position.z = nockZ;
      bolt.visible = kick < 0.2;
    };
  } else if (level === 3 && branch === 'A') {
    // 3A Harpoon Ballista — massive launcher, recurved limbs, chain coils, barbed golden harpoon
    add(msh(gCyl8(k), stone, 0, 0.46, 0, 1.66, 0.16, 1.66));
    add(msh(gCyl8(k), obsidianLight, 0, 0.55, 0, 1.4, 0.08, 1.4));
    for (const s of [-1, 1]) {
      add(msh(gBox(k), woodDark, s * 0.44, 0.86, 0, 0.26, 0.66, 0.7));
      for (const y of [0.62, 1.06]) add(msh(gBox(k), iron, s * 0.44, y, 0, 0.3, 0.08, 0.76));
      add(msh(gBox(k), gold, s * 0.44, 1.2, 0, 0.32, 0.08, 0.8));
      addLimb(k, group, bone, s * 0.52, 0.52, 0.3, s * 0.3, 1.18, 0.08, 0.2);
      addLimb(k, group, bone, s * 0.52, 0.52, -0.3, s * 0.3, 1.18, -0.08, 0.2);
    }
    add(msh(gBox(k), wood, 0, 1.16, 0, 0.98, 0.14, 0.72));
    // coil of chain resting on the base corner + winch post
    for (let i = 0; i < 3; i++) add(msh(hTorus(k, `ballista_chainCoil_${i}`, 0.2 - i * 0.028, 0.045, 6, 14), iron, 0.56, 0.68 + i * 0.075, 0.36));
    add(msh(gCyl8(k), gold, 0.56, 1.0, 0.36, 0.09, 0.34, 0.09));
    add(msh(gOcta(k), hdrGold, 0.56, 1.22, 0.36, 0.14, 0.2, 0.14));
    // head
    const limbRoot = new THREE.Group();
    head.add(limbRoot);
    const yBow = 0.22, x0 = 0.1, z0 = 0.48, R = 1.15, sweep = 1.08;
    head.add(msh(gBox(k), woodDark, 0, 0.1, 0.14, 0.22, 0.2, 1.52));
    for (const s of [-1, 1]) {
      head.add(msh(gBox(k), iron, s * 0.12, 0.1, 0.14, 0.045, 0.1, 1.46));
      head.add(msh(gBox(k), gold, s * 0.135, 0.1, 0.3, 0.045, 0.14, 0.12));
    }
    for (const z of [-0.42, 0.08, 0.52]) head.add(msh(gBox(k), iron, 0, 0.1, z, 0.26, 0.23, 0.09));
    head.add(msh(gBox(k), woodDark, 0, 0.08, -0.52, 0.3, 0.3, 0.24));
    head.add(msh(gBox(k), iron, 0, 0.27, z0, 0.34, 0.4, 0.2));
    const geo = limbArcGeo(k, 'ballista_limbHarpoon', R, 0.088, sweep);
    const geoInner = limbArcGeo(k, 'ballista_limbHarpoonInner', 0.86, 0.055, 0.84);
    for (const s of [-1, 1]) {
      const lim = msh(geo, woodDark, s * x0, yBow, z0 - R);
      lim.scale.x = s;
      const lim2 = msh(geoInner, bone, s * x0, yBow - 0.075, z0 - 0.86);
      lim2.scale.x = s;
      limbRoot.add(lim, lim2);
      head.add(msh(gBox(k), gold, s * (x0 + 0.02), yBow - 0.04, z0, 0.16, 0.3, 0.22));
    }
    const tipX = x0 + R * Math.sin(sweep);
    const tipZ = z0 - R * (1 - Math.cos(sweep));
    for (const s of [-1, 1]) {
      head.add(msh(vTorus(k, 'ballista_pulley', 0.15, 0.045, 6, 14), gold, s * tipX, yBow, tipZ));
      head.add(msh(gCyl8(k), iron, s * tipX, yBow, tipZ, 0.13, 0.09, 0.13, Math.PI / 2));
      head.add(noShadow(msh(gOcta(k), hdrGold, s * tipX, yBow + 0.17, tipZ, 0.08, 0.14, 0.08)));
    }
    const nockY = yBow + 0.02;
    const stringL = msh(gBox(k), rope, 0, 0, 0, 0.046, 0.046, 1);
    const stringR = msh(gBox(k), rope, 0, 0, 0, 0.046, 0.046, 1);
    head.add(stringL, stringR);
    const harpoon = new THREE.Group();
    harpoon.add(msh(gCyl6(k), wood, 0, 0, 0.95, 0.09, 1.9, 0.09, Math.PI / 2));
    harpoon.add(msh(gCyl6(k), iron, 0, 0, 0.22, 0.11, 0.18, 0.11, Math.PI / 2));
    harpoon.add(msh(gCyl6(k), gold, 0, 0, 1.72, 0.12, 0.16, 0.12, Math.PI / 2));
    harpoon.add(noShadow(msh(gOcta(k), boltTip.mat, 0, 0, 2.06, 0.22, 0.22, 0.62)));
    for (const s of [-1, 1]) {
      harpoon.add(msh(gCone6(k), boltTip.mat, s * 0.16, 0, 1.86, 0.1, 0.34, 0.1, -Math.PI / 2, 0, -s * 0.55));
    }
    harpoon.add(msh(gCone6(k), iron, 0, 0.13, 0.03, 0.09, 0.26, 0.09, -Math.PI / 2 - 0.5));
    harpoon.position.set(0, 0.3, 0);
    head.add(harpoon);
    // trailing chain draped from the shaft rear toward the winch
    const chainA = msh(gBox(k), iron, 0, 0, 0, 0.05, 0.05, 1);
    const chainB = msh(gBox(k), iron, 0, 0, 0, 0.05, 0.05, 1);
    const chainC = msh(gBox(k), iron, 0, 0, 0, 0.05, 0.05, 1);
    head.add(chainA, chainB, chainC);
    const restZ = z0 + 0.2;
    const drawLen = 0.92;
    topY = 2.02;
    muzzleY = pivotY + 0.31;
    markerY = 2.62;
    tickFn = () => {
      const nockZ = restZ - loaded * (1 - kick) * drawLen + kick * 0.15;
      setBar(stringL, -tipX, nockY, tipZ, 0, nockY, nockZ, 0.046, 0.046);
      setBar(stringR, tipX, nockY, tipZ, 0, nockY, nockZ, 0.046, 0.046);
      limbRoot.scale.set(1 + kick * 0.055 - fireAmt * 0.014, 1, 1 + kick * 0.02);
      limbRoot.rotation.x = kick * 0.03;
      harpoon.position.z = nockZ - restZ + loaded * (1 - kick) * 0.1;
      harpoon.visible = kick < 0.2;
      harpoon.rotation.z = kick * 0.25;
      // chain sags from the harpoon tail toward the rear winch, tightening during reload
      const sag = 0.1 + (1 - loaded) * 0.16 + kick * 0.2;
      setBar(chainA, 0.02, 0.3, harpoon.position.z + 0.5, 0.2, 0.08, -0.1, 0.05, 0.05);
      setBar(chainB, 0.2, 0.08, -0.1, 0.12, -sag + 0.1, -0.3, 0.05, 0.05);
      setBar(chainC, 0.12, -sag + 0.1, -0.3, 0.0, 0.16, -0.5, 0.05, 0.05);
    };
  } else {
    // 3B Repeater Ballista — rotary four-bolt drum magazine, crank & hopper
    add(msh(gCyl8(k), stone, 0, 0.46, 0, 1.62, 0.16, 1.62));
    add(msh(gCyl8(k), obsidianLight, 0, 0.55, 0, 1.36, 0.08, 1.36));
    for (const s of [-1, 1]) {
      addLimb(k, group, iron, s * 0.46, 0.54, 0, s * 0.22, 1.1, 0, 0.22);
      addLimb(k, group, gold, s * 0.36, 0.62, 0, s * 0.2, 1.06, 0, 0.1);
      add(msh(gCyl8(k), gold, s * 0.24, 1.1, 0, 0.18, 0.1, 0.18));
    }
    add(msh(gCyl8(k), iron, 0, 1.1, 0, 0.5, 0.1, 0.5));
    const limbRoot = new THREE.Group();
    head.add(limbRoot);
    const yBow = 0.16, x0 = 0.08, z0 = 0.32, R = 0.8, sweep = 0.95;
    head.add(msh(gBox(k), wood, 0, 0.02, 0, 0.34, 0.14, 0.98));
    head.add(msh(gBox(k), iron, 0, 0.02, 0.36, 0.4, 0.16, 0.1));
    for (const s of [-1, 1]) head.add(msh(gBox(k), gold, s * 0.18, 0.03, 0.38, 0.05, 0.2, 0.14));
    const geo = limbArcGeo(k, 'ballista_limbRepeater', R, 0.055, sweep);
    const geoInner = limbArcGeo(k, 'ballista_limbRepeaterInner', 0.62, 0.035, 0.8);
    for (const s of [-1, 1]) {
      const lim = msh(geo, woodDark, s * x0, yBow, z0 - R);
      lim.scale.x = s;
      const lim2 = msh(geoInner, iron, s * x0, yBow - 0.03, z0 - 0.62);
      lim2.scale.x = s;
      limbRoot.add(lim, lim2);
      head.add(msh(gBox(k), gold, s * (x0 + 0.02), yBow - 0.015, z0, 0.12, 0.16, 0.12));
    }
    const tipX = x0 + R * Math.sin(sweep);
    const tipZ = z0 - R * (1 - Math.cos(sweep));
    for (const s of [-1, 1]) head.add(noShadow(msh(gOcta(k), hdrGold, s * tipX, yBow + 0.05, tipZ, 0.08, 0.12, 0.08)));
    // rotary four-bolt drum magazine
    const drum = new THREE.Group();
    drum.position.set(0, 0.3, 0.06);
    drum.add(msh(k.geo('repeater_drum', () => new THREE.CylinderGeometry(0.31, 0.31, 0.6, 8).rotateX(Math.PI / 2)), woodDark, 0, 0, 0));
    for (const z of [-0.2, 0.2]) drum.add(msh(vTorus(k, 'repeater_drumBand', 0.32, 0.04, 6, 18), gold, 0, 0, z));
    drum.add(msh(k.geo('repeater_drumFace', () => new THREE.CylinderGeometry(0.27, 0.27, 0.07, 8).rotateX(Math.PI / 2)), gold, 0, 0, 0.33));
    drum.add(msh(k.geo('repeater_drumHub', () => new THREE.CylinderGeometry(0.1, 0.1, 0.1, 8).rotateX(Math.PI / 2)), iron, 0, 0, 0.39));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const bx = Math.cos(a) * 0.17, by = Math.sin(a) * 0.17;
      drum.add(msh(gCyl8(k), iron, bx, by, 0.36, 0.11, 0.08, 0.11, Math.PI / 2));
      drum.add(msh(gCyl6(k), wood, bx, by, 0.72, 0.05, 0.62, 0.05, Math.PI / 2));
      drum.add(noShadow(msh(gOcta(k), boltTip.mat, bx, by, 1.04, 0.1, 0.1, 0.24)));
      drum.add(msh(gBox(k), gold, bx, by + 0.045, 0.94, 0.09, 0.02, 0.12, 0, 0, 0.4));
    }
    drum.add(noShadow(msh(hTorus(k, 'repeater_drumGlow', 0.31, 0.02, 5, 20), hdrGold, 0, 0, 0.245)));
    head.add(drum);
    // bolt hopper atop the drum
    head.add(msh(gBox(k), woodDark, 0, 0.68, 0.02, 0.26, 0.3, 0.32));
    head.add(msh(gBox(k), gold, 0, 0.85, 0.02, 0.3, 0.06, 0.36));
    for (let i = -1; i <= 1; i++) head.add(msh(gCyl6(k), wood, i * 0.07, 0.92, 0.02, 0.035, 0.18, 0.035));
    // crank on the left cheek of the drum
    const crank = new THREE.Group();
    crank.position.set(-0.25, 0.3, 0.06);
    crank.add(msh(gCyl8(k), iron, 0.12, 0, 0, 0.09, 0.22, 0.09, 0, 0, Math.PI / 2));
    crank.add(msh(gBox(k), gold, -0.02, 0.13, 0, 0.05, 0.34, 0.07));
    crank.add(msh(gCyl6(k), wood, -0.08, 0.28, 0, 0.07, 0.2, 0.07, 0, 0, Math.PI / 2));
    head.add(crank);
    const nockY = yBow + 0.02;
    const stringL = msh(gBox(k), rope, 0, 0, 0, 0.028, 0.028, 1);
    const stringR = msh(gBox(k), rope, 0, 0, 0, 0.028, 0.028, 1);
    head.add(stringL, stringR);
    const restZ = z0 + 0.12;
    const drawLen = 0.5;
    topY = 1.86;
    muzzleY = pivotY + 0.3;
    markerY = 2.46;
    tickFn = () => {
      const nockZ = restZ - loaded * (1 - kick) * drawLen + kick * 0.1;
      setBar(stringL, -tipX, nockY, tipZ, 0, nockY, nockZ, 0.028, 0.028);
      setBar(stringR, tipX, nockY, tipZ, 0, nockY, nockZ, 0.028, 0.028);
      drum.rotation.z = drumAngle;
      crank.rotation.x = drumAngle * 1.2 + (1 - loaded) * 0.8;
      limbRoot.scale.set(1 + kick * 0.05 - fireAmt * 0.012, 1, 1 + kick * 0.02);
      limbRoot.rotation.x = kick * 0.03;
    };
  }

  const view: BuiltTower = {
    group,
    topY,
    recoil: 0,
    muzzleY,
    markerY,
    tick: (t, dt, st) => {
      const firing = st.firing === true;
      let fired = false;
      if (firing && !lastFiring) fired = true;
      if (view.recoil > 0) {
        kick = Math.max(kick, Math.min(1, view.recoil));
        view.recoil = 0;
        if (!firing) fired = true;
      }
      lastFiring = firing;
      if (fired) {
        kick = Math.max(kick, 0.85);
        loaded = 0;
        if (isRepeater) drumTarget -= Math.PI / 2;
      }
      kick = Math.max(0, kick - dt * 5.5);
      loaded = Math.min(1, loaded + dt * 1.25);
      fireAmt += ((firing ? 1 : 0) - fireAmt) * Math.min(1, dt * 12);
      dim += ((st.disabled ? 1 : 0) - dim) * Math.min(1, dt * 8);
      // aiming: the entire upper assembly (limbs, string, bolt/launcher/drum, crest, winch, hopper, crank)
      // lives in `head`, which tracks the sim's aimYaw responsively; only idle (no target) does a slow sweep.
      const aiming = st.aimYaw !== undefined;
      const target = aiming ? (st.aimYaw as number) : Math.sin(t * 0.55) * 0.5 * (1 - dim);
      // snappy critically-damped follow (~10-14 /s feel): fast snap for big bearing changes, tight tracking otherwise
      let delta = target - yaw;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      const turnRate = aiming ? (Math.abs(delta) > 0.6 ? 14 : 11) : 4.5;
      yaw = lerpAngle(yaw, target, 1 - Math.exp(-dt * turnRate));
      head.rotation.y = yaw;
      head.rotation.x = dim * 0.26 - kick * 0.05;
      // recoil slides the whole turret back along the opposite of its fired bearing (yaw), with a tiny muzzle climb
      head.position.x = -Math.sin(yaw) * kick * 0.16;
      head.position.z = -Math.cos(yaw) * kick * 0.16;
      head.position.y = pivotY - dim * 0.05;
      if (isRepeater) drumAngle += (drumTarget - drumAngle) * Math.min(1, dt * 11);
      setPulse(boltTip, dim, 1 + fireAmt * 0.45 + kick * 1.1);
      tickFn(t, dt, st);
    },
  };
  return view;
}

function buildFurnaceTower(k: MeshKit, level: 1 | 2 | 3, branch: TowerBranch | null): BuiltTower {
  const group = new THREE.Group();
  group.add(buildTowerPlinth(k));
  const obsidian = k.cel('obsidian', { color: PALETTE.obsidian, rimColor: '#FF5577', rimStrength: 0.38 });
  const obsidianLight = k.cel('obsidianLight', { color: PALETTE.obsidianLight, rimColor: '#C0CCFF', rimStrength: 0.3 });
  const iron = k.cel('iron', { color: '#20212C', rimColor: '#A8B4D8', rimStrength: 0.32 });
  const ironDark = k.cel('ironDark', { color: '#171822', rimColor: '#FF8866', rimStrength: 0.25 });
  const brass = k.cel('brass', { color: '#8A6428', rimColor: '#FFD166', rimStrength: 0.4 });
  const stone = k.cel('ballistaStone', { color: '#383D53', rimColor: '#B8C8FF', rimStrength: 0.26, pattern: 'stone', patternScale: 1.2 });
  const wood = k.cel('gateWood', { color: '#6E4426', rimColor: '#FFC27A', rimStrength: 0.25, pattern: 'wood', patternScale: 1.3 });
  const leather = k.cel('bellowsLeather', { color: '#4A2E24', rimColor: '#FFB07A', rimStrength: 0.25 });
  const silver = k.cel('gloomSilver', { color: '#9AA6C0', rimColor: '#FFFFFF', rimStrength: 0.45 });
  const bone = k.cel('furnaceBone', { color: '#D8CDB8', rimColor: '#FFF6E0', rimStrength: 0.3 });
  const add = (m: THREE.Object3D): void => { group.add(m); };
  const noShadow = (m: THREE.Mesh): THREE.Mesh => { m.castShadow = false; return m; };
  const isGloom = level === 3 && branch === 'B';
  // emissive palette: bloodflame orange vs. gloom violet-ash
  const coals = instHdr(k, isGloom ? '#9A58FF' : '#FF5A18', 2.9, 0.22);
  const glowM = instHdr(k, isGloom ? '#C48CFF' : '#FF8A2A', 2.7, 0.2);
  const coreM = instHdr(k, isGloom ? '#F0DCFF' : '#FFD36A', 3.5, 0.2);

  const addBellows = (bx: number, by: number, bz: number): { top: THREE.Mesh; bag: THREE.Mesh } => {
    const grp = new THREE.Group();
    grp.position.set(bx, by, bz);
    grp.add(msh(gBox(k), wood, -0.02, -0.1, 0, 0.36, 0.05, 0.44, 0, 0, -0.22));
    const bag = msh(gSphere(k), leather, -0.04, 0, 0, 0.28, 0.34, 0.4);
    grp.add(bag);
    grp.add(msh(gCyl8(k), brass, 0.18, -0.02, 0, 0.1, 0.26, 0.1, 0, 0, Math.PI / 2));
    const top = msh(gBox(k), wood, -0.04, 0.1, 0, 0.38, 0.05, 0.46);
    grp.add(top);
    grp.add(msh(gCyl6(k), ironDark, -0.22, 0.14, 0, 0.05, 0.34, 0.05, 0, 0, Math.PI / 2));
    grp.add(msh(gBox(k), iron, -0.03, -0.02, 0.16, 0.3, 0.26, 0.05, 0, 0, -0.12));
    add(grp);
    return { top, bag };
  };

  let topY = 2.48;
  let muzzleY = 1.0;
  let markerY = 2.9;
  let tickFn: (t: number, dt: number, st: TowerTickState) => void = () => {};
  let dim = 0;
  let kick = 0;
  let fireAmt = 0;

  if (level === 1) {
    // Lv1 Bloodflame Furnace — squat obsidian stove, iron grate mouth, chimney stack, side bellows
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(msh(gBox(k), iron, sx * 0.36, 0.43, sz * 0.3, 0.16, 0.12, 0.16));
    add(msh(gBox(k), obsidian, 0, 0.84, -0.02, 0.94, 0.82, 0.86));
    add(msh(gBox(k), obsidianLight, 0, 1.27, -0.02, 1.02, 0.1, 0.94));
    for (const sx of [-1, 1]) {
      add(msh(gBox(k), obsidianLight, sx * 0.43, 0.84, -0.02, 0.09, 0.82, 0.9));
      add(msh(gBox(k), iron, sx * 0.475, 0.84, 0.38, 0.035, 0.8, 0.08));
      add(noShadow(msh(gBox(k), glowM.mat, sx * 0.476, 0.96, -0.12, 0.03, 0.075, 0.26)));
      add(noShadow(msh(gBox(k), glowM.mat, sx * 0.476, 0.82, -0.12, 0.03, 0.075, 0.26)));
    }
    // iron grate mouth at y 1.0
    add(msh(gBox(k), iron, 0, 1.0, 0.43, 0.64, 0.48, 0.08));
    add(noShadow(msh(gBox(k), glowM.mat, 0, 1.0, 0.465, 0.52, 0.36, 0.04)));
    for (let i = -2; i <= 2; i++) add(msh(gBox(k), ironDark, i * 0.1, 1.0, 0.49, 0.04, 0.38, 0.05));
    add(msh(gBox(k), ironDark, 0, 1.0, 0.495, 0.54, 0.04, 0.05));
    for (const [cx, cy] of [[-0.14, 0.9], [0.1, 0.92], [0, 0.86], [0.18, 0.9]] as [number, number][]) {
      add(noShadow(msh(gOcta(k), coals.mat, cx, cy, 0.48, 0.1, 0.08, 0.07)));
    }
    // chimney stack at the back
    add(msh(k.geo('furnace_chimney1', () => new THREE.CylinderGeometry(0.15, 0.2, 1.0, 8)), obsidianLight, 0, 1.8, -0.3));
    add(msh(hTorus(k, 'furnace_chimRing1', 0.185, 0.04, 5, 14), brass, 0, 2.0, -0.3));
    add(msh(gCone6(k), ironDark, 0, 2.36, -0.3, 0.48, 0.22, 0.48));
    add(noShadow(msh(gOcta(k), coreM.mat, 0, 2.31, -0.3, 0.2, 0.12, 0.2)));
    const bl = addBellows(-0.62, 0.84, 0.04);
    topY = 2.48;
    muzzleY = 1.0;
    markerY = 2.9;
    tickFn = (t) => {
      const pump = (1 - dim) * Math.sin(t * 2.6) * 0.12;
      bl.top.rotation.z = pump;
      bl.top.position.y = 0.1 + pump * 0.3;
      bl.bag.scale.set(0.28 + Math.abs(pump) * 0.4, 0.34 - Math.abs(pump) * 0.18, 0.4);
    };
  } else if (level === 2) {
    // Lv2 Bloodflame Furnace II — brass-valved double chimney, rune vents, wide grate mouth
    add(msh(gBox(k), stone, 0, 0.45, 0, 1.16, 0.16, 1.02));
    add(msh(gBox(k), obsidian, 0, 0.92, -0.02, 1.06, 0.94, 0.9));
    add(msh(gBox(k), obsidianLight, 0, 1.45, -0.02, 1.14, 0.12, 0.98));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) add(msh(gBox(k), brass, sx * 0.52, 0.92, sz * 0.42, 0.075, 0.94, 0.075));
      add(msh(gBox(k), brass, sx * 0.52, 1.42, -0.02, 0.08, 0.08, 0.92));
      add(msh(gBox(k), brass, sx * 0.52, 0.52, -0.02, 0.08, 0.08, 0.92));
    }
    add(msh(gBox(k), brass, 0, 1.5, 0, 1.15, 0.07, 0.72));
    // rune vents on both flanks
    for (const sx of [-1, 1]) {
      for (let i = 0; i < 3; i++) add(noShadow(msh(gBox(k), glowM.mat, sx * 0.535, 0.78 + i * 0.16, -0.12, 0.03, 0.07, 0.28)));
      add(noShadow(msh(gBox(k), glowM.mat, sx * 0.535, 0.86, 0.18, 0.03, 0.36, 0.07)));
    }
    // wide brass-framed mouth at y 1.0
    add(msh(gBox(k), brass, 0, 1.0, 0.45, 0.78, 0.54, 0.08));
    add(msh(gBox(k), ironDark, 0, 1.0, 0.485, 0.64, 0.42, 0.06));
    add(noShadow(msh(gBox(k), glowM.mat, 0, 1.0, 0.5, 0.58, 0.36, 0.04)));
    for (let i = -3; i <= 3; i++) add(msh(gBox(k), iron, i * 0.085, 1.0, 0.52, 0.035, 0.4, 0.055));
    add(msh(gBox(k), ironDark, 0, 1.0, 0.528, 0.6, 0.04, 0.04));
    for (const [cx, cy] of [[-0.18, 0.92], [0.16, 0.9], [0, 0.87], [0.24, 0.93], [-0.06, 0.94]] as [number, number][]) {
      add(noShadow(msh(gOcta(k), coals.mat, cx, cy, 0.51, 0.11, 0.08, 0.07)));
    }
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) add(noShadow(msh(gOcta(k), coreM.mat, sx * 0.36, 1.0 + sy * 0.24, 0.535, 0.075, 0.075, 0.055)));
    // twin chimneys with rotating brass valve wheels
    const valveWheels: THREE.Group[] = [];
    for (const s of [-1, 1]) {
      add(msh(gCyl8(k), ironDark, s * 0.28, 1.92, -0.3, 0.24, 0.94, 0.24));
      add(msh(hTorus(k, 'furnace_chimRing2', 0.16, 0.035, 5, 14), brass, s * 0.28, 2.12, -0.3));
      add(msh(gCone6(k), brass, s * 0.28, 2.44, -0.3, 0.42, 0.18, 0.42));
      add(noShadow(msh(gOcta(k), coreM.mat, s * 0.28, 2.4, -0.3, 0.16, 0.1, 0.16)));
      add(msh(gCyl8(k), brass, s * 0.28, 1.74, -0.15, 0.07, 0.22, 0.07, Math.PI / 2));
      const wheel = new THREE.Group();
      wheel.position.set(s * 0.28, 1.74, -0.03);
      wheel.add(msh(vTorus(k, 'furnace_valveWheel', 0.13, 0.028, 5, 14), brass, 0, 0, 0));
      wheel.add(msh(gBox(k), brass, 0, 0, 0, 0.25, 0.028, 0.028));
      wheel.add(msh(gBox(k), brass, 0, 0, 0, 0.028, 0.25, 0.028));
      add(wheel);
      valveWheels.push(wheel);
    }
    // pressure gauge on the brow
    add(msh(gCyl8(k), brass, 0, 1.4, 0.48, 0.24, 0.08, 0.24, Math.PI / 2));
    add(noShadow(msh(gOcta(k), glowM.mat, 0, 1.4, 0.535, 0.12, 0.12, 0.04)));
    const bl = addBellows(-0.72, 0.9, 0.05);
    topY = 2.56;
    muzzleY = 1.0;
    markerY = 3.0;
    tickFn = (t) => {
      for (let i = 0; i < valveWheels.length; i++) {
        valveWheels[i].rotation.z = Math.sin(t * 1.3 + i * 1.7) * 0.45 + (fireAmt + kick) * 2.4;
      }
      const pump = (1 - dim) * Math.sin(t * 2.9) * 0.12;
      bl.top.rotation.z = pump;
      bl.top.position.y = 0.1 + pump * 0.3;
      bl.bag.scale.set(0.28 + Math.abs(pump) * 0.4, 0.34 - Math.abs(pump) * 0.18, 0.4);
    };
  } else if (level === 3 && branch === 'A') {
    // 3A Infernal Furnace — hulking blast furnace, dragon-maw grate, molten channels, smokestack & magma core
    for (const [fx0, fz0] of [[-0.5, -0.38], [0.5, -0.38], [-0.5, 0.38], [0.5, 0.38]] as [number, number][]) {
      add(msh(gBox(k), iron, fx0, 0.44, fz0, 0.24, 0.14, 0.24));
    }
    add(msh(k.geo('furnace_belly', () => new THREE.CylinderGeometry(0.56, 0.66, 0.84, 10)), obsidian, 0, 0.86, -0.04, 1.12, 1, 1.0));
    const bellyTop = msh(gSphere(k), obsidian, 0, 1.3, -0.04, 1.14, 0.82, 0.98);
    add(bellyTop);
    for (const [r, y] of [[0.65, 0.62], [0.62, 1.02], [0.5, 1.4]] as [number, number][]) {
      add(msh(hTorus(k, `furnace_bellyBand_${y}`, r, 0.055, 6, 24), iron, 0, y, -0.04, 1.08, 1, 0.96));
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      add(msh(gBox(k), iron, Math.cos(a) * 0.62, 1.0, -0.04 + Math.sin(a) * 0.56, 0.1, 0.92, 0.1, 0, -a, 0.14));
    }
    for (const a of [0.5, Math.PI - 0.5, Math.PI + 0.7, -0.7]) {
      add(msh(gCone6(k), obsidianLight, Math.cos(a) * 0.42, 1.74, -0.04 + Math.sin(a) * 0.36, 0.18, 0.52, 0.18, Math.sin(a) * 0.42, 0, -Math.cos(a) * 0.42));
    }
    // dragon-maw snout
    const maw = new THREE.Group();
    maw.position.set(0, 1.06, 0.5);
    maw.add(msh(gBox(k), obsidian, 0, 0.22, 0.14, 0.86, 0.22, 0.52, 0.16));
    maw.add(msh(gBox(k), obsidian, 0, -0.22, 0.1, 0.78, 0.2, 0.46, -0.14));
    maw.add(noShadow(msh(gBox(k), glowM.mat, 0, 0, 0.26, 0.66, 0.4, 0.08)));
    for (const [tx0, ty0, ts] of [[-0.27, 0.14, 0.08], [-0.14, 0.15, 0.09], [0, 0.16, 0.1], [0.14, 0.15, 0.09], [0.27, 0.14, 0.08]] as [number, number, number][]) {
      maw.add(msh(gCone6(k), iron, tx0, ty0, 0.4, ts, 0.24, ts, Math.PI));
      maw.add(msh(gCone6(k), bone, tx0 * 0.82, -0.12, 0.38, ts * 0.85, 0.2, ts * 0.85));
    }
    for (const s of [-1, 1]) {
      maw.add(msh(gCone6(k), bone, s * 0.46, 0.02, 0.14, 0.16, 0.42, 0.16, Math.PI / 2, 0, s * -0.25));
      maw.add(noShadow(msh(gOcta(k), coreM.mat, s * 0.28, 0.345, 0.31, 0.09, 0.065, 0.07)));
      maw.add(noShadow(msh(gBox(k), glowM.mat, s * 0.34, -0.34, 0.3, 0.07, 0.5, 0.06, 0, 0, s * 0.42)));
    }
    maw.add(noShadow(msh(gBox(k), glowM.mat, 0, -0.5, 0.32, 0.34, 0.07, 0.1)));
    add(maw);
    // magma core porthole on the right flank + glowing seams on both flanks
    add(msh(vTorus(k, 'furnace_coreRing', 0.19, 0.055, 6, 16), iron, 0.64, 1.02, 0.06, 1, 1, 1, 0, Math.PI / 2, 0));
    add(noShadow(msh(gSphereLow(k), coreM.mat, 0.65, 1.02, 0.06, 0.28, 0.3, 0.28)));
    for (const sx of [-1, 1]) {
      add(noShadow(msh(gBox(k), glowM.mat, sx * 0.7, 0.86, -0.12, 0.06, 0.07, 0.42)));
      add(noShadow(msh(gBox(k), glowM.mat, sx * 0.66, 0.74, -0.2, 0.055, 0.06, 0.3)));
    }
    for (let i = -1; i <= 1; i++) add(noShadow(msh(gBox(k), glowM.mat, i * 0.11, 1.5, 0.41, 0.055, 0.22, 0.06, 0.3)));
    // tall smokestack with flared crown & ember mouth
    add(msh(k.geo('furnace_stack', () => new THREE.CylinderGeometry(0.2, 0.3, 1.55, 8)), obsidianLight, 0, 2.42, -0.44));
    for (const y of [2.0, 2.6, 3.06]) add(msh(hTorus(k, `furnace_stackBand_${y}`, 0.235 + (3.06 - y) * 0.05, 0.045, 5, 16), iron, 0, y, -0.44));
    add(msh(k.geo('furnace_crown', () => new THREE.CylinderGeometry(0.42, 0.22, 0.3, 8)), obsidian, 0, 3.32, -0.44));
    add(noShadow(msh(gOcta(k), coals.mat, 0, 3.42, -0.44, 0.5, 0.2, 0.5)));
    for (const s of [-1, 1]) {
      add(msh(gCyl8(k), ironDark, s * 0.44, 2.2, -0.36, 0.2, 0.86, 0.2));
      add(msh(gCone6(k), obsidian, s * 0.44, 2.68, -0.36, 0.32, 0.16, 0.32));
    }
    topY = 3.55;
    muzzleY = 1.08;
    markerY = 4.15;
    tickFn = (t) => {
      const flare = fireAmt + kick * 0.55;
      maw.scale.set(1 + flare * 0.035, 1 + flare * 0.06 + 0.018 * Math.sin(t * 6.2) * (1 - dim), 1);
      maw.position.y = 1.06 + 0.014 * Math.sin(t * 5.1);
      bellyTop.position.y = 1.3 + 0.014 * Math.sin(t * 2.2);
    };
  } else {
    // 3B Gloom Censer — gothic brazier pavilion with hanging censer lanterns, violet-ash glow, silver incense pipes
    add(msh(gCyl8(k), obsidianLight, 0, 0.46, 0, 1.66, 0.16, 1.66));
    add(msh(gCyl8(k), obsidian, 0, 0.57, 0, 1.36, 0.12, 1.36));
    add(noShadow(msh(hTorus(k, 'gloom_runeRing', 0.62, 0.028, 5, 26), glowM.mat, 0, 0.645, 0)));
    // brazier bowl
    add(msh(k.geo('gloom_bowl', () => new THREE.CylinderGeometry(0.34, 0.22, 0.34, 8)), obsidianLight, 0, 0.86, 0));
    add(msh(hTorus(k, 'gloom_bowlRim', 0.35, 0.04, 5, 18), silver, 0, 1.03, 0));
    add(noShadow(msh(gOcta(k), coals.mat, 0, 1.05, 0, 0.48, 0.14, 0.48)));
    add(noShadow(msh(gOcta(k), coreM.mat, 0, 1.08, 0, 0.24, 0.12, 0.24)));
    // four slender gothic pillars with brass capitals
    const px = 0.5, pz = 0.46;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        add(msh(gCyl6(k), obsidianLight, sx * px, 1.46, sz * pz, 0.11, 1.84, 0.11));
        add(msh(gCyl8(k), brass, sx * px, 0.7, sz * pz, 0.19, 0.1, 0.19));
        add(msh(gCyl8(k), brass, sx * px, 2.24, sz * pz, 0.2, 0.1, 0.2));
        add(msh(gCyl8(k), obsidian, sx * px, 1.5, sz * pz, 0.145, 0.14, 0.145));
      }
    }
    const archFB = k.geo('gloom_archFB', () => new THREE.TorusGeometry(0.5, 0.042, 5, 12, Math.PI));
    const archLR = k.geo('gloom_archLR', () => new THREE.TorusGeometry(0.46, 0.042, 5, 12, Math.PI));
    for (const sz of [-1, 1]) add(msh(archFB, obsidianLight, 0, 2.28, sz * pz));
    for (const sx of [-1, 1]) add(msh(archLR, obsidianLight, sx * px, 2.28, 0, 1, 1, 1, 0, Math.PI / 2, 0));
    // cornice + tall spire + needle finial
    add(msh(gCyl8(k), obsidianLight, 0, 2.8, 0, 1.34, 0.1, 1.26));
    add(msh(gCone8(k), obsidian, 0, 3.28, 0, 1.16, 0.9, 1.1));
    add(msh(gCyl8(k), brass, 0, 3.76, 0, 0.2, 0.07, 0.2));
    add(msh(gCone6(k), brass, 0, 3.94, 0, 0.09, 0.34, 0.09));
    for (const a of [0.6, Math.PI / 2 + 0.6, Math.PI + 0.6, Math.PI * 1.5 + 0.6]) {
      add(msh(gCone6(k), obsidianLight, Math.cos(a) * 0.42, 3.0, Math.sin(a) * 0.38, 0.1, 0.4, 0.1, Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3));
    }
    add(noShadow(msh(gOcta(k), glowM.mat, 0, 3.14, 0.56, 0.1, 0.16, 0.05)));
    // main hanging censer lantern
    const censerPivot = new THREE.Group();
    censerPivot.position.set(0, 2.62, 0.08);
    censerPivot.add(msh(gBox(k), ironDark, 0, -0.3, 0, 0.035, 0.6, 0.035));
    const mainCenser = new THREE.Group();
    mainCenser.position.set(0, -0.74, 0);
    // canopy lid + glowing orb caged by brass ribs, an equator belt and base dish
    mainCenser.add(msh(gCone6(k), obsidianLight, 0, 0.27, 0, 0.48, 0.2, 0.48));
    const mainGlow = noShadow(msh(gSphereLow(k), glowM.mat, 0, -0.02, 0, 0.5, 0.48, 0.5));
    mainCenser.add(mainGlow);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      mainCenser.add(msh(gBox(k), brass, Math.cos(a) * 0.253, -0.02, Math.sin(a) * 0.253, 0.034, 0.46, 0.034));
    }
    mainCenser.add(msh(k.geo('gloom_censerBelt', () => new THREE.TorusGeometry(0.255, 0.03, 5, 18).rotateX(Math.PI / 2)), brass, 0, -0.02, 0));
    mainCenser.add(msh(gCyl8(k), brass, 0, -0.28, 0, 0.34, 0.06, 0.34));
    mainCenser.add(msh(gCone6(k), brass, 0, -0.4, 0, 0.13, 0.22, 0.13, Math.PI));
    censerPivot.add(mainCenser);
    add(censerPivot);
    // four corner censer lanterns (glowing violet core framed by brass cap, belt & droplet finial)
    const miniPivots: THREE.Group[] = [];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const piv = new THREE.Group();
        piv.position.set(sx * px, 2.26, sz * pz);
        piv.add(msh(gBox(k), ironDark, 0, -0.14, 0, 0.025, 0.28, 0.025));
        piv.add(msh(gCone6(k), brass, 0, -0.29, 0, 0.2, 0.12, 0.2));
        piv.add(noShadow(msh(gOcta(k), glowM.mat, 0, -0.4, 0, 0.16, 0.2, 0.16)));
        piv.add(msh(k.geo('gloom_miniBelt', () => new THREE.TorusGeometry(0.068, 0.02, 5, 10).rotateX(Math.PI / 2)), brass, 0, -0.4, 0));
        piv.add(msh(gOcta(k), brass, 0, -0.53, 0, 0.1, 0.14, 0.1));
        add(piv);
        miniPivots.push(piv);
      }
    }
    // silver incense pipes running up both flanks into the pavilion
    for (const s of [-1, 1]) {
      add(msh(gCyl6(k), silver, s * 0.7, 1.24, -0.22, 0.085, 1.28, 0.085));
      add(msh(hTorus(k, 'gloom_pipeCollar', 0.075, 0.03, 5, 12), brass, s * 0.7, 1.84, -0.22));
      add(msh(hTorus(k, 'gloom_pipeValve', 0.1, 0.03, 5, 12), brass, s * 0.7, 1.5, -0.22));
      const elbow = msh(k.geo('gloom_pipeElbow', () => new THREE.TorusGeometry(0.24, 0.042, 6, 12, Math.PI / 2)), silver, s * 0.46, 1.86, -0.22);
      elbow.scale.x = s;
      add(elbow);
      add(msh(gCyl6(k), silver, s * 0.29, 2.1, -0.22, 0.08, 0.36, 0.08, 0, 0, Math.PI / 2));
      add(msh(gOcta(k), brass, s * 0.11, 2.1, -0.22, 0.11, 0.13, 0.11));
    }
    topY = 3.94;
    muzzleY = 1.25;
    markerY = 4.45;
    tickFn = (t) => {
      const flare = fireAmt + kick * 0.55;
      censerPivot.rotation.x = Math.sin(t * 1.9) * 0.14 + dim * 0.05;
      censerPivot.rotation.z = Math.cos(t * 1.45) * 0.08;
      mainCenser.rotation.y = t * 0.6 * (1 - dim * 0.8);
      const ms = 1 + 0.07 * Math.sin(t * 6.2) * (1 - dim) + flare * 0.16;
      mainGlow.scale.set(0.5 * ms, 0.48 * ms, 0.5 * ms);
      mainCenser.scale.setScalar(1 + flare * 0.04);
      for (let i = 0; i < miniPivots.length; i++) {
        miniPivots[i].rotation.x = Math.sin(t * 2.2 + i * 1.7) * 0.2;
        miniPivots[i].rotation.z = Math.cos(t * 1.8 + i * 1.1) * 0.16;
      }
    };
  }

  const view: BuiltTower = {
    group,
    topY,
    recoil: 0,
    muzzleY,
    markerY,
    tick: (t, dt, st) => {
      if (view.recoil > 0) {
        kick = Math.max(kick, Math.min(1, view.recoil));
        view.recoil = 0;
      }
      kick = Math.max(0, kick - dt * 5.5);
      fireAmt += ((st.firing ? 1 : 0) - fireAmt) * Math.min(1, dt * 10);
      dim += ((st.disabled ? 1 : 0) - dim) * Math.min(1, dt * 8);
      const flare = fireAmt + kick * 0.55;
      const flick = 0.86 + 0.09 * Math.sin(t * 11.3) + 0.05 * Math.sin(t * 23.1) + 0.03 * Math.sin(t * 37.7);
      setPulse(coals, dim, flick + flare * 0.55);
      setPulse(glowM, dim, 0.86 + 0.14 * Math.sin(t * 7.7) + flare * 0.95);
      setPulse(coreM, dim, flick * 0.95 + flare * 0.85);
      tickFn(t, dt, st);
    },
  };
  return view;
}

export function buildTower(k: MeshKit, type: TowerType, level: 1 | 2 | 3, branch: TowerBranch | null): TowerView {
  const view: BuiltTower =
    type === 'spire'
      ? buildSpireTower(k, level, branch)
      : type === 'cauldron'
        ? buildCauldronTower(k, level, branch)
        : type === 'obelisk'
          ? buildObeliskTower(k, level, branch)
          : type === 'beam'
            ? buildBeamTower(k, level, branch)
            : type === 'tesla'
              ? buildTeslaTower(k, level, branch)
              : type === 'ballista'
                ? buildBallistaTower(k, level, branch)
                : buildFurnaceTower(k, level, branch);
  // Every tower gets a status marker group high above it (holy slow / beacon boost icons).
  const marker = buildStatusMarker(k);
  view.group.add(marker.group);
  marker.group.position.y =
    view.markerY ?? (type === 'obelisk' ? 3.7 : type === 'cauldron' ? 2.35 : 4.25);
  const baseTick = view.tick;
  const warmedGroup = view.group;
  const wrapped: TowerView = {
    group: view.group,
    topY: view.topY,
    muzzleY: view.muzzleY,
    get recoil() {
      return view.recoil;
    },
    set recoil(v: number) {
      view.recoil = v;
    },
    tick: (t, dt, st) => {
      baseTick(t, dt, st);
      marker.slow.visible = st.auraSlowed;
      marker.boost.visible = st.beaconBoosted;
      if (st.auraSlowed) {
        marker.slow.rotation.y = t * 3.2;
        marker.slow.position.y = Math.sin(t * 4.2) * 0.05;
      }
      if (st.beaconBoosted) {
        marker.boost.rotation.y = -t * 2.4;
        marker.boost.position.y = Math.sin(t * 3.4) * 0.04;
      }
      // gentle whole-tower wobble when slowed by Holy Aura
      warmedGroup.rotation.z = st.auraSlowed ? Math.sin(t * 3.4) * 0.018 : 0;
    },
  };
  return wrapped;
}

function buildStatusMarker(k: MeshKit): { group: THREE.Group; slow: THREE.Group; boost: THREE.Group } {
  const group = new THREE.Group();
  const slow = new THREE.Group();
  const ringGeo = k.geo('marker_ring', () => new THREE.TorusGeometry(0.16, 0.045, 5, 14));
  const slowMat = k.hdr('markerHoly', PALETTE.holy, 2.3);
  const ring = fx(new THREE.Mesh(ringGeo, slowMat), 0);
  ring.rotation.x = Math.PI / 2;
  ring.castShadow = false;
  slow.add(ring);
  const diamond = fx(new THREE.Mesh(gOcta(k), k.hdr('markerHolyCore', '#FFFFFF', 2.0)), 0);
  diamond.scale.set(0.12, 0.22, 0.12);
  diamond.castShadow = false;
  slow.add(diamond);
  const boost = new THREE.Group();
  const star = fx(new THREE.Mesh(gOcta(k), k.hdr('beaconGold', PALETTE.gold, HDR.gold)), 0);
  star.scale.set(0.15, 0.24, 0.15);
  star.castShadow = false;
  boost.add(star);
  const ring2 = fx(new THREE.Mesh(ringGeo, k.hdr('goldTip', PALETTE.gold, HDR.gold)), 0);
  ring2.rotation.x = Math.PI / 2;
  ring2.scale.setScalar(0.75);
  ring2.castShadow = false;
  boost.add(ring2);
  slow.visible = false;
  boost.visible = false;
  group.add(slow, boost);
  return { group, slow, boost };
}

/* ================================================================== */
/* Village Gate (defendable objective)                                 */
/* ================================================================== */

export interface GateView {
  group: THREE.Group;
  tick(time: number, dt: number, hpFrac: number): void;
  impact(): void;
}

export function buildVillageGate(k: MeshKit): GateView {
  const group = new THREE.Group();
  const stone = k.cel('gateStone', { color: '#343A50', rimColor: '#B8C8FF', rimStrength: 0.22, pattern: 'stone', patternScale: 1.1 });
  const stoneLight = k.cel('gateStoneLight', { color: '#4C536E', rimColor: '#FFE0A8', rimStrength: 0.2 });
  const slate = k.cel('roofSlate', { color: PALETTE.slateRoof, rimColor: '#B8C8FF', rimStrength: 0.28, pattern: 'stone', patternScale: 1.2 });
  const wood = k.cel('gateWood', { color: '#6E4426', rimColor: '#FFC27A', rimStrength: 0.25, pattern: 'wood', patternScale: 1.3 });
  const woodDark = k.cel('woodDark', { color: PALETTE.woodDark, rimStrength: 0.15 });
  const iron = k.cel('iron', { color: '#20212C', rimColor: '#A8B4D8', rimStrength: 0.32 });
  const windowMat = k.hdr('window', PALETTE.windowGlow, HDR.villageWindow);
  const lanternMat = k.hdr('villageLantern', PALETTE.villageWarm, HDR.village * 1.15);

  // Flagstone apron both sides of the gate
  group.add(msh(k.geo('gate_apron', () => new THREE.CylinderGeometry(2.6, 2.85, 0.09, 8)), stone, 0, 0.045, 0.1, 1, 1, 0.8, 0, Math.PI / 8));

  // Twin gatehouse towers
  const towerXs = [-1.45, 1.45];
  for (const tx of towerXs) {
    group.add(msh(gBox(k), stone, tx, 0.28, 0.15, 1.32, 0.46, 1.42));
    group.add(msh(gBox(k), stone, tx, 1.55, 0.15, 1.06, 2.55, 1.12));
    group.add(msh(gBox(k), stoneLight, tx, 2.86, 0.15, 1.2, 0.16, 1.26));
    // merlons
    for (let i = -1; i <= 1; i++) {
      group.add(msh(gBox(k), stoneLight, tx + i * 0.42, 3.04, 0.62, 0.24, 0.22, 0.22));
      group.add(msh(gBox(k), stoneLight, tx + i * 0.42, 3.04, -0.32, 0.24, 0.22, 0.22));
    }
    // steep slate cap roof
    group.add(msh(k.geo('gate_tower_roof', () => new THREE.ConeGeometry(0.88, 1.05, 4)), slate, tx, 3.72, 0.15, 1, 1, 1, 0, Math.PI / 4));
    group.add(msh(gCone6(k), k.cel('goldTrim', { color: PALETTE.goldAntique, rimColor: '#FFE8A8', rimStrength: 0.35 }), tx, 4.38, 0.15, 0.14, 0.34, 0.14));
    // warm tower windows on front & back
    for (const sideZ of [0.72, -0.42]) {
      const zz = sideZ > 0 ? 0.725 : -0.425;
      group.add(msh(gBox(k), woodDark, tx, 1.86, zz, 0.38, 0.56, 0.05));
      const win = msh(gBox(k), windowMat, tx, 1.86, zz + (sideZ > 0 ? 0.02 : -0.02), 0.25, 0.42, 0.04);
      win.castShadow = false;
      group.add(win);
    }
    // stone course trim
    group.add(msh(gBox(k), stoneLight, tx, 1.0, 0.15, 1.1, 0.08, 1.16));
    group.add(msh(gBox(k), stoneLight, tx, 2.4, 0.15, 1.08, 0.08, 1.14));
  }

  // Central archway wall
  group.add(msh(gBox(k), stone, 0, 2.55, 0.2, 1.95, 0.68, 0.86));
  group.add(msh(gBox(k), stoneLight, 0, 2.92, 0.2, 2.05, 0.14, 0.98));
  group.add(msh(gBox(k), stone, -0.88, 1.3, 0.2, 0.42, 2.2, 0.76));
  group.add(msh(gBox(k), stone, 0.88, 1.3, 0.2, 0.42, 2.2, 0.76));
  // arch ring trim
  const archGeo = k.geo('gate_arch', () => new THREE.TorusGeometry(0.8, 0.13, 6, 18, Math.PI));
  group.add(msh(archGeo, stoneLight, 0, 1.72, 0.64, 1, 1.08, 1.1));
  group.add(msh(gBox(k), k.hdr('gateKeystone', PALETTE.villageWarm, 1.4), 0, 2.62, 0.66, 0.22, 0.26, 0.12));
  // dark recess behind doors
  group.add(msh(gBox(k), iron, 0, 1.1, 0.34, 1.58, 2.24, 0.1));

  // Doors (hinged groups so they can tilt inward when nearly destroyed)
  const doors: THREE.Group[] = [];
  const doorMats = { wood, iron };
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.38, 0.06, 0.56);
    const leaf = new THREE.Group();
    leaf.add(msh(gBox(k), doorMats.wood, 0, 1.08, 0, 0.76, 2.12, 0.12));
    // iron bands + studs
    for (const by of [0.42, 1.08, 1.74]) {
      leaf.add(msh(gBox(k), doorMats.iron, 0, by, 0.065, 0.78, 0.1, 0.035));
    }
    leaf.add(msh(gBox(k), doorMats.iron, side * 0.34, 1.08, 0.065, 0.07, 2.12, 0.04));
    // warm ring handle
    const handle = msh(k.geo('gate_handle', () => new THREE.TorusGeometry(0.085, 0.025, 5, 12)), k.hdr('goldHandle', PALETTE.gold, 1.5), -side * 0.22, 0.98, 0.09);
    handle.castShadow = false;
    leaf.add(handle);
    pivot.add(leaf);
    group.add(pivot);
    doors.push(pivot);
  }

  // Crack overlays (glow dimly <60% HP, strongly <25%)
  const crackMat = k.hdr('gateCrack', PALETTE.crimson, 2.3);
  const cracks: THREE.Mesh[] = [];
  const crackDefs: [number, number, number, number, number][] = [
    [-0.42, 1.4, 0.08, 0.07, 0.62],
    [0.34, 1.7, 0.08, 0.07, 0.5],
    [0.5, 0.8, 0.08, 0.07, 0.48],
    [-0.62, 2.35, 0.78, 0.07, 0.42],
    [0.58, 2.22, 0.78, 0.07, 0.38],
  ];
  for (const [cxp, cyp, czp, w, h] of crackDefs) {
    const c = fx(new THREE.Mesh(gBox(k), crackMat), 0);
    c.position.set(cxp, cyp, czp);
    c.scale.set(w, h, 0.04);
    c.rotation.z = (cxp * 1.7) % 1.1 - 0.5;
    c.visible = false;
    c.castShadow = false;
    group.add(c);
    cracks.push(c);
  }

  // Hanging wrought-iron lanterns with real warm PointLights
  const lanterns: THREE.Mesh[] = [];
  const lanternLights: THREE.PointLight[] = [];
  for (const side of [-1, 1]) {
    group.add(msh(gBox(k), iron, side * 1.45, 2.38, 0.82, 0.07, 0.07, 0.72));
    group.add(msh(gBox(k), iron, side * 1.45, 2.26, 1.12, 0.035, 0.24, 0.035));
    group.add(msh(gCone6(k), iron, side * 1.45, 2.16, 1.12, 0.34, 0.16, 0.34));
    const lantern = msh(gOcta(k), lanternMat, side * 1.45, 1.97, 1.12, 0.3, 0.42, 0.3);
    lantern.castShadow = false;
    group.add(lantern);
    lanterns.push(lantern);
    group.add(msh(gBox(k), iron, side * 1.45, 1.74, 1.12, 0.16, 0.05, 0.16));
    const light = new THREE.PointLight('#FF9E3D', 16, 10, 1.8);
    light.position.set(side * 1.45, 2.0, 1.45);
    group.add(light);
    lanternLights.push(light);
  }

  // Warm glow spill both in front (road side) and behind (village side)
  addGroundGlow(k, group, 0, 1.9, 5.4, 'gateGlowAmber', PALETTE.villageWarm, 0.85, 0.075);
  addGroundGlow(k, group, 0, -1.6, 4.4, 'gateGlowAmber', PALETTE.villageWarm, 0.65, 0.075);

  // Cozy banners on outer flagpoles
  const goldTrim = k.cel('goldTrim', { color: PALETTE.goldAntique, rimColor: '#FFE8A8', rimStrength: 0.35 });
  addPole(k, group, -2.08, -0.15, 4.25, woodDark, 0.055);
  addBanner(k, group, 'gateBannerL', -2.08, 4.18, -0.13, 0.25, 0.72, 1.12, '#C4283C', '#F2C24E', 11);
  addPole(k, group, 2.08, -0.15, 4.25, woodDark, 0.055);
  addBanner(k, group, 'gateBannerR', 2.08, 4.18, -0.13, -0.25, 0.72, 1.12, '#C4283C', '#F2C24E', 12);
  // small shield crest above arch
  group.add(msh(gCyl6(k), goldTrim, 0, 3.18, 0.68, 0.38, 0.08, 0.46, Math.PI / 2));
  const gemCrest = msh(gOcta(k), k.hdr('crestRuby', PALETTE.crimson, 2.2), 0, 3.18, 0.75, 0.16, 0.22, 0.08);
  gemCrest.castShadow = false;
  group.add(gemCrest);
  // back side lanterns (visible when gate faces away from camera)
  for (const side of [-1, 1]) {
    const backLantern = msh(gOcta(k), lanternMat, side * 1.45, 2.05, -0.72, 0.26, 0.36, 0.26);
    backLantern.castShadow = false;
    group.add(backLantern);
    const glowBack = msh(gOcta(k), k.hdr('villageLantern', PALETTE.villageWarm, HDR.village * 1.15), side * 0.92, 1.9, -0.46, 0.2, 0.34, 0.06);
    glowBack.castShadow = false;
    group.add(glowBack);
  }

  // Rubble debris spilling from the gatehouses as the gate takes damage
  const rubble: THREE.Mesh[] = [];
  const rubbleDefs: [number, number, number, number, number, number][] = [
    [-1.95, 0.16, 0.95, 0.34, 0.26, 0.3],
    [-1.72, 0.12, 1.12, 0.22, 0.18, 0.24],
    [1.98, 0.17, 0.9, 0.36, 0.28, 0.32],
    [1.7, 0.12, 1.14, 0.24, 0.2, 0.2],
    [-0.55, 0.1, 0.98, 0.26, 0.16, 0.22],
    [0.65, 0.11, 1.04, 0.3, 0.2, 0.24],
  ];
  rubbleDefs.forEach(([rx, ry2, rz, rw, rh, rd], i) => {
    const r = msh(gBox(k), i % 2 === 0 ? stone : stoneLight, rx, ry2, rz, rw, rh, rd, 0.2 * i, i * 0.9, 0.3 * ((i % 3) - 1));
    r.visible = false;
    group.add(r);
    rubble.push(r);
  });

  let hitPulse = 0; // runtime impact pulse
  const view: GateView = {
    group,
    impact(): void {
      hitPulse = 1;
    },
    tick(time: number, dt: number, hpFrac: number): void {
      if (hitPulse > 0) hitPulse = Math.max(0, hitPulse - dt * 5.5);
      const critical = hpFrac < 0.25;
      const damaged = hpFrac < 0.6;
      for (let i = 0; i < lanterns.length; i++) {
        const l = lanterns[i];
        let flicker = 0.9 + 0.1 * Math.sin(time * 5.2 + i * 1.9);
        if (damaged && (i === 0 || critical)) {
          // Damaged gate: one lantern flickers (both at critical HP).
          const n = Math.sin(time * 27 + i * 7.1) * Math.sin(time * 11.3 + i * 2.4);
          flicker *= n > 0.15 ? 0.25 : 0.1;
        }
        l.scale.set(0.3 * (0.75 + 0.35 * flicker), 0.42 * (0.75 + 0.35 * flicker), 0.3 * (0.75 + 0.35 * flicker));
        lanternLights[i].intensity = 16 * flicker;
      }
      const jitter = hitPulse * hitPulse;
      doors[0].rotation.y = -(critical ? 0.2 : 0) + Math.sin(time * 58) * 0.02 * jitter;
      doors[1].rotation.y = (critical ? 0.2 : 0) - Math.sin(time * 58 + 1.1) * 0.02 * jitter;
      doors[0].position.z = 0.56 + (critical ? -0.07 : 0) + jitter * 0.05;
      doors[1].position.z = 0.56 + (critical ? -0.07 : 0) + jitter * 0.05;
      for (let i = 0; i < cracks.length; i++) {
        cracks[i].visible = critical || (damaged && i < 3);
      }
      for (let i = 0; i < rubble.length; i++) {
        rubble[i].visible = critical || (damaged && i < 3);
      }
      group.rotation.z = jitter * Math.sin(time * 70) * 0.006;
    },
  };
  return view;
}

/* ================================================================== */
/* Decorative Cozy Cottages                                            */
/* ================================================================== */

export interface CottageView {
  group: THREE.Group;
  smokeLocal: THREE.Vector3;
}

export function buildCottage(k: MeshKit, variant: number): CottageView {
  variant = ((Math.trunc(variant) % 5) + 5) % 5;
  const group = new THREE.Group();
  const stone = k.cel('cottageStone', { color: '#3C4158', rimColor: '#B8C8FF', rimStrength: 0.2, pattern: 'stone', patternScale: 1.2 });
  const plaster = k.cel('cottagePlaster', { color: '#6D6474', rimColor: '#FFD9A8', rimStrength: 0.22 });
  const timber = k.cel('cottageTimber', { color: '#4E3528', rimColor: '#FFC890', rimStrength: 0.2, pattern: 'wood', patternScale: 1.4 });
  const slate = k.cel('roofSlate', { color: PALETTE.slateRoof, rimColor: '#B8C8FF', rimStrength: 0.28, pattern: 'stone', patternScale: 1.2 });
  const wood = k.cel('gateWood', { color: '#6E4426', rimColor: '#FFC27A', rimStrength: 0.25, pattern: 'wood', patternScale: 1.3 });
  const windowMat = k.hdr('window', PALETTE.windowGlow, HDR.villageWindow);
  const lanternMat = k.hdr('villageLantern', PALETTE.villageWarm, HDR.village * 1.15);
  let smoke = new THREE.Vector3(0, 3, 0);

  const addWindow = (x: number, y: number, z: number, w = 0.4, h = 0.44, vertical = false): void => {
    if (vertical) {
      group.add(msh(gBox(k), timber, x, y, z, 0.05, h + 0.13, w + 0.13));
      const p = msh(gBox(k), windowMat, x + Math.sign(x) * 0.02, y, z, 0.04, h, w);
      p.castShadow = false;
      group.add(p);
    } else {
      group.add(msh(gBox(k), timber, x, y, z, w + 0.13, h + 0.13, 0.05));
      const p = msh(gBox(k), windowMat, x, y, z + Math.sign(z) * 0.02, w, h, 0.04);
      p.castShadow = false;
      group.add(p);
      // mullions
      group.add(msh(gBox(k), timber, x, y, z + Math.sign(z) * 0.045, 0.045, h, 0.03));
    }
  };

  if (variant === 2) {
    // Round tower cottage
    group.add(msh(k.geo('cottage_roundBase', () => new THREE.CylinderGeometry(0.96, 1.04, 0.95, 12)), stone, 0, 0.475, 0));
    group.add(msh(k.geo('cottage_roundMid', () => new THREE.CylinderGeometry(0.94, 0.97, 0.95, 12)), plaster, 0, 1.42, 0));
    group.add(msh(gCyl12(k), timber, 0, 0.96, 0, 2.04, 0.12, 2.04));
    group.add(msh(k.geo('cottage_roundRoof', () => new THREE.ConeGeometry(1.28, 1.5, 12)), slate, 0, 2.64, 0));
    group.add(msh(gCone6(k), k.cel('goldTrim', { color: PALETTE.goldAntique, rimColor: '#FFE8A8', rimStrength: 0.35 }), 0, 3.48, 0, 0.16, 0.4, 0.16));
    // door + step
    group.add(msh(gBox(k), wood, 0, 0.48, 0.95, 0.52, 0.86, 0.14));
    group.add(msh(gBox(k), stone, 0, 0.05, 1.06, 0.7, 0.1, 0.36));
    // windows around the visible arc
    for (const a of [-0.75, 0, 0.75]) {
      addWindow(Math.sin(a) * 0.96, 1.5, Math.cos(a) * 0.96, 0.36, 0.42);
    }
    // tiny lantern beside door
    const lantern = msh(gOcta(k), lanternMat, 0.58, 1.2, 0.82, 0.17, 0.24, 0.17);
    lantern.castShadow = false;
    group.add(lantern);
    group.add(msh(gBox(k), timber, 0.6, 1.56, 0.82, 0.05, 0.46, 0.05));
    // chimney
    group.add(msh(gBox(k), stone, -0.56, 2.7, -0.26, 0.34, 1.3, 0.34));
    group.add(msh(gBox(k), stone, -0.56, 3.36, -0.26, 0.44, 0.12, 0.44));
    smoke = new THREE.Vector3(-0.56, 3.55, -0.26);
  } else if (variant === 1) {
    // Tall two-storey gabled house
    group.add(msh(gBox(k), stone, 0, 0.42, 0, 2.15, 0.84, 1.95));
    group.add(msh(gBox(k), plaster, 0, 1.38, 0, 2.0, 1.16, 1.82));
    // timber frame
    for (const x of [-0.98, -0.33, 0.33, 0.98]) {
      group.add(msh(gBox(k), timber, x, 1.38, 0.925, 0.11, 1.16, 0.06));
    }
    group.add(msh(gBox(k), timber, 0, 1.38, 0.925, 2.0, 0.11, 0.06));
    group.add(msh(gBox(k), timber, 0, 1.9, 0.925, 2.0, 0.1, 0.06));
    // diagonal braces
    group.add(msh(gBox(k), timber, -0.68, 1.38, 0.93, 0.09, 1.15, 0.055, 0, 0, -0.52));
    group.add(msh(gBox(k), timber, 0.68, 1.38, 0.93, 0.09, 1.15, 0.055, 0, 0, 0.52));
    // steep roof
    const roofGeo = k.geo('cottage1_roof', () => createPrismGeometry(2.55, 1.45, 2.35));
    group.add(msh(roofGeo, slate, 0, 1.96, 0));
    group.add(msh(gBox(k), timber, 0, 3.42, 0, 0.12, 0.1, 2.42));
    // chimney
    group.add(msh(gBox(k), stone, 0.66, 2.72, -0.52, 0.36, 1.7, 0.36));
    group.add(msh(gBox(k), stone, 0.66, 3.6, -0.52, 0.48, 0.14, 0.48));
    // door + windows
    group.add(msh(gBox(k), timber, -0.5, 0.55, 0.985, 0.62, 0.98, 0.06));
    group.add(msh(gBox(k), wood, -0.5, 0.52, 1.0, 0.5, 0.86, 0.06));
    addWindow(0.5, 1.32, 0.92, 0.42, 0.46);
    addWindow(-0.5, 1.55, 0.92, 0.38, 0.42);
    addWindow(0.5, 0.56, 0.98, 0.44, 0.46);
    addWindow(1.005, 0.6, 0.1, 0.4, 0.42, true);
    addWindow(-1.005, 0.62, -0.1, 0.4, 0.42, true);
    const lantern = msh(gOcta(k), lanternMat, -0.9, 1.34, 0.86, 0.16, 0.23, 0.16);
    lantern.castShadow = false;
    group.add(lantern);
    smoke = new THREE.Vector3(0.66, 3.78, -0.52);
  } else if (variant === 3) {
    // Variant 3 — Village chapel with a squat belfry spur, rose window & bell
    const goldTrim = k.cel('goldTrim', { color: PALETTE.goldAntique, rimColor: '#FFE8A8', rimStrength: 0.35 });
    const bronze = k.cel('bellBronze', { color: '#8A6428', rimColor: '#FFE08A', rimStrength: 0.48 });
    const roseMat = k.hdr('chapelRose', '#FFD890', 2.05);
    // nave body, stone plinth, buttresses, steep slate roof
    group.add(msh(gBox(k), stone, 0, 0.12, 0, 2.52, 0.24, 1.98));
    group.add(msh(gBox(k), stone, 0, 0.58, 0, 2.3, 0.94, 1.76));
    group.add(msh(gBox(k), plaster, 0, 1.2, 0, 2.26, 0.3, 1.72));
    group.add(msh(gBox(k), timber, 0, 1.06, 0, 2.36, 0.09, 1.82));
    for (const sx of [-1, 1]) {
      for (const sz of [-0.56, 0.56]) {
        group.add(msh(gBox(k), stone, sx * 1.18, 0.56, sz, 0.18, 0.98, 0.26));
        group.add(msh(gBox(k), stone, sx * 1.16, 1.02, sz, 0.14, 0.24, 0.22));
        group.add(msh(gCone6(k), stone, sx * 1.18, 1.16, sz, 0.18, 0.24, 0.2));
      }
    }
    group.add(msh(k.geo('cottage3_roof', () => createPrismGeometry(2.62, 1.34, 2.06)), slate, 0, 1.33, 0));
    group.add(msh(gBox(k), timber, 0, 2.68, 0, 0.11, 0.1, 2.14));
    group.add(msh(gBox(k), goldTrim, 0, 2.75, 1.02, 0.14, 0.1, 0.14));
    // rose window in the front gable + lancet windows along the nave
    const roseBack = msh(gCyl12(k), stone, 0, 1.72, 1.0, 0.62, 0.1, 0.62, Math.PI / 2);
    group.add(roseBack);
    const rose = msh(gCyl12(k), roseMat, 0, 1.72, 1.045, 0.46, 0.06, 0.46, Math.PI / 2);
    rose.castShadow = false;
    group.add(rose);
    group.add(msh(k.geo('chapel_roseRim', () => new THREE.TorusGeometry(0.33, 0.045, 5, 16)), goldTrim, 0, 1.72, 1.06));
    group.add(msh(gBox(k), timber, 0, 1.72, 1.075, 0.05, 0.6, 0.03));
    group.add(msh(gBox(k), timber, 0, 1.72, 1.075, 0.6, 0.05, 0.03));
    for (const sx of [-1, 1]) {
      addWindow(sx * 0.66, 0.62, 0.875, 0.3, 0.56);
      group.add(msh(gCone4(k), stone, sx * 0.66, 1.03, 0.89, 0.42, 0.22, 0.12));
      addWindow(sx * 1.155, 0.62, -0.36, 0.3, 0.56, true);
      addWindow(sx * 1.155, 0.62, 0.36, 0.3, 0.56, true);
    }
    // arched timber door & stone step
    group.add(msh(gBox(k), timber, 0, 0.48, 0.885, 0.64, 0.94, 0.06));
    group.add(msh(gBox(k), wood, 0, 0.45, 0.905, 0.52, 0.84, 0.06));
    group.add(msh(propRingV(k, 0.3, 0.075, 5, 12, Math.PI), stone, 0, 0.93, 0.89));
    group.add(msh(gBox(k), stone, 0, 0.06, 1.08, 0.8, 0.12, 0.36));
    const lantern = msh(gOcta(k), lanternMat, -0.62, 1.14, 0.9, 0.16, 0.23, 0.16);
    lantern.castShadow = false;
    group.add(lantern);
    group.add(msh(gBox(k), timber, -0.64, 1.4, 0.9, 0.045, 0.42, 0.045));
    // belfry spur at the back-left corner with swinging bronze bell
    const bx = -0.84, bz = -0.56;
    group.add(msh(gBox(k), stone, bx, 1.66, bz, 0.66, 2.5, 0.66));
    group.add(msh(gBox(k), timber, bx, 2.93, bz, 0.76, 0.1, 0.76));
    for (const ox of [-0.28, 0.28]) for (const oz of [-0.28, 0.28]) group.add(msh(gCyl6(k), timber, bx + ox, 3.32, bz + oz, 0.12, 0.72, 0.12));
    group.add(msh(gBox(k), stone, bx, 3.7, bz, 0.74, 0.1, 0.74));
    for (const o of [-0.27, 0.27]) {
      const pane = msh(gBox(k), windowMat, bx, 3.3, bz + o, 0.34, 0.46, 0.05);
      pane.castShadow = false;
      group.add(pane);
    }
    for (const o of [-0.27, 0.27]) {
      const pane = msh(gBox(k), windowMat, bx + o, 3.3, bz, 0.05, 0.46, 0.34);
      pane.castShadow = false;
      group.add(pane);
    }
    const bellPivot = new THREE.Group();
    bellPivot.position.set(bx, 3.62, bz);
    bellPivot.add(msh(k.geo('belfry_bell', () => new THREE.CylinderGeometry(0.12, 0.27, 0.42, 10)), bronze, 0, -0.3, 0));
    bellPivot.add(msh(gSphereLow(k), goldTrim, 0, -0.53, 0, 0.13, 0.13, 0.13));
    group.add(bellPivot);
    group.userData.bell = bellPivot;
    group.add(msh(k.geo('chapel_spire', () => new THREE.ConeGeometry(0.62, 1.5, 4)), slate, bx, 4.5, bz, 1, 1, 1, 0, Math.PI / 4));
    group.add(msh(gOcta(k), goldTrim, bx, 5.34, bz, 0.13, 0.24, 0.13));
    group.add(msh(gBox(k), goldTrim, bx, 5.42, bz, 0.05, 0.3, 0.05));
    group.add(msh(gBox(k), goldTrim, bx, 5.46, bz, 0.2, 0.05, 0.05));
    // small chancel chimney at the back
    group.add(msh(gBox(k), stone, 0.74, 1.82, -0.56, 0.3, 1.16, 0.3));
    group.add(msh(gBox(k), stone, 0.74, 2.44, -0.56, 0.42, 0.12, 0.42));
    smoke = new THREE.Vector3(0.74, 2.62, -0.56);
  } else if (variant === 4) {
    // Variant 4 — Cozy windmill with turning lattice sails
    const goldTrim = k.cel('goldTrim', { color: PALETTE.goldAntique, rimColor: '#FFE8A8', rimStrength: 0.35 });
    const canvas = k.cel('cottageCanvas', { color: '#C8BCA6', rimColor: '#FFF0D0', rimStrength: 0.24, pattern: 'wood', patternScale: 1.6 });
    // round stone tower, plastered upper storey, timber gallery & conical slate cap
    group.add(msh(k.geo('windmill_base', () => new THREE.CylinderGeometry(0.84, 1.02, 1.56, 12)), stone, 0, 0.78, 0));
    group.add(msh(gCyl12(k), stone, 0, 0.14, 0, 2.1, 0.2, 2.1));
    group.add(msh(k.geo('windmill_mid', () => new THREE.CylinderGeometry(0.72, 0.84, 1.24, 12)), plaster, 0, 2.16, 0));
    group.add(msh(gCyl12(k), timber, 0, 1.5, 0, 2.08, 0.12, 2.08));
    group.add(msh(gCyl12(k), timber, 0, 2.82, 0, 1.56, 0.11, 1.56));
    group.add(msh(k.geo('windmill_cap', () => new THREE.ConeGeometry(1.04, 1.18, 12)), slate, 0, 3.42, 0));
    group.add(msh(gCyl8(k), goldTrim, 0, 2.96, 0, 1.98, 0.08, 1.98));
    group.add(msh(gOcta(k), goldTrim, 0, 4.08, 0, 0.15, 0.28, 0.15));
    // door with stone surround & step
    group.add(msh(gBox(k), stone, 0, 0.5, 0.88, 0.66, 0.96, 0.14));
    group.add(msh(gBox(k), wood, 0, 0.48, 0.94, 0.5, 0.84, 0.1));
    group.add(msh(gBox(k), stone, 0, 0.06, 1.08, 0.76, 0.12, 0.36));
    // gallery struts around the timber ring
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.4;
      group.add(msh(gBox(k), timber, Math.cos(a) * 0.9, 1.36, Math.sin(a) * 0.9, 0.09, 0.09, 0.42, 0.35 * Math.cos(a), -a + Math.PI / 2, -0.35 * Math.sin(a)));
    }
    // warm windows around the visible arc
    for (const a of [-0.62, 0, 0.62]) addWindow(Math.sin(a) * 0.75, 2.2, Math.cos(a) * 0.75, 0.34, 0.42);
    addWindow(0.92, 0.86, 0.1, 0.36, 0.4, true);
    addWindow(-0.92, 0.86, -0.1, 0.36, 0.4, true);
    const lantern = msh(gOcta(k), lanternMat, 0.64, 1.24, 0.68, 0.17, 0.24, 0.17);
    lantern.castShadow = false;
    group.add(lantern);
    group.add(msh(gBox(k), timber, 0.66, 1.52, 0.68, 0.05, 0.4, 0.05));
    // rear chimney & smoke
    group.add(msh(gBox(k), stone, -0.5, 3.06, -0.3, 0.28, 1.02, 0.28));
    group.add(msh(gBox(k), stone, -0.5, 3.6, -0.3, 0.4, 0.12, 0.4));
    smoke = new THREE.Vector3(-0.5, 3.78, -0.3);
    // windmill hub + four lattice sails with patched canvas (animated by mapRenderer via userData.spin)
    group.add(msh(gCyl8(k), timber, 0, 2.98, 0.82, 0.3, 0.42, 0.3, Math.PI / 2));
    const sails = new THREE.Group();
    sails.position.set(0, 2.98, 0.98);
    sails.rotation.z = 0.38;
    sails.add(msh(gCyl8(k), wood, 0, 0, 0, 0.26, 0.24, 0.26, Math.PI / 2));
    sails.add(msh(gOcta(k), goldTrim, 0, 0, 0.16, 0.16, 0.16, 0.1));
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Group();
      arm.rotation.z = (i * Math.PI) / 2;
      arm.add(msh(gBox(k), timber, 0, 0.9, 0, 0.095, 1.82, 0.08));
      for (const s of [-1, 1]) arm.add(msh(gBox(k), timber, s * 0.24, 1.08, 0.035, 0.055, 1.38, 0.05));
      for (let j = 0; j < 5; j++) arm.add(msh(gBox(k), timber, 0, 0.46 + j * 0.31, 0.04, 0.52, 0.045, 0.04));
      // canvas sail (one sail has a torn, shorter cloth)
      const ch = i === 2 ? 0.94 : 1.3;
      const cy = i === 2 ? 1.42 : 1.14;
      const sailCloth = msh(gBox(k), canvas, 0, cy, -0.02, 0.44, ch, 0.03);
      sailCloth.castShadow = true;
      arm.add(sailCloth);
      if (i === 2) arm.add(msh(gCone4(k), canvas, 0.08, 0.82, -0.02, 0.26, 0.3, 0.03, Math.PI, 0, 0.2));
      arm.add(msh(gOcta(k), goldTrim, 0, 1.82, 0.0, 0.1, 0.16, 0.08));
      sails.add(arm);
    }
    group.add(sails);
    group.userData.spin = { obj: sails, speed: 0.5 };
  } else {
    // Classic cozy stone-and-timber cottage
    group.add(msh(gBox(k), stone, 0, 0.4, 0, 2.4, 0.8, 1.9));
    group.add(msh(gBox(k), plaster, 0, 1.07, 0, 2.25, 0.56, 1.8));
    // timber frame
    for (const x of [-1.1, -0.38, 0.38, 1.1]) {
      group.add(msh(gBox(k), timber, x, 1.07, 0.915, 0.11, 0.58, 0.06));
    }
    group.add(msh(gBox(k), timber, 0, 1.07, 0.915, 2.25, 0.1, 0.06));
    // roof
    const roofGeo = k.geo('cottage0_roof', () => createPrismGeometry(2.78, 1.05, 2.32));
    group.add(msh(roofGeo, slate, 0, 1.34, 0));
    group.add(msh(gBox(k), timber, 0, 2.4, 0, 0.11, 0.09, 2.4));
    // chimney
    group.add(msh(gBox(k), stone, 0.74, 2.06, -0.46, 0.34, 1.5, 0.34));
    group.add(msh(gBox(k), stone, 0.74, 2.84, -0.46, 0.46, 0.13, 0.46));
    // door + windows
    group.add(msh(gBox(k), timber, -0.58, 0.52, 0.955, 0.64, 0.96, 0.06));
    group.add(msh(gBox(k), wood, -0.58, 0.49, 0.975, 0.52, 0.84, 0.06));
    group.add(msh(gBox(k), stone, -0.58, 0.06, 1.1, 0.72, 0.12, 0.34));
    addWindow(0.5, 0.6, 0.955, 0.46, 0.46);
    addWindow(0.1, 1.1, 0.905, 0.4, 0.36);
    addWindow(-0.62, 1.12, 0.905, 0.38, 0.34);
    addWindow(1.13, 0.62, 0.05, 0.42, 0.42, true);
    addWindow(-1.13, 0.62, -0.05, 0.42, 0.42, true);
    // little lantern by the door
    const lantern = msh(gOcta(k), lanternMat, -0.98, 1.28, 0.86, 0.16, 0.23, 0.16);
    lantern.castShadow = false;
    group.add(lantern);
    group.add(msh(gBox(k), timber, -1.0, 1.52, 0.86, 0.045, 0.42, 0.045));
    smoke = new THREE.Vector3(0.74, 3.02, -0.46);
  }

  // Soft warm spill in front of the cottage
  addGroundGlow(k, group, 0, 0.95, 2.2 + (variant === 1 ? 1.1 : 0.4), 'gateGlowAmber', PALETTE.villageWarm, 0.42, 0.035);
  return { group, smokeLocal: smoke };
}

/* ================================================================== */
/* Civic Foundations & Buildings                                       */
/* ================================================================== */

export interface CivicView {
  group: THREE.Group;
  tick(time: number, dt: number): void;
}

export function buildCivicFoundation(k: MeshKit, type: BuildingType): THREE.Group {
  const group = new THREE.Group();
  const stone = k.cel('civicBase', { color: '#3B4057', rimColor: '#B8C8FF', rimStrength: 0.22, pattern: 'stone', patternScale: 1.1 });
  const stoneLight = k.cel('civicBaseLight', { color: '#565D7C', rimColor: '#FFE0A8', rimStrength: 0.25 });
  const wood = k.cel('gateWood', { color: '#6E4426', rimColor: '#FFC27A', rimStrength: 0.25, pattern: 'wood', patternScale: 1.3 });
  const accents: Record<BuildingType, string> = { winery: PALETTE.crimson, apothecary: PALETTE.emerald, belfry: PALETTE.gold };
  const accent = accents[type];
  group.add(msh(k.geo('civic_pad', () => new THREE.CylinderGeometry(1.52, 1.66, 0.16, 8)), stone, 0, 0.08, 0, 1, 1, 1, 0, Math.PI / 8));
  group.add(msh(gCyl8(k), stoneLight, 0, 0.18, 0, 2.55, 0.08, 2.55, 0, Math.PI / 8));
  // rune ring in the building's accent color
  const ring = fx(
    new THREE.Mesh(
      k.geo('civic_accentRing', () => new THREE.TorusGeometry(1.08, 0.032, 5, 30).rotateX(Math.PI / 2)),
      k.hdr(`civicAccent_${type}`, accent, 1.7),
    ),
    0,
  );
  ring.position.y = 0.235;
  ring.castShadow = false;
  group.add(ring);
  // 4 corner lantern posts
  const lantern = k.hdr('villageLantern', PALETTE.villageWarm, HDR.village * 1.15);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const px = Math.cos(a) * 1.42;
    const pz = Math.sin(a) * 1.42;
    group.add(msh(gCyl6(k), wood, px, 0.56, pz, 0.11, 0.78, 0.11));
    group.add(msh(gBox(k), wood, px, 0.98, pz, 0.18, 0.06, 0.18));
    const lamp = msh(gOcta(k), lantern, px, 1.14, pz, 0.2, 0.28, 0.2);
    lamp.castShadow = false;
    group.add(lamp);
    group.add(msh(gCone4(k), k.cel('woodDark', { color: PALETTE.woodDark, rimStrength: 0.15 }), px, 1.34, pz, 0.26, 0.18, 0.26, 0, Math.PI / 4));
  }
  // signpost with accent banner
  addPole(k, group, 0.0, -1.1, 2.25, wood, 0.05);
  addBanner(k, group, `foundationBanner_${type}`, 0.02, 2.18, -1.07, 0.1, 0.62, 0.92, accent, '#F2E4C4', 21 + type.length);
  addGroundGlow(k, group, 0, 0.35, 2.5, 'gateGlowAmber', PALETTE.villageWarm, 0.42, 0.24);
  return group;
}

export function buildCivicBuilding(k: MeshKit, type: BuildingType, level: 1 | 2): CivicView {
  const tickFns: ((time: number, dt: number) => void)[] = [];
  const group = new THREE.Group();
  const stone = k.cel('civicStone', { color: '#3C4158', rimColor: '#B8C8FF', rimStrength: 0.22, pattern: 'stone', patternScale: 1.25 });
  const stoneLight = k.cel('civicStoneLight', { color: '#59607E', rimColor: '#FFE0A8', rimStrength: 0.25 });
  const plaster = k.cel('cottagePlaster', { color: '#6D6474', rimColor: '#FFD9A8', rimStrength: 0.22 });
  const timber = k.cel('cottageTimber', { color: '#4E3528', rimColor: '#FFC890', rimStrength: 0.2, pattern: 'wood', patternScale: 1.4 });
  const roofWood = k.cel('wineryRoof', { color: '#4A2E2C', rimColor: '#FFB347', rimStrength: 0.24, pattern: 'wood', patternScale: 1.5 });
  const slate = k.cel('roofSlate', { color: PALETTE.slateRoof, rimColor: '#B8C8FF', rimStrength: 0.28, pattern: 'stone', patternScale: 1.2 });
  const wood = k.cel('gateWood', { color: '#6E4426', rimColor: '#FFC27A', rimStrength: 0.25, pattern: 'wood', patternScale: 1.3 });
  const woodDark = k.cel('woodDark', { color: PALETTE.woodDark, rimStrength: 0.15 });
  const iron = k.cel('iron', { color: '#20212C', rimColor: '#A8B4D8', rimStrength: 0.32 });
  const goldTrim = k.cel('goldTrim', { color: PALETTE.goldAntique, rimColor: '#FFE8A8', rimStrength: 0.35 });
  const windowMat = k.hdr('window', PALETTE.windowGlow, HDR.villageWindow);
  const lanternMat = k.hdr('villageLantern', PALETTE.villageWarm, HDR.village * 1.15);
  const crimson = k.hdr('hdrRubyVat', PALETTE.crimson, 2.7);
  const crimsonCore = k.hdr('hdrRubyCore', '#FF7A8C', 3.1);
  const emerald = k.hdr('hdrGreenhouse', PALETTE.emerald, 2.0);
  const emeraldDeep = k.hdr('hdrGreenhouseDeep', '#2FCB88', 1.5);
  const vine = k.cel('vineLeaf', { color: '#2F5A42', rimColor: '#9BE8B0', rimStrength: 0.25 });
  const vineDark = k.cel('vineLeafDark', { color: '#223F32', rimColor: '#7FCFA0', rimStrength: 0.18 });
  const grape = k.hdr('grape', '#C0205A', 1.75);
  const bronze = k.cel('bellBronze', { color: '#8A6428', rimColor: '#FFE08A', rimStrength: 0.48 });

  // Common plinth
  group.add(msh(k.geo('civic_buildPad', () => new THREE.CylinderGeometry(1.46, 1.58, 0.16, 8)), stone, 0, 0.08, 0, 1, 1, 1, 0, Math.PI / 8));
  group.add(msh(gCyl8(k), stoneLight, 0, 0.18, 0, 2.62, 0.08, 2.62, 0, Math.PI / 8));

  if (type === 'winery') {
    // Cellar house
    group.add(msh(gBox(k), stone, -0.32, 0.5, -0.2, 1.6, 0.68, 1.25));
    group.add(msh(gBox(k), timber, -0.32, 0.93, -0.2, 1.5, 0.26, 1.16));
    const roofGeo = k.geo('winery_roof', () => createPrismGeometry(1.95, 0.88, 1.55));
    group.add(msh(roofGeo, roofWood, -0.32, 1.05, -0.2));
    group.add(msh(gBox(k), woodDark, -0.32, 1.94, -0.2, 0.1, 0.09, 1.6));
    // door + window
    group.add(msh(gBox(k), wood, -0.62, 0.58, 0.44, 0.42, 0.64, 0.08));
    group.add(msh(gBox(k), timber, -0.62, 0.58, 0.42, 0.52, 0.74, 0.05));
    const win = msh(gBox(k), windowMat, -0.08, 0.86, 0.41, 0.34, 0.34, 0.05);
    win.castShadow = false;
    group.add(win);
    group.add(msh(gBox(k), timber, -0.08, 0.86, 0.39, 0.44, 0.44, 0.045));
    // vine drapes on roof & wall
    const leaves: [number, number, number, number][] = [
      [-0.95, 1.3, 0.38, 0.34],
      [-0.62, 1.62, 0.34, 0.3],
      [-0.3, 1.86, 0.26, 0.28],
      [0.1, 1.5, 0.28, 0.3],
      [-1.0, 0.9, 0.44, 0.3],
      [0.36, 1.2, 0.26, 0.28],
    ];
    leaves.forEach(([lx, ly, lz, ls], i) => {
      group.add(msh(gSphereLow(k), i % 2 === 0 ? vine : vineDark, lx, ly, lz, ls * 1.5, ls, ls * 1.2));
    });
    // hanging grapes
    const grapes: [number, number, number][] = [
      [-0.82, 1.22, 0.54], [-0.52, 1.46, 0.48], [-0.24, 1.66, 0.42], [-0.94, 0.78, 0.58], [0.08, 1.26, 0.42],
    ];
    for (const [gx, gy, gz] of grapes) {
      const gr = msh(gOcta(k), grape, gx, gy, gz, 0.13, 0.18, 0.13);
      gr.castShadow = false;
      group.add(gr);
    }
    // barrels (lying) + one upright
    for (const [bx, bz] of [[0.82, 0.18], [0.8, 0.62], [1.04, -0.1]] as [number, number][]) {
      const body = msh(k.geo('wine_barrel', () => new THREE.CylinderGeometry(0.21, 0.21, 0.46, 9)), wood, bx, 0.42, bz, 1, 1, 1, Math.PI / 2);
      const band1 = msh(k.geo('wine_barrelBand', () => new THREE.TorusGeometry(0.215, 0.024, 5, 12)), iron, bx, 0.42, bz + 0.14);
      const band2 = msh(k.geo('wine_barrelBand', () => new THREE.TorusGeometry(0.215, 0.024, 5, 12)), iron, bx, 0.42, bz - 0.14);
      group.add(body, band1, band2);
    }
    // upright barrel near the press
    group.add(msh(gCyl8(k), wood, 0.38, 0.46, 0.82, 0.36, 0.52, 0.36));
    group.add(msh(k.geo('wine_barrelBand', () => new THREE.TorusGeometry(0.215, 0.024, 5, 12)), iron, 0.38, 0.58, 0.82, 0.92, 0.92, 0.92, Math.PI / 2));
    // glowing ruby press vat
    group.add(msh(k.geo('wine_vat', () => new THREE.CylinderGeometry(0.36, 0.4, 0.58, 10)), wood, -0.86, 0.48, 0.72));
    for (const by of [0.3, 0.64]) {
      group.add(msh(k.geo('wine_vatBand', () => new THREE.TorusGeometry(0.39, 0.035, 5, 14)), iron, -0.86, by, 0.72, 1, 1, 1, Math.PI / 2));
    }
    const vatTop = msh(gCyl12(k), crimson, -0.86, 0.78, 0.72, 0.66, 0.055, 0.66);
    vatTop.castShadow = false;
    group.add(vatTop);
    const vatCore = msh(gOcta(k), crimsonCore, -0.86, 0.84, 0.72, 0.24, 0.17, 0.24);
    vatCore.castShadow = false;
    group.add(vatCore);
    group.add(msh(gBox(k), woodDark, -0.54, 0.57, 0.86, 0.4, 0.09, 0.12, 0, 0.5, -0.28));
    tickFns.push((t) => {
      vatCore.rotation.y = t * 1.4;
      const s = 1 + Math.sin(t * 3.4) * 0.08;
      vatCore.scale.set(0.24 * s, 0.17 * (2 - s) * 0.9, 0.24 * s);
    });

    if (level === 2) {
      // wine tower
      group.add(msh(k.geo('wine_towerBody', () => new THREE.CylinderGeometry(0.36, 0.42, 2.15, 9)), stone, -1.02, 1.25, -0.58));
      group.add(msh(gCyl8(k), timber, -1.02, 1.72, -0.58, 0.94, 0.16, 0.94));
      group.add(msh(gCyl8(k), woodDark, -1.02, 2.32, -0.58, 1.02, 0.12, 1.02));
      group.add(msh(k.geo('wine_towerRoof', () => new THREE.ConeGeometry(0.58, 0.86, 9)), roofWood, -1.02, 2.82, -0.58));
      group.add(msh(gCone6(k), goldTrim, -1.02, 3.32, -0.58, 0.14, 0.36, 0.14));
      for (const a of [-0.4, 0.55]) {
        const wx = -1.02 + Math.sin(a) * 0.42;
        const wz = -0.58 + Math.cos(a) * 0.42;
        const wm = msh(gBox(k), windowMat, wx, 2.02, wz, 0.2, 0.3, 0.06, 0, a, 0);
        wm.castShadow = false;
        group.add(wm);
      }
      // crimson banners
      addPole(k, group, -0.58, 0.7, 2.65, woodDark, 0.045);
      addBanner(k, group, 'wineryBannerA', -0.56, 2.58, 0.72, 0.35, 0.52, 0.92, '#B81E38', '#F2C24E', 31);
      addPole(k, group, 1.12, 0.52, 2.45, woodDark, 0.045);
      addBanner(k, group, 'wineryBannerB', 1.14, 2.38, 0.54, -0.3, 0.48, 0.86, '#B81E38', '#F2C24E', 32);
      // extra ruby glow
      addGroundGlow(k, group, -0.86, 0.72, 1.35, 'wineryRubyGlow', PALETTE.crimson, 0.85, 0.245);
    }
    addGroundGlow(k, group, 0.2, 0.4, 2.7, 'gateGlowAmber', PALETTE.villageWarm, 0.42, 0.24);
  } else if (type === 'apothecary') {
    // Curved bay-window cottage
    group.add(msh(k.geo('apoth_body', () => new THREE.CylinderGeometry(0.76, 0.82, 1.18, 9)), plaster, -0.38, 0.77, -0.18));
    group.add(msh(gCyl12(k), stone, -0.38, 0.26, -0.18, 1.72, 0.22, 1.72));
    group.add(msh(gCyl12(k), timber, -0.38, 1.34, -0.18, 1.64, 0.12, 1.64));
    const roofGeo = k.geo('apoth_roof', () => new THREE.ConeGeometry(1.06, 0.94, 9));
    group.add(msh(roofGeo, slate, -0.38, 1.86, -0.18));
    group.add(msh(gCone6(k), goldTrim, -0.38, 2.4, -0.18, 0.13, 0.32, 0.13));
    // bay windows glowing emerald & amber
    const bayAngles: [number, string][] = [[-0.62, 'e'], [0, 'w'], [0.62, 'e']];
    for (const [a, kind] of bayAngles) {
      const bx = -0.38 + Math.sin(a) * 0.78;
      const bz = -0.18 + Math.cos(a) * 0.78;
      group.add(msh(gBox(k), stoneLight, bx, 0.86, bz, 0.36, 0.58, 0.1, 0, a, 0));
      const pane = msh(gBox(k), kind === 'e' ? emerald : windowMat, bx + Math.sin(a) * 0.06, 0.86, bz + Math.cos(a) * 0.06, 0.28, 0.48, 0.05, 0, a, 0);
      pane.castShadow = false;
      group.add(pane);
    }
    // small upper round window
    const roundWin = msh(gCyl12(k), windowMat, -0.38, 1.82, 0.68, 0.26, 0.05, 0.26, Math.PI / 2 - 0.56);
    roundWin.castShadow = false;
    group.add(roundWin);
    // door at side
    group.add(msh(gBox(k), wood, -1.07, 0.66, 0.06, 0.12, 0.76, 0.44, 0, 0.25, 0));
    // greenhouse lean-to
    group.add(msh(gBox(k), iron, 0.68, 0.46, 0.32, 0.82, 0.06, 0.78));
    group.add(msh(gBox(k), emeraldDeep, 0.68, 0.66, 0.32, 0.72, 0.34, 0.68));
    for (const [fxp, fzp] of [[0.3, 0.03], [1.06, 0.03], [0.3, 0.61], [1.06, 0.61]] as [number, number][]) {
      group.add(msh(gBox(k), iron, fxp, 0.7, fzp + 0.0, 0.05, 0.66, 0.05));
    }
    // sloped glass roof
    const glassRoof = msh(gBox(k), emerald, 0.68, 1.05, 0.3, 0.86, 0.05, 0.7, 0.24, 0, 0);
    glassRoof.castShadow = false;
    group.add(glassRoof);
    group.add(msh(gBox(k), iron, 0.68, 1.16, 0.32, 0.92, 0.07, 0.1, 0.24, 0, 0));
    for (const [hx, hz, hs] of [[0.48, 0.38, 0.24], [0.76, 0.25, 0.3], [0.92, 0.46, 0.22]] as [number, number, number][]) {
      group.add(msh(gCone6(k), vine, hx, 0.88 + hs * 0.5, hz, hs * 0.9, hs, hs * 0.9));
    }
    // hanging lantern sign
    addPole(k, group, 0.28, 0.95, 1.82, woodDark, 0.05);
    group.add(msh(gBox(k), woodDark, 0.56, 1.78, 0.95, 0.62, 0.07, 0.07));
    group.add(msh(gBox(k), iron, 0.84, 1.62, 0.95, 0.035, 0.28, 0.035));
    const signLantern = msh(gOcta(k), lanternMat, 0.84, 1.44, 0.95, 0.26, 0.36, 0.26);
    signLantern.castShadow = false;
    group.add(signLantern);
    const signBoard = msh(gCyl8(k), wood, 0.52, 1.52, 0.95, 0.32, 0.05, 0.32, Math.PI / 2);
    group.add(signBoard);
    tickFns.push((t) => {
      const s = 1 + Math.sin(t * 4.2) * 0.06;
      signLantern.scale.set(0.26 * s, 0.36 * s, 0.26 * s);
    });
    addGroundGlow(k, group, 0.68, 0.35, 1.7, 'apothGreenGlow', PALETTE.emerald, 0.55, 0.245);
    addGroundGlow(k, group, -0.2, 0.4, 2.6, 'gateGlowAmber', PALETTE.villageWarm, 0.38, 0.24);

    if (level === 2) {
      // alchemical chimney
      group.add(msh(k.geo('apoth_chimney', () => new THREE.CylinderGeometry(0.13, 0.19, 2.25, 7)), stone, -1.0, 1.4, -0.72));
      group.add(msh(k.geo('apoth_chimneyRing', () => new THREE.TorusGeometry(0.17, 0.04, 5, 12)), goldTrim, -1.0, 2.45, -0.72, 1, 1, 1, Math.PI / 2));
      const bulb = msh(gOcta(k), emerald, -1.0, 2.66, -0.72, 0.34, 0.44, 0.34);
      bulb.castShadow = false;
      group.add(bulb);
      const bulbCore = msh(gOcta(k), k.hdr('apothBulbCore', '#D8FFE8', 2.8), -1.0, 2.66, -0.72, 0.16, 0.22, 0.16);
      bulbCore.castShadow = false;
      group.add(bulbCore);
      tickFns.push((t) => {
        bulb.rotation.y = t * 1.2;
        bulbCore.rotation.y = -t * 2.2;
        const s = 1 + Math.sin(t * 3.1) * 0.07;
        bulb.scale.set(0.34 * s, 0.44 * (2 - s) * 0.95, 0.34 * s);
      });
      // glowing lantern arch over the front
      const arch = new THREE.Group();
      const archGeo = k.geo('apoth_arch', () => new THREE.TorusGeometry(0.92, 0.06, 6, 20, Math.PI));
      arch.add(msh(archGeo, goldTrim, 0, 0.98, 0.74));
      arch.add(msh(archGeo, iron, 0, 0.98, 0.7, 0.94, 0.94, 0.94));
      for (const s of [-1, 1]) {
        arch.add(msh(gCyl6(k), goldTrim, s * 0.92, 0.5, 0.72, 0.11, 1.0, 0.11));
        arch.add(msh(gBox(k), stoneLight, s * 0.92, 0.16, 0.72, 0.26, 0.16, 0.26));
      }
      for (let i = 0; i < 5; i++) {
        const a = Math.PI * (0.1 + (i / 4) * 0.8);
        const lx = Math.cos(a) * 0.92;
        const ly = 0.98 + Math.sin(a) * 0.92;
        arch.add(msh(gBox(k), iron, lx, ly - 0.13, 0.74, 0.03, 0.2, 0.03));
        const lamp = msh(i % 2 === 0 ? gBox(k) : gOcta(k), i % 2 === 0 ? lanternMat : emerald, lx, ly - 0.34, 0.74, 0.2, 0.28, 0.2);
        lamp.castShadow = false;
        arch.add(lamp);
      }
      group.add(arch);
      addGroundGlow(k, group, 0, 0.6, 2.25, 'apothArchGlow', PALETTE.villageWarm, 0.6, 0.248);
    }
  } else {
    // Village Belfry
    group.add(msh(gBox(k), stone, 0, 0.72, 0, 1.02, 1.12, 1.02));
    group.add(msh(gBox(k), stoneLight, 0, 1.3, 0, 1.1, 0.1, 1.1));
    group.add(msh(gBox(k), timber, 0, 1.74, 0, 0.9, 0.86, 0.9));
    // timber cross braces
    for (const bx of [-0.46, 0.46]) {
      group.add(msh(gBox(k), stone, bx, 1.74, 0, 0.13, 0.98, 0.96));
    }
    group.add(msh(gBox(k), timber, 0, 1.74, 0.455, 0.9, 0.1, 0.06));
    // door + base window
    group.add(msh(gBox(k), wood, 0, 0.54, 0.52, 0.44, 0.68, 0.08));
    group.add(msh(gBox(k), woodDark, 0, 0.54, 0.5, 0.52, 0.78, 0.05));
    // clock face
    const clockMat = k.hdr('clockFace', '#FFE2A0', level === 2 ? 2.3 : 1.85);
    const clock = msh(gCyl12(k), clockMat, 0, 1.82, 0.47, 0.6, 0.07, 0.6, Math.PI / 2);
    clock.castShadow = false;
    group.add(clock);
    group.add(msh(k.geo('clock_rim', () => new THREE.TorusGeometry(0.31, 0.045, 6, 18)), goldTrim, 0, 1.82, 0.5));
    const hourHand = msh(gBox(k), iron, 0.07, 1.88, 0.53, 0.045, 0.18, 0.03, 0, 0, -0.5);
    const minHand = msh(gBox(k), iron, -0.04, 1.7, 0.53, 0.035, 0.25, 0.03, 0, 0, 0.35);
    hourHand.castShadow = false;
    minHand.castShadow = false;
    group.add(hourHand, minHand);
    tickFns.push((t) => {
      minHand.rotation.z = t * 0.9;
      hourHand.rotation.z = Math.sin(t * 0.2) * 0.4;
    });
    // belfry open stage
    group.add(msh(gBox(k), stoneLight, 0, 2.2, 0, 1.02, 0.12, 1.02));
    for (const [px, pz] of [[-0.42, -0.42], [0.42, -0.42], [-0.42, 0.42], [0.42, 0.42]] as [number, number][]) {
      group.add(msh(gCyl6(k), timber, px, 2.66, pz, 0.14, 0.86, 0.14));
    }
    group.add(msh(gBox(k), stone, 0, 3.1, 0, 1.06, 0.14, 1.06));
    // belfry glowing openings / windows for Lv2
    const openingMat = level === 2 ? k.hdr('belfryWindowGold', PALETTE.gold, 2.2) : windowMat;
    for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const ox = Math.sin(a) * 0.43;
      const oz = Math.cos(a) * 0.43;
      const pane = msh(gBox(k), openingMat, ox * 0.62, 2.68, oz * 0.62, a === 0 || a === Math.PI ? 0.42 : 0.05, 0.56, a === 0 || a === Math.PI ? 0.05 : 0.42);
      pane.castShadow = false;
      group.add(pane);
    }
    // swinging bronze bell
    const bellPivot = new THREE.Group();
    bellPivot.position.set(0, 3.02, 0);
    bellPivot.add(msh(k.geo('belfry_bell', () => new THREE.CylinderGeometry(0.12, 0.27, 0.42, 10)), bronze, 0, -0.34, 0));
    const clapper = msh(gSphereLow(k), goldTrim, 0, -0.58, 0, 0.14, 0.14, 0.14);
    bellPivot.add(clapper);
    group.add(bellPivot);
    tickFns.push((t) => {
      bellPivot.rotation.z = Math.sin(t * 2.1) * 0.42;
    });
    if (level === 2) {
      // pointed iron spire + gold trim + brighter windows
      group.add(msh(k.geo('belfry_spire', () => new THREE.ConeGeometry(0.7, 1.85, 8)), k.cel('spireIron', { color: '#232538', rimColor: '#FFD166', rimStrength: 0.45 }), 0, 4.08, 0));
      group.add(msh(gCyl8(k), goldTrim, 0, 3.22, 0, 1.28, 0.1, 1.28));
      const tip = msh(gOcta(k), k.hdr('beaconGold', PALETTE.gold, HDR.gold), 0, 5.1, 0, 0.2, 0.3, 0.2);
      tip.castShadow = false;
      group.add(tip);
      const bp = msh(gBox(k), k.hdr('belfryWindowGold', PALETTE.gold, 2.2), 0, 1.82, 0.512, 0.06, 0.3, 0.03);
      bp.castShadow = false;
      group.add(bp);
      tickFns.push((t) => {
        tip.rotation.y = t * 1.2;
      });
    } else {
      group.add(msh(k.geo('belfry_roof', () => new THREE.ConeGeometry(0.72, 0.74, 4)), slate, 0, 3.54, 0, 1, 1, 1, 0, Math.PI / 4));
      group.add(msh(gCone6(k), goldTrim, 0, 4.02, 0, 0.12, 0.28, 0.12));
    }
    addGroundGlow(k, group, 0, 0.5, 2.6, 'gateGlowAmber', PALETTE.villageWarm, 0.42, 0.24);
  }

  return {
    group,
    tick: (time, dt) => {
      for (const fn of tickFns) fn(time, dt);
    },
  };
}

/* ================================================================== */
/* Warcamp — 3 additive escalation tiers                               */
/* ================================================================== */

export interface WarcampEmitter {
  local: THREE.Vector3;
  kind: 'forge' | 'brazier' | 'chariot' | 'fire';
  tier: 1 | 2 | 3;
}

export interface WarcampView {
  group: THREE.Group;
  tiers: [THREE.Group, THREE.Group, THREE.Group];
  emitters: WarcampEmitter[];
  tick(time: number, dt: number): void;
}

function buildTent(k: MeshKit, w: number, wallH: number, roofH: number, d: number, canvasMat: THREE.Material, darkMat: THREE.Material, woodMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  g.add(msh(gBox(k), canvasMat, 0, wallH / 2, 0, w, wallH, d));
  const roofGeo = k.geo(`tent_roof_${w.toFixed(2)}_${roofH.toFixed(2)}_${d.toFixed(2)}`, () => createPrismGeometry(w * 1.1, roofH, d * 1.1));
  g.add(msh(roofGeo, canvasMat, 0, wallH, 0));
  // ridge pole + dark seams
  g.add(msh(gBox(k), woodMat, 0, wallH + roofH + 0.02, 0, 0.09, 0.08, d * 1.16));
  g.add(msh(gBox(k), darkMat, 0, wallH + roofH * 0.5 + 0.01, d * 0.552, 0.075, roofH * 1.02, 0.05, 0.0, 0, 0));
  // door flap
  g.add(msh(gBox(k), darkMat, 0, wallH * 0.45, d / 2 + 0.02, w * 0.3, wallH * 0.86, 0.035));
  // guy stakes
  g.add(msh(gBox(k), woodMat, w * 0.62, wallH * 0.5, d * 0.5, 0.035, wallH, 0.035, 0.25, 0, -0.3));
  return g;
}

export function buildWarcamp(k: MeshKit): WarcampView {
  const group = new THREE.Group();
  const tier1 = new THREE.Group();
  const tier2 = new THREE.Group();
  const tier3 = new THREE.Group();
  group.add(tier1, tier2, tier3);
  tier2.visible = false;
  tier3.visible = false;

  const canvas = k.cel('canvasTent', { color: PALETTE.canvasTent, rimColor: '#FFE0A8', rimStrength: 0.24, pattern: 'wood', patternScale: 1.5 });
  const canvasDark = k.cel('canvasShade', { color: PALETTE.canvasShade, rimColor: '#FFE0A8', rimStrength: 0.18 });
  const canvasRed = k.cel('canvasRed', { color: '#8E2630', rimColor: '#FFD166', rimStrength: 0.3, pattern: 'wood', patternScale: 1.5 });
  const redDark = k.cel('canvasRedDark', { color: '#5E1A22', rimColor: '#FFD166', rimStrength: 0.24 });
  const pole = k.cel('campPole', { color: '#5B4532', rimColor: '#FFD9A8', rimStrength: 0.2, pattern: 'wood', patternScale: 1.5 });
  const poleDark = k.cel('woodDark', { color: PALETTE.woodDark, rimStrength: 0.15 });
  const logMat = k.cel('palisadeLog', { color: '#59432F', rimColor: '#FFD9A8', rimStrength: 0.2, pattern: 'wood', patternScale: 1.6 });
  const logTop = k.cel('palisadeTop', { color: '#8A6A48', rimColor: '#FFE2B0', rimStrength: 0.25 });
  const iron = k.cel('iron', { color: '#20212C', rimColor: '#A8B4D8', rimStrength: 0.32 });
  const spikeMat = k.cel('ironSpike', { color: '#15161F', rimColor: '#FFD166', rimStrength: 0.4 });
  const goldTrim = k.cel('goldTrim', { color: PALETTE.goldAntique, rimColor: '#FFE8A8', rimStrength: 0.35 });
  const dirt = k.cel('campDirt', { color: '#2C2629', rimColor: '#8C7A6A', rimStrength: 0.12 });
  const crateMat = k.cel('crateWood', { color: '#7A5A3A', rimColor: '#FFD9A8', rimStrength: 0.2, pattern: 'wood', patternScale: 1.8 });
  const stone = k.cel('campStone', { color: '#3B3F52', rimColor: '#A8B4D8', rimStrength: 0.25 });
  const flameOrange = k.hdr('torch', PALETTE.torch, HDR.torch);
  const flameBright = k.hdr('torchCore', PALETTE.torchBright, HDR.torchBright);
  const holyFlame = k.hdr('brazierHoly', PALETTE.holy, HDR.holy);
  const whiteHot = k.hdr('brazierCore', '#FFFFFF', 3.0);
  const emberMat = k.hdr('forgeCoals', '#FF5A1A', 2.6);

  const flames: { mesh: THREE.Mesh; baseY: number; baseScale: THREE.Vector3; phase: number; speed: number }[] = [];
  const lights: { light: THREE.PointLight; base: number; phase: number }[] = [];
  const emitters: WarcampEmitter[] = [];

  /* ---------------- Tier 1: Scouting Camp ---------------- */
  // Scorched earth compound pad
  const pad = msh(gBox(k), dirt, 0, 0.03, 0.0, 6.9, 0.07, 5.9);
  pad.castShadow = false;
  tier1.add(pad);

  // 4 canvas tents
  const tentDefs: [number, number, number, number, number, number][] = [
    [-2.08, 1.25, 0.48, 1.55, 0.66, 0.86],
    [2.08, 1.25, -0.48, 1.55, 0.66, 0.86],
    [-2.08, -1.55, 1.05, 1.38, 0.6, 0.8],
    [2.1, -1.55, -1.05, 1.38, 0.6, 0.8],
  ];
  for (const [tx, tz, ry, tw, th, trh] of tentDefs) {
    const tent = buildTent(k, tw, th, trh, tw * 0.96, canvas, canvasDark, poleDark);
    tent.position.set(tx, 0.07, tz);
    tent.rotation.y = ry;
    tier1.add(tent);
  }

  // Central roaring campfire
  const fire = new THREE.Group();
  fire.position.set(0, 0.07, 0.38);
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 + 0.3;
    fire.add(msh(gCyl6(k), poleDark, Math.cos(a) * 0.34, 0.1, Math.sin(a) * 0.34, 0.15, 0.72, 0.15, Math.PI / 2, -a + Math.PI / 2, 0.12));
  }
  for (let i = 0; i < 7; i++) {
    const a = (i * Math.PI * 2) / 7;
    fire.add(msh(gSphereLow(k), k.cel('campStone', { color: '#3B3F52', rimColor: '#A8B4D8', rimStrength: 0.25 }), Math.cos(a) * 0.56, 0.08, Math.sin(a) * 0.56, 0.26, 0.2, 0.24));
  }
  const f1 = msh(gOcta(k), flameOrange, 0, 0.52, 0, 0.52, 0.86, 0.52);
  const f2 = msh(gOcta(k), flameBright, 0.08, 0.52, -0.05, 0.3, 0.66, 0.3);
  const f3 = msh(gOcta(k), flameOrange, -0.1, 0.46, 0.08, 0.26, 0.5, 0.26);
  f1.castShadow = false; f2.castShadow = false; f3.castShadow = false;
  fire.add(f1, f2, f3);
  flames.push(
    { mesh: f1, baseY: 0.52, baseScale: new THREE.Vector3(0.52, 0.86, 0.52), phase: 0, speed: 4.2 },
    { mesh: f2, baseY: 0.52, baseScale: new THREE.Vector3(0.3, 0.66, 0.3), phase: 1.7, speed: 6.1 },
    { mesh: f3, baseY: 0.46, baseScale: new THREE.Vector3(0.26, 0.5, 0.26), phase: 3.2, speed: 5.3 },
  );
  tier1.add(fire);
  const fireLight = new THREE.PointLight('#FF5511', 20, 13, 1.8);
  fireLight.position.set(0, 1.05, 0.55);
  tier1.add(fireLight);
  lights.push({ light: fireLight, base: 20, phase: 0.4 });
  addGroundGlow(k, tier1, 0, 0.45, 3.6, 'campfireGlow', '#FF5A18', 0.9, 0.075);

  // Supply crates + barrels around the edges
  const crates: [number, number, number, number][] = [
    [1.55, 2.05, 0.52, 0.36],
    [1.82, 1.8, 0.42, 0.42],
    [1.62, 2.12, 0.36, 1.0],
  ];
  for (const [cxp, czp, cs, cy] of crates) {
    const c = msh(gBox(k), crateMat, cxp, 0.07 + cy, czp, cs, cs, cs, 0, cxp * 1.3, 0);
    tier1.add(c);
    // iron straps
    tier1.add(msh(gBox(k), poleDark, cxp, 0.07 + cy, czp, cs * 1.04, cs * 0.12, cs * 1.04, 0, cxp * 1.3, 0));
  }
  // upright barrels by the crates
  for (const [bx, bz] of [[-1.62, 2.08], [-1.95, 1.82]] as [number, number][]) {
    tier1.add(msh(gCyl8(k), pole, bx, 0.42, bz, 0.42, 0.68, 0.42));
    tier1.add(msh(gCyl8(k), iron, bx, 0.42, bz, 0.445, 0.18, 0.445));
  }
  // short angled wooden stakes outside the camp
  for (const [sx, sz, ry] of [[-3.0, 2.62, 0.3], [-2.55, 2.78, 0.1], [2.6, 2.74, -0.2], [3.05, 2.6, -0.35]] as [number, number, number][]) {
    tier1.add(msh(gCone6(k), pole, sx, 0.34, sz, 0.15, 0.75, 0.15, 0.35, ry, 0.25));
  }

  /* ---------------- Tier 2: Siege Outpost ---------------- */
  const palisadeH = 1.28;
  const buildLog = (parent: THREE.Group, x: number, z: number, h = palisadeH, top = true): void => {
    parent.add(msh(gCyl6(k), logMat, x, 0.05 + h / 2, z, 0.27, h, 0.27));
    if (top) {
      parent.add(msh(gCone6(k), logTop, x, 0.05 + h + 0.13, z, 0.3, 0.3, 0.3));
    }
  };
  // back wall
  for (let x = -3.24; x <= 3.241; x += 0.42) buildLog(tier2, x, -2.75, palisadeH + (Math.sin(x * 7) * 0.06));
  // side walls
  for (let z = -2.4; z <= 2.4; z += 0.42) {
    buildLog(tier2, -3.24, z, palisadeH + Math.sin(z * 5) * 0.05);
    buildLog(tier2, 3.24, z, palisadeH + Math.cos(z * 5) * 0.05);
  }
  // front wall flanking the gate opening
  for (const x of [1.72, 2.14, 2.56, 2.98]) {
    buildLog(tier2, x, 2.62, palisadeH + Math.sin(x * 6) * 0.05);
    buildLog(tier2, -x, 2.62, palisadeH + Math.cos(x * 6) * 0.05);
  }
  // horizontal rails
  for (const ry of [0.5, 0.98]) {
    tier2.add(msh(gBox(k), pole, 0, ry, -2.9, 6.6, 0.1, 0.1));
    tier2.add(msh(gBox(k), pole, -3.4, ry, 0, 0.1, 0.1, 5.5));
    tier2.add(msh(gBox(k), pole, 3.4, ry, 0, 0.1, 0.1, 5.5));
    tier2.add(msh(gBox(k), pole, 2.42, ry, 2.76, 1.95, 0.1, 0.1));
    tier2.add(msh(gBox(k), pole, -2.42, ry, 2.76, 1.95, 0.1, 0.1));
  }
  // gatehouse posts, lintel, roof awning
  for (const px of [-1.4, 1.4]) {
    tier2.add(msh(gBox(k), poleDark, px, 1.06, 2.7, 0.26, 2.08, 0.3));
    tier2.add(msh(gBox(k), iron, px, 1.92, 2.72, 0.32, 0.16, 0.36));
  }
  tier2.add(msh(gBox(k), poleDark, 0, 2.12, 2.7, 3.2, 0.22, 0.3));
  const awningGeo = k.geo('camp_gate_awning', () => createPrismGeometry(1.0, 0.34, 3.5));
  tier2.add(msh(awningGeo, canvasRed, 0, 2.24, 2.7, 1, 1, 1, 0, Math.PI / 2, 0));
  // sconce flames on gate posts
  for (const px of [-1.4, 1.4]) {
    const sconce = msh(gOcta(k), flameOrange, px, 1.76, 2.92, 0.16, 0.24, 0.16);
    sconce.castShadow = false;
    tier2.add(sconce);
    flames.push({ mesh: sconce, baseY: 1.76, baseScale: new THREE.Vector3(0.16, 0.24, 0.16), phase: px * 2.1, speed: 7.2 });
  }
  // gate banner flags hanging from lintel
  addBanner(k, tier2, 'campGateBannerL', -1.05, 2.32, 2.87, 0, 0.52, 0.95, '#A8222F', '#F2C24E', 41);
  addBanner(k, tier2, 'campGateBannerR', 1.05, 2.32, 2.87, 0, 0.52, 0.95, '#A8222F', '#F2C24E', 42);
  addBanner(k, tier2, 'campBackBanner', 0, 2.95, -2.91, 0, 0.85, 1.25, '#A8222F', '#F2C24E', 43);
  addPole(k, tier2, 0, -2.95, 3.05, poleDark, 0.06);
  // corner watchtowers
  for (const side of [-1, 1]) {
    const wt = new THREE.Group();
    wt.position.set(side * 2.92, 0.05, 2.32);
    for (const [lx, lz, rx, rz] of [[-0.3, -0.3, 0.1, -0.1], [0.3, -0.3, -0.1, -0.1], [-0.3, 0.3, 0.1, 0.1], [0.3, 0.3, -0.1, 0.1]] as [number, number, number, number][]) {
      wt.add(msh(gCyl6(k), poleDark, lx, 1.12, lz, 0.13, 2.32, 0.13, rz, 0, -rx));
    }
    wt.add(msh(gBox(k), pole, 0, 2.22, 0, 1.02, 0.14, 1.02));
    for (const [rxp, rzp, rw, rd] of [[0, 0.46, 1.0, 0.07], [0, -0.46, 1.0, 0.07], [0.46, 0, 0.07, 1.0], [-0.46, 0, 0.07, 1.0]] as [number, number, number, number][]) {
      wt.add(msh(gBox(k), poleDark, rxp, 2.52, rzp, rw, 0.46, rd));
    }
    wt.add(msh(k.geo('watch_roof', () => new THREE.ConeGeometry(0.8, 0.72, 4)), canvasRed, 0, 3.12, 0, 1, 1, 1, 0, Math.PI / 4));
    addPole(k, wt, 0, 0, 3.95, poleDark, 0.045);
    addBanner(k, wt, `watchFlag_${side}`, 0.02 + side * 0.02, 3.88, 0, 0.25 * side, 0.56, 0.82, '#C4283C', '#F2C24E', 50 + side);
    // ladder
    wt.add(msh(gBox(k), pole, -side * 0.56, 1.3, 0.15, 0.06, 2.3, 0.06, 0, 0, side * 0.22));
    wt.add(msh(gBox(k), pole, -side * 0.56, 1.3, -0.15, 0.06, 2.3, 0.06, 0, 0, side * 0.22));
    for (let r = 0; r < 5; r++) {
      wt.add(msh(gBox(k), pole, -side * (0.46 + r * 0.05), 0.45 + r * 0.42, 0, 0.05, 0.05, 0.42, 0, 0, side * 0.22));
    }
    tier2.add(wt);
  }
  // field forge with smoke emitter
  const forge = new THREE.Group();
  forge.position.set(2.38, 0.07, -0.32);
  forge.add(msh(gBox(k), stone, 0, 0.28, 0, 0.86, 0.56, 0.78));
  forge.add(msh(gBox(k), stone, 0, 1.02, -0.26, 0.44, 1.2, 0.4));
  forge.add(msh(gBox(k), stoneLight(k), 0, 1.68, -0.26, 0.56, 0.14, 0.5));
  const coals = msh(gBox(k), emberMat, 0, 0.585, 0.06, 0.5, 0.1, 0.4);
  coals.castShadow = false;
  forge.add(coals);
  const forgeFlame = msh(gOcta(k), flameOrange, 0.04, 0.8, 0.06, 0.2, 0.34, 0.2);
  forgeFlame.castShadow = false;
  forge.add(forgeFlame);
  flames.push({ mesh: forgeFlame, baseY: 0.8, baseScale: new THREE.Vector3(0.2, 0.34, 0.2), phase: 2.2, speed: 6.8 });
  // anvil
  forge.add(msh(gBox(k), iron, 0.56, 0.62, 0.36, 0.24, 0.12, 0.42));
  forge.add(msh(gBox(k), iron, 0.56, 0.5, 0.36, 0.14, 0.16, 0.2));
  forge.add(msh(gCyl8(k), poleDark, 0.56, 0.25, 0.36, 0.3, 0.5, 0.3));
  tier2.add(forge);
  const forgeLight = new THREE.PointLight('#FF6A00', 8, 6.5, 1.8);
  forgeLight.position.set(2.38, 1.1, 0.1);
  tier2.add(forgeLight);
  lights.push({ light: forgeLight, base: 8, phase: 1.3 });
  addGroundGlow(k, tier2, 2.38, -0.15, 1.8, 'forgeGlow', '#FF6A00', 0.6, 0.07);
  emitters.push({ local: new THREE.Vector3(2.38, 1.86, -0.58), kind: 'forge', tier: 2 });

  /* ---------------- Tier 3: Crusade Fortress ---------------- */
  // Spiked dark-iron barricades flanking the camp gate
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const bx = side * (2.3 + i * 0.38);
      const h = 1.1 + ((i * 3) % 3) * 0.24;
      tier3.add(msh(gCone6(k), spikeMat, bx, 0.07 + h / 2, 3.05, 0.3, h, 0.3, 0, i, 0));
      tier3.add(msh(gCone4(k), spikeMat, bx, 0.07 + h * 0.52, 3.22, 0.14, 0.52, 0.14, 0.95, 0, side * -0.15));
    }
    tier3.add(msh(gBox(k), iron, side * 2.76, 0.62, 3.04, 1.8, 0.16, 0.16, 0, 0, side * 0.04));
    tier3.add(msh(gBox(k), iron, side * 2.76, 0.26, 3.1, 1.8, 0.14, 0.18));
  }
  // corner spiked rams / chevaux-de-frise
  for (const [bx, bz, ry] of [[-3.45, -0.6, 0.2], [3.45, -0.6, -0.2]] as [number, number, number][]) {
    const bar = msh(gBox(k), iron, bx, 0.62, bz, 0.2, 0.2, 2.2, 0, ry, 0);
    tier3.add(bar);
    for (let i = -1; i <= 1; i++) {
      tier3.add(msh(gCone6(k), spikeMat, bx, 0.66, bz + i * 0.66, 0.2, 1.0, 0.2, Math.PI / 2, ry, 0));
      tier3.add(msh(gCone6(k), spikeMat, bx, 0.66, bz + i * 0.66, 0.2, 1.0, 0.2, Math.PI / 2, ry + Math.PI, 0));
    }
  }
  // Grand cathedral-peaked war pavilion
  const pav = new THREE.Group();
  pav.position.set(0, 0.07, -1.92);
  pav.add(msh(gBox(k), canvasRed, 0, 0.42, 0, 2.05, 0.84, 1.42));
  const pavRoofGeo = k.geo('pav_roof', () => createPrismGeometry(2.42, 1.56, 1.78));
  pav.add(msh(pavRoofGeo, canvasRed, 0, 0.84, 0));
  // gold roof trim strips along the front gable
  const slopeLen = Math.hypot(1.21, 1.56);
  const slopeAng = Math.atan2(1.56, 1.21);
  for (const s of [-1, 1]) {
    pav.add(msh(gBox(k), goldTrim, s * 0.61, 0.84 + 0.78, 0.9, slopeLen, 0.1, 0.1, 0, 0, -s * slopeAng));
  }
  pav.add(msh(gBox(k), goldTrim, 0, 0.84, 0.9, 2.3, 0.1, 0.1));
  // central steep spire + side spires
  pav.add(msh(k.geo('pav_spire', () => new THREE.ConeGeometry(0.42, 1.35, 6)), redDark, 0, 2.95, 0));
  pav.add(msh(k.geo('pav_spire_side', () => new THREE.ConeGeometry(0.23, 0.72, 6)), redDark, -0.86, 2.65, 0));
  pav.add(msh(k.geo('pav_spire_side', () => new THREE.ConeGeometry(0.23, 0.72, 6)), redDark, 0.86, 2.65, 0));
  const pavGem = msh(gOcta(k), k.hdr('pavSun', PALETTE.gold, HDR.gold * 1.15), 0, 3.62, 0, 0.26, 0.4, 0.26);
  pavGem.castShadow = false;
  pav.add(pavGem);
  // front gold sun emblem + door
  const emblem = msh(gCyl6(k), k.hdr('pavSun', PALETTE.gold, HDR.gold * 1.15), 0, 1.28, 0.735, 0.42, 0.06, 0.62, Math.PI / 2);
  emblem.castShadow = false;
  pav.add(emblem);
  pav.add(msh(gBox(k), redDark, 0, 0.38, 0.72, 0.5, 0.72, 0.05));
  pav.add(msh(gBox(k), goldTrim, 0.62, 1.35, 0.72, 0.13, 0.62, 0.05));
  pav.add(msh(gBox(k), goldTrim, -0.62, 1.35, 0.72, 0.13, 0.62, 0.05));
  // pavilion banners
  addPole(k, pav, -1.08, 0.56, 3.65, poleDark, 0.05);
  addBanner(k, pav, 'pavBannerL', -1.05, 3.58, 0.58, 0.2, 0.56, 1.0, '#B81E38', '#F2C24E', 61);
  addPole(k, pav, 1.08, 0.56, 3.65, poleDark, 0.05);
  addBanner(k, pav, 'pavBannerR', 1.05, 3.58, 0.58, -0.2, 0.56, 1.0, '#B81E38', '#F2C24E', 62);
  tier3.add(pav);
  flames.push({ mesh: pavGem, baseY: 3.62, baseScale: new THREE.Vector3(0.26, 0.4, 0.26), phase: 0.8, speed: 2.2 });

  // Holy braziers flanking the gate
  for (const side of [-1, 1]) {
    const b = new THREE.Group();
    b.position.set(side * 1.86, 0.07, 3.0);
    b.add(msh(gBox(k), stoneLight(k), 0, 0.3, 0, 0.36, 0.6, 0.36));
    b.add(msh(k.geo('brazier_bowl', () => new THREE.CylinderGeometry(0.3, 0.18, 0.2, 8)), goldTrim, 0, 0.7, 0));
    const hf = msh(gOcta(k), holyFlame, 0, 0.98, 0, 0.28, 0.44, 0.28);
    const hc = msh(gOcta(k), whiteHot, 0, 0.95, 0, 0.15, 0.26, 0.15);
    hf.castShadow = false; hc.castShadow = false;
    b.add(hf, hc);
    flames.push({ mesh: hf, baseY: 0.98, baseScale: new THREE.Vector3(0.28, 0.44, 0.28), phase: side * 1.5 + 2, speed: 5.0 });
    flames.push({ mesh: hc, baseY: 0.95, baseScale: new THREE.Vector3(0.15, 0.26, 0.15), phase: side * 1.1 + 4, speed: 6.3 });
    const l = new THREE.PointLight('#FFD166', 10, 8.5, 1.8);
    l.position.set(0, 1.2, 0.15);
    b.add(l);
    lights.push({ light: l, base: 10, phase: side * 1.7 });
    addGroundGlow(k, b, 0, 0.1, 2.0, 'brazierGlow', PALETTE.holy, 0.6, 0.02);
    tier3.add(b);
    emitters.push({ local: new THREE.Vector3(side * 1.86, 1.55, 3.0), kind: 'brazier', tier: 3 });
  }

  // Parked wooden siege scaffolding / catapult
  const siege = new THREE.Group();
  siege.position.set(-2.46, 0.07, -0.25);
  // A-frame supports
  for (const zz of [-0.3, 0.3]) {
    siege.add(msh(gBox(k), pole, -0.28, 0.6, zz, 1.2, 0.12, 0.12, 0, 0, 0.45));
    siege.add(msh(gBox(k), pole, 0.28, 0.6, zz, 1.2, 0.12, 0.12, 0, 0, -0.45));
  }
  siege.add(msh(gBox(k), poleDark, 0, 0.95, 0, 0.12, 0.12, 0.9));
  // throwing arm + sling cup
  siege.add(msh(gBox(k), pole, 0.1, 1.5, 0.32, 0.11, 1.5, 0.11, -0.75, 0, 0.12));
  siege.add(msh(gCyl8(k), iron, -0.1, 2.18, 0.62, 0.38, 0.1, 0.38, 1.0, 0, 0));
  // cross beam & wheels
  siege.add(msh(gBox(k), poleDark, 0, 0.34, 0, 1.35, 0.12, 0.16));
  for (const zz of [-0.32, 0.32]) {
    siege.add(msh(k.geo('siege_wheel', () => new THREE.CylinderGeometry(0.24, 0.24, 0.1, 9)), poleDark, 0, 0.34, zz, 1, 1, 1, Math.PI / 2));
    siege.add(msh(gBox(k), pole, 0, 0.34, zz, 0.44, 0.07, 0.13));
  }
  tier3.add(siege);
  emitters.push({ local: new THREE.Vector3(0, 1.0, 0.55), kind: 'fire', tier: 1 });

  /* ---------------- Animation ---------------- */
  function lightHelperMat(): THREE.MeshToonMaterial {
    return k.cel('campStoneLight', { color: '#59607E', rimColor: '#FFE0A8', rimStrength: 0.25 });
  }
  // (helper referenced lazily in closure above via stoneLight function declaration hoisting)
  function stoneLight(_k: MeshKit): THREE.MeshToonMaterial {
    return lightHelperMat();
  }

  const view: WarcampView = {
    group,
    tiers: [tier1, tier2, tier3],
    emitters,
    tick(time: number, _dt: number): void {
      for (const f of flames) {
        f.mesh.rotation.y = time * f.speed * 0.7 + f.phase;
        f.mesh.rotation.x = Math.sin(time * f.speed * 1.3 + f.phase) * 0.22;
        const s = 1 + 0.16 * Math.sin(time * f.speed * 2.1 + f.phase) + 0.07 * Math.sin(time * f.speed * 3.7 + f.phase * 2.0);
        f.mesh.scale.set(f.baseScale.x * (1.9 - s) * 0.92, f.baseScale.y * s, f.baseScale.z * (1.9 - s) * 0.92);
        f.mesh.position.y = f.baseY + Math.sin(time * f.speed * 1.6 + f.phase) * 0.04;
      }
      for (const l of lights) {
        l.light.intensity = l.base * (0.86 + 0.14 * Math.sin(time * 7.3 + l.phase) + 0.04 * Math.sin(time * 13.1 + l.phase * 2.0));
      }
    },
  };
  return view;
}

/* ================================================================== */
/* Decorative props                                                    */
/* ================================================================== */

function hash01(x: number, z: number, salt = 0): number {
  const s = Math.sin(x * 127.1 + z * 311.7 + salt * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

function unitLimbGeo(k: MeshKit): THREE.BufferGeometry {
  return k.geo('unit_limb', () => new THREE.CylinderGeometry(0.36, 0.5, 1, 5));
}

/** Add a tapered limb mesh from point A to point B. */
function addLimb(k: MeshKit, parent: THREE.Object3D, mat: THREE.Material, ax: number, ay: number, az: number, bx: number, by: number, bz: number, thickness: number): THREE.Mesh {
  const dir = new THREE.Vector3(bx - ax, by - ay, bz - az);
  const len = dir.length();
  const m = new THREE.Mesh(unitLimbGeo(k), mat);
  m.position.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
  m.scale.set(thickness, len, thickness);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

/* Cached material accessors shared by the Studio Edition prop dioramas. */
const propWood = (k: MeshKit) => k.cel('propWood', { color: '#4A3426', rimColor: '#FFC27A', rimStrength: 0.24, pattern: 'wood', patternScale: 1.4 });
const propWoodLight = (k: MeshKit) => k.cel('propWoodLight', { color: '#6B4A2E', rimColor: '#FFD9A8', rimStrength: 0.22, pattern: 'wood', patternScale: 1.5 });
const propWoodDark = (k: MeshKit) => k.cel('woodDark', { color: PALETTE.woodDark, rimStrength: 0.15 });
const propIron = (k: MeshKit) => k.cel('iron', { color: '#20212C', rimColor: '#A8B4D8', rimStrength: 0.32 });
const propStone = (k: MeshKit) => k.cel('propRuin', { color: PALETTE.ruin, rimColor: '#B8C8FF', rimStrength: 0.26, pattern: 'stone', patternScale: 1.4 });
const propStoneLight = (k: MeshKit) => k.cel('propRuinLight', { color: '#565B74', rimColor: '#B8C8FF', rimStrength: 0.26 });
const propMoss = (k: MeshKit) => k.cel('propMoss', { color: PALETTE.moss, rimColor: '#A8E0B8', rimStrength: 0.2 });
const propGold = (k: MeshKit) => k.cel('goldTrim', { color: PALETTE.goldAntique, rimColor: '#FFE8A8', rimStrength: 0.35 });
const propCloth = (k: MeshKit) => k.cel('propCloth', { color: '#7A2A30', rimColor: '#FFD166', rimStrength: 0.26 });
const propClothCream = (k: MeshKit) => k.cel('propClothCream', { color: '#C8B89A', rimColor: '#FFF0D0', rimStrength: 0.22 });
const propSlate = (k: MeshKit) => k.cel('roofSlate', { color: PALETTE.slateRoof, rimColor: '#B8C8FF', rimStrength: 0.28, pattern: 'stone', patternScale: 1.2 });
const propRope = (k: MeshKit) => k.cel('ballistaRope', { color: '#9A8468', rimColor: '#FFE8C0', rimStrength: 0.22 });
const propBone = (k: MeshKit) => k.cel('furnaceBone', { color: '#D8CDB8', rimColor: '#FFF6E0', rimStrength: 0.3 });
const propHay = (k: MeshKit) => k.cel('propHay', { color: '#B08A3E', rimColor: '#FFE6A0', rimStrength: 0.24 });
const hdrWarm = (k: MeshKit) => k.hdr('villageLantern', PALETTE.villageWarm, HDR.village * 1.15);
const hdrTorch = (k: MeshKit) => k.hdr('torch', PALETTE.torch, HDR.torch);
const hdrTorchCore = (k: MeshKit) => k.hdr('torchCore', PALETTE.torchBright, HDR.torchBright);
const hdrHoly = (k: MeshKit) => k.hdr('brazierHoly', PALETTE.holy, HDR.holy);
const hdrWhite = (k: MeshKit) => k.hdr('brazierCore', '#FFFFFF', 3.0);
/** Cached horizontal prop ring (key derived from dimensions, so calls stay consistent). */
const propRing = (k: MeshKit, r: number, tube: number, radial = 5, tubular = 14): THREE.BufferGeometry =>
  k.geo(`prop_ring_${r}_${tube}_${radial}_${tubular}`, () => new THREE.TorusGeometry(r, tube, radial, tubular).rotateX(Math.PI / 2));
/** Cached vertical prop ring (XY plane, facing +Z). */
const propRingV = (k: MeshKit, r: number, tube: number, radial = 5, tubular = 14, arc = Math.PI * 2): THREE.BufferGeometry =>
  k.geo(`prop_ringv_${r}_${tube}_${radial}_${tubular}_${arc}`, () => new THREE.TorusGeometry(r, tube, radial, tubular, arc));

/** Cached spoked wheel prop. axis 'x' = rolling wheel (ring in YZ plane), axis 'z' = wheel facing viewer. */
function addSpokedWheel(
  k: MeshKit,
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  radius: number,
  rimMat: THREE.Material,
  woodMat: THREE.Material,
  hubMat: THREE.Material,
  axis: 'x' | 'z',
  spin = 0,
): THREE.Group {
  const w = new THREE.Group();
  w.position.set(x, y, z);
  const rim = msh(k.geo(`wheel_rim_${radius}`, () => new THREE.TorusGeometry(radius, radius * 0.16, 6, 18)), rimMat, 0, 0, 0);
  if (axis === 'x') {
    rim.rotation.y = Math.PI / 2;
    for (let i = 0; i < 3; i++) w.add(msh(gBox(k), woodMat, 0, 0, 0, radius * 0.16, radius * 0.22, radius * 1.8, i * (Math.PI / 3), 0, 0));
    w.add(msh(gCyl8(k), hubMat, 0, 0, 0, radius * 0.34, radius * 0.42, radius * 0.34, 0, 0, Math.PI / 2));
  } else {
    for (let i = 0; i < 3; i++) w.add(msh(gBox(k), woodMat, 0, 0, 0, radius * 1.8, radius * 0.22, radius * 0.16, 0, 0, i * (Math.PI / 3)));
    w.add(msh(gCyl8(k), hubMat, 0, 0, 0, radius * 0.34, radius * 0.42, radius * 0.34, Math.PI / 2));
  }
  w.add(rim);
  w.rotation.x = spin;
  parent.add(w);
  return w;
}

export function buildProp(k: MeshKit, def: PropDef): THREE.Group {
  const g = new THREE.Group();
  const s = def.scale ?? 1;
  const h1 = hash01(def.x, def.z, 1);
  const h2 = hash01(def.x, def.z, 2);
  const ry = def.rotationY ?? h1 * Math.PI * 2;
  g.rotation.y = ry;
  g.scale.setScalar(s);
  const varIdx = def.variant ?? 0;

  switch (def.kind) {
    case 'pine': {
      const trunk = k.cel('propTrunk', { color: PALETTE.trunk, rimColor: '#8FA8D8', rimStrength: 0.2, pattern: 'wood', patternScale: 2.0 });
      const pineA = k.cel('propPine', { color: PALETTE.pine, rimColor: '#8FB4D8', rimStrength: 0.26 });
      const pineB = k.cel('propPineDark', { color: PALETTE.pineDark, rimColor: '#7FA0C8', rimStrength: 0.2 });
      g.add(msh(gCyl6(k), trunk, 0, 0.42, 0, 0.34, 0.9, 0.34));
      g.add(msh(gCone8(k), pineB, 0, 1.28, 0, 1.9, 1.45, 1.9, 0, h1 * 2));
      g.add(msh(gCone8(k), pineA, 0, 2.06, 0, 1.5, 1.25, 1.5, 0, h2 * 2));
      g.add(msh(gCone8(k), pineB, 0, 2.78, 0, 1.05, 1.0, 1.05, 0, h1 * 3));
      g.add(msh(gCone6(k), k.cel('goldTrim', { color: PALETTE.goldAntique, rimColor: '#FFE8A8', rimStrength: 0.35 }), 0, 3.32, 0, 0.1, 0.2, 0.1));
      g.add(shadowDisc(k, 0.86, 0.45));
      break;
    }
    case 'deadtree': {
      const bark = k.cel('propBark', { color: PALETTE.trunk, rimColor: '#A8B8E0', rimStrength: 0.26, pattern: 'wood', patternScale: 1.5 });
      addLimb(k, g, bark, 0, 0, 0, 0.05, 1.5, 0.02, 0.36);
      addLimb(k, g, bark, 0.04, 1.1, 0.02, -0.62, 1.86, 0.18, 0.2);
      addLimb(k, g, bark, 0.05, 1.28, 0.02, 0.62, 2.1, -0.1, 0.18);
      addLimb(k, g, bark, 0.05, 1.5, 0.02, 0.1, 2.34, -0.08, 0.18);
      addLimb(k, g, bark, -0.32, 1.55, 0.11, -0.74, 2.2, -0.1, 0.11);
      addLimb(k, g, bark, 0.34, 1.7, -0.04, 0.48, 2.4, 0.26, 0.1);
      addLimb(k, g, bark, 0.12, 2.1, -0.05, -0.2, 2.58, 0.02, 0.09);
      // roots
      addLimb(k, g, bark, 0.0, 0.12, 0.0, 0.44, 0.0, 0.28, 0.16);
      addLimb(k, g, bark, 0.0, 0.12, 0.0, -0.4, 0.0, -0.3, 0.15);
      addLimb(k, g, bark, 0.0, 0.12, 0.0, -0.16, 0.0, 0.44, 0.14);
      g.add(shadowDisc(k, 0.56, 0.45));
      break;
    }
    case 'rock': {
      const rockA = k.cel('propRock', { color: PALETTE.rock, rimColor: '#B8C8FF', rimStrength: 0.34 });
      const rockB = k.cel('propRockLight', { color: PALETTE.rockLight, rimColor: '#B8C8FF', rimStrength: 0.3 });
      const moss = k.cel('propMoss', { color: PALETTE.moss, rimColor: '#A8E0B8', rimStrength: 0.2 });
      const variant = def.variant ?? Math.floor(h1 * 3);
      const ico = k.geo('unit_ico', () => new THREE.DodecahedronGeometry(0.5, 0));
      if (variant === 0) {
        g.add(msh(ico, rockA, 0, 0.36, 0, 1.15, 0.82, 0.95, h1 * 0.4, h2 * 1.2, 0.1));
        g.add(msh(ico, rockB, 0.44, 0.22, 0.22, 0.62, 0.5, 0.58, 0.3, h1 * 2, 0.2));
        g.add(msh(ico, rockB, -0.36, 0.16, -0.26, 0.46, 0.38, 0.44, 0.5, h2 * 2, 0.1));
      } else if (variant === 1) {
        g.add(msh(ico, rockB, 0, 0.28, 0, 0.85, 0.62, 1.1, 0.2, h1 * 2, 0.18));
        g.add(msh(ico, rockA, 0.32, 0.52, -0.08, 0.66, 0.95, 0.58, 0.15, h1, -0.2));
        g.add(msh(gSphereLow(k), moss, -0.25, 0.56, 0.1, 0.44, 0.14, 0.4));
      } else {
        g.add(msh(ico, rockA, -0.1, 0.3, 0, 0.9, 0.64, 0.9, 0.2, h2 * 3, 0.24));
        g.add(msh(ico, rockB, 0.32, 0.2, 0.28, 0.6, 0.42, 0.58, 0.4, h1 * 2, 0));
        g.add(msh(ico, rockB, -0.4, 0.16, -0.2, 0.5, 0.36, 0.5, 0.1, h2, 0.3));
        const cap = msh(gCone6(k), k.cel('propPine', { color: PALETTE.pine, rimColor: '#8FB4D8', rimStrength: 0.26 }), 0.3, 0.8, -0.26, 0.34, 0.5, 0.34);
        g.add(cap);
      }
      g.add(shadowDisc(k, 0.78, 0.48));
      break;
    }
    case 'lantern': {
      const wood = k.cel('propWood', { color: '#4A3426', rimColor: '#FFC27A', rimStrength: 0.24, pattern: 'wood', patternScale: 1.4 });
      const iron = k.cel('iron', { color: '#20212C', rimColor: '#A8B4D8', rimStrength: 0.32 });
      const amber = k.hdr('villageLantern', PALETTE.villageWarm, HDR.village * 1.15);
      g.add(msh(gBox(k), wood, 0, 0.08, 0, 0.34, 0.16, 0.34));
      g.add(msh(gCyl6(k), wood, 0, 0.95, 0, 0.14, 1.78, 0.14));
      g.add(msh(gBox(k), wood, 0.24, 1.8, 0, 0.56, 0.08, 0.08));
      g.add(msh(gBox(k), wood, 0.14, 1.62, 0, 0.06, 0.32, 0.06, 0, 0, -0.75));
      g.add(msh(gBox(k), iron, 0.46, 1.66, 0, 0.03, 0.2, 0.03));
      g.add(msh(gCone6(k), iron, 0.46, 1.58, 0, 0.28, 0.16, 0.28));
      const lamp = msh(gOcta(k), amber, 0.46, 1.4, 0, 0.26, 0.36, 0.26);
      lamp.castShadow = false;
      g.add(lamp);
      g.add(msh(gBox(k), iron, 0.46, 1.18, 0, 0.14, 0.05, 0.14));
      addGroundGlow(k, g, 0.46, 0, 2.3, 'propLanternGlow', PALETTE.villageWarm, 0.62, 0.032);
      g.userData.emitters = [{ kind: 'lantern', pos: new THREE.Vector3(0.46, 1.42, 0) }];
      g.add(shadowDisc(k, 0.28, 0.42));
      break;
    }
    case 'ruin': {
      const ruins = k.cel('propRuin', { color: PALETTE.ruin, rimColor: '#B8C8FF', rimStrength: 0.26, pattern: 'stone', patternScale: 1.4 });
      const ruinLight = k.cel('propRuinLight', { color: '#565B74', rimColor: '#B8C8FF', rimStrength: 0.26 });
      const moss = k.cel('propMoss', { color: PALETTE.moss, rimColor: '#A8E0B8', rimStrength: 0.2 });
      // broken pillars + fallen lintel around small shrine dais
      g.add(msh(k.geo('ruin_dais', () => new THREE.CylinderGeometry(1.15, 1.3, 0.22, 8)), ruins, 0, 0.11, 0, 1, 1, 1, 0, Math.PI / 8));
      g.add(msh(gCyl8(k), ruinLight, 0, 0.25, 0, 1.9, 0.08, 1.9));
      const pillarGeo = k.geo('ruin_pillar', () => new THREE.CylinderGeometry(0.2, 0.25, 1, 8));
      g.add(msh(pillarGeo, ruins, -0.68, 1.02, -0.4, 1, 1.5, 1));
      g.add(msh(gBox(k), ruinLight, -0.68, 1.8, -0.4, 0.62, 0.14, 0.62));
      g.add(msh(pillarGeo, ruins, 0.68, 0.8, -0.4, 1, 1.05, 1, 0.05, 0, -0.06));
      g.add(msh(gBox(k), ruinLight, 0.68, 1.37, -0.4, 0.62, 0.14, 0.62, 0.05, 0, -0.06));
      // fallen lintel across the top-left
      g.add(msh(gBox(k), ruins, -0.2, 2.06, -0.4, 1.25, 0.26, 0.5, 0, 0, 0.28));
      // broken rubble
      g.add(msh(gBox(k), ruins, 0.3, 0.42, 0.35, 0.5, 0.32, 0.42, 0.2, 0.5, 0.3));
      g.add(msh(gBox(k), ruinLight, 0.75, 0.34, 0.2, 0.34, 0.22, 0.3, 0.1, 0.9, 0.1));
      // wind-swept cloth scrap / glowing old rune basin
      const basin = msh(gCyl8(k), ruinLight, 0, 0.36, 0, 0.5, 0.16, 0.5);
      g.add(basin);
      const glow = msh(gOcta(k), k.hdr('ruinRune', PALETTE.violet, 1.8), 0, 0.5, 0, 0.3, 0.16, 0.3);
      glow.castShadow = false;
      g.add(glow);
      addGroundGlow(k, g, 0, 0.2, 2.6, 'ruinVioletGlow', PALETTE.violet, 0.38, 0.245);
      g.add(msh(gSphereLow(k), moss, -0.6, 1.76, -0.2, 0.44, 0.16, 0.4));
      g.add(msh(gSphereLow(k), moss, 0.4, 0.32, 0.62, 0.5, 0.18, 0.4));
      g.add(shadowDisc(k, 1.3, 0.42));
      break;
    }
    case 'mushroom': {
      const stem = k.cel('mushStem', { color: PALETTE.bone, rimColor: '#E8E0FF', rimStrength: 0.22 });
      const capA = k.hdr('mushCapA', '#9A6BFF', 1.75);
      const capB = k.hdr('mushCapB', '#5FE6FF', 1.6);
      const clusters: [number, number, number, number][] = [
        [0, 0, 0.36, 0],
        [0.24, 0.12, 0.26, 1],
        [-0.2, 0.16, 0.22, 0],
        [0.04, -0.22, 0.2, 1],
      ];
      for (const [mx, mz, mh, kind] of clusters) {
        g.add(msh(gCyl6(k), stem, mx, mh * 0.42, mz, 0.08, mh * 0.85, 0.08));
        const cap = msh(gCone6(k), kind === 0 ? capA : capB, mx, mh * 0.86, mz, mh * 0.9, mh * 0.52, mh * 0.9);
        cap.castShadow = false;
        g.add(cap);
      }
      addGroundGlow(k, g, 0, 0, 1.0, 'mushGlowA', '#8A6BFF', 0.45, 0.03);
      g.add(shadowDisc(k, 0.3, 0.3));
      break;
    }
    case 'grave': {
      const grave = k.cel('propGrave', { color: '#3E4359', rimColor: '#B8C8FF', rimStrength: 0.28, pattern: 'stone', patternScale: 1.8 });
      const dirt = k.cel('campDirt', { color: '#2C2629', rimColor: '#8C7A6A', rimStrength: 0.12 });
      g.add(msh(gBox(k), dirt, 0, 0.08, 0.28, 0.72, 0.16, 0.7, 0, 0, 0));
      g.add(msh(gBox(k), grave, 0, 0.48, -0.16, 0.52, 0.74, 0.14, -0.08, 0, 0.04));
      g.add(msh(gCyl12(k), grave, 0, 0.86, -0.16, 0.52, 0.14, 0.15, Math.PI / 2, -0.08, 0));
      g.add(msh(gBox(k), grave, 0, 0.5, -0.33, 0.46, 0.08, 0.12, 0.26));
      // tiny grave candle / flower
      const candle = msh(gBox(k), k.hdr('villageLantern', PALETTE.villageWarm, HDR.village * 1.15), 0.2, 0.22, 0.36, 0.08, 0.15, 0.08);
      candle.castShadow = false;
      g.add(candle);
      g.add(shadowDisc(k, 0.44, 0.4));
      break;
    }
    case 'stump': {
      const bark = k.cel('propTrunk', { color: PALETTE.trunk, rimColor: '#8FA8D8', rimStrength: 0.2, pattern: 'wood', patternScale: 2.0 });
      const cut = k.cel('propCut', { color: '#9A7B5A', rimColor: '#FFE0B0', rimStrength: 0.22 });
      g.add(msh(gCyl8(k), bark, 0, 0.26, 0, 0.64, 0.52, 0.6, 0.05, 0, 0.05));
      g.add(msh(gCyl8(k), cut, 0, 0.53, 0, 0.56, 0.05, 0.52, 0.05, 0, 0.05));
      addLimb(k, g, bark, 0.22, 0.16, 0.05, 0.55, 0.06, 0.26, 0.16);
      addLimb(k, g, bark, -0.2, 0.14, -0.08, -0.48, 0.05, -0.3, 0.14);
      const cap = msh(gSphereLow(k), k.cel('propMoss', { color: PALETTE.moss, rimColor: '#A8E0B8', rimStrength: 0.2 }), 0.2, 0.58, 0.08, 0.3, 0.1, 0.28);
      g.add(cap);
      g.add(shadowDisc(k, 0.46, 0.42));
      break;
    }
    case 'bush': {
      const bushA = k.cel('propPine', { color: PALETTE.pine, rimColor: '#8FB4D8', rimStrength: 0.26 });
      const bushB = k.cel('propMoss', { color: PALETTE.moss, rimColor: '#A8E0B8', rimStrength: 0.2 });
      g.add(msh(gSphereLow(k), bushA, 0, 0.34, 0, 0.86, 0.66, 0.86));
      g.add(msh(gSphereLow(k), bushB, 0.34, 0.28, 0.16, 0.62, 0.52, 0.62));
      g.add(msh(gSphereLow(k), bushA, -0.32, 0.26, -0.14, 0.58, 0.48, 0.58));
      if (h1 > 0.45) {
        for (let i = 0; i < 3; i++) {
          const b = msh(gOcta(k), k.hdr('berry', '#FF4A7A', 1.7), -0.2 + i * 0.24, 0.54 - (i % 2) * 0.14, 0.34 + (i % 2) * 0.1, 0.07, 0.07, 0.07);
          b.castShadow = false;
          g.add(b);
        }
      }
      g.add(shadowDisc(k, 0.56, 0.4));
      break;
    }
    /* ---------------- Studio Edition prop dioramas ---------------- */
    case 'well': {
      const st = propStone(k), stl = propStoneLight(k), wd = propWood(k), wdL = propWoodLight(k), ir = propIron(k), moss = propMoss(k);
      const v = ((varIdx % 2) + 2) % 2;
      g.add(msh(k.geo('well_wall', () => new THREE.CylinderGeometry(0.52, 0.58, 0.56, 10)), st, 0, 0.28, 0));
      g.add(msh(propRing(k, 0.5, 0.07, 6, 18), stl, 0, 0.58, 0));
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + 0.3;
        g.add(msh(gBox(k), stl, Math.cos(a) * 0.5, 0.6, Math.sin(a) * 0.5, 0.24, 0.1, 0.18, 0, -a, 0));
      }
      const water = msh(k.geo('well_water', () => new THREE.CircleGeometry(0.46, 16).rotateX(-Math.PI / 2)), k.hdr('wellWater', '#2A78B8', 1.35), 0, 0.605, 0);
      water.castShadow = false;
      g.add(water);
      for (const s of [-1, 1]) g.add(msh(gBox(k), wd, s * 0.46, 0.98, 0, 0.1, 1.05, 0.1));
      g.add(msh(gBox(k), wdL, 0, 1.52, 0, 1.12, 0.09, 0.1));
      g.add(msh(gCyl8(k), wd, 0, 1.42, 0, 0.11, 0.86, 0.11, 0, 0, Math.PI / 2));
      const roofMat = v === 1 ? k.cel('propRoofRed', { color: '#5A2E2E', rimColor: '#FFB080', rimStrength: 0.24, pattern: 'stone', patternScale: 1.4 }) : propSlate(k);
      g.add(msh(k.geo('well_roof', () => createPrismGeometry(1.34, 0.44, 1.0)), roofMat, 0, 1.56, 0));
      g.add(msh(gBox(k), wd, 0, 2.02, 0, 0.09, 0.08, 1.08));
      g.add(msh(gBox(k), ir, 0.5, 1.42, 0.1, 0.04, 0.3, 0.05));
      g.add(msh(gCyl6(k), wd, 0.5, 1.56, 0.18, 0.06, 0.2, 0.06, 0, 0, Math.PI / 2));
      g.add(msh(gBox(k), propRope(k), 0, 1.08, 0, 0.028, 0.6, 0.028));
      g.add(msh(k.geo('well_bucket', () => new THREE.CylinderGeometry(0.14, 0.11, 0.22, 8)), wdL, 0, 0.74, 0));
      g.add(msh(propRing(k, 0.143, 0.02, 5, 12), ir, 0, 0.81, 0));
      g.add(msh(propRing(k, 0.118, 0.02, 5, 12), ir, 0, 0.7, 0));
      g.add(msh(gBox(k), ir, 0, 0.86, 0, 0.2, 0.025, 0.025, 0, 0, 0.4));
      g.add(msh(gSphereLow(k), moss, -0.3, 0.6, 0.3, 0.36, 0.12, 0.3));
      g.add(msh(gOcta(k), k.hdr('goldTip', PALETTE.gold, HDR.gold), 0, 2.14, 0.5, 0.1, 0.16, 0.1));
      if (v === 1) g.add(msh(k.geo('well_bucket', () => new THREE.CylinderGeometry(0.14, 0.11, 0.22, 8)), wdL, 0.62, 0.12, 0.34, 1.6, 1.2, 1.6));
      g.add(shadowDisc(k, 0.86, 0.46));
      break;
    }
    case 'cart': {
      const wd = propWood(k), wdL = propWoodLight(k), wdD = propWoodDark(k), ir = propIron(k), gold = propGold(k);
      const hay = propHay(k), rope = propRope(k);
      const v = ((varIdx % 2) + 2) % 2;
      const bed = new THREE.Group();
      bed.position.set(0, 0.62, 0);
      bed.rotation.z = v === 1 ? -0.14 : 0.02;
      bed.add(msh(gBox(k), wd, 0, 0, 0, 0.86, 0.08, 1.3));
      for (const s of [-1, 1]) {
        bed.add(msh(gBox(k), wdL, s * 0.43, 0.16, 0, 0.07, 0.34, 1.26));
        bed.add(msh(gBox(k), wdD, s * 0.43, 0.34, 0, 0.1, 0.07, 1.34));
        for (let i = -1; i <= 1; i++) bed.add(msh(gBox(k), wdD, s * 0.45, 0.2, i * 0.44, 0.06, 0.36, 0.08));
      }
      bed.add(msh(gBox(k), wdL, 0, 0.2, -0.64, 0.86, 0.4, 0.07));
      for (const s of [-1, 1]) bed.add(msh(gBox(k), wd, s * 0.34, 0.1, 0.92, 0.08, 0.08, 0.72, 0.12, 0, 0));
      bed.add(msh(gCyl6(k), wdD, 0, 0.16, 1.26, 0.09, 0.72, 0.09, 0, 0, Math.PI / 2));
      if (v === 0) {
        bed.add(msh(gSphereLow(k), hay, -0.14, 0.38, -0.16, 0.56, 0.46, 0.62));
        bed.add(msh(gSphereLow(k), hay, 0.16, 0.36, 0.28, 0.46, 0.4, 0.5));
        bed.add(msh(gBox(k), rope, -0.1, 0.4, -0.1, 0.72, 0.05, 0.9));
      } else {
        bed.add(msh(gCyl8(k), wdL, -0.16, 0.34, -0.24, 0.42, 0.5, 0.42));
        bed.add(msh(propRing(k, 0.215, 0.028, 5, 14), ir, -0.16, 0.48, -0.24));
        bed.add(msh(gBox(k), wdL, 0.18, 0.28, 0.24, 0.36, 0.36, 0.36, 0, 0.4, 0));
        bed.add(msh(gBox(k), wdD, 0.18, 0.28, 0.24, 0.38, 0.07, 0.38, 0, 0.4, 0));
      }
      g.add(bed);
      addSpokedWheel(k, g, 0.5, 0.36, 0.08, 0.34, wdD, wdL, ir, 'x');
      addSpokedWheel(k, g, -0.5, 0.36, 0.08, 0.34, wdD, wdL, ir, 'x');
      if (v === 1) {
        const spare = addSpokedWheel(k, g, -0.78, 0.34, -0.42, 0.32, wdD, wdL, ir, 'z');
        spare.rotation.set(0.25, 0.9, 0);
      } else {
        g.add(msh(gBox(k), wd, 0.3, 0.24, 0.62, 0.08, 0.08, 0.5, 0.4, 0, 0.2));
      }
      g.add(msh(gOcta(k), gold, 0, 0.5, -0.7, 0.12, 0.16, 0.08));
      g.add(shadowDisc(k, 0.95, 0.46));
      break;
    }
    case 'barrel': {
      const wd = propWood(k), wdL = propWoodLight(k), wdD = propWoodDark(k), ir = propIron(k);
      const v = ((varIdx % 2) + 2) % 2;
      const barrelGeo = k.geo('prop_barrel', () => new THREE.CylinderGeometry(0.3, 0.27, 0.62, 10));
      const addBarrel = (bxx: number, bzz: number, sz: number, tilt = 0): void => {
        const b = new THREE.Group();
        b.position.set(bxx, 0.02, bzz);
        b.rotation.z = tilt;
        b.add(msh(barrelGeo, wd, 0, 0.31 * sz, 0, sz, sz, sz));
        b.add(msh(propRing(k, 0.305, 0.028, 5, 14), ir, 0, 0.14 * sz, 0, sz, sz, sz));
        b.add(msh(propRing(k, 0.305, 0.028, 5, 14), ir, 0, 0.48 * sz, 0, sz, sz, sz));
        b.add(msh(gCyl12(k), wdL, 0, 0.62 * sz + 0.008, 0, 0.54 * sz, 0.025 * sz, 0.54 * sz));
        b.add(msh(gCyl8(k), wdD, 0, 0.5 * sz, 0.3 * sz + 0.002, 0.07 * sz, 0.13 * sz, 0.035));
        g.add(b);
      };
      addBarrel(0.02, 0, 1.05, 0.02);
      if (v === 0) {
        addBarrel(0.4, -0.26, 0.8, 0.04);
        g.add(msh(gBox(k), wd, -0.42, 0.15, 0.16, 0.34, 0.3, 0.34, 0, 0.4, 0));
        g.add(msh(gBox(k), wdD, -0.42, 0.15, 0.16, 0.36, 0.06, 0.36, 0, 0.4, 0));
      } else {
        addBarrel(-0.4, -0.2, 0.86, -0.03);
        addBarrel(0.32, 0.26, 0.7, 0.05);
        g.add(msh(gBox(k), propRope(k), 0.02, 0.68, 0, 0.62, 0.035, 0.62, 0, 0.5, 0));
      }
      g.add(shadowDisc(k, 0.7, 0.45));
      break;
    }
    case 'crate': {
      const wd = propWood(k), wdL = propWoodLight(k), wdD = propWoodDark(k), ir = propIron(k);
      const v = ((varIdx % 2) + 2) % 2;
      const addCrate = (cx: number, cy: number, cz: number, cs: number, ry: number, tilt = 0): void => {
        const c = new THREE.Group();
        c.position.set(cx, cy, cz);
        c.rotation.set(tilt, ry, tilt * 0.5);
        c.add(msh(gBox(k), wdL, 0, 0.5 * cs, 0, cs, cs, cs));
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) c.add(msh(gBox(k), wdD, sx * cs * 0.5, 0.5 * cs, sz * cs * 0.5, cs * 0.1, cs * 1.02, cs * 0.1));
        c.add(msh(gBox(k), wd, 0, 0.5 * cs, cs * 0.51, cs * 0.95, cs * 0.12, cs * 0.05, 0, 0, 0.72));
        c.add(msh(gBox(k), wd, 0, 0.5 * cs, cs * 0.51, cs * 0.95, cs * 0.12, cs * 0.05, 0, 0, -0.72));
        c.add(msh(gBox(k), wd, 0, 0.5 * cs, -cs * 0.51, cs * 0.95, cs * 0.12, cs * 0.05, 0, 0, 0.72));
        c.add(msh(gBox(k), wdD, 0, cs, 0, cs * 1.04, cs * 0.06, cs * 0.14));
        c.add(msh(gBox(k), wdD, 0, cs, 0, cs * 0.14, cs * 0.06, cs * 1.04));
        c.add(msh(gBox(k), ir, 0, 0.86 * cs, cs * 0.53, cs * 0.16, cs * 0.14, cs * 0.04));
        g.add(c);
      };
      addCrate(0, 0, 0, 0.62, 0.1);
      if (v === 0) {
        addCrate(0.34, 0, 0.26, 0.42, -0.35);
        addCrate(-0.04, 0.63, 0.02, 0.46, 0.5, 0.04);
      } else {
        addCrate(-0.36, 0, -0.22, 0.5, 0.3);
        // slouched grain sack tied with rope
        g.add(msh(gSphereLow(k), propClothCream(k), 0.02, 0.86, 0.02, 0.44, 0.34, 0.42));
        g.add(msh(gCone6(k), propClothCream(k), 0.02, 1.04, 0.02, 0.16, 0.18, 0.16));
        g.add(msh(propRing(k, 0.085, 0.018, 5, 12), propRope(k), 0.02, 0.99, 0.02));
      }
      g.add(shadowDisc(k, 0.66, 0.44));
      break;
    }
    case 'fence': {
      const wd = propWood(k), wdL = propWoodLight(k), wdD = propWoodDark(k), ir = propIron(k);
      const v = ((varIdx % 2) + 2) % 2;
      const postGeo = k.geo('fence_post', () => new THREE.CylinderGeometry(0.055, 0.07, 0.86, 5));
      for (let i = -1; i <= 1; i++) {
        const lean = v === 1 && i === 1 ? 0.32 : i === 0 ? 0.03 : 0.05;
        const px = i * 0.62;
        g.add(msh(postGeo, wdD, px, 0.43, 0, 1, 1, 1, lean * 0.3, 0, -lean));
        g.add(msh(gCone6(k), wdL, px + lean * 0.3, 0.87, 0, 0.15, 0.13, 0.15, 0, 0, -lean));
      }
      if (v === 0) {
        for (const y of [0.3, 0.62]) {
          g.add(msh(gBox(k), wd, 0, y, 0.045, 1.42, 0.08, 0.055, 0, 0, 0.015));
          g.add(msh(gBox(k), wdL, 0.02, y, -0.045, 1.38, 0.075, 0.05, 0, 0, -0.01));
        }
      } else {
        g.add(msh(gBox(k), wd, -0.2, 0.32, 0.045, 1.02, 0.08, 0.055, 0, 0, 0.02));
        g.add(msh(gBox(k), wdL, -0.26, 0.62, -0.04, 0.9, 0.075, 0.05, 0, 0, -0.08));
        g.add(msh(gBox(k), wd, 0.74, 0.2, 0.34, 0.95, 0.08, 0.055, 0.1, 0.5, -0.2));
        g.add(msh(propRing(k, 0.085, 0.015, 5, 12), ir, 0.62, 0.52, 0, 1, 1, 1, 0, 0, 0));
      }
      g.add(msh(propRing(k, 0.086, 0.014, 5, 12), ir, -0.62, 0.58, 0));
      g.add(shadowDisc(k, 0.72, 0.3));
      break;
    }
    case 'statue': {
      const st = propStone(k), stl = propStoneLight(k), moss = propMoss(k), gold = propGold(k);
      const v = ((varIdx % 2) + 2) % 2;
      g.add(msh(gBox(k), st, 0, 0.09, 0, 0.86, 0.18, 0.86));
      g.add(msh(gBox(k), stl, 0, 0.23, 0, 0.72, 0.1, 0.72));
      g.add(msh(gBox(k), st, 0, 0.52, 0, 0.56, 0.5, 0.56));
      g.add(msh(gBox(k), stl, 0, 0.8, 0, 0.68, 0.1, 0.68));
      g.add(msh(gBox(k), stl, 0, 0.54, 0.29, 0.34, 0.2, 0.04));
      g.add(msh(gOcta(k), k.hdr('statueRune', PALETTE.gold, HDR.gold), 0, 0.54, 0.32, 0.09, 0.13, 0.05));
      // robed figure with sword point-down
      g.add(msh(k.geo('statue_robe', () => new THREE.CylinderGeometry(0.16, 0.32, 0.92, 7)), st, 0, 1.3, 0));
      g.add(msh(gCyl8(k), stl, 0, 1.06, 0, 0.62, 0.06, 0.62));
      g.add(msh(gSphere(k), st, 0, 1.72, 0, 0.5, 0.22, 0.36));
      g.add(msh(gSphere(k), st, 0, 1.94, 0.02, 0.28, 0.3, 0.28));
      g.add(msh(gCone6(k), st, 0, 2.08, -0.03, 0.34, 0.34, 0.36, -0.2));
      g.add(msh(gBox(k), st, -0.3, 1.62, 0.08, 0.13, 0.46, 0.15, 0.4, 0, 0.22));
      g.add(msh(gBox(k), st, 0.3, 1.62, 0.08, 0.13, 0.46, 0.15, 0.4, 0, -0.22));
      g.add(msh(gBox(k), stl, 0, 1.14, 0.25, 0.07, 0.9, 0.04, 0.06));
      g.add(msh(gBox(k), stl, 0, 1.02, 0.28, 0.28, 0.06, 0.07, 0.06));
      g.add(msh(gOcta(k), stl, 0, 1.62, 0.2, 0.13, 0.13, 0.1));
      if (v === 1) {
        for (const s of [-1, 1]) {
          g.add(msh(k.geo('statue_wing', () => new THREE.ConeGeometry(0.5, 1, 3)), st, s * 0.42, 1.92, -0.16, 0.78, 0.86, 0.07, 0.1, 0.2 * s, -s * 1.05));
          g.add(msh(k.geo('statue_wing', () => new THREE.ConeGeometry(0.5, 1, 3)), stl, s * 0.34, 1.68, -0.15, 0.5, 0.55, 0.06, 0.1, 0.2 * s, -s * 1.25));
        }
        g.add(msh(gCone6(k), st, -0.12, 2.12, 0, 0.07, 0.2, 0.07, 0, 0, 0.35));
        g.add(msh(gCone6(k), st, 0.12, 2.12, 0, 0.07, 0.2, 0.07, 0, 0, -0.35));
      } else {
        g.add(msh(propRingV(k, 0.22, 0.035, 5, 16), gold, 0, 2.04, -0.14));
      }
      g.add(msh(gSphereLow(k), moss, -0.26, 0.86, 0.22, 0.34, 0.1, 0.28));
      g.add(msh(gCyl8(k), propClothCream(k), 0.28, 0.92, 0.24, 0.6, 0.16, 0.6));
      const candle = msh(gOcta(k), hdrWarm(k), 0.28, 1.04, 0.24, 0.075, 0.12, 0.075);
      candle.castShadow = false;
      g.add(candle);
      addGroundGlow(k, g, 0, 0.2, 1.3, 'propCandleGlow', PALETTE.villageWarm, 0.42, 0.035);
      g.userData.emitters = [{ kind: 'holy', pos: new THREE.Vector3(0.26, 2.05, 0.08) }];
      g.add(shadowDisc(k, 0.72, 0.46));
      break;
    }
    case 'fountain': {
      const st = propStone(k), stl = propStoneLight(k), gold = propGold(k);
      const v = ((varIdx % 2) + 2) % 2;
      const waterCol = v === 1 ? '#FF8A5A' : '#4FD8FF';
      const waterHdr = k.hdr(`fountainWater_${v}`, waterCol, 1.85);
      const waterCore = k.hdr(`fountainWaterCore_${v}`, v === 1 ? '#FFE0A8' : '#C8F4FF', 2.3);
      g.add(msh(gCyl8(k), st, 0, 0.08, 0, 2.2, 0.16, 2.2, 0, Math.PI / 8));
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        g.add(msh(gBox(k), i % 2 === 0 ? st : stl, Math.cos(a) * 0.84, 0.36, Math.sin(a) * 0.84, 0.68, 0.42, 0.24, 0, -(a + Math.PI / 2), 0));
      }
      const water = msh(k.geo('fountain_water', () => new THREE.CircleGeometry(0.82, 24).rotateX(-Math.PI / 2)), waterHdr, 0, 0.5, 0);
      water.castShadow = false;
      g.add(water);
      g.add(msh(propRing(k, 0.32, 0.045, 5, 20), waterCore, 0, 0.52, 0));
      g.add(msh(propRing(k, 0.88, 0.075, 6, 26), stl, 0, 0.58, 0));
      g.add(msh(gCyl8(k), stl, 0, 0.96, 0, 0.34, 0.9, 0.34));
      g.add(msh(gCyl8(k), st, 0, 0.74, 0, 0.56, 0.12, 0.56));
      g.add(msh(k.geo('fountain_bowl', () => new THREE.CylinderGeometry(0.52, 0.24, 0.26, 10)), st, 0, 1.46, 0));
      g.add(msh(propRing(k, 0.5, 0.055, 5, 22), stl, 0, 1.58, 0));
      const upperWater = msh(k.geo('fountain_waterUpper', () => new THREE.CircleGeometry(0.44, 18).rotateX(-Math.PI / 2)), waterHdr, 0, 1.62, 0);
      upperWater.castShadow = false;
      g.add(upperWater);
      g.add(msh(gCyl8(k), stl, 0, 1.86, 0, 0.2, 0.46, 0.2));
      g.add(msh(gCyl8(k), gold, 0, 2.14, 0, 0.3, 0.07, 0.3));
      const finial = msh(gOcta(k), waterCore, 0, 2.3, 0, 0.16, 0.24, 0.16);
      finial.castShadow = false;
      g.add(finial);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const stream = msh(gBox(k), waterHdr, Math.cos(a) * 0.66, 1.34, Math.sin(a) * 0.66, 0.04, 0.04, 0.66, 0.95, Math.PI / 2 - a, 0);
        stream.castShadow = false;
        g.add(stream);
        const splash = msh(gOcta(k), waterCore, Math.cos(a) * 0.68, 0.56, Math.sin(a) * 0.68, 0.1, 0.1, 0.1);
        splash.castShadow = false;
        g.add(splash);
      }
      if (v === 0) {
        for (const [lx, lz] of [[-0.36, 0.3], [0.3, -0.36], [-0.1, -0.42]] as [number, number][]) g.add(msh(gCyl8(k), propMoss(k), lx, 0.515, lz, 0.2, 0.02, 0.2));
      }
      addGroundGlow(k, g, 0, 0.1, 2.3, `propFountainGlow_${v}`, waterCol, 0.62, 0.04);
      g.userData.emitters = [{ kind: 'mistVent', pos: new THREE.Vector3(0, 1.8, 0) }];
      g.add(shadowDisc(k, 1.15, 0.45));
      break;
    }
    case 'stall': {
      const wd = propWood(k), wdL = propWoodLight(k), wdD = propWoodDark(k), gold = propGold(k);
      const v = ((varIdx % 2) + 2) % 2;
      const clothA = v === 1 ? k.cel('propClothTeal', { color: '#2E6A66', rimColor: '#9AE8DC', rimStrength: 0.26 }) : propCloth(k);
      const clothB = propClothCream(k);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const ph = sz > 0 ? 1.72 : 1.94;
        g.add(msh(gCyl6(k), wdD, sx * 0.72, ph / 2, sz * 0.46, 0.11, ph, 0.11));
      }
      g.add(msh(gBox(k), wdL, 0, 0.78, 0.28, 1.5, 0.09, 0.52));
      g.add(msh(gBox(k), wd, 0, 0.42, 0.5, 1.42, 0.66, 0.07));
      for (let i = -2; i <= 2; i++) g.add(msh(gBox(k), wdD, i * 0.28, 0.42, 0.54, 0.04, 0.66, 0.03));
      g.add(msh(gBox(k), clothA, 0, 0.86, 0.34, 0.62, 0.035, 0.56, 0.02, 0, 0));
      // loaves, fruit box, bottles, cheese wheel
      for (const [gx, gz, gr] of [[-0.52, 0.26, 0.1], [-0.36, 0.36, 0.085], [-0.48, 0.42, 0.075]] as [number, number, number][]) {
        g.add(msh(gSphereLow(k), k.cel('propBread', { color: '#B97A3A', rimColor: '#FFD9A0', rimStrength: 0.26 }), gx, 0.88 + gr * 0.6, gz, gr * 2.2, gr * 1.5, gr * 1.7));
      }
      g.add(msh(gBox(k), wd, 0.14, 0.9, 0.28, 0.34, 0.14, 0.28));
      for (let i = 0; i < 4; i++) {
        const fr = msh(gSphereLow(k), i % 2 === 0 ? k.hdr('propFruitA', '#FF7A2A', 1.7) : k.hdr('propFruitB', '#C4283C', 1.7), 0.04 + (i % 2) * 0.18, 0.99, 0.22 + (i > 1 ? 0.1 : 0), 0.12, 0.13, 0.12);
        fr.castShadow = false;
        g.add(fr);
      }
      g.add(msh(gCyl8(k), gold, 0.56, 0.9, 0.3, 0.3, 0.14, 0.3));
      g.add(msh(gCyl8(k), gold, 0.56, 1.0, 0.36, 0.2, 0.07, 0.2));
      const glass = k.cel('propGlassGreen', { color: '#2E7A5A', rimColor: '#B0FFD8', rimStrength: 0.4 });
      for (const [bx2, bz2, bh] of [[-0.14, 0.16, 0.24], [0.02, 0.42, 0.2], [-0.1, 0.44, 0.18]] as [number, number, number][]) {
        g.add(msh(gCyl6(k), glass, bx2, 0.88 + bh / 2, bz2, 0.07, bh, 0.07));
        g.add(msh(gCyl6(k), glass, bx2, 0.88 + bh + 0.04, bz2, 0.035, 0.1, 0.035));
      }
      // striped awning with scalloped valance
      const awning = new THREE.Group();
      awning.position.set(0, 1.86, 0.02);
      awning.rotation.x = 0.22;
      for (let i = 0; i < 6; i++) {
        awning.add(msh(gBox(k), i % 2 === 0 ? clothA : clothB, -0.625 + i * 0.25, 0, 0, 0.25, 0.05, 1.24));
        awning.add(msh(gCone6(k), i % 2 === 0 ? clothA : clothB, -0.625 + i * 0.25, -0.07, 0.6, 0.24, 0.16, 0.05, Math.PI));
      }
      g.add(awning);
      // hanging lantern + sign board
      g.add(msh(gBox(k), wdD, 0.46, 1.74, 0.48, 0.03, 0.2, 0.03));
      const lamp = msh(gOcta(k), hdrWarm(k), 0.46, 1.56, 0.48, 0.24, 0.34, 0.24);
      lamp.castShadow = false;
      g.add(lamp);
      g.add(msh(gBox(k), wdL, -0.46, 1.62, 0.5, 0.46, 0.28, 0.05));
      g.add(msh(gOcta(k), gold, -0.46, 1.62, 0.53, 0.14, 0.18, 0.05));
      addGroundGlow(k, g, 0.2, 0.4, 2.1, 'propStallGlow', PALETTE.villageWarm, 0.55, 0.035);
      g.userData.emitters = [{ kind: 'lantern', pos: new THREE.Vector3(0.46, 1.56, 0.48) }];
      g.add(shadowDisc(k, 1.0, 0.42));
      break;
    }
    case 'haystack': {
      const hay = propHay(k), wd = propWood(k), wdL = propWoodLight(k), ir = propIron(k), rope = propRope(k);
      const hayD = k.cel('propHayDark', { color: '#86642C', rimColor: '#FFD080', rimStrength: 0.2 });
      const v = ((varIdx % 2) + 2) % 2;
      if (v === 0) {
        g.add(msh(k.geo('hay_rick', () => new THREE.CylinderGeometry(0.5, 0.72, 0.62, 9)), hay, 0, 0.31, 0));
        g.add(msh(k.geo('hay_cone', () => new THREE.ConeGeometry(0.86, 1.05, 9)), hay, 0, 1.05, 0));
        g.add(msh(gCyl8(k), hayD, 0, 0.32, 0, 1.46, 0.06, 1.46));
        g.add(msh(gSphereLow(k), hayD, 0.1, 0.7, 0.42, 0.6, 0.22, 0.3));
        g.add(msh(gCone6(k), hayD, 0.02, 1.6, 0.02, 0.24, 0.3, 0.24, 0.2, 0, 0.15));
        // pitchfork leaning against the stack
        addLimb(k, g, wd, 0.74, 0.02, 0.26, 0.58, 1.32, 0.12, 0.085);
        g.add(msh(gBox(k), ir, 0.575, 1.38, 0.11, 0.3, 0.045, 0.045, 0, 0.3, 0.1));
        for (const tx of [-0.12, 0, 0.12]) g.add(msh(gBox(k), ir, 0.575 + tx * 0.95, 1.47, 0.11 + tx * 0.32, 0.035, 0.2, 0.035, 0, 0.3, 0.1));
      } else {
        const bale = (bx: number, by: number, bz: number, ry: number): void => {
          g.add(msh(gBox(k), hay, bx, by + 0.21, bz, 0.8, 0.42, 0.52, 0, ry, 0));
          g.add(msh(gBox(k), rope, bx, by + 0.21, bz, 0.06, 0.44, 0.54, 0, ry, 0));
          g.add(msh(gBox(k), hayD, bx, by + 0.41, bz, 0.82, 0.035, 0.54, 0, ry, 0));
        };
        bale(-0.34, 0, 0, 0.12);
        bale(0.44, 0, 0.06, -0.1);
        bale(0.04, 0.43, 0.02, 0.32);
        addLimb(k, g, wd, -0.84, 0.02, 0.3, -0.64, 1.2, 0.14, 0.085);
        g.add(msh(gBox(k), ir, -0.63, 1.26, 0.13, 0.28, 0.045, 0.045, 0, 0.3, 0.1));
      }
      g.add(msh(gCyl8(k), wd, v === 0 ? 0.82 : -0.86, 0.09, v === 0 ? -0.22 : 0.34, 0.32, 0.18, 0.32));
      g.add(msh(gCyl8(k), wdL, v === 0 ? 0.82 : -0.86, 0.185, v === 0 ? -0.22 : 0.34, 0.28, 0.025, 0.28));
      g.add(shadowDisc(k, 0.95, 0.42));
      break;
    }
    case 'signpost': {
      const wd = propWood(k), wdL = propWoodLight(k), wdD = propWoodDark(k), gold = propGold(k), ir = propIron(k);
      const v = ((varIdx % 2) + 2) % 2;
      g.add(msh(gCyl6(k), wdD, 0, 0.95, 0, 0.13, 1.9, 0.13));
      g.add(msh(gCone6(k), wdL, 0, 1.95, 0, 0.18, 0.2, 0.18));
      g.add(msh(gSphereLow(k), propStone(k), 0.06, 0.07, 0.06, 0.4, 0.18, 0.36));
      const board = (bx: number, by: number, bz: number, ry: number, len: number, mat: THREE.Material): void => {
        g.add(msh(gBox(k), mat, bx, by, bz, len, 0.2, 0.06, 0, ry, 0));
        g.add(msh(gCone4(k), mat, bx + Math.cos(ry) * len * 0.5, by, bz - Math.sin(ry) * len * 0.5, 0.25, 0.27, 0.06, 0, ry, -Math.PI / 2));
        g.add(msh(gBox(k), gold, bx - Math.cos(ry) * len * 0.2, by, bz + Math.sin(ry) * len * 0.2 + 0.036, len * 0.36, 0.05, 0.02, 0, ry, 0));
      };
      board(0.28, 1.56, 0.02, 0.25, 0.7, wdL);
      board(-0.24, 1.3, 0.03, Math.PI - 0.35, 0.64, wd);
      if (v === 1) {
        board(0.2, 1.06, 0.04, -0.2, 0.6, wdL);
        g.add(msh(gBox(k), ir, 0.2, 1.86, 0.06, 0.04, 0.04, 0.4));
        g.add(msh(gBox(k), ir, 0.2, 1.76, 0.25, 0.025, 0.18, 0.025));
        g.add(msh(gCone6(k), ir, 0.2, 1.66, 0.25, 0.24, 0.13, 0.24));
        const lamp = msh(gOcta(k), hdrWarm(k), 0.2, 1.52, 0.25, 0.2, 0.28, 0.2);
        lamp.castShadow = false;
        g.add(lamp);
        g.add(msh(gBox(k), ir, 0.2, 1.36, 0.25, 0.12, 0.045, 0.12));
        addGroundGlow(k, g, 0.2, 0.15, 1.7, 'propSignGlow', PALETTE.villageWarm, 0.55, 0.032);
        g.userData.emitters = [{ kind: 'lantern', pos: new THREE.Vector3(0.2, 1.55, 0.25) }];
      } else {
        g.add(msh(gBox(k), propRope(k), 0.4, 1.86, 0.02, 0.02, 0.14, 0.02));
        const charm = msh(gOcta(k), k.hdr('propCharm', PALETTE.violet, 1.9), 0.4, 1.76, 0.02, 0.09, 0.13, 0.06);
        charm.castShadow = false;
        g.add(charm);
      }
      g.add(shadowDisc(k, 0.34, 0.36));
      break;
    }
    case 'crystal': {
      const v = ((varIdx % 3) + 3) % 3;
      const cols: [string, string][] = [['#9A6BFF', '#3E7BFF'], ['#4FE8FF', '#3E7BFF'], ['#FF3E6A', '#FFB347']];
      const cA = cols[v][0], cB = cols[v][1];
      const gemA = k.hdr(`propCrystalA_${v}`, cA, 2.5);
      const gemB = k.hdr(`propCrystalB_${v}`, cB, 2.2);
      const rock = propStone(k), rockL = propStoneLight(k), moss = propMoss(k);
      g.add(msh(k.geo('crystal_rockBase', () => new THREE.DodecahedronGeometry(0.5, 0)), rock, 0, 0.14, 0, 1.1, 0.42, 1.0, 0.2, h1 * 2, 0.1));
      g.add(msh(gSphereLow(k), rockL, 0.36, 0.12, 0.24, 0.46, 0.3, 0.42));
      g.add(msh(gSphereLow(k), rockL, -0.34, 0.1, -0.24, 0.42, 0.26, 0.4));
      const shards: [number, number, number, number, number, number, number][] = [
        [0, 0.72, 0, 0.34, 1.15, 0.34, 0.08],
        [-0.28, 0.46, 0.1, 0.22, 0.72, 0.22, 0.5],
        [0.26, 0.42, 0.16, 0.2, 0.62, 0.2, -0.62],
        [0.12, 0.4, -0.26, 0.18, 0.56, 0.18, 0.28],
        [-0.14, 0.34, -0.2, 0.15, 0.48, 0.15, -0.3],
        [0.34, 0.3, -0.1, 0.12, 0.36, 0.12, 0.9],
      ];
      shards.forEach(([sx, sy, sz, w, h, d, rz], i) => {
        const m = msh(gOcta(k), i % 3 === 0 ? gemB : gemA, sx, sy, sz, w, h, d, 0.08 * ((i % 3) - 1), i * 0.7, rz);
        m.castShadow = false;
        g.add(m);
      });
      const floatShard = msh(gOcta(k), gemB, 0.1, 1.5, 0.06, 0.13, 0.24, 0.13, 0.2, 0.5, 0.3);
      floatShard.castShadow = false;
      g.add(floatShard);
      g.add(msh(gSphereLow(k), moss, -0.36, 0.2, 0.3, 0.3, 0.1, 0.26));
      addGroundGlow(k, g, 0, 0.1, 2.0, `propCrystalGlow_${v}`, cA, 0.6, 0.036);
      g.userData.emitters = [{ kind: 'crystal', pos: new THREE.Vector3(0, 1.0, 0) }];
      g.add(shadowDisc(k, 0.62, 0.4));
      break;
    }
    case 'brazier': {
      const ir = propIron(k), gold = propGold(k), stl = propStoneLight(k), st = propStone(k);
      const v = ((varIdx % 2) + 2) % 2;
      const flame = v === 1 ? hdrHoly(k) : hdrTorch(k);
      const flameCore = v === 1 ? hdrWhite(k) : hdrTorchCore(k);
      const bowlGeo = k.geo('brazier_bowl', () => new THREE.CylinderGeometry(0.3, 0.18, 0.2, 8));
      const coalMat = k.hdr('forgeCoals', '#FF5A1A', 2.6);
      let fy = 1.46;
      if (v === 0) {
        // tripod iron bowl brazier
        for (let i = 0; i < 3; i++) {
          const a = (i * Math.PI * 2) / 3 + 0.4;
          addLimb(k, g, ir, Math.cos(a) * 0.38, 0.02, Math.sin(a) * 0.38, Math.cos(a) * 0.12, 0.86, Math.sin(a) * 0.12, 0.12);
        }
        g.add(msh(propRing(k, 0.17, 0.035, 5, 12), ir, 0, 0.44, 0));
        g.add(msh(gCyl8(k), ir, 0, 0.92, 0, 0.36, 0.16, 0.36));
        g.add(msh(bowlGeo, ir, 0, 1.06, 0));
        g.add(msh(propRing(k, 0.3, 0.045, 5, 16), gold, 0, 1.16, 0));
        g.add(msh(gOcta(k), coalMat, 0, 1.18, 0, 0.44, 0.16, 0.44));
        fy = 1.5;
      } else {
        // carved stone pedestal brazier with gold bowl and holy fire
        g.add(msh(gCyl8(k), st, 0, 0.14, 0, 1.0, 0.28, 1.0));
        g.add(msh(gCyl8(k), stl, 0, 0.32, 0, 0.78, 0.1, 0.78));
        g.add(msh(gCyl8(k), st, 0, 0.84, 0, 0.42, 0.96, 0.42));
        g.add(msh(gCyl8(k), stl, 0, 1.34, 0, 0.6, 0.1, 0.6));
        g.add(msh(gCyl8(k), gold, 0, 1.46, 0, 0.34, 0.16, 0.34));
        g.add(msh(bowlGeo, gold, 0, 1.58, 0, 1.12, 1.12, 1.12));
        g.add(msh(propRing(k, 0.34, 0.05, 5, 18), gold, 0, 1.69, 0));
        g.add(msh(gOcta(k), coalMat, 0, 1.72, 0, 0.5, 0.16, 0.5));
        g.add(msh(gBox(k), gold, 0, 0.84, 0.215, 0.3, 0.07, 0.03));
        g.add(msh(gOcta(k), k.hdr('statueRune', PALETTE.gold, HDR.gold), 0, 0.84, 0.232, 0.09, 0.12, 0.05));
        fy = 1.96;
      }
      const f1 = msh(gOcta(k), flame, 0, fy, 0, 0.36, 0.6, 0.36);
      const f2 = msh(gOcta(k), flameCore, 0.03, fy - 0.03, 0.02, 0.2, 0.36, 0.2);
      const f3 = msh(gOcta(k), flame, 0.14, fy - 0.08, 0.06, 0.18, 0.34, 0.18, 0.2, 0, -0.3);
      f1.castShadow = false;
      f2.castShadow = false;
      f3.castShadow = false;
      g.add(f1, f2, f3);
      addGroundGlow(k, g, 0, 0.05, v === 0 ? 2.2 : 2.5, v === 0 ? 'brazierGlow' : 'brazierHolyGlow', v === 0 ? PALETTE.torch : PALETTE.holy, 0.7, 0.036);
      g.userData.emitters = [{ kind: 'brazier', pos: new THREE.Vector3(0, fy + 0.2, 0) }];
      g.add(shadowDisc(k, v === 0 ? 0.46 : 0.6, 0.42));
      break;
    }
    case 'arch': {
      const st = propStone(k), stl = propStoneLight(k), moss = propMoss(k), gold = propGold(k);
      const v = ((varIdx % 2) + 2) % 2;
      const runeMat = k.hdr('ruinRune', PALETTE.violet, 1.8);
      g.add(msh(gBox(k), st, 0, 0.06, 0, 2.3, 0.12, 1.1));
      for (const s of [-1, 1]) {
        g.add(msh(gBox(k), stl, s * 0.8, 0.24, 0, 0.62, 0.24, 0.62));
        const broken = v === 1 && s === 1;
        const ph = broken ? 0.9 : 1.72;
        g.add(msh(gBox(k), st, s * 0.8, 0.36 + ph / 2, 0, 0.46, ph, 0.46));
        if (!broken) {
          g.add(msh(gBox(k), stl, s * 0.8, 2.12, 0, 0.58, 0.14, 0.58));
          g.add(msh(propRing(k, 0.31, 0.05, 5, 14), gold, s * 0.8, 2.06, 0));
        }
        g.add(msh(gOcta(k), runeMat, s * 0.8, 1.42, 0.245, 0.13, 0.26, 0.05));
        g.add(msh(gBox(k), runeMat, s * 0.8, 1.2, 0.25, 0.16, 0.04, 0.035));
      }
      if (v === 0) {
        const archGeo = k.geo('arch_span', () => new THREE.TorusGeometry(0.8, 0.2, 6, 16, Math.PI));
        g.add(msh(archGeo, st, 0, 2.18, 0, 1, 0.92, 0.95));
        g.add(msh(k.geo('arch_spanTrim', () => new THREE.TorusGeometry(0.8, 0.06, 5, 16, Math.PI)), gold, 0, 2.18, 0.14, 1, 0.92, 0.6));
        g.add(msh(gBox(k), stl, 0, 3.04, 0, 0.34, 0.36, 0.56));
        g.add(msh(gOcta(k), gold, 0, 3.12, 0.32, 0.16, 0.22, 0.08));
        g.add(msh(gCone6(k), gold, 0, 3.38, 0, 0.14, 0.34, 0.14));
      } else {
        // shattered span: tilted surviving voussoir + rubble on the ground
        g.add(msh(k.geo('arch_span', () => new THREE.TorusGeometry(0.8, 0.2, 6, 16, Math.PI)), st, -0.28, 2.1, 0, 0.82, 0.72, 0.86, 0, 0, 0.55));
        g.add(msh(gBox(k), stl, 0.42, 0.36, 0.42, 0.62, 0.46, 0.54, 0.22, 0.5, 0.3));
        g.add(msh(gBox(k), st, -0.2, 0.26, 0.62, 0.44, 0.34, 0.4, 0.1, 0.9, 0.2));
        g.add(msh(gBox(k), stl, 0.96, 0.3, 0.34, 0.36, 0.3, 0.4, -0.2, 0.2, 0.3));
      }
      g.add(msh(gSphereLow(k), moss, -0.96, 0.34, 0.18, 0.36, 0.12, 0.3));
      g.add(msh(gSphereLow(k), moss, 0.9, 0.3, -0.14, 0.3, 0.1, 0.26));
      addGroundGlow(k, g, 0, 0.3, 2.4, 'archVioletGlow', PALETTE.violet, 0.45, 0.036);
      g.userData.emitters = [{ kind: 'holy', pos: new THREE.Vector3(0, 2.6, 0) }];
      g.add(shadowDisc(k, 1.25, 0.42));
      break;
    }
    case 'pillar': {
      const st = propStone(k), stl = propStoneLight(k), moss = propMoss(k), gold = propGold(k);
      const v = ((varIdx % 2) + 2) % 2;
      const runeMat = k.hdr('ruinRune', PALETTE.violet, 1.8);
      g.add(msh(gBox(k), stl, 0, 0.12, 0, 0.76, 0.24, 0.76));
      g.add(msh(gBox(k), st, 0, 0.3, 0, 0.64, 0.12, 0.64));
      const ph = v === 0 ? 2.1 : 1.15;
      g.add(msh(k.geo('pillar_drum', () => new THREE.CylinderGeometry(0.24, 0.27, 0.5, 8)), st, 0, 0.36 + ph / 2, 0, 1, ph / 0.5, 1));
      const drums = Math.round(ph / 0.5);
      for (let i = 1; i < drums; i++) g.add(msh(gCyl8(k), stl, 0, 0.36 + i * 0.5, 0, 0.56, 0.05, 0.56));
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        g.add(msh(gBox(k), stl, Math.cos(a) * 0.245, 0.36 + ph / 2, Math.sin(a) * 0.245, 0.055, ph - 0.2, 0.055, 0, -a, 0));
      }
      if (v === 0) {
        g.add(msh(gBox(k), stl, 0, 0.36 + ph + 0.08, 0, 0.7, 0.16, 0.7));
        g.add(msh(gBox(k), st, 0, 0.36 + ph + 0.22, 0, 0.84, 0.14, 0.84));
        g.add(msh(gCone6(k), stl, 0, 0.36 + ph + 0.44, 0, 0.5, 0.3, 0.5));
        g.add(msh(gOcta(k), runeMat, 0, 1.72, 0.27, 0.1, 0.2, 0.05));
        g.add(msh(propRing(k, 0.275, 0.03, 5, 16), runeMat, 0, 1.4, 0));
        g.add(msh(gOcta(k), gold, 0, 0.36 + ph + 0.66, 0, 0.12, 0.2, 0.12));
      } else {
        g.add(msh(gBox(k), stl, 0.04, 0.36 + ph + 0.04, 0.02, 0.6, 0.16, 0.58, 0.08, 0.2, 0.06));
        g.add(msh(gBox(k), st, 0.52, 0.3, 0.36, 0.42, 0.34, 0.38, 0.2, 0.6, 0.25));
        g.add(msh(gBox(k), stl, -0.42, 0.24, 0.3, 0.32, 0.26, 0.34, 0.1, 1.1, 0.3));
        g.add(msh(gCyl8(k), st, -0.12, 0.2, 0.46, 0.46, 0.32, 0.44, 0, 0.4, 0.3));
      }
      g.add(msh(gSphereLow(k), moss, -0.28, 0.26, 0.2, 0.4, 0.14, 0.34));
      g.add(shadowDisc(k, 0.56, 0.42));
      break;
    }
    case 'boat': {
      const wd = propWood(k), wdL = propWoodLight(k), wdD = propWoodDark(k), rope = propRope(k);
      const clothC = propClothCream(k), gold = propGold(k);
      const v = ((varIdx % 2) + 2) % 2;
      const boat = new THREE.Group();
      boat.position.y = v === 1 ? 0.14 : 0;
      boat.rotation.set(0, 0, v === 1 ? 0.2 : 0.06);
      // hull planks stepped outward, keel, floor, thwarts, gunnels, raised bow & stern boards
      boat.add(msh(gBox(k), wdD, 0, 0.18, 0, 0.3, 0.16, 1.82));
      for (const s of [-1, 1]) {
        boat.add(msh(gBox(k), wd, s * 0.26, 0.2, 0, 0.1, 0.3, 1.52, 0, 0, s * -0.32));
        boat.add(msh(gBox(k), wdL, s * 0.42, 0.38, 0.02, 0.1, 0.28, 1.3, 0, 0, s * -0.46));
        boat.add(msh(gBox(k), wd, s * 0.55, 0.58, 0.0, 0.09, 0.24, 1.06, 0, 0, s * -0.56));
        boat.add(msh(gBox(k), wdD, s * 0.6, 0.7, 0.0, 0.085, 0.085, 1.12));
      }
      boat.add(msh(gBox(k), wdD, 0, 0.2, 0, 0.86, 0.09, 1.7));
      boat.add(msh(gBox(k), wdL, 0, 0.1, 0, 0.4, 0.08, 1.86));
      for (const z of [-0.36, 0.24]) boat.add(msh(gBox(k), wdL, 0, 0.5, z, 1.0, 0.075, 0.2));
      boat.add(msh(gBox(k), wdL, 0, 0.62, 0.9, 0.38, 0.58, 0.13, -0.6, 0, 0));
      boat.add(msh(gBox(k), wdL, 0, 0.6, -0.93, 0.38, 0.52, 0.13, 0.55, 0, 0));
      boat.add(msh(gBox(k), gold, 0, 0.94, 0.82, 0.1, 0.16, 0.16));
      boat.add(msh(propRing(k, 0.16, 0.035, 5, 12), rope, 0.2, 0.3, 0.26));
      boat.add(msh(propRing(k, 0.12, 0.03, 5, 12), rope, 0.22, 0.34, 0.25));
      if (v === 0) {
        // oars resting across the benches + a bow lantern
        for (const s of [-1, 1]) {
          boat.add(msh(gCyl6(k), wdL, s * 0.26, 0.6, 0.08, 0.055, 1.72, 0.055, Math.PI / 2 - 0.1, s * 0.16, s * 0.08));
          boat.add(msh(gBox(k), wdL, s * 0.42, 0.62, -0.72, 0.22, 0.035, 0.5, 0.05, -s * 0.16, 0));
        }
        boat.add(msh(gCyl6(k), wdD, 0, 1.14, 0.74, 0.07, 0.98, 0.07));
        boat.add(msh(gBox(k), wdD, 0, 1.62, 0.78, 0.06, 0.06, 0.26));
        boat.add(msh(gBox(k), propIron(k), 0, 1.54, 0.89, 0.025, 0.14, 0.025));
        boat.add(msh(gCone6(k), propIron(k), 0, 1.46, 0.89, 0.2, 0.1, 0.2));
        const lamp = msh(gOcta(k), hdrWarm(k), 0, 1.34, 0.89, 0.2, 0.28, 0.2);
        lamp.castShadow = false;
        boat.add(lamp);
        g.userData.emitters = [{ kind: 'lantern', pos: new THREE.Vector3(0, 1.48, 0.8) }];
      } else {
        // wrecked mast stub, tattered sail & rigging
        boat.add(msh(gCyl6(k), wdD, 0, 1.2, -0.08, 0.14, 1.5, 0.14, 0.08, 0, -0.12));
        boat.add(msh(gCyl6(k), wdD, 0.12, 1.86, -0.06, 0.09, 0.92, 0.09, 0, 0, Math.PI / 2 - 0.2));
        boat.add(msh(gBox(k), clothC, 0.32, 1.46, -0.02, 0.62, 0.76, 0.04, 0.12, 0.25, 0.3));
        boat.add(msh(gBox(k), clothC, 0.46, 1.3, 0.08, 0.34, 0.42, 0.035, -0.3, 0.5, 0.55));
        addLimb(k, boat, rope, 0.52, 1.82, -0.04, 0.54, 0.72, 0.8, 0.035);
        addLimb(k, boat, rope, 0.54, 0.72, 0.8, 0.0, 0.64, 0.88, 0.035);
        addLimb(k, boat, rope, -0.34, 1.82, -0.06, -0.58, 0.7, -0.36, 0.035);
      }
      g.add(boat);
      if (v === 0) addGroundGlow(k, g, 0.1, 0, 0.9, 'propBoatGlow', PALETTE.villageWarm, 0.55, 0.036);
      g.add(shadowDisc(k, 1.05, 0.45));
      break;
    }
    case 'bones': {
      const boneM = propBone(k);
      const boneD = k.cel('propBoneDark', { color: '#9A8C76', rimColor: '#FFE6C0', rimStrength: 0.22 });
      const dirt = k.cel('campDirt', { color: '#2C2629', rimColor: '#8C7A6A', rimStrength: 0.12 });
      const socket = k.cel('hunterLeatherDark', { color: '#2A1E1C', rimColor: '#C89A6A', rimStrength: 0.2 });
      const v = ((varIdx % 2) + 2) % 2;
      g.add(msh(gSphereLow(k), dirt, 0, 0.03, 0, 1.05, 0.16, 0.95));
      const skull = (sx: number, sy: number, sz: number, ry: number, tilt: number): void => {
        g.add(msh(gSphere(k), boneM, sx, sy + 0.13, sz, 0.26, 0.25, 0.28, tilt, ry, 0));
        g.add(msh(gBox(k), boneM, sx + Math.sin(ry) * 0.11, sy + 0.05, sz + Math.cos(ry) * 0.11, 0.14, 0.11, 0.15, tilt, ry, 0));
        for (const e of [-1, 1]) {
          g.add(msh(gBox(k), socket, sx + Math.sin(ry + e * 0.5) * 0.15 + Math.cos(ry) * 0.04, sy + 0.15, sz + Math.cos(ry + e * 0.5) * 0.15 - Math.sin(ry) * 0.04, 0.055, 0.06, 0.04, tilt, ry, 0));
        }
      };
      if (v === 0) {
        skull(0.16, 0.04, 0.14, 0.4, 0.15);
        skull(-0.36, 0.04, -0.16, -0.8, 0.0);
        for (let i = 0; i < 4; i++) g.add(msh(propRingV(k, 0.2 - i * 0.02, 0.026, 5, 10, Math.PI), boneM, -0.05, 0.12, -0.02 - i * 0.11, 1, 1.15, 1));
        addLimb(k, g, boneD, -0.2, 0.1, -0.05, 0.26, 0.1, -0.38, 0.08);
        addLimb(k, g, boneM, 0.3, 0.07, -0.3, 0.68, 0.07, -0.5, 0.085);
        g.add(msh(gSphere(k), boneM, 0.3, 0.07, -0.3, 0.12, 0.12, 0.12));
        g.add(msh(gSphere(k), boneM, 0.68, 0.07, -0.5, 0.12, 0.12, 0.12));
      } else {
        // leviathan ribcage jutting from the earth
        for (let i = 0; i < 5; i++) {
          const t = (i - 2) / 2;
          const sg = t < 0 ? -1 : 1;
          const ribH = 1.0 - Math.abs(t) * 0.38;
          const rz = t * 0.44;
          addLimb(k, g, boneM, sg * 0.38, 0.04, rz, sg * 0.18, 0.26, rz, 0.14);
          addLimb(k, g, boneM, sg * 0.18, 0.26, rz, -sg * 0.24, ribH * 0.82, rz, 0.14);
          addLimb(k, g, boneM, -sg * 0.24, ribH * 0.82, rz, -sg * 0.4, 0.14, rz, 0.115);
        }
        addLimb(k, g, boneD, 0.36, 0.1, -0.7, 0.36, 0.1, 0.7, 0.2);
        skull(0.64, 0.1, 0.68, 1.05, 0.2);
      }
      g.add(shadowDisc(k, 0.78, 0.36));
      break;
    }
    case 'woodpile': {
      const wd = propWood(k), wdL = propWoodLight(k), wdD = propWoodDark(k);
      const cut = k.cel('propCut', { color: '#9A7B5A', rimColor: '#FFE0B0', rimStrength: 0.22 });
      const v = ((varIdx % 2) + 2) % 2;
      for (const s of [-1, 1]) {
        g.add(msh(gCyl6(k), wdD, s * 0.56, 0.42, 0, 0.1, 0.84, 0.1));
        g.add(msh(gCone6(k), wdD, s * 0.56, 0.9, 0, 0.13, 0.14, 0.13));
      }
      const logGeo = k.geo('woodpile_log', () => new THREE.CylinderGeometry(0.115, 0.12, 0.94, 7).rotateX(Math.PI / 2));
      const rows: [number, number, number][] = [
        [-0.38, 0.14, 0], [-0.13, 0.14, 0.02], [0.12, 0.14, -0.02], [0.37, 0.14, 0.01],
        [-0.25, 0.36, -0.01], [0, 0.36, 0.02], [0.25, 0.36, 0],
        [-0.12, 0.58, 0.01], [0.13, 0.58, -0.01],
      ];
      rows.forEach(([lx, ly, lz], i) => {
        g.add(msh(logGeo, i % 3 === 0 ? wdL : wd, lx, ly, lz));
        g.add(msh(gCyl8(k), cut, lx, ly, lz + 0.474, 0.2, 0.03, 0.2, Math.PI / 2));
      });
      if (v === 1) {
        // chopping block with axe
        g.add(msh(gCyl8(k), wdD, 0.88, 0.22, 0.3, 0.5, 0.44, 0.5));
        g.add(msh(gCyl8(k), cut, 0.88, 0.45, 0.3, 0.44, 0.03, 0.44));
        addLimb(k, g, wd, 0.84, 0.66, 0.3, 1.02, 1.12, 0.32, 0.075);
        g.add(msh(gBox(k), propIron(k), 0.82, 0.62, 0.3, 0.16, 0.24, 0.06, 0, 0.4, 0.3));
      } else {
        // rough plank lid pegged over the top row to keep the stack dry
        g.add(msh(gBox(k), wdL, 0.02, 0.73, 0, 0.96, 0.055, 0.98, 0, 0.05, 0.02));
        g.add(msh(gBox(k), wd, 0.5, 0.44, 0.02, 0.055, 0.36, 0.86, 0, 0, -0.08));
        g.add(msh(gBox(k), wdD, 0.02, 0.76, 0.3, 0.98, 0.05, 0.1, 0, 0.05, 0.02));
      }
      g.add(shadowDisc(k, 0.8, 0.42));
      break;
    }
    case 'shrine': {
      const st = propStone(k), stl = propStoneLight(k), gold = propGold(k), moss = propMoss(k), wdD = propWoodDark(k);
      const v = ((varIdx % 2) + 2) % 2;
      const holyMat = k.hdr('shrineHoly', PALETTE.holy, HDR.holy);
      g.add(msh(gBox(k), stl, 0, 0.1, 0, 1.0, 0.2, 0.82));
      g.add(msh(gBox(k), st, 0, 0.28, 0, 0.82, 0.16, 0.66));
      g.add(msh(gBox(k), st, 0, 0.98, -0.2, 0.74, 1.16, 0.2));
      for (const s of [-1, 1]) {
        g.add(msh(gBox(k), stl, s * 0.34, 0.98, 0.1, 0.16, 1.16, 0.3));
        g.add(msh(gBox(k), stl, s * 0.34, 0.4, 0.14, 0.24, 0.12, 0.36));
      }
      // gabled slate roof + gold ridge + fleur finial
      g.add(msh(k.geo('shrine_roof', () => createPrismGeometry(1.04, 0.5, 0.72)), propSlate(k), 0, 1.56, -0.02));
      g.add(msh(gBox(k), gold, 0, 2.08, -0.02, 0.09, 0.08, 0.78));
      g.add(msh(gOcta(k), k.hdr('statueRune', PALETTE.gold, HDR.gold), 0, 2.24, 0.24, 0.14, 0.22, 0.1));
      g.add(msh(gCone6(k), gold, 0, 2.36, -0.02, 0.12, 0.28, 0.12));
      // hooded saint statue in the niche
      g.add(msh(k.geo('shrine_figure', () => new THREE.CylinderGeometry(0.12, 0.2, 0.7, 6)), st, 0, 0.74, 0.04));
      g.add(msh(gSphere(k), st, 0, 1.18, 0.05, 0.24, 0.26, 0.24));
      g.add(msh(gCone6(k), st, 0, 1.33, 0.01, 0.28, 0.26, 0.3, -0.15));
      g.add(msh(gBox(k), stl, 0.12, 0.98, 0.16, 0.1, 0.36, 0.1, 0.3, 0, -0.25));
      if (v === 0) {
        g.add(msh(propRingV(k, 0.2, 0.035, 5, 16), gold, 0, 1.4, -0.04));
        const halo = msh(gOcta(k), holyMat, 0, 1.4, 0.04, 0.12, 0.16, 0.08);
        halo.castShadow = false;
        g.add(halo);
      } else {
        // radiant sun-cross above the roof
        g.add(msh(gBox(k), gold, 0, 1.64, 0.24, 0.09, 0.52, 0.08));
        g.add(msh(gBox(k), gold, 0, 1.7, 0.24, 0.36, 0.09, 0.08));
        const sun = msh(gOcta(k), holyMat, 0, 1.7, 0.3, 0.17, 0.17, 0.06);
        sun.castShadow = false;
        g.add(sun);
      }
      // votive candles & offering
      for (const [cx2, cz2, ch] of [[-0.2, 0.36, 0.16], [0.02, 0.44, 0.12], [0.2, 0.36, 0.2]] as [number, number, number][]) {
        g.add(msh(gCyl8(k), propClothCream(k), cx2, 0.36 + ch / 2, cz2, 0.07, ch, 0.07));
        const fl = msh(gOcta(k), hdrWarm(k), cx2, 0.4 + ch + 0.05, cz2, 0.07, 0.11, 0.07);
        fl.castShadow = false;
        g.add(fl);
      }
      addPole(k, g, 0.54, 0.3, 1.42, wdD, 0.035);
      addBanner(k, g, `shrineBanner_${v}`, 0.555, 1.38, 0.32, 0.2, 0.32, 0.56, v === 0 ? '#C9A24D' : '#E8E2D2', '#FFE9A8', 90 + v);
      g.add(msh(gSphereLow(k), moss, -0.3, 0.22, 0.34, 0.36, 0.12, 0.28));
      addGroundGlow(k, g, 0, 0.3, 2.2, 'shrineGlow', PALETTE.holy, 0.6, 0.038);
      g.userData.emitters = [{ kind: 'holy', pos: new THREE.Vector3(0, 1.8, 0.15) }];
      g.add(shadowDisc(k, 0.72, 0.42));
      break;
    }
    case 'scarecrow': {
      const wd = propWood(k), wdD = propWoodDark(k), gold = propGold(k);
      const clothR = k.cel('propScareRag', { color: '#5E4A3E', rimColor: '#FFD9A0', rimStrength: 0.24 });
      const straw = propHay(k);
      const sack = k.cel('propSack', { color: '#B8A888', rimColor: '#FFF0D0', rimStrength: 0.22 });
      const crow = k.cel('propCrow', { color: '#14151E', rimColor: '#7A88B8', rimStrength: 0.35 });
      const v = ((varIdx % 2) + 2) % 2;
      g.add(msh(gCyl6(k), wdD, 0, 0.95, 0, 0.12, 1.9, 0.12));
      g.add(msh(gCyl6(k), wd, 0, 1.38, 0, 0.085, 1.56, 0.085, 0, 0, Math.PI / 2 + (v === 1 ? 0.1 : 0)));
      g.add(msh(k.geo('scare_coat', () => new THREE.CylinderGeometry(0.2, 0.34, 0.76, 6)), clothR, 0, 1.16, 0));
      for (const s of [-1, 1]) {
        g.add(msh(gBox(k), clothR, s * 0.5, 1.36, 0, 0.42, 0.24, 0.3, 0, 0, s * 0.12));
        g.add(msh(gCone6(k), straw, s * 0.76, 1.33, 0, 0.15, 0.24, 0.15, 0, 0, -s * 1.25));
      }
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + 0.3;
        g.add(msh(gCone6(k), clothR, Math.cos(a) * 0.22, 0.68, Math.sin(a) * 0.22, 0.16, 0.3, 0.1, Math.PI, 0, 0));
      }
      // burlap head with stitched brows, button eyes, jagged grin, rope neck
      g.add(msh(gSphere(k), sack, 0, 1.72, 0.02, 0.38, 0.4, 0.36));
      for (const s of [-1, 1]) {
        g.add(msh(gBox(k), wdD, s * 0.08, 1.775, 0.185, 0.075, 0.055, 0.03, 0, 0, s * 0.4));
        const eye = msh(gOcta(k), gold, s * 0.08, 1.745, 0.195, 0.055, 0.055, 0.035);
        eye.castShadow = false;
        g.add(eye);
      }
      for (let i = -2; i <= 2; i++) g.add(msh(gBox(k), wdD, i * 0.05, 1.64 + Math.abs(i) * 0.012, 0.18, 0.04, 0.045, 0.03));
      g.add(msh(gCyl8(k), straw, 0, 1.53, 0, 0.42, 0.08, 0.36));
      g.add(msh(propRing(k, 0.19, 0.03, 5, 12), propRope(k), 0, 1.5, 0));
      if (v === 0) {
        // wide conical hat + perched crow
        g.add(msh(gCone6(k), wd, 0.06, 2.14, 0, 0.74, 0.42, 0.72, 0.08, 0, 0.1));
        g.add(msh(propRing(k, 0.29, 0.035, 5, 14), propRope(k), 0.02, 1.99, 0));
        const crowG = new THREE.Group();
        crowG.position.set(0.14, 2.28, 0.02);
        crowG.add(msh(gSphere(k), crow, 0, 0.07, 0, 0.14, 0.13, 0.24));
        crowG.add(msh(gSphere(k), crow, 0, 0.15, 0.11, 0.1, 0.1, 0.1));
        crowG.add(msh(gCone6(k), crow, 0, 0.14, 0.19, 0.045, 0.11, 0.045, Math.PI / 2));
        crowG.add(msh(gBox(k), crow, 0, 0.14, -0.14, 0.08, 0.04, 0.2, -0.3));
        g.add(crowG);
      } else {
        // sagging sack hood + glowing ember charm pinned to the coat
        g.add(msh(gCone6(k), sack, 0.04, 2.0, -0.06, 0.34, 0.34, 0.36, -0.3, 0, 0.15));
        g.add(msh(gCone6(k), straw, 0, 2.08, 0.08, 0.14, 0.28, 0.14, 0.2, 0, 0.2));
        const ember = msh(gOcta(k), k.hdr('scareEmber', PALETTE.torch, 2.2), 0, 1.3, 0.2, 0.08, 0.11, 0.05);
        ember.castShadow = false;
        g.add(ember);
      }
      g.add(shadowDisc(k, 0.46, 0.36));
      break;
    }
    case 'deadbush': {
      const bark = k.cel('propBark', { color: PALETTE.trunk, rimColor: '#A8B8E0', rimStrength: 0.26, pattern: 'wood', patternScale: 1.5 });
      const barkL = k.cel('propBarkLight', { color: '#4A3A36', rimColor: '#C8B8E8', rimStrength: 0.24 });
      const v = ((varIdx % 2) + 2) % 2;
      g.add(msh(gSphereLow(k), propMoss(k), 0, 0.02, 0, 0.56, 0.08, 0.5));
      const branches: [number, number, number, number, number, number, number][] = v === 0
        ? [
            [0, 0, 0, 0.06, 0.62, 0.02, 0.2],
            [0.04, 0.42, 0.01, 0.42, 0.86, 0.14, 0.12],
            [0.04, 0.36, 0, -0.4, 0.78, -0.12, 0.12],
            [0.04, 0.5, 0, 0.18, 1.02, -0.2, 0.09],
            [0.24, 0.66, 0.08, 0.62, 0.96, 0.06, 0.065],
            [-0.22, 0.6, -0.07, -0.58, 0.98, 0.1, 0.065],
            [0.1, 0.8, -0.1, 0.04, 1.18, -0.24, 0.055],
            [0.42, 0.86, 0.14, 0.5, 1.04, 0.3, 0.045],
          ]
        : [
            [0, 0, 0, -0.04, 0.5, 0.02, 0.26],
            [-0.02, 0.4, 0, 0.46, 0.74, 0.18, 0.16],
            [-0.02, 0.34, 0, -0.48, 0.7, -0.16, 0.15],
            [-0.03, 0.44, 0, 0.1, 0.86, 0.36, 0.11],
            [-0.04, 0.42, 0, -0.12, 0.92, -0.32, 0.11],
            [0.28, 0.64, 0.1, 0.66, 0.84, 0.34, 0.08],
            [-0.3, 0.6, -0.1, -0.7, 0.86, 0.08, 0.08],
            [0.06, 0.76, 0.26, 0.3, 0.98, 0.5, 0.06],
            [-0.1, 0.8, -0.24, -0.3, 1.04, -0.46, 0.06],
          ];
      branches.forEach(([ax, ay, az, bx, by, bz, th], i) => addLimb(k, g, i % 3 === 0 ? barkL : bark, ax, ay, az, bx, by, bz, th));
      for (const i of [1, 2, 3]) {
        const br = branches[i];
        for (let j = 0; j < 2; j++) {
          addLimb(k, g, barkL, br[3], br[4], br[5], br[3] + (j === 0 ? 0.13 : -0.09), br[4] + 0.15, br[5] + (j === 0 ? 0.06 : 0.11), 0.045);
        }
      }
      g.add(shadowDisc(k, 0.46, 0.32));
      break;
    }
    case 'coffin': {
      const wd = propWood(k), wdL = propWoodLight(k), wdD = propWoodDark(k), ir = propIron(k), gold = propGold(k);
      const st = propStone(k), stl = propStoneLight(k);
      const v = ((varIdx % 2) + 2) % 2;
      const ghost = k.hdr('coffinGhost', PALETTE.violet, 2.3);
      if (v === 0) {
        // hexagonal wooden coffin on trestles, lid slid ajar with violet light leaking out
        for (const s of [-1, 1]) g.add(msh(gBox(k), wdD, 0, 0.2, s * 0.62, 1.04, 0.12, 0.14));
        const coffinGeo = k.geo('coffin_hex', () => new THREE.CylinderGeometry(0.5, 0.5, 1, 6).rotateX(Math.PI / 2));
        const cBody = new THREE.Group();
        cBody.position.set(0, 0.5, 0);
        cBody.rotation.y = 0.06;
        cBody.add(msh(coffinGeo, wd, 0, 0, 0, 0.8, 0.42, 1.9));
        cBody.add(msh(gBox(k), wdD, 0, 0, 0, 0.84, 0.08, 1.94));
        const lid = new THREE.Group();
        lid.position.set(0.34, 0.23, -0.1);
        lid.rotation.y = 0.26;
        lid.add(msh(coffinGeo, wdL, 0, 0, 0, 0.86, 0.14, 1.94));
        lid.add(msh(gBox(k), gold, 0, 0.08, 0.22, 0.1, 0.035, 0.86));
        lid.add(msh(gBox(k), gold, 0, 0.08, 0.34, 0.44, 0.035, 0.1));
        cBody.add(lid);
        const gap = msh(gBox(k), ghost, -0.2, 0.22, 0, 0.2, 0.05, 1.4);
        gap.castShadow = false;
        cBody.add(gap);
        for (const s of [-1, 1]) cBody.add(msh(gBox(k), ir, s * 0.41, 0.02, 0, 0.05, 0.48, 0.14));
        cBody.add(msh(gBox(k), ir, 0, -0.2, 0.45, 0.06, 0.16, 0.3));
        g.add(cBody);
        // iron candelabra of three candles
        for (const s of [-1, 1]) g.add(msh(gCyl6(k), ir, s * 0.52, 0.28, -0.86, 0.05, 0.56, 0.05));
        g.add(msh(gBox(k), ir, 0, 0.56, -0.86, 1.08, 0.05, 0.06));
        for (const [cx2, ch] of [[-0.5, 0.2], [0, 0.28], [0.5, 0.16]] as [number, number][]) {
          g.add(msh(gCyl8(k), propClothCream(k), cx2, 0.6 + ch / 2, -0.86, 0.07, ch, 0.07));
          const fl = msh(gOcta(k), hdrWarm(k), cx2, 0.64 + ch, -0.86, 0.07, 0.11, 0.07);
          fl.castShadow = false;
          g.add(fl);
        }
        addGroundGlow(k, g, 0, 0.1, 2.2, 'coffinGhostGlow', PALETTE.violet, 0.55, 0.038);
      } else {
        // stone sarcophagus with slab lid propped open, carved sword, corner finials, violet glow
        g.add(msh(gBox(k), st, 0, 0.6, 0, 0.98, 0.9, 2.0));
        g.add(msh(gBox(k), stl, 0, 0.14, 0, 1.16, 0.28, 2.16));
        g.add(msh(gBox(k), stl, 0, 1.06, 0, 1.08, 0.12, 2.08));
        for (const s of [-1, 1]) g.add(msh(gCyl8(k), stl, s * 0.44, 0.64, 0.5, 0.18, 1.0, 0.16));
        g.add(msh(gBox(k), k.cel('coffinVoid', { color: '#100A18', rimColor: PALETTE.violet, rimStrength: 0.4 }), 0, 1.01, 0, 0.78, 0.08, 1.74));
        const glowStrip = msh(gBox(k), ghost, 0, 1.05, 0, 0.5, 0.03, 1.2);
        glowStrip.castShadow = false;
        g.add(glowStrip);
        const slab = new THREE.Group();
        slab.position.set(0.44, 1.16, 0);
        slab.rotation.z = -0.62;
        slab.add(msh(gBox(k), st, 0, 0, 0, 1.02, 0.16, 2.0));
        slab.add(msh(gBox(k), stl, 0, 0.1, 0, 0.72, 0.1, 1.5));
        slab.add(msh(gBox(k), gold, 0, 0.16, 0.2, 0.08, 0.04, 0.86));
        slab.add(msh(gBox(k), gold, 0, 0.16, 0.44, 0.36, 0.04, 0.08));
        g.add(slab);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(msh(gCone6(k), stl, sx * 0.46, 1.22, sz * 0.92, 0.15, 0.3, 0.15));
        addPole(k, g, -0.68, -0.86, 1.6, wdD, 0.04);
        addBanner(k, g, 'coffinBanner', -0.675, 1.55, -0.84, 0.2, 0.4, 0.72, '#3A1E52', '#C88CFF', 95);
        addGroundGlow(k, g, 0, 0.1, 2.4, 'coffinGhostGlow', PALETTE.violet, 0.62, 0.038);
      }
      g.userData.emitters = [{ kind: 'embers', pos: new THREE.Vector3(0, 1.25, 0.2) }];
      g.add(shadowDisc(k, 1.0, 0.45));
      break;
    }
    case 'banner': {
      const wd = propWood(k), wdD = propWoodDark(k), st = propStone(k), stl = propStoneLight(k), gold = propGold(k), ir = propIron(k);
      const v = ((varIdx % 3) + 3) % 3;
      const pal: [string, string][] = [['#C4283C', '#F2C24E'], ['#4A2270', '#C88CFF'], ['#E8E2D2', '#FFD166']];
      const bc = pal[v][0], ba = pal[v][1];
      g.add(msh(gCyl8(k), st, 0, 0.08, 0, 0.56, 0.16, 0.56));
      g.add(msh(gBox(k), stl, 0, 0.22, 0, 0.42, 0.14, 0.42));
      g.add(msh(gCyl6(k), wdD, 0, 1.9, 0, 0.095, 3.36, 0.095));
      g.add(msh(gCyl8(k), gold, 0, 0.42, 0, 0.17, 0.08, 0.17));
      g.add(msh(gCyl8(k), gold, 0, 3.42, 0, 0.17, 0.08, 0.17));
      g.add(msh(gOcta(k), k.hdr('goldTip', PALETTE.gold, HDR.gold), 0, 3.66, 0, 0.14, 0.36, 0.14));
      g.add(msh(gCyl6(k), wd, 0.1, 3.3, 0, 0.065, 0.9, 0.065, 0, 0, Math.PI / 2));
      for (const s of [-1, 1]) g.add(msh(gOcta(k), gold, 0.1 + s * 0.45, 3.3, 0, 0.09, 0.12, 0.09));
      addBanner(k, g, `propBanner_${v}`, 0.14, 3.28, 0, 0, 0.74, 1.92, bc, ba, 110 + v);
      if (v === 1) {
        addBanner(k, g, `propBannerTail_${v}`, 0.14, 3.26, 0.05, 0.6, 0.34, 0.8, bc, ba, 120);
        g.add(msh(gCyl6(k), ir, 0, 1.86, 0, 0.11, 0.5, 0.11));
      }
      g.add(msh(gCyl8(k), gold, 0, 0.72, 0.2, 0.26, 0.05, 0.32, Math.PI / 2));
      g.add(msh(gOcta(k), k.hdr('statueRune', PALETTE.gold, HDR.gold), 0, 0.72, 0.24, 0.09, 0.12, 0.05));
      g.add(msh(gSphereLow(k), propMoss(k), -0.2, 0.12, 0.2, 0.3, 0.1, 0.24));
      g.add(shadowDisc(k, 0.36, 0.36));
      break;
    }
    case 'obelisk_ruin':
    default: {
      const ruins = k.cel('propRuin', { color: PALETTE.ruin, rimColor: '#B8C8FF', rimStrength: 0.26, pattern: 'stone', patternScale: 1.4 });
      g.add(msh(gBox(k), ruins, 0, 0.14, 0, 0.62, 0.28, 0.62));
      g.add(msh(k.geo('prop_obelisk', () => new THREE.CylinderGeometry(0.12, 0.24, 1.5, 4).rotateY(Math.PI / 4)), ruins, 0.04, 1.0, 0, 1, 1, 1, 0.06, 0, -0.1));
      g.add(shadowDisc(k, 0.5, 0.4));
      break;
    }
  }
  return g;
}

/* ================================================================== */
/* Empty tower plot pad                                                */
/* ================================================================== */

export function buildPlotPad(k: MeshKit): THREE.Group {
  const g = new THREE.Group();
  const obsidian = k.cel('obsidian', { color: PALETTE.obsidian, rimColor: '#FF5577', rimStrength: 0.38 });
  const obsidianLight = k.cel('obsidianLight', { color: PALETTE.obsidianLight, rimColor: '#C0CCFF', rimStrength: 0.3 });
  g.add(msh(k.geo('plot_pad', () => new THREE.CylinderGeometry(0.9, 1.0, 0.1, 8)), obsidian, 0, 0.05, 0));
  g.add(msh(gCyl8(k), obsidianLight, 0, 0.105, 0, 1.52, 0.04, 1.52, 0, Math.PI / 8));
  const ring = fx(
    new THREE.Mesh(
      k.geo('plot_pad_ring', () => new THREE.TorusGeometry(0.62, 0.022, 5, 24).rotateX(Math.PI / 2)),
      k.hdr('plotRune', PALETTE.crimson, 1.5),
    ),
    0,
  );
  ring.position.y = 0.132;
  ring.castShadow = false;
  g.add(ring);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const stud = msh(gOcta(k), k.hdr('plotRune', PALETTE.crimson, 1.5), Math.cos(a) * 0.8, 0.12, Math.sin(a) * 0.8, 0.1, 0.12, 0.1);
    stud.castShadow = false;
    g.add(stud);
  }
  addGroundGlow(k, g, 0, 0, 1.55, 'plotPadGlow', PALETTE.crimson, 0.28, 0.035);
  return g;
}
