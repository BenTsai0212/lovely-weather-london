"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { normalizeShares, resolveDominantWeather } from "@/lib/weather/copy";
import type {
  Faction,
  RealLondonWeather,
  WeatherDominant,
  WeatherShares,
} from "@/lib/weather/types";

export interface CastRecord {
  id: string;
  faction: Faction;
  intensity: number;
  user_id: string;
  created_at_ms: number;
  optimistic?: boolean;
}

const WINDOW_MS = 60_000;
const FLUSH_INTERVAL_MS = 400; // Max 2.5 DB writes/sec per user

const FALLBACK_REAL_LONDON: RealLondonWeather = {
  tempC: 11,
  condition: "Spitting",
  faction: "rain",
  shares: { rain: 0.62, fog: 0.24, sun: 0.14 },
  updatedAt: new Date(0).toISOString(),
};

interface UseWeatherRoomOptions {
  realWeather?: RealLondonWeather | null;
  onRemoteCast?: (cast: { faction: Faction; intensity: number }) => void;
}

export interface WeatherRoomState {
  shares: WeatherShares;
  dominant: WeatherDominant;
  totalCasts: number;
  activeCasters: number;
  isFallbackToReal: boolean;
  realtimeConnected: boolean;
  authStatus: "connecting" | "ready" | "disabled" | "error";
  userId: string | null;
  enqueueCast: (faction: Faction, intensityDelta?: number) => void;
}

function isFaction(v: unknown): v is Faction {
  return v === "rain" || v === "fog" || v === "sun";
}

