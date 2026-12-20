"use client";

// Live DPS optimization engine for one transformer: inputs, the 65/35 load
// forecast, every phase assignment evaluated now / +5 / +10 min, and the
// RECOMMEND or HOLD decision. Applying re-checks on the server first.

import { useState, type ReactNode } from "react";
import { AlertTriangle, ArrowRight, Check, ChevronDown, Cpu, FlaskConical, History, PauseCircle, RefreshCw, Settings2, Shuffle, X } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { apiJson, errorMessage, isAbortError, query } from "../lib/api";
import { usePolling, useSession, useTimeoutCleanup } from "../lib/hooks";
import type { Phase } from "../lib/devices";
import { useTopology } from "../lib/topology";
import { DtmsSelect, OnlineDot, PickerBar } from "./DevicePickers";
import { PhaseBadge } from "./DpsCards";

type H = "0" | "5" | "10";
const HS: H[] = ["0", "5", "10"];
const H_LABEL: Record<H, string> = { "0": "Now", "5": "+5 min", "10": "+10 min" };

interface Triple { R: number | null; Y: number | null; B: number | null }
interface Move { deviceId: string; name: string; swapperId: string | null; from: Phase; to: Phase; loadA: number }

interface Settings {
  weightRecent: number; historyDays: number; freshnessS: number; syncS: number; recentWindowS: number;
  minImprovementA: number; minDwellMin: number; maxSwitchesPerDay: number; maxPhaseLoadingPct: number; minVoltage: number;
}

interface Evaluation {
  generatedAt: string;
  dtmsId: string;
  decision: "RECOMMEND" | "HOLD";
  reasons: string[];
  settings: Settings;
  model: { weightRecent: number; weightHistorical: number; horizonsMin: number[] };
  steps: { key: string; label: string; ok: boolean }[];
  recommendation: null | {
    moves: Move[];
    before: Triple & { neutralA: number };
    after: Triple & { neutralA: number };
    reductionA: number;
    reductionPct: number | null;
    byHorizon: Record<H, { holdA: number; afterA: number }>;
  };
  inputs: {
    dtms: {
      deviceId: string; name: string; online: boolean; timestamp: string | null; ageS: number | null; fresh: boolean; samples10Min: number;
      phases: Triple; voltages: Triple; neutralMeasuredA: number | null; neutralEstimatedA: number | null;
      trend5: Triple; trend10: Triple; ratedA: number | null; limitA: number | null;
    };
    swappers: {
      deviceId: string; name: string; swapperId: string | null; phase: Phase; devicePhase: Phase; loadA: number | null; trend5: number | null; trend10: number | null;
      forecast: Record<H, number> | null; ageS: number | null; syncS: number | null; lastSwitchAt: string | null; minutesSinceSwitch: number | null;
      switches24h: number; ratedCurrentA: number | null; feedbackOk: boolean; mappingOk: boolean; online: boolean; known: boolean; eligible: boolean; reasons: string[];
    }[];
    history: { days: number; daysWithData: number; slot: number; recurringImbalancePct: number | null };
  };
  forecast?: { dtms: Record<H, Triple>; dtmsRecent: Record<H, Triple>; dtmsHistorical: Record<H, Triple | null> };
  evaluation?: {
    combos: number;
    hold: Record<H, Triple & { neutralA: number; imbalancePct: number }>;
    best: Record<H, Triple & { neutralA: number; imbalancePct: number }> | null;
    candidates: { assignment: Record<string, Phase>; label: string; hold: boolean; moves: number; neutralA: Record<H, number>; worstNeutralA: number; improvesAll: boolean; ratingOk: boolean; eligible: boolean }[];
  };
}

interface Decision { _id: string; at: string; decision: "RECOMMEND" | "HOLD"; moves: { deviceId: string; from: Phase; to: Phase }[]; neutralHoldA: number[]; neutralBestA: number[]; reasons: string[]; applied: boolean; appliedBy: string }

interface SimResult {
  combos: number; decision: "RECOMMEND" | "HOLD";
  before: Triple & { neutralA: number }; after: (Triple & { neutralA: number }) | null; reductionPct: number | null;
  moves: { id: string; from: Phase; to: Phase }[];
  candidates: { assignment: Record<string, Phase>; hold: boolean; phases: Triple; neutralA: number; eligible: boolean }[];
}

