"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LondonCanvas,
  type LondonSceneHandle,
  type SpawnCastOpts,
} from "@/components/weather/london-canvas";
import { StageQrCode } from "@/components/weather/stage-qr-code";
import { MuseumAudioEngine } from "@/lib/weather/audio-engine";
import { formatGmtClock } from "@/lib/weather/copy";
import {
  INPUT_COMFORT_OPTIONS,
  formatResonanceWhisper,
  getCompanionIdentity,
  getEnsembleCopy,
  getPlayerIdentity,
  type EnsembleCastPayload,
  type InputComfortMode,
  type PlayerIdentity,
  type ResonanceBroadcastPayload,
} from "@/lib/weather/ensemble";
import { DEFAULT_DEMO_TUNING, cloneTuning, type DemoTuning } from "@/lib/weather/tuning";
import { useRealLondonWeather } from "@/lib/weather/use-real-london-weather";
import { useWeatherRoom } from "@/lib/weather/use-weather-room";
import { useWeatherSensors } from "@/lib/weather/use-weather-sensors";
import type { Faction, WeatherDominant } from "@/lib/weather/types";

const FALLBACK_ORIGIN = "https://lovely-weather-london.vercel.app";
const RESONANCE_WINDOW_MS = 2200;

interface RecentPlayerCast {
  userId: string;
  label: string;
  anchorX: number;
  anchorY: number;
  faction: Faction;
  at: number;
}

