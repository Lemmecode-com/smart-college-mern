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
              enabled: false,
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
          currency: "USD",
          allowManualFeeWaiver: true,
          paymentGatewayConfigured: true,
        },
      },
    });

    await act(async () => {
      root.render(<FeeSetting />);
    });

    const amountInput = container.querySelector("#reg-fee-amount");
    const feeToggle = container.querySelector("#reg-fee-enabled");
    const currencySelect = container.querySelector("#reg-fee-currency");
    const waiverToggle = container.querySelector("#reg-fee-waiver-enabled");
    expect(amountInput.value).toBe("500");
    expect(currencySelect.value).toBe("INR");

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      ).set;
      setter.call(amountInput, "750");
      amountInput.dispatchEvent(new Event("input", { bubbles: true }));
      const selectSetter = Object.getOwnPropertyDescriptor(
        window.HTMLSelectElement.prototype,
        "value",
      ).set;
      selectSetter.call(currencySelect, "USD");
      currencySelect.dispatchEvent(new Event("change", { bubbles: true }));
      feeToggle.click();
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
        currency: "USD",
        allowManualFeeWaiver: true,
      }),
    );
    expect(currencySelect.value).toBe("USD");
    expect(container.textContent).toContain(
      "Registration fee settings saved successfully.",
    );
  });

  it("keeps Stripe and Razorpay gateway actions connected to their configuration routes", async () => {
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

    const stripeCard = Array.from(container.querySelectorAll(".gateway-tab")).find(
      (button) => button.textContent.includes("Stripe"),
    );
    const razorpayCard = Array.from(container.querySelectorAll(".gateway-tab")).find(
      (button) => button.textContent.includes("Razorpay"),
    );

    await act(async () => {
      stripeCard.click();
      razorpayCard.click();
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent.includes("Configure Stripe"))
        .click();
    });

    expect(mockNavigate).toHaveBeenNthCalledWith(
      1,
      "/system-settings/stripe-configuration",
    );
    expect(mockNavigate).toHaveBeenNthCalledWith(
      2,
      "/system-settings/razorpay-configuration",
    );
    expect(mockNavigate).toHaveBeenNthCalledWith(
      3,
      "/system-settings/stripe-configuration",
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
    await act(async () => {
      container.querySelector(".configured-rule-toggle").click();
    });
    expect(container.querySelector("#rule-dept-select")).toBeTruthy();
    expect(container.querySelector("#rule-course-select")).toBeTruthy();
    expect(container.querySelector("#reg-fee-rules-master-toggle")).toBeTruthy();
    expect(container.textContent).toContain("Save Matrix Rules");
    expect(container.querySelectorAll(".fee-preview-field select")).toHaveLength(3);
    expect(container.textContent).toContain("Effective Fee");
    expect(container.querySelector(".fee-preview-result").textContent).toContain(
      "₹500",
    );

    const deptSelect = container.querySelector("#rule-dept-select");
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLSelectElement.prototype,
      "value",
    ).set;
    const searchInput = container.querySelector(
      '[aria-label="Filter configured fee rules"]',
    );
    const textSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    ).set;

    await act(async () => {
      textSetter.call(searchInput, "no matching rule");
      searchInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.textContent).toContain("Configured Fee Rules (1)");
    expect(container.textContent).toContain("No configured rules match the active filter.");
    await act(async () => {
      textSetter.call(searchInput, "");
      searchInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const departmentFilter = container.querySelector(
      '[aria-label="Filter by Department"]',
    );
    await act(async () => {
      setter.call(departmentFilter, "__ALL_DEPARTMENTS__");
      departmentFilter.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.textContent).toContain("No configured rules match the active filter.");
    await act(async () => {
      setter.call(departmentFilter, "");
      departmentFilter.dispatchEvent(new Event("change", { bubbles: true }));
    });

    await act(async () => {
      setter.call(deptSelect, "d1");
      deptSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const currentScope = container.querySelector(
      ".configured-rules-current-scope input",
    );
    await act(async () => {
      currentScope.click();
    });
    expect(container.querySelectorAll(".configured-rule-group")).toHaveLength(1);
    await act(async () => {
      currentScope.click();
    });
    await act(async () => {
      container.querySelector(".configured-rule-edit-matrix").click();
    });
    expect(deptSelect.value).toBe("d1");

    const genCell = container.querySelector("#rule-cell-GEN");
    expect(container.querySelectorAll(".fee-category-card")).toHaveLength(7);
    expect(container.textContent).toContain("All categories");
    expect(genCell.placeholder).toContain("Default ₹500");

    const previewDepartment = container.querySelector("#fee-preview-department");
    const previewCourse = container.querySelector("#fee-preview-course");
    const previewCategory = container.querySelector("#fee-preview-category");
    await act(async () => {
      setter.call(previewDepartment, "d1");
      previewDepartment.dispatchEvent(new Event("change", { bubbles: true }));
      setter.call(previewCourse, "c1");
      previewCourse.dispatchEvent(new Event("change", { bubbles: true }));
      setter.call(previewCategory, "SC");
      previewCategory.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.querySelector(".fee-preview-result").textContent).toContain(
      "₹200",
    );
    expect(container.querySelector(".fee-preview-result").textContent).toContain(
      "Department + Category Rule",
    );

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

  it("keeps configured rule groups independently collapsible", async () => {
    const rules = [
      {
        _id: "rule-group-one",
        department_id: { _id: "d1", name: "Department One" },
        course_id: null,
        category: "GEN",
        amount: 300,
        currency: "INR",
        enabled: true,
        isOrphaned: false,
      },
      {
        _id: "rule-group-two",
        department_id: { _id: "d2", name: "Department Two" },
        course_id: { _id: "c2", name: "Course Two" },
        category: "OBC",
        amount: 400,
        currency: "INR",
        enabled: true,
        isOrphaned: false,
      },
    ];

    mockApiGet.mockImplementation((url) => {
      if (url === "/admin/payment/gateways") {
        return Promise.resolve({
          data: { gateways: [{ code: "stripe", enabled: true }] },
        });
      }
      if (url === "/college/registration-fee-settings") {
        return Promise.resolve({
          data: {
            data: {
              enabled: true,
              amount: 500,
              currency: "INR",
              paymentGatewayConfigured: true,
            },
          },
        });
      }
      if (url === "/departments") {
        return Promise.resolve({ data: { data: { departments: [] } } });
      }
      if (url === "/courses") {
        return Promise.resolve({ data: { data: { courses: [] } } });
      }
      if (url === "/college/registration-fee-rules") {
        return Promise.resolve({ data: { data: { rules } } });
      }
      return Promise.resolve({ data: {} });
    });

    await act(async () => {
      root.render(<FeeSetting />);
    });

    const getGroupToggles = () =>
      Array.from(container.querySelectorAll(".configured-rule-toggle"));
    const groupToggles = getGroupToggles();
    expect(container.textContent).toContain("Configured Fee Rules (2)");
    expect(groupToggles).toHaveLength(2);
    expect(groupToggles.map((button) => button.getAttribute("aria-expanded"))).toEqual([
      "false",
      "false",
    ]);

    await act(async () => {
      groupToggles[0].click();
    });
    expect(getGroupToggles().map((button) => button.getAttribute("aria-expanded"))).toEqual([
      "true",
      "false",
    ]);

    await act(async () => {
      getGroupToggles()[1].click();
    });
    expect(getGroupToggles().map((button) => button.getAttribute("aria-expanded"))).toEqual([
      "true",
      "true",
    ]);

    await act(async () => {
      getGroupToggles()[0].click();
    });
    expect(getGroupToggles().map((button) => button.getAttribute("aria-expanded"))).toEqual([
      "false",
      "true",
    ]);

    await act(async () => {
      container.querySelector(".configured-rule-edit-matrix").click();
    });
    expect(getGroupToggles().map((button) => button.getAttribute("aria-expanded"))).toEqual([
      "false",
      "true",
    ]);
  });

  it("updates rule status styling while keeping edit and delete actions available", async () => {
    let ruleEnabled = true;
    const rule = {
      _id: "rule-toggle",
      department_id: { _id: "d1", name: "Computer Science", code: "CSE" },
      course_id: null,
      category: "GEN",
      amount: 300,
      currency: "INR",
      enabled: true,
      isOrphaned: false,
    };

    mockApiGet.mockImplementation((url) => {
      if (url === "/admin/payment/gateways") {
        return Promise.resolve({
          data: { gateways: [{ code: "stripe", enabled: true }] },
        });
      }
      if (url === "/college/registration-fee-settings") {
        return Promise.resolve({
          data: {
            data: {
              enabled: true,
              amount: 500,
              currency: "INR",
              paymentGatewayConfigured: true,
            },
          },
        });
      }
      if (url === "/departments") {
        return Promise.resolve({ data: { data: { departments: [] } } });
      }
      if (url === "/courses") {
        return Promise.resolve({ data: { data: { courses: [] } } });
      }
      if (url === "/college/registration-fee-rules") {
        return Promise.resolve({
          data: { data: { rules: [{ ...rule, enabled: ruleEnabled }] } },
        });
      }
      return Promise.resolve({ data: {} });
    });

    mockApiPut.mockImplementation((url, payload) => {
      if (url === "/college/registration-fee-rules/rule-toggle") {
        ruleEnabled = payload.enabled;
      }
      return Promise.resolve({ data: {} });
    });

    await act(async () => {
      root.render(<FeeSetting />);
    });
    await act(async () => {
      container.querySelector(".configured-rule-toggle").click();
    });

    const verifyActions = async () => {
      const row = container.querySelector(".configured-rule-row");
      expect(
        row.querySelector(".configured-rule-status").classList.contains(
          ruleEnabled ? "enabled" : "disabled",
        ),
      ).toBe(true);
      expect(row.querySelector(".action-edit")).toBeTruthy();
      expect(row.querySelector(".action-delete")).toBeTruthy();

      await act(async () => {
        row.querySelector(".action-edit").click();
      });
      expect(row.querySelector('input[aria-label="Edit amount for GEN"]')).toBeTruthy();
      await act(async () => {
        row.querySelector(".action-cancel").click();
      });

      await act(async () => {
        row.querySelector(".action-delete").click();
      });
      const dialog = container.querySelector('[role="dialog"]');
      expect(dialog).toBeTruthy();
      await act(async () => {
        Array.from(dialog.querySelectorAll("button"))
          .find((button) => button.textContent.includes("Cancel"))
          .click();
      });
    };

    expect(container.querySelector(".action-disable")).toBeTruthy();
    await verifyActions();

    await act(async () => {
      container.querySelector(".action-disable").click();
    });
    expect(mockApiPut).toHaveBeenCalledWith(
      "/college/registration-fee-rules/rule-toggle",
      { enabled: false },
    );
    expect(
      container
        .querySelector(".configured-rule-row")
        .classList.contains("is-disabled"),
    ).toBe(true);
    expect(container.querySelector(".action-enable")).toBeTruthy();
    await verifyActions();

    await act(async () => {
      container.querySelector(".action-enable").click();
    });
    expect(mockApiPut).toHaveBeenLastCalledWith(
      "/college/registration-fee-rules/rule-toggle",
      { enabled: true },
    );
    expect(
      container
        .querySelector(".configured-rule-row")
        .classList.contains("is-disabled"),
    ).toBe(false);
    expect(container.querySelector(".action-disable")).toBeTruthy();
    await verifyActions();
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
