import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import CollegeSetupWizard from "../../pages/dashboard/College-Admin/CollegeSetupWizard";
import CollegeAdminDashboard from "../../pages/dashboard/College-Admin/CollegeAdminDashboard";
import { navigationConfig } from "../../components/Sidebar/config/navigation.config";
import { AuthContext } from "../../auth/AuthContext";
import api from "../../api/axios";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const mockNavigate = vi.fn();
vi.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
  Navigate: ({ to }) => <div data-testid="mock-navigate" data-to={to} />,
  Link: ({ children, to, className }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
}));

vi.mock("../../api/axios", () => ({
  default: {
    get: vi.fn(),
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

vi.mock("../../components/ApiError", () => ({
  default: () => <div data-testid="api-error" />,
}));

vi.mock("../../components/common/LogoImage", () => ({
  default: () => <div data-testid="logo-image" />,
  preloadLogo: vi.fn(),
}));

vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }) => <div>{children}</div>,
  BarChart: ({ children }) => <div>{children}</div>,
  LineChart: ({ children }) => <div>{children}</div>,
  PieChart: ({ children }) => <div>{children}</div>,
  Bar: () => null,
  Line: () => null,
  Pie: () => null,
  Cell: () => null,
  XAxis: () => null,
  YAxis: () => null,
  CartesianGrid: () => null,
  Tooltip: () => null,
  LabelList: () => null,
}));

