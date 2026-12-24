"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LondonCanvas,
  type LondonSceneHandle,
  type SpawnCastOpts,
} from "@/components/weather/london-canvas";
import {
  PocketInstrument,
  type ActivePhenomenonBanner,
} from "@/components/weather/pocket-instrument";
import { StageQrCode } from "@/components/weather/stage-qr-code";
import { MuseumAudioEngine } from "@/lib/weather/audio-engine";
import { formatGmtClock } from "@/lib/weather/copy";
import {
  INPUT_COMFORT_OPTIONS,
  VOICE_INSTRUMENTS,
  getCompanionIdentity,
  getCompanionResponseFaction,
  getEnsembleCopy,
  getPlayerIdentity,
  resolvePhenomenon,
  type EnsembleCastPayload,
  type EnsemblePingPayload,
  type InputComfortMode,
  type PlayerIdentity,
  type ResonanceBroadcastPayload,
} from "@/lib/weather/ensemble";
import {
  DEFAULT_DEMO_TUNING,
  cloneTuning,
  type DemoTuning,
} from "@/lib/weather/tuning";
import { useRealLondonWeather } from "@/lib/weather/use-real-london-weather";
import { useWeatherRoom } from "@/lib/weather/use-weather-room";
import { useWeatherSensors } from "@/lib/weather/use-weather-sensors";
import type { Faction, WeatherDominant } from "@/lib/weather/types";

const FALLBACK_ORIGIN = "https://lovely-weather-london.vercel.app";
const RESONANCE_WINDOW_MS = 2600;

interface RecentPlayerCast {
  userId: string;
  anchorX: number;
  anchorY: number;
  faction: Faction;
  at: number;
}

function triggerHaptic(pattern: number | number[]) {
  if (
    typeof navigator !== "undefined" &&
    typeof navigator.vibrate === "function"
  ) {
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore unsupported browsers
    }
  }
}

