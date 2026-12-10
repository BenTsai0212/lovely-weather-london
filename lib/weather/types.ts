export type Faction = "rain" | "fog" | "sun";

export type WeatherDominant = Faction | "tied" | "idle";

export interface WeatherShares {
  rain: number;
  fog: number;
  sun: number;
}

export interface RealLondonWeather {
  tempC: number;
  condition: string;
  faction: Faction;
  shares: WeatherShares;
  updatedAt: string;
}

export interface CastBurst {
  id: string;
  faction: Faction;
  /** Normalized viewport x (0..1) */
  x: number;
  /** Normalized viewport y (0..1) */
  y: number;
  /** 1..5 intensity */
  intensity: number;
  /** Timestamp in ms (performance.now()) */
  createdAt: number;
  isRemote?: boolean;
  /** Optional directional impulse (-1..1) */
  tilt?: number;
}

export interface WeatherTuning {
  /** Smoothing factor per second for share transitions */
  transitionSpeed: number;
  /** Minimum share before weather smoothly fades out */
  fadeFloor: number;
  /** Share where faction living silhouettes begin appearing */
  spawnThreshold: number;
  /** Power exponent for squared contrast amplification */
  contrastPower: number;
  /** Rain streak density multiplier */
  rainDensity: number;
  /** Fog opacity multiplier */
  fogDensity: number;
  /** Sun radiance & god-ray multiplier */
  sunRadiance: number;
  /** Thames reflection horizontal ripple amplitude */
  riverWaveAmp: number;
  /** Master audio volume (0..1) used in Step 3 */
  audioVolume: number;
}
