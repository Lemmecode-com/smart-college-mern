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

  it("shows the compact email-only payment-link request for required fees", async () => {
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

    expect(container.textContent).toContain("Application Fee:");
    expect(container.textContent).toContain("You can pay online after filling out the form.");
    expect(container.textContent).toContain("500");

    const resumeToggle = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Already applied? Get your payment link"),
    );
    expect(resumeToggle).toBeTruthy();

    await act(async () => {
      resumeToggle.click();
    });

    const resumeEmail = container.querySelector("#resumeEmail");
    expect(resumeEmail.name).toBe("resumeEmail");
    expect(resumeEmail.autocomplete).toBe("off");
    expect(container.querySelector("#registration-resume-password")).toBeNull();
    expect(container.textContent).not.toContain("email and password");
    const emailRow = resumeEmail.closest(
      ".registration-resume-request__email-row",
    );
    const emailControl = emailRow.querySelector(
      ".registration-resume-request__email-control",
    );
    const sendLinkButton = emailRow.querySelector(
      ".registration-resume-request__button",
    );
    expect(emailRow.contains(sendLinkButton)).toBe(true);
    expect(emailRow.querySelector(".registration-resume-request__validation-error"))
      .toBeNull();

    await act(async () => {
      sendLinkButton.click();
    });

    let validationMessage = emailControl.querySelector(
      ".registration-resume-request__validation-error",
    );
    expect(validationMessage.textContent).toContain(
      "Please enter the email address used for your application.",
    );
    expect(validationMessage.parentElement).toBe(emailControl);
    expect(emailRow.contains(sendLinkButton)).toBe(true);

    const registrationPassword = container.querySelector('input[name="password"]');
    expect(registrationPassword.autocomplete).toBe("new-password");
    expect(registrationPassword.id).toBeTruthy();

    const inputSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    ).set;
    await act(async () => {
      inputSetter.call(resumeEmail, "invalid-email");
      resumeEmail.dispatchEvent(new Event("input", { bubbles: true }));
    });

    validationMessage = emailControl.querySelector(
      ".registration-resume-request__validation-error",
    );
    expect(validationMessage.textContent).toContain(
      "Please enter a valid email address.",
    );
    expect(validationMessage.parentElement).toBe(emailControl);
    expect(emailRow.contains(sendLinkButton)).toBe(true);

    await act(async () => {
      inputSetter.call(resumeEmail, "test@student.com");
      resumeEmail.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(
      emailControl.querySelector(".registration-resume-request__validation-error"),
    ).toBeNull();

    mockPublicPost.mockResolvedValueOnce({ data: {} });

    await act(async () => {
      sendLinkButton.click();
    });

    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(container.textContent).toContain(
      "If an application is waiting for payment, we have emailed a link to that address.",
    );
    expect(container.textContent).toContain("Check your spam folder");

    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent.trim() === "Close")
        .click();
    });

    expect(container.querySelector("#resumeEmail")).toBeNull();
  });

  it("blocks registration early when a required fee has no active gateway", async () => {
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
            },
            paymentOptions: { gateways: [], count: 0, hasActiveGateway: false },
          },
        });
      }
      return Promise.resolve({ data: { documents: [] } });
    });

    await act(async () => {
      root.render(<StudentRegister />);
    });

    expect(container.textContent).toContain(
      "no payment gateway is currently active",
    );
    expect(container.querySelector(".sr-stepper")).toBeNull();
    expect(container.textContent).not.toContain("You can pay online after filling out the form.");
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

  it("offers Continue Ongoing Stripe Checkout and Cancel Unpaid Attempt & Retry on active PROCESSING", async () => {
    const futureExpiry = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    mockPublicPost.mockResolvedValueOnce({
      data: {
        data: {
          alreadyPaid: false,
          settled: false,
          cancelled: true,
          payment: {
            _id: "pay2",
            status: "CANCELLED",
            amount: 500,
            currency: "INR",
            events: [],
          },
        },
      },
    });

    await act(async () => {
      root.render(
        <RegistrationPaymentCheckout
          paymentId="pay2"
          token="tok2"
          initialPayment={{
            _id: "pay2",
            status: "PROCESSING",
            amount: 500,
            currency: "INR",
            paymentGateway: "STRIPE",
            activeCheckoutUrl: "https://checkout.stripe.test/ongoing-123",
            activeAttemptExpiresAt: futureExpiry,
            events: [],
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

    const continueLink = Array.from(container.querySelectorAll("a")).find((a) =>
      a.textContent.includes("Continue Ongoing Stripe Checkout"),
    );
    expect(continueLink).toBeTruthy();
    expect(continueLink.getAttribute("href")).toBe("https://checkout.stripe.test/ongoing-123");

    const payBtnBefore = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Pay ₹500 Now"),
    );
    expect(payBtnBefore.disabled).toBe(true);

    const cancelBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Cancel Unpaid Attempt & Retry"),
    );
    expect(cancelBtn).toBeTruthy();

    await act(async () => {
      cancelBtn.click();
    });

    expect(mockPublicPost).toHaveBeenCalledWith(
      "/public/registration-fee/pay2/cancel-attempt",
      { token: "tok2" },
    );
    const payBtnAfter = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Pay ₹500 Now"),
    );
    expect(payBtnAfter.disabled).toBe(false);
  });

  it("keeps Pay button enabled when PROCESSING attempt has already expired", async () => {
    const pastExpiry = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    await act(async () => {
      root.render(
        <RegistrationPaymentCheckout
          paymentId="pay3"
          token="tok3"
          initialPayment={{
            _id: "pay3",
            status: "PROCESSING",
            amount: 500,
            currency: "INR",
            paymentGateway: "STRIPE",
            activeCheckoutUrl: "https://checkout.stripe.test/expired-123",
            activeAttemptExpiresAt: pastExpiry,
            events: [],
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

    const payBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Pay ₹500 Now"),
    );
    expect(payBtn.disabled).toBe(false);
  });

  it("shows awaiting-capture instead of success when Razorpay verify returns processing", async () => {
    const onPaid = vi.fn();
    let rzpHandler = null;
    window.Razorpay = class {
      constructor(opts) {
        rzpHandler = opts.handler;
      }
      open() {}
      on() {}
    };
    mockPublicPost.mockImplementation((url) => {
      if (url.includes("/verify/razorpay")) {
        return Promise.resolve({
          data: {
            data: {
              alreadyPaid: false,
              settled: false,
              processing: true,
              payment: {
                _id: "pay4",
                status: "PROCESSING",
                amount: 500,
                currency: "INR",
                events: [],
              },
            },
          },
        });
      }
      if (url.includes("/mark-client-state")) {
        return Promise.resolve({
          data: {
            data: {
              payment: {
                _id: "pay4",
                status: "PROCESSING",
                amount: 500,
                currency: "INR",
                events: [],
              },
            },
          },
        });
      }
      if (url.includes("/checkout")) {
        return Promise.resolve({
          data: {
            data: {
              gateway: "RAZORPAY",
              keyId: "rzp_key",
              orderId: "order_pay4",
              amount: 50000,
              currency: "INR",
              prefill: {},
            },
          },
        });
      }
      return Promise.resolve({ data: { data: {} } });
    });

    await act(async () => {
      root.render(
        <RegistrationPaymentCheckout
          paymentId="pay4"
          token="tok4"
          onPaid={onPaid}
          initialPayment={{
            _id: "pay4",
            status: "INITIATED",
            amount: 500,
            currency: "INR",
            events: [],
          }}
          initialStudent={{
            fullName: "Neha Patil",
            email: "neha@student.com",
            status: "PENDING_PAYMENT",
          }}
          initialCollege={{ name: "Novaa Institute", code: "REGFEE01" }}
          initialPaymentOptions={{
            gateways: [{ code: "razorpay", keyId: "rzp_key" }],
            defaultGateway: "razorpay",
            hasActiveGateway: true,
          }}
        />,
      );
    });

    const payBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Pay ₹500 Now"),
    );
    await act(async () => {
      payBtn.click();
    });

    expect(rzpHandler).toBeTruthy();

    await act(async () => {
      await rzpHandler({
        razorpay_order_id: "order_pay4",
        razorpay_payment_id: "pay_612_frontend",
        razorpay_signature: "sig_612",
      });
    });

    expect(onPaid).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain("Payment verified!");
    expect(container.textContent).toContain("awaiting capture");

    const payBtnAfter = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Pay ₹500 Now"),
    );
    expect(payBtnAfter.disabled).toBe(true);

    delete window.Razorpay;
  });

  it("renders Category in Step 2 alongside Department/Course and updates live fee quote", async () => {
    vi.useFakeTimers();
    try {
      mockPublicGet.mockImplementation((url, config) => {
        if (url === "/public/departments/REGFEE01") {
          return Promise.resolve({
            data: {
              collegeName: "Novaa Institute",
              collegeCode: "REGFEE01",
              setupCompleted: true,
              departments: [{ _id: "d1", name: "Computer Science" }],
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
        if (url === "/public/registration-fee/REGFEE01/quote") {
          const cat = config?.params?.category;
          if (cat === "SC") {
            return Promise.resolve({
              data: {
                required: false,
                amount: 0,
                currency: "INR",
                source: "RULE",
              },
            });
          }
          return Promise.resolve({
            data: {
              required: true,
              amount: 500,
              currency: "INR",
              source: "DEFAULT",
            },
          });
        }
        return Promise.resolve({ data: { documents: [] } });
      });

      await act(async () => {
        root.render(<StudentRegister />);
      });

      await act(async () => {
        vi.advanceTimersByTime(350);
      });

      // Step 1 no longer renders Category or redundant inline fee box
      expect(container.querySelector('[data-testid="live-category-fee-banner"]')).toBeNull();
      expect(container.querySelector('select[name="category"]')).toBeNull();

      // Fill required Step 1 fields to advance to Step 2 (Course & Category)
      const inputSetter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      ).set;
      const selectSetter = Object.getOwnPropertyDescriptor(
        window.HTMLSelectElement.prototype,
        "value",
      ).set;

      const setInput = (name, val) => {
        const el = container.querySelector(`input[name="${name}"]`);
        inputSetter.call(el, val);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      };
      const setSelect = (name, val) => {
        const el = container.querySelector(`select[name="${name}"]`);
        selectSetter.call(el, val);
        el.dispatchEvent(new Event("change", { bubbles: true }));
      };

      await act(async () => {
        setInput("fullName", "Aarav Deshmukh");
        setInput("email", "aarav@student.com");
        setInput("password", "Student@123");
        setInput("mobileNumber", "9876543210");
        setSelect("gender", "Male");
        setInput("dateOfBirth", "2003-05-15");
      });

      const nextBtn = container.querySelector(".sr-btn-next");
      expect(nextBtn).toBeTruthy();

      await act(async () => {
        nextBtn.click();
      });

      const courseFeeBanner = container.querySelector('[data-testid="live-course-fee-banner"]');
      expect(courseFeeBanner).toBeTruthy();
      expect(courseFeeBanner.textContent).toContain("Application fee · GEN");
      expect(courseFeeBanner.textContent).toContain("₹500");

      const categorySelect = container.querySelector('select[name="category"]');
      expect(categorySelect).toBeTruthy();

      await act(async () => {
        setSelect("category", "SC");
      });

      await act(async () => {
        vi.advanceTimersByTime(350);
      });

      expect(mockPublicGet).toHaveBeenCalledWith(
        "/public/registration-fee/REGFEE01/quote",
        expect.objectContaining({
          params: expect.objectContaining({ category: "SC" }),
        }),
      );
      expect(courseFeeBanner.textContent).toContain("Application fee · SC");
      expect(courseFeeBanner.textContent).toContain("No application fee");
      expect(courseFeeBanner.textContent).toContain("Fee exempted");
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows varies-by-course top banner when college has custom rules and department/course not yet picked", async () => {
    mockPublicGet.mockImplementation((url) => {
      if (url === "/public/departments/REGFEE01") {
        return Promise.resolve({
          data: {
            collegeName: "Novaa Institute",
            collegeCode: "REGFEE01",
            setupCompleted: true,
            departments: [{ _id: "d1", name: "Computer Science" }],
            registrationFee: {
              required: true,
              configuredEnabled: true,
              amount: 1050,
              currency: "INR",
              allowManualFeeWaiver: true,
              hasCustomRules: true,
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

    const topSummary = container.querySelector('[data-testid="top-fee-banner-summary"]');
    expect(topSummary).toBeTruthy();
    expect(topSummary.textContent).toContain(
      "Application Fee applies (varies by course & category) — your exact fee will be shown in the next step.",
    );
  });
});
