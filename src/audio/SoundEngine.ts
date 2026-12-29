import type { RouteId, TrainId } from '../types/sim';

// Chill Japanese Lo-Fi Jazz chord progression (Hz):
// Fmaj7 -> Em7 -> Dm7 -> Cmaj9 -> Bbmaj7 -> Am7 -> Gm7 -> C13
const LOFI_CHORDS: Array<{ root: number; notes: number[] }> = [
  { root: 87.31, notes: [174.61, 220.0, 261.63, 329.63] },  // Fmaj7
  { root: 82.41, notes: [164.81, 196.0, 246.94, 293.66] },  // Em7
  { root: 73.42, notes: [146.83, 174.61, 220.0, 261.63] },  // Dm7
  { root: 65.41, notes: [130.81, 164.81, 196.0, 246.94, 293.66] }, // Cmaj9
  { root: 116.54, notes: [174.61, 233.08, 293.66, 349.23] }, // Bbmaj7
  { root: 110.0, notes: [164.81, 220.0, 261.63, 329.63] },  // Am7
  { root: 98.0, notes: [146.83, 196.0, 233.08, 293.66] },   // Gm7
  { root: 65.41, notes: [130.81, 164.81, 233.08, 293.66, 329.63] }, // C13
];

// C major / A minor pentatonic upper melody notes for dreamy Tokyo Lo-Fi sparkles
const LOFI_MELODY_POOL = [392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0];

