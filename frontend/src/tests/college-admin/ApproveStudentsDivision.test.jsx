import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import MockAdapter from "axios-mock-adapter";
import api from "../../api/axios";
import ApproveStudents from "../../pages/dashboard/College-Admin/ApproveStudents";
import { AuthContext } from "../../auth/AuthContext";
import { extractDivisionsList } from "../../utils/divisionParser";
import { toast } from "react-toastify";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.React = React;

const mockNavigate = vi.fn();
vi.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
  useLocation: () => ({ pathname: "/college/approve-students", state: null }),
  Navigate: ({ to }) => <div data-testid="navigate-redirect" data-to={to} />,
  Link: ({ children, to }) => <a href={to}>{children}</a>,
}));

vi.mock("../../components/Breadcrumb", () => ({
  default: () => <nav data-testid="breadcrumb" />,
}));

vi.mock("../../components/PageHeader", () => ({
  default: ({ title, subtitle, actions }) => (
    <header data-testid="page-header">
      <h1>{title}</h1>
      <p>{subtitle}</p>
      {actions}
    </header>
  ),
}));

vi.mock("../../components/Pagination", () => ({
  default: () => <div data-testid="pagination" />,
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

vi.mock("../../components/ConfirmModal", () => ({
  default: () => null,
}));

vi.mock("react-toastify", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
  },
}));

const flushPromises = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("extractDivisionsList (#592)", () => {
  it("normalizes arrays, object envelopes with divisions, and ApiResponse nested data.divisions", () => {
    expect(extractDivisionsList(["A", "B"])).toEqual(["A", "B"]);
    expect(extractDivisionsList({ divisions: ["C", "D"], extra: true })).toEqual(["C", "D"]);
    expect(extractDivisionsList({ success: true, data: { divisions: ["E", "F"] } })).toEqual(["E", "F"]);
    expect(extractDivisionsList([" A ", null, "", "A", "B", undefined])).toEqual(["A", "B"]);
    expect(extractDivisionsList({})).toEqual([]);
  });
});

