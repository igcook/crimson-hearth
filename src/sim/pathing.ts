import * as THREE from 'three';
import type { EnemyType, LanePathDef, MapDefinition, Vec2 } from '../types';

export interface SampledLane {
  id: string;
  width: number;
  isShortcut: boolean;
  allowedEnemies?: EnemyType[];
  curve: THREE.CatmullRomCurve3;
  totalLength: number;
  points: THREE.Vector3[];
  samples: { x: number; z: number; tx: number; tz: number; dist: number }[];
}

export class MapPathing {
  public readonly lanes: Map<string, SampledLane> = new Map();
  public readonly laneList: SampledLane[] = [];

  constructor(map: MapDefinition) {
    for (const laneDef of map.paths) {
      const sampled = buildSampledLane(laneDef);
      this.lanes.set(sampled.id, sampled);
      this.laneList.push(sampled);
    }
  }

  public getLane(laneId: string): SampledLane {
    return this.lanes.get(laneId) ?? this.laneList[0];
  }

  public pickLaneForEnemy(enemyType: EnemyType, splitIndex: number, explicitLaneId?: string): SampledLane {
    if (explicitLaneId && this.lanes.has(explicitLaneId)) {
      return this.lanes.get(explicitLaneId)!;
    }
    const allowed = this.laneList.filter(
      (lane) => !lane.allowedEnemies || lane.allowedEnemies.includes(enemyType)
    );
    const pool = allowed.length > 0 ? allowed : this.laneList;
    if (enemyType === 'torchbearer') {
      const shortcut = pool.find((l) => l.isShortcut);
      if (shortcut) return shortcut;
    }
    if (enemyType === 'knight' || enemyType === 'witch_hunter' || enemyType === 'inquisitor') {
      const mainOnly = pool.filter((l) => !l.isShortcut);
      if (mainOnly.length > 0) return mainOnly[splitIndex % mainOnly.length];
    }
    // Distribute evenly across all allowed lanes (supports 3-lane maps cleanly)
    return pool[Math.abs(splitIndex) % pool.length];
  }

  public sampleAtDistance(
    laneId: string,
    distance: number
  ): { x: number; z: number; tx: number; tz: number; heading: number; t: number } {
    const lane = this.getLane(laneId);
    const clampedDist = Math.max(0, Math.min(lane.totalLength, distance));
    const u = lane.totalLength > 0 ? clampedDist / lane.totalLength : 0;
    const p = lane.curve.getPointAt(u);
    const tan = lane.curve.getTangentAt(u);
    const len = Math.hypot(tan.x, tan.z) || 1;
    const tx = tan.x / len;
    const tz = tan.z / len;
    return {
      x: p.x,
      z: p.z,
      tx,
      tz,
      heading: Math.atan2(tx, tz),
      t: u,
    };
  }

  public findNearestRoadTangent(x: number, z: number): { x: number; z: number; angle: number; dist: number } {
    let bestDistSq = Infinity;
    let bestAngle = 0;
    let bestX = x;
    let bestZ = z;
    for (const lane of this.laneList) {
      for (const s of lane.samples) {
        const dx = s.x - x;
        const dz = s.z - z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestAngle = Math.atan2(s.tz, s.tx);
          bestX = s.x;
          bestZ = s.z;
        }
      }
    }
    return { x: bestX, z: bestZ, angle: bestAngle, dist: Math.sqrt(bestDistSq) };
  }

  public isPointNearRoad(x: number, z: number, margin: number): boolean {
    for (const lane of this.laneList) {
      const threshold = lane.width * 0.5 + margin;
      const thSq = threshold * threshold;
      for (const s of lane.samples) {
        const dx = s.x - x;
        const dz = s.z - z;
        if (dx * dx + dz * dz <= thSq) return true;
      }
    }
    return false;
  }

  public getMidpoint(): Vec2 {
    const lane = this.laneList[0];
    const p = lane.curve.getPointAt(0.5);
    return { x: p.x, z: p.z };
  }
}

function buildSampledLane(def: LanePathDef): SampledLane {
  const controlPoints = def.waypoints.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(controlPoints, false, 'centripetal', 0.5);
  const totalLength = curve.getLength();
  const numSamples = Math.max(40, Math.ceil(totalLength * 4));
  const points: THREE.Vector3[] = [];
  const samples: SampledLane['samples'] = [];

  for (let i = 0; i <= numSamples; i++) {
    const u = i / numSamples;
    const p = curve.getPointAt(u);
    const tan = curve.getTangentAt(u);
    const len = Math.hypot(tan.x, tan.z) || 1;
    points.push(p);
    samples.push({
      x: p.x,
      z: p.z,
      tx: tan.x / len,
      tz: tan.z / len,
      dist: u * totalLength,
    });
  }

  return {
    id: def.id,
    width: def.width,
    isShortcut: Boolean(def.isShortcut),
    allowedEnemies: def.allowedEnemies,
    curve,
    totalLength,
    points,
    samples,
  };
}
