"use client";

import { useState } from "react";
import { AlertTriangle, Siren, Gauge, CheckCircle2 } from "lucide-react";
import { apiJson, errorMessage, isAbortError, query } from "../lib/api";
import { usePolling } from "../lib/hooks";

export interface GridAlert {
  id: string;
  deviceId: string;
  type: "neutral_sensor" | "phase_overload";
  phase: "R" | "Y" | "B" | null;
  level: "warning" | "critical";
  open: boolean;
  message: string;
  valuePct: number | null;
  peakPct: number | null;
  startedAt: string;
  lastSeenAt: string;
  endedAt: string | null;
  closeReason: string;
  durationMin: number;
}

const ist = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });

const duration = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`);

/**
 * Open grid alerts (neutral meter, phase overload) from the backend's
 * 1-minute checker. Renders nothing when there are none, unless showEmpty.
 */
export default function GridAlerts({ dtmsId, showEmpty = false }: { dtmsId?: string; showEmpty?: boolean }) {
  const [alerts, setAlerts] = useState<GridAlert[] | null>(null);
  const [error, setError] = useState("");

  usePolling(async (signal) => {
    try {
      const d = await apiJson<{ alerts: GridAlert[] }>(`/api/iot/alerts${query({ open: "true", deviceId: dtmsId })}`, { signal });
      setAlerts(d.alerts);
      setError("");
    } catch (err) {
      if (!isAbortError(err)) setError(errorMessage(err, "Failed to load alerts"));
    }
  }, 60000, dtmsId ?? null);

  if (error) return <div role="alert" className="p-3 rounded-lg text-xs bg-red-50 ring-1 ring-inset ring-red-200 text-red-600">{error}</div>;
  if (!alerts) return null;
  if (!alerts.length) {
    return showEmpty ? (
      <p className="flex items-center gap-2 text-xs text-slate-500"><CheckCircle2 size={14} className="text-green-500" aria-hidden="true" /> No open alerts.</p>
    ) : null;
  }

  return (
    <section aria-label="Open alerts" className="space-y-2">
      {alerts.map(a => {
        const critical = a.level === "critical";
        const Icon = a.type === "phase_overload" ? (critical ? Siren : Gauge) : AlertTriangle;
        return (
          <div
            key={a.id}
            role={critical ? "alert" : "status"}
            className={`flex flex-wrap items-start gap-3 rounded-xl px-4 py-3 ring-1 ring-inset text-xs ${
              critical ? "bg-red-50 ring-red-200 text-red-700" : "bg-amber-50 ring-amber-200 text-amber-800"
            }`}
          >
            <Icon size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="font-medium">{a.message}</p>
              <p className="mt-0.5 opacity-75">
                Since {ist(a.startedAt)} IST · {duration(a.durationMin)}
                {a.peakPct != null && <> · peak <span className="font-mono">{a.peakPct.toFixed(0)}%</span></>}
              </p>
            </div>
            <span className={`text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full ${critical ? "bg-red-600 text-white" : "bg-amber-500 text-white"}`}>
              {a.level}
            </span>
          </div>
        );
      })}
    </section>
  );
}
