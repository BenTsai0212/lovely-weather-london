"use client";

import {
  DEFAULT_DEMO_TUNING,
  TUNE_SPEC,
  cloneTuning,
  type DemoTuning,
} from "@/lib/weather/tuning";

export type TunePresetKey =
  | "live"
  | "rain-35"
  | "rain-60"
  | "rain-85"
  | "fog-35"
  | "fog-60"
  | "fog-85"
  | "sun-35"
  | "sun-60"
  | "sun-85"
  | "tie"
  | "actual";

interface TunePanelProps {
  open: boolean;
  tuning: DemoTuning;
  activePreset: TunePresetKey;
  stageSilentMelody: boolean;
  onUpdateTuning: (next: DemoTuning) => void;
  onSelectPreset: (preset: TunePresetKey) => void;
  onSimulateShake: () => void;
  onSimulateBlow: () => void;
  onTestFoghorn: () => void;
  onTestLightning: () => void;
  onTestBigBen: () => void;
  onToggleStageSilent: () => void;
  onClose: () => void;
}

export function TunePanel({
  open,
  tuning,
  activePreset,
  stageSilentMelody,
  onUpdateTuning,
  onSelectPreset,
  onSimulateShake,
  onSimulateBlow,
  onTestFoghorn,
  onTestLightning,
  onTestBigBen,
  onToggleStageSilent,
  onClose,
}: TunePanelProps) {
  const handleSliderChange = (
    category: "visual" | "audio",
    key: string,
    val: number,
  ) => {
    const next = cloneTuning(tuning);
    (next[category] as Record<string, number>)[key] = val;
    onUpdateTuning(next);
  };

  return (
    <aside
      className={`tune-drawer ${open ? "open" : ""}`}
      aria-label="Live Tuning"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between pb-3 mb-4 border-b border-[#ffb43b]/20">
        <div>
          <div className="text-[11px] uppercase tracking-[0.22em] text-[#ffb840]">
            ?tune · Live Parameters
          </div>
          <div className="text-[11px] text-[#ffd790]/55 mt-0.5">
            Visual, audio &amp; iPhone perturbation tests
          </div>
        </div>
        <button type="button" onClick={onClose} className="ghost-btn">
          Close
        </button>
      </div>

      {/* Instant Room Mix Escalation Matrix */}
      <div className="mb-4">
        <div className="text-[10px] uppercase tracking-[0.2em] text-[#ffb840]/75 mb-2">
          Test Intensity Escalation (35% → 60% → 85%)
        </div>
        <div className="space-y-1.5">
          <div className="grid grid-cols-3 gap-1">
            {(["rain-35", "rain-60", "rain-85"] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => onSelectPreset(p)}
                className={`ghost-btn text-[10px] px-1.5 ${activePreset === p ? "active" : ""}`}
              >
                Rain {p.split("-")[1]}%
              </button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-1">
            {(["fog-35", "fog-60", "fog-85"] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => onSelectPreset(p)}
                className={`ghost-btn text-[10px] px-1.5 ${activePreset === p ? "active" : ""}`}
              >
                Fog {p.split("-")[1]}%
              </button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-1">
            {(["sun-35", "sun-60", "sun-85"] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => onSelectPreset(p)}
                className={`ghost-btn text-[10px] px-1.5 ${activePreset === p ? "active" : ""}`}
              >
                Sun {p.split("-")[1]}%
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-1 pt-0.5">
            <button
              type="button"
              onClick={() => onSelectPreset("tie")}
              className={`ghost-btn text-[10px] ${activePreset === "tie" ? "active" : ""}`}
            >
              4 Seasons Tie
            </button>
            <button
              type="button"
              onClick={() => onSelectPreset("actual")}
              className={`ghost-btn text-[10px] ${activePreset === "actual" ? "active" : ""}`}
            >
              0 Casts (Actual)
            </button>
          </div>
          {activePreset !== "live" && (
            <button
              type="button"
              onClick={() => onSelectPreset("live")}
              className="ghost-btn active w-full text-[10px] mt-1"
            >
              Return to Live Supabase Room
            </button>
          )}
        </div>
      </div>

      {/* iPhone Perturbation & Audio Easter-Egg Simulators */}
      <div className="mb-5 pt-2 border-t border-[#ffb43b]/15">
        <div className="text-[10px] uppercase tracking-[0.2em] text-[#ffb840]/75 mb-2">
          Simulate iPhone Gestures &amp; FX
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={onSimulateShake}
            className="ghost-btn"
          >
            Simulate Shake
          </button>
          <button type="button" onClick={onSimulateBlow} className="ghost-btn">
            Simulate Mic Blow
          </button>
          <button type="button" onClick={onTestFoghorn} className="ghost-btn">
            Test Foghorn
          </button>
          <button type="button" onClick={onTestLightning} className="ghost-btn">
            Test Lightning
          </button>
          <button
            type="button"
            onClick={onTestBigBen}
            className="ghost-btn col-span-2"
          >
            Test Big Ben Verdict Chime
          </button>
          <button
            type="button"
            onClick={onToggleStageSilent}
            className={`ghost-btn col-span-2 ${stageSilentMelody ? "active" : ""}`}
          >
            {stageSilentMelody
              ? "Phone ?stage=1 Mode: On (Melody Muted)"
              : "Phone ?stage=1 Mode: Off"}
          </button>
        </div>
      </div>

      {/* All 14 visual & audio sliders */}
      <div className="space-y-4 text-xs">
        {TUNE_SPEC.map((grp) => (
          <div
            key={grp.group}
            className="space-y-2.5 pt-2 border-t border-[#ffb43b]/15"
          >
            <div className="text-[10px] uppercase tracking-[0.2em] text-[#ffb840]/80">
              {grp.group}
            </div>
            {grp.items.map((item) => {
              const val = (
                tuning[item.category] as Record<string, number>
              )[item.key];
              const decimals = item.step < 0.01 ? 4 : item.step < 1 ? 2 : 0;
              return (
                <div key={`${item.category}.${item.key}`} className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-[#ffe1a8]/80">
                    <span>{item.label}</span>
                    <span className="font-mono tabular-nums text-[#ffb942]">
                      {Number(val).toFixed(decimals)}
                    </span>
                  </div>
                  <input
                    type="range"
                    className="amber-range"
                    min={item.min}
                    max={item.max}
                    step={item.step}
                    value={val}
                    onChange={(e) =>
                      handleSliderChange(
                        item.category,
                        item.key,
                        parseFloat(e.target.value),
                      )
                    }
                  />
                </div>
              );
            })}
          </div>
        ))}
      </div>

      <div className="mt-6 pt-3 border-t border-[#ffb43b]/15 flex items-center justify-between">
        <button
          type="button"
          onClick={() => {
            onUpdateTuning(cloneTuning(DEFAULT_DEMO_TUNING));
            onSelectPreset("live");
          }}
          className="ghost-btn"
        >
          Reset Defaults
        </button>
        <span className="text-[10px] text-[#ffd790]/45">
          Keys: 1/2/3 · Q · B · T · M
        </span>
      </div>
    </aside>
  );
}
