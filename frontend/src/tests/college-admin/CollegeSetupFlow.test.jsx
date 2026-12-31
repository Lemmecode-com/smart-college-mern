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
  Link: ({ children, to, className, "aria-label": ariaLabel }) => (
    <a href={to} className={className} aria-label={ariaLabel}>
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
  default: ({ title, message, onRetry, children, statusCode }) => (
    <div data-testid="api-error" data-status-code={statusCode}>
      {statusCode === 403
        ? "You don't have access to this information."
        : message || title || "Couldn't load this. Check your connection and try again."}
      {onRetry && statusCode !== 403 && <button onClick={onRetry}>Retry</button>}
      {children}
    </div>
  ),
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

  const setupCompletedMock = {
    setupCompleted: true,
    emailConfigured: true,
    paymentGatewayConfigured: true,
    activePaymentGateways: ["razorpay"],
    departmentsCreated: 2,
    coursesCreated: 3,
    feeStructuresCreated: 3,
    staffAdded: 1,
    steps: {
      email: true,
      departments: true,
      courses: true,
      fees: true,
      staff: true,
      paymentGateway: true,
    },
  };

  const setupIncompleteMock = {
    setupCompleted: false,
    emailConfigured: true,
    steps: {
      email: true,
      departments: true,
      courses: true,
      fees: true,
      staff: false,
    },
  };

  const overviewMocks = {
    "/college/setup-status": { data: setupCompletedMock },
    "/college/my-college": {
      data: {
        registrationUrl: "http://localhost:5173/register/testcollege",
        registrationQrDocumentId: "qr_123",
        logoDocumentId: "logo_123",
      },
    },
    "/admin/email/config": {
      data: {
        success: true,
        configured: true,
        isActive: true,
        config: {
          id: "email_1",
          smtp: { host: "smtp.example.com", port: 587 },
          credentials: { user: "admin@example.com" },
          fromName: "Test College",
          fromEmail: "admin@example.com",
          isActive: true,
          lastVerifiedAt: "2025-01-15T10:00:00Z",
          verified: true,
          verifiedBy: "admin_1",
          createdAt: "2025-01-01T10:00:00Z",
          updatedAt: "2025-01-15T10:00:00Z",
          hasPassword: true,
        },
      },
    },
    "/departments?includeInactive=true": {
      data: {
        departments: [
          { _id: "dept_1", name: "Computer Science", code: "CS", status: "ACTIVE", isActive: true },
          { _id: "dept_2", name: "Electronics", code: "EC", status: "ACTIVE", isActive: true },
          { _id: "dept_3", name: "Mechanical", code: "ME", status: "INACTIVE", isActive: false },
        ],
      },
    },
    "/courses?includeInactive=true": {
      data: {
        courses: [
          { _id: "course_1", name: "B.Tech CS", code: "BTCS", department_id: "dept_1", status: "ACTIVE", isActive: true },
          { _id: "course_2", name: "M.Tech CS", code: "MTCS", department_id: "dept_1", status: "ACTIVE", isActive: true },
          { _id: "course_3", name: "B.Tech EC", code: "BTEC", department_id: "dept_2", status: "ACTIVE", isActive: true },
        ],
      },
    },
    "/fees/structure": {
      data: {
        fees: [
          { _id: "fee_1", course_id: { _id: "course_1", name: "B.Tech CS" }, category: "GEN", totalFee: 100000 },
          { _id: "fee_2", course_id: { _id: "course_2", name: "M.Tech CS" }, category: "GEN", totalFee: 120000 },
          { _id: "fee_3", course_id: { _id: "course_3", name: "B.Tech EC" }, category: "GEN", totalFee: 100000 },
        ],
      },
    },
    "/admin/payment/gateways": {
      data: {
        success: true,
        gateways: [{ code: "razorpay", enabled: true }],
        count: 1,
        defaultGateway: "razorpay",
        allowChoice: false,
      },
    },
    "/college/registration-fee-settings": {
      data: {
        enabled: true,
        effectiveEnabled: true,
        amount: 5000,
        currency: "INR",
        allowManualFeeWaiver: false,
        enableRuleOverrides: false,
        paymentGatewayConfigured: true,
        activePaymentGateways: ["razorpay"],
      },
    },
    "/college/staff": {
      data: {
        success: true,
        data: [
          {
            id: "staff_1",
            name: "John Doe",
            email: "john@example.com",
            role: "TEACHER",
            isActive: true,
            mustChangePassword: false,
            createdAt: "2025-01-01T10:00:00Z",
            mobileNumber: "",
            designation: "Professor",
            employmentType: "FULL_TIME",
          },
        ],
      },
    },
  };

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.clearAllMocks();
    sessionStorage.clear();

    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
    });
    Object.defineProperty(navigator, "share", {
      value: undefined,
      configurable: true,
    });
  });

  afterEach(() => {
    act(() => { root.unmount(); });
    container.remove();
  });

  function setupOverviewMocks(overrides = {}) {
    const mocks = { ...overviewMocks, ...overrides };
    api.get.mockImplementation((url) =>
      mocks[url] ? Promise.resolve(mocks[url]) : Promise.resolve({ data: {} })
    );
  }

  async function waitForAsync() {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 150));
    });
  }

  function renderWizard(mockSetup) {
    vi.clearAllMocks();
    api.get.mockImplementation((url) => {
      if (url === "/college/setup-status") return Promise.resolve({ data: mockSetup });
      return Promise.resolve({ data: {} });
    });
    return act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: mockAdminUser }}>
          <CollegeSetupWizard />
        </AuthContext.Provider>
      );
    });
  }

  async function renderOverview(overrides = {}) {
    setupOverviewMocks(overrides);
    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: mockAdminUser }}>
          <CollegeSetupWizard />
        </AuthContext.Provider>
      );
    });
    await waitForAsync();
  }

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

  // ==================== OVERVIEW TESTS ====================

  it("a) setupCompleted true shows overview; false shows wizard", async () => {
    await renderOverview();

    expect(container.querySelector(".setup-wizard-container")).toBeNull();
    expect(container.querySelector(".setup-overview")).toBeTruthy();
    expect(container.querySelector("h1")?.textContent).toBe("College setup");
    expect(container.textContent).toContain("Registrations are open");

    // Remount with setupCompleted false
    act(() => { root.unmount(); });
    container.remove();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await renderWizard(setupIncompleteMock);
    await waitForAsync();

    expect(container.querySelector(".setup-wizard-container")).toBeTruthy();
    expect(container.querySelector(".setup-overview")).toBeNull();
    expect(container.textContent).toContain("Welcome to NOVAA!");
  });

  it("b) every request OK: no alert banner, Required/Recommended headings, OK badges", async () => {
    await renderOverview();

    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.textContent).toContain("Required");
    expect(container.textContent).toContain("Recommended");
    expect(container.textContent).toContain("Student registration link");
    expect(container.textContent).toContain("Registrations are open");
    // h1
    expect(container.querySelector("h1")?.textContent).toBe("College setup");
    // headings
    const h2s = Array.from(container.querySelectorAll("h2")).map((h) => h.textContent.trim());
    expect(h2s).toContain("Required");
    expect(h2s).toContain("Recommended");
    // badges
    expect(container.textContent).toContain("OK");
    expect(container.textContent).toContain("Active");
    expect(container.textContent).toContain("On");
    // Go to Dashboard button
    expect(container.textContent).toContain("Go to Dashboard");
  });

  it("c) departments request fails: error + Retry on that row; no Needs attention badge; no alert banner; Retry refetches", async () => {
    let deptCallCount = 0;
    api.get.mockImplementation((url) => {
      if (url === "/college/setup-status") return Promise.resolve({ data: setupCompletedMock });
      if (url === "/departments?includeInactive=true") {
        deptCallCount++;
        if (deptCallCount === 1)
          return Promise.reject({ response: { status: 500, data: { code: "SERVER_ERROR" } } });
        return Promise.resolve(overviewMocks["/departments?includeInactive=true"]);
      }
      if (overviewMocks[url]) return Promise.resolve(overviewMocks[url]);
      return Promise.resolve({ data: {} });
    });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: mockAdminUser }}>
          <CollegeSetupWizard />
        </AuthContext.Provider>
      );
    });
    await waitForAsync();

    const deptRow = Array.from(container.querySelectorAll(".so-row")).find((r) =>
      r.textContent.includes("Departments")
    );
    expect(deptRow).toBeTruthy();
    expect(deptRow.textContent).toContain("Couldn't load this. Check your connection and try again.");

    const retryBtn = deptRow.querySelector("button");
    expect(retryBtn).toBeTruthy();
    expect(retryBtn.textContent).toContain("Retry");

    // No Needs attention badge on error row
    expect(deptRow.querySelector(".so-badge")).toBeNull();
    // No alert banner
    expect(container.querySelector('[role="alert"]')).toBeNull();
    // Other rows still render
    expect(container.textContent).toContain("Email (SMTP)");
    expect(container.textContent).toContain("Courses");

    // Click Retry
    await act(async () => { retryBtn.click(); });
    await waitForAsync();

    const deptRowAfter = Array.from(container.querySelectorAll(".so-row")).find((r) =>
      r.textContent.includes("Departments")
    );
    expect(deptRowAfter.textContent).toContain("2 active");
    expect(deptRowAfter.textContent).toContain("1 inactive");
    expect(deptRowAfter.querySelector(".so-badge--green")).toBeTruthy();
  });

  it("d) fee enabled + no active gateway (both loaded): banner lists Payment gateway and Registration fee; header says Paid registrations are blocked", async () => {
    await renderOverview({
      "/admin/payment/gateways": {
        data: { success: true, gateways: [], count: 0, defaultGateway: null, allowChoice: false },
      },
      "/college/registration-fee-settings": {
        data: { enabled: true, effectiveEnabled: true, amount: 5000, currency: "INR", paymentGatewayConfigured: false, activePaymentGateways: [] },
      },
    });

    const banner = container.querySelector('[role="alert"]');
    expect(banner).toBeTruthy();
    expect(banner.textContent).toContain("Attention needed:");
    expect(banner.textContent).toContain("Payment gateway");
    expect(banner.textContent).toContain("Registration fee");

    expect(container.textContent).toContain("Paid registrations are blocked");

    const gwRow = Array.from(container.querySelectorAll(".so-row")).find((r) =>
      r.textContent.includes("Payment gateway")
    );
    expect(gwRow.querySelector(".so-badge--red")).toBeTruthy();
    expect(gwRow.textContent).toContain("Needs attention");

    const feeRow = Array.from(container.querySelectorAll(".so-row")).find((r) =>
      r.textContent.includes("Registration fee")
    );
    expect(feeRow.querySelector(".so-badge--red")).toBeTruthy();
    expect(feeRow.textContent).toContain("Needs attention");
  });

  it("e) fee enabled + gateways request fails: no red banner; gateway row shows error + Retry", async () => {
    api.get.mockImplementation((url) => {
      if (url === "/college/setup-status") return Promise.resolve({ data: setupCompletedMock });
      if (url === "/admin/payment/gateways")
        return Promise.reject({ response: { status: 500, data: { code: "SERVER_ERROR" } } });
      if (overviewMocks[url]) return Promise.resolve(overviewMocks[url]);
      return Promise.resolve({ data: {} });
    });
    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: mockAdminUser }}>
          <CollegeSetupWizard />
        </AuthContext.Provider>
      );
    });
    await waitForAsync();

    expect(container.querySelector('[role="alert"]')).toBeNull();

    const gwRow = Array.from(container.querySelectorAll(".so-row")).find((r) =>
      r.textContent.includes("Payment gateway")
    );
    expect(gwRow).toBeTruthy();
    expect(gwRow.textContent).toContain("Couldn't load this. Check your connection and try again.");
    expect(gwRow.querySelector("button")?.textContent).toContain("Retry");
  });

  it("f) fee off + no gateway: gateway row Optional, fee row Off, no banner", async () => {
    await renderOverview({
      "/admin/payment/gateways": {
        data: { success: true, gateways: [], count: 0, defaultGateway: null, allowChoice: false },
      },
      "/college/registration-fee-settings": {
        data: { enabled: false, effectiveEnabled: false, amount: 0, currency: "INR", paymentGatewayConfigured: false, activePaymentGateways: [] },
      },
    });

    expect(container.querySelector('[role="alert"]')).toBeNull();

    const gwRow = Array.from(container.querySelectorAll(".so-row")).find((r) =>
      r.textContent.includes("Payment gateway")
    );
    expect(gwRow.querySelector(".so-badge--neutral")).toBeTruthy();
    expect(gwRow.textContent).toContain("Optional");

    const feeRow = Array.from(container.querySelectorAll(".so-row")).find((r) =>
      r.textContent.includes("Registration fee")
    );
    expect(feeRow.querySelector(".so-badge--neutral")).toBeTruthy();
    expect(feeRow.textContent).toContain("Off");
  });

  it("g) staff list empty: No staff added yet, not red, link aria-label Add staff", async () => {
    await renderOverview({
      "/college/staff": { data: { success: true, data: [] } },
    });

    const staffRow = Array.from(container.querySelectorAll(".so-row")).find((r) =>
      r.textContent.includes("Staff")
    );
    expect(staffRow).toBeTruthy();
    expect(staffRow.textContent).toContain("No staff added yet");
    expect(staffRow.querySelector(".so-badge--red")).toBeNull();
    expect(staffRow.querySelector(".so-badge--neutral")).toBeTruthy();
    expect(staffRow.textContent).toContain("Optional");

    const link = staffRow.querySelector(".so-link");
    expect(link).toBeTruthy();
    expect(link.textContent).toContain("Add staff");
    expect(link.getAttribute("aria-label")).toBe("Add staff");
  });

  it("h) active course without fee structure: Fee structures row Partial coverage with X of Y text; no banner", async () => {
    await renderOverview({
      "/courses?includeInactive=true": {
        data: {
          courses: [
            { _id: "course_1", name: "B.Tech CS", status: "ACTIVE", isActive: true },
            { _id: "course_2", name: "M.Tech CS", status: "ACTIVE", isActive: true },
            { _id: "course_3", name: "B.Tech EC", status: "ACTIVE", isActive: true },
            { _id: "course_4", name: "B.Tech ME", status: "ACTIVE", isActive: true },
          ],
        },
      },
      "/fees/structure": {
        data: {
          fees: [
            { _id: "fee_1", course_id: { _id: "course_1", name: "B.Tech CS" }, category: "GEN", totalFee: 100000 },
            { _id: "fee_2", course_id: { _id: "course_2", name: "M.Tech CS" }, category: "GEN", totalFee: 120000 },
          ],
        },
      },
    });

    const feeRow = Array.from(container.querySelectorAll(".so-row")).find((r) =>
      r.textContent.includes("Fee structures")
    );
    expect(feeRow).toBeTruthy();
    expect(feeRow.querySelector(".so-badge--amber")).toBeTruthy();
    expect(feeRow.textContent).toContain("Partial coverage");
    expect(feeRow.textContent).toContain("2 of 4 active courses covered");

    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("h2) fee disclosure: list collapsed by default; clicking shows courses and sets aria-expanded=true; clicking again hides", async () => {
    await renderOverview({
      "/courses?includeInactive=true": {
        data: {
          courses: [
            { _id: "course_1", name: "B.Tech CS", code: "BTCS", status: "ACTIVE", isActive: true },
            { _id: "course_2", name: "M.Tech CS", code: "MTCS", status: "ACTIVE", isActive: true },
            { _id: "course_3", name: "B.Tech EC", code: "BTEC", status: "ACTIVE", isActive: true },
            { _id: "course_4", name: "B.Tech ME", code: "BTEM", status: "ACTIVE", isActive: true },
          ],
        },
      },
      "/fees/structure": {
        data: {
          fees: [
            { _id: "fee_1", course_id: { _id: "course_1", name: "B.Tech CS" }, category: "GEN", totalFee: 100000 },
            { _id: "fee_2", course_id: { _id: "course_2", name: "M.Tech CS" }, category: "GEN", totalFee: 120000 },
          ],
        },
      },
    });

    // Find the disclosure button (should be in a separate li with class so-disclosure)
    const disclosureBtn = container.querySelector(".so-disclosure__btn");
    expect(disclosureBtn).toBeTruthy();
    expect(disclosureBtn.getAttribute("aria-expanded")).toBe("false");

    // The list should be hidden initially
    const list = container.querySelector(".so-disclosure__list");
    expect(list).toBeTruthy();
    expect(list.hidden).toBe(true);

    // Click to expand
    await act(async () => { disclosureBtn.click(); });
    await waitForAsync();

    expect(disclosureBtn.getAttribute("aria-expanded")).toBe("true");
    expect(list.hidden).toBe(false);

    // Course names and codes should be visible
    const items = list.querySelectorAll(".so-disclosure__item");
    expect(items.length).toBe(2); // 2 uncovered courses (course_3, course_4)
    expect(items[0].textContent).toContain("B.Tech EC");
    expect(items[0].textContent).toContain("BTEC");
    expect(items[1].textContent).toContain("B.Tech ME");
    expect(items[1].textContent).toContain("BTEM");

    // Click again to collapse
    await act(async () => { disclosureBtn.click(); });
    await waitForAsync();

    expect(disclosureBtn.getAttribute("aria-expanded")).toBe("false");
    expect(list.hidden).toBe(true);
  });

  it("h3) fee disclosure: each Add fee link has href /fees/create and correct aria-label", async () => {
    await renderOverview({
      "/courses?includeInactive=true": {
        data: {
          courses: [
            { _id: "course_1", name: "B.Tech CS", code: "BTCS", status: "ACTIVE", isActive: true },
            { _id: "course_2", name: "M.Tech CS", code: "MTCS", status: "ACTIVE", isActive: true },
            { _id: "course_3", name: "B.Tech EC", code: "BTEC", status: "ACTIVE", isActive: true },
          ],
        },
      },
      "/fees/structure": {
        data: {
          fees: [
            { _id: "fee_1", course_id: { _id: "course_1", name: "B.Tech CS" }, category: "GEN", totalFee: 100000 },
          ],
        },
      },
    });

    // Expand disclosure
    const disclosureBtn = container.querySelector(".so-disclosure__btn");
    await act(async () => { disclosureBtn.click(); });
    await waitForAsync();

    const addFeeLinks = container.querySelectorAll(".so-disclosure__add");
    expect(addFeeLinks.length).toBe(2); // 2 uncovered courses

    // Check each link (order: M.Tech CS, then B.Tech EC based on course array order)
    expect(addFeeLinks[0].getAttribute("href")).toBe("/fees/create");
    expect(addFeeLinks[0].getAttribute("aria-label")).toBe("Add fee for M.Tech CS");
    expect(addFeeLinks[1].getAttribute("href")).toBe("/fees/create");
    expect(addFeeLinks[1].getAttribute("aria-label")).toBe("Add fee for B.Tech EC");
  });

  it("h4) fee disclosure: no disclosure when all active courses are covered", async () => {
    await renderOverview({
      "/courses?includeInactive=true": {
        data: {
          courses: [
            { _id: "course_1", name: "B.Tech CS", code: "BTCS", status: "ACTIVE", isActive: true },
            { _id: "course_2", name: "M.Tech CS", code: "MTCS", status: "ACTIVE", isActive: true },
          ],
        },
      },
      "/fees/structure": {
        data: {
          fees: [
            { _id: "fee_1", course_id: { _id: "course_1", name: "B.Tech CS" }, category: "GEN", totalFee: 100000 },
            { _id: "fee_2", course_id: { _id: "course_2", name: "M.Tech CS" }, category: "GEN", totalFee: 120000 },
          ],
        },
      },
    });

    const disclosureBtn = container.querySelector(".so-disclosure__btn");
    expect(disclosureBtn).toBeNull();

    const disclosureList = container.querySelector(".so-disclosure__list");
    expect(disclosureList).toBeNull();

    // Should have green badge
    const feeRow = Array.from(container.querySelectorAll(".so-row")).find((r) =>
      r.textContent.includes("Fee structures")
    );
    expect(feeRow.querySelector(".so-badge--green")).toBeTruthy();
  });

  it("h5) fee disclosure: 20 uncovered courses all render inside scroll container with max-height", async () => {
    const courses = Array.from({ length: 25 }, (_, i) => ({
      _id: `course_${i + 1}`,
      name: `Course ${i + 1}`,
      code: `C${String(i + 1).padStart(3, "0")}`,
      status: "ACTIVE",
      isActive: true,
    }));

    await renderOverview({
      "/courses?includeInactive=true": { data: { courses } },
      "/fees/structure": {
        data: {
          fees: [
            { _id: "fee_1", course_id: { _id: "course_1", name: "Course 1" }, category: "GEN", totalFee: 100000 },
            { _id: "fee_2", course_id: { _id: "course_2", name: "Course 2" }, category: "GEN", totalFee: 100000 },
            { _id: "fee_3", course_id: { _id: "course_3", name: "Course 3" }, category: "GEN", totalFee: 100000 },
            { _id: "fee_4", course_id: { _id: "course_4", name: "Course 4" }, category: "GEN", totalFee: 100000 },
            { _id: "fee_5", course_id: { _id: "course_5", name: "Course 5" }, category: "GEN", totalFee: 100000 },
          ],
        },
      },
    });

    // Expand disclosure
    const disclosureBtn = container.querySelector(".so-disclosure__btn");
    await act(async () => { disclosureBtn.click(); });
    await waitForAsync();

    const list = container.querySelector(".so-disclosure__list");
    expect(list).toBeTruthy();

    // Should have 20 uncovered courses (25 total - 5 covered)
    const items = list.querySelectorAll(".so-disclosure__item");
    expect(items.length).toBe(20);

    // List should have max-height and overflow-y auto (via CSS class)
    expect(list.classList.contains("so-disclosure__list")).toBe(true);

    // Verify scroll container has max-height style (computed style would need browser, but class is present)
    const style = window.getComputedStyle(list);
    expect(style.maxHeight).not.toBe("none");
    expect(style.overflowY).toBe("auto");
  });

  it("h6) fee disclosure: disclosure text mentions approval is blocked", async () => {
    await renderOverview({
      "/courses?includeInactive=true": {
        data: {
          courses: [
            { _id: "course_1", name: "B.Tech CS", code: "BTCS", status: "ACTIVE", isActive: true },
            { _id: "course_2", name: "M.Tech CS", code: "MTCS", status: "ACTIVE", isActive: true },
          ],
        },
      },
      "/fees/structure": {
        data: {
          fees: [
            { _id: "fee_1", course_id: { _id: "course_1", name: "B.Tech CS" }, category: "GEN", totalFee: 100000 },
          ],
        },
      },
    });

    // Expand disclosure
    const disclosureBtn = container.querySelector(".so-disclosure__btn");
    await act(async () => { disclosureBtn.click(); });
    await waitForAsync();

    const note = container.querySelector(".so-disclosure__note");
    expect(note).toBeTruthy();
    expect(note.textContent).toContain("cannot be approved until a fee structure exists");
    expect(note.textContent).toContain("Coverage is checked per course");
    expect(note.textContent).toContain("approval also matches category and academic year");
  });

  it("h7) fee structures row Manage link goes to /fees/list", async () => {
    await renderOverview();

    const feeRow = Array.from(container.querySelectorAll(".so-row")).find((r) =>
      r.textContent.includes("Fee structures")
    );
    const manageLink = feeRow.querySelector(".so-link");
    expect(manageLink).toBeTruthy();
    expect(manageLink.getAttribute("href")).toBe("/fees/list");
  });

  it("h8) alert banner is absent when only amber (partial coverage) rows exist", async () => {
    await renderOverview({
      "/courses?includeInactive=true": {
        data: {
          courses: [
            { _id: "course_1", name: "B.Tech CS", status: "ACTIVE", isActive: true },
            { _id: "course_2", name: "M.Tech CS", status: "ACTIVE", isActive: true },
            { _id: "course_3", name: "B.Tech EC", status: "ACTIVE", isActive: true },
            { _id: "course_4", name: "B.Tech ME", status: "ACTIVE", isActive: true },
          ],
        },
      },
      "/fees/structure": {
        data: {
          fees: [
            { _id: "fee_1", course_id: { _id: "course_1", name: "B.Tech CS" }, category: "GEN", totalFee: 100000 },
            { _id: "fee_2", course_id: { _id: "course_2", name: "M.Tech CS" }, category: "GEN", totalFee: 120000 },
          ],
        },
      },
    });

    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("i) email configured with lastVerifiedAt null: Not verified badge (amber), no banner", async () => {
    await renderOverview({
      "/admin/email/config": {
        data: {
          success: true,
          configured: true,
          isActive: true,
          config: {
            id: "email_1",
            smtp: { host: "smtp.example.com", port: 587 },
            fromEmail: "admin@example.com",
            isActive: true,
            lastVerifiedAt: null,
            verified: false,
            verifiedBy: null,
            createdAt: "2025-01-01T10:00:00Z",
            updatedAt: "2025-01-01T10:00:00Z",
            hasPassword: true,
          },
        },
      },
    });

    const emailRow = Array.from(container.querySelectorAll(".so-row")).find((r) =>
      r.textContent.includes("Email (SMTP)")
    );
    expect(emailRow).toBeTruthy();
    expect(emailRow.querySelector(".so-badge--amber")).toBeTruthy();
    expect(emailRow.textContent).toContain("Not verified");

    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("j) current admin excluded from staff count, role breakdown shown", async () => {
    await renderOverview({
      "/college/staff": {
        data: {
          success: true,
          data: [
            { id: "admin_1", name: "College Admin", email: "admin@example.com", role: "COLLEGE_ADMIN", isActive: true },
            { id: "staff_1", name: "John Doe", email: "john@example.com", role: "TEACHER", isActive: true },
            { id: "staff_2", name: "Jane Smith", email: "jane@example.com", role: "HOD", isActive: true },
          ],
        },
      },
    });

    const staffRow = Array.from(container.querySelectorAll(".so-row")).find((r) =>
      r.textContent.includes("Staff")
    );
    expect(staffRow).toBeTruthy();
    expect(staffRow.textContent).toContain("2 staff members");
    expect(staffRow.textContent).toContain("1 Teacher");
    expect(staffRow.textContent).toContain("1 Hod");
  });

  it("k) inactive departments and courses not counted as active", async () => {
    await renderOverview();

    const deptRow = Array.from(container.querySelectorAll(".so-row")).find((r) =>
      r.textContent.includes("Departments")
    );
    expect(deptRow).toBeTruthy();
    expect(deptRow.textContent).toContain("2 active");
    expect(deptRow.textContent).toContain("1 inactive");

    // All 3 courses in default mock are ACTIVE
    const courseRow = Array.from(container.querySelectorAll(".so-row")).find((r) =>
      r.textContent.includes("Courses")
    );
    expect(courseRow).toBeTruthy();
    expect(courseRow.querySelector(".so-badge--green")).toBeTruthy();
  });

  it("l) 403 on staff row: no access message, no Retry button, other rows still render", async () => {
    api.get.mockImplementation((url) => {
      if (url === "/college/setup-status") return Promise.resolve({ data: setupCompletedMock });
      if (url === "/college/staff")
        return Promise.reject({ response: { status: 403, data: { code: "FORBIDDEN" } } });
      if (overviewMocks[url]) return Promise.resolve(overviewMocks[url]);
      return Promise.resolve({ data: {} });
    });
    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: mockAdminUser }}>
          <CollegeSetupWizard />
        </AuthContext.Provider>
      );
    });
    await waitForAsync();

    const staffRow = Array.from(container.querySelectorAll(".so-row")).find((r) =>
      r.textContent.includes("Staff")
    );
    expect(staffRow).toBeTruthy();
    expect(staffRow.textContent).toContain("You don't have access to this information.");
    expect(staffRow.querySelector("button")).toBeNull();

    expect(container.textContent).toContain("Email (SMTP)");
    expect(container.textContent).toContain("Departments");
    expect(container.textContent).toContain("Courses");
    expect(container.textContent).toContain("Fee structures");
    expect(container.textContent).toContain("Payment gateway");
    expect(container.textContent).toContain("Registration fee");
  });

  it("m) Copy calls navigator.clipboard.writeText with registration URL; Share button absent when navigator.share undefined", async () => {
    await renderOverview();

    const copyBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Copy")
    );
    expect(copyBtn).toBeTruthy();

    await act(async () => { copyBtn.click(); });

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      "http://localhost:5173/register/testcollege"
    );

    const shareExists = Array.from(container.querySelectorAll("button")).some((b) =>
      b.textContent.includes("Share")
    );
    expect(shareExists).toBe(false);
  });

  it("n) registration link request fails: only that card shows error + Retry; rest renders", async () => {
    api.get.mockImplementation((url) => {
      if (url === "/college/setup-status") return Promise.resolve({ data: setupCompletedMock });
      if (url === "/college/my-college")
        return Promise.reject({ response: { status: 500, data: { code: "SERVER_ERROR" } } });
      if (overviewMocks[url]) return Promise.resolve(overviewMocks[url]);
      return Promise.resolve({ data: {} });
    });
    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: mockAdminUser }}>
          <CollegeSetupWizard />
        </AuthContext.Provider>
      );
    });
    await waitForAsync();

    const linkCard = container.querySelector(".so-link-card");
    expect(linkCard).toBeTruthy();
    expect(linkCard.textContent).toContain("Couldn't load this. Check your connection and try again.");
    expect(linkCard.querySelector("button")?.textContent).toContain("Retry");

    expect(container.textContent).toContain("Required");
    expect(container.textContent).toContain("Recommended");
    expect(container.textContent).toContain("Email (SMTP)");
    expect(container.textContent).toContain("Departments");
    expect(container.textContent).toContain("Courses");
    expect(container.textContent).toContain("Fee structures");
    expect(container.textContent).toContain("Payment gateway");
    expect(container.textContent).toContain("Registration fee");
    expect(container.textContent).toContain("Document settings");
    expect(container.textContent).toContain("Staff");
  });

  it("o) /document-config/admin/college is never requested", async () => {
    await renderOverview();

    const allCalls = api.get.mock.calls.map(([url]) => url);
    expect(allCalls.some((url) => url.includes("document-config"))).toBe(false);
  });

  it("p) header text: plain Registrations are open when healthy; Registrations open, attention needed when a red row exists", async () => {
    // Healthy: no red rows
    await renderOverview();
    expect(container.textContent).toContain("Registrations are open");
    expect(container.textContent).not.toContain("attention needed");

    // Remount with a red row (email not configured)
    act(() => { root.unmount(); });
    container.remove();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await renderOverview({
      "/admin/email/config": {
        data: { success: true, configured: false, isActive: false },
      },
    });

    expect(container.textContent).toContain("Registrations open, attention needed");
  });

  // ==================== WIZARD TESTS (preserved) ====================

  it("wizard navigates to /fees/create and completes setup with 4 required steps even without staff", async () => {
    await renderWizard({
      setupCompleted: false,
      emailConfigured: true,
      steps: { email: true, departments: true, courses: true, fees: true, staff: false },
    });
    api.post.mockResolvedValueOnce({ data: { success: true } });
    await waitForAsync();

    expect(container.textContent).toContain("4 of 4 required steps completed");
    expect(container.textContent).toContain("100%");
    expect(container.textContent).toContain(
      "All required steps are complete. Finish setup to open student registrations"
    );
    expect(
      container.querySelector(".setup-live-banner .erp-btn-primary")?.textContent
    ).toContain("Finish Setup");

    const stepItems = Array.from(container.querySelectorAll(".setup-step"));
    await act(async () => { stepItems[4].click(); });
    await waitForAsync();

    const finishBtn = Array.from(
      container.querySelectorAll(".setup-wizard-footer button")
    ).find((b) => b.textContent.includes("Finish Setup"));
    expect(finishBtn).toBeTruthy();
    expect(finishBtn.disabled).toBe(false);

    await act(async () => { finishBtn.click(); });

    expect(api.post).toHaveBeenCalledWith("/college/setup-complete", {});
    expect(mockNavigate).toHaveBeenCalledWith("/dashboard");
  });

  it("wizard surfaces payment gateway warning when unconfigured and navigates to fee settings (#607)", async () => {
    await renderWizard({
      setupCompleted: false,
      emailConfigured: true,
      paymentGatewayConfigured: false,
      activePaymentGateways: [],
      steps: { email: true, departments: true, courses: true, fees: true, staff: false, paymentGateway: false },
    });
    await waitForAsync();

    const stepItems = Array.from(container.querySelectorAll(".setup-step"));
    await act(async () => { stepItems[3].click(); });
    await waitForAsync();

    expect(container.textContent).toContain("No Online Payment Gateway Configured");
    const gwBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Configure Payment Gateway")
    );
    expect(gwBtn).toBeTruthy();

    await act(async () => { gwBtn.click(); });
    expect(mockNavigate).toHaveBeenCalledWith("/system-settings/fees");
  });

  it("wizard displays active payment gateway badge when paymentGatewayConfigured is true (#607)", async () => {
    await renderWizard({
      setupCompleted: false,
      emailConfigured: true,
      paymentGatewayConfigured: true,
      activePaymentGateways: ["stripe"],
      steps: { email: true, departments: true, courses: true, fees: true, staff: false, paymentGateway: true },
    });
    await waitForAsync();

    const stepItems = Array.from(container.querySelectorAll(".setup-step"));
    await act(async () => { stepItems[3].click(); });
    await waitForAsync();

    expect(container.textContent).toContain("Online Payment Gateway Active (STRIPE)");
  });

  it("wizard shows incomplete progress and sets setupWizardSkipped when Skip for Now is clicked", async () => {
    await renderWizard({
      setupCompleted: false,
      emailConfigured: true,
      steps: { email: true, departments: false, courses: false, fees: false, staff: false },
    });
    await waitForAsync();

    expect(container.textContent).toContain("1 of 4 required steps completed");
    expect(container.textContent).toContain("25%");

    const skipBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Skip for Now")
    );
    expect(skipBtn).toBeTruthy();
    await act(async () => { skipBtn.click(); });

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
              name: "Test College",
              code: "tc001",
              registrationUrl: "http://localhost:5173/register/tc001",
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
    await waitForAsync();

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
              name: "Test College",
              code: "tc001",
              registrationUrl: "http://localhost:5173/register/tc001",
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
    await waitForAsync();

    expect(container.querySelector('[data-testid="mock-navigate"]')).toBeNull();
    expect(container.textContent).toContain(
      "College Setup Not Finalized — Student Admissions Closed"
    );
    const completeLink = container.querySelector('a[href="/college/setup-wizard"]');
    expect(completeLink).toBeTruthy();
    expect(completeLink.textContent).toContain("Complete Setup");
  });

  it("q) email config configured:false -> Email row Needs attention; alert banner contains Email", async () => {
    await renderOverview({
      "/admin/email/config": {
        data: { success: true, configured: false, isActive: false },
      },
    });

    const emailRow = Array.from(container.querySelectorAll(".so-row")).find((r) =>
      r.textContent.includes("Email (SMTP)")
    );
    expect(emailRow).toBeTruthy();
    expect(emailRow.querySelector(".so-badge--red")).toBeTruthy();
    expect(emailRow.textContent).toContain("Needs attention");

    const banner = container.querySelector('[role="alert"]');
    expect(banner).toBeTruthy();
    expect(banner.textContent).toContain("Email");
  });

  it("r) courses list empty -> Courses row Needs attention; alert banner contains Courses", async () => {
    await renderOverview({
      "/courses?includeInactive=true": {
        data: { courses: [] },
      },
    });

    const coursesRow = Array.from(container.querySelectorAll(".so-row")).find((r) =>
      r.textContent.includes("Courses")
    );
    expect(coursesRow).toBeTruthy();
    expect(coursesRow.querySelector(".so-badge--red")).toBeTruthy();
    expect(coursesRow.textContent).toContain("Needs attention");

    const banner = container.querySelector('[role="alert"]');
    expect(banner).toBeTruthy();
    expect(banner.textContent).toContain("Courses");
  });

  it("s) clicking Go to Dashboard navigates to /dashboard", async () => {
    await renderOverview();

    const dashBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Go to Dashboard")
    );
    expect(dashBtn).toBeTruthy();

    await act(async () => { dashBtn.click(); });

    expect(mockNavigate).toHaveBeenCalledWith("/dashboard");
  });

  it("t) when navigator.share is defined, the Share button IS in the document", async () => {
    Object.defineProperty(navigator, "share", {
      value: vi.fn().mockResolvedValue(undefined),
      configurable: true,
    });

    await renderOverview();

    const shareExists = Array.from(container.querySelectorAll("button")).some((b) =>
      b.textContent.includes("Share")
    );
    expect(shareExists).toBe(true);
  });

  it("u) 2 active + 1 inactive staff (plus admin) -> 2 staff members and 1 inactive", async () => {
    await renderOverview({
      "/college/staff": {
        data: {
          success: true,
          data: [
            { id: "admin_1", name: "College Admin", role: "COLLEGE_ADMIN", isActive: true },
            { id: "staff_1", name: "John Doe", role: "TEACHER", isActive: true },
            { id: "staff_2", name: "Jane Smith", role: "HOD", isActive: true },
            { id: "staff_3", name: "Bob Old", role: "TEACHER", isActive: false },
          ],
        },
      },
    });

    const staffRow = Array.from(container.querySelectorAll(".so-row")).find((r) =>
      r.textContent.includes("Staff")
    );
    expect(staffRow).toBeTruthy();
    expect(staffRow.textContent).toContain("2 staff members");
    expect(staffRow.textContent).toContain("1 inactive");
    expect(staffRow.querySelector(".so-badge--red")).toBeNull();
  });

  it("v) only inactive staff (no active) -> No active staff and N inactive", async () => {
    await renderOverview({
      "/college/staff": {
        data: {
          success: true,
          data: [
            { id: "staff_1", name: "Bob Old", role: "TEACHER", isActive: false },
          ],
        },
      },
    });

    const staffRow = Array.from(container.querySelectorAll(".so-row")).find((r) =>
      r.textContent.includes("Staff")
    );
    expect(staffRow).toBeTruthy();
    expect(staffRow.textContent).toContain("No active staff");
    expect(staffRow.textContent).toContain("1 inactive");
    expect(staffRow.querySelector(".so-badge--red")).toBeNull();
  });

  // Wizard tests for reviewPath navigation
  it("wizard: steps.staff false -> step 5 shows Optional tag and Create Staff button", async () => {
    await renderWizard({
      setupCompleted: false,
      emailConfigured: false,
      steps: { email: false, departments: false, courses: false, fees: false, staff: false },
    });
    await waitForAsync();

    // Click on step 5 (staff) - index 4
    const stepButtons = container.querySelectorAll(".setup-step");
    await act(async () => { stepButtons[4].click(); });
    await waitForAsync();

    const optionalTag = container.querySelector(".setup-step-optional-tag");
    expect(optionalTag).toBeTruthy();
    expect(optionalTag.textContent).toBe("Optional");

    const badge = container.querySelector(".setup-step-badge--optional");
    expect(badge).toBeTruthy();
    expect(badge.textContent).toBe("Optional");

    const ctaBtn = container.querySelector(".erp-btn-primary");
    expect(ctaBtn).toBeTruthy();
    expect(ctaBtn.textContent).toContain("Create Staff");
    expect(ctaBtn.textContent).not.toContain("Review");
  });

  it("wizard: steps.staff true -> Completed + Review Staff navigates to /college/staff", async () => {
    await renderWizard({
      setupCompleted: false,
      emailConfigured: true,
      steps: { email: true, departments: true, courses: true, fees: true, staff: true },
    });
    await waitForAsync();

    const stepButtons = container.querySelectorAll(".setup-step");
    await act(async () => { stepButtons[4].click(); });
    await waitForAsync();

    const completedPill = container.querySelector(".setup-step-complete-pill");
    expect(completedPill).toBeTruthy();

    const reviewBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Review Staff")
    );
    expect(reviewBtn).toBeTruthy();
    await act(async () => { reviewBtn.click(); });
    expect(mockNavigate).toHaveBeenCalledWith("/college/staff");
  });

  it("wizard: departments complete -> Review Departments navigates to /departments", async () => {
    await renderWizard({
      setupCompleted: false,
      emailConfigured: true,
      steps: { email: true, departments: true, courses: false, fees: false, staff: false },
    });
    await waitForAsync();

    const stepButtons = container.querySelectorAll(".setup-step");
    await act(async () => { stepButtons[1].click(); }); // departments is index 1
    await waitForAsync();

    const reviewBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Review Departments")
    );
    expect(reviewBtn).toBeTruthy();
    await act(async () => { reviewBtn.click(); });
    expect(mockNavigate).toHaveBeenCalledWith("/departments");
  });

  it("wizard: fees complete -> Review Fee Structures navigates to /fees/list", async () => {
    await renderWizard({
      setupCompleted: false,
      emailConfigured: true,
      steps: { email: true, departments: true, courses: true, fees: true, staff: false },
    });
    await waitForAsync();

    const stepButtons = container.querySelectorAll(".setup-step");
    await act(async () => { stepButtons[3].click(); }); // fees is index 3
    await waitForAsync();

    const reviewBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Review Fee Structures")
    );
    expect(reviewBtn).toBeTruthy();
    await act(async () => { reviewBtn.click(); });
    expect(mockNavigate).toHaveBeenCalledWith("/fees/list");
  });
});
