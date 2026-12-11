"use client";

import { useRef, useState } from "react";
import { FlaskConical, Play, Square, CheckCircle2, XCircle, MinusCircle, Loader2, Circle, Hand, Eye, Printer, History, ShieldAlert, ChevronLeft, Trash2 } from "lucide-react";
import { apiJson, errorMessage, isAbortError, query, seg } from "../lib/api";
import { usePolling } from "../lib/hooks";
import { dpsPlan, dtmsPlan, type StepDef, type StepStatus } from "../lib/benchPlans";

interface Device { deviceId: string; name?: string; deviceType?: "DTMS" | "DPS" | null; firmwareVersion: string; lastSeen: string | null }

interface StepState {
  key: string;
  title: string;
  kind: StepDef["kind"];
  status: StepStatus;
  detail: string;
  startedAt?: string | null;
  finishedAt?: string | null;
}

interface BenchTest {
  _id: string;
  deviceId: string;
  deviceType: "DTMS" | "DPS" | null;
  firmwareVersion: string;
  operator: string;
  status: "running" | "passed" | "failed" | "aborted";
  steps: StepState[];
  notes: string;
  startedAt: string;
  finishedAt: string | null;
  options?: { cycles?: number };
  counts?: Record<string, number>;
}

type OperatorChoice = "start" | "pass" | "fail" | "skip";

const KIND_LABEL = { auto: "Automatic", assisted: "Assisted", manual: "Manual" } as const;

function StatusIcon({ status }: { status: StepStatus }) {
  switch (status) {
    case "passed": return <CheckCircle2 size={18} className="text-green-500 shrink-0" aria-label="passed" />;
    case "failed": return <XCircle size={18} className="text-red-500 shrink-0" aria-label="failed" />;
    case "skipped": return <MinusCircle size={18} className="text-slate-400 shrink-0" aria-label="skipped" />;
    case "running": return <Loader2 size={18} className="text-primary animate-spin shrink-0" aria-label="running" />;
    default: return <Circle size={18} className="text-slate-300 shrink-0" aria-label="pending" />;
  }
}

const RESULT_STYLE: Record<string, string> = {
  passed: "text-green-500 bg-green-50 ring-green-200",
  failed: "text-red-500 bg-red-50 ring-red-200",
  aborted: "text-amber-500 bg-amber-50 ring-amber-200",
  running: "text-blue-500 bg-blue-50 ring-blue-200",
};

const fmtTime = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "—";

function Report({ test, onBack, onDelete }: { test: BenchTest; onBack: () => void; onDelete?: () => void }) {
  const counts = test.steps.reduce<Record<string, number>>((a, s) => ({ ...a, [s.status]: (a[s.status] || 0) + 1 }), {});
  return (
    <div className="space-y-5 print-report">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <button onClick={onBack} className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-900 cursor-pointer">
          <ChevronLeft size={14} aria-hidden="true" /> Back
        </button>
        <div className="ml-auto flex gap-2">
          {onDelete && (
            <button onClick={onDelete} className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-red-500 px-3 py-2 rounded-lg hover:bg-red-50 cursor-pointer">
              <Trash2 size={14} aria-hidden="true" /> Delete
            </button>
          )}
          <button onClick={() => window.print()} className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 px-3 py-2 rounded-lg cursor-pointer">
            <Printer size={14} aria-hidden="true" /> Print / save PDF
          </button>
        </div>
      </div>

      <div className="glass rounded-2xl p-6">
        <div className="flex flex-wrap items-start gap-4">
          <div>
            <p className="text-[11px] uppercase tracking-[0.16em] text-slate-400 font-semibold">Bench test report · Chetrika Rayz</p>
            <h2 className="text-xl font-semibold text-slate-900 font-mono mt-1">{test.deviceId}</h2>
          </div>
          <span className={`ml-auto text-xs font-bold uppercase tracking-wider px-3 py-1 rounded-full ring-1 ring-inset ${RESULT_STYLE[test.status]}`}>{test.status}</span>
        </div>
        <dl className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-5 text-xs">
          {[
            ["Hardware", test.deviceType || "—"],
            ["Firmware", test.firmwareVersion ? `v${test.firmwareVersion}` : "—"],
            ["Operator", test.operator],
            ["Steps", `${counts.passed || 0} passed · ${counts.failed || 0} failed · ${counts.skipped || 0} skipped`],
            ["Started", fmtTime(test.startedAt)],
            ["Finished", fmtTime(test.finishedAt)],
            ["Switching cycles", test.options?.cycles ? String(test.options.cycles) : "—"],
          ].map(([k, v]) => (
            <div key={k}>
              <dt className="text-slate-400">{k}</dt>
              <dd className="text-slate-800 font-medium mt-0.5">{v}</dd>
            </div>
          ))}
        </dl>
      </div>

      <ol className="glass rounded-2xl divide-y divide-border overflow-hidden">
        {test.steps.map((s, i) => (
          <li key={s.key} className="flex gap-3 px-5 py-3">
            <span className="text-[11px] font-mono text-slate-400 w-6 pt-0.5">{String(i + 1).padStart(2, "0")}</span>
            <StatusIcon status={s.status} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-slate-900 font-medium">{s.title}</span>
                <span className="text-[10px] uppercase tracking-wider text-slate-400">{KIND_LABEL[s.kind]}</span>
              </div>
              {s.detail && <p className="text-xs text-slate-500 mt-0.5 break-words">{s.detail}</p>}
            </div>
          </li>
        ))}
      </ol>

      {test.notes && (
        <div className="glass rounded-2xl p-5">
          <p className="text-[11px] uppercase tracking-[0.16em] text-slate-400 font-semibold mb-2">Notes</p>
          <p className="text-sm text-slate-700 whitespace-pre-wrap">{test.notes}</p>
        </div>
      )}
    </div>
  );
}

