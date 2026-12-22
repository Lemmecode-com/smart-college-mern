import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import WeeklyTimetable from "../../pages/dashboard/Teacher/Timetable/WeeklyTimetable";
import { AuthContext } from "../../auth/AuthContext";
import { navigationConfig } from "../../components/Sidebar/config/navigation.config";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let mockParams = { timetableId: "tt1" };
let mockSearchParams = new URLSearchParams();

vi.mock("react-router-dom", () => ({
  useParams: () => mockParams,
  useNavigate: () => vi.fn(),
  useSearchParams: () => [mockSearchParams],
}));

const { mockApiGet, mockApiPost } = vi.hoisted(() => ({
  mockApiGet: vi.fn(),
  mockApiPost: vi.fn(),
}));

vi.mock("../../api/axios", () => ({
  default: {
    get: (...args) => mockApiGet(...args),
    post: (...args) => mockApiPost(...args),
    put: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock("react-toastify", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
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

function setInputValue(el, value) {
  const descriptor = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    "value",
  );
  descriptor.set.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function setSelectValue(el, value) {
  const descriptor = Object.getOwnPropertyDescriptor(
    window.HTMLSelectElement.prototype,
    "value",
  );
  descriptor.set.call(el, value);
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

const sampleTimetable = {
  _id: "tt1",
  name: "Sem 1 CS Timetable",
  semester: 1,
  academicYear: "2026-2027",
  status: "PUBLISHED",
  course_id: "c1",
  department_id: "d1",
};

const sampleSlot = {
  _id: "slot1",
  day: "MON",
  startTime: "09:00",
  endTime: "10:00",
  room: "A-101",
  slotType: "LECTURE",
  subject_id: { _id: "sub1", name: "Data Structures", code: "CS101" },
  teacher_id: { _id: "t1", name: "Prof. Kulkarni" },
};

describe("Timetable Fixes (#627, #628, #629)", () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mockParams = { timetableId: "tt1" };
    mockSearchParams = new URLSearchParams();
    vi.clearAllMocks();

    mockApiGet.mockImplementation((url) => {
      if (url.startsWith("/timetable/tt1/weekly")) {
        return Promise.resolve({
          data: {
            timetable: sampleTimetable,
            weekly: {
              MON: [sampleSlot],
              TUE: [],
              WED: [],
              THU: [],
              FRI: [],
              SAT: [],
            },
          },
        });
      }
      if (url === "/timetable/tt1/schedule") {
        // Matches axios.js unwrapped response format
        return Promise.resolve({
          data: {
            timetable: sampleTimetable,
            schedule: [
              {
                date: "2026-12-28", // Monday
                dayName: "MON",
                isWorkingDay: true,
                slots: [sampleSlot],
              },
            ],
            summary: { totalScheduledSlots: 1 },
          },
        });
      }
      if (url.startsWith("/subjects/course/")) {
        return Promise.resolve({
          data: [
            {
              _id: "sub1",
              name: "Data Structures",
              code: "CS101",
              teacher_id: { _id: "t1", name: "Prof. Kulkarni" },
            },
          ],
        });
      }
      if (url.startsWith("/teachers/department/")) {
        return Promise.resolve({
          data: [{ _id: "t1", name: "Prof. Kulkarni" }],
        });
      }
      return Promise.resolve({ data: {} });
    });
    mockApiPost.mockResolvedValue({ data: { message: "Slot added successfully" } });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("(#629) uses 'Timetable Management' in HOD sidebar and includes it in WeeklyTimetable breadcrumb", async () => {
    const hodTimetableGroup = navigationConfig.HOD.sections.find(
      (s) => s.id === "hod-timetable",
    );
    const listItem = hodTimetableGroup.items.find(
      (i) => i.path === "/timetable/list",
    );
    expect(listItem.label).toBe("Timetable Management");

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { role: "HOD" } }}>
          <WeeklyTimetable />
        </AuthContext.Provider>,
      );
    });

    const breadcrumb = container.querySelector('nav[aria-label="breadcrumb"]');
    expect(breadcrumb.textContent).toBe(
      "Dashboard > Timetable Management > View Timetable",
    );
  });

  it("(#627) preserves slots across Next Week, Previous Week, and Current Week navigation", async () => {
    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { role: "HOD" } }}>
          <WeeklyTimetable />
        </AuthContext.Provider>,
      );
    });

    expect(container.textContent).toContain("Data Structures");
    expect(container.textContent).toContain("1 slots scheduled");

    const nextBtn = container.querySelector('button[title="Next Week"]');
    await act(async () => {
      nextBtn.click();
    });

    expect(container.textContent).toContain("Data Structures");
    expect(container.textContent).toContain("1 slots scheduled");

    const currentBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent.includes("Current Week"),
    );
    await act(async () => {
      currentBtn.click();
    });

    expect(container.textContent).toContain("Data Structures");
    expect(container.textContent).toContain("1 slots scheduled");
  });

  it("(#628) uppercases room number input and submits trimmed uppercase room", async () => {
    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { role: "HOD" } }}>
          <WeeklyTimetable />
        </AuthContext.Provider>,
      );
    });

    const addBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Add Slot"),
    );
    await act(async () => {
      addBtn.click();
    });

    const selectEl = container.querySelector("select");
    const roomInput = container.querySelector('input[placeholder*="A-101"]');

    await act(async () => {
      setSelectValue(selectEl, "sub1");
      setInputValue(roomInput, " lab-2 ");
    });

    expect(roomInput.value).toBe(" LAB-2 ");

    const saveBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent.includes("Add Slot") && b.textContent.trim() === "Add Slot",
    );
    await act(async () => {
      saveBtn.click();
    });

    expect(mockApiPost).toHaveBeenCalledWith(
      "/timetable/slot",
      expect.objectContaining({ room: "LAB-2" }),
    );
  });
});
