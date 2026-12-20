import * as THREE from 'three';

/** Shared GLSL noise helpers for VFX shaders. */
const NOISE_GLSL = /* glsl */ `
float fxHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
float fxNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(fxHash(i), fxHash(i + vec2(1.0, 0.0)), f.x),
    mix(fxHash(i + vec2(0.0, 1.0)), fxHash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}
`;

/* ------------------------------------------------------------------ */
/* 1. Crimson Swoop — sweeping arc ribbon                              */
/* ------------------------------------------------------------------ */

export function createCrimsonSlashMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uProgress: { value: 0 },
      uOpacity: { value: 1 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uProgress;
      uniform float uOpacity;
      uniform float uTime;
      varying vec2 vUv;
      ${NOISE_GLSL}
      void main() {
        float along = vUv.x;
        float radial = vUv.y;
        float n = fxNoise(vec2(along * 16.0 - uTime * 5.0, radial * 7.0 + uTime * 2.0));
        float n2 = fxNoise(vec2(along * 34.0 + 13.0, radial * 15.0 - uTime * 4.0));
        // Sweep head advances along uv.x; trailing edge dissolves through noise.
        float head = smoothstep(uProgress - 0.16, uProgress + 0.015, along + (n - 0.5) * 0.26);
        float wipe = 1.0 - head;
        float trail = smoothstep(0.0, 0.25, n * 0.8 + n2 * 0.4 + (along - (uProgress - 0.72)) * 2.2);
        float fade = 1.0 - smoothstep(0.52, 0.99, uProgress);
        // Crescent ribbon band, brightest along a sweeping core.
        float band = smoothstep(0.01, 0.22, radial) * (1.0 - smoothstep(0.76, 1.0, radial));
        float core = smoothstep(0.30, 0.62, radial) * (1.0 - smoothstep(0.64, 0.86, radial));
        float streak = smoothstep(0.35, 0.85, fxNoise(vec2(along * 6.0, radial * 22.0 + uTime * 3.0)));
        float alpha = wipe * band * fade * uOpacity * (0.48 + 0.52 * trail) * (0.72 + 0.28 * streak);
        vec3 edgeC = vec3(3.2, 0.16, 0.42);
        vec3 midC = vec3(4.4, 0.55, 0.85);
        vec3 coreC = vec3(4.6, 3.4, 3.6);
        vec3 col = mix(edgeC, midC, smoothstep(0.1, 0.65, radial));
        col = mix(col, coreC, clamp(core * (0.45 + 0.55 * n) * (0.55 + 0.45 * trail), 0.0, 1.0));
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
  });
}

/** Ring-sector ribbon lying on the XZ plane, centered on +Z. */
export function createSlashGeometry(
  innerR = 0.62,
  outerR = 3.2,
  arc = 2.02,
  segA = 44,
  segR = 7,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let ir = 0; ir <= segR; ir++) {
    const rr = ir / segR;
    const r = innerR + (outerR - innerR) * rr;
    for (let ia = 0; ia <= segA; ia++) {
      const aa = ia / segA;
      const a = -arc / 2 + arc * aa;
      // Slight forward curve so the crescent feels like a claw sweep.
      const x = Math.sin(a) * r;
      const z = Math.cos(a) * r + 0.15 * Math.sin(aa * Math.PI);
      positions.push(x, 0, z);
      uvs.push(aa, rr);
    }
  }
  const row = segA + 1;
  for (let ir = 0; ir < segR; ir++) {
    for (let ia = 0; ia < segA; ia++) {
      const a0 = ir * row + ia;
      const a1 = a0 + 1;
      const b0 = a0 + row;
      const b1 = b0 + 1;
      indices.push(a0, b0, a1, a1, b0, b1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/* ------------------------------------------------------------------ */
/* 2. Ground mist — Blood Mist & Boiling Miasma pools                  */
/* ------------------------------------------------------------------ */

export function createGroundMistMaterial(
  color: THREE.ColorRepresentation,
  accent: THREE.ColorRepresentation,
  intensity = 1.0,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uColor: { value: new THREE.Color(color) },
      uAccent: { value: new THREE.Color(accent) },
      uIntensity: { value: intensity },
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
      uniform float uOpacity;
      uniform vec3 uColor;
      uniform vec3 uAccent;
      uniform float uIntensity;
      varying vec2 vUv;
      ${NOISE_GLSL}
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        float t = uTime;
        // Dual-octave scrolling noise + a swirling curl term.
        vec2 warp = vec2(fxNoise(p * 1.4 + vec2(t * 0.21, 3.1)), fxNoise(p * 1.4 + vec2(7.3, -t * 0.19)));
        float n1 = fxNoise(p * 1.75 + warp * 0.9 + vec2(t * 0.26, -t * 0.18));
        float n2 = fxNoise(p * 3.5 - vec2(t * 0.34, t * 0.22) + warp * 0.4);
        float n3 = fxNoise(p * 6.4 + vec2(-t * 0.4, t * 0.3) + warp * 0.15);
        float n = n1 * 0.55 + n2 * 0.3 + n3 * 0.15;
        float swirl = fxNoise(vec2(p.x * 2.6 - p.y * 1.4, p.y * 2.6 + p.x * 1.4) + vec2(t * 0.12, -t * 0.1));
        float edge = r + n * 0.34 + swirl * 0.2 - 0.13;
        float mask = 1.0 - smoothstep(0.58, 0.98, edge);
        // Wispy fog ribbons: bright filaments separated by translucent voids.
        float wisps = smoothstep(0.34, 0.78, n + swirl * 0.28);
        float ribbon = smoothstep(0.06, 0.5, abs(n - swirl * 0.35 + 0.08));
        float alpha = mask * (0.16 + 0.66 * wisps * ribbon + 0.2 * wisps) * uOpacity;
        vec3 col = mix(uColor, uAccent, clamp(wisps * 0.8 + swirl * 0.35, 0.0, 1.0));
        float rim = smoothstep(0.55, 0.95, r) * (1.0 - smoothstep(0.86, 1.0, r));
        col += uAccent * rim * 0.85;
        vec3 outC = col * uIntensity * (0.7 + 0.55 * wisps + 0.35 * rim);
        gl_FragColor = vec4(outC, alpha);
      }
    `,
  });
}

/* ------------------------------------------------------------------ */
/* 3. Holy Aura — rotating rune ring beneath Witch Hunters             */
/* ------------------------------------------------------------------ */

export function createHolyAuraMaterial(
  color: THREE.ColorRepresentation = '#FFF0A8',
  accent: THREE.ColorRepresentation = '#FFD166',
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uColor: { value: new THREE.Color(color) },
      uAccent: { value: new THREE.Color(accent) },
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
      uniform float uOpacity;
      uniform vec3 uColor;
      uniform vec3 uAccent;
      varying vec2 vUv;
      const float TAU = 6.28318530718;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        float a = atan(p.y, p.x);
        float rot = uTime * 0.55;

        // Outer double ring
        float ring = 1.0 - smoothstep(0.0, 0.028, abs(r - 0.86));
        float ring2 = 1.0 - smoothstep(0.0, 0.018, abs(r - 0.79));
        float ring3 = 1.0 - smoothstep(0.0, 0.014, abs(r - 0.56));

        // 8 radial rune ticks (rotating)
        float stepA = TAU / 8.0;
        float sector = abs(fract((a + rot) / stepA) - 0.5) * 2.0;
        float tickLine = 1.0 - smoothstep(0.04, 0.14, sector);
        float tickSpan = smoothstep(0.58, 0.63, r) * (1.0 - smoothstep(0.76, 0.80, r));
        float ticks = tickLine * tickSpan;
        // Small rune diamonds between ticks
        float sector2 = abs(fract((a + rot + stepA * 0.5) / stepA) - 0.5) * 2.0;
        float gap = 1.0 - smoothstep(0.05, 0.34, sector2);
        float gem = (1.0 - smoothstep(0.02, 0.055, abs(r - 0.675))) * gap;

        // Inner rotating 8-point star (rotates opposite direction)
        float a2 = a - rot * 1.5;
        float starR = 0.36 + 0.095 * cos(a2 * 8.0);
        float star = 1.0 - smoothstep(0.0, 0.02, abs(r - starR));
        float starFill = (1.0 - smoothstep(0.0, 0.09, r - starR)) * 0.18 * step(r, starR);
        // Counter-rotating diamond inside
        float a3 = a + rot * 2.1;
        float diaR = 0.16 / max(0.5, abs(cos(a3 * 2.0)) + abs(sin(a3 * 2.0)) * 0.01);
        float diaLine = (1.0 - smoothstep(0.0, 0.018, abs(r - min(0.22, 0.2 + 0.1 * abs(cos(a3 * 2.0)))))) ;
        float center = 1.0 - smoothstep(0.03, 0.08, r);

        float pulse = 0.82 + 0.18 * sin(uTime * 2.6);
        float v = (ring * 1.25 + ring2 * 0.55 + ring3 * 0.4 + ticks * 1.05 + gem * 0.9 + star * 0.9 + starFill + diaLine * 0.55 + center * 0.7) * pulse;
        v *= 1.0 - smoothstep(0.93, 1.0, r);

        vec3 col = mix(uAccent, uColor, smoothstep(0.3, 0.92, r));
        col = mix(col, uColor * 1.1, center * 0.5);
        float alpha = clamp(v, 0.0, 1.4) * uOpacity;
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
  });
}

/* ------------------------------------------------------------------ */
/* 4. Banner wind — vertex flutter for warcamp & village flags         */
/* ------------------------------------------------------------------ */

export function createBannerGeometry(width = 0.9, height = 1.35): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(width, height, 10, 9);
  // Move the top edge (uv.y = 1) to y = 0 so the banner hangs from its pole.
  geo.translate(0, -height / 2, 0);
  return geo;
}

export function createBannerWindMaterial(
  color: THREE.ColorRepresentation,
  accent: THREE.ColorRepresentation,
  seed = 0,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: false,
    uniforms: {
      uTime: { value: 0 },
      uSeed: { value: seed },
      uColor: { value: new THREE.Color(color) },
      uAccent: { value: new THREE.Color(accent) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uSeed;
      varying vec2 vUv;
      varying float vFold;
      void main() {
        vUv = uv;
        vec3 p = position;
        // Hanging weight: 0 at the fixed top edge, 1 at the fluttering bottom.
        float w = 1.0 - uv.y;
        float waveA = sin(uTime * 3.4 + uv.x * 5.2 + uv.y * 3.4 + uSeed * 2.7);
        float waveB = sin(uTime * 5.1 + uv.x * 9.0 - uv.y * 4.1 + uSeed * 1.3);
        float waveC = cos(uTime * 2.3 + uv.x * 2.4 + uSeed * 4.1);
        p.z += (waveA * 0.22 + waveB * 0.08) * w * (0.45 + 0.55 * uv.x);
        p.x += waveC * 0.06 * w;
        p.y += sin(uTime * 3.4 + uv.x * 5.2 + uSeed) * 0.035 * w;
        vFold = waveA * 0.65 + waveB * 0.35;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform vec3 uAccent;
      varying vec2 vUv;
      varying float vFold;
      void main() {
        // Vertical split with a gold diamond heraldry emblem
        float dx = abs(vUv.x - 0.5);
        float dy = abs(vUv.y - 0.56);
        float diamond = step(dx * 1.25 + dy, 0.21);
        float border = step(dx * 1.25 + dy, 0.27) * (1.0 - diamond);
        float stripe = step(0.035, dx) * step(dx, 0.085);
        vec3 cloth = mix(uColor, uAccent, clamp(diamond + stripe * 0.55, 0.0, 1.0));
        cloth = mix(cloth, uAccent * 0.25, border * 0.6);
        float shade = 0.78 + 0.22 * vFold;
        shade *= 1.0 - 0.16 * (1.0 - smoothstep(0.0, 0.16, vUv.y));
        gl_FragColor = vec4(cloth * shade, 1.0);
      }
    `,
  });
}

