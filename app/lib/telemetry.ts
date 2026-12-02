/**
 * Telemetry normalisation.
 *
 * The backend exposes two telemetry shapes:
 *  - DPS / legacy:  { phases: { R: {...}, Y: {...}, B: {...} }, neutralCurrent }
 *  - DTMS / logs:   { v1, i1, p1, e1, f1, pf1, v2, ..., i_n } (flat, log columns)
 *
 * The dashboard always consumes the normalised shape below, so a DTMS reading
 * stored through the telemetry-log pipeline is visible without a backend change.
 */

export type PhaseKey = "R" | "Y" | "B";

export interface NormalizedPhaseReading {
  voltage: number;
  current: number;
  power: number;
  energy: number;
  frequency: number;
  pf: number;
}

export interface NormalizedLatest {
  timestamp: string;
  phases: Record<PhaseKey, NormalizedPhaseReading>;
  neutralCurrent: number;
  /** "phases" = nested R/Y/B payload, "dtms" = flat log columns. */
  source: "phases" | "dtms";
  /** Phases actually present in the payload (DPS reports only one). */
  reportedPhases: PhaseKey[];
}

export interface NormalizedHistoryEntry {
  time: string;
  R_current: number;
  Y_current: number;
  B_current: number;
  R_voltage: number;
  Y_voltage: number;
  B_voltage: number;
  R_power: number;
  Y_power: number;
  B_power: number;
  R_energy: number;
  Y_energy: number;
  B_energy: number;
  R_freq: number;
  Y_freq: number;
  B_freq: number;
  R_pf: number;
  Y_pf: number;
  B_pf: number;
  neutral: number;
}

type JsonRecord = Record<string, unknown>;

const PHASES: PhaseKey[] = ["R", "Y", "B"];
const SQRT3_2 = Math.sqrt(3) / 2;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function unwrapObject(raw: unknown): JsonRecord | null {
  if (Array.isArray(raw)) {
    const last = raw[raw.length - 1];
    return isRecord(last) ? last : null;
  }
  if (!isRecord(raw)) return null;
  if (isRecord(raw.data)) return raw.data;
  if (Array.isArray(raw.data)) {
    const last = raw.data[raw.data.length - 1];
    return isRecord(last) ? last : null;
  }
  if (isRecord(raw.latest)) return raw.latest;
  if (isRecord(raw.reading)) return raw.reading;
  return raw;
}

/** Lowercase, strip units in parentheses, whitespace, underscores and dashes. */
function normalizeKey(key: string): string {
  return key
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/\([^)]*\)/g, "")
    .replace(/[_-]/g, "");
}

function buildKeyMap(obj: JsonRecord): Map<string, unknown> {
  const map = new Map<string, unknown>();
  for (const [key, value] of Object.entries(obj)) map.set(normalizeKey(key), value);
  return map;
}

function getField(map: Map<string, unknown>, ...aliases: string[]): unknown {
  for (const alias of aliases) {
    const key = normalizeKey(alias);
    if (map.has(key)) return map.get(key);
  }
  return undefined;
}

function toNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number.parseFloat(value.replace(/[^0-9.+-eE]/g, ""));
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function emptyReading(): NormalizedPhaseReading {
  return { voltage: 0, current: 0, power: 0, energy: 0, frequency: 0, pf: 0 };
}

function hasReading(reading: NormalizedPhaseReading): boolean {
  return (
    reading.voltage !== 0 ||
    reading.current !== 0 ||
    reading.power !== 0 ||
    reading.energy !== 0 ||
    reading.frequency !== 0 ||
    reading.pf !== 0
  );
}

