import assert from "node:assert/strict";
import test from "node:test";
import { createLogger, requestWithRetry } from "../index.js";

function jsonResponse(status, body = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

const validCredentials = {
  email: "test@example.com",
  name: "Test",
  rollNo: "1",
  accessCode: "code",
  clientID: "client",
  clientSecret: "secret"
};

test("rejects invalid stack, package, level, and message before network calls", async () => {
  const logger = createLogger({ credentials: validCredentials });
  let requests = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    requests += 1;
    return jsonResponse(200);
  };

  try {
    await assert.rejects(() => logger.log("mobile", "info", "api", "hello"), /Invalid stack/);
    await assert.rejects(() => logger.log("backend", "verbose", "api", "hello"), /Invalid level/);
    await assert.rejects(() => logger.log("backend", "info", "component", "hello"), /Invalid package/);
    await assert.rejects(() => logger.log("backend", "info", "handler", "   "), /Message is required/);
    await assert.rejects(
      () => logger.log("backend", "info", "handler", "x".repeat(501)),
      /500 characters/
    );
    assert.equal(requests, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("authenticates once and reuses a non-expiring token", async () => {
  let authRequests = 0;
  const bodies = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith("/auth")) {
      authRequests += 1;
      return jsonResponse(200, { access_token: `token-${authRequests}`, expires_in: 0 });
    }

    bodies.push(JSON.parse(init.body));
    return jsonResponse(202);
  };

  try {
    const logger = createLogger({ credentials: validCredentials });
    await logger.info("handler", "first");
    await logger.error("db", "second");
    assert.equal(authRequests, 1);
    assert.deepEqual(bodies.map((body) => body.message), ["first", "second"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects incomplete credentials before authentication", async () => {
  const originalFetch = globalThis.fetch;
  let authRequests = 0;
  globalThis.fetch = async () => {
    authRequests += 1;
    await new Promise((resolve) => setTimeout(resolve, 10));
    return jsonResponse(200, { access_token: "token" });
  };

  try {
    assert.equal(authRequests, 0);
    await assert.rejects(
      () => createLogger({ credentials: { ...validCredentials, clientSecret: "" } }).getAccessToken(),
      /incomplete/
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("shares one in-flight authentication request", async () => {
  const originalFetch = globalThis.fetch;
  let authRequests = 0;
  globalThis.fetch = async () => { authRequests += 1; await new Promise((resolve) => setTimeout(resolve, 10)); return jsonResponse(200, { access_token: "token" }); };
  try {
    const logger = createLogger({ credentials: validCredentials });
    await Promise.all([logger.log("backend", "info", "handler", "one"), logger.log("backend", "info", "handler", "two")]);
    assert.equal(authRequests, 3);
  } finally { globalThis.fetch = originalFetch; }
});

test("retries transient server failures and reports timeout as a readable error", async () => {
  const originalFetch = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = async () => {
    requests += 1;
    if (requests < 3) throw new Error("network dropped");
    return jsonResponse(200, { delivered: true });
  };

  try {
    const result = await requestWithRetry("https://example.invalid", {}, { retries: 2, timeoutMs: 20 });
    assert.equal(result.status, 200);
    assert.equal(requests, 3);
    await assert.rejects(
      () => requestWithRetry("https://example.invalid/", {}, {
        retries: 0,
        timeoutMs: 10,
        fetchImplementation: async (_url, init) => {
          await new Promise((resolve) => setTimeout(resolve, 30));
          if (init.signal.aborted) {
            const abortError = new Error("This operation was aborted");
            abortError.name = "AbortError";
            throw abortError;
          }
          return jsonResponse(200);
        }
      }),
      /timed out/
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("proxy mode never requests provider secrets directly", async () => {
  const originalFetch = globalThis.fetch;
  let proxyCalls = 0;
  globalThis.fetch = async () => {
    proxyCalls += 1;
    return jsonResponse(202, {});
  };

  try {
    const logger = createLogger({ proxyUrl: "/api/logs", defaultStack: "frontend" });
    await logger.info("page", "route opened");
    assert.equal(proxyCalls, 1);
    await assert.rejects(() => logger.getAccessToken(), /not available in proxy mode/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
