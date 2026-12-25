import type { LandmarkInstrument, PhenomenonKind } from "@/lib/weather/ensemble";
import type { DemoTuning } from "@/lib/weather/tuning";
import type { Faction, WeatherShares } from "@/lib/weather/types";

const NOTE = {
  D2: 73.42,
  A2: 110.0,
  D3: 146.83,
  E3: 164.81,
  Fs3: 185.0,
  G3: 196.0,
  A3: 220.0,
  B3: 246.94,
  Cs4: 277.18,
  D4: 293.66,
  E4: 329.63,
  Fs4: 369.99,
  G4: 392.0,
  A4: 440.0,
  B4: 493.88,
  Cs5: 554.37,
  D5: 587.33,
  E5: 659.25,
  Fs5: 739.99,
  G5: 783.99,
  A5: 880.0,
  B5: 987.77,
  D6: 1174.66,
  E6: 1318.51,
  Fs6: 1479.98,
  A6: 1760.0,
} as const;

const LONDON_BRIDGE: Array<[number, number, number, number]> = [
  [0.0, NOTE.A4, 1.4, 0.9],
  [1.5, NOTE.B4, 0.45, 0.72],
  [2.0, NOTE.A4, 0.9, 0.8],
  [3.0, NOTE.G4, 0.9, 0.78],
  [4.0, NOTE.Fs4, 0.9, 0.85],
  [5.0, NOTE.G4, 0.9, 0.8],
  [6.0, NOTE.A4, 1.85, 0.92],
  [8.0, NOTE.E4, 0.9, 0.82],
  [9.0, NOTE.Fs4, 0.9, 0.8],
  [10.0, NOTE.G4, 1.85, 0.88],
  [12.0, NOTE.Fs4, 0.9, 0.82],
  [13.0, NOTE.G4, 0.9, 0.84],
  [14.0, NOTE.A4, 1.85, 0.92],
  [16.0, NOTE.A4, 1.4, 0.92],
  [17.5, NOTE.B4, 0.45, 0.75],
  [18.0, NOTE.A4, 0.9, 0.82],
  [19.0, NOTE.G4, 0.9, 0.8],
  [20.0, NOTE.Fs4, 0.9, 0.86],
  [21.0, NOTE.G4, 0.9, 0.82],
  [22.0, NOTE.A4, 1.85, 0.92],
  [24.0, NOTE.E4, 1.85, 0.84],
  [26.0, NOTE.A4, 1.85, 0.88],
  [28.0, NOTE.Fs4, 0.95, 0.85],
  [29.0, NOTE.D4, 2.75, 0.95],
];

const SUN_CHORDS: number[][] = [
  [NOTE.D3, NOTE.A3, NOTE.Fs4, NOTE.Cs5],
  [NOTE.D3, NOTE.A3, NOTE.Fs4, NOTE.E5],
  [NOTE.A3, NOTE.E4, NOTE.G4, NOTE.Cs5],
  [NOTE.D3, NOTE.A3, NOTE.Fs4, NOTE.Cs5],
  [NOTE.D3, NOTE.A3, NOTE.Fs4, NOTE.E5],
  [NOTE.G3, NOTE.D4, NOTE.B4, NOTE.Fs5],
  [NOTE.A3, NOTE.E4, NOTE.A4, NOTE.Cs5],
  [NOTE.D3, NOTE.A3, NOTE.Fs4, NOTE.D5],
];

export interface CastSfxOptions {
  fromBottomBreath?: boolean;
  shakeDir?: number;
  sunFriction?: number;
}

export class MuseumAudioEngine {
  public ctx: AudioContext | null = null;
  public ready = false;
  public soundEnabled = false;
  public audioUnlocked = false;
  public stagePhoneSilentMelody = false;

  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private melodyInput: GainNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private sunShelf: BiquadFilterNode | null = null;
  private rainDelaySend: GainNode | null = null;
  private fogReverbSend: GainNode | null = null;
  private fogDriftLfoGain: GainNode | null = null;
  private sunPadGain: GainNode | null = null;
  private sunPadOscs: OscillatorNode[] = [];
  private rainBedGain: GainNode | null = null;
  private fogBedGain: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private noiseBuf: AudioBuffer | null = null;

  private nextLoopStart = 0;
  private noteIdx = 0;
  private schedulerId: number | null = null;
  private sfxTriggerTimes: number[] = [];

  private getTuning: () => DemoTuning;
  private getPower: () => WeatherShares;
  private onFoghorn?: () => void;
  private onBigBen?: () => void;

  constructor(opts: {
    getTuning: () => DemoTuning;
    getPower: () => WeatherShares;
    stagePhoneSilentMelody?: boolean;
    onFoghorn?: () => void;
    onBigBen?: () => void;
  }) {
    this.getTuning = opts.getTuning;
    this.getPower = opts.getPower;
    this.stagePhoneSilentMelody = Boolean(opts.stagePhoneSilentMelody);
    this.onFoghorn = opts.onFoghorn;
    this.onBigBen = opts.onBigBen;
  }

