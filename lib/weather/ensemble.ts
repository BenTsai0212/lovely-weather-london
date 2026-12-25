import type { Faction, WeatherDominant } from "@/lib/weather/types";

export type InputComfortMode = "auto" | "touch" | "tilt" | "breath";

export type PhenomenonKind =
  | "sunshower_prism"
  | "tyndall_rays"
  | "thames_mist_duet"
  | "unison_bloom";

export type LandmarkInstrument = "big_ben" | "thames_foghorn";

export interface PlayerIdentity {
  id: string;
  anchorX: number; // normalized 0.14..0.86
  anchorY: number; // normalized 0.20..0.42
  hueShift: number; // subtle warm light shift -6..+8
  driftSeed: number;
  isCompanion?: boolean;
}

export interface EnsembleCastPayload {
  userId: string;
  faction: Faction;
  intensity: number;
  anchorX: number;
  anchorY: number;
  hueShift: number;
  inputMode: InputComfortMode;
  /** 0..1 expressive position on instrument (e.g. Rain Strings 0..8, Solar Bowl radius) */
  pitchNorm?: number;
  fromBottomBreath?: boolean;
  shakeDir?: number;
}

export interface EnsemblePingPayload {
  userId: string;
  anchorX: number;
  anchorY: number;
  faction: Faction;
  hueShift: number;
}

export interface EnsemblePassPayload {
  fromUserId: string;
  toUserId: string;
  faction: Faction;
  pitchNorm: number;
  timestamp: number;
}

export interface EnsembleSpotlightPayload {
  holderUserId: string;
  instrument: LandmarkInstrument;
  expiresAt: number;
  rotationIndex: number;
}

export interface EnsembleLandmarkPlayPayload {
  userId: string;
  instrument: LandmarkInstrument;
  anchorX: number;
  anchorY: number;
}

export interface ResonanceBroadcastPayload {
  fromUserId: string;
  toUserId: string;
  fromFaction: Faction;
  toFaction: Faction;
  phenomenon: PhenomenonKind;
  wasCaughtPass?: boolean;
  timestamp: number;
}

