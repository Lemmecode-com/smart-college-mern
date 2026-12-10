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

vi.mock("../../hooks/useRole", () => ({
  default: () => ({
    canEdit: () => true,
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

describe("PendingApprovals — Registration Fee Queue & Maker Waiver (#608)", () => {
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

  it("shows fee queue tabs, disables approve on unpaid applicant, and submits maker waiver", async () => {
    mockApiGet.mockImplementation((url) => {
      if (url === "/students/registered") {
        return Promise.resolve({ data: { data: [] } });
      }
      if (url === "/students/registered?status=PENDING_PAYMENT") {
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
    mockApiGet.mockImplementation((url) => {
      if (url === "/students/registered") {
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
          },
        });
      }
      if (url === "/students/registered?status=ALL&limit=200") {
        return Promise.resolve({
          data: {
            data: [
              {
                _id: "stud_ready_1",
                status: "PENDING",
                department_id: { name: "IT" },
                course_id: { name: "B.Sc IT" },
                admissionYear: 2026,
              },
              {
                _id: "stud_waiver_1",
                status: "PENDING_PAYMENT",
                department_id: { name: "CS" },
                course_id: { name: "B.Tech" },
                admissionYear: 2026,
                registrationPayment: { waiver: { status: "PENDING_APPROVAL" } },
              },
            ],
          },
        });
      }
      if (url === "/students/registered?status=ALL&waiverStatus=PENDING_APPROVAL") {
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
        },
      });
    });

    expect(container.querySelector('[aria-busy="false"]')).toBeTruthy();
    expect(container.textContent).toContain("Kiran Waiver");
    expect(container.textContent).toContain("Fee Waiver Approval Queue");
  });
});