  public init(): void {
    if (this.ready || typeof window === "undefined") return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;
    const tuning = this.getTuning();

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 18;
    comp.ratio.value = 6;
    comp.attack.value = 0.004;
    comp.release.value = 0.16;

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.0001;
    comp.connect(masterGain);
    masterGain.connect(ctx.destination);
    this.compressor = comp;
    this.masterGain = masterGain;

    const melodyInput = ctx.createGain();
    melodyInput.gain.value = tuning.audio.melodyGain;
    this.melodyInput = melodyInput;

    const driftDelay = ctx.createDelay(0.1);
    driftDelay.delayTime.value = 0.016;
    const driftLfo = ctx.createOscillator();
    driftLfo.type = "sine";
    driftLfo.frequency.value = 0.24;
    const driftLfoGain = ctx.createGain();
    driftLfoGain.gain.value = 0.0002;
    driftLfo.connect(driftLfoGain);
    driftLfoGain.connect(driftDelay.delayTime);
    driftLfo.start();
    this.fogDriftLfoGain = driftLfoGain;

    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = "lowpass";
    rainFilter.frequency.value = 3400;
    rainFilter.Q.value = 0.85;
    this.rainFilter = rainFilter;

    const sunShelf = ctx.createBiquadFilter();
    sunShelf.type = "highshelf";
    sunShelf.frequency.value = 2200;
    sunShelf.gain.value = 0;
    this.sunShelf = sunShelf;

    melodyInput.connect(driftDelay);
    driftDelay.connect(rainFilter);
    rainFilter.connect(sunShelf);
    sunShelf.connect(comp);

    const rainDelaySend = ctx.createGain();
    rainDelaySend.gain.value = 0.1;
    const delayL = ctx.createDelay(1.0);
    delayL.delayTime.value = 0.348;
    const delayFb = ctx.createGain();
    delayFb.gain.value = 0.44;
    const delayTone = ctx.createBiquadFilter();
    delayTone.type = "bandpass";
    delayTone.frequency.value = 1350;
    delayTone.Q.value = 1.1;

    sunShelf.connect(rainDelaySend);
    rainDelaySend.connect(delayL);
    delayL.connect(delayTone);
    delayTone.connect(delayFb);
    delayFb.connect(delayL);
    delayTone.connect(comp);
    this.rainDelaySend = rainDelaySend;

    const convolver = ctx.createConvolver();
    convolver.buffer = this.createImpulseResponse(ctx, 4.4, 2.6);
    this.reverbNode = convolver;

    const fogReverbSend = ctx.createGain();
    fogReverbSend.gain.value = 0.22;
    const reverbDamp = ctx.createBiquadFilter();
    reverbDamp.type = "lowpass";
    reverbDamp.frequency.value = 2300;

    sunShelf.connect(fogReverbSend);
    fogReverbSend.connect(convolver);
    convolver.connect(reverbDamp);
    reverbDamp.connect(comp);
    this.fogReverbSend = fogReverbSend;

    const sfxBus = ctx.createGain();
    sfxBus.gain.value = tuning.audio.castSfxGain;
    const sfxReverbSend = ctx.createGain();
    sfxReverbSend.gain.value = 0.4;
    sfxBus.connect(comp);
    sfxBus.connect(sfxReverbSend);
    sfxReverbSend.connect(convolver);
    this.sfxBus = sfxBus;

    const sunPadGain = ctx.createGain();
    sunPadGain.gain.value = 0.0001;
    const sunPadFilter = ctx.createBiquadFilter();
    sunPadFilter.type = "lowpass";
    sunPadFilter.frequency.value = 1300;
    sunPadFilter.connect(sunPadGain);
    sunPadGain.connect(comp);
    sunPadGain.connect(convolver);
    this.sunPadGain = sunPadGain;

    this.sunPadOscs = SUN_CHORDS[0].map((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? "sine" : "triangle";
      osc.frequency.value = freq;
      osc.detune.value = (idx - 1.5) * 4.5;
      const vGain = ctx.createGain();
      vGain.gain.value = idx === 0 ? 0.26 : 0.14;
      osc.connect(vGain);
      vGain.connect(sunPadFilter);
      osc.start();
      return osc;
    });

    const noiseBuf = this.createNoiseBuffer(ctx, 3.0);
    this.noiseBuf = noiseBuf;

    const rainNoise = ctx.createBufferSource();
    rainNoise.buffer = noiseBuf;
    rainNoise.loop = true;
    const rainBand = ctx.createBiquadFilter();
    rainBand.type = "bandpass";
    rainBand.frequency.value = 2800;
    rainBand.Q.value = 0.6;
    const rainBedGain = ctx.createGain();
    rainBedGain.gain.value = 0.0001;
    rainNoise.connect(rainBand);
    rainBand.connect(rainBedGain);
    rainBedGain.connect(comp);
    rainNoise.start();
    this.rainBedGain = rainBedGain;

    const fogNoise = ctx.createBufferSource();
    fogNoise.buffer = noiseBuf;
    fogNoise.loop = true;
    const fogLow = ctx.createBiquadFilter();
    fogLow.type = "bandpass";
    fogLow.frequency.value = 320;
    fogLow.Q.value = 1.9;
    const fogBedGain = ctx.createGain();
    fogBedGain.gain.value = 0.0001;
    fogNoise.connect(fogLow);
    fogLow.connect(fogBedGain);
    fogBedGain.connect(comp);
    fogNoise.start();
    this.fogBedGain = fogBedGain;

    this.nextLoopStart = ctx.currentTime + 0.08;
    this.noteIdx = 0;
    this.ready = true;
    this.schedulerId = window.setInterval(() => this.scheduleMelody(), 25);
  }

