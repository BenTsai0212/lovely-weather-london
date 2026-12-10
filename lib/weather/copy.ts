import type { Faction, WeatherDominant, WeatherShares } from "./types";

export interface WeatherCopyBundle {
  alert: string;
  headline: string;
  shippingForecast: string;
  roomSlang: string;
}

const FACTION_ALERTS: Record<WeatherDominant, string> = {
  rain: "MET OFFICE UNOFFICIAL · UMBRELLA INVERSION LIKELY",
  fog: "VISIBILITY PURELY THEORETICAL",
  sun: "PUB GARDENS AT CAPACITY",
  tied: "BRING A BROLLY ANYWAY",
  idle: "NO ACTIVE CASTS · DEFAULTING TO REAL LONDON",
};

const FACTION_HEADLINES: Record<WeatherDominant, string> = {
  rain: "Lovely weather for ducks.",
  fog: "Bit grey, innit.",
  sun: "Don't get used to it.",
  tied: "Four seasons in one day. Typical.",
  idle: "Nobody's voting. So London wins.",
};

const SHIPPING_FORECASTS: Record<Faction | "tied", string> = {
  rain: "Thames, Westminster, Southwark. Rain at times, becoming personal. Visibility: why bother. Umbrella inversion likely near Waterloo.",
  fog: "Thames, Westminster, Southwark. Fog patches, thickening. Visibility very poor. The Shard is currently a rumour.",
  sun: "Thames, Westminster, Bankside. Suspiciously bright, hazy sodium glare. Visibility good. Immediate sunburn and Tube complaints expected.",
  tied: "Thames, Westminster, Greenwich. Variable, deeply indecisive. Sunglasses and a raincoat strongly advised simultaneously.",
};

const ROOM_SLANG: Record<Faction | "tied", string> = {
  rain: "Bucketing down!",
  fog: "Pea-souper!",
  sun: "Scorchio!",
  tied: "Bit of everything!",
};

export function resolveDominantWeather(
  shares: WeatherShares,
  totalCasts: number,
): WeatherDominant {
  if (totalCasts === 0) return "idle";
  const entries: Array<[Faction, number]> = [
    ["rain", shares.rain],
    ["fog", shares.fog],
    ["sun", shares.sun],
  ];
  entries.sort((a, b) => b[1] - a[1]);
  const [topFaction, topVal] = entries[0];
  const [, secondVal] = entries[1];

  if (topVal - secondVal < 0.08 || topVal < 0.39) {
    return "tied";
  }
  return topFaction;
}

export function getWeatherCopy(
  dominant: WeatherDominant,
  fallbackFaction: Faction = "rain",
): WeatherCopyBundle {
  const forecastKey: Faction | "tied" =
    dominant === "idle" ? fallbackFaction : dominant;
  const slangKey: Faction | "tied" =
    dominant === "idle" ? fallbackFaction : dominant;

  return {
    alert: FACTION_ALERTS[dominant],
    headline: FACTION_HEADLINES[dominant],
    shippingForecast: SHIPPING_FORECASTS[forecastKey],
    roomSlang: ROOM_SLANG[slangKey],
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
