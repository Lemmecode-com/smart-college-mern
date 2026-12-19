import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import MockAdapter from "axios-mock-adapter";
import api from "../../api/axios";
import AddCourse from "../../pages/dashboard/College-Admin/AddCourse";
import { AuthContext } from "../../auth/AuthContext";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.React = React;

const mockNavigate = vi.fn();
vi.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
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

const flushPromises = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("AddCourse — Department Intake Quota Display & Client Validation (#595)", () => {
  let container;
  let root;
  let mock;

  const adminUser = {
    id: "admin-1",
    name: "College Admin",
    role: "COLLEGE_ADMIN",
    college_id: "col-1",
  };

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mock = new MockAdapter(api);

    mock.onGet("/departments").reply(200, {
      success: true,
      data: {
        departments: [
          {
            _id: "dept-cs",
            name: "Computer Science",
            code: "CS",
            sanctionedStudentIntake: 120,
            allocatedCourseCapacity: 90,
            remainingIntake: 30,
          },
        ],
      },
    });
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
    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: adminUser, isAuthenticated: true }}>
          <AddCourse />
        </AuthContext.Provider>
      );
      await flushPromises();
    });
  };

  const setInput = async (selector, value) => {
    const el = container.querySelector(selector);
    await act(async () => {
      const proto = Object.getPrototypeOf(el);
      const valueSetter = Object.getOwnPropertyDescriptor(proto, "value").set;
      valueSetter.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };

  it("displays remaining department intake quota and blocks exceeding it before POST /courses", async () => {
    await renderPage();

    await setInput('select[name="department_id"]', "dept-cs");

    expect(container.textContent).toContain("Dept Quota: 90 / 120 allocated");
    expect(container.textContent).toContain("30 remaining");

    await setInput('input[name="name"]', "B.Tech AI");
    await setInput('input[name="durationSemesters"]', "8");
    await setInput('input[name="credits"]', "160");
    await setInput('input[name="maxStudents"]', "45");

    const postSpy = vi.fn();
    mock.onPost("/courses").reply((config) => {
      postSpy(config);
      return [201, { success: true }];
    });

    const form = container.querySelector("form");
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await flushPromises();
    });

    expect(postSpy).not.toHaveBeenCalled();
    expect(container.textContent).toContain(
      'Course capacity (45) exceeds "Computer Science" remaining department intake (30 of 120 seats available).'
    );
  });

  it("submits POST /courses when capacity fits within remaining department intake", async () => {
    await renderPage();

    await setInput('select[name="department_id"]', "dept-cs");
    await setInput('input[name="name"]', "M.Tech AI");
    await setInput('input[name="durationSemesters"]', "4");
    await setInput('input[name="credits"]', "80");
    await setInput('input[name="maxStudents"]', "30");

    let postedPayload = null;
    mock.onPost("/courses").reply((config) => {
      postedPayload = JSON.parse(config.data);
      return [201, { success: true, data: { course: { _id: "c-new" } } }];
    });

    const form = container.querySelector("form");
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await flushPromises();
    });

    expect(postedPayload).not.toBeNull();
    expect(postedPayload.maxStudents).toBe(30);
    expect(container.textContent).toContain("Course created successfully!");
  });
});
