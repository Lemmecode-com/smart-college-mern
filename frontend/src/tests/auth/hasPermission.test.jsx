import React, { act, useContext } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { mockApiGet, mockApiPost } = vi.hoisted(() => ({
  mockApiGet: vi.fn(),
  mockApiPost: vi.fn(),
}));

vi.mock("../../api/axios", () => ({
  default: {
    get: (...args) => mockApiGet(...args),
    post: (...args) => mockApiPost(...args),
  },
  resetAuthInvalidationGuard: vi.fn(),
  onTokenRefreshed: vi.fn(() => () => {}),
}));

import { AuthContext, AuthProvider } from "../../auth/AuthContext";

function PermissionProbe() {
  const { user, loading, hasPermission } = useContext(AuthContext);
  return (
    <div>
      <span data-testid="loading">{String(loading)}</span>
      <span data-testid="role">{user?.role || "none"}</span>
      <span data-testid="cfg-read">{String(hasPermission("enquiry-config", "READ"))}</span>
      <span data-testid="cfg-update">{String(hasPermission("enquiry-config", "UPDATE"))}</span>
      <span data-testid="enq-manage">{String(hasPermission("enquiry", "MANAGE"))}</span>
      <span data-testid="unknown">{String(hasPermission("unknown", "READ"))}</span>
    </div>
  );
}

describe("AuthContext — hasPermission helper", () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.clearAllMocks();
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
    vi.unstubAllGlobals();
  });

  it("evaluates permissions resolved from /auth/me", async () => {
    mockApiGet.mockResolvedValueOnce({
      data: {
        id: "opaque-1",
        realId: "user-1",
        role: "ADMISSION_OFFICER",
        college_id: "col-1",
        email: "ao@college.edu",
        name: "AO",
        permissions: [
          { resource: "enquiry-config", action: "READ" },
          { resource: "enquiry", action: "MANAGE" },
        ],
      },
    });

    await act(async () => {
      root.render(
        <AuthProvider>
          <PermissionProbe />
        </AuthProvider>
      );
    });

    expect(container.querySelector('[data-testid="loading"]').textContent).toBe("false");
    expect(container.querySelector('[data-testid="role"]').textContent).toBe("ADMISSION_OFFICER");
    expect(container.querySelector('[data-testid="cfg-read"]').textContent).toBe("true");
    expect(container.querySelector('[data-testid="cfg-update"]').textContent).toBe("false");
    expect(container.querySelector('[data-testid="enq-manage"]').textContent).toBe("true");
    expect(container.querySelector('[data-testid="unknown"]').textContent).toBe("false");
  });

  it("returns false for all permissions when unauthenticated", async () => {
    mockApiGet.mockRejectedValueOnce({ response: { status: 401, data: {} } });

    await act(async () => {
      root.render(
        <AuthProvider>
          <PermissionProbe />
        </AuthProvider>
      );
    });

    expect(container.querySelector('[data-testid="loading"]').textContent).toBe("false");
    expect(container.querySelector('[data-testid="role"]').textContent).toBe("none");
    expect(container.querySelector('[data-testid="cfg-read"]').textContent).toBe("false");
    expect(container.querySelector('[data-testid="enq-manage"]').textContent).toBe("false");
  });
});
