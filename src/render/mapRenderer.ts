import * as THREE from 'three';
import { HDR, PALETTE } from '../data/palette';
import { hvToWorld, worldToHv } from '../data/maps';
import type { MapDefinition, MapTheme, RavineDef } from '../types';
import { getMapLanes, type Lane } from '../sim/pathing';
import {
  MeshKit,
  buildCottage,
  buildPlotPad,
  buildProp,
  buildVillageGate,
  buildWarcamp,
  type GateView,
  type WarcampView,
} from './meshFactory';

/** Local mesh helper for static map geometry. */
function sm(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
  sx = 1,
  sy = 1,
  sz = 1,
  rx = 0,
  ry = 0,
  rz = 0,
  cast = true,
  receive = true,
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  m.rotation.set(rx, ry, rz);
  m.castShadow = cast;
  m.receiveShadow = receive;
  return m;
}

function hash2(a: number, b: number, salt = 0): number {
  const s = Math.sin(a * 127.1 + b * 311.7 + salt * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Transform a local offset by an anchor yaw + position (Three.js Y-rotation convention). */
function localToWorld(lx: number, ly: number, lz: number, ax: number, az: number, rotY: number): THREE.Vector3 {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  return new THREE.Vector3(ax + lx * c + lz * s, ly, az - lx * s + lz * c);
}

interface ThemeStyle {
  terrain: string;
  terrainRim: string;
  deep: string;
  deepRim: string;
  cobble: string;
  cobbleRim: string;
  cobbleDark: string;
  cobbleDarkRim: string;
  wall: string;
  wallRim: string;
}

/** Dark, cool and desaturated terrain tints per biome so HDR accents & VFX pop. */
const THEME_STYLE: Record<MapTheme, ThemeStyle> = {
  forest: {
    terrain: '#222A2B', terrainRim: '#8FB8A8', deep: '#171F21', deepRim: '#6A8F88',
    cobble: '#30353F', cobbleRim: '#9FB8D8', cobbleDark: '#242A33', cobbleDarkRim: '#7E98B0',
    wall: '#151A1C', wallRim: '#7FA898',
  },
  ravine: {
    terrain: '#222736', terrainRim: '#8FA8D8', deep: '#181C29', deepRim: '#6A7BA8',
    cobble: PALETTE.cobble, cobbleRim: '#9FB4E8', cobbleDark: PALETTE.cobbleDark, cobbleDarkRim: '#8FA0D0',
    wall: '#151724', wallRim: '#5F8CFF',
  },
  crossroads: {
    terrain: '#262733', terrainRim: '#9FA8D0', deep: '#1A1C27', deepRim: '#737EA8',
    cobble: '#343848', cobbleRim: '#A8B8E8', cobbleDark: '#272B3A', cobbleDarkRim: '#8894C0',
    wall: '#181A24', wallRim: '#8F9CD0',
  },
  quarry: {
    terrain: '#2A2529', terrainRim: '#D0967A', deep: '#1E1A1E', deepRim: '#A87660',
    cobble: '#33323B', cobbleRim: '#C8B0A0', cobbleDark: '#25242C', cobbleDarkRim: '#9C8884',
    wall: '#1A1518', wallRim: '#D8966A',
  },
  abbey: {
    terrain: '#212A36', terrainRim: '#8FB0D8', deep: '#171E2A', deepRim: '#6A8FA8',
    cobble: '#323A4A', cobbleRim: '#A0C0E0', cobbleDark: '#252C3A', cobbleDarkRim: '#7F98B8',
    wall: '#141A24', wallRim: '#6F9CC8',
  },
};

function createAbyssFloorMaterial(kit: MeshKit, glow?: string): THREE.ShaderMaterial {
  let glowA: THREE.Color;
  let glowB: THREE.Color;
  if (glow) {
    const c = new THREE.Color(glow);
    glowA = new THREE.Color(Math.max(0.05, c.r * 2.1), Math.max(0.05, c.g * 2.1), Math.max(0.05, c.b * 2.1));
    const l = c.clone().lerp(new THREE.Color('#FFFFFF'), 0.42);
    glowB = new THREE.Color(l.r * 2.5, l.g * 2.5, l.b * 2.5);
  } else {
    glowA = new THREE.Color(0.22, 0.48, 2.4); // abyssal blue
    glowB = new THREE.Color(1.25, 0.42, 2.6); // violet eldritch shimmer
  }
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGlowA: { value: glowA },
      uGlowB: { value: glowB },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uGlowA;
      uniform vec3 uGlowB;
      varying vec2 vUv;
      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n2(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      void main() {
        vec2 p = vUv * vec2(11.0, 3.4);
        float t = uTime * 0.16;
        float w = n2(vec2(p.x * 0.7 + t, p.y * 1.3 - t)) * 0.65 + n2(vec2(p.x * 1.7 - t * 1.5, p.y * 2.6 + t)) * 0.35;
        float veins = smoothstep(0.46, 0.8, w);
        float cores = smoothstep(0.72, 0.92, w);
        vec3 base = vec3(0.008, 0.012, 0.04);
        vec3 col = mix(base, uGlowA, veins);
        col += uGlowB * cores * (0.55 + 0.25 * sin(uTime * 1.3 + p.x));
        float edge = smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.92, vUv.y) * smoothstep(0.0, 0.03, vUv.x) * smoothstep(1.0, 0.97, vUv.x);
        col *= 0.55 + 0.45 * edge;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  kit.trackMat(mat);
  return mat;
}

/** Build a cobble ribbon for a lane directly in hv ground space. */
function buildRoadRibbonGeometry(lane: Lane, halfWidth: number, y: number): THREE.BufferGeometry {
  const pts = lane.points;
  const n = pts.length;
  const hvs = pts.map((p) => worldToHv(p.x, p.z));
  const positions: number[] = [];
  const indices: number[] = [];
  const stride = 2;
  const rows: number[] = [];
  for (let i = 0; i < n; i += stride) rows.push(i);
  if (rows[rows.length - 1] !== n - 1) rows.push(n - 1);

  for (let r = 0; r < rows.length; r++) {
    const i = rows[r];
    const prev = hvs[Math.max(0, i - 2)];
    const next = hvs[Math.min(n - 1, i + 2)];
    let tx = next[0] - prev[0];
    let tz = next[1] - prev[1];
    const len = Math.hypot(tx, tz) || 1;
    tx /= len;
    tz /= len;
    const nx = -tz;
    const nz = tx;
    const h = hvs[i][0];
    const v = hvs[i][1];
    // Local hv frame: x = h, z = -v
    positions.push(h + nx * halfWidth, y, -(v + nz * halfWidth));
    positions.push(h - nx * halfWidth, y, -(v - nz * halfWidth));
  }
  for (let r = 0; r < rows.length - 1; r++) {
    const a = r * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, c, b, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export interface StaticMapView {
  group: THREE.Group;
  plotPads: Map<string, THREE.Group>;
  gate: GateView;
  warcamp: WarcampView;
  cottageSmokes: THREE.Vector3[];
  /**
   * Optional ambient VFX emitters scattered by map props & architecture
   * (e.g. braziers, lanterns, shrine crystals, chimney smoke). Kinds are
   * resolved by sceneSync into VFXManager AmbientKinds.
   */
  propEmitters?: { kind: string; pos: THREE.Vector3 }[];
  updateStatic(time: number, dt: number, gateHpFrac: number): void;
}

interface RavineRect {
  def: RavineDef;
  rh: number;
  rv: number;
  h0: number;
  h1: number;
  v0: number;
  v1: number;
}

/**
 * Builds the complete static tabletop for a map: theme-tinted terrain slab
 * (with sunken ravines where defined), carved cobble roads, bridges, village
 * gate, cozy cottages (variants 0–4), decorative props, tower-plot pads and
 * the 3-tier warcamp. Also reports ambient VFX emitters for glowing props,
 * bridges, gate lanterns and warcamp fires.
 */
export function buildStaticMap(kit: MeshKit, map: MapDefinition, scene: THREE.Scene): StaticMapView {
  const group = new THREE.Group();
  group.name = `static_map_${map.id}`;
  scene.add(group);

  /* ---------------- hv ground frame (rotated -45°) ---------------- */
  const hvGroup = new THREE.Group();
  hvGroup.name = 'hv_ground';
  hvGroup.rotation.y = -Math.PI / 4;
  group.add(hvGroup);

  const b = map.hvBounds;
  const hSize = b.maxH - b.minH;
  const vSize = b.maxV - b.minV;
  const hc = (b.minH + b.maxH) / 2;
  const vc = (b.minV + b.maxV) / 2;

  const theme: MapTheme = map.theme ?? 'forest';
  const style = THEME_STYLE[theme] ?? THEME_STYLE.ravine;

  /* ---------------- Cached materials ---------------- */
  const terrainMat = kit.cel(`terrain_${theme}`, {
    color: style.terrain,
    rimColor: style.terrainRim,
    rimStrength: 0.12,
    pattern: 'stone',
    patternScale: 0.58,
  });
  const terrainDeep = kit.cel(`terrainDeep_${theme}`, {
    color: style.deep,
    rimColor: style.deepRim,
    rimStrength: 0.1,
    pattern: 'stone',
    patternScale: 0.85,
  });
  const ravineWall = kit.cel(`ravineWall_${theme}`, { color: style.wall, rimColor: style.wallRim, rimStrength: 0.32 });
  const cobble = kit.cel(`cobble_${theme}`, {
    color: style.cobble,
    rimColor: style.cobbleRim,
    rimStrength: 0.14,
    pattern: 'stone',
    patternScale: 1.15,
  });
  const cobbleDark = kit.cel(`cobbleDark_${theme}`, { color: style.cobbleDark, rimColor: style.cobbleDarkRim, rimStrength: 0.12 });
  const bridgeStone = kit.cel('bridgeStone', {
    color: '#3D445E',
    rimColor: '#B8C8FF',
    rimStrength: 0.22,
    pattern: 'stone',
    patternScale: 1.0,
  });
  const bridgeLight = kit.cel('bridgeLight', { color: '#596182', rimColor: '#FFE0A8', rimStrength: 0.24 });
  const iron = kit.cel('iron', { color: '#20212C', rimColor: '#A8B4D8', rimStrength: 0.32 });
  const rimStone = kit.cel('rimStone', { color: '#2E3345', rimColor: '#8FA8D8', rimStrength: 0.2 });
  const slabGeo = kit.geo('terrain_slab', () => new THREE.BoxGeometry(1, 1, 1));
  const unitBoxGeo = kit.geo('unit_box', () => new THREE.BoxGeometry(1, 1, 1));
  const unitPlaneXZ = kit.geo('unit_plane_xz', () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  const octaGeo = kit.geo('unit_octa', () => new THREE.OctahedronGeometry(0.5, 0));
  const rockChunkGeo = kit.geo('rim_rock', () => new THREE.DodecahedronGeometry(0.5, 0));
  const patchGeo = kit.geo('theme_patch', () => new THREE.CircleGeometry(0.5, 12).rotateX(-Math.PI / 2));

  const propEmitters: { kind: string; pos: THREE.Vector3 }[] = [];
  const abyssMats: THREE.ShaderMaterial[] = [];
  const cottageSpins: { obj: THREE.Object3D; base: number; speed: number }[] = [];
  const cottageBells: THREE.Object3D[] = [];

  /* ---------------- Ravine rectangles (hv space) ---------------- */
  const ravineRects: RavineRect[] = [];
  for (const rdef of map.ravines ?? []) {
    if (!rdef || !(rdef.lengthX > 0) || !(rdef.widthZ > 0)) continue;
    const [rh, rv] = worldToHv(rdef.x, rdef.z);
    ravineRects.push({ def: rdef, rh, rv, h0: rh - rdef.lengthX / 2, h1: rh + rdef.lengthX / 2, v0: rv - rdef.widthZ / 2, v1: rv + rdef.widthZ / 2 });
  }
  const inRavine = (h: number, v: number, pad = 0): boolean => {
    for (const rr of ravineRects) {
      if (h > rr.h0 - pad && h < rr.h1 + pad && v > rr.v0 - pad && v < rr.v1 + pad) return true;
    }
    return false;
  };

  /* ---------------- Deep skirt slab (chunky floating diorama edge) ---------------- */
  hvGroup.add(sm(slabGeo, terrainDeep, hc, -1.26, -vc, hSize + 0.5, 0.62, vSize + 0.5, 0, 0, 0, false, true));

  /* ---------------- Terrain slab with any number of ravines carved out ---------------- */
  const thick = 0.96;
  const hCuts = new Set<number>([b.minH, b.maxH]);
  const vCuts = new Set<number>([b.minV, b.maxV]);
  for (const rr of ravineRects) {
    if (rr.h0 > b.minH && rr.h0 < b.maxH) hCuts.add(rr.h0);
    if (rr.h1 > b.minH && rr.h1 < b.maxH) hCuts.add(rr.h1);
    if (rr.v0 > b.minV && rr.v0 < b.maxV) vCuts.add(rr.v0);
    if (rr.v1 > b.minV && rr.v1 < b.maxV) vCuts.add(rr.v1);
  }
  const hLines = [...hCuts].sort((p, q) => p - q);
  const vLines = [...vCuts].sort((p, q) => p - q);
  for (let i = 0; i < hLines.length - 1; i++) {
    for (let j = 0; j < vLines.length - 1; j++) {
      const h0 = hLines[i];
      const h1 = hLines[i + 1];
      const v0 = vLines[j];
      const v1 = vLines[j + 1];
      const ch = (h0 + h1) / 2;
      const cv = (v0 + v1) / 2;
      let carved = false;
      for (const rr of ravineRects) {
        if (ch > rr.h0 && ch < rr.h1 && cv > rr.v0 && cv < rr.v1) {
          carved = true;
          break;
        }
      }
      if (!carved) hvGroup.add(sm(slabGeo, terrainMat, ch, -thick / 2, -cv, h1 - h0, thick, v1 - v0, 0, 0, 0, false, true));
    }
  }

  /* ---------------- Every ravine: walls, glowing abyss, haze & crystals ---------------- */
  const wallGeo = unitBoxGeo;
  const wallH = 1.5;
  const wallY = -wallH / 2 + 0.02;
  const defaultCrystalGeo = octaGeo;
  for (let ri = 0; ri < ravineRects.length; ri++) {
    const rr = ravineRects[ri];
    const rw = rr.h1 - rr.h0;
    const rd = rr.v1 - rr.v0;
    const glowCss = rr.def.glow;
    const key = glowCss ?? `default_${ri}`;
    // Inner chasm walls descending into the abyss
    hvGroup.add(sm(wallGeo, ravineWall, rr.h0 + 0.12, wallY, -rr.rv, 0.26, wallH, rd, 0, 0, 0, false, false));
    hvGroup.add(sm(wallGeo, ravineWall, rr.h1 - 0.12, wallY, -rr.rv, 0.26, wallH, rd, 0, 0, 0, false, false));
    hvGroup.add(sm(wallGeo, ravineWall, rr.rh, wallY, -(rr.v0 + 0.12), rw, wallH, 0.26, 0, 0, 0, false, false));
    hvGroup.add(sm(wallGeo, ravineWall, rr.rh, wallY, -(rr.v1 - 0.12), rw, wallH, 0.26, 0, 0, 0, false, false));
    // Glowing abyss floor (default blue/violet, or custom ravine.glow colour)
    const abyssMat = createAbyssFloorMaterial(kit, glowCss);
    abyssMats.push(abyssMat);
    hvGroup.add(sm(patchGeo, abyssMat, rr.rh, -1.38, -rr.rv, rw - 0.2, 1, rd - 0.2, 0, 0, 0, false, false));
    // Additive eldritch haze hovering over the chasm floor so the river of light reads from afar
    const hdrA = new THREE.Color(glowCss ?? '#5A7BFF');
    const hdrB = glowCss ? new THREE.Color(glowCss).lerp(new THREE.Color('#FFFFFF'), 0.45) : new THREE.Color(PALETTE.violet);
    const hazeGeo = unitPlaneXZ;
    const haze = new THREE.Mesh(hazeGeo, kit.glow(`abyssHaze_${key}`, hdrA, 1.15));
    haze.position.set(rr.rh, -0.78, -rr.rv);
    haze.scale.set(rw * 1.03, 1, rd * 1.3);
    haze.layers.set(1);
    haze.renderOrder = 1;
    hvGroup.add(haze);
    const haze2 = new THREE.Mesh(hazeGeo, kit.glow(`abyssHazeB_${key}`, hdrB, 0.85));
    haze2.position.set(rr.rh + rw * 0.06, -0.7, -rr.rv + rd * 0.12);
    haze2.scale.set(rw * 0.55, 1, rd * 0.9);
    haze2.layers.set(1);
    haze2.renderOrder = 1;
    hvGroup.add(haze2);
    // Glowing crystal clusters along the chasm floor
    const crystalA = kit.hdr(`abyssCrystalA_${key}`, glowCss ? glowCss : '#4F9CFF', 2.6);
    const crystalB = kit.hdr(`abyssCrystalB_${key}`, glowCss ? new THREE.Color(glowCss).lerp(new THREE.Color('#FFFFFF'), 0.3) : PALETTE.violet, 2.4);
    const crystalCount = Math.max(6, Math.min(20, Math.round(rw * 1.05)));
    for (let i = 0; i < crystalCount; i++) {
      const t = (i + 0.5) / crystalCount;
      const cx = rr.h0 + 0.7 + t * (rw - 1.4);
      const side = i % 2 === 0 ? 1 : -1;
      const cz = -(rr.rv + side * (rd / 2 - 0.55 - (i % 3) * 0.2));
      const ch2 = 0.55 + (i % 3) * 0.28;
      const crystal = sm(
        defaultCrystalGeo,
        i % 3 === 0 ? crystalB : crystalA,
        cx,
        -1.4 + ch2 * 0.48,
        cz,
        0.34,
        ch2,
        0.34,
        0.2 * side,
        i * 0.8,
        0.22 * side,
        false,
        false,
      );
      hvGroup.add(crystal);
    }
  }

  /* ---------------- Themed ground overlays & rim decor (below road height) ---------------- */
  const addPatch = (mat: THREE.Material, h: number, v: number, sx: number, sz: number, ry: number, y: number): void => {
    const margin = Math.max(sx, sz) * 0.35;
    if (h < b.minH + margin || h > b.maxH - margin || v < b.minV + margin || v > b.maxV - margin) return;
    if (inRavine(h, v, Math.max(sx, sz) * 0.22)) return;
    const m = sm(patchGeo, mat, h, y, -v, sx, 1, sz, 0, ry, 0, false, true);
    hvGroup.add(m);
  };
  /** Rock chunk leaning against the tabletop rim just outside the playable bounds. */
  const addEdgeRock = (mat: THREE.Material, i: number, salt: number, size: number, outward: number, drop = 0.16): void => {
    const side = i % 4;
    const t = hash2(i * 0.73 + salt, salt * 1.9 + 2.1, salt) - 0.5;
    let h = hc + t * (hSize - 1.0);
    let v = vc + t * (vSize - 1.0);
    const out = outward + hash2(i, salt, 9) * 0.28;
    if (side === 0) v = b.minV - out;
    else if (side === 1) v = b.maxV + out;
    else if (side === 2) h = b.minH - out;
    else h = b.maxH + out;
    const sx = size * (0.9 + hash2(i, salt, 4) * 0.7);
    const sy = size * (0.55 + hash2(i, salt, 5) * 0.45);
    const sz = size * (0.8 + hash2(i, salt, 6) * 0.6);
    const rock = sm(rockChunkGeo, mat, h, sy * 0.14 - drop, -v, sx, sy, sz, hash2(i, salt, 7) * 0.8, hash2(i, salt, 8) * 6.28, hash2(i, salt, 10) * 0.6, false, true);
    hvGroup.add(rock);
  };
  if (theme === 'forest') {
    // Mossy emerald swards & darker damp hollows beneath the pines
    const mossA = kit.cel('themeMossA', { color: '#243429', rimColor: '#7FB090', rimStrength: 0.14 });
    const mossB = kit.cel('themeMossB', { color: '#1C2A27', rimColor: '#6AA098', rimStrength: 0.12 });
    const mossC = kit.cel('themeMossC', { color: '#2C3A2A', rimColor: '#9AC890', rimStrength: 0.14 });
    for (let i = 0; i < 58; i++) {
      const h = b.minH + 0.6 + hash2(i, 1.3, 1) * (hSize - 1.2);
      const v = b.minV + 0.6 + hash2(i, 2.7, 2) * (vSize - 1.2);
      const ed = Math.min(h - b.minH, b.maxH - h, v - b.minV, b.maxV - v);
      const big = ed < 2.0 ? 1.55 : 1.0;
      const sx = (1.1 + hash2(i, 3.1, 3) * 1.9) * big;
      const sz = (0.8 + hash2(i, 4.4, 4) * 1.3) * big;
      addPatch(i % 3 === 0 ? mossA : i % 3 === 1 ? mossB : mossC, h, v, sx, sz, hash2(i, 5.5, 5) * Math.PI, 0.013 + (i % 3) * 0.002);
    }
    const forestRockA = kit.cel('themeForestRockA', { color: '#2E3A38', rimColor: '#8FC0A8', rimStrength: 0.24 });
    const forestRockB = kit.cel('themeForestRockB', { color: '#243428', rimColor: '#8FC8A0', rimStrength: 0.2 });
    for (let i = 0; i < 24; i++) addEdgeRock(i % 3 === 0 ? forestRockB : forestRockA, i, 3, 0.62 + hash2(i, 11, 3) * 0.5, 0.3, 0.2);
  } else if (theme === 'ravine') {
    // Cold slate dust patches & frost-rimmed outcrops
    const slateA = kit.cel('themeSlatePatch', { color: '#2A3147', rimColor: '#8FA8E0', rimStrength: 0.14 });
    const slateB = kit.cel('themeSlatePatchB', { color: '#232A3E', rimColor: '#7A90C8', rimStrength: 0.12 });
    for (let i = 0; i < 24; i++) {
      const h = b.minH + 0.7 + hash2(i, 6.3, 21) * (hSize - 1.4);
      const v = b.minV + 0.7 + hash2(i, 2.9, 22) * (vSize - 1.4);
      addPatch(i % 2 === 0 ? slateA : slateB, h, v, 1.2 + hash2(i, 4.1, 23) * 1.6, 0.8 + hash2(i, 8.2, 24) * 1.1, hash2(i, 1.7, 25) * Math.PI, 0.013);
    }
    const frostRock = kit.cel('themeFrostRock', { color: '#3A4662', rimColor: '#9FC4FF', rimStrength: 0.34 });
    const ravineRock = kit.cel('themeRavineRock', { color: '#333C56', rimColor: '#A8C0FF', rimStrength: 0.3 });
    for (let i = 0; i < 20; i++) addEdgeRock(i % 2 === 0 ? frostRock : ravineRock, i, 5, 0.6 + hash2(i, 12, 5) * 0.5, 0.28, 0.18);
  } else if (theme === 'crossroads') {
    // Worn flagstone medallions & smashed paving scattered around the junction
    const paveA = kit.cel('themePavingPatch', { color: '#353A4C', rimColor: '#A8B8E8', rimStrength: 0.14 });
    const paveB = kit.cel('themePavingPatchB', { color: '#2B3042', rimColor: '#8898C8', rimStrength: 0.12 });
    for (let i = 0; i < 34; i++) {
      const h = b.minH + 0.8 + hash2(i, 3.3, 31) * (hSize - 1.6);
      const v = b.minV + 0.8 + hash2(i, 7.9, 32) * (vSize - 1.6);
      const sx = 1.0 + hash2(i, 5.1, 33) * 1.9;
      addPatch(i % 2 === 0 ? paveA : paveB, h, v, sx, sx * (0.55 + hash2(i, 2.2, 34) * 0.4), hash2(i, 9.4, 35) * Math.PI, 0.013 + (i % 2) * 0.002);
    }
    const milestone = kit.cel('themeMilestone', { color: '#474C64', rimColor: '#C8D4FF', rimStrength: 0.3, pattern: 'stone', patternScale: 1.6 });
    const milestoneDark = kit.cel('themeMilestoneDark', { color: '#363B50', rimColor: '#A0AEDC', rimStrength: 0.24, pattern: 'stone', patternScale: 1.6 });
    for (let i = 0; i < 20; i++) addEdgeRock(i % 2 === 0 ? milestone : milestoneDark, i, 7, 0.56 + hash2(i, 13, 7) * 0.48, 0.28, 0.16);
  } else if (theme === 'quarry') {
    // Stepped quarry benches hugging the outer rim (two terraces on the v edges, corner steps on h edges)
    const tierMat = kit.cel('themeQuarryTier', { color: '#3A3438', rimColor: '#D8A080', rimStrength: 0.2, pattern: 'stone', patternScale: 1.3 });
    const tierDark = kit.cel('themeQuarryTierDark', { color: '#2A262B', rimColor: '#A8806A', rimStrength: 0.16, pattern: 'stone', patternScale: 1.6 });
    for (const side of [-1, 1]) {
      const vBase = side > 0 ? b.maxV : b.minV;
      hvGroup.add(sm(slabGeo, tierMat, hc, -0.12, -(vBase + side * 0.36), hSize + 1.6, 0.64, 0.72, 0, 0, 0, false, true));
      hvGroup.add(sm(slabGeo, tierDark, hc, 0.1, -(vBase + side * 0.8), hSize + 0.6, 0.64, 0.44, 0, 0, 0, false, true));
      // broken bench blocks for a hand-hewn silhouette
      for (let i = 0; i < 6; i++) {
        const bh = hc + ((i + 0.5) / 6 - 0.5) * (hSize + 0.2);
        const ext = hash2(i, side, 41) * 0.9 + 0.4;
        hvGroup.add(sm(slabGeo, i % 2 === 0 ? tierMat : tierDark, bh, 0.42 + (i % 2) * 0.12, -(vBase + side * (1.02 + ext * 0.16)), 1.1 + ext, 0.5 + (i % 2) * 0.24, 0.5, 0, 0, 0, false, true));
      }
      // h-edge corner steps (only partial length, centre stays open)
      const hBase = side > 0 ? b.maxH : b.minH;
      for (const vs2 of [-1, 1]) {
        const vSeg = vc + vs2 * vSize * 0.34;
        hvGroup.add(sm(slabGeo, tierMat, hBase + side * 0.34, -0.14, -vSeg, 0.68, 0.6, vSize * 0.3, 0, 0, 0, false, true));
        hvGroup.add(sm(slabGeo, tierDark, hBase + side * 0.72, 0.06, -vSeg, 0.42, 0.56, vSize * 0.2, 0, 0, 0, false, true));
      }
    }
    // Soot / ash scorch patches below road height
    const ashMat = kit.cel('themeAsh', { color: '#1D191D', rimColor: '#6E5A5A', rimStrength: 0.1 });
    for (let i = 0; i < 26; i++) {
      const h = b.minH + 0.8 + hash2(i, 4.9, 42) * (hSize - 1.6);
      const v = b.minV + 0.8 + hash2(i, 1.6, 43) * (vSize - 1.6);
      addPatch(ashMat, h, v, 1.3 + hash2(i, 6.1, 44) * 1.8, 1.0 + hash2(i, 3.4, 45) * 1.3, hash2(i, 7.7, 46) * Math.PI, 0.012);
    }
    // Ember cracks & molten seams with small glowing pools
    const crackA = kit.hdr('themeEmberCrackA', '#FF5A1A', 2.4);
    const crackB = kit.hdr('themeEmberCrackB', '#FFB347', 2.9);
    for (let c = 0; c < 11; c++) {
      const ang = hash2(c, 21.1, 51) * Math.PI * 2;
      const rad = 0.26 + 0.28 * hash2(c, 22.3, 52);
      let h = hc + Math.cos(ang) * rad * hSize;
      let v = vc + Math.sin(ang) * rad * vSize;
      let dir = hash2(c, 23.7, 53) * Math.PI * 2;
      const segs = 4 + Math.floor(hash2(c, 24.1, 54) * 3);
      for (let sgi = 0; sgi < segs; sgi++) {
        dir += (hash2(c * 13 + sgi, 25.3, 55) - 0.5) * 1.25;
        const len = 0.34 + hash2(c * 17 + sgi, 26.9, 56) * 0.44;
        const nh = h + Math.cos(dir) * len;
        const nv = v + Math.sin(dir) * len;
        const mh = (h + nh) / 2;
        const mv = (v + nv) / 2;
        if (mh > b.minH + 0.3 && mh < b.maxH - 0.3 && mv > b.minV + 0.3 && mv < b.maxV - 0.3 && !inRavine(mh, mv, 0.4)) {
          const hot = sgi === 1 || sgi === segs - 2;
          const thick = Math.max(0.035, 0.13 - sgi * 0.02);
          hvGroup.add(sm(unitBoxGeo, hot ? crackB : crackA, mh, 0.016 + (sgi % 2) * 0.002, -mv, len * 1.1, 0.018, thick, 0, Math.atan2(nv - v, nh - h), 0, false, false));
        }
        h = nh;
        v = nv;
      }
      if (c % 3 === 0) {
        const ph = hc + Math.cos(ang) * rad * hSize;
        const pv = vc + Math.sin(ang) * rad * vSize;
        if (ph > b.minH + 0.8 && ph < b.maxH - 0.8 && pv > b.minV + 0.8 && pv < b.maxV - 0.8 && !inRavine(ph, pv, 0.8)) {
          hvGroup.add(sm(patchGeo, crackA, ph, 0.015, -pv, 0.7 + hash2(c, 27, 57) * 0.5, 1, 0.5 + hash2(c, 28, 58) * 0.4, 0, hash2(c, 29, 59) * Math.PI, 0, false, false));
        }
      }
    }
    const quarryRock = kit.cel('themeQuarryRock', { color: '#332C30', rimColor: '#D8A080', rimStrength: 0.26 });
    for (let i = 0; i < 22; i++) addEdgeRock(i % 3 === 0 ? tierDark : quarryRock, i, 9, 0.6 + hash2(i, 14, 9) * 0.55, 0.3, 0.2);
    // ember chunks glowing along the rim of the quarry
    for (let i = 0; i < 8; i++) addEdgeRock(i % 2 === 0 ? crackA : crackB, i * 3 + 1, 11, 0.3 + hash2(i, 15, 11) * 0.2, 0.5, 0.02);
  } else if (theme === 'abbey') {
    // Flagstone courtyard spilling out from the village gate
    const gateA = map.villageGateAnchor;
    const fwdX = Math.sin(gateA.rotationY);
    const fwdZ = Math.cos(gateA.rotationY);
    const cxw = gateA.x + fwdX * 2.5;
    const czw = gateA.z + fwdZ * 2.5;
    const [chv, cvv] = worldToHv(cxw, czw);
    if (!inRavine(chv, cvv, 1.6)) {
      const cMat = kit.cel('themeCourtyard', { color: '#3A4258', rimColor: '#8FD0E0', rimStrength: 0.16, pattern: 'stone', patternScale: 1.55 });
      const cMatDark = kit.cel('themeCourtyardDark', { color: '#2B3246', rimColor: '#7E9CC0', rimStrength: 0.14, pattern: 'stone', patternScale: 1.3 });
      const cMatLight = kit.cel('themeCourtyardLight', { color: '#4A5470', rimColor: '#B8E0F0', rimStrength: 0.2 });
      const courtyard = new THREE.Group();
      courtyard.position.set(cxw, 0, czw);
      courtyard.rotation.y = gateA.rotationY;
      const pave = sm(slabGeo, cMat, 0, 0.02, 0, 4.7, 0.05, 3.1, 0, 0, 0, false, true);
      courtyard.add(pave);
      // raised stone kerb + inner dark inlay border
      for (const s of [-1, 1]) {
        courtyard.add(sm(slabGeo, cMatDark, s * 2.42, 0.03, 0, 0.16, 0.08, 3.32, 0, 0, 0, false, true));
        courtyard.add(sm(slabGeo, cMatDark, 0, 0.03, s * 1.6, 4.98, 0.08, 0.16, 0, 0, 0, false, true));
      }
      courtyard.add(sm(slabGeo, cMatDark, 0, 0.026, 0, 3.9, 0.04, 0.12, 0, 0.0, 0, false, true));
      courtyard.add(sm(slabGeo, cMatDark, 0, 0.027, 0, 0.12, 0.04, 2.4, 0, 0.0, 0, false, true));
      // central octagonal medallion + sun-ring
      courtyard.add(sm(kit.geo('courtyard_medallion', () => new THREE.CylinderGeometry(0.92, 0.92, 0.035, 8)), cMatLight, 0, 0.036, 0, 1, 1, 1, 0, 0, 0, false, true));
      courtyard.add(sm(kit.geo('courtyard_ring', () => new THREE.TorusGeometry(0.62, 0.04, 4, 28).rotateX(Math.PI / 2)), cMatDark, 0, 0.058, 0, 1, 1, 1, 0, 0, 0, false, true));
      courtyard.add(sm(kit.geo('courtyard_disc', () => new THREE.CylinderGeometry(0.3, 0.3, 0.03, 12)), cMatDark, 0, 0.06, 0, 1, 1, 1, 0, 0, 0, false, true));
      // corner step slabs flanking the entrance from the gate
      for (const s of [-1, 1]) courtyard.add(sm(slabGeo, cMatLight, s * 1.9, 0.024, -1.72, 1.3, 0.05, 0.5, 0, 0, 0, false, true));
      group.add(courtyard);
    }
    // Teal rain-stains & candle-wax pools across the cloister grounds
    const stainA = kit.cel('themeTealStain', { color: '#1C464C', rimColor: '#6FE0D8', rimStrength: 0.18 });
    const stainB = kit.cel('themeTealStainB', { color: '#173A44', rimColor: '#58C0C8', rimStrength: 0.14 });
    for (let i = 0; i < 30; i++) {
      const h = b.minH + 0.7 + hash2(i, 5.7, 61) * (hSize - 1.4);
      const v = b.minV + 0.7 + hash2(i, 2.3, 62) * (vSize - 1.4);
      addPatch(i % 2 === 0 ? stainA : stainB, h, v, 1.1 + hash2(i, 8.8, 63) * 1.9, 0.7 + hash2(i, 3.9, 64) * 1.2, hash2(i, 6.4, 65) * Math.PI, 0.014);
    }
    const abbeyStone = kit.cel('themeAbbeyStone', { color: '#3B465C', rimColor: '#A8D8F0', rimStrength: 0.3, pattern: 'stone', patternScale: 1.5 });
    const abbeyStoneDark = kit.cel('themeAbbeyStoneDark', { color: '#2C3548', rimColor: '#8FC0E0', rimStrength: 0.22, pattern: 'stone', patternScale: 1.7 });
    for (let i = 0; i < 20; i++) addEdgeRock(i % 2 === 0 ? abbeyStone : abbeyStoneDark, i, 13, 0.58 + hash2(i, 16, 13) * 0.5, 0.28, 0.16);
  }

  /* ---------------- Subtle decorative border stones around the tabletop rim ---------------- */
  for (let i = 0; i < 22; i++) {
    const side = i % 4;
    const t = ((Math.floor(i / 4) + 0.5) / 6) * 2 - 1;
    let hh = hc + t * (hSize / 2 - 0.6);
    let vv = b.minV - 0.06;
    const sz = 0.34 + ((i * 7) % 5) * 0.045;
    if (side === 0) {
      hh = hc + t * (hSize / 2 - 0.6);
      vv = b.minV - 0.05;
    } else if (side === 1) {
      hh = hc + t * (hSize / 2 - 0.6);
      vv = b.maxV + 0.05;
    } else if (side === 2) {
      hh = b.minH - 0.05;
      vv = vc + t * (vSize / 2 - 0.6);
    } else {
      hh = b.maxH + 0.05;
      vv = vc + t * (vSize / 2 - 0.6);
    }
    hvGroup.add(sm(rockChunkGeo, rimStone, hh, -0.02, -vv, sz * 1.3, sz * 0.5, sz, 0.2, i, 0.1, false, true));
  }

  /* ---------------- Cobble roads ---------------- */
  const lanes = getMapLanes(map);
  lanes.forEach((lane, idx) => {
    const y = 0.032 + idx * 0.008;
    const curbGeo = buildRoadRibbonGeometry(lane, lane.width / 2 + 0.14, y - 0.014);
    kit.trackGeo(curbGeo);
    const curb = new THREE.Mesh(curbGeo, cobbleDark);
    curb.receiveShadow = true;
    curb.castShadow = false;
    hvGroup.add(curb);

    const roadGeo = buildRoadRibbonGeometry(lane, lane.width / 2, y);
    kit.trackGeo(roadGeo);
    const road = new THREE.Mesh(roadGeo, cobble);
    road.receiveShadow = true;
    road.castShadow = false;
    hvGroup.add(road);

    // Roadside rune stones framing the path (subtle crimson glow)
    const rune = kit.hdr('roadRune', PALETTE.crimson, 1.7);
    for (const s of [0.16, 0.5, 0.84]) {
      const i = Math.min(lane.points.length - 2, Math.floor(s * (lane.points.length - 1)));
      const p = lane.points[i];
      const q = lane.points[i + 1];
      const dx = q.x - p.x;
      const dz = q.z - p.z;
      const len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len;
      const nz = dx / len;
      for (const side of [-1, 1]) {
        const wx = p.x + nx * side * (lane.width / 2 + 0.42);
        const wz = p.z + nz * side * (lane.width / 2 + 0.42);
        const [ph, pv] = worldToHv(wx, wz);
        if (inRavine(ph, pv, 0.15)) continue;
        hvGroup.add(sm(kit.geo('road_rune_stone', () => new THREE.ConeGeometry(0.5, 1, 4)), rimStone, ph, 0.11, -pv, 0.16, 0.26, 0.16, 0, 0.4, 0.1, true, true));
        hvGroup.add(sm(octaGeo, rune, ph, 0.27, -pv, 0.08, 0.12, 0.08, 0, 0.4, 0, false, false));
      }
    }
  });

  /* ---------------- Bridges spanning ravines (0–3+) ---------------- */
  for (const br of map.bridges ?? []) {
    if (!br || !(br.sizeX > 0) || !(br.sizeZ > 0)) continue;
    const [bh, bv] = worldToHv(br.x, br.z);
    const deckTop = 0.016;
    const deck = sm(slabGeo, bridgeStone, bh, deckTop - 0.2, -bv, br.sizeX, 0.4, br.sizeZ, 0, 0, 0, true, true);
    hvGroup.add(deck);
    // Stone lantern-warm trim keystones along the deck edges
    const lanternMat = kit.hdr('bridgeLantern', PALETTE.villageWarm, HDR.village);
    // Side parapets with posts & glowing lantern caps
    const parapetZ = br.sizeZ / 2 - 0.22;
    for (const side of [-1, 1]) {
      hvGroup.add(sm(slabGeo, bridgeLight, bh, 0.32, -(bv + side * parapetZ), br.sizeX, 0.56, 0.26));
      hvGroup.add(sm(slabGeo, bridgeStone, bh, 0.63, -(bv + side * parapetZ), br.sizeX + 0.12, 0.1, 0.36));
      const postCount = 4;
      for (let i = 0; i < postCount; i++) {
        const px = bh - br.sizeX / 2 + 0.28 + (i / (postCount - 1)) * (br.sizeX - 0.56);
        const pz = -(bv + side * parapetZ);
        hvGroup.add(sm(slabGeo, bridgeStone, px, 0.46, pz, 0.44, 0.94, 0.44));
        hvGroup.add(sm(slabGeo, bridgeLight, px, 0.98, pz, 0.54, 0.12, 0.54));
        if (i === 0 || i === postCount - 1) {
          // warm lantern cube on the bridge corners
          hvGroup.add(sm(octaGeo, lanternMat, px, 1.22, pz, 0.24, 0.34, 0.24, 0, 0, 0, false, false));
          hvGroup.add(sm(slabGeo, iron, px, 1.05, pz, 0.07, 0.3, 0.07));
          const [wx, wz] = hvToWorld(px, -pz);
          propEmitters.push({ kind: 'lantern', pos: new THREE.Vector3(wx, 1.25, wz) });
        }
      }
    }
    // Massive piers diving into the ravine
    for (const px of [bh - br.sizeX * 0.24, bh + br.sizeX * 0.24]) {
      hvGroup.add(sm(slabGeo, bridgeStone, px, -1.15, -bv, 1.15, 2.3, br.sizeZ * 0.82));
      hvGroup.add(sm(slabGeo, bridgeLight, px, -0.06, -bv, 1.4, 0.24, br.sizeZ * 0.88));
    }
    // Glow spill from bridge lanterns
    const glowMat = kit.glow('bridgeGlow', PALETTE.villageWarm, 0.55);
    for (const side of [-1, 1]) {
      const glow = new THREE.Mesh(unitPlaneXZ, glowMat);
      glow.position.set(bh, 0.07, -(bv + side * (br.sizeZ / 2 - 1.1)));
      glow.scale.set(4.0, 1, 2.4);
      glow.layers.set(1);
      glow.renderOrder = 2;
      hvGroup.add(glow);
    }
  }

  /* ---------------- Village Gate ---------------- */
  const gate = buildVillageGate(kit);
  gate.group.position.set(map.villageGateAnchor.x, 0, map.villageGateAnchor.z);
  gate.group.rotation.y = map.villageGateAnchor.rotationY;
  group.add(gate.group);
  // gate lantern emitters (two wrought-iron lanterns flanking the arch)
  for (const side of [-1, 1]) {
    propEmitters.push({ kind: 'lantern', pos: localToWorld(side * 1.45, 1.97, 1.12, map.villageGateAnchor.x, map.villageGateAnchor.z, map.villageGateAnchor.rotationY) });
  }

  /* ---------------- Warcamp (tier 1 visible initially) ---------------- */
  const warcamp = buildWarcamp(kit);
  warcamp.group.position.set(map.warcampAnchor.x, 0, map.warcampAnchor.z);
  warcamp.group.rotation.y = map.warcampAnchor.rotationY;
  warcamp.tiers[1].visible = false;
  warcamp.tiers[2].visible = false;
  group.add(warcamp.group);
  for (const em of warcamp.emitters) {
    const kind = em.kind === 'fire' ? 'campfire' : em.kind === 'forge' ? 'forge' : em.kind === 'chariot' ? 'embers' : 'brazier';
    propEmitters.push({ kind, pos: localToWorld(em.local.x, em.local.y, em.local.z, map.warcampAnchor.x, map.warcampAnchor.z, map.warcampAnchor.rotationY) });
  }

  /* ---------------- Cozy decorative cottages (variants 0–4) ---------------- */
  const cottageSmokes: THREE.Vector3[] = [];
  for (const c of map.cottages) {
    const view = buildCottage(kit, c.variant ?? 0);
    view.group.position.set(c.x, 0, c.z);
    view.group.rotation.y = c.rotationY;
    view.group.scale.setScalar(c.scale ?? 1);
    group.add(view.group);
    view.group.updateMatrixWorld(true);
    const wp = view.smokeLocal.clone().applyMatrix4(view.group.matrixWorld);
    cottageSmokes.push(wp);
    const spin = view.group.userData.spin as { obj?: unknown; speed?: number } | undefined;
    if (spin && spin.obj instanceof THREE.Object3D) {
      cottageSpins.push({ obj: spin.obj, base: spin.obj.rotation.z, speed: spin.speed ?? 0.5 });
    }
    const bell = view.group.userData.bell;
    if (bell instanceof THREE.Object3D) cottageBells.push(bell);
  }

  /* ---------------- Fixed tower-plot pads ---------------- */
  const plotPads = new Map<string, THREE.Group>();
  for (const plot of map.towerPlots) {
    const pad = buildPlotPad(kit);
    pad.position.set(plot.x, 0, plot.z);
    group.add(pad);
    plotPads.set(plot.id, pad);
  }

  /* ---------------- Props (+ their glow / smoke emitters) ---------------- */
  for (const def of map.props) {
    const prop = buildProp(kit, def);
    prop.position.set(def.x, 0, def.z);
    group.add(prop);
    const localEmitters = prop.userData.emitters as { kind: string; pos: THREE.Vector3 }[] | undefined;
    if (localEmitters && localEmitters.length > 0) {
      prop.updateMatrixWorld(true);
      for (const em of localEmitters) {
        propEmitters.push({ kind: em.kind, pos: em.pos.clone().applyMatrix4(prop.matrixWorld) });
      }
    }
  }

  return {
    group,
    plotPads,
    gate,
    warcamp,
    cottageSmokes,
    propEmitters,
    updateStatic(time: number, dt: number, gateHpFrac: number): void {
      gate.tick(time, dt, gateHpFrac);
      warcamp.tick(time, dt);
      for (const m of abyssMats) m.uniforms.uTime.value = time;
      for (const sp of cottageSpins) sp.obj.rotation.z = sp.base + time * sp.speed;
      for (let i = 0; i < cottageBells.length; i++) cottageBells[i].rotation.z = Math.sin(time * 2.1 + i * 1.3) * 0.42;
    },
  };
}
