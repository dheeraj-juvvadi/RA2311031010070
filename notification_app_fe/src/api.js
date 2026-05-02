const backendUrl = import.meta.env.VITE_BACKEND_URL
  || (window.location.hostname === "127.0.0.1"
    ? "http://127.0.0.1:5055"
    : "http://localhost:5055");

function buildUrl(path, params) {
  const query = new URLSearchParams();

  Object.entries(params || {}).forEach(([key, value]) => {
    if (value !== "" && value !== undefined && value !== null && value !== "All") {
      query.set(key, value);
    }
  });

  return query.size ? `${backendUrl}${path}?${query.toString()}` : `${backendUrl}${path}`;
}

async function request(path, params) {
  const response = await fetch(buildUrl(path, params));
  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || "Request failed");
  }

  return data;
}

export function getNotifications(params) {
  return request("/api/notifications", params);
}

export function getPriorityNotifications(params) {
  return request("/api/priority", params);
}