function triggerHaptic(pattern: number | number[]) {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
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

  const [resonanceCount, setResonanceCount] = useState(0);
  const [whisper, setWhisper] = useState<string>("");
  const [selfCastGlow, setSelfCastGlow] = useState(false);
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
  const whisperTimerRef = useRef<number | null>(null);
  const selfGlowTimerRef = useRef<number | null>(null);
  const holdIntervalRef = useRef<number | null>(null);
  const resonanceCounterRef = useRef(0);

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

  const showWhisper = useCallback((msg: string, ms = 3600) => {
    setWhisper(msg);
    if (whisperTimerRef.current) window.clearTimeout(whisperTimerRef.current);
    whisperTimerRef.current = window.setTimeout(() => {
      setWhisper("");
    }, ms);
  }, []);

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
      if (whisperTimerRef.current) window.clearTimeout(whisperTimerRef.current);
      if (selfGlowTimerRef.current) window.clearTimeout(selfGlowTimerRef.current);
      if (holdIntervalRef.current) window.clearInterval(holdIntervalRef.current);
      engine.dispose();
      audioRef.current = null;
    };
  }, []);

  const { realWeather } = useRealLondonWeather();

  // Compute deterministic personal sky anchor (updates cleanly once anonymous auth resolves)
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
      glyph: selfIdentity.glyph,
      label: selfIdentity.label,
      anchorX: selfIdentity.anchorX,
      anchorY: selfIdentity.anchorY,
    }),
    [selfIdentity],
  );

  // Forward ref to room broadcast so checkAndTriggerResonance can notify phones
  const broadcastResonanceRef = useRef<
    ((payload: ResonanceBroadcastPayload) => void) | null
  >(null);

  // Detect Cooperative Resonance between any two distinct players within 2.2s
  const checkAndTriggerResonance = useCallback(
    (incoming: RecentPlayerCast) => {
      const now = incoming.at;
      const list = recentPlayerCastsRef.current;
      // Keep only casts within window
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
      if (now - lastPairAt < 1300) return;
      lastResonancePairAtRef.current.set(pairKey, now);

      // 1. Visual Golden Resonance Arc connecting both players' sky anchors!
      sceneRef.current?.spawnResonanceArc(
        { xNorm: partner.anchorX, yNorm: partner.anchorY },
        { xNorm: incoming.anchorX, yNorm: incoming.anchorY },
        incoming.faction,
      );

      // 2. Warm Sky-inspired harmonic resonance chime on big screen
      const midPan = (partner.anchorX + incoming.anchorX) * 0.5;
      audioRef.current?.triggerResonanceChime(midPan);

      resonanceCounterRef.current += 1;
      const idx = resonanceCounterRef.current;
      setResonanceCount(idx);

      // 3. Feedback if local user is part of this resonance
      const myId = effectiveUserIdRef.current;
      if (incoming.userId === myId || partner.userId === myId) {
        const otherLabel =
          incoming.userId === myId ? partner.label : incoming.label;
        triggerHaptic([22, 65, 28]);
        showWhisper(formatResonanceWhisper(otherLabel, idx), 4000);
      } else {
        showWhisper(
          `${partner.label} & ${incoming.label} resonated across the sky.`,
          3200,
        );
      }

      // 4. Broadcast resonance back to phones so both players feel the heartbeat echo
      if (!isPhoneStageRef.current) {
        broadcastResonanceRef.current?.({
          fromUserId: partner.userId,
          fromLabel: partner.label,
          toUserId: incoming.userId,
          toLabel: incoming.label,
          faction: incoming.faction,
          timestamp: now,
        });
      }
    },
    [showWhisper],
  );

  // Incoming realtime Ensemble broadcast cast (sub-100ms, anchored to that player's sky star!)
  const handleEnsembleCast = useCallback(
    (payload: EnsembleCastPayload) => {
      recentCastTimesRef.current.push(Date.now());
      const dims = sceneRef.current?.getDimensions() ?? {
        width: 1200,
        height: 800,
      };

      // Light up that remote player's exact Personal Sky Anchor!
      sceneRef.current?.upsertSkyAnchor({
        id: payload.userId,
        xNorm: payload.anchorX,
        yNorm: payload.anchorY,
        glyph: payload.glyph,
        label: payload.label,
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
      if (engine?.ready && engine.soundEnabled) {
        engine.playCastSfx(
          payload.faction,
          payload.anchorX,
          getRecentCastDensity(),
          vividMaster,
          {
            fromBottomBreath: payload.fromBottomBreath,
            shakeDir: payload.shakeDir,
          },
        );
      }

      checkAndTriggerResonance({
        userId: payload.userId,
        label: payload.label,
        anchorX: payload.anchorX,
        anchorY: payload.anchorY,
        faction: payload.faction,
        at: Date.now(),
      });
    },
    [checkAndTriggerResonance, getRecentCastDensity],
  );

  // Phone receives resonance confirmation broadcast from Master screen
  const handleResonanceBroadcast = useCallback(
    (payload: ResonanceBroadcastPayload) => {
      const myId = effectiveUserIdRef.current;
      if (payload.fromUserId === myId || payload.toUserId === myId) {
        const partnerLabel =
          payload.fromUserId === myId ? payload.toLabel : payload.fromLabel;
        resonanceCounterRef.current += 1;
        setResonanceCount(resonanceCounterRef.current);
        triggerHaptic([22, 65, 28]);
        showWhisper(
          formatResonanceWhisper(partnerLabel, resonanceCounterRef.current),
          4000,
        );
      }
    },
    [showWhisper],
  );

  const room = useWeatherRoom({
    realWeather,
    role: isPhoneStage ? "phone" : "stage",
    channelName: "london-weather-ensemble",
    playerMeta,
    onEnsembleCast: handleEnsembleCast,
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

  // Keep self, present players, and optional virtual Companion anchored gently in the sky
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    scene.upsertSkyAnchor({
      id: selfIdentity.id,
      xNorm: selfIdentity.anchorX,
      yNorm: selfIdentity.anchorY,
      glyph: selfIdentity.glyph,
      label: selfIdentity.label,
      faction,
      pulse: 0.25,
      isSelf: true,
    });
  }, [selfIdentity, faction]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    for (const p of room.presentPlayers) {
      if (p.userId === resolvedUserId) continue;
      const fallback = getPlayerIdentity(p.userId);
      scene.upsertSkyAnchor({
        id: p.userId,
        xNorm: p.anchorX ?? fallback.anchorX,
        yNorm: p.anchorY ?? fallback.anchorY,
        glyph: p.glyph ?? fallback.glyph,
        label: p.label ?? fallback.label,
        isSelf: false,
      });
    }
  }, [room.presentPlayers, resolvedUserId]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (companionEnabled && !isPhoneStage) {
      scene.upsertSkyAnchor({
        id: companionIdentity.id,
        xNorm: companionIdentity.anchorX,
        yNorm: companionIdentity.anchorY,
        glyph: companionIdentity.glyph,
        label: companionIdentity.label,
        faction: "sun",
        pulse: 0.22,
        isCompanion: true,
      });
    } else {
      scene.removeSkyAnchor(companionIdentity.id);
    }
  }, [companionEnabled, isPhoneStage, companionIdentity]);

  // Smooth copy crossfade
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
        resonanceCount,
      ),
    [displayedDominant, realWeather.tempC, realWeather.condition, resonanceCount],
  );

  // Schedule friendly virtual Companion answer (~0.75s-1.15s later) when testing solo
  const scheduleCompanionEcho = useCallback(
    (playerFaction: Faction) => {
      if (!companionEnabledRef.current || isPhoneStageRef.current) return;
      if (companionTimerRef.current) {
        window.clearTimeout(companionTimerRef.current);
      }

      const comp = companionIdentityRef.current;
      // Pick a complementary or matching weather voice
      const voices: Faction[] = ["rain", "fog", "sun"];
      const replyFaction =
        Math.random() < 0.45
          ? playerFaction
          : voices[(voices.indexOf(playerFaction) + 1) % voices.length];

      const delay = 680 + Math.random() * 420;
      companionTimerRef.current = window.setTimeout(() => {
        const dims = sceneRef.current?.getDimensions() ?? {
          width: 1200,
          height: 800,
        };
        sceneRef.current?.upsertSkyAnchor({
          id: comp.id,
          xNorm: comp.anchorX,
          yNorm: comp.anchorY,
          glyph: comp.glyph,
          label: comp.label,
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
        checkAndTriggerResonance({
          userId: comp.id,
          label: comp.label,
          anchorX: comp.anchorX,
          anchorY: comp.anchorY,
          faction: replyFaction,
          at: Date.now(),
        });
      }, delay);
    },
    [checkAndTriggerResonance, getRecentCastDensity],
  );

  // Local Ensemble cast (always radiates cleanly from YOUR personal sky anchor!)
  const registerEnsembleCast = useCallback(
    (f: Faction, weight = 1.15, opts: SpawnCastOpts = {}) => {
      // Effort-fairness floor: even the gentlest tap/tilt/breath lands with clear presence (>= 1.05)
      const fairWeight = Math.max(1.05, Math.min(2.2, weight));
      recentCastTimesRef.current.push(Date.now());

      const me = selfIdentityRef.current;
      const dims = sceneRef.current?.getDimensions() ?? {
        width: window.innerWidth,
        height: window.innerHeight,
      };
      const ax = me.anchorX * dims.width;
      const ay = me.anchorY * dims.height;

      // Pulse own sky anchor & bloom weather right from YOUR light!
      sceneRef.current?.upsertSkyAnchor({
        id: me.id,
        xNorm: me.anchorX,
        yNorm: me.anchorY,
        glyph: me.glyph,
        label: me.label,
        faction: f,
        pulse: 1.0,
        isSelf: true,
      });

      sceneRef.current?.spawnCastVisual(f, ax, ay, fairWeight, true, {
        ...opts,
        intensity: fairWeight,
      });

      // Clear personal haptic + subtle header glow confirmation (Competence!)
      triggerHaptic(16);
      setSelfCastGlow(true);
      if (selfGlowTimerRef.current) window.clearTimeout(selfGlowTimerRef.current);
      selfGlowTimerRef.current = window.setTimeout(() => {
        setSelfCastGlow(false);
      }, 450);

      const engine = audioRef.current;
      if (engine?.ready && engine.soundEnabled) {
        engine.playCastSfx(f, me.anchorX, getRecentCastDensity(), true, {
          fromBottomBreath: opts.fromBottomBreath,
          shakeDir: opts.shakeDir,
          sunFriction: sceneRef.current?.getSunFriction() ?? 0,
        });
      }

      // Persist vote to Postgres 60s window + send sub-100ms anchored Ensemble broadcast
      room.enqueueCast(f, Math.max(1, Math.round(fairWeight)));
      room.broadcastEnsembleCast({
        userId: me.id,
        faction: f,
        intensity: fairWeight,
        anchorX: me.anchorX,
        anchorY: me.anchorY,
        glyph: me.glyph,
        glyphChar: me.glyphChar,
        label: me.label,
        inputMode: inputModeRef.current,
        fromBottomBreath: opts.fromBottomBreath,
        shakeDir: opts.shakeDir,
      });

      // Check resonance with other active players & optionally let Companion answer
      checkAndTriggerResonance({
        userId: me.id,
        label: me.label,
        anchorX: me.anchorX,
        anchorY: me.anchorY,
        faction: f,
        at: Date.now(),
      });
      scheduleCompanionEcho(f);
    },
    [checkAndTriggerResonance, getRecentCastDensity, room, scheduleCompanionEcho],
  );

  // Accessible Decoupled Sensors (Shake / Gentle Tilt / Soft Breath)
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
        // In explicit Breath comfort mode, breath drives WHICHEVER weather you chose!
        const targetFaction = mode === "breath" ? factionRef.current : "fog";
        registerEnsembleCast(targetFaction, 1.15 + strength * 0.25, {
          fromBottomBreath: targetFaction === "fog",
        });
      },
      [registerEnsembleCast],
    ),
  });

  // Selecting Comfort Input cleanly prompts needed sensor permission when chosen
  const handleSelectInputMode = useCallback(
    (mode: InputComfortMode) => {
      setInputMode(mode);
      if (mode === "tilt" && sensors.motionStatus !== "active") {
        void sensors.toggleMotionSensor();
      } else if (
        mode === "breath" &&
        sensors.micStatus !== "active" &&
        sensors.micStatus !== "calibrating"
      ) {
        void sensors.toggleMicSensor();
      }
    },
    [sensors],
  );

  // Unlock sound smoothly on first interaction
  const unlockSoundOnFirstInteraction = useCallback(() => {
    const engine = audioRef.current;
    if (!engine) return;
    if (!engine.ready) engine.init();
    if (!engine.audioUnlocked) {
      engine.setEnabled(true);
      setSoundEnabled(true);
    }
  }, []);

  const handleToggleSound = useCallback(() => {
    const engine = audioRef.current;
    if (!engine) return;
    if (!engine.ready) engine.init();
    const next = !soundEnabled;
    engine.setEnabled(next);
    setSoundEnabled(next);
  }, [soundEnabled]);

  // Continuous hold loop for Canvas or Accessible Hold Pad (Touch/Hold Autonomy!)
  useEffect(() => {
    const iv = window.setInterval(() => {
      const p = pointerRef.current;
      if (!p.down) return;
      const now = performance.now();
      if (now >= p.holdNextCast) {
        p.holdNextCast = now + 520;
        registerEnsembleCast(factionRef.current, 1.15);
      }
    }, 80);
    return () => window.clearInterval(iv);
  }, [registerEnsembleCast]);

  const handleCanvasPointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      unlockSoundOnFirstInteraction();
      const p = pointerRef.current;
      p.down = true;
      p.x = e.clientX;
      p.y = e.clientY;
      p.lastX = e.clientX;
      p.lastY = e.clientY;
      p.rubDist = 0;
      p.holdNextCast = performance.now() + 480;
      p.lastCastSent = performance.now();
      sceneRef.current?.setPointerState(true, e.clientX, e.clientY, factionRef.current);
      registerEnsembleCast(factionRef.current, 1.2);
    },
    [registerEnsembleCast, unlockSoundOnFirstInteraction],
  );

  const handleCanvasPointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const p = pointerRef.current;
      if (!p.down) return;
      const dx = e.clientX - p.lastX;
      const dy = e.clientY - p.lastY;
      p.lastX = e.clientX;
      p.lastY = e.clientY;
      p.x = e.clientX;
      p.y = e.clientY;
      sceneRef.current?.setPointerState(true, e.clientX, e.clientY, factionRef.current);

      if (factionRef.current === "sun") {
        const dist = Math.hypot(dx, dy);
        p.rubDist += dist;
        sceneRef.current?.addSunFriction(dist * 0.0022);
        const now = performance.now();
        if (p.rubDist > 75 && now - p.lastCastSent > 340) {
          p.rubDist = 0;
          p.lastCastSent = now;
          registerEnsembleCast("sun", 1.25);
        }
      }
    },
    [registerEnsembleCast],
  );

  const handleCanvasPointerEnd = useCallback(() => {
    pointerRef.current.down = false;
    sceneRef.current?.setPointerState(false, 0, 0, factionRef.current);
  }, []);

  // Dedicated Accessible Tap/Hold Pad handlers (great for mobile & single-switch/touch users)
  const startHoldPad = useCallback(() => {
    unlockSoundOnFirstInteraction();
    setHoldActive(true);
    registerEnsembleCast(factionRef.current, 1.25);
    if (holdIntervalRef.current) window.clearInterval(holdIntervalRef.current);
    holdIntervalRef.current = window.setInterval(() => {
      registerEnsembleCast(factionRef.current, 1.15);
    }, 560);
  }, [registerEnsembleCast, unlockSoundOnFirstInteraction]);

  const stopHoldPad = useCallback(() => {
    setHoldActive(false);
    if (holdIntervalRef.current) {
      window.clearInterval(holdIntervalRef.current);
      holdIntervalRef.current = null;
    }
  }, []);

  const handleFrameTick = useCallback(() => {
    audioRef.current?.updateWeatherFx();
  }, []);

  const rainPct = Math.round(room.shares.rain * 100);
  const fogPct = Math.round(room.shares.fog * 100);
  const sunPct = Math.max(0, 100 - rainPct - fogPct);
  const activeComfort =
    INPUT_COMFORT_OPTIONS.find((o) => o.mode === inputMode) ??
    INPUT_COMFORT_OPTIONS[0];

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#060300] select-none">
      {/* FULL-SCREEN MONOCHROME SODIUM LONDON CANVAS + PERSONAL SKY ANCHORS + RESONANCE ARCS */}
      <LondonCanvas
        ref={sceneRef}
        targetShares={room.shares}
        tuningRef={tuningRef}
        onAutoLightning={() => audioRef.current?.triggerDistantThunder()}
        onAutoFoghorn={() => audioRef.current?.triggerFoghorn()}
        onFrameTick={handleFrameTick}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={handleCanvasPointerEnd}
        onPointerCancel={handleCanvasPointerEnd}
      />

      {/* TOP-LEFT EDITORIAL HEADER + PERSONAL SKY IDENTITY BADGE */}
      <header className="fixed top-4 left-5 sm:top-6 sm:left-8 z-20 pointer-events-none max-w-[min(560px,64vw)]">
        <div className="mono-bulletin text-[10px] sm:text-[11px] uppercase tracking-[0.22em] text-[#ffb849]/90 amber-subtle">
          Lovely Weather London · Ensemble
        </div>
        <div className="mono-bulletin text-[10px] uppercase tracking-[0.16em] text-[#ffd480]/70 amber-subtle mt-0.5">
          {copy.advisory} · {gmtClock}
        </div>
        <h1
          className={`serif-narration text-[26px] sm:text-[42px] leading-[1.06] text-[#ffedc2] amber-glow mt-2 transition-opacity duration-200 ${
            copyFading ? "opacity-0" : "opacity-100"
          }`}
        >
          {copy.headline}
        </h1>
        <p
          className={`text-[12px] sm:text-[13.5px] text-[#ffda94]/85 amber-subtle mt-1.5 border-l-2 border-[#ffb840]/50 pl-2.5 leading-snug transition-opacity duration-200 ${
            copyFading ? "opacity-0" : "opacity-100"
          }`}
        >
          {copy.subline}
        </p>

        {/* PERSONAL SKY MARK (Competence: know instantly which light in the sky is yours) */}
        <div className="mt-2.5 inline-flex items-center gap-2 rounded-full border border-[#ffbe52]/35 bg-[#0a0501]/70 px-3 py-1 backdrop-blur-sm">
          <span
            className={`inline-block text-[13px] transition-transform duration-300 ${
              selfCastGlow
                ? "scale-125 text-[#fff7dc] drop-shadow-[0_0_10px_rgba(255,212,110,0.95)]"
                : "text-[#ffd275]"
            }`}
          >
            {selfIdentity.glyphChar}
          </span>
          <span className="mono-bulletin text-[10px] uppercase tracking-[0.16em] text-[#ffebc0]/90">
            Your light: {selfIdentity.label}
          </span>
        </div>
      </header>

      {/* TOP-RIGHT CONTROLS: Sound, Companion, METUX Notes, QR, Battle link */}
      <div className="fixed top-4 right-5 sm:top-6 sm:right-8 z-30 flex flex-wrap justify-end items-center gap-1.5 max-w-[44vw]">
        <button
          type="button"
          onClick={handleToggleSound}
          className={`ghost-btn mono-bulletin ${soundEnabled ? "active" : ""}`}
        >
          {soundEnabled ? "Sound · On" : "Sound · Off"}
        </button>

        {!isPhoneStage && (
          <button
            type="button"
            onClick={() => setCompanionEnabled((v) => !v)}
            className={`ghost-btn mono-bulletin ${companionEnabled ? "active" : ""}`}
            title="Virtual companion light that answers your gestures so you can try Resonance solo"
          >
            {companionEnabled ? "Companion · On" : "Companion · Off"}
          </button>
        )}

        <button
          type="button"
          onClick={() => setNotesOpen((v) => !v)}
          className={`ghost-btn mono-bulletin ${notesOpen ? "active" : ""}`}
          title="Wellbeing & METUX design notes"
        >
          METUX
        </button>

        {!isPhoneStage && (
          <button
            type="button"
            onClick={() => setQrEnabled((v) => !v)}
            className={`ghost-btn mono-bulletin ${qrEnabled ? "active" : ""}`}
          >
            QR
          </button>
        )}

        <Link
          href="/"
          className="ghost-btn mono-bulletin no-underline"
          title="Switch back to original Battle mode"
        >
          Battle ↗
        </Link>
      </div>

      {/* RESONANCE WHISPER TOAST (Non-verbal cooperative feedback — Sky-inspired!) */}
      <div
        className={`fixed left-1/2 -translate-x-1/2 bottom-[188px] sm:bottom-[156px] z-20 pointer-events-none transition-all duration-500 ${
          whisper
            ? "opacity-100 translate-y-0"
            : "opacity-0 translate-y-2"
        }`}
      >
        <div className="rounded-full border border-[#ffd275]/55 bg-[#0c0601]/82 px-4 py-1.5 backdrop-blur-md shadow-[0_0_26px_rgba(255,186,62,0.28)]">
          <span className="serif-narration text-[14px] sm:text-[15px] text-[#fff1c9]">
            {whisper}
          </span>
        </div>
      </div>

      {/* WARM-AMBER QR CODE (Points directly to /ensemble?stage=1) */}
      <StageQrCode
        url={joinUrl}
        visible={qrEnabled && !isPhoneStage}
        desktopDefault={!isPhoneStage}
      />

      {/* BOTTOM COOPERATIVE CONTROLS + ACCESSIBLE INPUT COMFORT */}
      <footer className="fixed inset-x-0 bottom-3 sm:bottom-5 z-20 flex flex-col items-center gap-2 px-4 pointer-events-none">
        {/* Mobile & Accessible Tap/Hold Pad (guarantees zero-friction Competence & Autonomy) */}
        <div className="pointer-events-auto flex flex-col items-center gap-1.5">
          {(isPhoneStage || inputMode === "touch") && (
            <button
              type="button"
              onPointerDown={startHoldPad}
              onPointerUp={stopHoldPad}
              onPointerLeave={stopHoldPad}
              onPointerCancel={stopHoldPad}
              className={`rounded-full px-6 py-2.5 mono-bulletin text-[11px] uppercase tracking-[0.2em] border transition-all duration-200 ${
                holdActive
                  ? "bg-[#ffb938]/30 border-[#ffe29a] text-[#fff6dc] scale-[1.03] shadow-[0_0_28px_rgba(255,184,64,0.5)]"
                  : "bg-[#0c0601]/75 border-[#ffbe52]/55 text-[#ffebc0] hover:border-[#ffd780]"
              }`}
            >
              {holdActive
                ? `${selfIdentity.glyphChar} Sending ${faction}…`
                : `${selfIdentity.glyphChar} Tap or Hold to Cast ${faction}`}
            </button>
          )}

          {/* Row 1: Voice / Weather Selection */}
          <div className="flex items-center gap-1 rounded-full bg-[#090401]/72 border border-[#ffb848]/20 px-2 py-0.5 backdrop-blur-md">
            {(
              [
                { key: "rain", label: "Rain", role: "Percussion" },
                { key: "fog", label: "Fog", role: "Reverb" },
                { key: "sun", label: "Sun", role: "Chords" },
              ] as const
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  unlockSoundOnFirstInteraction();
                  setFactionState(item.key);
                }}
                className={`faction-btn mono-bulletin text-[11px] uppercase tracking-[0.16em] ${
                  faction === item.key ? "active" : ""
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Row 2: Decoupled Comfort Input Mode (Autonomy across abilities!) */}
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {INPUT_COMFORT_OPTIONS.map((opt) => {
              const active = inputMode === opt.mode;
              const statusHint =
                opt.mode === "tilt" && sensors.motionStatus === "denied"
                  ? " · blocked"
                  : opt.mode === "breath" && sensors.micStatus === "calibrating"
                    ? " · listening…"
                    : opt.mode === "breath" && sensors.micStatus === "denied"
                      ? " · blocked"
                      : "";
              return (
                <button
                  key={opt.mode}
                  type="button"
                  onClick={() => {
                    unlockSoundOnFirstInteraction();
                    handleSelectInputMode(opt.mode);
                  }}
                  className={`ghost-btn mono-bulletin ${active ? "active" : ""}`}
                >
                  {opt.label}
                  {statusHint}
                </button>
              );
            })}
          </div>
          <div className="text-[11px] text-[#ffda96]/72 amber-subtle text-center max-w-[90vw]">
            {activeComfort.shortHint}
          </div>
        </div>

        {/* Shared Sky Blend Meter + Actual London Reality Check */}
        <div className="w-full max-w-[520px] flex flex-col items-center gap-1 mt-0.5">
          <div className="mono-bulletin text-[10px] tracking-[0.18em] text-[#ffe8b8]/85 amber-subtle">
            RAIN {rainPct}% · FOG {fogPct}% · SUN {sunPct}%
          </div>
          <div className="w-full h-[3px] bg-[#ffaa2b]/15 overflow-hidden flex rounded-full">
            <div
              className="h-full bg-[#ff9818]/70 transition-all duration-500"
              style={{ width: `${rainPct}%` }}
            />
            <div
              className="h-full bg-[#ffc660]/80 transition-all duration-500"
              style={{ width: `${fogPct}%` }}
            />
            <div
              className="h-full bg-[#ffecb2] transition-all duration-500"
              style={{ width: `${sunPct}%` }}
            />
          </div>
          <div className="mono-bulletin text-[10px] text-[#ffb849]/78 amber-subtle text-center">
            ● Ensemble · {room.onlineCount + (companionEnabled && !isPhoneStage ? 1 : 0)}{" "}
            {room.onlineCount + (companionEnabled && !isPhoneStage ? 1 : 0) === 1
              ? "light"
              : "lights"}{" "}
            in sky · {resonanceCount} resonances · Actual London: {realWeather.tempC}°C,{" "}
            {realWeather.condition}
          </div>
        </div>
      </footer>

      {/* SUBTLE METUX / WELLBEING DESIGN NOTES DRAWER */}
      <aside
        className={`tune-drawer ${notesOpen ? "open" : ""}`}
        aria-label="Wellbeing Supportive Design Notes"
      >
        <div className="flex items-center justify-between border-b border-[#ffb848]/20 pb-3 mb-4">
          <div>
            <div className="mono-bulletin text-[10px] uppercase tracking-[0.2em] text-[#ffb849]">
              Prototype Notes · v0.1
            </div>
            <h2 className="serif-narration text-[22px] text-[#ffedc2] mt-0.5">
              Wellbeing & Joint Action
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setNotesOpen(false)}
            className="ghost-btn mono-bulletin"
          >
            Close
          </button>
        </div>

        <div className="space-y-4 text-[12.5px] leading-relaxed text-[#ffdfaa]/88">
          <p className="text-[#ffd282]/80">
            An experimental cooperative companion to <em>Lovely Weather London</em>,
            exploring Dorian Peters&apos; <strong>Wellbeing Supportive Design (METUX)</strong>{" "}
            and cross-disability <strong>Joint Musical Action</strong>.
          </p>

          <div className="rounded-lg border border-[#ffb848]/20 bg-[#140a02]/70 p-3">
            <div className="mono-bulletin text-[10px] uppercase tracking-[0.16em] text-[#ffd275]">
              1 · Competence (Agency)
            </div>
            <p className="mt-1">
              Each anonymous player receives a persistent sky anchor ({selfIdentity.label}).
              Casts bloom directly from your own light with effort-fairness scaling and gentle
              haptics—so quiet gestures never vanish into a crowd average.
            </p>
          </div>

          <div className="rounded-lg border border-[#ffb848]/20 bg-[#140a02]/70 p-3">
            <div className="mono-bulletin text-[10px] uppercase tracking-[0.16em] text-[#ffd275]">
              2 · Autonomy (Cross-Disability Comfort)
            </div>
            <p className="mt-1">
              Body movement is decoupled from weather voice: Touch/Hold, Gentle Tilt, and soft
              Breath/Hum all carry equal weight for Rain, Fog, or Sun.
            </p>
          </div>

          <div className="rounded-lg border border-[#ffb848]/20 bg-[#140a02]/70 p-3">
            <div className="mono-bulletin text-[10px] uppercase tracking-[0.16em] text-[#ffd275]">
              3 · Relatedness (Co-Creation)
            </div>
            <p className="mt-1">
              Zero-sum battles become a shared chamber ensemble. When two lights respond within
              2.2 seconds, a golden Resonance Arc bridges them across London with a harmonic chime
              and heartbeat haptic—inviting attention back up from the phone to the shared room.
            </p>
          </div>
        </div>
      </aside>
    </main>
  );
}
