import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { LogoMark, Wordmark } from "../Logo";

const LINKS = [
  { href: "/#products", label: "Products" },
  { href: "/#how", label: "How it works" },
  { href: "/#platform", label: "Platform" },
  { href: "/phase-swapper", label: "Phase Swapper" },
  { href: "/#contact", label: "Contact" },
];

export const CONTACT_EMAIL = "info@chetrikarayz.com";

export function SiteNav() {
  return (
    <header className="fixed top-0 inset-x-0 z-50">
      <div className="mx-auto max-w-7xl px-4 md:px-6 pt-4">
        <nav className="glass rounded-2xl h-14 px-4 md:px-5 flex items-center justify-between" aria-label="Main">
          <Link href="/" className="flex items-center gap-2.5" aria-label="Chetrika Rayz home">
            <LogoMark className="h-7 w-7 text-primary" />
            <Wordmark className="font-bold text-[15px] tracking-tight text-slate-900" />
          </Link>

          <div className="hidden md:flex items-center gap-1">
            {LINKS.map(l => (
              <Link key={l.href} href={l.href} className="px-3 py-1.5 text-[13px] text-slate-600 hover:text-slate-900 rounded-lg hover:bg-white/5 transition-colors">
                {l.label}
              </Link>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/admin/login"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[13px] font-semibold bg-primary text-white hover:brightness-110 transition glow-primary whitespace-nowrap"
            >
              <span className="hidden sm:inline">Grid</span> Console <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
            <details className="md:hidden relative">
              <summary className="list-none w-9 h-9 flex items-center justify-center rounded-lg hover:bg-white/5 cursor-pointer" aria-label="Menu">
                <svg className="w-5 h-5 text-slate-700" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeWidth={2} d="M4 7h16M4 12h16M4 17h16" />
                </svg>
              </summary>
              <div className="absolute right-0 top-full mt-3 w-56 glass bg-surface/95 rounded-xl p-2">
                {LINKS.map(l => (
                  <Link key={l.href} href={l.href} className="block px-3 py-2 text-sm text-slate-700 hover:text-slate-900 rounded-lg hover:bg-white/5">
                    {l.label}
                  </Link>
                ))}
              </div>
            </details>
          </div>
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="relative border-t hairline mt-24">
      <div className="mx-auto max-w-7xl px-4 md:px-6 py-14 grid gap-10 md:grid-cols-4">
        <div className="md:col-span-2 max-w-sm">
          <div className="flex items-center gap-2.5 mb-4">
            <LogoMark className="h-8 w-8 text-primary" />
            <Wordmark className="font-bold text-lg tracking-tight text-slate-900" />
          </div>
          <p className="text-sm text-slate-500 leading-relaxed">
            Indigenous hardware and cloud software for balanced, observable low-voltage distribution networks.
            Designed and built in India.
          </p>
        </div>
        <div>
          <h3 className="text-[11px] uppercase tracking-[0.18em] text-slate-400 font-semibold mb-4">Products</h3>
          <ul className="space-y-2.5 text-sm">
            <li><Link href="/phase-swapper" className="text-slate-600 hover:text-primary transition-colors">Dynamic Phase Swapper</Link></li>
            <li><Link href="/#products" className="text-slate-600 hover:text-primary transition-colors">DTMS transformer monitor</Link></li>
            <li><Link href="/#platform" className="text-slate-600 hover:text-primary transition-colors">Grid Console</Link></li>
            <li><Link href="/admin/login" className="text-slate-600 hover:text-primary transition-colors">Sign in</Link></li>
          </ul>
        </div>
        <div>
          <h3 className="text-[11px] uppercase tracking-[0.18em] text-slate-400 font-semibold mb-4">Corporate office</h3>
          <address className="not-italic text-sm text-slate-500 leading-relaxed">
            <span className="text-slate-800 font-medium">M/s. Chetrika Rayz</span><br />
            Patta No 48, Khasra No 1547,<br />
            Near Panchayat Samiti, Opp Tehsil Office,<br />
            Rashmi, Distt. Chittorgarh 312203<br />
            <a href={`mailto:${CONTACT_EMAIL}`} className="text-primary hover:underline">{CONTACT_EMAIL}</a>
          </address>
        </div>
      </div>
      <div className="mx-auto max-w-7xl px-4 md:px-6 pb-8 flex flex-col sm:flex-row gap-2 justify-between text-xs text-slate-400">
        <p>© {new Date().getFullYear()} Chetrika Rayz. All rights reserved.</p>
        <p className="font-mono">R · Y · B — in balance</p>
      </div>
    </footer>
  );
}

export function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">
      <span className="h-px w-6 bg-primary/60" aria-hidden="true" />
      {children}
    </span>
  );
}
