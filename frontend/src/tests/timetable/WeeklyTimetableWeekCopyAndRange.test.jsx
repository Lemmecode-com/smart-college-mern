import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import WeeklyTimetable from "../../pages/dashboard/Teacher/Timetable/WeeklyTimetable";
import StudentTimetable from "../../pages/dashboard/Student/StudentTimetable";
import { AuthContext } from "../../auth/AuthContext";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let mockParams = { timetableId: "tt-1" };
let mockSearchParams = new URLSearchParams();
const mockNavigate = vi.fn();

vi.mock("react-router-dom", () => ({
  useParams: () => mockParams,
  useNavigate: () => mockNavigate,
  useSearchParams: () => [mockSearchParams],
  Navigate: ({ to }) => <div>Navigate:{to}</div>,
}));

const { mockApiGet, mockApiPost } = vi.hoisted(() => ({
  mockApiGet: vi.fn(),
  mockApiPost: vi.fn(),
}));

vi.mock("../../api/axios", () => ({
  default: {
    get: (...args) => mockApiGet(...args),
    post: (...args) => mockApiPost(...args),
    put: vi.fn().mockResolvedValue({ data: {} }),
    delete: vi.fn().mockResolvedValue({ data: {} }),
  },
}));

vi.mock("react-toastify", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    dismiss: vi.fn(),
  },
  ToastContainer: () => null,
}));

vi.mock("framer-motion", () => ({
  motion: {
    div: ({ children, className, style, onClick }) => (
      <div className={className} style={style} onClick={onClick}>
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
  default: ({ items }) => (
    <nav aria-label="breadcrumb">{items.map((i) => i.label).join(" > ")}</nav>
  ),
}));
vi.mock("../../components/PageHeader", () => ({
  default: ({ title, children }) => (
    <div>
      <h1>{title}</h1>
      {children}
    </div>
  ),
}));

describe("Timetable Mon-Sat Range, Sunday Removal & Copy Week UX", () => {
  let container;
  let root;

  beforeEach(() => {
    vi.useFakeTimers();
    // Wednesday Dec 23, 2026 => Mon Dec 21 - Sat Dec 26, 2026
    vi.setSystemTime(new Date(2026, 11, 23, 10, 0, 0));
    vi.clearAllMocks();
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
  });

  it("displays Mon-Sat week range (Dec 21 - 26, 2026) without Copy Week button", async () => {
    mockParams = { timetableId: "tt-1" };
    mockApiGet.mockImplementation((url) => {
      if (url.startsWith("/timetable/tt-1/weekly")) {
        return Promise.resolve({
          data: {
            timetable: {
              _id: "tt-1",
              name: "FY CS",
              semester: 1,
              academicYear: "2026-2027",
              status: "DRAFT",
              startDate: "2026-12-21",
              endDate: "2027-01-09",
              course_id: "c1",
              department_id: "d1",
            },
            weekly: {
              MON: [
                {
                  _id: "s1",
                  day: "MON",
                  startTime: "09:00",
                  endTime: "10:00",
                  slotType: "LECTURE",
                  subject_id: { _id: "sub1", name: "Math" },
                  teacher_id: { _id: "t1", name: "Prof. A" },
                },
              ],
              TUE: [],
              WED: [],
              THU: [],
              FRI: [],
              SAT: [],
            },
            holidays: {},
          },
        });
      }
      if (url.startsWith("/subjects/course/")) return Promise.resolve({ data: [] });
      if (url.startsWith("/teachers/department/")) return Promise.resolve({ data: [] });
      return Promise.resolve({ data: {} });
    });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { role: "HOD" } }}>
          <WeeklyTimetable />
        </AuthContext.Provider>,
      );
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toMatch(/21 Dec - 26 Dec 2026|Dec 21 - 26, 2026/);
    expect(container.textContent).not.toMatch(/27 Dec|Dec 27/);

    const copyBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Copy Week"),
    );
    expect(copyBtn).toBeUndefined();
  });

  it("StudentTimetable excludes Sunday tab and displays Dec 21 - 26, 2026", async () => {
    mockApiGet.mockImplementation((url) => {
      if (url === "/timetable/student") {
        return Promise.resolve({
          data: {
            timetableId: "tt-stu-1",
            slots: [],
            count: 0,
          },
        });
      }
      if (url === "/timetable/tt-stu-1/schedule") {
        return Promise.resolve({
          data: {
            timetable: {
              _id: "tt-stu-1",
              name: "FY CS",
              semester: 1,
              academicYear: "2026-2027",
              status: "PUBLISHED",
              startDate: "2026-12-01",
              endDate: "2027-03-31",
            },
            schedule: [
              {
                date: "2026-12-21",
                dayName: "MON",
                slots: [
                  {
                    _id: "slot-1",
                    day: "MON",
                    startTime: "09:00",
                    endTime: "10:00",
                    slotType: "LECTURE",
                    subject_id: { _id: "sub1", name: "Physics" },
                    teacher_id: { _id: "t1", name: "Dr. B" },
                  },
                ],
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { role: "STUDENT" } }}>
          <StudentTimetable />
        </AuthContext.Provider>,
      );
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toMatch(/21 Dec - 26 Dec 2026|Dec 21 - 26, 2026/);
    expect(container.textContent).not.toMatch(/27 Dec|Dec 27/);

    const dayTabs = Array.from(container.querySelectorAll('[role="tab"]'));
    expect(dayTabs).toHaveLength(6);
    expect(dayTabs.some((t) => /\bSun\b/i.test(t.textContent))).toBe(false);
  });
});
