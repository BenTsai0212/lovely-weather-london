import type { Faction, WeatherDominant } from "@/lib/weather/types";

export type PlayerGlyph = "circle" | "diamond" | "double" | "triangle" | "star" | "plus";

export type InputComfortMode = "auto" | "touch" | "tilt" | "breath";

export interface PlayerIdentity {
  id: string;
  glyph: PlayerGlyph;
  glyphChar: string;
  label: string;
  anchorX: number; // normalized 0.14..0.86
  anchorY: number; // normalized 0.22..0.44
  hueShift: number; // subtle monochrome-amber shift -6..+8
  isCompanion?: boolean;
}

export interface EnsembleCastPayload {
  userId: string;
  faction: Faction;
  intensity: number;
  anchorX: number;
  anchorY: number;
  glyph: PlayerGlyph;
  glyphChar: string;
  label: string;
  inputMode: InputComfortMode;
  fromBottomBreath?: boolean;
  shakeDir?: number;
}

export interface ResonanceBroadcastPayload {
  fromUserId: string;
  fromLabel: string;
  toUserId: string;
  toLabel: string;
  faction: Faction;
  timestamp: number;
}

const GLYPHS: Array<{ glyph: PlayerGlyph; char: string }> = [
  { glyph: "circle", char: "○" },
  { glyph: "diamond", char: "◇" },
  { glyph: "double", char: "◎" },
  { glyph: "triangle", char: "△" },
  { glyph: "star", char: "✦" },
  { glyph: "plus", char: "＋" },
];

const LONDON_CALLSIGNS = [
  "Southbank",
  "Greenwich",
  "Bankside",
  "Westminster",
  "Soho",
  "Battersea",
  "Kew",
  "Bloomsbury",
  "Hampstead",
  "Shoreditch",
  "Vauxhall",
  "Chelsea",
];

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministic personal sky anchor & minimalist glyph derived from anonymous userId.
 * Keeps every player spatially recognizable on the shared big screen without storing PII.
 */
export function getPlayerIdentity(userId: string): PlayerIdentity {
  const h = hashString(userId || "anon-london");
  const h2 = hashString(`${userId}:y`);
  const g = GLYPHS[h % GLYPHS.length];
  const place = LONDON_CALLSIGNS[(h >>> 4) % LONDON_CALLSIGNS.length];

  // Spread evenly across the sky above the London skyline (0.14 .. 0.86)
  const anchorX = 0.14 + ((h % 1000) / 1000) * 0.72;
  // Upper sky arc (0.21 .. 0.43), gently avoiding the very bottom of skyline
  const anchorY = 0.21 + ((h2 % 1000) / 1000) * 0.22;
  const hueShift = ((h >>> 8) % 15) - 6; // -6 .. +8 deg

  return {
    id: userId,
    glyph: g.glyph,
    glyphChar: g.char,
    label: `${place} ${g.char}`,
    anchorX,
    anchorY,
    hueShift,
  };
}

/**
 * Friendly virtual companion anchored cleanly across the sky from the local player
 * so solo visitors (e.g. testing alone at a desk) can experience Resonance Arcs.
 */
export function getCompanionIdentity(localIdentity: PlayerIdentity): PlayerIdentity {
  const companionX = localIdentity.anchorX < 0.5 ? 0.72 : 0.28;
  const companionY = localIdentity.anchorY < 0.32 ? 0.36 : 0.25;
  return {
    id: "companion-thames",
    glyph: "star",
    glyphChar: "✦",
    label: "Thames ✦",
    anchorX: companionX,
    anchorY: companionY,
    hueShift: 6,
    isCompanion: true,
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
  resonanceCount: number,
): EnsembleCopy {
  const resTag =
    resonanceCount > 0
      ? `${resonanceCount} shared ${resonanceCount === 1 ? "resonance" : "resonances"}`
      : "Cooperative sky · no winners, just weather";

  if (dominant === "idle") {
    return {
      advisory: `ENSEMBLE MODE · ACTUAL LONDON ${tempC}°C, ${condition.toUpperCase()}`,
      headline: "Quiet sky. Very polite.",
      subline: `Actual London is ${tempC}°C and ${condition.toLowerCase()}. Tap, tilt, or breathe to join in.`,
    };
  }
  if (dominant === "rain") {
    return {
      advisory: `ENSEMBLE MODE · ${resTag.toUpperCase()}`,
      headline: "Shared drizzle. Rather civilised.",
      subline:
        "Nobody's winning — we're just collectively agreeing it's umbrella weather.",
    };
  }
  if (dominant === "fog") {
    return {
      advisory: `ENSEMBLE MODE · ${resTag.toUpperCase()}`,
      headline: "A polite London pea-souper.",
      subline:
        "The Shard has left the chat, but everyone's lights can still find each other.",
    };
  }
  if (dominant === "sun") {
    return {
      advisory: `ENSEMBLE MODE · ${resTag.toUpperCase()}`,
      headline: "Suspiciously warm cooperation.",
      subline: `Actual London is still ${tempC}°C (${condition.toLowerCase()}). We made a nicer one together.`,
    };
  }
  return {
    advisory: `ENSEMBLE MODE · ${resTag.toUpperCase()}`,
    headline: "Four seasons, zero arguments.",
    subline:
      "Rain, fog, and sun layering like a very British chamber ensemble.",
  };
}

const RESONANCE_WHISPERS = [
  (partner: string) => `Resonated with ${partner} across the Thames.`,
  (partner: string) => `${partner} echoed your light. Rather civilised.`,
  (partner: string) => `Shared harmony with ${partner} — still grey outside, though.`,
  (partner: string) => `Your sky crossed paths with ${partner}.`,
];

export function formatResonanceWhisper(partnerLabel: string, index: number): string {
  const fn = RESONANCE_WHISPERS[index % RESONANCE_WHISPERS.length];
  return fn(partnerLabel);
}

export const INPUT_COMFORT_OPTIONS: Array<{
  mode: InputComfortMode;
  label: string;
  shortHint: string;
}> = [
  {
    mode: "auto",
    label: "Auto",
    shortHint: "Tap, hold, tilt, shake, or breathe — any gesture works.",
  },
  {
    mode: "touch",
    label: "Touch / Hold",
    shortHint: "Single tap or gentle press-and-hold, full equal weight.",
  },
  {
    mode: "tilt",
    label: "Gentle Tilt",
    shortHint: "Tilt your phone softly to pour your chosen weather — no shaking.",
  },
  {
    mode: "breath",
    label: "Breath / Hum",
    shortHint: "Gentle exhale or soft hum drives whichever weather you choose.",
  },
];
