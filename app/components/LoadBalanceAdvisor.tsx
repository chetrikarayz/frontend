"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bell,
  BellRing,
  CheckCircle,
  Gauge,
  Info,
  ShieldCheck,
  Shuffle,
  TrendingDown,
  Zap,
} from "lucide-react";
import {
  DEFAULT_BALANCE_CONFIG,
  analyzeBalance,
  type BalanceRecommendation,
  type LiveLike,
  type MoveRisk,
  type Phase,
  type SwapperLike,
} from "../lib/phase-balance";
import {
  getNotificationPermission,
  requestNotificationPermission,
  showPhaseAlert,
} from "../lib/notifications";

const ALERTS_STORAGE_KEY = "balanceAlertsEnabled";
const RECENT_MOVES_STORAGE_KEY = "balanceRecentMoves";
const NOW_TICK_MS = 5000;
const NOTIFY_COOLDOWN_MS = 5 * 60 * 1000;

const PHASE_STYLE: Record<Phase, { text: string; bg: string; border: string; bar: string }> = {
  R: { text: "text-red-600", bg: "bg-red-50", border: "border-red-200", bar: "bg-red-500" },
  Y: { text: "text-amber-600", bg: "bg-amber-50", border: "border-amber-200", bar: "bg-amber-500" },
  B: { text: "text-blue-600", bg: "bg-blue-50", border: "border-blue-200", bar: "bg-blue-500" },
};

interface LoadBalanceAdvisorProps {
  swappers: SwapperLike[];
  liveData: Record<string, LiveLike>;
  /** Executes the physical move. Must resolve true only when the request succeeded. */
  onExecute: (recommendation: BalanceRecommendation) => Promise<boolean>;
  disabled?: boolean;
}

function PhasePill({ phase }: { phase: Phase }) {
  const style = PHASE_STYLE[phase];
  return (
    <span
      className={`inline-flex items-center justify-center w-6 h-6 rounded-md border text-[11px] font-bold ${style.bg} ${style.border} ${style.text}`}
    >
      {phase}
    </span>
  );
}

