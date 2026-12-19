import * as THREE from 'three';
import { HDR, PALETTE } from '../data/palette';
import type { GroundZoneEntity, SpellId, TowerEntity } from '../types';
import type { RenderEngine } from './engine';
import type { MeshFactory } from './meshFactory';
import {
  createCrimsonSlashMaterial,
  createGroundMistMaterial,
  createPrismHelixMaterial,
  createPrismLaserMaterial,
  createRadialGlowMaterial,
} from './shaders/vfxShaders';

interface Particle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  gravity: number;
  scale0: number;
}

interface ExpandingRing {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  maxScale: number;
}

interface SlashVfx {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  life: number;
  maxLife: number;
}

interface InkSlashVfx {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

interface BeamVfx {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
}

interface LightningSegment {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

interface BoneSpikeVfx {
  group: THREE.Group;
  life: number;
  maxLife: number;
  targetScale: number;
  disposeOnEnd: boolean;
}

interface MeteorVfx {
  group: THREE.Group;
  start: THREE.Vector3;
  end: THREE.Vector3;
  life: number;
  maxLife: number;
  impactRadius: number;
  trailAccum: number;
}

interface VerdictNovaVfx {
  group: THREE.Group;
  pillarInner: THREE.Mesh;
  pillarOuter: THREE.Mesh;
  spikes: THREE.Group;
  life: number;
  maxLife: number;
  materials: THREE.Material[];
}

interface BloodDecal {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

interface PrismBeamVisual {
  group: THREE.Group;
  coreMesh: THREE.Mesh;
  helixMesh: THREE.Mesh;
  sourceGlow: THREE.Mesh;
  impactGlow: THREE.Mesh;
  impactRing: THREE.Mesh;
  focusRing: THREE.Mesh;
  coreMat: THREE.ShaderMaterial;
  helixMat: THREE.ShaderMaterial;
  sourceGlowMat: THREE.ShaderMaterial;
  impactGlowMat: THREE.ShaderMaterial;
  impactRingMat: THREE.MeshBasicMaterial;
  focusRingMat: THREE.MeshBasicMaterial;
  sparkTimer: number;
  lightTimer: number;
}

interface ConstructionPillarVfx {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

interface TransientLight {
  light: THREE.PointLight;
  life: number;
  maxLife: number;
  peakIntensity: number;
  active: boolean;
}

interface MistPuff {
  mesh: THREE.Mesh;
  baseX: number;
  baseZ: number;
  baseY: number;
  phase: number;
  driftRadius: number;
}

interface ZoneEntry {
  group: THREE.Group;
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  mesh2?: THREE.Mesh;
  mat2?: THREE.ShaderMaterial;
  eclipseGroup?: THREE.Group;
  eclipseMats?: THREE.Material[];
  puffs?: MistPuff[];
  moteTimer: number;
  kind: GroundZoneEntity['kind'];
}

interface FloatingText {
  el: HTMLElement;
  worldPos: THREE.Vector3;
  vy: number;
  life: number;
  maxLife: number;
}

const MAX_BLOOD_DECALS = 28;
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vMid = new THREE.Vector3();

export class VFXManager {
  private scene: THREE.Scene;
  private engine: RenderEngine;
  private factory: MeshFactory | null = null;
  private floatRoot: HTMLElement;
  private group = new THREE.Group();

  private particles: Particle[] = [];
  private rings: ExpandingRing[] = [];
  private slashes: SlashVfx[] = [];
  private inkSlashes: InkSlashVfx[] = [];
  private beams: BeamVfx[] = [];
  private pillars: ConstructionPillarVfx[] = [];
  private lightning: LightningSegment[] = [];
  private boneSpikes: BoneSpikeVfx[] = [];
  private meteors: MeteorVfx[] = [];
  private verdicts: VerdictNovaVfx[] = [];
  private decals: BloodDecal[] = [];
  private floaters: FloatingText[] = [];
  private zoneMeshes = new Map<number, ZoneEntry>();
  private prismBeams = new Map<number, PrismBeamVisual>();
  private lightPool: TransientLight[] = [];

  // Shared geometries & materials
  private sparkGeo = new THREE.OctahedronGeometry(0.12, 0);
  private trailGeo = new THREE.OctahedronGeometry(0.09, 0);
  private ringGeo = new THREE.RingGeometry(0.84, 1.0, 44);
  private zoneGeo = new THREE.PlaneGeometry(2, 2);
  private slashGeo = new THREE.PlaneGeometry(6.8, 3.4, 18, 4);
  private beamGeo = new THREE.CylinderGeometry(0.08, 0.08, 1.0, 8);
  private unitCylGeo = new THREE.CylinderGeometry(0.5, 0.5, 1.0, 6);
  private prismBeamGeo = new THREE.CylinderGeometry(0.5, 0.5, 1.0, 16, 1, true);
  private glowQuadGeo = new THREE.PlaneGeometry(1.0, 1.0);
  private focusRingGeo = new THREE.TorusGeometry(0.42, 0.055, 6, 18);
  private constructPillarGeo = new THREE.CylinderGeometry(0.85, 1.05, 6.5, 14, 1, true);
  private pillarGeo = new THREE.CylinderGeometry(0.75, 1.15, 16.0, 14, 1, true);
  private mistPuffGeo = new THREE.SphereGeometry(0.72, 10, 8);
  private decalGeo = new THREE.CircleGeometry(0.65, 10);
  private meteorCoreGeo = new THREE.SphereGeometry(0.42, 10, 8);
  private meteorTailGeo = new THREE.ConeGeometry(0.36, 2.2, 8);
  private coffinSpikeGeo = new THREE.ConeGeometry(0.34, 3.1, 5);
  private moonDiscGeo = new THREE.CircleGeometry(1.75, 36);
  private moonRingGeo = new THREE.RingGeometry(1.9, 2.28, 48);
  private moonOuterGeo = new THREE.RingGeometry(2.65, 2.78, 48);

