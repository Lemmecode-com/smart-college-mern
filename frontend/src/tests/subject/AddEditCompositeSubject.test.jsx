import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AuthContext } from "../../auth/AuthContext";
import AddSubject from "../../pages/dashboard/College-Admin/AddSubject";
import EditSubject from "../../pages/dashboard/College-Admin/EditSubject";
import ViewSubject from "../../pages/dashboard/College-Admin/ViewSubject";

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

function renderWithAuth(ui, initialEntry = "/") {
  return render(
    <AuthContext.Provider value={adminAuth}>
      <MemoryRouter initialEntries={[initialEntry]}>{ui}</MemoryRouter>
    </AuthContext.Provider>
  );
}

describe("COMPOSITE (Both Theory & Practical) Subject UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("AddSubject shows Both (Theory & Practical), validates passMarks <= total, and submits COMPOSITE payload", async () => {
    mockApiGet.mockImplementation((url) => {
      if (url === "/departments") {
        return Promise.resolve({
          data: [{ _id: "dept-1", name: "Computer Science" }],
        });
      }
      if (url.includes("/courses")) {
        return Promise.resolve({
          data: [
            {
              _id: "course-1",
              name: "BSc CS",
              code: "BSC",
              status: "ACTIVE",
              durationSemesters: 6,
            },
          ],
        });
      }
      return Promise.resolve({ data: [] });
    });
    mockApiPost.mockResolvedValueOnce({ data: { subject: { _id: "sub-1" } } });

    const { container } = renderWithAuth(<AddSubject />);

    await waitFor(() => {
      expect(container.querySelector('select[name="department_id"]')).toBeTruthy();
    });

    fireEvent.change(container.querySelector('select[name="department_id"]'), {
      target: { name: "department_id", value: "dept-1" },
    });

    await waitFor(() => {
      expect(mockApiGet).toHaveBeenCalledWith("/courses/department/dept-1");
      expect(container.querySelector('select[name="course_id"]').value).toBe("course-1");
    });

    const subjectTypeSelect = container.querySelector('select[name="subjectType"]');
    expect(subjectTypeSelect).toBeTruthy();
    const compositeOption = Array.from(subjectTypeSelect.options).find(
      (opt) => opt.value === "COMPOSITE"
    );
    expect(compositeOption).toBeTruthy();
    expect(compositeOption.textContent).toBe("Both (Theory & Practical)");

    // Select COMPOSITE and verify the 3 expected fields render
    fireEvent.change(subjectTypeSelect, { target: { name: "subjectType", value: "COMPOSITE" } });

    expect(container.querySelector('input[name="internalMaxMarks"]')).toBeTruthy();
    expect(container.querySelector('input[name="externalMaxMarks"]')).toBeTruthy();
    expect(container.querySelector('input[name="passMarks"]')).toBeTruthy();
    expect(container.querySelector('input[name="internalPassMarks"]')).toBeNull();
    expect(container.querySelector('input[name="externalPassMarks"]')).toBeNull();

    // Fill basic subject fields
    fireEvent.change(container.querySelector('input[name="name"]'), {
      target: { name: "name", value: "Data Structures" },
    });
    fireEvent.change(container.querySelector('[name="semester"]'), {
      target: { name: "semester", value: "3" },
    });
    fireEvent.change(container.querySelector('[name="credits"]'), {
      target: { name: "credits", value: "4" },
    });
    fireEvent.change(container.querySelector('input[name="code"]'), {
      target: { name: "code", value: "CS201" },
    });

    // Invalid combined passMarks > internalMax + externalMax
    fireEvent.change(container.querySelector('input[name="internalMaxMarks"]'), {
      target: { name: "internalMaxMarks", value: "40" },
    });
    fireEvent.change(container.querySelector('input[name="externalMaxMarks"]'), {
      target: { name: "externalMaxMarks", value: "60" },
    });
    fireEvent.change(container.querySelector('input[name="passMarks"]'), {
      target: { name: "passMarks", value: "105" },
    });

    const form = container.querySelector("form");
    fireEvent.submit(form);

    await waitFor(() => {
      expect(screen.getByText(/Pass Marks cannot exceed total maximum marks/i)).toBeTruthy();
    });
    expect(mockApiPost).not.toHaveBeenCalled();

    // Fix passMarks and submit
    fireEvent.change(container.querySelector('input[name="passMarks"]'), {
      target: { name: "passMarks", value: "45" },
    });
    fireEvent.submit(form);

    await waitFor(() => {
      expect(mockApiPost).toHaveBeenCalledWith(
        "/subjects",
        expect.objectContaining({
          course_id: "course-1",
          name: "Data Structures",
          subjectType: "COMPOSITE",
          internalMaxMarks: 40,
          externalMaxMarks: 60,
          passMarks: 45,
        })
      );
    });
    const sentPayload = mockApiPost.mock.calls[0][1];
    expect(sentPayload.internalPassMarks).toBeUndefined();
    expect(sentPayload.externalPassMarks).toBeUndefined();
  });

  it("EditSubject loads COMPOSITE config, renders combined summary, and submits only COMPOSITE fields", async () => {
    mockApiGet.mockImplementation((url) => {
      if (url.includes("/subjects/sub-1")) {
        return Promise.resolve({
          data: {
            _id: "sub-1",
            name: "Operating Systems",
            code: "CS301",
            course_id: { _id: "course-1", name: "BSc CS", semester: 4 },
            teacher_id: { _id: "teacher-1", name: "Prof. Rao" },
            semester: 4,
            credits: 4,
            subjectType: "THEORY",
            internalMaxMarks: 30,
            externalMaxMarks: 70,
            internalPassMarks: 12,
            externalPassMarks: 28,
          },
        });
      }
      if (url.includes("/courses")) {
        return Promise.resolve({
          data: [{ _id: "course-1", name: "BSc CS", durationSemesters: 6 }],
        });
      }
      if (url.includes("/teachers")) {
        return Promise.resolve({
          data: { teachers: [{ _id: "teacher-1", name: "Prof. Rao" }] },
        });
      }
      return Promise.resolve({ data: [] });
    });
    mockApiPut.mockResolvedValueOnce({ data: { subject: { _id: "sub-1" } } });

    const { container } = renderWithAuth(
      <Routes>
        <Route path="/subjects/edit/:id" element={<EditSubject />} />
      </Routes>,
      "/subjects/edit/sub-1"
    );

    await waitFor(() => {
      expect(container.querySelector('select[name="subjectType"]')).toBeTruthy();
    });

    const typeSelect = container.querySelector('select[name="subjectType"]');
    fireEvent.change(typeSelect, { target: { name: "subjectType", value: "COMPOSITE" } });

    fireEvent.change(container.querySelector('input[name="internalMaxMarks"]'), {
      target: { name: "internalMaxMarks", value: "40" },
    });
    fireEvent.change(container.querySelector('input[name="externalMaxMarks"]'), {
      target: { name: "externalMaxMarks", value: "60" },
    });
    fireEvent.change(container.querySelector('input[name="passMarks"]'), {
      target: { name: "passMarks", value: "40" },
    });

    fireEvent.submit(container.querySelector("form"));

    await waitFor(() => {
      expect(mockApiPut).toHaveBeenCalledWith(
        "/subjects/sub-1",
        expect.objectContaining({
          subjectType: "COMPOSITE",
          internalMaxMarks: 40,
          externalMaxMarks: 60,
          passMarks: 40,
        })
      );
    });
    const sentPayload = mockApiPut.mock.calls[0][1];
    expect(sentPayload.internalPassMarks).toBeUndefined();
    expect(sentPayload.externalPassMarks).toBeUndefined();
  });

  it("ViewSubject displays Theory & Practical and combined pass marks for COMPOSITE", async () => {
    mockApiGet.mockResolvedValueOnce({
      data: {
        _id: "sub-2",
        name: "Database Systems",
        code: "CS302",
        semester: 4,
        credits: 4,
        course_id: { name: "BSc CS" },
        teacher_id: { name: "Prof. Rao" },
        subjectType: "COMPOSITE",
        internalMaxMarks: 40,
        externalMaxMarks: 60,
        passMarks: 45,
      },
    });

    renderWithAuth(
      <Routes>
        <Route path="/subjects/view/:id" element={<ViewSubject />} />
      </Routes>,
      "/subjects/view/sub-2"
    );

    await waitFor(() => {
      expect(screen.getByText("Theory & Practical")).toBeTruthy();
    });
    expect(screen.getByText("Pass Marks (Combined)")).toBeTruthy();
    expect(screen.getByText("40")).toBeTruthy();
    expect(screen.getByText("60")).toBeTruthy();
    expect(screen.getByText("45")).toBeTruthy();
  });
});
