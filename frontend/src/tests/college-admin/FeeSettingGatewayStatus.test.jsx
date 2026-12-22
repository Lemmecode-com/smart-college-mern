import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import FeeSetting from "../../pages/dashboard/College-Admin/SystemSetting/FeeSetting";
import api from "../../api/axios";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const mockNavigate = vi.fn();
vi.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
  Link: ({ children, to }) => <a href={to}>{children}</a>,
}));

vi.mock("../../api/axios", () => ({
  default: {
    get: vi.fn(),
  },
}));

vi.mock("../../components/Breadcrumb", () => ({
  default: () => <div data-testid="breadcrumb" />,
}));

vi.mock("../../components/PageHeader", () => ({
  default: ({ title }) => <div data-testid="page-header">{title}</div>,
}));

describe("FeeSetting Dynamic Payment Gateway Status (#607)", () => {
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

  it("shows Not Configured instead of hardcoded Active when no gateway is configured", async () => {
    api.get.mockResolvedValueOnce({
      data: {
        success: true,
        gateways: [],
        count: 0,
      },
    });

    await act(async () => {
      root.render(<FeeSetting />);
    });

    expect(api.get).toHaveBeenCalledWith("/admin/payment/gateways");
    expect(container.textContent).toContain("Gateway Not Configured");
    expect(container.textContent).toContain("Not Configured");
    expect(container.textContent).not.toContain("Gateway Active & Ready");
  });

  it("marks only active configured gateway as Active", async () => {
    api.get.mockResolvedValueOnce({
      data: {
        success: true,
        gateways: [{ code: "stripe", enabled: true }],
        count: 1,
      },
    });

    await act(async () => {
      root.render(<FeeSetting />);
    });

    expect(container.textContent).toContain("Gateway Active & Ready");
    expect(container.textContent).toContain("✓ Active");
    expect(container.textContent).toContain("Not Configured");
  });
});
