import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import Login from "../../pages/auth/Login";
import { AuthContext } from "../../auth/AuthContext";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const mockNavigate = vi.fn();
vi.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
  useSearchParams: () => [new URLSearchParams()],
  Link: ({ children, to, ...rest }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("../../utils/toast", () => ({
  showSuccess: vi.fn(),
}));

describe("Login Rate Limit & Lockout Countdown UI", () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  const fillAndSubmit = async (emailVal, passwordVal) => {
    const setVal = (input, value) => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value"
      ).set;
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    };

    const emailInput = container.querySelector('input[type="email"]');
    const passwordInput = container.querySelector('input[type="password"]');

    await act(async () => {
      setVal(emailInput, emailVal);
      setVal(passwordInput, passwordVal);
    });

    const form = container.querySelector("form");
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
  };

  it("shows countdown and locks Sign In button on RATE_LIMIT_EXCEEDED (e.g. wrong email)", async () => {
    const mockLogin = vi.fn().mockResolvedValueOnce({
      success: false,
      code: "RATE_LIMIT_EXCEEDED",
      message: "Too many login attempts, please try again after 1 minute",
      retryAfter: 45,
      attemptsRemaining: 0,
    });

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
        </AuthContext.Provider>
      );
    });

    await fillAndSubmit("wrong@example.com", "AnyPass@123");

    expect(container.textContent).toContain("Cooldown: Try again in");
    expect(container.textContent).toContain("00:45");
    const submitBtn = container.querySelector('button[type="submit"]');
    expect(submitBtn.disabled).toBe(true);
    expect(submitBtn.textContent).toContain("Locked — try again in 00:45");

    await act(async () => {
      vi.advanceTimersByTime(5000);
    });

    expect(container.textContent).toContain("00:40");
  });

  it("shows 1-minute lockout caution text when 1 attempt remains on wrong password", async () => {
    const mockLogin = vi.fn().mockResolvedValueOnce({
      success: false,
      code: "INVALID_CREDENTIALS",
      message: "Invalid credentials",
      attemptsRemaining: 1,
    });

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
        </AuthContext.Provider>
      );
    });

    await fillAndSubmit("valid@example.com", "WrongPass@123");

    expect(container.textContent).toContain("Only 1 login attempt remaining!");
    expect(container.textContent).toContain("locked for 1 minute if repeated");
  });
});
