"use client";

import { getWeatherCopy } from "@/lib/weather/copy";
import type {
  Faction,
  RealLondonWeather,
  WeatherDominant,
  WeatherShares,
} from "@/lib/weather/types";

export interface BattleVerdictSnapshot {
  dominant: WeatherDominant;
  shares: WeatherShares;
  totalCasts: number;
  activeCasters: number;
  gmtClock: string;
}

interface BattleVerdictOverlayProps {
  verdict: BattleVerdictSnapshot;
  realWeather: RealLondonWeather;
  onRunAgain: () => void;
  onDismiss: () => void;
}

const VERDICT_TITLES: Record<WeatherDominant, string> = {
  rain: "THE ROOM DECLARES: RAIN",
  fog: "THE ROOM DECLARES: PEA-SOUPER FOG",
  sun: "THE ROOM DECLARES: SUSPICIOUS SUN",
  tied: "THE ROOM DECLARES: INDECISIVELY BRITISH",
  idle: "NO CONTEST: LONDON WINS BY DEFAULT",
};

export function BattleVerdictOverlay({
  verdict,
  realWeather,
  onRunAgain,
  onDismiss,
}: BattleVerdictOverlayProps) {
  const copy = getWeatherCopy(verdict.dominant, realWeather.faction);
  const pct = {
    rain: Math.round(verdict.shares.rain * 100),
    fog: Math.round(verdict.shares.fog * 100),
    sun: Math.round(verdict.shares.sun * 100),
  };

  const factions: Array<{ key: Faction; label: string }> = [
    { key: "rain", label: "RAIN" },
    { key: "fog", label: "FOG" },
    { key: "sun", label: "SUN" },
  ];

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#060402]/78 backdrop-blur-[2px] px-6">
      <div className="max-w-2xl w-full border-y border-[#ffbe4f]/45 py-8 text-left">
        <p className="font-mono-label text-[11px] uppercase tracking-[0.24em] text-[#ffb845]">
          MET OFFICE UNOFFICIAL VERDICT · {verdict.gmtClock} ·{" "}
          {VERDICT_TITLES[verdict.dominant]}
        </p>

        <h2 className="font-editorial italic text-4xl leading-[1.06] text-[#ffe5a3] mt-3 sm:text-6xl drop-shadow-[0_2px_18px_rgba(255,180,60,0.28)]">
          &ldquo;{copy.headline}&rdquo;
        </h2>

        <blockquote className="mt-5 border-l border-[#ffbe4f]/60 pl-4 text-sm leading-relaxed text-[#ffcf70]/90 sm:text-base">
          <span className="font-mono-label text-[10px] uppercase tracking-[0.18em] text-[#ffb845]/90 block mb-1">
            BBC RADIO 4 SHIPPING FORECAST — FINAL BULLETIN
          </span>
          {copy.shippingForecast}
        </blockquote>

        {/* Final proportions bar */}
        <div className="mt-6 grid grid-cols-3 gap-4 border-t border-[#ffbe4f]/25 pt-4 font-mono-label">
          {factions.map(({ key, label }) => {
            const isWinner = verdict.dominant === key;
            return (
              <div key={key} className="flex flex-col gap-1">
                <div className="flex items-baseline justify-between text-xs tracking-[0.16em]">
                  <span
                    className={
                      isWinner ? "text-[#ffe6ad]" : "text-[#ffcf70]/65"
                    }
                  >
                    {label}
                  </span>
                  <span
                    className={`tabular-nums ${
                      isWinner
                        ? "text-[#ffe6ad] text-lg"
                        : "text-[#ffcf70]/70"
                    }`}
                  >
                    {pct[key]}%
                  </span>
                </div>
                <div className="h-[2px] w-full bg-[#ffbe4f]/15 overflow-hidden">
                  <div
                    className="h-full bg-[#ffd275]"
                    style={{ width: `${pct[key]}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-t border-[#ffbe4f]/20 pt-4">
          <p className="font-mono-label text-xs text-[#ffcf70]/80">
            {verdict.totalCasts} casts
            {verdict.activeCasters > 0
              ? ` from ${verdict.activeCasters} ${verdict.activeCasters === 1 ? "Londoner" : "Londoners"}`
              : ""}{" "}
            · Actual London: {realWeather.tempC}°C, {realWeather.condition}.
            Typical.
          </p>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onRunAgain}
              className="border border-[#ffd27a] bg-[#ffb845]/20 px-4 py-1.5 font-mono-label text-[11px] uppercase tracking-[0.18em] text-[#ffe6ad] hover:bg-[#ffb845]/30 transition-colors"
            >
              RUN 30S BATTLE AGAIN
            </button>
            <button
              type="button"
              onClick={onDismiss}
              className="border border-[#ffbe4f]/35 bg-black/40 px-3.5 py-1.5 font-mono-label text-[11px] uppercase tracking-[0.16em] text-[#ffcf70]/75 hover:border-[#ffbe4f]/70 hover:text-[#ffe19c] transition-colors"
            >
              RETURN LIVE
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
