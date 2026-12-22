import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import HodTeachers from "../../pages/dashboard/HOD/HodTeachers";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const mockNavigate = vi.fn();

vi.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
}));

const { mockApiGet, mockApiPut } = vi.hoisted(() => ({
  mockApiGet: vi.fn(),
  mockApiPut: vi.fn(),
}));

vi.mock("../../api/axios", () => ({
  default: {
    get: (...args) => mockApiGet(...args),
    put: (...args) => mockApiPut(...args),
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

describe("HodTeachers View Details and Assign Subjects", () => {
  let container;
  let root;

  const mockTeacher = {
    _id: "t1",
    employeeId: "EMP-201",
    name: "Dr. Sneha Joshi",
    email: "sneha@college.edu",
    mobileNumber: "9123456789",
    designation: "Assistant Professor",
    qualification: "Ph.D. Physics",
    specialization: "Quantum Optics",
    experienceYears: 7,
    employmentType: "FULL_TIME",
    joiningDate: "2021-06-15T00:00:00.000Z",
    gender: "Female",
    address: "12 University Road",
    city: "Pune",
    state: "Maharashtra",
    status: "ACTIVE",
    courses: [{ _id: "c1", name: "BSc Physics", code: "BSC-PHY" }],
    assignedSubjects: [
      {
        _id: "s1",
        name: "Classical Mechanics",
        code: "PHY-101",
        semester: 1,
        credits: 4,
        course_id: { _id: "c1", name: "BSc Physics", code: "BSC-PHY" },
      },
    ],
  };

  const mockDepartmentSubjects = [
    {
      _id: "s1",
      name: "Classical Mechanics",
      code: "PHY-101",
      semester: 1,
      credits: 4,
      subjectType: "THEORY",
      course_id: { _id: "c1", name: "BSc Physics", code: "BSC-PHY" },
      teacher_id: { _id: "t1", name: "Dr. Sneha Joshi" },
    },
    {
      _id: "s2",
      name: "Electromagnetism",
      code: "PHY-102",
      semester: 1,
      credits: 4,
      subjectType: "THEORY",
      course_id: { _id: "c1", name: "BSc Physics", code: "BSC-PHY" },
      teacher_id: null,
    },
    {
      _id: "s3",
      name: "Organic Synthesis",
      code: "CHM-201",
      semester: 2,
      credits: 4,
      subjectType: "THEORY",
      course_id: { _id: "c2", name: "BSc Chemistry", code: "BSC-CHM" },
      teacher_id: null,
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    mockApiGet.mockImplementation((url) => {
      if (url === "/hod/teachers") {
        return Promise.resolve({ data: { teachers: [mockTeacher] } });
      }
      if (url === "/hod/subjects") {
        return Promise.resolve({ data: { subjects: mockDepartmentSubjects } });
      }
      return Promise.resolve({ data: {} });
    });

    mockApiPut.mockResolvedValue({
      data: {
        teacherId: "t1",
        assignedSubjects: mockDepartmentSubjects.slice(0, 2),
        unassignedCount: 0,
        errors: [],
      },
    });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("displays full teacher info in View Details modal and assigns subjects via PUT /hod/teachers/:id/subjects", async () => {
    await act(async () => {
      root.render(<HodTeachers />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    // Card renders mobileNumber, designation, and assigned subject summary
    expect(container.textContent).toContain("Dr. Sneha Joshi");
    expect(container.textContent).toContain("9123456789");
    expect(container.textContent).toContain("Assistant Professor");
    expect(container.textContent).toContain("PHY-101: Classical Mechanics");

    // Open View Details modal
    const viewDetailsBtn = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent.includes("View Details"),
    );
    await act(async () => {
      viewDetailsBtn.click();
    });

    const detailsDialog = container.querySelector('[role="dialog"]');
    expect(detailsDialog).toBeTruthy();
    expect(detailsDialog.textContent).toContain("Quantum Optics");
    expect(detailsDialog.textContent).toContain("15/06/2021");
    expect(detailsDialog.textContent).toContain("12 University Road, Pune, Maharashtra");
    expect(detailsDialog.textContent).toContain("BSC-PHY — BSc Physics");

    // Jump from Details modal to Assign Subjects modal
    const modalAssignBtn = Array.from(detailsDialog.querySelectorAll("button")).find((btn) =>
      btn.textContent.includes("Assign Subjects"),
    );
    await act(async () => {
      modalAssignBtn.click();
    });
    await act(async () => {
      await Promise.resolve();
    });

    const assignDialog = container.querySelector('[role="dialog"]');
    expect(assignDialog.textContent).toContain("Assign Subjects — Dr. Sneha Joshi");
    expect(assignDialog.textContent).toContain("Electromagnetism");
    expect(assignDialog.textContent).toContain("Teacher is not enrolled in BSc Chemistry");

    const checkboxes = assignDialog.querySelectorAll('input[type="checkbox"]');
    expect(checkboxes).toHaveLength(3);
    // Incompatible course subject (s3) must be disabled
    expect(checkboxes[2].disabled).toBe(true);
    // Select compatible subject Electromagnetism (s2)
    await act(async () => {
      checkboxes[1].click();
    });

    const saveBtn = Array.from(assignDialog.querySelectorAll("button")).find((btn) =>
      btn.textContent.includes("Save Assignments"),
    );
    await act(async () => {
      saveBtn.click();
    });

    expect(mockApiPut).toHaveBeenCalledWith("/hod/teachers/t1/subjects", {
      subjectIds: ["s1", "s2"],
    });
  });
});
