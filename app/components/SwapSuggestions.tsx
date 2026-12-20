"use client";

// Swap suggestions from history: which phase each DPS on a transformer
// should be on in each 30-minute segment to cut the neutral current, the
// swaps needed right now, and the plan as a daily schedule.

import { useEffect, useState } from "react";
import { AlertTriangle, ArrowRight, CalendarClock, CheckCircle, Lightbulb, RefreshCw, Shuffle } from "lucide-react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { apiJson, errorMessage, query, seg } from "../lib/api";
import { useSession, useTimeoutCleanup } from "../lib/hooks";
import { deviceLabel, useTopology } from "../lib/topology";
import type { Phase } from "../lib/devices";
import { DtmsSelect, OnlineDot, PickerBar } from "./DevicePickers";
import { PhaseBadge } from "./DpsCards";

interface Rule { time: string; phase: Phase }

interface Suggestions {
  builtAt: string;
  days: number;
  dtmsId: string;
  transformer: { deviceId: string; name: string; location: string; online: boolean };
  devices: {
    deviceId: string; name: string; swapperId: string | null; movable: boolean; reason?: string;
    avgLoadA: number | null; homePhase?: Phase | null; rules: Rule[]; swapsPerDay?: number;
  }[];
  segments: {
    slot: number; start: string; empty?: boolean; phases: Record<string, Phase>;
    actual?: { R: number; Y: number; B: number; neutralA: number };
    expected?: { R: number; Y: number; B: number; neutralA: number };
    reductionA?: number;
  }[];
  summary: {
    segmentsWithData: number;
    avgNeutralActualA: number | null;
    avgNeutralExpectedA: number | null;
    avgReductionA: number | null;
    avgReductionPct: number | null;
    neutralLossReductionPct: number | null;
    peakNeutralActualA: number | null;
    peakNeutralExpectedA: number | null;
    swapsPerDay: number;
  };
  now: {
    slot: number; start: string; end: string;
    devices: {
      deviceId: string; name: string; swapperId: string | null; currentPhase: Phase; suggestedPhase: Phase;
      gainA: number | null; needsSwap: boolean; online: boolean; fault: boolean; scheduled: boolean;
    }[];
    nextChange: { at: string; changes: { id: string; from: Phase; to: Phase }[] } | null;
  };
  notes: string[];
}

const fmt = (v: number | null | undefined, d = 2, unit = " A") =>
  v === null || v === undefined || !Number.isFinite(v) ? "—" : `${v.toFixed(d)}${unit}`;

function Kpi({ label, value, sub, good }: { label: string; value: string; sub?: string; good?: boolean }) {
  return (
    <div className="bg-surface border border-border rounded-xl p-4 shadow-sm">
      <p className="text-[11px] text-slate-500 font-medium uppercase tracking-wider">{label}</p>
      <p className={`text-2xl font-bold mt-1 font-mono ${good ? "text-green-600" : "text-slate-900"}`}>{value}</p>
      {sub && <p className="text-[11px] text-slate-400 mt-0.5">{sub}</p>}
    </div>
  );
}

