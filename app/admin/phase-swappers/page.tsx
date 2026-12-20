"use client";

import { Shuffle } from "lucide-react";
import AdminShell from "../../components/AdminShell";
import PhaseSwapperManager from "../../components/PhaseSwapperManager";

export default function PhaseSwappersPage() {
  return (
    <AdminShell title="Phase Swapper Control" icon={Shuffle}>
      {() => <PhaseSwapperManager />}
    </AdminShell>
  );
}
