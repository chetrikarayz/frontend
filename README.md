# Chetrika Rayz frontend

Next.js 16 (App Router, React 19, Tailwind 4) site with two parts. The design is a dark theme defined in `app/globals.css` (the slate and status colours are remapped for dark surfaces; R, Y, B phase colours are `phase-r`, `phase-y`, `phase-b`).

- **Public pages**: `/` (company site) and `/phase-swapper` (product page).
- **Admin portal** (Grid Console) under `/admin`: live DTMS/DPS telemetry, logs,
  phase-swapper control, daily swap schedules (Automation), guided bench tests with printable
  reports, device fleet and firmware/OTA management. It talks to the
  [backend](https://github.com/chetrika-rayz/backend) API.

Architecture notes: [docs/frontend-technical-architecture.md](docs/frontend-technical-architecture.md).

## Run locally

Requires Node.js 20+ and pnpm.

```bash
pnpm install
cp .env.example .env.local     # then set NEXT_PUBLIC_API_URL
pnpm dev                       # http://localhost:3000
```

Start the backend first. Sign in at `/admin/login` with an account created by the backend
(see its README).

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_API_URL` | Backend base URL, e.g. `https://api.example.com`. Inlined at **build** time, so set it before `pnpm build`. Defaults to `http://localhost:5000` in development. |

Set the backend's `FRONTEND_URL` to this site's origin so CORS allows it.

## Scripts

| Command | What it does |
|---|---|
| `pnpm dev` | Development server |
| `pnpm build` / `pnpm start` | Production build and server |
| `pnpm lint` | ESLint (Next core-web-vitals + TypeScript rules) |
| `pnpm typecheck` | `tsc --noEmit` |

## Code layout

```
app/
  lib/api.ts            API client: auth header, 401 handling, URL encoding, errors
  lib/hooks.ts          useSession, usePolling (no overlapping requests, abort on unmount)
  lib/devices.ts        shared device/phase types and colours
  components/AdminShell.tsx   sidebar, header and sign-in guard for every admin page
  components/DangerDialog.tsx danger-zone password → short-lived token
  components/*Manager.tsx     device, firmware, phase-swapper, automation and bench-test screens
  components/site/            public site nav, footer, waveform, contact form
  lib/benchPlans.ts     DTMS and DPS bench-test steps
  admin/*/page.tsx      admin routes
```

## Security notes

- The session token is kept in `localStorage`. Admin routes are guarded in the browser only;
  the backend checks the token and role on every request. The role shown in the UI is read
  from the token, not from a separate editable value.
- Danger-zone actions (mock data, energy reset, data wipe) ask for the danger-zone password,
  which the backend exchanges for a 5-minute token required by the action itself.
- Moving the session to an httpOnly cookie would remove the token from JavaScript entirely.
  That needs backend cookie support and the frontend and API on the same site; it is not done yet.
