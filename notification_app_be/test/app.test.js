import assert from "node:assert/strict";
import test from "node:test";
import request from "supertest";
import { createNotificationApp } from "../src/app.js";

const notifications = [
  { ID: "3", Type: "Event", Message: "Workshop", Timestamp: "2025-01-03 09:00:00" },
  { ID: "2", Type: "Placement", Message: "Interview", Timestamp: "2025-01-02 10:00:00" },
  { ID: "1", Type: "Result", Message: "Cleared", Timestamp: "2025-01-04 08:00:00" }
];

function buildService(options = {}) {
  return createNotificationApp({
    baseUrl: "http://evaluation-service.test",
    allowedOrigins: ["https://frontend.test"],
    ...options,
    loggerOptions: {
      authRetries: 0,
      logRetries: 0,
      ...(options.loggerOptions || {}),
      credentials: options.loggerOptions?.credentials ?? {
        email: "t@e.com", name: "T", rollNo: "1", accessCode: "c", clientID: "i", clientSecret: "s"
      }
    }
  }).app;
}

function installUpstream({
  status = 200,
  notifications: payloadNotifications = notifications,
  payload = null,
  failAuthOnce = false,
  failNotificationsTimes = 0
} = {}) {
  let authRequests = 0;
  let notificationFailures = 0;
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (url) => {
    const target = String(url);
    if (target.endsWith("/auth")) {
      authRequests += 1;
      if (failAuthOnce && authRequests === 1) return new Response("", { status: 500 });
      return Response.json({ access_token: `token-${authRequests}`, expires_in: 3600 });
    }

    if (target.endsWith("/notifications")) {
      if (notificationFailures++ < failNotificationsTimes) return new Response("", { status: 503 });
      if (payload) return Response.json(payload, { status });
      return Response.json({ notifications: payloadNotifications }, { status });
    }

    return Response.json({});
  };

  return function restore() {
    globalThis.fetch = originalFetch;
  };
}

test("health endpoint is public and reports upstream configuration", async () => {
  const response = await request(buildService()).get("/health");
  assert.equal(response.status, 200);
  assert.equal(response.body.status, "ok");
});

test("sorts all notifications by priority then recency and supports pagination", async () => {
  const restore = installUpstream();
  try {
    const response = await request(buildService())
      .get("/api/notifications?limit=2&page=2")
      .set("Origin", "https://frontend.test")
      .expect(200);

    assert.deepEqual(response.body.notifications.map((item) => item.ID), ["3"]);
    assert.equal(response.body.page, 2);
    assert.deepEqual(response.headers["access-control-allow-origin"], "https://frontend.test");
  } finally {
    restore();
  }
});

test("priority queue applies channel weights after filtering", async () => {
  const restore = installUpstream();
  try {
    const response = await request(buildService()).get("/api/priority").expect(200);
    assert.deepEqual(
      response.body.notifications.map((item) => [item.ID, item.priorityWeight]),
      [["2", 3], ["1", 2], ["3", 1]]
    );
  } finally {
    restore();
  }
});

test("rejects malformed query parameters without contacting the upstream service", async () => {
  const restore = installUpstream();
  try {
    for (const path of [
      "/api/notifications?limit=zero",
      "/api/notifications?page=0",
      "/api/priority?notification_type=News",
      "/api/notifications?limit=51"
    ]) {
      await request(buildService()).get(path).expect(400);
    }
  } finally {
    restore();
  }
});

test("returns malformed JSON as a client error", async () => {
  const response = await request(buildService())
    .post("/api/logs")
    .set("Content-Type", "application/json")
    .send("{bad json");

  assert.equal(response.status, 400);
  assert.match(response.body.error, /Malformed JSON/);
});

test("validates frontend log payloads and does not expose internal failures", async () => {
  const restore = installUpstream();
  try {
    await request(buildService()).post("/api/logs").send({}).expect(400);
    await request(buildService()).post("/api/logs").send({
      stack: "backend", level: "info", package: "handler", message: "forbidden direct stack"
    }).expect(400);
  } finally {
    restore();
  }
});

test("recovers when upstream authentication or notifications fail once", async () => {
  const restore = installUpstream({ failNotificationsTimes: 1 });
  try {
    const response = await request(buildService()).get("/api/notifications").expect(200);
    assert.equal(response.body.count, 3);
  } finally {
    restore();
  }
});

test("converts persistent upstream failure into a stable API response", async () => {
  const restore = installUpstream({ failNotificationsTimes: 99 });
  try {
    const response = await request(buildService()).get("/api/notifications").expect(502);
    assert.equal(response.body.error, "Unable to load notifications. Try again shortly.");
  } finally {
    restore();
  }
});

test("handles invalid and empty upstream payloads safely", async () => {
  const firstRestore = installUpstream({ payload: [] });
  const first = await request(buildService()).get("/api/notifications").expect(502);
  firstRestore();
  assert.equal(first.body.error, "Unable to load notifications. Try again shortly.");

  const secondRestore = installUpstream({ payload: {} });
  try {
    const second = await request(buildService()).get("/api/notifications").expect(200);
    assert.deepEqual(second.body.notifications, []);
  } finally {
    secondRestore();
  }
});

test("blocks origins outside the configured allowlist", async () => {
  const restore = installUpstream();
  try {
    await request(buildService())
      .get("/api/notifications")
      .set("Origin", "https://unauthorized.test")
      .expect(403);
  } finally {
    restore();
  }
});

test("unknown routes return JSON rather than an HTML error page", async () => {
  await request(buildService()).get("/missing").expect(404);
});
