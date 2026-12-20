"use client";

// DTMS units and the DPS units mapped to them, from GET /api/iot/topology.
// Every monitoring and control screen starts from this: pick a DTMS (the
// first online one by default), then work with its DPS units.

import { useState } from "react";
import { apiJson, errorMessage, isAbortError } from "./api";
import { usePolling } from "./hooks";
import type { Phase } from "./devices";

export type MainPhase = "R" | "Y" | "B";

export interface DpsNode {
  deviceId: string;
  name: string;
  swapperId: string | null;
  dtmsId: string | null;
  online: boolean;
  lastSeen: string | null;
  firmwareVersion: string;
  /** The phase in the DPS's own labels (what it reports and what commands use). */
  currentPhase: Phase;
  /** The real transformer phase it is feeding, from the wiring map. Show this one. */
  actualPhase: Phase;
  /** Wiring: the DPS's own phase label -> the real transformer phase it is connected to. */
  phaseMap: Record<MainPhase, MainPhase>;
  /** A real transformer phase. */
  homePhase: MainPhase | null;
  status: "active" | "inactive" | "fault";
  fault: boolean;
  loadType: string;
  switchDelay: number;
  ratedCurrentA: number | null;
  lastSwappedAt: string | null;
}

export interface DtmsNode {
  deviceId: string;
  name: string;
  location: string;
  ratedKva: number | null;
  lineVoltage: number;
  firmwareVersion: string;
  online: boolean;
  lastSeen: string | null;
  dps: DpsNode[];
}

export interface Topology {
  dtms: DtmsNode[];
  unmapped: DpsNode[];
}

export const IDENTITY_MAP: Record<MainPhase, MainPhase> = { R: "R", Y: "Y", B: "B" };
export const MAIN_PHASES: MainPhase[] = ["R", "Y", "B"];

/** True when the DPS is wired to the transformer phases in a different order than its labels. */
export const isCrossed = (map: Record<MainPhase, MainPhase>) => MAIN_PHASES.some(p => map[p] !== p);

/** "R→Y, Y→B, B→R" */
export const describeMap = (map: Record<MainPhase, MainPhase>) => MAIN_PHASES.map(p => `${p}→${map[p]}`).join(", ");

export const deviceLabel = (d: { deviceId: string; name?: string }) =>
  d.name && d.name !== d.deviceId ? `${d.name} (${d.deviceId})` : d.deviceId;

/**
 * Polls the topology and keeps a selected DTMS. The selection defaults to
 * the first online DTMS (the backend lists online units first) and is kept
 * when the list refreshes.
 */
export function useTopology(enabled: boolean, intervalMs = 30000) {
  const [topology, setTopology] = useState<Topology | null>(null);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [tick, setTick] = useState(0);

  usePolling(async (signal) => {
    try {
      const t = await apiJson<Topology>("/api/iot/topology", { signal });
      setTopology(t);
      setError("");
      setSelectedId(cur => (cur && t.dtms.some(d => d.deviceId === cur) ? cur : t.dtms[0]?.deviceId || ""));
    } catch (err) {
      if (!isAbortError(err)) setError(errorMessage(err, "Failed to load devices"));
    }
  }, enabled ? intervalMs : null, tick);

  const selected = topology?.dtms.find(d => d.deviceId === selectedId) || null;
  return {
    topology,
    error,
    selected,
    selectedId,
    select: setSelectedId,
    reload: () => setTick(t => t + 1),
  };
}
