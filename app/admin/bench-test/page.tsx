"use client";

import { FlaskConical } from "lucide-react";
import AdminShell from "../../components/AdminShell";
import BenchTestManager from "../../components/BenchTestManager";

export default function BenchTestPage() {
  return (
    <AdminShell title="Bench Test" icon={FlaskConical}>
      {() => <BenchTestManager />}
    </AdminShell>
  );
}
