import * as THREE from 'three';
import { HDR, PALETTE } from '../data/palette';
import type {
  EnemyType,
  PropType,
  TowerBranch,
  TowerTier,
  TowerType,
  VillageBuildingType,
} from '../types';
import { createCelMaterial, createEmissiveMaterial } from './shaders/celMaterial';
import {
  createBannerWindMaterial,
  createCauldronBoilMaterial,
  createHolyAuraMaterial,
  createTowerAuraMaterial,
} from './shaders/vfxShaders';

export class MeshFactory {
  public readonly mats: Record<string, THREE.Material> = {};
  public readonly geos: Record<string, THREE.BufferGeometry> = {};
  public readonly bannerMaterials: THREE.ShaderMaterial[] = [];
  public readonly cauldronMaterials: THREE.ShaderMaterial[] = [];
  public readonly towerAuraMaterials: THREE.ShaderMaterial[] = [];

  constructor() {
    this.initMaterials();
    this.initGeometries();
  }

  private initMaterials(): void {
    this.mats.obsidian = createCelMaterial({
      color: PALETTE.obsidian,
      rimColor: PALETTE.crimson,
      rimStrength: 0.34,
      rimPower: 2.3,
      pattern: 1,
      patternScale: 1.15,
      patternStrength: 0.28,
    });
    this.mats.obsidianLight = createCelMaterial({
      color: PALETTE.obsidianLight,
      rimColor: PALETTE.moonLight,
      rimStrength: 0.28,
      pattern: 1,
      patternScale: 0.95,
      patternStrength: 0.24,
    });
    this.mats.stoneWall = createCelMaterial({
      color: PALETTE.stoneWall,
      rimColor: PALETTE.moonLight,
      rimStrength: 0.26,
      pattern: 3,
      patternScale: 0.95,
      patternStrength: 0.35,
    });
    this.mats.stoneLight = createCelMaterial({
      color: PALETTE.stoneLight,
      rimColor: PALETTE.moonLight,
      rimStrength: 0.3,
      pattern: 1,
      patternScale: 1.0,
      patternStrength: 0.22,
    });
    this.mats.slateRoof = createCelMaterial({
      color: PALETTE.slateRoof,
      rimColor: PALETTE.lanternAmber,
      rimStrength: 0.25,
      pattern: 4,
      patternScale: 1.35,
      patternStrength: 0.34,
    });
    this.mats.slateRoofWarm = createCelMaterial({
      color: PALETTE.slateRoofWarm,
      rimColor: PALETTE.crimson,
      rimStrength: 0.26,
      pattern: 4,
      patternScale: 1.25,
      patternStrength: 0.36,
    });
    this.mats.slateRoofMoss = createCelMaterial({
      color: PALETTE.slateRoofMoss,
      rimColor: PALETTE.apothecaryEmerald,
      rimStrength: 0.22,
      pattern: 4,
      patternScale: 1.3,
      patternStrength: 0.34,
    });
    this.mats.roofTrim = createCelMaterial({
      color: PALETTE.roofTrim,
      rimColor: PALETTE.moonLight,
      rimStrength: 0.24,
    });
    this.mats.plaster = createCelMaterial({
      color: PALETTE.plaster,
      rimColor: PALETTE.lanternAmber,
      rimStrength: 0.18,
    });
    this.mats.plasterWarm = createCelMaterial({
      color: PALETTE.plasterWarm,
      rimColor: PALETTE.lanternAmber,
      rimStrength: 0.22,
    });
    this.mats.plasterCool = createCelMaterial({
      color: PALETTE.plasterCool,
      rimColor: PALETTE.moonLight,
      rimStrength: 0.22,
    });
    this.mats.woodDark = createCelMaterial({
      color: PALETTE.woodDark,
      rimColor: PALETTE.lanternWarm,
      rimStrength: 0.18,
      pattern: 2,
      patternScale: 1.0,
      patternStrength: 0.36,
    });
    this.mats.woodWarm = createCelMaterial({
      color: PALETTE.woodWarm,
      rimColor: PALETTE.lanternAmber,
      rimStrength: 0.22,
      pattern: 2,
      patternScale: 1.15,
      patternStrength: 0.34,
    });
    this.mats.hay = createCelMaterial({
      color: PALETTE.hay,
      rimColor: PALETTE.lanternAmber,
      rimStrength: 0.22,
      pattern: 2,
      patternScale: 2.2,
      patternStrength: 0.35,
    });
    this.mats.brick = createCelMaterial({
      color: 0x6b3a3a,
      rimColor: PALETTE.forgeGlow,
      rimStrength: 0.22,
      pattern: 3,
      patternScale: 1.8,
      patternStrength: 0.36,
    });
    this.mats.carpetCrimson = createCelMaterial({
      color: PALETTE.carpetCrimson,
      rimColor: PALETTE.crimson,
      rimStrength: 0.22,
    });
    this.mats.iron = createCelMaterial({
      color: PALETTE.ironDark,
      metalness: 0.58,
      roughness: 0.44,
      rimColor: PALETTE.moonLight,
      rimStrength: 0.4,
      specularStrength: 0.32,
      pattern: 5,
      patternScale: 1.1,
      patternStrength: 0.22,
    });
    this.mats.silverBright = createCelMaterial({
      color: PALETTE.silverBright,
      metalness: 0.72,
      roughness: 0.26,
      rimColor: 0xffffff,
      rimStrength: 0.55,
      specularStrength: 0.58,
      pattern: 5,
      patternScale: 1.25,
      patternStrength: 0.18,
    });
    this.mats.brass = createCelMaterial({
      color: PALETTE.brass,
      metalness: 0.7,
      roughness: 0.3,
      rimColor: PALETTE.covenGold,
      rimStrength: 0.44,
      specularStrength: 0.48,
      pattern: 5,
      patternScale: 1.15,
      patternStrength: 0.2,
    });
    this.mats.copper = createCelMaterial({
      color: 0xb86d42,
      metalness: 0.66,
      roughness: 0.34,
      rimColor: PALETTE.forgeGlow,
      rimStrength: 0.36,
      specularStrength: 0.4,
      pattern: 5,
      patternScale: 1.15,
      patternStrength: 0.22,
    });
    this.mats.canvasTent = createCelMaterial({
      color: PALETTE.canvasTent,
      rimColor: PALETTE.torchFlame,
      rimStrength: 0.28,
      pattern: 2,
      patternScale: 1.2,
      patternStrength: 0.14,
    });
    this.mats.crusadeRed = createCelMaterial({
      color: PALETTE.crusadeRed,
      rimColor: PALETTE.crusadeGold,
      rimStrength: 0.28,
    });
    this.mats.crusadeGold = createCelMaterial({
      color: PALETTE.crusadeGold,
      metalness: 0.6,
      roughness: 0.28,
      rimColor: PALETTE.holyAura,
      rimStrength: 0.42,
      specularStrength: 0.44,
    });
    this.mats.foliageDark = createCelMaterial({
      color: PALETTE.foliageDark,
      rimColor: PALETTE.moonLight,
      rimStrength: 0.24,
    });
    this.mats.foliageMid = createCelMaterial({
      color: PALETTE.foliageMid,
      rimColor: PALETTE.moonLight,
      rimStrength: 0.28,
    });
    this.mats.foliageTip = createCelMaterial({
      color: PALETTE.foliageTip,
      rimColor: 0xaad4ff,
      rimStrength: 0.32,
    });
    this.mats.cypressCrimson = createCelMaterial({
      color: PALETTE.cypressCrimson,
      rimColor: PALETTE.crimsonBright,
      rimStrength: 0.26,
    });
    this.mats.cypressTip = createCelMaterial({
      color: PALETTE.cypressTip,
      rimColor: PALETTE.crimsonBright,
      rimStrength: 0.32,
    });
    this.mats.moss = createCelMaterial({
      color: PALETTE.moss,
      rimColor: PALETTE.lanternAmber,
      rimStrength: 0.16,
    });
    this.mats.mossBright = createCelMaterial({
      color: PALETTE.mossBright,
      rimColor: PALETTE.apothecaryEmerald,
      rimStrength: 0.18,
    });
    this.mats.wineryRoof = createCelMaterial({
      color: 0x571b2d,
      rimColor: PALETTE.crimson,
      rimStrength: 0.28,
      pattern: 4,
      patternScale: 1.3,
      patternStrength: 0.34,
    });
    this.mats.boneSpike = createCelMaterial({
      color: PALETTE.boneSpike,
      rimColor: PALETTE.crimsonBright,
      rimStrength: 0.38,
      rimPower: 2.2,
    });
    this.mats.soulDark = createCelMaterial({
      color: PALETTE.soulDark,
      rimColor: PALETTE.soulTeal,
      rimStrength: 0.45,
      rimPower: 2.1,
    });

    // Enemy base materials (crisp contrast against dark slate) + rich squad dye variants
    this.mats.militiaCloak = createCelMaterial({
      color: PALETTE.militiaCloak,
      rimColor: 0xffd7a8,
      rimStrength: 0.45,
      rimPower: 2.2,
    });
    this.mats.militiaOlive = createCelMaterial({
      color: PALETTE.militiaOlive,
      rimColor: 0xd8e0b8,
      rimStrength: 0.4,
      rimPower: 2.3,
    });
    this.mats.militiaSienna = createCelMaterial({
      color: PALETTE.militiaSienna,
      rimColor: 0xffc8a8,
      rimStrength: 0.44,
      rimPower: 2.2,
    });
    this.mats.militiaTunic = createCelMaterial({
      color: PALETTE.militiaTunic,
      rimColor: 0xd8c3a5,
      rimStrength: 0.35,
    });
    this.mats.skin = createCelMaterial({
      color: PALETTE.militiaSkin,
      rimColor: 0xfff0d8,
      rimStrength: 0.36,
      rimPower: 2.4,
    });
    this.mats.torchCoat = createCelMaterial({
      color: PALETTE.torchCoat,
      rimColor: PALETTE.torchFlame,
      rimStrength: 0.62,
      rimPower: 2.0,
    });
    this.mats.knightArmor = createCelMaterial({
      color: PALETTE.knightArmor,
      metalness: 0.54,
      roughness: 0.28,
      rimColor: 0xf4f9ff,
      rimStrength: 0.68,
      rimPower: 2.0,
      specularStrength: 0.54,
      pattern: 5,
      patternScale: 1.4,
      patternStrength: 0.16,
    });
    this.mats.knightBlue = createCelMaterial({
      color: PALETTE.knightBlue,
      rimColor: 0x9cc4ff,
      rimStrength: 0.36,
    });
    this.mats.knightIvory = createCelMaterial({
      color: PALETTE.knightIvory,
      rimColor: PALETTE.holyAura,
      rimStrength: 0.36,
    });
    this.mats.knightVisor = createCelMaterial({
      color: PALETTE.knightVisor,
      rimStrength: 0.12,
    });
    this.mats.witchCoat = createCelMaterial({
      color: PALETTE.witchCoat,
      rimColor: PALETTE.holyAura,
      rimStrength: 0.52,
      rimPower: 2.1,
    });
    this.mats.witchHat = createCelMaterial({
      color: PALETTE.witchHat,
      rimColor: PALETTE.holyAura,
      rimStrength: 0.48,
      rimPower: 2.1,
    });
    this.mats.arbalestCloak = createCelMaterial({
      color: PALETTE.arbalestCloak,
      rimColor: PALETTE.silverBolt,
      rimStrength: 0.52,
      rimPower: 2.1,
    });
    this.mats.arbalestTeal = createCelMaterial({
      color: PALETTE.arbalestTeal,
      rimColor: PALETTE.silverBolt,
      rimStrength: 0.48,
      rimPower: 2.1,
    });
    this.mats.arbalestOlive = createCelMaterial({
      color: PALETTE.arbalestOlive,
      rimColor: 0xd8f0b8,
      rimStrength: 0.44,
      rimPower: 2.2,
    });
    this.mats.arbalestLeather = createCelMaterial({
      color: PALETTE.arbalestLeather,
      rimColor: 0xdcb48e,
      rimStrength: 0.34,
    });
    this.mats.inquisitorWhite = createCelMaterial({
      color: PALETTE.inquisitorWhite,
      metalness: 0.32,
      roughness: 0.32,
      rimColor: PALETTE.holyAura,
      rimStrength: 0.56,
      rimPower: 2.0,
    });
    this.mats.inquisitorGold = createCelMaterial({
      color: PALETTE.inquisitorGold,
      metalness: 0.72,
      roughness: 0.24,
      rimColor: PALETTE.holyAura,
      rimStrength: 0.54,
      specularStrength: 0.62,
      pattern: 5,
      patternScale: 1.4,
      patternStrength: 0.16,
    });
    this.mats.inquisitorCrimson = createCelMaterial({
      color: PALETTE.inquisitorCrimson,
      rimColor: PALETTE.inquisitorGold,
      rimStrength: 0.45,
    });

    // HDR Emissive Materials (bloom triggers > 1.08)
    this.mats.crimsonGlow = createEmissiveMaterial(PALETTE.crimson, HDR.crimson);
    this.mats.crimsonImpaleGlow = createEmissiveMaterial(PALETTE.crimsonBright, HDR.impale);
    this.mats.violetGlow = createEmissiveMaterial(PALETTE.clottingViolet, HDR.violet);
    this.mats.goldGlow = createEmissiveMaterial(PALETTE.covenGold, HDR.covenGold);
    this.mats.lanternGlow = createEmissiveMaterial(PALETTE.lanternAmber, HDR.lantern);
    this.mats.windowGlow = createEmissiveMaterial(PALETTE.windowGlow, HDR.window);
    this.mats.torchGlow = createEmissiveMaterial(PALETTE.torchFlame, HDR.torchFlame);
    this.mats.holyGlow = createEmissiveMaterial(PALETTE.holyAura, HDR.holyAura);
    this.mats.emeraldGlow = createEmissiveMaterial(PALETTE.apothecaryEmerald, HDR.emerald);
    this.mats.wellGlow = createEmissiveMaterial(PALETTE.lanternWarm, 1.4);
    this.mats.soulGlow = createEmissiveMaterial(PALETTE.soulTeal, HDR.soulTeal);
    this.mats.silverBoltGlow = createEmissiveMaterial(PALETTE.silverBolt, 2.5);
    this.mats.forgeGlow = createEmissiveMaterial(PALETTE.forgeGlow, HDR.forge);
    this.mats.roseGlassGlow = createEmissiveMaterial(PALETTE.roseGlass, 2.45, true);
    this.mats.prismCore = createEmissiveMaterial(PALETTE.prismCore, HDR.prismBeam);
    this.mats.chainArcGlow = createEmissiveMaterial(PALETTE.chainArc, 2.9);

    // Reusable village/warcamp banners
    const vBanner = createBannerWindMaterial(0x7c1426, PALETTE.covenGold);
    const wBanner = createBannerWindMaterial(PALETTE.crusadeRed, PALETTE.crusadeGold);
    this.bannerMaterials.push(vBanner, wBanner);
    this.mats.villageBanner = vBanner;
    this.mats.warcampBanner = wBanner;

    // Flat shadow disc under units
    this.mats.groundShadow = new THREE.MeshBasicMaterial({
      color: 0x05050a,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    });
  }

  private initGeometries(): void {
    this.geos.shadowDisc = new THREE.CircleGeometry(0.4, 14);
    this.geos.shadowDisc.rotateX(-Math.PI / 2);

    this.geos.octaCrystal = new THREE.OctahedronGeometry(0.3, 0);
    this.geos.plinth = new THREE.CylinderGeometry(0.94, 1.12, 0.28, 8);
    this.geos.plinthMid = new THREE.CylinderGeometry(0.84, 0.94, 0.1, 8);
    this.geos.plinthCap = new THREE.CylinderGeometry(0.76, 0.83, 0.08, 8);
    this.geos.sphereHead = new THREE.SphereGeometry(0.16, 8, 7);
    this.geos.flame = new THREE.OctahedronGeometry(0.15, 0);
  }

  private addShadowDisc(parent: THREE.Object3D, radius = 0.44): THREE.Mesh {
    const disc = new THREE.Mesh(this.geos.shadowDisc, this.mats.groundShadow);
    disc.position.y = 0.03;
    disc.scale.set(radius / 0.4, 1, radius / 0.4);
    disc.userData.skipOutline = true;
    parent.add(disc);
    return disc;
  }

