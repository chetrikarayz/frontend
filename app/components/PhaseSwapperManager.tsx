"use client";

// Control centre for one transformer: pick a DTMS, then control it and
// every DPS mapped to it (phase, switch delay, faults, restart, time sync,
// energy reset, logs, and OTA to a version you choose). Devices never update
// themselves; an OTA only happens when it is sent from here.

import { useState } from "react";
import { AlertTriangle, CheckCircle, Clock, Download, History, Link2, RefreshCw, RotateCcw, Timer, Trash2, Zap } from "lucide-react";
import { apiJson, errorMessage, isAbortError, query, seg } from "../lib/api";
import { usePolling, useSession, useTimeoutCleanup } from "../lib/hooks";
import { PHASES, PHASE_COLORS, type Phase } from "../lib/devices";
import { deviceLabel, isCrossed, MAIN_PHASES, useTopology, type DtmsNode } from "../lib/topology";
import { DtmsSelect, OnlineDot, PickerBar } from "./DevicePickers";
import { DpsCard, type DpsLive } from "./DpsCards";
import WiringPanel from "./WiringPanel";

type HardwareType = "DTMS" | "DPS";

interface FirmwareEntry { version: string; deviceType: HardwareType | null; channel: string; createdAt: string; changelog: string }

interface CommandRecord {
  _id: string;
  command: string;
  status: "pending" | "delivered" | "executed" | "failed" | "expired";
  params?: Record<string, unknown>;
  source?: string;
  createdBy?: string;
  result?: string;
  createdAt: string;
  executedAt?: string | null;
}

type Flash = (kind: "ok" | "error", text: string) => void;

const COMMAND_LABEL: Record<string, string> = {
  restart: "Restart",
  ota: "OTA update",
  reset_energy: "Reset energy",
  clear_logs: "Clear logs",
  sync_time: "Sync time",
  swap_phase: "Swap phase",
  clear_fault: "Clear fault",
  set_switch_delay: "Switch delay",
};

const STATUS_CLASS: Record<CommandRecord["status"], string> = {
  pending: "bg-slate-100 text-slate-600",
  delivered: "bg-blue-50 text-blue-700",
  executed: "bg-green-50 text-green-700",
  failed: "bg-red-50 text-red-700",
  expired: "bg-amber-50 text-amber-700",
};

const semverDesc = (a: string, b: string) => {
  const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pb[i] || 0) - (pa[i] || 0);
  return 0;
};

const btn = "inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed";

function CommandHistory({ deviceId, refreshKey }: { deviceId: string; refreshKey: number }) {
  const [commands, setCommands] = useState<CommandRecord[] | null>(null);
  usePolling(async (signal) => {
    try {
      const d = await apiJson<{ commands: CommandRecord[] }>(`/api/iot/devices/${seg(deviceId)}/commands${query({ limit: 10 })}`, { signal });
      setCommands(d.commands || []);
    } catch (err) {
      if (!isAbortError(err)) setCommands([]);
    }
  }, 5000, `${deviceId}|${refreshKey}`);

  if (!commands) return <p className="text-[11px] text-slate-400">Loading commands…</p>;
  if (!commands.length) return <p className="text-[11px] text-slate-400">No commands sent yet.</p>;
  return (
    <ul className="divide-y divide-border text-[11px]">
      {commands.map(c => (
        <li key={c._id} className="py-1.5 flex items-center gap-2 flex-wrap">
          <span className={`px-1.5 py-0.5 rounded font-semibold ${STATUS_CLASS[c.status]}`}>{c.status}</span>
          <span className="font-semibold text-slate-700">{COMMAND_LABEL[c.command] || c.command}</span>
          {c.command === "swap_phase" && typeof c.params?.phase === "string" && <span className="font-mono">→ {c.params.phase}</span>}
          {c.command === "ota" && typeof c.params?.version === "string" && <span className="font-mono">v{c.params.version}</span>}
          {c.command === "set_switch_delay" && typeof c.params?.delay_ms === "number" && <span className="font-mono">{c.params.delay_ms} ms</span>}
          <span className="text-slate-400">{c.source && c.source !== "manual" ? `${c.source} · ` : ""}{c.createdBy || ""}</span>
          <span className="text-slate-400 ml-auto">{new Date(c.createdAt).toLocaleString()}</span>
          {c.result && <span className="w-full text-slate-500 truncate" title={c.result}>{c.result}</span>}
        </li>
      ))}
    </ul>
  );
}

