import Link from "next/link";
import type { Metadata } from "next";
import {
  ArrowRight, ShieldCheck, Timer, CalendarClock, RotateCcw, Radio, Gauge, Wrench, Activity,
  CheckCircle2, Lock, FlaskConical,
} from "lucide-react";
import { Eyebrow, SiteFooter, SiteNav, CONTACT_EMAIL } from "../components/site/SiteChrome";

export const metadata: Metadata = {
  title: "Dynamic Phase Swapper · Chetrika Rayz",
  description: "Moves single-phase consumers between R, Y and B with verified, break-before-make switching, remote control and daily schedules.",
};

/** Schematic: three incoming phases, three contactors, one consumer output. */
function SwapperDiagram() {
  const rows = [
    { p: "R", y: 70, color: "var(--color-phase-r)" },
    { p: "Y", y: 160, color: "var(--color-phase-y)" },
    { p: "B", y: 250, color: "var(--color-phase-b)" },
  ];
  return (
    <svg viewBox="0 0 520 320" className="w-full h-auto" role="img" aria-label="Three incoming phases R, Y and B feed three contactors; one contactor at a time connects the consumer">
      <defs>
        <linearGradient id="out-line" x1="0" x2="1"><stop offset="0" stopColor="var(--color-phase-y)" /><stop offset="1" stopColor="var(--color-primary)" /></linearGradient>
      </defs>
      <rect x="170" y="14" width="200" height="284" rx="20" fill="rgba(11,17,28,0.9)" stroke="rgba(148,163,184,0.18)" />
      <text x="270" y="38" textAnchor="middle" fontSize="10" fill="#8492a8" letterSpacing="3">DPS CONTROLLER</text>
      {rows.map(r => {
        const active = r.p === "Y";
        return (
          <g key={r.p}>
            <text x="22" y={r.y + 5} fontSize="15" fontWeight="700" fill={r.color}>{r.p}</text>
            <line x1="44" y1={r.y} x2="200" y2={r.y} stroke={r.color} strokeWidth="2.5" opacity={active ? 1 : 0.45} />
            <rect x="200" y={r.y - 17} width="96" height="34" rx="9" fill={active ? "rgba(245,176,18,0.12)" : "rgba(19,28,44,1)"} stroke={active ? r.color : "rgba(148,163,184,0.2)"} />
            <text x="216" y={r.y + 4} fontSize="11" fill={active ? r.color : "#66758d"} fontFamily="monospace">K{r.p}</text>
            {/* contact: closed for Y, open for others */}
            <line x1="246" y1={r.y} x2={active ? 282 : 278} y2={active ? r.y : r.y - 11} stroke={active ? r.color : "#66758d"} strokeWidth="2.5" strokeLinecap="round" />
            <circle cx="246" cy={r.y} r="3" fill={active ? r.color : "#66758d"} />
            <circle cx="284" cy={r.y} r="3" fill={active ? r.color : "#66758d"} />
            <circle cx="320" cy={r.y} r="5" fill={active ? "#34d47a" : "#2a374c"} />
            <text x="331" y={r.y + 4} fontSize="9" fill="#66758d">FB</text>
            <line x1="296" y1={r.y} x2="420" y2="160" stroke={active ? "url(#out-line)" : "rgba(148,163,184,0.12)"} strokeWidth={active ? 2.5 : 1.5} strokeDasharray={active ? undefined : "3 5"} />
          </g>
        );
      })}
      <circle cx="420" cy="160" r="6" fill="var(--color-primary)" />
      <line x1="420" y1="160" x2="500" y2="160" stroke="var(--color-primary)" strokeWidth="2.5" />
      <text x="470" y="146" textAnchor="middle" fontSize="11" fill="#c2cbd8">Consumer</text>
      <text x="270" y="288" textAnchor="middle" fontSize="10" fill="#66758d">one contactor closed · feedback verified</text>
    </svg>
  );
}

