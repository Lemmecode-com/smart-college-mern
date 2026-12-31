import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import MockAdapter from "axios-mock-adapter";
import api from "../../api/axios";
import AddCourse from "../../pages/dashboard/College-Admin/AddCourse";
import { AuthContext } from "../../auth/AuthContext";
import { showSuccess } from "../../utils/toast";

vi.mock("../../utils/toast", () => ({
  showSuccess: vi.fn(),
}));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.React = React;

const mockNavigate = vi.fn();
vi.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
  Navigate: ({ to }) => <div data-testid="navigate-redirect" data-to={to} />,
}));

vi.mock("../../components/Breadcrumb", () => ({
  default: () => <nav data-testid="breadcrumb" />,
}));

vi.mock("../../components/PageHeader", () => ({
  default: ({ title, subtitle, actions }) => (
    <header data-testid="page-header">
      <h1>{title}</h1>
      <p>{subtitle}</p>
      {actions}
    </header>
  ),
}));

vi.mock("../../components/Loading", () => ({
  default: ({ text }) => <div data-testid="loading">{text || "Loading"}</div>,
}));

vi.mock("../../components/ApiError", () => ({
  default: ({ title, message }) => (
    <div data-testid="api-error">
      <span>{title}</span>
      <span>{message}</span>
    </div>
  ),
}));