export default function BenchTestManager() {
  const [devices, setDevices] = useState<Device[]>([]);
  const [history, setHistory] = useState<BenchTest[]>([]);
  const [deviceId, setDeviceId] = useState("");
  const [cycles, setCycles] = useState(3);
  const [onBench, setOnBench] = useState(false);
  const [error, setError] = useState("");

  const [test, setTest] = useState<BenchTest | null>(null);
  const [steps, setSteps] = useState<StepState[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [progress, setProgress] = useState("");
  const [waitingFor, setWaitingFor] = useState<{ index: number; kind: "assisted" | "manual" } | null>(null);
  const [notes, setNotes] = useState("");
  const [viewing, setViewing] = useState<BenchTest | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const operatorRef = useRef<((c: OperatorChoice) => void) | null>(null);
  const stepsRef = useRef<StepState[]>([]);

  const load = async (signal?: AbortSignal) => {
    try {
      const [d, h] = await Promise.all([
        apiJson<{ devices?: Device[] }>("/api/iot/devices", { signal }),
        apiJson<{ tests?: BenchTest[] }>(`/api/iot/bench-tests${query({ limit: 30 })}`, { signal }),
      ]);
      setDevices(d.devices || []);
      setHistory(h.tests || []);
    } catch (err) {
      if (!isAbortError(err)) setError(errorMessage(err, "Failed to load devices"));
    }
  };
  usePolling(load, 20000);

  const device = devices.find(d => d.deviceId === deviceId);
  const plan: StepDef[] = !device ? [] : device.deviceType === "DPS" ? dpsPlan({ cycles }) : device.deviceType === "DTMS" ? dtmsPlan() : [];
  const [runPlan, setRunPlan] = useState<StepDef[]>([]);
  const running = !!test && test.status === "running";

  const persist = async (id: string, body: object) => {
    try {
      const d = await apiJson<{ test: BenchTest }>(`/api/iot/bench-tests/${seg(id)}`, { method: "PATCH", body });
      return d.test;
    } catch (err) {
      setError(`Could not save progress: ${errorMessage(err)}`);
      return null;
    }
  };

  const updateStep = (id: string, index: number, patch: Partial<StepState>) => {
    const next = stepsRef.current.map((s, i) => (i === index ? { ...s, ...patch } : s));
    stepsRef.current = next;
    setSteps(next);
    return persist(id, { steps: next });
  };

  const askOperator = (index: number, kind: "assisted" | "manual") =>
    new Promise<OperatorChoice>(resolve => {
      setWaitingFor({ index, kind });
      operatorRef.current = (c) => { setWaitingFor(null); operatorRef.current = null; resolve(c); };
    });

  const start = async () => {
    if (!device || plan.length === 0) return;
    setError("");
    setViewing(null);
    const planList = plan;
    setRunPlan(planList);
    const initial: StepState[] = plan.map(p => ({ key: p.key, title: p.title, kind: p.kind, status: "pending", detail: "" }));
    let created: BenchTest;
    try {
      created = (await apiJson<{ test: BenchTest }>("/api/iot/bench-tests", {
        method: "POST",
        body: { deviceId: device.deviceId, steps: initial, options: device.deviceType === "DPS" ? { cycles } : {} },
      })).test;
    } catch (err) {
      setError(errorMessage(err, "Could not start the bench test"));
      return;
    }
    stepsRef.current = initial;
    setSteps(initial);
    setTest(created);
    setNotes("");

    const controller = new AbortController();
    abortRef.current = controller;
    const ctx = { deviceId: device.deviceId, signal: controller.signal, progress: setProgress };

    try {
      for (let i = 0; i < planList.length; i++) {
        const def = planList[i];
        setActiveIndex(i);
        setProgress("");
        if (def.kind !== "auto") {
          const choice = await askOperator(i, def.kind);
          if (controller.signal.aborted) throw new DOMException("Aborted", "AbortError");
          if (choice === "skip") { await updateStep(created._id, i, { status: "skipped", detail: "skipped by operator", finishedAt: new Date().toISOString() }); continue; }
          if (def.kind === "manual") {
            await updateStep(created._id, i, { status: choice === "pass" ? "passed" : "failed", detail: `recorded by operator`, finishedAt: new Date().toISOString() });
            continue;
          }
        }
        const startedAt = new Date().toISOString();
        await updateStep(created._id, i, { status: "running", startedAt });
        let result;
        try {
          result = await def.run!(ctx);
        } catch (err) {
          if (isAbortError(err)) throw err;
          result = { passed: false, detail: errorMessage(err, "step error") };
        }
        await updateStep(created._id, i, { status: result.passed ? "passed" : "failed", detail: result.detail, finishedAt: new Date().toISOString() });
      }
      const failed = stepsRef.current.some(s => s.status === "failed");
      const done = await persist(created._id, { status: failed ? "failed" : "passed" });
      if (done) setTest(done);
    } catch (err) {
      if (!isAbortError(err)) setError(errorMessage(err));
      const idx = stepsRef.current.findIndex(s => s.status === "running");
      if (idx >= 0) await updateStep(created._id, idx, { status: "skipped", detail: "test stopped", finishedAt: new Date().toISOString() });
      const done = await persist(created._id, { status: "aborted" });
      if (done) setTest(done);
    } finally {
      setActiveIndex(-1);
      setProgress("");
      setWaitingFor(null);
      abortRef.current = null;
      load();
    }
  };

  const stop = () => {
    abortRef.current?.abort();
    operatorRef.current?.("skip");
  };

  const saveNotes = async () => {
    if (!test) return;
    const d = await persist(test._id, { notes });
    if (d) setTest(d);
  };

  const openReport = async (id: string) => {
    try {
      const d = await apiJson<{ test: BenchTest }>(`/api/iot/bench-tests/${seg(id)}`);
      setViewing(d.test);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const deleteReport = async (id: string) => {
    if (!window.confirm("Delete this bench-test report?")) return;
    try {
      await apiJson(`/api/iot/bench-tests/${seg(id)}`, { method: "DELETE" });
      setViewing(null);
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  if (viewing) {
    return <div className="max-w-4xl"><Report test={viewing} onBack={() => setViewing(null)} onDelete={() => deleteReport(viewing._id)} /></div>;
  }

  const finished = test && test.status !== "running";
  const current = waitingFor ? runPlan[waitingFor.index] : activeIndex >= 0 ? runPlan[activeIndex] : null;

  return (
    <div className="space-y-6 max-w-5xl">
      {error && <div role="alert" className="p-3 rounded-lg text-xs bg-red-50 ring-1 ring-inset ring-red-200 text-red-600">{error}</div>}

      {!running && (
        <section className="glass rounded-2xl p-6 space-y-5" aria-label="New bench test">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-primary/10 ring-1 ring-primary/25 flex items-center justify-center">
              <FlaskConical size={16} className="text-primary" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">New bench test</h2>
              <p className="text-xs text-slate-500">Checks a unit end to end through the real backend before it goes to the field.</p>
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="bt-device" className="block text-[11px] uppercase tracking-[0.14em] text-slate-400 font-semibold mb-1.5">Device</label>
              <select
                id="bt-device"
                value={deviceId}
                onChange={e => { setDeviceId(e.target.value); setOnBench(false); }}
                className="w-full font-mono text-sm rounded-lg px-3 py-2 ring-1 ring-inset ring-slate-300 focus:ring-primary outline-none"
              >
                <option value="">Select a device…</option>
                {devices.map(d => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.deviceId} · {d.deviceType || "untyped"}{d.name && d.name !== d.deviceId ? ` · ${d.name}` : ""} · v{d.firmwareVersion}
                  </option>
                ))}
              </select>
              {device && !device.deviceType && (
                <p className="text-xs text-amber-600 mt-2">Set this device&apos;s type (DTMS or DPS) on the Devices page first.</p>
              )}
            </div>
            {device?.deviceType === "DPS" && (
              <div>
                <label htmlFor="bt-cycles" className="block text-[11px] uppercase tracking-[0.14em] text-slate-400 font-semibold mb-1.5">Switching cycles (R, Y, B)</label>
                <input
                  id="bt-cycles"
                  type="number"
                  min={1}
                  max={20}
                  value={cycles}
                  onChange={e => setCycles(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
                  className="w-full font-mono text-sm rounded-lg px-3 py-2 ring-1 ring-inset ring-slate-300 focus:ring-primary outline-none"
                />
              </div>
            )}
          </div>

          {plan.length > 0 && (
            <>
              <div>
                <p className="text-[11px] uppercase tracking-[0.14em] text-slate-400 font-semibold mb-2">Plan · {plan.length} steps</p>
                <ol className="grid sm:grid-cols-2 gap-x-6 gap-y-1.5">
                  {plan.map((p, i) => (
                    <li key={p.key} className="flex items-center gap-2 text-xs text-slate-600">
                      <span className="font-mono text-slate-400 w-5">{i + 1}.</span>
                      {p.kind === "auto" ? <Circle size={10} className="text-slate-400" aria-hidden="true" /> : p.kind === "assisted" ? <Eye size={12} className="text-blue-500" aria-hidden="true" /> : <Hand size={12} className="text-amber-500" aria-hidden="true" />}
                      {p.title}
                    </li>
                  ))}
                </ol>
                <p className="text-[11px] text-slate-400 mt-3 flex flex-wrap gap-4">
                  <span className="inline-flex items-center gap-1.5"><Circle size={10} aria-hidden="true" /> automatic</span>
                  <span className="inline-flex items-center gap-1.5"><Eye size={12} className="text-blue-500" aria-hidden="true" /> you act, the page watches</span>
                  <span className="inline-flex items-center gap-1.5"><Hand size={12} className="text-amber-500" aria-hidden="true" /> you check and record</span>
                </p>
              </div>

              {device?.deviceType === "DPS" && (
                <label className="flex items-start gap-3 text-xs text-amber-700 bg-amber-50 ring-1 ring-inset ring-amber-200 rounded-xl px-4 py-3 cursor-pointer">
                  <input type="checkbox" checked={onBench} onChange={e => setOnBench(e.target.checked)} className="mt-0.5 accent-[#ff6b1f] w-4 h-4" />
                  <span>
                    <strong className="inline-flex items-center gap-1"><ShieldAlert size={13} aria-hidden="true" /> This unit is on the bench, not connected to a customer.</strong>{" "}
                    The test switches the contactors {cycles * 3 + 3} times and deliberately trips the fail-safe.
                  </span>
                </label>
              )}

              <button
                onClick={start}
                disabled={device?.deviceType === "DPS" && !onBench}
                className="inline-flex items-center gap-2 text-sm font-semibold bg-primary text-white px-5 py-2.5 rounded-xl hover:brightness-110 transition disabled:opacity-40 cursor-pointer glow-primary"
              >
                <Play size={15} aria-hidden="true" /> Start bench test
              </button>
            </>
          )}
        </section>
      )}

      {test && (
        <section className="glass rounded-2xl overflow-hidden" aria-label="Bench test progress">
          <div className="flex flex-wrap items-center gap-3 px-5 py-4 border-b hairline">
            <h2 className="text-sm font-semibold text-slate-900">
              {running ? "Running" : "Result"} · <span className="font-mono">{test.deviceId}</span>
            </h2>
            <span className={`text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full ring-1 ring-inset ${RESULT_STYLE[test.status]}`}>{test.status}</span>
            <div className="ml-auto flex gap-2">
              {running ? (
                <button onClick={stop} className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-500 hover:bg-red-50 px-3 py-1.5 rounded-lg cursor-pointer">
                  <Square size={13} aria-hidden="true" /> Stop test
                </button>
              ) : (
                <button onClick={() => openReport(test._id)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-lg cursor-pointer">
                  <Printer size={13} aria-hidden="true" /> Open report
                </button>
              )}
            </div>
          </div>

          {current && (waitingFor || progress) && (
            <div className="px-5 py-4 bg-primary/5 border-b hairline" aria-live="polite">
              <p className="text-xs font-semibold text-primary mb-1">Step {(waitingFor?.index ?? activeIndex) + 1}: {current.title}</p>
              {current.instructions && (
                <ul className="list-disc list-inside text-xs text-slate-700 space-y-1 mb-3">
                  {current.instructions.map(t => <li key={t}>{t}</li>)}
                </ul>
              )}
              {progress && !waitingFor && <p className="text-xs text-slate-500 font-mono">{progress}</p>}
              {waitingFor && (
                <div className="flex flex-wrap gap-2">
                  {waitingFor.kind === "assisted" ? (
                    <button onClick={() => operatorRef.current?.("start")} className="inline-flex items-center gap-1.5 text-xs font-semibold bg-primary text-white px-4 py-2 rounded-lg cursor-pointer">
                      <Eye size={13} aria-hidden="true" /> Start watching
                    </button>
                  ) : (
                    <>
                      <button onClick={() => operatorRef.current?.("pass")} className="inline-flex items-center gap-1.5 text-xs font-semibold bg-green-500 text-white px-4 py-2 rounded-lg cursor-pointer">
                        <CheckCircle2 size={13} aria-hidden="true" /> Passed
                      </button>
                      <button onClick={() => operatorRef.current?.("fail")} className="inline-flex items-center gap-1.5 text-xs font-semibold bg-red-500 text-white px-4 py-2 rounded-lg cursor-pointer">
                        <XCircle size={13} aria-hidden="true" /> Failed
                      </button>
                    </>
                  )}
                  <button onClick={() => operatorRef.current?.("skip")} className="text-xs text-slate-500 hover:text-slate-800 px-3 py-2 cursor-pointer">Skip</button>
                </div>
              )}
            </div>
          )}

          <ol className="divide-y divide-border">
            {steps.map((s, i) => (
              <li key={s.key} className={`flex gap-3 px-5 py-3 ${i === activeIndex ? "bg-slate-50" : ""}`}>
                <span className="text-[11px] font-mono text-slate-400 w-6 pt-0.5">{String(i + 1).padStart(2, "0")}</span>
                <StatusIcon status={s.status} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm text-slate-900">{s.title}</span>
                    <span className="text-[10px] uppercase tracking-wider text-slate-400">{KIND_LABEL[s.kind]}</span>
                  </div>
                  {s.detail && <p className="text-xs text-slate-500 mt-0.5 break-words">{s.detail}</p>}
                </div>
              </li>
            ))}
          </ol>

          {finished && (
            <div className="p-5 border-t hairline space-y-2">
              <label htmlFor="bt-notes" className="block text-[11px] uppercase tracking-[0.14em] text-slate-400 font-semibold">Notes for the report</label>
              <textarea
                id="bt-notes"
                rows={3}
                value={notes}
                onChange={e => setNotes(e.target.value)}
                placeholder="Bench setup, serial number, anything unusual…"
                className="w-full text-sm rounded-lg px-3 py-2 ring-1 ring-inset ring-slate-300 focus:ring-primary outline-none resize-y"
              />
              <button onClick={saveNotes} className="text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-lg cursor-pointer">Save notes</button>
            </div>
          )}
        </section>
      )}

      <section className="glass rounded-2xl overflow-hidden" aria-label="Bench test history">
        <div className="flex items-center gap-2 px-5 py-4 border-b hairline">
          <History size={16} className="text-primary" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-slate-900">History</h2>
        </div>
        {history.length === 0 ? (
          <p className="p-8 text-center text-xs text-slate-500">No bench tests yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-[0.14em] text-slate-400">
                  <th className="px-5 py-3 font-semibold">Started (IST)</th>
                  <th className="px-4 py-3 font-semibold">Device</th>
                  <th className="px-4 py-3 font-semibold">Type</th>
                  <th className="px-4 py-3 font-semibold">Firmware</th>
                  <th className="px-4 py-3 font-semibold">Steps</th>
                  <th className="px-4 py-3 font-semibold">Result</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {history.map(t => (
                  <tr key={t._id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-2.5 font-mono text-slate-600 whitespace-nowrap">{fmtTime(t.startedAt)}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-800">{t.deviceId}</td>
                    <td className="px-4 py-2.5 text-slate-600">{t.deviceType || "—"}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-600">{t.firmwareVersion ? `v${t.firmwareVersion}` : "—"}</td>
                    <td className="px-4 py-2.5 text-slate-500">{t.counts?.passed || 0} passed · {t.counts?.failed || 0} failed</td>
                    <td className="px-4 py-2.5"><span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ring-1 ring-inset ${RESULT_STYLE[t.status]}`}>{t.status}</span></td>
                    <td className="px-4 py-2.5 text-right">
                      <button onClick={() => openReport(t._id)} className="text-xs font-semibold text-primary hover:underline cursor-pointer">View</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
