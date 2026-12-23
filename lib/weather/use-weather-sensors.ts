"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { clamp } from "@/lib/weather/tuning";

export type SensorStatus =
  | "idle"
  | "calibrating"
  | "active"
  | "denied"
  | "unsupported";

interface UseWeatherSensorsOptions {
  enabled: boolean;
  onShakeRain: (tilt: number, intensity: number) => void;
  onBlowFog: (strength: number) => void;
  /** Optional gentle wrist-tilt callback (Autonomy / cross-disability comfort mode — no vigorous shake required) */
  onGentleTilt?: (tiltNorm: number, strength: number) => void;
  /** When true, accepts gentler exhale or quiet vocal hums without requiring forceful wind shear */
  softBreathMode?: boolean;
}

interface DeviceMotionEventConstructorWithPermission {
  requestPermission?: () => Promise<"granted" | "denied">;
}

export function useWeatherSensors({
  enabled,
  onShakeRain,
  onBlowFog,
  onGentleTilt,
  softBreathMode = false,
}: UseWeatherSensorsOptions) {
  const [motionStatus, setMotionStatus] = useState<SensorStatus>("idle");
  const [micStatus, setMicStatus] = useState<SensorStatus>("idle");

  const onShakeRainRef = useRef(onShakeRain);
  const onBlowFogRef = useRef(onBlowFog);
  const onGentleTiltRef = useRef(onGentleTilt);
  const softBreathModeRef = useRef(softBreathMode);
  onShakeRainRef.current = onShakeRain;
  onBlowFogRef.current = onBlowFog;
  onGentleTiltRef.current = onGentleTilt;
  softBreathModeRef.current = softBreathMode;

  // Motion state refs
  const motionActiveRef = useRef(false);
  const lastShakeAtRef = useRef(0);
  const lastTiltAtRef = useRef(0);
  const prevGravityRef = useRef<{ x: number; y: number; z: number } | null>(
    null,
  );

  // Mic breath detection refs
  const micStreamRef = useRef<MediaStream | null>(null);
  const micAudioCtxRef = useRef<AudioContext | null>(null);
  const micRafRef = useRef<number | null>(null);
  const lastBlowAtRef = useRef(0);

  const stopMic = useCallback(() => {
    if (micRafRef.current !== null) {
      cancelAnimationFrame(micRafRef.current);
      micRafRef.current = null;
    }
    if (micStreamRef.current) {
      for (const track of micStreamRef.current.getTracks()) {
        track.stop();
      }
      micStreamRef.current = null;
    }
    if (micAudioCtxRef.current) {
      void micAudioCtxRef.current.close();
      micAudioCtxRef.current = null;
    }
    setMicStatus((prev) => (prev === "active" || prev === "calibrating" ? "idle" : prev));
  }, []);

  // Attach/detach DeviceMotion listener when active
  useEffect(() => {
    if (!enabled || motionStatus !== "active") {
      motionActiveRef.current = false;
      return;
    }
    motionActiveRef.current = true;

    const handleMotion = (e: DeviceMotionEvent) => {
      if (!motionActiveRef.current) return;

      let ax = 0;
      let ay = 0;
      let az = 0;

      if (
        e.acceleration &&
        (e.acceleration.x !== null ||
          e.acceleration.y !== null ||
          e.acceleration.z !== null)
      ) {
        ax = e.acceleration.x ?? 0;
        ay = e.acceleration.y ?? 0;
        az = e.acceleration.z ?? 0;
      } else if (e.accelerationIncludingGravity) {
        const gx = e.accelerationIncludingGravity.x ?? 0;
        const gy = e.accelerationIncludingGravity.y ?? 0;
        const gz = e.accelerationIncludingGravity.z ?? 0;
        if (!prevGravityRef.current) {
          prevGravityRef.current = { x: gx, y: gy, z: gz };
          return;
        }
        ax = gx - prevGravityRef.current.x;
        ay = gy - prevGravityRef.current.y;
        az = gz - prevGravityRef.current.z;
        prevGravityRef.current = { x: gx, y: gy, z: gz };
      }

      const mag = Math.hypot(ax, ay, az);
      const now = performance.now();
      if (mag > 11.5 && now - lastShakeAtRef.current > 220) {
        lastShakeAtRef.current = now;
        const tilt = clamp(ax / 11, -1, 1);
        const intensity = mag > 22 ? 2 : 1;
        onShakeRainRef.current(tilt, intensity);
      }

      // Gentle wrist-tilt detection using gravity vector (no forceful shaking needed!)
      if (onGentleTiltRef.current && e.accelerationIncludingGravity) {
        const gx = e.accelerationIncludingGravity.x ?? 0;
        const gy = e.accelerationIncludingGravity.y ?? 0;
        const tiltNorm = clamp(gx / 7.5, -1, 1);
        const tiltMag = Math.max(Math.abs(gx), Math.abs(gy) > 7.5 ? 0 : Math.abs(gy) * 0.45);
        if (tiltMag > 2.6 && now - lastTiltAtRef.current > 460) {
          lastTiltAtRef.current = now;
          const strength = clamp((tiltMag - 2.2) / 5.2 + 0.5, 0.5, 1.3);
          onGentleTiltRef.current(tiltNorm, strength);
        }
      }
    };

    window.addEventListener("devicemotion", handleMotion, { passive: true });
    return () => {
      motionActiveRef.current = false;
      window.removeEventListener("devicemotion", handleMotion);
    };
  }, [enabled, motionStatus]);

  // Explicit user-gesture trigger for iPhone Motion / Shake permission
  const toggleMotionSensor = useCallback(async () => {
    if (typeof window === "undefined") return;
    if (motionStatus === "active") {
      setMotionStatus("idle");
      return;
    }

    if (typeof DeviceMotionEvent === "undefined") {
      setMotionStatus("unsupported");
      return;
    }

    const dme = DeviceMotionEvent as unknown as DeviceMotionEventConstructorWithPermission;
    if (typeof dme.requestPermission === "function") {
      try {
        const res = await dme.requestPermission();
        setMotionStatus(res === "granted" ? "active" : "denied");
      } catch {
        setMotionStatus("denied");
      }
    } else {
      setMotionStatus("active");
    }
  }, [motionStatus]);

  // Explicit user-gesture trigger for low-frequency (<350Hz) breath-to-fog microphone
  const toggleMicSensor = useCallback(async () => {
    if (typeof window === "undefined") return;
    if (micStatus === "active" || micStatus === "calibrating") {
      stopMic();
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMicStatus("unsupported");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
        video: false,
      });

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const ctx = new AudioCtx();
      if (ctx.state === "suspended") {
        await ctx.resume();
      }

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.55;
      source.connect(analyser);

      micStreamRef.current = stream;
      micAudioCtxRef.current = ctx;

      const binCount = analyser.frequencyBinCount;
      const freqData = new Uint8Array(binCount);
      const binHz = ctx.sampleRate / analyser.fftSize;

      // Frequency band indices:
      // Low wind-shear band: 40 Hz .. 350 Hz (breath hitting bottom iPhone mic)
      // Mid-high speech/venue band: 600 Hz .. 3200 Hz (ambient crowd chatter rejection)
      const lowStart = Math.max(1, Math.floor(40 / binHz));
      const lowEnd = Math.min(binCount - 1, Math.ceil(350 / binHz));
      const midStart = Math.max(lowEnd + 1, Math.floor(600 / binHz));
      const midEnd = Math.min(binCount - 1, Math.ceil(3200 / binHz));

      const calibrationStart = performance.now();
      let calibrationSamples = 0;
      let calibrationLowSum = 0;
      let baselineLow = 0.08;
      let calibrated = false;

      setMicStatus("calibrating");

      const sampleLoop = () => {
        if (!micStreamRef.current || !micAudioCtxRef.current) return;

        analyser.getByteFrequencyData(freqData);

        let lowSum = 0;
        for (let i = lowStart; i <= lowEnd; i++) {
          lowSum += freqData[i] / 255;
        }
        const lowAvg = lowSum / Math.max(1, lowEnd - lowStart + 1);

        let midSum = 0;
        for (let i = midStart; i <= midEnd; i++) {
          midSum += freqData[i] / 255;
        }
        const midAvg = midSum / Math.max(1, midEnd - midStart + 1);

        const now = performance.now();
        if (!calibrated) {
          calibrationLowSum += lowAvg;
          calibrationSamples++;
          if (now - calibrationStart >= 1000) {
            baselineLow = Math.max(
              0.04,
              calibrationLowSum / Math.max(1, calibrationSamples),
            );
            calibrated = true;
            setMicStatus("active");
          }
        } else {
          // Detect <350Hz wind-shear energy ratio (softer threshold in inclusive breath/hum mode)
          const isSoft = softBreathModeRef.current;
          const windRatio = lowAvg / (midAvg + 0.018);
          const surgeThreshold = isSoft
            ? Math.max(baselineLow * 1.55, 0.075)
            : Math.max(baselineLow * 2.05, 0.11);
          const minRatio = isSoft ? 1.08 : 1.42;

          if (
            lowAvg > surgeThreshold &&
            windRatio > minRatio &&
            now - lastBlowAtRef.current > 270
          ) {
            lastBlowAtRef.current = now;
            const strength = clamp((lowAvg - surgeThreshold) * 3.5 + 0.55, 0.55, 1.5);
            onBlowFogRef.current(strength);
          } else {
            // Gently adapt baseline to slow room noise drift when not blowing
            baselineLow = baselineLow * 0.996 + lowAvg * 0.004;
          }
        }

        micRafRef.current = requestAnimationFrame(sampleLoop);
      };

      micRafRef.current = requestAnimationFrame(sampleLoop);
    } catch {
      stopMic();
      setMicStatus("denied");
    }
  }, [micStatus, stopMic]);

  // Cleanup on unmount or when disabled
  useEffect(() => {
    if (!enabled) {
      stopMic();
    }
    return () => {
      stopMic();
    };
  }, [enabled, stopMic]);

  return {
    motionStatus,
    micStatus,
    toggleMotionSensor,
    toggleMicSensor,
  };
}