const SEQUENCE = [
  { t: "0 s", title: "Open all contactors", text: "Every relay is released before anything else happens." },
  { t: "dead-time", title: "Wait", text: "Default 3 s, configurable from 0.5 to 30 s per unit, so arcs quench and motors spin down." },
  { t: "verify", title: "Confirm all released", text: "Auxiliary feedback must show every contactor open. If one stuck, the swap stops and a fault is latched." },
  { t: "close", title: "Close the target phase", text: "Only one relay output may be on; the firmware checks its own outputs." },
  { t: "1.5 s max", title: "Confirm the new phase", text: "Feedback must show exactly the target contactor closed, or everything opens again." },
];

const SAFETY = [
  { icon: ShieldCheck, title: "Fail-safe on a stuck contactor", text: "If a contactor that should be open reads closed for one second, all contactors open and a fault is latched until an operator clears it." },
  { icon: Lock, title: "Faults block updates", text: "A unit with an active relay fault refuses firmware updates. Faults clear only when feedback matches the commanded state." },
  { icon: RotateCcw, title: "Known state after power returns", text: "The last verified phase is restored at boot, before the modem connects. A failed switch is never re-applied." },
  { icon: Activity, title: "Supervised while online", text: "Relay checks keep running during network activity and firmware downloads, not just between them." },
];

const CONTROL = [
  { icon: Radio, title: "Remote switching", text: "Swap from the Grid Console. The command result and live feedback come back to the dashboard." },
  { icon: CalendarClock, title: "Daily schedules", text: "Time-of-day rules per unit, e.g. B from 11:00 to 04:00 and Y otherwise. Skipped while faulted; dropped if the unit is offline too long." },
  { icon: Gauge, title: "Load metering", text: "A built-in meter reports voltage, current, power, energy, frequency and power factor on the switched output." },
  { icon: Wrench, title: "Local console", text: "Field engineers can switch, read status and change the APN or dead-time over USB serial." },
  { icon: RotateCcw, title: "OTA with rollback", text: "SHA-256 verified updates; an image that cannot reach the server within 30 minutes rolls back by itself." },
  { icon: FlaskConical, title: "Bench-tested", text: "Each unit runs a recorded acceptance test: switching cycles, fail-safe trip, outage recovery." },
];

