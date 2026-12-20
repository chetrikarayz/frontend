// Bench-test plans for DPS (phase swapper) and DTMS units.
//
// Steps are one of:
//   auto     the page sends commands and checks telemetry by itself
//   assisted the operator does something physical (short a feedback input,
//            pull the antenna) while the page watches for the expected result
//   manual   the operator checks and records pass / fail
//
// Everything here uses existing firmware commands and telemetry, so no
// special test firmware is needed.

import { apiJson, query, seg } from "./api";
import type { Phase } from "./devices";

export type StepKind = "auto" | "assisted" | "manual";
export type StepStatus = "pending" | "running" | "passed" | "failed" | "skipped";

export interface DeviceStatus {
  deviceId: string;
  deviceType: "DTMS" | "DPS" | null;
  firmwareVersion: string;
  lastSeen: string | null;
  lastStatus: null | {
    at: string;
    kind: "DPS" | "DTMS";
    phase?: Phase;
    fault?: boolean;
    faultReason?: string;
    feedback?: { R: boolean; Y: boolean; B: boolean };
    meterValid?: boolean;
    voltage?: number;
    meters?: { R: boolean; Y: boolean; B: boolean; N: boolean };
  };
}

interface Command { _id: string; status: string; result?: string }

export interface StepContext {
  deviceId: string;
  signal: AbortSignal;
  /** Live progress line shown under the running step. */
  progress: (text: string) => void;
}

export interface StepResult { passed: boolean; detail: string }

export interface StepDef {
  key: string;
  title: string;
  kind: StepKind;
  /** What the operator must do (assisted and manual steps). */
  instructions?: string[];
  run?: (ctx: StepContext) => Promise<StepResult>;
}

export interface PlanOptions { cycles: number }

// ---------------------------------------------------------------- helpers

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  signal.addEventListener("abort", () => { clearTimeout(t); reject(new DOMException("Aborted", "AbortError")); }, { once: true });
});

const ONLINE_MS = 60000;

export async function getStatus(deviceId: string, signal?: AbortSignal): Promise<DeviceStatus> {
  const d = await apiJson<{ device: DeviceStatus }>(`/api/iot/devices/${seg(deviceId)}`, { signal });
  return d.device;
}

const secondsAgo = (iso: string | null | undefined) => (iso ? Math.round((Date.now() - new Date(iso).getTime()) / 1000) : Infinity);
const isOnline = (s: DeviceStatus) => secondsAgo(s.lastSeen) * 1000 <= ONLINE_MS;

/** Polls the device until `check` returns a string (success detail) or the timeout passes. */
async function waitFor(
  ctx: StepContext,
  label: string,
  timeoutMs: number,
  check: (s: DeviceStatus) => string | null,
): Promise<{ ok: boolean; detail: string; status: DeviceStatus | null }> {
  const start = Date.now();
  let last: DeviceStatus | null = null;
  while (Date.now() - start < timeoutMs) {
    last = await getStatus(ctx.deviceId, ctx.signal);
    const ok = check(last);
    if (ok) return { ok: true, detail: ok, status: last };
    ctx.progress(`${label} (${Math.round((Date.now() - start) / 1000)} s / ${Math.round(timeoutMs / 1000)} s)`);
    await sleep(3000, ctx.signal);
  }
  return { ok: false, detail: `timed out after ${Math.round(timeoutMs / 1000)} s waiting for: ${label}`, status: last };
}

/** Sends a command and waits for the device to report a result. */
async function sendCommand(ctx: StepContext, command: string, params: object, timeoutMs: number): Promise<Command> {
  const { command: cmd } = await apiJson<{ command: Command }>(`/api/iot/devices/${seg(ctx.deviceId)}/command`, {
    method: "POST",
    body: { command, params, source: "bench_test", expiresInMin: Math.ceil(timeoutMs / 60000) + 1 },
    signal: ctx.signal,
  });
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const { command: c } = await apiJson<{ command: Command }>(`/api/iot/commands/${seg(cmd._id)}`, { signal: ctx.signal });
    if (["executed", "failed", "expired"].includes(c.status)) return c;
    ctx.progress(`waiting for the device to run "${command}" (${c.status}, ${Math.round((Date.now() - start) / 1000)} s)`);
    await sleep(2500, ctx.signal);
  }
  return { ...cmd, status: "timeout", result: `no result within ${Math.round(timeoutMs / 1000)} s` };
}

