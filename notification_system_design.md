# Notification System Design

## Stage 1

- Priority order is `Placement > Result > Event`.
- For the top `n` inbox, the backend keeps a small sorted list and inserts each new notification into the right position.
- With `n = 10`, this stays simple and fast: `O(total_notifications * n)`.
- If traffic grows, the same ranking rule can move to a min-heap of size `n`.

## Stage 2

- `logging_middleware` is the reusable logger package.
- `notification_app_be` authenticates with the test server, fetches notifications, computes priority order, and forwards frontend logs.
- `notification_app_fe` is a small React app with two pages: all notifications and priority inbox.
- Viewed notifications are stored in browser `localStorage`, so refreshed items can still be shown as viewed.

## Logging

- Backend logs go directly to the test server.
- Frontend uses the same logger package in proxy mode, so secrets are not exposed in the browser bundle.