/* ------------------------------------------------------------------ */
/* 5. Cauldron boil — animated bubbling Voronoi liquid                 */
/* ------------------------------------------------------------------ */

export function createCauldronBoilMaterial(
  colorA: THREE.ColorRepresentation,
  colorB: THREE.ColorRepresentation,
  intensity = 2.6,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: false,
    depthWrite: true,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColorA: { value: new THREE.Color(colorA) },
      uColorB: { value: new THREE.Color(colorB) },
      uIntensity: { value: intensity },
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
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform float uIntensity;
      varying vec2 vUv;
      ${NOISE_GLSL}
      void main() {
        vec2 centered = (vUv - 0.5) * 2.0;
        float rimDist = length(centered);
        if (rimDist > 0.995) discard;
        vec2 p = centered * 4.6;
        vec2 ip = floor(p);
        vec2 fp = fract(p);
        float bubbles = 0.0;
        float hotSpots = 0.0;
        for (int j = -1; j <= 1; j++) {
          for (int i = -1; i <= 1; i++) {
            vec2 g = vec2(float(i), float(j));
            vec2 h = vec2(fxHash(ip + g), fxHash(ip + g + vec2(19.7, 5.3)));
            float cycle = fract(uTime * (0.34 + 0.28 * h.x) + h.y);
            vec2 center = g + 0.5 + 0.36 * sin(uTime * 1.4 + 6.2831 * h + vec2(0.0, 1.7));
            float d = length(center - fp);
            float radius = 0.34 * sin(cycle * 3.14159);
            float ring = 1.0 - smoothstep(radius * 0.55, radius + 0.02, d);
            float rim = smoothstep(radius * 0.62, radius, d) * (1.0 - smoothstep(radius, radius * 1.14 + 0.01, d));
            bubbles += ring * (1.0 - cycle) * 0.75 + rim * (0.45 + 0.55 * cycle);
            hotSpots += step(d, radius * 0.45) * (1.0 - cycle) * 0.8;
          }
        }
        float n = fxNoise(centered * 3.4 + vec2(0.0, uTime * 0.5));
        float swirl = fxNoise(centered * 6.5 - vec2(uTime * 0.35, 2.0));
        float glow = 0.38 + 0.36 * n + 0.22 * swirl + bubbles * 0.62 + hotSpots * 0.55;
        vec3 col = mix(uColorA, uColorB, clamp(bubbles * 0.55 + hotSpots * 0.8 + n * 0.3, 0.0, 1.0));
        col *= uIntensity * glow;
        float rimShade = smoothstep(0.80, 1.0, rimDist);
        col *= 1.0 - 0.55 * rimShade;
        col += uColorB * rimShade * 0.22 * uIntensity;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/* ------------------------------------------------------------------ */
/* 6. Coven Beacon vertical light column + ground glow helpers         */
/* ------------------------------------------------------------------ */

export function createBeaconBeamMaterial(color: THREE.ColorRepresentation): THREE.ShaderMaterial {
  const c = new THREE.Color(color);
  const hdr = new THREE.Color(c.r * 1.6, c.g * 1.6, c.b * 1.6);
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: hdr },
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
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        float fade = pow(1.0 - clamp(vUv.y, 0.0, 1.0), 1.7);
        float streaks = 0.55 + 0.45 * sin(vUv.x * 38.0 + uTime * 2.2) * sin(vUv.x * 17.0 - uTime * 1.4);
        float shimmer = 0.7 + 0.3 * sin(vUv.y * 24.0 - uTime * 3.0);
        float alpha = fade * (0.22 + 0.26 * streaks) * shimmer;
        gl_FragColor = vec4(uColor * alpha, alpha);
      }
    `,
  });
}

export function createGroundGlowMaterial(
  color: THREE.ColorRepresentation,
  intensity = 1.0,
): THREE.ShaderMaterial {
  const c = new THREE.Color(color);
  const hdr = new THREE.Color(c.r * intensity, c.g * intensity, c.b * intensity);
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: hdr },
      uOpacity: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        float d = length((vUv - 0.5) * 2.0);
        float a = pow(clamp(1.0 - d, 0.0, 1.0), 2.4) * uOpacity;
        gl_FragColor = vec4(uColor * a, a);
      }
    `,
  });
}

