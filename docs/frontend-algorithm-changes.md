# Frontend Changes — AI Phase Balancer Integration

> **Last updated:** 2026-10-01

---

## Overview

This document describes all frontend changes made to integrate the Phase-Balancing Algorithm into the Chetrika Rayz DTMS admin dashboard.

---

## Files Changed

### New Files

| File | Size | Description |
|------|------|-------------|
| `app/components/AlgorithmPanel.tsx` | ~810 lines | Self-contained React component for the algorithm UI |

### Modified Files

| File | Change |
|------|--------|
| `app/admin/dashboard/page.tsx` | Added `AlgorithmPanel` import (line 7) and rendered it between phase cards and charts (line 571) |

---

## What the AlgorithmPanel Shows

### Section 1: Pending Swap Recommendation Banner
- **When visible:** Only when `PENDING` swap events exist
- Orange gradient card with animated pulse bar
- Swapper name with phase badges (R=red, Y=amber, B=blue)
- Expected improvement percentage
- Trigger stats: mean neutral, threshold, unbalance factor, data points
- **Execute Swap** button → confirmation modal → sends hardware command
- **Dismiss** button → marks recommendation as dismissed

### Section 2: Algorithm Status Card (left column)
- Current state badge: `MONITORING` (green) / `SWAP PENDING` (orange) / `EVALUATING` (blue)
- Transformer being monitored, analysis interval, neutral threshold, total events
- Engine status (ON/OFF), email status, window size

### Section 3: Performance Summary Card (right column)
- Animated SVG score ring (0–100) with average evaluation score
- Total swaps executed, evaluations completed
- Best and worst individual swap scores
- Empty state with brain icon when no events exist

### Section 4: Recent Swap Events Table
- Last 10 events as expandable rows
- Collapsed: time, swapper, phase move, status badge, score ring + verdict
- Expanded: full trigger data (mean neutral, CV, threshold, unbalance, phase currents), post-evaluation details

---

## API Endpoints Used

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/api/algorithm/recommendations/pending` | GET | Pending swap recommendations |
| `/api/algorithm/recommendations?limit=10` | GET | Recent swap event history |
| `/api/algorithm/stats` | GET | Aggregate stats |
| `/api/algorithm/config` | GET | Algorithm config |
| `/api/algorithm/recommendations/:id/execute` | POST | Execute a swap |
| `/api/algorithm/recommendations/:id/dismiss` | POST | Dismiss a swap |

---

## Design Notes

- Matches existing theme: white cards, `border-border`, `rounded-xl`, `shadow-sm`, slate grays, orange primary
- Same icon library (`lucide-react`), same font sizing patterns
- Collapsible panel to keep dashboard clean
- Auto-polls every 15 seconds
- Falls back to a "Connecting..." card if backend API is not reachable
- Hides completely if algorithm is disabled (`algorithmEnabled: false`)
- Zero new dependencies required
- Zero breaking changes to existing code
