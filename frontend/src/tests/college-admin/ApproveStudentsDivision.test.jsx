import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import MockAdapter from "axios-mock-adapter";
import api from "../../api/axios";
import ApproveStudents from "../../pages/dashboard/College-Admin/ApproveStudents";
import { AuthContext } from "../../auth/AuthContext";
import {
  extractDivisionsList,
  extractDivisionMetadata,
  isStudentDivisionMissingForEnrollment,
  needsNoTimetableConfirmation,
} from "../../utils/divisionParser";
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
  default: ({ isOpen, onConfirm, confirmDisabled, confirmText, title, children }) =>
    isOpen ? (
      <div data-testid="confirm-modal">
        <h4>{title}</h4>
        {children}
        <button
          type="button"
          data-testid="confirm-modal-submit"
          disabled={Boolean(confirmDisabled)}
          onClick={onConfirm}
        >
          {confirmText}
        </button>
      </div>
    ) : null,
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

  it("does not fall back to hardcoded A-D options when /students/college-divisions returns empty", async () => {
    mock.onGet("/students/college-divisions").reply(200, {
      success: true,
      data: { divisions: [] },
    });

    await renderPage();

    await act(async () => {
      container.querySelector('input[aria-label="Select all rows"]').click();
    });
    await act(async () => {
      container.querySelector(".btn-bulk-division").click();
      await flushPromises();
    });

    expect(container.querySelector(".modal-body select")).toBeNull();
    expect(container.querySelector(".modal-body").textContent).toContain(
      "No divisions are configured in active timetables for this college",
    );
  });

  it("allows enrollment without division when common timetable exists, and requires explicit confirmation when no active timetable exists", async () => {
    expect(
      isStudentDivisionMissingForEnrollment({ division: null, divisionRequired: false }),
    ).toBe(false);
    expect(
      isStudentDivisionMissingForEnrollment({ division: null, divisionRequired: true }),
    ).toBe(true);
    expect(
      needsNoTimetableConfirmation({ division: "A", hasActiveTimetable: false }),
    ).toBe(true);
    expect(
      needsNoTimetableConfirmation({ division: null, hasActiveTimetable: true }),
    ).toBe(false);

    const meta = extractDivisionMetadata({
      success: true,
      data: {
        divisions: [],
        divisionRequired: false,
        hasCommonTimetable: true,
        hasActiveTimetable: true,
      },
    });
    expect(meta.divisionRequired).toBe(false);
    expect(meta.hasCommonTimetable).toBe(true);
    expect(meta.hasActiveTimetable).toBe(true);

    let capturedConfirmBody = null;
    mock.onGet("/students/approved-students?limit=10000").reply(200, {
      success: true,
      data: [
        {
          _id: "stu-nd",
          fullName: "Neha Kulkarni",
          email: "neha@test.com",
          status: "APPROVED",
          division: null,
          divisionRequired: false,
          hasActiveTimetable: false,
          admissionYear: 2026,
          department_id: { name: "PG CS" },
          course_id: { name: "M.Tech AI" },
        },
        {
          _id: "stu-div",
          fullName: "Rohan Joshi",
          email: "rohan@test.com",
          status: "APPROVED",
          division: null,
          divisionRequired: true,
          hasActiveTimetable: true,
          admissionYear: 2026,
          department_id: { name: "CS" },
          course_id: { name: "B.Tech CS" },
        },
      ],
    });
    mock.onPut("/students/stu-nd/confirm-enrollment").reply((config) => {
      capturedConfirmBody = JSON.parse(config.data || "{}");
      return [200, { message: "Enrollment confirmed successfully", student: { id: "stu-nd", status: "ENROLLED" } }];
    });

    await renderPage();

    const enrollBtns = container.querySelectorAll('button[aria-label="Confirm Enrollment"]');
    expect(enrollBtns.length).toBe(2);
    expect(enrollBtns[0].disabled).toBe(false);
    expect(enrollBtns[1].disabled).toBe(true);

    // Single enroll for student without active timetable requires checking explicit box
    await act(async () => {
      enrollBtns[0].click();
      await flushPromises();
    });

    const modal = container.querySelector('[data-testid="confirm-modal"]');
    expect(modal).not.toBeNull();
    const submitBtn = modal.querySelector('[data-testid="confirm-modal-submit"]');
    expect(submitBtn.disabled).toBe(true);

    const checkbox = modal.querySelector('input[type="checkbox"]');
    expect(checkbox).not.toBeNull();
    await act(async () => {
      checkbox.click();
    });
    expect(submitBtn.disabled).toBe(false);

    await act(async () => {
      submitBtn.click();
      await flushPromises();
    });
    expect(capturedConfirmBody).toEqual({ confirmWithoutTimetable: true });

    // Bulk confirm distinguishes no-timetable confirmation vs missing-division skip
    await act(async () => {
      container.querySelector('input[aria-label="Select all rows"]').click();
    });

    await act(async () => {
      container.querySelector(".btn-bulk-enroll").click();
      await flushPromises();
    });

    const bulkBody = container.querySelector(".modal-body").textContent;
    expect(bulkBody).toContain("No Active Timetable (Confirmation Required)");
    expect(bulkBody).toContain("Missing / Unlisted Division (Will be skipped)");
  });

  it("filters Without Division across all matching students without rendering a Division column", async () => {
    const allStudents = [
      ...Array.from({ length: 10 }, (_, idx) => ({
        _id: `div-stu-${idx}`,
        fullName: `Div Student ${idx}`,
        email: `div${idx}@test.com`,
        status: "ENROLLED",
        division: "A",
        divisionRequired: true,
        hasActiveTimetable: true,
        admissionYear: 2026,
        department_id: { name: "CS" },
        course_id: { name: "B.Tech CS" },
      })),
      {
        _id: "enr-nodiv-11",
        fullName: "Enrolled Without Div",
        email: "enrolled.nodiv@test.com",
        status: "ENROLLED",
        division: null,
        divisionRequired: false,
        hasActiveTimetable: true,
        hasCommonTimetable: true,
        admissionYear: 2026,
        department_id: { name: "PG CS" },
        course_id: { name: "M.Tech AI" },
      },
    ];

    mock.onGet("/students/approved-students?limit=10000").reply(200, {
      success: true,
      data: allStudents,
    });
    mock
      .onGet("/students/approved-students?limit=10000&divisionFilter=WITHOUT_DIVISION")
      .reply(200, {
        success: true,
        data: [allStudents[10]],
      });

    await renderPage();

    const headerTexts = Array.from(container.querySelectorAll("th")).map((th) =>
      th.textContent.trim(),
    );
    expect(headerTexts).not.toContain("Division");
    expect(container.textContent).toContain("Div Student 0");
    // Student #11 is on page 2 initially
    expect(container.textContent).not.toContain("Enrolled Without Div");

    const filterSelect = container.querySelector('select[aria-label="Filter by division"]');
    expect(filterSelect).not.toBeNull();
    await setSelectValue(filterSelect, "WITHOUT_DIVISION");
    await act(async () => {
      await flushPromises();
    });

    expect(container.textContent).toContain("Enrolled Without Div");
    expect(container.textContent).not.toContain("Div Student 0");
  });
});
