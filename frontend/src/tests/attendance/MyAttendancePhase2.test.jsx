import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import StudentAttendanceReport, {
  getSubjectGuidance,
} from "../../pages/dashboard/Student/MyAttendance";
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

describe("StudentAttendanceReport — Phase 2 UI/UX", () => {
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

  it("computes exact integer per-subject guidance (getSubjectGuidance)", () => {
    expect(getSubjectGuidance(0, 0).text).toBe("No lectures yet");
    expect(getSubjectGuidance(4, 3).text).toBe("Don't miss the next lecture");
    expect(getSubjectGuidance(10, 9).text).toBe("You can miss 2");
    expect(getSubjectGuidance(4, 2).text).toBe("Attend the next 4");
  });

  it("renders loading, error, empty, below-75%, extra-class, status chips, and pagination across 360px / 768px / 1280px", async () => {
    // 1. Loading state
    api.get.mockImplementation(() => new Promise(() => {}));
    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { id: "u1", role: "STUDENT" } }}>
          <StudentAttendanceReport />
        </AuthContext.Provider>
      );
    });
    expect(container.textContent).toContain("Loading Attendance Report...");

    // 2. Error state (fresh mount)
    await act(async () => { root.unmount(); });
    root = createRoot(container);
    api.get.mockRejectedValueOnce(new Error("Network failure"));
    api.get.mockResolvedValueOnce({ data: { slots: [] } });
    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { id: "u2", role: "STUDENT" } }}>
          <StudentAttendanceReport />
        </AuthContext.Provider>
      );
      await flushPromises();
    });
    expect(container.textContent).toContain("Attendance Loading Error");

    // 3. Empty state (fresh mount)
    await act(async () => { root.unmount(); });
    root = createRoot(container);
    api.get.mockImplementation((url) => {
      if (url === "/attendance/student") {
        return Promise.resolve({
          data: {
            summary: { totalLectures: 0, present: 0, absent: 0, percentage: 0 },
            subjectWise: [],
            sessions: [],
            today: [],
          },
        });
      }
      return Promise.resolve({ data: { slots: [] } });
    });
    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { id: "u3", role: "STUDENT" } }}>
          <StudentAttendanceReport />
        </AuthContext.Provider>
      );
      await flushPromises();
    });
    expect(container.textContent).toContain("No classes scheduled today");
    expect(container.textContent).toContain("No Attendance Data");
    expect(container.textContent).toContain("No Attendance Records");

    // 4. Below-75%, Extra class, Status Chips & Pagination (fresh mount across 360px / 768px / 1280px)
    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    const twelveSessions = Array.from({ length: 12 }, (_, idx) => ({
      sessionId: `s-${idx + 1}`,
      date: `${todayStr}T00:00:00.000Z`,
      subject: idx % 2 === 0 ? "English" : "Art",
      lectureNumber: idx + 1,
      startTime: "10:00",
      endTime: "11:00",
      room: "A-1",
      teacher: "Prof. Test",
      status: idx < 4 ? "ABSENT" : "PRESENT",
    }));

    api.get.mockImplementation((url) => {
      if (url === "/attendance/student") {
        return Promise.resolve({
          data: {
            summary: { totalLectures: 12, present: 8, absent: 4, percentage: 66.67 },
            subjectWise: [
              { _id: "65f000000000000000000001", subject: "Art", code: "ART1", total: 10, present: 9, absent: 1, percentage: 90, warning: false },
              { _id: "65f000000000000000000002", subject: "English", code: "ENG1", total: 4, present: 2, absent: 2, percentage: 50, warning: true },
            ],
            sessions: twelveSessions,
            today: [
              {
                sessionId: "today-extra",
                date: `${todayStr}T00:00:00.000Z`,
                subject: "English",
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
      return Promise.resolve({ data: { slots: [] } });
    });

    for (const width of [360, 768, 1280]) {
      await act(async () => { root.unmount(); });
      root = createRoot(container);
      Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: width });
      await act(async () => {
        root.render(
          <AuthContext.Provider value={{ user: { id: `u-${width}`, role: "STUDENT" } }}>
            <StudentAttendanceReport />
          </AuthContext.Provider>
        );
        await flushPromises();
      });
    }

    // Filters collapsed by default
    expect(container.querySelector('input[name="startDate"]')).toBeNull();

    // Below-75% & guidance
    expect(container.textContent).toContain("Below 75%");
    expect(container.textContent).toContain("Attend the next 4");
    expect(container.textContent).toContain("You can miss 2");
    expect(container.textContent).toContain("Extra");

    // Pagination visible (12 sessions, page size 10 -> 2 pages)
    expect(container.querySelector('[aria-label="Pagination"]')).not.toBeNull();

    // Click Absent chip -> filters to 4 absent sessions (pagination disappears)
    const absentChip = Array.from(container.querySelectorAll(".att-status-tab")).find((b) =>
      b.textContent.includes("Absent")
    );
    await act(async () => {
      absentChip.click();
      await flushPromises();
    });
    expect(absentChip.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelectorAll(".att-desktop-table")[1].querySelectorAll("tbody tr")).toHaveLength(4);
    expect(container.querySelector('[aria-label="Pagination"]')).toBeNull();

    // Keyboard & touch accessible tooltip opens on click and closes on Escape
    const tipBtn = container.querySelector('button[aria-label="More information about Total Lectures"]');
    await act(async () => {
      tipBtn.click();
      await flushPromises();
    });
    expect(container.querySelector('[role="tooltip"]')).not.toBeNull();
    await act(async () => {
      tipBtn.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await flushPromises();
    });
    expect(container.querySelector('[role="tooltip"]')).toBeNull();
  });
});
