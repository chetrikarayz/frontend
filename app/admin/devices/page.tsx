"use client";

import { Monitor } from "lucide-react";
import AdminShell from "../../components/AdminShell";
import DeviceManager from "../../components/DeviceManager";

export default function DevicesPage() {
  return (
    <AdminShell title="Device Management" icon={Monitor}>
      {() => <DeviceManager />}
    </AdminShell>
  );
}