const FEEDBACK: Record<Phase, { R: boolean; Y: boolean; B: boolean }> = {
  R: { R: true, Y: false, B: false },
  Y: { R: false, Y: true, B: false },
  B: { R: false, Y: false, B: true },
  NONE: { R: false, Y: false, B: false },
};

const fbText = (f?: { R: boolean; Y: boolean; B: boolean }) =>
  f ? `feedback R:${f.R ? "closed" : "open"} Y:${f.Y ? "closed" : "open"} B:${f.B ? "closed" : "open"}` : "no feedback data";

// ---------------------------------------------------------------- shared steps

const onlineStep: StepDef = {
  key: "online",
  title: "Device is online",
  kind: "auto",
  run: async (ctx) => {
    const r = await waitFor(ctx, "a heartbeat or telemetry packet", 90000,
      s => (isOnline(s) ? `last contact ${secondsAgo(s.lastSeen)} s ago` : null));
    return { passed: r.ok, detail: r.detail };
  },
};

const firmwareStep: StepDef = {
  key: "firmware",
  title: "Firmware version reported",
  kind: "auto",
  run: async (ctx) => {
    const s = await getStatus(ctx.deviceId, ctx.signal);
    const v = s.firmwareVersion;
    return { passed: !!v && v !== "0.0.0", detail: v ? `running v${v}` : "no version reported" };
  },
};

const outageStep: StepDef = {
  key: "modem_recovery",
  title: "Recovers from a network outage",
  kind: "assisted",
  instructions: [
    "Unscrew the antenna (or pull the SIM) and leave it off for at least 2 minutes.",
    "Put it back. The page waits for the device to drop offline and then reconnect on its own, without a power cycle.",
  ],
  run: async (ctx) => {
    const off = await waitFor(ctx, "the device to go offline (remove the antenna now)", 10 * 60000, s => (isOnline(s) ? null : "offline"));
    if (!off.ok) return { passed: false, detail: "the device never went offline; was the antenna removed?" };
    const wentOff = Date.now();
    const back = await waitFor(ctx, "the device to reconnect (refit the antenna)", 20 * 60000, s => (isOnline(s) ? "back online" : null));
    return {
      passed: back.ok,
      detail: back.ok ? `reconnected ${Math.round((Date.now() - wentOff) / 1000)} s after going offline` : back.detail,
    };
  },
};

const otaStep = (deviceLabel: string, channelHint: string): StepDef => ({
  key: "ota",
  title: "OTA update and rollback",
  kind: "manual",
  instructions: [
    `Upload a new ${deviceLabel} build (higher FW_VERSION) on the ${channelHint} channel under Firmware.`,
    "Send it from Phase Swappers: pick the device's DTMS, choose the version and press Send OTA. Confirm the device reboots and reports the new version.",
    "Rollback check: flash a build whose API_SERVER points nowhere, wait 30 minutes, and confirm the device returns to the previous version by itself.",
  ],
});

// ---------------------------------------------------------------- DPS plan

function switchStep(phase: Phase, cycle?: number): StepDef {
  const name = phase === "NONE" ? "all phases OFF" : `${phase}-phase`;
  return {
    key: cycle ? `switch_${phase}_${cycle}` : `switch_${phase}`,
    title: cycle ? `Switch to ${name} (cycle ${cycle})` : `Switch to ${name}`,
    kind: "auto",
    run: async (ctx) => {
      const sent = Date.now();
      const c = await sendCommand(ctx, "swap_phase", { phase }, 120000);
      if (c.status !== "executed") return { passed: false, detail: `command ${c.status}: ${c.result || "no result"}` };
      const r = await waitFor(ctx, `telemetry showing ${name} with matching feedback`, 60000, s => {
        const st = s.lastStatus;
        if (!st || new Date(st.at).getTime() < sent || st.phase !== phase) return null;
        if (st.fault) return null;
        const want = FEEDBACK[phase];
        const f = st.feedback;
        return f && f.R === want.R && f.Y === want.Y && f.B === want.B ? fbText(f) : null;
      });
      const took = Math.round((Date.now() - sent) / 1000);
      if (r.ok) return { passed: true, detail: `${c.result || "executed"}; ${r.detail}; ${took} s end to end` };
      const st = r.status?.lastStatus;
      return { passed: false, detail: `${r.detail}. Last report: phase ${st?.phase ?? "?"}, ${fbText(st?.feedback)}${st?.fault ? `, FAULT: ${st.faultReason}` : ""}` };
    },
  };
}