/* ================================================================== */
/* Studio Edition additions                                            */
/* ================================================================== */

/* ------------------------------------------------------------------ */
/* 7. Beam strand — scrolling plasma tube for continuous rays          */
/* ------------------------------------------------------------------ */

/** Unit energy tube extending along +Z from z = 0 to z = 1, radius 1. Scale X/Y for thickness and Z for length. */
export function createBeamStrandGeometry(radialSegments = 10): THREE.CylinderGeometry {
  const g = new THREE.CylinderGeometry(1, 1, 1, radialSegments, 1, true);
  g.translate(0, 0.5, 0);
  g.rotateX(Math.PI / 2);
  return g;
}

/**
 * Additive light-beam tube. The tube's facing ratio produces a soft volumetric
 * gradient, two scrolling noise octaves add turbulence and `uHeat` (0..1) widens
 * the white-hot core and accelerates the scroll.
 */
export function createBeamMaterial(
  color: THREE.ColorRepresentation = '#FF2448',
  coreColor: THREE.ColorRepresentation = '#FFF1DC',
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uHeat: { value: 0.4 },
      uOpacity: { value: 1 },
      uIntensity: { value: 1 },
      uSeed: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uCore: { value: new THREE.Color(coreColor) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      void main() {
        vUv = uv;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uHeat;
      uniform float uOpacity;
      uniform float uIntensity;
      uniform float uSeed;
      uniform vec3 uColor;
      uniform vec3 uCore;
      varying vec2 vUv;
      varying vec3 vNormalView;
      ${NOISE_GLSL}
      void main() {
        // View-space facing ratio: 1 at the centre of the tube, 0 at its silhouette.
        float facing = clamp(abs(normalize(vNormalView).z), 0.0, 1.0);
        float body = pow(facing, 1.35);
        float along = vUv.y;
        float scroll = uTime * (3.0 + uHeat * 3.8) + uSeed * 7.0;
        float n1 = fxNoise(vec2(vUv.x * 3.0 + uSeed * 5.0, along * 5.0 - scroll));
        float n2 = fxNoise(vec2(vUv.x * 6.0 - uSeed * 3.0, along * 11.0 - scroll * 1.9));
        float turb = n1 * 0.6 + n2 * 0.4;
        float coreMask = smoothstep(0.54 - uHeat * 0.18, 0.93, facing + (turb - 0.5) * 0.3);
        float pulse = 0.88 + 0.12 * sin(uTime * 43.0 + uSeed * 31.0);
        float fadeEnds = smoothstep(0.0, 0.03, along) * (1.0 - smoothstep(0.94, 1.0, along));
        vec3 col = mix(uColor, uCore, coreMask);
        float bright = (0.6 + 0.95 * coreMask + 0.4 * turb) * pulse * (0.8 + 0.7 * uHeat);
        float alpha = clamp(body * (0.62 + 0.38 * turb) * fadeEnds, 0.0, 1.0) * uOpacity;
        if (alpha < 0.003) discard;
        gl_FragColor = vec4(col * uIntensity * bright, alpha);
      }
    `,
  });
}

/* ------------------------------------------------------------------ */
/* 8. Lightning ribbon — camera-facing jagged arcs                     */
/* ------------------------------------------------------------------ */

/**
 * Dynamic ribbon strip with `segments + 1` rows of 2 vertices. Layout: row i has
 * vertices [2i] (left, uv.x = 0) and [2i + 1] (right, uv.x = 1); uv.y runs 0..1
 * along the arc. Callers rewrite the position attribute per arc.
 */
export function createLightningRibbonGeometry(segments = 14): THREE.BufferGeometry {
  const rows = segments + 1;
  const positions = new Float32Array(rows * 2 * 3);
  const uvs = new Float32Array(rows * 2 * 2);
  const indices: number[] = [];
  for (let i = 0; i < rows; i++) {
    const s = i / segments;
    uvs[i * 4 + 0] = 0;
    uvs[i * 4 + 1] = s;
    uvs[i * 4 + 2] = 1;
    uvs[i * 4 + 3] = s;
    positions[i * 6 + 2] = s;
    positions[i * 6 + 5] = s;
    if (i < segments) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/** Additive lightning / energy arc ribbon. Bright white-hot core with a coloured glow falloff. */
export function createLightningMaterial(color: THREE.ColorRepresentation = '#C9A6FF'): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uIntensity: { value: 1 },
      uColor: { value: new THREE.Color(color) },
      uCore: { value: new THREE.Color('#FFFFFF') },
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
      uniform float uOpacity;
      uniform float uIntensity;
      uniform vec3 uColor;
      uniform vec3 uCore;
      varying vec2 vUv;
      void main() {
        float x = (vUv.x - 0.5) * 2.0;
        float core = exp(-x * x * 17.0);
        float glow = exp(-x * x * 3.2) * 0.42;
        float flick = 0.8 + 0.2 * sin(vUv.y * 72.0 - uTime * 64.0 + x * 5.0);
        vec3 col = mix(uColor, uCore, core * 0.92);
        float alpha = clamp((core + glow) * flick * uOpacity, 0.0, 1.0);
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col * uIntensity * (0.85 + 0.95 * core) * flick, alpha);
      }
    `,
  });
}

/* ------------------------------------------------------------------ */
/* 9. Shield bubble — fresnel hex ward (paladin absorb shield)         */
/* ------------------------------------------------------------------ */

