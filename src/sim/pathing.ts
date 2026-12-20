import * as THREE from 'three';
import type { EnemyType, LanePathDef, MapDefinition } from '../types';

/** A densely sampled, arc-length parameterised lane curve. */
export interface Lane {
  id: string;
  name: string;
  index: number;
  width: number;
  allowedEnemies?: EnemyType[];
  /** Dense evenly-spaced polyline samples on the Y=0 ground plane. */
  points: { x: number; z: number }[];
  /** Cumulative arc length per point; `cumulative[last]` is the lane length. */
  cumulative: number[];
  length: number;
}

export interface LaneSample {
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
}

const SAMPLE_SPACING = 0.16;

/**
 * Build a Catmull-Rom (centripetal) curve through the lane waypoints, then
 * resample it into an evenly-spaced arc-length lookup table for deterministic
 * movement & progress math independent of curve parameterisation.
 */
export function buildLane(def: LanePathDef, index: number): Lane {
  const ctrl = def.waypoints.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(ctrl, false, 'centripetal', 0.5);
  curve.arcLengthDivisions = Math.max(400, ctrl.length * 60);
  const approxLength = curve.getLength();
  const count = Math.max(24, Math.round(approxLength / SAMPLE_SPACING));
  const spaced = curve.getSpacedPoints(count);

  const points: { x: number; z: number }[] = [{ x: spaced[0].x, z: spaced[0].z }];
  const cumulative: number[] = [0];
  for (let i = 1; i < spaced.length; i++) {
    const p = spaced[i];
    const prev = points[points.length - 1];
    const d = Math.hypot(p.x - prev.x, p.z - prev.z);
    if (d < 1e-5) continue;
    points.push({ x: p.x, z: p.z });
    cumulative.push(cumulative[cumulative.length - 1] + d);
  }
  const length = cumulative[cumulative.length - 1];
  return {
    id: def.id,
    name: def.name,
    index,
    width: def.width,
    allowedEnemies: def.allowedEnemies,
    points,
    cumulative,
    length,
  };
}

export function buildLanes(paths: LanePathDef[]): Lane[] {
  return paths.map((p, i) => buildLane(p, i));
}

/** Sample position + unit tangent at an arc-length distance (clamped to lane). */
export function sampleLane(lane: Lane, dist: number, out?: LaneSample): LaneSample {
  const res = out ?? { x: 0, z: 0, dirX: 0, dirZ: 1 };
  const d = THREE.MathUtils.clamp(dist, 0, lane.length);
  const cum = lane.cumulative;
  // Binary search for the segment containing d.
  let lo = 0;
  let hi = cum.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= d) lo = mid;
    else hi = mid;
  }
  const p0 = lane.points[lo];
  const p1 = lane.points[Math.min(lo + 1, lane.points.length - 1)];
  const segStart = cum[lo];
  const segLen = Math.max(1e-6, cum[hi] - segStart);
  const f = THREE.MathUtils.clamp((d - segStart) / segLen, 0, 1);
  res.x = p0.x + (p1.x - p0.x) * f;
  res.z = p0.z + (p1.z - p0.z) * f;

  // Tangent from a slightly wider baseline for smoother heading.
  const iA = Math.max(0, lo - 1);
  const iB = Math.min(lane.points.length - 1, hi + 1);
  const dx = lane.points[iB].x - lane.points[iA].x;
  const dz = lane.points[iB].z - lane.points[iA].z;
  const len = Math.hypot(dx, dz) || 1;
  res.dirX = dx / len;
  res.dirZ = dz / len;
  return res;
}

export function sampleLaneAtT(lane: Lane, t: number, out?: LaneSample): LaneSample {
  return sampleLane(lane, THREE.MathUtils.clamp(t, 0, 1) * lane.length, out);
}

/** Local-space yaw so that an object's +Z axis points along the lane tangent. */
export function laneYawAt(lane: Lane, dist: number): number {
  const s = sampleLane(lane, dist);
  return Math.atan2(s.dirX, s.dirZ);
}

export interface NearestLaneHit {
  laneIndex: number;
  px: number;
  pz: number;
  dist: number;
  tx: number;
  tz: number;
  /** Yaw for a +Z-forward mesh aligned to the lane tangent at the nearest point. */
  angle: number;
}

/** Find nearest sampled point across lanes (used to orient Crimson Swoop). */
export function nearestLanePoint(lanes: Lane[], x: number, z: number): NearestLaneHit {
  let best: NearestLaneHit = {
    laneIndex: 0,
    px: x,
    pz: z,
    dist: Number.POSITIVE_INFINITY,
    tx: 0,
    tz: 1,
    angle: 0,
  };
  for (const lane of lanes) {
    const n = lane.points.length;
    for (let i = 0; i < n; i++) {
      const p = lane.points[i];
      const dx = p.x - x;
      const dz = p.z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < best.dist) {
        const a = lane.points[Math.max(0, i - 1)];
        const b = lane.points[Math.min(n - 1, i + 1)];
        const tx = b.x - a.x;
        const tz = b.z - a.z;
        const tl = Math.hypot(tx, tz) || 1;
        best = {
          laneIndex: lane.index,
          px: p.x,
          pz: p.z,
          dist: d2,
          tx: tx / tl,
          tz: tz / tl,
          angle: Math.atan2(tx / tl, tz / tl),
        };
      }
    }
  }
  best.dist = Math.sqrt(best.dist);
  return best;
}

/** Shortest distance from a world point to a lane polyline. */
export function distanceToLane(lane: Lane, x: number, z: number): number {
  let best = Number.POSITIVE_INFINITY;
  const pts = lane.points;
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i].x;
    const az = pts[i].z;
    const bx = pts[i + 1].x;
    const bz = pts[i + 1].z;
    const abx = bx - ax;
    const abz = bz - az;
    const len2 = abx * abx + abz * abz || 1e-9;
    let t = ((x - ax) * abx + (z - az) * abz) / len2;
    t = Math.max(0, Math.min(1, t));
    const cx = ax + abx * t;
    const cz = az + abz * t;
    const d2 = (x - cx) ** 2 + (z - cz) ** 2;
    if (d2 < best) best = d2;
  }
  return Math.sqrt(best);
}

/** Total road length of all lanes (for stats / camera heuristics). */
export function totalLaneLength(lanes: Lane[]): number {
  return lanes.reduce((sum, l) => sum + l.length, 0);
}

const mapLaneCache = new WeakMap<MapDefinition, Lane[]>();

/** Cached lanes for a map definition (curves are immutable once compiled). */
export function getMapLanes(map: MapDefinition): Lane[] {
  let lanes = mapLaneCache.get(map);
  if (!lanes) {
    lanes = buildLanes(map.paths);
    mapLaneCache.set(map, lanes);
  }
  return lanes;
}
