import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AuthContext } from "../../auth/AuthContext";
import AddSubject from "../../pages/dashboard/College-Admin/AddSubject";
import EditSubject from "../../pages/dashboard/College-Admin/EditSubject";
import ViewSubject from "../../pages/dashboard/College-Admin/ViewSubject";
import MarksEntry from "../../pages/dashboard/Teacher/MarksEntry";

const mockNavigate = vi.fn();

vi.mock("react-router-dom", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

const mockApiGet = vi.fn();
const mockApiPost = vi.fn();
const mockApiPut = vi.fn();

vi.mock("../../api/axios", () => ({
  default: {
    get: (...args) => mockApiGet(...args),
    post: (...args) => mockApiPost(...args),
    put: (...args) => mockApiPut(...args),
  },
}));

const mockGetExams = vi.fn();
vi.mock("../../api/exam", () => ({
  getExams: (...args) => mockGetExams(...args),
}));

const mockGetStudentRoster = vi.fn();
const mockSaveMarks = vi.fn();
vi.mock("../../api/marks", () => ({
  getStudentRoster: (...args) => mockGetStudentRoster(...args),
  saveMarks: (...args) => mockSaveMarks(...args),
}));

vi.mock("../../hooks/useRole", () => ({
  default: () => ({
    canEdit: () => true,
    canDelete: () => true,
    isAdmin: () => true,
  }),
}));

vi.mock("react-toastify", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
  },
  ToastContainer: () => null,
}));

const adminAuth = {
  user: {
    _id: "admin-1",
    role: "COLLEGE_ADMIN",
    college_id: "college-1",
    name: "College Admin",
  },
  loading: false,
};

const teacherAuth = {
  user: {
    _id: "teacher-1",
    role: "TEACHER",
    college_id: "college-1",
    name: "Prof. Rao",
  },
  loading: false,
};

