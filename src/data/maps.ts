import type {
  Anchor,
  BridgeDef,
  BuildingType,
  CottageDef,
  EnemyType,
  LanePathDef,
  MapDefinition,
  MapId,
  MapTheme,
  PropDef,
  PropKind,
  RavineDef,
  TowerPlotDef,
  VillagePlotDef,
  WeatherKind,
} from '../types';
import { buildLane } from '../sim/pathing';

/**
 * Maps are authored in screen-aligned ground space (h, v):
 *   h = screen-right axis, v = screen-up axis.
 * The camera sits at the lower-v side looking north-east, so a rectangle in
 * (h, v) renders as a crisp horizontal tabletop. We convert to world (x, z)
 * for the simulation & renderer via the helper below.
 */
const R2 = Math.SQRT2;

export function hvToWorld(h: number, v: number): [number, number] {
  return [(h + v) / R2, (h - v) / R2];
}

export function worldToHv(x: number, z: number): [number, number] {
  return [(x + z) / R2, (x - z) / R2];
}

export function hvDirToWorld(dh: number, dv: number): [number, number] {
  return [(dh + dv) / R2, (dh - dv) / R2];
}

/** yaw for a +Z-forward mesh whose front should face the given (h, v) direction. */
export function facingHv(dh: number, dv: number): number {
  const [dx, dz] = hvDirToWorld(dh, dv);
  return Math.atan2(dx, dz);
}

type HV = [number, number];

/* ------------------------------------------------------------------ */
/* Authoring helpers                                                   */
/* ------------------------------------------------------------------ */

interface RectHv {
  minH: number;
  maxH: number;
  minV: number;
  maxV: number;
}

/**
 * Deterministic filler scatter: places `count` props at seeded pseudo-random
 * positions inside `zones`, rejecting any spot that would violate layout
 * clearance rules (roads, plots, village plots, cottages, camp, staging, gate,
 * bounds, ravines, bridges, other props). Feature props are always authored
 * explicitly; scatter only adds organic forest / rubble / graveyard clutter.
 */
interface ScatterSpec {
  zones: RectHv[];
  exclude?: RectHv[];
  palette: { kind: PropKind; weight: number; scale?: [number, number] }[];
  count: number;
  seed: number;
  /** Minimum centre spacing to any other prop (default 1.0). */
  spacing?: number;
}

interface MapDesign {
  id: MapId;
  name: string;
  subtitle: string;
  difficulty: string;
  difficultyScale: number;
  accent: string;
  theme: MapTheme;
  weather: WeatherKind;
  hvBounds: { minH: number; maxH: number; minV: number; maxV: number };
  cameraHv: HV;
  viewHeight: number;
  campAnchorHv: HV;
  campExitHv: HV;
  stagingHv: HV;
  gateBiasRad: number;
  lanes: { id: string; name: string; width: number; allowedEnemies?: EnemyType[]; points: HV[] }[];
  towerPlots: HV[];
  villagePlots: { buildingType: BuildingType; at: HV }[];
  cottages: { at: HV; facing: HV; variant: number; scale?: number }[];
  props: { kind: PropKind; at: HV; rot?: number; scale?: number; variant?: number }[];
  ravines: { center: HV; sizeH: number; sizeV: number; glow?: string }[];
  bridges: { center: HV; sizeH: number; sizeV: number }[];
  scatter?: ScatterSpec[];
}

function normalize2(x: number, y: number): [number, number] {
  const l = Math.hypot(x, y) || 1;
  return [x / l, y / l];
}