export interface PhenomenonMeta {
  kind: PhenomenonKind;
  title: string;
  recipe: string;
  whisper: string;
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministic organic sky position & subtle warmth derived from anonymous userId.
 * No faction badges or geometric team symbols — players recognize their light through
 * 1:1 synchronous breathing, rising birth animation, horizontal compass hint, and Ping.
 */
export function getPlayerIdentity(userId: string): PlayerIdentity {
  const h = hashString(userId || "anon-london");
  const h2 = hashString(`${userId}:sky`);
  const anchorX = 0.15 + ((h % 1000) / 1000) * 0.7;
  const anchorY = 0.2 + ((h2 % 1000) / 1000) * 0.21;
  const hueShift = ((h >>> 8) % 15) - 6; // -6 .. +8 deg
  const driftSeed = ((h >>> 12) % 628) / 100;

  return {
    id: userId,
    anchorX,
    anchorY,
    hueShift,
    driftSeed,
  };
}

/**
 * Human-friendly horizontal sky cue for the phone compass strip so players
 * immediately know where to glance when they look up at the big screen.
 */
export function formatSkyPositionHint(anchorX: number): string {
  if (anchorX < 0.34) return "Left sky";
  if (anchorX > 0.66) return "Right sky";
  return "Centre sky";
}

/**
 * Virtual ensemble partner positioned across the Thames sky from the local player
 * so solo visitors can experience emergent co-created phenomena, passing ripples,
 * and equitable spotlight rotation.
 */
export function getCompanionIdentity(
  localIdentity: PlayerIdentity,
): PlayerIdentity {
  const companionX = localIdentity.anchorX < 0.5 ? 0.74 : 0.26;
  const companionY = localIdentity.anchorY < 0.31 ? 0.35 : 0.24;
  return {
    id: "companion-thames",
    anchorX: companionX,
    anchorY: companionY,
    hueShift: 6,
    driftSeed: 2.7,
    isCompanion: true,
  };
}

/**
 * Smart complementary element chooser for the solo Companion so one person
 * can naturally experience Sunshower Prism, Golden Mist Rays, Silver Mist Duet,
 * and Unison Bloom as they explore different voices.
 */
export function getCompanionResponseFaction(
  playerFaction: Faction,
  step: number,
): Faction {
  const others: Record<Faction, [Faction, Faction, Faction]> = {
    sun: ["rain", "fog", "sun"],
    rain: ["sun", "fog", "rain"],
    fog: ["sun", "rain", "fog"],
  };
  return others[playerFaction][step % 3];
}

export interface LandmarkMeta {
  instrument: LandmarkInstrument;
  title: string;
  actionLabel: string;
  roomNotice: string;
  phoneHint: string;
}

export const LANDMARK_INSTRUMENTS: Record<LandmarkInstrument, LandmarkMeta> = {
  big_ben: {
    instrument: "big_ben",
    title: "Big Ben Chime",
    actionLabel: "Ring Big Ben",
    roomNotice: "Big Ben tolled across the room — answer in rain, mist, or light.",
    phoneHint: "Rare solo in your palm · ring once to lead the room's next phrase.",
  },
  thames_foghorn: {
    instrument: "thames_foghorn",
    title: "Thames Foghorn",
    actionLabel: "Sound Foghorn",
    roomNotice: "A deep Thames foghorn called out — meet it across the water.",
    phoneHint: "Rare solo in your palm · sound once to draw the room's attention.",
  },
};

export function formatIncomingPassPrompt(faction: Faction): string {
  if (faction === "rain") {
    return "A drop of rain drifted into your palm — play now to blend.";
  }
  if (faction === "fog") {
    return "A wisp of Thames mist reached your phone — answer to shape the light.";
  }
  return "A stray beam of London sun landed here — catch it with your instrument.";
}

/**
 * Resolves two players' weather elements into a co-created London sky phenomenon
 * that neither player could create alone (for mixed elements) or a wide unison tide.
 */
export function resolvePhenomenon(
  a: Faction,
  b: Faction,
  variantIndex = 0,
): PhenomenonMeta {
  const pair = [a, b].sort().join("+");

  if (pair === "rain+sun") {
    const whispers = [
      "Sunshower. Someone brought rain, someone brought optimism.",
      "A polite London prism — brewed from rain and stubborn sunlight.",
      "Spectral mist across the Thames. Very rare, don't blink.",
    ];
    return {
      kind: "sunshower_prism",
      title: "Sunshower Prism",
      recipe: "Rain + Sun",
      whisper: whispers[variantIndex % whispers.length],
    };
  }

  if (pair === "fog+sun") {
    const whispers = [
      "Golden mist. The Shard is back, briefly, in cinema lighting.",
      "Sunbeams cutting through Thames fog. Rather Tate Modern.",
      "Crepuscular light in London mist — neither of you could make that alone.",
    ];
    return {
      kind: "tyndall_rays",
      title: "Golden Mist Rays",
      recipe: "Sun + Fog",
      whisper: whispers[variantIndex % whispers.length],
    };
  }

  if (pair === "fog+rain") {
    const whispers = [
      "Silver drizzle & foghorn duet. Peak London romance.",
      "Rain met Thames mist — the whole river just exhaled in harmony.",
      "Silver veil over Bankside. Civilised, slightly damp.",
    ];
    return {
      kind: "thames_mist_duet",
      title: "Silver Mist Duet",
      recipe: "Rain + Fog",
      whisper: whispers[variantIndex % whispers.length],
    };
  }

  if (a === "rain") {
    return {
      kind: "unison_bloom",
      title: "Unison Downpour",
      recipe: "Rain + Rain",
      whisper: "Synchronised downpour. At least nobody's pretending it's dry.",
    };
  }
  if (a === "fog") {
    return {
      kind: "unison_bloom",
      title: "Unison Mist",
      recipe: "Fog + Fog",
      whisper: "Double pea-souper. Intimate, if slightly unnavigable.",
    };
  }
  return {
    kind: "unison_bloom",
    title: "Unison Warmth",
    recipe: "Sun + Sun",
    whisper: "Suspiciously radiant consensus. Don't tell the Met Office.",
  };
}

export interface EnsembleCopy {
  advisory: string;
  headline: string;
  subline: string;
}

export function getEnsembleCopy(
  dominant: WeatherDominant,
  tempC: number,
  condition: string,
  phenomenonCount: number,
): EnsembleCopy {
  const resTag =
    phenomenonCount > 0
      ? `${phenomenonCount} co-created ${phenomenonCount === 1 ? "wonder" : "wonders"}`
      : "Cooperative sky · combine voices to conjure phenomena";

  if (dominant === "idle") {
    return {
      advisory: `ENSEMBLE SKY · ACTUAL LONDON ${tempC}°C, ${condition.toUpperCase()}`,
      headline: "Quiet sky. Waiting for the first light.",
      subline: `Actual London is ${tempC}°C (${condition.toLowerCase()}). Touch the sky or join from a phone to play together.`,
    };
  }
  if (dominant === "rain") {
    return {
      advisory: `ENSEMBLE SKY · ${resTag.toUpperCase()}`,
      headline: "Shared drizzle. Rather civilised.",
      subline:
        "Add sunlight to spark a Sunshower Prism, or mist for a Silver Mist Duet.",
    };
  }
  if (dominant === "fog") {
    return {
      advisory: `ENSEMBLE SKY · ${resTag.toUpperCase()}`,
      headline: "A polite London pea-souper.",
      subline:
        "Meet the mist with sunlight for Golden Mist Rays, or rain for a Silver Duet.",
    };
  }
  if (dominant === "sun") {
    return {
      advisory: `ENSEMBLE SKY · ${resTag.toUpperCase()}`,
      headline: "Suspiciously warm cooperation.",
      subline: `Actual London is still ${tempC}°C (${condition.toLowerCase()}). Layer rain or fog to shift the light.`,
    };
  }
  return {
    advisory: `ENSEMBLE SKY · ${resTag.toUpperCase()}`,
    headline: "Four seasons, zero arguments.",
    subline:
      "Rain, fog, and sun weaving together like a very British chamber ensemble.",
  };
}

export interface VoiceInstrumentMeta {
  faction: Faction;
  instrumentName: string;
  shortLabel: string;
  tagline: string;
  gestureHint: string;
  mixHint: string;
}

export const VOICE_INSTRUMENTS: Record<Faction, VoiceInstrumentMeta> = {
  rain: {
    faction: "rain",
    instrumentName: "Rain Strings",
    shortLabel: "Rain",
    tagline: "9-string D-pentatonic rain harp",
    gestureHint: "Stroke across the 9 strings, tap lightly, or tilt softly",
    mixHint: "Meets Sun → Sunshower Prism · Meets Fog → Silver Mist Duet",
  },
  fog: {
    faction: "fog",
    instrumentName: "Mist Chamber",
    shortLabel: "Fog",
    tagline: "Resonant Thames mist & breath flute",
    gestureHint: "Exhale softly, hum, or rest your finger in the chamber",
    mixHint: "Meets Sun → Golden Mist Rays · Meets Rain → Silver Mist Duet",
  },
  sun: {
    faction: "sun",
    instrumentName: "Solar Bowl",
    shortLabel: "Sun",
    tagline: "Warm sodium-amber singing bowl harmonics",
    gestureHint: "Press gently, trace from centre to rim, or tilt softly",
    mixHint: "Meets Rain → Sunshower Prism · Meets Fog → Golden Mist Rays",
  },
};

export const INPUT_COMFORT_OPTIONS: Array<{
  mode: InputComfortMode;
  label: string;
  shortHint: string;
}> = [
  {
    mode: "auto",
    label: "Open Play",
    shortHint: "Touch, hold, tilt, or breathe — play however feels natural.",
  },
  {
    mode: "touch",
    label: "Touch",
    shortHint: "Single tap, gentle stroke, or quiet hold with full equal weight.",
  },
  {
    mode: "tilt",
    label: "Tilt",
    shortHint: "Tilt your phone softly to pour your instrument into the sky.",
  },
  {
    mode: "breath",
    label: "Breath",
    shortHint: "Gentle exhale or soft hum drives whichever instrument you hold.",
  },
];
