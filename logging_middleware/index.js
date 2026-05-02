const backendPackages = ["cache", "controller", "cron_job", "db", "domain", "handler", "repository", "route", "service"];
const frontendPackages = ["api", "component", "hook", "page", "state", "style"];
const commonPackages = ["auth", "config", "middleware", "utils"];

function createLogger(options = {}) {
  const authUrl = options.authUrl || "http://20.207.122.201/evaluation-service/auth";
  const logUrl = options.logUrl || "http://20.207.122.201/evaluation-service/logs";
  const proxyUrl = options.proxyUrl || "";
  const defaultStack = options.defaultStack || "backend";
  const credentials = options.credentials;

  let token = options.accessToken || "";
  let expiry = Number(options.expiresAt || 0) * 1000;

  function checkValues(stack, level, packageName, message) {
    const allowedLevels = ["debug", "info", "warn", "error", "fatal"];
    const allowedStacks = ["backend", "frontend"];
    const allowedPackages = stack === "backend"
      ? backendPackages.concat(commonPackages)
      : frontendPackages.concat(commonPackages);

    if (!allowedStacks.includes(stack)) {
      throw new Error("Invalid stack");
    }

    if (!allowedLevels.includes(level)) {
      throw new Error("Invalid level");
    }

    if (!allowedPackages.includes(packageName)) {
      throw new Error("Invalid package");
    }

    if (!message || !String(message).trim()) {
      throw new Error("Message is required");
    }
  }

  async function getAccessToken() {
    if (proxyUrl) {
      throw new Error("Token is not available in proxy mode");
    }

    if (token && Date.now() < expiry - 30000) {
      return token;
    }

    const response = await fetch(authUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(credentials)
    });

    if (!response.ok) {
      throw new Error("Auth failed");
    }

    const data = await response.json();
    token = data.access_token;
    expiry = Number(data.expires_in || 0) * 1000;
    return token;
  }

  async function log(stack, level, packageName, message) {
    checkValues(stack, level, packageName, message);

    const body = JSON.stringify({
      stack,
      level,
      package: packageName,
      message
    });

    if (proxyUrl) {
      const response = await fetch(proxyUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body
      });

      if (!response.ok) {
        throw new Error("Log failed");
      }

      return response.json();
    }

    const accessToken = await getAccessToken();
    const response = await fetch(logUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${accessToken}`
      },
      body
    });

    if (!response.ok) {
      throw new Error("Log failed");
    }

    return response.json();
  }

  return {
    getAccessToken,
    log,
    info(packageName, message, stack = defaultStack) {
      return log(stack, "info", packageName, message);
    },
    error(packageName, message, stack = defaultStack) {
      return log(stack, "error", packageName, message);
    },
    warn(packageName, message, stack = defaultStack) {
      return log(stack, "warn", packageName, message);
    },
    debug(packageName, message, stack = defaultStack) {
      return log(stack, "debug", packageName, message);
    },
    fatal(packageName, message, stack = defaultStack) {
      return log(stack, "fatal", packageName, message);
    }
  };
}

export { createLogger };
