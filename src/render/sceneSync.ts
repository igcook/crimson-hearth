import * as THREE from 'three';
import { PALETTE } from '../data/palette';
import { ENEMIES, ENEMY_VARIANTS, waveCountForMap } from '../data/balance';
import type {
  BuildingType,
  EnemyState,
  EnemyType,
  GameState,
  MapDefinition,
  TowerBranch,
  TowerState,
  TowerType,
} from '../types';
import { addLightingRig, type Engine, type LightingRig } from './engine';
import {
  MeshKit,
  buildCivicBuilding,
  buildCivicFoundation,
  buildEnemy,
  buildTower,
  type CivicView,
  type EnemyView,
  type TowerView,
} from './meshFactory';
import { buildStaticMap, type StaticMapView } from './mapRenderer';
import { VFXManager, type AmbientEmitter, type AmbientKind } from './vfxManager';
import { getMapLanes, sampleLane, type LaneSample } from '../sim/pathing';

/* ------------------------------------------------------------------ */
/* Internal view records                                               */
/* ------------------------------------------------------------------ */

interface TowerRecord {
  key: string;
  view: TowerView;
  lastShots: number;
}

interface CivicRecord {
  key: string;
  group: THREE.Group;
  view: CivicView | null;
  pop: number;
}

interface StagedFigure {
  view: EnemyView;
  phase: number;
}

interface DemoActor {
  view: EnemyView;
  laneIndex: number;
  dist: number;
  speed: number;
  phase: number;
  type: EnemyType;
}

/** Lightweight stand-in for a TowerState, fed to `vfx.syncBeams` on the title diorama. */
interface DemoBeamTower {
  id: string;
  type: TowerType;
  level: 1 | 2 | 3;
  branch: TowerBranch | null;
  x: number;
  z: number;
  beamActive: boolean;
  beamHeat: number;
  beamTargetIds: number[];
  aimX: number;
  aimZ: number;
  aimActive: boolean;
}

interface DemoEnemy {
  id: number;
  x: number;
  z: number;
  dead: boolean;
}

interface DemoTowerRecord {
  view: TowerView;
  x: number;
  z: number;
  type: TowerType;
  beam: DemoBeamTower | null;
}

const CIVIC_SHOWCASE_LEVELS: (1 | 2)[] = [2, 1, 2];

/** Prop / warcamp emitter kind strings → VFXManager AmbientKinds. Unknown kinds are skipped. */
const AMBIENT_KIND_MAP: Record<string, AmbientKind> = {
  lantern: 'lantern',
  crystal: 'crystal',
  holy: 'holy',
  embers: 'embers',
  brazier: 'brazier',
  torch: 'torch',
  campfire: 'campfire',
  forge: 'forge',
  chimney: 'chimney',
  mistVent: 'mistVent',
  fire: 'campfire',
};

function toAmbientKind(raw: string): AmbientKind | null {
  return Object.prototype.hasOwnProperty.call(AMBIENT_KIND_MAP, raw) ? AMBIENT_KIND_MAP[raw] : null;
}

/** Showcase diorama garrison: one of each tower family, spread across the map's plots by fraction. */
const SHOWCASE_TOWERS: { type: TowerType; level: 1 | 2 | 3; branch: TowerBranch | null; frac: number; required: boolean }[] = [
  { type: 'spire', level: 3, branch: 'A', frac: 0.08, required: true },
  { type: 'cauldron', level: 3, branch: 'A', frac: 0.2, required: true },
  { type: 'obelisk', level: 3, branch: 'B', frac: 0.33, required: true },
  { type: 'beam', level: 3, branch: 'A', frac: 0.46, required: true }, // Eclipse Ray (piercing solar lance)
  { type: 'tesla', level: 3, branch: 'A', frac: 0.59, required: true }, // Tempest Coil
  { type: 'ballista', level: 3, branch: 'B', frac: 0.72, required: true }, // Repeater Ballista
  { type: 'furnace', level: 3, branch: 'A', frac: 0.85, required: true }, // Infernal Furnace
  { type: 'beam', level: 3, branch: 'B', frac: 0.97, required: false }, // Prism of Ruin (only when an extra plot exists)
];

const SHOWCASE_PARADE: { type: EnemyType; frac: number }[] = [
  { type: 'witch_hunter', frac: 0.12 },
  { type: 'torchbearer', frac: 0.18 },
  { type: 'knight', frac: 0.25 },
  { type: 'militia', frac: 0.31 },
  { type: 'crossbowman', frac: 0.38 },
  { type: 'cleric', frac: 0.45 },
  { type: 'paladin', frac: 0.52 },
  { type: 'torchbearer', frac: 0.59 },
  { type: 'militia', frac: 0.65 },
  { type: 'zealot', frac: 0.72 },
  { type: 'inquisitor', frac: 0.82 },
];

