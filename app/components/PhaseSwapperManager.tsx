"use client";

import { useState } from "react";
import { Shuffle, Plus, Trash2, AlertTriangle, CheckCircle, XCircle, Activity, Zap, Wifi, WifiOff, Bolt } from "lucide-react";
import { apiJson, errorMessage, isAbortError, query, seg } from "../lib/api";
import { usePolling, useTimeoutCleanup } from "../lib/hooks";
import { PHASES, PHASE_COLORS, type Phase } from "../lib/devices";

// Live readings refresh every 3 s. They were fetched every 100 ms per
// swapper (10 requests a second per device, per open tab), and the swapper
// list refresh tore that interval down and rebuilt it every 5 s.
const LIVE_INTERVAL_MS = 3000;
const LIST_INTERVAL_MS = 10000;
const ONLINE_WINDOW_MS = 60000;

interface PhaseSwapper {
  _id: string;
  name: string;
  currentPhase: Phase;
  loadType: string;
  status: "active" | "inactive" | "fault";
  lastSwappedAt: string | null;
  switchDelay?: number;
  dtmsId?: string | null;
}

interface DtmsOption { deviceId: string; name?: string }

interface PhaseData {
  voltage: number; current: number; power: number; energy: number; frequency: number; pf: number;
}

interface LiveData {
  timestamp: string;
  device_id: string;
  phases: Record<string, PhaseData>;
  neutralCurrent: number;
  current_phase?: Phase;
}

const phaseColors = PHASE_COLORS;

/** The hardware id the backend stores readings under (the name without "SW"). */
const hardwareId = (name: string) => (name.startsWith("SW") ? name.slice(2) : name);