describe("College Setup Flow", () => {
  let container;
  let root;

  const mockAdminUser = {
    id: "admin_1",
    role: "COLLEGE_ADMIN",
    name: "College Admin",
    college_id: "col_1",
  };

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.clearAllMocks();
    sessionStorage.clear();
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("includes College Setup item under COLLEGE_ADMIN sidebar navigation", () => {
    const collegeSection = navigationConfig.COLLEGE_ADMIN.sections.find(
      (s) => s.id === "college"
    );
    expect(collegeSection).toBeTruthy();
    const wizardItem = collegeSection.items.find(
      (item) => item.path === "/college/setup-wizard"
    );
    expect(wizardItem).toBeTruthy();
    expect(wizardItem.label).toBe("College Setup");
  });

  it("wizard navigates to /fees/create and completes setup with 4 required steps even without staff", async () => {
    api.get.mockResolvedValueOnce({
      data: {
        setupCompleted: false,
        emailConfigured: true,
        steps: {
          email: true,
          departments: true,
          courses: true,
          fees: true,
          staff: false,
        },
      },
    });
    api.post.mockResolvedValueOnce({ data: { success: true } });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: mockAdminUser }}>
          <CollegeSetupWizard />
        </AuthContext.Provider>
      );
    });

    // Verify progress indicator shows 4 of 4 required steps (100%)
    expect(container.textContent).toContain("4 of 4 required steps completed");
    expect(container.textContent).toContain("100%");
    expect(container.textContent).toContain("Setup complete - student registrations are live");
    expect(container.querySelector(".setup-live-banner .erp-btn-primary")?.textContent).toContain("Go to Dashboard");
    expect(container.querySelectorAll(".setup-step-hint-item .setup-hint-check").length).toBeGreaterThan(0);

    // Step 1 Previous is disabled; Next is rendered on non-final steps
    const prevBtnOnFirst = Array.from(container.querySelectorAll(".setup-wizard-footer button")).find((b) =>
      b.textContent.includes("Previous")
    );
    expect(prevBtnOnFirst.disabled).toBe(true);
    const nextBtnOnFirst = Array.from(container.querySelectorAll(".setup-wizard-footer button")).find((b) =>
      b.textContent.includes("Next")
    );
    expect(nextBtnOnFirst).toBeTruthy();

    // Step to "Set Up Fee Structures" (index 3)
    const stepItems = Array.from(container.querySelectorAll(".setup-step"));
    expect(stepItems.length).toBe(5);
    expect(stepItems[0].getAttribute("aria-current")).toBe("step");
    // Completed steps have a check icon (<svg>), while incomplete optional staff does not
    expect(stepItems[3].querySelector(".setup-step-icon svg")).toBeTruthy();
    expect(stepItems[4].querySelector(".setup-step-icon svg")).toBeNull();
    expect(stepItems[4].textContent).toContain("Optional");

    await act(async () => {
      stepItems[3].click();
    });
    expect(stepItems[3].getAttribute("aria-current")).toBe("step");

    const feeActionBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Review Fee Structures")
    );
    expect(feeActionBtn).toBeTruthy();
    await act(async () => {
      feeActionBtn.click();
    });
    expect(mockNavigate).toHaveBeenCalledWith("/fees/create");

    // Step to final optional Staff step (index 4)
    await act(async () => {
      stepItems[4].click();
    });

    const footerNextOnLast = Array.from(container.querySelectorAll(".setup-wizard-footer button")).find((b) =>
      b.textContent.includes("Next")
    );
    expect(footerNextOnLast).toBeUndefined();

    const finishBtn = Array.from(container.querySelectorAll(".setup-wizard-footer button")).find((b) =>
      b.textContent.includes("Finish Setup")
    );
    expect(finishBtn).toBeTruthy();
    expect(finishBtn.disabled).toBe(false);

    await act(async () => {
      finishBtn.click();
    });

    expect(api.post).toHaveBeenCalledWith("/college/setup-complete", {});
    expect(mockNavigate).toHaveBeenCalledWith("/dashboard");
  });

  it("wizard shows Go to Dashboard in footer on last step when setupCompleted is already true", async () => {
    api.get.mockResolvedValueOnce({
      data: {
        setupCompleted: true,
        emailConfigured: true,
        steps: {
          email: true,
          departments: true,
          courses: true,
          fees: true,
          staff: false,
        },
      },
    });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: mockAdminUser }}>
          <CollegeSetupWizard />
        </AuthContext.Provider>
      );
    });

    const stepItems = Array.from(container.querySelectorAll(".setup-step"));
    // Staff step still shows Optional and no check when staff is false
    expect(stepItems[4].querySelector(".setup-step-icon svg")).toBeNull();
    expect(stepItems[4].textContent).toContain("Optional");

    await act(async () => {
      stepItems[4].click();
    });

    const footerDashBtn = Array.from(container.querySelectorAll(".setup-wizard-footer button")).find((b) =>
      b.textContent.includes("Go to Dashboard")
    );
    expect(footerDashBtn).toBeTruthy();
    await act(async () => {
      footerDashBtn.click();
    });
    expect(mockNavigate).toHaveBeenCalledWith("/dashboard");
  });

  it("wizard shows incomplete progress and sets setupWizardSkipped when Skip for Now is clicked", async () => {
    api.get.mockResolvedValueOnce({
      data: {
        setupCompleted: false,
        emailConfigured: true,
        steps: {
          email: true,
          departments: false,
          courses: false,
          fees: false,
          staff: false,
        },
      },
    });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: mockAdminUser }}>
          <CollegeSetupWizard />
        </AuthContext.Provider>
      );
    });

    expect(container.textContent).toContain("1 of 4 required steps completed");
    expect(container.textContent).toContain("25%");

    const stepItems = Array.from(container.querySelectorAll(".setup-step"));
    // Step 1 (email) is complete -> check svg; Step 2 & Step 5 (staff) are incomplete -> numbers
    expect(stepItems[0].querySelector(".setup-step-icon svg")).toBeTruthy();
    expect(stepItems[1].querySelector(".setup-step-icon svg")).toBeNull();
    expect(stepItems[4].querySelector(".setup-step-icon svg")).toBeNull();

    const skipBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Skip for Now")
    );
    expect(skipBtn).toBeTruthy();
    await act(async () => {
      skipBtn.click();
    });

    expect(sessionStorage.getItem("setupWizardSkipped")).toBe("true");
    expect(mockNavigate).toHaveBeenCalledWith("/dashboard");
  });

  it("dashboard redirects to /college/setup-wizard when setupCompleted is false and not skipped", async () => {
    api.get.mockImplementation((url) => {
      if (url === "/dashboard/college-admin") {
        return Promise.resolve({
          data: {
            college: {
              id: "col_1",
              name: "Anekan't Education Society",
              code: "aes001",
              registrationUrl: "http://localhost:5173/register/aes001",
              setupCompleted: false,
            },
            stats: {},
            recentStudents: [],
            pendingAdmissions: [],
            analytics: {},
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: mockAdminUser }}>
          <CollegeAdminDashboard />
        </AuthContext.Provider>
      );
    });

    const redirectEl = container.querySelector('[data-testid="mock-navigate"]');
    expect(redirectEl).toBeTruthy();
    expect(redirectEl.getAttribute("data-to")).toBe("/college/setup-wizard");
  });

  it("dashboard shows setup incomplete banner with Complete Setup link when wizard was skipped", async () => {
    sessionStorage.setItem("setupWizardSkipped", "true");
    api.get.mockImplementation((url) => {
      if (url === "/dashboard/college-admin") {
        return Promise.resolve({
          data: {
            college: {
              id: "col_1",
              name: "Anekan't Education Society",
              code: "aes001",
              registrationUrl: "http://localhost:5173/register/aes001",
              setupCompleted: false,
            },
            stats: {},
            recentStudents: [],
            pendingAdmissions: [],
            analytics: {},
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: mockAdminUser }}>
          <CollegeAdminDashboard />
        </AuthContext.Provider>
      );
    });

    expect(container.querySelector('[data-testid="mock-navigate"]')).toBeNull();
    expect(container.textContent).toContain("College Setup Not Finalized — Student Admissions Closed");
    const completeLink = container.querySelector('a[href="/college/setup-wizard"]');
    expect(completeLink).toBeTruthy();
    expect(completeLink.textContent).toContain("Complete Setup");
  });

  it("wizard surfaces payment gateway warning when unconfigured and navigates to fee settings (#607)", async () => {
    api.get.mockResolvedValueOnce({
      data: {
        setupCompleted: false,
        emailConfigured: true,
        paymentGatewayConfigured: false,
        activePaymentGateways: [],
        steps: {
          email: true,
          departments: true,
          courses: true,
          fees: true,
          staff: false,
          paymentGateway: false,
        },
      },
    });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: mockAdminUser }}>
          <CollegeSetupWizard />
        </AuthContext.Provider>
      );
    });

    const stepItems = Array.from(container.querySelectorAll(".setup-step"));
    await act(async () => {
      stepItems[3].click();
    });

    expect(container.textContent).toContain("No Online Payment Gateway Configured");
    const gwBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Configure Payment Gateway")
    );
    expect(gwBtn).toBeTruthy();

    await act(async () => {
      gwBtn.click();
    });
    expect(mockNavigate).toHaveBeenCalledWith("/system-settings/fees");
  });

  it("wizard displays active payment gateway badge when paymentGatewayConfigured is true (#607)", async () => {
    api.get.mockResolvedValueOnce({
      data: {
        setupCompleted: false,
        emailConfigured: true,
        paymentGatewayConfigured: true,
        activePaymentGateways: ["stripe"],
        steps: {
          email: true,
          departments: true,
          courses: true,
          fees: true,
          staff: false,
          paymentGateway: true,
        },
      },
    });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: mockAdminUser }}>
          <CollegeSetupWizard />
        </AuthContext.Provider>
      );
    });

    const stepItems = Array.from(container.querySelectorAll(".setup-step"));
    await act(async () => {
      stepItems[3].click();
    });

    expect(container.textContent).toContain("Online Payment Gateway Active (STRIPE)");
  });
});