function renderWithAuth(ui, authValue = adminAuth, initialEntry = "/") {
  return render(
    <AuthContext.Provider value={authValue}>
      <MemoryRouter initialEntries={[initialEntry]}>{ui}</MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe("Custom markComponents[] UI Flow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("AddSubject lets admin toggle custom components, add rows, auto-rollup bucket maxima, and submit markComponents", async () => {
    mockApiGet.mockImplementation((url) => {
      if (url === "/departments") {
        return Promise.resolve({ data: [{ _id: "dept-1", name: "CS" }] });
      }
      if (url.includes("/courses")) {
        return Promise.resolve({
          data: [{ _id: "course-1", name: "BSc CS", code: "BSC", status: "ACTIVE", durationSemesters: 6 }],
        });
      }
      return Promise.resolve({ data: [] });
    });
    mockApiPost.mockResolvedValueOnce({ data: { subject: { _id: "sub-c1" } } });

    const { container } = renderWithAuth(<AddSubject />);

    await waitFor(() => {
      expect(container.querySelector('select[name="department_id"]')).toBeTruthy();
    });

    fireEvent.change(container.querySelector('select[name="department_id"]'), {
      target: { name: "department_id", value: "dept-1" },
    });
    await waitFor(() => {
      expect(container.querySelector('select[name="course_id"]').value).toBe("course-1");
    });

    fireEvent.change(container.querySelector('input[name="name"]'), {
      target: { name: "name", value: "AI Systems" },
    });
    fireEvent.change(container.querySelector('[name="semester"]'), {
      target: { name: "semester", value: "4" },
    });
    fireEvent.change(container.querySelector('[name="credits"]'), {
      target: { name: "credits", value: "4" },
    });
    fireEvent.change(container.querySelector('input[name="code"]'), {
      target: { name: "code", value: "CS401" },
    });
    fireEvent.change(container.querySelector('select[name="subjectType"]'), {
      target: { name: "subjectType", value: "COMPOSITE" },
    });

    // Enable custom mark components
    const toggle = container.querySelector("#toggle-custom-mark-components");
    expect(toggle).toBeTruthy();
    fireEvent.click(toggle);

    // Starter COMPOSITE components are 30 (Int) + 20 (Int) + 50 (Ext) = 100
    expect(screen.getByText(/Internal Max: 50/i)).toBeTruthy();
    expect(screen.getByText(/External Max: 50/i)).toBeTruthy();
    expect(screen.getByText(/Total Max: 100/i)).toBeTruthy();

    // Add a 4th component (Assignment, 10 marks Internal)
    fireEvent.click(screen.getByRole("button", { name: /Add Mark Field/i }));
    const row3 = container.querySelector('[data-testid="mark-component-row-3"]');
    const row3Text = row3.querySelector('input[type="text"]');
    const row3Nums = row3.querySelectorAll('input[type="number"]');
    fireEvent.change(row3Text, { target: { value: "Assignment" } });
    fireEvent.change(row3Nums[0], { target: { value: "10" } });

    expect(screen.getByText(/Internal Max: 60/i)).toBeTruthy();
    expect(screen.getByText(/Total Max: 110/i)).toBeTruthy();

    fireEvent.change(container.querySelector('input[name="passMarks"]'), {
      target: { name: "passMarks", value: "45" },
    });

    fireEvent.submit(container.querySelector("form"));

    await waitFor(() => {
      expect(mockApiPost).toHaveBeenCalledWith(
        "/subjects",
        expect.objectContaining({
          subjectType: "COMPOSITE",
          internalMaxMarks: 60,
          externalMaxMarks: 50,
          passMarks: 45,
          markComponents: expect.arrayContaining([
            expect.objectContaining({ label: "Assignment", bucket: "INTERNAL", maxMarks: 10 }),
          ]),
        }),
      );
    });
  });

  it("EditSubject & ViewSubject load and display existing markComponents cleanly", async () => {
    mockApiGet.mockImplementation((url) => {
      if (url.includes("/subjects/sub-c2")) {
        return Promise.resolve({
          data: {
            _id: "sub-c2",
            name: "Cloud Native",
            code: "CS402",
            course_id: { _id: "course-1", name: "BSc CS", semester: 4 },
            department_id: "dept-1",
            teacher_id: { _id: "teacher-1", name: "Prof. Rao" },
            semester: 4,
            credits: 4,
            subjectType: "COMPOSITE",
            internalMaxMarks: 40,
            externalMaxMarks: 60,
            passMarks: 40,
            markComponents: [
              { key: "ut1", label: "Unit Test 1", bucket: "INTERNAL", maxMarks: 20, passMarks: 8 },
              { key: "viva", label: "Viva", bucket: "INTERNAL", maxMarks: 20, passMarks: null },
              { key: "endsem", label: "End Sem", bucket: "EXTERNAL", maxMarks: 60, passMarks: null },
            ],
          },
        });
      }
      if (url.includes("/courses")) {
        return Promise.resolve({ data: [{ _id: "course-1", name: "BSc CS", durationSemesters: 6 }] });
      }
      if (url.includes("/teachers")) {
        return Promise.resolve({ data: { teachers: [{ _id: "teacher-1", name: "Prof. Rao", designation: "Prof" }] } });
      }
      return Promise.resolve({ data: [] });
    });
    mockApiPut.mockResolvedValueOnce({ data: { _id: "sub-c2" } });

    const { container } = renderWithAuth(
      <Routes>
        <Route path="/subjects/edit/:id" element={<EditSubject />} />
      </Routes>,
      adminAuth,
      "/subjects/edit/sub-c2",
    );

    await waitFor(() => {
      expect(container.querySelector("#toggle-custom-mark-components")?.checked).toBe(true);
    });
    expect(screen.getByText(/Total Max: 100/i)).toBeTruthy();

    fireEvent.submit(container.querySelector("form"));

    await waitFor(() => {
      expect(mockApiPut).toHaveBeenCalledWith(
        "/subjects/sub-c2",
        expect.objectContaining({
          subjectType: "COMPOSITE",
          internalMaxMarks: 40,
          externalMaxMarks: 60,
          markComponents: expect.arrayContaining([
            expect.objectContaining({ key: "ut1", label: "Unit Test 1", maxMarks: 20, passMarks: 8 }),
          ]),
        }),
      );
    });

    // Also verify ViewSubject renders Custom Mark Components table
    renderWithAuth(
      <Routes>
        <Route path="/subjects/view/:id" element={<ViewSubject />} />
      </Routes>,
      adminAuth,
      "/subjects/view/sub-c2",
    );

    await waitFor(() => {
      expect(screen.getByText("Custom Mark Components")).toBeTruthy();
    });
    expect(screen.getByText("Unit Test 1")).toBeTruthy();
    expect(screen.getByText("Viva")).toBeTruthy();
    expect(screen.getByText("End Sem")).toBeTruthy();
  });

  it("MarksEntry renders dynamic component columns and submits componentMarks payload", async () => {
    mockGetExams.mockResolvedValueOnce([
      {
        _id: "exam-1",
        name: "Sem 4 Exam",
        academicYear: "2026-27",
        status: "PUBLISHED",
        semester: 4,
        course_id: { _id: "course-1", name: "BSc CS" },
        subjects: [
          {
            subject: { _id: "sub-c2", name: "Cloud Native" },
            subjectType: "COMPOSITE",
          },
        ],
      },
    ]);

    mockGetStudentRoster.mockResolvedValue({
      data: {
        examId: "exam-1",
        subjectId: "sub-c2",
        subjectType: "COMPOSITE",
        internalMaxMarks: 40,
        externalMaxMarks: 60,
        markComponents: [
          { key: "ut1", label: "Unit Test 1", bucket: "INTERNAL", maxMarks: 20, passMarks: 8 },
          { key: "viva", label: "Lab Viva", bucket: "INTERNAL", maxMarks: 20, passMarks: null },
          { key: "endsem", label: "End Sem", bucket: "EXTERNAL", maxMarks: 60, passMarks: null },
        ],
        totalStudents: 1,
        markedCount: 0,
        roster: [
          {
            studentId: "stu-1",
            fullName: "Riya Sharma",
            enrollmentNumber: "ENR001",
            marks: null,
            calculation: { totalMarks: null, status: "INCOMPLETE" },
          },
        ],
      },
    });
    mockSaveMarks.mockResolvedValueOnce({ data: { success: true } });

    const { container } = renderWithAuth(<MarksEntry />, teacherAuth);

    await waitFor(() => {
      expect(mockGetExams).toHaveBeenCalled();
    });

    fireEvent.change(container.querySelector("#marks-exam-select"), {
      target: { value: "exam-1" },
    });
    fireEvent.change(container.querySelector("#marks-subject-select"), {
      target: { value: "sub-c2" },
    });

    await waitFor(() => {
      expect(screen.getByText("Unit Test 1")).toBeTruthy();
      expect(screen.getByText("Lab Viva")).toBeTruthy();
      expect(screen.getByText("End Sem")).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText("Unit Test 1 for Riya Sharma"), {
      target: { value: "16" },
    });
    fireEvent.change(screen.getByLabelText("Lab Viva for Riya Sharma"), {
      target: { value: "18" },
    });
    fireEvent.change(screen.getByLabelText("End Sem for Riya Sharma"), {
      target: { value: "52" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Save Marks/i }));

    await waitFor(() => {
      expect(mockSaveMarks).toHaveBeenCalledWith({
        examId: "exam-1",
        subjectId: "sub-c2",
        marks: [
          {
            studentId: "stu-1",
            componentMarks: [
              { key: "ut1", marks: 16 },
              { key: "viva", marks: 18 },
              { key: "endsem", marks: 52 },
            ],
          },
        ],
      });
    });
  });
});
