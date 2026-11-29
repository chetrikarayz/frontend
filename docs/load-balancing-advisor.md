# Load Balancing Advisor

The **Load Balancing Advisor** is a suggest-only assistant on the admin **Phase Swappers** page. It
estimates the neutral current from all connected swapper loads, ranks safe single-swapper moves, and
lets the operator execute one move with a single click.

It is deliberately **not** a full autopilot: the real hardware is connected to live current, so the
advisor never switches anything by itself. Every move requires an explicit operator click.

---

## Why not full automatic switching?

Full automatic balancing can issue rapid, repeated switching commands in response to noisy or
out-of-date telemetry. On real contactors and loads that causes:

- unnecessary wear on relays/contactors and the swapper mechanism,
- flicker and transient stress on connected equipment,
- oscillation (moving a load back and forth) when readings are noisy,
- unsafe moves based on stale data while a device is offline.

The advisor solves this by being **manual, ranked, thresholded, cooled down, and explainable**.

---

## Files

| File | Purpose |
| --- | --- |
| `app/lib/phase-balance.ts` | Pure balancing engine (no React, no network). |
| `app/components/LoadBalanceAdvisor.tsx` | Admin UI: metrics, ranked suggestions, one-click execute, notifications. |
| `app/lib/notifications.ts` | Browser notification helper (permission, service-worker display, fallback). |
| `public/sw.js` | Notification-only service worker (no caching, no fetch interception). |
| `scripts/phase-balance-sim.ts` | Runnable simulation of the engine with synthetic telemetry. |

The advisor is mounted at the top of `app/components/PhaseSwapperManager.tsx`.

---

## The neutral-current model

Each swapper reports the load on its active phase. The engine treats each load current as a phasor
on a balanced three-phase supply with phase voltages 120° apart:

```
I_R = I · e^(j0°)
I_Y = I · e^(-j120°)
I_B = I · e^(j120°)
```

The neutral current is the magnitude of the vector sum:

```
I_N = | I_R + I_Y + I_B |
```

When a reading includes a power factor, the current's lag angle (`acos(pf)`) is included. Otherwise
the load is treated as unity PF.

For scalar currents at unity PF this reduces to the closed form:

```
I_N = √( (I_R − 0.5·I_Y − 0.5·I_B)² + ( (√3/2)·(I_B − I_Y) )² )
```

This is an **estimate** from swapper telemetry. It is not a substitute for the transformer's own
neutral CT reading.

---

## How a suggestion is produced

For every eligible swapper `S` currently on phase `P`:

1. Try moving `S` to each of the other two phases.
2. Recompute the estimated neutral current for the resulting load set.
3. Keep only moves that **reduce** neutral current by at least
   `minImprovementA` (0.2 A) **and** `minImprovementPct` (5%).
4. Keep the best target per swapper (never two suggestions for one device).
5. Sort by lowest resulting neutral current, then by largest reduction.
6. Return the top `maxRecommendations` (default 3).

### Eligibility and safety guards

A swapper is included in the calculation only when:

- its `status` is `active`,
- it has an assigned phase (`R`, `Y`, or `B`),
- it has a live reading no older than `maxReadingAgeMs` (60 s),
- its active-phase current is at least `minLoadA` (0.1 A).

A swapper is **not suggested** when:

- it switched within `cooldownMs` (3 minutes) — either from `lastSwappedAt` or a locally recorded
  apply,
- the move would not clear the improvement thresholds,
- an optional per-phase current ceiling (`maxPhaseCurrentA`) would be exceeded.

If the estimated neutral is already at or below `targetNeutralA` (0.5 A), the advisor reports
**Balanced** and suggests nothing.

### Default configuration

```ts
{
  imbalanceThresholdA: 1.0,
  targetNeutralA: 0.5,
  minLoadA: 0.1,
  minImprovementA: 0.2,
  minImprovementPct: 5,
  cooldownMs: 3 * 60 * 1000,
  maxReadingAgeMs: 60 * 1000,
  maxPhaseCurrentA: Infinity,
  highLoadA: 15,
  mediumLoadA: 5,
  maxRecommendations: 3,
}
```

Tune these in `app/lib/phase-balance.ts` (`DEFAULT_BALANCE_CONFIG`). The per-phase ceiling is a good
one to set once feeder/transformer capacities are known.

---

## Executing a move

Clicking **Execute move** calls the existing backend endpoint used by the manual swap UI:

```
PUT /api/iot/phase-swappers/:id/swap
Body: { "phase": "R" | "Y" | "B" | "NONE" }
```

The advisor passes the swapper `_id` and the recommended target phase. On success it:

- records a local cooldown for that swapper,
- shows a success message in the panel,
- lets the existing 5-second swapper refresh pick up the new state.

The advisor never sends `NONE` and never moves a faulted, inactive, stale, or cooling-down swapper.

---

## Notifications

There are two layers:

1. **In-app**: the panel always shows the current estimate, status, and ranked suggestions.
2. **Browser notification**: click **Enable alerts** once to grant permission. When a new
   recommendation appears above the imbalance threshold, the advisor shows a notification. Clicking
   it focuses the admin panel (or opens `/admin/phase-swappers`).

Notifications are deduplicated per suggestion signature and rate-limited to one alert per 5 minutes
for the same move. The preference is stored in `localStorage` under `balanceAlertsEnabled`.

### Local vs. true push

The current implementation is a **local browser notification**: it is generated by the open admin app
and delivered by the browser, including when the tab is in the background. It does **not** arrive when
the browser/app is fully closed.

True background push requires backend work:

1. Register a push subscription in the browser (`PushManager.subscribe`) with a VAPID public key.
2. Send the subscription to the backend.
3. Run the advisor on the server against live telemetry.
4. Send Web Push messages from the backend with the VAPID private key.
5. Extend `public/sw.js` with a `push` event handler that calls `showNotification`.

The balancing engine is intentionally pure and dependency-free so it can be reused server-side for
that follow-up.

---

## Validating the logic

Run the simulation (no server or hardware required):

```bash
npm run sim:balance
# or: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/phase-balance-sim.ts
```

It prints the estimate, phase totals, spread, and ranked moves for three scenarios — heavy R-phase
load, balanced load, and a swapper in cooldown — and checks that the closed-form and phasor neutral
calculations agree at unity PF.

Expected highlights:

- heavy R-phase scenario recommends moving the smaller 12 A load first (58% neutral reduction),
- balanced scenario returns no recommendation,
- a swapper switched 30 seconds ago is excluded by the cooldown guard,
- the model check prints `OK`.
