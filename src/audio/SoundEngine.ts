import type { RouteId, TrainId } from '../types/sim';

/**
 * Pure Web Audio API procedural sound synthesizer for authentic Japanese rail audio:
 * - VVVF traction motor hum (pitch & harmonics scale with speed + throttle)
 * - Speed-dependent rhythmic rail joint clacks (Gleisstöße)
 * - Aerodynamic wind rush (especially noticeable at Shinkansen speeds)
 * - Low-speed brake squeal
 * - Dual-tone Japanese air horn
 * - Door chime & route-specific Hassha Melody (departure jingles)
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private motorOsc1: OscillatorNode | null = null;
  private motorOsc2: OscillatorNode | null = null;
  private motorGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private brakeGain: GainNode | null = null;
  private brakeFilter: BiquadFilterNode | null = null;

  private muted = false;
  private started = false;
  private clackAccumulatorM = 0;
  private trainId: TrainId;
  private routeId: RouteId;

  constructor(trainId: TrainId, routeId: RouteId) {
    this.trainId = trainId;
    this.routeId = routeId;
  }

  public init(): void {
    if (this.started) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.42;
    this.masterGain.connect(this.ctx.destination);

    // 1) VVVF Electric Traction Motor (dual harmonic oscillators)
    this.motorGain = this.ctx.createGain();
    this.motorGain.gain.value = 0;
    const motorFilter = this.ctx.createBiquadFilter();
    motorFilter.type = 'lowpass';
    motorFilter.frequency.value = 1100;

    this.motorOsc1 = this.ctx.createOscillator();
    this.motorOsc1.type = 'triangle';
    this.motorOsc1.frequency.value = 90;

    this.motorOsc2 = this.ctx.createOscillator();
    this.motorOsc2.type = 'sine';
    this.motorOsc2.frequency.value = 180;

    this.motorOsc1.connect(motorFilter);
    this.motorOsc2.connect(motorFilter);
    motorFilter.connect(this.motorGain);
    this.motorGain.connect(this.masterGain);
    this.motorOsc1.start();
    this.motorOsc2.start();

    // Create shared noise buffer for wind & brake squeal
    const bufferSize = this.ctx.sampleRate * 2;
    const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    // 2) Aerodynamic wind & rolling roar
    const windNoise = this.ctx.createBufferSource();
    windNoise.buffer = noiseBuffer;
    windNoise.loop = true;

    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 260;
    this.windFilter.Q.value = 0.7;

    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;

    windNoise.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.masterGain);
    windNoise.start();

    // 3) Metallic Brake Squeal (high-Q resonant bandpass)
    const brakeNoise = this.ctx.createBufferSource();
    brakeNoise.buffer = noiseBuffer;
    brakeNoise.loop = true;

    this.brakeFilter = this.ctx.createBiquadFilter();
    this.brakeFilter.type = 'bandpass';
    this.brakeFilter.frequency.value = 2950;
    this.brakeFilter.Q.value = 18;

    this.brakeGain = this.ctx.createGain();
    this.brakeGain.gain.value = 0;

    brakeNoise.connect(this.brakeFilter);
    this.brakeFilter.connect(this.brakeGain);
    this.brakeGain.connect(this.masterGain);
    brakeNoise.start();

    this.started = true;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.42, this.ctx.currentTime, 0.04);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public update(speedMs: number, notch: number, dt: number): void {
    if (!this.started || !this.ctx || !this.motorOsc1 || !this.motorOsc2 || !this.motorGain) {
      return;
    }

    const now = this.ctx.currentTime;
    const speedKmh = speedMs * 3.6;

    // VVVF inverter frequency climbs with speed & sings under power/regen braking
    const isShinkansen =
      this.trainId === 'shinkansen' ||
      this.trainId === 'e5_hayabusa' ||
      this.trainId === 'e7_kagayaki' ||
      this.trainId === 'kyushu800' ||
      this.trainId === 'h5_hokkaido';
    const baseFreq = isShinkansen ? 110 : this.trainId === 'metro' ? 88 : 96;
    const targetF1 = baseFreq + speedKmh * (isShinkansen ? 1.85 : 3.4);
    const targetF2 = targetF1 * (notch > 0 ? 1.5 : 1.25);

    this.motorOsc1.frequency.setTargetAtTime(Math.min(720, targetF1), now, 0.06);
    this.motorOsc2.frequency.setTargetAtTime(Math.min(1150, targetF2), now, 0.06);

    const motorLoad = notch > 0 ? 0.065 + (notch / 4) * 0.095 : notch < 0 && speedKmh > 6 ? 0.06 : 0.015;
    const motorVol = speedKmh > 0.8 ? motorLoad : 0;
    this.motorGain.gain.setTargetAtTime(motorVol, now, 0.08);

    // Wind & rolling noise
    if (this.windGain && this.windFilter) {
      const windIntensity = Math.min(0.45, Math.pow(speedKmh / 240, 1.45) * 0.42 + (speedKmh > 2 ? 0.02 : 0));
      const windFreq = 180 + speedKmh * 3.2;
      this.windGain.gain.setTargetAtTime(windIntensity, now, 0.1);
      this.windFilter.frequency.setTargetAtTime(Math.min(1400, windFreq), now, 0.1);
    }

    // Brake squeal below 32 km/h when braking
    if (this.brakeGain && this.brakeFilter) {
      const squealing = notch < 0 && speedKmh > 1.2 && speedKmh < 32;
      const brakeIntensity = squealing
        ? (Math.abs(notch) / 5) * Math.sin((speedKmh / 32) * Math.PI) * 0.075
        : 0;
      this.brakeGain.gain.setTargetAtTime(brakeIntensity, now, 0.06);
      this.brakeFilter.frequency.setTargetAtTime(2600 + speedKmh * 18, now, 0.08);
    }

    // Rhythmic rail joint clacks
    if (speedMs > 1.2) {
      this.clackAccumulatorM += speedMs * dt;
      const railLength = isShinkansen ? 42 : 22;
      if (this.clackAccumulatorM >= railLength) {
        this.clackAccumulatorM -= railLength;
        this.triggerRailClack(speedMs);
      }
    }
  }

  private triggerRailClack(speedMs: number): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const vol = Math.min(0.22, 0.05 + speedMs * 0.004);
    const secondDelay = Math.max(0.05, Math.min(0.22, 2.2 / Math.max(2, speedMs)));

    for (const offset of [0, secondDelay]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(this.routeId === 'ginza' ? 140 : 115, now + offset);
      osc.frequency.exponentialRampToValueAtTime(42, now + offset + 0.055);

      gain.gain.setValueAtTime(vol, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.065);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.07);
    }
  }

  public playHorn(): void {
    this.init();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    const isShinkansen =
      this.trainId === 'shinkansen' ||
      this.trainId === 'e5_hayabusa' ||
      this.trainId === 'e7_kagayaki' ||
      this.trainId === 'kyushu800' ||
      this.trainId === 'h5_hokkaido';
    const freqs = isShinkansen
      ? [330, 415.3]
      : this.trainId === 'metro'
        ? [349.23, 440]
        : [392, 493.88];

    for (const f of freqs) {
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1250, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.14, now + 0.04);
      gain.gain.setValueAtTime(0.14, now + 0.42);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.68);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.72);
    }
  }

  public playDoorChime(): void {
    this.init();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [
      { f: 783.99, t: 0, d: 0.22 },
      { f: 659.25, t: 0.24, d: 0.36 },
    ];
    for (const n of notes) {
      this.playBellNote(n.f, now + n.t, n.d, 0.14);
    }
  }

  public playHasshaMelody(): void {
    this.init();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    const melodies: Record<RouteId, number[]> = {
      yamanote: [523.25, 659.25, 783.99, 1046.5, 783.99, 880, 1046.5],
      chuo: [587.33, 659.25, 880, 987.77, 880, 1174.66],
      enoshima: [523.25, 587.33, 659.25, 783.99, 659.25, 523.25],
      osaka_loop: [523.25, 587.33, 659.25, 783.99, 880, 783.99, 659.25],
      ginza: [587.33, 739.99, 880, 1174.66, 880, 739.99, 587.33],
      tokaido: [659.25, 783.99, 987.77, 1318.5, 987.77, 1174.66],
      tohoku: [523.25, 783.99, 987.77, 1046.5, 987.77, 1318.5],
      hokuriku: [587.33, 880, 1046.5, 1174.66, 880, 1046.5],
      kyushu: [659.25, 880, 987.77, 1318.5, 1174.66, 987.77],
      hokkaido: [523.25, 659.25, 880, 1174.66, 987.77, 1046.5],
    };

    const seq = melodies[this.routeId] ?? melodies.tokaido;
    seq.forEach((freq, idx) => {
      this.playBellNote(freq, now + idx * 0.21, 0.34, 0.13);
    });
  }

  private playBellNote(freq: number, startTime: number, duration: number, volume: number): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const overtone = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, startTime);
    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(freq * 2, startTime);

    const overtoneGain = this.ctx.createGain();
    overtoneGain.gain.value = 0.22;

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    osc.connect(gain);
    overtone.connect(overtoneGain);
    overtoneGain.connect(gain);
    gain.connect(this.masterGain);

    osc.start(startTime);
    overtone.start(startTime);
    osc.stop(startTime + duration + 0.02);
    overtone.stop(startTime + duration + 0.02);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.started = false;
  }
}
