"use client";

import { useCallback, useState } from "react";
import { FileText, Download, Trash2, RefreshCw, ChevronLeft, ChevronRight, Columns } from "lucide-react";
import AdminShell from "../../components/AdminShell";
import DangerDialog from "../../components/DangerDialog";
import { DpsSelect, DtmsSelect, PickerBar } from "../../components/DevicePickers";
import { apiJson, downloadFile, errorMessage, isAbortError, query } from "../../lib/api";
import { usePolling, useSession } from "../../lib/hooks";
import { useTopology } from "../../lib/topology";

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

type Field = { key: string; label: string };

// DTMS: three phases plus neutral.
const DTMS_FIELDS: Field[] = [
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
  { key: "i_n_source", label: "IN source" },
];

// DPS: one phase (the one it is on), plus swap details and health.
const DPS_FIELDS: Field[] = [
  { key: "timestamp_display", label: "Timestamp" },
  { key: "phase", label: "Phase (real)" },
  { key: "device_phase", label: "DPS label" },
  { key: "v(V)", label: "V (V)" },
  { key: "i(A)", label: "I (A)" },
  { key: "p(W)", label: "P (W)" },
  { key: "e(kWh)", label: "E (kWh)" },
  { key: "f(Hz)", label: "F (Hz)" },
  { key: "pf", label: "PF" },
  { key: "swap_from", label: "Swap from (real)" },
  { key: "swap_to", label: "Swap to (real)" },
  { key: "swap_source", label: "Swap source" },
  { key: "fault", label: "Fault" },
  { key: "fault_reason", label: "Fault reason" },
  { key: "fb_r", label: "FB R" },
  { key: "fb_y", label: "FB Y" },
  { key: "fb_b", label: "FB B" },
  { key: "meter_valid", label: "Meter OK" },
];

const PAGE_SIZE = 20;

