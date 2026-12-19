import * as THREE from 'three';
import { PALETTE } from '../data/palette';
import type {
  EnemyEntity,
  GameState,
  MapDefinition,
  ProjectileEntity,
  TowerEntity,
  WarcampStage,
} from '../types';
import type { BuiltMapScene } from './mapRenderer';
import type { MeshFactory } from './meshFactory';
import { setMaterialHitFlash } from './shaders/celMaterial';
import type { VFXManager } from './vfxManager';

interface EnemyVisual {
  group: THREE.Group;
  body: THREE.Group;
  flashMaterials: THREE.Material[];
  parts: Record<string, THREE.Object3D>;
  auraMat?: THREE.ShaderMaterial;
  hpBarBg: THREE.Mesh;
  hpBarFill: THREE.Mesh;
  hpBarTrim?: THREE.Mesh;
  hpFillWidth: number;
  stunRing: THREE.Mesh;
  shredRing: THREE.Mesh;
  silenceRing: THREE.Mesh;
  sparkTimer: number;
}

interface TowerVisual {
  key: string;
  group: THREE.Group;
  parts: Record<string, THREE.Object3D>;
  fallbackSuppressed: THREE.Mesh;
}

interface MapSceneExtras {
  fogMaterials?: THREE.ShaderMaterial[];
  emberPoints?: THREE.Points;
  emberBasePos?: Float32Array;
}

export class SceneSync {
  private scene: THREE.Scene;
  private factory: MeshFactory;
  private vfx: VFXManager;
  private root = new THREE.Group();

  private enemyVisuals = new Map<number, EnemyVisual>();
  private towerVisuals = new Map<number, TowerVisual>();
  private projVisuals = new Map<number, THREE.Object3D>();
  private stagingGroup = new THREE.Group();
  private lastStagingKey = '';
  private villageLevels = new Map<string, number>();
  private lastWarcampStage: WarcampStage = 1;
  private chimneyTimer = 0;
  private chimneyCursor = 0;

  // Shared health bar geos/mats
  private hpBgGeo = new THREE.PlaneGeometry(0.76, 0.11);
  private hpFillGeo = new THREE.PlaneGeometry(0.72, 0.07);
  private bossHpBgGeo = new THREE.PlaneGeometry(1.75, 0.22);
  private bossHpTrimGeo = new THREE.PlaneGeometry(1.83, 0.28);
  private bossHpFillGeo = new THREE.PlaneGeometry(1.66, 0.14);
  private hpBgMat = new THREE.MeshBasicMaterial({ color: 0x0a0a12, side: THREE.DoubleSide });
  private hpFillMat = new THREE.MeshBasicMaterial({
    color: 0xff2b4a,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  private bossHpTrimMat = new THREE.MeshBasicMaterial({
    color: PALETTE.covenGold,
    side: THREE.DoubleSide,
  });
  private bossHpFillMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(PALETTE.crimsonBright).multiplyScalar(1.35),
    side: THREE.DoubleSide,
    toneMapped: false,
  });

