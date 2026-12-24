import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import WeeklyTimetable from "../../pages/dashboard/Teacher/Timetable/WeeklyTimetable";
import { AuthContext } from "../../auth/AuthContext";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let mockParams = { timetableId: "tt-p2" };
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
  default: ({ text, fullScreen }) => (
    <div data-testid="fullscreen-loading" data-fullscreen={String(Boolean(fullScreen))}>
      {text}
    </div>
  ),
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
  _id: "tt-p2",
  name: "Sem 1 CS Timetable",
  semester: 1,
  division: "A",
  academicYear: "2026-2027",
  status: "PUBLISHED",
  course_id: "c1",
  department_id: "d1",
};

const initialSlot = {
  _id: "slot-1",
  day: "MON",
  startTime: "09:00",
  endTime: "10:00",
  slotType: "LECTURE",
  room: "A-101",
  subject_id: { _id: "s1", name: "Data Structures", code: "CS101" },
  teacher_id: { _id: "t1", name: "Prof. Kulkarni" },
};

describe("WeeklyTimetable Phase 2: Scrolling, Sticky Headers & Non-blocking Nav", () => {
  let container;
  let root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 23, 10, 0, 0));
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mockParams = { timetableId: "tt-p2" };
    mockSearchParams = new URLSearchParams();
    vi.clearAllMocks();
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.useRealTimers();
  });

  const renderPage = async () => {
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
  };

  it("week navigation keeps page mounted (no full-screen Loading) and shows inline overlay", async () => {
    let resolveSchedule;
    const pendingSchedule = new Promise((resolve) => {
      resolveSchedule = resolve;
    });

    mockApiGet.mockImplementation((url) => {
      if (url.startsWith("/timetable/tt-p2/weekly")) {
        return Promise.resolve({
          data: {
            timetable: sampleTimetable,
            weekly: { MON: [initialSlot], TUE: [], WED: [], THU: [], FRI: [], SAT: [] },
            holidays: {},
          },
        });
      }
      if (url === "/timetable/tt-p2/schedule") {
        return pendingSchedule;
      }
      if (url.startsWith("/subjects/course/")) return Promise.resolve({ data: [] });
      if (url.startsWith("/teachers/department/")) return Promise.resolve({ data: [] });
      return Promise.resolve({ data: {} });
    });

    await renderPage();
    expect(container.querySelector('[data-testid="fullscreen-loading"]')).toBeNull();
    expect(container.textContent).toContain("Data Structures");

    const nextBtn = container.querySelector('button[title="Next Week"]');
    await act(async () => {
      nextBtn.click();
    });

    // Must NOT unmount the page or render full-screen Loading while navigating weeks
    expect(container.querySelector('[data-testid="fullscreen-loading"]')).toBeNull();
    expect(container.querySelector('nav[aria-label="breadcrumb"]')).not.toBeNull();
    expect(container.querySelector("h1")?.textContent).toContain("Sem 1 CS Timetable");
    expect(container.querySelector(".wt-navigating-overlay")?.textContent).toContain(
      "Loading timetable...",
    );

    await act(async () => {
      resolveSchedule({
        data: {
          timetable: sampleTimetable,
          schedule: [
            {
              date: "2026-12-28",
              dayName: "MON",
              isWorkingDay: true,
              slots: [
                {
                  ...initialSlot,
                  _id: "slot-2",
                  subject_id: { _id: "s2", name: "Algorithms", code: "CS201" },
                },
              ],
            },
          ],
        },
      });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.querySelector(".wt-navigating-overlay")).toBeNull();
    expect(container.textContent).toContain("Algorithms");
  });

  it("uses reduced column widths (1017px min-width) and removes nested vertical grid scroll", async () => {
    mockApiGet.mockImplementation((url) => {
      if (url.startsWith("/timetable/tt-p2/weekly")) {
        return Promise.resolve({
          data: {
            timetable: sampleTimetable,
            weekly: { MON: [initialSlot], TUE: [], WED: [], THU: [], FRI: [], SAT: [] },
            holidays: {},
          },
        });
      }
      if (url.startsWith("/subjects/course/")) return Promise.resolve({ data: [] });
      if (url.startsWith("/teachers/department/")) return Promise.resolve({ data: [] });
      return Promise.resolve({ data: {} });
    });

    await renderPage();

    const pageEl = container.querySelector(".weekly-timetable-page");
    expect(pageEl.style.minHeight).toBe("100%");

    const tableEl = container.querySelector("table.wt-grid-table");
    expect(tableEl.style.minWidth).toBe("1017px");
    expect(tableEl.style.width).toBe("100%");

    const timeCol = container.querySelector("col.wt-col-time");
    expect(timeCol.style.width).toBe("105px");

    const dayCols = Array.from(container.querySelectorAll("col.wt-col-day"));
    expect(dayCols).toHaveLength(6);
    dayCols.forEach((col) => {
      expect(col.style.width).toBe("");
    });

    const styleTagText = Array.from(container.querySelectorAll("style"))
      .map((s) => s.textContent)
      .join("\n");
    expect(styleTagText).toContain("overflow-x: auto");
    expect(styleTagText).toContain("overflow-y: visible");
    expect(styleTagText).not.toContain("max-height: calc(100dvh");
  });

  it("shows sticky day header mirror when scrolled past thead and syncs horizontal scrollLeft", async () => {
    mockApiGet.mockImplementation((url) => {
      if (url.startsWith("/timetable/tt-p2/weekly")) {
        return Promise.resolve({
          data: {
            timetable: sampleTimetable,
            weekly: { MON: [initialSlot], TUE: [], WED: [], THU: [], FRI: [], SAT: [] },
            holidays: {
              FRI: {
                exceptionId: "exc-1",
                date: "2026-12-25",
                reason: "Due to holiday for Chrismas",
                isFullDay: true,
              },
            },
          },
        });
      }
      if (url.startsWith("/subjects/course/")) return Promise.resolve({ data: [] });
      if (url.startsWith("/teachers/department/")) return Promise.resolve({ data: [] });
      return Promise.resolve({ data: {} });
    });

    await renderPage();

    const chrome = container.querySelector(".wt-sticky-chrome");
    const scroller = container.querySelector(".erp-timetable-responsive");
    const tableEl = container.querySelector("table.wt-grid-table");
    const theadEl = tableEl.querySelector("thead");

    // Initially not scrolled past thead
    expect(container.querySelector(".wt-sticky-day-header")).toBeNull();

    // Mock bounding boxes representing page scrolled partway down the grid
    chrome.getBoundingClientRect = () => ({ top: 68, bottom: 138, height: 70 });
    theadEl.getBoundingClientRect = () => ({ top: 90, bottom: 145, height: 55 });
    tableEl.getBoundingClientRect = () => ({ top: 90, bottom: 650, height: 560, width: 1065 });
    const mockWidths = [105, 160, 160, 160, 160, 160, 160];
    Array.from(theadEl.querySelectorAll("th")).forEach((th, i) => {
      th.getBoundingClientRect = () => ({ width: mockWidths[i] });
    });

    // Simulate pre-existing horizontal scroll before sticky header becomes visible
    scroller.scrollLeft = 84;

    await act(async () => {
      window.dispatchEvent(new Event("scroll"));
      vi.runAllTimers();
    });

    const stickyHeader = container.querySelector(".wt-sticky-day-header");
    expect(stickyHeader).not.toBeNull();
    expect(stickyHeader.getAttribute("aria-hidden")).toBe("true");
    expect(stickyHeader.textContent).toContain("Time");
    expect(stickyHeader.textContent).toContain("MON");
    expect(stickyHeader.textContent).toContain("Holiday: Due to holiday for Chrismas");
    expect(stickyHeader.scrollLeft).toBe(84);

    // Further horizontal scroll stays synced
    await act(async () => {
      scroller.scrollLeft = 140;
      scroller.dispatchEvent(new Event("scroll"));
    });
    expect(stickyHeader.scrollLeft).toBe(140);
  });
});
