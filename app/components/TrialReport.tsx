"use client";

import { useEffect, useState } from "react";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend, ReferenceLine } from "recharts";
import { FileBarChart, Printer, Play, ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { apiJson, errorMessage, query } from "../lib/api";
import { PHASE_COLORS } from "../lib/devices";
import GridAlerts from "./GridAlerts";

type P3 = "R" | "Y" | "B";
type PerPhase<T> = Record<P3, T>;
const P: P3[] = ["R", "Y", "B"];

interface Hour {
  hour: number;
  samples: number;
  R: number | null; Y: number | null; B: number | null;
  imbalancePct: number | null;
  neutralEstA: number | null;
  loadingPct: PerPhase<number> | null;
}

interface Period {
  label: "period" | "before" | "after";
  from: string;
  to: string;
  samples: number;
  empty?: boolean;
  firstReadingAt: string | null;
  lastReadingAt: string | null;
  coverage?: { medianIntervalS: number | null; pct: number | null; gapCount: number; gapMinutes: number; longestGaps: { from: string; to: string; min: number }[] };
  currents?: { avg: PerPhase<number>; p95: PerPhase<number>; max: PerPhase<{ a: number; at: string | null }>; heaviestSharePct: PerPhase<number> };
  imbalance?: { meanPct: number | null; medianPct: number | null; timeOver20Pct: number | null; medianSpreadA: number | null };
  neutral?: { estimatedAvgA: number; estimatedMaxA: number; measuredAvgA: number | null; measuredSharePct: number };
  losses?: { excessPct: number | null };
  voltage?: { nominal: number; high: number; low: number; min: PerPhase<number | null>; max: PerPhase<number | null>; timeHighPct: PerPhase<number | null>; timeLowPct: PerPhase<number | null> };
  loading?: { ratedA: number; peak15MinPct: PerPhase<number>; peak15MinAt: PerPhase<string | null>; overRatedMin: PerPhase<number>; over110Min: PerPhase<number> } | null;
  hourly?: Hour[];
  swaps: { total: number; bySource: Record<string, number> };
}

interface Report {
  generatedAt: string;
  transformer: { dtmsId: string; name: string; location: string; ratedKva: number | null; lineVoltage: number; ratedA: number | null; swappers: { name: string; phase: string }[] };
  split: string | null;
  periods: Period[];
  notes: string[];
}

const IST = "Asia/Kolkata";
const istDate = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: IST }); // YYYY-MM-DD
const istStart = (day: string) => `${day}T00:00:00+05:30`;
const nextDay = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
const fmtIst = (iso: string | null, withTime = true) =>
  iso ? new Date(iso).toLocaleString("en-IN", { timeZone: IST, day: "2-digit", month: "short", ...(withTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}) }) : "—";
const days = (p: Period) => Math.max((new Date(p.to).getTime() - new Date(p.from).getTime()) / 86400000, 1 / 24);
const n = (v: number | null | undefined, d = 1) => (v == null ? "—" : v.toFixed(d));

/** One row of the comparison: how to read it from a period, and whether lower is better. */
interface Metric {
  label: string;
  unit: string;
  get: (p: Period) => number | null | undefined;
  lowerIsBetter?: boolean;
  digits?: number;
  hint?: string;
}