  private matCrimson = new THREE.MeshBasicMaterial({
    color: new THREE.Color(PALETTE.crimson).multiplyScalar(HDR.crimson),
    toneMapped: false,
  });
  private matInk = new THREE.MeshBasicMaterial({ color: PALETTE.ink });
  private matOrange = new THREE.MeshBasicMaterial({
    color: new THREE.Color(PALETTE.torchFlame).multiplyScalar(HDR.torchFlame),
    toneMapped: false,
  });
  private matViolet = new THREE.MeshBasicMaterial({
    color: new THREE.Color(PALETTE.clottingViolet).multiplyScalar(HDR.violet),
    toneMapped: false,
  });
  private matGold = new THREE.MeshBasicMaterial({
    color: new THREE.Color(PALETTE.covenGold).multiplyScalar(HDR.covenGold),
    toneMapped: false,
  });
  private matWhiteHot = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xfff0f2).multiplyScalar(3.4),
    toneMapped: false,
  });
  private matTeal = new THREE.MeshBasicMaterial({
    color: new THREE.Color(PALETTE.soulTeal).multiplyScalar(HDR.soulTeal),
    toneMapped: false,
  });
  private matCyan = new THREE.MeshBasicMaterial({
    color: new THREE.Color(PALETTE.silverBolt).multiplyScalar(2.6),
    toneMapped: false,
  });
  private matBone = new THREE.MeshStandardMaterial({
    color: PALETTE.boneSpike,
    roughness: 0.72,
    metalness: 0.08,
  });
  private matObsidian = new THREE.MeshStandardMaterial({
    color: PALETTE.obsidian,
    roughness: 0.45,
    metalness: 0.35,
  });
  private matSmoke = new THREE.MeshBasicMaterial({
    color: 0x6c728a,
    transparent: true,
    opacity: 0.65,
  });
  private matMistPuff = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x7d0a24),
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });

  // Reusable Range Ring & Spell Reticle
  private rangeRing: THREE.Mesh;
  private rangeFill: THREE.Mesh;
  private spellReticleCircle: THREE.Mesh;
  private spellReticleArc: THREE.Mesh;

  constructor(engine: RenderEngine, hudRoot: HTMLElement) {
    this.engine = engine;
    this.scene = engine.scene;
    this.scene.add(this.group);

    this.ringGeo.rotateX(-Math.PI / 2);
    this.zoneGeo.rotateX(-Math.PI / 2);
    this.slashGeo.rotateX(-Math.PI / 2);
    this.beamGeo.rotateX(Math.PI / 2);
    this.unitCylGeo.rotateX(Math.PI / 2);
    this.prismBeamGeo.rotateX(Math.PI / 2);
    this.decalGeo.rotateX(-Math.PI / 2);
    this.meteorTailGeo.rotateX(Math.PI / 2);
    this.moonDiscGeo.rotateX(-Math.PI / 2);
    this.moonRingGeo.rotateX(-Math.PI / 2);
    this.moonOuterGeo.rotateX(-Math.PI / 2);

    this.floatRoot = document.createElement('div');
    this.floatRoot.className = 'floating-text-layer';
    hudRoot.appendChild(this.floatRoot);

    // Pooled 3 dynamic transient PointLights for juicy HDR impact flashes
    for (let i = 0; i < 3; i++) {
      const light = new THREE.PointLight(PALETTE.crimson, 0, 14, 1.6);
      light.visible = false;
      this.group.add(light);
      this.lightPool.push({ light, life: 0, maxLife: 0.3, peakIntensity: 0, active: false });
    }

    // Range preview ring + soft interior disc
    const rrGeo = new THREE.RingGeometry(0.955, 1.0, 56);
    rrGeo.rotateX(-Math.PI / 2);
    const rrMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(PALETTE.crimson).multiplyScalar(1.45),
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    this.rangeRing = new THREE.Mesh(rrGeo, rrMat);
    this.rangeRing.position.y = 0.09;
    this.rangeRing.visible = false;
    this.rangeRing.userData.skipOutline = true;
    this.group.add(this.rangeRing);

    const rfGeo = new THREE.CircleGeometry(0.96, 48);
    rfGeo.rotateX(-Math.PI / 2);
    const rfMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(PALETTE.crimson),
      transparent: true,
      opacity: 0.09,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.rangeFill = new THREE.Mesh(rfGeo, rfMat);
    this.rangeFill.position.y = 0.085;
    this.rangeFill.visible = false;
    this.rangeFill.userData.skipOutline = true;
    this.group.add(this.rangeFill);

    // Spell targeting reticles
    const srGeo = new THREE.RingGeometry(0.92, 1.0, 48);
    srGeo.rotateX(-Math.PI / 2);
    const srMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(PALETTE.crimsonBright).multiplyScalar(2.0),
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    this.spellReticleCircle = new THREE.Mesh(srGeo, srMat);
    this.spellReticleCircle.position.y = 0.13;
    this.spellReticleCircle.visible = false;
    this.spellReticleCircle.userData.skipOutline = true;
    this.group.add(this.spellReticleCircle);

    const saGeo = new THREE.PlaneGeometry(6.2, 3.0);
    saGeo.rotateX(-Math.PI / 2);
    const saMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(PALETTE.crimson).multiplyScalar(1.85),
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    this.spellReticleArc = new THREE.Mesh(saGeo, saMat);
    this.spellReticleArc.position.y = 0.13;
    this.spellReticleArc.visible = false;
    this.spellReticleArc.userData.skipOutline = true;
    this.group.add(this.spellReticleArc);
  }

  public setMeshFactory(factory: MeshFactory): void {
    this.factory = factory;
  }

  public flashLight(
    x: number,
    y: number,
    z: number,
    color: number,
    intensity = 28,
    distance = 13,
    duration = 0.28
  ): void {
    let slot = this.lightPool.find((l) => !l.active);
    if (!slot) {
      // Reuse the faintest currently running light
      slot = this.lightPool.reduce((a, b) => {
        const ra = a.light.intensity;
        const rb = b.light.intensity;
        return ra < rb ? a : b;
      });
    }
    slot.active = true;
    slot.life = 0;
    slot.maxLife = duration;
    slot.peakIntensity = intensity;
    slot.light.color.setHex(color);
    slot.light.distance = distance;
    slot.light.position.set(x, y, z);
    slot.light.intensity = intensity;
    slot.light.visible = true;
  }

  public showRangeRing(x: number, z: number, radius: number, color: number = PALETTE.crimson): void {
    this.rangeRing.visible = true;
    this.rangeRing.position.set(x, 0.09, z);
    this.rangeRing.scale.set(radius, 1, radius);
    (this.rangeRing.material as THREE.MeshBasicMaterial).color.setHex(color).multiplyScalar(1.45);
    this.rangeFill.visible = true;
    this.rangeFill.position.set(x, 0.085, z);
    this.rangeFill.scale.set(radius, 1, radius);
    (this.rangeFill.material as THREE.MeshBasicMaterial).color.setHex(color);
  }

  public hideRangeRing(): void {
    this.rangeRing.visible = false;
    this.rangeFill.visible = false;
  }

  public updateSpellReticle(
    spell: SpellId | null,
    x: number,
    z: number,
    radius: number,
    angle = 0
  ): void {
    if (!spell) {
      this.spellReticleCircle.visible = false;
      this.spellReticleArc.visible = false;
      return;
    }
    if (spell === 'crimson_swoop') {
      this.spellReticleCircle.visible = false;
      this.spellReticleArc.visible = true;
      this.spellReticleArc.position.set(x, 0.13, z);
      this.spellReticleArc.rotation.y = -angle;
    } else {
      this.spellReticleArc.visible = false;
      this.spellReticleCircle.visible = true;
      this.spellReticleCircle.position.set(x, 0.13, z);
      this.spellReticleCircle.scale.set(radius, 1, radius);
      const col =
        spell === 'blood_eclipse'
          ? PALETTE.torchFlame
          : spell === 'coven_verdict'
          ? PALETTE.covenGold
          : PALETTE.crimsonBright;
      (this.spellReticleCircle.material as THREE.MeshBasicMaterial).color
        .setHex(col)
        .multiplyScalar(2.0);
    }
  }

  public spawnTrailDot(
    x: number,
    y: number,
    z: number,
    palette: 'crimson' | 'orange' | 'violet' | 'gold' | 'white' | 'teal' | 'cyan' = 'crimson',
    scale = 0.85
  ): void {
    if (this.particles.length > 340) return;
    const mat =
      palette === 'orange'
        ? this.matOrange
        : palette === 'violet'
        ? this.matViolet
        : palette === 'gold'
        ? this.matGold
        : palette === 'white'
        ? this.matWhiteHot
        : palette === 'teal'
        ? this.matTeal
        : palette === 'cyan'
        ? this.matCyan
        : this.matCrimson;
    const mesh = new THREE.Mesh(this.trailGeo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(scale);
    mesh.userData.skipOutline = true;
    this.group.add(mesh);
    this.particles.push({
      mesh,
      vx: (Math.random() - 0.5) * 0.45,
      vy: 0.35 + Math.random() * 0.45,
      vz: (Math.random() - 0.5) * 0.45,
      life: 0,
      maxLife: 0.22 + Math.random() * 0.12,
      gravity: 0,
      scale0: scale,
    });
  }

  /**
   * Rising translucent rune pillar for tower construction & upgrade celebrations
   */
  public spawnConstructionPillar(x: number, z: number, color: number = PALETTE.covenGold): void {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(2.4),
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(this.constructPillarGeo, mat);
    mesh.position.set(x, 3.2, z);
    mesh.userData.skipOutline = true;
    this.group.add(mesh);
    this.pillars.push({ mesh, mat, life: 0, maxLife: 0.52 });
    this.flashLight(x, 2.2, z, color, 26, 12, 0.36);
  }

  public spawnBeam(
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    color: number = PALETTE.crimsonBright
  ): void {
    const start = new THREE.Vector3(x1, y1, z1);
    const end = new THREE.Vector3(x2, y2, z2);
    const dist = start.distanceTo(end);

    // Outer ionized crimson sheath
    const outerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(3.1),
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const outer = new THREE.Mesh(this.beamGeo, outerMat);
    outer.position.copy(start).add(end).multiplyScalar(0.5);
    outer.scale.set(2.15, 2.15, Math.max(0.2, dist));
    outer.lookAt(end);
    outer.userData.skipOutline = true;
    this.group.add(outer);
    this.beams.push({ mesh: outer, life: 0, maxLife: 0.28 });

    // Razor white-hot inner railgun core
    const coreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xfff5f6).multiplyScalar(4.0),
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const core = new THREE.Mesh(this.beamGeo, coreMat);
    core.position.copy(start).add(end).multiplyScalar(0.5);
    core.scale.set(0.85, 0.85, Math.max(0.2, dist));
    core.lookAt(end);
    core.userData.skipOutline = true;
    this.group.add(core);
    this.beams.push({ mesh: core, life: 0, maxLife: 0.2 });

    // 3 Mach shock-rings along the rail-lance trajectory
    const dir = new THREE.Vector3().subVectors(end, start).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    [0.25, 0.5, 0.75].forEach((frac, idx) => {
      const p = new THREE.Vector3().lerpVectors(start, end, frac);
      const rMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(color).multiplyScalar(2.6),
        transparent: true,
        opacity: 0.88,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      });
      const ring = new THREE.Mesh(this.ringGeo, rMat);
      ring.position.copy(p);
      ring.quaternion.copy(q);
      ring.scale.setScalar(0.2 + idx * 0.08);
      ring.userData.skipOutline = true;
      this.group.add(ring);
      this.rings.push({ mesh: ring, life: 0, maxLife: 0.24, maxScale: 0.78 + idx * 0.14 });
    });

    this.spawnBurst(x1, y1, z1, 6, 'crimson', 3.4);
    this.spawnRing(x2, z2, 1.55, PALETTE.crimsonBright, 0.28);
    this.flashLight(x2, 1.1, z2, PALETTE.crimsonBright, 26, 11, 0.22);
  }

  /**
   * Persistent multi-layer GLSL Fresnel Vein Prism lock-on laser beams with spiraling
   * plasma containment helices, billboarded muzzle/impact diffraction glows, ground burn ring,
   * molten sparks, and dynamic impact light flashes.
   */
  public syncPrismBeams(
    towers: TowerEntity[],
    camera: THREE.Camera,
    time: number,
    dt: number
  ): void {
    const activeIds = new Set<number>();

    for (const t of towers) {
      if (t.type !== 'prism' || !t.beamActive || t.suppressedTimer > 0) continue;
      activeIds.add(t.id);

      let vis = this.prismBeams.get(t.id);
      if (!vis) {
        const group = new THREE.Group();
        const coreMat = createPrismLaserMaterial();
        const helixMat = createPrismHelixMaterial();
        const sourceGlowMat = createRadialGlowMaterial(PALETTE.crimsonBright, 2.3);
        const impactGlowMat = createRadialGlowMaterial(PALETTE.crimsonBright, 2.6);
        const impactRingMat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(PALETTE.crimsonBright).multiplyScalar(2.4),
          transparent: true,
          opacity: 0.78,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        });
        const focusRingMat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(PALETTE.covenGold).multiplyScalar(2.4),
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        });

        const coreMesh = new THREE.Mesh(this.prismBeamGeo, coreMat);
        const helixMesh = new THREE.Mesh(this.prismBeamGeo, helixMat);
        const sourceGlow = new THREE.Mesh(this.glowQuadGeo, sourceGlowMat);
        const impactGlow = new THREE.Mesh(this.glowQuadGeo, impactGlowMat);
        const impactRing = new THREE.Mesh(this.ringGeo, impactRingMat);
        const focusRing = new THREE.Mesh(this.focusRingGeo, focusRingMat);

        coreMesh.userData.skipOutline = true;
        helixMesh.userData.skipOutline = true;
        sourceGlow.userData.skipOutline = true;
        impactGlow.userData.skipOutline = true;
        impactRing.userData.skipOutline = true;
        focusRing.userData.skipOutline = true;

        group.add(coreMesh, helixMesh, sourceGlow, impactGlow, impactRing, focusRing);
        this.group.add(group);
        vis = {
          group,
          coreMesh,
          helixMesh,
          sourceGlow,
          impactGlow,
          impactRing,
          focusRing,
          coreMat,
          helixMat,
          sourceGlowMat,
          impactGlowMat,
          impactRingMat,
          focusRingMat,
          sparkTimer: 0,
          lightTimer: 0,
        };
        this.prismBeams.set(t.id, vis);
      }

      const heat = Math.max(0, Math.min(1, t.beamHeat));
      const isHelios = t.tier === 3 && t.branch === 'A';
      const sourceY = t.tier === 3 ? 2.85 : t.tier === 2 ? 2.62 : 2.38;
      _vA.set(t.x, sourceY, t.z);
      _vB.set(t.beamTargetX, 0.82, t.beamTargetZ);
      const dist = Math.max(0.2, _vA.distanceTo(_vB));
      _vMid.copy(_vA).add(_vB).multiplyScalar(0.5);

      const pulse = 1 + Math.sin(time * (22 + heat * 24) + t.id) * 0.14;
      const beamRadius = (0.24 + heat * 0.24 + (isHelios ? 0.11 : 0)) * pulse;
      const helixRadius = beamRadius * 1.65;

      // Update GLSL uniforms
      vis.coreMat.uniforms.uTime.value = time;
      vis.coreMat.uniforms.uHeat.value = heat;
      vis.coreMat.uniforms.uLength.value = dist;
      vis.coreMat.uniforms.uBeamColor.value.setHex(isHelios ? 0xff7b28 : PALETTE.crimson);
      vis.coreMat.uniforms.uHotColor.value.setHex(isHelios ? 0xffe48a : 0xff9f38);

      vis.helixMat.uniforms.uTime.value = time;
      vis.helixMat.uniforms.uHeat.value = heat;
      vis.helixMat.uniforms.uLength.value = dist;
      vis.helixMat.uniforms.uColor.value.setHex(isHelios ? PALETTE.covenGold : PALETTE.crimsonBright);

      vis.coreMesh.position.copy(_vMid);
      vis.coreMesh.scale.set(beamRadius, beamRadius, dist);
      vis.coreMesh.lookAt(_vB);

      vis.helixMesh.position.copy(_vMid);
      vis.helixMesh.scale.set(helixRadius, helixRadius, dist);
      vis.helixMesh.lookAt(_vB);

      // Billboarded muzzle & impact soft diffraction glows
      const flareCol = isHelios ? PALETTE.covenGold : PALETTE.crimsonBright;
      vis.sourceGlowMat.uniforms.uColor.value.setHex(flareCol);
      vis.sourceGlowMat.uniforms.uIntensity.value = 1.55 + heat * 0.62;
      vis.sourceGlow.position.copy(_vA);
      vis.sourceGlow.quaternion.copy(camera.quaternion);
      vis.sourceGlow.scale.setScalar((1.45 + heat * 0.85 + (isHelios ? 0.35 : 0)) * pulse);

      vis.impactGlowMat.uniforms.uColor.value.setHex(flareCol);
      vis.impactGlowMat.uniforms.uIntensity.value = 1.75 + heat * 0.78;
      vis.impactGlow.position.copy(_vB);
      vis.impactGlow.quaternion.copy(camera.quaternion);
      vis.impactGlow.scale.setScalar((1.75 + heat * 1.35 + (isHelios ? 0.45 : 0)) * pulse);

      // Spinning emitter focus ring aimed down the laser
      vis.focusRing.position.copy(_vA);
      vis.focusRing.lookAt(_vB);
      vis.focusRing.rotateZ(time * (4.5 + heat * 8.0));
      vis.focusRing.scale.setScalar(0.75 + heat * 0.35);
      vis.focusRingMat.color.setHex(isHelios ? PALETTE.covenGold : PALETTE.crimsonBright).multiplyScalar(1.75);

      // Ground scorch burn ring right beneath target
      vis.impactRing.position.set(t.beamTargetX, 0.08, t.beamTargetZ);
      vis.impactRing.scale.setScalar((0.75 + heat * 0.72 + (isHelios ? 0.25 : 0)) * pulse);
      vis.impactRingMat.color.setHex(isHelios ? PALETTE.covenGold : PALETTE.crimsonBright).multiplyScalar(1.65);
      vis.impactRingMat.opacity = 0.48 + heat * 0.38;

      // Directional molten sparks & heat smoke wisps
      vis.sparkTimer += dt;
      const sparkInterval = Math.max(0.035, 0.085 - heat * 0.045);
      if (vis.sparkTimer >= sparkInterval) {
        vis.sparkTimer = 0;
        this.spawnBurst(
          t.beamTargetX,
          0.78,
          t.beamTargetZ,
          heat > 0.5 ? 3 : 2,
          isHelios ? 'gold' : 'orange',
          3.4 + heat * 2.4
        );
        if (Math.random() < 0.35) {
          this.spawnBurst(t.beamTargetX, 0.9, t.beamTargetZ, 1, 'smoke', 1.4);
        }
      }

      // Dynamic pulsing impact PointLight casting crimson/gold light onto nearby terrain & enemies
      vis.lightTimer += dt;
      if (vis.lightTimer >= 0.11) {
        vis.lightTimer = 0;
        this.flashLight(
          t.beamTargetX,
          1.15,
          t.beamTargetZ,
          isHelios ? PALETTE.covenGold : PALETTE.crimsonBright,
          11 + heat * 10,
          8 + heat * 5,
          0.14
        );
      }
    }

    for (const [id, vis] of this.prismBeams.entries()) {
      if (!activeIds.has(id)) {
        this.group.remove(vis.group);
        vis.coreMat.dispose();
        vis.helixMat.dispose();
        vis.sourceGlowMat.dispose();
        vis.impactGlowMat.dispose();
        vis.impactRingMat.dispose();
        vis.focusRingMat.dispose();
        this.prismBeams.delete(id);
      }
    }
  }

  /**
   * Jagged 3D branching chain lightning bolt (Bloodcoil Arc 3B)
   */
  public spawnChainArc(points: { x: number; y: number; z: number }[]): void {
    if (points.length < 2) return;

    const addSeg = (p1: THREE.Vector3, p2: THREE.Vector3, thickness: number, colorHex: number, dur = 0.22) => {
      const dist = Math.max(0.05, p1.distanceTo(p2));
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(colorHex).multiplyScalar(3.4),
        transparent: true,
        opacity: 0.98,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(this.unitCylGeo, mat);
      mesh.position.copy(p1).add(p2).multiplyScalar(0.5);
      mesh.scale.set(thickness, thickness, dist * 1.04);
      mesh.lookAt(p2);
      mesh.userData.skipOutline = true;
      this.group.add(mesh);
      this.lightning.push({ mesh, mat, life: 0, maxLife: dur });
    };

    for (let i = 0; i < points.length - 1; i++) {
      const a = new THREE.Vector3(points[i].x, points[i].y, points[i].z);
      const b = new THREE.Vector3(points[i + 1].x, points[i + 1].y, points[i + 1].z);
      const subSteps = 4;
      const verts: THREE.Vector3[] = [a];
      for (let s = 1; s < subSteps; s++) {
        const u = s / subSteps;
        const p = new THREE.Vector3().lerpVectors(a, b, u);
        const jitter = i === 0 ? 0.45 : 0.34;
        p.x += (Math.random() - 0.5) * jitter * 2;
        p.y += (Math.random() - 0.35) * jitter * 1.6;
        p.z += (Math.random() - 0.5) * jitter * 2;
        verts.push(p);
      }
      verts.push(b);

      for (let s = 0; s < verts.length - 1; s++) {
        addSeg(verts[s], verts[s + 1], 0.13, PALETTE.chainArc, 0.24);
        addSeg(verts[s], verts[s + 1], 0.05, PALETTE.prismCore, 0.18);
        // Occasional branching twig off mid vertices
        if (s === 1 || s === 2) {
          const twigEnd = verts[s]
            .clone()
            .add(
              new THREE.Vector3(
                (Math.random() - 0.5) * 1.25,
                Math.random() * 0.6 - 0.2,
                (Math.random() - 0.5) * 1.25
              )
            );
          addSeg(verts[s], twigEnd, 0.055, PALETTE.crimsonBright, 0.16);
        }
      }

      // Spark burst at each chained enemy vertex
      this.spawnBurst(b.x, b.y, b.z, 6, 'violet', 4.0);
      this.spawnRing(b.x, b.z, 0.85, PALETTE.chainArc, 0.22);
    }

    const firstHit = points[1];
    this.flashLight(firstHit.x, 1.3, firstHit.z, PALETTE.chainArc, 26, 11, 0.22);
  }

  /**
   * Animated erupting Bone Spike cluster (Bone Crypt / 3A Bone Impaler)
   */
  public spawnBoneSpikes(x: number, z: number, radius: number, kind: string = 'crypt'): void {
    let cluster: THREE.Group;
    let disposeOnEnd = false;

    const optFactory = this.factory as (MeshFactory & { createBoneSpikeCluster?: () => THREE.Group }) | null;
    if (optFactory?.createBoneSpikeCluster) {
      cluster = optFactory.createBoneSpikeCluster();
    } else {
      cluster = new THREE.Group();
      const spikes = kind === 'impaler' ? 9 : 6;
      for (let i = 0; i < spikes; i++) {
        const ang = (i / spikes) * Math.PI * 2 + Math.random() * 0.4;
        const dist = i === 0 ? 0.05 : 0.35 + Math.random() * 0.65;
        const h = i === 0 ? 2.1 : 1.0 + Math.random() * 0.9;
        const cone = new THREE.Mesh(
          this.coffinSpikeGeo,
          i % 3 === 0 ? this.matObsidian : this.matBone
        );
        cone.scale.set(0.55, h / 3.1, 0.55);
        cone.position.set(Math.cos(ang) * dist, h * 0.4, Math.sin(ang) * dist);
        cone.rotation.z = -Math.cos(ang) * 0.24;
        cone.rotation.x = Math.sin(ang) * 0.24;
        cluster.add(cone);
      }
      disposeOnEnd = false;
    }

    const isImpaler = kind === 'impaler';
    const targetScale = (radius / 1.65) * (isImpaler ? 1.2 : 0.95);
    cluster.position.set(x, -0.35, z);
    cluster.rotation.y = Math.random() * Math.PI * 2;
    cluster.scale.set(targetScale, 0.05, targetScale);
    this.group.add(cluster);

    this.boneSpikes.push({
      group: cluster,
      life: 0,
      maxLife: 0.82, // 0.09 up + 0.28 hold + 0.45 retract
      targetScale,
      disposeOnEnd,
    });

    this.spawnRing(x, z, radius * 1.05, isImpaler ? PALETTE.crimsonBright : PALETTE.bone, 0.36);
    this.spawnBurst(x, 0.25, z, isImpaler ? 14 : 9, isImpaler ? 'crimson' : 'smoke', 4.4);
    if (isImpaler) {
      this.flashLight(x, 1.0, z, PALETTE.crimson, 18, 9, 0.22);
    }
  }

  /**
   * Angled crimson meteor streaking down from sky during Blood Eclipse
   */
  public spawnEclipseMeteor(
    startX: number,
    startZ: number,
    targetX: number,
    targetZ: number,
    radius = 1.9
  ): void {
    const group = new THREE.Group();
    const core = new THREE.Mesh(this.meteorCoreGeo, this.matOrange);
    const tail = new THREE.Mesh(this.meteorTailGeo, this.matCrimson);
    tail.position.z = -1.15;
    core.userData.skipOutline = true;
    tail.userData.skipOutline = true;
    group.add(core, tail);

    const start = new THREE.Vector3(startX, 11.5, startZ);
    const end = new THREE.Vector3(targetX, 0.2, targetZ);
    group.position.copy(start);
    group.lookAt(end);
    this.group.add(group);

    // Subtle target telegraph ring
    this.spawnRing(targetX, targetZ, radius * 0.9, PALETTE.torchFlame, 0.25);

    this.meteors.push({
      group,
      start,
      end,
      life: 0,
      maxLife: 0.24,
      impactRadius: radius,
      trailAccum: 0,
    });
  }

  /**
   * Coven Verdict: 12 giant obsidian coffin spikes + vertical light pillar + triple rune rings
   */
  public spawnVerdictNova(x: number, z: number, radius = 4.0): void {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    const materials: THREE.Material[] = [];

    const innerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(PALETTE.prismCore).multiplyScalar(3.6),
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const outerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(PALETTE.crimson).multiplyScalar(HDR.verdict),
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    materials.push(innerMat, outerMat);

    const pillarInner = new THREE.Mesh(this.pillarGeo, innerMat);
    pillarInner.position.y = 8.0;
    pillarInner.scale.set(0.7, 1, 0.7);
    pillarInner.userData.skipOutline = true;

    const pillarOuter = new THREE.Mesh(this.pillarGeo, outerMat);
    pillarOuter.position.y = 8.0;
    pillarOuter.scale.set(1.65, 1, 1.65);
    pillarOuter.userData.skipOutline = true;

    group.add(pillarOuter, pillarInner);

    // 12 giant obsidian coffin spikes erupting outward in a majestic gothic crown
    const spikes = new THREE.Group();
    const count = 12;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2;
      const dist = radius * 0.78;
      const holder = new THREE.Group();
      holder.position.set(Math.cos(ang) * dist, 0, Math.sin(ang) * dist);
      holder.rotation.y = -ang;
      const spike = new THREE.Mesh(
        this.coffinSpikeGeo,
        i % 2 === 0 ? this.matObsidian : this.matCrimson
      );
      spike.position.y = 1.45;
      spike.rotation.z = -0.26;
      holder.add(spike);
      spikes.add(holder);
    }
    group.add(spikes);
    this.group.add(group);

    this.verdicts.push({
      group,
      pillarInner,
      pillarOuter,
      spikes,
      life: 0,
      maxLife: 1.05,
      materials,
    });

    // Triple expanding rune rings + golden blood-drain burst + heavy point light flash
    this.spawnRing(x, z, radius * 1.15, PALETTE.crimsonBright, 0.55);
    this.spawnRing(x, z, radius * 0.92, PALETTE.covenGold, 0.42);
    this.spawnRing(x, z, radius * 0.65, PALETTE.prismCore, 0.3);
    this.spawnBurst(x, 0.85, z, 28, 'gold', 6.5);
    this.spawnBurst(x, 0.65, z, 22, 'crimson', 7.2);
    // Rising golden drain orbs
    for (let i = 0; i < 12; i++) {
      const ang = Math.random() * Math.PI * 2;
      const r = Math.random() * radius * 0.75;
      this.spawnTrailDot(x + Math.cos(ang) * r, 0.6 + Math.random() * 1.4, z + Math.sin(ang) * r, 'gold', 1.45);
    }
    this.flashLight(x, 3.2, z, PALETTE.covenGold, 48, 22, 0.55);
  }

  public spawnBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    palette: 'crimson' | 'orange' | 'violet' | 'gold' | 'smoke' | 'death' | 'teal' | 'cyan',
    speed = 4.2
  ): void {
    for (let i = 0; i < count; i++) {
      if (this.particles.length > 380) break;
      let mat = this.matCrimson;
      if (palette === 'orange') mat = this.matOrange;
      else if (palette === 'violet') mat = this.matViolet;
      else if (palette === 'gold') mat = this.matGold;
      else if (palette === 'teal') mat = this.matTeal;
      else if (palette === 'cyan') mat = this.matCyan;
      else if (palette === 'smoke') mat = this.matSmoke;
      else if (palette === 'death')
        mat = i % 3 === 0 ? this.matInk : i % 5 === 0 ? this.matWhiteHot : this.matCrimson;

      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      mesh.position.set(x, y, z);
      mesh.userData.skipOutline = true;
      const scale0 = palette === 'smoke' ? 2.4 + Math.random() * 1.6 : 0.75 + Math.random() * 1.05;
      mesh.scale.setScalar(scale0);
      this.group.add(mesh);

      const ang = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.9);
      this.particles.push({
        mesh,
        vx: Math.cos(ang) * spd,
        vy: palette === 'smoke' ? 1.8 + Math.random() * 1.8 : 2.2 + Math.random() * 3.4,
        vz: Math.sin(ang) * spd,
        life: 0,
        maxLife: palette === 'smoke' ? 0.72 + Math.random() * 0.4 : 0.34 + Math.random() * 0.28,
        gravity: palette === 'smoke' ? -0.35 : 9.8,
        scale0,
      });
    }
  }

  public spawnRing(
    x: number,
    z: number,
    maxRadius: number,
    color: number = PALETTE.crimson,
    duration = 0.44
  ): void {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(2.0),
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.position.set(x, 0.1, z);
    mesh.scale.setScalar(0.2);
    mesh.userData.skipOutline = true;
    this.group.add(mesh);
    this.rings.push({ mesh, life: 0, maxLife: duration, maxScale: maxRadius });
  }

  /**
   * Persistent fading dark crimson blood splatter decal on enemy kills (pool capped at 28)
   */
  public spawnBloodSplatter(x: number, z: number, scale = 1.0): void {
    if (this.decals.length >= MAX_BLOOD_DECALS) {
      const oldest = this.decals.shift()!;
      this.group.remove(oldest.mesh);
      oldest.mat.dispose();
    }
    const mat = new THREE.MeshBasicMaterial({
      color: 0x4d0414,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.decalGeo, mat);
    mesh.position.set(x, 0.045, z);
    mesh.rotation.y = Math.random() * Math.PI * 2;
    const sx = (0.75 + Math.random() * 0.65) * scale;
    const sz = (0.65 + Math.random() * 0.7) * scale;
    mesh.scale.set(sx, 1, sz);
    mesh.userData.skipOutline = true;
    this.group.add(mesh);
    this.decals.push({ mesh, mat, life: 0, maxLife: 12.0 });
  }

  /**
   * Upgraded triple-layered Hades-style Crimson Swoop slash ribbons
   */
  public spawnCrimsonSlash(x: number, z: number, angle: number): void {
    // Layer 1: Primary wide sweeping crimson crescent
    const mat1 = createCrimsonSlashMaterial();
    const m1 = new THREE.Mesh(this.slashGeo, mat1);
    m1.position.set(x, 0.78, z);
    m1.rotation.y = -angle;
    m1.userData.skipOutline = true;
    this.group.add(m1);
    this.slashes.push({ mesh: m1, mat: mat1, life: 0, maxLife: 0.48 });

    // Layer 2: Crossed white-hot leading edge echo
    const mat2 = createCrimsonSlashMaterial();
    const m2 = new THREE.Mesh(this.slashGeo, mat2);
    m2.position.set(x, 1.08, z);
    m2.rotation.y = -angle + 0.16;
    m2.scale.set(0.92, 1, 0.72);
    m2.userData.skipOutline = true;
    this.group.add(m2);
    this.slashes.push({ mesh: m2, mat: mat2, life: -0.05, maxLife: 0.42 });

    // Layer 3: Ink-black speed echo blade trailing beneath
    const inkMat = new THREE.MeshBasicMaterial({
      color: PALETTE.ink,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const m3 = new THREE.Mesh(this.slashGeo, inkMat);
    m3.position.set(x, 0.62, z);
    m3.rotation.y = -angle - 0.12;
    m3.scale.set(1.04, 1, 0.85);
    m3.userData.skipOutline = true;
    this.group.add(m3);
    this.inkSlashes.push({ mesh: m3, mat: inkMat, life: 0, maxLife: 0.36 });

    this.spawnBurst(x, 0.75, z, 32, 'crimson', 6.4);
    this.spawnBurst(x, 0.9, z, 10, 'gold', 5.0);
    this.spawnRing(x, z, 4.1, PALETTE.crimsonBright, 0.38);
    this.spawnRing(x, z, 2.7, PALETTE.covenGold, 0.28);
    this.flashLight(x, 1.5, z, PALETTE.crimson, 36, 16, 0.3);
  }

  public spawnFloatingText(
    x: number,
    y: number,
    z: number,
    text: string,
    color = '#ffd66b',
    large = false
  ): void {
    const el = document.createElement('div');
    el.className = large ? 'float-text float-text-lg' : 'float-text';
    el.textContent = text;
    el.style.color = color;
    this.floatRoot.appendChild(el);
    this.floaters.push({
      el,
      worldPos: new THREE.Vector3(x, y, z),
      vy: large ? 2.0 : 1.45,
      life: 0,
      maxLife: large ? 1.2 : 0.85,
    });
  }

  public syncGroundZones(zones: GroundZoneEntity[], time: number, dt: number): void {
    const activeIds = new Set<number>();
    for (const z of zones) {
      activeIds.add(z.id);
      let entry = this.zoneMeshes.get(z.id);
      if (!entry) {
        const group = new THREE.Group();
        const isTar = z.kind === 'tar';
        const isMiasma = z.kind === 'miasma';
        const isScorch = z.kind === 'scorch';
        const isEclipse = z.kind === 'blood_eclipse';

        const mat = createGroundMistMaterial(
          isScorch
            ? 0xff5a1f
            : isEclipse
            ? PALETTE.crimson
            : isTar
            ? PALETTE.clottingViolet
            : isMiasma
            ? 0xff451a
            : PALETTE.crimson,
          isScorch
            ? 0x160c0e
            : isEclipse
            ? 0x2a030f
            : isTar
            ? PALETTE.clottingDark
            : isMiasma
            ? 0x6b0c0c
            : 0x450516
        );
        const mesh = new THREE.Mesh(this.zoneGeo, mat);
        mesh.position.set(z.x, isScorch ? 0.05 : 0.08, z.z);
        mesh.scale.set(z.radius, 1, z.radius);
        mesh.userData.skipOutline = true;
        group.add(mesh);

        entry = { group, mesh, mat, moteTimer: 0, kind: z.kind };

        // Blood Mist: layered dual counter-rotating vortex decal + 3D drifting mist puff spheres
        if (z.kind === 'blood_mist') {
          const mat2 = createGroundMistMaterial(PALETTE.crimsonBright, 0x3b0414);
          const mesh2 = new THREE.Mesh(this.zoneGeo, mat2);
          mesh2.position.set(z.x, 0.14, z.z);
          mesh2.scale.set(z.radius * 0.84, 1, z.radius * 0.84);
          mesh2.userData.skipOutline = true;
          group.add(mesh2);
          entry.mesh2 = mesh2;
          entry.mat2 = mat2;

          const puffs: MistPuff[] = [];
          const puffCount = 8;
          for (let i = 0; i < puffCount; i++) {
            const ang = (i / puffCount) * Math.PI * 2;
            const dist = (0.35 + (i % 3) * 0.22) * z.radius;
            const pm = new THREE.Mesh(this.mistPuffGeo, this.matMistPuff);
            const ps = 0.85 + Math.random() * 0.7;
            pm.scale.set(ps * 1.4, ps * 0.55, ps * 1.3);
            const bx = z.x + Math.cos(ang) * dist;
            const bz = z.z + Math.sin(ang) * dist;
            const by = 0.55 + Math.random() * 0.45;
            pm.position.set(bx, by, bz);
            pm.userData.skipOutline = true;
            group.add(pm);
            puffs.push({ mesh: pm, baseX: bx, baseZ: bz, baseY: by, phase: i * 1.17, driftRadius: 0.45 });
          }
          entry.puffs = puffs;
        }

        // Blood Eclipse: floating giant pulsing crimson Blood Moon sigil ring at y = 5.5
        if (isEclipse) {
          const eclipseGroup = new THREE.Group();
          eclipseGroup.position.set(z.x, 5.5, z.z);

          const moonDiscMat = new THREE.MeshBasicMaterial({
            color: new THREE.Color(0x2a050d),
            transparent: true,
            opacity: 0.82,
            side: THREE.DoubleSide,
            depthWrite: false,
          });
          const moonRimMat = new THREE.MeshBasicMaterial({
            color: new THREE.Color(PALETTE.crimson).multiplyScalar(HDR.eclipse),
            transparent: true,
            opacity: 0.95,
            side: THREE.DoubleSide,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            toneMapped: false,
          });
          const moonOuterMat = new THREE.MeshBasicMaterial({
            color: new THREE.Color(PALETTE.covenGold).multiplyScalar(2.2),
            transparent: true,
            opacity: 0.85,
            side: THREE.DoubleSide,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            toneMapped: false,
          });

          const disc = new THREE.Mesh(this.moonDiscGeo, moonDiscMat);
          const rim = new THREE.Mesh(this.moonRingGeo, moonRimMat);
          const outer = new THREE.Mesh(this.moonOuterGeo, moonOuterMat);
          disc.userData.skipOutline = true;
          rim.userData.skipOutline = true;
          outer.userData.skipOutline = true;

          eclipseGroup.add(disc, rim, outer);
          group.add(eclipseGroup);
          entry.eclipseGroup = eclipseGroup;
          entry.eclipseMats = [moonDiscMat, moonRimMat, moonOuterMat];
        }

        this.group.add(group);
        this.zoneMeshes.set(z.id, entry);
      }

      entry.mat.uniforms.uTime.value = z.kind === 'scorch' ? 0.5 : time;
      const remain = Math.max(0, z.duration - z.elapsed);
      const fadeIn = Math.min(1, z.elapsed / 0.22);
      const fadeOut = Math.min(1, remain / (z.kind === 'scorch' ? 1.4 : 0.55));
      const baseOpacity = z.kind === 'scorch' ? 0.65 : 0.8;
      entry.mat.uniforms.uOpacity.value = baseOpacity * fadeIn * fadeOut;

      if (entry.mesh2 && entry.mat2) {
        entry.mesh2.rotation.y = -time * 0.65;
        entry.mat2.uniforms.uTime.value = -time * 1.15;
        entry.mat2.uniforms.uOpacity.value = 0.5 * fadeIn * fadeOut;
      }

      if (entry.puffs) {
        for (const puff of entry.puffs) {
          puff.mesh.position.x = puff.baseX + Math.sin(time * 0.9 + puff.phase) * puff.driftRadius;
          puff.mesh.position.z = puff.baseZ + Math.cos(time * 0.78 + puff.phase) * puff.driftRadius;
          puff.mesh.position.y = puff.baseY + Math.sin(time * 1.4 + puff.phase) * 0.16;
          puff.mesh.visible = fadeIn * fadeOut > 0.08;
        }
      }

      if (entry.eclipseGroup && entry.eclipseMats) {
        const pulse = 1 + Math.sin(time * 7.5) * 0.06;
        entry.eclipseGroup.scale.setScalar((0.6 + 0.4 * fadeIn) * pulse);
        entry.eclipseGroup.rotation.y += dt * 0.9;
        entry.eclipseMats.forEach((m, idx) => {
          (m as THREE.MeshBasicMaterial).opacity = (idx === 0 ? 0.78 : 0.92) * fadeIn * fadeOut;
        });
      }

      // Ambient rising vortex motes / embers inside active zones
      if (z.kind !== 'scorch') {
        entry.moteTimer += dt;
        const interval = z.kind === 'blood_mist' ? 0.11 : 0.14;
        if (entry.moteTimer > interval) {
          entry.moteTimer = 0;
          const ang = Math.random() * Math.PI * 2;
          const rad = Math.random() * z.radius * 0.84;
          const pal =
            z.kind === 'tar'
              ? 'violet'
              : z.kind === 'miasma' || z.kind === 'blood_eclipse'
              ? 'orange'
              : 'crimson';
          this.spawnTrailDot(
            z.x + Math.cos(ang) * rad,
            z.kind === 'blood_eclipse' ? 0.35 + Math.random() * 0.8 : 0.22,
            z.z + Math.sin(ang) * rad,
            pal,
            z.kind === 'blood_mist' ? 1.0 : 0.85
          );
        }
      }
    }

    for (const [id, entry] of this.zoneMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.group.remove(entry.group);
        entry.mat.dispose();
        entry.mat2?.dispose();
        entry.eclipseMats?.forEach((m) => m.dispose());
        this.zoneMeshes.delete(id);
      }
    }
  }

  public update(dt: number): void {
    // Transient point light flashes
    for (const l of this.lightPool) {
      if (!l.active) continue;
      l.life += dt;
      if (l.life >= l.maxLife) {
        l.active = false;
        l.light.visible = false;
        l.light.intensity = 0;
        continue;
      }
      const t = l.life / l.maxLife;
      l.light.intensity = l.peakIntensity * Math.pow(1 - t, 2);
    }

    // Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.group.remove(p.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y = Math.max(0.05, p.mesh.position.y + p.vy * dt);
      p.mesh.position.z += p.vz * dt;
      const t = p.life / p.maxLife;
      p.mesh.scale.setScalar(p.scale0 * (1 - t * 0.88));
      p.mesh.rotation.x += dt * 4.5;
      p.mesh.rotation.y += dt * 5.2;
    }

    // Expanding shockwave rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life += dt;
      if (r.life >= r.maxLife) {
        this.group.remove(r.mesh);
        (r.mesh.material as THREE.Material).dispose();
        this.rings.splice(i, 1);
        continue;
      }
      const t = r.life / r.maxLife;
      const ease = 1 - Math.pow(1 - t, 3);
      r.mesh.scale.setScalar(0.2 + r.maxScale * ease);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.88;
    }

    // Construction & upgrade rising rune pillars
    for (let i = this.pillars.length - 1; i >= 0; i--) {
      const p = this.pillars[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.group.remove(p.mesh);
        p.mat.dispose();
        this.pillars.splice(i, 1);
        continue;
      }
      const u = p.life / p.maxLife;
      const s = 0.85 + u * 0.55;
      p.mesh.scale.set(s, 1 - u * 0.35, s);
      p.mat.opacity = 0.72 * Math.pow(1 - u, 1.8);
    }

    // Rail-lance beams
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.life += dt;
      if (b.life >= b.maxLife) {
        this.group.remove(b.mesh);
        (b.mesh.material as THREE.Material).dispose();
        this.beams.splice(i, 1);
        continue;
      }
      const t = b.life / b.maxLife;
      b.mesh.scale.x = 1.45 * (1 - t);
      b.mesh.scale.y = 1.45 * (1 - t);
      (b.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.92;
    }

    // Jagged lightning segments
    for (let i = this.lightning.length - 1; i >= 0; i--) {
      const l = this.lightning[i];
      l.life += dt;
      if (l.life >= l.maxLife) {
        this.group.remove(l.mesh);
        l.mat.dispose();
        this.lightning.splice(i, 1);
        continue;
      }
      const t = l.life / l.maxLife;
      l.mat.opacity = (1 - t) * 0.98;
      const flicker = 0.85 + Math.sin(l.life * 80) * 0.25;
      l.mesh.scale.x *= 0.94;
      l.mesh.scale.y *= 0.94;
      l.mat.opacity *= flicker;
    }

    // Animated erupting Bone Spikes (0.09s violent rise, 0.28s hold, 0.45s smooth retract)
    for (let i = this.boneSpikes.length - 1; i >= 0; i--) {
      const b = this.boneSpikes[i];
      b.life += dt;
      if (b.life >= b.maxLife) {
        this.group.remove(b.group);
        this.boneSpikes.splice(i, 1);
        continue;
      }
      let sy: number;
      if (b.life < 0.09) {
        const u = b.life / 0.09;
        sy = 1 - Math.pow(1 - u, 3);
      } else if (b.life < 0.37) {
        sy = 1.0;
      } else {
        const u = (b.life - 0.37) / 0.45;
        sy = Math.max(0.02, 1 - u * u);
      }
      b.group.scale.y = b.targetScale * sy;
      b.group.position.y = -0.35 + sy * 0.38;
    }

    // Falling Blood Eclipse meteors
    for (let i = this.meteors.length - 1; i >= 0; i--) {
      const m = this.meteors[i];
      m.life += dt;
      const u = Math.min(1, m.life / m.maxLife);
      m.group.position.lerpVectors(m.start, m.end, u);
      m.trailAccum += dt;
      if (m.trailAccum >= 0.03) {
        m.trailAccum = 0;
        this.spawnTrailDot(m.group.position.x, m.group.position.y, m.group.position.z, 'orange', 1.35);
      }
      if (u >= 1) {
        this.group.remove(m.group);
        this.meteors.splice(i, 1);
        this.spawnBurst(m.end.x, 0.35, m.end.z, 18, 'orange', 5.6);
        this.spawnBurst(m.end.x, 0.5, m.end.z, 8, 'smoke', 3.4);
        this.spawnRing(m.end.x, m.end.z, m.impactRadius * 1.15, PALETTE.crimsonBright, 0.34);
        this.flashLight(m.end.x, 1.4, m.end.z, PALETTE.torchFlame, 26, 11, 0.24);
      }
    }

    // Coven Verdict light pillars & coffin spikes
    for (let i = this.verdicts.length - 1; i >= 0; i--) {
      const v = this.verdicts[i];
      v.life += dt;
      if (v.life >= v.maxLife) {
        this.group.remove(v.group);
        v.materials.forEach((m) => m.dispose());
        this.verdicts.splice(i, 1);
        continue;
      }
      const u = v.life / v.maxLife;
      const pillarScale = 0.8 + u * 1.45;
      const fade = Math.pow(1 - u, 1.5);
      v.pillarInner.scale.set(0.75 * (1 - u * 0.45), 1, 0.75 * (1 - u * 0.45));
      v.pillarOuter.scale.set(1.65 * pillarScale, 1, 1.65 * pillarScale);
      (v.pillarInner.material as THREE.MeshBasicMaterial).opacity = 0.92 * fade;
      (v.pillarOuter.material as THREE.MeshBasicMaterial).opacity = 0.65 * fade;

      // Coffin spikes erupt fast, hold, then sink
      let spikeY = 1.0;
      if (u < 0.12) spikeY = 1 - Math.pow(1 - u / 0.12, 3);
      else if (u < 0.55) spikeY = 1.0;
      else spikeY = Math.max(0.02, 1 - (u - 0.55) / 0.45);
      v.spikes.scale.y = spikeY;
    }

    // Slash ribbons
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const s = this.slashes[i];
      s.life += dt;
      if (s.life >= s.maxLife) {
        this.group.remove(s.mesh);
        s.mat.dispose();
        this.slashes.splice(i, 1);
        continue;
      }
      const p = Math.max(0, Math.min(1, s.life / s.maxLife));
      s.mesh.visible = s.life >= 0;
      s.mat.uniforms.uProgress.value = p;
    }

    // Ink speed-echo slashes
    for (let i = this.inkSlashes.length - 1; i >= 0; i--) {
      const s = this.inkSlashes[i];
      s.life += dt;
      if (s.life >= s.maxLife) {
        this.group.remove(s.mesh);
        s.mat.dispose();
        this.inkSlashes.splice(i, 1);
        continue;
      }
      const u = s.life / s.maxLife;
      s.mat.opacity = 0.68 * (1 - u);
      s.mesh.scale.x = 1.04 + u * 0.25;
    }

    // Fading blood splatters
    for (let i = this.decals.length - 1; i >= 0; i--) {
      const d = this.decals[i];
      d.life += dt;
      if (d.life >= d.maxLife) {
        this.group.remove(d.mesh);
        d.mat.dispose();
        this.decals.splice(i, 1);
        continue;
      }
      if (d.life > d.maxLife - 2.5) {
        d.mat.opacity = 0.72 * ((d.maxLife - d.life) / 2.5);
      }
    }

    // Floating DOM popups
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.life += dt;
      if (f.life >= f.maxLife) {
        f.el.remove();
        this.floaters.splice(i, 1);
        continue;
      }
      f.worldPos.y += f.vy * dt;
      const pos = this.engine.projectToScreen(f.worldPos);
      f.el.style.transform = `translate(${Math.round(pos.x)}px, ${Math.round(pos.y)}px) translate(-50%, -50%)`;
      f.el.style.opacity = String(1 - Math.pow(f.life / f.maxLife, 2));
    }
  }

  public clearAll(): void {
    for (const p of this.particles) this.group.remove(p.mesh);
    this.particles.length = 0;

    for (const r of this.rings) {
      this.group.remove(r.mesh);
      (r.mesh.material as THREE.Material).dispose();
    }
    this.rings.length = 0;

    for (const b of this.beams) {
      this.group.remove(b.mesh);
      (b.mesh.material as THREE.Material).dispose();
    }
    this.beams.length = 0;

    for (const p of this.pillars) {
      this.group.remove(p.mesh);
      p.mat.dispose();
    }
    this.pillars.length = 0;

    for (const l of this.lightning) {
      this.group.remove(l.mesh);
      l.mat.dispose();
    }
    this.lightning.length = 0;

    for (const b of this.boneSpikes) this.group.remove(b.group);
    this.boneSpikes.length = 0;

    for (const m of this.meteors) this.group.remove(m.group);
    this.meteors.length = 0;

    for (const v of this.verdicts) {
      this.group.remove(v.group);
      v.materials.forEach((m) => m.dispose());
    }
    this.verdicts.length = 0;

    for (const s of this.slashes) {
      this.group.remove(s.mesh);
      s.mat.dispose();
    }
    this.slashes.length = 0;

    for (const s of this.inkSlashes) {
      this.group.remove(s.mesh);
      s.mat.dispose();
    }
    this.inkSlashes.length = 0;

    for (const d of this.decals) {
      this.group.remove(d.mesh);
      d.mat.dispose();
    }
    this.decals.length = 0;

    for (const entry of this.zoneMeshes.values()) {
      this.group.remove(entry.group);
      entry.mat.dispose();
      entry.mat2?.dispose();
      entry.eclipseMats?.forEach((m) => m.dispose());
    }
    this.zoneMeshes.clear();

    for (const vis of this.prismBeams.values()) {
      this.group.remove(vis.group);
      vis.coreMat.dispose();
      vis.helixMat.dispose();
      vis.sourceGlowMat.dispose();
      vis.impactGlowMat.dispose();
      vis.impactRingMat.dispose();
      vis.focusRingMat.dispose();
    }
    this.prismBeams.clear();

    for (const l of this.lightPool) {
      l.active = false;
      l.light.visible = false;
      l.light.intensity = 0;
    }

    for (const f of this.floaters) f.el.remove();
    this.floaters.length = 0;

    this.hideRangeRing();
    this.updateSpellReticle(null, 0, 0, 1);
  }

  public dispose(): void {
    this.clearAll();
    this.floatRoot.remove();
    this.scene.remove(this.group);
    this.sparkGeo.dispose();
    this.trailGeo.dispose();
    this.ringGeo.dispose();
    this.zoneGeo.dispose();
    this.slashGeo.dispose();
    this.beamGeo.dispose();
    this.unitCylGeo.dispose();
    this.prismBeamGeo.dispose();
    this.glowQuadGeo.dispose();
    this.focusRingGeo.dispose();
    this.constructPillarGeo.dispose();
    this.pillarGeo.dispose();
    this.mistPuffGeo.dispose();
    this.decalGeo.dispose();
    this.meteorCoreGeo.dispose();
    this.meteorTailGeo.dispose();
    this.coffinSpikeGeo.dispose();
    this.moonDiscGeo.dispose();
    this.moonRingGeo.dispose();
    this.moonOuterGeo.dispose();
    this.matCrimson.dispose();
    this.matInk.dispose();
    this.matOrange.dispose();
    this.matViolet.dispose();
    this.matGold.dispose();
    this.matWhiteHot.dispose();
    this.matTeal.dispose();
    this.matCyan.dispose();
    this.matBone.dispose();
    this.matObsidian.dispose();
    this.matSmoke.dispose();
    this.matMistPuff.dispose();
  }
}
