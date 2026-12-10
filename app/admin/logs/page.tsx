"use client";

import { useCallback, useState } from "react";
import { FileText, Download, Trash2, RefreshCw, ChevronLeft, ChevronRight, Columns } from "lucide-react";
import AdminShell from "../../components/AdminShell";
import DangerDialog from "../../components/DangerDialog";
import { apiJson, downloadFile, errorMessage, isAbortError, query } from "../../lib/api";
import { usePolling, useSession } from "../../lib/hooks";
import { normalizeDeviceList, type DeviceInfo } from "../../lib/devices";

interface LogEntry {
  timestamp: string;
  timestamp_display: string;
  [key: string]: string | number;
}

interface LogsResponse {
  data?: LogEntry[];
  total?: number;
  totalPages?: number;
}

const ALL_FIELDS = [
  { key: "timestamp_display", label: "Timestamp" },
  { key: "v1(V)", label: "V1 (V)" },
  { key: "i1(A)", label: "I1 (A)" },
  { key: "p1(W)", label: "P1 (W)" },
  { key: "e1(kWh)", label: "E1 (kWh)" },
  { key: "f1(Hz)", label: "F1 (Hz)" },
  { key: "pf1", label: "PF1" },
  { key: "v2(V)", label: "V2 (V)" },
  { key: "i2(A)", label: "I2 (A)" },
  { key: "p2(W)", label: "P2 (W)" },
  { key: "e2(kWh)", label: "E2 (kWh)" },
  { key: "f2(Hz)", label: "F2 (Hz)" },
  { key: "pf2", label: "PF2" },
  { key: "v3(V)", label: "V3 (V)" },
  { key: "i3(A)", label: "I3 (A)" },
  { key: "p3(W)", label: "P3 (W)" },
  { key: "e3(kWh)", label: "E3 (kWh)" },
  { key: "f3(Hz)", label: "F3 (Hz)" },
  { key: "pf3", label: "PF3" },
  { key: "i_n(A)", label: "IN (A)" },
];

const PAGE_SIZE = 20;

