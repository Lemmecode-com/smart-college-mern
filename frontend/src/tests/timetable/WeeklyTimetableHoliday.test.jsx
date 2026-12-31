import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import WeeklyTimetable from "../../pages/dashboard/Teacher/Timetable/WeeklyTimetable";
import { AuthContext } from "../../auth/AuthContext";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let mockParams = { timetableId: "tt-hol-1" };
let mockSearchParams = new URLSearchParams();
const mockNavigate = vi.fn();

vi.mock("react-router-dom", () => ({
  useParams: () => mockParams,
  useNavigate: () => mockNavigate,
  useSearchParams: () => [mockSearchParams],
}));

const { mockApiGet } = vi.hoisted(() => ({
  mockApiGet: vi.fn(),
}));

vi.mock("../../api/axios", () => ({
  default: {
    get: (...args) => mockApiGet(...args),
    post: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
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
    <nav aria-label="breadcrumb">
      {items.map((item) => item.label).join(" > ")}
    </nav>
  ),
}));

const sampleTimetable = {
  _id: "tt-hol-1",
  name: "1st Standard - Sem 2 (2026-2027) - Div A",
  semester: 2,
  division: "A",
  academicYear: "2026-2027",
  status: "PUBLISHED",
  course_id: "c1",
  department_id: "d1",
};

const baseMonSlot = {
  _id: "slot-mon-1",
  day: "MON",
  startTime: "09:00",
  endTime: "10:00",
  slotType: "LECTURE",
  room: "A-1",
  subject_id: { _id: "s1", name: "Sanskrit-I", code: "S1" },
  teacher_id: { _id: "t1", name: "Dr. Teacher" },
};

const baseFriSlot1 = {
  _id: "slot-fri-1",
  day: "FRI",
  startTime: "09:00",
  endTime: "10:00",
  slotType: "LECTURE",
  room: "A-1",
  subject_id: { _id: "s1", name: "Sanskrit-I", code: "S1" },
  teacher_id: { _id: "t1", name: "Dr. Teacher" },
};

const baseFriSlot2 = {
  _id: "slot-fri-2",
  day: "FRI",
  startTime: "10:00",
  endTime: "11:00",
  slotType: "TUTORIAL",
  room: "A-2",
  subject_id: { _id: "s2", name: "Mathematics", code: "M1" },
  teacher_id: { _id: "t2", name: "Prof. Rao" },
};