  private enableShadow(obj: THREE.Object3D): void {
    obj.traverse((child) => {
      if ((child as THREE.Mesh).isMesh && !child.userData.skipOutline) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
  }

  /**
   * Recessed multi-pane leaded gothic window with dark mullions, lintel & sill.
   * Built facing local +Z (rotate parent group for other walls).
   */
  private addLeadedWindow(
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    rotY = 0,
    glowMat?: THREE.Material,
    withFlowerBox = false
  ): THREE.Group {
    const win = new THREE.Group();
    win.position.set(x, y, z);
    win.rotation.y = rotY;

    const frameMat = this.mats.woodDark;
    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, 0.05),
      glowMat ?? this.mats.windowGlow
    );
    glass.position.z = 0.01;
    glass.userData.skipOutline = true;
    win.add(glass);

    // Recessed frame surround
    const frameThick = 0.065;
    const top = new THREE.Mesh(new THREE.BoxGeometry(w + 0.14, frameThick, 0.12), frameMat);
    top.position.set(0, h * 0.5 + 0.02, 0.04);
    win.add(top);
    const sill = new THREE.Mesh(new THREE.BoxGeometry(w + 0.18, frameThick * 1.15, 0.16), this.mats.stoneLight);
    sill.position.set(0, -h * 0.5 - 0.02, 0.06);
    win.add(sill);
    [-w * 0.5 - 0.03, w * 0.5 + 0.03].forEach((sx) => {
      const jamb = new THREE.Mesh(new THREE.BoxGeometry(frameThick, h + 0.06, 0.1), frameMat);
      jamb.position.set(sx, 0, 0.03);
      win.add(jamb);
    });

    // Cross leaded mullions
    const mV = new THREE.Mesh(new THREE.BoxGeometry(0.04, h, 0.09), frameMat);
    mV.position.z = 0.045;
    win.add(mV);
    const mH = new THREE.Mesh(new THREE.BoxGeometry(w, 0.04, 0.09), frameMat);
    mH.position.z = 0.045;
    win.add(mH);

    if (withFlowerBox) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(w + 0.12, 0.14, 0.18), this.mats.woodWarm);
      box.position.set(0, -h * 0.5 - 0.1, 0.13);
      win.add(box);
      const greens = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.12, 0.14), this.mats.mossBright);
      greens.position.set(0, -h * 0.5 - 0.02, 0.14);
      win.add(greens);
      const bloom = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), this.mats.crimsonGlow);
      bloom.position.set(-w * 0.22, -h * 0.5 + 0.05, 0.16);
      bloom.userData.skipOutline = true;
      win.add(bloom);
    }

    parent.add(win);
    return win;
  }

  /**
   * Reusable helper: creates a cluster of 5 jagged obsidian-ivory bone spikes pointing upward.
   */
  public createBoneSpikeCluster(): THREE.Group {
    const cluster = new THREE.Group();
    const specs = [
      { x: 0, z: 0, r: 0.18, h: 1.55, rx: 0.05, rz: -0.04 },
      { x: -0.28, z: 0.18, r: 0.13, h: 1.12, rx: 0.22, rz: 0.28 },
      { x: 0.3, z: 0.14, r: 0.13, h: 1.18, rx: 0.18, rz: -0.3 },
      { x: -0.18, z: -0.28, r: 0.12, h: 0.96, rx: -0.28, rz: 0.18 },
      { x: 0.22, z: -0.26, r: 0.11, h: 0.9, rx: -0.25, rz: -0.22 },
    ];
    for (const s of specs) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(s.r, s.h, 5), this.mats.boneSpike);
      spike.position.set(s.x, s.h * 0.45, s.z);
      spike.rotation.set(s.rx, 0, s.rz);
      cluster.add(spike);
      const root = new THREE.Mesh(new THREE.ConeGeometry(s.r * 1.18, s.h * 0.34, 5), this.mats.obsidian);
      root.position.set(s.x * 1.05, s.h * 0.14, s.z * 1.05);
      root.rotation.set(s.rx, 0, s.rz);
      cluster.add(root);
    }
    const crackGeo = new THREE.RingGeometry(0.18, 0.48, 7);
    crackGeo.rotateX(-Math.PI / 2);
    const crack = new THREE.Mesh(crackGeo, this.mats.crimsonGlow);
    crack.position.y = 0.04;
    crack.userData.skipOutline = true;
    cluster.add(crack);
    this.enableShadow(cluster);
    return cluster;
  }

  /**
   * Reusable helper: floating faceted spectral soul skull (for Crypt 3B Reaper Ossuary projectiles & orbit).
   */
  public createSoulSkull(): THREE.Group {
    const skull = new THREE.Group();
    const cranium = new THREE.Mesh(new THREE.DodecahedronGeometry(0.18, 0), this.mats.boneSpike);
    cranium.scale.set(0.95, 1.05, 1.1);
    skull.add(cranium);

    const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.11, 0.18), this.mats.boneSpike);
    jaw.position.set(0, -0.14, 0.06);
    skull.add(jaw);

    [-0.065, 0.065].forEach((ex) => {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.048, 5, 5), this.mats.soulGlow);
      eye.position.set(ex, 0.02, 0.16);
      eye.userData.skipOutline = true;
      skull.add(eye);
    });

    const wisp = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.42, 6), this.mats.soulGlow);
    wisp.rotation.x = -Math.PI / 2;
    wisp.position.set(0, -0.02, -0.26);
    wisp.userData.skipOutline = true;
    skull.add(wisp);
    return skull;
  }

  // =========================================================================
  // ORNATE OCTAGONAL TOWER PLOT PLINTH
  // =========================================================================
  public createTowerPlinth(): THREE.Group {
    const group = new THREE.Group();
    const base = new THREE.Mesh(this.geos.plinth, this.mats.obsidian);
    base.position.y = 0.14;
    group.add(base);

    const mid = new THREE.Mesh(this.geos.plinthMid, this.mats.stoneWall);
    mid.position.y = 0.29;
    group.add(mid);

    const cap = new THREE.Mesh(this.geos.plinthCap, this.mats.obsidianLight);
    cap.position.y = 0.35;
    group.add(cap);

    // Dual inlaid glowing crimson rune ring on empty plot
    const ringGeo = new THREE.RingGeometry(0.52, 0.67, 8);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(PALETTE.crimson).multiplyScalar(1.5),
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.4;
    ring.userData.skipOutline = true;
    ring.name = 'plotRuneRing';
    group.add(ring);

    // 8 chamfered stone teeth + 4 brass corner studs with tiny ember dots
    const studGeo = new THREE.BoxGeometry(0.16, 0.13, 0.16);
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2 + Math.PI / 4;
      const stud = new THREE.Mesh(studGeo, this.mats.brass);
      stud.position.set(Math.cos(ang) * 0.82, 0.31, Math.sin(ang) * 0.82);
      stud.rotation.y = ang;
      group.add(stud);
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, 0.26), this.mats.stoneLight);
      const rang = (i * Math.PI) / 2;
      rib.position.set(Math.cos(rang) * 0.94, 0.14, Math.sin(rang) * 0.94);
      rib.rotation.y = -rang + Math.PI / 2;
      group.add(rib);
    }

    this.enableShadow(group);
    return group;
  }

  // =========================================================================
  // 6 HIGH-DETAIL ARTICULATED HUMAN ENEMIES
  // =========================================================================
  public createEnemy(type: EnemyType, variant = 0): {
    group: THREE.Group;
    body: THREE.Group;
    flashMaterials: THREE.Material[];
    parts: Record<string, THREE.Object3D>;
    auraMat?: THREE.ShaderMaterial;
  } {
    const group = new THREE.Group();
    const body = new THREE.Group();
    group.add(body);
    const parts: Record<string, THREE.Object3D> = {};
    const flashMaterials: THREE.Material[] = [];
    let auraMat: THREE.ShaderMaterial | undefined;
    const v = Math.abs(Math.floor(variant));

    if (type === 'militia') {
      const mv = v % 4;
      this.addShadowDisc(group, 0.42);
      const cloakPalette = [
        this.mats.militiaCloak,
        this.mats.militiaOlive,
        this.mats.militiaSienna,
        this.mats.obsidianLight,
      ];
      const cloakMat = (cloakPalette[mv] as THREE.MeshStandardMaterial).clone();
      const tunicMat = (this.mats.militiaTunic as THREE.MeshStandardMaterial).clone();
      const skinMat = (this.mats.skin as THREE.MeshStandardMaterial).clone();
      flashMaterials.push(cloakMat, tunicMat, skinMat);
      body.scale.setScalar(0.95 + (mv % 3) * 0.05);

      // Articulated legs/boots
      const leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.24, 0.18), this.mats.woodDark);
      leftLeg.position.set(-0.11, 0.12, 0.02);
      body.add(leftLeg);
      const rightLeg = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.24, 0.18), this.mats.woodDark);
      rightLeg.position.set(0.11, 0.12, 0.02);
      body.add(rightLeg);
      parts.leftLeg = leftLeg;
      parts.rightLeg = rightLeg;

      // Layered belted tunic + satchel pouch + diagonal bandolier
      const tunic = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.36, 0.56, 7), tunicMat);
      tunic.position.y = 0.4;
      body.add(tunic);
      const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.09, 7), this.mats.woodDark);
      belt.position.y = 0.43;
      body.add(belt);
      const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.09, 0.06), this.mats.brass);
      buckle.position.set(0, 0.43, 0.24);
      body.add(buckle);
      const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.12), this.mats.woodWarm);
      pouch.position.set(-0.26, 0.38, 0.08);
      body.add(pouch);

      // Sculpted shoulder cloak
      const cape = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 0.42, 7), cloakMat);
      cape.position.set(0, 0.61, -0.04);
      body.add(cape);
      parts.cape = cape;

      // Articulated off-hand left arm (carries round wooden buckler on variant 3)
      const leftArm = new THREE.Group();
      leftArm.position.set(-0.3, 0.66, 0.06);
      const armMeshL = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.05, 0.34, 5), tunicMat);
      armMeshL.position.y = -0.14;
      leftArm.add(armMeshL);
      if (mv === 3) {
        const buckler = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.05, 8), this.mats.woodWarm);
        buckler.rotation.z = Math.PI / 2;
        buckler.position.set(-0.08, -0.22, 0.14);
        leftArm.add(buckler);
        const boss = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 5), this.mats.iron);
        boss.position.set(-0.11, -0.22, 0.14);
        leftArm.add(boss);
      }
      body.add(leftArm);
      parts.leftArm = leftArm;

      // Head + 4 distinct headgear styles
      const head = new THREE.Mesh(this.geos.sphereHead, skinMat);
      head.position.y = 0.94;
      body.add(head);
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.06), this.mats.knightVisor);
      brow.position.set(0, 0.95, 0.14);
      body.add(brow);
      if (mv === 0) {
        // Wide straw hat
        const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.045, 8), this.mats.hay);
        brim.position.set(0, 1.05, -0.01);
        brim.rotation.x = -0.12;
        body.add(brim);
        const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 0.16, 7), this.mats.hay);
        crown.position.set(0, 1.13, -0.02);
        body.add(crown);
      } else if (mv === 1) {
        // Peaked ragged hood
        const hood = new THREE.Mesh(new THREE.ConeGeometry(0.23, 0.36, 6), cloakMat);
        hood.position.set(0, 1.12, -0.07);
        hood.rotation.x = -0.45;
        body.add(hood);
      } else if (mv === 2) {
        // Leather coif cap
        const coif = new THREE.Mesh(new THREE.SphereGeometry(0.19, 7, 6), this.mats.woodWarm);
        coif.position.set(0, 0.99, -0.02);
        coif.scale.set(1.02, 0.92, 1.08);
        body.add(coif);
      } else {
        // Rusted iron kettle-pot helm
        const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.06, 8), this.mats.iron);
        brim.position.set(0, 1.04, 0);
        body.add(brim);
        const dome = new THREE.Mesh(new THREE.SphereGeometry(0.19, 8, 6), this.mats.iron);
        dome.position.set(0, 1.08, 0);
        dome.scale.set(1, 0.8, 1);
        body.add(dome);
      }

      // 4 distinct militia weapons
      const weapon = new THREE.Group();
      weapon.position.set(0.32, 0.52, 0.14);
      weapon.rotation.x = 0.42;
      if (mv === 0) {
        // 3-prong iron pitchfork
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.03, 1.36, 5), this.mats.woodWarm);
        shaft.position.y = 0.32;
        weapon.add(shaft);
        const cross = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.055, 0.055), this.mats.iron);
        cross.position.y = 0.98;
        weapon.add(cross);
        [-0.11, 0, 0.11].forEach((tx) => {
          const tine = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.3, 4), this.mats.silverBright);
          tine.position.set(tx, 1.14, 0);
          weapon.add(tine);
        });
      } else if (mv === 1) {
        // Curved steel harvest scythe
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.48, 5), this.mats.woodDark);
        shaft.position.y = 0.38;
        weapon.add(shaft);
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.08, 0.04), this.mats.silverBright);
        blade.position.set(-0.24, 1.04, 0);
        blade.rotation.z = 0.34;
        weapon.add(blade);
      } else if (mv === 2) {
        // Heavy woodcutter axe
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.03, 1.1, 5), this.mats.woodWarm);
        shaft.position.y = 0.25;
        weapon.add(shaft);
        const headAxe = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.06), this.mats.iron);
        headAxe.position.set(-0.12, 0.72, 0);
        weapon.add(headAxe);
      } else {
        // Spiked iron-bound club
        const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.032, 0.92, 6), this.mats.woodDark);
        handle.position.y = 0.24;
        weapon.add(handle);
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.16, 4), this.mats.silverBright);
        spike.position.set(0, 0.56, 0.08);
        spike.rotation.x = Math.PI / 2;
        weapon.add(spike);
      }
      body.add(weapon);
      parts.weapon = weapon;
    } else if (type === 'torchbearer') {
      const tv = v % 3;
      this.addShadowDisc(group, 0.4);
      const coatMat = (this.mats.torchCoat as THREE.MeshStandardMaterial).clone();
      const skinMat = (this.mats.skin as THREE.MeshStandardMaterial).clone();
      flashMaterials.push(coatMat, skinMat);

      const leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.26, 0.15), this.mats.woodDark);
      leftLeg.position.set(-0.1, 0.13, 0.06);
      body.add(leftLeg);
      const rightLeg = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.26, 0.15), this.mats.woodDark);
      rightLeg.position.set(0.1, 0.13, -0.06);
      body.add(rightLeg);
      parts.leftLeg = leftLeg;
      parts.rightLeg = rightLeg;

      const coat = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.31, 0.72, 7), coatMat);
      coat.position.y = 0.44;
      coat.rotation.x = 0.2;
      body.add(coat);

      if (tv === 0) {
        // Oil-keg backpack with brass bands & glowing fuse
        const keg = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.32, 8), this.mats.woodWarm);
        keg.position.set(0, 0.56, -0.22);
        keg.rotation.x = 0.2;
        body.add(keg);
        const kegBand = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.02, 5, 8), this.mats.iron);
        kegBand.position.set(0, 0.56, -0.22);
        kegBand.rotation.x = Math.PI / 2 + 0.2;
        body.add(kegBand);
        const fuse = new THREE.Mesh(new THREE.OctahedronGeometry(0.065, 0), this.mats.torchGlow);
        fuse.position.set(0, 0.76, -0.18);
        fuse.userData.skipOutline = true;
        body.add(fuse);
      } else if (tv === 1) {
        // Twin glowing amber hip oil-flasks
        [-0.24, 0.24].forEach((fx) => {
          const flask = new THREE.Mesh(new THREE.OctahedronGeometry(0.1, 0), this.mats.lanternGlow);
          flask.position.set(fx, 0.38, -0.08);
          flask.userData.skipOutline = true;
          body.add(flask);
        });
      } else {
        // Firebomb bandolier across chest
        [-0.1, 0, 0.1].forEach((bx, bi) => {
          const bomb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 6, 5), this.mats.iron);
          bomb.position.set(bx, 0.45 + bi * 0.1, 0.22);
          body.add(bomb);
        });
      }

      const head = new THREE.Mesh(this.geos.sphereHead, skinMat);
      head.position.set(0, 0.89, 0.11);
      head.scale.setScalar(0.95);
      body.add(head);
      if (tv === 0) {
        const hood = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.3, 6), coatMat);
        hood.position.set(0, 1.0, 0.02);
        hood.rotation.x = -0.5;
        body.add(hood);
      } else if (tv === 1) {
        // Face-wrap + brass goggles
        const goggles = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.08, 0.09), this.mats.brass);
        goggles.position.set(0, 0.92, 0.23);
        body.add(goggles);
      } else {
        // Scorched wide-brim hat
        const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.05, 8), this.mats.obsidian);
        brim.position.set(0, 1.02, 0.09);
        brim.rotation.x = -0.18;
        body.add(brim);
      }

      // Billowing gold scarf tail
      const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.055, 5, 8), this.mats.crusadeGold);
      scarf.rotation.x = Math.PI / 2;
      scarf.position.set(0, 0.76, 0.09);
      body.add(scarf);
      const cape = new THREE.Group();
      cape.position.set(-0.04, 0.72, -0.06);
      const tail1 = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.055, 0.42), this.mats.crusadeGold);
      tail1.position.set(-0.04, -0.02, -0.2);
      tail1.rotation.y = 0.22;
      cape.add(tail1);
      const tail2 = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, 0.3), this.mats.crusadeRed);
      tail2.position.set(0.06, -0.04, -0.15);
      tail2.rotation.y = -0.28;
      cape.add(tail2);
      body.add(cape);
      parts.cape = cape;

      // Off-hand arm holding glowing amber oil flask
      const leftArm = new THREE.Group();
      leftArm.position.set(-0.26, 0.6, 0.14);
      const bottle = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), this.mats.lanternGlow);
      bottle.position.set(0, -0.14, 0.12);
      bottle.userData.skipOutline = true;
      leftArm.add(bottle);
      body.add(leftArm);
      parts.leftArm = leftArm;

      // Heavy iron-caged torch + twin-layer flame
      const torchArm = new THREE.Group();
      torchArm.position.set(0.28, 0.58, 0.25);
      torchArm.rotation.x = 0.55;
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.03, 0.82, 5), this.mats.woodDark);
      handle.position.y = 0.3;
      torchArm.add(handle);
      const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.065, 0.2, 6), this.mats.iron);
      cage.position.y = 0.72;
      torchArm.add(cage);
      const flame = new THREE.Mesh(this.geos.flame, this.mats.torchGlow);
      flame.position.y = 0.94;
      flame.scale.set(1.2, 1.95, 1.2);
      flame.userData.skipOutline = true;
      torchArm.add(flame);
      const innerFlame = new THREE.Mesh(this.geos.flame, this.mats.holyGlow);
      innerFlame.position.y = 0.91;
      innerFlame.scale.set(0.58, 1.15, 0.58);
      innerFlame.userData.skipOutline = true;
      torchArm.add(innerFlame);
      body.add(torchArm);
      parts.flame = flame;
      parts.weapon = torchArm;
    } else if (type === 'knight') {
      const kv = v % 3;
      this.addShadowDisc(group, 0.6);
      const heraldry = [this.mats.crusadeRed, this.mats.knightBlue, this.mats.knightIvory][kv];
      const armorMat = (this.mats.knightArmor as THREE.MeshStandardMaterial).clone();
      flashMaterials.push(armorMat);

      const leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.36, 0.24), armorMat);
      leftLeg.position.set(-0.18, 0.18, 0);
      body.add(leftLeg);
      const rightLeg = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.36, 0.24), armorMat);
      rightLeg.position.set(0.18, 0.18, 0);
      body.add(rightLeg);
      parts.leftLeg = leftLeg;
      parts.rightLeg = rightLeg;

      const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.45, 0.44, 6), heraldry);
      skirt.position.y = 0.37;
      body.add(skirt);
      const hem = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.46, 0.065, 6), this.mats.crusadeGold);
      hem.position.y = 0.18;
      body.add(hem);

      const torso = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.74, 0.46), armorMat);
      torso.position.y = 0.76;
      body.add(torso);
      // Gorget neck guard
      const gorget = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.32, 0.12, 8), this.mats.crusadeGold);
      gorget.position.y = 1.13;
      body.add(gorget);
      const chestCrossV = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.48, 0.08), this.mats.crusadeGold);
      chestCrossV.position.set(0, 0.76, 0.25);
      body.add(chestCrossV);
      const chestCrossH = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.08), this.mats.crusadeGold);
      chestCrossH.position.set(0, 0.84, 0.25);
      body.add(chestCrossH);

      const cape = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.92, 0.1), heraldry);
      cape.position.set(0, 0.62, -0.27);
      cape.rotation.x = 0.16;
      body.add(cape);
      parts.cape = cape;

      [-0.44, 0.44].forEach((px) => {
        const p = new THREE.Mesh(new THREE.SphereGeometry(0.23, 8, 6), armorMat);
        p.position.set(px, 1.0, 0);
        p.scale.set(1.06, 0.88, 1.16);
        body.add(p);
        const trim = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.032, 5, 8), this.mats.crusadeGold);
        trim.position.set(px, 0.92, 0);
        trim.rotation.x = Math.PI / 2;
        body.add(trim);
      });

      const helm = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.4, 8), armorMat);
      helm.position.y = 1.28;
      body.add(helm);
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.085, 0.1), this.mats.knightVisor);
      visor.position.set(0, 1.29, 0.21);
      body.add(visor);
      if (kv === 0) {
        // Great Helm w/ golden crest plume
        const plumeBase = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.15, 0.14), this.mats.crusadeGold);
        plumeBase.position.y = 1.5;
        body.add(plumeBase);
        const crest = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.34, 0.52), heraldry);
        crest.position.set(0, 1.58, -0.06);
        body.add(crest);
      } else if (kv === 1) {
        // Winged Templar Sallet
        [-0.26, 0.26].forEach((wx) => {
          const wing = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.42, 4), this.mats.crusadeGold);
          wing.position.set(wx, 1.48, -0.04);
          wing.rotation.z = wx > 0 ? -0.45 : 0.45;
          body.add(wing);
        });
      } else {
        // Tall Barbute plume
        const plume = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.44, 6), this.mats.crusadeRed);
        plume.position.set(0, 1.66, -0.04);
        plume.rotation.x = -0.2;
        body.add(plume);
      }

      // Articulated shield arm
      const shieldArm = new THREE.Group();
      shieldArm.position.set(-0.48, 0.68, 0.32);
      const shield = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.38, 0.13, 6), armorMat);
      shield.rotation.x = Math.PI / 2;
      shield.scale.set(0.92, 1.0, kv === 2 ? 1.65 : 1.46);
      shieldArm.add(shield);
      const shieldCrossV = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.7, 0.16), kv === 1 ? this.mats.knightBlue : this.mats.crusadeGold);
      shieldCrossV.position.set(0, 0, 0.02);
      shieldArm.add(shieldCrossV);
      const shieldCrossH = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.1, 0.16), this.mats.crusadeGold);
      shieldCrossH.position.set(0, 0.1, 0.02);
      shieldArm.add(shieldCrossH);
      body.add(shieldArm);
      parts.shieldArm = shieldArm;

      // 3 distinct knight weapons: Broadsword, Morningstar Mace, Gilded Halberd
      const weapon = new THREE.Group();
      weapon.position.set(0.5, 0.74, 0.14);
      weapon.rotation.x = 0.28;
      if (kv === 0) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.98, 0.045), this.mats.silverBright);
        blade.position.y = 0.5;
        weapon.add(blade);
        const guard = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.075, 0.1), this.mats.crusadeGold);
        weapon.add(guard);
        const pommel = new THREE.Mesh(new THREE.OctahedronGeometry(0.065, 0), this.mats.crusadeGold);
        pommel.position.y = -0.18;
        weapon.add(pommel);
      } else if (kv === 1) {
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.88, 5), this.mats.iron);
        shaft.position.y = 0.36;
        weapon.add(shaft);
        const maceHead = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), this.mats.silverBright);
        maceHead.position.y = 0.82;
        weapon.add(maceHead);
      } else {
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.034, 1.52, 5), this.mats.woodDark);
        shaft.position.y = 0.55;
        weapon.add(shaft);
        const axeBlade = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.34, 0.05), this.mats.silverBright);
        axeBlade.position.set(0.12, 1.12, 0);
        weapon.add(axeBlade);
        const spear = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.34, 4), this.mats.crusadeGold);
        spear.position.y = 1.4;
        weapon.add(spear);
      }
      body.add(weapon);
      parts.weapon = weapon;
    } else if (type === 'arbalest') {
      const av = v % 3;
      this.addShadowDisc(group, 0.44);
      const cloakPalette = [this.mats.arbalestCloak, this.mats.arbalestTeal, this.mats.arbalestOlive];
      const cloakMat = (cloakPalette[av] as THREE.MeshStandardMaterial).clone();
      const leatherMat = (this.mats.arbalestLeather as THREE.MeshStandardMaterial).clone();
      const skinMat = (this.mats.skin as THREE.MeshStandardMaterial).clone();
      flashMaterials.push(cloakMat, leatherMat, skinMat);

      const leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.28, 0.16), this.mats.woodDark);
      leftLeg.position.set(-0.12, 0.14, 0);
      body.add(leftLeg);
      const rightLeg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.28, 0.16), this.mats.woodDark);
      rightLeg.position.set(0.12, 0.14, 0);
      body.add(rightLeg);
      parts.leftLeg = leftLeg;
      parts.rightLeg = rightLeg;

      const jerkin = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.34, 0.68, 7), leatherMat);
      jerkin.position.y = 0.52;
      body.add(jerkin);

      const cape = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.44, 0.72, 7), cloakMat);
      cape.position.set(0, 0.56, -0.07);
      cape.rotation.x = 0.12;
      body.add(cape);
      parts.cape = cape;

      const head = new THREE.Mesh(this.geos.sphereHead, skinMat);
      head.position.y = 0.98;
      body.add(head);
      if (av === 0) {
        const hoodRim = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.06, 5, 8), cloakMat);
        hoodRim.position.set(0, 1.0, 0.04);
        hoodRim.rotation.x = 0.45;
        body.add(hoodRim);
        const hoodPeak = new THREE.Mesh(new THREE.ConeGeometry(0.21, 0.34, 6), cloakMat);
        hoodPeak.position.set(0, 1.12, -0.09);
        hoodPeak.rotation.x = -0.58;
        body.add(hoodPeak);
      } else if (av === 1) {
        // Iron kettle-helm
        const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.06, 8), this.mats.iron);
        brim.position.set(0, 1.07, 0);
        body.add(brim);
        const dome = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), this.mats.iron);
        dome.position.set(0, 1.11, 0);
        body.add(dome);
      } else {
        // Feathered huntsman cap
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.14, 8), cloakMat);
        cap.position.set(0, 1.07, 0);
        body.add(cap);
        const feather = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.34, 4), this.mats.crusadeGold);
        feather.position.set(0.18, 1.24, -0.04);
        feather.rotation.z = -0.4;
        body.add(feather);
      }

      // Back quiver of silver-tipped bolts
      const quiver = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.065, 0.46, 6), this.mats.woodDark);
      quiver.position.set(-0.14, 0.78, -0.25);
      quiver.rotation.z = -0.35;
      body.add(quiver);
      [-0.03, 0.03].forEach((qx) => {
        const boltTip = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.12, 4), this.mats.silverBoltGlow);
        boltTip.position.set(-0.2 + qx, 1.05, -0.25);
        boltTip.userData.skipOutline = true;
        body.add(boltTip);
      });

      // Heavy gleaming silver crossbow held forward
      const xbow = new THREE.Group();
      xbow.position.set(0.18, 0.68, 0.28);
      const stock = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.68), this.mats.woodWarm);
      stock.position.z = 0.18;
      xbow.add(stock);
      const prod = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.06, 0.08), this.mats.silverBright);
      prod.position.set(0, 0.02, 0.46);
      xbow.add(prod);
      const stringL = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.02, 0.02), this.mats.silverBright);
      stringL.position.set(-0.16, 0.02, 0.34);
      stringL.rotation.y = 0.6;
      xbow.add(stringL);
      const stringR = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.02, 0.02), this.mats.silverBright);
      stringR.position.set(0.16, 0.02, 0.34);
      stringR.rotation.y = -0.6;
      xbow.add(stringR);
      const loadedBolt = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.3, 4), this.mats.silverBoltGlow);
      loadedBolt.rotation.x = Math.PI / 2;
      loadedBolt.position.set(0, 0.06, 0.56);
      loadedBolt.userData.skipOutline = true;
      xbow.add(loadedBolt);
      body.add(xbow);
      parts.weapon = xbow;
    } else if (type === 'witch_hunter') {
      const wv = v % 3;
      this.addShadowDisc(group, 0.5);
      const coatMat = (this.mats.witchCoat as THREE.MeshStandardMaterial).clone();
      const skinMat = (this.mats.skin as THREE.MeshStandardMaterial).clone();
      flashMaterials.push(coatMat, skinMat);

      const leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.28, 0.18), this.mats.iron);
      leftLeg.position.set(-0.14, 0.14, 0);
      body.add(leftLeg);
      const rightLeg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.28, 0.18), this.mats.iron);
      rightLeg.position.set(0.14, 0.14, 0);
      body.add(rightLeg);
      parts.leftLeg = leftLeg;
      parts.rightLeg = rightLeg;

      const coat = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.44, 1.15, 8), coatMat);
      coat.position.y = 0.62;
      body.add(coat);

      // Chained scripture tome at hip + brass coat buttons + glowing silver pendant
      const tome = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, 0.2), this.mats.crusadeRed);
      tome.position.set(-0.32, 0.54, 0.08);
      tome.rotation.z = 0.15;
      body.add(tome);
      [0.86, 0.72, 0.56].forEach((by) => {
        const btn = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.06), this.mats.crusadeGold);
        btn.position.set(0, by, 0.27 + (0.86 - by) * 0.25);
        body.add(btn);
      });
      const pendant = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), this.mats.silverBoltGlow);
      pendant.position.set(0, 0.92, 0.27);
      pendant.userData.skipOutline = true;
      body.add(pendant);

      const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.3, 0.1, 8), this.mats.woodDark);
      belt.position.y = 0.65;
      body.add(belt);
      const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.08), this.mats.crusadeGold);
      buckle.position.set(0, 0.65, 0.29);
      body.add(buckle);

      // Layered crimson shoulder mantle
      const cape = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.48, 0.42, 8), this.mats.crusadeRed);
      cape.position.set(0, 0.98, -0.02);
      body.add(cape);
      parts.cape = cape;

      // Crossbow slung on back
      const slungBow = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, 0.06), this.mats.silverBright);
      slungBow.position.set(-0.08, 0.86, -0.3);
      slungBow.rotation.z = 0.45;
      body.add(slungBow);

      const head = new THREE.Mesh(this.geos.sphereHead, skinMat);
      head.position.y = 1.28;
      body.add(head);

      // 3 Witch Hunter headgear styles
      if (wv === 0) {
        const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.54, 0.06, 10), this.mats.witchHat);
        brim.position.y = 1.4;
        body.add(brim);
        const crown = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.6, 8), this.mats.witchHat);
        crown.position.y = 1.68;
        body.add(crown);
        const hatBand = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.25, 0.1, 8), this.mats.crusadeGold);
        hatBand.position.y = 1.46;
        body.add(hatBand);
      } else if (wv === 1) {
        // Inquisitorial tricorne with raven plume
        const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.48, 0.08, 3), this.mats.witchHat);
        brim.position.y = 1.42;
        body.add(brim);
        const plume = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.46, 4), this.mats.crusadeRed);
        plume.position.set(0.28, 1.56, -0.05);
        plume.rotation.z = -0.35;
        body.add(plume);
      } else {
        // Hooded iron inquisitor mask
        const mask = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.28, 6), this.mats.iron);
        mask.position.set(0, 1.28, 0.06);
        body.add(mask);
        const hood = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.5, 6), this.mats.witchHat);
        hood.position.set(0, 1.56, -0.06);
        hood.rotation.x = -0.32;
        body.add(hood);
      }

      // Articulated off-hand holding silver stake
      const leftArm = new THREE.Group();
      leftArm.position.set(-0.34, 0.9, 0.22);
      const stake = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.46, 5), this.mats.silverBright);
      stake.rotation.x = Math.PI / 2;
      stake.position.set(0, -0.1, 0.18);
      leftArm.add(stake);
      body.add(leftArm);
      parts.leftArm = leftArm;

      // Swinging chained golden censer
      const censerArm = new THREE.Group();
      censerArm.position.set(0.4, 0.98, 0.28);
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.52, 5), this.mats.brass);
      rod.position.y = -0.26;
      censerArm.add(rod);
      const censer = new THREE.Mesh(new THREE.OctahedronGeometry(0.17, 0), this.mats.holyGlow);
      censer.position.y = -0.54;
      censer.userData.skipOutline = true;
      censerArm.add(censer);
      body.add(censerArm);
      parts.censer = censerArm;
      parts.weapon = censerArm;

      // Toned-down crisp Holy Aura rotating rune ring (NormalBlending, sub-bloom HDR!)
      auraMat = createHolyAuraMaterial(PALETTE.holyAura);
      const auraGeo = new THREE.PlaneGeometry(10.4, 10.4);
      auraGeo.rotateX(-Math.PI / 2);
      const auraMesh = new THREE.Mesh(auraGeo, auraMat);
      auraMesh.position.y = 0.07;
      auraMesh.userData.skipOutline = true;
      group.add(auraMesh);
      parts.aura = auraMesh;
    } else {
      // BOSS: Grand Inquisitor (~1.45x taller, orbiting seals, animated shoulder flames, glowing visor)
      this.addShadowDisc(group, 0.88);
      const plateMat = (this.mats.inquisitorWhite as THREE.MeshStandardMaterial).clone();
      const goldMat = (this.mats.inquisitorGold as THREE.MeshStandardMaterial).clone();
      flashMaterials.push(plateMat, goldMat);

      const leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.52, 0.34), plateMat);
      leftLeg.position.set(-0.24, 0.26, 0);
      body.add(leftLeg);
      const rightLeg = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.52, 0.34), plateMat);
      rightLeg.position.set(0.24, 0.26, 0);
      body.add(rightLeg);
      parts.leftLeg = leftLeg;
      parts.rightLeg = rightLeg;

      // Heavy crimson-gold crusade skirt
      const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.62, 0.68, 8), this.mats.inquisitorCrimson);
      skirt.position.y = 0.54;
      body.add(skirt);
      const hem = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.63, 0.1, 8), goldMat);
      hem.position.y = 0.24;
      body.add(hem);

      // Massive ivory & gold cuirass
      const chest = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.98, 0.64), plateMat);
      chest.position.y = 1.1;
      body.add(chest);
      const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.72, 0.1), goldMat);
      crossV.position.set(0, 1.12, 0.34);
      body.add(crossV);
      const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.14, 0.1), goldMat);
      crossH.position.set(0, 1.24, 0.34);
      body.add(crossH);

      // Twin animated blazing shoulder braziers!
      const brazierFlames = new THREE.Group();
      [-0.64, 0.64].forEach((px) => {
        const pauldron = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 6), goldMat);
        pauldron.position.set(px, 1.48, 0);
        pauldron.scale.set(1.12, 0.85, 1.15);
        body.add(pauldron);
        const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.13, 0.18, 6), this.mats.iron);
        bowl.position.set(px, 1.72, 0);
        body.add(bowl);
        const blaze = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), this.mats.torchGlow);
        blaze.position.set(px, 1.94, 0);
        blaze.scale.set(1.0, 1.65, 1.0);
        blaze.userData.skipOutline = true;
        brazierFlames.add(blaze);
      });
      body.add(brazierFlames);
      parts.brazierFlames = brazierFlames;

      // Billowing crimson-gold mantle cape
      const cape = new THREE.Mesh(new THREE.BoxGeometry(0.84, 1.38, 0.12), this.mats.inquisitorCrimson);
      cape.position.set(0, 0.94, -0.38);
      cape.rotation.x = 0.18;
      body.add(cape);
      parts.cape = cape;

      // Towering back-mounted Crusade War-Standard Banner + 3 orbiting parchment seals!
      const bannerGroup = new THREE.Group();
      bannerGroup.position.set(0, 1.5, -0.44);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 2.25, 6), goldMat);
      pole.position.y = 0.85;
      bannerGroup.add(pole);
      const crossBar = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.08, 0.08), goldMat);
      crossBar.position.y = 1.82;
      bannerGroup.add(crossBar);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 1.55, 3, 5), this.mats.warcampBanner);
      flag.position.set(0, 1.05, -0.02);
      flag.userData.skipOutline = true;
      bannerGroup.add(flag);
      const topper = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), this.mats.holyGlow);
      topper.position.y = 2.08;
      topper.userData.skipOutline = true;
      bannerGroup.add(topper);
      body.add(bannerGroup);
      parts.banner = bannerGroup;

      const seals = new THREE.Group();
      seals.position.set(0, 1.8, 0);
      for (let i = 0; i < 3; i++) {
        const ang = (i * Math.PI * 2) / 3;
        const seal = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, 0.04), this.mats.canvasTent);
        seal.position.set(Math.cos(ang) * 0.95, (i % 2) * 0.18, Math.sin(ang) * 0.95);
        seal.rotation.y = -ang;
        seals.add(seal);
      }
      body.add(seals);
      parts.seals = seals;

      // Crowned golden sun-helm + glowing golden visor eyes + toned-down radiant halo crest
      const helm = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.48, 8), goldMat);
      helm.position.y = 1.82;
      body.add(helm);
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.1, 0.12), this.mats.knightVisor);
      visor.position.set(0, 1.82, 0.25);
      body.add(visor);
      const eyeGlow = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.045, 0.04), this.mats.goldGlow);
      eyeGlow.position.set(0, 1.82, 0.31);
      eyeGlow.userData.skipOutline = true;
      body.add(eyeGlow);

      const halo = new THREE.Group();
      halo.position.set(0, 2.02, -0.1);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.055, 6, 16), this.mats.holyGlow);
      ring.userData.skipOutline = true;
      halo.add(ring);
      for (let i = 0; i < 8; i++) {
        const ang = (i * Math.PI) / 4;
        const ray = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.28, 4), this.mats.holyGlow);
        ray.position.set(Math.cos(ang) * 0.56, Math.sin(ang) * 0.56, 0);
        ray.rotation.z = ang - Math.PI / 2;
        ray.userData.skipOutline = true;
        halo.add(ray);
      }
      body.add(halo);
      parts.halo = halo;

      // Articulated gilded tower reliquary shield
      const shieldArm = new THREE.Group();
      shieldArm.position.set(-0.68, 0.98, 0.42);
      const shield = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.48, 0.16, 6), plateMat);
      shield.rotation.x = Math.PI / 2;
      shield.scale.set(0.94, 1.0, 1.56);
      shieldArm.add(shield);
      const sCross = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.92, 0.2), goldMat);
      sCross.position.set(0, 0, 0.02);
      shieldArm.add(sCross);
      const sGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), this.mats.holyGlow);
      sGem.position.set(0, 0.06, 0.12);
      sGem.userData.skipOutline = true;
      shieldArm.add(sGem);
      body.add(shieldArm);
      parts.shieldArm = shieldArm;

      // Giant blazing gilded greatsword
      const sword = new THREE.Group();
      sword.position.set(0.72, 1.06, 0.22);
      sword.rotation.x = 0.24;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.65, 0.06), this.mats.holyGlow);
      blade.position.y = 0.86;
      blade.userData.skipOutline = true;
      sword.add(blade);
      const fuller = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.25, 0.08), goldMat);
      fuller.position.y = 0.72;
      sword.add(fuller);
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.15), goldMat);
      sword.add(guard);
      const pommel = new THREE.Mesh(new THREE.OctahedronGeometry(0.1, 0), goldMat);
      pommel.position.y = -0.26;
      sword.add(pommel);
      body.add(sword);
      parts.weapon = sword;

      // Toned-down crisp pulsing golden ground rune ring
      auraMat = createHolyAuraMaterial(PALETTE.inquisitorGold);
      const auraGeo = new THREE.PlaneGeometry(12.4, 12.4);
      auraGeo.rotateX(-Math.PI / 2);
      const auraMesh = new THREE.Mesh(auraGeo, auraMat);
      auraMesh.position.y = 0.075;
      auraMesh.userData.skipOutline = true;
      group.add(auraMesh);
      parts.aura = auraMesh;
    }

    this.enableShadow(body);
    return { group, body, flashMaterials, parts, auraMat };
  }

  // =========================================================================
  // 5 ULTRA-DETAILED VAMPIRE TOWERS (20 DISTINCT SILHOUETTES!)
  // =========================================================================
  public createTowerMesh(
    type: TowerType,
    tier: TowerTier,
    branch: TowerBranch
  ): { group: THREE.Group; parts: Record<string, THREE.Object3D> } {
    const group = new THREE.Group();
    const parts: Record<string, THREE.Object3D> = {};

    if (type === 'spire') {
      const h = tier === 1 ? 1.85 : tier === 2 ? 2.35 : 2.75;
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.78, 0.34, 8), this.mats.stoneWall);
      collar.position.y = 0.42;
      group.add(collar);

      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.56, h, 8), this.mats.obsidian);
      body.position.y = 0.42 + h * 0.5;
      group.add(body);

      // Lancet crimson glowing slits + flying buttresses
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2;
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.16, h * 0.84, 0.44), this.mats.obsidianLight);
        fin.position.set(Math.sin(ang) * 0.46, 0.42 + h * 0.36, Math.cos(ang) * 0.46);
        fin.rotation.y = ang;
        group.add(fin);

        const trim = new THREE.Mesh(new THREE.BoxGeometry(0.08, h * 0.68, 0.08), this.mats.brass);
        trim.position.set(Math.sin(ang) * 0.66, 0.42 + h * 0.3, Math.cos(ang) * 0.66);
        group.add(trim);

        const slit = new THREE.Mesh(new THREE.BoxGeometry(0.08, h * 0.44, 0.06), this.mats.crimsonGlow);
        const sang = ang + Math.PI / 4;
        slit.position.set(Math.sin(sang) * 0.42, 0.45 + h * 0.45, Math.cos(sang) * 0.42);
        slit.rotation.y = sang;
        slit.userData.skipOutline = true;
        group.add(slit);
      }

      const crown = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.065, 6, 12), this.mats.brass);
      crown.rotation.x = Math.PI / 2;
      crown.position.y = 0.42 + h;
      group.add(crown);

      if (tier === 1) {
        const crystal = new THREE.Mesh(this.geos.octaCrystal, this.mats.crimsonGlow);
        crystal.position.y = 2.68;
        crystal.scale.set(0.95, 1.55, 0.95);
        crystal.userData.skipOutline = true;
        group.add(crystal);
        parts.crystal = crystal;
      } else if (tier === 2) {
        const crystal = new THREE.Mesh(this.geos.octaCrystal, this.mats.crimsonGlow);
        crystal.position.y = 3.18;
        crystal.scale.set(1.12, 1.8, 1.12);
        crystal.userData.skipOutline = true;
        group.add(crystal);
        parts.crystal = crystal;

        const orbit = new THREE.Group();
        orbit.position.y = 2.95;
        for (let i = 0; i < 3; i++) {
          const ang = (i * Math.PI * 2) / 3;
          const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), this.mats.crimsonGlow);
          shard.position.set(Math.cos(ang) * 0.68, 0, Math.sin(ang) * 0.68);
          shard.scale.set(0.8, 1.85, 0.8);
          shard.userData.skipOutline = true;
          orbit.add(shard);
        }
        group.add(orbit);
        parts.orbit = orbit;
      } else if (branch === 'A') {
        // Branch 3A: Crimson Impale — massive twin-blade railgun spire
        const turret = new THREE.Group();
        turret.position.y = 3.25;
        [-0.4, 0.4].forEach((bx) => {
          const blade = new THREE.Mesh(new THREE.ConeGeometry(0.15, 1.95, 4), this.mats.obsidianLight);
          blade.position.set(bx, 0.15, 0);
          blade.rotation.z = bx > 0 ? -0.14 : 0.14;
          turret.add(blade);
          const edge = new THREE.Mesh(new THREE.BoxGeometry(0.045, 1.32, 0.08), this.mats.crimsonGlow);
          edge.position.set(bx * 0.72, 0.02, 0);
          edge.userData.skipOutline = true;
          turret.add(edge);
        });
        const lance = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), this.mats.crimsonImpaleGlow);
        lance.scale.set(0.72, 2.85, 0.72);
        lance.userData.skipOutline = true;
        turret.add(lance);
        const halo = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.06, 6, 16), this.mats.brass);
        halo.rotation.x = Math.PI / 2;
        halo.position.y = -0.4;
        turret.add(halo);
        group.add(turret);
        parts.turret = turret;
        parts.crystal = lance;
      } else {
        // Branch 3B: Bat Roost — iron belfry cage + pointed tiled roof + 5 flapping bats
        const cage = new THREE.Group();
        cage.position.y = 3.1;
        for (let i = 0; i < 6; i++) {
          const ang = (i * Math.PI) / 3;
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.04, 5), this.mats.iron);
          post.position.set(Math.cos(ang) * 0.54, 0, Math.sin(ang) * 0.54);
          cage.add(post);
        }
        const roof = new THREE.Mesh(new THREE.ConeGeometry(0.82, 1.0, 6), this.mats.slateRoofWarm);
        roof.position.y = 0.9;
        cage.add(roof);
        const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), this.mats.crimsonGlow);
        finial.position.y = 1.54;
        finial.userData.skipOutline = true;
        cage.add(finial);
        const core = new THREE.Mesh(new THREE.SphereGeometry(0.26, 8, 6), this.mats.crimsonGlow);
        core.userData.skipOutline = true;
        cage.add(core);
        group.add(cage);

        const orbit = new THREE.Group();
        orbit.position.y = 3.32;
        for (let i = 0; i < 5; i++) {
          const bat = this.createMiniBat();
          const ang = (i * Math.PI * 2) / 5;
          bat.position.set(Math.cos(ang) * 1.15, (i % 2) * 0.36, Math.sin(ang) * 1.15);
          bat.rotation.y = -ang;
          orbit.add(bat);
        }
        group.add(orbit);
        parts.orbit = orbit;
        parts.crystal = core;
      }
    } else if (type === 'cauldron') {
      // Stone hearth firebox collar + roaring glowing coals
      const hearth = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.14, 6, 10), this.mats.stoneWall);
      hearth.rotation.x = Math.PI / 2;
      hearth.position.y = 0.42;
      group.add(hearth);
      const embers = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.6, 0.18, 8), this.mats.forgeGlow);
      embers.position.y = 0.44;
      embers.userData.skipOutline = true;
      group.add(embers);

      // Ornate wrought-iron tripod + chains
      for (let i = 0; i < 3; i++) {
        const ang = (i * Math.PI * 2) / 3 + 0.3;
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.115, 1.38, 6), this.mats.iron);
        leg.position.set(Math.cos(ang) * 0.5, 0.78, Math.sin(ang) * 0.5);
        leg.rotation.z = Math.cos(ang) * 0.34;
        leg.rotation.x = -Math.sin(ang) * 0.34;
        group.add(leg);
        const chain = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.45, 0.045), this.mats.brass);
        chain.position.set(Math.cos(ang) * 0.62, 1.35, Math.sin(ang) * 0.62);
        group.add(chain);
      }

      // Hemispherical riveted bowl + brass ladle spigot
      const bowl = new THREE.Mesh(
        new THREE.SphereGeometry(0.74, 14, 9, 0, Math.PI * 2, Math.PI * 0.44, Math.PI * 0.56),
        this.mats.iron
      );
      bowl.position.y = 1.44;
      group.add(bowl);

      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.74, 0.09, 6, 14), this.mats.obsidianLight);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 1.54;
      group.add(rim);
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.73, 0.045, 6, 14), this.mats.brass);
      band.rotation.x = Math.PI / 2;
      band.position.y = 1.24;
      group.add(band);

      const spigot = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.4, 6), this.mats.brass);
      spigot.rotation.z = Math.PI / 2;
      spigot.position.set(0.84, 1.22, 0);
      group.add(spigot);

      const isTar = tier === 3 && branch === 'B';
      const isMiasma = tier === 3 && branch === 'A';
      const boilMat = createCauldronBoilMaterial(
        isTar ? PALETTE.clottingDark : isMiasma ? 0xff1e46 : 0xcc1232,
        isTar ? PALETTE.clottingViolet : isMiasma ? 0xffa02e : 0xff5a6e
      );
      this.cauldronMaterials.push(boilMat);
      const liquid = new THREE.Mesh(new THREE.CircleGeometry(0.67, 16), boilMat);
      liquid.rotation.x = -Math.PI / 2;
      liquid.position.y = 1.53;
      liquid.userData.skipOutline = true;
      group.add(liquid);
      parts.liquid = liquid;

      if (tier >= 2) {
        const rivetMat = isTar ? this.mats.violetGlow : this.mats.crimsonGlow;
        for (let i = 0; i < 6; i++) {
          const ang = (i * Math.PI) / 3;
          const rivet = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), rivetMat);
          rivet.position.set(Math.cos(ang) * 0.82, 1.52, Math.sin(ang) * 0.82);
          rivet.userData.skipOutline = true;
          group.add(rivet);
        }
      }

      if (isMiasma) {
        // Boiling Miasma: triple curved brass fume stacks + glowing ember fissures
        for (let i = 0; i < 3; i++) {
          const ang = (i * Math.PI * 2) / 3;
          const vent = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.17, 0.96, 6), this.mats.brass);
          vent.position.set(Math.cos(ang) * 0.68, 1.9, Math.sin(ang) * 0.68);
          vent.rotation.z = -Math.cos(ang) * 0.25;
          vent.rotation.x = Math.sin(ang) * 0.25;
          group.add(vent);
          const cap = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.04, 5, 8), this.mats.forgeGlow);
          cap.rotation.x = Math.PI / 2;
          cap.position.set(Math.cos(ang) * 0.78, 2.34, Math.sin(ang) * 0.78);
          cap.userData.skipOutline = true;
          group.add(cap);
        }
      } else if (isTar) {
        // Clotting Tar: jagged obsidian thorn crown + amethyst crystals
        for (let i = 0; i < 6; i++) {
          const ang = (i * Math.PI * 2) / 6;
          const spike = new THREE.Mesh(new THREE.ConeGeometry(0.17, 1.15, 5), this.mats.obsidian);
          spike.position.set(Math.cos(ang) * 0.82, 0.65, Math.sin(ang) * 0.82);
          spike.rotation.z = -Math.cos(ang) * 0.22;
          spike.rotation.x = Math.sin(ang) * 0.22;
          group.add(spike);
          const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), this.mats.violetGlow);
          tip.position.set(Math.cos(ang) * 0.88, 1.22, Math.sin(ang) * 0.88);
          tip.userData.skipOutline = true;
          group.add(tip);
        }
      }
    } else if (type === 'obelisk') {
      const stack = new THREE.Group();
      stack.position.y = 0.48;
      const blocks: THREE.Object3D[] = [];
      const sizes = [
        { r: 0.54, h: 0.54, y: 0.4 },
        { r: 0.42, h: 0.52, y: 1.12 },
        { r: 0.31, h: 0.66, y: 1.88 },
      ];
      sizes.forEach((s, idx) => {
        const blk = new THREE.Mesh(new THREE.CylinderGeometry(s.r * 0.78, s.r, s.h, 4), this.mats.obsidian);
        blk.position.y = s.y;
        blk.rotation.y = (idx * Math.PI) / 4;
        stack.add(blk);
        const trim = new THREE.Mesh(new THREE.TorusGeometry(s.r * 0.9, 0.038, 5, 4), this.mats.brass);
        trim.rotation.x = Math.PI / 2;
        trim.position.y = s.y;
        stack.add(trim);
        blocks.push(blk);

        if (tier >= 2 && idx < 2) {
          const vein = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.16, 0),
            tier === 3 && branch === 'B' ? this.mats.goldGlow : this.mats.crimsonGlow
          );
          vein.position.y = s.y + 0.38;
          vein.userData.skipOutline = true;
          stack.add(vein);
        }
      });
      group.add(stack);
      parts.blocks = stack;
      parts.block0 = blocks[0];
      parts.block1 = blocks[1];
      parts.block2 = blocks[2];

      if (tier === 3 && branch === 'A') {
        const orbit = new THREE.Group();
        orbit.position.y = 1.9;
        for (let i = 0; i < 4; i++) {
          const ang = (i * Math.PI) / 2;
          const chalice = new THREE.Group();
          chalice.position.set(Math.cos(ang) * 0.95, 0, Math.sin(ang) * 0.95);
          const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.07, 0.28, 6), this.mats.brass);
          chalice.add(cup);
          const blood = new THREE.Mesh(new THREE.SphereGeometry(0.135, 6, 5), this.mats.crimsonGlow);
          blood.position.y = 0.14;
          blood.userData.skipOutline = true;
          chalice.add(blood);
          orbit.add(chalice);
        }
        group.add(orbit);
        parts.orbit = orbit;

        const auraMat = createTowerAuraMaterial(PALETTE.crimson);
        this.towerAuraMaterials.push(auraMat);
        const auraMesh = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 11.6), auraMat);
        auraMesh.rotation.x = -Math.PI / 2;
        auraMesh.position.y = 0.06;
        auraMesh.userData.skipOutline = true;
        group.add(auraMesh);
      } else if (tier === 3 && branch === 'B') {
        const sunRing = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.075, 6, 18), this.mats.goldGlow);
        sunRing.position.y = 3.05;
        sunRing.userData.skipOutline = true;
        group.add(sunRing);
        parts.sunRing = sunRing;

        const innerRing = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.055, 6, 14), this.mats.holyGlow);
        innerRing.position.y = 3.05;
        innerRing.userData.skipOutline = true;
        group.add(innerRing);

        const beamGeo = new THREE.CylinderGeometry(0.22, 0.72, 6.4, 10, 1, true);
        const beamMat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(PALETTE.covenGold).multiplyScalar(1.45),
          transparent: true,
          opacity: 0.22,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        const beam = new THREE.Mesh(beamGeo, beamMat);
        beam.position.y = 3.6;
        beam.userData.skipOutline = true;
        group.add(beam);

        const auraMat = createTowerAuraMaterial(PALETTE.covenGold);
        this.towerAuraMaterials.push(auraMat);
        const auraMesh = new THREE.Mesh(new THREE.PlaneGeometry(12.2, 12.2), auraMat);
        auraMesh.rotation.x = -Math.PI / 2;
        auraMesh.position.y = 0.06;
        auraMesh.userData.skipOutline = true;
        group.add(auraMesh);
      }
    } else if (type === 'prism') {
      // NEW TOWER: Vein Prism (Vampire Focusing Lighthouse / Observatory)
      const baseH = tier === 1 ? 1.55 : tier === 2 ? 1.9 : 2.15;
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.72, baseH, 8), this.mats.stoneWall);
      base.position.y = 0.38 + baseH * 0.5;
      group.add(base);

      // Arched crimson lancet slits around base
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2;
        const lancet = new THREE.Mesh(
          new THREE.BoxGeometry(0.14, baseH * 0.48, 0.08),
          tier === 3 && branch === 'B' ? this.mats.chainArcGlow : this.mats.crimsonGlow
        );
        lancet.position.set(Math.sin(ang) * 0.62, 0.4 + baseH * 0.45, Math.cos(ang) * 0.62);
        lancet.rotation.y = ang;
        lancet.userData.skipOutline = true;
        group.add(lancet);
      }

      // 4 sculpted obsidian flying buttress fins + copper energy conduits around Prism base
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2 + Math.PI / 4;
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.16, baseH * 0.85, 0.42), this.mats.obsidian);
        fin.position.set(Math.sin(ang) * 0.68, 0.36 + baseH * 0.42, Math.cos(ang) * 0.68);
        fin.rotation.y = ang;
        fin.rotation.x = 0.14;
        group.add(fin);
        const conduit = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, baseH * 0.92, 5), this.mats.copper);
        conduit.position.set(Math.sin(ang) * 0.64, 0.45 + baseH * 0.5, Math.cos(ang) * 0.64);
        group.add(conduit);
        const capVial = new THREE.Mesh(
          new THREE.CylinderGeometry(0.08, 0.08, 0.32, 6),
          tier === 3 && branch === 'B' ? this.mats.chainArcGlow : this.mats.crimsonGlow
        );
        capVial.position.set(Math.sin(ang) * 0.72, 0.62 + baseH, Math.cos(ang) * 0.72);
        capVial.userData.skipOutline = true;
        group.add(capVial);
      }

      const gallery = new THREE.Mesh(new THREE.CylinderGeometry(0.74, 0.62, 0.22, 8), this.mats.obsidianLight);
      gallery.position.y = 0.38 + baseH;
      group.add(gallery);

      const isCoil = tier === 3 && branch === 'B';
      const isHelios = tier === 3 && branch === 'A';

      if (isCoil) {
        // Branch 3B: Bloodcoil Arc — Gothic Tesla Induction Coil!
        const coilCol = new THREE.Group();
        coilCol.position.y = 0.5 + baseH;
        const coreRod = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 1.85, 8), this.mats.iron);
        coreRod.position.y = 0.92;
        coilCol.add(coreRod);
        for (let i = 0; i < 4; i++) {
          const ringMat = i % 2 === 0 ? this.mats.copper : this.mats.chainArcGlow;
          const coilRing = new THREE.Mesh(new THREE.TorusGeometry(0.36 + (3 - i) * 0.055, 0.07, 6, 14), ringMat);
          coilRing.rotation.x = Math.PI / 2;
          coilRing.position.y = 0.32 + i * 0.38;
          if (i % 2 === 1) coilRing.userData.skipOutline = true;
          coilCol.add(coilRing);
        }
        // 3 curved lightning rods with glowing violet-crimson orb tips
        for (let i = 0; i < 3; i++) {
          const ang = (i * Math.PI * 2) / 3;
          const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 1.0, 5), this.mats.brass);
          rod.position.set(Math.cos(ang) * 0.58, 1.65, Math.sin(ang) * 0.58);
          rod.rotation.z = -Math.cos(ang) * 0.42;
          rod.rotation.x = Math.sin(ang) * 0.42;
          coilCol.add(rod);
          const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), this.mats.chainArcGlow);
          orb.position.set(Math.cos(ang) * 0.78, 2.1, Math.sin(ang) * 0.78);
          orb.userData.skipOutline = true;
          coilCol.add(orb);
        }
        const lens = new THREE.Mesh(new THREE.OctahedronGeometry(0.34, 1), this.mats.chainArcGlow);
        lens.position.y = 2.05;
        lens.userData.skipOutline = true;
        coilCol.add(lens);
        group.add(coilCol);
        parts.lens = lens;

        const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.045, 6, 18), this.mats.chainArcGlow);
        ring1.position.y = 0.5 + baseH + 1.85;
        ring1.userData.skipOutline = true;
        group.add(ring1);
        parts.ring1 = ring1;
      } else {
        // Focusing Observatory turret with twin brass gimbal arches + crystal lens + astrolabe rings
        const turretY = 0.45 + baseH + 0.92;
        const turret = new THREE.Group();
        turret.position.y = turretY;

        [-0.46, 0.46].forEach((gx) => {
          const arch = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.15, 0.14), this.mats.brass);
          arch.position.set(gx, -0.38, 0);
          arch.rotation.z = gx > 0 ? 0.18 : -0.18;
          turret.add(arch);
        });

        const lens = new THREE.Mesh(
          new THREE.OctahedronGeometry(isHelios ? 0.38 : 0.3, 0),
          isHelios ? this.mats.prismCore : this.mats.crimsonImpaleGlow
        );
        lens.scale.set(0.95, 1.38, 0.95);
        lens.userData.skipOutline = true;
        turret.add(lens);
        parts.lens = lens;
        parts.crystal = lens;

        const snout = new THREE.Mesh(new THREE.TorusGeometry(isHelios ? 0.34 : 0.24, 0.045, 6, 12), this.mats.brass);
        snout.position.set(0, 0, 0.45);
        turret.add(snout);

        if (isHelios) {
          // Grand twin-dish golden sun-focusing mirrors!
          [-0.68, 0.68].forEach((dx) => {
            const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.24, 0.14, 8), this.mats.crusadeGold);
            dish.rotation.z = dx > 0 ? Math.PI * 0.44 : -Math.PI * 0.44;
            dish.position.set(dx, 0.05, -0.12);
            turret.add(dish);
          });
          const halo = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.06, 6, 18), this.mats.goldGlow);
          halo.position.set(0, 0.1, -0.2);
          halo.userData.skipOutline = true;
          turret.add(halo);
        }

        group.add(turret);
        parts.turret = turret;

        const ring1 = new THREE.Mesh(new THREE.TorusGeometry(tier === 1 ? 0.56 : 0.66, 0.04, 6, 16), this.mats.brass);
        ring1.position.y = turretY;
        group.add(ring1);
        parts.ring1 = ring1;

        if (tier >= 2) {
          const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.036, 6, 16), this.mats.crimsonGlow);
          ring2.position.y = turretY;
          ring2.rotation.x = Math.PI / 3;
          ring2.userData.skipOutline = true;
          group.add(ring2);
          parts.ring2 = ring2;
        }
      }
    } else {
      // NEW TOWER: Bone Crypt (Gothic Mini-Cathedral / Bone Mausoleum)
      const isImpaler = tier === 3 && branch === 'A';
      const isOssuary = tier === 3 && branch === 'B';

      const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.42, 1.36), this.mats.stoneWall);
      plinth.position.y = 0.52;
      group.add(plinth);

      // Corner wrought-iron fence posts + flickering candle nubs
      [-0.68, 0.68].forEach((fx) => {
        [-0.68, 0.68].forEach((fz) => {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.065, 0.72, 5), this.mats.iron);
          post.position.set(fx, 0.72, fz);
          group.add(post);
          const candle = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), isOssuary ? this.mats.soulGlow : this.mats.lanternGlow);
          candle.position.set(fx, 1.12, fz);
          candle.userData.skipOutline = true;
          group.add(candle);
        });
      });

      const bodyH = tier === 1 ? 1.25 : tier === 2 ? 1.55 : 1.75;
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.04, bodyH, 1.04), this.mats.obsidianLight);
      body.position.y = 0.72 + bodyH * 0.5;
      group.add(body);

      // Recessed glowing crypt tomb archway
      const tombMat = isOssuary ? this.mats.soulGlow : this.mats.crimsonGlow;
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.74, 0.08), tombMat);
      door.position.set(0, 1.1, 0.53);
      door.userData.skipOutline = true;
      group.add(door);

      // Skull relief above tomb doorway
      const skull = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14, 0), this.mats.boneSpike);
      skull.position.set(0, 1.62, 0.56);
      group.add(skull);

      if (isImpaler) {
        // Branch 3A: Bone Impaler — bristling ivory-obsidian spikes + crimson fissure + iron crown
        const roof = new THREE.Mesh(new THREE.ConeGeometry(0.84, 1.15, 4), this.mats.obsidian);
        roof.position.y = 0.72 + bodyH + 0.56;
        roof.rotation.y = Math.PI / 4;
        group.add(roof);
        for (let i = 0; i < 8; i++) {
          const ang = (i * Math.PI) / 4;
          const sp = new THREE.Mesh(new THREE.ConeGeometry(0.14, 1.1, 5), this.mats.boneSpike);
          sp.position.set(Math.cos(ang) * 0.68, 1.15, Math.sin(ang) * 0.68);
          sp.rotation.z = -Math.cos(ang) * 0.48;
          sp.rotation.x = Math.sin(ang) * 0.48;
          group.add(sp);
        }
        const crown = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.06, 6, 8), this.mats.iron);
        crown.rotation.x = Math.PI / 2;
        crown.position.y = 0.74 + bodyH;
        group.add(crown);
        const topSpike = new THREE.Mesh(new THREE.ConeGeometry(0.16, 1.05, 5), this.mats.crimsonImpaleGlow);
        topSpike.position.y = 0.72 + bodyH + 1.4;
        topSpike.userData.skipOutline = true;
        group.add(topSpike);
        parts.crystal = topSpike;
      } else if (isOssuary) {
        // Branch 3B: Reaper Ossuary — lantern housing floating soul-teal skull + 3 orbiting spectral skulls!
        const lanternTop = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.62, 0.16, 6), this.mats.iron);
        lanternTop.position.y = 0.74 + bodyH;
        group.add(lanternTop);
        for (let i = 0; i < 4; i++) {
          const ang = (i * Math.PI) / 2 + Math.PI / 4;
          const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.95, 5), this.mats.iron);
          bar.position.set(Math.cos(ang) * 0.42, 0.74 + bodyH + 0.5, Math.sin(ang) * 0.42);
          group.add(bar);
        }
        const spireCap = new THREE.Mesh(new THREE.ConeGeometry(0.66, 0.88, 6), this.mats.soulDark);
        spireCap.position.y = 0.74 + bodyH + 1.32;
        group.add(spireCap);

        const soulCore = this.createSoulSkull();
        soulCore.position.y = 0.74 + bodyH + 0.52;
        soulCore.scale.setScalar(1.35);
        group.add(soulCore);
        parts.crystal = soulCore;

        const orbit = new THREE.Group();
        orbit.position.y = 2.4;
        for (let i = 0; i < 3; i++) {
          const ang = (i * Math.PI * 2) / 3;
          const orbSkull = this.createSoulSkull();
          orbSkull.position.set(Math.cos(ang) * 1.08, (i % 2) * 0.28, Math.sin(ang) * 1.08);
          orbSkull.rotation.y = -ang + Math.PI / 2;
          orbSkull.scale.setScalar(0.88);
          orbit.add(orbSkull);
        }
        group.add(orbit);
        parts.orbit = orbit;
      } else {
        // Tier 1 / Tier 2 peaked slate mausoleum spire + bone cross finial
        const roofH = tier === 1 ? 0.98 : 1.35;
        const roof = new THREE.Mesh(new THREE.ConeGeometry(0.92, roofH, 4), this.mats.slateRoof);
        roof.position.y = 0.72 + bodyH + roofH * 0.5;
        roof.rotation.y = Math.PI / 4;
        group.add(roof);
        const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.58, 0.1), this.mats.boneSpike);
        crossV.position.y = 0.72 + bodyH + roofH + 0.2;
        group.add(crossV);
        const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.09, 0.09), this.mats.boneSpike);
        crossH.position.y = 0.72 + bodyH + roofH + 0.3;
        group.add(crossH);
        if (tier >= 2) {
          [-0.58, 0.58].forEach((sx) => {
            const sideSp = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.7, 5), this.mats.boneSpike);
            sideSp.position.set(sx, 1.35, 0);
            sideSp.rotation.z = sx > 0 ? -0.25 : 0.25;
            group.add(sideSp);
          });
        }
      }
    }

    // Floating debuff indicator badge (Witch Hunter Holy Aura)
    const debuffIcon = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), this.mats.holyGlow);
    debuffIcon.position.set(0, 3.85, 0);
    debuffIcon.visible = false;
    debuffIcon.userData.skipOutline = true;
    debuffIcon.name = 'debuffIndicator';
    group.add(debuffIcon);
    parts.debuff = debuffIcon;

    // Floating suppressed indicator badge (Silver Arbalest stun)
    const suppressedGroup = new THREE.Group();
    suppressedGroup.position.set(0.38, 3.5, 0);
    const supBolt = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), this.mats.silverBoltGlow);
    supBolt.scale.set(0.75, 1.45, 0.75);
    supBolt.userData.skipOutline = true;
    suppressedGroup.add(supBolt);
    const supRing = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.04, 5, 8), this.mats.silverBright);
    supRing.userData.skipOutline = true;
    suppressedGroup.add(supRing);
    suppressedGroup.visible = false;
    suppressedGroup.name = 'suppressedIndicator';
    group.add(suppressedGroup);
    parts.suppressed = suppressedGroup;

    this.enableShadow(group);
    return { group, parts };
  }

  public createMiniBat(): THREE.Group {
    const bat = new THREE.Group();
    const body = new THREE.Mesh(new THREE.OctahedronGeometry(0.095, 0), this.mats.obsidian);
    bat.add(body);
    [-0.045, 0.045].forEach((ex) => {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.09, 4), this.mats.obsidian);
      ear.position.set(ex, 0.09, 0.01);
      bat.add(ear);
    });
    const wingGeo = new THREE.BoxGeometry(0.32, 0.03, 0.16);
    const leftWing = new THREE.Mesh(wingGeo, this.mats.obsidianLight);
    leftWing.position.set(-0.18, 0.02, 0);
    leftWing.rotation.z = 0.3;
    leftWing.name = 'leftWing';
    bat.add(leftWing);
    const rightWing = new THREE.Mesh(wingGeo, this.mats.obsidianLight);
    rightWing.position.set(0.18, 0.02, 0);
    rightWing.rotation.z = -0.3;
    rightWing.name = 'rightWing';
    bat.add(rightWing);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.04, 4, 4), this.mats.crimsonGlow);
    eye.position.set(0, 0.01, 0.085);
    eye.userData.skipOutline = true;
    bat.add(eye);
    return bat;
  }

  // =========================================================================
  // MASSIVE FORTIFIED GOTHIC CITADEL GATEHOUSE
  // =========================================================================
  public createVillageGate(): {
    group: THREE.Group;
    leftDoor: THREE.Mesh;
    rightDoor: THREE.Mesh;
    lanternLights: THREE.PointLight[];
    lanternMeshes: THREE.Mesh[];
  } {
    const group = new THREE.Group();

    // Cobbled courtyard apron STRICTLY behind the gatehouse (+Z)
    const apron = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 6.8, 0.08, 12), this.mats.stoneWall);
    apron.position.set(0, 0.015, 6.4);
    apron.scale.set(1.22, 1, 0.88);
    apron.userData.skipOutline = true;
    group.add(apron);

    // Royal crimson carpet entry lane running through portcullis into courtyard
    const carpet = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.09, 6.6), this.mats.carpetCrimson);
    carpet.position.set(0, 0.025, 2.2);
    carpet.userData.skipOutline = true;
    group.add(carpet);

    // Twin tall battlemented gatehouse bastion towers
    [-2.85, 2.85].forEach((tx, sideIdx) => {
      const sign = sideIdx === 0 ? -1 : 1;
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.0, 2.4), this.mats.stoneLight);
      plinth.position.set(tx, 0.5, 0);
      group.add(plinth);

      const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.28, 4.9, 8), this.mats.stoneWall);
      tower.position.set(tx, 3.15, 0);
      group.add(tower);

      // Flying buttress ribs + perched gothic obsidian gargoyle on front flank
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.42, 3.2, 0.92), this.mats.obsidianLight);
      rib.position.set(tx + sign * 1.15, 1.6, 0);
      group.add(rib);
      const gargBody = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.44, 0.72), this.mats.obsidian);
      gargBody.position.set(tx + sign * 1.05, 5.75, -0.78);
      group.add(gargBody);
      [-0.28, 0.28].forEach((wx) => {
        const gWing = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.72, 4), this.mats.obsidian);
        gWing.position.set(tx + sign * 1.05 + wx, 6.08, -0.68);
        gWing.rotation.z = wx > 0 ? -0.45 : 0.45;
        group.add(gWing);
      });

      // Corbel ring + battlement deck + individual stone merlons!
      const corbel = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.2, 0.45, 8), this.mats.stoneLight);
      corbel.position.set(tx, 5.55, 0);
      group.add(corbel);
      for (let m = 0; m < 8; m++) {
        const ang = (m * Math.PI) / 4;
        const merlon = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.58, 0.32), this.mats.stoneLight);
        merlon.position.set(tx + Math.cos(ang) * 1.22, 6.02, Math.sin(ang) * 1.22);
        merlon.rotation.y = -ang + Math.PI / 2;
        group.add(merlon);
      }

      // Steep slate spire roof + wrought-iron weathervane + glowing finial
      const cap = new THREE.Mesh(new THREE.ConeGeometry(1.48, 2.85, 8), this.mats.slateRoof);
      cap.position.set(tx, 7.22, 0);
      group.add(cap);
      const vanePole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.9, 5), this.mats.iron);
      vanePole.position.set(tx, 8.85, 0);
      group.add(vanePole);
      const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), this.mats.goldGlow);
      finial.position.set(tx, 9.35, 0);
      finial.userData.skipOutline = true;
      group.add(finial);

      // Hanging gothic crimson-gold pennant banner
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 2.2, 5), this.mats.iron);
      pole.position.set(tx + sign * 1.15, 4.4, -1.25);
      group.add(pole);
      const banner = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 1.95, 3, 5), this.mats.villageBanner);
      banner.position.set(tx + sign * 1.15, 3.45, -1.28);
      banner.userData.skipOutline = true;
      group.add(banner);

      // Glowing arched tower lancet windows + arrow slits
      this.addLeadedWindow(group, tx, 3.7, -1.14, 0.42, 1.05, Math.PI, this.mats.windowGlow);
      this.addLeadedWindow(group, tx + sign * 1.14, 3.7, 0, 0.36, 0.9, sign > 0 ? Math.PI / 2 : -Math.PI / 2, this.mats.windowGlow);
      const slit = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.72, 0.14), this.mats.knightVisor);
      slit.position.set(tx, 2.05, -1.18);
      group.add(slit);
    });

    // Overhead gothic stone bridge + timbered gallery + rose stained-glass window!
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.55, 1.9), this.mats.stoneWall);
    lintel.position.set(0, 4.15, 0);
    group.add(lintel);

    const gable = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.15, 1.52), this.mats.woodDark);
    gable.position.set(0, 5.4, 0);
    group.add(gable);
    const roofBridge = new THREE.Mesh(new THREE.ConeGeometry(2.95, 1.45, 4), this.mats.slateRoof);
    roofBridge.position.set(0, 6.45, 0);
    roofBridge.rotation.y = Math.PI / 4;
    roofBridge.scale.set(1.28, 0.78, 0.75);
    group.add(roofBridge);

    // Glowing Gothic Rose stained-glass window facing approaching enemies!
    const roseRim = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.12, 6, 12), this.mats.stoneLight);
    roseRim.position.set(0, 5.38, -0.82);
    group.add(roseRim);
    const roseGlass = new THREE.Mesh(new THREE.CircleGeometry(0.62, 12), this.mats.roseGlassGlow);
    roseGlass.position.set(0, 5.38, -0.81);
    roseGlass.rotation.y = Math.PI;
    roseGlass.userData.skipOutline = true;
    group.add(roseGlass);

    // Iron portcullis spikes hanging beneath pointed arch
    for (let i = -3; i <= 3; i++) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.85, 5), this.mats.iron);
      bar.position.set(i * 0.42, 3.05, -0.32);
      group.add(bar);
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.22, 4), this.mats.iron);
      spike.rotation.x = Math.PI;
      spike.position.set(i * 0.42, 2.55, -0.32);
      group.add(spike);
    }

    // Flanking stepped crenellated stone curtain walls + brazier posts
    [-5.8, 5.8].forEach((wx, sideIdx) => {
      const sign = sideIdx === 0 ? -1 : 1;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.65, 1.05), this.mats.stoneWall);
      wall.position.set(wx, 1.32, 0.18);
      group.add(wall);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(4.35, 0.28, 1.24), this.mats.stoneLight);
      cap.position.set(wx, 2.75, 0.18);
      group.add(cap);
      for (let m = -1; m <= 1; m++) {
        const merlon = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.56, 0.65), this.mats.stoneLight);
        merlon.position.set(wx + m * 1.35, 3.15, 0.18);
        group.add(merlon);
      }
      // Corner wall brazier post
      const brazierBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.18, 0.34, 6), this.mats.iron);
      brazierBowl.position.set(wx + sign * 2.0, 3.25, 0.18);
      group.add(brazierBowl);
      const blaze = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), this.mats.torchGlow);
      blaze.position.set(wx + sign * 2.0, 3.62, 0.18);
      blaze.scale.set(1.0, 1.5, 1.0);
      blaze.userData.skipOutline = true;
      group.add(blaze);
    });

    // Warm arched oak double doors + iron straps + brass lion rings
    const leftDoor = new THREE.Mesh(new THREE.BoxGeometry(1.65, 3.35, 0.3), this.mats.woodWarm);
    leftDoor.position.set(-0.82, 1.68, 0);
    group.add(leftDoor);
    const rightDoor = new THREE.Mesh(new THREE.BoxGeometry(1.65, 3.35, 0.3), this.mats.woodWarm);
    rightDoor.position.set(0.82, 1.68, 0);
    group.add(rightDoor);

    [0.65, 1.85, 2.8].forEach((hy) => {
      const bandL = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.16, 0.34), this.mats.iron);
      bandL.position.set(-0.82, hy, 0);
      group.add(bandL);
      const bandR = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.16, 0.34), this.mats.iron);
      bandR.position.set(0.82, hy, 0);
      group.add(bandR);
    });
    [-0.4, 0.4].forEach((rx) => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.045, 6, 10), this.mats.brass);
      ring.position.set(rx, 1.44, -0.2);
      group.add(ring);
    });

    // Twin swinging warm-amber wrought-iron lanterns
    const lanternLights: THREE.PointLight[] = [];
    const lanternMeshes: THREE.Mesh[] = [];
    [-1.95, 1.95].forEach((lx) => {
      const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.95), this.mats.iron);
      bracket.position.set(lx, 3.72, -1.05);
      group.add(bracket);
      const glass = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.56, 0.42), this.mats.lanternGlow);
      glass.position.set(lx, 3.22, -1.35);
      glass.userData.skipOutline = true;
      group.add(glass);
      lanternMeshes.push(glass);

      const light = new THREE.PointLight(PALETTE.villageLight, 28, 22, 1.3);
      light.position.set(lx, 3.15, -1.65);
      group.add(light);
      lanternLights.push(light);
    });

    // Rich courtyard illumination behind gate
    const warmSpill = new THREE.PointLight(PALETTE.lanternWarm, 40, 32, 1.2);
    warmSpill.position.set(0, 4.6, 5.8);
    group.add(warmSpill);

    this.enableShadow(group);
    return { group, leftDoor, rightDoor, lanternLights, lanternMeshes };
  }

  // =========================================================================
  // 4 DISTINCT MULTI-STORY GOTHIC COTTAGES (with chimneyOffset for smoke!)
  // =========================================================================
  public createCottage(variant = 0): THREE.Group {
    const group = new THREE.Group();
    const cv = Math.abs(Math.floor(variant)) % 4;

    if (cv === 1) {
      // Variant 1: Tall 3-story Spire Townhouse with oriel bay window & Juliette balcony
      const base = new THREE.Mesh(new THREE.BoxGeometry(2.25, 1.45, 2.25), this.mats.stoneWall);
      base.position.y = 0.72;
      group.add(base);
      const mid = new THREE.Mesh(new THREE.BoxGeometry(2.55, 1.38, 2.48), this.mats.plaster);
      mid.position.y = 2.12;
      group.add(mid);
      const top = new THREE.Mesh(new THREE.BoxGeometry(2.35, 1.05, 2.28), this.mats.plasterWarm);
      top.position.y = 3.3;
      group.add(top);
      // Corner timber beams
      [1.45, 2.8, 3.82].forEach((by) => {
        const b = new THREE.Mesh(new THREE.BoxGeometry(2.68, 0.12, 2.58), this.mats.woodDark);
        b.position.y = by;
        group.add(b);
      });
      // Protruding oriel bay window
      const bay = new THREE.Mesh(new THREE.BoxGeometry(1.12, 1.02, 0.62), this.mats.woodWarm);
      bay.position.set(0, 2.18, 1.42);
      group.add(bay);
      this.addLeadedWindow(group, 0, 2.18, 1.74, 0.72, 0.56, 0, this.mats.windowGlow);
      // Steep spire roof
      const roof = new THREE.Mesh(new THREE.ConeGeometry(2.25, 2.85, 4), this.mats.slateRoofWarm);
      roof.position.y = 5.18;
      roof.rotation.y = Math.PI / 4;
      group.add(roof);
      const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), this.mats.brass);
      finial.position.y = 6.68;
      group.add(finial);
      const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.46, 2.4, 0.46), this.mats.stoneLight);
      chimney.position.set(-0.78, 4.95, -0.52);
      group.add(chimney);
      this.addLeadedWindow(group, 0, 0.85, 1.14, 0.54, 0.54, 0, this.mats.windowGlow, true);
      this.addLeadedWindow(group, 0, 3.3, 1.16, 0.46, 0.5, 0, this.mats.windowGlow);
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.02, 0.14), this.mats.woodDark);
      door.position.set(0.62, 0.51, 1.14);
      group.add(door);
      group.userData.chimneyOffset = { x: -0.78, y: 6.28, z: -0.52 };
    } else if (cv === 2) {
      // Variant 2: L-Shaped Courtyard Manor-Cottage with mossy slate roof & firewood shed
      const wingA = new THREE.Mesh(new THREE.BoxGeometry(2.9, 1.5, 1.85), this.mats.plasterCool);
      wingA.position.set(-0.2, 0.75, -0.25);
      group.add(wingA);
      const wingB = new THREE.Mesh(new THREE.BoxGeometry(1.55, 1.38, 2.2), this.mats.stoneWall);
      wingB.position.set(0.92, 0.69, 0.62);
      group.add(wingB);
      const roofA = new THREE.Mesh(new THREE.ConeGeometry(2.55, 1.9, 4), this.mats.slateRoofMoss);
      roofA.position.set(-0.2, 2.42, -0.25);
      roofA.rotation.y = Math.PI / 4;
      roofA.scale.set(1.22, 1.0, 0.82);
      group.add(roofA);
      const roofB = new THREE.Mesh(new THREE.ConeGeometry(1.78, 1.65, 4), this.mats.slateRoofMoss);
      roofB.position.set(0.92, 2.18, 0.62);
      roofB.rotation.y = Math.PI / 4;
      roofB.scale.set(0.92, 1.0, 1.18);
      group.add(roofB);
      const shed = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.7, 0.7), this.mats.woodWarm);
      shed.position.set(-1.35, 0.35, 0.85);
      group.add(shed);
      const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.85, 0.5), this.mats.stoneWall);
      chimney.position.set(-0.98, 2.75, -0.62);
      group.add(chimney);
      this.addLeadedWindow(group, -0.58, 0.84, 0.68, 0.52, 0.5, 0, this.mats.windowGlow, true);
      this.addLeadedWindow(group, 0.92, 0.78, 1.73, 0.5, 0.5, 0, this.mats.windowGlow);
      this.addLeadedWindow(group, 1.7, 0.78, 0.62, 0.48, 0.5, Math.PI / 2, this.mats.windowGlow);
      const porchLamp = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 0.18), this.mats.lanternGlow);
      porchLamp.position.set(0.08, 1.08, 0.98);
      porchLamp.userData.skipOutline = true;
      group.add(porchLamp);
      group.userData.chimneyOffset = { x: -0.98, y: 3.8, z: -0.62 };
    } else if (cv === 3) {
      // Variant 3: Mansard Alchemist Workshop with copper flue & brass skylight cupola
      const body = new THREE.Mesh(new THREE.BoxGeometry(2.85, 1.65, 2.38), this.mats.stoneWall);
      body.position.y = 0.82;
      group.add(body);
      const mansardBase = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 2.25, 1.25, 4), this.mats.slateRoofWarm);
      mansardBase.position.y = 2.26;
      mansardBase.rotation.y = Math.PI / 4;
      mansardBase.scale.set(1.18, 1.0, 0.96);
      group.add(mansardBase);
      const flatCap = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.22, 1.78), this.mats.obsidianLight);
      flatCap.position.y = 2.94;
      group.add(flatCap);
      const cupola = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.52, 0.55, 6), this.mats.brass);
      cupola.position.y = 3.28;
      group.add(cupola);
      const cupolaGlow = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), this.mats.emeraldGlow);
      cupolaGlow.position.y = 3.68;
      cupolaGlow.userData.skipOutline = true;
      group.add(cupolaGlow);
      // Side copper flue chimney
      const flue = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 3.4, 7), this.mats.copper);
      flue.position.set(1.52, 1.9, -0.45);
      group.add(flue);
      this.addLeadedWindow(group, -0.78, 0.88, 1.2, 0.62, 0.58, 0, this.mats.windowGlow, true);
      this.addLeadedWindow(group, 0.78, 0.88, 1.2, 0.62, 0.58, 0, this.mats.windowGlow, true);
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.08, 0.14), this.mats.woodWarm);
      door.position.set(0, 0.54, 1.2);
      group.add(door);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.2, 0.58, 7), this.mats.woodDark);
      barrel.position.set(-1.32, 0.29, 0.92);
      group.add(barrel);
      group.userData.chimneyOffset = { x: 1.52, y: 3.75, z: -0.45 };
    } else {
      // Variant 0: Classic Half-Timbered Tavern House
      const lower = new THREE.Mesh(new THREE.BoxGeometry(2.75, 1.45, 2.28), this.mats.stoneWall);
      lower.position.y = 0.72;
      group.add(lower);
      [-1.36, 1.36].forEach((qx) => {
        [-1.12, 1.12].forEach((qz) => {
          const quoin = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.45, 0.28), this.mats.stoneLight);
          quoin.position.set(qx, 0.72, qz);
          group.add(quoin);
        });
      });

      const upper = new THREE.Mesh(new THREE.BoxGeometry(3.08, 1.28, 2.62), this.mats.plasterWarm);
      upper.position.y = 2.04;
      group.add(upper);

      [-1.52, -0.52, 0.52, 1.52].forEach((tx) => {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.32, 2.68), this.mats.woodDark);
        beam.position.set(tx, 2.04, 0);
        group.add(beam);
      });
      [1.42, 2.68].forEach((by) => {
        const hBeam = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.14, 2.74), this.mats.woodDark);
        hBeam.position.y = by;
        group.add(hBeam);
      });
      [-1.02, 1.02].forEach((dx) => {
        const diag = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.42, 0.08), this.mats.woodDark);
        diag.position.set(dx, 2.04, 1.34);
        diag.rotation.z = dx > 0 ? 0.65 : -0.65;
        group.add(diag);
      });

      const roof = new THREE.Mesh(new THREE.ConeGeometry(2.85, 2.15, 4), this.mats.slateRoof);
      roof.position.y = 3.68;
      roof.rotation.y = Math.PI / 4;
      roof.scale.set(1.24, 1.0, 1.02);
      group.add(roof);
      const ridgeCap = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.24), this.mats.brass);
      ridgeCap.position.y = 4.78;
      group.add(ridgeCap);

      const dormer = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.72, 0.9), this.mats.plaster);
      dormer.position.set(0, 3.38, 1.05);
      group.add(dormer);
      const dormerRoof = new THREE.Mesh(new THREE.ConeGeometry(0.75, 0.56, 4), this.mats.slateRoofWarm);
      dormerRoof.position.set(0, 3.96, 1.05);
      dormerRoof.rotation.y = Math.PI / 4;
      dormerRoof.scale.set(1.1, 1.0, 1.15);
      group.add(dormerRoof);
      this.addLeadedWindow(group, 0, 3.36, 1.5, 0.44, 0.44, 0, this.mats.windowGlow);

      const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.54, 1.95, 0.54), this.mats.brick);
      chimney.position.set(0.95, 3.92, -0.46);
      group.add(chimney);
      const chimCrown = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.22, 0.72), this.mats.stoneLight);
      chimCrown.position.set(0.95, 4.92, -0.46);
      group.add(chimCrown);

      this.addLeadedWindow(group, -0.82, 0.82, 1.15, 0.5, 0.52, 0, this.mats.windowGlow, true);
      this.addLeadedWindow(group, 0.82, 0.82, 1.15, 0.5, 0.52, 0, this.mats.windowGlow, true);
      this.addLeadedWindow(group, -0.78, 2.02, 1.32, 0.48, 0.52, 0, this.mats.windowGlow);
      this.addLeadedWindow(group, 0.78, 2.02, 1.32, 0.48, 0.52, 0, this.mats.windowGlow);
      this.addLeadedWindow(group, -1.55, 2.02, 0, 0.5, 0.52, -Math.PI / 2, this.mats.windowGlow);
      this.addLeadedWindow(group, 1.55, 2.02, 0, 0.5, 0.52, Math.PI / 2, this.mats.windowGlow);

      const door = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.08, 0.14), this.mats.woodWarm);
      door.position.set(0, 0.54, 1.15);
      group.add(door);
      [0.34, 0.82].forEach((hy) => {
        const strap = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.06, 0.17), this.mats.iron);
        strap.position.set(0, hy, 1.15);
        group.add(strap);
      });
      const awning = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.12, 0.62), this.mats.slateRoofWarm);
      awning.position.set(0, 1.24, 1.4);
      awning.rotation.x = 0.34;
      group.add(awning);
      const doorLantern = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.26, 0.18), this.mats.lanternGlow);
      doorLantern.position.set(0.54, 1.02, 1.42);
      doorLantern.userData.skipOutline = true;
      group.add(doorLantern);
      group.userData.chimneyOffset = { x: 0.95, y: 5.15, z: -0.46 };
    }

    this.enableShadow(group);
    return group;
  }

  // =========================================================================
  // 5 VILLAGE CIVIC BUILDINGS (Lv.0 / Lv.1 / Lv.2 = 15 DISTINCT BUILDS)
  // =========================================================================
  public createVillageBuilding(type: VillageBuildingType, level: 0 | 1 | 2): THREE.Group {
    const group = new THREE.Group();

    const pad = new THREE.Mesh(new THREE.CylinderGeometry(1.85, 2.0, 0.24, 8), this.mats.stoneWall);
    pad.position.y = 0.12;
    group.add(pad);

    if (level === 0) {
      const accentColor =
        type === 'winery'
          ? PALETTE.crimson
          : type === 'apothecary'
          ? PALETTE.apothecaryEmerald
          : type === 'foundry'
          ? PALETTE.forgeGlow
          : type === 'manor'
          ? PALETTE.roseGlass
          : PALETTE.covenGold;
      const ringGeo = new THREE.RingGeometry(1.08, 1.32, 8);
      ringGeo.rotateX(-Math.PI / 2);
      const ring = new THREE.Mesh(ringGeo, createEmissiveMaterial(accentColor, 1.6, true));
      ring.position.y = 0.26;
      ring.userData.skipOutline = true;
      group.add(ring);

      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1.08, 5), this.mats.woodDark);
      post.position.set(1.08, 0.64, 0.8);
      group.add(post);
      const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.3, 0.26), this.mats.lanternGlow);
      bulb.position.set(1.08, 1.24, 0.8);
      bulb.userData.skipOutline = true;
      group.add(bulb);
      this.enableShadow(group);
      return group;
    }

    if (type === 'winery') {
      const cellar = new THREE.Mesh(new THREE.BoxGeometry(2.45, 1.56, 2.02), this.mats.woodDark);
      cellar.position.y = 0.96;
      group.add(cellar);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(2.15, 1.55, 4), this.mats.wineryRoof);
      roof.position.y = 2.48;
      roof.rotation.y = Math.PI / 4;
      group.add(roof);

      // Outdoor fermenting blood vat + oak barrels
      const vat = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.5, 0.78, 10), this.mats.woodWarm);
      vat.position.set(-0.96, 0.6, 0.9);
      group.add(vat);
      const wine = new THREE.Mesh(new THREE.CircleGeometry(0.52, 10), this.mats.crimsonGlow);
      wine.rotation.x = -Math.PI / 2;
      wine.position.set(-0.96, 1.0, 0.9);
      wine.userData.skipOutline = true;
      group.add(wine);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.56, 8), this.mats.woodWarm);
      barrel.rotation.z = Math.PI / 2;
      barrel.position.set(0.88, 0.44, 1.18);
      group.add(barrel);

      this.addLeadedWindow(group, 0.58, 1.02, 1.02, 0.48, 0.6, 0, this.mats.crimsonGlow);

      if (level === 2) {
        const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.78, 3.15, 8), this.mats.stoneWall);
        tower.position.set(0.85, 1.78, -0.58);
        group.add(tower);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.96, 1.35, 8), this.mats.wineryRoof);
        cap.position.set(0.85, 3.95, -0.58);
        group.add(cap);
        this.addLeadedWindow(group, 0.85, 2.35, 0.1, 0.42, 0.68, 0, this.mats.crimsonGlow);
        const light = new THREE.PointLight(PALETTE.crimson, 16, 12, 1.4);
        light.position.set(-0.9, 1.7, 1.1);
        group.add(light);
      }
    } else if (type === 'apothecary') {
      const cottage = new THREE.Mesh(new THREE.BoxGeometry(2.22, 1.62, 1.92), this.mats.stoneWall);
      cottage.position.y = 0.98;
      group.add(cottage);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(1.96, 1.55, 4), this.mats.slateRoof);
      roof.position.y = 2.48;
      roof.rotation.y = Math.PI / 4;
      group.add(roof);

      // Glowing emerald leaded glass conservatory greenhouse
      const greenhouse = new THREE.Mesh(new THREE.BoxGeometry(1.12, 1.02, 1.06), this.mats.emeraldGlow);
      greenhouse.position.set(-0.92, 0.74, 0.72);
      greenhouse.userData.skipOutline = true;
      group.add(greenhouse);
      const gFrame = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.08, 1.12), this.mats.iron);
      gFrame.position.set(-0.92, 1.28, 0.72);
      group.add(gFrame);

      this.addLeadedWindow(group, 0.56, 1.05, 0.97, 0.46, 0.52, 0, this.mats.windowGlow);
      const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.34, 0.28), this.mats.lanternGlow);
      lantern.position.set(0.86, 1.22, 1.12);
      lantern.userData.skipOutline = true;
      group.add(lantern);

      if (level === 2) {
        const dome = new THREE.Mesh(new THREE.SphereGeometry(0.54, 10, 8), this.mats.copper);
        dome.position.set(0.68, 2.35, -0.45);
        group.add(dome);
        const chim = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.32, 1.65, 6), this.mats.brass);
        chim.position.set(0.68, 3.15, -0.45);
        group.add(chim);
        const auraLight = new THREE.PointLight(PALETTE.apothecaryEmerald, 18, 14, 1.4);
        auraLight.position.set(-0.9, 1.6, 1.1);
        group.add(auraLight);
      }
    } else if (type === 'belfry') {
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.75, 2.25, 1.75), this.mats.stoneWall);
      base.position.y = 1.24;
      group.add(base);

      // Open timber belfry arcade posts
      [-0.6, 0.6].forEach((bx) => {
        [-0.6, 0.6].forEach((bz) => {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.38, 0.18), this.mats.woodDark);
          post.position.set(bx, 2.98, bz);
          group.add(post);
        });
      });

      const bell = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.62, 8), this.mats.brass);
      bell.position.set(0, 2.98, 0.35);
      bell.name = 'belfryBell';
      group.add(bell);

      const roofH = level === 2 ? 2.55 : 1.5;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(1.42, roofH, 4), this.mats.slateRoof);
      roof.position.y = 3.62 + roofH * 0.5;
      roof.rotation.y = Math.PI / 4;
      group.add(roof);

      const clock = new THREE.Mesh(new THREE.CircleGeometry(0.46, 12), this.mats.goldGlow);
      clock.position.set(0, 1.8, 0.9);
      clock.userData.skipOutline = true;
      group.add(clock);
      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.34, 0.05), this.mats.iron);
      hand.position.set(0, 1.88, 0.92);
      group.add(hand);

      if (level === 2) {
        const crown = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.06, 6, 12), this.mats.goldGlow);
        crown.rotation.x = Math.PI / 2;
        crown.position.y = 3.65;
        crown.userData.skipOutline = true;
        group.add(crown);
        const spire = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), this.mats.goldGlow);
        spire.position.y = 3.7 + roofH + 0.2;
        spire.userData.skipOutline = true;
        group.add(spire);
        const light = new THREE.PointLight(PALETTE.covenGold, 18, 14, 1.4);
        light.position.set(0, 3.4, 1.2);
        group.add(light);
      }
    } else if (type === 'foundry') {
      // NEW: Blood-Iron Foundry (stone-and-iron smithy forge w/ molten hearth + anvil + blast chimney!)
      const hall = new THREE.Mesh(new THREE.BoxGeometry(2.55, 1.55, 2.05), this.mats.stoneWall);
      hall.position.set(0, 0.95, -0.15);
      group.add(hall);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(2.15, 1.15, 4), this.mats.iron);
      roof.position.set(0, 2.24, -0.15);
      roof.rotation.y = Math.PI / 4;
      roof.scale.set(1.18, 0.86, 0.95);
      group.add(roof);

      // Open glowing molten crimson hearth
      const hearth = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.88, 0.25), this.mats.forgeGlow);
      hearth.position.set(-0.35, 0.72, 0.88);
      hearth.userData.skipOutline = true;
      group.add(hearth);
      const arch = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.22, 0.34), this.mats.obsidianLight);
      arch.position.set(-0.35, 1.22, 0.9);
      group.add(arch);

      // Giant iron anvil + hammer
      const anvilBase = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), this.mats.woodDark);
      anvilBase.position.set(0.76, 0.44, 0.95);
      group.add(anvilBase);
      const anvil = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.24, 0.28), this.mats.silverBright);
      anvil.position.set(0.76, 0.72, 0.95);
      group.add(anvil);

      // Brick blast chimney
      const stack = new THREE.Mesh(new THREE.BoxGeometry(0.68, 2.65, 0.68), this.mats.brick);
      stack.position.set(-0.88, 2.2, -0.78);
      group.add(stack);
      const stackGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.14, 6), this.mats.forgeGlow);
      stackGlow.position.set(-0.88, 3.55, -0.78);
      stackGlow.userData.skipOutline = true;
      group.add(stackGlow);

      if (level === 2) {
        // Towering twin forge smokestack + glowing magma trough + gantry arm!
        const stack2 = new THREE.Mesh(new THREE.BoxGeometry(0.64, 3.35, 0.64), this.mats.brick);
        stack2.position.set(0.92, 2.6, -0.72);
        group.add(stack2);
        const trough = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.18, 0.46), this.mats.forgeGlow);
        trough.position.set(0, 0.34, 1.28);
        trough.userData.skipOutline = true;
        group.add(trough);
        const light = new THREE.PointLight(PALETTE.forgeGlow, 22, 14, 1.35);
        light.position.set(0, 1.5, 1.3);
        group.add(light);
      }
    } else {
      // NEW: Nightshade Manor (grand two-story gothic vampire estate w/ rose stained-glass window!)
      const mainWing = new THREE.Mesh(new THREE.BoxGeometry(2.65, 2.15, 1.92), this.mats.stoneLight);
      mainWing.position.set(0, 1.26, -0.1);
      group.add(mainWing);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(2.3, 1.55, 4), this.mats.slateRoofWarm);
      roof.position.set(0, 3.05, -0.1);
      roof.rotation.y = Math.PI / 4;
      roof.scale.set(1.22, 1.0, 0.88);
      group.add(roof);

      // Front grand foyer steps
      const steps = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.24, 0.56), this.mats.stoneWall);
      steps.position.set(0, 0.32, 1.06);
      group.add(steps);

      // Tall glowing rose stained-glass window
      const roseFrame = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.08, 6, 12), this.mats.brass);
      roseFrame.position.set(0, 1.65, 0.88);
      group.add(roseFrame);
      const roseGlass = new THREE.Mesh(new THREE.CircleGeometry(0.42, 12), this.mats.roseGlassGlow);
      roseGlass.position.set(0, 1.65, 0.89);
      roseGlass.userData.skipOutline = true;
      group.add(roseGlass);

      // Twin corner spire turrets w/ crimson-gold finials
      [-1.36, 1.36].forEach((tx) => {
        const t = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.52, 2.55, 8), this.mats.obsidianLight);
        t.position.set(tx, 1.48, -0.2);
        group.add(t);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.35, 8), this.mats.slateRoofWarm);
        cap.position.set(tx, 3.38, -0.2);
        group.add(cap);
        const fin = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), this.mats.goldGlow);
        fin.position.set(tx, 4.14, -0.2);
        fin.userData.skipOutline = true;
        group.add(fin);
      });

      this.addLeadedWindow(group, -0.82, 0.92, 0.88, 0.38, 0.54, 0, this.mats.windowGlow);
      this.addLeadedWindow(group, 0.82, 0.92, 0.88, 0.38, 0.54, 0, this.mats.windowGlow);

      if (level === 2) {
        // Magnificent soaring central cathedral spire + crimson banners + violet-gold glow!
        const spireBase = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.64, 1.85, 8), this.mats.stoneWall);
        spireBase.position.set(0, 3.5, -0.15);
        group.add(spireBase);
        const spireCap = new THREE.Mesh(new THREE.ConeGeometry(0.7, 2.15, 8), this.mats.slateRoofWarm);
        spireCap.position.set(0, 5.4, -0.15);
        group.add(spireCap);
        const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), this.mats.roseGlassGlow);
        gem.position.set(0, 6.62, -0.15);
        gem.userData.skipOutline = true;
        group.add(gem);
        const light = new THREE.PointLight(PALETTE.clottingViolet, 20, 14, 1.35);
        light.position.set(0, 2.6, 1.2);
        group.add(light);
      }
    }

    this.enableShadow(group);
    return group;
  }

  // =========================================================================
  // GRAND 3-STAGE ESCALATING HUMAN WARCAMP (facing local +X!)
  // =========================================================================
  public createWarcamp(): {
    group: THREE.Group;
    stage1: THREE.Group;
    stage2: THREE.Group;
    stage3: THREE.Group;
    fireFlames: THREE.Mesh[];
  } {
    const group = new THREE.Group();
    const fireFlames: THREE.Mesh[] = [];

    const pad = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 5.6, 0.2, 12), this.mats.woodDark);
    pad.position.y = 0.06;
    pad.scale.set(1.22, 1, 1.1);
    group.add(pad);

    // ---- STAGE 1: Scouting Camp ----
    const stage1 = new THREE.Group();
    const tentOffsets = [
      { x: -2.4, z: -2.1, rot: 0.45, s: 1.32 },
      { x: -2.5, z: 2.0, rot: -0.35, s: 1.18 },
      { x: 0.65, z: -3.1, rot: 0.88, s: 1.15 },
      { x: 0.55, z: 3.1, rot: -0.75, s: 1.0 },
    ];
    tentOffsets.forEach((t, idx) => {
      const tent = new THREE.Mesh(new THREE.ConeGeometry(1.32, 1.85, 4), this.mats.canvasTent);
      tent.position.set(t.x, 0.96, t.z);
      tent.rotation.y = Math.PI / 4 + t.rot;
      tent.scale.set(1.28 * t.s, 1.0 * t.s, 0.94 * t.s);
      stage1.add(tent);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.08, 1.38 * t.s), this.mats.crusadeRed);
      stripe.position.set(t.x, 0.66, t.z);
      stripe.rotation.y = t.rot;
      stage1.add(stripe);
      if (idx === 0) {
        const fin = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), this.mats.crusadeGold);
        fin.position.set(t.x, 2.38, t.z);
        stage1.add(fin);
      }
    });

    // Roaring campfire + stone ring + cooking pot tripod
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4;
      const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.18, 0), this.mats.stoneWall);
      stone.position.set(Math.cos(ang) * 0.56, 0.14, Math.sin(ang) * 0.56);
      stage1.add(stone);
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.88, 5), this.mats.woodDark);
      log.position.set(Math.cos(ang) * 0.32, 0.18, Math.sin(ang) * 0.32);
      log.rotation.set(0, -ang, Math.PI / 2);
      stage1.add(log);
    }
    const campFlame = new THREE.Mesh(new THREE.OctahedronGeometry(0.48, 0), this.mats.torchGlow);
    campFlame.position.set(0, 0.72, 0);
    campFlame.scale.set(1.08, 1.8, 1.08);
    campFlame.userData.skipOutline = true;
    stage1.add(campFlame);
    fireFlames.push(campFlame);

    const campLight = new THREE.PointLight(PALETTE.torchLight, 38, 28, 1.25);
    campLight.position.set(0, 2.3, 0);
    stage1.add(campLight);

    // Weapon rack, crates & defensive stake chevaux-de-frise
    [
      { x: 1.8, z: 1.75 },
      { x: 2.35, z: 1.2 },
      { x: 1.65, z: -1.95 },
    ].forEach((c) => {
      const crate = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.58, 0.66), this.mats.woodWarm);
      crate.position.set(c.x, 0.36, c.z);
      stage1.add(crate);
    });
    [-3.2, -2.3, 2.3, 3.2].forEach((sz) => {
      const stake = new THREE.Mesh(new THREE.ConeGeometry(0.11, 1.28, 5), this.mats.woodDark);
      stake.position.set(3.35, 0.55, sz);
      stake.rotation.z = -0.58;
      stage1.add(stake);
    });
    group.add(stage1);

    // ---- STAGE 2: Siege Outpost (+ Palisade, Watchtowers & Detailed Wooden Catapult!) ----
    const stage2 = new THREE.Group();
    const wallCount = 22;
    for (let i = 0; i < wallCount; i++) {
      const ang = (i / wallCount) * Math.PI * 2;
      if (Math.cos(ang) > 0.78) continue;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 2.45, 6), this.mats.woodDark);
      post.position.set(Math.cos(ang) * 4.75, 1.25, Math.sin(ang) * 4.35);
      stage2.add(post);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.48, 6), this.mats.woodWarm);
      tip.position.set(Math.cos(ang) * 4.75, 2.68, Math.sin(ang) * 4.35);
      stage2.add(tip);
    }

    [-3.15, 3.15].forEach((tz) => {
      const wt = new THREE.Mesh(new THREE.BoxGeometry(1.45, 3.7, 1.45), this.mats.woodDark);
      wt.position.set(2.8, 1.9, tz);
      stage2.add(wt);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(1.32, 1.3, 4), this.mats.crusadeRed);
      roof.position.set(2.8, 4.35, tz);
      roof.rotation.y = Math.PI / 4;
      stage2.add(roof);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.8, 5), this.mats.iron);
      pole.position.set(3.3, 4.3, tz);
      stage2.add(pole);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 1.65, 4, 6), this.mats.warcampBanner);
      flag.position.set(3.3, 4.7, tz + 0.45);
      flag.rotation.y = Math.PI / 2;
      flag.userData.skipOutline = true;
      stage2.add(flag);
    });

    // Detailed Wooden Siege Catapult!
    const cat = new THREE.Group();
    cat.position.set(1.6, 0.16, -1.6);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.24, 1.15), this.mats.woodWarm);
    frame.position.y = 0.24;
    cat.add(frame);
    [-0.55, 0.55].forEach((wz) => {
      [-0.65, 0.65].forEach((wx) => {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.12, 8), this.mats.woodDark);
        wheel.rotation.x = Math.PI / 2;
        wheel.position.set(wx, 0.24, wz);
        cat.add(wheel);
      });
    });
    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.14, 0.16), this.mats.woodDark);
    arm.position.set(-0.2, 0.85, 0);
    arm.rotation.z = -0.52;
    cat.add(arm);
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.14, 0.2, 6), this.mats.iron);
    cup.position.set(-0.85, 1.32, 0);
    cat.add(cup);
    const boulder = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), this.mats.torchGlow);
    boulder.position.set(-0.85, 1.48, 0);
    boulder.userData.skipOutline = true;
    cat.add(boulder);
    stage2.add(cat);

    stage2.visible = false;
    group.add(stage2);

    // ---- STAGE 3: Crusade Fortress (Chapterhouse Keep!) ----
    const stage3 = new THREE.Group();
    const hall = new THREE.Mesh(new THREE.BoxGeometry(3.4, 3.6, 4.6), this.mats.stoneWall);
    hall.position.set(-1.6, 1.9, 0);
    stage3.add(hall);
    // Flying buttresses + stained-gold lancet windows
    [-1.4, 0, 1.4].forEach((bz) => {
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.45, 0.42), this.mats.holyGlow);
      win.position.set(0.14, 2.25, bz);
      win.userData.skipOutline = true;
      stage3.add(win);
    });
    const hallRoof = new THREE.Mesh(new THREE.ConeGeometry(3.25, 3.05, 4), this.mats.crusadeRed);
    hallRoof.position.set(-1.6, 5.15, 0);
    hallRoof.rotation.y = Math.PI / 4;
    hallRoof.scale.set(0.95, 1.0, 1.32);
    stage3.add(hallRoof);
    const goldCross = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.65, 0.24), this.mats.crusadeGold);
    goldCross.position.set(-1.6, 7.05, 0);
    stage3.add(goldCross);
    const goldCrossBar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 1.05), this.mats.crusadeGold);
    goldCrossBar.position.set(-1.6, 7.3, 0);
    stage3.add(goldCrossBar);

    [-1.85, 1.85].forEach((bz) => {
      const brazier = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.34, 1.62, 6), this.mats.iron);
      brazier.position.set(4.35, 0.88, bz);
      stage3.add(brazier);
      const flame = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), this.mats.holyGlow);
      flame.position.set(4.35, 1.98, bz);
      flame.scale.set(1.08, 1.68, 1.08);
      flame.userData.skipOutline = true;
      stage3.add(flame);
      fireFlames.push(flame);
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.95, 5), this.mats.iron);
      spike.position.set(4.75, 0.9, bz * 1.68);
      spike.rotation.z = -0.68;
      stage3.add(spike);
    });
    stage3.visible = false;
    group.add(stage3);

    this.enableShadow(group);
    return { group, stage1, stage2, stage3, fireFlames };
  }

  // =========================================================================
  // ALL UPGRADED ENVIRONMENTAL PROPS & LANDMARKS
  // =========================================================================
  public createProp(type: PropType, variant = 0): THREE.Group {
    const group = new THREE.Group();
    const pv = Math.abs(Math.floor(variant));

    switch (type) {
      case 'tree': {
        const tv = pv % 3;
        if (tv === 1) {
          // Variant 1: Gnarled spreading dark gothic oak with hanging amber lantern
          const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.4, 1.95, 7), this.mats.woodDark);
          trunk.position.y = 0.96;
          group.add(trunk);
          const canopies = [
            { x: 0, y: 2.35, z: 0, s: 1.15, mat: this.mats.foliageDark },
            { x: 0.72, y: 2.05, z: 0.38, s: 0.78, mat: this.mats.foliageMid },
            { x: -0.68, y: 2.15, z: -0.35, s: 0.82, mat: this.mats.foliageDark },
            { x: 0.12, y: 3.05, z: -0.18, s: 0.75, mat: this.mats.foliageTip },
          ];
          canopies.forEach((cn) => {
            const m = new THREE.Mesh(new THREE.DodecahedronGeometry(cn.s, 0), cn.mat);
            m.position.set(cn.x, cn.y, cn.z);
            m.scale.set(1.12, 0.78, 1.06);
            group.add(m);
          });
          const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.2, 0.14), this.mats.lanternGlow);
          lamp.position.set(0.68, 1.38, 0.38);
          lamp.userData.skipOutline = true;
          group.add(lamp);
        } else {
          // Variant 0 / 2: Tall jagged gothic pine (variant 2 is windswept crooked)
          const lean = tv === 2 ? 0.14 : 0;
          const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.34, 1.65, 6), this.mats.woodDark);
          trunk.position.y = 0.82;
          trunk.rotation.z = lean;
          group.add(trunk);
          for (let r = 0; r < 3; r++) {
            const ang = (r * Math.PI * 2) / 3;
            const root = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 0.65), this.mats.woodDark);
            root.position.set(Math.sin(ang) * 0.26, 0.14, Math.cos(ang) * 0.26);
            root.rotation.y = ang;
            root.rotation.x = 0.36;
            group.add(root);
          }
          const tiers = [
            { r: 1.48, h: 1.75, y: 1.95, ox: 0.06, oz: -0.04, mat: this.mats.foliageDark },
            { r: 1.24, h: 1.55, y: 2.75, ox: -0.08 - lean * 0.8, oz: 0.06, mat: this.mats.foliageDark },
            { r: 0.96, h: 1.4, y: 3.5, ox: 0.05 - lean * 1.4, oz: 0.05, mat: this.mats.foliageMid },
            { r: 0.62, h: 1.2, y: 4.25, ox: -0.03 - lean * 2.1, oz: -0.03, mat: this.mats.foliageTip },
          ];
          tiers.forEach((t, i) => {
            const c = new THREE.Mesh(new THREE.ConeGeometry(t.r, t.h, 7), t.mat);
            c.position.set(t.ox, t.y, t.oz);
            c.rotation.y = i * 0.55;
            c.rotation.z = lean * 0.6;
            group.add(c);
          });
        }
        break;
      }
      case 'cypress_tree': {
        // Tall brooding gothic autumn-crimson/plum cypress silhouette
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.24, 1.35, 6), this.mats.woodDark);
        trunk.position.y = 0.68;
        group.add(trunk);
        const body1 = new THREE.Mesh(new THREE.ConeGeometry(0.76, 3.85, 7), this.mats.cypressCrimson);
        body1.position.y = 2.65;
        group.add(body1);
        const body2 = new THREE.Mesh(new THREE.ConeGeometry(0.54, 2.55, 7), this.mats.cypressTip);
        body2.position.set(0.06, 3.95, 0.04);
        group.add(body2);
        break;
      }
      case 'dead_tree': {
        // Gnarly twisted oak with splayed roots & secondary twigs
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.36, 2.65, 6), this.mats.woodDark);
        trunk.position.y = 1.32;
        trunk.rotation.z = 0.12;
        group.add(trunk);
        [
          { x: 0.52, y: 1.9, z: 0, rz: -0.92, rx: 0.1, l: 1.5 },
          { x: -0.44, y: 2.2, z: 0.24, rz: 0.94, rx: 0.3, l: 1.35 },
          { x: 0.2, y: 2.55, z: -0.38, rz: -0.45, rx: -0.78, l: 1.15 },
          { x: -0.25, y: 2.7, z: -0.25, rz: 0.65, rx: -0.55, l: 0.82 },
        ].forEach((b) => {
          const br = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.12, b.l, 5), this.mats.woodDark);
          br.position.set(b.x, b.y, b.z);
          br.rotation.set(b.rx, 0, b.rz);
          group.add(br);
        });
        break;
      }
      case 'ruin_arch': {
        // TRUE curved gothic pointed arch constructed from individual angled wedge voussoir stone blocks!
        [-1.85, 1.85].forEach((px) => {
          const base = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.45, 1.02), this.mats.stoneLight);
          base.position.set(px, 0.22, 0);
          group.add(base);
          const col = new THREE.Mesh(new THREE.BoxGeometry(0.7, 2.55, 0.72), this.mats.stoneWall);
          col.position.set(px, 1.68, 0);
          group.add(col);
          const cap = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.24, 0.92), this.mats.stoneLight);
          cap.position.set(px, 3.0, 0);
          group.add(cap);
        });
        // Individual angled voussoirs curving up to pointed keystone apex
        for (let s = -1; s <= 1; s += 2) {
          for (let i = 0; i < 4; i++) {
            const t = i / 3.5;
            const ang = t * 1.02;
            const vx = s * (1.85 - Math.sin(ang) * 1.72);
            const vy = 3.05 + Math.sin(t * Math.PI * 0.5) * 1.48;
            const block = new THREE.Mesh(
              new THREE.BoxGeometry(0.68, 0.52, 0.76),
              i % 2 === 0 ? this.mats.stoneWall : this.mats.stoneLight
            );
            block.position.set(vx, vy, 0);
            block.rotation.z = s * (-ang * 0.85);
            group.add(block);
          }
        }
        const keystone = new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 0), this.mats.stoneLight);
        keystone.position.set(0, 4.72, 0);
        keystone.scale.set(0.9, 1.3, 1.05);
        group.add(keystone);
        // Fallen mossy rubble stones around piers
        [
          { x: -1.4, z: 0.72, s: 0.28 },
          { x: 1.55, z: -0.68, s: 0.24 },
          { x: 1.15, z: 0.65, s: 0.2 },
        ].forEach((r) => {
          const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(r.s, 0), this.mats.moss);
          stone.position.set(r.x, r.s * 0.45, r.z);
          group.add(stone);
        });
        break;
      }
      case 'statue': {
        // Winged gothic angel/reaper statue on stepped plinth holding subtle ember chalice
        const p1 = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.36, 1.42), this.mats.obsidianLight);
        p1.position.y = 0.18;
        group.add(p1);
        const p2 = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.88, 1.08), this.mats.stoneWall);
        p2.position.y = 0.78;
        group.add(p2);
        const fig = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.44, 1.65, 7), this.mats.stoneLight);
        fig.position.y = 2.02;
        group.add(fig);
        const hood = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.56, 6), this.mats.stoneLight);
        hood.position.y = 3.05;
        group.add(hood);
        const chalice = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), this.mats.crimsonGlow);
        chalice.position.set(0, 2.25, 0.42);
        chalice.userData.skipOutline = true;
        group.add(chalice);
        [-0.5, 0.5].forEach((wx) => {
          const wing1 = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.55, 4), this.mats.stoneWall);
          wing1.position.set(wx, 2.38, -0.22);
          wing1.rotation.z = wx > 0 ? -0.42 : 0.42;
          group.add(wing1);
          const wing2 = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.05, 4), this.mats.stoneLight);
          wing2.position.set(wx * 1.45, 2.65, -0.28);
          wing2.rotation.z = wx > 0 ? -0.82 : 0.82;
          group.add(wing2);
        });
        break;
      }
      case 'fountain': {
        // Grand gothic octagonal blood-and-obsidian courtyard fountain
        const rim = new THREE.Mesh(new THREE.CylinderGeometry(1.52, 1.7, 0.54, 8), this.mats.stoneLight);
        rim.position.y = 0.27;
        group.add(rim);
        const rimLip = new THREE.Mesh(new THREE.TorusGeometry(1.48, 0.08, 6, 8), this.mats.obsidianLight);
        rimLip.rotation.x = Math.PI / 2;
        rimLip.position.y = 0.54;
        group.add(rimLip);
        const pool = new THREE.Mesh(new THREE.CircleGeometry(1.32, 8), this.mats.wineryRoof);
        pool.rotation.x = -Math.PI / 2;
        pool.position.y = 0.52;
        pool.userData.skipOutline = true;
        group.add(pool);
        const glowRing = new THREE.Mesh(new THREE.RingGeometry(0.55, 1.05, 8), this.mats.crimsonGlow);
        glowRing.rotation.x = -Math.PI / 2;
        glowRing.position.y = 0.535;
        glowRing.userData.skipOutline = true;
        group.add(glowRing);
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.38, 1.32, 8), this.mats.stoneWall);
        stem.position.y = 1.02;
        group.add(stem);
        const upperBasin = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.34, 0.3, 8), this.mats.obsidianLight);
        upperBasin.position.y = 1.66;
        group.add(upperBasin);
        const upperPool = new THREE.Mesh(new THREE.CircleGeometry(0.6, 8), this.mats.crimsonGlow);
        upperPool.rotation.x = -Math.PI / 2;
        upperPool.position.y = 1.82;
        upperPool.userData.skipOutline = true;
        group.add(upperPool);
        const spire = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.62, 6), this.mats.brass);
        spire.position.y = 2.15;
        group.add(spire);
        const spout = new THREE.Mesh(new THREE.OctahedronGeometry(0.17, 0), this.mats.lanternGlow);
        spout.position.y = 2.52;
        spout.userData.skipOutline = true;
        group.add(spout);
        break;
      }
      case 'market_stall': {
        // Charming striped crimson-cream market canopy over wooden trestle counter + lanterns
        const counter = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.78, 0.95), this.mats.woodWarm);
        counter.position.set(0, 0.39, 0);
        group.add(counter);
        [-0.96, 0.96].forEach((px) => {
          [-0.42, 0.42].forEach((pz) => {
            const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 1.85, 5), this.mats.woodDark);
            post.position.set(px, 0.92, pz);
            group.add(post);
          });
        });
        // Striped canopy panels
        for (let i = -2; i <= 2; i++) {
          const panel = new THREE.Mesh(
            new THREE.BoxGeometry(0.45, 0.1, 1.38),
            Math.abs(i) % 2 === 0 ? this.mats.crusadeRed : this.mats.canvasTent
          );
          panel.position.set(i * 0.44, 1.92, 0);
          panel.rotation.x = 0.2;
          group.add(panel);
        }
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 0.18), this.mats.lanternGlow);
        lamp.position.set(0.75, 1.62, 0.56);
        lamp.userData.skipOutline = true;
        group.add(lamp);
        const crate = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.4, 0.45), this.mats.hay);
        crate.position.set(-0.52, 0.96, 0.05);
        group.add(crate);
        const cask = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.38, 7), this.mats.woodDark);
        cask.position.set(0.38, 0.96, 0.08);
        group.add(cask);
        break;
      }
      case 'banner_post': {
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, 0.32, 6), this.mats.stoneWall);
        base.position.y = 0.16;
        group.add(base);
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 3.15, 6), this.mats.iron);
        pole.position.y = 1.68;
        group.add(pole);
        const crossBar = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.07, 0.07), this.mats.brass);
        crossBar.position.set(0, 3.12, 0);
        group.add(crossBar);
        const pennant = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 1.65, 3, 5), this.mats.villageBanner);
        pennant.position.set(0, 2.28, 0.02);
        pennant.userData.skipOutline = true;
        group.add(pennant);
        const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), this.mats.goldGlow);
        tip.position.y = 3.38;
        tip.userData.skipOutline = true;
        group.add(tip);
        break;
      }
      case 'rock': {
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.68, 0), this.mats.stoneWall);
        rock.position.y = 0.32;
        rock.scale.set(1.25, 0.72, 1.05);
        group.add(rock);
        const moss = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), this.mats.moss);
        moss.position.set(0.22, 0.56, 0.1);
        moss.scale.set(1.2, 0.38, 1.0);
        group.add(moss);
        break;
      }
      case 'rock_cluster': {
        [
          { x: 0, z: 0, s: 0.78 },
          { x: 0.68, z: 0.38, s: 0.48 },
          { x: -0.52, z: 0.46, s: 0.42 },
          { x: -0.22, z: -0.55, s: 0.34 },
        ].forEach((r, idx) => {
          const m = new THREE.Mesh(
            new THREE.DodecahedronGeometry(r.s, 0),
            idx === 0 ? this.mats.stoneWall : this.mats.stoneLight
          );
          m.position.set(r.x, r.s * 0.42, r.z);
          m.scale.set(1.15, 0.72, 1.0);
          group.add(m);
        });
        if (pv % 3 === 2) {
          // Subtle glowing crimson crystal shard embedded in basalt outcrop
          const shard = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.78, 5), this.mats.crimsonGlow);
          shard.position.set(0.26, 0.52, -0.18);
          shard.rotation.z = -0.32;
          shard.userData.skipOutline = true;
          group.add(shard);
        } else {
          const moss = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 0), this.mats.mossBright);
          moss.position.set(-0.15, 0.64, 0.15);
          moss.scale.set(1.4, 0.32, 1.1);
          group.add(moss);
        }
        break;
      }
      case 'lantern_post': {
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 0.34, 6), this.mats.stoneWall);
        base.position.y = 0.17;
        group.add(base);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.095, 2.55, 6), this.mats.iron);
        post.position.y = 1.48;
        group.add(post);
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.09, 0.09), this.mats.iron);
        arm.position.set(0.27, 2.62, 0);
        group.add(arm);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.16, 4), this.mats.iron);
        cap.position.set(0.48, 2.54, 0);
        group.add(cap);
        const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.36, 0.28), this.mats.lanternGlow);
        bulb.position.set(0.48, 2.28, 0);
        bulb.userData.skipOutline = true;
        group.add(bulb);
        break;
      }
      case 'brazier': {
        const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.44, 0.58, 6), this.mats.stoneWall);
        ped.position.y = 0.29;
        group.add(ped);
        const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.22, 0.36, 6), this.mats.iron);
        bowl.position.y = 0.74;
        group.add(bowl);
        const flame = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), this.mats.torchGlow);
        flame.position.y = 1.08;
        flame.scale.set(1.02, 1.62, 1.02);
        flame.userData.skipOutline = true;
        group.add(flame);
        break;
      }
      case 'ruin_pillar': {
        const base = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.34, 0.98), this.mats.obsidianLight);
        base.position.y = 0.17;
        group.add(base);
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 2.1, 7), this.mats.stoneWall);
        p.position.y = 1.28;
        group.add(p);
        const top = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.24, 0.84), this.mats.stoneLight);
        top.position.y = 2.38;
        group.add(top);
        break;
      }
      case 'well': {
        const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.96, 1.04, 0.74, 10), this.mats.stoneWall);
        rim.position.y = 0.37;
        group.add(rim);
        const pool = new THREE.Mesh(new THREE.CircleGeometry(0.76, 10), this.mats.wellGlow);
        pool.rotation.x = -Math.PI / 2;
        pool.position.y = 0.75;
        pool.userData.skipOutline = true;
        group.add(pool);
        [-0.84, 0.84].forEach((px) => {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 1.72, 5), this.mats.woodDark);
          post.position.set(px, 1.24, 0);
          group.add(post);
        });
        const roof = new THREE.Mesh(new THREE.ConeGeometry(1.42, 0.95, 4), this.mats.slateRoof);
        roof.position.y = 2.36;
        roof.rotation.y = Math.PI / 4;
        roof.scale.set(1.2, 1.0, 0.88);
        group.add(roof);
        break;
      }
      case 'cathedral_arch': {
        // Towering pointed gothic cathedral rib-arch with stained-glass rose tracery fragment
        [-2.2, 2.2].forEach((px) => {
          const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.65, 1.2), this.mats.obsidianLight);
          plinth.position.set(px, 0.32, 0);
          group.add(plinth);
          const col = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.48, 3.8, 8), this.mats.stoneWall);
          col.position.set(px, 2.55, 0);
          group.add(col);
          const buttress = new THREE.Mesh(new THREE.BoxGeometry(0.48, 2.8, 0.95), this.mats.stoneLight);
          buttress.position.set(px + (px > 0 ? 0.55 : -0.55), 1.6, 0);
          group.add(buttress);
          const pinnacle = new THREE.Mesh(new THREE.ConeGeometry(0.36, 1.25, 4), this.mats.obsidian);
          pinnacle.position.set(px, 5.05, 0);
          pinnacle.rotation.y = Math.PI / 4;
          group.add(pinnacle);
        });
        for (let s = -1; s <= 1; s += 2) {
          for (let i = 0; i < 4; i++) {
            const t = i / 3.5;
            const ang = t * 1.05;
            const vx = s * (2.2 - Math.sin(ang) * 2.02);
            const vy = 4.35 + Math.sin(t * Math.PI * 0.5) * 1.85;
            const block = new THREE.Mesh(
              new THREE.BoxGeometry(0.75, 0.56, 0.85),
              i % 2 === 0 ? this.mats.obsidianLight : this.mats.stoneLight
            );
            block.position.set(vx, vy, 0);
            block.rotation.z = s * (-ang * 0.88);
            group.add(block);
          }
        }
        const roseFrame = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.1, 6, 12), this.mats.obsidianLight);
        roseFrame.position.set(0, 4.95, 0);
        group.add(roseFrame);
        const rosePane = new THREE.Mesh(new THREE.CircleGeometry(0.64, 12), this.mats.roseGlassGlow);
        rosePane.position.set(0, 4.95, 0);
        rosePane.userData.skipOutline = true;
        group.add(rosePane);
        break;
      }
      case 'gargoyle_pillar': {
        // Fluted dark stone plinth crowned with a horned crouched obsidian gargoyle & ember bowl
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.45, 1.15), this.mats.obsidianLight);
        plinth.position.y = 0.22;
        group.add(plinth);
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.44, 2.25, 8), this.mats.stoneWall);
        shaft.position.y = 1.55;
        group.add(shaft);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.26, 0.98), this.mats.stoneLight);
        cap.position.y = 2.75;
        group.add(cap);
        const body = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.52, 0.72), this.mats.obsidian);
        body.position.set(0, 3.12, 0.06);
        group.add(body);
        [-0.32, 0.32].forEach((wx) => {
          const wing = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.95, 4), this.mats.obsidian);
          wing.position.set(wx, 3.48, -0.14);
          wing.rotation.z = wx > 0 ? -0.42 : 0.42;
          group.add(wing);
        });
        const ember = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), this.mats.crimsonGlow);
        ember.position.set(0, 3.04, 0.52);
        ember.userData.skipOutline = true;
        group.add(ember);
        break;
      }
      case 'blood_obelisk': {
        // Tall fractured obsidian standing monolith veined with crimson runes & floating shard tip
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.95, 0.45, 6), this.mats.obsidianLight);
        base.position.y = 0.22;
        group.add(base);
        const monolith = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.52, 2.95, 6), this.mats.obsidian);
        monolith.position.y = 1.82;
        group.add(monolith);
        for (let i = 0; i < 3; i++) {
          const ang = (i * Math.PI * 2) / 3;
          const vein = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.9, 0.14), this.mats.crimsonGlow);
          vein.position.set(Math.sin(ang) * 0.38, 1.75, Math.cos(ang) * 0.38);
          vein.rotation.y = ang;
          vein.userData.skipOutline = true;
          group.add(vein);
        }
        const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), this.mats.crimsonImpaleGlow);
        tip.position.y = 3.72;
        tip.scale.set(0.7, 1.45, 0.7);
        tip.userData.skipOutline = true;
        group.add(tip);
        break;
      }
      case 'grave': {
        const gv = pv % 4;
        if (gv === 1) {
          // Celtic stone cross
          const base = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.18, 0.36), this.mats.stoneWall);
          base.position.y = 0.09;
          group.add(base);
          const v = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.12, 0.16), this.mats.stoneLight);
          v.position.y = 0.62;
          group.add(v);
          const h = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.16, 0.16), this.mats.stoneLight);
          h.position.y = 0.86;
          group.add(h);
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.04, 5, 10), this.mats.stoneWall);
          ring.position.y = 0.86;
          group.add(ring);
        } else if (gv === 2) {
          // Mini cracked sarcophagus
          const sarc = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.42, 1.38), this.mats.stoneWall);
          sarc.position.y = 0.21;
          group.add(sarc);
          const lid = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.14, 1.44), this.mats.stoneLight);
          lid.position.set(0.06, 0.48, 0);
          lid.rotation.y = 0.08;
          group.add(lid);
        } else if (gv === 3) {
          // Weathered miniature obelisk
          const ob = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.26, 1.25, 4), this.mats.obsidianLight);
          ob.position.y = 0.62;
          ob.rotation.y = Math.PI / 4;
          group.add(ob);
        } else {
          // Classic mossy arched headstone
          const stone = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.92, 0.16), this.mats.stoneLight);
          stone.position.y = 0.46;
          stone.rotation.z = 0.08;
          group.add(stone);
          const base = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.18, 0.32), this.mats.stoneWall);
          base.position.y = 0.09;
          group.add(base);
        }
        break;
      }
      case 'cross': {
        const v = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.22, 0.16), this.mats.stoneLight);
        v.position.y = 0.61;
        v.rotation.z = -0.06;
        group.add(v);
        const h = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.16, 0.16), this.mats.stoneLight);
        h.position.y = 0.88;
        h.rotation.z = -0.06;
        group.add(h);
        break;
      }
      case 'iron_fence': {
        for (let i = -2; i <= 2; i++) {
          const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.045, 1.28, 5), this.mats.iron);
          bar.position.set(i * 0.42, 0.64, 0);
          group.add(bar);
          const tip = new THREE.Mesh(new THREE.ConeGeometry(0.072, 0.22, 4), this.mats.iron);
          tip.position.set(i * 0.42, 1.34, 0);
          group.add(tip);
        }
        const rail = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.08, 0.08), this.mats.iron);
        rail.position.y = 0.84;
        group.add(rail);
        break;
      }
      case 'stone_wall': {
        const w = new THREE.Mesh(new THREE.BoxGeometry(2.65, 1.3, 0.68), this.mats.stoneWall);
        w.position.y = 0.65;
        group.add(w);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.22, 0.82), this.mats.stoneLight);
        cap.position.y = 1.36;
        group.add(cap);
        for (let m = -1; m <= 1; m++) {
          const merlon = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.36, 0.56), this.mats.stoneLight);
          merlon.position.set(m * 0.92, 1.62, 0);
          group.add(merlon);
        }
        break;
      }
      case 'cart': {
        const bed = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.46, 1.08), this.mats.woodWarm);
        bed.position.y = 0.56;
        group.add(bed);
        [-0.78, 0.78].forEach((wz) => {
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.14, 10), this.mats.woodDark);
          wheel.rotation.x = Math.PI / 2;
          wheel.position.set(0, 0.42, wz * 0.76);
          group.add(wheel);
        });
        const hay = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.4, 0.86), this.mats.hay);
        hay.position.y = 0.94;
        group.add(hay);
        break;
      }
      case 'hay_bale': {
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.88, 8), this.mats.hay);
        b.rotation.z = Math.PI / 2;
        b.position.y = 0.42;
        group.add(b);
        [-0.25, 0.25].forEach((bx) => {
          const twine = new THREE.Mesh(new THREE.TorusGeometry(0.445, 0.025, 4, 10), this.mats.woodDark);
          twine.rotation.y = Math.PI / 2;
          twine.position.set(bx, 0.42, 0);
          group.add(twine);
        });
        break;
      }
      case 'mushroom_ring': {
        for (let i = 0; i < 6; i++) {
          const ang = (i / 6) * Math.PI * 2;
          const r = 0.68;
          const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.22, 5), this.mats.canvasTent);
          stem.position.set(Math.cos(ang) * r, 0.11, Math.sin(ang) * r);
          group.add(stem);
          const cap = new THREE.Mesh(
            new THREE.ConeGeometry(0.18, 0.16, 6),
            i % 2 === 0 ? this.mats.violetGlow : this.mats.emeraldGlow
          );
          cap.position.set(Math.cos(ang) * r, 0.26, Math.sin(ang) * r);
          cap.userData.skipOutline = true;
          group.add(cap);
        }
        break;
      }
      case 'signpost': {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1.9, 5), this.mats.woodDark);
        post.position.y = 0.95;
        group.add(post);
        const sign1 = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.26, 0.08), this.mats.woodWarm);
        sign1.position.set(0.32, 1.54, 0);
        sign1.rotation.y = 0.25;
        group.add(sign1);
        const sign2 = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.24, 0.08), this.mats.woodWarm);
        sign2.position.set(-0.28, 1.2, 0);
        sign2.rotation.y = -0.35;
        group.add(sign2);
        break;
      }
      case 'bush': {
        const b1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.56, 0), this.mats.moss);
        b1.position.y = 0.28;
        b1.scale.set(1.28, 0.72, 1.12);
        group.add(b1);
        const b2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.38, 0), this.mats.mossBright);
        b2.position.set(0.42, 0.22, 0.26);
        b2.scale.set(1.15, 0.7, 1.05);
        group.add(b2);
        break;
      }
      case 'barrel_stack': {
        [
          { x: -0.28, y: 0.34, z: 0 },
          { x: 0.28, y: 0.34, z: 0 },
          { x: 0, y: 0.34, z: 0.44 },
          { x: 0, y: 0.88, z: 0.16 },
        ].forEach((b) => {
          const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.22, 0.65, 8), this.mats.woodWarm);
          bar.position.set(b.x, b.y, b.z);
          group.add(bar);
          const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.025, 4, 8), this.mats.iron);
          hoop.rotation.x = Math.PI / 2;
          hoop.position.set(b.x, b.y + 0.18, b.z);
          group.add(hoop);
        });
        break;
      }
      case 'crate':
      case 'cottage_deco':
      case 'fence':
      default: {
        const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.62, 0.7), this.mats.woodWarm);
        c1.position.y = 0.31;
        group.add(c1);
        const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.48, 0.52), this.mats.woodDark);
        c2.position.set(0.45, 0.24, 0.38);
        c2.rotation.y = 0.35;
        group.add(c2);
        break;
      }
    }

    this.enableShadow(group);
    return group;
  }

  public updateShaders(time: number): void {
    for (const m of this.bannerMaterials) {
      m.uniforms.uTime.value = time;
    }
    for (const m of this.cauldronMaterials) {
      m.uniforms.uTime.value = time;
    }
    for (const m of this.towerAuraMaterials) {
      m.uniforms.uTime.value = time;
    }
  }

  public dispose(): void {
    for (const m of Object.values(this.mats)) m.dispose();
    for (const g of Object.values(this.geos)) g.dispose();
    for (const m of this.bannerMaterials) m.dispose();
    for (const m of this.cauldronMaterials) m.dispose();
    for (const m of this.towerAuraMaterials) m.dispose();
  }
}
