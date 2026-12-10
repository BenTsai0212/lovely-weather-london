"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LondonCanvas } from "@/components/weather/london-canvas";
import {
  formatGmtClock,
  getWeatherCopy,
  normalizeShares,
  resolveDominantWeather,
} from "@/lib/weather/copy";
import { DEFAULT_TUNING } from "@/lib/weather/tuning";
import type { CastBurst, Faction, WeatherShares } from "@/lib/weather/types";

const PREVIEW_PRESETS: Record<Faction, WeatherShares> = {
  rain: { rain: 0.72, fog: 0.16, sun: 0.12 },
  fog: { rain: 0.12, fog: 0.76, sun: 0.12 },
  sun: { rain: 0.1, fog: 0.14, sun: 0.76 },
};

const FACTION_LABELS: Record<Faction, { label: string; hint: string }> = {
  rain: { label: "Rain", hint: "Tap to pour" },
  fog: { label: "Fog", hint: "Hold to mist" },
  sun: { label: "Sun", hint: "Rub to blaze" },
};

export function WeatherStage() {
  const [selectedFaction, setSelectedFaction] = useState<Faction>("rain");
  const [counts, setCounts] = useState<Record<Faction, number>>({
    rain: 9,
    fog: 4,
    sun: 4,
  });
  const [gmtClock, setGmtClock] = useState<string>("--:-- GMT");

  const burstsRef = useRef<CastBurst[]>([]);
  const rainTiltRef = useRef<number>(0);
  const edgePulseRef = useRef<number>(0);
  const bigBenFlashRef = useRef<number>(0);
  const foghornPulseRef = useRef<number>(0);

  useEffect(() => {
    const updateClock = () => setGmtClock(formatGmtClock(new Date()));
    updateClock();
    const timer = window.setInterval(updateClock, 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const totalCasts = counts.rain + counts.fog + counts.sun;
  const targetShares = useMemo(
    () => normalizeShares(counts),
    [counts],
  );
  const dominant = useMemo(
    () => resolveDominantWeather(targetShares, totalCasts),
    [targetShares, totalCasts],
  );
  const copy = useMemo(() => getWeatherCopy(dominant, "rain"), [dominant]);

  const handlePreviewCast = useCallback(
    (faction: Faction, normX: number, normY: number) => {
      burstsRef.current.push({
        id: `${Date.now()}-${Math.random()}`,
        faction,
        x: normX,
        y: normY,
        intensity: 2,
        createdAt: performance.now(),
      });
      edgePulseRef.current = 0.85;
      setCounts((prev) => ({
        ...prev,
        [faction]: prev[faction] + 3,
      }));
    },
    [],
  );

  const handleStagePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement;
      if (target.closest("button")) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const normX = (e.clientX - rect.left) / Math.max(1, rect.width);
      const normY = (e.clientY - rect.top) / Math.max(1, rect.height);
      handlePreviewCast(selectedFaction, normX, normY);
    },
    [handlePreviewCast, selectedFaction],
  );

  const selectFactionPreset = useCallback((faction: Faction) => {
    setSelectedFaction(faction);
    const preset = PREVIEW_PRESETS[faction];
    setCounts({
      rain: Math.round(preset.rain * 24),
      fog: Math.round(preset.fog * 24),
      sun: Math.round(preset.sun * 24),
    });
    edgePulseRef.current = 0.65;
  }, []);

  const pct = {
    rain: Math.round(targetShares.rain * 100),
    fog: Math.round(targetShares.fog * 100),
    sun: Math.round(targetShares.sun * 100),
  };

  return (
    <main
      onPointerDown={handleStagePointerDown}
      className="relative h-[100dvh] w-screen overflow-hidden bg-[#070503] text-[#ffcf70] weather-stage-lock"
    >
      <LondonCanvas
        targetShares={targetShares}
        tuning={DEFAULT_TUNING}
        burstsRef={burstsRef}
        rainTiltRef={rainTiltRef}
        edgePulseRef={edgePulseRef}
        bigBenFlashRef={bigBenFlashRef}
        foghornPulseRef={foghornPulseRef}
      />

      {/* Top-left 3-tier British deadpan typography floating directly over sky */}
      <header className="pointer-events-none fixed left-5 right-5 top-5 z-10 max-w-xl sm:left-8 sm:top-7">
        <p className="font-mono-label text-[10px] tracking-[0.2em] uppercase text-[#ffcf70]/80 drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)] sm:text-[11px]">
          LOVELY WEATHER WE&apos;RE HAVING · {copy.alert}
        </p>

        <h1 className="font-editorial italic font-normal text-3xl leading-[1.06] tracking-[-0.01em] text-[#ffe19c] drop-shadow-[0_2px_14px_rgba(0,0,0,0.92)] mt-1.5 sm:text-5xl">
          &ldquo;{copy.headline}&rdquo;
        </h1>

        <blockquote className="mt-3 max-w-md border-l border-[#ffbe4f]/45 pl-3 text-xs leading-relaxed text-[#ffcf70]/85 drop-shadow-[0_1px_8px_rgba(0,0,0,0.95)] sm:text-[13px]">
          <span className="font-mono-label text-[10px] uppercase tracking-[0.14em] text-[#ffb845]/90 mr-2">
            BBC R4 SHIPPING · {gmtClock}
          </span>
          <span className="block mt-0.5">{copy.shippingForecast}</span>
        </blockquote>
      </header>

      {/* Bottom faction selector & comparison bar (cardless monochrome) */}
      <footer className="fixed inset-x-0 bottom-0 z-10 flex flex-col gap-3 px-5 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-8 sm:pb-6">
        <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3">
          {(["rain", "fog", "sun"] as const).map((faction) => {
            const active = selectedFaction === faction;
            return (
              <button
                key={faction}
                type="button"
                onClick={() => selectFactionPreset(faction)}
                className={`group flex items-baseline gap-2 border px-3.5 py-1.5 font-mono-label text-[11px] uppercase tracking-[0.16em] transition-all duration-200 ${
                  active
                    ? "border-[#ffd27a] bg-[#ffb845]/20 text-[#ffe6ad] shadow-[0_0_18px_rgba(255,180,55,0.28)]"
                    : "border-[#ffbe4f]/30 bg-black/35 text-[#ffcf70]/75 hover:border-[#ffbe4f]/65 hover:text-[#ffe19c]"
                }`}
              >
                <span>{FACTION_LABELS[faction].label}</span>
                <span className="text-[10px] text-[#ffb845]/85 tabular-nums">
                  {pct[faction]}%
                </span>
              </button>
            );
          })}
          <span className="pointer-events-none hidden font-mono-label text-[10px] uppercase tracking-[0.14em] text-[#ffcf70]/55 sm:inline ml-1">
            · {FACTION_LABELS[selectedFaction].hint} anywhere
          </span>
        </div>

        <div className="pointer-events-none flex flex-col gap-1 border-t border-[#ffbe4f]/20 pt-2.5 text-[11px] text-[#ffcf70]/85 drop-shadow-[0_1px_6px_rgba(0,0,0,0.95)] sm:flex-row sm:items-center sm:justify-between">
          <p className="font-mono-label tracking-[0.04em]">
            The room says:{" "}
            <span className="text-[#ffe4a6]">{copy.roomSlang}</span> · Actual
            London:{" "}
            <span className="text-[#ffcf70]/75">
              11°C, Spitting. Typical.
            </span>
          </p>

          <p className="flex items-center gap-2 font-mono-label text-[10px] tracking-[0.08em] text-[#ffcf70]/75 sm:text-[11px]">
            <span className="amber-breath inline-block h-2 w-2 rounded-full bg-[#ffb845]" />
            <span>
              Live via Supabase Realtime · {totalCasts} casts in the last minute
            </span>
          </p>
        </div>
      </footer>
    </main>
  );
}
