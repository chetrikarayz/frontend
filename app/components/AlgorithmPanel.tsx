"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Brain,
  Zap,
  ArrowRight,
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
  Activity,
  TrendingUp,
  TrendingDown,
  Shield,
  ChevronDown,
  ChevronUp,
  Loader2,
  Sparkles,
  BarChart3,
  Timer,
  Trophy,
  Ban,
  ArrowRightLeft,
} from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

// ─── Types ──────────────────────────────────────────────────────────────────

interface SwapEvent {
  _id: string;
  transformerId: string;
  status: "PENDING" | "EXECUTED" | "EVALUATED" | "DISMISSED" | "EXPIRED";
  createdAt: string;
  executedAt: string | null;
  executedBy: string | null;
  trigger: {
    windowStart: string;
    windowEnd: string;
    meanCurrents: { R: number; Y: number; B: number };
    meanNeutral: number;
    stdNeutral: number;
    cvNeutral: number;
    neutralThreshold: number;
    unbalanceFactor: number;
    dataPoints: number;
    isConsistent: boolean;
  };
  recommendation: {
    swapperId: string;
    swapperName: string;
    fromPhase: string;
    toPhase: string;
    expectedNeutral: number;
    expectedUnbalance: number;
    improvementPct: number;
    allSimulations: any[];
  };
  evaluation?: {
    evaluatedAt: string;
    preSwapNeutral: number;
    postSwapNeutral: number;
    preSwapUnbalance: number;
    postSwapUnbalance: number;
    neutralReduction: number;
    score: number;
    verdict: "EXCELLENT" | "GOOD" | "FAIR" | "POOR" | "HARMFUL";
  };
  notifications: {
    dashboardSent: boolean;
    emailSent: boolean;
    sentAt: string | null;
  };
}

interface AlgoStats {
  totalEvents: number;
  byStatus: {
    PENDING: number;
    EXECUTED: number;
    EVALUATED: number;
    DISMISSED: number;
    EXPIRED: number;
  };
  scoreStats: {
    average: number | null;
    min: number | null;
    max: number | null;
  };
}

interface AlgoConfig {
  analysisWindowMinutes: number;
  analysisIntervalMinutes: number;
  neutralCurrentThreshold: number;
  cvConsistencyLimit: number;
  minDataPoints: number;
  swapCooldownMinutes: number;
  minImprovementPct: number;
  postSwapMonitorMinutes: number;
  pendingExpiryMinutes: number;
  transformerDeviceId: string;
  algorithmEnabled: boolean;
  notificationEmailsConfigured: boolean;
  smtpConfigured: boolean;
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function timeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function formatTime(dateStr: string): string {
  const d = new Date(dateStr);
  return d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });
}

function formatDate(dateStr: string): string {
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: true });
}

const phaseColor: Record<string, string> = {
  R: "#dc2626", Y: "#d97706", B: "#2563eb", NONE: "#94a3b8",
};

const phaseBg: Record<string, string> = {
  R: "bg-red-50 text-red-700 border-red-200",
  Y: "bg-amber-50 text-amber-700 border-amber-200",
  B: "bg-blue-50 text-blue-700 border-blue-200",
  NONE: "bg-slate-50 text-slate-600 border-slate-200",
};

const verdictConfig: Record<string, { color: string; bg: string; icon: any }> = {
  EXCELLENT: { color: "text-emerald-700", bg: "bg-emerald-50 border-emerald-200", icon: Trophy },
  GOOD: { color: "text-green-700", bg: "bg-green-50 border-green-200", icon: TrendingUp },
  FAIR: { color: "text-amber-700", bg: "bg-amber-50 border-amber-200", icon: Activity },
  POOR: { color: "text-orange-700", bg: "bg-orange-50 border-orange-200", icon: TrendingDown },
  HARMFUL: { color: "text-red-700", bg: "bg-red-50 border-red-200", icon: AlertTriangle },
};

