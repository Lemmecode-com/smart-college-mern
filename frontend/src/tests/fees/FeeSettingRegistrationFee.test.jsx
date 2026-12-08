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

const { mockApiGet, mockApiPut } = vi.hoisted(() => ({
  mockApiGet: vi.fn(),
  mockApiPut: vi.fn(),
}));

vi.mock("../../api/axios", () => ({
  default: {
    get: (...args) => mockApiGet(...args),
    put: (...args) => mockApiPut(...args),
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
});