const PARADE_SPEEDS: Record<EnemyType, number> = {
  militia: 1.35,
  torchbearer: 1.95,
  knight: 0.9,
  witch_hunter: 1.15,
  crossbowman: 1.25,
  cleric: 1.05,
  paladin: 0.85,
  battering_ram: 0.55,
  zealot: 1.65,
  inquisitor: 0.7,
  crusader: 0.78,
  seraph: 0.62,
};

/**
 * Owns one live Three.js world (scene, lights, mesh kit, VFX pools and all
 * per-entity views). Simulation state is passed in every frame; nothing in
 * the sim knows about Three.js. Disposing a WorldView releases every GPU
 * geometry/material and DOM popup it created.
 */
export class WorldView {
  readonly scene: THREE.Scene;
  readonly map: MapDefinition;
  readonly kit: MeshKit;
  readonly vfx: VFXManager;
  readonly staticMap: StaticMapView;

  private lights: LightingRig;
  private time = 0;
  private displayedStage = 0;

  private towerRecords = new Map<string, TowerRecord>();
  private civicRecords = new Map<string, CivicRecord>();
  private enemyViews = new Map<number, EnemyView>();

  private stagedRoot = new THREE.Group();
  private stagedSignature = '';
  private stagedFigures: StagedFigure[] = [];
  private prevPhase: GameState['phase'] | '' = '';

  /** Static world-space prop emitter specs resolved once at construction (camp-area ones are stage-filtered per frame). */
  private propEmitters: AmbientEmitter[] = [];
  private campEmitters: { kind: AmbientKind; tier: number; pos: THREE.Vector3; key: string }[] = [];
  private cottageEmitterSpecs: { pos: THREE.Vector3; key: string }[] = [];

  /** Smoothed Blood Moon overlay alpha. */
  private moonAlpha = 0;
  /** Smoothed Umbral Veil overlay alpha (indigo/silver crescent vignette). */
  private veilAlpha = 0;

  /** Showcase-only state (title screen diorama). */
  private showcase = false;
  private demoActors: DemoActor[] = [];
  private demoTowerRecords: DemoTowerRecord[] = [];
  private demoCivics: CivicRecord[] = [];
  private demoBeamTowers: DemoBeamTower[] = [];
  private demoBeamEnemies: DemoEnemy[] = [];
  private demoEclipseBeam: DemoBeamTower | null = null;
  private demoPrismBeam: DemoBeamTower | null = null;
  private demoTesla: { x: number; z: number; topY: number } | null = null;
  private showcaseCastle: { interval: number; acc: number } | null = null;
  private showcaseTesla: { interval: number; acc: number; pulse: number } | null = null;
  private showcaseZapPoints: { x: number; y: number; z: number }[] = [
    { x: 0, y: 0, z: 0 },
    { x: 0, y: 0, z: 0 },
    { x: 0, y: 0, z: 0 },
    { x: 0, y: 0, z: 0 },
  ];

  /** Base authoring scale of each enemy's shield bubble (for pulsing without drift). */
  private shieldBase = new WeakMap<THREE.Mesh, number>();

  private tmpVec = new THREE.Vector3();
  private sampleA: LaneSample = { x: 0, z: 0, dirX: 0, dirZ: 1 };
  private sampleB: LaneSample = { x: 0, z: 0, dirX: 0, dirZ: 1 };

  constructor(engine: Engine, map: MapDefinition, overlayEl: HTMLElement, opts: { showcase?: boolean } = {}) {
    this.map = map;
    this.showcase = opts.showcase === true;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(PALETTE.void);
    this.scene.name = `world_${map.id}${this.showcase ? '_showcase' : ''}`;

    this.lights = addLightingRig(this.scene, map.bounds);
    this.kit = new MeshKit();
    this.staticMap = buildStaticMap(this.kit, map, this.scene);
    this.vfx = new VFXManager(engine, this.scene, overlayEl);

    // World-space warcamp emitter positions (camp is static).
    this.staticMap.warcamp.group.updateMatrixWorld(true);
    this.staticMap.warcamp.emitters.forEach((em, i) => {
      const kind = toAmbientKind(String(em.kind));
      if (!kind) return;
      const world = em.local.clone().applyMatrix4(this.staticMap.warcamp.group.matrixWorld);
      this.campEmitters.push({ kind, tier: em.tier, pos: world, key: `camp_${String(em.kind)}_${i}` });
    });
    this.staticMap.cottageSmokes.forEach((pos, i) => {
      this.cottageEmitterSpecs.push({ pos: pos.clone(), key: `chimney_${i}` });
    });
    // Static prop emitters (braziers, lanterns, crystals, shrines, ...) are resolved once.
    const propEmitters = this.staticMap.propEmitters ?? [];
    for (let i = 0; i < propEmitters.length; i++) {
      const em = propEmitters[i];
      const kind = toAmbientKind(String(em.kind));
      if (!kind) continue;
      this.propEmitters.push({ key: `prop_${kind}_${i}`, kind, x: em.pos.x, y: em.pos.y, z: em.pos.z });
    }

    // Ambient weather field follows the map's biome (works on the title diorama too).
    this.vfx.setWeather(map.weather ?? 'fireflies');
    this.vfx.setBloodMoon(0);
    this.vfx.setVeil(0);

    // Staging root sits just outside the warcamp gate, aligned to its exit.
    this.stagedRoot.position.set(map.stagingAnchor.x, 0, map.stagingAnchor.z);
    this.stagedRoot.rotation.y = map.stagingAnchor.rotationY;
    this.scene.add(this.stagedRoot);

    if (this.showcase) this.initShowcase();
  }

