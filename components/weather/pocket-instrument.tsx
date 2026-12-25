"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  INPUT_COMFORT_OPTIONS,
  LANDMARK_INSTRUMENTS,
  VOICE_INSTRUMENTS,
  formatSkyPositionHint,
  type InputComfortMode,
  type LandmarkInstrument,
  type PhenomenonKind,
} from "@/lib/weather/ensemble";
import type { SensorStatus } from "@/lib/weather/use-weather-sensors";
import type { Faction } from "@/lib/weather/types";

export interface ActivePhenomenonBanner {
  kind: PhenomenonKind;
  title: string;
  recipe: string;
  whisper: string;
  wasCaughtPass?: boolean;
  at: number;
}

export interface IncomingPassCue {
  faction: Faction;
  prompt: string;
  at: number;
}

interface PocketInstrumentProps {
  faction: Faction;
  inputMode: InputComfortMode;
  selfAnchorX: number;
  onlineCount: number;
  realtimeConnected: boolean;
  soundEnabled: boolean;
  hasBornLight: boolean;
  selfPulseTick: number;
  breathLevel: number;
  micStatus: SensorStatus;
  motionStatus: SensorStatus;
  activePhenomenon: ActivePhenomenonBanner | null;
  incomingPass: IncomingPassCue | null;
  heldLandmark: LandmarkInstrument | null;
  spotlightNotice: string;
  onSelectFaction: (faction: Faction) => void;
  onSelectInputMode: (mode: InputComfortMode) => void;
  onToggleSound: () => void;
  onPlayGesture: (
    intensity?: number,
    opts?: { fromBreath?: boolean; pitchNorm?: number },
  ) => void;
  onPlayLandmark: (instrument: LandmarkInstrument) => void;
  onCallPing: () => void;
  onToggleMotion: () => void;
  onToggleMic: () => void;
}

interface PluckRipple {
  x: number;
  y: number;
  r: number;
  maxR: number;
  alpha: number;
  tint: "amber" | "silver" | "prism";
}

const RAIN_NOTE_LABELS = ["D", "E", "F♯", "A", "B", "D", "E", "F♯", "A"];