export default function AdminLogs() {
  const session = useSession();
  const ready = !!session;
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [deviceList, setDeviceList] = useState<DeviceInfo[]>([]);
  const [selectedDevice, setSelectedDevice] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [page, setPage] = useState(0);
  const [visibleCols, setVisibleCols] = useState<Set<string>>(new Set(ALL_FIELDS.map(f => f.key)));
  const [showColPicker, setShowColPicker] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const visibleFields = ALL_FIELDS.filter(f => visibleCols.has(f.key));

  usePolling(async (signal) => {
    const d = await apiJson<{ devices?: unknown[]; activeDevices?: unknown[] }>("/api/iot/active-devices", { signal });
    const devices = normalizeDeviceList(d.devices || d.activeDevices || []);
    setDeviceList(devices);
    setSelectedDevice(cur => cur || devices[0]?.deviceId || "");
    if (devices.length === 0) setLoading(false);
  }, ready ? 30000 : null);

  const isoOrEmpty = (local: string) => (local ? new Date(local).toISOString() : "");

  // Logs for the current device, page and date filter; refreshed every 5 s.
  // A filter change restarts the poll on page 0 in one step (it used to fetch
  // the old page first and then reset).
  usePolling(async (signal) => {
    if (!selectedDevice) return;
    try {
      const d = await apiJson<LogsResponse>(`/api/iot/logs${query({
        device_id: selectedDevice,
        page,
        pageSize: PAGE_SIZE,
        from: isoOrEmpty(fromDate),
        to: isoOrEmpty(toDate),
      })}`, { signal });
      setLogs(d.data || []);
      setTotal(d.total || 0);
      setTotalPages(d.totalPages || 0);
      setError("");
    } catch (err) {
      if (isAbortError(err)) return;
      setError(errorMessage(err, "Failed to load logs"));
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, ready ? 5000 : null, `${selectedDevice}|${page}|${fromDate}|${toDate}`);

  const changeFilter = (apply: () => void) => {
    apply();
    setPage(0);
    setLoading(true);
  };

  const toggleCol = (key: string) => {
    setVisibleCols(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  const handleExport = async () => {
    try {
      await downloadFile(
        `/api/iot/export-csv${query({ device_id: selectedDevice, from: isoOrEmpty(fromDate), to: isoOrEmpty(toDate) })}`,
        `device_${selectedDevice}_data.csv`
      );
    } catch (err) {
      setError(errorMessage(err, "CSV export failed"));
    }
  };

  // Deleting a device's data now needs the danger-zone password, like the
  // other destructive actions; it used to be a plain confirm().
  const handleReset = async (dangerToken: string) => {
    setConfirmReset(false);
    try {
      await apiJson("/api/iot/reset-csv", { method: "POST", body: { device_id: selectedDevice }, dangerToken });
      setLogs([]);
      setTotal(0);
      setTotalPages(0);
    } catch (err) {
      setError(errorMessage(err, "Reset failed"));
    }
  };

  const closeReset = useCallback(() => setConfirmReset(false), []);

  return (
    <AdminShell title="Telemetry Logs" icon={FileText}>
      {(session) => (
        <>
            {/* Device Selector Bar */}
            <div className="bg-surface border border-border rounded-xl px-4 md:px-5 py-3 shadow-sm mb-4 md:mb-6 flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <label htmlFor="logs-device" className="text-xs font-bold text-slate-500 uppercase tracking-wider">Device</label>
                <select
                  id="logs-device"
                  value={selectedDevice}
                  onChange={(e) => changeFilter(() => setSelectedDevice(e.target.value))}
                  className="text-xs md:text-sm font-bold bg-slate-50 border border-border px-2 md:px-3 py-1.5 rounded-lg text-slate-900 cursor-pointer outline-none hover:bg-slate-100 transition-colors focus:ring-2 focus:ring-primary/20 focus:border-primary font-mono"
                >
                  {deviceList.length === 0 && <option value="">No devices yet</option>}
                  {deviceList.map((s) => (
                    <option key={s.deviceId} value={s.deviceId}>{s.deviceId}</option>
                  ))}
                </select>
              </div>
              <span className="text-xs md:text-sm text-slate-500 font-medium bg-slate-100 px-2 md:px-3 py-1.5 rounded-lg ml-auto">{total} entries</span>
            </div>

            <div className="bg-surface border text-sm border-border mb-4 md:mb-6 p-4 md:p-5 rounded-xl shadow-sm shadow-slate-200/50 flex flex-col sm:flex-row flex-wrap items-start sm:items-center gap-4 md:gap-6">
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 w-full sm:w-auto">
                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <label htmlFor="logs-from" className="text-xs md:text-sm text-slate-500 font-bold shrink-0">From:</label>
                  <input
                    id="logs-from"
                    type="datetime-local"
                    value={fromDate}
                    onChange={(e) => changeFilter(() => setFromDate(e.target.value))}
                    className="text-xs md:text-sm bg-slate-50 border border-border px-2 md:px-3 py-2 rounded-lg text-slate-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all w-full sm:w-auto"
                  />
                </div>
                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <label htmlFor="logs-to" className="text-xs md:text-sm text-slate-500 font-bold shrink-0">To:</label>
                  <input
                    id="logs-to"
                    type="datetime-local"
                    value={toDate}
                    onChange={(e) => changeFilter(() => setToDate(e.target.value))}
                    className="text-xs md:text-sm bg-slate-50 border border-border px-2 md:px-3 py-2 rounded-lg text-slate-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all w-full sm:w-auto"
                  />
                </div>
              </div>
              {(fromDate || toDate) && (
                <button
                  onClick={() => changeFilter(() => { setFromDate(""); setToDate(""); })}
                  className="text-xs md:text-sm font-bold text-slate-500 underline hover:text-primary transition-colors cursor-pointer"
                >
                  Clear Filters
                </button>
              )}
            </div>

            <div className="bg-surface border border-border mb-4 md:mb-6 p-4 md:p-5 rounded-xl shadow-sm shadow-slate-200/50 flex items-center gap-3 md:gap-4 flex-wrap">
              <div className="relative">
                <button
                  onClick={() => setShowColPicker(!showColPicker)}
                  aria-expanded={showColPicker}
                  className="text-xs md:text-sm font-bold text-slate-700 bg-slate-50 border border-border rounded-lg px-3 md:px-4 py-2 hover:bg-slate-100 hover:text-primary transition-all cursor-pointer flex items-center gap-1.5 md:gap-2"
                >
                  <Columns size={16} strokeWidth={2} /> <span className="hidden xs:inline">Toggle Columns</span>
                </button>
                {showColPicker && (
                  <div className="absolute top-full left-0 mt-2 bg-surface border border-border rounded-xl shadow-xl shadow-slate-200/50 z-20 p-4 w-56 md:w-64 max-h-72 md:max-h-96 overflow-y-auto">
                    <p className="text-sm font-bold text-slate-900 mb-3 pb-2 border-b border-border">Visible Columns</p>
                    <div className="space-y-1">
                      {ALL_FIELDS.map(f => (
                        <label key={f.key} className="flex items-center gap-3 py-1.5 cursor-pointer hover:bg-slate-50 px-2 rounded-lg transition-colors group">
                          <input
                            type="checkbox"
                            checked={visibleCols.has(f.key)}
                            onChange={() => toggleCol(f.key)}
                            className="w-4 h-4 rounded border-slate-300 text-primary focus:ring-primary/20 accent-primary group-hover:border-primary transition-colors"
                          />
                          <span className="text-xs md:text-sm font-medium text-slate-700 group-hover:text-slate-900 select-none">{f.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              {session.role === "superadmin" && (
                <>
                  <button onClick={handleExport} disabled={!selectedDevice} className="text-xs md:text-sm font-bold text-slate-700 bg-slate-50 border border-border rounded-lg px-3 md:px-4 py-2 hover:bg-slate-100 hover:text-primary transition-all cursor-pointer flex items-center gap-1.5 md:gap-2">
                    <Download size={16} strokeWidth={2} /> <span className="hidden xs:inline">Export CSV</span>
                  </button>
                  <div className="flex-1 min-w-0" />
                  <button onClick={() => setConfirmReset(true)} disabled={!selectedDevice} className="text-xs md:text-sm font-bold text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 md:px-4 py-2 hover:bg-red-600 hover:text-white transition-all cursor-pointer flex items-center gap-1.5 md:gap-2 shadow-sm">
                    <Trash2 size={16} strokeWidth={2} /> <span className="hidden xs:inline">Reset Data</span>
                  </button>
                </>
              )}
            </div>

            {loading ? (
              <div className="bg-surface border border-border p-8 md:p-16 rounded-xl text-center shadow-sm flex flex-col items-center gap-4">
                <RefreshCw className="animate-spin text-primary" size={28} />
                <p className="text-slate-500 font-medium text-sm">Fetching telemetry logs...</p>
              </div>
            ) : logs.length === 0 ? (
              <div className="bg-surface border border-border p-8 md:p-16 rounded-xl text-center shadow-sm">
                <div className="w-12 h-12 md:w-16 md:h-16 bg-slate-50 rounded-full flex items-center justify-center mx-auto mb-4 border border-border">
                  <FileText size={20} className="text-slate-400" />
                </div>
                <p className="text-slate-900 font-bold text-base md:text-lg">No records found</p>
                <p className="text-slate-500 mt-1 text-xs md:text-sm">No log entries found for device {selectedDevice}. Try adjusting your filters.</p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto border border-border rounded-xl bg-surface shadow-sm shadow-slate-200/50 -mx-4 md:mx-0">
                  <table className="w-full text-xs md:text-sm border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-border">
                        {visibleFields.map((f) => (
                          <th key={f.key} className="text-left px-3 md:px-5 py-3 md:py-3.5 text-slate-500 font-bold tracking-tight whitespace-nowrap">{f.label}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {logs.map((entry) => (
                        <tr key={entry.timestamp} className="border-b border-slate-100 hover:bg-slate-50 transition-colors">
                          {visibleFields.map((f) => (
                            <td key={f.key} className="px-3 md:px-5 py-2.5 md:py-3 text-slate-700 font-mono text-[10px] md:text-xs whitespace-nowrap">
                              {(() => {
                                const val = entry[f.key];
                                return val !== undefined && val !== null
                                  ? (typeof val === "number" ? val.toFixed(3) : val)
                                  : "—";
                              })()}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between mt-4 md:mt-6 gap-3 text-xs md:text-sm">
                  <span className="text-slate-500 font-medium order-2 sm:order-1">
                    Page <strong className="text-slate-900">{page + 1}</strong> of <strong className="text-slate-900">{totalPages}</strong> <span className="opacity-50">|</span> {total} total entries
                  </span>
                  <div className="flex items-center gap-2 md:gap-3 order-1 sm:order-2 w-full sm:w-auto">
                    <button
                      onClick={() => setPage(Math.max(0, page - 1))}
                      disabled={page === 0}
                      className="flex items-center gap-1 md:gap-2 px-3 md:px-4 py-2 border border-border rounded-lg text-slate-700 bg-surface hover:bg-slate-50 hover:text-primary disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-sm font-bold cursor-pointer text-xs md:text-sm flex-1 sm:flex-none justify-center"
                    >
                      <ChevronLeft size={16} strokeWidth={2} /> Prev
                    </button>
                    <button
                      onClick={() => setPage(Math.min(totalPages - 1, page + 1))}
                      disabled={page >= totalPages - 1}
                      className="flex items-center gap-1 md:gap-2 px-3 md:px-4 py-2 border border-border rounded-lg text-slate-700 bg-surface hover:bg-slate-50 hover:text-primary disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-sm font-bold cursor-pointer text-xs md:text-sm flex-1 sm:flex-none justify-center"
                    >
                      Next <ChevronRight size={16} strokeWidth={2} />
                    </button>
                  </div>
                </div>
              </>
            )}

          {error && (
            <div role="alert" className="mt-4 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-600">{error}</div>
          )}

          {confirmReset && (
            <DangerDialog
              action={`Delete ALL stored telemetry for ${selectedDevice}. This cannot be undone.`}
              onCancel={closeReset}
              onVerified={handleReset}
            />
          )}
        </>
      )}
    </AdminShell>
  );
}