export function useWeatherRoom({
  realWeather,
  onRemoteCast,
}: UseWeatherRoomOptions = {}): WeatherRoomState {
  const supabaseRef = useRef<ReturnType<typeof createClient> | null>(null);
  if (!supabaseRef.current) {
    supabaseRef.current = createClient();
  }

  const [casts, setCasts] = useState<CastRecord[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<
    "connecting" | "ready" | "disabled" | "error"
  >("connecting");
  const [realtimeConnected, setRealtimeConnected] = useState(false);

  const userIdRef = useRef<string | null>(null);
  const onRemoteCastRef = useRef(onRemoteCast);
  onRemoteCastRef.current = onRemoteCast;

  // Pending batched intensity per faction for throttled DB inserts
  const pendingBatchRef = useRef<Record<Faction, number>>({
    rain: 0,
    fog: 0,
    sun: 0,
  });
  const flushingRef = useRef(false);

  // 1. Background Anonymous Auth (never blocks UI)
  useEffect(() => {
    let cancelled = false;
    const supabase = supabaseRef.current!;

    const ensureAnonSession = async () => {
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        if (sessionData.session?.user) {
          if (!cancelled) {
            userIdRef.current = sessionData.session.user.id;
            setUserId(sessionData.session.user.id);
            setAuthStatus("ready");
          }
          return;
        }

        const { data, error } = await supabase.auth.signInAnonymously();
        if (cancelled) return;

        if (error) {
          const msg = error.message.toLowerCase();
          if (msg.includes("anonymous") && msg.includes("disabled")) {
            setAuthStatus("disabled");
          } else {
            setAuthStatus("error");
          }
          return;
        }

        if (data.user) {
          userIdRef.current = data.user.id;
          setUserId(data.user.id);
          setAuthStatus("ready");
        }
      } catch {
        if (!cancelled) setAuthStatus("error");
      }
    };

    ensureAnonSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (cancelled) return;
      if (session?.user) {
        userIdRef.current = session.user.id;
        setUserId(session.user.id);
        setAuthStatus("ready");
        if (session.access_token) {
          supabase.realtime.setAuth(session.access_token);
        }
      }
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, []);

  // 2. Initial 60s window fetch + Realtime postgres_changes INSERT subscription
  useEffect(() => {
    let cancelled = false;
    const supabase = supabaseRef.current!;

    const fetchRecentCasts = async () => {
      const sinceIso = new Date(Date.now() - WINDOW_MS).toISOString();
      const { data, error } = await supabase
        .from("casts")
        .select("id, faction, intensity, user_id, created_at")
        .gte("created_at", sinceIso)
        .order("created_at", { ascending: false })
        .limit(1500);

      if (cancelled || error || !data) return;

      const parsed: CastRecord[] = [];
      for (const row of data) {
        if (!isFaction(row.faction)) continue;
        parsed.push({
          id: String(row.id),
          faction: row.faction,
          intensity: Math.max(1, Math.min(10, Number(row.intensity) || 1)),
          user_id: String(row.user_id),
          created_at_ms: new Date(row.created_at).getTime(),
        });
      }

      setCasts((prev) => {
        // Keep any unsynced optimistic records from the last few seconds
        const now = Date.now();
        const existingIds = new Set(parsed.map((p) => p.id));
        const keptOptimistic = prev.filter(
          (c) =>
            c.optimistic &&
            now - c.created_at_ms < 5000 &&
            !existingIds.has(c.id),
        );
        return [...parsed, ...keptOptimistic];
      });
    };

    fetchRecentCasts();

    const channel = supabase
      .channel("london-weather-casts")
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "casts",
        },
        (payload) => {
          const row = payload.new as {
            id?: string;
            faction?: string;
            intensity?: number;
            user_id?: string;
            created_at?: string;
          };
          if (!row || !row.id || !isFaction(row.faction)) return;

          const record: CastRecord = {
            id: String(row.id),
            faction: row.faction,
            intensity: Math.max(1, Math.min(10, Number(row.intensity) || 1)),
            user_id: String(row.user_id ?? "remote"),
            created_at_ms: row.created_at
              ? new Date(row.created_at).getTime()
              : Date.now(),
          };

          const isOwn =
            userIdRef.current !== null && record.user_id === userIdRef.current;

          setCasts((prev) => {
            if (prev.some((c) => c.id === record.id)) return prev;
            if (isOwn) {
              // Replace oldest matching optimistic cast from this user & faction
              const optIdx = prev.findIndex(
                (c) => c.optimistic && c.faction === record.faction,
              );
              if (optIdx !== -1) {
                const next = prev.slice();
                next.splice(optIdx, 1, record);
                return next;
              }
            }
            return [record, ...prev];
          });

          if (!isOwn) {
            onRemoteCastRef.current?.({
              faction: record.faction,
              intensity: record.intensity,
            });
          }
        },
      )
      .subscribe((status) => {
        if (!cancelled) {
          const isSub = status === "SUBSCRIBED";
          setRealtimeConnected(isSub);
          if (isSub) {
            void fetchRecentCasts();
          }
        }
      });

    // Periodic 1s prune of casts older than 60s + 6s fallback reconcile if socket ever stalls
    let tickCount = 0;
    const pruneTimer = window.setInterval(() => {
      tickCount++;
      const cutoff = Date.now() - WINDOW_MS;
      setCasts((prev) => {
        const filtered = prev.filter((c) => c.created_at_ms >= cutoff);
        return filtered.length === prev.length ? prev : filtered;
      });
      if (tickCount % 6 === 0) {
        void fetchRecentCasts();
      }
    }, 1000);

    return () => {
      cancelled = true;
      window.clearInterval(pruneTimer);
      supabase.removeChannel(channel);
    };
  }, []);

  // 3. Throttled batch flusher (max ~2.5 inserts/sec per user)
  useEffect(() => {
    const supabase = supabaseRef.current!;

    const flush = async () => {
      if (flushingRef.current) return;
      const uid = userIdRef.current;
      if (!uid) return;

      const batch = pendingBatchRef.current;
      const factionsToSend = (["rain", "fog", "sun"] as const).filter(
        (f) => batch[f] > 0,
      );
      if (factionsToSend.length === 0) return;

      flushingRef.current = true;
      const rows = factionsToSend.map((faction) => {
        const intensity = Math.max(1, Math.min(10, Math.round(batch[faction])));
        batch[faction] = 0;
        return {
          faction,
          intensity,
          user_id: uid,
        };
      });

      try {
        await supabase.from("casts").insert(rows);
      } catch {
        // Optimistic local state remains responsive even on brief network hiccups
      } finally {
        flushingRef.current = false;
      }
    };

    const timer = window.setInterval(flush, FLUSH_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, []);

  const enqueueCast = useCallback((faction: Faction, intensityDelta = 1) => {
    const clampedDelta = Math.max(1, Math.min(5, Math.round(intensityDelta)));
    pendingBatchRef.current[faction] = Math.min(
      10,
      pendingBatchRef.current[faction] + clampedDelta,
    );

    // Zero-latency local optimistic update
    const now = Date.now();
    const optimisticRecord: CastRecord = {
      id: `opt-${now}-${Math.random().toString(36).slice(2, 8)}`,
      faction,
      intensity: clampedDelta,
      user_id: userIdRef.current ?? "local-anon",
      created_at_ms: now,
      optimistic: true,
    };

    setCasts((prev) => [optimisticRecord, ...prev]);
  }, []);

  const computed = useMemo(() => {
    const fallback = realWeather ?? FALLBACK_REAL_LONDON;
    const totalCasts = casts.length;

    if (totalCasts === 0) {
      return {
        shares: normalizeShares(fallback.shares),
        dominant: "idle" as WeatherDominant,
        totalCasts: 0,
        activeCasters: 0,
        isFallbackToReal: true,
      };
    }

    const totals: WeatherShares = { rain: 0, fog: 0, sun: 0 };
    const users = new Set<string>();
    for (const c of casts) {
      totals[c.faction] += c.intensity;
      users.add(c.user_id);
    }

    const shares = normalizeShares(totals);
    const dominant = resolveDominantWeather(shares, totalCasts);

    return {
      shares,
      dominant,
      totalCasts,
      activeCasters: users.size,
      isFallbackToReal: false,
    };
  }, [casts, realWeather]);

  return {
    ...computed,
    realtimeConnected,
    authStatus,
    userId,
    enqueueCast,
  };
}
