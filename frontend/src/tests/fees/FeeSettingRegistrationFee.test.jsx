import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import FeeSetting from "../../pages/dashboard/College-Admin/SystemSetting/FeeSetting";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const mockNavigate = vi.fn();
vi.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
  Link: ({ children, to }) => <a href={to}>{children}</a>,
}));

const { mockApiGet, mockApiPut, mockApiDelete } = vi.hoisted(() => ({
  mockApiGet: vi.fn(),
  mockApiPut: vi.fn(),
  mockApiDelete: vi.fn(),
}));

vi.mock("../../api/axios", () => ({
  default: {
    get: (...args) => mockApiGet(...args),
    put: (...args) => mockApiPut(...args),
    delete: (...args) => mockApiDelete(...args),
  },
}));

vi.mock("react-toastify", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe("FeeSetting — Phase 1 Flat Registration Fee Settings (#608)", () => {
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

  it("blocks enabling registration fee toggle when no payment gateway is active", async () => {
    mockApiGet.mockImplementation((url) => {
      if (url === "/admin/payment/gateways") {
        return Promise.resolve({ data: { gateways: [] } });
      }
      if (url === "/college/registration-fee-settings") {
        return Promise.resolve({
          data: {
            data: {
              enabled: false,
              amount: 0,
              currency: "INR",
              allowManualFeeWaiver: false,
              paymentGatewayConfigured: false,
            },
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    await act(async () => {
      root.render(<FeeSetting />);
    });

    const toggle = container.querySelector("#reg-fee-enabled");
    expect(toggle).toBeTruthy();
    expect(toggle.disabled).toBe(true);
    expect(container.textContent).toContain(
      "Configure and activate at least one payment gateway",
    );
  });

  it("loads existing policy and saves flat registration fee configuration via PUT", async () => {
    mockApiGet.mockImplementation((url) => {
      if (url === "/admin/payment/gateways") {
        return Promise.resolve({
          data: { gateways: [{ code: "razorpay", enabled: true }] },
        });
      }
      if (url === "/college/registration-fee-settings") {
        return Promise.resolve({
          data: {
            data: {
              enabled: true,
              amount: 500,
              currency: "INR",
              allowManualFeeWaiver: false,
              paymentGatewayConfigured: true,
            },
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    mockApiPut.mockResolvedValue({
      data: {
        data: {
          enabled: true,
          amount: 750,
          currency: "INR",
          allowManualFeeWaiver: true,
          paymentGatewayConfigured: true,
        },
      },
    });

    await act(async () => {
      root.render(<FeeSetting />);
    });

    const amountInput = container.querySelector("#reg-fee-amount");
    const waiverToggle = container.querySelector("#reg-fee-waiver-enabled");
    expect(amountInput.value).toBe("500");

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      ).set;
      setter.call(amountInput, "750");
      amountInput.dispatchEvent(new Event("input", { bubbles: true }));
      waiverToggle.click();
    });

    const saveBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Save Registration Fee"),
    );

    await act(async () => {
      saveBtn.click();
    });

    expect(mockApiPut).toHaveBeenCalledWith(
      "/college/registration-fee-settings",
      expect.objectContaining({
        enabled: true,
        amount: 750,
        currency: "INR",
        allowManualFeeWaiver: true,
      }),
    );
    expect(container.textContent).toContain(
      "Registration fee settings saved successfully.",
    );
  });

  it("saves Department / Course / Category matrix rules via bulk PUT and deletes with confirm dialog", async () => {
    const existingRule = {
      _id: "rule1",
      department_id: { _id: "d1", name: "Computer Science", code: "CSE" },
      course_id: null,
      category: "SC",
      amount: 200,
      currency: "INR",
      enabled: true,
      isOrphaned: false,
    };

    mockApiGet.mockImplementation((url) => {
      if (url === "/admin/payment/gateways") {
        return Promise.resolve({
          data: { gateways: [{ code: "razorpay", enabled: true }] },
        });
      }
      if (url === "/college/registration-fee-settings") {
        return Promise.resolve({
          data: {
            data: {
              enabled: true,
              amount: 500,
              currency: "INR",
              allowManualFeeWaiver: false,
              paymentGatewayConfigured: true,
            },
          },
        });
      }
      if (url === "/departments") {
        return Promise.resolve({
          data: {
            data: {
              departments: [{ _id: "d1", name: "Computer Science", code: "CSE" }],
            },
          },
        });
      }
      if (url === "/courses") {
        return Promise.resolve({
          data: {
            data: {
              courses: [
                {
                  _id: "c1",
                  name: "B.Tech CSE",
                  code: "BTCSE",
                  department_id: "d1",
                },
              ],
            },
          },
        });
      }
      if (url === "/college/registration-fee-rules") {
        return Promise.resolve({
          data: { data: { rules: [existingRule] } },
        });
      }
      return Promise.resolve({ data: {} });
    });

    mockApiPut.mockResolvedValue({ data: { data: { rules: [existingRule] } } });
    mockApiDelete.mockResolvedValue({ data: { data: { deletedId: "rule1" } } });

    await act(async () => {
      root.render(<FeeSetting />);
    });

    expect(container.textContent).toContain("Department / Course / Category wise fees");
    expect(container.textContent).toContain("Computer Science");

    const deptSelect = container.querySelector("#rule-dept-select");
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLSelectElement.prototype,
      "value",
    ).set;

    await act(async () => {
      setter.call(deptSelect, "d1");
      deptSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });

    const genCell = container.querySelector("#rule-cell-GEN");
    expect(genCell.placeholder).toContain("Default ₹500");

    const inputSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    ).set;

    await act(async () => {
      inputSetter.call(genCell, "650");
      genCell.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const saveMatrixBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Save Matrix Rules"),
    );

    await act(async () => {
      saveMatrixBtn.click();
    });

    expect(mockApiPut).toHaveBeenCalledWith(
      "/college/registration-fee-rules/bulk",
      expect.objectContaining({
        rules: expect.arrayContaining([
          expect.objectContaining({
            department_id: "d1",
            course_id: null,
            category: "GEN",
            amount: 650,
            currency: "INR",
          }),
        ]),
      }),
    );

    const deleteBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.trim() === "Delete",
    );
    await act(async () => {
      deleteBtn.click();
    });

    const dialog = container.querySelector('[role="dialog"]');
    expect(dialog).toBeTruthy();

    const confirmDeleteBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Confirm Delete"),
    );
    await act(async () => {
      confirmDeleteBtn.click();
    });

    expect(mockApiDelete).toHaveBeenCalledWith("/college/registration-fee-rules/rule1");
  });

  it("toggles enableRuleOverrides master switch non-destructively via PUT", async () => {
    mockApiGet.mockImplementation((url) => {
      if (url === "/admin/payment/gateways") {
        return Promise.resolve({
          data: { gateways: [{ code: "razorpay", enabled: true }] },
        });
      }
      if (url === "/college/registration-fee-settings") {
        return Promise.resolve({
          data: {
            data: {
              enabled: true,
              amount: 500,
              currency: "INR",
              allowManualFeeWaiver: false,
              enableRuleOverrides: true,
              paymentGatewayConfigured: true,
            },
          },
        });
      }
      if (url === "/college/registration-fee-rules") {
        return Promise.resolve({
          data: { data: { rules: [] } },
        });
      }
      return Promise.resolve({ data: {} });
    });

    mockApiPut.mockResolvedValue({
      data: {
        data: {
          enabled: true,
          amount: 500,
          currency: "INR",
          allowManualFeeWaiver: false,
          enableRuleOverrides: false,
          paymentGatewayConfigured: true,
        },
      },
    });

    await act(async () => {
      root.render(<FeeSetting />);
    });

    const masterToggle = container.querySelector("#reg-fee-rules-master-toggle");
    expect(masterToggle).toBeTruthy();
    expect(masterToggle.checked).toBe(true);
    expect(container.textContent).toContain("Rules Active");

    await act(async () => {
      masterToggle.click();
    });

    expect(mockApiPut).toHaveBeenCalledWith(
      "/college/registration-fee-settings",
      { enableRuleOverrides: false },
    );
    expect(masterToggle.checked).toBe(false);
    expect(container.textContent).toContain("Rules Paused (Using Default)");
    expect(container.textContent).toContain(
      "Department, course, and category rules are currently paused.",
    );
  });
});
