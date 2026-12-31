import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import StudentRegister from "../../pages/auth/StudentRegister";
import { isValidEmail } from "../../utils/emailValidator";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("react-router-dom", () => ({
  useParams: () => ({ collegeCode: "aes001" }),
  useNavigate: () => vi.fn(),
}));

const { mockPublicGet } = vi.hoisted(() => ({
  mockPublicGet: vi.fn(),
}));

vi.mock("axios", () => ({
  default: {
    create: () => ({
      get: (...args) => mockPublicGet(...args),
      post: vi.fn(),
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

function setInputValue(el, value) {
  const proto =
    el.tagName === "SELECT"
      ? window.HTMLSelectElement.prototype
      : window.HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
  descriptor.set.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("isValidEmail utility", () => {
  it("rejects consecutive dots in domain and local-part", () => {
    expect(isValidEmail("stc_student2@gmail..com")).toBe(false);
    expect(isValidEmail("stc_stude..nt2@gmail.com")).toBe(false);
    expect(isValidEmail(".stc_student2@gmail.com")).toBe(false);
    expect(isValidEmail("stc_student2.@gmail.com")).toBe(false);
    expect(isValidEmail("stc_student2@.gmail.com")).toBe(false);
  });

  it("accepts valid email addresses", () => {
    expect(isValidEmail("stc_student2@gmail.com")).toBe(true);
    expect(isValidEmail("stc.student+1@college.edu.in")).toBe(true);
  });
});

describe("StudentRegister Email Validation", () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.clearAllMocks();
    window.scrollTo = vi.fn();

    mockPublicGet.mockImplementation((url) => {
      if (url === "/public/departments/aes001") {
        return Promise.resolve({
          data: {
            departments: [{ _id: "dept1", name: "Computer Science" }],
            collegeName: "Test College",
            collegeCode: "aes001",
            setupCompleted: true,
          },
        });
      }
      if (url === "/public/registration-fee/aes001") {
        return Promise.resolve({
          data: {
            registrationFee: { configuredEnabled: false, required: false, amount: 0 },
          },
        });
      }
      return Promise.resolve({ data: { documents: [] } });
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  async function renderAndFillBasePersonalStep(emailValue) {
    await act(async () => {
      root.render(<StudentRegister />);
    });

    await act(async () => {
      setInputValue(container.querySelector('input[name="fullName"]'), "Rohan Sharma");
      setInputValue(container.querySelector('input[name="email"]'), emailValue);
      setInputValue(container.querySelector('input[name="password"]'), "Password@123");
      setInputValue(container.querySelector('input[name="mobileNumber"]'), "9876543210");
      setInputValue(container.querySelector('select[name="gender"]'), "Male");
      setInputValue(container.querySelector('input[name="dateOfBirth"]'), "2004-05-15");
    });

    const nextBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Next"),
    );
    await act(async () => {
      nextBtn.click();
    });
  }

  it("flags stc_student2@gmail..com on Step 1 and blocks advancing", async () => {
    await renderAndFillBasePersonalStep("stc_student2@gmail..com");

    expect(container.textContent).toContain("Please enter a valid email address");
    expect(container.querySelector('input[name="email"]')).not.toBeNull();
  });

  it("flags stc_stude..nt2@gmail.com on Step 1 and blocks advancing", async () => {
    await renderAndFillBasePersonalStep("stc_stude..nt2@gmail.com");

    expect(container.textContent).toContain("Please enter a valid email address");
    expect(container.querySelector('input[name="email"]')).not.toBeNull();
  });

  it("advances to Step 2 when a valid email is entered", async () => {
    await renderAndFillBasePersonalStep("stc_student2@gmail.com");

    expect(container.textContent).not.toContain("Please enter a valid email address");
    expect(container.querySelector('select[name="department_id"]')).not.toBeNull();
  });
});
