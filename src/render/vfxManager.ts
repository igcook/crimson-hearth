import * as THREE from 'three';
import { Engine } from './engine';
import { PALETTE } from '../data/palette';
import { TOWERS, getTowerLevelDef } from '../data/balance';
import type {
  EnemyState,
  EventPopupStyle,
  GroundZoneState,
  ProjectileState,
  TowerBranch,
  TowerState,
  WeatherKind,
} from '../types';
import {
  createArcaneBeamMaterial,
  createArcaneVeilMaterial,
  createBatSilhouetteGeometry,
  createBeamStrandGeometry,
  createBeamVeilGeometry,
  createCrimsonSlashMaterial,
  createFlameConeGeometry,
  createFlameConeMaterial,
  createFlockVortexMaterial,
  createGroundMistMaterial,
  createLightningMaterial,
  createLightningRibbonGeometry,
  createMagicCircleMaterial,
  createMoonSigilMaterial,
  createNovaRingMaterial,
  createShieldBubbleMaterial,
  createSlashGeometry,
  createWeatherPointsMaterial,
} from './shaders/vfxShaders';

/* ------------------------------------------------------------------ */
/* Particles — one pooled InstancedMesh of tiny octahedra              */
/* ------------------------------------------------------------------ */

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  gravity: number;
  drag: number;
  spin: number;
  rot: number;
  color: THREE.Color;
}

const MAX_PARTICLES = 900;

interface BurstOptions {
  count: number;
  colors: THREE.Color[];
  speedMin: number;
  speedMax: number;
  sizeMin: number;
  sizeMax: number;
  lifeMin: number;
  lifeMax: number;
  gravity?: number;
  drag?: number;
  upBias?: number;
  spread?: number;
  radius?: number;
}

export type AmbientKind =
  | 'chimney'
  | 'forge'
  | 'brazier'
  | 'campfire'
  | 'mistVent'
  | 'torch'
  | 'lantern'
  | 'crystal'
  | 'holy'
  | 'embers';

export interface AmbientEmitter {
  key: string;
  kind: AmbientKind;
  x: number;
  y: number;
  z: number;
}

const AMBIENT_INTERVAL: Record<AmbientKind, number> = {
  chimney: 0.36,
  forge: 0.24,
  brazier: 0.2,
  campfire: 0.11,
  mistVent: 0.15,
  torch: 0.085,
  lantern: 0.26,
  crystal: 0.3,
  holy: 0.2,
  embers: 0.14,
};

/* ------------------------------------------------------------------ */
/* Pool sizes                                                          */
/* ------------------------------------------------------------------ */

const BEAM_STRANDS = 40;
const BEAM_VEILS = 8;
const BEAM_SIGILS = 8;
const BEAM_SEG_MAX = BEAM_STRANDS + BEAM_VEILS;
const ARC_COUNT = 18;
const ARC_SEGMENTS = 14;
const FLAME_POOL = 12;
const NOVA_POOL = 6;
const SIGIL_POOL = 2;
const FLASH_POOL = 24;
const BUBBLE_POOL = 4;
const WEATHER_MAX = 140;
const RING_POOL = 24;
const PILLAR_POOL = 10;
const COMET_POOL = 2;
const RUNE_CIRCLE_POOL = 6;
const SCORCH_POOL = 4;
const BAT_MAX = 44;

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function col(r: number, g: number, b: number): THREE.Color {
  return new THREE.Color(r, g, b);
}

const C_INK = col(0.045, 0.035, 0.065);
const C_CRIMSON = col(3.0, 0.12, 0.32);
const C_CRIMSON_DEEP = col(1.15, 0.05, 0.14);
const C_CRIMSON_HOT = col(4.0, 1.5, 1.8);
const C_VIOLET = col(1.4, 0.35, 3.1);
const C_VIOLET_DEEP = col(0.35, 0.12, 0.65);
const C_ORANGE = col(3.4, 0.95, 0.08);
const C_EMBER = col(2.4, 0.55, 0.06);
const C_GOLD = col(2.7, 2.0, 0.7);
const C_WHITE = col(4.0, 3.7, 3.5);
const C_SILVER = col(0.78, 0.88, 1.0);
const C_SMOKE = col(0.44, 0.45, 0.55);
const C_DUST = col(0.34, 0.31, 0.36);
const C_WOOD = col(0.36, 0.23, 0.14);
const C_HOLY = col(3.2, 2.8, 1.4);
const C_SCARLET = col(3.6, 1.25, 0.25);
const C_TAR = col(1.2, 0.35, 2.8);
const C_AMBER_SPARK = col(3.0, 1.7, 0.55);
const C_WHITE_HOT = col(5.2, 4.6, 4.2);
const C_CRIMSON_WHITE = col(4.8, 3.2, 3.4);
const C_FLAME_GOLD = col(4.2, 2.3, 0.55);
const C_GOLD_LIGHT = col(3.8, 3.1, 1.5);
const C_LANTERN = col(2.9, 1.65, 0.55);
const C_CRYSTAL = col(1.0, 1.9, 3.4);
const C_CRYSTAL_B = col(1.7, 0.9, 3.5);
const C_LEATHER = col(1.25, 0.7, 0.38);
const C_ELECTRIC = col(1.75, 1.2, 3.9);
const C_VIOLET_MIST = col(0.75, 0.55, 1.2);
const C_GREY_HOT = col(1.9, 1.75, 2.2);

/* --- V2: new particle / flash colours (HDR-ish, bloom-friendly but modest) --- */
const C_CREAM = col(3.0, 2.75, 2.1);
const C_STEEL = col(1.5, 1.62, 1.9);
const C_INDIGO = col(0.62, 0.5, 2.2);
const C_NIGHT_BLUE = col(0.32, 0.45, 1.5);
const C_SILVER_GLINT = col(1.6, 1.8, 2.3);
const C_FLOCK_VIOLET = col(1.5, 0.62, 2.6);
const C_BAT_CRIMSON = col(2.4, 0.25, 0.5);
const C_METEOR_HEAD = col(2.4, 1.25, 0.5);

/* 0..1 base hues that are scaled by shader intensity uniforms */
const WHITE_CORE = col(1.0, 0.97, 0.92);
const ARC_TEMPEST = col(0.78, 0.58, 1.0);
const ARC_TEMPEST_CORE = col(1.0, 0.95, 1.0);
const ARC_GORE = col(1.0, 0.16, 0.28);
const ARC_GORE_CORE = col(1.0, 0.9, 0.86);
const ARC_HOLY = col(1.0, 0.88, 0.55);
const ARC_GOLD = col(1.0, 0.62, 0.3);
const FLAME_BODY = col(1.0, 0.3, 0.1);
const FLAME_HOT = col(1.0, 0.8, 0.42);
const FLAME_WILD_BODY = col(1.0, 0.18, 0.07);
const FLAME_WILD_HOT = col(1.0, 0.92, 0.6);
const ASH_BODY = col(0.36, 0.25, 0.5);
const ASH_HOT = col(0.8, 0.72, 1.0);

/* --- V2: arcane beam looks (0..1 base hues; shaders keep peaks ~0.6..1.6) --- */
interface BeamLook {
  color: THREE.Color;
  core: THREE.Color;
  accent: THREE.Color;
  mote: THREE.Color;
  intensity: number;
  opacity: number;
  speed: number;
  glyph: number;
  sparkle: number;
}

const PRISM_HUES = [col(1.0, 0.3, 0.55), col(0.2, 0.86, 0.8), col(0.62, 0.42, 1.0)];
const LOOK_CRIMSON: BeamLook = {
  // Rose-magenta body with a violet inner shimmer and pale rose-gold glyphs.
  color: col(1.0, 0.3, 0.56),
  core: col(0.72, 0.5, 1.0),
  accent: col(1.0, 0.84, 0.9),
  mote: col(2.2, 0.85, 1.45),
  intensity: 1.12,
  opacity: 0.94,
  speed: 1.0,
  glyph: 0.85,
  sparkle: 0.28,
};
const LOOK_PRISM: BeamLook[] = [
  {
    // rose-pink
    color: PRISM_HUES[0],
    core: col(1.0, 0.6, 0.82),
    accent: col(1.0, 0.9, 0.94),
    mote: col(2.2, 0.9, 1.5),
    intensity: 1.1,
    opacity: 0.9,
    speed: 1.1,
    glyph: 0.55,
    sparkle: 0.95,
  },
  {
    // teal-cyan
    color: PRISM_HUES[1],
    core: col(0.55, 0.96, 0.98),
    accent: col(0.88, 1.0, 0.97),
    mote: col(0.8, 2.0, 1.9),
    intensity: 1.1,
    opacity: 0.9,
    speed: 1.1,
    glyph: 0.55,
    sparkle: 0.95,
  },
  {
    // violet
    color: PRISM_HUES[2],
    core: col(0.82, 0.68, 1.0),
    accent: col(0.95, 0.92, 1.0),
    mote: col(1.5, 1.1, 2.3),
    intensity: 1.1,
    opacity: 0.9,
    speed: 1.1,
    glyph: 0.55,
    sparkle: 0.95,
  },
];
/** Eclipse Ray: lavender → rose-gold translucent veil with pale-gold solar runes & centre line. */
const LOOK_ECLIPSE_VEIL: BeamLook = {
  color: col(0.72, 0.56, 1.0),
  core: col(1.0, 0.72, 0.62),
  accent: col(1.0, 0.86, 0.6),
  mote: col(2.3, 1.85, 1.2),
  intensity: 1.14,
  opacity: 0.95,
  speed: 1.0,
  glyph: 0.9,
  sparkle: 0.4,
};
const LOOK_ECLIPSE_LINE: BeamLook = {
  color: col(1.0, 0.8, 0.5),
  core: col(1.0, 0.8, 0.68),
  accent: col(1.0, 0.86, 0.58),
  mote: col(2.3, 1.85, 1.2),
  intensity: 1.06,
  opacity: 0.95,
  speed: 1.05,
  glyph: 0.9,
  sparkle: 0.35,
};

/* Magic-circle colours (0..1 hues; scaled by uIntensity ~1.0) */
const C_SIGIL_ROSE = col(1.0, 0.34, 0.62);
const C_SIGIL_VIOLET = col(0.72, 0.56, 1.0);
const C_SIGIL_GOLD = col(1.0, 0.8, 0.46);
const C_SIGIL_LAVENDER = col(0.82, 0.68, 1.0);
const SIGIL_PRISM_COLOR = [col(1.0, 0.34, 0.62), col(0.3, 0.86, 0.82), col(0.68, 0.5, 1.0)];
const SIGIL_PRISM_ACC = [col(1.0, 0.82, 0.92), col(0.82, 1.0, 0.97), col(0.94, 0.9, 1.0)];

/* --- V2: vertical pillar / comet base hues --- */
const PILLAR_FIRE_BODY = col(1.0, 0.42, 0.14);
const PILLAR_FIRE_CORE = col(1.0, 0.78, 0.38);
const PILLAR_FIRE_ACC = col(1.0, 0.86, 0.55);
const PILLAR_GOLD_BODY = col(1.0, 0.78, 0.42);
const PILLAR_GOLD_CORE = col(1.0, 0.94, 0.76);
const PILLAR_GOLD_ACC = col(1.0, 0.96, 0.84);

const FIRE_COLORS = [C_ORANGE, C_EMBER, C_CRIMSON_HOT, C_FLAME_GOLD];
const WILD_FIRE_COLORS = [C_FLAME_GOLD, C_WHITE_HOT, C_ORANGE, C_CRIMSON_HOT];
const ASH_COLORS = [C_SMOKE, C_VIOLET_MIST, C_GREY_HOT, C_EMBER];

const UNIT_Z = new THREE.Vector3(0, 0, 1);
const UP = new THREE.Vector3(0, 1, 0);
const UP_Q = new THREE.Quaternion().setFromUnitVectors(UNIT_Z, UP);

