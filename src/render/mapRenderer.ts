import * as THREE from 'three';
import { PALETTE } from '../data/palette';
import type { MapPathing } from '../sim/pathing';
import type { BridgeDef, MapDefinition } from '../types';
import type { MeshFactory } from './meshFactory';
import { createCelMaterial } from './shaders/celMaterial';
import { createMistMaterial, createRadialGlowMaterial, createWaterMaterial } from './shaders/vfxShaders';

export interface FlickerLightEntry {
  light: THREE.PointLight;
  baseIntensity: number;
  phase: number;
}

export interface ChimneySource {
  x: number;
  y: number;
  z: number;
}

export interface BuiltMapScene {
  root: THREE.Group;
  plotMeshes: Map<string, THREE.Group>;
  plotHitboxes: THREE.Mesh[];
  villageHitboxes: THREE.Mesh[];
  warcampHitbox: THREE.Mesh;
  warcampRefs: ReturnType<MeshFactory['createWarcamp']>;
  gateRefs: ReturnType<MeshFactory['createVillageGate']>;
  villageContainers: Map<string, THREE.Group>;
  waterMaterials: THREE.ShaderMaterial[];
  fogMaterials: THREE.ShaderMaterial[];
  flickerLights: FlickerLightEntry[];
  lanternGlows: THREE.Mesh[];
  chimneySources: ChimneySource[];
  fireflyPoints: THREE.Points;
  fireflyBasePos: Float32Array;
  emberPoints: THREE.Points;
  emberBasePos: Float32Array;
  dispose: () => void;
}

