"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import {
  Upload,
  Package,
  History,
  RefreshCw,
  CheckCircle,
  XCircle,
  AlertTriangle,
  Radio,
  Zap,
  Download,
} from "lucide-react";
import { normalizeHardwareType, type HardwareType } from "../lib/device-types";
import { expireAdminSession, isUnauthorized } from "../lib/admin-session";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";
const FIRMWARE_CHANNELS = ["stable", "beta", "rc"] as const;

interface FirmwareEntry {
  version: string;
  channel: string;
  filename: string;
  size: number;
  sha256: string;
  isLatest: boolean;
  changelog: string;
  minDeviceVersion: string;
  createdAt: string;
  createdBy: string;
  deviceType?: HardwareType | string | null;
  hardwareType?: HardwareType | string | null;
  type?: HardwareType | string | null;
}

interface OTAEvent {
  deviceId: string;
  fromVersion: string;
  toVersion: string;
  status: "success" | "failed" | "in_progress";
  detail: string;
  timestamp: string;
  deviceType?: HardwareType | string | null;
  hardwareType?: HardwareType | string | null;
}

type TypeFilter = "ALL" | HardwareType | "UNSPECIFIED";

function firmwareHardwareType(fw: FirmwareEntry): HardwareType | null {
  const explicit =
    normalizeHardwareType(fw.deviceType) ??
    normalizeHardwareType(fw.hardwareType) ??
    normalizeHardwareType(fw.type);
  if (explicit) return explicit;

  // Older records predate the deviceType field. Use obvious filename/version
  // markers when present rather than silently labelling them as the wrong type.
  const haystack = `${fw.version} ${fw.filename} ${fw.changelog}`.toLowerCase();
  if (haystack.includes("dtms")) return "DTMS";
  if (haystack.includes("dps") || haystack.includes("phase-swapper") || haystack.includes("swapper")) {
    return "DPS";
  }
  return null;
}

function compareVersions(a: string, b: string): number {
  const parse = (value: string) =>
    value
      .replace(/^v/i, "")
      .split(/[.+-]/)
      .map((part) => Number.parseInt(part, 10));
  const left = parse(a);
  const right = parse(b);
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i += 1) {
    const l = Number.isFinite(left[i]) ? left[i] : 0;
    const r = Number.isFinite(right[i]) ? right[i] : 0;
    if (l !== r) return l - r;
  }
  return 0;
}

function HardwareBadge({ type }: { type: HardwareType | null }) {
  if (type === "DTMS") {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-full">
        <Radio size={10} /> DTMS
      </span>
    );
  }
  if (type === "DPS") {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-purple-700 bg-purple-50 border border-purple-200 px-2 py-0.5 rounded-full">
        <Zap size={10} /> DPS
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-full">
      Unspecified
    </span>
  );
}

function filterButtonClass(active: boolean) {
  return `text-[11px] font-bold px-2.5 py-1 rounded-lg border transition-colors cursor-pointer ${
    active
      ? "bg-primary text-white border-primary"
      : "bg-white text-slate-500 border-border hover:bg-slate-50"
  }`;
}

