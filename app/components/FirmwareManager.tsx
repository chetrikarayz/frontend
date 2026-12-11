"use client";

import { useState } from "react";
import { Upload, Package, History, RefreshCw, CheckCircle, XCircle, AlertTriangle } from "lucide-react";
import { apiJson, errorMessage, query, seg } from "../lib/api";
import { usePolling } from "../lib/hooks";

type HardwareType = "DTMS" | "DPS";

interface FirmwareEntry {
  _id?: string;
  version: string;
  deviceType: HardwareType | null;
  channel: string;
  filename: string;
  size: number;
  sha256?: string;
  isLatest: boolean;
  changelog: string;
  minDeviceVersion: string;
  createdAt: string;
  createdBy: string;
}

interface OTAEvent {
  _id?: string;
  deviceId: string;
  fromVersion: string;
  toVersion: string;
  status: "success" | "failed" | "in_progress" | "downloading";
  detail: string;
  timestamp: string;
}

const SEMVER_RE = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;

/** Reads a File as base64 without the data-URL prefix. Rejects on read errors. */
function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(reader.error || new Error("Could not read file"));
    reader.readAsDataURL(file);
  });
}

export default function FirmwareManager() {
  const [firmwares, setFirmwares] = useState<FirmwareEntry[]>([]);
  const [otaEvents, setOtaEvents] = useState<OTAEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [eventsLoading, setEventsLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showUpload, setShowUpload] = useState(false);
  const [uploading, setUploading] = useState(false);

  // Upload form
  const [fwVersion, setFwVersion] = useState("");
  // DTMS and DPS devices only receive firmware of their own type; an untyped
  // upload (what this form used to send) is only offered to untyped legacy
  // devices, so it never reached a typed board.
  const [fwDeviceType, setFwDeviceType] = useState<HardwareType>("DTMS");
  const [fwChannel, setFwChannel] = useState("stable");
  const [fwChangelog, setFwChangelog] = useState("");
  const [fwMinVersion, setFwMinVersion] = useState("0.0.0");
  const [fwFile, setFwFile] = useState<File | null>(null);

  const fetchFirmwares = async (signal?: AbortSignal) => {
    try {
      const d = await apiJson<{ firmwares?: FirmwareEntry[] }>("/api/iot/firmware/versions", { signal });
      setFirmwares(d.firmwares || []);
    } catch (err) {
      setError(errorMessage(err, "Failed to load firmware list"));
    } finally {
      setLoading(false);
    }
  };

  const fetchOTAEvents = async (signal?: AbortSignal) => {
    try {
      const d = await apiJson<{ events?: OTAEvent[] }>(`/api/iot/firmware/ota-events${query({ limit: 30 })}`, { signal });
      setOtaEvents(d.events || []);
    } catch (err) {
      setError(errorMessage(err, "Failed to load OTA history"));
    } finally {
      setEventsLoading(false);
    }
  };

  usePolling(fetchFirmwares, 60000);
  usePolling(fetchOTAEvents, 15000);

  const versionError = fwVersion.trim() && !SEMVER_RE.test(fwVersion.trim())
    ? "Use MAJOR.MINOR.PATCH, e.g. 2.3.0" : "";
  const minVersionError = fwMinVersion.trim() && !SEMVER_RE.test(fwMinVersion.trim())
    ? "Use MAJOR.MINOR.PATCH" : "";

  const handleUpload = async () => {
    if (!fwFile || !fwVersion.trim() || versionError || minVersionError) return;
    setUploading(true);
    setError("");
    setNotice("");
    try {
      const binary_base64 = await fileToBase64(fwFile);
      const d = await apiJson<{ message?: string }>("/api/iot/firmware/upload", {
        method: "POST",
        body: {
          version: fwVersion.trim(),
          deviceType: fwDeviceType,
          channel: fwChannel,
          binary_base64,
          changelog: fwChangelog.trim(),
          minDeviceVersion: fwMinVersion.trim() || "0.0.0",
        },
      });
      setShowUpload(false);
      setFwVersion("");
      setFwChannel("stable");
      setFwChangelog("");
      setFwMinVersion("0.0.0");
      setFwFile(null);
      setNotice(d.message || "Firmware uploaded");
      fetchFirmwares();
    } catch (err) {
      setError(errorMessage(err, "Upload failed"));
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (fw: FirmwareEntry) => {
    const label = `${fw.deviceType || "untyped"} v${fw.version}`;
    if (!window.confirm(`Delete firmware ${label}?`)) return;
    setError("");
    try {
      // An explicit empty deviceType targets the untyped record, so a DTMS or
      // DPS build with the same version number is never deleted by mistake.
      await apiJson(`/api/iot/firmware/${seg(fw.version)}?deviceType=${seg(fw.deviceType || "")}`, { method: "DELETE" });
      fetchFirmwares();
    } catch (err) {
      setError(errorMessage(err, "Delete failed"));
    }
  };

  const formatBytes = (b: number) => (b / 1024).toFixed(1) + " KB";

  const statusIcon = (s: string) => {
    switch (s) {
      case "success": return <CheckCircle size={14} className="text-green-500" />;
      case "failed": return <XCircle size={14} className="text-red-500" />;
      case "in_progress":
      case "downloading": return <RefreshCw size={14} className="text-amber-500 animate-spin" />;
      default: return <AlertTriangle size={14} className="text-slate-400" />;
    }
  };

  return (
    <div className="space-y-6">
      {/* Firmware Versions */}
      <div className="bg-surface border border-border rounded-xl shadow-sm">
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

        {error && (
          <div role="alert" className="mx-5 mt-3 p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-600">{error}</div>
        )}
        {notice && (
          <div role="status" className="mx-5 mt-3 p-2.5 bg-green-50 border border-green-200 rounded-lg text-xs text-green-700">{notice}</div>
        )}

        {showUpload && (
          <div className="mx-5 my-3 p-4 bg-slate-50 border border-border rounded-lg space-y-3">
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              <div>
                <label htmlFor="fw-type" className="text-xs font-medium text-slate-600 block mb-1">Hardware</label>
                <select
                  id="fw-type"
                  value={fwDeviceType}
                  onChange={e => setFwDeviceType(e.target.value as HardwareType)}
                  className="w-full text-xs border border-border rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-primary/20"
                >
                  <option value="DTMS">DTMS (grid monitor)</option>
                  <option value="DPS">DPS (phase swapper)</option>
                </select>
              </div>
              <div>
                <label htmlFor="fw-version" className="text-xs font-medium text-slate-600 block mb-1">Version (semver)</label>
                <input
                  id="fw-version"
                  value={fwVersion}
                  onChange={e => setFwVersion(e.target.value)}
                  placeholder="e.g. 2.1.0"
                  aria-invalid={!!versionError}
                  aria-describedby={versionError ? "fw-version-error" : undefined}
                  className="w-full text-xs border border-border rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-primary/20"
                />
                {versionError && <p id="fw-version-error" className="text-[10px] text-red-600 mt-1">{versionError}</p>}
              </div>
              <div>
                <label htmlFor="fw-channel" className="text-xs font-medium text-slate-600 block mb-1">Channel</label>
                <select
                  id="fw-channel"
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
                <label htmlFor="fw-min" className="text-xs font-medium text-slate-600 block mb-1">Min Device Version</label>
                <input
                  id="fw-min"
                  value={fwMinVersion}
                  onChange={e => setFwMinVersion(e.target.value)}
                  placeholder="0.0.0"
                  aria-invalid={!!minVersionError}
                  className="w-full text-xs border border-border rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-primary/20"
                />
                {minVersionError && <p className="text-[10px] text-red-600 mt-1">{minVersionError}</p>}
              </div>
              <div>
                <label htmlFor="fw-file" className="text-xs font-medium text-slate-600 block mb-1">Firmware Binary (.bin)</label>
                <input
                  id="fw-file"
                  type="file"
                  accept=".bin"
                  onChange={e => setFwFile(e.target.files?.[0] || null)}
                  className="w-full text-xs border border-border rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-primary/20 file:mr-2 file:py-0.5 file:px-2 file:rounded file:border-0 file:text-xs file:bg-primary/10 file:text-primary"
                />
              </div>
            </div>
            <div>
              <label htmlFor="fw-changelog" className="text-xs font-medium text-slate-600 block mb-1">Changelog</label>
              <textarea
                id="fw-changelog"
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
                disabled={uploading || !fwVersion.trim() || !fwFile || !!versionError || !!minVersionError}
                className="flex items-center gap-1.5 text-xs font-bold bg-primary text-white px-3 py-1.5 rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50 cursor-pointer"
              >
                {uploading ? <><RefreshCw size={14} className="animate-spin" /> Uploading...</> : <><Upload size={14} /> Upload</>}
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <div className="p-8 text-center text-xs text-slate-400">Loading firmware versions...</div>
        ) : firmwares.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">No firmware versions uploaded. Click &quot;Upload New&quot; to add one.</div>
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
                {firmwares.map(fw => (
                  <tr key={fw._id || `${fw.deviceType}-${fw.version}`} className="hover:bg-slate-50 transition-colors">
                    <td className="px-5 py-3 font-bold text-slate-900 font-mono">v{fw.version}</td>
                    <td className="px-4 py-3 text-slate-600 font-bold">{fw.deviceType || <span className="text-slate-400 font-normal">untyped</span>}</td>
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
                    <td className="px-4 py-3 text-slate-400 font-mono text-[10px] max-w-[120px] truncate" title={fw.sha256}>{fw.sha256 ? `${fw.sha256.substring(0, 16)}…` : "—"}</td>
                    <td className="px-4 py-3">
                      {fw.isLatest ? (
                        <span className="inline-flex items-center gap-1 text-green-600 font-bold">
                          <CheckCircle size={12} /> Latest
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
                        title="Delete"
                        aria-label={`Delete ${fw.deviceType || "untyped"} firmware v${fw.version}`}
                      >
                        <XCircle size={12} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* OTA Event History */}
      <div className="bg-surface border border-border rounded-xl shadow-sm">
        <div className="flex items-center gap-2 px-5 py-4 border-b border-border">
          <History size={16} className="text-primary" />
          <h3 className="text-sm font-bold text-slate-900">OTA Update History</h3>
          <span className="text-xs text-slate-400 font-medium bg-slate-100 px-2 py-0.5 rounded-full">{otaEvents.length} events</span>
          <button onClick={() => fetchOTAEvents()} aria-label="Refresh OTA history" className="ml-auto text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer">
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
                  <th className="text-left px-4 py-3">From</th>
                  <th className="text-left px-4 py-3">To</th>
                  <th className="text-left px-4 py-3">Status</th>
                  <th className="text-left px-4 py-3">Detail</th>
                  <th className="text-left px-4 py-3">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {otaEvents.map((ev, i) => (
                  <tr key={ev._id || i} className="hover:bg-slate-50 transition-colors">
                    <td className="px-5 py-3 font-mono text-slate-900 font-medium">{ev.deviceId.substring(0, 12)}</td>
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
