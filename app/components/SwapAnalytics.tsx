"use client";

import { useEffect, useState } from "react";
import { Download, Printer, RefreshCw, TrendingDown, ArrowRight } from "lucide-react";
import { Bar, CartesianGrid, Cell, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { apiJson, errorMessage, query } from "../lib/api";
import { useSession } from "../lib/hooks";
import { deviceLabel, useTopology } from "../lib/topology";
import type { Phase } from "../lib/devices";
import { DtmsSelect, OnlineDot, PickerBar } from "./DevicePickers";
import { PhaseBadge, SWAP_SOURCE_LABEL } from "./DpsCards";

interface PhaseTriple { R: number; Y: number; B: number; neutralA: number; imbalancePct: number }

interface Segment {
  slot: number;
  start: string;
  end: string;
  empty?: boolean;
  samples?: number;
  actual?: PhaseTriple & { neutralMeasuredA: number | null };
  withoutSwaps?: PhaseTriple;
  reductionA?: number;
  reductionPct?: number | null;
  dps?: { deviceId: string; phase: Phase; homePhase: Phase; loadA: number; offHome: boolean }[];
  swaps: { deviceId: string; name: string; at: string; from: Phase; to: Phase; source: string }[];
}

interface BenefitReport {
  generatedAt: string;
  date: string;
  transformer: { deviceId: string; name: string; location: string; ratedKva: number | null; lineVoltage: number; firmwareVersion: string; online: boolean; lastSeen: string | null };
  dps: {
    deviceId: string; name: string; homePhase: Phase | null; currentPhase: Phase; loadType: string; online: boolean;
    firmwareVersion: string; lastSeen: string | null; avgLoadA: number | null; segmentsWithData: number; segmentsOffHome: number;
  }[];
  summary: {
    segmentsWithData: number;
    avgNeutralActualA: number | null;
    avgNeutralWithoutSwapsA: number | null;
    avgReductionA: number | null;
    avgReductionPct: number | null;
    peakNeutralActualA: number | null;
    peakNeutralWithoutSwapsA: number | null;
    avgImbalanceActualPct: number | null;
    avgImbalanceWithoutSwapsPct: number | null;
    neutralLossReductionPct: number | null;
    avgNeutralMeasuredA: number | null;
    segmentsImproved: number;
    segmentsWorse: number;
    swaps: number;
    swapsBySource: Record<string, number>;
  };
  segments: Segment[];
  notes: string[];
}

const fmt = (v: number | null | undefined, digits = 1, unit = "") =>
  v === null || v === undefined || !Number.isFinite(v) ? "—" : `${v.toFixed(digits)}${unit}`;

function todayIst() {
  const d = new Date(Date.now() + 330 * 60000);
  return d.toISOString().slice(0, 10);
}

function Kpi({ label, value, sub, good }: { label: string; value: string; sub?: string; good?: boolean | null }) {
  return (
    <div className="bg-surface border border-border rounded-xl p-4 shadow-sm">
      <p className="text-[11px] text-slate-500 font-medium uppercase tracking-wider">{label}</p>
      <p className={`text-2xl font-bold mt-1 font-mono ${good === true ? "text-green-600" : good === false ? "text-red-600" : "text-slate-900"}`}>{value}</p>
      {sub && <p className="text-[11px] text-slate-400 mt-0.5">{sub}</p>}
    </div>
  );
}

function toCsv(r: BenefitReport): string {
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines: string[] = [];
  const t = r.transformer;
  lines.push(`# Swap benefit report,${esc(r.date)} (IST)`);
  lines.push(`# DTMS,${esc(t.deviceId)},${esc(t.name)},${esc(t.location)},rated kVA,${esc(t.ratedKva)}`);
  for (const d of r.dps) {
    lines.push(`# DPS,${esc(d.deviceId)},${esc(d.name)},home ${esc(d.homePhase)},now ${esc(d.currentPhase)},${esc(d.loadType)},avg load A,${esc(d.avgLoadA)},segments off home,${d.segmentsOffHome}`);
  }
  const s = r.summary;
  lines.push(`# Avg neutral actual A,${esc(s.avgNeutralActualA)},without swaps A,${esc(s.avgNeutralWithoutSwapsA)},reduction A,${esc(s.avgReductionA)},reduction %,${esc(s.avgReductionPct)},swaps,${s.swaps}`);
  lines.push([
    "segment_start", "segment_end", "samples",
    "R_A", "Y_A", "B_A", "neutral_A", "neutral_measured_A", "imbalance_pct",
    "R_without_A", "Y_without_A", "B_without_A", "neutral_without_A", "imbalance_without_pct",
    "neutral_reduction_A", "neutral_reduction_pct", "dps_phases", "swaps",
  ].join(","));
  for (const g of r.segments) {
    if (g.empty) {
      lines.push([g.start, g.end, 0, "", "", "", "", "", "", "", "", "", "", "", "", "", "", g.swaps.map(w => `${w.deviceId} ${w.from}>${w.to}`).join(" ")].map(esc).join(","));
      continue;
    }
    lines.push([
      g.start, g.end, g.samples,
      g.actual!.R, g.actual!.Y, g.actual!.B, g.actual!.neutralA, g.actual!.neutralMeasuredA, g.actual!.imbalancePct,
      g.withoutSwaps!.R, g.withoutSwaps!.Y, g.withoutSwaps!.B, g.withoutSwaps!.neutralA, g.withoutSwaps!.imbalancePct,
      g.reductionA, g.reductionPct,
      (g.dps || []).map(d => `${d.deviceId}:${d.phase}${d.offHome ? `(home ${d.homePhase})` : ""}:${d.loadA}A`).join(" "),
      g.swaps.map(w => `${w.deviceId} ${w.from}>${w.to} ${w.source}`).join(" "),
    ].map(esc).join(","));
  }
  return lines.join("\n") + "\n";
}

export default function SwapAnalytics() {
  const session = useSession();
  const topo = useTopology(!!session, 60000);
  const [date, setDate] = useState(todayIst);
  const [report, setReport] = useState<BenefitReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const dtmsId = topo.selectedId;

  useEffect(() => {
    if (!dtmsId || !date) return;
    const controller = new AbortController();
    // Loading flags are set from the promise callbacks, not synchronously in the effect.
    Promise.resolve().then(() => { if (!controller.signal.aborted) { setLoading(true); setError(""); } });
    apiJson<BenefitReport>(`/api/iot/analytics/swap-benefit${query({ dtmsId, date })}`, { signal: controller.signal })
      .then(r => setReport(r))
      .catch(err => { if (!controller.signal.aborted) { setReport(null); setError(errorMessage(err, "Failed to load analytics")); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [dtmsId, date]);

  const download = () => {
    if (!report) return;
    const blob = new Blob([toCsv(report)], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `swap_benefit_${report.transformer.deviceId}_${report.date}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const chart = (report?.segments || []).map(g => ({
    time: g.start,
    "Actual neutral": g.empty ? null : g.actual!.neutralA,
    "Without swaps": g.empty ? null : g.withoutSwaps!.neutralA,
    "Reduction": g.empty ? null : g.reductionA,
  }));

  const s = report?.summary;
  const better = s && s.avgReductionA !== null ? (s.avgReductionA > 0.05 ? true : s.avgReductionA < -0.05 ? false : null) : null;

  return (
    <div className="space-y-4 md:space-y-6">
      <PickerBar right={
        <>
          <button onClick={download} disabled={!report} className="flex items-center gap-1.5 font-bold text-slate-700 bg-slate-50 border border-border rounded-lg px-3 py-1.5 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50">
            <Download size={14} /> CSV
          </button>
          <button onClick={() => window.print()} disabled={!report} className="flex items-center gap-1.5 font-bold text-white bg-primary rounded-lg px-3 py-1.5 hover:bg-primary/90 transition-colors cursor-pointer disabled:opacity-50">
            <Printer size={14} /> Create report
          </button>
        </>
      }>
        <DtmsSelect id="analytics-dtms" dtms={topo.topology?.dtms || []} value={dtmsId} onChange={topo.select} />
        <div className="flex items-center gap-2">
          <label htmlFor="analytics-date" className="text-xs font-bold text-slate-500 uppercase tracking-wider">Day (IST)</label>
          <input
            id="analytics-date"
            type="date"
            value={date}
            max={todayIst()}
            onChange={e => setDate(e.target.value)}
            className="text-xs md:text-sm bg-slate-50 border border-border px-2 py-1.5 rounded-lg text-slate-900 outline-none focus:ring-2 focus:ring-primary/20"
          />
        </div>
        {loading && <RefreshCw size={14} className="animate-spin text-primary" aria-label="Loading" />}
      </PickerBar>

      {(error || topo.error) && <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-600">{error || topo.error}</div>}

      {report && s && (
        <div className="space-y-4 md:space-y-6" id="swap-benefit-report">
          <div className="hidden print:block">
            <h1 className="text-xl font-bold">Phase swapper benefit report</h1>
            <p className="text-sm text-slate-600">{deviceLabel(report.transformer)} · {report.date} (IST) · generated {new Date(report.generatedAt).toLocaleString()}</p>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi label="Avg neutral (actual)" value={fmt(s.avgNeutralActualA, 2, " A")} sub={`peak ${fmt(s.peakNeutralActualA, 1, " A")}`} />
            <Kpi label="Avg neutral without swaps" value={fmt(s.avgNeutralWithoutSwapsA, 2, " A")} sub={`peak ${fmt(s.peakNeutralWithoutSwapsA, 1, " A")}`} />
            <Kpi
              label="Neutral reduction"
              value={fmt(s.avgReductionA, 2, " A")}
              sub={s.avgReductionPct !== null
                ? `${fmt(s.avgReductionPct, 1, " %")} of the neutral without swaps`
                : (s.avgReductionA ?? 0) < -0.05 ? "swaps raised the neutral this day" : "neutral without swaps is near 0 A"}
              good={better}
            />
            <Kpi
              label="Neutral I²R loss"
              value={s.neutralLossReductionPct !== null ? `${s.neutralLossReductionPct > 0 ? "−" : "+"}${Math.abs(s.neutralLossReductionPct).toFixed(1)} %` : "—"}
              sub="neutral conductor loss vs without swaps"
              good={s.neutralLossReductionPct === null ? null : s.neutralLossReductionPct > 0}
            />
            <Kpi label="Imbalance" value={fmt(s.avgImbalanceActualPct, 1, " %")} sub={`without swaps ${fmt(s.avgImbalanceWithoutSwapsPct, 1, " %")}`} />
            <Kpi label="Swaps this day" value={String(s.swaps)} sub={Object.entries(s.swapsBySource).map(([k, v]) => `${SWAP_SOURCE_LABEL[k] || k} ${v}`).join(", ") || "none"} />
            <Kpi label="Segments better / worse" value={`${s.segmentsImproved} / ${s.segmentsWorse}`} sub={`of ${s.segmentsWithData} segments with data`} />
            <Kpi label="Measured neutral" value={fmt(s.avgNeutralMeasuredA, 2, " A")} sub="average, where the meter reported" />
          </div>

          <div className="bg-surface border border-border rounded-xl p-5 shadow-sm break-inside-avoid">
            <div className="flex items-center gap-2 pb-3 mb-4 border-b border-border">
              <TrendingDown size={16} className="text-primary" aria-hidden="true" />
              <h3 className="text-sm font-bold text-slate-900">Neutral current by 30-minute segment</h3>
            </div>
            <div className="h-64 md:h-80 text-xs font-mono">
              <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 1, height: 1 }}>
                <ComposedChart data={chart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" vertical={false} />
                  <XAxis dataKey="time" stroke="#66758d" tickLine={false} axisLine={false} interval={3} />
                  <YAxis stroke="#66758d" tickLine={false} axisLine={false} unit=" A" width={56} />
                  <Tooltip contentStyle={{ background: "#0b111c", border: "1px solid #1b2536", borderRadius: 10, fontSize: 12, color: "#e6ebf2" }} />
                  <Legend />
                  <Bar dataKey="Reduction" opacity={0.6} isAnimationActive={false}>
                    {chart.map((d, i) => <Cell key={i} fill={(d.Reduction ?? 0) < 0 ? "#ef4444" : "#22c55e"} />)}
                  </Bar>
                  <Line type="monotone" dataKey="Without swaps" stroke="#94a3b8" strokeDasharray="5 4" dot={false} strokeWidth={2} isAnimationActive={false} />
                  <Line type="monotone" dataKey="Actual neutral" stroke="#ff6b1f" dot={false} strokeWidth={2} isAnimationActive={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 md:gap-6">
            <div className="bg-surface border border-border rounded-xl p-5 shadow-sm break-inside-avoid">
              <h3 className="text-sm font-bold text-slate-900 pb-3 mb-3 border-b border-border">Transformer (DTMS)</h3>
              <dl className="text-xs space-y-1.5">
                {([
                  ["Device", report.transformer.deviceId],
                  ["Name", report.transformer.name || "—"],
                  ["Location", report.transformer.location || "—"],
                  ["Rating", report.transformer.ratedKva ? `${report.transformer.ratedKva} kVA, ${report.transformer.lineVoltage} V` : "not set"],
                  ["Firmware", report.transformer.firmwareVersion ? `v${report.transformer.firmwareVersion}` : "—"],
                ] as const).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3"><dt className="text-slate-500">{k}</dt><dd className="font-mono font-bold text-slate-900 text-right">{v}</dd></div>
                ))}
                <div className="flex justify-between gap-3"><dt className="text-slate-500">Status</dt><dd><OnlineDot online={report.transformer.online} /></dd></div>
              </dl>
            </div>
            <div className="bg-surface border border-border rounded-xl p-5 shadow-sm lg:col-span-2 overflow-x-auto break-inside-avoid">
              <h3 className="text-sm font-bold text-slate-900 pb-3 mb-3 border-b border-border">Mapped phase swappers (DPS)</h3>
              {report.dps.length === 0 ? (
                <p className="text-xs text-slate-400">No DPS is mapped to this DTMS.</p>
              ) : (
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-slate-500 text-left">
                      <th className="py-1.5 pr-3">DPS</th><th className="py-1.5 pr-3">Home</th><th className="py-1.5 pr-3">Now</th>
                      <th className="py-1.5 pr-3">Load type</th><th className="py-1.5 pr-3">Avg load</th><th className="py-1.5 pr-3">Off home</th>
                      <th className="py-1.5 pr-3">Firmware</th><th className="py-1.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {report.dps.map(d => (
                      <tr key={d.deviceId}>
                        <td className="py-1.5 pr-3"><span className="font-bold text-slate-900">{d.name || d.deviceId}</span><span className="block text-[10px] text-slate-400 font-mono">{d.deviceId}</span></td>
                        <td className="py-1.5 pr-3"><PhaseBadge phase={d.homePhase} size="sm" /></td>
                        <td className="py-1.5 pr-3"><PhaseBadge phase={d.currentPhase} size="sm" /></td>
                        <td className="py-1.5 pr-3 text-slate-600">{d.loadType || "—"}</td>
                        <td className="py-1.5 pr-3 font-mono">{fmt(d.avgLoadA, 2, " A")}</td>
                        <td className="py-1.5 pr-3 font-mono">{d.segmentsWithData ? `${d.segmentsOffHome} of ${d.segmentsWithData}` : "no data"}</td>
                        <td className="py-1.5 pr-3 font-mono text-slate-600">{d.firmwareVersion ? `v${d.firmwareVersion}` : "—"}</td>
                        <td className="py-1.5"><OnlineDot online={d.online} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          <div className="bg-surface border border-border rounded-xl shadow-sm overflow-x-auto">
            <div className="px-5 py-4 border-b border-border">
              <h3 className="text-sm font-bold text-slate-900">48 segments</h3>
              <p className="text-[11px] text-slate-400 mt-0.5">Currents are segment averages. Green: swaps lowered the neutral; red: they raised it.</p>
            </div>
            <table className="w-full text-[11px]">
              <thead>
                <tr className="bg-slate-50 text-slate-500 font-semibold text-left">
                  <th className="px-3 py-2">Time</th>
                  <th className="px-2 py-2 text-right">R</th><th className="px-2 py-2 text-right">Y</th><th className="px-2 py-2 text-right">B</th>
                  <th className="px-2 py-2 text-right">Neutral</th><th className="px-2 py-2 text-right">Measured</th>
                  <th className="px-2 py-2 text-right">Without swaps</th><th className="px-2 py-2 text-right">Reduction</th>
                  <th className="px-3 py-2">DPS phases</th><th className="px-3 py-2">Swaps</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border font-mono">
                {report.segments.map(g => (
                  <tr key={g.slot} className={g.empty ? "text-slate-300" : ""}>
                    <td className="px-3 py-1.5 whitespace-nowrap">{g.start}–{g.end}</td>
                    {g.empty ? (
                      <td colSpan={7} className="px-2 py-1.5 text-center">no data</td>
                    ) : (
                      <>
                        <td className="px-2 py-1.5 text-right">{fmt(g.actual!.R)}</td>
                        <td className="px-2 py-1.5 text-right">{fmt(g.actual!.Y)}</td>
                        <td className="px-2 py-1.5 text-right">{fmt(g.actual!.B)}</td>
                        <td className="px-2 py-1.5 text-right font-bold">{fmt(g.actual!.neutralA, 2)}</td>
                        <td className="px-2 py-1.5 text-right text-slate-500">{fmt(g.actual!.neutralMeasuredA, 2)}</td>
                        <td className="px-2 py-1.5 text-right text-slate-500">{fmt(g.withoutSwaps!.neutralA, 2)}</td>
                        <td className={`px-2 py-1.5 text-right font-bold ${(g.reductionA ?? 0) > 0.05 ? "text-green-600" : (g.reductionA ?? 0) < -0.05 ? "text-red-600" : "text-slate-400"}`}>
                          {fmt(g.reductionA, 2)}{g.reductionPct !== null && g.reductionPct !== undefined ? ` (${g.reductionPct.toFixed(0)}%)` : ""}
                        </td>
                      </>
                    )}
                    <td className="px-3 py-1.5">
                      <span className="inline-flex gap-1 flex-wrap">
                        {(g.dps || []).map(d => (
                          <span key={d.deviceId} title={`${d.deviceId}: ${d.loadA} A, home ${d.homePhase}`} className={d.offHome ? "ring-2 ring-amber-300 rounded-md" : ""}>
                            <PhaseBadge phase={d.phase} size="sm" />
                          </span>
                        ))}
                      </span>
                    </td>
                    <td className="px-3 py-1.5">
                      {g.swaps.map((w, i) => (
                        <span key={i} className="inline-flex items-center gap-1 mr-2 whitespace-nowrap" title={`${new Date(w.at).toLocaleTimeString()} · ${SWAP_SOURCE_LABEL[w.source] || w.source}`}>
                          <span className="text-slate-600">{w.name}</span>
                          <PhaseBadge phase={w.from} size="sm" /><ArrowRight size={10} aria-hidden="true" /><PhaseBadge phase={w.to} size="sm" />
                        </span>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="text-[11px] text-slate-400 space-y-1 list-disc pl-5">
            {report.notes.map(n => <li key={n}>{n}</li>)}
          </ul>
        </div>
      )}

      {!report && !loading && !error && (
        <div className="bg-surface border border-border p-10 text-center rounded-xl text-sm text-slate-500">
          {topo.topology && !dtmsId ? "No DTMS is registered yet." : "Loading…"}
        </div>
      )}
    </div>
  );
}
