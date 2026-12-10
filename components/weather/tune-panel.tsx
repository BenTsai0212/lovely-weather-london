"use client";

import { DEFAULT_TUNING } from "@/lib/weather/tuning";
import type { WeatherShares, WeatherTuning } from "@/lib/weather/types";

interface TunePanelProps {
  tuning: WeatherTuning;
  onChange: (next: WeatherTuning) => void;
  overrideShares: WeatherShares | null;
  onOverrideShares: (shares: WeatherShares | null) => void;
  onTestBigBen: () => void;
  onClose: () => void;
}

interface SliderDef {
  key: keyof WeatherTuning;
  label: string;
  min: number;
  max: number;
  step: number;
}

const SLIDERS: SliderDef[] = [
  { key: "transitionSpeed", label: "Transition Speed", min: 0.5, max: 8, step: 0.1 },
  { key: "fadeFloor", label: "Fade Floor", min: 0.05, max: 0.3, step: 0.01 },
  { key: "spawnThreshold", label: "Spawn Threshold", min: 0.1, max: 0.35, step: 0.01 },
  { key: "contrastPower", label: "Contrast Exponent", min: 1.0, max: 3.5, step: 0.1 },
  { key: "rainDensity", label: "Rain Density", min: 0.2, max: 2.0, step: 0.05 },
  { key: "fogDensity", label: "Fog Density", min: 0.2, max: 2.0, step: 0.05 },
  { key: "sunRadiance", label: "Sun Radiance", min: 0.2, max: 2.0, step: 0.05 },
  { key: "riverWaveAmp", label: "Thames Wave Amp", min: 0.2, max: 2.5, step: 0.05 },
  { key: "audioVolume", label: "Master Volume", min: 0.0, max: 1.0, step: 0.02 },
];

const SHARE_PRESETS: Array<{ label: string; shares: WeatherShares | null }> = [
  { label: "LIVE", shares: null },
  { label: "RAIN 85%", shares: { rain: 0.85, fog: 0.09, sun: 0.06 } },
  { label: "FOG 85%", shares: { rain: 0.08, fog: 0.85, sun: 0.07 } },
  { label: "SUN 85%", shares: { rain: 0.06, fog: 0.09, sun: 0.85 } },
  { label: "TIED", shares: { rain: 0.34, fog: 0.33, sun: 0.33 } },
];

export function TunePanel({
  tuning,
  onChange,
  overrideShares,
  onOverrideShares,
  onTestBigBen,
  onClose,
}: TunePanelProps) {
  return (
    <aside
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed right-5 top-16 z-40 w-72 max-h-[76dvh] overflow-y-auto border border-[#ffbe4f]/45 bg-[#090603]/92 p-4 text-[#ffcf70] backdrop-blur-sm sm:right-8"
    >
      <div className="flex items-center justify-between border-b border-[#ffbe4f]/25 pb-2">
        <span className="font-mono-label text-[10px] uppercase tracking-[0.2em] text-[#ffe19c]">
          VISUAL &amp; AUDIO TUNING
        </span>
        <button
          type="button"
          onClick={onClose}
          className="font-mono-label text-[10px] uppercase tracking-[0.14em] text-[#ffcf70]/70 hover:text-[#ffe6ad]"
        >
          HIDE
        </button>
      </div>

      {/* Local preview override presets (does not write to DB) */}
      <div className="mt-3">
        <p className="font-mono-label text-[9px] uppercase tracking-[0.16em] text-[#ffcf70]/65 mb-1.5">
          LOCAL PREVIEW OVERRIDE
        </p>
        <div className="flex flex-wrap gap-1">
          {SHARE_PRESETS.map((preset) => {
            const active =
              (preset.shares === null && overrideShares === null) ||
              (preset.shares !== null &&
                overrideShares !== null &&
                preset.shares.rain === overrideShares.rain &&
                preset.shares.fog === overrideShares.fog);
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => onOverrideShares(preset.shares)}
                className={`border px-2 py-0.5 font-mono-label text-[9px] uppercase tracking-[0.12em] ${
                  active
                    ? "border-[#ffd27a] bg-[#ffb845]/25 text-[#ffe6ad]"
                    : "border-[#ffbe4f]/30 text-[#ffcf70]/75 hover:border-[#ffbe4f]/60"
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tuning sliders */}
      <div className="mt-3.5 space-y-2.5">
        {SLIDERS.map((s) => (
          <label key={s.key} className="block">
            <div className="flex items-center justify-between font-mono-label text-[10px] tracking-[0.08em]">
              <span className="text-[#ffcf70]/85">{s.label}</span>
              <span className="tabular-nums text-[#ffe19c]">
                {tuning[s.key].toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={s.min}
              max={s.max}
              step={s.step}
              value={tuning[s.key]}
              onChange={(e) =>
                onChange({
                  ...tuning,
                  [s.key]: Number(e.target.value),
                })
              }
              className="mt-1 h-1 w-full cursor-pointer appearance-none bg-[#ffbe4f]/25 accent-[#ffd275]"
            />
          </label>
        ))}
      </div>

      {/* Action helpers */}
      <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#ffbe4f]/25 pt-3">
        <button
          type="button"
          onClick={onTestBigBen}
          className="border border-[#ffd27a]/65 bg-[#ffb845]/15 px-2.5 py-1 font-mono-label text-[9px] uppercase tracking-[0.14em] text-[#ffe6ad] hover:bg-[#ffb845]/25"
        >
          TEST BIG BEN
        </button>
        <button
          type="button"
          onClick={() => {
            onChange(DEFAULT_TUNING);
            onOverrideShares(null);
          }}
          className="border border-[#ffbe4f]/35 px-2.5 py-1 font-mono-label text-[9px] uppercase tracking-[0.14em] text-[#ffcf70]/75 hover:text-[#ffe19c]"
        >
          RESET
        </button>
      </div>
    </aside>
  );
}
