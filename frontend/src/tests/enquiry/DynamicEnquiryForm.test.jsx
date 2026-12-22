import React, { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import DynamicEnquiryForm from "../../components/enquiry/DynamicEnquiryForm";

const ALL_FIELD_TYPES = [
  { fieldId: "f1", key: "fullName", type: "text", label: "Full Name", required: true, enabled: true, order: 0 },
  { fieldId: "f2", key: "age", type: "number", label: "Age", required: false, enabled: true, order: 1 },
  { fieldId: "f3", key: "email", type: "email", label: "Email Address", required: true, enabled: true, order: 2 },
  { fieldId: "f4", key: "phone", type: "phone", label: "Phone Number", required: false, enabled: true, order: 3 },
  { fieldId: "f5", key: "message", type: "textarea", label: "Message", required: false, enabled: true, order: 4 },
  {
    fieldId: "f6",
    key: "mode",
    type: "dropdown",
    label: "Study Mode",
    required: false,
    enabled: true,
    order: 5,
    options: [{ label: "Full Time", value: "full_time" }],
  },
  { fieldId: "f7", key: "dob", type: "date", label: "Date of Birth", required: false, enabled: true, order: 6 },
  { fieldId: "f8", key: "department", type: "department", label: "Department", required: false, enabled: true, order: 7 },
  { fieldId: "f9", key: "course", type: "course", label: "Course", required: false, enabled: true, order: 8 },
];

function Harness({ onSubmit, initialValues = {} }) {
  const [values, setValues] = useState(initialValues);
  return (
    <DynamicEnquiryForm
      title="Test Enquiry"
      fields={ALL_FIELD_TYPES}
      values={values}
      onChange={(k, v) => setValues((prev) => ({ ...prev, [k]: v }))}
      onSubmit={onSubmit}
      honeypotName="_hp_website"
      departments={[{ _id: "dept-1", name: "Computer Science" }]}
      loadCourses={vi.fn().mockResolvedValue([{ _id: "course-1", name: "BTech CS" }])}
    />
  );
}

describe("DynamicEnquiryForm (#615 Step 3)", () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("renders all 9 field types and hidden honeypot input", async () => {
    await act(async () => {
      root.render(<Harness onSubmit={vi.fn()} />);
    });

    expect(container.querySelector('input[name="fullName"][type="text"]')).toBeTruthy();
    expect(container.querySelector('input[name="age"][type="number"]')).toBeTruthy();
    expect(container.querySelector('input[name="email"][type="email"]')).toBeTruthy();
    expect(container.querySelector('input[name="phone"][type="tel"]')).toBeTruthy();
    expect(container.querySelector('textarea[name="message"]')).toBeTruthy();
    expect(container.querySelector('select[name="mode"]')).toBeTruthy();
    expect(container.querySelector('input[name="dob"][type="date"]')).toBeTruthy();
    expect(container.querySelector('select[name="department"]')).toBeTruthy();
    expect(container.querySelector('select[name="course"]')).toBeTruthy();

    const hp = container.querySelector('input[name="_hp_website"]');
    expect(hp).toBeTruthy();
    expect(hp.getAttribute("tabindex")).toBe("-1");
    expect(hp.getAttribute("aria-hidden")).toBe("true");
  });

  it("shows required field errors on submit when required fields are empty", async () => {
    const onSubmit = vi.fn();
    await act(async () => {
      root.render(<Harness onSubmit={onSubmit} />);
    });

    const form = container.querySelector("form");
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(onSubmit).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Full Name is required");
    expect(container.textContent).toContain("Email Address is required");
  });

  it("enforces backend-parity validation for minLength, min/max, email, phone, and future dateOfBirth", async () => {
    const onSubmit = vi.fn();
    const fieldsWithRules = [
      {
        fieldId: "f1",
        key: "fullName",
        type: "text",
        label: "Full Name",
        required: true,
        enabled: true,
        order: 0,
        validation: { minLength: 3, maxLength: 50 },
      },
      {
        fieldId: "f2",
        key: "age",
        type: "number",
        label: "Age",
        required: false,
        enabled: true,
        order: 1,
        validation: { min: 15, max: 60 },
      },
      {
        fieldId: "f3",
        key: "email",
        type: "email",
        label: "Email Address",
        required: true,
        enabled: true,
        order: 2,
      },
      {
        fieldId: "f4",
        key: "phone",
        type: "phone",
        label: "Phone Number",
        required: false,
        enabled: true,
        order: 3,
      },
      {
        fieldId: "f5",
        key: "dateOfBirth",
        type: "date",
        label: "Date of Birth",
        required: false,
        enabled: true,
        order: 4,
      },
    ];

    function RuleHarness() {
      const [values, setValues] = useState({
        fullName: "Al",
        age: "12",
        email: "bad@gmail..com",
        phone: "12345",
        dateOfBirth: "2999-01-01",
      });
      return (
        <DynamicEnquiryForm
          fields={fieldsWithRules}
          values={values}
          onChange={(k, v) => setValues((prev) => ({ ...prev, [k]: v }))}
          onSubmit={onSubmit}
        />
      );
    }

    await act(async () => {
      root.render(<RuleHarness />);
    });

    const form = container.querySelector("form");
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(onSubmit).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Must be at least 3 characters");
    expect(container.textContent).toContain("Value must be at least 15");
    expect(container.textContent).toContain("Please enter a valid email address");
    expect(container.textContent).toContain("Phone number must contain 7 to 15 digits");
    expect(container.textContent).toContain("Date of birth cannot be in the future");

    const fullNameInput = container.querySelector('input[name="fullName"]');
    expect(fullNameInput.getAttribute("aria-invalid")).toBe("true");
    expect(fullNameInput.getAttribute("aria-required")).toBe("true");
    expect(fullNameInput.getAttribute("aria-describedby")).toBe("enquiry-error-fullName");
    expect(document.activeElement).toBe(fullNameInput);
  });

  it("applies maxLength, textarea char counter, dateOfBirth min/max, tel inputMode, and non-empty onBlur validation", async () => {
    const dobFields = [
      { fieldId: "f1", key: "fullName", type: "text", label: "Full Name", required: true, enabled: true, order: 0 },
      { fieldId: "f2", key: "email", type: "email", label: "Email Address", required: true, enabled: true, order: 1 },
      { fieldId: "f3", key: "phone", type: "phone", label: "Phone", required: false, enabled: true, order: 2 },
      { fieldId: "f4", key: "dateOfBirth", type: "date", label: "DOB", required: false, enabled: true, order: 3 },
      {
        fieldId: "f5",
        key: "message",
        type: "textarea",
        label: "Message",
        required: false,
        enabled: true,
        order: 4,
        validation: { maxLength: 300 },
      },
    ];

    function BlurHarness() {
      const [values, setValues] = useState({ email: "bad-email", message: "Hello" });
      return (
        <DynamicEnquiryForm
          fields={dobFields}
          values={values}
          onChange={(k, v) => setValues((prev) => ({ ...prev, [k]: v }))}
          onSubmit={vi.fn()}
        />
      );
    }

    await act(async () => {
      root.render(<BlurHarness />);
    });

    const fullName = container.querySelector('input[name="fullName"]');
    const email = container.querySelector('input[name="email"]');
    const phone = container.querySelector('input[name="phone"]');
    const dob = container.querySelector('input[name="dateOfBirth"]');
    const msg = container.querySelector('textarea[name="message"]');

    expect(fullName.getAttribute("maxlength")).toBe("500");
    expect(email.getAttribute("maxlength")).toBe("254");
    expect(phone.getAttribute("inputmode")).toBe("tel");
    expect(phone.getAttribute("placeholder")).toBe("e.g. +91 98765 43210");
    expect(dob.getAttribute("min")).toBe("1900-01-01");
    expect(dob.getAttribute("max")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(msg.getAttribute("maxlength")).toBe("300");
    expect(container.querySelector('[data-testid="char-counter-message"]').textContent).toBe("5 / 300");

    // Non-empty blur on invalid email shows error immediately
    await act(async () => {
      email.focus();
      email.blur();
      email.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    expect(container.textContent).toContain("Please enter a valid email address");
  });

  it("shows empty courses state, load failure retry button, and focuses first server error field", async () => {
    const loadCourses = vi
      .fn()
      .mockRejectedValueOnce(new Error("Network error"))
      .mockResolvedValueOnce([]);

    function CourseHarness({ errors = {} }) {
      const [values, setValues] = useState({ departmentId: "dept-1", email: "" });
      return (
        <DynamicEnquiryForm
          fields={[
            { fieldId: "f1", key: "departmentId", type: "department", label: "Department", required: false, enabled: true, order: 0 },
            { fieldId: "f2", key: "courseId", type: "course", label: "Course", required: false, enabled: true, order: 1 },
            { fieldId: "f3", key: "email", type: "email", label: "Email", required: true, enabled: true, order: 2 },
          ]}
          departments={[{ _id: "dept-1", name: "Science" }]}
          loadCourses={loadCourses}
          values={values}
          errors={errors}
          onChange={(k, v) => setValues((prev) => ({ ...prev, [k]: v }))}
          onSubmit={vi.fn()}
        />
      );
    }

    await act(async () => {
      root.render(<CourseHarness />);
    });

    expect(container.textContent).toContain("Could not load courses");
    const retryBtn = container.querySelector('[data-testid="retry-courses-btn"]');
    expect(retryBtn).toBeTruthy();

    await act(async () => {
      retryBtn.click();
    });

    expect(loadCourses).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("No active courses available for this department");

    // External errors prop (server 422) focuses first matching field
    await act(async () => {
      root.render(<CourseHarness errors={{ email: "Invalid server email" }} />);
    });

    expect(document.activeElement).toBe(container.querySelector('input[name="email"]'));
  });

  it("loads courses automatically when course field is enabled without a department field", async () => {
    const loadCourses = vi.fn().mockResolvedValue([
      { _id: "course-all-1", name: "BTech CSE" },
      { _id: "course-all-2", name: "BSc Physics" },
    ]);

    function CourseOnlyHarness() {
      const [values, setValues] = useState({});
      return (
        <DynamicEnquiryForm
          fields={[
            { fieldId: "f1", key: "course", type: "course", label: "Course", required: false, enabled: true, order: 0 },
          ]}
          loadCourses={loadCourses}
          values={values}
          onChange={(k, v) => setValues((prev) => ({ ...prev, [k]: v }))}
          onSubmit={vi.fn()}
        />
      );
    }

    await act(async () => {
      root.render(<CourseOnlyHarness />);
    });

    expect(loadCourses).toHaveBeenCalledWith("");
    const courseSelect = container.querySelector('select[name="course"]');
    expect(courseSelect.disabled).toBe(false);
    expect(courseSelect.textContent).toContain("BTech CSE");
    expect(courseSelect.textContent).toContain("BSc Physics");
  });
});
