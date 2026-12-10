"use client";

import { Cpu } from "lucide-react";
import AdminShell from "../../components/AdminShell";
import FirmwareManager from "../../components/FirmwareManager";

export default function FirmwarePage() {
  return (
    <AdminShell title="Firmware Management" icon={Cpu}>
      {() => <FirmwareManager />}
    </AdminShell>
  );
}
