// Types and helpers shared by the dashboard, logs and phase-swapper screens.

export type Phase = "R" | "Y" | "B" | "NONE";
export const PHASES: Phase[] = ["R", "Y", "B", "NONE"];

export const PHASE_COLORS: Record<Phase, string> = {
  R: "#dc2626",
  Y: "#d97706",
  B: "#2563eb",
  NONE: "#94a3b8",
};

export interface DeviceInfo {
  deviceId: string;
  name?: string;
  deviceType?: "DTMS" | "DPS" | null;
  status?: "online" | "offline";
  hasData: boolean;
}

/** /api/iot/active-devices returned plain id strings in older backends. */
export function normalizeDeviceList(raw: unknown[]): DeviceInfo[] {
  return raw
    .map((item): DeviceInfo | null => {
      if (typeof item === "string") return { deviceId: item, hasData: true };
      if (item && typeof item === "object" && typeof (item as DeviceInfo).deviceId === "string") {
        return item as DeviceInfo;
      }
      return null;
    })
    .filter((d): d is DeviceInfo => d !== null);
}
