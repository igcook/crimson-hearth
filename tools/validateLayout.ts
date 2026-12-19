import { MAPS, MAP_ORDER, worldToHv } from '../src/data/maps';
import { buildLanes, distanceToLane, sampleLane, type Lane } from '../src/sim/pathing';
import type { EnemyType, MapId, MapTheme, PropKind, WeatherKind } from '../src/types';

/**
 * Layout validator for all five Crimson Hearth maps.
 *
 * Rules (hv space unless noted):
 *  - lanes, plots, village plots, cottages, props, ravines & bridges inside hvBounds; bounds stay tight.
 *  - tower plots: >= 2.0u from every lane centreline, >= 2.4u apart & from village plots, >= 1.2u from bounds.
 *  - village plots: exactly 3 (winery/apothecary/belfry), >= 2.6u apart, off the roads, behind/around the gate.
 *  - camp inside bounds, off-road, within 5.5u of every lane start; staging outside camp, < 2.5u from a lane start.
 *  - all lanes end at the common gate point (<= 1.2u); lanes cover every enemy type across allowedEnemies.
 *  - props: road clearance >= lane.width/2 + 0.55, >= 1.6u from plots, >= 2.8u from camp, >= 2.2u from staging,
 *    >= 2.0u from cottages, >= 1.8u from gate, 0.3u inside bounds, never inside ravines or on bridges.
 *  - lanes may only pass over a ravine where a bridge deck covers the road; bridges must span a ravine;
 *    every ravine is either spanned by a bridge or stays >= 2.5u from every lane.
 * Exit code is non-zero on any failure.
 */

const r2 = (n: number) => Math.round(n * 100) / 100;
const n1 = (n: number) => n.toFixed(1);
const n2 = (n: number) => n.toFixed(2);

const VALID_PROP_KINDS: readonly PropKind[] = [
  'rock', 'deadtree', 'pine', 'lantern', 'ruin', 'mushroom', 'grave', 'stump', 'bush', 'obelisk_ruin',
  'well', 'cart', 'barrel', 'crate', 'fence', 'statue', 'fountain', 'stall', 'haystack', 'signpost',
  'crystal', 'brazier', 'arch', 'pillar', 'boat', 'bones', 'woodpile', 'shrine', 'scarecrow', 'deadbush',
  'coffin', 'banner',
];
const VALID_ENEMIES: readonly EnemyType[] = [
  'militia', 'torchbearer', 'knight', 'witch_hunter', 'crossbowman', 'zealot', 'cleric', 'paladin', 'battering_ram', 'inquisitor',
];
const VALID_THEMES: readonly MapTheme[] = ['forest', 'ravine', 'crossroads', 'quarry', 'abbey'];
const VALID_WEATHER: readonly WeatherKind[] = ['fireflies', 'embers', 'leaves', 'mist', 'snow', 'ash'];
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

interface MapRule {
  minPlots: number;
  minProps: number;
  minCottages: number;
  theme: MapTheme;
  weather: WeatherKind;
  requireGlow: boolean;
  minBridges: number;
  maxBridges: number;
}

const RULES: Record<MapId, MapRule> = {
  lantern_hollow: { minPlots: 14, minProps: 100, minCottages: 6, theme: 'forest', weather: 'fireflies', requireGlow: false, minBridges: 0, maxBridges: 0 },
  sunken_bridge: { minPlots: 15, minProps: 105, minCottages: 5, theme: 'ravine', weather: 'mist', requireGlow: true, minBridges: 1, maxBridges: 2 },
  moonlit_crossroads: { minPlots: 16, minProps: 110, minCottages: 6, theme: 'crossroads', weather: 'leaves', requireGlow: false, minBridges: 0, maxBridges: 0 },
  emberfall_quarry: { minPlots: 16, minProps: 110, minCottages: 5, theme: 'quarry', weather: 'embers', requireGlow: true, minBridges: 2, maxBridges: 4 },
  drowned_abbey: { minPlots: 18, minProps: 120, minCottages: 6, theme: 'abbey', weather: 'mist', requireGlow: true, minBridges: 2, maxBridges: 3 },
};

interface RectHv {
  minH: number;
  maxH: number;
  minV: number;
  maxV: number;
}

function rectOverlapArea(a: RectHv, b: RectHv, pad = 0): number {
  const w = Math.min(a.maxH, b.maxH) - Math.max(a.minH, b.minH) + pad;
  const h = Math.min(a.maxV, b.maxV) - Math.max(a.minV, b.minV) + pad;
  return w > 0 && h > 0 ? w * h : 0;
}

function distToRectHv(h: number, v: number, r: RectHv): number {
  const dh = Math.max(r.minH - h, 0, h - r.maxH);
  const dv = Math.max(r.minV - v, 0, v - r.maxV);
  return Math.hypot(dh, dv);
}

function inRect(h: number, v: number, r: RectHv, pad = 0): boolean {
  return h >= r.minH - pad && h <= r.maxH + pad && v >= r.minV - pad && v <= r.maxV + pad;
}

