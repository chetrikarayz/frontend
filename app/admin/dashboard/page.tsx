"use client";

import { useCallback, useRef, useState } from "react";
import { FileText, RefreshCw, Radio, Zap, ChevronLeft, ChevronRight, LayoutDashboard, Shuffle } from "lucide-react";
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import AdminShell from "../../components/AdminShell";
import DangerDialog from "../../components/DangerDialog";
import { DtmsSelect, PickerBar } from "../../components/DevicePickers";
import { DpsCard, type DpsLive } from "../../components/DpsCards";
import { apiJson, downloadFile, errorMessage, isAbortError, query } from "../../lib/api";
import { usePolling, useSession, useTimeoutCleanup } from "../../lib/hooks";
import { PHASE_COLORS } from "../../lib/devices";
import { useTopology } from "../../lib/topology";

interface PhaseData {
  voltage: number;
  current: number;
  power: number;
  energy: number;
  frequency: number;
  pf: number;
}

interface LatestData {
  timestamp: string;
  phases: { R: PhaseData; Y: PhaseData; B: PhaseData };
  neutralCurrent: number;
  /** true when the neutral meter sent nothing and the backend calculated the value. */
  neutralEstimated?: boolean;
}

interface HistoryEntry {
  time: string;
  R_current: number; Y_current: number; B_current: number;
  R_voltage: number; Y_voltage: number; B_voltage: number;
  R_power: number; Y_power: number; B_power: number;
  R_energy: number; Y_energy: number; B_energy: number;
  R_freq: number; Y_freq: number; B_freq: number;
  R_pf: number; Y_pf: number; B_pf: number;
  neutral: number;
}

type DangerAction = "mock" | "reset";

const WINDOW_MS = 3 * 60 * 60 * 1000;
const STEP_MS = 60 * 60 * 1000;

// One definition per chart instead of six copy-pasted <AreaChart> blocks.
const CHARTS: {
  title: string;
  subtitle: string;
  pick: (h: HistoryEntry) => [number, number, number];
  domain?: [number, number];
}[] = [
  { title: "Phase Currents", subtitle: "Amperage (A)", pick: h => [h.R_current, h.Y_current, h.B_current] },
  { title: "Phase Voltages", subtitle: "Voltage (V)", pick: h => [h.R_voltage, h.Y_voltage, h.B_voltage] },
  { title: "Phase Power", subtitle: "Real power (kW)", pick: h => [h.R_power / 1000, h.Y_power / 1000, h.B_power / 1000] },
  { title: "Frequency", subtitle: "Line frequency (Hz)", pick: h => [h.R_freq, h.Y_freq, h.B_freq], domain: [49, 51] },
  { title: "Power Factor", subtitle: "PF trend", pick: h => [h.R_pf, h.Y_pf, h.B_pf], domain: [0.5, 1] },
  { title: "Energy", subtitle: "Cumulative energy (kWh)", pick: h => [h.R_energy, h.Y_energy, h.B_energy] },
];

