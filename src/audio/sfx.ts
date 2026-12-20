/**
 * Crimson Hearth — "Studio Edition" procedural audio engine.
 * 100% synthesized with the Web Audio API (zero audio files / URLs).
 *
 * Graph:
 *   voices → per-call pan / envelope → bus gain (sfx / music / ambience) ─┐
 *   voices → send gain → reverbIn → HP → LP → Convolver(procedural IR) → reverbReturn ─┤
 *                                                                                       ▼
 *                                               master (mute) → DynamicsCompressor(limiter) → destination
 *
 * The AudioContext is created lazily on the first pointer/key gesture (`installUnlock`).
 * Everything is a safe no-op before unlock; music / ambience requests made before unlock are
 * remembered and started as soon as the context is unlocked.
 */
import type { MapTheme, TowerBranch } from '../types';

export type MusicMode = 'title' | 'battle' | 'victory' | 'defeat';

/* ================================================================== */
/* Tuning constants                                                    */
/* ================================================================== */

const MAX_SFX_VOICES = 46;
const NOISE_SECONDS = 2;

// Music: 96 BPM, 4/4 → 16th step = 0.15625 s, bar = 2.5 s.
const BPM = 96;
const STEP_DUR = 60 / BPM / 4;
const LOOKAHEAD = 0.12;
const SCHED_INTERVAL_MS = 25;

// Adaptive layer indices.
const L_DRONE = 0;
const L_BASS = 1;
const L_ARP = 2;
const L_PAD = 3;
const L_PERC = 4;
const L_WAR = 5;
const L_HIGH = 6;
const L_BRASS = 7;
const L_BOSS = 8;
const L_SERAPH = 9;
const LAYER_COUNT = 10;

// Per-layer master trims (inside musicBus) and reverb send amounts (post layer gain).
const LAYER_BASE: readonly number[] = [0.55, 0.62, 0.55, 0.62, 0.6, 0.66, 0.42, 0.6, 0.62, 0.62];
const LAYER_SEND: readonly number[] = [0.22, 0.03, 0.42, 0.5, 0.1, 0.12, 0.42, 0.3, 0.25, 0.42];

// Intensity gate bits (with hysteresis in setMusicIntensity).
const M_BASS = 1;
const M_ARP = 2;
const M_PAD = 4;
const M_PERC = 8;
const M_WAR = 16;
const M_HIGH = 32;
const M_BRASS = 64;
const M_BOSS = 128;
const M_SERAPH = 256;

interface ChordDef {
  /** Bass root MIDI note. */
  root: number;
  /** Five ascending chord tones (low → high). */
  tones: number[];
}

// D minor (Dm – Bb – Gm – A), two bars per chord → 8-bar loop (20 s at 96 BPM).
const CHORDS: readonly ChordDef[] = [
  { root: 38, tones: [50, 57, 62, 65, 69] }, // Dm : D2 | D3 A3 D4 F4 A4
  { root: 34, tones: [46, 53, 58, 62, 65] }, // Bb : Bb1 | Bb2 F3 Bb3 D4 F4
  { root: 31, tones: [43, 50, 55, 58, 62] }, // Gm : G1 | G2 D3 G3 Bb3 D4
  { root: 33, tones: [45, 52, 57, 61, 64] }, // A  : A1 | A2 E3 A3 C#4 E4
];

// Title-mode dreamy pads (two bars each): Dm(add9) – Bbmaj7 – Gm7 – A7sus4.
const TITLE_CHORDS: readonly number[][] = [
  [50, 57, 62, 65, 69],
  [46, 53, 58, 62, 69],
  [43, 50, 58, 62, 65],
  [45, 52, 57, 62, 64],
];

const VEL16: readonly number[] = [1, 0.55, 0.7, 0.55, 0.85, 0.55, 0.7, 0.6, 1, 0.55, 0.7, 0.55, 0.85, 0.6, 0.7, 0.65];

