import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import MockAdapter from "axios-mock-adapter";
import api from "../../api/axios";
import CreateStaff from "../../pages/dashboard/College-Admin/CreateStaff";
import EditStaffProfile from "../../pages/dashboard/College-Admin/EditStaffProfile";
import { AuthContext } from "../../auth/AuthContext";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const mockNavigate = vi.fn();
let mockRouteParams = { userId: "hod-user-1" };

vi.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
  useParams: () => mockRouteParams,
}));

vi.mock("../../components/Breadcrumb", () => ({
  default: () => <nav data-testid="breadcrumb" />,
}));

vi.mock("../../components/Loading", () => ({
  default: ({ text }) => <div data-testid="loading">{text}</div>,
}));

vi.mock("../../components/ApiError", () => ({
  default: ({ message }) => <div data-testid="api-error">{message}</div>,
}));

vi.mock("../../components/ChangeEmailModal", () => ({
  default: () => null,
}));

vi.mock("react-toastify", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  },
}));

vi.mock("framer-motion", () => ({
  motion: {
    div: ({ children, className, style, onClick, ...props }) => {
      const clean = { ...props };
      delete clean.whileHover;
      delete clean.whileTap;
      delete clean.initial;
      delete clean.animate;
      delete clean.exit;
      delete clean.transition;
      delete clean.variants;
      delete clean.custom;
      return (
        <div className={className} style={style} onClick={onClick} {...clean}>
          {children}
        </div>
      );
    },
    button: ({ children, className, style, onClick, type, disabled, ...props }) => {
      const clean = { ...props };
      delete clean.whileHover;
      delete clean.whileTap;
      delete clean.initial;
      delete clean.animate;
      delete clean.exit;
      delete clean.transition;
      return (
        <button
          type={type || "button"}
          className={className}
          style={style}
          onClick={onClick}
          disabled={disabled}
          {...clean}
        >
          {children}
        </button>
      );
    },
  },
  AnimatePresence: ({ children }) => <>{children}</>,
}));

const flushPromises = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
};

const setInputValue = (el, value) => {
  const proto =
    el.tagName === "SELECT"
      ? window.HTMLSelectElement.prototype
      : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
  setter.call(el, value);
  el.dispatchEvent(new Event("change", { bubbles: true }));
};