/**
 * Pure Web Audio API procedural sound synthesizer for authentic Japanese rail audio
 * + chill Japanese Lo-Fi Hip-Hop / Rhodes background music:
 * - Quiet, relaxing VVVF traction motor hum, rail clacks, wind & brake squeal
 * - Dual-tone Japanese air horn, door chime & route-specific Hassha Melody
 * - Procedural 74 BPM Lo-Fi beats (warm Rhodes chords, mellow sub-bass, dusty drums, vinyl warmth)
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private trainBus: GainNode | null = null;
  private lofiBus: GainNode | null = null;
  private lofiFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private motorOsc1: OscillatorNode | null = null;
  private motorOsc2: OscillatorNode | null = null;
  private motorGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private brakeGain: GainNode | null = null;
  private brakeFilter: BiquadFilterNode | null = null;

  private lofiTimer: number | null = null;
  private lofiStep = 0;
  private lofiNextTime = 0;
  private lofiEnabled = true;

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

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();

    // Master output bus
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.88;
    this.masterGain.connect(this.ctx.destination);

    // Quiet, soothing train SFX bus (~62% quieter than before)
    this.trainBus = this.ctx.createGain();
    this.trainBus.gain.value = 0.16;
    this.trainBus.connect(this.masterGain);

    // Warm Lo-Fi music bus (tape-filtered for cozy Tokyo train ride vibe)
    this.lofiBus = this.ctx.createGain();
    this.lofiBus.gain.value = this.lofiEnabled ? 0.32 : 0;

    this.lofiFilter = this.ctx.createBiquadFilter();
    this.lofiFilter.type = 'lowpass';
    this.lofiFilter.frequency.value = 2100;
    this.lofiFilter.Q.value = 0.6;

    this.lofiFilter.connect(this.lofiBus);
    this.lofiBus.connect(this.masterGain);

    // 1) VVVF Electric Traction Motor (soft dual harmonic oscillators)
    this.motorGain = this.ctx.createGain();
    this.motorGain.gain.value = 0;
    const motorFilter = this.ctx.createBiquadFilter();
    motorFilter.type = 'lowpass';
    motorFilter.frequency.value = 820;

    this.motorOsc1 = this.ctx.createOscillator();
    this.motorOsc1.type = 'triangle';
    this.motorOsc1.frequency.value = 90;

    this.motorOsc2 = this.ctx.createOscillator();
    this.motorOsc2.type = 'sine';
    this.motorOsc2.frequency.value = 180;

    this.motorOsc1.connect(motorFilter);
    this.motorOsc2.connect(motorFilter);
    motorFilter.connect(this.motorGain);
    this.motorGain.connect(this.trainBus);
    this.motorOsc1.start();
    this.motorOsc2.start();

    // Shared white noise buffer for wind, brake squeal, vinyl & lo-fi percussion
    const bufferSize = this.ctx.sampleRate * 2;
    this.noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    // 2) Subtle aerodynamic wind & rolling hush
    const windNoise = this.ctx.createBufferSource();
    windNoise.buffer = this.noiseBuffer;
    windNoise.loop = true;

    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 230;
    this.windFilter.Q.value = 0.7;

    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;

    windNoise.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.trainBus);
    windNoise.start();

    // 3) Gentle metallic brake squeal
    const brakeNoise = this.ctx.createBufferSource();
    brakeNoise.buffer = this.noiseBuffer;
    brakeNoise.loop = true;

    this.brakeFilter = this.ctx.createBiquadFilter();
    this.brakeFilter.type = 'bandpass';
    this.brakeFilter.frequency.value = 2850;
    this.brakeFilter.Q.value = 18;

    this.brakeGain = this.ctx.createGain();
    this.brakeGain.gain.value = 0;

    brakeNoise.connect(this.brakeFilter);
    this.brakeFilter.connect(this.brakeGain);
    this.brakeGain.connect(this.trainBus);
    brakeNoise.start();

    // 4) Subtle warm vinyl hiss bed for the Lo-Fi music bus
    const vinylNoise = this.ctx.createBufferSource();
    vinylNoise.buffer = this.noiseBuffer;
    vinylNoise.loop = true;

    const vinylHp = this.ctx.createBiquadFilter();
    vinylHp.type = 'bandpass';
    vinylHp.frequency.value = 3200;
    vinylHp.Q.value = 0.9;

    const vinylGain = this.ctx.createGain();
    vinylGain.gain.value = 0.012;

    vinylNoise.connect(vinylHp);
    vinylHp.connect(vinylGain);
    vinylGain.connect(this.lofiBus);
    vinylNoise.start();

    // Start procedural 74 BPM Japanese Lo-Fi beat scheduler
    this.lofiStep = 0;
    this.lofiNextTime = this.ctx.currentTime + 0.08;
    this.startLofiScheduler();

    this.started = true;
  }

  private startLofiScheduler(): void {
    if (this.lofiTimer !== null) return;
    const bpm = 74;
    const sixteenthDur = 60 / bpm / 4; // ~0.2027s per 16th note

    this.lofiTimer = window.setInterval(() => {
      if (!this.ctx || !this.lofiFilter || !this.lofiEnabled || this.muted) return;
      if (this.ctx.state !== 'running') return;

      // Catch up if tab was backgrounded
      if (this.lofiNextTime < this.ctx.currentTime - 0.5) {
        this.lofiNextTime = this.ctx.currentTime + 0.05;
      }

      while (this.lofiNextTime < this.ctx.currentTime + 0.25) {
        const stepInBar = this.lofiStep % 16;
        // Subtle lo-fi swing on off-beat 16th notes
        const swingOffset = stepInBar % 2 === 1 ? sixteenthDur * 0.14 : 0;
        const t = this.lofiNextTime + swingOffset;

        this.scheduleLofiStep(this.lofiStep, t, sixteenthDur);

        this.lofiNextTime += sixteenthDur;
        this.lofiStep = (this.lofiStep + 1) % (LOFI_CHORDS.length * 16);
      }
    }, 65);
  }

  private scheduleLofiStep(globalStep: number, time: number, stepDur: number): void {
    if (!this.ctx || !this.lofiFilter) return;

    const barIdx = Math.floor(globalStep / 16) % LOFI_CHORDS.length;
    const step = globalStep % 16;
    const chord = LOFI_CHORDS[barIdx];

    // 1) Warm Rhodes electric piano chord on beat 1 (step 0) & gentle ghost stab on step 10
    if (step === 0) {
      this.playRhodesChord(chord.notes, time, stepDur * 14.5, 0.095);
      this.playSubBass(chord.root, time, stepDur * 10.0, 0.18);
    } else if (step === 10) {
      this.playRhodesChord(chord.notes.slice(1), time, stepDur * 5.2, 0.055);
      this.playSubBass(chord.root, time, stepDur * 5.5, 0.13);
    }

    // 2) Soft dusty boom-bap kick (steps 0, 7, 10)
    if (step === 0 || step === 7 || step === 10) {
      this.playLofiKick(time, step === 0 ? 0.24 : 0.16);
    }

    // 3) Soft brushed lo-fi snare / rimshot on beats 2 & 4 (steps 4, 12)
    if (step === 4 || step === 12) {
      this.playLofiSnare(time, 0.11);
    }

    // 4) Gentle closed hi-hat groove on 8th notes
    if (step % 2 === 0) {
      this.playLofiHat(time, step % 4 === 0 ? 0.036 : 0.022);
    }

    // 5) Dreamy Japanese pentatonic melody sparkle on sparse off-beats
    if (step === 3 || step === 6 || step === 11 || step === 14) {
      const hash = (globalStep * 37 + barIdx * 13) % 17;
      if (hash < 7) {
        const note = LOFI_MELODY_POOL[hash];
        this.playRhodesNote(note, time, stepDur * 3.8, 0.048);
      }
    }
  }

  private playRhodesChord(freqs: number[], startTime: number, dur: number, vol: number): void {
    for (let i = 0; i < freqs.length; i++) {
      // Gentle arpeggiated strum (18ms apart) like human fingers on electric piano keys
      this.playRhodesNote(freqs[i], startTime + i * 0.018, dur, vol / Math.sqrt(freqs.length));
    }
  }

  private playRhodesNote(freq: number, startTime: number, dur: number, vol: number): void {
    if (!this.ctx || !this.lofiFilter) return;

    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    // Warm electric piano timbre: sine fundamental + softly detuned triangle overtone
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, startTime);

    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 1.003, startTime);

    const osc2Gain = this.ctx.createGain();
    osc2Gain.gain.value = 0.25;

    gain.gain.setValueAtTime(0.0008, startTime);
    gain.gain.linearRampToValueAtTime(vol, startTime + 0.035);
    gain.gain.exponentialRampToValueAtTime(vol * 0.45, startTime + dur * 0.45);
    gain.gain.exponentialRampToValueAtTime(0.0008, startTime + dur);

    osc1.connect(gain);
    osc2.connect(osc2Gain);
    osc2Gain.connect(gain);
    gain.connect(this.lofiFilter);

    osc1.start(startTime);
    osc2.start(startTime);
    osc1.stop(startTime + dur + 0.03);
    osc2.stop(startTime + dur + 0.03);
  }

  private playSubBass(freq: number, startTime: number, dur: number, vol: number): void {
    if (!this.ctx || !this.lofiFilter) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(vol, startTime + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + dur);

    osc.connect(gain);
    gain.connect(this.lofiFilter);
    osc.start(startTime);
    osc.stop(startTime + dur + 0.02);
  }

  private playLofiKick(startTime: number, vol: number): void {
    if (!this.ctx || !this.lofiFilter) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(112, startTime);
    osc.frequency.exponentialRampToValueAtTime(42, startTime + 0.12);

    gain.gain.setValueAtTime(vol, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.22);

    osc.connect(gain);
    gain.connect(this.lofiFilter);
    osc.start(startTime);
    osc.stop(startTime + 0.24);
  }

  private playLofiSnare(startTime: number, vol: number): void {
    if (!this.ctx || !this.lofiFilter || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1450, startTime);
    filter.Q.value = 1.1;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.13);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.lofiFilter);
    src.start(startTime);
    src.stop(startTime + 0.14);
  }

  private playLofiHat(startTime: number, vol: number): void {
    if (!this.ctx || !this.lofiFilter || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(5200, startTime);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.045);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.lofiFilter);
    src.start(startTime);
    src.stop(startTime + 0.05);
  }

  public setLofiEnabled(enabled: boolean): void {
    this.lofiEnabled = enabled;
    if (this.lofiBus && this.ctx) {
      this.lofiBus.gain.setTargetAtTime(enabled ? 0.32 : 0, this.ctx.currentTime, 0.08);
    }
  }

  public isLofiEnabled(): boolean {
    return this.lofiEnabled;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.88, this.ctx.currentTime, 0.04);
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

    const isShinkansen =
      this.trainId === 'shinkansen' ||
      this.trainId === 'e5_hayabusa' ||
      this.trainId === 'e7_kagayaki' ||
      this.trainId === 'kyushu800' ||
      this.trainId === 'h5_hokkaido';
    const baseFreq = isShinkansen ? 105 : this.trainId === 'metro' ? 84 : 92;
    const targetF1 = baseFreq + speedKmh * (isShinkansen ? 1.65 : 3.0);
    const targetF2 = targetF1 * (notch > 0 ? 1.5 : 1.25);

    this.motorOsc1.frequency.setTargetAtTime(Math.min(620, targetF1), now, 0.06);
    this.motorOsc2.frequency.setTargetAtTime(Math.min(980, targetF2), now, 0.06);

    // Gentle, quiet motor hum
    const motorLoad =
      notch > 0 ? 0.04 + (notch / 4) * 0.055 : notch < 0 && speedKmh > 6 ? 0.035 : 0.01;
    const motorVol = speedKmh > 0.8 ? motorLoad : 0;
    this.motorGain.gain.setTargetAtTime(motorVol, now, 0.08);

    // Soft wind & rolling ambience
    if (this.windGain && this.windFilter) {
      const windIntensity = Math.min(
        0.26,
        Math.pow(speedKmh / 240, 1.45) * 0.24 + (speedKmh > 2 ? 0.012 : 0)
      );
      const windFreq = 160 + speedKmh * 2.6;
      this.windGain.gain.setTargetAtTime(windIntensity, now, 0.1);
      this.windFilter.frequency.setTargetAtTime(Math.min(1100, windFreq), now, 0.1);
    }

    // Subtle brake squeal below 32 km/h when braking
    if (this.brakeGain && this.brakeFilter) {
      const squealing = notch < 0 && speedKmh > 1.2 && speedKmh < 32;
      const brakeIntensity = squealing
        ? (Math.abs(notch) / 5) * Math.sin((speedKmh / 32) * Math.PI) * 0.042
        : 0;
      this.brakeGain.gain.setTargetAtTime(brakeIntensity, now, 0.06);
      this.brakeFilter.frequency.setTargetAtTime(2500 + speedKmh * 16, now, 0.08);
    }

    // Rhythmic soft rail joint clacks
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
    if (!this.ctx || !this.trainBus || this.muted) return;
    const now = this.ctx.currentTime;
    const vol = Math.min(0.14, 0.035 + speedMs * 0.0025);
    const secondDelay = Math.max(0.05, Math.min(0.22, 2.2 / Math.max(2, speedMs)));

    for (const offset of [0, secondDelay]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(this.routeId === 'ginza' ? 135 : 110, now + offset);
      osc.frequency.exponentialRampToValueAtTime(42, now + offset + 0.055);

      gain.gain.setValueAtTime(vol, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.065);

      osc.connect(gain);
      gain.connect(this.trainBus);
      osc.start(now + offset);
      osc.stop(now + offset + 0.07);
    }
  }

  public playHorn(): void {
    this.init();
    if (!this.ctx || !this.trainBus || this.muted) return;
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
      filter.frequency.setValueAtTime(1150, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.18, now + 0.04);
      gain.gain.setValueAtTime(0.18, now + 0.42);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.68);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.trainBus);
      osc.start(now);
      osc.stop(now + 0.72);
    }
  }

  public playDoorChime(): void {
    this.init();
    if (!this.ctx || !this.trainBus || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [
      { f: 783.99, t: 0, d: 0.22 },
      { f: 659.25, t: 0.24, d: 0.36 },
    ];
    for (const n of notes) {
      this.playBellNote(n.f, now + n.t, n.d, 0.22);
    }
  }

  public playHasshaMelody(): void {
    this.init();
    if (!this.ctx || !this.trainBus || this.muted) return;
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
      this.playBellNote(freq, now + idx * 0.21, 0.34, 0.2);
    });
  }

  private playBellNote(freq: number, startTime: number, duration: number, volume: number): void {
    if (!this.ctx || !this.trainBus) return;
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
    gain.connect(this.trainBus);

    osc.start(startTime);
    overtone.start(startTime);
    osc.stop(startTime + duration + 0.02);
    overtone.stop(startTime + duration + 0.02);
  }

  public dispose(): void {
    if (this.lofiTimer !== null) {
      window.clearInterval(this.lofiTimer);
      this.lofiTimer = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.started = false;
  }
}
