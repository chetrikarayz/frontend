"use client";

import { useMemo, useState } from "react";
import { CalendarClock, Plus, Trash2, Play, Pause, Save, Zap, AlertTriangle, CheckCircle2, Clock, History, RotateCcw } from "lucide-react";
import { apiJson, errorMessage, isAbortError, query, seg } from "../lib/api";
import { usePolling, useTimeoutCleanup } from "../lib/hooks";
import { PHASES, PHASE_COLORS, type Phase } from "../lib/devices";

interface Rule { time: string; phase: Phase; days: number[] }

interface Schedule {
  _id: string;
  swapperId: string;
  enabled: boolean;
  rules: Rule[];
  skipIfFault: boolean;
  commandTtlMin: number;
  pausedUntil: string | null;
  paused: boolean;
  expectedPhase: Phase | null;
  nextRun: { at: string; time: string; phase: Phase } | null;
  updatedBy?: string;
}

interface Swapper { _id: string; name: string; currentPhase: Phase; status: string }

interface AutomationEvent {
  _id: string;
  swapperName?: string;
  ruleTime: string;
  phase: Phase;
  trigger: "schedule" | "apply_now";
  outcome: "queued" | "skipped" | "failed";
  reason: string;
  at: string;
  command: { status: string; result?: string } | null;
}