export function dpsPlan({ cycles }: PlanOptions): StepDef[] {
  const switching: StepDef[] = [];
  for (let c = 1; c <= cycles; c++) for (const p of ["R", "Y", "B"] as Phase[]) switching.push(switchStep(p, c));

  return [
    onlineStep,
    firmwareStep,
    {
      key: "no_fault",
      title: "No latched fault at start",
      kind: "auto",
      run: async (ctx) => {
        const s = await getStatus(ctx.deviceId, ctx.signal);
        if (!s.lastStatus || s.lastStatus.kind !== "DPS") return { passed: false, detail: "no swapper telemetry received yet" };
        return s.lastStatus.fault
          ? { passed: false, detail: `fault latched: ${s.lastStatus.faultReason}. Clear it on the Phase Swappers page first.` }
          : { passed: true, detail: `no fault; ${fbText(s.lastStatus.feedback)}` };
      },
    },
    {
      key: "switch_delay",
      title: "Set switch delay to 3000 ms",
      kind: "auto",
      run: async (ctx) => {
        const c = await sendCommand(ctx, "set_switch_delay", { delay_ms: 3000 }, 90000);
        return { passed: c.status === "executed", detail: `${c.status}: ${c.result || ""}` };
      },
    },
    ...switching,
    {
      key: "meter",
      title: "Output meter reads mains voltage",
      kind: "auto",
      run: async (ctx) => {
        const r = await waitFor(ctx, "a valid PZEM reading between 180 and 260 V", 45000, s => {
          const st = s.lastStatus;
          return st?.meterValid && st.voltage && st.voltage >= 180 && st.voltage <= 260 ? `${st.voltage.toFixed(1)} V on ${st.phase}` : null;
        });
        return { passed: r.ok, detail: r.ok ? r.detail : `${r.detail}. Last: meter ${r.status?.lastStatus?.meterValid ? "valid" : "not answering"}, ${r.status?.lastStatus?.voltage ?? 0} V` };
      },
    },
    switchStep("R"),
    {
      key: "fail_safe",
      title: "Fail-safe: stuck contactor opens all relays",
      kind: "assisted",
      instructions: [
        "The swapper is now on R. Short the Y feedback input (FB_Y, GPIO 39) to GND so Y reads closed while R is commanded.",
        "Within about 1 second the firmware must latch a fault and open ALL relays. The page watches for that.",
        "Keep the short in place until the step finishes.",
      ],
      run: async (ctx) => {
        const r = await waitFor(ctx, "a latched fault with all relays off", 3 * 60000, s => {
          const st = s.lastStatus;
          return st?.fault && st.phase === "NONE" ? `fault "${st.faultReason}", relays off` : null;
        });
        if (!r.ok && r.status?.lastStatus?.fault) {
          return { passed: false, detail: `fault latched ("${r.status.lastStatus.faultReason}") but the relays were NOT opened (phase ${r.status.lastStatus.phase})` };
        }
        return { passed: r.ok, detail: r.detail };
      },
    },
    {
      key: "clear_fault",
      title: "Fault clears once feedback is healthy",
      kind: "assisted",
      instructions: ["Remove the short from FB_Y, then start this step. The page sends clear_fault and checks the fault is gone."],
      run: async (ctx) => {
        const c = await sendCommand(ctx, "clear_fault", {}, 90000);
        if (c.status !== "executed") return { passed: false, detail: `clear_fault ${c.status}: ${c.result || ""}` };
        const r = await waitFor(ctx, "telemetry without a fault", 60000, s => (s.lastStatus && !s.lastStatus.fault ? "no fault" : null));
        return { passed: r.ok, detail: r.ok ? `${c.result}; ${r.detail}` : r.detail };
      },
    },
    outageStep,
    otaStep("DPS (swapper)", "rc"),
    switchStep("NONE"),
  ];
}

