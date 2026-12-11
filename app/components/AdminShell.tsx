"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut, LayoutDashboard, FileText, Shuffle, Cpu, Monitor, Menu, X, CalendarClock, FlaskConical, Scale, FileBarChart, type LucideIcon } from "lucide-react";
import { clearSession, type Session } from "../lib/api";
import { useSession } from "../lib/hooks";
import { LogoMark, Wordmark } from "./Logo";

const NAV: { section: string; items: { href: string; label: string; icon: LucideIcon }[] }[] = [
  {
    section: "Monitor",
    items: [
      { href: "/admin/dashboard", label: "Grid Dashboard", icon: LayoutDashboard },
      { href: "/admin/logs", label: "Telemetry Logs", icon: FileText },
      { href: "/admin/report", label: "Trial Report", icon: FileBarChart },
    ],
  },
  {
    section: "Control",
    items: [
      { href: "/admin/balance", label: "Load Balancing", icon: Scale },
      { href: "/admin/phase-swappers", label: "Phase Swappers", icon: Shuffle },
      { href: "/admin/automation", label: "Automation", icon: CalendarClock },
    ],
  },
  {
    section: "Fleet",
    items: [
      { href: "/admin/devices", label: "Devices", icon: Monitor },
      { href: "/admin/firmware", label: "Firmware", icon: Cpu },
      { href: "/admin/bench-test", label: "Bench Test", icon: FlaskConical },
    ],
  },
];

interface AdminShellProps {
  title: string;
  icon?: LucideIcon;
  /** Extra items on the right of the header, before the role badge. */
  headerExtra?: ReactNode;
  /** Extra sidebar section above the logout button (receives the session). */
  sidebarExtra?: (session: Session) => ReactNode;
  children: (session: Session) => ReactNode;
}

/**
 * Sidebar, header and sign-in guard shared by every admin page. Children are
 * only rendered once a valid, unexpired session exists; otherwise the user is
 * sent to the login page. The backend still checks every request.
 */
export default function AdminShell({ title, icon: Icon, headerExtra, sidebarExtra, children }: AdminShellProps) {
  const session = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // Set while signing out, so clearing the session does not trigger the
  // "no session" redirect to the login page instead of the home page.
  const signingOut = useRef(false);

  useEffect(() => {
    if (session === null && !signingOut.current) router.replace("/admin/login");
  }, [session, router]);

  // Escape closes the mobile sidebar.
  useEffect(() => {
    if (!sidebarOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setSidebarOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sidebarOpen]);

  if (!session) {
    return (
      <div className="min-h-screen bg-slate-50 flex justify-center items-center flex-col gap-4" role="status">
        <LogoMark className="h-8 w-8 text-primary animate-pulse-soft" />
        <div className="text-sm text-slate-500 font-medium">Checking session…</div>
      </div>
    );
  }

  const handleLogout = () => {
    signingOut.current = true;
    clearSession();
    router.replace("/");
  };

  return (
    <div className="min-h-screen bg-background text-slate-900 flex text-sm">
      {sidebarOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40 lg:hidden print:hidden" onClick={() => setSidebarOpen(false)} aria-hidden="true" />
      )}

      <aside
        id="admin-sidebar"
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-surface/95 lg:bg-surface/60 backdrop-blur-xl border-r hairline flex flex-col transform transition-transform duration-300 ease-in-out lg:relative lg:translate-x-0 lg:z-auto lg:h-screen lg:sticky lg:top-0 shrink-0 print:hidden ${sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}`}
      >
        <div className="h-16 flex items-center gap-2.5 px-5 border-b hairline">
          <LogoMark className="h-7 w-7 text-primary" />
          <div className="leading-tight">
            <Wordmark className="font-bold text-[15px] tracking-tight text-slate-900" />
            <div className="text-[10px] uppercase tracking-[0.18em] text-slate-400 font-medium">Grid Console</div>
          </div>
          <button
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation"
            className="lg:hidden ml-auto p-1 text-slate-400 hover:text-slate-900 transition-colors cursor-pointer"
          >
            <X size={20} strokeWidth={2} />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-5 space-y-6" aria-label="Admin">
          {NAV.map(group => (
            <div key={group.section}>
              <p className="px-3 mb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-400">{group.section}</p>
              <div className="space-y-0.5">
                {group.items.map(({ href, label, icon: NavIcon }) => {
                  const active = pathname === href;
                  return (
                    <Link
                      key={href}
                      href={href}
                      onClick={() => setSidebarOpen(false)}
                      aria-current={active ? "page" : undefined}
                      className={`group relative w-full flex items-center gap-3 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors ${
                        active
                          ? "bg-primary/10 text-slate-900"
                          : "text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                      }`}
                    >
                      {active && <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-full bg-primary" aria-hidden="true" />}
                      <NavIcon size={16} strokeWidth={2} aria-hidden="true" className={active ? "text-primary" : "text-slate-400 group-hover:text-slate-600"} />
                      {label}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {sidebarExtra?.(session)}

        <div className="p-3 border-t hairline">
          <div className="flex items-center gap-3 px-3 py-2">
            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-primary to-amber-500 flex items-center justify-center text-[12px] font-bold text-white uppercase" aria-hidden="true">
              {(session.username || "?").slice(0, 1)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-slate-900 truncate">{session.username || "Signed in"}</div>
              <div className="text-[11px] text-slate-400">{session.role === "superadmin" ? "Super admin" : "Admin"}</div>
            </div>
            <button
              onClick={handleLogout}
              aria-label="Sign out"
              title="Sign out"
              className="p-2 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 transition-colors cursor-pointer"
            >
              <LogOut size={16} strokeWidth={2} />
            </button>
          </div>
        </div>
      </aside>

      <main className="relative flex-1 flex flex-col min-w-0">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-64 bg-[radial-gradient(ellipse_at_top,rgba(255,107,31,0.08),transparent_60%)] print:hidden" aria-hidden="true" />
        <header className="h-16 bg-background/70 backdrop-blur-xl border-b hairline flex items-center justify-between px-4 md:px-8 shrink-0 z-10 sticky top-0 gap-3 print:hidden">
          <div className="flex items-center gap-2 md:gap-4 min-w-0 flex-shrink">
            <button
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation"
              aria-controls="admin-sidebar"
              aria-expanded={sidebarOpen}
              className="lg:hidden p-2 -ml-1 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-all cursor-pointer"
            >
              <Menu size={20} strokeWidth={2} />
            </button>
            <div className="flex items-center gap-3 min-w-0">
              {Icon && (
                <div className="w-8 h-8 rounded-lg bg-primary/10 ring-1 ring-primary/25 flex items-center justify-center shrink-0">
                  <Icon size={16} className="text-primary" aria-hidden="true" />
                </div>
              )}
              <h1 className="text-[15px] md:text-base font-semibold text-slate-900 tracking-tight truncate">{title}</h1>
            </div>
          </div>
          <div className="flex items-center gap-2 md:gap-3 text-xs md:text-sm flex-shrink-0">
            {headerExtra}
            <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 px-2.5 py-1 rounded-full border hairline">
              <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse-soft" aria-hidden="true" />
              Times in IST
            </span>
          </div>
        </header>

        <div className="relative flex-1 overflow-y-auto p-4 md:p-8">{children(session)}</div>
      </main>
    </div>
  );
}