/** Additive fresnel bubble with a procedural hex lattice; meant for sphere geometry. */
export function createShieldBubbleMaterial(color: THREE.ColorRepresentation = '#FFE07A'): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.85 },
      uColor: { value: new THREE.Color(color) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      void main() {
        vUv = uv;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vNormalView;
      const vec2 HEX = vec2(1.0, 1.7320508);
      ${NOISE_GLSL}
      float hexEdge(vec2 p) {
        vec4 hC = floor(vec4(p, p - vec2(0.5, 1.0)) / HEX.xyxy) + 0.5;
        vec4 h = vec4(p - hC.xy * HEX, p - (hC.zw + 0.5) * HEX);
        vec2 q = (dot(h.xy, h.xy) < dot(h.zw, h.zw)) ? h.xy : h.zw;
        q = abs(q);
        float d = max(q.x, dot(q, vec2(0.5, 0.8660254)));
        return smoothstep(0.40, 0.5, d);
      }
      void main() {
        float facing = clamp(abs(normalize(vNormalView).z), 0.0, 1.0);
        float fresnel = pow(1.0 - facing, 2.0);
        vec2 hp = vec2(vUv.x * 18.0, vUv.y * 9.0);
        float edge = hexEdge(hp);
        float band = 0.55 + 0.45 * sin(vUv.y * 14.0 - uTime * 2.6 + vUv.x * 6.28);
        float scan = smoothstep(0.86, 1.0, sin(vUv.y * 6.28318 - uTime * 1.7) * 0.5 + 0.5);
        float shimmer = 0.9 + 0.1 * sin(uTime * 5.5 + vUv.x * 12.0);
        vec3 col = uColor * (0.7 + 2.1 * fresnel + edge * (0.5 + 0.7 * band));
        col += vec3(1.0, 0.95, 0.82) * (fresnel * fresnel * 1.1 + scan * edge * 0.7);
        float alpha = clamp(fresnel * 0.95 + edge * (0.2 + 0.45 * band) * (0.35 + 0.65 * fresnel) + scan * edge * 0.25, 0.0, 1.0) * uOpacity * shimmer;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col * (0.8 + 0.55 * band), alpha);
      }
    `,
  });
}

/* ------------------------------------------------------------------ */
/* 10. Nova shockwave ring — expanding detonation disc                 */
/* ------------------------------------------------------------------ */

/** Additive expanding shockwave on a unit XZ plane (drive uProgress 0..1 and uOpacity). */
export function createNovaRingMaterial(color: THREE.ColorRepresentation = '#FF1E42'): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uOpacity: { value: 1 },
      uColor: { value: new THREE.Color(color) },
      uCore: { value: new THREE.Color('#FFE9C8') },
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
      uniform float uProgress;
      uniform float uOpacity;
      uniform vec3 uColor;
      uniform vec3 uCore;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        float a = atan(p.y, p.x);
        float front = uProgress;
        float w = 0.17 - 0.09 * uProgress;
        float ring = smoothstep(front - w, front - 0.012, r) * (1.0 - smoothstep(front, front + 0.022, r));
        float streak = 0.62 + 0.38 * sin(a * 26.0 + uTime * 3.0 + r * 9.0) * sin(a * 11.0 - uTime * 2.0);
        float trail = smoothstep(front - 0.34, front, r) * (1.0 - smoothstep(front - 0.014, front, r));
        float flash = (1.0 - smoothstep(0.0, 0.55, uProgress)) * exp(-r * r * 9.0) * 1.5;
        float echo = (1.0 - smoothstep(0.0, 0.035, abs(r - front * 0.86))) * smoothstep(0.06, 0.4, uProgress) * 0.4;
        float inside = (1.0 - smoothstep(front - 0.03, front, r)) * step(r, 1.0) * 0.2;
        float v = ring * (0.75 + 0.45 * streak) + trail * 0.45 * streak + flash + echo + inside;
        float alpha = clamp(v, 0.0, 1.0) * uOpacity * (1.0 - smoothstep(0.93, 1.0, r));
        if (alpha < 0.004) discard;
        vec3 col = mix(uColor, uCore, clamp(ring * 0.7 + flash * 0.85 + echo * 0.4, 0.0, 1.0));
        col *= 0.8 + 0.6 * ring + 0.5 * flash;
        gl_FragColor = vec4(col * 2.8, alpha);
      }
    `,
  });
}

/* ------------------------------------------------------------------ */
/* 11. Moon sigil — procedural blood moon + rotating rune rings        */
/* ------------------------------------------------------------------ */

/** Additive sky sigil (crimson moon disc, craters, halo and counter-rotating rune rings) for Blood Moon. */
export function createMoonSigilMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uColor: { value: new THREE.Color('#FF2A3A') },
      uAccent: { value: new THREE.Color('#FFC46B') },
      uCore: { value: new THREE.Color('#FF8A3A') },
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
      uniform float uOpacity;
      uniform vec3 uColor;
      uniform vec3 uAccent;
      uniform vec3 uCore;
      varying vec2 vUv;
      const float TAU = 6.28318530718;
      ${NOISE_GLSL}
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;
        float a = atan(p.y, p.x);
        float t = uTime;
        float rot = t * 0.42;

        // Outer rune rings & ticks
        float ring1 = 1.0 - smoothstep(0.0, 0.02, abs(r - 0.9));
        float ring2 = 1.0 - smoothstep(0.0, 0.013, abs(r - 0.78));
        float sec = TAU / 18.0;
        float sd = abs(fract((a + rot) / sec) - 0.5) * 2.0;
        float ticks = (1.0 - smoothstep(0.05, 0.15, sd)) * smoothstep(0.8, 0.82, r) * (1.0 - smoothstep(0.88, 0.9, r));
        float secR = TAU / 7.0;
        float rd = abs(fract((a - rot * 1.5) / secR) - 0.5) * 2.0;
        float runes = (1.0 - smoothstep(0.08, 0.3, rd)) * smoothstep(0.62, 0.65, r) * (1.0 - smoothstep(0.72, 0.75, r));
        // Dynamic rotating crescent arc inside the rune band
        float arcBand = smoothstep(0.53, 0.56, r) * (1.0 - smoothstep(0.62, 0.65, r));
        float arcMask = smoothstep(0.15, 0.35, sin(a * 2.0 + rot * 2.3));

        // Moon disc with slow gibbous shading + noise craters
        float discR = 0.43;
        float disc = 1.0 - smoothstep(discR - 0.015, discR + 0.008, r);
        float craters = fxNoise(p * 6.5 + 4.0) * 0.6 + fxNoise(p * 15.0 + 1.3) * 0.4;
        float shade = smoothstep(-0.42, 0.52, -p.x * 0.82 - p.y * 0.6 + (craters - 0.5) * 0.85 + 0.04 * sin(t * 0.7));
        float rim = (1.0 - smoothstep(0.0, 0.045, abs(r - discR))) * disc;
        float halo = exp(-max(0.0, r - discR) * 7.5) * (1.0 - disc) * 0.62;
        float halo2 = exp(-max(0.0, r - discR) * 2.4) * (1.0 - disc) * 0.2;

        vec3 dark = uColor * 0.14;
        vec3 mid = uColor * 0.95;
        vec3 hot = uCore * 1.35;
        vec3 moonCol = mix(dark, mid, shade);
        moonCol = mix(moonCol, hot, clamp(craters * 0.42 * shade + rim * 0.55, 0.0, 1.0));
        moonCol += uAccent * exp(-max(0.0, length(p - vec2(0.16, 0.14)) * 1.0) * 4.5) * shade * 0.75;

        float rings = ring1 * 1.15 + ring2 * 0.6 + ticks * 0.95 + runes * 0.85 + arcBand * arcMask * 0.8;
        float pulse = 0.86 + 0.14 * sin(t * 2.6);
        vec3 ringCol = mix(uAccent, uColor, smoothstep(0.62, 0.9, r));
        vec3 col = moonCol * disc + uCore * halo + uColor * halo2 + ringCol * rings * 1.6;
        float alpha = clamp(disc * (0.5 + 0.5 * shade) * 1.25 + halo * 0.72 + halo2 * 0.5 + rings * 0.92, 0.0, 1.0) * uOpacity * pulse;
        alpha *= 1.0 - smoothstep(0.95, 1.0, r);
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col * 2.1, alpha);
      }
    `,
  });
}

/* ------------------------------------------------------------------ */
/* 12. Flame cone — volumetric scrolling flame jet                     */
/* ------------------------------------------------------------------ */

/** Open cone with apex at the origin pointing along +Z; radius 1 in X/Y, length 1 in Z. */
export function createFlameConeGeometry(radialSegments = 18): THREE.ConeGeometry {
  const g = new THREE.ConeGeometry(1, 1, radialSegments, 1, true);
  g.translate(0, 0.5, 0);
  g.rotateX(Math.PI / 2);
  return g;
}

/** Additive flame/ash jet cone. `color` is the outer body, `coreColor` the hot core near the nozzle. */
export function createFlameConeMaterial(
  color: THREE.ColorRepresentation = '#FF4A1A',
  coreColor: THREE.ColorRepresentation = '#FFD27A',
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uIntensity: { value: 1 },
      uSeed: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uCore: { value: new THREE.Color(coreColor) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      void main() {
        vUv = uv;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      uniform float uIntensity;
      uniform float uSeed;
      uniform vec3 uColor;
      uniform vec3 uCore;
      varying vec2 vUv;
      varying vec3 vNormalView;
      ${NOISE_GLSL}
      void main() {
        // ConeGeometry uv.y is 1 at the apex and 0 at the base, so invert it: along 0 = nozzle, 1 = tip.
        float along = clamp(1.0 - vUv.y, 0.0, 1.0);
        float facing = clamp(abs(normalize(vNormalView).z), 0.0, 1.0);
        float t = uTime * 2.7 + uSeed * 9.0;
        vec2 q = vec2(vUv.x * (3.0 + along * 3.2) + uSeed * 3.0, along * 4.4 - t);
        float n = fxNoise(q) * 0.6 + fxNoise(q * 2.1 + vec2(1.7, -t * 0.6)) * 0.4;
        float tongue = smoothstep(0.22, 0.74, n + (1.0 - along) * 0.44);
        float body = pow(facing, 1.1) * (1.0 - smoothstep(0.5, 1.0, along + (n - 0.5) * 0.4));
        float core = smoothstep(0.6, 0.95, facing) * (1.0 - smoothstep(0.0, 0.6, along));
        vec3 col = mix(uCore, uColor, smoothstep(0.12, 0.82, along));
        col = mix(col, uCore * 1.3, core * 0.62);
        float pulse = 0.86 + 0.14 * sin(uTime * 30.0 + uSeed * 17.0 + along * 9.0);
        float alpha = clamp(body * (0.4 + 0.64 * tongue) * uOpacity, 0.0, 1.0);
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col * uIntensity * (0.62 + 0.85 * tongue + core * 1.1) * pulse, alpha);
      }
    `,
  });
}

