import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import Login from "../../pages/auth/Login";
import { AuthContext } from "../../auth/AuthContext";
import {
  stripPasswordWhitespace,
  hasPasswordWhitespace,
  validateStrongPassword,
} from "../../utils/passwordValidator";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("react-router-dom", () => ({
  useNavigate: () => vi.fn(),
  Link: ({ children, to, ...props }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useSearchParams: () => [new URLSearchParams()],
}));

vi.mock("framer-motion", () => ({
  motion: {
    div: ({ children, className, style }) => (
      <div className={className} style={style}>
        {children}
      </div>
    ),
    span: ({ children, className }) => <span className={className}>{children}</span>,
  },
  AnimatePresence: ({ children }) => <>{children}</>,
}));

vi.mock("../../utils/toast", () => ({
  showSuccess: vi.fn(),
}));

vi.mock("../../hooks/useCountdown", () => ({
  default: () => ({ seconds: 0, formatTime: "00:00", reset: vi.fn() }),
}));

function setInputValue(el, value) {
  const descriptor = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    "value",
  );
  descriptor.set.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("Password Whitespace Helpers", () => {
  it("strips leading, trailing, and internal whitespace", () => {
    expect(stripPasswordWhitespace("Ashutosh@Test22 ")).toBe("Ashutosh@Test22");
    expect(stripPasswordWhitespace(" Ashu tosh@Test22 ")).toBe("Ashutosh@Test22");
    expect(hasPasswordWhitespace("Ashutosh@Test22 ")).toBe(true);
    expect(hasPasswordWhitespace("Ashutosh@Test22")).toBe(false);
  });

  it("rejects whitespace in validateStrongPassword", () => {
    expect(validateStrongPassword("Ashutosh@Test22 ")).toBe(
      "Password cannot contain spaces",
    );
    expect(validateStrongPassword("Ashutosh@Test22")).toBeNull();
  });
});

describe("Login Password Whitespace Handling", () => {
  let container;
  let root;
  const mockLogin = vi.fn();

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.clearAllMocks();
    mockLogin.mockResolvedValue({ success: true, user: { role: "STUDENT" } });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("strips trailing space pasted into Login password field and submits clean password", async () => {
    await act(async () => {
      root.render(
        <AuthContext.Provider
          value={{
            login: mockLogin,
            isAuthenticated: false,
            sessionInvalidReason: null,
            clearSessionInvalidReason: vi.fn(),
          }}
        >
          <Login />
        </AuthContext.Provider>,
      );
    });

    const emailInput = container.querySelector('input[type="email"]');
    const passwordInput = container.querySelector('input[type="password"]');

    await act(async () => {
      setInputValue(emailInput, "ashutosh@example.com");
      setInputValue(passwordInput, "Ashutosh@Test22 ");
    });

    expect(passwordInput.value).toBe("Ashutosh@Test22");
    expect(container.textContent).toContain(
      "Spaces are not allowed in passwords and were removed.",
    );

    const form = container.querySelector("form");
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(mockLogin).toHaveBeenCalledWith({
      email: "ashutosh@example.com",
      password: "Ashutosh@Test22",
    });
  });
});
