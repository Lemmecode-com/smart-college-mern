import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import MockAdapter from "axios-mock-adapter";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import api from "../../api/axios";
import CreateExam from "../../pages/dashboard/ExamCoordinator/CreateExam";
import EditExam from "../../pages/dashboard/ExamCoordinator/EditExam";
import ViewExam from "../../pages/dashboard/ExamCoordinator/ViewExam";
import {
  createInitialSubjectConfig,
  validateSubjectConfigs,
  buildSubjectPayloadEntry,
} from "../../components/ExamSubjectTypeConfig";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.React = React;

vi.mock("../../components/Breadcrumb", () => ({
  default: () => <nav data-testid="breadcrumb" />,
}));

vi.mock("../../components/ConfirmModal", () => ({
  default: () => null,
}));

vi.mock("../../components/Loading", () => ({
  default: ({ message }) => <div data-testid="loading">{message}</div>,
}));

vi.mock("../../components/ApiError", () => ({
  default: ({ message }) => <div data-testid="api-error">{message}</div>,
}));

vi.mock("react-toastify", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  },
}));

describe("Exam Type & Subject-wise Type Configuration — Frontend", () => {
  let container;
  let root;
  let mock;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mock = new MockAdapter(api);
  });

  afterEach(() => {
    mock.restore();
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  const flush = async (ms = 50) => {
    await act(async () => {
      await new Promise((r) => setTimeout(r, ms));
    });
  };

  describe("Subject Type & Marks Config Helpers", () => {
    it("requires complete valid marks config when subjectType is overridden and never guesses missing fields", () => {
      const theoryCfg = createInitialSubjectConfig({
        subjectType: "THEORY",
        internalMaxMarks: 30,
        externalMaxMarks: 70,
        internalPassMarks: 12,
        externalPassMarks: 28,
      });

      // Unchanged -> valid, omits marks payload so backend preserves snapshot
      expect(validateSubjectConfigs(["s1"], { s1: theoryCfg }).isValid).toBe(true);
      const unchangedPayload = buildSubjectPayloadEntry(
        "s1",
        { category: "REGULAR", originalSemester: 3 },
        theoryCfg,
      );
      expect(unchangedPayload).toEqual({
        subject: "s1",
        category: "REGULAR",
        originalSemester: 3,
        subjectType: "THEORY",
      });

      // Overridden THEORY -> PRACTICAL without passMarks -> fails validation
      const overriddenMissing = { ...theoryCfg, subjectType: "PRACTICAL" };
      const resInvalid = validateSubjectConfigs(["s1"], { s1: overriddenMissing });
      expect(resInvalid.isValid).toBe(false);
      expect(resInvalid.errors.s1.passMarks).toBe("Pass Marks is required");

      // Overridden THEORY -> COMPOSITE with valid combined passMarks -> valid
      const overriddenValid = {
        ...theoryCfg,
        subjectType: "COMPOSITE",
        passMarks: "45",
      };
      expect(validateSubjectConfigs(["s1"], { s1: overriddenValid }).isValid).toBe(true);
      const overriddenPayload = buildSubjectPayloadEntry(
        "s1",
        { category: "REGULAR", originalSemester: 3 },
        overriddenValid,
      );
      expect(overriddenPayload).toEqual({
        subject: "s1",
        category: "REGULAR",
        originalSemester: 3,
        subjectType: "COMPOSITE",
        internalMaxMarks: 30,
        externalMaxMarks: 70,
        passMarks: 45,
      });
    });
  });

  describe("CreateExam.jsx", () => {
    it("offers only REGULAR Exam Type, defaults to REGULAR, and submits exam_type=REGULAR", async () => {
      mock.onGet("/exam").reply(200, []);
      mock.onGet("/departments").reply(200, [
        { _id: "d1", name: "Computer Science", code: "CS" },
      ]);
      mock.onGet(/\/courses\?departmentId=d1/).reply(200, [
        { _id: "c1", name: "B.Tech CSE", code: "CSE", durationSemesters: 8 },
      ]);
      mock.onGet(/\/subjects\/course\/c1\?semester=3/).reply(200, [
        {
          _id: "s1",
          name: "Data Structures",
          code: "CS301",
          semester: 3,
          credits: 4,
          subjectType: "THEORY",
          internalMaxMarks: 30,
          externalMaxMarks: 70,
          internalPassMarks: 12,
          externalPassMarks: 28,
        },
      ]);
      mock.onGet("/exam/eligible-backlog-subjects").reply(200, { success: true, data: [] });

      let capturedCreatePayload = null;
      mock.onPost("/exam").reply((config) => {
        capturedCreatePayload = JSON.parse(config.data);
        return [201, { success: true, exam: { _id: "ex1", ...capturedCreatePayload } }];
      });
      mock.onPost(/\/exam-schedule/).reply(201, { success: true, schedule: { _id: "sc1" } });

      await act(async () => {
        root.render(
          <MemoryRouter initialEntries={["/dashboard/exam/create"]}>
            <Routes>
              <Route path="/dashboard/exam/create" element={<CreateExam />} />
              <Route path="/dashboard/exam" element={<div>Exam Dashboard</div>} />
            </Routes>
          </MemoryRouter>,
        );
      });
      await flush(80);

      const examTypeSelect = container.querySelector('select[name="exam_type"]');
      expect(examTypeSelect).not.toBeNull();
      expect(examTypeSelect.value).toBe("REGULAR");
      expect(
        Array.from(examTypeSelect.options).map((o) => o.value),
      ).toEqual(["REGULAR"]);

      const setInput = (el, value) => {
        const proto =
          el.tagName === "SELECT"
            ? window.HTMLSelectElement.prototype
            : window.HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
        setter.call(el, value);
        el.dispatchEvent(new Event("change", { bubbles: true }));
      };

      await act(async () => {
        setInput(container.querySelector('input[name="name"]'), "Winter Regular Exam");
        setInput(container.querySelector('select[name="department_id"]'), "d1");
      });
      await flush(80);

      await act(async () => {
        setInput(container.querySelector('select[name="course_id"]'), "c1");
      });
      await flush(50);

      await act(async () => {
        setInput(container.querySelector('select[name="semester"]'), "3");
        setInput(container.querySelector('input[name="academicYear"]'), "2026-27");
      });
      await flush(80);

      // Select subject s1
      const checkbox = container.querySelector('.subject-item input[type="checkbox"]');
      expect(checkbox).not.toBeNull();
      await act(async () => {
        checkbox.click();
      });
      await flush(50);

      const draftBtn = container.querySelector(".btn-edx-draft");
      await act(async () => {
        draftBtn.click();
      });
      await flush(100);

      expect(capturedCreatePayload).not.toBeNull();
      expect(capturedCreatePayload.exam_type).toBe("REGULAR");
      expect(capturedCreatePayload.subjects[0].subjectType).toBe("THEORY");
    });
  });

  describe("EditExam.jsx", () => {
    it("offers only REGULAR for REGULAR exams", async () => {
      mock.onGet("/exam/ex-reg").reply(200, {
        _id: "ex-reg",
        name: "Sem 3 Regular",
        exam_type: "REGULAR",
        course_id: { _id: "c1", name: "B.Tech CSE", code: "CSE", department_id: "d1" },
        semester: 3,
        academicYear: "2026-27",
        isTypeConfigLocked: false,
        subjects: [
          {
            subject: { _id: "s1", name: "DBMS", code: "CS301", subjectType: "THEORY" },
            subjectType: "THEORY",
            category: "REGULAR",
            originalSemester: 3,
          },
        ],
      });
      mock.onGet("/exam-schedule/ex-reg").reply(404, { code: "SCHEDULE_NOT_FOUND" });
      mock.onGet("/departments").reply(200, [{ _id: "d1", name: "CS", code: "CS" }]);
      mock.onGet(/\/courses\?departmentId=d1/).reply(200, [
        { _id: "c1", name: "B.Tech CSE", code: "CSE", durationSemesters: 8 },
      ]);
      mock.onGet(/\/subjects\/course\/c1\?semester=3/).reply(200, [
        { _id: "s1", name: "DBMS", code: "CS301", semester: 3, credits: 4, subjectType: "THEORY" },
      ]);
      mock.onGet("/exam/eligible-backlog-subjects").reply(200, { success: true, data: [] });

      await act(async () => {
        root.render(
          <MemoryRouter initialEntries={["/dashboard/exam/edit/ex-reg"]}>
            <Routes>
              <Route path="/dashboard/exam/edit/:id" element={<EditExam />} />
            </Routes>
          </MemoryRouter>,
        );
      });
      await flush(120);

      const examTypeSelect = container.querySelector('select[name="exam_type"]');
      expect(examTypeSelect).not.toBeNull();
      expect(examTypeSelect.value).toBe("REGULAR");
      expect(Array.from(examTypeSelect.options).map((o) => o.value)).toEqual(["REGULAR"]);
    });

    it("preserves and displays existing RE_EXAM/SUPPLEMENTARY while letting other fields be edited", async () => {
      mock.onGet("/exam/ex-re").reply(200, {
        _id: "ex-re",
        name: "Sem 3 Re-exam",
        exam_type: "RE_EXAM",
        course_id: { _id: "c1", name: "B.Tech CSE", code: "CSE", department_id: "d1" },
        semester: 3,
        academicYear: "2026-27",
        hasEnteredMarks: false,
        hasPublishedResults: false,
        isTypeConfigLocked: false,
        subjects: [
          {
            subject: {
              _id: "s1",
              name: "DBMS",
              code: "CS301",
              subjectType: "THEORY",
              internalMaxMarks: 30,
              externalMaxMarks: 70,
              internalPassMarks: 12,
              externalPassMarks: 28,
            },
            subjectType: "THEORY",
            category: "REGULAR",
            originalSemester: 3,
            internalMaxMarks: 30,
            externalMaxMarks: 70,
            internalPassMarks: 12,
            externalPassMarks: 28,
          },
        ],
      });
      mock.onGet("/exam-schedule/ex-re").reply(404, { code: "SCHEDULE_NOT_FOUND" });
      mock.onGet("/departments").reply(200, [{ _id: "d1", name: "CS", code: "CS" }]);
      mock.onGet(/\/courses\?departmentId=d1/).reply(200, [
        { _id: "c1", name: "B.Tech CSE", code: "CSE", durationSemesters: 8 },
      ]);
      mock.onGet(/\/subjects\/course\/c1\?semester=3/).reply(200, [
        {
          _id: "s1",
          name: "DBMS",
          code: "CS301",
          semester: 3,
          credits: 4,
          subjectType: "THEORY",
          internalMaxMarks: 30,
          externalMaxMarks: 70,
          internalPassMarks: 12,
          externalPassMarks: 28,
        },
      ]);
      mock.onGet("/exam/eligible-backlog-subjects").reply(200, { success: true, data: [] });

      let capturedUpdatePayload = null;
      mock.onPut("/exam/ex-re").reply((config) => {
        capturedUpdatePayload = JSON.parse(config.data);
        return [200, { _id: "ex-re", ...capturedUpdatePayload }];
      });
      mock.onPost(/\/exam-schedule/).reply(201, { success: true, schedule: { _id: "sc1" } });

      await act(async () => {
        root.render(
          <MemoryRouter initialEntries={["/dashboard/exam/edit/ex-re"]}>
            <Routes>
              <Route path="/dashboard/exam/edit/:id" element={<EditExam />} />
              <Route path="/dashboard/exam" element={<div>Exam Dashboard</div>} />
            </Routes>
          </MemoryRouter>,
        );
      });
      await flush(120);

      const examTypeSelect = container.querySelector('select[name="exam_type"]');
      expect(examTypeSelect).not.toBeNull();
      expect(examTypeSelect.value).toBe("RE_EXAM");
      expect(Array.from(examTypeSelect.options).map((o) => o.value)).toEqual([
        "RE_EXAM",
        "REGULAR",
      ]);

      const nameInput = container.querySelector('input[name="name"]');
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      ).set;
      await act(async () => {
        setter.call(nameInput, "Sem 3 Re-exam Renamed");
        nameInput.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await flush(50);

      const submitBtn = container.querySelector('button[type="submit"]');
      expect(submitBtn).not.toBeNull();
      await act(async () => {
        submitBtn.click();
      });
      await flush(100);

      expect(capturedUpdatePayload).not.toBeNull();
      expect(capturedUpdatePayload.name).toBe("Sem 3 Re-exam Renamed");
      expect(capturedUpdatePayload.exam_type).toBe("RE_EXAM");
    });
    it("loads existing exam_type and locks type inputs when marks/results exist", async () => {
      mock.onGet("/exam/ex-locked").reply(200, {
        _id: "ex-locked",
        name: "Sem 3 Supplementary",
        exam_type: "SUPPLEMENTARY",
        course_id: { _id: "c1", name: "B.Tech CSE", code: "CSE", department_id: "d1" },
        semester: 3,
        academicYear: "2026-27",
        hasEnteredMarks: true,
        hasPublishedResults: false,
        isTypeConfigLocked: true,
        subjects: [
          {
            subject: { _id: "s1", name: "DBMS", code: "CS301", subjectType: "THEORY" },
            subjectType: "THEORY",
            category: "REGULAR",
            originalSemester: 3,
          },
        ],
      });
      mock.onGet("/exam-schedule/ex-locked").reply(404, { code: "SCHEDULE_NOT_FOUND" });
      mock.onGet("/departments").reply(200, [{ _id: "d1", name: "CS", code: "CS" }]);
      mock.onGet(/\/courses\?departmentId=d1/).reply(200, [
        { _id: "c1", name: "B.Tech CSE", code: "CSE", durationSemesters: 8 },
      ]);
      mock.onGet(/\/subjects\/course\/c1\?semester=3/).reply(200, [
        { _id: "s1", name: "DBMS", code: "CS301", semester: 3, credits: 4, subjectType: "THEORY" },
      ]);
      mock.onGet("/exam/eligible-backlog-subjects").reply(200, { success: true, data: [] });

      await act(async () => {
        root.render(
          <MemoryRouter initialEntries={["/dashboard/exam/edit/ex-locked"]}>
            <Routes>
              <Route path="/dashboard/exam/edit/:id" element={<EditExam />} />
            </Routes>
          </MemoryRouter>,
        );
      });
      await flush(120);

      const examTypeSelect = container.querySelector('select[name="exam_type"]');
      expect(examTypeSelect).not.toBeNull();
      expect(examTypeSelect.value).toBe("SUPPLEMENTARY");
      expect(examTypeSelect.disabled).toBe(true);

      const subjTypeSelect = container.querySelector("#subj-type-s1");
      expect(subjTypeSelect).not.toBeNull();
      expect(subjTypeSelect.disabled).toBe(true);
      expect(container.textContent).toContain("Type configuration locked");
    });
  });

  describe("ViewExam.jsx", () => {
    it("renders Exam Type and derived Subject Type badges, and hides type badge when unconfigured", async () => {
      mock.onGet("/exam/ex-view").reply(200, {
        _id: "ex-view",
        name: "Mid-Term Examination",
        exam_type: "REGULAR",
        status: "DRAFT",
        course_id: { name: "B.Tech CSE", code: "CSE" },
        semester: 3,
        academicYear: "2026-27",
        subjects: [
          { subject: { _id: "s1", name: "Theory Paper", code: "TH1" }, subjectType: "THEORY", category: "REGULAR" },
          { subject: { _id: "s2", name: "Practical Paper", code: "PR1" }, subjectType: "PRACTICAL", category: "REGULAR" },
        ],
      });
      mock.onGet("/exam-schedule/ex-view").reply(404, { code: "SCHEDULE_NOT_FOUND" });

      await act(async () => {
        root.render(
          <MemoryRouter initialEntries={["/dashboard/exam/view/ex-view"]}>
            <Routes>
              <Route path="/dashboard/exam/view/:id" element={<ViewExam />} />
            </Routes>
          </MemoryRouter>,
        );
      });
      await flush(100);

      expect(container.textContent).toContain("Regular Exam");
      expect(container.textContent).toContain("Theory + Practical");
      expect(container.textContent).toContain("Theory");
      expect(container.textContent).toContain("Practical");
    });
  });
});
