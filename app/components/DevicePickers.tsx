"use client";

import type { ReactNode } from "react";
import { deviceLabel, type DpsNode, type DtmsNode } from "../lib/topology";

const SELECT_CLASS =
  "text-xs md:text-sm font-bold bg-slate-50 border border-border px-2 md:px-3 py-1.5 rounded-lg text-slate-900 cursor-pointer outline-none hover:bg-slate-100 transition-colors focus:ring-2 focus:ring-primary/20 focus:border-primary font-mono max-w-full";

export function OnlineDot({ online, label = true }: { online: boolean; label?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${online ? "text-green-600" : "text-slate-400"}`}>
      <span className={`w-2 h-2 rounded-full ${online ? "bg-green-500 animate-pulse-soft" : "bg-slate-300"}`} aria-hidden="true" />
      {label && (online ? "Online" : "Offline")}
    </span>
  );
}

/** DTMS dropdown. Online units are listed first and marked. */
export function DtmsSelect({ id, dtms, value, onChange, extra = [] }: {
  id: string;
  dtms: DtmsNode[];
  value: string;
  onChange: (deviceId: string) => void;
  /** Extra options after the DTMS list, e.g. "Unmapped DPS". */
  extra?: { value: string; label: string }[];
}) {
  return (
    <div className="flex items-center gap-2 min-w-0">
      <label htmlFor={id} className="text-xs font-bold text-slate-500 uppercase tracking-wider shrink-0">DTMS</label>
      <select id={id} value={value} onChange={e => onChange(e.target.value)} className={SELECT_CLASS}>
        {dtms.length === 0 && extra.length === 0 && <option value="">No DTMS registered</option>}
        {dtms.map(d => (
          <option key={d.deviceId} value={d.deviceId}>
            {d.online ? "● " : "○ "}{deviceLabel(d)}{d.online ? "" : " (offline)"}
          </option>
        ))}
        {extra.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

/** DPS dropdown for the DPS units mapped to one DTMS. */
export function DpsSelect({ id, dps, value, onChange, includeNone, noneLabel = "DTMS telemetry" }: {
  id: string;
  dps: DpsNode[];
  value: string;
  onChange: (deviceId: string) => void;
  /** Adds a first option with value "" (e.g. the DTMS itself). */
  includeNone?: boolean;
  noneLabel?: string;
}) {
  return (
    <div className="flex items-center gap-2 min-w-0">
      <label htmlFor={id} className="text-xs font-bold text-slate-500 uppercase tracking-wider shrink-0">DPS</label>
      <select id={id} value={value} onChange={e => onChange(e.target.value)} className={SELECT_CLASS}>
        {includeNone && <option value="">{noneLabel}</option>}
        {!includeNone && dps.length === 0 && <option value="">No DPS mapped</option>}
        {dps.map(d => (
          <option key={d.deviceId} value={d.deviceId}>
            {d.online ? "● " : "○ "}{deviceLabel(d)}{d.online ? "" : " (offline)"}
          </option>
        ))}
      </select>
    </div>
  );
}

/** The device selector bar shared by the monitoring and control pages. */
export function PickerBar({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="bg-surface border border-border rounded-xl px-4 md:px-5 py-3 shadow-sm flex flex-wrap items-center gap-3 print:hidden">
      {children}
      {right && <div className="ml-auto flex items-center gap-3 flex-wrap text-xs">{right}</div>}
    </div>
  );
}
