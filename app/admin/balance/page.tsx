import { redirect } from "next/navigation";

// Load balancing moved into Automation ("Live balance" tab).
export default function BalancePage() {
  redirect("/admin/automation");
}
