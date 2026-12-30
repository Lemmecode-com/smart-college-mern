import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import StudentAttendanceReport from "../../pages/dashboard/Student/MyAttendance";
import { AuthContext } from "../../auth/AuthContext";
import api from "../../api/axios";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("react-router-dom", () => ({
  useNavigate: () => vi.fn(),
  Link: ({ children, to, ...props }) => <a href={to} {...props}>{children}</a>,
}));

vi.mock("../../api/axios", () => ({
  default: {
    get: vi.fn(),
  },
}));

vi.mock("react-toastify", () => ({
  toast: {
    info: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("../../utils/logger", () => ({
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
  },
}));

const flushPromises = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("StudentAttendanceReport — Phase 1 correctness", () => {
  let container;
  let root;

  beforeEach(() => {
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
  });

  it("calls /attendance/student once on mount, renders unmatched today records as Extra without duplicates, and fetches only on Apply/Reset/Refresh", async () => {
    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

    api.get.mockImplementation((url) => {
      if (url === "/attendance/student") {
        return Promise.resolve({
          data: {
            summary: { totalLectures: 3, present: 2, absent: 1, percentage: 66.67 },
            subjectWise: [
              { _id: "65f000000000000000000001", subject: "Art", code: "ART1", total: 1, present: 1, absent: 0, percentage: 100, warning: false },
              { _id: "65f000000000000000000002", subject: "English", code: "ENG1", total: 2, present: 1, absent: 1, percentage: 50, warning: true },
            ],
            sessions: [],
            today: [
              {
                sessionId: "sess-art",
                subjectId: "65f000000000000000000001",
                date: `${todayStr}T00:00:00.000Z`,
                subject: "Art",
                subjectCode: "ART1",
                startTime: "10:00",
                endTime: "11:00",
                room: "A-1",
                teacher: "Prof. Art",
                status: "PRESENT",
              },
              {
                sessionId: "sess-eng",
                subjectId: "65f000000000000000000002",
                date: `${todayStr}T00:00:00.000Z`,
                subject: "English",
                subjectCode: "ENG1",
                startTime: "12:00",
                endTime: "13:00",
                room: "A-2",
                teacher: "Prof. Eng",
                status: "ABSENT",
              },
            ],
          },
        });
      }
      if (url === "/timetable/student") {
        return Promise.resolve({
          data: {
            slots: [
              { _id: "slot-art", timetable_id: "tt-1", day: "WED", startTime: "10:00", endTime: "11:00", subject_id: { name: "Art", code: "ART1" } },
            ],
            timetableIds: ["tt-1", "tt-2"],
          },
        });
      }
      if (url === "/timetable/tt-1/schedule") {
        return Promise.resolve({
          data: {
            schedule: [
              {
                date: todayStr,
                slots: [
                  { _id: "slot-art", startTime: "10:00", endTime: "11:00", subject_id: { name: "Art", code: "ART1" } },
                ],
              },
            ],
          },
        });
      }
      if (url === "/timetable/tt-2/schedule") {
        return Promise.resolve({
          data: {
            schedule: [{ date: todayStr, slots: [] }],
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { id: "u1", role: "STUDENT" } }}>
          <StudentAttendanceReport />
        </AuthContext.Provider>
      );
      await flushPromises();
    });

    // Only 1 call to /attendance/student on mount (no duplicate)
    const studentCalls = api.get.mock.calls.filter(([u]) => u === "/attendance/student");
    expect(studentCalls).toHaveLength(1);
    expect(studentCalls[0][1].params).toEqual({});

    // Both timetable IDs were fetched
    expect(api.get).toHaveBeenCalledWith("/timetable/tt-1/schedule", expect.any(Object));
    expect(api.get).toHaveBeenCalledWith("/timetable/tt-2/schedule", expect.any(Object));

    // Today shows both Art (Present) and unmatched English (Absent + Extra), no duplicate
    const timeline = container.querySelector('[aria-label="Today\'s scheduled classes"]');
    expect(timeline.textContent).toContain("Art");
    expect(timeline.textContent).toContain("English");
    expect(timeline.textContent).toContain("Extra");
    expect(timeline.querySelectorAll('[role="listitem"]')).toHaveLength(2);

    // Open collapsed filters panel first
    const showFiltersBtn = container.querySelector('button[aria-label="Show filters"]');
    expect(showFiltersBtn).not.toBeNull();
    await act(async () => {
      showFiltersBtn.click();
      await flushPromises();
    });

    // Changing draft startDate > endDate does NOT fire API
    const startInput = container.querySelector('input[name="startDate"]');
    const endInput = container.querySelector('input[name="endDate"]');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setter.call(startInput, "2026-12-31");
      startInput.dispatchEvent(new Event("change", { bubbles: true }));
      setter.call(endInput, "2026-12-30");
      endInput.dispatchEvent(new Event("change", { bubbles: true }));
      await flushPromises();
    });
    expect(api.get.mock.calls.filter(([u]) => u === "/attendance/student")).toHaveLength(1);

    // Clicking Apply Filters with invalid range is blocked
    const applyBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Apply Filters")
    );
    await act(async () => {
      applyBtn.click();
      await flushPromises();
    });
    expect(container.textContent).toContain("Start date must be before or equal to end date");
    expect(api.get.mock.calls.filter(([u]) => u === "/attendance/student")).toHaveLength(1);

    // Clicking Refresh refetches without _timestamp / _retry
    const refreshBtn = container.querySelector('button[aria-label="Refresh attendance data"]');
    await act(async () => {
      refreshBtn.click();
      await flushPromises();
    });
    const afterRefreshCalls = api.get.mock.calls.filter(([u]) => u === "/attendance/student");
    expect(afterRefreshCalls).toHaveLength(2);
    expect(afterRefreshCalls[1][1].params).toEqual({});
  });
});
