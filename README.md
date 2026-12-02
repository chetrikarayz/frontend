# Chetrika Rayz — Frontend

The web frontend for **Chetrika Rayz**, an engineering firm building intelligent, indigenous
hardware and software for the power and utility sector. 

This app serves two purposes:

1. **Public marketing site** — presents the company's solutions (automated phase swapping,
   DTMS telemetry, smart grid security, software development, infrastructure management) and a
   dedicated product page for the phase swapper.
2. **Admin operations portal** — a secure, token-gated dashboard for utility operators to monitor
   live three-phase electrical telemetry, manage field devices and firmware, control phase
   swappers, and inspect/export historical logs. It includes a **suggest-only Load Balancing
   Advisor** that recommends one-at-a-time phase moves to minimise neutral current, with browser
   notifications and one-click execution. DTMS grid monitors and DPS phase swappers are handled as
   distinct hardware types, with DPS→DTMS mapping and type-scoped auto-OTA firmware.

It is a [Next.js](https://nextjs.org) App Router application written in TypeScript, and it talks
to a separate backend API (default: `http://localhost:5000`) over JSON with Bearer-token auth.

---

## Tech stack

| Concern | Choice |
| --- | --- |
| Framework | Next.js 16 (App Router) |
| Language | TypeScript / React 19 |
| Styling | Tailwind CSS v4 (via `@tailwindcss/postcss`) |
| Charts | Recharts |
| Animation | Framer Motion (public pages) |
| Icons | Lucide React |
| Package manager | pnpm (see `pnpm-lock.yaml`) |

---

## Getting started

### 1. Install dependencies

```bash
pnpm install
```

### 2. Configure the API URL (optional)

The backend base URL defaults to `http://localhost:5000`. To point at another backend, create a
`.env.local` file in the project root:

```bash
NEXT_PUBLIC_API_URL=http://localhost:5000
```

### 3. Run the dev server

```bash
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000).

### Build & run for production

```bash
pnpm build
pnpm start
```

### Lint

```bash
pnpm lint
```

---

## Routes

### Public

| Route | Description |
| --- | --- |
| `/` | Marketing landing page: hero, solutions, phase-swapper CTA, core technology, contact form |
| `/phase-swapper` | Dedicated animated product page explaining automated phase-swapping technology |

### Admin (requires login)

| Route | Description |
| --- | --- |
| `/admin` (`/admin/landing`) | Redirects to the dashboard if a token exists, otherwise to login |
| `/admin/login` | Username/password login; stores JWT + role in `localStorage` |
| `/admin/dashboard` | Live three-phase power/neutral-current cards + history charts, device picker, time-window navigation, CSV export, mock/energy controls |
| `/admin/devices` | Device fleet with DTMS/DPS types and mapping, DTMS pre-registration, counts, remote command panel |
| `/admin/firmware` | Hardware-typed firmware versions, per-type auto-OTA targets, upload/delete, OTA event history |
| `/admin/phase-swappers` | Load Balancing Advisor, register DPS with DTMS mapping, swap phase, set switch delay, clear faults, delete records |
| `/admin/logs` | Historical telemetry tables, filtering, CSV export |

Admin pages guard themselves on mount: if `adminToken` is missing from `localStorage`, the user is
redirected to `/admin/login`.

---

## Project structure

```text
frontend/
├── app/
│   ├── admin/
│   │   ├── dashboard/page.tsx        # live telemetry dashboard
│   │   ├── devices/page.tsx          # device management page
│   │   ├── firmware/page.tsx         # firmware/OTA page
│   │   ├── landing/page.tsx          # admin redirect entry
│   │   ├── login/page.tsx            # admin login
│   │   ├── logs/page.tsx             # telemetry logs + export
│   │   └── phase-swappers/page.tsx   # phase swapper management page
│   ├── components/
│   │   ├── DeviceManager.tsx         # device list + remote commands
│   │   ├── FirmwareManager.tsx       # firmware upload/list/delete + OTA events
│   │   ├── LoadBalanceAdvisor.tsx    # neutral-current advisor + one-click moves
│   │   ├── PhaseSwapperManager.tsx   # phase swapper lifecycle controls
│   │   └── Services.tsx              # reusable service cards
│   ├── lib/
│   │   ├── device-types.ts           # DTMS/DPS type normalisation
│   │   ├── notifications.ts          # browser notification helpers
│   │   ├── phase-balance.ts          # pure balancing engine
│   │   └── telemetry.ts              # normalises nested and DTMS log payloads
│   ├── phase-swapper/page.tsx        # public product page
│   ├── globals.css                   # Tailwind import + design tokens
│   ├── layout.tsx                    # root layout, fonts, metadata
│   └── page.tsx                      # public landing page
├── docs/
│   ├── frontend-technical-architecture.md
│   ├── hardware-types-and-firmware.md # DTMS/DPS model, mapping, auto-OTA contract
│   └── load-balancing-advisor.md     # algorithm, safety rules, notifications
├── scripts/
│   └── phase-balance-sim.ts          # runnable advisor simulation
├── public/                           # static assets + notification service worker (sw.js)
├── next.config.ts
├── postcss.config.mjs
├── eslint.config.mjs
├── tsconfig.json
├── pnpm-workspace.yaml
└── README.md
```

---

## Backend API integration

All requests are made client-side against `${NEXT_PUBLIC_API_URL}` and authenticated with
`Authorization: Bearer <adminToken>` where required.

### Auth

- `POST /api/auth/login`
- `POST /api/auth/verify-danger` (dangerous-action confirmation)

### Dashboard / telemetry

- `GET /api/iot/active-devices`
- `GET /api/iot/latest?device_id=...`
- `GET /api/iot/history?device_id=...&from=...&to=...`
- `GET /api/iot/esp-status?device_id=...`
- `GET /api/iot/export-csv?device_id=...`
- `POST /api/iot/reset-csv`
- `POST /api/iot/reset-energy`
- `POST /api/iot/mock-toggle`
- `GET /api/iot/logs`, `GET /api/iot/stats`

### Devices

- `GET /api/iot/devices`
- `POST /api/iot/devices` — optional DTMS pre-registration; devices also auto-register on their
  first heartbeat/telemetry packet
- `POST /api/iot/devices/:deviceId/command` — commands: `restart`, `ota`, `reset_energy`,
  `sync_time`, `clear_logs`

### Firmware

- `GET /api/iot/firmware/versions`
- `POST /api/iot/firmware/upload` — binary sent Base64-encoded with `deviceType: "DTMS" | "DPS"`
- `DELETE /api/iot/firmware/:version?deviceType=DTMS|DPS`
- `GET /api/iot/firmware/ota-events`

### Phase swappers

- `GET|POST /api/iot/phase-swappers` — POST accepts `dtmsId` to map the DPS to its DTMS grid monitor
- `PUT /api/iot/phase-swappers/:id/swap`
- `PUT /api/iot/phase-swappers/:id/switch-delay`
- `POST /api/iot/phase-swappers/:id/clear-fault`
- `DELETE /api/iot/phase-swappers/:id`

---

## Hardware types, mapping, and auto-OTA

The admin panel distinguishes two hardware families:

- **DTMS** — a distribution-transformer monitor that reports all three phases and neutral current.
  New DTMS units auto-register on their first heartbeat/telemetry packet; the Devices page also
  offers optional pre-registration so a unit can be mapped before it comes online.
- **DPS** — a digital phase swapper that reports only the phase it is currently connected to. Each
  DPS is mapped to one DTMS during registration (Phase Swappers → Register New Phase Swapper), and
  the mapping is shown on both the swapper card and the Devices table.

The dashboard normalises both the nested `phases` payload and the flat DTMS telemetry-log payload
(`v1(V)`, `i1(A)`, …, `i_n(A)`). If `/api/iot/latest` does not expose usable phases, it falls back to
the newest `/api/iot/logs` row, so a DTMS that is writing logs becomes visible without changing the
log schema.

Firmware uploads are hardware-typed. The panel computes the highest version **per type** and marks it
as that type's auto-OTA target; devices on an older version of their own type update automatically.
Older records without a type appear as **Unspecified** rather than being guessed.

The expected backend fields, sample payloads, and migration checklist are in
[`docs/hardware-types-and-firmware.md`](docs/hardware-types-and-firmware.md).

---

## Load Balancing Advisor

The top of `/admin/phase-swappers` hosts a suggest-only balancing advisor. It was added because
**full automatic switching is unsafe for hardware wired to live current**: it can flap contactors and
issue moves based on noisy or stale readings.

What it does:

- builds an estimated neutral current from every eligible swapper load using a 120° phasor sum
  (power factor included when reported),
- ranks safe **single-swapper** moves by the resulting neutral current,
- shows the current/AFTER estimate, percentage reduction, resulting per-phase totals, and the reason
  for each suggestion,
- lets the operator execute a move with **one click** (calls the existing swap endpoint),
- sends a browser notification when a new suggestion appears (after clicking **Enable alerts**),
- enforces safety guards: active status only, fresh readings only, 3-minute cooldown per swapper,
  minimum improvement thresholds, and never moves a faulted/offline device.

It never switches hardware on its own.

```bash
# Validate the balancing maths with synthetic telemetry (no server/hardware needed)
npm run sim:balance
```

Full details: [`docs/load-balancing-advisor.md`](docs/load-balancing-advisor.md).

> Notifications are local browser notifications. They work while the admin panel is running,
> including in a background tab. Delivery with the browser fully closed would require backend Web
> Push (VAPID keys + a `push` handler in `public/sw.js`); the pure engine is ready to be reused
> server-side for that.

---

## Design notes

- **Design tokens** live in `app/globals.css` as CSS variables (primary brand orange `#ea580c`,
  slate surfaces, bordered cards, rounded corners) and are exposed to Tailwind through `@theme`.
- **State model**: plain local React state (`useState`/`useEffect`) with periodic polling (for
  example, the device list refreshes roughly every 10 seconds). There is no global state library;
  the UI rehydrates from the backend after refreshes.
- **Auth** is intentionally client-side: the JWT and role are kept in `localStorage`, and the
  backend remains the source of truth for authorization and device-level permissions.
- **Responsiveness**: public pages are mobile-first with responsive grids, and admin pages use a
  collapsible sidebar layout.

---

## Documentation

A deeper walkthrough of the architecture, data flow, and per-screen behavior is available in
[`docs/frontend-technical-architecture.md`](docs/frontend-technical-architecture.md). The balancing
algorithm, safety guards, and notification design are documented in
[`docs/load-balancing-advisor.md`](docs/load-balancing-advisor.md). The DTMS/DPS model, DPS→DTMS
mapping, telemetry normalisation, and type-scoped auto-OTA contract are documented in
[`docs/hardware-types-and-firmware.md`](docs/hardware-types-and-firmware.md).

---

## Notes

- The landing-page contact form is currently a static UI form (no submit handler wired to a backend).
- `Services.tsx` is a reusable marketing component; the live landing page builds its solution
  cards directly in `app/page.tsx`.