export default function PhaseSwapperPage() {
  return (
    <div className="min-h-screen bg-background overflow-x-hidden">
      <SiteNav />

      <section className="relative pt-36 pb-20 md:pt-44">
        <div className="absolute inset-0 bg-grid" aria-hidden="true" />
        <div className="absolute -top-32 right-0 w-[700px] h-[500px] bg-[radial-gradient(closest-side,rgba(255,107,31,0.16),transparent)]" aria-hidden="true" />
        <div className="relative mx-auto max-w-7xl px-4 md:px-6 grid lg:grid-cols-2 gap-14 items-center">
          <div>
            <Eyebrow>Dynamic Phase Swapper · DPS</Eyebrow>
            <h1 className="mt-6 text-[2.5rem] leading-[1.05] sm:text-6xl font-semibold tracking-[-0.035em] text-slate-950">
              Move the load,<br /><span className="text-gradient">not the crew.</span>
            </h1>
            <p className="mt-6 text-base md:text-lg text-slate-600 leading-relaxed max-w-xl">
              The DPS sits at a single-phase consumer connection and moves it between R, Y and B on command or on a
              schedule. Every switch is break-before-make and verified contactor by contactor, so rebalancing a feeder
              no longer needs a shutdown and a line crew.
            </p>
            <div className="mt-9 flex flex-col sm:flex-row gap-3">
              <a href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent("Phase Swapper pilot")}`} className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-primary text-white text-sm font-semibold hover:brightness-110 transition glow-primary">
                Request a pilot <ArrowRight size={16} aria-hidden="true" />
              </a>
              <Link href="#sequence" className="inline-flex items-center justify-center px-6 py-3.5 rounded-xl glass text-slate-900 text-sm font-semibold hover:bg-white/10 transition">
                How a swap works
              </Link>
            </div>
          </div>
          <div className="glass rounded-3xl p-6 md:p-8">
            <SwapperDiagram />
          </div>
        </div>
      </section>

      <section id="sequence" className="mx-auto max-w-7xl px-4 md:px-6 pt-16 scroll-mt-24">
        <div className="max-w-2xl">
          <Eyebrow>Switching sequence</Eyebrow>
          <h2 className="mt-4 text-3xl md:text-5xl font-semibold tracking-[-0.03em] text-slate-950">Five checks in every swap.</h2>
        </div>
        <ol className="mt-12 grid md:grid-cols-5 gap-3">
          {SEQUENCE.map((s, i) => (
            <li key={s.title} className="glass rounded-2xl p-5 relative">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] text-primary">{String(i + 1).padStart(2, "0")}</span>
                <span className="font-mono text-[10px] text-slate-400 inline-flex items-center gap-1"><Timer size={11} aria-hidden="true" />{s.t}</span>
              </div>
              <h3 className="mt-4 text-sm font-semibold text-slate-900">{s.title}</h3>
              <p className="mt-2 text-xs text-slate-500 leading-relaxed">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="mx-auto max-w-7xl px-4 md:px-6 pt-28">
        <div className="grid lg:grid-cols-[0.8fr_1.2fr] gap-12">
          <div>
            <Eyebrow>Safety by design</Eyebrow>
            <h2 className="mt-4 text-3xl md:text-5xl font-semibold tracking-[-0.03em] text-slate-950">Two phases never meet.</h2>
            <p className="mt-5 text-slate-500 leading-relaxed">
              The firmware assumes contactors can weld and wiring can fail. It checks before it closes, watches while
              it runs, and opens everything when something disagrees.
            </p>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            {SAFETY.map(({ icon: I, title, text }) => (
              <article key={title} className="glass rounded-2xl p-6">
                <I size={20} className="text-primary" aria-hidden="true" />
                <h3 className="mt-4 text-base font-semibold text-slate-900">{title}</h3>
                <p className="mt-2 text-sm text-slate-500 leading-relaxed">{text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 md:px-6 pt-28">
        <div className="max-w-2xl">
          <Eyebrow>Control & operations</Eyebrow>
          <h2 className="mt-4 text-3xl md:text-5xl font-semibold tracking-[-0.03em] text-slate-950">Run it from the Grid Console.</h2>
        </div>
        <div className="mt-12 grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {CONTROL.map(({ icon: I, title, text }) => (
            <article key={title} className="glass rounded-2xl p-6 card-lift">
              <div className="w-10 h-10 rounded-xl bg-primary/10 ring-1 ring-primary/25 flex items-center justify-center">
                <I size={18} className="text-primary" aria-hidden="true" />
              </div>
              <h3 className="mt-5 text-base font-semibold text-slate-900">{title}</h3>
              <p className="mt-2 text-sm text-slate-500 leading-relaxed">{text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 md:px-6 pt-28">
        <div className="glass rounded-3xl p-8 md:p-12 grid md:grid-cols-[1fr_auto] gap-8 items-center relative overflow-hidden">
          <div className="absolute inset-0 bg-grid opacity-50" aria-hidden="true" />
          <div className="relative">
            <h2 className="text-2xl md:text-4xl font-semibold tracking-[-0.03em] text-slate-950">Pair it with a DTMS.</h2>
            <ul className="mt-5 grid sm:grid-cols-2 gap-x-8 gap-y-2.5 text-sm text-slate-600">
              {["The DTMS shows which phase is overloaded", "Each DPS is mapped to its transformer", "Swap and see the effect on the transformer within seconds", "One console, one history, one login"].map(t => (
                <li key={t} className="flex gap-2.5"><CheckCircle2 size={16} className="text-primary shrink-0 mt-0.5" aria-hidden="true" />{t}</li>
              ))}
            </ul>
          </div>
          <Link href="/#contact" className="relative inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-primary text-white text-sm font-semibold hover:brightness-110 transition glow-primary whitespace-nowrap">
            Talk to us <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}
