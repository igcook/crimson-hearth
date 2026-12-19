import * as THREE from 'three';

/**
 * Witch Hunter / Grand Inquisitor Holy Aura rotating rune ring shader (projected flat at y = 0.06).
 * Uses NormalBlending + sub-bloom HDR scalar so stacked auras stay crisp & golden instead of blinding white.
 */
export function createHolyAuraMaterial(color = 0xfff2b2): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(color).multiplyScalar(0.92) },
      uSilenced: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uSilenced;
      varying vec2 vUv;

      void main() {
        float r = length(vUv);
        if (r > 1.0) discard;

        float angle = atan(vUv.y, vUv.x) + uTime * 0.55;
        float outerRing = smoothstep(0.935, 0.96, r) * (1.0 - smoothstep(0.97, 0.995, r));
        float midRing = smoothstep(0.755, 0.775, r) * (1.0 - smoothstep(0.78, 0.80, r));
        float innerRing = smoothstep(0.455, 0.47, r) * (1.0 - smoothstep(0.475, 0.49, r));

        // 12 radial sacred ticks
        float ticks = abs(sin(angle * 6.0));
        float tickMask = smoothstep(0.93, 0.985, ticks) * step(0.775, r) * step(r, 0.955);

        // Rotating 8-point star filigree
        float starA = atan(vUv.y, vUv.x) - uTime * 0.3;
        float star = smoothstep(0.96, 0.992, abs(cos(starA * 4.0))) * step(0.18, r) * step(r, 0.72) * 0.22;

        // Subtle warm pulse wave
        float wave = smoothstep(0.06, 0.0, abs(r - fract(uTime * 0.35))) * 0.14;
        float innerFill = (1.0 - smoothstep(0.0, 0.95, r)) * (0.045 + 0.02 * sin(uTime * 3.0));

        float alpha = (outerRing * 0.65 + midRing * 0.42 + innerRing * 0.28 + tickMask * 0.62 + star + wave + innerFill);
        vec3 col = mix(uColor, vec3(0.42, 0.18, 0.30), uSilenced);
        alpha = clamp(alpha, 0.0, 0.48) * mix(1.0, 0.34, uSilenced);

        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Persistent golden rune aura for Coven Beacon / Blood Tithe Monolith (sleek NormalBlending)
 */
export function createTowerAuraMaterial(color = 0xffd66b): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(color).multiplyScalar(1.05) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      varying vec2 vUv;

      void main() {
        float r = length(vUv);
        if (r > 1.0) discard;

        float outer = smoothstep(0.955, 0.98, r) * (1.0 - smoothstep(0.982, 1.0, r));
        float dashedAngle = atan(vUv.y, vUv.x) + uTime * 0.22;
        float dash = step(0.0, sin(dashedAngle * 10.0));
        float mid = smoothstep(0.68, 0.7, r) * (1.0 - smoothstep(0.7, 0.72, r)) * dash * 0.42;
        float pulse = smoothstep(0.07, 0.0, abs(r - fract(uTime * 0.42))) * (1.0 - r * 0.35) * 0.32;
        float glow = (1.0 - smoothstep(0.0, 0.96, r)) * 0.055;

        float alpha = outer * 0.58 + mid + pulse + glow;
        gl_FragColor = vec4(uColor, clamp(alpha, 0.0, 0.52));
      }
    `,
  });
}

/**
 * High-power Vein Prism Fresnel laser beam shader with traveling energy surge packets
 * along vUv.y (0 = emitter -> 1 = target after cylinder rotateX(+PI/2) + lookAt(target)).
 */
export function createPrismLaserMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uHeat: { value: 0 },
      uLength: { value: 5.0 },
      uCoreColor: { value: new THREE.Color(0xfff7f5) },
      uBeamColor: { value: new THREE.Color(0xff1e46) },
      uHotColor: { value: new THREE.Color(0xffb84a) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vViewNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vViewNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPosition.xyz);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uHeat;
      uniform float uLength;
      uniform vec3 uCoreColor;
      uniform vec3 uBeamColor;
      uniform vec3 uHotColor;
      varying vec2 vUv;
      varying vec3 vViewNormal;
      varying vec3 vViewDir;

      void main() {
        // Cylindrical Fresnel profile: razor-hot center, ionized mantle, soft corona edge
        float facing = clamp(abs(dot(normalize(vViewNormal), normalize(vViewDir))), 0.0, 1.0);
        float core = pow(facing, 4.5 - uHeat * 1.4);
        float mantle = pow(facing, 1.8);
        float corona = pow(facing, 0.85) * 0.55;

        // Directional energy surges racing FROM emitter (vUv.y=0) TO target (vUv.y=1)
        float speedFast = 18.0 + uHeat * 16.0;
        float speedPacket = 12.0 + uHeat * 14.0;
        float plasma = 0.84 + 0.16 * sin(vUv.y * uLength * 2.8 - uTime * speedFast + sin(vUv.x * 12.566) * 0.8);
        float packets = pow(0.5 + 0.5 * sin(vUv.y * uLength * 0.7 - uTime * speedPacket), 6.0);
        float microFlicker = 0.92 + 0.08 * sin(uTime * 55.0 + vUv.y * 19.0) * (0.3 + uHeat * 0.7);

        // Smooth fade at emitter/target caps so beam integrates cleanly into glow flares
        float endTaper = smoothstep(0.0, 0.04, vUv.y) * smoothstep(1.0, 0.96, vUv.y);

        vec3 beamCol = mix(uBeamColor, uHotColor, uHeat * 0.45 + packets * 0.35);
        vec3 col = beamCol * (mantle * 1.15 + corona) + uCoreColor * (core * (1.28 + packets * 0.42));
        float intensity = (1.85 + uHeat * 0.72) * plasma * microFlicker;
        float alpha = clamp((corona * 0.7 + mantle * 0.8 + core) * endTaper, 0.0, 1.0);

        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col * intensity * endTaper, alpha);
      }
    `,
  });
}

