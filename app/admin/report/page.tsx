"use client";

import { FileBarChart } from "lucide-react";
import AdminShell from "../../components/AdminShell";
import TrialReport from "../../components/TrialReport";

export default function ReportPage() {
  return (
    <AdminShell title="Trial Report" icon={FileBarChart}>
      {() => <TrialReport />}
    </AdminShell>
  );
}
