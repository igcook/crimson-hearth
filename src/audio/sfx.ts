// 100% Procedural Web Audio API SFX Engine

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;

  // Per-sound cooldown timestamps (ms) to prevent clipping/spam
  private lastHarvestMs = 0;
  private lastSpireMs = 0;
  private lastHitMs = 0;
  private lastPrismHumMs = 0;
  private lastChainMs = 0;
  private lastBoneSpikeMs = 0;
  private lastMeteorMs = 0;
  private lastArbalestMs = 0;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -16;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 6;
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.35;
      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
      this.noiseBuffer = this.createNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.35, this.ctx.currentTime, 0.02);
    }
    return this.muted;
  }

  private createNoiseBuffer(): AudioBuffer {
    const ctx = this.ctx!;
    const length = ctx.sampleRate * 1.2;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private ready(): boolean {
    return !this.muted && this.ctx !== null && this.compressor !== null && this.ctx.state === 'running';
  }

  public playBuild(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(115, t);
    osc.frequency.exponentialRampToValueAtTime(52, t + 0.14);
    gain.gain.setValueAtTime(0.45, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    osc.connect(filter).connect(gain).connect(this.compressor!);
    osc.start(t);
    osc.stop(t + 0.19);
  }

  public playUpgrade(): void {
    if (!this.ready()) return;
    this.playBuild();
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    [520, 780].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t + i * 0.04);
      gain.gain.setValueAtTime(0.001, t + i * 0.04);
      gain.gain.linearRampToValueAtTime(0.18, t + i * 0.04 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + i * 0.04 + 0.28);
      osc.connect(gain).connect(this.compressor!);
      osc.start(t + i * 0.04);
      osc.stop(t + i * 0.04 + 0.3);
    });
  }

  public playSell(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(540, t);
    osc.frequency.exponentialRampToValueAtTime(760, t + 0.09);
    gain.gain.setValueAtTime(0.18, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    osc.connect(gain).connect(this.compressor!);
    osc.start(t);
    osc.stop(t + 0.15);
  }

  public playSpireFire(): void {
    if (!this.ready()) return;
    const now = performance.now();
    if (now - this.lastSpireMs < 45) return;
    this.lastSpireMs = now;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(900, t);
    osc.frequency.exponentialRampToValueAtTime(240, t + 0.09);
    filter.type = 'highpass';
    filter.frequency.value = 340;
    gain.gain.setValueAtTime(0.11, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.095);
    osc.connect(filter).connect(gain).connect(this.compressor!);
    osc.start(t);
    osc.stop(t + 0.1);
  }

  public playImpaleFire(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(320, t);
    osc.frequency.exponentialRampToValueAtTime(58, t + 0.19);
    gain.gain.setValueAtTime(0.32, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    osc.connect(gain).connect(this.compressor!);
    osc.start(t);
    osc.stop(t + 0.22);

    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1600, t);
      filter.Q.value = 1.4;
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.24, t);
      nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      noise.connect(filter).connect(nGain).connect(this.compressor!);
      noise.start(t);
      noise.stop(t + 0.17);
    }
  }

  public playPrismHum(heat = 0.5): void {
    if (!this.ready()) return;
    const now = performance.now();
    if (now - this.lastPrismHumMs < 140) return;
    this.lastPrismHumMs = now;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const baseFreq = 180 + Math.max(0, Math.min(1, heat)) * 220;

    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(baseFreq, t);
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(baseFreq * 1.503, t);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(baseFreq * 2.4, t);
    filter.Q.value = 3.2;

    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.075, t + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);

    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain).connect(this.compressor!);
    osc.start(t);
    osc2.start(t);
    osc.stop(t + 0.19);
    osc2.stop(t + 0.19);
  }

  public playChainArc(): void {
    if (!this.ready()) return;
    const now = performance.now();
    if (now - this.lastChainMs < 75) return;
    this.lastChainMs = now;
    const ctx = this.ctx!;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1450, t);
    osc.frequency.exponentialRampToValueAtTime(280, t + 0.11);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2200, t);
    filter.Q.value = 2.0;
    gain.gain.setValueAtTime(0.11, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    osc.connect(filter).connect(gain).connect(this.compressor!);
    osc.start(t);
    osc.stop(t + 0.13);

    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const nFilter = ctx.createBiquadFilter();
      nFilter.type = 'highpass';
      nFilter.frequency.value = 2800;
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.14, t);
      nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
      noise.connect(nFilter).connect(nGain).connect(this.compressor!);
      noise.start(t);
      noise.stop(t + 0.095);
    }
  }

  public playBoneSpike(): void {
    if (!this.ready()) return;
    const now = performance.now();
    if (now - this.lastBoneSpikeMs < 95) return;
    this.lastBoneSpikeMs = now;
    const ctx = this.ctx!;
    const t = ctx.currentTime;

    // Low stone thump
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(165, t);
    osc.frequency.exponentialRampToValueAtTime(48, t + 0.16);
    g.gain.setValueAtTime(0.28, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.17);
    osc.connect(g).connect(this.compressor!);
    osc.start(t);
    osc.stop(t + 0.18);

    // Dry bone clatter crunch
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1150, t);
      filter.frequency.exponentialRampToValueAtTime(520, t + 0.14);
      filter.Q.value = 2.6;
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.22, t);
      nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
      noise.connect(filter).connect(nGain).connect(this.compressor!);
      noise.start(t);
      noise.stop(t + 0.16);
    }
  }

  public playArbalestShot(): void {
    if (!this.ready()) return;
    const now = performance.now();
    if (now - this.lastArbalestMs < 90) return;
    this.lastArbalestMs = now;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, t);
    osc.frequency.exponentialRampToValueAtTime(1250, t + 0.03);
    osc.frequency.exponentialRampToValueAtTime(210, t + 0.1);
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
    osc.connect(g).connect(this.compressor!);
    osc.start(t);
    osc.stop(t + 0.12);
  }

  public playCauldronSplash(): void {
    if (!this.ready() || !this.noiseBuffer) return;
    const now = performance.now();
    if (now - this.lastHitMs < 60) return;
    this.lastHitMs = now;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(620, t);
    filter.frequency.exponentialRampToValueAtTime(175, t + 0.16);
    filter.Q.value = 2.0;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.24, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    noise.connect(filter).connect(gain).connect(this.compressor!);
    noise.start(t);
    noise.stop(t + 0.19);
  }

  public playBloodMist(): void {
    if (!this.ready() || !this.noiseBuffer) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(380, t);
    filter.frequency.exponentialRampToValueAtTime(120, t + 0.48);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.01, t);
    gain.gain.linearRampToValueAtTime(0.32, t + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    noise.connect(filter).connect(gain).connect(this.compressor!);
    noise.start(t);
    noise.stop(t + 0.52);
  }

  public playCrimsonSwoop(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;

    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(280, t);
      filter.frequency.exponentialRampToValueAtTime(2200, t + 0.1);
      filter.frequency.exponentialRampToValueAtTime(320, t + 0.28);
      filter.Q.value = 1.6;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.01, t);
      gain.gain.linearRampToValueAtTime(0.45, t + 0.06);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      noise.connect(filter).connect(gain).connect(this.compressor!);
      noise.start(t);
      noise.stop(t + 0.32);
    }

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1400, t + 0.03);
    osc.frequency.exponentialRampToValueAtTime(220, t + 0.2);
    g.gain.setValueAtTime(0.22, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    osc.connect(g).connect(this.compressor!);
    osc.start(t + 0.03);
    osc.stop(t + 0.24);
  }

  public playBloodEclipseCast(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    [55.0, 82.41, 103.83].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.72, t + 0.9);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(240, t);
      filter.frequency.linearRampToValueAtTime(640, t + 0.2);
      filter.frequency.exponentialRampToValueAtTime(150, t + 0.95);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(i === 0 ? 0.24 : 0.13, t + 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 1.0);
      osc.connect(filter).connect(gain).connect(this.compressor!);
      osc.start(t);
      osc.stop(t + 1.05);
    });
  }

  public playMeteorImpact(): void {
    if (!this.ready()) return;
    const now = performance.now();
    if (now - this.lastMeteorMs < 85) return;
    this.lastMeteorMs = now;
    const ctx = this.ctx!;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(34, t + 0.28);
    g.gain.setValueAtTime(0.36, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    osc.connect(g).connect(this.compressor!);
    osc.start(t);
    osc.stop(t + 0.32);

    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(980, t);
      filter.frequency.exponentialRampToValueAtTime(140, t + 0.26);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.28, t);
      nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      noise.connect(filter).connect(nGain).connect(this.compressor!);
      noise.start(t);
      noise.stop(t + 0.3);
    }
  }

  public playVerdictBoom(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;

    // Massive gothic cathedral bell chord + sub slam
    const sub = ctx.createOscillator();
    const subG = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(110, t);
    sub.frequency.exponentialRampToValueAtTime(28, t + 0.55);
    subG.gain.setValueAtTime(0.5, t);
    subG.gain.exponentialRampToValueAtTime(0.001, t + 0.62);
    sub.connect(subG).connect(this.compressor!);
    sub.start(t);
    sub.stop(t + 0.65);

    [146.83, 220.0, 293.66, 440.0].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = i % 2 === 0 ? 'triangle' : 'sawtooth';
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1800, t);
      filter.frequency.exponentialRampToValueAtTime(360, t + 0.9);
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.11, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.95);
      osc.connect(filter).connect(g).connect(this.compressor!);
      osc.start(t);
      osc.stop(t + 0.98);
    });

    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(750, t);
      filter.frequency.exponentialRampToValueAtTime(180, t + 0.45);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.32, t);
      nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.48);
      noise.connect(filter).connect(nGain).connect(this.compressor!);
      noise.start(t);
      noise.stop(t + 0.5);
    }
  }

  public playBossHorn(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    // Dread-filled tritone warhorn for Grand Inquisitor
    [49.0, 69.3, 98.0, 138.6].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq * 0.97, t);
      osc.frequency.linearRampToValueAtTime(freq, t + 0.35);
      osc.frequency.setValueAtTime(freq, t + 1.15);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.94, t + 1.85);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(280, t);
      filter.frequency.linearRampToValueAtTime(720, t + 0.55);
      filter.frequency.exponentialRampToValueAtTime(180, t + 1.9);
      const peak = idx === 0 ? 0.22 : 0.12;
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(peak, t + 0.28);
      gain.gain.setValueAtTime(peak, t + 1.1);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 1.95);
      osc.connect(filter).connect(gain).connect(this.compressor!);
      osc.start(t);
      osc.stop(t + 2.0);
    });
  }

  public playWarcampHorn(stage: 1 | 2 | 3): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const freqs =
      stage === 3 ? [61.7, 82.4, 123.5] : stage === 2 ? [73.4, 110.0, 146.8] : [82.4, 123.5];

    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f * 0.985, t);
      osc.frequency.linearRampToValueAtTime(f, t + 0.22);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(420, t);
      filter.frequency.linearRampToValueAtTime(520, t + 0.5);
      filter.frequency.exponentialRampToValueAtTime(220, t + 1.35);
      const peak = idx === 0 ? 0.16 : 0.11;
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(peak, t + 0.2);
      gain.gain.setValueAtTime(peak, t + 0.8);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 1.4);
      osc.connect(filter).connect(gain).connect(this.compressor!);
      osc.start(t);
      osc.stop(t + 1.45);
    });
  }

  public playGateHit(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(98, t);
    osc.frequency.exponentialRampToValueAtTime(32, t + 0.26);
    gain.gain.setValueAtTime(0.55, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    osc.connect(gain).connect(this.compressor!);
    osc.start(t);
    osc.stop(t + 0.32);

    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 460;
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.28, t);
      nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      noise.connect(filter).connect(nGain).connect(this.compressor!);
      noise.start(t);
      noise.stop(t + 0.18);
    }
  }

  public playBloodHarvest(): void {
    if (!this.ready()) return;
    const now = performance.now();
    if (now - this.lastHarvestMs < 80) return;
    this.lastHarvestMs = now;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, t);
    osc.frequency.exponentialRampToValueAtTime(880, t + 0.055);
    gain.gain.setValueAtTime(0.09, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
    osc.connect(gain).connect(this.compressor!);
    osc.start(t);
    osc.stop(t + 0.075);
  }

  public playVictory(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    [293.66, 369.99, 440.0, 587.33].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const st = t + i * 0.13;
      osc.frequency.setValueAtTime(freq, st);
      gain.gain.setValueAtTime(0.001, st);
      gain.gain.linearRampToValueAtTime(0.2, st + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, st + 0.55);
      osc.connect(gain).connect(this.compressor!);
      osc.start(st);
      osc.stop(st + 0.58);
    });
  }

  public playDefeat(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    [220.0, 196.0, 146.83].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 500;
      const st = t + i * 0.2;
      osc.frequency.setValueAtTime(freq, st);
      gain.gain.setValueAtTime(0.001, st);
      gain.gain.linearRampToValueAtTime(0.16, st + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, st + 0.65);
      osc.connect(filter).connect(gain).connect(this.compressor!);
      osc.start(st);
      osc.stop(st + 0.68);
    });
  }
}
