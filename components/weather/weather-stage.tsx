"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LondonCanvas,
  type LondonSceneHandle,
  type SpawnCastOpts,
} from "@/components/weather/london-canvas";
import { StageQrCode } from "@/components/weather/stage-qr-code";
import { TunePanel, type TunePresetKey } from "@/components/weather/tune-panel";
import { MuseumAudioEngine } from "@/lib/weather/audio-engine";
import {
  formatGmtClock,
  getWeatherCopy,
  resolveDominantWeather,
} from "@/lib/weather/copy";
import {
  DEFAULT_DEMO_TUNING,
  cloneTuning,
  type DemoTuning,
} from "@/lib/weather/tuning";
import { useRealLondonWeather } from "@/lib/weather/use-real-london-weather";
import {
  useWeatherRoom,
  type BattleBroadcastStart,
  type BattleBroadcastVerdict,
} from "@/lib/weather/use-weather-room";
import { useWeatherSensors } from "@/lib/weather/use-weather-sensors";
import type {
  Faction,
  WeatherDominant,
  WeatherShares,
} from "@/lib/weather/types";

const FALLBACK_ORIGIN = "https://lovely-weather-london.vercel.app";
const DEFAULT_BATTLE_SEC = 60;

interface VerdictState {
  headline: string;
  sub: string;
  verdictNumber?: number;
}

function presetToShares(
  preset: TunePresetKey,
  actualShares: WeatherShares,
): WeatherShares | null {
  if (preset === "live") return null;
  if (preset === "actual") return actualShares;
  if (preset === "tie") return { rain: 0.34, fog: 0.33, sun: 0.33 };
  const m = preset.match(/^(rain|fog|sun)-(\d+)$/);
  if (!m) return null;
  const f = m[1] as Faction;
  const primary = parseInt(m[2], 10) / 100;
  const rem = Math.max(0, 1 - primary);
  const half = rem / 2;
  const out: WeatherShares = { rain: half, fog: half, sun: half };
  out[f] = primary;
  return out;
}

