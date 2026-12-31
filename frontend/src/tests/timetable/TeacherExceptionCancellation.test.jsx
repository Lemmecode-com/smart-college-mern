import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import MockAdapter from "axios-mock-adapter";
import api from "../../api/axios";
import CreateException from "../../pages/dashboard/Teacher/Timetable/CreateException";
import WeeklyTimetable from "../../pages/dashboard/Teacher/Timetable/WeeklyTimetable";
import { AuthContext } from "../../auth/AuthContext";
import { toast } from "react-toastify";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.React = React;

let mockParams = { timetableId: "tt-1" };
let mockSearchParams = new URLSearchParams();
const mockNavigate = vi.fn();

vi.mock("react-router-dom", () => ({
  useParams: () => mockParams,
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
    div: ({ children, className, style, onClick, ...rest }) => (
      <div
        className={className}
        style={style}
        onClick={onClick}
        data-searchable-dropdown={rest["data-searchable-dropdown"]}
      >
        {children}
      </div>
    ),
    tr: ({ children, className }) => <tr className={className}>{children}</tr>,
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

vi.mock("../../components/ConfirmModal", () => ({
  default: () => null,
}));

vi.mock("../../components/Breadcrumb", () => ({
  default: () => <nav data-testid="breadcrumb" />,
}));

vi.mock("../../components/PageHeader", () => ({
  default: ({ title }) => <h1>{title}</h1>,
}));

vi.mock("../../components/common/PageHero", () => ({
  default: ({ title }) => <h1>{title}</h1>,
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

describe("Teacher Exception Class/Day Selection & HOD Substitute Assignment", () => {
  let container;
  let root;
  let mock;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mock = new MockAdapter(api);
    mockSearchParams = new URLSearchParams();
    mockParams = { timetableId: "tt-1" };
    vi.clearAllMocks();
  });

  afterEach(async () => {
    mock.restore();
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("allows teacher to pick specific classes or entire day(s) and submits per-slot CANCELLED exceptions", async () => {
    const teacherUser = {
      id: "user-t1",
      role: "TEACHER",
      name: "Prof. Deshmukh",
    };

    mock.onGet("/timetable").reply(200, {
      timetables: [{ _id: "tt-1", name: "TY CSE", semester: 5, course_id: "c1" }],
    });

    mock.onGet(/\/timetable\/my-slots/).reply(200, {
      slots: [
        {
          date: "2026-12-21",
          day: "MON",
          timetable_id: "tt-1",
          timetableName: "TY CSE",
          semester: 5,
          slot_id: "slot-1",
          startTime: "09:00",
          endTime: "10:00",
          room: "A-101",
          subject: { name: "DBMS", code: "CS501" },
          existingException: null,
        },
        {
          date: "2026-12-21",
          day: "MON",
          timetable_id: "tt-1",
          timetableName: "TY CSE",
          semester: 5,
          slot_id: "slot-2",
          startTime: "11:00",
          endTime: "12:00",
          room: "A-102",
          subject: { name: "Networks", code: "CS502" },
          existingException: null,
        },
      ],
    });

    mock.onPost("/timetable/tt-1/exceptions").reply(201, { success: true });
    mock.onPost("/timetable/tt-1/exceptions/bulk")
      .replyOnce(400, { message: "Temporary validation error" })
      .onPost("/timetable/tt-1/exceptions/bulk")
      .reply(201, {
        success: true,
        data: { successCount: 2, failedCount: 0, failures: [] },
      });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: teacherUser, isAuthenticated: true }}>
          <CreateException />
        </AuthContext.Provider>
      );
      await flushPromises();
    });

    await setInput(container.querySelector('input[name="exceptionDate"]'), "2026-12-21");
    await flushPromises();

    expect(container.textContent).toContain("CS501 - DBMS (09:00 - 10:00)");
    expect(container.textContent).toContain("CS502 - Networks (11:00 - 12:00)");

    // Specific class selection: select only slot-1 and submit
    const checkboxes = container.querySelectorAll('input[type="checkbox"]');
    expect(checkboxes.length).toBe(2);
    await act(async () => {
      checkboxes[0].click();
      await flushPromises();
    });
    await setInput(container.querySelector('textarea[name="reason"]'), "Doctor visit");

    await act(async () => {
      container.querySelector("form").dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true })
      );
      await flushPromises();
    });

    expect(mock.history.post).toHaveLength(1);
    expect(mock.history.post[0].url).toBe("/timetable/tt-1/exceptions");
    expect(JSON.parse(mock.history.post[0].data)).toMatchObject({
      slot_id: "slot-1",
      exceptionDate: "2026-12-21",
      type: "CANCELLED",
      reason: "Doctor visit",
    });

    // Double-submit guard: a 2nd submit on the same mount while redirecting is ignored
    await act(async () => {
      container.querySelector("form").dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true })
      );
      await flushPromises();
    });
    expect(mock.history.post).toHaveLength(1);

    // Fresh mount for the second case (Entire Day(s) + failure recovery)
    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: teacherUser, isAuthenticated: true }}>
          <CreateException />
        </AuthContext.Provider>
      );
      await flushPromises();
    });

    await setInput(container.querySelector('input[name="exceptionDate"]'), "2026-12-21");
    await flushPromises();

    // Switch to Entire Day(s) -> auto-selects both slots
    const entireDayBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Entire Day(s)")
    );
    await act(async () => {
      entireDayBtn.click();
      await flushPromises();
    });

    expect(container.textContent).toContain("Your Scheduled Classes (2 selected)");
    await setInput(container.querySelector('textarea[name="reason"]'), "Conference leave");

    // Failed submit must re-enable the submit button for retry
    await act(async () => {
      container.querySelector("form").dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true })
      );
      await flushPromises();
    });
    const submitBtn = container.querySelector('button[type="submit"]');
    expect(submitBtn.disabled).toBe(false);

    // Retry succeeds and calls bulk endpoint
    await act(async () => {
      container.querySelector("form").dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true })
      );
      await flushPromises();
    });

    const bulkPosts = mock.history.post.filter((r) =>
      r.url.includes("/exceptions/bulk")
    );
    expect(bulkPosts).toHaveLength(2);
    const bulkBody = JSON.parse(bulkPosts[1].data);
    expect(bulkBody.exceptions.map((e) => e.slot_id)).toEqual(["slot-1", "slot-2"]);
  });

  it("lets HOD assign a substitute teacher directly from a CANCELLED slot on WeeklyTimetable", async () => {
    const hodUser = {
      id: "hod-u1",
      role: "HOD",
      name: "Dr. Kulkarni",
    };

    mock.onGet(/\/timetable\/tt-1\/weekly/).reply(200, {
      timetable: {
        _id: "tt-1",
        name: "TY CSE",
        semester: 5,
        status: "PUBLISHED",
        course_id: "c1",
        department_id: "dept-1",
      },
      weekly: {
        MON: [
          {
            _id: "slot-1",
            day: "MON",
            startTime: "09:00",
            endTime: "10:00",
            slotType: "LECTURE",
            status: "CANCELLED",
            exceptionDate: "2026-12-21",
            subject_id: { _id: "s1", name: "DBMS" },
            teacher_id: { _id: "t1", name: "Prof. Deshmukh" },
            exception: {
              exceptionId: "exc-cancelled-1",
              type: "CANCELLED",
              reason: "Sick leave",
            },
          },
        ],
        TUE: [],
        WED: [],
        THU: [],
        FRI: [],
        SAT: [],
      },
    });
    mock.onGet(/\/subjects\/course\//).reply(200, []);
    mock.onGet("/teachers/department/dept-1").reply(200, [
      {
        _id: "t1",
        name: "Prof. Deshmukh",
        employeeId: "E01",
        courses: [{ _id: "c1", name: "B.Sc" }],
      },
      {
        _id: "t2",
        name: "Prof. Joshi",
        employeeId: "E02",
        courses: [{ _id: "c1", name: "B.Sc" }],
      },
      {
        _id: "t3",
        name: "Prof. OtherCourse",
        employeeId: "E03",
        courses: [{ _id: "c2", name: "B.A." }],
      },
    ]);
    mock
      .onPut("/timetable/exceptions/exc-cancelled-1/assign-substitute")
      .reply(200, { success: true });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: hodUser, isAuthenticated: true }}>
          <WeeklyTimetable />
        </AuthContext.Provider>
      );
      await flushPromises();
    });

    expect(container.textContent).toContain("CANCELLED");
    const assignBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Assign Substitute")
    );
    expect(assignBtn).toBeDefined();

    await act(async () => {
      assignBtn.click();
      await flushPromises();
    });

    const teacherSelectTrigger = container.querySelector(
      'button[aria-label="Select substitute teacher"]'
    );
    await act(async () => {
      teacherSelectTrigger.click();
      await flushPromises();
    });

    const dropdown = document.body.querySelector('[data-searchable-dropdown="true"]');
    expect(dropdown.textContent).not.toContain("Prof. OtherCourse");
    const joshiOption = Array.from(dropdown.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Prof. Joshi")
    );
    expect(joshiOption).toBeDefined();

    await act(async () => {
      joshiOption.click();
      await flushPromises();
    });

    const confirmBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Confirm Substitute")
    );
    await act(async () => {
      confirmBtn.click();
      await flushPromises();
    });

    expect(mock.history.put).toHaveLength(1);
    expect(mock.history.put[0].url).toBe(
      "/timetable/exceptions/exc-cancelled-1/assign-substitute"
    );
    expect(JSON.parse(mock.history.put[0].data)).toMatchObject({
      substituteTeacher: "t2",
    });
    expect(toast.success).toHaveBeenCalledWith(
      "Substitute teacher assigned successfully"
    );
  });

  it("loads department teachers via /teachers/department/:id (not /hod/teachers) for TEACHER_CHANGE and allows HOD role", async () => {
    const teacherUser = {
      id: "user-t1",
      role: "TEACHER",
      name: "Prof. Deshmukh",
    };

    mock.onGet("/timetable").reply(200, {
      timetables: [
        {
          _id: "tt-1",
          name: "TY CSE",
          semester: 5,
          course_id: "c1",
          department_id: "dept-1",
        },
      ],
    });
    mock.onGet(/\/timetable\/my-slots/).reply(200, { slots: [] });
    mock.onGet("/teachers/department/dept-1").reply(200, [
      {
        _id: "t2",
        name: "Prof. Joshi",
        designation: "Assistant Professor",
        courses: [{ _id: "c1", name: "TY CSE" }],
      },
    ]);

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: teacherUser, isAuthenticated: true }}>
          <CreateException />
        </AuthContext.Provider>
      );
      await flushPromises();
    });

    await setInput(container.querySelector('select[name="type"]'), "TEACHER_CHANGE");
    const subTrigger = container.querySelector(
      'button[aria-label="Select substitute teacher"]'
    );
    await act(async () => {
      subTrigger.click();
      await new Promise((r) => setTimeout(r, 350));
      await flushPromises();
    });

    expect(mock.history.get.some((r) => r.url === "/hod/teachers")).toBe(false);
    expect(
      mock.history.get.some((r) => r.url === "/teachers/department/dept-1")
    ).toBe(true);
    const dropdown = document.body.querySelector('[data-searchable-dropdown="true"]');
    expect(dropdown?.textContent).toContain("Prof. Joshi");
  });
});