export default function AdminLogs() {
  const session = useSession();
  const ready = !!session;
  const topo = useTopology(ready);
  const [dpsId, setDpsId] = useState("");
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [swapsOnly, setSwapsOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [page, setPage] = useState(0);
  const [hiddenCols, setHiddenCols] = useState<Set<string>>(new Set());
  const [showColPicker, setShowColPicker] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const dtmsId = topo.selectedId;
  const mappedDps = topo.selected?.dps || [];
  // A DPS selection only counts while it belongs to the selected DTMS.
  const activeDps = mappedDps.some(d => d.deviceId === dpsId) ? dpsId : "";
  const isDps = !!activeDps;
  const deviceId = activeDps || dtmsId;
  const fields = isDps ? DPS_FIELDS : DTMS_FIELDS;
  const visibleFields = fields.filter(f => !hiddenCols.has(f.key));

  const isoOrEmpty = (local: string) => (local ? new Date(local).toISOString() : "");

  usePolling(async (signal) => {
    if (!deviceId) {
      if (topo.topology) setLoading(false);
      return;
    }
    try {
      const path = isDps ? "/api/iot/dps/logs" : "/api/iot/logs";
      const d = await apiJson<LogsResponse>(`${path}${query({
        device_id: deviceId,
        page,
        pageSize: PAGE_SIZE,
        from: isoOrEmpty(fromDate),
        to: isoOrEmpty(toDate),
        swapsOnly: isDps && swapsOnly ? "true" : "",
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
  }, ready ? 5000 : null, `${deviceId}|${isDps}|${page}|${fromDate}|${toDate}|${swapsOnly}|${!!topo.topology}`);

  const changeFilter = (apply: () => void) => {
    apply();
    setPage(0);
    setLoading(true);
  };

  const toggleCol = (key: string) => {
    setHiddenCols(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  const handleExport = async () => {
    try {
      const path = isDps ? "/api/iot/dps/export-csv" : "/api/iot/export-csv";
      await downloadFile(
        `${path}${query({ device_id: deviceId, from: isoOrEmpty(fromDate), to: isoOrEmpty(toDate) })}`,
        `${isDps ? "dps" : "dtms"}_${deviceId}_data.csv`
      );
    } catch (err) {
      setError(errorMessage(err, "CSV export failed"));
    }
  };

  const handleReset = async (dangerToken: string) => {
    setConfirmReset(false);
    try {
      await apiJson("/api/iot/reset-csv", { method: "POST", body: { device_id: deviceId }, dangerToken });
      setLogs([]);
      setTotal(0);
      setTotalPages(0);
    } catch (err) {
      setError(errorMessage(err, "Reset failed"));
    }
  };

  const closeReset = useCallback(() => setConfirmReset(false), []);

  const inputClass = "text-xs md:text-sm bg-slate-50 border border-border px-2 md:px-3 py-2 rounded-lg text-slate-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all w-full sm:w-auto";
  const buttonClass = "text-xs md:text-sm font-bold text-slate-700 bg-slate-50 border border-border rounded-lg px-3 md:px-4 py-2 hover:bg-slate-100 hover:text-primary transition-all cursor-pointer flex items-center gap-1.5 md:gap-2 disabled:opacity-50";

  return (
    <AdminShell title="Telemetry Logs" icon={FileText}>
      {(session) => (
        <div className="space-y-4 md:space-y-6">
          <PickerBar right={
            <span className="text-xs md:text-sm text-slate-500 font-medium bg-slate-100 px-2 md:px-3 py-1.5 rounded-lg">
              {isDps ? "DPS" : "DTMS"} · {total} entries
            </span>
          }>
            <DtmsSelect
              id="logs-dtms"
              dtms={topo.topology?.dtms || []}
              value={dtmsId}
              onChange={id => changeFilter(() => { topo.select(id); setDpsId(""); })}
            />
            <DpsSelect
              id="logs-dps"
              dps={mappedDps}
              value={activeDps}
              includeNone
              noneLabel={mappedDps.length ? "— DTMS itself —" : "— DTMS itself (no DPS mapped) —"}
              onChange={id => changeFilter(() => setDpsId(id))}
            />
          </PickerBar>

          {topo.error && <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-600">{topo.error}</div>}

          <div className="bg-surface border text-sm border-border p-4 md:p-5 rounded-xl shadow-sm flex flex-col sm:flex-row flex-wrap items-start sm:items-center gap-4 md:gap-6">
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 w-full sm:w-auto">
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <label htmlFor="logs-from" className="text-xs md:text-sm text-slate-500 font-bold shrink-0">From:</label>
                <input id="logs-from" type="datetime-local" value={fromDate} onChange={(e) => changeFilter(() => setFromDate(e.target.value))} className={inputClass} />
              </div>
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <label htmlFor="logs-to" className="text-xs md:text-sm text-slate-500 font-bold shrink-0">To:</label>
                <input id="logs-to" type="datetime-local" value={toDate} onChange={(e) => changeFilter(() => setToDate(e.target.value))} className={inputClass} />
              </div>
            </div>
            {isDps && (
              <label className="flex items-center gap-2 text-xs md:text-sm text-slate-600 font-medium cursor-pointer">
                <input type="checkbox" checked={swapsOnly} onChange={e => changeFilter(() => setSwapsOnly(e.target.checked))} className="w-4 h-4 accent-primary" />
                Swaps only
              </label>
            )}
            {(fromDate || toDate) && (
              <button
                onClick={() => changeFilter(() => { setFromDate(""); setToDate(""); })}
                className="text-xs md:text-sm font-bold text-slate-500 underline hover:text-primary transition-colors cursor-pointer"
              >
                Clear Filters
              </button>
            )}
          </div>

          <div className="bg-surface border border-border p-4 md:p-5 rounded-xl shadow-sm flex items-center gap-3 md:gap-4 flex-wrap">
            <div className="relative">
              <button onClick={() => setShowColPicker(!showColPicker)} aria-expanded={showColPicker} className={buttonClass}>
                <Columns size={16} strokeWidth={2} /> <span className="hidden xs:inline">Toggle Columns</span>
              </button>
              {showColPicker && (
                <div className="absolute top-full left-0 mt-2 bg-surface border border-border rounded-xl shadow-xl z-20 p-4 w-56 md:w-64 max-h-72 md:max-h-96 overflow-y-auto">
                  <p className="text-sm font-bold text-slate-900 mb-3 pb-2 border-b border-border">Visible Columns</p>
                  <div className="space-y-1">
                    {fields.map(f => (
                      <label key={f.key} className="flex items-center gap-3 py-1.5 cursor-pointer hover:bg-slate-50 px-2 rounded-lg transition-colors">
                        <input type="checkbox" checked={!hiddenCols.has(f.key)} onChange={() => toggleCol(f.key)} className="w-4 h-4 rounded accent-primary" />
                        <span className="text-xs md:text-sm font-medium text-slate-700 select-none">{f.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>
            {session.role === "superadmin" && (
              <>
                <button onClick={handleExport} disabled={!deviceId} className={buttonClass}>
                  <Download size={16} strokeWidth={2} /> <span className="hidden xs:inline">Export {isDps ? "DPS" : "DTMS"} CSV</span>
                </button>
                <div className="flex-1 min-w-0" />
                <button onClick={() => setConfirmReset(true)} disabled={!deviceId} className="text-xs md:text-sm font-bold text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 md:px-4 py-2 hover:bg-red-600 hover:text-white transition-all cursor-pointer flex items-center gap-1.5 md:gap-2 shadow-sm disabled:opacity-50">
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
              <p className="text-slate-500 mt-1 text-xs md:text-sm">
                {deviceId ? `No log entries for ${isDps ? "DPS" : "DTMS"} ${deviceId}. Try adjusting your filters.` : "No DTMS is registered yet."}
              </p>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto border border-border rounded-xl bg-surface shadow-sm -mx-4 md:mx-0">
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
                      <tr key={entry.timestamp} className={`border-b border-slate-100 hover:bg-slate-50 transition-colors ${entry.swap_to ? "bg-amber-50/60" : ""}`}>
                        {visibleFields.map((f) => {
                          const val = entry[f.key];
                          return (
                            <td key={f.key} className="px-3 md:px-5 py-2.5 md:py-3 text-slate-700 font-mono text-[10px] md:text-xs whitespace-nowrap">
                              {val === undefined || val === null || val === "" ? "—" : typeof val === "number" && !f.key.startsWith("fb_") ? val.toFixed(3) : val}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs md:text-sm">
                <span className="text-slate-500 font-medium order-2 sm:order-1">
                  Page <strong className="text-slate-900">{page + 1}</strong> of <strong className="text-slate-900">{totalPages}</strong> <span className="opacity-50">|</span> {total} total entries
                </span>
                <div className="flex items-center gap-2 md:gap-3 order-1 sm:order-2 w-full sm:w-auto">
                  <button
                    onClick={() => setPage(Math.max(0, page - 1))}
                    disabled={page === 0}
                    className="flex items-center gap-1 md:gap-2 px-3 md:px-4 py-2 border border-border rounded-lg text-slate-700 bg-surface hover:bg-slate-50 hover:text-primary disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-sm font-bold cursor-pointer flex-1 sm:flex-none justify-center"
                  >
                    <ChevronLeft size={16} strokeWidth={2} /> Prev
                  </button>
                  <button
                    onClick={() => setPage(Math.min(totalPages - 1, page + 1))}
                    disabled={page >= totalPages - 1}
                    className="flex items-center gap-1 md:gap-2 px-3 md:px-4 py-2 border border-border rounded-lg text-slate-700 bg-surface hover:bg-slate-50 hover:text-primary disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-sm font-bold cursor-pointer flex-1 sm:flex-none justify-center"
                  >
                    Next <ChevronRight size={16} strokeWidth={2} />
                  </button>
                </div>
              </div>
            </>
          )}

          {error && <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-600">{error}</div>}

          {confirmReset && (
            <DangerDialog
              action={`Delete ALL stored telemetry for ${isDps ? "DPS" : "DTMS"} ${deviceId}. This cannot be undone.`}
              onCancel={closeReset}
              onVerified={handleReset}
            />
          )}
        </div>
      )}
    </AdminShell>
  );
}
