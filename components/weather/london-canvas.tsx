"use client";

import { useEffect, useRef } from "react";
import {
  DEFAULT_TUNING,
  clamp,
  silhouetteProgression,
  smoothstep,
  weatherIntensity,
} from "@/lib/weather/tuning";
import type {
  CastBurst,
  WeatherShares,
  WeatherTuning,
} from "@/lib/weather/types";

interface LondonCanvasProps {
  targetShares: WeatherShares;
  tuning?: WeatherTuning;
  burstsRef: React.MutableRefObject<CastBurst[]>;
  /** Wind/shake rain tilt (-1..1), driven by gusts or iPhone motion */
  rainTiltRef?: React.MutableRefObject<number>;
  /** 0..1 glow pulse triggered on local cast (replaces iOS haptics) */
  edgePulseRef?: React.MutableRefObject<number>;
  /** 0..1 Big Ben clock flash triggered on finale chime */
  bigBenFlashRef?: React.MutableRefObject<number>;
  /** 0..1 foghorn pulse for synced masthead lights */
  foghornPulseRef?: React.MutableRefObject<number>;
  /** Callback when distant Shard lightning flashes (for audio thunder) */
  onLightningFlash?: () => void;
  /** Callback on every animation frame with smoothed shares (for audio engine) */
  onFrameShares?: (shares: WeatherShares) => void;
}

interface RainDrop {
  x: number;
  y: number;
  len: number;
  speed: number;
  alpha: number;
}

interface Ripple {
  x: number;
  y: number;
  r: number;
  maxR: number;
  alpha: number;
}

interface DuckFamily {
  lane: number; // 0 = far, 1 = mid, 2 = near
  x: number;
  dir: 1 | -1;
  speed: number;
  ducklings: number;
  bobOffset: number;
  scale: number;
}

interface GhostShip {
  x: number;
  lane: number;
  dir: 1 | -1;
  speed: number;
  isBarge: boolean;
  beamPhase: number;
  beamAngleOffset: number;
  scale: number;
}

interface BirdFlock {
  x: number;
  y: number;
  speed: number;
  count: number;
  seed: number;
  scale: number;
}

interface RowingVessel {
  x: number;
  lane: number;
  dir: 1 | -1;
  speed: number;
  kind: "shell" | "sailboat";
  strokePhase: number;
  scale: number;
}

interface UmbrellaWalker {
  x: number;
  dir: 1 | -1;
  speed: number;
  stridePhase: number;
  invertTimer: number;
  scale: number;
}

interface SunPerson {
  x: number; // 0.08..0.92
  pose: "sit" | "lie" | "pint" | "stand";
  scale: number;
  facing: 1 | -1;
  swayOffset: number;
}

interface FogCloud {
  x: number;
  y: number; // 0..1 relative to sky+horizon
  rx: number;
  ry: number;
  speed: number;
  alpha: number;
  layer: "mid" | "front";
}

