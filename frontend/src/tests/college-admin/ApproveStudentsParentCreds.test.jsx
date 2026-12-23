import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import MockAdapter from "axios-mock-adapter";
import api from "../../api/axios";
import ApproveStudents from "../../pages/dashboard/College-Admin/ApproveStudents";
import { AuthContext } from "../../auth/AuthContext";
import { toast } from "react-toastify";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.React = React;

vi.mock("react-router-dom", () => ({
  useNavigate: () => vi.fn(),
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
  default: ({ isOpen, onConfirm, title }) =>
    isOpen ? (
      <div data-testid="confirm-modal">
        <span>{title}</span>
        <button type="button" data-testid="confirm-enroll-btn" onClick={onConfirm}>
          Confirm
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

describe("ApproveStudents — Parent Credentials Copy Button Responsiveness", () => {
  let container;
  let root;
  let mock;
  let origClipboard;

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
      division: "A",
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

    origClipboard = navigator.clipboard;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: vi.fn().mockResolvedValue(undefined),
      },
    });

    mock.onGet("/students/approved-students?limit=10000").reply(200, {
      success: true,
      data: approvedStudents,
    });

    mock.onPut("/students/stu-1/confirm-enrollment").reply(200, {
      success: true,
      data: {
        student: { _id: "stu-1", status: "ENROLLED" },
        parentAccounts: {
          parents: [
            {
              relation: "father",
              name: "Rajesh Sharma",
              email: "rajesh.parent@test.com",
              tempPassword: "TempPass@123",
            },
          ],
        },
      },
    });

    vi.clearAllMocks();
  });

  afterEach(async () => {
    mock.restore();
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: origClipboard,
    });
    await act(async () => {
      root.unmount();
    });
    container.remove();
    document
      .querySelectorAll(".erp-staff-tooltip, .erp-action-tooltip")
      .forEach((el) => el.remove());
  });

  it("shows Copied! feedback, active is-copied class, toast, and hover CSS rules when copying parent credentials", async () => {
    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: adminUser, isAuthenticated: true }}>
          <ApproveStudents />
        </AuthContext.Provider>
      );
      await flushPromises();
    });

    const enrollBtn = container.querySelector('button[aria-label="Confirm Enrollment"]');
    expect(enrollBtn).not.toBeNull();

    await act(async () => {
      enrollBtn.click();
      await flushPromises();
    });

    const confirmBtn = container.querySelector('[data-testid="confirm-enroll-btn"]');
    expect(confirmBtn).not.toBeNull();

    await act(async () => {
      confirmBtn.click();
      await flushPromises();
    });

    expect(container.textContent).toContain("Parent/Guardian Account Credentials");
    expect(container.textContent).toContain("rajesh.parent@test.com");
    expect(container.textContent).toContain("TempPass@123");

    const styleEl = container.querySelector("style");
    expect(styleEl?.textContent).toContain(".parent-creds-copy:hover");
    expect(styleEl?.textContent).toContain(".parent-creds-copy.is-copied");

    const emailCopyBtn = container.querySelector(
      'button[aria-label="Copy email for Rajesh Sharma"]'
    );
    const passwordCopyBtn = container.querySelector(
      'button[aria-label="Copy password for Rajesh Sharma"]'
    );
    expect(emailCopyBtn).not.toBeNull();
    expect(passwordCopyBtn).not.toBeNull();
    expect(emailCopyBtn.textContent).toContain("Copy");
    expect(emailCopyBtn.classList.contains("is-copied")).toBe(false);

    await act(async () => {
      emailCopyBtn.click();
      await flushPromises();
    });

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith("rajesh.parent@test.com");
    expect(emailCopyBtn.textContent).toContain("Copied!");
    expect(emailCopyBtn.classList.contains("is-copied")).toBe(true);
    expect(passwordCopyBtn.classList.contains("is-copied")).toBe(false);
    expect(toast.success).toHaveBeenCalledWith(
      "Email copied to clipboard!",
      expect.any(Object)
    );

    await act(async () => {
      passwordCopyBtn.click();
      await flushPromises();
    });

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith("TempPass@123");
    expect(passwordCopyBtn.textContent).toContain("Copied!");
    expect(passwordCopyBtn.classList.contains("is-copied")).toBe(true);
    expect(emailCopyBtn.classList.contains("is-copied")).toBe(false);
    expect(toast.success).toHaveBeenCalledWith(
      "Password copied to clipboard!",
      expect.any(Object)
    );
  });
});