describe("ApproveStudents — Single & Bulk Division Assignment Modals (#592)", () => {
  let container;
  let root;
  let mock;

  const adminUser = {
    id: "admin-1",
    _id: "admin-1",
    name: "College Admin",
    role: "COLLEGE_ADMIN",
    college_id: "col-1",
  };

  const approvedStudents = [
    {
      _id: "stu-1",
      fullName: "Aarav Sharma",
      email: "aarav@test.com",
      status: "APPROVED",
      division: null,
      admissionYear: 2026,
      department_id: { name: "Computer Science" },
      course_id: { name: "B.Tech CSE" },
    },
    {
      _id: "stu-2",
      fullName: "Diya Patil",
      email: "diya@test.com",
      status: "APPROVED",
      division: null,
      admissionYear: 2026,
      department_id: { name: "Computer Science" },
      course_id: { name: "B.Tech CSE" },
    },
  ];

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mock = new MockAdapter(api);

    mock.onGet("/students/approved-students?limit=10000").reply(200, {
      success: true,
      data: approvedStudents,
    });

    vi.clearAllMocks();
  });

  afterEach(async () => {
    mock.restore();
    await act(async () => {
      root.unmount();
    });
    container.remove();
    document.querySelectorAll(".erp-staff-tooltip, .erp-action-tooltip").forEach((el) => el.remove());
  });

  const renderPage = async () => {
    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: adminUser, isAuthenticated: true }}>
          <ApproveStudents />
        </AuthContext.Provider>
      );
      await flushPromises();
    });
  };

  const setSelectValue = async (selectEl, value) => {
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set;
      setter.call(selectEl, value);
      selectEl.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };

  it("populates single-student division dropdown from ApiResponse object envelope and allows retry after failed save", async () => {
    // Return multi-key ApiResponse so axios leaves payload as { divisions, academicContext, ... }
    mock.onGet("/students/stu-1/valid-divisions").reply(200, {
      success: true,
      message: "Valid divisions fetched successfully",
      data: {
        divisions: ["D1", "D2"],
        academicContext: { semester: 1 },
      },
    });

    await renderPage();

    const assignBtns = container.querySelectorAll('button[aria-label="Assign Division"]');
    expect(assignBtns.length).toBeGreaterThan(0);

    await act(async () => {
      assignBtns[0].click();
      await flushPromises();
    });

    const select = container.querySelector(".modal-body select");
    expect(select).not.toBeNull();
    const optionsText = Array.from(select.querySelectorAll("option")).map((o) => o.textContent.trim());
    expect(optionsText).toEqual(["-- Select Division --", "D1", "D2"]);

    // Simulate failed PUT on D1 first — modal must remain open & assignable for retry
    mock.onPut("/students/stu-1").replyOnce(400, {
      success: false,
      error: {
        code: "INVALID_DIVISION",
        message: 'Invalid division "D1"',
      },
    });

    await setSelectValue(select, "D1");

    const saveBtn = Array.from(container.querySelectorAll(".modal-footer button")).find((b) =>
      b.textContent.includes("Save Division")
    );
    expect(saveBtn).not.toBeNull();

    await act(async () => {
      saveBtn.click();
      await flushPromises();
    });

    expect(toast.error).toHaveBeenCalledWith('Invalid division "D1"', expect.any(Object));
    expect(container.querySelector(".modal-body select")).not.toBeNull();

    // Retry with D2 and succeed
    mock.onPut("/students/stu-1").replyOnce(200, {
      success: true,
      data: { student: { ...approvedStudents[0], division: "D2" } },
    });

    await setSelectValue(container.querySelector(".modal-body select"), "D2");
    await act(async () => {
      Array.from(container.querySelectorAll(".modal-footer button"))
        .find((b) => b.textContent.includes("Save Division"))
        .click();
      await flushPromises();
    });

    expect(toast.success).toHaveBeenCalledWith("Division assigned successfully", expect.any(Object));
    expect(container.querySelector(".modal-body")).toBeNull();
  });

  it("populates bulk division modal from /students/college-divisions instead of hardcoded fallback and shows partial failure warnings", async () => {
    mock.onGet("/students/college-divisions").reply(200, {
      success: true,
      message: "College divisions fetched successfully",
      data: {
        divisions: ["X", "Y"],
      },
    });

    mock.onPost("/students/bulk-assign-division").reply(200, {
      success: true,
      data: {
        totalRequested: 2,
        updatedCount: 1,
        failedCount: 1,
        updated: [{ studentId: "stu-1", fullName: "Aarav Sharma", division: "X" }],
        failed: [{ studentId: "stu-2", fullName: "Diya Patil", reason: "No timetable for course" }],
      },
    });

    await renderPage();

    const selectAllCheckbox = container.querySelector('input[aria-label="Select all rows"]');
    expect(selectAllCheckbox).not.toBeNull();

    await act(async () => {
      selectAllCheckbox.click();
    });

    const bulkDivisionBtn = container.querySelector(".btn-bulk-division");
    expect(bulkDivisionBtn).not.toBeNull();

    await act(async () => {
      bulkDivisionBtn.click();
      await flushPromises();
    });

    const bulkSelect = container.querySelector(".modal-body select");
    expect(bulkSelect).not.toBeNull();
    const bulkOptions = Array.from(bulkSelect.querySelectorAll("option")).map((o) => o.textContent.trim());
    expect(bulkOptions).toEqual(["-- Choose Division --", "Division X", "Division Y"]);

    await setSelectValue(bulkSelect, "X");

    const confirmBulkBtn = Array.from(container.querySelectorAll(".modal-footer button")).find((b) =>
      b.textContent.includes("Assign Division")
    );
    await act(async () => {
      confirmBulkBtn.click();
      await flushPromises();
    });

    expect(toast.success).toHaveBeenCalledWith("Successfully assigned Division X to 1 student(s)!");
    expect(toast.warning).toHaveBeenCalledWith(
      expect.stringContaining("Diya Patil (No timetable for course)"),
      expect.any(Object)
    );
  });
});