  /**
   * Push prop + cottage emitters (reused every frame; pure references, no allocation).
   * Camp-area prop emitters follow the warcamp's visible tier: forge fires from stage 2,
   * braziers / holy fires from stage 3; lanterns, crystals, embers & mist vents always burn.
   * The showcase diorama passes stage 3 so the full camp is lit.
   */
  private pushStaticEmitters(emitters: AmbientEmitter[], stage: number): void {
    const campX = this.map.warcampAnchor.x;
    const campZ = this.map.warcampAnchor.z;
    const campR2 = 8.5 * 8.5;
    for (let i = 0; i < this.propEmitters.length; i++) {
      const em = this.propEmitters[i];
      const dx = em.x - campX;
      const dz = em.z - campZ;
      if (dx * dx + dz * dz <= campR2) {
        if (em.kind === 'forge' && stage < 2) continue;
        if ((em.kind === 'brazier' || em.kind === 'holy') && stage < 3) continue;
      }
      emitters.push(em);
    }
    for (const c of this.cottageEmitterSpecs) {
      emitters.push({ key: c.key, kind: 'chimney', x: c.pos.x, y: c.pos.y, z: c.pos.z });
    }
  }

  /** Ambient spark kind for optional `glowTip` sockets (censer, staff, blade). */
  private glowTipKind(type: EnemyType): AmbientKind | null {
    if (type === 'zealot') return 'embers';
    if (type === 'cleric' || type === 'inquisitor' || type === 'seraph') return 'holy';
    return null;
  }

  /** Toggle + animate an enemy's absorb-shield bubble. */
  private syncShield(view: EnemyView, active: boolean, frac: number, phase: number, time: number): void {
    const sm = view.shieldMesh;
    if (!sm) return;
    sm.visible = active;
    if (!active) return;
    let base = this.shieldBase.get(sm);
    if (base === undefined) {
      base = sm.scale.x || 1;
      this.shieldBase.set(sm, base);
    }
    const f = Math.max(0, Math.min(1, frac));
    const pulse = 1 + 0.05 * Math.sin(time * 5.2 + phase) + 0.02 * Math.sin(time * 9.1 + phase * 2);
    sm.scale.setScalar(base * pulse * (0.9 + 0.1 * f));
    sm.rotation.y = time * 0.8 + phase;
    const mat = sm.material as unknown as THREE.ShaderMaterial | null;
    if (mat && mat.uniforms) {
      if (mat.uniforms.uTime) mat.uniforms.uTime.value = time;
      if (mat.uniforms.uOpacity) mat.uniforms.uOpacity.value = 0.5 + 0.32 * f + 0.08 * Math.sin(time * 4.4 + phase);
    }
  }

  /* ================================================================ */
  /* Showcase diorama (title screen backdrop)                         */
  /* ================================================================ */

