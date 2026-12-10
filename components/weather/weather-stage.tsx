"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LondonCanvas } from "@/components/weather/london-canvas";
import { WeatherAudioEngine } from "@/lib/weather/audio-engine";
import { formatGmtClock, getWeatherCopy } from "@/lib/weather/copy";
import { DEFAULT_TUNING } from "@/lib/weather/tuning";
import { useRealLondonWeather } from "@/lib/weather/use-real-london-weather";
import { useWeatherRoom } from "@/lib/weather/use-weather-room";
import type { CastBurst, Faction, WeatherShares } from "@/lib/weather/types";

const FACTION_META: Record<Faction, { label: string; gesture: string }> = {
  rain: { label: "Rain", gesture: "Tap to pour" },
  fog: { label: "Fog", gesture: "Hold to mist" },
  sun: { label: "Sun", gesture: "Rub to blaze" },
};

export function WeatherStage() {
  const [selectedFaction, setSelectedFaction] = useState<Faction>("rain");
  const [gmtClock, setGmtClock] = useState<string>("--:-- GMT");
  const [isStageMode, setIsStageMode] = useState(false);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [isMuted, setIsMuted] = useState(false);

  const burstsRef = useRef<CastBurst[]>([]);
  const rainTiltRef = useRef<number>(0);
  const edgePulseRef = useRef<number>(0);
  const bigBenFlashRef = useRef<number>(0);
  const foghornPulseRef = useRef<number>(0);
  const audioRef = useRef<WeatherAudioEngine | null>(null);
  const lastAudioUpdateRef = useRef(0);

  // Pointer gesture state (fog hold timer & sun rub accumulator)
  const pointerDownRef = useRef(false);
  const pointerPosRef = useRef<{ x: number; y: number }>({ x: 0.5, y: 0.5 });
  const lastRubRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const rubDistRef = useRef(0);
  const fogHoldIntervalRef = useRef<number | null>(null);

  // Detect ?stage=1 query param & instantiate Web Audio engine
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const stageParam = params.get("stage") === "1";
    setIsStageMode(stageParam);

    const engine = new WeatherAudioEngine({
      stageMode: stageParam,
      onFoghorn: () => {
        foghornPulseRef.current = 1.0;
      },
    });
    engine.setVolume(DEFAULT_TUNING.audioVolume);
    audioRef.current = engine;

    return () => {
      engine.dispose();
      audioRef.current = null;
    };
  }, []);

  useEffect(() => {
    const updateClock = () => setGmtClock(formatGmtClock(new Date()));
    updateClock();
    const timer = window.setInterval(updateClock, 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const ensureAudioUnlocked = useCallback(() => {
    const engine = audioRef.current;
    if (!engine) return;
    engine.unlock();
    if (!audioUnlocked) {
      setAudioUnlocked(true);
    }
  }, [audioUnlocked]);

  const toggleMute = useCallback(() => {
    ensureAudioUnlocked();
    setIsMuted((prev) => {
      const next = !prev;
      audioRef.current?.setMuted(next);
      return next;
    });
  }, [ensureAudioUnlocked]);

  const handleRemoteCast = useCallback(
    ({ faction, intensity }: { faction: Faction; intensity: number }) => {
      const rx = 0.14 + Math.random() * 0.72;
      const ry =
        faction === "rain"
          ? 0.22 + Math.random() * 0.28
          : faction === "fog"
            ? 0.62 + Math.random() * 0.24
            : 0.24 + Math.random() * 0.3;

      burstsRef.current.push({
        id: `remote-${Date.now()}-${Math.random()}`,
        faction,
        x: rx,
        y: ry,
        intensity,
        createdAt: performance.now(),
        isRemote: true,
      });

      audioRef.current?.playCastSfx(faction, { isRemote: true });
    },
    [],
  );

  const { realWeather } = useRealLondonWeather();

  const room = useWeatherRoom({
    realWeather,
    onRemoteCast: handleRemoteCast,
  });

  const copy = useMemo(
    () => getWeatherCopy(room.dominant, realWeather.faction),
    [room.dominant, realWeather.faction],
  );

  const handleFrameShares = useCallback((shares: WeatherShares) => {
    const now = performance.now();
    if (now - lastAudioUpdateRef.current < 65) return;
    lastAudioUpdateRef.current = now;
    audioRef.current?.updateShares(shares);
  }, []);

  const handleLightningFlash = useCallback(() => {
    audioRef.current?.playThunder();
  }, []);

  const triggerLocalCast = useCallback(
    (
      faction: Faction,
      normX: number,
      normY: number,
      intensity = 1,
      opts?: { tilt?: number; rubSpeed?: number },
    ) => {
      burstsRef.current.push({
        id: `local-${Date.now()}-${Math.random()}`,
        faction,
        x: normX,
        y: normY,
        intensity,
        createdAt: performance.now(),
        tilt: opts?.tilt,
      });

      if (faction === "rain") {
        edgePulseRef.current = Math.min(1, edgePulseRef.current + 0.75);
      } else if (faction === "fog") {
        edgePulseRef.current = Math.min(1, edgePulseRef.current + 0.35);
      } else {
        edgePulseRef.current = Math.min(1, edgePulseRef.current + 0.5);
      }

      audioRef.current?.playCastSfx(faction, {
        isRemote: false,
        rubSpeed: opts?.rubSpeed,
      });

      room.enqueueCast(faction, intensity);
    },
    [room],
  );

  const clearFogHold = useCallback(() => {
    if (fogHoldIntervalRef.current !== null) {
      window.clearInterval(fogHoldIntervalRef.current);
      fogHoldIntervalRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearFogHold();
  }, [clearFogHold]);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      ensureAudioUnlocked();

      const target = e.target as HTMLElement;
      if (target.closest("button") || target.closest("input")) return;

      const rect = e.currentTarget.getBoundingClientRect();
      const normX = (e.clientX - rect.left) / Math.max(1, rect.width);
      const normY = (e.clientY - rect.top) / Math.max(1, rect.height);

      pointerDownRef.current = true;
      pointerPosRef.current = { x: normX, y: normY };
      lastRubRef.current = {
        x: e.clientX,
        y: e.clientY,
        time: performance.now(),
      };
      rubDistRef.current = 0;

      if (selectedFaction === "rain") {
        const subtleTilt = (normX - 0.5) * 0.45;
        rainTiltRef.current = subtleTilt;
        triggerLocalCast("rain", normX, normY, 1, { tilt: subtleTilt });
      } else if (selectedFaction === "fog") {
        rainTiltRef.current = (Math.random() - 0.5) * 0.5;
        triggerLocalCast("fog", normX, Math.max(normY, 0.58), 1);
        clearFogHold();
        fogHoldIntervalRef.current = window.setInterval(() => {
          if (!pointerDownRef.current) return;
          const pos = pointerPosRef.current;
          const jitterX = Math.max(
            0.06,
            Math.min(0.94, pos.x + (Math.random() - 0.5) * 0.1),
          );
          const baseY = Math.max(pos.y, 0.65);
          triggerLocalCast("fog", jitterX, baseY, 1);
        }, 320);
      } else {
        triggerLocalCast("sun", normX, normY, 1, { rubSpeed: 0.25 });
      }
    },
    [ensureAudioUnlocked, selectedFaction, triggerLocalCast, clearFogHold],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!pointerDownRef.current) return;

      const rect = e.currentTarget.getBoundingClientRect();
      const normX = (e.clientX - rect.left) / Math.max(1, rect.width);
      const normY = (e.clientY - rect.top) / Math.max(1, rect.height);
      pointerPosRef.current = { x: normX, y: normY };

      if (selectedFaction === "sun" && lastRubRef.current) {
        const now = performance.now();
        const dx = e.clientX - lastRubRef.current.x;
        const dy = e.clientY - lastRubRef.current.y;
        const dt = Math.max(8, now - lastRubRef.current.time);
        const dist = Math.hypot(dx, dy);
        lastRubRef.current = { x: e.clientX, y: e.clientY, time: now };
        rubDistRef.current += dist;

        if (rubDistRef.current >= 68) {
          const pxPerMs = dist / dt;
          const rubSpeed = Math.min(1.5, pxPerMs * 0.85);
          rubDistRef.current = 0;
          triggerLocalCast("sun", normX, normY, 1, { rubSpeed });
        }
      }
    },
    [selectedFaction, triggerLocalCast],
  );

  const handlePointerEnd = useCallback(() => {
    pointerDownRef.current = false;
    lastRubRef.current = null;
    rubDistRef.current = 0;
    clearFogHold();
  }, [clearFogHold]);

  const pct = {
    rain: Math.round(room.shares.rain * 100),
    fog: Math.round(room.shares.fog * 100),
    sun: Math.round(room.shares.sun * 100),
  };

  return (
    <main
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onPointerLeave={handlePointerEnd}
      className="relative h-[100dvh] w-screen overflow-hidden bg-[#070503] text-[#ffcf70] weather-stage-lock"
    >
      <LondonCanvas
        targetShares={room.shares}
        tuning={DEFAULT_TUNING}
        burstsRef={burstsRef}
        rainTiltRef={rainTiltRef}
        edgePulseRef={edgePulseRef}
        bigBenFlashRef={bigBenFlashRef}
        foghornPulseRef={foghornPulseRef}
        onLightningFlash={handleLightningFlash}
        onFrameShares={handleFrameShares}
      />

      {/* Top-right minimal monochrome audio status toggle */}
      <div className="fixed right-5 top-5 z-20 flex items-center gap-2 sm:right-8 sm:top-7">
        <button
          type="button"
          onClick={toggleMute}
          className="border border-[#ffbe4f]/30 bg-black/35 px-2.5 py-1 font-mono-label text-[10px] uppercase tracking-[0.16em] text-[#ffcf70]/80 transition-colors hover:border-[#ffd27a] hover:text-[#ffe6ad]"
        >
          {isStageMode
            ? isMuted
              ? "STAGE MUTED"
              : "STAGE SYNC · QUIET"
            : !audioUnlocked
              ? "SOUND · TAP"
              : isMuted
                ? "SOUND · OFF"
                : "SOUND · ON"}
        </button>
      </div>

      {/* Top-left 3-tier British deadpan typography floating directly over sky */}
      <header className="pointer-events-none fixed left-5 right-28 top-5 z-10 max-w-xl sm:left-8 sm:top-7">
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
                onClick={() => {
                  ensureAudioUnlocked();
                  clearFogHold();
                  setSelectedFaction(faction);
                }}
                className={`group flex items-baseline gap-2 border px-3.5 py-1.5 font-mono-label text-[11px] uppercase tracking-[0.16em] transition-all duration-200 ${
                  active
                    ? "border-[#ffd27a] bg-[#ffb845]/20 text-[#ffe6ad] shadow-[0_0_18px_rgba(255,180,55,0.28)]"
                    : "border-[#ffbe4f]/30 bg-black/35 text-[#ffcf70]/75 hover:border-[#ffbe4f]/65 hover:text-[#ffe19c]"
                }`}
              >
                <span>{FACTION_META[faction].label}</span>
                <span className="text-[10px] text-[#ffb845]/85 tabular-nums">
                  {pct[faction]}%
                </span>
              </button>
            );
          })}
          <span className="pointer-events-none font-mono-label text-[10px] uppercase tracking-[0.14em] text-[#ffcf70]/60 ml-1">
            · {FACTION_META[selectedFaction].gesture}
          </span>
        </div>

        <div className="pointer-events-none flex flex-col gap-1 border-t border-[#ffbe4f]/20 pt-2.5 text-[11px] text-[#ffcf70]/85 drop-shadow-[0_1px_6px_rgba(0,0,0,0.95)] sm:flex-row sm:items-center sm:justify-between">
          <p className="font-mono-label tracking-[0.04em]">
            The room says:{" "}
            <span className="text-[#ffe4a6]">{copy.roomSlang}</span> · Actual
            London:{" "}
            <span className="text-[#ffcf70]/75">
              {realWeather.tempC}°C, {realWeather.condition}. Typical.
            </span>
          </p>

          <p className="flex items-center gap-2 font-mono-label text-[10px] tracking-[0.08em] text-[#ffcf70]/75 sm:text-[11px]">
            <span
              className={`inline-block h-2 w-2 rounded-full bg-[#ffb845] ${
                room.realtimeConnected ? "amber-breath" : "opacity-40"
              }`}
            />
            <span>
              Live via Supabase Realtime · {room.totalCasts}{" "}
              {room.totalCasts === 1 ? "cast" : "casts"} in the last minute
              {room.activeCasters > 1 ? ` · ${room.activeCasters} online` : ""}
              {room.authStatus === "disabled" ? " (enable anon auth)" : ""}
            </span>
          </p>
        </div>
      </footer>
    </main>
  );
}
