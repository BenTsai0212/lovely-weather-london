import type { WeatherTuning } from "./types";

export const DEFAULT_TUNING: WeatherTuning = {
  transitionSpeed: 2.8,
  fadeFloor: 0.15,
  spawnThreshold: 0.18,
  contrastPower: 2.0,
  rainDensity: 1.0,
  fogDensity: 1.0,
  sunRadiance: 1.0,
  riverWaveAmp: 1.0,
  audioVolume: 0.72,
};

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Computes squared weather intensity with smooth fade-out below fadeFloor (15%).
 * Preserves sharp contrast between winning and losing factions.
 */
export function weatherIntensity(
  share: number,
  tuning: WeatherTuning = DEFAULT_TUNING,
): number {
  const gate = smoothstep(tuning.fadeFloor, tuning.fadeFloor + 0.08, share);
  if (gate <= 0.0001) return 0;
  const normalized = clamp(
    (share - tuning.fadeFloor) / (1 - tuning.fadeFloor),
    0,
    1,
  );
  return gate * Math.pow(normalized, tuning.contrastPower);
}

/**
 * Computes progressive living-object growth (0..1) starting cleanly at 18%.
 * At 18% the first duck family / fog boat / bird flock enters, then escalates rapidly.
 */
export function silhouetteProgression(
  share: number,
  threshold = DEFAULT_TUNING.spawnThreshold,
): number {
  if (share < threshold) return 0;
  const t = clamp((share - threshold) / (0.85 - threshold), 0, 1);
  // Subtle boost near threshold so first objects are unmistakably visible, then climbs steeply
  return clamp(0.12 + 0.88 * Math.pow(t, 1.35), 0, 1);
}