/* ------------------------------------------------------------------ */
/* 13. Weather field — camera-focus drifting ambient particles         */
/* ------------------------------------------------------------------ */

/**
 * Point-sprite weather shader shared by all WeatherKinds. `uMode` selects the
 * sprite shape: 0 glow (fireflies), 1 glow (embers), 2 leaf, 3 snowflake,
 * 4 ash fleck, 5 mist wisp. Expects a per-particle `aData` vec4 attribute of
 * (size, seed, alphaMul, spare).
 */
export function createWeatherPointsMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uIntensity: { value: 1 },
      uMode: { value: 0 },
      uPxPerUnit: { value: 48 },
      uCenter: { value: new THREE.Vector3() },
      uHalf: { value: new THREE.Vector2(17, 17) },
      uYRange: { value: new THREE.Vector2(0, 6) },
      uColorA: { value: new THREE.Color(2.3, 2.9, 0.85) },
      uColorB: { value: new THREE.Color(1.4, 2.4, 1.2) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uPxPerUnit;
      uniform float uMode;
      uniform vec3 uCenter;
      uniform vec2 uHalf;
      uniform vec2 uYRange;
      attribute vec4 aData;
      varying float vAlpha;
      varying float vSeed;
      varying float vRot;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewMatrix * wp;
        gl_PointSize = clamp(aData.x * uPxPerUnit, 1.0, 170.0);
        float seed = aData.y;
        vec2 d = abs(wp.xz - uCenter.xz) / uHalf;
        float hFade = 1.0 - smoothstep(0.8, 1.0, max(d.x, d.y));
        float yf = (wp.y - uYRange.x) / max(0.001, uYRange.y - uYRange.x);
        float vFade = smoothstep(0.0, 0.14, yf) * (1.0 - smoothstep(0.86, 1.0, yf));
        float a = hFade * vFade * aData.z;
        float tw = 0.5 + 0.5 * sin(uTime * (1.6 + seed * 2.6) + seed * 37.0);
        vRot = 0.0;
        if (uMode < 0.5) {
          a *= 0.22 + 0.78 * tw * tw;
        } else if (uMode < 1.5) {
          a *= 0.68 + 0.32 * tw;
          vRot = 0.0;
        } else if (uMode < 2.5) {
          vRot = seed * 6.28318 + uTime * (0.7 + seed * 1.9) + sin(uTime * 1.3 + seed * 20.0) * 0.7;
        } else if (uMode < 3.5) {
          a *= 0.78 + 0.22 * tw;
        } else if (uMode < 4.5) {
          a *= 0.66 + 0.34 * tw;
        } else {
          a *= 0.7 + 0.3 * sin(uTime * 0.45 + seed * 21.0);
        }
        vAlpha = clamp(a, 0.0, 1.0);
        vSeed = seed;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      uniform float uIntensity;
      uniform float uMode;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      varying float vAlpha;
      varying float vSeed;
      varying float vRot;
      void main() {
        vec2 p = gl_PointCoord - 0.5;
        float d = length(p);
        float shape = 0.0;
        float core = 0.0;
        if (uMode < 1.5) {
          // Soft glow sprite (fireflies & embers)
          shape = exp(-d * d * 24.0);
          core = exp(-d * d * 95.0);
        } else if (uMode < 2.5) {
          // Rotated leaf silhouette with a centre vein
          float c = cos(vRot);
          float s = sin(vRot);
          vec2 q = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
          float taper = max(0.22, 1.0 - abs(q.y) * 1.9);
          float r = length(vec2(q.x * 2.9 / taper, q.y * 2.05));
          shape = 1.0 - smoothstep(0.62, 0.78, r);
          float vein = 1.0 - smoothstep(0.03, 0.12, abs(q.x));
          core = vein * shape * 0.4;
        } else if (uMode < 3.5) {
          // Pale snowflake: soft disc + thin cross sparkle
          float disc = 1.0 - smoothstep(0.16, 0.46, d);
          float sparkle = max(1.0 - smoothstep(0.0, 0.055, abs(p.x)), 1.0 - smoothstep(0.0, 0.055, abs(p.y)));
          float flare = sparkle * (1.0 - smoothstep(0.24, 0.48, d));
          shape = max(disc * 0.82, flare * 0.66);
          core = flare * 0.5;
        } else if (uMode < 4.5) {
          // Irregular ash fleck
          vec2 q = abs(p) * 2.0;
          float wob = 0.16 * sin(p.x * 9.0 + vSeed * 23.0) + 0.1 * sin(p.y * 11.0 + vSeed * 11.0);
          float box = 1.0 - smoothstep(0.3, 0.52, max(q.x, q.y + wob));
          shape = box * (0.55 + 0.45 * exp(-d * d * 9.0));
        } else {
          // Large soft mist wisp
          shape = exp(-d * d * 7.0) * (1.0 - smoothstep(0.36, 0.5, d));
        }
        float alpha = clamp(shape * vAlpha * uOpacity, 0.0, 1.0);
        if (alpha < 0.004) discard;
        vec3 col = mix(uColorA, uColorB, smoothstep(0.15, 0.9, vSeed));
        col = mix(col, vec3(1.0), clamp(core, 0.0, 1.0) * 0.8);
        vec3 outC = col * uIntensity * (0.78 + 0.55 * core);
        gl_FragColor = vec4(outC, alpha);
      }
    `,
  });
}

/* ================================================================== */
/* V2 additions — arcane beams, magic circles, flock vortex            */
/* ================================================================== */

/* ------------------------------------------------------------------ */
/* 14. Arcane beam tube — tasteful magical laser strand                */
/* ------------------------------------------------------------------ */

/**
 * Reworked Crimson Ray strand material (for `createBeamStrandGeometry`).
 * Tone-mapped by design: outer ribbons stay around 0.6–1.0, the tinted core
 * peaks around 1.2–1.6 so bloom adds a gentle halo instead of a white wall.
 * Motifs: flowing rune glyphs (diamonds / dots / bars) along the centre,
 * a wavy shimmering ribbon, soft tapered ends, gentle breathing pulse and
 * optional crisscross sparkle (`uSparkle`) for Prism of Ruin.
 * Uniforms: uTime, uHeat (0..1), uOpacity, uIntensity, uSeed, uSpeed, uGlyph,
 * uSparkle, uColor (outer), uCore (inner), uAccent (glyphs / glints).
 */
export function createArcaneBeamMaterial(
  color: THREE.ColorRepresentation = '#FF4D8C',
  coreColor: THREE.ColorRepresentation = '#B36BFF',
  accentColor: THREE.ColorRepresentation = '#FFD9E6',
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uHeat: { value: 0.5 },
      uOpacity: { value: 1 },
      uIntensity: { value: 1.05 },
      uSeed: { value: 0 },
      uSpeed: { value: 1 },
      uGlyph: { value: 0.85 },
      uSparkle: { value: 0.25 },
      uColor: { value: new THREE.Color(color) },
      uCore: { value: new THREE.Color(coreColor) },
      uAccent: { value: new THREE.Color(accentColor) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      void main() {
        vUv = uv;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uHeat;
      uniform float uOpacity;
      uniform float uIntensity;
      uniform float uSeed;
      uniform float uSpeed;
      uniform float uGlyph;
      uniform float uSparkle;
      uniform vec3 uColor;
      uniform vec3 uCore;
      uniform vec3 uAccent;
      varying vec2 vUv;
      varying vec3 vNormalView;
      ${NOISE_GLSL}
      void main() {
        vec3 n = normalize(vNormalView);
        float facing = clamp(abs(n.z), 0.0, 1.0); // 1 at tube centre, 0 at silhouette
        float sx = clamp(n.x, -1.0, 1.0);         // -1..1 across the tube as seen on screen
        float along = vUv.y;                      // 0 emitter .. 1 far end
        float t = uTime;
        float heat = clamp(uHeat, 0.0, 1.0);
        float breath = 0.87 + 0.13 * sin(t * 2.4 + uSeed * 5.7);
        float speed = (1.5 + heat * 1.5) * uSpeed;
        float flow = along * 5.5 - t * speed + uSeed * 3.1;
        float n1 = fxNoise(vec2(sx * 1.6 + uSeed * 4.0, flow));
        float n2 = fxNoise(vec2(sx * 2.8 - uSeed * 2.0, flow * 2.1 + 2.7));
        float turb = n1 * 0.62 + n2 * 0.38;

        // Wavy shimmering band travelling down the strand (sin displacement driven by noise).
        float wave = sin(flow * 2.4 + sin(sx * 3.4 + t * 1.9 + uSeed * 3.0) * 1.5 + turb * 2.4);
        float ribbon = 0.5 + 0.5 * wave;

        // Radial profile: broad soft aura, luminous body, thin tinted centre line.
        float aura = pow(facing, 0.55) * 0.34;
        float body = pow(facing, 1.35) * (0.6 + 0.4 * turb);
        float core = pow(facing, 6.0) * (0.72 + 0.28 * ribbon);

        // Flowing rune glyphs (diamonds / dots / bars) riding the centre of the strand.
        float gflow = along * 5.2 - t * speed * 0.72 + uSeed * 2.3;
        float cell = floor(gflow);
        float cf = fract(gflow);
        float rnd = fract(sin(cell * 91.7 + uSeed * 17.3) * 43758.5453);
        float glyphOn = step(0.4, rnd) * uGlyph;
        float dy = (cf - 0.5) * 1.12;
        float dia = 1.0 - smoothstep(0.0, 0.055, abs(sx) * 0.95 + abs(dy) * 1.3 - (0.21 + 0.06 * fract(rnd * 3.7)));
        float dotc = 1.0 - smoothstep(0.02, 0.055, length(vec2(sx * 0.85, dy)));
        float bar = (1.0 - smoothstep(0.025, 0.065, abs(dy))) * (1.0 - smoothstep(0.32, 0.44, abs(sx)));
        float glyph = glyphOn * max(dia * 0.9, max(dotc * 0.95, bar * 0.55));

        // Delicate crisscross sparkle (Prism of Ruin): two counter-travelling diagonal glints.
        float c1 = 1.0 - smoothstep(0.0, 0.06, abs(fract(along * 7.0 - t * speed * 1.05 + sx * 1.35) - 0.5) - 0.045);
        float c2 = 1.0 - smoothstep(0.0, 0.06, abs(fract(along * 5.5 - t * speed * 0.9 - sx * 1.35) - 0.5) - 0.04);
        float criss = (c1 + c2) * uSparkle * (0.35 + 0.65 * abs(sx)) * smoothstep(0.25, 0.9, facing);

        // Soft tapered ends; near-transparent at the emitter to keep overdraw low.
        float taper = smoothstep(0.0, 0.16, along) * (1.0 - smoothstep(0.86, 1.0, along));
        float alpha = clamp((aura + body * 0.86 + core * 0.55 + glyph * 0.62 + criss * 0.5) * uOpacity, 0.0, 1.0) * taper;

        vec3 col = uColor * (0.64 + 0.36 * ribbon);
        col = mix(col, uCore, clamp(pow(facing, 2.4) * (0.5 + 0.32 * turb) + ribbon * 0.14, 0.0, 1.0));
        col += uAccent * glyph * 0.45 + uAccent * criss * 0.4;
        col += uAccent * core * 0.22; // tinted highlight (never a pure-white blowout)
        float k = uIntensity * (0.86 + 0.22 * heat) * breath;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col * k, alpha);
      }
    `,
  });
}