/* ================================================================== */
/* Small helpers                                                       */
/* ================================================================== */

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** MIDI note → frequency (A4 = 440 Hz = MIDI 69). */
function mtof(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function rand(a: number, b: number): number {
  return a + Math.random() * (b - a);
}

/* ================================================================== */
/* Synth option types + ambience bookkeeping                           */
/* ================================================================== */

interface FiltOpts {
  type: BiquadFilterType;
  freq: number;
  end?: number;
  q?: number;
}

interface BaseOpts {
  when: number;
  dur: number;
  peak: number;
  attack?: number;
  hold?: number;
  bus?: AudioNode;
  pan?: number;
  send?: number;
}

interface ToneOpts extends BaseOpts {
  type?: OscillatorType;
  f0: number;
  f1?: number;
  glide?: number;
  detune?: number;
  filter?: FiltOpts;
  filter2?: FiltOpts;
}

interface NoiseOpts extends BaseOpts {
  filter?: FiltOpts;
  filter2?: FiltOpts;
}

interface BeamLoop {
  gain: GainNode;
  sources: AudioScheduledSourceNode[];
  nodes: AudioNode[];
}

interface AmbGroup {
  ctx: AudioContext;
  theme: MapTheme;
  bus: GainNode;
  sources: AudioScheduledSourceNode[];
  /** 0 = active; otherwise ctx time at which the group should be disposed. */
  killAt: number;
}

interface AmbBed {
  filter: BiquadFilterNode;
  gain: GainNode;
  panner: StereoPannerNode;
}

type MapOscEntry = [number, OscillatorType, number, number];

/* ================================================================== */
/* SFX engine                                                          */
/* ================================================================== */

export class SFX {
  /* ---- context + graph ---- */
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private ambBus: GainNode | null = null;
  private reverbIn: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  /* ---- lifecycle ---- */
  private unlocked = false;
  private unlockInstalled = false;
  private closed = false;
  private muted = false;
  private sfxVolume = 0.7;
  private musicVolume = 0.55;

  /* ---- rate limiting / voice caps (SFX only) ---- */
  private lastPlayed = new Map<string, number>();
  private voiceEnds: number[] = [];

  /* ---- beam (ref-counted loop) ---- */
  private beamCount = 0;
  private beamBranch: TowerBranch | null = null;
  private beamLoop: BeamLoop | null = null;

  /* ---- adaptive music ---- */
  private layers: GainNode[] = [];
  private layerMask = 0;
  private musicMode: MusicMode | null = null;
  private musicTimer: number | null = null;
  private stepIndex = 0;
  private nextNoteTime = 0;

  /* ---- ambience ---- */
  private ambTheme: MapTheme | null = null;
  private ambGroups: AmbGroup[] = [];
  private ambTimer: number | null = null;
  private ambNextEvent = 0;
  private ambStopping = false;

  /* ================================================================ */
  /* Lifecycle, unlock, graph                                         */
  /* ================================================================ */

  /**
   * Installs one-shot style unlock listeners (pointer / key / touch).
   * The first gesture creates + resumes the AudioContext and flushes any pending
   * music, ambience or beam state that was requested before unlock.
   */
  installUnlock(): void {
    if (this.unlockInstalled) return;
    this.unlockInstalled = true;
    const unlock = (): void => {
      if (this.closed) return;
      this.unlocked = true;
      const ctx = this.ensure();
      if (!ctx) return;
      if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
      this.onUnlocked();
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    window.addEventListener('touchstart', unlock, { passive: true });
  }

  private onUnlocked(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (this.beamCount > 0 && !this.beamLoop) this.startBeamLoop(ctx);
    if (this.musicMode && this.musicTimer === null) {
      this.applyLayerGains();
      this.startMusicScheduler(ctx);
    }
    if (this.ambTheme && !this.ambStopping && !this.hasActiveAmb(this.ambTheme, ctx)) {
      this.activateAmbience(this.ambTheme, ctx);
    }
  }

  private ensure(): AudioContext | null {
    if (this.closed) return null;
    if (this.ctx) return this.ctx;
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      const ctx = new Ctor();

      // Shared white-noise bed for noise percussions / wind / sizzle.
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * NOISE_SECONDS), ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

      // master (mute) → limiter-ish compressor → speakers.
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 8;
      comp.ratio.value = 14;
      comp.attack.value = 0.003;
      comp.release.value = 0.22;
      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 1;
      master.connect(comp);
      comp.connect(ctx.destination);

      // Independent buses.
      const sfxBus = ctx.createGain();
      sfxBus.gain.value = this.sfxVolume;
      sfxBus.connect(master);
      const musicBus = ctx.createGain();
      musicBus.gain.value = this.musicVolume;
      musicBus.connect(master);
      const ambBus = ctx.createGain();
      ambBus.gain.value = this.ambLevel();
      ambBus.connect(master);

      // Shared procedural reverb: code-generated decaying-noise impulse response.
      const conv = ctx.createConvolver();
      conv.buffer = this.buildImpulse(ctx, 2.6, 2.3);
      const revIn = ctx.createGain();
      revIn.gain.value = 1;
      const revHp = ctx.createBiquadFilter();
      revHp.type = 'highpass';
      revHp.frequency.value = 170;
      const revLp = ctx.createBiquadFilter();
      revLp.type = 'lowpass';
      revLp.frequency.value = 5200;
      const revOut = ctx.createGain();
      revOut.gain.value = 0.85;
      revIn.connect(revHp);
      revHp.connect(revLp);
      revLp.connect(conv);
      conv.connect(revOut);
      revOut.connect(master);

      this.ctx = ctx;
      this.master = master;
      this.sfxBus = sfxBus;
      this.musicBus = musicBus;
      this.ambBus = ambBus;
      this.reverbIn = revIn;
      this.noiseBuffer = buf;

      // Adaptive music layers (always-running gain nodes, silent until ramped in).
      const layers: GainNode[] = [];
      for (let i = 0; i < LAYER_COUNT; i++) {
        const g = ctx.createGain();
        g.gain.value = 0;
        g.connect(musicBus);
        const send = ctx.createGain();
        send.gain.value = LAYER_SEND[i];
        g.connect(send);
        send.connect(revIn);
        layers.push(g);
      }
      this.layers = layers;
      this.buildDrone(ctx);
      return ctx;
    } catch {
      return null;
    }
  }

  /** Stereo decaying-noise impulse response generated in code (no assets). */
  private buildImpulse(ctx: AudioContext, seconds: number, decay: number): AudioBuffer {
    const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    const fade = Math.min(len, Math.floor(ctx.sampleRate * 0.008));
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      const damp = 0.16 + ch * 0.06;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(1 - t, decay);
        const white = Math.random() * 2 - 1;
        // Time-varying one-pole lowpass: high frequencies die faster as the tail decays.
        lp += (white - lp) * (1 - damp * t);
        d[i] = lp * env;
      }
      for (let i = 0; i < fade; i++) d[i] *= i / fade;
    }
    return buf;
  }

  /** Returns the live context only after the first user gesture unlocked audio. */
  private live(): AudioContext | null {
    if (!this.unlocked || this.closed) return null;
    const ctx = this.ensure();
    if (!ctx) return null;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    return ctx;
  }

  /** Fade out + tear down everything, clear timers, close the context. */
  dispose(): void {
    this.closed = true;
    this.stopMusic();
    this.stopAmbience();
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    this.stopAmbTimer();
    this.stopBeamLoop(true);
    for (const g of this.ambGroups) this.disposeAmbGroup(g);
    this.ambGroups = [];
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx) {
      try {
        void ctx.close().catch(() => undefined);
      } catch {
        /* already closed */
      }
    }
  }

  /* ================================================================ */
  /* Volume + mute                                                    */
  /* ================================================================ */

  isMuted(): boolean {
    return this.muted;
  }

  /** Mutes the whole master bus (SFX + music + ambience). Scheduling keeps running. */
  toggleMute(): boolean {
    this.muted = !this.muted;
    const ctx = this.ctx;
    if (ctx && this.master) {
      const now = ctx.currentTime;
      const g = this.master.gain;
      g.cancelScheduledValues(now);
      g.setTargetAtTime(this.muted ? 0 : 1, now, 0.025);
    }
    return this.muted;
  }

  /** Legacy compatibility: maps to the SFX volume bus. */
  setVolume(v: number): void {
    this.setSfxVolume(v);
  }

  setSfxVolume(v: number): void {
    this.sfxVolume = clamp01(Number.isFinite(v) ? v : 0);
    const ctx = this.ctx;
    if (ctx && this.sfxBus && this.ambBus) {
      const now = ctx.currentTime;
      this.sfxBus.gain.setTargetAtTime(this.sfxVolume, now, 0.03);
      this.ambBus.gain.setTargetAtTime(this.ambLevel(), now, 0.05);
    }
  }

  setMusicVolume(v: number): void {
    this.musicVolume = clamp01(Number.isFinite(v) ? v : 0);
    const ctx = this.ctx;
    if (ctx && this.musicBus) this.musicBus.gain.setTargetAtTime(this.musicVolume, ctx.currentTime, 0.04);
  }

  getSfxVolume(): number {
    return this.sfxVolume;
  }

  getMusicVolume(): number {
    return this.musicVolume;
  }

  /** Ambience has no dedicated slider: it sits at 0.5 at the default SFX volume (0.7) and tracks lower SFX volumes. */
  private ambLevel(): number {
    return 0.5 * Math.min(1, this.sfxVolume / 0.7);
  }

  /* ================================================================ */
  /* Rate limiting + global voice cap                                 */
  /* ================================================================ */

  /**
   * Per-key throttling plus a global concurrent-voice budget so that dozens of
   * simultaneous events (e.g. 60 enemies dying at once) can never clip or pile up.
   */
  private gate(key: string, minIntervalMs: number, durMs: number): boolean {
    const now = performance.now();
    const last = this.lastPlayed.get(key);
    if (last !== undefined && now - last < minIntervalMs) return false;
    let drop = 0;
    while (drop < this.voiceEnds.length && this.voiceEnds[drop] <= now) drop++;
    if (drop > 0) this.voiceEnds.splice(0, drop);
    if (this.voiceEnds.length >= MAX_SFX_VOICES) return false;
    this.lastPlayed.set(key, now);
    this.voiceEnds.push(now + durMs);
    this.voiceEnds.sort((a, b) => a - b);
    return true;
  }

  /* ================================================================ */
  /* Synth primitives                                                  */
  /* ================================================================ */

  private route(ctx: AudioContext, node: AudioNode, bus: AudioNode, pan: number, send: number): void {
    let tail: AudioNode = node;
    if (pan !== 0) {
      const p = ctx.createStereoPanner();
      p.pan.value = clamp(pan, -1, 1);
      tail.connect(p);
      tail = p;
    }
    tail.connect(bus);
    if (send > 0.001 && this.reverbIn) {
      const s = ctx.createGain();
      s.gain.value = send;
      tail.connect(s);
      s.connect(this.reverbIn);
    }
  }

  private chainFilter(ctx: AudioContext, input: AudioNode, f: FiltOpts, when: number, dur: number): AudioNode {
    const bq = ctx.createBiquadFilter();
    bq.type = f.type;
    const start = Math.max(10, f.freq);
    bq.frequency.setValueAtTime(start, when);
    if (f.end !== undefined && f.end !== f.freq) {
      bq.frequency.exponentialRampToValueAtTime(Math.max(10, f.end), when + Math.max(0.005, dur));
    }
    bq.Q.value = f.q ?? 0.9;
    input.connect(bq);
    return bq;
  }

  /** Schedules a click-free attack / optional hold / exponential decay envelope. Returns the end time. */
  private applyEnv(g: GainNode, when: number, peak: number, attack: number, hold: number, dur: number): number {
    const p = Math.max(0.0002, peak);
    const end = Math.max(dur, attack + hold + 0.02);
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(p, when + attack);
    if (hold > 0) g.gain.setValueAtTime(p, when + attack + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, when + end);
    return end;
  }

  /** Looping noise slice scheduled to stop after `dur` seconds. */
  private noiseSource(ctx: AudioContext, when: number, dur: number): AudioBufferSourceNode {
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer!;
    src.loop = true;
    src.start(when, Math.random() * (NOISE_SECONDS - 0.2));
    src.stop(when + dur + 0.08);
    return src;
  }

  /**
   * One oscillator voice: pitch envelope (optional glide), optional 1–2 filters, ADSR-ish envelope,
   * stereo pan and reverb send. Routes into `bus` (SFX bus by default) unless overridden.
   */
  private tone(ctx: AudioContext, o: ToneOpts): void {
    const when = Math.max(0, o.when);
    const attack = Math.max(0.001, o.attack ?? 0.004);
    const hold = Math.max(0, o.hold ?? 0);
    const end = Math.max(o.dur, attack + hold + 0.02);
    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(Math.max(1, o.f0), when);
    const f1 = o.f1 ?? o.f0;
    if (f1 !== o.f0) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), when + Math.max(0.005, o.glide ?? end));
    }
    if (o.detune) osc.detune.setValueAtTime(o.detune, when);
    let tail: AudioNode = osc;
    if (o.filter) tail = this.chainFilter(ctx, tail, o.filter, when, end);
    if (o.filter2) tail = this.chainFilter(ctx, tail, o.filter2, when, end);
    const g = ctx.createGain();
    this.applyEnv(g, when, o.peak, attack, hold, end);
    tail.connect(g);
    this.route(ctx, g, o.bus ?? this.sfxBus!, o.pan ?? 0, o.send ?? 0);
    osc.start(when);
    osc.stop(when + end + 0.05);
  }

  /** One filtered-noise voice with envelope, pan and reverb send. */
  private noise(ctx: AudioContext, o: NoiseOpts): void {
    const when = Math.max(0, o.when);
    const attack = Math.max(0.001, o.attack ?? 0.004);
    const hold = Math.max(0, o.hold ?? 0);
    const end = Math.max(o.dur, attack + hold + 0.02);
    const src = this.noiseSource(ctx, when, end);
    let tail: AudioNode = src;
    if (o.filter) tail = this.chainFilter(ctx, tail, o.filter, when, end);
    if (o.filter2) tail = this.chainFilter(ctx, tail, o.filter2, when, end);
    const g = ctx.createGain();
    this.applyEnv(g, when, o.peak, attack, hold, end);
    tail.connect(g);
    this.route(ctx, g, o.bus ?? this.sfxBus!, o.pan ?? 0, o.send ?? 0);
  }

  /* ================================================================ */
  /* Beam hum loop (ref-counted)                                      */
  /* ================================================================ */

  /** Ref-counted looping beam hum. Starts the hum when the count goes 0→1; branch tunes pitch/brightness. */
  playBeamStart(branch: TowerBranch | null): void {
    this.beamCount++;
    this.beamBranch = branch;
    if (this.beamCount !== 1) return;
    const ctx = this.live();
    if (!ctx) return;
    if (!this.beamLoop) this.startBeamLoop(ctx);
    const t = ctx.currentTime;
    // Ignition chirp.
    this.tone(ctx, {
      type: 'sawtooth', f0: 180, f1: 1400, when: t, dur: 0.11, peak: 0.1, attack: 0.004,
      filter: { type: 'bandpass', freq: 700, end: 2400, q: 1.2 }, send: 0.25, pan: -0.1,
    });
    this.tone(ctx, { type: 'sine', f0: 1200, f1: 2400, glide: 0.08, when: t + 0.02, dur: 0.13, peak: 0.05, attack: 0.004, send: 0.35, pan: 0.12 });
  }

  /** Decrements the beam ref count; fades and stops the hum when it reaches 0. */
  playBeamStop(): void {
    if (this.beamCount <= 0) return;
    this.beamCount--;
    if (this.beamCount === 0) this.stopBeamLoop(false);
  }

  /**
   * Hard-resets the beam-loop state: zeroes the ref count and fades/stops the looping hum.
   * Intended for map restart / game over so a beam loop can never leak across matches.
   */
  stopAllLoops(): void {
    this.beamCount = 0;
    this.stopBeamLoop(false);
  }

  private startBeamLoop(ctx: AudioContext): void {
    if (this.beamLoop) return;
    const branch = this.beamBranch;
    const t = ctx.currentTime;
    const base = branch === 'A' ? 82.41 : branch === 'B' ? 164.81 : 110;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.linearRampToValueAtTime(0.2, t + 0.09);
    const pan = ctx.createStereoPanner();
    pan.pan.value = 0;
    out.connect(pan);
    pan.connect(this.sfxBus!);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = branch === 'A' ? 520 : branch === 'B' ? 1500 : 900;
    lp.Q.value = 2.4;
    lp.connect(out);
    const sources: AudioScheduledSourceNode[] = [];
    const nodes: AudioNode[] = [out, pan, lp];

    const mkOsc = (type: OscillatorType, freq: number, detune: number, gain: number, dest: AudioNode): OscillatorNode => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      o.detune.value = detune;
      const g = ctx.createGain();
      g.gain.value = gain;
      o.connect(g);
      g.connect(dest);
      o.start(t);
      sources.push(o);
      nodes.push(g);
      return o;
    };
    const mkLfo = (rate: number, depth: number, target: AudioParam): void => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = rate;
      const og = ctx.createGain();
      og.gain.value = depth;
      o.connect(og);
      og.connect(target);
      o.start(t);
      sources.push(o);
      nodes.push(og);
    };

    mkOsc('sawtooth', base, -9, 0.2, lp);
    mkOsc('sawtooth', base, 9, 0.2, lp);
    mkOsc('triangle', base * 2, 4, 0.2, lp);
    if (branch === 'A') {
      // Eclipse Ray: wide piercing low ray with strong sub, clean fifth and arcane vibrating rune partials.
      mkOsc('sawtooth', base * 0.5, -4, 0.24, lp);
      mkOsc('sine', base * 1.5, 0, 0.16, out);
      mkOsc('sine', base * 2, 5, 0.09, out);
      const runeA = mkOsc('sine', base * 3, 6, 0.055, out);
      const runeB = mkOsc('triangle', base * 4.5, -5, 0.03, out);
      mkLfo(4.3, 7, runeA.detune);
      mkLfo(3.1, 6, runeB.detune);
    } else if (branch === 'B') {
      // Prism of Ruin: crystalline high shimmer triad (root, fifth, ninth, octave) + sparkling prismatic runes.
      mkOsc('sine', base * 1.5, 0, 0.13, out);
      mkOsc('sine', base * 2.25, 3, 0.08, out);
      mkOsc('triangle', base * 3, -5, 0.07, out);
      mkOsc('sine', base * 0.5, 0, 0.2, out);
      const runeA = mkOsc('sine', base * 4.5, 8, 0.04, out);
      const runeB = mkOsc('sine', base * 5.25, -6, 0.03, out);
      mkLfo(5.7, 9, runeA.detune);
      mkLfo(6.3, 8, runeB.detune);
    } else {
      mkOsc('sine', base * 0.5, 0, 0.22, out);
      mkOsc('sine', base * 1.5, 0, 0.1, out);
      const rune = mkOsc('sine', base * 3, 4, 0.045, out);
      mkLfo(4.7, 7, rune.detune);
    }

    // Sizzling energy noise bed.
    const ns = ctx.createBufferSource();
    ns.buffer = this.noiseBuffer!;
    ns.loop = true;
    ns.start(t, Math.random() * (NOISE_SECONDS - 0.2));
    sources.push(ns);
    const nbp = ctx.createBiquadFilter();
    nbp.type = 'bandpass';
    nbp.frequency.value = branch === 'A' ? 1500 : branch === 'B' ? 3600 : 2400;
    nbp.Q.value = 0.9;
    const ng = ctx.createGain();
    ng.gain.value = 0.13;
    ns.connect(nbp);
    nbp.connect(ng);
    ng.connect(out);
    nodes.push(nbp, ng);

    // Arcane shimmer: high resonant noise glinting with its own slow AM (matches the magical rune beam visuals).
    const sh = ctx.createBufferSource();
    sh.buffer = this.noiseBuffer!;
    sh.loop = true;
    sh.start(t, Math.random() * (NOISE_SECONDS - 0.2));
    sources.push(sh);
    const shbp = ctx.createBiquadFilter();
    shbp.type = 'bandpass';
    shbp.frequency.value = branch === 'A' ? 5200 : branch === 'B' ? 7200 : 6100;
    shbp.Q.value = 2.4;
    const shg = ctx.createGain();
    shg.gain.value = branch === 'B' ? 0.04 : 0.03;
    sh.connect(shbp);
    shbp.connect(shg);
    shg.connect(out);
    nodes.push(shbp, shg);
    mkLfo(branch === 'B' ? 27 : 21, shg.gain.value * 0.7, shg.gain);

    // Flicker AM + slow stereo drift.
    const am = ctx.createOscillator();
    am.frequency.value = branch === 'B' ? 17 : 11;
    const amg = ctx.createGain();
    amg.gain.value = branch === 'A' ? 0.035 : 0.055;
    am.connect(amg);
    amg.connect(out.gain);
    am.start(t);
    sources.push(am);
    nodes.push(amg);

    const drift = ctx.createOscillator();
    drift.frequency.value = 0.37;
    const driftG = ctx.createGain();
    driftG.gain.value = 0.3;
    drift.connect(driftG);
    driftG.connect(pan.pan);
    drift.start(t);
    sources.push(drift);
    nodes.push(driftG);

    this.beamLoop = { gain: out, sources, nodes };
  }

  private stopBeamLoop(immediate: boolean): void {
    const loop = this.beamLoop;
    if (!loop) return;
    this.beamLoop = null;
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const fade = immediate ? 0.02 : 0.13;
    try {
      const p = loop.gain.gain;
      p.cancelScheduledValues(now);
      p.setValueAtTime(Math.max(0.0001, p.value), now);
      p.linearRampToValueAtTime(0.0001, now + fade);
    } catch {
      /* param may already be detached */
    }
    const stopAt = now + fade + 0.04;
    for (const s of loop.sources) {
      try {
        s.stop(stopAt);
      } catch {
        /* already stopped */
      }
    }
    window.setTimeout(() => {
      for (const n of loop.nodes) {
        try {
          n.disconnect();
        } catch {
          /* already disconnected */
        }
      }
    }, (fade + 0.2) * 1000);
  }

  /* ================================================================ */
  /* Original SFX voices                                              */
  /* ================================================================ */

  /** Stone-and-hammer build thud. */
  playBuild(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('build', 45, 300)) return;
    const t = ctx.currentTime;
    this.tone(ctx, { type: 'sine', f0: 132, f1: 46, when: t, dur: 0.24, peak: 0.5, attack: 0.004 });
    this.tone(ctx, {
      type: 'triangle', f0: 260, f1: 130, when: t, dur: 0.09, peak: 0.14, attack: 0.003,
      filter: { type: 'lowpass', freq: 520, end: 200, q: 0.8 }, pan: -0.12,
    });
    this.noise(ctx, { when: t, dur: 0.13, peak: 0.2, attack: 0.003, filter: { type: 'bandpass', freq: 340, end: 130, q: 0.9 }, pan: 0.08, send: 0.12 });
    this.noise(ctx, { when: t + 0.02, dur: 0.035, peak: 0.07, attack: 0.001, filter: { type: 'highpass', freq: 2200 }, pan: -0.1 });
    // mortar chime
    this.tone(ctx, { type: 'triangle', f0: 740, f1: 720, when: t + 0.03, dur: 0.17, peak: 0.035, attack: 0.002, send: 0.25, pan: 0.15 });
  }

  /** Crimson glass chime cascade + low upgrade thump. */
  playUpgrade(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('upgrade', 70, 900)) return;
    const t = ctx.currentTime;
    this.tone(ctx, { type: 'triangle', f0: 122, f1: 54, when: t, dur: 0.22, peak: 0.42, attack: 0.005, filter: { type: 'lowpass', freq: 420, end: 150, q: 0.8 } });
    this.noise(ctx, { when: t, dur: 0.1, peak: 0.1, attack: 0.002, filter: { type: 'bandpass', freq: 900, end: 500, q: 1 }, send: 0.15 });
    const chimes: [number, number, number, number][] = [
      [587.33, 0.03, 0.42, -0.22],
      [880, 0.065, 0.4, 0.22],
      [1174.66, 0.1, 0.38, 0],
      [1760, 0.135, 0.3, 0.12],
    ];
    for (const [f, d, dur, pan] of chimes) {
      this.tone(ctx, { type: 'sine', f0: f, when: t + d, dur, peak: 0.13, attack: 0.004, pan, send: 0.42 });
      this.tone(ctx, { type: 'triangle', f0: f * 2, when: t + d, dur: dur * 0.6, peak: 0.035, attack: 0.003, pan: -pan, send: 0.3 });
    }
    this.noise(ctx, { when: t + 0.08, dur: 0.36, peak: 0.05, attack: 0.09, filter: { type: 'bandpass', freq: 3500, end: 6200, q: 1.4 }, send: 0.4 });
  }

  /** Coin clink refund. */
  playSell(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('sell', 50, 420)) return;
    const t = ctx.currentTime;
    this.tone(ctx, { type: 'sine', f0: 150, f1: 70, when: t, dur: 0.12, peak: 0.2, attack: 0.003 });
    this.tone(ctx, { type: 'triangle', f0: 880, f1: 760, when: t, dur: 0.09, peak: 0.12, attack: 0.002, pan: 0.15, send: 0.2 });
    this.tone(ctx, { type: 'sine', f0: 1440, when: t, dur: 0.13, peak: 0.05, attack: 0.002, pan: 0.1, send: 0.3 });
    this.tone(ctx, { type: 'triangle', f0: 1174.66, f1: 990, when: t + 0.07, dur: 0.1, peak: 0.09, attack: 0.002, pan: -0.2, send: 0.2 });
    this.tone(ctx, { type: 'sine', f0: 1760, when: t + 0.07, dur: 0.12, peak: 0.04, attack: 0.002, pan: -0.15, send: 0.3 });
    this.noise(ctx, { when: t, dur: 0.03, peak: 0.06, attack: 0.001, filter: { type: 'highpass', freq: 3200 }, pan: 0.1, send: 0.2 });
  }

  /** Crisp UI click. */
  playUiClick(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('ui', 25, 100)) return;
    const t = ctx.currentTime;
    this.tone(ctx, { type: 'triangle', f0: 760, f1: 640, when: t, dur: 0.035, peak: 0.09, attack: 0.002 });
    this.tone(ctx, { type: 'sine', f0: 1520, when: t, dur: 0.026, peak: 0.035, attack: 0.001 });
    this.noise(ctx, { when: t, dur: 0.014, peak: 0.04, attack: 0.001, filter: { type: 'highpass', freq: 3500 }, send: 0.06 });
  }

  /** Very soft hover tick for HUD elements. */
  playHover(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('hover', 45, 80)) return;
    const t = ctx.currentTime;
    this.tone(ctx, { type: 'sine', f0: 1320, f1: 1180, when: t, dur: 0.028, peak: 0.038, attack: 0.003, pan: 0.12, send: 0.1 });
    this.tone(ctx, { type: 'triangle', f0: 2640, when: t, dur: 0.02, peak: 0.012, attack: 0.002, pan: -0.1 });
    this.noise(ctx, { when: t, dur: 0.018, peak: 0.016, attack: 0.002, filter: { type: 'bandpass', freq: 4200, q: 1.5 }, send: 0.1 });
  }

  /** Dull two-pulse denial buzzer. */
  playError(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('error', 140, 320)) return;
    const t = ctx.currentTime;
    this.tone(ctx, { type: 'square', f0: 165, f1: 118, when: t, dur: 0.095, peak: 0.075, attack: 0.004, filter: { type: 'lowpass', freq: 680, q: 1.1 }, send: 0.08 });
    this.tone(ctx, { type: 'square', f0: 132, f1: 92, when: t + 0.09, dur: 0.12, peak: 0.07, attack: 0.004, filter: { type: 'lowpass', freq: 560, q: 1.1 }, send: 0.08 });
    this.tone(ctx, { type: 'sine', f0: 82, f1: 60, when: t, dur: 0.22, peak: 0.13, attack: 0.006 });
    this.noise(ctx, { when: t, dur: 0.2, peak: 0.03, attack: 0.01, filter: { type: 'bandpass', freq: 320, q: 1.4 }, send: 0.1 });
  }

  /** Bright coin cascade + warm chime for successful purchases. */
  playPurchase(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('purchase', 60, 650)) return;
    const t = ctx.currentTime;
    this.tone(ctx, { type: 'sine', f0: 172, f1: 70, when: t, dur: 0.12, peak: 0.24, attack: 0.003 });
    const notes: [number, number, number][] = [
      [1046.5, 0, -0.2],
      [1318.51, 0.055, 0.2],
      [1567.98, 0.11, 0],
    ];
    for (const [f, d, pan] of notes) {
      this.tone(ctx, { type: 'sine', f0: f, when: t + d, dur: 0.22, peak: 0.085, attack: 0.003, pan, send: 0.35 });
      this.tone(ctx, { type: 'triangle', f0: f * 2, when: t + d, dur: 0.1, peak: 0.025, attack: 0.002, pan: -pan, send: 0.3 });
    }
    this.noise(ctx, { when: t + 0.05, dur: 0.24, peak: 0.035, attack: 0.04, filter: { type: 'bandpass', freq: 5000, end: 7200, q: 1.4 }, send: 0.3 });
  }

  /** Sanguine Spire bolt: glassy snap + short pitched ping. Legacy signature. */
  playSpireFire(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('spire', 55, 200)) return;
    const t = ctx.currentTime;
    const pan = rand(-0.22, 0.22);
    this.tone(ctx, { type: 'sawtooth', f0: 1250, f1: 340, when: t, dur: 0.075, peak: 0.1, attack: 0.002, filter: { type: 'highpass', freq: 680, q: 1.2 }, pan, send: 0.12 });
    this.tone(ctx, { type: 'sine', f0: 700, f1: 380, when: t, dur: 0.07, peak: 0.075, attack: 0.002, pan: -pan, send: 0.14 });
    this.tone(ctx, { type: 'triangle', f0: 1900, f1: 1100, when: t + 0.006, dur: 0.045, peak: 0.032, attack: 0.002, pan, send: 0.22 });
    this.noise(ctx, { when: t, dur: 0.048, peak: 0.075, attack: 0.001, filter: { type: 'highpass', freq: 2500, end: 1300, q: 0.8 }, pan, send: 0.08 });
  }

  /** Crimson Impale lance: sub drop + rail crack. Legacy signature. */
  playImpaleFire(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('impale', 105, 460)) return;
    const t = ctx.currentTime;
    this.tone(ctx, { type: 'sine', f0: 330, f1: 46, when: t, dur: 0.26, peak: 0.4, attack: 0.002, send: 0.08 });
    this.tone(ctx, { type: 'sawtooth', f0: 760, f1: 115, when: t, dur: 0.14, peak: 0.14, attack: 0.002, filter: { type: 'lowpass', freq: 1600, end: 260, q: 2 }, send: 0.12, pan: -0.08 });
    this.tone(ctx, { type: 'triangle', f0: 2100, f1: 1050, when: t + 0.012, dur: 0.09, peak: 0.055, attack: 0.002, send: 0.35, pan: 0.16 });
    this.noise(ctx, { when: t, dur: 0.15, peak: 0.18, attack: 0.001, filter: { type: 'highpass', freq: 2400, end: 700, q: 0.8 }, send: 0.15 });
    this.noise(ctx, { when: t + 0.02, dur: 0.18, peak: 0.1, attack: 0.004, filter: { type: 'bandpass', freq: 520, end: 180, q: 0.9 }, send: 0.2, pan: 0.06 });
  }

  /** Bat Roost: four fluttering leathery screeches. Legacy signature. */
  playBatsVolley(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('bats', 90, 380)) return;
    const t = ctx.currentTime;
    for (let i = 0; i < 4; i++) {
      const d = i * 0.034 + Math.random() * 0.012;
      const p = -0.3 + i * 0.2;
      this.noise(ctx, { when: t + d, dur: 0.11, peak: 0.11, attack: 0.008, filter: { type: 'bandpass', freq: 1500, end: 2500, q: 2.4 }, pan: p, send: 0.15 });
      this.tone(ctx, {
        type: 'sawtooth', f0: 1350 + Math.random() * 250, f1: 820, when: t + d + 0.008, dur: 0.06, peak: 0.05, attack: 0.003,
        filter: { type: 'bandpass', freq: 1800, q: 2.2 }, pan: -p,
      });
    }
    this.tone(ctx, { type: 'triangle', f0: 240, f1: 180, when: t, dur: 0.12, peak: 0.05, attack: 0.01, pan: 0.05 });
  }

  /** Blood Boil Cauldron splash: heavy bubble pop + sizzle. Legacy signature. */
  playCauldronSplash(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('splash', 70, 400)) return;
    const t = ctx.currentTime;
    const pan = rand(-0.15, 0.15);
    this.tone(ctx, { type: 'sine', f0: 200, f1: 64, when: t, dur: 0.17, peak: 0.2, attack: 0.004, send: 0.06 });
    this.tone(ctx, { type: 'triangle', f0: 440, f1: 150, when: t + 0.01, dur: 0.09, peak: 0.09, attack: 0.003, pan: -pan });
    this.tone(ctx, { type: 'sine', f0: 280, f1: 560, glide: 0.05, when: t + 0.05, dur: 0.07, peak: 0.05, attack: 0.004, pan, send: 0.15 });
    this.noise(ctx, { when: t, dur: 0.18, peak: 0.24, attack: 0.006, filter: { type: 'bandpass', freq: 750, end: 160, q: 1.3 }, pan, send: 0.15 });
    this.noise(ctx, { when: t + 0.03, dur: 0.18, peak: 0.04, attack: 0.02, filter: { type: 'highpass', freq: 2600, q: 0.6 }, pan: -pan, send: 0.2 });
  }

  /** Blood Mist whisper swell. Legacy signature. */
  playBloodMist(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('mist', 150, 950)) return;
    const t = ctx.currentTime;
    this.noise(ctx, { when: t, dur: 0.55, peak: 0.24, attack: 0.09, filter: { type: 'lowpass', freq: 420, end: 110, q: 1.1 }, pan: -0.15, send: 0.35 });
    this.noise(ctx, { when: t + 0.02, dur: 0.42, peak: 0.06, attack: 0.12, filter: { type: 'bandpass', freq: 1300, end: 500, q: 0.8 }, pan: 0.2, send: 0.3 });
    this.tone(ctx, { type: 'sine', f0: 92, f1: 48, when: t, dur: 0.55, peak: 0.2, attack: 0.1, send: 0.1 });
    this.tone(ctx, { type: 'triangle', f0: 210, f1: 120, when: t + 0.02, dur: 0.38, peak: 0.05, attack: 0.07, filter: { type: 'lowpass', freq: 520, q: 0.8 }, pan: 0.15 });
    this.tone(ctx, { type: 'sine', f0: 554, f1: 740, when: t + 0.06, dur: 0.32, peak: 0.026, attack: 0.1, send: 0.45, pan: -0.2 });
  }

  /** Crimson Swoop crescent slash: panning whoosh + sharp metallic transient. Legacy signature. */
  playCrimsonSwoop(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('swoop', 150, 850)) return;
    const t = ctx.currentTime;
    // Whoosh: bandpass sweep up-then-down with stereo pan ramp.
    const src = this.noiseSource(ctx, t, 0.32);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.4;
    bp.frequency.setValueAtTime(420, t);
    bp.frequency.exponentialRampToValueAtTime(2600, t + 0.085);
    bp.frequency.exponentialRampToValueAtTime(520, t + 0.27);
    const g = ctx.createGain();
    this.applyEnv(g, t, 0.36, 0.03, 0, 0.3);
    const p = ctx.createStereoPanner();
    p.pan.setValueAtTime(-0.55, t);
    p.pan.linearRampToValueAtTime(0.55, t + 0.27);
    src.connect(bp);
    bp.connect(g);
    g.connect(p);
    this.route(ctx, p, this.sfxBus!, 0, 0.24);
    // Slash transient + sub.
    this.tone(ctx, { type: 'sawtooth', f0: 3200, f1: 900, when: t + 0.065, dur: 0.08, peak: 0.2, attack: 0.001, filter: { type: 'bandpass', freq: 2400, end: 1100, q: 1.6 }, send: 0.2, pan: 0.12 });
    this.tone(ctx, { type: 'sine', f0: 140, f1: 46, when: t + 0.07, dur: 0.26, peak: 0.36, attack: 0.004, send: 0.1 });
    this.tone(ctx, { type: 'sine', f0: 1320, f1: 2093, glide: 0.1, when: t + 0.09, dur: 0.16, peak: 0.05, attack: 0.004, send: 0.35, pan: -0.18 });
    this.noise(ctx, { when: t + 0.065, dur: 0.06, peak: 0.2, attack: 0.001, filter: { type: 'highpass', freq: 3200, q: 0.7 }, pan: -0.1, send: 0.15 });
  }

  /** Crimson Swoop execute confirm: swift blade + bright glass ping. Legacy signature. */
  playExecute(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('execute', 65, 520)) return;
    const t = ctx.currentTime;
    this.tone(ctx, { type: 'sawtooth', f0: 3200, f1: 700, when: t, dur: 0.07, peak: 0.14, attack: 0.001, filter: { type: 'highpass', freq: 1000, end: 1800, q: 1.2 }, pan: 0.15, send: 0.15 });
    this.noise(ctx, { when: t, dur: 0.1, peak: 0.2, attack: 0.001, filter: { type: 'bandpass', freq: 4200, end: 900, q: 1.6 }, pan: -0.1, send: 0.15 });
    this.tone(ctx, { type: 'sine', f0: 160, f1: 44, when: t + 0.01, dur: 0.24, peak: 0.3, attack: 0.003, send: 0.08 });
    this.tone(ctx, { type: 'sine', f0: 1568, f1: 2093, glide: 0.1, when: t + 0.03, dur: 0.17, peak: 0.075, attack: 0.004, send: 0.4, pan: -0.2 });
    this.tone(ctx, { type: 'triangle', f0: 2349, when: t + 0.04, dur: 0.14, peak: 0.03, attack: 0.003, send: 0.4, pan: 0.2 });
  }

  /**
   * Warcamp war-horn chord (E2 + B2 saws through a swelling low-pass).
   * Stage 2 adds the deeper E1 (+ B1) octave; stage 3 adds the E3/B3 crown.
   */
  playWarcampHorn(stage: number = 1): void {
    const ctx = this.live();
    if (!ctx || !this.gate('warcampHorn', 180, 1700)) return;
    const s = Math.max(1, Math.round(Number.isFinite(stage) ? stage : 1));
    const t = ctx.currentTime;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 1.7;
    lp.frequency.setValueAtTime(280, t);
    lp.frequency.linearRampToValueAtTime(480, t + 0.35);
    lp.frequency.setValueAtTime(480, t + 0.85);
    lp.frequency.linearRampToValueAtTime(230, t + 1.4);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.24, t + 0.2);
    g.gain.setValueAtTime(0.24, t + 0.85);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
    lp.connect(g);
    this.route(ctx, g, this.sfxBus!, 0, 0.34);

    const notes: [number, number][] = [
      [82.41, 0.15], // E2
      [123.47, 0.1], // B2
    ];
    if (s >= 2) {
      notes.push([41.2, 0.14]); // deeper E1 octave
      notes.push([61.74, 0.05]); // B1
    }
    if (s >= 3) {
      notes.push([164.81, 0.065]); // E3 crown
      notes.push([246.94, 0.035]); // B3
    }
    notes.forEach(([freq, gain], ni) => {
      for (const [detune, pan] of [[-6, -0.18], [6, 0.18]] as [number, number][]) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = freq;
        osc.detune.value = detune + (ni % 2 === 0 ? -1 : 1);
        const og = ctx.createGain();
        og.gain.value = gain;
        osc.connect(og);
        const p = ctx.createStereoPanner();
        p.pan.value = pan;
        og.connect(p);
        p.connect(lp);
        osc.start(t);
        osc.stop(t + 1.46);
      }
    });
    // Bellows breath + warm sub body.
    this.noise(ctx, { when: t, dur: 1.25, peak: 0.05, attack: 0.25, filter: { type: 'bandpass', freq: 340, end: 240, q: 0.8 }, send: 0.3 });
    this.tone(ctx, { type: 'sine', f0: 82.41, when: t, dur: 1.3, peak: 0.1, attack: 0.25, send: 0.1 });
  }

  /**
   * Wave-start horn call (two-note war-camp call). Uses the same E/B brass stack as the warcamp horn:
   * stage 2 adds the deeper E1/B1 octave layers, stage 3 adds the E3/B3 crown plus a short answering stab.
   */
  playWaveHorn(stage: number = 1): void {
    const ctx = this.live();
    if (!ctx || !this.gate('waveHorn', 200, 1850)) return;
    const s = Math.max(1, Math.round(Number.isFinite(stage) ? stage : 1));
    const t = ctx.currentTime;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 1.5;
    lp.frequency.setValueAtTime(240, t);
    lp.frequency.linearRampToValueAtTime(540, t + 0.4);
    lp.frequency.setValueAtTime(540, t + 1.0);
    lp.frequency.linearRampToValueAtTime(260, t + 1.7);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.25, t + 0.22);
    g.gain.setValueAtTime(0.25, t + 0.95);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.7);
    lp.connect(g);
    this.route(ctx, g, this.sfxBus!, 0, 0.38);

    const layers: [number, number][] = [
      [82.41, 0.16], // E2
      [123.47, 0.1], // B2
      [164.81, 0.05], // E3
    ];
    if (s >= 2) {
      layers.push([41.2, 0.15]); // deeper E1 octave
      layers.push([61.74, 0.055]); // B1
    }
    if (s >= 3) {
      layers.push([246.94, 0.06]); // B3
      layers.push([329.63, 0.03]); // E4
    }
    layers.forEach(([freq, gain], ni) => {
      for (const [detune, pan] of [[-7, -0.22], [7, 0.22]] as [number, number][]) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = freq;
        osc.detune.value = detune + (ni % 2 === 0 ? -1 : 1);
        const og = ctx.createGain();
        og.gain.value = gain;
        osc.connect(og);
        const p = ctx.createStereoPanner();
        p.pan.value = pan;
        og.connect(p);
        p.connect(lp);
        osc.start(t);
        osc.stop(t + 1.76);
      }
    });
    // Short answering stab (an octave-and-fifth lift) that crowns the call.
    for (const [freq, gain] of [[164.81, 0.075], [246.94, 0.045], [329.63, 0.02]] as [number, number][]) {
      for (const detune of [-5, 5]) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = freq;
        osc.detune.value = detune;
        const og = ctx.createGain();
        og.gain.value = gain;
        osc.connect(og);
        og.connect(lp);
        osc.start(t + 0.68);
        osc.stop(t + 1.76);
      }
    }
    this.noise(ctx, { when: t, dur: 1.55, peak: 0.06, attack: 0.24, filter: { type: 'bandpass', freq: 360, end: 250, q: 0.8 }, send: 0.32 });
    this.tone(ctx, { type: 'sine', f0: s >= 2 ? 41.2 : 82.41, when: t, dur: 1.55, peak: s >= 2 ? 0.2 : 0.11, attack: 0.22, send: 0.12 });
  }

  /** Gate impact: huge sub slam + rattling timber. Legacy signature. */
  playGateHit(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('gate', 80, 520)) return;
    const t = ctx.currentTime;
    this.tone(ctx, { type: 'sine', f0: 100, f1: 28, when: t, dur: 0.38, peak: 0.68, attack: 0.004, send: 0.18 });
    this.tone(ctx, { type: 'triangle', f0: 160, f1: 48, when: t, dur: 0.18, peak: 0.24, attack: 0.003, filter: { type: 'lowpass', freq: 420, end: 120, q: 1.2 } });
    this.tone(ctx, { type: 'sawtooth', f0: 70, f1: 38, when: t, dur: 0.22, peak: 0.12, attack: 0.003, filter: { type: 'lowpass', freq: 220, end: 90, q: 0.9 }, pan: -0.08 });
    this.noise(ctx, { when: t, dur: 0.22, peak: 0.3, attack: 0.003, filter: { type: 'bandpass', freq: 520, end: 150, q: 1 }, send: 0.25 });
    this.noise(ctx, { when: t, dur: 0.12, peak: 0.12, attack: 0.002, filter: { type: 'bandpass', freq: 1300, end: 700, q: 2.8 }, send: 0.2, pan: 0.15 });
  }

  /** Blood harvest: warm sub pop + glassy rising ping. Heavily throttled + voice-capped for mass deaths. */
  playBloodHarvest(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('harvest', 80, 200)) return;
    const t = ctx.currentTime;
    const pan = rand(-0.25, 0.25);
    const pitch = rand(0.94, 1.06);
    this.tone(ctx, { type: 'sine', f0: 660 * pitch, f1: 880 * pitch, glide: 0.07, when: t, dur: 0.07, peak: 0.11, attack: 0.004, pan, send: 0.18 });
    this.tone(ctx, { type: 'sine', f0: 190, f1: 95, when: t, dur: 0.075, peak: 0.09, attack: 0.004, pan: -pan });
    this.tone(ctx, { type: 'triangle', f0: 1360 * pitch, when: t + 0.012, dur: 0.055, peak: 0.035, attack: 0.003, pan, send: 0.2 });
  }

  /** Civic income: quick ascending coin triad. Legacy signature. */
  playIncome(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('income', 70, 750)) return;
    const t = ctx.currentTime;
    const notes = [783.99, 987.77, 1174.66];
    notes.forEach((f, i) => {
      const at = t + i * 0.075;
      const pan = i === 1 ? 0.2 : -0.2;
      this.tone(ctx, { type: 'sine', f0: f, when: at, dur: 0.2, peak: 0.09, attack: 0.003, pan, send: 0.3 });
      this.tone(ctx, { type: 'triangle', f0: f * 2, when: at, dur: 0.09, peak: 0.028, attack: 0.003, pan: -pan, send: 0.25 });
      this.tone(ctx, { type: 'triangle', f0: f * 0.5, when: at, dur: 0.16, peak: 0.03, attack: 0.004 });
    });
    this.noise(ctx, { when: t + 0.05, dur: 0.2, peak: 0.025, attack: 0.05, filter: { type: 'bandpass', freq: 6000, q: 1.2 }, send: 0.3 });
    this.noise(ctx, { when: t, dur: 0.02, peak: 0.04, attack: 0.001, filter: { type: 'highpass', freq: 4500 }, pan: 0.1 });
  }

  /** Wave cleared: bright gothic fanfare (A minor → C → E) with bells + timpani. Legacy signature. */
  playWaveComplete(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('waveComplete', 220, 1300)) return;
    const t = ctx.currentTime;
    const notes: [number, number, number][] = [
      [220, 0, 0.58],
      [261.63, 0.16, 0.58],
      [329.63, 0.32, 0.78],
    ];
    for (const [freq, delay, dur] of notes) {
      const at = t + delay;
      this.tone(ctx, { type: 'sawtooth', f0: freq, when: at, dur, peak: 0.055, attack: 0.03, filter: { type: 'lowpass', freq: 900, end: 1500, q: 1 }, send: 0.32, pan: -0.12 });
      this.tone(ctx, { type: 'sine', f0: freq * 2, when: at, dur: dur * 0.7, peak: 0.045, attack: 0.02, send: 0.3, pan: 0.12 });
      this.tone(ctx, { type: 'sine', f0: freq * 3, when: at + 0.02, dur: 0.32, peak: 0.022, attack: 0.003, send: 0.4 });
    }
    this.tone(ctx, { type: 'sine', f0: 96, f1: 52, when: t, dur: 0.32, peak: 0.26, attack: 0.004, send: 0.12 });
    this.tone(ctx, { type: 'sine', f0: 104, f1: 54, when: t + 0.32, dur: 0.4, peak: 0.24, attack: 0.004, send: 0.12 });
    this.noise(ctx, { when: t + 0.2, dur: 0.7, peak: 0.04, attack: 0.12, filter: { type: 'bandpass', freq: 2600, end: 5200, q: 1.2 }, send: 0.42 });
  }

  /** Victory cue: resolved D-major (Picardy) gothic arpeggio with organ, bells and timpani. Legacy signature. */
  playVictory(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('victory', 500, 3000)) return;
    const t = ctx.currentTime;
    this.tone(ctx, { type: 'sine', f0: 73.42, when: t, dur: 2.4, peak: 0.22, attack: 0.08, send: 0.1 });
    this.tone(ctx, { type: 'sine', f0: 146.83, when: t, dur: 2.3, peak: 0.15, attack: 0.06, send: 0.12 });
    const notes: [number, number, number][] = [
      [146.83, 0, 1.5],
      [220, 0.18, 1.5],
      [293.66, 0.36, 1.5],
      [369.99, 0.54, 1.5],
      [440, 0.72, 1.6],
      [587.33, 0.92, 1.8],
    ];
    notes.forEach(([freq, delay, dur], i) => {
      const at = t + delay;
      const pan = i % 2 === 0 ? -0.16 : 0.16;
      this.tone(ctx, { type: 'sawtooth', f0: freq, when: at, dur, peak: 0.055, attack: 0.04, filter: { type: 'lowpass', freq: 850, end: 1500, q: 1 }, send: 0.4, pan });
      this.tone(ctx, { type: 'triangle', f0: freq * 2, when: at, dur: dur * 0.6, peak: 0.035, attack: 0.03, send: 0.35, pan: -pan });
      this.tone(ctx, { type: 'sine', f0: freq * 2, when: at + 0.02, dur: 0.75, peak: 0.03, attack: 0.004, send: 0.45 });
      this.tone(ctx, { type: 'sine', f0: freq * 3, when: at + 0.03, dur: 0.55, peak: 0.016, attack: 0.004, send: 0.45 });
    });
    this.tone(ctx, { type: 'sine', f0: 98, f1: 48, when: t, dur: 0.4, peak: 0.3, attack: 0.004, send: 0.14 });
    this.tone(ctx, { type: 'sine', f0: 98, f1: 48, when: t + 0.54, dur: 0.45, peak: 0.26, attack: 0.004, send: 0.14 });
    this.tone(ctx, { type: 'triangle', f0: 110, f1: 55, when: t + 0.92, dur: 0.6, peak: 0.2, attack: 0.006, send: 0.16 });
    this.noise(ctx, { when: t + 0.6, dur: 1.0, peak: 0.045, attack: 0.28, filter: { type: 'bandpass', freq: 2800, end: 6000, q: 1.2 }, send: 0.45 });
  }

  /** Defeat cue: slow descending gothic minor line with funeral-bell tolls. Legacy signature. */
  playDefeat(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('defeat', 500, 3000)) return;
    const t = ctx.currentTime;
    this.tone(ctx, { type: 'sine', f0: 55, f1: 36.71, glide: 1.4, when: t, dur: 2.3, peak: 0.22, attack: 0.1, send: 0.1 });
    const notes: [number, number, number][] = [
      [220, 0, 1.9],
      [174.61, 0.28, 1.9],
      [146.83, 0.56, 1.9],
      [110, 0.88, 2.0],
      [73.42, 1.25, 1.7],
    ];
    notes.forEach(([freq, delay, dur], i) => {
      const at = t + delay;
      const pan = i % 2 === 0 ? -0.15 : 0.15;
      this.tone(ctx, { type: 'sawtooth', f0: freq, when: at, dur, peak: 0.065, attack: 0.04, filter: { type: 'lowpass', freq: 640, end: 230, q: 1.3 }, send: 0.4, pan });
      this.tone(ctx, { type: 'sine', f0: freq * 0.5, when: at, dur, peak: 0.12, attack: 0.05, send: 0.12 });
      this.tone(ctx, { type: 'triangle', f0: freq * 2, when: at, dur: dur * 0.5, peak: 0.025, attack: 0.04, send: 0.35, pan: -pan });
    });
    // Funeral bell tolls.
    for (const [at, gain] of [[t, 1], [t + 1.25, 0.7]] as [number, number][]) {
      const ratios: [number, number, number][] = [
        [0.5, 0.05, 2.3], [1, 0.075, 2.2], [1.19, 0.045, 1.9], [1.5, 0.032, 1.6], [2, 0.026, 1.4], [2.4, 0.016, 1.2], [3, 0.01, 1],
      ];
      for (let i = 0; i < ratios.length; i++) {
        const [ratio, amp, dur] = ratios[i];
        this.tone(ctx, { type: 'sine', f0: 110 * ratio, when: at, dur, peak: amp * gain, attack: 0.004, send: 0.5, pan: i % 2 === 0 ? 0.15 : -0.15, filter: { type: 'lowpass', freq: 1500, q: 0.6 } });
      }
    }
    this.noise(ctx, { when: t + 0.2, dur: 2.2, peak: 0.05, attack: 0.5, filter: { type: 'lowpass', freq: 300, end: 120, q: 0.8 }, send: 0.3 });
  }

  /* ================================================================ */
  /* Studio Edition SFX voices                                        */
  /* ================================================================ */

  /** Stormfang Coil chain lightning (heavy = Tempest/Gore crit arc). */
  playTeslaZap(heavy: boolean): void {
    const ctx = this.live();
    if (!ctx || !this.gate('tesla', heavy ? 65 : 50, heavy ? 380 : 240)) return;
    const t = ctx.currentTime;
    const pan = rand(-0.3, 0.3);
    const cracks = heavy ? 3 : 2;
    for (let i = 0; i < cracks; i++) {
      const d = i * (0.028 + Math.random() * 0.02);
      const p = pan + (i - 1) * 0.18;
      this.noise(ctx, { when: t + d, dur: 0.07 + Math.random() * 0.03, peak: heavy ? 0.18 : 0.13, attack: 0.001, filter: { type: 'highpass', freq: 4200, end: 1600, q: 1 }, pan: p, send: 0.12 });
      this.tone(ctx, { type: 'sawtooth', f0: 1900 + Math.random() * 700, f1: 240, when: t + d, dur: 0.07, peak: 0.07, attack: 0.001, filter: { type: 'bandpass', freq: 2600, end: 900, q: 2.4 }, pan: p });
    }
    // Electric arc ring
    this.tone(ctx, { type: 'sine', f0: 1450, f1: 700, when: t, dur: 0.14, peak: 0.045, attack: 0.002, filter: { type: 'highpass', freq: 1100, q: 0.8 }, send: 0.3, pan: -pan * 0.5 });
    if (heavy) {
      this.tone(ctx, { type: 'sine', f0: 140, f1: 38, when: t, dur: 0.3, peak: 0.4, attack: 0.003, send: 0.12 });
      this.noise(ctx, { when: t, dur: 0.2, peak: 0.16, attack: 0.002, filter: { type: 'bandpass', freq: 2600, end: 400, q: 0.8 }, send: 0.2, pan });
      this.tone(ctx, { type: 'sawtooth', f0: 2600, f1: 520, when: t + 0.01, dur: 0.12, peak: 0.06, attack: 0.001, filter: { type: 'bandpass', freq: 3200, end: 1200, q: 2 }, send: 0.2, pan: -pan });
    }
  }

  /** Bone Ballista: heavy = Harpoon, repeater = Repeater burst bolt; neither = base sniper. */
  playBallistaFire(heavy: boolean, repeater: boolean): void {
    const ctx = this.live();
    const key = repeater ? 'ballistaR' : 'ballista';
    if (!ctx || !this.gate(key, repeater ? 42 : 65, 400)) return;
    const t = ctx.currentTime;
    if (repeater) {
      // Tight mechanical clack + bolt zip.
      this.tone(ctx, { type: 'triangle', f0: 520, f1: 240, when: t, dur: 0.05, peak: 0.13, attack: 0.002, filter: { type: 'lowpass', freq: 1800, q: 1 }, pan: 0.1, send: 0.08 });
      this.noise(ctx, { when: t, dur: 0.04, peak: 0.12, attack: 0.001, filter: { type: 'bandpass', freq: 2600, end: 1300, q: 1.6 }, pan: 0.08, send: 0.08 });
      this.tone(ctx, { type: 'sawtooth', f0: 640, f1: 220, when: t + 0.004, dur: 0.06, peak: 0.06, attack: 0.002, filter: { type: 'bandpass', freq: 1500, q: 2 }, pan: -0.08 });
      this.tone(ctx, { type: 'sine', f0: 190, f1: 90, when: t, dur: 0.07, peak: 0.13, attack: 0.002 });
    } else {
      // Heavy bowstring twang + bolt whoosh (two-part bandpass sweep).
      this.tone(ctx, { type: 'sawtooth', f0: 300, f1: 78, when: t, dur: 0.15, peak: 0.14, attack: 0.002, filter: { type: 'lowpass', freq: 900, end: 220, q: 3 }, send: 0.15, pan: -0.08 });
      this.tone(ctx, { type: 'triangle', f0: 420, f1: 130, when: t, dur: 0.09, peak: 0.1, attack: 0.002, filter: { type: 'lowpass', freq: 1200, q: 0.8 }, pan: 0.1 });
      this.noise(ctx, { when: t, dur: 0.09, peak: 0.11, attack: 0.008, filter: { type: 'bandpass', freq: 500, end: 1900, q: 1.2 }, pan: 0.1, send: 0.15 });
      this.noise(ctx, { when: t + 0.07, dur: 0.15, peak: 0.09, attack: 0.006, filter: { type: 'bandpass', freq: 1800, end: 400, q: 1.3 }, pan: -0.1, send: 0.15 });
      this.tone(ctx, { type: 'sine', f0: 110, f1: 42, when: t, dur: 0.24, peak: 0.32, attack: 0.003, send: 0.08 });
      this.tone(ctx, { type: 'sine', f0: 1500, f1: 900, when: t + 0.012, dur: 0.06, peak: 0.03, attack: 0.002, send: 0.3, pan: 0.15 });
    }
    if (heavy) {
      // Harpoon: cannon boom + tearing iron line.
      this.tone(ctx, { type: 'sine', f0: 122, f1: 30, when: t, dur: 0.36, peak: 0.55, attack: 0.003, send: 0.12 });
      this.tone(ctx, { type: 'sawtooth', f0: 180, f1: 48, when: t, dur: 0.26, peak: 0.16, attack: 0.004, filter: { type: 'lowpass', freq: 500, end: 120, q: 2 }, send: 0.15, pan: 0.06 });
      this.noise(ctx, { when: t, dur: 0.3, peak: 0.3, attack: 0.003, filter: { type: 'lowpass', freq: 1800, end: 120, q: 0.8 }, send: 0.22 });
      this.noise(ctx, { when: t + 0.04, dur: 0.16, peak: 0.1, attack: 0.04, filter: { type: 'bandpass', freq: 300, end: 1400, q: 1.4 }, send: 0.2, pan: 0.15 });
      this.tone(ctx, { type: 'sine', f0: 64, f1: 28, when: t + 0.02, dur: 0.45, peak: 0.28, attack: 0.02, send: 0.1 });
    }
  }

  /** Bloodflame Furnace cone pulse; branch A = Infernal (hot/harsh), B = Gloom Censer (hollow/muffled ash). */
  playFurnacePulse(branch: TowerBranch | null): void {
    const ctx = this.live();
    if (!ctx || !this.gate('furnace', 125, 430)) return;
    const t = ctx.currentTime;
    const pan = rand(-0.18, 0.18);
    // Core flame wash.
    this.noise(ctx, { when: t, dur: 0.34, peak: 0.16, attack: 0.03, filter: { type: 'bandpass', freq: branch === 'B' ? 520 : 950, end: branch === 'B' ? 260 : 380, q: 0.65 }, pan, send: 0.1 });
    this.noise(ctx, { when: t, dur: 0.3, peak: 0.1, attack: 0.04, filter: { type: 'lowpass', freq: 200, end: 90, q: 0.8 }, pan: -pan });
    this.tone(ctx, { type: 'sine', f0: 72, f1: 48, when: t, dur: 0.26, peak: 0.12, attack: 0.03 });
    if (branch === 'A') {
      // Infernal: hot hiss, roaring crackle and a bright growl.
      this.noise(ctx, { when: t, dur: 0.28, peak: 0.06, attack: 0.04, filter: { type: 'highpass', freq: 3600, end: 2200, q: 0.7 }, pan: -pan, send: 0.12 });
      this.noise(ctx, { when: t + 0.02, dur: 0.2, peak: 0.07, attack: 0.02, filter: { type: 'bandpass', freq: 1700, end: 800, q: 1.6 }, send: 0.1, pan: 0.1 });
      this.tone(ctx, { type: 'sawtooth', f0: 130, f1: 70, when: t, dur: 0.22, peak: 0.05, attack: 0.02, filter: { type: 'lowpass', freq: 600, end: 300, q: 1.6 }, pan: -0.1 });
    } else if (branch === 'B') {
      // Gloom Censer: ashy whisper, low muffled body and an eerie hollow overtone.
      this.noise(ctx, { when: t, dur: 0.32, peak: 0.03, attack: 0.07, filter: { type: 'bandpass', freq: 900, end: 500, q: 0.7 }, pan: -pan, send: 0.2 });
      this.tone(ctx, { type: 'sine', f0: 294, f1: 262, when: t, dur: 0.36, peak: 0.045, attack: 0.08, send: 0.3, pan: 0.12 });
      this.tone(ctx, { type: 'triangle', f0: 196, f1: 174, when: t, dur: 0.34, peak: 0.035, attack: 0.1, send: 0.25, pan: -0.12 });
      this.noise(ctx, { when: t, dur: 0.38, peak: 0.12, attack: 0.05, filter: { type: 'lowpass', freq: 130, q: 0.7 }, pan: -pan });
    } else {
      this.tone(ctx, { type: 'sawtooth', f0: 96, f1: 60, when: t, dur: 0.2, peak: 0.05, attack: 0.02, filter: { type: 'lowpass', freq: 420, end: 220, q: 1.4 } });
    }
  }

  /** Paladin absorb shield shattering: glass burst + falling shards + thud. */
  playShieldBreak(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('shieldBreak', 85, 520)) return;
    const t = ctx.currentTime;
    this.tone(ctx, { type: 'sine', f0: 150, f1: 52, when: t, dur: 0.2, peak: 0.34, attack: 0.003, send: 0.1 });
    this.tone(ctx, { type: 'triangle', f0: 330, f1: 120, when: t, dur: 0.12, peak: 0.1, attack: 0.002, pan: 0.08 });
    this.noise(ctx, { when: t, dur: 0.16, peak: 0.22, attack: 0.001, filter: { type: 'highpass', freq: 4200, end: 1800, q: 0.7 }, send: 0.3, pan: 0.1 });
    const shards: [number, number, number][] = [
      [1568, 0, -0.25],
      [2093, 0.012, 0.25],
      [2637, 0.02, -0.15],
      [3136, 0.03, 0.2],
      [4186, 0.045, 0],
    ];
    for (const [f, d, pan] of shards) {
      this.tone(ctx, { type: 'triangle', f0: f, f1: f * 0.86, glide: 0.2, when: t + d, dur: 0.26, peak: 0.05, attack: 0.002, pan, send: 0.4 });
      this.tone(ctx, { type: 'sine', f0: f * 1.5, when: t + d + 0.01, dur: 0.15, peak: 0.022, attack: 0.002, pan: -pan, send: 0.35 });
    }
  }

  /** Paladin shield recharge: soft rising glassy shimmer. */
  playShieldRecharge(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('shieldRech', 170, 700)) return;
    const t = ctx.currentTime;
    this.tone(ctx, { type: 'sine', f0: 392, f1: 784, glide: 0.36, when: t, dur: 0.38, peak: 0.09, attack: 0.06, send: 0.45, pan: -0.1 });
    this.tone(ctx, { type: 'triangle', f0: 587.33, f1: 1174.66, glide: 0.36, when: t, dur: 0.36, peak: 0.05, attack: 0.08, send: 0.4, pan: 0.2 });
    this.tone(ctx, { type: 'sine', f0: 784, f1: 1568, glide: 0.32, when: t, dur: 0.32, peak: 0.04, attack: 0.08, send: 0.4, pan: -0.2 });
    this.noise(ctx, { when: t, dur: 0.4, peak: 0.045, attack: 0.16, filter: { type: 'bandpass', freq: 1400, end: 4200, q: 1.2 }, send: 0.4 });
  }

  /** A tower is disabled: crossbow bolt (mechanical power-down) or inquisitor smite (holy bell + falling choir). */
  playTowerDisabled(source: 'crossbow' | 'inquisitor'): void {
    const ctx = this.live();
    if (!ctx) return;
    if (source === 'crossbow') {
      if (!this.gate('disabledC', 100, 650)) return;
      const t = ctx.currentTime;
      this.tone(ctx, { type: 'sine', f0: 170, f1: 64, when: t, dur: 0.14, peak: 0.34, attack: 0.003, send: 0.08 });
      this.noise(ctx, { when: t, dur: 0.06, peak: 0.18, attack: 0.001, filter: { type: 'bandpass', freq: 2100, end: 900, q: 1.4 }, pan: 0.12, send: 0.1 });
      this.tone(ctx, { type: 'sawtooth', f0: 520, f1: 360, when: t, dur: 0.05, peak: 0.08, attack: 0.002, filter: { type: 'bandpass', freq: 1200, q: 1.8 }, pan: -0.1 });
      // Power-down whine.
      this.tone(ctx, { type: 'sawtooth', f0: 480, f1: 62, when: t + 0.03, dur: 0.46, peak: 0.1, attack: 0.01, filter: { type: 'lowpass', freq: 1400, end: 180, q: 2.5 }, send: 0.2, pan: 0.06 });
      this.tone(ctx, { type: 'triangle', f0: 240, f1: 40, when: t + 0.03, dur: 0.42, peak: 0.08, attack: 0.02 });
      this.noise(ctx, { when: t + 0.04, dur: 0.4, peak: 0.05, attack: 0.02, filter: { type: 'highpass', freq: 2500, end: 500, q: 0.8 }, send: 0.2, pan: -0.12 });
    } else {
      if (!this.gate('disabledI', 100, 950)) return;
      const t = ctx.currentTime;
      // Smite boom.
      this.tone(ctx, { type: 'sine', f0: 130, f1: 34, when: t, dur: 0.5, peak: 0.5, attack: 0.004, send: 0.12 });
      this.noise(ctx, { when: t, dur: 0.32, peak: 0.26, attack: 0.002, filter: { type: 'lowpass', freq: 2400, end: 160, q: 0.8 }, send: 0.3 });
      // Holy bell cluster.
      const partials: [number, number, number][] = [
        [0.5, 0.05, 0.95], [1, 0.085, 0.9], [1.19, 0.05, 0.8], [1.5, 0.038, 0.72], [2, 0.036, 0.62], [3, 0.02, 0.5],
      ];
      for (let i = 0; i < partials.length; i++) {
        const [ratio, amp, dur] = partials[i];
        this.tone(ctx, { type: 'sine', f0: 196 * ratio, when: t + 0.012, dur, peak: amp, attack: 0.003, send: 0.5, pan: i % 2 === 0 ? -0.2 : 0.2, filter: { type: 'lowpass', freq: 1900, q: 0.6 } });
      }
      // Falling low choir (human brass).
      this.tone(ctx, { type: 'sawtooth', f0: 196, f1: 98, glide: 0.55, when: t + 0.02, dur: 0.65, peak: 0.08, attack: 0.02, filter: { type: 'lowpass', freq: 900, end: 220, q: 1.5 }, send: 0.3, pan: -0.15 });
      this.tone(ctx, { type: 'sawtooth', f0: 146.83, f1: 73.42, glide: 0.6, when: t + 0.02, dur: 0.7, peak: 0.075, attack: 0.02, filter: { type: 'lowpass', freq: 800, end: 200, q: 1.5 }, send: 0.3, pan: 0.15 });
      this.noise(ctx, { when: t + 0.03, dur: 0.5, peak: 0.08, attack: 0.03, filter: { type: 'bandpass', freq: 600, end: 180, q: 0.9 }, send: 0.3 });
    }
  }

  /** Zealot death burst: rising fanatic shriek resolving into a small holy bell. */
  playEnemyHaste(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('haste', 100, 450)) return;
    const t = ctx.currentTime;
    this.noise(ctx, { when: t, dur: 0.22, peak: 0.12, attack: 0.04, filter: { type: 'bandpass', freq: 420, end: 2800, q: 1.3 }, pan: -0.15, send: 0.2 });
    this.tone(ctx, { type: 'sawtooth', f0: 330, f1: 660, when: t, dur: 0.15, peak: 0.07, attack: 0.012, filter: { type: 'lowpass', freq: 1600, end: 900, q: 1.5 }, send: 0.2, pan: 0.15 });
    this.tone(ctx, { type: 'sine', f0: 660, f1: 1320, when: t, dur: 0.15, peak: 0.05, attack: 0.01, send: 0.3, pan: -0.05 });
    this.tone(ctx, { type: 'sine', f0: 990, f1: 1980, when: t + 0.02, dur: 0.12, peak: 0.03, attack: 0.01, send: 0.3, pan: 0.2 });
    this.noise(ctx, { when: t + 0.06, dur: 0.12, peak: 0.04, attack: 0.03, filter: { type: 'highpass', freq: 3000, q: 0.7 }, send: 0.25 });
  }

  /** Blood Nova: implosion swell → huge sub boom → spreading crimson glass shimmer. */
  playNovaCast(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('nova', 180, 1150)) return;
    const t = ctx.currentTime;
    // Suck-in swell.
    this.noise(ctx, { when: t, dur: 0.22, peak: 0.12, attack: 0.08, filter: { type: 'bandpass', freq: 700, end: 2600, q: 1.2 }, send: 0.25 });
    // Boom.
    this.tone(ctx, { type: 'sine', f0: 180, f1: 30, when: t + 0.03, dur: 0.65, peak: 0.6, attack: 0.004, send: 0.15 });
    this.tone(ctx, { type: 'sawtooth', f0: 260, f1: 42, when: t + 0.03, dur: 0.4, peak: 0.16, attack: 0.003, filter: { type: 'lowpass', freq: 900, end: 120, q: 2 }, send: 0.1, pan: -0.08 });
    this.noise(ctx, { when: t + 0.03, dur: 0.55, peak: 0.36, attack: 0.004, filter: { type: 'lowpass', freq: 2200, end: 110, q: 0.8 }, send: 0.3 });
    // Crimson glass bloom (warm sub + glassy rising harmonics).
    this.tone(ctx, { type: 'sine', f0: 440, f1: 880, glide: 0.45, when: t + 0.06, dur: 0.5, peak: 0.09, attack: 0.03, send: 0.45, pan: -0.22 });
    this.tone(ctx, { type: 'sine', f0: 660, f1: 1320, glide: 0.45, when: t + 0.08, dur: 0.5, peak: 0.06, attack: 0.04, send: 0.45, pan: 0.22 });
    this.tone(ctx, { type: 'sine', f0: 880, f1: 1760, glide: 0.42, when: t + 0.1, dur: 0.45, peak: 0.04, attack: 0.05, send: 0.45, pan: 0 });
    this.tone(ctx, { type: 'triangle', f0: 1760, f1: 2637, glide: 0.3, when: t + 0.12, dur: 0.4, peak: 0.024, attack: 0.02, send: 0.5, pan: 0.15 });
    this.noise(ctx, { when: t + 0.04, dur: 0.32, peak: 0.06, attack: 0.02, filter: { type: 'highpass', freq: 3000, end: 1200, q: 0.7 }, send: 0.35 });
  }

  /** Blood Moon: slow lunar swell (opening saw choir) + distant bell toll + rising shimmer. */
  playBloodMoonCast(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('bloodmoon', 280, 2000)) return;
    const t = ctx.currentTime;
    // Choir swell through a slowly opening low-pass.
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 2.1;
    lp.frequency.setValueAtTime(240, t);
    lp.frequency.exponentialRampToValueAtTime(1150, t + 0.85);
    lp.frequency.exponentialRampToValueAtTime(320, t + 1.9);
    const g = ctx.createGain();
    this.applyEnv(g, t, 0.34, 0.55, 0.35, 2.0);
    lp.connect(g);
    this.route(ctx, g, this.sfxBus!, 0, 0.38);
    const cluster: [number, number][] = [[73.42, 0.5], [110, 0.42], [146.83, 0.34], [174.61, 0.3], [220, 0.18], [293.66, 0.1]];
    for (const [f, amp] of cluster) {
      for (const det of [-7, 7]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        o.detune.value = det;
        const og = ctx.createGain();
        og.gain.value = amp * 0.5;
        o.connect(og);
        og.connect(lp);
        o.start(t);
        o.stop(t + 2.08);
      }
    }
    this.tone(ctx, { type: 'sine', f0: 55, f1: 46, when: t, dur: 1.9, peak: 0.22, attack: 0.3, send: 0.1 });
    // Distant crimson bell toll.
    const partials: [number, number, number][] = [
      [0.5, 0.05, 2.2], [1, 0.075, 2.1], [1.19, 0.04, 1.8], [1.5, 0.032, 1.6], [2, 0.028, 1.4], [2.5, 0.018, 1.2], [3, 0.012, 1.0],
    ];
    for (let i = 0; i < partials.length; i++) {
      const [ratio, amp, dur] = partials[i];
      this.tone(ctx, { type: 'sine', f0: 146.83 * ratio, when: t + 0.3, dur, peak: amp, attack: 0.004, send: 0.55, pan: i % 2 === 0 ? -0.2 : 0.2, filter: { type: 'lowpass', freq: 1600, q: 0.6 } });
    }
    // Wind swell + night shimmer.
    this.noise(ctx, { when: t + 0.1, dur: 0.8, peak: 0.08, attack: 0.4, filter: { type: 'bandpass', freq: 240, end: 1300, q: 1.1 }, send: 0.35, pan: -0.15 });
    this.noise(ctx, { when: t + 0.75, dur: 0.9, peak: 0.07, attack: 0.3, filter: { type: 'bandpass', freq: 1200, end: 280, q: 1.1 }, send: 0.35, pan: 0.15 });
    this.tone(ctx, { type: 'sine', f0: 1174.66, when: t + 0.7, dur: 1.1, peak: 0.028, attack: 0.25, send: 0.55, pan: -0.3 });
    this.tone(ctx, { type: 'sine', f0: 1760, when: t + 0.8, dur: 1.0, peak: 0.022, attack: 0.25, send: 0.55, pan: 0.3 });
  }

  /** Boss spawn: ominous low brass cluster (tritone), timpani, cymbal wash and bell strike. */
  playBossSpawn(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('bossSpawn', 400, 2400)) return;
    const t = ctx.currentTime;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 1.7;
    lp.frequency.setValueAtTime(200, t);
    lp.frequency.exponentialRampToValueAtTime(1000, t + 0.3);
    lp.frequency.exponentialRampToValueAtTime(260, t + 1.9);
    const g = ctx.createGain();
    this.applyEnv(g, t, 0.46, 0.14, 0.55, 2.0);
    lp.connect(g);
    this.route(ctx, g, this.sfxBus!, 0, 0.36);
    const cluster: [number, number][] = [[36.71, 0.4], [73.42, 0.42], [110, 0.32], [103.83, 0.2], [146.83, 0.14]];
    for (const [f, amp] of cluster) {
      for (const det of [-6, 6]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        o.detune.value = det;
        const og = ctx.createGain();
        og.gain.value = amp * 0.5;
        o.connect(og);
        og.connect(lp);
        o.start(t);
        o.stop(t + 2.08);
      }
    }
    this.tone(ctx, { type: 'sine', f0: 72, f1: 30, when: t, dur: 1.6, peak: 0.46, attack: 0.02, send: 0.12 });
    this.tone(ctx, { type: 'sine', f0: 90, f1: 46, when: t, dur: 0.55, peak: 0.46, attack: 0.004, send: 0.14 });
    this.noise(ctx, { when: t, dur: 0.35, peak: 0.22, attack: 0.003, filter: { type: 'lowpass', freq: 320, end: 110, q: 0.8 }, send: 0.2 });
    this.noise(ctx, { when: t, dur: 1.0, peak: 0.07, attack: 0.02, filter: { type: 'highpass', freq: 3800, end: 2200, q: 0.7 }, send: 0.45, pan: 0.2 });
    const partials: [number, number, number][] = [
      [0.5, 0.045, 1.9], [1, 0.06, 1.8], [1.2, 0.036, 1.6], [1.5, 0.03, 1.4], [2, 0.03, 1.25], [2.4, 0.02, 1.05], [3, 0.014, 0.9],
    ];
    for (let i = 0; i < partials.length; i++) {
      const [ratio, amp, dur] = partials[i];
      this.tone(ctx, { type: 'sine', f0: 110 * ratio, when: t + 0.05, dur, peak: amp, attack: 0.004, send: 0.5, pan: i % 2 === 0 ? 0.2 : -0.2, filter: { type: 'lowpass', freq: 1500, q: 0.6 } });
    }
  }

  /** Boss death: collapsing brass cluster + roar, then a rising crimson glass release chord. */
  playBossDeath(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('bossDeath', 400, 2800)) return;
    const t = ctx.currentTime;
    this.noise(ctx, { when: t, dur: 1.6, peak: 0.36, attack: 0.012, filter: { type: 'lowpass', freq: 1600, end: 70, q: 1.1 }, send: 0.3 });
    this.noise(ctx, { when: t, dur: 1.4, peak: 0.22, attack: 0.02, filter: { type: 'bandpass', freq: 520, end: 90, q: 0.8 }, pan: 0.15, send: 0.2 });
    this.tone(ctx, { type: 'sawtooth', f0: 198, f1: 36.71, glide: 1.2, when: t, dur: 1.25, peak: 0.16, attack: 0.01, filter: { type: 'lowpass', freq: 900, end: 120, q: 2 }, send: 0.25, pan: -0.12 });
    this.tone(ctx, { type: 'sawtooth', f0: 148, f1: 32.7, glide: 1.3, when: t, dur: 1.35, peak: 0.13, attack: 0.01, filter: { type: 'lowpass', freq: 800, end: 110, q: 2 }, send: 0.25, pan: 0.12 });
    this.tone(ctx, { type: 'sawtooth', f0: 104, f1: 30.87, glide: 1.4, when: t, dur: 1.45, peak: 0.11, attack: 0.01, filter: { type: 'lowpass', freq: 700, end: 100, q: 2 }, send: 0.25 });
    this.tone(ctx, { type: 'sine', f0: 74, f1: 24, when: t, dur: 1.7, peak: 0.46, attack: 0.012, send: 0.12 });
    // Release: rising whoosh + crimson glass chord.
    const r = t + 0.55;
    this.tone(ctx, { type: 'sine', f0: 293.66, f1: 587.33, glide: 0.5, when: r, dur: 0.55, peak: 0.07, attack: 0.05, send: 0.4 });
    this.noise(ctx, { when: r, dur: 0.9, peak: 0.075, attack: 0.06, filter: { type: 'highpass', freq: 4200, end: 1600, q: 0.7 }, send: 0.4, pan: 0.1 });
    const chord: [number, number][] = [[587.33, -0.25], [880, 0.25], [1174.66, -0.12], [1760, 0.12]];
    for (const [f, pan] of chord) {
      this.tone(ctx, { type: 'sine', f0: f, when: r, dur: 1.5, peak: 0.075, attack: 0.02, send: 0.55, pan });
      this.tone(ctx, { type: 'triangle', f0: f * 2, when: r + 0.02, dur: 0.8, peak: 0.022, attack: 0.02, send: 0.5, pan: -pan });
    }
  }

  /** Critical hit: bright glassy stab. Throttled so crit-heavy builds stay crisp. */
  playCrit(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('crit', 50, 230)) return;
    const t = ctx.currentTime;
    const pan = rand(-0.25, 0.25);
    this.tone(ctx, { type: 'triangle', f0: 2093, f1: 2793, glide: 0.06, when: t, dur: 0.065, peak: 0.09, attack: 0.001, filter: { type: 'highpass', freq: 1200, q: 0.8 }, pan, send: 0.2 });
    this.tone(ctx, { type: 'sine', f0: 3136, when: t + 0.008, dur: 0.09, peak: 0.05, attack: 0.002, pan: -pan, send: 0.25 });
    this.tone(ctx, { type: 'triangle', f0: 1568, when: t + 0.025, dur: 0.1, peak: 0.05, attack: 0.002, send: 0.25, pan });
    this.tone(ctx, { type: 'sine', f0: 190, f1: 90, when: t, dur: 0.06, peak: 0.06, attack: 0.002 });
    this.noise(ctx, { when: t, dur: 0.03, peak: 0.07, attack: 0.001, filter: { type: 'highpass', freq: 5200, q: 0.7 }, pan, send: 0.2 });
  }

  /* ---- optional extra voices (not pinned, wired by lead when useful) ---- */

  /** Crossbowman disable shot. */
  playCrossbowShot(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('crossbow', 45, 220)) return;
    const t = ctx.currentTime;
    const pan = rand(-0.2, 0.2);
    this.tone(ctx, { type: 'sawtooth', f0: 360, f1: 150, when: t, dur: 0.07, peak: 0.09, attack: 0.002, filter: { type: 'bandpass', freq: 900, q: 1.4 }, pan });
    this.noise(ctx, { when: t, dur: 0.045, peak: 0.1, attack: 0.001, filter: { type: 'bandpass', freq: 2400, end: 1400, q: 1.6 }, pan: -pan, send: 0.08 });
    this.tone(ctx, { type: 'sine', f0: 150, f1: 68, when: t, dur: 0.08, peak: 0.16, attack: 0.002 });
    this.tone(ctx, { type: 'triangle', f0: 880, f1: 420, when: t + 0.005, dur: 0.035, peak: 0.03, attack: 0.002, send: 0.1 });
  }

  /** Zealot death: rising fanatic cry resolving into a small holy bell. */
  playZealotDeath(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('zealot', 70, 480)) return;
    const t = ctx.currentTime;
    const pan = rand(-0.2, 0.2);
    this.tone(ctx, { type: 'sine', f0: 620, f1: 960, glide: 0.15, when: t, dur: 0.16, peak: 0.12, attack: 0.006, send: 0.25, pan });
    this.tone(ctx, { type: 'triangle', f0: 1240, f1: 1620, glide: 0.13, when: t, dur: 0.14, peak: 0.05, attack: 0.005, send: 0.25, pan: -pan });
    this.noise(ctx, { when: t, dur: 0.2, peak: 0.04, attack: 0.04, filter: { type: 'bandpass', freq: 1800, end: 3600, q: 1.2 }, send: 0.3 });
    const bell: [number, number, number][] = [[880, 0.07, 0.34], [1760, 0.035, 0.24], [2640, 0.02, 0.17]];
    for (let i = 0; i < bell.length; i++) {
      const [f, peak, dur] = bell[i];
      this.tone(ctx, { type: 'sine', f0: f, when: t + 0.08, dur, peak, attack: 0.003, send: 0.4, pan: i % 2 === 0 ? 0.15 : -0.15 });
    }
  }

  /** Gentle holy heal pulse (cleric / paladin). */
  playHealPulse(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('heal', 170, 700)) return;
    const t = ctx.currentTime;
    const notes: [number, number, number][] = [[523.25, 0, -0.18], [659.25, 0.07, 0.18], [783.99, 0.14, 0]];
    for (const [f, d, pan] of notes) {
      this.tone(ctx, { type: 'sine', f0: f, when: t + d, dur: 0.42, peak: 0.06, attack: 0.03, send: 0.45, pan });
      this.tone(ctx, { type: 'triangle', f0: f * 2, when: t + d, dur: 0.24, peak: 0.016, attack: 0.03, send: 0.4, pan: -pan });
    }
    this.tone(ctx, { type: 'sine', f0: 196, when: t, dur: 0.3, peak: 0.04, attack: 0.05 });
    this.noise(ctx, { when: t, dur: 0.36, peak: 0.024, attack: 0.12, filter: { type: 'bandpass', freq: 1500, end: 3000, q: 1.2 }, send: 0.4 });
  }

  /* ================================================================ */
  /* V2 voices: new spells, miniboss, Seraph events                   */
  /* ================================================================ */

  /**
   * Brass-section "blat" into the SFX bus: shared filter "blat" envelope (dark → bright → dark), swelling
   * amplitude and two detuned saws per pitch with L/R spread. Used by the martial / seraphic V2 cues.
   */
  private brassBlat(
    ctx: AudioContext,
    freqs: [number, number][],
    t: number,
    dur: number,
    peak: number,
    bright: number,
    attack = 0.045,
    send = 0.35,
    panWidth = 0.18,
  ): void {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 1.6;
    lp.frequency.setValueAtTime(Math.max(120, bright * 0.28), t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(200, bright), t + Math.min(dur * 0.45, attack + 0.1));
    lp.frequency.exponentialRampToValueAtTime(Math.max(120, bright * 0.32), t + dur);
    const g = ctx.createGain();
    const hold = Math.max(0, dur * 0.35);
    this.applyEnv(g, t, peak, attack, hold, dur);
    lp.connect(g);
    this.route(ctx, g, this.sfxBus!, 0, send);
    for (let i = 0; i < freqs.length; i++) {
      const [f, amp] = freqs[i];
      for (const [det, pan] of [[-6, -panWidth], [6, panWidth]] as [number, number][]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        o.detune.value = det + (i % 2 === 0 ? -1 : 1);
        const og = ctx.createGain();
        og.gain.value = amp * 0.5;
        o.connect(og);
        const p = ctx.createStereoPanner();
        p.pan.value = pan;
        og.connect(p);
        p.connect(lp);
        o.start(t);
        o.stop(t + dur + 0.05);
      }
    }
  }

  /** Carrion Flock: rush of leathery wings, eerie chittering swarm and a dark whoosh bed. */
  playFlockCast(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('flock', 250, 1700)) return;
    const t = ctx.currentTime;
    // Dark whoosh bed (opens then closes around the swarm).
    this.noise(ctx, { when: t, dur: 0.95, peak: 0.17, attack: 0.3, filter: { type: 'bandpass', freq: 200, end: 880, q: 0.9 }, pan: -0.22, send: 0.3 });
    this.noise(ctx, { when: t + 0.5, dur: 1.05, peak: 0.12, attack: 0.25, filter: { type: 'bandpass', freq: 860, end: 210, q: 0.9 }, pan: 0.24, send: 0.3 });
    this.tone(ctx, { type: 'sine', f0: 72, f1: 44, when: t, dur: 1.25, peak: 0.2, attack: 0.15, send: 0.1 });
    this.tone(ctx, { type: 'sawtooth', f0: 110, f1: 70, when: t, dur: 1.1, peak: 0.05, attack: 0.2, filter: { type: 'lowpass', freq: 380, end: 160, q: 1.3 }, send: 0.2 });
    // Leathery wing rush: a dense flutter of short band-passed flaps sweeping across the stereo field.
    const flaps = 13;
    for (let i = 0; i < flaps; i++) {
      const at = t + 0.04 + i * 0.062 + Math.random() * 0.02;
      const pan = -0.6 + (i / (flaps - 1)) * 1.2 + rand(-0.1, 0.1);
      const f = 820 + Math.random() * 520 + (i % 3) * 110;
      this.noise(ctx, {
        when: at, dur: 0.05 + Math.random() * 0.02, peak: 0.055 + Math.random() * 0.04, attack: 0.004,
        filter: { type: 'bandpass', freq: f, end: f * 0.62, q: 2.2 }, pan, send: 0.14,
      });
      this.tone(ctx, { type: 'triangle', f0: f * 0.45, f1: f * 0.3, when: at, dur: 0.045, peak: 0.02, attack: 0.004, pan: -pan });
    }
    // Eerie chittering swarm: rapid descending saw chirps scattered around the mix.
    for (let i = 0; i < 9; i++) {
      const at = t + 0.16 + i * 0.085 + Math.random() * 0.04;
      const f = 1500 + Math.random() * 1100;
      this.tone(ctx, {
        type: 'sawtooth', f0: f, f1: f * (0.58 + Math.random() * 0.16), glide: 0.05, when: at, dur: 0.055 + Math.random() * 0.02,
        peak: 0.032 + Math.random() * 0.018, attack: 0.004, filter: { type: 'bandpass', freq: 2300, end: 1500, q: 3.2 },
        pan: rand(-0.6, 0.6), send: 0.3,
      });
    }
    // Two longer carrion screeches riding above the swarm.
    this.tone(ctx, { type: 'sawtooth', f0: 2600, f1: 1650, glide: 0.24, when: t + 0.2, dur: 0.3, peak: 0.036, attack: 0.02, filter: { type: 'bandpass', freq: 2600, end: 1900, q: 4 }, send: 0.42, pan: -0.32 });
    this.tone(ctx, { type: 'sawtooth', f0: 2280, f1: 1480, glide: 0.22, when: t + 0.66, dur: 0.28, peak: 0.032, attack: 0.02, filter: { type: 'bandpass', freq: 2300, end: 1700, q: 4 }, send: 0.42, pan: 0.34 });
    this.tone(ctx, { type: 'sine', f0: 1300, f1: 2100, glide: 0.2, when: t + 0.18, dur: 0.25, peak: 0.016, attack: 0.03, send: 0.4, pan: 0.2 });
  }

  /** Crimson Meteor: 0.48 s descending whistle/roar into a deep sub-heavy impact explosion with a debris tail. */
  playMeteorCast(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('meteor', 300, 2500)) return;
    const t = ctx.currentTime;
    const hit = t + 0.48;
    // ---- descent: falling whistle + growing roar ----
    this.tone(ctx, { type: 'sine', f0: 1900, f1: 520, glide: 0.46, when: t, dur: 0.48, peak: 0.095, attack: 0.02, send: 0.35, pan: 0.12 });
    this.tone(ctx, { type: 'sine', f0: 2850, f1: 780, glide: 0.46, when: t, dur: 0.48, peak: 0.035, attack: 0.03, send: 0.38, pan: 0.16 });
    this.tone(ctx, { type: 'sawtooth', f0: 1400, f1: 380, glide: 0.46, when: t, dur: 0.47, peak: 0.055, attack: 0.03, filter: { type: 'bandpass', freq: 1900, end: 700, q: 2 }, send: 0.25, pan: -0.1 });
    this.noise(ctx, { when: t + 0.04, dur: 0.45, peak: 0.1, attack: 0.05, filter: { type: 'bandpass', freq: 1300, end: 420, q: 1.2 }, send: 0.22, pan: 0.05 });
    this.noise(ctx, { when: t, dur: 0.48, peak: 0.17, attack: 0.38, filter: { type: 'lowpass', freq: 1500, end: 260, q: 0.9 }, send: 0.2 });
    this.tone(ctx, { type: 'sawtooth', f0: 190, f1: 84, glide: 0.44, when: t, dur: 0.46, peak: 0.08, attack: 0.3, filter: { type: 'lowpass', freq: 560, end: 240, q: 1.4 }, send: 0.15 });

    // ---- impact: sub-heavy explosion ----
    this.tone(ctx, { type: 'sine', f0: 112, f1: 24, glide: 0.9, when: hit, dur: 1.1, peak: 0.66, attack: 0.004, send: 0.15 });
    this.tone(ctx, { type: 'sine', f0: 60, f1: 22, glide: 1.0, when: hit + 0.02, dur: 1.3, peak: 0.4, attack: 0.02, send: 0.12 });
    this.tone(ctx, { type: 'sawtooth', f0: 200, f1: 36, glide: 0.55, when: hit, dur: 0.6, peak: 0.18, attack: 0.004, filter: { type: 'lowpass', freq: 700, end: 90, q: 2 }, send: 0.2, pan: -0.08 });
    this.noise(ctx, { when: hit, dur: 0.6, peak: 0.4, attack: 0.004, filter: { type: 'lowpass', freq: 3000, end: 90, q: 0.8 }, send: 0.3 });
    this.noise(ctx, { when: hit, dur: 0.25, peak: 0.2, attack: 0.002, filter: { type: 'bandpass', freq: 1200, end: 300, q: 0.9 }, send: 0.2, pan: 0.1 });
    this.noise(ctx, { when: hit, dur: 0.06, peak: 0.16, attack: 0.001, filter: { type: 'highpass', freq: 3500, q: 0.7 }, send: 0.25, pan: 0.08 });
    // Crimson core flare + ember shower.
    this.tone(ctx, { type: 'sine', f0: 293.66, f1: 146.83, glide: 0.5, when: hit + 0.03, dur: 0.55, peak: 0.08, attack: 0.01, send: 0.4, pan: -0.2 });
    this.tone(ctx, { type: 'triangle', f0: 440, f1: 220, glide: 0.45, when: hit + 0.03, dur: 0.5, peak: 0.045, attack: 0.01, send: 0.4, pan: 0.22 });
    this.noise(ctx, { when: hit + 0.08, dur: 1.2, peak: 0.05, attack: 0.08, filter: { type: 'highpass', freq: 2800, end: 1200, q: 0.7 }, send: 0.35, pan: 0.15 });

    // ---- debris tail: low rumble + scattered rock/ember pops ----
    this.noise(ctx, { when: hit + 0.1, dur: 1.5, peak: 0.17, attack: 0.15, filter: { type: 'lowpass', freq: 240, end: 80, q: 0.9 }, send: 0.25, pan: -0.12 });
    for (let i = 0; i < 9; i++) {
      const at = hit + 0.2 + i * 0.1 + Math.random() * 0.1;
      const f = 420 + Math.random() * 1300;
      this.noise(ctx, {
        when: at, dur: 0.07 + Math.random() * 0.1, peak: 0.05 + Math.random() * 0.055, attack: 0.003,
        filter: { type: 'bandpass', freq: f, end: f * 0.55, q: 1.8 }, pan: rand(-0.6, 0.6), send: 0.25,
      });
      if (i % 2 === 0) {
        this.tone(ctx, { type: 'triangle', f0: 220 - i * 12, f1: 90, when: at, dur: 0.09, peak: 0.035, attack: 0.003, send: 0.1, pan: rand(-0.35, 0.35) });
      }
    }
  }

  /** Sanguine Pact: ominous low pact chime, wet blood gush and a rising golden coin-like shimmer. */
  playPactCast(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('pact', 300, 2000)) return;
    const t = ctx.currentTime;
    // Ominous low pact chime (dark bell on A1 with a tritone shadow chime above it).
    const partials: [number, number, number][] = [
      [0.5, 0.055, 2.1], [1, 0.085, 2.0], [1.5, 0.04, 1.7], [2, 0.036, 1.5], [2.4, 0.02, 1.25], [3, 0.014, 1.05],
    ];
    for (let i = 0; i < partials.length; i++) {
      const [ratio, amp, dur] = partials[i];
      this.tone(ctx, {
        type: 'sine', f0: 82.41 * ratio, when: t, dur, peak: amp, attack: 0.006, send: 0.5,
        pan: i % 2 === 0 ? -0.22 : 0.22, filter: { type: 'lowpass', freq: 1300, q: 0.6 },
      });
    }
    this.tone(ctx, { type: 'sine', f0: 110, when: t + 0.1, dur: 1.7, peak: 0.06, attack: 0.01, send: 0.5, pan: 0.18 });
    this.tone(ctx, { type: 'triangle', f0: 155.56, when: t + 0.12, dur: 1.35, peak: 0.04, attack: 0.012, send: 0.5, pan: -0.16 });
    this.tone(ctx, { type: 'sine', f0: 55, when: t, dur: 1.4, peak: 0.22, attack: 0.03, send: 0.1 });

    // Wet blood gush: low gurgling noise + bubbling "glug" drops.
    this.noise(ctx, { when: t + 0.16, dur: 0.5, peak: 0.24, attack: 0.05, filter: { type: 'bandpass', freq: 520, end: 140, q: 1.2 }, pan: -0.1, send: 0.2 });
    this.noise(ctx, { when: t + 0.2, dur: 0.55, peak: 0.16, attack: 0.08, filter: { type: 'lowpass', freq: 260, end: 120, q: 0.8 }, pan: 0.12, send: 0.15 });
    const glugs: [number, number, number][] = [[180, 420, 0], [140, 320, 0.075], [220, 500, 0.15]];
    for (const [f0, f1, d] of glugs) {
      this.tone(ctx, { type: 'sine', f0, f1, glide: 0.06, when: t + 0.2 + d, dur: 0.085, peak: 0.09, attack: 0.006, pan: rand(-0.2, 0.2), send: 0.22 });
    }

    // Rising golden coin-like shimmer (D major arpeggio swelling upward).
    const coins: [number, number, number][] = [[1174.66, 0.4, -0.26], [1479.98, 0.52, 0.26], [1760, 0.64, -0.14], [2349.32, 0.78, 0.16], [2959.96, 0.92, 0]];
    for (const [f, d, pan] of coins) {
      this.tone(ctx, { type: 'sine', f0: f, when: t + d, dur: 0.42, peak: 0.075, attack: 0.003, pan, send: 0.45 });
      this.tone(ctx, { type: 'triangle', f0: f * 2, when: t + d, dur: 0.2, peak: 0.024, attack: 0.002, pan: -pan, send: 0.4 });
      this.tone(ctx, { type: 'triangle', f0: f * 0.5, when: t + d, dur: 0.3, peak: 0.03, attack: 0.004, pan, send: 0.3 });
    }
    this.tone(ctx, { type: 'sine', f0: 880, f1: 2640, glide: 0.75, when: t + 0.36, dur: 0.8, peak: 0.04, attack: 0.2, send: 0.45, pan: 0.08 });
    this.noise(ctx, { when: t + 0.4, dur: 0.85, peak: 0.035, attack: 0.3, filter: { type: 'bandpass', freq: 4200, end: 7400, q: 1.4 }, send: 0.42 });
    this.noise(ctx, { when: t + 0.42, dur: 0.03, peak: 0.05, attack: 0.001, filter: { type: 'highpass', freq: 5200, q: 0.7 }, pan: 0.2, send: 0.3 });
  }

  /** Umbral Veil: airy night-shroud sweep, glassy silver shimmer and a soft sub drop (cool, mysterious). */
  playVeilCast(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('veil', 300, 1800)) return;
    const t = ctx.currentTime;
    // Shroud sweep: airy band-passed breath gliding up and then settling like falling silk.
    this.noise(ctx, { when: t, dur: 0.7, peak: 0.14, attack: 0.18, filter: { type: 'bandpass', freq: 260, end: 2500, q: 1 }, pan: -0.3, send: 0.38 });
    this.noise(ctx, { when: t + 0.34, dur: 0.95, peak: 0.1, attack: 0.22, filter: { type: 'bandpass', freq: 2500, end: 420, q: 1.1 }, pan: 0.26, send: 0.42 });
    this.noise(ctx, { when: t, dur: 1.35, peak: 0.1, attack: 0.25, filter: { type: 'lowpass', freq: 520, end: 180, q: 0.8 }, send: 0.25 });
    this.noise(ctx, { when: t + 0.1, dur: 0.95, peak: 0.024, attack: 0.3, filter: { type: 'highpass', freq: 5000, q: 0.6 }, send: 0.4, pan: 0.1 });
    // Cool gliding pad voices (E4 sinks toward D4 under a soft A4→G#4 sigh).
    this.tone(ctx, { type: 'triangle', f0: 349.23, f1: 329.63, glide: 1.0, when: t + 0.04, dur: 1.15, peak: 0.045, attack: 0.2, send: 0.45, pan: -0.22 });
    this.tone(ctx, { type: 'sine', f0: 523.25, f1: 493.88, glide: 1.0, when: t + 0.08, dur: 1.15, peak: 0.032, attack: 0.25, send: 0.45, pan: 0.22 });
    this.tone(ctx, { type: 'sine', f0: 880, f1: 784, glide: 0.9, when: t + 0.12, dur: 1.0, peak: 0.018, attack: 0.3, send: 0.5, pan: 0 });
    // Glassy silver shimmer: high inharmonic bell sparkles drifting through the stereo field.
    const sparkles: [number, number, number, number][] = [
      [1760, 0.1, 0.95, -0.42], [2093, 0.2, 0.9, 0.38], [2349.32, 0.3, 0.85, -0.26], [2637.02, 0.42, 0.8, 0.3],
      [3135.96, 0.56, 0.75, -0.14], [3520, 0.7, 0.7, 0.18], [4186.01, 0.86, 0.65, 0],
    ];
    for (const [f, d, dur, pan] of sparkles) {
      this.tone(ctx, { type: 'sine', f0: f, when: t + d, dur, peak: 0.04, attack: 0.006, pan, send: 0.55 });
      this.tone(ctx, { type: 'triangle', f0: f * 2.76, when: t + d, dur: dur * 0.35, peak: 0.012, attack: 0.004, pan: -pan, send: 0.5 });
    }
    this.tone(ctx, { type: 'sine', f0: 1568, f1: 3136, glide: 0.8, when: t + 0.18, dur: 0.85, peak: 0.024, attack: 0.22, send: 0.5, pan: 0.1 });
    // Soft sub drop.
    this.tone(ctx, { type: 'sine', f0: 140, f1: 46, glide: 0.8, when: t + 0.04, dur: 0.9, peak: 0.24, attack: 0.05, send: 0.15 });
    this.tone(ctx, { type: 'triangle', f0: 96, f1: 48, when: t + 0.04, dur: 0.7, peak: 0.1, attack: 0.08, send: 0.1 });
  }

  /** Crusader Marshal arrival: bold three-note brass challenge call (A–C–E) punctuated by metallic hammer clangs. */
  playMinibossSpawn(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('miniboss', 350, 2200)) return;
    const t = ctx.currentTime;
    // Three-note martial brass call.
    this.brassBlat(ctx, [[110, 0.5], [164.81, 0.34], [220, 0.26]], t, 0.34, 0.26, 1250, 0.04, 0.35);
    this.brassBlat(ctx, [[130.81, 0.48], [196, 0.34], [261.63, 0.26]], t + 0.36, 0.34, 0.22, 1400, 0.035, 0.35);
    this.brassBlat(ctx, [[164.81, 0.46], [246.94, 0.32], [329.63, 0.26], [82.41, 0.3]], t + 0.78, 0.66, 0.3, 1500, 0.04, 0.38);
    // Warm low support under the call.
    this.tone(ctx, { type: 'sine', f0: 82.41, when: t, dur: 0.34, peak: 0.12, attack: 0.03, send: 0.15 });
    this.tone(ctx, { type: 'sine', f0: 65.41, when: t + 0.78, dur: 0.7, peak: 0.16, attack: 0.03, send: 0.15 });
    // Metallic hammer clangs (steel-plate inharmonic partials) + low body thump + grit.
    const clangs: [number, number][] = [[t + 0.02, 1], [t + 0.78, 1.15], [t + 1.28, 0.55]];
    const ratios = [1, 2.76, 5.4, 8.93];
    const amps = [0.11, 0.075, 0.045, 0.026];
    const durs = [0.55, 0.36, 0.22, 0.14];
    for (const [at, scale] of clangs) {
      for (let i = 0; i < ratios.length; i++) {
        this.tone(ctx, {
          type: i % 2 === 0 ? 'triangle' : 'sine', f0: 430 * ratios[i], when: at, dur: durs[i], peak: amps[i] * scale, attack: 0.002,
          pan: i % 2 === 0 ? -0.2 : 0.2, send: 0.42,
        });
      }
      this.tone(ctx, { type: 'sine', f0: 138, f1: 48, when: at, dur: 0.2, peak: 0.3 * scale, attack: 0.003, send: 0.12 });
      this.noise(ctx, { when: at, dur: 0.055, peak: 0.11 * scale, attack: 0.001, filter: { type: 'highpass', freq: 3200, q: 0.7 }, send: 0.3, pan: 0.06 });
      this.noise(ctx, { when: at, dur: 0.18, peak: 0.07 * scale, attack: 0.003, filter: { type: 'bandpass', freq: 520, end: 220, q: 1.2 }, send: 0.25, pan: -0.06 });
    }
    for (const at of [t + 0.02, t + 0.78]) {
      this.tone(ctx, { type: 'sine', f0: 96, f1: 50, when: at, dur: 0.35, peak: 0.28, attack: 0.004, send: 0.14 });
    }
    this.noise(ctx, { when: t + 0.02, dur: 0.5, peak: 0.045, attack: 0.12, filter: { type: 'bandpass', freq: 320, end: 240, q: 0.8 }, send: 0.3 });
  }

  /** Seraph DAYBREAK enrage: angelic choir-like shriek + fire burst + low brass swell (dramatic, frightening). */
  playEnrage(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('enrage', 350, 2500)) return;
    const t = ctx.currentTime;
    // ---- Angelic choir shriek: voices soaring upward through a bright "ah" formant ----
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 1.1;
    lp.frequency.setValueAtTime(1100, t);
    lp.frequency.exponentialRampToValueAtTime(3600, t + 0.34);
    lp.frequency.exponentialRampToValueAtTime(1700, t + 1.25);
    const g = ctx.createGain();
    this.applyEnv(g, t, 0.4, 0.12, 0.42, 1.3);
    lp.connect(g);
    this.route(ctx, g, this.sfxBus!, 0, 0.5);
    const formant = ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.frequency.value = 1250;
    formant.Q.value = 1.3;
    const formantGain = ctx.createGain();
    formantGain.gain.value = 0.7;
    lp.connect(formant);
    formant.connect(formantGain);
    formantGain.connect(g);
    const shriek: [number, number, number][] = [[659.25, 987.77, 0.34], [783.99, 1174.66, 0.3], [880, 1318.51, 0.3], [1046.5, 1567.98, 0.24]];
    for (let i = 0; i < shriek.length; i++) {
      const [f0, f1, amp] = shriek[i];
      for (const det of [-11, 11]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(f0, t);
        o.frequency.exponentialRampToValueAtTime(f1, t + 0.85);
        o.detune.value = det + (i % 2 === 0 ? -2 : 2);
        const og = ctx.createGain();
        og.gain.value = amp * 0.5;
        o.connect(og);
        const p = ctx.createStereoPanner();
        p.pan.value = det < 0 ? -0.35 : 0.35;
        og.connect(p);
        p.connect(lp);
        o.start(t);
        o.stop(t + 1.36);
      }
      // Pure octave halo per voice.
      this.tone(ctx, {
        type: 'sine', f0: f0 * 2, f1: f1 * 2, glide: 0.8, when: t + 0.04, dur: 1.1, peak: amp * 0.16, attack: 0.16,
        send: 0.55, pan: i % 2 === 0 ? 0.3 : -0.3,
      });
    }
    this.noise(ctx, { when: t, dur: 1.2, peak: 0.06, attack: 0.16, filter: { type: 'bandpass', freq: 1800, end: 3800, q: 1.2 }, send: 0.5, pan: 0.15 });
    this.tone(ctx, { type: 'sine', f0: 2093, f1: 3136, glide: 0.28, when: t + 0.1, dur: 0.42, peak: 0.035, attack: 0.04, send: 0.5, pan: 0.22 });

    // ---- Low brass swell underneath (A1 + E2 + Bb2: open fifth with a menacing tritone-ish rub) ----
    this.brassBlat(ctx, [[55, 0.55], [82.41, 0.4], [116.54, 0.24]], t, 2.0, 0.34, 950, 0.4, 0.38, 0.24);
    this.tone(ctx, { type: 'sine', f0: 55, f1: 41.2, glide: 1.4, when: t, dur: 1.8, peak: 0.25, attack: 0.3, send: 0.1 });

    // ---- DAYBREAK fire burst erupting halfway through the shriek ----
    const fb = t + 0.55;
    this.tone(ctx, { type: 'sine', f0: 120, f1: 36, glide: 0.6, when: fb, dur: 0.7, peak: 0.45, attack: 0.006, send: 0.12 });
    this.tone(ctx, { type: 'sawtooth', f0: 180, f1: 45, glide: 0.45, when: fb, dur: 0.5, peak: 0.14, attack: 0.004, filter: { type: 'lowpass', freq: 700, end: 100, q: 2 }, send: 0.2, pan: -0.1 });
    this.noise(ctx, { when: fb - 0.12, dur: 0.37, peak: 0.12, attack: 0.1, filter: { type: 'bandpass', freq: 500, end: 3000, q: 1.1 }, send: 0.3, pan: 0.08 });
    this.noise(ctx, { when: fb, dur: 0.8, peak: 0.32, attack: 0.012, filter: { type: 'lowpass', freq: 2600, end: 160, q: 0.8 }, send: 0.3 });
    this.noise(ctx, { when: fb + 0.02, dur: 0.6, peak: 0.18, attack: 0.05, filter: { type: 'bandpass', freq: 900, end: 300, q: 0.9 }, send: 0.25, pan: -0.15 });
    for (let i = 0; i < 6; i++) {
      this.noise(ctx, {
        when: fb + 0.08 + i * 0.09 + Math.random() * 0.05, dur: 0.04 + Math.random() * 0.03, peak: 0.06 + Math.random() * 0.04, attack: 0.001,
        filter: { type: 'bandpass', freq: 1600 + Math.random() * 1600, q: 2 }, pan: rand(-0.5, 0.5), send: 0.25,
      });
    }
    this.noise(ctx, { when: fb + 0.1, dur: 1.1, peak: 0.04, attack: 0.1, filter: { type: 'highpass', freq: 3200, end: 1400, q: 0.7 }, send: 0.35, pan: 0.12 });
  }

  /** Seraph summon pulse: ethereal bell toll, reversed swell into a bright holy spawn pulse (E major bloom). */
  playSummon(): void {
    const ctx = this.live();
    if (!ctx || !this.gate('summon', 200, 1500)) return;
    const t = ctx.currentTime;
    const pulse = t + 0.5;
    // ---- Ethereal bell toll (E5 / B5 / E6 partial stack, soft attacks) ----
    this.tone(ctx, { type: 'sine', f0: 329.63, when: t, dur: 1.6, peak: 0.06, attack: 0.012, send: 0.55, pan: -0.15 });
    const bell: [number, number, number, number][] = [[659.25, 0, 0.06, -0.26], [987.77, 0.03, 0.05, 0.26], [1318.51, 0.06, 0.04, 0]];
    for (const [f, d, peak, pan] of bell) {
      this.tone(ctx, { type: 'sine', f0: f, when: t + d, dur: 1.5, peak, attack: 0.008, send: 0.6, pan });
      this.tone(ctx, { type: 'sine', f0: f * 2.01, when: t + d, dur: 0.85, peak: peak * 0.32, attack: 0.006, send: 0.6, pan: -pan });
      this.tone(ctx, { type: 'triangle', f0: f * 2.99, when: t + d, dur: 0.45, peak: peak * 0.14, attack: 0.004, send: 0.55, pan });
    }
    // ---- Reversed swell: linear rise that cuts right into the pulse ----
    this.noise(ctx, { when: t + 0.04, dur: 0.47, peak: 0.14, attack: 0.44, filter: { type: 'bandpass', freq: 600, end: 3400, q: 1.1 }, send: 0.42, pan: -0.1 });
    this.noise(ctx, { when: t + 0.05, dur: 0.46, peak: 0.05, attack: 0.42, filter: { type: 'highpass', freq: 3000, end: 6500, q: 0.7 }, send: 0.4, pan: 0.12 });
    this.tone(ctx, { type: 'sine', f0: 440, f1: 1760, glide: 0.46, when: t + 0.02, dur: 0.48, peak: 0.07, attack: 0.44, send: 0.42 });
    this.tone(ctx, { type: 'sawtooth', f0: 220, f1: 880, glide: 0.46, when: t + 0.02, dur: 0.47, peak: 0.05, attack: 0.42, filter: { type: 'bandpass', freq: 1200, q: 1.6 }, send: 0.35, pan: -0.1 });
    this.tone(ctx, { type: 'triangle', f0: 659.25, f1: 1318.51, glide: 0.44, when: t + 0.02, dur: 0.47, peak: 0.04, attack: 0.4, send: 0.4, pan: 0.15 });

    // ---- Bright spawn pulse: glassy E-major bloom + soft thump + low choir "ah" ----
    const bloom: [number, number, number, number, number][] = [
      [1318.51, 0, 0.9, 0.085, -0.28], [1661.22, 0.012, 0.85, 0.07, 0.28], [1975.53, 0.024, 0.8, 0.06, -0.16], [2637.02, 0.036, 0.7, 0.045, 0.18], [3322.44, 0.05, 0.6, 0.03, 0],
    ];
    for (const [f, d, dur, peak, pan] of bloom) {
      this.tone(ctx, { type: 'sine', f0: f, when: pulse + d, dur, peak, attack: 0.004, send: 0.55, pan });
      this.tone(ctx, { type: 'triangle', f0: f * 2.01, when: pulse + d, dur: dur * 0.4, peak: peak * 0.28, attack: 0.003, send: 0.5, pan: -pan });
    }
    this.tone(ctx, { type: 'sine', f0: 1318.51, f1: 2637.02, glide: 0.28, when: pulse + 0.02, dur: 0.32, peak: 0.04, attack: 0.01, send: 0.5, pan: 0.08 });
    this.tone(ctx, { type: 'triangle', f0: 3951.07, when: pulse + 0.08, dur: 0.3, peak: 0.02, attack: 0.004, send: 0.55, pan: -0.15 });
    this.tone(ctx, { type: 'sine', f0: 180, f1: 70, when: pulse, dur: 0.2, peak: 0.2, attack: 0.004, send: 0.12 });
    this.tone(ctx, { type: 'triangle', f0: 360, f1: 140, when: pulse, dur: 0.1, peak: 0.06, attack: 0.003, send: 0.15 });
    this.noise(ctx, { when: pulse, dur: 0.3, peak: 0.05, attack: 0.005, filter: { type: 'highpass', freq: 5000, end: 2600, q: 0.7 }, send: 0.45, pan: 0.1 });
    this.noise(ctx, { when: pulse, dur: 0.35, peak: 0.06, attack: 0.01, filter: { type: 'bandpass', freq: 2400, end: 900, q: 1.1 }, send: 0.3, pan: -0.1 });
    const choir: [number, number, number][] = [[164.81, -0.2, 0.032], [246.94, 0.2, 0.028], [329.63, 0, 0.026]];
    for (const [f, pan, peak] of choir) {
      this.tone(ctx, { type: 'sine', f0: f, when: pulse, dur: 0.85, peak, attack: 0.06, send: 0.5, pan });
      this.tone(ctx, { type: 'triangle', f0: f * 2, when: pulse, dur: 0.6, peak: peak * 0.35, attack: 0.06, send: 0.5, pan: -pan });
    }
  }

  /* ================================================================ */
  /* Adaptive procedural music                                        */
  /* ================================================================ */

  /** Persistent dark ambient drone + soft wind feeding the always-on drone layer. */
  private buildDrone(ctx: AudioContext): void {
    const layer = this.layers[L_DRONE];
    if (!layer) return;
    const now = ctx.currentTime;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 360;
    lp.Q.value = 2.2;
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.045;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 170;
    lfo.connect(lfoG);
    lfoG.connect(lp.frequency);
    lfo.start(now);
    const pre = ctx.createGain();
    pre.gain.value = 0.11;
    pre.connect(lp);
    lp.connect(layer);
    const voices: [number, OscillatorType, number, number][] = [
      [73.42, 'sawtooth', -7, 0.32], // D2
      [73.42, 'sawtooth', 7, 0.32],
      [110, 'triangle', -4, 0.55], // A2
      [110, 'sawtooth', 5, 0.16],
      [146.83, 'triangle', 2, 0.22], // D3
      [220, 'sine', -3, 0.08], // A3
    ];
    for (const [f, type, det, g] of voices) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.detune.value = det;
      const og = ctx.createGain();
      og.gain.value = g;
      o.connect(og);
      og.connect(pre);
      o.start(now);
    }
    // Soft wind bed.
    const wind = ctx.createBufferSource();
    wind.buffer = this.noiseBuffer!;
    wind.loop = true;
    wind.start(now, Math.random() * (NOISE_SECONDS - 0.2));
    const wbp = ctx.createBiquadFilter();
    wbp.type = 'bandpass';
    wbp.frequency.value = 520;
    wbp.Q.value = 0.7;
    const wl = ctx.createOscillator();
    wl.type = 'sine';
    wl.frequency.value = 0.06;
    const wlg = ctx.createGain();
    wlg.gain.value = 240;
    wl.connect(wlg);
    wlg.connect(wbp.frequency);
    wl.start(now);
    const wg = ctx.createGain();
    wg.gain.value = 0.14;
    const wam = ctx.createOscillator();
    wam.type = 'sine';
    wam.frequency.value = 0.09;
    const wamg = ctx.createGain();
    wamg.gain.value = 0.045;
    wam.connect(wamg);
    wamg.connect(wg.gain);
    wam.start(now);
    wind.connect(wbp);
    wbp.connect(wg);
    wg.connect(layer);
  }

  private layerOn(bit: number): boolean {
    return (this.layerMask & bit) !== 0;
  }

  private layerTargets(): number[] {
    const L = LAYER_BASE;
    const out = new Array<number>(LAYER_COUNT).fill(0);
    const mode = this.musicMode;
    if (!mode) return out;
    if (mode === 'title') {
      out[L_DRONE] = L[L_DRONE];
      out[L_ARP] = L[L_ARP];
      out[L_PAD] = L[L_PAD] * 0.92;
      out[L_HIGH] = L[L_HIGH];
    } else if (mode === 'victory') {
      out[L_DRONE] = L[L_DRONE] * 0.8;
      out[L_ARP] = L[L_ARP];
      out[L_PAD] = L[L_PAD];
      out[L_WAR] = L[L_WAR] * 0.5;
      out[L_HIGH] = L[L_HIGH];
      out[L_BRASS] = L[L_BRASS] * 0.55;
    } else if (mode === 'defeat') {
      out[L_DRONE] = L[L_DRONE] * 0.9;
      out[L_BASS] = L[L_BASS] * 0.6;
      out[L_PAD] = L[L_PAD] * 0.65;
      out[L_BRASS] = L[L_BRASS] * 0.65;
    } else {
      out[L_DRONE] = L[L_DRONE];
      if (this.layerOn(M_BASS)) out[L_BASS] = L[L_BASS];
      if (this.layerOn(M_ARP)) out[L_ARP] = L[L_ARP];
      if (this.layerOn(M_PAD)) out[L_PAD] = L[L_PAD];
      if (this.layerOn(M_PERC)) out[L_PERC] = L[L_PERC];
      if (this.layerOn(M_WAR)) out[L_WAR] = L[L_WAR];
      if (this.layerOn(M_HIGH)) out[L_HIGH] = L[L_HIGH];
      if (this.layerOn(M_BRASS)) out[L_BRASS] = L[L_BRASS];
      if (this.layerOn(M_BOSS)) out[L_BOSS] = L[L_BOSS];
      if (this.layerOn(M_SERAPH)) out[L_SERAPH] = L[L_SERAPH];
    }
    return out;
  }

  /** Smoothly ramps every layer gain node to its target for the current mode / intensity / stage / boss state. */
  private applyLayerGains(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const targets = this.layerTargets();
    const now = ctx.currentTime;
    for (let i = 0; i < this.layers.length; i++) {
      const p = this.layers[i].gain;
      p.cancelScheduledValues(now);
      p.setTargetAtTime(targets[i], now, 0.35);
    }
  }

  /** Lookahead scheduler tick: schedules 16th-note steps up to 0.12 s ahead. */
  private musicTick = (): void => {
    const ctx = this.ctx;
    if (!ctx || !this.musicMode || this.musicTimer === null) return;
    if (ctx.state !== 'running') return; // suspended: wait for resume, then resync below
    const now = ctx.currentTime;
    if (this.nextNoteTime < now - 0.05) {
      // Fell behind (tab hidden / context resumed): resync without bursting missed steps.
      this.nextNoteTime = now + 0.06;
      this.stepIndex = 0;
    }
    const ahead = now + LOOKAHEAD;
    let guard = 0;
    while (this.nextNoteTime < ahead && guard++ < 16) {
      this.scheduleStep(this.stepIndex, this.nextNoteTime);
      this.stepIndex++;
      this.nextNoteTime += STEP_DUR;
    }
  };

  private startMusicScheduler(ctx: AudioContext): void {
    this.stepIndex = 0;
    this.nextNoteTime = ctx.currentTime + 0.08;
    if (this.musicTimer === null) {
      this.musicTimer = window.setInterval(this.musicTick, SCHED_INTERVAL_MS);
    }
  }

  /**
   * Switches the procedural score mode. Idempotent: calling it again with the already-playing mode is a no-op
   * (so it is safe to call from state transitions). Safe before unlock — the pending mode starts on unlock.
   */
  startMusic(mode: MusicMode): void {
    if (this.musicMode === mode && this.musicTimer !== null) return;
    this.musicMode = mode;
    this.applyLayerGains();
    const ctx = this.live();
    if (!ctx) return;
    this.startMusicScheduler(ctx);
  }

  /** Extra helper (not pinned): fades the music out and clears the scheduler timer. */
  stopMusic(): void {
    this.musicMode = null;
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    const ctx = this.ctx;
    if (ctx && this.layers.length > 0) {
      const now = ctx.currentTime;
      for (const g of this.layers) {
        g.gain.cancelScheduledValues(now);
        g.gain.setTargetAtTime(0, now, 0.2);
      }
    }
  }

  /**
   * Updates the adaptive battle mix. Cheap enough to call every frame (early-outs when nothing changed).
   * Thresholds (with 0.04 hysteresis): 0.25 bass + bells, 0.5 pad + light percussion, 0.75 war drums + high arp;
   * stage >= 3 adds brass stabs; bossAlive adds urgent low brass ostinato + fast bell motif;
   * seraphAlive (optional 4th arg) adds the apocalyptic Seraph layer on top of everything:
   * a dissonant high choir cluster pad, a double-time (16th-note) low brass ostinato and heavier war drums
   * with cymbal washes. The layer is driven by its own mask bit, so it toggles independently of the boss layer.
   */
  setMusicIntensity(level01: number, stage: number, bossAlive: boolean, seraphAlive?: boolean): void {
    const v = clamp01(Number.isFinite(level01) ? level01 : 0);
    const st = Math.max(1, Math.round(Number.isFinite(stage) ? stage : 1));
    const prev = this.layerMask;
    let mask = 0;
    if (v >= (prev & M_BASS ? 0.21 : 0.25)) mask |= M_BASS;
    if (v >= (prev & M_ARP ? 0.21 : 0.25)) mask |= M_ARP;
    if (v >= (prev & M_PAD ? 0.46 : 0.5)) mask |= M_PAD;
    if (v >= (prev & M_PERC ? 0.46 : 0.5)) mask |= M_PERC;
    if (v >= (prev & M_WAR ? 0.71 : 0.75)) mask |= M_WAR;
    if (v >= (prev & M_HIGH ? 0.71 : 0.75)) mask |= M_HIGH;
    if (st >= 3) mask |= M_BRASS;
    if (bossAlive) mask |= M_BOSS;
    if (seraphAlive === true) mask |= M_SERAPH;
    if (mask === prev) return;
    this.layerMask = mask;
    if (this.musicMode === 'battle') this.applyLayerGains();
  }

  private scheduleStep(step: number, t: number): void {
    const mode = this.musicMode;
    if (mode === 'battle') this.scheduleBattleStep(step, t);
    else if (mode === 'title') this.scheduleTitleStep(step, t);
    else if (mode === 'victory') this.scheduleVictoryStep(step, t);
    else if (mode === 'defeat') this.scheduleDefeatStep(step, t);
  }

  /* ---- music voices ---- */

  /** Pulsing saw + sine sub bass note. */
  private mBassNote(t: number, midi: number, dur: number, peak: number, cutoff = 300): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const bus = this.layers[L_BASS];
    if (!bus) return;
    const f = mtof(midi);
    this.tone(ctx, { bus, type: 'sawtooth', f0: f, when: t, dur, peak: peak * 0.75, attack: 0.006, filter: { type: 'lowpass', freq: cutoff, end: Math.max(90, cutoff * 0.45), q: 2.4 } });
    this.tone(ctx, { bus, type: 'sine', f0: f, when: t, dur: dur * 0.95, peak, attack: 0.008 });
    this.tone(ctx, { bus, type: 'triangle', f0: f * 2, when: t, dur: Math.min(dur * 0.7, 0.18), peak: peak * 0.18, attack: 0.006 });
  }

  /** Soft bell / metallic bell voice routed into a layer. */
  private mBell(layer: number, t: number, midi: number, dur: number, peak: number, pan: number, metallic = false): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const bus = this.layers[layer];
    if (!bus) return;
    const f = mtof(midi);
    this.tone(ctx, { bus, type: 'sine', f0: f, when: t, dur, peak, attack: 0.004, pan });
    this.tone(ctx, { bus, type: 'sine', f0: f * 2, when: t, dur: dur * 0.55, peak: peak * (metallic ? 0.42 : 0.28), attack: 0.003, pan: -pan });
    this.tone(ctx, { bus, type: metallic ? 'triangle' : 'sine', f0: f * (metallic ? 2.76 : 3.0), when: t, dur: dur * 0.34, peak: peak * (metallic ? 0.26 : 0.12), attack: 0.002, pan });
  }

  /** Sparse music-box note (title screen). */
  private mMusicBox(t: number, midi: number, peak: number, pan: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const bus = this.layers[L_ARP];
    if (!bus) return;
    const f = mtof(midi);
    this.tone(ctx, { bus, type: 'sine', f0: f, when: t, dur: 0.9, peak, attack: 0.002, pan });
    this.tone(ctx, { bus, type: 'sine', f0: f * 2, when: t, dur: 0.5, peak: peak * 0.34, attack: 0.002, pan: -pan });
    this.tone(ctx, { bus, type: 'sine', f0: f * 3, when: t, dur: 0.26, peak: peak * 0.14, attack: 0.002, pan });
    this.tone(ctx, { bus, type: 'triangle', f0: f * 4.04, when: t, dur: 0.12, peak: peak * 0.09, attack: 0.001, pan: -pan });
  }

  /** Sustained detuned-saw + triangle chord pad with a slowly opening low-pass. */
  private mPadChord(t: number, midis: number[], dur: number, peak: number, bright: number, attack: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const bus = this.layers[L_PAD];
    if (!bus) return;
    const release = Math.min(1.9, dur * 0.35);
    const hold = Math.max(0, dur - attack - release);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.8;
    lp.frequency.setValueAtTime(Math.max(120, bright * 0.5), t);
    lp.frequency.linearRampToValueAtTime(bright, t + attack + 0.7);
    lp.frequency.linearRampToValueAtTime(Math.max(150, bright * 0.55), t + dur);
    const g = ctx.createGain();
    this.applyEnv(g, t, peak, attack, hold, dur);
    lp.connect(g);
    g.connect(bus);
    const per = 1 / (midis.length * 2);
    for (const m of midis) {
      const f = mtof(m);
      for (const det of [-7, 7]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        o.detune.value = det;
        const og = ctx.createGain();
        og.gain.value = per;
        o.connect(og);
        og.connect(lp);
        o.start(t);
        o.stop(t + dur + 0.06);
      }
      const tri = ctx.createOscillator();
      tri.type = 'triangle';
      tri.frequency.value = f;
      const tg = ctx.createGain();
      tg.gain.value = per * 0.9;
      tri.connect(tg);
      tg.connect(lp);
      tri.start(t);
      tri.stop(t + dur + 0.06);
    }
  }

  /** Brass-like saw stab: filter "blat" envelope (dark → bright → dark) + quick swell. Routed into `layer`. */
  private mBrassStab(t: number, midis: number[], dur: number, peak: number, bright: number, layer: number = L_BRASS, attack = 0.022): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const bus = this.layers[layer];
    if (!bus) return;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 1.6;
    lp.frequency.setValueAtTime(Math.max(60, bright * 0.22), t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(80, bright), t + Math.min(dur * 0.5, attack + 0.09));
    lp.frequency.exponentialRampToValueAtTime(Math.max(60, bright * 0.3), t + dur);
    const hold = Math.max(0, dur * 0.25);
    const g = ctx.createGain();
    this.applyEnv(g, t, peak, attack, hold, dur);
    lp.connect(g);
    g.connect(bus);
    const per = 1 / (midis.length * 2);
    for (const m of midis) {
      const f = mtof(m);
      for (const det of [-6, 6]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        o.detune.value = det;
        const og = ctx.createGain();
        og.gain.value = per;
        o.connect(og);
        og.connect(lp);
        o.start(t);
        o.stop(t + dur + 0.06);
      }
    }
  }

  /** Taiko / tom thump. */
  private mTaiko(layer: number, t: number, f0: number, peak: number, pan: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const bus = this.layers[layer];
    if (!bus) return;
    this.tone(ctx, { bus, type: 'sine', f0, f1: f0 * 0.52, when: t, dur: 0.3, peak, attack: 0.004, pan });
    this.tone(ctx, { bus, type: 'triangle', f0: f0 * 1.5, f1: f0 * 0.8, when: t, dur: 0.1, peak: peak * 0.3, attack: 0.003, pan: -pan, filter: { type: 'lowpass', freq: 380, q: 0.9 } });
    this.noise(ctx, { bus, when: t, dur: 0.08, peak: peak * 0.28, attack: 0.002, filter: { type: 'bandpass', freq: 190, end: 90, q: 0.9 }, pan });
  }

  /** Shaker tick. */
  private mShaker(layer: number, t: number, peak: number, pan: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const bus = this.layers[layer];
    if (!bus) return;
    this.noise(ctx, { bus, when: t, dur: 0.055, peak, attack: 0.008, filter: { type: 'bandpass', freq: 6200, q: 1.3 }, pan });
    this.noise(ctx, { bus, when: t, dur: 0.03, peak: peak * 0.5, attack: 0.003, filter: { type: 'highpass', freq: 5200, q: 0.7 }, pan });
  }

  /* ---- battle mode: 16th-step sequencer ---- */

  private scheduleBattleStep(step: number, t: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const s = step % 16;
    const bar = Math.floor(step / 16);
    const chord = CHORDS[Math.floor(bar / 2) % CHORDS.length];
    const odd = bar % 2 === 1;

    // (b) pulsing bass ostinato — 8th notes.
    if (this.layerOn(M_BASS) && s % 2 === 0) {
      const idx = s / 2;
      const pat = odd ? [0, 0, 12, 7, 0, 12, 7, 12] : [0, 0, 12, 0, 7, 0, 12, 10];
      const accent = s === 0 || s === 8 ? 1 : s === 4 || s === 12 ? 0.85 : 0.68;
      this.mBassNote(t, chord.root + pat[idx], 0.24, 0.34 * accent, 300);
    }

    // (b) soft arpeggio bells — 8th notes (thinned to quarter-note pulse once the high 16th arp takes over).
    if (this.layerOn(M_ARP) && s % 2 === 0) {
      const idx = s / 2;
      if (!this.layerOn(M_HIGH) || idx % 2 === 0) {
        const bell = [chord.tones[2] + 12, chord.tones[3] + 12, chord.tones[4] + 12];
        const pat = odd ? [2, 1, 0, 1, 2, 0, 1, 0] : [0, 1, 2, 1, 0, 2, 1, 2];
        this.mBell(L_ARP, t, bell[pat[idx]], 0.46, this.layerOn(M_HIGH) ? 0.08 : 0.09, idx % 2 === 0 ? -0.32 : 0.32);
      }
    }

    // (c) gothic pad chords on chord changes (every 2 bars) + long root swell underneath.
    if (this.layerOn(M_PAD) && s === 0 && bar % 2 === 0) {
      this.mPadChord(t, chord.tones, 5.25, 0.55, this.layerOn(M_WAR) ? 860 : 700, 1.15);
      if (this.layerOn(M_BASS)) this.mBassNote(t, chord.root, 4.4, 0.2, 150);
    }

    // (c) light percussion: soft taiko thump + shaker ticks. (d) war drums are layered on top.
    if (this.layerOn(M_PERC)) {
      if (s === 0) this.mTaiko(L_PERC, t, 92, 0.42, -0.1);
      else if (s === 8) this.mTaiko(L_PERC, t, 84, 0.32, 0.1);
      else if (odd && s === 11) this.mTaiko(L_PERC, t, 108, 0.16, 0.18);
      if (s % 2 === 0) this.mShaker(L_PERC, t, s % 4 === 2 ? 0.075 : 0.05, (s / 2) % 2 === 0 ? -0.25 : 0.25);
      else if (s % 4 === 3) this.mShaker(L_PERC, t, 0.035, 0.2);
    }

    // (d) driving war drums / toms at intensity >= 0.75.
    if (this.layerOn(M_WAR)) {
      if (s === 0) {
        this.mTaiko(L_WAR, t, 76, 0.4, -0.05);
        this.mTaiko(L_WAR, t + 0.012, 104, 0.2, 0.2);
      } else if (s === 4) {
        this.mTaiko(L_WAR, t, 88, 0.3, 0.15);
        this.noise(ctx, { bus: this.layers[L_WAR], when: t, dur: 0.09, peak: 0.11, attack: 0.002, filter: { type: 'bandpass', freq: 1500, end: 1100, q: 0.8 }, pan: 0.05 });
      } else if (s === 12) {
        this.mTaiko(L_WAR, t, 88, 0.3, -0.15);
        this.noise(ctx, { bus: this.layers[L_WAR], when: t, dur: 0.09, peak: 0.11, attack: 0.002, filter: { type: 'bandpass', freq: 1500, end: 1100, q: 0.8 }, pan: -0.05 });
      } else if (s === 8) {
        this.mTaiko(L_WAR, t, 72, 0.36, 0);
        this.mTaiko(L_WAR, t + 0.024, 98, 0.16, 0.22);
      } else if (s === 6 || s === 10) {
        this.mTaiko(L_WAR, t, 122, 0.13, 0.18);
      } else if (s === 14) {
        this.mTaiko(L_WAR, t, 116, 0.2, -0.2);
      } else if (s === 15) {
        this.mTaiko(L_WAR, t, 132, 0.2, 0.25);
      }
    }

    // (d) higher 16th arpeggio at intensity >= 0.75.
    if (this.layerOn(M_HIGH)) {
      const hi = [chord.tones[2] + 24, chord.tones[3] + 24, chord.tones[4] + 24, chord.tones[2] + 24 + 12];
      const pat = [0, 1, 2, 1, 0, 2, 1, 2, 0, 1, 2, 3, 2, 1, 2, 1];
      const dir = s % 4 < 2 ? 1 : -1;
      this.mBell(L_HIGH, t, hi[pat[s]], 0.2, 0.05 * VEL16[s], (s % 2 === 0 ? -0.45 : 0.45) * dir, true);
    }

    // (e) deeper brass-like saw stabs on chord changes at stage >= 3.
    if (this.layerOn(M_BRASS) && s === 0 && bar % 2 === 0) {
      this.mBrassStab(t, [chord.tones[0], chord.tones[1], chord.tones[2]], 0.95, 0.5, 1150);
      // Echo stab four 8ths later (1.25 s).
      this.mBrassStab(t + 1.25, [chord.tones[1], chord.tones[2]], 0.32, 0.32, 1300, L_BRASS, 0.02);
    } else if (this.layerOn(M_BRASS) && s === 6 && odd) {
      this.mBrassStab(t, [chord.tones[1], chord.tones[2], chord.tones[3]], 0.4, 0.34, 1350);
    }

    // (f) boss alive: urgent low brass 8th ostinato + faster metallic bell motif.
    if (this.layerOn(M_BOSS)) {
      if (s % 2 === 0) {
        const pat = odd ? [0, 12, 8, 7, 0, 12, 15, 12] : [0, 0, 3, 0, 7, 0, 8, 7];
        const accent = s === 0 ? 1.2 : s === 8 ? 1.0 : 0.8;
        const midi = chord.root + 12 + pat[s / 2];
        this.mBrassStab(t, [midi], 0.2, 0.34 * accent, 640, L_BOSS, 0.012);
        this.tone(ctx, { bus: this.layers[L_BOSS], type: 'sine', f0: mtof(midi - 12), when: t, dur: 0.22, peak: 0.13, attack: 0.008 });
      }
      const motifSteps = [0, 3, 6, 8, 11, 14];
      const mIdx = motifSteps.indexOf(s);
      if (mIdx >= 0) {
        const motif = [
          chord.tones[3] + 24, chord.tones[4] + 24, chord.tones[2] + 24,
          chord.tones[4] + 24, chord.tones[3] + 24, chord.tones[2] + 24,
        ];
        this.mBell(L_BOSS, t, motif[mIdx], 0.2, 0.075, mIdx % 2 === 0 ? -0.4 : 0.4, true);
      }
    }

    // (g) Seraph alive: apocalyptic layer on top of everything — dissonant high choir cluster,
    // urgent double-time low brass ostinato and heavier war drums.
    if (this.layerOn(M_SERAPH)) this.scheduleSeraphStep(s, bar, chord, t);
  }

  /** Ethereal choir-like cluster pad (into the Seraph layer): detuned sine pairs + octave triangle through a vowel-ish filter. */
  private mChoirPad(t: number, midis: number[], dur: number, peak: number, attack: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const bus = this.layers[L_SERAPH];
    if (!bus) return;
    const release = Math.min(1.8, dur * 0.4);
    const hold = Math.max(0, dur - attack - release);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.7;
    lp.frequency.setValueAtTime(900, t);
    lp.frequency.linearRampToValueAtTime(2600, t + attack + 0.8);
    lp.frequency.linearRampToValueAtTime(1100, t + dur);
    // Formant bump for a breathy "ah" colour.
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1250;
    bp.Q.value = 1.1;
    const bpGain = ctx.createGain();
    bpGain.gain.value = 0.55;
    const g = ctx.createGain();
    this.applyEnv(g, t, peak, attack, hold, dur);
    lp.connect(g);
    lp.connect(bp);
    bp.connect(bpGain);
    bpGain.connect(g);
    g.connect(bus);
    const per = 1 / (midis.length * 3);
    for (const m of midis) {
      const f = mtof(m);
      for (const det of [-9, 9]) {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = f;
        o.detune.value = det;
        const og = ctx.createGain();
        og.gain.value = per;
        o.connect(og);
        og.connect(lp);
        o.start(t);
        o.stop(t + dur + 0.06);
      }
      const tri = ctx.createOscillator();
      tri.type = 'triangle';
      tri.frequency.value = f * 2;
      tri.detune.value = 4;
      const tg = ctx.createGain();
      tg.gain.value = per * 0.35;
      tri.connect(tg);
      tg.connect(lp);
      tri.start(t);
      tri.stop(t + dur + 0.06);
    }
  }

  /** Seraph layer sequencer: choir cluster + cymbal wash on chord changes, 16th-note low brass ostinato, heavy war drums. */
  private scheduleSeraphStep(s: number, bar: number, chord: ChordDef, t: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const bus = this.layers[L_SERAPH];
    if (!bus) return;
    const odd = bar % 2 === 1;

    // Dissonant choir-like high cluster on each chord change (2 bars): minor-2nd clash under an octave pedal.
    if (s === 0 && bar % 2 === 0) {
      const cluster = [chord.tones[2] + 24, chord.tones[3] + 24, chord.tones[3] + 25, chord.tones[4] + 24, chord.tones[2] + 36];
      this.mChoirPad(t, cluster, 5.1, 0.62, 0.65);
      // Cymbal-like washes marking the apocalyptic downbeat.
      this.noise(ctx, { bus, when: t, dur: 1.7, peak: 0.16, attack: 0.015, filter: { type: 'highpass', freq: 3400, end: 2400, q: 0.7 }, pan: 0.15 });
      this.noise(ctx, { bus, when: t, dur: 1.1, peak: 0.09, attack: 0.01, filter: { type: 'bandpass', freq: 5200, end: 3800, q: 1.4 }, pan: -0.2 });
    }

    // Urgent double-time (16th-note) low brass ostinato.
    const pat = odd ? [0, 0, 3, 0, 0, 3, 0, 8, 0, 0, 3, 0, 7, 7, 8, 12] : [0, 0, 3, 0, 0, 0, 3, 0, 0, 0, 3, 0, 7, 8, 7, 3];
    const accent = s % 4 === 0 ? 1.15 : s % 2 === 0 ? 0.85 : 0.62;
    const midi = chord.root + 12 + pat[s];
    this.mBrassStab(t, [midi], 0.115, 0.3 * accent, 720, L_SERAPH, 0.008);
    if (s % 4 === 0) {
      this.tone(ctx, { bus, type: 'sine', f0: mtof(midi - 12), when: t, dur: 0.16, peak: 0.16, attack: 0.006 });
    }

    // Heavier war drums: big taiko downbeats, flams, driving toms, fill at the bar end and a snare-ish crack.
    if (s === 0) {
      this.mTaiko(L_SERAPH, t, 62, 0.55, 0);
      this.mTaiko(L_SERAPH, t + 0.03, 92, 0.26, 0.22);
    } else if (s === 8) {
      this.mTaiko(L_SERAPH, t, 66, 0.48, 0.08);
      this.mTaiko(L_SERAPH, t + 0.05, 78, 0.3, -0.18);
    } else if (s === 4 || s === 12) {
      this.mTaiko(L_SERAPH, t, 80, 0.34, s === 4 ? -0.2 : 0.2);
      this.mTaiko(L_SERAPH, t + 0.028, 112, 0.2, s === 4 ? 0.18 : -0.18);
      if (s === 12) {
        this.noise(ctx, { bus, when: t, dur: 0.14, peak: 0.16, attack: 0.002, filter: { type: 'bandpass', freq: 1300, end: 800, q: 0.7 }, pan: -0.1 });
        this.noise(ctx, { bus, when: t, dur: 0.12, peak: 0.08, attack: 0.002, filter: { type: 'highpass', freq: 3600, q: 0.7 }, pan: 0.12 });
      }
    } else if (s === 14 || s === 15) {
      this.mTaiko(L_SERAPH, t, s === 14 ? 102 : 122, 0.26, s === 14 ? -0.24 : 0.26);
    } else if (s === 6 || s === 10) {
      this.mTaiko(L_SERAPH, t, 118, 0.16, s === 6 ? 0.2 : -0.2);
    }
  }

  /* ---- title mode: dreamy pads, sparse music box, distant bell ---- */

  private scheduleTitleStep(step: number, t: number): void {
    const s = step % 16;
    const bar = Math.floor(step / 16);
    const chordIdx = Math.floor(bar / 2) % TITLE_CHORDS.length;

    if (s === 0 && bar % 2 === 0) {
      this.mPadChord(t, TITLE_CHORDS[chordIdx], 5.4, 0.5, 560, 1.6);
    }

    // Sparse music-box motif (3 notes per bar), following the pad chord tones up high.
    const tones = TITLE_CHORDS[chordIdx];
    const odd = bar % 2 === 1;
    const motif = odd
      ? [{ s: 4, i: 3 }, { s: 8, i: 4 }, { s: 14, i: 2 }]
      : [{ s: 0, i: 2 }, { s: 6, i: 4 }, { s: 10, i: 3 }];
    for (let k = 0; k < motif.length; k++) {
      const ev = motif[k];
      if (ev.s === s) {
        const midi = tones[Math.min(4, ev.i)] + 24;
        this.mMusicBox(t, midi, 0.11, k % 2 === 0 ? -0.28 : 0.28);
      }
    }

    // Distant bell every 4 bars.
    if (bar % 4 === 2 && s === 0) {
      this.mBell(L_HIGH, t, 74, 3.2, 0.13, 0.3, true);
      this.mBell(L_HIGH, t, 62, 3.5, 0.06, -0.3, true);
    }
  }

  /* ---- victory mode: swelling Picardy (D major) chord + resolved arpeggio ---- */

  private scheduleVictoryStep(step: number, t: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const s = step % 16;
    const lstep = step % 128; // 8-bar cycle
    const cyc = Math.floor(lstep / 16);

    if (cyc === 0 && s === 0) {
      // Swelling D major chord (D3 A3 D4 F#4 A4 D5) — Picardy third resolution.
      this.mPadChord(t, [50, 57, 62, 66, 69, 74], 6.2, 0.62, 980, 0.9);
    }

    // Resolved major arpeggio over the first two bars of the cycle.
    const arpSteps = [0, 4, 6, 8, 10, 12, 14, 16, 20, 24, 28];
    const arpNotes = [62, 66, 69, 74, 78, 81, 86, 81, 78, 86, 86];
    const idx = arpSteps.indexOf(lstep);
    if (idx >= 0) {
      const m = arpNotes[idx];
      const pan = idx % 2 === 0 ? -0.3 : 0.3;
      this.mMusicBox(t, m, 0.16, pan);
      this.mBell(L_HIGH, t, m + 12, 0.9, 0.06, -pan, false);
    }

    // Timpani + brass swell + distant bell.
    if (cyc === 0 && (s === 0 || s === 4)) {
      this.mTaiko(L_WAR, t, s === 0 ? 88 : 104, s === 0 ? 0.4 : 0.24, 0);
    }
    if (cyc === 2 && s === 0) {
      this.mBrassStab(t, [50, 57, 62, 66, 69], 2.4, 0.5, 900);
      this.mBell(L_HIGH, t, 74, 2.8, 0.1, 0, true);
    }
    if (cyc === 4 && s === 0) {
      // Soft plagal echo (G → D colour).
      this.mBrassStab(t, [55, 59, 62, 67], 2.0, 0.3, 720);
    }
  }

  /* ---- defeat mode: descending minor line + funeral toll over Dm–Bb–Gm–A ---- */

  private scheduleDefeatStep(step: number, t: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const lstep = step % 128; // 8-bar cycle
    const bar = Math.floor(lstep / 16);
    const s = lstep % 16;
    const cyc = bar % 4;

    if (s === 0 && cyc === 0) {
      // Deep funeral tolls on bars 1 and 5 of the cycle.
      this.mBell(L_BRASS, t, 38, 4.8, 0.11, -0.2, true);
      this.mBell(L_BRASS, t, 50, 4.2, 0.075, 0.25, true);
    }
    if (s === 0 && bar % 2 === 0) {
      // Dark descending pad (Dm → Gm → Bb → A).
      const prog = [[38, 50, 57, 62, 65], [43, 50, 55, 58, 62], [46, 53, 58, 62, 65], [45, 52, 57, 61, 64]];
      this.mPadChord(t, prog[Math.floor(bar / 2) % prog.length], 5.2, 0.45, 460, 1.4);
    }

    // Descending line in 8th notes across the first 3 bars of the cycle.
    const lineSteps = [0, 8, 16, 24, 32, 40, 48];
    const line = [65, 64, 62, 60, 58, 57, 55];
    const idx = lineSteps.indexOf(lstep);
    if (idx >= 0) {
      this.mBrassStab(t, [line[idx]], 0.85, idx === 0 ? 0.52 : 0.44, 900, L_BRASS, 0.045);
      this.tone(ctx, { bus: this.layers[L_BASS], type: 'sine', f0: mtof(line[idx] - 12), when: t, dur: 0.95, peak: 0.24, attack: 0.04 });
    }
    // Quiet wind bed under the cue.
    if (cyc === 0 && s === 0) {
      this.noise(ctx, { bus: this.layers[L_DRONE], when: t, dur: 5.0, peak: 0.5, attack: 1.6, filter: { type: 'lowpass', freq: 220, end: 120, q: 0.8 } });
    }
  }

  /* ================================================================ */
  /* Procedural ambience                                              */
  /* ================================================================ */

  /** Starts (or crossfades to, if a different theme is playing) a looping procedural ambience bed. */
  startAmbience(theme: MapTheme): void {
    this.ambTheme = theme;
    this.ambStopping = false;
    if (!this.unlocked || this.closed) return; // pending: flushed in onUnlocked()
    const ctx = this.ensure();
    if (!ctx) return;
    if (this.hasActiveAmb(theme, ctx)) {
      this.startAmbTimer();
      return;
    }
    this.activateAmbience(theme, ctx);
  }

  /** Fades out and stops the current ambience; timers are cleared once the fade completes. */
  stopAmbience(): void {
    this.ambTheme = null;
    this.ambStopping = true;
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    for (const g of this.ambGroups) {
      if (g.killAt > 0) continue;
      this.fadeAmbGroup(g, now, 0.75, 0.9);
    }
    if (this.ambGroups.length > 0) this.startAmbTimer();
  }

  /** Crossfades to another theme (no-op if it is already the active theme). */
  setAmbienceTheme(theme: MapTheme): void {
    if (theme === this.ambTheme && !this.ambStopping) return;
    this.startAmbience(theme);
  }

  private hasActiveAmb(theme: MapTheme, ctx: AudioContext): boolean {
    for (const g of this.ambGroups) {
      if (g.theme === theme && g.killAt === 0 && g.ctx === ctx) return true;
    }
    return false;
  }

  private fadeAmbGroup(g: AmbGroup, now: number, fade: number, killDelay: number): void {
    try {
      const p = g.bus.gain;
      p.cancelScheduledValues(now);
      p.setValueAtTime(Math.max(0.0001, p.value), now);
      p.linearRampToValueAtTime(0.0001, now + fade);
    } catch {
      /* noop */
    }
    g.killAt = now + killDelay;
  }

  private activateAmbience(theme: MapTheme, ctx: AudioContext): void {
    const now = ctx.currentTime;
    // Fade out any currently active bed.
    for (const g of this.ambGroups) {
      if (g.killAt > 0) continue;
      this.fadeAmbGroup(g, now, 0.9, 1.05);
    }
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.0001, now);
    bus.gain.linearRampToValueAtTime(1, now + 1.3);
    if (this.ambBus) bus.connect(this.ambBus);
    if (this.reverbIn) {
      const send = ctx.createGain();
      send.gain.value = 0.32;
      bus.connect(send);
      send.connect(this.reverbIn);
    }
    const group: AmbGroup = { ctx, theme, bus, sources: [], killAt: 0 };
    this.buildAmbienceBed(ctx, group, theme);
    this.ambGroups.push(group);
    this.ambNextEvent = now + 0.7 + Math.random() * 1.3;
    this.startAmbTimer();
  }

  private startAmbTimer(): void {
    if (this.ambTimer === null) this.ambTimer = window.setInterval(this.ambTick, 180);
  }

  private stopAmbTimer(): void {
    if (this.ambTimer !== null) {
      window.clearInterval(this.ambTimer);
      this.ambTimer = null;
    }
  }

  private disposeAmbGroup(g: AmbGroup): void {
    for (const s of g.sources) {
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
    }
    for (const s of g.sources) {
      try {
        s.disconnect();
      } catch {
        /* noop */
      }
    }
    try {
      g.bus.disconnect();
    } catch {
      /* noop */
    }
    g.sources = [];
  }

  /** Ambience scheduler: disposes faded beds, fires occasional one-shot events for the active theme. */
  private ambTick = (): void => {
    const ctx = this.ctx;
    if (!ctx) {
      this.stopAmbTimer();
      return;
    }
    const now = ctx.currentTime;
    const running = ctx.state === 'running';
    for (let i = this.ambGroups.length - 1; i >= 0; i--) {
      const g = this.ambGroups[i];
      if (g.killAt > 0 && (now >= g.killAt || !running)) {
        this.disposeAmbGroup(g);
        this.ambGroups.splice(i, 1);
      }
    }
    let active: AmbGroup | null = null;
    if (!this.ambStopping && this.ambTheme) {
      for (const g of this.ambGroups) {
        if (g.theme === this.ambTheme && g.killAt === 0) {
          active = g;
          break;
        }
      }
    }
    if (!active) {
      if (this.ambGroups.length === 0) this.stopAmbTimer();
      return;
    }
    if (!running) return;
    if (this.ambNextEvent < now - 0.4) this.ambNextEvent = now + 0.12;
    let guard = 0;
    while (this.ambNextEvent < now + 0.18 && guard++ < 4) {
      this.scheduleAmbEvent(ctx, active, active.theme, Math.max(now + 0.01, this.ambNextEvent));
      this.ambNextEvent += this.ambNextDelay(active.theme);
    }
  };

  /* ---- ambience building blocks ---- */

  private ambLfo(ctx: AudioContext, group: AmbGroup, param: AudioParam, rate: number, depth: number): void {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = rate;
    const og = ctx.createGain();
    og.gain.value = depth;
    o.connect(og);
    og.connect(param);
    o.start(Math.max(0, ctx.currentTime));
    group.sources.push(o);
  }

  /** Looping filtered-noise bed routed into the group bus through a panner. Returns nodes for LFO modulation. */
  private ambBed(ctx: AudioContext, group: AmbGroup, filters: FiltOpts[], level: number, pan = 0, offset = Math.random() * (NOISE_SECONDS - 0.2)): AmbBed {
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer!;
    src.loop = true;
    src.start(Math.max(0, ctx.currentTime), clamp(offset, 0, NOISE_SECONDS - 0.2));
    group.sources.push(src);
    let tail: AudioNode = src;
    let first: BiquadFilterNode | null = null;
    for (const f of filters) {
      const bq = ctx.createBiquadFilter();
      bq.type = f.type;
      bq.frequency.value = f.freq;
      bq.Q.value = f.q ?? 0.9;
      tail.connect(bq);
      tail = bq;
      if (!first) first = bq;
    }
    const gain = ctx.createGain();
    gain.gain.value = level;
    tail.connect(gain);
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    gain.connect(panner);
    panner.connect(group.bus);
    return { filter: first!, gain, panner };
  }

  private ambSub(ctx: AudioContext, group: AmbGroup, type: OscillatorType, freq: number, level: number, pan: number): void {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = level;
    o.connect(g);
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    g.connect(p);
    p.connect(group.bus);
    o.start(Math.max(0, ctx.currentTime));
    group.sources.push(o);
  }

  /** Persistent looping theme bed (slow-LFO noise layers + drones + pads). */
  private buildAmbienceBed(ctx: AudioContext, group: AmbGroup, theme: MapTheme): void {
    if (theme === 'forest') {
      // Night wind (two decorrelated band-passed beds).
      const windL = this.ambBed(ctx, group, [{ type: 'bandpass', freq: 430, q: 0.6 }], 0.2, -0.3);
      this.ambLfo(ctx, group, windL.filter.frequency, 0.07, 170);
      this.ambLfo(ctx, group, windL.gain.gain, 0.11, 0.07);
      const windR = this.ambBed(ctx, group, [{ type: 'bandpass', freq: 540, q: 0.7 }], 0.16, 0.35);
      this.ambLfo(ctx, group, windR.filter.frequency, 0.053, 210);
      this.ambLfo(ctx, group, windR.gain.gain, 0.083, 0.055);
      // Leaf rustle + faint high insect bed.
      const leaves = this.ambBed(ctx, group, [{ type: 'highpass', freq: 2400, q: 0.5 }, { type: 'lowpass', freq: 6000, q: 0.5 }], 0.05, 0.1);
      this.ambLfo(ctx, group, leaves.gain.gain, 0.17, 0.032);
      const insects = this.ambBed(ctx, group, [{ type: 'bandpass', freq: 5200, q: 6 }], 0.03, -0.45);
      this.ambLfo(ctx, group, insects.gain.gain, 0.23, 0.02);
      const low = this.ambBed(ctx, group, [{ type: 'lowpass', freq: 150, q: 0.7 }], 0.22, 0);
      this.ambLfo(ctx, group, low.gain.gain, 0.05, 0.06);
    } else if (theme === 'ravine') {
      // Deep chasm hum + sub drone.
      const hum = this.ambBed(ctx, group, [{ type: 'lowpass', freq: 95, q: 1.3 }], 0.62, 0);
      this.ambLfo(ctx, group, hum.gain.gain, 0.09, 0.16);
      this.ambLfo(ctx, group, hum.filter.frequency, 0.05, 20);
      this.ambSub(ctx, group, 'sine', 41.2, 0.07, 0);
      // Drafts rising out of the gorge.
      const draftL = this.ambBed(ctx, group, [{ type: 'bandpass', freq: 600, q: 0.5 }], 0.15, -0.25);
      this.ambLfo(ctx, group, draftL.filter.frequency, 0.04, 220);
      this.ambLfo(ctx, group, draftL.gain.gain, 0.07, 0.055);
      const draftR = this.ambBed(ctx, group, [{ type: 'bandpass', freq: 880, q: 0.8 }], 0.075, 0.4);
      this.ambLfo(ctx, group, draftR.filter.frequency, 0.06, 300);
      // Distant water trickle far below.
      const water = this.ambBed(ctx, group, [{ type: 'bandpass', freq: 3300, q: 0.8 }], 0.05, 0.25);
      this.ambLfo(ctx, group, water.gain.gain, 0.31, 0.03);
      this.ambLfo(ctx, group, water.filter.frequency, 0.19, 500);
    } else if (theme === 'crossroads') {
      // Wind moaning through ruins + narrow resonant whistle.
      const windL = this.ambBed(ctx, group, [{ type: 'bandpass', freq: 320, q: 1.1 }], 0.24, -0.35);
      this.ambLfo(ctx, group, windL.filter.frequency, 0.06, 140);
      this.ambLfo(ctx, group, windL.gain.gain, 0.09, 0.11);
      const windR = this.ambBed(ctx, group, [{ type: 'bandpass', freq: 420, q: 1.3 }], 0.18, 0.35);
      this.ambLfo(ctx, group, windR.filter.frequency, 0.043, 170);
      this.ambLfo(ctx, group, windR.gain.gain, 0.07, 0.08);
      const whistle = this.ambBed(ctx, group, [{ type: 'bandpass', freq: 980, q: 9 }], 0.06, -0.1);
      this.ambLfo(ctx, group, whistle.filter.frequency, 0.085, 260);
      this.ambLfo(ctx, group, whistle.gain.gain, 0.13, 0.04);
      const low = this.ambBed(ctx, group, [{ type: 'lowpass', freq: 190, q: 0.7 }], 0.24, 0);
      this.ambLfo(ctx, group, low.gain.gain, 0.05, 0.07);
    } else if (theme === 'quarry') {
      // Low magma rumble + forge roar + ember hiss.
      const rumble = this.ambBed(ctx, group, [{ type: 'lowpass', freq: 82, q: 1.2 }], 0.62, 0);
      this.ambLfo(ctx, group, rumble.gain.gain, 0.13, 0.18);
      this.ambLfo(ctx, group, rumble.filter.frequency, 0.07, 16);
      const roar = this.ambBed(ctx, group, [{ type: 'bandpass', freq: 190, q: 0.7 }], 0.16, 0.25);
      this.ambLfo(ctx, group, roar.filter.frequency, 0.11, 70);
      this.ambLfo(ctx, group, roar.gain.gain, 0.27, 0.07);
      const hiss = this.ambBed(ctx, group, [{ type: 'highpass', freq: 2400, q: 0.6 }], 0.03, -0.3);
      this.ambLfo(ctx, group, hiss.gain.gain, 0.5, 0.018);
      const thermal = this.ambBed(ctx, group, [{ type: 'lowpass', freq: 260, q: 0.8 }], 0.15, -0.2);
      this.ambLfo(ctx, group, thermal.gain.gain, 0.09, 0.05);
    } else {
      // Abbey: hollow crypt air, distant drip trickle, subtle pipe-organ pad and a slow tremolo.
      const air = this.ambBed(ctx, group, [{ type: 'lowpass', freq: 170, q: 0.8 }], 0.38, 0);
      this.ambLfo(ctx, group, air.gain.gain, 0.06, 0.1);
      const air2 = this.ambBed(ctx, group, [{ type: 'bandpass', freq: 480, q: 0.7 }], 0.12, -0.3);
      this.ambLfo(ctx, group, air2.filter.frequency, 0.05, 130);
      this.ambLfo(ctx, group, air2.gain.gain, 0.08, 0.05);
      const trickle = this.ambBed(ctx, group, [{ type: 'bandpass', freq: 2900, q: 1.4 }], 0.04, 0.35);
      this.ambLfo(ctx, group, trickle.gain.gain, 0.27, 0.024);
      this.ambLfo(ctx, group, trickle.filter.frequency, 0.14, 420);

      const olp = ctx.createBiquadFilter();
      olp.type = 'lowpass';
      olp.frequency.value = 640;
      olp.Q.value = 0.7;
      const og = ctx.createGain();
      og.gain.value = 0.06;
      olp.connect(og);
      og.connect(group.bus);
      this.ambLfo(ctx, group, og.gain, 0.09, 0.022);
      this.ambLfo(ctx, group, olp.frequency, 0.031, 140);
      const pipes: MapOscEntry[] = [
        [73.42, 'sine', -3, 1],
        [73.42, 'triangle', 4, 0.6],
        [110, 'sine', 2, 0.55],
        [146.83, 'triangle', -5, 0.38],
        [174.61, 'sine', 3, 0.28],
        [220, 'sine', -2, 0.16],
      ];
      for (const [f, type, det, amp] of pipes) {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.value = f;
        o.detune.value = det;
        const pg = ctx.createGain();
        pg.gain.value = amp;
        o.connect(pg);
        pg.connect(olp);
        o.start(Math.max(0, ctx.currentTime));
        group.sources.push(o);
      }
    }
  }

  private ambDrip(ctx: AudioContext, bus: AudioNode, t: number, pan: number, peak: number, base = 1500): void {
    const f = base + Math.random() * 500;
    this.tone(ctx, { bus, type: 'sine', f0: f * 0.85, f1: f * 1.25, glide: 0.03, when: t, dur: 0.05, peak, attack: 0.003, pan });
    this.tone(ctx, { bus, type: 'sine', f0: f * 1.22, f1: f * 0.72, glide: 0.05, when: t + 0.052, dur: 0.06, peak: peak * 0.6, attack: 0.003, pan });
  }

  private ambCrackle(ctx: AudioContext, bus: AudioNode, t: number, pan: number): void {
    const n = 2 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) {
      const at = t + i * (0.02 + Math.random() * 0.055);
      this.noise(ctx, {
        bus, when: at, dur: 0.014 + Math.random() * 0.03, peak: 0.04 + Math.random() * 0.08, attack: 0.001,
        filter: { type: 'bandpass', freq: 1400 + Math.random() * 2400, q: 1.4 + Math.random() * 1.5 },
        pan: pan + (Math.random() - 0.5) * 0.45,
      });
    }
  }

  /** Distant abbey bell: inharmonic partial stack with a softer second stroke. */
  private ambBellToll(ctx: AudioContext, bus: AudioNode, t: number, pan: number): void {
    const prime = Math.random() < 0.5 ? 110 : 146.83;
    const partials: [number, number, number][] = [
      [0.5, 0.055, 4.7], [1, 0.085, 4.2], [1.19, 0.055, 3.4], [1.5, 0.036, 2.9],
      [2.0, 0.036, 2.4], [2.4, 0.022, 2.0], [3.0, 0.014, 1.6], [4.07, 0.008, 1.2],
    ];
    for (let strike = 0; strike < 2; strike++) {
      const at = t + strike * 1.7;
      const scale = strike === 0 ? 1 : 0.62;
      for (let i = 0; i < partials.length; i++) {
        const [ratio, amp, dur] = partials[i];
        this.tone(ctx, {
          bus, type: i < 2 ? 'sine' : 'triangle', f0: prime * ratio, when: at, dur: dur + (i % 3) * 0.08, peak: amp * scale, attack: 0.004,
          pan: pan + (i % 2 === 0 ? 0.12 : -0.12), filter: { type: 'lowpass', freq: 1700, q: 0.6 },
        });
      }
    }
  }

  /** Occasional one-shot ambience events routed into the theme's group bus (so they crossfade with it). */
  private scheduleAmbEvent(ctx: AudioContext, group: AmbGroup, theme: MapTheme, t: number): void {
    const bus = group.bus;
    const r = Math.random();
    const pan = rand(-0.65, 0.65);

    if (theme === 'forest') {
      if (r < 0.68) {
        // Cricket chirp cluster.
        const f = 4100 + Math.random() * 900;
        const pulses = 2 + Math.floor(Math.random() * 3);
        for (let i = 0; i < pulses; i++) {
          this.tone(ctx, { bus, type: 'sine', f0: f, f1: f * 1.035, glide: 0.025, when: t + i * 0.058, dur: 0.03, peak: 0.03, attack: 0.005, pan });
        }
        this.tone(ctx, { bus, type: 'sine', f0: f * 1.5, f1: f * 1.52, when: t + 0.01, dur: 0.03, peak: 0.008, attack: 0.006, pan: -pan });
      } else if (r < 0.86) {
        // Leaf gust.
        this.noise(ctx, { bus, when: t, dur: 1.2, peak: 0.09, attack: 0.4, filter: { type: 'bandpass', freq: 420, end: 1100, q: 0.7 }, pan });
        this.noise(ctx, { bus, when: t + 0.1, dur: 1.1, peak: 0.035, attack: 0.45, filter: { type: 'highpass', freq: 2600, q: 0.6 }, pan: -pan });
      } else {
        // Distant owl (two soft hoots).
        const p = pan * 0.7;
        this.tone(ctx, { bus, type: 'sine', f0: 398, f1: 372, when: t, dur: 0.3, peak: 0.05, attack: 0.06, pan: p });
        this.tone(ctx, { bus, type: 'sine', f0: 396, f1: 356, when: t + 0.44, dur: 0.42, peak: 0.042, attack: 0.08, pan: p });
      }
    } else if (theme === 'ravine') {
      if (r < 0.72) {
        this.ambDrip(ctx, bus, t, pan, 0.05);
      } else if (r < 0.9) {
        // Long canyon echo of a drip.
        this.ambDrip(ctx, bus, t, pan, 0.045);
        this.ambDrip(ctx, bus, t + 0.42, -pan * 0.7, 0.022);
        this.ambDrip(ctx, bus, t + 0.8, pan * 0.5, 0.012);
      } else {
        // Distant rockfall.
        this.noise(ctx, { bus, when: t, dur: 0.9, peak: 0.17, attack: 0.06, filter: { type: 'lowpass', freq: 170, end: 70, q: 0.8 }, pan });
        for (let i = 0; i < 4; i++) {
          this.noise(ctx, {
            bus, when: t + 0.15 + Math.random() * 0.6, dur: 0.035, peak: 0.05, attack: 0.001,
            filter: { type: 'bandpass', freq: 900 + Math.random() * 700, q: 1.6 }, pan: pan + rand(-0.15, 0.15),
          });
        }
      }
    } else if (theme === 'crossroads') {
      if (r < 0.58) {
        // Gust between the ruins.
        this.noise(ctx, { bus, when: t, dur: 1.1, peak: 0.11, attack: 0.4, filter: { type: 'bandpass', freq: 240, end: 760, q: 1.1 }, pan });
        this.noise(ctx, { bus, when: t + 0.6, dur: 1.0, peak: 0.075, attack: 0.3, filter: { type: 'bandpass', freq: 720, end: 250, q: 1.1 }, pan: -pan });
      } else if (r < 0.74) {
        // Creaking signpost.
        for (let i = 0; i < 2; i++) {
          this.tone(ctx, { bus, type: 'sawtooth', f0: 300 - i * 24, f1: 262 - i * 20, when: t + i * 0.19, dur: 0.17, peak: 0.03, attack: 0.03, filter: { type: 'bandpass', freq: 920, q: 5 }, pan });
        }
      } else if (r < 0.82) {
        // Far-off wolf howl (rare).
        const p = pan * 0.85;
        this.tone(ctx, { bus, type: 'sine', f0: 294, f1: 392, glide: 0.36, when: t, dur: 1.15, peak: 0.04, attack: 0.2, pan: p });
        this.tone(ctx, { bus, type: 'triangle', f0: 588, f1: 784, glide: 0.36, when: t, dur: 0.8, peak: 0.012, attack: 0.22, pan: p });
        this.tone(ctx, { bus, type: 'sine', f0: 330, f1: 294, glide: 0.32, when: t + 0.95, dur: 0.62, peak: 0.027, attack: 0.16, pan: p + 0.08 });
      } else {
        // Dry branch snaps.
        this.noise(ctx, { bus, when: t, dur: 0.04, peak: 0.07, attack: 0.001, filter: { type: 'bandpass', freq: 1700, q: 2.2 }, pan });
        this.noise(ctx, { bus, when: t + 0.07, dur: 0.05, peak: 0.055, attack: 0.001, filter: { type: 'bandpass', freq: 1150, q: 2.4 }, pan: pan + 0.15 });
      }
    } else if (theme === 'quarry') {
      if (r < 0.7) {
        this.ambCrackle(ctx, bus, t, pan);
      } else if (r < 0.9) {
        // Ember burst.
        this.ambCrackle(ctx, bus, t, pan);
        this.noise(ctx, { bus, when: t, dur: 0.3, peak: 0.07, attack: 0.03, filter: { type: 'bandpass', freq: 2500, end: 900, q: 1.1 }, pan: -pan });
      } else {
        // Distant forge clank (inharmonic metal partials).
        const base = 360 + Math.random() * 140;
        const ratios = [1, 1.59, 2.41, 3.18, 4.63];
        const amps = [0.07, 0.05, 0.036, 0.025, 0.016];
        for (let i = 0; i < ratios.length; i++) {
          this.tone(ctx, { bus, type: i % 2 === 0 ? 'triangle' : 'sine', f0: base * ratios[i], when: t, dur: 0.55 - i * 0.08, peak: amps[i], attack: 0.002, pan });
        }
        this.noise(ctx, { bus, when: t, dur: 0.05, peak: 0.07, attack: 0.001, filter: { type: 'highpass', freq: 3200, q: 0.7 }, pan });
      }
    } else {
      // Abbey.
      if (r < 0.58) {
        this.ambDrip(ctx, bus, t, pan, 0.05, 1050);
      } else if (r < 0.72) {
        // Old timber creak.
        this.tone(ctx, { bus, type: 'sawtooth', f0: 150, f1: 118, when: t, dur: 0.72, peak: 0.026, attack: 0.18, filter: { type: 'lowpass', freq: 420, q: 2.5 }, pan });
      } else if (r < 0.84) {
        // Distant choir swell (D minor open fifth).
        const choir: [number, number][] = [[50, -0.3], [57, 0.25], [62, 0]];
        for (const [m, p] of choir) {
          this.tone(ctx, { bus, type: 'sine', f0: mtof(m), when: t, dur: 2.6, peak: 0.032, attack: 0.9, pan: p });
          this.tone(ctx, { bus, type: 'triangle', f0: mtof(m) * 2, when: t, dur: 2.2, peak: 0.011, attack: 0.9, pan: -p });
        }
      } else {
        // Occasional distant bell toll.
        this.ambBellToll(ctx, bus, t, pan * 0.5);
      }
    }
  }

  private ambNextDelay(theme: MapTheme): number {
    switch (theme) {
      case 'forest':
        return 0.45 + Math.random() * 1.5;
      case 'ravine':
        return 1.3 + Math.random() * 2.6;
      case 'crossroads':
        return 2.0 + Math.random() * 4.2;
      case 'quarry':
        return 0.3 + Math.random() * 0.95;
      case 'abbey':
        return 1.6 + Math.random() * 2.5;
    }
  }
}
