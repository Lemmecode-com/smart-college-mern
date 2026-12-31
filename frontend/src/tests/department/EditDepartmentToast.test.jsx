import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import MockAdapter from "axios-mock-adapter";
import api from "../../api/axios";
import EditDepartment from "../../pages/dashboard/College-Admin/EditDepartment";
import { AuthContext } from "../../auth/AuthContext";
import { showSuccess } from "../../utils/toast";

vi.mock("react-router-dom", () => ({
  useNavigate: () => vi.fn(),
  useParams: () => ({ id: "dept-1" }),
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

describe("EditDepartment success toast", () => {
  let container;
  let root;
  let mock;

  const adminUser = {
    id: "admin-1",
    name: "College Admin",
    role: "COLLEGE_ADMIN",
    college_id: "col-1",
  };

  const department = {
    _id: "dept-1",
    name: "Computer Science",
    code: "CS",
    type: "ACADEMIC",
    status: "ACTIVE",
    programsOffered: ["UG"],
    startYear: 2010,
    sanctionedFacultyCount: 10,
    sanctionedStudentIntake: 100,
    allocatedCourseCapacity: 0,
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
    mock.onGet(/\/departments\/dept-1$/).reply(200, { department });
    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: adminUser, isAuthenticated: true }}>
          <EditDepartment />
        </AuthContext.Provider>
      );
      await flushPromises();
    });
    await waitForCondition(() => container.querySelector('input[name="name"]')?.value === "Computer Science");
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

  const submitForm = async () => {
    const form = container.querySelector("form");
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await flushPromises();
    });
  };

  const submitButton = () => container.querySelector('button[type="submit"]');

  it("shows one success toast after a successful update", async () => {
    mock.onPut(/\/departments\/dept-1$/).reply(200, { department });
    await renderPage();

    await submitForm();

    await waitForCondition(() => showSuccess.mock.calls.length === 1);
    expect(showSuccess).toHaveBeenCalledWith("Department updated successfully!");
  });

  it("shows no success toast when the update request fails", async () => {
    mock.onPut(/\/departments\/dept-1$/).reply(500, { message: "Update failed" });
    await renderPage();

    await submitForm();

    await waitForCondition(() => container.textContent.includes("Update failed"));
    expect(showSuccess).not.toHaveBeenCalled();
  });

  it("shows no success toast or API call when required fields are missing", async () => {
    await renderPage();
    await setInput('input[name="name"]', "");
    await submitForm();

    await waitForCondition(() => container.textContent.includes("Please fill all required fields"));
    expect(mock.history.put).toHaveLength(0);
    expect(showSuccess).not.toHaveBeenCalled();
  });

  it("shows only one success toast when the submit button is clicked again while saving", async () => {
    let resolveUpdate;
    mock.onPut(/\/departments\/dept-1$/).reply(
      () => new Promise((resolve) => {
        resolveUpdate = resolve;
      })
    );
    await renderPage();

    await submitForm();
    await waitForCondition(() => submitButton().disabled);
    await act(async () => {
      submitButton().dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await flushPromises();
    });
    expect(mock.history.put).toHaveLength(1);

    resolveUpdate([200, { department }]);
    await waitForCondition(() => showSuccess.mock.calls.length === 1);
    expect(showSuccess).toHaveBeenCalledWith("Department updated successfully!");
  });
});