function metrics(hasRating: boolean): Metric[] {
  const rows: Metric[] = [
    { label: "Mean imbalance", unit: "%", get: p => p.imbalance?.meanPct, lowerIsBetter: true },
    { label: "Time above 20 % imbalance", unit: "%", get: p => p.imbalance?.timeOver20Pct, lowerIsBetter: true },
    { label: "Median phase spread", unit: "A", get: p => p.imbalance?.medianSpreadA, lowerIsBetter: true, hint: "heaviest minus lightest phase" },
    { label: "Neutral current (avg, estimated)", unit: "A", get: p => p.neutral?.estimatedAvgA, lowerIsBetter: true },
    { label: "Extra I²R loss vs balanced", unit: "%", get: p => p.losses?.excessPct, lowerIsBetter: true },
    { label: "Y share of heaviest phase", unit: "%", get: p => p.currents?.heaviestSharePct.Y, hint: "share of time Y carried the most" },
  ];
  if (hasRating) {
    rows.push(
      { label: "Peak loading, worst phase (15 min)", unit: "%", get: p => (p.loading ? Math.max(...P.map(k => p.loading!.peak15MinPct[k])) : null), lowerIsBetter: true },
      { label: "Above rated, all phases", unit: "min/day", get: p => (p.loading ? P.reduce((s, k) => s + p.loading!.overRatedMin[k], 0) / days(p) : null), lowerIsBetter: true, digits: 0 },
      { label: "Above 110 %, all phases", unit: "min/day", get: p => (p.loading ? P.reduce((s, k) => s + p.loading!.over110Min[k], 0) / days(p) : null), lowerIsBetter: true, digits: 0 },
    );
  }
  rows.push(
    { label: "Data coverage", unit: "%", get: p => p.coverage?.pct },
    { label: "Swaps executed", unit: "", get: p => p.swaps.total, digits: 0 },
  );
  return rows;
}

function Change({ before, after, lowerIsBetter, digits = 1 }: { before: number | null | undefined; after: number | null | undefined; lowerIsBetter?: boolean; digits?: number }) {
  if (before == null || after == null) return <span className="text-slate-400">—</span>;
  const diff = after - before;
  if (Math.abs(diff) < 10 ** -digits / 2) return <span className="inline-flex items-center gap-1 text-slate-400"><Minus size={12} aria-hidden="true" /> 0</span>;
  const good = lowerIsBetter === undefined ? null : lowerIsBetter ? diff < 0 : diff > 0;
  const cls = good === null ? "text-slate-600" : good ? "text-green-600" : "text-red-600";
  const Icon = diff < 0 ? ArrowDownRight : ArrowUpRight;
  const rel = before !== 0 ? ` (${diff > 0 ? "+" : ""}${((diff / Math.abs(before)) * 100).toFixed(0)} %)` : "";
  return <span className={`inline-flex items-center gap-1 font-mono ${cls}`}><Icon size={12} aria-hidden="true" />{diff > 0 ? "+" : ""}{diff.toFixed(digits)}{rel}</span>;
}

function Kpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl bg-slate-50 ring-1 ring-inset ring-slate-200 p-3">
      <p className="text-[10px] uppercase tracking-[0.14em] text-slate-400">{label}</p>
      <p className="font-mono text-xl font-semibold text-slate-900 mt-1">{value}</p>
      {sub && <p className="text-[11px] text-slate-400 mt-0.5">{sub}</p>}
    </div>
  );
}

const tooltipStyle = { background: "#0b111c", border: "1px solid #1b2536", borderRadius: 10, fontSize: 12, color: "#e6ebf2" };

