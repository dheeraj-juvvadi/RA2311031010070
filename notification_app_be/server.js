import dotenv from "dotenv";
import { createNotificationApp } from "./src/app.js";

dotenv.config();

const baseUrl = process.env.TEST_SERVER_BASE_URL || "http://20.207.122.201/evaluation-service";
const port = Number(process.env.PORT || 5055);

const { app, logger } = createNotificationApp({
  baseUrl,
  allowedOrigins: (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
  loggerOptions: {
    credentials: {
      email: process.env.TEST_SERVER_EMAIL,
      name: process.env.TEST_SERVER_NAME,
      rollNo: process.env.TEST_SERVER_ROLL_NO,
      accessCode: process.env.TEST_SERVER_ACCESS_CODE,
      clientID: process.env.TEST_SERVER_CLIENT_ID,
      clientSecret: process.env.TEST_SERVER_CLIENT_SECRET
    }
  }
});

app.listen(port, () => {
  logger.info("config", `server started on port ${port}`).catch(() => {});
});
