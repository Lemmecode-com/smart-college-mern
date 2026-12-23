import React, { act, useContext } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { mockAuthApiGet, mockAuthApiPost, mockResetGuard, mockPublicGet, mockPublicPost, axiosCreateConfigs } =
  vi.hoisted(() => {
    const publicGet = vi.fn();
    const publicPost = vi.fn();
    const configs = [];
    return {
      mockAuthApiGet: vi.fn(),
      mockAuthApiPost: vi.fn(),
      mockResetGuard: vi.fn(),
      mockPublicGet: publicGet,
      mockPublicPost: publicPost,
      axiosCreateConfigs: configs,
    };
  });

vi.mock("axios", () => ({
  default: {
    create: (cfg) => {
      axiosCreateConfigs.push(cfg);
      return {
        get: (...args) => mockPublicGet(...args),
        post: (...args) => mockPublicPost(...args),
        interceptors: {
          response: { use: vi.fn() },
        },
      };
    },
  },
}));

vi.mock("../../api/axios", () => ({
  default: {
    get: (...args) => mockAuthApiGet(...args),
    post: (...args) => mockAuthApiPost(...args),
  },
  resetAuthInvalidationGuard: mockResetGuard,
  onTokenRefreshed: vi.fn(() => () => {}),
}));

vi.mock("react-router-dom", () => ({
  useParams: () => ({ token: "reupload-tok-123" }),
  Link: ({ children, to }) => <a href={to}>{children}</a>,
}));

vi.mock("react-toastify", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
  },
}));

import {
  AuthContext,
  AuthProvider,
  isPublicRoutePath,
} from "../../auth/AuthContext";
import ReuploadDocument from "../../pages/auth/ReuploadDocument";
import { broadcastAuthInvalidation } from "../../utils/authSync";

function AuthStateProbe() {
  const { user, loading, logoutDueToSessionInvalidation } = useContext(AuthContext);
  return (
    <div>
      <span data-testid="loading">{String(loading)}</span>
      <span data-testid="user">{user ? user.email : "null"}</span>
      <button
        type="button"
        data-testid="trigger-invalidation"
        onClick={() => logoutDueToSessionInvalidation()}
      >
        Invalidate
      </button>
    </div>
  );
}

describe("Public Document Re-upload Auth & Route Isolation (#603)", () => {
  let container;
  let root;

  const stubBrowserLocation = (pathname) => {
    const loc = {
      pathname,
      search: "",
      href: `http://localhost:5173${pathname}`,
    };
    vi.stubGlobal("location", loc);
    return loc;
  };

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.clearAllMocks();
    mockAuthApiPost.mockResolvedValue({ data: { success: true } });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.unstubAllGlobals();
  });

  it("recognizes /reupload-document/:token and existing public paths without matching protected routes", () => {
    expect(isPublicRoutePath("/reupload-document/abc123")).toBe(true);
    expect(isPublicRoutePath("/register/college01")).toBe(true);
    expect(isPublicRoutePath("/login")).toBe(true);
    expect(isPublicRoutePath("/dashboard")).toBe(false);
    expect(isPublicRoutePath("/student/dashboard")).toBe(false);
  });

  it("skips /auth/me and stays on /reupload-document/:token in an unauthenticated normal browser", async () => {
    const loc = stubBrowserLocation("/reupload-document/reupload-tok-123");

    await act(async () => {
      root.render(
        <AuthProvider>
          <AuthStateProbe />
        </AuthProvider>
      );
    });

    expect(mockAuthApiGet).not.toHaveBeenCalled();
    expect(loc.href).toBe("http://localhost:5173/reupload-document/reupload-tok-123");
    expect(container.querySelector('[data-testid="loading"]').textContent).toBe("false");
    expect(container.querySelector('[data-testid="user"]').textContent).toBe("null");
  });

  it("does not redirect to /login if session invalidation broadcasts while viewing /reupload-document/:token", async () => {
    const loc = stubBrowserLocation("/reupload-document/reupload-tok-123");

    await act(async () => {
      root.render(
        <AuthProvider>
          <AuthStateProbe />
        </AuthProvider>
      );
    });

    await act(async () => {
      broadcastAuthInvalidation("TOKEN_MISSING");
      container.querySelector('[data-testid="trigger-invalidation"]').click();
    });

    expect(loc.href).toBe("http://localhost:5173/reupload-document/reupload-tok-123");
  });

  it("still checks /auth/me and redirects to /login on protected routes when TOKEN_MISSING occurs", async () => {
    const loc = stubBrowserLocation("/dashboard");
    mockAuthApiGet.mockRejectedValueOnce({
      response: {
        status: 401,
        data: { code: "TOKEN_MISSING", message: "Authorization token missing" },
      },
    });

    await act(async () => {
      root.render(
        <AuthProvider>
          <AuthStateProbe />
        </AuthProvider>
      );
    });

    expect(mockAuthApiGet).toHaveBeenCalledWith("/auth/me");
    expect(loc.href).toBe("/login?session=expired&reason=TOKEN_MISSING");
  });

  it("loads and submits public re-upload via isolated unauthenticated publicApi without touching global auth api", async () => {
    stubBrowserLocation("/reupload-document/reupload-tok-123");

    expect(axiosCreateConfigs).toContainEqual(
      expect.objectContaining({
        withCredentials: false,
      })
    );

    mockPublicGet.mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          studentName: "Asha Kulkarni",
          collegeName: "NOVAA Institute",
          documentType: "10th_marksheet",
          documentLabel: "10th Marksheet",
          rejectionReason: "Scanned copy was blurry",
          allowedFormats: ["pdf", "jpg", "png"],
          maxSizeBytes: 5 * 1024 * 1024,
        },
      },
    });

    mockPublicPost.mockResolvedValueOnce({
      data: {
        success: true,
        message: "Document re-uploaded successfully and submitted for admission verification",
      },
    });

    await act(async () => {
      root.render(<ReuploadDocument />);
    });

    expect(mockPublicGet).toHaveBeenCalledWith("/public/documents/reupload/reupload-tok-123");
    expect(mockAuthApiGet).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Asha Kulkarni");
    expect(container.textContent).toContain("Scanned copy was blurry");

    const fileInput = container.querySelector('input[type="file"]');
    const replacementFile = new File(["%PDF-1.4 sample"], "ssc-clear.pdf", {
      type: "application/pdf",
    });

    await act(async () => {
      Object.defineProperty(fileInput, "files", {
        value: [replacementFile],
        configurable: true,
      });
      fileInput.dispatchEvent(new Event("change", { bubbles: true }));
    });

    const form = container.querySelector("form");
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(mockPublicPost).toHaveBeenCalledWith(
      "/public/documents/reupload/reupload-tok-123",
      expect.any(FormData),
      expect.any(Object)
    );
    expect(mockAuthApiPost).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Document Submitted Successfully!");
  });

  it("renders expired/invalid token error inline on ReuploadDocument without redirecting to /login", async () => {
    const loc = stubBrowserLocation("/reupload-document/expired-tok");
    mockPublicGet.mockRejectedValueOnce({
      response: {
        status: 400,
        data: {
          code: "LINK_EXPIRED",
          message: "This re-upload link has expired (valid for 72 hours).",
        },
      },
    });

    await act(async () => {
      root.render(<ReuploadDocument />);
    });

    expect(container.textContent).toContain("Link Expired or Invalid");
    expect(container.textContent).toContain("This re-upload link has expired");
    expect(loc.href).toBe("http://localhost:5173/reupload-document/expired-tok");
  });
});