/** Restart, time sync, energy reset, log clear and OTA for any device. */
function DeviceActions({ deviceId, deviceType, firmwareVersion, firmwares, online, flash, onSent }: {
  deviceId: string;
  deviceType: HardwareType;
  firmwareVersion: string;
  firmwares: FirmwareEntry[];
  online: boolean;
  flash: Flash;
  onSent: () => void;
}) {
  const [otaVersion, setOtaVersion] = useState("");
  const [busy, setBusy] = useState(false);
  const versions = firmwares.filter(f => f.deviceType === deviceType).sort((a, b) => semverDesc(a.version, b.version));

  const send = async (command: string, params: Record<string, unknown>, confirmText: string) => {
    if (!window.confirm(confirmText)) return;
    setBusy(true);
    try {
      await apiJson(`/api/iot/devices/${seg(deviceId)}/command`, { method: "POST", body: { command, params } });
      flash("ok", `${COMMAND_LABEL[command]} queued for ${deviceId}. The device picks it up on its next poll.`);
      onSent();
    } catch (err) {
      flash("error", errorMessage(err, `Failed to send ${COMMAND_LABEL[command]}`));
    } finally {
      setBusy(false);
    }
  };

  const offline = online ? "" : "\n\nThe device is offline; the command waits until it reconnects.";

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <button disabled={busy} onClick={() => send("restart", {}, `Restart ${deviceId}? It is offline for about a minute.${offline}`)} className={`${btn} bg-slate-100 text-slate-800 hover:bg-slate-200`}>
        <RotateCcw size={12} /> Restart
      </button>
      <button disabled={busy} onClick={() => send("sync_time", {}, `Sync the clock on ${deviceId}?${offline}`)} className={`${btn} bg-slate-100 text-slate-800 hover:bg-slate-200`}>
        <Clock size={12} /> Sync time
      </button>
      <button disabled={busy} onClick={() => send("reset_energy", {}, `Reset the energy counter on ${deviceId}? This cannot be undone.${offline}`)} className={`${btn} bg-slate-100 text-slate-800 hover:bg-slate-200`}>
        <Zap size={12} /> Reset energy
      </button>
      <button disabled={busy} onClick={() => send("clear_logs", {}, `Clear the logs stored on ${deviceId}?${offline}`)} className={`${btn} bg-slate-100 text-slate-800 hover:bg-slate-200`}>
        <Trash2 size={12} /> Clear logs
      </button>
      <span className="inline-flex items-center gap-1">
        <select
          value={otaVersion}
          onChange={e => setOtaVersion(e.target.value)}
          aria-label={`Firmware version for ${deviceId}`}
          className="text-xs border border-border rounded-lg px-2 py-1.5 outline-none focus:ring-2 focus:ring-amber-200 font-mono max-w-[160px]"
        >
          <option value="">{versions.length ? `OTA (now v${firmwareVersion || "?"})` : `No ${deviceType} firmware`}</option>
          {versions.map(f => (
            <option key={f.version} value={f.version} disabled={f.version === firmwareVersion}>
              v{f.version} ({f.channel}){f.version === firmwareVersion ? " installed" : ""}
            </option>
          ))}
        </select>
        <button
          disabled={busy || !otaVersion}
          onClick={() => send("ota", { version: otaVersion }, `Install ${deviceType} firmware v${otaVersion} on ${deviceId} (now v${firmwareVersion || "?"})?\n\nThe device downloads it, verifies it and reboots.${offline}`)}
          className={`${btn} bg-amber-500 text-white hover:bg-amber-600`}
        >
          <Download size={12} /> Send OTA
        </button>
      </span>
    </div>
  );
}

