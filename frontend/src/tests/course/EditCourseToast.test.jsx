import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import MockAdapter from "axios-mock-adapter";
import api from "../../api/axios";
import EditCourse from "../../pages/dashboard/College-Admin/EditCourse";
import { AuthContext } from "../../auth/AuthContext";
import { showSuccess } from "../../utils/toast";

vi.mock("react-router-dom", () => ({
  useNavigate: () => vi.fn(),
  useParams: () => ({ id: "course-1" }),
  useLocation: () => ({ state: null, search: "" }),
  Navigate: ({ to }) => <div data-testid="navigate-redirect" data-to={to} />,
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

vi.mock("../../utils/toast", () => ({
  showSuccess: vi.fn(),
}));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.React = React;

const flushPromises = () => new Promise((resolve) => setTimeout(resolve, 0));

const waitForCondition = async (condition) => {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    if (condition()) return;
    await act(async () => {
      await flushPromises();
    });
  }
  throw new Error("Expected condition was not met");
};

describe("EditCourse success toast", () => {
  let container;
  let root;
  let mock;

  const adminUser = {
    id: "admin-1",
    name: "College Admin",
    role: "COLLEGE_ADMIN",
    college_id: "col-1",
  };

  const course = {
    _id: "course-1",
    name: "Data Structures",
    code: "CS201",
    type: "CORE",
    status: "ACTIVE",
    programLevel: "UG",
    durationSemesters: 8,
    credits: 160,
    maxStudents: 40,
    department_id: {
      _id: "dept-1",
      name: "Computer Science",
      programsOffered: ["UG"],
    },
    isActive: true,
  };

  const departmentQuota = {
    allocatedCourseCapacity: 0,
    sanctionedStudentIntake: 100,
    occupiedSeats: 0,
    maxAllowedForCourse: 100,
  };

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mock = new MockAdapter(api);
    vi.clearAllMocks();
  });

  afterEach(async () => {
    mock.restore();
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.clearAllMocks();
  });

  const renderPage = async () => {
    mock.onGet(/\/courses\/course-1$/).reply(200, { course, departmentQuota });
    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: adminUser, isAuthenticated: true }}>
          <EditCourse />
        </AuthContext.Provider>
      );
      await flushPromises();
    });
    await waitForCondition(() => container.querySelector('input[name="name"]')?.value === "Data Structures");
  };

  const setInput = async (selector, value) => {
    const el = container.querySelector(selector);
    await act(async () => {
      const proto = Object.getPrototypeOf(el);
      const valueSetter = Object.getOwnPropertyDescriptor(proto, "value").set;
      valueSetter.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      await flushPromises();
    });
  };

  const clickUpdate = async () => {
    const button = container.querySelector(".ec-btn-update");
    await act(async () => {
      button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await flushPromises();
    });
  };

  const updateButton = () => container.querySelector(".ec-btn-update");

  it("shows one success toast after a successful course update", async () => {
    mock.onPut(/\/courses\/course-1$/).reply(200, { course });
    await renderPage();

    await clickUpdate();

    await waitForCondition(() => showSuccess.mock.calls.length === 1);
    expect(showSuccess).toHaveBeenCalledWith("Course updated successfully!");
  });

  it("shows no success toast when the update request fails", async () => {
    mock.onPut(/\/courses\/course-1$/).reply(500, { message: "Update failed" });
    await renderPage();

    await clickUpdate();

    await waitForCondition(() => container.textContent.includes("Update failed"));
    expect(showSuccess).not.toHaveBeenCalled();
  });

  it("shows no success toast or API call when validation fails", async () => {
    mock.onPut(/\/courses\/course-1$/).reply(200, { course });
    await renderPage();

    await setInput('input[name="code"]', "A");
    await clickUpdate();

    await waitForCondition(() => container.textContent.includes("Course code must be 2-20 characters"));
    expect(mock.history.put).toHaveLength(0);
    expect(showSuccess).not.toHaveBeenCalled();
  });

  it("shows only one success toast when the update button is clicked again while saving", async () => {
    let resolveUpdate;
    mock.onPut(/\/courses\/course-1$/).reply(
      () => new Promise((resolve) => {
        resolveUpdate = resolve;
      })
    );
    await renderPage();

    await clickUpdate();
    await waitForCondition(() => updateButton().disabled);
    await act(async () => {
      updateButton().dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await flushPromises();
    });
    expect(mock.history.put).toHaveLength(1);

    resolveUpdate([200, { course }]);
    await waitForCondition(() => showSuccess.mock.calls.length === 1);
    expect(showSuccess).toHaveBeenCalledWith("Course updated successfully!");
  });

  it("explains why Program Level is cleared when saved level is no longer offered by the department", async () => {
    const mismatchedCourse = {
      ...course,
      programLevel: "UG",
      department_id: {
        _id: "dept-1",
        name: "Computer Science",
        programsOffered: ["PG"],
      },
    };
    mock.onGet(/\/courses\/course-1$/).reply(200, {
      course: mismatchedCourse,
      departmentQuota,
    });
    mock.onPut(/\/courses\/course-1$/).reply(200, {
      course: { ...mismatchedCourse, programLevel: "PG" },
    });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: adminUser, isAuthenticated: true }}>
          <EditCourse />
        </AuthContext.Provider>
      );
      await flushPromises();
    });

    await waitForCondition(
      () => container.querySelector('input[name="name"]')?.value === "Data Structures"
    );

    const levelSelect = container.querySelector('select[name="programLevel"]');
    expect(levelSelect.value).toBe("");
    expect(container.textContent).toContain(
      "Previously saved program level (UG) is not offered by Computer Science"
    );

    const ugOption = Array.from(levelSelect.options).find((opt) => opt.value === "UG");
    expect(ugOption.disabled).toBe(true);
    expect(ugOption.textContent).toContain("Not offered");

    await setInput('select[name="programLevel"]', "PG");
    expect(container.textContent).not.toContain("Previously saved program level");

    await clickUpdate();
    await waitForCondition(() => showSuccess.mock.calls.length === 1);
  });
});