  private initShowcase(): void {
    const plots = this.map.towerPlots;
    const n = plots.length;
    const used = new Set<number>();
    const pick = (frac: number, required: boolean): number => {
      if (n === 0) return -1;
      let idx = Math.max(0, Math.min(n - 1, Math.floor(n * frac)));
      let tries = 0;
      while (used.has(idx) && tries < n) {
        idx = (idx + 1) % n;
        tries++;
      }
      if (used.has(idx)) {
        // Fewer plots than showcase towers: overlap the requested slot instead of bailing out.
        return required ? Math.max(0, Math.min(n - 1, Math.floor(n * frac))) : -1;
      }
      used.add(idx);
      return idx;
    };

    for (const sp of SHOWCASE_TOWERS) {
      const plotIdx = pick(sp.frac, sp.required);
      if (plotIdx < 0) continue;
      const plot = plots[plotIdx];
      const view = buildTower(this.kit, sp.type, sp.level, sp.branch);
      view.group.position.set(plot.x, 0, plot.z);
      this.scene.add(view.group);
      let beam: DemoBeamTower | null = null;
      if (sp.type === 'beam') {
        beam = {
          id: `demo_beam_${sp.branch ?? 'x'}_${plot.id}`,
          type: 'beam',
          level: sp.level,
          branch: sp.branch,
          x: plot.x,
          z: plot.z,
          beamActive: false,
          beamHeat: 0,
          beamTargetIds: [],
          aimX: plot.x,
          aimZ: plot.z + 1,
          aimActive: false,
        };
        this.demoBeamTowers.push(beam);
        if (sp.branch === 'A' && !this.demoEclipseBeam) this.demoEclipseBeam = beam;
        else if (sp.branch === 'B' && !this.demoPrismBeam) this.demoPrismBeam = beam;
      }
      if (sp.type === 'tesla' && !this.demoTesla) {
        // `muzzleY` is optional on TowerView; read defensively while meshFactory evolves.
        const mv = view as TowerView & { muzzleY?: number };
        const top = typeof mv.muzzleY === 'number' ? mv.muzzleY : view.topY;
        this.demoTesla = { x: plot.x, z: plot.z, topY: top + 0.12 };
      }
      this.demoTowerRecords.push({ view, x: plot.x, z: plot.z, type: sp.type, beam });
      const pad = this.staticMap.plotPads.get(plot.id);
      if (pad) pad.visible = false;
    }

    // Fully built cozy village behind the gate
    this.map.villagePlots.forEach((vp, i) => {
      const level = CIVIC_SHOWCASE_LEVELS[i % CIVIC_SHOWCASE_LEVELS.length];
      const cv = buildCivicBuilding(this.kit, vp.buildingType, level);
      cv.group.position.set(vp.x, 0, vp.z);
      cv.group.rotation.y = vp.rotationY;
      this.scene.add(cv.group);
      this.demoCivics.push({ key: `${vp.buildingType}_${level}`, group: cv.group, view: cv, pop: 0 });
    });

    // Warcamp dressed to its middle stage in the backdrop
    this.staticMap.warcamp.tiers[1].visible = true;
    this.staticMap.warcamp.tiers[2].visible = true;
    this.displayedStage = 2;
    this.showcaseCastle = { interval: 2.4, acc: 0 };
    this.showcaseTesla = { interval: 3.3, acc: 1.2, pulse: 0 };

    // Marching figurine parade along the lanes (new roster included; guarded for empty lane sets).
    const lanes = getMapLanes(this.map);
    if (lanes.length > 0) {
      SHOWCASE_PARADE.forEach((spec, i) => {
        const laneIndex = (i + 1) % lanes.length;
        const lane = lanes[laneIndex];
        const view = buildEnemy(this.kit, spec.type);
        view.group.scale.setScalar(ENEMIES[spec.type]?.size ?? 1);
        this.scene.add(view.group);
        this.demoActors.push({
          view,
          laneIndex,
          dist: spec.frac * lane.length,
          speed: PARADE_SPEEDS[spec.type] ?? 1.2,
          phase: i * 1.37,
          type: spec.type,
        });
      });
    }

    // Fake enemy records for the showcase beams/swoop targets (ids in a private demo range).
    for (let i = 0; i < 3; i++) this.demoBeamEnemies.push({ id: 90001 + i, x: 0, z: 0, dead: true });
  }

  /** Advance the title-screen diorama with real frame delta. */
  syncShowcase(dt: number): void {
    this.syncShowcaseScene(dt);
  }

  private syncShowcaseScene(dt: number): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    this.time += safeDt;
    this.kit.updateTime(this.time);
    this.staticMap.updateStatic(this.time, safeDt, 1);

    const lanes = getMapLanes(this.map);
    const emitters: AmbientEmitter[] = [];
    // Showcase diorama: treat the warcamp as fully raised (stage 3) so every camp prop emitter burns.
    this.pushStaticEmitters(emitters, 3);
    for (const em of this.campEmitters) {
      if (em.tier <= this.displayedStage) emitters.push({ key: em.key, kind: em.kind, x: em.pos.x, y: em.pos.y, z: em.pos.z });
    }

    // Demo actors march & loop along the lane
    for (let i = 0; i < this.demoActors.length; i++) {
      if (lanes.length === 0) break;
      const a = this.demoActors[i];
      const lane = lanes[a.laneIndex % lanes.length] ?? lanes[0];
      if (!lane) continue;
      a.dist += a.speed * safeDt;
      if (a.dist > lane.length - 0.5) a.dist = 0.4;
      const s = sampleLane(lane, a.dist, this.sampleA);
      a.view.group.position.set(s.x, 0, s.z);
      a.view.group.rotation.y = Math.atan2(s.dirX, s.dirZ);
      a.view.tick(this.time + a.phase, safeDt);
      if (a.view.auraMesh) a.view.auraMesh.visible = true;
      this.syncShield(a.view, a.type === 'paladin', 1, a.phase, this.time);
      if (a.view.flameTip && a.type === 'torchbearer') {
        a.view.group.updateMatrixWorld(true);
        a.view.flameTip.getWorldPosition(this.tmpVec);
        emitters.push({ key: `demo_torch_${a.phase}`, kind: 'torch', x: this.tmpVec.x, y: this.tmpVec.y, z: this.tmpVec.z });
      } else if (a.view.glowTip) {
        const kind = this.glowTipKind(a.type);
        if (kind) {
          a.view.group.updateMatrixWorld(true);
          a.view.glowTip.getWorldPosition(this.tmpVec);
          emitters.push({ key: `demo_tip_${a.phase}`, kind, x: this.tmpVec.x, y: this.tmpVec.y, z: this.tmpVec.z });
        }
      }
    }

