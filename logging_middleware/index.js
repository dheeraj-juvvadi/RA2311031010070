const backendPackages = ["cache", "controller", "cron_job", "db", "domain", "handler", "repository", "route", "service"];
const frontendPackages = ["api", "component", "hook", "page", "state", "style"];
const commonPackages = ["auth", "config", "middleware", "utils"];
const allowedLevels = ["debug", "info", "warn", "error", "fatal"];

const defaultTimeoutMs = 5000;
const allowedStacks = ["backend", "frontend"];
const tokenRefreshMarginMs = 30000;

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

async function requestWithRetry(url, init = {}, {
  retries = 2,
  timeoutMs = defaultTimeoutMs,
  fetchImplementation = fetch
} = {}) {
  let lastError;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchImplementation(url, { ...init, signal: controller.signal });
      if (response.ok || response.status < 500) {
        return response;
      }

      lastError = new Error(`Request failed with status ${response.status}`);
    } catch (error) {
      lastError = error.name === "AbortError"
        ? new Error(`Request timed out after ${timeoutMs}ms`)
        : error;
    } finally {
      clearTimeout(timer);
    }

    if (attempt < retries) {
      await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
    }
  }

  throw lastError;
}

function createLogger(options = {}) {
  const authUrl = options.authUrl || "http://20.207.122.201/evaluation-service/auth";
  const logUrl = options.logUrl || "http://20.207.122.201/evaluation-service/logs";
  const proxyUrl = options.proxyUrl || "";
  const defaultStack = options.defaultStack === "frontend" ? "frontend" : "backend";
  const credentials = options.credentials || {};
  const requestInit = options.requestInit || {};

  let token = typeof options.accessToken === "string" ? options.accessToken : "";
  let expiry = Number(options.expiresAt || 0) * 1000;
  if (expiry === 0 && token) expiry = Number.MAX_SAFE_INTEGER;
  let authPromise;


  function checkValues(stack, level, packageName, message) {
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

    const normalizedMessage = String(message ?? "").trim();
    if (!normalizedMessage) {
      throw new Error("Message is required");
    }

    if (normalizedMessage.length > 500) {
      throw new Error("Message must be 500 characters or fewer");
    }
  }

  async function authenticate() {
    const response = await requestWithRetry(authUrl, {
      method: "POST",
      headers: { ...requestInit.headers, "Content-Type": "application/json" },
      body: JSON.stringify(credentials)
    }, { retries: options.authRetries ?? 2 });

    if (!response.ok) {
      throw new Error(response.status === 401 ? "Logging credentials were rejected" : `Authentication failed with status ${response.status}`);
    }

    const data = await readJson(response);
    const accessToken = data.access_token;
    const expiresIn = Number(data.expires_in);

    if (typeof accessToken !== "string" || !accessToken.trim()) {
      throw new Error("Authentication response did not include a valid access token");
    }

    token = accessToken;
    expiry = Number.isFinite(expiresIn) && expiresIn > 0 ? Date.now() + expiresIn * 1000 : Number.MAX_SAFE_INTEGER;
    return token;
  }

  async function getAccessToken() {
    if (proxyUrl) {
      throw new Error("Token is not available in proxy mode");
    }

    if (token && Date.now() < expiry - tokenRefreshMarginMs) {
      return token;
    }

    if (!Object.values(credentials).every((value) => typeof value === "string" && value.trim())) {
      throw new Error("Logging credentials are incomplete");
    }

    if (!authPromise) {
      authPromise = authenticate();
      authPromise.finally(() => {
        authPromise = undefined;
      });
    }

    return authPromise;
  }

  async function log(stack, level, packageName, message) {
    checkValues(stack, level, packageName, message);
    const body = JSON.stringify({
      stack,
      level,
      package: packageName,
      message: String(message).trim()
    });

    if (proxyUrl) {
      const response = await requestWithRetry(proxyUrl, {
        method: "POST",
        headers: { ...requestInit.headers, "Content-Type": "application/json" },
        body
      }, { retries: options.logRetries ?? 2 });

      if (!response.ok) {
        throw new Error(`Log delivery failed with status ${response.status}`);
      }

      return readJson(response);
    }

    const accessToken = await getAccessToken();
    const response = await requestWithRetry(logUrl, {
      method: "POST",
      headers: {
        ...requestInit.headers,
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`
      },
      body
    }, { retries: options.logRetries ?? 2 });

    if (response.status === 401) {
      token = "";
      expiry = 0;
      throw new Error("Log session expired; retry the operation");
    }

    if (!response.ok) {
      throw new Error(`Log delivery failed with status ${response.status}`);
    }

    return readJson(response);
  }

  return {
    getAccessToken,
    log,
    info: (packageName, message, stack = defaultStack) => log(stack, "info", packageName, message),
    warn: (packageName, message, stack = defaultStack) => log(stack, "warn", packageName, message),
    error: (packageName, message, stack = defaultStack) => log(stack, "error", packageName, message),
    debug: (packageName, message, stack = defaultStack) => log(stack, "debug", packageName, message),
    fatal: (packageName, message, stack = defaultStack) => log(stack, "fatal", packageName, message)
  };
}

export { createLogger, requestWithRetry };