/* ------------------------------------------------------------------ */
/* 15. Arcane veil — translucent ribbon for Eclipse Ray                */
/* ------------------------------------------------------------------ */

/** Ribbon strip in the local XZ plane: width 1 along X (-0.5..0.5), length 1 along +Z, uv.x across, uv.y along. */
export function createBeamVeilGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array([-0.5, 0, 0, 0.5, 0, 0, -0.5, 0, 1, 0.5, 0, 1]);
  const uvs = new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]);
  const normals = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]);
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setIndex([0, 2, 1, 1, 2, 3]);
  return geo;
}

/**
 * Translucent "veil of light" ribbon for Eclipse Ray (for `createBeamVeilGeometry`).
 * Feathered pastel sheet + bright thin wiggle centre line + solar rune glyphs
 * (diamonds, rings, sun bars) + optional star glints. Centre peaks ~1.3–1.6,
 * sheet body ~0.15–0.4, so the beam reads as soft lavender/rose-gold magic.
 * Uniforms match `createArcaneBeamMaterial` (uColor = lavender body, uCore = rose-gold,
 * uAccent = pale gold centre / glyphs).
 */
export function createArcaneVeilMaterial(
  color: THREE.ColorRepresentation = '#C796FF',
  coreColor: THREE.ColorRepresentation = '#FF9E8E',
  accentColor: THREE.ColorRepresentation = '#FFE3A6',
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uHeat: { value: 0.5 },
      uOpacity: { value: 1 },
      uIntensity: { value: 1.08 },
      uSeed: { value: 0 },
      uSpeed: { value: 1 },
      uGlyph: { value: 0.9 },
      uSparkle: { value: 0.45 },
      uColor: { value: new THREE.Color(color) },
      uCore: { value: new THREE.Color(coreColor) },
      uAccent: { value: new THREE.Color(accentColor) },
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
      uniform float uHeat;
      uniform float uOpacity;
      uniform float uIntensity;
      uniform float uSeed;
      uniform float uSpeed;
      uniform float uGlyph;
      uniform float uSparkle;
      uniform vec3 uColor;
      uniform vec3 uCore;
      uniform vec3 uAccent;
      varying vec2 vUv;
      ${NOISE_GLSL}
      void main() {
        float ax = (vUv.x - 0.5) * 2.0;
        float aa = abs(ax);
        float along = vUv.y;
        float t = uTime;
        float heat = clamp(uHeat, 0.0, 1.0);
        float breath = 0.88 + 0.12 * sin(t * 2.2 + uSeed * 4.3);
        float speed = (1.25 + heat * 1.45) * uSpeed;
        float flow = along * 4.0 - t * speed + uSeed * 2.4;
        float n = fxNoise(vec2(ax * 1.5 + uSeed * 3.0, flow)) * 0.62 + fxNoise(vec2(ax * 3.1 + 1.7, flow * 2.15 + 3.1)) * 0.38;

        // Feathered translucent sheet (slightly wavy edges) — the "veil".
        float edge = clamp(aa + (n - 0.5) * 0.34 * (0.3 + 0.7 * aa), 0.0, 1.0);
        float sheet = pow(1.0 - edge, 0.85);
        float band = 0.5 + 0.5 * sin(flow * 2.8 + ax * 2.6 + n * 2.2);

        // Bright thin centre line with a gentle wiggle + a wider soft heart around it.
        float wig = (n - 0.5) * 0.2 + sin(along * 11.0 - t * (1.9 + heat * 1.3) + uSeed * 2.0) * 0.04;
        float dxC = ax - wig;
        float line = exp(-dxC * dxC * 120.0);
        float heart = exp(-dxC * dxC * 26.0) * sheet;
        float lineGlow = exp(-dxC * dxC * 12.0) * sheet;

        // Solar rune glyphs riding the centre line: diamonds, rings, sun bars.
        float gflow = along * 6.0 - t * speed * 0.72 + uSeed * 1.9;
        float cell = floor(gflow);
        float cf = fract(gflow);
        float rnd = fract(sin(cell * 91.7 + uSeed * 13.1) * 43758.5453);
        float glyphOn = step(0.34, rnd) * uGlyph;
        float dy = (cf - 0.5) * 1.15;
        float dia = 1.0 - smoothstep(0.0, 0.05, abs(dxC) * 1.6 + abs(dy) * 1.05 - 0.19);
        float ring = 1.0 - smoothstep(0.0, 0.045, abs(length(vec2(dxC * 2.6, dy * 1.25)) - 0.2));
        float rays = (1.0 - smoothstep(0.02, 0.055, abs(dy))) * smoothstep(0.06, 0.12, abs(dxC)) * (1.0 - smoothstep(0.24, 0.3, abs(dxC)));
        float glyph = glyphOn * mix(dia, max(ring, rays * 0.8), step(0.62, fract(rnd * 5.7)));

        // Sparse star glints twinkling inside the sheet.
        float gln = fxNoise(vec2(along * 14.0 - t * speed * 1.1, ax * 6.0 + uSeed));
        float glint = pow(clamp(gln, 0.0, 1.0), 12.0) * 5.0 * uSparkle * sheet;

        float taper = smoothstep(0.0, 0.14, along) * (1.0 - smoothstep(0.88, 1.0, along));

        vec3 col = uColor * (0.72 + 0.28 * band);
        col = mix(col, uCore, clamp((0.2 + 0.34 * band) * (1.0 - aa * 0.72) + 0.1 * n, 0.0, 1.0));
        col += uAccent * glyph * 0.4;
        col = mix(col, uAccent, clamp(line * 0.8 + heart * 0.55, 0.0, 1.0));
        col += uAccent * glint * 0.3;

        float alpha = clamp(
          sheet * (0.58 + 0.3 * band) * (0.68 + 0.32 * n) + heart * 0.34 + lineGlow * 0.08 + line * 0.5 + glyph * 0.45 + glint,
          0.0, 1.0
        ) * uOpacity;
        float k = uIntensity * (0.86 + 0.22 * heat) * breath;
        if (alpha * taper < 0.004) discard;
        gl_FragColor = vec4(col * k, alpha * taper);
      }
    `,
  });
}

/* ------------------------------------------------------------------ */
/* 16. Magic circle — rotating rune sigil (emitter rings, ground casts) */
/* ------------------------------------------------------------------ */

/**
 * Camera-friendly rotating magic circle for a unit XZ plane (use with a
 * rotated PlaneGeometry or any flat disc). Dual rings, rotating tick marks,
 * diamond runes, counter-rotating 3-point star and a soft core. Colours are
 * 0..1 hues; `uIntensity` ~1.0–1.2 keeps it glowing without blowing out.
 * Uniforms: uTime, uOpacity, uIntensity, uSpin, uSeed, uColor, uAccent.
 */
export function createMagicCircleMaterial(
  color: THREE.ColorRepresentation = '#B066FF',
  accentColor: THREE.ColorRepresentation = '#FFE2A8',
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uIntensity: { value: 1.05 },
      uSpin: { value: 1 },
      uSeed: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uAccent: { value: new THREE.Color(accentColor) },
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
      uniform float uOpacity;
      uniform float uIntensity;
      uniform float uSpin;
      uniform float uSeed;
      uniform vec3 uColor;
      uniform vec3 uAccent;
      varying vec2 vUv;
      const float TAU = 6.28318530718;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;
        float a = atan(p.y, p.x);
        float t = uTime;
        float rot = uSeed + t * 0.7 * uSpin;
        float pulse = 0.85 + 0.15 * sin(t * 3.4 + uSeed * 2.0);

        float outer = 1.0 - smoothstep(0.0, 0.032, abs(r - 0.9));
        float inner = 1.0 - smoothstep(0.0, 0.022, abs(r - 0.66));
        // Rotating tick marks between the rings
        float sec = TAU / 12.0;
        float sd = abs(fract((a + rot) / sec) - 0.5) * 2.0;
        float ticks = (1.0 - smoothstep(0.05, 0.14, sd)) * smoothstep(0.7, 0.73, r) * (1.0 - smoothstep(0.85, 0.88, r));
        // Counter-rotating diamond runes
        float sec2 = TAU / 6.0;
        float d2 = abs(fract((a - rot * 1.4) / sec2) - 0.5) * 2.0;
        float dia = (1.0 - smoothstep(0.06, 0.2, d2)) * (1.0 - smoothstep(0.0, 0.03, abs(r - 0.56)));
        // 3-point star rotating the other way
        float star = 1.0 - smoothstep(0.0, 0.032, abs(r - (0.3 + 0.1 * cos((a + rot * 1.8) * 3.0))));
        float core = 1.0 - smoothstep(0.03, 0.1, r);

        float v = (outer * 1.1 + inner * 0.55 + ticks * 0.9 + dia * 0.85 + star * 0.62 + core * 0.5) * pulse;
        v *= 1.0 - smoothstep(0.95, 1.0, r);
        vec3 col = mix(uAccent, uColor, smoothstep(0.22, 0.88, r));
        col = mix(col, uAccent, core * 0.65);
        float alpha = clamp(v, 0.0, 1.0) * uOpacity;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col * uIntensity, alpha);
      }
    `,
  });
}

