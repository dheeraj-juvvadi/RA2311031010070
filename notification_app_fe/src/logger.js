import { createLogger } from "./logging-middleware.js";

const backendUrl = import.meta.env.VITE_BACKEND_URL || (import.meta.env.DEV ? "http://127.0.0.1:5055" : "");

export const logger = createLogger({
  defaultStack: "frontend",
  proxyUrl: `${backendUrl}/api/logs`
});
