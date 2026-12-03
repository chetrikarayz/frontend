"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  Monitor,
  Radio,
  WifiOff,
  RotateCcw,
  Download,
  RefreshCw,
  Zap,
  AlertTriangle,
  Cpu,
  ChevronDown,
  ChevronRight,
  Plus,
  X,
  CheckCircle,
  Link2,
  Pencil,
  Save,
} from "lucide-react";
import {
  getDeviceHardwareType,
  hardwareIdFromSwapperName,
  normalizeHardwareType,
  type HardwareType,
} from "../lib/device-types";
import { expireAdminSession, isUnauthorized } from "../lib/admin-session";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

interface Device {
  _id: string;
  deviceId: string;
  name?: string;
  location?: string;
  deviceType?: HardwareType | string | null;
  dtmsId?: string | null;
  dtms_id?: string | null;
  firmwareVersion: string;
  apiKey: string;
  lastSeen: string;
  rssi: number;
  freeHeap: number;
  uptime: number;
  wifiStatus: string;
  restartReason: string;
  bootCount: number;
  ipAddress: string;
  status: "online" | "offline" | "fault";
}

interface SwapperRecord {
  _id?: string;
  name: string;
  currentPhase?: string;
  dtmsId?: string | null;
  dtms_id?: string | null;
}

type TypeFilter = "ALL" | HardwareType;

function TypeBadge({ type }: { type?: HardwareType | string | null }) {
  const normalized = normalizeHardwareType(type);
  if (normalized === "DTMS") {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-full">
        DTMS
      </span>
    );
  }
  if (normalized === "DPS") {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-purple-700 bg-purple-50 border border-purple-200 px-2 py-0.5 rounded-full">
        DPS
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-full">
      Unspecified
    </span>
  );
}

