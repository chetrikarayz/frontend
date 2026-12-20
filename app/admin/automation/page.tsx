"use client";

import { useState } from "react";
import { CalendarClock } from "lucide-react";
import AdminShell from "../../components/AdminShell";
import AutomationManager from "../../components/AutomationManager";
import BalanceManager from "../../components/BalanceManager";
import SwapSuggestions from "../../components/SwapSuggestions";

const TABS = [
  { key: "suggestions", label: "Swap suggestions" },
  { key: "live", label: "Live balance" },
  { key: "schedules", label: "Schedules" },
] as const;

export default function AutomationPage() {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("suggestions");
  return (
    <AdminShell title="Swapper Automation" icon={CalendarClock}>
      {() => (
        <div className="space-y-4 md:space-y-6">
          <div role="tablist" aria-label="Automation views" className="flex gap-1 border-b border-border">
            {TABS.map(t => (
              <button
                key={t.key}
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={`px-4 py-2 text-xs md:text-sm font-semibold border-b-2 -mb-px transition-colors cursor-pointer ${tab === t.key ? "border-primary text-slate-900" : "border-transparent text-slate-500 hover:text-slate-900"}`}
              >
                {t.label}
              </button>
            ))}
          </div>
          {tab === "suggestions" && <SwapSuggestions />}
          {tab === "live" && <BalanceManager />}
          {tab === "schedules" && <AutomationManager />}
        </div>
      )}
    </AdminShell>
  );
}
