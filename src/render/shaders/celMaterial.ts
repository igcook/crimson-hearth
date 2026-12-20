import * as THREE from 'three';

/**
 * Stepped 3-band cel shader built on Three's MeshToonMaterial so that it keeps
 * real directional shadow-map reception for free. We inject:
 *  - a 5-texel gradient map (crushed shadow ~0.16 / mid ~0.58 / lit 1.0)
 *  - a crisp Fresnel rim light tinted per material
 *  - world-space procedural stone (Voronoi flagstones) + wood grain patterns
 *  - an HDR white `uHitFlash` override for the 80ms damage flash
 */

export const CEL_PATTERN = {
  none: 0,
  stone: 1,
  wood: 2,
} as const;

export type CelPattern = 'none' | 'stone' | 'wood';

export interface CelMaterialOptions {
  color: THREE.ColorRepresentation;
  rimColor?: THREE.ColorRepresentation;
  rimStrength?: number;
  pattern?: CelPattern;
  patternScale?: number;
  side?: THREE.Side;
  transparent?: boolean;
  opacity?: number;
  /** Optional vertex colors multiplier (rarely needed). */
  vertexColors?: boolean;
}

export interface CelUniforms {
  uRimColor: { value: THREE.Color };
  uRimStrength: { value: number };
  uHitFlash: { value: number };
  uPattern: { value: number };
  uPatternScale: { value: number };
}

let sharedGradient: THREE.DataTexture | null = null;

/** 5-texel toon ramp. Boundaries land around N·L ≈ 0.2 and 0.6. */
export function getCelGradientTexture(): THREE.DataTexture {
  if (sharedGradient) return sharedGradient;
  const data = new Uint8Array([
    41, 41, 41, 255, // crushed indigo shadow band
    41, 41, 41, 255,
    41, 41, 41, 255,
    148, 148, 148, 255, // midtone band
    255, 255, 255, 255, // lit band
  ]);
  const tex = new THREE.DataTexture(data, 5, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  sharedGradient = tex;
  return tex;
}

const FRAGMENT_COMMON = /* glsl */ `
#include <common>
varying vec3 vWPos;
uniform vec3 uRimColor;
uniform float uRimStrength;
uniform float uHitFlash;
uniform float uPattern;
uniform float uPatternScale;

float celHash21(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
float celNoise21(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(celHash21(i), celHash21(i + vec2(1.0, 0.0)), f.x),
    mix(celHash21(i + vec2(0.0, 1.0)), celHash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}
vec3 celPatternTone(vec3 wpos, float kind, float scale) {
  if (kind < 0.5) return vec3(1.0);
  if (kind < 1.5) {
    // World-space Voronoi flagstone cracks
    vec2 p = wpos.xz * scale;
    vec2 n = floor(p);
    vec2 f = fract(p);
    float f1 = 8.0;
    float f2 = 8.0;
    vec2 cid = vec2(0.0);
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        vec2 o = vec2(celHash21(n + g), celHash21(n + g + vec2(17.3, 9.1)));
        vec2 r = g + o - f;
        float d = dot(r, r);
        if (d < f1) { f2 = f1; f1 = d; cid = g; }
        else if (d < f2) { f2 = d; }
      }
    }
    float aa = clamp(fwidth(p.x) + fwidth(p.y), 0.0, 0.8);
    float edge = smoothstep(0.012, 0.07 + aa * 0.16, f2 - f1);
    float tone = 0.86 + 0.24 * celHash21(n + cid + vec2(3.1, 7.7));
    vec3 crack = vec3(0.50, 0.52, 0.62);
    return mix(crack, vec3(tone), edge);
  }
  // Wood grain: stretched streaks running vertically, with soft plank seams
  vec2 p = vec2((wpos.x + wpos.z) * scale * 1.15, wpos.y * scale * 4.6);
  float grain = celNoise21(p * vec2(2.2, 0.85)) * 0.62 + celNoise21(p * vec2(5.0, 1.9) + 4.1) * 0.38;
  float seam = smoothstep(0.02, 0.085, abs(fract(wpos.y * scale * 0.72) - 0.5));
  return vec3(0.70 + 0.42 * grain) * mix(0.70, 1.0, seam);
}
`;

export function createCelMaterial(opts: CelMaterialOptions): THREE.MeshToonMaterial {
  const mat = new THREE.MeshToonMaterial({
    color: opts.color,
    gradientMap: getCelGradientTexture(),
    side: opts.side ?? THREE.FrontSide,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    vertexColors: opts.vertexColors ?? false,
  });

  const rimColor = new THREE.Color(opts.rimColor ?? '#C8D4FF');
  const uniforms: CelUniforms = {
    uRimColor: { value: rimColor },
    uRimStrength: { value: opts.rimStrength ?? 0.22 },
    uHitFlash: { value: 0 },
    uPattern: { value: CEL_PATTERN[opts.pattern ?? 'none'] },
    uPatternScale: { value: opts.patternScale ?? 0.85 },
  };

  mat.userData.celUniforms = uniforms;
  mat.userData.isCelMaterial = true;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = uniforms.uRimColor;
    shader.uniforms.uRimStrength = uniforms.uRimStrength;
    shader.uniforms.uHitFlash = uniforms.uHitFlash;
    shader.uniforms.uPattern = uniforms.uPattern;
    shader.uniforms.uPatternScale = uniforms.uPatternScale;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vWPos = (modelMatrix * vec4(position, 1.0)).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', FRAGMENT_COMMON)
      .replace(
        'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
        `vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
        // Classic (non-physical) lighting intensities compensated for the 1/PI Lambert factor
        // so the 3-band ramp reads with punchy lit / mid / crushed-shadow contrast.
        outgoingLight *= 4.3;
        // World-space procedural surface pattern
        outgoingLight *= celPatternTone(vWPos, uPattern, uPatternScale);
        // Crisp Fresnel rim light (view-space normal vs. view direction)
        float celRim = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 3.0);
        outgoingLight += uRimColor * (celRim * uRimStrength);
        // 80ms HDR white hit flash
        outgoingLight = mix(outgoingLight, vec3(${HDR_HIT_FLASH()}), clamp(uHitFlash, 0.0, 1.0));`,
      );
  };

  // Every material shares the same compiled program, uniforms stay per-material.
  mat.customProgramCacheKey = () => 'crimson-hearth-cel-v1';
  return mat;
}

function HDR_HIT_FLASH(): string {
  return '3.5';
}

/** Read the shared per-material uniforms for an object created with createCelMaterial. */
export function getCelUniforms(mat: THREE.Material): CelUniforms | null {
  return (mat.userData?.celUniforms as CelUniforms | undefined) ?? null;
}
