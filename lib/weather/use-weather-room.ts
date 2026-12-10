"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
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

export interface BattleBroadcastStart {
  endsAt: number;
  durationSec: number;
  startedAt: number;
}

export interface BattleBroadcastVerdict {
  headline: string;
  sub: string;
  winner: "rain" | "fog" | "sun" | "tied";
  totalCasts: number;
  durationSec: number;
  verdictNumber?: number;
}

export interface RecordVerdictInput {
  winner: "rain" | "fog" | "sun" | "tied";
  rainPct: number;
  fogPct: number;
  sunPct: number;
  totalCasts: number;
  durationSec: number;
  actualTempC: number;
  actualCondition: string;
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
  role?: "stage" | "phone";
  onRemoteCast?: (cast: { faction: Faction; intensity: number }) => void;
  onBattleStart?: (payload: BattleBroadcastStart) => void;
  onBattleCancel?: () => void;
  onBattleVerdict?: (payload: BattleBroadcastVerdict) => void;
}

export interface WeatherRoomState {
  shares: WeatherShares;
  dominant: WeatherDominant;
  totalCasts: number;
  activeCasters: number;
  onlineCount: number;
  verdictCount: number;
  isFallbackToReal: boolean;
  realtimeConnected: boolean;
  authStatus: "connecting" | "ready" | "disabled" | "error";
  userId: string | null;
  enqueueCast: (faction: Faction, intensityDelta?: number) => void;
  broadcastBattleStart: (payload: BattleBroadcastStart) => void;
  broadcastBattleCancel: () => void;
  broadcastBattleVerdict: (payload: BattleBroadcastVerdict) => void;
  recordVerdict: (input: RecordVerdictInput) => Promise<number>;
}

function isFaction(v: unknown): v is Faction {
  return v === "rain" || v === "fog" || v === "sun";
}

