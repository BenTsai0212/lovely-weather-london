"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BattleVerdictOverlay,
  type BattleVerdictSnapshot,
} from "@/components/weather/battle-verdict";
import { LondonCanvas } from "@/components/weather/london-canvas";
import { StageQrCode } from "@/components/weather/stage-qr-code";
import { TunePanel } from "@/components/weather/tune-panel";
import { WeatherAudioEngine } from "@/lib/weather/audio-engine";
import {
  formatGmtClock,
  getWeatherCopy,
  resolveDominantWeather,
} from "@/lib/weather/copy";
import { DEFAULT_TUNING } from "@/lib/weather/tuning";
import { useRealLondonWeather } from "@/lib/weather/use-real-london-weather";
import { useWeatherRoom } from "@/lib/weather/use-weather-room";
import { useWeatherSensors } from "@/lib/weather/use-weather-sensors";
import type {
  CastBurst,
  Faction,
  WeatherShares,
  WeatherTuning,
} from "@/lib/weather/types";

const FACTION_META: Record<Faction, { label: string; gesture: string }> = {
  rain: { label: "Rain", gesture: "Tap to pour" },
  fog: { label: "Fog", gesture: "Hold to mist" },
  sun: { label: "Sun", gesture: "Rub to blaze" },
};

const BATTLE_DURATION_SEC = 30;
const FALLBACK_ORIGIN = "https://lovely-weather-london.vercel.app";

