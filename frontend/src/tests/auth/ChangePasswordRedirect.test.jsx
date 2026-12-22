import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import ChangePassword from "../../pages/auth/ChangePassword";
import { AuthContext } from "../../auth/AuthContext";
import api from "../../api/axios";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const mockNavigate = vi.fn();
vi.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
}));

vi.mock("../../api/axios", () => ({
  default: {
    post: vi.fn(),
  },
}));

describe("ChangePassword First-Login Redirect", () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.clearAllMocks();
    vi.useFakeTimers();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("redirects to /login after first-login password change even after removing userId from sessionStorage", async () => {
    sessionStorage.setItem("userId", "507f1f77bcf86cd799439011");
    api.post.mockResolvedValueOnce({
      data: {
        success: true,
        message: "Password changed successfully. Please login with your new password.",
      },
    });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: null }}>
          <ChangePassword />
        </AuthContext.Provider>
      );
    });

    const setVal = (input, value) => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value"
      ).set;
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    };

    const currentInput = container.querySelector('input[name="currentPassword"]');
    const newInput = container.querySelector('input[name="newPassword"]');
    const confirmInput = container.querySelector('input[name="confirmPassword"]');

    await act(async () => {
      setVal(currentInput, "Temp@123");
      setVal(newInput, "NewPass@123");
      setVal(confirmInput, "NewPass@123");
    });

    const form = container.querySelector("form");
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(sessionStorage.getItem("userId")).toBeNull();
    expect(container.textContent).toContain("Redirecting to login...");

    await act(async () => {
      vi.advanceTimersByTime(3000);
    });

    expect(mockNavigate).toHaveBeenCalledWith("/login");
  });
});
