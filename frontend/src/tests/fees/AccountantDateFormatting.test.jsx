import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import DefaulterList from "../../pages/dashboard/Accountant/DefaulterList";
import RecordOfflinePayment from "../../pages/dashboard/Accountant/RecordOfflinePayment";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("react-router-dom", () => ({
  useNavigate: () => vi.fn(),
}));

const { mockApiGet } = vi.hoisted(() => ({
  mockApiGet: vi.fn(),
}));

vi.mock("../../api/axios", () => ({
  default: {
    get: (...args) => mockApiGet(...args),
    post: vi.fn(),
  },
}));

vi.mock("react-toastify", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    dismiss: vi.fn(),
  },
}));

vi.mock("../../utils/logger", () => ({
  logger: { logError: vi.fn(), logInfo: vi.fn() },
}));

vi.mock("../../utils/studentDashboardCache", () => ({
  clearStudentDashboardCache: vi.fn(),
}));

vi.mock("../../components/Loading", () => ({
  default: ({ text }) => <div>{text}</div>,
}));

vi.mock("../../components/ApiError", () => ({
  default: ({ message }) => <div>{message}</div>,
}));

vi.mock("../../components/Breadcrumb", () => ({
  default: () => <nav aria-label="breadcrumb" />,
}));

vi.mock("../../components/PageHeader", () => ({
  default: ({ title }) => <h1>{title}</h1>,
}));

vi.mock("../../components/Pagination", () => ({
  default: () => null,
}));

vi.mock("../../components/ExportButtons", () => ({
  default: ({ data }) => (
    <div data-testid="export-due-date">
      {Array.isArray(data) && data[0] ? data[0]["Due Date"] : ""}
    </div>
  ),
}));

describe("Accountant Fee Management DD/MM/YYYY Date Formatting", () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.clearAllMocks();
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("renders Due Date in DD/MM/YYYY format on Pending Dues (DefaulterList)", async () => {
    mockApiGet.mockResolvedValue({
      data: {
        defaulters: [
          {
            student: {
              _id: "s1",
              name: "Rohan Patil",
              email: "rohan@example.com",
              enrollmentNumber: "ENR001",
            },
            course: { name: "B.Tech CS" },
            installment: {
              name: "Installment 1",
              amount: 15000,
              dueDate: "2026-12-25T10:00:00.000Z",
              daysOverdue: 5,
              escalationLevel: "SLIGHTLY_OVERDUE",
            },
          },
        ],
        summary: {
          totalDefaulters: 1,
          totalOverdueAmount: 15000,
          byEscalation: { SEVERELY_OVERDUE: 0, CRITICALLY_OVERDUE: 0 },
        },
      },
    });

    await act(async () => {
      root.render(<DefaulterList />);
    });

    expect(container.textContent).toContain("25/12/2026");
    expect(container.textContent).not.toContain("12/25/2026");
    expect(
      container.querySelector('[data-testid="export-due-date"]').textContent,
    ).toBe("25/12/2026");
  });

  it("renders Due Date in DD/MM/YYYY format in Select Pending Installment on RecordOfflinePayment", async () => {
    mockApiGet.mockResolvedValue({
      data: {
        report: [
          {
            student: {
              _id: "s1",
              fullName: "Rohan Patil",
              email: "rohan@example.com",
              enrollment_number: "ENR001",
            },
            course: { name: "B.Tech CS" },
            totalFee: 30000,
            paidAmount: 15000,
            pendingAmount: 15000,
            installments: [
              {
                _id: "inst1",
                name: "Installment 2",
                amount: 15000,
                status: "PENDING",
                dueDate: "2026-12-25T10:00:00.000Z",
              },
            ],
          },
        ],
      },
    });

    await act(async () => {
      root.render(<RecordOfflinePayment />);
    });

    const selectBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Record Payment"),
    );

    await act(async () => {
      selectBtn.click();
    });

    expect(container.textContent).toContain("Select Pending Installment");
    expect(container.textContent).toContain("Due: 25/12/2026");
    expect(container.textContent).not.toContain("12/25/2026");
  });
});