const statusConfig: Record<string, { label: string; color: string; bg: string }> = {
  PENDING: { label: "Pending", color: "text-primary", bg: "bg-orange-50 border-primary/30" },
  EXECUTED: { label: "Executed", color: "text-blue-700", bg: "bg-blue-50 border-blue-200" },
  EVALUATED: { label: "Evaluated", color: "text-emerald-700", bg: "bg-emerald-50 border-emerald-200" },
  DISMISSED: { label: "Dismissed", color: "text-slate-600", bg: "bg-slate-50 border-slate-200" },
  EXPIRED: { label: "Expired", color: "text-slate-500", bg: "bg-slate-50 border-slate-200" },
};

// ─── Phase Badge Component ──────────────────────────────────────────────────

function PhaseBadge({ phase }: { phase: string }) {
  return (
    <span className={`inline-flex items-center justify-center w-6 h-6 rounded-md text-[10px] font-black border ${phaseBg[phase] || phaseBg.NONE}`}>
      {phase}
    </span>
  );
}

// ─── Score Ring Component ───────────────────────────────────────────────────

function ScoreRing({ score, size = 56 }: { score: number; size?: number }) {
  const radius = (size - 8) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (score / 100) * circumference;
  const color = score >= 70 ? "#10b981" : score >= 50 ? "#f59e0b" : score >= 30 ? "#f97316" : "#ef4444";

  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#e2e8f0" strokeWidth={4} />
        <circle
          cx={size / 2} cy={size / 2} r={radius} fill="none"
          stroke={color} strokeWidth={4} strokeLinecap="round"
          strokeDasharray={circumference} strokeDashoffset={offset}
          style={{ transition: "stroke-dashoffset 0.8s ease-in-out" }}
        />
      </svg>
      <span className="absolute text-xs font-black text-slate-900">{score}</span>
    </div>
  );
}

// ─── Main Component ─────────────────────────────────────────────────────────

