import cors from "cors";
import express from "express";
import { createLogger, requestWithRetry } from "../../logging_middleware/index.js";

const priorityWeights = { Placement: 3, Result: 2, Event: 1 };
const allowedTypes = Object.keys(priorityWeights);

function createNotificationApp(options = {}) {
  const baseUrl = options.baseUrl || "http://20.207.122.201/evaluation-service";
  const logger = createLogger({
    ...options.loggerOptions,
    defaultStack: "backend",
    authUrl: `${baseUrl}/auth`,
    logUrl: `${baseUrl}/logs`
  });
  const app = express();
  const allowedOrigins = options.allowedOrigins || [
    "http://localhost:3000",
    "http://127.0.0.1:3000"
  ];

  app.disable("x-powered-by");
  app.use(cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }

      callback(new Error("Origin is not allowed"));
    },
    methods: ["GET", "POST", "OPTIONS"],
    maxAge: 600
  }));
  app.use((error, _request, response, next) => {
    if (error.message === "Origin is not allowed") {
      response.status(403).json({ error: "Origin is not allowed" });
      return;
    }

    next(error);
  });
  app.use(express.json({ limit: "16kb" }));
  app.use((error, _request, response, _next) => {
    response.status(error.type === "entity.parse.failed" ? 400 : 413).json({
      error: error.type === "entity.parse.failed" ? "Malformed JSON body" : "Request body too large"
    });
  });

  function notificationTime(item) {
    const timestamp = Date.parse(String(item?.Timestamp ?? "").replace(" ", "T"));
    return Number.isFinite(timestamp) ? timestamp : Number.NEGATIVE_INFINITY;
  }

  function sortNotifications(list) {
    return [...list].sort((first, second) => {
      const weightDifference = (priorityWeights[second.Type] || 0) - (priorityWeights[first.Type] || 0);
      return weightDifference !== 0
        ? weightDifference
        : notificationTime(second) - notificationTime(first);
    });
  }

  function parseInteger(value, fallback, minimum, maximum) {
    if (Array.isArray(value)) return Number.NaN;
    const parsed = value === "" || value === undefined || value === null ? fallback : Number(value);
    if (Number.isSafeInteger(parsed) && (parsed < minimum || parsed > maximum)) {
      return Number.NaN;
    }

    return Number.isSafeInteger(parsed) ? parsed : Number.NaN;
  }

  function parseQuery(request) {
    const rawType = Array.isArray(request.query.notification_type)
      ? request.query.notification_type.at(-1)
      : request.query.notification_type;
    const type = !rawType || rawType === "All" ? "" : rawType;

    if (type && !allowedTypes.includes(type)) {
      return { error: "notification_type must be Event, Result, or Placement" };
    }

    const limit = parseInteger(request.query.limit, 10, 1, 50);
    if (Number.isNaN(limit)) {
      return { error: "limit must be an integer from 1 through 50" };
    }

    const page = parseInteger(request.query.page, 1, 1, 10000);
    if (Number.isNaN(page)) {
      return { error: "page must be an integer of at least 1" };
    }

    return { type, limit, page };
  }

  async function getBaseNotifications() {
    const token = await logger.getAccessToken();
    const response = await requestWithRetry(`${baseUrl}/notifications`, {
      headers: { Authorization: `Bearer ${token}` }
    });

    if (!response.ok) {
      throw new Error(`Notification service returned status ${response.status}`);
    }

    const payload = await response.json().catch(() => ({}));
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new Error("Notification service returned an invalid payload");
    }

    return Array.isArray(payload.notifications) ? payload.notifications : [];
  }

  async function writeLog(level, packageName, message) {
    try {
      await logger.log("backend", level, packageName, message);
    } catch {
    }
  }

  app.get("/health", (_request, response) => {
    response.json({
      status: "ok",
      upstreamConfigured: Boolean(process.env.TEST_SERVER_CLIENT_ID && process.env.TEST_SERVER_CLIENT_SECRET)
    });
  });

  app.get("/api/notifications", async (request, response) => {
    try {
      const query = parseQuery(request);
      if (query.error) {
        response.status(400).json({ error: query.error });
        return;
      }

      await writeLog("info", "route", "all notifications requested");
      const source = await getBaseNotifications();
      const filtered = query.type ? source.filter((item) => item?.Type === query.type) : [...source];
      const notifications = sortNotifications(filtered)
        .slice((query.page - 1) * query.limit, query.page * query.limit);

      response.json({
        count: notifications.length,
        page: query.page,
        limit: query.limit,
        notifications
      });
    } catch (error) {
      await writeLog("error", "handler", error.message.slice(0, 500));
      response.status(502).json({ error: "Unable to load notifications. Try again shortly." });
    }
  });

  app.get("/api/priority", async (request, response) => {
    try {
      const query = parseQuery(request);
      if (query.error) {
        response.status(400).json({ error: query.error });
        return;
      }

      await writeLog("info", "route", "priority inbox requested");
      const source = await getBaseNotifications();
      const filtered = query.type ? source.filter((item) => item?.Type === query.type) : [...source];
      const notifications = sortNotifications(filtered)
        .slice(0, query.limit)
        .map((item) => ({ ...item, priorityWeight: priorityWeights[item?.Type] || 0 }));

      response.json({
        count: notifications.length,
        limit: query.limit,
        notifications
      });
    } catch (error) {
      await writeLog("error", "handler", error.message.slice(0, 500));
      response.status(502).json({ error: "Unable to load priority inbox. Try again shortly." });
    }
  });

  app.post("/api/logs", async (request, response) => {
    const body = request.body || {};

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      response.status(400).json({ error: "Malformed log body" });
      return;
    }

    if (body.stack !== "frontend") {
      response.status(400).json({ error: "stack must be frontend" });
      return;
    }

    try {
      const result = await logger.log(body.stack, body.level, body.package, body.message);
      response.status(202).json(result);
    } catch (error) {
      response.status(400).json({ error: error.message });
    }
  });

  app.use((_request, response) => {
    response.status(404).json({ error: "Route not found" });
  });

  return { app, logger };
}

export { createNotificationApp };