describe("HOD Multi-Subject Support (#599) — CreateStaff & EditStaffProfile", () => {
  let container;
  let root;
  let mock;

  const adminUser = {
    id: "admin-1",
    role: "COLLEGE_ADMIN",
    name: "Admin",
    college_id: "col-1",
  };

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mock = new MockAdapter(api);
    mockRouteParams = { userId: "hod-user-1" };
    vi.clearAllMocks();
  });

  afterEach(() => {
    mock.restore();
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("CreateStaff allows selecting multiple subjects for HOD and submits subjectIds array", async () => {
    mock.onGet("/departments").reply(200, {
      success: true,
      data: [{ _id: "dept-1", name: "Computer Science", code: "CS" }],
    });
    mock.onGet("/courses/department/dept-1").reply(200, {
      success: true,
      courses: [{ _id: "course-1", name: "B.Tech CSE" }],
    });
    mock.onGet("/subjects/course/course-1").reply(200, {
      success: true,
      subjects: [
        { _id: "sub-1", name: "Algorithms", code: "ALG", status: "ACTIVE" },
        { _id: "sub-2", name: "Operating Systems", code: "OS", status: "ACTIVE" },
        {
          _id: "sub-3",
          name: "Compiler Design",
          code: "CD",
          status: "ACTIVE",
          teacher_id: { _id: "other-teacher", name: "Prof. X" },
        },
      ],
    });

    let postedPayload = null;
    mock.onPost("/college/staff").reply((config) => {
      postedPayload = JSON.parse(config.data);
      return [
        201,
        {
          success: true,
          message: "Created",
          emailDelivered: true,
          data: {
            user: { id: "u1", name: postedPayload.name, email: postedPayload.email, role: "HOD" },
            teacher: { id: "t1", employeeId: "EMP-1", subjectsAssigned: 2 },
          },
        },
      ];
    });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: adminUser }}>
          <CreateStaff />
        </AuthContext.Provider>,
      );
    });
    await flushPromises();

    await act(async () => {
      setInputValue(container.querySelector('input[name="name"]'), "Dr. HOD");
      setInputValue(container.querySelector('input[name="email"]'), "hod@college.edu");
      setInputValue(container.querySelector('select[name="role"]'), "HOD");
    });
    await flushPromises();

    await act(async () => {
      setInputValue(container.querySelector('select[name="departmentId"]'), "dept-1");
    });
    await flushPromises();

    await act(async () => {
      setInputValue(container.querySelector('select[name="course"]'), "course-1");
    });
    await flushPromises();

    const checkboxes = Array.from(container.querySelectorAll('input[type="checkbox"][name="subjectIds"]'));
    expect(checkboxes).toHaveLength(3);
    expect(checkboxes[0].disabled).toBe(false);
    expect(checkboxes[1].disabled).toBe(false);
    expect(checkboxes[2].disabled).toBe(true);

    await act(async () => {
      checkboxes[0].click();
    });
    await act(async () => {
      checkboxes[1].click();
    });

    const form = container.querySelector("form");
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await flushPromises();

    expect(postedPayload).toBeTruthy();
    expect(postedPayload.role).toBe("HOD");
    expect(postedPayload.courseId).toBe("course-1");
    expect(postedPayload.subjectIds).toEqual(["sub-1", "sub-2"]);
    expect(postedPayload.subjectId).toBeUndefined();
  });

  it("EditStaffProfile preserves pre-selected HOD subjects on load, disables others' subjects, resets on course change, and submits subjectIds", async () => {
    mock.onGet("/college/staff/profile/hod-user-1").reply(200, {
      success: true,
      data: {
        id: "hod-user-1",
        name: "Prof. HOD",
        email: "hod1@college.edu",
        role: "HOD",
        teacher: {
          id: "hod-teacher-1",
          departmentId: "dept-1",
          courses: [{ _id: "course-1", name: "B.Tech CSE" }],
          subjects: [
            { _id: "sub-1", name: "Algorithms", code: "ALG" },
            { _id: "sub-2", name: "Operating Systems", code: "OS" },
          ],
        },
      },
    });
    mock.onGet("/courses/department/dept-1").reply(200, {
      success: true,
      courses: [
        { _id: "course-1", name: "B.Tech CSE" },
        { _id: "course-2", name: "M.Tech CSE" },
      ],
    });
    mock.onGet("/subjects/course/course-1").reply(200, {
      success: true,
      subjects: [
        { _id: "sub-1", name: "Algorithms", code: "ALG", status: "ACTIVE", teacher_id: "hod-teacher-1" },
        { _id: "sub-2", name: "Operating Systems", code: "OS", status: "ACTIVE", teacher_id: "hod-teacher-1" },
        { _id: "sub-3", name: "DBMS", code: "DBMS", status: "ACTIVE", teacher_id: null },
        { _id: "sub-4", name: "AI", code: "AI", status: "ACTIVE", teacher_id: { _id: "other-t", name: "Other" } },
      ],
    });
    mock.onGet("/subjects/course/course-2").reply(200, {
      success: true,
      subjects: [
        { _id: "sub-5", name: "Distributed Systems", code: "DS", status: "ACTIVE", teacher_id: null },
      ],
    });

    let putPayload = null;
    mock.onPut("/college/staff/profile/hod-user-1").reply((config) => {
      putPayload = JSON.parse(config.data);
      return [200, { success: true, message: "Updated" }];
    });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: adminUser }}>
          <EditStaffProfile />
        </AuthContext.Provider>,
      );
    });
    await flushPromises();

    // Both existing subjects must remain checked on initial load (not wiped by course effect)
    const cb1 = container.querySelector('input[type="checkbox"][value="sub-1"]');
    const cb2 = container.querySelector('input[type="checkbox"][value="sub-2"]');
    const cb3 = container.querySelector('input[type="checkbox"][value="sub-3"]');
    const cb4 = container.querySelector('input[type="checkbox"][value="sub-4"]');
    expect(cb1.checked).toBe(true);
    expect(cb1.disabled).toBe(false);
    expect(cb2.checked).toBe(true);
    expect(cb2.disabled).toBe(false);
    expect(cb3.checked).toBe(false);
    expect(cb3.disabled).toBe(false);
    expect(cb4.checked).toBe(false);
    expect(cb4.disabled).toBe(true);

    // Uncheck sub-1, check sub-3 -> submits ["sub-2", "sub-3"]
    await act(async () => {
      cb1.click();
    });
    await act(async () => {
      cb3.click();
    });

    const form = container.querySelector("form");
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await flushPromises();

    expect(putPayload.courseId).toBe("course-1");
    expect(putPayload.subjectIds).toEqual(["sub-2", "sub-3"]);

    // Changing course clears selectedSubjects
    await act(async () => {
      setInputValue(container.querySelector('select[name="course"]'), "course-2");
    });
    await flushPromises();

    const cb5 = container.querySelector('input[type="checkbox"][value="sub-5"]');
    expect(cb5).toBeTruthy();
    expect(cb5.checked).toBe(false);
  });
});