function makeRng(seed: number): () => number {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function rectOf(center: HV, sizeH: number, sizeV: number): RectHv {
  return {
    minH: center[0] - sizeH / 2,
    maxH: center[0] + sizeH / 2,
    minV: center[1] - sizeV / 2,
    maxV: center[1] + sizeV / 2,
  };
}

function inRect(h: number, v: number, r: RectHv, pad = 0): boolean {
  return h >= r.minH - pad && h <= r.maxH + pad && v >= r.minV - pad && v <= r.maxV + pad;
}

/** Local camp-space test (matches the warcamp footprint used by the renderer). */
function inCampFootprint(h: number, v: number, campHv: HV, exitHv: HV, pad = 0): boolean {
  const dh = h - campHv[0];
  const dv = v - campHv[1];
  const lx = dh * exitHv[1] - dv * exitHv[0];
  const lz = dh * exitHv[0] + dv * exitHv[1];
  return Math.abs(lx) < 3.5 + pad && Math.abs(lz) < 3.1 + pad;
}

/** Convert a compiled design into a declarative MapDefinition. */
function compileDesign(d: MapDesign): MapDefinition {
  const paths: LanePathDef[] = d.lanes.map((lane) => ({
    id: lane.id,
    name: lane.name,
    width: lane.width,
    allowedEnemies: lane.allowedEnemies,
    waypoints: lane.points.map(([h, v]) => hvToWorld(h, v)),
  }));

  // Derive camp / staging / gate anchors from the real sampled lanes.
  const lanes = paths.map((p, i) => buildLane(p, i));
  const gateLane = lanes[0];
  const gateEnd = gateLane.points[gateLane.points.length - 1];
  const gatePrev = gateLane.points[Math.max(0, gateLane.points.length - 15)];
  const [geh, gev] = worldToHv(gateEnd.x, gateEnd.z);
  const [gph, gpv] = worldToHv(gatePrev.x, gatePrev.z);
  const endDir = normalize2(geh - gph, gev - gpv); // travel direction into gate
  const [endDirWx, endDirWz] = hvDirToWorld(endDir[0], endDir[1]);

  const campWorld = hvToWorld(d.campAnchorHv[0], d.campAnchorHv[1]);
  const stagingWorld = hvToWorld(d.stagingHv[0], d.stagingHv[1]);
  const gateWorld = hvToWorld(geh, gev);

  const campAnchor: Anchor = {
    x: campWorld[0],
    z: campWorld[1],
    rotationY: facingHv(d.campExitHv[0], d.campExitHv[1]),
  };
  const stagingAnchor: Anchor = {
    x: stagingWorld[0],
    z: stagingWorld[1],
    rotationY: campAnchor.rotationY,
  };
  const villageGateAnchor: Anchor = {
    x: gateWorld[0],
    z: gateWorld[1],
    rotationY: Math.atan2(-endDirWx, -endDirWz) + d.gateBiasRad,
  };

  const towerPlots: TowerPlotDef[] = d.towerPlots.map(([h, v], i) => {
    const [x, z] = hvToWorld(h, v);
    return { id: `plot_${i + 1}`, x, z };
  });

  // Gate -> village direction in (h, v) space.
  const [gh, gv] = [geh, gev];
  const facingCam: HV = [0, -1];
  const villagePlots: VillagePlotDef[] = d.villagePlots.map((vp, i) => {
    const [x, z] = hvToWorld(vp.at[0], vp.at[1]);
    const toGate = normalize2(gh - vp.at[0], gv - vp.at[1]);
    const face = normalize2(toGate[0] * 0.55 + facingCam[0] * 0.75, toGate[1] * 0.55 + facingCam[1] * 0.75);
    return {
      id: `village_${i + 1}`,
      buildingType: vp.buildingType,
      x,
      z,
      rotationY: facingHv(face[0], face[1]),
    };
  });

  const cottages: CottageDef[] = d.cottages.map((c) => {
    const [x, z] = hvToWorld(c.at[0], c.at[1]);
    return { x, z, rotationY: facingHv(c.facing[0], c.facing[1]), variant: c.variant, scale: c.scale ?? 1 };
  });

  const propEntries: { kind: PropKind; at: HV; rot?: number; scale?: number; variant?: number }[] = [...d.props];

  const ravines: RavineDef[] = d.ravines.map((r) => {
    const [x, z] = hvToWorld(r.center[0], r.center[1]);
    const def: RavineDef = { x, z, lengthX: r.sizeH, widthZ: r.sizeV };
    if (r.glow) def.glow = r.glow;
    return def;
  });
  const bridges: BridgeDef[] = d.bridges.map((b) => {
    const [x, z] = hvToWorld(b.center[0], b.center[1]);
    return { x, z, sizeX: b.sizeH, sizeZ: b.sizeV, rotationY: 0 };
  });

  /* ---------------- Seeded decorative scatter ---------------- */
  if (d.scatter && d.scatter.length > 0) {
    const b = d.hvBounds;
    const ravineRects = d.ravines.map((r) => rectOf(r.center, r.sizeH, r.sizeV));
    const bridgeRects = d.bridges.map((r) => rectOf(r.center, r.sizeH, r.sizeV));
    const placedHv: HV[] = propEntries.map((p) => p.at);
    // Clearances below are slightly stricter than the validator minimums so maps stay
    // readable and small numeric tweaks do not break validation.
    const LIMITS = {
      boundsPad: 1.0,
      laneEdge: 0.92,
      plot: 2.1,
      village: 2.25,
      camp: 3.25,
      staging: 2.65,
      gate: 2.4,
      cottage: 2.35,
      ravinePad: 0.48,
      bridgePad: 0.28,
      duplicate: 0.32,
    };
    const laneCheck = (x: number, z: number): boolean => {
      for (const lane of lanes) {
        let best = Infinity;
        const pts = lane.points;
        for (let i = 0; i < pts.length - 1; i++) {
          const ax = pts[i].x;
          const az = pts[i].z;
          const abx = pts[i + 1].x - ax;
          const abz = pts[i + 1].z - az;
          const len2 = abx * abx + abz * abz || 1e-9;
          let t = ((x - ax) * abx + (z - az) * abz) / len2;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const dx = x - (ax + abx * t);
          const dz = z - (az + abz * t);
          const d2 = dx * dx + dz * dz;
          if (d2 < best) best = d2;
        }
        if (Math.sqrt(best) - lane.width / 2 < LIMITS.laneEdge) return false;
      }
      return true;
    };

    for (const spec of d.scatter) {
      const rnd = makeRng(spec.seed);
      const totalWeight = spec.palette.reduce((s, p) => s + p.weight, 0);
      const totalArea = spec.zones.reduce((s, z) => s + (z.maxH - z.minH) * (z.maxV - z.minV), 0);
      const spacing = spec.spacing ?? 1.0;
      const maxAttempts = spec.count * 140;
      const offsetHv: HV[] = [];
      let placed = 0;
      for (let attempt = 0; attempt < maxAttempts && placed < spec.count; attempt++) {
        // Pick a zone weighted by area so density stays roughly uniform.
        let pick = rnd() * totalArea;
        let zone = spec.zones[0];
        for (const z of spec.zones) {
          pick -= (z.maxH - z.minH) * (z.maxV - z.minV);
          if (pick <= 0) {
            zone = z;
            break;
          }
        }
        const h = zone.minH + rnd() * (zone.maxH - zone.minH);
        const v = zone.minV + rnd() * (zone.maxV - zone.minV);
        const roll = rnd();

        if (h < b.minH + LIMITS.boundsPad || h > b.maxH - LIMITS.boundsPad) continue;
        if (v < b.minV + LIMITS.boundsPad || v > b.maxV - LIMITS.boundsPad) continue;
        if (spec.exclude && spec.exclude.some((r) => inRect(h, v, r))) continue;
        if (ravineRects.some((r) => inRect(h, v, r, LIMITS.ravinePad))) continue;
        if (bridgeRects.some((r) => inRect(h, v, r, LIMITS.bridgePad))) continue;
        if (inCampFootprint(h, v, d.campAnchorHv, d.campExitHv, 0.45)) continue;
        if (Math.hypot(h - d.campAnchorHv[0], v - d.campAnchorHv[1]) < LIMITS.camp) continue;
        if (Math.hypot(h - d.stagingHv[0], v - d.stagingHv[1]) < LIMITS.staging) continue;
        if (Math.hypot(h - gh, v - gv) < LIMITS.gate) continue;
        if (d.towerPlots.some((p) => Math.hypot(h - p[0], v - p[1]) < LIMITS.plot)) continue;
        if (d.villagePlots.some((p) => Math.hypot(h - p.at[0], v - p.at[1]) < LIMITS.village)) continue;
        if (d.cottages.some((c) => Math.hypot(h - c.at[0], v - c.at[1]) < LIMITS.cottage)) continue;
        let tooClose = false;
        for (const q of placedHv) {
          if (Math.hypot(h - q[0], v - q[1]) < LIMITS.duplicate) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;
        tooClose = false;
        for (const q of offsetHv) {
          if (Math.hypot(h - q[0], v - q[1]) < spacing) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;
        const [wx, wz] = hvToWorld(h, v);
        if (!laneCheck(wx, wz)) continue;

        // Weighted palette pick.
        let w = roll * totalWeight;
        let entry = spec.palette[spec.palette.length - 1];
        for (const p of spec.palette) {
          w -= p.weight;
          if (w <= 0) {
            entry = p;
            break;
          }
        }
        const scale = entry.scale ? Math.round((entry.scale[0] + rnd() * (entry.scale[1] - entry.scale[0])) * 100) / 100 : undefined;
        propEntries.push({ kind: entry.kind, at: [h, v], scale });
        offsetHv.push([h, v]);
        placedHv.push([h, v]);
        placed++;
      }
    }
  }

  const props: PropDef[] = propEntries.map((p) => {
    const [x, z] = hvToWorld(p.at[0], p.at[1]);
    return { kind: p.kind, x, z, rotationY: p.rot, scale: p.scale, variant: p.variant };
  });

  // World AABB enclosing the hv rectangle corners (for lighting rig).
  const corners: HV[] = [
    [d.hvBounds.minH, d.hvBounds.minV],
    [d.hvBounds.minH, d.hvBounds.maxV],
    [d.hvBounds.maxH, d.hvBounds.minV],
    [d.hvBounds.maxH, d.hvBounds.maxV],
  ];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const c of corners) {
    const [x, z] = hvToWorld(c[0], c[1]);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }

  const [camX, camZ] = hvToWorld(d.cameraHv[0], d.cameraHv[1]);

  return {
    id: d.id,
    name: d.name,
    subtitle: d.subtitle,
    difficulty: d.difficulty,
    difficultyScale: d.difficultyScale,
    accent: d.accent,
    theme: d.theme,
    weather: d.weather,
    hvBounds: d.hvBounds,
    bounds: { minX, maxX, minZ, maxZ },
    warcampAnchor: campAnchor,
    stagingAnchor,
    villageGateAnchor,
    paths,
    towerPlots,
    villagePlots,
    cottages,
    props,
    ravines,
    bridges,
    cameraStart: { x: camX, z: camZ, viewHeight: d.viewHeight },
  };
}

/* ================================================================== */
/* MAP 1 — Lantern Hollow (enlarged)                                   */
/* ================================================================== */

const lanternHollow: MapDesign = {
  id: 'lantern_hollow',
  name: 'Lantern Hollow',
  subtitle: 'A moonlit forest hollow where a long S-curve road winds past lantern-lit bends into a cozy village.',
  difficulty: 'Introductory',
  difficultyScale: 1.0,
  accent: '#FFB347',
  theme: 'forest',
  weather: 'fireflies',
  hvBounds: { minH: -24.9, maxH: 24.5, minV: -14.7, maxV: 17.3 },
  cameraHv: [-0.2, 1.3],
  viewHeight: 43.5,
  campAnchorHv: [-20.6, -4.2],
  campExitHv: [1, 0],
  stagingHv: [-16.8, -3.2],
  gateBiasRad: 0,
  lanes: [
    {
      id: 'main',
      name: 'Hollow Road',
      width: 1.9,
      points: [
        [-17.2, -2.2],
        [-14.4, -4.4], // western descent
        [-11.2, -6.8],
        [-7.4, -8.2], // trough of the S
        [-3.6, -7.4],
        [-0.8, -4.6],
        [0.8, -0.8],
        [2.2, 3.0],
        [4.6, 5.6], // crest of the S
        [7.8, 5.6],
        [10.2, 4.2],
        [12.2, 2.2], // eastern dip
        [14.0, 1.6],
        [15.0, 3.2],
        [15.2, 6.2], // village gate
      ],
    },
  ],
  towerPlots: [
    [-15.4, 0.0],
    [-12.4, -2.6],
    [-13.6, -8.6],
    [-9.2, -10.6],
    [-5.0, -11.6],
    [-2.2, -10.6],
    [2.0, -6.8],
    [-2.0, 1.2],
    [-1.2, 4.4],
    [0.6, 6.4],
    [5.4, 9.6],
    [10.8, 7.8],
    [9.0, 0.8],
    [12.2, -1.6],
    [17.6, 3.2],
  ],
  villagePlots: [
    { buildingType: 'winery', at: [12.4, 11.0] },
    { buildingType: 'apothecary', at: [16.4, 10.6] },
    { buildingType: 'belfry', at: [19.6, 12.8] },
  ],
  cottages: [
    { at: [6.8, 13.2], facing: [0.5, -1], variant: 2, scale: 0.85 },
    { at: [9.4, 13.4], facing: [0.35, -1], variant: 0, scale: 0.9 },
    { at: [13.6, 14.4], facing: [0.1, -1], variant: 1, scale: 0.95 },
    { at: [17.6, 14.8], facing: [-0.15, -1], variant: 2, scale: 0.92 },
    { at: [22.0, 14.0], facing: [-0.4, -1], variant: 0, scale: 0.88 },
    { at: [21.8, 9.8], facing: [-0.6, -1], variant: 1, scale: 0.9 },
    { at: [20.8, 4.6], facing: [-1, -0.3], variant: 2, scale: 0.86 },
  ],
  props: [
    // --- Scouting camp perimeter ---
    { kind: 'banner', at: [-17.4, 0.6], rot: 0.4, scale: 1.0 },
    { kind: 'banner', at: [-17.6, -8.6], rot: -0.3, scale: 1.0 },
    { kind: 'signpost', at: [-15.8, -7.0], rot: 0.2, scale: 1.0 },
    { kind: 'woodpile', at: [-19.0, 0.6], rot: 0.2, scale: 1.0 },
    { kind: 'crate', at: [-17.8, 1.8], rot: 0.3, scale: 0.95 },
    { kind: 'barrel', at: [-19.6, 0.2], scale: 0.95 },
    { kind: 'brazier', at: [-18.2, -9.0], scale: 1.0 },
    // --- Lantern posts along the bends ---
    { kind: 'lantern', at: [-14.7, -1.9], scale: 1.0 },
    { kind: 'lantern', at: [-9.9, -9.15], scale: 1.0 },
    { kind: 'lantern', at: [-7.4, -10.3], scale: 1.0 },
    { kind: 'lantern', at: [-3.5, -4.6], scale: 1.0 },
    { kind: 'lantern', at: [-0.2, 1.7], scale: 1.0 },
    { kind: 'lantern', at: [6.2, 7.8], scale: 1.0 },
    { kind: 'lantern', at: [9.7, 6.5], scale: 1.0 },
    { kind: 'lantern', at: [14.0, -0.5], scale: 1.0 },
    { kind: 'lantern', at: [16.9, 5.0], scale: 1.05 },
    { kind: 'lantern', at: [11.2, 9.5], scale: 1.0 },
    { kind: 'lantern', at: [14.4, 9.4], scale: 1.0 },
    { kind: 'lantern', at: [18.4, 9.0], scale: 1.0 },
    { kind: 'lantern', at: [20.2, 11.2], scale: 1.0 },
    // --- Village plaza & market ---
    { kind: 'well', at: [12.6, 8.4], scale: 1.0 },
    { kind: 'stall', at: [18.2, 7.8], rot: 0.3, scale: 1.0 },
    { kind: 'cart', at: [21.8, 7.0], rot: 0.7, scale: 1.0 },
    { kind: 'barrel', at: [19.3, 8.5], scale: 0.95 },
    { kind: 'crate', at: [18.8, 6.9], rot: 0.4, scale: 0.95 },
    { kind: 'barrel', at: [13.4, 9.0], scale: 0.9 },
    { kind: 'woodpile', at: [22.8, 7.4], rot: 0.5, scale: 0.95 },
    { kind: 'brazier', at: [18.9, 10.6], scale: 1.0 },
    { kind: 'banner', at: [18.4, 5.4], rot: -0.4, scale: 1.0 },
    { kind: 'banner', at: [17.4, 8.4], rot: 0.6, scale: 1.0 },
    // --- Farmstead patches & flower bushes ---
    { kind: 'haystack', at: [9.0, 10.6], scale: 1.05 },
    { kind: 'scarecrow', at: [4.4, 11.6], rot: 0.3, scale: 1.0 },
    { kind: 'fence', at: [7.6, 11.2], rot: 0.2, scale: 1.0 },
    { kind: 'fence', at: [10.2, 9.6], rot: 1.4, scale: 1.0 },
    { kind: 'bush', at: [7.2, 9.0], scale: 1.0 },
    { kind: 'bush', at: [11.4, 13.8], scale: 0.95 },
    // --- Graveyard & old shrine in the western hollow ---
    { kind: 'grave', at: [2.4, 12.6], rot: 0.2, scale: 0.85 },
    { kind: 'grave', at: [3.5, 13.2], rot: -0.15, scale: 0.8 },
    { kind: 'grave', at: [1.5, 13.4], rot: 0.1, scale: 0.8 },
    { kind: 'obelisk_ruin', at: [-4.4, 12.6], rot: 0.3, scale: 1.0 },
    { kind: 'shrine', at: [-8.6, 2.6], rot: 0.4, scale: 1.05 },
    { kind: 'ruin', at: [-6.8, 3.8], rot: 0.35, scale: 1.2 },
    { kind: 'mushroom', at: [-9.6, 2.0], scale: 1.1 },
    { kind: 'mushroom', at: [-7.8, 4.9], scale: 0.9 },
    { kind: 'mushroom', at: [-16.4, 2.8], scale: 1.0 },
    { kind: 'stump', at: [-12.8, 9.0], rot: 0.6, scale: 0.9 },
    { kind: 'stump', at: [-6.2, 9.6], rot: 1.8, scale: 0.95 },
  ],
  ravines: [],
  bridges: [],
  scatter: [
    {
      // Forest & wildflower filler around the clearing edges.
      zones: [
        { minH: -23.6, maxH: -16.2, minV: 1.8, maxV: 15.8 }, // far-left forest
        { minH: -23.6, maxH: -15.4, minV: -13.4, maxV: -9.6 }, // bottom-left corner
        { minH: -15.6, maxH: 8.2, minV: -13.4, maxV: -10.6 }, // below the trough
        { minH: 3.2, maxH: 23.2, minV: -13.4, maxV: -3.8 }, // lower-right woods
        { minH: -11.4, maxH: -2.2, minV: 6.4, maxV: 15.6 }, // interior forest north of ruin
        { minH: -4.0, maxH: 7.4, minV: 11.8, maxV: 15.8 }, // top band near farmstead
      ],
      exclude: [{ minH: 8.0, maxH: 24.0, minV: 5.6, maxV: 17.0 }],
      palette: [
        { kind: 'pine', weight: 22, scale: [0.82, 1.2] },
        { kind: 'deadtree', weight: 12, scale: [0.85, 1.15] },
        { kind: 'rock', weight: 13, scale: [0.7, 1.15] },
        { kind: 'bush', weight: 14, scale: [0.8, 1.05] },
        { kind: 'mushroom', weight: 9, scale: [0.8, 1.15] },
        { kind: 'stump', weight: 8, scale: [0.8, 1.0] },
        { kind: 'deadbush', weight: 10, scale: [0.8, 1.05] },
        { kind: 'grave', weight: 4, scale: [0.75, 0.9] },
      ],
      count: 64,
      seed: 1107,
      spacing: 1.0,
    },
  ],
};

/* ================================================================== */
/* MAP 2 — The Sunken Bridge (enlarged)                                */
/* ================================================================== */

const sunkenBridge: MapDesign = {
  id: 'sunken_bridge',
  name: 'The Sunken Bridge',
  subtitle: 'Two ridge roads flank a long glowing abyssal ravine, then merge onto the wide old bridge before the village.',
  difficulty: 'Tactical',
  difficultyScale: 1.08,
  accent: '#5FA8FF',
  theme: 'ravine',
  weather: 'mist',
  hvBounds: { minH: -25.3, maxH: 24.7, minV: -15.7, maxV: 15.7 },
  cameraHv: [-0.3, 0.0],
  viewHeight: 44.5,
  campAnchorHv: [-20.4, 0.0],
  campExitHv: [1, 0],
  stagingHv: [-14.8, 0.0],
  gateBiasRad: 0,
  lanes: [
    {
      id: 'north',
      name: 'North Ridge Road',
      width: 1.65,
      points: [
        [-15.4, 1.4],
        [-14.0, 3.4],
        [-11.6, 4.8],
        [-8.4, 5.4],
        [-4.8, 5.0],
        [-1.0, 5.4],
        [2.4, 5.2],
        [4.6, 4.2], // leaves the ridge toward the bridge
        [6.2, 2.4],
        [7.6, 0.9],
        [8.8, 0.0], // merge point
        [10.6, 0.0],
        [12.2, 0.0],
        [13.8, 0.0], // village gate
      ],
    },
    {
      id: 'south',
      name: 'South Ridge Road',
      width: 1.65,
      points: [
        [-15.4, -1.4],
        [-14.0, -3.4],
        [-11.6, -4.8],
        [-8.4, -5.4],
        [-4.8, -5.0],
        [-1.0, -5.4],
        [2.4, -5.2],
        [4.6, -4.2],
        [6.2, -2.4],
        [7.6, -0.9],
        [8.8, 0.0], // merge point
        [10.6, 0.0],
        [12.2, 0.0],
        [13.8, 0.0], // village gate
      ],
    },
  ],
  towerPlots: [
    // North ridge (6)
    [-15.0, 5.8],
    [-11.4, 8.4],
    [-7.0, 8.8],
    [-2.4, 9.2],
    [2.0, 8.6],
    [5.6, 7.4],
    // South ridge (6)
    [-15.0, -5.8],
    [-11.4, -8.4],
    [-7.0, -8.8],
    [-2.4, -9.2],
    [2.0, -8.6],
    [5.6, -7.4],
    // Bridge landings & choke (4)
    [9.4, 4.2],
    [12.8, 4.4],
    [9.4, -4.2],
    [12.8, -4.4],
  ],
  villagePlots: [
    { buildingType: 'winery', at: [16.4, 5.0] },
    { buildingType: 'apothecary', at: [19.8, 2.6] },
    { buildingType: 'belfry', at: [16.4, -5.0] },
  ],
  cottages: [
    { at: [15.6, 9.4], facing: [0.0, -1], variant: 1, scale: 0.9 },
    { at: [9.4, 9.6], facing: [0.2, -1], variant: 0, scale: 0.86 },
    { at: [20.8, 6.8], facing: [-0.5, -1], variant: 0, scale: 0.88 },
    { at: [22.4, 1.4], facing: [-0.8, -0.6], variant: 2, scale: 0.86 },
    { at: [20.2, -3.8], facing: [-0.5, -1], variant: 0, scale: 0.86 },
    { at: [15.6, -9.4], facing: [0.0, -1], variant: 2, scale: 0.88 },
  ],
  props: [
    // --- Camp supply yard ---
    { kind: 'signpost', at: [-16.4, 4.2], rot: 0.3, scale: 1.0 },
    { kind: 'signpost', at: [-16.4, -4.2], rot: -0.3, scale: 1.0 },
    { kind: 'banner', at: [-17.4, 4.4], rot: 0.5, scale: 1.0 },
    { kind: 'banner', at: [-17.4, -4.4], rot: -0.5, scale: 1.0 },
    { kind: 'woodpile', at: [-19.4, 4.6], rot: 0.2, scale: 1.0 },
    { kind: 'barrel', at: [-20.8, 4.4], scale: 0.95 },
    { kind: 'crate', at: [-18.2, 4.8], rot: 0.4, scale: 0.95 },
    { kind: 'brazier', at: [-19.6, -4.8], scale: 1.0 },
    { kind: 'barrel', at: [-21.2, -4.4], scale: 0.9 },
    // --- Ravine tip & cliff-edge crystals ---
    { kind: 'brazier', at: [-11.9, 0.0], scale: 1.05 },
    { kind: 'crystal', at: [2.2, 3.0], scale: 1.1 },
    { kind: 'crystal', at: [-5.4, -3.0], scale: 1.05 },
    // --- Bridge approach lanterns ---
    { kind: 'lantern', at: [3.2, 6.7], scale: 1.0 },
    { kind: 'lantern', at: [3.2, -6.7], scale: 1.0 },
    { kind: 'lantern', at: [14.0, 3.0], scale: 1.05 },
    { kind: 'lantern', at: [14.0, -3.0], scale: 1.05 },
    { kind: 'brazier', at: [15.2, 3.2], scale: 1.0 },
    { kind: 'brazier', at: [15.2, -3.2], scale: 1.0 },
    { kind: 'banner', at: [13.2, 2.6], rot: 0.6, scale: 1.0 },
    { kind: 'banner', at: [13.2, -2.6], rot: -0.6, scale: 1.0 },
    // --- Village square ---
    { kind: 'well', at: [18.2, 0.0], scale: 1.0 },
    { kind: 'stall', at: [21.6, 4.6], rot: 0.4, scale: 1.0 },
    { kind: 'cart', at: [22.6, -4.4], rot: 0.8, scale: 1.0 },
    { kind: 'barrel', at: [23.1, 6.0], scale: 0.95 },
    { kind: 'crate', at: [22.9, 5.0], rot: 0.2, scale: 0.95 },
    { kind: 'lantern', at: [14.6, 7.6], scale: 1.0 },
    { kind: 'lantern', at: [19.2, 5.2], scale: 1.0 },
    { kind: 'lantern', at: [19.0, -2.2], scale: 1.0 },
    { kind: 'lantern', at: [17.8, -8.4], scale: 1.0 },
    { kind: 'bush', at: [17.4, 7.4], scale: 1.0 },
    { kind: 'bush', at: [14.8, 12.2], scale: 0.95 },
    { kind: 'bush', at: [20.4, -10.0], scale: 0.95 },
    // --- Farmsteads & ridge landmarks ---
    { kind: 'haystack', at: [22.4, 8.8], scale: 1.05 },
    { kind: 'fence', at: [20.4, 9.6], rot: 0.2, scale: 1.0 },
    { kind: 'fence', at: [18.6, 10.0], rot: 0.2, scale: 1.0 },
    { kind: 'shrine', at: [-9.4, 7.4], rot: 0.2, scale: 1.0 },
    { kind: 'ruin', at: [-19.6, 9.8], rot: 0.5, scale: 1.2 },
    { kind: 'grave', at: [-17.6, 8.8], rot: 0.2, scale: 0.85 },
    { kind: 'grave', at: [-16.6, 10.2], rot: -0.1, scale: 0.8 },
    { kind: 'grave', at: [-18.6, 11.2], rot: 0.15, scale: 0.8 },
    { kind: 'mushroom', at: [-21.4, 7.6], scale: 1.05 },
    { kind: 'mushroom', at: [-20.8, -7.2], scale: 1.0 },
    { kind: 'mushroom', at: [7.6, 11.6], scale: 1.0 },
    { kind: 'stump', at: [-12.8, -11.4], rot: 0.8, scale: 0.9 },
    { kind: 'stump', at: [-6.0, 12.4], rot: 0.3, scale: 0.9 },
  ],
  ravines: [{ center: [-0.6, 0.0], sizeH: 21.4, sizeV: 4.7, glow: '#6C8CFF' }],
  bridges: [{ center: [8.4, 0.0], sizeH: 8.4, sizeV: 6.2 }],
  scatter: [
    {
      // Pines, boulders and cliff scrub along the outer ridges.
      zones: [
        { minH: -24.4, maxH: -16.6, minV: 5.8, maxV: 14.6 },
        { minH: -24.4, maxH: -16.6, minV: -14.6, maxV: -5.8 },
        { minH: -12.6, maxH: 12.4, minV: 9.8, maxV: 14.6 },
        { minH: -12.6, maxH: 12.4, minV: -14.6, maxV: -9.8 },
        { minH: 13.4, maxH: 24.0, minV: 11.4, maxV: 14.6 },
        { minH: 13.4, maxH: 24.0, minV: -14.6, maxV: -11.4 },
      ],
      exclude: [{ minH: 13.0, maxH: 24.4, minV: -11.0, maxV: 11.0 }],
      palette: [
        { kind: 'pine', weight: 22, scale: [0.82, 1.18] },
        { kind: 'deadtree', weight: 12, scale: [0.85, 1.15] },
        { kind: 'rock', weight: 16, scale: [0.72, 1.15] },
        { kind: 'bush', weight: 12, scale: [0.8, 1.05] },
        { kind: 'mushroom', weight: 9, scale: [0.8, 1.15] },
        { kind: 'stump', weight: 8, scale: [0.8, 1.0] },
        { kind: 'deadbush', weight: 11, scale: [0.8, 1.05] },
        { kind: 'grave', weight: 4, scale: [0.75, 0.9] },
        { kind: 'crystal', weight: 4, scale: [0.8, 1.1] },
      ],
      count: 66,
      seed: 2203,
      spacing: 1.0,
    },
  ],
};

/* ================================================================== */
/* MAP 3 — Moonlit Crossroads (enlarged)                               */
/* ================================================================== */

const moonlitCrossroads: MapDesign = {
  id: 'moonlit_crossroads',
  name: 'Moonlit Crossroads',
  subtitle: 'The west highway grinds around the ruined shrine while fast raiders sprint down the short rocky flank east of it.',
  difficulty: 'Expert',
  difficultyScale: 1.15,
  accent: '#B67CFF',
  theme: 'crossroads',
  weather: 'leaves',
  hvBounds: { minH: -23.8, maxH: 23.8, minV: -22.4, maxV: 21.3 },
  cameraHv: [0, -0.4],
  viewHeight: 54.5,
  campAnchorHv: [0.0, 16.4],
  campExitHv: [0, -1],
  stagingHv: [0.0, 11.4],
  gateBiasRad: 0,
  lanes: [
    {
      id: 'main',
      name: 'West Highway',
      width: 1.95,
      // Heavy & armored crusaders (plus militia/zealot/crossbowman); never torchbearers.
      allowedEnemies: ['militia', 'knight', 'witch_hunter', 'crossbowman', 'cleric', 'paladin', 'battering_ram', 'inquisitor', 'zealot'],
      points: [
        [-2.0, 12.4],
        [-4.8, 10.8],
        [-8.4, 9.6],
        [-12.6, 9.2],
        [-16.0, 7.2],
        [-17.8, 3.8],
        [-18.2, -0.2], // western sweep
        [-17.4, -4.0],
        [-15.2, -7.0],
        [-11.4, -8.2],
        [-7.6, -8.8],
        [-4.8, -7.8],
        [-2.2, -8.4],
        [0.0, -9.8], // merge
        [0.0, -11.4],
        [0.0, -13.0], // village gate
      ],
    },
    {
      id: 'flank',
      name: 'Rocky Flank',
      width: 1.35,
      // Fast / light raiders only.
      allowedEnemies: ['torchbearer', 'militia', 'zealot', 'crossbowman'],
      points: [
        [2.0, 12.4],
        [4.6, 10.8],
        [7.6, 9.4],
        [10.4, 7.2],
        [11.6, 4.0],
        [11.4, 0.6],
        [10.2, -2.4],
        [8.0, -4.4],
        [6.0, -6.6],
        [3.6, -8.0],
        [1.6, -8.8],
        [0.0, -9.8], // merge
        [0.0, -11.4],
        [0.0, -13.0], // village gate
      ],
    },
  ],
  // Plot order is interleaved main / flank on purpose: the greedy playtest AI breaks equal-coverage
  // ties by array order, so alternating the rings keeps its opening roster split across both lanes.
  towerPlots: [
    // West highway ring (main lane)
    [-14.2, 5.0], // 1
    // Rocky flank ring (flank lane)
    [8.2, 3.6], // 2
    [8.4, 0.2], // 3
    [6.2, -2.2], // 4
    // West highway ring continues
    [-15.2, 1.0], // 5
    [-14.6, -3.0], // 6
    [-12.4, -5.2], // 7
    [-8.6, -5.4], // 8
    [-4.8, -5.2], // 9
    [3.0, -4.6], // 10 (flank foot + merge)
    // Fork island framing the ruined shrine
    [-4.6, 8.0], // 11
    [4.2, 7.6], // 12
    // Outer arcs
    [-8.6, 12.6], // 13
    [5.8, 13.6], // 14
    [-15.6, 11.0], // 15
    [-20.9, 2.2], // 16
    [-20.9, -2.4], // 17
    [-16.6, -9.4], // 18
  ],
  villagePlots: [
    { buildingType: 'winery', at: [-5.0, -16.6] },
    { buildingType: 'apothecary', at: [0.2, -17.4] },
    { buildingType: 'belfry', at: [5.4, -16.4] },
  ],
  cottages: [
    { at: [-15.6, -15.2], facing: [0.6, -1], variant: 1, scale: 0.86 },
    { at: [-10.8, -18.4], facing: [0.45, -1], variant: 2, scale: 0.88 },
    { at: [-4.6, -20.0], facing: [0.2, -1], variant: 0, scale: 0.86 },
    { at: [1.8, -20.0], facing: [-0.1, -1], variant: 1, scale: 0.9 },
    { at: [7.8, -19.8], facing: [-0.35, -1], variant: 0, scale: 0.88 },
    { at: [12.0, -16.8], facing: [-0.7, -1], variant: 2, scale: 0.84 },
    { at: [14.4, -12.6], facing: [-0.8, -1], variant: 1, scale: 0.85 },
  ],
  props: [
    // --- Warcamp gate ---
    { kind: 'banner', at: [-4.3, 17.0], rot: 0.5, scale: 1.0 },
    { kind: 'banner', at: [4.3, 17.0], rot: -0.5, scale: 1.0 },
    { kind: 'crate', at: [-4.4, 15.2], rot: 0.3, scale: 0.95 },
    { kind: 'crate', at: [4.4, 15.2], rot: -0.2, scale: 0.95 },
    { kind: 'barrel', at: [-4.6, 13.8], scale: 0.95 },
    { kind: 'barrel', at: [4.0, 14.6], scale: 0.95 },
    { kind: 'signpost', at: [-5.6, 15.8], rot: 0.3, scale: 1.0 },
    { kind: 'signpost', at: [5.6, 15.8], rot: -0.3, scale: 1.0 },
    { kind: 'brazier', at: [-2.8, 20.0], scale: 1.0 },
    { kind: 'woodpile', at: [2.8, 20.0], rot: 0.2, scale: 1.0 },
    { kind: 'brazier', at: [5.0, 18.6], scale: 1.0 },
    // --- Fork island: ruined shrine ---
    { kind: 'ruin', at: [0.0, 9.0], rot: 0.25, scale: 1.35 },
    { kind: 'obelisk_ruin', at: [-0.6, 5.8], rot: 0.2, scale: 1.0 },
    { kind: 'brazier', at: [1.4, 5.6], scale: 1.0 },
    { kind: 'lantern', at: [1.8, 9.6], scale: 1.0 },
    { kind: 'lantern', at: [-1.8, 9.8], scale: 1.0 },
    // --- Highway roadside lanterns ---
    { kind: 'lantern', at: [-10.6, 11.0], scale: 1.0 },
    { kind: 'lantern', at: [-18.5, 6.3], scale: 1.0 },
    { kind: 'lantern', at: [-20.2, -0.1], scale: 1.0 },
    { kind: 'lantern', at: [-13.8, -9.3], scale: 1.0 },
    { kind: 'lantern', at: [-5.6, -10.4], scale: 1.0 },
    // --- Flank roadside lanterns ---
    { kind: 'lantern', at: [12.6, 6.2], scale: 1.0 },
    { kind: 'lantern', at: [12.6, -1.1], scale: 1.0 },
    { kind: 'lantern', at: [5.7, -8.8], scale: 1.0 },
    { kind: 'lantern', at: [1.9, -11.4], scale: 1.0 },
    { kind: 'lantern', at: [-1.9, -11.4], scale: 1.0 },
    // --- Gate banners & village lanterns ---
    { kind: 'banner', at: [-3.2, -11.6], rot: 0.5, scale: 1.0 },
    { kind: 'banner', at: [3.2, -11.6], rot: -0.5, scale: 1.0 },
    { kind: 'lantern', at: [-7.4, -14.8], scale: 1.0 },
    { kind: 'lantern', at: [7.8, -14.6], scale: 1.0 },
    { kind: 'lantern', at: [-12.4, -14.2], scale: 1.0 },
    { kind: 'lantern', at: [12.6, -14.6], scale: 1.0 },
    // --- Village plaza ---
    { kind: 'well', at: [-2.4, -16.2], scale: 1.0 },
    { kind: 'stall', at: [2.6, -16.0], rot: 0.2, scale: 1.0 },
    { kind: 'cart', at: [-8.4, -15.6], rot: 0.6, scale: 1.0 },
    { kind: 'barrel', at: [3.2, -17.8], scale: 0.95 },
    { kind: 'crate', at: [-2.6, -19.0], rot: 0.3, scale: 0.95 },
    { kind: 'haystack', at: [8.6, -17.2], scale: 1.05 },
    { kind: 'fence', at: [10.2, -18.6], rot: 0.2, scale: 1.0 },
    { kind: 'scarecrow', at: [-8.0, -20.2], rot: 0.2, scale: 1.0 },
    { kind: 'bush', at: [-12.6, -17.0], scale: 1.0 },
    { kind: 'bush', at: [6.4, -13.9], scale: 0.95 },
    { kind: 'bush', at: [-3.0, -14.6], scale: 0.95 },
    // --- West graveyard & outer ruins ---
    { kind: 'grave', at: [-20.4, -8.2], rot: 0.15, scale: 0.85 },
    { kind: 'grave', at: [-21.4, -10.0], rot: -0.1, scale: 0.8 },
    { kind: 'grave', at: [-19.4, -10.4], rot: 0.2, scale: 0.8 },
    { kind: 'ruin', at: [-21.0, -14.4], rot: 0.4, scale: 1.25 },
    { kind: 'ruin', at: [18.4, 16.6], rot: 0.6, scale: 1.2 },
    // --- Rocky flank crystals & scrub ---
    { kind: 'crystal', at: [13.9, 3.4], scale: 1.15 },
    { kind: 'crystal', at: [12.6, -4.6], scale: 1.1 },
    { kind: 'mushroom', at: [-19.8, 5.4], scale: 1.05 },
    { kind: 'mushroom', at: [-21.6, 9.6], scale: 1.0 },
    { kind: 'mushroom', at: [16.2, 9.2], scale: 1.0 },
    { kind: 'stump', at: [-11.4, 13.6], rot: 0.5, scale: 0.9 },
    { kind: 'stump', at: [11.8, 10.8], rot: 1.2, scale: 0.9 },
  ],
  ravines: [],
  bridges: [],
  scatter: [
    {
      // Autumn forest ring, rocky scrub and old graves outside the fork loops.
      zones: [
        { minH: -23.0, maxH: -13.4, minV: 12.6, maxV: 20.4 }, // outer north-west
        { minH: -23.0, maxH: -14.2, minV: -14.6, maxV: -10.6 }, // west-bottom corner
        { minH: -23.0, maxH: -17.6, minV: -20.9, maxV: -15.2 }, // beyond C6
        { minH: -23.0, maxH: -21.4, minV: -6.6, maxV: 8.2 }, // far-west tree line
        { minH: -16.2, maxH: -4.8, minV: 0.8, maxV: 6.2 }, // inside highway loop
        { minH: -11.0, maxH: 3.0, minV: -4.4, maxV: -0.8 }, // island south meadow
        { minH: -3.6, maxH: 4.8, minV: 4.0, maxV: 7.6 }, // shrine island scrub
        { minH: 12.6, maxH: 23.0, minV: -10.4, maxV: 15.2 }, // outer east forest
        { minH: 6.8, maxH: 23.0, minV: 15.8, maxV: 20.4 }, // north-east woods
        { minH: 17.6, maxH: 23.0, minV: -20.9, maxV: -13.8 }, // south-east corner
      ],
      exclude: [
        { minH: -17.8, maxH: 17.2, minV: -21.9, maxV: -13.2 }, // keep village tidy
        { minH: -6.4, maxH: 6.4, minV: 12.8, maxV: 20.9 }, // camp forecourt
      ],
      palette: [
        { kind: 'pine', weight: 19, scale: [0.82, 1.18] },
        { kind: 'deadtree', weight: 14, scale: [0.85, 1.15] },
        { kind: 'rock', weight: 17, scale: [0.72, 1.15] },
        { kind: 'bush', weight: 11, scale: [0.8, 1.05] },
        { kind: 'mushroom', weight: 9, scale: [0.8, 1.15] },
        { kind: 'stump', weight: 7, scale: [0.8, 1.0] },
        { kind: 'deadbush', weight: 12, scale: [0.8, 1.05] },
        { kind: 'grave', weight: 5, scale: [0.75, 0.9] },
        { kind: 'crystal', weight: 4, scale: [0.8, 1.1] },
      ],
      count: 68,
      seed: 3307,
      spacing: 1.0,
    },
  ],
};

/* ================================================================== */
/* MAP 4 — Emberfall Quarry                                            */
/* ================================================================== */

const emberfallQuarry: MapDesign = {
  id: 'emberfall_quarry',
  name: 'Emberfall Quarry',
  subtitle: 'A molten fissure splits the quarry. The long upper road sweeps the terraces while the lower cutting runs short — both cross burning bridges to the village gate.',
  difficulty: 'Advanced',
  difficultyScale: 1.22,
  accent: '#FF8A3C',
  theme: 'quarry',
  weather: 'embers',
  hvBounds: { minH: -25.9, maxH: 26.4, minV: -17.8, maxV: 17.9 },
  cameraHv: [0.2, 0.1],
  viewHeight: 53.5,
  campAnchorHv: [-21.0, 0.0],
  campExitHv: [1, 0],
  stagingHv: [-15.6, 0.0],
  gateBiasRad: 0,
  lanes: [
    {
      id: 'upper',
      name: 'Upper Quarry Road',
      width: 1.75,
      points: [
        [-16.2, 2.0],
        [-14.6, 4.8],
        [-11.8, 7.2],
        [-8.2, 9.0],
        [-4.2, 9.6],
        [-0.6, 9.4],
        [2.6, 9.4], // upper bridge approach
        [5.0, 9.4], // upper bridge
        [7.4, 9.4],
        [9.4, 9.4], // bridge landing
        [11.8, 8.8],
        [13.6, 7.0],
        [14.6, 4.6],
        [14.9, 2.2],
        [15.6, 0.0], // merge before the gate
        [17.4, 0.0], // village gate
      ],
    },
    {
      id: 'lower',
      name: 'Lower Cutting',
      width: 1.75,
      points: [
        [-16.2, -2.0],
        [-14.4, -4.6],
        [-11.6, -6.4],
        [-8.2, -7.6],
        [-4.6, -8.4],
        [-1.0, -8.4],
        [2.6, -8.4], // lower bridge approach
        [5.0, -8.4], // lower bridge
        [7.4, -8.4],
        [9.4, -8.4], // bridge landing
        [11.8, -7.8],
        [13.6, -6.2],
        [14.6, -4.0],
        [14.9, -1.8],
        [15.6, 0.0], // merge before the gate
        [17.4, 0.0], // village gate
      ],
    },
  ],
  towerPlots: [
    // Upper terrace (north of the upper road)
    [-11.6, 10.4],
    [-4.6, 13.0],
    [0.2, 12.8],
    [4.8, 13.6],
    [10.8, 12.4],
    // Quarry floor between the fork arms
    [-12.0, 3.6],
    [-8.2, 5.0],
    [0.4, -5.2],
    // Lower cutting (south side)
    [-11.8, -9.6],
    [-7.4, -11.0],
    [-2.8, -11.4],
    [1.8, -11.6],
    [10.8, -11.4],
    [13.6, -10.2],
    // Bridge landings & gate wedge
    [9.8, 6.0],
    [9.8, -5.6],
    [12.6, 1.4],
    [12.6, -1.4],
  ],
  villagePlots: [
    { buildingType: 'winery', at: [20.4, 4.4] },
    { buildingType: 'apothecary', at: [23.4, 0.0] },
    { buildingType: 'belfry', at: [20.4, -4.4] },
  ],
  cottages: [
    { at: [23.8, 8.6], facing: [-0.5, -1], variant: 1, scale: 0.9 },
    { at: [20.8, 9.6], facing: [0.0, -1], variant: 2, scale: 0.86 },
    { at: [18.8, 6.8], facing: [-0.6, -1], variant: 0, scale: 0.84 },
    { at: [18.8, -6.8], facing: [-0.6, -1], variant: 2, scale: 0.84 },
    { at: [20.8, -9.6], facing: [0.0, -1], variant: 1, scale: 0.86 },
    { at: [24.0, -8.6], facing: [-0.5, -1], variant: 0, scale: 0.88 },
  ],
  props: [
    // --- Camp quarry yard ---
    { kind: 'signpost', at: [-16.8, 5.0], rot: 0.3, scale: 1.0 },
    { kind: 'signpost', at: [-16.8, -5.0], rot: -0.3, scale: 1.0 },
    { kind: 'crate', at: [-18.6, 4.6], rot: 0.3, scale: 0.95 },
    { kind: 'barrel', at: [-19.8, 4.5], scale: 0.95 },
    { kind: 'barrel', at: [-18.0, 5.5], scale: 0.9 },
    { kind: 'banner', at: [-17.6, 6.4], rot: 0.4, scale: 1.0 },
    { kind: 'crate', at: [-19.8, -4.4], rot: -0.2, scale: 0.95 },
    { kind: 'barrel', at: [-18.6, -4.6], scale: 0.95 },
    { kind: 'brazier', at: [-18.4, -6.2], scale: 1.0 },
    { kind: 'banner', at: [-17.0, -6.5], rot: -0.4, scale: 1.0 },
    { kind: 'brazier', at: [-20.0, 5.0], scale: 1.0 },
    // --- Roadside lanterns ---
    { kind: 'lantern', at: [-16.9, 4.25], scale: 1.0 },
    { kind: 'lantern', at: [-14.3, 7.3], scale: 1.0 },
    { kind: 'lantern', at: [-13.6, 1.2], scale: 1.05 },
    { kind: 'lantern', at: [-6.2, 11.0], scale: 1.0 },
    { kind: 'lantern', at: [-2.4, 11.2], scale: 1.0 },
    { kind: 'lantern', at: [11.4, 10.9], scale: 1.0 },
    { kind: 'lantern', at: [15.7, 6.5], scale: 1.0 },
    { kind: 'lantern', at: [-12.1, -4.0], scale: 1.0 },
    { kind: 'lantern', at: [-0.4, -10.2], scale: 1.0 },
    { kind: 'lantern', at: [11.6, -9.7], scale: 1.0 },
    { kind: 'lantern', at: [15.7, -5.8], scale: 1.0 },
    // --- Gate & village lanterns ---
    { kind: 'lantern', at: [16.4, 3.6], scale: 1.05 },
    { kind: 'lantern', at: [16.4, -3.6], scale: 1.05 },
    { kind: 'lantern', at: [22.2, 7.2], scale: 1.0 },
    { kind: 'lantern', at: [22.2, -7.2], scale: 1.0 },
    { kind: 'lantern', at: [23.8, 2.6], scale: 1.0 },
    { kind: 'lantern', at: [23.8, -2.6], scale: 1.0 },
    // --- Bridge mouths & braziers ---
    { kind: 'brazier', at: [2.4, 7.6], scale: 1.0 },
    { kind: 'brazier', at: [2.4, -6.2], scale: 1.0 },
    { kind: 'brazier', at: [9.4, 11.4], scale: 1.0 },
    { kind: 'brazier', at: [9.2, -10.8], scale: 1.0 },
    // --- Molten crystal outcrops along the fissure ---
    { kind: 'crystal', at: [2.8, 6.6], scale: 1.15 },
    { kind: 'crystal', at: [2.6, -5.4], scale: 1.1 },
    { kind: 'crystal', at: [9.2, 2.6], scale: 1.2 },
    { kind: 'crystal', at: [9.3, -3.0], scale: 1.1 },
    // --- Quarry floor: ruined shrine, carts, crates & bones ---
    { kind: 'ruin', at: [-9.0, 0.4], rot: 0.3, scale: 1.25 },
    { kind: 'cart', at: [-5.6, 1.4], rot: 0.5, scale: 1.0 },
    { kind: 'crate', at: [-11.4, 0.6], rot: 0.2, scale: 0.95 },
    { kind: 'barrel', at: [-11.9, -0.4], scale: 0.95 },
    { kind: 'woodpile', at: [-6.6, -2.4], rot: 0.3, scale: 0.95 },
    { kind: 'bones', at: [-3.2, 2.4], rot: 0.6, scale: 0.95 },
    { kind: 'bones', at: [-7.8, -3.6], rot: 1.1, scale: 0.9 },
    { kind: 'crystal', at: [-0.6, 1.8], scale: 1.0 },
    { kind: 'crystal', at: [1.6, 3.4], scale: 0.95 },
    // --- Upper terrace landmarks ---
    { kind: 'obelisk_ruin', at: [4.4, 15.4], rot: 0.1, scale: 1.05 },
    { kind: 'arch', at: [11.6, 15.0], rot: 0.1, scale: 1.05 },
    { kind: 'pillar', at: [6.8, 14.2], rot: 0.2, scale: 1.0 },
    { kind: 'pillar', at: [7.9, 14.9], rot: -0.1, scale: 0.95 },
    { kind: 'cart', at: [8.6, 15.0], rot: 0.9, scale: 1.0 },
    { kind: 'well', at: [13.8, 15.4], rot: 0.3, scale: 1.0 },
    { kind: 'fence', at: [12.6, 13.8], rot: 0.15, scale: 1.0 },
    // --- Gate statues & village square ---
    { kind: 'statue', at: [16.6, 5.0], rot: 0.2, scale: 1.0 },
    { kind: 'statue', at: [16.6, -5.0], rot: -0.2, scale: 1.0 },
    { kind: 'statue', at: [21.0, 12.4], rot: 0.4, scale: 1.0 },
    { kind: 'banner', at: [20.2, 1.6], rot: 0.5, scale: 1.0 },
    { kind: 'banner', at: [20.2, -1.6], rot: -0.5, scale: 1.0 },
    { kind: 'banner', at: [16.0, 7.4], rot: 0.5, scale: 1.0 },
    { kind: 'well', at: [21.6, 0.0], scale: 1.0 },
    { kind: 'stall', at: [21.5, 2.9], rot: 0.2, scale: 1.0 },
    { kind: 'haystack', at: [22.8, 11.0], scale: 1.05 },
    { kind: 'fence', at: [22.8, 12.9], rot: 0.1, scale: 1.0 },
    { kind: 'cart', at: [23.4, 4.6], rot: 0.7, scale: 0.95 },
    { kind: 'barrel', at: [22.8, -3.2], scale: 0.95 },
    { kind: 'crate', at: [22.4, -5.0], rot: 0.4, scale: 0.95 },
    { kind: 'brazier', at: [23.4, -11.0], scale: 1.0 },
    { kind: 'bush', at: [21.8, -11.8], scale: 0.95 },
    // --- Outer pines & dead trees ---
    { kind: 'pine', at: [-21.6, 8.4], scale: 1.1 },
    { kind: 'deadtree', at: [-22.4, -7.8], rot: 0.8, scale: 1.05 },
  ],
  ravines: [
    { center: [6.0, 0.0], sizeH: 4.2, sizeV: 24.6, glow: '#FF5A1E' }, // molten fissure
    { center: [-9.6, 14.2], sizeH: 5.0, sizeV: 2.8, glow: '#FF7A2A' }, // lava pool on the upper terrace
  ],
  bridges: [
    { center: [6.0, 9.4], sizeH: 6.2, sizeV: 3.8 }, // upper crossing
    { center: [6.0, -8.4], sizeH: 6.2, sizeV: 3.8 }, // lower crossing
  ],
  scatter: [
    {
      // Quarried rubble, crystal veins, bones and scrub on the terraces & floor.
      zones: [
        { minH: -25.0, maxH: -13.4, minV: 6.8, maxV: 16.6 }, // north-west terrace
        { minH: -25.0, maxH: -13.4, minV: -16.6, maxV: -7.0 }, // south-west cutting
        { minH: -24.8, maxH: -16.4, minV: -6.4, maxV: 6.4 }, // around the camp
        { minH: -13.8, maxH: 2.8, minV: -4.8, maxV: 4.6 }, // quarry floor between the roads
        { minH: -13.8, maxH: 2.6, minV: 10.8, maxV: 16.6 }, // upper terrace west
        { minH: 7.4, maxH: 17.0, minV: 11.2, maxV: 16.6 }, // upper terrace east
        { minH: 7.4, maxH: 17.0, minV: -16.6, maxV: -12.2 }, // lower terrace east
        { minH: -12.8, maxH: 7.0, minV: -16.6, maxV: -13.2 }, // lower terrace west
      ],
      exclude: [{ minH: 17.6, maxH: 26.2, minV: -11.6, maxV: 11.6 }],
      palette: [
        { kind: 'rock', weight: 20, scale: [0.8, 1.25] },
        { kind: 'crystal', weight: 12, scale: [0.8, 1.2] },
        { kind: 'bones', weight: 10, scale: [0.8, 1.0] },
        { kind: 'pillar', weight: 9, scale: [0.85, 1.15] },
        { kind: 'deadbush', weight: 10, scale: [0.8, 1.1] },
        { kind: 'deadtree', weight: 9, scale: [0.85, 1.15] },
        { kind: 'pine', weight: 7, scale: [0.8, 1.1] },
        { kind: 'crate', weight: 6, scale: [0.8, 1.0] },
        { kind: 'barrel', weight: 6, scale: [0.8, 1.0] },
        { kind: 'woodpile', weight: 4, scale: [0.85, 1.0] },
        { kind: 'fence', weight: 4, scale: [0.9, 1.05] },
        { kind: 'ruin', weight: 2, scale: [1.0, 1.2] },
        { kind: 'obelisk_ruin', weight: 1, scale: [0.9, 1.05] },
        { kind: 'brazier', weight: 3, scale: [0.9, 1.05] },
      ],
      count: 64,
      seed: 4411,
      spacing: 1.0,
    },
  ],
};

/* ================================================================== */
/* MAP 5 — The Drowned Abbey                                           */
/* ================================================================== */

const drownedAbbey: MapDesign = {
  id: 'drowned_abbey',
  name: 'The Drowned Abbey',
  subtitle: 'Flooded cloisters split three pilgrim roads — nave, cloister walk and crypt passage — before stone bridges over the glowing moat reunite them at the abbey gate.',
  difficulty: 'Nightmare',
  difficultyScale: 1.32,
  accent: '#5CFFB0',
  theme: 'abbey',
  weather: 'mist',
  hvBounds: { minH: -26.6, maxH: 27.2, minV: -20.0, maxV: 19.8 },
  cameraHv: [0.3, -0.1],
  viewHeight: 59.5,
  campAnchorHv: [-21.2, 0.0],
  campExitHv: [1, 0],
  stagingHv: [-16.6, 0.0],
  gateBiasRad: 0,
  lanes: [
    {
      id: 'nave',
      name: 'Nave Highway',
      width: 1.85,
      points: [
        [-17.0, 3.4],
        [-15.2, 5.8],
        [-12.6, 7.8],
        [-9.2, 9.0],
        [-5.6, 9.0],
        [-2.4, 8.2],
        [1.0, 8.2], // north bridge approach
        [5.0, 8.2], // north bridge
        [8.4, 8.2], // north bridge landing
        [10.6, 7.8],
        [12.6, 6.4],
        [14.0, 4.2],
        [14.7, 2.0],
        [15.4, 0.0], // convergence
        [17.0, 0.0], // village gate
      ],
    },
    {
      id: 'cloister',
      name: 'Cloister Walk',
      width: 1.7,
      points: [
        [-17.6, 0.0],
        [-15.2, 1.2],
        [-12.4, 2.6],
        [-9.6, 2.6],
        [-7.0, 1.2],
        [-4.6, -1.0],
        [-2.6, -2.4], // cloister S-bend
        [-0.4, -1.6],
        [0.8, 0.0],
        [2.6, 0.0], // middle bridge approach
        [5.0, 0.0], // middle bridge
        [8.0, 0.0], // middle bridge landing
        [10.6, 0.0],
        [12.8, 0.0],
        [15.4, 0.0], // convergence
        [17.0, 0.0], // village gate
      ],
    },
    {
      id: 'crypt',
      name: 'Crypt Passage',
      width: 1.55,
      points: [
        [-16.8, -3.0],
        [-14.8, -4.6],
        [-11.8, -5.4],
        [-8.4, -5.8],
        [-4.8, -5.8],
        [-1.2, -5.8],
        [2.0, -5.8], // south bridge approach
        [5.0, -5.8], // south bridge
        [8.2, -5.8], // south bridge landing
        [11.2, -4.2],
        [13.6, -2.2],
        [15.4, 0.0], // convergence
        [17.0, 0.0], // village gate
      ],
    },
  ],
  towerPlots: [
    // North terrace & nave
    [-16.8, 8.0],
    [-13.0, 10.6],
    [-10.4, 5.6],
    [-1.6, 11.4],
    [1.4, 11.4],
    [9.6, 11.6],
    [15.6, 7.6],
    // Cloister & crypt corridors
    [-8.6, -2.2],
    [-1.4, 4.8],
    [11.4, 3.4],
    // South terrace & crypt
    [-15.2, -7.8],
    [-12.4, -8.8],
    [-7.6, -9.0],
    [-3.0, -9.0],
    [1.6, -9.0],
    [9.6, -8.8],
    [12.6, -7.4],
    // Gate forecourt
    [18.2, 5.0],
    [18.2, -5.0],
  ],
  villagePlots: [
    { buildingType: 'winery', at: [21.0, 5.8] },
    { buildingType: 'apothecary', at: [22.4, 0.0] },
    { buildingType: 'belfry', at: [21.0, -5.8] },
  ],
  cottages: [
    { at: [24.8, 9.4], facing: [-0.5, -1], variant: 1, scale: 0.9 },
    { at: [24.8, -9.0], facing: [-0.5, -1], variant: 0, scale: 0.88 },
    { at: [21.2, 11.6], facing: [0.1, -1], variant: 2, scale: 0.86 },
    { at: [21.2, -11.6], facing: [0.1, -1], variant: 1, scale: 0.86 },
    { at: [25.0, 0.0], facing: [-1, -0.2], variant: 1, scale: 0.92 },
    { at: [18.4, 12.6], facing: [0.2, -1], variant: 0, scale: 0.86 },
    { at: [18.4, -12.6], facing: [0.2, -1], variant: 2, scale: 0.86 },
  ],
  props: [
    // --- Warcamp & abbey gatehouse yard ---
    { kind: 'banner', at: [-17.8, 5.2], rot: 0.4, scale: 1.0 },
    { kind: 'banner', at: [-18.4, -5.2], rot: -0.4, scale: 1.0 },
    { kind: 'woodpile', at: [-18.4, 4.6], rot: 0.2, scale: 1.0 },
    { kind: 'crate', at: [-19.6, 4.4], rot: 0.3, scale: 0.95 },
    { kind: 'barrel', at: [-20.6, 4.8], scale: 0.95 },
    { kind: 'crate', at: [-19.8, -4.4], rot: -0.2, scale: 0.95 },
    { kind: 'barrel', at: [-20.8, -4.6], scale: 0.95 },
    { kind: 'brazier', at: [-19.4, -4.8], scale: 1.0 },
    { kind: 'signpost', at: [-18.6, 6.4], rot: 0.3, scale: 1.0 },
    // --- Moored boats along the moat banks (outside the chasm rect) ---
    { kind: 'boat', at: [2.2, 3.4], rot: 0.35, scale: 1.0 },
    { kind: 'boat', at: [2.2, -3.2], rot: -0.4, scale: 1.0 },
    { kind: 'boat', at: [8.0, 4.0], rot: 0.5, scale: 1.0 },
    { kind: 'boat', at: [8.0, -3.8], rot: -0.5, scale: 1.0 },
    // --- Moat-side braziers ---
    { kind: 'brazier', at: [2.0, 6.2], scale: 1.05 },
    { kind: 'brazier', at: [1.6, -4.0], scale: 1.0 },
    { kind: 'brazier', at: [0.6, -7.4], scale: 1.0 },
    { kind: 'brazier', at: [8.8, 6.2], scale: 1.0 },
    { kind: 'brazier', at: [8.8, 10.0], scale: 1.0 },
    { kind: 'brazier', at: [7.4, -8.4], scale: 1.0 },
    // --- Cloister walk lanterns & gates ---
    { kind: 'lantern', at: [0.8, 2.0], scale: 1.0 },
    { kind: 'lantern', at: [-0.6, -3.4], scale: 1.0 },
    { kind: 'lantern', at: [12.2, 1.8], scale: 1.0 },
    { kind: 'lantern', at: [13.8, -4.2], scale: 1.0 },
    { kind: 'lantern', at: [-3.2, 10.2], scale: 1.0 },
    { kind: 'lantern', at: [-9.4, 11.2], scale: 1.0 },
    { kind: 'lantern', at: [-11.4, 10.4], scale: 1.0 },
    { kind: 'lantern', at: [10.2, 9.8], scale: 1.0 },
    { kind: 'arch', at: [0.0, 2.8], rot: 0.0, scale: 1.0 },
    { kind: 'pillar', at: [9.6, 2.0], rot: 0.1, scale: 1.0 },
    { kind: 'pillar', at: [9.6, -1.8], rot: 0.1, scale: 1.0 },
    // --- North-west canal & shrine ---
    { kind: 'shrine', at: [-17.4, 9.8], rot: 0.3, scale: 1.05 },
    { kind: 'pine', at: [-16.6, 12.8], scale: 1.05 },
    { kind: 'deadtree', at: [-6.8, 11.4], rot: 0.5, scale: 1.0 },
    { kind: 'pine', at: [0.4, 15.4], scale: 1.1 },
    { kind: 'deadtree', at: [8.2, 15.6], rot: 1.4, scale: 1.05 },
    // --- North field: broken abbey arch, bones & crystals ---
    { kind: 'arch', at: [13.0, 10.6], rot: 0.5, scale: 1.0 },
    { kind: 'bones', at: [4.8, 13.0], rot: 0.2, scale: 0.95 },
    { kind: 'bones', at: [11.6, 13.6], rot: 0.9, scale: 0.9 },
    { kind: 'crystal', at: [10.6, 14.2], scale: 1.1 },
    { kind: 'crystal', at: [7.6, 13.6], scale: 1.0 },
    { kind: 'crystal', at: [-16.6, -12.2], scale: 1.15 },
    { kind: 'crystal', at: [4.4, -13.6], scale: 1.2 },
    { kind: 'deadtree', at: [11.8, 16.6], rot: 2.1, scale: 0.95 },
    // --- Crypt passage: coffins & bones on the south bank ---
    { kind: 'coffin', at: [-5.4, -8.2], rot: 0.15, scale: 0.95 },
    { kind: 'coffin', at: [-5.2, -9.5], rot: -0.2, scale: 0.9 },
    { kind: 'coffin', at: [10.6, -7.0], rot: 0.4, scale: 0.95 },
    { kind: 'bones', at: [-1.0, -7.4], rot: 0.5, scale: 0.9 },
    // --- Gate forecourt statues & banners ---
    { kind: 'statue', at: [17.4, 3.4], rot: -0.6, scale: 1.0 },
    { kind: 'statue', at: [17.4, -3.4], rot: 0.6, scale: 1.0 },
    { kind: 'banner', at: [20.4, -1.6], rot: -0.3, scale: 1.0 },
    // --- Abbey village square ---
    { kind: 'well', at: [21.8, 2.8], scale: 1.0 },
    { kind: 'fountain', at: [21.4, -2.6], rot: 0.3, scale: 1.05 },
    { kind: 'stall', at: [19.8, 3.4], rot: 0.3, scale: 1.0 },
    { kind: 'cart', at: [19.8, -3.4], rot: 0.7, scale: 1.0 },
    { kind: 'barrel', at: [20.8, 2.2], scale: 0.95 },
    { kind: 'crate', at: [19.2, 2.4], rot: 0.4, scale: 0.95 },
    { kind: 'barrel', at: [22.6, 3.4], scale: 0.9 },
    { kind: 'haystack', at: [22.6, 8.4], scale: 1.05 },
    { kind: 'fence', at: [20.4, 8.8], rot: 0.2, scale: 1.0 },
    { kind: 'fence', at: [23.6, 6.2], rot: 1.3, scale: 1.0 },
    // --- Graveyards (south-east village corner & north-west) ---
    { kind: 'grave', at: [15.4, -9.6], rot: 0.1, scale: 0.85 },
    { kind: 'grave', at: [16.6, -10.4], rot: -0.15, scale: 0.8 },
    { kind: 'grave', at: [15.0, -11.2], rot: 0.2, scale: 0.8 },
    { kind: 'grave', at: [17.6, -8.8], rot: -0.05, scale: 0.82 },
    { kind: 'grave', at: [13.8, -10.6], rot: 0.15, scale: 0.8 },
    { kind: 'grave', at: [-20.8, 8.8], rot: 0.2, scale: 0.85 },
    { kind: 'grave', at: [-21.8, 10.2], rot: -0.1, scale: 0.8 },
    { kind: 'grave', at: [-19.6, 7.6], rot: 0.15, scale: 0.8 },
    { kind: 'obelisk_ruin', at: [-22.6, 12.6], rot: 0.2, scale: 1.05 },
    // --- Outer throwaways ---
    { kind: 'deadtree', at: [-22.8, 14.6], rot: 0.9, scale: 1.05 },
    { kind: 'pine', at: [2.4, 17.0], scale: 1.0 },
    { kind: 'deadbush', at: [15.2, 13.8], scale: 0.95 },
    { kind: 'deadbush', at: [6.8, 16.6], scale: 0.9 },
    { kind: 'deadbush', at: [-13.0, -16.4], scale: 0.95 },
    { kind: 'rock', at: [2.0, -16.4], scale: 1.05, variant: 1 },
    { kind: 'rock', at: [18.0, 16.4], scale: 1.1, variant: 0 },
    { kind: 'rock', at: [-22.0, -14.6], scale: 1.0, variant: 2 },
  ],
  ravines: [
    { center: [5.0, 0.0], sizeH: 3.8, sizeV: 24.2, glow: '#2FB8A8' }, // great moat
    { center: [-10.0, 13.8], sizeH: 10.0, sizeV: 3.2, glow: '#2FB8A8' }, // north cloister canal
    { center: [-10.5, -12.4], sizeH: 9.0, sizeV: 3.2, glow: '#2FB8A8' }, // crypt canal
  ],
  bridges: [
    { center: [5.0, 8.2], sizeH: 5.6, sizeV: 3.6 }, // north bridge (nave)
    { center: [5.0, 0.0], sizeH: 5.6, sizeV: 3.6 }, // middle bridge (cloister)
    { center: [5.0, -5.8], sizeH: 5.6, sizeV: 3.6 }, // south bridge (crypt)
  ],
  scatter: [
    {
      // Drowned abbey grounds: headstones, bones, toppled pillars, reeds & dead trees.
      zones: [
        { minH: -25.4, maxH: -15.6, minV: 10.4, maxV: 18.4 }, // north-west corner beyond the canal
        { minH: -25.4, maxH: -18.6, minV: -10.2, maxV: 10.2 }, // far-west band around camp
        { minH: -25.4, maxH: -16.2, minV: -18.6, maxV: -10.6 }, // south-west corner
        { minH: -4.6, maxH: 2.8, minV: 10.0, maxV: 18.4 }, // north field west
        { minH: 3.4, maxH: 16.6, minV: 13.2, maxV: 18.4 }, // north field east (above the moat)
        { minH: -5.2, maxH: 2.8, minV: -18.6, maxV: -8.6 }, // south field west
        { minH: 7.4, maxH: 17.4, minV: -18.6, maxV: -12.8 }, // south field east
      ],
      exclude: [{ minH: 17.6, maxH: 27.0, minV: -13.6, maxV: 12.4 }],
      palette: [
        { kind: 'deadtree', weight: 13, scale: [0.85, 1.15] },
        { kind: 'pine', weight: 7, scale: [0.8, 1.1] },
        { kind: 'grave', weight: 13, scale: [0.75, 0.9] },
        { kind: 'bones', weight: 9, scale: [0.8, 1.0] },
        { kind: 'pillar', weight: 8, scale: [0.85, 1.15] },
        { kind: 'crystal', weight: 7, scale: [0.8, 1.15] },
        { kind: 'deadbush', weight: 10, scale: [0.8, 1.1] },
        { kind: 'bush', weight: 7, scale: [0.8, 1.05] },
        { kind: 'mushroom', weight: 7, scale: [0.8, 1.15] },
        { kind: 'rock', weight: 10, scale: [0.75, 1.15] },
        { kind: 'coffin', weight: 3, scale: [0.85, 1.0] },
        { kind: 'obelisk_ruin', weight: 2, scale: [0.85, 1.05] },
        { kind: 'brazier', weight: 2, scale: [0.9, 1.05] },
      ],
      count: 68,
      seed: 5521,
      spacing: 1.0,
    },
  ],
};

export const MAPS: Record<MapId, MapDefinition> = {
  lantern_hollow: compileDesign(lanternHollow),
  sunken_bridge: compileDesign(sunkenBridge),
  moonlit_crossroads: compileDesign(moonlitCrossroads),
  emberfall_quarry: compileDesign(emberfallQuarry),
  drowned_abbey: compileDesign(drownedAbbey),
};

export const MAP_ORDER: MapId[] = ['lantern_hollow', 'sunken_bridge', 'moonlit_crossroads', 'emberfall_quarry', 'drowned_abbey'];

export function getMap(id: MapId): MapDefinition {
  return MAPS[id];
}
