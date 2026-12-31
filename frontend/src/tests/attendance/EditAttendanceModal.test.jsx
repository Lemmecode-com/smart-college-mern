import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const mockNavigate = vi.fn();
vi.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
  useParams: () => ({ sessionId: "sess-edit-1" }),
}));

vi.mock("react-toastify", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  },
}));

vi.mock("framer-motion", () => ({
  motion: {
    button: ({ children, className, style, onClick, disabled, ...props }) => {
      const cleanProps = { ...props };
      delete cleanProps.whileHover;
      delete cleanProps.whileTap;
      return (
        <button
          className={className}
          style={style}
          onClick={onClick}
          disabled={disabled}
          {...cleanProps}
        >
          {children}
        </button>
      );
    },
  },
}));

const mockApi = {
  get: vi.fn(),
  put: vi.fn(),
};

vi.mock("../../api/axios", () => ({
  default: {
    get: (...args) => mockApi.get(...args),
    put: (...args) => mockApi.put(...args),
  },
  resetAuthInvalidationGuard: vi.fn(),
  onTokenRefreshed: vi.fn(() => () => {}),
}));

vi.mock("../../components/Loading", () => ({
  default: () => <div data-testid="loading">Loading...</div>,
}));

import EditAttendanceModal from "../../pages/dashboard/Teacher/EditAttendanceModal";

describe("EditAttendanceModal — Default Present & Present/Absent Toggle Buttons", () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.clearAllMocks();
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root.unmount();
      });
    }
    if (container && container.parentNode) {
      container.parentNode.removeChild(container);
    }
  });

  it("defaults unmarked students to PRESENT while keeping existing ABSENT statuses and updates via toggle buttons", async () => {
    mockApi.get.mockImplementation((url) => {
      if (url === "/attendance/sessions/sess-edit-1/students") {
        return Promise.resolve({
          data: [
            { _id: "stu-1", fullName: "Aarav Patil", rollNumber: "01" },
            {
              _id: "stu-2",
              fullName: "Neha Joshi",
              rollNumber: "02",
              attendanceStatus: "ABSENT",
            },
          ],
        });
      }
      if (url === "/attendance/sessions/sess-edit-1") {
        return Promise.resolve({
          data: { _id: "sess-edit-1", lectureTitle: "DBMS Lecture" },
        });
      }
      return Promise.reject(new Error(`Unexpected URL: ${url}`));
    });

    mockApi.put.mockResolvedValueOnce({
      data: { message: "Attendance updated successfully" },
    });

    await act(async () => {
      root.render(<EditAttendanceModal />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const presentBtns = Array.from(
      container.querySelectorAll('.attendance-toggle button[aria-label$=" present"]'),
    );
    const absentBtns = Array.from(
      container.querySelectorAll('.attendance-toggle button[aria-label$=" absent"]'),
    );

    expect(presentBtns.length).toBe(2);
    expect(absentBtns.length).toBe(2);

    // Unmarked stu-1 defaulted to PRESENT; stu-2 preserved ABSENT
    expect(presentBtns[0].getAttribute("aria-pressed")).toBe("true");
    expect(absentBtns[0].getAttribute("aria-pressed")).toBe("false");
    expect(presentBtns[1].getAttribute("aria-pressed")).toBe("false");
    expect(absentBtns[1].getAttribute("aria-pressed")).toBe("true");

    // Toggle stu-1 to ABSENT and stu-2 to PRESENT
    await act(async () => {
      absentBtns[0].dispatchEvent(new MouseEvent("click", { bubbles: true }));
      presentBtns[1].dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const updateBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Update Attendance"),
    );
    expect(updateBtn).not.toBeUndefined();

    await act(async () => {
      updateBtn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(mockApi.put).toHaveBeenCalledWith(
      "/attendance/sessions/sess-edit-1/edit",
      {
        attendance: [
          { student_id: "stu-1", status: "ABSENT" },
          { student_id: "stu-2", status: "PRESENT" },
        ],
      },
    );
  });
});
