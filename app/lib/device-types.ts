/**
 * Hardware type helpers shared by the admin screens.
 *
 * Two hardware families are supported:
 *  - DTMS: distribution-transformer monitor that reports all three phases + neutral.
 *  - DPS:  digital phase swapper that reports only the phase it is currently on.
 *
 * The backend is the source of truth for `deviceType`; these helpers accept the
 * common aliases so the UI keeps working while older records are migrated.
 */

export type HardwareType = "DTMS" | "DPS";

const DTMS_ALIASES = new Set([
  "dtms",
  "three-phase",
  "three phase",
  "3-phase",
  "3 phase",
  "transformer-monitor",
  "transformer monitor",
  "grid-monitor",
  "grid monitor",
]);

const DPS_ALIASES = new Set([
  "dps",
  "phase-swapper",
  "phase swapper",
  "phaseswapper",
  "swapper",
  "single-phase",
  "single phase",
  "1-phase",
  "1 phase",
]);

export function normalizeHardwareType(value: unknown): HardwareType | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase().replace(/_/g, "-");
  if (!normalized) return null;
  if (DTMS_ALIASES.has(normalized)) return "DTMS";
  if (DPS_ALIASES.has(normalized)) return "DPS";
  return null;
}

/** Resolve the hardware type from any of the field names used by the backend. */
export function getDeviceHardwareType(device: Record<string, unknown> | null | undefined): HardwareType | null {
  if (!device) return null;
  const candidates = [
    device.deviceType,
    device.hardwareType,
    device.hardware_type,
    device.type,
    device.category,
  ];
  for (const candidate of candidates) {
    const type = normalizeHardwareType(candidate);
    if (type) return type;
  }
  return null;
}

export function hardwareIdFromSwapperName(name: string): string {
  return name.startsWith("SW") ? name.slice(2) : name;
}

export function hardwareTypeLabel(type: HardwareType | null | undefined): string {
  if (type === "DTMS") return "DTMS";
  if (type === "DPS") return "DPS";
  return "Unspecified";
}
