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

describe("MyTimetable next week attendance state", () => {
  let container;
  let root;

  beforeEach(() => {
    vi.clearAllMocks();
    // Fix "today" to Monday Dec 21, 2026 at 11:30 AM local time (after 09:00-10:00 lecture)
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 21, 11, 30, 0));

    vi.stubGlobal("localStorage", {
      getItem: vi.fn(() => null),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    });

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    const mondaySlot = {
      _id: "slot-mon-1",
      timetable_id: { _id: "tt-1", status: "PUBLISHED", name: "BSc Bio Sem 1" },
      day: "MON",
      startTime: "09:00",
      endTime: "10:00",
      room: "B204",
      slotType: "LECTURE",
      subject_id: { _id: "sub-1", name: "Botany 1", code: "SCI-B1" },
      teacher_id: { _id: "t-1", name: "Ayush Sharma" },
      course_id: { _id: "c-1", name: "Bachelor of Science", code: "BSC-BIO" },
      semester: 1,
    };

    mockApiGet.mockImplementation((url, config = {}) => {
      if (url === "/timetable/weekly") {
        return Promise.resolve({
          data: {
            weekly: {
              MON: [mondaySlot],
              TUE: [],
              WED: [],
              THU: [],
              FRI: [],
              SAT: [],
            },
          },
        });
      }
      if (url === "/timetable/tt-1/schedule") {
        const startDate = config?.params?.startDate || "2026-12-20";
        const isNextWeek = startDate >= "2026-12-27";
        const monDate = isNextWeek ? "2026-12-28" : "2026-12-21";
        return Promise.resolve({
          data: {
            timetable: {
              _id: "tt-1",
              name: "BSc Bio Sem 1",
              status: "PUBLISHED",
              startDate: "2026-12-01",
              endDate: "2027-01-31",
            },
            schedule: [
              {
                date: monDate,
                dayName: "MON",
                slots: [{ ...mondaySlot, exceptionDate: monDate }],
              },
            ],
          },
        });
      }
      if (url === "/attendance/sessions") {
        return Promise.resolve({ data: { sessions: [] } });
      }
      return Promise.resolve({ data: {} });
    });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shows Session Ended on today's past lecture, and Mark attendance only on class day when navigating to next week", async () => {
    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { _id: "u-1", role: "TEACHER", name: "Ayush Sharma" } }}>
          <MyTimetable />
        </AuthContext.Provider>,
      );
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Current week: Monday Dec 21 is today and 11:30 AM > 10:00 AM => "Session Ended"
    expect(container.textContent).toContain("Botany 1");
    expect(container.textContent).toContain("Session Ended");

    // Click Next Week button
    const nextBtn = container.querySelector('button[aria-label="Next week"]');
    expect(nextBtn).toBeTruthy();

    await act(async () => {
      nextBtn.click();
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Next week: Monday Dec 28 is NOT today even though weekday is MON => must NOT show Session Ended
    expect(container.textContent).toMatch(/28\s+December\s+2026|December\s+28,\s+2026/);
    expect(container.textContent).toContain("Mark attendance only on class day");
    expect(container.textContent).not.toContain("Session Ended");
  });
});
