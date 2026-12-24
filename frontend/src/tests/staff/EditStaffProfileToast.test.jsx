import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import MockAdapter from "axios-mock-adapter";
import api from "../../api/axios";
import EditStaffProfile from "../../pages/dashboard/College-Admin/EditStaffProfile";
import { AuthContext } from "../../auth/AuthContext";
import { showSuccess, showError } from "../../utils/toast";

vi.mock("react-router-dom", () => ({
  useNavigate: () => vi.fn(),
  useParams: () => ({ userId: "staff-1" }),
}));

vi.mock("../../components/Breadcrumb", () => ({
  default: () => <nav data-testid="breadcrumb" />,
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
  showError: vi.fn(),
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

describe("EditStaffProfile success toast", () => {
  let container;
  let root;
  let mock;

  const adminUser = {
    id: "admin-1",
    name: "College Admin",
    role: "COLLEGE_ADMIN",
    college_id: "col-1",
  };

  const staff = {
    _id: "staff-1",
    name: "John Staff",
    email: "john@example.com",
    role: "ACCOUNTANT",
    employmentType: "FULL_TIME",
    experienceYears: 5,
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
    mock.onGet(/\/college\/staff\/profile\/staff-1$/).reply(200, staff);
    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: adminUser, isAuthenticated: true }}>
          <EditStaffProfile />
        </AuthContext.Provider>
      );
      await flushPromises();
    });
    await waitForCondition(() => container.querySelector('input[name="name"]')?.value === "John Staff");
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

  it("shows one success toast only after the update succeeds", async () => {
    let resolveUpdate;
    mock.onPut(/\/college\/staff\/profile\/staff-1$/).reply(
      () => new Promise((resolve) => {
        resolveUpdate = resolve;
      })
    );
    await renderPage();

    await setInput('input[name="name"]', "John Updated");
    await submitForm();
    await flushPromises();
    expect(showSuccess).not.toHaveBeenCalled();

    await act(async () => {
      resolveUpdate([200, { ...staff, name: "John Updated" }]);
      await flushPromises();
    });

    await waitForCondition(() => showSuccess.mock.calls.length === 1);
    expect(showSuccess).toHaveBeenCalledWith("Staff profile updated successfully!");
    expect(mock.history.put).toHaveLength(1);
    expect(JSON.parse(mock.history.put[0].data)).toMatchObject({ name: "John Updated" });
  });

  it("shows an error toast and no success toast when the update fails", async () => {
    mock.onPut(/\/college\/staff\/profile\/staff-1$/).reply(500, { message: "Update failed" });
    await renderPage();

    await submitForm();

    await waitForCondition(() => container.textContent.includes("Update failed"));
    expect(showSuccess).not.toHaveBeenCalled();
    expect(showError).toHaveBeenCalledWith("Update failed");
  });

  it("shows only one success toast when the form is submitted again while saving", async () => {
    let resolveUpdate;
    mock.onPut(/\/college\/staff\/profile\/staff-1$/).reply(
      () => new Promise((resolve) => {
        resolveUpdate = resolve;
      })
    );
    await renderPage();

    await submitForm();
    await waitForCondition(() => submitButton()?.disabled);

    await act(async () => {
      container.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await flushPromises();
    });
    expect(mock.history.put).toHaveLength(1);

    await act(async () => {
      resolveUpdate([200, staff]);
      await flushPromises();
    });

    await waitForCondition(() => showSuccess.mock.calls.length === 1);
    expect(showSuccess).toHaveBeenCalledTimes(1);
  });
});