"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  INPUT_COMFORT_OPTIONS,
  VOICE_INSTRUMENTS,
  type InputComfortMode,
  type PhenomenonKind,
} from "@/lib/weather/ensemble";
import type { SensorStatus } from "@/lib/weather/use-weather-sensors";
import type { Faction } from "@/lib/weather/types";

export interface ActivePhenomenonBanner {
  kind: PhenomenonKind;
  title: string;
  recipe: string;
  whisper: string;
  at: number;
}

interface PocketInstrumentProps {
  faction: Faction;
  inputMode: InputComfortMode;
  onlineCount: number;
  realtimeConnected: boolean;
  soundEnabled: boolean;
  hasBornLight: boolean;
  selfPulseTick: number;
  breathLevel: number;
  micStatus: SensorStatus;
  motionStatus: SensorStatus;
  activePhenomenon: ActivePhenomenonBanner | null;
  onSelectFaction: (faction: Faction) => void;
  onSelectInputMode: (mode: InputComfortMode) => void;
  onToggleSound: () => void;
  onPlayGesture: (intensity?: number, opts?: { fromBreath?: boolean; strumPos?: number }) => void;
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

export function PocketInstrument({
  faction,
  inputMode,
  onlineCount,
  realtimeConnected,
  soundEnabled,
  hasBornLight,
  selfPulseTick,
  breathLevel,
  micStatus,
  motionStatus,
  activePhenomenon,
  onSelectFaction,
  onSelectInputMode,
  onToggleSound,
  onPlayGesture,
  onCallPing,
  onToggleMotion,
  onToggleMic,
}: PocketInstrumentProps) {
  const [notesOpen, setNotesOpen] = useState(false);
  const [orbFlash, setOrbFlash] = useState(false);
  const [isHolding, setIsHolding] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const factionRef = useRef<Faction>(faction);
  factionRef.current = faction;
  const breathRef = useRef<number>(breathLevel);
  breathRef.current = breathLevel;
  const phenRef = useRef<ActivePhenomenonBanner | null>(activePhenomenon);
  phenRef.current = activePhenomenon;

  const holdTimerRef = useRef<number | null>(null);
  const pointerDownRef = useRef(false);
  const lastStrumColRef = useRef<number>(-1);
  const lastMoveCastAtRef = useRef<number>(0);

  // Instrument physical animation state (pure Canvas 2D — lightweight & 60fps on mobile)
  const animRef = useRef({
    strings: Array.from({ length: 9 }, () => ({ amp: 0, phase: 0 })),
    ripples: [] as PluckRipple[],
    chamberEnergy: 0,
    bowlEnergy: 0,
    pointerX: 0.5,
    pointerY: 0.5,
    pointerActive: false,
  });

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

  // Clear hold interval on unmount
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

      // Decay energies smoothly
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
        // VOICE 1: RAIN STRINGS — 9 vertical luminous harp/rain filaments
        const count = st.strings.length;
        const padX = width * 0.1;
        const stepX = (width - padX * 2) / (count - 1);
        for (let i = 0; i < count; i++) {
          const str = st.strings[i];
          str.amp = Math.max(0, str.amp - dt * 1.9);
          str.phase += dt * (26 + i * 2.2);
          const bx = padX + i * stepX;
          const vib = Math.sin(str.phase) * str.amp * 16;

          const baseAlpha = 0.22 + str.amp * 0.72;
          const grad = ctx.createLinearGradient(bx, 22, bx, height - 22);
          grad.addColorStop(0, "rgba(255, 232, 188, 0)");
          grad.addColorStop(0.2, `rgba(220, 232, 245, ${(baseAlpha * 0.75).toFixed(3)})`);
          grad.addColorStop(0.5, `rgba(255, 242, 215, ${Math.min(0.98, baseAlpha).toFixed(3)})`);
          grad.addColorStop(0.8, `rgba(220, 232, 245, ${(baseAlpha * 0.75).toFixed(3)})`);
          grad.addColorStop(1, "rgba(255, 232, 188, 0)");

          ctx.strokeStyle = grad;
          ctx.lineWidth = 1.2 + str.amp * 2.1;
          ctx.beginPath();
          ctx.moveTo(bx, 24);
          ctx.quadraticCurveTo(bx + vib, height * 0.5, bx, height - 24);
          ctx.stroke();

          // Tiny raindrop bead gliding gently down vibrating string
          if (str.amp > 0.08) {
            const by = 32 + ((now * 0.22 + i * 71) % (height - 64));
            ctx.fillStyle = `rgba(255, 248, 230, ${(str.amp * 0.9).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(bx + vib * 0.5, by, 2.5 + str.amp * 2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else if (f === "fog") {
        // VOICE 2: MIST CHAMBER — breathing volumetric concentric cloud chamber
        const cx = width * 0.5;
        const cy = height * 0.5;
        const maxR = Math.min(width, height) * 0.42;
        const live = Math.max(st.chamberEnergy, breathRef.current);

        for (let ring = 0; ring < 5; ring++) {
          const frac = (ring + 1) / 5;
          const breathe = Math.sin(t * 1.4 - ring * 0.7) * 5;
          const r = maxR * frac * (0.86 + live * 0.22) + breathe;
          const alpha = (0.14 + live * 0.34) * (1.1 - frac * 0.55);

          ctx.strokeStyle = `rgba(242, 232, 210, ${alpha.toFixed(3)})`;
          ctx.lineWidth = 1.2 + live * 2.4;
          ctx.beginPath();
          ctx.arc(cx, cy, Math.max(8, r), 0, Math.PI * 2);
          ctx.stroke();
        }

        // Soft volumetric breath cloud bloom at center
        const cloudR = maxR * (0.45 + live * 0.55);
        const cg = ctx.createRadialGradient(cx, cy, 4, cx, cy, cloudR);
        cg.addColorStop(0, `rgba(255, 244, 224, ${(0.22 + live * 0.42).toFixed(3)})`);
        cg.addColorStop(0.55, `rgba(224, 212, 188, ${(0.08 + live * 0.2).toFixed(3)})`);
        cg.addColorStop(1, "rgba(220, 210, 190, 0)");
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.arc(cx, cy, cloudR, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // VOICE 3: SOLAR BOWL — warm sodium-amber resonant singing bowl
        const cx = width * 0.5;
        const cy = height * 0.5;
        const maxR = Math.min(width, height) * 0.42;
        const e = st.bowlEnergy;

        // Incandescent solar core
        const coreR = maxR * (0.42 + e * 0.48 + Math.sin(t * 1.9) * 0.03);
        const sg = ctx.createRadialGradient(cx, cy, 2, cx, cy, coreR);
        sg.addColorStop(0, `rgba(255, 244, 204, ${(0.45 + e * 0.45).toFixed(3)})`);
        sg.addColorStop(0.4, `rgba(255, 192, 76, ${(0.22 + e * 0.32).toFixed(3)})`);
        sg.addColorStop(1, "rgba(255, 150, 30, 0)");
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
        ctx.fill();

        // Singing bowl finely etched resonance rings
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

      // Co-created Phenomenon bezel resonance shimmer inside instrument canvas
      if (phen) {
        const ageSec = (Date.now() - phen.at) / 1000;
        if (ageSec < 4.5) {
          const glow = Math.max(0, Math.sin(Math.min(1, ageSec / 4.5) * Math.PI));
          const borderGrad = ctx.createLinearGradient(0, 0, width, height);
          if (phen.kind === "sunshower_prism") {
            borderGrad.addColorStop(0, `rgba(255, 184, 108, ${(glow * 0.72).toFixed(3)})`);
            borderGrad.addColorStop(0.5, `rgba(255, 226, 168, ${(glow * 0.78).toFixed(3)})`);
            borderGrad.addColorStop(1, `rgba(148, 220, 228, ${(glow * 0.72).toFixed(3)})`);
          } else if (phen.kind === "thames_mist_duet") {
            borderGrad.addColorStop(0, `rgba(220, 232, 244, ${(glow * 0.72).toFixed(3)})`);
            borderGrad.addColorStop(1, `rgba(255, 224, 168, ${(glow * 0.62).toFixed(3)})`);
          } else {
            borderGrad.addColorStop(0, `rgba(255, 206, 102, ${(glow * 0.8).toFixed(3)})`);
            borderGrad.addColorStop(1, `rgba(255, 236, 178, ${(glow * 0.65).toFixed(3)})`);
          }
          ctx.strokeStyle = borderGrad;
          ctx.lineWidth = 6;
          ctx.strokeRect(3, 3, width - 6, height - 6);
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
        st.strings[idx].amp = Math.min(1, st.strings[idx].amp + 0.85 * strength);
        if (idx > 0) st.strings[idx - 1].amp = Math.min(1, st.strings[idx - 1].amp + 0.3);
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

  const handleSurfacePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    e.currentTarget.setPointerCapture?.(e.pointerId);

    pointerDownRef.current = true;
    setIsHolding(true);
    animRef.current.pointerActive = true;
    animRef.current.pointerX = nx;
    animRef.current.pointerY = ny;
    lastStrumColRef.current = Math.round(nx * 8);
    lastMoveCastAtRef.current = performance.now();

    triggerSurfaceVisual(nx, ny, 1);
    onPlayGesture(1.1, { strumPos: nx });

    if (holdTimerRef.current) window.clearInterval(holdTimerRef.current);
    holdTimerRef.current = window.setInterval(() => {
      if (!pointerDownRef.current) return;
      triggerSurfaceVisual(
        animRef.current.pointerX,
        animRef.current.pointerY,
        0.75,
      );
      onPlayGesture(1.0, { strumPos: animRef.current.pointerX });
    }, 520);
  };

  const handleSurfacePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!pointerDownRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    animRef.current.pointerX = nx;
    animRef.current.pointerY = ny;

    const now = performance.now();
    if (factionRef.current === "rain") {
      // Strumming across vertical Rain Strings triggers individual plucks
      const col = Math.max(0, Math.min(8, Math.round(nx * 8)));
      if (col !== lastStrumColRef.current && now - lastMoveCastAtRef.current > 110) {
        lastStrumColRef.current = col;
        lastMoveCastAtRef.current = now;
        triggerSurfaceVisual(nx, ny, 0.9);
        onPlayGesture(1.0, { strumPos: nx });
      }
    } else if (now - lastMoveCastAtRef.current > 240) {
      // Slow circling on Solar Bowl or Mist Chamber gently pours energy
      lastMoveCastAtRef.current = now;
      triggerSurfaceVisual(nx, ny, 0.65);
      onPlayGesture(1.0, { strumPos: nx });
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

  const voice = VOICE_INSTRUMENTS[faction];
  const needsMotionPrompt =
    (inputMode === "auto" || inputMode === "tilt") && motionStatus === "idle";
  const needsMicPrompt =
    (inputMode === "auto" || inputMode === "breath") && micStatus === "idle";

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
      {/* TOP BAR: Head-Up Exhibition Story + 1:1 Synced Personal Light + Call Ping */}
      <header className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onCallPing}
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
            <span className="hidden items-center gap-1.5 rounded-full border border-[#f5e6c8]/12 bg-black/40 px-2.5 py-1 font-mono text-[10px] tracking-[0.1em] text-[#f5e6c8]/65 sm:inline-flex">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  realtimeConnected ? "bg-[#ffd27a]" : "bg-[#f5e6c8]/30"
                }`}
              />
              {onlineCount} IN SKY
            </span>
            <button
              type="button"
              onClick={onToggleSound}
              className={`rounded-full border px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] transition ${
                soundEnabled
                  ? "border-[#ffcf70]/55 bg-[#ffcf70]/15 text-[#ffe6b0]"
                  : "border-[#f5e6c8]/20 bg-black/40 text-[#f5e6c8]/70"
              }`}
            >
              {soundEnabled ? "Sound On" : "Sound"}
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

        {/* Concise Head-Up Instrument Framing */}
        <div className="flex items-baseline justify-between gap-2 px-1">
          <p className="text-[12px] leading-snug text-[#f4ead5]/80">
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#ffcf70]/85">
              Look up at the sky ·{" "}
            </span>
            Your phone is now{" "}
            <strong className="font-medium text-[#fff2d4]">
              {voice.instrumentName}
            </strong>
            .
          </p>
          <span className="shrink-0 font-mono text-[10px] tracking-[0.1em] text-[#f4ead5]/45 sm:hidden">
            {onlineCount} live
          </span>
        </div>
      </header>

      {/* CENTER ~60%: TACTILE INSTRUMENT PLAYING SURFACE */}
      <section className="relative my-2 flex min-h-0 flex-1 flex-col overflow-hidden rounded-3xl border border-[#ffcf70]/22 bg-[#0c0905]/90 shadow-[inset_0_0_48px_rgba(0,0,0,0.85)]">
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
        <div className="pointer-events-none absolute inset-x-4 top-3.5 flex items-center justify-between">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#ffcf70]/75">
              {voice.instrumentName}
            </div>
            <div className="mt-0.5 text-[11px] text-[#f4ead5]/55">
              {isHolding ? "Resonating into London sky…" : voice.gestureHint}
            </div>
          </div>
          {inputMode === "breath" || breathLevel > 0.08 ? (
            <div className="flex items-center gap-1.5 rounded-full border border-[#ffcf70]/25 bg-black/50 px-2.5 py-1 font-mono text-[9px] uppercase tracking-[0.14em] text-[#ffe2a6]">
              <span>Breath</span>
              <span className="h-1.5 w-10 overflow-hidden rounded-full bg-white/10">
                <span
                  className="block h-full bg-[#ffd27a] transition-all duration-75"
                  style={{ width: `${Math.min(100, Math.round(breathLevel * 100))}%` }}
                />
              </span>
            </div>
          ) : null}
        </div>

        {/* Co-Created Phenomenon Resonance Banner (pops warmly when 2 voices meet!) */}
        {activePhenomenon ? (
          <div className="pointer-events-none absolute inset-x-3 bottom-3 rounded-2xl border border-[#ffd88a]/45 bg-[#120d06]/90 px-3.5 py-2.5 text-center shadow-[0_8px_28px_rgba(0,0,0,0.75)] backdrop-blur-md">
            <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#ffd682]">
              {activePhenomenon.title} · {activePhenomenon.recipe}
            </div>
            <p className="mt-0.5 text-[12px] leading-snug text-[#fff4dc]">
              {activePhenomenon.whisper}
            </p>
          </div>
        ) : (
          <div className="pointer-events-none absolute inset-x-4 bottom-3 text-center font-mono text-[10px] tracking-[0.06em] text-[#f4ead5]/42">
            {voice.mixHint}
          </div>
        )}
      </section>

      {/* OPTIONAL SENSOR PERMISSION STRIP (when tilt / breath sensor is idle) */}
      {(needsMotionPrompt || needsMicPrompt) && (
        <div className="mb-2 flex flex-wrap items-center justify-center gap-2">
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
        {/* Row 1: Instrument Voice */}
        <div className="grid grid-cols-3 gap-1.5">
          {(["rain", "fog", "sun"] as const).map((f) => {
            const meta = VOICE_INSTRUMENTS[f];
            const active = faction === f;
            return (
              <button
                key={f}
                type="button"
                onClick={() => onSelectFaction(f)}
                className={`rounded-2xl border px-2 py-2.5 text-center transition ${
                  active
                    ? "border-[#ffd27a]/75 bg-[#ffcf70]/16 text-[#fff4dc] shadow-[0_0_20px_rgba(255,204,102,0.16)]"
                    : "border-[#f5e6c8]/14 bg-[#120e08]/80 text-[#f5e6c8]/65"
                }`}
              >
                <div className="font-mono text-[10px] uppercase tracking-[0.14em]">
                  {meta.instrumentName}
                </div>
              </button>
            );
          })}
        </div>

        {/* Row 2: Play Style (Inclusive Playing Techniques) */}
        <div className="grid grid-cols-4 gap-1.5">
          {INPUT_COMFORT_OPTIONS.map((opt) => {
            const active = inputMode === opt.mode;
            return (
              <button
                key={opt.mode}
                type="button"
                onClick={() => onSelectInputMode(opt.mode)}
                className={`rounded-xl border px-1.5 py-2 font-mono text-[10px] uppercase tracking-[0.1em] transition ${
                  active
                    ? "border-[#ffd27a]/65 bg-[#ffd27a]/15 text-[#ffe6b0]"
                    : "border-[#f5e6c8]/12 bg-black/45 text-[#f5e6c8]/55"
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
                Ensemble Pocket Instrument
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
              Instead of competing over London&apos;s weather, every phone in the
              room is an instrument. Tap <strong>Ping My Light</strong> to watch
              your own light ripple on the big screen, then play alongside
              someone else to conjure weather neither of you can make alone:
            </p>

            <ul className="mt-3 space-y-2 rounded-2xl border border-[#ffcf70]/15 bg-black/40 p-3 text-[12px]">
              <li>
                <strong className="text-[#ffd682]">Rain + Sun</strong> →{" "}
                <em>Sunshower Prism</em> (atmospheric London rainbow)
              </li>
              <li>
                <strong className="text-[#ffd682]">Sun + Fog</strong> →{" "}
                <em>Golden Mist Rays</em> (Tate Modern crepuscular sunbeams)
              </li>
              <li>
                <strong className="text-[#ffd682]">Rain + Fog</strong> →{" "}
                <em>Silver Mist Duet</em> (foghorn fifth &amp; river tide)
              </li>
            </ul>

            <p className="mt-3 text-[11px] leading-relaxed text-[#f4ead5]/55">
              Informed by Dorian Peters&apos; Wellbeing Supportive Design
              (METUX) — decoupling what you create from how you move so gentle
              touch, wrist tilt, or soft breath carry equal expressive weight.
            </p>
          </div>
        </div>
      )}
    </main>
  );
}