export default function AlgorithmPanel() {
  const [pending, setPending] = useState<SwapEvent[]>([]);
  const [history, setHistory] = useState<SwapEvent[]>([]);
  const [stats, setStats] = useState<AlgoStats | null>(null);
  const [config, setConfig] = useState<AlgoConfig | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [executing, setExecuting] = useState<string | null>(null);
  const [dismissing, setDismissing] = useState<string | null>(null);
  const [confirmModal, setConfirmModal] = useState<{ id: string; swapperName: string; from: string; to: string } | null>(null);
  const [panelCollapsed, setPanelCollapsed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const headers = useCallback(() => {
    const token = localStorage.getItem("adminToken");
    return {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };
  }, []);

  // ── Fetch pending recommendations ───────────────────────────────────────
  const fetchPending = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/api/algorithm/recommendations/pending`, { headers: headers() });
      if (res.ok) {
        const d = await res.json();
        setPending(d.events || []);
        setLoadFailed(false);
      }
    } catch {
      setLoadFailed(true);
    }
  }, [headers]);

  // ── Fetch recent history ────────────────────────────────────────────────
  const fetchHistory = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/api/algorithm/recommendations?limit=10`, { headers: headers() });
      if (res.ok) {
        const d = await res.json();
        setHistory(d.events || []);
      }
    } catch { /* silent */ }
  }, [headers]);

  // ── Fetch stats ─────────────────────────────────────────────────────────
  const fetchStats = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/api/algorithm/stats`, { headers: headers() });
      if (res.ok) {
        const d = await res.json();
        setStats(d);
      }
    } catch { /* silent */ }
  }, [headers]);

  // ── Fetch config ────────────────────────────────────────────────────────
  const fetchConfig = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/api/algorithm/config`, { headers: headers() });
      if (res.ok) {
        const d = await res.json();
        setConfig(d);
      }
    } catch { /* silent */ }
  }, [headers]);

  // ── Execute swap ────────────────────────────────────────────────────────
  const executeSwap = useCallback(async (eventId: string) => {
    setExecuting(eventId);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/api/algorithm/recommendations/${eventId}/execute`, {
        method: "POST", headers: headers(),
      });
      const d = await res.json();
      if (!res.ok) {
        setError(d.error || "Execution failed");
      } else {
        fetchPending();
        fetchHistory();
        fetchStats();
      }
    } catch {
      setError("Network error during execution");
    } finally {
      setExecuting(null);
      setConfirmModal(null);
    }
  }, [headers, fetchPending, fetchHistory, fetchStats]);

  // ── Dismiss swap ────────────────────────────────────────────────────────
  const dismissSwap = useCallback(async (eventId: string) => {
    setDismissing(eventId);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/api/algorithm/recommendations/${eventId}/dismiss`, {
        method: "POST", headers: headers(),
      });
      if (res.ok) {
        fetchPending();
        fetchHistory();
        fetchStats();
      }
    } catch { /* silent */ }
    finally { setDismissing(null); }
  }, [headers, fetchPending, fetchHistory, fetchStats]);

  // ── Polling ─────────────────────────────────────────────────────────────
  useEffect(() => {
    fetchPending();
    fetchHistory();
    fetchStats();
    fetchConfig();

    const interval = setInterval(() => {
      fetchPending();
      fetchHistory();
      fetchStats();
    }, 15000);

    return () => clearInterval(interval);
  }, [fetchPending, fetchHistory, fetchStats, fetchConfig]);

  // ── Don't render if algorithm is disabled or API not reachable ─────────
  if (config && !config.algorithmEnabled) return null;

  // If all API calls fail, still show a minimal status instead of nothing
  if (loadFailed && !config && history.length === 0) {
    return (
      <div className="bg-white border border-border rounded-xl p-4 shadow-sm flex items-center gap-3">
        <div className="w-8 h-8 bg-slate-100 rounded-lg flex items-center justify-center">
          <Brain size={16} className="text-slate-400" />
        </div>
        <div>
          <p className="text-xs font-bold text-slate-500">AI Phase Balancer</p>
          <p className="text-[10px] text-slate-400">Connecting to algorithm engine...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 md:space-y-4">
      {/* ── Section Header ─────────────────────────────────────────────── */}
      <div className="flex items-center justify-between">
        <button
          onClick={() => setPanelCollapsed(!panelCollapsed)}
          className="flex items-center gap-2.5 group cursor-pointer"
        >
          <div className="w-8 h-8 bg-gradient-to-br from-primary/10 to-orange-100 rounded-lg flex items-center justify-center">
            <Brain size={16} className="text-primary" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              AI Phase Balancer
              <Sparkles size={12} className="text-primary" />
            </h2>
            <p className="text-[11px] text-slate-400 font-medium">
              Automated load balancing engine
            </p>
          </div>
          {panelCollapsed ? (
            <ChevronDown size={14} className="text-slate-400 group-hover:text-slate-600 transition-colors ml-1" />
          ) : (
            <ChevronUp size={14} className="text-slate-400 group-hover:text-slate-600 transition-colors ml-1" />
          )}
        </button>
        {pending.length > 0 && (
          <span className="flex items-center gap-1.5 text-[11px] font-bold text-primary bg-orange-50 border border-primary/20 px-2.5 py-1 rounded-full animate-pulse">
            <span className="w-1.5 h-1.5 bg-primary rounded-full" />
            {pending.length} Swap{pending.length > 1 ? "s" : ""} Pending
          </span>
        )}
      </div>

      {panelCollapsed ? null : (
        <>
          {/* ── Error Banner ───────────────────────────────────────────── */}
          {error && (
            <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 flex items-center gap-3">
              <AlertTriangle size={16} className="text-red-600 shrink-0" />
              <p className="text-xs font-medium text-red-700 flex-1">{error}</p>
              <button onClick={() => setError(null)} className="text-red-400 hover:text-red-600 cursor-pointer">
                <XCircle size={14} />
              </button>
            </div>
          )}

          {/* ── Pending Swap Recommendation Banner ─────────────────────── */}
          {pending.map((event) => (
            <PendingSwapCard
              key={event._id}
              event={event}
              executing={executing === event._id}
              dismissing={dismissing === event._id}
              onExecute={() =>
                setConfirmModal({
                  id: event._id,
                  swapperName: event.recommendation.swapperName,
                  from: event.recommendation.fromPhase,
                  to: event.recommendation.toPhase,
                })
              }
              onDismiss={() => dismissSwap(event._id)}
            />
          ))}

          {/* ── Status + Stats Row ─────────────────────────────────────── */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 md:gap-4">
            <AlgorithmStatusCard config={config} stats={stats} pending={pending} />
            <EvaluationSummaryCard stats={stats} />
          </div>

          {/* ── Swap History Table ─────────────────────────────────────── */}
          {history.length > 0 && (
            <SwapHistoryTable
              events={history}
              expanded={expanded}
              onToggleExpand={(id) => setExpanded(expanded === id ? null : id)}
            />
          )}
        </>
      )}

      {/* ── Confirm Execution Modal ──────────────────────────────────── */}
      {confirmModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50" onClick={() => setConfirmModal(null)}>
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm mx-4 p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-3 mb-4 pb-3 border-b border-primary/20">
              <div className="w-9 h-9 flex items-center justify-center rounded-full bg-orange-50">
                <Zap size={18} className="text-primary" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Execute Phase Swap</h3>
                <p className="text-xs text-slate-500">This will send a command to the hardware.</p>
              </div>
            </div>
            <div className="bg-slate-50 border border-border rounded-lg px-4 py-3 mb-4">
              <p className="text-xs text-slate-600 mb-2">The following swap will be executed:</p>
              <div className="flex items-center gap-2 justify-center">
                <span className="font-bold text-sm text-slate-900">{confirmModal.swapperName}</span>
                <PhaseBadge phase={confirmModal.from} />
                <ArrowRight size={14} className="text-slate-400" />
                <PhaseBadge phase={confirmModal.to} />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setConfirmModal(null)}
                className="text-xs font-bold text-slate-600 px-4 py-2 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => executeSwap(confirmModal.id)}
                disabled={!!executing}
                className="text-xs font-bold bg-primary text-white px-4 py-2 rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
              >
                {executing ? <Loader2 size={12} className="animate-spin" /> : <Zap size={12} />}
                {executing ? "Executing..." : "Confirm Swap"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Pending Swap Card ──────────────────────────────────────────────────────

function PendingSwapCard({
  event, executing, dismissing, onExecute, onDismiss,
}: {
  event: SwapEvent;
  executing: boolean;
  dismissing: boolean;
  onExecute: () => void;
  onDismiss: () => void;
}) {
  const rec = event.recommendation;
  const trig = event.trigger;

  return (
    <div className="bg-gradient-to-r from-orange-50 via-white to-orange-50 border-2 border-primary/30 rounded-xl p-4 md:p-5 shadow-sm shadow-primary/5 relative overflow-hidden">
      {/* Decorative pulse bar */}
      <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-primary via-orange-400 to-primary animate-pulse" />

      <div className="flex flex-col lg:flex-row lg:items-center gap-4">
        {/* Left: Info */}
        <div className="flex-1 space-y-3">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 bg-primary/10 rounded-lg flex items-center justify-center">
              <AlertTriangle size={14} className="text-primary" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">Swap Recommended</h3>
            <span className="text-[10px] font-medium text-slate-400">{timeAgo(event.createdAt)}</span>
          </div>

          {/* Swap Visualization */}
          <div className="flex items-center gap-3 bg-white/80 border border-border rounded-lg px-4 py-2.5">
            <span className="text-xs font-bold text-slate-700">{rec.swapperName}</span>
            <PhaseBadge phase={rec.fromPhase} />
            <ArrowRight size={14} className="text-slate-400" />
            <PhaseBadge phase={rec.toPhase} />
            <span className="ml-auto text-xs font-bold text-emerald-600 flex items-center gap-1">
              <TrendingUp size={12} />
              {rec.improvementPct.toFixed(1)}% improvement
            </span>
          </div>

          {/* Stats Row */}
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
            <span>
              Neutral: <strong className="text-red-600">{trig.meanNeutral.toFixed(2)}A</strong> → <strong className="text-emerald-600">{rec.expectedNeutral.toFixed(2)}A</strong>
            </span>
            <span>Threshold: <strong>{trig.neutralThreshold}A</strong></span>
            <span>Unbalance: <strong>{trig.unbalanceFactor.toFixed(1)}%</strong></span>
            <span>Window: <strong>{trig.dataPoints} pts</strong></span>
          </div>
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={onDismiss}
            disabled={dismissing}
            className="flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-slate-700 bg-white border border-border px-3 py-2 rounded-lg hover:bg-slate-50 transition-all cursor-pointer disabled:opacity-50"
          >
            {dismissing ? <Loader2 size={12} className="animate-spin" /> : <XCircle size={12} />}
            Dismiss
          </button>
          <button
            onClick={onExecute}
            disabled={executing}
            className="flex items-center gap-1.5 text-xs font-bold text-white bg-primary hover:bg-primary/90 px-4 py-2 rounded-lg shadow-md shadow-primary/20 transition-all cursor-pointer disabled:opacity-50 active:scale-95"
          >
            {executing ? <Loader2 size={12} className="animate-spin" /> : <Zap size={12} />}
            Execute Swap
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Algorithm Status Card ──────────────────────────────────────────────────

function AlgorithmStatusCard({
  config, stats, pending,
}: {
  config: AlgoConfig | null;
  stats: AlgoStats | null;
  pending: SwapEvent[];
}) {
  const state = pending.length > 0
    ? { label: "SWAP PENDING", color: "text-primary", bg: "bg-orange-50", dot: "bg-primary" }
    : (stats?.byStatus?.EXECUTED ?? 0) > 0
      ? { label: "EVALUATING", color: "text-blue-600", bg: "bg-blue-50", dot: "bg-blue-500" }
      : { label: "MONITORING", color: "text-emerald-600", bg: "bg-emerald-50", dot: "bg-emerald-500" };

  return (
    <div className="bg-white border border-border rounded-xl p-5 shadow-sm">
      <div className="flex items-center justify-between mb-4 pb-3 border-b border-border">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 bg-slate-100 rounded-lg flex items-center justify-center">
            <Activity size={14} className="text-slate-600" />
          </div>
          <span className="text-sm font-bold text-slate-900">Algorithm Status</span>
        </div>
        <span className={`inline-flex items-center gap-1.5 text-[10px] font-bold px-2 py-1 rounded-full border ${state.bg} ${state.color}`}>
          <span className={`w-1.5 h-1.5 rounded-full ${state.dot} animate-pulse`} />
          {state.label}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Stat label="Monitoring" value={config?.transformerDeviceId || "—"} icon={<Shield size={12} className="text-slate-400" />} />
        <Stat label="Analysis" value={config ? `Every ${config.analysisIntervalMinutes}m` : "—"} icon={<Timer size={12} className="text-slate-400" />} />
        <Stat label="Threshold" value={config ? `${config.neutralCurrentThreshold}A` : "—"} icon={<Zap size={12} className="text-slate-400" />} />
        <Stat label="Total Events" value={stats?.totalEvents?.toString() || "0"} icon={<BarChart3 size={12} className="text-slate-400" />} />
      </div>

      {config && (
        <div className="mt-3 pt-3 border-t border-border flex items-center gap-3 text-[10px] text-slate-400">
          <span className="flex items-center gap-1">
            {config.algorithmEnabled
              ? <><CheckCircle2 size={10} className="text-emerald-500" /> Engine ON</>
              : <><Ban size={10} className="text-red-500" /> Engine OFF</>}
          </span>
          <span>•</span>
          <span>{config.smtpConfigured ? "Email ON" : "No email"}</span>
          <span>•</span>
          <span>Window: {config.analysisWindowMinutes}m</span>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return (
    <div className="bg-slate-50 rounded-lg px-3 py-2 flex items-center gap-2">
      {icon}
      <div>
        <p className="text-[10px] text-slate-400 font-medium">{label}</p>
        <p className="text-xs font-bold text-slate-900 font-mono">{value}</p>
      </div>
    </div>
  );
}

// ─── Evaluation Summary Card ────────────────────────────────────────────────

function EvaluationSummaryCard({ stats }: { stats: AlgoStats | null }) {
  const evaluated = stats?.byStatus?.EVALUATED ?? 0;
  const total = stats?.totalEvents ?? 0;
  const avgScore = stats?.scoreStats?.average;
  const executed = (stats?.byStatus?.EXECUTED ?? 0) + evaluated;

  return (
    <div className="bg-white border border-border rounded-xl p-5 shadow-sm">
      <div className="flex items-center gap-2.5 mb-4 pb-3 border-b border-border">
        <div className="w-7 h-7 bg-slate-100 rounded-lg flex items-center justify-center">
          <Trophy size={14} className="text-slate-600" />
        </div>
        <span className="text-sm font-bold text-slate-900">Performance Summary</span>
      </div>

      {total === 0 ? (
        <div className="flex flex-col items-center justify-center py-4 text-center">
          <Brain size={28} className="text-slate-200 mb-2" />
          <p className="text-xs text-slate-400 font-medium">No swap events yet</p>
          <p className="text-[10px] text-slate-300 mt-0.5">The algorithm is monitoring the system</p>
        </div>
      ) : (
        <div className="flex items-center gap-5">
          {/* Score Ring */}
          {avgScore !== null && avgScore !== undefined ? (
            <div className="flex flex-col items-center gap-1 shrink-0">
              <ScoreRing score={Math.round(avgScore)} size={64} />
              <span className="text-[10px] font-bold text-slate-400">AVG SCORE</span>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-1 shrink-0">
              <div className="w-16 h-16 rounded-full border-4 border-slate-100 flex items-center justify-center">
                <Clock size={20} className="text-slate-300" />
              </div>
              <span className="text-[10px] font-bold text-slate-400">AWAITING</span>
            </div>
          )}

          {/* Metrics */}
          <div className="grid grid-cols-2 gap-3 flex-1">
            <MiniStat label="Swaps Executed" value={executed.toString()} highlight={false} />
            <MiniStat label="Evaluated" value={evaluated.toString()} highlight={false} />
            <MiniStat
              label="Best Score"
              value={stats?.scoreStats?.max !== null && stats?.scoreStats?.max !== undefined ? `${stats.scoreStats.max}` : "—"}
              highlight={true}
            />
            <MiniStat
              label="Worst Score"
              value={stats?.scoreStats?.min !== null && stats?.scoreStats?.min !== undefined ? `${stats.scoreStats.min}` : "—"}
              highlight={false}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function MiniStat({ label, value, highlight }: { label: string; value: string; highlight: boolean }) {
  return (
    <div className={`rounded-lg px-2.5 py-2 ${highlight ? "bg-emerald-50" : "bg-slate-50"}`}>
      <p className="text-[10px] text-slate-400 font-medium">{label}</p>
      <p className={`text-sm font-black font-mono ${highlight ? "text-emerald-700" : "text-slate-900"}`}>{value}</p>
    </div>
  );
}

// ─── Swap History Table ─────────────────────────────────────────────────────

function SwapHistoryTable({
  events, expanded, onToggleExpand,
}: {
  events: SwapEvent[];
  expanded: string | null;
  onToggleExpand: (id: string) => void;
}) {
  return (
    <div className="bg-white border border-border rounded-xl shadow-sm overflow-hidden">
      <div className="flex items-center gap-2.5 px-5 py-3 border-b border-border">
        <div className="w-7 h-7 bg-slate-100 rounded-lg flex items-center justify-center">
          <BarChart3 size={14} className="text-slate-600" />
        </div>
        <span className="text-sm font-bold text-slate-900">Recent Swap Events</span>
        <span className="text-[10px] font-medium text-slate-400 ml-auto">Last {events.length}</span>
      </div>

      <div className="divide-y divide-border">
        {events.map((event) => (
          <SwapHistoryRow
            key={event._id}
            event={event}
            isExpanded={expanded === event._id}
            onToggle={() => onToggleExpand(event._id)}
          />
        ))}
      </div>
    </div>
  );
}

function SwapHistoryRow({
  event, isExpanded, onToggle,
}: {
  event: SwapEvent;
  isExpanded: boolean;
  onToggle: () => void;
}) {
  const rec = event.recommendation;
  const sc = statusConfig[event.status] || statusConfig.EXPIRED;
  const ev = event.evaluation;
  const vc = ev ? verdictConfig[ev.verdict] : null;
  const VerdictIcon = vc?.icon || Activity;

  return (
    <div>
      {/* Row Header */}
      <button
        onClick={onToggle}
        className="w-full flex items-center gap-3 px-5 py-3 hover:bg-slate-50/50 transition-colors text-left cursor-pointer"
      >
        {/* Time */}
        <span className="text-[11px] font-mono text-slate-400 w-20 shrink-0">{formatTime(event.createdAt)}</span>

        {/* Swap info */}
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-xs font-bold text-slate-700 truncate">{rec.swapperName}</span>
          <PhaseBadge phase={rec.fromPhase} />
          <ArrowRightLeft size={10} className="text-slate-300" />
          <PhaseBadge phase={rec.toPhase} />
        </div>

        {/* Status badge */}
        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${sc.bg} ${sc.color} shrink-0`}>
          {sc.label}
        </span>

        {/* Score if evaluated */}
        {ev && (
          <div className="flex items-center gap-1.5 ml-auto shrink-0">
            <ScoreRing score={ev.score} size={28} />
            <span className={`text-[10px] font-bold ${vc?.color || "text-slate-500"}`}>
              {ev.verdict}
            </span>
          </div>
        )}

        {!ev && <div className="ml-auto" />}

        <ChevronDown
          size={12}
          className={`text-slate-300 shrink-0 transition-transform ${isExpanded ? "rotate-180" : ""}`}
        />
      </button>

      {/* Expanded Detail */}
      {isExpanded && (
        <div className="px-5 pb-4 pt-1 bg-slate-50/50 border-t border-border/50">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-[11px]">
            <DetailItem label="Trigger Time" value={formatDate(event.createdAt)} />
            <DetailItem label="Mean Neutral" value={`${event.trigger.meanNeutral.toFixed(3)}A`} />
            <DetailItem label="Threshold" value={`${event.trigger.neutralThreshold}A`} />
            <DetailItem label="CV" value={event.trigger.cvNeutral.toFixed(3)} />
            <DetailItem label="Unbalance" value={`${event.trigger.unbalanceFactor.toFixed(2)}%`} />
            <DetailItem label="Data Points" value={event.trigger.dataPoints.toString()} />
            <DetailItem label="Expected Neutral" value={`${rec.expectedNeutral.toFixed(3)}A`} />
            <DetailItem label="Improvement" value={`${rec.improvementPct.toFixed(1)}%`} />
          </div>

          {/* Phase currents */}
          <div className="mt-3 flex items-center gap-4 text-[11px]">
            <span className="text-slate-400 font-medium">Phase Currents:</span>
            <span className="font-mono font-bold" style={{ color: phaseColor.R }}>
              R: {event.trigger.meanCurrents.R.toFixed(2)}A
            </span>
            <span className="font-mono font-bold" style={{ color: phaseColor.Y }}>
              Y: {event.trigger.meanCurrents.Y.toFixed(2)}A
            </span>
            <span className="font-mono font-bold" style={{ color: phaseColor.B }}>
              B: {event.trigger.meanCurrents.B.toFixed(2)}A
            </span>
          </div>

          {/* Post-evaluation details */}
          {ev && (
            <div className="mt-3 pt-3 border-t border-border/50">
              <div className="flex items-center gap-2 mb-2">
                <VerdictIcon size={12} className={vc?.color || "text-slate-500"} />
                <span className="text-[11px] font-bold text-slate-700">Post-Swap Evaluation</span>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-[11px]">
                <DetailItem label="Pre-Swap Neutral" value={`${ev.preSwapNeutral.toFixed(3)}A`} />
                <DetailItem label="Post-Swap Neutral" value={`${ev.postSwapNeutral.toFixed(3)}A`} />
                <DetailItem label="Reduction" value={`${ev.neutralReduction.toFixed(1)}%`} />
                <DetailItem label="Score" value={`${ev.score}/100`} />
              </div>
            </div>
          )}

          {event.executedAt && (
            <p className="text-[10px] text-slate-400 mt-2">
              Executed {formatDate(event.executedAt)} by <strong>{event.executedBy || "—"}</strong>
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function DetailItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-white rounded-md px-2.5 py-1.5 border border-border/50">
      <p className="text-[10px] text-slate-400 font-medium">{label}</p>
      <p className="text-[11px] font-bold text-slate-800 font-mono">{value}</p>
    </div>
  );
}