export function WeatherStage() {
  const [selectedFaction, setSelectedFaction] = useState<Faction>("rain");
  const [gmtClock, setGmtClock] = useState<string>("--:-- GMT");
  const [isScreenMode, setIsScreenMode] = useState(false);
  const [isStageMode, setIsStageMode] = useState(false);
  const [isTuneEnabled, setIsTuneEnabled] = useState(false);
  const [showTunePanel, setShowTunePanel] = useState(false);
  const [tuning, setTuning] = useState<WeatherTuning>(DEFAULT_TUNING);
  const [overrideShares, setOverrideShares] = useState<WeatherShares | null>(
    null,
  );
  const [stageJoinUrl, setStageJoinUrl] = useState(
    `${FALLBACK_ORIGIN}/?stage=1`,
  );
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [isMuted, setIsMuted] = useState(false);

  // 30-second stage battle state (/?screen mode)
  const [battleSecondsLeft, setBattleSecondsLeft] = useState<number | null>(
    null,
  );
  const [verdict, setVerdict] = useState<BattleVerdictSnapshot | null>(null);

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

  // Detect ?screen, ?stage=1 & ?tune query params + instantiate Web Audio engine
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const screenParam =
      params.has("screen") && params.get("screen") !== "0";
    const stageParam = !screenParam && params.get("stage") === "1";
    const tuneParam = params.has("tune") && params.get("tune") !== "0";

    setIsScreenMode(screenParam);
    setIsStageMode(stageParam);
    setIsTuneEnabled(tuneParam);
    setShowTunePanel(tuneParam);
    setStageJoinUrl(`${window.location.origin}/?stage=1`);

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

  // Always keep latest room state in ref for zero-stale battle verdict capture
  const latestRoomRef = useRef(room);
  latestRoomRef.current = room;
  const latestClockRef = useRef(gmtClock);
  latestClockRef.current = gmtClock;

  const activeShares = overrideShares ?? room.shares;
  const activeDominant = overrideShares
    ? resolveDominantWeather(overrideShares, 24)
    : room.dominant;

  const copy = useMemo(
    () => getWeatherCopy(activeDominant, realWeather.faction),
    [activeDominant, realWeather.faction],
  );

  // Sync tuning audio volume live to Web Audio engine
  useEffect(() => {
    audioRef.current?.setVolume(tuning.audioVolume);
  }, [tuning.audioVolume]);

  // Start / reset 30-second stage battle
  const startBattle = useCallback(() => {
    ensureAudioUnlocked();
    setVerdict(null);
    setBattleSecondsLeft(BATTLE_DURATION_SEC);
  }, [ensureAudioUnlocked]);

  const cancelBattle = useCallback(() => {
    setBattleSecondsLeft(null);
  }, []);

  // Countdown tick + Big Ben finale chime & clockface flash at 0
  useEffect(() => {
    if (battleSecondsLeft === null) return;

    if (battleSecondsLeft <= 0) {
      setBattleSecondsLeft(null);
      bigBenFlashRef.current = 1.0;
      audioRef.current?.playBigBenChime();

      const snap = latestRoomRef.current;
      setVerdict({
        dominant: snap.dominant,
        shares: { ...snap.shares },
        totalCasts: snap.totalCasts,
        activeCasters: snap.activeCasters,
        gmtClock: latestClockRef.current,
      });
      return;
    }

    const timer = window.setTimeout(() => {
      setBattleSecondsLeft((prev) => (prev === null ? null : prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [battleSecondsLeft]);

  // Spacebar shortcut on /?screen to start/restart 30s battle effortlessly on stage
  useEffect(() => {
    if (!isScreenMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space" && !e.repeat) {
        e.preventDefault();
        if (battleSecondsLeft === null) {
          startBattle();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isScreenMode, battleSecondsLeft, startBattle]);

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

  const handleShakeRain = useCallback(
    (tilt: number, intensity: number) => {
      rainTiltRef.current = tilt;
      const normX = Math.max(0.15, Math.min(0.85, 0.5 + tilt * 0.28));
      triggerLocalCast("rain", normX, 0.28, intensity, { tilt });
    },
    [triggerLocalCast],
  );

  const handleBlowFog = useCallback(
    (strength: number) => {
      // First impart a subtle wind gust, then erupt mist upward from screen bottom edge
      rainTiltRef.current = (Math.random() - 0.5) * 0.7;
      const bx = 0.26 + Math.random() * 0.48;
      triggerLocalCast("fog", bx, 0.9, strength > 1.0 ? 2 : 1);
    },
    [triggerLocalCast],
  );

  const sensors = useWeatherSensors({
    enabled: !isScreenMode,
    onShakeRain: handleShakeRain,
    onBlowFog: handleBlowFog,
  });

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

      // Big screen mode only unlocks audio on tap — never casts over audience votes
      if (isScreenMode) return;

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
    [
      ensureAudioUnlocked,
      isScreenMode,
      selectedFaction,
      triggerLocalCast,
      clearFogHold,
    ],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (isScreenMode || !pointerDownRef.current) return;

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
    [isScreenMode, selectedFaction, triggerLocalCast],
  );

  const handlePointerEnd = useCallback(() => {
    pointerDownRef.current = false;
    lastRubRef.current = null;
    rubDistRef.current = 0;
    clearFogHold();
  }, [clearFogHold]);

  const pct = {
    rain: Math.round(activeShares.rain * 100),
    fog: Math.round(activeShares.fog * 100),
    sun: Math.round(activeShares.sun * 100),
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
        targetShares={activeShares}
        tuning={tuning}
        burstsRef={burstsRef}
        rainTiltRef={rainTiltRef}
        edgePulseRef={edgePulseRef}
        bigBenFlashRef={bigBenFlashRef}
        foghornPulseRef={foghornPulseRef}
        onLightningFlash={handleLightningFlash}
        onFrameShares={handleFrameShares}
      />

      {/* Top-right minimal monochrome controls (audio + 30s battle on /?screen + ?tune) */}
      <div className="fixed right-5 top-5 z-20 flex flex-col items-end gap-2 sm:right-8 sm:top-7">
        <div className="flex items-center gap-2">
          {isTuneEnabled && (
            <button
              type="button"
              onClick={() => setShowTunePanel((prev) => !prev)}
              className="border border-[#ffbe4f]/40 bg-black/45 px-2.5 py-1 font-mono-label text-[10px] uppercase tracking-[0.16em] text-[#ffe19c] hover:border-[#ffd27a]"
            >
              {showTunePanel ? "TUNE · OPEN" : "TUNE"}
            </button>
          )}
          {isScreenMode && battleSecondsLeft === null && (
            <button
              type="button"
              onClick={startBattle}
              className="border border-[#ffd27a] bg-[#ffb845]/20 px-3 py-1 font-mono-label text-[10px] uppercase tracking-[0.18em] text-[#ffe6ad] shadow-[0_0_18px_rgba(255,180,55,0.28)] transition-colors hover:bg-[#ffb845]/30"
            >
              START 30S BATTLE
            </button>
          )}
          {isScreenMode && battleSecondsLeft !== null && (
            <button
              type="button"
              onClick={cancelBattle}
              className="border border-[#ffbe4f]/40 bg-black/45 px-2.5 py-1 font-mono-label text-[10px] uppercase tracking-[0.16em] text-[#ffcf70]/80 hover:border-[#ffd27a]"
            >
              CANCEL
            </button>
          )}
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

        {/* Live 30-second countdown readout on big screen */}
        {isScreenMode && battleSecondsLeft !== null && (
          <div className="pointer-events-none mt-1 text-right">
            <p className="font-mono-label text-[10px] uppercase tracking-[0.22em] text-[#ffb845]">
              30-SECOND WEATHER BATTLE
            </p>
            <p
              className={`font-mono-label text-5xl font-medium tabular-nums leading-none tracking-[-0.02em] drop-shadow-[0_2px_20px_rgba(0,0,0,0.95)] sm:text-6xl ${
                battleSecondsLeft <= 5
                  ? "text-[#fff0c2] animate-pulse"
                  : "text-[#ffe19c]"
              }`}
            >
              00:{String(battleSecondsLeft).padStart(2, "0")}
            </p>
          </div>
        )}
      </div>

      {/* Top-left 3-tier British deadpan typography floating directly over sky */}
      <header
        className={`pointer-events-none fixed left-5 top-5 z-10 sm:left-8 sm:top-7 ${
          isScreenMode ? "right-56 max-w-2xl" : "right-28 max-w-xl"
        }`}
      >
        <p className="font-mono-label text-[10px] tracking-[0.2em] uppercase text-[#ffcf70]/80 drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)] sm:text-[11px]">
          LOVELY WEATHER WE&apos;RE HAVING · {copy.alert}
        </p>

        <h1
          className={`font-editorial italic font-normal leading-[1.06] tracking-[-0.01em] text-[#ffe19c] drop-shadow-[0_2px_14px_rgba(0,0,0,0.92)] mt-1.5 ${
            isScreenMode ? "text-4xl sm:text-6xl" : "text-3xl sm:text-5xl"
          }`}
        >
          &ldquo;{copy.headline}&rdquo;
        </h1>

        <blockquote className="mt-3 max-w-md border-l border-[#ffbe4f]/45 pl-3 text-xs leading-relaxed text-[#ffcf70]/85 drop-shadow-[0_1px_8px_rgba(0,0,0,0.95)] sm:text-[13px]">
          <span className="font-mono-label text-[10px] uppercase tracking-[0.14em] text-[#ffb845]/90 mr-2">
            BBC R4 SHIPPING · {gmtClock}
          </span>
          <span className="block mt-0.5">{copy.shippingForecast}</span>
        </blockquote>
      </header>

      {/* Big Screen bottom-right high-contrast amber QR code */}
      {isScreenMode && (
        <aside className="fixed bottom-14 right-5 z-20 sm:bottom-16 sm:right-8">
          <StageQrCode url={stageJoinUrl} size={148} />
        </aside>
      )}

      {/* Bottom controls & comparison bar (cardless monochrome) */}
      <footer className="fixed inset-x-0 bottom-0 z-10 flex flex-col gap-3 px-5 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-8 sm:pb-6">
        {isScreenMode ? (
          /* Big screen mode: clean live share readout, no touch buttons */
          <div className="pointer-events-none flex items-center gap-5 font-mono-label text-xs uppercase tracking-[0.18em] text-[#ffe19c]/90 drop-shadow-[0_1px_8px_rgba(0,0,0,0.95)]">
            <span>
              Rain <strong className="tabular-nums text-[#ffe9b4]">{pct.rain}%</strong>
            </span>
            <span className="text-[#ffbe4f]/45">·</span>
            <span>
              Fog <strong className="tabular-nums text-[#ffe9b4]">{pct.fog}%</strong>
            </span>
            <span className="text-[#ffbe4f]/45">·</span>
            <span>
              Sun <strong className="tabular-nums text-[#ffe9b4]">{pct.sun}%</strong>
            </span>
          </div>
        ) : (
          /* Mobile / interactive mode: monochrome faction selector */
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

            {/* Explicit opt-in iPhone sensor triggers (never prompted on load) */}
            {selectedFaction === "rain" &&
              sensors.motionStatus !== "unsupported" && (
                <button
                  type="button"
                  onClick={() => {
                    ensureAudioUnlocked();
                    void sensors.toggleMotionSensor();
                  }}
                  className={`border px-2.5 py-1.5 font-mono-label text-[10px] uppercase tracking-[0.15em] transition-colors ${
                    sensors.motionStatus === "active"
                      ? "border-[#ffd27a] bg-[#ffb845]/25 text-[#ffe6ad]"
                      : "border-[#ffbe4f]/30 bg-black/40 text-[#ffcf70]/75 hover:border-[#ffbe4f]/70 hover:text-[#ffe19c]"
                  }`}
                >
                  {sensors.motionStatus === "active"
                    ? "SHAKE · LIVE"
                    : sensors.motionStatus === "denied"
                      ? "SHAKE · DENIED"
                      : "SHAKE · ENABLE"}
                </button>
              )}

            {selectedFaction === "fog" &&
              sensors.micStatus !== "unsupported" && (
                <button
                  type="button"
                  onClick={() => {
                    ensureAudioUnlocked();
                    void sensors.toggleMicSensor();
                  }}
                  className={`border px-2.5 py-1.5 font-mono-label text-[10px] uppercase tracking-[0.15em] transition-colors ${
                    sensors.micStatus === "active"
                      ? "border-[#ffd27a] bg-[#ffb845]/25 text-[#ffe6ad]"
                      : sensors.micStatus === "calibrating"
                        ? "border-[#ffd27a]/70 bg-[#ffb845]/15 text-[#ffe19c] animate-pulse"
                        : "border-[#ffbe4f]/30 bg-black/40 text-[#ffcf70]/75 hover:border-[#ffbe4f]/70 hover:text-[#ffe19c]"
                  }`}
                >
                  {sensors.micStatus === "calibrating"
                    ? "CALIBRATING 1S…"
                    : sensors.micStatus === "active"
                      ? "BLOW · LIVE"
                      : sensors.micStatus === "denied"
                        ? "MIC · DENIED"
                        : "BLOW · ENABLE"}
                </button>
              )}
          </div>
        )}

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

      {/* 30-second battle Shipping Forecast verdict overlay */}
      {isScreenMode && verdict && (
        <BattleVerdictOverlay
          verdict={verdict}
          realWeather={realWeather}
          onRunAgain={startBattle}
          onDismiss={() => setVerdict(null)}
        />
      )}

      {/* Hidden ?tune live visual/audio tuning panel */}
      {isTuneEnabled && showTunePanel && (
        <TunePanel
          tuning={tuning}
          onChange={setTuning}
          overrideShares={overrideShares}
          onOverrideShares={setOverrideShares}
          onTestBigBen={() => {
            ensureAudioUnlocked();
            bigBenFlashRef.current = 1.0;
            audioRef.current?.playBigBenChime();
          }}
          onClose={() => setShowTunePanel(false)}
        />
      )}
    </main>
  );
}