export default function DeviceManager() {
  const [devices, setDevices] = useState<Device[]>([]);
  const [onlineCount, setOnlineCount] = useState(0);
  const [offlineCount, setOfflineCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [expandedDevice, setExpandedDevice] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("ALL");

  // Edit an already-registered device
  const [editingDeviceId, setEditingDeviceId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editLocation, setEditLocation] = useState("");
  const [editType, setEditType] = useState<HardwareType | "UNSPECIFIED">("UNSPECIFIED");
  const [editDtmsId, setEditDtmsId] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState("");

  // DTMS pre-registration
  const [showRegister, setShowRegister] = useState(false);
  const [regDeviceId, setRegDeviceId] = useState("");
  const [regName, setRegName] = useState("");
  const [regLocation, setRegLocation] = useState("");
  const [registering, setRegistering] = useState(false);
  const [regError, setRegError] = useState("");
  const [regSuccess, setRegSuccess] = useState("");

  // Command form
  const [cmdDeviceId, setCmdDeviceId] = useState("");
  const [cmdType, setCmdType] = useState("restart");
  const [cmdParams, setCmdParams] = useState("{}");
  const [sendingCmd, setSendingCmd] = useState(false);

  const token = typeof window !== "undefined" ? localStorage.getItem("adminToken") : null;

  const fetchDevices = useCallback(async () => {
    if (!token) return;
    const headers = { Authorization: `Bearer ${token}` };
    try {
      const [devRes, swapperRes] = await Promise.all([
        fetch(`${API_URL}/api/iot/devices`, { headers }),
        fetch(`${API_URL}/api/iot/phase-swappers`, { headers }).catch(() => null),
      ]);

      if (isUnauthorized(devRes.status) || isUnauthorized(swapperRes?.status ?? 0)) {
        expireAdminSession();
        return;
      }

      // Build a DPS -> DTMS mapping fallback from the phase-swapper records.
      const mappings: Record<string, { dtmsId: string | null; phase?: string }> = {};
      const swappers: SwapperRecord[] = [];
      if (swapperRes?.ok) {
        const sd = await swapperRes.json();
        for (const swapper of (sd.swappers || []) as SwapperRecord[]) {
          const hardwareId = hardwareIdFromSwapperName(swapper.name || "");
          if (!hardwareId) continue;
          swappers.push(swapper);
          mappings[hardwareId] = {
            dtmsId: swapper.dtmsId ?? swapper.dtms_id ?? null,
            phase: swapper.currentPhase,
          };
        }
      }

      if (devRes.ok) {
        const d = await devRes.json();
        const raw = (d.devices || []) as Device[];
        const knownIds = new Set(raw.map((device) => device.deviceId));

        // Older backends only stored a PhaseSwapper row. Keep those DPS units
        // visible and editable instead of hiding them until the next restart.
        const synthetic: Device[] = [];
        for (const swapper of swappers) {
          const hardwareId = hardwareIdFromSwapperName(swapper.name || "");
          if (!hardwareId || knownIds.has(hardwareId)) continue;
          knownIds.add(hardwareId);
          synthetic.push({
            _id: `swapper:${swapper._id || hardwareId}`,
            deviceId: hardwareId,
            name: swapper.name,
            location: "",
            deviceType: "DPS",
            dtmsId: swapper.dtmsId ?? swapper.dtms_id ?? null,
            dtms_id: null,
            firmwareVersion: "0.0.0",
            apiKey: "",
            lastSeen: "",
            rssi: 0,
            freeHeap: 0,
            uptime: 0,
            wifiStatus: "",
            restartReason: "",
            bootCount: 0,
            ipAddress: "",
            status: "offline",
          });
        }

        const enriched = [...raw, ...synthetic].map((device) => {
          const declared = getDeviceHardwareType(device as unknown as Record<string, unknown>);
          const mappedDtms = device.dtmsId ?? device.dtms_id ?? mappings[device.deviceId]?.dtmsId ?? null;
          const looksLikeDps = !!mappings[device.deviceId] || !!mappedDtms;
          const inferred = declared ?? (looksLikeDps ? "DPS" : null);
          return {
            ...device,
            deviceType: inferred ?? device.deviceType ?? null,
            dtmsId: mappedDtms,
          };
        });
        setDevices(enriched);
        setOnlineCount(enriched.filter((device) => device.status === "online").length);
        setOfflineCount(enriched.filter((device) => device.status !== "online").length);
        setError((prev) => (prev === "Failed to load devices" ? "" : prev));
      } else {
        setError("Failed to load devices");
      }
    } catch {
      setError("Failed to load devices");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchDevices();
    const interval = setInterval(fetchDevices, 10000);
    return () => clearInterval(interval);
  }, [fetchDevices]);

  const openEditDevice = (device: Device) => {
    setEditingDeviceId(device.deviceId);
    setEditName(device.name || "");
    setEditLocation(device.location || "");
    setEditType(normalizeHardwareType(device.deviceType) ?? "UNSPECIFIED");
    setEditDtmsId(device.dtmsId ?? device.dtms_id ?? "");
    setEditError("");
    setError("");
    setSuccess("");
    setExpandedDevice(device.deviceId);
  };

  const handleSaveDevice = async () => {
    if (!token || !editingDeviceId) return;
    setSavingEdit(true);
    setEditError("");
    setSuccess("");
    try {
      const body: Record<string, unknown> = {
        name: editName.trim(),
        location: editLocation.trim(),
        deviceType: editType === "UNSPECIFIED" ? null : editType,
      };
      if (editType === "DPS") body.dtmsId = editDtmsId || null;

      const res = await fetch(`${API_URL}/api/iot/devices/${encodeURIComponent(editingDeviceId)}`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (isUnauthorized(res.status)) {
        expireAdminSession();
        return;
      }

      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setEditError(d.error || `Save failed (HTTP ${res.status})`);
        return;
      }

      const d = await res.json();
      const updated = (d.device || {}) as Partial<Device>;
      setDevices((prev) =>
        prev.map((device) =>
          device.deviceId === editingDeviceId
            ? {
                ...device,
                ...updated,
                deviceType: (updated.deviceType ?? null) as HardwareType | null,
                dtmsId: updated.dtmsId ?? null,
              }
            : device
        )
      );
      setError("");
      setSuccess(`Saved changes for ${editingDeviceId}.`);
      setEditingDeviceId(null);
      fetchDevices();
      setTimeout(() => setSuccess(""), 5000);
    } catch {
      setEditError("Network error saving device");
    } finally {
      setSavingEdit(false);
    }
  };

  const dtmsOptions = devices.filter((device) => {
    if (device.deviceId === editingDeviceId) return false;
    const type = normalizeHardwareType(device.deviceType);
    if (type === "DPS") return false;
    if (type === "DTMS") return true;
    // Legacy devices may not have a type yet. Offer the ones that are not
    // already acting as a mapped DPS so an admin can attach them.
    return !device.dtmsId;
  });
  if (editDtmsId && !dtmsOptions.some((device) => device.deviceId === editDtmsId)) {
    const currentMapping = devices.find((device) => device.deviceId === editDtmsId);
    if (currentMapping) dtmsOptions.unshift(currentMapping);
  }

  const dtmsCount = devices.filter((d) => normalizeHardwareType(d.deviceType) === "DTMS").length;
  const dpsCount = devices.filter((d) => normalizeHardwareType(d.deviceType) === "DPS").length;
  const filteredDevices = devices.filter(
    (d) => typeFilter === "ALL" || normalizeHardwareType(d.deviceType) === typeFilter
  );

  const handleRegisterDtms = async () => {
    if (!token || !regDeviceId.trim()) return;
    setRegistering(true);
    setRegError("");
    setRegSuccess("");
    try {
      const res = await fetch(`${API_URL}/api/iot/devices`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: regDeviceId.trim(),
          name: regName.trim(),
          location: regLocation.trim(),
          deviceType: "DTMS",
        }),
      });
      if (isUnauthorized(res.status)) {
        expireAdminSession();
        return;
      }
      if (res.ok) {
        setRegSuccess(`DTMS ${regDeviceId.trim()} registered. It can now be selected when mapping a DPS.`);
        setRegDeviceId("");
        setRegName("");
        setRegLocation("");
        setShowRegister(false);
        fetchDevices();
        setTimeout(() => setRegSuccess(""), 5000);
      } else {
        let message = "Registration failed";
        if (res.status === 404 || res.status === 405) {
          message =
            "This backend does not expose manual device registration yet. A new DTMS will appear automatically after its first heartbeat/data packet.";
        } else {
          const d = await res.json().catch(() => ({}));
          message = d.error || message;
        }
        setRegError(message);
      }
    } catch {
      setRegError("Network error during registration");
    } finally {
      setRegistering(false);
    }
  };

  const sendCommand = async () => {
    if (!token || !cmdDeviceId.trim()) return;
    setSendingCmd(true);
    setError("");
    setSuccess("");

    try {
      const device = devices.find(d => d.deviceId === cmdDeviceId.trim());
      if (!device) {
        setError("Device not found. Enter a valid deviceId.");
        setSendingCmd(false);
        return;
      }

      let params = {};
      try { params = JSON.parse(cmdParams); } catch { params = {}; }

      const res = await fetch(`${API_URL}/api/iot/devices/${device.deviceId}/command`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          command: cmdType,
          device_id: cmdDeviceId.trim(),
          params
        })
      });

      if (isUnauthorized(res.status)) {
        expireAdminSession();
        return;
      }

      if (res.ok) {
        setSuccess(`Command '${cmdType}' sent to ${cmdDeviceId.trim()}`);
      } else {
        const d = await res.json();
        setError(d.error || "Failed to send command");
      }
    } catch {
      setError("Network error sending command");
    } finally {
      setSendingCmd(false);
    }
  };

  const formatUptime = (s: number) => {
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    return d > 0 ? `${d}d ${h}h` : `${h}h ${m}m`;
  };

  const statusDot = (status: string) => {
    switch (status) {
      case "online": return <span className="w-2 h-2 rounded-full bg-green-500 inline-block" />;
      case "offline": return <span className="w-2 h-2 rounded-full bg-slate-300 inline-block" />;
      case "fault": return <span className="w-2 h-2 rounded-full bg-red-500 inline-block" />;
      default: return <span className="w-2 h-2 rounded-full bg-slate-300 inline-block" />;
    }
  };

  const rssiBars = (rssi: number) => {
    if (rssi >= -50) return <span className="text-green-600 font-bold">Excellent</span>;
    if (rssi >= -70) return <span className="text-green-500 font-medium">Good</span>;
    if (rssi >= -85) return <span className="text-amber-500 font-medium">Fair</span>;
    return <span className="text-red-500 font-medium">Poor</span>;
  };

  const toggleExpand = (deviceId: string) => {
    setExpandedDevice(expandedDevice === deviceId ? null : deviceId);
  };

  if (loading) {
    return (
      <div className="bg-white border border-border rounded-xl shadow-sm p-8 text-center">
        <p className="text-xs text-slate-400">Loading devices...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Stats bar */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white border border-border rounded-xl p-4 shadow-sm">
          <div className="flex items-center gap-2 text-xs text-slate-500 font-medium mb-1">
            <Monitor size={14} className="text-primary" /> Total Devices
          </div>
          <p className="text-2xl font-bold text-slate-900">{devices.length}</p>
        </div>
        <div className="bg-white border border-border rounded-xl p-4 shadow-sm">
          <div className="flex items-center gap-2 text-xs text-slate-500 font-medium mb-1">
            <Radio size={14} className="text-blue-500" /> DTMS
          </div>
          <p className="text-2xl font-bold text-blue-600">{dtmsCount}</p>
          <p className="text-[10px] text-slate-400">3-phase grid monitors</p>
        </div>
        <div className="bg-white border border-border rounded-xl p-4 shadow-sm">
          <div className="flex items-center gap-2 text-xs text-slate-500 font-medium mb-1">
            <Zap size={14} className="text-purple-500" /> DPS
          </div>
          <p className="text-2xl font-bold text-purple-600">{dpsCount}</p>
          <p className="text-[10px] text-slate-400">single-phase swappers</p>
        </div>
        <div className="bg-white border border-border rounded-xl p-4 shadow-sm">
          <div className="flex items-center gap-2 text-xs text-slate-500 font-medium mb-1">
            <Radio size={14} className="text-green-500" /> Online
          </div>
          <p className="text-2xl font-bold text-green-600">{onlineCount}</p>
        </div>
        <div className="bg-white border border-border rounded-xl p-4 shadow-sm">
          <div className="flex items-center gap-2 text-xs text-slate-500 font-medium mb-1">
            <WifiOff size={14} className="text-slate-400" /> Offline
          </div>
          <p className="text-2xl font-bold text-slate-400">{offlineCount}</p>
        </div>
      </div>

      {/* DTMS registration */}
      <div className="bg-white border border-border rounded-xl shadow-sm">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border gap-3">
          <div className="flex items-center gap-2">
            <Radio size={16} className="text-blue-500" />
            <h3 className="text-sm font-bold text-slate-900">Register DTMS</h3>
            <span className="text-xs text-slate-400 font-medium bg-slate-100 px-2 py-0.5 rounded-full hidden sm:inline">
              pre-provision for DPS mapping
            </span>
          </div>
          <button
            onClick={() => { setShowRegister(!showRegister); setRegError(""); }}
            className="flex items-center gap-1.5 text-xs font-bold text-slate-700 bg-slate-50 border border-border px-3 py-1.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
          >
            {showRegister ? <X size={14} /> : <Plus size={14} />}
            {showRegister ? "Close" : "New DTMS"}
          </button>
        </div>

        <div className="px-4 md:px-5 py-3">
          <p className="text-[11px] text-slate-500">
            DTMS units auto-register on their first heartbeat, so a new unit will appear here on its own.
            Register it in advance if you want to map DPS devices to it before it comes online.{" "}
            <Link href="/admin/phase-swappers" className="text-primary font-bold hover:underline">
              Register a DPS on Phase Swappers →
            </Link>
          </p>

          {regSuccess && (
            <div className="mt-3 p-2.5 bg-green-50 border border-green-200 rounded-lg text-xs text-green-700 flex items-center gap-2">
              <CheckCircle size={14} /> {regSuccess}
            </div>
          )}
          {regError && (
            <div className="mt-3 p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-600 flex items-start gap-2">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {regError}
            </div>
          )}

          {showRegister && (
            <div className="mt-3 p-4 bg-slate-50 border border-border rounded-lg space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-600 block mb-1">DTMS Device ID</label>
                  <input
                    value={regDeviceId}
                    onChange={e => setRegDeviceId(e.target.value)}
                    placeholder="e.g. DTMS-0001"
                    className="w-full text-xs border border-border rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-primary/20 font-mono"
                  />
                  <p className="text-[10px] text-slate-400 mt-1">Must match the ID the hardware sends</p>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600 block mb-1">Name / Site</label>
                  <input
                    value={regName}
                    onChange={e => setRegName(e.target.value)}
                    placeholder="e.g. Rashmi Feeder 3"
                    className="w-full text-xs border border-border rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600 block mb-1">Location</label>
                  <input
                    value={regLocation}
                    onChange={e => setRegLocation(e.target.value)}
                    placeholder="e.g. Chittorgarh"
                    className="w-full text-xs border border-border rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <Link
                  href="/admin/phase-swappers"
                  className="inline-flex items-center gap-1.5 text-[11px] font-bold text-primary hover:text-primary/80"
                >
                  <Link2 size={12} /> Registering a DPS instead? Use Phase Swappers →
                </Link>
                <button
                  onClick={handleRegisterDtms}
                  disabled={registering || !regDeviceId.trim()}
                  className="flex items-center justify-center gap-1.5 text-xs font-bold bg-primary text-white px-4 py-1.5 rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {registering ? <><RefreshCw size={13} className="animate-spin" /> Registering...</> : <><Plus size={13} /> Register DTMS</>}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Command Panel */}
      <div className="bg-white border border-border rounded-xl shadow-sm">
        <div className="flex items-center gap-2 px-5 py-4 border-b border-border">
          <Cpu size={16} className="text-primary" />
          <h3 className="text-sm font-bold text-slate-900">Remote Command</h3>
        </div>
        <div className="p-4 md:p-5">
          {error && (
            <div className="mb-3 p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-600 flex items-center gap-2">
              <AlertTriangle size={14} /> {error}
            </div>
          )}
          {success && (
            <div className="mb-3 p-2.5 bg-green-50 border border-green-200 rounded-lg text-xs text-green-700 flex items-center gap-2">
              <RefreshCw size={14} /> {success}
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-3">
            <div>
              <label className="text-xs font-medium text-slate-600 block mb-1">Device ID</label>
              <input
                list="device-ids"
                value={cmdDeviceId}
                onChange={e => setCmdDeviceId(e.target.value)}
                placeholder="e.g. 0xABCDEF123456"
                className="w-full text-xs border border-border rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-primary/20"
              />
              <datalist id="device-ids">
                {devices.map(d => (
                  <option key={d.deviceId} value={d.deviceId} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 block mb-1">Command</label>
              <select
                value={cmdType}
                onChange={e => setCmdType(e.target.value)}
                className="w-full text-xs border border-border rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-primary/20"
              >
                <option value="restart">Restart</option>
                <option value="ota">OTA Check</option>
                <option value="reset_energy">Reset Energy</option>
                <option value="sync_time">Sync Time</option>
                <option value="clear_logs">Clear Logs</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 block mb-1">
                {cmdType === "ota" ? "Version / Channel (JSON)" : "Params (JSON)"}
              </label>
              <input
                value={cmdParams}
                onChange={e => setCmdParams(e.target.value)}
                placeholder={cmdType === "ota" ? '{"channel":"stable"}' : '{"key": "value"}'}
                className="w-full text-xs border border-border rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-primary/20"
              />
            </div>
            <div className="flex items-end">
              <button
                onClick={sendCommand}
                disabled={sendingCmd || !cmdDeviceId.trim()}
                className="w-full flex items-center justify-center gap-1.5 text-xs font-bold bg-primary text-white px-3 py-1.5 rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50 cursor-pointer"
              >
                {sendingCmd ? <><RefreshCw size={14} className="animate-spin" /> Sending...</> : <><Cpu size={14} /> Send Command</>}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Device Table */}
      <div className="bg-white border border-border rounded-xl shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between px-5 py-4 border-b border-border gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <Monitor size={16} className="text-primary" />
            <h3 className="text-sm font-bold text-slate-900">Device Fleet</h3>
            <span className="text-xs text-slate-400 font-medium bg-slate-100 px-2 py-0.5 rounded-full">{devices.length} devices</span>
          </div>
          <div className="flex items-center gap-2">
            {(["ALL", "DTMS", "DPS"] as const).map((filter) => (
              <button
                key={filter}
                onClick={() => setTypeFilter(filter)}
                className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border transition-colors cursor-pointer ${
                  typeFilter === filter
                    ? "bg-primary text-white border-primary"
                    : "bg-white text-slate-500 border-border hover:bg-slate-50"
                }`}
              >
                {filter === "ALL" ? "All" : filter}
                <span className="ml-1 opacity-70">
                  {filter === "ALL" ? devices.length : filter === "DTMS" ? dtmsCount : dpsCount}
                </span>
              </button>
            ))}
            <button
              onClick={fetchDevices}
              className="flex items-center gap-1.5 text-xs font-bold text-slate-600 bg-slate-50 border border-border px-3 py-1.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <RefreshCw size={14} /> Refresh
            </button>
          </div>
        </div>

        {devices.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No devices registered. Devices auto-register when they send their first heartbeat or data.
          </div>
        ) : filteredDevices.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No {typeFilter} devices found. Type is shown when the backend reports <code className="font-mono">deviceType</code>.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500 font-semibold uppercase tracking-wider">
                  <th className="text-left px-5 py-3">Device ID</th>
                  <th className="text-left px-4 py-3">Type</th>
                  <th className="text-left px-4 py-3">Mapped DTMS</th>
                  <th className="text-left px-4 py-3">Status</th>
                  <th className="text-left px-4 py-3">FW Version</th>
                  <th className="text-left px-4 py-3">Signal</th>
                  <th className="text-left px-4 py-3">Uptime</th>
                  <th className="text-left px-4 py-3">Last Seen</th>
                  <th className="text-center px-4 py-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredDevices.map(d => {
                  const type = normalizeHardwareType(d.deviceType);
                  return (
                    <tr key={d._id || d.deviceId} className="hover:bg-slate-50 transition-colors">
                      <td className="px-5 py-3">
                        <span className="font-bold text-slate-900 font-mono text-[11px]">{d.deviceId}</span>
                        {d.name && <div className="text-[10px] text-slate-400 mt-0.5">{d.name}</div>}
                      </td>
                      <td className="px-4 py-3"><TypeBadge type={d.deviceType} /></td>
                      <td className="px-4 py-3">
                        {type === "DPS" ? (
                          d.dtmsId ? (
                            <span className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-slate-700">
                              <Link2 size={11} className="text-slate-400" /> {d.dtmsId}
                            </span>
                          ) : (
                            <span className="text-[10px] font-bold text-amber-600 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                              Not mapped
                            </span>
                          )
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5">
                          {statusDot(d.status)}
                          <span className={`font-bold capitalize ${
                            d.status === "online" ? "text-green-600" :
                            d.status === "fault" ? "text-red-600" :
                            "text-slate-400"
                          }`}>{d.status}</span>
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-600">v{d.firmwareVersion}</td>
                      <td className="px-4 py-3 text-slate-600">{rssiBars(d.rssi)}</td>
                      <td className="px-4 py-3 font-mono text-slate-600">{formatUptime(d.uptime)}</td>
                      <td className="px-4 py-3 text-slate-500">
                        {d.lastSeen ? new Date(d.lastSeen).toLocaleString() : "Never"}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            onClick={() => openEditDevice(d)}
                            className="inline-flex items-center gap-1 text-slate-400 hover:text-primary hover:bg-primary/5 px-2 py-1 rounded-lg transition-colors cursor-pointer"
                            title={`Edit ${d.deviceId}`}
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            onClick={() => toggleExpand(d.deviceId)}
                            className="inline-flex items-center gap-1 text-primary hover:bg-primary/5 px-2 py-1 rounded-lg transition-colors cursor-pointer"
                            title="Device details"
                          >
                            {expandedDevice === d.deviceId ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Expanded device details */}
        {expandedDevice && (
          <div className="border-t border-border bg-slate-50/50">
            {(() => {
              const d = devices.find(dev => dev.deviceId === expandedDevice);
              if (!d) return null;
              const type = normalizeHardwareType(d.deviceType);
              return (
                <div className="p-5 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                  <div className="space-y-2">
                    <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wider mb-2">Hardware</h4>
                    <div className="flex justify-between items-center py-1.5 px-2 bg-white rounded-lg border border-border">
                      <span className="text-slate-500">Device Type</span>
                      <TypeBadge type={d.deviceType} />
                    </div>
                    <div className="flex justify-between items-center py-1.5 px-2 bg-white rounded-lg border border-border gap-3">
                      <span className="text-slate-500">Location</span>
                      <span className="font-bold text-slate-900 text-right">{d.location || "Not set"}</span>
                    </div>
                    <div className="flex justify-between py-1.5 px-2 bg-white rounded-lg border border-border">
                      <span className="text-slate-500">Free Heap</span>
                      <span className="font-mono font-bold text-slate-900">{(d.freeHeap / 1024).toFixed(1)} KB</span>
                    </div>
                    <div className="flex justify-between py-1.5 px-2 bg-white rounded-lg border border-border">
                      <span className="text-slate-500">Boot Count</span>
                      <span className="font-mono font-bold text-slate-900">{d.bootCount}</span>
                    </div>
                    <div className="flex justify-between py-1.5 px-2 bg-white rounded-lg border border-border">
                      <span className="text-slate-500">IP Address</span>
                      <span className="font-mono font-bold text-slate-900">{d.ipAddress || "—"}</span>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wider mb-2">Network</h4>
                    <div className="flex justify-between py-1.5 px-2 bg-white rounded-lg border border-border">
                      <span className="text-slate-500">RSSI</span>
                      <span className="font-mono font-bold text-slate-900">{d.rssi} dBm</span>
                    </div>
                    <div className="flex justify-between py-1.5 px-2 bg-white rounded-lg border border-border">
                      <span className="text-slate-500">Network</span>
                      <span className="font-mono font-bold text-slate-900">{d.wifiStatus || "cellular"}</span>
                    </div>
                    <div className="flex justify-between py-1.5 px-2 bg-white rounded-lg border border-border">
                      <span className="text-slate-500">Restart Reason</span>
                      <span className="font-mono font-bold text-slate-900">{d.restartReason}</span>
                    </div>
                    {type === "DPS" && (
                      <div className="flex justify-between items-center py-1.5 px-2 bg-white rounded-lg border border-border">
                        <span className="text-slate-500">Mapped DTMS</span>
                        {d.dtmsId ? (
                          <span className="font-mono font-bold text-slate-900">{d.dtmsId}</span>
                        ) : (
                          <span className="font-bold text-amber-600">Not mapped</span>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="space-y-2">
                    <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wider mb-2">Actions</h4>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={() => openEditDevice(d)}
                        className="col-span-2 flex items-center justify-center gap-1.5 text-xs font-bold bg-primary text-white px-3 py-2 rounded-lg hover:bg-primary/90 transition-colors cursor-pointer"
                      >
                        <Pencil size={12} /> Edit device details
                      </button>
                      <button
                        onClick={() => { setCmdDeviceId(d.deviceId); setCmdType("restart"); }}
                        className="flex items-center justify-center gap-1.5 text-xs font-bold bg-slate-800 text-white px-3 py-2 rounded-lg hover:bg-slate-700 transition-colors cursor-pointer"
                      >
                        <RotateCcw size={12} /> Restart
                      </button>
                      <button
                        onClick={() => { setCmdDeviceId(d.deviceId); setCmdType("ota"); }}
                        className="flex items-center justify-center gap-1.5 text-xs font-bold bg-amber-500 text-white px-3 py-2 rounded-lg hover:bg-amber-600 transition-colors cursor-pointer"
                      >
                        <Download size={12} /> OTA
                      </button>
                      <button
                        onClick={() => { setCmdDeviceId(d.deviceId); setCmdType("reset_energy"); }}
                        className="flex items-center justify-center gap-1.5 text-xs font-bold bg-purple-500 text-white px-3 py-2 rounded-lg hover:bg-purple-600 transition-colors cursor-pointer"
                      >
                        <Zap size={12} /> Energy
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </div>

      {editingDeviceId && (
        <div
          className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4"
          onClick={() => { if (!savingEdit) setEditingDeviceId(null); }}
        >
          <div
            className="bg-white rounded-xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-border">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center">
                  <Pencil size={15} className="text-primary" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Edit device</h3>
                  <p className="text-[11px] text-slate-400 font-mono">{editingDeviceId}</p>
                </div>
              </div>
              <button
                onClick={() => { if (!savingEdit) setEditingDeviceId(null); }}
                className="text-slate-400 hover:text-slate-700 hover:bg-slate-100 p-1.5 rounded-lg transition-colors cursor-pointer"
                title="Close"
              >
                <X size={17} />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-600 block mb-1">Name / Site</label>
                  <input
                    value={editName}
                    onChange={(event) => setEditName(event.target.value)}
                    placeholder="e.g. Rashmi Feeder 3"
                    className="w-full text-xs border border-border rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600 block mb-1">Location</label>
                  <input
                    value={editLocation}
                    onChange={(event) => setEditLocation(event.target.value)}
                    placeholder="e.g. Chittorgarh"
                    className="w-full text-xs border border-border rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-slate-600 block mb-1">Hardware type</label>
                <select
                  value={editType}
                  onChange={(event) => {
                    const next = event.target.value as HardwareType | "UNSPECIFIED";
                    setEditType(next);
                    if (next !== "DPS") setEditDtmsId("");
                  }}
                  className="w-full text-xs border border-border rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-primary/20 font-bold"
                >
                  <option value="DTMS">DTMS - three-phase grid monitor</option>
                  <option value="DPS">DPS - single-phase phase swapper</option>
                  <option value="UNSPECIFIED">Unspecified</option>
                </select>
                <p className="text-[10px] text-slate-400 mt-1">
                  {editType === "DTMS"
                    ? "Reports all three phases plus neutral. It is not mapped to another monitor."
                    : editType === "DPS"
                      ? "Reports only its current phase. Map it to the DTMS whose grid it references."
                      : "Telemetry still appears on the dashboard, but typed auto-OTA firmware will not apply until a type is chosen."}
                </p>
              </div>

              {editType === "DPS" && (
                <div>
                  <label className="text-xs font-medium text-slate-600 block mb-1">Mapped DTMS</label>
                  <select
                    value={editDtmsId}
                    onChange={(event) => setEditDtmsId(event.target.value)}
                    className={`w-full text-xs border rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-primary/20 ${
                      editDtmsId ? "border-border" : "border-amber-300 bg-amber-50/40"
                    }`}
                  >
                    <option value="">Not mapped</option>
                    {editDtmsId && !dtmsOptions.some((device) => device.deviceId === editDtmsId) && (
                      <option value={editDtmsId}>{editDtmsId} (current)</option>
                    )}
                    {dtmsOptions.map((device) => (
                      <option key={device.deviceId} value={device.deviceId}>
                        {device.deviceId}{device.name ? ` - ${device.name}` : ""}
                        {normalizeHardwareType(device.deviceType) ? "" : " (untyped)"}
                      </option>
                    ))}
                  </select>
                  {dtmsOptions.length === 0 && (
                    <p className="text-[10px] text-amber-600 mt-1">
                      No DTMS is available yet. Register a DTMS above, then come back to map this DPS.
                    </p>
                  )}
                  {!editDtmsId && (
                    <p className="text-[10px] text-amber-600 mt-1">
                      Without a mapping, this DPS still works but cannot be tied to a DTMS grid reference.
                    </p>
                  )}
                </div>
              )}

              {editError && (
                <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-600 flex items-start gap-2">
                  <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {editError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  onClick={() => { if (!savingEdit) setEditingDeviceId(null); }}
                  disabled={savingEdit}
                  className="text-xs font-bold text-slate-600 px-3 py-1.5 rounded-lg hover:bg-slate-100 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSaveDevice}
                  disabled={savingEdit || !editingDeviceId}
                  className="flex items-center gap-1.5 text-xs font-bold bg-primary text-white px-4 py-1.5 rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {savingEdit ? <RefreshCw size={13} className="animate-spin" /> : <Save size={13} />}
                  {savingEdit ? "Saving..." : "Save changes"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