function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function WeatherStage() {
  const [faction, setFactionState] = useState<Faction>("rain");
  const [gmtClock, setGmtClock] = useState<string>("--:-- GMT");
  const [screenMode, setScreenMode] = useState(false);
  const [qrEnabled, setQrEnabled] = useState(true);
  const [isStageParam, setIsStageParam] = useState(false);
  const [stageSilentMelody, setStageSilentMelody] = useState(false);
  const [stageJoinUrl, setStageJoinUrl] = useState(
    `${FALLBACK_ORIGIN}/?stage=1`,
  );

  const [soundEnabled, setSoundEnabled] = useState(false);
  const [firstCastDone, setFirstCastDone] = useState(false);
  const [hasTuneParam, setHasTuneParam] = useState(false);
  const [tuneOpen, setTuneOpen] = useState(false);
  const [tuning, setTuning] = useState<DemoTuning>(() =>
    cloneTuning(DEFAULT_DEMO_TUNING),
  );
  const [activePreset, setActivePreset] = useState<TunePresetKey>("live");

  // Customizable Battle Timer (default 60s, synced across all phones via Realtime Broadcast)
  const [battleDurationInput, setBattleDurationInput] = useState<string>(
    String(DEFAULT_BATTLE_SEC),
  );
  const [battleEndsAt, setBattleEndsAt] = useState<number | null>(null);
  const [battleActiveDuration, setBattleActiveDuration] =
    useState<number>(DEFAULT_BATTLE_SEC);
  const [battleRemaining, setBattleRemaining] = useState<number>(0);
  const [battleHost, setBattleHost] = useState(false);
  const [verdict, setVerdict] = useState<VerdictState | null>(null);
  const [verdictVisible, setVerdictVisible] = useState(false);

  // Smooth copy crossfade state matching reference prototype
  const [displayedDominant, setDisplayedDominant] =
    useState<WeatherDominant>("tied");
  const [copyFading, setCopyFading] = useState(false);

  const sceneRef = useRef<LondonSceneHandle | null>(null);
  const audioRef = useRef<MuseumAudioEngine | null>(null);
  const tuningRef = useRef<DemoTuning>(tuning);
  tuningRef.current = tuning;

  const factionRef = useRef<Faction>(faction);
  factionRef.current = faction;

  const screenModeRef = useRef(screenMode);
  screenModeRef.current = screenMode;

  const isStageParamRef = useRef(isStageParam);
  isStageParamRef.current = isStageParam;

  const battleEndsAtRef = useRef<number | null>(battleEndsAt);
  battleEndsAtRef.current = battleEndsAt;
  const battleTotalCastsRef = useRef(0);
  const battleResolvedRef = useRef(false);

  // Rolling density timestamps (1.2s for glitch shatter, 2.5s for collective surge easter egg)
  const recentCastTimesRef = useRef<number[]>([]);
  const surgeTimesRef = useRef<number[]>([]);
  const lastSurgeAtRef = useRef<number>(0);

  // Pointer gesture tracking
  const pointerRef = useRef({
    down: false,
    x: 0,
    y: 0,
    lastX: 0,
    lastY: 0,
    holdStart: 0,
    holdNextCast: 0,
    rubDist: 0,
    lastCastSent: 0,
  });

  const getRecentCastDensity = useCallback(() => {
    const cutoff = Date.now() - 1200;
    const arr = recentCastTimesRef.current;
    while (arr.length && arr[0] < cutoff) {
      arr.shift();
    }
    return arr.length;
  }, []);

  // Init query params (?screen, ?stage=1, ?tune) & MuseumAudioEngine
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const hasScreen = params.has("screen") && params.get("screen") !== "0";
    const hasStage =
      !hasScreen && params.has("stage") && params.get("stage") !== "0";
    const hasTune = params.has("tune") && params.get("tune") !== "0";

    setScreenMode(hasScreen);
    setIsStageParam(hasStage);
    setStageSilentMelody(hasStage);
    setQrEnabled(!hasStage);
    setHasTuneParam(hasTune);
    setTuneOpen(hasTune);
    setStageJoinUrl(`${window.location.origin}/?stage=1`);

    const engine = new MuseumAudioEngine({
      getTuning: () => tuningRef.current,
      getPower: () =>
        sceneRef.current?.getPower() ?? { rain: 0.14, fog: 0.14, sun: 0.14 },
      stagePhoneSilentMelody: hasStage,
      onFoghorn: () => {
        sceneRef.current?.triggerFoghornPulse();
      },
      onBigBen: () => {
        sceneRef.current?.triggerBigBenPulse();
      },
    });
    audioRef.current = engine;

    return () => {
      engine.dispose();
      audioRef.current = null;
    };
  }, []);

  // Live GMT clock
  useEffect(() => {
    const update = () => setGmtClock(formatGmtClock(new Date()));
    update();
    const id = window.setInterval(update, 10_000);
    return () => window.clearInterval(id);
  }, []);

  const unlockAudioOnGesture = useCallback(() => {
    const engine = audioRef.current;
    if (!engine) return;
    if (!engine.audioUnlocked) {
      engine.setEnabled(true);
      setSoundEnabled(true);
    } else if (engine.soundEnabled && engine.ctx?.state === "suspended") {
      void engine.ctx.resume();
    }
  }, []);

  const toggleSound = useCallback(() => {
    const engine = audioRef.current;
    if (!engine) return;
    const next = !engine.soundEnabled;
    engine.setEnabled(next);
    setSoundEnabled(next);
  }, []);

  // Live Real London Weather via Supabase Edge Function (Open-Meteo)
  const { realWeather } = useRealLondonWeather();

  // Collective surge easter egg when the room casts >= 10 times within 2.5s
  const checkCollectiveSurge = useCallback((dominantFaction: Faction) => {
    const now = Date.now();
    const arr = surgeTimesRef.current;
    arr.push(now);
    const cutoff = now - 2500;
    while (arr.length && arr[0] < cutoff) {
      arr.shift();
    }
    if (arr.length >= 10 && now - lastSurgeAtRef.current > 8500) {
      lastSurgeAtRef.current = now;
      if (dominantFaction === "rain") {
        sceneRef.current?.triggerLightning();
        audioRef.current?.triggerDistantThunder();
      } else if (dominantFaction === "fog") {
        audioRef.current?.triggerFoghorn();
      } else {
        sceneRef.current?.triggerSunSurge();
      }
    }
  }, []);

  const hideBattleVerdict = useCallback(() => {
    setVerdictVisible(false);
    window.setTimeout(() => setVerdict(null), 450);
  }, []);

  // Broadcast callbacks when master triggers battle events for all phones
  const handleBroadcastBattleStart = useCallback(
    (payload: BattleBroadcastStart) => {
      setVerdictVisible(false);
      setVerdict(null);
      setBattleHost(false);
      battleTotalCastsRef.current = 0;
      battleResolvedRef.current = false;
      setBattleActiveDuration(payload.durationSec);
      setBattleEndsAt(payload.endsAt);
      setBattleRemaining(
        Math.max(0, Math.ceil((payload.endsAt - Date.now()) / 1000)),
      );
    },
    [],
  );

  const handleBroadcastBattleCancel = useCallback(() => {
    setBattleEndsAt(null);
    setBattleRemaining(0);
    setBattleHost(false);
    battleResolvedRef.current = false;
  }, []);

  const handleBroadcastBattleVerdict = useCallback(
    (payload: BattleBroadcastVerdict) => {
      setBattleEndsAt(null);
      setBattleRemaining(0);
      setBattleHost(false);
      battleResolvedRef.current = true;
      setVerdict({
        headline: payload.headline,
        sub: payload.sub,
        verdictNumber: payload.verdictNumber,
      });
      requestAnimationFrame(() => setVerdictVisible(true));
      sceneRef.current?.triggerBigBenPulse();
      if (!isStageParamRef.current) {
        audioRef.current?.triggerBigBenBell();
      }
    },
    [],
  );

  // Remote Realtime cast handler (phones controlling the Master website!)
  const handleRemoteCast = useCallback(
    ({ faction: f, intensity }: { faction: Faction; intensity: number }) => {
      // Any incoming phone cast immediately resumes live Realtime mode
      setActivePreset("live");

      recentCastTimesRef.current.push(Date.now());
      checkCollectiveSurge(f);
      if (battleEndsAtRef.current !== null) {
        battleTotalCastsRef.current += 1;
      }

      const dims = sceneRef.current?.getDimensions() ?? {
        width: 1200,
        height: 800,
      };
      const rx = (0.14 + Math.random() * 0.72) * dims.width;
      const ry = (0.18 + Math.random() * 0.46) * dims.height;

      // On the Master website (not ?stage=1 phone), show incoming phone casts at full vividness!
      const vividMaster = !isStageParamRef.current;
      sceneRef.current?.spawnCastVisual(f, rx, ry, intensity, vividMaster, {
        intensity: vividMaster ? Math.max(1.2, intensity) : intensity,
      });

      const engine = audioRef.current;
      if (engine?.ready && engine.soundEnabled) {
        engine.playCastSfx(
          f,
          rx / Math.max(1, dims.width),
          getRecentCastDensity(),
          vividMaster,
        );
      }
    },
    [checkCollectiveSurge, getRecentCastDensity],
  );

  // Live Supabase Room (Anonymous Auth + Postgres + Realtime Changes/Presence/Broadcast + Verdicts)
  const room = useWeatherRoom({
    realWeather,
    role: isStageParam ? "phone" : "stage",
    onRemoteCast: handleRemoteCast,
    onBattleStart: handleBroadcastBattleStart,
    onBattleCancel: handleBroadcastBattleCancel,
    onBattleVerdict: handleBroadcastBattleVerdict,
  });

  // Compute effective target shares (live room vs ?tune local escalation preset)
  const presetShares = useMemo(
    () => presetToShares(activePreset, realWeather.shares),
    [activePreset, realWeather.shares],
  );
  const effectiveShares = presetShares ?? room.shares;
  const usingActualFallback =
    activePreset === "actual" ||
    (activePreset === "live" && room.isFallbackToReal);
  const effectiveDominant: WeatherDominant = useMemo(() => {
    if (usingActualFallback) return "idle";
    if (presetShares) return resolveDominantWeather(presetShares, 40);
    return room.dominant;
  }, [usingActualFallback, presetShares, room.dominant]);

  // Smooth copy fade transition when dominant weather changes
  useEffect(() => {
    if (effectiveDominant === displayedDominant) return;
    setCopyFading(true);
    const t = window.setTimeout(() => {
      setDisplayedDominant(effectiveDominant);
      setCopyFading(false);
    }, 180);
    return () => window.clearTimeout(t);
  }, [effectiveDominant, displayedDominant]);

  const copy = useMemo(
    () =>
      getWeatherCopy(
        displayedDominant,
        realWeather.tempC,
        realWeather.condition,
      ),
    [displayedDominant, realWeather.tempC, realWeather.condition],
  );

  // Keep latest refs for battle verdict
  const latestSharesRef = useRef(effectiveShares);
  latestSharesRef.current = effectiveShares;
  const latestRealRef = useRef(realWeather);
  latestRealRef.current = realWeather;
  const latestRoomRef = useRef(room);
  latestRoomRef.current = room;

  // Local cast dispatch (0-latency visual + SFX + throttled Supabase DB write)
  const registerLocalCast = useCallback(
    (
      f: Faction,
      weight = 1.0,
      x: number | null = null,
      y: number | null = null,
      opts: SpawnCastOpts = {},
    ) => {
      if (activePreset !== "live") {
        setActivePreset("live");
      }

      recentCastTimesRef.current.push(Date.now());
      checkCollectiveSurge(f);
      if (battleEndsAtRef.current !== null) {
        battleTotalCastsRef.current += 1;
      }

      const dims = sceneRef.current?.getDimensions() ?? {
        width: window.innerWidth,
        height: window.innerHeight,
      };
      const cx = x !== null ? x : (0.14 + Math.random() * 0.72) * dims.width;
      const cy = y !== null ? y : (0.18 + Math.random() * 0.46) * dims.height;

      sceneRef.current?.spawnCastVisual(f, cx, cy, weight, true, opts);

      const engine = audioRef.current;
      if (engine?.ready && engine.soundEnabled) {
        engine.playCastSfx(
          f,
          cx / Math.max(1, dims.width),
          getRecentCastDensity(),
          true,
          {
            fromBottomBreath: opts.fromBottomBreath,
            shakeDir: opts.shakeDir,
            sunFriction: sceneRef.current?.getSunFriction() ?? 0,
          },
        );
      }

      const dbIntensity = Math.max(1, Math.min(5, Math.round(weight)));
      room.enqueueCast(f, dbIntensity);

      if (!firstCastDone) {
        setFirstCastDone(true);
      }
    },
    [
      activePreset,
      checkCollectiveSurge,
      firstCastDone,
      getRecentCastDensity,
      room,
    ],
  );

  // Continuous hold-for-Fog loop
  useEffect(() => {
    const id = window.setInterval(() => {
      const p = pointerRef.current;
      if (!p.down || factionRef.current !== "fog" || screenModeRef.current) {
        return;
      }
      const now = Date.now();
      if (now - p.holdStart > 180 && now >= p.holdNextCast) {
        p.holdNextCast = now + 360;
        const dims = sceneRef.current?.getDimensions() ?? {
          width: window.innerWidth,
          height: window.innerHeight,
        };
        const nearBottom = p.y > dims.height * 0.68;
        registerLocalCast("fog", 1.25, p.x, p.y, {
          fromBottomBreath: nearBottom,
        });
      }
    }, 40);
    return () => window.clearInterval(id);
  }, [registerLocalCast]);

  // Resolve Battle Verdict on Master (records to Postgres `verdicts` + broadcasts to all phones!)
  const resolveMasterBattleVerdict = useCallback(
    async (durationSec: number) => {
      if (battleResolvedRef.current) return;
      battleResolvedRef.current = true;

      const shares = latestSharesRef.current;
      const real = latestRealRef.current;
      const curRoom = latestRoomRef.current;

      const sorted: Array<[Faction, string, number, string]> = [
        ["rain", "Rain", shares.rain, "Bucketing down."],
        ["fog", "Fog", shares.fog, "Pea-souper."],
        ["sun", "Sun", shares.sun, "Scorchio."],
      ];
      sorted.sort((a, b) => b[2] - a[2]);

      const isTie = sorted[0][2] - sorted[1][2] < 0.08;
      const winner: "rain" | "fog" | "sun" | "tied" = isTie
        ? "tied"
        : sorted[0][0];
      const winPct = Math.round(sorted[0][2] * 100);
      const rP = Math.round(shares.rain * 100);
      const fP = Math.round(shares.fog * 100);
      const sP = Math.max(0, 100 - rP - fP);
      const castsInBattle = Math.max(
        battleTotalCastsRef.current,
        curRoom.totalCasts,
      );

      const headline = isTie ? "Four seasons. Typical." : sorted[0][3];
      const baseSub = isTie
        ? `Dead heat · ${castsInBattle} casts in ${durationSec}s · Actual London: ${real.tempC}°C, ${real.condition.toLowerCase()}.`
        : `${winPct}% ${sorted[0][1]} · ${castsInBattle} casts in ${durationSec}s · Actual London: ${real.tempC}°C, ${real.condition.toLowerCase()}.`;

      // Strike Big Ben immediately on master
      audioRef.current?.triggerBigBenBell();
      sceneRef.current?.triggerBigBenPulse();

      setVerdict({ headline, sub: baseSub });
      requestAnimationFrame(() => setVerdictVisible(true));

      const verdictNum = await curRoom.recordVerdict({
        winner,
        rainPct: rP,
        fogPct: fP,
        sunPct: sP,
        totalCasts: castsInBattle,
        durationSec,
        actualTempC: real.tempC,
        actualCondition: real.condition,
      });

      const enrichedSub =
        verdictNum > 0
          ? `${baseSub} · London overruled #${verdictNum}.`
          : baseSub;

      setVerdict({ headline, sub: enrichedSub, verdictNumber: verdictNum });

      // Broadcast synchronized verdict to every connected phone in the room
      curRoom.broadcastBattleVerdict({
        headline,
        sub: enrichedSub,
        winner,
        totalCasts: castsInBattle,
        durationSec,
        verdictNumber: verdictNum,
      });
    },
    [],
  );

  // Parsed custom duration (clamped 5..600s, defaults to 60s)
  const parseCustomDuration = useCallback((): number => {
    const n = parseInt(battleDurationInput, 10);
    if (Number.isNaN(n)) return DEFAULT_BATTLE_SEC;
    return Math.max(5, Math.min(600, n));
  }, [battleDurationInput]);

  const toggleBattle = useCallback(() => {
    unlockAudioOnGesture();
    hideBattleVerdict();

    if (battleEndsAtRef.current !== null) {
      setBattleEndsAt(null);
      setBattleRemaining(0);
      setBattleHost(false);
      battleResolvedRef.current = false;
      room.broadcastBattleCancel();
      return;
    }

    const durationSec = parseCustomDuration();
    setBattleDurationInput(String(durationSec));
    const startedAt = Date.now();
    const endsAt = startedAt + durationSec * 1000;

    setActivePreset("live");
    battleTotalCastsRef.current = 0;
    battleResolvedRef.current = false;
    setBattleActiveDuration(durationSec);
    setBattleEndsAt(endsAt);
    setBattleRemaining(durationSec);
    setBattleHost(true);

    room.broadcastBattleStart({ endsAt, durationSec, startedAt });
  }, [unlockAudioOnGesture, hideBattleVerdict, parseCustomDuration, room]);

  // Synchronized countdown ticker (runs on both Master & all Phones)
  useEffect(() => {
    if (battleEndsAt === null) return;

    const tick = () => {
      const remMs = battleEndsAt - Date.now();
      const remSec = Math.max(0, Math.ceil(remMs / 1000));
      setBattleRemaining(remSec);

      if (remMs <= 0) {
        setBattleEndsAt(null);
        if (battleHost) {
          setBattleHost(false);
          void resolveMasterBattleVerdict(battleActiveDuration);
        }
      }
    };

    tick();
    const id = window.setInterval(tick, 200);
    return () => window.clearInterval(id);
  }, [
    battleEndsAt,
    battleHost,
    battleActiveDuration,
    resolveMasterBattleVerdict,
  ]);

  // iPhone Sensors (Shake for Rain, <350Hz Mic Blow for Fog)
  const handleShakeRain = useCallback(
    (tilt: number, intensity: number) => {
      if (factionRef.current !== "rain") return;
      const dims = sceneRef.current?.getDimensions() ?? {
        width: window.innerWidth,
        height: window.innerHeight,
      };
      sceneRef.current?.setShakeTilt(tilt * 0.65);
      registerLocalCast(
        "rain",
        intensity,
        dims.width * (0.5 + tilt * 0.22),
        dims.height * 0.35,
        { intensity, shakeDir: tilt },
      );
    },
    [registerLocalCast],
  );

  const handleBlowFog = useCallback(
    (strength: number) => {
      if (factionRef.current !== "fog") return;
      const dims = sceneRef.current?.getDimensions() ?? {
        width: window.innerWidth,
        height: window.innerHeight,
      };
      registerLocalCast(
        "fog",
        Math.min(2.4, 1.0 + strength),
        dims.width * (0.42 + Math.random() * 0.16),
        dims.height - 24,
        { intensity: Math.min(2.4, 1.0 + strength), fromBottomBreath: true },
      );
    },
    [registerLocalCast],
  );

  const sensors = useWeatherSensors({
    enabled: !screenMode,
    onShakeRain: handleShakeRain,
    onBlowFog: handleBlowFog,
  });

  const simulateShake = useCallback(() => {
    unlockAudioOnGesture();
    setFactionState("rain");
    const dims = sceneRef.current?.getDimensions() ?? {
      width: window.innerWidth,
      height: window.innerHeight,
    };
    const dir = Math.random() < 0.5 ? -0.65 : 0.65;
    sceneRef.current?.setShakeTilt(dir);
    registerLocalCast(
      "rain",
      2.2,
      dims.width * (0.5 + dir * 0.18),
      dims.height * 0.32,
      { intensity: 2.2, shakeDir: dir },
    );
  }, [unlockAudioOnGesture, registerLocalCast]);

  const simulateBlow = useCallback(() => {
    unlockAudioOnGesture();
    setFactionState("fog");
    const dims = sceneRef.current?.getDimensions() ?? {
      width: window.innerWidth,
      height: window.innerHeight,
    };
    for (let i = 0; i < 3; i++) {
      window.setTimeout(() => {
        registerLocalCast(
          "fog",
          1.6,
          dims.width * (0.44 + (Math.random() - 0.5) * 0.18),
          dims.height - 18,
          { intensity: 1.9, fromBottomBreath: true },
        );
      }, i * 140);
    }
  }, [unlockAudioOnGesture, registerLocalCast]);

  const handleSensorButtonClick = useCallback(async () => {
    unlockAudioOnGesture();
    if (faction === "rain") {
      if (sensors.motionStatus === "active") {
        simulateShake();
      } else {
        await sensors.toggleMotionSensor();
      }
    } else if (faction === "fog") {
      if (sensors.micStatus === "active") {
        simulateBlow();
      } else {
        await sensors.toggleMicSensor();
      }
    }
  }, [unlockAudioOnGesture, faction, sensors, simulateShake, simulateBlow]);

  // Canvas pointer handlers
  const handleCanvasPointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      unlockAudioOnGesture();
      if (screenModeRef.current) return;

      e.currentTarget.setPointerCapture(e.pointerId);
      const p = pointerRef.current;
      p.down = true;
      p.x = e.clientX;
      p.y = e.clientY;
      p.lastX = e.clientX;
      p.lastY = e.clientY;
      p.holdStart = Date.now();
      p.holdNextCast = Date.now() + 220;
      p.rubDist = 0;

      const f = factionRef.current;
      sceneRef.current?.setPointerState(true, e.clientX, e.clientY, f);

      if (f === "rain") {
        registerLocalCast("rain", 1.15, e.clientX, e.clientY);
      } else if (f === "fog") {
        const dims = sceneRef.current?.getDimensions() ?? {
          width: window.innerWidth,
          height: window.innerHeight,
        };
        const nearBottom = e.clientY > dims.height * 0.68;
        registerLocalCast("fog", 1.15, e.clientX, e.clientY, {
          fromBottomBreath: nearBottom,
        });
      } else if (f === "sun") {
        registerLocalCast("sun", 1.15, e.clientX, e.clientY);
      }
    },
    [unlockAudioOnGesture, registerLocalCast],
  );

  const handleCanvasPointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const p = pointerRef.current;
      if (!p.down || screenModeRef.current) return;

      const dx = e.clientX - p.lastX;
      const dy = e.clientY - p.lastY;
      p.x = e.clientX;
      p.y = e.clientY;
      p.lastX = e.clientX;
      p.lastY = e.clientY;

      const f = factionRef.current;
      sceneRef.current?.setPointerState(true, e.clientX, e.clientY, f);

      if (f === "sun") {
        const dist = Math.hypot(dx, dy);
        p.rubDist += dist;
        const friction = sceneRef.current?.addSunFriction(dist * 0.0022) ?? 0;
        const now = Date.now();
        if (p.rubDist >= 40 && now - p.lastCastSent >= 170) {
          p.rubDist = 0;
          p.lastCastSent = now;
          registerLocalCast("sun", 1.25 + friction * 0.7, e.clientX, e.clientY);
        }
      }
    },
    [registerLocalCast],
  );

  const handleCanvasPointerEnd = useCallback(() => {
    pointerRef.current.down = false;
    sceneRef.current?.setPointerState(false, 0, 0, factionRef.current);
  }, []);

  const handleFrameTick = useCallback(() => {
    audioRef.current?.updateWeatherFx();
  }, []);

  const handleAutoLightning = useCallback(() => {
    audioRef.current?.triggerDistantThunder();
  }, []);

  const handleAutoFoghorn = useCallback(() => {
    audioRef.current?.triggerFoghorn();
  }, []);

  // Keyboard shortcuts: 1/2/3 · Q · B · T · M
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      const k = e.key.toLowerCase();
      if (k === "1") setFactionState("rain");
      else if (k === "2") setFactionState("fog");
      else if (k === "3") setFactionState("sun");
      else if (k === "q") setScreenMode((prev) => !prev);
      else if (k === "t") setTuneOpen((prev) => !prev);
      else if (k === "m") toggleSound();
      else if (k === "b") toggleBattle();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleSound, toggleBattle]);

  const handleSelectPreset = useCallback(
    (preset: TunePresetKey) => {
      unlockAudioOnGesture();
      hideBattleVerdict();
      setActivePreset(preset);
      const m = preset.match(/^(rain|fog|sun)-/);
      if (m) {
        setFactionState(m[1] as Faction);
      }
    },
    [unlockAudioOnGesture, hideBattleVerdict],
  );

  const handleToggleStageSilent = useCallback(() => {
    setStageSilentMelody((prev) => {
      const next = !prev;
      if (audioRef.current) {
        audioRef.current.stagePhoneSilentMelody = next;
      }
      return next;
    });
  }, []);

  const rPct = Math.round(effectiveShares.rain * 100);
  const fPct = Math.round(effectiveShares.fog * 100);
  const sPct = Math.max(0, 100 - rPct - fPct);

  const soundLabel = soundEnabled
    ? stageSilentMelody
      ? "SFX"
      : "Sound"
    : "Muted";

  const presencePart = `${room.onlineCount} online`;
  const realtimeText =
    activePreset !== "live"
      ? `Preview · ${activePreset}`
      : usingActualFallback
        ? `Supabase Realtime · ${presencePart} · Mirroring London`
        : `Supabase Realtime · ${presencePart} · ${room.totalCasts} ${room.totalCasts === 1 ? "cast" : "casts"}/min`;

  const battleRunning = battleEndsAt !== null && battleRemaining > 0;

  return (
    <>
      <LondonCanvas
        ref={sceneRef}
        targetShares={effectiveShares}
        tuningRef={tuningRef}
        onAutoLightning={handleAutoLightning}
        onAutoFoghorn={handleAutoFoghorn}
        onFrameTick={handleFrameTick}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={handleCanvasPointerEnd}
        onPointerCancel={handleCanvasPointerEnd}
      />

      {/* Minimalist Full-Screen Editorial Overlay (Zero Cards, Zero Panels) */}
      <div className="fixed inset-0 pointer-events-none flex flex-col justify-between p-5 sm:p-8 z-10">
        {/* Top Row */}
        <div className="flex items-start justify-between gap-4">
          <div className="max-w-xl">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10px] sm:text-[11px] uppercase tracking-[0.24em] text-[#ffb949]/80 amber-subtle">
              <span>Lovely Weather We&apos;re Having</span>
              <span className="text-[#ffaa2b]/35">·</span>
              <span className="mono-bulletin text-[10px] tracking-[0.16em] text-[#ffd480]/70">
                {copy.advisory}
              </span>
            </div>

            <h1
              className={`serif-narration copy-transition mt-1.5 text-3xl sm:text-5xl md:text-[56px] leading-[1.04] text-[#ffedc2] amber-glow ${
                screenMode ? "screen-narration" : ""
              } ${copyFading ? "opacity-0" : "opacity-100"}`}
            >
              {copy.narration}
            </h1>

            <div
              className={`copy-transition mt-3 pl-3 border-l border-[#ffb840]/35 max-w-md amber-subtle ${
                copyFading ? "opacity-0" : "opacity-100"
              }`}
            >
              <div className="mono-bulletin text-[9px] sm:text-[10px] uppercase tracking-[0.22em] text-[#ffb438]/65">
                Shipping Forecast · <span>{gmtClock}</span>
              </div>
              <p className="mt-0.5 text-xs sm:text-[13px] tracking-[0.015em] text-[#ffd790]/72 leading-relaxed">
                {copy.forecast}
              </p>
            </div>
          </div>

          {/* Minimal Utility Bar */}
          <div className="pointer-events-auto flex flex-col items-end gap-2 shrink-0">
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={toggleSound}
                className={`ghost-btn ${soundEnabled ? "active" : ""}`}
                title="Toggle sound (M)"
              >
                {soundLabel}
              </button>

              {!isStageParam && (
                <>
                  {/* Editable battle seconds pill + Start/Stop Battle trigger */}
                  <div className="flex items-center rounded-full border border-[#ffb848]/20 backdrop-blur-sm overflow-hidden">
                    {!battleRunning && (
                      <label className="flex items-center pl-2.5 pr-1 text-[10px] mono-bulletin text-[#ffd68c]/75">
                        <input
                          type="number"
                          min={5}
                          max={600}
                          value={battleDurationInput}
                          onChange={(e) =>
                            setBattleDurationInput(e.target.value)
                          }
                          onBlur={() =>
                            setBattleDurationInput(
                              String(parseCustomDuration()),
                            )
                          }
                          onPointerDown={(e) => e.stopPropagation()}
                          aria-label="Battle duration in seconds"
                          className="w-8 bg-transparent text-right text-[10px] text-[#ffebc0] outline-none tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                        />
                        <span className="ml-0.5 opacity-70">s</span>
                      </label>
                    )}
                    <button
                      type="button"
                      onClick={toggleBattle}
                      className={`border-0 rounded-none px-2.5 py-1 text-[10px] uppercase tracking-[0.12em] cursor-pointer transition-colors ${
                        battleRunning
                          ? "bg-[#ff9818]/25 text-[#fff4d4]"
                          : "text-[#ffd68c]/75 hover:text-[#fff2cc]"
                      }`}
                      title="Start or stop synced room battle (B)"
                    >
                      {battleRunning ? "Stop" : "Battle"}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setScreenMode((prev) => {
                        const next = !prev;
                        if (next) {
                          setActivePreset("live");
                          setQrEnabled(true);
                        }
                        return next;
                      });
                    }}
                    className={`ghost-btn ${screenMode ? "active" : ""}`}
                    title="Toggle clean Big Screen mode (Q)"
                  >
                    {screenMode ? "Exit Stage" : "Stage"}
                  </button>

                  {!screenMode && (
                    <button
                      type="button"
                      onClick={() => setQrEnabled((prev) => !prev)}
                      className={`ghost-btn hidden md:inline-block ${qrEnabled ? "active" : ""}`}
                      title="Show or hide QR code"
                    >
                      QR
                    </button>
                  )}

                  {hasTuneParam && (
                    <button
                      type="button"
                      onClick={() => setTuneOpen((prev) => !prev)}
                      className={`ghost-btn ${tuneOpen ? "active" : ""}`}
                      title="Tuning drawer (T)"
                    >
                      Tune
                    </button>
                  )}
                </>
              )}
            </div>

            {/* Synchronized Battle Countdown (appears on Master AND every Phone!) */}
            {battleRunning && (
              <div className="pointer-events-none text-right amber-subtle">
                <div
                  className={`mono-bulletin tabular-nums leading-none tracking-[-0.02em] ${
                    screenMode ? "text-5xl sm:text-6xl" : "text-3xl sm:text-5xl"
                  } ${
                    battleRemaining <= 5
                      ? "text-[#fff4cc] animate-pulse"
                      : "text-[#ffebc0]"
                  }`}
                >
                  {formatCountdown(battleRemaining)}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Center Stage: Self-Explanatory Tap Cue OR Synchronized Battle Verdict */}
        <div className="self-center text-center pointer-events-none my-auto px-4">
          {!screenMode && !verdict && (
            <div
              className={`transition-opacity duration-700 flex flex-col items-center gap-1.5 ${
                firstCastDone ? "opacity-0" : "opacity-100"
              }`}
            >
              <div className="serif-narration text-xl sm:text-2xl text-[#ffedc2]/90 amber-glow">
                {isStageParam
                  ? "Tap the sky to control the big screen"
                  : "Tap the sky to change London's weather"}
              </div>
              <div className="mono-bulletin text-[10px] uppercase tracking-[0.22em] text-[#ffd484]/75 amber-subtle">
                Pick Rain, Fog, or Sun below · Tap repeatedly
              </div>
            </div>
          )}

          {verdict && (
            <div
              className={`transition-all duration-500 ${
                verdictVisible
                  ? "opacity-100 scale-100"
                  : "opacity-0 scale-95"
              }`}
            >
              <div className="mono-bulletin text-[10px] uppercase tracking-[0.32em] text-[#ffb638]/85 amber-subtle">
                The Room Has Spoken · {battleActiveDuration}s Weather Verdict
              </div>
              <div className="serif-narration mt-1.5 text-4xl sm:text-6xl text-[#fff0c9] amber-glow">
                {verdict.headline}
              </div>
              <div className="mt-2 text-xs sm:text-sm tracking-[0.04em] text-[#ffd58a]/85 amber-subtle">
                {verdict.sub}
              </div>
              <div className="mt-4 pointer-events-auto">
                <button
                  type="button"
                  onClick={hideBattleVerdict}
                  className="ghost-btn"
                >
                  Back to Live Sky
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Row: Mobile Faction Controls + Default Desktop QR Anchor + Meta Footer */}
        <div className="flex flex-col items-center gap-2.5 w-full relative">
          <StageQrCode
            url={stageJoinUrl}
            visible={screenMode}
            desktopDefault={!isStageParam && qrEnabled}
          />

          {/* Audience Mobile Faction Selector + Minimal Sensor Pill */}
          {!screenMode && (
            <div className="pointer-events-auto flex flex-col items-center gap-2">
              <div className="flex items-center justify-center gap-3 sm:gap-8">
                <button
                  type="button"
                  onClick={() => {
                    unlockAudioOnGesture();
                    setFactionState("rain");
                  }}
                  className={`faction-btn ${faction === "rain" ? "active" : ""}`}
                >
                  <div className="text-xs sm:text-sm uppercase tracking-[0.22em] font-medium">
                    Rain{" "}
                    <span className="tabular-nums opacity-75 ml-1">
                      {rPct}%
                    </span>
                  </div>
                  <div className="text-[9px] tracking-[0.16em] uppercase opacity-60 mt-0.5">
                    Tap · Shake
                  </div>
                </button>
                <span className="text-[#ffaa2b]/25 text-xs">·</span>
                <button
                  type="button"
                  onClick={() => {
                    unlockAudioOnGesture();
                    setFactionState("fog");
                  }}
                  className={`faction-btn ${faction === "fog" ? "active" : ""}`}
                >
                  <div className="text-xs sm:text-sm uppercase tracking-[0.22em] font-medium">
                    Fog{" "}
                    <span className="tabular-nums opacity-75 ml-1">
                      {fPct}%
                    </span>
                  </div>
                  <div className="text-[9px] tracking-[0.16em] uppercase opacity-60 mt-0.5">
                    Tap / Hold · Blow
                  </div>
                </button>
                <span className="text-[#ffaa2b]/25 text-xs">·</span>
                <button
                  type="button"
                  onClick={() => {
                    unlockAudioOnGesture();
                    setFactionState("sun");
                  }}
                  className={`faction-btn ${faction === "sun" ? "active" : ""}`}
                >
                  <div className="text-xs sm:text-sm uppercase tracking-[0.22em] font-medium">
                    Sun{" "}
                    <span className="tabular-nums opacity-75 ml-1">
                      {sPct}%
                    </span>
                  </div>
                  <div className="text-[9px] tracking-[0.16em] uppercase opacity-60 mt-0.5">
                    Tap / Rub
                  </div>
                </button>
              </div>

              {/* Dynamic one-line action cue + optional sensor toggle */}
              <div className="flex flex-wrap items-center justify-center gap-2">
                <span className="mono-bulletin text-[10px] uppercase tracking-[0.16em] text-[#ffd484]/68 amber-subtle">
                  {faction === "rain"
                    ? "Tap sky for Rain"
                    : faction === "fog"
                      ? "Tap or hold sky for Fog"
                      : "Tap or rub sky for Sun"}
                </span>
                {(faction === "rain" || faction === "fog") && (
                  <button
                    type="button"
                    onClick={() => void handleSensorButtonClick()}
                    className={`ghost-btn text-[9px] py-0.5 px-3 ${
                      (faction === "rain" &&
                        sensors.motionStatus === "active") ||
                      (faction === "fog" && sensors.micStatus === "active")
                        ? "active"
                        : ""
                    }`}
                  >
                    {faction === "rain"
                      ? sensors.motionStatus === "active"
                        ? "Shake · Live"
                        : sensors.motionStatus === "denied"
                          ? "Shake Off"
                          : "Or Shake"
                      : sensors.micStatus === "calibrating"
                        ? "Calibrating…"
                        : sensors.micStatus === "active"
                          ? "Blow · Live"
                          : sensors.micStatus === "denied"
                            ? "Mic Off"
                            : "Or Blow"}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Big Screen Live Share Readout */}
          {screenMode && (
            <div className="pointer-events-none flex items-center justify-center gap-6 mono-bulletin text-xs uppercase tracking-[0.22em] text-[#ffebc0]/88 amber-subtle">
              <span>
                Rain{" "}
                <span className="tabular-nums text-[#ffd275]">{rPct}%</span>
              </span>
              <span className="text-[#ffaa2b]/35">·</span>
              <span>
                Fog <span className="tabular-nums text-[#ffd275]">{fPct}%</span>
              </span>
              <span className="text-[#ffaa2b]/35">·</span>
              <span>
                Sun <span className="tabular-nums text-[#ffd275]">{sPct}%</span>
              </span>
            </div>
          )}

          {/* Hairline 3-Segment 2px Amber Proportion Line */}
          <div className="w-full max-w-md h-[2px] flex overflow-hidden rounded-full bg-[#ffaa2b]/15">
            <div
              className="h-full transition-all duration-300"
              style={{
                width: `${rPct}%`,
                background: "rgba(255, 152, 24, 0.55)",
              }}
            />
            <div
              className="h-full transition-all duration-300"
              style={{
                width: `${fPct}%`,
                background: "rgba(255, 198, 96, 0.72)",
              }}
            />
            <div
              className="h-full transition-all duration-300"
              style={{
                width: `${sPct}%`,
                background: "rgba(255, 236, 178, 0.98)",
              }}
            />
          </div>

          {/* Bottom Meta Row */}
          <div className="w-full flex flex-col sm:flex-row items-center sm:items-end justify-between gap-1.5 pt-1 text-[11px] sm:text-xs amber-subtle">
            <div className="text-[#ffd68a]/85 tracking-[0.02em] text-center sm:text-left">
              The room says: {copy.roomSlang} · Actual London:{" "}
              {realWeather.tempC}°C, {realWeather.condition}. Typical.
            </div>
            <div className="flex items-center gap-2 text-[#ffb849]/65 tracking-[0.04em] shrink-0">
              <span className="live-dot" />
              <span>
                {realtimeText}
                {room.authStatus === "disabled" ? " (enable anon auth)" : ""}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Hidden-by-default ?tune Live Tuning Drawer */}
      <TunePanel
        open={tuneOpen}
        tuning={tuning}
        activePreset={activePreset}
        stageSilentMelody={stageSilentMelody}
        onUpdateTuning={setTuning}
        onSelectPreset={handleSelectPreset}
        onSimulateShake={simulateShake}
        onSimulateBlow={simulateBlow}
        onTestFoghorn={() => {
          unlockAudioOnGesture();
          audioRef.current?.triggerFoghorn();
        }}
        onTestLightning={() => {
          unlockAudioOnGesture();
          sceneRef.current?.triggerLightning();
          audioRef.current?.triggerDistantThunder();
        }}
        onTestBigBen={() => {
          unlockAudioOnGesture();
          audioRef.current?.triggerBigBenBell();
        }}
        onToggleStageSilent={handleToggleStageSilent}
        onClose={() => setTuneOpen(false)}
      />
    </>
  );
}
