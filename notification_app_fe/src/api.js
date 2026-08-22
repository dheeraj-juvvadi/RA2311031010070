const configuredUrl = import.meta.env.VITE_BACKEND_URL;

if (configuredUrl && !/^https?:\/\/.+/i.test(configuredUrl)) {
  throw new Error("VITE_BACKEND_URL must be an absolute HTTP URL");
}

const backendUrl = configuredUrl || (import.meta.env.DEV ? "http://127.0.0.1:5055" : "");

function buildUrl(path, params) {
  const query = new URLSearchParams();

  Object.entries(params || {}).forEach(([key, value]) => {
    if (value !== "" && value !== undefined && value !== null && value !== "All") {
      query.set(key, value);
    }
  });

  return query.size ? `${backendUrl}${path}?${query.toString()}` : `${backendUrl}${path}`;
}

async function request(path, params, options = {}) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), options.timeoutMs || 12000);

  try {
    const response = await fetch(buildUrl(path, params), {
      signal: controller.signal,
      headers: { Accept: "application/json" },
      cache: "no-store"
    });
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.error || `Request failed with status ${response.status}`);
    }

    if (!data || typeof data !== "object" || !Array.isArray(data.notifications)) {
      throw new Error("The server returned an invalid notification payload");
    }

    return data;
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("The request timed out. Check the connection and retry.");
    }

    if (error instanceof TypeError) {
      throw new Error("Cannot reach Signal Desk services.");
    }

    throw error;
  } finally {
    clearTimeout(timeoutId);
  }

  return data;
}

export function getNotifications(params) {
  return request("/api/notifications", params);
}

export function getPriorityNotifications(params) {
  return request("/api/priority", params);
}
