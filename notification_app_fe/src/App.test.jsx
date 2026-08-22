import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import App, { AppRoutes } from "./App.jsx";
import { getNotifications, getPriorityNotifications } from "./api.js";

vi.mock("./api.js", () => ({
  getNotifications: vi.fn(),
  getPriorityNotifications: vi.fn()
}));

vi.mock("./logger.js", () => ({
  logger: {
    info: vi.fn(() => Promise.resolve()),
    error: vi.fn(() => Promise.resolve())
  }
}));

const notifications = [
  {
    ID: "1",
    Type: "Placement",
    Message: "Interview confirmation",
    Timestamp: "2026-01-02 10:30:00"
  },
  {
    ID: "2",
    Type: "Event",
    Message: "Design workshop",
    Timestamp: "2026-01-03 18:00:00"
  }
];

function renderApp(initialPath = "/") {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <AppRoutes />
    </MemoryRouter>
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  getNotifications.mockResolvedValue({
    count: notifications.length,
    page: 1,
    limit: 10,
    notifications
  });
  getPriorityNotifications.mockResolvedValue({
    count: 1,
    limit: 10,
    notifications: [notifications[0]]
  });
});

afterEach(cleanup);

test("renders loaded signals with operational hierarchy", async () => {
  renderApp();

  expect(await screen.findByText("Interview confirmation")).toBeInTheDocument();
  expect(screen.getByText("Design workshop")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /mark placement notification 1 viewed/i })).toBeEnabled();
});

test("marks a signal reviewed and persists the identifier", async () => {
  const user = userEvent.setup();
  renderApp();

  const button = await screen.findByRole("button", { name: /mark event notification 2 viewed/i });
  await user.click(button);

  expect(button).toBeDisabled();
  expect(JSON.parse(localStorage.getItem("signal-desk-viewed"))).toEqual(["2"]);
});

test("requests a new page when filters change and ignores stale responses", async () => {
  const user = userEvent.setup();
  const slowResponse = new Promise((resolve) => {
    setTimeout(() => resolve({ count: 0, page: 1, limit: 10, notifications }), 40);
  });
  getNotifications.mockImplementationOnce(() => slowResponse).mockResolvedValueOnce({
    count: 1,
    page: 1,
    limit: 10,
    notifications: [notifications[0]]
  });

  renderApp();
  await screen.findByText("Interview confirmation");
  await user.selectOptions(screen.getByLabelText("Channel"), "Result");

  await waitFor(() => {
    expect(getNotifications).toHaveBeenLastCalledWith(expect.objectContaining({
      notification_type: "Result",
      page: "1"
    }));
  });
  expect(screen.queryByText("Design workshop")).not.toBeInTheDocument();
});

test("shows an actionable failure state and refreshes on retry", async () => {
  const user = userEvent.setup();
  getNotifications.mockRejectedValueOnce(new Error("The request timed out."));
  renderApp();

  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("The request timed out.");

  await user.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByText("Interview confirmation")).toBeInTheDocument();
  expect(getNotifications).toHaveBeenCalledTimes(2);
});

test("shows the empty state without card controls", async () => {
  getNotifications.mockResolvedValue({
    count: 0,
    page: 1,
    limit: 10,
    notifications: []
  });
  renderApp();

  expect(await screen.findByText("Queue clear")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /mark .* viewed/i })).not.toBeInTheDocument();
});

test("survives malformed persisted review state", async () => {
  localStorage.setItem("signal-desk-viewed", "{broken");
  renderApp();

  const button = await screen.findByRole("button", { name: /mark placement notification 1 viewed/i });
  expect(button).toBeEnabled();
});

test("uses the priority API and renders the focused queue", async () => {
  renderApp("/priority");

  expect(await screen.findByText("Interview confirmation")).toBeInTheDocument();
  expect(screen.queryByText("Design workshop")).not.toBeInTheDocument();
  expect(getPriorityNotifications).toHaveBeenCalledWith(expect.objectContaining({
    notification_type: "All",
    limit: "10"
  }));
});

test("renders an accessible route fallback", async () => {
  renderApp("/unknown-route");

  expect(await screen.findByText("Signal not found")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Return to all signals" })).toBeInTheDocument();
});
