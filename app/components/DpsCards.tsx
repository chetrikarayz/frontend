"use client";

import type { ReactNode } from "react";
import { AlertTriangle, ArrowRight, Shuffle } from "lucide-react";
import { PHASE_COLORS, type Phase } from "../lib/devices";
import { describeMap, isCrossed, type DpsNode } from "../lib/topology";
import { OnlineDot } from "./DevicePickers";

export interface DpsReading {
  timestamp: string;
  /** The phase in the DPS's own labels. */
  phase: Phase;
  /** The real transformer phase it is feeding. */
  actualPhase: Phase;
  voltage: number;
  current: number;
  power: number;
  energy: number;
  frequency: number;
  pf: number;
  fault: boolean;
  faultReason: string;
  feedback: { R: boolean; Y: boolean; B: boolean };
  meterValid: boolean;
}

export interface DpsSwap {
  at: string;
  /** Real transformer phases. */
  from: Phase;
  to: Phase;
  /** The DPS's own labels. */
  deviceFrom: Phase;
  deviceTo: Phase;
  source: string;
}

export interface DpsLive extends DpsNode {
  latest: DpsReading | null;
  lastSwap: DpsSwap | null;
}

export const SWAP_SOURCE_LABEL: Record<string, string> = {
  manual: "manual",
  schedule: "schedule",
  suggestion: "suggestion",
  bench_test: "bench test",
  device: "device",
  unknown: "unknown",
};

export function PhaseBadge({ phase, size = "md" }: { phase: Phase | null | undefined; size?: "sm" | "md" }) {
  const p = (phase || "NONE") as Phase;
  const color = PHASE_COLORS[p];
  return (
    <span
      className={`inline-flex items-center justify-center font-bold rounded-md text-white ${size === "sm" ? "text-[10px] px-1.5 py-0.5 min-w-[22px]" : "text-xs px-2 py-1 min-w-[28px]"}`}
      style={{ backgroundColor: color }}
    >
      {p === "NONE" ? "OFF" : p}
    </span>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-slate-50 rounded-md px-2 py-1.5 flex justify-between items-center gap-2">
      <dt className="text-[11px] text-slate-500 font-medium">{label}</dt>
      <dd className="text-xs font-bold text-slate-900 font-mono whitespace-nowrap">{value}</dd>
    </div>
  );
}

/** Single-phase readings of one DPS: the phase it is on and its load. */
export function DpsReadings({ reading }: { reading: DpsReading | null }) {
  if (!reading) return <p className="text-xs text-slate-400 py-3 text-center">No readings yet</p>;
  return (
    <dl className="grid grid-cols-2 gap-1.5">
      <Metric label="Voltage" value={`${reading.voltage.toFixed(1)} V`} />
      <Metric label="Current" value={`${reading.current.toFixed(2)} A`} />
      <Metric label="Power" value={`${(reading.power / 1000).toFixed(2)} kW`} />
      <Metric label="Energy" value={`${reading.energy.toFixed(2)} kWh`} />
      <Metric label="Freq" value={`${reading.frequency.toFixed(2)} Hz`} />
      <Metric label="PF" value={reading.pf.toFixed(3)} />
    </dl>
  );
}

export function LastSwap({ swap }: { swap: DpsSwap | null }) {
  if (!swap) return <span className="text-[11px] text-slate-400">No swap recorded</span>;
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 flex-wrap">
      <Shuffle size={11} aria-hidden="true" />
      <PhaseBadge phase={swap.from} size="sm" />
      <ArrowRight size={11} aria-hidden="true" />
      <PhaseBadge phase={swap.to} size="sm" />
      <span>{new Date(swap.at).toLocaleString()}</span>
      <span className="text-slate-400">({SWAP_SOURCE_LABEL[swap.source] || swap.source})</span>
    </span>
  );
}

/** Read-only DPS card for the dashboard. `actions` adds controls in the header. */
export function DpsCard({ dps, actions, children }: { dps: DpsLive; actions?: ReactNode; children?: ReactNode }) {
  // The real transformer phase, not the DPS's own label.
  const phase = dps.latest?.actualPhase ?? dps.actualPhase;
  const crossed = isCrossed(dps.phaseMap);
  const fault = dps.fault || dps.latest?.fault;
  return (
    <div className={`bg-surface border rounded-xl p-4 shadow-sm flex flex-col gap-3 ${fault ? "border-red-300" : "border-border"}`}>
      <div className="flex items-start gap-3">
        <PhaseBadge phase={phase} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-bold text-sm text-slate-900 truncate">{dps.name || dps.deviceId}</h3>
            <OnlineDot online={dps.online} />
          </div>
          <p className="text-[11px] text-slate-400 font-mono truncate">
            {dps.deviceId} · home {dps.homePhase || "—"}{dps.loadType ? ` · ${dps.loadType}` : ""}
          </p>
        </div>
        {actions}
      </div>
      {fault && (
        <p className="flex items-center gap-1.5 text-[11px] font-semibold text-red-600 bg-red-50 rounded-md px-2 py-1">
          <AlertTriangle size={12} aria-hidden="true" /> Fault{dps.latest?.faultReason ? `: ${dps.latest.faultReason}` : ""}
        </p>
      )}
      {crossed && (
        <p className="text-[11px] text-slate-500 bg-slate-50 rounded-md px-2 py-1" title="The DPS names its phases after its own terminals. This map says which transformer phase each one is wired to.">
          Wired crossed: device {describeMap(dps.phaseMap)}. Showing real phases.
        </p>
      )}
      <DpsReadings reading={dps.latest} />
      <div className="flex items-center justify-between gap-2 flex-wrap border-t border-border pt-2">
        <LastSwap swap={dps.lastSwap} />
        {dps.latest && <span className="text-[10px] text-slate-400">Reading {new Date(dps.latest.timestamp).toLocaleTimeString()}</span>}
      </div>
      {children}
    </div>
  );
}
