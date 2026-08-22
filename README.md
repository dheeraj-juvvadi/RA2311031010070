# RA2311031010070 Notification Application

A full stack campus notification console with a priority-aware backend, frontend logging proxy, retry handling, and an operational dark interface called Signal Desk.

## Product

- Displays all notifications and a weighted priority queue.
- Orders Placement, Result, and Event notifications by channel priority and timestamp.
- Supports channel, page, and batch filtering.
- Persists up to 1,000 reviewed notification IDs locally and tolerates corrupted browser storage.
- Shows loading skeletons, readable timeout/network failures, empty states, retry controls, and a route fallback.
- Uses responsive layout, keyboard-accessible controls, visible focus states, staggered motion, and reduced-motion behavior.

## Architecture

`notification_app_be` is an Express API. It validates queries and JSON, applies the origin allowlist, normalizes upstream failures as HTTP 502, and exposes `/api/logs` only for frontend-stack log entries.

`logging_middleware` is shared authentication and logging code. It coalesces concurrent authentication requests, caches token expiry, retries transient failures, enforces timeouts, truncates messages to 500 characters, and can send logs through the backend proxy so client secrets are not exposed in the browser.

`notification_app_fe` is a React and Vite application using React Router, Newsreader for display type, Sora for body text, and Fragment Mono for operational data.

The upstream notification service remains external. Its access credentials are read by the Node backend from environment variables and are not embedded in the frontend build.

## Local Development

Copy `.env.example` to `.env`, place it beside the backend package, and provide the evaluation-service credential values.

Install dependencies:

```bash
npm --prefix logging_middleware install
npm --prefix notification_app_be install
npm --prefix notification_app_fe install
```

Run the backend:

```bash
npm --prefix notification_app_be run dev
```

Run the frontend:

```bash
npm --prefix notification_app_fe run dev
```

The frontend defaults to `http://localhost:3000` and the backend to `http://localhost:5055`. In production, set `VITE_BACKEND_URL` to the absolute public backend URL before building.

## Tests and Build

```bash
npm --prefix logging_middleware test
npm --prefix notification_app_be test
npm --prefix notification_app_fe test
npm --prefix notification_app_fe run build
```

Current results:

- Logging middleware: 6 tests passing.
- Backend: 11 tests passing.
- Frontend: 8 tests passing.
- Production build: successful.

Coverage includes malformed JSON and query input, oversized bodies, invalid log stacks, CORS rejection, upstream recovery and persistent failure, empty or invalid payloads, stale request handling, reviewed-state persistence, corrupted local storage, retries, priority routing, and unknown routes.

## Deployment Plan

### Frontend on Vercel

1. Import the repository into Vercel.
2. Set Root Directory to `notification_app_fe`.
3. Set Build Command to `npm run build` and Output Directory to `dist`.
4. Set `VITE_BACKEND_URL` to the deployed backend URL before build.
5. Deploy. The included SPA rewrite sends non-file routes such as `/priority` to `index.html`.

Vercel serverless functions are not used for this Express backend because the service caches its upstream access token in process memory and performs long-running outbound requests with retries. A persistent Node host avoids repeated cold-start authentication and preserves the current runtime model without adding an external cache dependency.

### Backend on a Persistent Node Host

1. Deploy the repository to Railway, Render, Fly.io, or another always-on Node host.
2. Set Root Directory or start command context to `notification_app_be`.
3. Use `npm start`; the platform must supply `PORT`.
4. Set every variable documented in `.env.example`.
5. Set `ALLOWED_ORIGINS` to the exact Vercel frontend origin, with no trailing slash.
6. Configure the frontend `VITE_BACKEND_URL`, rebuild it, and verify `/health`, both notification routes, and a frontend log submission through the deployed origin.

No database is required by the current implementation. Notifications are fetched live from the configured service; reviewed status intentionally remains local to each browser.
