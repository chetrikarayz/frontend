"use client";

import { useState } from "react";
import { BarChart3 } from "lucide-react";
import AdminShell from "../../components/AdminShell";
import SwapAnalytics from "../../components/SwapAnalytics";
import TrialReport from "../../components/TrialReport";

const TABS = [
  { key: "benefit", label: "Swap benefit (48 segments)" },
  { key: "trial", label: "Before / after report" },
] as const;

export default function AnalyticsPage() {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("benefit");
  return (
    <AdminShell title="Analytics" icon={BarChart3}>
      {() => (
        <div className="space-y-4 md:space-y-6">
          <div role="tablist" aria-label="Analytics views" className="flex gap-1 border-b border-border print:hidden">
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
          {tab === "benefit" ? <SwapAnalytics /> : <TrialReport />}
        </div>
      )}
    </AdminShell>
  );
}