    // Showcase beams: Eclipse Ray sweeps a solar lance through the parade, then Prism of Ruin splits onto three actors.
    const cyc = this.time % 9.304; // slightly off 9s so phase lines never sync up with other timers
    const cycleIdx = Math.floor(this.time / 9.304);
    const actorCount = this.demoActors.length;
    for (let i = 0; i < this.demoBeamEnemies.length; i++) this.demoBeamEnemies[i].dead = true;

    const eclipse = this.demoEclipseBeam;
    if (eclipse) {
      const active = actorCount > 0 && cyc >= 0.25 && cyc < 3.1;
      eclipse.beamActive = active;
      eclipse.aimActive = active;
      eclipse.beamTargetIds.length = 0;
      if (active) {
        const a = this.demoActors[(((cycleIdx * 3 + 2) % actorCount) + actorCount) % actorCount];
        const p = a.view.group.position;
        eclipse.aimX = p.x;
        eclipse.aimZ = p.z;
        eclipse.beamTargetIds.push(90001);
        // `beamHeat` runs up to the branch rampMax (Eclipse 1.5) — emulate the full ramp in the diorama.
        eclipse.beamHeat = Math.min(1.5, ((cyc - 0.25) / 1.6) * 1.5);
        const e0 = this.demoBeamEnemies[0];
        e0.id = 90001;
        e0.x = p.x;
        e0.z = p.z;
        e0.dead = false;
      } else {
        eclipse.beamHeat = 0;
      }
    }

    const prism = this.demoPrismBeam;
    if (prism) {
      const active = actorCount > 0 && cyc >= 3.5 && cyc < 6.3;
      prism.beamActive = active;
      prism.aimActive = active;
      prism.beamTargetIds.length = 0;
      if (active) {
        const baseIdx = cycleIdx * 2 + 1;
        const count = Math.min(3, this.demoBeamEnemies.length, actorCount);
        for (let k = 0; k < count; k++) {
          const a = this.demoActors[(((baseIdx + k * 4) % actorCount) + actorCount) % actorCount];
          const p = a.view.group.position;
          const e = this.demoBeamEnemies[k];
          e.id = 90001 + k;
          e.x = p.x;
          e.z = p.z;
          e.dead = false;
          prism.beamTargetIds.push(90001 + k);
        }
        if (count > 0) {
          prism.aimX = this.demoBeamEnemies[0].x;
          prism.aimZ = this.demoBeamEnemies[0].z;
        }
        prism.beamHeat = Math.min(0.8, ((cyc - 3.5) / 1.5) * 0.8);
      } else {
        prism.beamHeat = 0;
      }
    }
    // `syncBeams` only reads id/type/level/branch/x/z/beam* fields, so the lightweight demo records are safe.
    this.vfx.syncBeams(this.demoBeamTowers as unknown as TowerState[], this.demoBeamEnemies as unknown as EnemyState[], this.time);

    // Demo towers idle / fire animation
    const teslaPulse = this.showcaseTesla ? this.showcaseTesla.pulse : 0;
    for (const rec of this.demoTowerRecords) {
      const b = rec.beam;
      const firing = b ? b.beamActive : rec.type === 'tesla' && teslaPulse > 0;
      const aimYaw = b && b.aimActive ? Math.atan2(b.aimX - b.x, b.aimZ - b.z) : undefined;
      rec.view.tick(this.time, safeDt, {
        auraSlowed: false,
        beaconBoosted: rec.type === 'spire' || rec.type === 'cauldron',
        beaconProtected: rec.type !== 'obelisk',
        disabled: false,
        beamHeat: b ? b.beamHeat : undefined,
        firing,
        aimYaw,
      });
    }
    for (const cv of this.demoCivics) cv.view?.tick(this.time, safeDt);

    // Occasional harmless Crimson Swoop ribbon for eye candy in the diorama.
    if (this.showcaseCastle) {
      this.showcaseCastle.acc += safeDt;
      if (this.showcaseCastle.acc >= this.showcaseCastle.interval) {
        this.showcaseCastle.acc = 0;
        const target = this.demoActors[Math.floor(Math.random() * this.demoActors.length)];
        if (target && lanes.length > 0) {
          const lane = lanes[target.laneIndex % lanes.length] ?? lanes[0];
          if (lane) {
            const lead = sampleLane(lane, Math.min(Math.max(0.2, lane.length - 1), target.dist + 1.6), this.sampleB);
            const angle = Math.atan2(lead.dirX, lead.dirZ);
            this.vfx.spellSwoopCast(lead.x, lead.z, angle);
          }
        }
      }
    }

