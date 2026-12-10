"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Faction, RealLondonWeather } from "@/lib/weather/types";

const DEFAULT_LONDON: RealLondonWeather = {
  tempC: 11,
  condition: "Spitting",
  faction: "rain",
  shares: { rain: 0.62, fog: 0.24, sun: 0.14 },
  updatedAt: new Date(0).toISOString(),
};

function isValidFaction(v: unknown): v is Faction {
  return v === "rain" || v === "fog" || v === "sun";
}

export function useRealLondonWeather(): {
  realWeather: RealLondonWeather;
  loaded: boolean;
} {
  const [realWeather, setRealWeather] =
    useState<RealLondonWeather>(DEFAULT_LONDON);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();

    const fetchWeather = async () => {
      try {
        const { data, error } = await supabase.functions.invoke(
          "london-weather",
          {
            method: "GET",
          },
        );
        if (cancelled || error || !data) return;

        const payload = data as Partial<RealLondonWeather>;
        if (
          typeof payload.tempC === "number" &&
          typeof payload.condition === "string" &&
          isValidFaction(payload.faction) &&
          payload.shares &&
          typeof payload.shares.rain === "number" &&
          typeof payload.shares.fog === "number" &&
          typeof payload.shares.sun === "number"
        ) {
          setRealWeather({
            tempC: payload.tempC,
            condition: payload.condition,
            faction: payload.faction,
            shares: payload.shares,
            updatedAt: payload.updatedAt ?? new Date().toISOString(),
          });
          setLoaded(true);
        }
      } catch {
        // Keep graceful default London fallback
      }
    };

    fetchWeather();
    const timer = window.setInterval(fetchWeather, 5 * 60 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  return { realWeather, loaded };
}
