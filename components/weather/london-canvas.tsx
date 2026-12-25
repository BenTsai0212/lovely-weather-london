"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";
import { GlslAtmosphereRenderer } from "@/lib/weather/glsl-atmosphere";
import {
  computeWeatherIntensity,
  type DemoTuning,
} from "@/lib/weather/tuning";
import type { LandmarkInstrument, PhenomenonKind } from "@/lib/weather/ensemble";
import type { Faction, WeatherShares } from "@/lib/weather/types";

export interface SkyAnchorInput {
  id: string;
  xNorm: number;
  yNorm: number;
  hueShift?: number;
  faction?: Faction;
  pulse?: number;
  ping?: boolean;
  isSelf?: boolean;
  isCompanion?: boolean;
}

export interface SpawnCastOpts {
  intensity?: number;
  fromBottomBreath?: boolean;
  shakeDir?: number;
}

export interface LondonSceneHandle {
  spawnCastVisual: (
    faction: Faction,
    x: number | null,
    y: number | null,
    weight: number,
    isLocal: boolean,
    opts?: SpawnCastOpts,
  ) => void;
  upsertSkyAnchor: (anchor: SkyAnchorInput) => void;
  removeSkyAnchor: (id: string) => void;
  spawnPhenomenon: (
    from: { xNorm: number; yNorm: number; faction: Faction },
    to: { xNorm: number; yNorm: number; faction: Faction },
    kind: PhenomenonKind,
  ) => void;
  spawnLandmarkPulse: (
    instrument: LandmarkInstrument,
    xNorm: number,
    yNorm: number,
  ) => void;
  triggerLightning: () => void;
  triggerFoghornPulse: () => void;
  triggerBigBenPulse: () => void;
  triggerSunSurge: () => void;
  addSunFriction: (delta: number) => number;
  getSunFriction: () => number;
  setShakeTilt: (tilt: number) => void;
  setPointerState: (
    down: boolean,
    x: number,
    y: number,
    faction: Faction,
  ) => void;
  getPower: () => WeatherShares;
  getSmoothShares: () => WeatherShares;
  getDimensions: () => { width: number; height: number };
}

interface LondonCanvasProps {
  targetShares: WeatherShares;
  tuningRef: React.MutableRefObject<DemoTuning>;
  /** When true, suppresses sudden lightning/recoil flashes for calm, sensory-safe viewing */
  sensorySafe?: boolean;
  /** When true, replaces Canvas 2D sky & geometric phenomenon overlays with real-time WebGL GLSL fluid atmosphere (Route B) */
  shaderSky?: boolean;
  onAutoLightning?: () => void;
  onAutoFoghorn?: () => void;
  onFrameTick?: (power: WeatherShares, smooth: WeatherShares) => void;
  onPointerDown?: (e: React.PointerEvent<HTMLCanvasElement>) => void;
  onPointerMove?: (e: React.PointerEvent<HTMLCanvasElement>) => void;
  onPointerUp?: (e: React.PointerEvent<HTMLCanvasElement>) => void;
  onPointerCancel?: (e: React.PointerEvent<HTMLCanvasElement>) => void;
}

interface RainDrop {
  x: number;
  y: number;
  speed: number;
  len: number;
  alpha: number;
  targetRiverY: number;
}

interface Ripple {
  x: number;
  y: number;
  r: number;
  maxR: number;
  alpha: number;
  thick: number;
}

interface FogBank {
  x: number;
  y: number;
  rx: number;
  ry: number;
  speed: number;
  alpha: number;
  phase: number;
}

type LocalEffect =
  | {
      type: "rain";
      x: number;
      y: number;
      drops: Array<{
        ox: number;
        oy: number;
        vy: number;
        vx: number;
        len: number;
        life: number;
        maxLife: number;
      }>;
      age: number;
      maxAge: number;
      isLocal: boolean;
      isShake: boolean;
    }
  | {
      type: "fog";
      x: number;
      y: number;
      vx: number;
      vy: number;
      r: number;
      age: number;
      maxAge: number;
      scale: number;
      isLocal: boolean;
      fromBottom: boolean;
    }
  | {
      type: "sun";
      x: number;
      y: number;
      rays: Array<{ ang: number; len: number }>;
      rot: number;
      age: number;
      maxAge: number;
      scale: number;
      isLocal: boolean;
    };

interface SkyAnchorState {
  id: string;
  xNorm: number;
  yNorm: number;
  hueShift: number;
  faction: Faction;
  pulse: number; // 0..1 decays smoothly after casting
  callWaveAge: number; // 0..1 expanding invitation ripple
  pingBeaconAge: number; // 0..1 bright 1:1 self-locator wave
  birthAge: number; // 0..1 rises gently from Thames horizon on first interaction
  isSelf: boolean;
  isCompanion: boolean;
  lastSeenAt: number;
}

interface EmergentPhenomenonState {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  fromFaction: Faction;
  toFaction: Faction;
  kind: PhenomenonKind;
  age: number;
  maxAge: number;
  archLift: number;
  seed: number;
}

interface AfterglowEmber {
  x: number; // normalized
  y: number; // normalized
  vx: number;
  vy: number;
  size: number;
  age: number;
  maxAge: number;
  hueOff: number;
  phase: number;
}

interface LandmarkPulseState {
  instrument: LandmarkInstrument;
  xNorm: number;
  yNorm: number;
  age: number;
  maxAge: number;
}

const LAMP_POSITIONS = [0.06, 0.19, 0.36, 0.5, 0.65, 0.8, 0.94];

const TREES = [
  { nx: 0.03, h: 165, spread: 72, seed: 1.1 },
  { nx: 0.1, h: 122, spread: 56, seed: 2.3 },
  { nx: 0.17, h: 92, spread: 44, seed: 3.7 },
  { nx: 0.84, h: 96, spread: 46, seed: 4.5 },
  { nx: 0.91, h: 132, spread: 60, seed: 5.9 },
  { nx: 0.98, h: 175, spread: 76, seed: 7.2 },
];

const SUNBATHERS: Array<{
  nx: number;
  pose: "sit" | "recline" | "toast";
  scale: number;
  threshold: number;
}> = [
  { nx: 0.24, pose: "sit", scale: 1.0, threshold: 0.2 },
  { nx: 0.72, pose: "recline", scale: 0.98, threshold: 0.22 },
  { nx: 0.32, pose: "sit", scale: 0.95, threshold: 0.25 },
  { nx: 0.65, pose: "sit", scale: 1.02, threshold: 0.3 },
  { nx: 0.28, pose: "recline", scale: 1.0, threshold: 0.34 },
  { nx: 0.54, pose: "toast", scale: 1.04, threshold: 0.38 },
  { nx: 0.57, pose: "toast", scale: 0.98, threshold: 0.38 },
  { nx: 0.41, pose: "sit", scale: 0.96, threshold: 0.42 },
  { nx: 0.76, pose: "sit", scale: 1.0, threshold: 0.46 },
  { nx: 0.46, pose: "recline", scale: 1.02, threshold: 0.5 },
  { nx: 0.21, pose: "sit", scale: 0.92, threshold: 0.54 },
  { nx: 0.61, pose: "sit", scale: 0.97, threshold: 0.56 },
  { nx: 0.36, pose: "toast", scale: 1.04, threshold: 0.6 },
  { nx: 0.39, pose: "sit", scale: 0.95, threshold: 0.62 },
  { nx: 0.69, pose: "toast", scale: 1.02, threshold: 0.64 },
  { nx: 0.5, pose: "sit", scale: 1.0, threshold: 0.66 },
  { nx: 0.79, pose: "recline", scale: 0.96, threshold: 0.68 },
  { nx: 0.26, pose: "toast", scale: 0.98, threshold: 0.7 },
  { nx: 0.43, pose: "sit", scale: 1.03, threshold: 0.72 },
  { nx: 0.63, pose: "recline", scale: 0.95, threshold: 0.74 },
  { nx: 0.52, pose: "toast", scale: 0.99, threshold: 0.76 },
  { nx: 0.74, pose: "sit", scale: 1.01, threshold: 0.78 },
];