export default function FirmwareManager() {
  const [firmwares, setFirmwares] = useState<FirmwareEntry[]>([]);
  const [otaEvents, setOtaEvents] = useState<OTAEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [eventsLoading, setEventsLoading] = useState(true);
  const [error, setError] = useState("");
  const [showUpload, setShowUpload] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("ALL");

  // Upload form
  const [fwDeviceType, setFwDeviceType] = useState<HardwareType>("DTMS");
  const [fwVersion, setFwVersion] = useState("");
  const [fwChannel, setFwChannel] = useState("stable");
  const [fwChangelog, setFwChangelog] = useState("");
  const [fwMinVersion, setFwMinVersion] = useState("0.0.0");
  const [fwFile, setFwFile] = useState<File | null>(null);

  const token = typeof window !== "undefined" ? localStorage.getItem("adminToken") : null;

  const fetchFirmwares = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API_URL}/api/iot/firmware/versions`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (isUnauthorized(res.status)) {
        expireAdminSession();
        return;
      }
      if (res.ok) {
        const d = await res.json();
        setFirmwares(d.firmwares || []);
        setError((prev) => (prev === "Failed to load firmware list" ? "" : prev));
      } else {
        setError("Failed to load firmware list");
      }
    } catch {
      setError("Failed to load firmware list");
    } finally {
      setLoading(false);
    }
  }, [token]);

  const fetchOTAEvents = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API_URL}/api/iot/firmware/ota-events?limit=30`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (isUnauthorized(res.status)) {
        expireAdminSession();
        return;
      }
      if (res.ok) {
        const d = await res.json();
        setOtaEvents(d.events || []);
      }
    } catch {} finally {
      setEventsLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchFirmwares();
    fetchOTAEvents();
  }, [fetchFirmwares, fetchOTAEvents]);

  // The backend marks exactly one target per (hardware type, channel). Mirror
  // that shape here so a beta build is never displayed as the stable target.
  const latestTargets = useMemo(() => {
    const targets: Record<HardwareType, Partial<Record<string, FirmwareEntry>>> = {
      DTMS: {},
      DPS: {},
    };
    for (const fw of firmwares) {
      const type = firmwareHardwareType(fw);
      if (!type) continue;
      const channel = fw.channel || "stable";
      const current = targets[type][channel];
      if (!current || compareVersions(fw.version, current.version) > 0) {
        targets[type][channel] = fw;
      }
    }
    return targets;
  }, [firmwares]);

  const counts = useMemo(() => {
    let dtms = 0;
    let dps = 0;
    let unspecified = 0;
    for (const fw of firmwares) {
      const type = firmwareHardwareType(fw);
      if (type === "DTMS") dtms += 1;
      else if (type === "DPS") dps += 1;
      else unspecified += 1;
    }
    return { dtms, dps, unspecified };
  }, [firmwares]);

  const visibleFirmwares = useMemo(() => {
    return firmwares.filter((fw) => {
      if (typeFilter === "ALL") return true;
      const type = firmwareHardwareType(fw);
      if (typeFilter === "UNSPECIFIED") return type === null;
      return type === typeFilter;
    });
  }, [firmwares, typeFilter]);

  const handleUpload = async () => {
    if (!token || !fwFile || !fwVersion.trim()) return;
    setUploading(true);
    setError("");

    try {
      const reader = new FileReader();
      reader.onload = async (e) => {
        const base64 = (e.target?.result as string).split(",")[1];
        const res = await fetch(`${API_URL}/api/iot/firmware/upload`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            version: fwVersion.trim(),
            deviceType: fwDeviceType,
            channel: fwChannel,
            binary_base64: base64,
            changelog: fwChangelog.trim(),
            minDeviceVersion: fwMinVersion.trim()
          })
        });
        if (isUnauthorized(res.status)) {
          expireAdminSession();
          setUploading(false);
          return;
        }
        if (res.ok) {
          setShowUpload(false);
          setFwDeviceType("DTMS");
          setFwVersion("");
          setFwChannel("stable");
          setFwChangelog("");
          setFwMinVersion("0.0.0");
          setFwFile(null);
          fetchFirmwares();
        } else {
          const d = await res.json();
          setError(d.error || "Upload failed");
        }
        setUploading(false);
      };
      reader.readAsDataURL(fwFile);
    } catch {
      setError("Upload failed");
      setUploading(false);
    }
  };

  const handleDelete = async (fw: FirmwareEntry) => {
    const type = firmwareHardwareType(fw);
    if (!token || !confirm(`Delete ${type ?? "unspecified"} firmware v${fw.version}?`)) return;
    try {
      // Always scope the delete by hardware type. An empty value targets
      // unspecified legacy firmware instead of deleting the first match.
      const query = `?deviceType=${encodeURIComponent(type ?? "")}`;
      const res = await fetch(`${API_URL}/api/iot/firmware/${encodeURIComponent(fw.version)}${query}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
      if (isUnauthorized(res.status)) {
        expireAdminSession();
        return;
      }
      if (res.ok) {
        setError("");
        fetchFirmwares();
      } else {
        const d = await res.json();
        setError(d.error || "Delete failed");
      }
    } catch {
      setError("Delete failed");
    }
  };

  const formatBytes = (b: number) => (b / 1024).toFixed(1) + " KB";

  const statusIcon = (s: string) => {
    switch (s) {
      case "success": return <CheckCircle size={14} className="text-green-500" />;
      case "failed": return <XCircle size={14} className="text-red-500" />;
      case "in_progress": return <RefreshCw size={14} className="text-amber-500 animate-spin" />;
      default: return <AlertTriangle size={14} className="text-slate-400" />;
    }
  };

  const eventType = (event: OTAEvent): HardwareType | null => {
    const explicit = normalizeHardwareType(event.deviceType) ?? normalizeHardwareType(event.hardwareType);
    if (explicit) return explicit;
    const matchingTypes = new Set(
      firmwares
        .filter((fw) => fw.version === event.toVersion)
        .map(firmwareHardwareType)
        .filter((type): type is HardwareType => type !== null)
    );
    // If the same version exists for both hardware types, do not guess.
    return matchingTypes.size === 1 ? Array.from(matchingTypes)[0] : null;
  };

  return (
    <div className="space-y-6">
      {/* Auto-OTA scope */}
      <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-4 flex items-start gap-3">
        <Download size={18} className="text-blue-600 mt-0.5 shrink-0" />
        <div>
          <p className="text-sm font-bold text-blue-900">Automatic OTA, scoped by hardware type</p>
          <p className="text-xs text-blue-700/80 mt-0.5">
            DTMS and DPS devices check for updates independently. The highest version per hardware type and
            channel is that channel&apos;s auto-OTA target. Devices on an older version install it automatically;
            no manual OTA push is required.
          </p>
        </div>
      </div>

      {/* Per-type auto-OTA targets */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="bg-white border border-border rounded-xl p-4 shadow-sm">
          <div className="flex items-center gap-2 text-xs text-slate-500 font-medium mb-1">
            <Radio size={14} className="text-blue-500" /> DTMS auto-OTA target
          </div>
          {FIRMWARE_CHANNELS.some((channel) => latestTargets.DTMS[channel]) ? (
            <div className="space-y-1">
              {FIRMWARE_CHANNELS.map((channel) => {
                const target = latestTargets.DTMS[channel];
                if (!target) return null;
                return (
                  <div key={channel} className="flex items-center gap-2">
                    <span className="w-14 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {channel}
                    </span>
                    <p className="text-lg font-bold text-slate-900 font-mono">v{target.version}</p>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-sm font-bold text-slate-400">No DTMS firmware yet</p>
          )}
        </div>
        <div className="bg-white border border-border rounded-xl p-4 shadow-sm">
          <div className="flex items-center gap-2 text-xs text-slate-500 font-medium mb-1">
            <Zap size={14} className="text-purple-500" /> DPS auto-OTA target
          </div>
          {FIRMWARE_CHANNELS.some((channel) => latestTargets.DPS[channel]) ? (
            <div className="space-y-1">
              {FIRMWARE_CHANNELS.map((channel) => {
                const target = latestTargets.DPS[channel];
                if (!target) return null;
                return (
                  <div key={channel} className="flex items-center gap-2">
                    <span className="w-14 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {channel}
                    </span>
                    <p className="text-lg font-bold text-slate-900 font-mono">v{target.version}</p>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-sm font-bold text-slate-400">No DPS firmware yet</p>
          )}
        </div>
      </div>

      {/* Firmware Versions */}
      <div className="bg-white border border-border rounded-xl shadow-sm">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <div className="flex items-center gap-2">
            <Package size={16} className="text-primary" />
            <h3 className="text-sm font-bold text-slate-900">Firmware Versions</h3>
            <span className="text-xs text-slate-400 font-medium bg-slate-100 px-2 py-0.5 rounded-full">{firmwares.length} versions</span>
          </div>
          <button
            onClick={() => setShowUpload(!showUpload)}
            className="flex items-center gap-1.5 text-xs font-bold bg-primary text-white px-3 py-1.5 rounded-lg hover:bg-primary/90 transition-colors cursor-pointer"
          >
            <Upload size={14} /> Upload New
          </button>
        </div>

        <div className="flex items-center gap-2 px-5 py-2.5 border-b border-border bg-slate-50/60 flex-wrap">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Hardware</span>
          {(["ALL", "DTMS", "DPS", "UNSPECIFIED"] as const).map((filter) => (
            <button
              key={filter}
              onClick={() => setTypeFilter(filter)}
              className={filterButtonClass(typeFilter === filter)}
            >
              {filter === "ALL" ? "All" : filter === "UNSPECIFIED" ? "Unspecified" : filter}
              <span className="ml-1 opacity-70">
                {filter === "ALL"
                  ? firmwares.length
                  : filter === "DTMS"
                    ? counts.dtms
                    : filter === "DPS"
                      ? counts.dps
                      : counts.unspecified}
              </span>
            </button>
          ))}
          <span className="ml-auto text-[10px] text-slate-400 hidden sm:inline">
            Latest version per type = auto-OTA target
          </span>
        </div>

        {error && (
          <div className="mx-5 mt-3 p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-600">{error}</div>
        )}

        {showUpload && (
          <div className="mx-5 my-3 p-4 bg-slate-50 border border-border rounded-lg space-y-3">
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-600 block mb-1">Hardware Type</label>
                <select
                  value={fwDeviceType}
                  onChange={e => setFwDeviceType(e.target.value as HardwareType)}
                  className="w-full text-xs border border-border rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-primary/20 font-bold"
                >
                  <option value="DTMS">DTMS — 3-phase monitor</option>
                  <option value="DPS">DPS — phase swapper</option>
                </select>
                <p className="text-[10px] text-slate-400 mt-1">Auto-OTA is scoped to this type</p>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 block mb-1">Version (semver)</label>
                <input
                  value={fwVersion}
                  onChange={e => setFwVersion(e.target.value)}
                  placeholder="e.g. 2.1.0"
                  className="w-full text-xs border border-border rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 block mb-1">Channel</label>
                <select
                  value={fwChannel}
                  onChange={e => setFwChannel(e.target.value)}
                  className="w-full text-xs border border-border rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-primary/20"
                >
                  <option value="stable">Stable</option>
                  <option value="beta">Beta</option>
                  <option value="rc">Release Candidate</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 block mb-1">Min Device Version</label>
                <input
                  value={fwMinVersion}
                  onChange={e => setFwMinVersion(e.target.value)}
                  placeholder="0.0.0"
                  className="w-full text-xs border border-border rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 block mb-1">Firmware Binary (.bin)</label>
                <input
                  type="file"
                  accept=".bin"
                  onChange={e => setFwFile(e.target.files?.[0] || null)}
                  className="w-full text-xs border border-border rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-primary/20 file:mr-2 file:py-0.5 file:px-2 file:rounded file:border-0 file:text-xs file:bg-primary/10 file:text-primary"
                />
              </div>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 block mb-1">Changelog</label>
              <textarea
                value={fwChangelog}
                onChange={e => setFwChangelog(e.target.value)}
                placeholder="What's new in this release?"
                rows={2}
                className="w-full text-xs border border-border rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-primary/20 resize-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowUpload(false)}
                className="text-xs font-bold text-slate-600 px-3 py-1.5 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleUpload}
                disabled={uploading || !fwVersion.trim() || !fwFile}
                className="flex items-center gap-1.5 text-xs font-bold bg-primary text-white px-3 py-1.5 rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50 cursor-pointer"
              >
                {uploading ? <><RefreshCw size={14} className="animate-spin" /> Uploading...</> : <><Upload size={14} /> Upload {fwDeviceType}</>}
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <div className="p-8 text-center text-xs text-slate-400">Loading firmware versions...</div>
        ) : firmwares.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">No firmware versions uploaded. Click &quot;Upload New&quot; to add one.</div>
        ) : visibleFirmwares.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No {typeFilter === "UNSPECIFIED" ? "unspecified" : typeFilter} firmware versions. Upload one with the
            matching hardware type, or use the All filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500 font-semibold uppercase tracking-wider">
                  <th className="text-left px-5 py-3">Version</th>
                  <th className="text-left px-4 py-3">Hardware</th>
                  <th className="text-left px-4 py-3">Channel</th>
                  <th className="text-left px-4 py-3">Size</th>
                  <th className="text-left px-4 py-3">SHA256</th>
                  <th className="text-left px-4 py-3">Status</th>
                  <th className="text-left px-4 py-3">Changelog</th>
                  <th className="text-left px-4 py-3">Uploaded</th>
                  <th className="text-right px-5 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visibleFirmwares.map((fw, index) => {
                  const type = firmwareHardwareType(fw);
                  const isLatestForType = fw.isLatest;
                  return (
                    <tr key={`${fw.version}-${type ?? "unspecified"}-${index}`} className="hover:bg-slate-50 transition-colors">
                      <td className="px-5 py-3 font-bold text-slate-900 font-mono">v{fw.version}</td>
                      <td className="px-4 py-3"><HardwareBadge type={type} /></td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold ${
                          fw.channel === "stable" ? "bg-green-50 text-green-700" :
                          fw.channel === "beta" ? "bg-amber-50 text-amber-700" :
                          "bg-blue-50 text-blue-700"
                        }`}>
                          {fw.channel}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-600 font-mono">{formatBytes(fw.size)}</td>
                      <td className="px-4 py-3 text-slate-400 font-mono text-[10px] max-w-[120px] truncate" title={fw.sha256}>{(fw.sha256 || "").substring(0, 16)}...</td>
                      <td className="px-4 py-3">
                        {isLatestForType ? (
                          <span className="inline-flex items-center gap-1 text-green-600 font-bold">
                            <CheckCircle size={12} /> Auto-OTA target
                          </span>
                        ) : (
                          <span className="text-slate-400">Archived</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-500 max-w-[180px] truncate">{fw.changelog || "—"}</td>
                      <td className="px-4 py-3 text-slate-500">{new Date(fw.createdAt).toLocaleDateString()}</td>
                      <td className="px-5 py-3 text-right">
                        <button
                          onClick={() => handleDelete(fw)}
                          className="text-red-400 hover:text-red-600 hover:bg-red-50 p-1.5 rounded-lg transition-colors cursor-pointer"
                          title={`Delete ${type ?? "unspecified"} v${fw.version}`}
                        >
                          <XCircle size={12} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* OTA Event History */}
      <div className="bg-white border border-border rounded-xl shadow-sm">
        <div className="flex items-center gap-2 px-5 py-4 border-b border-border">
          <History size={16} className="text-primary" />
          <h3 className="text-sm font-bold text-slate-900">OTA Update History</h3>
          <span className="text-xs text-slate-400 font-medium bg-slate-100 px-2 py-0.5 rounded-full">{otaEvents.length} events</span>
          <button onClick={fetchOTAEvents} className="ml-auto text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer">
            <RefreshCw size={14} />
          </button>
        </div>

        {eventsLoading ? (
          <div className="p-8 text-center text-xs text-slate-400">Loading OTA events...</div>
        ) : otaEvents.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">No OTA update events recorded yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500 font-semibold uppercase tracking-wider">
                  <th className="text-left px-5 py-3">Device ID</th>
                  <th className="text-left px-4 py-3">Hardware</th>
                  <th className="text-left px-4 py-3">From</th>
                  <th className="text-left px-4 py-3">To</th>
                  <th className="text-left px-4 py-3">Status</th>
                  <th className="text-left px-4 py-3">Detail</th>
                  <th className="text-left px-4 py-3">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {otaEvents.map((ev, i) => (
                  <tr key={i} className="hover:bg-slate-50 transition-colors">
                    <td className="px-5 py-3 font-mono text-slate-900 font-medium">{(ev.deviceId || "").substring(0, 12)}</td>
                    <td className="px-4 py-3"><HardwareBadge type={eventType(ev)} /></td>
                    <td className="px-4 py-3 font-mono text-slate-600">v{ev.fromVersion}</td>
                    <td className="px-4 py-3 font-mono text-slate-600">{ev.toVersion ? `v${ev.toVersion}` : "—"}</td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-1">
                        {statusIcon(ev.status)}
                        <span className="capitalize">{ev.status === "in_progress" ? "In Progress" : ev.status}</span>
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-500 max-w-[200px] truncate">{ev.detail || "—"}</td>
                    <td className="px-4 py-3 text-slate-500">{new Date(ev.timestamp).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
