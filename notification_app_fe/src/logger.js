import { createLogger } from "../../logging_middleware/index.js";

const backendUrl = import.meta.env.VITE_BACKEND_URL || "http://localhost:5000";

export const logger = createLogger({
  defaultStack: "frontend",
  proxyUrl: `${backendUrl}/api/logs`
});