export default function SwapSuggestions() {
  const session = useSession();
  const later = useTimeoutCleanup();
  const topo = useTopology(!!session, 60000);
  const [days, setDays] = useState(7);
  const [data, setData] = useState<Suggestions | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const dtmsId = topo.selectedId;

  useEffect(() => {
    if (!dtmsId) return;
    const controller = new AbortController();
    Promise.resolve().then(() => { if (!controller.signal.aborted) { setLoading(true); setError(""); } });
    apiJson<Suggestions>(`/api/iot/automation/suggestions${query({ dtmsId, days })}`, { signal: controller.signal })
      .then(setData)
      .catch(err => { if (!controller.signal.aborted) { setData(null); setError(errorMessage(err, "Failed to load suggestions")); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    // The "right now" part changes every 30 minutes; refresh it.
    const timer = setInterval(() => setReloadKey(k => k + 1), 5 * 60 * 1000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [dtmsId, days, reloadKey]);

  const flash = (text: string) => {
    setNotice(text);
    later(() => setNotice(n => (n === text ? "" : n)), 6000);
  };

  const applyNow = async (d: Suggestions["now"]["devices"][number]) => {
    if (!d.swapperId) return;
    if (!window.confirm(`${d.name || d.deviceId}: move ${d.currentPhase} → ${d.suggestedPhase}?\n\nThe load is briefly disconnected during the switch.`)) return;
    setBusy(d.deviceId);
    setError("");
    try {
      await apiJson(`/api/iot/phase-swappers/${seg(d.swapperId)}/swap`, { method: "PUT", body: { phase: d.suggestedPhase, source: "suggestion" } });
      flash(`Swap queued for ${d.name || d.deviceId}`);
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(errorMessage(err, "Swap failed"));
    } finally {
      setBusy(null);
    }
  };

  const saveSchedule = async (dev: Suggestions["devices"][number]) => {
    if (!dev.swapperId) return;
    const summary = dev.rules.map(r => `${r.time} → ${r.phase}`).join(", ");
    if (!window.confirm(`Save this plan as the daily schedule of ${dev.name || dev.deviceId}?\n\n${summary}\n\nIt replaces any schedule the swapper already has and runs automatically every day.`)) return;
    setBusy(dev.deviceId);
    setError("");
    try {
      await apiJson(`/api/iot/schedules/${seg(dev.swapperId)}`, { method: "PUT", body: { rules: dev.rules.map(r => ({ time: r.time, phase: r.phase, days: [] })), enabled: true } });
      flash(`Schedule saved for ${dev.name || dev.deviceId}. Manage it under Schedules.`);
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(errorMessage(err, "Failed to save the schedule"));
    } finally {
      setBusy(null);
    }
  };

  const chart = (data?.segments || []).map(s => ({
    time: s.start,
    Actual: s.empty ? null : s.actual!.neutralA,
    "With suggested phases": s.empty ? null : s.expected!.neutralA,
  }));
  const nameOf = (id: string) => data?.devices.find(d => d.deviceId === id)?.name || id;
  const s = data?.summary;

  return (
    <div className="space-y-4 md:space-y-6">
      <PickerBar right={loading ? <RefreshCw size={14} className="animate-spin text-primary" aria-label="Loading" /> : undefined}>
        <DtmsSelect id="suggest-dtms" dtms={topo.topology?.dtms || []} value={dtmsId} onChange={topo.select} />
        <div className="flex items-center gap-2">
          <label htmlFor="suggest-days" className="text-xs font-bold text-slate-500 uppercase tracking-wider">History</label>
          <select id="suggest-days" value={days} onChange={e => setDays(Number(e.target.value))} className="text-xs md:text-sm font-bold bg-slate-50 border border-border px-2 py-1.5 rounded-lg outline-none cursor-pointer">
            {[1, 3, 7, 14, 30].map(d => <option key={d} value={d}>last {d} day{d > 1 ? "s" : ""}</option>)}
          </select>
        </div>
      </PickerBar>

      {(error || topo.error) && <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-600 flex items-center gap-2"><AlertTriangle size={14} /> {error || topo.error}</div>}
      {notice && <div role="status" className="p-3 bg-green-50 border border-green-200 rounded-lg text-xs text-green-700 flex items-center gap-2"><CheckCircle size={14} /> {notice}</div>}

      {data && s && (
        <>
          <div className="bg-surface border border-primary/30 rounded-xl shadow-sm p-4 md:p-5 space-y-3">
            <div className="flex items-center gap-2 flex-wrap">
              <Lightbulb size={16} className="text-primary" aria-hidden="true" />
              <h3 className="text-sm font-bold text-slate-900">Right now ({data.now.start}–{data.now.end} IST)</h3>
              {data.now.nextChange && (
                <span className="text-[11px] text-slate-500 ml-auto">
                  Next planned change at {data.now.nextChange.at}: {data.now.nextChange.changes.map(c => `${nameOf(c.id)} ${c.from}→${c.to}`).join(", ")}
                </span>
              )}
            </div>
            {data.now.devices.length === 0 ? (
              <p className="text-xs text-slate-400">No DPS on this transformer can be moved.</p>
            ) : (
              <ul className="divide-y divide-border">
                {data.now.devices.map(d => (
                  <li key={d.deviceId} className="py-2 flex items-center gap-3 flex-wrap text-xs">
                    <span className="font-bold text-slate-900 min-w-[120px]">{d.name || d.deviceId}</span>
                    <OnlineDot online={d.online} />
                    <span className="inline-flex items-center gap-1.5">
                      <PhaseBadge phase={d.currentPhase} size="sm" />
                      <ArrowRight size={12} aria-hidden="true" />
                      <PhaseBadge phase={d.suggestedPhase} size="sm" />
                    </span>
                    {d.needsSwap ? (
                      <span className="text-green-700 font-semibold">about {fmt(d.gainA)} less neutral</span>
                    ) : (
                      <span className="text-slate-400">{d.currentPhase === d.suggestedPhase ? "already on the suggested phase" : d.currentPhase === "NONE" ? "switched off" : "gain too small"}</span>
                    )}
                    <span className="ml-auto flex items-center gap-2">
                      {d.scheduled && <span className="text-[11px] text-slate-400 inline-flex items-center gap-1"><CalendarClock size={12} /> on a schedule</span>}
                      {d.fault && <span className="text-[11px] text-red-600">fault</span>}
                      {d.needsSwap && (
                        <button
                          disabled={busy === d.deviceId || d.fault || !d.swapperId}
                          onClick={() => applyNow(d)}
                          className="inline-flex items-center gap-1.5 font-bold bg-amber-500 text-white px-2.5 py-1.5 rounded-lg hover:bg-amber-600 cursor-pointer disabled:opacity-50"
                        >
                          <Shuffle size={12} /> Swap now
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi label="Avg neutral now" value={fmt(s.avgNeutralActualA)} sub={`peak ${fmt(s.peakNeutralActualA, 1)}`} />
            <Kpi label="Avg neutral with plan" value={fmt(s.avgNeutralExpectedA)} sub={`peak ${fmt(s.peakNeutralExpectedA, 1)}`} good />
            <Kpi label="Expected reduction" value={fmt(s.avgReductionA)} sub={s.avgReductionPct !== null ? `${s.avgReductionPct.toFixed(1)} % less neutral` : undefined} good={(s.avgReductionA ?? 0) > 0} />
            <Kpi label="Swaps per day" value={String(s.swapsPerDay)} sub={s.neutralLossReductionPct !== null ? `neutral I²R loss −${s.neutralLossReductionPct.toFixed(1)} %` : undefined} />
          </div>

          <div className="bg-surface border border-border rounded-xl p-5 shadow-sm">
            <h3 className="text-sm font-bold text-slate-900 pb-3 mb-4 border-b border-border">Neutral current by segment: actual vs suggested phases</h3>
            <div className="h-64 text-xs font-mono">
              <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 1, height: 1 }}>
                <LineChart data={chart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" vertical={false} />
                  <XAxis dataKey="time" stroke="#66758d" tickLine={false} axisLine={false} interval={3} />
                  <YAxis stroke="#66758d" tickLine={false} axisLine={false} unit=" A" width={56} />
                  <Tooltip contentStyle={{ background: "#0b111c", border: "1px solid #1b2536", borderRadius: 10, fontSize: 12, color: "#e6ebf2" }} />
                  <Legend />
                  <Line type="monotone" dataKey="Actual" stroke="#ff6b1f" dot={false} strokeWidth={2} isAnimationActive={false} />
                  <Line type="monotone" dataKey="With suggested phases" stroke="#22c55e" dot={false} strokeWidth={2} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-surface border border-border rounded-xl shadow-sm overflow-x-auto">
            <div className="px-5 py-4 border-b border-border">
              <h3 className="text-sm font-bold text-slate-900">Plan per phase swapper</h3>
              <p className="text-[11px] text-slate-400 mt-0.5">Daily rules for {deviceLabel(data.transformer)}, from the last {data.days} day(s). Save one as a schedule to run it automatically.</p>
            </div>
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500 font-semibold text-left">
                  <th className="px-5 py-2.5">DPS</th><th className="px-3 py-2.5">Avg load</th><th className="px-3 py-2.5">Home</th>
                  <th className="px-3 py-2.5">Rules (IST)</th><th className="px-5 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.devices.map(d => (
                  <tr key={d.deviceId}>
                    <td className="px-5 py-2.5"><span className="font-bold text-slate-900">{d.name || d.deviceId}</span><span className="block text-[10px] text-slate-400 font-mono">{d.deviceId}</span></td>
                    <td className="px-3 py-2.5 font-mono">{fmt(d.avgLoadA)}</td>
                    <td className="px-3 py-2.5"><PhaseBadge phase={d.homePhase || null} size="sm" /></td>
                    <td className="px-3 py-2.5">
                      {d.movable ? (
                        <span className="inline-flex flex-wrap gap-x-3 gap-y-1">
                          {d.rules.map(r => (
                            <span key={r.time} className="inline-flex items-center gap-1 font-mono">{r.time} <ArrowRight size={10} aria-hidden="true" /> <PhaseBadge phase={r.phase} size="sm" /></span>
                          ))}
                          {d.swapsPerDay === 0 && <span className="text-slate-400">stay on one phase all day</span>}
                        </span>
                      ) : <span className="text-slate-400">{d.reason}</span>}
                    </td>
                    <td className="px-5 py-2.5 text-right">
                      {d.movable && d.swapperId && (
                        <button onClick={() => saveSchedule(d)} disabled={busy === d.deviceId} className="inline-flex items-center gap-1.5 font-bold text-primary bg-primary/5 hover:bg-primary/10 border border-primary/20 px-2.5 py-1.5 rounded-lg cursor-pointer disabled:opacity-50">
                          <CalendarClock size={12} /> Save as schedule
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <details className="bg-surface border border-border rounded-xl shadow-sm">
            <summary className="px-5 py-4 text-sm font-bold text-slate-900 cursor-pointer">All 48 segments</summary>
            <div className="overflow-x-auto">
              <table className="w-full text-[11px] font-mono">
                <thead>
                  <tr className="bg-slate-50 text-slate-500 font-semibold text-left">
                    <th className="px-3 py-2">Time</th><th className="px-2 py-2 text-right">R</th><th className="px-2 py-2 text-right">Y</th><th className="px-2 py-2 text-right">B</th>
                    <th className="px-2 py-2 text-right">Neutral</th><th className="px-2 py-2 text-right">With plan</th><th className="px-2 py-2 text-right">Reduction</th><th className="px-3 py-2">Planned phases</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.segments.map(g => (
                    <tr key={g.slot} className={g.slot === data.now.slot ? "bg-primary/5" : g.empty ? "text-slate-300" : ""}>
                      <td className="px-3 py-1.5">{g.start}</td>
                      {g.empty ? <td colSpan={6} className="px-2 py-1.5 text-center">no data</td> : (
                        <>
                          <td className="px-2 py-1.5 text-right">{g.actual!.R.toFixed(1)}</td>
                          <td className="px-2 py-1.5 text-right">{g.actual!.Y.toFixed(1)}</td>
                          <td className="px-2 py-1.5 text-right">{g.actual!.B.toFixed(1)}</td>
                          <td className="px-2 py-1.5 text-right font-bold">{g.actual!.neutralA.toFixed(2)}</td>
                          <td className="px-2 py-1.5 text-right">{g.expected!.neutralA.toFixed(2)}</td>
                          <td className={`px-2 py-1.5 text-right font-bold ${(g.reductionA ?? 0) > 0.05 ? "text-green-600" : "text-slate-400"}`}>{(g.reductionA ?? 0).toFixed(2)}</td>
                        </>
                      )}
                      <td className="px-3 py-1.5">
                        <span className="inline-flex gap-1">
                          {Object.entries(g.phases).map(([id, p]) => <span key={id} title={nameOf(id)}><PhaseBadge phase={p} size="sm" /></span>)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>

          <ul className="text-[11px] text-slate-400 space-y-1 list-disc pl-5">
            {data.notes.map(n => <li key={n}>{n}</li>)}
          </ul>
        </>
      )}

      {!data && !loading && !error && (
        <div className="bg-surface border border-border p-10 text-center rounded-xl text-sm text-slate-500">
          {topo.topology && !dtmsId ? "No DTMS is registered yet." : "Loading…"}
        </div>
      )}
    </div>
  );
}