function inCampFootprint(h: number, v: number, campHv: [number, number], exitHv: [number, number], pad = 0): boolean {
  const dh = h - campHv[0];
  const dv = v - campHv[1];
  const lx = dh * exitHv[1] - dv * exitHv[0];
  const lz = dh * exitHv[0] + dv * exitHv[1];
  return Math.abs(lx) < 3.5 + pad && Math.abs(lz) < 3.1 + pad;
}

/** A bridge spans a ravine when it fully covers the ravine across one axis and overlaps >= 1.5u on the other. */
function bridgeSpansRavine(b: RectHv, r: RectHv): boolean {
  const covV = b.minV <= r.minV + 0.02 && b.maxV >= r.maxV - 0.02;
  const covH = b.minH <= r.minH + 0.02 && b.maxH >= r.maxH - 0.02;
  const ovH = Math.min(b.maxH, r.maxH) - Math.max(b.minH, r.minH);
  const ovV = Math.min(b.maxV, r.maxV) - Math.max(b.minV, r.minV);
  return (covV && ovH >= 1.5) || (covH && ovV >= 1.5);
}

let totalFailures = 0;

for (const id of MAP_ORDER) {
  const map = MAPS[id];
  const rule = RULES[id];
  const fails: string[] = [];
  const notes: string[] = [];
  const fail = (msg: string) => fails.push(msg);

  const lanes = buildLanes(map.paths);
  const b = map.hvBounds;
  const hSize = b.maxH - b.minH;
  const vSize = b.maxV - b.minV;
  const lane0 = lanes[0];
  const gate = map.villageGateAnchor;
  const [gh, gv] = worldToHv(gate.x, gate.z);

  // Recover camp exit direction (hv) from the anchor's yaw.
  const exitWorld = [Math.sin(map.warcampAnchor.rotationY), Math.cos(map.warcampAnchor.rotationY)];
  const exitHv: [number, number] = [(exitWorld[0] + exitWorld[1]) / Math.SQRT2, (exitWorld[0] - exitWorld[1]) / Math.SQRT2];
  const [ch, cv] = worldToHv(map.warcampAnchor.x, map.warcampAnchor.z);
  const [sh, sv] = worldToHv(map.stagingAnchor.x, map.stagingAnchor.z);
  const campHv: [number, number] = [ch, cv];

  /** Travel direction into the gate (hv), from the last ~0.6u of lane 0. */
  function endDirHv(): [number, number] {
    const s = sampleLane(lane0, Math.max(0, lane0.length - 0.6));
    const [h1, v1] = worldToHv(s.x, s.z);
    const [h2, v2] = worldToHv(s.x + s.dirX * 0.6, s.z + s.dirZ * 0.6);
    const l = Math.hypot(h2 - h1, v2 - v1) || 1;
    return [(h2 - h1) / l, (v2 - v1) / l];
  }
  const endDir = endDirHv();

  /* ---------------- identity / metadata ---------------- */
  if (map.id !== id) fail(`MAPS key "${id}" holds map.id "${map.id}"`);
  if (!Number.isFinite(map.difficultyScale) || map.difficultyScale < 1 || map.difficultyScale > 2) fail(`difficultyScale out of range: ${map.difficultyScale}`);
  if (!HEX_COLOR.test(map.accent)) fail(`invalid accent colour "${map.accent}"`);
  if (!VALID_THEMES.includes(map.theme)) fail(`invalid theme "${String(map.theme)}"`);
  if (!VALID_WEATHER.includes(map.weather)) fail(`invalid weather "${String(map.weather)}"`);
  if (map.theme !== rule.theme) fail(`theme is "${map.theme}", expected "${rule.theme}"`);
  if (map.weather !== rule.weather) fail(`weather is "${map.weather}", expected "${rule.weather}"`);
  if (!(b.maxH > b.minH + 20 && b.maxV > b.minV + 20)) fail(`hvBounds too small: ${n2(hSize)} x ${n2(vSize)}`);
  if (!(map.cameraStart.viewHeight >= 24 && map.cameraStart.viewHeight <= 62)) fail(`camera viewHeight ${map.cameraStart.viewHeight} outside 24..62`);
  const [camH, camV] = worldToHv(map.cameraStart.x, map.cameraStart.z);
  if (camH < b.minH || camH > b.maxH || camV < b.minV || camV > b.maxV) fail(`cameraStart hv (${n2(camH)}, ${n2(camV)}) outside hvBounds`);

  /* ---------------- lanes ---------------- */
  if (lanes.length === 0) fail('no lanes defined');
  const laneIds = new Set<string>();
  const coveredEnemies = new Set<EnemyType>();
  let maxTurn = 0;
  for (const lane of lanes) {
    if (laneIds.has(lane.id)) fail(`duplicate lane id "${lane.id}"`);
    laneIds.add(lane.id);
    if (lane.width < 1.0 || lane.width > 2.6) fail(`lane ${lane.id}: width ${lane.width} outside 1.0..2.6`);
    const wp = lane.points; // dense samples; waypoints below come from the definition
    const def = map.paths[lane.index];
    if (def.waypoints.length < 4) fail(`lane ${lane.id}: only ${def.waypoints.length} waypoints`);
    if (def.allowedEnemies) {
      if (def.allowedEnemies.length === 0) fail(`lane ${lane.id}: allowedEnemies is empty`);
      if (new Set(def.allowedEnemies).size !== def.allowedEnemies.length) fail(`lane ${lane.id}: duplicate entries in allowedEnemies`);
      for (const e of def.allowedEnemies) {
        if (!VALID_ENEMIES.includes(e)) fail(`lane ${lane.id}: invalid enemy type "${String(e)}" in allowedEnemies`);
        else coveredEnemies.add(e);
      }
    } else {
      for (const e of VALID_ENEMIES) coveredEnemies.add(e);
    }
    // Waypoint spacing & turn smoothness in hv space.
    const hw = def.waypoints.map(([x, z]) => worldToHv(x, z));
    for (let i = 0; i < hw.length - 1; i++) {
      const d = Math.hypot(hw[i + 1][0] - hw[i][0], hw[i + 1][1] - hw[i][1]);
      if (d < 1.2 || d > 5.4) fail(`lane ${lane.id}: waypoint ${i}->${i + 1} spacing ${n2(d)} outside 1.2..5.4`);
    }
    for (let i = 1; i < hw.length - 1; i++) {
      const ax = hw[i][0] - hw[i - 1][0];
      const ay = hw[i][1] - hw[i - 1][1];
      const bx = hw[i + 1][0] - hw[i][0];
      const by = hw[i + 1][1] - hw[i][1];
      const cos = (ax * bx + ay * by) / ((Math.hypot(ax, ay) * Math.hypot(bx, by)) || 1);
      const turn = (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
      if (turn > maxTurn) maxTurn = turn;
      if (turn > 88) fail(`lane ${lane.id}: sharp ${turn.toFixed(0)}deg turn at waypoint ${i} (${n1(hw[i][0])}, ${n1(hw[i][1])})`);
    }
    // Containment & camp overlap.
    for (const p of wp) {
      const [h, v] = worldToHv(p.x, p.z);
      if (h < b.minH + 0.35 || h > b.maxH - 0.35 || v < b.minV + 0.35 || v > b.maxV - 0.35) {
        fail(`lane ${lane.id}: sample (${n2(h)}, ${n2(v)}) outside hvBounds (0.35u margin)`);
        break;
      }
    }
    for (const p of wp) {
      const [h, v] = worldToHv(p.x, p.z);
      if (inCampFootprint(h, v, campHv, exitHv, 0.05)) {
        fail(`lane ${lane.id}: passes through the warcamp footprint at (${n1(h)}, ${n1(v)})`);
        break;
      }
    }
  }
  for (const e of VALID_ENEMIES) if (!coveredEnemies.has(e)) fail(`enemy type "${e}" is not allowed on any lane`);

  /* ---------------- camp / staging / gate ---------------- */
  // Warcamp footprint corners (hv).
  const latHv: [number, number] = [exitHv[1], -exitHv[0]];
  for (const lz of [-3.1, 3.1]) {
    for (const lx of [-3.5, 3.5]) {
      const h = ch + exitHv[0] * lz + latHv[0] * lx;
      const v = cv + exitHv[1] * lz + latHv[1] * lx;
      if (h < b.minH || h > b.maxH || v < b.minV || v > b.maxV) fail(`warcamp footprint corner (${n1(h)}, ${n1(v)}) outside hvBounds`);
    }
  }
  let campRoad = Infinity;
  for (const lane of lanes) campRoad = Math.min(campRoad, distanceToLane(lane, map.warcampAnchor.x, map.warcampAnchor.z) - lane.width / 2);
  if (campRoad < 0.8) fail(`warcamp anchor too close to a road: clearance ${n2(campRoad)} (< 0.8)`);
  let campFarStart = 0;
  let stagingNearStart = Infinity;
  for (const lane of lanes) {
    const s = lane.points[0];
    campFarStart = Math.max(campFarStart, Math.hypot(map.warcampAnchor.x - s.x, map.warcampAnchor.z - s.z));
    stagingNearStart = Math.min(stagingNearStart, Math.hypot(map.stagingAnchor.x - s.x, map.stagingAnchor.z - s.z));
  }
  if (campFarStart > 5.5) fail(`a lane starts ${n2(campFarStart)}u from the warcamp anchor (> 5.5)`);
  if (stagingNearStart >= 2.5) fail(`staging is ${n2(stagingNearStart)}u from the nearest lane start (>= 2.5)`);
  if (inCampFootprint(sh, sv, campHv, exitHv, 0)) fail(`staging (${n1(sh)}, ${n1(sv)}) lies inside the warcamp footprint`);
  if (sh < b.minH + 0.8 || sh > b.maxH - 0.8 || sv < b.minV + 0.8 || sv > b.maxV - 0.8) fail(`staging (${n1(sh)}, ${n1(sv)}) too close to bounds`);

  // Gate sanity.
  if (gh < b.minH + 1.5 || gh > b.maxH - 1.5 || gv < b.minV + 1.5 || gv > b.maxV - 1.5) fail(`gate (${n1(gh)}, ${n1(gv)}) closer than 1.5u to bounds`);
  let maxEndErr = 0;
  for (const lane of lanes) {
    const e = lane.points[lane.points.length - 1];
    const d = Math.hypot(e.x - gate.x, e.z - gate.z);
    maxEndErr = Math.max(maxEndErr, d);
    if (d > 1.2) fail(`lane ${lane.id} ends ${n2(d)}u from the gate anchor (> 1.2)`);
  }
  if (maxEndErr < 0.02 && lanes.length < 2) notes.push('single-lane map');

  // Distinct lanes must stay apart except inside the gate merge zone (lanes that share a merge
  // point ~5u before the gate necessarily close in over the last ~7u of their approach).
  const CONVERGE_RADIUS = 7.0;
  let minLaneSep = Infinity;
  let minLaneSepPair = '-';
  for (let i = 0; i < lanes.length; i++) {
    for (let j = i + 1; j < lanes.length; j++) {
      const la = lanes[i];
      const lb = lanes[j];
      let pairMin = Infinity;
      let example = '';
      for (const pa of la.points) {
        if (Math.hypot(pa.x - gate.x, pa.z - gate.z) <= CONVERGE_RADIUS) continue;
        for (const pb of lb.points) {
          if (Math.hypot(pb.x - gate.x, pb.z - gate.z) <= CONVERGE_RADIUS) continue;
          const d = Math.hypot(pa.x - pb.x, pa.z - pb.z);
          if (d < pairMin) {
            pairMin = d;
            const [eh, ev] = worldToHv(pa.x, pa.z);
            example = `(${n1(eh)}, ${n1(ev)})`;
          }
        }
      }
      if (pairMin < minLaneSep) {
        minLaneSep = pairMin;
        minLaneSepPair = `${la.id}/${lb.id}`;
      }
      if (pairMin < 2.6) fail(`lanes ${la.id} & ${lb.id} come within ${n2(pairMin)}u of each other at ${example}, away from the gate merge (< 2.6)`);
    }
  }

  // Ravines & bridges are rectangles in hv space (sizeH along h, sizeV along v).
  const ravineRects: RectHv[] = map.ravines.map((r) => {
    const [h, v] = worldToHv(r.x, r.z);
    return { minH: h - r.lengthX / 2, maxH: h + r.lengthX / 2, minV: v - r.widthZ / 2, maxV: v + r.widthZ / 2 };
  });
  const bridgeRects: RectHv[] = map.bridges.map((br) => {
    const [h, v] = worldToHv(br.x, br.z);
    return { minH: h - br.sizeX / 2, maxH: h + br.sizeX / 2, minV: v - br.sizeZ / 2, maxV: v + br.sizeZ / 2 };
  });

  map.ravines.forEach((r, i) => {
    const rr = ravineRects[i];
    if (r.lengthX < 2 || r.widthZ < 2) fail(`ravine #${i + 1}: size ${n2(r.lengthX)} x ${n2(r.widthZ)} too small`);
    if (rr.minH < b.minH + 0.3 || rr.maxH > b.maxH - 0.3 || rr.minV < b.minV + 0.3 || rr.maxV > b.maxV - 0.3) {
      fail(`ravine #${i + 1} rect h[${n1(rr.minH)}, ${n1(rr.maxH)}] v[${n1(rr.minV)}, ${n1(rr.maxV)}] not 0.3u inside bounds`);
    }
    if (r.glow !== undefined && !HEX_COLOR.test(r.glow)) fail(`ravine #${i + 1}: invalid glow colour "${r.glow}"`);
    if (rule.requireGlow && !r.glow) fail(`ravine #${i + 1}: missing glow colour`);
    if (inRect(gh, gv, rr, 0.3)) fail(`gate anchor sits inside/near ravine #${i + 1}`);
  });
  for (let i = 0; i < ravineRects.length; i++) {
    for (let j = i + 1; j < ravineRects.length; j++) {
      if (rectOverlapArea(ravineRects[i], ravineRects[j]) > 0) fail(`ravines #${i + 1} and #${j + 1} overlap`);
    }
  }
  map.bridges.forEach((br, i) => {
    const rb = bridgeRects[i];
    if (br.sizeX < 2 || br.sizeZ < 2) fail(`bridge #${i + 1}: size ${n2(br.sizeX)} x ${n2(br.sizeZ)} too small`);
    if (rb.minH < b.minH + 0.3 || rb.maxH > b.maxH - 0.3 || rb.minV < b.minV + 0.3 || rb.maxV > b.maxV - 0.3) {
      fail(`bridge #${i + 1} rect h[${n1(rb.minH)}, ${n1(rb.maxH)}] v[${n1(rb.minV)}, ${n1(rb.maxV)}] not 0.3u inside bounds`);
    }
    if (!ravineRects.some((rr) => bridgeSpansRavine(rb, rr))) fail(`bridge #${i + 1} does not span any ravine`);
  });
  if (map.bridges.length < rule.minBridges || map.bridges.length > rule.maxBridges) {
    fail(`bridge count ${map.bridges.length} outside ${rule.minBridges}..${rule.maxBridges}`);
  }
  if (rule.minBridges === 0 && map.bridges.length > 0) fail('bridges defined without ravines');
  // Ravine coverage: lanes may only be over the chasm where a bridge deck sits underneath;
  // every ravine is either spanned by a bridge or keeps >= 2.5u clearance from every lane.
  ravineRects.forEach((rr, ri) => {
    let uncovered = 0;
    let example = '';
    for (const lane of lanes) {
      const pts = lane.points;
      const n = pts.length;
      for (let i = 0; i < n; i++) {
        const p = pts[i];
        const a = pts[Math.max(0, i - 1)];
        const bb = pts[Math.min(n - 1, i + 1)];
        const tx = bb.x - a.x;
        const tz = bb.z - a.z;
        const tl = Math.hypot(tx, tz) || 1;
        const nx = -tz / tl;
        const nz = tx / tl;
        for (const f of [-0.5, -0.25, 0, 0.25, 0.5]) {
          const s = f * lane.width;
          const [h, v] = worldToHv(p.x + nx * s, p.z + nz * s);
          if (h > rr.minH + 0.04 && h < rr.maxH - 0.04 && v > rr.minV + 0.04 && v < rr.maxV - 0.04) {
            if (!bridgeRects.some((br) => inRect(h, v, br, 0.02))) {
              uncovered++;
              if (!example) example = `lane ${lane.id} at hv (${n1(h)}, ${n1(v)})`;
            }
          }
        }
      }
    }
    if (uncovered > 0) fail(`ravine #${ri + 1}: ${uncovered} road sample(s) pass over open chasm without a bridge deck (e.g. ${example})`);
  });
  ravineRects.forEach((rr, ri) => {
    if (bridgeRects.some((br) => bridgeSpansRavine(br, rr))) return;
    let minLane = Infinity;
    let nearest = '';
    for (const lane of lanes) {
      for (const p of lane.points) {
        const [h, v] = worldToHv(p.x, p.z);
        const d = distToRectHv(h, v, rr);
        if (d < minLane) {
          minLane = d;
          nearest = lane.id;
        }
      }
    }
    if (minLane < 2.5) fail(`ravine #${ri + 1} is not spanned by a bridge and lane ${nearest} passes only ${n2(minLane)}u from it (< 2.5)`);
  });
  // Bridges must not overlap one another.
  for (let i = 0; i < bridgeRects.length; i++) {
    for (let j = i + 1; j < bridgeRects.length; j++) {
      if (rectOverlapArea(bridgeRects[i], bridgeRects[j]) > 0) fail(`bridges #${i + 1} and #${j + 1} overlap`);
    }
  }

  /* ---------------- tower plots ---------------- */
  const plotHv = map.towerPlots.map((p) => worldToHv(p.x, p.z));
  if (map.towerPlots.length < rule.minPlots) fail(`tower plot count ${map.towerPlots.length} < required ${rule.minPlots}`);
  {
    const seen = new Set<string>();
    for (const p of map.towerPlots) {
      if (seen.has(p.id)) fail(`duplicate tower plot id "${p.id}"`);
      seen.add(p.id);
    }
  }
  let minPlotLane = Infinity;
  let minPlotPair = Infinity;
  let minPlotVillage = Infinity;
  let plotClearanceSum = 0;
  let farPlots = 0;
  map.towerPlots.forEach((p, i) => {
    const [h, v] = plotHv[i];
    const tag = `${p.id} hv=(${n1(h)}, ${n1(v)})`;
    if (h < b.minH + 1.2 || h > b.maxH - 1.2 || v < b.minV + 1.2 || v > b.maxV - 1.2) fail(`plot ${tag}: closer than 1.2u to bounds`);
    let nearest = Infinity;
    let nearestLane = '';
    for (const lane of lanes) {
      const d = distanceToLane(lane, p.x, p.z);
      if (d < nearest) {
        nearest = d;
        nearestLane = lane.id;
      }
    }
    minPlotLane = Math.min(minPlotLane, nearest);
    const clearance = nearest - (lanes.find((l) => l.id === nearestLane)?.width ?? 2) / 2;
    plotClearanceSum += clearance;
    if (clearance > 3.6) farPlots++;
    if (nearest < 2.0) fail(`plot ${tag}: only ${n2(nearest)}u from lane ${nearestLane} centreline (< 2.0)`);
    if (inCampFootprint(h, v, campHv, exitHv, 0.3)) fail(`plot ${tag}: inside/too near the warcamp footprint`);
    ravineRects.forEach((rr, ri) => {
      if (inRect(h, v, rr, 0.85)) fail(`plot ${tag}: overlaps ravine #${ri + 1} (needs 0.85u clearance for the pad)`);
    });
    bridgeRects.forEach((br, bi) => {
      if (inRect(h, v, br, 0.1)) fail(`plot ${tag}: sits on bridge #${bi + 1}`);
    });
    map.cottages.forEach((c, ci) => {
      const d = Math.hypot(p.x - c.x, p.z - c.z);
      if (d < 2.0) fail(`plot ${tag}: only ${n2(d)}u from cottage #${ci + 1} (< 2.0)`);
    });
    map.towerPlots.forEach((q, j) => {
      if (j <= i) return;
      const d = Math.hypot(p.x - q.x, p.z - q.z);
      minPlotPair = Math.min(minPlotPair, d);
      if (d < 2.4) fail(`plots ${p.id} & ${q.id} only ${n2(d)}u apart (< 2.4) [hv (${n1(h)}, ${n1(v)}) / (${n1(plotHv[j][0])}, ${n1(plotHv[j][1])})]`);
    });
    map.villagePlots.forEach((vp) => {
      const d = Math.hypot(p.x - vp.x, p.z - vp.z);
      minPlotVillage = Math.min(minPlotVillage, d);
      if (d < 2.4) fail(`plot ${tag} only ${n2(d)}u from village plot ${vp.id} (< 2.4)`);
    });
  });

  /* ---------------- village plots ---------------- */
  if (map.villagePlots.length !== 3) fail(`village plot count ${map.villagePlots.length} !== 3`);
  {
    const types = new Set(map.villagePlots.map((v) => v.buildingType));
    if (types.size !== map.villagePlots.length || !(['winery', 'apothecary', 'belfry'] as const).every((t) => types.has(t))) {
      fail(`village plots must be one winery, one apothecary, one belfry (got ${map.villagePlots.map((v) => v.buildingType).join(', ')})`);
    }
  }
  let minVillagePair = Infinity;
  map.villagePlots.forEach((vp, i) => {
    const [h, v] = worldToHv(vp.x, vp.z);
    const tag = `${vp.id} (${vp.buildingType}) hv=(${n1(h)}, ${n1(v)})`;
    if (h < b.minH + 1.2 || h > b.maxH - 1.2 || v < b.minV + 1.2 || v > b.maxV - 1.2) fail(`village ${tag}: closer than 1.2u to bounds`);
    let nearest = Infinity;
    let nearestLane = '';
    let nearestEdge = Infinity;
    for (const lane of lanes) {
      const d = distanceToLane(lane, vp.x, vp.z);
      if (d < nearest) {
        nearest = d;
        nearestLane = lane.id;
        nearestEdge = d - lane.width / 2;
      }
    }
    if (nearestEdge < 1.2) fail(`village ${tag}: only ${n2(nearestEdge)}u from lane ${nearestLane} edge (< 1.2)`);
    const dg = Math.hypot(vp.x - gate.x, vp.z - gate.z);
    if (dg < 2.6 || dg > 10.5) fail(`village ${tag}: gate distance ${n2(dg)}u outside 2.6..10.5`);
    const along = (h - gh) * endDir[0] + (v - gv) * endDir[1];
    if (along < -1.0) fail(`village ${tag}: sits on the incoming-road side of the gate (along=${n2(along)})`);
    if (inCampFootprint(h, v, campHv, exitHv, 0.3)) fail(`village ${tag}: inside the warcamp footprint`);
    ravineRects.forEach((rr, ri) => {
      if (inRect(h, v, rr, 0.85)) fail(`village ${tag}: overlaps ravine #${ri + 1}`);
    });
    bridgeRects.forEach((br, bi) => {
      if (inRect(h, v, br, 0.1)) fail(`village ${tag}: sits on bridge #${bi + 1}`);
    });
    map.villagePlots.forEach((vq, j) => {
      if (j <= i) return;
      const d = Math.hypot(vp.x - vq.x, vp.z - vq.z);
      minVillagePair = Math.min(minVillagePair, d);
      if (d < 2.6) fail(`village plots ${vp.id} & ${vq.id} only ${n2(d)}u apart (< 2.6)`);
    });
  });

  /* ---------------- cottages ---------------- */
  if (map.cottages.length < Math.max(5, rule.minCottages)) fail(`cottage count ${map.cottages.length} < required ${Math.max(5, rule.minCottages)}`);
  map.cottages.forEach((c, i) => {
    const [h, v] = worldToHv(c.x, c.z);
    const tag = `cottage #${i + 1} hv=(${n1(h)}, ${n1(v)})`;
    if (h < b.minH + 0.9 || h > b.maxH - 0.9 || v < b.minV + 0.9 || v > b.maxV - 0.9) fail(`${tag}: closer than 0.9u to bounds`);
    let edge = Infinity;
    let nearLane = '';
    for (const lane of lanes) {
      const d = distanceToLane(lane, c.x, c.z) - lane.width / 2;
      if (d < edge) {
        edge = d;
        nearLane = lane.id;
      }
    }
    if (edge < 0.9) fail(`${tag}: only ${n2(edge)}u from lane ${nearLane} edge (< 0.9)`);
    if (inCampFootprint(h, v, campHv, exitHv, 0.2)) fail(`${tag}: inside the warcamp footprint`);
    ravineRects.forEach((rr, ri) => {
      if (inRect(h, v, rr, 0.6)) fail(`${tag}: overlaps ravine #${ri + 1}`);
    });
    bridgeRects.forEach((br, bi) => {
      if (inRect(h, v, br, 0.1)) fail(`${tag}: sits on bridge #${bi + 1}`);
    });
    map.villagePlots.forEach((vp) => {
      const d = Math.hypot(c.x - vp.x, c.z - vp.z);
      if (d < 2.2) fail(`${tag}: only ${n2(d)}u from village plot ${vp.id} (< 2.2)`);
    });
    map.cottages.forEach((o, j) => {
      if (j <= i) return;
      const d = Math.hypot(c.x - o.x, c.z - o.z);
      if (d < 2.0) fail(`${tag}: only ${n2(d)}u from cottage #${j + 1} (< 2.0)`);
    });
  });

  /* ---------------- props ---------------- */
  if (map.props.length < rule.minProps) fail(`prop count ${map.props.length} < required ${rule.minProps}`);
  const kindCounts = new Map<string, number>();
  let flaggedProps = 0;
  let minPropRoad = Infinity;
  let minPropSpacing = Infinity;
  const propHvAll: [number, number][] = map.props.map((p) => worldToHv(p.x, p.z));
  map.props.forEach((p, idx) => {
    const [h, v] = propHvAll[idx];
    kindCounts.set(p.kind, (kindCounts.get(p.kind) ?? 0) + 1);
    const issues: string[] = [];
    if (!VALID_PROP_KINDS.includes(p.kind)) issues.push(`invalid kind "${String(p.kind)}"`);
    if (p.scale !== undefined && (!(p.scale >= 0.5 && p.scale <= 1.6))) issues.push(`scale ${p.scale} outside 0.5..1.6`);
    if (p.variant !== undefined && (!Number.isInteger(p.variant) || p.variant < 0 || p.variant > 4)) issues.push(`variant ${p.variant} invalid`);
    if (h < b.minH + 0.3 || h > b.maxH - 0.3 || v < b.minV + 0.3 || v > b.maxV - 0.3) issues.push('closer than 0.3u to bounds');
    // Road clearance.
    let roadEdge = Infinity;
    let roadLane = '';
    for (const lane of lanes) {
      const e = distanceToLane(lane, p.x, p.z) - lane.width / 2;
      if (e < roadEdge) {
        roadEdge = e;
        roadLane = lane.id;
      }
    }
    if (roadEdge < 0.55) issues.push(`road ${roadLane} (clearance ${n2(roadEdge)} < 0.55)`);
    minPropRoad = Math.min(minPropRoad, roadEdge);
    for (let i = 0; i < map.towerPlots.length; i++) {
      const d = Math.hypot(h - plotHv[i][0], v - plotHv[i][1]);
      if (d < 1.6) issues.push(`${map.towerPlots[i].id}(${n2(d)})`);
    }
    for (const vp of map.villagePlots) {
      const [vh, vv] = worldToHv(vp.x, vp.z);
      const d = Math.hypot(h - vh, v - vv);
      if (d < 1.6) issues.push(`${vp.id}(${n2(d)})`);
    }
    for (let i = 0; i < map.cottages.length; i++) {
      const c = map.cottages[i];
      const [cch, ccv] = worldToHv(c.x, c.z);
      const d = Math.hypot(h - cch, v - ccv);
      if (d < 2.0) issues.push(`cottage#${i + 1}(${n2(d)})`);
    }
    const dCamp = Math.hypot(h - ch, v - cv);
    if (dCamp < 2.8) issues.push(`camp(${n2(dCamp)})`);
    const dStaging = Math.hypot(h - sh, v - sv);
    if (dStaging < 2.2) issues.push(`staging(${n2(dStaging)})`);
    const dGate = Math.hypot(h - gh, v - gv);
    if (dGate < 1.8) issues.push(`gate(${n2(dGate)})`);
    if (inCampFootprint(h, v, campHv, exitHv, 0.2)) issues.push('inside camp footprint');
    ravineRects.forEach((rr, ri) => {
      if (inRect(h, v, rr)) issues.push(`inside ravine#${ri + 1}`);
    });
    bridgeRects.forEach((br, bi) => {
      if (inRect(h, v, br)) issues.push(`on bridge#${bi + 1}`);
    });
    for (let j = 0; j < idx; j++) {
      const d = Math.hypot(h - propHvAll[j][0], v - propHvAll[j][1]);
      if (d < 0.3) issues.push(`duplicate of prop#${j} ${map.props[j].kind}(${n2(d)})`);
    }
    if (issues.length > 0) {
      flaggedProps++;
      fail(`prop#${idx} ${p.kind} hv=(${n1(h)}, ${n1(v)}): ${issues.join(', ')}`);
    }
  });
  // Tightest prop-to-prop spacing (informational, computed on a coarse hash grid).
  {
    const cell = 1.5;
    const grid = new Map<string, number[]>();
    for (let i = 0; i < propHvAll.length; i++) {
      const [h, v] = propHvAll[i];
      const cx = Math.floor(h / cell);
      const cy = Math.floor(v / cell);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const list = grid.get(`${cx + dx},${cy + dy}`);
          if (!list) continue;
          for (const j of list) {
            const d = Math.hypot(h - propHvAll[j][0], v - propHvAll[j][1]);
            if (d < minPropSpacing) minPropSpacing = d;
          }
        }
      }
      const key = `${cx},${cy}`;
      const cur = grid.get(key);
      if (cur) cur.push(i);
      else grid.set(key, [i]);
    }
  }

  /* ---------------- bounds tightness ---------------- */
  let minH = Infinity;
  let maxH = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  const reach = (h: number, v: number, pad: number) => {
    if (h - pad < minH) minH = h - pad;
    if (h + pad > maxH) maxH = h + pad;
    if (v - pad < minV) minV = v - pad;
    if (v + pad > maxV) maxV = v + pad;
  };
  for (const lane of lanes) for (const p of lane.points) {
    const [h, v] = worldToHv(p.x, p.z);
    reach(h, v, 0);
  }
  plotHv.forEach(([h, v]) => reach(h, v, 1.0));
  map.villagePlots.forEach((vp) => {
    const [h, v] = worldToHv(vp.x, vp.z);
    reach(h, v, 1.3);
  });
  map.cottages.forEach((c) => {
    const [h, v] = worldToHv(c.x, c.z);
    reach(h, v, 1.1 * (c.scale ?? 1));
  });
  propHvAll.forEach(([h, v]) => reach(h, v, 0.25));
  [...ravineRects, ...bridgeRects].forEach((r) => {
    reach(r.minH, r.minV, 0);
    reach(r.maxH, r.maxV, 0);
  });
  const marginW = r2(minH - b.minH);
  const marginE = r2(b.maxH - maxH);
  const marginS = r2(minV - b.minV);
  const marginN = r2(b.maxV - maxV);
  const margins: [string, number][] = [['W', marginW], ['E', marginE], ['S', marginS], ['N', marginN]];
  for (const [side, m] of margins) {
    if (m < 0.3) fail(`bounds too tight on ${side} side: content margin ${n2(m)}u (< 0.3)`);
    if (m > 3.2) fail(`bounds too loose on ${side} side: content margin ${n2(m)}u (> 3.2)`);
  }

  /* ---------------- report ---------------- */
  const status = fails.length === 0 ? 'PASS' : `FAIL (${fails.length})`;
  console.log(`\n=== ${map.name} (${id}) — ${status} ===`);
  console.log(`  theme ${map.theme} · weather ${map.weather} · difficulty ${map.difficulty} x${map.difficultyScale} · accent ${map.accent}`);
  console.log(`  bounds ${n2(hSize)} x ${n2(vSize)} (h ${n1(b.minH)}..${n1(b.maxH)}, v ${n1(b.minV)}..${n1(b.maxV)}) · area ${Math.round(hSize * vSize)} · content margins W/E/S/N = ${margins.map(([, m]) => n2(m)).join(' / ')}`);
  console.log(`  camera hv (${n2(camH)}, ${n2(camV)}) viewHeight ${map.cameraStart.viewHeight}`);
  for (const lane of lanes) {
    const wp = lane.points[0];
    const ep = lane.points[lane.points.length - 1];
    const [sH, sV] = worldToHv(wp.x, wp.z);
    const [eH, eV] = worldToHv(ep.x, ep.z);
    const allowed = lane.allowedEnemies ? `${lane.allowedEnemies.length} types` : 'all types';
    console.log(`  lane ${lane.id.padEnd(9)} "${lane.name}" len ${n1(lane.length)}u width ${lane.width} (${allowed}) start (${n1(sH)}, ${n1(sV)}) end (${n1(eH)}, ${n1(eV)})`);
  }
  console.log(`  camp (${n1(ch)}, ${n1(cv)}) roadClear ${n2(campRoad)} nearestStart ${n1(stagingNearStart)}u | staging (${n1(sh)}, ${n1(sv)}) | gate (${n1(gh)}, ${n1(gv)}) laneEndSpread ${n2(maxEndErr)}u`);
  if (lanes.length > 1) console.log(`  lane separation min ${n2(minLaneSep)}u (${minLaneSepPair}, outside ${CONVERGE_RADIUS}u gate merge zone, >= 2.6)`);
  console.log(`  plots ${map.towerPlots.length} (min ${rule.minPlots}) laneClear min ${n2(minPlotLane)} (centreline, >= 2.0) · pair min ${n2(minPlotPair)} (>= 2.4) · village min ${n2(minPlotVillage)} (>= 2.4) · far(>3.6 edge) ${farPlots}`);
  console.log(`  village ${map.villagePlots.length}/3 pair min ${n2(minVillagePair)} (>= 2.6) | cottages ${map.cottages.length} (min ${Math.max(5, rule.minCottages)}) | max waypoint turn ${maxTurn.toFixed(0)} deg`);
  console.log(`  props ${map.props.length} (min ${rule.minProps}) · distinct kinds ${kindCounts.size}/32 · roadClear min ${n2(minPropRoad)} (>= 0.55) · spacing min ${minPropSpacing === Infinity ? '-' : n2(minPropSpacing)} · flagged ${flaggedProps}`);
  const topKinds = [...kindCounts.entries()].sort((a, c) => c[1] - a[1]).slice(0, 8).map(([k, c]) => `${k}×${c}`).join(', ');
  console.log(`  top props: ${topKinds}`);
  console.log(`  ravines ${map.ravines.length} [${ravineRects.map((rr, i) => `h${n1(rr.minH)}..${n1(rr.maxH)} v${n1(rr.minV)}..${n1(rr.maxV)}${map.ravines[i].glow ? ' ' + map.ravines[i].glow : ''}`).join(' | ')}] · bridges ${map.bridges.length}`);
  if (notes.length > 0) console.log(`  notes: ${notes.join('; ')}`);
  for (const f of fails) console.log(`  !! ${f}`);
  totalFailures += fails.length;
}

console.log(`\n${totalFailures === 0 ? 'PASS' : 'FAIL'}: ${MAP_ORDER.length} maps validated, ${totalFailures} layout issue(s).`);
if (totalFailures > 0) process.exitCode = 1;
