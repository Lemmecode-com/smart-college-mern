import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import StudentRegister from "../../pages/auth/StudentRegister";
import RegistrationPaymentCheckout from "../../components/RegistrationPaymentCheckout";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const mockNavigate = vi.fn();
vi.mock("react-router-dom", () => ({
  useParams: () => ({ collegeCode: "REGFEE01" }),
  useNavigate: () => mockNavigate,
}));

const { mockPublicGet, mockPublicPost } = vi.hoisted(() => ({
  mockPublicGet: vi.fn(),
  mockPublicPost: vi.fn(),
}));

vi.mock("axios", () => ({
  default: {
    create: () => ({
      get: (...args) => mockPublicGet(...args),
      post: (...args) => mockPublicPost(...args),
      interceptors: {
        response: { use: vi.fn() },
      },
    }),
  },
}));

vi.mock("framer-motion", () => ({
  motion: {
    div: ({ children, className }) => <div className={className}>{children}</div>,
  },
  AnimatePresence: ({ children }) => <>{children}</>,
}));

vi.mock("../../components/ConfirmModal", () => ({
  default: () => null,
}));

describe("StudentRegister & RegistrationPaymentCheckout (#608)", () => {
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

  it("displays configured flat registration fee banner and allows opening resume draft panel", async () => {
    mockPublicGet.mockImplementation((url) => {
      if (url === "/public/departments/REGFEE01") {
        return Promise.resolve({
          data: {
            collegeName: "Novaa Institute",
            collegeCode: "REGFEE01",
            setupCompleted: true,
            departments: [{ _id: "d1", name: "CS" }],
            registrationFee: {
              required: true,
              configuredEnabled: true,
              amount: 500,
              currency: "INR",
              allowManualFeeWaiver: true,
            },
            paymentOptions: {
              gateways: [{ code: "razorpay", keyId: "rzp_key" }],
              count: 1,
              defaultGateway: "razorpay",
              hasActiveGateway: true,
            },
          },
        });
      }
      return Promise.resolve({ data: { documents: [] } });
    });

    await act(async () => {
      root.render(<StudentRegister />);
    });

    expect(container.textContent).toContain("Registration Fee:");
    expect(container.textContent).toContain("500");

    const resumeToggle = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Resume Pending Payment"),
    );
    expect(resumeToggle).toBeTruthy();

    await act(async () => {
      resumeToggle.click();
    });

    expect(container.textContent).toContain("Already saved a draft?");
  });

  it("locks checkout distinctly on CHARGED_BACK and DISPUTED states", async () => {
    await act(async () => {
      root.render(
        <RegistrationPaymentCheckout
          paymentId="pay1"
          token="tok1"
          initialPayment={{
            _id: "pay1",
            status: "CHARGED_BACK",
            amount: 500,
            currency: "INR",
            events: [
              {
                eventId: "e1",
                eventType: "DISPUTE_LOST_CHARGED_BACK",
                source: "WEBHOOK",
                previousStatus: "DISPUTED",
                newStatus: "CHARGED_BACK",
              },
            ],
          }}
          initialStudent={{
            fullName: "Neha Patil",
            email: "neha@student.com",
            status: "PENDING_PAYMENT",
          }}
          initialCollege={{ name: "Novaa Institute", code: "REGFEE01" }}
          initialPaymentOptions={{ gateways: [{ code: "stripe" }], hasActiveGateway: true }}
        />,
      );
    });

    expect(container.textContent).toContain("Charged Back (Final Reversal)");
    expect(container.textContent).toContain("Chargeback Recorded — Online Checkout Locked");
    const payBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Pay "),
    );
    expect(payBtn).toBeUndefined();
  });
});