// ---------------------------------------------------------------- DTMS plan

export function dtmsPlan(): StepDef[] {
  return [
    onlineStep,
    firmwareStep,
    {
      key: "meters",
      title: "All four meters answer (R, Y, B, N)",
      kind: "auto",
      run: async (ctx) => {
        const r = await waitFor(ctx, "a packet with all meters present", 60000, s => {
          const m = s.lastStatus?.meters;
          return m && m.R && m.Y && m.B && m.N ? "R, Y, B and N all answering" : null;
        });
        if (r.ok) return { passed: true, detail: r.detail };
        const m = r.status?.lastStatus?.meters;
        const missing = m ? (["R", "Y", "B", "N"] as const).filter(k => !m[k]).join(", ") : "no DTMS telemetry";
        return { passed: false, detail: `not answering: ${missing}. Check addresses (A1-A4) and bus wiring.` };
      },
    },
    {
      key: "voltages",
      title: "Voltage 180-260 V and frequency 49-51 Hz on R, Y, B",
      kind: "auto",
      run: async (ctx) => {
        const d = await apiJson<{ phases?: Record<"R" | "Y" | "B", { voltage: number; frequency: number }> }>(
          `/api/iot/latest${query({ device_id: ctx.deviceId })}`, { signal: ctx.signal });
        if (!d.phases) return { passed: false, detail: "no reading yet" };
        const bad: string[] = [];
        const parts = (["R", "Y", "B"] as const).map(p => {
          const { voltage: v, frequency: f } = d.phases![p];
          if (v < 180 || v > 260) bad.push(`${p} ${v.toFixed(1)} V`);
          if (f < 49 || f > 51) bad.push(`${p} ${f.toFixed(2)} Hz`);
          return `${p} ${v.toFixed(1)} V / ${f.toFixed(2)} Hz`;
        });
        return { passed: bad.length === 0, detail: bad.length ? `out of range: ${bad.join(", ")}` : parts.join("; ") };
      },
    },
    {
      key: "cadence",
      title: "Telemetry arrives about every 10 s",
      kind: "auto",
      run: async (ctx) => {
        const seen = new Set<string>();
        const start = Date.now();
        while (Date.now() - start < 65000) {
          const s = await getStatus(ctx.deviceId, ctx.signal);
          if (s.lastStatus?.at) seen.add(s.lastStatus.at);
          ctx.progress(`counting packets: ${seen.size} in ${Math.round((Date.now() - start) / 1000)} s`);
          await sleep(2000, ctx.signal);
        }
        const n = seen.size;
        return { passed: n >= 4, detail: `${n} packets in 65 s (about one every ${n ? Math.round(65 / n) : "-"} s)` };
      },
    },
    {
      key: "command_round_trip",
      title: "Command round trip (sync_time)",
      kind: "auto",
      run: async (ctx) => {
        const start = Date.now();
        const c = await sendCommand(ctx, "sync_time", {}, 120000);
        // "failed" with a result still proves the command path works (modem without network time).
        const ok = c.status === "executed" || (c.status === "failed" && !!c.result);
        return { passed: ok, detail: `${c.status} in ${Math.round((Date.now() - start) / 1000)} s: ${c.result || ""}` };
      },
    },
    {
      key: "ct_accuracy",
      title: "Current matches a clamp meter",
      kind: "manual",
      instructions: [
        "Apply a known load on each phase in turn.",
        "Compare the current on the dashboard with a clamp meter. Pass if within ±5 % (CT_RATIO is 40 by default).",
      ],
    },
    outageStep,
    otaStep("DTMS", "beta"),
  ];
}