export function EnsembleStage() {
  const [faction, setFactionState] = useState<Faction>("sun");
  const [inputMode, setInputMode] = useState<InputComfortMode>("auto");
  const [gmtClock, setGmtClock] = useState<string>("--:-- GMT");
  const [isPhoneStage, setIsPhoneStage] = useState(false);
  const [qrEnabled, setQrEnabled] = useState(true);
  const [joinUrl, setJoinUrl] = useState(`${FALLBACK_ORIGIN}/ensemble?stage=1`);

  const [soundEnabled, setSoundEnabled] = useState(false);
  const [companionEnabled, setCompanionEnabled] = useState(true);
  const [notesOpen, setNotesOpen] = useState(false);

  const [phenomenonCount, setPhenomenonCount] = useState(0);
  const [activePhenomenon, setActivePhenomenon] =
    useState<ActivePhenomenonBanner | null>(null);
  const [hasBornLight, setHasBornLight] = useState(false);
  const [selfPulseTick, setSelfPulseTick] = useState(0);
  const [breathLevel, setBreathLevel] = useState(0);
  const [holdActive, setHoldActive] = useState(false);
  const [displayedDominant, setDisplayedDominant] =
    useState<WeatherDominant>("idle");
  const [copyFading, setCopyFading] = useState(false);

  // Stable fallback id before anonymous auth resolves
  const [fallbackId] = useState<string>(
    () => `guest-${Math.random().toString(36).slice(2, 10)}`,
  );

  const tuningRef = useRef<DemoTuning>(cloneTuning(DEFAULT_DEMO_TUNING));
  const sceneRef = useRef<LondonSceneHandle | null>(null);
  const audioRef = useRef<MuseumAudioEngine | null>(null);

  const factionRef = useRef<Faction>(faction);
  factionRef.current = faction;
  const inputModeRef = useRef<InputComfortMode>(inputMode);
  inputModeRef.current = inputMode;
  const isPhoneStageRef = useRef(isPhoneStage);
  isPhoneStageRef.current = isPhoneStage;
  const companionEnabledRef = useRef(companionEnabled);
  companionEnabledRef.current = companionEnabled;

  const recentCastTimesRef = useRef<number[]>([]);
  const recentPlayerCastsRef = useRef<RecentPlayerCast[]>([]);
  const lastResonancePairAtRef = useRef<Map<string, number>>(new Map());
  const companionTimerRef = useRef<number | null>(null);
  const companionStepRef = useRef(0);
  const phenBannerTimerRef = useRef<number | null>(null);
  const breathDecayTimerRef = useRef<number | null>(null);
  const holdIntervalRef = useRef<number | null>(null);
  const phenomenonCounterRef = useRef(0);

  const pointerRef = useRef({
    down: false,
    x: 0,
    y: 0,
    lastX: 0,
    lastY: 0,
    rubDist: 0,
    holdNextCast: 0,
    lastCastSent: 0,
  });

  const getRecentCastDensity = useCallback(() => {
    const cutoff = Date.now() - 1200;
    const arr = recentCastTimesRef.current;
    while (arr.length && arr[0] < cutoff) arr.shift();
    return arr.length;
  }, []);

  const showPhenomenonBanner = useCallback(
    (banner: ActivePhenomenonBanner, ms = 4800) => {
      setActivePhenomenon(banner);
      if (phenBannerTimerRef.current) {
        window.clearTimeout(phenBannerTimerRef.current);
      }
      phenBannerTimerRef.current = window.setTimeout(() => {
        setActivePhenomenon(null);
      }, ms);
    },
    [],
  );

  // Init query params & Web Audio engine
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const hasStage = params.has("stage") && params.get("stage") !== "0";
    setIsPhoneStage(hasStage);
    if (hasStage) {
      setQrEnabled(false);
      setCompanionEnabled(false);
    }

    const origin = window.location.origin;
    const base =
      origin && !origin.startsWith("file") ? origin : FALLBACK_ORIGIN;
    setJoinUrl(`${base}/ensemble?stage=1`);

    const engine = new MuseumAudioEngine({
      getTuning: () => tuningRef.current,
      getPower: () =>
        sceneRef.current?.getPower() ?? { rain: 0.14, fog: 0.14, sun: 0.14 },
      stagePhoneSilentMelody: hasStage,
      onFoghorn: () => sceneRef.current?.triggerFoghornPulse(),
      onBigBen: () => sceneRef.current?.triggerBigBenPulse(),
    });
    audioRef.current = engine;

    const tickClock = () => setGmtClock(formatGmtClock(new Date()));
    tickClock();
    const clockIv = window.setInterval(tickClock, 15_000);

    return () => {
      window.clearInterval(clockIv);
      if (companionTimerRef.current) window.clearTimeout(companionTimerRef.current);
      if (phenBannerTimerRef.current) {
        window.clearTimeout(phenBannerTimerRef.current);
      }
      if (breathDecayTimerRef.current) {
        window.clearTimeout(breathDecayTimerRef.current);
      }
      if (holdIntervalRef.current) window.clearInterval(holdIntervalRef.current);
      engine.dispose();
      audioRef.current = null;
    };
  }, []);

  const { realWeather } = useRealLondonWeather();

  // Compute deterministic organic sky coordinates (updates cleanly once anonymous auth resolves)
  const effectiveUserIdRef = useRef<string>(fallbackId);
  const [resolvedUserId, setResolvedUserId] = useState<string>(fallbackId);

  const selfIdentity: PlayerIdentity = useMemo(
    () => getPlayerIdentity(resolvedUserId),
    [resolvedUserId],
  );
  const selfIdentityRef = useRef(selfIdentity);
  selfIdentityRef.current = selfIdentity;

  const companionIdentity: PlayerIdentity = useMemo(
    () => getCompanionIdentity(selfIdentity),
    [selfIdentity],
  );
  const companionIdentityRef = useRef(companionIdentity);
  companionIdentityRef.current = companionIdentity;

  const playerMeta = useMemo(
    () => ({
      anchorX: selfIdentity.anchorX,
      anchorY: selfIdentity.anchorY,
      hueShift: selfIdentity.hueShift,
    }),
    [selfIdentity],
  );

  // Forward ref to room broadcast so checkAndTriggerResonance can notify phones
  const broadcastResonanceRef = useRef<
    ((payload: ResonanceBroadcastPayload) => void) | null
  >(null);

  // Detect Emergent Co-Created London Weather Phenomena between any two players within 2.6s
  const checkAndTriggerPhenomenon = useCallback(
    (incoming: RecentPlayerCast) => {
      const now = incoming.at;
      const list = recentPlayerCastsRef.current;
      const active = list.filter((item) => now - item.at <= RESONANCE_WINDOW_MS);

      // Find the most recent cast from a DIFFERENT player
      const partner = [...active]
        .reverse()
        .find((item) => item.userId !== incoming.userId);

      active.push(incoming);
      recentPlayerCastsRef.current = active.slice(-24);

      if (!partner) return;

      const pairKey = [incoming.userId, partner.userId].sort().join("::");
      const lastPairAt = lastResonancePairAtRef.current.get(pairKey) ?? 0;
      if (now - lastPairAt < 1600) return;
      lastResonancePairAtRef.current.set(pairKey, now);

      phenomenonCounterRef.current += 1;
      const idx = phenomenonCounterRef.current;
      setPhenomenonCount(idx);

      const meta = resolvePhenomenon(partner.faction, incoming.faction, idx);

      // 1. Visual Emergent Phenomenon (Sunshower Prism / Tyndall God Rays / Silver Mist Duet / Unison Tide)
      sceneRef.current?.spawnPhenomenon(
        {
          xNorm: partner.anchorX,
          yNorm: partner.anchorY,
          faction: partner.faction,
        },
        {
          xNorm: incoming.anchorX,
          yNorm: incoming.anchorY,
          faction: incoming.faction,
        },
        meta.kind,
      );

      // 2. Phenomenon-specific harmonic lock on Master screen
      const midPan = (partner.anchorX + incoming.anchorX) * 0.5;
      audioRef.current?.triggerResonanceChime(midPan, meta.kind);

      // 3. Tactile + poetic co-creation banner
      const myId = effectiveUserIdRef.current;
      if (incoming.userId === myId || partner.userId === myId) {
        triggerHaptic([24, 65, 30]);
      }
      showPhenomenonBanner({
        kind: meta.kind,
        title: meta.title,
        recipe: meta.recipe,
        whisper: meta.whisper,
        at: now,
      });

      // 4. Broadcast co-created phenomenon to all Slave phones so participating instruments glow & vibrate
      if (!isPhoneStageRef.current) {
        broadcastResonanceRef.current?.({
          fromUserId: partner.userId,
          toUserId: incoming.userId,
          fromFaction: partner.faction,
          toFaction: incoming.faction,
          phenomenon: meta.kind,
          timestamp: now,
        });
      }
    },
    [showPhenomenonBanner],
  );

  // Incoming realtime Ensemble broadcast cast (sub-100ms, anchored to that player's organic light!)
  const handleEnsembleCast = useCallback(
    (payload: EnsembleCastPayload) => {
      recentCastTimesRef.current.push(Date.now());
      const dims = sceneRef.current?.getDimensions() ?? {
        width: 1200,
        height: 800,
      };

      // Light up (or birth!) that remote player's organic Luminous Node on Master
      sceneRef.current?.upsertSkyAnchor({
        id: payload.userId,
        xNorm: payload.anchorX,
        yNorm: payload.anchorY,
        hueShift: payload.hueShift,
        faction: payload.faction,
        pulse: 1.0,
        isSelf: false,
      });

      const ax = payload.anchorX * dims.width;
      const ay = payload.anchorY * dims.height;
      const vividMaster = !isPhoneStageRef.current;

      sceneRef.current?.spawnCastVisual(
        payload.faction,
        ax,
        ay,
        payload.intensity,
        vividMaster,
        {
          intensity: vividMaster
            ? Math.max(1.25, payload.intensity)
            : payload.intensity,
          fromBottomBreath: payload.fromBottomBreath,
          shakeDir: payload.shakeDir,
        },
      );

      const engine = audioRef.current;
      if (engine?.ready && engine.soundEnabled && vividMaster) {
        engine.playCastSfx(
          payload.faction,
          payload.anchorX,
          getRecentCastDensity(),
          true,
          {
            fromBottomBreath: payload.fromBottomBreath,
            shakeDir: payload.shakeDir,
          },
        );
      }

      if (vividMaster) {
        checkAndTriggerPhenomenon({
          userId: payload.userId,
          anchorX: payload.anchorX,
          anchorY: payload.anchorY,
          faction: payload.faction,
          at: Date.now(),
        });
      }
    },
    [checkAndTriggerPhenomenon, getRecentCastDensity],
  );

  // Incoming 1:1 Call / Ping beacon from a Slave phone ("flash my light in the big sky!")
  const handleEnsemblePing = useCallback((payload: EnsemblePingPayload) => {
    if (isPhoneStageRef.current) return;
    sceneRef.current?.upsertSkyAnchor({
      id: payload.userId,
      xNorm: payload.anchorX,
      yNorm: payload.anchorY,
      hueShift: payload.hueShift,
      faction: payload.faction,
      pulse: 1.0,
      ping: true,
      isSelf: false,
    });
    const engine = audioRef.current;
    if (engine?.ready && engine.soundEnabled) {
      engine.triggerCallPing(payload.anchorX);
    }
  }, []);

  // Slave phone receives co-created phenomenon confirmation from Master screen
  const handleResonanceBroadcast = useCallback(
    (payload: ResonanceBroadcastPayload) => {
      const myId = effectiveUserIdRef.current;
      if (payload.fromUserId === myId || payload.toUserId === myId) {
        phenomenonCounterRef.current += 1;
        const idx = phenomenonCounterRef.current;
        setPhenomenonCount(idx);
        const meta = resolvePhenomenon(
          payload.fromFaction,
          payload.toFaction,
          idx,
        );
        triggerHaptic([24, 65, 30]);
        if (audioRef.current?.ready && audioRef.current.soundEnabled) {
          audioRef.current.triggerResonanceChime(0.5, meta.kind);
        }
        showPhenomenonBanner({
          kind: meta.kind,
          title: meta.title,
          recipe: meta.recipe,
          whisper: meta.whisper,
          at: Date.now(),
        });
      }
    },
    [showPhenomenonBanner],
  );

  const room = useWeatherRoom({
    realWeather,
    role: isPhoneStage ? "phone" : "stage",
    channelName: "london-weather-ensemble",
    playerMeta,
    onEnsembleCast: handleEnsembleCast,
    onEnsemblePing: handleEnsemblePing,
    onResonance: handleResonanceBroadcast,
  });

  broadcastResonanceRef.current = room.broadcastResonance;

  // Keep resolvedUserId synced with Anonymous Auth userId
  useEffect(() => {
    if (room.userId && room.userId !== resolvedUserId) {
      effectiveUserIdRef.current = room.userId;
      setResolvedUserId(room.userId);
    }
  }, [room.userId, resolvedUserId]);

  // Note: Self light only rises into the sky via Birth Ritual on first play/ping!
  // Only Companion gently waits across the Thames when solo Companion mode is enabled on Master.
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (companionEnabled && !isPhoneStage) {
      scene.upsertSkyAnchor({
        id: companionIdentity.id,
        xNorm: companionIdentity.anchorX,
        yNorm: companionIdentity.anchorY,
        hueShift: companionIdentity.hueShift,
        faction: "sun",
        pulse: 0.2,
        isCompanion: true,
      });
    } else {
      scene.removeSkyAnchor(companionIdentity.id);
    }
  }, [companionEnabled, isPhoneStage, companionIdentity]);

  // Smooth copy crossfade on Master
  useEffect(() => {
    if (room.dominant === displayedDominant) return;
    setCopyFading(true);
    const tm = window.setTimeout(() => {
      setDisplayedDominant(room.dominant);
      setCopyFading(false);
    }, 180);
    return () => window.clearTimeout(tm);
  }, [room.dominant, displayedDominant]);

  const copy = useMemo(
    () =>
      getEnsembleCopy(
        displayedDominant,
        realWeather.tempC,
        realWeather.condition,
        phenomenonCount,
      ),
    [displayedDominant, realWeather.tempC, realWeather.condition, phenomenonCount],
  );

  // Schedule smart complementary virtual Companion answer (~0.75s later) when testing solo
  const scheduleCompanionEcho = useCallback(
    (playerFaction: Faction) => {
      if (!companionEnabledRef.current || isPhoneStageRef.current) return;
      if (companionTimerRef.current) {
        window.clearTimeout(companionTimerRef.current);
      }

      const comp = companionIdentityRef.current;
      const replyFaction = getCompanionResponseFaction(
        playerFaction,
        companionStepRef.current,
      );
      companionStepRef.current += 1;

      const delay = 660 + Math.random() * 320;
      companionTimerRef.current = window.setTimeout(() => {
        const dims = sceneRef.current?.getDimensions() ?? {
          width: 1200,
          height: 800,
        };
        sceneRef.current?.upsertSkyAnchor({
          id: comp.id,
          xNorm: comp.anchorX,
          yNorm: comp.anchorY,
          hueShift: comp.hueShift,
          faction: replyFaction,
          pulse: 1.0,
          isCompanion: true,
        });
        sceneRef.current?.spawnCastVisual(
          replyFaction,
          comp.anchorX * dims.width,
          comp.anchorY * dims.height,
          1.15,
          true,
          { intensity: 1.15 },
        );
        const engine = audioRef.current;
        if (engine?.ready && engine.soundEnabled) {
          engine.playCastSfx(
            replyFaction,
            comp.anchorX,
            getRecentCastDensity(),
            true,
          );
        }
        checkAndTriggerPhenomenon({
          userId: comp.id,
          anchorX: comp.anchorX,
          anchorY: comp.anchorY,
          faction: replyFaction,
          at: Date.now(),
        });
      }, delay);
    },
    [checkAndTriggerPhenomenon, getRecentCastDensity],
  );

  // 1:1 Self-Locator Call / Ping ("flash my light in the big sky!")
  const handleCallPing = useCallback(() => {
    const me = selfIdentityRef.current;
    setHasBornLight(true);
    setSelfPulseTick((n) => n + 1);
    triggerHaptic([14, 45, 14]);

    if (!isPhoneStageRef.current) {
      sceneRef.current?.upsertSkyAnchor({
        id: me.id,
        xNorm: me.anchorX,
        yNorm: me.anchorY,
        hueShift: me.hueShift,
        faction: factionRef.current,
        pulse: 1.0,
        ping: true,
        isSelf: true,
      });
    }

    const engine = audioRef.current;
    if (engine && engine.soundEnabled) {
      if (!engine.ready) engine.setEnabled(true);
      engine.triggerCallPing(me.anchorX);
    }

    room.broadcastEnsemblePing({
      userId: me.id,
      anchorX: me.anchorX,
      anchorY: me.anchorY,
      faction: factionRef.current,
      hueShift: me.hueShift,
    });
  }, [room]);

  // Local Ensemble play gesture (radiates cleanly from YOUR organic light!)
  const registerEnsembleCast = useCallback(
    (f: Faction, weight = 1.15, opts: SpawnCastOpts = {}) => {
      // Effort-fairness floor: gentle touch, wrist tilt, or soft breath carry equal expressive weight
      const fairWeight = Math.max(1.05, Math.min(2.2, weight));
      recentCastTimesRef.current.push(Date.now());
      setHasBornLight(true);
      setSelfPulseTick((n) => n + 1);

      const me = selfIdentityRef.current;

      if (!isPhoneStageRef.current) {
        const dims = sceneRef.current?.getDimensions() ?? {
          width: window.innerWidth,
          height: window.innerHeight,
        };
        const ax = me.anchorX * dims.width;
        const ay = me.anchorY * dims.height;

        sceneRef.current?.upsertSkyAnchor({
          id: me.id,
          xNorm: me.anchorX,
          yNorm: me.anchorY,
          hueShift: me.hueShift,
          faction: f,
          pulse: 1.0,
          isSelf: true,
        });

        sceneRef.current?.spawnCastVisual(f, ax, ay, fairWeight, true, {
          ...opts,
          intensity: fairWeight,
        });
      }

      triggerHaptic(16);

      const engine = audioRef.current;
      if (engine?.ready && engine.soundEnabled) {
        engine.playCastSfx(f, me.anchorX, getRecentCastDensity(), true, {
          fromBottomBreath: opts.fromBottomBreath,
          shakeDir: opts.shakeDir,
          sunFriction: sceneRef.current?.getSunFriction() ?? 0,
        });
      }

      room.enqueueCast(f, Math.max(1, Math.round(fairWeight)));
      room.broadcastEnsembleCast({
        userId: me.id,
        faction: f,
        intensity: fairWeight,
        anchorX: me.anchorX,
        anchorY: me.anchorY,
        hueShift: me.hueShift,
        inputMode: inputModeRef.current,
        fromBottomBreath: opts.fromBottomBreath,
        shakeDir: opts.shakeDir,
      });

      if (!isPhoneStageRef.current) {
        checkAndTriggerPhenomenon({
          userId: me.id,
          anchorX: me.anchorX,
          anchorY: me.anchorY,
          faction: f,
          at: Date.now(),
        });
        scheduleCompanionEcho(f);
      }
    },
    [
      checkAndTriggerPhenomenon,
      getRecentCastDensity,
      room,
      scheduleCompanionEcho,
    ],
  );

  // Inclusive Decoupled Sensors (Shake / Gentle Tilt / Soft Breath)
  const sensors = useWeatherSensors({
    enabled: true,
    softBreathMode: inputMode === "breath",
    onShakeRain: useCallback(
      (tilt: number, intensity: number) => {
        const mode = inputModeRef.current;
        if (mode === "touch" || mode === "breath") return;
        const targetFaction = mode === "tilt" ? factionRef.current : "rain";
        sceneRef.current?.setShakeTilt(tilt * 0.65);
        registerEnsembleCast(targetFaction, 1.2 + intensity * 0.25, {
          shakeDir: tilt * 0.65,
        });
      },
      [registerEnsembleCast],
    ),
    onGentleTilt: useCallback(
      (tiltNorm: number, strength: number) => {
        const mode = inputModeRef.current;
        if (mode !== "tilt" && mode !== "auto") return;
        const targetFaction = factionRef.current;
        if (targetFaction === "rain") {
          sceneRef.current?.setShakeTilt(tiltNorm * 0.45);
        }
        registerEnsembleCast(targetFaction, 1.1 + strength * 0.2, {
          shakeDir: targetFaction === "rain" ? tiltNorm * 0.45 : undefined,
        });
      },
      [registerEnsembleCast],
    ),
    onBlowFog: useCallback(
      (strength: number) => {
        const mode = inputModeRef.current;
        if (mode === "touch" || mode === "tilt") return;
        const clampedBreath = Math.min(1, Math.max(0.28, strength * 0.65));
        setBreathLevel(clampedBreath);
        if (breathDecayTimerRef.current) {
          window.clearTimeout(breathDecayTimerRef.current);
        }
        breathDecayTimerRef.current = window.setTimeout(() => {
          setBreathLevel(0);
        }, 420);
        const targetFaction = mode === "breath" ? factionRef.current : "fog";
        registerEnsembleCast(targetFaction, 1.15 + strength * 0.25, {
          fromBottomBreath: targetFaction === "fog",
        });
      },
      [registerEnsembleCast],
    ),
  });

  const handleToggleSound = useCallback(() => {
    const engine = audioRef.current;
    if (!engine) return;
    const next = !soundEnabled;
    engine.setEnabled(next);
    setSoundEnabled(next);
  }, [soundEnabled]);

  const handleSelectInputMode = useCallback(
    (mode: InputComfortMode) => {
      setInputMode(mode);
      if (mode === "tilt" && sensors.motionStatus === "idle") {
        void sensors.toggleMotionSensor();
      } else if (mode === "breath" && sensors.micStatus === "idle") {
        void sensors.toggleMicSensor();
      }
    },
    [sensors],
  );

  // Canvas pointer interaction on Master screen (desktop / solo showcase)
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = pointerRef.current;
    p.down = true;
    p.x = e.clientX;
    p.y = e.clientY;
    p.lastX = e.clientX;
    p.lastY = e.clientY;
    p.rubDist = 0;
    p.lastCastSent = performance.now();
    p.holdNextCast = performance.now() + 480;
    sceneRef.current?.setPointerState(true, e.clientX, e.clientY, faction);
    registerEnsembleCast(faction, 1.15);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = pointerRef.current;
    if (!p.down) return;
    const dx = e.clientX - p.lastX;
    const dy = e.clientY - p.lastY;
    p.lastX = e.clientX;
    p.lastY = e.clientY;
    p.x = e.clientX;
    p.y = e.clientY;
    p.rubDist += Math.hypot(dx, dy);
    sceneRef.current?.setPointerState(true, e.clientX, e.clientY, faction);

    const now = performance.now();
    if (p.rubDist > 68 && now - p.lastCastSent > 240) {
      p.rubDist = 0;
      p.lastCastSent = now;
      if (faction === "sun") sceneRef.current?.addSunFriction(0.18);
      registerEnsembleCast(faction, 1.15);
    }
  };

  const handleCanvasPointerUp = () => {
    pointerRef.current.down = false;
    sceneRef.current?.setPointerState(false, 0, 0, faction);
  };

  // Dedicated Hold-to-Play button on Master bottom bar
  const startHoldCast = () => {
    setHoldActive(true);
    registerEnsembleCast(factionRef.current, 1.2);
    if (holdIntervalRef.current) window.clearInterval(holdIntervalRef.current);
    holdIntervalRef.current = window.setInterval(() => {
      registerEnsembleCast(factionRef.current, 1.1);
    }, 520);
  };

  const stopHoldCast = () => {
    setHoldActive(false);
    if (holdIntervalRef.current) {
      window.clearInterval(holdIntervalRef.current);
      holdIntervalRef.current = null;
    }
  };

  // SLAVE PHONE VIEW (?stage=1): Dedicated Pocket Weather Instrument (NO mirrored London skyline!)
  if (isPhoneStage) {
    return (
      <PocketInstrument
        faction={faction}
        inputMode={inputMode}
        onlineCount={room.onlineCount}
        realtimeConnected={room.realtimeConnected}
        soundEnabled={soundEnabled}
        hasBornLight={hasBornLight}
        selfPulseTick={selfPulseTick}
        breathLevel={breathLevel}
        micStatus={sensors.micStatus}
        motionStatus={sensors.motionStatus}
        activePhenomenon={activePhenomenon}
        onSelectFaction={(f) => {
          setFactionState(f);
          triggerHaptic(10);
        }}
        onSelectInputMode={handleSelectInputMode}
        onToggleSound={handleToggleSound}
        onPlayGesture={(intensity = 1.1, opts = {}) => {
          registerEnsembleCast(factionRef.current, intensity, {
            fromBottomBreath: opts.fromBreath,
          });
        }}
        onCallPing={handleCallPing}
        onToggleMotion={() => {
          void sensors.toggleMotionSensor();
        }}
        onToggleMic={() => {
          void sensors.toggleMicSensor();
        }}
      />
    );
  }

  // MASTER STAGE VIEW (/ensemble): Shared London Sky + Emergent Co-Created Phenomena
  return (
    <main className="relative h-[100dvh] w-screen overflow-hidden bg-[#0a0805] text-[#f4ead5] select-none">
      <LondonCanvas
        ref={sceneRef}
        targetShares={room.shares}
        tuningRef={tuningRef}
        onAutoLightning={() => {
          sceneRef.current?.triggerLightning();
          audioRef.current?.triggerDistantThunder();
        }}
        onAutoFoghorn={() => {
          audioRef.current?.triggerFoghorn();
        }}
        onFrameTick={() => {
          audioRef.current?.updateWeatherFx();
          const p = pointerRef.current;
          if (p.down && performance.now() >= p.holdNextCast) {
            p.holdNextCast = performance.now() + 520;
            registerEnsembleCast(factionRef.current, 1.05);
          }
        }}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={handleCanvasPointerUp}
        onPointerCancel={handleCanvasPointerUp}
      />

      {/* TOP BAR */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-20 flex flex-wrap items-start justify-between gap-3 px-4 pt-4 sm:px-6 sm:pt-5">
        {/* Left: Live Exhibition Identity & 1:1 Personal Light Ping */}
        <div className="pointer-events-auto flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#ffcf70]/30 bg-black/55 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.16em] text-[#ffe2a6] backdrop-blur-md">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  room.realtimeConnected ? "bg-[#ffd27a]" : "bg-[#f4ead5]/35"
                }`}
              />
              London Ensemble · {gmtClock}
            </span>

            <button
              type="button"
              onClick={handleCallPing}
              className="inline-flex items-center gap-2 rounded-full border border-[#ffcf70]/30 bg-black/55 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-[#ffe8b8] backdrop-blur-md transition hover:border-[#ffcf70]/60 active:scale-95"
              title="Flash your personal light in the sky"
            >
              <span
                className={`h-2 w-2 rounded-full transition-all duration-300 ${
                  hasBornLight
                    ? "bg-[#fff2ce] shadow-[0_0_10px_#ffd478]"
                    : "bg-[#ffd27a]/45"
                }`}
              />
              {hasBornLight ? "Ping My Light" : "Touch Sky to Rise"}
            </button>

            <span className="rounded-full border border-[#f4ead5]/12 bg-black/45 px-2.5 py-1 font-mono text-[10px] tracking-[0.12em] text-[#f4ead5]/65 backdrop-blur-md">
              {room.onlineCount + (companionEnabled ? 1 : 0)} IN SKY ·{" "}
              {phenomenonCount} WONDERS
            </span>
          </div>
        </div>

        {/* Right: Sound, Solo Companion, QR, METUX Notes, Phone Preview, Battle Link */}
        <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={handleToggleSound}
            className={`rounded-full border px-3 py-1 font-mono text-[10px] uppercase tracking-[0.14em] backdrop-blur-md transition ${
              soundEnabled
                ? "border-[#ffd27a]/65 bg-[#ffcf70]/18 text-[#fff0ca]"
                : "border-[#f4ead5]/20 bg-black/50 text-[#f4ead5]/75 hover:border-[#f4ead5]/40"
            }`}
          >
            {soundEnabled ? "Sound On" : "Sound Off"}
          </button>

          <button
            type="button"
            onClick={() => setCompanionEnabled((v) => !v)}
            className={`rounded-full border px-3 py-1 font-mono text-[10px] uppercase tracking-[0.14em] backdrop-blur-md transition ${
              companionEnabled
                ? "border-[#ffd27a]/60 bg-[#ffcf70]/15 text-[#ffe6b0]"
                : "border-[#f4ead5]/18 bg-black/50 text-[#f4ead5]/65 hover:border-[#f4ead5]/35"
            }`}
            title="Toggle solo virtual partner across the Thames"
          >
            Companion {companionEnabled ? "On" : "Off"}
          </button>

          <button
            type="button"
            onClick={() => setQrEnabled((v) => !v)}
            className={`rounded-full border px-3 py-1 font-mono text-[10px] uppercase tracking-[0.14em] backdrop-blur-md transition ${
              qrEnabled
                ? "border-[#ffd27a]/45 bg-black/60 text-[#ffe2a6]"
                : "border-[#f4ead5]/18 bg-black/50 text-[#f4ead5]/65"
            }`}
          >
            QR
          </button>

          <button
            type="button"
            onClick={() => setNotesOpen((v) => !v)}
            className="rounded-full border border-[#f4ead5]/18 bg-black/50 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-[#f4ead5]/75 backdrop-blur-md transition hover:border-[#ffd27a]/50"
          >
            METUX
          </button>

          <Link
            href="/ensemble?stage=1"
            className="rounded-full border border-[#f4ead5]/18 bg-black/50 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-[#f4ead5]/75 backdrop-blur-md transition hover:border-[#ffd27a]/50 hover:text-[#ffe6b0]"
            title="Preview the dedicated phone pocket instrument"
          >
            Instrument ↗
          </Link>

          <Link
            href="/"
            className="rounded-full border border-[#f4ead5]/18 bg-black/50 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-[#f4ead5]/65 backdrop-blur-md transition hover:border-[#f4ead5]/40 hover:text-[#f4ead5]"
          >
            Battle ↗
          </Link>
        </div>
      </header>

      {/* CENTER-TOP BRITISH DEADPAN SKY COPY */}
      <section
        className={`pointer-events-none fixed inset-x-0 top-16 z-10 flex flex-col items-center px-6 text-center transition-opacity duration-200 sm:top-20 ${
          copyFading ? "opacity-30" : "opacity-100"
        }`}
      >
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#ffd47a]/80">
          {copy.advisory}
        </p>
        <h1 className="mt-1.5 max-w-2xl font-serif text-2xl font-normal tracking-tight text-[#fff5df] drop-shadow-[0_2px_18px_rgba(0,0,0,0.85)] sm:text-4xl">
          {copy.headline}
        </h1>
        <p className="mt-1.5 max-w-xl text-xs text-[#f4ead5]/75 drop-shadow-[0_2px_12px_rgba(0,0,0,0.9)] sm:text-sm">
          {copy.subline}
        </p>

        {/* CO-CREATED LONDON PHENOMENON TOAST (appears when 2 players combine voices!) */}
        {activePhenomenon && (
          <div className="mt-3.5 inline-flex flex-col items-center rounded-2xl border border-[#ffd88a]/45 bg-[#120d06]/82 px-4 py-2 shadow-[0_10px_34px_rgba(0,0,0,0.75)] backdrop-blur-md">
            <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#ffd682]">
              {activePhenomenon.title} · {activePhenomenon.recipe}
            </span>
            <span className="mt-0.5 text-xs text-[#fff4dc] sm:text-[13px]">
              {activePhenomenon.whisper}
            </span>
          </div>
        )}
      </section>

      {/* FLOATING QR CODE FOR ROOM INSTRUMENT JOINING */}
      <StageQrCode url={joinUrl} visible={qrEnabled} desktopDefault />

      {/* BOTTOM MASTER CONTROL BAR (Voice + Play Hold + Play Style + Alchemy Recipe Hint) */}
      <footer className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col items-center gap-2 px-4 pb-4 sm:pb-5">
        <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-3xl border border-[#ffcf70]/25 bg-[#0e0a05]/82 px-3 py-2 shadow-2xl backdrop-blur-md">
          {/* Voice buttons */}
          <div className="flex items-center gap-1">
            {(["rain", "fog", "sun"] as const).map((f) => {
              const meta = VOICE_INSTRUMENTS[f];
              const active = faction === f;
              return (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFactionState(f)}
                  className={`rounded-full border px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.13em] transition ${
                    active
                      ? "border-[#ffd27a]/75 bg-[#ffcf70]/20 text-[#fff4dc]"
                      : "border-[#f4ead5]/14 bg-black/40 text-[#f4ead5]/65 hover:border-[#f4ead5]/30"
                  }`}
                >
                  {meta.shortLabel}
                </button>
              );
            })}
          </div>

          <span className="hidden h-4 w-px bg-[#f4ead5]/15 sm:inline-block" />

          {/* Accessible Tap / Hold Play Button */}
          <button
            type="button"
            onPointerDown={startHoldCast}
            onPointerUp={stopHoldCast}
            onPointerLeave={stopHoldCast}
            onPointerCancel={stopHoldCast}
            className={`rounded-full border px-4 py-1.5 font-mono text-[10px] uppercase tracking-[0.15em] transition ${
              holdActive
                ? "scale-95 border-[#fff0c4] bg-[#ffd27a]/35 text-[#fffaf0]"
                : "border-[#ffd27a]/55 bg-[#ffcf70]/14 text-[#ffe8b8] hover:bg-[#ffcf70]/22"
            }`}
          >
            {holdActive
              ? "Playing…"
              : `Play ${VOICE_INSTRUMENTS[faction].instrumentName}`}
          </button>

          <span className="hidden h-4 w-px bg-[#f4ead5]/15 md:inline-block" />

          {/* Play Style selector */}
          <div className="hidden items-center gap-1 md:flex">
            {INPUT_COMFORT_OPTIONS.map((opt) => (
              <button
                key={opt.mode}
                type="button"
                onClick={() => handleSelectInputMode(opt.mode)}
                className={`rounded-full border px-2.5 py-1 font-mono text-[9px] uppercase tracking-[0.12em] transition ${
                  inputMode === opt.mode
                    ? "border-[#ffd27a]/60 bg-[#ffd27a]/16 text-[#ffe6b0]"
                    : "border-[#f4ead5]/12 bg-black/35 text-[#f4ead5]/55 hover:text-[#f4ead5]/80"
                }`}
                title={opt.shortHint}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Subtle Co-Creation Alchemy Legend */}
        <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-[#f4ead5]/48">
          Rain + Sun → Sunshower Prism · Sun + Fog → Golden Mist Rays · Rain +
          Fog → Silver Mist Duet
        </p>
      </footer>

      {/* METUX & CO-CREATION DESIGN NOTES DRAWER */}
      {notesOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setNotesOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-3xl border border-[#ffcf70]/30 bg-[#110c06] p-6 text-[#f4ead5] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#ffd27a]">
                Ensemble Wellbeing Mode · Design Notes
              </span>
              <button
                type="button"
                onClick={() => setNotesOpen(false)}
                className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#f4ead5]/60 hover:text-[#f4ead5]"
              >
                Close
              </button>
            </div>

            <h2 className="mt-2 font-serif text-xl text-[#fff4dc]">
              From Weather Battle to Co-Created London Sky
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#f4ead5]/75">
              Inspired by Dorian Peters&apos; Wellbeing Supportive Design
              Toolkit (METUX), cross-disability ensemble research (ADMI), and
              cooperative wordless resonance:
            </p>

            <div className="mt-4 space-y-2.5 text-xs leading-relaxed">
              <div className="rounded-2xl border border-[#ffcf70]/15 bg-black/40 p-3">
                <strong className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#ffd682]">
                  Competence · Organic Self-Light &amp; 1:1 Coupling
                </strong>
                <p className="mt-1 text-[#f4ead5]/80">
                  No team badges or faction symbols. Your light rises from the
                  Thames on your first gesture and pulses in 1:1 sync with your
                  phone&apos;s <em>Ping My Light</em> call, with an equal
                  effort-fairness floor for gentle gestures.
                </p>
              </div>

              <div className="rounded-2xl border border-[#ffcf70]/15 bg-black/40 p-3">
                <strong className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#ffd682]">
                  Autonomy · Dedicated Pocket Instrument (Slave Phone)
                </strong>
                <p className="mt-1 text-[#f4ead5]/80">
                  Scanning the QR code turns your phone into a head-up tactile
                  instrument (<strong>Rain Strings</strong>,{" "}
                  <strong>Mist Chamber</strong>, or <strong>Solar Bowl</strong>)
                  where playing technique (Touch, Gentle Tilt, Soft Breath) is
                  decoupled from the weather voice you create.
                </p>
              </div>

              <div className="rounded-2xl border border-[#ffcf70]/15 bg-black/40 p-3">
                <strong className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#ffd682]">
                  Relatedness · Emergent London Weather Alchemy
                </strong>
                <p className="mt-1 text-[#f4ead5]/80">
                  When two players play within 2.6 seconds, their lights weave
                  into phenomena neither could make alone:{" "}
                  <strong>Rain + Sun</strong> sparks a{" "}
                  <em>Sunshower Prism</em>; <strong>Sun + Fog</strong> casts{" "}
                  <em>Golden Mist God Rays</em>; <strong>Rain + Fog</strong>{" "}
                  sings a <em>Silver Mist Duet</em> — leaving soft afterglow
                  embers over the Thames.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