function RiskBadge({ risk }: { risk: MoveRisk }) {
  const styles: Record<MoveRisk, string> = {
    low: "bg-green-50 text-green-700 border-green-200",
    medium: "bg-amber-50 text-amber-700 border-amber-200",
    high: "bg-red-50 text-red-700 border-red-200",
  };
  return (
    <span className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${styles[risk]}`}>
      {risk} risk
    </span>
  );
}

function MetricTile({
  label,
  value,
  hint,
  accent,
}: {
  label: string;
  value: string;
  hint?: string;
  accent?: string;
}) {
  return (
    <div className="bg-white border border-border rounded-lg px-3 py-2.5">
      <div className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider">{label}</div>
      <div className={`text-lg font-bold font-mono mt-0.5 ${accent ?? "text-slate-900"}`}>{value}</div>
      {hint && <div className="text-[10px] text-slate-400 mt-0.5">{hint}</div>}
    </div>
  );
}

export default function LoadBalanceAdvisor({
  swappers,
  liveData,
  onExecute,
  disabled = false,
}: LoadBalanceAdvisorProps) {
  const [now, setNow] = useState(() => Date.now());
  const [recentMoves, setRecentMoves] = useState<Record<string, number>>({});
  const [hydrated, setHydrated] = useState(false);
  const [executingId, setExecutingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default");
  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const lastNotifyRef = useRef<{ signature: string; at: number } | null>(null);

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), NOW_TICK_MS);
    return () => clearInterval(tick);
  }, []);

  // One-time hydration of browser-only state (notification permission and the
  // cooldown map). Deliberately deferred to an effect so SSR renders a stable
  // shell; eslint's set-state-in-effect rule is disabled for this read.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    setPermission(getNotificationPermission());
    try {
      setAlertsEnabled(localStorage.getItem(ALERTS_STORAGE_KEY) === "1");
      const raw = localStorage.getItem(RECENT_MOVES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, number>;
        if (parsed && typeof parsed === "object") setRecentMoves(parsed);
      }
    } catch {
      // Ignore malformed localStorage.
    }
    setHydrated(true);
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(RECENT_MOVES_STORAGE_KEY, JSON.stringify(recentMoves));
    } catch {
      // Storage may be unavailable (private mode).
    }
  }, [recentMoves, hydrated]);

  const analysis = useMemo(
    () => analyzeBalance(swappers, liveData, DEFAULT_BALANCE_CONFIG, recentMoves, now),
    [swappers, liveData, recentMoves, now]
  );

  // Fire a browser notification when a new, meaningful suggestion appears.
  useEffect(() => {
    if (!alertsEnabled || permission !== "granted") return;
    const best = analysis.recommendations[0];
    if (!best) return;
    if (analysis.neutralA < DEFAULT_BALANCE_CONFIG.imbalanceThresholdA) return;

    const signature = best.id;
    const timestamp = Date.now();
    const last = lastNotifyRef.current;
    if (last && last.signature === signature && timestamp - last.at < NOTIFY_COOLDOWN_MS) {
      return;
    }
    lastNotifyRef.current = { signature, at: timestamp };

    void showPhaseAlert({
      title: `Balance suggestion: move ${best.swapperName} ${best.from} → ${best.to}`,
      body: `Estimated neutral ${best.currentNeutralA.toFixed(2)} A → ${best.projectedNeutralA.toFixed(2)} A (${best.improvementPct.toFixed(0)}% lower). Open Phase Swappers to approve the move.`,
      tag: `phase-balance-${best.id}`,
    });
  }, [analysis, alertsEnabled, permission]);

  const handleToggleAlerts = useCallback(async () => {
    if (alertsEnabled) {
      setAlertsEnabled(false);
      try {
        localStorage.setItem(ALERTS_STORAGE_KEY, "0");
      } catch {}
      setFeedback(null);
      return;
    }

    const result = await requestNotificationPermission();
    setPermission(result);
    if (result === "granted") {
      setAlertsEnabled(true);
      try {
        localStorage.setItem(ALERTS_STORAGE_KEY, "1");
      } catch {}
      setFeedback(null);
    } else if (result === "denied") {
      setFeedback({
        type: "error",
        message: "Notifications are blocked. Allow them in your browser's site settings, then try again.",
      });
    }
  }, [alertsEnabled]);

  const handleExecute = useCallback(
    async (recommendation: BalanceRecommendation) => {
      if (disabled || executingId) return;
      setExecutingId(recommendation.id);
      setFeedback(null);
      try {
        const ok = await onExecute(recommendation);
        if (ok) {
          setRecentMoves((prev) => ({ ...prev, [recommendation.swapperId]: Date.now() }));
          setFeedback({
            type: "success",
            message: `Move sent: ${recommendation.swapperName} ${recommendation.from} → ${recommendation.to}. Waiting for hardware confirmation.`,
          });
          lastNotifyRef.current = null;
        } else {
          setFeedback({
            type: "error",
            message: `The move for ${recommendation.swapperName} was not accepted by the server.`,
          });
        }
      } catch {
        setFeedback({ type: "error", message: "Network error while executing the move." });
      } finally {
        setExecutingId(null);
      }
    },
    [disabled, executingId, onExecute]
  );

  const neutralColor =
    analysis.neutralA <= DEFAULT_BALANCE_CONFIG.targetNeutralA
      ? "text-green-600"
      : analysis.neutralA < DEFAULT_BALANCE_CONFIG.imbalanceThresholdA
        ? "text-amber-600"
        : "text-red-600";

  const statusLabel =
    analysis.status === "insufficient-data"
      ? "Waiting for live readings"
      : analysis.status === "balanced"
        ? "Balanced"
        : analysis.status === "imbalance"
          ? "Imbalance detected"
          : "No safe single move";

  const statusStyle =
    analysis.status === "insufficient-data"
      ? "bg-slate-100 text-slate-600 border-slate-200"
      : analysis.status === "balanced"
        ? "bg-green-50 text-green-700 border-green-200"
        : analysis.status === "imbalance"
          ? "bg-red-50 text-red-700 border-red-200"
          : "bg-amber-50 text-amber-700 border-amber-200";

  const maxPhase = Math.max(analysis.totals.R, analysis.totals.Y, analysis.totals.B, 0.001);

  return (
    <section className="bg-white border border-border rounded-xl shadow-sm overflow-hidden">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 md:px-5 py-3.5 border-b border-border bg-slate-50/60">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
            <Gauge size={18} className="text-primary" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-bold text-slate-900">Load Balancing Advisor</h2>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${statusStyle}`}>
                {statusLabel}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Estimates neutral current from every swapper load and suggests one safe move at a time. Suggest-only — nothing switches without your click.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleToggleAlerts}
          disabled={permission === "unsupported"}
          title={
            permission === "unsupported"
              ? "This browser does not support notifications"
              : "Get a browser notification when a new balance move is suggested"
          }
          className={`inline-flex items-center justify-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg border transition-colors shrink-0 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
            alertsEnabled
              ? "bg-primary text-white border-primary hover:bg-primary/90"
              : "bg-white text-slate-600 border-border hover:bg-slate-50"
          }`}
        >
          {alertsEnabled ? <BellRing size={13} /> : <Bell size={13} />}
          {alertsEnabled ? "Alerts on" : "Enable alerts"}
        </button>
      </div>

      <div className="p-4 md:p-5 space-y-4">
        {/* Summary */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-slate-50 border border-border rounded-lg px-3 py-2.5">
            <div className="flex items-center gap-1.5 text-[10px] text-slate-400 font-semibold uppercase tracking-wider">
              <Activity size={11} /> Estimated neutral
            </div>
            <div className="flex items-baseline gap-1 mt-0.5">
              <span className={`text-2xl font-bold font-mono ${neutralColor}`}>
                {analysis.neutralA.toFixed(2)}
              </span>
              <span className="text-xs font-medium text-slate-400">A</span>
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">
              Target ≤ {DEFAULT_BALANCE_CONFIG.targetNeutralA.toFixed(1)} A · alert ≥{" "}
              {DEFAULT_BALANCE_CONFIG.imbalanceThresholdA.toFixed(1)} A
            </div>
          </div>

          <div className="bg-slate-50 border border-border rounded-lg px-3 py-2.5">
            <div className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider mb-1.5">
              Phase currents
            </div>
            <div className="space-y-1">
              {(["R", "Y", "B"] as const).map((phase) => (
                <div key={phase} className="flex items-center gap-2">
                  <span className={`w-3 text-[10px] font-bold ${PHASE_STYLE[phase].text}`}>{phase}</span>
                  <div className="flex-1 h-1.5 rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${PHASE_STYLE[phase].bar}`}
                      style={{ width: `${Math.max(2, (analysis.totals[phase] / maxPhase) * 100)}%` }}
                    />
                  </div>
                  <span className="w-14 text-right text-[11px] font-mono font-bold text-slate-700">
                    {analysis.totals[phase].toFixed(2)} A
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <MetricTile
              label="Total load"
              value={`${analysis.totalLoadA.toFixed(2)} A`}
              hint={`${analysis.loads.length} swapper${analysis.loads.length === 1 ? "" : "s"}`}
            />
            <MetricTile
              label="Phase spread"
              value={`${analysis.imbalancePct.toFixed(0)}%`}
              hint="max − min"
              accent={analysis.imbalancePct > 30 ? "text-red-600" : analysis.imbalancePct > 15 ? "text-amber-600" : "text-green-600"}
            />
          </div>
        </div>

        {feedback && (
          <div
            className={`flex items-start gap-2 text-xs rounded-lg border px-3 py-2 ${
              feedback.type === "success"
                ? "bg-green-50 border-green-200 text-green-700"
                : "bg-red-50 border-red-200 text-red-700"
            }`}
          >
            {feedback.type === "success" ? (
              <CheckCircle size={14} className="mt-0.5 shrink-0" />
            ) : (
              <AlertTriangle size={14} className="mt-0.5 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
        )}

        {/* Recommendations */}
        {analysis.recommendations.length > 0 ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                <TrendingDown size={13} className="text-green-600" />
                Suggested moves
              </h3>
              <span className="text-[11px] text-slate-400">
                Ranked by lowest resulting neutral current
              </span>
            </div>

            {analysis.recommendations.map((recommendation, index) => {
              const isExecuting = executingId === recommendation.id;
              return (
                <div
                  key={recommendation.id}
                  className={`rounded-xl border p-3.5 md:p-4 ${
                    index === 0 ? "border-primary/30 bg-primary/[0.03]" : "border-border bg-slate-50/60"
                  }`}
                >
                  <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-white border border-border flex items-center justify-center shrink-0">
                        <Shuffle size={16} className="text-primary" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-slate-900 truncate">{recommendation.swapperName}</span>
                          <RiskBadge risk={recommendation.risk} />
                          {index === 0 && (
                            <span className="text-[10px] font-bold uppercase tracking-wider text-primary">
                              Best move
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                          <PhasePill phase={recommendation.from} />
                          <ArrowRight size={12} className="text-slate-400" />
                          <PhasePill phase={recommendation.to} />
                          <span className="text-[11px] text-slate-500 ml-1">
                            {recommendation.loadCurrentA.toFixed(2)} A load
                            {recommendation.loadPf < 0.999 ? ` · PF ${recommendation.loadPf.toFixed(2)}` : ""}
                          </span>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleExecute(recommendation)}
                      disabled={disabled || executingId !== null}
                      className="inline-flex items-center justify-center gap-1.5 text-xs font-bold bg-primary text-white px-4 py-2 rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0"
                    >
                      <Zap size={14} />
                      {isExecuting ? "Executing..." : "Execute move"}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3">
                    <MetricTile label="Neutral now" value={`${recommendation.currentNeutralA.toFixed(2)} A`} />
                    <MetricTile
                      label="After move"
                      value={`${recommendation.projectedNeutralA.toFixed(2)} A`}
                      accent="text-green-600"
                    />
                    <MetricTile
                      label="Reduction"
                      value={`${recommendation.improvementPct.toFixed(0)}%`}
                      hint={`${recommendation.improvementA.toFixed(2)} A lower`}
                      accent="text-green-600"
                    />
                    <MetricTile
                      label="Resulting phases"
                      value={`${recommendation.projectedTotals.R.toFixed(1)} / ${recommendation.projectedTotals.Y.toFixed(1)} / ${recommendation.projectedTotals.B.toFixed(1)}`}
                      hint="R / Y / B (A)"
                    />
                  </div>

                  <ul className="mt-2.5 space-y-1">
                    {recommendation.reasons.map((reason) => (
                      <li key={reason} className="flex items-start gap-1.5 text-[11px] text-slate-500">
                        <Info size={11} className="mt-0.5 shrink-0 text-slate-400" />
                        <span>{reason}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-border bg-slate-50 px-4 py-6 text-center">
            {analysis.status === "insufficient-data" ? (
              <>
                <AlertTriangle size={18} className="text-amber-500 mx-auto mb-2" />
                <p className="text-sm font-bold text-slate-700">Not enough live data yet</p>
                <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                  The advisor needs active swappers with fresh current readings. Check that devices are online and reporting.
                </p>
              </>
            ) : analysis.status === "balanced" ? (
              <>
                <CheckCircle size={18} className="text-green-600 mx-auto mb-2" />
                <p className="text-sm font-bold text-slate-700">Loads are balanced</p>
                <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                  Estimated neutral current is {analysis.neutralA.toFixed(2)} A, within the{" "}
                  {DEFAULT_BALANCE_CONFIG.targetNeutralA.toFixed(1)} A target. No move recommended.
                </p>
              </>
            ) : (
              <>
                <Info size={18} className="text-slate-400 mx-auto mb-2" />
                <p className="text-sm font-bold text-slate-700">No safe single move found</p>
                <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                  Every candidate move either increases neutral current or does not clear the{" "}
                  {DEFAULT_BALANCE_CONFIG.minImprovementA.toFixed(1)} A / {DEFAULT_BALANCE_CONFIG.minImprovementPct}% improvement threshold.
                  The imbalance may need a manual review or more connected swappers.
                </p>
              </>
            )}
          </div>
        )}

        {/* Safety + diagnostics */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-1 border-t border-border">
          <div className="flex items-start gap-1.5 text-[11px] text-slate-500">
            <ShieldCheck size={13} className="text-green-600 mt-0.5 shrink-0" />
            <span>
              Suggest-only mode. The advisor never switches automatically. Each executed swapper cools down for{" "}
              {Math.round(DEFAULT_BALANCE_CONFIG.cooldownMs / 60000)} minutes to prevent flapping.
            </span>
          </div>
          {analysis.skipped.length > 0 && (
            <details className="text-[11px] text-slate-400 shrink-0">
              <summary className="cursor-pointer hover:text-slate-600">
                {analysis.skipped.length} swapper{analysis.skipped.length === 1 ? "" : "s"} skipped
              </summary>
              <ul className="mt-1 space-y-0.5 max-w-xs">
                {analysis.skipped.map((item, i) => (
                  <li key={`${item.swapperId}-${i}`}>
                    <span className="font-semibold text-slate-500">{item.swapperName}:</span> {item.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </div>
    </section>
  );
}
