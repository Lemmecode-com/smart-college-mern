import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import MockAdapter from "axios-mock-adapter";
import api from "../../api/axios";
import CreateException from "../../pages/dashboard/Teacher/Timetable/CreateException";
import HodExceptionApprovals from "../../pages/dashboard/HOD/HodExceptionApprovals";
import { AuthContext } from "../../auth/AuthContext";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.React = React;

const mockNavigate = vi.fn();
let mockSearchParams = new URLSearchParams();

vi.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
  useSearchParams: () => [mockSearchParams],
  Navigate: ({ to }) => <div data-testid="navigate-redirect" data-to={to} />,
}));

vi.mock("react-toastify", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  },
}));

vi.mock("framer-motion", () => ({
  motion: {
    div: ({ children, className, style, onClick }) => (
      <div className={className} style={style} onClick={onClick}>
        {children}
      </div>
    ),
    span: ({ children, className, style }) => (
      <span className={className} style={style}>
        {children}
      </span>
    ),
    button: ({ children, className, style, onClick, disabled, type }) => (
      <button
        type={type}
        className={className}
        style={style}
        onClick={onClick}
        disabled={disabled}
      >
        {children}
      </button>
    ),
  },
  AnimatePresence: ({ children }) => <>{children}</>,
}));

vi.mock("../../components/Loading", () => ({
  default: ({ text }) => <div>{text}</div>,
}));

vi.mock("../../components/ApiError", () => ({
  default: ({ message }) => <div>{message}</div>,
}));

vi.mock("../../components/Breadcrumb", () => ({
  default: () => <nav data-testid="breadcrumb" />,
}));

vi.mock("../../components/PageHeader", () => ({
  default: ({ title }) => <h1>{title}</h1>,
}));

vi.mock("../../components/Pagination", () => ({
  default: () => null,
}));

vi.mock("../../components/CustomSelect", () => ({
  default: ({ value, onChange, options = [], ariaLabel }) => (
    <select aria-label={ariaLabel} value={value} onChange={(e) => onChange?.(e.target.value)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}));

const flushPromises = () => new Promise((resolve) => setTimeout(resolve, 0));

const setInput = async (el, value) => {
  await act(async () => {
    const proto = Object.getPrototypeOf(el);
    const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    await flushPromises();
  });
};

describe("ERP Exception Rules UI (Role Filtering, Authority Holidays & Approval Warning)", () => {
  let container;
  let root;
  let mock;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mock = new MockAdapter(api);
    mockSearchParams = new URLSearchParams();
    vi.clearAllMocks();
  });

  afterEach(async () => {
    mock.restore();
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("hides HOLIDAY, EXAM, and SPECIAL_EVENT from regular TEACHER on CreateException", async () => {
    mock.onGet("/timetable").reply(200, {
      timetables: [{ _id: "tt-1", name: "TY CSE", semester: 5, course_id: "c1" }],
    });
    mock.onGet("/teachers/my-profile").reply(200, {
      teacher: { _id: "t-self", name: "Prof. Kulkarni" },
    });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { id: "u1", role: "TEACHER", name: "Prof. Kulkarni" } }}>
          <CreateException />
        </AuthContext.Provider>,
      );
      await flushPromises();
    });

    const typeSelect = container.querySelector('select[name="type"]');
    const optionValues = Array.from(typeSelect.querySelectorAll("option")).map((o) => o.value);

    expect(optionValues).toEqual([
      "CANCELLED",
      "EXTRA",
      "RESCHEDULED",
      "ROOM_CHANGE",
      "TEACHER_CHANGE",
    ]);
    expect(optionValues).not.toContain("HOLIDAY");
    expect(optionValues).not.toContain("EXAM");
    expect(optionValues).not.toContain("SPECIAL_EVENT");

    // Switching to EXTRA locks teacher field to self
    await setInput(typeSelect, "EXTRA");
    const readonlyTeacher = Array.from(container.querySelectorAll("input")).find(
      (i) => i.readOnly && i.value.includes("Prof. Kulkarni"),
    );
    expect(readonlyTeacher).toBeTruthy();
  });

  it("allows COLLEGE_ADMIN to declare college-wide APPROVED holiday via /timetable/exceptions/holiday", async () => {
    mock.onGet("/timetable").reply(200, {
      timetables: [{ _id: "tt-1", name: "TY CSE", semester: 5, course_id: "c1" }],
    });
    const postSpy = vi.fn().mockReturnValue([
      201,
      { data: { createdCount: 3, skippedCount: 0 } },
    ]);
    mock.onPost("/timetable/exceptions/holiday").reply((config) => postSpy(JSON.parse(config.data)));

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { id: "admin-1", role: "COLLEGE_ADMIN", name: "Admin" } }}>
          <CreateException />
        </AuthContext.Provider>,
      );
      await flushPromises();
    });

    const typeSelect = container.querySelector('select[name="type"]');
    expect(typeSelect.value).toBe("HOLIDAY");
    expect(container.textContent).toContain("College-wide");

    const dateInput = container.querySelector('input[name="exceptionDate"]');
    await setInput(dateInput, "2026-12-25");

    const reasonInput = container.querySelector('textarea[name="reason"]');
    await setInput(reasonInput, "Christmas Holiday");

    const submitBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Save & Apply Exception"),
    );
    await act(async () => {
      submitBtn.click();
      await flushPromises();
    });

    expect(postSpy).toHaveBeenCalledWith({
      exceptionDate: "2026-12-25",
      reason: "Christmas Holiday",
    });
  });

  it("shows Full-Day Holiday scope and warning in HodExceptionApprovals when approving slot_id: null holiday", async () => {
    mock.onGet("/timetable/exceptions/pending").reply(200, {
      exceptions: [
        {
          _id: "exc-hol-1",
          type: "HOLIDAY",
          status: "PENDING",
          slot_id: null,
          exceptionDate: "2026-12-25T00:00:00.000Z",
          reason: "Chrismas",
          createdAt: "2026-12-24T04:00:00.000Z",
          createdBy: { name: "Prof. Test" },
          timetable_id: { name: "1st Standard - Sem 2", semester: 2 },
        },
      ],
      pagination: { totalPages: 1 },
    });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { id: "hod-1", role: "HOD", name: "HOD" } }}>
          <HodExceptionApprovals />
        </AuthContext.Provider>,
      );
      await flushPromises();
    });

    expect(container.textContent).toContain("Full-Day Holiday (Affects ALL teachers & classes in this timetable)");

    const approveBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.trim() === "Approve",
    );
    await act(async () => {
      approveBtn.click();
      await flushPromises();
    });

    expect(container.textContent).toContain("Full-Day Holiday Warning");
    expect(container.textContent).toContain("block attendance");
  });
});
