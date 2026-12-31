import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { mockApiGet, capturedExports } = vi.hoisted(() => ({
  mockApiGet: vi.fn(),
  capturedExports: [],
}));

vi.mock("../../api/axios", () => ({
  default: {
    get: mockApiGet,
  },
}));

vi.mock("react-toastify", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    dismiss: vi.fn(),
  },
}));

vi.mock("../../components/Loading", () => ({
  default: ({ text }) => <div data-testid="loading">{text || "Loading"}</div>,
}));

vi.mock("../../components/ApiError", () => ({
  default: ({ title, message }) => (
    <div data-testid="api-error">
      <span>{title}</span>
      <span>{message}</span>
    </div>
  ),
}));

vi.mock("../../components/Breadcrumb", () => ({
  default: () => <nav data-testid="breadcrumb" />,
}));

vi.mock("../../components/PageHeader", () => ({
  default: ({ title, subtitle, children, actions }) => (
    <header data-testid="page-header">
      <h1>{title}</h1>
      <p>{subtitle}</p>
      {children}
      <div data-testid="page-header-actions">{actions}</div>
    </header>
  ),
}));

vi.mock("../../components/ExportButtons", () => ({
  default: (props) => {
    capturedExports.push(props);
    return <div data-testid="export-buttons" data-filename={props.filename} />;
  },
}));

vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }) => <div data-testid="recharts-container">{children}</div>,
  BarChart: ({ data, children }) => (
    <div data-testid="course-wise-barchart" data-count={data?.length || 0}>
      {data?.map((item) => (
        <div key={item.courseId || item.courseName} data-testid="course-bar-item">
          {item.courseName} ({item.courseCode}): {item.totalStudents}
        </div>
      ))}
      {children}
    </div>
  ),
  Bar: ({ children }) => <div data-testid="recharts-bar">{children}</div>,
  XAxis: () => null,
  YAxis: () => null,
  CartesianGrid: () => null,
  Tooltip: () => null,
  Cell: () => null,
  PieChart: ({ children }) => <div data-testid="recharts-pie">{children}</div>,
  Pie: () => null,
  Legend: () => null,
}));

import AdminReports from "../../pages/dashboard/College-Admin/Reports/AdminReports";

const flushPromises = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("AdminReports (#600)", () => {
  let container;
  let root;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    capturedExports.length = 0;
    mockApiGet.mockReset();
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    globalThis.IS_REACT_ACT_ENVIRONMENT = false;
  });

  it("renders reconciled totalApplications counts, rates, exports, and Course-Wise Admissions chart", async () => {
    mockApiGet.mockImplementation((url) => {
      if (url === "/reports/admissions/college-admin-summary") {
        return Promise.resolve({
          data: {
            total: 15,
            totalApplications: 10,
            approved: 6,
            pending: 2,
            rejected: 2,
            approvedPercentage: "60.0",
            pendingPercentage: "20.0",
            rejectedPercentage: "20.0",
          },
        });
      }
      if (url === "/reports/admissions/course-wise") {
        return Promise.resolve({
          data: [
            {
              courseId: "c1",
              courseName: "B.Tech Computer Science",
              courseCode: "CS101",
              totalStudents: 4,
            },
            {
              courseId: "c2",
              courseName: "B.Tech Artificial Intelligence",
              courseCode: "AI201",
              totalStudents: 2,
            },
          ],
        });
      }
      return Promise.reject(new Error(`Unexpected URL: ${url}`));
    });

    await act(async () => {
      root.render(<AdminReports />);
      await flushPromises();
    });

    const text = container.textContent;

    expect(mockApiGet).toHaveBeenCalledWith("/reports/admissions/college-admin-summary");
    expect(mockApiGet).toHaveBeenCalledWith("/reports/admissions/course-wise");

    // Uses totalApplications (10) rather than inflated data.total (15)
    expect(text).toContain("6 out of 10 applications approved");
    expect(text).not.toContain("6 out of 15");

    // Breakdown Total Applications metric shows 10 (not 15)
    const breakdownTotalMetric = Array.from(container.querySelectorAll(".metrics-grid .metric-item")).find(
      (el) => el.textContent.includes("Total Applications")
    );
    expect(breakdownTotalMetric?.querySelector(".metric-value")?.textContent?.trim()).toBe("10");

    // Top Total Applications stat card shows 10
    const primaryStatCard = Array.from(container.querySelectorAll(".stats-grid .stat-card")).find(
      (el) => el.textContent.includes("Total Applications")
    );
    expect(primaryStatCard?.querySelector(".stat-value")?.textContent?.trim()).toBe("10");
    expect(text).toContain("Approved + Pending + Rejected (15 total records)");

    // Status overview total row shows 10
    const statusTotalCount = container.querySelector(".status-item.total .status-count");
    expect(statusTotalCount?.textContent?.trim()).toBe("10");

    // Course-Wise Admissions chart renders enrolled + approved course totals
    expect(text).toContain("Course-Wise Admissions");
    expect(text).toContain("6 Approved & Enrolled");
    expect(text).toContain("Includes Approved, Enrolled, Seat Confirmed, and Offer Made students per course");
    const barChart = container.querySelector('[data-testid="course-wise-barchart"]');
    expect(barChart).not.toBeNull();
    expect(barChart.getAttribute("data-count")).toBe("2");
    expect(text).toContain("B.Tech Computer Science (CS101): 4");
    expect(text).toContain("B.Tech Artificial Intelligence (AI201): 2");

    // ExportButtons data matches reconciled totalApplications and rates
    expect(capturedExports.length).toBeGreaterThan(0);
    const latestExport = capturedExports[capturedExports.length - 1];
    expect(latestExport.data).toEqual([
      { metric: "Total Applications", value: 10 },
      { metric: "Approved Students", value: 6 },
      { metric: "Pending Approvals", value: 2 },
      { metric: "Rejected", value: 2 },
      { metric: "Approval Rate", value: "60%" },
      { metric: "Pending Rate", value: "20%" },
      { metric: "Rejected Rate", value: "20%" },
      { metric: "Total Registered Records (All Statuses)", value: 15 },
    ]);
  });

  it("still renders admission summary cleanly when course-wise endpoint returns empty or rejects", async () => {
    mockApiGet.mockImplementation((url) => {
      if (url === "/reports/admissions/college-admin-summary") {
        return Promise.resolve({
          data: {
            total: 5,
            totalApplications: 4,
            approved: 2,
            pending: 1,
            rejected: 1,
            approvedPercentage: "50.0",
            pendingPercentage: "25.0",
            rejectedPercentage: "25.0",
          },
        });
      }
      if (url === "/reports/admissions/course-wise") {
        return Promise.reject(new Error("Course-wise unavailable"));
      }
      return Promise.reject(new Error(`Unexpected URL: ${url}`));
    });

    await act(async () => {
      root.render(<AdminReports />);
      await flushPromises();
    });

    const text = container.textContent;
    expect(container.querySelector('[data-testid="api-error"]')).toBeNull();
    expect(text).toContain("2 out of 4 applications approved");
    expect(text).toContain("No approved or enrolled students found by course.");
    expect(container.querySelector('[data-testid="course-wise-barchart"]')).toBeNull();
  });
});
