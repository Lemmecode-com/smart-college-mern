import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import RegistrationRevenueReport from "../../pages/dashboard/College-Admin/Reports/RegistrationRevenueReport";
import { AuthContext } from "../../auth/AuthContext";
import { navigationConfig } from "../../components/Sidebar/config/navigation.config";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("react-router-dom", () => ({
  Link: ({ children, to, ...rest }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

const { mockApiGet, mockToastSuccess, mockToastError } = vi.hoisted(() => ({
  mockApiGet: vi.fn(),
  mockToastSuccess: vi.fn(),
  mockToastError: vi.fn(),
}));

vi.mock("../../api/axios", () => ({
  default: {
    get: (...args) => mockApiGet(...args),
  },
}));

vi.mock("../../api/generalSettings", () => ({
  getGeneralSettings: vi.fn(() =>
    Promise.resolve({ allowDataExport: "allowed" }),
  ),
}));

vi.mock("../../utils/toast", () => ({
  showSuccess: (...args) => mockToastSuccess(...args),
  showError: (...args) => mockToastError(...args),
  showInfo: vi.fn(),
  showWarning: vi.fn(),
}));

const SAMPLE_PAYMENTS = [
  {
    _id: "pay-1",
    student_id: {
      fullName: "Aarav Deshmukh",
      email: "aarav@example.com",
      status: "PENDING",
    },
    feeConfigSnapshot: { amount: 500, currency: "INR" },
    amount: 500,
    paidAmount: 500,
    refundedAmount: 0,
    netAmount: 500,
    currency: "INR",
    status: "SUCCESSFUL",
    paymentGateway: "RAZORPAY",
    receiptNumber: "REG-RCP-001",
    paidAt: "2026-12-01T10:00:00.000Z",
    createdAt: "2026-12-01T09:50:00.000Z",
  },
  {
    _id: "pay-2",
    student_id: {
      fullName: "Sneha Kulkarni",
      email: "sneha@example.com",
      status: "APPROVED",
    },
    feeConfigSnapshot: { amount: 500, currency: "INR" },
    amount: 500,
    paidAmount: 0,
    refundedAmount: 0,
    netAmount: 0,
    currency: "INR",
    status: "WAIVED",
    paymentGateway: null,
    receiptNumber: "REG-WAIVE-002",
    paidAt: "2026-12-02T11:00:00.000Z",
    createdAt: "2026-12-02T10:00:00.000Z",
  },
  {
    _id: "pay-3",
    student_id: {
      fullName: "Rohan Patil",
      email: "rohan@example.com",
      status: "PENDING",
    },
    feeConfigSnapshot: { amount: 500, currency: "INR" },
    amount: 500,
    paidAmount: 500,
    refundedAmount: 200,
    netAmount: 300,
    currency: "INR",
    status: "PARTIALLY_REFUNDED",
    paymentGateway: "STRIPE",
    receiptNumber: "REG-RCP-003",
    paidAt: "2026-12-03T12:00:00.000Z",
    createdAt: "2026-12-03T11:55:00.000Z",
  },
  {
    _id: "pay-4",
    student_id: {
      fullName: "Meera Joshi",
      email: "meera@example.com",
      status: "PENDING_PAYMENT",
    },
    feeConfigSnapshot: { amount: 500, currency: "INR" },
    amount: 500,
    paidAmount: 0,
    refundedAmount: 0,
    netAmount: 0,
    currency: "INR",
    status: "INITIATED",
    paymentGateway: "RAZORPAY",
    receiptNumber: null,
    createdAt: "2026-12-04T08:00:00.000Z",
  },
  {
    _id: "pay-5",
    student_id: {
      fullName: "Vikram Shinde",
      email: "vikram@example.com",
      status: "PENDING_PAYMENT",
    },
    feeConfigSnapshot: { amount: 500, currency: "INR" },
    amount: 500,
    paidAmount: 0,
    refundedAmount: 0,
    netAmount: 0,
    currency: "INR",
    status: "FAILED",
    paymentGateway: "STRIPE",
    receiptNumber: null,
    createdAt: "2026-12-05T09:00:00.000Z",
  },
  {
    _id: "pay-6",
    student_id: {
      fullName: "Kavya Nair",
      email: "kavya@example.com",
      status: "PENDING",
    },
    feeConfigSnapshot: { amount: 500, currency: "INR" },
    amount: 500,
    paidAmount: 500,
    refundedAmount: 0,
    netAmount: 500,
    currency: "INR",
    status: "DISPUTED",
    reconciliationStatus: "REQUIRES_ACTION",
    paymentGateway: "RAZORPAY",
    receiptNumber: "REG-RCP-006",
    paidAt: "2026-12-06T10:00:00.000Z",
    createdAt: "2026-12-06T09:50:00.000Z",
  },
  {
    _id: "pay-7",
    student_id: {
      fullName: "Arjun Verma",
      email: "arjun@example.com",
      status: "PENDING",
    },
    feeConfigSnapshot: { amount: 500, currency: "INR" },
    amount: 500,
    paidAmount: 500,
    refundedAmount: 500,
    netAmount: 0,
    currency: "INR",
    status: "CHARGED_BACK",
    reconciliationStatus: "REQUIRES_ACTION",
    paymentGateway: "RAZORPAY",
    receiptNumber: "REG-RCP-007",
    paidAt: "2026-12-07T14:00:00.000Z",
    createdAt: "2026-12-07T13:50:00.000Z",
  },
  {
    _id: "pay-8",
    student_id: {
      fullName: "Neha Rao",
      email: "neha@example.com",
      status: "PENDING",
    },
    feeConfigSnapshot: { amount: 500, currency: "INR" },
    amount: 500,
    paidAmount: 500,
    refundedAmount: 500,
    netAmount: 0,
    currency: "INR",
    status: "REFUNDED",
    paymentGateway: "STRIPE",
    receiptNumber: "REG-RCP-008",
    paidAt: "2026-12-08T10:00:00.000Z",
    createdAt: "2026-12-08T09:40:00.000Z",
  },
];

function findKpiValue(container, labelText) {
  const cards = Array.from(container.querySelectorAll(".reg-revenue-kpi-card"));
  const card = cards.find((el) => el.textContent.includes(labelText));
  return card?.querySelector(".reg-revenue-kpi-value")?.textContent?.trim();
}

describe("RegistrationRevenueReport (#608)", () => {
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

  const renderPage = async (role = "COLLEGE_ADMIN") => {
    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { _id: "u1", role } }}>
          <RegistrationRevenueReport />
        </AuthContext.Provider>,
      );
    });
  };

  it("renders KPI cards from ledger values, excludes WAIVED from collected revenue, and flags DISPUTED/CHARGED_BACK rows", async () => {
    mockApiGet.mockResolvedValue({
      data: {
        summary: {
          totalRecords: SAMPLE_PAYMENTS.length,
          settledCount: 1,
          waivedCount: 1,
          pendingCount: 1,
          failedOrExpiredCount: 1,
          disputedCount: 1,
          chargedBackCount: 1,
          totalCollected: 2500,
          totalRefunded: 1200,
          netCollected: 1300,
        },
        payments: SAMPLE_PAYMENTS,
      },
    });

    await renderPage("PRINCIPAL");

    expect(mockApiGet).toHaveBeenCalledWith("/admin/payments/registration-report");

    // 500 (pay-1) + 0 (pay-2 WAIVED) + 500 (pay-3) + 0 (pay-4) + 0 (pay-5) + 500 (pay-6) + 500 (pay-7) + 500 (pay-8) = 2500
    expect(findKpiValue(container, "Total Collected")).toBe("Rs 2,500");
    // 200 (pay-3) + 500 (pay-7) + 500 (pay-8) = 1200
    expect(findKpiValue(container, "Total Refunded")).toBe("Rs 1,200");
    // 500 (pay-1) + 0 (pay-2 WAIVED) + 300 (pay-3) + 500 (pay-6) + 0 (pay-7) + 0 (pay-8) = 1300
    expect(findKpiValue(container, "Net Revenue")).toBe("Rs 1,300");
    expect(findKpiValue(container, "Paid Count")).toBe("1");
    expect(findKpiValue(container, "Waived Count")).toBe("1");
    expect(findKpiValue(container, "Pending")).toBe("1");
    expect(findKpiValue(container, "Failed / Expired")).toBe("1");
    expect(findKpiValue(container, "Disputed")).toBe("1");
    expect(findKpiValue(container, "Charged Back")).toBe("1");

    expect(container.textContent).toContain("Rs 0 collected (never added to revenue)");
    expect(container.textContent).toContain("Flagged: Dispute Hold");
    expect(container.textContent).toContain("Flagged: Chargeback");

    // ExportButtons renders PDF & Excel only (never CSV)
    expect(container.querySelector(".btn-export-pdf")).toBeTruthy();
    expect(container.querySelector(".btn-export-excel")).toBeTruthy();
    expect(container.querySelector(".btn-export-csv")).toBeNull();
  });

  it("recalculates KPI cards when status, gateway, date, or search filters change and resets via Clear Filters", async () => {
    mockApiGet.mockResolvedValue({
      data: { summary: {}, payments: SAMPLE_PAYMENTS },
    });

    await renderPage("ACCOUNTANT");

    const statusSelect = container.querySelector("#reg-rev-status-filter");
    await act(async () => {
      statusSelect.value = "DISPUTED";
      statusSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(findKpiValue(container, "Total Collected")).toBe("Rs 500");
    expect(findKpiValue(container, "Net Revenue")).toBe("Rs 500");
    expect(findKpiValue(container, "Disputed")).toBe("1");
    expect(findKpiValue(container, "Paid Count")).toBe("0");
    expect(container.textContent).toContain("Computed from 1 filtered record");
    expect(container.textContent).toContain("1 Item");
    expect(container.textContent).toContain("Kavya Nair");
    expect(container.textContent).not.toContain("Aarav Deshmukh");

    // Clear filters restores full KPIs
    const clearBtn = container.querySelector(".reg-revenue-clear-btn");
    await act(async () => {
      clearBtn.click();
    });

    expect(findKpiValue(container, "Total Collected")).toBe("Rs 2,500");
    expect(container.textContent).toContain("Computed from 8 filtered records");
    expect(container.textContent).toContain("8 Items");

    // Search by receipt number
    const searchInput = container.querySelector('input[aria-label*="Search by student"]');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      ).set;
      setter.call(searchInput, "REG-WAIVE-002");
      searchInput.dispatchEvent(new Event("input", { bubbles: true }));
      searchInput.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(findKpiValue(container, "Total Collected")).toBe("Rs 0");
    expect(findKpiValue(container, "Waived Count")).toBe("1");
    expect(container.textContent).toContain("Sneha Kulkarni");
  });

  it("shows Receipt download button only for SUCCESSFUL, PARTIALLY_REFUNDED, REFUNDED, WAIVED and triggers blob download", async () => {
    mockApiGet.mockImplementation((url) => {
      if (url === "/admin/payments/registration-report") {
        return Promise.resolve({
          data: { summary: {}, payments: SAMPLE_PAYMENTS },
        });
      }
      if (url === "/admin/payments/registration-receipt/pay-1") {
        return Promise.resolve({
          data: new Blob(["%PDF-1.4"], { type: "application/pdf" }),
        });
      }
      return Promise.resolve({ data: {} });
    });

    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => "blob:mock-receipt-url");
    URL.revokeObjectURL = vi.fn();
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    try {
      await renderPage("COLLEGE_ADMIN");

      const rows = Array.from(container.querySelectorAll("tbody tr"));
      expect(rows.length).toBe(8);

      const getReceiptBtn = (studentName) => {
        const row = rows.find((r) => r.textContent.includes(studentName));
        return row?.querySelector('button[aria-label="Download Receipt"]');
      };

      // Eligible statuses
      expect(getReceiptBtn("Aarav Deshmukh")).toBeTruthy(); // SUCCESSFUL
      expect(getReceiptBtn("Sneha Kulkarni")).toBeTruthy(); // WAIVED
      expect(getReceiptBtn("Rohan Patil")).toBeTruthy(); // PARTIALLY_REFUNDED
      expect(getReceiptBtn("Neha Rao")).toBeTruthy(); // REFUNDED

      // Non-eligible statuses
      expect(getReceiptBtn("Meera Joshi")).toBeNull(); // INITIATED
      expect(getReceiptBtn("Vikram Shinde")).toBeNull(); // FAILED
      expect(getReceiptBtn("Kavya Nair")).toBeNull(); // DISPUTED
      expect(getReceiptBtn("Arjun Verma")).toBeNull(); // CHARGED_BACK

      await act(async () => {
        getReceiptBtn("Aarav Deshmukh").click();
      });

      expect(mockApiGet).toHaveBeenCalledWith(
        "/admin/payments/registration-receipt/pay-1",
        { responseType: "blob" },
      );
      expect(URL.createObjectURL).toHaveBeenCalled();
      expect(mockToastSuccess).toHaveBeenCalledWith(
        "Registration fee receipt downloaded.",
      );
    } finally {
      clickSpy.mockRestore();
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
    }
  });

  it("renders empty state when there are no registration payments", async () => {
    mockApiGet.mockResolvedValue({
      data: {
        summary: {
          totalRecords: 0,
          totalCollected: 0,
          totalRefunded: 0,
          netCollected: 0,
        },
        payments: [],
      },
    });

    await renderPage();

    expect(container.textContent).toContain("No registration payments yet");
    expect(findKpiValue(container, "Total Collected")).toBe("Rs 0");
  });

  it("renders error state with retry and reloads report when retried", async () => {
    mockApiGet
      .mockRejectedValueOnce({
        response: {
          status: 500,
          data: { message: "Database timeout" },
        },
      })
      .mockResolvedValueOnce({
        data: { summary: {}, payments: [SAMPLE_PAYMENTS[0]] },
      });

    await renderPage();

    expect(container.textContent).toContain("Server Error");
    const retryBtn = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent.includes("Retry"),
    );
    expect(retryBtn).toBeTruthy();

    await act(async () => {
      retryBtn.click();
    });

    expect(mockApiGet).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("Aarav Deshmukh");
  });

  it("exposes sidebar link only for COLLEGE_ADMIN, PRINCIPAL, and ACCOUNTANT", () => {
    const targetPath = "/college-admin/reports/registration-revenue";
    const rolesWithLink = Object.entries(navigationConfig)
      .filter(([, cfg]) =>
        (cfg.sections || []).some((sec) =>
          (sec.items || []).some((item) => item.path === targetPath),
        ),
      )
      .map(([role]) => role);

    expect(rolesWithLink.sort()).toEqual(
      ["ACCOUNTANT", "COLLEGE_ADMIN", "PRINCIPAL"].sort(),
    );
    expect(rolesWithLink).not.toContain("ADMISSION_OFFICER");
    expect(rolesWithLink).not.toContain("TEACHER");
    expect(rolesWithLink).not.toContain("STUDENT");
  });
});