interface DoubleDeckerBus {
  x: number;
  dir: 1 | -1;
  speed: number;
}

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function LondonCanvas({
  targetShares,
  tuning = DEFAULT_TUNING,
  burstsRef,
  rainTiltRef,
  edgePulseRef,
  bigBenFlashRef,
  foghornPulseRef,
  onLightningFlash,
  onFrameShares,
}: LondonCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const targetSharesRef = useRef<WeatherShares>(targetShares);
  const tuningRef = useRef<WeatherTuning>(tuning);
  const onLightningRef = useRef(onLightningFlash);
  const onFrameSharesRef = useRef(onFrameShares);

  targetSharesRef.current = targetShares;
  tuningRef.current = tuning;
  onLightningRef.current = onLightningFlash;
  onFrameSharesRef.current = onFrameShares;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    // Offscreen canvas for upper scene (sky + sun + skyline) to slice-reflect in Thames
    const reflectCanvas = document.createElement("canvas");
    const reflectCtx = reflectCanvas.getContext("2d", { alpha: false });

    // Tiny tiled noise canvas for Victorian film grain
    const grainCanvas = document.createElement("canvas");
    grainCanvas.width = 128;
    grainCanvas.height = 128;
    const grainCtx = grainCanvas.getContext("2d");
    if (grainCtx) {
      const img = grainCtx.createImageData(128, 128);
      const rand = seededRand(2003);
      for (let i = 0; i < img.data.length; i += 4) {
        const v = Math.floor(rand() * 255);
        img.data[i] = v;
        img.data[i + 1] = Math.floor(v * 0.72);
        img.data[i + 2] = Math.floor(v * 0.25);
        img.data[i + 3] = 28;
      }
      grainCtx.putImageData(img, 0, 0);
    }

    const rand = seededRand(1859);

    // Pre-allocate procedural actors (zero per-frame allocations)
    const rainDrops: RainDrop[] = Array.from({ length: 320 }, () => ({
      x: rand(),
      y: rand(),
      len: 14 + rand() * 24,
      speed: 0.7 + rand() * 0.75,
      alpha: 0.22 + rand() * 0.55,
    }));

    const ripples: Ripple[] = Array.from({ length: 34 }, () => ({
      x: rand(),
      y: rand(),
      r: rand() * 18,
      maxR: 12 + rand() * 22,
      alpha: 0,
    }));

    // 7 duck families (~28 total ducks: 7 mothers + 21 ducklings)
    const duckFamilies: DuckFamily[] = [
      { lane: 1, x: 0.22, dir: 1, speed: 0.017, ducklings: 3, bobOffset: 0.2, scale: 1.0 },
      { lane: 2, x: 0.74, dir: -1, speed: 0.021, ducklings: 4, bobOffset: 1.4, scale: 1.25 },
      { lane: 0, x: 0.45, dir: 1, speed: 0.012, ducklings: 2, bobOffset: 2.1, scale: 0.72 },
      { lane: 1, x: 0.88, dir: -1, speed: 0.016, ducklings: 3, bobOffset: 3.3, scale: 0.95 },
      { lane: 2, x: 0.12, dir: 1, speed: 0.024, ducklings: 3, bobOffset: 4.5, scale: 1.32 },
      { lane: 0, x: 0.62, dir: -1, speed: 0.013, ducklings: 3, bobOffset: 5.1, scale: 0.76 },
      { lane: 1, x: 0.36, dir: 1, speed: 0.019, ducklings: 3, bobOffset: 0.8, scale: 1.08 },
    ];

    // 6 ghost ships & barges with volumetric searchlights
    const ghostShips: GhostShip[] = [
      { x: 0.25, lane: 1, dir: 1, speed: 0.014, isBarge: false, beamPhase: 0.4, beamAngleOffset: 0.0, scale: 1.0 },
      { x: 0.78, lane: 0, dir: -1, speed: 0.011, isBarge: true, beamPhase: 1.9, beamAngleOffset: 0.2, scale: 0.86 },
      { x: 0.56, lane: 2, dir: 1, speed: 0.016, isBarge: false, beamPhase: 3.1, beamAngleOffset: -0.15, scale: 1.18 },
      { x: 0.12, lane: 0, dir: -1, speed: 0.012, isBarge: false, beamPhase: 4.3, beamAngleOffset: 0.1, scale: 0.8 },
      { x: 0.92, lane: 1, dir: -1, speed: 0.013, isBarge: true, beamPhase: 5.2, beamAngleOffset: -0.22, scale: 1.05 },
      { x: 0.41, lane: 2, dir: 1, speed: 0.015, isBarge: true, beamPhase: 2.5, beamAngleOffset: 0.18, scale: 1.24 },
    ];

    // 3 flocks totaling 22 birds crossing the glowing sun disc
    const birdFlocks: BirdFlock[] = [
      { x: 0.18, y: 0.28, speed: 0.042, count: 6, seed: 11, scale: 1.0 },
      { x: 0.65, y: 0.22, speed: 0.036, count: 8, seed: 29, scale: 0.82 },
      { x: -0.15, y: 0.35, speed: 0.048, count: 8, seed: 47, scale: 1.15 },
    ];

    // 3 Thames rowing vessels (four-oared shells & sailboats)
    const rowingVessels: RowingVessel[] = [
      { x: 0.3, lane: 1, dir: 1, speed: 0.025, kind: "shell", strokePhase: 0.0, scale: 1.0 },
      { x: 0.72, lane: 0, dir: -1, speed: 0.015, kind: "sailboat", strokePhase: 1.2, scale: 0.88 },
      { x: 0.1, lane: 2, dir: 1, speed: 0.029, kind: "shell", strokePhase: 2.7, scale: 1.18 },
    ];

    // 4 embankment umbrella walkers
    const umbrellaWalkers: UmbrellaWalker[] = [
      { x: 0.24, dir: 1, speed: 0.026, stridePhase: 0.3, invertTimer: 0, scale: 1.0 },
      { x: 0.74, dir: -1, speed: 0.023, stridePhase: 1.8, invertTimer: 0, scale: 0.94 },
      { x: 0.48, dir: 1, speed: 0.028, stridePhase: 3.1, invertTimer: 0, scale: 1.05 },
      { x: 0.86, dir: -1, speed: 0.021, stridePhase: 4.6, invertTimer: 0, scale: 0.92 },
    ];

    // 22 Tate Modern embankment silhouettes (sitting, lying back gazing at sun, raising pints)
    const sunPoses: Array<SunPerson["pose"]> = [
      "lie",
      "sit",
      "pint",
      "sit",
      "lie",
      "pint",
      "stand",
      "sit",
      "pint",
      "lie",
      "sit",
      "pint",
      "stand",
      "lie",
      "sit",
      "pint",
      "sit",
      "lie",
      "pint",
      "stand",
      "sit",
      "pint",
    ];
    const sunCrowd: SunPerson[] = sunPoses.map((pose, idx) => ({
      x: 0.11 + ((idx * 0.37 + 0.07) % 0.78),
      pose,
      scale: 0.85 + rand() * 0.28,
      facing: rand() > 0.5 ? 1 : -1,
      swayOffset: rand() * Math.PI * 2,
    }));

    // Fog banks
    const fogClouds: FogCloud[] = Array.from({ length: 18 }, (_, i) => ({
      x: rand(),
      y: 0.16 + rand() * 0.58,
      rx: 0.22 + rand() * 0.28,
      ry: 0.08 + rand() * 0.14,
      speed: (0.006 + rand() * 0.012) * (i % 2 === 0 ? 1 : -1),
      alpha: 0.18 + rand() * 0.22,
      layer: i < 11 ? "mid" : "front",
    }));

    // Distant double-decker buses in heavy rain traffic
    const buses: DoubleDeckerBus[] = [
      { x: 0.18, dir: 1, speed: 0.011 },
      { x: 0.52, dir: 1, speed: 0.009 },
      { x: 0.79, dir: -1, speed: 0.01 },
    ];

    // Smoothed shares
    const smoothShares: WeatherShares = {
      rain: targetSharesRef.current.rain,
      fog: targetSharesRef.current.fog,
      sun: targetSharesRef.current.sun,
    };

    let width = 1;
    let height = 1;
    let dpr = 1;

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, window.innerWidth);
      height = Math.max(1, window.innerHeight);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      // Half-res reflection buffer for fast Thames slice sampling
      reflectCanvas.width = Math.max(1, Math.floor(width * 0.5));
      reflectCanvas.height = Math.max(1, Math.floor(height * 0.5));
    };

    resize();
    window.addEventListener("resize", resize);

    let rafId = 0;
    let lastNow = performance.now();
    let elapsed = 0;
    let lightningFlash = 0;
    let nextLightningAt = 3.5;

    const drawBigBenClock = (
      c: CanvasRenderingContext2D,
      cx: number,
      cy: number,
      r: number,
      glowAlpha: number,
      flashBoost: number,
    ) => {
      c.save();
      const totalGlow = clamp(glowAlpha + flashBoost * 0.75, 0, 1.4);
      const halo = c.createRadialGradient(cx, cy, r * 0.3, cx, cy, r * (3.6 + flashBoost * 4.2));
      halo.addColorStop(0, `rgba(255, 214, 128, ${clamp(0.85 * totalGlow, 0, 1)})`);
      halo.addColorStop(0.35, `rgba(255, 168, 48, ${clamp(0.38 * totalGlow, 0, 0.85)})`);
      halo.addColorStop(1, "rgba(255, 140, 20, 0)");
      c.fillStyle = halo;
      c.beginPath();
      c.arc(cx, cy, r * (3.6 + flashBoost * 4.2), 0, Math.PI * 2);
      c.fill();

      c.fillStyle = `rgba(255, 224, 148, ${clamp(0.92 * totalGlow, 0.35, 1)})`;
      c.beginPath();
      c.arc(cx, cy, r, 0, Math.PI * 2);
      c.fill();

      // Subtle clock hands (real London time)
      const now = new Date();
      const minAngle = ((now.getUTCMinutes() / 60) * Math.PI * 2) - Math.PI / 2;
      const hrAngle = (((now.getUTCHours() % 12) / 12 + now.getUTCMinutes() / 720) * Math.PI * 2) - Math.PI / 2;
      c.strokeStyle = "#160d04";
      c.lineWidth = Math.max(1, r * 0.14);
      c.lineCap = "round";
      c.beginPath();
      c.moveTo(cx, cy);
      c.lineTo(cx + Math.cos(hrAngle) * r * 0.54, cy + Math.sin(hrAngle) * r * 0.54);
      c.moveTo(cx, cy);
      c.lineTo(cx + Math.cos(minAngle) * r * 0.78, cy + Math.sin(minAngle) * r * 0.78);
      c.stroke();
      c.restore();
    };

    const drawSkyline = (
      c: CanvasRenderingContext2D,
      w: number,
      horizonY: number,
      t: number,
      sunInt: number,
      rainInt: number,
      rainShare: number,
      bigBenFlash: number,
      scaleUnit: number,
    ) => {
      c.save();

      // Subtle backlit golden rim along skyline in Sun
      if (sunInt > 0.05) {
        c.shadowColor = `rgba(255, 198, 92, ${clamp(sunInt * 0.85, 0, 0.85)})`;
        c.shadowBlur = 10 + sunInt * 16;
      }

      c.fillStyle = "#060402";

      // 1. Continuous distant bankside silhouette base
      c.beginPath();
      c.moveTo(0, horizonY + 2);
      c.lineTo(0, horizonY - scaleUnit * 16);
      const blocks = [
        [0.03, 22], [0.06, 18], [0.09, 30], [0.12, 24],
        [0.21, 20], [0.25, 17], [0.35, 22], [0.39, 18],
        [0.52, 25], [0.55, 21], [0.65, 28], [0.68, 22],
        [0.77, 32], [0.80, 24], [0.89, 26], [0.94, 20], [1.0, 18],
      ];
      for (const [bx, bh] of blocks) {
        c.lineTo(bx * w, horizonY - scaleUnit * bh);
      }
      c.lineTo(w, horizonY + 2);
      c.closePath();
      c.fill();

      // 2. Palace of Westminster & Elizabeth Tower (Big Ben)
      const westX = w * 0.155;
      const bbW = scaleUnit * 15;
      const bbH = scaleUnit * 124;
      // Palace main body + Victoria Tower left
      c.fillRect(westX - scaleUnit * 82, horizonY - scaleUnit * 44, scaleUnit * 78, scaleUnit * 45);
      // Victoria Tower
      c.fillRect(westX - scaleUnit * 84, horizonY - scaleUnit * 82, scaleUnit * 18, scaleUnit * 83);
      // Gothic pinnacle spires on Palace
      for (let i = 0; i < 6; i++) {
        const sx = westX - scaleUnit * 62 + i * scaleUnit * 11;
        c.beginPath();
        c.moveTo(sx - scaleUnit * 2.2, horizonY - scaleUnit * 44);
        c.lineTo(sx, horizonY - scaleUnit * 57);
        c.lineTo(sx + scaleUnit * 2.2, horizonY - scaleUnit * 44);
        c.fill();
      }
      // Elizabeth Tower shaft
      c.fillRect(westX - bbW * 0.5, horizonY - bbH, bbW, bbH + 2);
      // Clock housing overhang
      const clockY = horizonY - bbH + scaleUnit * 14;
      c.fillRect(westX - bbW * 0.62, clockY - scaleUnit * 11, bbW * 1.24, scaleUnit * 22);
      // Steep pyramidal belfry roof + needle spire
      c.beginPath();
      c.moveTo(westX - bbW * 0.64, clockY - scaleUnit * 11);
      c.lineTo(westX - bbW * 0.28, clockY - scaleUnit * 32);
      c.lineTo(westX, clockY - scaleUnit * 52);
      c.lineTo(westX + bbW * 0.28, clockY - scaleUnit * 32);
      c.lineTo(westX + bbW * 0.64, clockY - scaleUnit * 11);
      c.closePath();
      c.fill();

      // 3. London Eye (slowly rotating)
      const eyeX = w * 0.285;
      const eyeR = scaleUnit * 54;
      const eyeY = horizonY - eyeR - scaleUnit * 14;
      c.save();
      c.strokeStyle = "#060402";
      // A-frame legs
      c.lineWidth = Math.max(2, scaleUnit * 3.2);
      c.beginPath();
      c.moveTo(eyeX - eyeR * 0.5, horizonY + 2);
      c.lineTo(eyeX, eyeY);
      c.lineTo(eyeX + eyeR * 0.42, horizonY + 2);
      c.stroke();
      // Outer & inner rim
      c.lineWidth = Math.max(1.8, scaleUnit * 2.6);
      c.beginPath();
      c.arc(eyeX, eyeY, eyeR, 0, Math.PI * 2);
      c.stroke();
      c.lineWidth = Math.max(1, scaleUnit * 1.1);
      c.beginPath();
      c.arc(eyeX, eyeY, eyeR * 0.88, 0, Math.PI * 2);
      c.stroke();
      // Rotating spokes + 24 passenger capsules
      const wheelRot = t * 0.085;
      c.lineWidth = Math.max(0.7, scaleUnit * 0.75);
      for (let i = 0; i < 24; i++) {
        const ang = wheelRot + (i / 24) * Math.PI * 2;
        const px = eyeX + Math.cos(ang) * eyeR;
        const py = eyeY + Math.sin(ang) * eyeR;
        if (i % 2 === 0) {
          c.beginPath();
          c.moveTo(eyeX, eyeY);
          c.lineTo(px, py);
          c.stroke();
        }
        c.fillStyle = "#060402";
        c.beginPath();
        c.ellipse(px, py, scaleUnit * 2.9, scaleUnit * 2.0, 0, 0, Math.PI * 2);
        c.fill();
      }
      c.restore();

      // 4. Tate Modern (Bankside Power Station + iconic central chimney)
      const tateX = w * 0.435;
      const tateW = scaleUnit * 84;
      const tateH = scaleUnit * 38;
      c.fillRect(tateX - tateW * 0.5, horizonY - tateH, tateW, tateH + 2);
      // Central chimney tower
      const chimW = scaleUnit * 13;
      const chimH = scaleUnit * 98;
      c.fillRect(tateX - chimW * 0.5, horizonY - chimH, chimW, chimH + 2);
      // Subtle translucent Swiss Light amber top on Tate Modern chimney
      c.save();
      c.shadowBlur = 0;
      c.fillStyle = `rgba(255, 196, 88, ${0.42 + sunInt * 0.35})`;
      c.fillRect(tateX - chimW * 0.38, horizonY - chimH + scaleUnit * 2.5, chimW * 0.76, scaleUnit * 4.5);
      c.restore();

      // 5. St Paul's Cathedral
      const stpX = w * 0.585;
      const domeR = scaleUnit * 32;
      const drumH = scaleUnit * 44;
      // Nave base
      c.fillRect(stpX - scaleUnit * 54, horizonY - scaleUnit * 30, scaleUnit * 108, scaleUnit * 32);
      // Drum
      c.fillRect(stpX - domeR * 0.92, horizonY - drumH - scaleUnit * 24, domeR * 1.84, drumH);
      // Grand Dome
      c.beginPath();
      c.arc(stpX, horizonY - drumH - scaleUnit * 20, domeR, Math.PI, 0);
      c.closePath();
      c.fill();
      // Lantern + cross
      c.fillRect(stpX - scaleUnit * 4.5, horizonY - drumH - domeR - scaleUnit * 34, scaleUnit * 9, scaleUnit * 18);
      c.fillRect(stpX - scaleUnit * 1.2, horizonY - drumH - domeR - scaleUnit * 45, scaleUnit * 2.4, scaleUnit * 13);
      c.fillRect(stpX - scaleUnit * 4.2, horizonY - drumH - domeR - scaleUnit * 41, scaleUnit * 8.4, scaleUnit * 2.2);
      // Flanking West Towers
      for (const side of [-1, 1]) {
        const tx = stpX + side * scaleUnit * 39;
        c.fillRect(tx - scaleUnit * 5.5, horizonY - scaleUnit * 62, scaleUnit * 11, scaleUnit * 64);
        c.beginPath();
        c.moveTo(tx - scaleUnit * 5.5, horizonY - scaleUnit * 62);
        c.lineTo(tx, horizonY - scaleUnit * 76);
        c.lineTo(tx + scaleUnit * 5.5, horizonY - scaleUnit * 62);
        c.fill();
      }

      // 6. The Gherkin (30 St Mary Axe)
      const gherkX = w * 0.725;
      const gherkW = scaleUnit * 25;
      const gherkH = scaleUnit * 132;
      c.beginPath();
      c.moveTo(gherkX - gherkW * 0.42, horizonY + 2);
      c.bezierCurveTo(
        gherkX - gherkW * 0.72,
        horizonY - gherkH * 0.48,
        gherkX - gherkW * 0.48,
        horizonY - gherkH * 0.9,
        gherkX,
        horizonY - gherkH,
      );
      c.bezierCurveTo(
        gherkX + gherkW * 0.48,
        horizonY - gherkH * 0.9,
        gherkX + gherkW * 0.72,
        horizonY - gherkH * 0.48,
        gherkX + gherkW * 0.42,
        horizonY + 2,
      );
      c.closePath();
      c.fill();

      // Subtle Gherkin spiral glass glint
      c.save();
      c.shadowBlur = 0;
      c.strokeStyle = `rgba(255, 190, 82, ${0.09 + sunInt * 0.16})`;
      c.lineWidth = Math.max(0.6, scaleUnit * 0.7);
      for (let i = 1; i <= 5; i++) {
        const gy = horizonY - gherkH * (i / 6.2);
        const halfW = gherkW * 0.44 * Math.sin((i / 6.2) * Math.PI);
        c.beginPath();
        c.moveTo(gherkX - halfW, gy + scaleUnit * 6);
        c.lineTo(gherkX + halfW, gy - scaleUnit * 6);
        c.stroke();
      }
      c.restore();

      // 7. The Shard (tall tapering glass splinter + blinking aviation beacon)
      const shardX = w * 0.845;
      const shardW = scaleUnit * 44;
      const shardH = scaleUnit * 208;
      c.beginPath();
      c.moveTo(shardX - shardW * 0.5, horizonY + 2);
      c.lineTo(shardX - shardW * 0.08, horizonY - shardH * 0.93);
      c.lineTo(shardX - shardW * 0.02, horizonY - shardH);
      c.lineTo(shardX + shardW * 0.04, horizonY - shardH * 0.91);
      c.lineTo(shardX + shardW * 0.1, horizonY - shardH * 0.96);
      c.lineTo(shardX + shardW * 0.5, horizonY + 2);
      c.closePath();
      c.fill();

      c.shadowBlur = 0;

      // Shard blinking sodium aviation beacon
      const beaconPulse = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(t * 2.6), 3);
      const beaconY = horizonY - shardH - scaleUnit * 2;
      const bGrad = c.createRadialGradient(shardX, beaconY, 0, shardX, beaconY, scaleUnit * 10);
      bGrad.addColorStop(0, `rgba(255, 224, 140, ${beaconPulse})`);
      bGrad.addColorStop(0.35, `rgba(255, 158, 32, ${beaconPulse * 0.45})`);
      bGrad.addColorStop(1, "rgba(255, 140, 20, 0)");
      c.fillStyle = bGrad;
      c.beginPath();
      c.arc(shardX, beaconY, scaleUnit * 10, 0, Math.PI * 2);
      c.fill();

      // Big Ben glowing clockface
      drawBigBenClock(c, westX, clockY, scaleUnit * 5.2, 0.9, bigBenFlash);

      // Double-decker buses crawling in traffic across far bank when rain > 38%
      if (rainShare > 0.38) {
        const busVis = smoothstep(0.38, 0.52, rainShare);
        for (const bus of buses) {
          const bx = bus.x * w;
          const bw = scaleUnit * 24;
          const bh = scaleUnit * 11;
          const by = horizonY - bh - scaleUnit * 1.5;
          c.fillStyle = "#080502";
          c.fillRect(bx - bw * 0.5, by, bw, bh);
          // Warm glowing upper & lower deck windows
          c.fillStyle = `rgba(255, 192, 76, ${0.72 * busVis})`;
          for (let row = 0; row < 2; row++) {
            const wy = by + scaleUnit * (1.8 + row * 4.4);
            for (let col = 0; col < 5; col++) {
              const wx = bx - bw * 0.42 + col * (bw * 0.175);
              c.fillRect(wx, wy, bw * 0.12, scaleUnit * 2.4);
            }
          }
          // Headlight cone
          const hx = bx + bus.dir * bw * 0.52;
          const hGrad = c.createRadialGradient(hx, by + bh * 0.7, 0, hx, by + bh * 0.7, scaleUnit * 14);
          hGrad.addColorStop(0, `rgba(255, 220, 130, ${0.65 * busVis})`);
          hGrad.addColorStop(1, "rgba(255, 180, 60, 0)");
          c.fillStyle = hGrad;
          c.beginPath();
          c.arc(hx, by + bh * 0.7, scaleUnit * 14, 0, Math.PI * 2);
          c.fill();
        }
      }

      // Subtle distant river-wall bridge arches along horizon
      c.fillStyle = "#060402";
      c.fillRect(0, horizonY - scaleUnit * 3, w, scaleUnit * 4);
      // Tiny amber embankment fairy-dots along far shore
      const farLightAlpha = clamp(0.45 - rainInt * 0.15, 0.15, 0.5);
      c.fillStyle = `rgba(255, 184, 72, ${farLightAlpha})`;
      const lampStep = Math.max(26, w / 34);
      for (let lx = lampStep * 0.5; lx < w; lx += lampStep) {
        c.beginPath();
        c.arc(lx, horizonY - scaleUnit * 3.5, Math.max(0.8, scaleUnit * 0.9), 0, Math.PI * 2);
        c.fill();
      }

      c.restore();
    };

    const drawLondonPlaneTree = (
      c: CanvasRenderingContext2D,
      side: "left" | "right",
      w: number,
      h: number,
      embankmentY: number,
      t: number,
      windAmp: number,
    ) => {
      c.save();
      const s = Math.min(w, h) / 760;
      const baseX = side === "left" ? -w * 0.015 : w * 1.015;
      const dir = side === "left" ? 1 : -1;
      const sway = Math.sin(t * (1.2 + windAmp * 2.2) + (side === "left" ? 0 : 1.7)) * (4 + windAmp * 14) * s;

      c.fillStyle = "#040301";
      c.strokeStyle = "#040301";
      c.lineCap = "round";

      // Gnarled trunk
      c.lineWidth = 24 * s;
      c.beginPath();
      c.moveTo(baseX, h + 10);
      c.quadraticCurveTo(baseX + dir * 24 * s, embankmentY - 40 * s, baseX + dir * 48 * s + sway * 0.3, embankmentY - 190 * s);
      c.stroke();

      // Main reaching boughs
      const branches = [
        { ox: 42, oy: -175, tx: 145, ty: -290, bw: 11 },
        { ox: 36, oy: -135, tx: 165, ty: -185, bw: 8 },
        { ox: 48, oy: -185, tx: 95, ty: -340, bw: 9 },
        { ox: 28, oy: -95, tx: 118, ty: -115, bw: 6 },
      ];

      for (let i = 0; i < branches.length; i++) {
        const b = branches[i];
        const bSway = sway * (0.7 + i * 0.18);
        const startX = baseX + dir * b.ox * s;
        const startY = embankmentY + b.oy * s;
        const endX = baseX + dir * b.tx * s + bSway;
        const endY = embankmentY + b.ty * s + Math.abs(bSway) * 0.18;

        c.lineWidth = b.bw * s;
        c.beginPath();
        c.moveTo(startX, startY);
        c.quadraticCurveTo(
          (startX + endX) * 0.5,
          (startY + endY) * 0.5 - 16 * s,
          endX,
          endY,
        );
        c.stroke();

        // Dappled London Plane foliage clusters
        const clusters = [
          [0, 0, 34],
          [-26, 12, 26],
          [22, 16, 24],
          [-10, -22, 28],
          [28, -8, 22],
        ];
        for (let k = 0; k < clusters.length; k++) {
          const [cx, cy, cr] = clusters[k];
          const leafJiggle = Math.sin(t * (2.1 + windAmp * 3.5) + i * 2.1 + k) * (1.8 + windAmp * 5) * s;
          c.beginPath();
          c.ellipse(
            endX + dir * cx * s + leafJiggle,
            endY + cy * s,
            cr * s,
            cr * 0.68 * s,
            (dir * 0.25) + leafJiggle * 0.01,
            0,
            Math.PI * 2,
          );
          c.fill();
        }
      }

      c.restore();
    };

    const drawVictorianLamppost = (
      c: CanvasRenderingContext2D,
      x: number,
      embankmentY: number,
      s: number,
      fogInt: number,
      sunInt: number,
    ) => {
      c.save();
      const postH = 88 * s;
      const topY = embankmentY - postH;

      // Expanding sodium lantern halo (swells dramatically in Victorian fog)
      const haloR = (38 + fogInt * 118 + sunInt * 14) * s;
      const haloAlpha = clamp(0.36 + fogInt * 0.42 - sunInt * 0.12, 0.18, 0.85);
      const halo = c.createRadialGradient(x, topY, 2 * s, x, topY, haloR);
      halo.addColorStop(0, `rgba(255, 222, 138, ${clamp(haloAlpha * 1.35, 0, 0.96)})`);
      halo.addColorStop(0.28, `rgba(255, 174, 48, ${haloAlpha * 0.65})`);
      halo.addColorStop(0.65, `rgba(255, 136, 20, ${haloAlpha * 0.22})`);
      halo.addColorStop(1, "rgba(255, 120, 10, 0)");
      c.fillStyle = halo;
      c.beginPath();
      c.arc(x, topY, haloR, 0, Math.PI * 2);
      c.fill();

      // Ornate cast-iron post silhouette
      c.fillStyle = "#050301";
      c.fillRect(x - 2.2 * s, topY + 6 * s, 4.4 * s, postH);
      // Base pedestal
      c.fillRect(x - 5.2 * s, embankmentY - 16 * s, 10.4 * s, 18 * s);
      // Crossbar
      c.fillRect(x - 8 * s, topY + 14 * s, 16 * s, 2.2 * s);
      // Victorian hexagonal lantern cap
      c.beginPath();
      c.moveTo(x - 7 * s, topY - 4 * s);
      c.lineTo(x, topY - 12 * s);
      c.lineTo(x + 7 * s, topY - 4 * s);
      c.closePath();
      c.fill();
      // Glowing glass core
      c.fillStyle = "rgba(255, 232, 166, 0.95)";
      c.beginPath();
      c.moveTo(x - 5 * s, topY - 4 * s);
      c.lineTo(x + 5 * s, topY - 4 * s);
      c.lineTo(x + 3.4 * s, topY + 6 * s);
      c.lineTo(x - 3.4 * s, topY + 6 * s);
      c.closePath();
      c.fill();
      c.restore();
    };

    const drawDuck = (
      c: CanvasRenderingContext2D,
      x: number,
      y: number,
      dir: 1 | -1,
      size: number,
    ) => {
      c.save();
      c.translate(x, y);
      c.scale(dir, 1);
      c.fillStyle = "#050301";
      // Body
      c.beginPath();
      c.ellipse(0, 0, size * 1.1, size * 0.58, 0, 0, Math.PI * 2);
      c.fill();
      // Tail flick
      c.beginPath();
      c.moveTo(-size * 0.8, 0);
      c.lineTo(-size * 1.45, -size * 0.45);
      c.lineTo(-size * 0.5, -size * 0.28);
      c.fill();
      // Neck + head
      c.beginPath();
      c.arc(size * 0.95, -size * 0.72, size * 0.46, 0, Math.PI * 2);
      c.fill();
      c.fillRect(size * 0.62, -size * 0.68, size * 0.45, size * 0.6);
      // Bill
      c.beginPath();
      c.moveTo(size * 1.3, -size * 0.8);
      c.lineTo(size * 1.82, -size * 0.62);
      c.lineTo(size * 1.3, -size * 0.5);
      c.fill();
      c.restore();
    };

    const render = (now: number) => {
      const dt = clamp((now - lastNow) / 1000, 0.001, 0.05);
      lastNow = now;
      elapsed += dt;

      const tun = tuningRef.current;
      const target = targetSharesRef.current;
      const lerpAlpha = 1 - Math.exp(-tun.transitionSpeed * dt);
      smoothShares.rain += (target.rain - smoothShares.rain) * lerpAlpha;
      smoothShares.fog += (target.fog - smoothShares.fog) * lerpAlpha;
      smoothShares.sun += (target.sun - smoothShares.sun) * lerpAlpha;

      onFrameSharesRef.current?.(smoothShares);

      // Squared contrast intensities (smoothly 0 below 15%)
      const rainInt = weatherIntensity(smoothShares.rain, tun);
      const fogInt = weatherIntensity(smoothShares.fog, tun);
      const sunInt = weatherIntensity(smoothShares.sun, tun);

      // Progressive living silhouette levels (starting sharply at 18%)
      const rainProg = silhouetteProgression(smoothShares.rain, tun.spawnThreshold);
      const fogProg = silhouetteProgression(smoothShares.fog, tun.spawnThreshold);
      const sunProg = silhouetteProgression(smoothShares.sun, tun.spawnThreshold);

      // Decay external/shared refs smoothly
      const rainTilt = rainTiltRef ? rainTiltRef.current : 0;
      if (rainTiltRef) {
        rainTiltRef.current *= Math.exp(-2.8 * dt);
      }
      const edgePulse = edgePulseRef ? edgePulseRef.current : 0;
      if (edgePulseRef && edgePulseRef.current > 0.001) {
        edgePulseRef.current = Math.max(0, edgePulseRef.current - dt * 2.6);
      }
      const bigBenFlash = bigBenFlashRef ? bigBenFlashRef.current : 0;
      if (bigBenFlashRef && bigBenFlashRef.current > 0.001) {
        bigBenFlashRef.current = Math.max(0, bigBenFlashRef.current - dt * 0.85);
      }
      const foghornPulse = foghornPulseRef ? foghornPulseRef.current : 0;
      if (foghornPulseRef && foghornPulseRef.current > 0.001) {
        foghornPulseRef.current = Math.max(0, foghornPulseRef.current - dt * 0.7);
      }

      // Distant amber sheet lightning behind The Shard when rain > 65%
      if (smoothShares.rain > 0.65 && elapsed >= nextLightningAt) {
        lightningFlash = 0.85 + Math.random() * 0.35;
        nextLightningAt = elapsed + 4.8 + Math.random() * 6.5;
        onLightningRef.current?.();
      }
      if (lightningFlash > 0.001) {
        lightningFlash *= Math.exp(-11.5 * dt);
      }

      const w = width;
      const h = height;
      const horizonY = Math.round(h * 0.565);
      const embankmentY = Math.round(h * 0.885);
      const scaleUnit = Math.min(w, h) / 680;
      const windAmp = clamp(0.18 + rainInt * 1.15 + Math.abs(rainTilt) * 0.9, 0.15, 2.0);

      // === 1. DRAW UPPER SCENE TO OFFSCREEN BUFFER (FOR THAMES SLICE REFLECTION) ===
      const rw = reflectCanvas.width;
      const rh = reflectCanvas.height;
      const rHorizonY = Math.round(rh * 0.565);

      const drawUpperScene = (
        targetCtx: CanvasRenderingContext2D,
        tw: number,
        th: number,
        tHorizon: number,
        tScale: number,
      ) => {
        // Strict monochrome sodium-lamp sky palette
        const skyGrad = targetCtx.createLinearGradient(0, 0, 0, tHorizon);

        // Top zenith darkness (deep obsidian in rain, muted ochre-brown in fog, warm dark amber in sun)
        const topR = Math.round(11 + fogInt * 42 + sunInt * 34 - rainInt * 6);
        const topG = Math.round(7 + fogInt * 28 + sunInt * 21 - rainInt * 4);
        const topB = Math.round(3 + fogInt * 7 + sunInt * 4 - rainInt * 2);

        // Mid sky
        const midR = Math.round(48 + sunInt * 125 + fogInt * 88 - rainInt * 26);
        const midG = Math.round(28 + sunInt * 78 + fogInt * 58 - rainInt * 16);
        const midB = Math.round(6 + sunInt * 16 + fogInt * 14 - rainInt * 4);

        // Horizon sodium glow
        const horR = Math.round(142 + sunInt * 112 + fogInt * 65 - rainInt * 72);
        const horG = Math.round(86 + sunInt * 96 + fogInt * 46 - rainInt * 44);
        const horB = Math.round(18 + sunInt * 32 + fogInt * 16 - rainInt * 12);

        skyGrad.addColorStop(0, `rgb(${clamp(topR, 4, 255)}, ${clamp(topG, 3, 255)}, ${clamp(topB, 1, 255)})`);
        skyGrad.addColorStop(0.54, `rgb(${clamp(midR, 10, 255)}, ${clamp(midG, 6, 255)}, ${clamp(midB, 2, 255)})`);
        skyGrad.addColorStop(1, `rgb(${clamp(horR, 24, 255)}, ${clamp(horG, 14, 255)}, ${clamp(horB, 4, 255)})`);
        targetCtx.fillStyle = skyGrad;
        targetCtx.fillRect(0, 0, tw, tHorizon + 4);

        // Distant lightning behind The Shard (> 65% rain)
        if (lightningFlash > 0.02) {
          const lx = tw * 0.845;
          const ly = tHorizon - tScale * 140;
          const lGrad = targetCtx.createRadialGradient(lx, ly, 0, lx, ly, tw * 0.34);
          lGrad.addColorStop(0, `rgba(255, 226, 152, ${clamp(lightningFlash * 0.55, 0, 0.72)})`);
          lGrad.addColorStop(0.45, `rgba(255, 168, 52, ${clamp(lightningFlash * 0.25, 0, 0.4)})`);
          lGrad.addColorStop(1, "rgba(255, 140, 20, 0)");
          targetCtx.fillStyle = lGrad;
          targetCtx.fillRect(0, 0, tw, tHorizon);
        }

        // Giant Olafur Eliasson Sodium Sun Disc
        const sunX = tw * 0.51;
        const sunBaseR = Math.min(tw, th) * (0.13 + sunInt * 0.13 * tun.sunRadiance - rainInt * 0.05);
        const sunY = tHorizon - sunBaseR * (0.48 + sunInt * 0.24 - rainInt * 0.18);
        const sunAlpha = clamp(0.62 + sunInt * 0.38 - rainInt * 0.44 - fogInt * 0.18, 0.14, 1);

        // Wide Turbine Hall atmospheric corona
        const coronaR = sunBaseR * (2.6 + sunInt * 1.9 + fogInt * 0.9);
        const corona = targetCtx.createRadialGradient(sunX, sunY, sunBaseR * 0.25, sunX, sunY, coronaR);
        corona.addColorStop(0, `rgba(255, 224, 138, ${clamp(sunAlpha * (0.72 + sunInt * 0.28), 0, 0.95)})`);
        corona.addColorStop(0.32, `rgba(255, 174, 48, ${clamp(sunAlpha * (0.42 + sunInt * 0.25), 0, 0.72)})`);
        corona.addColorStop(0.7, `rgba(210, 114, 18, ${clamp(sunAlpha * 0.14, 0, 0.32)})`);
        corona.addColorStop(1, "rgba(180, 90, 10, 0)");
        targetCtx.fillStyle = corona;
        targetCtx.fillRect(0, 0, tw, tHorizon + 4);

        // Rotating God-Rays in Sun mode
        if (sunInt > 0.04) {
          targetCtx.save();
          targetCtx.translate(sunX, sunY);
          targetCtx.rotate(elapsed * 0.055);
          const rayCount = 16;
          for (let i = 0; i < rayCount; i++) {
            const ang = (i / rayCount) * Math.PI * 2;
            const rayLen = coronaR * (0.9 + 0.25 * Math.sin(elapsed * 0.7 + i));
            const spread = 0.045 + 0.025 * Math.sin(i * 1.9);
            const rGrad = targetCtx.createRadialGradient(0, 0, sunBaseR * 0.7, 0, 0, rayLen);
            rGrad.addColorStop(0, `rgba(255, 222, 132, ${clamp(sunInt * 0.24 * tun.sunRadiance, 0, 0.32)})`);
            rGrad.addColorStop(1, "rgba(255, 170, 40, 0)");
            targetCtx.fillStyle = rGrad;
            targetCtx.beginPath();
            targetCtx.moveTo(0, 0);
            targetCtx.arc(0, 0, rayLen, ang - spread, ang + spread);
            targetCtx.closePath();
            targetCtx.fill();
          }
          targetCtx.restore();
        }

        // Crisp glowing Eliasson sun disc core
        const discGrad = targetCtx.createRadialGradient(sunX, sunY, 0, sunX, sunY, sunBaseR);
        discGrad.addColorStop(0, `rgba(255, 244, 204, ${clamp(sunAlpha * (0.92 + sunInt * 0.08), 0.18, 1)})`);
        discGrad.addColorStop(0.76, `rgba(255, 198, 86, ${clamp(sunAlpha * 0.86, 0.14, 0.96)})`);
        discGrad.addColorStop(0.96, `rgba(255, 166, 38, ${clamp(sunAlpha * 0.45, 0.06, 0.6)})`);
        discGrad.addColorStop(1, "rgba(255, 150, 20, 0)");
        targetCtx.fillStyle = discGrad;
        targetCtx.beginPath();
        targetCtx.arc(sunX, sunY, sunBaseR, 0, Math.PI * 2);
        targetCtx.fill();

        // Sun Flocks of Birds crossing the glowing sun disc (18% -> up to 3 flocks / 22 birds)
        if (sunProg > 0) {
          const activeFlocks = sunProg < 0.35 ? 1 : sunProg < 0.7 ? 2 : 3;
          const totalBirdBudget = Math.round(3 + sunProg * 19); // 3..22 birds
          let birdsDrawn = 0;

          targetCtx.save();
          targetCtx.strokeStyle = "#070401";
          targetCtx.lineCap = "round";

          for (let f = 0; f < activeFlocks; f++) {
            const flock = birdFlocks[f];
            const flockCap = Math.min(flock.count, totalBirdBudget - birdsDrawn);
            if (flockCap <= 0) break;

            for (let b = 0; b < flockCap; b++) {
              const bSeed = flock.seed + b * 7.3;
              const offX = (Math.sin(bSeed * 1.7) * 0.065 + b * 0.011) * tw;
              const offY = (Math.cos(bSeed * 2.3) * 0.045 - b * 0.008) * th;
              const bx = ((flock.x * tw + offX) % (tw * 1.24)) - tw * 0.12;
              const by = flock.y * th + offY - (bx / tw) * th * 0.12;
              if (by > tHorizon - 8) continue;

              const span = (5.5 + (b % 3) * 1.6) * flock.scale * tScale;
              const flap = Math.sin(elapsed * (6.8 + (b % 4) * 0.7) + bSeed) * span * 0.55;
              targetCtx.lineWidth = Math.max(1, 1.5 * flock.scale * tScale);
              targetCtx.beginPath();
              targetCtx.moveTo(bx - span, by - flap);
              targetCtx.quadraticCurveTo(bx - span * 0.35, by - span * 0.35, bx, by);
              targetCtx.quadraticCurveTo(bx + span * 0.35, by - span * 0.35, bx + span, by - flap);
              targetCtx.stroke();
              birdsDrawn++;
            }
          }
          targetCtx.restore();
        }

        // London Skyline Pure Black Silhouette
        drawSkyline(
          targetCtx,
          tw,
          tHorizon,
          elapsed,
          sunInt,
          rainInt,
          smoothShares.rain,
          bigBenFlash,
          tScale,
        );

        // Mid-layer Victorian Fog Banks swallowing upper skyline & The Shard
        if (fogInt > 0.01 || smoothShares.fog > 0.16) {
          const fogVis = clamp((fogInt * 0.92 + smoothstep(0.15, 0.35, smoothShares.fog) * 0.2) * tun.fogDensity, 0, 1);
          // Blanket veil across horizon & skyline
          const veil = targetCtx.createLinearGradient(0, tHorizon * 0.12, 0, tHorizon + 4);
          veil.addColorStop(0, `rgba(182, 134, 52, ${fogVis * 0.32})`);
          veil.addColorStop(0.55, `rgba(218, 162, 66, ${fogVis * 0.68})`);
          veil.addColorStop(1, `rgba(236, 178, 78, ${fogVis * 0.84})`);
          targetCtx.fillStyle = veil;
          targetCtx.fillRect(0, 0, tw, tHorizon + 4);

          for (const fc of fogClouds) {
            if (fc.layer !== "mid") continue;
            const fx = fc.x * tw;
            const fy = fc.y * tHorizon;
            const rad = fc.rx * tw;
            const grad = targetCtx.createRadialGradient(fx, fy, rad * 0.1, fx, fy, rad);
            grad.addColorStop(0, `rgba(232, 174, 74, ${fc.alpha * fogVis * 1.1})`);
            grad.addColorStop(1, "rgba(210, 148, 52, 0)");
            targetCtx.save();
            targetCtx.translate(fx, fy);
            targetCtx.scale(1, (fc.ry * th) / Math.max(1, rad));
            targetCtx.fillStyle = grad;
            targetCtx.beginPath();
            targetCtx.arc(0, 0, rad, 0, Math.PI * 2);
            targetCtx.fill();
            targetCtx.restore();
          }

          // Re-draw Big Ben glowing clockface floating eerily through the pea-souper fog!
          const westX = tw * 0.155;
          const clockY = tHorizon - tScale * 110;
          drawBigBenClock(targetCtx, westX, clockY, tScale * 5.2, 0.72 + fogVis * 0.35, bigBenFlash);
        }
      };

      // Update moving actors
      for (const bus of buses) {
        bus.x = (bus.x + bus.dir * bus.speed * dt + 1.15) % 1.15;
        if (bus.x < -0.08) bus.x = 1.07;
      }
      for (const fc of fogClouds) {
        fc.x += fc.speed * dt;
        if (fc.x > 1.35) fc.x = -0.35;
        if (fc.x < -0.35) fc.x = 1.35;
      }
      for (const flock of birdFlocks) {
        flock.x += flock.speed * dt;
        if (flock.x > 1.25) flock.x = -0.25;
      }

      // Render offscreen upper scene for reflection
      if (reflectCtx) {
        drawUpperScene(reflectCtx, rw, rh, rHorizonY, scaleUnit * 0.5);
      }

      // === 2. MAIN CANVAS PASS ===
      ctx.save();
      ctx.scale(dpr, dpr);

      // Draw crisp upper scene on main canvas
      drawUpperScene(ctx, w, h, horizonY, scaleUnit);

      // === 3. RIVER THAMES & HORIZONTAL-SLICE WAVE REFLECTION ===
      const riverH = embankmentY - horizonY;
      const riverGrad = ctx.createLinearGradient(0, horizonY, 0, embankmentY);
      riverGrad.addColorStop(0, `rgb(${Math.round(36 + sunInt * 42 + fogInt * 32)}, ${Math.round(21 + sunInt * 25 + fogInt * 20)}, 5)`);
      riverGrad.addColorStop(0.55, `rgb(${Math.round(14 + sunInt * 18 + fogInt * 14)}, ${Math.round(9 + sunInt * 11 + fogInt * 9)}, 3)`);
      riverGrad.addColorStop(1, "#060402");
      ctx.fillStyle = riverGrad;
      ctx.fillRect(0, horizonY, w, riverH + 6);

      // Horizontal-slice wave reflection of sky, sun & skyline
      if (reflectCtx && riverH > 4) {
        const sliceH = 3;
        const waveAmp = (2.8 + rainInt * 4.5 + sunInt * 2.2) * tun.riverWaveAmp;
        ctx.save();
        ctx.globalAlpha = clamp(0.46 + sunInt * 0.24 - fogInt * 0.14, 0.24, 0.72);
        for (let y = 0; y < riverH; y += sliceH) {
          const progress = y / riverH;
          // Source row mirrored from horizon upward
          const srcY = Math.max(0, Math.min(rHorizonY - 2, Math.floor(rHorizonY - progress * rHorizonY * 0.92)));
          const wave =
            Math.sin(progress * 26 + elapsed * 2.4) * waveAmp * (0.4 + progress * 1.35) +
            Math.sin(progress * 54 - elapsed * 3.7) * (waveAmp * 0.42);
          ctx.drawImage(
            reflectCanvas,
            0,
            srcY,
            rw,
            Math.max(1, Math.ceil(sliceH * 0.6)),
            wave,
            horizonY + y,
            w,
            sliceH + 0.6,
          );
        }
        ctx.restore();
      }

      // Shimmering Sun light pillar across Thames (widens substantially in Sun)
      const pillarW = w * (0.09 + sunInt * 0.24);
      const pillarX = w * 0.51;
      for (let i = 0; i < 24; i++) {
        const py = horizonY + (i / 24) * riverH;
        const pNorm = i / 24;
        const shimmerW = pillarW * (0.45 + pNorm * 1.1) * (0.75 + 0.25 * Math.sin(elapsed * 3.1 + i * 1.3));
        const shift = Math.sin(elapsed * 2.2 + i * 0.9) * (6 + pNorm * 14);
        const alpha = clamp((0.12 + sunInt * 0.34 - rainInt * 0.08) * (1 - pNorm * 0.55), 0.02, 0.45);
        ctx.fillStyle = `rgba(255, 206, 102, ${alpha})`;
        ctx.fillRect(pillarX - shimmerW * 0.5 + shift, py, shimmerW, 2.2 + pNorm * 2.2);
      }

      // Rain elliptical river ripples
      if (rainInt > 0.02) {
        ctx.save();
        for (let i = 0; i < ripples.length; i++) {
          const rp = ripples[i];
          rp.r += dt * (18 + rainInt * 28);
          if (rp.r > rp.maxR) {
            rp.x = Math.random();
            rp.y = 0.08 + Math.random() * 0.86;
            rp.r = 1;
            rp.maxR = 10 + Math.random() * (16 + rainInt * 16);
          }
          const life = 1 - rp.r / rp.maxR;
          const ry = horizonY + rp.y * riverH;
          const depthScale = 0.45 + rp.y * 0.85;
          ctx.strokeStyle = `rgba(255, 198, 92, ${life * rainInt * 0.55})`;
          ctx.lineWidth = Math.max(0.7, 1.1 * depthScale);
          ctx.beginPath();
          ctx.ellipse(rp.x * w, ry, rp.r * depthScale, rp.r * 0.26 * depthScale, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }

      // === RIVER LIVING SILHOUETTES ===

      // A. RAIN: Duck Empire (18% -> 1 to 7 families, ~28 ducks with amber V-wakes)
      if (rainProg > 0) {
        const activeFamilies = clamp(Math.round(1 + rainProg * 6), 1, duckFamilies.length);
        for (let f = 0; f < activeFamilies; f++) {
          const fam = duckFamilies[f];
          fam.x += fam.dir * fam.speed * dt;
          if (fam.x > 1.14) fam.x = -0.14;
          if (fam.x < -0.14) fam.x = 1.14;

          const laneY = horizonY + riverH * (0.24 + fam.lane * 0.28);
          const bob = Math.sin(elapsed * 3.4 + fam.bobOffset) * 1.6 * fam.scale;
          const leadX = fam.x * w;
          const duckSize = 6.2 * fam.scale * scaleUnit;

          // Amber V-shaped wake behind family
          ctx.save();
          const wakeLen = (34 + fam.ducklings * 11) * fam.scale * scaleUnit;
          ctx.strokeStyle = `rgba(255, 194, 82, ${0.26 + rainInt * 0.25})`;
          ctx.lineWidth = Math.max(0.8, 1.2 * fam.scale);
          ctx.beginPath();
          ctx.moveTo(leadX + fam.dir * duckSize * 1.4, laneY + duckSize * 0.35);
          ctx.lineTo(leadX - fam.dir * wakeLen, laneY - 7 * fam.scale * scaleUnit);
          ctx.moveTo(leadX + fam.dir * duckSize * 1.4, laneY + duckSize * 0.35);
          ctx.lineTo(leadX - fam.dir * wakeLen, laneY + 10 * fam.scale * scaleUnit);
          ctx.stroke();
          ctx.restore();

          // Mother duck
          drawDuck(ctx, leadX, laneY + bob, fam.dir, duckSize);

          // Ducklings trailing behind
          const ducklingCount = f === 0 && rainProg < 0.25 ? 2 : fam.ducklings;
          for (let d = 1; d <= ducklingCount; d++) {
            const dx = leadX - fam.dir * d * duckSize * 2.55;
            const dBob = Math.sin(elapsed * 4.2 + fam.bobOffset + d * 0.9) * 1.2 * fam.scale;
            drawDuck(ctx, dx, laneY + duckSize * 0.22 + dBob, fam.dir, duckSize * 0.56);
          }
        }
      }

      // B. FOG: Ghost Ships & Searchlight Show (18% -> 1 to 6 boats with volumetric crossing cones)
      if (fogProg > 0) {
        const activeShips = clamp(Math.round(1 + fogProg * 5), 1, ghostShips.length);
        for (let i = 0; i < activeShips; i++) {
          const ship = ghostShips[i];
          ship.x += ship.dir * ship.speed * dt;
          if (ship.x > 1.2) ship.x = -0.2;
          if (ship.x < -0.2) ship.x = 1.2;

          const sy = horizonY + riverH * (0.2 + ship.lane * 0.27);
          const sx = ship.x * w;
          const sc = ship.scale * scaleUnit;
          const hullLen = (ship.isBarge ? 78 : 48) * sc;
          const hullH = (ship.isBarge ? 14 : 11) * sc;

          // Conical amber searchlight beam cutting across the fog
          const sweep = Math.sin(elapsed * 0.85 + ship.beamPhase) * 0.34 + ship.beamAngleOffset;
          const baseAngle = ship.dir === 1 ? -0.18 + sweep : Math.PI + 0.18 + sweep;
          const beamOriginX = sx + ship.dir * hullLen * 0.28;
          const beamOriginY = sy - hullH * 1.45;
          const beamLen = (165 + fogInt * 160) * sc;
          const beamSpread = 0.16 + fogInt * 0.08;

          ctx.save();
          const bGrad = ctx.createRadialGradient(
            beamOriginX,
            beamOriginY,
            2 * sc,
            beamOriginX,
            beamOriginY,
            beamLen,
          );
          bGrad.addColorStop(0, `rgba(255, 228, 148, ${clamp(0.46 + fogInt * 0.34, 0, 0.78)})`);
          bGrad.addColorStop(0.45, `rgba(255, 178, 56, ${clamp(0.18 + fogInt * 0.22, 0, 0.42)})`);
          bGrad.addColorStop(1, "rgba(255, 150, 24, 0)");
          ctx.fillStyle = bGrad;
          ctx.beginPath();
          ctx.moveTo(beamOriginX, beamOriginY);
          ctx.arc(beamOriginX, beamOriginY, beamLen, baseAngle - beamSpread, baseAngle + beamSpread);
          ctx.closePath();
          ctx.fill();
          ctx.restore();

          // Boat / Barge pure black silhouette
          ctx.save();
          ctx.fillStyle = "#050301";
          ctx.beginPath();
          ctx.moveTo(sx - hullLen * 0.5, sy - hullH * 0.5);
          ctx.lineTo(sx + hullLen * 0.5, sy - hullH * 0.5);
          ctx.lineTo(sx + hullLen * 0.4, sy + hullH * 0.4);
          ctx.lineTo(sx - hullLen * 0.42, sy + hullH * 0.4);
          ctx.closePath();
          ctx.fill();

          // Cabin + mast
          ctx.fillRect(sx - hullLen * 0.22, sy - hullH * 1.4, hullLen * 0.44, hullH * 0.95);
          ctx.fillRect(sx + ship.dir * hullLen * 0.05, sy - hullH * 2.7, Math.max(1.5, 2.2 * sc), hullH * 1.5);

          // Masthead light pulsing in sync with foghorn
          const mastPulse = clamp(0.45 + 0.35 * Math.sin(elapsed * 2.2 + ship.beamPhase) + foghornPulse * 0.75, 0.25, 1);
          const mastX = sx + ship.dir * hullLen * 0.06;
          const mastY = sy - hullH * 2.75;
          const mGrad = ctx.createRadialGradient(mastX, mastY, 0, mastX, mastY, (12 + foghornPulse * 18) * sc);
          mGrad.addColorStop(0, `rgba(255, 232, 156, ${mastPulse})`);
          mGrad.addColorStop(1, "rgba(255, 170, 40, 0)");
          ctx.fillStyle = mGrad;
          ctx.beginPath();
          ctx.arc(mastX, mastY, (12 + foghornPulse * 18) * sc, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // C. SUN: Thames Rowing Shells & Sailboats (starting at 28%, 1..3 vessels)
      if (smoothShares.sun >= 0.28) {
        const vesselProg = smoothstep(0.28, 0.72, smoothShares.sun);
        const activeVessels = vesselProg < 0.38 ? 1 : vesselProg < 0.75 ? 2 : 3;

        for (let i = 0; i < activeVessels; i++) {
          const v = rowingVessels[i];
          v.x += v.dir * v.speed * dt;
          if (v.x > 1.18) v.x = -0.18;
          if (v.x < -0.18) v.x = 1.18;

          const vy = horizonY + riverH * (0.28 + v.lane * 0.24);
          const vx = v.x * w;
          const sc = v.scale * scaleUnit;

          ctx.save();
          ctx.fillStyle = "#050301";
          ctx.strokeStyle = "#050301";

          if (v.kind === "shell") {
            // Sleek four-oared Thames racing shell
            const len = 76 * sc;
            ctx.beginPath();
            ctx.moveTo(vx - len * 0.55, vy);
            ctx.quadraticCurveTo(vx, vy + 4.5 * sc, vx + len * 0.55, vy);
            ctx.quadraticCurveTo(vx, vy - 1.5 * sc, vx - len * 0.55, vy);
            ctx.fill();

            // 4 synchronized rowers + sweeping oars
            const stroke = Math.sin(elapsed * 4.4 + v.strokePhase);
            for (let r = 0; r < 4; r++) {
              const rx = vx + (r - 1.5) * 14 * sc;
              const lean = stroke * 3.5 * sc * v.dir;
              // Torso + head
              ctx.lineWidth = Math.max(1.8, 2.8 * sc);
              ctx.beginPath();
              ctx.moveTo(rx, vy);
              ctx.lineTo(rx - lean, vy - 10 * sc);
              ctx.stroke();
              ctx.beginPath();
              ctx.arc(rx - lean, vy - 12.8 * sc, 2.4 * sc, 0, Math.PI * 2);
              ctx.fill();
              // Oar dipping into Thames
              ctx.lineWidth = Math.max(1, 1.3 * sc);
              ctx.beginPath();
              ctx.moveTo(rx - lean * 0.5, vy - 6 * sc);
              ctx.lineTo(rx + stroke * 12 * sc, vy + (4 + Math.max(0, stroke) * 3) * sc);
              ctx.stroke();
            }
            // Golden wake line
            ctx.strokeStyle = `rgba(255, 214, 118, ${0.35 * sunInt})`;
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(vx - v.dir * len * 0.5, vy + 2 * sc);
            ctx.lineTo(vx - v.dir * len * 1.15, vy + 2 * sc);
            ctx.stroke();
          } else {
            // Graceful Thames sailboat
            const len = 34 * sc;
            ctx.beginPath();
            ctx.moveTo(vx - len * 0.5, vy - 2 * sc);
            ctx.lineTo(vx + len * 0.5, vy - 2 * sc);
            ctx.lineTo(vx + len * 0.34, vy + 5 * sc);
            ctx.lineTo(vx - len * 0.38, vy + 5 * sc);
            ctx.closePath();
            ctx.fill();
            // Mainsail & jib
            ctx.beginPath();
            ctx.moveTo(vx, vy - 4 * sc);
            ctx.lineTo(vx, vy - 42 * sc);
            ctx.quadraticCurveTo(vx + v.dir * 16 * sc, vy - 22 * sc, vx + v.dir * 14 * sc, vy - 4 * sc);
            ctx.closePath();
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(vx - v.dir * 2 * sc, vy - 5 * sc);
            ctx.lineTo(vx - v.dir * 2 * sc, vy - 34 * sc);
            ctx.lineTo(vx - v.dir * 15 * sc, vy - 5 * sc);
            ctx.closePath();
            ctx.fill();
          }
          ctx.restore();
        }
      }

      // === 4. FOREGROUND EMBANKMENT, LAMPPOSTS & LIVING EMBANKMENT SILHOUETTES ===
      const lampPositions = [0.16, 0.42, 0.68, 0.89];
      for (const lx of lampPositions) {
        drawVictorianLamppost(ctx, lx * w, embankmentY, scaleUnit, fogInt, sunInt);
      }

      // RAIN: Hurried Umbrella Walkers (1..4 pedestrians; umbrellas invert in heavy rain/gusts!)
      if (rainProg > 0) {
        const activeWalkers = clamp(Math.round(1 + rainProg * 3), 1, umbrellaWalkers.length);
        const gustNow = smoothShares.rain > 0.54 || Math.abs(rainTilt) > 0.35;

        for (let i = 0; i < activeWalkers; i++) {
          const wk = umbrellaWalkers[i];
          wk.x += wk.dir * wk.speed * dt;
          if (wk.x > 0.96) {
            wk.x = 0.96;
            wk.dir = -1;
          } else if (wk.x < 0.04) {
            wk.x = 0.04;
            wk.dir = 1;
          }

          if (gustNow && wk.invertTimer <= 0 && Math.random() < dt * (0.35 + rainInt * 0.55)) {
            wk.invertTimer = 1.6 + Math.random() * 1.4;
          }
          if (wk.invertTimer > 0) {
            wk.invertTimer = Math.max(0, wk.invertTimer - dt);
          }

          const wx = wk.x * w;
          const wy = embankmentY;
          const sc = wk.scale * scaleUnit;
          const stride = Math.sin(elapsed * 7.2 + wk.stridePhase) * 6.5 * sc;
          const lean = wk.dir * 4.5 * sc;

          ctx.save();
          ctx.fillStyle = "#050301";
          ctx.strokeStyle = "#050301";
          ctx.lineCap = "round";

          // Legs
          ctx.lineWidth = 3.2 * sc;
          ctx.beginPath();
          ctx.moveTo(wx, wy - 16 * sc);
          ctx.lineTo(wx + stride, wy + 2 * sc);
          ctx.moveTo(wx, wy - 16 * sc);
          ctx.lineTo(wx - stride, wy + 2 * sc);
          ctx.stroke();

          // Trenchcoat torso
          ctx.beginPath();
          ctx.moveTo(wx - 5.5 * sc, wy - 13 * sc);
          ctx.lineTo(wx - 3.5 * sc + lean, wy - 33 * sc);
          ctx.lineTo(wx + 5.5 * sc + lean, wy - 33 * sc);
          ctx.lineTo(wx + 6.5 * sc, wy - 13 * sc);
          ctx.closePath();
          ctx.fill();

          // Head
          ctx.beginPath();
          ctx.arc(wx + lean * 1.15, wy - 38.5 * sc, 4.4 * sc, 0, Math.PI * 2);
          ctx.fill();

          // Umbrella shaft & canopy (flips inside-out when invertTimer > 0!)
          const handleX = wx + lean + wk.dir * 5 * sc;
          const handleY = wy - 28 * sc;
          const tipX = handleX + wk.dir * 5 * sc + rainTilt * 6 * sc;
          const tipY = wy - 53 * sc;

          ctx.lineWidth = 1.8 * sc;
          ctx.beginPath();
          ctx.moveTo(handleX, handleY);
          ctx.lineTo(tipX, tipY);
          ctx.stroke();

          const inverted = wk.invertTimer > 0;
          if (!inverted) {
            // Normal dome umbrella leaning into the rain
            ctx.beginPath();
            ctx.arc(tipX, tipY + 6 * sc, 16 * sc, Math.PI * 1.06, Math.PI * 1.94);
            ctx.closePath();
            ctx.fill();
          } else {
            // Comically inverted umbrella blown inside-out upward!
            ctx.beginPath();
            ctx.moveTo(tipX - 15 * sc, tipY - 9 * sc);
            ctx.quadraticCurveTo(tipX, tipY + 6 * sc, tipX + 15 * sc, tipY - 9 * sc);
            ctx.lineTo(tipX + 11 * sc, tipY - 12 * sc);
            ctx.quadraticCurveTo(tipX, tipY + 1 * sc, tipX - 11 * sc, tipY - 12 * sc);
            ctx.closePath();
            ctx.fill();
            // Flailing ribs
            ctx.lineWidth = 1.1 * sc;
            ctx.beginPath();
            ctx.moveTo(tipX, tipY);
            ctx.lineTo(tipX - 14 * sc, tipY - 10 * sc);
            ctx.moveTo(tipX, tipY);
            ctx.lineTo(tipX + 14 * sc, tipY - 10 * sc);
            ctx.stroke();
          }

          ctx.restore();
        }
      }

      // SUN: Tate Modern Embankment Crowd (20% -> 3 to 22 silhouettes sitting, lying back, raising pints)
      if (smoothShares.sun >= 0.2) {
        const crowdProg = smoothstep(0.2, 0.8, smoothShares.sun);
        const crowdCount = clamp(Math.round(3 + crowdProg * 19), 3, sunCrowd.length);

        ctx.save();
        ctx.fillStyle = "#050301";
        ctx.strokeStyle = "#050301";
        ctx.lineCap = "round";

        for (let i = 0; i < crowdCount; i++) {
          const p = sunCrowd[i];
          const px = p.x * w;
          const py = embankmentY;
          const sc = p.scale * scaleUnit;
          const bob = Math.sin(elapsed * 1.8 + p.swayOffset) * 1.2 * sc;

          if (p.pose === "lie") {
            // Lying back on the embankment gazing up at Eliasson's sun
            ctx.beginPath();
            ctx.ellipse(px, py - 4 * sc, 13 * sc, 4.2 * sc, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(px - p.facing * 14 * sc, py - 7 * sc, 3.8 * sc, 0, Math.PI * 2);
            ctx.fill();
            // Raised knee
            ctx.lineWidth = 3.2 * sc;
            ctx.beginPath();
            ctx.moveTo(px + p.facing * 8 * sc, py - 4 * sc);
            ctx.lineTo(px + p.facing * 13 * sc, py - 11 * sc);
            ctx.lineTo(px + p.facing * 18 * sc, py - 2 * sc);
            ctx.stroke();
          } else if (p.pose === "sit") {
            // Sitting on the parapet gazing at the sun
            ctx.beginPath();
            ctx.arc(px, py - 24 * sc, 4 * sc, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillRect(px - 4.5 * sc, py - 20 * sc, 9 * sc, 15 * sc);
            // Legs dangling
            ctx.lineWidth = 3 * sc;
            ctx.beginPath();
            ctx.moveTo(px + p.facing * 2 * sc, py - 7 * sc);
            ctx.lineTo(px + p.facing * 7 * sc, py + 4 * sc);
            ctx.stroke();
          } else if (p.pose === "pint") {
            // Standing & raising a celebratory pint glass to the London sun!
            const cheer = Math.sin(elapsed * 2.6 + p.swayOffset) * 2.4 * sc;
            ctx.beginPath();
            ctx.arc(px, py - 35 * sc, 4.1 * sc, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillRect(px - 4.5 * sc, py - 30 * sc, 9 * sc, 17 * sc);
            ctx.lineWidth = 3 * sc;
            ctx.beginPath();
            ctx.moveTo(px - 2 * sc, py - 14 * sc);
            ctx.lineTo(px - 3 * sc, py + 2 * sc);
            ctx.moveTo(px + 2 * sc, py - 14 * sc);
            ctx.lineTo(px + 3 * sc, py + 2 * sc);
            ctx.stroke();
            // Raised arm + pint glass
            const handX = px + p.facing * 10 * sc;
            const handY = py - 42 * sc + cheer;
            ctx.lineWidth = 2.4 * sc;
            ctx.beginPath();
            ctx.moveTo(px + p.facing * 3 * sc, py - 27 * sc);
            ctx.lineTo(handX, handY);
            ctx.stroke();
            // Pint glass silhouette
            ctx.fillRect(handX - 2.3 * sc, handY - 6.5 * sc, 4.6 * sc, 7 * sc);
          } else {
            // Standing admiring the sky
            ctx.beginPath();
            ctx.arc(px, py - 35 * sc + bob * 0.3, 4 * sc, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillRect(px - 4.2 * sc, py - 30 * sc, 8.4 * sc, 18 * sc);
            ctx.lineWidth = 3 * sc;
            ctx.beginPath();
            ctx.moveTo(px - 2 * sc, py - 13 * sc);
            ctx.lineTo(px - 2.5 * sc, py + 2 * sc);
            ctx.moveTo(px + 2 * sc, py - 13 * sc);
            ctx.lineTo(px + 2.5 * sc, py + 2 * sc);
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      // Stone embankment parapet along bottom
      ctx.fillStyle = "#040201";
      ctx.fillRect(0, embankmentY, w, h - embankmentY + 4);
      // Subtle top rim highlight along stone parapet
      ctx.fillStyle = `rgba(255, 184, 72, ${0.12 + sunInt * 0.22})`;
      ctx.fillRect(0, embankmentY, w, 1.5);

      // Flanking London Plane Trees swaying in foreground
      drawLondonPlaneTree(ctx, "left", w, h, embankmentY, elapsed, windAmp);
      drawLondonPlaneTree(ctx, "right", w, h, embankmentY, elapsed, windAmp);

      // === 5. FOREGROUND WEATHER PARTICLES (RAIN STREAKS & FRONT FOG) ===

      // Slanted rain streaks
      if (rainInt > 0.01) {
        const activeDrops = Math.floor(rainDrops.length * clamp(rainInt * tun.rainDensity, 0.08, 1));
        const slant = (-0.22 + rainTilt * 0.62) * (0.7 + rainInt * 0.5);
        ctx.save();
        ctx.lineCap = "round";
        for (let i = 0; i < activeDrops; i++) {
          const d = rainDrops[i];
          const dy = d.speed * (0.75 + rainInt * 0.95) * dt;
          d.y += dy;
          d.x += dy * slant * 0.55;
          if (d.y > 1.05) {
            d.y = -0.05;
            d.x = Math.random();
          }
          if (d.x > 1.08) d.x -= 1.16;
          if (d.x < -0.08) d.x += 1.16;

          const x1 = d.x * w;
          const y1 = d.y * h;
          const len = d.len * (0.65 + rainInt * 0.85);
          ctx.strokeStyle = `rgba(255, 206, 114, ${d.alpha * clamp(rainInt * 1.15, 0.12, 0.78)})`;
          ctx.lineWidth = Math.max(0.7, 0.9 + rainInt * 0.65);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x1 + len * slant, y1 + len);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Foreground drifting fog wisps
      if (fogInt > 0.02) {
        const fVis = clamp(fogInt * tun.fogDensity, 0, 1);
        for (const fc of fogClouds) {
          if (fc.layer !== "front") continue;
          const fx = fc.x * w;
          const fy = horizonY + (fc.y - 0.3) * riverH * 1.4;
          const rad = fc.rx * w * 1.15;
          const grad = ctx.createRadialGradient(fx, fy, rad * 0.08, fx, fy, rad);
          grad.addColorStop(0, `rgba(236, 178, 76, ${fc.alpha * fVis * 0.65})`);
          grad.addColorStop(1, "rgba(200, 140, 44, 0)");
          ctx.save();
          ctx.translate(fx, fy);
          ctx.scale(1, 0.36);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(0, 0, rad, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // === 6. INTERACTIVE CAST BURSTS (LOCAL 0-LATENCY + SOFT REMOTE REALTIME) ===
      const bursts = burstsRef.current;
      if (bursts.length > 0) {
        for (let i = bursts.length - 1; i >= 0; i--) {
          const b = bursts[i];
          const age = (now - b.createdAt) / 1000;
          const maxAge = b.faction === "fog" ? 2.2 : b.faction === "sun" ? 1.5 : 1.25;
          if (age >= maxAge) {
            bursts.splice(i, 1);
            continue;
          }
          const t = age / maxAge;
          const fade = Math.sin(t * Math.PI);
          const bx = b.x * w;
          const by = b.y * h;
          const alphaScale = (b.isRemote ? 0.45 : 0.95) * clamp(0.65 + b.intensity * 0.14, 0.65, 1.25);

          ctx.save();
          if (b.faction === "rain") {
            // Slanted explosive rain burst + ripple rings
            const tilt = (b.tilt ?? rainTilt) * 0.65 - 0.18;
            const rays = b.isRemote ? 8 : 16;
            ctx.strokeStyle = `rgba(255, 212, 118, ${fade * alphaScale * 0.8})`;
            ctx.lineWidth = b.isRemote ? 1.1 : 1.6;
            for (let k = 0; k < rays; k++) {
              const spreadX = (k - rays / 2) * (10 + t * 28);
              const dropY = by + t * (110 + (k % 3) * 45) - 35;
              ctx.beginPath();
              ctx.moveTo(bx + spreadX, dropY);
              ctx.lineTo(bx + spreadX + tilt * 24, dropY + 28);
              ctx.stroke();
            }
            ctx.strokeStyle = `rgba(255, 198, 86, ${fade * alphaScale * 0.5})`;
            ctx.beginPath();
            ctx.ellipse(bx, Math.min(embankmentY - 12, by + t * 50), 14 + t * 64, 5 + t * 18, 0, 0, Math.PI * 2);
            ctx.stroke();
          } else if (b.faction === "fog") {
            // Gust then upward-rising fog plume fanning out horizontally
            const rise = t * h * 0.24;
            const spread = (42 + t * 145) * (b.isRemote ? 0.8 : 1.15);
            const g = ctx.createRadialGradient(bx, by - rise, 4, bx, by - rise, spread);
            g.addColorStop(0, `rgba(244, 192, 92, ${fade * alphaScale * 0.48})`);
            g.addColorStop(0.55, `rgba(220, 158, 56, ${fade * alphaScale * 0.22})`);
            g.addColorStop(1, "rgba(190, 128, 36, 0)");
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.ellipse(bx, by - rise, spread * 1.35, spread * 0.62, 0, 0, Math.PI * 2);
            ctx.fill();
          } else {
            // Sunburst molten-gold rays & radiant bloom
            const r = (28 + t * 130) * (b.isRemote ? 0.78 : 1.1);
            const g = ctx.createRadialGradient(bx, by, 2, bx, by, r);
            g.addColorStop(0, `rgba(255, 244, 196, ${fade * alphaScale * 0.72})`);
            g.addColorStop(0.4, `rgba(255, 188, 62, ${fade * alphaScale * 0.34})`);
            g.addColorStop(1, "rgba(255, 150, 20, 0)");
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(bx, by, r, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = `rgba(255, 224, 134, ${fade * alphaScale * 0.65})`;
            ctx.lineWidth = 1.4;
            const spokes = b.isRemote ? 6 : 10;
            for (let k = 0; k < spokes; k++) {
              const ang = (k / spokes) * Math.PI * 2 + t * 0.8;
              ctx.beginPath();
              ctx.moveTo(bx + Math.cos(ang) * (r * 0.22), by + Math.sin(ang) * (r * 0.22));
              ctx.lineTo(bx + Math.cos(ang) * r, by + Math.sin(ang) * r);
              ctx.stroke();
            }
          }
          ctx.restore();
        }
      }

      // === 7. FILM GRAIN, VIGNETTE & iOS EDGE-GLOW HAPTIC REBOUND ===
      if (grainCtx) {
        const grainAlpha = clamp(0.14 + fogInt * 0.34, 0.12, 0.48);
        ctx.save();
        ctx.globalAlpha = grainAlpha;
        const gx = -Math.floor((elapsed * 37) % 128);
        const gy = -Math.floor((elapsed * 29) % 128);
        for (let y = gy; y < h; y += 128) {
          for (let x = gx; x < w; x += 128) {
            ctx.drawImage(grainCanvas, x, y);
          }
        }
        ctx.restore();
      }

      // Dramatic monochrome vignette (deeper in storm rain)
      const vig = ctx.createRadialGradient(
        w * 0.5,
        h * 0.48,
        Math.min(w, h) * 0.28,
        w * 0.5,
        h * 0.5,
        Math.max(w, h) * 0.78,
      );
      vig.addColorStop(0, "rgba(0, 0, 0, 0)");
      vig.addColorStop(1, `rgba(4, 2, 1, ${clamp(0.48 + rainInt * 0.28 - sunInt * 0.14, 0.28, 0.78)})`);
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);

      // Subtle amber screen-edge rebound glow on tap (substitutes for iOS lacking navigator.vibrate)
      if (edgePulse > 0.01) {
        const ep = ctx.createRadialGradient(
          w * 0.5,
          h * 0.5,
          Math.min(w, h) * 0.34,
          w * 0.5,
          h * 0.5,
          Math.max(w, h) * 0.72,
        );
        ep.addColorStop(0, "rgba(255, 184, 72, 0)");
        ep.addColorStop(1, `rgba(255, 194, 84, ${edgePulse * 0.28})`);
        ctx.fillStyle = ep;
        ctx.fillRect(0, 0, w, h);
      }

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, [burstsRef, rainTiltRef, edgePulseRef, bigBenFlashRef, foghornPulseRef]);

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 h-full w-full block weather-stage-lock"
      aria-label="Interactive monochrome sodium-amber London skyline and River Thames"
    />
  );
}