function rand(a: number, b: number): number {
  return a + Math.random() * (b - a);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smooth01(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function hashJitter(i: number, seed: number): number {
  const v = Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453;
  return v - Math.floor(v);
}

/** Positive modulo in [0, span). */
function wrapRange(v: number, span: number): number {
  const m = v % span;
  return m < 0 ? m + span : m;
}

/* ------------------------------------------------------------------ */
/* Weather                                                             */
/* ------------------------------------------------------------------ */

interface WeatherSpec {
  count: number;
  mode: number;
  sizeMin: number;
  sizeMax: number;
  alphaMin: number;
  alphaMax: number;
  colorA: [number, number, number];
  colorB: [number, number, number];
  yMin: number;
  yMax: number;
}

const WEATHER_SPEC: Record<WeatherKind, WeatherSpec> = {
  fireflies: {
    count: 72,
    mode: 0,
    sizeMin: 0.15,
    sizeMax: 0.27,
    alphaMin: 0.75,
    alphaMax: 1.0,
    colorA: [2.4, 3.0, 0.85],
    colorB: [1.5, 2.5, 1.25],
    yMin: 0.35,
    yMax: 2.7,
  },
  embers: {
    count: 96,
    mode: 1,
    sizeMin: 0.06,
    sizeMax: 0.13,
    alphaMin: 0.7,
    alphaMax: 1.0,
    colorA: [3.8, 1.05, 0.14],
    colorB: [3.3, 0.42, 0.07],
    yMin: 0.05,
    yMax: 5.6,
  },
  leaves: {
    count: 84,
    mode: 2,
    sizeMin: 0.2,
    sizeMax: 0.36,
    alphaMin: 0.85,
    alphaMax: 0.95,
    colorA: [0.62, 0.13, 0.12],
    colorB: [0.3, 0.33, 0.48],
    yMin: 0.05,
    yMax: 6.2,
  },
  snow: {
    count: 130,
    mode: 3,
    sizeMin: 0.09,
    sizeMax: 0.18,
    alphaMin: 0.68,
    alphaMax: 0.95,
    colorA: [1.2, 1.3, 1.55],
    colorB: [0.88, 1.0, 1.32],
    yMin: 0.05,
    yMax: 6.6,
  },
  ash: {
    count: 100,
    mode: 4,
    sizeMin: 0.09,
    sizeMax: 0.2,
    alphaMin: 0.6,
    alphaMax: 0.9,
    colorA: [0.5, 0.47, 0.56],
    colorB: [0.32, 0.3, 0.38],
    yMin: 0.05,
    yMax: 6.0,
  },
  mist: {
    count: 64,
    mode: 5,
    sizeMin: 0.9,
    sizeMax: 1.6,
    alphaMin: 0.1,
    alphaMax: 0.2,
    colorA: [0.46, 0.44, 0.62],
    colorB: [0.33, 0.32, 0.5],
    yMin: 0.3,
    yMax: 2.0,
  },
};

/* ------------------------------------------------------------------ */
/* Pooled view records                                                 */
/* ------------------------------------------------------------------ */

interface PopupView {
  el: HTMLDivElement;
  x: number;
  y: number;
  z: number;
  age: number;
  life: number;
  driftX: number;
  active: boolean;
}

interface OrbView {
  el: HTMLDivElement;
  x: number;
  y: number;
  z: number;
  age: number;
  life: number;
  arc: number;
  active: boolean;
}

interface ProjectileView {
  kind: ProjectileState['kind'];
  poolKey: string;
  group: THREE.Group;
  wings?: [THREE.Mesh, THREE.Mesh];
  trailAcc: number;
  lastX: number;
  lastY: number;
  lastZ: number;
  spin: number;
}

interface SlashView {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  age: number;
  life: number;
  active: boolean;
}

interface RingView {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  life: number;
  fromRadius: number;
  toRadius: number;
  active: boolean;
}

interface ZoneView {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  kind: GroundZoneState['kind'];
  /** Carrion Flock: elapsed-time cursor used to release orbiting bats. */
  acc: number;
  seed: number;
}

interface BeamStrand {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  active: boolean;
}

interface BeamVeil {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  active: boolean;
}

interface BeamSigil {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  active: boolean;
  level: number;
}

/** One active beam segment used as a source for drifting arcane motes. */
interface BeamSeg {
  ox: number;
  oy: number;
  oz: number;
  ex: number;
  ey: number;
  ez: number;
  mote: THREE.Color;
}

interface PillarView {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  active: boolean;
  age: number;
  life: number;
  delay: number;
  x: number;
  z: number;
  r: number;
  h: number;
  seed: number;
}

interface CometView {
  active: boolean;
  age: number;
  life: number;
  sx: number;
  sy: number;
  sz: number;
  tx: number;
  ty: number;
  tz: number;
  radius: number;
  trailAcc: number;
  tail: THREE.Mesh;
  tailMat: THREE.ShaderMaterial;
  head: THREE.Mesh;
  headMat: THREE.MeshBasicMaterial;
}

interface RuneCircleView {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  active: boolean;
  age: number;
  life: number;
  sizeFrom: number;
  sizeTo: number;
  spin: number;
  seed: number;
}

interface ScorchView {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  age: number;
  life: number;
  opacity: number;
}

interface BatView {
  active: boolean;
  /** 0 = free spiralling burst bat, 1 = orbiting zone bat. */
  mode: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  swirl: number;
  age: number;
  life: number;
  cx: number;
  cz: number;
  orbitR: number;
  ang: number;
  angVel: number;
  radFreq: number;
  radPhase: number;
  yBase: number;
  yAmp: number;
  phase: number;
  size: number;
  zoneId: number;
  tr: number;
  tg: number;
  tb: number;
}

interface ArcView {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  posAttr: THREE.BufferAttribute;
  positions: Float32Array;
  active: boolean;
  age: number;
  life: number;
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  width: number;
  jag: number;
  seed: number;
  lastStep: number;
}

interface FlameConeView {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  active: boolean;
  age: number;
  life: number;
  seed: number;
  len: number;
  rad: number;
}

interface NovaView {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  active: boolean;
  age: number;
  life: number;
}

interface MoonSigilView {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  active: boolean;
  age: number;
  life: number;
  base: number;
}

interface PointFlashView {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  age: number;
  life: number;
  size: number;
}

interface BubbleFlashView {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  active: boolean;
  age: number;
  life: number;
  pop: boolean;
}

/* ------------------------------------------------------------------ */
/* VFX Manager                                                         */
/* ------------------------------------------------------------------ */

export class VFXManager {
  private engine: Engine;
  private scene: THREE.Scene;
  private overlay: HTMLElement;
  private clock = 0;

  /* Particles */
  private particleMesh: THREE.InstancedMesh;
  private particles: Particle[] = [];
  private dummy = new THREE.Object3D();

  /* Projectiles */
  private projViews = new Map<number, ProjectileView>();
  private projPools: Record<string, ProjectileView[]> = {};

  /* Slashes */
  private slashes: SlashView[] = [];
  private slashIndex = 0;

  /* Zones */
  private zoneViews = new Map<number, ZoneView>();

  /* Rings */
  private rings: RingView[] = [];
  private ringIndex = 0;

  /* Beams (arcane strands + Eclipse veils + emitter sigils + drifting motes) */
  private beamStrands: BeamStrand[] = [];
  private beamUsed = 0;
  private beamVeils: BeamVeil[] = [];
  private beamVeilUsed = 0;
  private beamSigils: BeamSigil[] = [];
  private beamSigilUsed = 0;
  private beamSegs: BeamSeg[] = [];
  private beamSegCount = 0;
  private beamMoteAcc = 0;
  private lastBeamTime = -1;
  private enemyScratch = new Map<number, EnemyState>();

  /* V2: pillars, comets, ground rune circles, scorch marks, bat swarms */
  private pillars: PillarView[] = [];
  private pillarCursor = 0;
  private comets: CometView[] = [];
  private cometCursor = 0;
  private runeCircles: RuneCircleView[] = [];
  private runeCursor = 0;
  private scorches: ScorchView[] = [];
  private scorchCursor = 0;
  private bats: BatView[] = [];
  private batMesh!: THREE.InstancedMesh;

  /* Lightning arcs */
  private arcs: ArcView[] = [];
  private arcCursor = 0;

  /* Furnace flame cones */
  private flames: FlameConeView[] = [];
  private flameCursor = 0;

  /* Nova shockwaves */
  private novas: NovaView[] = [];
  private novaCursor = 0;

  /* Moon sigils */
  private sigils: MoonSigilView[] = [];
  private sigilCursor = 0;

  /* Point flashes */
  private flashes: PointFlashView[] = [];
  private flashCursor = 0;

  /* Shield bubble flashes */
  private bubbles: BubbleFlashView[] = [];
  private bubbleCursor = 0;

  /* Weather field */
  private weatherPoints: THREE.Points;
  private weatherMat: THREE.ShaderMaterial;
  private weatherGeo: THREE.BufferGeometry;
  private weatherPosAttr: THREE.BufferAttribute;
  private weatherDataAttr: THREE.BufferAttribute;
  private weatherKind: WeatherKind | null = null;
  private weatherCount = 0;
  private weatherClock = 0;
  private weatherPos = new Float32Array(WEATHER_MAX * 3);
  private weatherVel = new Float32Array(WEATHER_MAX * 3);
  private weatherData = new Float32Array(WEATHER_MAX * 4);
  private weatherPhase = new Float32Array(WEATHER_MAX);
  private weatherFocusX = 0;
  private weatherFocusZ = 0;
  private weatherHalf = 17;
  private weatherViewH = 28;

  /* Blood moon DOM overlay */
  private moonRoot: HTMLDivElement | null = null;
  private moonDisc: HTMLDivElement | null = null;
  private moonFrac = 0;
  private moonVisible = false;

  /* V2 DOM overlays: Umbral Veil (vignette + crescent glyph) and Seraph enrage edge flash */
  private veilRoot: HTMLDivElement | null = null;
  private veilGlyph: HTMLDivElement | null = null;
  private veilFrac = 0;
  private veilVisible = false;
  private edgeFlashRoot: HTMLDivElement | null = null;
  private edgeFlash = 0;

  /* Range & spell reticles */
  private rangeGroup: THREE.Group;
  private rangeRing: THREE.Mesh;
  private rangeFill: THREE.Mesh;
  private rangeMat: THREE.MeshBasicMaterial;
  private rangeFillMat: THREE.MeshBasicMaterial;

  private swoopGroup: THREE.Group;
  private swoopMat: THREE.MeshBasicMaterial;
  private swoopFillMat: THREE.MeshBasicMaterial;

  /* DOM popups & orbs */
  private popups: PopupView[] = [];
  private orbs: OrbView[] = [];

  /* Ambient timers */
  private ambientAcc = new Map<string, number>();

  /* Geometries / materials owned */
  private ownedGeo: THREE.BufferGeometry[] = [];
  private ownedMat: THREE.Material[] = [];

  /* Scratch objects (no per-frame allocation) */
  private tmpVec = new THREE.Vector3();
  private tmpDir = new THREE.Vector3();
  private tmpRight = new THREE.Vector3();
  private tmpQ = new THREE.Quaternion();
  private tmpA = new THREE.Vector3();
  private tmpU = new THREE.Vector3();
  private tmpV = new THREE.Vector3();
  private tmpM4 = new THREE.Matrix4();
  private camRight = new THREE.Vector3(1, 0, 0);
  private tintScratch = new THREE.Color();

  constructor(engine: Engine, scene: THREE.Scene, overlay: HTMLElement) {
    this.engine = engine;
    this.scene = scene;
    this.overlay = overlay;

    /* --- Particle pool --- */
    const pGeo = new THREE.OctahedronGeometry(0.5, 0);
    this.ownedGeo.push(pGeo);
    const pMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false });
    this.ownedMat.push(pMat);
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, MAX_PARTICLES);
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.frustumCulled = false;
    this.particleMesh.layers.set(1);
    this.particleMesh.count = 0;
    this.particleMesh.renderOrder = 7;
    // Initialize instanceColor so setColorAt works immediately.
    const white = new THREE.Color(1, 1, 1);
    for (let i = 0; i < MAX_PARTICLES; i++) this.particleMesh.setColorAt(i, white);
    scene.add(this.particleMesh);

    /* --- Slash ribbons --- */
    const slashGeo = createSlashGeometry(0.62, 3.2, 2.02, 40, 6);
    this.ownedGeo.push(slashGeo);
    for (let i = 0; i < 4; i++) {
      const mat = createCrimsonSlashMaterial();
      this.ownedMat.push(mat);
      const mesh = new THREE.Mesh(slashGeo, mat);
      mesh.layers.set(1);
      mesh.visible = false;
      mesh.renderOrder = 8;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.slashes.push({ mesh, mat, age: 0, life: 0.62, active: false });
    }

    /* --- Impact rings --- */
    const ringGeo = new THREE.RingGeometry(0.86, 1.0, 56).rotateX(-Math.PI / 2);
    this.ownedGeo.push(ringGeo);
    for (let i = 0; i < RING_POOL; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      this.ownedMat.push(mat);
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.layers.set(1);
      mesh.visible = false;
      mesh.renderOrder = 5;
      scene.add(mesh);
      this.rings.push({ mesh, mat, age: 0, life: 0.4, fromRadius: 0.3, toRadius: 1, active: false });
    }

    /* --- Arcane beam strands (tubes), Eclipse veils & emitter sigil rings --- */
    const beamGeo = createBeamStrandGeometry(10);
    this.ownedGeo.push(beamGeo);
    for (let i = 0; i < BEAM_STRANDS; i++) {
      const mat = createArcaneBeamMaterial('#FF4D8C', '#B36BFF', '#FFD9E6');
      this.ownedMat.push(mat);
      const mesh = new THREE.Mesh(beamGeo, mat);
      mesh.layers.set(1);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 9;
      scene.add(mesh);
      this.beamStrands.push({ mesh, mat, active: false });
    }
    const veilGeo = createBeamVeilGeometry();
    this.ownedGeo.push(veilGeo);
    for (let i = 0; i < BEAM_VEILS; i++) {
      const mat = createArcaneVeilMaterial('#C796FF', '#FF9E8E', '#FFE3A6');
      this.ownedMat.push(mat);
      const mesh = new THREE.Mesh(veilGeo, mat);
      mesh.layers.set(1);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 9;
      scene.add(mesh);
      this.beamVeils.push({ mesh, mat, active: false });
    }
    for (let i = 0; i < BEAM_SEG_MAX; i++) {
      this.beamSegs.push({ ox: 0, oy: 0, oz: 0, ex: 0, ey: 0, ez: 0, mote: C_CRIMSON_HOT });
    }
    const circleGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.ownedGeo.push(circleGeo);
    for (let i = 0; i < BEAM_SIGILS; i++) {
      const mat = createMagicCircleMaterial('#FF4D8C', '#FFD6E6');
      this.ownedMat.push(mat);
      const mesh = new THREE.Mesh(circleGeo, mat);
      mesh.layers.set(1);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 9;
      scene.add(mesh);
      this.beamSigils.push({ mesh, mat, active: false, level: 0 });
    }

    /* --- Lightning arc ribbons --- */
    for (let i = 0; i < ARC_COUNT; i++) {
      const geo = createLightningRibbonGeometry(ARC_SEGMENTS);
      this.ownedGeo.push(geo);
      const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
      const mat = createLightningMaterial('#C9A6FF');
      this.ownedMat.push(mat);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.layers.set(1);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 10;
      scene.add(mesh);
      this.arcs.push({
        mesh,
        mat,
        posAttr,
        positions: posAttr.array as Float32Array,
        active: false,
        age: 0,
        life: 0.2,
        ax: 0,
        ay: 0,
        az: 0,
        bx: 0,
        by: 0,
        bz: 0,
        width: 0.07,
        jag: 0.1,
        seed: 0,
        lastStep: -1,
      });
    }

    /* --- Furnace flame cones --- */
    const flameGeo = createFlameConeGeometry(18);
    this.ownedGeo.push(flameGeo);
    for (let i = 0; i < FLAME_POOL; i++) {
      const mat = createFlameConeMaterial('#FF4A1A', '#FFD27A');
      this.ownedMat.push(mat);
      const mesh = new THREE.Mesh(flameGeo, mat);
      mesh.layers.set(1);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 8;
      scene.add(mesh);
      this.flames.push({ mesh, mat, active: false, age: 0, life: 0.34, seed: 0, len: 3, rad: 1 });
    }

    /* --- Nova shockwave discs --- */
    const novaGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.ownedGeo.push(novaGeo);
    for (let i = 0; i < NOVA_POOL; i++) {
      const mat = createNovaRingMaterial('#FF1E42');
      this.ownedMat.push(mat);
      const mesh = new THREE.Mesh(novaGeo, mat);
      mesh.layers.set(1);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 4;
      scene.add(mesh);
      this.novas.push({ mesh, mat, active: false, age: 0, life: 0.9 });
    }

    /* --- Blood Moon sigils --- */
    const sigilGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.ownedGeo.push(sigilGeo);
    for (let i = 0; i < SIGIL_POOL; i++) {
      const mat = createMoonSigilMaterial();
      this.ownedMat.push(mat);
      const mesh = new THREE.Mesh(sigilGeo, mat);
      mesh.layers.set(1);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 3;
      scene.add(mesh);
      this.sigils.push({ mesh, mat, active: false, age: 0, life: 2.5, base: 9 });
    }

    /* --- Point flashes (lightning nodes, crits, impacts) --- */
    const flashGeo = new THREE.SphereGeometry(0.5, 10, 8);
    this.ownedGeo.push(flashGeo);
    for (let i = 0; i < FLASH_POOL; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.ownedMat.push(mat);
      const mesh = new THREE.Mesh(flashGeo, mat);
      mesh.layers.set(1);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 8;
      scene.add(mesh);
      this.flashes.push({ mesh, mat, active: false, age: 0, life: 0.2, size: 1 });
    }

    /* --- Shield bubble flashes --- */
    const bubbleGeo = new THREE.SphereGeometry(0.72, 20, 12);
    this.ownedGeo.push(bubbleGeo);
    for (let i = 0; i < BUBBLE_POOL; i++) {
      const mat = createShieldBubbleMaterial('#FFE07A');
      this.ownedMat.push(mat);
      const mesh = new THREE.Mesh(bubbleGeo, mat);
      mesh.layers.set(1);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 6;
      scene.add(mesh);
      this.bubbles.push({ mesh, mat, active: false, age: 0, life: 0.4, pop: true });
    }

    /* --- V2: vertical light / fire pillars (seraph, meteor) --- */
    for (let i = 0; i < PILLAR_POOL; i++) {
      const mat = createArcaneBeamMaterial('#FFB24A', '#FFE7A8', '#FFF2D0');
      this.ownedMat.push(mat);
      const mesh = new THREE.Mesh(beamGeo, mat);
      mesh.layers.set(1);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 11;
      scene.add(mesh);
      this.pillars.push({ mesh, mat, active: false, age: 0, life: 0.8, delay: 0, x: 0, z: 0, r: 0.4, h: 5, seed: 0 });
    }

    /* --- V2: crimson meteor comets (tube tail + additive head) --- */
    for (let i = 0; i < COMET_POOL; i++) {
      const tailMat = createArcaneBeamMaterial('#FFB24A', '#FFE7A8', '#FFF2D0');
      this.ownedMat.push(tailMat);
      const tail = new THREE.Mesh(beamGeo, tailMat);
      tail.layers.set(1);
      tail.visible = false;
      tail.frustumCulled = false;
      tail.renderOrder = 11;
      scene.add(tail);
      const headMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
      this.ownedMat.push(headMat);
      const head = new THREE.Mesh(flashGeo, headMat);
      head.layers.set(1);
      head.visible = false;
      head.frustumCulled = false;
      head.renderOrder = 11;
      scene.add(head);
      this.comets.push({ active: false, age: 0, life: 0.66, sx: 0, sy: 0, sz: 0, tx: 0, ty: 0, tz: 0, radius: 3.2, trailAcc: 0, tail, tailMat, head, headMat });
    }

    /* --- V2: ground rune circles (cast sigils) --- */
    for (let i = 0; i < RUNE_CIRCLE_POOL; i++) {
      const mat = createMagicCircleMaterial('#FF8C3A', '#FFDDA0');
      this.ownedMat.push(mat);
      const mesh = new THREE.Mesh(circleGeo, mat);
      mesh.layers.set(1);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 4;
      scene.add(mesh);
      this.runeCircles.push({ mesh, mat, active: false, age: 0, life: 0.8, sizeFrom: 1, sizeTo: 2.5, spin: 1.5, seed: 0 });
    }

    /* --- V2: scorch marks (dark ground rings left by meteors) --- */
    const scorchGeo = new THREE.RingGeometry(0.2, 1.0, 48).rotateX(-Math.PI / 2);
    this.ownedGeo.push(scorchGeo);
    for (let i = 0; i < SCORCH_POOL; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0x0a0508, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
      this.ownedMat.push(mat);
      const mesh = new THREE.Mesh(scorchGeo, mat);
      mesh.layers.set(1);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 3;
      scene.add(mesh);
      this.scorches.push({ mesh, mat, active: false, age: 0, life: 3, opacity: 0.6 });
    }

    /* --- V2: bat swarm (instanced silhouette sprites for Carrion Flock) --- */
    const batGeo = createBatSilhouetteGeometry();
    this.ownedGeo.push(batGeo);
    const batMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide });
    this.ownedMat.push(batMat);
    this.batMesh = new THREE.InstancedMesh(batGeo, batMat, BAT_MAX);
    this.batMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.batMesh.frustumCulled = false;
    this.batMesh.layers.set(1);
    this.batMesh.count = 0;
    this.batMesh.renderOrder = 6;
    this.batMesh.visible = false;
    const whiteBat = new THREE.Color(1, 1, 1);
    for (let i = 0; i < BAT_MAX; i++) this.batMesh.setColorAt(i, whiteBat);
    scene.add(this.batMesh);
    for (let i = 0; i < BAT_MAX; i++) {
      this.bats.push({ active: false, mode: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, swirl: 0, age: 0, life: 1, cx: 0, cz: 0, orbitR: 0, ang: 0, angVel: 0, radFreq: 0, radPhase: 0, yBase: 0, yAmp: 0, phase: 0, size: 1, zoneId: 0, tr: 1, tg: 1, tb: 1 });
    }

    /* --- Weather points --- */
    this.weatherGeo = new THREE.BufferGeometry();
    this.weatherPosAttr = new THREE.BufferAttribute(this.weatherPos, 3);
    this.weatherPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.weatherDataAttr = new THREE.BufferAttribute(this.weatherData, 4);
    this.weatherDataAttr.setUsage(THREE.DynamicDrawUsage);
    this.weatherGeo.setAttribute('position', this.weatherPosAttr);
    this.weatherGeo.setAttribute('aData', this.weatherDataAttr);
    this.weatherGeo.setDrawRange(0, 0);
    this.weatherMat = createWeatherPointsMaterial();
    this.weatherPoints = new THREE.Points(this.weatherGeo, this.weatherMat);
    this.weatherPoints.frustumCulled = false;
    this.weatherPoints.layers.set(1);
    this.weatherPoints.renderOrder = 6;
    this.weatherPoints.visible = false;
    this.ownedGeo.push(this.weatherGeo);
    this.ownedMat.push(this.weatherMat);
    scene.add(this.weatherPoints);

    /* --- Range indicator --- */
    this.rangeGroup = new THREE.Group();
    this.rangeGroup.visible = false;
    this.rangeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(PALETTE.crimson).multiplyScalar(1.7),
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.rangeFillMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(PALETTE.crimson).multiplyScalar(0.9),
      transparent: true,
      opacity: 0.09,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.ownedMat.push(this.rangeMat, this.rangeFillMat);
    const rRingGeo = new THREE.RingGeometry(0.976, 1.0, 96).rotateX(-Math.PI / 2);
    const rFillGeo = new THREE.CircleGeometry(1, 64).rotateX(-Math.PI / 2);
    this.ownedGeo.push(rRingGeo, rFillGeo);
    this.rangeRing = new THREE.Mesh(rRingGeo, this.rangeMat);
    this.rangeFill = new THREE.Mesh(rFillGeo, this.rangeFillMat);
    for (const m of [this.rangeRing, this.rangeFill]) {
      m.layers.set(1);
      m.renderOrder = 6;
      this.rangeGroup.add(m);
    }
    this.rangeGroup.position.y = 0.09;
    scene.add(this.rangeGroup);

    /* --- Swoop reticle (exact ellipse footprint 5.0 x 2.6) --- */
    this.swoopGroup = new THREE.Group();
    this.swoopGroup.visible = false;
    this.swoopMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#FF5A7A').multiplyScalar(1.9),
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.swoopFillMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(PALETTE.crimson).multiplyScalar(1.1),
      transparent: true,
      opacity: 0.11,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.ownedMat.push(this.swoopMat, this.swoopFillMat);
    const sRing = new THREE.Mesh(rRingGeo, this.swoopMat);
    const sFill = new THREE.Mesh(rFillGeo, this.swoopFillMat);
    for (const m of [sRing, sFill]) {
      m.layers.set(1);
      m.renderOrder = 6;
      m.scale.set(2.5, 1, 1.3);
      this.swoopGroup.add(m);
    }
    // inner crescent hint
    const inner = new THREE.Mesh(rRingGeo, this.swoopMat);
    inner.layers.set(1);
    inner.renderOrder = 6;
    inner.scale.set(1.55, 1, 0.62);
    this.swoopGroup.add(inner);
    this.swoopGroup.position.y = 0.1;
    scene.add(this.swoopGroup);

    /* --- Blood moon vignette / eclipse overlay (DOM) --- */
    this.initMoonOverlay();
    /* --- V2: Umbral Veil vignette + crescent glyph and the Seraph enrage edge flash (DOM) --- */
    this.initVeilAndFlashOverlays();
  }

  /* ================================================================ */
  /* Particles                                                         */
  /* ================================================================ */

  private emitBurst(x: number, y: number, z: number, o: BurstOptions): void {
    const free = MAX_PARTICLES - this.particles.length;
    const count = Math.min(o.count, free);
    for (let i = 0; i < count; i++) {
      const color = o.colors[Math.floor(Math.random() * o.colors.length)];
      const ang = Math.random() * Math.PI * 2;
      const sp = rand(o.speedMin, o.speedMax);
      const cosEl = rand(-(o.spread ?? 0.4), 1);
      const horiz = Math.sqrt(Math.max(0, 1 - cosEl * cosEl));
      const r = o.radius ? Math.random() * o.radius : 0;
      const life = rand(o.lifeMin, o.lifeMax);
      this.particles.push({
        x: x + Math.cos(ang) * r,
        y: y + (o.radius ? Math.random() * o.radius * 0.5 : 0),
        z: z + Math.sin(ang) * r,
        vx: Math.cos(ang) * sp * horiz,
        vy: sp * cosEl + (o.upBias ?? 0),
        vz: Math.sin(ang) * sp * horiz,
        life,
        maxLife: life,
        size: rand(o.sizeMin, o.sizeMax),
        gravity: o.gravity ?? 0,
        drag: o.drag ?? 1,
        spin: rand(-6, 6),
        rot: Math.random() * 6,
        color,
      });
    }
  }

  private emitParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    size: number,
    life: number,
    color: THREE.Color,
    gravity = 0,
    drag = 1,
  ): void {
    if (this.particles.length >= MAX_PARTICLES) return;
    this.particles.push({
      x, y, z, vx, vy, vz, life, maxLife: life, size, gravity, drag, spin: rand(-3, 3), rot: Math.random() * 6, color,
    });
  }

  private updateParticles(dt: number): void {
    const list = this.particles;
    let alive = 0;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      p.life -= dt;
      if (p.life <= 0) continue;
      p.vy += p.gravity * dt;
      if (p.drag !== 1) {
        const d = Math.pow(p.drag, dt * 60);
        p.vx *= d;
        p.vy *= d;
        p.vz *= d;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      // soft floor bounce / settle
      if (p.y < 0.04) {
        p.y = 0.04;
        p.vy = -p.vy * 0.25;
        p.vx *= 0.6;
        p.vz *= 0.6;
      }
      p.rot += p.spin * dt;
      list[alive++] = p;
    }
    list.length = alive;

    const mesh = this.particleMesh;
    for (let i = 0; i < alive; i++) {
      const p = list[i];
      const lifeFrac = Math.min(1, p.life / p.maxLife);
      const s = p.size * Math.pow(lifeFrac, 0.55);
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(p.rot, p.rot * 0.7, p.rot * 0.3);
      this.dummy.scale.setScalar(s);
      this.dummy.updateMatrix();
      mesh.setMatrixAt(i, this.dummy.matrix);
      mesh.setColorAt(i, p.color);
    }
    mesh.count = alive;
    if (alive > 0) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  /* ================================================================ */
  /* Ambient emitters (smoke, sparks, motes)                          */
  /* ================================================================ */

  tickAmbient(dt: number, emitters: AmbientEmitter[]): void {
    const seen = new Set<string>();
    // Gently throttle per-emitter cadence on dense maps to protect the particle budget.
    const load = emitters.length > 34 ? 1.45 : 1;
    for (const em of emitters) {
      seen.add(em.key);
      const interval = (AMBIENT_INTERVAL[em.kind] ?? 0.25) * load;
      let acc = (this.ambientAcc.get(em.key) ?? Math.random() * interval) + dt;
      if (acc > interval * 3) acc = interval; // avoid bursts after tab stalls
      while (acc >= interval) {
        acc -= interval;
        this.spawnAmbientParticle(em);
      }
      this.ambientAcc.set(em.key, acc);
    }
    // Drop stale keys (dead enemies etc.) periodically
    if (this.ambientAcc.size > 140) {
      for (const key of this.ambientAcc.keys()) {
        if (!seen.has(key)) this.ambientAcc.delete(key);
      }
    }
  }

  private spawnAmbientParticle(em: AmbientEmitter): void {
    const jx = rand(-0.07, 0.07);
    const jz = rand(-0.07, 0.07);
    switch (em.kind) {
      case 'chimney':
        this.emitParticle(em.x + jx, em.y, em.z + jz, rand(-0.06, 0.06), rand(0.5, 0.8), rand(-0.05, 0.05), rand(0.16, 0.26), rand(1.8, 2.6), C_SMOKE, 0.04, 0.992);
        break;
      case 'forge':
        if (Math.random() < 0.45) {
          this.emitParticle(em.x + jx, em.y, em.z + jz, rand(-0.25, 0.25), rand(0.9, 1.6), rand(-0.1, 0.25), rand(0.045, 0.08), rand(0.45, 0.85), C_ORANGE, -1.6, 0.985);
        } else {
          this.emitParticle(em.x + jx, em.y, em.z + jz, rand(-0.1, 0.1), rand(0.5, 0.8), rand(-0.06, 0.06), rand(0.15, 0.24), rand(1.2, 1.8), C_INK, 0.03, 0.992);
        }
        break;
      case 'brazier':
        this.emitParticle(em.x + rand(-0.1, 0.1), em.y, em.z + rand(-0.1, 0.1), rand(-0.1, 0.1), rand(0.5, 0.95), rand(-0.1, 0.1), rand(0.035, 0.07), rand(0.6, 1.1), Math.random() < 0.5 ? C_HOLY : C_GOLD, -0.15, 0.985);
        break;
      case 'campfire':
        if (Math.random() < 0.72) {
          this.emitParticle(em.x + jx, em.y - 0.2, em.z + jz, rand(-0.35, 0.35), rand(0.9, 1.9), rand(-0.35, 0.35), rand(0.04, 0.075), rand(0.4, 0.9), Math.random() < 0.4 ? C_CRIMSON_HOT : C_ORANGE, -1.2, 0.985);
        } else {
          this.emitParticle(em.x + jx, em.y, em.z + jz, rand(-0.08, 0.08), rand(0.45, 0.7), rand(-0.06, 0.06), rand(0.09, 0.15), rand(0.9, 1.4), C_SMOKE, 0.03, 0.992);
        }
        break;
      case 'mistVent':
        this.emitParticle(em.x + jx, em.y, em.z + jz, rand(-0.16, 0.16), rand(0.7, 1.15), rand(-0.16, 0.16), rand(0.08, 0.15), rand(0.8, 1.3), Math.random() < 0.5 ? C_SCARLET : C_CRIMSON, 0.02, 0.985);
        break;
      case 'torch':
        if (Math.random() < 0.72) {
          this.emitParticle(em.x, em.y, em.z, rand(-0.25, 0.25), rand(0.4, 0.95), rand(-0.25, 0.25), rand(0.035, 0.065), rand(0.3, 0.55), Math.random() < 0.3 ? C_CRIMSON_HOT : C_ORANGE, -0.4, 0.97);
        }
        break;
      case 'lantern':
        // Slow warm gold motes drifting upward from lantern posts.
        this.emitParticle(em.x + rand(-0.08, 0.08), em.y + rand(-0.05, 0.05), em.z + rand(-0.08, 0.08), rand(-0.08, 0.08), rand(0.16, 0.38), rand(-0.08, 0.08), rand(0.03, 0.055), rand(1.2, 2.2), Math.random() < 0.35 ? C_WHITE_HOT : C_LANTERN, -0.06, 0.992);
        break;
      case 'crystal':
        // Violet / cold-blue shimmer lifting off rune crystals.
        this.emitParticle(em.x + rand(-0.1, 0.1), em.y, em.z + rand(-0.1, 0.1), rand(-0.07, 0.07), rand(0.22, 0.5), rand(-0.07, 0.07), rand(0.03, 0.06), rand(0.9, 1.7), Math.random() < 0.5 ? C_CRYSTAL : C_CRYSTAL_B, -0.1, 0.99);
        break;
      case 'holy':
        // White-gold sparkles rising from shrines & braziers.
        this.emitParticle(em.x + rand(-0.09, 0.09), em.y, em.z + rand(-0.09, 0.09), rand(-0.1, 0.1), rand(0.45, 0.9), rand(-0.1, 0.1), rand(0.03, 0.06), rand(0.6, 1.25), Math.random() < 0.4 ? C_WHITE : C_GOLD_LIGHT, -0.2, 0.985);
        break;
      case 'embers':
        // Lazy embers drifting sideways off ember piles.
        this.emitParticle(em.x + rand(-0.14, 0.14), em.y, em.z + rand(-0.14, 0.14), rand(-0.3, 0.3), rand(0.35, 0.85), rand(-0.3, 0.3), rand(0.03, 0.06), rand(0.55, 1.1), Math.random() < 0.5 ? C_EMBER : C_ORANGE, -0.25, 0.98);
        break;
    }
  }

  /* ================================================================ */
  /* Projectile views                                                  */
  /* ================================================================ */

  private createProjectileView(p: ProjectileState): ProjectileView {
    const key = `${p.kind}_${p.colorKind}`;
    const pool = this.projPools[key];
    // Cauldron pools are color-keyed; all share the same geometry otherwise.
    if (pool && pool.length > 0) {
      const v = pool.pop()!;
      v.group.visible = true;
      return v;
    }
    const group = new THREE.Group();
    this.scene.add(group);
    let wings: [THREE.Mesh, THREE.Mesh] | undefined;

    const matFor = (r: number, g: number, b: number, additive = false): THREE.MeshBasicMaterial => {
      const m = new THREE.MeshBasicMaterial({
        color: col(r, g, b),
        transparent: true,
        opacity: additive ? 0.85 : 0.95,
        depthWrite: false,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      });
      this.ownedMat.push(m);
      return m;
    };
    const meshOf = (geo: THREE.BufferGeometry, mat: THREE.Material, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.scale.set(sx, sy, sz);
      m.rotation.set(rx, ry, rz);
      m.castShadow = false;
      m.receiveShadow = false;
      m.frustumCulled = false;
      group.add(m);
      this.ownedGeo.push(geo);
      return m;
    };

    if (p.kind === 'spire_bolt') {
      meshOf(new THREE.OctahedronGeometry(0.5, 0), matFor(3.2, 0.16, 0.4), 0.2, 0.2, 0.95);
      meshOf(new THREE.OctahedronGeometry(0.5, 0), matFor(4.2, 2.4, 2.7), 0.09, 0.09, 0.5);
    } else if (p.kind === 'impale_lance') {
      meshOf(new THREE.OctahedronGeometry(0.5, 0), matFor(3.5, 0.12, 0.35), 0.28, 0.28, 2.15);
      meshOf(new THREE.OctahedronGeometry(0.5, 0), matFor(4.6, 3.1, 3.3), 0.12, 0.12, 1.45);
    } else if (p.kind === 'cauldron_glob') {
      const c = p.colorKind === 'tar' ? C_TAR : p.colorKind === 'miasma' ? C_SCARLET : C_CRIMSON;
      meshOf(new THREE.IcosahedronGeometry(0.2, 1), matFor(c.r * 1.1, c.g * 1.1, c.b * 1.1), 1, 1, 1);
      meshOf(new THREE.OctahedronGeometry(0.5, 0), matFor(c.r * 1.6, c.g * 1.6, c.b * 1.6), 0.24, 0.24, 0.24);
    } else if (p.kind === 'ballista_bolt') {
      // Heavy bone-and-crimson siege arrow with a white-hot barbs and a long glowing speed streak.
      const bone = matFor(2.75, 2.3, 1.6);
      const hot = matFor(4.5, 0.6, 0.5);
      const finA = meshOf(new THREE.ConeGeometry(0.5, 1, 4), hot, 0.22, 0.42, 0.22, -Math.PI / 2);
      finA.position.set(0, 0.13, -0.52);
      const finB = meshOf(new THREE.ConeGeometry(0.5, 1, 4), hot, 0.22, 0.42, 0.22, -Math.PI / 2);
      finB.position.set(0, -0.13, -0.52);
      const shaft = meshOf(new THREE.CylinderGeometry(0.5, 0.5, 1, 6), bone, 0.075, 1.36, 0.075, Math.PI / 2);
      shaft.position.set(0, 0, 0.08);
      const head = meshOf(new THREE.OctahedronGeometry(0.5, 0), hot, 0.22, 0.22, 0.78);
      head.position.set(0, 0, 0.88);
      const core = meshOf(new THREE.OctahedronGeometry(0.5, 0), matFor(4.6, 3.7, 2.7), 0.09, 0.09, 0.5);
      core.position.set(0, 0, 0.94);
      const streak = meshOf(new THREE.OctahedronGeometry(0.5, 0), matFor(3.0, 0.24, 0.42, true), 0.075, 0.075, 2.9);
      streak.position.set(0, 0, -1.4);
      const streakCore = meshOf(new THREE.OctahedronGeometry(0.5, 0), matFor(4.4, 1.2, 0.75, true), 0.028, 0.028, 1.6);
      streakCore.position.set(0, 0, -0.95);
    } else if (p.kind === 'repeater_bolt') {
      // Slim gold-bone repeater bolt.
      const gold = matFor(3.4, 2.85, 1.5);
      const shaft = meshOf(new THREE.CylinderGeometry(0.5, 0.5, 1, 6), gold, 0.038, 0.95, 0.038, Math.PI / 2);
      shaft.position.set(0, 0, 0.02);
      const head = meshOf(new THREE.OctahedronGeometry(0.5, 0), matFor(4.3, 1.55, 0.45), 0.1, 0.1, 0.4);
      head.position.set(0, 0, 0.58);
      const streak = meshOf(new THREE.OctahedronGeometry(0.5, 0), matFor(2.9, 1.2, 0.32, true), 0.032, 0.032, 1.55);
      streak.position.set(0, 0, -0.78);
    } else {
      // Bat: tiny dark body + flapping wings + crimson eyes
      const dark = matFor(0.07, 0.055, 0.11);
      meshOf(new THREE.OctahedronGeometry(0.5, 0), dark, 0.17, 0.15, 0.3);
      const wingGeo = new THREE.ConeGeometry(0.5, 1, 3);
      const wL = meshOf(wingGeo, dark, 0.34, 0.03, 0.3, 0, 0, Math.PI / 2);
      wL.position.set(-0.17, 0.02, 0);
      const wingGeo2 = new THREE.ConeGeometry(0.5, 1, 3);
      const wR = meshOf(wingGeo2, dark, 0.34, 0.03, 0.3, 0, 0, -Math.PI / 2);
      wR.position.set(0.17, 0.02, 0);
      wings = [wL, wR];
      const eye = meshOf(new THREE.OctahedronGeometry(0.5, 0), matFor(3.0, 0.15, 0.35), 0.055, 0.055, 0.055);
      eye.position.set(0, 0.03, 0.14);
    }
    // Layer 1 keeps transient VFX out of the ink pre-pass.
    group.traverse((o) => o.layers.set(1));
    return { kind: p.kind, poolKey: key, group, wings, trailAcc: 0, lastX: p.x, lastY: p.y, lastZ: p.z, spin: Math.random() * 6 };
  }

  syncProjectiles(projectiles: ProjectileState[], dt: number): void {
    const seen = new Set<number>();
    const dir = this.tmpDir;
    for (const p of projectiles) {
      seen.add(p.id);
      let view = this.projViews.get(p.id);
      if (!view) {
        view = this.createProjectileView(p);
        this.projViews.set(p.id, view);
      }
      view.group.position.set(p.x, p.y, p.z);
      if (p.kind !== 'cauldron_glob') {
        dir.set(p.vx, p.vy, p.vz);
        if (dir.lengthSq() > 1e-5) {
          dir.normalize();
          view.group.quaternion.setFromUnitVectors(UNIT_Z, dir);
        }
        // bats bank & flap in local space
        if (view.wings) {
          view.spin += dt * 20;
          const flap = Math.sin(view.spin) * 0.75;
          view.wings[0].rotation.set(0, flap, Math.PI / 2);
          view.wings[1].rotation.set(0, -flap, -Math.PI / 2);
        }
      } else {
        // cauldron glob: derive travel direction from last position for trail
        dir.set(p.x - view.lastX, p.y - view.lastY, p.z - view.lastZ);
      }
      // Trail particles
      const step = p.kind === 'ballista_bolt' ? 0.02 : 0.024;
      view.trailAcc += dt;
      while (view.trailAcc >= step) {
        view.trailAcc -= step;
        if (p.kind === 'spire_bolt') {
          this.emitParticle(p.x + rand(-0.04, 0.04), p.y + rand(-0.04, 0.04), p.z + rand(-0.04, 0.04), rand(-0.15, 0.15), rand(-0.1, 0.2), rand(-0.15, 0.15), rand(0.07, 0.12), 0.26, C_CRIMSON_DEEP, 0, 0.94);
        } else if (p.kind === 'impale_lance') {
          this.emitParticle(p.x + rand(-0.08, 0.08), p.y + rand(-0.08, 0.08), p.z + rand(-0.08, 0.08), rand(-0.3, 0.3), rand(-0.2, 0.3), rand(-0.3, 0.3), rand(0.1, 0.17), 0.38, Math.random() < 0.3 ? C_CRIMSON_HOT : C_CRIMSON, 0, 0.92);
        } else if (p.kind === 'ballista_bolt') {
          // Bright crimson-white wake + a few bone splinters flung backwards.
          this.emitParticle(p.x + rand(-0.07, 0.07) - dir.x * 0.5, p.y + rand(-0.07, 0.07) - dir.y * 0.5, p.z + rand(-0.07, 0.07) - dir.z * 0.5, rand(-0.25, 0.25) - dir.x * 0.6, rand(-0.1, 0.25) - dir.y * 0.3, rand(-0.25, 0.25) - dir.z * 0.6, rand(0.09, 0.17), 0.34, Math.random() < 0.4 ? C_CRIMSON_WHITE : C_CRIMSON, 0, 0.93);
          if (Math.random() < 0.55) {
            this.emitParticle(p.x + rand(-0.05, 0.05) - dir.x * 0.95, p.y + rand(-0.05, 0.05) - dir.y * 0.6, p.z + rand(-0.05, 0.05) - dir.z * 0.95, rand(-0.2, 0.2), rand(0.0, 0.3), rand(-0.2, 0.2), rand(0.035, 0.065), 0.26, Math.random() < 0.5 ? C_FLAME_GOLD : C_WHITE, 0, 0.94);
          }
        } else if (p.kind === 'repeater_bolt') {
          this.emitParticle(p.x + rand(-0.05, 0.05) - dir.x * 0.35, p.y + rand(-0.05, 0.05) - dir.y * 0.35, p.z + rand(-0.05, 0.05) - dir.z * 0.35, rand(-0.2, 0.2), rand(-0.05, 0.2), rand(-0.2, 0.2), rand(0.055, 0.1), 0.26, Math.random() < 0.5 ? C_FLAME_GOLD : C_GOLD_LIGHT, 0, 0.94);
        } else if (p.kind === 'bat') {
          this.emitParticle(p.x + rand(-0.05, 0.05), p.y + rand(-0.05, 0.05), p.z + rand(-0.05, 0.05), rand(-0.1, 0.1), rand(-0.2, 0.05), rand(-0.1, 0.1), rand(0.06, 0.1), 0.32, C_INK, 0, 0.95);
        } else {
          const c = p.colorKind === 'tar' ? C_TAR : p.colorKind === 'miasma' ? C_SCARLET : C_CRIMSON;
          this.emitParticle(p.x + rand(-0.06, 0.06), p.y + rand(-0.06, 0.06), p.z + rand(-0.06, 0.06), rand(-0.2, 0.2), rand(0.05, 0.35), rand(-0.2, 0.2), rand(0.08, 0.14), 0.34, c, 0.4, 0.94);
        }
      }
      view.lastX = p.x;
      view.lastY = p.y;
      view.lastZ = p.z;
    }
    for (const [id, view] of this.projViews) {
      if (seen.has(id)) continue;
      this.releaseProjectileView(id, view);
    }
  }

  private releaseProjectileView(id: number, view: ProjectileView): void {
    view.group.visible = false;
    const pool = this.projPools[view.poolKey] ?? (this.projPools[view.poolKey] = []);
    if (pool.length < 24) pool.push(view);
    else this.scene.remove(view.group);
    this.projViews.delete(id);
  }

  clearProjectiles(): void {
    for (const [id, view] of this.projViews) {
      this.releaseProjectileView(id, view);
    }
  }

  /* ================================================================ */
  /* Continuous beams (Crimson Ray / Eclipse Ray / Prism of Ruin)      */
  /* ================================================================ */

  /**
   * Drive every pooled beam strand from the live tower states. Only reads
   * `id, x, z, dead` from enemies, so showcase code can pass lightweight fakes.
   */
  syncBeams(towers: TowerState[], enemies: EnemyState[], time: number): void {
    const emap = this.enemyScratch;
    emap.clear();
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e && !e.dead) emap.set(e.id, e);
    }
    this.beamUsed = 0;
    this.beamVeilUsed = 0;
    this.beamSigilUsed = 0;
    this.beamSegCount = 0;
    // Frame delta for drifting motes (clamped against pauses, tab stalls and time resets).
    const dt = this.lastBeamTime < 0 || time < this.lastBeamTime ? 0 : Math.min(0.1, time - this.lastBeamTime);
    this.lastBeamTime = time;
    // Camera right vector (for the camera-facing Eclipse veil ribbons).
    const cam = this.engine.camera;
    cam.updateMatrixWorld();
    this.camRight.setFromMatrixColumn(cam.matrixWorld, 0).normalize();

    for (let ti = 0; ti < towers.length; ti++) {
      const t = towers[ti];
      if (!t || t.type !== 'beam' || !t.beamActive) continue;
      const branch: TowerBranch | null = t.branch ?? null;
      const def = getTowerLevelDef('beam', t.level ?? 1, branch);
      // `beamHeat` ramps up to the branch's rampMax (0.8–1.5), so normalise per branch into 0..1.
      const rawHeat = t.beamHeat ?? 0;
      const heat = clamp01(rawHeat / Math.max(0.3, def.rampMax ?? 1));
      const range = def.range ?? 5.5;
      const beamWidth = def.beamWidth ?? 0.26;
      // Emitter height at the lens: hovers in the 1.95..2.09 band, varied by tower id.
      const oy = 1.95 + ((hashString(t.id) % 15) * 0.01);
      const ids = t.beamTargetIds ?? [];
      const aimX = t.aimX ?? t.x;
      const aimZ = t.aimZ ?? t.z;

      if (branch === 'A') {
        // Eclipse Ray: translucent lavender → rose-gold veil of light with a thin pale-gold centre line & solar runes.
        let dx = 0;
        let dz = 0;
        let hasDir = false;
        if (t.aimActive) {
          const ax = aimX - t.x;
          const az = aimZ - t.z;
          const l = Math.hypot(ax, az);
          if (l > 0.02) {
            dx = ax / l;
            dz = az / l;
            hasDir = true;
          }
        }
        if (!hasDir) {
          for (let k = 0; k < ids.length; k++) {
            const e = emap.get(ids[k]);
            if (!e) continue;
            const ax = e.x - t.x;
            const az = e.z - t.z;
            const l = Math.hypot(ax, az);
            if (l < 0.03) continue;
            dx = ax / l;
            dz = az / l;
            hasDir = true;
            break;
          }
        }
        if (!hasDir) continue;
        const len = range * 1.3;
        const breathe = Math.sin(time * 2.3 + oy * 9.0);
        // Widest & most majestic: a feathered 0.6–0.84u ribbon (heat widens it gently) + a thin bright centre line.
        const veilW = (0.9 + heat * 0.3) * (0.98 + 0.02 * breathe);
        const lineR = (0.046 + heat * 0.03) * (1 + 0.05 * Math.sin(time * 29 + oy * 13));
        const seed = 1.31 + ti * 2.17;
        this.useBeamVeil(t.x, oy, t.z, dx, dz, len, veilW, heat, LOOK_ECLIPSE_VEIL, time, seed, true);
        this.useBeamStrand(t.x, oy, t.z, dx, dz, len, lineR, heat, LOOK_ECLIPSE_LINE, time, seed + 4.1, false);
        this.useBeamSigil(t.x, oy, t.z, 1.4 + heat * 0.6, time, C_SIGIL_GOLD, C_SIGIL_LAVENDER, 1.08, ti * 1.7 + 0.4, 0.7 + heat);
      } else if (branch === 'B') {
        // Prism of Ruin: up to three slim strands — rose-pink, teal-cyan, violet — with delicate crisscross sparkle.
        let made = 0;
        for (let k = 0; k < ids.length && made < 3; k++) {
          const e = emap.get(ids[k]);
          if (!e) continue;
          const ax = e.x - t.x;
          const az = e.z - t.z;
          const l = Math.hypot(ax, az);
          if (l < 0.03) continue;
          const r = Math.max(0.08, beamWidth * 0.42) * (0.86 + heat * 0.32 + 0.03 * Math.sin(time * 21 + made * 2.3));
          this.useBeamStrand(t.x, oy, t.z, ax / l, az / l, l, r, heat, LOOK_PRISM[made % 3], time, 2.6 + ti * 1.37 + made * 3.1, true);
          made++;
        }
        if (made === 0 && t.aimActive) {
          const ax = aimX - t.x;
          const az = aimZ - t.z;
          const l = Math.hypot(ax, az);
          if (l > 0.05) {
            const r = Math.max(0.08, beamWidth * 0.42) * (0.86 + heat * 0.32);
            this.useBeamStrand(t.x, oy, t.z, ax / l, az / l, l, r, heat, LOOK_PRISM[0], time, 2.6 + ti * 1.37, true);
            made = 1;
          }
        }
        if (made > 0) {
          const hue = hashString(t.id) % 3;
          this.useBeamSigil(t.x, oy, t.z, 1.2 + heat * 0.46, time, SIGIL_PRISM_COLOR[hue], SIGIL_PRISM_ACC[hue], 1.0, ti * 1.3 + 0.8, 0.8 + heat * 0.9);
        }
      } else {
        // Base Crimson Ray: slim rose-magenta strand with violet inner shimmer and rose-gold runes.
        let dx = 0;
        let dz = 0;
        let len = 0;
        let hasDir = false;
        for (let k = 0; k < ids.length; k++) {
          const e = emap.get(ids[k]);
          if (!e) continue;
          const ax = e.x - t.x;
          const az = e.z - t.z;
          const l = Math.hypot(ax, az);
          if (l < 0.03) continue;
          dx = ax / l;
          dz = az / l;
          len = l;
          hasDir = true;
          break;
        }
        if (!hasDir && t.aimActive) {
          const ax = aimX - t.x;
          const az = aimZ - t.z;
          const l = Math.hypot(ax, az);
          if (l > 0.05) {
            dx = ax / l;
            dz = az / l;
            len = l;
            hasDir = true;
          }
        }
        if (!hasDir) continue;
        const lvl = t.level ?? 1;
        const r = Math.max(0.09, beamWidth * 0.42) * (0.86 + heat * 0.34 + 0.035 * Math.sin(time * 19 + ti * 5.1)) * (lvl >= 2 ? 1.05 : 1);
        this.useBeamStrand(t.x, oy, t.z, dx, dz, len, r, heat, LOOK_CRIMSON, time, 0.77 + ti * 2.71, true);
        this.useBeamSigil(t.x, oy, t.z, 1.25 + heat * 0.5, time, C_SIGIL_ROSE, C_SIGIL_VIOLET, 1.0, ti * 1.4 + 0.2, 0.75 + heat * 0.85);
      }
    }

    // Hide unused pooled strands / veils; unused sigils are flagged off and fade out in updateBeamSigils().
    for (let i = this.beamUsed; i < this.beamStrands.length; i++) {
      const s = this.beamStrands[i];
      if (s.active) {
        s.active = false;
        s.mesh.visible = false;
      }
    }
    for (let i = this.beamVeilUsed; i < this.beamVeils.length; i++) {
      const v = this.beamVeils[i];
      if (v.active) {
        v.active = false;
        v.mesh.visible = false;
      }
    }
    for (let i = 0; i < this.beamSigils.length; i++) this.beamSigils[i].active = i < this.beamSigilUsed;

    // Sparse drifting arcane motes (low rate, pooled particles) instead of heavy hit flashes.
    if (dt > 0 && this.beamSegCount > 0) {
      const rate = Math.min(18, this.beamSegCount * 3.4);
      this.beamMoteAcc += dt * rate;
      let guard = 0;
      while (this.beamMoteAcc >= 1 && guard < 6) {
        this.beamMoteAcc -= 1;
        guard++;
        const seg = this.beamSegs[Math.floor(Math.random() * this.beamSegCount)];
        const s = rand(0.16, 0.94);
        const px = seg.ox + (seg.ex - seg.ox) * s;
        const py = seg.oy + (seg.ey - seg.oy) * s;
        const pz = seg.oz + (seg.ez - seg.oz) * s;
        const a = Math.random() * Math.PI * 2;
        const rr = rand(0.05, 0.26);
        this.emitParticle(
          px + Math.cos(a) * rr,
          py + rand(-0.18, 0.3),
          pz + Math.sin(a) * rr,
          rand(-0.3, 0.3) + Math.cos(a) * 0.16,
          rand(0.25, 0.8),
          rand(-0.3, 0.3) + Math.sin(a) * 0.16,
          rand(0.04, 0.085),
          rand(0.5, 1.05),
          seg.mote,
          0.2,
          0.985,
        );
      }
      if (this.beamMoteAcc > 2.5) this.beamMoteAcc = 2.5;
    } else if (this.beamSegCount === 0) {
      this.beamMoteAcc = 0;
    }
  }

  /** Shared arcane-look setup for pooled beam tubes, veils, pillars and comet tails. */
  private configureBeamMat(mat: THREE.ShaderMaterial, look: BeamLook, heat: number, opacity: number, time: number, seed: number): void {
    const u = mat.uniforms;
    u.uTime.value = time;
    u.uHeat.value = heat;
    u.uOpacity.value = opacity;
    u.uIntensity.value = look.intensity * (0.86 + heat * 0.22);
    u.uSeed.value = seed;
    u.uSpeed.value = look.speed;
    u.uGlyph.value = look.glyph;
    u.uSparkle.value = look.sparkle;
    u.uColor.value.copy(look.color);
    u.uCore.value.copy(look.core);
    u.uAccent.value.copy(look.accent);
  }

  private useBeamStrand(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dz: number,
    len: number,
    radius: number,
    heat: number,
    look: BeamLook,
    time: number,
    seed: number,
    primary: boolean,
  ): void {
    if (this.beamUsed >= this.beamStrands.length || len <= 0.01) return;
    const s = this.beamStrands[this.beamUsed++];
    // End point hovers at enemy chest height with a breath of bob.
    const ey = 0.72 + 0.06 * Math.sin(time * 2.1 + seed);
    this.tmpA.set(dx * len, ey - oy, dz * len);
    const dist = this.tmpA.length() || 0.001;
    this.tmpA.multiplyScalar(1 / dist);
    this.tmpQ.setFromUnitVectors(UNIT_Z, this.tmpA);
    // Gentle breathing shimmer instead of harsh laser flicker.
    const flick = 1 + 0.045 * Math.sin(time * 19 + seed * 9.7) + 0.02 * Math.sin(time * 37 + seed * 3.3);
    s.mesh.position.set(ox, oy, oz);
    s.mesh.quaternion.copy(this.tmpQ);
    s.mesh.scale.set(radius * flick, radius * flick, dist);
    s.mesh.visible = true;
    s.active = true;
    this.configureBeamMat(s.mat, look, heat, look.opacity, time, seed);
    if (primary && this.beamSegCount < this.beamSegs.length) {
      const seg = this.beamSegs[this.beamSegCount++];
      seg.ox = ox;
      seg.oy = oy;
      seg.oz = oz;
      seg.ex = ox + dx * len;
      seg.ey = ey;
      seg.ez = oz + dz * len;
      seg.mote = look.mote;
    }
  }

  /** Camera-facing translucent ribbon (Eclipse Ray veil). */
  private useBeamVeil(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dz: number,
    len: number,
    width: number,
    heat: number,
    look: BeamLook,
    time: number,
    seed: number,
    primary: boolean,
  ): void {
    if (this.beamVeilUsed >= this.beamVeils.length || len <= 0.01) return;
    const v = this.beamVeils[this.beamVeilUsed++];
    const ey = 0.72 + 0.06 * Math.sin(time * 2.1 + seed);
    const fx = dx * len;
    const fy = ey - oy;
    const fz = dz * len;
    const dist = Math.sqrt(fx * fx + fy * fy + fz * fz) || 0.001;
    this.tmpA.set(fx / dist, fy / dist, fz / dist); // forward
    // Screen-right projected perpendicular to the beam → the ribbon always faces the camera.
    const d = this.camRight.dot(this.tmpA);
    this.tmpU.set(this.camRight.x - this.tmpA.x * d, this.camRight.y - this.tmpA.y * d, this.camRight.z - this.tmpA.z * d);
    if (this.tmpU.lengthSq() < 1e-6) this.tmpU.set(1, 0, 0);
    else this.tmpU.normalize();
    this.tmpV.crossVectors(this.tmpA, this.tmpU).normalize();
    this.tmpM4.makeBasis(this.tmpU, this.tmpV, this.tmpA);
    v.mesh.quaternion.setFromRotationMatrix(this.tmpM4);
    const breathe = 1 + 0.035 * Math.sin(time * 2.3 + seed * 5.1);
    v.mesh.position.set(ox, oy, oz);
    v.mesh.scale.set(width * breathe, 1, dist);
    v.mesh.visible = true;
    v.active = true;
    this.configureBeamMat(v.mat, look, heat, look.opacity, time, seed);
    if (primary && this.beamSegCount < this.beamSegs.length) {
      const seg = this.beamSegs[this.beamSegCount++];
      seg.ox = ox;
      seg.oy = oy;
      seg.oz = oz;
      seg.ex = ox + dx * len;
      seg.ey = ey;
      seg.ez = oz + dz * len;
      seg.mote = look.mote;
    }
  }

  /** Pooled rotating magic circle framing a firing beam tower's lens (ground-flat, scaled by heat). */
  private useBeamSigil(
    ox: number,
    oy: number,
    oz: number,
    size: number,
    time: number,
    color: THREE.Color,
    accent: THREE.Color,
    intensity: number,
    seed: number,
    spin: number,
  ): void {
    if (this.beamSigilUsed >= this.beamSigils.length) return;
    const s = this.beamSigils[this.beamSigilUsed++];
    s.active = true;
    const u = s.mat.uniforms;
    u.uColor.value.copy(color);
    u.uAccent.value.copy(accent);
    u.uIntensity.value = intensity;
    u.uSpin.value = spin;
    u.uSeed.value = seed;
    const pulse = 1 + 0.05 * Math.sin(time * 3.3 + seed * 4.0);
    s.mesh.position.set(ox, oy - 0.03, oz);
    s.mesh.rotation.y = seed * 1.3 + time * 0.35;
    s.mesh.scale.set(size * pulse, 1, size * pulse);
  }

  /* ================================================================ */
  /* Lightning arcs                                                    */
  /* ================================================================ */

  private spawnArc(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    life: number,
    width: number,
    jag: number,
    color: THREE.Color,
    core: THREE.Color,
    intensity: number,
  ): void {
    if (this.arcs.length === 0) return;
    const a = this.arcs[this.arcCursor];
    this.arcCursor = (this.arcCursor + 1) % this.arcs.length;
    a.active = true;
    a.age = 0;
    a.life = life;
    a.ax = ax;
    a.ay = ay;
    a.az = az;
    a.bx = bx;
    a.by = by;
    a.bz = bz;
    a.width = width;
    a.jag = jag;
    a.seed = Math.random() * 100;
    a.lastStep = 0;
    a.mesh.visible = true;
    const u = a.mat.uniforms;
    u.uColor.value.copy(color);
    u.uCore.value.copy(core);
    u.uIntensity.value = intensity;
    u.uOpacity.value = 1;
    u.uTime.value = this.clock;
    this.rebuildArc(a, 0);
  }

  /** Rebuild the camera-facing jagged ribbon for one arc. Allocation-free. */
  private rebuildArc(a: ArcView, step: number): void {
    const segs = ARC_SEGMENTS;
    const cam = this.engine.camera;
    cam.updateMatrixWorld();
    const right = this.tmpRight.setFromMatrixColumn(cam.matrixWorld, 0).normalize();
    const dx = a.bx - a.ax;
    const dy = a.by - a.ay;
    const dz = a.bz - a.az;
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 0.001;
    const tx = dx / len;
    const ty = dy / len;
    const tz = dz / len;
    // Screen-horizontal perpendicular to the arc, then the in-plane perpendicular.
    const dotR = right.x * tx + right.y * ty + right.z * tz;
    const ux = right.x - tx * dotR;
    const uy = right.y - ty * dotR;
    const uz = right.z - tz * dotR;
    const ul = Math.sqrt(ux * ux + uy * uy + uz * uz);
    if (ul > 1e-4) {
      this.tmpU.set(ux / ul, uy / ul, uz / ul);
    } else {
      // Arc runs along the camera-right axis: fall back to a perpendicular of the tangent.
      this.tmpU.crossVectors(this.tmpA.set(tx, ty, tz), UP);
      if (this.tmpU.lengthSq() < 1e-5) this.tmpU.set(1, 0, 0);
      else this.tmpU.normalize();
    }
    this.tmpV.crossVectors(this.tmpA.set(tx, ty, tz), this.tmpU).normalize();
    const vx = this.tmpV.x;
    const vy = this.tmpV.y;
    const vz = this.tmpV.z;
    const amp = a.jag * len + 0.025;
    const seed = a.seed + step * 17.31;
    const arr = a.positions;
    for (let i = 0; i <= segs; i++) {
      const s = i / segs;
      const env = Math.sin(s * Math.PI);
      const envW = Math.pow(env, 0.65);
      const offU = (hashJitter(i, seed) * 2 - 1) * amp * env;
      const offV = (hashJitter(i + 37, seed * 1.7) * 2 - 1) * amp * env * 0.78;
      const px = a.ax + tx * len * s + this.tmpU.x * offU + vx * offV;
      const py = a.ay + ty * len * s + this.tmpU.y * offU + vy * offV;
      const pz = a.az + tz * len * s + this.tmpU.z * offU + vz * offV;
      const w = a.width * (0.6 + 0.4 * envW) * (0.8 + 0.4 * hashJitter(i + 91, seed));
      const o = i * 6;
      arr[o] = px - right.x * w;
      arr[o + 1] = py - right.y * w;
      arr[o + 2] = pz - right.z * w;
      arr[o + 3] = px + right.x * w;
      arr[o + 4] = py + right.y * w;
      arr[o + 5] = pz + right.z * w;
    }
    a.posAttr.needsUpdate = true;
  }

  private updateArcs(dt: number): void {
    for (let i = 0; i < this.arcs.length; i++) {
      const a = this.arcs[i];
      if (!a.active) continue;
      a.age += dt;
      if (a.age >= a.life) {
        a.active = false;
        a.mesh.visible = false;
        continue;
      }
      const f = a.age / a.life;
      // Re-jag ~30 times per second so the bolt crackles.
      const step = Math.floor(a.age / 0.032);
      if (step !== a.lastStep) {
        a.lastStep = step;
        this.rebuildArc(a, step);
      }
      a.mat.uniforms.uTime.value = this.clock;
      a.mat.uniforms.uOpacity.value = (1 - f * f) * (0.8 + 0.2 * Math.sin(a.age * 95 + a.seed));
    }
  }

  /* ================================================================ */
  /* Pooled secondary effect helpers                                   */
  /* ================================================================ */

  private spawnPointFlash(x: number, y: number, z: number, color: THREE.Color, size: number, life: number): void {
    const f = this.flashes[this.flashCursor];
    this.flashCursor = (this.flashCursor + 1) % this.flashes.length;
    f.active = true;
    f.age = 0;
    f.life = Math.max(0.04, life);
    f.size = size;
    f.mesh.position.set(x, y, z);
    f.mesh.scale.setScalar(size * 0.3);
    f.mesh.visible = true;
    f.mat.color.copy(color);
    f.mat.opacity = 1;
  }

  private updateFlashes(dt: number): void {
    for (const f of this.flashes) {
      if (!f.active) continue;
      f.age += dt;
      const fr = f.age / f.life;
      if (fr >= 1) {
        f.active = false;
        f.mesh.visible = false;
        continue;
      }
      const e = 1 - Math.pow(1 - fr, 2.4);
      f.mesh.scale.setScalar(f.size * (0.35 + 0.9 * e));
      f.mat.opacity = Math.pow(1 - fr, 2.0) * 0.95;
    }
  }

  private spawnBubbleFlash(x: number, z: number, pop: boolean, life: number): void {
    const b = this.bubbles[this.bubbleCursor];
    this.bubbleCursor = (this.bubbleCursor + 1) % this.bubbles.length;
    b.active = true;
    b.age = 0;
    b.life = life;
    b.pop = pop;
    b.mesh.position.set(x, 0.88, z);
    b.mesh.visible = true;
    b.mat.uniforms.uTime.value = this.clock;
    b.mat.uniforms.uOpacity.value = 1;
  }

  private updateBubbles(dt: number): void {
    for (const b of this.bubbles) {
      if (!b.active) continue;
      b.age += dt;
      const f = b.age / b.life;
      if (f >= 1) {
        b.active = false;
        b.mesh.visible = false;
        continue;
      }
      const e = 1 - Math.pow(1 - f, 2.2);
      if (b.pop) {
        b.mesh.scale.setScalar(0.95 + 0.8 * e);
        b.mat.uniforms.uOpacity.value = Math.pow(1 - f, 1.4) * 1.15;
      } else {
        b.mesh.scale.setScalar(1.65 - 0.82 * e);
        b.mat.uniforms.uOpacity.value = Math.pow(Math.sin(Math.PI * f), 0.7) * 0.9;
      }
      b.mesh.rotation.y = this.clock * 0.9;
      b.mat.uniforms.uTime.value = this.clock;
    }
  }

  private updateFlames(dt: number): void {
    for (const f of this.flames) {
      if (!f.active) continue;
      f.age += dt;
      const fr = f.age / f.life;
      if (fr >= 1) {
        f.active = false;
        f.mesh.visible = false;
        continue;
      }
      const e = 1 - Math.pow(1 - fr, 2);
      const w = 0.7 + 0.4 * e;
      f.mesh.scale.set(f.rad * w, f.rad * w, f.len * (0.82 + 0.26 * e));
      const env = fr < 0.16 ? fr / 0.16 : Math.pow(1 - (fr - 0.16) / 0.84, 1.25);
      f.mat.uniforms.uOpacity.value = env;
      f.mat.uniforms.uTime.value = this.clock;
    }
  }

  private updateNovas(dt: number): void {
    for (const n of this.novas) {
      if (!n.active) continue;
      n.age += dt;
      const fr = n.age / n.life;
      if (fr >= 1) {
        n.active = false;
        n.mesh.visible = false;
        continue;
      }
      const e = 1 - Math.pow(1 - fr, 2.4);
      n.mat.uniforms.uProgress.value = 0.04 + 0.92 * e;
      n.mat.uniforms.uOpacity.value = 1 - smooth01(0.62, 1, fr) * 0.92;
      n.mat.uniforms.uTime.value = this.clock;
    }
  }

  private updateSigils(dt: number): void {
    for (const s of this.sigils) {
      if (!s.active) continue;
      s.age += dt;
      const fr = s.age / s.life;
      if (fr >= 1) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      const e = 1 - Math.pow(1 - fr, 2);
      const sc = s.base * (0.58 + 0.5 * e);
      s.mesh.scale.set(sc, 1, sc);
      s.mesh.rotation.y = fr * 0.85;
      s.mat.uniforms.uOpacity.value = smooth01(0, 0.16, fr) * (1 - smooth01(0.6, 1, fr));
      s.mat.uniforms.uTime.value = this.clock;
    }
  }

  /* ================================================================ */
  /* V2 pooled systems: emitter sigils, pillars, comets, rune circles,  */
  /* scorch marks, bat swarms                                          */
  /* ================================================================ */

  private updateBeamSigils(dt: number): void {
    for (const s of this.beamSigils) {
      if (s.active) {
        s.level = Math.min(1, s.level + dt * 6);
      } else {
        if (s.level <= 0) {
          if (s.mesh.visible) s.mesh.visible = false;
          continue;
        }
        s.level = Math.max(0, s.level - dt * 3.6);
      }
      s.mesh.visible = true;
      const u = s.mat.uniforms;
      u.uTime.value = this.clock;
      const seed = u.uSeed.value as number;
      u.uOpacity.value = s.level * (0.84 + 0.16 * Math.sin(this.clock * 3.4 + seed * 6.0));
    }
  }

  /** Spawn a vertical light / fire pillar (pooled arcane tube oriented along +Y). */
  private spawnPillar(
    x: number,
    z: number,
    radius: number,
    height: number,
    delay: number,
    life: number,
    body: THREE.Color,
    core: THREE.Color,
    accent: THREE.Color,
    intensity: number,
    glyph: number,
  ): void {
    const p = this.pillars[this.pillarCursor];
    this.pillarCursor = (this.pillarCursor + 1) % this.pillars.length;
    p.active = true;
    p.age = 0;
    p.life = Math.max(0.1, life);
    p.delay = Math.max(0, delay);
    p.x = x;
    p.z = z;
    p.r = radius;
    p.h = height;
    p.seed = Math.random() * 10;
    p.mesh.visible = false;
    const u = p.mat.uniforms;
    u.uColor.value.copy(body);
    u.uCore.value.copy(core);
    u.uAccent.value.copy(accent);
    u.uIntensity.value = intensity;
    u.uHeat.value = 0.75;
    u.uSeed.value = p.seed;
    u.uSpeed.value = 1.3;
    u.uGlyph.value = glyph;
    u.uSparkle.value = 0.35;
    u.uOpacity.value = 0;
  }

  private updatePillars(dt: number): void {
    for (const p of this.pillars) {
      if (!p.active) continue;
      p.age += dt;
      if (p.age < p.delay) continue;
      const f = (p.age - p.delay) / p.life;
      if (f >= 1) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      const grow = 1 - Math.pow(1 - Math.min(1, f / 0.22), 2);
      const fade = 1 - smooth01(0.45, 1, f);
      const h = p.h * (0.25 + 0.75 * grow);
      const w = p.r * (0.72 + 0.5 * grow) * (0.88 + 0.12 * Math.sin(this.clock * 24 + p.seed));
      p.mesh.visible = true;
      p.mesh.position.set(p.x, 0.06, p.z);
      p.mesh.quaternion.copy(UP_Q);
      p.mesh.scale.set(w, w, h);
      const u = p.mat.uniforms;
      u.uTime.value = this.clock;
      u.uOpacity.value = fade;
    }
  }

  private updateComets(dt: number): void {
    for (const c of this.comets) {
      if (!c.active) continue;
      c.age += dt;
      const f = c.age / c.life;
      if (f >= 1) {
        c.active = false;
        c.tail.visible = false;
        c.head.visible = false;
        this.meteorImpact(c.tx, c.tz, c.radius);
        continue;
      }
      const e = f * f; // accelerating fall
      const px = c.sx + (c.tx - c.sx) * e;
      const py = c.sy + (c.ty - c.sy) * e;
      const pz = c.sz + (c.tz - c.sz) * e;
      // Direction of travel (start → target), normalised.
      const tx = c.tx - c.sx;
      const ty = c.ty - c.sy;
      const tz = c.tz - c.sz;
      const tl = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1;
      this.tmpA.set(tx / tl, ty / tl, tz / tl);
      // Tail tube extends backwards along -travel.
      this.tmpU.set(-this.tmpA.x, -this.tmpA.y, -this.tmpA.z);
      this.tmpQ.setFromUnitVectors(UNIT_Z, this.tmpU);
      const appear = Math.min(1, f / 0.12);
      c.tail.visible = true;
      c.head.visible = true;
      c.tail.position.set(px, py, pz);
      c.tail.quaternion.copy(this.tmpQ);
      const tr = (0.22 + 0.14 * e + 0.03 * Math.sin(c.age * 42)) * (0.6 + 0.4 * appear);
      c.tail.scale.set(tr, tr, 3.2 + 2.8 * e);
      const tu = c.tailMat.uniforms;
      tu.uTime.value = this.clock;
      tu.uOpacity.value = appear;
      c.head.position.set(px, py, pz);
      c.head.scale.setScalar((1.0 + 0.9 * e) * (0.65 + 0.35 * appear));
      c.headMat.opacity = 0.85 * appear;
      // Ember / crimson trail along the fall path.
      c.trailAcc += dt;
      while (c.trailAcc >= 0.016) {
        c.trailAcc -= 0.016;
        const back = rand(0.25, 1.1 + 3.0 * e);
        const spread = 0.25 + 0.55 * e;
        this.emitParticle(
          px - this.tmpA.x * back + rand(-spread, spread) * 0.45,
          py - this.tmpA.y * back + rand(-0.1, 0.35) * spread,
          pz - this.tmpA.z * back + rand(-spread, spread) * 0.45,
          rand(-0.6, 0.6),
          rand(-0.3, 0.8),
          rand(-0.6, 0.6),
          rand(0.1, 0.26) * (0.6 + 0.5 * e),
          rand(0.35, 0.75),
          Math.random() < 0.45 ? C_FLAME_GOLD : Math.random() < 0.5 ? C_ORANGE : C_CRIMSON_HOT,
          -0.6,
          0.94,
        );
      }
    }
  }

  /** Crimson Meteor impact: double shockwave, fire pillars, ember fountain, scorch ring + brief flash (never white-out). */
  private meteorImpact(x: number, z: number, radius: number): void {
    const rr = Math.max(1.2, radius);
    this.spawnPointFlash(x, 0.85, z, C_FLAME_GOLD, rr * 0.95, 0.34);
    this.spawnPointFlash(x, 1.2, z, C_CRIMSON_WHITE, rr * 0.58, 0.5);
    this.spawnNova(x, z, rr * 1.02, 1.0, 0.4, 0.12, 1.0, 0.86, 0.6, 0.95);
    // Double expanding shockwave rings + two inner sonic rings.
    this.spawnRing(x, z, 0.3, rr * 1.18, C_ORANGE, 0.64, 0.1);
    this.spawnRing(x, z, 0.25, rr * 1.02, C_CRIMSON, 0.8, 0.104);
    this.spawnRing(x, z, 0.15, rr * 0.62, C_FLAME_GOLD, 0.5, 0.11);
    this.spawnRing(x, z, 0.1, rr * 0.36, C_WHITE_HOT, 0.36, 0.114);
    this.spawnScorch(x, z, rr * (0.95 + Math.random() * 0.1), 3.4, 0.62, col(0.03, 0.015, 0.02));
    // Ring of fire pillars around the crater.
    const nP = 7;
    for (let i = 0; i < nP; i++) {
      const a = (i / nP) * Math.PI * 2 + rand(-0.25, 0.25);
      const pr = rr * rand(0.28, 0.78);
      this.spawnPillar(x + Math.cos(a) * pr, z + Math.sin(a) * pr, rand(0.34, 0.56), rand(3.2, 5.2), rand(0, 0.14), rand(0.55, 0.85), PILLAR_FIRE_BODY, PILLAR_FIRE_CORE, PILLAR_FIRE_ACC, 1.35, 0.35);
    }
    // Ember fountain + radial sparks + smoke.
    this.emitBurst(x, 0.35, z, { count: 40, colors: [C_ORANGE, C_EMBER, C_CRIMSON_HOT, C_FLAME_GOLD, C_CRIMSON, C_FLAME_GOLD], speedMin: 3.4, speedMax: 8.6, sizeMin: 0.07, sizeMax: 0.19, lifeMin: 0.6, lifeMax: 1.35, gravity: -7.5, drag: 0.985, upBias: 3.2, spread: 0.22, radius: rr * 0.35 });
    this.emitBurst(x, 0.4, z, { count: 26, colors: [C_CRIMSON, C_ORANGE, C_CRIMSON_HOT, C_FLAME_GOLD], speedMin: 2.6, speedMax: 6.2, sizeMin: 0.06, sizeMax: 0.15, lifeMin: 0.45, lifeMax: 1.0, gravity: -6.2, drag: 0.982, upBias: 0.9, spread: 0.5, radius: rr * 0.4 });
    this.risingMotes(x, z, rr * 0.85, C_FLAME_GOLD, 16);
    this.risingMotes(x, z, rr * 0.55, C_ORANGE, 12);
    this.emitBurst(x, 0.25, z, { count: 14, colors: [C_DUST, C_SMOKE, C_INK, C_AMBER_SPARK], speedMin: 1.4, speedMax: 3.8, sizeMin: 0.14, sizeMax: 0.3, lifeMin: 0.6, lifeMax: 1.2, gravity: 0.3, drag: 0.965, upBias: 0.6, spread: 0.2, radius: rr * 0.55 });
  }

  private spawnRuneCircle(
    x: number,
    z: number,
    color: THREE.Color,
    accent: THREE.Color,
    fromSize: number,
    toSize: number,
    life: number,
    y = 0.12,
    intensity = 1.0,
    spin = 1.0,
  ): void {
    const c = this.runeCircles[this.runeCursor];
    this.runeCursor = (this.runeCursor + 1) % this.runeCircles.length;
    c.active = true;
    c.age = 0;
    c.life = Math.max(0.1, life);
    c.sizeFrom = fromSize;
    c.sizeTo = toSize;
    c.spin = spin;
    c.seed = Math.random() * 6.28;
    c.mesh.position.set(x, y, z);
    c.mesh.scale.set(fromSize, 1, fromSize);
    c.mesh.rotation.y = c.seed;
    c.mesh.visible = true;
    const u = c.mat.uniforms;
    u.uColor.value.copy(color);
    u.uAccent.value.copy(accent);
    u.uIntensity.value = intensity;
    u.uSpin.value = spin;
    u.uSeed.value = c.seed;
    u.uOpacity.value = 0;
    u.uTime.value = this.clock;
  }

  private updateRuneCircles(dt: number): void {
    for (const c of this.runeCircles) {
      if (!c.active) continue;
      c.age += dt;
      const f = c.age / c.life;
      if (f >= 1) {
        c.active = false;
        c.mesh.visible = false;
        continue;
      }
      const e = 1 - Math.pow(1 - f, 2.2);
      const size = c.sizeFrom + (c.sizeTo - c.sizeFrom) * e;
      c.mesh.scale.set(size, 1, size);
      c.mesh.rotation.y = c.seed + f * c.spin * 2.4;
      c.mat.uniforms.uOpacity.value = smooth01(0, 0.12, f) * (1 - smooth01(0.58, 1, f)) * 0.95;
      c.mat.uniforms.uTime.value = this.clock;
    }
  }

  /** Dark scorch ring left on the ground (persists briefly after a meteor impact). */
  private spawnScorch(x: number, z: number, radius: number, life: number, opacity: number, color: THREE.Color): void {
    const s = this.scorches[this.scorchCursor];
    this.scorchCursor = (this.scorchCursor + 1) % this.scorches.length;
    s.active = true;
    s.age = 0;
    s.life = Math.max(0.3, life);
    s.opacity = opacity;
    s.mesh.position.set(x, 0.062, z);
    s.mesh.scale.set(radius, 1, radius);
    s.mesh.rotation.y = Math.random() * 6.28;
    s.mat.color.copy(color);
    s.mat.opacity = 0;
    s.mesh.visible = true;
  }

  private updateScorches(dt: number): void {
    for (const s of this.scorches) {
      if (!s.active) continue;
      s.age += dt;
      const f = s.age / s.life;
      if (f >= 1) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      s.mat.opacity = s.opacity * smooth01(0, 0.06, f) * (1 - smooth01(0.42, 1, f));
    }
  }

  /** Pooled nova shockwave disc with explicit outer/core RGB hues (tasteful, non-blinding). */
  private spawnNova(x: number, z: number, radius: number, r0: number, g0: number, b0: number, r1: number, g1: number, b1: number, life: number, y = 0.115): void {
    const n = this.novas[this.novaCursor];
    this.novaCursor = (this.novaCursor + 1) % this.novas.length;
    n.active = true;
    n.age = 0;
    n.life = Math.max(0.2, life);
    n.mesh.position.set(x, y, z);
    const s = (Math.max(0.5, radius) * 2) / 0.94;
    n.mesh.scale.set(s, 1, s);
    n.mesh.visible = true;
    const u = n.mat.uniforms;
    u.uProgress.value = 0.04;
    u.uOpacity.value = 1;
    u.uTime.value = this.clock;
    u.uColor.value.setRGB(r0, g0, b0);
    u.uCore.value.setRGB(r1, g1, b1);
  }

  /* ---- Bat swarm (instanced silhouettes) ---- */

  private allocBat(): BatView {
    let oldest: BatView | null = null;
    let oldestF = -1;
    for (const b of this.bats) {
      if (!b.active) return b;
      const f = b.age / b.life;
      if (f > oldestF) {
        oldestF = f;
        oldest = b;
      }
    }
    // Pool exhausted: recycle the bat closest to expiring.
    return oldest ?? this.bats[0];
  }

  /** Burst of free-flying bats spiralling out of a spell cast. */
  private spawnBatBurst(x: number, z: number, count: number, radius: number): void {
    for (let i = 0; i < count; i++) {
      const b = this.allocBat();
      const a = Math.random() * Math.PI * 2;
      const rr = Math.sqrt(Math.random()) * radius * 0.45;
      const sp = rand(1.6, 4.2);
      const dir = Math.random() < 0.5 ? 1 : -1;
      const tan = a + Math.PI * 0.5 * dir;
      b.active = true;
      b.mode = 0;
      b.zoneId = 0;
      b.cx = x;
      b.cz = z;
      b.x = x + Math.cos(a) * rr;
      b.y = rand(0.4, 1.3);
      b.z = z + Math.sin(a) * rr;
      b.vx = Math.cos(a) * sp * 0.55 + Math.cos(tan) * sp * 0.75;
      b.vz = Math.sin(a) * sp * 0.55 + Math.sin(tan) * sp * 0.75;
      b.vy = rand(0.6, 1.9);
      b.swirl = rand(2.4, 4.4) * dir;
      b.age = 0;
      b.life = rand(0.85, 1.55);
      b.orbitR = 0;
      b.ang = 0;
      b.angVel = 0;
      b.radFreq = 0;
      b.radPhase = 0;
      b.yBase = 0;
      b.yAmp = 0;
      b.phase = Math.random() * 6.28;
      b.size = rand(0.85, 1.35);
      if (Math.random() < 0.5) {
        b.tr = 1.0;
        b.tg = 0.82;
        b.tb = 1.05;
      } else {
        b.tr = 1.05;
        b.tg = 0.78;
        b.tb = 0.86;
      }
    }
  }

  /** One bat that orbits a Carrion Flock zone (wings flapping, radius pulsing inward). */
  private spawnOrbitBat(zone: GroundZoneState, seed: number): void {
    const b = this.allocBat();
    const dir = Math.random() < 0.5 ? 1 : -1;
    b.active = true;
    b.mode = 1;
    b.zoneId = zone.id;
    b.cx = zone.x;
    b.cz = zone.z;
    b.orbitR = rand(0.32, 0.86) * zone.radius;
    b.ang = Math.random() * Math.PI * 2 + seed;
    b.angVel = rand(1.3, 2.4) * dir;
    b.radFreq = rand(2.0, 3.8);
    b.radPhase = Math.random() * 6.28;
    b.yBase = rand(0.55, 1.35);
    b.yAmp = rand(0.2, 0.55);
    b.age = 0;
    b.life = rand(1.5, 2.3);
    b.phase = Math.random() * 6.28;
    b.size = rand(0.72, 1.12);
    b.swirl = 0;
    b.x = zone.x + Math.cos(b.ang) * b.orbitR;
    b.y = b.yBase;
    b.z = zone.z + Math.sin(b.ang) * b.orbitR;
    b.vx = 0;
    b.vy = 0;
    b.vz = 0;
    if (Math.random() < 0.5) {
      b.tr = 0.92;
      b.tg = 0.76;
      b.tb = 1.06;
    } else {
      b.tr = 1.06;
      b.tg = 0.74;
      b.tb = 0.82;
    }
  }

  private updateBats(dt: number): void {
    const mesh = this.batMesh;
    let alive = 0;
    for (let i = 0; i < this.bats.length; i++) {
      const b = this.bats[i];
      if (!b.active) continue;
      b.age += dt;
      if (b.age >= b.life) {
        b.active = false;
        continue;
      }
      b.phase += dt * 17;
      let yaw: number;
      if (b.mode === 0) {
        // Vortex swirl around the cast centre + slight inward pull.
        const rx = b.x - b.cx;
        const rz = b.z - b.cz;
        b.vx += (-rz * b.swirl - rx * 0.7) * dt;
        b.vz += (rx * b.swirl - rz * 0.7) * dt;
        b.vy *= Math.pow(0.97, dt * 60);
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;
        if (b.y < 0.25) {
          b.y = 0.25;
          b.vy = Math.abs(b.vy) * 0.4 + 0.3;
        }
        yaw = Math.atan2(b.vx, b.vz);
      } else {
        b.ang += b.angVel * dt;
        const rr = b.orbitR * (1 + 0.24 * Math.sin(b.age * b.radFreq + b.radPhase));
        b.x = b.cx + Math.cos(b.ang) * rr;
        b.z = b.cz + Math.sin(b.ang) * rr;
        b.y = b.yBase + b.yAmp * Math.sin(b.age * 2.6 + b.phase * 0.3);
        yaw = Math.atan2(-Math.sin(b.ang) * b.angVel, Math.cos(b.ang) * b.angVel);
      }
      const f = b.age / b.life;
      const env = smooth01(0, 0.14, f) * (1 - smooth01(0.72, 1, f));
      const grow = 0.72 + 0.28 * smooth01(0, 0.25, f);
      const s = b.size * env * grow;
      if (s <= 0.01) continue;
      const flap = Math.sin(b.phase);
      this.dummy.position.set(b.x, b.y, b.z);
      this.dummy.rotation.set(0, yaw, flap * 0.42);
      this.dummy.scale.set(s * (0.8 + 0.2 * Math.abs(flap)), s, s);
      this.dummy.updateMatrix();
      mesh.setMatrixAt(alive, this.dummy.matrix);
      this.tintScratch.setRGB(b.tr, b.tg, b.tb);
      mesh.setColorAt(alive, this.tintScratch);
      alive++;
    }
    mesh.count = alive;
    mesh.visible = alive > 0;
    if (alive > 0) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  /* ================================================================ */
  /* Zones (Blood Mist / Boiling Miasma / Carrion Flock)               */
  /* ================================================================ */

  syncZones(zones: GroundZoneState[], time: number): void {
    const seen = new Set<number>();
    for (const z of zones) {
      seen.add(z.id);
      let view = this.zoneViews.get(z.id);
      if (!view) {
        const isMist = z.kind === 'mist';
        const isFlock = z.kind === 'flock';
        // Blood Mist: crimson fog · Boiling Miasma: orange pool · Carrion Flock: violet/crimson bat vortex.
        const mat = isFlock
          ? createFlockVortexMaterial('#8A4DFF', '#FF2A55')
          : createGroundMistMaterial(
              isMist ? '#7A0A24' : '#B32A0C',
              isMist ? '#FF5A7A' : '#FFC44A',
              isMist ? 1.35 : 1.75,
            );
        this.ownedMat.push(mat);
        const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
        this.ownedGeo.push(geo);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.layers.set(1);
        mesh.renderOrder = 4;
        mesh.frustumCulled = false;
        mesh.position.set(z.x, isMist ? 0.075 : isFlock ? 0.079 : 0.068, z.z);
        const d = (isFlock ? 1.22 : isMist ? 1.16 : 1.12) * z.radius * 2;
        mesh.scale.set(d, 1, d);
        this.scene.add(mesh);
        view = { mesh, mat, kind: z.kind, acc: 0, seed: (Math.abs(z.id) % 7) * 0.37 + Math.random() * 0.4 };
        this.zoneViews.set(z.id, view);
      }
      const elapsed = z.duration - z.remaining;
      const fadeIn = Math.min(1, elapsed / 0.38);
      const fadeOut = Math.min(1, z.remaining / 0.65);
      const life = elapsed / Math.max(0.01, z.duration);
      view.mat.uniforms.uTime.value = time + z.id * 0.7;
      view.mat.uniforms.uOpacity.value = Math.max(0, Math.min(fadeIn, fadeOut)) * (0.86 + 0.14 * Math.sin(life * Math.PI));
      if (view.kind === 'flock') {
        // Keep a swirling swarm of bats alive for the whole zone (released every ~0.2s, each lives ~1.5–2.3s).
        view.mat.uniforms.uSeed.value = view.seed;
        while (view.acc + 0.2 <= elapsed && view.acc < z.duration - 0.45) {
          view.acc += 0.2;
          if (z.remaining > 0.25) this.spawnOrbitBat(z, view.seed);
        }
      }
    }
    for (const [id, view] of this.zoneViews) {
      if (seen.has(id)) continue;
      if (view.kind === 'flock') {
        // Let the zone's bats flutter out quickly once the flock disperses.
        for (const b of this.bats) {
          if (b.active && b.zoneId === id) b.life = Math.min(b.life, b.age + 0.28);
        }
      }
      this.scene.remove(view.mesh);
      view.mat.dispose();
      view.mesh.geometry.dispose();
      this.zoneViews.delete(id);
    }
  }

  /* ================================================================ */
  /* Slash ribbons & shockwave rings                                   */
  /* ================================================================ */

  spawnSlash(x: number, z: number, angle: number): void {
    const s = this.slashes[this.slashIndex];
    this.slashIndex = (this.slashIndex + 1) % this.slashes.length;
    s.active = true;
    s.age = 0;
    s.life = 0.62;
    s.mesh.position.set(x, 0.105, z);
    s.mesh.rotation.y = angle;
    s.mat.uniforms.uProgress.value = 0;
    s.mat.uniforms.uOpacity.value = 1;
    s.mat.uniforms.uTime.value = Math.random() * 10;
    s.mesh.visible = true;
  }

  spawnRing(x: number, z: number, fromRadius: number, toRadius: number, color: THREE.Color, life = 0.42, y = 0.1): void {
    const r = this.rings[this.ringIndex];
    this.ringIndex = (this.ringIndex + 1) % this.rings.length;
    r.active = true;
    r.age = 0;
    r.life = life;
    r.fromRadius = fromRadius;
    r.toRadius = toRadius;
    r.mesh.position.set(x, y, z);
    r.mesh.scale.set(fromRadius, 1, fromRadius);
    r.mat.color.copy(color);
    r.mat.opacity = 0.9;
    r.mesh.visible = true;
  }

  /* ================================================================ */
  /* High-level event VFX                                              */
  /* ================================================================ */

  /** Type-flavoured kill burst (silver shards, holy gold, embers, violet arcana, ...). */
  enemyDeath(x: number, z: number, type: string): void {
    if (type === 'seraph') {
      // Apocalyptic golden sunburst: nova disc, rings, radiant pillars, rune circle and a flood of motes.
      this.spawnNova(x, z, 4.8, 1.0, 0.8, 0.42, 1.0, 0.95, 0.8, 1.1, 0.112);
      this.spawnRing(x, z, 0.4, 5.6, C_CREAM, 0.7, 0.1);
      this.spawnRing(x, z, 0.4, 4.9, C_GOLD_LIGHT, 0.9, 0.105);
      this.spawnRing(x, z, 0.3, 3.7, C_ORANGE, 0.72, 0.11);
      this.spawnRing(x, z, 0.25, 2.4, C_GOLD, 0.55, 0.115);
      this.spawnRing(x, z, 0.2, 1.6, C_WHITE, 0.4, 0.12);
      this.spawnRuneCircle(x, z, col(1.0, 0.8, 0.42), col(1.0, 0.95, 0.8), 1.6, 5.2, 1.3, 0.12, 1.15, 1.4);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + 0.3;
        const rr = i === 0 ? 0 : 1.5;
        this.spawnPillar(x + Math.cos(a) * rr, z + Math.sin(a) * rr, i === 0 ? 0.6 : 0.36, i === 0 ? 9.0 : 6.4, i * 0.04, i === 0 ? 1.3 : 1.0, PILLAR_GOLD_BODY, PILLAR_GOLD_CORE, PILLAR_GOLD_ACC, 1.32, 0.9);
      }
      this.spawnPointFlash(x, 1.2, z, C_GOLD_LIGHT, 4.0, 0.5);
      this.spawnPointFlash(x, 2.0, z, C_CREAM, 2.8, 0.75);
      this.risingMotes(x, z, 3.2, C_GOLD, 22);
      this.risingMotes(x, z, 2.6, C_GOLD_LIGHT, 14);
      this.risingMotes(x, z, 2.2, C_CRIMSON, 10);
      this.risingMotes(x, z, 1.8, C_CREAM, 10);
      this.emitBurst(x, 1.0, z, { count: 42, colors: [C_GOLD, C_GOLD_LIGHT, C_CREAM, C_HOLY, C_WHITE, C_ORANGE], speedMin: 2.6, speedMax: 7.4, sizeMin: 0.07, sizeMax: 0.2, lifeMin: 0.5, lifeMax: 1.3, gravity: 1.6, drag: 0.968, upBias: 1.25, spread: 0.95, radius: 0.6 });
      this.emitBurst(x, 0.55, z, { count: 18, colors: [C_INK, C_SMOKE, C_DUST, C_CRIMSON_DEEP], speedMin: 1.6, speedMax: 4.4, sizeMin: 0.12, sizeMax: 0.28, lifeMin: 0.55, lifeMax: 1.2, gravity: -1.5, drag: 0.97, upBias: 1.2, spread: 0.4, radius: 0.5 });
      return;
    }
    if (type === 'crusader') {
      // Miniboss fall: gold + steel shard burst, rings, flashes and rising gold motes.
      this.spawnRing(x, z, 0.3, 2.5, C_GOLD, 0.56, 0.1);
      this.spawnRing(x, z, 0.25, 1.7, C_SILVER, 0.4, 0.105);
      this.spawnRing(x, z, 0.2, 1.1, C_GOLD_LIGHT, 0.32, 0.11);
      this.spawnPointFlash(x, 1.0, z, C_GOLD_LIGHT, 2.2, 0.32);
      this.spawnPointFlash(x, 1.1, z, C_SILVER_GLINT, 1.2, 0.26);
      this.risingMotes(x, z, 1.7, C_GOLD, 14);
      this.risingMotes(x, z, 1.2, C_GOLD_LIGHT, 8);
      this.emitBurst(x, 0.9, z, { count: 20, colors: [C_SILVER, C_STEEL, C_WHITE, C_DUST, C_SILVER], speedMin: 2.2, speedMax: 5.4, sizeMin: 0.06, sizeMax: 0.15, lifeMin: 0.35, lifeMax: 0.8, gravity: -8.5, drag: 0.985, upBias: 1.5, spread: 0.3, radius: 0.16 });
      this.emitBurst(x, 0.95, z, { count: 20, colors: [C_GOLD, C_GOLD_LIGHT, C_HOLY, C_FLAME_GOLD, C_ORANGE], speedMin: 1.8, speedMax: 5.0, sizeMin: 0.06, sizeMax: 0.15, lifeMin: 0.42, lifeMax: 0.95, gravity: 1.4, drag: 0.97, upBias: 1.2, spread: 0.7, radius: 0.25 });
      this.emitBurst(x, 0.5, z, { count: 10, colors: [C_INK, C_DUST, C_CRIMSON_DEEP], speedMin: 1.2, speedMax: 3.0, sizeMin: 0.09, sizeMax: 0.19, lifeMin: 0.4, lifeMax: 0.8, gravity: -7, drag: 0.985, upBias: 1.2, spread: 0.2, radius: 0.2 });
      return;
    }
    if (type === 'knight' || type === 'paladin' || type === 'battering_ram') {
      const heavy = type === 'battering_ram';
      const mid = type === 'paladin';
      // Ink + silver shards
      this.emitBurst(x, 0.6, z, {
        count: heavy ? 18 : 12,
        colors: [C_INK, C_INK, C_CRIMSON_DEEP, C_DUST],
        speedMin: 1.2,
        speedMax: 3.4,
        sizeMin: 0.09,
        sizeMax: 0.2,
        lifeMin: 0.4,
        lifeMax: 0.8,
        gravity: -8.5,
        drag: 0.985,
        upBias: 1.3,
        spread: 0.15,
        radius: 0.22,
      });
      this.emitBurst(x, 0.95, z, {
        count: heavy ? 22 : mid ? 16 : 12,
        colors: [C_SILVER, C_SILVER, C_WHITE, C_DUST],
        speedMin: 2.0,
        speedMax: heavy ? 5.0 : 4.2,
        sizeMin: 0.06,
        sizeMax: 0.14,
        lifeMin: 0.35,
        lifeMax: 0.72,
        gravity: -9,
        drag: 0.985,
        upBias: 1.5,
        spread: 0.2,
        radius: 0.12,
      });
      this.spawnRing(x, z, 0.25, heavy ? 1.7 : 1.05, C_SILVER, 0.34, 0.085);
      if (mid) {
        this.spawnRing(x, z, 0.2, 1.45, C_GOLD, 0.42, 0.09);
        this.risingMotes(x, z, 0.7, C_HOLY, 8);
        this.spawnPointFlash(x, 0.9, z, C_GOLD_LIGHT, 1.2, 0.24);
      } else if (heavy) {
        this.dustBurst(x, z, 1.3, true);
        this.spawnRing(x, z, 0.3, 2.2, C_DUST, 0.5, 0.08);
      }
      return;
    }
    if (type === 'witch_hunter' || type === 'cleric' || type === 'inquisitor') {
      const boss = type === 'inquisitor';
      // Gold holy burst + rising motes
      this.emitBurst(x, 0.9, z, {
        count: boss ? 34 : 15,
        colors: [C_GOLD, C_HOLY, C_WHITE, C_GOLD_LIGHT],
        speedMin: boss ? 2.4 : 1.4,
        speedMax: boss ? 6.2 : 3.6,
        sizeMin: 0.06,
        sizeMax: boss ? 0.2 : 0.14,
        lifeMin: 0.4,
        lifeMax: boss ? 1.1 : 0.85,
        gravity: 1.4,
        drag: 0.972,
        upBias: 1.2,
        spread: 0.5,
        radius: 0.2,
      });
      this.emitBurst(x, 0.5, z, {
        count: boss ? 16 : 6,
        colors: [C_INK, C_DUST, C_CRIMSON_DEEP],
        speedMin: 1.0,
        speedMax: 2.8,
        sizeMin: 0.08,
        sizeMax: 0.17,
        lifeMin: 0.35,
        lifeMax: 0.7,
        gravity: -7,
        drag: 0.985,
        upBias: 1.2,
        spread: 0.15,
        radius: 0.18,
      });
      this.risingMotes(x, z, boss ? 2.6 : 0.9, C_GOLD, boss ? 18 : 9);
      this.spawnRing(x, z, 0.25, boss ? 3.0 : 1.3, C_GOLD, boss ? 0.6 : 0.38, 0.09);
      this.spawnRing(x, z, 0.2, boss ? 1.8 : 0.85, C_WHITE, boss ? 0.42 : 0.28, 0.095);
      this.spawnPointFlash(x, 0.95, z, C_WHITE, boss ? 2.6 : 1.1, boss ? 0.34 : 0.22);
      return;
    }
    if (type === 'torchbearer' || type === 'zealot') {
      // Ember burst
      this.emitBurst(x, 0.75, z, {
        count: 13,
        colors: [C_INK, C_CRIMSON_DEEP, C_CRIMSON],
        speedMin: 1.2,
        speedMax: 3.0,
        sizeMin: 0.08,
        sizeMax: 0.17,
        lifeMin: 0.36,
        lifeMax: 0.68,
        gravity: -8,
        drag: 0.985,
        upBias: 1.2,
        spread: 0.18,
        radius: 0.16,
      });
      this.emitBurst(x, 0.8, z, {
        count: 13,
        colors: [C_ORANGE, C_EMBER, C_CRIMSON_HOT, C_FLAME_GOLD],
        speedMin: 1.4,
        speedMax: 4.0,
        sizeMin: 0.05,
        sizeMax: 0.12,
        lifeMin: 0.3,
        lifeMax: 0.68,
        gravity: 2.2,
        drag: 0.965,
        upBias: 1.1,
        spread: 0.6,
        radius: 0.1,
      });
      this.spawnRing(x, z, 0.25, 1.0, C_ORANGE, 0.3, 0.085);
      this.spawnPointFlash(x, 0.85, z, C_FLAME_GOLD, 0.9, 0.18);
      return;
    }
    if (type === 'crystal' || type === 'arcane') {
      // Violet arcane burst
      this.emitBurst(x, 0.7, z, {
        count: 16,
        colors: [C_VIOLET, C_VIOLET_DEEP, C_CRIMSON_HOT, C_CRYSTAL_B, C_WHITE],
        speedMin: 1.6,
        speedMax: 4.2,
        sizeMin: 0.06,
        sizeMax: 0.16,
        lifeMin: 0.35,
        lifeMax: 0.8,
        gravity: 0.6,
        drag: 0.97,
        upBias: 1.0,
        spread: 0.5,
        radius: 0.15,
      });
      this.spawnRing(x, z, 0.25, 1.35, C_VIOLET, 0.38, 0.085);
      this.spawnPointFlash(x, 0.8, z, C_VIOLET, 1.2, 0.22);
      return;
    }
    if (type === 'crossbowman') {
      this.emitBurst(x, 0.6, z, {
        count: 10,
        colors: [C_INK, C_LEATHER, C_LEATHER, C_CRIMSON_DEEP],
        speedMin: 1.3,
        speedMax: 3.4,
        sizeMin: 0.07,
        sizeMax: 0.16,
        lifeMin: 0.36,
        lifeMax: 0.7,
        gravity: -8.5,
        drag: 0.985,
        upBias: 1.2,
        spread: 0.2,
        radius: 0.16,
      });
      this.emitBurst(x, 0.75, z, {
        count: 6,
        colors: [C_WOOD, C_AMBER_SPARK, C_CRIMSON],
        speedMin: 1.6,
        speedMax: 3.6,
        sizeMin: 0.05,
        sizeMax: 0.11,
        lifeMin: 0.28,
        lifeMax: 0.55,
        gravity: -6,
        drag: 0.98,
        upBias: 1.2,
        spread: 0.3,
        radius: 0.1,
      });
      this.spawnRing(x, z, 0.25, 1.0, C_AMBER_SPARK, 0.32, 0.08);
      return;
    }
    // Default human (militia & anything unknown): ink + crimson splash
    this.emitBurst(x, 0.55, z, {
      count: 13,
      colors: [C_INK, C_INK, C_CRIMSON_DEEP, C_CRIMSON, C_LEATHER],
      speedMin: 1.2,
      speedMax: 3.6,
      sizeMin: 0.09,
      sizeMax: 0.2,
      lifeMin: 0.4,
      lifeMax: 0.8,
      gravity: -8.5,
      drag: 0.985,
      upBias: 1.3,
      spread: 0.15,
      radius: 0.18,
    });
    this.spawnRing(x, z, 0.25, 0.98, C_CRIMSON, 0.32, 0.08);
  }

  /** Sharp gold-white star flash for critical strikes. */
  critBurst(x: number, z: number): void {
    this.spawnPointFlash(x, 0.9, z, C_GOLD_LIGHT, 1.7, 0.22);
    this.spawnRing(x, z, 0.22, 0.95, C_GOLD, 0.26, 0.1);
    this.emitBurst(x, 0.85, z, {
      count: 8,
      colors: [C_WHITE_HOT, C_FLAME_GOLD, C_WHITE, C_GOLD_LIGHT],
      speedMin: 3.0,
      speedMax: 6.0,
      sizeMin: 0.045,
      sizeMax: 0.1,
      lifeMin: 0.18,
      lifeMax: 0.36,
      gravity: -3,
      drag: 0.965,
      upBias: 0.4,
      spread: 0.85,
      radius: 0.05,
    });
  }

  executeBurst(x: number, z: number): void {
    this.spawnPointFlash(x, 0.8, z, C_CRIMSON_WHITE, 2.3, 0.26);
    this.emitBurst(x, 0.8, z, {
      count: 24,
      colors: [C_WHITE_HOT, C_CRIMSON_HOT, C_CRIMSON, C_CRIMSON_WHITE, C_CRIMSON],
      speedMin: 2.2,
      speedMax: 6.0,
      sizeMin: 0.07,
      sizeMax: 0.19,
      lifeMin: 0.3,
      lifeMax: 0.74,
      gravity: -6,
      drag: 0.98,
      upBias: 1.0,
      spread: 0.05,
      radius: 0.15,
    });
    this.risingMotes(x, z, 0.8, C_CRIMSON_HOT, 8);
    this.spawnRing(x, z, 0.2, 1.55, C_WHITE, 0.36, 0.095);
    this.spawnRing(x, z, 0.15, 0.95, C_CRIMSON, 0.5, 0.09);
    this.spawnPopup('EXECUTE!', x, z, 'execute');
  }

  spawnBloodPopup(x: number, z: number, amount: number, tithe: boolean): void {
    this.spawnPopup(`+${amount}`, x, z, 'blood');
    if (tithe) this.spawnPopup('TITHE +40%', x + rand(-0.15, 0.15), z + 0.35, 'income');
  }

  gateImpact(x: number, z: number): void {
    this.emitBurst(x, 0.95, z, { count: 12, colors: [C_WOOD, C_INK, C_AMBER_SPARK, C_AMBER_SPARK], speedMin: 1.4, speedMax: 3.8, sizeMin: 0.05, sizeMax: 0.13, lifeMin: 0.3, lifeMax: 0.65, gravity: -8, drag: 0.985, upBias: 1.4, spread: 0.2, radius: 0.45 });
    this.spawnRing(x, z, 0.3, 1.35, C_AMBER_SPARK, 0.3, 0.09);
    this.spawnPointFlash(x, 1.0, z, C_AMBER_SPARK, 1.2, 0.2);
  }

  cauldronExplosion(x: number, z: number, radius: number, colorKind: ProjectileState['colorKind'], branch: 'A' | 'B' | null): void {
    const isTar = colorKind === 'tar';
    const isMiasma = colorKind === 'miasma';
    const mainColor = isTar ? C_TAR : isMiasma ? C_SCARLET : C_CRIMSON;
    const hotColor = isTar ? C_VIOLET : isMiasma ? C_FLAME_GOLD : C_CRIMSON_HOT;
    // Fiery core burst
    this.emitBurst(x, 0.4, z, {
      count: 20,
      colors: isTar ? [C_TAR, C_VIOLET_DEEP, C_TAR, C_VIOLET] : isMiasma ? [C_SCARLET, C_ORANGE, C_CRIMSON, C_FLAME_GOLD] : [C_CRIMSON, C_CRIMSON_DEEP, C_CRIMSON_HOT, C_FLAME_GOLD],
      speedMin: 1.6,
      speedMax: 4.4,
      sizeMin: 0.07,
      sizeMax: 0.18,
      lifeMin: 0.3,
      lifeMax: 0.65,
      gravity: -7,
      drag: 0.978,
      upBias: 1.6,
      spread: 0.3,
      radius: radius * 0.42,
    });
    // Slow droplets arcing outwards
    this.emitBurst(x, 0.3, z, {
      count: 12,
      colors: [mainColor, hotColor, mainColor],
      speedMin: 2.4,
      speedMax: 5.2,
      sizeMin: 0.06,
      sizeMax: 0.13,
      lifeMin: 0.4,
      lifeMax: 0.8,
      gravity: -10,
      drag: 0.99,
      upBias: 2.0,
      spread: 0.35,
      radius: 0.2,
    });
    this.spawnPointFlash(x, 0.5, z, hotColor, radius * 0.9, 0.24);
    this.spawnRing(x, z, radius * 0.25, radius, mainColor, 0.34, 0.085);
    this.spawnRing(x, z, radius * 0.15, radius * 0.74, hotColor, 0.48, 0.09);
    this.spawnRing(x, z, radius * 0.1, radius * 0.45, C_WHITE, 0.26, 0.095);
    if (branch === 'A' && isMiasma) {
      this.risingMotes(x, z, radius * 0.6, C_FLAME_GOLD, 10);
    }
    if (branch === 'B' || isTar) {
      // tar snare: central violet implosion ring
      this.spawnRing(x, z, 1.35, 0.25, C_VIOLET, 0.45, 0.092);
    }
  }

  dustBurst(x: number, z: number, radius = 0.9, big = false): void {
    this.emitBurst(x, 0.2, z, {
      count: big ? 34 : 15,
      colors: [C_DUST, C_SMOKE, C_DUST, C_AMBER_SPARK],
      speedMin: big ? 1.6 : 0.8,
      speedMax: big ? 3.8 : 2.3,
      sizeMin: 0.12,
      sizeMax: big ? 0.36 : 0.25,
      lifeMin: 0.45,
      lifeMax: big ? 1.2 : 0.85,
      gravity: 0.35,
      drag: 0.965,
      upBias: 0.7,
      spread: 0.15,
      radius,
    });
    if (big) {
      // Heavy debris kicked up by new construction.
      this.emitBurst(x, 0.3, z, {
        count: 12,
        colors: [C_WOOD, C_DUST, C_AMBER_SPARK],
        speedMin: 2.0,
        speedMax: 4.6,
        sizeMin: 0.06,
        sizeMax: 0.14,
        lifeMin: 0.4,
        lifeMax: 0.8,
        gravity: -9,
        drag: 0.985,
        upBias: 1.6,
        spread: 0.2,
        radius: radius * 0.4,
      });
      this.spawnRing(x, z, radius * 0.4, radius * 1.9, C_AMBER_SPARK, 0.55, 0.088);
    }
    this.spawnRing(x, z, radius * 0.3, radius * (big ? 2.5 : 1.5), C_AMBER_SPARK, 0.45, 0.085);
  }

  spellMistCast(x: number, z: number, radius: number): void {
    this.emitBurst(x, 0.3, z, { count: 30, colors: [C_CRIMSON, C_CRIMSON_DEEP, C_CRIMSON_HOT, C_CRIMSON_WHITE], speedMin: 1.2, speedMax: 3.8, sizeMin: 0.07, sizeMax: 0.16, lifeMin: 0.5, lifeMax: 1.1, gravity: 0.4, drag: 0.955, upBias: 0.5, spread: 0.1, radius: radius * 0.78 });
    this.risingMotes(x, z, radius * 0.7, C_CRIMSON_HOT, 10);
    this.spawnPointFlash(x, 0.35, z, C_CRIMSON, radius * 0.9, 0.35);
    this.spawnRing(x, z, 0.4, radius, C_CRIMSON, 0.5, 0.095);
    this.spawnRing(x, z, radius * 0.3, radius * 0.72, C_CRIMSON_HOT, 0.4, 0.096);
    this.spawnRing(x, z, radius * 0.95, radius * 0.2, C_CRIMSON_DEEP, 0.6, 0.091);
  }

  spellSwoopCast(x: number, z: number, angle: number): void {
    this.spawnSlash(x, z, angle);
    const sinA = Math.sin(angle);
    const cosA = Math.cos(angle);
    // Glowing droplets flung along the crescent
    for (let i = 0; i < 36; i++) {
      const a = -1.05 + (i / 35) * 2.1;
      const r = rand(0.85, 3.05);
      const lx = Math.sin(a) * r;
      const lz = Math.cos(a) * r;
      const wx = x + lx * cosA + lz * sinA;
      const wz = z - lx * sinA + lz * cosA;
      this.emitParticle(wx, rand(0.15, 0.55), wz, rand(-0.35, 0.35), rand(0.6, 2.1), rand(-0.35, 0.35), rand(0.06, 0.14), rand(0.25, 0.6), Math.random() < 0.35 ? C_CRIMSON_HOT : Math.random() < 0.2 ? C_WHITE_HOT : C_CRIMSON, -2.5, 0.97);
    }
    this.risingMotes(x, z, 1.8, C_CRIMSON_HOT, 8);
    this.spawnPointFlash(x, 0.5, z, C_CRIMSON_WHITE, 2.4, 0.22);
    this.spawnRing(x, z, 0.5, 2.95, C_CRIMSON, 0.36, 0.092);
    this.spawnRing(x, z, 0.3, 1.8, C_CRIMSON_HOT, 0.48, 0.095);
  }

  risingMotes(x: number, z: number, radius: number, color: THREE.Color, count = 8): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * radius;
      this.emitParticle(x + Math.cos(a) * r, rand(0.1, 0.4), z + Math.sin(a) * r, rand(-0.12, 0.12), rand(0.55, 1.3), rand(-0.12, 0.12), rand(0.04, 0.085), rand(0.6, 1.25), color, 0.1, 0.99);
    }
  }

  /* ================================================================ */
  /* Studio Edition — pinned VFX additions                             */
  /* ================================================================ */

  /**
   * Pooled jagged lightning arcs + node flashes + spark bursts.
   * `heavy` = Tempest Coil (white-violet, thicker, double arcs); otherwise Gore Arc crimson.
   */
  teslaZap(points: { x: number; y: number; z: number }[], heavy = false): void {
    if (!points || points.length < 2) return;
    const links = Math.min(points.length - 1, 7);
    const color = heavy ? ARC_TEMPEST : ARC_GORE;
    const core = heavy ? ARC_TEMPEST_CORE : ARC_GORE_CORE;
    const width = heavy ? 0.095 : 0.07;
    const life = heavy ? 0.24 : 0.18;
    const jag = heavy ? 0.105 : 0.1;
    const intensity = heavy ? 4.4 : 3.9;
    for (let i = 0; i < links; i++) {
      const a = points[i];
      const b = points[i + 1];
      this.spawnArc(a.x, a.y, a.z, b.x, b.y, b.z, life, width, jag, color, core, intensity);
      if (heavy) {
        // Second, thinner fork winding around the main bolt.
        this.spawnArc(a.x, a.y + 0.05, a.z, b.x, b.y - 0.04, b.z, life * 0.82, width * 0.55, jag * 1.65, color, core, intensity * 0.8);
      }
    }
    // Node flashes + spark bursts
    const nodeCount = Math.min(points.length, 8);
    for (let i = 0; i < nodeCount; i++) {
      const p = points[i];
      const isMuzzle = i === 0;
      this.spawnPointFlash(p.x, p.y, p.z, heavy ? C_ELECTRIC : C_CRIMSON_HOT, (isMuzzle ? 0.85 : 0.68) * (heavy ? 1.35 : 1), heavy ? 0.22 : 0.18);
      this.emitBurst(p.x, p.y, p.z, {
        count: isMuzzle ? 3 : heavy ? 5 : 4,
        colors: heavy ? [C_ELECTRIC, C_WHITE, C_VIOLET, C_CRYSTAL] : [C_CRIMSON, C_CRIMSON_HOT, C_ORANGE, C_SCARLET],
        speedMin: 1.2,
        speedMax: heavy ? 4.0 : 3.2,
        sizeMin: 0.045,
        sizeMax: 0.11,
        lifeMin: 0.16,
        lifeMax: 0.36,
        gravity: -2.5,
        drag: 0.95,
        upBias: 0.3,
        spread: 0.75,
        radius: 0.05,
      });
    }
  }

  /** Paladin absorb shield shatters: golden bubble pop, shards, rings. */
  shieldBreak(x: number, z: number): void {
    this.spawnBubbleFlash(x, z, true, 0.4);
    this.spawnPointFlash(x, 0.88, z, C_GOLD_LIGHT, 2.2, 0.3);
    this.emitBurst(x, 0.88, z, {
      count: 22,
      colors: [C_GOLD, C_HOLY, C_WHITE, C_SILVER, C_GOLD_LIGHT],
      speedMin: 2.0,
      speedMax: 5.0,
      sizeMin: 0.055,
      sizeMax: 0.15,
      lifeMin: 0.35,
      lifeMax: 0.75,
      gravity: -6,
      drag: 0.985,
      upBias: 1.4,
      spread: 0.6,
      radius: 0.18,
    });
    this.spawnRing(x, z, 0.3, 1.75, C_GOLD, 0.4, 0.1);
    this.spawnRing(x, z, 0.2, 1.15, C_WHITE, 0.28, 0.105);
  }

  /** Paladin shield reforms after recharging: converging bubble + motes. */
  shieldRecharge(x: number, z: number): void {
    this.spawnBubbleFlash(x, z, false, 0.55);
    this.spawnRing(x, z, 1.4, 0.45, C_GOLD, 0.5, 0.1);
    this.risingMotes(x, z, 0.7, C_GOLD, 10);
    this.risingMotes(x, z, 0.45, C_HOLY, 5);
    this.spawnPointFlash(x, 0.88, z, C_HOLY, 1.1, 0.3);
  }

  /** Zealot death-burst: red-orange shockwave ring + rising embers. */
  enemyHastePulse(x: number, z: number, radius: number): void {
    const r = Math.max(0.8, radius || 1);
    this.spawnRing(x, z, 0.25, r, C_SCARLET, 0.5, 0.1);
    this.spawnRing(x, z, 0.2, r * 0.64, C_CRIMSON_HOT, 0.42, 0.104);
    this.spawnPointFlash(x, 0.75, z, C_CRIMSON_HOT, 1.7, 0.26);
    this.emitBurst(x, 0.45, z, {
      count: 16,
      colors: [C_SCARLET, C_ORANGE, C_CRIMSON_HOT, C_CRIMSON],
      speedMin: 1.2,
      speedMax: 3.6,
      sizeMin: 0.055,
      sizeMax: 0.13,
      lifeMin: 0.42,
      lifeMax: 0.85,
      gravity: 2.0,
      drag: 0.965,
      upBias: 1.6,
      spread: 0.55,
      radius: r * 0.3,
    });
  }

  /** Crossbow bolt / Inquisitor smite: tracer arc from the attacker into a tower + overload flash. */
  towerDisabled(x: number, z: number, fromX: number, fromZ: number, source: 'crossbow' | 'inquisitor'): void {
    const heavy = source === 'inquisitor';
    const ax = fromX;
    const ay = heavy ? 1.45 : 1.05;
    const az = fromZ;
    const bx = x;
    const by = 1.95;
    const bz = z;
    if (heavy) {
      this.spawnArc(ax, ay, az, bx, by, bz, 0.32, 0.12, 0.11, ARC_HOLY, ARC_TEMPEST_CORE, 4.6);
      this.spawnArc(ax, ay + 0.25, az, bx, by + 0.1, bz, 0.26, 0.055, 0.2, ARC_HOLY, WHITE_CORE, 4.0);
    } else {
      this.spawnArc(ax, ay, az, bx, by, bz, 0.17, 0.05, 0.045, ARC_GOLD, WHITE_CORE, 3.8);
    }
    this.spawnPointFlash(x, 2.0, z, heavy ? C_HOLY : C_GOLD_LIGHT, heavy ? 2.1 : 1.25, heavy ? 0.32 : 0.22);
    this.emitBurst(x, 2.0, z, {
      count: heavy ? 16 : 9,
      colors: heavy ? [C_HOLY, C_GOLD, C_WHITE, C_VIOLET] : [C_GOLD, C_AMBER_SPARK, C_WHITE, C_ELECTRIC],
      speedMin: 1.6,
      speedMax: heavy ? 5.0 : 3.6,
      sizeMin: 0.045,
      sizeMax: 0.11,
      lifeMin: 0.25,
      lifeMax: 0.55,
      gravity: -4,
      drag: 0.97,
      upBias: 0.6,
      spread: 0.7,
      radius: 0.12,
    });
    this.spawnRing(x, z, 0.3, heavy ? 1.9 : 1.3, heavy ? C_HOLY : C_GOLD, heavy ? 0.46 : 0.36, 0.095);
    this.spawnRing(x, z, 0.2, 1.0, C_VIOLET, 0.55, 0.09);
  }

  /** Grand Inquisitor enters the field: golden-crimson shockwave, motes & flash. */
  bossSpawn(x: number, z: number): void {
    this.spawnRing(x, z, 0.5, 4.6, C_GOLD, 0.72, 0.1);
    this.spawnRing(x, z, 0.35, 3.0, C_CRIMSON, 0.6, 0.105);
    this.spawnRing(x, z, 0.2, 1.7, C_WHITE, 0.42, 0.11);
    this.spawnPointFlash(x, 1.15, z, C_GOLD_LIGHT, 3.4, 0.42);
    this.risingMotes(x, z, 2.4, C_GOLD, 18);
    this.risingMotes(x, z, 1.6, C_HOLY, 10);
    this.emitBurst(x, 0.7, z, {
      count: 28,
      colors: [C_GOLD, C_HOLY, C_WHITE, C_CRIMSON, C_CRIMSON_HOT],
      speedMin: 2.2,
      speedMax: 6.0,
      sizeMin: 0.06,
      sizeMax: 0.18,
      lifeMin: 0.45,
      lifeMax: 1.0,
      gravity: 1.8,
      drag: 0.965,
      upBias: 1.2,
      spread: 0.8,
      radius: 0.5,
    });
    this.emitBurst(x, 0.25, z, {
      count: 12,
      colors: [C_DUST, C_SMOKE, C_DUST, C_AMBER_SPARK],
      speedMin: 1.4,
      speedMax: 3.6,
      sizeMin: 0.14,
      sizeMax: 0.3,
      lifeMin: 0.5,
      lifeMax: 1.0,
      gravity: 0.3,
      drag: 0.965,
      upBias: 0.5,
      spread: 0.15,
      radius: 1.4,
    });
  }

  /** Grand Inquisitor falls: multi-ring nova, gold/crimson/ink eruption, flood of motes. */
  bossDeath(x: number, z: number): void {
    this.spawnPointFlash(x, 1.1, z, C_WHITE_HOT, 4.2, 0.5);
    this.spawnPointFlash(x, 1.6, z, C_CRIMSON_WHITE, 3.0, 0.75);
    this.spawnRing(x, z, 0.4, 5.4, C_WHITE, 0.6, 0.1);
    this.spawnRing(x, z, 0.4, 4.7, C_CRIMSON, 0.78, 0.105);
    this.spawnRing(x, z, 0.3, 3.6, C_GOLD, 0.95, 0.11);
    this.spawnRing(x, z, 0.25, 2.4, C_CRIMSON_HOT, 0.65, 0.115);
    this.spawnRing(x, z, 0.2, 1.6, C_WHITE, 0.45, 0.12);
    this.risingMotes(x, z, 3.2, C_GOLD, 22);
    this.risingMotes(x, z, 2.4, C_HOLY, 14);
    this.risingMotes(x, z, 2.0, C_CRIMSON_HOT, 12);
    this.risingMotes(x, z, 2.8, C_CRIMSON, 10);
    this.emitBurst(x, 0.9, z, {
      count: 44,
      colors: [C_GOLD, C_HOLY, C_WHITE, C_CRIMSON, C_CRIMSON_HOT, C_CRIMSON_WHITE],
      speedMin: 2.6,
      speedMax: 7.6,
      sizeMin: 0.07,
      sizeMax: 0.22,
      lifeMin: 0.5,
      lifeMax: 1.25,
      gravity: 1.4,
      drag: 0.966,
      upBias: 1.3,
      spread: 0.95,
      radius: 0.6,
    });
    this.emitBurst(x, 0.5, z, {
      count: 22,
      colors: [C_INK, C_SMOKE, C_DUST, C_CRIMSON_DEEP],
      speedMin: 1.6,
      speedMax: 4.6,
      sizeMin: 0.12,
      sizeMax: 0.28,
      lifeMin: 0.55,
      lifeMax: 1.25,
      gravity: -1.5,
      drag: 0.97,
      upBias: 1.2,
      spread: 0.4,
      radius: 0.5,
    });
  }

  /** Furnace firing tick: pooled flame jet cone (branch-coloured) + flying fire/ash motes. */
  flamePulse(towerId: string, x: number, z: number, angle: number, branch: TowerBranch | null): void {
    const def = branch ? getTowerLevelDef('furnace', 3, branch) : TOWERS.furnace.levels.lv2;
    const len = (def.range ?? 3.4) * (0.95 + Math.random() * 0.1);
    const rad = len * (0.3 + Math.random() * 0.04);
    const f = this.flames[this.flameCursor];
    this.flameCursor = (this.flameCursor + 1) % this.flames.length;
    f.active = true;
    f.age = 0;
    f.life = 0.34;
    f.seed = Math.random() * 10;
    f.len = len;
    f.rad = rad;
    const jitter = Math.sin(hashString(towerId) * 0.017 + this.clock * 13.0) * 0.045;
    f.mesh.position.set(x, 0.9, z);
    f.mesh.rotation.set(0, angle + jitter, 0);
    f.mesh.scale.set(rad * 0.72, rad * 0.72, len * 0.84);
    f.mesh.visible = true;
    const u = f.mat.uniforms;
    if (branch === 'B') {
      u.uColor.value.copy(ASH_BODY);
      u.uCore.value.copy(ASH_HOT);
      u.uIntensity.value = 1.6;
    } else if (branch === 'A') {
      u.uColor.value.copy(FLAME_WILD_BODY);
      u.uCore.value.copy(FLAME_WILD_HOT);
      u.uIntensity.value = 2.5;
    } else {
      u.uColor.value.copy(FLAME_BODY);
      u.uCore.value.copy(FLAME_HOT);
      u.uIntensity.value = 2.15;
    }
    u.uSeed.value = f.seed;
    u.uOpacity.value = 0.92;
    u.uTime.value = this.clock;

    // Flying flame / ash motes streaming out of the nozzle.
    const dirX = Math.sin(angle);
    const dirZ = Math.cos(angle);
    const isAsh = branch === 'B';
    const cols = isAsh ? ASH_COLORS : branch === 'A' ? WILD_FIRE_COLORS : FIRE_COLORS;
    const n = isAsh ? 4 : 5;
    for (let i = 0; i < n; i++) {
      const a = angle + rand(-0.34, 0.34);
      const sp = rand(2.6, 5.2) * (len / 3.6);
      const c = cols[Math.floor(Math.random() * cols.length)];
      this.emitParticle(
        x + dirX * 0.3 + rand(-0.12, 0.12),
        0.92 + rand(-0.12, 0.12),
        z + dirZ * 0.3 + rand(-0.12, 0.12),
        Math.sin(a) * sp,
        rand(0.35, 1.35),
        Math.cos(a) * sp,
        rand(0.09, 0.2),
        rand(0.26, 0.44),
        c,
        1.5,
        0.92,
      );
    }
  }

  /** Blood Nova: massive crimson shockwave disc + rings + radial scorch streaks. */
  spellNovaCast(x: number, z: number, radius: number): void {
    const r = Math.max(1.2, radius || 3.6);
    this.spawnNova(x, z, r, 1.0, 0.12, 0.24, 1.0, 0.88, 0.72, 0.95);

    this.spawnRing(x, z, 0.3, r * 1.02, C_CRIMSON, 0.52, 0.1);
    this.spawnRing(x, z, 0.2, r * 0.72, C_CRIMSON_HOT, 0.42, 0.105);
    this.spawnRing(x, z, 0.15, r * 0.45, C_WHITE, 0.34, 0.11);
    this.spawnPointFlash(x, 0.8, z, C_CRIMSON_WHITE, r * 0.72, 0.32);
    this.risingMotes(x, z, r * 0.85, C_CRIMSON_HOT, 16);
    this.risingMotes(x, z, r * 0.5, C_CRIMSON_WHITE, 8);
    this.emitBurst(x, 0.65, z, {
      count: 36,
      colors: [C_CRIMSON, C_CRIMSON_HOT, C_WHITE, C_CRIMSON_DEEP, C_SCARLET],
      speedMin: 2.0,
      speedMax: 6.6,
      sizeMin: 0.07,
      sizeMax: 0.19,
      lifeMin: 0.38,
      lifeMax: 0.92,
      gravity: 2.0,
      drag: 0.955,
      upBias: 0.9,
      spread: 0.95,
      radius: 0.45,
    });
    // Radial scorch streaks racing along the ground.
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + rand(-0.1, 0.1);
      const r0 = r * rand(0.3, 0.6);
      const sp = rand(2.6, 4.8);
      this.emitParticle(x + Math.cos(a) * r0, rand(0.1, 0.26), z + Math.sin(a) * r0, Math.cos(a) * sp, rand(0.25, 0.8), Math.sin(a) * sp, rand(0.07, 0.15), rand(0.3, 0.56), i % 3 === 0 ? C_WHITE_HOT : C_CRIMSON, 0.6, 0.93);
    }
  }

  /** Blood Moon: rotating procedural moon sigil over the field + gold/crimson eruption. */
  spellBloodMoonCast(x: number, z: number): void {
    const s = this.sigils[this.sigilCursor];
    this.sigilCursor = (this.sigilCursor + 1) % this.sigils.length;
    s.active = true;
    s.age = 0;
    s.life = 2.5;
    s.base = 9.4;
    s.mesh.position.set(x, 2.75, z);
    s.mesh.rotation.y = 0;
    s.mesh.scale.set(s.base * 0.58, 1, s.base * 0.58);
    s.mesh.visible = true;
    s.mat.uniforms.uOpacity.value = 0;
    s.mat.uniforms.uTime.value = this.clock;

    this.spawnRing(x, z, 0.4, 4.7, C_GOLD, 0.9, 0.1);
    this.spawnRing(x, z, 0.3, 3.1, C_CRIMSON, 0.75, 0.105);
    this.spawnRing(x, z, 0.2, 1.9, C_CRIMSON_HOT, 0.55, 0.11);
    this.spawnPointFlash(x, 3.2, z, C_GOLD_LIGHT, 4.0, 0.7);
    this.risingMotes(x, z, 2.3, C_GOLD, 16);
    this.risingMotes(x, z, 1.8, C_CRIMSON_HOT, 12);
    this.risingMotes(x, z, 1.2, C_HOLY, 8);
    this.emitBurst(x, 0.8, z, {
      count: 30,
      colors: [C_CRIMSON, C_GOLD, C_CRIMSON_HOT, C_WHITE, C_GOLD_LIGHT, C_SCARLET],
      speedMin: 1.6,
      speedMax: 5.0,
      sizeMin: 0.06,
      sizeMax: 0.18,
      lifeMin: 0.55,
      lifeMax: 1.35,
      gravity: 1.7,
      drag: 0.965,
      upBias: 1.4,
      spread: 0.75,
      radius: 1.2,
    });
  }

  /* ================================================================ */
  /* V2 spells & Seraph events                                         */
  /* ================================================================ */

  /**
   * Carrion Flock cast: burst of dark-violet/crimson bat silhouettes spiralling out of a violet
   * rune circle + swirling rings. The zone itself (kind 'flock') is rendered by syncZones().
   */
  spellFlockCast(x: number, z: number, radius: number): void {
    const r = Math.max(1.2, radius || 3.2);
    this.spawnRuneCircle(x, z, col(0.6, 0.34, 1.0), col(1.0, 0.3, 0.56), 1.0, r * 1.7, 0.7, 0.12, 0.9, 2.4);
    this.spawnRing(x, z, 0.35, r * 1.04, C_FLOCK_VIOLET, 0.55, 0.1);
    this.spawnRing(x, z, 0.25, r * 0.72, C_CRIMSON, 0.45, 0.105);
    this.spawnRing(x, z, r * 0.95, r * 0.3, C_VIOLET, 0.7, 0.092);
    this.spawnPointFlash(x, 0.75, z, C_FLOCK_VIOLET, r * 0.55, 0.28);
    this.emitBurst(x, 0.5, z, {
      count: 22,
      colors: [C_FLOCK_VIOLET, C_VIOLET_DEEP, C_CRIMSON, C_BAT_CRIMSON, C_VIOLET],
      speedMin: 1.6,
      speedMax: 4.6,
      sizeMin: 0.06,
      sizeMax: 0.15,
      lifeMin: 0.4,
      lifeMax: 0.95,
      gravity: 1.5,
      drag: 0.96,
      upBias: 0.9,
      spread: 0.85,
      radius: r * 0.3,
    });
    // Dark-violet / crimson motes caught in a flat spiral.
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2;
      const rr = rand(0.3, r * 0.75);
      const sp = rand(1.8, 3.6) * (Math.random() < 0.5 ? 1 : -1);
      this.emitParticle(
        x + Math.cos(a) * rr,
        rand(0.2, 0.7),
        z + Math.sin(a) * rr,
        -Math.sin(a) * sp,
        rand(0.5, 1.3),
        Math.cos(a) * sp,
        rand(0.05, 0.11),
        rand(0.55, 1.0),
        Math.random() < 0.5 ? C_FLOCK_VIOLET : C_BAT_CRIMSON,
        1.4,
        0.985,
      );
    }
    this.spawnBatBurst(x, z, 16, r);
  }

  /** Crimson Meteor cast: a comet plunges from the sky; impact plays on landing (rings, pillars, ember fountain, scorch). */
  spellMeteorCast(x: number, z: number, radius: number): void {
    const r = Math.max(1.2, radius || 3.2);
    const c = this.comets[this.cometCursor];
    this.cometCursor = (this.cometCursor + 1) % this.comets.length;
    c.active = true;
    c.age = 0;
    c.life = 0.66;
    // Sweep diagonally from high above so the streak reads across the tabletop.
    c.sx = x + 6.2;
    c.sy = 11.8;
    c.sz = z + 4.2;
    c.tx = x;
    c.ty = 0.5;
    c.tz = z;
    c.radius = r;
    c.trailAcc = 0;
    const u = c.tailMat.uniforms;
    u.uColor.value.copy(PILLAR_FIRE_BODY);
    u.uCore.value.copy(PILLAR_FIRE_CORE);
    u.uAccent.value.copy(PILLAR_FIRE_ACC);
    u.uIntensity.value = 1.45;
    u.uGlyph.value = 0.25;
    u.uSparkle.value = 0.8;
    u.uSpeed.value = 2.6;
    u.uHeat.value = 0.9;
    u.uOpacity.value = 1;
    c.headMat.color.copy(C_METEOR_HEAD);
    c.tail.visible = false;
    c.head.visible = false;
    // Rapid orange-red targeting circle + closing ring telegraph the landing point while the comet falls.
    this.spawnRuneCircle(x, z, col(1.0, 0.42, 0.2), col(1.0, 0.8, 0.42), 0.9, r * 2.1, 0.72, 0.115, 1.0, 3.0);
    this.spawnRing(x, z, r * 0.2, r, C_ORANGE, 0.6, 0.09);
  }

  /** Sanguine Pact: crimson blood-mote vortex with coin-like gold sparks rising from the gate. */
  spellPactCast(x: number, z: number): void {
    this.spawnRuneCircle(x, z, col(1.0, 0.38, 0.5), col(1.0, 0.82, 0.48), 0.9, 2.5, 0.85, 0.12, 0.95, 1.8);
    this.spawnRing(x, z, 0.4, 2.3, C_CRIMSON, 0.7, 0.1);
    this.spawnRing(x, z, 1.95, 0.35, C_GOLD_LIGHT, 0.62, 0.105);
    this.spawnRing(x, z, 0.3, 1.35, C_CRIMSON_HOT, 0.52, 0.11);
    this.spawnPointFlash(x, 1.25, z, C_CRIMSON_HOT, 1.9, 0.3);
    this.spawnPointFlash(x, 1.65, z, C_GOLD_LIGHT, 1.15, 0.36);
    // Blood-mote vortex: tangential launch + slight inward pull so motes spiral upward.
    for (let i = 0; i < 30; i++) {
      const a = Math.random() * Math.PI * 2;
      const rr = rand(0.45, 1.75);
      const sp = rand(1.5, 3.1);
      const inward = rand(0.3, 0.9);
      this.emitParticle(
        x + Math.cos(a) * rr,
        rand(0.2, 0.65),
        z + Math.sin(a) * rr,
        -Math.sin(a) * sp - Math.cos(a) * inward,
        rand(1.0, 2.3),
        Math.cos(a) * sp - Math.sin(a) * inward,
        rand(0.06, 0.14),
        rand(0.65, 1.25),
        Math.random() < 0.4 ? C_CRIMSON_HOT : Math.random() < 0.5 ? C_CRIMSON : C_CRIMSON_DEEP,
        1.5,
        0.985,
      );
    }
    // Coin-like gold sparks spinning off the vortex.
    for (let i = 0; i < 22; i++) {
      const a = Math.random() * Math.PI * 2;
      const rr = rand(0.2, 1.3);
      const sp = rand(0.8, 1.7);
      this.emitParticle(
        x + Math.cos(a) * rr,
        rand(0.3, 0.9),
        z + Math.sin(a) * rr,
        -Math.sin(a) * sp,
        rand(1.8, 3.4),
        Math.cos(a) * sp,
        rand(0.05, 0.1),
        rand(0.8, 1.4),
        Math.random() < 0.4 ? C_GOLD_LIGHT : Math.random() < 0.5 ? C_GOLD : C_FLAME_GOLD,
        0.9,
        0.975,
      );
    }
    this.risingMotes(x, z, 1.5, C_GOLD, 10);
  }

  /** Umbral Veil cast: expanding indigo/violet night-shroud rings with silver star glints. */
  spellVeilCast(x: number, z: number): void {
    this.spawnRuneCircle(x, z, col(0.5, 0.56, 1.0), col(0.86, 0.9, 1.0), 1.0, 3.8, 0.95, 0.12, 0.95, 2.8);
    this.spawnRing(x, z, 0.4, 4.3, C_INDIGO, 0.85, 0.1);
    this.spawnRing(x, z, 0.3, 3.1, C_NIGHT_BLUE, 0.68, 0.105);
    this.spawnRing(x, z, 0.2, 2.0, C_SILVER_GLINT, 0.52, 0.11);
    this.spawnRing(x, z, 3.6, 0.5, C_INDIGO, 0.8, 0.095);
    this.spawnPointFlash(x, 0.9, z, C_INDIGO, 2.0, 0.32);
    this.spawnPointFlash(x, 1.2, z, C_SILVER_GLINT, 1.2, 0.4);
    // Silver star glints spiralling outward.
    for (let i = 0; i < 34; i++) {
      const a = Math.random() * Math.PI * 2;
      const rr = rand(0.2, 1.4);
      const sp = rand(1.2, 3.4);
      this.emitParticle(
        x + Math.cos(a) * rr,
        rand(0.35, 1.5),
        z + Math.sin(a) * rr,
        Math.cos(a) * sp,
        rand(0.3, 1.4),
        Math.sin(a) * sp,
        rand(0.04, 0.09),
        rand(0.55, 1.15),
        Math.random() < 0.5 ? C_SILVER_GLINT : Math.random() < 0.5 ? C_NIGHT_BLUE : C_WHITE,
        0.4,
        0.965,
      );
    }
    this.risingMotes(x, z, 2.2, C_NIGHT_BLUE, 12);
    this.risingMotes(x, z, 1.7, C_SILVER_GLINT, 12);
  }

  /** Dawnbringer Seraph enrage: tasteful golden nova, crown of vertical fire/light pillars, rings + subtle screen-edge flash. */
  seraphEnrage(x: number, z: number): void {
    this.spawnNova(x, z, 4.6, 1.0, 0.8, 0.42, 1.0, 0.95, 0.8, 1.05, 0.11);
    this.spawnRing(x, z, 0.5, 5.4, C_GOLD_LIGHT, 0.9, 0.1);
    this.spawnRing(x, z, 0.4, 4.0, C_CREAM, 0.72, 0.106);
    this.spawnRing(x, z, 0.3, 2.7, C_ORANGE, 0.58, 0.11);
    this.spawnRing(x, z, 0.2, 1.6, C_GOLD, 0.42, 0.115);
    this.spawnRuneCircle(x, z, col(1.0, 0.78, 0.4), col(1.0, 0.94, 0.78), 1.4, 4.6, 1.1, 0.12, 1.15, 1.6);
    // Vertical fire / light pillars in a crown around the Seraph (alternating radius) + a central column.
    const nP = 8;
    for (let i = 0; i < nP; i++) {
      const a = (i / nP) * Math.PI * 2 + 0.35;
      const rr = i % 2 === 0 ? 1.25 : 1.95;
      const fire = i % 3 === 0;
      this.spawnPillar(
        x + Math.cos(a) * rr,
        z + Math.sin(a) * rr,
        i % 2 === 0 ? 0.46 : 0.34,
        i % 2 === 0 ? 8.2 : 6.4,
        (i % 3) * 0.05,
        0.95 + (i % 2) * 0.2,
        fire ? PILLAR_FIRE_BODY : PILLAR_GOLD_BODY,
        fire ? PILLAR_FIRE_CORE : PILLAR_GOLD_CORE,
        PILLAR_GOLD_ACC,
        1.3,
        0.85,
      );
    }
    this.spawnPillar(x, z, 0.72, 9.4, 0, 1.2, PILLAR_GOLD_BODY, PILLAR_GOLD_CORE, PILLAR_GOLD_ACC, 1.35, 0.95);
    this.spawnPointFlash(x, 1.25, z, C_GOLD_LIGHT, 3.2, 0.42);
    this.spawnPointFlash(x, 2.1, z, C_CREAM, 2.1, 0.62);
    this.risingMotes(x, z, 2.8, C_GOLD, 22);
    this.risingMotes(x, z, 2.1, C_GOLD_LIGHT, 14);
    this.risingMotes(x, z, 1.6, C_CREAM, 10);
    this.emitBurst(x, 0.9, z, {
      count: 34,
      colors: [C_GOLD, C_GOLD_LIGHT, C_CREAM, C_HOLY, C_ORANGE],
      speedMin: 2.2,
      speedMax: 6.0,
      sizeMin: 0.06,
      sizeMax: 0.17,
      lifeMin: 0.5,
      lifeMax: 1.2,
      gravity: 1.5,
      drag: 0.968,
      upBias: 1.3,
      spread: 0.9,
      radius: 0.55,
    });
    this.emitBurst(x, 0.35, z, {
      count: 14,
      colors: [C_GOLD, C_DUST, C_AMBER_SPARK],
      speedMin: 1.8,
      speedMax: 4.4,
      sizeMin: 0.12,
      sizeMax: 0.26,
      lifeMin: 0.5,
      lifeMax: 1.0,
      gravity: 0.4,
      drag: 0.965,
      upBias: 0.6,
      spread: 0.2,
      radius: 1.3,
    });
    // Subtle golden screen-edge flash (DOM, fades over ~0.65s in updateEdgeFlash).
    this.edgeFlash = 1;
  }

  /** Dawnbringer Seraph summon: radiant golden pillar burst with falling and rising motes. */
  seraphSummon(x: number, z: number): void {
    this.spawnRuneCircle(x, z, col(1.0, 0.82, 0.46), col(1.0, 0.95, 0.8), 0.7, 2.4, 0.75, 0.12, 1.0, 2.2);
    this.spawnRing(x, z, 0.3, 2.7, C_GOLD, 0.6, 0.1);
    this.spawnRing(x, z, 0.2, 1.65, C_CREAM, 0.46, 0.105);
    this.spawnRing(x, z, 1.7, 0.35, C_GOLD_LIGHT, 0.55, 0.095);
    // Radiant golden pillars: one tall central column + four shorter ones around it.
    this.spawnPillar(x, z, 0.56, 7.0, 0, 0.9, PILLAR_GOLD_BODY, PILLAR_GOLD_CORE, PILLAR_GOLD_ACC, 1.32, 0.85);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.6;
      this.spawnPillar(x + Math.cos(a) * 0.85, z + Math.sin(a) * 0.85, 0.34, 4.8 + (i % 2) * 0.9, 0.05 + i * 0.03, 0.75 + i * 0.04, PILLAR_GOLD_BODY, PILLAR_GOLD_CORE, PILLAR_GOLD_ACC, 1.26, 0.7);
    }
    this.spawnPointFlash(x, 1.4, z, C_GOLD_LIGHT, 2.3, 0.34);
    this.spawnPointFlash(x, 2.2, z, C_CREAM, 1.5, 0.48);
    this.risingMotes(x, z, 1.3, C_GOLD, 16);
    this.risingMotes(x, z, 1.0, C_CREAM, 10);
    this.risingMotes(x, z, 0.8, C_GOLD_LIGHT, 8);
    // Radiant motes thrown upward that drift back down around the new zealots.
    this.emitBurst(x, 1.3, z, {
      count: 22,
      colors: [C_GOLD, C_CREAM, C_GOLD_LIGHT, C_HOLY, C_WHITE],
      speedMin: 1.6,
      speedMax: 4.2,
      sizeMin: 0.05,
      sizeMax: 0.13,
      lifeMin: 0.7,
      lifeMax: 1.35,
      gravity: -2.6,
      drag: 0.975,
      upBias: 2.6,
      spread: 0.35,
      radius: 0.35,
    });
  }

  /** Crusader Marshal entrance: orange-gold ground sigil burst (smaller, earthier cousin of bossSpawn). */
  minibossSpawn(x: number, z: number): void {
    this.spawnRuneCircle(x, z, col(1.0, 0.55, 0.2), col(1.0, 0.85, 0.5), 1.3, 3.4, 0.95, 0.12, 1.05, 1.4);
    this.spawnRing(x, z, 0.4, 3.1, C_ORANGE, 0.62, 0.1);
    this.spawnRing(x, z, 0.3, 2.1, C_GOLD, 0.5, 0.105);
    this.spawnRing(x, z, 0.2, 1.25, C_GOLD_LIGHT, 0.38, 0.11);
    this.spawnPointFlash(x, 1.1, z, C_ORANGE, 1.9, 0.32);
    this.spawnPointFlash(x, 1.35, z, C_GOLD_LIGHT, 1.25, 0.4);
    this.risingMotes(x, z, 1.6, C_GOLD, 12);
    this.risingMotes(x, z, 1.2, C_ORANGE, 8);
    this.emitBurst(x, 0.7, z, {
      count: 22,
      colors: [C_ORANGE, C_GOLD, C_GOLD_LIGHT, C_FLAME_GOLD, C_CRIMSON],
      speedMin: 1.8,
      speedMax: 4.8,
      sizeMin: 0.055,
      sizeMax: 0.15,
      lifeMin: 0.42,
      lifeMax: 0.95,
      gravity: 1.6,
      drag: 0.965,
      upBias: 1.1,
      spread: 0.85,
      radius: 0.4,
    });
    this.emitBurst(x, 0.25, z, {
      count: 9,
      colors: [C_DUST, C_SMOKE, C_AMBER_SPARK],
      speedMin: 1.2,
      speedMax: 3.2,
      sizeMin: 0.14,
      sizeMax: 0.28,
      lifeMin: 0.5,
      lifeMax: 0.95,
      gravity: 0.3,
      drag: 0.965,
      upBias: 0.5,
      spread: 0.18,
      radius: 1.0,
    });
  }

  /* ================================================================ */
  /* Weather field + Blood Moon overlay                                */
  /* ================================================================ */

  /** Switch the drifting ambient particle field (fireflies, embers, leaves, mist, snow, ash). */
  setWeather(kind: WeatherKind): void {
    const spec = WEATHER_SPEC[kind] ?? WEATHER_SPEC.fireflies;
    if (this.weatherKind === kind && this.weatherCount > 0) return;
    this.weatherKind = kind;
    this.weatherCount = spec.count;
    this.weatherGeo.setDrawRange(0, spec.count);
    const u = this.weatherMat.uniforms;
    u.uMode.value = spec.mode;
    u.uColorA.value.setRGB(spec.colorA[0], spec.colorA[1], spec.colorA[2]);
    u.uColorB.value.setRGB(spec.colorB[0], spec.colorB[1], spec.colorB[2]);
    u.uYRange.value.set(spec.yMin, spec.yMax);
    u.uOpacity.value = 1;
    u.uIntensity.value = 1;

    this.updateWeatherFocus();
    const half = this.weatherHalf;
    const fx = this.weatherFocusX;
    const fz = this.weatherFocusZ;
    const mode = spec.mode;
    for (let i = 0; i < spec.count; i++) {
      const i3 = i * 3;
      const i4 = i * 4;
      this.weatherData[i4] = rand(spec.sizeMin, spec.sizeMax);
      this.weatherData[i4 + 1] = Math.random();
      this.weatherData[i4 + 2] = rand(spec.alphaMin, spec.alphaMax);
      this.weatherData[i4 + 3] = 0;
      this.weatherPhase[i] = Math.random() * Math.PI * 2;
      let y = rand(spec.yMin, spec.yMax);
      let vx = 0;
      let vy = 0;
      let vz = 0;
      if (mode === 0) {
        // Fireflies: slow wanderers with a mean hover height stored in vy.
        vx = rand(-0.24, 0.24);
        vz = rand(-0.24, 0.24);
        vy = rand(spec.yMin + 0.3, spec.yMax - 0.3);
      } else if (mode === 1) {
        vx = rand(-0.2, 0.2) + 0.06;
        vz = rand(-0.2, 0.2);
        vy = rand(0.35, 0.95);
      } else if (mode === 2) {
        vx = rand(0.7, 1.45);
        vz = rand(0.2, 0.6);
        vy = -rand(0.42, 0.85);
      } else if (mode === 3) {
        vx = rand(-0.25, 0.3) + 0.08;
        vz = rand(-0.18, 0.18);
        vy = -rand(0.62, 1.25);
      } else if (mode === 4) {
        vx = rand(-0.15, 0.2);
        vz = rand(-0.12, 0.12);
        vy = -rand(0.16, 0.42);
      } else {
        vx = rand(0.06, 0.3);
        vz = rand(-0.1, 0.1);
        vy = rand(-0.035, 0.05);
      }
      this.weatherPos[i3] = fx + rand(-half, half);
      this.weatherPos[i3 + 1] = y;
      this.weatherPos[i3 + 2] = fz + rand(-half, half);
      this.weatherVel[i3] = vx;
      this.weatherVel[i3 + 1] = vy;
      this.weatherVel[i3 + 2] = vz;
    }
    this.weatherPosAttr.needsUpdate = true;
    this.weatherDataAttr.needsUpdate = true;
    this.weatherPoints.visible = true;
  }

  /** Compute the ground point at screen centre plus the pixel scale / field half-size. */
  private updateWeatherFocus(): void {
    const cam = this.engine.camera;
    this.tmpVec.set(0, 0, 0).unproject(cam);
    cam.getWorldDirection(this.tmpDir);
    let fx = this.tmpVec.x;
    let fz = this.tmpVec.z;
    if (Math.abs(this.tmpDir.y) > 1e-4) {
      const t = -this.tmpVec.y / this.tmpDir.y;
      fx += this.tmpDir.x * t;
      fz += this.tmpDir.z * t;
    }
    const zoom = cam.zoom || 1;
    const viewH = Math.max(4, (cam.top - cam.bottom) / zoom);
    this.weatherViewH = viewH;
    this.weatherHalf = Math.max(14, Math.min(34, 17 * (viewH / 28)));
    this.weatherFocusX = fx;
    this.weatherFocusZ = fz;
  }

  private updateWeather(dt: number): void {
    const kind = this.weatherKind;
    if (!kind) return;
    const spec = WEATHER_SPEC[kind];
    this.updateWeatherFocus();
    const half = this.weatherHalf;
    const fx = this.weatherFocusX;
    const fz = this.weatherFocusZ;
    const t = this.weatherClock;
    const u = this.weatherMat.uniforms;
    u.uPxPerUnit.value = (this.engine.canvasHeight * this.engine.pixelRatioValue) / Math.max(1, this.weatherViewH);
    u.uCenter.value.set(fx, 0, fz);
    u.uHalf.value.set(half, half);
    u.uTime.value = t;
    const mode = spec.mode;
    const pos = this.weatherPos;
    const vel = this.weatherVel;
    const phase = this.weatherPhase;
    const minX = fx - half;
    const minZ = fz - half;
    const span = half * 2;
    const yMin = spec.yMin;
    const ySpan = spec.yMax - spec.yMin;
    for (let i = 0; i < this.weatherCount; i++) {
      const i3 = i * 3;
      const ph = phase[i];
      let x = pos[i3];
      let y = pos[i3 + 1];
      let z = pos[i3 + 2];
      const vx = vel[i3];
      const vy = vel[i3 + 1];
      const vz = vel[i3 + 2];
      if (mode === 0) {
        // Fireflies: meandering hover, wrapped horizontally around the camera focus.
        x += (vx + Math.sin(t * 0.7 + ph) * 0.4) * dt;
        z += (vz + Math.cos(t * 0.6 + ph * 1.4) * 0.4) * dt;
        y = vy + Math.sin(t * 0.85 + ph * 2.3) * 0.28 + Math.sin(t * 2.2 + ph) * 0.07;
        if (y < yMin) y = yMin;
        else if (y > yMin + ySpan) y = yMin + ySpan;
      } else if (mode === 1) {
        x += (vx + Math.sin(t * 1.2 + ph) * 0.36 + 0.1) * dt;
        z += (vz + Math.cos(t * 1.0 + ph * 1.5) * 0.36) * dt;
        y += vy * dt;
      } else if (mode === 2) {
        x += (vx + Math.sin(t * 1.15 + ph) * 0.55) * dt;
        z += (vz + Math.cos(t * 0.9 + ph * 1.2) * 0.28) * dt;
        y += (vy + Math.sin(t * 2.3 + ph) * 0.16) * dt;
      } else if (mode === 3) {
        x += (vx + Math.sin(t * 0.7 + ph) * 0.24) * dt;
        z += (vz + Math.cos(t * 0.6 + ph * 1.3) * 0.24) * dt;
        y += vy * dt;
      } else if (mode === 4) {
        x += (vx + Math.sin(t * 0.5 + ph) * 0.17) * dt;
        z += (vz + Math.cos(t * 0.45 + ph) * 0.17) * dt;
        y += (vy + Math.sin(t * 0.8 + ph * 1.7) * 0.05) * dt;
      } else {
        x += (vx + Math.sin(t * 0.26 + ph) * 0.1) * dt;
        z += (vz + Math.cos(t * 0.22 + ph * 1.2) * 0.1) * dt;
        y += (vy + Math.sin(t * 0.4 + ph) * 0.05) * dt;
      }
      x = minX + wrapRange(x - minX, span);
      z = minZ + wrapRange(z - minZ, span);
      if (mode !== 0) y = yMin + wrapRange(y - yMin, ySpan);
      pos[i3] = x;
      pos[i3 + 1] = y;
      pos[i3 + 2] = z;
    }
    this.weatherPosAttr.needsUpdate = true;
  }

  private initMoonOverlay(): void {
    const root = document.createElement('div');
    root.className = 'fx-bloodmoon';
    root.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;display:none;opacity:0;z-index:0;';
    const vignette = document.createElement('div');
    vignette.className = 'fx-bloodmoon-vignette';
    vignette.style.cssText = 'position:absolute;inset:0;background:radial-gradient(ellipse at 50% 46%, rgba(255,150,70,0) 30%, rgba(255,90,40,0.10) 54%, rgba(205,26,46,0.30) 78%, rgba(62,0,16,0.64) 100%);';
    root.appendChild(vignette);
    const disc = document.createElement('div');
    disc.className = 'fx-bloodmoon-disc';
    // Anchored to the right playfield margin (~30% down) so it clears the HUD top bar, toasts and bottom spell bar at 720p–1080p.
    disc.style.cssText = 'position:absolute;right:clamp(10px,1.6vw,30px);top:30%;width:clamp(92px,7.2vw,136px);height:clamp(92px,7.2vw,136px);border-radius:50%;will-change:transform;background:radial-gradient(circle at 38% 36%, #ffe6a8 0%, #ffb347 14%, #ff5a2a 38%, #ff1e42 58%, #8a0f28 82%, #3a0412 100%);box-shadow:0 0 34px 10px rgba(255,70,40,0.55), 0 0 88px 20px rgba(255,40,50,0.28), inset -12px -8px 0 4px rgba(18,0,8,0.85);';
    const ring = document.createElement('div');
    ring.style.cssText = 'position:absolute;inset:-18%;border-radius:50%;border:2px dashed rgba(255,214,140,0.5);box-shadow:0 0 16px rgba(255,140,60,0.45);';
    disc.appendChild(ring);
    root.appendChild(disc);
    this.overlay.insertBefore(root, this.overlay.firstChild);
    this.moonRoot = root;
    this.moonDisc = disc;
  }

  /** 0 = hidden, 0 < f <= 1 = fade in the crimson-gold vignette + eclipse disc at opacity f. */
  setBloodMoon(activeFrac: number): void {
    this.moonFrac = Number.isFinite(activeFrac) ? clamp01(activeFrac) : 0;
  }

  private updateMoonOverlay(): void {
    const root = this.moonRoot;
    if (!root) return;
    const f = this.moonFrac;
    if (f <= 0.001) {
      if (this.moonVisible) {
        root.style.display = 'none';
        this.moonVisible = false;
      }
      return;
    }
    if (!this.moonVisible) {
      root.style.display = 'block';
      this.moonVisible = true;
    }
    root.style.opacity = f.toFixed(3);
    if (this.moonDisc) {
      const s = (0.86 + 0.14 * f) * (1 + 0.035 * Math.sin(this.clock * 2.4));
      this.moonDisc.style.transform = `rotate(${(this.clock * 14).toFixed(2)}deg) scale(${s.toFixed(3)})`;
    }
  }

  /**
   * Builds the V2 DOM overlays inside `overlay`:
   *  - `.fx-umbralveil`: subtle indigo/silver vignette + a small crescent glyph in the right playfield
   *    margin (~58% down), clear of the HUD top bar, the Blood Moon eclipse disc (30% down) and the spell bar.
   *  - `.fx-edgeflash`: golden screen-edge flash for Seraph enrage (above vignettes, below popups).
   */
  private initVeilAndFlashOverlays(): void {
    const root = document.createElement('div');
    root.className = 'fx-umbralveil';
    root.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;display:none;opacity:0;z-index:0;';
    const vignette = document.createElement('div');
    vignette.className = 'fx-umbralveil-vignette';
    vignette.style.cssText = 'position:absolute;inset:0;background:radial-gradient(ellipse at 50% 46%, rgba(70,80,220,0) 32%, rgba(58,54,190,0.10) 56%, rgba(30,24,112,0.30) 79%, rgba(6,4,36,0.64) 100%);';
    root.appendChild(vignette);
    const glyph = document.createElement('div');
    glyph.className = 'fx-umbralveil-crescent';
    // Crescent via radial-gradient hole offset to the upper-right; drop-shadow gives a silver glow.
    glyph.style.cssText = 'position:absolute;right:clamp(12px,1.9vw,34px);top:58%;width:clamp(64px,5.2vw,96px);height:clamp(64px,5.2vw,96px);border-radius:50%;will-change:transform;background:radial-gradient(circle at 68% 32%, rgba(0,0,0,0) 0 42%, rgba(160,172,255,0.35) 45%, #93a1ff 56%, #dfe6ff 78%, #ffffff 100%);filter:drop-shadow(0 0 12px rgba(120,136,255,0.75));';
    root.appendChild(glyph);
    this.overlay.insertBefore(root, this.overlay.firstChild);
    this.veilRoot = root;
    this.veilGlyph = glyph;

    const flash = document.createElement('div');
    flash.className = 'fx-edgeflash';
    flash.style.cssText = 'position:absolute;inset:0;pointer-events:none;opacity:0;display:none;z-index:0;background:radial-gradient(ellipse at 50% 50%, rgba(255,224,150,0) 50%, rgba(255,206,112,0.34) 82%, rgba(255,238,190,0.74) 100%);';
    if (this.moonRoot) this.overlay.insertBefore(flash, this.moonRoot);
    else this.overlay.insertBefore(flash, this.overlay.firstChild);
    this.edgeFlashRoot = flash;
  }

  /** 0 = hidden, 0 < f <= 1 = fade in the indigo/silver Umbral Veil vignette + crescent glyph at opacity f. */
  setVeil(activeFrac: number): void {
    this.veilFrac = Number.isFinite(activeFrac) ? clamp01(activeFrac) : 0;
  }

  private updateVeilOverlay(): void {
    const root = this.veilRoot;
    if (!root) return;
    const f = this.veilFrac;
    if (f <= 0.001) {
      if (this.veilVisible) {
        root.style.display = 'none';
        this.veilVisible = false;
      }
      return;
    }
    if (!this.veilVisible) {
      root.style.display = 'block';
      this.veilVisible = true;
    }
    root.style.opacity = f.toFixed(3);
    if (this.veilGlyph) {
      const t = this.clock;
      const s = (0.88 + 0.12 * f) * (1 + 0.04 * Math.sin(t * 1.7));
      const rot = -18 + Math.sin(t * 0.6) * 7;
      this.veilGlyph.style.transform = `translateY(${(Math.sin(t * 0.9) * 5).toFixed(2)}px) rotate(${rot.toFixed(2)}deg) scale(${s.toFixed(3)})`;
    }
  }

  private updateEdgeFlash(dt: number): void {
    const el = this.edgeFlashRoot;
    if (!el) return;
    if (this.edgeFlash > 0.001) {
      this.edgeFlash = Math.max(0, this.edgeFlash - dt * 1.55);
      el.style.display = 'block';
      el.style.opacity = (this.edgeFlash * this.edgeFlash * 0.9).toFixed(3);
    } else if (el.style.display !== 'none') {
      el.style.display = 'none';
    }
  }

  /* ================================================================ */
  /* Range indicator + spell reticles                                 */
  /* ================================================================ */

  showRange(x: number, z: number, radius: number, color: string): void {
    const c = new THREE.Color(color);
    this.rangeMat.color.setRGB(c.r * 1.8, c.g * 1.8, c.b * 1.8);
    this.rangeFillMat.color.setRGB(c.r * 0.9, c.g * 0.9, c.b * 0.9);
    this.rangeGroup.position.set(x, 0.09, z);
    this.rangeRing.scale.set(radius, 1, radius);
    this.rangeFill.scale.set(radius, 1, radius);
    this.rangeGroup.visible = true;
    this.swoopGroup.visible = false;
  }

  hideRange(): void {
    this.rangeGroup.visible = false;
  }

  showMistReticle(x: number, z: number, radius = 3.2): void {
    this.showRange(x, z, radius, PALETTE.crimson);
    this.rangeMat.opacity = 0.95;
    this.rangeFillMat.opacity = 0.16;
  }

  showSwoopReticle(x: number, z: number, angle: number): void {
    this.rangeGroup.visible = false;
    this.swoopGroup.visible = true;
    this.swoopGroup.position.set(x, 0.1, z);
    this.swoopGroup.rotation.y = angle;
  }

  hideSwoopReticle(): void {
    this.swoopGroup.visible = false;
  }

  resetRangeStyle(): void {
    this.rangeMat.opacity = 0.95;
    this.rangeFillMat.opacity = 0.09;
  }

  /* ================================================================ */
  /* DOM popups + blood orbs                                          */
  /* ================================================================ */

  spawnPopup(text: string, x: number, z: number, style: EventPopupStyle): void {
    let view = this.popups.find((p) => !p.active);
    if (!view) {
      if (this.popups.length >= 28) {
        view = this.popups.reduce((a, b) => (a.age / a.life > b.age / b.life ? a : b));
      } else {
        const el = document.createElement('div');
        el.className = 'fx-popup';
        this.overlay.appendChild(el);
        view = { el, x: 0, y: 0, z: 0, age: 0, life: 1, driftX: 0, active: false };
        this.popups.push(view);
      }
    }
    view.active = true;
    view.age = 0;
    view.life = style === 'execute' ? 1.15 : style === 'income' ? 1.35 : style === 'crit' ? 0.8 : 0.95;
    view.x = x;
    view.y = 0.9;
    view.z = z;
    view.driftX = rand(-18, 18);
    view.el.textContent = text;
    view.el.className = `fx-popup fx-${style}`;
    view.el.style.opacity = '0';
  }

  spawnBloodOrb(x: number, z: number): void {
    let view = this.orbs.find((o) => !o.active);
    if (!view) {
      if (this.orbs.length >= 16) return;
      const el = document.createElement('div');
      el.className = 'fx-blood-orb';
      this.overlay.appendChild(el);
      view = { el, x: 0, y: 0, z: 0, age: 0, life: 0.62, arc: 0, active: false };
      this.orbs.push(view);
    }
    view.active = true;
    view.age = 0;
    view.life = rand(0.52, 0.7);
    view.x = x;
    view.y = 0.7;
    view.z = z;
    view.arc = rand(-80, 80);
    view.el.style.opacity = '1';
  }

  private updateDom(dt: number): void {
    const viewportW = this.engine.canvasWidth;
    const viewportH = this.engine.canvasHeight;
    const start = { x: 300, y: 300 };
    for (const p of this.popups) {
      if (!p.active) {
        if (p.el.style.display !== 'none') p.el.style.display = 'none';
        continue;
      }
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        p.el.style.display = 'none';
        continue;
      }
      p.el.style.display = 'block';
      const f = p.age / p.life;
      this.engine.projectToScreen(p.x, p.y, p.z, start);
      const rise = 56 * (1 - Math.pow(1 - f, 2.2));
      const scl = f < 0.14 ? 0.5 + (f / 0.14) * 0.72 : f < 0.28 ? 1.22 - ((f - 0.14) / 0.14) * 0.22 : 1;
      const x = Math.max(40, Math.min(viewportW - 40, start.x + p.driftX * f));
      const y = Math.max(70, Math.min(viewportH - 130, start.y - 22 - rise));
      p.el.style.transform = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${scl.toFixed(3)})`;
      p.el.style.opacity = String(f > 0.68 ? Math.max(0, 1 - (f - 0.68) / 0.32) : Math.min(1, f / 0.08));
    }
    // Blood orbs fly to the HUD blood counter
    const bloodEl = document.getElementById('hud-blood-icon');
    const bloodRect = bloodEl ? bloodEl.getBoundingClientRect() : null;
    const tx = bloodRect ? bloodRect.left + bloodRect.width / 2 : 54;
    const ty = bloodRect ? bloodRect.top + bloodRect.height / 2 : 38;
    for (const o of this.orbs) {
      if (!o.active) {
        if (o.el.style.display !== 'none') o.el.style.display = 'none';
        continue;
      }
      o.age += dt;
      if (o.age >= o.life) {
        o.active = false;
        o.el.style.display = 'none';
        continue;
      }
      o.el.style.display = 'block';
      const f = o.age / o.life;
      this.engine.projectToScreen(o.x, o.y, o.z, start);
      const sx = start.x;
      const sy = start.y;
      const cx = (sx + tx) / 2 + o.arc;
      const cy = Math.min(sy, ty) - 120;
      const e = f * f * (3 - 2 * f);
      const x = (1 - e) * (1 - e) * sx + 2 * (1 - e) * e * cx + e * e * tx;
      const y = (1 - e) * (1 - e) * sy + 2 * (1 - e) * e * cy + e * e * ty;
      o.el.style.transform = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${(1.15 - e * 0.45).toFixed(3)})`;
      o.el.style.opacity = f > 0.9 ? '0.4' : '1';
    }
  }

  /* ================================================================ */
  /* Per-frame update                                                  */
  /* ================================================================ */

  update(dt: number): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    this.clock += safeDt;
    this.weatherClock += safeDt;
    this.updateParticles(safeDt);
    this.updateWeather(safeDt);
    this.updateArcs(safeDt);
    this.updateFlames(safeDt);
    this.updateNovas(safeDt);
    this.updateSigils(safeDt);
    this.updateFlashes(safeDt);
    this.updateBubbles(safeDt);
    this.updateBeamSigils(safeDt);
    this.updatePillars(safeDt);
    this.updateComets(safeDt);
    this.updateRuneCircles(safeDt);
    this.updateScorches(safeDt);
    this.updateBats(safeDt);

    // Slashes
    for (const s of this.slashes) {
      if (!s.active) continue;
      s.age += safeDt;
      const f = Math.min(1, s.age / s.life);
      s.mat.uniforms.uProgress.value = f;
      s.mat.uniforms.uOpacity.value = 1 - Math.max(0, (f - 0.72) / 0.28) * 0.9;
      if (f >= 1) {
        s.active = false;
        s.mesh.visible = false;
      }
    }

    // Rings
    for (const r of this.rings) {
      if (!r.active) continue;
      r.age += safeDt;
      const f = Math.min(1, r.age / r.life);
      const e = 1 - Math.pow(1 - f, 2.2);
      const radius = r.fromRadius + (r.toRadius - r.fromRadius) * e;
      r.mesh.scale.set(radius, 1, radius);
      r.mat.opacity = (1 - f) * 0.9;
      if (f >= 1) {
        r.active = false;
        r.mesh.visible = false;
      }
    }

    // Subtle pulse on range ring / swoop reticle
    if (this.rangeGroup.visible) {
      const t = performance.now() * 0.001;
      this.rangeMat.opacity = (this.rangeFillMat.opacity > 0.12 ? 0.95 : 0.8) + Math.sin(t * 4.0) * 0.096;
    }
    if (this.swoopGroup.visible) {
      const t = performance.now() * 0.001;
      this.swoopMat.opacity = 0.72 + Math.sin(t * 5) * 0.18;
    }

    this.updateMoonOverlay();
    this.updateVeilOverlay();
    this.updateEdgeFlash(safeDt);
    this.updateDom(safeDt);
  }

  /** Remove all DOM popup/orb nodes (used on world teardown). */
  clearDom(): void {
    for (const p of this.popups) p.el.remove();
    for (const o of this.orbs) o.el.remove();
    this.popups = [];
    this.orbs = [];
  }

  dispose(): void {
    this.clearDom();
    if (this.moonRoot) {
      this.moonRoot.remove();
      this.moonRoot = null;
      this.moonDisc = null;
      this.moonVisible = false;
    }
    if (this.veilRoot) {
      this.veilRoot.remove();
      this.veilRoot = null;
      this.veilGlyph = null;
      this.veilVisible = false;
    }
    if (this.edgeFlashRoot) {
      this.edgeFlashRoot.remove();
      this.edgeFlashRoot = null;
      this.edgeFlash = 0;
    }
    this.scene.remove(this.particleMesh);
    this.particleMesh.dispose();
    for (const s of this.slashes) this.scene.remove(s.mesh);
    for (const r of this.rings) this.scene.remove(r.mesh);
    this.scene.remove(this.rangeGroup);
    this.scene.remove(this.swoopGroup);
    for (const [, v] of this.projViews) this.scene.remove(v.group);
    for (const pool of Object.values(this.projPools)) for (const v of pool) this.scene.remove(v.group);
    for (const [, z] of this.zoneViews) this.scene.remove(z.mesh);
    for (const s of this.beamStrands) this.scene.remove(s.mesh);
    for (const v of this.beamVeils) this.scene.remove(v.mesh);
    for (const s of this.beamSigils) this.scene.remove(s.mesh);
    for (const a of this.arcs) this.scene.remove(a.mesh);
    for (const f of this.flames) this.scene.remove(f.mesh);
    for (const n of this.novas) this.scene.remove(n.mesh);
    for (const s of this.sigils) this.scene.remove(s.mesh);
    for (const f of this.flashes) this.scene.remove(f.mesh);
    for (const b of this.bubbles) this.scene.remove(b.mesh);
    for (const p of this.pillars) this.scene.remove(p.mesh);
    for (const c of this.comets) {
      this.scene.remove(c.tail);
      this.scene.remove(c.head);
    }
    for (const c of this.runeCircles) this.scene.remove(c.mesh);
    for (const s of this.scorches) this.scene.remove(s.mesh);
    this.scene.remove(this.batMesh);
    this.batMesh.dispose();
    this.scene.remove(this.weatherPoints);
    for (const g of this.ownedGeo) g.dispose();
    for (const m of this.ownedMat) m.dispose();
    this.ownedGeo.length = 0;
    this.ownedMat.length = 0;
    this.projViews.clear();
    this.projPools = {};
    this.zoneViews.clear();
    this.particles.length = 0;
    this.ambientAcc.clear();
    this.enemyScratch.clear();
    this.weatherKind = null;
    this.weatherCount = 0;
    this.beamSegCount = 0;
  }
}
