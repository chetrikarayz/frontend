/**
 * Phase-balancing advisor engine.
 *
 * The advisor never switches hardware on its own. It estimates the neutral
 * current that would result from moving ONE phase swapper from its current
 * phase to another, ranks the safe options, and leaves execution to the
 * operator (one click in the admin panel).
 *
 * Neutral current model
 * ---------------------
 * Single-phase loads are assumed to sit on a balanced three-phase supply whose
 * phase voltages are 120 degrees apart. Each load current is treated as a
 * phasor:
 *
 *   I_R = I * e^(j0)
 *   I_Y = I * e^(-j120)
 *   I_B = I * e^(j120)
 *
 * and the neutral current is the magnitude of their vector sum:
 *
 *   I_N = | I_R + I_Y + I_B |
 *
 * When a load's power factor is available it is included as a lag angle
 * (acos(pf)); otherwise the load is treated as unity PF. This is an ESTIMATE
 * derived from the swapper telemetry - it is not a replacement for the
 * transformer's own neutral CT reading.
 */

export type Phase = "R" | "Y" | "B";
export type AnyPhase = Phase | "NONE";

export interface PhaseTotals {
  R: number;
  Y: number;
  B: number;
}

/** Minimal shape of a registered phase swapper (structural, no component import). */
export interface SwapperLike {
  _id: string;
  name: string;
  currentPhase: AnyPhase;
  status: "active" | "inactive" | "fault";
  lastSwappedAt?: string | null;
}

/** Minimal shape of a live telemetry reading (structural, no component import). */
export interface LiveLike {
  timestamp: string;
  phases: Record<string, { current: number; pf?: number } | undefined>;
  current_phase?: AnyPhase;
}

export interface BalanceConfig {
  /** Only start suggesting moves once the estimated neutral is at least this high (A). */
  imbalanceThresholdA: number;
  /** Neutral current at or below which the grid is considered balanced (A). */
  targetNeutralA: number;
  /** Ignore loads smaller than this (A) - they are noise, not useful levers. */
  minLoadA: number;
  /** Minimum absolute neutral-current reduction for a suggestion (A). */
  minImprovementA: number;
  /** Minimum relative neutral-current reduction for a suggestion (%). */
  minImprovementPct: number;
  /** Never suggest a swapper that switched inside this window. */
  cooldownMs: number;
  /** Readings older than this are treated as offline. */
  maxReadingAgeMs: number;
  /** Optional per-phase current ceiling (A). Infinity disables the check. */
  maxPhaseCurrentA: number;
  /** Swapper load considered high-risk to move (A). */
  highLoadA: number;
  /** Swapper load considered medium-risk to move (A). */
  mediumLoadA: number;
  /** How many ranked suggestions to return. */
  maxRecommendations: number;
}

export const DEFAULT_BALANCE_CONFIG: BalanceConfig = {
  imbalanceThresholdA: 1.0,
  targetNeutralA: 0.5,
  minLoadA: 0.1,
  minImprovementA: 0.2,
  minImprovementPct: 5,
  cooldownMs: 3 * 60 * 1000,
  maxReadingAgeMs: 60 * 1000,
  maxPhaseCurrentA: Number.POSITIVE_INFINITY,
  highLoadA: 15,
  mediumLoadA: 5,
  maxRecommendations: 3,
};

export type MoveRisk = "low" | "medium" | "high";
export type BalanceStatus = "balanced" | "imbalance" | "no-safe-move" | "insufficient-data";

export interface BalanceLoad {
  swapperId: string;
  name: string;
  phase: Phase;
  currentA: number;
  pf: number;
  lastSwappedAt: number | null;
}

export interface BalanceRecommendation {
  id: string;
  swapperId: string;
  swapperName: string;
  from: Phase;
  to: Phase;
  loadCurrentA: number;
  loadPf: number;
  currentTotals: PhaseTotals;
  projectedTotals: PhaseTotals;
  currentNeutralA: number;
  projectedNeutralA: number;
  improvementA: number;
  improvementPct: number;
  risk: MoveRisk;
  reasons: string[];
}

export interface BalanceSkipped {
  swapperId: string;
  swapperName: string;
  reason: string;
}

export interface BalanceAnalysis {
  status: BalanceStatus;
  generatedAt: number;
  hasEnoughData: boolean;
  loads: BalanceLoad[];
  totals: PhaseTotals;
  totalLoadA: number;
  neutralA: number;
  imbalancePct: number;
  maxPhaseA: number;
  minPhaseA: number;
  recommendations: BalanceRecommendation[];
  skipped: BalanceSkipped[];
}

const PHASES: Phase[] = ["R", "Y", "B"];
const SQRT3_2 = Math.sqrt(3) / 2;

