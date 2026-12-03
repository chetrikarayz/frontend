"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { LogOut, LayoutDashboard, FileText, RefreshCw, Radio, Menu, X, Zap, ChevronLeft, ChevronRight, ShieldAlert, Shuffle, Cpu, Monitor, AlertTriangle, WifiOff } from "lucide-react";
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import {
  normalizeHistoryEntries,
  normalizeLatestFromLogs,
  normalizeLatestPayload,
  type NormalizedHistoryEntry,
  type NormalizedLatest,
  type NormalizedPhaseReading,
} from "../../lib/telemetry";
import { getDeviceHardwareType, hardwareTypeLabel, normalizeHardwareType, type HardwareType } from "../../lib/device-types";

type PhaseData = NormalizedPhaseReading;
type LatestData = NormalizedLatest;
type HistoryEntry = NormalizedHistoryEntry;

interface DeviceInfo {
  deviceId: string;
  hasData: boolean;
  deviceType?: HardwareType | string | null;
  name?: string;
  status?: string;
}

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";
const WINDOW_MS = 3 * 60 * 60 * 1000;
const STEP_MS = 60 * 60 * 1000;

function PhaseCard({
  label,
  data,
  color,
  icon,
  reported = true,
}: {
  label: string;
  data: PhaseData;
  color: string;
  icon: string;
  reported?: boolean;
}) {
  const params = [
    { key: "Voltage", value: `${data.voltage.toFixed(1)} V` },
    { key: "Current", value: `${data.current.toFixed(3)} A` },
    { key: "Power", value: `${(data.power / 1000).toFixed(2)} kW` },
    { key: "Energy", value: `${data.energy.toFixed(4)} kWh` },
    { key: "Freq", value: `${data.frequency.toFixed(2)} Hz` },
    { key: "PF", value: data.pf.toFixed(3) },
  ];

  return (
    <div className={`bg-white border border-border rounded-xl p-5 shadow-sm hover:shadow-md transition-shadow animate-fade-in ${reported ? "" : "opacity-60"}`}>
      <div className="flex items-center gap-3 mb-4 pb-3 border-b border-border">
        <div className="w-8 h-8 flex items-center justify-center text-xs font-bold rounded-md" style={{ backgroundColor: color, color: '#fff' }}>{icon}</div>
        <span className="font-bold text-sm text-slate-900">{label}</span>
        {!reported && (
          <span className="ml-auto text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">
            Not reported
          </span>
        )}
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        {params.map((p) => (
          <div key={p.key} className="flex justify-between items-center bg-slate-50 px-2 py-1.5 rounded-md">
            <span className="text-xs text-slate-500 font-medium">{p.key}</span>
            <span className="text-xs font-bold text-slate-900 font-mono">{p.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function HardwareBadge({ type }: { type?: HardwareType | string | null }) {
  const normalized = normalizeHardwareType(type);
  if (!normalized) {
    return (
      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-full">
        Type unknown
      </span>
    );
  }
  return (
    <span
      className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
        normalized === "DTMS"
          ? "text-blue-700 bg-blue-50 border-blue-200"
          : "text-purple-700 bg-purple-50 border-purple-200"
      }`}
    >
      {hardwareTypeLabel(normalized)}
    </span>
  );
}

function TelemetryLoader({ message }: { message: string }) {
  return (
    <div className="min-h-screen bg-[#f8fafc] flex justify-center items-center flex-col gap-4">
      <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="h-8 w-8 text-primary animate-pulse-soft">
        <path d="M12 2L4 7V17L12 22L20 17V7L12 2Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"/>
        <path d="M12 6L8 9V15L12 18L16 15V9L12 6Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" opacity="0.6"/>
        <path d="M12 10L10.5 12L12 14L13.5 12L12 10Z" fill="currentColor" opacity="0.8"/>
      </svg>
      <div className="text-sm text-slate-500 font-medium">{message}</div>
    </div>
  );
}

function NeutralCard({ current }: { current: number }) {
  return (
    <div className="bg-white border border-border rounded-xl p-5 shadow-sm hover:shadow-md transition-shadow animate-fade-in flex flex-col">
      <div className="flex items-center gap-3 mb-4 pb-3 border-b border-border">
        <div className="w-8 h-8 flex items-center justify-center text-xs font-bold bg-slate-700 text-white rounded-md">N</div>
        <span className="font-bold text-sm text-slate-900">Neutral Current</span>
      </div>
      <div className="flex items-baseline justify-center gap-2 py-4 flex-1">
        <span className="text-5xl font-bold font-mono tracking-tight text-slate-900">{current.toFixed(3)}</span>
        <span className="text-sm font-medium text-slate-500">A</span>
      </div>
      <div className="text-center text-xs font-medium px-3 py-1.5 rounded-md bg-slate-50 text-slate-600">
        {(current < 0.5) ? "Loads are well balanced" :
         (current < 1.5) ? "Moderate imbalance detected" :
         "Significant imbalance — check distribution"}
      </div>
      <Link
        href="/admin/phase-swappers"
        className="mt-3 text-center text-[11px] font-bold text-primary hover:text-primary/80 transition-colors"
      >
        Open Load Balancing Advisor →
      </Link>
    </div>
  );
}

export default function AdminDashboard() {
  const router = useRouter();
  const [latest, setLatest] = useState<LatestData | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [role, setRole] = useState<string>("");
  const [connected, setConnected] = useState(false);
  const [hasTried, setHasTried] = useState(false);
  const [ago, setAgo] = useState("--");
  const [deviceList, setDeviceList] = useState<DeviceInfo[]>([]);
  const [deviceListLoaded, setDeviceListLoaded] = useState(false);
  const [deviceListError, setDeviceListError] = useState("");
  const [selectedDevice, setSelectedDevice] = useState("");
  const [mockMode, setMockMode] = useState(false);
  const [espConnected, setEspConnected] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [dangerDialog, setDangerDialog] = useState<{ action: "mock" | "reset"; visible: boolean }>({ action: "mock", visible: false });
  const [dangerPassword, setDangerPassword] = useState("");
  const [dangerError, setDangerError] = useState("");
  const [dangerVerifying, setDangerVerifying] = useState(false);
  const [isLive, setIsLive] = useState(true);
  const [windowEnd, setWindowEnd] = useState(() => new Date());
  const [windowStart, setWindowStart] = useState(() => new Date(Date.now() - WINDOW_MS));
  const lastFetchRef = useRef(0);
  const latestAbortRef = useRef<AbortController | null>(null);
  const latestLoadingRef = useRef(false);
  const latestDeviceRef = useRef("");
  const espAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const token = localStorage.getItem("adminToken");
    const r = localStorage.getItem("adminRole") || "admin";
    if (!token) { router.push("/admin/login"); return; }
    setRole(r);
  }, [router]);

  const fetchDeviceList = useCallback(async () => {
    const token = localStorage.getItem("adminToken");
    if (!token) {
      router.push("/admin/login");
      return;
    }
    const headers = { Authorization: `Bearer ${token}` };
    const controller = new AbortController();
    let didTimeout = false;
    const timeout = setTimeout(() => {
      didTimeout = true;
      controller.abort();
    }, 8000);

    try {
      const [activeRes, allRes] = await Promise.all([
        fetch(`${API_URL}/api/iot/active-devices`, { headers, signal: controller.signal }).catch(() => null),
        fetch(`${API_URL}/api/iot/devices`, { headers, signal: controller.signal }).catch(() => null),
      ]);

      // An expired/invalid session should not look like an empty fleet.
      if (activeRes?.status === 401 || activeRes?.status === 403 ||
          allRes?.status === 401 || allRes?.status === 403) {
        localStorage.removeItem("adminToken");
        localStorage.removeItem("adminRole");
        router.push("/admin/login");
        return;
      }

      // The full device registry is required. The active-devices endpoint is
      // only supplementary, so a failure there must not turn a real registry
      // error into a misleading "empty fleet" state.
      if (!allRes?.ok) {
        throw new Error(
          didTimeout
            ? "The backend did not respond within 8 seconds"
            : allRes
              ? `Device registry returned HTTP ${allRes.status}`
              : "The device registry did not respond"
        );
      }

      const allDevices: DeviceInfo[] = [];
      const d = await allRes.json();
      const raw = d.devices || [];
      for (const item of raw) {
        if (typeof item === "string") {
          allDevices.push({ deviceId: item, hasData: true });
        } else if (item?.deviceId) {
          allDevices.push({
            deviceId: item.deviceId,
            hasData: item.status !== "offline",
            deviceType: getDeviceHardwareType(item) ?? item.deviceType ?? null,
            name: item.name,
            status: item.status,
          });
        }
      }

      let activeDevices: DeviceInfo[] = [];
      if (activeRes?.ok) {
        const ad = await activeRes.json();
        const activeRaw = ad.devices || ad.activeDevices || [];
        activeDevices = activeRaw
          .map((item: unknown) => {
            if (typeof item === "string") return { deviceId: item, hasData: true };
            const record = item as Partial<DeviceInfo> & Record<string, unknown>;
            return {
              ...record,
              deviceId: String(record.deviceId || ""),
              hasData: typeof record.hasData === "boolean" ? record.hasData : true,
              deviceType:
                getDeviceHardwareType(record) ??
                (record.deviceType as HardwareType | string | null | undefined) ??
                null,
            };
          })
          .filter((item: DeviceInfo) => !!item.deviceId);
      }

      // Show every known device, not only the ones the active-devices endpoint
      // currently reports. A DTMS that is logging telemetry must still be
      // selectable even if another device is the most recent "active" one.
      const merged = new Map<string, DeviceInfo>();
      for (const device of allDevices) merged.set(device.deviceId, device);
      for (const device of activeDevices) {
        const existing = merged.get(device.deviceId);
        merged.set(device.deviceId, {
          ...existing,
          ...device,
          deviceType: device.deviceType ?? existing?.deviceType ?? null,
          name: device.name ?? existing?.name,
          status: device.status ?? existing?.status,
        });
      }
      const devices = Array.from(merged.values());
      devices.sort((a, b) => Number(b.hasData) - Number(a.hasData));

      setDeviceList(devices);
      setDeviceListError("");
      setSelectedDevice((prev) =>
        prev && devices.some((device) => device.deviceId === prev)
          ? prev
          : devices[0]?.deviceId || ""
      );
    } catch (err) {
      const message = err instanceof Error && err.message
        ? err.message
        : "Unable to reach the device registry";
      setDeviceListError(message);
    } finally {
      clearTimeout(timeout);
      setDeviceListLoaded(true);
    }
  }, [router]);

  const fetchESPStatus = useCallback(async (subId: string) => {
    const token = localStorage.getItem("adminToken");
    if (!token) return;
    if (espAbortRef.current) espAbortRef.current.abort();
    const controller = new AbortController();
    espAbortRef.current = controller;
    try {
      const res = await fetch(`${API_URL}/api/iot/esp-status?device_id=${subId}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal
      });
      if (res.ok) {
        const d = await res.json();
        setEspConnected(d.connected);
        setMockMode(d.mockMode);
      }
    } catch {}
  }, []);

  const fetchLatest = useCallback(async () => {
    const token = localStorage.getItem("adminToken");
    if (!token) return;
    const headers = { Authorization: `Bearer ${token}` };
    const deviceId = selectedDevice;
    if (!deviceId) return;

    // The dashboard polls every 1.5s. Do not abort a request that is still in
    // flight for the same device, otherwise a backend that takes longer than
    // the poll interval would never be allowed to finish.
    if (latestLoadingRef.current && latestDeviceRef.current === deviceId) return;
    if (latestAbortRef.current) latestAbortRef.current.abort();
    latestLoadingRef.current = true;
    latestDeviceRef.current = deviceId;
    const controller = new AbortController();
    latestAbortRef.current = controller;
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 10000);
    try {
      let normalized: NormalizedLatest | null = null;
      const res = await fetch(`${API_URL}/api/iot/latest?device_id=${encodeURIComponent(deviceId)}`, {
        headers,
        signal: controller.signal,
      });
      if (res.status === 401) {
        localStorage.removeItem("adminToken");
        localStorage.removeItem("adminRole");
        router.push("/admin/login");
        return;
      }
      if (res.ok) {
        normalized = normalizeLatestPayload(await res.json());
      }

      // DTMS data is written through the telemetry log pipeline. If /latest does
      // not expose the phases shape, read the newest row from /logs instead.
      if (!normalized) {
        const logsRes = await fetch(
          `${API_URL}/api/iot/logs?device_id=${encodeURIComponent(deviceId)}&page=0&pageSize=10`,
          { headers, signal: controller.signal }
        );
        if (logsRes.ok) {
          normalized = normalizeLatestFromLogs(await logsRes.json());
        }
      }

      setHasTried(true);
      if (normalized) {
        setLatest(normalized);
        setConnected(true);
        lastFetchRef.current = Date.now();
      } else {
        setLatest(null);
        setConnected(true);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        if (timedOut) {
          setConnected(false);
          setHasTried(true);
        }
        return;
      }
      setConnected(false);
      setHasTried(true);
    } finally {
      clearTimeout(timeout);
      if (latestAbortRef.current === controller) {
        latestAbortRef.current = null;
        latestDeviceRef.current = "";
        latestLoadingRef.current = false;
      }
    }
  }, [router, selectedDevice]);

  const fetchHistory = useCallback(async (start: Date, end: Date) => {
    const token = localStorage.getItem("adminToken");
    if (!token) return;
    const headers = { Authorization: `Bearer ${token}` };
    const deviceId = selectedDevice;
    if (!deviceId) return;

    const range = `device_id=${encodeURIComponent(deviceId)}&from=${start.toISOString()}&to=${end.toISOString()}`;

    try {
      let entries: NormalizedHistoryEntry[] = [];
      const res = await fetch(`${API_URL}/api/iot/history?${range}`, { headers });
      if (res.ok) entries = normalizeHistoryEntries(await res.json());

      if (entries.length === 0) {
        const logsRes = await fetch(`${API_URL}/api/iot/logs?${range}&page=0&pageSize=300`, { headers });
        if (logsRes.ok) entries = normalizeHistoryEntries(await logsRes.json());
      }

      entries = [...entries].sort((a, b) => {
        const ta = Date.parse(a.time);
        const tb = Date.parse(b.time);
        if (Number.isNaN(ta) || Number.isNaN(tb)) return 0;
        return ta - tb;
      });

      setHistory(entries);
    } catch {}
  }, [selectedDevice]);

  const goBack = useCallback(() => {
    const newEnd = new Date(windowEnd.getTime() - STEP_MS);
    const newStart = new Date(windowStart.getTime() - STEP_MS);
    setWindowEnd(newEnd);
    setWindowStart(newStart);
    setIsLive(false);
    fetchHistory(newStart, newEnd);
  }, [windowEnd, windowStart, fetchHistory]);

  const goForward = useCallback(() => {
    const newEnd = new Date(windowEnd.getTime() + STEP_MS);
    const newStart = new Date(windowStart.getTime() + STEP_MS);
    const now = new Date();
    if (newEnd >= now) {
      setWindowEnd(now);
      setWindowStart(new Date(now.getTime() - WINDOW_MS));
      setIsLive(true);
    } else {
      setWindowEnd(newEnd);
      setWindowStart(newStart);
      setIsLive(false);
    }
    fetchHistory(newStart, newEnd >= now ? now : newEnd);
  }, [windowEnd, windowStart, fetchHistory]);

  const goLive = useCallback(() => {
    const now = new Date();
    setWindowEnd(now);
    setWindowStart(new Date(now.getTime() - WINDOW_MS));
    setIsLive(true);
    fetchHistory(new Date(now.getTime() - WINDOW_MS), now);
  }, [fetchHistory]);

  useEffect(() => {
    fetchDeviceList();
    const registryInterval = setInterval(fetchDeviceList, 15000);
    return () => clearInterval(registryInterval);
  }, [fetchDeviceList]);

  useEffect(() => {
    if (selectedDevice) fetchESPStatus(selectedDevice);
  }, [fetchESPStatus, selectedDevice]);

  useEffect(() => {
    setLatest(null);
    setHistory([]);
    fetchLatest();
    const latestInterval = setInterval(fetchLatest, 1500);
    // Never leave the full-page loader running forever if /latest is slow or
    // unreachable. After this grace period the dashboard shows its normal
    // "Awaiting telemetry" / error state instead.
    const connectionFallback = setTimeout(() => setHasTried(true), 6000);
    return () => {
      clearInterval(latestInterval);
      clearTimeout(connectionFallback);
      if (latestAbortRef.current) {
        latestAbortRef.current.abort();
        latestAbortRef.current = null;
        latestDeviceRef.current = "";
        latestLoadingRef.current = false;
      }
    };
  }, [fetchLatest]);

  useEffect(() => {
    const now = new Date();
    if (isLive) {
      setWindowEnd(now);
      setWindowStart(new Date(now.getTime() - WINDOW_MS));
      fetchHistory(new Date(now.getTime() - WINDOW_MS), now);
      const interval = setInterval(() => {
        const n = new Date();
        setWindowEnd(n);
        setWindowStart(new Date(n.getTime() - WINDOW_MS));
        fetchHistory(new Date(n.getTime() - WINDOW_MS), n);
      }, 5000);
      return () => clearInterval(interval);
    }
  }, [isLive, fetchHistory]);

  useEffect(() => {
    if (selectedDevice) {
      const espInterval = setInterval(() => fetchESPStatus(selectedDevice), 10000);
      return () => clearInterval(espInterval);
    }
  }, [fetchESPStatus, selectedDevice]);

  useEffect(() => {
    const tick = setInterval(() => {
      const t = lastFetchRef.current;
      if (!t) { setAgo("--"); return; }
      const secs = Math.floor((Date.now() - t) / 1000);
      setAgo(secs < 5 ? "just now" : secs < 60 ? `${secs}s ago` : `${Math.floor(secs / 60)}m ago`);
    }, 1000);
    return () => clearInterval(tick);
  }, []);

  const handleExportCSV = async () => {
    const token = localStorage.getItem("adminToken");
    try {
      const res = await fetch(`${API_URL}/api/iot/export-csv?device_id=${selectedDevice}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) throw new Error("Export failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `device_${selectedDevice}_data.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error("CSV export error:", err);
    }
  };

  const verifyDangerPassword = async (password: string): Promise<boolean> => {
    const token = localStorage.getItem("adminToken");
    setDangerVerifying(true);
    setDangerError("");
    try {
      const res = await fetch(`${API_URL}/api/auth/verify-danger`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ password })
      });
      const data = await res.json();
      if (res.ok && data.verified) return true;
      setDangerError(data.error || "Verification failed");
      return false;
    } catch {
      setDangerError("Network error");
      return false;
    } finally {
      setDangerVerifying(false);
    }
  };

  const executeMockToggle = async () => {
    const token = localStorage.getItem("adminToken");
    try {
      const res = await fetch(`${API_URL}/api/iot/mock-toggle`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ device_id: selectedDevice, enable: !mockMode })
      });
      if (res.ok) {
        const d = await res.json();
        setMockMode(d.mockMode);
      }
    } catch (err) {
      console.error("Mock toggle error:", err);
    }
  };

  const executeResetEnergy = async () => {
    const token = localStorage.getItem("adminToken");
    setResetting(true);
    try {
      await fetch(`${API_URL}/api/iot/reset-energy`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ device_id: selectedDevice })
      });
      setTimeout(() => setResetting(false), 2000);
    } catch {
      setResetting(false);
    }
  };

  const openDangerDialog = (action: "mock" | "reset") => {
    setDangerPassword("");
    setDangerError("");
    setDangerDialog({ action, visible: true });
  };

  const handleDangerConfirm = async () => {
    const ok = await verifyDangerPassword(dangerPassword);
    if (!ok) return;
    setDangerDialog({ ...dangerDialog, visible: false });
    if (dangerDialog.action === "mock") executeMockToggle();
    else executeResetEnergy();
  };

  const handleLogout = () => {
    localStorage.removeItem("adminToken");
    localStorage.removeItem("adminRole");
    router.push("/");
  };

  const selectedDeviceInfo = deviceList.find((device) => device.deviceId === selectedDevice);
  const selectedDeviceType = normalizeHardwareType(selectedDeviceInfo?.deviceType);

  const currentHistory = history.map((h) => ({
    time: h.time,
    "R-Phase": h.R_current,
    "Y-Phase": h.Y_current,
    "B-Phase": h.B_current,
  }));  const voltageHistory = history.map((h) => ({
    time: h.time,
    "R-Phase": h.R_voltage,
    "Y-Phase": h.Y_voltage,
    "B-Phase": h.B_voltage,
  }));

  const powerHistory = history.map((h) => ({
    time: h.time,
    "R-Phase": h.R_power / 1000,
    "Y-Phase": h.Y_power / 1000,
    "B-Phase": h.B_power / 1000,
  }));

  const freqHistory = history.map((h) => ({
    time: h.time,
    "R-Phase": h.R_freq,
    "Y-Phase": h.Y_freq,
    "B-Phase": h.B_freq,
  }));

  const pfHistory = history.map((h) => ({
    time: h.time,
    "R-Phase": h.R_pf,
    "Y-Phase": h.Y_pf,
    "B-Phase": h.B_pf,
  }));

  const energyHistory = history.map((h) => ({
    time: h.time,
    "R-Phase": h.R_energy,
    "Y-Phase": h.Y_energy,
    "B-Phase": h.B_energy,
  }));

  function fmt(d: Date): string {
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }

  function formatChartTime(time: string): string {
    if (time.includes("T") || time.includes("-")) {
      const d = new Date(time);
      return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    }
    return time.substring(0, 5);
  }

  if (!deviceListLoaded && !deviceListError) {
    return <TelemetryLoader message="Connecting to the device registry..." />;
  }

  if (deviceListError && deviceList.length === 0) {
    return (
      <div className="min-h-screen bg-[#f8fafc] flex items-center justify-center p-4">
        <div className="w-full max-w-lg bg-white border border-border rounded-2xl shadow-sm p-6 md:p-8 text-center">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-red-50 border border-red-200 flex items-center justify-center">
            <WifiOff size={22} className="text-red-500" />
          </div>
          <h1 className="text-lg font-bold text-slate-900 mt-4">Device registry unavailable</h1>
          <p className="text-xs text-slate-500 mt-2 leading-relaxed">
            The dashboard could not load the device registry from{" "}
            <code className="font-mono text-[11px] bg-slate-100 border border-border px-1.5 py-0.5 rounded">
              {API_URL}
            </code>
            .
          </p>
          <div className="mt-4 p-3 bg-red-50 border border-red-200 rounded-lg text-left">
            <div className="flex items-start gap-2">
              <AlertTriangle size={14} className="text-red-500 mt-0.5 shrink-0" />
              <p className="text-[11px] text-red-700 font-medium break-words">{deviceListError}</p>
            </div>
          </div>
          <p className="text-[11px] text-slate-400 mt-3 leading-relaxed">
            Make sure the backend process is running and <code className="font-mono">NEXT_PUBLIC_API_URL</code>{" "}
            points to it. If you recently changed the MongoDB Atlas URL, confirm the cluster is reachable and the
            database name is correct.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-2 mt-5">
            <button
              onClick={() => {
                setDeviceListError("");
                setDeviceListLoaded(false);
                fetchDeviceList();
              }}
              className="w-full sm:w-auto flex items-center justify-center gap-1.5 text-xs font-bold bg-primary text-white px-4 py-2 rounded-lg hover:bg-primary/90 transition-colors cursor-pointer"
            >
              <RefreshCw size={14} /> Retry connection
            </button>
            <Link
              href="/admin/devices"
              className="w-full sm:w-auto flex items-center justify-center gap-1.5 text-xs font-bold text-slate-600 bg-slate-50 border border-border px-4 py-2 rounded-lg hover:bg-slate-100 transition-colors"
            >
              <Monitor size={14} /> Open Devices
            </Link>
          </div>
          <button
            onClick={handleLogout}
            className="mt-4 text-[11px] font-bold text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  if (deviceListLoaded && deviceList.length === 0) {
    return (
      <div className="min-h-screen bg-[#f8fafc] flex items-center justify-center p-4">
        <div className="w-full max-w-lg bg-white border border-border rounded-2xl shadow-sm p-6 md:p-8 text-center">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-primary/5 border border-primary/20 flex items-center justify-center">
            <Cpu size={22} className="text-primary" />
          </div>
          <h1 className="text-lg font-bold text-slate-900 mt-4">No devices registered yet</h1>
          <p className="text-xs text-slate-500 mt-2 leading-relaxed">
            The telemetry backend is reachable, but this database does not contain any devices. A new DTMS or DPS
            appears automatically after its first heartbeat or telemetry packet.
          </p>
          <div className="mt-4 p-3 bg-blue-50 border border-blue-200 rounded-lg text-left">
            <p className="text-[11px] text-blue-800 leading-relaxed">
              <span className="font-bold">First installation?</span> Pre-register a DTMS so DPS units can be mapped
              to it before the DTMS comes online.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-2 mt-5">
            <Link
              href="/admin/devices"
              className="w-full sm:w-auto flex items-center justify-center gap-1.5 text-xs font-bold bg-primary text-white px-4 py-2 rounded-lg hover:bg-primary/90 transition-colors"
            >
              <Monitor size={14} /> Open Devices
            </Link>
            <button
              onClick={() => {
                setDeviceListError("");
                setDeviceListLoaded(false);
                fetchDeviceList();
              }}
              className="w-full sm:w-auto flex items-center justify-center gap-1.5 text-xs font-bold text-slate-600 bg-slate-50 border border-border px-4 py-2 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <RefreshCw size={14} /> Check again
            </button>
          </div>
          <p className="text-[11px] text-slate-400 mt-4">
            This page retries automatically every 15 seconds.
          </p>
          <button
            onClick={handleLogout}
            className="mt-3 text-[11px] font-bold text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  if (!hasTried) {
    return <TelemetryLoader message="Establishing telemetry connection..." />;
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex text-sm selection:bg-primary/20">
      {sidebarOpen && (
        <div className="fixed inset-0 bg-black/50 z-40 lg:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      <aside className={`fixed inset-y-0 left-0 z-50 w-64 bg-white border-r border-border flex flex-col transform transition-transform duration-300 ease-in-out lg:relative lg:translate-x-0 lg:z-auto lg:h-screen lg:sticky lg:top-0 shrink-0 shadow-lg shadow-slate-200/50 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}>
        <div className="h-20 flex items-center gap-2.5 px-6 border-b border-border">
            <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="h-8 w-8 text-primary">
              <path d="M12 2L4 7V17L12 22L20 17V7L12 2Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"/>
              <path d="M12 6L8 9V15L12 18L16 15V9L12 6Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" opacity="0.6"/>
              <path d="M12 10L10.5 12L12 14L13.5 12L12 10Z" fill="currentColor" opacity="0.8"/>
            </svg>
          <span className="font-bold tracking-tight text-lg text-slate-900">CHETRIKA<span className="font-extrabold text-primary ml-0.5">RAYZ</span></span>
          <button onClick={() => setSidebarOpen(false)} className="lg:hidden ml-auto p-1 text-slate-400 hover:text-slate-900 transition-colors cursor-pointer">
            <X size={20} strokeWidth={2} />
          </button>
        </div>
        <div className="flex-1 px-4 py-6 space-y-2">
          <button className="w-full flex items-center gap-3 bg-primary text-white px-4 py-2.5 rounded-lg text-sm font-bold shadow-md shadow-primary/20 transition-all hover:bg-primary/90 active:scale-95 cursor-pointer">
              <LayoutDashboard size={18} strokeWidth={2} /> System Dashboard
          </button>
          <button onClick={() => { router.push("/admin/logs"); setSidebarOpen(false); }} className="w-full flex items-center gap-3 text-slate-500 hover:text-slate-900 hover:bg-slate-50 px-4 py-2.5 rounded-lg text-sm font-bold transition-all cursor-pointer">
            <FileText size={18} strokeWidth={2} /> Telemetry Logs
          </button>
          <button onClick={() => { router.push("/admin/phase-swappers"); setSidebarOpen(false); }} className="w-full flex items-center gap-3 text-slate-500 hover:text-slate-900 hover:bg-slate-50 px-4 py-2.5 rounded-lg text-sm font-bold transition-all cursor-pointer">
            <Shuffle size={18} strokeWidth={2} /> Phase Swappers
          </button>
          <button onClick={() => { router.push("/admin/devices"); setSidebarOpen(false); }} className="w-full flex items-center gap-3 text-slate-500 hover:text-slate-900 hover:bg-slate-50 px-4 py-2.5 rounded-lg text-sm font-bold transition-all cursor-pointer">
            <Monitor size={18} strokeWidth={2} /> Devices
          </button>
          <button onClick={() => { router.push("/admin/firmware"); setSidebarOpen(false); }} className="w-full flex items-center gap-3 text-slate-500 hover:text-slate-900 hover:bg-slate-50 px-4 py-2.5 rounded-lg text-sm font-bold transition-all cursor-pointer">
            <Cpu size={18} strokeWidth={2} /> Firmware
          </button>
        </div>
        {role === "superadmin" && (
          <div className="px-4 py-4 border-t border-border space-y-2">
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider px-1">Admin Actions</p>
            <button onClick={() => openDangerDialog("mock")} className={`w-full flex items-center gap-3 text-xs font-bold px-4 py-2.5 rounded-lg transition-all cursor-pointer ${mockMode ? 'bg-amber-500 text-white' : 'text-slate-500 hover:text-slate-900 hover:bg-slate-50'}`}>
              <RefreshCw size={14} strokeWidth={2} className={mockMode ? 'animate-spin-slow' : ''} />
              {mockMode ? 'Mock ON' : 'Mock OFF'}
            </button>
            <button onClick={handleExportCSV} className="w-full flex items-center gap-3 text-xs font-bold text-slate-500 hover:text-slate-900 hover:bg-slate-50 px-4 py-2.5 rounded-lg transition-all cursor-pointer">
              <FileText size={14} strokeWidth={2} /> Export CSV
            </button>
            <button onClick={() => openDangerDialog("reset")} disabled={resetting} className={`w-full flex items-center gap-3 text-xs font-bold px-4 py-2.5 rounded-lg transition-all cursor-pointer disabled:opacity-50 ${resetting ? 'bg-green-500 text-white' : 'text-slate-500 hover:text-slate-900 hover:bg-slate-50'}`}>
              <Zap size={14} strokeWidth={2} />
              {resetting ? "Reset Sent" : "Reset Energy"}
            </button>
          </div>
        )}
        <div className="p-4 border-t border-border bg-slate-50/50">
          <button onClick={handleLogout} className="flex items-center gap-3 text-red-500 hover:text-red-700 hover:bg-red-50 rounded-lg px-4 py-2.5 w-full text-left text-sm font-bold transition-colors cursor-pointer">
            <LogOut size={18} strokeWidth={2} /> Terminate Session
          </button>
        </div>
      </aside>

      <main className="flex-1 flex flex-col min-w-0 bg-slate-50">
        <header className="min-h-16 bg-white border-b border-border flex items-center justify-between px-4 md:px-8 shrink-0 z-10 sticky top-0 shadow-sm shadow-slate-200/50 gap-3">
          <div className="flex items-center gap-3 min-w-0 flex-shrink">
            <button onClick={() => setSidebarOpen(true)} className="lg:hidden p-2 -ml-1 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-all cursor-pointer">
              <Menu size={20} strokeWidth={2} />
            </button>
            <span className="text-sm md:text-base font-bold text-slate-900 tracking-tight truncate">System Dashboard</span>
          </div>
          <div className="flex items-center gap-1.5 md:gap-3 text-xs md:text-sm flex-shrink-0">
            <span className="px-2 md:px-3 py-1.5 border border-primary/20 bg-primary/5 text-primary rounded-lg font-bold text-xs md:text-sm whitespace-nowrap">
              {role === "superadmin" ? "SAdmin" : "Admin"}
            </span>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-4 md:space-y-6">
          {/* Device Selector Bar */}
          <div className="bg-white border border-border rounded-xl px-4 md:px-5 py-3 shadow-sm flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Device</span>
              <select
                value={selectedDevice}
                onChange={(e) => setSelectedDevice(e.target.value)}
                className="text-xs md:text-sm font-bold bg-slate-50 border border-border px-2 md:px-3 py-1.5 rounded-lg text-slate-900 cursor-pointer outline-none hover:bg-slate-100 transition-colors focus:ring-2 focus:ring-primary/20 focus:border-primary font-mono"
              >
                {deviceList.map((s) => {
                  const type = normalizeHardwareType(s.deviceType);
                  return (
                    <option key={s.deviceId} value={s.deviceId}>
                      {s.deviceId}{type ? ` · ${hardwareTypeLabel(type)}` : ""}
                    </option>
                  );
                })}
              </select>
              <HardwareBadge type={selectedDeviceInfo?.deviceType} />
              {latest?.source === "dtms" && (
                <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-full">
                  DTMS log feed
                </span>
              )}
            </div>
            <div className="flex items-center gap-3 text-xs flex-wrap">
              {latest && latest.reportedPhases.length < 3 && (
                <span className="inline-flex items-center gap-1.5 font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                  Single-phase: {latest.reportedPhases.join(", ")} reported
                </span>
              )}
              <span className={`inline-flex items-center gap-1.5 font-medium ${
                selectedDeviceType === "DTMS"
                  ? (latest ? 'text-green-600' : 'text-amber-600')
                  : (espConnected ? 'text-green-600' : 'text-red-500')
              }`}>
                <Radio size={12} strokeWidth={2} />
                {selectedDeviceType === "DTMS"
                  ? (latest ? 'DTMS reporting' : 'Awaiting telemetry')
                  : (espConnected ? 'Connected' : 'Disconnected')}
              </span>
              <span className={`inline-flex items-center gap-1.5 font-medium ${
                connected && latest ? 'text-green-600' : connected ? 'text-amber-600' : 'text-red-500'
              }`}>
                <span className={`inline-block w-2 h-2 rounded-full ${
                  connected && latest ? 'bg-green-500 animate-pulse' : connected ? 'bg-amber-500' : 'bg-red-500'
                }`} />
                {connected ? (latest ? 'Live' : 'No data') : 'Error'}
              </span>
              {latest && <span className="text-slate-400 font-medium">{ago}</span>}
            </div>
          </div>

          {!latest ? (
            <div className="bg-white border border-border p-6 md:p-10 text-center rounded-xl">
              <p className="text-slate-500 text-sm">Waiting for sensor data from device {selectedDevice}...</p>
              <p className="text-xs text-slate-500 mt-2">Ensure the device or mock data generator is running.</p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
                <PhaseCard label="R-Phase" data={latest.phases.R} color="#dc2626" icon="R" reported={latest.reportedPhases.includes("R")} />
                <PhaseCard label="Y-Phase" data={latest.phases.Y} color="#d97706" icon="Y" reported={latest.reportedPhases.includes("Y")} />
                <PhaseCard label="B-Phase" data={latest.phases.B} color="#2563eb" icon="B" reported={latest.reportedPhases.includes("B")} />
                <NeutralCard current={latest.neutralCurrent} />
              </div>

              {history.length > 1 && (
                <>
                  <div className="flex items-center justify-between bg-white border border-border rounded-xl px-4 py-3 shadow-sm">
                    <div className="flex items-center gap-2">
                      <button onClick={goBack} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 transition-colors cursor-pointer">
                        <ChevronLeft size={18} strokeWidth={2} />
                      </button>
                      <span className="text-sm font-bold text-slate-900 min-w-[140px] text-center">
                        {fmt(windowStart)} — {fmt(windowEnd)}
                      </span>
                      <button onClick={goForward} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 transition-colors cursor-pointer">
                        <ChevronRight size={18} strokeWidth={2} />
                      </button>
                    </div>
                    {!isLive && (
                      <button onClick={goLive} className="text-xs font-bold text-primary bg-primary/5 hover:bg-primary/10 border border-primary/20 px-3 py-1.5 rounded-lg transition-colors cursor-pointer">
                        Back to Live
                      </button>
                    )}
                    {isLive && (
                      <span className="text-xs font-bold text-green-600 bg-green-50 px-3 py-1.5 rounded-lg flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 bg-green-500 rounded-full animate-pulse"></span>
                        Live
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 md:gap-6">
                    <ChartCard title="Phase Currents" subtitle="Amperage (A)">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={currentHistory}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                          <XAxis dataKey="time" stroke="#64748b" tickLine={false} axisLine={false} tickFormatter={formatChartTime} />
                          <YAxis stroke="#64748b" tickLine={false} axisLine={false} />
                          <Tooltip contentStyle={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 0, fontSize: 12 }} labelFormatter={(l) => formatChartTime(String(l))} />
                          <Area type="monotone" dataKey="R-Phase" stroke="#dc2626" fill="#dc2626" fillOpacity={0.06} strokeWidth={1.5} dot={false} />
                          <Area type="monotone" dataKey="Y-Phase" stroke="#d97706" fill="#d97706" fillOpacity={0.06} strokeWidth={1.5} dot={false} />
                          <Area type="monotone" dataKey="B-Phase" stroke="#2563eb" fill="#2563eb" fillOpacity={0.06} strokeWidth={1.5} dot={false} />
                        </AreaChart>
                      </ResponsiveContainer>
                    </ChartCard>

                    <ChartCard title="Phase Voltages" subtitle="Voltage (V)">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={voltageHistory}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                          <XAxis dataKey="time" stroke="#64748b" tickLine={false} axisLine={false} tickFormatter={formatChartTime} />
                          <YAxis stroke="#64748b" tickLine={false} axisLine={false} />
                          <Tooltip contentStyle={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 0, fontSize: 12 }} labelFormatter={(l) => formatChartTime(String(l))} />
                          <Area type="monotone" dataKey="R-Phase" stroke="#dc2626" fill="#dc2626" fillOpacity={0.06} strokeWidth={1.5} dot={false} />
                          <Area type="monotone" dataKey="Y-Phase" stroke="#d97706" fill="#d97706" fillOpacity={0.06} strokeWidth={1.5} dot={false} />
                          <Area type="monotone" dataKey="B-Phase" stroke="#2563eb" fill="#2563eb" fillOpacity={0.06} strokeWidth={1.5} dot={false} />
                        </AreaChart>
                      </ResponsiveContainer>
                    </ChartCard>

                    <ChartCard title="Phase Power" subtitle="Real power (kW)">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={powerHistory}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                          <XAxis dataKey="time" stroke="#64748b" tickLine={false} axisLine={false} tickFormatter={formatChartTime} />
                          <YAxis stroke="#64748b" tickLine={false} axisLine={false} />
                          <Tooltip contentStyle={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 0, fontSize: 12 }} labelFormatter={(l) => formatChartTime(String(l))} />
                          <Area type="monotone" dataKey="R-Phase" stroke="#dc2626" fill="#dc2626" fillOpacity={0.06} strokeWidth={1.5} dot={false} />
                          <Area type="monotone" dataKey="Y-Phase" stroke="#d97706" fill="#d97706" fillOpacity={0.06} strokeWidth={1.5} dot={false} />
                          <Area type="monotone" dataKey="B-Phase" stroke="#2563eb" fill="#2563eb" fillOpacity={0.06} strokeWidth={1.5} dot={false} />
                        </AreaChart>
                      </ResponsiveContainer>
                    </ChartCard>

                    <ChartCard title="Frequency" subtitle="Line frequency (Hz)">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={freqHistory}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                          <XAxis dataKey="time" stroke="#64748b" tickLine={false} axisLine={false} tickFormatter={formatChartTime} />
                          <YAxis domain={[49, 51]} stroke="#64748b" tickLine={false} axisLine={false} />
                          <Tooltip contentStyle={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 0, fontSize: 12 }} labelFormatter={(l) => formatChartTime(String(l))} />
                          <Area type="monotone" dataKey="R-Phase" stroke="#dc2626" fill="#dc2626" fillOpacity={0.06} strokeWidth={1.5} dot={false} />
                          <Area type="monotone" dataKey="Y-Phase" stroke="#d97706" fill="#d97706" fillOpacity={0.06} strokeWidth={1.5} dot={false} />
                          <Area type="monotone" dataKey="B-Phase" stroke="#2563eb" fill="#2563eb" fillOpacity={0.06} strokeWidth={1.5} dot={false} />
                        </AreaChart>
                      </ResponsiveContainer>
                    </ChartCard>

                    <ChartCard title="Power Factor" subtitle="PF trend">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={pfHistory}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                          <XAxis dataKey="time" stroke="#64748b" tickLine={false} axisLine={false} tickFormatter={formatChartTime} />
                          <YAxis domain={[0.5, 1]} stroke="#64748b" tickLine={false} axisLine={false} />
                          <Tooltip contentStyle={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 0, fontSize: 12 }} labelFormatter={(l) => formatChartTime(String(l))} />
                          <Area type="monotone" dataKey="R-Phase" stroke="#dc2626" fill="#dc2626" fillOpacity={0.06} strokeWidth={1.5} dot={false} />
                          <Area type="monotone" dataKey="Y-Phase" stroke="#d97706" fill="#d97706" fillOpacity={0.06} strokeWidth={1.5} dot={false} />
                          <Area type="monotone" dataKey="B-Phase" stroke="#2563eb" fill="#2563eb" fillOpacity={0.06} strokeWidth={1.5} dot={false} />
                        </AreaChart>
                      </ResponsiveContainer>
                    </ChartCard>

                    <ChartCard title="Energy" subtitle="Cumulative energy (kWh)">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={energyHistory}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                          <XAxis dataKey="time" stroke="#64748b" tickLine={false} axisLine={false} tickFormatter={formatChartTime} />
                          <YAxis stroke="#64748b" tickLine={false} axisLine={false} />
                          <Tooltip contentStyle={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 0, fontSize: 12 }} labelFormatter={(l) => formatChartTime(String(l))} />
                          <Area type="monotone" dataKey="R-Phase" stroke="#dc2626" fill="#dc2626" fillOpacity={0.06} strokeWidth={1.5} dot={false} />
                          <Area type="monotone" dataKey="Y-Phase" stroke="#d97706" fill="#d97706" fillOpacity={0.06} strokeWidth={1.5} dot={false} />
                          <Area type="monotone" dataKey="B-Phase" stroke="#2563eb" fill="#2563eb" fillOpacity={0.06} strokeWidth={1.5} dot={false} />
                        </AreaChart>
                      </ResponsiveContainer>
                    </ChartCard>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </main>

      {dangerDialog.visible && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50" onClick={() => setDangerDialog({ ...dangerDialog, visible: false })}>
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm mx-4 p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-3 mb-4 pb-3 border-b border-red-200">
              <div className="w-9 h-9 flex items-center justify-center rounded-full bg-red-100">
                <ShieldAlert size={18} className="text-red-600" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Danger Zone</h3>
                <p className="text-xs text-slate-500">
                  {dangerDialog.action === "mock" ? "Toggle mock data generator" : "Reset energy counters"}
                </p>
              </div>
            </div>
            <p className="text-xs text-slate-600 mb-4">Enter danger zone password to proceed.</p>
            <input
              type="password"
              autoFocus
              placeholder="Danger zone password"
              value={dangerPassword}
              onChange={(e) => { setDangerPassword(e.target.value); setDangerError(""); }}
              onKeyDown={(e) => { if (e.key === "Enter") handleDangerConfirm(); }}
              className="w-full text-sm border border-border rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-red-200 focus:border-red-400 mb-3"
            />
            {dangerError && <p className="text-xs text-red-600 mb-3">{dangerError}</p>}
            <div className="flex justify-end gap-2">
              <button onClick={() => setDangerDialog({ ...dangerDialog, visible: false })} className="text-xs font-bold text-slate-600 px-4 py-2 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer">
                Cancel
              </button>
              <button onClick={handleDangerConfirm} disabled={dangerVerifying || !dangerPassword} className="text-xs font-bold bg-red-600 text-white px-4 py-2 rounded-lg hover:bg-red-700 transition-colors disabled:opacity-50 cursor-pointer">
                {dangerVerifying ? "Verifying..." : "Confirm"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ChartCard({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="bg-white border border-border rounded-xl p-5 shadow-sm">
      <div className="pb-3 mb-4 border-b border-border">
        <h3 className="text-sm font-bold text-slate-900">{title}</h3>
        <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
      </div>
      <div className="h-48 md:h-64 text-xs font-mono">
        {children}
      </div>
    </div>
  );
}