function PhaseCard({ label, data, color, icon }: { label: string; data: PhaseData; color: string; icon: string }) {
  const params = [
    { key: "Voltage", value: `${data.voltage.toFixed(1)} V` },
    { key: "Current", value: `${data.current.toFixed(3)} A` },
    { key: "Power", value: `${(data.power / 1000).toFixed(2)} kW` },
    { key: "Energy", value: `${data.energy.toFixed(4)} kWh` },
    { key: "Freq", value: `${data.frequency.toFixed(2)} Hz` },
    { key: "PF", value: data.pf.toFixed(3) },
  ];

  return (
    <div className="bg-surface border border-border rounded-xl p-5 shadow-sm hover:shadow-md transition-shadow animate-fade-in">
      <div className="flex items-center gap-3 mb-4 pb-3 border-b border-border">
        <div className="w-8 h-8 flex items-center justify-center text-xs font-bold rounded-md" style={{ backgroundColor: color, color: "#fff" }} aria-hidden="true">{icon}</div>
        <h2 className="font-bold text-sm text-slate-900">{label}</h2>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
        {params.map((p) => (
          <div key={p.key} className="flex justify-between items-center gap-2 bg-slate-50 px-2 py-1.5 rounded-md">
            <dt className="text-xs text-slate-500 font-medium">{p.key}</dt>
            <dd className="text-xs font-bold text-slate-900 font-mono whitespace-nowrap">{p.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

// Judged against the average phase current: the old fixed 0.5 A / 1.5 A
// limits flagged every real transformer (tens of amps) as badly unbalanced.
function NeutralCard({ current, estimated, avgPhaseA }: { current: number; estimated: boolean; avgPhaseA: number }) {
  const ratio = avgPhaseA > 0.5 ? current / avgPhaseA : 0;
  return (
    <div className="bg-surface border border-border rounded-xl p-5 shadow-sm hover:shadow-md transition-shadow animate-fade-in flex flex-col">
      <div className="flex items-center gap-3 mb-4 pb-3 border-b border-border">
        <div className="w-8 h-8 flex items-center justify-center text-xs font-bold bg-slate-300 text-slate-900 rounded-md" aria-hidden="true">N</div>
        <h2 className="font-bold text-sm text-slate-900">Neutral Current</h2>
        {estimated && (
          <span className="ml-auto text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full bg-amber-50 text-amber-600 ring-1 ring-inset ring-amber-200"
            title="The neutral meter (PZEM 0x04) is not answering. This value is calculated from the three phase currents and is usually lower than the real neutral.">
            Estimated
          </span>
        )}
      </div>
      <div className="flex items-baseline justify-center gap-2 py-4 flex-1">
        <span className="text-5xl font-bold font-mono tracking-tight text-slate-900">{current.toFixed(3)}</span>
        <span className="text-sm font-medium text-slate-500">A</span>
      </div>
      <div className="text-center text-xs font-medium px-3 py-1.5 rounded-md bg-slate-50 text-slate-600">
        {ratio < 0.1 ? "Loads are well balanced" :
         ratio < 0.25 ? "Moderate imbalance" :
         "Significant imbalance — check distribution"}
      </div>
      {estimated && <p className="mt-2 text-center text-[11px] text-slate-400">Neutral meter offline · calculated from R, Y, B</p>}
    </div>
  );
}

function formatChartTime(time: string): string {
  if (time.includes("T") || time.includes("-")) {
    const d = new Date(time);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
  return time.substring(0, 5);
}

function fmt(d: Date): string {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function PhaseChart({ title, subtitle, data, domain }: {
  title: string;
  subtitle: string;
  data: { time: string; "R-Phase": number; "Y-Phase": number; "B-Phase": number }[];
  domain?: [number, number];
}) {
  const gradId = title.replace(/\W+/g, "");
  return (
    <div className="bg-surface border border-border rounded-xl p-5 shadow-sm">
      <div className="pb-3 mb-4 border-b border-border">
        <h3 className="text-sm font-bold text-slate-900">{title}</h3>
        <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
      </div>
      <div className="h-48 md:h-64 text-xs font-mono">
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 1, height: 1 }}>
          <AreaChart data={data}>
            <defs>
              {(["R", "Y", "B"] as const).map(p => (
                <linearGradient key={p} id={`fill-${gradId}-${p}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={PHASE_COLORS[p]} stopOpacity={0.14} />
                  <stop offset="100%" stopColor={PHASE_COLORS[p]} stopOpacity={0} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" vertical={false} />
            <XAxis dataKey="time" stroke="#66758d" tickLine={false} axisLine={false} tickFormatter={formatChartTime} />
            <YAxis domain={domain} stroke="#66758d" tickLine={false} axisLine={false} />
            <Tooltip
              contentStyle={{ background: "#0b111c", border: "1px solid #1b2536", borderRadius: 10, fontSize: 12, color: "#e6ebf2" }}
              labelFormatter={(l) => formatChartTime(String(l))}
            />
            {(["R", "Y", "B"] as const).map(p => (
              <Area
                key={p}
                type="monotone"
                dataKey={`${p}-Phase`}
                stroke={PHASE_COLORS[p]}
                fill={`url(#fill-${gradId}-${p})`}
                strokeWidth={1.5}
                dot={false}
                isAnimationActive={false}
              />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export default function AdminDashboard() {
  const session = useSession();
  const ready = !!session;
  const later = useTimeoutCleanup();

  const [latest, setLatest] = useState<LatestData | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [connected, setConnected] = useState(false);
  const [hasTried, setHasTried] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const topo = useTopology(ready);
  const selectedDevice = topo.selectedId;
  const [dpsLive, setDpsLive] = useState<DpsLive[]>([]);
  const [mockMode, setMockMode] = useState(false);
  const [espConnected, setEspConnected] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [dangerAction, setDangerAction] = useState<DangerAction | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [isLive, setIsLive] = useState(true);
  const [windowEnd, setWindowEnd] = useState(() => new Date());
  const [windowStart, setWindowStart] = useState(() => new Date(Date.now() - WINDOW_MS));
  const historyAbort = useRef<AbortController | null>(null);

  const showNotice = (kind: "ok" | "error", text: string) => {
    setNotice({ kind, text });
    later(() => setNotice(null), 5000);
  };

  // Every DPS mapped to the selected DTMS, refreshed every 3 s.
  usePolling(async (signal) => {
    if (!selectedDevice) return;
    try {
      const d = await apiJson<{ devices: DpsLive[] }>(`/api/iot/dps/live${query({ dtmsId: selectedDevice })}`, { signal });
      setDpsLive(d.devices || []);
    } catch (err) {
      if (!isAbortError(err)) setDpsLive([]);
    }
  }, ready ? 3000 : null, selectedDevice);

  // Latest reading every 1.5 s for the selected device. Polling restarts (and
  // aborts the in-flight request) when the device changes.
  usePolling(async (signal) => {
    if (!selectedDevice) return;
    try {
      const d = await apiJson<Partial<LatestData>>(`/api/iot/latest${query({ device_id: selectedDevice })}`, { signal });
      setLatest(d.phases ? (d as LatestData) : null);
      setConnected(true);
      setLastUpdated(Date.now());
    } catch (err) {
      if (isAbortError(err)) return;
      setConnected(false);
    } finally {
      if (!signal.aborted) setHasTried(true);
    }
  }, ready ? 1500 : null, selectedDevice);

  usePolling(async (signal) => {
    if (!selectedDevice) return;
    const d = await apiJson<{ connected: boolean; mockMode: boolean }>(`/api/iot/esp-status${query({ device_id: selectedDevice })}`, { signal });
    setEspConnected(d.connected);
    setMockMode(d.mockMode);
  }, ready ? 10000 : null, selectedDevice);

  const fetchHistory = useCallback(async (start: Date, end: Date, signal?: AbortSignal) => {
    if (!selectedDevice) return;
    try {
      const h = await apiJson<{ data?: HistoryEntry[] }>(
        `/api/iot/history${query({ device_id: selectedDevice, from: start.toISOString(), to: end.toISOString() })}`,
        { signal }
      );
      setHistory(h.data || []);
    } catch (err) {
      if (!isAbortError(err)) setHistory([]);
    }
  }, [selectedDevice]);

  // Live chart window: slides with the clock every 5 s.
  usePolling(async (signal) => {
    const n = new Date();
    const start = new Date(n.getTime() - WINDOW_MS);
    setWindowEnd(n);
    setWindowStart(start);
    await fetchHistory(start, n, signal);
  }, ready && isLive ? 5000 : null, `${selectedDevice}|${isLive}`);

  // "Updated Ns ago" clock.
  usePolling(() => setNow(Date.now()), 1000);

  // Manual navigation (back / forward / live) cancels a previous manual fetch,
  // so a slow response cannot overwrite a newer window.
  const fetchWindow = (start: Date, end: Date) => {
    historyAbort.current?.abort();
    const controller = new AbortController();
    historyAbort.current = controller;
    fetchHistory(start, end, controller.signal);
  };

  const goBack = () => {
    const newEnd = new Date(windowEnd.getTime() - STEP_MS);
    const newStart = new Date(windowStart.getTime() - STEP_MS);
    setWindowEnd(newEnd);
    setWindowStart(newStart);
    setIsLive(false);
    fetchWindow(newStart, newEnd);
  };

  const goForward = () => {
    const n = new Date();
    const newEnd = new Date(windowEnd.getTime() + STEP_MS);
    if (newEnd >= n) {
      setIsLive(true);   // the live poller takes over
      return;
    }
    const newStart = new Date(windowStart.getTime() + STEP_MS);
    setWindowEnd(newEnd);
    setWindowStart(newStart);
    setIsLive(false);
    fetchWindow(newStart, newEnd);
  };

  const selectDevice = (id: string) => {
    topo.select(id);
    setLatest(null);
    setHistory([]);
    setDpsLive([]);
    setHasTried(false);
  };

  const handleExportCSV = async () => {
    try {
      await downloadFile(`/api/iot/export-csv${query({ device_id: selectedDevice })}`, `device_${selectedDevice}_data.csv`);
    } catch (err) {
      showNotice("error", errorMessage(err, "CSV export failed"));
    }
  };

  const executeMockToggle = async (dangerToken: string) => {
    try {
      const d = await apiJson<{ mockMode: boolean }>("/api/iot/mock-toggle", {
        method: "POST",
        body: { device_id: selectedDevice, enable: !mockMode },
        dangerToken,
      });
      setMockMode(d.mockMode);
      showNotice("ok", d.mockMode ? "Mock data generator started" : "Mock data generator stopped");
    } catch (err) {
      showNotice("error", errorMessage(err, "Mock toggle failed"));
    }
  };

  const executeResetEnergy = async (dangerToken: string) => {
    setResetting(true);
    try {
      await apiJson("/api/iot/reset-energy", { method: "POST", body: { device_id: selectedDevice }, dangerToken });
      showNotice("ok", `Energy counters reset for ${selectedDevice}`);
    } catch (err) {
      showNotice("error", errorMessage(err, "Energy reset failed"));
    } finally {
      later(() => setResetting(false), 2000);
    }
  };

  const onDangerVerified = (token: string) => {
    const action = dangerAction;
    setDangerAction(null);
    if (action === "mock") executeMockToggle(token);
    else if (action === "reset") executeResetEnergy(token);
  };

  const closeDanger = useCallback(() => setDangerAction(null), []);

  const ago = (() => {
    if (!lastUpdated || !now) return "--";
    const secs = Math.max(0, Math.floor((now - lastUpdated) / 1000));
    return secs < 5 ? "just now" : secs < 60 ? `${secs}s ago` : `${Math.floor(secs / 60)}m ago`;
  })();

  const chartData = CHARTS.map(c => history.map(h => {
    const [r, y, b] = c.pick(h);
    return { time: h.time, "R-Phase": r, "Y-Phase": y, "B-Phase": b };
  }));

  return (
    <AdminShell
      title="Energy Monitoring System"
      icon={LayoutDashboard}
      sidebarExtra={(s) => s.role === "superadmin" && (
        <div className="px-4 py-4 border-t border-border space-y-2">
          <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider px-1">Admin Actions</p>
          <button
            onClick={() => setDangerAction("mock")}
            disabled={!selectedDevice}
            className={`w-full flex items-center gap-3 text-xs font-bold px-4 py-2.5 rounded-lg transition-all cursor-pointer disabled:opacity-50 ${mockMode ? "bg-amber-500 text-white" : "text-slate-500 hover:text-slate-900 hover:bg-slate-50"}`}
          >
            <RefreshCw size={14} strokeWidth={2} className={mockMode ? "animate-spin-slow" : ""} aria-hidden="true" />
            {mockMode ? "Mock ON" : "Mock OFF"}
          </button>
          <button
            onClick={handleExportCSV}
            disabled={!selectedDevice}
            className="w-full flex items-center gap-3 text-xs font-bold text-slate-500 hover:text-slate-900 hover:bg-slate-50 px-4 py-2.5 rounded-lg transition-all cursor-pointer disabled:opacity-50"
          >
            <FileText size={14} strokeWidth={2} aria-hidden="true" /> Export CSV
          </button>
          <button
            onClick={() => setDangerAction("reset")}
            disabled={resetting || !selectedDevice}
            className={`w-full flex items-center gap-3 text-xs font-bold px-4 py-2.5 rounded-lg transition-all cursor-pointer disabled:opacity-50 ${resetting ? "bg-green-500 text-white" : "text-slate-500 hover:text-slate-900 hover:bg-slate-50"}`}
          >
            <Zap size={14} strokeWidth={2} aria-hidden="true" />
            {resetting ? "Reset Sent" : "Reset Energy"}
          </button>
        </div>
      )}
    >
      {() => (
        <div className="space-y-4 md:space-y-6">
          {/* DTMS selector: the first online DTMS is selected by default */}
          <PickerBar>
            <DtmsSelect id="dashboard-device" dtms={topo.topology?.dtms || []} value={selectedDevice} onChange={selectDevice} />
            <div className="flex items-center gap-3 text-xs flex-wrap" aria-live="polite">
              <span className={`inline-flex items-center gap-1.5 font-medium ${espConnected ? "text-green-600" : "text-red-500"}`}>
                <Radio size={12} strokeWidth={2} aria-hidden="true" />
                Device {espConnected ? "connected" : "disconnected"}
              </span>
              <span className={`inline-flex items-center gap-1.5 font-medium ${connected ? "text-green-600" : "text-red-500"}`}>
                <span className={`inline-block w-2 h-2 rounded-full ${connected ? "bg-green-500 animate-pulse" : "bg-red-500"}`} aria-hidden="true" />
                {connected ? "Backend live" : "Backend unreachable"}
              </span>
              {connected && <span className="text-slate-400 font-medium">Updated {ago}</span>}
            </div>
          </PickerBar>

          {topo.error && (
            <div role="alert" className="p-3 rounded-lg text-xs border bg-red-50 border-red-200 text-red-600">{topo.error}</div>
          )}

          {notice && (
            <div
              role={notice.kind === "error" ? "alert" : "status"}
              className={`p-3 rounded-lg text-xs border ${notice.kind === "error" ? "bg-red-50 border-red-200 text-red-600" : "bg-green-50 border-green-200 text-green-700"}`}
            >
              {notice.text}
            </div>
          )}

          {!hasTried && selectedDevice ? (
            <div className="bg-surface border border-border p-6 md:p-10 text-center rounded-xl" role="status">
              <p className="text-slate-500 text-sm">Establishing telemetry connection…</p>
            </div>
          ) : !latest ? (
            <div className="bg-surface border border-border p-6 md:p-10 text-center rounded-xl">
              <p className="text-slate-500 text-sm">
                {selectedDevice ? `Waiting for sensor data from DTMS ${selectedDevice}...` : "No DTMS is registered yet."}
              </p>
              <p className="text-xs text-slate-500 mt-2">Ensure the device or mock data generator is running.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
              <PhaseCard label="R-Phase" data={latest.phases.R} color={PHASE_COLORS.R} icon="R" />
              <PhaseCard label="Y-Phase" data={latest.phases.Y} color={PHASE_COLORS.Y} icon="Y" />
              <PhaseCard label="B-Phase" data={latest.phases.B} color={PHASE_COLORS.B} icon="B" />
              <NeutralCard
                current={latest.neutralCurrent}
                estimated={latest.neutralEstimated === true}
                avgPhaseA={(latest.phases.R.current + latest.phases.Y.current + latest.phases.B.current) / 3}
              />
            </div>
          )}

          {selectedDevice && (
            <section aria-labelledby="dps-heading" className="space-y-3">
              <div className="flex items-center gap-2">
                <Shuffle size={16} className="text-primary" aria-hidden="true" />
                <h2 id="dps-heading" className="text-sm font-bold text-slate-900">Phase swappers on this transformer</h2>
                <span className="text-xs text-slate-400 font-medium bg-slate-100 px-2 py-0.5 rounded-full">
                  {dpsLive.filter(d => d.online).length} of {dpsLive.length} online
                </span>
              </div>
              {dpsLive.length === 0 ? (
                <div className="bg-surface border border-border p-6 text-center rounded-xl text-xs text-slate-400">
                  No DPS is mapped to this DTMS. Map one in Devices.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 md:gap-4">
                  {dpsLive.map(d => <DpsCard key={d.deviceId} dps={d} />)}
                </div>
              )}
            </section>
          )}

          {latest && (
            <>
              {history.length > 1 && (
                <>
                  <div className="flex items-center justify-between bg-surface border border-border rounded-xl px-4 py-3 shadow-sm">
                    <div className="flex items-center gap-2">
                      <button onClick={goBack} aria-label="Previous hour" className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 transition-colors cursor-pointer">
                        <ChevronLeft size={18} strokeWidth={2} />
                      </button>
                      <span className="text-sm font-bold text-slate-900 min-w-[140px] text-center">
                        {fmt(windowStart)} — {fmt(windowEnd)}
                      </span>
                      <button onClick={goForward} aria-label="Next hour" className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 transition-colors cursor-pointer">
                        <ChevronRight size={18} strokeWidth={2} />
                      </button>
                    </div>
                    {isLive ? (
                      <span className="text-xs font-bold text-green-600 bg-green-50 px-3 py-1.5 rounded-lg flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 bg-green-500 rounded-full animate-pulse" aria-hidden="true"></span>
                        Live
                      </span>
                    ) : (
                      <button onClick={() => setIsLive(true)} className="text-xs font-bold text-primary bg-primary/5 hover:bg-primary/10 border border-primary/20 px-3 py-1.5 rounded-lg transition-colors cursor-pointer">
                        Back to Live
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 md:gap-6">
                    {CHARTS.map((c, i) => (
                      <PhaseChart key={c.title} title={c.title} subtitle={c.subtitle} data={chartData[i]} domain={c.domain} />
                    ))}
                  </div>
                </>
              )}
            </>
          )}

          {dangerAction && (
            <DangerDialog
              action={dangerAction === "mock" ? "Toggle mock data generator" : `Reset energy counters for ${selectedDevice}`}
              onCancel={closeDanger}
              onVerified={onDangerVerified}
            />
          )}
        </div>
      )}
    </AdminShell>
  );
}
