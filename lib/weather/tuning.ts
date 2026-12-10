export interface DemoTuning {
  weather: {
    windowMs: number;
    fadeThreshold: number;
    contrastPower: number;
    smoothing: number;
  };
  visual: {
    sodiumHue: number;
    sunBaseRadius: number;
    sunGrowth: number;
    sunRayIntensity: number;
    rainDensity: number;
    rainStreakLength: number;
    fogDensity: number;
    fogGrainOpacity: number;
    lampHaloScale: number;
    riverShimmer: number;
    skylineReflection: number;
    lightningChance: number;
  };
  audio: {
    masterVolume: number;
    tempoBpm: number;
    melodyGain: number;
    rainFilterMinHz: number;
    rainFilterMaxHz: number;
    rainDelayMix: number;
    fogReverbMix: number;
    fogPitchDrift: number;
    foghornGain: number;
    sunPadGain: number;
    sunOctaveGain: number;
    castSfxGain: number;
    maxSfxVoicesPerSec: number;
  };
}

export const DEFAULT_DEMO_TUNING: DemoTuning = {
  weather: {
    windowMs: 60000,
    fadeThreshold: 0.15,
    contrastPower: 2.0,
    smoothing: 2.4,
  },
  visual: {
    sodiumHue: 35,
    sunBaseRadius: 0.13,
    sunGrowth: 0.18,
    sunRayIntensity: 0.85,
    rainDensity: 1.0,
    rainStreakLength: 1.0,
    fogDensity: 1.0,
    fogGrainOpacity: 0.17,
    lampHaloScale: 1.0,
    riverShimmer: 1.0,
    skylineReflection: 0.44,
    lightningChance: 1.0,
  },
  audio: {
    masterVolume: 0.72,
    tempoBpm: 86,
    melodyGain: 0.42,
    rainFilterMinHz: 420,
    rainFilterMaxHz: 4800,
    rainDelayMix: 0.58,
    fogReverbMix: 0.88,
    fogPitchDrift: 0.0038,
    foghornGain: 0.42,
    sunPadGain: 0.36,
    sunOctaveGain: 0.24,
    castSfxGain: 0.65,
    maxSfxVoicesPerSec: 18,
  },
};

export function cloneTuning(src: DemoTuning = DEFAULT_DEMO_TUNING): DemoTuning {
  return {
    weather: { ...src.weather },
    visual: { ...src.visual },
    audio: { ...src.audio },
  };
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function computeWeatherIntensity(
  share: number,
  tuning: DemoTuning = DEFAULT_DEMO_TUNING,
): number {
  const th = tuning.weather.fadeThreshold;
  if (share <= th) return 0;
  const gate = Math.min(1, (share - th) / 0.08);
  return Math.min(
    1,
    gate * Math.pow(share, tuning.weather.contrastPower) * 1.42,
  );
}

export interface TuneSliderItem {
  category: "visual" | "audio";
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
}

export const TUNE_SPEC: Array<{ group: string; items: TuneSliderItem[] }> = [
  {
    group: "Visual · Sodium Atmosphere",
    items: [
      { category: "visual", key: "sodiumHue", label: "Sodium Hue (°)", min: 22, max: 46, step: 1 },
      { category: "visual", key: "skylineReflection", label: "Thames Skyline Reflection", min: 0.0, max: 0.85, step: 0.02 },
      { category: "visual", key: "rainDensity", label: "Rain Density", min: 0.3, max: 2.0, step: 0.05 },
      { category: "visual", key: "fogDensity", label: "Fog Thickness", min: 0.3, max: 1.8, step: 0.05 },
      { category: "visual", key: "lampHaloScale", label: "Streetlamp Halo", min: 0.4, max: 2.0, step: 0.05 },
      { category: "visual", key: "sunRayIntensity", label: "Sun God-Rays", min: 0.1, max: 1.6, step: 0.05 },
    ],
  },
  {
    group: "Audio · London Bridge & Weather FX",
    items: [
      { category: "audio", key: "masterVolume", label: "Master Volume", min: 0.0, max: 1.0, step: 0.02 },
      { category: "audio", key: "melodyGain", label: "Melody Level", min: 0.0, max: 0.9, step: 0.02 },
      { category: "audio", key: "rainFilterMinHz", label: "Rain LPF Muffle (Hz)", min: 220, max: 1400, step: 20 },
      { category: "audio", key: "rainDelayMix", label: "Rain Drip Delay", min: 0.0, max: 0.95, step: 0.02 },
      { category: "audio", key: "fogReverbMix", label: "Fog Reverb Tail", min: 0.0, max: 1.3, step: 0.02 },
      { category: "audio", key: "foghornGain", label: "Thames Foghorn", min: 0.0, max: 0.9, step: 0.02 },
      { category: "audio", key: "sunPadGain", label: "Sun Warm Chords", min: 0.0, max: 0.75, step: 0.02 },
      { category: "audio", key: "castSfxGain", label: "Cast Chime SFX", min: 0.0, max: 1.1, step: 0.02 },
    ],
  },
];
