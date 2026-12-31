import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import MySchedule from "../../pages/dashboard/Teacher/Timetable/MySchedule";
import { AuthContext } from "../../auth/AuthContext";
import { navigationConfig } from "../../components/Sidebar/config/navigation.config";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("react-router-dom", () => ({
  useNavigate: () => vi.fn(),
}));

const { mockApiGet } = vi.hoisted(() => ({
  mockApiGet: vi.fn(),
}));

vi.mock("../../api/axios", () => ({
  default: {
    get: (...args) => mockApiGet(...args),
    post: vi.fn(),
  },
}));

vi.mock("react-toastify", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    dismiss: vi.fn(),
  },
}));

vi.mock("framer-motion", () => ({
  motion: {
    div: ({ children, className, style, onClick }) => (
      <div className={className} style={style} onClick={onClick}>
        {children}
      </div>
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

vi.mock("../../components/ConfirmModal", () => ({
  default: () => null,
}));

vi.mock("../../components/Breadcrumb", () => ({
  default: ({ items }) => (
    <nav aria-label="breadcrumb">
      {items.map((item) => item.label).join(" > ")}
    </nav>
  ),
}));

vi.mock("../../components/PageHeader", () => ({
  default: ({ title, actions }) => (
    <header>
      <h1>{title}</h1>
      {actions}
    </header>
  ),
}));

const DAYS_BY_INDEX = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

describe("Sidebar & Today's Schedule (MySchedule) Enhancements", () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.clearAllMocks();
    const store = new Map();
    vi.stubGlobal("localStorage", {
      getItem: vi.fn((k) => (store.has(k) ? store.get(k) : null)),
      setItem: vi.fn((k, v) => store.set(k, String(v))),
      removeItem: vi.fn((k) => store.delete(k)),
      clear: vi.fn(() => store.clear()),
    });

    const todayAbbr = DAYS_BY_INDEX[new Date().getDay()];
    const hodSlot = {
      _id: "slot-hod",
      day: todayAbbr,
      startTime: "09:00",
      endTime: "10:00",
      room: "A-101",
      slotType: "LECTURE",
      subject_id: { _id: "sub1", name: "HOD Subject", code: "CS101" },
      teacher_id: { _id: "hod-teacher-id", name: "Dr. HOD" },
      timetable_id: { _id: "tt1", status: "PUBLISHED", semester: 1 },
    };
    const otherSlot = {
      _id: "slot-other",
      day: todayAbbr,
      startTime: "10:00",
      endTime: "11:00",
      room: "B-202",
      slotType: "LECTURE",
      subject_id: { _id: "sub2", name: "Faculty Subject", code: "CS102" },
      teacher_id: { _id: "other-teacher-id", name: "Prof. Sharma" },
      timetable_id: { _id: "tt1", status: "PUBLISHED", semester: 1 },
    };

    mockApiGet.mockImplementation((url) => {
      if (url === "/teachers/my-profile") {
        return Promise.resolve({ data: { teacher: { _id: "hod-teacher-id" } } });
      }
      if (url === "/timetable/weekly") {
        return Promise.resolve({
          data: {
            weekly: {
              [todayAbbr]: [hodSlot, otherSlot],
            },
          },
        });
      }
      if (url === "/attendance/today-slots") {
        return Promise.resolve({
          data: {
            slots: [hodSlot, otherSlot],
            availableForAttendance: 2,
          },
        });
      }
      if (url === "/attendance/sessions") {
        return Promise.resolve({ data: { sessions: [] } });
      }
      return Promise.resolve({ data: {} });
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("renames 'Weekly Schedule' to 'Today's Schedule' for Teacher/HOD and adds Attendance Sessions to HOD sidebar", () => {
    const teacherTimetable = navigationConfig.TEACHER.sections.find(
      (s) => s.id === "timetable-teacher",
    );
    expect(
      teacherTimetable.items.find((i) => i.path === "/timetable/weekly-timetable")
        .label,
    ).toBe("Today's Schedule");

    const hodTimetable = navigationConfig.HOD.sections.find(
      (s) => s.id === "hod-timetable",
    );
    expect(
      hodTimetable.items.find((i) => i.path === "/timetable/weekly-timetable")
        .label,
    ).toBe("Today's Schedule");

    const hodSessions = navigationConfig.HOD.sections.find(
      (s) => s.id === "hod-sessions",
    );
    expect(hodSessions).toBeDefined();
    expect(hodSessions.title).toBe("Attendance Sessions");
    expect(
      hodSessions.items.find((i) => i.path === "/attendance/my-sessions-list")
        .label,
    ).toBe("Department Sessions");
  });

  it("shows 'My Classes' toggle for HOD and filters Today's Schedule to HOD's own classes", async () => {
    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { id: "u1", role: "HOD" } }}>
          <MySchedule />
        </AuthContext.Provider>,
      );
    });

    expect(container.textContent).toContain("HOD Subject");
    expect(container.textContent).toContain("Faculty Subject");

    const toggle = container.querySelector('input[aria-label="My Classes"]');
    expect(toggle).not.toBeNull();
    expect(toggle.checked).toBe(false);

    await act(async () => {
      toggle.click();
    });

    expect(toggle.checked).toBe(true);
    expect(container.textContent).toContain("HOD Subject");
    expect(container.textContent).not.toContain("Faculty Subject");
  });

  it("does not show 'My Classes' toggle for regular TEACHER role", async () => {
    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { id: "u2", role: "TEACHER" } }}>
          <MySchedule />
        </AuthContext.Provider>,
      );
    });

    const toggle = container.querySelector('input[aria-label="My Classes"]');
    expect(toggle).toBeNull();
  });
});