function readTimestamp(obj: JsonRecord): { display: string; iso: string } {
  const map = buildKeyMap(obj);
  const displayRaw = getField(
    map,
    "timestampdisplay",
    "displaytime",
    "time",
    "timestamp",
    "datetime",
    "createdat",
    "ts"
  );
  const isoRaw = getField(
    map,
    "timestamp",
    "iso",
    "datetime",
    "createdat",
    "ts",
    "time",
    "timestampdisplay"
  );

  let display = "";
  if (typeof displayRaw === "string" && displayRaw.trim()) display = displayRaw.trim();
  else if (typeof displayRaw === "number") display = new Date(displayRaw).toISOString();

  let iso = "";
  if (typeof isoRaw === "string" && isoRaw.trim()) {
    const parsed = new Date(isoRaw.trim());
    if (!Number.isNaN(parsed.getTime())) iso = parsed.toISOString();
    if (!display) display = isoRaw.trim();
  } else if (typeof isoRaw === "number" && Number.isFinite(isoRaw)) {
    iso = new Date(isoRaw).toISOString();
    if (!display) display = iso;
  }

  if (!iso) iso = new Date().toISOString();
  if (!display) display = iso;
  return { display, iso };
}

/** Read one nested phase object like { voltage, current, power, ... }. */
function readPhaseObject(obj: JsonRecord): NormalizedPhaseReading {
  const map = buildKeyMap(obj);
  return {
    voltage: toNumber(getField(map, "voltage", "volts", "volt", "v", "vr", "vy", "vb")),
    current: toNumber(getField(map, "current", "amps", "amp", "i", "ir", "iy", "ib")),
    power: toNumber(getField(map, "power", "watts", "watt", "w", "p", "pr", "py", "pb")),
    energy: toNumber(getField(map, "energy", "kwh", "e", "er", "ey", "eb")),
    frequency: toNumber(getField(map, "frequency", "freq", "hz", "f", "fr", "fy", "fb")),
    pf: toNumber(getField(map, "pf", "powerfactor", "power_factor")),
  };
}

function findPhaseRecord(phases: JsonRecord, phase: PhaseKey): JsonRecord | null {
  const lower = phase.toLowerCase();
  const directKeys = [phase, lower, `${phase}-Phase`, `${phase}_phase`, `phase${phase}`, `${phase}phase`];
  for (const key of directKeys) {
    if (isRecord(phases[key])) return phases[key];
  }
  for (const [key, value] of Object.entries(phases)) {
    if (!isRecord(value)) continue;
    const normalized = normalizeKey(key);
    if (normalized === lower || normalized === `${lower}phase`) return value;
  }
  return null;
}

function computeNeutral(readings: Record<PhaseKey, NormalizedPhaseReading>): number {
  const r = readings.R.current;
  const y = readings.Y.current;
  const b = readings.B.current;
  return Math.hypot(r - 0.5 * y - 0.5 * b, SQRT3_2 * (b - y));
}

function readNestedLatest(obj: JsonRecord): NormalizedLatest | null {
  const phases = isRecord(obj.phases) ? obj.phases : null;
  if (!phases) return null;

  const readings = {
    R: emptyReading(),
    Y: emptyReading(),
    B: emptyReading(),
  };
  const reportedPhases: PhaseKey[] = [];

  for (const phase of PHASES) {
    const record = findPhaseRecord(phases, phase);
    if (!record) continue;
    const reading = readPhaseObject(record);
    readings[phase] = reading;
    if (hasReading(reading)) reportedPhases.push(phase);
  }

  if (reportedPhases.length === 0) return null;

  const map = buildKeyMap(obj);
  const neutralField = getField(map, "neutralcurrent", "neutral", "in", "i_n");
  const timestamp = readTimestamp(obj);

  return {
    timestamp: timestamp.iso,
    phases: readings,
    neutralCurrent: neutralField === undefined ? computeNeutral(readings) : toNumber(neutralField),
    source: "phases",
    reportedPhases,
  };
}

