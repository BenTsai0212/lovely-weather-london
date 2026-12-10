import "jsr:@supabase/functions-js/edge-runtime.d.ts";

type Faction = "rain" | "fog" | "sun";

interface LondonWeatherResponse {
  tempC: number;
  condition: string;
  faction: Faction;
  shares: {
    rain: number;
    fog: number;
    sun: number;
  };
  weatherCode: number;
  cloudCover: number;
  windKmh: number;
  updatedAt: string;
  source: "open-meteo" | "fallback";
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Content-Type": "application/json",
};

const OPEN_METEO_URL =
  "https://api.open-meteo.com/v1/forecast?latitude=51.5074&longitude=-0.1278&current=temperature_2m,relative_humidity_2m,precipitation,rain,showers,weather_code,cloud_cover,wind_speed_10m&timezone=Europe%2FLondon";

let cachedPayload: { data: LondonWeatherResponse; fetchedAt: number } | null =
  null;
const CACHE_TTL_MS = 3 * 60 * 1000;

function mapWmoToBritishWeather(
  code: number,
  tempC: number,
  cloudCover: number,
  precipitation: number,
): Pick<LondonWeatherResponse, "condition" | "faction" | "shares"> {
  // Thunderstorm / heavy rain
  if (
    code >= 95 ||
    code === 65 ||
    code === 82 ||
    code === 63 ||
    code === 81
  ) {
    return {
      condition: "Bucketing down",
      faction: "rain",
      shares: { rain: 0.78, fog: 0.15, sun: 0.07 },
    };
  }

  // Moderate / slight rain or showers
  if (code === 61 || code === 66 || code === 67 || code === 80) {
    return {
      condition: "Properly wet",
      faction: "rain",
      shares: { rain: 0.7, fog: 0.2, sun: 0.1 },
    };
  }

  // Drizzle or measurable light precipitation
  if (
    (code >= 51 && code <= 57) ||
    precipitation > 0.05
  ) {
    return {
      condition: "Spitting",
      faction: "rain",
      shares: { rain: 0.62, fog: 0.24, sun: 0.14 },
    };
  }

  // Snow / sleet
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return {
      condition: "Slushy chaos",
      faction: "rain",
      shares: { rain: 0.56, fog: 0.34, sun: 0.1 },
    };
  }

  // Fog / depositing rime fog
  if (code === 45 || code === 48) {
    return {
      condition: "Pea-souper",
      faction: "fog",
      shares: { rain: 0.14, fog: 0.78, sun: 0.08 },
    };
  }

  // Heavy overcast
  if (code === 3 || cloudCover >= 82) {
    return {
      condition: "Miserably grey",
      faction: "fog",
      shares: { rain: 0.22, fog: 0.64, sun: 0.14 },
    };
  }

  // Partly cloudy
  if (code === 2) {
    return {
      condition: "Overcast",
      faction: "fog",
      shares: { rain: 0.18, fog: 0.48, sun: 0.34 },
    };
  }

  // Clear / mainly clear
  if (tempC >= 20) {
    return {
      condition: "Scorchio",
      faction: "sun",
      shares: { rain: 0.06, fog: 0.1, sun: 0.84 },
    };
  }

  return {
    condition: "Suspiciously bright",
    faction: "sun",
    shares: { rain: 0.08, fog: 0.16, sun: 0.76 },
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }

  const now = Date.now();
  if (cachedPayload && now - cachedPayload.fetchedAt < CACHE_TTL_MS) {
    return new Response(JSON.stringify(cachedPayload.data), {
      headers: {
        ...CORS_HEADERS,
        "Cache-Control": "public, max-age=120",
      },
    });
  }

  try {
    const res = await fetch(OPEN_METEO_URL, {
      signal: AbortSignal.timeout(4500),
      headers: { Accept: "application/json" },
    });

    if (!res.ok) {
      throw new Error(`Open-Meteo HTTP ${res.status}`);
    }

    const json = await res.json();
    const cur = json?.current ?? {};
    const tempC = Math.round(Number(cur.temperature_2m ?? 11));
    const weatherCode = Number(cur.weather_code ?? 51);
    const cloudCover = Number(cur.cloud_cover ?? 75);
    const precipitation = Number(cur.precipitation ?? 0);
    const windKmh = Math.round(Number(cur.wind_speed_10m ?? 14));

    const mapped = mapWmoToBritishWeather(
      weatherCode,
      tempC,
      cloudCover,
      precipitation,
    );

    const payload: LondonWeatherResponse = {
      tempC,
      ...mapped,
      weatherCode,
      cloudCover,
      windKmh,
      updatedAt: new Date().toISOString(),
      source: "open-meteo",
    };

    cachedPayload = { data: payload, fetchedAt: now };

    return new Response(JSON.stringify(payload), {
      headers: {
        ...CORS_HEADERS,
        "Cache-Control": "public, max-age=120",
      },
    });
  } catch {
    const fallback: LondonWeatherResponse = {
      tempC: 11,
      condition: "Spitting",
      faction: "rain",
      shares: { rain: 0.62, fog: 0.24, sun: 0.14 },
      weatherCode: 51,
      cloudCover: 85,
      windKmh: 16,
      updatedAt: new Date().toISOString(),
      source: "fallback",
    };

    return new Response(JSON.stringify(fallback), {
      headers: {
        ...CORS_HEADERS,
        "Cache-Control": "public, max-age=30",
      },
    });
  }
});