const flushPromises = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("AddCourse — Department Intake Quota Display & Client Validation (#595)", () => {
  let container;
  let root;
  let mock;

  const adminUser = {
    id: "admin-1",
    name: "College Admin",
    role: "COLLEGE_ADMIN",
    college_id: "col-1",
  };

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mock = new MockAdapter(api);

    mock.onGet("/departments").reply(200, {
      success: true,
      data: {
        departments: [
          {
            _id: "dept-cs",
            name: "Computer Science",
            code: "CS",
            sanctionedStudentIntake: 120,
            allocatedCourseCapacity: 90,
            remainingIntake: 30,
          },
        ],
      },
    });
  });

  afterEach(async () => {
    mock.restore();
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.clearAllMocks();
  });

  const renderPage = async () => {
    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: adminUser, isAuthenticated: true }}>
          <AddCourse />
        </AuthContext.Provider>
      );
      await flushPromises();
    });
  };

  const setInput = async (selector, value) => {
    const el = container.querySelector(selector);
    await act(async () => {
      const proto = Object.getPrototypeOf(el);
      const valueSetter = Object.getOwnPropertyDescriptor(proto, "value").set;
      valueSetter.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };

  const selectDepartment = async (labelSubstring) => {
    const trigger = container.querySelector('button[aria-label="Select Department"]');
    expect(trigger).not.toBeNull();
    await act(async () => {
      trigger.click();
      await flushPromises();
    });
    const dropdown = document.body.querySelector('[data-searchable-dropdown="true"]');
    expect(dropdown).not.toBeNull();
    const optionBtn = Array.from(dropdown.querySelectorAll("button")).find((btn) =>
      btn.textContent.includes(labelSubstring)
    );
    expect(optionBtn).toBeDefined();
    await act(async () => {
      optionBtn.click();
      await flushPromises();
    });
  };

  it("displays remaining department intake quota and blocks exceeding it before POST /courses", async () => {
    await renderPage();

    await selectDepartment("Computer Science (CS)");

    expect(container.textContent).toContain("Dept Quota: 90 / 120 allocated");
    expect(container.textContent).toContain("30 remaining");

    await setInput('input[name="name"]', "B.Tech AI");
    await setInput('input[name="durationSemesters"]', "8");
    await setInput('input[name="credits"]', "160");
    await setInput('input[name="maxStudents"]', "45");

    const postSpy = vi.fn();
    mock.onPost("/courses").reply((config) => {
      postSpy(config);
      return [201, { success: true }];
    });

    const form = container.querySelector("form");
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await flushPromises();
    });

    expect(postSpy).not.toHaveBeenCalled();
    expect(container.textContent).toContain(
      'Course capacity (45) exceeds "Computer Science" remaining department intake (30 of 120 seats available).'
    );
  });

  it("submits POST /courses when capacity fits within remaining department intake", async () => {
    await renderPage();

    await selectDepartment("Computer Science (CS)");
    await setInput('input[name="name"]', "M.Tech AI");
    await setInput('input[name="durationSemesters"]', "4");
    await setInput('input[name="credits"]', "80");
    await setInput('input[name="maxStudents"]', "30");

    let postedPayload = null;
    mock.onPost("/courses").reply((config) => {
      postedPayload = JSON.parse(config.data);
      return [201, { success: true, data: { course: { _id: "c-new" } } }];
    });

    const form = container.querySelector("form");
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await flushPromises();
    });

    expect(postedPayload).not.toBeNull();
    expect(postedPayload.maxStudents).toBe(30);
    expect(showSuccess).toHaveBeenCalledTimes(1);
    expect(showSuccess).toHaveBeenCalledWith("Course created successfully!");
  });

  it("generates distinct auto codes for similar course names and supports Manual code entry", async () => {
    mock.onGet("/departments").reply(200, {
      success: true,
      data: {
        departments: [
          {
            _id: "dept-sci",
            name: "Science",
            code: "SCI",
            sanctionedStudentIntake: 120,
            allocatedCourseCapacity: 0,
            remainingIntake: 120,
          },
        ],
      },
    });

    await renderPage();

    await selectDepartment("Science (SCI)");
    await setInput('input[name="name"]', "Bachelor of Science (Biology)");
    expect(container.querySelector('input[name="code"]').value).toBe("SCI-BSBIO");

    await setInput('input[name="name"]', "Bachelor of Science (Chemistry)");
    expect(container.querySelector('input[name="code"]').value).toBe("SCI-BSCHE");

    // Switch to Manual mode and type a custom code
    const toggleBtn = container.querySelector('button[aria-label="Switch to manual course code"]');
    expect(toggleBtn).toBeTruthy();
    await act(async () => {
      toggleBtn.click();
    });

    const codeInput = container.querySelector('input[name="code"]');
    expect(codeInput.readOnly).toBe(false);
    await setInput('input[name="code"]', "bsc-bio-1");
    expect(codeInput.value).toBe("BSC-BIO-1");

    // Editing course name in Manual mode must preserve manual code
    await setInput('input[name="name"]', "Bachelor of Science (Botany)");
    expect(container.querySelector('input[name="code"]').value).toBe("BSC-BIO-1");

    await setInput('input[name="durationSemesters"]', "6");
    await setInput('input[name="credits"]', "120");
    await setInput('input[name="maxStudents"]', "30");

    let postedPayload = null;
    mock.onPost("/courses").reply((config) => {
      postedPayload = JSON.parse(config.data);
      return [201, { success: true, data: { course: { _id: "c-man" } } }];
    });

    const form = container.querySelector("form");
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await flushPromises();
    });

    expect(postedPayload?.code).toBe("BSC-BIO-1");
  });

  it("disables Program Level until a department is selected, auto-selects single offered level, and disables unoffered levels", async () => {
    mock.onGet("/departments").reply(200, {
      success: true,
      data: {
        departments: [
          {
            _id: "dept-pg-only",
            name: "Data Science",
            code: "DS",
            programsOffered: ["PG"],
            sanctionedStudentIntake: 60,
            allocatedCourseCapacity: 0,
            remainingIntake: 60,
          },
          {
            _id: "dept-multi",
            name: "Management",
            code: "MGT",
            programsOffered: ["PG", "PhD"],
            sanctionedStudentIntake: 60,
            allocatedCourseCapacity: 0,
            remainingIntake: 60,
          },
        ],
      },
    });

    await renderPage();

    const levelSelect = container.querySelector('select[name="programLevel"]');
    expect(levelSelect.disabled).toBe(true);
    expect(container.textContent).toContain("Select a department first to see offered program levels.");

    // Verify SearchableSelect bounds menu height and filters departments via search
    const deptTrigger = container.querySelector('button[aria-label="Select Department"]');
    await act(async () => {
      deptTrigger.click();
      await flushPromises();
    });
    const dropdown = document.body.querySelector('[data-searchable-dropdown="true"]');
    expect(dropdown).not.toBeNull();
    expect(parseInt(dropdown.style.maxHeight, 10)).toBeLessThanOrEqual(320);

    const searchInput = dropdown.querySelector('input[aria-label="Select Department search"]');
    await act(async () => {
      const proto = Object.getPrototypeOf(searchInput);
      const valueSetter = Object.getOwnPropertyDescriptor(proto, "value").set;
      valueSetter.call(searchInput, "DS");
      searchInput.dispatchEvent(new Event("input", { bubbles: true }));
      searchInput.dispatchEvent(new Event("change", { bubbles: true }));
      await flushPromises();
    });
    expect(dropdown.textContent).toContain("Data Science (DS)");
    expect(dropdown.textContent).not.toContain("Management (MGT)");

    const dsOption = Array.from(dropdown.querySelectorAll("button")).find((btn) =>
      btn.textContent.includes("Data Science (DS)")
    );
    await act(async () => {
      dsOption.click();
      await flushPromises();
    });

    // Single offered level ("PG") should auto-select and disable UG/DIPLOMA/PHD
    expect(levelSelect.disabled).toBe(false);
    expect(levelSelect.value).toBe("PG");
    expect(container.textContent).toContain("Offered by Data Science: PG");

    const ugOpt = Array.from(levelSelect.options).find((opt) => opt.value === "UG");
    expect(ugOpt.disabled).toBe(true);
    expect(ugOpt.textContent).toContain("Not offered");

    // Multi offered levels ("PG", "PHD") keeps PG when already valid, and disables UG/DIPLOMA
    await selectDepartment("Management (MGT)");
    expect(container.textContent).toContain("Offered by Management: PG, PHD");
    const diplomaOpt = Array.from(levelSelect.options).find((opt) => opt.value === "DIPLOMA");
    expect(diplomaOpt.disabled).toBe(true);
  });
});
