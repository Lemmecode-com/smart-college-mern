import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import AcademicSetting from "../../pages/dashboard/College-Admin/SystemSetting/AcademicSetting";
import { showSuccess, showError } from "../../utils/toast";

vi.mock("react-router-dom", () => ({
  Link: ({ children }) => <a>{children}</a>,
}));

vi.mock("../../components/Breadcrumb", () => ({
  default: () => <nav data-testid="breadcrumb" />,
}));

vi.mock("../../components/PageHeader", () => ({
  default: () => <header data-testid="page-header" />,
}));

vi.mock("../../utils/toast", () => ({
  showSuccess: vi.fn(),
  showError: vi.fn(),
}));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.React = React;

const flush = () => Promise.resolve();

describe("AcademicSettings save toast", () => {
  let container;
  let root;

  beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.clearAllMocks();
  });

  const renderPage = async () => {
    await act(async () => {
      root.render(<AcademicSetting />);
      await flush();
    });
  };

  const saveButton = () =>
    Array.from(container.querySelectorAll("button")).find((button) =>
      /save changes/i.test(button.textContent)
    );

  const changeField = async (selector, value) => {
    const input = container.querySelector(selector);
    await act(async () => {
      const proto = Object.getPrototypeOf(input);
      const valueSetter = Object.getOwnPropertyDescriptor(proto, "value").set;
      valueSetter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      await flush();
    });
  };

  it("shows the success toast only after the 1500ms save completes", async () => {
    await renderPage();
    await changeField('input[name="minAttendance"]', "80");

    await act(async () => {
      saveButton().click();
      await flush();
    });
    expect(showSuccess).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(1499);
      await flush();
    });
    expect(showSuccess).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(1);
      await flush();
    });

    expect(showSuccess).toHaveBeenCalledTimes(1);
    expect(showSuccess).toHaveBeenCalledWith("Academic settings saved successfully!");
    expect(showError).not.toHaveBeenCalled();
    expect(container.textContent).toContain("All changes saved");
  });

  it("shows only one success toast when Save Changes is clicked twice quickly", async () => {
    await renderPage();
    await changeField('input[name="minAttendance"]', "80");

    await act(async () => {
      saveButton().click();
      saveButton().click();
      await flush();
    });

    await act(async () => {
      vi.advanceTimersByTime(1500);
      await flush();
    });

    expect(showSuccess).toHaveBeenCalledTimes(1);
    expect(showSuccess).toHaveBeenCalledWith("Academic settings saved successfully!");
  });
});