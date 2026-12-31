import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { mockApiGet, mockNavigate } = vi.hoisted(() => ({
  mockApiGet: vi.fn(),
  mockNavigate: vi.fn(),
}));

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock("../../api/axios", () => ({
  default: {
    get: (...args) => mockApiGet(...args),
  },
}));

vi.mock("../../components/common/LogoImage", () => ({
  default: () => <div data-testid="mock-logo" />,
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
  LabelList: () => null,
  CartesianGrid: () => null,
  XAxis: () => null,
  YAxis: () => null,
  Tooltip: () => null,
}));

vi.mock("react-toastify", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { AuthContext } from "../../auth/AuthContext";
import CollegeAdminDashboard from "../../pages/dashboard/College-Admin/CollegeAdminDashboard";
import AdmissionDashboard from "../../pages/dashboard/Admission/AdmissionDashboard";

describe("Dashboard Enquiry KPI Cards & Quick Actions", () => {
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

  it("renders Student Enquiries Quick Action (without KPI card) on CollegeAdminDashboard", async () => {
    mockApiGet.mockImplementation((url) => {
      if (url === "/dashboard/college-admin") {
        return Promise.resolve({
          data: {
            college: { name: "Demo College", code: "DEMO", setupCompleted: true },
            stats: { totalStudents: 10, totalTeachers: 4, totalDepartments: 2, totalCourses: 3, pendingAdmissions: 1 },
            recentStudents: [],
            pendingAdmissions: [],
          },
        });
      }
      if (url === "/enquiries/stats") {
        return Promise.resolve({
          data: { total: 9, duplicateCount: 2, uniqueCount: 7, byStatus: { NEW: 4 } },
        });
      }
      return Promise.resolve({ data: { data: [] } });
    });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { role: "COLLEGE_ADMIN", name: "Admin" } }}>
          <MemoryRouter>
            <CollegeAdminDashboard />
          </MemoryRouter>
        </AuthContext.Provider>
      );
    });

    const enqKpi = container.querySelector('a.cad-kpi-card[href="/enquiries"]');
    expect(enqKpi).toBeNull();

    const enqQuick = container.querySelector('a.cad-quick-action-tile[href="/enquiries"]');
    expect(enqQuick).toBeTruthy();
    expect(enqQuick.textContent).toContain("Student Enquiries");
  });

  it("renders Student Enquiries KPI card and Quick Action on AdmissionDashboard", async () => {
    mockApiGet.mockImplementation((url) => {
      if (url === "/admission/dashboard") {
        return Promise.resolve({
          data: {
            pendingCount: 3,
            approvalsThisWeek: 5,
            rejectionsThisWeek: 1,
            recentApplications: [],
          },
        });
      }
      if (url === "/enquiries/stats") {
        return Promise.resolve({
          data: { total: 14, duplicateCount: 1, uniqueCount: 13, byStatus: { NEW: 6 } },
        });
      }
      return Promise.resolve({ data: {} });
    });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { role: "ADMISSION_OFFICER", name: "Officer" } }}>
          <MemoryRouter>
            <AdmissionDashboard />
          </MemoryRouter>
        </AuthContext.Provider>
      );
    });

    const kpiRegion = container.querySelector('[aria-label="Student Enquiries: 14"]');
    expect(kpiRegion).toBeTruthy();
    expect(kpiRegion.textContent).toContain("6 new leads");

    await act(async () => {
      kpiRegion.click();
    });
    expect(mockNavigate).toHaveBeenCalledWith("/enquiries");

    const quickCards = Array.from(container.querySelectorAll(".quick-action-card"));
    const enqQuick = quickCards.find((el) => el.textContent.includes("Student Enquiries"));
    expect(enqQuick).toBeTruthy();
    await act(async () => {
      enqQuick.click();
    });
    expect(mockNavigate).toHaveBeenCalledWith("/enquiries");
  });
});
