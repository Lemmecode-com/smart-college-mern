import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import NotificationSetting from "../../pages/dashboard/College-Admin/SystemSetting/NotificationSetting";
import { showSuccess, showError, showInfo } from "../../utils/toast";

vi.mock("../../components/Breadcrumb", () => ({
  default: () => <nav data-testid="breadcrumb" />,
}));

vi.mock("../../utils/toast", () => ({
  showSuccess: vi.fn(),
  showError: vi.fn(),
  showInfo: vi.fn(),
}));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.React = React;

const flush = () => Promise.resolve();

describe("NotificationSettings save toast", () => {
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
      root.render(<NotificationSetting />);
      await flush();
    });
  };

  const saveButton = () =>
    Array.from(container.querySelectorAll("button")).find((button) =>
      /save settings/i.test(button.textContent)
    );

  const changeRule = async () => {
    const select = container.querySelector('select[name="attendanceAlerts"]');
    await act(async () => {
      select.value = "weekly";
      select.dispatchEvent(new Event("input", { bubbles: true }));
      select.dispatchEvent(new Event("change", { bubbles: true }));
      await flush();
    });
  };

  it("shows the success toast only after the 1500ms save and prevents duplicates", async () => {
    await renderPage();
    await changeRule();

    await act(async () => {
      saveButton().click();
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
    expect(showSuccess).toHaveBeenCalledWith("Notification settings saved successfully!");
    expect(showError).not.toHaveBeenCalled();
    expect(saveButton().disabled).toBe(true);
  });

  it("does not show the save toast when Send Test is clicked", async () => {
    await renderPage();
    await changeRule();

    const sendTest = container.querySelector("button.btn-test");
    await act(async () => {
      sendTest.click();
      await flush();
    });

    expect(showSuccess).not.toHaveBeenCalled();
    expect(showError).not.toHaveBeenCalled();
    expect(showInfo).toHaveBeenCalledTimes(1);
    expect(showInfo).toHaveBeenCalledWith("Test email sent successfully!");
  });
});