interface DtmsPhase { voltage: number; current: number; power: number; energy: number; frequency: number; pf: number }
interface DtmsLatest {
  timestamp: string;
  phases: Record<"R" | "Y" | "B", DtmsPhase>;
  neutralCurrent: number;
  neutralEstimated?: boolean;
}

/** Live readings of the selected DTMS, so the swappers can be controlled without leaving this page. */
function DtmsReadings({ deviceId }: { deviceId: string }) {
  const [latest, setLatest] = useState<DtmsLatest | null>(null);
  const [now, setNow] = useState(0);
  usePolling(async (signal) => {
    try {
      const d = await apiJson<Partial<DtmsLatest>>(`/api/iot/latest${query({ device_id: deviceId })}`, { signal });
      setLatest(d.phases ? (d as DtmsLatest) : null);
    } catch (err) {
      if (!isAbortError(err)) setLatest(null);
    }
    setNow(Date.now());
  }, 3000, deviceId);

  if (!latest) return <p className="text-xs text-slate-400 py-2">Waiting for DTMS readings…</p>;
  const ageS = now ? Math.max(0, Math.round((now - new Date(latest.timestamp).getTime()) / 1000)) : null;
  const avg = (latest.phases.R.current + latest.phases.Y.current + latest.phases.B.current) / 3;
  const ratio = avg > 0.5 ? latest.neutralCurrent / avg : 0;
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {(["R", "Y", "B"] as const).map(p => {
          const d = latest.phases[p];
          return (
            <div key={p} className="bg-slate-50 rounded-lg p-3">
              <div className="flex items-center gap-2 mb-1.5">
                <span className="w-6 h-6 rounded-md text-[11px] font-bold text-white flex items-center justify-center" style={{ backgroundColor: PHASE_COLORS[p] }}>{p}</span>
                <span className="font-mono font-bold text-slate-900 text-sm">{d.current.toFixed(2)} A</span>
              </div>
              <p className="text-[11px] text-slate-500 font-mono">{d.voltage.toFixed(1)} V · {(d.power / 1000).toFixed(2)} kW</p>
              <p className="text-[11px] text-slate-400 font-mono">{d.frequency.toFixed(2)} Hz · PF {d.pf.toFixed(2)}</p>
            </div>
          );
        })}
        <div className="bg-slate-50 rounded-lg p-3">
          <div className="flex items-center gap-2 mb-1.5">
            <span className="w-6 h-6 rounded-md text-[11px] font-bold bg-slate-300 text-slate-900 flex items-center justify-center">N</span>
            <span className="font-mono font-bold text-slate-900 text-sm">{latest.neutralCurrent.toFixed(2)} A</span>
            {latest.neutralEstimated && <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-amber-50 text-amber-600 ring-1 ring-inset ring-amber-200" title="Neutral meter not answering; calculated from the phases">est.</span>}
          </div>
          <p className="text-[11px] text-slate-500">{ratio < 0.1 ? "Well balanced" : ratio < 0.25 ? "Moderate imbalance" : "Significant imbalance"}</p>
          <p className="text-[11px] text-slate-400">{ageS === null ? "" : ageS < 5 ? "Updated just now" : `Updated ${ageS}s ago`}</p>
        </div>
      </div>
    </div>
  );
}

function DtmsPanel({ dtms, firmwares, flash }: { dtms: DtmsNode; firmwares: FirmwareEntry[]; flash: Flash }) {
  const [showHistory, setShowHistory] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  return (
    <div className="bg-surface border border-border rounded-xl shadow-sm p-4 md:p-5 space-y-3">
      <div className="flex items-start gap-3 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="font-bold text-sm text-slate-900">{deviceLabel(dtms)}</h2>
            <OnlineDot online={dtms.online} />
          </div>
          <p className="text-[11px] text-slate-400">
            DTMS · firmware v{dtms.firmwareVersion || "?"}{dtms.ratedKva ? ` · ${dtms.ratedKva} kVA` : ""}{dtms.location ? ` · ${dtms.location}` : ""}
          </p>
        </div>
        <button onClick={() => setShowHistory(v => !v)} aria-expanded={showHistory} className={`${btn} ml-auto text-slate-500 hover:bg-slate-100`}>
          <History size={12} /> Commands
        </button>
      </div>
      <DtmsReadings deviceId={dtms.deviceId} />
      <DeviceActions
        deviceId={dtms.deviceId}
        deviceType="DTMS"
        firmwareVersion={dtms.firmwareVersion}
        firmwares={firmwares}
        online={dtms.online}
        flash={flash}
        onSent={() => setRefreshKey(k => k + 1)}
      />
      {showHistory && <div className="border-t border-border pt-2"><CommandHistory deviceId={dtms.deviceId} refreshKey={refreshKey} /></div>}
    </div>
  );
}

