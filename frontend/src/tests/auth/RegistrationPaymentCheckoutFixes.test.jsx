import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import RegistrationPaymentSuccess from "../../pages/auth/RegistrationPaymentSuccess";
import RegistrationPaymentCheckout from "../../components/RegistrationPaymentCheckout";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const mockNavigate = vi.fn();
vi.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
}));

const mockPublicGet = vi.fn();
const mockPublicPost = vi.fn();
vi.mock("../../api/publicAxios", () => ({
  default: {
    get: (...args) => mockPublicGet(...args),
    post: (...args) => mockPublicPost(...args),
  },
}));

describe("Registration Payment Checkout & Stripe Success Fixes", () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.clearAllMocks();
    sessionStorage.clear();
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("shows Download PDF Receipt button on Stripe success without sessionStorage and requests receipt with sessionId", async () => {
    window.history.replaceState(
      {},
      "",
      "/registration-payment/success?paymentId=pay123&session_id=cs_live_test_999",
    );

    mockPublicPost.mockResolvedValueOnce({
      data: {
        data: {
          payment: {
            _id: "pay123",
            status: "SUCCESSFUL",
            receiptNumber: "RCPT-REG-999",
            transactionId: "pi_999",
          },
          student: {
            fullName: "Riya Sharma",
            email: "riya@example.com",
          },
        },
      },
    });
    mockPublicGet.mockResolvedValueOnce({
      data: new Blob(["%PDF-1.4"], { type: "application/pdf" }),
    });
    window.URL.createObjectURL = vi.fn(() => "blob:mock-url");
    window.URL.revokeObjectURL = vi.fn();

    await act(async () => {
      root.render(<RegistrationPaymentSuccess />);
    });

    const downloadBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent.includes("Download PDF Receipt"),
    );
    expect(downloadBtn).toBeTruthy();

    await act(async () => {
      downloadBtn.click();
    });

    expect(mockPublicGet).toHaveBeenCalledWith(
      "/public/registration-fee/pay123/receipt",
      expect.objectContaining({
        params: { sessionId: "cs_live_test_999" },
        responseType: "blob",
      }),
    );
  });

  it("displays actual student.status when settled and APPROVED instead of hardcoded PENDING", async () => {
    await act(async () => {
      root.render(
        <RegistrationPaymentCheckout
          paymentId="pay_approved"
          token="tok_approved"
          initialPayment={{
            _id: "pay_approved",
            status: "SUCCESSFUL",
            amount: 500,
            currency: "INR",
          }}
          initialStudent={{
            fullName: "Riya Sharma",
            email: "riya@example.com",
            status: "APPROVED",
          }}
          initialCollege={{ name: "Novaa College", code: "NOV01" }}
          initialPaymentOptions={{ gateways: [], hasActiveGateway: false }}
        />,
      );
    });

    expect(container.textContent).toContain("APPROVED");
    expect(container.textContent).not.toContain("PENDING (Admin Approval Queue)");
  });
});
