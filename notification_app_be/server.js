import cors from "cors";
import dotenv from "dotenv";
import express from "express";
import { createLogger } from "../logging_middleware/index.js";

dotenv.config();

const app = express();
const port = Number(process.env.PORT || 5055);
const baseUrl = process.env.TEST_SERVER_BASE_URL || "http://20.207.122.201/evaluation-service";
const weights = { Placement: 3, Result: 2, Event: 1 };

const logger = createLogger({
  defaultStack: "backend",
  authUrl: `${baseUrl}/auth`,
  logUrl: `${baseUrl}/logs`,
  credentials: {
    email: process.env.TEST_SERVER_EMAIL,
    name: process.env.TEST_SERVER_NAME,
    rollNo: process.env.TEST_SERVER_ROLL_NO,
    accessCode: process.env.TEST_SERVER_ACCESS_CODE,
    clientID: process.env.TEST_SERVER_CLIENT_ID,
    clientSecret: process.env.TEST_SERVER_CLIENT_SECRET
  }
});

app.use(cors({
  origin(origin, callback) {
    if (!origin || origin === "http://localhost:3000" || origin === "http://127.0.0.1:3000") {
      callback(null, true);
      return;
    }

    callback(new Error("CORS error"));
  }
}));
app.use(express.json());

async function writeLog(level, packageName, message) {
  try {
    await logger.log("backend", level, packageName, message);
  } catch (_error) {
  }
}

function notificationTime(item) {
  return new Date(String(item.Timestamp).replace(" ", "T")).getTime();
}

function sortNotifications(list) {
  return list.sort((a, b) => {
    const weightDiff = (weights[b.Type] || 0) - (weights[a.Type] || 0);

    if (weightDiff !== 0) {
      return weightDiff;
    }

    return notificationTime(b) - notificationTime(a);
  });
}

function applyFilter(list, query) {
  let items = [...list];
  const type = query.notification_type;
  const limit = Math.min(Math.max(Number(query.limit || 10), 1), 50);
  const page = Math.max(Number(query.page || 1), 1);

  if (type && type !== "All") {
    items = items.filter((item) => item.Type === type);
  }

  sortNotifications(items);

  const start = (page - 1) * limit;
  return items.slice(start, start + limit);
}

async function getBaseNotifications() {
  const token = await logger.getAccessToken();
  const response = await fetch(`${baseUrl}/notifications`, {
    headers: {
      "Authorization": `Bearer ${token}`
    }
  });

  if (!response.ok) {
    throw new Error("Notification fetch failed");
  }

  const data = await response.json();
  return Array.isArray(data.notifications) ? data.notifications : [];
}

app.get("/health", function (_req, res) {
  res.json({ status: "ok" });
});

app.get("/api/notifications", async function (req, res) {
  try {
    await writeLog("info", "route", "all notifications opened");
    const notifications = await getBaseNotifications();
    const result = applyFilter(notifications, req.query);
    res.json({
      count: result.length,
      notifications: result
    });
  } catch (error) {
    await writeLog("error", "handler", error.message);
    res.status(500).json({ error: "Failed to fetch notifications" });
  }
});

app.get("/api/priority", async function (req, res) {
  try {
    const limit = Math.min(Math.max(Number(req.query.limit || 10), 1), 50);
    await writeLog("info", "route", "priority inbox opened");
    let notifications = await getBaseNotifications();

    if (req.query.notification_type && req.query.notification_type !== "All") {
      notifications = notifications.filter((item) => item.Type === req.query.notification_type);
    }

    notifications = sortNotifications(notifications).slice(0, limit).map((item) => ({
      ...item,
      priorityWeight: weights[item.Type] || 0
    }));

    res.json({
      count: notifications.length,
      notifications
    });
  } catch (error) {
    await writeLog("error", "handler", error.message);
    res.status(500).json({ error: "Failed to fetch priority notifications" });
  }
});

app.post("/api/logs", async function (req, res) {
  try {
    const data = await logger.log(req.body.stack, req.body.level, req.body.package, req.body.message);
    res.json(data);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.listen(port, async function () {
  await writeLog("info", "config", `server started on ${port}`);
});