function DpsControl({ dps, firmwares, flash, onChanged, mapTo }: { dps: DpsLive; firmwares: FirmwareEntry[]; flash: Flash; onChanged: () => void; mapTo?: DtmsNode[] }) {
  const [busy, setBusy] = useState(false);
  const [mapTarget, setMapTarget] = useState("");
  const [delay, setDelay] = useState<number | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  // Real transformer phase. The buttons below are real phases too; the server
  // translates them to the DPS's own labels (phaseBasis: "actual").
  const phase = dps.latest?.actualPhase ?? dps.actualPhase;
  const fault = dps.fault || dps.latest?.fault;
  const canControl = !!dps.swapperId;

  const run = async (action: () => Promise<{ message?: string }>, ok: string, fail: string) => {
    setBusy(true);
    try {
      const d = await action();
      flash("ok", d.message || ok);
      setRefreshKey(k => k + 1);
      onChanged();
    } catch (err) {
      flash("error", errorMessage(err, fail));
    } finally {
      setBusy(false);
    }
  };

  const swap = (target: Phase) => {
    const own = (real: Phase) => MAIN_PHASES.find(p => dps.phaseMap[p] === real) ?? real;
    const labels = isCrossed(dps.phaseMap) && target !== "NONE" && phase !== "NONE" ? ` (the DPS's own labels: ${own(phase)} → ${own(target)})` : "";
    const what = target === "NONE" ? "turn ALL phases OFF" : `move the load from ${phase} to ${target}-phase${labels}`;
    if (!window.confirm(`${dps.name || dps.deviceId}: ${what}?\n\nThe load is disconnected for ${dps.switchDelay} ms during the switch.${dps.online ? "" : "\n\nThe device is offline; the swap waits until it reconnects."}`)) return;
    run(() => apiJson(`/api/iot/phase-swappers/${seg(dps.swapperId!)}/swap`, { method: "PUT", body: { phase: target, phaseBasis: "actual" } }), "Swap queued", "Swap failed");
  };

  return (
    <DpsCard
      dps={dps}
      actions={
        <button onClick={() => setShowHistory(v => !v)} aria-expanded={showHistory} className={`${btn} text-slate-500 hover:bg-slate-100`} title="Command history">
          <History size={12} />
        </button>
      }
    >
      {mapTo && (
        <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-slate-500 border-t border-border pt-2">
          <Link2 size={12} aria-hidden="true" /> Map to DTMS
          <select
            value={mapTarget}
            onChange={e => setMapTarget(e.target.value)}
            aria-label={`DTMS for ${dps.name || dps.deviceId}`}
            className="text-xs border border-border rounded-lg px-2 py-1 bg-surface outline-none focus:ring-2 focus:ring-primary/20 font-mono max-w-[200px]"
          >
            <option value="">Choose…</option>
            {mapTo.map(d => <option key={d.deviceId} value={d.deviceId}>{deviceLabel(d)}</option>)}
          </select>
          <button
            disabled={busy || !mapTarget}
            onClick={() => run(() => apiJson(`/api/iot/devices/${seg(dps.deviceId)}`, { method: "PATCH", body: { dtmsId: mapTarget } }), `${dps.name || dps.deviceId} mapped to ${mapTarget}`, "Mapping failed")}
            className={`${btn} bg-primary text-white hover:bg-primary/90`}
          >
            Map
          </button>
          <span className="text-slate-400">Analytics, suggestions and the optimizer need a mapping.</span>
        </div>
      )}
      {!canControl ? (
        <p className="text-[11px] text-amber-600">This DPS has no phase-swapper record. Edit it in Devices to create one.</p>
      ) : (
        <div className="space-y-2 border-t border-border pt-3">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] font-semibold text-slate-500 mr-1">Phase</span>
            {PHASES.map(p => (
              <button
                key={p}
                disabled={busy || p === phase || !!fault}
                onClick={() => swap(p)}
                aria-pressed={p === phase}
                className={`${btn} border ${p === phase ? "text-white disabled:opacity-100 disabled:cursor-default" : "bg-surface hover:bg-slate-50"}`}
                style={p === phase ? { backgroundColor: PHASE_COLORS[p], borderColor: PHASE_COLORS[p] } : { borderColor: PHASE_COLORS[p], color: PHASE_COLORS[p] }}
              >
                {p === "NONE" ? "OFF" : p}
              </button>
            ))}
            {fault && (
              <button
                disabled={busy}
                onClick={() => run(() => apiJson(`/api/iot/phase-swappers/${seg(dps.swapperId!)}/clear-fault`, { method: "POST" }), "Clear-fault sent; the device verifies its contactors", "Clear fault failed")}
                className={`${btn} bg-red-500 text-white hover:bg-red-600 ml-auto`}
              >
                <AlertTriangle size={12} /> Clear fault
              </button>
            )}
          </div>
          <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-slate-500">
            <Timer size={12} aria-hidden="true" />
            {delay === null ? (
              <button className="cursor-pointer hover:text-slate-800" onClick={() => setDelay(dps.switchDelay)}>
                Switch delay {dps.switchDelay} ms (edit)
              </button>
            ) : (
              <>
                <input
                  type="number" min={500} max={30000} step={100} value={delay}
                  aria-label="Switch delay in milliseconds"
                  onChange={e => setDelay(Number(e.target.value))}
                  className="w-20 text-xs border border-border rounded px-1.5 py-0.5 outline-none focus:ring-2 focus:ring-amber-200"
                />
                <span>ms</span>
                <button
                  disabled={busy || delay < 500 || delay > 30000}
                  onClick={() => { const v = delay; setDelay(null); run(() => apiJson(`/api/iot/phase-swappers/${seg(dps.swapperId!)}/switch-delay`, { method: "PUT", body: { delay_ms: v } }), "Switch delay updated", "Failed to update switch delay"); }}
                  className={`${btn} bg-amber-500 text-white hover:bg-amber-600 !py-0.5`}
                >
                  Save
                </button>
                <button onClick={() => setDelay(null)} className="cursor-pointer hover:text-slate-800">Cancel</button>
              </>
            )}
          </div>
          <WiringPanel dps={dps} flash={flash} onChanged={onChanged} />
          <DeviceActions
            deviceId={dps.deviceId}
            deviceType="DPS"
            firmwareVersion={dps.firmwareVersion}
            firmwares={firmwares}
            online={dps.online}
            flash={flash}
            onSent={() => setRefreshKey(k => k + 1)}
          />
        </div>
      )}
      {showHistory && <div className="border-t border-border pt-2"><CommandHistory deviceId={dps.deviceId} refreshKey={refreshKey} /></div>}
    </DpsCard>
  );
}

