const storageKey = "signal-desk-viewed";

export function readViewedNotifications() {
  try {
    const saved = localStorage.getItem(storageKey);
    if (!saved) return new Set();

    const parsed = JSON.parse(saved);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((value) => typeof value === "string" || typeof value === "number"));
  } catch {
    return new Set();
  }
}

export function saveViewedNotifications(viewed) {
  try {
    localStorage.setItem(storageKey, JSON.stringify([...viewed].slice(-1000)));
  } catch {
  }
}
