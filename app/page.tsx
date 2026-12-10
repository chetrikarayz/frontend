import Link from "next/link";
import {
  ArrowRight, Activity, Gauge, Shuffle, ShieldCheck, Radio, CloudCog, CalendarClock, FlaskConical,
  Flame, TrendingDown, Zap, MapPin, Cpu, LineChart, RefreshCw, CheckCircle2,
} from "lucide-react";
import PhaseWaves from "./components/site/PhaseWaves";
import ContactForm from "./components/site/ContactForm";
import { Eyebrow, SiteFooter, SiteNav, CONTACT_EMAIL } from "./components/site/SiteChrome";

function ConsolePreview() {
  const phases = [
    { p: "R", color: "var(--color-phase-r)", before: 86, after: 64 },
    { p: "Y", color: "var(--color-phase-y)", before: 41, after: 62 },
    { p: "B", color: "var(--color-phase-b)", before: 62, after: 63 },
  ];
  return (
    <div className="relative">
      <div className="absolute -inset-6 bg-[radial-gradient(closest-side,rgba(255,107,31,0.25),transparent)] blur-2xl" aria-hidden="true" />
      <div className="relative glass rounded-2xl overflow-hidden shadow-2xl shadow-black/50">
        <div className="flex items-center gap-2 px-4 h-10 border-b hairline">
          <span className="w-2.5 h-2.5 rounded-full bg-phase-r/80" />
          <span className="w-2.5 h-2.5 rounded-full bg-phase-y/80" />
          <span className="w-2.5 h-2.5 rounded-full bg-phase-b/80" />
          <span className="ml-3 text-[11px] font-mono text-slate-400">grid-console · transformer DT-01</span>
          <span className="ml-auto inline-flex items-center gap-1.5 text-[10px] font-semibold text-green-500">
            <span className="relative flex w-1.5 h-1.5"><span className="absolute inset-0 rounded-full bg-green-500 animate-ping-slow" /><span className="relative w-1.5 h-1.5 rounded-full bg-green-500" /></span>
            LIVE
          </span>
        </div>
        <div className="p-5 space-y-5">
          <PhaseWaves height={120} amplitude={40} className="h-28" />
          <div className="grid grid-cols-3 gap-3">
            {phases.map(ph => (
              <div key={ph.p} className="rounded-xl bg-slate-50 ring-1 ring-inset ring-slate-200 p-3">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold" style={{ color: ph.color }}>{ph.p}-phase</span>
                  <span className="font-mono text-slate-400">A</span>
                </div>
                <div className="mt-2 font-mono text-xl font-semibold text-slate-900">{ph.after}</div>
                <div className="mt-2 h-1.5 rounded-full bg-slate-200 overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${ph.after}%`, background: ph.color }} />
                </div>
                <div className="mt-1.5 text-[10px] text-slate-400 font-mono">was {ph.before} A</div>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-3 rounded-xl bg-green-50 ring-1 ring-inset ring-green-200 px-3 py-2.5">
            <Shuffle size={15} className="text-green-500 shrink-0" aria-hidden="true" />
            <p className="text-[12px] text-green-700">
              <span className="font-semibold">DPS-14 moved from R to Y.</span> Neutral current down, phases within 3 A.
            </p>
          </div>
          <p className="text-[10px] text-slate-400 text-right">Illustrative values</p>
        </div>
      </div>
    </div>
  );
}

const PROBLEMS = [
  { icon: Flame, title: "Overheated transformers", text: "Single-phase consumers pile up on one phase. That phase and the neutral carry the excess current, and the transformer runs hot long before it reaches its rating." },
  { icon: TrendingDown, title: "Low voltage at the tail end", text: "The overloaded phase sags. Consumers at the end of the feeder see low voltage while the other phases have headroom to spare." },
  { icon: Zap, title: "Losses and nuisance trips", text: "Unbalanced currents raise technical losses and trip fuses. Rebalancing by hand means crews, shutdowns and guesswork that is out of date by the next season." },
];

const STEPS = [
  { n: "01", color: "var(--color-phase-r)", title: "Measure", text: "The DTMS on the transformer reads voltage, current, power, energy, frequency and power factor on R, Y, B and neutral, and reports every 10 seconds over 4G." },
  { n: "02", color: "var(--color-phase-y)", title: "Decide", text: "The Grid Console shows where the load sits phase by phase. Operators move a consumer with one click or set daily schedules that follow the load pattern." },
  { n: "03", color: "var(--color-phase-b)", title: "Rebalance", text: "The Dynamic Phase Swapper at the consumer switches its contactors break-before-make, verifies every contactor through feedback, and reports back." },
];

const PLATFORM = [
  { icon: LineChart, title: "Live grid dashboard", text: "Per-phase charts, neutral current and energy for every transformer, with history and CSV export." },
  { icon: CalendarClock, title: "Phase automation", text: "Daily time-of-day rules per swapper, for example B from 11:00 to 04:00 and Y otherwise, with fault and offline guards." },
  { icon: FlaskConical, title: "Bench testing", text: "Guided acceptance tests for every DTMS and DPS before it leaves the workshop, with printable reports." },
  { icon: RefreshCw, title: "Fleet & OTA", text: "Remote firmware updates scoped by hardware type, verified by SHA-256, with automatic rollback of a bad image." },
  { icon: ShieldCheck, title: "Role-based access", text: "Admin and super-admin roles, a second password for destructive actions, and full command history." },
  { icon: Radio, title: "Built for cellular", text: "Designed around 4G LTE Cat-1 modems: retries, chunked downloads and self-recovery on weak rural coverage." },
];

export default function Home() {
  return (
    <div className="min-h-screen bg-background overflow-x-hidden">
      <SiteNav />

      {/* ---------------- Hero ---------------- */}
      <section className="relative pt-36 pb-20 md:pt-44 md:pb-28">
        <div className="absolute inset-0 bg-grid" aria-hidden="true" />
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[900px] h-[600px] bg-[radial-gradient(closest-side,rgba(255,107,31,0.18),transparent)]" aria-hidden="true" />
        <div className="relative mx-auto max-w-7xl px-4 md:px-6 grid lg:grid-cols-[1.05fr_1fr] gap-14 items-center">
          <div>
            <Link href="/#trial" className="inline-flex items-center gap-2 rounded-full glass px-3 py-1.5 text-[12px] text-slate-600 hover:text-slate-900 transition-colors">
              <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse-soft" aria-hidden="true" />
              Pioneering automatic phase balancing in India
              <ArrowRight size={13} aria-hidden="true" />
            </Link>
            <h1 className="mt-7 text-[2.6rem] leading-[1.05] sm:text-6xl lg:text-[4.25rem] font-semibold tracking-[-0.035em] text-slate-950">
              Every phase,<br />
              <span className="text-gradient-phase">in balance.</span>
            </h1>
            <p className="mt-6 text-base md:text-lg text-slate-600 leading-relaxed max-w-xl">
              Chetrika Rayz builds indigenous hardware and cloud software that measure distribution transformers and
              automatically move single-phase consumers between <span className="text-phase-r font-medium">R</span>,{" "}
              <span className="text-phase-y font-medium">Y</span> and <span className="text-phase-b font-medium">B</span>,
              so feeders run cooler, voltage holds up and losses come down.
            </p>
            <div className="mt-9 flex flex-col sm:flex-row gap-3">
              <Link href="/#contact" className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-primary text-white text-sm font-semibold hover:brightness-110 transition glow-primary">
                Plan a pilot <ArrowRight size={16} aria-hidden="true" />
              </Link>
              <Link href="/phase-swapper" className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl glass text-slate-900 text-sm font-semibold hover:bg-white/10 transition">
                See the Phase Swapper
              </Link>
            </div>
            <dl className="mt-12 grid grid-cols-3 max-w-lg gap-6">
              {[
                ["10 s", "telemetry interval"],
                ["4", "meters per transformer"],
                ["0.5–30 s", "safe switch dead-time"],
              ].map(([v, l]) => (
                <div key={l}>
                  <dt className="sr-only">{l}</dt>
                  <dd className="font-mono text-xl md:text-2xl font-semibold text-slate-900">{v}</dd>
                  <dd className="text-[11px] text-slate-400 mt-1 leading-snug">{l}</dd>
                </div>
              ))}
            </dl>
          </div>
          <ConsolePreview />
        </div>
      </section>

      {/* ---------------- Trust strip ---------------- */}
      <section id="trial" className="relative border-y hairline bg-surface/40">
        <div className="mx-auto max-w-7xl px-4 md:px-6 py-6 grid grid-cols-2 md:grid-cols-4 gap-6">
          {[
            { icon: MapPin, title: "Field trial live", text: "Bhilwara, Rajasthan" },
            { icon: Cpu, title: "Designed in India", text: "Hardware, firmware & cloud" },
            { icon: Radio, title: "4G connected", text: "LTE Cat-1, rural-ready" },
            { icon: CloudCog, title: "Remote-managed", text: "OTA with auto-rollback" },
          ].map(({ icon: I, title, text }) => (
            <div key={title} className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-primary/10 ring-1 ring-primary/25 flex items-center justify-center shrink-0">
                <I size={16} className="text-primary" aria-hidden="true" />
              </div>
              <div>
                <p className="text-[13px] font-semibold text-slate-900">{title}</p>
                <p className="text-[12px] text-slate-500">{text}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ---------------- Problem ---------------- */}
      <section className="mx-auto max-w-7xl px-4 md:px-6 pt-28">
        <div className="max-w-2xl">
          <Eyebrow>The problem</Eyebrow>
          <h2 className="mt-4 text-3xl md:text-5xl font-semibold tracking-[-0.03em] text-slate-950">
            Unbalanced phases quietly cost every DISCOM.
          </h2>
        </div>
        <div className="mt-12 grid md:grid-cols-3 gap-4">
          {PROBLEMS.map(({ icon: I, title, text }) => (
            <article key={title} className="glass rounded-2xl p-6 card-lift">
              <I size={20} className="text-primary" aria-hidden="true" />
              <h3 className="mt-5 text-lg font-semibold text-slate-900">{title}</h3>
              <p className="mt-2 text-sm text-slate-500 leading-relaxed">{text}</p>
            </article>
          ))}
        </div>
      </section>

      {/* ---------------- Products ---------------- */}
      <section id="products" className="mx-auto max-w-7xl px-4 md:px-6 pt-28 scroll-mt-24">
        <div className="max-w-2xl">
          <Eyebrow>Products</Eyebrow>
          <h2 className="mt-4 text-3xl md:text-5xl font-semibold tracking-[-0.03em] text-slate-950">Two devices. One balanced feeder.</h2>
        </div>
        <div className="mt-12 grid lg:grid-cols-2 gap-5">
          <article className="relative glass rounded-3xl p-8 overflow-hidden card-lift">
            <div className="absolute -right-24 -top-24 w-72 h-72 rounded-full bg-[radial-gradient(closest-side,rgba(59,130,246,0.22),transparent)]" aria-hidden="true" />
            <div className="relative">
              <div className="flex items-center gap-3">
                <Gauge size={22} className="text-phase-b" aria-hidden="true" />
                <span className="text-[11px] font-mono text-slate-400">DTMS</span>
              </div>
              <h3 className="mt-5 text-2xl font-semibold text-slate-900">Distribution Transformer Monitor</h3>
              <p className="mt-3 text-sm text-slate-500 leading-relaxed max-w-md">
                Mounted at the transformer. Gives the control room a live, per-phase view of what the transformer is carrying.
              </p>
              <ul className="mt-6 space-y-2.5 text-sm text-slate-700">
                {["Four energy meters: R, Y, B and neutral", "V, A, kW, kWh, Hz and power factor per phase", "Reports every 10 s over 4G LTE", "Remote commands, OTA updates and self-recovery"].map(t => (
                  <li key={t} className="flex gap-2.5"><CheckCircle2 size={16} className="text-phase-b shrink-0 mt-0.5" aria-hidden="true" />{t}</li>
                ))}
              </ul>
            </div>
          </article>
          <article className="relative glass rounded-3xl p-8 overflow-hidden card-lift">
            <div className="absolute -right-24 -top-24 w-72 h-72 rounded-full bg-[radial-gradient(closest-side,rgba(255,107,31,0.25),transparent)]" aria-hidden="true" />
            <div className="relative">
              <div className="flex items-center gap-3">
                <Shuffle size={22} className="text-primary" aria-hidden="true" />
                <span className="text-[11px] font-mono text-slate-400">DPS</span>
              </div>
              <h3 className="mt-5 text-2xl font-semibold text-slate-900">Dynamic Phase Swapper</h3>
              <p className="mt-3 text-sm text-slate-500 leading-relaxed max-w-md">
                Installed at the consumer connection. Moves the load to R, Y or B on command or on schedule.
              </p>
              <ul className="mt-6 space-y-2.5 text-sm text-slate-700">
                {["Break-before-make switching with a configurable dead-time", "Every contactor verified through auxiliary feedback", "Fail-safe: opens all contactors if one sticks", "Remote, scheduled and local switching"].map(t => (
                  <li key={t} className="flex gap-2.5"><CheckCircle2 size={16} className="text-primary shrink-0 mt-0.5" aria-hidden="true" />{t}</li>
                ))}
              </ul>
              <Link href="/phase-swapper" className="mt-7 inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:gap-2.5 transition-all">
                Product details <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </div>
          </article>
        </div>
      </section>

      {/* ---------------- How it works ---------------- */}
      <section id="how" className="mx-auto max-w-7xl px-4 md:px-6 pt-28 scroll-mt-24">
        <div className="max-w-2xl">
          <Eyebrow>How it works</Eyebrow>
          <h2 className="mt-4 text-3xl md:text-5xl font-semibold tracking-[-0.03em] text-slate-950">Measure. Decide. Rebalance.</h2>
        </div>
        <ol className="mt-12 grid md:grid-cols-3 gap-4 relative">
          {STEPS.map(s => (
            <li key={s.n} className="glass rounded-2xl p-6 relative overflow-hidden">
              <div className="absolute inset-x-0 top-0 h-px" style={{ background: `linear-gradient(90deg, transparent, ${s.color}, transparent)` }} aria-hidden="true" />
              <span className="font-mono text-sm font-semibold" style={{ color: s.color }}>{s.n}</span>
              <h3 className="mt-4 text-xl font-semibold text-slate-900">{s.title}</h3>
              <p className="mt-2 text-sm text-slate-500 leading-relaxed">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* ---------------- Platform ---------------- */}
      <section id="platform" className="mx-auto max-w-7xl px-4 md:px-6 pt-28 scroll-mt-24">
        <div className="grid lg:grid-cols-[0.9fr_1.1fr] gap-12 items-end">
          <div>
            <Eyebrow>Grid Console</Eyebrow>
            <h2 className="mt-4 text-3xl md:text-5xl font-semibold tracking-[-0.03em] text-slate-950">One console for the whole network.</h2>
          </div>
          <p className="text-slate-500 leading-relaxed">
            Every transformer and swapper reports to the same cloud console. Field engineers see live data, control rooms
            automate switching, and the workshop signs off each unit with a recorded bench test.
          </p>
        </div>
        <div className="mt-12 grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {PLATFORM.map(({ icon: I, title, text }) => (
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

      {/* ---------------- CTA + Contact ---------------- */}
      <section id="contact" className="mx-auto max-w-7xl px-4 md:px-6 pt-28 scroll-mt-24">
        <div className="relative glass rounded-3xl overflow-hidden">
          <div className="absolute inset-0 bg-grid opacity-60" aria-hidden="true" />
          <div className="absolute -bottom-40 -left-20 w-[600px] h-[400px] bg-[radial-gradient(closest-side,rgba(255,107,31,0.2),transparent)]" aria-hidden="true" />
          <div className="relative grid lg:grid-cols-2 gap-10 p-8 md:p-14">
            <div>
              <Eyebrow>Work with us</Eyebrow>
              <h2 className="mt-4 text-3xl md:text-5xl font-semibold tracking-[-0.03em] text-slate-950">Balance a feeder with us.</h2>
              <p className="mt-5 text-slate-500 leading-relaxed max-w-md">
                Tell us about your transformers and feeders. We will propose a pilot: DTMS on the transformer first,
                then phase swappers on the heaviest single-phase connections.
              </p>
              <div className="mt-8 flex items-center gap-3 text-sm">
                <Activity size={16} className="text-primary" aria-hidden="true" />
                <a href={`mailto:${CONTACT_EMAIL}`} className="text-slate-800 hover:text-primary transition-colors">{CONTACT_EMAIL}</a>
              </div>
            </div>
            <ContactForm />
          </div>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}