function SwapperCard({ swapper, live, now, dtmsList, onMap, onSwap, onDelete, onClearFault, onSetDelay }: {
  swapper: PhaseSwapper;
  live?: LiveData;
  now: number;
  dtmsList: DtmsOption[];
  onMap: (id: string, dtmsId: string | null) => void;
  onSwap: (id: string, phase: Phase) => void;
  onDelete: (id: string) => void;
  onClearFault: (id: string) => void;
  onSetDelay: (id: string, delay_ms: number) => void;
}) {
  const [swapOpen, setSwapOpen] = useState(false);
  const [targetPhase, setTargetPhase] = useState<Phase>(swapper.currentPhase);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [delayOpen, setDelayOpen] = useState(false);
  const [newDelay, setNewDelay] = useState(swapper.switchDelay ?? 3000);

  const activePhase = live?.current_phase ?? swapper.currentPhase;
  // `now` comes from the parent's poll, so the online badge updates even when
  // no new reading arrives (Date.now() during render never re-evaluated).
  const isOnline = !!live && now - new Date(live.timestamp).getTime() < ONLINE_WINDOW_MS;
  const phaseData = live?.phases?.[activePhase];

  return (
    <div className="bg-surface border border-border rounded-xl shadow-sm overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3 border-b border-border">
        <div className="flex items-center gap-3">
          <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${isOnline ? 'bg-green-50' : 'bg-slate-50'}`}>
            {isOnline ? <Activity size={16} className="text-green-600" /> : <WifiOff size={16} className="text-slate-400" />}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-900">{swapper.name}</span>
              <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full ${isOnline ? 'bg-green-50 text-green-700' : 'bg-slate-100 text-slate-500'}`}>
                {isOnline ? <Wifi size={10} /> : <WifiOff size={10} />}
                {isOnline ? 'Online' : 'Offline'}
              </span>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-slate-400">
              <label className="inline-flex items-center gap-1">
                <span>Transformer</span>
                <select
                  value={swapper.dtmsId || ""}
                  onChange={e => onMap(swapper._id, e.target.value || null)}
                  aria-label={`Transformer (DTMS) for ${swapper.name}`}
                  className={`font-mono text-[11px] rounded px-1 py-0.5 ring-1 ring-inset outline-none ${swapper.dtmsId ? "ring-slate-300" : "ring-amber-300 text-amber-600"}`}
                >
                  <option value="">not mapped</option>
                  {dtmsList.map(d => <option key={d.deviceId} value={d.deviceId}>{d.name ? `${d.name} (${d.deviceId})` : d.deviceId}</option>)}
                </select>
              </label>
              <span>·</span>
              <span>{swapper.loadType}</span>
              <span>·</span>
              <span className="inline-flex items-center gap-1">
                {swapper.status === "active" ? <CheckCircle size={12} className="text-green-500" /> :
                 swapper.status === "fault" ? <AlertTriangle size={12} className="text-red-500" /> :
                 <XCircle size={12} className="text-slate-400" />}
                <span className="capitalize">{swapper.status}</span>
              </span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {swapper.status === "fault" ? (
            <button
              onClick={() => onClearFault(swapper._id)}
              className="flex items-center gap-1.5 text-xs font-bold bg-red-500 text-white px-3 py-1.5 rounded-lg hover:bg-red-600 transition-colors cursor-pointer"
            >
              <AlertTriangle size={12} /> Clear Fault
            </button>
          ) : swapOpen ? (
            <div className="flex items-center gap-1.5">
              <select
                value={targetPhase}
                onChange={e => setTargetPhase(e.target.value as Phase)}
                aria-label={`Target phase for ${swapper.name}`}
                className="text-xs border border-border rounded-lg px-2 py-1.5 outline-none focus:ring-2 focus:ring-amber-200"
                autoFocus
              >
                <option value="R">R</option>
                <option value="Y">Y</option>
                <option value="B">B</option>
                <option value="NONE">NONE (All OFF)</option>
              </select>
              <button
                onClick={() => {
                  // This switches real contactors: the load is dropped for the
                  // switch delay and reconnected on another phase.
                  const what = targetPhase === "NONE" ? "turn ALL phases OFF" : `move the load to ${targetPhase}-phase`;
                  if (window.confirm(`${swapper.name}: ${what}?\n\nThe load is disconnected for ${swapper.switchDelay ?? 3000} ms during the switch.`)) {
                    onSwap(swapper._id, targetPhase);
                    setSwapOpen(false);
                  }
                }}
                disabled={targetPhase === activePhase}
                className="text-xs font-bold bg-amber-500 text-white px-2.5 py-1.5 rounded-lg hover:bg-amber-600 transition-colors cursor-pointer disabled:opacity-50"
              >
                Confirm
              </button>
              <button
                onClick={() => setSwapOpen(false)}
                className="text-xs text-slate-500 hover:text-slate-700 px-1.5 py-1 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          ) : confirmDelete ? (
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-red-600 font-medium">Delete this registration?</span>
              <button
                onClick={() => { onDelete(swapper._id); setConfirmDelete(false); }}
                className="text-xs font-bold bg-red-600 text-white px-2.5 py-1.5 rounded-lg hover:bg-red-700 transition-colors cursor-pointer"
              >
                Delete
              </button>
              <button
                onClick={() => setConfirmDelete(false)}
                className="text-xs text-slate-500 hover:text-slate-700 px-1.5 py-1 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          ) : (
            <>
              <button
                onClick={() => { setSwapOpen(true); setTargetPhase(activePhase); }}
                className="flex items-center gap-1.5 text-xs font-bold text-amber-600 hover:bg-amber-50 px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
              >
                <Shuffle size={12} /> Swap Phase
              </button>
              <button
                onClick={() => setConfirmDelete(true)}
                className="text-red-400 hover:text-red-600 hover:bg-red-50 p-1.5 rounded-lg transition-colors cursor-pointer"
                title="Delete"
                aria-label={`Delete ${swapper.name}`}
              >
                <Trash2 size={14} />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Fault Banner */}
      {swapper.status === "fault" && (
        <div className="bg-red-50 border-b border-red-200 px-5 py-2 flex items-center gap-2">
          <AlertTriangle size={14} className="text-red-500 shrink-0" />
          <span className="text-xs font-semibold text-red-700">
            Fault detected — interlock failure or contactor error. Clear the fault to resume normal operation.
          </span>
        </div>
      )}

      {/* Body */}
      <div className="p-4">
        {/* Phase Indicator */}
        <div className="flex items-center gap-3 mb-4">
          <span className="text-xs font-medium text-slate-500">Active Phase:</span>
          <div className="flex gap-2">
            {PHASES.map(p => (
              <div
                key={p}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all duration-300 ${
                  p === activePhase
                    ? "shadow-sm border-2"
                    : "border border-slate-200 text-slate-400 opacity-50"
                }`}
                style={{
                  borderColor: p === activePhase ? phaseColors[p] : undefined,
                  backgroundColor: p === activePhase ? `${phaseColors[p]}12` : undefined,
                  color: p === activePhase ? phaseColors[p] : undefined,
                }}
              >
                <Bolt size={14} fill={p === activePhase ? phaseColors[p] : "none"} />
                {p}
              </div>
            ))}
          </div>
        </div>

        {/* Live Data — single PZEM readout */}
        <div className="bg-slate-50 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-3">
            <Zap size={14} className="text-primary" />
            <span className="text-xs font-bold text-slate-700">Live Load Readings</span>
            {isOnline && live && (
              <span className="text-[10px] text-slate-400 ml-auto">
                Updated {new Date(live.timestamp).toLocaleTimeString()}
              </span>
            )}
          </div>
          {phaseData ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
              <Metric label="Voltage" value={`${phaseData.voltage.toFixed(1)}V`} />
              <Metric label="Current" value={`${phaseData.current.toFixed(2)}A`} />
              <Metric label="Power" value={`${phaseData.power.toFixed(1)}W`} />
              <Metric label="Energy" value={`${phaseData.energy.toFixed(1)}kWh`} />
              <Metric label="Frequency" value={`${phaseData.frequency.toFixed(1)}Hz`} />
              <Metric label="Power Factor" value={phaseData.pf.toFixed(3)} />
            </div>
          ) : (
            <div className="text-xs text-slate-400 py-2 text-center">
              {isOnline ? "Waiting for data..." : "Device offline — no data"}
            </div>
          )}
        </div>

        {/* Footer */}
        {isOnline && (
          <div className="mt-3 flex items-center gap-4 text-[11px] text-slate-400 border-t border-border pt-3">
            {swapper.lastSwappedAt && (
              <span className="flex items-center gap-1">
                <Shuffle size={11} /> Last swap: {new Date(swapper.lastSwappedAt).toLocaleString()}
              </span>
            )}
            {delayOpen ? (
              <span className="flex items-center gap-1.5 ml-auto">
                <span className="text-slate-400">Delay:</span>
                <input
                  type="number"
                  aria-label="Switch delay in milliseconds"
                  min={500}
                  max={30000}
                  step={100}
                  value={newDelay}
                  onChange={e => setNewDelay(Number(e.target.value))}
                  className="w-20 text-xs border border-border rounded px-1.5 py-0.5 outline-none focus:ring-2 focus:ring-amber-200"
                />
                <span className="text-slate-400">ms</span>
                <button
                  onClick={() => { onSetDelay(swapper._id, newDelay); setDelayOpen(false); }}
                  className="text-xs font-bold bg-amber-500 text-white px-2 py-0.5 rounded hover:bg-amber-600 transition-colors cursor-pointer"
                >
                  Save
                </button>
                <button
                  onClick={() => setDelayOpen(false)}
                  className="text-xs text-slate-500 hover:text-slate-700 px-1 cursor-pointer"
                >
                  Cancel
                </button>
              </span>
            ) : (
              <button
                type="button"
                className="flex items-center gap-1 ml-auto cursor-pointer hover:text-slate-600"
                onClick={() => { setNewDelay(swapper.switchDelay ?? 3000); setDelayOpen(true); }}
              >
                <Activity size={11} aria-hidden="true" /> Switch delay: {swapper.switchDelay ?? 3000}ms (edit)
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-surface rounded-lg px-3 py-2 border border-border">
      <div className="text-[10px] text-slate-400 font-medium uppercase tracking-wider">{label}</div>
      <div className="text-sm font-bold text-slate-800 mt-0.5">{value}</div>
    </div>
  );
}

export default function PhaseSwapperManager() {
  const later = useTimeoutCleanup();
  const [swappers, setSwappers] = useState<PhaseSwapper[]>([]);
  const [liveData, setLiveData] = useState<Record<string, LiveData>>({});
  const [now, setNow] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [swapMsg, setSwapMsg] = useState("");
  const [showRegister, setShowRegister] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhase, setNewPhase] = useState<Phase>("R");
  const [newLoadType, setNewLoadType] = useState("");
  const [newDtms, setNewDtms] = useState("");
  const [registering, setRegistering] = useState(false);
  const [dtmsList, setDtmsList] = useState<DtmsOption[]>([]);

  const flash = (msg: string) => {
    setSwapMsg(msg);
    later(() => setSwapMsg(""), 4000);
  };

  const fetchSwappers = async (signal?: AbortSignal) => {
    try {
      const d = await apiJson<{ swappers?: PhaseSwapper[] }>("/api/iot/phase-swappers", { signal });
      setSwappers(d.swappers || []);
    } catch (err) {
      if (!isAbortError(err)) setError(errorMessage(err, "Failed to load phase swappers"));
    } finally {
      setLoading(false);
    }
  };

  usePolling(fetchSwappers, LIST_INTERVAL_MS);

  usePolling(async (signal) => {
    const d = await apiJson<{ devices?: { deviceId: string; name?: string; deviceType?: string | null }[] }>("/api/iot/devices", { signal });
    setDtmsList((d.devices || []).filter(x => x.deviceType === "DTMS").map(x => ({ deviceId: x.deviceId, name: x.name })));
  }, 60000);

  // The load-balancing page can only use swappers that are mapped to the
  // transformer (DTMS) feeding them.
  const handleMap = (id: string, dtmsId: string | null) =>
    run(() => apiJson(`/api/iot/phase-swappers/${seg(id)}`, { method: "PUT", body: { dtmsId } }),
      dtmsId ? `Mapped to transformer ${dtmsId}` : "Transformer mapping removed", "Mapping failed");

  // One poll for all cards. The list of ids is part of the key, so adding or
  // removing a swapper restarts it; a plain list refresh does not.
  const names = swappers.map(s => s.name).join(",");
  usePolling(async (signal) => {
    const list = names ? names.split(",") : [];
    const results = await Promise.all(list.map(async (name) => {
      try {
        const d = await apiJson<Partial<LiveData>>(`/api/iot/latest${query({ device_id: hardwareId(name) })}`, { signal });
        return d.phases ? ([name, d as LiveData] as const) : null;
      } catch {
        return null;
      }
    }));
    if (signal.aborted) return;
    setLiveData(prev => {
      const next = { ...prev };
      for (const r of results) if (r) next[r[0]] = r[1];
      return next;
    });
    setNow(Date.now());
  }, LIVE_INTERVAL_MS, names);

  const run = async (action: () => Promise<{ message?: string }>, fallbackOk: string, fallbackErr: string, refresh = true) => {
    setError("");
    setSwapMsg("");
    try {
      const d = await action();
      flash(d.message || fallbackOk);
      if (refresh) fetchSwappers();
    } catch (err) {
      setError(errorMessage(err, fallbackErr));
    }
  };

  const handleSwap = (id: string, phase: Phase) =>
    run(() => apiJson(`/api/iot/phase-swappers/${seg(id)}/swap`, { method: "PUT", body: { phase } }), "Phase swapped", "Swap failed");

  const handleClearFault = (id: string) =>
    run(() => apiJson(`/api/iot/phase-swappers/${seg(id)}/clear-fault`, { method: "POST" }),
      "Clear-fault command sent — hardware will verify", "Clear fault failed", false);

  const handleSetDelay = (id: string, delay_ms: number) =>
    run(() => apiJson(`/api/iot/phase-swappers/${seg(id)}/switch-delay`, { method: "PUT", body: { delay_ms } }),
      "Switch delay updated", "Failed to update switch delay");

  const handleDelete = async (id: string) => {
    const swapper = swappers.find(s => s._id === id);
    await run(() => apiJson(`/api/iot/phase-swappers/${seg(id)}`, { method: "DELETE" }), "Phase swapper deleted", "Delete failed");
    if (swapper) {
      setLiveData(prev => {
        const next = { ...prev };
        delete next[swapper.name];
        return next;
      });
    }
  };

  const handleRegister = async () => {
    if (!newName.trim()) return;
    setRegistering(true);
    setError("");
    try {
      await apiJson("/api/iot/phase-swappers", {
        method: "POST",
        body: { name: newName.trim(), phase: newPhase, loadType: newLoadType || "Residential", ...(newDtms ? { dtmsId: newDtms } : {}) },
      });
      setShowRegister(false);
      setNewName(""); setNewPhase("R"); setNewLoadType(""); setNewDtms("");
      fetchSwappers();
    } catch (err) {
      setError(errorMessage(err, "Registration failed"));
    } finally {
      setRegistering(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-surface border border-border rounded-xl shadow-sm p-8 text-center">
        <p className="text-xs text-slate-400">Loading phase swappers...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {swappers.map(s => (
        <SwapperCard
          key={s._id}
          swapper={s}
          live={liveData[s.name]}
          now={now}
          dtmsList={dtmsList}
          onMap={handleMap}
          onSwap={handleSwap}
          onDelete={handleDelete}
          onClearFault={handleClearFault}
          onSetDelay={handleSetDelay}
        />
      ))}

      {swappers.length === 0 && (
        <div className="bg-surface border border-border rounded-xl shadow-sm p-8 text-center text-xs text-slate-400">
          No phase swappers registered.
        </div>
      )}

      {error && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-600 flex items-center gap-2">
          <AlertTriangle size={14} /> {error}
        </div>
      )}

      {swapMsg && (
        <div role="status" className="p-3 bg-green-50 border border-green-200 rounded-lg text-xs text-green-700 flex items-center gap-2">
          <CheckCircle size={14} /> {swapMsg}
        </div>
      )}

      <div className="flex justify-center">
        <button
          onClick={() => setShowRegister(!showRegister)}
          className="flex items-center gap-1.5 text-xs font-bold bg-primary text-white px-4 py-2 rounded-lg hover:bg-primary/90 transition-colors cursor-pointer"
        >
          <Plus size={14} /> Register New Phase Swapper
        </button>
      </div>

      {showRegister && (
        <div className="bg-surface border border-border rounded-xl shadow-sm p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label htmlFor="swapper-name" className="text-xs font-medium text-slate-600 block mb-1">Device Name / ID</label>
              <input
                id="swapper-name"
                value={newName}
                onChange={e => setNewName(e.target.value)}
                placeholder="e.g. SWA1B2C3D4E5"
                className="w-full text-xs border border-border rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-primary/20"
              />
              <p className="text-[10px] text-slate-400 mt-1">The 12-character hardware ID printed at boot, optionally prefixed with SW</p>
            </div>
            <div>
              <label htmlFor="swapper-phase" className="text-xs font-medium text-slate-600 block mb-1">Initial Phase</label>
              <select
                id="swapper-phase"
                value={newPhase}
                onChange={e => setNewPhase(e.target.value as Phase)}
                className="w-full text-xs border border-border rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-primary/20"
              >
                <option value="R">R-Phase</option>
                <option value="Y">Y-Phase</option>
                <option value="B">B-Phase</option>
                <option value="NONE">NONE (All OFF)</option>
              </select>
            </div>
            <div>
              <label htmlFor="swapper-load" className="text-xs font-medium text-slate-600 block mb-1">Load Type</label>
              <input
                id="swapper-load"
                value={newLoadType}
                onChange={e => setNewLoadType(e.target.value)}
                placeholder="e.g. Residential"
                className="w-full text-xs border border-border rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-primary/20"
              />
            </div>
            <div>
              <label htmlFor="swapper-dtms" className="text-xs font-medium text-slate-600 block mb-1">Transformer (DTMS)</label>
              <select
                id="swapper-dtms"
                value={newDtms}
                onChange={e => setNewDtms(e.target.value)}
                className="w-full text-xs border border-border rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-primary/20"
              >
                <option value="">Not mapped</option>
                {dtmsList.map(d => <option key={d.deviceId} value={d.deviceId}>{d.name ? `${d.name} (${d.deviceId})` : d.deviceId}</option>)}
              </select>
              <p className="text-[10px] text-slate-400 mt-1">Needed for load-balancing suggestions</p>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={() => setShowRegister(false)} className="text-xs font-bold text-slate-600 px-3 py-1.5 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer">Cancel</button>
            <button onClick={handleRegister} disabled={registering || !newName.trim()} className="text-xs font-bold bg-primary text-white px-3 py-1.5 rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50 cursor-pointer">
              {registering ? "Registering..." : "Register"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
