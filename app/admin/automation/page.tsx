"use client";

import { CalendarClock } from "lucide-react";
import AdminShell from "../../components/AdminShell";
import AutomationManager from "../../components/AutomationManager";

export default function AutomationPage() {
  return (
    <AdminShell title="Swapper Automation" icon={CalendarClock}>
      {() => <AutomationManager />}
    </AdminShell>
  );
}
