import type { Faction, WeatherDominant, WeatherShares } from "./types";

export interface WeatherCopyBundle {
  advisory: string;
  narration: string;
  forecast: string;
  roomSlang: string;
}

const ADVISORY: Record<WeatherDominant, string> = {
  rain: "MET OFFICE UNOFFICIAL · UMBRELLA INVERSION LIKELY",
  fog: "MET OFFICE UNOFFICIAL · VISIBILITY PURELY THEORETICAL",
  sun: "MET OFFICE UNOFFICIAL · PUB GARDENS AT CAPACITY",
  tied: "MET OFFICE UNOFFICIAL · BRING A BROLLY ANYWAY",
  idle: "NO ACTIVE CASTS · DEFAULTING TO REAL LONDON",
};

const NARRATION: Record<WeatherDominant, string> = {
  rain: "Lovely weather for ducks.",
  fog: "Bit grey, innit.",
  sun: "Don't get used to it.",
  tied: "Four seasons in one day. Typical.",
  idle: "Nobody's voting. So London wins.",
};

const FORECAST: Record<Exclude<WeatherDominant, "idle">, string> = {
  rain: "Thames, Westminster, Southwark. Rain at times, becoming personal. Visibility: why bother. Umbrella inversion likely near Waterloo.",
  fog: "Thames, Westminster, Southwark. Fog patches, thickening. Visibility very poor. The Shard is currently a rumour.",
  sun: "Thames, Westminster, Bankside. Suspiciously bright, hazy sodium glare. Visibility good. Immediate sunburn and Tube complaints expected.",
  tied: "Thames, Westminster, Greenwich. Variable, deeply indecisive. Sunglasses and a raincoat strongly advised simultaneously.",
};

const ROOM_SLANG: Record<WeatherDominant, string> = {
  rain: "Bucketing down!",
  fog: "Pea-souper!",
  sun: "Scorchio!",
  tied: "Bit of everything!",
  idle: "Actual London (uncontested)",
};

export function resolveDominantWeather(
  shares: WeatherShares,
  totalCasts: number,
): WeatherDominant {
  if (totalCasts === 0) return "idle";
  const sorted: Array<[Faction, number]> = [
    ["rain", shares.rain],
    ["fog", shares.fog],
    ["sun", shares.sun],
  ];
  sorted.sort((a, b) => b[1] - a[1]);

  if (sorted[0][1] - sorted[1][1] < 0.085) {
    return "tied";
  }
  return sorted[0][0];
}

export function getWeatherCopy(
  dominant: WeatherDominant,
  actualTempC = 7,
  actualDesc = "Spitting",
): WeatherCopyBundle {
  const forecast =
    dominant === "idle"
      ? `Thames, Westminster, Southwark. Room silent; reality reasserting itself at ${actualTempC}°C and ${actualDesc.toLowerCase()}. Cast anything to bend London.`
      : FORECAST[dominant];

  return {
    advisory: ADVISORY[dominant],
    narration: NARRATION[dominant],
    forecast,
    roomSlang: ROOM_SLANG[dominant],
  };
}

export function formatGmtClock(date: Date): string {
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mm = String(date.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm} GMT`;
}

export function normalizeShares(raw: WeatherShares): WeatherShares {
  const sum = raw.rain + raw.fog + raw.sun;
  if (sum <= 0.0001) {
    return { rain: 1 / 3, fog: 1 / 3, sun: 1 / 3 };
  }
  return {
    rain: raw.rain / sum,
    fog: raw.fog / sum,
    sun: raw.sun / sum,
  };
}
