"use client";

// Header bell: swaps the suggestion plan calls for in the current
// 30-minute segment, plus open grid alerts. Polled every minute. Dismissed
// items are remembered in this browser until they stop being reported.

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Bell, Shuffle, X } from "lucide-react";
import { apiJson, isAbortError } from "../lib/api";
import { usePolling } from "../lib/hooks";

interface Notification {
  id: string;
  kind: "swap" | "alert";
  level: string;
  message: string;
  at: string;
  dtmsId?: string;
}

const DISMISSED_KEY = "dismissedNotifications";

function readDismissed(): Set<string> {
  try {
    return new Set(JSON.parse(window.localStorage.getItem(DISMISSED_KEY) || "[]") as string[]);
  } catch {
    return new Set();
  }
}

export default function NotificationBell() {
  const [items, setItems] = useState<Notification[]>([]);
  const [dismissed, setDismissed] = useState<Set<string>>(() => (typeof window === "undefined" ? new Set() : readDismissed()));
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);

  usePolling(async (signal) => {
    try {
      const d = await apiJson<{ items: Notification[] }>("/api/iot/notifications", { signal });
      setItems(d.items || []);
      // Forget dismissals of items that are no longer reported.
      setDismissed(prev => {
        const live = new Set((d.items || []).map(i => i.id));
        const next = new Set([...prev].filter(id => live.has(id)));
        window.localStorage.setItem(DISMISSED_KEY, JSON.stringify([...next]));
        return next;
      });
    } catch (err) {
      if (!isAbortError(err)) setItems([]);
    }
  }, 60000);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (panel.current && !panel.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); window.removeEventListener("keydown", onKey); };
  }, [open]);

  const visible = items.filter(i => !dismissed.has(i.id));
  const dismiss = (id: string) => {
    setDismissed(prev => {
      const next = new Set(prev).add(id);
      window.localStorage.setItem(DISMISSED_KEY, JSON.stringify([...next]));
      return next;
    });
  };

  return (
    <div className="relative" ref={panel}>
      <button
        onClick={() => setOpen(o => !o)}
        aria-label={`Notifications${visible.length ? `, ${visible.length} new` : ""}`}
        aria-expanded={open}
        className="relative p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
      >
        <Bell size={18} />
        {visible.length > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-primary text-white text-[10px] font-bold flex items-center justify-center">
            {visible.length > 9 ? "9+" : visible.length}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-2 w-[min(92vw,380px)] bg-surface border border-border rounded-xl shadow-xl z-30">
          <div className="px-4 py-3 border-b border-border flex items-center">
            <h2 className="text-sm font-bold text-slate-900">Notifications</h2>
            <Link href="/admin/automation" onClick={() => setOpen(false)} className="ml-auto text-xs font-bold text-primary hover:underline">
              Swap suggestions
            </Link>
          </div>
          {visible.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-400">No swaps needed and no open alerts.</p>
          ) : (
            <ul className="max-h-96 overflow-y-auto divide-y divide-border">
              {visible.map(n => (
                <li key={n.id} className="px-4 py-3 flex gap-3 text-xs">
                  {n.kind === "swap"
                    ? <Shuffle size={14} className="text-amber-500 shrink-0 mt-0.5" aria-hidden="true" />
                    : <AlertTriangle size={14} className={`shrink-0 mt-0.5 ${n.level === "critical" ? "text-red-500" : "text-amber-500"}`} aria-hidden="true" />}
                  <div className="min-w-0 flex-1">
                    <p className="text-slate-700">{n.message}</p>
                    <p className="text-[10px] text-slate-400 mt-0.5">{new Date(n.at).toLocaleString()}</p>
                  </div>
                  <button onClick={() => dismiss(n.id)} aria-label="Dismiss" className="p-1 text-slate-300 hover:text-slate-600 cursor-pointer self-start">
                    <X size={12} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