const UNMAPPED = "__unmapped__";

export default function PhaseSwapperManager() {
  const session = useSession();
  const ready = !!session;
  const later = useTimeoutCleanup();
  const topo = useTopology(ready, 15000);
  const [dpsLive, setDpsLive] = useState<DpsLive[]>([]);
  const [firmwares, setFirmwares] = useState<FirmwareEntry[]>([]);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [liveTick, setLiveTick] = useState(0);
  const dtmsId = topo.selectedId;
  const [showUnmapped, setShowUnmapped] = useState(false);
  const unmappedList = topo.topology?.unmapped ?? [];
  // The unmapped view is chosen from the dropdown, or shown when there is no DTMS at all.
  const unmappedView = unmappedList.length > 0 && (showUnmapped || !topo.selected);

  const flash: Flash = (kind, text) => {
    setNotice({ kind, text });
    later(() => setNotice(n => (n?.text === text ? null : n)), 6000);
  };

  usePolling(async (signal) => {
    if (!unmappedView && !dtmsId) return;
    try {
      const d = await apiJson<{ devices: DpsLive[] }>(`/api/iot/dps/live${query(unmappedView ? { unmapped: "true" } : { dtmsId })}`, { signal });
      setDpsLive(d.devices || []);
    } catch (err) {
      if (!isAbortError(err)) flash("error", errorMessage(err, "Failed to load phase swappers"));
    }
  }, ready ? 3000 : null, `${unmappedView ? "unmapped" : dtmsId}|${liveTick}`);

  usePolling(async (signal) => {
    const d = await apiJson<{ firmwares?: FirmwareEntry[] }>("/api/iot/firmware/versions", { signal });
    setFirmwares(d.firmwares || []);
  }, ready ? 60000 : null);

  const unmapped = unmappedList.length;
  const afterChange = () => { topo.reload(); setLiveTick(t => t + 1); };

  return (
    <div className="space-y-4 md:space-y-6">
      <PickerBar right={
        <button onClick={() => { topo.reload(); setLiveTick(t => t + 1); }} className="flex items-center gap-1.5 font-bold text-slate-600 bg-slate-50 border border-border px-3 py-1.5 rounded-lg hover:bg-slate-100 cursor-pointer">
          <RefreshCw size={14} /> Refresh
        </button>
      }>
        <DtmsSelect
          id="swapper-dtms"
          dtms={topo.topology?.dtms || []}
          value={unmappedView ? UNMAPPED : dtmsId}
          extra={unmapped > 0 ? [{ value: UNMAPPED, label: `Unmapped DPS (${unmapped})` }] : []}
          onChange={id => {
            setDpsLive([]);
            if (id === UNMAPPED) { setShowUnmapped(true); return; }
            setShowUnmapped(false);
            topo.select(id);
          }}
        />
      </PickerBar>

      {notice && (
        <div role={notice.kind === "error" ? "alert" : "status"} className={`p-3 rounded-lg text-xs border flex items-center gap-2 ${notice.kind === "error" ? "bg-red-50 border-red-200 text-red-600" : "bg-green-50 border-green-200 text-green-700"}`}>
          {notice.kind === "error" ? <AlertTriangle size={14} /> : <CheckCircle size={14} />} {notice.text}
        </div>
      )}
      {topo.error && <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-600">{topo.error}</div>}

      {unmappedView && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-xs text-amber-800">
          These DPS units are not mapped to a DTMS. You can control them here (phase, OTA, restart, logs). Map each one to its transformer to get its readings next to the DTMS, analytics, suggestions and the optimizer.
        </div>
      )}

      {!unmappedView && topo.selected && <DtmsPanel dtms={topo.selected} firmwares={firmwares} flash={flash} />}

      {topo.topology && !topo.selected && !unmappedView && (
        <div className="bg-surface border border-border rounded-xl p-8 text-center text-xs text-slate-400">No DTMS is registered. Add one in Devices.</div>
      )}

      {(unmappedView || topo.selected) && (
        dpsLive.length === 0 ? (
          <div className="bg-surface border border-border rounded-xl p-8 text-center text-xs text-slate-400">
            No DPS is mapped to this DTMS. Create or map one in Devices.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 md:gap-6">
            {dpsLive.map(d => (
              <DpsControl key={d.deviceId} dps={d} firmwares={firmwares} flash={flash} onChanged={afterChange} mapTo={unmappedView ? topo.topology?.dtms : undefined} />
            ))}
          </div>
        )
      )}

      {unmapped > 0 && !unmappedView && (
        <p className="text-xs text-amber-600">
          {unmapped} DPS {unmapped === 1 ? "unit is" : "units are"} not mapped to any DTMS. Choose &quot;Unmapped DPS&quot; in the dropdown to control {unmapped === 1 ? "it" : "them"}.
        </p>
      )}
    </div>
  );
}
