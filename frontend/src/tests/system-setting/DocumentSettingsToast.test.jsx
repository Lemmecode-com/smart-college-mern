import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import MockAdapter from "axios-mock-adapter";
import api from "../../api/axios";
import DocumentSettings from "../../pages/dashboard/College-Admin/SystemSetting/DocumentSettings";
import { showSuccess, showError } from "../../utils/toast";

vi.mock("react-router-dom", () => ({
  useNavigate: () => vi.fn(),
}));

vi.mock("../../components/Breadcrumb", () => ({
  default: () => <nav data-testid="breadcrumb" />,
}));

vi.mock("../../components/PageHeader", () => ({
  default: ({ actions, title }) => (
    <header data-testid="page-header">
      <h1>{title}</h1>
      {actions}
    </header>
  ),
}));

vi.mock("../../components/Loading", () => ({
  default: () => <div data-testid="loading">Loading</div>,
}));

vi.mock("../../components/ApiError", () => ({
  default: () => <div data-testid="api-error" />,
}));

vi.mock("../../components/ConfirmModal", () => ({
  default: ({ isOpen, onConfirm, onClose, confirmText, cancelText }) =>
    isOpen ? (
      <div data-testid="confirm-modal">
        <button onClick={onClose}>{cancelText}</button>
        <button onClick={onConfirm}>{confirmText}</button>
      </div>
    ) : null,
}));

vi.mock("../../utils/toast", () => ({
  showSuccess: vi.fn(),
  showError: vi.fn(),
}));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.React = React;

const flush = () => Promise.resolve();

const waitForCondition = async (condition) => {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    if (condition()) return;
    await act(async () => {
      await flush();
    });
  }
  throw new Error("Expected condition was not met");
};

const docs = [
  {
    type: "10th_marksheet",
    label: "10th Marksheet",
    enabled: false,
    mandatory: false,
    allowedFormats: ["pdf", "jpg", "png"],
    maxFileSize: 5,
    description: "",
    order: 0,
  },
  {
    type: "aadhar_card",
    label: "Aadhar Card",
    enabled: true,
    mandatory: false,
    allowedFormats: ["pdf", "jpg", "png"],
    maxFileSize: 5,
    description: "",
    order: 1,
  },
];

describe("Document Settings save toast", () => {
  let container;
  let root;
  let mock;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mock = new MockAdapter(api);
    vi.clearAllMocks();
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    mock.restore();
    vi.clearAllMocks();
  });

  const renderPage = async () => {
    mock.onGet("/document-config/admin/college").reply(200, { config: { documents: docs } });
    await act(async () => {
      root.render(<DocumentSettings />);
      await flush();
    });
    await waitForCondition(() => container.querySelector(".toggle-btn"));
  };

  const saveButton = () =>
    Array.from(container.querySelectorAll("button")).find(
      (button) =>
        /save configuration/i.test(button.textContent) && !button.disabled
    );

  it("shows the success toast only after the API confirms the save", async () => {
    await renderPage();

    let resolvePut;
    mock.onPut("/document-config/admin/college").reply(
      () =>
        new Promise((resolve) => {
          resolvePut = resolve;
        })
    );

    await act(async () => {
      container.querySelector(".toggle-btn").click();
      await flush();
    });

    await act(async () => {
      saveButton().click();
      await flush();
    });
    expect(showSuccess).not.toHaveBeenCalled();

    await act(async () => {
      resolvePut([200, {}]);
      await flush();
    });

    expect(showSuccess).toHaveBeenCalledTimes(1);
    expect(showSuccess).toHaveBeenCalledWith(
      "Document configuration saved successfully!"
    );
    expect(showError).not.toHaveBeenCalled();
    expect(container.querySelector(".message-alert.success")).toBeNull();
  });

  it("shows an error toast and inline error when the save API fails", async () => {
    await renderPage();

    await act(async () => {
      container.querySelector(".toggle-btn").click();
      await flush();
    });

    mock.onPut("/document-config/admin/college").reply(500, {
      message: "Server is unavailable",
    });

    await act(async () => {
      saveButton().click();
      await flush();
    });

    expect(showError).toHaveBeenCalledTimes(1);
    expect(showError).toHaveBeenCalledWith("Server is unavailable");
    expect(showSuccess).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Server is unavailable");
    expect(container.querySelector(".message-alert.error")).toBeTruthy();
  });

  it("shows only one toast when Save Configuration is clicked twice quickly", async () => {
    await renderPage();

    await act(async () => {
      container.querySelector(".toggle-btn").click();
      await flush();
    });

    mock.onPut("/document-config/admin/college").reply(200, {});

    await act(async () => {
      saveButton().click();
      saveButton().click();
      await flush();
    });

    expect(mock.history.put).toHaveLength(1);
    expect(showSuccess).toHaveBeenCalledTimes(1);
    expect(showSuccess).toHaveBeenCalledWith(
      "Document configuration saved successfully!"
    );
  });

  it("preserves document changes when saving and sends the enabled state", async () => {
    await renderPage();

    await act(async () => {
      container.querySelector(".toggle-btn").click();
      await flush();
    });

    mock.onPut("/document-config/admin/college").reply(200, {});

    await act(async () => {
      saveButton().click();
      await flush();
    });

    expect(showSuccess).toHaveBeenCalledTimes(1);
    expect(mock.history.put).toHaveLength(1);
    const payload = JSON.parse(mock.history.put[0].data);
    expect(payload.documents.find((doc) => doc.type === "10th_marksheet").enabled).toBe(
      true
    );
    expect(payload.documents.map((doc) => doc.order)).toEqual([0, 1]);
  });

  it("supports adding, deleting, enabling, and disabling documents", async () => {
    await renderPage();

    const firstToggle = () => container.querySelector(".toggle-btn");
    expect(firstToggle().title).toBe("Enable");

    await act(async () => {
      firstToggle().click();
      await flush();
    });
    expect(container.querySelector(".toggle-btn").title).toBe("Disable");

    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => /add custom document/i.test(button.textContent))
        .click();
      await flush();
    });
    expect(container.querySelectorAll("tbody tr")).toHaveLength(3);

    const rows = container.querySelectorAll("tbody tr");
    await act(async () => {
      rows[rows.length - 1].querySelector(".action-btn").click();
      await flush();
    });
    expect(container.querySelectorAll("tbody tr")).toHaveLength(2);

    await act(async () => {
      container.querySelector(".toggle-btn").click();
      await flush();
    });
    expect(container.querySelector(".toggle-btn").title).toBe("Enable");
  });

  it("still resets the configuration through the existing flow", async () => {
    await renderPage();

    mock.resetHandlers();
    mock.onPost("/document-config/admin/college/reset").reply(200, {});
    mock.onGet("/document-config/admin/college").reply(200, {
      config: { documents: [] },
    });

    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => /reset to empty/i.test(button.textContent))
        .click();
      await flush();
    });

    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => /yes, reset to empty/i.test(button.textContent))
        .click();
      await flush();
    });

    expect(mock.history.post).toHaveLength(1);
    expect(mock.history.post[0].url).toBe(
      "/document-config/admin/college/reset"
    );
    await waitForCondition(() => {
      const rows = container.querySelectorAll("tbody tr");
      return rows.length === 0;
    });
  });
});