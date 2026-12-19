import * as THREE from 'three';
import { PALETTE } from '../../data/palette';

export type SurfacePattern = 0 | 1 | 2 | 3 | 4 | 5; // 0=none, 1=voronoi stone, 2=wood grain, 3=cobble road, 4=slate shingles, 5=brushed metal

export interface CelMaterialOptions {
  color: number;
  emissive?: number;
  emissiveIntensity?: number;
  rimColor?: number;
  rimStrength?: number;
  rimPower?: number;
  pattern?: SurfacePattern;
  patternScale?: number;
  patternStrength?: number;
  side?: THREE.Side;
  roughness?: number;
  metalness?: number;
  flatShading?: boolean;
  specularStrength?: number;
}

export interface CelUniforms {
  uRimColor: { value: THREE.Color };
  uRimStrength: { value: number };
  uRimPower: { value: number };
  uShadowTint: { value: THREE.Color };
  uPatternType: { value: number };
  uPatternScale: { value: number };
  uPatternStrength: { value: number };
  uSpecStrength: { value: number };
  uHitFlash: { value: number };
}

/**
 * Studio-grade Hades-inspired 3-band Cel Shader extending MeshStandardMaterial:
 * - Preserves full Three.js directional shadow map reception & multiple point lights
 * - Crisp stepped tonal bands with rich cool-indigo shadows (never muddy black)
 * - Stylized Fresnel rim light + subtle metallic specular glint
 * - World-space procedural Voronoi flagstone, wood grain, and carved cobble road
 * - 80ms HDR white hit-flash uniform
 */