function HourlyCurrents({ period, ratedA }: { period: Period; ratedA: number | null }) {
  const data = (period.hourly || []).map(h => ({ hour: `${String(h.hour).padStart(2, "0")}:00`, R: h.R, Y: h.Y, B: h.B }));
  return (
    <div className="h-56 text-xs font-mono">
      <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 1, height: 1 }}>
        <LineChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" vertical={false} />
          <XAxis dataKey="hour" stroke="#66758d" tickLine={false} axisLine={false} interval={2} />
          <YAxis stroke="#66758d" tickLine={false} axisLine={false} unit=" A" width={52} />
          <Tooltip contentStyle={tooltipStyle} formatter={(v) => `${Number(v).toFixed(1)} A`} />
          <Legend />
          {ratedA && <ReferenceLine y={ratedA} stroke="#dc2626" strokeDasharray="4 4" label={{ value: `rated ${ratedA.toFixed(0)} A`, fill: "#dc2626", fontSize: 10, position: "insideTopRight" }} />}
          {P.map(p => <Line key={p} type="monotone" dataKey={p} stroke={PHASE_COLORS[p]} strokeWidth={2} dot={false} isAnimationActive={false} />)}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function HourlyImbalance({ periods }: { periods: Period[] }) {
  const data = Array.from({ length: 24 }, (_, h) => {
    const row: Record<string, number | string | null> = { hour: `${String(h).padStart(2, "0")}:00` };
    for (const p of periods) row[p.label] = p.hourly?.[h]?.imbalancePct ?? null;
    return row;
  });
  const colors: Record<string, string> = { period: "#ff6b1f", before: "#94a3b8", after: "#16a34a" };
  return (
    <div className="h-48 text-xs font-mono">
      <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 1, height: 1 }}>
        <LineChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" vertical={false} />
          <XAxis dataKey="hour" stroke="#66758d" tickLine={false} axisLine={false} interval={2} />
          <YAxis stroke="#66758d" tickLine={false} axisLine={false} unit=" %" width={48} />
          <Tooltip contentStyle={tooltipStyle} formatter={(v) => `${Number(v).toFixed(1)} %`} />
          {periods.length > 1 && <Legend />}
          <ReferenceLine y={20} stroke="#f59e0b" strokeDasharray="4 4" />
          {periods.map(p => <Line key={p.label} type="monotone" dataKey={p.label} name={p.label === "period" ? "imbalance" : p.label} stroke={colors[p.label]} strokeWidth={2} dot={false} isAnimationActive={false} />)}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function PeriodDetail({ p, ratedA }: { p: Period; ratedA: number | null }) {
  if (p.empty || !p.currents) {
    return <p className="text-sm text-slate-500">No readings between {fmtIst(p.from)} and {fmtIst(p.to)} IST.</p>;
  }
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Kpi label="Mean imbalance" value={`${n(p.imbalance?.meanPct)}%`} sub={`${n(p.imbalance?.timeOver20Pct)}% of time above 20 %`} />
        <Kpi label="Neutral (estimated)" value={`${n(p.neutral?.estimatedAvgA)} A`} sub={p.neutral?.measuredAvgA != null ? `measured ${n(p.neutral.measuredAvgA)} A on ${n(p.neutral.measuredSharePct, 0)}% of readings` : "neutral meter not reporting"} />
        <Kpi label="Extra I²R loss" value={`${n(p.losses?.excessPct)}%`} sub="vs perfectly balanced" />
        {p.loading
          ? <Kpi label="Peak loading (15 min)" value={`${n(Math.max(...P.map(k => p.loading!.peak15MinPct[k])), 0)}%`} sub={`of ${n(ratedA, 0)} A rated`} />
          : <Kpi label="Data coverage" value={`${n(p.coverage?.pct)}%`} sub={`${p.coverage?.gapCount ?? 0} gaps, ${p.coverage?.gapMinutes ?? 0} min`} />}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-[10px] uppercase tracking-[0.12em] text-slate-400 border-b hairline">
              <th className="py-2 pr-4 font-semibold">Phase</th>
              <th className="py-2 pr-4 font-semibold text-right">Avg A</th>
              <th className="py-2 pr-4 font-semibold text-right">95th pct A</th>
              <th className="py-2 pr-4 font-semibold text-right">Peak A</th>
              <th className="py-2 pr-4 font-semibold text-right">Heaviest</th>
              {p.loading && <th className="py-2 pr-4 font-semibold text-right">Peak load</th>}
              {p.loading && <th className="py-2 pr-4 font-semibold text-right">&gt; rated</th>}
              {p.loading && <th className="py-2 pr-4 font-semibold text-right">&gt; 110 %</th>}
              <th className="py-2 pr-4 font-semibold text-right">V min–max</th>
              <th className="py-2 font-semibold text-right">&gt; {p.voltage?.high} V</th>
            </tr>
          </thead>
          <tbody className="font-mono">
            {P.map(k => {
              const peakPct = p.loading?.peak15MinPct[k] ?? 0;
              return (
                <tr key={k} className="border-b hairline last:border-0">
                  <td className="py-2 pr-4 font-sans font-bold" style={{ color: PHASE_COLORS[k] }}>{k}</td>
                  <td className="py-2 pr-4 text-right">{n(p.currents!.avg[k])}</td>
                  <td className="py-2 pr-4 text-right">{n(p.currents!.p95[k])}</td>
                  <td className="py-2 pr-4 text-right" title={`at ${fmtIst(p.currents!.max[k].at)} IST`}>{n(p.currents!.max[k].a)}</td>
                  <td className="py-2 pr-4 text-right">{n(p.currents!.heaviestSharePct[k], 0)}%</td>
                  {p.loading && <td className={`py-2 pr-4 text-right ${peakPct >= 110 ? "text-red-600 font-semibold" : peakPct >= 100 ? "text-amber-600 font-semibold" : ""}`}>{n(peakPct, 0)}%</td>}
                  {p.loading && <td className="py-2 pr-4 text-right">{p.loading.overRatedMin[k]} min</td>}
                  {p.loading && <td className="py-2 pr-4 text-right">{p.loading.over110Min[k]} min</td>}
                  <td className="py-2 pr-4 text-right">{n(p.voltage?.min[k], 0)}–{n(p.voltage?.max[k], 0)}</td>
                  <td className="py-2 text-right">{n(p.voltage?.timeHighPct[k])}%</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div>
        <p className="text-[10px] uppercase tracking-[0.14em] text-slate-400 font-semibold mb-2">Average current by hour of day (IST)</p>
        <HourlyCurrents period={p} ratedA={ratedA} />
      </div>

      {p.coverage && p.coverage.longestGaps.length > 0 && (
        <details className="text-xs text-slate-600">
          <summary className="cursor-pointer text-slate-500">
            Data gaps: {p.coverage.gapCount}, {p.coverage.gapMinutes} min in total · coverage {n(p.coverage.pct)}% at one reading every {n(p.coverage.medianIntervalS, 0)} s
          </summary>
          <ul className="mt-2 space-y-1 font-mono">
            {p.coverage.longestGaps.map(g => <li key={g.from}>{fmtIst(g.from)} → {fmtIst(g.to)} IST · {n(g.min)} min</li>)}
          </ul>
        </details>
      )}
    </div>
  );
}

export default function TrialReport() {
  const [dtmsList, setDtmsList] = useState<{ deviceId: string; name?: string }[]>([]);
  const [dtmsId, setDtmsId] = useState("");
  const today = istDate(new Date());
  const [fromDay, setFromDay] = useState(() => istDate(new Date(Date.now() - 7 * 86400000)));
  const [toDay, setToDay] = useState(today);
  const [splitDay, setSplitDay] = useState("");
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    apiJson<{ devices?: { deviceId: string; name?: string; deviceType?: string | null }[] }>("/api/iot/devices", { signal: controller.signal })
      .then(d => {
        const list = (d.devices || []).filter(x => x.deviceType === "DTMS").map(x => ({ deviceId: x.deviceId, name: x.name }));
        setDtmsList(list);
        setDtmsId(prev => prev || list[0]?.deviceId || "");
      })
      .catch(err => { if (!controller.signal.aborted) setError(errorMessage(err, "Failed to load transformers")); });
    return () => controller.abort();
  }, []);

  const build = async () => {
    if (!dtmsId) return;
    setLoading(true);
    setError("");
    try {
      const params = {
        dtmsId,
        from: new Date(istStart(fromDay)).toISOString(),
        to: new Date(istStart(nextDay(toDay))).toISOString(),
        split: splitDay ? new Date(istStart(splitDay)).toISOString() : undefined,
      };
      setReport(await apiJson<Report>(`/api/iot/report/trial${query(params)}`));
    } catch (err) {
      setError(errorMessage(err, "Failed to build the report"));
      setReport(null);
    } finally {
      setLoading(false);
    }
  };

  const t = report?.transformer;
  const before = report?.periods.find(p => p.label === "before");
  const after = report?.periods.find(p => p.label === "after");
  const compare = !!before && !!after;

  const inputCls = "font-mono text-xs rounded-lg px-2.5 py-1.5 ring-1 ring-inset ring-slate-300 bg-white outline-none focus:ring-primary";

  return (
    <div className="space-y-6 max-w-6xl">
      <section className="glass rounded-2xl p-5 print:hidden" aria-label="Report settings">
        <div className="flex flex-wrap items-end gap-4">
          <label className="text-xs text-slate-600 space-y-1">
            <span className="block font-medium">Transformer</span>
            <select value={dtmsId} onChange={e => setDtmsId(e.target.value)} className={inputCls}>
              {dtmsList.length === 0 && <option value="">No DTMS registered</option>}
              {dtmsList.map(d => <option key={d.deviceId} value={d.deviceId}>{d.name ? `${d.name} (${d.deviceId})` : d.deviceId}</option>)}
            </select>
          </label>
          <label className="text-xs text-slate-600 space-y-1">
            <span className="block font-medium">From</span>
            <input type="date" value={fromDay} max={toDay} onChange={e => setFromDay(e.target.value)} className={inputCls} />
          </label>
          <label className="text-xs text-slate-600 space-y-1">
            <span className="block font-medium">To (inclusive)</span>
            <input type="date" value={toDay} min={fromDay} max={today} onChange={e => setToDay(e.target.value)} className={inputCls} />
          </label>
          <label className="text-xs text-slate-600 space-y-1">
            <span className="block font-medium">Swappers live from <span className="font-normal text-slate-400">(optional)</span></span>
            <input type="date" value={splitDay} min={nextDay(fromDay)} max={toDay} onChange={e => setSplitDay(e.target.value)} className={inputCls} />
          </label>
          <div className="flex gap-2 ml-auto">
            <button onClick={build} disabled={!dtmsId || loading} className="inline-flex items-center gap-1.5 text-xs font-semibold bg-primary text-white px-4 py-2 rounded-lg hover:brightness-110 transition disabled:opacity-40 cursor-pointer">
              <Play size={13} aria-hidden="true" /> {loading ? "Building…" : "Build report"}
            </button>
            {report && (
              <button onClick={() => window.print()} className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 px-4 py-2 rounded-lg ring-1 ring-inset ring-slate-300 hover:bg-slate-100 transition cursor-pointer">
                <Printer size={13} aria-hidden="true" /> Print / PDF
              </button>
            )}
          </div>
        </div>
        <p className="mt-3 text-[11px] text-slate-400">
          Days are IST. With &quot;Swappers live from&quot;, the report compares the days before that date with the days from it on. Up to 62 days.
        </p>
      </section>

      {error && <div role="alert" className="p-3 rounded-lg text-xs bg-red-50 ring-1 ring-inset ring-red-200 text-red-600">{error}</div>}

      {!report && !error && (
        <div className="glass rounded-2xl p-10 text-center text-xs text-slate-500">
          <FileBarChart size={22} className="mx-auto mb-2 text-slate-400" aria-hidden="true" />
          Choose a transformer and dates, then build the report.
        </div>
      )}

      {report && t && (
        <>
          <section className="glass rounded-2xl p-5 space-y-1">
            <h2 className="text-base font-semibold text-slate-900">
              Field trial report · {t.name || "Transformer"} <span className="font-mono text-slate-400 font-normal">{t.dtmsId}</span>
            </h2>
            <p className="text-xs text-slate-500">
              {t.location && <>{t.location} · </>}
              {t.ratedKva ? <>{t.ratedKva} kVA, {t.ratedA} A per phase at {t.lineVoltage} V</> : <span className="text-amber-600">kVA rating not set: set it in Devices to see loading</span>}
              {" · "}{t.swappers.length} swapper{t.swappers.length === 1 ? "" : "s"} mapped
            </p>
            <p className="text-xs text-slate-500">
              {fmtIst(report.periods[0].from, false)} – {fmtIst(new Date(new Date(report.periods[report.periods.length - 1].to).getTime() - 1).toISOString(), false)} (IST)
              {report.split && <> · swappers live from {fmtIst(report.split, false)}</>}
              {" · "}generated {fmtIst(report.generatedAt)}
            </p>
            <div className="pt-3 print:hidden"><GridAlerts dtmsId={t.dtmsId} /></div>
          </section>

          {compare && (
            <section className="glass rounded-2xl p-5" aria-label="Before and after">
              <h3 className="text-sm font-semibold text-slate-900 mb-3">Before and after swappers</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-[10px] uppercase tracking-[0.12em] text-slate-400 border-b hairline">
                      <th className="py-2 pr-4 font-semibold">Measure</th>
                      <th className="py-2 pr-4 font-semibold text-right">Before<span className="block normal-case tracking-normal font-normal">{fmtIst(before.from, false)} – {fmtIst(new Date(new Date(before.to).getTime() - 1).toISOString(), false)}</span></th>
                      <th className="py-2 pr-4 font-semibold text-right">After<span className="block normal-case tracking-normal font-normal">{fmtIst(after.from, false)} – {fmtIst(new Date(new Date(after.to).getTime() - 1).toISOString(), false)}</span></th>
                      <th className="py-2 font-semibold text-right">Change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {metrics(!!t.ratedA).map(m => (
                      <tr key={m.label} className="border-b hairline last:border-0">
                        <td className="py-2 pr-4 text-slate-700">{m.label}{m.hint && <span className="block text-[10px] text-slate-400">{m.hint}</span>}</td>
                        <td className="py-2 pr-4 text-right font-mono">{n(m.get(before), m.digits ?? 1)} {m.unit}</td>
                        <td className="py-2 pr-4 text-right font-mono">{n(m.get(after), m.digits ?? 1)} {m.unit}</td>
                        <td className="py-2 text-right"><Change before={m.get(before)} after={m.get(after)} lowerIsBetter={m.lowerIsBetter} digits={m.digits ?? 1} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-[11px] text-slate-400">
                Load also changes with weather, season and day of week, so compare periods of similar length and conditions. Minutes above rated are per day so periods of different length compare fairly.
              </p>
            </section>
          )}

          <section className="glass rounded-2xl p-5">
            <h3 className="text-sm font-semibold text-slate-900 mb-1">Imbalance by hour of day (IST)</h3>
            <p className="text-[11px] text-slate-400 mb-3">Dashed line: 20 %, where the console starts suggesting swaps.</p>
            <HourlyImbalance periods={report.periods} />
          </section>

          {report.periods.map(p => (
            <section key={p.label} className="glass rounded-2xl p-5 break-inside-avoid">
              <h3 className="text-sm font-semibold text-slate-900 mb-4">
                {p.label === "period" ? "Summary" : p.label === "before" ? "Before swappers" : "After swappers"}
                <span className="ml-2 font-normal text-xs text-slate-400">{p.samples.toLocaleString("en-IN")} readings{p.swaps.total ? ` · ${p.swaps.total} swaps` : ""}</span>
              </h3>
              <PeriodDetail p={p} ratedA={t.ratedA} />
            </section>
          ))}

          <ul className="text-[11px] text-slate-400 space-y-0.5 list-disc pl-4">
            {report.notes.map(x => <li key={x}>{x}</li>)}
          </ul>
        </>
      )}
    </div>
  );
}