/** Unit phasors for a balanced three-phase supply. */
const PHASE_UNIT: Record<Phase, { x: number; y: number }> = {
  R: { x: 1, y: 0 },
  Y: { x: -0.5, y: -SQRT3_2 },
  B: { x: -0.5, y: SQRT3_2 },
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const isPhase = (value: unknown): value is Phase =>
  value === "R" || value === "Y" || value === "B";

/**
 * Closed-form neutral current for three scalar phase currents at unity PF.
 * Kept exported because it is handy for quick calculations and tests.
 */
export function neutralCurrentA(totals: PhaseTotals): number {
  const x = totals.R - 0.5 * totals.Y - 0.5 * totals.B;
  const y = SQRT3_2 * (totals.B - totals.Y);
  return Math.hypot(x, y);
}

/** Complex phasor contribution of one load, including its lag angle. */
function loadPhasor(load: BalanceLoad): { x: number; y: number } {
  const unit = PHASE_UNIT[load.phase];
  const pf = clamp(load.pf, 0.01, 1);
  const lag = Math.acos(pf);
  const cos = Math.cos(lag);
  const sin = Math.sin(lag);
  // Rotate the phase voltage phasor by -lag (current lags voltage).
  return {
    x: (unit.x * cos + unit.y * sin) * load.currentA,
    y: (-unit.x * sin + unit.y * cos) * load.currentA,
  };
}

/** Neutral current magnitude for a concrete set of loads. */
export function loadsNeutralCurrentA(loads: BalanceLoad[]): number {
  let x = 0;
  let y = 0;
  for (const load of loads) {
    const phasor = loadPhasor(load);
    x += phasor.x;
    y += phasor.y;
  }
  return Math.hypot(x, y);
}

export function sumPhaseTotals(loads: BalanceLoad[]): PhaseTotals {
  const totals: PhaseTotals = { R: 0, Y: 0, B: 0 };
  for (const load of loads) totals[load.phase] += load.currentA;
  return totals;
}

function spreadPercent(totals: PhaseTotals): number {
  const values = [totals.R, totals.Y, totals.B];
  const max = Math.max(...values);
  const min = Math.min(...values);
  const mean = (totals.R + totals.Y + totals.B) / 3;
  if (mean <= 0) return 0;
  return ((max - min) / mean) * 100;
}

function riskFor(load: BalanceLoad, config: BalanceConfig): MoveRisk {
  if (load.currentA >= config.highLoadA) return "high";
  if (load.currentA >= config.mediumLoadA) return "medium";
  return "low";
}

function resolveLoad(
  swapper: SwapperLike,
  live: LiveLike | undefined,
  config: BalanceConfig,
  now: number
): { load: BalanceLoad } | { skipped: string } {
  if (swapper.status !== "active") {
    return { skipped: `Status is "${swapper.status}"` };
  }

  const livePhase = live?.current_phase;
  const phase = isPhase(livePhase) ? livePhase : swapper.currentPhase;
  if (!isPhase(phase)) {
    return { skipped: "No active phase assigned" };
  }

  if (!live) {
    return { skipped: "No live reading" };
  }

  const readingTime = Date.parse(live.timestamp);
  if (!Number.isFinite(readingTime)) {
    return { skipped: "Reading has no valid timestamp" };
  }
  if (now - readingTime > config.maxReadingAgeMs) {
    return { skipped: "Reading is stale (device offline?)" };
  }

  const phaseReading = live.phases?.[phase];
  const currentA = phaseReading?.current;
  if (typeof currentA !== "number" || !Number.isFinite(currentA)) {
    return { skipped: "No current reading for active phase" };
  }
  if (currentA < config.minLoadA) {
    return { skipped: `Load too small (${currentA.toFixed(2)} A)` };
  }

  const rawPf = phaseReading?.pf;
  const pf = typeof rawPf === "number" && rawPf > 0 && rawPf <= 1 ? rawPf : 1;

  const swappedAt = swapper.lastSwappedAt ? Date.parse(swapper.lastSwappedAt) : NaN;

  return {
    load: {
      swapperId: swapper._id,
      name: swapper.name,
      phase,
      currentA,
      pf,
      lastSwappedAt: Number.isFinite(swappedAt) ? swappedAt : null,
    },
  };
}

/**
 * Analyse the current swapper fleet and return the safest single-move
 * suggestions that reduce the estimated neutral current.
 *
 * @param recentMoves Optional local cooldown map: swapperId -> last apply epoch.
 *                    Used to suppress suggestions the backend has not yet
 *                    reflected in `lastSwappedAt`.
 */
export function analyzeBalance(
  swappers: SwapperLike[],
  liveData: Record<string, LiveLike>,
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG,
  recentMoves: Record<string, number> = {},
  now: number = Date.now()
): BalanceAnalysis {
  const loads: BalanceLoad[] = [];
  const skipped: BalanceSkipped[] = [];

  for (const swapper of swappers) {
    const result = resolveLoad(swapper, liveData[swapper.name], config, now);
    if ("load" in result) loads.push(result.load);
    else skipped.push({ swapperId: swapper._id, swapperName: swapper.name, reason: result.skipped });
  }

  const totals = sumPhaseTotals(loads);
  const totalLoadA = totals.R + totals.Y + totals.B;
  const neutralA = loadsNeutralCurrentA(loads);
  const hasEnoughData = loads.length > 0 && totalLoadA >= config.minLoadA;

  const base: BalanceAnalysis = {
    status: "insufficient-data",
    generatedAt: now,
    hasEnoughData,
    loads,
    totals,
    totalLoadA,
    neutralA,
    imbalancePct: spreadPercent(totals),
    maxPhaseA: Math.max(totals.R, totals.Y, totals.B),
    minPhaseA: Math.min(totals.R, totals.Y, totals.B),
    recommendations: [],
    skipped,
  };

  if (!hasEnoughData) return base;

  if (neutralA <= config.targetNeutralA) {
    return { ...base, status: "balanced" };
  }

  // Best target per swapper, so we never show two suggestions for one device.
  const bestPerSwapper = new Map<string, BalanceRecommendation>();

  for (const load of loads) {
    const lastMove = Math.max(load.lastSwappedAt ?? 0, recentMoves[load.swapperId] ?? 0);
    if (lastMove > 0 && now - lastMove < config.cooldownMs) {
      skipped.push({
        swapperId: load.swapperId,
        swapperName: load.name,
        reason: `Cooling down after a recent switch (${Math.ceil((config.cooldownMs - (now - lastMove)) / 1000)}s left)`,
      });
      continue;
    }

    for (const to of PHASES) {
      if (to === load.phase) continue;

      const projectedLoads = loads.map((item) =>
        item.swapperId === load.swapperId ? { ...item, phase: to } : item
      );
      const projectedTotals = sumPhaseTotals(projectedLoads);

      if (
        Number.isFinite(config.maxPhaseCurrentA) &&
        projectedTotals[to] > config.maxPhaseCurrentA
      ) {
        skipped.push({
          swapperId: load.swapperId,
          swapperName: load.name,
          reason: `Target phase ${to} would exceed the ${config.maxPhaseCurrentA} A ceiling`,
        });
        continue;
      }

      const projectedNeutralA = loadsNeutralCurrentA(projectedLoads);
      const improvementA = neutralA - projectedNeutralA;
      if (improvementA <= 0) continue;

      const improvementPct = neutralA > 0 ? (improvementA / neutralA) * 100 : 0;
      if (improvementA < config.minImprovementA || improvementPct < config.minImprovementPct) {
        continue;
      }

      const targetWasLightest = projectedTotals[to] === Math.min(
        projectedTotals.R,
        projectedTotals.Y,
        projectedTotals.B
      );

      const reasons = [
        `Moves ${load.currentA.toFixed(2)} A from ${load.phase} to ${to}.`,
        `Estimated neutral current drops ${neutralA.toFixed(2)} A → ${projectedNeutralA.toFixed(2)} A (${improvementPct.toFixed(0)}% lower).`,
      ];
      if (targetWasLightest) reasons.push(`${to} is the lightest phase after the move.`);
      if (load.pf < 0.95) reasons.push(`Load PF is ${load.pf.toFixed(2)}, included in the estimate.`);

      const risk = riskFor(load, config);
      if (risk === "high") {
        reasons.push(`High-current load (${load.currentA.toFixed(1)} A) — confirm feeder capacity before switching.`);
      }

      const recommendation: BalanceRecommendation = {
        id: `${load.swapperId}:${load.phase}:${to}`,
        swapperId: load.swapperId,
        swapperName: load.name,
        from: load.phase,
        to,
        loadCurrentA: load.currentA,
        loadPf: load.pf,
        currentTotals: totals,
        projectedTotals,
        currentNeutralA: neutralA,
        projectedNeutralA,
        improvementA,
        improvementPct,
        risk,
        reasons,
      };

      const existing = bestPerSwapper.get(load.swapperId);
      if (
        !existing ||
        recommendation.projectedNeutralA < existing.projectedNeutralA ||
        (recommendation.projectedNeutralA === existing.projectedNeutralA &&
          recommendation.improvementA > existing.improvementA)
      ) {
        bestPerSwapper.set(load.swapperId, recommendation);
      }
    }
  }

  const recommendations = Array.from(bestPerSwapper.values())
    .sort(
      (a, b) =>
        a.projectedNeutralA - b.projectedNeutralA ||
        b.improvementA - a.improvementA
    )
    .slice(0, config.maxRecommendations);

  return {
    ...base,
    status: recommendations.length > 0 ? "imbalance" : "no-safe-move",
    recommendations,
  };
}