export function createCelMaterial(opts: CelMaterialOptions): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: opts.color,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 0.0,
    roughness: opts.roughness ?? 0.82,
    metalness: opts.metalness ?? 0.06,
    side: opts.side ?? THREE.FrontSide,
    flatShading: opts.flatShading ?? true,
  });

  const uniforms: CelUniforms = {
    uRimColor: { value: new THREE.Color(opts.rimColor ?? PALETTE.moonLight) },
    uRimStrength: { value: opts.rimStrength ?? 0.28 },
    uRimPower: { value: opts.rimPower ?? 2.6 },
    uShadowTint: { value: new THREE.Color(PALETTE.shadowTint) },
    uPatternType: { value: opts.pattern ?? 0 },
    uPatternScale: { value: opts.patternScale ?? 0.55 },
    uPatternStrength: { value: opts.patternStrength ?? 0.28 },
    uSpecStrength: { value: opts.specularStrength ?? (opts.metalness ? opts.metalness * 0.45 : 0.06) },
    uHitFlash: { value: 0.0 },
  };

  mat.userData.celUniforms = uniforms;
  mat.customProgramCacheKey = () =>
    `cel_v3_p${opts.pattern ?? 0}_f${opts.flatShading === false ? 0 : 1}`;

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vCelWorldPos;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vCelWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vCelWorldPos;
        uniform vec3 uRimColor;
        uniform float uRimStrength;
        uniform float uRimPower;
        uniform vec3 uShadowTint;
        uniform float uPatternType;
        uniform float uPatternScale;
        uniform float uPatternStrength;
        uniform float uSpecStrength;
        uniform float uHitFlash;

        float celHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        vec2 celHash2(vec2 p) {
          return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
        }

        float celNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(celHash(i + vec2(0.0, 0.0)), celHash(i + vec2(1.0, 0.0)), u.x),
            mix(celHash(i + vec2(0.0, 1.0)), celHash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        // Organic Voronoi flagstone cracks with per-cell tint & moss patches
        vec2 celVoronoiStone(vec2 wp) {
          vec2 uv = wp * uPatternScale;
          vec2 n = floor(uv);
          vec2 f = fract(uv);
          float md1 = 8.0;
          float md2 = 8.0;
          float cellId = 0.0;
          for (int j = -1; j <= 1; j++) {
            for (int i = -1; i <= 1; i++) {
              vec2 g = vec2(float(i), float(j));
              vec2 o = celHash2(n + g) * 0.72 + 0.14;
              vec2 r = g + o - f;
              float d = dot(r, r);
              if (d < md1) {
                md2 = md1;
                md1 = d;
                cellId = celHash(n + g);
              } else if (d < md2) {
                md2 = d;
              }
            }
          }
          float edge = sqrt(md2) - sqrt(md1);
          float crack = smoothstep(0.015, 0.075, edge);
          float shade = (cellId - 0.5) * 0.36 + (celNoise(uv * 2.8) - 0.5) * 0.16;
          return vec2(mix(-0.46, shade, crack), 1.0 - crack);
        }

        float celCobblePattern(vec2 wp) {
          vec2 uv = wp * uPatternScale;
          vec2 gv = floor(uv);
          float rowOffset = mod(gv.y, 2.0) * 0.5;
          vec2 cell = fract(vec2(uv.x + rowOffset, uv.y));
          float edge = min(min(cell.x, 1.0 - cell.x), min(cell.y, 1.0 - cell.y));
          float bevel = smoothstep(0.04, 0.13, edge);
          float id = celHash(vec2(floor(uv.x + rowOffset), gv.y));
          float grain = (celNoise(uv * 4.2) - 0.5) * 0.15;
          return mix(-0.42, (id - 0.5) * 0.32 + grain, bevel);
        }

        float celWoodPattern(vec3 wp) {
          vec2 uv = vec2(wp.x + wp.z * 0.65, wp.y * 0.4) * uPatternScale * 2.2;
          float n = celNoise(vec2(uv.x * 4.5, uv.y * 0.9));
          float streak = sin(uv.x * 16.0 + n * 5.5) * 0.5 + 0.5;
          return (streak - 0.5) * 0.55;
        }

        // Overlapping gothic diamond/fish-scale slate roof shingles
        float celShinglePattern(vec3 wp) {
          vec2 uv = vec2(wp.x + wp.z * 0.72, wp.y * 1.45) * uPatternScale * 1.65;
          vec2 row = floor(uv);
          float stagger = mod(row.y, 2.0) * 0.5;
          vec2 cell = fract(vec2(uv.x + stagger, uv.y));
          float tip = abs(cell.x - 0.5) * 2.0 + cell.y * 0.85;
          float overlap = smoothstep(0.92, 1.06, tip);
          float id = celHash(vec2(floor(uv.x + stagger), row.y));
          float rowShade = smoothstep(0.0, 0.25, cell.y) * 0.35 - 0.18;
          return (id - 0.5) * 0.34 + rowShade - overlap * 0.46;
        }

        // Brushed/hammered dark metal sheen breakup
        float celMetalPattern(vec3 wp) {
          vec2 uv = vec2(wp.x * 0.9 + wp.z * 0.9, wp.y * 1.3) * uPatternScale * 2.8;
          float streak = celNoise(vec2(uv.x * 0.8, uv.y * 8.5));
          float dings = celNoise(uv * 3.8);
          return ((streak - 0.5) * 0.42 + (dings - 0.5) * 0.28);
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        if (uPatternType > 0.5 && uPatternType < 1.5) {
          vec2 st = celVoronoiStone(vCelWorldPos.xz);
          diffuseColor.rgb *= (1.0 + st.x * uPatternStrength);
          // Subtle mossy tint inside stone crevices
          float mossNoise = smoothstep(0.56, 0.85, celNoise(vCelWorldPos.xz * 0.22 + vec2(3.1, 7.4)));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.14, 0.27, 0.20), mossNoise * (0.28 + st.y * 0.35));
        } else if (uPatternType > 1.5 && uPatternType < 2.5) {
          float wp = celWoodPattern(vCelWorldPos);
          diffuseColor.rgb *= (1.0 + wp * uPatternStrength);
        } else if (uPatternType > 2.5 && uPatternType < 3.5) {
          float cp = celCobblePattern(vCelWorldPos.xz);
          float tempShift = (celNoise(vCelWorldPos.xz * 0.65) - 0.5) * 0.10;
          diffuseColor.rgb *= (1.0 + cp * uPatternStrength);
          diffuseColor.rgb += vec3(tempShift, tempShift * 0.2, -tempShift * 0.8);
        } else if (uPatternType > 3.5 && uPatternType < 4.5) {
          float sp = celShinglePattern(vCelWorldPos);
          diffuseColor.rgb *= (1.0 + sp * uPatternStrength);
        } else if (uPatternType > 4.5) {
          float mp = celMetalPattern(vCelWorldPos);
          diffuseColor.rgb *= (1.0 + mp * uPatternStrength);
        }`
      )
      .replace(
        '#include <opaque_fragment>',
        `{
          vec3 litColor = outgoingLight;
          float lum = dot(litColor, vec3(0.299, 0.587, 0.114));
          vec3 baseCol = max(diffuseColor.rgb, vec3(0.005));
          float ratio = lum / max(dot(baseCol, vec3(0.299, 0.587, 0.114)), 0.04);

          // 4-step Hades-style tonal bands for deeper architectural & unit dimensionality
          float band;
          if (ratio > 0.72) {
            band = 1.30;
          } else if (ratio > 0.44) {
            band = 0.92;
          } else if (ratio > 0.20) {
            band = 0.66;
          } else {
            band = 0.39;
          }

          vec3 celLit = baseCol * band;
          if (band < 0.46) {
            celLit = mix(uShadowTint * 1.22, celLit, 0.66);
          }

          // Preserve dynamic warm point light pools (lanterns, campfire, forge, spells!)
          float warmBoost = max(0.0, litColor.r - litColor.b);
          float extraGlow = max(0.0, ratio - 1.05);
          outgoingLight = mix(celLit, litColor, 0.48 + clamp(warmBoost * 0.28, 0.0, 0.28))
                        + totalEmissiveRadiance * 0.62
                        + baseCol * extraGlow * 0.30;

          vec3 viewDir = normalize(vViewPosition);
          vec3 nNorm = normalize(normal);

          // Vertical ground contact AO + subtle warm bounce on downward normals
          float groundAo = mix(0.76, 1.0, smoothstep(0.02, 1.15, vCelWorldPos.y));
          float aoWeight = 1.0 - abs(nNorm.y) * 0.65;
          outgoingLight *= mix(1.0, groundAo, clamp(aoWeight, 0.0, 1.0));
          outgoingLight += vec3(0.07, 0.035, 0.055) * max(0.0, -nNorm.y);

          // Stylized Fresnel rim light + subtle metallic specular snap
          float ndv = clamp(dot(nNorm, viewDir), 0.0, 1.0);
          float rim = pow(1.0 - ndv, uRimPower);
          outgoingLight += uRimColor * rim * uRimStrength;

          // Crisp anime/Hades specular highlight glint
          float spec = smoothstep(0.76, 0.84, max(0.0, dot(reflect(-vec3(0.45, 0.78, 0.42), nNorm), viewDir)));
          outgoingLight += uRimColor * spec * uSpecStrength;

          // Damage hit-flash override (HDR white)
          if (uHitFlash > 0.01) {
            outgoingLight = mix(outgoingLight, vec3(3.5, 3.35, 3.2), clamp(uHitFlash, 0.0, 1.0));
          }
        }
        #include <opaque_fragment>`
      );
  };

  return mat;
}

export function setMaterialHitFlash(mat: THREE.Material, flash: number): void {
  const u = (mat as THREE.MeshStandardMaterial).userData?.celUniforms as CelUniforms | undefined;
  if (u) {
    u.uHitFlash.value = flash;
  }
}

export function createEmissiveMaterial(color: number, intensity: number, doubleSided = false): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(color).multiplyScalar(intensity),
    toneMapped: false,
    side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
  });
  mat.userData.isEmissiveVfx = true;
  return mat;
}
