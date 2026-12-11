"use client";

import { Scale } from "lucide-react";
import AdminShell from "../../components/AdminShell";
import BalanceManager from "../../components/BalanceManager";

export default function BalancePage() {
  return (
    <AdminShell title="Load Balancing" icon={Scale}>
      {() => <BalanceManager />}
    </AdminShell>
  );
}