function readFlatPhase(map: Map<string, unknown>, index: 1 | 2 | 3, phase: PhaseKey): NormalizedPhaseReading {
  const lower = phase.toLowerCase();
  const aliases = {
    voltage: [
      `v${index}`,
      `voltage${index}`,
      `v${lower}`,
      `voltage${lower}`,
      `${lower}v`,
      `${lower}voltage`,
    ],
    current: [
      `i${index}`,
      `current${index}`,
      `i${lower}`,
      `current${lower}`,
      `${lower}i`,
      `${lower}current`,
    ],
    power: [
      `p${index}`,
      `power${index}`,
      `p${lower}`,
      `power${lower}`,
      `${lower}p`,
      `${lower}power`,
    ],
    energy: [
      `e${index}`,
      `energy${index}`,
      `e${lower}`,
      `energy${lower}`,
      `${lower}e`,
      `${lower}energy`,
    ],
    frequency: [
      `f${index}`,
      `frequency${index}`,
      `f${lower}`,
      `frequency${lower}`,
      `${lower}f`,
      `${lower}frequency`,
    ],
    pf: [
      `pf${index}`,
      `pf${lower}`,
      `${lower}pf`,
      `powerfactor${lower}`,
      `powerfactor${index}`,
      `${lower}powerfactor`,
    ],
  };

  return {
    voltage: toNumber(getField(map, ...aliases.voltage)),
    current: toNumber(getField(map, ...aliases.current)),
    power: toNumber(getField(map, ...aliases.power)),
    energy: toNumber(getField(map, ...aliases.energy)),
    frequency: toNumber(getField(map, ...aliases.frequency)),
    pf: toNumber(getField(map, ...aliases.pf)),
  };
}

function readFlatLatest(obj: JsonRecord): NormalizedLatest | null {
  const map = buildKeyMap(obj);
  const readings = {
    R: readFlatPhase(map, 1, "R"),
    Y: readFlatPhase(map, 2, "Y"),
    B: readFlatPhase(map, 3, "B"),
  };

  const reportedPhases = PHASES.filter((phase) => hasReading(readings[phase]));
  if (reportedPhases.length === 0) return null;

  const neutralField = getField(map, "in", "i_n", "neutral", "neutralcurrent");
  const timestamp = readTimestamp(obj);

  return {
    timestamp: timestamp.iso,
    phases: readings,
    neutralCurrent: neutralField === undefined ? computeNeutral(readings) : toNumber(neutralField),
    source: "dtms",
    reportedPhases,
  };
}

/** Normalise any `/api/iot/latest` or log-row payload. Returns null when there is no usable reading. */
export function normalizeLatestPayload(raw: unknown): NormalizedLatest | null {
  const obj = unwrapObject(raw);
  if (!obj) return null;
  return readNestedLatest(obj) ?? readFlatLatest(obj);
}

function readCanonicalHistory(obj: JsonRecord): NormalizedHistoryEntry | null {
  const map = buildKeyMap(obj);
  const currentProbe =
    getField(map, "rcurrent", "r_current", "ir", "i1", "currentr") ??
    getField(map, "ycurrent", "y_current", "iy", "i2", "currenty") ??
    getField(map, "bcurrent", "b_current", "ib", "i3", "currentb");

  if (currentProbe === undefined) return null;

  const timestamp = readTimestamp(obj);
  return {
    time: timestamp.display,
    R_current: toNumber(getField(map, "rcurrent", "r_current", "ir", "i1", "currentr")),
    Y_current: toNumber(getField(map, "ycurrent", "y_current", "iy", "i2", "currenty")),
    B_current: toNumber(getField(map, "bcurrent", "b_current", "ib", "i3", "currentb")),
    R_voltage: toNumber(getField(map, "rvoltage", "r_voltage", "vr", "v1", "voltager")),
    Y_voltage: toNumber(getField(map, "yvoltage", "y_voltage", "vy", "v2", "voltagey")),
    B_voltage: toNumber(getField(map, "bvoltage", "b_voltage", "vb", "v3", "voltageb")),
    R_power: toNumber(getField(map, "rpower", "r_power", "pr", "p1", "powerr")),
    Y_power: toNumber(getField(map, "ypower", "y_power", "py", "p2", "powery")),
    B_power: toNumber(getField(map, "bpower", "b_power", "pb", "p3", "powerb")),
    R_energy: toNumber(getField(map, "renergy", "r_energy", "er", "e1", "energyr")),
    Y_energy: toNumber(getField(map, "yenergy", "y_energy", "ey", "e2", "energyy")),
    B_energy: toNumber(getField(map, "benergy", "b_energy", "eb", "e3", "energyb")),
    R_freq: toNumber(getField(map, "rfreq", "r_freq", "fr", "f1", "frequencyr")),
    Y_freq: toNumber(getField(map, "yfreq", "y_freq", "fy", "f2", "frequencyy")),
    B_freq: toNumber(getField(map, "bfreq", "b_freq", "fb", "f3", "frequencyb")),
    R_pf: toNumber(getField(map, "rpf", "r_pf", "pfr", "pf1", "powerfactorr")),
    Y_pf: toNumber(getField(map, "ypf", "y_pf", "pfy", "pf2", "powerfactory")),
    B_pf: toNumber(getField(map, "bpf", "b_pf", "pfb", "pf3", "powerfactorb")),
    neutral: toNumber(getField(map, "neutral", "in", "i_n", "neutralcurrent")),
  };
}

