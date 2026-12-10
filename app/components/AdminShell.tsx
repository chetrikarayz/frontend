"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut, LayoutDashboard, FileText, Shuffle, Cpu, Monitor, Menu, X, type LucideIcon } from "lucide-react";
import { clearSession, type Session } from "../lib/api";
import { useSession } from "../lib/hooks";
import { LogoMark, Wordmark } from "./Logo";

const NAV: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/admin/dashboard", label: "System Dashboard", icon: LayoutDashboard },
  { href: "/admin/logs", label: "Telemetry Logs", icon: FileText },
  { href: "/admin/phase-swappers", label: "Phase Swappers", icon: Shuffle },
  { href: "/admin/devices", label: "Devices", icon: Monitor },
  { href: "/admin/firmware", label: "Firmware", icon: Cpu },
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
    <div className="min-h-screen bg-slate-50 text-slate-900 flex text-sm selection:bg-primary/20">
      {sidebarOpen && (
        <div className="fixed inset-0 bg-black/50 z-40 lg:hidden" onClick={() => setSidebarOpen(false)} aria-hidden="true" />
      )}

      <aside
        id="admin-sidebar"
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-white shadow-xl shadow-slate-200/50 border-r border-border flex flex-col transform transition-transform duration-300 ease-in-out lg:relative lg:translate-x-0 lg:z-auto lg:h-screen lg:sticky lg:top-0 shrink-0 ${sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}`}
      >
        <div className="h-20 flex items-center gap-2.5 px-6 border-b border-border bg-white z-10">
          <LogoMark />
          <Wordmark />
          <button
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation"
            className="lg:hidden ml-auto p-1 text-slate-400 hover:text-slate-900 transition-colors cursor-pointer"
          >
            <X size={20} strokeWidth={2} />
          </button>
        </div>

        <nav className="flex-1 px-4 py-6 space-y-2" aria-label="Admin">
          {NAV.map(({ href, label, icon: NavIcon }) => {
            const active = pathname === href;
            return (
              <Link
                key={href}
                href={href}
                onClick={() => setSidebarOpen(false)}
                aria-current={active ? "page" : undefined}
                className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm font-bold transition-all ${
                  active
                    ? "bg-primary text-white shadow-sm hover:bg-primary/90"
                    : "text-slate-500 hover:text-slate-900 hover:bg-slate-50"
                }`}
              >
                <NavIcon size={18} strokeWidth={2} aria-hidden="true" /> {label}
              </Link>
            );
          })}
        </nav>

        {sidebarExtra?.(session)}

        <div className="p-4 border-t border-border bg-slate-50/50">
          <button
            onClick={handleLogout}
            className="flex items-center gap-3 text-red-500 hover:text-red-700 hover:bg-red-50 rounded-lg px-4 py-2.5 w-full text-left text-sm font-bold transition-colors cursor-pointer"
          >
            <LogOut size={18} strokeWidth={2} aria-hidden="true" /> Sign out
          </button>
        </div>
      </aside>

      <main className="flex-1 flex flex-col min-w-0 bg-slate-50">
        <header className="min-h-16 bg-white border-b border-border flex items-center justify-between px-4 md:px-8 shrink-0 z-10 sticky top-0 shadow-sm shadow-slate-200/50 gap-3">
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
            <div className="flex items-center gap-2.5 min-w-0">
              {Icon && (
                <div className="w-8 h-8 bg-primary/10 rounded-lg flex items-center justify-center shrink-0">
                  <Icon size={16} className="text-primary" aria-hidden="true" />
                </div>
              )}
              <h1 className="text-base md:text-lg font-bold text-slate-900 tracking-tight truncate">{title}</h1>
            </div>
          </div>
          <div className="flex items-center gap-1.5 md:gap-3 text-xs md:text-sm flex-shrink-0">
            {headerExtra}
            <span
              className="px-2 md:px-3 py-1.5 border border-primary/20 bg-primary/5 text-primary rounded-lg font-bold text-xs md:text-sm whitespace-nowrap"
              title={session.username ? `Signed in as ${session.username}` : undefined}
            >
              {session.role === "superadmin" ? "Super admin" : "Admin"}
            </span>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-4 md:p-8">{children(session)}</div>
      </main>
    </div>
  );
}
