import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { AuthContext } from "../../auth/AuthContext";
import PendingApprovals from "../../pages/dashboard/College-Admin/PendingApprovals";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const mockNavigate = vi.fn();
vi.mock("react-router-dom", () => ({
  Navigate: ({ to }) => <div>Redirected to {to}</div>,
  useNavigate: () => mockNavigate,
  Link: ({ children, to }) => <a href={to}>{children}</a>,
}));

const { mockApiGet, mockApiPost } = vi.hoisted(() => ({
  mockApiGet: vi.fn(),
  mockApiPost: vi.fn(),
}));

vi.mock("../../api/axios", () => ({
  default: {
    get: (...args) => mockApiGet(...args),
    post: (...args) => mockApiPost(...args),
    put: vi.fn(),
  },
}));

let mockCanEditStudents = true;
vi.mock("../../hooks/useRole", () => ({
  default: () => ({
    canEdit: () => mockCanEditStudents,
  }),
}));

vi.mock("react-toastify", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
  },
}));

describe("PendingApprovals — Registration Fee Queue & Maker Waiver (#608 / #613)", () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mockCanEditStudents = true;
    vi.clearAllMocks();
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("shows fee queue tabs, disables approve on unpaid applicant, and submits maker waiver", async () => {
    mockApiGet.mockImplementation((url, config) => {
      if (url === "/students/registered-summary") {
        return Promise.resolve({
          data: {
            data: {
              counts: { READY: 0, AWAITING_PAYMENT: 1, WAIVER_PENDING: 0, DISPUTE_HOLD: 0 },
              stats: { total: 1, byDepartment: { CS: 1 }, byCourse: { "B.Tech": 1 }, byYear: { 2026: 1 } },
            },
          },
        });
      }
      if (url === "/students/registered" && config?.params?.queue === "AWAITING_PAYMENT") {
        return Promise.resolve({
          data: {
            data: [
              {
                _id: "stud_unpaid_1",
                fullName: "Rohan Unpaid",
                email: "rohan@test.com",
                status: "PENDING_PAYMENT",
                registrationFeeStatus: "PENDING_PAYMENT",
                department_id: { name: "CS" },
                course_id: { name: "B.Tech" },
                admissionYear: 2026,
                documentSummary: { status: "ALL_VERIFIED", uploadedRequired: 1, totalRequired: 1 },
                registrationPayment: {
                  _id: "pay_1",
                  amount: 500,
                  currency: "INR",
                  status: "INITIATED",
                  feeConfigSnapshot: { allowManualFeeWaiver: true },
                  waiver: { status: "NONE" },
                },
              },
            ],
            pagination: { page: 1, limit: 10, total: 1, pages: 1, hasMore: false },
          },
        });
      }
      return Promise.resolve({ data: { data: [] } });
    });

    mockApiPost.mockResolvedValue({ data: { success: true } });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { id: "u1", role: "COLLEGE_ADMIN" } }}>
          <PendingApprovals />
        </AuthContext.Provider>,
      );
    });

    const awaitingTab = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Awaiting Fee Payment"),
    );
    expect(awaitingTab).toBeTruthy();

    await act(async () => {
      awaitingTab.click();
    });

    // Header and tabs stay mounted (no full-page unmount/flicker) and table title updates
    expect(container.textContent).toContain("Pending Student Approvals");
    expect(container.textContent).toContain("Rohan Unpaid");
    expect(container.textContent).toContain("Awaiting Payment");

    const approveBtn = container.querySelector('button[aria-label="Approve Student"]');
    expect(approveBtn).toBeTruthy();
    expect(approveBtn.disabled).toBe(true);

    const waiverBtn = container.querySelector('button[aria-label="Request Waiver"]');
    expect(waiverBtn).toBeTruthy();

    await act(async () => {
      waiverBtn.click();
    });

    expect(container.textContent).toContain("Request Registration Fee Waiver");

    const textarea = container.querySelector("textarea");
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype,
        "value",
      ).set;
      setter.call(textarea, "Verified national merit scholarship exemption document");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const submitBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Submit Waiver Request"),
    );
    await act(async () => {
      submitBtn.click();
    });

    expect(mockApiPost).toHaveBeenCalledWith(
      "/students/stud_unpaid_1/registration-waiver/request",
      {
        reasonCategory: "ECONOMIC_HARDSHIP",
        reasonDetails: "Verified national merit scholarship exemption document",
      },
    );
  });

  it("keeps stats cards, tabs, and toolbar mounted during tab switches without full-page reload", async () => {
    let resolveWaiverFetch;
    mockApiGet.mockImplementation((url, config) => {
      if (url === "/students/registered-summary") {
        return Promise.resolve({
          data: {
            data: {
              counts: { READY: 1, AWAITING_PAYMENT: 0, WAIVER_PENDING: 1, DISPUTE_HOLD: 0 },
              stats: {
                total: 2,
                byDepartment: { IT: 1, CS: 1 },
                byCourse: { "B.Sc IT": 1, "B.Tech": 1 },
                byYear: { 2026: 2 },
              },
            },
          },
        });
      }
      if (url === "/students/registered" && config?.params?.queue === "READY") {
        return Promise.resolve({
          data: {
            data: [
              {
                _id: "stud_ready_1",
                fullName: "Meera Ready",
                email: "meera@test.com",
                status: "PENDING",
                registrationFeeStatus: "PAID",
                department_id: { name: "IT" },
                course_id: { name: "B.Sc IT" },
                admissionYear: 2026,
                documentSummary: { status: "ALL_VERIFIED", uploadedRequired: 1, totalRequired: 1 },
              },
            ],
            pagination: { page: 1, limit: 10, total: 1, pages: 1, hasMore: false },
          },
        });
      }
      if (url === "/students/registered" && config?.params?.queue === "WAIVER_PENDING") {
        return new Promise((resolve) => {
          resolveWaiverFetch = resolve;
        });
      }
      return Promise.resolve({ data: { data: [] } });
    });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { id: "u1", role: "COLLEGE_ADMIN" } }}>
          <PendingApprovals />
        </AuthContext.Provider>,
      );
    });

    const tablist = container.querySelector('[role="tablist"]');
    expect(tablist).toBeTruthy();
    expect(container.textContent).toContain("Pending Approvals");
    expect(container.textContent).toContain("Meera Ready");

    const waiverTab = Array.from(container.querySelectorAll('[role="tab"]')).find((b) =>
      b.textContent.includes("Waiver Pending"),
    );
    expect(waiverTab.textContent).toContain("1");

    await act(async () => {
      waiverTab.click();
    });

    // While in-flight, tabs, stats cards, and search bar MUST stay mounted (no full-page spinner)
    expect(container.textContent).not.toContain("Loading pending approvals...");
    expect(container.querySelector('[role="tablist"]')).toBeTruthy();
    expect(container.querySelector('input[aria-label="Search pending students"]')).toBeTruthy();
    expect(container.querySelector('[aria-busy="true"]')).toBeTruthy();

    await act(async () => {
      resolveWaiverFetch({
        data: {
          data: [
            {
              _id: "stud_waiver_1",
              fullName: "Kiran Waiver",
              email: "kiran@test.com",
              status: "PENDING_PAYMENT",
              registrationFeeStatus: "WAIVER_PENDING",
              department_id: { name: "CS" },
              course_id: { name: "B.Tech" },
              admissionYear: 2026,
              documentSummary: { status: "ALL_VERIFIED", uploadedRequired: 1, totalRequired: 1 },
              registrationPayment: {
                _id: "pay_w1",
                amount: 500,
                currency: "INR",
                waiver: { status: "PENDING_APPROVAL" },
              },
            },
          ],
          pagination: { page: 1, limit: 10, total: 1, pages: 1, hasMore: false },
        },
      });
    });

    expect(container.querySelector('[aria-busy="false"]')).toBeTruthy();
    expect(container.textContent).toContain("Kiran Waiver");
    expect(container.textContent).toContain("Fee Waiver Approval Queue");
  });

  it("hides Waiver button when registrationPayment is missing, disputeHold is true, waiver is APPROVED, or user lacks edit rights", async () => {
    mockApiGet.mockImplementation((url) => {
      if (url === "/college/registration-fee-settings") {
        return Promise.resolve({ data: { data: { allowManualFeeWaiver: true } } });
      }
      if (url === "/students/registered-summary") {
        return Promise.resolve({
          data: {
            data: {
              counts: { READY: 0, AWAITING_PAYMENT: 4, WAIVER_PENDING: 0, DISPUTE_HOLD: 0 },
              stats: { total: 4, byDepartment: {}, byCourse: {}, byYear: {} },
            },
          },
        });
      }
      if (url === "/students/registered") {
        return Promise.resolve({
          data: {
            data: [
              {
                _id: "s_no_pay",
                fullName: "No Payment Record",
                email: "nopay@test.com",
                status: "PENDING_PAYMENT",
                registrationFeeStatus: "PENDING",
                disputeHold: false,
                registrationPayment: null,
              },
              {
                _id: "s_dispute",
                fullName: "Dispute Student",
                email: "disp@test.com",
                status: "PENDING_PAYMENT",
                registrationFeeStatus: "PENDING",
                disputeHold: true,
                registrationPayment: { _id: "p2", status: "INITIATED", waiver: { status: "NONE" } },
              },
              {
                _id: "s_approved_waiver",
                fullName: "Already Approved Waiver",
                email: "appw@test.com",
                status: "PENDING_PAYMENT",
                registrationFeeStatus: "PENDING",
                disputeHold: false,
                registrationPayment: { _id: "p3", status: "INITIATED", waiver: { status: "APPROVED" } },
              },
              {
                _id: "s_eligible",
                fullName: "Eligible Student",
                email: "elig@test.com",
                status: "PENDING_PAYMENT",
                registrationFeeStatus: "PENDING_PAYMENT",
                disputeHold: false,
                registrationPayment: {
                  _id: "p4",
                  status: "INITIATED",
                  feeConfigSnapshot: { allowManualFeeWaiver: true },
                  waiver: { status: "NONE" },
                },
              },
            ],
            pagination: { page: 1, limit: 10, total: 4, pages: 1, hasMore: false },
          },
        });
      }
      return Promise.resolve({ data: { data: [] } });
    });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { id: "u1", role: "COLLEGE_ADMIN" } }}>
          <PendingApprovals />
        </AuthContext.Provider>,
      );
    });

    const awaitingTab = Array.from(container.querySelectorAll('[role="tab"]')).find((b) =>
      b.textContent.includes("Awaiting Fee Payment"),
    );
    await act(async () => {
      awaitingTab.click();
    });

    const waiverBtns = container.querySelectorAll('button[aria-label="Request Waiver"]');
    expect(waiverBtns.length).toBe(1);

    // Without edit rights (e.g. Principal), Waiver button is hidden even for eligible rows
    mockCanEditStudents = false;
    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { id: "p1", role: "PRINCIPAL" } }}>
          <PendingApprovals />
        </AuthContext.Provider>,
      );
    });

    expect(container.querySelectorAll('button[aria-label="Request Waiver"]').length).toBe(0);
  });

  it("prevents duplicate waiver submission while request is in flight", async () => {
    let resolvePost;
    mockApiGet.mockImplementation((url) => {
      if (url === "/college/registration-fee-settings") {
        return Promise.resolve({ data: { data: { allowManualFeeWaiver: true } } });
      }
      if (url === "/students/registered-summary") {
        return Promise.resolve({
          data: {
            data: {
              counts: { READY: 0, AWAITING_PAYMENT: 1, WAIVER_PENDING: 0, DISPUTE_HOLD: 0 },
              stats: { total: 1, byDepartment: {}, byCourse: {}, byYear: {} },
            },
          },
        });
      }
      return Promise.resolve({
        data: {
          data: [
            {
              _id: "stud_inflight",
              fullName: "Inflight Student",
              email: "inflight@test.com",
              status: "PENDING_PAYMENT",
              registrationFeeStatus: "PENDING_PAYMENT",
              registrationPayment: {
                _id: "pay_inf",
                amount: 500,
                currency: "INR",
                status: "INITIATED",
                feeConfigSnapshot: { allowManualFeeWaiver: true },
                waiver: { status: "NONE" },
              },
            },
          ],
          pagination: { page: 1, limit: 10, total: 1, pages: 1, hasMore: false },
        },
      });
    });

    mockApiPost.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePost = resolve;
        }),
    );

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { id: "u1", role: "COLLEGE_ADMIN" } }}>
          <PendingApprovals />
        </AuthContext.Provider>,
      );
    });

    const awaitingTab = Array.from(container.querySelectorAll('[role="tab"]')).find((b) =>
      b.textContent.includes("Awaiting Fee Payment"),
    );
    await act(async () => {
      awaitingTab.click();
    });

    await act(async () => {
      container.querySelector('button[aria-label="Request Waiver"]').click();
    });

    const textarea = container.querySelector("textarea");
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype,
        "value",
      ).set;
      setter.call(textarea, "Valid justification for scholarship waiver");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const form = container.querySelector("form");
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(mockApiPost).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolvePost({ data: { success: true } });
    });
  });
});