    // Occasional Tempest chain lightning from the showcase coil hopping between parade actors.
    if (this.showcaseTesla) {
      this.showcaseTesla.pulse = Math.max(0, this.showcaseTesla.pulse - safeDt);
      this.showcaseTesla.acc += safeDt;
      if (this.showcaseTesla.acc >= this.showcaseTesla.interval) {
        this.showcaseTesla.acc = 0;
        this.showcaseTesla.pulse = 0.34;
        const tesla = this.demoTesla;
        if (tesla && this.demoActors.length >= 3) {
          const pts = this.showcaseZapPoints;
          pts[0].x = tesla.x;
          pts[0].y = tesla.topY;
          pts[0].z = tesla.z;
          const base = Math.floor(Math.random() * this.demoActors.length);
          for (let k = 1; k < pts.length; k++) {
            const a = this.demoActors[(base + k * 2) % this.demoActors.length];
            const p = a.view.group.position;
            pts[k].x = p.x;
            pts[k].y = 0.72;
            pts[k].z = p.z;
          }
          this.vfx.teslaZap(pts, true);
        }
      }
    }

    this.vfx.tickAmbient(safeDt, emitters);
    this.vfx.update(safeDt);
  }

  /* ================================================================ */
  /* Live match sync                                                   */
  /* ================================================================ */

  sync(state: GameState, dt: number): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    this.time += safeDt;
    this.kit.updateTime(this.time);
    this.staticMap.updateStatic(this.time, safeDt, state.gateHp / state.gateMaxHp);

    /* --- Warcamp tiers --- */
    const stage = state.warcampStage;
    if (stage !== this.displayedStage) {
      const hadStage = this.displayedStage > 0;
      this.displayedStage = stage;
      this.staticMap.warcamp.tiers[1].visible = stage >= 2;
      this.staticMap.warcamp.tiers[2].visible = stage >= 3;
      if (hadStage && stage >= 2) {
        const camp = this.map.warcampAnchor;
        this.vfx.dustBurst(camp.x, camp.z, 2.8, true);
        this.vfx.spawnPopup(stage === 2 ? 'SIEGE OUTPOST RAISED' : 'CRUSADE FORTRESS RISES', camp.x, camp.z, 'info');
      }
    }

    /* --- Tower plot pads hidden where towers stand --- */
    const occupied = new Set(state.towers.map((t) => t.plotId));
    for (const [plotId, pad] of this.staticMap.plotPads) {
      pad.visible = !occupied.has(plotId);
    }

    /* --- Towers --- */
    const seenTowers = new Set<string>();
    for (const t of state.towers) {
      seenTowers.add(t.id);
      const key = `${t.type}_${t.level}_${t.branch ?? '-'}`;
      let rec = this.towerRecords.get(t.id);
      if (!rec || rec.key !== key) {
        if (rec) this.scene.remove(rec.view.group);
        const view = buildTower(this.kit, t.type, t.level, t.branch);
        view.group.position.set(t.x, 0, t.z);
        this.scene.add(view.group);
        rec = { key, view, lastShots: t.shotsFired };
        this.towerRecords.set(t.id, rec);
      }
      if (t.shotsFired !== rec.lastShots) {
        rec.lastShots = t.shotsFired;
        rec.view.recoil = 1;
      }
      const isBeacon = t.type === 'obelisk' && t.level === 3 && t.branch === 'B';
      const disabled = state.clock < (t.disabledUntil ?? 0);
      const aimX = t.aimX ?? t.x;
      const aimZ = t.aimZ ?? t.z;
      rec.view.tick(this.time, safeDt, {
        auraSlowed: t.auraSlowed,
        beaconBoosted: t.beaconBoosted && !isBeacon,
        beaconProtected: t.beaconProtected,
        disabled,
        beamHeat: t.beamHeat ?? 0,
        firing: t.aimActive || t.beamActive,
        aimYaw: t.aimActive ? Math.atan2(aimX - t.x, aimZ - t.z) : undefined,
      });
    }
    for (const [id, rec] of this.towerRecords) {
      if (seenTowers.has(id)) continue;
      this.scene.remove(rec.view.group);
      this.towerRecords.delete(id);
    }

    /* --- Village civic plots --- */
    const seenCivic = new Set<string>();
    for (const b of state.buildings) {
      seenCivic.add(b.plotId);
      const vp = this.map.villagePlots.find((v) => v.id === b.plotId);
      if (!vp) continue;
      const key = `${b.type}_${b.level}`;
      let rec = this.civicRecords.get(b.plotId);
      if (!rec || rec.key !== key) {
        const isUpgrade = !!rec;
        if (rec) this.scene.remove(rec.group);
        let group: THREE.Group;
        let view: CivicView | null = null;
        if (b.level === 0) {
          group = buildCivicFoundation(this.kit, b.type as BuildingType);
        } else {
          view = buildCivicBuilding(this.kit, b.type as BuildingType, b.level);
          group = view.group;
        }
        group.position.set(vp.x, 0, vp.z);
        group.rotation.y = vp.rotationY;
        this.scene.add(group);
        rec = { key, group, view, pop: isUpgrade ? 0.42 : 0 };
        this.civicRecords.set(b.plotId, rec);
      }
      if (rec.view) rec.view.tick(this.time, safeDt);
      if (rec.pop > 0) {
        rec.pop = Math.max(0, rec.pop - safeDt);
        const f = 1 - rec.pop / 0.42;
        const s = 1 + Math.sin(f * Math.PI) * 0.14;
        rec.group.scale.setScalar(s);
      } else {
        rec.group.scale.setScalar(1);
      }
    }
    for (const [id, rec] of this.civicRecords) {
      if (seenCivic.has(id)) continue;
      this.scene.remove(rec.group);
      this.civicRecords.delete(id);
    }

    /* --- Enemies --- */
    const emitters: AmbientEmitter[] = [];
    this.pushStaticEmitters(emitters, stage);
    for (const em of this.campEmitters) {
      if (em.tier <= stage) emitters.push({ key: em.key, kind: em.kind, x: em.pos.x, y: em.pos.y, z: em.pos.z });
    }

    const seenEnemies = new Set<number>();
    const now = this.time;
    for (const e of state.enemies) {
      if (e.dead) continue;
      seenEnemies.add(e.id);
      let view = this.enemyViews.get(e.id);
      if (!view) {
        view = buildEnemy(this.kit, e.type);
        // Enemy base size (siege ram, Grand Inquisitor) × Veteran / Elite variant scale.
        view.group.scale.setScalar((ENEMIES[e.type]?.size ?? 1) * (ENEMY_VARIANTS[e.variant]?.scale ?? 1));
        this.enemyViews.set(e.id, view);
        this.scene.add(view.group);
      }
      view.group.position.set(e.x, 0, e.z);
      view.group.rotation.y = Math.atan2(e.dirX, e.dirZ);
      view.tick(now + e.id * 0.37, safeDt);
      const flash = Math.max(0, Math.min(1, e.hitFlash / 0.08));
      for (const u of view.flashUniforms) u.uHitFlash.value = flash;
      if (view.auraMesh) view.auraMesh.visible = e.auraActive;
      this.syncShield(view, e.shield > 0, e.shieldMax > 0 ? e.shield / e.shieldMax : 1, e.id * 0.37, now);
      if (view.flameTip && e.type === 'torchbearer') {
        view.group.updateMatrixWorld(true);
        view.flameTip.getWorldPosition(this.tmpVec);
        emitters.push({ key: `torch_${e.id}`, kind: 'torch', x: this.tmpVec.x, y: this.tmpVec.y, z: this.tmpVec.z });
      } else if (view.glowTip) {
        const kind = this.glowTipKind(e.type);
        if (kind) {
          view.group.updateMatrixWorld(true);
          view.glowTip.getWorldPosition(this.tmpVec);
          emitters.push({ key: `tip_${e.id}`, kind, x: this.tmpVec.x, y: this.tmpVec.y, z: this.tmpVec.z });
        }
      }
    }
    for (const [id, view] of this.enemyViews) {
      if (seenEnemies.has(id)) continue;
      this.scene.remove(view.group);
      this.enemyViews.delete(id);
    }

    /* --- Tower-based ambient emitters (Boiling Miasma vents) --- */
    for (const t of state.towers) {
      if (t.type === 'cauldron' && t.level === 3 && t.branch === 'A') {
        emitters.push({ key: `vent_${t.id}`, kind: 'mistVent', x: t.x, y: 2.62, z: t.z });
      }
    }

    /* --- Diegetic pre-wave staging formations outside the warcamp gate --- */
    this.syncStaging(state, safeDt, emitters);

    /* --- Continuous beams (after enemies so target lookups see live positions) --- */
    this.vfx.syncBeams(state.towers, state.enemies, this.time);

    /* --- Projectiles / zones / ambient particles / weather --- */
    this.vfx.syncProjectiles(state.projectiles, safeDt);
    this.vfx.syncZones(state.zones, this.time);
    this.vfx.tickAmbient(safeDt, emitters);

    /* --- Blood Moon overlay: rise ~0.3s, hold, fade out over the final 1.2s --- */
    const remaining = (state.bloodMoonUntil ?? 0) - state.clock;
    const moonTarget = remaining > 0 ? Math.min(1, remaining / 1.2) : 0;
    if (this.moonAlpha < moonTarget) {
      this.moonAlpha = Math.min(moonTarget, this.moonAlpha + safeDt * 3.4);
    } else if (this.moonAlpha > moonTarget) {
      this.moonAlpha = Math.max(moonTarget, this.moonAlpha - safeDt * (remaining > 0 ? 1.3 : 2.4));
    }
    this.vfx.setBloodMoon(this.moonAlpha);

    /* --- Umbral Veil overlay: rise ~0.3s, hold, fade out over the final 1.2s --- */
    const veilRemaining = (state.veilUntil ?? 0) - state.clock;
    const veilTarget = veilRemaining > 0 ? Math.min(1, veilRemaining / 1.2) : 0;
    if (this.veilAlpha < veilTarget) {
      this.veilAlpha = Math.min(veilTarget, this.veilAlpha + safeDt * 3.4);
    } else if (this.veilAlpha > veilTarget) {
      this.veilAlpha = Math.max(veilTarget, this.veilAlpha - safeDt * (veilRemaining > 0 ? 1.3 : 2.4));
    }
    this.vfx.setVeil(this.veilAlpha);

    this.vfx.update(safeDt);

    this.prevPhase = state.phase;
  }

  private syncStaging(state: GameState, dt: number, emitters: AmbientEmitter[]): void {
    const shouldShow = state.phase === 'interwave' && state.waveIndex < waveCountForMap(this.map.id) && state.stagingRoster.length > 0;
    if (shouldShow) {
      const sig = `${state.waveIndex}:${state.stagingRoster.join(',')}`;
      if (sig !== this.stagedSignature) {
        this.stagedSignature = sig;
        for (const child of [...this.stagedRoot.children]) this.stagedRoot.remove(child);
        this.stagedFigures = [];
        const roster = state.stagingRoster.slice(0, 16);
        const n = roster.length;
        // Adaptive grid: 1–4 → single row, 5–8 → 4 cols, 9–12 → 5 cols, 13–16 → 6 cols.
        const cols = n <= 4 ? Math.max(1, n) : n <= 8 ? 4 : n <= 12 ? 5 : 6;
        const rows = Math.ceil(n / cols);
        const spacing = 0.8;
        roster.forEach((type, i) => {
          const row = Math.floor(i / cols);
          const col = i % cols;
          const inRow = Math.min(cols, n - row * cols);
          const lx = (col - (inRow - 1) / 2) * spacing;
          const lz = 0.4 - row * spacing + ((rows - 1) * spacing) / 2;
          const view = buildEnemy(this.kit, type);
          view.group.position.set(lx, 0, lz);
          view.group.rotation.y = 0;
          view.group.scale.setScalar(ENEMIES[type]?.size ?? 1);
          // Staged troops stand at ease (no giant aura rings or shields cluttering the gate).
          if (view.auraMesh) view.auraMesh.visible = false;
          if (view.shieldMesh) view.shieldMesh.visible = false;
          this.stagedRoot.add(view.group);
          this.stagedFigures.push({ view, phase: i * 0.73 });
        });
      }
      this.stagedRoot.visible = true;
      for (let i = 0; i < this.stagedFigures.length; i++) {
        const f = this.stagedFigures[i];
        f.view.tick(this.time + f.phase, dt * 0.55);
        const flash = f.view.flashUniforms;
        for (const u of flash) u.uHitFlash.value = 0;
        // Keep the formation tidy even if a tick() toggles these internally.
        if (f.view.auraMesh) f.view.auraMesh.visible = false;
        if (f.view.shieldMesh) f.view.shieldMesh.visible = false;
        // A couple of idle barrels & weapons catch the firelight — tiny sway
        const base = this.stagedRoot.children[i];
        if (base) base.rotation.y = Math.sin(this.time * 0.7 + f.phase) * 0.06;
      }
    } else {
      if (this.stagedRoot.visible) {
        this.stagedRoot.visible = false;
        if (this.prevPhase === 'interwave' && state.phase === 'wave') {
          // Staged formations break ranks and surge into the active wave spawn.
          this.vfx.dustBurst(this.map.stagingAnchor.x, this.map.stagingAnchor.z, 1.4, false);
        }
      }
      void emitters;
    }
  }

  /* ================================================================ */
  /* Event hooks                                                       */
  /* ================================================================ */

  gateImpact(): void {
    this.staticMap.gate.impact();
  }

  /* ================================================================ */
  /* Disposal                                                          */
  /* ================================================================ */

  dispose(): void {
    // Remove scene-level objects owned by views
    for (const [, rec] of this.towerRecords) this.scene.remove(rec.view.group);
    for (const [, rec] of this.civicRecords) this.scene.remove(rec.group);
    for (const [, v] of this.enemyViews) this.scene.remove(v.group);
    for (const f of this.stagedFigures) this.scene.remove(f.view.group);
    for (const a of this.demoActors) this.scene.remove(a.view.group);
    for (const r of this.demoTowerRecords) this.scene.remove(r.view.group);
    for (const c of this.demoCivics) this.scene.remove(c.group);
    this.scene.remove(this.stagedRoot);
    this.scene.remove(this.staticMap.group);
    this.towerRecords.clear();
    this.civicRecords.clear();
    this.enemyViews.clear();
    this.stagedFigures = [];
    this.stagedSignature = '';
    this.demoActors = [];
    this.demoTowerRecords = [];
    this.demoCivics = [];
    this.demoBeamTowers = [];
    this.demoBeamEnemies = [];
    this.demoEclipseBeam = null;
    this.demoPrismBeam = null;
    this.demoTesla = null;
    this.showcaseCastle = null;
    this.showcaseTesla = null;
    this.propEmitters = [];
    this.campEmitters = [];
    this.cottageEmitterSpecs = [];

    this.vfx.dispose();
    this.lights.dispose();
    this.kit.dispose();
  }
}
