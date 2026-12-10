import { clamp, weatherIntensity } from "@/lib/weather/tuning";
import type { Faction, WeatherShares } from "@/lib/weather/types";

interface MelodyEvent {
  /** Beat offset inside 32-beat (8-bar) loop */
  beat: number;
  /** MIDI note number */
  midi: number;
  /** Duration in beats */
  dur: number;
}

// Fixed 86 BPM (tempo NEVER changes)
const BPM = 86;
const BEAT_SEC = 60 / BPM;
const LOOP_BEATS = 32;
const MAX_SFX_VOICES_PER_SEC = 18;

// "London Bridge Is Falling Down" in D Major (public domain)
const LONDON_BRIDGE_MELODY: MelodyEvent[] = [
  // Bar 1 (D): Lon-don Bridge is
  { beat: 0, midi: 69, dur: 1.5 }, // A4
  { beat: 1.5, midi: 71, dur: 0.5 }, // B4
  { beat: 2, midi: 69, dur: 1 }, // A4
  { beat: 3, midi: 67, dur: 1 }, // G4
  // Bar 2 (D): fall-ing down,
  { beat: 4, midi: 66, dur: 1 }, // F#4
  { beat: 5, midi: 67, dur: 1 }, // G4
  { beat: 6, midi: 69, dur: 2 }, // A4
  // Bar 3 (A7): fall-ing down,
  { beat: 8, midi: 64, dur: 1 }, // E4
  { beat: 9, midi: 66, dur: 1 }, // F#4
  { beat: 10, midi: 67, dur: 2 }, // G4
  // Bar 4 (D): fall-ing down.
  { beat: 12, midi: 66, dur: 1 }, // F#4
  { beat: 13, midi: 67, dur: 1 }, // G4
  { beat: 14, midi: 69, dur: 2 }, // A4
  // Bar 5 (D): Lon-don Bridge is
  { beat: 16, midi: 69, dur: 1.5 }, // A4
  { beat: 17.5, midi: 71, dur: 0.5 }, // B4
  { beat: 18, midi: 69, dur: 1 }, // A4
  { beat: 19, midi: 67, dur: 1 }, // G4
  // Bar 6 (D): fall-ing down,
  { beat: 20, midi: 66, dur: 1 }, // F#4
  { beat: 21, midi: 67, dur: 1 }, // G4
  { beat: 22, midi: 69, dur: 2 }, // A4
  // Bar 7 (A7): My fair
  { beat: 24, midi: 64, dur: 2 }, // E4
  { beat: 26, midi: 69, dur: 2 }, // A4
  // Bar 8 (D): la-dy.
  { beat: 28, midi: 66, dur: 1 }, // F#4
  { beat: 29, midi: 62, dur: 3 }, // D4
];

// Bar-by-bar chord voicing for Sun warm pad (8 bars, 4 beats each)
const BAR_CHORDS: number[][] = [
  [50, 57, 62, 66], // Bar 1: D major
  [50, 57, 62, 66], // Bar 2: D major
  [45, 52, 57, 61, 67], // Bar 3: A7
  [50, 57, 62, 66], // Bar 4: D major
  [50, 57, 62, 66], // Bar 5: D major
  [50, 57, 62, 66], // Bar 6: D major
  [45, 52, 57, 61, 67], // Bar 7: A7
  [50, 57, 62, 66], // Bar 8: D major
];

const RAIN_PENTATONIC_MIDI = [74, 76, 78, 81, 83, 86, 88, 90]; // High D major pentatonic

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function createReverbImpulse(
  ctx: AudioContext,
  durationSec = 4.4,
  decay = 2.6,
): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * durationSec);
  const buffer = ctx.createBuffer(2, length, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const white = Math.random() * 2 - 1;
      // Gentle dark lowpass smoothing for lush foggy tail
      lp = lp * 0.72 + white * 0.28;
      data[i] = lp * Math.pow(1 - t, decay);
    }
  }
  return buffer;
}

