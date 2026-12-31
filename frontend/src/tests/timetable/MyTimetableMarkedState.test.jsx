import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import MyTimetable from "../../pages/dashboard/Teacher/Timetable/MyTimetable";
import { AuthContext } from "../../auth/AuthContext";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const mockNavigate = vi.fn();

vi.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
  Navigate: ({ to }) => <div>Navigate:{to}</div>,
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
  default: ({ items }) => (
    <nav aria-label="breadcrumb">
      {items.map((item) => item.label).join(" > ")}
    </nav>
  ),
}));

vi.mock("../../components/ConfirmModal", () => ({
  default: () => null,
}));

describe("MyTimetable marked attendance detection", () => {
  let container;
  let root;

  const activeSlot = {
    _id: "slot-active-1",
    timetable_id: { _id: "tt-1", status: "PUBLISHED", name: "Primary Sem 2" },
    day: "WED",
    startTime: "16:00",
    endTime: "17:00",
    room: "A-4",
    slotType: "LECTURE",
    subject_id: { _id: "sub-1", name: "Sanskrit-I", code: "PRI-S-S2-7941" },
    teacher_id: { _id: "t-1", name: "Prof. Kulkarni" },
    course_id: { _id: "c-1", name: "1st Standard", code: "PRI-1S0" },
    semester: 2,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    // Wednesday Dec 23, 2026 at 16:20 local time (inside 16:00-17:00 slot)
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 23, 16, 20, 0));

    vi.stubGlobal("localStorage", {
      getItem: vi.fn(() => null),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    });

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const setupBaseTimetableMocks = (attendanceSessionsResponse) => {
    mockApiGet.mockImplementation((url) => {
      if (url === "/timetable/weekly") {
        return Promise.resolve({
          data: {
            weekly: {
              MON: [],
              TUE: [],
              WED: [activeSlot],
              THU: [],
              FRI: [],
              SAT: [],
            },
          },
        });
      }
      if (url === "/timetable/tt-1/schedule") {
        return Promise.resolve({
          data: {
            timetable: {
              _id: "tt-1",
              name: "Primary Sem 2",
              status: "PUBLISHED",
              startDate: "2026-12-01",
              endDate: "2027-01-31",
            },
            schedule: [
              {
                date: "2026-12-23",
                dayName: "WED",
                slots: [{ ...activeSlot, exceptionDate: "2026-12-23" }],
              },
            ],
          },
        });
      }
      if (url === "/attendance/sessions") {
        return Promise.resolve({ data: attendanceSessionsResponse });
      }
      return Promise.resolve({ data: {} });
    });
  };

  it("shows 'Attendance Marked' instead of 'Mark Attendance' when /attendance/sessions returns unwrapped array for TEACHER", async () => {
    setupBaseTimetableMocks([
      {
        _id: "sess-today-1",
        slot_id: "slot-active-1",
        status: "OPEN",
        lectureDate: "2026-12-23T00:00:00.000Z",
      },
    ]);

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { _id: "u-1", role: "TEACHER" } }}>
          <MyTimetable />
        </AuthContext.Provider>,
      );
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain("Attendance Marked");
    expect(container.textContent).not.toContain("Mark Attendance");
  });

  it("also loads attendance sessions for HOD role and marks active slot as 'Attendance Marked'", async () => {
    setupBaseTimetableMocks([
      {
        _id: "sess-hod-1",
        slot_id: { _id: "slot-active-1" },
        status: "CLOSED",
        lectureDate: "2026-12-23T00:00:00.000Z",
      },
    ]);

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { _id: "u-2", role: "HOD" } }}>
          <MyTimetable />
        </AuthContext.Provider>,
      );
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain("Attendance Marked");
    expect(container.textContent).not.toContain("Mark Attendance");
  });

  it("ignores null slot_id and past-date sessions cleanly without crashing or false positives", async () => {
    setupBaseTimetableMocks([
      {
        _id: "sess-orphan",
        slot_id: null,
        status: "OPEN",
        lectureDate: "2026-12-23T00:00:00.000Z",
      },
      {
        _id: "sess-last-week",
        slot_id: "slot-active-1",
        status: "OPEN",
        lectureDate: "2026-12-16T00:00:00.000Z",
      },
    ]);

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { _id: "u-1", role: "TEACHER" } }}>
          <MyTimetable />
        </AuthContext.Provider>,
      );
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain("Mark Attendance");
    expect(container.textContent).not.toContain("Attendance Marked");
  });
});
