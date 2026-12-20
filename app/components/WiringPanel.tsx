"use client";

// Wiring of one DPS: which transformer phase each of its own phases (R, Y, B)
// is actually connected to. If the install crossed the lines, the DPS says
// "R" while its load is on the transformer's Y. The check compares the DPS
// with the DTMS phase currents to find out; the map can also be set by hand.
// Commands and telemetry keep the DPS's own labels; only the console's
// reading of them changes.

import { useState } from "react";
import { Check, Cable, ChevronDown, RefreshCw, Search } from "lucide-react";
import { apiJson, errorMessage, query, seg } from "../lib/api";
import { PHASE_COLORS } from "../lib/devices";
import { describeMap, isCrossed, MAIN_PHASES, type DpsNode, type MainPhase } from "../lib/topology";

type Map3 = Record<MainPhase, MainPhase>;

interface PhaseEvidence {
  minutesOn: number;
  swapEvents: number;
  pairs: number;
  scores: Record<MainPhase, number> | null;
  best: MainPhase | null;
  confidence: "high" | "medium" | "low" | "none";
  method: string | null;
  evidence: string;
}

interface WiringCheck {
  days: number;
  currentMap: Map3;
  phases: Record<MainPhase, PhaseEvidence>;
  suggestedMap: Map3 | null;
  byElimination: MainPhase | null;
  partial: Partial<Map3>;
  conflict: boolean;
  agreesWithCurrent: boolean;
  summary: string;
  data: { dtmsMinutes: number; dpsMinutes: number; swaps: number };
  notes: string[];
}

const CONFIDENCE_CLASS: Record<PhaseEvidence["confidence"], string> = {
  high: "bg-green-50 text-green-700",
  medium: "bg-amber-50 text-amber-700",
  low: "bg-red-50 text-red-700",
  none: "bg-slate-100 text-slate-500",
};

const PhaseChip = ({ p }: { p: MainPhase }) => (
  <span className="inline-flex items-center justify-center w-5 h-5 rounded text-[10px] font-bold text-white" style={{ backgroundColor: PHASE_COLORS[p] }}>{p}</span>
);

const isPermutation = (m: Map3) => new Set(MAIN_PHASES.map(p => m[p])).size === 3;

type Flash = (kind: "ok" | "error", text: string) => void;

