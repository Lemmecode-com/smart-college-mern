import React, { act, useContext } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { mockApiGet, mockApiPost, mockBroadcastInvalidation } = vi.hoisted(() => ({
  mockApiGet: vi.fn(),
  mockApiPost: vi.fn(),
  mockBroadcastInvalidation: vi.fn(),
}));

vi.mock("../../api/axios", () => ({
  default: {
    get: (...args) => mockApiGet(...args),
    post: (...args) => mockApiPost(...args),
  },
  resetAuthInvalidationGuard: vi.fn(),
  onTokenRefreshed: vi.fn(() => () => {}),
}));

vi.mock("../../utils/authSync", () => ({
  broadcastAuthInvalidation: (...args) => mockBroadcastInvalidation(...args),
  listenForAuthInvalidation: vi.fn(() => () => {}),
}));

import { AuthContext, AuthProvider } from "../../auth/AuthContext";

function AuthStateProbe() {
  const { user, loading } = useContext(AuthContext);
  return (
    <div>
      <span data-testid="loading">{String(loading)}</span>
      <span data-testid="user-role">{user?.role || "none"}</span>
    </div>
  );
}

describe("AuthContext — proactive silent refresh timer", () => {
  let container;
  let root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T10:00:00.000Z"));
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.resetAllMocks();
    vi.stubGlobal("location", {
      pathname: "/dashboard",
      search: "",
      href: "http://localhost:5173/dashboard",
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("proactively calls POST /auth/refresh before tokenExpiresAt and keeps session active", async () => {
    const expiresAt = Date.now() + 120_000;
    const nextExpiresAt = Date.now() + 300_000;

    mockApiGet.mockResolvedValueOnce({
      data: {
        id: "u1",
        role: "COLLEGE_ADMIN",
        name: "Admin",
        permissions: [],
        tokenExpiresAt: expiresAt,
      },
    });

    mockApiPost.mockResolvedValueOnce({
      data: { success: true, tokenExpiresAt: nextExpiresAt },
    });

    await act(async () => {
      root.render(
        <AuthProvider>
          <AuthStateProbe />
        </AuthProvider>
      );
      await vi.advanceTimersByTimeAsync(10);
    });

    expect(container.querySelector('[data-testid="loading"]').textContent).toBe("false");
    expect(container.querySelector('[data-testid="user-role"]').textContent).toBe("COLLEGE_ADMIN");
    expect(mockApiPost).not.toHaveBeenCalled();

    // Advance past tokenExpiresAt (refresh buffer is <= 60s before expiry)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(125_000);
    });

    expect(mockApiPost).toHaveBeenCalledWith(
      "/auth/refresh",
      null,
      expect.objectContaining({
        _skipAuthBroadcast: true,
        _skipAuthRefresh: true,
      })
    );
    expect(container.querySelector('[data-testid="user-role"]').textContent).toBe("COLLEGE_ADMIN");
    expect(mockBroadcastInvalidation).not.toHaveBeenCalled();
  });

  it("invalidates session if proactive refresh fails", async () => {
    const expiresAt = Date.now() + 90_000;

    mockApiGet.mockResolvedValueOnce({
      data: {
        id: "u2",
        role: "TEACHER",
        name: "Teacher",
        permissions: [],
        tokenExpiresAt: expiresAt,
      },
    });

    mockApiPost.mockRejectedValueOnce({
      response: {
        status: 401,
        data: { error: { code: "REFRESH_TOKEN_EXPIRED" } },
      },
    });

    await act(async () => {
      root.render(
        <AuthProvider>
          <AuthStateProbe />
        </AuthProvider>
      );
      await vi.advanceTimersByTimeAsync(10);
    });

    expect(container.querySelector('[data-testid="user-role"]').textContent).toBe("TEACHER");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(95_000);
    });

    expect(mockApiPost).toHaveBeenCalledWith(
      "/auth/refresh",
      null,
      expect.objectContaining({
        _skipAuthBroadcast: true,
        _skipAuthRefresh: true,
      })
    );
    expect(container.querySelector('[data-testid="user-role"]').textContent).toBe("none");
  });
});
