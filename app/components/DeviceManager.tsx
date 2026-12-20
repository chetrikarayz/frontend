"use client";

// Device registry: online status and details of every DTMS and DPS, create
// and edit them, map each DPS to its DTMS, and the firmware update log.
// Device control (phase, restart, OTA, ...) lives in Phase Swappers.

import { Fragment, useState, type ReactNode } from "react";
import { Monitor, Radio, WifiOff, RefreshCw, AlertTriangle, ChevronDown, ChevronRight, Plus, Pencil, History, CheckCircle, XCircle, X } from "lucide-react";
import { apiJson, errorMessage, query, seg } from "../lib/api";
import { usePolling, useTimeoutCleanup } from "../lib/hooks";
import { describeMap, deviceLabel, IDENTITY_MAP, isCrossed, type MainPhase, type Topology } from "../lib/topology";
import { PhaseBadge } from "./DpsCards";

type HardwareType = "DTMS" | "DPS";

interface Device {
  _id: string;
  deviceId: string;
  name?: string;
  location?: string;
  deviceType?: HardwareType | null;
  dtmsId?: string | null;
  ratedKva?: number | null;
  lineVoltage?: number;
  firmwareVersion: string;
  lastSeen: string | null;
  rssi: number;
  freeHeap: number;
  uptime: number;
  wifiStatus: string;
  restartReason: string;
  bootCount: number;
  ipAddress: string;
  currentPhase?: string;
  status: "online" | "offline" | "fault";
}

interface UpdateLogEntry {
  kind: "command" | "report";
  at: string;
  deviceId: string;
  deviceType: HardwareType | null;
  deviceName: string;
  version: string;
  fromVersion?: string;
  status: string;
  detail: string;
  by: string;
  finishedAt: string | null;
}

interface DpsExtra { homePhase: MainPhase | null; loadType: string; swapperId: string | null; currentPhase: string; actualPhase: string; phaseMap: Record<MainPhase, MainPhase>; ratedCurrentA: number | null }

interface FormState {
  mode: "create" | "edit";
  deviceId: string;
  deviceType: HardwareType;
  name: string;
  location: string;
  ratedKva: string;
  lineVoltage: string;
  dtmsId: string;
  phase: string;
  homePhase: MainPhase;
  loadType: string;
  ratedCurrentA: string;
}

const EMPTY_FORM: FormState = {
  mode: "create", deviceId: "", deviceType: "DTMS", name: "", location: "", ratedKva: "", lineVoltage: "433",
  dtmsId: "", phase: "R", homePhase: "R", loadType: "Residential", ratedCurrentA: "",
};

const inputClass = "w-full text-xs border border-border rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-primary/20 bg-surface";

const formatUptime = (s: number) => {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d > 0 ? `${d}d ${h}h` : `${h}h ${m}m`;
};

const rssiLabel = (rssi: number) => {
  if (!rssi) return <span className="text-slate-400">—</span>;
  if (rssi >= -50) return <span className="text-green-600 font-bold">Excellent</span>;
  if (rssi >= -70) return <span className="text-green-500 font-medium">Good</span>;
  if (rssi >= -85) return <span className="text-amber-500 font-medium">Fair</span>;
  return <span className="text-red-500 font-medium">Poor</span>;
};

const LOG_STATUS: Record<string, { cls: string; label: string }> = {
  success: { cls: "text-green-600", label: "Success" },
  executed: { cls: "text-green-600", label: "Command executed" },
  failed: { cls: "text-red-600", label: "Failed" },
  expired: { cls: "text-amber-600", label: "Expired" },
  pending: { cls: "text-slate-500", label: "Waiting for device" },
  delivered: { cls: "text-blue-600", label: "Delivered" },
  downloading: { cls: "text-amber-600", label: "Downloading" },
  in_progress: { cls: "text-amber-600", label: "In progress" },
};

function Detail({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex justify-between gap-3 py-1.5 px-2 bg-surface rounded-lg border border-border">
      <span className="text-slate-500">{label}</span>
      <span className="font-mono font-bold text-slate-900 text-right">{value}</span>
    </div>
  );
}