// Seeded PRNG so every map has consistent, balanced rich clutter
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildMapScene(
  map: MapDefinition,
  pathing: MapPathing,
  factory: MeshFactory
): BuiltMapScene {
  const root = new THREE.Group();
  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const waterMaterials: THREE.ShaderMaterial[] = [];
  const fogMaterials: THREE.ShaderMaterial[] = [];
  const flickerLights: FlickerLightEntry[] = [];
  const lanternGlows: THREE.Mesh[] = [];
  const chimneySources: ChimneySource[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    ownedGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    ownedMats.push(m);
    return m;
  };

  // Theme-tinted rich ground palette
  const themeGround =
    map.theme === 'ravine'
      ? 0x26324a
      : map.theme === 'crossroads'
      ? 0x2c2e46
      : map.theme === 'cathedral'
      ? 0x261e2e
      : PALETTE.ground;
  const themeOuter =
    map.theme === 'ravine'
      ? 0x151e30
      : map.theme === 'crossroads'
      ? 0x1a182b
      : map.theme === 'cathedral'
      ? 0x16101c
      : PALETTE.groundOuter;

  const width = map.bounds.maxX - map.bounds.minX + 12;
  const depth = map.bounds.maxZ - map.bounds.minZ + 12;
  const centerX = (map.bounds.minX + map.bounds.maxX) * 0.5;
  const centerZ = (map.bounds.minZ + map.bounds.maxZ) * 0.5;
  const minSlabX = centerX - width * 0.5;
  const maxSlabX = centerX + width * 0.5;

  const outerMat = trackMat(
    createCelMaterial({
      color: themeOuter,
      pattern: 1,
      patternScale: 0.24,
      patternStrength: 0.22,
      rimStrength: 0.05,
    })
  );
  const groundMat = trackMat(
    createCelMaterial({
      color: themeGround,
      pattern: 1,
      patternScale: 0.34,
      patternStrength: 0.36,
      rimStrength: 0.11,
    })
  );
  const rimMat = trackMat(
    createCelMaterial({
      color: PALETTE.groundRim,
      pattern: 1,
      patternScale: 0.6,
      patternStrength: 0.2,
      rimStrength: 0.08,
    })
  );
  const cliffMat = trackMat(
    createCelMaterial({
      color: 0x1d2336,
      pattern: 1,
      patternScale: 0.65,
      patternStrength: 0.32,
      rimStrength: 0.14,
    })
  );

  // 1. Stepped Terrain Slabs — split cleanly if a full-depth ravine river cuts across the map!
  const river = map.waterPlanes && map.waterPlanes.length > 0 ? map.waterPlanes[0] : null;
  if (river) {
    const westEdge = river.x - river.width * 0.5;
    const eastEdge = river.x + river.width * 0.5;
    const outerMinX = minSlabX - 24;
    const outerMaxX = maxSlabX + 24;

    // West & East main plateau slabs
    const wWidth = Math.max(2, westEdge - minSlabX);
    const eWidth = Math.max(2, maxSlabX - eastEdge);
    const slabW = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(wWidth, 2.8, depth)), groundMat);
    slabW.position.set(minSlabX + wWidth * 0.5, -1.4, centerZ);
    slabW.receiveShadow = true;
    root.add(slabW);

    const slabE = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(eWidth, 2.8, depth)), groundMat);
    slabE.position.set(eastEdge + eWidth * 0.5, -1.4, centerZ);
    slabE.receiveShadow = true;
    root.add(slabE);

    // Lower outer stepped cliff shelves (also split around the chasm!)
    const owWidth = Math.max(2, westEdge - outerMinX);
    const oeWidth = Math.max(2, outerMaxX - eastEdge);
    const outerW = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(owWidth, 2.4, depth + 42)), outerMat);
    outerW.position.set(outerMinX + owWidth * 0.5, -1.95, centerZ);
    outerW.receiveShadow = true;
    root.add(outerW);

    const outerE = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(oeWidth, 2.4, depth + 42)), outerMat);
    outerE.position.set(eastEdge + oeWidth * 0.5, -1.95, centerZ);
    outerE.receiveShadow = true;
    root.add(outerE);

    // Stepped stone ledges framing chasm rims on both sides (full ravine length!)
    const bankLen = depth + 42;
    [westEdge, eastEdge].forEach((bx, side) => {
      const sign = side === 0 ? -1 : 1;
      const topCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.95, 0.34, depth + 0.6)), factory.mats.stoneLight);
      topCap.position.set(bx + sign * 0.28, -0.02, centerZ);
      topCap.receiveShadow = true;
      root.add(topCap);

      const midShelf = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.85, 2.2, bankLen)), cliffMat);
      midShelf.position.set(bx - sign * 0.12, -1.3, centerZ);
      root.add(midShelf);

      // Jagged cliff buttresses plunging down into the glowing water!
      const rngBank = mulberry32(771 + side * 99);
      for (let z = centerZ - bankLen * 0.48; z <= centerZ + bankLen * 0.48; z += 4.2) {
        const bw = 0.75 + rngBank() * 0.85;
        const bh = 1.9 + rngBank() * 1.1;
        const bd = 1.8 + rngBank() * 1.6;
        const buttress = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(0.9, 0)), cliffMat);
        buttress.position.set(bx - sign * (0.05 + bw * 0.2), -0.95, z);
        buttress.scale.set(bw, bh, bd);
        buttress.rotation.y = rngBank() * Math.PI;
        root.add(buttress);
      }
    });

    // Render ALL continuous water planes way below the cliff edge (seamless domain-warped fBM!)
    const isBloodMoat = map.theme === 'cathedral';
    for (const wp of map.waterPlanes!) {
      const wMat = trackMat(
        isBloodMoat
          ? createWaterMaterial(
              PALETTE.bloodMoatDeep,
              PALETTE.bloodMoatMid,
              PALETTE.bloodMoatGlow,
              PALETTE.bloodMoatFoam
            )
          : createWaterMaterial(0x061329, 0x0e345c, 0x4aa8eb)
      );
      waterMaterials.push(wMat);
      const wGeo = trackGeo(new THREE.PlaneGeometry(wp.width + 1.2, wp.depth));
      wGeo.rotateX(-Math.PI / 2);
      const water = new THREE.Mesh(wGeo, wMat);
      water.position.set(wp.x, -0.92, wp.z);
      water.userData.skipOutline = true;
      root.add(water);

      if (isBloodMoat) {
        // Eerie crimson up-lights glowing out of the blood canal
        [-14, 0, 14].forEach((cz, idx) => {
          const glowLight = new THREE.PointLight(PALETTE.bloodMoatGlow, 22, 18, 1.5);
          glowLight.position.set(wp.x, 0.25, cz);
          root.add(glowLight);
          flickerLights.push({ light: glowLight, baseIntensity: 22, phase: idx * 2.1 });
        });
      }
    }
  } else {
    // Standard unified valley plateau with layered stepped cliff shelves around perimeter
    const outerSlab = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(width + 44, 2.2, depth + 44)),
      outerMat
    );
    outerSlab.position.set(centerX, -1.78, centerZ);
    outerSlab.receiveShadow = true;
    root.add(outerSlab);

    const rim = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(width + 2.4, 1.5, depth + 2.4)),
      rimMat
    );
    rim.position.set(centerX, -1.45, centerZ);
    root.add(rim);

    const slab = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(width, 2.2, depth)),
      groundMat
    );
    slab.position.set(centerX, -1.1, centerZ);
    slab.receiveShadow = true;
    root.add(slab);
  }

  // Layered rocky cliff outcrops framing the plateau rim (breaks up flat box edges!)
  const rngRim = mulberry32(map.id.length * 419 + 17);
  for (let i = 0; i < 42; i++) {
    const t = i / 42;
    const edge = i % 4;
    let x = centerX;
    let z = centerZ;
    if (edge === 0) {
      x = minSlabX + (t * 4 % 1) * width;
      z = centerZ - depth * 0.5 - 0.8;
    } else if (edge === 1) {
      x = minSlabX + (t * 4 % 1) * width;
      z = centerZ + depth * 0.5 + 0.8;
    } else if (edge === 2) {
      x = minSlabX - 0.8;
      z = centerZ - depth * 0.5 + (t * 4 % 1) * depth;
    } else {
      x = maxSlabX + 0.8;
      z = centerZ - depth * 0.5 + (t * 4 % 1) * depth;
    }
    if (river && Math.abs(x - river.x) < river.width * 0.5 + 1.4) continue;
    const rock = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(1.1 + rngRim() * 0.9, 0)), cliffMat);
    rock.position.set(x, -0.55 - rngRim() * 0.45, z);
    rock.scale.set(1.6 + rngRim() * 0.9, 0.85 + rngRim() * 0.55, 1.3 + rngRim() * 0.8);
    rock.rotation.y = rngRim() * Math.PI;
    root.add(rock);
  }

  // 2. Grand Carved Cobblestone Roads with Dark Stone Curb Borders
  const mainRoadMat = trackMat(
    createCelMaterial({
      color: map.theme === 'cathedral' ? 0x52465a : PALETTE.road,
      pattern: 3,
      patternScale: 0.92,
      patternStrength: 0.4,
      rimStrength: 0.11,
    })
  );
  const shortcutRoadMat = trackMat(
    createCelMaterial({
      color: PALETTE.shortcutRoad,
      pattern: 3,
      patternScale: 1.15,
      patternStrength: 0.44,
      rimStrength: 0.12,
    })
  );
  const borderMat = trackMat(
    createCelMaterial({
      color: PALETTE.roadBorder,
      rimStrength: 0.06,
    })
  );

  for (const lane of pathing.laneList) {
    const borderGeo = trackGeo(buildRibbonGeometry(lane.samples, lane.width + 0.58, 0.03));
    const borderMesh = new THREE.Mesh(borderGeo, borderMat);
    borderMesh.receiveShadow = true;
    borderMesh.userData.skipOutline = true;
    root.add(borderMesh);

    const roadGeo = trackGeo(buildRibbonGeometry(lane.samples, lane.width, 0.055));
    const roadMesh = new THREE.Mesh(roadGeo, lane.isShortcut ? shortcutRoadMat : mainRoadMat);
    roadMesh.receiveShadow = true;
    roadMesh.userData.skipOutline = true;
    root.add(roadMesh);
  }

  // 3. Grand Gothic Arched Stone Viaduct Bridges (Map 2)
  if (map.bridges) {
    for (const br of map.bridges) {
      root.add(buildViaductBridge(br, factory, trackGeo));
    }
  }

  // 4. Fixed Tower Plots + raycast hitboxes
  const plotMeshes = new Map<string, THREE.Group>();
  const plotHitboxes: THREE.Mesh[] = [];
  const hitboxGeo = trackGeo(new THREE.CylinderGeometry(1.36, 1.36, 2.5, 8));
  const hitboxMat = trackMat(new THREE.MeshBasicMaterial({ visible: false }));

  for (const plot of map.towerPlots) {
    const plinth = factory.createTowerPlinth();
    plinth.position.set(plot.x, 0, plot.z);
    root.add(plinth);
    plotMeshes.set(plot.id, plinth);

    const hit = new THREE.Mesh(hitboxGeo, hitboxMat);
    hit.position.set(plot.x, 1.15, plot.z);
    hit.userData.plotId = plot.id;
    hit.userData.skipOutline = true;
    root.add(hit);
    plotHitboxes.push(hit);
  }

  // 5. Fortified Citadel Gatehouse & 8 Multi-Story Gothic Cottages
  const gateRefs = factory.createVillageGate();
  gateRefs.group.position.set(map.villageGateAnchor.x, 0, map.villageGateAnchor.z);
  gateRefs.group.rotation.y = map.villageGateAnchor.rotationY;
  root.add(gateRefs.group);

  map.cottages.forEach((cotAnchor, idx) => {
    const cot = factory.createCottage(idx % 4);
    cot.position.set(cotAnchor.x, 0, cotAnchor.z);
    cot.rotation.y = cotAnchor.rotationY;
    root.add(cot);
    const ch = cot.userData.chimneyOffset as { x: number; y: number; z: number } | undefined;
    if (ch) {
      const cos = Math.cos(cotAnchor.rotationY);
      const sin = Math.sin(cotAnchor.rotationY);
      chimneySources.push({
        x: cotAnchor.x + ch.x * cos + ch.z * sin,
        y: ch.y,
        z: cotAnchor.z - ch.x * sin + ch.z * cos,
      });
    }
  });

  // 6. 5 Village Civic Building Plots
  const villageContainers = new Map<string, THREE.Group>();
  const villageHitboxes: THREE.Mesh[] = [];
  const vHitGeo = trackGeo(new THREE.CylinderGeometry(2.0, 2.0, 3.0, 8));
  for (const vp of map.villagePlots) {
    const container = new THREE.Group();
    container.position.set(vp.x, 0, vp.z);
    container.rotation.y = vp.rotationY ?? 0;
    container.add(factory.createVillageBuilding(vp.buildingType, 0));
    root.add(container);
    villageContainers.set(vp.id, container);

    const hit = new THREE.Mesh(vHitGeo, hitboxMat);
    hit.position.set(vp.x, 1.3, vp.z);
    hit.userData.villagePlotId = vp.id;
    hit.userData.skipOutline = true;
    root.add(hit);
    villageHitboxes.push(hit);
  }

  // 7. Grand Escalating Human Warcamp
  const warcampRefs = factory.createWarcamp();
  warcampRefs.group.position.set(map.warcampAnchor.x, 0, map.warcampAnchor.z);
  warcampRefs.group.rotation.y = map.warcampAnchor.rotationY;
  root.add(warcampRefs.group);

  const warcampHitGeo = trackGeo(new THREE.CylinderGeometry(5.5, 5.5, 4.4, 8));
  const warcampHitbox = new THREE.Mesh(warcampHitGeo, hitboxMat);
  warcampHitbox.position.set(map.warcampAnchor.x, 2.0, map.warcampAnchor.z);
  warcampHitbox.userData.isWarcamp = true;
  warcampHitbox.userData.skipOutline = true;
  root.add(warcampHitbox);

  // 8. Handcrafted Props + spaced warm local PointLights (max 10) + soft atmospheric glow halos
  const placedLightPos: THREE.Vector2[] = [];
  const haloGeo = trackGeo(new THREE.PlaneGeometry(2.6, 2.6));
  const amberHaloMat = trackMat(createRadialGlowMaterial(PALETTE.lanternAmber, 0.85));
  const torchHaloMat = trackMat(createRadialGlowMaterial(PALETTE.torchLight, 0.95));
  const bloodHaloMat = trackMat(createRadialGlowMaterial(PALETTE.crimsonBright, 0.9));

  map.props.forEach((propDef, propIdx) => {
    const prop = factory.createProp(propDef.type, propIdx);
    prop.position.set(propDef.x, 0, propDef.z);
    prop.rotation.y = propDef.rotationY ?? 0;
    if (propDef.scale) prop.scale.setScalar(propDef.scale);
    root.add(prop);

    // Lightweight billboarded radial halo for lanterns, braziers & blood obelisks
    if (propDef.type === 'lantern_post' || propDef.type === 'brazier' || propDef.type === 'blood_obelisk') {
      const s = propDef.scale ?? 1;
      const haloMat =
        propDef.type === 'brazier'
          ? torchHaloMat
          : propDef.type === 'blood_obelisk'
          ? bloodHaloMat
          : amberHaloMat;
      const halo = new THREE.Mesh(haloGeo, haloMat);
      const hy = propDef.type === 'brazier' ? 1.48 * s : propDef.type === 'blood_obelisk' ? 2.65 * s : 2.38 * s;
      halo.position.set(propDef.x, hy, propDef.z);
      halo.scale.setScalar(propDef.type === 'brazier' ? 1.15 * s : propDef.type === 'blood_obelisk' ? 1.05 * s : 0.92 * s);
      halo.userData.baseScale = halo.scale.x;
      halo.userData.phase = propIdx * 1.37;
      halo.userData.skipOutline = true;
      root.add(halo);
      lanternGlows.push(halo);
    }

    if (
      placedLightPos.length < 10 &&
      (propDef.type === 'brazier' || propDef.type === 'lantern_post' || propDef.type === 'fountain')
    ) {
      const tooClose = placedLightPos.some(
        (p) => Math.hypot(p.x - propDef.x, p.y - propDef.z) < 7.5
      );
      if (!tooClose) {
        const isFountain = propDef.type === 'fountain';
        const isBrazier = propDef.type === 'brazier';
        const baseIntensity = isFountain ? 15 : isBrazier ? 19 : 12;
        const pLight = new THREE.PointLight(
          isFountain ? PALETTE.crimson : isBrazier ? PALETTE.torchLight : PALETTE.lanternAmber,
          baseIntensity,
          isFountain ? 12 : 14,
          1.4
        );
        pLight.position.set(propDef.x, isBrazier ? 1.5 : isFountain ? 1.9 : 2.6, propDef.z);
        root.add(pLight);
        placedLightPos.push(new THREE.Vector2(propDef.x, propDef.z));
        flickerLights.push({ light: pLight, baseIntensity, phase: propIdx * 1.9 });
      }
    }
  });

  // 9. Dense Deterministic Open-Pocket Dressing & Outer Framing Forest
  const rng = mulberry32(map.id.length * 1337 + 42);
  const occupiedCheck = (x: number, z: number, pad: number): boolean => {
    if (pathing.isPointNearRoad(x, z, pad)) return true;
    if (Math.hypot(x - map.warcampAnchor.x, z - map.warcampAnchor.z) < 6.8) return true;
    if (Math.hypot(x - map.villageGateAnchor.x, z - map.villageGateAnchor.z) < 6.4) return true;
    for (const p of map.towerPlots) {
      if (Math.hypot(x - p.x, z - p.z) < 2.25) return true;
    }
    for (const vp of map.villagePlots) {
      if (Math.hypot(x - vp.x, z - vp.z) < 3.1) return true;
    }
    for (const c of map.cottages) {
      if (Math.hypot(x - c.x, z - c.z) < 3.5) return true;
    }
    for (const pr of map.props) {
      if (Math.hypot(x - pr.x, z - pr.z) < 1.9) return true;
    }
    if (map.waterPlanes) {
      for (const wp of map.waterPlanes) {
        if (Math.abs(x - wp.x) < wp.width * 0.5 + 1.4) {
          return true;
        }
      }
    }
    return false;
  };

  for (let i = 0; i < 82; i++) {
    const x = map.bounds.minX - 2 + rng() * (map.bounds.maxX - map.bounds.minX + 4);
    const z = map.bounds.minZ - 2 + rng() * (map.bounds.maxZ - map.bounds.minZ + 4);
    if (occupiedCheck(x, z, 1.35)) continue;
    const roll = rng();
    const pType =
      roll < 0.34
        ? 'bush'
        : roll < 0.56
        ? 'rock'
        : roll < 0.72
        ? 'tree'
        : roll < 0.82
        ? 'cypress_tree'
        : roll < 0.92
        ? 'rock_cluster'
        : 'grave';
    const prop = factory.createProp(pType, i);
    prop.position.set(x, 0, z);
    prop.rotation.y = rng() * Math.PI * 2;
    const s = pType === 'tree' || pType === 'cypress_tree' ? 0.9 + rng() * 0.6 : 0.74 + rng() * 0.55;
    prop.scale.setScalar(s);
    root.add(prop);
  }

  // Dense framing forest ring on stepped outer shelf (skips chasm river cleanly!)
  for (let i = 0; i < 110; i++) {
    const angle = (i / 110) * Math.PI * 2 + (rng() - 0.5) * 0.08;
    const rx = width * 0.5 + 2.8 + rng() * 14;
    const rz = depth * 0.5 + 2.8 + rng() * 13;
    const x = centerX + Math.cos(angle) * rx;
    const z = centerZ + Math.sin(angle) * rz;
    if (river && Math.abs(x - river.x) < river.width * 0.5 + 1.8) continue;
    const roll = rng();
    const pType =
      roll < 0.58 ? 'tree' : roll < 0.72 ? 'cypress_tree' : roll < 0.86 ? 'dead_tree' : 'rock_cluster';
    const p = factory.createProp(pType, i);
    p.position.set(x, -0.68, z);
    p.rotation.y = rng() * Math.PI * 2;
    p.scale.setScalar(1.15 + rng() * 1.0);
    root.add(p);
  }

  // 10. Drifting Low-Lying Valley Mist Planes (curls over ravine & outer forest borders)
  const mistSpots: { x: number; y: number; z: number; sx: number; sz: number; col: number; op: number }[] = [
    { x: minSlabX + 2, y: 0.45, z: centerZ - depth * 0.35, sx: 22, sz: 18, col: 0x566ea8, op: 0.18 },
    { x: maxSlabX - 2, y: 0.45, z: centerZ - depth * 0.38, sx: 20, sz: 16, col: 0x6273ad, op: 0.16 },
    { x: centerX - 6, y: 0.42, z: centerZ + depth * 0.42, sx: 26, sz: 16, col: 0x4c629c, op: 0.18 },
    { x: centerX + 10, y: 0.42, z: centerZ - depth * 0.44, sx: 24, sz: 14, col: 0x5c69a8, op: 0.15 },
  ];
  if (river) {
    const isBloodMoat = map.theme === 'cathedral';
    const mc1 = isBloodMoat ? 0xa83254 : 0x5d9ce0;
    const mc2 = isBloodMoat ? 0x7d1e3c : 0x4c8dd4;
    mistSpots.push(
      { x: river.x, y: -0.25, z: -18, sx: 14, sz: 24, col: mc1, op: isBloodMoat ? 0.24 : 0.28 },
      { x: river.x, y: -0.25, z: 0, sx: 13, sz: 20, col: mc2, op: isBloodMoat ? 0.22 : 0.24 },
      { x: river.x, y: -0.25, z: 18, sx: 14, sz: 24, col: mc1, op: isBloodMoat ? 0.24 : 0.28 }
    );
  }
  const mistGeo = trackGeo(new THREE.PlaneGeometry(1, 1));
  mistGeo.rotateX(-Math.PI / 2);
  for (const ms of mistSpots) {
    const mMat = trackMat(createMistMaterial(ms.col, ms.op));
    fogMaterials.push(mMat);
    const mMesh = new THREE.Mesh(mistGeo, mMat);
    mMesh.position.set(ms.x, ms.y, ms.z);
    mMesh.scale.set(ms.sx, 1, ms.sz);
    mMesh.userData.skipOutline = true;
    root.add(mMesh);
  }

  // 11. Floating Ambient Golden Fireflies Across the Valley
  const flyCount = 120;
  const flyPositions = new Float32Array(flyCount * 3);
  const fireflyBasePos = new Float32Array(flyCount * 3);
  for (let i = 0; i < flyCount; i++) {
    const x = map.bounds.minX + rng() * (map.bounds.maxX - map.bounds.minX);
    const y = 0.6 + rng() * 4.2;
    const z = map.bounds.minZ + rng() * (map.bounds.maxZ - map.bounds.minZ);
    flyPositions[i * 3] = x;
    flyPositions[i * 3 + 1] = y;
    flyPositions[i * 3 + 2] = z;
    fireflyBasePos[i * 3] = x;
    fireflyBasePos[i * 3 + 1] = y;
    fireflyBasePos[i * 3 + 2] = z;
  }
  const flyGeo = trackGeo(new THREE.BufferGeometry());
  flyGeo.setAttribute('position', new THREE.BufferAttribute(flyPositions, 3));
  const ambientParticleColor =
    map.theme === 'ravine'
      ? 0x7cc8ff
      : map.theme === 'crossroads'
      ? 0xd6b0ff
      : map.theme === 'cathedral'
      ? 0xff705c
      : PALETTE.fireflyGold;
  const flyMat = trackMat(
    new THREE.PointsMaterial({
      color: new THREE.Color(ambientParticleColor).multiplyScalar(2.35),
      size: 0.34,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  const fireflyPoints = new THREE.Points(flyGeo, flyMat);
  fireflyPoints.userData.skipOutline = true;
  root.add(fireflyPoints);

  // 12. Rising Orange Ash Embers Near the Warcamp Bonfire
  const emberCount = 65;
  const emberPositions = new Float32Array(emberCount * 3);
  const emberBasePos = new Float32Array(emberCount * 3);
  for (let i = 0; i < emberCount; i++) {
    const ang = rng() * Math.PI * 2;
    const rad = rng() * 5.8;
    const x = map.warcampAnchor.x + Math.cos(ang) * rad;
    const y = 0.4 + rng() * 5.5;
    const z = map.warcampAnchor.z + Math.sin(ang) * rad;
    emberPositions[i * 3] = x;
    emberPositions[i * 3 + 1] = y;
    emberPositions[i * 3 + 2] = z;
    emberBasePos[i * 3] = x;
    emberBasePos[i * 3 + 1] = y;
    emberBasePos[i * 3 + 2] = z;
  }
  const emberGeo = trackGeo(new THREE.BufferGeometry());
  emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPositions, 3));
  const emberMat = trackMat(
    new THREE.PointsMaterial({
      color: new THREE.Color(PALETTE.ashEmber).multiplyScalar(2.8),
      size: 0.28,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  const emberPoints = new THREE.Points(emberGeo, emberMat);
  emberPoints.userData.skipOutline = true;
  root.add(emberPoints);

  return {
    root,
    plotMeshes,
    plotHitboxes,
    villageHitboxes,
    warcampHitbox,
    warcampRefs,
    gateRefs,
    villageContainers,
    waterMaterials,
    fogMaterials,
    flickerLights,
    lanternGlows,
    chimneySources,
    fireflyPoints,
    fireflyBasePos,
    emberPoints,
    emberBasePos,
    dispose: () => {
      root.parent?.remove(root);
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
    },
  };
}

/**
 * Grand gothic arched stone viaduct bridge with carved arch underside, deep water piers,
 * crenellated stone parapets, and 4 corner bridge-lantern pillars.
 */
function buildViaductBridge(
  br: BridgeDef,
  factory: MeshFactory,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(br.x, 0, br.z);
  g.rotation.y = br.rotationY;

  const halfL = br.length * 0.5;
  const halfW = br.width * 0.5;

  // Curved stone arch fascia extruding across the chasm deck!
  const archShape = new THREE.Shape();
  archShape.moveTo(-halfL, 0.04);
  archShape.lineTo(halfL, 0.04);
  archShape.lineTo(halfL, -1.65);
  archShape.lineTo(halfL - 1.2, -1.65);
  // Real elliptical semicircular arch opening above water
  const archSteps = 16;
  for (let i = 0; i <= archSteps; i++) {
    const t = i / archSteps;
    const ang = t * Math.PI;
    const ax = Math.cos(ang) * (halfL - 1.2);
    const ay = -1.65 + Math.sin(ang) * 1.28;
    archShape.lineTo(ax, ay);
  }
  archShape.lineTo(-halfL, -1.65);
  archShape.closePath();

  const extrudeGeo = trackGeo(
    new THREE.ExtrudeGeometry(archShape, {
      depth: br.width,
      bevelEnabled: false,
      curveSegments: 12,
    })
  );
  extrudeGeo.translate(0, 0, -halfW);
  const archBody = new THREE.Mesh(extrudeGeo, factory.mats.stoneWall);
  archBody.castShadow = true;
  archBody.receiveShadow = true;
  g.add(archBody);

  // Smooth top stone deck slab
  const deck = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(br.length + 0.3, 0.14, br.width + 0.16)),
    factory.mats.stoneLight
  );
  deck.position.y = -0.02;
  deck.receiveShadow = true;
  g.add(deck);

  // Stone abutment piers plunging deep beneath the river surface
  [-halfL + 0.55, halfL - 0.55].forEach((px) => {
    const pier = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.5, 2.2, br.width + 0.65)),
      factory.mats.obsidianLight
    );
    pier.position.set(px, -0.95, 0);
    g.add(pier);
  });

  // Crenellated stone parapets with merlons on both bridge sides
  [-halfW, halfW].forEach((rz) => {
    const rail = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(br.length, 0.56, 0.36)),
      factory.mats.obsidianLight
    );
    rail.position.set(0, 0.3, rz);
    rail.castShadow = true;
    rail.receiveShadow = true;
    g.add(rail);

    const merlonCount = 5;
    for (let m = 0; m < merlonCount; m++) {
      const mx = -halfL + 1.5 + (m / (merlonCount - 1)) * (br.length - 3.0);
      const merlon = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.68, 0.38, 0.42)),
        factory.mats.stoneLight
      );
      merlon.position.set(mx, 0.72, rz);
      merlon.castShadow = true;
      g.add(merlon);
    }

    // Corner lantern pillars framing both viaduct entries
    [-halfL + 0.32, halfL - 0.32].forEach((px) => {
      const pillar = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.66, 1.65, 0.66)),
        factory.mats.stoneWall
      );
      pillar.position.set(px, 0.85, rz);
      pillar.castShadow = true;
      g.add(pillar);
      const cap = new THREE.Mesh(
        trackGeo(new THREE.ConeGeometry(0.54, 0.45, 4)),
        factory.mats.slateRoof
      );
      cap.position.set(px, 1.88, rz);
      cap.rotation.y = Math.PI / 4;
      g.add(cap);
      const lamp = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.28, 0.34, 0.28)),
        factory.mats.lanternGlow
      );
      lamp.position.set(px, 1.48, rz);
      lamp.userData.skipOutline = true;
      g.add(lamp);
    });
  });

  return g;
}

function buildRibbonGeometry(
  samples: { x: number; z: number; tx: number; tz: number }[],
  width: number,
  y: number
): THREE.BufferGeometry {
  const half = width * 0.5;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const px = -s.tz;
    const pz = s.tx;
    positions.push(s.x + px * half, y, s.z + pz * half);
    positions.push(s.x - px * half, y, s.z - pz * half);
    const v = i / Math.max(1, samples.length - 1);
    uvs.push(0, v);
    uvs.push(1, v);

    if (i < samples.length - 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
