import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import PaymentReports from "../../pages/dashboard/College-Admin/Reports/PaymentReports";
import { AuthContext } from "../../auth/AuthContext";
import api from "../../api/axios";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("../../api/axios", () => ({
  default: {
    get: vi.fn(),
  },
}));

vi.mock("react-toastify", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    dismiss: vi.fn(),
  },
}));

vi.mock("../../utils/toast", () => ({
  showSuccess: vi.fn(),
  showError: vi.fn(),
}));

vi.mock("../../utils/logger", () => ({
  logger: {
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
}));

vi.mock("../../components/ExportButtons", () => ({
  default: () => <div data-testid="export-buttons" />,
}));

vi.mock("../../components/Breadcrumb", () => ({
  default: () => <nav data-testid="breadcrumb" />,
}));

vi.mock("../../components/PageHeader", () => ({
  default: ({ title, actions }) => (
    <div>
      <h1>{title}</h1>
      {actions}
    </div>
  ),
}));

vi.mock("../../components/Loading", () => ({
  default: () => <div data-testid="loading" />,
}));

vi.mock("../../components/ApiError", () => ({
  default: ({ message }) => <div data-testid="api-error">{message}</div>,
}));

vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }) => <div>{children}</div>,
  BarChart: ({ children }) => <div data-testid="bar-chart">{children}</div>,
  Bar: () => <div />,
  XAxis: () => <div />,
  YAxis: () => <div />,
  CartesianGrid: () => <div />,
  Tooltip: () => <div />,
}));

describe("PaymentReports — Date Filter, Indian Formatting & Expected Fee", () => {
  let container;
  let root;

  beforeEach(() => {
    vi.clearAllMocks();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    api.get.mockImplementation((url) => {
      if (url.startsWith("/reports/payments/trends")) {
        return Promise.resolve({
          data: { year: 2026, trends: [], bestMonth: null, previousYearTotal: 0 },
        });
      }
      if (url.includes("startDate=")) {
        const params = new URLSearchParams(url.split("?")[1]);
        return Promise.resolve({
          data: {
            totalExpectedFee: 50360,
            totalCollected: 19120,
            totalPending: 31240,
            pendingStudentsCount: 3,
            collectionRate: 38,
            dateRange: {
              startDate: params.get("startDate"),
              endDate: params.get("endDate"),
            },
          },
        });
      }
      return Promise.resolve({
        data: {
          totalExpectedFee: 50360,
          totalCollected: 19120,
          totalPending: 31240,
          pendingStudentsCount: 3,
          collectionRate: 38,
          dateRange: { startDate: undefined, endDate: undefined },
        },
      });
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    container = null;
  });

  const renderPage = async () => {
    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { role: "COLLEGE_ADMIN" } }}>
          <PaymentReports />
        </AuthContext.Provider>,
      );
    });
    await act(async () => {
      await Promise.resolve();
    });
  };

  it("sends exact local month start/end dates for This Month (no -1 day UTC shift) and renders DD/MM/YYYY + pendingStudentsCount", async () => {
    await renderPage();

    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const lastDay = String(new Date(y, now.getMonth() + 1, 0).getDate()).padStart(2, "0");
    const expectedStart = `${y}-${m}-01`;
    const expectedEnd = `${y}-${m}-${lastDay}`;
    const expectedStartIN = `01/${m}/${y}`;
    const expectedEndIN = `${lastDay}/${m}/${y}`;

    const thisMonthBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent.trim() === "This Month",
    );
    expect(thisMonthBtn).toBeTruthy();

    await act(async () => {
      thisMonthBtn.click();
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(api.get).toHaveBeenCalledWith(
      `/reports/payments/filtered?startDate=${expectedStart}&endDate=${expectedEnd}`,
    );

    const filterSummary = container.querySelector(".current-filter-summary");
    expect(filterSummary).toBeTruthy();
    expect(filterSummary.textContent).toContain(`${expectedStartIN} to ${expectedEndIN}`);
    expect(container.textContent).toContain("Requires follow-up with 3 students");
  });

  it("Custom Range opens date inputs without premature fetch and submits chosen range on Apply Filter", async () => {
    await renderPage();
    const initialCalls = api.get.mock.calls.filter(([u]) =>
      u.startsWith("/reports/payments/filtered"),
    ).length;

    const customBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent.trim() === "Custom Range",
    );
    await act(async () => {
      customBtn.click();
    });

    const afterCustomClickCalls = api.get.mock.calls.filter(([u]) =>
      u.startsWith("/reports/payments/filtered"),
    ).length;
    expect(afterCustomClickCalls).toBe(initialCalls);

    const dateInputs = container.querySelectorAll('input[type="date"]');
    expect(dateInputs.length).toBe(2);

    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    ).set;

    await act(async () => {
      setter.call(dateInputs[0], "2026-12-01");
      dateInputs[0].dispatchEvent(new Event("change", { bubbles: true }));
      setter.call(dateInputs[1], "2027-12-31");
      dateInputs[1].dispatchEvent(new Event("change", { bubbles: true }));
    });

    const applyBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Apply Filter"),
    );
    await act(async () => {
      applyBtn.click();
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(api.get).toHaveBeenCalledWith(
      "/reports/payments/filtered?startDate=2026-12-01&endDate=2027-12-31",
    );
    expect(container.querySelector(".current-filter-summary").textContent).toContain(
      "01/12/2026 to 31/12/2027",
    );
  });

  it("does not spin the Refresh icon when idle and keeps page mounted (no full-page Loading) while quick filter is fetching", async () => {
    await renderPage();

    const refreshBtn = container.querySelector(".payment-refresh-action");
    expect(refreshBtn).toBeTruthy();
    expect(refreshBtn.querySelector("svg")?.classList.contains("spin")).toBe(false);

    let resolveFilter;
    api.get.mockImplementation((url) => {
      if (url.startsWith("/reports/payments/filtered")) {
        return new Promise((resolve) => {
          resolveFilter = resolve;
        });
      }
      return Promise.resolve({ data: {} });
    });

    const lastMonthBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent.trim() === "Last Month",
    );
    await act(async () => {
      lastMonthBtn.click();
    });

    // Page stays mounted instead of replacing the screen with <Loading />
    expect(container.querySelector('[data-testid="loading"]')).toBeNull();
    expect(container.querySelector(".payment-refresh-action")).toBeTruthy();
    expect(refreshBtn.querySelector("svg")?.classList.contains("spin")).toBe(true);

    await act(async () => {
      resolveFilter({
        data: {
          totalExpectedFee: 10000,
          totalCollected: 5000,
          totalPending: 5000,
          pendingStudentsCount: 1,
          collectionRate: 50,
          dateRange: { startDate: "2026-11-01", endDate: "2026-11-30" },
        },
      });
    });

    expect(refreshBtn.querySelector("svg")?.classList.contains("spin")).toBe(false);
  });
});