export function PocketInstrument({
  faction,
  inputMode,
  selfAnchorX,
  onlineCount,
  realtimeConnected,
  soundEnabled,
  hasBornLight,
  selfPulseTick,
  breathLevel,
  micStatus,
  motionStatus,
  activePhenomenon,
  incomingPass,
  heldLandmark,
  spotlightNotice,
  onSelectFaction,
  onSelectInputMode,
  onToggleSound,
  onPlayGesture,
  onPlayLandmark,
  onCallPing,
  onToggleMotion,
  onToggleMic,
}: PocketInstrumentProps) {
  const [notesOpen, setNotesOpen] = useState(false);
  const [orbFlash, setOrbFlash] = useState(false);
  const [isHolding, setIsHolding] = useState(false);
  const [landmarkPulse, setLandmarkPulse] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const iosSwitchLabelRef = useRef<HTMLLabelElement | null>(null);
  const factionRef = useRef<Faction>(faction);
  factionRef.current = faction;
  const breathRef = useRef<number>(breathLevel);
  breathRef.current = breathLevel;
  const phenRef = useRef<ActivePhenomenonBanner | null>(activePhenomenon);
  phenRef.current = activePhenomenon;
  const incomingPassRef = useRef<IncomingPassCue | null>(incomingPass);
  incomingPassRef.current = incomingPass;

  const holdTimerRef = useRef<number | null>(null);
  const pointerDownRef = useRef(false);
  const lastStrumColRef = useRef<number>(-1);
  const lastMoveCastAtRef = useRef<number>(0);

  // Pure Canvas 2D instrument physics state (60fps, battery-friendly on mobile)
  const animRef = useRef({
    strings: Array.from({ length: 9 }, () => ({ amp: 0, phase: 0 })),
    ripples: [] as PluckRipple[],
    chamberEnergy: 0,
    bowlEnergy: 0,
    pointerX: 0.5,
    pointerY: 0.5,
    pointerActive: false,
  });

  // Trigger iOS 18+ Safari native Taptic switch click during user gesture (graceful no-op elsewhere)
  const triggerIosTapticFallback = useCallback(() => {
    try {
      iosSwitchLabelRef.current?.click();
    } catch {
      // Ignore unsupported browsers
    }
  }, []);

  // Sync top personal light orb flash 1:1 with every cast or call ping
  useEffect(() => {
    if (selfPulseTick === 0) return;
    setOrbFlash(true);
    const id = window.setTimeout(() => setOrbFlash(false), 520);
    return () => window.clearTimeout(id);
  }, [selfPulseTick]);

  // Trigger visual energy inside the instrument surface on breath input
  useEffect(() => {
    if (breathLevel > 0.14) {
      animRef.current.chamberEnergy = Math.min(
        1,
        Math.max(animRef.current.chamberEnergy, breathLevel * 1.15),
      );
      animRef.current.bowlEnergy = Math.min(
        1,
        Math.max(animRef.current.bowlEnergy, breathLevel * 0.9),
      );
    }
  }, [breathLevel]);

  useEffect(() => {
    return () => {
      if (holdTimerRef.current) window.clearInterval(holdTimerRef.current);
    };
  }, []);

  // Live 60fps tactile instrument surface animation
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    let width = 360;
    let height = 360;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(200, rect.width);
      height = Math.max(200, rect.height);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    let lastT = performance.now();
    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - lastT) / 1000);
      lastT = now;
      const t = now / 1000;
      const st = animRef.current;
      const f = factionRef.current;
      const phen = phenRef.current;
      const incoming = incomingPassRef.current;

      st.chamberEnergy = Math.max(0, st.chamberEnergy - dt * 0.85);
      st.bowlEnergy = Math.max(0, st.bowlEnergy - dt * 0.65);

      ctx.clearRect(0, 0, width, height);

      // Subtle tactile cavity backdrop
      const bg = ctx.createRadialGradient(
        width * 0.5,
        height * 0.5,
        12,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.65,
      );
      if (f === "sun") {
        bg.addColorStop(0, "rgba(255, 194, 88, 0.14)");
        bg.addColorStop(0.65, "rgba(42, 26, 8, 0.25)");
        bg.addColorStop(1, "rgba(8, 6, 4, 0.65)");
      } else if (f === "fog") {
        bg.addColorStop(0, "rgba(235, 224, 200, 0.12)");
        bg.addColorStop(0.65, "rgba(26, 23, 18, 0.28)");
        bg.addColorStop(1, "rgba(8, 7, 5, 0.7)");
      } else {
        bg.addColorStop(0, "rgba(218, 228, 240, 0.10)");
        bg.addColorStop(0.65, "rgba(18, 21, 26, 0.26)");
        bg.addColorStop(1, "rgba(7, 7, 9, 0.7)");
      }
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      ctx.save();
      ctx.globalCompositeOperation = "screen";

      if (f === "rain") {
        // VOICE 1: 9-STRING D-PENTATONIC RAIN HARP (clear warm-silver strings + top pitch anchor bar)
        const count = st.strings.length;
        const padX = width * 0.095;
        const stepX = (width - padX * 2) / (count - 1);
        const topY = 82;
        const botY = height - 26;
        for (let i = 0; i < count; i++) {
          const str = st.strings[i];
          str.amp = Math.max(0, str.amp - dt * 1.85);
          str.phase += dt * (24 + i * 2.4);
          const bx = padX + i * stepX;
          const vib = Math.sin(str.phase) * str.amp * 15;

          const baseAlpha = 0.34 + str.amp * 0.64;
          const grad = ctx.createLinearGradient(bx, topY, bx, botY);
          grad.addColorStop(0, "rgba(255, 224, 168, 0.08)");
          grad.addColorStop(
            0.16,
            `rgba(232, 238, 245, ${(baseAlpha * 0.78).toFixed(3)})`,
          );
          grad.addColorStop(
            0.5,
            `rgba(255, 240, 208, ${Math.min(0.98, baseAlpha).toFixed(3)})`,
          );
          grad.addColorStop(
            0.84,
            `rgba(232, 238, 245, ${(baseAlpha * 0.72).toFixed(3)})`,
          );
          grad.addColorStop(1, "rgba(255, 224, 168, 0.04)");

          ctx.strokeStyle = grad;
          ctx.lineWidth = 1.25 + str.amp * 2.1;
          ctx.beginPath();
          ctx.moveTo(bx, topY);
          ctx.quadraticCurveTo(bx + vib, (topY + botY) * 0.5, bx, botY);
          ctx.stroke();

          // Crisp pitch label above each string (never obscured by bottom banners!)
          ctx.fillStyle = `rgba(255, 230, 178, ${(0.34 + str.amp * 0.64).toFixed(3)})`;
          ctx.font = '500 9.5px ui-monospace, "SF Mono", Menlo, monospace';
          ctx.textAlign = "center";
          ctx.fillText(RAIN_NOTE_LABELS[i], bx, topY - 10);

          // Gliding raindrop bead along plucked string
          if (str.amp > 0.08) {
            const by =
              topY + 12 + ((now * 0.24 + i * 71) % Math.max(60, botY - topY - 24));
            ctx.fillStyle = `rgba(255, 248, 230, ${(str.amp * 0.92).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(bx + vib * 0.5, by, 2.4 + str.amp * 2.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else if (f === "fog") {
        // VOICE 2: MIST CHAMBER — concentric volumetric cloud cavity
        const cx = width * 0.5;
        const cy = height * 0.5;
        const maxR = Math.min(width, height) * 0.42;
        const live = Math.max(st.chamberEnergy, breathRef.current);

        for (let ring = 0; ring < 5; ring++) {
          const frac = (ring + 1) / 5;
          const breathe = Math.sin(t * 1.35 - ring * 0.7) * 5;
          const r = maxR * frac * (0.86 + live * 0.22) + breathe;
          const alpha = (0.14 + live * 0.34) * (1.1 - frac * 0.55);

          ctx.strokeStyle = `rgba(242, 232, 210, ${alpha.toFixed(3)})`;
          ctx.lineWidth = 1.2 + live * 2.4;
          ctx.beginPath();
          ctx.arc(cx, cy, Math.max(8, r), 0, Math.PI * 2);
          ctx.stroke();
        }

        const cloudR = maxR * (0.45 + live * 0.55);
        const cg = ctx.createRadialGradient(cx, cy, 4, cx, cy, cloudR);
        cg.addColorStop(
          0,
          `rgba(255, 244, 224, ${(0.22 + live * 0.42).toFixed(3)})`,
        );
        cg.addColorStop(
          0.55,
          `rgba(224, 212, 188, ${(0.08 + live * 0.2).toFixed(3)})`,
        );
        cg.addColorStop(1, "rgba(220, 210, 190, 0)");
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.arc(cx, cy, cloudR, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // VOICE 3: SOLAR BOWL — warm sodium-amber singing bowl (centre warm -> rim bright)
        const cx = width * 0.5;
        const cy = height * 0.5;
        const maxR = Math.min(width, height) * 0.42;
        const e = st.bowlEnergy;

        const coreR = maxR * (0.42 + e * 0.48 + Math.sin(t * 1.9) * 0.03);
        const sg = ctx.createRadialGradient(cx, cy, 2, cx, cy, coreR);
        sg.addColorStop(
          0,
          `rgba(255, 244, 204, ${(0.45 + e * 0.45).toFixed(3)})`,
        );
        sg.addColorStop(
          0.4,
          `rgba(255, 192, 76, ${(0.22 + e * 0.32).toFixed(3)})`,
        );
        sg.addColorStop(1, "rgba(255, 150, 30, 0)");
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
        ctx.fill();

        for (let r = 1; r <= 4; r++) {
          const rad = (maxR * r) / 4 + Math.sin(t * 2.4 - r * 0.8) * (2 + e * 5);
          ctx.strokeStyle = `rgba(255, 214, 128, ${(0.16 + e * 0.32 - r * 0.025).toFixed(3)})`;
          ctx.lineWidth = r === 4 ? 1.6 : 1.0;
          ctx.beginPath();
          ctx.arc(cx, cy, rad, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Draw active pointer / pluck ripples
      for (let i = st.ripples.length - 1; i >= 0; i--) {
        const rp = st.ripples[i];
        rp.r += dt * 190;
        rp.alpha -= dt * 1.15;
        if (rp.alpha <= 0.01 || rp.r >= rp.maxR) {
          st.ripples.splice(i, 1);
          continue;
        }
        ctx.strokeStyle =
          rp.tint === "prism"
            ? `rgba(255, 224, 165, ${rp.alpha.toFixed(3)})`
            : rp.tint === "silver"
              ? `rgba(232, 240, 248, ${rp.alpha.toFixed(3)})`
              : `rgba(255, 212, 128, ${rp.alpha.toFixed(3)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Active finger touch aura
      if (st.pointerActive) {
        const px = st.pointerX * width;
        const py = st.pointerY * height;
        const pg = ctx.createRadialGradient(px, py, 2, px, py, 44);
        pg.addColorStop(0, "rgba(255, 244, 214, 0.55)");
        pg.addColorStop(1, "rgba(255, 198, 92, 0)");
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.arc(px, py, 44, 0, Math.PI * 2);
        ctx.fill();
      }

      // Soft internal ambient vignette glow when resonating or receiving a drifted pass
      // (Replaces sharp 90-degree strokeRect so outer rounded-3xl CSS glow handles the bezel!)
      if (phen || incoming) {
        const refAt = phen ? phen.at : incoming!.at;
        const maxSec = phen ? 4.5 : 3.4;
        const ageSec = (Date.now() - refAt) / 1000;
        if (ageSec < maxSec) {
          const glow = Math.max(
            0,
            Math.sin(Math.min(1, ageSec / maxSec) * Math.PI),
          );
          const rg = ctx.createRadialGradient(
            width * 0.5,
            height * 0.5,
            Math.min(width, height) * 0.25,
            width * 0.5,
            height * 0.5,
            Math.max(width, height) * 0.62,
          );
          rg.addColorStop(0, "rgba(255, 210, 122, 0)");
          rg.addColorStop(
            1,
            phen?.kind === "sunshower_prism"
              ? `rgba(176, 214, 224, ${(glow * 0.22).toFixed(3)})`
              : `rgba(255, 206, 112, ${(glow * 0.22).toFixed(3)})`,
          );
          ctx.fillStyle = rg;
          ctx.fillRect(0, 0, width, height);
        }
      }

      ctx.restore();
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, []);

  const computePitchNorm = (nx: number, ny: number, f: Faction): number => {
    if (f === "rain") {
      const col = Math.max(0, Math.min(8, Math.round(nx * 8)));
      return col / 8;
    }
    // Solar Bowl & Mist Chamber: radial distance from center (0 = warm core, 1 = bright rim)
    const dist = Math.hypot(nx - 0.5, ny - 0.5) * 2;
    return Math.max(0, Math.min(1, dist));
  };

  const triggerSurfaceVisual = useCallback(
    (nx: number, ny: number, strength = 1) => {
      const canvas = canvasRef.current;
      const rect = canvas?.getBoundingClientRect();
      const w = rect?.width ?? 320;
      const h = rect?.height ?? 320;
      const st = animRef.current;

      if (factionRef.current === "rain") {
        const idx = Math.max(
          0,
          Math.min(
            st.strings.length - 1,
            Math.round(nx * (st.strings.length - 1)),
          ),
        );
        st.strings[idx].amp = Math.min(1, st.strings[idx].amp + 0.88 * strength);
        if (idx > 0) {
          st.strings[idx - 1].amp = Math.min(1, st.strings[idx - 1].amp + 0.3);
        }
        if (idx < st.strings.length - 1) {
          st.strings[idx + 1].amp = Math.min(1, st.strings[idx + 1].amp + 0.3);
        }
      } else if (factionRef.current === "fog") {
        st.chamberEnergy = Math.min(1, st.chamberEnergy + 0.75 * strength);
      } else {
        st.bowlEnergy = Math.min(1, st.bowlEnergy + 0.75 * strength);
      }

      if (st.ripples.length > 14) st.ripples.shift();
      st.ripples.push({
        x: nx * w,
        y: ny * h,
        r: 10,
        maxR: Math.min(w, h) * 0.48,
        alpha: 0.72,
        tint: factionRef.current === "rain" ? "silver" : "amber",
      });
    },
    [],
  );

  const handleSurfacePointerDown = (
    e: React.PointerEvent<HTMLCanvasElement>,
  ) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore synthetic or assistive pointer events without an active hardware pointerId
    }

    pointerDownRef.current = true;
    setIsHolding(true);
    animRef.current.pointerActive = true;
    animRef.current.pointerX = nx;
    animRef.current.pointerY = ny;
    lastStrumColRef.current = Math.round(nx * 8);
    lastMoveCastAtRef.current = performance.now();

    triggerIosTapticFallback();
    triggerSurfaceVisual(nx, ny, 1);
    onPlayGesture(1.1, {
      pitchNorm: computePitchNorm(nx, ny, factionRef.current),
    });

    if (holdTimerRef.current) window.clearInterval(holdTimerRef.current);
    holdTimerRef.current = window.setInterval(() => {
      if (!pointerDownRef.current) return;
      const px = animRef.current.pointerX;
      const py = animRef.current.pointerY;
      triggerSurfaceVisual(px, py, 0.75);
      onPlayGesture(1.0, {
        pitchNorm: computePitchNorm(px, py, factionRef.current),
      });
    }, 520);
  };

  const handleSurfacePointerMove = (
    e: React.PointerEvent<HTMLCanvasElement>,
  ) => {
    if (!pointerDownRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    animRef.current.pointerX = nx;
    animRef.current.pointerY = ny;

    const now = performance.now();
    if (factionRef.current === "rain") {
      // Strumming across the 9 Rain Strings triggers crisp D-pentatonic notes!
      const col = Math.max(0, Math.min(8, Math.round(nx * 8)));
      if (col !== lastStrumColRef.current && now - lastMoveCastAtRef.current > 85) {
        lastStrumColRef.current = col;
        lastMoveCastAtRef.current = now;
        triggerSurfaceVisual(nx, ny, 0.92);
        onPlayGesture(1.0, { pitchNorm: col / 8 });
      }
    } else if (now - lastMoveCastAtRef.current > 240) {
      lastMoveCastAtRef.current = now;
      triggerSurfaceVisual(nx, ny, 0.65);
      onPlayGesture(1.0, {
        pitchNorm: computePitchNorm(nx, ny, factionRef.current),
      });
    }
  };

  const handleSurfacePointerUp = () => {
    pointerDownRef.current = false;
    setIsHolding(false);
    animRef.current.pointerActive = false;
    if (holdTimerRef.current) {
      window.clearInterval(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  const handleTriggerLandmark = () => {
    if (!heldLandmark) return;
    triggerIosTapticFallback();
    setLandmarkPulse(true);
    window.setTimeout(() => setLandmarkPulse(false), 600);
    onPlayLandmark(heldLandmark);
  };

  const voice = VOICE_INSTRUMENTS[faction];
  const landmarkMeta = heldLandmark ? LANDMARK_INSTRUMENTS[heldLandmark] : null;
  const skyHint = formatSkyPositionHint(selfAnchorX);
  // Keep Open Play spacious: only show sensor activation pill when user picks Tilt or Breath
  const needsMotionPrompt = inputMode === "tilt" && motionStatus === "idle";
  const needsMicPrompt = inputMode === "breath" && micStatus === "idle";

  const cavityBorderClass = activePhenomenon
    ? activePhenomenon.kind === "sunshower_prism"
      ? "border-[#ffd88a]/70 shadow-[inset_0_0_48px_rgba(0,0,0,0.85),0_0_28px_rgba(176,214,224,0.28)]"
      : "border-[#ffd88a]/75 shadow-[inset_0_0_48px_rgba(0,0,0,0.85),0_0_30px_rgba(255,204,102,0.32)]"
    : incomingPass
      ? "border-[#ffe2a8]/60 shadow-[inset_0_0_48px_rgba(0,0,0,0.85),0_0_24px_rgba(255,216,138,0.24)]"
      : "border-[#ffcf70]/20 shadow-[inset_0_0_48px_rgba(0,0,0,0.85)]";

  return (
    <main
      className="fixed inset-0 flex flex-col justify-between overflow-hidden select-none text-[#f4ead5]"
      style={{
        background:
          "radial-gradient(circle at 50% 24%, #18130b 0%, #0b0906 62%, #060503 100%)",
        paddingTop: "max(14px, env(safe-area-inset-top))",
        paddingBottom: "max(14px, env(safe-area-inset-bottom))",
        paddingLeft: "max(14px, env(safe-area-inset-left))",
        paddingRight: "max(14px, env(safe-area-inset-right))",
      }}
    >
      {/* Hidden native switch used solely for iOS 18+ Safari Taptic micro-feedback on user gestures */}
      <label
        ref={iosSwitchLabelRef}
        aria-hidden="true"
        className="pointer-events-none fixed -top-10 -left-10 h-0 w-0 overflow-hidden opacity-0"
      >
        <input
          type="checkbox"
          tabIndex={-1}
          // @ts-expect-error WebKit iOS 18+ switch attribute for native Taptic click
          switch=""
        />
      </label>

      {/* TOP BAR: 1:1 Synced Personal Light + Horizontal Sky Compass + Orchestra Sound */}
      <header className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              triggerIosTapticFallback();
              onCallPing();
            }}
            className="flex items-center gap-2.5 rounded-full border border-[#ffcf70]/30 bg-[#1a140a]/85 px-3 py-1.5 text-left transition active:scale-95"
            aria-label="Flash my light in the big sky"
          >
            <span
              className={`h-3 w-3 rounded-full transition-all duration-300 ${
                orbFlash
                  ? "scale-125 bg-[#fff6dc] shadow-[0_0_16px_#ffd478]"
                  : hasBornLight
                    ? "bg-[#ffd27a] shadow-[0_0_9px_rgba(255,210,122,0.75)]"
                    : "bg-[#ffd27a]/45"
              }`}
            />
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#ffe2a6]">
              {hasBornLight ? "Ping My Light" : "Touch to Light Sky"}
            </span>
          </button>

          <div className="flex items-center gap-1.5">
            <span className="hidden items-center gap-1.5 rounded-full border border-[#f5e6c8]/15 bg-black/40 px-2.5 py-1 font-mono text-[10px] tracking-[0.1em] text-[#f5e6c8]/65 sm:inline-flex">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  realtimeConnected ? "bg-[#ffd27a]" : "bg-[#f5e6c8]/30"
                }`}
              />
              {onlineCount} IN SKY
            </span>
            <button
              type="button"
              onClick={() => {
                triggerIosTapticFallback();
                onToggleSound();
              }}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] transition ${
                soundEnabled
                  ? "border-[#ffcf70]/60 bg-[#ffcf70]/20 text-[#fff0ca]"
                  : "border-[#ffd27a]/45 bg-[#ffcf70]/10 text-[#ffe6b0] shadow-[0_0_12px_rgba(255,207,112,0.18)]"
              }`}
            >
              {!soundEnabled && (
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#ffd27a]" />
              )}
              {soundEnabled ? "Orchestra On" : "Unmute"}
            </button>
            <button
              type="button"
              onClick={() => setNotesOpen((v) => !v)}
              className="rounded-full border border-[#f5e6c8]/20 bg-black/40 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-[#f5e6c8]/75"
              aria-label="About this instrument"
            >
              {notesOpen ? "Close" : "?"}
            </button>
          </div>
        </div>

        {/* Horizontal Sky Compass Strip + Head-Up Story */}
        <div className="flex flex-col gap-1 px-1">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[11.5px] leading-snug text-[#f4ead5]/80">
              <span className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-[#ffcf70]/85">
                Look up ·{" "}
              </span>
              {soundEnabled
                ? `Your phone is ${voice.instrumentName} in the room orchestra.`
                : "Unmute to join the room orchestra — or play silently."}
            </p>
            <span className="shrink-0 font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#ffd88a]/75">
              {skyHint}
            </span>
          </div>

          {/* Razor-thin horizontal compass bar showing where YOUR light sits on the big screen */}
          <div
            className="relative h-1.5 w-full overflow-hidden rounded-full bg-[#f5e6c8]/10"
            aria-label={`Your light is in the ${skyHint.toLowerCase()} of the big screen`}
          >
            <span
              className={`absolute top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-all duration-300 ${
                orbFlash
                  ? "scale-150 bg-[#fff9e8] shadow-[0_0_12px_#ffd478]"
                  : "bg-[#ffd27a] shadow-[0_0_6px_rgba(255,210,122,0.8)]"
              }`}
              style={{ left: `${Math.round(selfAnchorX * 100)}%` }}
            />
          </div>
        </div>

        {/* EQUITABLE SPOTLIGHT ROTATION: Rare London Landmark Solo Baton (Big Ben / Thames Foghorn) */}
        {landmarkMeta ? (
          <button
            type="button"
            onClick={handleTriggerLandmark}
            className={`flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2 text-left transition active:scale-[0.98] ${
              landmarkPulse
                ? "border-[#fff2cc]/90 bg-[#ffd27a]/30 shadow-[0_0_24px_rgba(255,210,122,0.45)]"
                : "border-[#ffd27a]/60 bg-[#ffcf70]/15 shadow-[0_0_18px_rgba(255,204,102,0.16)]"
            }`}
          >
            <div className="min-w-0">
              <div className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-[#ffd682]">
                ★ Rare Solo In Your Palm · {landmarkMeta.title}
              </div>
              <div className="truncate text-[11px] text-[#fff4dc]/85">
                {landmarkMeta.phoneHint}
              </div>
            </div>
            <span className="shrink-0 rounded-full border border-[#ffd88a]/70 bg-[#1a1308]/85 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-[#fff4dc]">
              {landmarkMeta.actionLabel}
            </span>
          </button>
        ) : spotlightNotice ? (
          <div className="rounded-xl border border-[#ffcf70]/15 bg-[#120d06]/70 px-3 py-1.5 text-center font-mono text-[10px] tracking-[0.06em] text-[#f4ead5]/70">
            {spotlightNotice}
          </div>
        ) : null}
      </header>

      {/* CENTER ~62%: TACTILE INSTRUMENT PLAYING SURFACE */}
      <section
        className={`relative my-2 flex min-h-0 flex-1 flex-col overflow-hidden rounded-3xl border bg-[#0c0905]/90 transition-all duration-500 ${cavityBorderClass}`}
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handleSurfacePointerDown}
          onPointerMove={handleSurfacePointerMove}
          onPointerUp={handleSurfacePointerUp}
          onPointerCancel={handleSurfacePointerUp}
          className="h-full w-full touch-none"
          aria-label={`${voice.instrumentName} tactile playing surface`}
        />

        {/* Subtle instrument nameplate inside top of cavity */}
        <div className="pointer-events-none absolute inset-x-4 top-3 flex items-center justify-between">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#ffcf70]/80">
              {voice.instrumentName}
            </div>
            <div className="mt-0.5 text-[11px] text-[#f4ead5]/55">
              {isHolding ? "Resonating across the room…" : voice.gestureHint}
            </div>
          </div>
          {inputMode === "breath" || breathLevel > 0.08 ? (
            <div className="flex items-center gap-1.5 rounded-full border border-[#ffcf70]/25 bg-black/50 px-2.5 py-1 font-mono text-[9px] uppercase tracking-[0.14em] text-[#ffe2a6]">
              <span>Breath</span>
              <span className="h-1.5 w-10 overflow-hidden rounded-full bg-white/10">
                <span
                  className="block h-full bg-[#ffd27a] transition-all duration-75"
                  style={{
                    width: `${Math.min(100, Math.round(breathLevel * 100))}%`,
                  }}
                />
              </span>
            </div>
          ) : null}
        </div>

        {/* Co-Created Phenomenon Banner OR Incoming Spatial Pass ("Catch!") Cue */}
        {activePhenomenon ? (
          <div className="pointer-events-none absolute inset-x-3 bottom-3 rounded-2xl border border-[#ffd88a]/45 bg-[#120d06]/90 px-3.5 py-2.5 text-center shadow-[0_8px_28px_rgba(0,0,0,0.75)] backdrop-blur-md">
            <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#ffd682]">
              {activePhenomenon.wasCaughtPass ? "Caught · " : ""}
              {activePhenomenon.title} · {activePhenomenon.recipe}
            </div>
            <p className="mt-0.5 text-[12px] leading-snug text-[#fff4dc]">
              {activePhenomenon.whisper}
            </p>
          </div>
        ) : incomingPass ? (
          <div className="pointer-events-none absolute inset-x-3 bottom-3 rounded-2xl border border-[#ffe2a8]/45 bg-[#171108]/90 px-3.5 py-2 text-center shadow-xl backdrop-blur-md">
            <div className="font-mono text-[9.5px] uppercase tracking-[0.18em] text-[#ffe2a8]">
              Drifted From Across The Room
            </div>
            <p className="mt-0.5 text-[11.5px] leading-snug text-[#fff4dc]">
              {incomingPass.prompt}
            </p>
          </div>
        ) : (
          <div className="pointer-events-none absolute inset-x-4 bottom-2.5 text-center font-mono text-[9.5px] tracking-[0.06em] text-[#f4ead5]/45">
            {voice.mixHint}
          </div>
        )}
      </section>

      {/* OPTIONAL SENSOR PERMISSION STRIP (compact, only when Tilt or Breath is selected) */}
      {(needsMotionPrompt || needsMicPrompt) && (
        <div className="mb-2 flex items-center justify-center gap-2">
          {needsMotionPrompt && (
            <button
              type="button"
              onClick={onToggleMotion}
              className="rounded-full border border-[#ffcf70]/35 bg-[#1b1409] px-3 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-[#ffe2a6]"
            >
              Enable Gentle Tilt Sensor
            </button>
          )}
          {needsMicPrompt && (
            <button
              type="button"
              onClick={onToggleMic}
              className="rounded-full border border-[#ffcf70]/35 bg-[#1b1409] px-3 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-[#ffe2a6]"
            >
              Enable Breath / Hum Mic
            </button>
          )}
        </div>
      )}

      {/* BOTTOM DECK: Instrument Voice + Inclusive Play Style */}
      <footer className="flex flex-col gap-2">
        <div className="grid grid-cols-3 gap-1.5">
          {(["rain", "fog", "sun"] as const).map((f) => {
            const meta = VOICE_INSTRUMENTS[f];
            const active = faction === f;
            return (
              <button
                key={f}
                type="button"
                onClick={() => {
                  triggerIosTapticFallback();
                  onSelectFaction(f);
                }}
                className={`rounded-2xl border px-2 py-2.5 text-center transition ${
                  active
                    ? "border-[#ffd27a]/70 bg-[#ffcf70]/15 text-[#fff4dc] shadow-[0_0_20px_rgba(255,204,102,0.16)]"
                    : "border-[#f5e6c8]/15 bg-[#120e08]/80 text-[#f5e6c8]/65"
                }`}
              >
                <div className="font-mono text-[10px] uppercase tracking-[0.14em]">
                  {meta.instrumentName}
                </div>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          {INPUT_COMFORT_OPTIONS.map((opt) => {
            const active = inputMode === opt.mode;
            return (
              <button
                key={opt.mode}
                type="button"
                onClick={() => {
                  triggerIosTapticFallback();
                  onSelectInputMode(opt.mode);
                }}
                className={`rounded-xl border px-1.5 py-2 font-mono text-[10px] uppercase tracking-[0.1em] transition ${
                  active
                    ? "border-[#ffd27a]/65 bg-[#ffd27a]/15 text-[#ffe6b0]"
                    : "border-[#f5e6c8]/15 bg-black/45 text-[#f5e6c8]/55"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </footer>

      {/* COMPACT ABOUT / CO-CREATION RECIPES DRAWER */}
      {notesOpen && (
        <div
          className="fixed inset-0 z-40 flex items-end justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setNotesOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-3xl border border-[#ffcf70]/30 bg-[#120d06] p-5 text-[#f4ead5] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#ffd27a]">
                Audience Orchestra · Pocket Instrument
              </span>
              <button
                type="button"
                onClick={() => setNotesOpen(false)}
                className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#f4ead5]/60"
              >
                Close
              </button>
            </div>

            <p className="mt-2.5 text-[13px] leading-relaxed text-[#f4ead5]/85">
              Unmute your phone to turn the room into a distributed chamber
              orchestra. Every player&apos;s sound can drift into another
              person&apos;s palm — catch it to conjure weather neither of you
              can create alone, and watch for the rare{" "}
              <strong>Big Ben</strong> or <strong>Thames Foghorn</strong> solo
              rotating quietly from hand to hand.
            </p>

            <ul className="mt-3 space-y-2 rounded-2xl border border-[#ffcf70]/15 bg-black/40 p-3 text-[12px]">
              <li>
                <strong className="text-[#ffd682]">Rain + Sun</strong> →{" "}
                <em>Sunshower Prism</em> (spectral London halation)
              </li>
              <li>
                <strong className="text-[#ffd682]">Sun + Fog</strong> →{" "}
                <em>Golden Mist Rays</em> (architectural sunbeams)
              </li>
              <li>
                <strong className="text-[#ffd682]">Rain + Fog</strong> →{" "}
                <em>Silver Mist Duet</em> (foghorn fifth &amp; river shimmer)
              </li>
            </ul>

            <p className="mt-3 text-[11px] leading-relaxed text-[#f4ead5]/55">
              Informed by Dorian Peters&apos; Wellbeing Supportive Design
              (METUX) &amp; ADMI inclusive music research — decoupling what you
              create from how you move so touch, gentle tilt, or soft breath
              carry equal expressive weight.
            </p>
          </div>
        </div>
      )}
    </main>
  );
}