const n = (v: number | null | undefined, d = 1) => (v === null || v === undefined || !Number.isFinite(v) ? "—" : v.toFixed(d));
const trend = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${v >= 0 ? "+" : ""}${v.toFixed(2)}`);

const SETTING_FIELDS: { key: keyof Settings; label: string; step: number; hint: string }[] = [
  { key: "weightRecent", label: "Recent-trend weight", step: 0.05, hint: "0-1; historical weight is the rest (default 0.65)" },
  { key: "historyDays", label: "History (days)", step: 1, hint: "daily load pattern window" },
  { key: "minImprovementA", label: "Min improvement (A)", step: 0.5, hint: "required at now, +5 and +10 min" },
  { key: "freshnessS", label: "Telemetry freshness (s)", step: 5, hint: "DTMS and moving swappers" },
  { key: "syncS", label: "DTMS/DPS sync (s)", step: 5, hint: "max time between their readings" },
  { key: "recentWindowS", label: "Present window (s)", step: 5, hint: "averaging for the present value" },
  { key: "minDwellMin", label: "Min dwell time (min)", step: 1, hint: "since the last switch" },
  { key: "maxSwitchesPerDay", label: "Max switches / 24 h", step: 1, hint: "per swapper" },
  { key: "maxPhaseLoadingPct", label: "Phase limit (% rated)", step: 5, hint: "needs DTMS kVA rating" },
  { key: "minVoltage", label: "Min target voltage (V)", step: 5, hint: "never move onto a lower phase" },
];

function Card({ title, icon, children, right }: { title: string; icon?: ReactNode; children: ReactNode; right?: ReactNode }) {
  return (
    <div className="bg-surface border border-border rounded-xl shadow-sm">
      <div className="flex items-center gap-2 px-5 py-3.5 border-b border-border">
        {icon}
        <h3 className="text-sm font-bold text-slate-900">{title}</h3>
        {right && <div className="ml-auto">{right}</div>}
      </div>
      <div className="p-5">{children}</div>
    </div>
  );
}

function FlowStrip({ steps, decision }: { steps: Evaluation["steps"]; decision: Evaluation["decision"] }) {
  return (
    <ol className="flex flex-wrap items-stretch gap-1.5" aria-label="Optimization flow">
      {steps.map((s, i) => {
        const last = i === steps.length - 1;
        const cls = last
          ? decision === "RECOMMEND" ? "bg-green-500/15 border-green-500 text-green-600" : "bg-slate-100 border-slate-300 text-slate-700"
          : s.ok ? "bg-surface border-border text-slate-700" : "bg-amber-50 border-amber-300 text-amber-800";
        return (
          <li key={s.key} className="flex items-center gap-1.5">
            <span className={`flex items-center gap-1.5 border rounded-lg px-2.5 py-1.5 text-[11px] font-semibold ${cls}`}>
              {last ? (decision === "RECOMMEND" ? <Shuffle size={12} /> : <PauseCircle size={12} />) : s.ok ? <Check size={12} className="text-green-600" /> : <X size={12} className="text-amber-600" />}
              {s.label}
            </span>
            {!last && <ArrowRight size={12} className="text-slate-300" aria-hidden="true" />}
          </li>
        );
      })}
    </ol>
  );
}

function Simulator() {
  const [I, setI] = useState({ R: "70", Y: "110", B: "55" });
  const [units, setUnits] = useState([{ id: "Swapper 1", phase: "Y" as Phase, loadA: "15" }, { id: "Swapper 2", phase: "Y" as Phase, loadA: "20" }]);
  const [res, setRes] = useState<SimResult | null>(null);
  const [error, setError] = useState("");
  const run = async () => {
    setError("");
    try {
      setRes(await apiJson<SimResult>("/api/iot/optimizer/simulate", {
        method: "POST",
        body: { dtms: { R: Number(I.R), Y: Number(I.Y), B: Number(I.B) }, swappers: units.map(u => ({ id: u.id, phase: u.phase, loadA: Number(u.loadA) })) },
      }));
    } catch (err) {
      setRes(null);
      setError(errorMessage(err, "Simulation failed"));
    }
  };
  const inp = "w-20 text-xs border border-border rounded-lg px-2 py-1 bg-surface outline-none focus:ring-2 focus:ring-primary/20 font-mono";
  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-500">Present condition only (no trends). Prefilled with the worked example. Illustrative, not measured field performance.</p>
      <div className="flex flex-wrap items-end gap-3 text-xs">
        {(["R", "Y", "B"] as const).map(p => (
          <label key={p} className="flex flex-col gap-1 font-semibold text-slate-600">{p} phase (A)
            <input type="number" min={0} value={I[p]} onChange={e => setI({ ...I, [p]: e.target.value })} className={inp} />
          </label>
        ))}
      </div>
      <div className="space-y-2">
        {units.map((u, j) => (
          <div key={j} className="flex flex-wrap items-center gap-2 text-xs">
            <input value={u.id} onChange={e => setUnits(units.map((x, k) => (k === j ? { ...x, id: e.target.value } : x)))} aria-label="Swapper name" className={`${inp} w-32 font-sans`} />
            <input type="number" min={0} value={u.loadA} onChange={e => setUnits(units.map((x, k) => (k === j ? { ...x, loadA: e.target.value } : x)))} aria-label="Load in A" className={inp} />
            <span className="text-slate-400">A on</span>
            <select value={u.phase} onChange={e => setUnits(units.map((x, k) => (k === j ? { ...x, phase: e.target.value as Phase } : x)))} aria-label="Phase" className={inp}>
              <option>R</option><option>Y</option><option>B</option>
            </select>
            {units.length > 1 && <button onClick={() => setUnits(units.filter((_, k) => k !== j))} aria-label="Remove swapper" className="p-1 text-slate-400 hover:text-red-500 cursor-pointer"><X size={14} /></button>}
          </div>
        ))}
        <div className="flex gap-2">
          {units.length < 6 && <button onClick={() => setUnits([...units, { id: `Swapper ${units.length + 1}`, phase: "R", loadA: "10" }])} className="text-xs font-bold text-slate-600 bg-slate-50 border border-border px-2.5 py-1 rounded-lg cursor-pointer">Add swapper</button>}
          <button onClick={run} className="text-xs font-bold text-white bg-primary px-3 py-1 rounded-lg cursor-pointer">Evaluate</button>
        </div>
      </div>
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
      {res && (
        <div className="space-y-3">
          <p className="text-sm">
            <strong>{res.combos}</strong> assignments evaluated.{" "}
            {res.decision === "RECOMMEND" && res.after ? (
              <>Neutral <strong className="font-mono">{res.before.neutralA.toFixed(2)} A</strong> → <strong className="font-mono text-green-600">{res.after.neutralA.toFixed(2)} A</strong> ({n(res.reductionPct)} % theoretical reduction):{" "}
                {res.moves.map(m => `${m.id} ${m.from} → ${m.to}`).join(", ")}</>
            ) : <>HOLD: no assignment improves the neutral by at least 1 A.</>}
          </p>
          <table className="w-full text-[11px] font-mono">
            <thead><tr className="text-slate-500 text-left"><th className="py-1">Assignment</th><th className="py-1 text-right">R</th><th className="py-1 text-right">Y</th><th className="py-1 text-right">B</th><th className="py-1 text-right">Neutral</th></tr></thead>
            <tbody className="divide-y divide-border">
              {res.candidates.map((c, i) => (
                <tr key={i} className={i === 0 && c.eligible ? "bg-green-50/60" : c.hold ? "bg-slate-50" : ""}>
                  <td className="py-1">{Object.entries(c.assignment).map(([k, v]) => `${k}:${v}`).join("  ")}{c.hold ? "  (hold)" : ""}</td>
                  <td className="py-1 text-right">{n(c.phases.R)}</td><td className="py-1 text-right">{n(c.phases.Y)}</td><td className="py-1 text-right">{n(c.phases.B)}</td>
                  <td className="py-1 text-right font-bold">{c.neutralA.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function OptimizerPanel() {
  const session = useSession();
  const ready = !!session;
  const later = useTimeoutCleanup();
  const topo = useTopology(ready, 60000);
  const dtmsId = topo.selectedId;
  const [ev, setEv] = useState<Evaluation | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  const [open, setOpen] = useState<{ settings: boolean; sim: boolean; candidates: boolean }>({ settings: false, sim: false, candidates: false });
  const [tick, setTick] = useState(0);

  usePolling(async (signal) => {
    if (!dtmsId) return;
    setLoading(true);
    try {
      setEv(await apiJson<Evaluation>(`/api/iot/optimizer${query({ dtmsId })}`, { signal }));
      setError("");
    } catch (err) {
      if (!isAbortError(err)) setError(errorMessage(err, "Optimizer failed"));
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, ready ? 30000 : null, `${dtmsId}|${tick}`);

  usePolling(async (signal) => {
    if (!dtmsId) return;
    const d = await apiJson<{ decisions: Decision[] }>(`/api/iot/optimizer/decisions${query({ dtmsId, limit: 20 })}`, { signal });
    setDecisions(d.decisions || []);
  }, ready ? 30000 : null, `${dtmsId}|${tick}`);

  usePolling(async (signal) => {
    const d = await apiJson<{ settings: Settings }>("/api/iot/optimizer/settings", { signal });
    setSettings(d.settings);
  }, ready ? 600000 : null, tick);

  const apply = async () => {
    if (!ev?.recommendation) return;
    const list = ev.recommendation.moves.map(m => `${m.name || m.deviceId}: ${m.from} → ${m.to}`).join("\n");
    if (!window.confirm(`Apply the recommendation on ${ev.dtmsId}?\n\n${list}\n\nThe server re-checks the conditions first. Each load is briefly disconnected during its switch.`)) return;
    setApplying(true);
    setError("");
    try {
      const d = await apiJson<{ message: string }>("/api/iot/optimizer/apply", { method: "POST", body: { dtmsId: ev.dtmsId, moves: ev.recommendation.moves } });
      setNotice(d.message);
      later(() => setNotice(""), 6000);
    } catch (err) {
      setError(errorMessage(err, "Apply failed"));
    } finally {
      setApplying(false);
      setTick(t => t + 1);
    }
  };

  const saveSettings = async () => {
    if (!draft) return;
    try {
      const body = Object.fromEntries(Object.entries(draft).map(([k, v]) => [k, Number(v)]));
      const d = await apiJson<{ settings: Settings }>("/api/iot/optimizer/settings", { method: "PUT", body });
      setSettings(d.settings);
      setDraft(null);
      setNotice("Optimizer settings saved");
      later(() => setNotice(""), 5000);
      setTick(t => t + 1);
    } catch (err) {
      setError(errorMessage(err, "Failed to save settings"));
    }
  };

  const r = ev?.recommendation;
  const hold0 = ev?.evaluation?.hold["0"];
  const chart = (["R", "Y", "B"] as const).map(p => ({
    phase: `${p} phase`,
    "Before DPS": r ? r.before[p] : hold0?.[p] ?? null,
    "After DPS": r ? r.after[p] : null,
  }));
  const isAdmin = session?.role === "admin" || session?.role === "superadmin";

  return (
    <div className="space-y-4 md:space-y-6">
      <PickerBar right={
        <>
          {ev && <span className="text-slate-400">Evaluated {new Date(ev.generatedAt).toLocaleTimeString()} · every 30 s</span>}
          <button onClick={() => setTick(t => t + 1)} aria-label="Re-evaluate" className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer">
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          </button>
        </>
      }>
        <DtmsSelect id="optimizer-dtms" dtms={topo.topology?.dtms || []} value={dtmsId} onChange={id => { topo.select(id); setEv(null); }} />
      </PickerBar>

      {(error || topo.error) && <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-600 flex items-center gap-2"><AlertTriangle size={14} /> {error || topo.error}</div>}
      {notice && <div role="status" className="p-3 bg-green-50 border border-green-200 rounded-lg text-xs text-green-700 flex items-center gap-2"><Check size={14} /> {notice}</div>}

      {ev && (
        <>
          <div className="bg-surface border border-border rounded-xl shadow-sm p-4"><FlowStrip steps={ev.steps} decision={ev.decision} /></div>

          <div className={`rounded-xl border p-5 shadow-sm ${ev.decision === "RECOMMEND" ? "bg-green-50 border-green-300" : "bg-surface border-border"}`}>
            <div className="flex items-start gap-3 flex-wrap">
              {ev.decision === "RECOMMEND" ? <Shuffle size={20} className="text-green-600 mt-0.5" /> : <PauseCircle size={20} className="text-slate-500 mt-0.5" />}
              <div className="min-w-0 flex-1">
                <h2 className={`text-base font-bold ${ev.decision === "RECOMMEND" ? "text-green-800" : "text-slate-900"}`}>
                  {ev.decision === "RECOMMEND" ? "Recommend phase change" : "HOLD: keep the current phases"}
                </h2>
                {r ? (
                  <>
                    <ul className="mt-2 space-y-1">
                      {r.moves.map(m => (
                        <li key={m.deviceId} className="flex items-center gap-2 text-sm">
                          <span className="font-semibold text-slate-900">{m.name || m.deviceId}</span>
                          <span className="font-mono text-xs text-slate-500">{m.loadA.toFixed(1)} A</span>
                          <PhaseBadge phase={m.from} size="sm" /><ArrowRight size={12} aria-hidden="true" /><PhaseBadge phase={m.to} size="sm" />
                        </li>
                      ))}
                    </ul>
                    <p className="text-xs text-slate-600 mt-2">
                      Estimated neutral {r.before.neutralA.toFixed(2)} A → <strong>{r.after.neutralA.toFixed(2)} A</strong>
                      {r.reductionPct !== null && <> ({r.reductionPct.toFixed(1)} % theoretical reduction)</>}; improves now, at +5 and at +10 min.
                    </p>
                  </>
                ) : (
                  <ul className="mt-2 space-y-1 text-xs text-slate-600 list-disc pl-4">
                    {ev.reasons.map(x => <li key={x}>{x}</li>)}
                  </ul>
                )}
              </div>
              {r && isAdmin && (
                <button onClick={apply} disabled={applying} className="inline-flex items-center gap-1.5 text-sm font-bold bg-green-600 text-white px-4 py-2 rounded-lg hover:bg-green-700 cursor-pointer disabled:opacity-50">
                  <Shuffle size={14} /> {applying ? "Checking…" : "Apply recommendation"}
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 md:gap-6">
            <Card title={r ? "Before and after DPS (now)" : "Phase currents now"} icon={<Cpu size={16} className="text-primary" />}>
              <div className="h-56 text-xs font-mono">
                <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 1, height: 1 }}>
                  <BarChart data={chart}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" vertical={false} />
                    <XAxis dataKey="phase" stroke="#66758d" tickLine={false} axisLine={false} />
                    <YAxis stroke="#66758d" tickLine={false} axisLine={false} unit=" A" width={56} />
                    <Tooltip contentStyle={{ background: "#0b111c", border: "1px solid #1b2536", borderRadius: 10, fontSize: 12, color: "#e6ebf2" }} />
                    <Legend />
                    <Bar dataKey="Before DPS" fill="#94a3b8" isAnimationActive={false} />
                    {r && <Bar dataKey="After DPS" fill="#22c55e" isAnimationActive={false} />}
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="text-[11px] text-slate-400 mt-2">Neutral estimated from R, Y, B (120° apart, similar power factor). Illustrative, not measured field performance.</p>
            </Card>

            <Card title="Forecast and evaluation" icon={<History size={16} className="text-primary" />} right={<span className="text-[11px] text-slate-400">{Math.round(ev.model.weightRecent * 100)} % recent trend · {Math.round(ev.model.weightHistorical * 100)} % historical</span>}>
              <table className="w-full text-[11px] font-mono">
                <thead>
                  <tr className="text-slate-500 text-left">
                    <th className="py-1.5">Horizon</th><th className="py-1.5 text-right">R</th><th className="py-1.5 text-right">Y</th><th className="py-1.5 text-right">B</th>
                    <th className="py-1.5 text-right">Neutral (hold)</th><th className="py-1.5 text-right">Best</th><th className="py-1.5 text-right">Gain</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {HS.map(h => {
                    const f = ev.forecast?.dtms[h];
                    const holdN = ev.evaluation?.hold[h]?.neutralA;
                    const bestN = ev.evaluation?.best?.[h]?.neutralA;
                    const gain = holdN !== undefined && bestN !== undefined ? holdN - bestN : null;
                    return (
                      <tr key={h}>
                        <td className="py-1.5 font-sans font-semibold">{H_LABEL[h]}</td>
                        <td className="py-1.5 text-right">{n(f?.R)}</td><td className="py-1.5 text-right">{n(f?.Y)}</td><td className="py-1.5 text-right">{n(f?.B)}</td>
                        <td className="py-1.5 text-right">{n(holdN, 2)}</td>
                        <td className="py-1.5 text-right">{n(bestN, 2)}</td>
                        <td className={`py-1.5 text-right font-bold ${gain !== null && gain >= ev.settings.minImprovementA ? "text-green-600" : "text-slate-400"}`}>{gain === null ? "—" : gain.toFixed(2)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="grid grid-cols-2 gap-2 mt-3 text-[11px] text-slate-500">
                {HS.filter(h => h !== "0").map(h => (
                  <div key={h} className="bg-slate-50 rounded-md px-2 py-1.5">
                    <span className="font-semibold">{H_LABEL[h]}</span> recent {n(ev.forecast?.dtmsRecent[h]?.R)}/{n(ev.forecast?.dtmsRecent[h]?.Y)}/{n(ev.forecast?.dtmsRecent[h]?.B)} · historical{" "}
                    {ev.forecast?.dtmsHistorical[h] ? `${n(ev.forecast.dtmsHistorical[h]!.R)}/${n(ev.forecast.dtmsHistorical[h]!.Y)}/${n(ev.forecast.dtmsHistorical[h]!.B)}` : "no data"}
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-slate-400 mt-2">{ev.evaluation?.combos ?? 0} phase assignments evaluated, including holding every swapper where it is. A change needs ≥ {ev.settings.minImprovementA} A gain at all three horizons.</p>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 md:gap-6">
            <Card title="DTMS input" icon={<Cpu size={16} className="text-primary" />} right={<OnlineDot online={ev.inputs.dtms.online} />}>
              <dl className="text-xs space-y-1.5">
                {([
                  ["Last reading", ev.inputs.dtms.timestamp ? `${new Date(ev.inputs.dtms.timestamp).toLocaleTimeString()} (${ev.inputs.dtms.ageS} s ago${ev.inputs.dtms.fresh ? "" : ", stale"})` : "none"],
                  ["R / Y / B", `${n(ev.inputs.dtms.phases.R)} / ${n(ev.inputs.dtms.phases.Y)} / ${n(ev.inputs.dtms.phases.B)} A`],
                  ["Voltages", `${n(ev.inputs.dtms.voltages.R)} / ${n(ev.inputs.dtms.voltages.Y)} / ${n(ev.inputs.dtms.voltages.B)} V`],
                  ["Neutral measured", ev.inputs.dtms.neutralMeasuredA === null ? "not reported" : `${n(ev.inputs.dtms.neutralMeasuredA, 2)} A`],
                  ["Neutral estimated", `${n(ev.inputs.dtms.neutralEstimatedA, 2)} A`],
                  ["5-min trend", `${trend(ev.inputs.dtms.trend5.R)} / ${trend(ev.inputs.dtms.trend5.Y)} / ${trend(ev.inputs.dtms.trend5.B)} A/min`],
                  ["10-min trend", `${trend(ev.inputs.dtms.trend10.R)} / ${trend(ev.inputs.dtms.trend10.Y)} / ${trend(ev.inputs.dtms.trend10.B)} A/min`],
                  ["Phase limit", ev.inputs.dtms.limitA ? `${n(ev.inputs.dtms.limitA)} A (${ev.settings.maxPhaseLoadingPct} % of ${n(ev.inputs.dtms.ratedA)} A)` : "kVA rating not set"],
                  ["History", `${ev.inputs.history.daysWithData} of ${ev.inputs.history.days} days`],
                  ["Recurring imbalance", ev.inputs.history.recurringImbalancePct === null ? "—" : `${ev.inputs.history.recurringImbalancePct} % of days in this half-hour`],
                ] as const).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3"><dt className="text-slate-500 shrink-0">{k}</dt><dd className="font-mono text-slate-900 text-right">{v}</dd></div>
                ))}
              </dl>
            </Card>

            <div className="lg:col-span-2">
              <Card title="Swapper inputs" icon={<Shuffle size={16} className="text-primary" />}>
                {ev.inputs.swappers.length === 0 ? <p className="text-xs text-slate-400">No DPS is mapped to this DTMS.</p> : (
                  <div className="overflow-x-auto -mx-5 -my-5">
                    <table className="w-full text-[11px]">
                      <thead>
                        <tr className="bg-slate-50 text-slate-500 text-left">
                          <th className="px-4 py-2">Swapper</th><th className="px-2 py-2">Phase</th><th className="px-2 py-2 text-right">Load now</th><th className="px-2 py-2 text-right">+5 / +10</th>
                          <th className="px-2 py-2">Last switch</th><th className="px-2 py-2 text-right">24 h</th><th className="px-2 py-2 text-right">Rated</th><th className="px-2 py-2">Checks</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {ev.inputs.swappers.map(s => (
                          <tr key={s.deviceId} className="align-top">
                            <td className="px-4 py-2"><span className="font-bold text-slate-900">{s.name || s.deviceId}</span><span className="block text-[10px] text-slate-400 font-mono">{s.deviceId}{s.ageS !== null ? ` · ${s.ageS} s ago` : ""}</span></td>
                            <td className="px-2 py-2">
                              <PhaseBadge phase={s.phase} size="sm" />
                              {s.devicePhase !== s.phase && <span className="block text-[10px] text-slate-400 mt-0.5" title="The DPS's own label for this phase">DPS: {s.devicePhase === "NONE" ? "OFF" : s.devicePhase}</span>}
                            </td>
                            <td className="px-2 py-2 text-right font-mono">{s.loadA === null ? "—" : `${n(s.loadA, 2)} A`}</td>
                            <td className="px-2 py-2 text-right font-mono">{s.forecast ? `${n(s.forecast["5"])} / ${n(s.forecast["10"])}` : "—"}</td>
                            <td className="px-2 py-2 text-slate-500">{s.minutesSinceSwitch === null ? "never" : `${s.minutesSinceSwitch} min ago`}</td>
                            <td className="px-2 py-2 text-right font-mono">{s.switches24h}</td>
                            <td className="px-2 py-2 text-right font-mono">{s.ratedCurrentA ? `${s.ratedCurrentA} A` : "—"}</td>
                            <td className="px-2 py-2">
                              {s.eligible ? (
                                <span className="inline-flex items-center gap-1 text-green-600 font-semibold"><Check size={12} /> can switch</span>
                              ) : (
                                <span className="text-amber-700">{s.reasons.join("; ") || "not used"}</span>
                              )}
                              <span className="block text-[10px] text-slate-400">feedback {s.feedbackOk ? "✓" : "✗"} · mapping {s.mappingOk ? "✓" : "✗"}{s.syncS !== null ? ` · sync ${s.syncS} s` : ""}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </div>
          </div>

          {ev.evaluation && ev.evaluation.candidates.length > 0 && (
            <div className="bg-surface border border-border rounded-xl shadow-sm">
              <button onClick={() => setOpen(o => ({ ...o, candidates: !o.candidates }))} aria-expanded={open.candidates} className="w-full flex items-center gap-2 px-5 py-3.5 text-sm font-bold text-slate-900 cursor-pointer">
                <ChevronDown size={16} className={`transition-transform ${open.candidates ? "" : "-rotate-90"}`} /> All {ev.evaluation.candidates.length} evaluated assignments
              </button>
              {open.candidates && (
                <div className="overflow-x-auto border-t border-border">
                  <table className="w-full text-[11px] font-mono">
                    <thead>
                      <tr className="bg-slate-50 text-slate-500 text-left">
                        <th className="px-4 py-2 font-sans">Assignment</th>
                        {HS.map(h => <th key={h} className="px-2 py-2 text-right font-sans">{H_LABEL[h]}</th>)}
                        <th className="px-2 py-2 font-sans">Improves all</th><th className="px-2 py-2 font-sans">Rating</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {ev.evaluation.candidates.map((c, i) => (
                        <tr key={i} className={c.eligible && i === ev.evaluation!.candidates.findIndex(x => x.eligible) ? "bg-green-50/60" : c.hold ? "bg-slate-50" : ""}>
                          <td className="px-4 py-1.5">
                            <span className="inline-flex gap-1 items-center">
                              {Object.entries(c.assignment).map(([id, p]) => <span key={id} title={id}><PhaseBadge phase={p} size="sm" /></span>)}
                              {c.hold && <span className="text-slate-400 font-sans ml-1">hold</span>}
                            </span>
                          </td>
                          {HS.map(h => <td key={h} className="px-2 py-1.5 text-right">{n(c.neutralA[h], 2)}</td>)}
                          <td className="px-2 py-1.5">{c.hold ? "—" : c.improvesAll ? "yes" : "no"}</td>
                          <td className="px-2 py-1.5">{c.ratingOk ? "ok" : "over"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          <Card title="Decision history" icon={<History size={16} className="text-primary" />}>
            {decisions.length === 0 ? <p className="text-xs text-slate-400">No decisions logged yet. The engine evaluates every minute.</p> : (
              <ul className="divide-y divide-border text-xs">
                {decisions.map(d => (
                  <li key={d._id} className="py-2 flex flex-wrap items-center gap-2">
                    <span className="text-slate-400 w-40 shrink-0">{new Date(d.at).toLocaleString()}</span>
                    <span className={`font-bold px-1.5 py-0.5 rounded ${d.decision === "RECOMMEND" ? "bg-green-50 text-green-700" : "bg-slate-100 text-slate-600"}`}>{d.decision}</span>
                    {d.applied && <span className="font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700">applied by {d.appliedBy}</span>}
                    {d.moves.map(m => <span key={m.deviceId} className="inline-flex items-center gap-1 font-mono">{m.deviceId} <PhaseBadge phase={m.from} size="sm" /><ArrowRight size={10} /><PhaseBadge phase={m.to} size="sm" /></span>)}
                    {d.neutralBestA.length > 0 && <span className="font-mono text-slate-500">{d.neutralHoldA[0]?.toFixed(1)} → {d.neutralBestA[0]?.toFixed(1)} A</span>}
                    {d.reasons.length > 0 && <span className="text-slate-500 truncate max-w-[520px]" title={d.reasons.join(" ")}>{d.reasons[0]}</span>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}

      {!ev && !error && (
        <div className="bg-surface border border-border p-10 text-center rounded-xl text-sm text-slate-500">
          {topo.topology && !dtmsId ? "No DTMS is registered yet." : "Evaluating…"}
        </div>
      )}

      <div className="bg-surface border border-border rounded-xl shadow-sm">
        <button onClick={() => setOpen(o => ({ ...o, settings: !o.settings }))} aria-expanded={open.settings} className="w-full flex items-center gap-2 px-5 py-3.5 text-sm font-bold text-slate-900 cursor-pointer">
          <Settings2 size={16} className="text-primary" /> Engine settings
          <ChevronDown size={16} className={`ml-auto transition-transform ${open.settings ? "" : "-rotate-90"}`} />
        </button>
        {open.settings && settings && (
          <div className="border-t border-border p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {SETTING_FIELDS.map(f => (
                <label key={f.key} className="text-xs font-medium text-slate-600 flex flex-col gap-1">
                  {f.label}
                  <input
                    type="number"
                    step={f.step}
                    disabled={!isAdmin}
                    value={draft?.[f.key] ?? String(settings[f.key])}
                    onChange={e => setDraft({ ...(draft || {}), [f.key]: e.target.value })}
                    className="text-xs border border-border rounded-lg px-2.5 py-1.5 bg-surface outline-none focus:ring-2 focus:ring-primary/20 font-mono"
                  />
                  <span className="text-[10px] text-slate-400">{f.hint}</span>
                </label>
              ))}
            </div>
            <p className="text-[11px] text-slate-400">The 65 % / 35 % starting weights are adjustable, not experimentally validated optimal values.</p>
            {isAdmin && (
              <div className="flex justify-end gap-2">
                <button onClick={() => setDraft(null)} disabled={!draft} className="text-xs font-bold text-slate-600 px-3 py-1.5 rounded-lg hover:bg-slate-100 cursor-pointer disabled:opacity-50">Reset</button>
                <button onClick={saveSettings} disabled={!draft} className="text-xs font-bold bg-primary text-white px-3 py-1.5 rounded-lg cursor-pointer disabled:opacity-50">Save settings</button>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="bg-surface border border-border rounded-xl shadow-sm">
        <button onClick={() => setOpen(o => ({ ...o, sim: !o.sim }))} aria-expanded={open.sim} className="w-full flex items-center gap-2 px-5 py-3.5 text-sm font-bold text-slate-900 cursor-pointer">
          <FlaskConical size={16} className="text-primary" /> What-if simulator
          <ChevronDown size={16} className={`ml-auto transition-transform ${open.sim ? "" : "-rotate-90"}`} />
        </button>
        {open.sim && <div className="border-t border-border p-5"><Simulator /></div>}
      </div>
    </div>
  );
}