function createRainNoiseBuffer(ctx: AudioContext, seconds = 2.5): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * seconds);
  const buffer = ctx.createBuffer(1, length, rate);
  const data = buffer.getChannelData(0);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + white * 0.029;
    b1 = 0.985 * b1 + white * 0.032;
    b2 = 0.95 * b2 + white * 0.048;
    data[i] = (b0 + b1 + b2 + white * 0.14) * 0.55;
  }
  return buffer;
}

export class WeatherAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private sunShelf: BiquadFilterNode | null = null;
  private rainDelay: DelayNode | null = null;
  private rainDelayWet: GainNode | null = null;
  private rainDelayFeedback: GainNode | null = null;
  private rainNoiseGain: GainNode | null = null;
  private fogReverb: ConvolverNode | null = null;
  private fogReverbWet: GainNode | null = null;
  private padBus: GainNode | null = null;

  private schedulerId: number | null = null;
  private loopStartTime = 0;
  private lastScheduledStep = -1;
  private lastScheduledBar = -1;
  private lastFoghornTime = 0;

  private shares: WeatherShares = { rain: 0.34, fog: 0.33, sun: 0.33 };
  private muted = false;
  private stageMode = false;
  private volume = 0.72;
  private unlocked = false;

  // Rolling 1-second timestamps for 18 voices/sec cap + glitch shatter detection
  private recentVoiceTimestamps: number[] = [];
  private onFoghornCallback: (() => void) | null = null;

  constructor(options?: { stageMode?: boolean; onFoghorn?: () => void }) {
    this.stageMode = Boolean(options?.stageMode);
    this.onFoghornCallback = options?.onFoghorn ?? null;
  }

  public isUnlocked(): boolean {
    return this.unlocked;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setStageMode(stageMode: boolean): void {
    this.stageMode = stageMode;
    this.applyVolumeState();
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyVolumeState();
  }

  public setVolume(vol: number): void {
    this.volume = clamp(vol, 0, 1);
    this.applyVolumeState();
  }

  /**
   * Must be called synchronously inside a user gesture handler (iOS Safari requirement).
   */
  public unlock(): void {
    if (typeof window === "undefined") return;

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      // Master compressor preventing distortion during crowd surges
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 8;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.16;

      const masterGain = ctx.createGain();
      masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain = masterGain;

      masterGain.connect(compressor);
      compressor.connect(ctx.destination);

      // Music bus -> Rain lowpass -> Sun highshelf -> Master
      const musicBus = ctx.createGain();
      musicBus.gain.value = this.stageMode ? 0 : 0.72;
      this.musicBus = musicBus;

      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = "lowpass";
      rainFilter.frequency.value = 7200;
      rainFilter.Q.value = 0.7;
      this.rainFilter = rainFilter;

      const sunShelf = ctx.createBiquadFilter();
      sunShelf.type = "highshelf";
      sunShelf.frequency.value = 2400;
      sunShelf.gain.value = 0;
      this.sunShelf = sunShelf;

      musicBus.connect(rainFilter);
      rainFilter.connect(sunShelf);
      sunShelf.connect(masterGain);

      // Rain pitter-patter delay send
      const rainDelay = ctx.createDelay(1.0);
      rainDelay.delayTime.value = BEAT_SEC * 0.375; // Dotted 16th/8th raindrop echo
      const rainDelayFeedback = ctx.createGain();
      rainDelayFeedback.gain.value = 0.18;
      const rainDelayWet = ctx.createGain();
      rainDelayWet.gain.value = 0.0;
      rainFilter.connect(rainDelay);
      rainDelay.connect(rainDelayFeedback);
      rainDelayFeedback.connect(rainDelay);
      rainDelay.connect(rainDelayWet);
      rainDelayWet.connect(masterGain);
      this.rainDelay = rainDelay;
      this.rainDelayFeedback = rainDelayFeedback;
      this.rainDelayWet = rainDelayWet;

      // Fog 4.4s Convolution Reverb send
      const fogReverb = ctx.createConvolver();
      fogReverb.buffer = createReverbImpulse(ctx, 4.4, 2.5);
      const fogReverbWet = ctx.createGain();
      fogReverbWet.gain.value = 0.08;
      sunShelf.connect(fogReverb);
      fogReverb.connect(fogReverbWet);
      fogReverbWet.connect(masterGain);
      this.fogReverb = fogReverb;
      this.fogReverbWet = fogReverbWet;

      // Sun warm chord pad bus
      const padBus = ctx.createGain();
      padBus.gain.value = 0.0;
      padBus.connect(sunShelf);
      this.padBus = padBus;

      // Subtle continuous rain ambience noise bed
      const rainNoise = ctx.createBufferSource();
      rainNoise.buffer = createRainNoiseBuffer(ctx, 2.5);
      rainNoise.loop = true;
      const rainNoiseFilter = ctx.createBiquadFilter();
      rainNoiseFilter.type = "bandpass";
      rainNoiseFilter.frequency.value = 1550;
      rainNoiseFilter.Q.value = 0.65;
      const rainNoiseGain = ctx.createGain();
      rainNoiseGain.gain.value = 0;
      rainNoise.connect(rainNoiseFilter);
      rainNoiseFilter.connect(rainNoiseGain);
      rainNoiseGain.connect(masterGain);
      rainNoise.start();
      this.rainNoiseGain = rainNoiseGain;

      // Dedicated SFX bus (remains ultra-light in ?stage=1 mode)
      const sfxBus = ctx.createGain();
      sfxBus.gain.value = this.stageMode ? 0.14 : 0.85;
      sfxBus.connect(masterGain);
      // Also lightly feed fog reverb for atmospheric tail
      sfxBus.connect(fogReverb);
      this.sfxBus = sfxBus;

      this.loopStartTime = ctx.currentTime + 0.08;
      this.lastScheduledStep = -1;
      this.lastScheduledBar = -1;
      this.lastFoghornTime = ctx.currentTime;

      this.startScheduler();
    }

    if (this.ctx && this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
    this.unlocked = true;
    this.applyVolumeState();
  }

  private applyVolumeState(): void {
    if (!this.ctx || !this.masterGain || !this.musicBus || !this.sfxBus) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(
      this.muted ? 0 : this.volume,
      now,
      0.04,
    );
    // In ?stage=1 mode, audience phone mutes the main loop so big screen owns the room PA
    this.musicBus.gain.setTargetAtTime(this.stageMode ? 0 : 0.72, now, 0.08);
    this.sfxBus.gain.setTargetAtTime(this.stageMode ? 0.14 : 0.85, now, 0.08);
  }

  public updateShares(shares: WeatherShares): void {
    this.shares = { ...shares };
    if (!this.ctx || !this.unlocked) return;

    const now = this.ctx.currentTime;
    const rainInt = weatherIntensity(shares.rain);
    const fogInt = weatherIntensity(shares.fog);
    const sunInt = weatherIntensity(shares.sun);

    // Rain: progressively muffled low-pass ("listening through rain-streaked glass")
    if (this.rainFilter) {
      const targetFreq = 8200 - rainInt * 7450 + sunInt * 2600;
      this.rainFilter.frequency.setTargetAtTime(
        clamp(targetFreq, 640, 11500),
        now,
        0.15,
      );
    }
    if (this.rainDelayWet && this.rainDelayFeedback) {
      this.rainDelayWet.gain.setTargetAtTime(rainInt * 0.34, now, 0.2);
      this.rainDelayFeedback.gain.setTargetAtTime(
        0.16 + rainInt * 0.32,
        now,
        0.2,
      );
    }
    if (this.rainNoiseGain) {
      this.rainNoiseGain.gain.setTargetAtTime(
        this.stageMode ? 0 : rainInt * 0.055,
        now,
        0.25,
      );
    }

    // Fog: 4.4s convolution reverb wet send
    if (this.fogReverbWet) {
      this.fogReverbWet.gain.setTargetAtTime(
        0.08 + fogInt * 0.78,
        now,
        0.2,
      );
    }

    // Sun: high-shelf lift + warm chord pad swell
    if (this.sunShelf) {
      this.sunShelf.gain.setTargetAtTime(
        sunInt * 6.5 - rainInt * 2.5,
        now,
        0.18,
      );
    }
    if (this.padBus) {
      this.padBus.gain.setTargetAtTime(
        this.stageMode ? 0 : sunInt * 0.34,
        now,
        0.28,
      );
    }

    // Fog > 60%: occasional distant low Thames fifth foghorn
    if (
      !this.stageMode &&
      !this.muted &&
      shares.fog > 0.6 &&
      now - this.lastFoghornTime > 11.5
    ) {
      this.lastFoghornTime = now + Math.random() * 4.5;
      this.playFoghorn(now + 0.05);
    }
  }

  private startScheduler(): void {
    if (this.schedulerId !== null) return;
    this.schedulerId = window.setInterval(() => this.tickScheduler(), 50);
  }

  private tickScheduler(): void {
    if (!this.ctx || this.ctx.state !== "running") return;
    if (this.stageMode || this.muted) return;

    const now = this.ctx.currentTime;
    const lookAhead = 0.14;
    const elapsedBeats = (now - this.loopStartTime) / BEAT_SEC;
    if (elapsedBeats < -1) return;

    const currentCycle = Math.floor(Math.max(0, elapsedBeats) / LOOP_BEATS);
    const beatInLoop = ((elapsedBeats % LOOP_BEATS) + LOOP_BEATS) % LOOP_BEATS;

    // Schedule melody notes within lookahead
    for (let i = 0; i < LONDON_BRIDGE_MELODY.length; i++) {
      const ev = LONDON_BRIDGE_MELODY[i];
      const absStep = currentCycle * LONDON_BRIDGE_MELODY.length + i;
      const noteTime =
        this.loopStartTime + (currentCycle * LOOP_BEATS + ev.beat) * BEAT_SEC;

      if (
        absStep > this.lastScheduledStep &&
        noteTime >= now - 0.02 &&
        noteTime <= now + lookAhead
      ) {
        this.scheduleCelestaNote(ev.midi, noteTime, ev.dur * BEAT_SEC);
        this.lastScheduledStep = absStep;
      }
    }

    // Schedule bar-level warm Sun chord pad (never changes tempo)
    const barIdx = Math.floor(beatInLoop / 4);
    const absBar = currentCycle * 8 + barIdx;
    const barStartTime =
      this.loopStartTime + (currentCycle * LOOP_BEATS + barIdx * 4) * BEAT_SEC;

    if (
      absBar > this.lastScheduledBar &&
      barStartTime >= now - 0.04 &&
      barStartTime <= now + lookAhead
    ) {
      this.scheduleSunChordPad(BAR_CHORDS[barIdx], barStartTime, 4 * BEAT_SEC);
      this.lastScheduledBar = absBar;
    }
  }

  private scheduleCelestaNote(
    midi: number,
    time: number,
    durSec: number,
  ): void {
    if (!this.ctx || !this.musicBus) return;
    const ctx = this.ctx;
    const fogInt = weatherIntensity(this.shares.fog);
    const sunShare = this.shares.sun;

    // Slow LFO pitch drift in Fog
    const driftCents =
      fogInt > 0.02
        ? Math.sin(time * 1.35) * (28 * fogInt)
        : 0;

    const baseFreq = midiToHz(midi);

    // Warm electric celesta / music-box fundamental
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(baseFreq, time);
    if (driftCents !== 0) {
      osc.detune.setValueAtTime(driftCents, time);
      osc.detune.linearRampToValueAtTime(-driftCents * 0.7, time + durSec);
    }

    // Soft bell overtone (2x harmonic)
    const overtone = ctx.createOscillator();
    overtone.type = "triangle";
    overtone.frequency.setValueAtTime(baseFreq * 2, time);
    if (driftCents !== 0) {
      overtone.detune.setValueAtTime(driftCents * 1.1, time);
    }

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(0.24, time + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0008, time + Math.max(0.45, durSec * 1.45));

    const overGain = ctx.createGain();
    overGain.gain.setValueAtTime(0.0001, time);
    overGain.gain.linearRampToValueAtTime(0.055, time + 0.008);
    overGain.gain.exponentialRampToValueAtTime(0.0005, time + Math.max(0.25, durSec * 0.7));

    osc.connect(env);
    overtone.connect(overGain);
    overGain.connect(env);
    env.connect(this.musicBus);

    const stopAt = time + Math.max(0.6, durSec * 1.6);
    osc.start(time);
    overtone.start(time);
    osc.stop(stopAt);
    overtone.stop(stopAt);

    // Sun > 55%: crystalline high-octave shimmer harmonic
    if (sunShare > 0.55) {
      const shimmerAmt = clamp((sunShare - 0.55) / 0.35, 0, 1);
      const hi = ctx.createOscillator();
      hi.type = "sine";
      hi.frequency.setValueAtTime(midiToHz(midi + 12), time);
      const hiEnv = ctx.createGain();
      hiEnv.gain.setValueAtTime(0.0001, time);
      hiEnv.gain.linearRampToValueAtTime(0.08 * shimmerAmt, time + 0.015);
      hiEnv.gain.exponentialRampToValueAtTime(0.0005, time + Math.max(0.4, durSec * 1.2));
      hi.connect(hiEnv);
      hiEnv.connect(this.musicBus);
      hi.start(time);
      hi.stop(time + Math.max(0.5, durSec * 1.3));
    }
  }

  private scheduleSunChordPad(
    chordMidis: number[],
    time: number,
    durSec: number,
  ): void {
    if (!this.ctx || !this.padBus) return;
    if (this.shares.sun < 0.18) return;
    const ctx = this.ctx;

    for (const midi of chordMidis) {
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(midiToHz(midi), time);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(0.065, time + 0.65);
      env.gain.setValueAtTime(0.055, time + durSec - 0.5);
      env.gain.exponentialRampToValueAtTime(0.0005, time + durSec + 0.35);

      osc.connect(env);
      env.connect(this.padBus);
      osc.start(time);
      osc.stop(time + durSec + 0.45);
    }
  }

  private playFoghorn(time: number): void {
    if (!this.ctx || !this.masterGain || !this.fogReverb) return;
    const ctx = this.ctx;
    this.onFoghornCallback?.();

    // Distant low Thames perfect fifth: D2 (73.4Hz) + A2 (110Hz)
    const freqs = [73.42, 110.0];
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(290, time);
    filter.Q.value = 1.8;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(0.16, time + 0.75);
    env.gain.setValueAtTime(0.14, time + 2.1);
    env.gain.exponentialRampToValueAtTime(0.0005, time + 3.6);

    filter.connect(env);
    env.connect(this.masterGain);
    env.connect(this.fogReverb);

    for (const f of freqs) {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(f, time);
      osc.frequency.linearRampToValueAtTime(f * 0.985, time + 3.2);
      osc.connect(filter);
      osc.start(time);
      osc.stop(time + 3.7);
    }
  }

  /**
   * Distant low muffled thunder triggered alongside Shard lightning flash (> 65% rain)
   */
  public playThunder(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.stageMode) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = createRainNoiseBuffer(ctx, 2.4);

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(140, now);
    lp.frequency.exponentialRampToValueAtTime(48, now + 2.0);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.26, now + 0.14);
    env.gain.exponentialRampToValueAtTime(0.0008, now + 2.2);

    src.connect(lp);
    lp.connect(env);
    env.connect(this.masterGain);
    src.start(now);
    src.stop(now + 2.3);
  }

  /**
   * Cast short SFX with 18 voices/sec cap + automatic stereo glitch shatter in high-density crowd rushes.
   */
  public playCastSfx(
    faction: Faction,
    options?: { isRemote?: boolean; rubSpeed?: number },
  ): void {
    if (!this.ctx || !this.sfxBus || this.muted) return;
    if (this.stageMode && options?.isRemote) return;

    const nowMs = performance.now();
    this.recentVoiceTimestamps = this.recentVoiceTimestamps.filter(
      (t) => nowMs - t < 1000,
    );
    if (this.recentVoiceTimestamps.length >= MAX_SFX_VOICES_PER_SEC) {
      return;
    }
    this.recentVoiceTimestamps.push(nowMs);

    const density = this.recentVoiceTimestamps.length;
    const glitchShatter = density >= 8;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const remoteGain = options?.isRemote ? 0.42 : 1.0;

    // Optional stereo panner (wide stereo scatter during glitch shatter)
    const panner =
      typeof ctx.createStereoPanner === "function"
        ? ctx.createStereoPanner()
        : null;
    if (panner) {
      panner.pan.setValueAtTime(
        glitchShatter ? (Math.random() * 2 - 1) * 0.88 : (Math.random() - 0.5) * 0.35,
        now,
      );
      panner.connect(this.sfxBus);
    }
    const dest = panner ?? this.sfxBus;

    if (faction === "rain") {
      // Sparkling high celesta / glockenspiel ping
      const midi =
        RAIN_PENTATONIC_MIDI[
          Math.floor(Math.random() * RAIN_PENTATONIC_MIDI.length)
        ];
      const freq = midiToHz(midi) * (glitchShatter ? 1 + (Math.random() - 0.5) * 0.12 : 1);
      const osc = ctx.createOscillator();
      osc.type = glitchShatter ? "square" : "sine";
      osc.frequency.setValueAtTime(freq, now);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.14 * remoteGain, now + 0.005);
      env.gain.exponentialRampToValueAtTime(
        0.0005,
        now + (glitchShatter ? 0.09 : 0.32),
      );

      osc.connect(env);
      env.connect(dest);
      osc.start(now);
      osc.stop(now + (glitchShatter ? 0.1 : 0.35));
    } else if (faction === "fog") {
      // Metallic wind-chime shimmer
      const base = 520 + Math.random() * 340;
      const ratios = glitchShatter ? [1, 2.76] : [1, 2.02, 2.756];
      for (const ratio of ratios) {
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.setValueAtTime(base * ratio, now);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(
          (0.065 / ratios.length) * remoteGain,
          now + 0.014,
        );
        env.gain.exponentialRampToValueAtTime(
          0.0005,
          now + (glitchShatter ? 0.14 : 0.72),
        );
        osc.connect(env);
        env.connect(dest);
        osc.start(now);
        osc.stop(now + (glitchShatter ? 0.16 : 0.76));
      }
    } else {
      // Warm harmonic sun glide climbing with rub speed
      const speedNorm = clamp((options?.rubSpeed ?? 0.35), 0, 1.5);
      const startFreq = 330 + speedNorm * 240;
      const endFreq = startFreq * (1.28 + speedNorm * 0.25);

      const osc = ctx.createOscillator();
      osc.type = glitchShatter ? "sawtooth" : "triangle";
      osc.frequency.setValueAtTime(startFreq, now);
      osc.frequency.exponentialRampToValueAtTime(
        endFreq,
        now + (glitchShatter ? 0.08 : 0.24),
      );

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.11 * remoteGain, now + 0.015);
      env.gain.exponentialRampToValueAtTime(
        0.0005,
        now + (glitchShatter ? 0.11 : 0.36),
      );

      osc.connect(env);
      env.connect(dest);
      osc.start(now);
      osc.stop(now + (glitchShatter ? 0.13 : 0.39));
    }
  }

  /**
   * Deep resonant Big Ben metallic bell strike for the 30-second battle verdict finale.
   */
  public playBigBenChime(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Big Ben's famous deep E2 (82.41 Hz) strike + Westminster metallic partials
    const partials: Array<[number, number, number]> = [
      [82.41, 0.34, 5.2], // Hum tone (E2)
      [164.81, 0.38, 4.4], // Strike prime (E3)
      [196.0, 0.2, 3.2], // Minor third partial (G3)
      [246.94, 0.18, 2.8], // Fifth (B3)
      [329.63, 0.22, 2.3], // Nominal octave (E4)
      [493.88, 0.1, 1.6], // Upper metallic ring
      [659.25, 0.06, 1.1], // Clapper brilliance
    ];

    const chimeGain = ctx.createGain();
    chimeGain.gain.setValueAtTime(0.95, now);
    chimeGain.connect(this.masterGain);
    if (this.fogReverb) {
      chimeGain.connect(this.fogReverb);
    }

    for (const [freq, amp, decay] of partials) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(amp, now + 0.008);
      env.gain.exponentialRampToValueAtTime(0.0004, now + decay);

      osc.connect(env);
      env.connect(chimeGain);
      osc.start(now);
      osc.stop(now + decay + 0.1);
    }
  }

  public dispose(): void {
    if (this.schedulerId !== null) {
      window.clearInterval(this.schedulerId);
      this.schedulerId = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
