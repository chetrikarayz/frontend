/**
 * Standalone simulation for the phase-balancing advisor.
 *
 * Run with:  node scripts/phase-balance-sim.ts
 *
 * This script does not touch the network or any hardware. It feeds synthetic
 * swapper telemetry into the same pure engine used by the admin panel and
 * prints the ranked recommendations so the maths can be sanity-checked.
 */

import {
  analyzeBalance,
  loadsNeutralCurrentA,
  neutralCurrentA,
  type LiveLike,
  type SwapperLike,
} from "../app/lib/phase-balance.ts";

const NOW = Date.parse("2026-11-29T10:00:00.000Z");

function reading(currents: Record<"R" | "Y" | "B", number>, pf = 0.98): LiveLike {
  return {
    timestamp: new Date(NOW - 5_000).toISOString(),
    current_phase: undefined,
    phases: {
      R: { current: currents.R, pf },
      Y: { current: currents.Y, pf },
      B: { current: currents.B, pf },
    },
  };
}

function swapper(
  id: string,
  name: string,
  phase: "R" | "Y" | "B",
  lastSwappedAt: string | null = null
): SwapperLike {
  return { _id: id, name, currentPhase: phase, status: "active", lastSwappedAt };
}

function scenario(title: string, swappers: SwapperLike[], live: Record<string, LiveLike>) {
  const analysis = analyzeBalance(swappers, live, undefined, {}, NOW);
  console.log(`\n=== ${title} ===`);
  console.log(
    `status=${analysis.status}  neutral=${analysis.neutralA.toFixed(2)}A  ` +
      `R/Y/B=${analysis.totals.R.toFixed(1)}/${analysis.totals.Y.toFixed(1)}/${analysis.totals.B.toFixed(1)}A  ` +
      `spread=${analysis.imbalancePct.toFixed(0)}%`
  );

  if (analysis.recommendations.length === 0) {
    console.log("  (no recommendation)");
    analysis.skipped.forEach((s) => console.log(`  skipped ${s.swapperName}: ${s.reason}`));
    return;
  }

  for (const [index, rec] of analysis.recommendations.entries()) {
    console.log(
      `  #${index + 1} ${rec.swapperName}: ${rec.from} -> ${rec.to}  ` +
        `(${rec.loadCurrentA.toFixed(2)}A load, ${rec.risk} risk)  ` +
        `neutral ${rec.currentNeutralA.toFixed(2)}A -> ${rec.projectedNeutralA.toFixed(2)}A  ` +
        `(${rec.improvementPct.toFixed(0)}% lower)`
    );
  }
}

// Each swapper reports its own single-phase load; the engine aggregates them.
const heavyR: SwapperLike[] = [
  swapper("a", "SW-A", "R"),
  swapper("b", "SW-B", "R"),
  swapper("c", "SW-C", "Y"),
  swapper("d", "SW-D", "B"),
];

scenario("Heavily loaded R phase", heavyR, {
  "SW-A": { ...reading({ R: 20, Y: 0, B: 0 }, 0.98), current_phase: "R" },
  "SW-B": { ...reading({ R: 12, Y: 0, B: 0 }, 0.95), current_phase: "R" },
  "SW-C": { ...reading({ R: 0, Y: 4, B: 0 }, 0.92), current_phase: "Y" },
  "SW-D": { ...reading({ R: 0, Y: 0, B: 5 }, 0.9), current_phase: "B" },
});

scenario("Already balanced", heavyR, {
  "SW-A": { ...reading({ R: 10, Y: 0, B: 0 }), current_phase: "R" },
  "SW-B": { ...reading({ R: 0, Y: 10, B: 0 }), current_phase: "Y" },
  "SW-C": { ...reading({ R: 0, Y: 0, B: 10 }), current_phase: "B" },
  "SW-D": { ...reading({ R: 0, Y: 0, B: 0 }), current_phase: "B" },
});

// A swapper moved 30 seconds ago must be excluded by the cooldown guard.
scenario("Cooldown after a recent switch", [
  swapper("a", "SW-A", "R", new Date(NOW - 30_000).toISOString()),
  swapper("b", "SW-B", "R"),
  swapper("c", "SW-C", "Y"),
  swapper("d", "SW-D", "B"),
], {
  "SW-A": { ...reading({ R: 20, Y: 0, B: 0 }), current_phase: "R" },
  "SW-B": { ...reading({ R: 12, Y: 0, B: 0 }), current_phase: "R" },
  "SW-C": { ...reading({ R: 0, Y: 4, B: 0 }), current_phase: "Y" },
  "SW-D": { ...reading({ R: 0, Y: 0, B: 5 }), current_phase: "B" },
});

// Closed-form and phasor paths must agree at unity PF.
const closedForm = neutralCurrentA({ R: 20, Y: 4, B: 5 });
const phasor = loadsNeutralCurrentA([
  { swapperId: "1", name: "a", phase: "R", currentA: 20, pf: 1, lastSwappedAt: null },
  { swapperId: "2", name: "b", phase: "Y", currentA: 4, pf: 1, lastSwappedAt: null },
  { swapperId: "3", name: "c", phase: "B", currentA: 5, pf: 1, lastSwappedAt: null },
]);
console.log(
  `\nModel check: closed-form=${closedForm.toFixed(4)}A  phasor=${phasor.toFixed(4)}A  ` +
    `${Math.abs(closedForm - phasor) < 1e-9 ? "OK" : "MISMATCH"}`
);
