"use client";

import { useState } from "react";
import { Scale, ArrowRight, CheckCircle2, AlertTriangle, Clock, Info, Shuffle, Link2, Pencil } from "lucide-react";
import { apiJson, errorMessage, isAbortError, seg } from "../lib/api";
import { usePolling, useTimeoutCleanup } from "../lib/hooks";
import { PHASE_COLORS, type Phase } from "../lib/devices";
import GridAlerts from "./GridAlerts";

type P3 = "R" | "Y" | "B";

interface Member {
  swapperId: string;
  name: string;
  phase: Phase;
  loadA: number;
  online: boolean;
  eligible: boolean;
  reason: string;
  lastSwapAgoMin: number | null;
}

interface Suggestion {
  swapperId: string;
  swapperName: string;
  from: P3;
  to: P3;
  loadA: number;
  before: [number, number, number];
  after: [number, number, number];
  imbalanceBeforePct: number;
  imbalanceAfterPct: number;
  neutralAfterA: number;
}

interface Transformer {
  dtmsId: string;
  name: string;
  location: string;
  ratedKva?: number | null;
  status: "suggest" | "balanced" | "settling" | "light_load" | "no_data" | "no_swappers" | "no_move";
  message?: string;
  samples?: number;
  windowMin?: number;
  phases?: Record<P3, number>;
  voltages?: Record<P3, number>;
  imbalancePct?: number;
  spreadA?: number;
  neutralMeasuredA?: number | null;
  neutralEstimateA?: number;
  /** When not "ok" the neutral shown is the estimate. */
  neutralSensor?: "ok" | "missing" | "reads_zero";
  loading?: Loading | null;
  swappers: Member[];
  suggestions?: Suggestion[];
}

type LoadLevel = "normal" | "warning" | "critical";

interface Loading {
  ratedKva: number;
  ratedA: number;
  phases: Record<P3, { pct: number; level: LoadLevel }>;
}

interface BalanceResponse {
  generatedAt: string;
  settings: { windowMin: number; triggerImbalancePct: number; triggerSpreadA?: number; minGainA: number; maxMoves: number; minVoltage: number };
  assumptions: string;
  transformers: Transformer[];
  unmapped: { swapperId: string; name: string; phase: Phase; dtmsId: string | null }[];
}

const P: P3[] = ["R", "Y", "B"];

const STATUS: Record<Transformer["status"], { label: string; cls: string }> = {
  suggest: { label: "Action suggested", cls: "text-primary bg-primary/10 ring-primary/30" },
  balanced: { label: "Balanced", cls: "text-green-500 bg-green-50 ring-green-200" },
  settling: { label: "Settling", cls: "text-blue-500 bg-blue-50 ring-blue-200" },
  light_load: { label: "Light load", cls: "text-slate-500 bg-slate-100 ring-slate-200" },
  no_data: { label: "No data", cls: "text-slate-500 bg-slate-100 ring-slate-200" },
  no_swappers: { label: "No swappers", cls: "text-amber-500 bg-amber-50 ring-amber-200" },
  no_move: { label: "No move available", cls: "text-amber-500 bg-amber-50 ring-amber-200" },
};

/** Three horizontal bars, optionally with a ghost marker for the "after" value. */
const LEVEL_CLS: Record<LoadLevel, string> = {
  normal: "text-slate-400",
  warning: "text-amber-600 font-semibold",
  critical: "text-red-600 font-semibold",
};