  // Status indicator geos/mats
  private statusRingGeo = new THREE.RingGeometry(0.32, 0.42, 20);
  private shredRingGeo = new THREE.RingGeometry(0.46, 0.56, 8);
  private suppressRingGeo = new THREE.RingGeometry(0.68, 0.84, 6);
  private stunRingMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(PALETTE.covenGold).multiplyScalar(2.4),
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    toneMapped: false,
  });
  private shredRingMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(PALETTE.crimsonBright).multiplyScalar(2.0),
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    toneMapped: false,
  });
  private silenceRingMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(PALETTE.clottingViolet).multiplyScalar(2.1),
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
    toneMapped: false,
  });
  private suppressMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(PALETTE.silverBolt).multiplyScalar(2.6),
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    toneMapped: false,
  });

  // Shared projectile geos & local fallback HDR mats
  private boltGeo = new THREE.OctahedronGeometry(0.14, 0);
  private lanceGeo = new THREE.ConeGeometry(0.11, 1.35, 5);
  private silverBoltGeo = new THREE.ConeGeometry(0.08, 0.92, 5);
  private globGeo = new THREE.SphereGeometry(0.24, 8, 6);
  private skullFallbackGeo = new THREE.OctahedronGeometry(0.24, 1);
  private silverBoltMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(PALETTE.silverBolt).multiplyScalar(2.8),
    toneMapped: false,
  });
  private soulSkullMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(PALETTE.soulTeal).multiplyScalar(2.5),
    toneMapped: false,
  });

  constructor(scene: THREE.Scene, factory: MeshFactory, vfx: VFXManager) {
    this.scene = scene;
    this.factory = factory;
    this.vfx = vfx;
    this.scene.add(this.root);
    this.root.add(this.stagingGroup);
    this.lanceGeo.rotateX(Math.PI / 2);
    this.silverBoltGeo.rotateX(Math.PI / 2);
    this.statusRingGeo.rotateX(-Math.PI / 2);
    this.shredRingGeo.rotateX(-Math.PI / 2);
    this.suppressRingGeo.rotateX(-Math.PI / 2);
  }

  public sync(
    state: GameState,
    map: MapDefinition,
    mapScene: BuiltMapScene,
    camera: THREE.Camera,
    time: number,
    dt: number
  ): void {
    this.factory.updateShaders(time);
    for (const wm of mapScene.waterMaterials) {
      wm.uniforms.uTime.value = time;
    }

    // Optional ground fog shader uniform animation
    const extras = mapScene as BuiltMapScene & MapSceneExtras;
    if (extras.fogMaterials) {
      for (const fm of extras.fogMaterials) {
        if (fm.uniforms?.uTime) fm.uniforms.uTime.value = time;
      }
    }

    // Optional warcamp drifting ash/ember points
    if (extras.emberPoints && extras.emberBasePos) {
      const embAttr = extras.emberPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      const eb = extras.emberBasePos;
      const ec = embAttr.count;
      for (let i = 0; i < ec; i++) {
        const idx = i * 3;
        const ph = i * 1.41;
        const cycle = (time * (0.45 + (i % 5) * 0.12) + ph) % 4.5;
        embAttr.setXYZ(
          i,
          eb[idx] + Math.sin(time * 1.1 + ph) * 0.85,
          eb[idx + 1] + cycle * 1.15,
          eb[idx + 2] + Math.cos(time * 0.95 + ph * 0.8) * 0.85
        );
      }
      embAttr.needsUpdate = true;
    }

    // 1. Warcamp Stage Visibility & Campfire Flicker
    if (state.warcampStage !== this.lastWarcampStage) {
      this.lastWarcampStage = state.warcampStage;
      mapScene.warcampRefs.stage2.visible = state.warcampStage >= 2;
      mapScene.warcampRefs.stage3.visible = state.warcampStage >= 3;
      this.vfx.spawnBurst(map.warcampAnchor.x, 1.6, map.warcampAnchor.z, 26, 'smoke', 5.2);
      this.vfx.spawnRing(map.warcampAnchor.x, map.warcampAnchor.z, 5.5, PALETTE.torchFlame, 0.75);
      this.vfx.flashLight(map.warcampAnchor.x, 2.5, map.warcampAnchor.z, PALETTE.torchFlame, 38, 18, 0.55);
    } else {
      mapScene.warcampRefs.stage2.visible = state.warcampStage >= 2;
      mapScene.warcampRefs.stage3.visible = state.warcampStage >= 3;
    }
    for (const fl of mapScene.warcampRefs.fireFlames) {
      fl.rotation.y += dt * 3.5;
      fl.scale.y = 1.45 + Math.sin(time * 13 + fl.position.x) * 0.25;
    }

    // 2. Cozy Village Gate Lanterns & Damage Feedback
    const hpRatio = state.gateHp / Math.max(1, state.maxGateHp);
    mapScene.gateRefs.lanternMeshes.forEach((lm, idx) => {
      const flicker =
        hpRatio < 0.6 && idx === 0
          ? 0.6 + 0.4 * Math.sin(time * 28) * Math.sin(time * 17)
          : 0.92 + 0.08 * Math.sin(time * 4.5 + idx);
      lm.scale.setScalar(0.95 + flicker * 0.08);
      if (mapScene.gateRefs.lanternLights[idx]) {
        mapScene.gateRefs.lanternLights[idx].intensity = 14 * flicker;
      }
    });
    const tilt = hpRatio < 0.25 ? 0.14 : 0;
    mapScene.gateRefs.leftDoor.rotation.x = tilt;
    mapScene.gateRefs.rightDoor.rotation.x = tilt;

    // 3. Village Civic Buildings
    for (const vb of state.villageBuildings) {
      if (this.villageLevels.get(vb.plotId) !== vb.level) {
        this.villageLevels.set(vb.plotId, vb.level);
        const container = mapScene.villageContainers.get(vb.plotId);
        if (container) {
          while (container.children.length > 0) container.remove(container.children[0]);
          container.add(this.factory.createVillageBuilding(vb.type, vb.level));
        }
      }
      // Swinging belfry bell
      if (vb.type === 'belfry' && vb.level > 0) {
        const container = mapScene.villageContainers.get(vb.plotId);
        const bell = container?.getObjectByName('belfryBell');
        if (bell) bell.rotation.z = Math.sin(time * 2.2) * 0.28;
      }
    }

    // 4. Sync Towers
    this.syncTowers(state.towers, mapScene, time, dt);

    // 4b. Persistent multi-layer GLSL Vein Prism lock-on laser beams
    this.vfx.syncPrismBeams(state.towers, camera, time, dt);

    // 5. Sync Enemies
    this.syncEnemies(state.enemies, camera, time, dt);

    // 6. Sync Projectiles
    this.syncProjectiles(state.projectiles, time);

    // 7. Sync Ground Zones
    this.vfx.syncGroundZones(state.groundZones, time, dt);

    // 7b. Animate ambient valley fireflies drifting over the landscape
    const flyAttr = mapScene.fireflyPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    const base = mapScene.fireflyBasePos;
    const count = flyAttr.count;
    for (let i = 0; i < count; i++) {
      const idx = i * 3;
      const ph = i * 1.13;
      flyAttr.setXYZ(
        i,
        base[idx] + Math.sin(time * 0.65 + ph) * 1.15,
        base[idx + 1] + Math.sin(time * 1.2 + ph * 0.7) * 0.55,
        base[idx + 2] + Math.cos(time * 0.58 + ph * 1.1) * 1.15
      );
    }
    flyAttr.needsUpdate = true;

    // 7c. Animate flickering local firelight pools & billboarded radial lantern halos
    if (mapScene.flickerLights) {
      for (const fl of mapScene.flickerLights) {
        const breath = 0.9 + Math.sin(time * 5.2 + fl.phase) * 0.08 + Math.sin(time * 13.7 + fl.phase) * 0.03;
        fl.light.intensity = fl.baseIntensity * breath;
      }
    }
    if (mapScene.lanternGlows) {
      for (const halo of mapScene.lanternGlows) {
        halo.quaternion.copy(camera.quaternion);
        const bs = (halo.userData.baseScale as number) || 1;
        const ph = (halo.userData.phase as number) || 0;
        halo.scale.setScalar(bs * (0.94 + Math.sin(time * 4.8 + ph) * 0.08));
      }
    }
    // 7d. Gentle village chimney smoke wisps (round-robin across cottages)
    if (mapScene.chimneySources && mapScene.chimneySources.length > 0) {
      this.chimneyTimer += dt;
      if (this.chimneyTimer >= 0.72) {
        this.chimneyTimer = 0;
        const src = mapScene.chimneySources[this.chimneyCursor % mapScene.chimneySources.length];
        this.chimneyCursor++;
        this.vfx.spawnBurst(src.x, src.y, src.z, 1, 'smoke', 0.45);
      }
    }

    // 8. Sync Pre-Wave Diegetic Staging Units outside warcamp
    this.syncStaging(state, map, time);
  }

  private syncTowers(towers: TowerEntity[], mapScene: BuiltMapScene, time: number, dt: number): void {
    const activeIds = new Set<number>();
    const occupiedPlots = new Set<string>();

    for (const t of towers) {
      activeIds.add(t.id);
      occupiedPlots.add(t.plotId);
      const key = `${t.type}_${t.tier}_${t.branch}`;
      let vis = this.towerVisuals.get(t.id);

      if (!vis || vis.key !== key) {
        if (vis) this.root.remove(vis.group);
        const created = this.factory.createTowerMesh(t.type, t.tier, t.branch);
        created.group.position.set(t.x, 0, t.z);

        const fallbackSuppressed = new THREE.Mesh(this.suppressRingGeo, this.suppressMat);
        fallbackSuppressed.position.y = 2.85;
        fallbackSuppressed.visible = false;
        fallbackSuppressed.userData.skipOutline = true;
        created.group.add(fallbackSuppressed);

        this.root.add(created.group);
        vis = { key, ...created, fallbackSuppressed };
        this.towerVisuals.set(t.id, vis);
      }

      // Animate parts (slow down slightly when suppressed)
      const { parts } = vis;
      const animScale = t.suppressedTimer > 0 ? 0.12 : 1.0;

      if (parts.crystal) {
        if (parts.crystal.userData.baseY === undefined) {
          parts.crystal.userData.baseY = parts.crystal.position.y;
        }
        parts.crystal.rotation.y += dt * 1.4 * animScale;
        parts.crystal.position.y =
          (parts.crystal.userData.baseY as number) +
          Math.sin(time * 3.0 + t.id) * 0.08 * animScale;
      }
      if (parts.orbit) {
        parts.orbit.rotation.y += dt * (t.type === 'spire' ? 2.6 : 1.0) * animScale;
        // Flap wings on any orbiting mini bats inside roost
        parts.orbit.traverse((child) => {
          if (child.name === 'leftWing') {
            child.rotation.z = Math.sin(time * 24 + t.id) * 0.55;
          } else if (child.name === 'rightWing') {
            child.rotation.z = -Math.sin(time * 24 + t.id) * 0.55;
          }
        });
      }
      if (parts.turret) {
        parts.turret.rotation.y = t.aimAngle;
        const recoil = t.recoilTimer > 0 ? Math.sin((t.recoilTimer / 0.18) * Math.PI) * 0.22 : 0;
        parts.turret.position.z = -Math.cos(t.aimAngle) * recoil;
        parts.turret.position.x = -Math.sin(t.aimAngle) * recoil;
      }
      if (parts.block0 && parts.block1 && parts.block2) {
        parts.block0.rotation.y += dt * 0.6 * animScale;
        parts.block1.rotation.y -= dt * 0.9 * animScale;
        parts.block2.rotation.y += dt * 1.25 * animScale;
      }
      if (parts.sunRing) {
        parts.sunRing.rotation.y += dt * 1.1 * animScale;
        parts.sunRing.rotation.x = Math.sin(time * 1.5) * 0.15;
      }
      if (parts.liquid) {
        if (parts.liquid.userData.baseY === undefined) {
          parts.liquid.userData.baseY = parts.liquid.position.y;
        }
        parts.liquid.position.y =
          (parts.liquid.userData.baseY as number) + Math.sin(time * 4.5 + t.id) * 0.025;
        parts.liquid.rotation.y += dt * 0.35 * animScale;
      }

      // Vein Prism spinning lens & gyroscope rings (accelerate dramatically with beamHeat!)
      const heatBoost = 1 + t.beamHeat * 5.2;
      if (parts.lens) {
        parts.lens.rotation.y += dt * (t.beamActive ? 3.5 * heatBoost : 1.1) * animScale;
        parts.lens.rotation.x = Math.sin(time * 2.5 + t.id) * 0.18;
      }
      if (parts.ring1) {
        parts.ring1.rotation.y += dt * 1.8 * heatBoost * animScale;
        parts.ring1.rotation.z = Math.sin(time * 1.9 + t.id) * 0.32;
      }
      if (parts.ring2) {
        parts.ring2.rotation.x += dt * 2.2 * heatBoost * animScale;
        parts.ring2.rotation.y -= dt * 1.4 * heatBoost * animScale;
      }

      if (parts.debuff) {
        if (parts.debuff.userData.baseY === undefined) {
          parts.debuff.userData.baseY = parts.debuff.position.y;
        }
        parts.debuff.visible = t.auraDebuffed;
        if (t.auraDebuffed) {
          parts.debuff.rotation.y += dt * 3.0;
          parts.debuff.position.y =
            (parts.debuff.userData.baseY as number) + Math.sin(time * 6) * 0.12;
        }
      }

      if (parts.suppressed) {
        if (parts.suppressed.userData.baseY === undefined) {
          parts.suppressed.userData.baseY = parts.suppressed.position.y;
        }
        parts.suppressed.visible = t.suppressedTimer > 0;
        if (t.suppressedTimer > 0) {
          parts.suppressed.rotation.y += dt * 4.5;
          parts.suppressed.position.y =
            (parts.suppressed.userData.baseY as number) + Math.sin(time * 9) * 0.12;
        }
        vis.fallbackSuppressed.visible = false;
      } else {
        vis.fallbackSuppressed.visible = t.suppressedTimer > 0;
        if (t.suppressedTimer > 0) {
          vis.fallbackSuppressed.rotation.z += dt * 4.2;
          vis.fallbackSuppressed.position.y = 2.95 + Math.sin(time * 10 + t.id) * 0.12;
        }
      }
    }

    // Hide empty rune ring on occupied plots
    for (const [plotId, plinth] of mapScene.plotMeshes.entries()) {
      const ring = plinth.getObjectByName('plotRuneRing');
      if (ring) ring.visible = !occupiedPlots.has(plotId);
    }

    for (const [id, vis] of this.towerVisuals.entries()) {
      if (!activeIds.has(id)) {
        this.root.remove(vis.group);
        this.towerVisuals.delete(id);
      }
    }
  }

  private syncEnemies(enemies: EnemyEntity[], camera: THREE.Camera, time: number, dt: number): void {
    const activeIds = new Set<number>();

    for (const e of enemies) {
      activeIds.add(e.id);
      let vis = this.enemyVisuals.get(e.id);

      if (!vis) {
        const created = this.factory.createEnemy(e.type, e.variant ?? 0);
        const isBoss = e.isBoss || e.type === 'inquisitor';

        const hpBarBg = new THREE.Mesh(
          isBoss ? this.bossHpBgGeo : this.hpBgGeo,
          this.hpBgMat
        );
        hpBarBg.position.y = isBoss
          ? 2.85
          : e.type === 'witch_hunter'
          ? 1.98
          : e.type === 'knight'
          ? 1.72
          : e.type === 'arbalest'
          ? 1.56
          : 1.38;
        hpBarBg.userData.skipOutline = true;
        hpBarBg.visible = isBoss;

        let hpBarTrim: THREE.Mesh | undefined;
        if (isBoss) {
          hpBarTrim = new THREE.Mesh(this.bossHpTrimGeo, this.bossHpTrimMat);
          hpBarTrim.position.set(0, 0, -0.01);
          hpBarTrim.userData.skipOutline = true;
          hpBarBg.add(hpBarTrim);
        }

        const hpBarFill = new THREE.Mesh(
          isBoss ? this.bossHpFillGeo : this.hpFillGeo,
          isBoss ? this.bossHpFillMat : this.hpFillMat
        );
        hpBarFill.position.set(0, 0, 0.01);
        hpBarFill.userData.skipOutline = true;
        hpBarBg.add(hpBarFill);
        created.group.add(hpBarBg);

        // Status indicator rings
        const stunRing = new THREE.Mesh(this.statusRingGeo, this.stunRingMat);
        stunRing.position.y = isBoss ? 2.4 : 1.55;
        stunRing.visible = false;
        stunRing.userData.skipOutline = true;
        created.group.add(stunRing);

        const shredRing = new THREE.Mesh(this.shredRingGeo, this.shredRingMat);
        shredRing.position.y = 0.09;
        shredRing.scale.setScalar(isBoss ? 1.55 : 1.0);
        shredRing.visible = false;
        shredRing.userData.skipOutline = true;
        created.group.add(shredRing);

        const silenceRing = new THREE.Mesh(this.statusRingGeo, this.silenceRingMat);
        silenceRing.position.y = 1.65;
        silenceRing.scale.setScalar(1.25);
        silenceRing.visible = false;
        silenceRing.userData.skipOutline = true;
        created.group.add(silenceRing);

        this.root.add(created.group);
        vis = {
          ...created,
          hpBarBg,
          hpBarFill,
          hpBarTrim,
          hpFillWidth: isBoss ? 1.66 : 0.72,
          stunRing,
          shredRing,
          silenceRing,
          sparkTimer: 0,
        };
        this.enemyVisuals.set(e.id, vis);
      }

      vis.group.position.set(e.x, 0, e.z);
      vis.body.rotation.y = e.heading;

      // Articulated limb / weapon / cape walk cycles
      const p = e.walkPhase;
      const isFrozen = e.stunTimer > 0 || e.snareTimer > 0;
      const swing = isFrozen ? 0 : Math.sin(p);

      if (vis.parts.leftLeg) vis.parts.leftLeg.rotation.x = swing * 0.65;
      if (vis.parts.rightLeg) vis.parts.rightLeg.rotation.x = -swing * 0.65;
      if (vis.parts.leftArm) vis.parts.leftArm.rotation.x = -swing * 0.45;
      if (vis.parts.rightArm) vis.parts.rightArm.rotation.x = swing * 0.45;
      if (vis.parts.shieldArm) vis.parts.shieldArm.rotation.x = -swing * 0.2;
      if (vis.parts.weapon) {
        vis.parts.weapon.rotation.x = -swing * 0.32 + (e.type === 'arbalest' ? -0.2 : 0);
      }
      if (vis.parts.cape) {
        vis.parts.cape.rotation.x = isFrozen ? 0.08 : 0.14 + Math.abs(swing) * 0.18 + Math.sin(time * 4 + e.id) * 0.06;
      }
      if (vis.parts.brazierFlames) {
        vis.parts.brazierFlames.children.forEach((bf, bi) => {
          bf.rotation.y += dt * 9;
          bf.scale.y = 1.45 + Math.sin(time * 20 + bi * 2.1) * 0.3;
        });
      }
      if (vis.parts.seals) {
        vis.parts.seals.rotation.y += dt * 1.1;
      }

      // Archetype motion
      if (e.type === 'militia') {
        vis.body.position.y = isFrozen ? 0 : Math.abs(swing) * 0.12;
        vis.body.rotation.z = swing * 0.11;
      } else if (e.type === 'torchbearer') {
        vis.body.position.y = isFrozen ? 0 : Math.abs(swing) * 0.15;
        if (vis.parts.flame) {
          vis.parts.flame.rotation.y += dt * 10;
          vis.parts.flame.scale.y = 1.35 + Math.sin(time * 22 + e.id) * 0.3;
        }
        vis.sparkTimer += dt;
        if (vis.sparkTimer > 0.18) {
          vis.sparkTimer = 0;
          this.vfx.spawnBurst(e.x, 1.05, e.z, 1, 'orange', 1.2);
        }
      } else if (e.type === 'knight') {
        vis.body.position.y = isFrozen ? 0 : Math.abs(swing) * 0.08;
        vis.body.rotation.z = swing * 0.06;
      } else if (e.type === 'arbalest') {
        vis.body.position.y = isFrozen ? 0 : Math.abs(swing) * 0.09;
        vis.body.rotation.z = swing * 0.05;
      } else if (e.type === 'inquisitor' || e.isBoss) {
        vis.body.position.y = isFrozen ? 0 : Math.abs(swing) * 0.07;
        vis.body.rotation.z = swing * 0.04;
        if (vis.parts.halo) {
          vis.parts.halo.rotation.z += dt * 1.4;
        }
        if (vis.parts.banner) {
          vis.parts.banner.rotation.z = Math.sin(time * 3.8 + e.id) * 0.1;
        }
        if (vis.auraMat) {
          vis.auraMat.uniforms.uTime.value = time;
          vis.auraMat.uniforms.uSilenced.value = e.stunTimer > 0 ? 1.0 : 0.0;
        }
      } else {
        // Witch Hunter eerie glide + swinging censer
        vis.body.position.y = Math.sin(p) * 0.04 + 0.04;
        if (vis.parts.censer) {
          vis.parts.censer.rotation.z = Math.sin(time * 5 + e.id) * 0.38;
        }
        if (vis.auraMat) {
          vis.auraMat.uniforms.uTime.value = time;
          vis.auraMat.uniforms.uSilenced.value = e.mistSilenced || e.stunTimer > 0 ? 1.0 : 0.0;
        }
      }

      // Status feedback rings
      vis.stunRing.visible = e.stunTimer > 0;
      if (e.stunTimer > 0) {
        vis.stunRing.rotation.z += dt * 5.0;
        vis.stunRing.scale.setScalar(1 + Math.sin(time * 12) * 0.1);
      }

      vis.shredRing.visible = e.armorShredTimer > 0;
      if (e.armorShredTimer > 0) {
        vis.shredRing.rotation.z -= dt * 2.2;
      }

      const showSilence = e.mistSilenced && (e.type === 'witch_hunter' || e.type === 'arbalest');
      vis.silenceRing.visible = showSilence;
      if (showSilence) {
        vis.silenceRing.rotation.z += dt * 3.0;
      }

      // Hit Flash override (80ms solid HDR white) + non-accumulating recoil flinch
      const flashVal = e.hitFlashTimer > 0 ? Math.min(1, e.hitFlashTimer / 0.06) : 0;
      const basePitch = e.type === 'torchbearer' && !isFrozen ? 0.16 : 0;
      vis.body.rotation.x = basePitch - flashVal * 0.2;
      for (const fm of vis.flashMaterials) {
        setMaterialHitFlash(fm, flashVal);
      }

      // Boss HP bar is always visible; regular enemies show when damaged
      const ratio = Math.max(0, Math.min(1, e.hp / e.maxHp));
      if (e.isBoss || ratio < 0.995) {
        vis.hpBarBg.visible = true;
        vis.hpBarBg.quaternion.copy(camera.quaternion);
        vis.hpBarFill.scale.x = Math.max(0.01, ratio);
        vis.hpBarFill.position.x = -(1 - ratio) * (vis.hpFillWidth * 0.5);
      } else {
        vis.hpBarBg.visible = false;
      }
    }

    for (const [id, vis] of this.enemyVisuals.entries()) {
      if (!activeIds.has(id)) {
        this.root.remove(vis.group);
        for (const fm of vis.flashMaterials) fm.dispose();
        if (vis.auraMat) vis.auraMat.dispose();
        this.enemyVisuals.delete(id);
      }
    }
  }

  private syncProjectiles(projectiles: ProjectileEntity[], time: number): void {
    const activeIds = new Set<number>();

    for (const p of projectiles) {
      activeIds.add(p.id);
      let mesh = this.projVisuals.get(p.id);
      if (!mesh) {
        if (p.kind === 'bat') {
          mesh = this.factory.createMiniBat();
        } else if (p.kind === 'soul_skull') {
          const optFactory = this.factory as MeshFactory & { createSoulSkull?: () => THREE.Object3D };
          mesh = optFactory.createSoulSkull
            ? optFactory.createSoulSkull()
            : new THREE.Mesh(this.skullFallbackGeo, this.soulSkullMat);
        } else if (p.kind === 'arbalest_bolt') {
          mesh = new THREE.Mesh(this.silverBoltGeo, this.silverBoltMat);
        } else if (p.kind === 'impale_lance') {
          mesh = new THREE.Mesh(this.lanceGeo, this.factory.mats.crimsonImpaleGlow);
        } else if (p.kind === 'cauldron_lob') {
          const isTar = p.slowAmount > 0;
          mesh = new THREE.Mesh(
            this.globGeo,
            isTar ? this.factory.mats.violetGlow : this.factory.mats.torchGlow
          );
        } else {
          mesh = new THREE.Mesh(this.boltGeo, this.factory.mats.crimsonGlow);
        }
        mesh.userData.skipOutline = true;
        this.root.add(mesh);
        this.projVisuals.set(p.id, mesh);
      }

      mesh.position.set(p.x, p.y, p.z);
      if (p.kind === 'impale_lance' || p.kind === 'bat') {
        mesh.lookAt(p.targetX, 0.65, p.targetZ);
        if (p.kind === 'bat') {
          mesh.position.y += Math.sin(time * 28 + p.id) * 0.1;
          const flap = Math.sin(time * 32 + p.id * 1.7) * 0.72;
          const lw = mesh.getObjectByName('leftWing');
          const rw = mesh.getObjectByName('rightWing');
          if (lw) lw.rotation.z = flap;
          if (rw) rw.rotation.z = -flap;
          this.vfx.spawnTrailDot(p.x, p.y, p.z, 'crimson', 0.65);
        } else {
          this.vfx.spawnTrailDot(p.x, p.y, p.z, 'white', 0.9);
        }
      } else if (p.kind === 'soul_skull') {
        mesh.lookAt(p.targetX, 0.7, p.targetZ);
        mesh.position.y += Math.sin(time * 16 + p.id) * 0.12;
        mesh.rotation.z = Math.sin(time * 10 + p.id) * 0.25;
        this.vfx.spawnTrailDot(p.x, p.y, p.z, 'teal', 0.95);
      } else if (p.kind === 'arbalest_bolt') {
        mesh.lookAt(p.targetX, 2.05, p.targetZ);
        this.vfx.spawnTrailDot(p.x, p.y, p.z, 'cyan', 0.72);
      } else if (p.kind === 'cauldron_lob') {
        mesh.rotation.y += 0.28;
        this.vfx.spawnTrailDot(p.x, p.y, p.z, p.slowAmount > 0 ? 'violet' : 'orange', 0.85);
      } else {
        mesh.rotation.y += 0.25;
        this.vfx.spawnTrailDot(p.x, p.y, p.z, 'crimson', 0.62);
      }
    }

    for (const [id, mesh] of this.projVisuals.entries()) {
      if (!activeIds.has(id)) {
        this.root.remove(mesh);
        this.projVisuals.delete(id);
      }
    }
  }

  private syncStaging(state: GameState, map: MapDefinition, time: number): void {
    const key =
      state.phase === 'prep' || state.phase === 'title'
        ? state.stagingUnits.map((s) => `${s.type}`).join(',') + `_w${state.waveNumber}`
        : '';

    if (key !== this.lastStagingKey) {
      this.lastStagingKey = key;
      while (this.stagingGroup.children.length > 0) {
        this.stagingGroup.remove(this.stagingGroup.children[0]);
      }

      if (key !== '') {
        this.stagingGroup.position.set(map.stagingAnchor.x, 0, map.stagingAnchor.z);
        this.stagingGroup.rotation.y = map.stagingAnchor.rotationY;

        for (const unit of state.stagingUnits) {
          const e = this.factory.createEnemy(unit.type, unit.variant ?? 0);
          // Hide huge holy aura rings on staging units so camp stays crisp
          if (e.parts.aura) e.parts.aura.visible = false;
          e.group.position.set(unit.offsetX, 0, unit.offsetZ);
          e.group.scale.setScalar(unit.type === 'inquisitor' ? 0.96 : 0.86);
          e.group.rotation.y = Math.PI * 0.5;
          e.group.userData.phase = unit.phase;
          this.stagingGroup.add(e.group);
        }
      }
    }

    // Subtle idle breathing bob
    for (const child of this.stagingGroup.children) {
      const ph = (child.userData.phase as number) || 0;
      child.position.y = Math.sin(time * 2.4 + ph) * 0.03;
    }
  }

  public clearAll(): void {
    for (const vis of this.enemyVisuals.values()) {
      this.root.remove(vis.group);
      for (const fm of vis.flashMaterials) fm.dispose();
      if (vis.auraMat) vis.auraMat.dispose();
    }
    this.enemyVisuals.clear();

    for (const vis of this.towerVisuals.values()) {
      this.root.remove(vis.group);
    }
    this.towerVisuals.clear();

    for (const mesh of this.projVisuals.values()) {
      this.root.remove(mesh);
    }
    this.projVisuals.clear();

    while (this.stagingGroup.children.length > 0) {
      this.stagingGroup.remove(this.stagingGroup.children[0]);
    }
    this.lastStagingKey = '';
    this.villageLevels.clear();
    this.lastWarcampStage = 1;
  }

  public dispose(): void {
    this.clearAll();
    this.scene.remove(this.root);
    this.hpBgGeo.dispose();
    this.hpFillGeo.dispose();
    this.bossHpBgGeo.dispose();
    this.bossHpTrimGeo.dispose();
    this.bossHpFillGeo.dispose();
    this.hpBgMat.dispose();
    this.hpFillMat.dispose();
    this.bossHpTrimMat.dispose();
    this.bossHpFillMat.dispose();
    this.statusRingGeo.dispose();
    this.shredRingGeo.dispose();
    this.suppressRingGeo.dispose();
    this.stunRingMat.dispose();
    this.shredRingMat.dispose();
    this.silenceRingMat.dispose();
    this.suppressMat.dispose();
    this.boltGeo.dispose();
    this.lanceGeo.dispose();
    this.silverBoltGeo.dispose();
    this.globGeo.dispose();
    this.skullFallbackGeo.dispose();
    this.silverBoltMat.dispose();
    this.soulSkullMat.dispose();
  }
}