export function useWeatherRoom({
  realWeather,
  role = "stage",
  onRemoteCast,
  onBattleStart,
  onBattleCancel,
  onBattleVerdict,
}: UseWeatherRoomOptions = {}): WeatherRoomState {
  const supabaseRef = useRef<ReturnType<typeof createClient> | null>(null);
  if (!supabaseRef.current) {
    supabaseRef.current = createClient();
  }

  const channelRef = useRef<RealtimeChannel | null>(null);
  const presenceKeyRef = useRef<string>(
    `londoner-${Math.random().toString(36).slice(2, 10)}`,
  );

  const [casts, setCasts] = useState<CastRecord[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<
    "connecting" | "ready" | "disabled" | "error"
  >("connecting");
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [onlineCount, setOnlineCount] = useState(1);
  const [verdictCount, setVerdictCount] = useState(0);

  const userIdRef = useRef<string | null>(null);
  const roleRef = useRef(role);
  roleRef.current = role;

  const callbacksRef = useRef({
    onRemoteCast,
    onBattleStart,
    onBattleCancel,
    onBattleVerdict,
  });
  callbacksRef.current = {
    onRemoteCast,
    onBattleStart,
    onBattleCancel,
    onBattleVerdict,
  };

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
            if (sessionData.session.access_token) {
              supabase.realtime.setAuth(sessionData.session.access_token);
            }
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
          if (data.session?.access_token) {
            supabase.realtime.setAuth(data.session.access_token);
          }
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

  // 2. Initial 60s window fetch + verdicts count + Multiplexed Realtime (Postgres Changes + Presence + Broadcast)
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

    const fetchVerdictCount = async () => {
      const { count } = await supabase
        .from("verdicts")
        .select("id", { count: "exact", head: true });
      if (!cancelled && typeof count === "number") {
        setVerdictCount(count);
      }
    };

    void fetchRecentCasts();
    void fetchVerdictCount();

    const channel = supabase
      .channel("london-weather-casts", {
        config: {
          broadcast: { self: false },
          presence: { key: presenceKeyRef.current },
        },
      })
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
            callbacksRef.current.onRemoteCast?.({
              faction: record.faction,
              intensity: record.intensity,
            });
          }
        },
      )
      .on("presence", { event: "sync" }, () => {
        if (cancelled) return;
        const state = channel.presenceState();
        const count = Math.max(1, Object.keys(state).length);
        setOnlineCount(count);
      })
      .on("broadcast", { event: "battle_start" }, ({ payload }) => {
        if (cancelled || !payload) return;
        const p = payload as Partial<BattleBroadcastStart>;
        if (typeof p.endsAt === "number" && typeof p.durationSec === "number") {
          callbacksRef.current.onBattleStart?.({
            endsAt: p.endsAt,
            durationSec: p.durationSec,
            startedAt: p.startedAt ?? Date.now(),
          });
        }
      })
      .on("broadcast", { event: "battle_cancel" }, () => {
        if (cancelled) return;
        callbacksRef.current.onBattleCancel?.();
      })
      .on("broadcast", { event: "battle_verdict" }, ({ payload }) => {
        if (cancelled || !payload) return;
        const p = payload as Partial<BattleBroadcastVerdict>;
        if (typeof p.headline === "string" && typeof p.sub === "string") {
          if (typeof p.verdictNumber === "number") {
            setVerdictCount(p.verdictNumber);
          }
          callbacksRef.current.onBattleVerdict?.({
            headline: p.headline,
            sub: p.sub,
            winner: p.winner ?? "tied",
            totalCasts: p.totalCasts ?? 0,
            durationSec: p.durationSec ?? 60,
            verdictNumber: p.verdictNumber,
          });
        }
      })
      .subscribe((status) => {
        if (!cancelled) {
          const isSub = status === "SUBSCRIBED";
          setRealtimeConnected(isSub);
          if (isSub) {
            void fetchRecentCasts();
            void channel.track({
              role: roleRef.current,
              joined_at: new Date().toISOString(),
            });
          }
        }
      });

    channelRef.current = channel;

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
      channelRef.current = null;
      void supabase.removeChannel(channel);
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

  const broadcastBattleStart = useCallback((payload: BattleBroadcastStart) => {
    void channelRef.current?.send({
      type: "broadcast",
      event: "battle_start",
      payload,
    });
  }, []);

  const broadcastBattleCancel = useCallback(() => {
    void channelRef.current?.send({
      type: "broadcast",
      event: "battle_cancel",
      payload: {},
    });
  }, []);

  const broadcastBattleVerdict = useCallback(
    (payload: BattleBroadcastVerdict) => {
      void channelRef.current?.send({
        type: "broadcast",
        event: "battle_verdict",
        payload,
      });
    },
    [],
  );

  const recordVerdict = useCallback(
    async (input: RecordVerdictInput): Promise<number> => {
      const supabase = supabaseRef.current!;
      const uid = userIdRef.current;
      if (uid) {
        try {
          await supabase.from("verdicts").insert({
            winner: input.winner,
            rain_pct: input.rainPct,
            fog_pct: input.fogPct,
            sun_pct: input.sunPct,
            total_casts: input.totalCasts,
            duration_sec: input.durationSec,
            actual_temp_c: input.actualTempC,
            actual_condition: input.actualCondition,
            created_by: uid,
          });
        } catch {
          // Non-blocking: UI verdict still proceeds smoothly
        }
      }

      try {
        const { count } = await supabase
          .from("verdicts")
          .select("id", { count: "exact", head: true });
        if (typeof count === "number") {
          setVerdictCount(count);
          return count;
        }
      } catch {
        // Ignore count error
      }
      const next = verdictCount + 1;
      setVerdictCount(next);
      return next;
    },
    [verdictCount],
  );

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
    onlineCount,
    verdictCount,
    realtimeConnected,
    authStatus,
    userId,
    enqueueCast,
    broadcastBattleStart,
    broadcastBattleCancel,
    broadcastBattleVerdict,
    recordVerdict,
  };
}