function latestToHistory(latest: NormalizedLatest, time: string): NormalizedHistoryEntry {
  return {
    time,
    R_current: latest.phases.R.current,
    Y_current: latest.phases.Y.current,
    B_current: latest.phases.B.current,
    R_voltage: latest.phases.R.voltage,
    Y_voltage: latest.phases.Y.voltage,
    B_voltage: latest.phases.B.voltage,
    R_power: latest.phases.R.power,
    Y_power: latest.phases.Y.power,
    B_power: latest.phases.B.power,
    R_energy: latest.phases.R.energy,
    Y_energy: latest.phases.Y.energy,
    B_energy: latest.phases.B.energy,
    R_freq: latest.phases.R.frequency,
    Y_freq: latest.phases.Y.frequency,
    B_freq: latest.phases.B.frequency,
    R_pf: latest.phases.R.pf,
    Y_pf: latest.phases.Y.pf,
    B_pf: latest.phases.B.pf,
    neutral: latest.neutralCurrent,
  };
}

export function normalizeHistoryEntry(raw: unknown): NormalizedHistoryEntry | null {
  const obj = unwrapObject(raw);
  if (!obj) return null;
  const canonical = readCanonicalHistory(obj);
  if (canonical) return canonical;
  const latest = normalizeLatestPayload(obj);
  if (!latest) return null;
  return latestToHistory(latest, readTimestamp(obj).display);
}

/** Accepts `{ data: [...] }`, `{ history: [...] }`, `{ logs: [...] }` or a raw array. */
export function normalizeHistoryEntries(raw: unknown): NormalizedHistoryEntry[] {
  let items: unknown[] = [];
  if (Array.isArray(raw)) items = raw;
  else if (isRecord(raw)) {
    if (Array.isArray(raw.data)) items = raw.data;
    else if (Array.isArray(raw.history)) items = raw.history;
    else if (Array.isArray(raw.logs)) items = raw.logs;
  }
  return items
    .map((item) => normalizeHistoryEntry(item))
    .filter((entry): entry is NormalizedHistoryEntry => entry !== null);
}

/** Pick the most recent normalised reading from a telemetry log response. */
export function normalizeLatestFromLogs(raw: unknown): NormalizedLatest | null {
  let items: unknown[] = [];
  if (Array.isArray(raw)) items = raw;
  else if (isRecord(raw) && Array.isArray(raw.data)) items = raw.data;
  if (items.length === 0) return null;

  const readings = items
    .map((item) => normalizeLatestPayload(item))
    .filter((item): item is NormalizedLatest => item !== null);

  if (readings.length === 0) return null;
  readings.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  return readings[0];
}
