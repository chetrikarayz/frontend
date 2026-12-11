// Types and helpers shared by the dashboard, logs and phase-swapper screens.

export type Phase = "R" | "Y" | "B" | "NONE";
export const PHASES: Phase[] = ["R", "Y", "B", "NONE"];

export const PHASE_COLORS: Record<Phase, string> = {
  R: "#ef4444",
  Y: "#f5b012",
  B: "#3b82f6",
  NONE: "#66758d",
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
