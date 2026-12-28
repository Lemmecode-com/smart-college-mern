import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import MockAdapter from "axios-mock-adapter";
import api from "../../api/axios";
import CreateTimetable from "../../pages/dashboard/HOD/Timetable/CreateTimetable";
import { AuthContext } from "../../auth/AuthContext";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.React = React;

const mockNavigate = vi.fn();
vi.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
}));

vi.mock("../../components/Breadcrumb", () => ({
  default: () => <nav data-testid="breadcrumb" />,
}));

vi.mock("../../components/Loading", () => ({
  default: () => <div data-testid="loading" />,
}));

vi.mock("../../components/ApiError", () => ({
  default: ({ message }) => <div data-testid="api-error">{message}</div>,
}));

vi.mock("../../utils/toast", () => ({
  showSuccess: vi.fn(),
  showError: vi.fn(),
}));

const flushPromises = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("HOD CreateTimetable — Optional Division", () => {
  let container;
  let root;
  let mock;

  const hodUser = {
    id: "hod-1",
    _id: "hod-1",
    role: "HOD",
    name: "Dr. Turing",
    college_id: "col-1",
  };

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mock = new MockAdapter(api);

    mock.onGet("/hod/profile").reply(200, { _id: "t-1", name: "Dr. Turing" });
    mock.onGet("/hod/department").reply(200, { _id: "dept-1", name: "Computer Science" });
    mock.onGet("/courses/department/dept-1").reply(200, [
      { _id: "course-1", name: "M.Tech AI", durationSemesters: 4 },
    ]);
  });

  afterEach(async () => {
    mock.restore();
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  const setControlValue = async (el, value) => {
    const proto =
      el.tagName === "SELECT"
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    await act(async () => {
      setter.call(el, value);
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };

  it("allows creating a timetable without a division (sends division: null)", async () => {
    let capturedPayload = null;
    mock.onPost("/timetable").reply((config) => {
      capturedPayload = JSON.parse(config.data);
      return [201, { timetable: { _id: "tt-1", ...capturedPayload } }];
    });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: hodUser }}>
          <CreateTimetable />
        </AuthContext.Provider>
      );
      await flushPromises();
    });

    const selects = container.querySelectorAll("select");
    expect(selects.length).toBe(3);

    await setControlValue(selects[0], "course-1");
    await setControlValue(selects[1], "1");
    await setControlValue(selects[2], "2026-2027");

    const divisionInput = container.querySelector('input[placeholder*="leave blank"]');
    expect(divisionInput).not.toBeNull();
    expect(divisionInput.required).toBe(false);

    const submitBtn = container.querySelector('button[type="submit"]');
    expect(submitBtn).not.toBeNull();
    expect(submitBtn.disabled).toBe(false);

    await act(async () => {
      submitBtn.closest("form").dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true })
      );
      await flushPromises();
    });

    expect(capturedPayload).toEqual({
      department_id: "dept-1",
      course_id: "course-1",
      semester: 1,
      academicYear: "2026-2027",
      division: null,
    });
  });

  it("still accepts and trims uppercase division when entered", async () => {
    let capturedPayload = null;
    mock.onPost("/timetable").reply((config) => {
      capturedPayload = JSON.parse(config.data);
      return [201, { timetable: { _id: "tt-2", ...capturedPayload } }];
    });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: hodUser }}>
          <CreateTimetable />
        </AuthContext.Provider>
      );
      await flushPromises();
    });

    const selects = container.querySelectorAll("select");
    await setControlValue(selects[0], "course-1");
    await setControlValue(selects[1], "1");
    await setControlValue(selects[2], "2026-2027");

    const divisionInput = container.querySelector('input[placeholder*="leave blank"]');
    await setControlValue(divisionInput, "b");

    const submitBtn = container.querySelector('button[type="submit"]');
    await act(async () => {
      submitBtn.closest("form").dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true })
      );
      await flushPromises();
    });

    expect(capturedPayload.division).toBe("B");
  });
});