describe("WeeklyTimetable — Phase 1 Holiday Correctness", () => {
  let container;
  let root;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    // Wednesday Dec 23, 2026 (current week: Mon Dec 21 - Sun Dec 27; Friday is Dec 25)
    vi.setSystemTime(new Date(2026, 11, 23, 12, 0, 0));
    mockParams = { timetableId: "tt-hol-1" };
    mockSearchParams = new URLSearchParams();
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

  const renderAsHod = async () => {
    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { _id: "u-hod", role: "HOD" } }}>
          <WeeklyTimetable />
        </AuthContext.Provider>,
      );
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
  };

  it("marks entire Friday column as Holiday on full-day holiday, hides FRI Add Slot buttons, keeps muted template slot manageable, and preserves all time rows", async () => {
    mockApiGet.mockImplementation((url) => {
      if (url.includes("/timetable/tt-hol-1/weekly")) {
        return Promise.resolve({
          data: {
            timetable: sampleTimetable,
            holidays: {
              FRI: {
                exceptionId: "exc-hol-1",
                date: "2026-12-25",
                reason: "Due to holiday for Chrismas",
                isFullDay: true,
              },
            },
            weekly: {
              MON: [baseMonSlot],
              TUE: [],
              WED: [],
              THU: [],
              FRI: [
                {
                  ...baseFriSlot1,
                  status: "HOLIDAY",
                  exception: {
                    exceptionId: "exc-hol-1",
                    type: "HOLIDAY",
                    reason: "Due to holiday for Chrismas",
                  },
                },
              ],
              SAT: [],
            },
          },
        });
      }
      if (url.startsWith("/subjects/course/")) return Promise.resolve({ data: [] });
      if (url.startsWith("/teachers/department/")) return Promise.resolve({ data: [] });
      return Promise.resolve({ data: {} });
    });

    await renderAsHod();

    // Friday header shows holiday reason
    const headers = Array.from(container.querySelectorAll("thead th.erp-timetable-day"));
    const friHeader = headers.find((th) => th.textContent.includes("FRI"));
    expect(friHeader.textContent).toContain("Holiday: Due to holiday for Chrismas");

    // Empty Friday cells show Holiday reason instead of Add Slot (3 empty rows on FRI)
    const holidayCells = container.querySelectorAll(".erp-holiday-cell");
    expect(holidayCells.length).toBe(3);
    holidayCells.forEach((cell) => {
      expect(cell.textContent).toContain("Due to holiday for Chrismas");
    });

    // No Add Slot button exists anywhere on FRI
    const addButtons = Array.from(container.querySelectorAll("button")).filter((b) =>
      b.textContent.includes("Add Slot"),
    );
    expect(addButtons.some((b) => b.textContent.includes("FRI"))).toBe(false);
    expect(addButtons.some((b) => b.textContent.includes("MON"))).toBe(true);

    // Existing Friday class remains visible (HOLIDAY) and still has Edit/Delete for HOD
    const friRow1Cell = container.querySelectorAll("tbody tr")[0].querySelectorAll("td")[5];
    expect(friRow1Cell.textContent).toContain("Sanskrit-I");
    expect(friRow1Cell.textContent).toContain("HOLIDAY");
    expect(friRow1Cell.textContent).toContain("Edit");
    expect(friRow1Cell.textContent).toContain("Delete");

    // All 4 default time rows remain visible
    expect(container.querySelectorAll("tbody tr").length).toBe(4);
  });

  it("handles single-slot holiday without marking other Friday slots or empty Friday cells as holiday", async () => {
    mockApiGet.mockImplementation((url) => {
      if (url.includes("/timetable/tt-hol-1/weekly")) {
        return Promise.resolve({
          data: {
            timetable: sampleTimetable,
            holidays: {},
            weekly: {
              MON: [],
              TUE: [],
              WED: [],
              THU: [],
              FRI: [
                {
                  ...baseFriSlot1,
                  status: "HOLIDAY",
                  exception: {
                    exceptionId: "exc-single-1",
                    type: "HOLIDAY",
                    reason: "Lab maintenance break",
                  },
                },
                {
                  ...baseFriSlot2,
                  status: "SCHEDULED",
                },
              ],
              SAT: [],
            },
          },
        });
      }
      if (url.startsWith("/subjects/course/")) return Promise.resolve({ data: [] });
      if (url.startsWith("/teachers/department/")) return Promise.resolve({ data: [] });
      return Promise.resolve({ data: {} });
    });

    await renderAsHod();

    // Friday header must NOT show a full-day holiday badge
    const friHeader = Array.from(container.querySelectorAll("thead th.erp-timetable-day")).find(
      (th) => th.textContent.includes("FRI"),
    );
    expect(friHeader.textContent).not.toContain("Holiday:");

    // No empty holiday cells
    expect(container.querySelectorAll(".erp-holiday-cell").length).toBe(0);

    // Remaining empty Friday cells (11:00-12:00, 12:00-13:00) still have Add Slot
    const friAddButtons = Array.from(container.querySelectorAll("button")).filter(
      (b) => b.textContent.includes("Add Slot") && b.textContent.includes("FRI"),
    );
    expect(friAddButtons.length).toBe(2);

    // 2nd Friday slot remains normal lecture without HOLIDAY badge
    const friRow2Cell = container.querySelectorAll("tbody tr")[1].querySelectorAll("td")[5];
    expect(friRow2Cell.textContent).toContain("Mathematics");
    expect(friRow2Cell.textContent).not.toContain("HOLIDAY");
  });

  it("matches full-day holiday rendering identically after navigating to Next Week and back to Current Week", async () => {
    const initialWeeklyPayload = {
      timetable: sampleTimetable,
      holidays: {
        FRI: {
          exceptionId: "exc-hol-1",
          date: "2026-12-25",
          reason: "Due to holiday for Chrismas",
          isFullDay: true,
        },
      },
      weekly: {
        MON: [baseMonSlot],
        TUE: [],
        WED: [],
        THU: [],
        FRI: [
          {
            ...baseFriSlot1,
            status: "HOLIDAY",
            exception: {
              exceptionId: "exc-hol-1",
              type: "HOLIDAY",
              reason: "Due to holiday for Chrismas",
            },
          },
        ],
        SAT: [],
      },
    };

    mockApiGet.mockImplementation((url, config = {}) => {
      if (url.includes("/timetable/tt-hol-1/weekly")) {
        return Promise.resolve({ data: initialWeeklyPayload });
      }
      if (url === "/timetable/tt-hol-1/schedule") {
        const startDate = config?.params?.startDate;
        if (startDate === "2026-12-28") {
          // Next week: Jan 1 Friday has NO holiday
          return Promise.resolve({
            data: {
              timetable: sampleTimetable,
              schedule: [
                { date: "2026-12-28", dayName: "MON", isWorkingDay: true, slots: [baseMonSlot] },
                { date: "2027-01-01", dayName: "FRI", isWorkingDay: true, slots: [baseFriSlot1] },
              ],
            },
          });
        }
        // Back to current week Dec 21 - Dec 27: /schedule full-day holiday payload
        return Promise.resolve({
          data: {
            timetable: sampleTimetable,
            schedule: [
              { date: "2026-12-21", dayName: "MON", isWorkingDay: true, slots: [baseMonSlot] },
              {
                date: "2026-12-25",
                dayName: "FRI",
                isWorkingDay: true,
                isHoliday: true,
                isFullDayHoliday: true,
                holidayExceptionId: "exc-hol-1",
                holidayReason: "Due to holiday for Chrismas",
                slots: [
                  {
                    _id: "holiday-2026-12-25",
                    startTime: "00:00",
                    endTime: "23:59",
                    slotType: "HOLIDAY",
                    status: "HOLIDAY",
                    isHolidayOnly: true,
                    exception: {
                      exceptionId: "exc-hol-1",
                      type: "HOLIDAY",
                      reason: "Due to holiday for Chrismas",
                    },
                  },
                  {
                    ...baseFriSlot1,
                    status: "HOLIDAY",
                    exception: {
                      exceptionId: "exc-hol-1",
                      type: "HOLIDAY",
                      reason: "Due to holiday for Chrismas",
                    },
                  },
                ],
              },
            ],
          },
        });
      }
      if (url.startsWith("/subjects/course/")) return Promise.resolve({ data: [] });
      if (url.startsWith("/teachers/department/")) return Promise.resolve({ data: [] });
      return Promise.resolve({ data: {} });
    });

    await renderAsHod();
    expect(container.querySelectorAll(".erp-holiday-cell").length).toBe(3);

    // Navigate forward to Next Week (Dec 28 - Jan 3): Friday has Add Slot again
    const nextBtn = container.querySelector('button[title="Next Week"]');
    await act(async () => {
      nextBtn.click();
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.querySelectorAll(".erp-holiday-cell").length).toBe(0);
    const nextWeekFriAdd = Array.from(container.querySelectorAll("button")).filter(
      (b) => b.textContent.includes("Add Slot") && b.textContent.includes("FRI"),
    );
    expect(nextWeekFriAdd.length).toBe(3);

    // Navigate back to Previous Week (Dec 21 - Dec 27): matches initial /weekly view
    const prevBtn = container.querySelector('button[title="Previous Week"]');
    await act(async () => {
      prevBtn.click();
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.querySelectorAll(".erp-holiday-cell").length).toBe(3);
    const backFriAdd = Array.from(container.querySelectorAll("button")).filter(
      (b) => b.textContent.includes("Add Slot") && b.textContent.includes("FRI"),
    );
    expect(backFriAdd.length).toBe(0);
    expect(container.querySelectorAll("tbody tr").length).toBe(4);
  });
});