/**
 * Counter-phased spiraling plasma containment helices wrapped around the Vein Prism beam
 */
export function createPrismHelixMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uHeat: { value: 0 },
      uLength: { value: 5.0 },
      uColor: { value: new THREE.Color(0xff5e78) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vViewNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vViewNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPosition.xyz);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uHeat;
      uniform float uLength;
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vViewNormal;
      varying vec3 vViewDir;

      void main() {
        float facing = clamp(abs(dot(normalize(vViewNormal), normalize(vViewDir))), 0.0, 1.0);
        float phase = vUv.x * 6.28318 * 2.0 + vUv.y * uLength * 2.4 - uTime * (16.0 + uHeat * 14.0);
        float strand = smoothstep(0.84, 0.99, abs(sin(phase)));
        float edgeVis = 0.45 + 0.55 * (1.0 - facing * 0.6);
        float endFade = smoothstep(0.0, 0.06, vUv.y) * smoothstep(1.0, 0.94, vUv.y);
        float alpha = strand * edgeVis * endFade * (0.45 + uHeat * 0.55);
        if (alpha < 0.01) discard;
        vec3 col = mix(uColor, vec3(1.0, 0.92, 0.85), strand * 0.35) * (1.55 + uHeat * 0.75);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Soft atmospheric radial glow billboard with subtle 4-point diffraction star spikes.
 * Zero hard polygon edges — ideal for laser muzzle/impact flares, lanterns & braziers.
 */
export function createRadialGlowMaterial(color = 0xffbe55, intensity = 1.6): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uIntensity: { value: intensity },
      uOpacity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uOpacity;
      varying vec2 vUv;

      void main() {
        float r = length(vUv);
        if (r > 1.0) discard;
        float core = exp(-r * r * 9.5);
        float halo = exp(-r * 3.1) * 0.52;
        float spikeX = pow(max(0.0, 1.0 - abs(vUv.y) * 9.0), 3.0) * pow(max(0.0, 1.0 - abs(vUv.x)), 1.6);
        float spikeY = pow(max(0.0, 1.0 - abs(vUv.x) * 9.0), 3.0) * pow(max(0.0, 1.0 - abs(vUv.y)), 1.6);
        float spikes = (spikeX + spikeY) * 0.42;
        float fadeEdge = 1.0 - smoothstep(0.75, 1.0, r);
        float glow = (core * 1.15 + halo + spikes) * fadeEdge;
        vec3 col = mix(uColor, vec3(1.0, 0.96, 0.92), core * 0.65) * uIntensity * glow;
        gl_FragColor = vec4(col, clamp(glow * uOpacity, 0.0, 1.0));
      }
    `,
  });
}

/**
 * Scrolling dual-octave ground mist shader (Blood Mist, Boiling Miasma, Clotting Tar)
 */
export function createGroundMistMaterial(color = 0xff1e46, edgeColor = 0x5c071b): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.78 },
      uColor: { value: new THREE.Color(color).multiplyScalar(2.1) },
      uEdgeColor: { value: new THREE.Color(edgeColor).multiplyScalar(1.15) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uColor;
      uniform vec3 uEdgeColor;
      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        float r = length(vUv);
        if (r > 1.0) discard;

        // Swirl UVs slightly for vortex feel
        float ang = atan(vUv.y, vUv.x) + (1.0 - r) * 1.4 - uTime * 0.45;
        vec2 swirl = vec2(cos(ang), sin(ang)) * r;

        vec2 p1 = swirl * 2.8 + vec2(uTime * 0.25, -uTime * 0.18);
        vec2 p2 = vUv * 5.6 + vec2(-uTime * 0.35, uTime * 0.25);
        float n = noise(p1) * 0.62 + noise(p2) * 0.38;

        float edgeFade = 1.0 - smoothstep(0.55, 1.0, r);
        float runeRing = smoothstep(0.86, 0.91, r) * (1.0 - smoothstep(0.92, 0.985, r)) * 0.85;
        float coreHot = (1.0 - smoothstep(0.0, 0.45, r)) * 0.38;

        float alpha = clamp((n * 0.85 + 0.18) * edgeFade + runeRing + coreHot * 0.4, 0.0, 1.0) * uOpacity;
        vec3 col = mix(uEdgeColor, uColor, clamp(smoothstep(0.22, 0.78, n) + coreHot + runeRing * 0.4, 0.0, 1.0));
        col += vec3(0.9, 0.55, 0.65) * coreHot * n * 0.55;

        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Studio-grade Hades-style Crimson Swoop slash ribbon shader
 */
export function createCrimsonSlashMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uProgress: { value: 0 },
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
      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(41.1, 289.7))) * 43758.5453);
      }

      void main() {
        float along = vUv.x;
        // Curved crescent bend across UV
        float bend = sin(along * 3.14159) * 0.22;
        float across = abs(vUv.y - 0.5 - bend) * 2.0;

        float head = uProgress * 1.45;
        float tail = max(0.0, head - 0.82);
        float sweepMask = smoothstep(tail, tail + 0.22, along) * (1.0 - smoothstep(head - 0.06, head + 0.02, along));
        float bladeWidth = sin(along * 3.14159) * 0.92;
        float slashLines = sin(vUv.y * 42.0 + along * 14.0) * 0.5 + 0.5;
        float edgeNoise = (hash(floor(vUv * vec2(32.0, 12.0)) + floor(uProgress * 18.0)) - 0.5) * 0.16;
        float widthMask = 1.0 - smoothstep(0.12, max(0.18, bladeWidth + edgeNoise), across);

        float fadeOut = 1.0 - smoothstep(0.62, 1.0, uProgress);
        float core = 1.0 - smoothstep(0.0, 0.28, across);
        float edgeGlow = smoothstep(0.2, 0.65, across) * (0.4 + 0.6 * slashLines);

        vec3 darkCrimson = vec3(1.6, 0.06, 0.24);
        vec3 brightCrimson = vec3(3.2, 0.24, 0.48);
        vec3 whiteHot = vec3(4.2, 3.6, 3.3);
        vec3 col = mix(darkCrimson, brightCrimson, edgeGlow);
        col = mix(col, whiteHot, core * 0.9);
        float alpha = sweepMask * widthMask * fadeOut;

        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Animated Voronoi bubbling surface for Blood Boil Cauldron
 */
export function createCauldronBoilMaterial(colorA = 0xff1e42, colorB = 0xff9b28): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColorA: { value: new THREE.Color(colorA).multiplyScalar(2.2) },
      uColorB: { value: new THREE.Color(colorB).multiplyScalar(2.8) },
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
      varying vec2 vUv;

      vec2 hash2(vec2 p) {
        return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
      }

      void main() {
        vec2 uv = (vUv - 0.5) * 4.5;
        vec2 n = floor(uv);
        vec2 f = fract(uv);
        float md = 1.0;
        for (int j = -1; j <= 1; j++) {
          for (int i = -1; i <= 1; i++) {
            vec2 g = vec2(float(i), float(j));
            vec2 o = hash2(n + g);
            o = 0.5 + 0.45 * sin(uTime * 3.0 + 6.2831 * o);
            vec2 r = g + o - f;
            md = min(md, dot(r, r));
          }
        }
        float bubble = smoothstep(0.06, 0.4, md);
        vec3 col = mix(uColorB, uColorA, bubble);
        float rim = smoothstep(0.4, 0.5, length(vUv - 0.5));
        col *= (1.0 - rim * 0.48);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Fluttering wind banner shader for warcamp flags & village pennants
 */
export function createBannerWindMaterial(color = 0xb31e2b, stripeColor = 0xe6b450): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uStripeColor: { value: new THREE.Color(stripeColor) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 pos = position;
        float flex = clamp(1.0 - uv.y, 0.0, 1.0);
        pos.z += sin(uTime * 5.2 + uv.y * 5.5 + uv.x * 2.2) * 0.16 * flex;
        pos.x += cos(uTime * 3.6 + uv.y * 4.5) * 0.05 * flex;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform vec3 uStripeColor;
      varying vec2 vUv;
      void main() {
        float border = step(0.1, abs(vUv.x - 0.5)) * step(abs(vUv.x - 0.5), 0.22);
        float emblem = step(length((vUv - vec2(0.5, 0.46)) * vec2(1.4, 1.0)), 0.19);
        float swallowtail = step(0.0, vUv.y - (0.24 - abs(vUv.x - 0.5) * 0.48));
        if (swallowtail < 0.5) discard;
        vec3 col = mix(uColor, uStripeColor, max(border * 0.9, emblem));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Seamless domain-warped fBM caustic river shader for abyssal ravines (Map 2 Sunken Bridge).
 * Zero diagonal zigzag stripes: smooth layered organic currents + animated bank foam.
 */
export function createWaterMaterial(
  deepHex = 0x07152e,
  midHex = 0x10365e,
  glowHex = 0x4ca8e8,
  foamHex = 0x9bd2ff
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uDeep: { value: new THREE.Color(deepHex) },
      uMid: { value: new THREE.Color(midHex) },
      uGlow: { value: new THREE.Color(glowHex).multiplyScalar(1.38) },
      uFoam: { value: new THREE.Color(foamHex).multiplyScalar(1.12) },
      uVoid: { value: new THREE.Color(0x090a13) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uDeep;
      uniform vec3 uMid;
      uniform vec3 uGlow;
      uniform vec3 uFoam;
      uniform vec3 uVoid;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      float wHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float wNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(wHash(i), wHash(i + vec2(1.0, 0.0)), u.x),
          mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float wFbm(vec2 p) {
        float val = 0.0;
        float amp = 0.52;
        mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
        for (int i = 0; i < 4; i++) {
          val += amp * wNoise(p);
          p = rot * p * 2.03 + vec2(1.7, 9.2);
          amp *= 0.48;
        }
        return val;
      }

      void main() {
        // World-space flow coordinates so river is perfectly continuous across any length
        vec2 flowCoord = vWorldPos.xz * vec2(0.32, 0.16);
        vec2 warp = vec2(
          wFbm(flowCoord + vec2(0.0, -uTime * 0.22)),
          wFbm(flowCoord * 1.15 + vec2(4.3, -uTime * 0.18))
        );
        float f1 = wFbm(flowCoord * 1.85 + warp * 1.35 + vec2(0.0, -uTime * 0.30));
        float f2 = wFbm(flowCoord * 3.1 - warp * 1.1 + vec2(2.7, -uTime * 0.42));

        // Organic caustic ridges from interference difference
        float ridge = 1.0 - abs(f1 - f2) * 2.8;
        float caustic = smoothstep(0.68, 0.96, ridge);
        float broadGlow = smoothstep(0.36, 0.78, f1 * 0.65 + f2 * 0.35);

        // Channel depth gradient & animated rocky bank foam
        float edgeDist = min(vUv.x, 1.0 - vUv.x);
        float centerDepth = smoothstep(0.02, 0.42, edgeDist);
        float bankWarp = (warp.x - 0.5) * 0.09;
        float foam = (1.0 - smoothstep(0.02, 0.16, edgeDist + bankWarp)) * (0.55 + 0.45 * smoothstep(0.3, 0.75, f2));

        // Moonlit pinpoint glints
        float sparkle = pow(smoothstep(0.76, 0.95, f1 * f2 * 1.85), 3.0) * centerDepth;

        vec3 col = mix(uMid, uDeep, centerDepth * 0.82);
        col = mix(col, uGlow, broadGlow * 0.28 + caustic * 0.42 * (0.35 + 0.65 * centerDepth));
        col += uFoam * (foam * 0.55 + sparkle * 0.95);

        // Very soft far-end fade way beyond diorama bounds so it melts into the night void
        float farFade = smoothstep(0.0, 0.08, vUv.y) * smoothstep(0.0, 0.08, 1.0 - vUv.y);
        col = mix(uVoid, col, farFade);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Low-lying drifting valley mist plane shader (curls over ravines & outer pine borders).
 */
export function createMistMaterial(color = 0x5c78ad, opacity = 0.22): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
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
      uniform float uOpacity;
      varying vec2 vUv;

      float mHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float mNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mHash(i), mHash(i + vec2(1.0, 0.0)), u.x),
          mix(mHash(i + vec2(0.0, 1.0)), mHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        vec2 centered = vUv * 2.0 - 1.0;
        float r = length(centered);
        float radial = 1.0 - smoothstep(0.28, 1.0, r);
        if (radial < 0.01) discard;
        vec2 p1 = vUv * 3.6 + vec2(uTime * 0.06, -uTime * 0.035);
        vec2 p2 = vUv * 6.8 + vec2(-uTime * 0.045, uTime * 0.05);
        float n = mNoise(p1) * 0.6 + mNoise(p2) * 0.4;
        float wisps = smoothstep(0.28, 0.82, n);
        float alpha = radial * wisps * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
}