  private createImpulseResponse(
    ctx: AudioContext,
    duration: number,
    decay: number,
  ): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * duration);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, decay);
        const raw = (Math.random() * 2 - 1) * env;
        lp = lp * 0.72 + raw * 0.28;
        data[i] = lp;
      }
    }
    return buf;
  }

  private createNoiseBuffer(ctx: AudioContext, duration: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * duration);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.18) * 0.35;
    }
    return buf;
  }

  public setEnabled(on: boolean): void {
    if (on && !this.ready) this.init();
    if (!this.ctx || !this.masterGain) return;
    if (on && this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
    this.soundEnabled = on;
    this.audioUnlocked = true;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(
      on ? this.getTuning().audio.masterVolume : 0.0001,
      now,
      0.08,
    );
  }

  private scheduleMelody(): void {
    if (!this.ready || !this.soundEnabled || !this.ctx) return;
    const ctx = this.ctx;
    const beatSec = 60 / this.getTuning().audio.tempoBpm;
    const loopBeats = 32;
    const lookahead = 0.14;

    // Catch up if browser backgrounded tab for a while
    if (this.nextLoopStart < ctx.currentTime - loopBeats * beatSec) {
      this.nextLoopStart = ctx.currentTime + 0.05;
      this.noteIdx = 0;
    }

    while (true) {
      const [beatOffset, freq, durBeats, vel] = LONDON_BRIDGE[this.noteIdx];
      const noteTime = this.nextLoopStart + beatOffset * beatSec;
      if (noteTime > ctx.currentTime + lookahead) break;

      if (noteTime >= ctx.currentTime - 0.05 && !this.stagePhoneSilentMelody) {
        this.triggerMelodyNote(noteTime, freq, durBeats * beatSec, vel);
        const bar = Math.floor(beatOffset / 4);
        const chord = SUN_CHORDS[bar % SUN_CHORDS.length];
        chord.forEach((f, idx) => {
          this.sunPadOscs[idx]?.frequency.setTargetAtTime(f, noteTime, 0.18);
        });
      }

      this.noteIdx++;
      if (this.noteIdx >= LONDON_BRIDGE.length) {
        this.noteIdx = 0;
        this.nextLoopStart += loopBeats * beatSec;
      }
    }
  }

  private triggerMelodyNote(
    time: number,
    freq: number,
    dur: number,
    vel: number,
  ): void {
    if (!this.ctx || !this.melodyInput) return;
    const ctx = this.ctx;
    const power = this.getPower();
    const tuning = this.getTuning();

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(0.32 * vel, time + 0.012);
    env.gain.exponentialRampToValueAtTime(
      0.08 * vel,
      time + Math.min(dur * 0.7, 0.45),
    );
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur + 0.35);

    const osc1 = ctx.createOscillator();
    osc1.type = "triangle";
    osc1.frequency.setValueAtTime(freq, time);

    const osc2 = ctx.createOscillator();
    osc2.type = "sine";
    osc2.frequency.setValueAtTime(freq * 2, time);
    const harmGain = ctx.createGain();
    harmGain.gain.setValueAtTime(0.14 + power.sun * 0.16, time);

    osc1.connect(env);
    osc2.connect(harmGain);
    harmGain.connect(env);
    env.connect(this.melodyInput);

    osc1.start(time);
    osc2.start(time);
    osc1.stop(time + dur + 0.42);
    osc2.stop(time + dur + 0.42);

    if (power.sun > 0.32) {
      const sunAmt =
        Math.min(1, (power.sun - 0.32) / 0.55) * tuning.audio.sunOctaveGain;
      const octEnv = ctx.createGain();
      octEnv.gain.setValueAtTime(0.0001, time);
      octEnv.gain.linearRampToValueAtTime(sunAmt * vel, time + 0.006);
      octEnv.gain.exponentialRampToValueAtTime(
        0.0001,
        time + Math.min(dur + 0.3, 0.85),
      );

      const octOsc = ctx.createOscillator();
      octOsc.type = "sine";
      octOsc.frequency.setValueAtTime(freq * 2, time);
      octOsc.connect(octEnv);
      octEnv.connect(this.melodyInput);
      octOsc.start(time);
      octOsc.stop(time + 0.9);
    }
  }

  public triggerFoghorn(): void {
    this.onFoghorn?.();
    if (
      !this.ready ||
      !this.soundEnabled ||
      this.stagePhoneSilentMelody ||
      !this.ctx ||
      !this.compressor ||
      !this.reverbNode
    ) {
      return;
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const amp = this.getTuning().audio.foghornGain * 0.32;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(amp, now + 1.05);
    env.gain.setValueAtTime(amp * 0.92, now + 2.75);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 4.9);

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(150, now);
    lp.frequency.linearRampToValueAtTime(340, now + 1.3);
    lp.frequency.exponentialRampToValueAtTime(135, now + 4.7);
    lp.Q.value = 1.4;

    const voices: Array<[number, OscillatorType, number]> = [
      [NOTE.D2, "sawtooth", 0.48],
      [NOTE.D2 * 1.005, "triangle", 0.42],
      [NOTE.A2, "sawtooth", 0.22],
    ];
    voices.forEach(([f, type, g]) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(f * 0.992, now);
      osc.frequency.linearRampToValueAtTime(f, now + 0.8);
      osc.frequency.linearRampToValueAtTime(f * 0.988, now + 4.8);
      const og = ctx.createGain();
      og.gain.value = g;
      osc.connect(og);
      og.connect(lp);
      osc.start(now);
      osc.stop(now + 5.1);
    });

    const dry = ctx.createGain();
    dry.gain.value = 0.32;
    const wet = ctx.createGain();
    wet.gain.value = 0.95;
    lp.connect(env);
    env.connect(dry);
    env.connect(wet);
    dry.connect(this.compressor);
    wet.connect(this.reverbNode);
  }

  public triggerBigBenBell(): void {
    this.onBigBen?.();
    if (
      !this.ready ||
      !this.soundEnabled ||
      !this.ctx ||
      !this.compressor ||
      !this.reverbNode
    ) {
      return;
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const partials: Array<[number, number, number]> = [
      [82.41, 0.34, 5.4],
      [164.81, 0.28, 4.6],
      [196.0, 0.16, 3.5],
      [246.94, 0.14, 3.0],
      [329.63, 0.22, 2.5],
      [493.88, 0.08, 1.4],
    ];

    const bellBus = ctx.createGain();
    bellBus.gain.value = 0.55;
    bellBus.connect(this.compressor);
    bellBus.connect(this.reverbNode);

    partials.forEach(([freq, amp, decay]) => {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(amp, now + 0.015);
      env.gain.exponentialRampToValueAtTime(0.0001, now + decay);
      osc.connect(env);
      env.connect(bellBus);
      osc.start(now);
      osc.stop(now + decay + 0.1);
    });
  }

  public triggerDistantThunder(): void {
    if (
      !this.ready ||
      !this.soundEnabled ||
      this.stagePhoneSilentMelody ||
      !this.noiseBuf ||
      !this.ctx ||
      !this.compressor ||
      !this.reverbNode
    ) {
      return;
    }

    const ctx = this.ctx;
    const start = ctx.currentTime + 0.28;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(135, start);
    lp.frequency.exponentialRampToValueAtTime(46, start + 2.4);
    lp.Q.value = 1.6;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(0.24, start + 0.25);
    env.gain.exponentialRampToValueAtTime(0.0001, start + 2.6);

    src.connect(lp);
    lp.connect(env);
    env.connect(this.compressor);
    env.connect(this.reverbNode);
    src.start(start);
    src.stop(start + 2.75);
  }

  public updateWeatherFx(): void {
    if (!this.ready || !this.ctx) return;
    const now = this.ctx.currentTime;
    const { rain, fog, sun } = this.getPower();
    const tuning = this.getTuning();
    const bgMul = this.stagePhoneSilentMelody ? 0.0 : 1.0;

    this.masterGain?.gain.setTargetAtTime(
      this.soundEnabled ? tuning.audio.masterVolume : 0.0001,
      now,
      0.08,
    );
    this.melodyInput?.gain.setTargetAtTime(
      tuning.audio.melodyGain * bgMul,
      now,
      0.1,
    );
    this.sfxBus?.gain.setTargetAtTime(tuning.audio.castSfxGain, now, 0.1);

    const targetCutoff =
      tuning.audio.rainFilterMaxHz -
      rain * (tuning.audio.rainFilterMaxHz - tuning.audio.rainFilterMinHz) +
      sun * 1800;
    this.rainFilter?.frequency.setTargetAtTime(
      Math.max(260, Math.min(9000, targetCutoff)),
      now,
      0.22,
    );
    this.rainDelaySend?.gain.setTargetAtTime(
      (0.04 + rain * tuning.audio.rainDelayMix) * bgMul,
      now,
      0.25,
    );
    this.rainBedGain?.gain.setTargetAtTime(rain * 0.085 * bgMul, now, 0.3);

    this.fogReverbSend?.gain.setTargetAtTime(
      (0.14 + fog * tuning.audio.fogReverbMix) * bgMul,
      now,
      0.28,
    );
    this.fogDriftLfoGain?.gain.setTargetAtTime(
      0.00015 + fog * tuning.audio.fogPitchDrift,
      now,
      0.35,
    );
    this.fogBedGain?.gain.setTargetAtTime(fog * 0.065 * bgMul, now, 0.35);

    this.sunShelf?.gain.setTargetAtTime(sun * 7.5 - rain * 4.0, now, 0.25);
    this.sunPadGain?.gain.setTargetAtTime(
      0.0001 + sun * tuning.audio.sunPadGain * bgMul,
      now,
      0.35,
    );
  }

  public playCastSfx(
    faction: Faction,
    panNorm: number,
    density: number,
    isLocal: boolean,
    opts: CastSfxOptions = {},
  ): void {
    if (!this.ready || !this.soundEnabled || !this.ctx || !this.sfxBus) return;
    const tuning = this.getTuning();

    const nowMs = Date.now();
    const cutoff = nowMs - 1000;
    while (this.sfxTriggerTimes.length && this.sfxTriggerTimes[0] < cutoff) {
      this.sfxTriggerTimes.shift();
    }
    if (
      !isLocal &&
      this.sfxTriggerTimes.length >= tuning.audio.maxSfxVoicesPerSec
    ) {
      return;
    }
    this.sfxTriggerTimes.push(nowMs);

    if (this.stagePhoneSilentMelody && !isLocal) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const glitch = Math.max(0, Math.min(1, (density - 5) / 14));
    const amp =
      (isLocal ? (this.stagePhoneSilentMelody ? 0.45 : 1.0) : 0.5) *
      (1 - glitch * 0.35);

    const panner =
      typeof ctx.createStereoPanner === "function"
        ? ctx.createStereoPanner()
        : null;
    const panVal = Math.max(
      -0.9,
      Math.min(
        0.9,
        (panNorm * 2 - 1) * 0.75 + (Math.random() - 0.5) * glitch * 0.85,
      ),
    );
    const dest: AudioNode = panner ?? this.sfxBus;
    if (panner) {
      panner.pan.value = panVal;
      panner.connect(this.sfxBus);
    }

    if (faction === "rain") {
      const scale = [
        NOTE.D5,
        NOTE.Fs5,
        NOTE.A5,
        NOTE.B5,
        NOTE.D6,
        NOTE.E6,
        NOTE.Fs6,
        NOTE.A6,
      ];
      const base = scale[Math.floor(Math.random() * scale.length)];
      const detune = glitch > 0.15 ? (Math.random() - 0.5) * glitch * 95 : 0;
      const dur = glitch > 0.3 ? 0.09 + (1 - glitch) * 0.45 : 0.75;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.24 * amp, now + 0.004);
      env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(base, now);
      osc.detune.setValueAtTime(detune, now);

      const bell = ctx.createOscillator();
      bell.type = "sine";
      bell.frequency.setValueAtTime(base * 3.01, now);
      const bellGain = ctx.createGain();
      bellGain.gain.setValueAtTime(0.08 * amp, now);
      bellGain.gain.exponentialRampToValueAtTime(0.0001, now + dur * 0.35);

      osc.connect(env);
      bell.connect(bellGain);
      bellGain.connect(env);
      env.connect(dest);
      osc.start(now);
      bell.start(now);
      osc.stop(now + dur + 0.04);
      bell.stop(now + dur + 0.04);
    } else if (faction === "fog") {
      const chimes = [NOTE.A5, NOTE.B5, NOTE.D6, NOTE.E6];
      const count = glitch > 0.35 ? 2 : 3;
      for (let i = 0; i < count; i++) {
        const t = now + i * (0.045 + Math.random() * 0.055) * (1 - glitch * 0.5);
        const f =
          chimes[Math.floor(Math.random() * chimes.length)] *
          (1 + (Math.random() - 0.5) * glitch * 0.08);
        const dur = 0.85 * (1 - glitch * 0.55);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, t);
        env.gain.linearRampToValueAtTime(0.11 * amp, t + 0.008);
        env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

        const o1 = ctx.createOscillator();
        o1.type = "sine";
        o1.frequency.setValueAtTime(f, t);

        const o2 = ctx.createOscillator();
        o2.type = "sine";
        o2.frequency.setValueAtTime(f * 2.756, t);
        const o2g = ctx.createGain();
        o2g.gain.setValueAtTime(0.28, t);

        o1.connect(env);
        o2.connect(o2g);
        o2g.connect(env);
        env.connect(dest);
        o1.start(t);
        o2.start(t);
        o1.stop(t + dur + 0.04);
        o2.stop(t + dur + 0.04);
      }

      if (isLocal && this.noiseBuf) {
        const noise = ctx.createBufferSource();
        noise.buffer = this.noiseBuf;
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.setValueAtTime(opts.fromBottomBreath ? 320 : 480, now);
        bp.frequency.exponentialRampToValueAtTime(1150, now + 0.3);
        bp.Q.value = 2.1;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.0001, now);
        ng.gain.linearRampToValueAtTime(
          (opts.fromBottomBreath ? 0.18 : 0.12) * amp,
          now + 0.09,
        );
        ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
        noise.connect(bp);
        bp.connect(ng);
        ng.connect(dest);
        noise.start(now);
        noise.stop(now + 0.6);
      }
    } else if (faction === "sun") {
      const friction = opts.sunFriction ?? 0;
      const arp = [
        NOTE.D4,
        NOTE.Fs4,
        NOTE.A4,
        NOTE.Cs5,
        NOTE.E5,
        NOTE.Fs5,
        NOTE.A5,
      ];
      const frictionShift = Math.min(2, Math.floor(friction * 2.5));
      const startIdx = Math.min(
        arp.length - 3,
        frictionShift + Math.floor(Math.random() * 2),
      );
      const steps = glitch > 0.4 ? 2 : 4;
      for (let i = 0; i < steps; i++) {
        const t = now + i * 0.036;
        const f0 = arp[(startIdx + i) % arp.length];
        const f1 = f0 * (1 + 0.035 * (1 + glitch + friction * 0.6));
        const dur = 0.55 * (1 - glitch * 0.5);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, t);
        env.gain.linearRampToValueAtTime(0.13 * amp, t + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

        const osc = ctx.createOscillator();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(f0, t);
        osc.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.7);

        osc.connect(env);
        env.connect(dest);
        osc.start(t);
        osc.stop(t + dur + 0.05);
      }
    }
  }

  /**
   * Expressive pocket-instrument synthesizer for Cooperative Ensemble mode.
   * Implements Wessel & Wright's "low entry fee, no ceiling on virtuosity":
   * - rain (Rain Strings): 9-note D-major pentatonic harp scale mapped to strumPos (0..1)
   * - sun (Solar Bowl): continuous singing-bowl harmonic brightness mapped to radiusNorm (0..1)
   * - fog (Mist Chamber): airy resonant breath-flute fifth mapped to depth (0..1)
   * Automatically applies room-size ducking so 15+ phones form a gentle distributed orchestra.
   */
  public playEnsembleInstrumentNote(
    faction: Faction,
    pitchNorm = 0.5,
    panNorm = 0.5,
    roomSize = 1,
    isLocalPhone = false,
  ): void {
    if (!this.ready || !this.ctx || !this.soundEnabled || !this.sfxBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const clampedPitch = Math.max(0, Math.min(1, pitchNorm));
    // Auto Ensemble Ducking: keeps crowded rooms lush rather than chaotic
    const duck =
      (isLocalPhone ? 0.92 : 0.78) /
      Math.sqrt(Math.max(1, roomSize * 0.52));

    let dest: AudioNode = this.sfxBus;
    if (typeof ctx.createStereoPanner === "function") {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.72, Math.min(0.72, (panNorm - 0.5) * 1.3));
      panner.connect(this.sfxBus);
      if (this.reverbNode) {
        const revSend = ctx.createGain();
        revSend.gain.value = isLocalPhone ? 0.32 : 0.58;
        panner.connect(revSend);
        revSend.connect(this.reverbNode);
      }
      dest = panner;
    }

    if (faction === "rain") {
      // 9-string D-major pentatonic harp: D4 E4 Fs4 A4 B4 D5 E5 Fs5 A5
      const scale = [
        NOTE.D4,
        NOTE.E4,
        NOTE.Fs4,
        NOTE.A4,
        NOTE.B4,
        NOTE.D5,
        NOTE.E5,
        NOTE.Fs5,
        NOTE.A5,
      ];
      const idx = Math.min(
        scale.length - 1,
        Math.max(0, Math.round(clampedPitch * (scale.length - 1))),
      );
      const baseFreq = scale[idx];

      // Fundamental harp pluck
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(baseFreq, now);

      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(baseFreq * 5.2, now);
      lp.frequency.exponentialRampToValueAtTime(baseFreq * 1.4, now + 0.85);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.14 * duck, now + 0.009);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 1.15);

      osc.connect(lp);
      lp.connect(env);
      env.connect(dest);
      osc.start(now);
      osc.stop(now + 1.2);

      // Delicate upper octave crystalline water glint
      const overtone = ctx.createOscillator();
      overtone.type = "sine";
      overtone.frequency.setValueAtTime(baseFreq * 2, now);
      const oEnv = ctx.createGain();
      oEnv.gain.setValueAtTime(0.0001, now);
      oEnv.gain.linearRampToValueAtTime(0.042 * duck, now + 0.007);
      oEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);
      overtone.connect(oEnv);
      oEnv.connect(dest);
      overtone.start(now);
      overtone.stop(now + 0.52);
      return;
    }

    if (faction === "sun") {
      // Singing Bowl: centre = warm D4+A4, outer rim = radiant D5+Fs5+A5 shimmer
      const coreNotes =
        clampedPitch < 0.35
          ? [NOTE.D4, NOTE.A4, NOTE.Fs5]
          : clampedPitch < 0.72
            ? [NOTE.A4, NOTE.D5, NOTE.Fs5]
            : [NOTE.D5, NOTE.Fs5, NOTE.A5];

      coreNotes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        osc.type = "sine";
        // Subtle singing-bowl beating detune
        osc.frequency.setValueAtTime(freq * (i === 1 ? 1.0025 : 1), now);

        const env = ctx.createGain();
        const peak = (i === 0 ? 0.085 : 0.048) * duck;
        const dur = 1.65 - i * 0.2;
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(peak, now + 0.14 + i * 0.04);
        env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

        osc.connect(env);
        env.connect(dest);
        osc.start(now);
        osc.stop(now + dur + 0.06);
      });
      return;
    }

    // fog (Mist Chamber): gentle breathy wind-flute fifth
    const breathNotes = [NOTE.D4, NOTE.A4, NOTE.E5];
    breathNotes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now);
      const env = ctx.createGain();
      const peak = (i === 0 ? 0.06 : 0.036) * duck * (0.75 + clampedPitch * 0.4);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(peak, now + 0.26);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 1.55);
      osc.connect(env);
      env.connect(dest);
      osc.start(now);
      osc.stop(now + 1.62);
    });

    if (this.noiseBuf) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(580 + clampedPitch * 780, now);
      bp.Q.value = 3.2;
      const nEnv = ctx.createGain();
      nEnv.gain.setValueAtTime(0.0001, now);
      nEnv.gain.linearRampToValueAtTime(0.048 * duck, now + 0.18);
      nEnv.gain.exponentialRampToValueAtTime(0.0001, now + 1.1);
      src.connect(bp);
      bp.connect(nEnv);
      nEnv.connect(dest);
      src.start(now);
      src.stop(now + 1.15);
    }
  }

  /**
   * Whisper-delicate crystal echo played on a receiving phone when another
   * player's weather impulse drifts across the room into their palm.
   */
  public triggerIncomingPassChime(faction: Faction, panNorm = 0.5): void {
    if (!this.ready || !this.ctx || !this.soundEnabled || !this.sfxBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    let dest: AudioNode = this.sfxBus;
    if (typeof ctx.createStereoPanner === "function") {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.6, Math.min(0.6, (panNorm - 0.5) * 1.1));
      panner.connect(this.sfxBus);
      dest = panner;
    }

    const pair =
      faction === "rain"
        ? [NOTE.E6, NOTE.A5]
        : faction === "fog"
          ? [NOTE.D5, NOTE.A5]
          : [NOTE.Fs5, NOTE.D6];

    pair.forEach((freq, idx) => {
      const start = now + idx * 0.085;
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(0.042, start + 0.02);
      env.gain.exponentialRampToValueAtTime(0.0001, start + 0.65);

      osc.connect(env);
      env.connect(dest);
      osc.start(start);
      osc.stop(start + 0.7);
    });
  }

  /**
   * Rare London Landmark Solo synthesizer for Equitable Spotlight Rotation:
   * - big_ben: resonant Westminster bell harmonic cluster
   * - thames_foghorn: warm deep Thames brass fifth
   */
  public triggerLandmarkSolo(
    instrument: LandmarkInstrument,
    panNorm = 0.5,
  ): void {
    if (!this.ready || !this.ctx || !this.soundEnabled || !this.sfxBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    let dest: AudioNode = this.sfxBus;
    if (typeof ctx.createStereoPanner === "function") {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.65, Math.min(0.65, (panNorm - 0.5) * 1.1));
      panner.connect(this.sfxBus);
      if (this.reverbNode) {
        const revSend = ctx.createGain();
        revSend.gain.value = 0.85;
        panner.connect(revSend);
        revSend.connect(this.reverbNode);
      }
      dest = panner;
    }

    if (instrument === "big_ben") {
      const partials: Array<[number, number, number]> = [
        [NOTE.D3, 0.09, 3.8],
        [NOTE.D4, 0.11, 3.3],
        [NOTE.A4, 0.075, 2.7],
        [NOTE.E5, 0.055, 2.2],
        [NOTE.Fs5, 0.048, 1.8],
      ];
      partials.forEach(([freq, peak, dur], i) => {
        const start = now + i * 0.015;
        const osc = ctx.createOscillator();
        osc.type = i < 2 ? "triangle" : "sine";
        osc.frequency.setValueAtTime(freq, start);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, start);
        env.gain.linearRampToValueAtTime(peak, start + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0001, start + dur);

        osc.connect(env);
        env.connect(dest);
        osc.start(start);
        osc.stop(start + dur + 0.08);
      });
      return;
    }

    // thames_foghorn: warm cinematic river horn fifth
    const hornNotes: Array<[number, number]> = [
      [NOTE.D2, 0.095],
      [NOTE.A2, 0.075],
      [NOTE.D3, 0.06],
    ];
    hornNotes.forEach(([freq, peak]) => {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.linearRampToValueAtTime(freq * 0.992, now + 2.8);

      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(240, now);
      lp.frequency.linearRampToValueAtTime(480, now + 0.6);
      lp.frequency.exponentialRampToValueAtTime(190, now + 2.9);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(peak, now + 0.42);
      env.gain.setValueAtTime(peak * 0.85, now + 1.6);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 3.1);

      osc.connect(lp);
      lp.connect(env);
      env.connect(dest);
      osc.start(now);
      osc.stop(now + 3.2);
    });
  }

  /**
   * Pure Sky-inspired crystalline harmonic call when a player pings their own
   * luminous node ("here I am in the sky").
   */
  public triggerCallPing(panNorm = 0.5): void {
    if (!this.ready || !this.ctx || !this.soundEnabled || !this.sfxBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    let dest: AudioNode = this.sfxBus;
    if (typeof ctx.createStereoPanner === "function") {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.7, Math.min(0.7, (panNorm - 0.5) * 1.25));
      panner.connect(this.sfxBus);
      if (this.reverbNode) {
        const revSend = ctx.createGain();
        revSend.gain.value = 0.6;
        panner.connect(revSend);
        revSend.connect(this.reverbNode);
      }
      dest = panner;
    }

    const partials: Array<[number, number, number]> = [
      [NOTE.A5, 0.065, 1.05],
      [NOTE.E6, 0.032, 0.72],
    ];
    partials.forEach(([freq, peak, dur], i) => {
      const t0 = now + i * 0.04;
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t0);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(peak, t0 + 0.025);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

      osc.connect(env);
      env.connect(dest);
      osc.start(t0);
      osc.stop(t0 + dur + 0.05);
    });
  }

  /**
   * Emergent co-created harmonic lock triggered when two players combine voices
   * in Cooperative Ensemble mode. Each London phenomenon has its own musical timbre:
   * - sunshower_prism (Rain + Sun): sparkling rising D-major9 prism harp arpeggio
   * - tyndall_rays (Sun + Fog): lush Turbine-Hall cathedral fifth/ninth brass-pad swell
   * - thames_mist_duet (Rain + Fog): warm low Thames horn fifth + silvery rain bell
   * - unison_bloom (Same voice): wide open consonant chord lock
   */
  public triggerResonanceChime(
    panNorm = 0.5,
    kind: PhenomenonKind = "unison_bloom",
    delaySec = 0,
  ): void {
    if (!this.ready || !this.ctx || !this.soundEnabled || !this.sfxBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime + Math.max(0, delaySec);

    // Gentle rate-limit so simultaneous room resonances bloom smoothly without clipping
    const recent = this.sfxTriggerTimes.filter((t) => now - t < 0.45);
    if (recent.length > 6) return;

    let dest: AudioNode = this.sfxBus;
    if (typeof ctx.createStereoPanner === "function") {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.7, Math.min(0.7, (panNorm - 0.5) * 1.2));
      panner.connect(this.sfxBus);
      if (this.reverbNode) {
        const revSend = ctx.createGain();
        revSend.gain.value = kind === "tyndall_rays" ? 0.85 : 0.7;
        panner.connect(revSend);
        revSend.connect(this.reverbNode);
      }
      dest = panner;
    }

    if (kind === "sunshower_prism") {
      // Sparkling rising prismatic harp arpeggio (D5 -> Fs5 -> A5 -> E6 -> Fs6 -> A6)
      const notes = [NOTE.D5, NOTE.Fs5, NOTE.A5, NOTE.E6, NOTE.Fs6, NOTE.A6];
      notes.forEach((freq, idx) => {
        const start = now + idx * 0.075;
        const dur = 2.1 - idx * 0.14;
        const osc = ctx.createOscillator();
        osc.type = idx < 2 ? "sine" : "triangle";
        osc.frequency.setValueAtTime(freq, start);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, start);
        env.gain.linearRampToValueAtTime(0.075 - idx * 0.008, start + 0.03);
        env.gain.exponentialRampToValueAtTime(0.0001, start + dur);

        osc.connect(env);
        env.connect(dest);
        osc.start(start);
        osc.stop(start + dur + 0.06);
      });
      return;
    }

    if (kind === "tyndall_rays") {
      // Slow warm cathedral light-shaft chord swell (D4, A4, E5, Fs5)
      const notes = [NOTE.D4, NOTE.A4, NOTE.E5, NOTE.Fs5];
      notes.forEach((freq, idx) => {
        const start = now + idx * 0.05;
        const dur = 3.2;
        const osc = ctx.createOscillator();
        osc.type = idx < 2 ? "triangle" : "sine";
        osc.frequency.setValueAtTime(freq, start);

        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.setValueAtTime(950 + idx * 320, start);
        lp.frequency.exponentialRampToValueAtTime(1900, start + 0.9);
        lp.frequency.exponentialRampToValueAtTime(650, start + dur);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, start);
        env.gain.linearRampToValueAtTime(0.065 - idx * 0.008, start + 0.55);
        env.gain.exponentialRampToValueAtTime(0.0001, start + dur);

        osc.connect(lp);
        lp.connect(env);
        env.connect(dest);
        osc.start(start);
        osc.stop(start + dur + 0.08);
      });
      return;
    }

    if (kind === "thames_mist_duet") {
      // Low warm Thames foghorn fifth (D3, A3) + silvery rain harmonics (A5, E6)
      const bass = [NOTE.D3, NOTE.A3];
      bass.forEach((freq, idx) => {
        const start = now + idx * 0.08;
        const dur = 2.8;
        const osc = ctx.createOscillator();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, start);

        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.setValueAtTime(420, start);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, start);
        env.gain.linearRampToValueAtTime(0.08 - idx * 0.015, start + 0.32);
        env.gain.exponentialRampToValueAtTime(0.0001, start + dur);

        osc.connect(lp);
        lp.connect(env);
        env.connect(dest);
        osc.start(start);
        osc.stop(start + dur + 0.08);
      });

      const bells = [NOTE.A5, NOTE.E6, NOTE.D6];
      bells.forEach((freq, idx) => {
        const start = now + 0.16 + idx * 0.11;
        const dur = 1.7;
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, start);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, start);
        env.gain.linearRampToValueAtTime(0.048, start + 0.025);
        env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
        osc.connect(env);
        env.connect(dest);
        osc.start(start);
        osc.stop(start + dur + 0.06);
      });
      return;
    }

    // unison_bloom: lush open D-major9 shimmer (D5, A5, D6, E6)
    const notes = [NOTE.D5, NOTE.A5, NOTE.D6, NOTE.E6];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.065;
      const dur = 2.1 - idx * 0.14;

      const osc = ctx.createOscillator();
      osc.type = idx < 2 ? "sine" : "triangle";
      osc.frequency.setValueAtTime(freq, start);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(0.08 - idx * 0.011, start + 0.05);
      env.gain.exponentialRampToValueAtTime(0.0001, start + dur);

      osc.connect(env);
      env.connect(dest);
      osc.start(start);
      osc.stop(start + dur + 0.06);
    });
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
    this.ready = false;
  }
}
