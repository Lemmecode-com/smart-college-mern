import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import EditCollegeProfile from "../../pages/dashboard/College-Admin/EditCollegeProfile";
import api from "../../api/axios";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const mockNavigate = vi.fn();
vi.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
}));

vi.mock("../../api/axios", () => ({
  default: {
    get: vi.fn(),
    put: vi.fn(),
    post: vi.fn(),
  },
}));

vi.mock("react-toastify", () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
  },
}));

vi.mock("../../components/Loading", () => ({
  default: ({ text }) => <div data-testid="loading">{text}</div>,
}));

vi.mock("../../components/ConfirmModal", () => ({
  default: () => null,
}));

vi.mock("../../components/ApiError", () => ({
  default: () => <div data-testid="api-error" />,
}));

vi.mock("../../components/Breadcrumb", () => ({
  default: () => <nav data-testid="breadcrumb" />,
}));

vi.mock("../../components/common/LogoImage", () => ({
  default: () => <div data-testid="logo-image" />,
}));

vi.mock("../../utils/logger", () => ({
  logger: {
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
}));

describe("EditCollegeProfile - Immutable College Code (#630)", () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.clearAllMocks();

    api.get.mockResolvedValue({
      data: {
        name: "Test Engineering College",
        code: "tec2026",
        email: "admin@tec.edu",
        contactNumber: "9876543210",
        address: "123 University Road, Pune",
        establishedYear: 2010,
        logo: null,
        logoDocumentId: null,
      },
    });

    api.put.mockResolvedValue({
      data: { message: "College profile updated successfully" },
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("renders College Code as readOnly and disabled with immutability hint and omits code from submit FormData", async () => {
    await act(async () => {
      root.render(<EditCollegeProfile />);
    });

    const codeInput = container.querySelector('input[name="code"]');
    expect(codeInput).not.toBeNull();
    expect(codeInput.value).toBe("tec2026");
    expect(codeInput.readOnly).toBe(true);
    expect(codeInput.disabled).toBe(true);
    expect(container.textContent).toContain(
      "College code cannot be changed after creation"
    );

    const form = container.querySelector("form");
    expect(form).not.toBeNull();

    await act(async () => {
      form.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true })
      );
    });

    expect(api.put).toHaveBeenCalledTimes(1);
    const [url, payload] = api.put.mock.calls[0];
    expect(url).toBe("/college/edit/my-college");
    expect(payload).toBeInstanceOf(FormData);
    expect(payload.has("code")).toBe(false);
    expect(payload.get("name")).toBe("Test Engineering College");
  });
});