export default function WiringPanel({ dps, flash, onChanged }: { dps: DpsNode; flash: Flash; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState(7);
  const [check, setCheck] = useState<WiringCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const [draft, setDraft] = useState<Map3 | null>(null);
  const [saving, setSaving] = useState(false);
  const crossed = isCrossed(dps.phaseMap);

  const runCheck = async () => {
    setChecking(true);
    try {
      setCheck(await apiJson<WiringCheck>(`/api/iot/dps/phase-check${query({ device_id: dps.deviceId, days })}`));
    } catch (err) {
      setCheck(null);
      flash("error", errorMessage(err, "Wiring check failed"));
    } finally {
      setChecking(false);
    }
  };

  const save = async (map: Map3) => {
    const name = dps.name || dps.deviceId;
    if (!window.confirm(
      `${name}: save the wiring map  ${describeMap(map)}?\n\n` +
      "From now on the console reads this DPS's load on those transformer phases and translates the phases you pick back to its own labels. " +
      "Check the home phase afterwards: it is a real transformer phase.",
    )) return;
    setSaving(true);
    try {
      await apiJson(`/api/iot/devices/${seg(dps.deviceId)}`, { method: "PATCH", body: { phaseMap: map } });
      flash("ok", `Wiring map of ${name} saved: ${describeMap(map)}`);
      setDraft(null);
      setCheck(null);
      onChanged();
    } catch (err) {
      flash("error", errorMessage(err, "Failed to save the wiring map"));
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (base: Partial<Map3>) => {
    const m = { ...dps.phaseMap, ...base } as Map3;
    setDraft(isPermutation(m) ? m : { ...dps.phaseMap });
  };

  const select = "text-xs border border-border rounded-lg px-2 py-1 bg-surface outline-none focus:ring-2 focus:ring-primary/20 font-mono";

  return (
    <div className="border-t border-border pt-2">
      <button onClick={() => setOpen(o => !o)} aria-expanded={open} className="w-full flex items-center gap-2 text-[11px] font-semibold text-slate-600 cursor-pointer">
        <Cable size={12} aria-hidden="true" /> Wiring
        <span className={`px-1.5 py-0.5 rounded-full text-[10px] ${crossed ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-500"}`}>
          {crossed ? `crossed: ${describeMap(dps.phaseMap)}` : "standard"}
        </span>
        <ChevronDown size={12} className={`ml-auto transition-transform ${open ? "" : "-rotate-90"}`} aria-hidden="true" />
      </button>

      {open && (
        <div className="mt-3 space-y-3 text-xs">
          <p className="text-slate-500">
            If this DPS shows the wrong phase, its lines may have been connected in a different order at the pole.
            The map says which transformer phase each of its own phases (R, Y, B) is wired to.
          </p>

          <div className="flex items-center gap-2 flex-wrap">
            <label className="flex items-center gap-1.5 text-slate-500">
              Look back
              <select value={days} onChange={e => setDays(Number(e.target.value))} className={select} aria-label="Days of history to check">
                {[1, 3, 7, 14, 30].map(d => <option key={d} value={d}>{d} day{d > 1 ? "s" : ""}</option>)}
              </select>
            </label>
            {dps.dtmsId ? (
              <button onClick={runCheck} disabled={checking} className="inline-flex items-center gap-1.5 font-bold text-white bg-primary px-2.5 py-1.5 rounded-lg cursor-pointer disabled:opacity-50">
                {checking ? <RefreshCw size={12} className="animate-spin" /> : <Search size={12} />} Check wiring
              </button>
            ) : (
              <span className="text-amber-600">Map this DPS to a DTMS to run the check; it compares the DPS with that transformer.</span>
            )}
            <button onClick={() => startEdit({})} className="font-bold text-slate-600 bg-slate-50 border border-border px-2.5 py-1.5 rounded-lg cursor-pointer">
              Set by hand
            </button>
          </div>

          {check && (
            <div className="space-y-2 rounded-lg border border-border p-3">
              <p className={`font-semibold ${check.agreesWithCurrent ? "text-green-700" : check.suggestedMap ? "text-amber-700" : "text-slate-700"}`}>{check.summary}</p>
              <table className="w-full text-[11px]">
                <thead>
                  <tr className="text-slate-500 text-left"><th className="py-1 pr-3">DPS phase</th><th className="py-1 pr-3">Wired to</th><th className="py-1 pr-3">Confidence</th><th className="py-1">Evidence</th></tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {MAIN_PHASES.map(p => {
                    const e = check.phases[p];
                    return (
                      <tr key={p} className="align-top">
                        <td className="py-1.5 pr-3"><PhaseChip p={p} /></td>
                        <td className="py-1.5 pr-3">{e.best ? <span className="inline-flex items-center gap-1">→ <PhaseChip p={e.best} /></span> : <span className="text-slate-400">unknown</span>}</td>
                        <td className="py-1.5 pr-3"><span className={`px-1.5 py-0.5 rounded font-semibold ${CONFIDENCE_CLASS[e.confidence]}`}>{e.confidence}</span></td>
                        <td className="py-1.5 text-slate-500">{e.evidence}{e.method ? ` (${e.method})` : ""}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="text-[10px] text-slate-400">
                {check.data.dpsMinutes} DPS minutes, {check.data.dtmsMinutes} DTMS minutes and {check.data.swaps} swaps in the last {check.days} day(s).
                {check.byElimination ? ` ${check.byElimination} was worked out by elimination.` : ""}
              </p>
              <div className="flex gap-2 flex-wrap">
                {check.suggestedMap && !check.agreesWithCurrent && (
                  <button onClick={() => save(check.suggestedMap!)} disabled={saving} className="inline-flex items-center gap-1.5 font-bold text-white bg-green-600 hover:bg-green-700 px-2.5 py-1.5 rounded-lg cursor-pointer disabled:opacity-50">
                    <Check size={12} /> Apply {describeMap(check.suggestedMap)}
                  </button>
                )}
                {!check.suggestedMap && Object.keys(check.partial).length > 0 && !check.conflict && (
                  <button onClick={() => startEdit(check.partial)} className="font-bold text-slate-700 bg-slate-50 border border-border px-2.5 py-1.5 rounded-lg cursor-pointer">
                    Fill in what was found, then finish by hand
                  </button>
                )}
              </div>
              <ul className="text-[10px] text-slate-400 list-disc pl-4 space-y-0.5">
                {check.notes.map(n => <li key={n}>{n}</li>)}
              </ul>
            </div>
          )}

          {draft && (
            <div className="rounded-lg border border-border p-3 space-y-2">
              <p className="font-semibold text-slate-700">Which transformer phase is each DPS phase wired to?</p>
              <div className="flex flex-wrap gap-3">
                {MAIN_PHASES.map(p => (
                  <label key={p} className="flex items-center gap-1.5">
                    <PhaseChip p={p} /> →
                    <select value={draft[p]} onChange={e => setDraft({ ...draft, [p]: e.target.value as MainPhase })} aria-label={`Transformer phase for DPS phase ${p}`} className={select}>
                      {MAIN_PHASES.map(x => <option key={x}>{x}</option>)}
                    </select>
                  </label>
                ))}
              </div>
              {!isPermutation(draft) && <p className="text-red-600">Use each transformer phase once.</p>}
              <div className="flex gap-2">
                <button onClick={() => save(draft)} disabled={saving || !isPermutation(draft)} className="font-bold text-white bg-primary px-2.5 py-1.5 rounded-lg cursor-pointer disabled:opacity-50">Save map</button>
                <button onClick={() => setDraft(null)} className="font-bold text-slate-600 px-2.5 py-1.5 rounded-lg hover:bg-slate-100 cursor-pointer">Cancel</button>
              </div>
            </div>
          )}

          <p className="text-[10px] text-slate-400">
            To test it: with a load of at least 2 A, switch this DPS to each phase in turn, wait a few minutes after each switch, then check again.
          </p>
        </div>
      )}
    </div>
  );
}