/* ------------------------------------------------------------------ */
/* 17. Carrion Flock vortex — swirling dark-violet/crimson zone         */
/* ------------------------------------------------------------------ */

/**
 * Swirling bat-swarm vortex for the Carrion Flock ground zone. Counter-wound
 * spiral arms of dark violet with crimson highlights, wispy noise and a dark
 * hollow eye at the centre so it reads clearly differently from Blood Mist
 * (crimson fog) and Boiling Miasma (orange pool).
 * Uniforms: uTime, uOpacity, uSeed, uColor (violet), uAccent (crimson).
 */
export function createFlockVortexMaterial(
  color: THREE.ColorRepresentation = '#8A4DFF',
  accentColor: THREE.ColorRepresentation = '#FF2A55',
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uSeed: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uAccent: { value: new THREE.Color(accentColor) },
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
      uniform float uOpacity;
      uniform float uSeed;
      uniform vec3 uColor;
      uniform vec3 uAccent;
      varying vec2 vUv;
      ${NOISE_GLSL}
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;
        float a = atan(p.y, p.x);
        float t = uTime + uSeed * 3.0;
        // Swirl coordinate: angle winds with radius so noise patterns spiral inward.
        float swirlA = a + r * 2.6 - t * 1.25;
        vec2 q = vec2(cos(swirlA), sin(swirlA)) * (0.6 + r * 2.4);
        float n1 = fxNoise(q + vec2(t * 0.35, -t * 0.22));
        float n2 = fxNoise(q * 2.2 + vec2(-t * 0.55, 7.3));
        float n = n1 * 0.62 + n2 * 0.38;
        // Two counter-wound spiral arms.
        float arms = 0.5 + 0.5 * sin(a * 2.0 + r * 8.5 - t * 3.4 + n * 4.2);
        float arms2 = 0.5 + 0.5 * sin(a * 3.0 - r * 6.0 + t * 2.2 + n * 3.0);
        float spiral = smoothstep(0.35, 0.92, arms * (0.55 + 0.45 * arms2) + n * 0.35);
        float mask = 1.0 - smoothstep(0.62 + n * 0.22, 0.98, r);
        float rim = smoothstep(0.72, 0.9, r + (n - 0.5) * 0.16) * (1.0 - smoothstep(0.9, 1.0, r));
        float hollow = smoothstep(0.12, 0.42, r); // dark eye in the middle
        float body = (0.16 + 0.5 * spiral) * mask * (0.35 + 0.65 * hollow);
        vec3 col = mix(uColor * 0.55, uColor, smoothstep(0.1, 0.8, n));
        col = mix(col, uAccent, clamp(spiral * (0.35 + 0.45 * arms2) + rim * 0.7, 0.0, 1.0));
        col += uColor * rim * 0.5;
        float alpha = clamp(body * 0.82 + rim * 0.5 * (0.5 + 0.5 * n), 0.0, 1.0) * uOpacity;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col * 1.15, alpha);
      }
    `,
  });
}

/* ------------------------------------------------------------------ */
/* 18. Bat silhouette — winged sprite geometry for flocks & meteors?   */
/* ------------------------------------------------------------------ */

/**
 * Flat bat silhouette in the local XZ plane (nose toward +Z, wings spread
 * along X) with per-vertex colours: dark violet body, violet-to-crimson wings.
 * 36 vertices / 12 triangles; cheap enough for an InstancedMesh swarm.
 */
export function createBatSilhouetteGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const colr: number[] = [];
  const bodyA = [0.2, 0.09, 0.34];
  const bodyB = [0.34, 0.14, 0.5];
  const wingIn = [0.56, 0.24, 0.82];
  const wingMid = [0.86, 0.3, 0.72];
  const wingTip = [1.16, 0.3, 0.52];
  const wingTrail = [0.46, 0.18, 0.62];
  const tri = (
    ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number,
    c1: number[], c2: number[], c3: number[],
  ): void => {
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    colr.push(c1[0], c1[1], c1[2], c2[0], c2[1], c2[2], c3[0], c3[1], c3[2]);
  };
  // Body diamond + tail
  tri(0, 0.03, 0.17, 0.065, 0.035, 0.03, -0.065, 0.035, 0.03, bodyB, bodyA, bodyA);
  tri(0, 0.02, -0.18, -0.065, 0.035, 0.03, 0.065, 0.035, 0.03, bodyA, bodyA, bodyA);
  // Ears
  for (const s of [1, -1]) {
    tri(0.028 * s, 0.035, 0.13, 0.075 * s, 0.045, 0.23, 0.075 * s, 0.035, 0.09, bodyB, bodyB, bodyB);
  }
  // Wings (inner membrane, mid finger, outer tip, scalloped trailing edge)
  for (const s of [1, -1]) {
    const S = [0.06 * s, 0.02, 0.06];
    const A = [0.055 * s, 0.02, -0.08];
    const W = [0.24 * s, 0.06, 0.07];
    const T = [0.5 * s, 0.03, 0.0];
    const M = [0.34 * s, 0.035, -0.1];
    const N = [0.2 * s, 0.03, -0.14];
    tri(S[0], S[1], S[2], A[0], A[1], A[2], W[0], W[1], W[2], wingIn, wingIn, wingMid);
    tri(W[0], W[1], W[2], A[0], A[1], A[2], M[0], M[1], M[2], wingMid, wingIn, wingTrail);
    tri(W[0], W[1], W[2], M[0], M[1], M[2], T[0], T[1], T[2], wingMid, wingTrail, wingTip);
    tri(A[0], A[1], A[2], N[0], N[1], N[2], M[0], M[1], M[2], wingIn, wingTrail, wingTrail);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
  geo.computeVertexNormals();
  return geo;
}
