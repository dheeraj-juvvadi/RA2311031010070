import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation } from "react-router-dom";
import { getNotifications, getPriorityNotifications } from "./api.js";
import { logger } from "./logger.js";
import { readViewedNotifications, saveViewedNotifications } from "./storage.js";
import "./index.css";

const notificationTypes = ["All", "Placement", "Result", "Event"];

const typeMeta = {
  Placement: { label: "Placement", weight: "P1", className: "type-placement" },
  Result: { label: "Result", weight: "P2", className: "type-result" },
  Event: { label: "Event", weight: "P3", className: "type-event" }
};

function parseTimestamp(value) {
  return new Date(String(value ?? "").replace(" ", "T"));
}

function formatTimestamp(value) {
  const date = parseTimestamp(value);
  if (Number.isNaN(date.getTime())) return "Unknown time";

  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(date);
}

function relativeTime(value) {
  const timestamp = parseTimestamp(value).getTime();
  if (!Number.isFinite(timestamp)) return "";

  const elapsed = Date.now() - timestamp;
  if (elapsed < 0) return "Scheduled";
  if (elapsed < 60000) return "Just now";
  if (elapsed < 3600000) return `${Math.floor(elapsed / 60000)}m ago`;
  if (elapsed < 86400000) return `${Math.floor(elapsed / 3600000)}h ago`;
  return `${Math.floor(elapsed / 86400000)}d ago`;
}

function SelectControl({ id, label, value, values, onChange, disabled }) {
  return (
    <div className="control">
      <label htmlFor={id}>{label}</label>
      <div className="select-shell">
        <select
          id={id}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          aria-label={label}
        >
          {values.map((item) => (
            <option key={item.value} value={item.value}>{item.label}</option>
          ))}
        </select>
      </div>
    </div>
  );
}

function NotificationCard({ item, viewed, onMarkViewed }) {
  const isViewed = viewed.has(item.ID);
  const meta = typeMeta[item.Type] || { label: item.Type || "Unclassified", weight: "P4", className: "type-event" };
  const parsedDate = parseTimestamp(item.Timestamp);

  return (
    <article className={`signal ${isViewed ? "signal-viewed" : "signal-new"}`}>
      <div className="signal-top">
        <div className="signal-tags">
          <span className={`type-pill ${meta.className}`}>{meta.label}</span>
          <span className="priority-pill">{meta.weight}</span>
        </div>
        <time dateTime={Number.isNaN(parsedDate.getTime()) ? undefined : parsedDate.toISOString()}>
          {formatTimestamp(item.Timestamp)}
        </time>
      </div>

      <h3>{item.Message || "Notification content unavailable"}</h3>

      <div className="signal-bottom">
        <div>
          <span className="signal-id">ID {item.ID ?? "—"}</span>
          <span className="relative-time">{relativeTime(item.Timestamp)}</span>
        </div>
        <button
          type="button"
          onClick={() => onMarkViewed(item.ID)}
          disabled={isViewed}
          aria-label={isViewed ? `${meta.label} notification ${item.ID} marked viewed` : `Mark ${meta.label} notification ${item.ID} viewed`}
        >
          {isViewed ? "Reviewed" : "Mark reviewed"}
        </button>
      </div>
    </article>
  );
}