function PhaseBars({ values, after, voltages, loading }: { values: number[]; after?: number[]; voltages?: Record<P3, number>; loading?: Loading | null }) {
  const max = Math.max(1, ...values, ...(after || []));
  return (
    <div className="space-y-2.5">
      {P.map((p, i) => (
        <div key={p} className="flex items-center gap-3">
          <span className="w-4 text-xs font-bold" style={{ color: PHASE_COLORS[p] }}>{p}</span>
          <div className="relative flex-1 h-3 rounded-full bg-slate-100 overflow-hidden">
            <div className="absolute inset-y-0 left-0 rounded-full transition-all duration-500" style={{ width: `${(values[i] / max) * 100}%`, background: PHASE_COLORS[p] }} />
            {after && (
              <div className="absolute inset-y-0 w-0.5 bg-slate-900" style={{ left: `calc(${(after[i] / max) * 100}% - 1px)` }} title={`after: ${after[i].toFixed(1)} A`} />
            )}
          </div>
          <span className="w-16 text-right font-mono text-xs text-slate-800">{values[i].toFixed(1)} A</span>
          {after && (
            <span className={`w-20 text-right font-mono text-[11px] ${after[i] < values[i] ? "text-green-500" : after[i] > values[i] ? "text-amber-500" : "text-slate-400"}`}>
              to {after[i].toFixed(1)} A
            </span>
          )}
          {voltages && <span className="w-14 text-right font-mono text-[11px] text-slate-400">{voltages[p].toFixed(0)} V</span>}
          {loading && (
            <span className={`w-14 text-right font-mono text-[11px] ${LEVEL_CLS[loading.phases[p].level]}`} title={`${loading.phases[p].pct.toFixed(1)} % of ${loading.ratedA} A rated`}>
              {loading.phases[p].pct.toFixed(0)}%
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

function PhaseTag({ p }: { p: Phase }) {
  return (
    <span className="inline-flex items-center justify-center w-6 h-6 rounded-md text-[11px] font-bold text-white"
      style={{ background: PHASE_COLORS[p] }}>{p === "NONE" ? "–" : p}</span>
  );
}

function RatingEditor({ dtmsId, ratedKva, onSaved }: { dtmsId: string; ratedKva: number | null; onSaved: () => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const kva = value.trim() === "" ? null : Number(value);
    if (kva !== null && (!Number.isFinite(kva) || kva < 1 || kva > 5000)) { setErr("1-5000 kVA"); return; }
    setSaving(true);
    try {
      await apiJson(`/api/iot/devices/${seg(dtmsId)}`, { method: "PATCH", body: { ratedKva: kva } });
      setEditing(false);
      setErr("");
      onSaved();
    } catch (e) {
      setErr(errorMessage(e, "Save failed"));
    } finally {
      setSaving(false);
    }
  };

  if (!editing) {
    return (
      <button
        onClick={() => { setValue(ratedKva ? String(ratedKva) : ""); setEditing(true); }}
        className={`inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-full ring-1 ring-inset cursor-pointer transition-colors ${ratedKva ? "text-slate-600 ring-slate-200 hover:bg-slate-100" : "text-amber-600 ring-amber-200 bg-amber-50 hover:bg-amber-100"}`}
        title="Transformer nameplate rating, used for loading % and overload alerts"
      >
        <Pencil size={11} aria-hidden="true" /> {ratedKva ? `${ratedKva} kVA` : "Set kVA rating"}
      </button>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px]">
      <input
        autoFocus
        value={value}
        onChange={e => setValue(e.target.value)}
        onKeyDown={e => { if (e.key === "Enter") save(); if (e.key === "Escape") setEditing(false); }}
        inputMode="decimal"
        aria-label={`kVA rating of ${dtmsId}`}
        placeholder="kVA"
        className="w-16 font-mono rounded-md px-2 py-1 ring-1 ring-inset ring-slate-300 outline-none focus:ring-primary"
      />
      <button onClick={save} disabled={saving} className="font-semibold text-primary cursor-pointer disabled:opacity-40">{saving ? "Saving…" : "Save"}</button>
      <button onClick={() => setEditing(false)} className="text-slate-400 cursor-pointer">Cancel</button>
      {err && <span className="text-red-500">{err}</span>}
    </span>
  );
}

function TransformerCard({ t, onApply, busy, onChanged }: { t: Transformer; onApply: (s: Suggestion) => void; busy: string | null; onChanged: () => void }) {
  const st = STATUS[t.status];
  const values = t.phases ? P.map(p => t.phases![p]) : null;
  const first = t.suggestions?.[0];
  const final = t.suggestions?.length ? t.suggestions[t.suggestions.length - 1] : undefined;
  // The backend judges the neutral meter: no value, or ~0 A while the phases
  // are clearly unbalanced, means the meter or its CT is not working.
  const neutralMeasured = t.neutralSensor === "ok" && t.neutralMeasuredA != null;
  const neutral = neutralMeasured ? t.neutralMeasuredA! : (t.neutralEstimateA ?? 0);
  const neutralNote = neutralMeasured ? "measured" : t.neutralSensor === "reads_zero" ? "estimated · meter reads 0 A" : "estimated · meter offline";

  return (
    <section className="glass rounded-2xl overflow-hidden" aria-label={`Transformer ${t.dtmsId}`}>
      <header className="flex flex-wrap items-center gap-3 px-5 py-4 border-b hairline">
        <div className="w-9 h-9 rounded-xl bg-primary/10 ring-1 ring-primary/25 flex items-center justify-center">
          <Scale size={16} className="text-primary" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h2 className="font-semibold text-slate-900 text-sm">{t.name || "Transformer"} <span className="font-mono text-slate-400 font-normal">{t.dtmsId}</span></h2>
          {t.location && <p className="text-[11px] text-slate-400">{t.location}</p>}
        </div>
        <span className="ml-auto" />
        <RatingEditor dtmsId={t.dtmsId} ratedKva={t.ratedKva ?? t.loading?.ratedKva ?? null} onSaved={onChanged} />
        <span className={`text-[11px] font-semibold px-2.5 py-1 rounded-full ring-1 ring-inset ${st.cls}`}>{st.label}</span>
      </header>

      <div className="p-5 grid lg:grid-cols-[1.1fr_1fr] gap-6">
        <div className="space-y-4">
          {values ? (
            <>
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl bg-slate-50 ring-1 ring-inset ring-slate-200 p-3">
                  <p className="text-[10px] uppercase tracking-[0.14em] text-slate-400">Imbalance</p>
                  <p className="font-mono text-xl font-semibold text-slate-900 mt-1">{t.imbalancePct?.toFixed(1)}%</p>
                  {final && <p className="text-[11px] text-green-500 mt-0.5">after: <span className="font-mono">{final.imbalanceAfterPct.toFixed(1)}%</span></p>}
                </div>
                <div className="rounded-xl bg-slate-50 ring-1 ring-inset ring-slate-200 p-3">
                  <p className="text-[10px] uppercase tracking-[0.14em] text-slate-400">Neutral</p>
                  <p className="font-mono text-xl font-semibold text-slate-900 mt-1">{neutral.toFixed(1)} A</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">{neutralNote}{final ? <span className="text-green-500"> · after ~<span className="font-mono">{final.neutralAfterA.toFixed(1)}</span> A</span> : null}</p>
                </div>
                <div className="rounded-xl bg-slate-50 ring-1 ring-inset ring-slate-200 p-3">
                  <p className="text-[10px] uppercase tracking-[0.14em] text-slate-400">Average of</p>
                  <p className="font-mono text-xl font-semibold text-slate-900 mt-1">{t.windowMin} min</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">{t.samples} readings</p>
                </div>
              </div>
              <PhaseBars values={values} after={final?.after} voltages={t.voltages} loading={t.loading} />
              {t.loading && <p className="text-[11px] text-slate-400">Right column: phase loading as % of {t.loading.ratedA} A rated ({t.loading.ratedKva} kVA).</p>}
              {final && <p className="text-[11px] text-slate-400">Markers show the expected currents after the suggested swap{t.suggestions!.length > 1 ? "s" : ""}.</p>}
            </>
          ) : (
            <p className="text-sm text-slate-500">{t.message}</p>
          )}

          {t.status !== "suggest" && values && t.message && (
            <p className="flex items-start gap-2 text-xs text-slate-500">
              {t.status === "settling" ? <Clock size={14} className="mt-0.5 shrink-0" aria-hidden="true" /> :
               t.status === "balanced" ? <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-green-500" aria-hidden="true" /> :
               <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />}
              {t.message}
            </p>
          )}

          {t.suggestions && t.suggestions.length > 0 && (
            <ol className="space-y-2">
              {t.suggestions.map((s, i) => (
                <li key={s.swapperId} className="flex flex-wrap items-center gap-3 rounded-xl bg-primary/5 ring-1 ring-inset ring-primary/25 px-4 py-3">
                  <span className="font-mono text-[11px] text-primary">{String(i + 1).padStart(2, "0")}</span>
                  <span className="font-mono text-sm text-slate-900">{s.swapperName}</span>
                  <span className="text-xs text-slate-500">{s.loadA.toFixed(1)} A</span>
                  <span className="inline-flex items-center gap-1.5"><PhaseTag p={s.from} /><ArrowRight size={14} className="text-slate-400" aria-hidden="true" /><PhaseTag p={s.to} /></span>
                  <span className="text-[11px] text-slate-500">imbalance <span className="font-mono">{s.imbalanceBeforePct.toFixed(0)}%</span> to <span className="font-mono text-green-500">{s.imbalanceAfterPct.toFixed(0)}%</span></span>
                  <button
                    onClick={() => onApply(s)}
                    disabled={!!busy || i > 0}
                    title={i > 0 ? "Apply the earlier step first; the plan is recalculated afterwards" : undefined}
                    className="ml-auto inline-flex items-center gap-1.5 text-xs font-semibold bg-primary text-white px-3.5 py-1.5 rounded-lg hover:brightness-110 transition disabled:opacity-40 cursor-pointer"
                  >
                    <Shuffle size={13} aria-hidden="true" /> {busy === s.swapperId ? "Sending…" : "Apply"}
                  </button>
                </li>
              ))}
            </ol>
          )}
          {first && t.suggestions!.length > 1 && (
            <p className="text-[11px] text-slate-400">Apply one step at a time. After each swap the page waits {t.windowMin} min for fresh averages before suggesting the next.</p>
          )}
        </div>

        <div>
          <p className="text-[10px] uppercase tracking-[0.14em] text-slate-400 font-semibold mb-2">Swappers on this transformer · {t.swappers.length}</p>
          {t.swappers.length === 0 ? (
            <p className="text-xs text-slate-500">Map swappers to {t.dtmsId} on the Phase Swappers page, or below.</p>
          ) : (
            <ul className="divide-y divide-border rounded-xl ring-1 ring-inset ring-slate-200 overflow-hidden">
              {t.swappers.map(m => (
                <li key={m.swapperId} className="flex items-center gap-3 px-3 py-2.5 text-xs">
                  <PhaseTag p={m.phase} />
                  <span className="font-mono text-slate-800">{m.name}</span>
                  <span className="font-mono text-slate-500">{m.loadA.toFixed(1)} A</span>
                  <span className={`ml-auto ${m.eligible ? "text-green-500" : "text-slate-400"}`}>
                    {m.eligible ? "available" : m.reason}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

export default function BalanceManager() {
  const later = useTimeoutCleanup();
  const [data, setData] = useState<BalanceResponse | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const load = async (signal?: AbortSignal) => {
    try {
      setData(await apiJson<BalanceResponse>("/api/iot/balance", { signal }));
      setError("");
    } catch (err) {
      if (!isAbortError(err)) setError(errorMessage(err, "Failed to load balance"));
    }
  };
  usePolling(load, 30000);

  const apply = async (s: Suggestion) => {
    if (!window.confirm(`Move ${s.swapperName} (${s.loadA.toFixed(1)} A) from ${s.from} to ${s.to}?\n\nThe consumer is disconnected for the switch delay (about 3 s) during the swap.`)) return;
    setBusy(s.swapperId);
    setError("");
    try {
      await apiJson(`/api/iot/phase-swappers/${seg(s.swapperId)}/swap`, { method: "PUT", body: { phase: s.to, source: "suggestion" } });
      setMsg(`Swap sent: ${s.swapperName} ${s.from} → ${s.to}. The device switches within a few seconds.`);
      later(() => setMsg(""), 8000);
      load();
    } catch (err) {
      setError(errorMessage(err, "Swap failed"));
    } finally {
      setBusy(null);
    }
  };

  const mapSwapper = async (swapperId: string, dtmsId: string) => {
    try {
      await apiJson(`/api/iot/phase-swappers/${seg(swapperId)}`, { method: "PUT", body: { dtmsId } });
      load();
    } catch (err) {
      setError(errorMessage(err, "Mapping failed"));
    }
  };

  const suggestCount = data?.transformers.filter(t => t.status === "suggest").length ?? 0;

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="grid sm:grid-cols-3 gap-3">
        {[
          { label: "Transformers", value: data?.transformers.length ?? "–" },
          { label: "Need balancing", value: suggestCount },
          { label: "Unmapped swappers", value: data?.unmapped.length ?? "–" },
        ].map(k => (
          <div key={k.label} className="glass rounded-xl px-4 py-3 flex items-center gap-3">
            <span className="text-xs text-slate-500">{k.label}</span>
            <span className="ml-auto text-xl font-semibold text-slate-900 font-mono">{k.value}</span>
          </div>
        ))}
      </div>

      <p className="text-xs text-slate-500 leading-relaxed max-w-3xl">
        For each transformer the console averages the DTMS phase currents and each swapper&apos;s load over the last{" "}
        {data?.settings.windowMin ?? 10} minutes, and suggests the swaps that bring R, Y and B closest together. Suggestions appear
        when imbalance is at least {data?.settings.triggerImbalancePct ?? 20} % and the heaviest and lightest phases differ by at
        least {data?.settings.triggerSpreadA ?? 15} A. Swappers that are offline, faulted, switched off or
        managed by a schedule are not moved, and load is never moved onto a phase below {data?.settings.minVoltage ?? 200} V.
        Nothing switches until you press Apply.
      </p>

      <GridAlerts />

      {error && <div role="alert" className="p-3 rounded-lg text-xs bg-red-50 ring-1 ring-inset ring-red-200 text-red-600">{error}</div>}
      {msg && <div role="status" className="p-3 rounded-lg text-xs bg-green-50 ring-1 ring-inset ring-green-200 text-green-700">{msg}</div>}

      {!data ? (
        <div className="glass rounded-2xl p-10 text-center text-xs text-slate-500" role="status">Calculating…</div>
      ) : data.transformers.length === 0 ? (
        <div className="glass rounded-2xl p-10 text-center text-sm text-slate-500">
          No DTMS registered yet. A transformer appears here once its DTMS is registered and typed as DTMS on the Devices page.
        </div>
      ) : (
        data.transformers.map(t => <TransformerCard key={t.dtmsId} t={t} onApply={apply} busy={busy} onChanged={() => load()} />)
      )}

      {data && data.unmapped.length > 0 && (
        <section className="glass rounded-2xl overflow-hidden" aria-label="Unmapped swappers">
          <div className="flex items-center gap-2 px-5 py-4 border-b hairline">
            <Link2 size={16} className="text-amber-500" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900">Swappers not mapped to a transformer</h2>
          </div>
          <ul className="divide-y divide-border">
            {data.unmapped.map(u => (
              <li key={u.swapperId} className="flex flex-wrap items-center gap-3 px-5 py-3 text-xs">
                <PhaseTag p={u.phase} />
                <span className="font-mono text-slate-800">{u.name}</span>
                {u.dtmsId && <span className="text-amber-500 inline-flex items-center gap-1"><AlertTriangle size={12} aria-hidden="true" /> mapped to unknown DTMS {u.dtmsId}</span>}
                <label className="ml-auto inline-flex items-center gap-2 text-slate-500">
                  Transformer
                  <select
                    defaultValue=""
                    onChange={e => e.target.value && mapSwapper(u.swapperId, e.target.value)}
                    aria-label={`Transformer for ${u.name}`}
                    className="font-mono rounded-md px-2 py-1 ring-1 ring-inset ring-slate-300 outline-none"
                  >
                    <option value="">choose…</option>
                    {data.transformers.map(t => <option key={t.dtmsId} value={t.dtmsId}>{t.name ? `${t.name} (${t.dtmsId})` : t.dtmsId}</option>)}
                  </select>
                </label>
              </li>
            ))}
          </ul>
        </section>
      )}

      {data && <p className="text-[11px] text-slate-400">{data.assumptions} Updated {new Date(data.generatedAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" })} IST, refreshes every 30 s.</p>}
    </div>
  );
}
