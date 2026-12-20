import { redirect } from "next/navigation";

// The trial report moved into Analytics ("Before / after report" tab).
export default function ReportPage() {
  redirect("/admin/analytics");
}