function NotificationList({ title, eyebrow, description, priority }) {
  const [items, setItems] = useState([]);
  const [type, setType] = useState("All");
  const [limit, setLimit] = useState("10");
  const [page, setPage] = useState("1");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [viewed, setViewed] = useState(() => readViewedNotifications());
  const requestToken = useRef(0);
  const [refreshToken, setRefreshToken] = useState(0);

  useEffect(() => {
    const requestId = requestToken.current + 1;
    requestToken.current = requestId;
    const isCurrent = () => requestToken.current === requestId;
    const isInitial = requestId === 1;

    if (isInitial) setLoading(true);
    else setRefreshing(true);
    setError("");

    const request = priority
      ? getPriorityNotifications({ notification_type: type, limit })
      : getNotifications({ notification_type: type, limit, page });

    request
      .then((data) => {
        if (!isCurrent()) return;
        setItems(Array.isArray(data.notifications) ? data.notifications : []);
      })
      .catch((requestError) => {
        if (!isCurrent()) return;
        setError(requestError.message || "Unable to load notifications.");
        logger.error("api", `${title}: ${requestError.message}`).catch(() => {});
      })
      .finally(() => {
        if (!isCurrent()) return;
        setLoading(false);
        setRefreshing(false);
      });
  }, [priority, type, limit, page, title, refreshToken]);

  const markViewed = useCallback((id) => {
    if (id === undefined || id === null) return;

    setViewed((current) => {
      if (current.has(id)) return current;
      const next = new Set(current);
      next.add(id);
      saveViewedNotifications(next);
      logger.info("component", `notification ${id} marked viewed`).catch(() => {});
      return next;
    });
  }, []);

  const newCount = useMemo(
    () => items.reduce((count, item) => count + (viewed.has(item.ID) ? 0 : 1), 0),
    [items, viewed]
  );
  const controlsDisabled = loading || refreshing;

  const refresh = useCallback(() => setRefreshToken((value) => value + 1), []);

  useEffect(() => {
    window.addEventListener("signal-desk-refresh", refresh);
    return () => window.removeEventListener("signal-desk-refresh", refresh);
  }, [refresh]);

  return (
    <main className="workspace">
      <section className="page-head">
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h1>{title}</h1>
          <p className="page-description">{description}</p>
        </div>
        <div className="head-metrics" aria-label="Current view summary">
          <div><strong>{loading ? "—" : items.length}</strong><span>Loaded</span></div>
          <div><strong>{loading ? "—" : newCount}</strong><span>New</span></div>
          <div><strong>{loading ? "—" : items.length - newCount}</strong><span>Reviewed</span></div>
        </div>
      </section>

      <section className="command-rail" aria-label="Notification filters">
        <div className="controls">
          <SelectControl
            id="notification-type"
            label="Channel"
            value={type}
            disabled={controlsDisabled}
            values={notificationTypes.map((value) => ({ value, label: value === "All" ? "All channels" : value }))}
            onChange={(value) => {
              setType(value);
              setPage("1");
            }}
          />
          <SelectControl
            id="notification-limit"
            label="Batch"
            value={limit}
            disabled={controlsDisabled}
            values={[10, 20, 50].map((value) => ({ value: String(value), label: `${value} signals` }))}
            onChange={setLimit}
          />
          {!priority ? (
            <SelectControl
              id="notification-page"
              label="Page"
              value={page}
              disabled={controlsDisabled}
              values={[1, 2, 3, 4, 5].map((value) => ({ value: String(value), label: `Page ${value}` }))}
              onChange={setPage}
            />
          ) : null}
        </div>
        <button type="button" className="refresh-button" onClick={refresh} disabled={controlsDisabled}>
          {refreshing ? "Syncing" : "Sync"}
        </button>
      </section>

      {error ? (
        <div className="status status-error" role="alert">
          <div><strong>Signal interrupted</strong><p>{error}</p></div>
          <button type="button" onClick={refresh}>Retry</button>
        </div>
      ) : null}

      {loading ? (
        <div className="signal-grid" aria-live="polite" aria-label="Loading notifications">
          {Array.from({ length: 4 }).map((_, index) => <div key={index} className="skeleton" />)}
        </div>
      ) : null}

      {!loading && !error && items.length === 0 ? (
        <div className="status status-empty"><strong>Queue clear</strong><p>No notifications match this view.</p></div>
      ) : null}

      {!loading && !error && items.length > 0 ? (
        <div className="signal-grid">
          {items.map((item, index) => (
            <NotificationCard
              key={item.ID ?? `${item.Type}-${index}`}
              item={item}
              viewed={viewed}
              onMarkViewed={markViewed}
            />
          ))}
        </div>
      ) : null}
    </main>
  );
}

function MissingRoute() {
  return (
    <main className="workspace missing-route">
      <p className="eyebrow">Routing exception</p>
      <h1>Signal not found</h1>
      <p className="page-description">The requested console view does not exist.</p>
      <Link className="refresh-button" to="/">Return to all signals</Link>
    </main>
  );
}

function Shell() {
  const location = useLocation();

  useEffect(() => {
    window.scrollTo?.({ top: 0, behavior: "smooth" });
    logger.info("page", location.pathname).catch(() => {});
  }, [location.pathname]);

  return (
    <div className="app-shell">
      <div className="backdrop" aria-hidden="true">
        <div className="aurora aurora-one" />
        <div className="aurora aurora-two" />
        <div className="grid-veil" />
      </div>

      <header className="top-bar">
        <Link to="/" className="brand">
          <span className="brand-mark" aria-hidden="true">SD</span>
          <span><strong>Signal Desk</strong><small>Notification operations</small></span>
        </Link>
        <nav aria-label="Primary">
          <NavLink to="/" end>All signals</NavLink>
          <NavLink to="/priority">Priority queue</NavLink>
        </nav>
      </header>

      <Routes>
        <Route path="/" element={<NotificationList title="All Signals" eyebrow="Operations inbox" description="Every campus feed, ranked by channel priority and arrival time." priority={false} />} />
        <Route path="/priority" element={<NotificationList title="Priority Queue" eyebrow="Placement > Result > Event" description="A focused triage lane with weighted channel ordering." priority />} />
        <Route path="*" element={<MissingRoute />} />
      </Routes>

      <footer className="site-footer">
        <p>Signal Desk · built for resilient campus operations</p>
        <a href="https://github.com/dheeraj-juvvadi/RA2311031010070">Repository</a>
      </footer>
    </div>
  );
}

function AppRoutes() {
  return <Shell />;
}

export { AppRoutes };

export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