export const LondonCanvas = forwardRef<LondonSceneHandle, LondonCanvasProps>(
  function LondonCanvas(
    {
      targetShares,
      tuningRef,
      sensorySafe = false,
      shaderSky = false,
      onAutoLightning,
      onAutoFoghorn,
      onFrameTick,
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
    },
    ref,
  ) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const targetSharesRef = useRef<WeatherShares>(targetShares);
    targetSharesRef.current = targetShares;
    const sensorySafeRef = useRef<boolean>(sensorySafe);
    sensorySafeRef.current = sensorySafe;
    const shaderSkyRef = useRef<boolean>(shaderSky);
    shaderSkyRef.current = shaderSky;

    const callbacksRef = useRef({
      onAutoLightning,
      onAutoFoghorn,
      onFrameTick,
    });
    callbacksRef.current = { onAutoLightning, onAutoFoghorn, onFrameTick };

    const dynRef = useRef({
      w: 1280,
      h: 720,
      dpr: 1,
      smooth: {
        rain: targetShares.rain,
        fog: targetShares.fog,
        sun: targetShares.sun,
      },
      power: { rain: 0.14, fog: 0.14, sun: 0.14 },
      windGust: 0,
      sunPulse: 0,
      sunFriction: 0,
      shakeTilt: 0,
      screenRecoil: 0,
      lightningFlash: 0,
      bigBenPulse: 0,
      foghornPulse: 0,
      nextLightningAt: 0,
      nextFoghornAt: 0,
      pointerDown: false,
      pointerX: 0,
      pointerY: 0,
      pointerFaction: "rain" as Faction,
      localEffects: [] as LocalEffect[],
      ripples: [] as Ripple[],
      skyAnchors: new Map<string, SkyAnchorState>(),
      phenomena: [] as EmergentPhenomenonState[],
      afterglowEmbers: [] as AfterglowEmber[],
      landmarkPulses: [] as LandmarkPulseState[],
      sharedWarmth: 0,
    });

    useImperativeHandle(ref, () => ({
      spawnCastVisual(faction, x, y, weight, isLocal, opts = {}) {
        const d = dynRef.current;
        const W = d.w;
        const H = d.h;
        const cx = x !== null ? x : (0.14 + Math.random() * 0.72) * W;
        const cy = y !== null ? y : (0.18 + Math.random() * 0.46) * H;
        const intensity = opts.intensity ?? Math.min(2.2, Math.max(0.7, weight));
        const scale = (isLocal ? 1.0 : 0.62) * Math.sqrt(intensity);
        const horizonY = H * 0.62;

        if (isLocal) {
          d.screenRecoil = Math.min(1.0, d.screenRecoil + 0.35 * intensity);
        }

        if (faction === "rain") {
          const isShake = typeof opts.shakeDir === "number";
          const count = Math.floor((isLocal ? (isShake ? 34 : 18) : 9) * scale);
          const dirVx = isShake ? (opts.shakeDir ?? 0) * 280 : -55;
          const drops = [];
          for (let i = 0; i < count; i++) {
            drops.push({
              ox: (Math.random() - 0.5) * (isShake ? W * 0.65 : 110 * scale),
              oy: -40 - Math.random() * (isShake ? 200 : 90 * scale),
              vy: 440 + Math.random() * 380,
              vx: dirVx + (Math.random() - 0.5) * 40,
              len: (isShake ? 34 : 20) + Math.random() * 38,
              life: 0,
              maxLife: 0.44 + Math.random() * 0.36,
            });
          }
          d.localEffects.push({
            type: "rain",
            x: cx,
            y: cy,
            drops,
            age: 0,
            maxAge: 0.88,
            isLocal,
            isShake,
          });
          const ripCount = isShake ? 4 : 1;
          for (let r = 0; r < ripCount; r++) {
            const ry =
              cy > horizonY
                ? cy
                : horizonY + 18 + Math.random() * Math.max(20, H - horizonY - 40);
            d.ripples.push({
              x: cx + (Math.random() - 0.5) * (isShake ? W * 0.45 : 24),
              y: ry,
              r: 2,
              maxR: (34 + Math.random() * 32) * scale,
              alpha: (isLocal ? 0.85 : 0.45) * scale,
              thick: isLocal ? 1.4 : 0.9,
            });
          }
        } else if (faction === "fog") {
          const fromBottom = Boolean(opts.fromBottomBreath);
          d.windGust = Math.min(
            1.5,
            d.windGust + (fromBottom ? 0.85 : isLocal ? 0.55 : 0.2) * scale,
          );
          d.localEffects.push({
            type: "fog",
            x: cx,
            y: fromBottom ? H - 10 : cy,
            vx: fromBottom
              ? (Math.random() - 0.5) * 90 + 45
              : (70 + Math.random() * 55) * (Math.random() < 0.85 ? 1 : -1),
            vy: fromBottom
              ? -(165 + Math.random() * 85)
              : (Math.random() - 0.5) * 12,
            r: (fromBottom ? 92 : 58) * scale + Math.random() * 44,
            age: 0,
            maxAge: fromBottom ? 3.8 : 3.4,
            scale: scale * (isLocal ? 1.0 : 0.72),
            isLocal,
            fromBottom,
          });
        } else if (faction === "sun") {
          d.sunPulse = Math.min(
            1.4,
            d.sunPulse + (isLocal ? 0.38 : 0.14) * scale,
          );
          const rayCount = isLocal ? 10 : 6;
          const rays = Array.from({ length: rayCount }, (_, i) => ({
            ang: (i / rayCount) * Math.PI * 2 + Math.random() * 0.3,
            len: (52 + Math.random() * 78 + d.sunFriction * 48) * scale,
          }));
          d.localEffects.push({
            type: "sun",
            x: cx,
            y: cy,
            rays,
            rot: Math.random() * Math.PI,
            age: 0,
            maxAge: 1.05,
            scale: scale * (isLocal ? 1.0 : 0.65),
            isLocal,
          });
        }
      },
      upsertSkyAnchor(anchor) {
        const map = dynRef.current.skyAnchors;
        const prev = map.get(anchor.id);
        const incomingPulse = anchor.pulse ?? 0;
        const isPing = Boolean(anchor.ping);
        map.set(anchor.id, {
          id: anchor.id,
          xNorm: anchor.xNorm,
          yNorm: anchor.yNorm,
          hueShift: anchor.hueShift ?? prev?.hueShift ?? 0,
          faction: anchor.faction ?? prev?.faction ?? "sun",
          pulse: Math.max(prev?.pulse ?? 0, incomingPulse, isPing ? 0.95 : 0),
          callWaveAge:
            incomingPulse > 0.25 ? 0.001 : (prev?.callWaveAge ?? 0),
          pingBeaconAge: isPing ? 0.001 : (prev?.pingBeaconAge ?? 0),
          // Newly born lights rise gently from the River Thames horizon
          birthAge: prev ? prev.birthAge : anchor.isCompanion ? 0.72 : 0.001,
          isSelf: anchor.isSelf ?? prev?.isSelf ?? false,
          isCompanion: anchor.isCompanion ?? prev?.isCompanion ?? false,
          lastSeenAt: performance.now(),
        });
      },
      removeSkyAnchor(id) {
        dynRef.current.skyAnchors.delete(id);
      },
      spawnPhenomenon(from, to, kind) {
        const d = dynRef.current;
        if (d.phenomena.length > 14) d.phenomena.shift();
        const dist = Math.hypot(to.xNorm - from.xNorm, to.yNorm - from.yNorm);
        const mx = (from.xNorm + to.xNorm) * 0.5;
        const my = Math.min(from.yNorm, to.yNorm) - Math.max(0.05, dist * 0.16);

        d.phenomena.push({
          fromX: from.xNorm,
          fromY: from.yNorm,
          toX: to.xNorm,
          toY: to.yNorm,
          fromFaction: from.faction,
          toFaction: to.faction,
          kind,
          age: 0,
          maxAge: 6.0,
          archLift: Math.max(0.06, Math.min(0.18, 0.06 + dist * 0.2)),
          seed: Math.random() * 100,
        });

        // Release gentle lingering afterglow embers as collective memory
        for (let e = 0; e < 10; e++) {
          if (d.afterglowEmbers.length > 65) d.afterglowEmbers.shift();
          d.afterglowEmbers.push({
            x: mx + (Math.random() - 0.5) * 0.24,
            y: Math.max(0.12, my + (Math.random() - 0.5) * 0.14),
            vx: (Math.random() - 0.5) * 0.012,
            vy: -0.004 - Math.random() * 0.009,
            size: 1.6 + Math.random() * 2.4,
            age: 0,
            maxAge: 9 + Math.random() * 7,
            hueOff: kind === "sunshower_prism" ? (e - 5) * 8 : (Math.random() - 0.5) * 14,
            phase: Math.random() * Math.PI * 2,
          });
        }

        d.sharedWarmth = Math.min(1, d.sharedWarmth + 0.34);
        d.sunPulse = Math.min(1.4, d.sunPulse + 0.22);
      },
      spawnLandmarkPulse(instrument, xNorm, yNorm) {
        const d = dynRef.current;
        if (d.landmarkPulses.length > 6) d.landmarkPulses.shift();
        d.landmarkPulses.push({
          instrument,
          xNorm,
          yNorm,
          age: 0,
          maxAge: 3.8,
        });
        if (instrument === "big_ben") {
          d.bigBenPulse = 1.0;
        } else {
          d.foghornPulse = 1.0;
        }
        d.sharedWarmth = Math.min(1, d.sharedWarmth + 0.25);
      },
      triggerLightning() {
        dynRef.current.lightningFlash = sensorySafeRef.current ? 0.08 : 1.0;
      },
      triggerFoghornPulse() {
        dynRef.current.foghornPulse = 1.0;
      },
      triggerBigBenPulse() {
        dynRef.current.bigBenPulse = 1.0;
      },
      triggerSunSurge() {
        dynRef.current.sunPulse = 1.4;
        dynRef.current.screenRecoil = Math.min(1.0, dynRef.current.screenRecoil + 0.55);
      },
      addSunFriction(delta: number) {
        dynRef.current.sunFriction = Math.min(
          1.0,
          dynRef.current.sunFriction + delta,
        );
        return dynRef.current.sunFriction;
      },
      getSunFriction() {
        return dynRef.current.sunFriction;
      },
      setShakeTilt(tilt: number) {
        dynRef.current.shakeTilt = tilt;
      },
      setPointerState(down, x, y, faction) {
        dynRef.current.pointerDown = down;
        dynRef.current.pointerX = x;
        dynRef.current.pointerY = y;
        dynRef.current.pointerFaction = faction;
      },
      getPower() {
        return dynRef.current.power;
      },
      getSmoothShares() {
        return dynRef.current.smooth;
      },
      getDimensions() {
        return { width: dynRef.current.w, height: dynRef.current.h };
      },
    }));

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      // Optional real-time WebGL GLSL fluid atmosphere renderer (Ensemble Route B only; untouched on /)
      const glslAtmosphere = shaderSkyRef.current
        ? new GlslAtmosphereRenderer()
        : null;
      const smoothShader = {
        prism: 0,
        rays: 0,
        mistDuet: 0,
        unison: 0,
        bigBen: 0,
        foghorn: 0,
        focusX: 0.5,
        focusY: 0.34,
      };

      // Exact 160x160 amber film grain texture from reference prototype
      const grainCanvas = document.createElement("canvas");
      grainCanvas.width = 160;
      grainCanvas.height = 160;
      const gCtx = grainCanvas.getContext("2d");
      if (gCtx) {
        const gImg = gCtx.createImageData(160, 160);
        for (let i = 0; i < gImg.data.length; i += 4) {
          const v = Math.random();
          gImg.data[i] = 255;
          gImg.data[i + 1] = 175 + Math.floor(v * 45);
          gImg.data[i + 2] = 55;
          gImg.data[i + 3] = Math.floor(v * 95);
        }
        gCtx.putImageData(gImg, 0, 0);
      }

      // Offscreen skylineCanvas for 36-strip Thames reflection
      const skylineCanvas = document.createElement("canvas");
      const skyCtx = skylineCanvas.getContext("2d");
      if (!skyCtx) return;

      const resize = () => {
        const W = window.innerWidth;
        const H = window.innerHeight;
        const DPR = Math.min(window.devicePixelRatio || 1, 2);
        dynRef.current.w = W;
        dynRef.current.h = H;
        dynRef.current.dpr = DPR;
        canvas.width = Math.floor(W * DPR);
        canvas.height = Math.floor(H * DPR);
        canvas.style.width = `${W}px`;
        canvas.style.height = `${H}px`;
        skylineCanvas.width = Math.floor(W * DPR);
        skylineCanvas.height = Math.floor(H * DPR);
      };
      window.addEventListener("resize", resize);
      resize();

      const raindrops: RainDrop[] = Array.from({ length: 240 }, () => ({
        x: Math.random(),
        y: Math.random(),
        speed: 0.55 + Math.random() * 0.75,
        len: 0.65 + Math.random() * 0.9,
        alpha: 0.25 + Math.random() * 0.65,
        targetRiverY: 0.64 + Math.random() * 0.34,
      }));

      const fogBanks: FogBank[] = Array.from({ length: 14 }, (_, i) => ({
        x: Math.random() * 1.4 - 0.2,
        y: 0.16 + (i / 14) * 0.58,
        rx: 0.24 + Math.random() * 0.26,
        ry: 0.06 + Math.random() * 0.09,
        speed: (0.008 + Math.random() * 0.016) * (i % 2 === 0 ? 1 : -0.6),
        alpha: 0.08 + Math.random() * 0.14,
        phase: Math.random() * Math.PI * 2,
      }));

      // Escalating living worlds (1:1 from reference prototype)
      const living = {
        duckFamilies: [
          { x: 0.14, dir: 1, laneY: 0.42, speed: 0.022, scale: 1.05, babies: 3, threshold: 0.18, seed: 0.4 },
          { x: 0.82, dir: -1, laneY: 0.28, speed: 0.017, scale: 0.8, babies: 2, threshold: 0.28, seed: 1.7 },
          { x: 0.42, dir: 1, laneY: 0.56, speed: 0.026, scale: 1.24, babies: 4, threshold: 0.38, seed: 2.9 },
          { x: 0.66, dir: -1, laneY: 0.35, speed: 0.019, scale: 0.92, babies: 3, threshold: 0.48, seed: 4.1 },
          { x: 0.04, dir: 1, laneY: 0.68, speed: 0.03, scale: 1.38, babies: 4, threshold: 0.58, seed: 5.2 },
          { x: 0.92, dir: -1, laneY: 0.22, speed: 0.015, scale: 0.7, babies: 3, threshold: 0.68, seed: 6.4 },
          { x: 0.28, dir: 1, laneY: 0.49, speed: 0.024, scale: 1.12, babies: 5, threshold: 0.76, seed: 7.8 },
        ],
        umbrellaWalkers: [
          { x: 0.25, dir: 1, speed: 0.022, threshold: 0.26, flipSeed: 1.2 },
          { x: 0.72, dir: -1, speed: 0.025, threshold: 0.42, flipSeed: 3.6 },
          { x: 0.48, dir: 1, speed: 0.02, threshold: 0.56, flipSeed: 5.9 },
          { x: 0.6, dir: -1, speed: 0.027, threshold: 0.7, flipSeed: 8.1 },
        ],
        busX: 0.1,
        fogBoats: [
          { x: 0.84, dir: -1, laneY: 0.16, speed: 0.015, scale: 1.0, kind: "clipper" as const, threshold: 0.18, sweepPhase: 0.0 },
          { x: 0.18, dir: 1, laneY: 0.27, speed: 0.012, scale: 1.18, kind: "barge" as const, threshold: 0.29, sweepPhase: 1.8 },
          { x: 0.62, dir: -1, laneY: 0.1, speed: 0.018, scale: 0.78, kind: "clipper" as const, threshold: 0.4, sweepPhase: 3.1 },
          { x: 0.36, dir: 1, laneY: 0.4, speed: 0.011, scale: 1.38, kind: "barge" as const, threshold: 0.52, sweepPhase: 4.4 },
          { x: 0.94, dir: -1, laneY: 0.22, speed: 0.014, scale: 0.94, kind: "clipper" as const, threshold: 0.64, sweepPhase: 5.7 },
          { x: 0.06, dir: 1, laneY: 0.52, speed: 0.01, scale: 1.55, kind: "barge" as const, threshold: 0.74, sweepPhase: 2.5 },
        ],
        birdFlocks: [
          {
            x: 0.22,
            y: 0.35,
            dir: 1,
            speed: 0.052,
            threshold: 0.18,
            birds: Array.from({ length: 7 }, (_, i) => ({
              ox: (i - 3) * 17,
              oy: Math.abs(i - 3) * 6 + ((i % 2) * 5 - 2),
              phase: i * 0.9,
              size: 4.8 + (i % 3) * 1.1,
            })),
          },
          {
            x: 0.78,
            y: 0.27,
            dir: -1,
            speed: 0.044,
            threshold: 0.4,
            birds: Array.from({ length: 7 }, (_, i) => ({
              ox: (i - 3) * 15,
              oy: Math.abs(i - 3) * 5 - (i % 2) * 4,
              phase: i * 1.1 + 2,
              size: 4.0 + (i % 3) * 0.9,
            })),
          },
          {
            x: 0.45,
            y: 0.42,
            dir: 1,
            speed: 0.06,
            threshold: 0.62,
            birds: Array.from({ length: 8 }, (_, i) => ({
              ox: (i - 3.5) * 14,
              oy: Math.abs(i - 3.5) * 5,
              phase: i * 0.7 + 4,
              size: 5.4 + (i % 2) * 1.2,
            })),
          },
        ],
        sunVessels: [
          { x: 0.2, dir: 1, laneY: 0.26, speed: 0.026, scale: 0.95, kind: "scull" as const, threshold: 0.28, seed: 0.6 },
          { x: 0.76, dir: -1, laneY: 0.42, speed: 0.016, scale: 1.15, kind: "sail" as const, threshold: 0.48, seed: 2.1 },
          { x: 0.44, dir: 1, laneY: 0.56, speed: 0.03, scale: 1.25, kind: "scull" as const, threshold: 0.66, seed: 3.9 },
        ],
      };

      const drawLondonSkyline = (
        c: CanvasRenderingContext2D,
        w: number,
        h: number,
        horizonY: number,
        time: number,
        fogP: number,
        sunP: number,
        lightning: number,
      ) => {
        const DPR = dynRef.current.dpr;
        const TUNING = tuningRef.current;

        c.save();
        c.scale(DPR, DPR);
        c.clearRect(0, 0, w, h);

        const hue = TUNING.visual.sodiumHue;
        const veil =
          Math.min(0.86, fogP * 0.92 * TUNING.visual.fogDensity) *
          (1 - lightning * 0.65);
        const rCol = Math.round(6 + veil * 136);
        const gCol = Math.round(3 + veil * 74);
        const bCol = Math.round(1 + veil * 14);
        const silhouetteFill = `rgb(${rCol},${gCol},${bCol})`;

        const S = Math.max(0.55, Math.min(1.35, w / 1180));
        c.fillStyle = silhouetteFill;
        c.strokeStyle = silhouetteFill;

        const rimGlow = Math.max(
          sunP > 0.35 ? (sunP - 0.35) * 1.15 : 0,
          lightning * 1.2,
        );
        if (rimGlow > 0.05 && fogP < 0.72) {
          c.shadowColor = `hsla(${hue + 10}, 100%, 72%, ${Math.min(0.75, rimGlow * 0.65).toFixed(3)})`;
          c.shadowBlur = 10 + rimGlow * 18;
        }

        c.beginPath();
        c.moveTo(0, horizonY + 2);
        const blocks: Array<[number, number]> = [
          [0.0, 20],
          [0.04, 24],
          [0.06, 18],
          [0.08, 30],
          [0.21, 22],
          [0.24, 15],
          [0.35, 19],
          [0.4, 26],
          [0.46, 32],
          [0.51, 22],
          [0.66, 28],
          [0.7, 42],
          [0.78, 34],
          [0.89, 28],
          [0.95, 22],
          [1.0, 18],
        ];
        for (let i = 0; i < blocks.length - 1; i++) {
          c.lineTo(blocks[i][0] * w, horizonY - blocks[i][1] * S);
          c.lineTo(blocks[i + 1][0] * w, horizonY - blocks[i][1] * S);
        }
        c.lineTo(w, horizonY + 2);
        c.closePath();
        c.fill();

        // Big Ben & Parliament
        const bbX = w * 0.145;
        c.fillRect(bbX - 92 * S, horizonY - 46 * S, 84 * S, 48 * S);
        c.fillRect(bbX - 104 * S, horizonY - 94 * S, 24 * S, 96 * S);
        for (let i = 0; i < 6; i++) {
          c.fillRect(
            bbX - 88 * S + i * 14 * S,
            horizonY - 56 * S,
            3 * S,
            12 * S,
          );
        }
        c.beginPath();
        c.moveTo(bbX - 56 * S, horizonY - 46 * S);
        c.lineTo(bbX - 51 * S, horizonY - 82 * S);
        c.lineTo(bbX - 46 * S, horizonY - 46 * S);
        c.fill();

        const tw = 22 * S;
        const th = 138 * S;
        c.fillRect(bbX - tw / 2, horizonY - th, tw, th + 2);
        c.fillRect(bbX - tw * 0.64, horizonY - th - 20 * S, tw * 1.28, 22 * S);
        c.beginPath();
        c.moveTo(bbX - tw * 0.56, horizonY - th - 20 * S);
        c.lineTo(bbX - tw * 0.25, horizonY - th - 48 * S);
        c.lineTo(bbX, horizonY - th - 72 * S);
        c.lineTo(bbX + tw * 0.25, horizonY - th - 48 * S);
        c.lineTo(bbX + tw * 0.56, horizonY - th - 20 * S);
        c.closePath();
        c.fill();

        c.save();
        c.shadowBlur = 12 + sunP * 14;
        c.shadowColor = `rgba(255, 198, 72, ${(0.88 * (1 - veil * 0.6)).toFixed(3)})`;
        c.fillStyle = `rgba(255, 224, 134, ${(0.92 * (1 - veil * 0.6)).toFixed(3)})`;
        c.beginPath();
        c.arc(
          bbX,
          horizonY - th - 9 * S,
          (5.2 + sunP * 0.8) * S,
          0,
          Math.PI * 2,
        );
        c.fill();
        c.restore();

        // London Eye (24 spokes + capsules, slowly rotating)
        const eyeX = w * 0.305;
        const eyeR = 64 * S;
        const eyeY = horizonY - eyeR - 14 * S;
        c.save();
        c.strokeStyle = silhouetteFill;
        c.fillStyle = silhouetteFill;
        c.lineWidth = 3.2 * S;
        c.beginPath();
        c.arc(eyeX, eyeY, eyeR, 0, Math.PI * 2);
        c.stroke();
        c.lineWidth = 1.4 * S;
        c.beginPath();
        c.arc(eyeX, eyeY, eyeR * 0.91, 0, Math.PI * 2);
        c.stroke();
        const eyeAngle = time * (0.035 + sunP * 0.015);
        c.lineWidth = 0.9 * S;
        for (let i = 0; i < 24; i++) {
          const a = eyeAngle + (i / 24) * Math.PI * 2;
          const px = eyeX + Math.cos(a) * eyeR;
          const py = eyeY + Math.sin(a) * eyeR;
          c.beginPath();
          c.moveTo(eyeX, eyeY);
          c.lineTo(px, py);
          c.stroke();
          c.beginPath();
          c.ellipse(
            px,
            py,
            3.2 * S,
            2.0 * S,
            a + Math.PI / 2,
            0,
            Math.PI * 2,
          );
          c.fill();
        }
        c.beginPath();
        c.arc(eyeX, eyeY, 5.5 * S, 0, Math.PI * 2);
        c.fill();
        c.lineWidth = 4.2 * S;
        c.beginPath();
        c.moveTo(eyeX, eyeY);
        c.lineTo(eyeX - 34 * S, horizonY + 2);
        c.moveTo(eyeX, eyeY);
        c.lineTo(eyeX + 18 * S, horizonY + 2);
        c.stroke();
        c.restore();

        // Tate Modern Chimney
        const tmX = w * 0.448;
        c.fillRect(tmX - 42 * S, horizonY - 40 * S, 84 * S, 42 * S);
        c.fillRect(tmX - 7 * S, horizonY - 96 * S, 14 * S, 96 * S);

        // St Paul's Cathedral
        const spX = w * 0.575;
        c.fillRect(spX - 74 * S, horizonY - 48 * S, 148 * S, 50 * S);
        for (const side of [-1, 1]) {
          const tx = spX - 58 * S + side * 12 * S;
          c.fillRect(tx - 6 * S, horizonY - 82 * S, 12 * S, 36 * S);
          c.beginPath();
          c.moveTo(tx - 5 * S, horizonY - 82 * S);
          c.lineTo(tx, horizonY - 96 * S);
          c.lineTo(tx + 5 * S, horizonY - 82 * S);
          c.fill();
        }
        c.fillRect(spX - 30 * S, horizonY - 76 * S, 60 * S, 30 * S);
        c.beginPath();
        c.arc(spX, horizonY - 74 * S, 31 * S, Math.PI, 0, false);
        c.closePath();
        c.fill();
        c.fillRect(spX - 7 * S, horizonY - 122 * S, 14 * S, 20 * S);
        c.beginPath();
        c.arc(spX, horizonY - 122 * S, 7 * S, Math.PI, 0, false);
        c.fill();
        c.fillRect(spX - 1.5 * S, horizonY - 138 * S, 3 * S, 16 * S);
        c.fillRect(spX - 5 * S, horizonY - 133 * S, 10 * S, 2.5 * S);

        // The Gherkin (Bezier) + flanking City towers
        const ghX = w * 0.74;
        const ghH = 162 * S;
        const ghW = 24 * S;
        c.beginPath();
        c.moveTo(ghX - ghW * 0.68, horizonY + 2);
        c.bezierCurveTo(
          ghX - ghW * 1.15,
          horizonY - ghH * 0.42,
          ghX - ghW * 0.95,
          horizonY - ghH * 0.88,
          ghX,
          horizonY - ghH,
        );
        c.bezierCurveTo(
          ghX + ghW * 0.95,
          horizonY - ghH * 0.88,
          ghX + ghW * 1.15,
          horizonY - ghH * 0.42,
          ghX + ghW * 0.68,
          horizonY + 2,
        );
        c.closePath();
        c.fill();
        c.fillRect(ghX - 54 * S, horizonY - 88 * S, 26 * S, 90 * S);
        c.fillRect(ghX + 26 * S, horizonY - 104 * S, 22 * S, 106 * S);

        // The Shard + blinking aviation beacon
        const shX = w * 0.855;
        const shH = 238 * S;
        const shBase = 34 * S;
        c.beginPath();
        c.moveTo(shX - shBase, horizonY + 2);
        c.lineTo(shX - shBase * 0.24, horizonY - shH * 0.86);
        c.lineTo(shX - shBase * 0.14, horizonY - shH * 0.78);
        c.lineTo(shX - shBase * 0.05, horizonY - shH);
        c.lineTo(shX + shBase * 0.06, horizonY - shH * 0.88);
        c.lineTo(shX + shBase * 0.13, horizonY - shH * 0.94);
        c.lineTo(shX + shBase * 0.22, horizonY - shH * 0.74);
        c.lineTo(shX + shBase * 0.92, horizonY + 2);
        c.closePath();
        c.fill();

        if (veil < 0.76) {
          const blink = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(time * 2.8));
          c.fillStyle = `rgba(255, 196, 80, ${(blink * (1 - veil)).toFixed(3)})`;
          c.beginPath();
          c.arc(shX - shBase * 0.05, horizonY - shH - 2, 2.2 * S, 0, Math.PI * 2);
          c.fill();
        }
        c.restore();
      };

      const drawSkylineReflection = (
        c: CanvasRenderingContext2D,
        w: number,
        h: number,
        horizonY: number,
        time: number,
        fogP: number,
        rainP: number,
      ) => {
        const DPR = dynRef.current.dpr;
        const TUNING = tuningRef.current;
        const refAlpha =
          TUNING.visual.skylineReflection * Math.max(0.18, 1 - fogP * 0.65);
        if (refAlpha <= 0.02) return;
        const riverH = h - horizonY;
        const maxRefH = Math.min(riverH * 0.74, 240);
        const strips = 36;
        const stripH = maxRefH / strips;

        c.save();
        for (let i = 0; i < strips; i++) {
          const frac = i / strips;
          const srcYCss = horizonY - (i + 1) * stripH * 1.05;
          if (srcYCss < 0) break;
          const dstY = horizonY + 2 + i * stripH;
          const chop = 1 + rainP * 1.4;
          const waveX =
            (Math.sin(time * 2.1 + frac * 18) * (1.8 + frac * 7.5) +
              Math.cos(time * 1.3 - frac * 9) * (1.0 + frac * 4.0)) *
            chop;
          c.globalAlpha = refAlpha * (1 - frac) * (1 - frac * 0.35);
          c.drawImage(
            skylineCanvas,
            0,
            Math.floor(srcYCss * DPR),
            skylineCanvas.width,
            Math.max(1, Math.ceil(stripH * 1.08 * DPR)),
            waveX,
            dstY,
            w,
            stripH + 0.8,
          );
        }
        c.restore();
      };

      const drawEmbankmentLamps = (
        c: CanvasRenderingContext2D,
        w: number,
        horizonY: number,
        fogP: number,
        sunP: number,
        time: number,
      ) => {
        const TUNING = tuningRef.current;
        const S = Math.max(0.65, Math.min(1.25, w / 1200));
        const hue = TUNING.visual.sodiumHue;
        const lampY = horizonY + 4;
        c.fillStyle = "#070300";
        c.fillRect(0, horizonY - 2, w, 7);

        LAMP_POSITIONS.forEach((nx, i) => {
          const lx = nx * w;
          const postH = 26 * S;
          const globeY = lampY - postH;
          c.strokeStyle = "#050200";
          c.lineWidth = 2.2 * S;
          c.beginPath();
          c.moveTo(lx, lampY + 4);
          c.lineTo(lx, globeY);
          c.stroke();
          c.lineWidth = 1.4 * S;
          c.beginPath();
          c.moveTo(lx - 4.5 * S, globeY + 5 * S);
          c.lineTo(lx + 4.5 * S, globeY + 5 * S);
          c.stroke();

          const flicker = 0.96 + 0.04 * Math.sin(time * 7.3 + i * 2.1);
          const haloR =
            (22 + fogP * 78 + sunP * 8) *
            S *
            TUNING.visual.lampHaloScale *
            flicker;
          const haloGrad = c.createRadialGradient(
            lx,
            globeY,
            1,
            lx,
            globeY,
            haloR,
          );
          haloGrad.addColorStop(
            0,
            `hsla(${hue + 8}, 100%, 84%, ${Math.min(0.95, 0.42 + fogP * 0.44)})`,
          );
          haloGrad.addColorStop(
            0.22,
            `hsla(${hue}, 100%, 58%, ${(0.28 + fogP * 0.34).toFixed(3)})`,
          );
          haloGrad.addColorStop(
            0.62,
            `hsla(${hue - 4}, 95%, 42%, ${(0.08 + fogP * 0.16).toFixed(3)})`,
          );
          haloGrad.addColorStop(1, `hsla(${hue - 6}, 90%, 30%, 0)`);

          c.save();
          c.globalCompositeOperation = "screen";
          c.fillStyle = haloGrad;
          c.beginPath();
          c.arc(lx, globeY, haloR, 0, Math.PI * 2);
          c.fill();
          c.restore();

          c.fillStyle = "#fff1c2";
          c.beginPath();
          c.arc(lx, globeY, 2.4 * S, 0, Math.PI * 2);
          c.fill();

          const refHeight =
            (72 + fogP * 40 + sunP * 25) * S * TUNING.visual.riverShimmer;
          c.save();
          c.globalCompositeOperation = "screen";
          for (let s = 0; s < 16; s++) {
            const frac = s / 16;
            const ry = horizonY + 8 + frac * refHeight;
            const sway = Math.sin(time * 2.4 + frac * 11 + i) * (3 + frac * 9);
            const rw = (3.5 + frac * (7 + fogP * 12)) * S;
            c.fillStyle = `hsla(${hue + 4}, 100%, 64%, ${((1 - frac) * (0.28 + fogP * 0.16)).toFixed(3)})`;
            c.fillRect(lx + sway - rw * 0.5, ry, rw, 2.2);
          }
          c.restore();
        });
      };

      const drawForegroundTrees = (
        c: CanvasRenderingContext2D,
        w: number,
        h: number,
        time: number,
        rainP: number,
        fogP: number,
      ) => {
        const d = dynRef.current;
        const S = Math.max(0.62, Math.min(1.2, w / 1180));
        const baseWind =
          0.015 + rainP * 0.04 + fogP * 0.025 + d.windGust * 0.12;
        c.save();
        c.fillStyle = "#040200";
        c.strokeStyle = "#040200";
        c.fillRect(0, h - 10 * S, w, 14 * S);
        for (const tr of TREES) {
          const bx = tr.nx * w;
          const by = h + 8;
          const th = tr.h * S;
          const sway =
            Math.sin(time * (1.35 + d.windGust * 2.5) + tr.seed) *
            baseWind *
            th;
          c.lineWidth = 7.5 * S;
          c.lineCap = "round";
          c.beginPath();
          c.moveTo(bx, by);
          c.quadraticCurveTo(
            bx + sway * 0.4,
            by - th * 0.48,
            bx + sway,
            by - th * 0.78,
          );
          c.stroke();
          const topX = bx + sway;
          const topY = by - th * 0.76;
          c.lineWidth = 3.2 * S;
          for (let b = -2; b <= 2; b++) {
            const ang = -Math.PI / 2 + b * 0.42 + sway * 0.004;
            const bl = tr.spread * S * (0.58 + 0.25 * Math.cos(b));
            c.beginPath();
            c.moveTo(topX, topY + 12 * S);
            c.lineTo(topX + Math.cos(ang) * bl, topY + Math.sin(ang) * bl);
            c.stroke();
          }
          for (let l = 0; l < 7; l++) {
            const a = (l / 7) * Math.PI * 2 + tr.seed;
            const dist = tr.spread * S * (0.36 + (0.34 * ((l * 37) % 10)) / 10);
            const lx = topX + Math.cos(a) * dist + sway * 0.22;
            const ly = topY + Math.sin(a) * dist * 0.62 - 6 * S;
            const lr =
              tr.spread * S * (0.34 + 0.16 * Math.sin(l * 2.1 + tr.seed));
            c.beginPath();
            c.arc(lx, ly, lr, 0, Math.PI * 2);
            c.fill();
          }
        }
        c.restore();
      };

      const drawThamesDucks = (
        c: CanvasRenderingContext2D,
        w: number,
        h: number,
        horizonY: number,
        t: number,
        dt: number,
        rainShare: number,
      ) => {
        if (rainShare < 0.16) return;
        const S = Math.max(0.72, Math.min(1.25, w / 1180));
        const hue = tuningRef.current.visual.sodiumHue;
        const riverH = h - horizonY;

        // A. Far-bank London Double-Decker Bus crawling slowly through the rain (> 38%)
        const busVis = Math.max(0, Math.min(1, (rainShare - 0.36) / 0.18));
        if (busVis > 0.01) {
          const busSpeed = 0.022 * (1 - Math.min(0.65, rainShare * 0.7));
          living.busX = (living.busX + dt * busSpeed) % 1.16;
          const bx = (living.busX - 0.08) * w;
          const by = horizonY - 2;
          const bw = 38 * S;
          const bh = 18 * S;
          c.save();
          c.globalAlpha = busVis * 0.92;
          c.fillStyle = "#060300";
          c.fillRect(bx, by - bh, bw, bh);
          c.fillStyle = `hsla(${hue + 10}, 100%, 76%, ${(0.88 * busVis).toFixed(3)})`;
          for (let r = 0; r < 2; r++) {
            for (let col = 0; col < 5; col++) {
              c.fillRect(
                bx + 3 * S + col * 6.8 * S,
                by - bh + (2.5 + r * 7.2) * S,
                4.6 * S,
                4.4 * S,
              );
            }
          }
          c.globalCompositeOperation = "screen";
          const hg = c.createRadialGradient(
            bx + bw,
            by - 4 * S,
            1,
            bx + bw,
            by - 4 * S,
            46 * S,
          );
          hg.addColorStop(
            0,
            `hsla(${hue + 14}, 100%, 88%, ${(0.55 * busVis).toFixed(3)})`,
          );
          hg.addColorStop(1, `hsla(${hue}, 100%, 50%, 0)`);
          c.fillStyle = hg;
          c.beginPath();
          c.moveTo(bx + bw, by - 4 * S);
          c.arc(bx + bw, by - 4 * S, 46 * S, -0.25, 0.25);
          c.closePath();
          c.fill();
          c.restore();
        }

        // B. Escalating Duck Fleet (7 families = ~28 ducks & ducklings)
        c.save();
        for (const fam of living.duckFamilies) {
          const vis = Math.max(0, Math.min(1, (rainShare - fam.threshold) / 0.14));
          if (vis <= 0.01) continue;

          fam.x += dt * fam.speed * fam.dir;
          if (fam.x > 1.12) {
            fam.x = 1.12;
            fam.dir = -1;
          }
          if (fam.x < -0.12) {
            fam.x = -0.12;
            fam.dir = 1;
          }

          const baseX = fam.x * w;
          const baseY = horizonY + riverH * fam.laneY;
          const dir = fam.dir;
          const fScale = fam.scale * S;

          const activeBabies = Math.round(
            fam.babies *
              Math.max(
                0,
                Math.min(1, (rainShare - fam.threshold - 0.04) / 0.24),
              ),
          );
          const parade = [{ off: 0, sc: 1.0 }];
          for (let b = 0; b < activeBabies; b++) {
            parade.push({
              off: -(21 + b * 13) * fScale,
              sc: Math.max(0.42, 0.56 - b * 0.03),
            });
          }

          for (let i = 0; i < parade.length; i++) {
            const p = parade[i];
            const dx = baseX + p.off * dir;
            const bob = Math.sin(t * 3.8 + fam.seed - i * 1.1) * 1.6;
            const dy = baseY + bob + i * 1.1;
            const sc = p.sc * fScale;

            c.save();
            c.globalCompositeOperation = "screen";
            c.strokeStyle = `hsla(${hue + 10}, 100%, 78%, ${(vis * (i === 0 ? 0.52 : 0.34)).toFixed(3)})`;
            c.lineWidth = i === 0 ? 1.3 : 0.8;
            const wakeLen = (i === 0 ? 44 : 18) * sc;
            c.beginPath();
            c.moveTo(dx - dir * 5 * sc, dy + 2 * sc);
            c.lineTo(dx - dir * (5 * sc + wakeLen), dy - 4.5 * sc);
            c.moveTo(dx - dir * 5 * sc, dy + 2 * sc);
            c.lineTo(dx - dir * (5 * sc + wakeLen), dy + 7 * sc);
            c.stroke();
            c.restore();

            c.save();
            c.globalAlpha = vis * 0.96;
            c.translate(dx, dy);
            c.scale(dir * sc, sc);
            c.fillStyle = "#050200";
            c.beginPath();
            c.ellipse(0, 0, 10, 4.6, 0, 0, Math.PI * 2);
            c.fill();
            c.beginPath();
            c.moveTo(-7, 0);
            c.lineTo(-13.5, -5);
            c.lineTo(-5.5, -2.5);
            c.closePath();
            c.fill();
            c.beginPath();
            c.arc(6.8, -6.8, 3.5, 0, Math.PI * 2);
            c.fill();
            c.lineWidth = 3.1;
            c.strokeStyle = "#050200";
            c.beginPath();
            c.moveTo(5.2, -1);
            c.quadraticCurveTo(6.4, -4, 6.4, -6.2);
            c.stroke();
            c.beginPath();
            c.moveTo(9.4, -7.5);
            c.lineTo(13.8, -6.4);
            c.lineTo(9.2, -5.3);
            c.closePath();
            c.fill();
            c.restore();
          }
        }
        c.restore();
      };

      const drawRainUmbrellaWalkers = (
        c: CanvasRenderingContext2D,
        w: number,
        h: number,
        t: number,
        dt: number,
        rainShare: number,
      ) => {
        if (rainShare < 0.24) return;
        const d = dynRef.current;
        const S = Math.max(0.75, Math.min(1.22, w / 1180));
        const wallY = h - 10 * S;

        c.save();
        c.fillStyle = "#040200";
        c.strokeStyle = "#040200";
        c.lineCap = "round";

        for (const wk of living.umbrellaWalkers) {
          const vis = Math.max(0, Math.min(1, (rainShare - wk.threshold) / 0.14));
          if (vis <= 0.01) continue;

          wk.x += dt * wk.speed * wk.dir * (1 + rainShare * 0.45);
          if (wk.x > 0.84) {
            wk.x = 0.84;
            wk.dir = -1;
          }
          if (wk.x < 0.16) {
            wk.x = 0.16;
            wk.dir = 1;
          }

          const x = wk.x * w;
          const stride = Math.sin(t * 7.5 + wk.flipSeed) * 4.5 * S;
          const gustFlip =
            (rainShare > 0.48 && Math.sin(t * 1.15 + wk.flipSeed) > 0.72) ||
            d.windGust > 0.55 ||
            Math.abs(d.shakeTilt) > 0.35;

          c.save();
          c.globalAlpha = vis * 0.95;
          c.translate(x, wallY);
          c.scale(wk.dir * S, S);

          c.beginPath();
          c.arc(2, -26, 3.2, 0, Math.PI * 2);
          c.fill();
          c.lineWidth = 4.6;
          c.beginPath();
          c.moveTo(1.5, -22);
          c.lineTo(-1, -9);
          c.stroke();

          c.lineWidth = 2.4;
          c.beginPath();
          c.moveTo(-1, -9);
          c.lineTo(-1 + stride / S, 2);
          c.moveTo(-1, -9);
          c.lineTo(-1 - stride / S, 2);
          c.stroke();

          c.lineWidth = 1.6;
          c.beginPath();
          c.moveTo(2, -16);
          c.lineTo(7, -36);
          c.stroke();

          if (gustFlip) {
            c.lineWidth = 2.4;
            c.beginPath();
            c.moveTo(-6, -42);
            c.quadraticCurveTo(3, -34, 7, -34);
            c.quadraticCurveTo(11, -34, 20, -43);
            c.stroke();
          } else {
            c.beginPath();
            c.arc(7, -30, 14, Math.PI * 1.08, Math.PI * 1.92, false);
            c.closePath();
            c.fill();
          }
          c.restore();
        }
        c.restore();
      };

      const drawFogSearchlightBoat = (
        c: CanvasRenderingContext2D,
        w: number,
        h: number,
        horizonY: number,
        t: number,
        dt: number,
        fogShare: number,
      ) => {
        if (fogShare < 0.16) return;
        const d = dynRef.current;
        const S = Math.max(0.7, Math.min(1.25, w / 1180));
        const hue = tuningRef.current.visual.sodiumHue;
        const riverH = h - horizonY;

        for (const boat of living.fogBoats) {
          const vis = Math.max(
            0,
            Math.min(1, (fogShare - boat.threshold) / 0.15),
          );
          if (vis <= 0.01) continue;

          boat.x += dt * boat.speed * boat.dir;
          if (boat.x < -0.18) {
            boat.x = -0.18;
            boat.dir = 1;
          }
          if (boat.x > 1.18) {
            boat.x = 1.18;
            boat.dir = -1;
          }

          const bx = boat.x * w;
          const by =
            horizonY +
            riverH * boat.laneY +
            Math.sin(t * 1.3 + boat.sweepPhase) * 1.4;
          const dir = boat.dir;
          const sc = boat.scale * S;

          c.save();
          c.save();
          c.globalCompositeOperation = "screen";
          const bowX = bx + dir * (boat.kind === "barge" ? 30 : 24) * sc;
          const bowY = by - 8 * sc;
          if (shaderSkyRef.current) {
            // In GLSL Ensemble mode, replace sharp geometric searchlight triangles with a soft warm bow lantern halo
            const lanternR = (24 + fogShare * 18) * sc;
            const lg = c.createRadialGradient(
              bowX,
              bowY,
              1,
              bowX,
              bowY,
              lanternR,
            );
            const la = vis * (0.34 + fogShare * 0.22 + d.foghornPulse * 0.2);
            lg.addColorStop(
              0,
              `hsla(${hue + 14}, 100%, 92%, ${Math.min(0.85, la * 1.4).toFixed(3)})`,
            );
            lg.addColorStop(
              0.42,
              `hsla(${hue + 6}, 95%, 64%, ${(la * 0.5).toFixed(3)})`,
            );
            lg.addColorStop(1, `hsla(${hue}, 90%, 42%, 0)`);
            c.fillStyle = lg;
            c.beginPath();
            c.arc(bowX, bowY, lanternR, 0, Math.PI * 2);
            c.fill();
          } else {
            const beamLen = (155 + fogShare * 115 + d.foghornPulse * 65) * sc;
            const sweep =
              Math.sin(t * 0.72 + boat.sweepPhase) * (0.14 + fogShare * 0.12);
            const grad = c.createRadialGradient(
              bowX,
              bowY,
              2,
              bowX,
              bowY,
              beamLen,
            );
            const beamAlpha =
              vis * (0.26 + fogShare * 0.24 + d.foghornPulse * 0.22);
            grad.addColorStop(
              0,
              `hsla(${hue + 14}, 100%, 90%, ${Math.min(0.85, beamAlpha * 1.5).toFixed(3)})`,
            );
            grad.addColorStop(
              0.45,
              `hsla(${hue + 4}, 100%, 62%, ${(beamAlpha * 0.65).toFixed(3)})`,
            );
            grad.addColorStop(1, `hsla(${hue}, 95%, 42%, 0)`);
            c.fillStyle = grad;
            c.beginPath();
            c.moveTo(bowX, bowY);
            const baseAng = dir > 0 ? sweep - 0.04 : Math.PI + sweep + 0.04;
            const coneHalf = 0.18 + fogShare * 0.09;
            c.arc(bowX, bowY, beamLen, baseAng - coneHalf, baseAng + coneHalf);
            c.closePath();
            c.fill();
          }
          c.restore();

          c.save();
          c.globalAlpha = vis * (0.85 - fogShare * 0.16);
          c.translate(bx, by);
          c.scale(dir * sc, sc);
          c.fillStyle = "#080400";

          if (boat.kind === "barge") {
            c.beginPath();
            c.moveTo(-36, 0);
            c.lineTo(34, 0);
            c.lineTo(39, -7);
            c.lineTo(-32, -7);
            c.closePath();
            c.fill();
            c.fillRect(-24, -15, 42, 8);
            c.fillRect(-16, -21, 14, 6);
            c.fillRect(-10, -31, 1.8, 11);
            c.fillStyle = `hsla(${hue + 12}, 100%, 84%, ${(0.9 * vis).toFixed(3)})`;
            for (let p = -20; p <= 12; p += 6.2) {
              c.fillRect(p, -12.5, 3.6, 2.5);
            }
            c.beginPath();
            c.arc(-9.1, -31, 2.2 + d.foghornPulse * 4.5, 0, Math.PI * 2);
            c.fill();
          } else {
            c.beginPath();
            c.moveTo(-28, 0);
            c.lineTo(26, 0);
            c.lineTo(32, -6);
            c.lineTo(-24, -6);
            c.closePath();
            c.fill();
            c.fillRect(-15, -13, 30, 7);
            c.fillRect(-4, -18, 12, 5);
            c.fillRect(2, -26, 1.5, 9);
            c.fillStyle = `hsla(${hue + 12}, 100%, 84%, ${(0.9 * vis).toFixed(3)})`;
            for (let p = -10; p <= 10; p += 6.5) {
              c.fillRect(p, -10.5, 3.2, 2.2);
            }
            c.beginPath();
            c.arc(2.7, -26, 2.0 + d.foghornPulse * 4.5, 0, Math.PI * 2);
            c.fill();
          }
          c.restore();
          c.restore();
        }
      };

      const drawSunBirdFlock = (
        c: CanvasRenderingContext2D,
        w: number,
        h: number,
        sunY: number,
        t: number,
        dt: number,
        sunShare: number,
      ) => {
        if (sunShare < 0.16) return;
        for (const fl of living.birdFlocks) {
          const vis = Math.max(0, Math.min(1, (sunShare - fl.threshold) / 0.15));
          if (vis <= 0.01) continue;

          fl.x += dt * fl.speed * fl.dir;
          if (fl.dir > 0 && fl.x > 1.18) {
            fl.x = -0.18;
            fl.y = sunY / h + (Math.random() - 0.5) * 0.16;
          }
          if (fl.dir < 0 && fl.x < -0.18) {
            fl.x = 1.18;
            fl.y = sunY / h + (Math.random() - 0.5) * 0.16;
          }

          const cx = fl.x * w;
          const cy = fl.y * h;
          c.save();
          c.strokeStyle = `rgba(6, 3, 0, ${(vis * 0.9).toFixed(3)})`;
          c.lineCap = "round";
          for (const b of fl.birds) {
            const bx = cx + b.ox * fl.dir;
            const by = cy + b.oy + Math.sin(t * 2.4 + b.phase) * 3.5;
            const flap = Math.sin(t * 7.6 + b.phase) * b.size * 0.78;
            c.lineWidth = 1.5;
            c.beginPath();
            c.moveTo(bx - b.size, by - flap);
            c.quadraticCurveTo(bx - b.size * 0.4, by - b.size * 0.45, bx, by);
            c.quadraticCurveTo(
              bx + b.size * 0.4,
              by - b.size * 0.45,
              bx + b.size,
              by - flap,
            );
            c.stroke();
          }
          c.restore();
        }
      };

      const drawSunThamesVessels = (
        c: CanvasRenderingContext2D,
        w: number,
        h: number,
        horizonY: number,
        t: number,
        dt: number,
        sunShare: number,
      ) => {
        if (sunShare < 0.25) return;
        const S = Math.max(0.72, Math.min(1.22, w / 1180));
        const hue = tuningRef.current.visual.sodiumHue;
        const riverH = h - horizonY;

        for (const v of living.sunVessels) {
          const vis = Math.max(0, Math.min(1, (sunShare - v.threshold) / 0.15));
          if (vis <= 0.01) continue;

          v.x += dt * v.speed * v.dir;
          if (v.x > 1.14) {
            v.x = 1.14;
            v.dir = -1;
          }
          if (v.x < -0.14) {
            v.x = -0.14;
            v.dir = 1;
          }

          const vx = v.x * w;
          const vy =
            horizonY + riverH * v.laneY + Math.sin(t * 2.0 + v.seed) * 1.1;
          const sc = v.scale * S;

          c.save();
          c.globalAlpha = vis * 0.92;
          c.translate(vx, vy);
          c.scale(v.dir * sc, sc);
          c.fillStyle = "#050200";
          c.strokeStyle = "#050200";
          c.lineCap = "round";

          if (v.kind === "scull") {
            c.lineWidth = 2.4;
            c.beginPath();
            c.moveTo(-36, 0);
            c.lineTo(36, 0);
            c.stroke();
            const strokeAng = Math.sin(t * 3.4 + v.seed);
            for (let r = -18; r <= 18; r += 12) {
              const lean = strokeAng * 3.2;
              c.beginPath();
              c.arc(r + lean, -9, 2.2, 0, Math.PI * 2);
              c.fill();
              c.lineWidth = 2.6;
              c.beginPath();
              c.moveTo(r + lean, -7);
              c.lineTo(r, -1);
              c.stroke();
              c.lineWidth = 1.0;
              c.beginPath();
              c.moveTo(r + lean, -5);
              c.lineTo(r - 7 - lean * 1.5, 4 + strokeAng * 2);
              c.stroke();
            }
            c.save();
            c.globalCompositeOperation = "screen";
            c.strokeStyle = `hsla(${hue + 14}, 100%, 84%, ${(vis * 0.55).toFixed(3)})`;
            c.lineWidth = 1.1;
            c.beginPath();
            c.moveTo(-40, 2);
            c.lineTo(-70, 2);
            c.stroke();
            c.restore();
          } else {
            c.beginPath();
            c.moveTo(-18, 0);
            c.lineTo(18, 0);
            c.lineTo(14, 4);
            c.lineTo(-14, 4);
            c.closePath();
            c.fill();
            c.beginPath();
            c.moveTo(0, -1);
            c.lineTo(0, -34);
            c.lineTo(-15, -3);
            c.closePath();
            c.fill();
            c.beginPath();
            c.moveTo(2, -1);
            c.lineTo(2, -28);
            c.lineTo(15, -2);
            c.closePath();
            c.fill();
          }
          c.restore();
        }
      };

      const drawEmbankmentSunbathers = (
        c: CanvasRenderingContext2D,
        w: number,
        h: number,
        t: number,
        sunShare: number,
      ) => {
        if (sunShare < 0.18) return;
        const S = Math.max(0.75, Math.min(1.22, w / 1180));
        const wallY = h - 10 * S;

        c.save();
        c.fillStyle = "#040200";
        c.strokeStyle = "#040200";
        c.lineCap = "round";

        for (const p of SUNBATHERS) {
          const vis = Math.max(0, Math.min(1, (sunShare - p.threshold) / 0.12));
          if (vis <= 0.01) continue;

          const x = p.nx * w;
          const sc = p.scale * S;
          c.save();
          c.globalAlpha = vis * 0.94;
          if (p.pose === "sit") {
            c.beginPath();
            c.arc(x, wallY - 20 * sc, 3.1 * sc, 0, Math.PI * 2);
            c.fill();
            c.lineWidth = 4.6 * sc;
            c.beginPath();
            c.moveTo(x - 0.5 * sc, wallY - 16 * sc);
            c.lineTo(x - 1.5 * sc, wallY - 3 * sc);
            c.stroke();
            c.lineWidth = 2.4 * sc;
            c.beginPath();
            c.moveTo(x - 1 * sc, wallY - 4 * sc);
            c.lineTo(x + 5 * sc, wallY - 3 * sc);
            c.lineTo(x + 7 * sc, wallY + 4 * sc);
            c.stroke();
          } else if (p.pose === "toast") {
            const lift = Math.sin(t * 2.2 + p.nx * 18) * 2.0 * sc;
            c.beginPath();
            c.arc(x, wallY - 22 * sc, 3.1 * sc, 0, Math.PI * 2);
            c.fill();
            c.lineWidth = 4.6 * sc;
            c.beginPath();
            c.moveTo(x, wallY - 18 * sc);
            c.lineTo(x, wallY - 3 * sc);
            c.stroke();
            c.lineWidth = 2.0 * sc;
            c.beginPath();
            c.moveTo(x, wallY - 15 * sc);
            c.lineTo(x + 6 * sc, wallY - 23 * sc - lift);
            c.stroke();
            c.fillRect(
              x + 5 * sc,
              wallY - 28 * sc - lift,
              3.2 * sc,
              5.0 * sc,
            );
          } else {
            c.beginPath();
            c.arc(x - 10 * sc, wallY - 8 * sc, 3.0 * sc, 0, Math.PI * 2);
            c.fill();
            c.lineWidth = 4.2 * sc;
            c.beginPath();
            c.moveTo(x - 7 * sc, wallY - 6 * sc);
            c.lineTo(x + 4 * sc, wallY - 3 * sc);
            c.stroke();
            c.lineWidth = 2.4 * sc;
            c.beginPath();
            c.moveTo(x + 4 * sc, wallY - 3 * sc);
            c.lineTo(x + 14 * sc, wallY - 1 * sc);
            c.stroke();
          }
          c.restore();
        }
        c.restore();
      };

      const drawBigBenClockOverlay = (
        c: CanvasRenderingContext2D,
        w: number,
        horizonY: number,
        fogP: number,
      ) => {
        const d = dynRef.current;
        const S = Math.max(0.55, Math.min(1.35, w / 1180));
        const bbX = w * 0.145;
        const clockY = horizonY - 138 * S - 9 * S;
        const pulse = d.bigBenPulse;
        if (fogP < 0.25 && pulse < 0.02) return;

        const hue = tuningRef.current.visual.sodiumHue;
        const r = (14 + fogP * 28 + pulse * 52) * S;
        c.save();
        c.globalCompositeOperation = "screen";
        const g = c.createRadialGradient(bbX, clockY, 1, bbX, clockY, r);
        const a = Math.min(0.95, 0.35 + fogP * 0.42 + pulse * 0.55);
        g.addColorStop(0, `hsla(${hue + 14}, 100%, 92%, ${a.toFixed(3)})`);
        g.addColorStop(
          0.35,
          `hsla(${hue + 4}, 100%, 62%, ${(a * 0.45).toFixed(3)})`,
        );
        g.addColorStop(1, `hsla(${hue}, 95%, 40%, 0)`);
        c.fillStyle = g;
        c.beginPath();
        c.arc(bbX, clockY, r, 0, Math.PI * 2);
        c.fill();
        c.restore();
      };

      const drawFogBanks = (
        c: CanvasRenderingContext2D,
        w: number,
        h: number,
        t: number,
        dt: number,
        intensity: number,
        fromIdx: number,
        toIdx: number,
      ) => {
        if (intensity <= 0.01) return;
        const d = dynRef.current;
        const TUNING = tuningRef.current;
        const hue = TUNING.visual.sodiumHue;
        c.save();
        c.globalCompositeOperation = "screen";
        for (let i = fromIdx; i < toIdx; i++) {
          const b = fogBanks[i];
          b.x += dt * b.speed * (1 + d.windGust * 3.5);
          if (b.x > 1.35) b.x = -0.35;
          if (b.x < -0.35) b.x = 1.35;
          const cx = b.x * w;
          const cy = b.y * h + Math.sin(t * 0.35 + b.phase) * 10;
          const rx = b.rx * w * (0.85 + intensity * 0.55);
          const ry = b.ry * h * (0.8 + intensity * 0.6);
          c.save();
          c.translate(cx, cy);
          c.scale(1, ry / rx);
          const g = c.createRadialGradient(0, 0, 0, 0, 0, rx);
          const a = b.alpha * intensity * 1.45 * TUNING.visual.fogDensity;
          g.addColorStop(
            0,
            `hsla(${hue + 6}, 95%, 64%, ${Math.min(0.55, a).toFixed(3)})`,
          );
          g.addColorStop(
            0.5,
            `hsla(${hue}, 92%, 48%, ${Math.min(0.32, a * 0.55).toFixed(3)})`,
          );
          g.addColorStop(1, `hsla(${hue - 4}, 90%, 34%, 0)`);
          c.fillStyle = g;
          c.beginPath();
          c.arc(0, 0, rx, 0, Math.PI * 2);
          c.fill();
          c.restore();
        }
        c.restore();
      };

      const renderLocalEffects = (
        c: CanvasRenderingContext2D,
        dt: number,
        hue: number,
      ) => {
        const effects = dynRef.current.localEffects;
        c.save();
        c.globalCompositeOperation = "screen";
        for (let i = effects.length - 1; i >= 0; i--) {
          const fx = effects[i];
          fx.age += dt;
          const p = fx.age / fx.maxAge;
          if (p >= 1) {
            effects.splice(i, 1);
            continue;
          }

          if (fx.type === "rain") {
            c.lineCap = "round";
            for (const drop of fx.drops) {
              drop.life += dt;
              if (drop.life > drop.maxLife) continue;
              const dp = drop.life / drop.maxLife;
              const px = fx.x + drop.ox + drop.vx * drop.life;
              const py = fx.y + drop.oy + drop.vy * drop.life;
              c.strokeStyle = `hsla(${hue + 12}, 100%, 84%, ${((1 - dp) * (fx.isLocal ? 0.92 : 0.55)).toFixed(3)})`;
              c.lineWidth = fx.isShake ? 1.8 : fx.isLocal ? 1.4 : 1.0;
              c.beginPath();
              c.moveTo(px, py);
              c.lineTo(px + drop.vx * 0.06, py + drop.len);
              c.stroke();
            }
            if (p < 0.45 && fx.isLocal && !fx.isShake) {
              const rp = p / 0.45;
              c.strokeStyle = `hsla(${hue + 14}, 100%, 82%, ${((1 - rp) * 0.55).toFixed(3)})`;
              c.lineWidth = 1.2;
              c.beginPath();
              c.arc(fx.x, fx.y, 6 + rp * 34, 0, Math.PI * 2);
              c.stroke();
            }
          } else if (fx.type === "fog") {
            if (p < 0.28 && !fx.fromBottom && !shaderSkyRef.current) {
              const wp = p / 0.28;
              const dir = Math.sign(fx.vx) || 1;
              c.strokeStyle = `hsla(${hue + 8}, 100%, 76%, ${(Math.sin(wp * Math.PI) * (fx.isLocal ? 0.55 : 0.28)).toFixed(3)})`;
              c.lineWidth = 1.6;
              for (let k = -1; k <= 1; k++) {
                c.beginPath();
                c.moveTo(fx.x - dir * 18, fx.y + k * 14);
                c.quadraticCurveTo(
                  fx.x + dir * (35 + wp * 55),
                  fx.y + k * 14 - 14 * Math.sin(wp * Math.PI),
                  fx.x + dir * (60 + wp * 115),
                  fx.y + k * 18,
                );
                c.stroke();
              }
            }
            if (p > 0.05 || fx.fromBottom) {
              const cp = fx.fromBottom ? p : (p - 0.05) / 0.95;
              fx.x += fx.vx * dt;
              fx.y += fx.vy * dt;
              if (fx.fromBottom) {
                fx.vy *= Math.exp(-dt * 1.6);
                fx.vx += dt * 42;
              }
              const r = fx.r * (0.65 + cp * (fx.fromBottom ? 1.85 : 1.25));
              const a =
                Math.sin(cp * Math.PI) *
                (fx.fromBottom ? 0.58 : 0.42) *
                fx.scale;
              const g = c.createRadialGradient(fx.x, fx.y, 0, fx.x, fx.y, r);
              g.addColorStop(
                0,
                `hsla(${hue + 10}, 100%, 78%, ${Math.min(0.68, a).toFixed(3)})`,
              );
              g.addColorStop(
                0.55,
                `hsla(${hue + 2}, 96%, 54%, ${(a * 0.45).toFixed(3)})`,
              );
              g.addColorStop(1, `hsla(${hue}, 90%, 40%, 0)`);
              c.fillStyle = g;
              c.beginPath();
              c.arc(fx.x, fx.y, r, 0, Math.PI * 2);
              c.fill();
            }
          } else if (fx.type === "sun") {
            const ease = 1 - p;
            const rot = fx.rot + p * 0.85;
            const coreR = (26 + p * 46) * fx.scale;
            const g = c.createRadialGradient(fx.x, fx.y, 0, fx.x, fx.y, coreR);
            g.addColorStop(
              0,
              `hsla(${hue + 16}, 100%, 94%, ${(ease * 0.85).toFixed(3)})`,
            );
            g.addColorStop(
              0.4,
              `hsla(${hue + 6}, 100%, 66%, ${(ease * 0.45).toFixed(3)})`,
            );
            g.addColorStop(1, `hsla(${hue}, 100%, 50%, 0)`);
            c.fillStyle = g;
            c.beginPath();
            c.arc(fx.x, fx.y, coreR, 0, Math.PI * 2);
            c.fill();
            if (!shaderSkyRef.current) {
              c.strokeStyle = `hsla(${hue + 12}, 100%, 84%, ${(ease * 0.72).toFixed(3)})`;
              c.lineWidth = 1.6;
              for (const ray of fx.rays) {
                const ang = ray.ang + rot;
                const r0 = 8 + p * 18;
                const r1 = r0 + ray.len * (0.4 + p * 0.85);
                c.beginPath();
                c.moveTo(fx.x + Math.cos(ang) * r0, fx.y + Math.sin(ang) * r0);
                c.lineTo(fx.x + Math.cos(ang) * r1, fx.y + Math.sin(ang) * r1);
                c.stroke();
              }
            }
          }
        }
        c.restore();
      };

      let lastTime = performance.now();
      let rafId = 0;

      const tick = (nowMs: number) => {
        const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastTime) / 1000));
        lastTime = nowMs;
        const t = nowMs / 1000;

        const d = dynRef.current;
        const TUNING = tuningRef.current;
        const target = targetSharesRef.current;

        const k = 1 - Math.exp(-TUNING.weather.smoothing * dt);
        d.smooth.rain += (target.rain - d.smooth.rain) * k;
        d.smooth.fog += (target.fog - d.smooth.fog) * k;
        d.smooth.sun += (target.sun - d.smooth.sun) * k;

        d.power.rain = computeWeatherIntensity(d.smooth.rain, TUNING);
        d.power.fog = computeWeatherIntensity(d.smooth.fog, TUNING);
        d.power.sun = computeWeatherIntensity(d.smooth.sun, TUNING);

        d.windGust = Math.max(0, d.windGust - dt * 0.9);
        d.sunPulse = Math.max(0, d.sunPulse - dt * 1.4);
        d.sunFriction = Math.max(0, d.sunFriction - dt * 0.55);
        d.shakeTilt *= Math.exp(-dt * 3.5);
        d.screenRecoil = Math.max(0, d.screenRecoil - dt * 4.2);
        d.lightningFlash = Math.max(0, d.lightningFlash - dt * 5.2);
        d.bigBenPulse = Math.max(0, d.bigBenPulse - dt * 0.65);
        d.foghornPulse = Math.max(0, d.foghornPulse - dt * 0.45);

        // Extreme weather Easter eggs: Thames Foghorn (>58% fog) & Shard Sheet Lightning (>65% rain)
        if (d.smooth.fog > 0.58) {
          if (d.nextFoghornAt === 0) d.nextFoghornAt = nowMs + 2400;
          if (nowMs >= d.nextFoghornAt) {
            d.foghornPulse = 1.0;
            callbacksRef.current.onAutoFoghorn?.();
            d.nextFoghornAt = nowMs + 11500 + Math.random() * 5500;
          }
        } else {
          d.nextFoghornAt = 0;
        }

        if (d.smooth.rain > 0.65 && TUNING.visual.lightningChance > 0.05) {
          if (d.nextLightningAt === 0) d.nextLightningAt = nowMs + 3200;
          if (nowMs >= d.nextLightningAt) {
            d.lightningFlash = 1.0;
            callbacksRef.current.onAutoLightning?.();
            d.nextLightningAt =
              nowMs +
              (8500 + Math.random() * 9000) / TUNING.visual.lightningChance;
          }
        } else {
          d.nextLightningAt = 0;
        }

        callbacksRef.current.onFrameTick?.(d.power, d.smooth);

        // === RENDER SCENE (1:1 FROM REFERENCE PROTOTYPE) ===
        const c = ctx;
        const w = d.w;
        const h = d.h;
        const DPR = d.dpr;
        const horizonY = Math.floor(h * 0.62);
        const { rain: rainP, fog: fogP, sun: sunP } = d.power;
        const hue = TUNING.visual.sodiumHue;
        const flash = d.lightningFlash;

        c.save();
        c.scale(DPR, DPR);

        const usingShaderSky = Boolean(
          shaderSkyRef.current && glslAtmosphere?.ready,
        );
        const sunX = w * 0.5;
        const sunY = horizonY - h * (0.14 + sunP * 0.05);

        if (usingShaderSky && glslAtmosphere) {
          // Advance phenomenon & landmark lifecycles and feed smooth target envelopes into GLSL uniforms
          let targetPrism = 0;
          let targetRays = 0;
          let targetMistDuet = 0;
          let targetUnison = 0;
          let targetFocusX = 0.5;
          let targetFocusY = 0.34;
          let focusWeight = 0;

          for (let i = d.phenomena.length - 1; i >= 0; i--) {
            const ph = d.phenomena[i];
            ph.age += dt;
            const p = ph.age / ph.maxAge;
            if (p >= 1) {
              d.phenomena.splice(i, 1);
              continue;
            }
            const env =
              p < 0.18
                ? Math.sin((p / 0.18) * (Math.PI * 0.5))
                : p > 0.66
                  ? Math.max(0, Math.cos(((p - 0.66) / 0.34) * (Math.PI * 0.5)))
                  : 1;
            const mx = (ph.fromX + ph.toX) * 0.5;
            const my = Math.max(0.14, Math.min(ph.fromY, ph.toY) - ph.archLift * 0.5);
            targetFocusX =
              focusWeight === 0
                ? mx
                : (targetFocusX * focusWeight + mx * env) / (focusWeight + env);
            targetFocusY =
              focusWeight === 0
                ? my
                : (targetFocusY * focusWeight + my * env) / (focusWeight + env);
            focusWeight += env;

            if (ph.kind === "sunshower_prism") {
              targetPrism = Math.max(targetPrism, env);
            } else if (ph.kind === "tyndall_rays") {
              targetRays = Math.max(targetRays, env);
            } else if (ph.kind === "thames_mist_duet") {
              targetMistDuet = Math.max(targetMistDuet, env);
            } else {
              targetUnison = Math.max(targetUnison, env);
            }
          }

          let targetBigBen = 0;
          let targetFoghorn = 0;
          for (let i = d.landmarkPulses.length - 1; i >= 0; i--) {
            const lp = d.landmarkPulses[i];
            lp.age += dt;
            const p = lp.age / lp.maxAge;
            if (p >= 1) {
              d.landmarkPulses.splice(i, 1);
              continue;
            }
            const env =
              p < 0.16
                ? p / 0.16
                : Math.pow(Math.max(0, 1 - (p - 0.16) / 0.84), 1.35);
            if (lp.instrument === "big_ben") {
              targetBigBen = Math.max(targetBigBen, env);
            } else {
              targetFoghorn = Math.max(targetFoghorn, env);
            }
          }

          const blend = Math.min(1, dt * 3.8);
          smoothShader.prism += (targetPrism - smoothShader.prism) * blend;
          smoothShader.rays += (targetRays - smoothShader.rays) * blend;
          smoothShader.mistDuet +=
            (targetMistDuet - smoothShader.mistDuet) * blend;
          smoothShader.unison += (targetUnison - smoothShader.unison) * blend;
          smoothShader.bigBen += (targetBigBen - smoothShader.bigBen) * blend;
          smoothShader.foghorn += (targetFoghorn - smoothShader.foghorn) * blend;
          if (focusWeight > 0.01) {
            smoothShader.focusX += (targetFocusX - smoothShader.focusX) * blend;
            smoothShader.focusY += (targetFocusY - smoothShader.focusY) * blend;
          }

          const glFrame = glslAtmosphere.render({
            width: w,
            height: h,
            time: t,
            rain: rainP,
            fog: fogP,
            sun: sunP,
            sunPulse: d.sunPulse,
            prism: smoothShader.prism,
            rays: smoothShader.rays,
            mistDuet: smoothShader.mistDuet,
            unison: smoothShader.unison,
            bigBen: smoothShader.bigBen,
            foghorn: smoothShader.foghorn,
            sharedWarmth: d.sharedWarmth,
            focusX: smoothShader.focusX,
            focusY: smoothShader.focusY,
            horizonFrac: horizonY / Math.max(1, h),
          });
          if (glFrame) {
            c.drawImage(glFrame, 0, 0, w, h);
          }

          // B2. SUN: Silhouetted Bird Flocks Crossing the Solar Disc
          drawSunBirdFlock(c, w, h, sunY, t, dt, d.smooth.sun);
        } else {
          // A. SODIUM SKY (Original Canvas 2D Battle mode & WebGL fallback)
          const skyBright =
            0.22 + sunP * 0.56 + fogP * 0.3 - rainP * 0.22 + d.sunFriction * 0.14;
          const skyGrad = c.createLinearGradient(0, 0, 0, horizonY);
          skyGrad.addColorStop(
            0,
            `hsl(${hue - 8}, 90%, ${Math.max(1, Math.round(3 + sunP * 11 + fogP * 14 - rainP * 2 + flash * 22))}%)`,
          );
          skyGrad.addColorStop(
            0.52,
            `hsl(${hue - 2}, 96%, ${Math.max(4, Math.round(11 + skyBright * 32 + fogP * 10 + flash * 30))}%)`,
          );
          skyGrad.addColorStop(
            1,
            `hsl(${hue + 5}, 100%, ${Math.max(10, Math.round(22 + skyBright * 48 + flash * 28))}%)`,
          );
          c.fillStyle = skyGrad;
          c.fillRect(0, 0, w, horizonY + 2);

          if (flash > 0.02) {
            c.save();
            c.globalCompositeOperation = "screen";
            const lg = c.createRadialGradient(
              w * 0.78,
              horizonY * 0.45,
              0,
              w * 0.78,
              horizonY * 0.45,
              w * 0.48,
            );
            lg.addColorStop(
              0,
              `hsla(${hue + 14}, 100%, 92%, ${(flash * 0.72).toFixed(3)})`,
            );
            lg.addColorStop(
              0.45,
              `hsla(${hue + 6}, 100%, 66%, ${(flash * 0.34).toFixed(3)})`,
            );
            lg.addColorStop(1, `hsla(${hue}, 100%, 40%, 0)`);
            c.fillStyle = lg;
            c.fillRect(0, 0, w, horizonY + 2);
            c.restore();
          }

          // B. SODIUM SUN + 18 ROTATING GOD-RAYS + CORONA
          const baseR =
            Math.min(w, h) *
            (TUNING.visual.sunBaseRadius +
              sunP * TUNING.visual.sunGrowth +
              d.sunPulse * 0.028 +
              d.sunFriction * 0.03);

          const rayStrength =
            Math.max(
              0.05,
              sunP * TUNING.visual.sunRayIntensity +
                d.sunPulse * 0.35 +
                d.sunFriction * 0.3,
            ) *
            (1 - fogP * 0.55);
          if (rayStrength > 0.04) {
            c.save();
            c.translate(sunX, sunY);
            c.rotate(t * 0.065);
            c.globalCompositeOperation = "screen";
            for (let i = 0; i < 18; i++) {
              const ang = (i / 18) * Math.PI * 2;
              const spread = 0.055 + 0.03 * Math.sin(t * 0.7 + i);
              const rLen = Math.max(w, h) * (0.55 + sunP * 0.55);
              const rg = c.createRadialGradient(0, 0, baseR * 0.4, 0, 0, rLen);
              rg.addColorStop(
                0,
                `hsla(${hue + 10}, 100%, 78%, ${(rayStrength * 0.24).toFixed(3)})`,
              );
              rg.addColorStop(
                0.45,
                `hsla(${hue + 2}, 100%, 56%, ${(rayStrength * 0.11).toFixed(3)})`,
              );
              rg.addColorStop(1, `hsla(${hue}, 100%, 40%, 0)`);
              c.fillStyle = rg;
              c.beginPath();
              c.moveTo(0, 0);
              c.arc(0, 0, rLen, ang - spread, ang + spread);
              c.closePath();
              c.fill();
            }
            c.restore();
          }

          const coronaR = baseR * (3.1 + sunP * 1.4 + fogP * 0.9);
          const corona = c.createRadialGradient(
            sunX,
            sunY,
            baseR * 0.3,
            sunX,
            sunY,
            coronaR,
          );
          corona.addColorStop(
            0,
            `hsla(${hue + 14}, 100%, 88%, ${(0.55 + sunP * 0.38 - rainP * 0.2).toFixed(3)})`,
          );
          corona.addColorStop(
            0.28,
            `hsla(${hue + 4}, 100%, 58%, ${(0.34 + sunP * 0.3).toFixed(3)})`,
          );
          corona.addColorStop(
            0.65,
            `hsla(${hue - 4}, 95%, 40%, ${(0.12 + fogP * 0.12).toFixed(3)})`,
          );
          corona.addColorStop(1, `hsla(${hue - 8}, 90%, 20%, 0)`);
          c.save();
          c.globalCompositeOperation = "screen";
          c.fillStyle = corona;
          c.fillRect(0, 0, w, horizonY + 2);
          c.restore();

          const discAlpha = Math.max(
            0.18,
            0.72 + sunP * 0.28 - rainP * 0.38 - fogP * 0.35,
          );
          const discGrad = c.createRadialGradient(
            sunX,
            sunY,
            0,
            sunX,
            sunY,
            baseR * (1 + fogP * 0.38),
          );
          discGrad.addColorStop(
            0,
            `hsla(${hue + 16}, 100%, 94%, ${discAlpha.toFixed(3)})`,
          );
          discGrad.addColorStop(
            0.76 - fogP * 0.35,
            `hsla(${hue + 8}, 100%, 72%, ${(discAlpha * 0.92).toFixed(3)})`,
          );
          discGrad.addColorStop(
            0.95,
            `hsla(${hue + 2}, 100%, 56%, ${(discAlpha * 0.25).toFixed(3)})`,
          );
          discGrad.addColorStop(1, `hsla(${hue}, 100%, 48%, 0)`);
          c.fillStyle = discGrad;
          c.beginPath();
          c.arc(sunX, sunY, baseR * (1 + fogP * 0.38), 0, Math.PI * 2);
          c.fill();

          // B2. SUN: Silhouetted Bird Flocks Crossing the Solar Disc
          drawSunBirdFlock(c, w, h, sunY, t, dt, d.smooth.sun);

          // C. FAR FOG (0..7)
          drawFogBanks(c, w, h, t, dt, fogP * 0.65, 0, 7);
        }

        // D. LONDON SKYLINE (offscreen skylineCanvas)
        drawLondonSkyline(skyCtx, w, h, horizonY, t, fogP, sunP, flash);
        c.save();
        c.globalAlpha = Math.max(
          0.14,
          1 - fogP * 0.72 * TUNING.visual.fogDensity + flash * 0.45,
        );
        c.drawImage(skylineCanvas, 0, 0, w, h);
        c.restore();

        // E. THAMES RIVER + 36-STRIP SKYLINE REFLECTION + LIVING RIVER OBJECTS + RIPPLES
        const riverH = h - horizonY;
        if (!usingShaderSky) {
          const riverGrad = c.createLinearGradient(0, horizonY, 0, h);
          riverGrad.addColorStop(
            0,
            `hsl(${hue - 4}, 88%, ${Math.round(9 + sunP * 14 + fogP * 10 + flash * 16)}%)`,
          );
          riverGrad.addColorStop(
            0.45,
            `hsl(${hue - 8}, 82%, ${Math.round(5 + sunP * 7 + fogP * 5 + flash * 8)}%)`,
          );
          riverGrad.addColorStop(1, "#040200");
          c.fillStyle = riverGrad;
          c.fillRect(0, horizonY, w, h - horizonY);
        }

        drawSkylineReflection(c, w, h, horizonY, t, fogP, rainP);

        if (!usingShaderSky) {
          const refSpread =
            (0.09 + sunP * 0.28 + d.sunPulse * 0.05) *
            w *
            TUNING.visual.riverShimmer;
          const refVis = Math.max(
            0.14,
            0.36 + sunP * 0.64 - rainP * 0.22 - fogP * 0.25,
          );
          c.save();
          c.globalCompositeOperation = "screen";
          for (let i = 0; i < 58; i++) {
            const frac = i / 58;
            const y = horizonY + 3 + Math.pow(frac, 1.35) * (riverH - 8);
            const wave =
              Math.sin(frac * 26 - t * 2.4) * (4 + frac * 18) +
              Math.cos(frac * 13 + t * 1.7) * (3 + frac * 10);
            const barW =
              refSpread *
              (0.28 + frac * 0.95) *
              (0.78 + 0.22 * Math.sin(i * 1.9 + t * 3.1));
            const g = c.createLinearGradient(
              sunX + wave - barW / 2,
              y,
              sunX + wave + barW / 2,
              y,
            );
            g.addColorStop(0, `hsla(${hue}, 100%, 55%, 0)`);
            g.addColorStop(
              0.5,
              `hsla(${hue + 10}, 100%, ${Math.round(62 + sunP * 24)}%, ${((1 - frac * 0.82) * refVis * 0.42).toFixed(3)})`,
            );
            g.addColorStop(1, `hsla(${hue}, 100%, 55%, 0)`);
            c.fillStyle = g;
            c.fillRect(sunX + wave - barW / 2, y, barW, 1.6 + frac * 3.8);
          }
          c.restore();
        }

        // E2. LIVING RIVER SILHOUETTES
        drawFogSearchlightBoat(c, w, h, horizonY, t, dt, d.smooth.fog);
        drawSunThamesVessels(c, w, h, horizonY, t, dt, d.smooth.sun);
        drawThamesDucks(c, w, h, horizonY, t, dt, d.smooth.rain);

        for (let i = d.ripples.length - 1; i >= 0; i--) {
          const rp = d.ripples[i];
          rp.r += dt * (26 + rainP * 24);
          rp.alpha -= dt * 0.72;
          if (rp.alpha <= 0.01 || rp.r >= rp.maxR) {
            d.ripples.splice(i, 1);
            continue;
          }
          const persp = 0.22 + ((rp.y - horizonY) / Math.max(1, riverH)) * 0.2;
          c.strokeStyle = `hsla(${hue + 8}, 100%, 74%, ${(rp.alpha * 0.75).toFixed(3)})`;
          c.lineWidth = rp.thick;
          c.beginPath();
          c.ellipse(rp.x, rp.y, rp.r, rp.r * persp, 0, 0, Math.PI * 2);
          c.stroke();
        }

        // F. EMBANKMENT LAMPS
        drawEmbankmentLamps(c, w, horizonY, fogP, sunP, t);

        // G. NEAR FOG (7..14) + 160x160 FILM GRAIN + FLOATING BIG BEN CLOCK FACE
        if (!usingShaderSky) {
          drawFogBanks(c, w, h, t, dt, fogP, 7, fogBanks.length);
        }
        drawBigBenClockOverlay(c, w, horizonY, fogP);
        if (!usingShaderSky && fogP > 0.02) {
          c.save();
          c.globalAlpha =
            fogP * TUNING.visual.fogGrainOpacity * TUNING.visual.fogDensity;
          c.globalCompositeOperation = "screen";
          const pat = c.createPattern(grainCanvas, "repeat");
          if (pat) {
            c.translate((t * 14) % 160, (t * 4) % 160);
            c.fillStyle = pat;
            c.fillRect(-160, -160, w + 320, h + 320);
          }
          c.restore();
        }

        // H. RAIN STREAKS (screen, dynamic shakeTilt)
        if (rainP > 0.005) {
          const activeCount = Math.floor(
            raindrops.length *
              Math.min(1, 0.14 + rainP * 0.92) *
              TUNING.visual.rainDensity,
          );
          const windAngle =
            -0.14 - rainP * 0.09 - d.windGust * 0.18 + d.shakeTilt;
          const speedMul = 0.65 + rainP * 0.95;
          const lenMul = (0.35 + rainP * 1.15) * TUNING.visual.rainStreakLength;
          const widthMul = 0.55 + rainP * 0.95;

          c.save();
          c.globalCompositeOperation = "screen";
          c.lineCap = "round";
          for (let i = 0; i < activeCount; i++) {
            const drop = raindrops[i];
            drop.y += dt * drop.speed * speedMul;
            drop.x += dt * drop.speed * speedMul * windAngle * 0.45;
            if (drop.x < -0.05) drop.x += 1.1;
            if (drop.x > 1.05) drop.x -= 1.1;

            const px = drop.x * w;
            const py = drop.y * h;
            const slen = (14 + drop.len * 38) * lenMul;
            c.strokeStyle = `hsla(${hue + 10}, 100%, 78%, ${(drop.alpha * (0.16 + rainP * 0.68)).toFixed(3)})`;
            c.lineWidth = widthMul;
            c.beginPath();
            c.moveTo(px, py);
            c.lineTo(px + windAngle * slen, py + slen);
            c.stroke();

            if (drop.y >= drop.targetRiverY) {
              if (
                Math.random() < 0.25 + rainP * 0.45 &&
                d.ripples.length < 75
              ) {
                d.ripples.push({
                  x: px,
                  y: drop.targetRiverY * h,
                  r: 1.5,
                  maxR: 12 + rainP * 26 + Math.random() * 14,
                  alpha: 0.28 + rainP * 0.48,
                  thick: 0.9,
                });
              }
              drop.y = -0.05 - Math.random() * 0.12;
              drop.x = Math.random() * 1.15;
            }
          }
          c.restore();
        }

        // I. LOCAL & REMOTE CAST EFFECTS + ENSEMBLE PERSONAL ANCHORS & RESONANCE ARCS
        renderLocalEffects(c, dt, hue);

        // I2. COOPERATIVE ENSEMBLE: ORGANIC LUMINOUS NODES, LANDMARK PULSES & MUSEUM-GRADE PHENOMENA
        if (
          d.skyAnchors.size > 0 ||
          d.phenomena.length > 0 ||
          d.afterglowEmbers.length > 0 ||
          d.landmarkPulses.length > 0 ||
          d.sharedWarmth > 0.005
        ) {
          c.save();
          c.globalCompositeOperation = "screen";

          // Gentle collective memory warmth along the River Thames
          if (d.sharedWarmth > 0.005) {
            d.sharedWarmth = Math.max(0, d.sharedWarmth - dt * 0.018);
            const warmGrad = c.createRadialGradient(
              w * 0.5,
              horizonY + 8,
              10,
              w * 0.5,
              horizonY + 8,
              w * 0.52,
            );
            warmGrad.addColorStop(
              0,
              `hsla(${hue + 14}, 100%, 72%, ${(d.sharedWarmth * 0.14).toFixed(3)})`,
            );
            warmGrad.addColorStop(1, `hsla(${hue}, 100%, 45%, 0)`);
            c.fillStyle = warmGrad;
            c.fillRect(0, horizonY - h * 0.25, w, h * 0.45);
          }

          // 0 & 1. When GLSL shaderSky is active, phenomena & landmark swells are rendered
          // organically in the GPU fragment shader (zero Canvas 2D geometric shapes!).
          if (!usingShaderSky) {
          // 0. RARE LONDON LANDMARK SOLO PULSES (Big Ben Chime / Thames Foghorn)
          for (let i = d.landmarkPulses.length - 1; i >= 0; i--) {
            const lp = d.landmarkPulses[i];
            lp.age += dt;
            const p = lp.age / lp.maxAge;
            if (p >= 1) {
              d.landmarkPulses.splice(i, 1);
              continue;
            }
            const env =
              p < 0.14
                ? p / 0.14
                : Math.pow(Math.max(0, 1 - (p - 0.14) / 0.86), 1.4);
            const lx = lp.xNorm * w;
            const ly = lp.yNorm * h;

            if (lp.instrument === "big_ben") {
              // Majestic concentric Westminster bell ripples from Big Ben tower & holder's light
              const towerX = w * 0.22;
              const towerY = horizonY - Math.min(125, h * 0.18);
              for (const [ox, oy, maxRad] of [
                [towerX, towerY, Math.max(w, h) * 0.55],
                [lx, ly, Math.max(w, h) * 0.34],
              ] as Array<[number, number, number]>) {
                for (let ring = 0; ring < 3; ring++) {
                  const rp = Math.max(0, Math.min(1, p * 1.15 - ring * 0.16));
                  if (rp <= 0.01) continue;
                  const rad = 18 + Math.pow(rp, 0.82) * maxRad;
                  const ra = (1 - rp) * env * (ring === 0 ? 0.36 : 0.22);
                  c.strokeStyle = `hsla(${hue + 14}, 96%, 86%, ${ra.toFixed(3)})`;
                  c.lineWidth = ring === 0 ? 2.2 : 1.1;
                  c.beginPath();
                  c.arc(ox, oy, rad, 0, Math.PI * 2);
                  c.stroke();
                }
              }
            } else {
              // Deep Thames Foghorn atmospheric pressure bands sweeping off the river
              for (let band = 0; band < 4; band++) {
                const bp = Math.max(0, Math.min(1, p * 1.2 - band * 0.14));
                if (bp <= 0.01) continue;
                const rx = 60 + bp * w * 0.72;
                const ry = 12 + bp * h * 0.16;
                const ba = (1 - bp) * env * 0.28;
                c.strokeStyle = `hsla(${hue + 18}, 45%, 88%, ${ba.toFixed(3)})`;
                c.lineWidth = 5 - band * 0.8;
                c.beginPath();
                c.ellipse(w * 0.5, horizonY + 12, rx, ry, 0, Math.PI, Math.PI * 2);
                c.stroke();
              }
              const hornGlow = c.createRadialGradient(
                lx,
                ly,
                2,
                lx,
                ly,
                110 + p * 140,
              );
              hornGlow.addColorStop(
                0,
                `hsla(${hue + 16}, 55%, 90%, ${(env * 0.28).toFixed(3)})`,
              );
              hornGlow.addColorStop(1, `hsla(${hue}, 40%, 60%, 0)`);
              c.fillStyle = hornGlow;
              c.beginPath();
              c.arc(lx, ly, 110 + p * 140, 0, Math.PI * 2);
              c.fill();
            }
          }

          // 1. EMERGENT CO-CREATED LONDON WEATHER PHENOMENA
          for (let i = d.phenomena.length - 1; i >= 0; i--) {
            const ph = d.phenomena[i];
            ph.age += dt;
            const p = ph.age / ph.maxAge;
            if (p >= 1) {
              d.phenomena.splice(i, 1);
              continue;
            }
            const env =
              p < 0.18
                ? Math.sin((p / 0.18) * (Math.PI * 0.5))
                : p > 0.68
                  ? Math.max(0, Math.cos(((p - 0.68) / 0.32) * (Math.PI * 0.5)))
                  : 1;

            const x0 = ph.fromX * w;
            const y0 = ph.fromY * h;
            const x1 = ph.toX * w;
            const y1 = ph.toY * h;
            const mx = (x0 + x1) * 0.5;
            const my =
              Math.min(y0, y1) -
              ph.archLift * h +
              Math.sin(t * 0.75 + ph.seed) * 5;
            const span = Math.max(120, Math.hypot(x1 - x0, y1 - y0));

            // A. Whisper-soft atmospheric convergence veil (ultra-feathered, never a hard UI wire)
            const filamentEnv =
              p < 0.14
                ? p / 0.14
                : p > 0.52
                  ? Math.max(0, 1 - (p - 0.52) / 0.48)
                  : 1;
            if (filamentEnv > 0.02) {
              const filGrad = c.createLinearGradient(x0, y0, x1, y1);
              filGrad.addColorStop(
                0,
                `hsla(${hue + 10}, 70%, 84%, ${(filamentEnv * 0.11).toFixed(3)})`,
              );
              filGrad.addColorStop(
                0.5,
                `hsla(${hue + 16}, 88%, 92%, ${(filamentEnv * 0.24).toFixed(3)})`,
              );
              filGrad.addColorStop(
                1,
                `hsla(${hue + 10}, 70%, 84%, ${(filamentEnv * 0.11).toFixed(3)})`,
              );
              c.strokeStyle = filGrad;
              c.lineWidth = 28;
              c.lineCap = "round";
              c.beginPath();
              c.moveTo(x0, y0);
              c.quadraticCurveTo(mx, my, x1, y1);
              c.stroke();

              c.strokeStyle = `hsla(${hue + 18}, 95%, 95%, ${(filamentEnv * 0.32).toFixed(3)})`;
              c.lineWidth = 1.4;
              c.beginPath();
              c.moveTo(x0, y0);
              c.quadraticCurveTo(mx, my, x1, y1);
              c.stroke();
            }

            // B. Subtle radiant aperture cloud at convergence point
            const bloomR = (76 + span * 0.24) * (0.88 + 0.12 * Math.sin(p * Math.PI));
            const bg = c.createRadialGradient(mx, my, 2, mx, my, bloomR);
            bg.addColorStop(
              0,
              `hsla(${hue + 16}, 95%, 95%, ${(env * 0.38).toFixed(3)})`,
            );
            bg.addColorStop(
              0.45,
              `hsla(${hue + 10}, 92%, 72%, ${(env * 0.16).toFixed(3)})`,
            );
            bg.addColorStop(1, `hsla(${hue}, 90%, 50%, 0)`);
            c.fillStyle = bg;
            c.beginPath();
            c.arc(mx, my, bloomR, 0, Math.PI * 2);
            c.fill();

            // C. Museum-grade Emergent London Sky Wonders
            if (ph.kind === "sunshower_prism") {
              // Rain + Sun -> Olafur Eliasson / Tate Modern Spectral Halation (restrained prismatic mist)
              const arcCx = mx;
              const arcCy = horizonY + h * 0.2;
              const baseR = Math.max(w * 0.26, Math.min(w * 0.48, span * 1.05));
              // Low-saturation gallery spectral dispersion bands
              const bands: Array<[number, number, number, number, number]> = [
                // [hueDeg, sat%, light%, radiusOffset, width]
                [24, 62, 74, 34, 28],  // warm rose-amber mist
                [40, 74, 80, 17, 26],  // champagne sodium gold
                [54, 52, 86, 0, 22],   // sunlit parchment pearl
                [162, 34, 78, -16, 24], // muted verdigris-mist
                [204, 38, 76, -32, 26], // quiet London twilight slate-cyan
              ];
              c.save();
              c.lineCap = "round";
              for (const [bh, bs, bl, roff, bw] of bands) {
                const bandR = baseR + roff;
                c.strokeStyle = `hsla(${bh}, ${bs}%, ${bl}%, ${(env * 0.125).toFixed(3)})`;
                c.lineWidth = bw;
                c.beginPath();
                c.arc(arcCx, arcCy, bandR, Math.PI * 1.16, Math.PI * 1.84);
                c.stroke();
              }
              // Fine luminous glass-caustic hairline riding the inner gold edge
              c.strokeStyle = `hsla(44, 85%, 92%, ${(env * 0.22).toFixed(3)})`;
              c.lineWidth = 1.3;
              c.beginPath();
              c.arc(arcCx, arcCy, baseR + 10, Math.PI * 1.2, Math.PI * 1.8);
              c.stroke();

              // Delicate backlit micro-droplet glints floating through the spectral veil
              for (let g = 0; g < 16; g++) {
                const ang = Math.PI * (1.19 + ((g * 0.044 + p * 0.04) % 0.62));
                const gr = baseR + Math.sin(g * 3.1 + ph.seed) * 32;
                const gx = arcCx + Math.cos(ang) * gr;
                const gy = arcCy + Math.sin(ang) * gr + p * 12;
                if (gy > horizonY - 14) continue;
                const tw = 0.25 + 0.75 * Math.abs(Math.sin(t * 3.1 + g * 2.1));
                c.fillStyle = `hsla(${36 + (g % 4) * 40}, 48%, 92%, ${(env * tw * 0.54).toFixed(3)})`;
                c.beginPath();
                c.arc(gx, gy, 1.3 + tw * 1.1, 0, Math.PI * 2);
                c.fill();
              }
              // Subtle long-exposure prismatic water sheen in the River Thames
              for (let r = 0; r < 12; r++) {
                const frac = r / 12;
                const ry = horizonY + 10 + frac * (h - horizonY) * 0.56;
                const rw = (52 + frac * 135) * (0.82 + 0.18 * Math.sin(t * 1.5 + r));
                const sway = Math.sin(t * 1.2 + r * 0.85) * 9;
                c.fillStyle = `hsla(${32 + (r % 5) * 36}, 46%, 78%, ${(env * (1 - frac) * 0.16).toFixed(3)})`;
                c.fillRect(arcCx + sway - rw * 0.5, ry, rw, 2.0);
              }
              c.restore();
            } else if (ph.kind === "tyndall_rays") {
              // Sun + Fog -> Architectural Crepuscular Volumetric Shafts (Turbine Hall light)
              const rayCount = 7;
              c.save();
              for (let r = 0; r < rayCount; r++) {
                const norm = r / (rayCount - 1) - 0.5;
                const sway = Math.sin(t * 0.42 + r * 1.15 + ph.seed) * 14;
                const topX = mx + norm * 78;
                const topY = Math.max(0, my - 42);
                const botX = mx + norm * (w * 0.62) + sway;
                const botY = horizonY + 34;
                const topW = 16 + (r % 3) * 7;
                const botW = 76 + (r % 3) * 30;

                const rayGrad = c.createLinearGradient(topX, topY, botX, botY);
                rayGrad.addColorStop(
                  0,
                  `hsla(${hue + 16}, 95%, 92%, ${(env * 0.21).toFixed(3)})`,
                );
                rayGrad.addColorStop(
                  0.45,
                  `hsla(${hue + 10}, 92%, 74%, ${(env * 0.125).toFixed(3)})`,
                );
                rayGrad.addColorStop(
                  0.82,
                  `hsla(${hue + 6}, 88%, 62%, ${(env * 0.055).toFixed(3)})`,
                );
                rayGrad.addColorStop(1, `hsla(${hue + 2}, 85%, 52%, 0)`);

                c.fillStyle = rayGrad;
                c.beginPath();
                c.moveTo(topX - topW * 0.5, topY);
                c.lineTo(topX + topW * 0.5, topY);
                c.lineTo(botX + botW * 0.5, botY);
                c.lineTo(botX - botW * 0.5, botY);
                c.closePath();
                c.fill();
              }
              // Suspended golden dust motes drifting lazily through the sunbeams
              for (let m = 0; m < 18; m++) {
                const mf = ((m * 0.17 + p * 0.22) % 1);
                const spread = (m % 7) / 6 - 0.5;
                const dx = mx + spread * (70 + mf * w * 0.42) + Math.sin(t * 1.1 + m) * 8;
                const dy = my + mf * Math.max(90, horizonY - my);
                const ma = Math.sin(mf * Math.PI) * env * 0.46;
                c.fillStyle = `hsla(${hue + 18}, 95%, 94%, ${ma.toFixed(3)})`;
                c.beginPath();
                c.arc(dx, dy, 1.2 + (m % 3) * 0.5, 0, Math.PI * 2);
                c.fill();
              }
              // Liquid-amber waterline reflection along the Embankment
              for (let s = 0; s < 16; s++) {
                const frac = s / 16;
                const ry = horizonY + 6 + frac * (h - horizonY) * 0.68;
                const rw = (96 + frac * 190) * (0.88 + 0.12 * Math.sin(t * 1.5 + s));
                const sway = Math.sin(t * 1.1 + s * 0.7) * 10;
                c.fillStyle = `hsla(${hue + 14}, 96%, 78%, ${(env * (1 - frac) * 0.22).toFixed(3)})`;
                c.fillRect(mx + sway - rw * 0.5, ry, rw, 2.2);
              }
              c.restore();
            } else if (ph.kind === "thames_mist_duet") {
              // Rain + Fog -> Silver-Gelatin Monochrome Mist Strata & Glassy River Reflections
              c.save();
              for (let v = 0; v < 5; v++) {
                const vy =
                  my + (v - 2) * 28 + Math.sin(t * 0.65 + v * 1.5 + ph.seed) * 8;
                const veilW = Math.max(span * 1.35, w * 0.48);
                const vx0 = mx - veilW * 0.5;
                const vx1 = mx + veilW * 0.5;
                const vg = c.createLinearGradient(vx0, vy, vx1, vy);
                vg.addColorStop(0, "hsla(38, 18%, 90%, 0)");
                vg.addColorStop(
                  0.5,
                  `hsla(38, 20%, 92%, ${(env * (0.17 - v * 0.018)).toFixed(3)})`,
                );
                vg.addColorStop(1, "hsla(38, 18%, 90%, 0)");
                c.strokeStyle = vg;
                c.lineWidth = 22 - v * 2.2;
                c.lineCap = "round";
                c.beginPath();
                c.moveTo(vx0, vy);
                c.bezierCurveTo(
                  mx - veilW * 0.2,
                  vy - 14 * Math.sin(t * 0.7 + v),
                  mx + veilW * 0.2,
                  vy + 14 * Math.cos(t * 0.7 + v),
                  vx1,
                  vy,
                );
                c.stroke();
              }
              // Gossamer fine silver rain-nitrate threads catching mist light
              c.strokeStyle = `hsla(40, 24%, 94%, ${(env * 0.24).toFixed(3)})`;
              c.lineWidth = 0.85;
              for (let s = 0; s < 22; s++) {
                const sx = mx + (s / 21 - 0.5) * span * 1.25;
                const sy = my + ((s * 31 + ph.age * 88) % Math.max(90, horizonY - my));
                c.beginPath();
                c.moveTo(sx, sy);
                c.lineTo(sx - 5, sy + 28);
                c.stroke();
              }
              // Long-exposure silky silver water bands across the Thames
              for (let r = 0; r < 10; r++) {
                const frac = r / 10;
                const ry = horizonY + 12 + frac * (h - horizonY) * 0.52;
                const rw = 90 + frac * 180;
                const sway = Math.sin(t * 0.9 + r * 1.1) * 14;
                c.fillStyle = `hsla(40, 22%, 90%, ${(env * (1 - frac) * 0.19).toFixed(3)})`;
                c.fillRect(mx + sway - rw * 0.5, ry, rw, 1.5);
              }
              c.restore();
            } else {
              // unison_bloom -> Calm Concentric Sky Tide
              c.save();
              for (let r = 0; r < 3; r++) {
                const rp = (p * 1.1 + r * 0.26) % 1;
                const rad = 28 + rp * Math.max(145, span * 0.58);
                const ra = (1 - rp) * env * 0.34;
                c.strokeStyle = `hsla(${hue + 16}, 90%, 88%, ${ra.toFixed(3)})`;
                c.lineWidth = 1.6 - r * 0.35;
                c.beginPath();
                c.arc(mx, my, rad, 0, Math.PI * 2);
                c.stroke();
              }
              for (let s = 0; s < 8; s++) {
                const frac = s / 8;
                const ry = horizonY + 10 + frac * (h - horizonY) * 0.42;
                const rw = 48 + frac * 96;
                c.fillStyle = `hsla(${hue + 14}, 90%, 80%, ${(env * (1 - frac) * 0.18).toFixed(3)})`;
                c.fillRect(mx - rw * 0.5, ry, rw, 1.8);
              }
              c.restore();
            }
          }
          } // end !usingShaderSky fallback phenomena

          // 2. GENTLE LINGERING AFTERGLOW EMBERS (collective room memory)
          for (let i = d.afterglowEmbers.length - 1; i >= 0; i--) {
            const em = d.afterglowEmbers[i];
            em.age += dt;
            if (em.age >= em.maxAge) {
              d.afterglowEmbers.splice(i, 1);
              continue;
            }
            em.x += em.vx * dt + Math.sin(t * 0.8 + em.phase) * 0.002 * dt;
            em.y += em.vy * dt;
            const ep = em.age / em.maxAge;
            const ea =
              ep < 0.15
                ? ep / 0.15
                : ep > 0.65
                  ? Math.max(0, (1 - ep) / 0.35)
                  : 1;
            const tw = 0.55 + 0.45 * Math.sin(t * 2.8 + em.phase);
            const ex = em.x * w;
            const ey = em.y * h;
            const er = em.size * (1.8 + tw);
            const eg = c.createRadialGradient(ex, ey, 0, ex, ey, er * 3);
            eg.addColorStop(
              0,
              `hsla(${hue + 14 + em.hueOff}, 95%, 94%, ${(ea * tw * 0.62).toFixed(3)})`,
            );
            eg.addColorStop(1, `hsla(${hue + em.hueOff}, 90%, 60%, 0)`);
            c.fillStyle = eg;
            c.beginPath();
            c.arc(ex, ey, er * 3, 0, Math.PI * 2);
            c.fill();
          }

          // 3. PURE ORGANIC LUMINOUS NODES (no faction symbols, no text badges)
          const nowMs = performance.now();
          for (const [id, anc] of d.skyAnchors.entries()) {
            if (!anc.isSelf && !anc.isCompanion && nowMs - anc.lastSeenAt > 90_000) {
              d.skyAnchors.delete(id);
              continue;
            }
            anc.pulse = Math.max(0, anc.pulse - dt * 0.48);
            if (anc.callWaveAge > 0) {
              anc.callWaveAge += dt * 0.52;
              if (anc.callWaveAge >= 1) anc.callWaveAge = 0;
            }
            if (anc.pingBeaconAge > 0) {
              anc.pingBeaconAge += dt * 0.65;
              if (anc.pingBeaconAge >= 1) anc.pingBeaconAge = 0;
            }
            if (anc.birthAge < 1) {
              anc.birthAge = Math.min(1, anc.birthAge + dt * 0.72);
            }

            // Ease-out rise from the River Thames horizon on first interaction
            const riseEase = 1 - Math.pow(1 - anc.birthAge, 3);
            const restY = anc.yNorm * h + Math.sin(t * 1.25 + anc.xNorm * 11) * 4;
            const ax = anc.xNorm * w + Math.cos(t * 0.7 + anc.xNorm * 8) * 3;
            const ay = horizonY * (1 - riseEase) + restY * riseEase;

            const breathe = 0.5 + 0.5 * Math.sin(t * 2.1 + anc.xNorm * 9);
            const nodeHue = hue + 12 + anc.hueShift;
            const glowR =
              (anc.isSelf ? 32 : 24) +
              anc.pulse * 48 +
              breathe * 7 +
              (anc.pingBeaconAge > 0 ? Math.sin(anc.pingBeaconAge * Math.PI) * 36 : 0);
            const baseAlpha =
              (anc.isSelf ? 0.56 : 0.4) +
              anc.pulse * 0.42 +
              (1 - riseEase) * 0.35;

            // Birth rising light column while ascending from the river
            if (anc.birthAge < 0.98) {
              const trailA = (1 - anc.birthAge) * 0.45;
              const tg = c.createLinearGradient(ax, ay, ax, horizonY);
              tg.addColorStop(0, `hsla(${nodeHue + 6}, 100%, 92%, ${trailA.toFixed(3)})`);
              tg.addColorStop(1, `hsla(${nodeHue}, 100%, 60%, 0)`);
              c.strokeStyle = tg;
              c.lineWidth = 3.5;
              c.beginPath();
              c.moveTo(ax, ay);
              c.lineTo(ax, horizonY);
              c.stroke();
            }

            // Soft organic luminous halo
            const ag = c.createRadialGradient(ax, ay, 0.5, ax, ay, glowR);
            ag.addColorStop(
              0,
              `hsla(${nodeHue + 8}, 100%, 98%, ${Math.min(0.98, baseAlpha + 0.3).toFixed(3)})`,
            );
            ag.addColorStop(
              0.24,
              `hsla(${nodeHue + 2}, 100%, 82%, ${(baseAlpha * 0.7).toFixed(3)})`,
            );
            ag.addColorStop(
              0.55,
              `hsla(${nodeHue - 4}, 95%, 60%, ${(baseAlpha * 0.28).toFixed(3)})`,
            );
            ag.addColorStop(1, `hsla(${nodeHue - 8}, 90%, 45%, 0)`);
            c.fillStyle = ag;
            c.beginPath();
            c.arc(ax, ay, glowR, 0, Math.PI * 2);
            c.fill();

            // Pure living light core (soft pearl-amber orb, no geometric badge)
            const coreR = (anc.isSelf ? 4.4 : 3.4) + anc.pulse * 2.6 + breathe * 0.7;
            c.fillStyle = `hsla(${nodeHue + 10}, 100%, 98%, ${Math.min(0.98, 0.78 + anc.pulse * 0.22).toFixed(3)})`;
            c.beginPath();
            c.arc(ax, ay, coreR, 0, Math.PI * 2);
            c.fill();

            // Soft diffused invitation Call Wave when playing (gentle mist halo, not a sharp vector wire)
            if (anc.callWaveAge > 0) {
              const rr = 16 + anc.callWaveAge * 92;
              const ra = Math.pow(1 - anc.callWaveAge, 1.7) * 0.26;
              const wg = c.createRadialGradient(
                ax,
                ay,
                Math.max(1, rr - 14),
                ax,
                ay,
                rr + 12,
              );
              wg.addColorStop(0, `hsla(${nodeHue + 6}, 90%, 88%, 0)`);
              wg.addColorStop(
                0.55,
                `hsla(${nodeHue + 6}, 95%, 90%, ${ra.toFixed(3)})`,
              );
              wg.addColorStop(1, `hsla(${nodeHue + 6}, 90%, 88%, 0)`);
              c.fillStyle = wg;
              c.beginPath();
              c.arc(ax, ay, rr + 12, 0, Math.PI * 2);
              c.fill();
            }

            // 1:1 Self-Locator Ping Beacon (double ripple + shimmer thread to River Thames)
            if (anc.pingBeaconAge > 0) {
              const pa = Math.sin(anc.pingBeaconAge * Math.PI);
              for (let k = 0; k < 2; k++) {
                const kp = Math.min(1, anc.pingBeaconAge * 1.25 - k * 0.22);
                if (kp <= 0) continue;
                const kr = 12 + kp * 135;
                c.strokeStyle = `hsla(${nodeHue + 10}, 100%, 96%, ${((1 - kp) * 0.82).toFixed(3)})`;
                c.lineWidth = 2.0 - k * 0.6;
                c.beginPath();
                c.arc(ax, ay, kr, 0, Math.PI * 2);
                c.stroke();
              }
              const colGrad = c.createLinearGradient(ax, ay, ax, horizonY + 30);
              colGrad.addColorStop(0, `hsla(${nodeHue + 8}, 100%, 95%, ${(pa * 0.42).toFixed(3)})`);
              colGrad.addColorStop(1, `hsla(${nodeHue}, 100%, 65%, 0)`);
              c.strokeStyle = colGrad;
              c.lineWidth = 2.2;
              c.beginPath();
              c.moveTo(ax, ay);
              c.lineTo(ax, horizonY + 30);
              c.stroke();
            }

            // Subtle pinpoint light reflection on the River Thames directly below the node
            const refA = (0.12 + anc.pulse * 0.28 + (anc.pingBeaconAge > 0 ? 0.35 : 0)) * riseEase;
            for (let s = 0; s < 5; s++) {
              const frac = s / 5;
              const ry = horizonY + 10 + frac * 42;
              const rw = (5 + frac * 14) * (1 + anc.pulse * 0.8);
              const sway = Math.sin(t * 2.3 + s * 1.5 + anc.xNorm * 10) * 4;
              c.fillStyle = `hsla(${nodeHue + 4}, 100%, 82%, ${(refA * (1 - frac)).toFixed(3)})`;
              c.fillRect(ax + sway - rw * 0.5, ry, rw, 1.8);
            }
          }
          c.restore();
        }

        if (
          d.pointerDown &&
          (d.pointerFaction === "fog" || d.pointerFaction === "sun")
        ) {
          c.save();
          c.globalCompositeOperation = "screen";
          const pulse = 18 + Math.sin(t * 9) * 5 + d.sunFriction * 12;
          c.strokeStyle = `hsla(${hue + 12}, 100%, 82%, 0.48)`;
          c.lineWidth = 1.25;
          c.beginPath();
          c.arc(d.pointerX, d.pointerY, pulse, 0, Math.PI * 2);
          c.stroke();
          c.restore();
        }

        // J. FOREGROUND TREES, RAIN UMBRELLA WALKERS & TATE MODERN SUNBATHERS
        drawForegroundTrees(c, w, h, t, rainP, fogP);
        drawRainUmbrellaWalkers(c, w, h, t, dt, d.smooth.rain);
        drawEmbankmentSunbathers(c, w, h, t, d.smooth.sun);

        // Tactile edge flash recoil (screen blend; softened in sensorySafe mode)
        if (d.screenRecoil > 0.02 && !sensorySafeRef.current) {
          c.save();
          c.globalCompositeOperation = "screen";
          const rg = c.createRadialGradient(
            w * 0.5,
            h * 0.5,
            Math.min(w, h) * 0.35,
            w * 0.5,
            h * 0.5,
            Math.max(w, h) * 0.72,
          );
          rg.addColorStop(0, "rgba(255, 190, 70, 0)");
          rg.addColorStop(
            1,
            `hsla(${hue + 8}, 100%, 62%, ${(d.screenRecoil * 0.16).toFixed(3)})`,
          );
          c.fillStyle = rg;
          c.fillRect(0, 0, w, h);
          c.restore();
        }

        // Vignette
        const vig = c.createRadialGradient(
          w * 0.5,
          h * 0.5,
          Math.min(w, h) * 0.34,
          w * 0.5,
          h * 0.5,
          Math.max(w, h) * 0.78,
        );
        vig.addColorStop(0, "rgba(0,0,0,0)");
        vig.addColorStop(1, "rgba(4, 2, 0, 0.58)");
        c.fillStyle = vig;
        c.fillRect(0, 0, w, h);

        c.restore();
        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);

      return () => {
        cancelAnimationFrame(rafId);
        window.removeEventListener("resize", resize);
        glslAtmosphere?.dispose();
      };
    }, [tuningRef]);

    return (
      <canvas
        ref={canvasRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        className="stage-canvas"
        aria-label="Interactive monochrome sodium-amber London skyline and River Thames"
      />
    );
  },
);