function UpdateLog({ entries, filter, onClearFilter }: { entries: UpdateLogEntry[] | null; filter: string; onClearFilter: () => void }) {
  const shown = (entries || []).filter(e => !filter || e.deviceId === filter);
  return (
    <div className="bg-surface border border-border rounded-xl shadow-sm">
      <div className="flex items-center gap-2 px-5 py-4 border-b border-border flex-wrap">
        <History size={16} className="text-primary" />
        <h3 className="text-sm font-bold text-slate-900">Firmware update log</h3>
        <span className="text-xs text-slate-400 font-medium bg-slate-100 px-2 py-0.5 rounded-full">{shown.length} entries</span>
        {filter && (
          <button onClick={onClearFilter} className="ml-auto inline-flex items-center gap-1 text-xs font-bold text-primary bg-primary/5 px-2 py-1 rounded-lg cursor-pointer">
            {filter} <X size={12} aria-label="Show all devices" />
          </button>
        )}
      </div>
      {!entries ? (
        <div className="p-8 text-center text-xs text-slate-400">Loading…</div>
      ) : shown.length === 0 ? (
        <div className="p-8 text-center text-xs text-slate-400">No firmware updates recorded{filter ? ` for ${filter}` : ""}. Send an OTA from Phase Swappers.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 font-semibold uppercase tracking-wider text-left">
                <th className="px-5 py-3">Time</th>
                <th className="px-4 py-3">Device</th>
                <th className="px-4 py-3">Event</th>
                <th className="px-4 py-3">Version</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {shown.map((e, i) => {
                const st = LOG_STATUS[e.status] || { cls: "text-slate-500", label: e.status };
                return (
                  <tr key={`${e.kind}-${e.at}-${i}`} className="hover:bg-slate-50">
                    <td className="px-5 py-2.5 text-slate-500 whitespace-nowrap">{new Date(e.at).toLocaleString()}</td>
                    <td className="px-4 py-2.5">
                      <span className="font-mono font-bold text-slate-900">{e.deviceId}</span>
                      <span className="block text-[10px] text-slate-400">{e.deviceType || "untyped"}{e.deviceName ? ` · ${e.deviceName}` : ""}</span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{e.kind === "command" ? `OTA sent by ${e.by || "?"}` : "Device report"}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-700">
                      {e.kind === "report" && e.fromVersion ? `v${e.fromVersion}` : ""}{e.kind === "report" && e.version ? " → " : ""}{e.version ? `v${e.version}` : e.kind === "command" ? "—" : ""}
                    </td>
                    <td className={`px-4 py-2.5 font-bold whitespace-nowrap ${st.cls}`}>
                      <span className="inline-flex items-center gap-1">
                        {["success", "executed"].includes(e.status) ? <CheckCircle size={12} /> : e.status === "failed" ? <XCircle size={12} /> : null}
                        {st.label}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-500 max-w-[260px] truncate" title={e.detail}>{e.detail || "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function DeviceManager() {
  const later = useTimeoutCleanup();
  const [devices, setDevices] = useState<Device[]>([]);
  const [extras, setExtras] = useState<Map<string, DpsExtra>>(new Map());
  const [log, setLog] = useState<UpdateLogEntry[] | null>(null);
  const [logFilter, setLogFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<"all" | HardwareType | "untyped">("all");
  const [form, setForm] = useState<FormState | null>(null);
  const [saving, setSaving] = useState(false);

  const fetchAll = async (signal?: AbortSignal) => {
    try {
      const [d, t] = await Promise.all([
        apiJson<{ devices?: Device[] }>("/api/iot/devices", { signal }),
        apiJson<Topology>("/api/iot/topology", { signal }),
      ]);
      setDevices(d.devices || []);
      const map = new Map<string, DpsExtra>();
      for (const p of [...t.dtms.flatMap(x => x.dps), ...t.unmapped]) {
        map.set(p.deviceId, { homePhase: p.homePhase, loadType: p.loadType, swapperId: p.swapperId, currentPhase: p.currentPhase, actualPhase: p.actualPhase, phaseMap: p.phaseMap ?? IDENTITY_MAP, ratedCurrentA: p.ratedCurrentA ?? null });
      }
      setExtras(map);
      setError(e => (e.startsWith("Failed to load") ? "" : e));
    } catch (err) {
      setError(errorMessage(err, "Failed to load devices"));
    } finally {
      setLoading(false);
    }
  };

  usePolling(fetchAll, 10000);
  usePolling(async (signal) => {
    const d = await apiJson<{ entries: UpdateLogEntry[] }>(`/api/iot/firmware/update-log${query({ limit: 200 })}`, { signal });
    setLog(d.entries || []);
  }, 15000);

  const dtmsList = devices.filter(d => d.deviceType === "DTMS");
  const nameOf = (id: string | null | undefined) => {
    const d = devices.find(x => x.deviceId === id);
    return d ? deviceLabel({ deviceId: d.deviceId, name: d.name }) : id || "";
  };
  const shown = devices.filter(d => typeFilter === "all" || (typeFilter === "untyped" ? !d.deviceType : d.deviceType === typeFilter));
  const online = devices.filter(d => d.status === "online").length;

  const openCreate = () => setForm({ ...EMPTY_FORM, dtmsId: dtmsList[0]?.deviceId || "" });
  const openEdit = (d: Device) => {
    const x = extras.get(d.deviceId);
    setForm({
      mode: "edit",
      deviceId: d.deviceId,
      deviceType: d.deviceType === "DPS" ? "DPS" : "DTMS",
      name: d.name || "",
      location: d.location || "",
      ratedKva: d.ratedKva ? String(d.ratedKva) : "",
      lineVoltage: String(d.lineVoltage || 433),
      dtmsId: d.dtmsId || "",
      phase: "R",
      homePhase: x?.homePhase || (["R", "Y", "B"].includes(d.currentPhase || "") ? d.currentPhase as MainPhase : "R"),
      loadType: x?.loadType || "Residential",
      ratedCurrentA: x?.ratedCurrentA ? String(x.ratedCurrentA) : "",
    });
  };

  const save = async () => {
    if (!form) return;
    setSaving(true);
    setError("");
    try {
      const isDps = form.deviceType === "DPS";
      if (form.mode === "create") {
        await apiJson("/api/iot/devices", {
          method: "POST",
          body: {
            deviceId: form.deviceId.trim(),
            deviceType: form.deviceType,
            name: form.name.trim(),
            location: form.location.trim(),
            ...(isDps
              ? { dtmsId: form.dtmsId || null, phase: form.phase, homePhase: form.homePhase, loadType: form.loadType, ratedCurrentA: form.ratedCurrentA ? Number(form.ratedCurrentA) : null }
              : { ratedKva: form.ratedKva ? Number(form.ratedKva) : null }),
          },
        });
        setSuccess(`${form.deviceType} ${form.deviceId.trim()} registered`);
      } else {
        await apiJson(`/api/iot/devices/${seg(form.deviceId)}`, {
          method: "PATCH",
          body: {
            name: form.name.trim(),
            location: form.location.trim(),
            deviceType: form.deviceType,
            ...(isDps
              ? { dtmsId: form.dtmsId || null, homePhase: form.homePhase, loadType: form.loadType, ratedCurrentA: form.ratedCurrentA ? Number(form.ratedCurrentA) : null }
              : { ratedKva: form.ratedKva ? Number(form.ratedKva) : null, lineVoltage: Number(form.lineVoltage) || 433 }),
          },
        });
        setSuccess(`${form.deviceId} updated`);
      }
      later(() => setSuccess(""), 5000);
      setForm(null);
      fetchAll();
    } catch (err) {
      setError(errorMessage(err, "Save failed"));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="bg-surface border border-border rounded-xl shadow-sm p-8 text-center"><p className="text-xs text-slate-400">Loading devices...</p></div>;
  }

  const set = (patch: Partial<FormState>) => setForm(f => (f ? { ...f, ...patch } : f));
  const formValid = !!form && !!form.deviceId.trim() && (!form.ratedKva || Number(form.ratedKva) >= 1) && (!form.ratedCurrentA || Number(form.ratedCurrentA) >= 1);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { label: "Total devices", value: devices.length, icon: <Monitor size={14} className="text-primary" />, cls: "text-slate-900" },
          { label: "Online", value: online, icon: <Radio size={14} className="text-green-500" />, cls: "text-green-600" },
          { label: "Offline", value: devices.length - online, icon: <WifiOff size={14} className="text-slate-400" />, cls: "text-slate-400" },
          { label: "DTMS", value: dtmsList.length, icon: <Monitor size={14} className="text-primary" />, cls: "text-slate-900" },
          { label: "DPS", value: devices.filter(d => d.deviceType === "DPS").length, icon: <Monitor size={14} className="text-primary" />, cls: "text-slate-900" },
        ].map(s => (
          <div key={s.label} className="bg-surface border border-border rounded-xl p-4 shadow-sm">
            <div className="flex items-center gap-2 text-xs text-slate-500 font-medium mb-1">{s.icon} {s.label}</div>
            <p className={`text-2xl font-bold ${s.cls}`}>{s.value}</p>
          </div>
        ))}
      </div>

      {error && (
        <div role="alert" className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-600 flex items-center gap-2"><AlertTriangle size={14} /> {error}</div>
      )}
      {success && (
        <div role="status" className="p-2.5 bg-green-50 border border-green-200 rounded-lg text-xs text-green-700 flex items-center gap-2"><CheckCircle size={14} /> {success}</div>
      )}

      {form && (
        <div className="bg-surface border border-primary/30 rounded-xl shadow-sm p-5 space-y-4" role="region" aria-label={form.mode === "create" ? "Register device" : `Edit ${form.deviceId}`}>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-slate-900">{form.mode === "create" ? "Register a device" : `Edit ${form.deviceId}`}</h3>
            <button onClick={() => setForm(null)} aria-label="Close" className="ml-auto p-1 text-slate-400 hover:text-slate-700 cursor-pointer"><X size={16} /></button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label htmlFor="dev-type" className="text-xs font-medium text-slate-600 block mb-1">Type</label>
              <select id="dev-type" value={form.deviceType} onChange={e => set({ deviceType: e.target.value as HardwareType })} className={inputClass}>
                <option value="DTMS">DTMS (transformer monitor)</option>
                <option value="DPS">DPS (phase swapper)</option>
              </select>
            </div>
            <div>
              <label htmlFor="dev-id" className="text-xs font-medium text-slate-600 block mb-1">Hardware ID</label>
              <input id="dev-id" value={form.deviceId} disabled={form.mode === "edit"} onChange={e => set({ deviceId: e.target.value })} placeholder="e.g. A1B2C3D4E5F6" className={`${inputClass} font-mono disabled:bg-slate-50 disabled:text-slate-500`} />
              {form.mode === "create" && <p className="text-[10px] text-slate-400 mt-1">The 12-character ID the device prints at boot</p>}
            </div>
            <div>
              <label htmlFor="dev-name" className="text-xs font-medium text-slate-600 block mb-1">Name</label>
              <input id="dev-name" value={form.name} onChange={e => set({ name: e.target.value })} placeholder={form.deviceType === "DTMS" ? "e.g. Bhilwara TX-3" : "e.g. House 12"} className={inputClass} />
            </div>
            <div>
              <label htmlFor="dev-location" className="text-xs font-medium text-slate-600 block mb-1">Location</label>
              <input id="dev-location" value={form.location} onChange={e => set({ location: e.target.value })} className={inputClass} />
            </div>

            {form.deviceType === "DTMS" ? (
              <>
                <div>
                  <label htmlFor="dev-kva" className="text-xs font-medium text-slate-600 block mb-1">Transformer rating (kVA)</label>
                  <input id="dev-kva" type="number" min={1} max={5000} value={form.ratedKva} onChange={e => set({ ratedKva: e.target.value })} placeholder="e.g. 100" className={inputClass} />
                </div>
                {form.mode === "edit" && (
                  <div>
                    <label htmlFor="dev-lv" className="text-xs font-medium text-slate-600 block mb-1">Line voltage (V)</label>
                    <input id="dev-lv" type="number" min={100} max={1000} value={form.lineVoltage} onChange={e => set({ lineVoltage: e.target.value })} className={inputClass} />
                  </div>
                )}
              </>
            ) : (
              <>
                <div>
                  <label htmlFor="dev-dtms" className="text-xs font-medium text-slate-600 block mb-1">Mapped to DTMS</label>
                  <select id="dev-dtms" value={form.dtmsId} onChange={e => set({ dtmsId: e.target.value })} className={inputClass}>
                    <option value="">Not mapped</option>
                    {dtmsList.map(d => <option key={d.deviceId} value={d.deviceId}>{deviceLabel({ deviceId: d.deviceId, name: d.name })}</option>)}
                  </select>
                  <p className="text-[10px] text-slate-400 mt-1">Needed for control, analytics and suggestions</p>
                </div>
                {form.mode === "create" && (
                  <div>
                    <label htmlFor="dev-phase" className="text-xs font-medium text-slate-600 block mb-1">Initial phase</label>
                    <select id="dev-phase" value={form.phase} onChange={e => set({ phase: e.target.value, ...(e.target.value !== "NONE" ? { homePhase: e.target.value as MainPhase } : {}) })} className={inputClass}>
                      <option value="R">R</option><option value="Y">Y</option><option value="B">B</option><option value="NONE">OFF</option>
                    </select>
                  </div>
                )}
                <div>
                  <label htmlFor="dev-home" className="text-xs font-medium text-slate-600 block mb-1">Home phase</label>
                  <select id="dev-home" value={form.homePhase} onChange={e => set({ homePhase: e.target.value as MainPhase })} className={inputClass}>
                    <option value="R">R</option><option value="Y">Y</option><option value="B">B</option>
                  </select>
                  <p className="text-[10px] text-slate-400 mt-1">Phase the load is wired to without a swapper; analytics compares against it</p>
                </div>
                <div>
                  <label htmlFor="dev-load" className="text-xs font-medium text-slate-600 block mb-1">Load type</label>
                  <input id="dev-load" value={form.loadType} onChange={e => set({ loadType: e.target.value })} className={inputClass} />
                </div>
                <div>
                  <label htmlFor="dev-rated" className="text-xs font-medium text-slate-600 block mb-1">Rated current (A)</label>
                  <input id="dev-rated" type="number" min={1} max={1000} value={form.ratedCurrentA} onChange={e => set({ ratedCurrentA: e.target.value })} placeholder="e.g. 32" className={inputClass} />
                  <p className="text-[10px] text-slate-400 mt-1">Contactor rating; the optimizer never moves a larger load</p>
                </div>
              </>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={() => setForm(null)} className="text-xs font-bold text-slate-600 px-3 py-1.5 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer">Cancel</button>
            <button onClick={save} disabled={saving || !formValid} className="text-xs font-bold bg-primary text-white px-3 py-1.5 rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50 cursor-pointer">
              {saving ? "Saving..." : form.mode === "create" ? "Register" : "Save changes"}
            </button>
          </div>
        </div>
      )}

      <div className="bg-surface border border-border rounded-xl shadow-sm">
        <div className="flex items-center gap-2 px-5 py-4 border-b border-border flex-wrap">
          <Monitor size={16} className="text-primary" />
          <h3 className="text-sm font-bold text-slate-900">Device fleet</h3>
          <div role="radiogroup" aria-label="Device type" className="flex gap-1 ml-2">
            {(["all", "DTMS", "DPS", "untyped"] as const).map(t => (
              <button key={t} role="radio" aria-checked={typeFilter === t} onClick={() => setTypeFilter(t)}
                className={`text-xs font-bold px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${typeFilter === t ? "bg-primary text-white" : "text-slate-500 hover:bg-slate-100"}`}>
                {t === "all" ? "All" : t === "untyped" ? "Untyped" : t}
              </button>
            ))}
          </div>
          <div className="ml-auto flex items-center gap-2">
            <button onClick={() => fetchAll()} className="flex items-center gap-1.5 text-xs font-bold text-slate-600 bg-slate-50 border border-border px-3 py-1.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer">
              <RefreshCw size={14} /> Refresh
            </button>
            <button onClick={openCreate} className="flex items-center gap-1.5 text-xs font-bold bg-primary text-white px-3 py-1.5 rounded-lg hover:bg-primary/90 transition-colors cursor-pointer">
              <Plus size={14} /> New device
            </button>
          </div>
        </div>

        {shown.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No devices{typeFilter === "all" ? "" : ` of this type`}. Devices also register themselves on their first heartbeat.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500 font-semibold uppercase tracking-wider text-left">
                  <th className="px-5 py-3">Device</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Mapping</th>
                  <th className="px-4 py-3">FW</th>
                  <th className="px-4 py-3">Signal</th>
                  <th className="px-4 py-3">Last seen</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {shown.map(d => {
                  const x = extras.get(d.deviceId);
                  const isOpen = expanded === d.deviceId;
                  return (
                    <Fragment key={d._id}>
                      <tr className="hover:bg-slate-50 transition-colors">
                        <td className="px-5 py-3">
                          <span className="font-bold text-slate-900 font-mono text-[11px]">{d.deviceId}</span>
                          {(d.name || d.location) && <span className="block text-[10px] text-slate-400">{[d.name, d.location].filter(Boolean).join(" · ")}</span>}
                        </td>
                        <td className="px-4 py-3 text-slate-600 font-bold">{d.deviceType || <span className="text-amber-600">untyped</span>}</td>
                        <td className="px-4 py-3">
                          <span className="inline-flex items-center gap-1.5">
                            <span className={`w-2 h-2 rounded-full inline-block ${d.status === "online" ? "bg-green-500" : "bg-slate-300"}`} />
                            <span className={`font-bold capitalize ${d.status === "online" ? "text-green-600" : "text-slate-400"}`}>{d.status}</span>
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {d.deviceType === "DPS" ? (
                            <span className="inline-flex items-center gap-1.5 flex-wrap">
                              {d.dtmsId ? <span className="font-mono text-[11px]">{nameOf(d.dtmsId)}</span> : <span className="text-amber-600">not mapped</span>}
                              {x?.homePhase && <span className="text-slate-400 inline-flex items-center gap-1">home <PhaseBadge phase={x.homePhase} size="sm" /></span>}
                            </span>
                          ) : d.deviceType === "DTMS" ? (
                            <span>{devices.filter(p => p.dtmsId === d.deviceId && p.deviceType === "DPS").length} DPS{d.ratedKva ? ` · ${d.ratedKva} kVA` : ""}</span>
                          ) : "—"}
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-600">v{d.firmwareVersion}</td>
                        <td className="px-4 py-3">{rssiLabel(d.rssi)}</td>
                        <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{d.lastSeen ? new Date(d.lastSeen).toLocaleString() : "Never"}</td>
                        <td className="px-4 py-3">
                          <span className="flex items-center justify-end gap-1">
                            <button onClick={() => openEdit(d)} aria-label={`Edit ${d.deviceId}`} title="Edit" className="p-1.5 rounded-lg text-slate-500 hover:text-primary hover:bg-primary/5 cursor-pointer"><Pencil size={14} /></button>
                            <button onClick={() => setLogFilter(d.deviceId)} aria-label={`Firmware log for ${d.deviceId}`} title="Firmware update log" className="p-1.5 rounded-lg text-slate-500 hover:text-primary hover:bg-primary/5 cursor-pointer"><History size={14} /></button>
                            <button onClick={() => setExpanded(isOpen ? null : d.deviceId)} aria-expanded={isOpen} aria-label={`${isOpen ? "Hide" : "Show"} details for ${d.deviceId}`} className="p-1.5 rounded-lg text-primary hover:bg-primary/5 cursor-pointer">
                              {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            </button>
                          </span>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-slate-50/60">
                          <td colSpan={8} className="p-5">
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                              <div className="space-y-2">
                                <h4 className="font-bold text-slate-900 uppercase tracking-wider">Hardware</h4>
                                <Detail label="Free heap" value={`${(d.freeHeap / 1024).toFixed(1)} KB`} />
                                <Detail label="Uptime" value={formatUptime(d.uptime)} />
                                <Detail label="Boot count" value={d.bootCount} />
                                <Detail label="Restart reason" value={d.restartReason} />
                              </div>
                              <div className="space-y-2">
                                <h4 className="font-bold text-slate-900 uppercase tracking-wider">Network</h4>
                                <Detail label="RSSI" value={d.rssi ? `${d.rssi} dBm` : "—"} />
                                <Detail label="Network" value={d.wifiStatus || "cellular"} />
                                <Detail label="IP address" value={d.ipAddress || "—"} />
                              </div>
                              <div className="space-y-2">
                                <h4 className="font-bold text-slate-900 uppercase tracking-wider">{d.deviceType === "DPS" ? "Swapper" : "Transformer"}</h4>
                                {d.deviceType === "DPS" ? (
                                  <>
                                    <Detail label="Current phase" value={<PhaseBadge phase={(x?.currentPhase || "NONE") as "R"} size="sm" />} />
                                    <Detail label="Home phase (real)" value={x?.homePhase || "—"} />
                                    <Detail label="Wiring" value={x && isCrossed(x.phaseMap) ? `crossed: ${describeMap(x.phaseMap)}` : "standard"} />
                                    <Detail label="Load type" value={x?.loadType || "—"} />
                                    <Detail label="Rated current" value={x?.ratedCurrentA ? `${x.ratedCurrentA} A` : "not set"} />
                                    <Detail label="DTMS" value={d.dtmsId ? nameOf(d.dtmsId) : "not mapped"} />
                                  </>
                                ) : (
                                  <>
                                    <Detail label="Rating" value={d.ratedKva ? `${d.ratedKva} kVA` : "not set"} />
                                    <Detail label="Line voltage" value={`${d.lineVoltage || 433} V`} />
                                    <Detail label="Mapped DPS" value={devices.filter(p => p.dtmsId === d.deviceId && p.deviceType === "DPS").map(p => p.deviceId).join(", ") || "none"} />
                                  </>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <UpdateLog entries={log} filter={logFilter} onClearFilter={() => setLogFilter("")} />
    </div>
  );
}