const DAY_LABELS = ["S", "M", "T", "W", "T", "F", "S"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const IST_OFFSET_MS = 330 * 60000;

const PRESETS: { label: string; hint: string; rules: Rule[] }[] = [
  {
    label: "Day / night (Y and B)",
    hint: "B from 11:00 to 04:00, Y from 04:00 to 11:00",
    rules: [{ time: "04:00", phase: "Y", days: [] }, { time: "11:00", phase: "B", days: [] }],
  },
  {
    label: "Evening peak on R",
    hint: "R from 18:00 to 23:00, back to Y overnight",
    rules: [{ time: "18:00", phase: "R", days: [] }, { time: "23:00", phase: "Y", days: [] }],
  },
];

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const applies = (r: Rule, dow: number) => r.days.length === 0 || r.days.includes(dow);

function istNow(now: number) {
  const d = new Date(now + IST_OFFSET_MS);
  return { dow: d.getUTCDay(), minute: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

/** Phase in force at 00:00 on `dow`: the last rule that ran on an earlier day. */
function phaseAtMidnight(rules: Rule[], dow: number): Phase | null {
  for (let back = 1; back <= 7; back++) {
    const d = (dow - back + 7) % 7;
    const todays = rules.filter(r => applies(r, d)).sort((a, b) => toMin(b.time) - toMin(a.time));
    if (todays.length) return todays[0].phase;
  }
  return null;
}

/** 24-hour strip showing which phase the schedule puts the load on today. */
function Timeline({ rules, dow, nowMinute }: { rules: Rule[]; dow: number; nowMinute: number }) {
  const today = rules.filter(r => applies(r, dow)).sort((a, b) => toMin(a.time) - toMin(b.time));
  const segments: { start: number; end: number; phase: Phase | null }[] = [];
  let cursor = 0;
  let phase = phaseAtMidnight(rules, dow);
  for (const r of today) {
    const m = toMin(r.time);
    if (m > cursor) segments.push({ start: cursor, end: m, phase });
    cursor = m;
    phase = r.phase;
  }
  segments.push({ start: cursor, end: 1440, phase });

  return (
    <div>
      <div className="relative h-9 rounded-lg overflow-hidden bg-slate-50 ring-1 ring-inset ring-slate-200" role="img"
        aria-label={`Today (${DAY_NAMES[dow]}): ${segments.map(s => `${String(Math.floor(s.start / 60)).padStart(2, "0")}:${String(s.start % 60).padStart(2, "0")} ${s.phase ?? "no rule"}`).join(", ")}`}>
        {segments.map((s, i) => (
          <div
            key={i}
            className="absolute inset-y-0 flex items-center justify-center text-[10px] font-bold tracking-wider"
            style={{
              left: `${(s.start / 1440) * 100}%`,
              width: `${((s.end - s.start) / 1440) * 100}%`,
              background: s.phase ? `linear-gradient(180deg, ${PHASE_COLORS[s.phase]}55, ${PHASE_COLORS[s.phase]}25)` : "transparent",
              color: s.phase ? PHASE_COLORS[s.phase] : undefined,
              borderRight: i < segments.length - 1 ? "1px solid rgba(5,8,15,0.6)" : undefined,
            }}
          >
            {s.end - s.start >= 90 && (s.phase ?? "")}
          </div>
        ))}
        <div className="absolute inset-y-0 w-px bg-slate-900 shadow-[0_0_8px_rgba(255,255,255,0.8)]" style={{ left: `${(nowMinute / 1440) * 100}%` }} aria-hidden="true" />
      </div>
      <div className="flex justify-between text-[10px] text-slate-400 font-mono mt-1 px-0.5" aria-hidden="true">
        {["00", "04", "08", "12", "16", "20", "24"].map(h => <span key={h}>{h}:00</span>)}
      </div>
    </div>
  );
}

function PhaseChip({ phase, label }: { phase: Phase | null; label?: string }) {
  if (!phase) return <span className="text-[11px] text-slate-400">—</span>;
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-full ring-1 ring-inset"
      style={{ color: PHASE_COLORS[phase], background: `${PHASE_COLORS[phase]}18`, boxShadow: `inset 0 0 0 1px ${PHASE_COLORS[phase]}40` }}>
      <span className="w-1.5 h-1.5 rounded-full" style={{ background: PHASE_COLORS[phase] }} aria-hidden="true" />
      {label ? `${label} ` : ""}{phase === "NONE" ? "OFF" : phase}
    </span>
  );
}

function ScheduleCard({ swapper, schedule, now, onChanged, setError, flash }: {
  swapper: Swapper;
  schedule?: Schedule;
  now: number;
  onChanged: () => void;
  setError: (e: string) => void;
  flash: (m: string) => void;
}) {
  const saved: Rule[] = useMemo(() => schedule?.rules.map(r => ({ ...r, days: [...r.days] })) ?? [], [schedule]);
  const [draft, setDraft] = useState<Rule[] | null>(null);
  const [skipIfFault, setSkipIfFault] = useState<boolean | null>(null);
  const [ttl, setTtl] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const rules = draft ?? saved;
  const effSkip = skipIfFault ?? schedule?.skipIfFault ?? true;
  const effTtl = ttl ?? schedule?.commandTtlMin ?? 15;
  const dirty = draft !== null || skipIfFault !== null || ttl !== null;
  const { dow, minute } = istNow(now);

  const edit = (next: Rule[]) => setDraft(next);
  const updateRule = (i: number, patch: Partial<Rule>) => edit(rules.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const call = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      flash(ok);
      onChanged();
      return true;
    } catch (err) {
      setError(`${swapper.name}: ${errorMessage(err)}`);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const save = async (enabled = schedule?.enabled ?? true) => {
    const sorted = [...rules].sort((a, b) => toMin(a.time) - toMin(b.time));
    const done = await call(
      () => apiJson(`/api/iot/schedules/${seg(swapper._id)}`, {
        method: "PUT",
        body: { rules: sorted, enabled, skipIfFault: effSkip, commandTtlMin: effTtl },
      }),
      `Schedule saved for ${swapper.name}`
    );
    if (done) { setDraft(null); setSkipIfFault(null); setTtl(null); }
  };

  const toggle = () => call(
    () => apiJson(`/api/iot/schedules/${seg(swapper._id)}`, { method: "PUT", body: { enabled: !schedule?.enabled } }),
    schedule?.enabled ? "Schedule disabled" : "Schedule enabled"
  );

  const applyNow = () => {
    if (!window.confirm(`Move ${swapper.name} to the phase the schedule expects now (${schedule?.expectedPhase})?\nThe load is disconnected for the switch delay.`)) return;
    call(() => apiJson(`/api/iot/schedules/${seg(swapper._id)}/apply-now`, { method: "POST" }), "Schedule applied");
  };

  const pause = (hours: number) => call(
    () => apiJson(`/api/iot/schedules/${seg(swapper._id)}/pause`, { method: "POST", body: { hours } }),
    hours ? `Paused for ${hours} h` : "Resumed"
  );

  const remove = () => {
    if (!window.confirm(`Delete the schedule for ${swapper.name}?`)) return;
    call(() => apiJson(`/api/iot/schedules/${seg(swapper._id)}`, { method: "DELETE" }), "Schedule deleted").then(ok => ok && setDraft(null));
  };

  const active = !!schedule?.enabled && !schedule.paused;
  const outOfStep = active && schedule?.expectedPhase && schedule.expectedPhase !== swapper.currentPhase;

  return (
    <section className="glass rounded-2xl overflow-hidden" aria-label={`Schedule for ${swapper.name}`}>
      <div className="flex flex-wrap items-center gap-3 px-5 py-4 border-b hairline">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-primary/10 ring-1 ring-primary/25 flex items-center justify-center">
            <CalendarClock size={16} className="text-primary" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="font-semibold text-slate-900 font-mono text-sm truncate">{swapper.name}</h2>
            <div className="flex items-center gap-2 mt-0.5">
              <PhaseChip phase={swapper.currentPhase} label="Now" />
              {schedule?.expectedPhase && <PhaseChip phase={schedule.expectedPhase} label="Plan" />}
              {swapper.status === "fault" && <span className="text-[11px] font-semibold text-red-500">Fault</span>}
            </div>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {schedule && (
            <button
              role="switch"
              aria-checked={schedule.enabled}
              aria-label={`Automation ${schedule.enabled ? "on" : "off"} for ${swapper.name}`}
              onClick={toggle}
              disabled={busy}
              className={`relative w-11 h-6 rounded-full transition-colors cursor-pointer disabled:opacity-50 ${schedule.enabled ? "bg-primary" : "bg-slate-300"}`}
            >
              <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${schedule.enabled ? "translate-x-5" : ""}`} />
            </button>
          )}
          <span className={`text-[11px] font-semibold ${!schedule ? "text-slate-400" : schedule.paused ? "text-amber-500" : schedule.enabled ? "text-green-500" : "text-slate-400"}`}>
            {!schedule ? "No schedule" : schedule.paused ? "Paused" : schedule.enabled ? "Active" : "Off"}
          </span>
        </div>
      </div>

      <div className="p-5 space-y-5">
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] uppercase tracking-[0.16em] text-slate-400 font-semibold">Today · {DAY_NAMES[dow]}</span>
            {schedule?.nextRun && active && (
              <span className="text-[11px] text-slate-500 inline-flex items-center gap-1.5">
                <Clock size={12} aria-hidden="true" /> Next: <strong className="text-slate-800 font-mono">{schedule.nextRun.time}</strong> to <PhaseChip phase={schedule.nextRun.phase} />
              </span>
            )}
          </div>
          <Timeline rules={rules} dow={dow} nowMinute={minute} />
        </div>

        {outOfStep && (
          <div className="flex flex-wrap items-center gap-3 text-xs text-amber-700 bg-amber-50 ring-1 ring-inset ring-amber-200 rounded-lg px-3 py-2">
            <AlertTriangle size={14} aria-hidden="true" />
            The swapper is on {swapper.currentPhase}, the schedule expects {schedule?.expectedPhase}. It will follow at the next rule.
            <button onClick={applyNow} disabled={busy} className="ml-auto font-semibold underline underline-offset-2 cursor-pointer">Apply now</button>
          </div>
        )}
        {schedule?.paused && schedule.pausedUntil && (
          <div className="text-xs text-amber-700 bg-amber-50 ring-1 ring-inset ring-amber-200 rounded-lg px-3 py-2">
            Paused until {new Date(schedule.pausedUntil).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}. Rules that fall in this time are skipped.
          </div>
        )}

        <div className="space-y-2">
          {rules.length === 0 && (
            <p className="text-xs text-slate-500">No rules yet. Add one, or start from a preset.</p>
          )}
          {rules.map((r, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2 sm:gap-3 bg-slate-50 rounded-xl px-3 py-2.5 ring-1 ring-inset ring-slate-200">
              <span className="text-[11px] text-slate-400 w-8">At</span>
              <input
                type="time"
                step={60}
                value={r.time}
                onChange={e => updateRule(i, { time: e.target.value })}
                aria-label={`Rule ${i + 1} time`}
                className="font-mono text-sm rounded-lg px-2 py-1 ring-1 ring-inset ring-slate-300 focus:ring-primary outline-none [color-scheme:dark]"
              />
              <span className="text-[11px] text-slate-400">move to</span>
              <div className="flex gap-1" role="radiogroup" aria-label={`Rule ${i + 1} phase`}>
                {PHASES.map(p => (
                  <button
                    key={p}
                    role="radio"
                    aria-checked={r.phase === p}
                    onClick={() => updateRule(i, { phase: p })}
                    className={`text-[11px] font-bold w-11 py-1 rounded-md transition-colors cursor-pointer ${r.phase === p ? "text-white" : "text-slate-500 hover:text-slate-800 bg-slate-100"}`}
                    style={r.phase === p ? { background: PHASE_COLORS[p] } : undefined}
                  >
                    {p === "NONE" ? "OFF" : p}
                  </button>
                ))}
              </div>
              <div className="flex gap-0.5 sm:ml-2" role="group" aria-label={`Rule ${i + 1} days (none selected = every day)`}>
                {DAY_LABELS.map((d, day) => {
                  const on = r.days.includes(day);
                  return (
                    <button
                      key={day}
                      aria-pressed={on}
                      aria-label={DAY_NAMES[day]}
                      title={DAY_NAMES[day]}
                      onClick={() => updateRule(i, { days: on ? r.days.filter(x => x !== day) : [...r.days, day].sort() })}
                      className={`w-6 h-6 rounded-md text-[10px] font-semibold transition-colors cursor-pointer ${on ? "bg-primary/20 text-primary ring-1 ring-inset ring-primary/40" : "text-slate-400 hover:text-slate-700"}`}
                    >
                      {d}
                    </button>
                  );
                })}
                <span className="text-[10px] text-slate-400 self-center ml-1.5">{r.days.length ? "" : "every day"}</span>
              </div>
              <button onClick={() => edit(rules.filter((_, j) => j !== i))} aria-label={`Remove rule ${i + 1}`} className="ml-auto p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 transition-colors cursor-pointer">
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              onClick={() => edit([...rules, { time: "12:00", phase: "Y", days: [] }])}
              disabled={rules.length >= 24}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
            >
              <Plus size={14} aria-hidden="true" /> Add rule
            </button>
            {PRESETS.map(p => (
              <button
                key={p.label}
                onClick={() => edit(p.rules.map(r => ({ ...r, days: [] })))}
                title={p.hint}
                className="text-xs text-slate-500 hover:text-primary px-2 py-1.5 transition-colors cursor-pointer"
              >
                Preset: {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-xs text-slate-600 pt-1 border-t hairline">
          <label className="inline-flex items-center gap-2 pt-3 cursor-pointer">
            <input type="checkbox" checked={effSkip} onChange={e => setSkipIfFault(e.target.checked)} className="accent-[#ff6b1f] w-4 h-4" />
            Skip while the swapper has a fault
          </label>
          <label className="inline-flex items-center gap-2 pt-3">
            Give up if the device is offline for
            <input
              type="number"
              min={1}
              max={120}
              value={effTtl}
              onChange={e => setTtl(Math.max(1, Math.min(120, Number(e.target.value) || 1)))}
              className="w-16 font-mono rounded-md px-2 py-1 ring-1 ring-inset ring-slate-300 outline-none focus:ring-primary"
            />
            min
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => save()}
            disabled={busy || (!dirty && !!schedule) || rules.length === 0}
            className="inline-flex items-center gap-1.5 text-xs font-semibold bg-primary text-white px-4 py-2 rounded-lg hover:brightness-110 transition disabled:opacity-40 cursor-pointer glow-primary"
          >
            <Save size={14} aria-hidden="true" /> {schedule ? "Save changes" : "Create schedule"}
          </button>
          {dirty && schedule && (
            <button onClick={() => { setDraft(null); setSkipIfFault(null); setTtl(null); }} className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-800 px-3 py-2 cursor-pointer">
              <RotateCcw size={13} aria-hidden="true" /> Discard
            </button>
          )}
          {schedule && (
            <div className="ml-auto flex flex-wrap items-center gap-1">
              <button onClick={applyNow} disabled={busy || !schedule.expectedPhase} className="inline-flex items-center gap-1.5 text-xs text-slate-600 hover:text-slate-900 hover:bg-slate-100 px-3 py-2 rounded-lg transition-colors cursor-pointer disabled:opacity-40">
                <Play size={13} aria-hidden="true" /> Apply now
              </button>
              {schedule.paused ? (
                <button onClick={() => pause(0)} disabled={busy} className="inline-flex items-center gap-1.5 text-xs text-amber-600 hover:bg-amber-50 px-3 py-2 rounded-lg transition-colors cursor-pointer">
                  <Play size={13} aria-hidden="true" /> Resume
                </button>
              ) : (
                <button onClick={() => pause(24)} disabled={busy || !schedule.enabled} className="inline-flex items-center gap-1.5 text-xs text-slate-600 hover:text-slate-900 hover:bg-slate-100 px-3 py-2 rounded-lg transition-colors cursor-pointer disabled:opacity-40">
                  <Pause size={13} aria-hidden="true" /> Pause 24 h
                </button>
              )}
              <button onClick={remove} disabled={busy} aria-label={`Delete schedule for ${swapper.name}`} className="p-2 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 transition-colors cursor-pointer">
                <Trash2 size={14} />
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

const OUTCOME_STYLE: Record<string, string> = {
  executed: "text-green-500",
  queued: "text-blue-500",
  pending: "text-blue-500",
  delivered: "text-blue-500",
  skipped: "text-slate-500",
  failed: "text-red-500",
  expired: "text-amber-500",
};

export default function AutomationManager() {
  const later = useTimeoutCleanup();
  const [swappers, setSwappers] = useState<Swapper[]>([]);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [events, setEvents] = useState<AutomationEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(0);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  const flash = (m: string) => { setMsg(m); later(() => setMsg(""), 4000); };

  const load = async (signal?: AbortSignal) => {
    try {
      const [sw, sc, ev] = await Promise.all([
        apiJson<{ swappers?: Swapper[] }>("/api/iot/phase-swappers", { signal }),
        apiJson<{ schedules?: Schedule[] }>("/api/iot/schedules", { signal }),
        apiJson<{ events?: AutomationEvent[] }>(`/api/iot/automation/events${query({ limit: 40 })}`, { signal }),
      ]);
      setSwappers(sw.swappers || []);
      setSchedules(sc.schedules || []);
      setEvents(ev.events || []);
      setNow(Date.now());
    } catch (err) {
      if (!isAbortError(err)) setError(errorMessage(err, "Failed to load automation"));
    } finally {
      setLoading(false);
    }
  };

  usePolling(load, 15000);

  const bySwapper = new Map(schedules.map(s => [s.swapperId, s]));
  const activeCount = schedules.filter(s => s.enabled && !s.paused).length;

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="grid sm:grid-cols-3 gap-3">
        {[
          { label: "Swappers", value: swappers.length, icon: Zap },
          { label: "Active schedules", value: activeCount, icon: CalendarClock },
          { label: "Rule runs (last 40)", value: events.filter(e => e.outcome === "queued").length, icon: CheckCircle2 },
        ].map(({ label, value, icon: I }) => (
          <div key={label} className="glass rounded-xl px-4 py-3 flex items-center gap-3">
            <I size={16} className="text-primary" aria-hidden="true" />
            <span className="text-xs text-slate-500">{label}</span>
            <span className="ml-auto text-xl font-semibold text-slate-900 font-mono">{value}</span>
          </div>
        ))}
      </div>

      <p className="text-xs text-slate-500 leading-relaxed max-w-3xl">
        Each rule moves the swapper to a phase at a set time (India Standard Time). The server sends the same swap command
        an operator would, so the usual break-before-make switching and fault checks apply. If the device is offline when a
        rule is due, the swap is dropped after the time you set instead of happening late. Manual swaps still work; the
        schedule takes over again at its next rule.
      </p>

      {error && <div role="alert" className="p-3 rounded-lg text-xs bg-red-50 ring-1 ring-inset ring-red-200 text-red-600">{error}</div>}
      {msg && <div role="status" className="p-3 rounded-lg text-xs bg-green-50 ring-1 ring-inset ring-green-200 text-green-700">{msg}</div>}

      {loading ? (
        <div className="glass rounded-2xl p-10 text-center text-xs text-slate-500" role="status">Loading schedules…</div>
      ) : swappers.length === 0 ? (
        <div className="glass rounded-2xl p-10 text-center text-sm text-slate-500">
          No phase swappers registered yet. Register one under Phase Swappers to automate it.
        </div>
      ) : (
        <div className="space-y-5">
          {swappers.map(sw => (
            <ScheduleCard
              key={`${sw._id}-${bySwapper.get(sw._id)?._id ?? "new"}`}
              swapper={sw}
              schedule={bySwapper.get(sw._id)}
              now={now}
              onChanged={() => load()}
              setError={setError}
              flash={flash}
            />
          ))}
        </div>
      )}

      <section className="glass rounded-2xl overflow-hidden" aria-label="Automation history">
        <div className="flex items-center gap-2 px-5 py-4 border-b hairline">
          <History size={16} className="text-primary" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-slate-900">Automation history</h2>
        </div>
        {events.length === 0 ? (
          <p className="p-8 text-center text-xs text-slate-500">No rule has run yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-[0.14em] text-slate-400">
                  <th className="px-5 py-3 font-semibold">When (IST)</th>
                  <th className="px-4 py-3 font-semibold">Swapper</th>
                  <th className="px-4 py-3 font-semibold">Rule</th>
                  <th className="px-4 py-3 font-semibold">Target</th>
                  <th className="px-4 py-3 font-semibold">Result</th>
                  <th className="px-4 py-3 font-semibold">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {events.map(e => {
                  const status = e.command?.status ?? e.outcome;
                  return (
                    <tr key={e._id} className="hover:bg-slate-50/60">
                      <td className="px-5 py-2.5 font-mono text-slate-600 whitespace-nowrap">{new Date(e.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "short", timeStyle: "short" })}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-800">{e.swapperName || "—"}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-600">{e.trigger === "apply_now" ? "apply now" : e.ruleTime}</td>
                      <td className="px-4 py-2.5"><PhaseChip phase={e.phase} /></td>
                      <td className={`px-4 py-2.5 font-semibold capitalize ${OUTCOME_STYLE[status] || "text-slate-500"}`}>{status}</td>
                      <td className="px-4 py-2.5 text-slate-500 max-w-[280px] truncate" title={e.command?.result || e.reason}>{e.command?.result || e.reason}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
