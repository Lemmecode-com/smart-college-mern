import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const {
  mockGetConfig,
  mockGetConfigLibrary,
  mockSaveConfig,
  mockPublishConfig,
  mockUnpublishConfig,
} = vi.hoisted(() => ({
  mockGetConfig: vi.fn(),
  mockGetConfigLibrary: vi.fn(),
  mockSaveConfig: vi.fn(),
  mockPublishConfig: vi.fn(),
  mockUnpublishConfig: vi.fn(),
}));

vi.mock("../../api/enquiry", () => ({
  CUSTOM_FIELD_TYPES: [
    "text",
    "number",
    "email",
    "phone",
    "textarea",
    "dropdown",
    "date",
  ],
  getConfig: (...args) => mockGetConfig(...args),
  getConfigLibrary: (...args) => mockGetConfigLibrary(...args),
  getConfigPreview: vi.fn(),
  saveConfig: (...args) => mockSaveConfig(...args),
  publishConfig: (...args) => mockPublishConfig(...args),
  unpublishConfig: (...args) => mockUnpublishConfig(...args),
}));

vi.mock("react-toastify", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import { AuthContext } from "../../auth/AuthContext";
import EnquiryFormBuilder from "../../pages/dashboard/College-Admin/EnquiryFormBuilder";

const SAMPLE_CONFIG = {
  collegeCode: "novaa01",
  isEnabled: true,
  isPublished: false,
  version: 1,
  title: "Admission Enquiry",
  description: "Reach out to us",
  fields: [
    {
      fieldId: "uuid-1",
      key: "fullName",
      source: "LIBRARY",
      type: "text",
      label: "Full Name",
      placeholder: "Your name",
      required: true,
      enabled: true,
      order: 0,
      options: [],
    },
    {
      fieldId: "uuid-2",
      key: "email",
      source: "LIBRARY",
      type: "email",
      label: "Email Address",
      placeholder: "Your email",
      required: false,
      enabled: true,
      order: 1,
      options: [],
    },
  ],
  allowedEmbedDomains: [],
  notifications: {
    notifyStaffOnNew: true,
    staffEmails: [],
    sendProspectAck: false,
    ackSubject: "",
    ackMessage: "",
  },
};

function renderBuilder(user, hasPermission = () => false) {
  return (
    <AuthContext.Provider value={{ user, hasPermission }}>
      <MemoryRouter>
        <EnquiryFormBuilder />
      </MemoryRouter>
    </AuthContext.Provider>
  );
}

describe("EnquiryFormBuilder (#615 Step 3)", () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.clearAllMocks();

    mockGetConfig.mockResolvedValue(SAMPLE_CONFIG);
    mockGetConfigLibrary.mockResolvedValue({
      library: [
        { key: "phone", type: "phone", label: "Phone Number", required: true },
      ],
      types: {},
    });
    mockSaveConfig.mockResolvedValue(SAMPLE_CONFIG);
    mockPublishConfig.mockResolvedValue({ ...SAMPLE_CONFIG, isPublished: true, version: 2 });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("updates live preview when toggling required and reordering fields, and publishes only after confirm", async () => {
    await act(async () => {
      root.render(renderBuilder({ role: "COLLEGE_ADMIN", collegeCode: "novaa01" }));
    });

    expect(container.querySelector('[data-testid="config-status-badge"]').textContent).toContain("Draft");

    const preview = container.querySelector('[data-testid="live-preview-panel"]');
    const initialLabels = Array.from(preview.querySelectorAll("label")).map((l) => l.textContent);
    expect(initialLabels[0]).toContain("Full Name");
    expect(initialLabels[1]).toBe("Email Address");

    // Toggle Required on Email Address (2nd field)
    const emailCard = container.querySelector('[data-testid="builder-field-email"]');
    const requiredInput = Array.from(emailCard.querySelectorAll('input[type="checkbox"]'))[1];
    await act(async () => {
      requiredInput.click();
    });

    // Move Full Name down so Email Address moves to index 0
    const moveDownBtn = container.querySelector('button[aria-label="Move Full Name down"]');
    await act(async () => {
      moveDownBtn.click();
    });

    const updatedLabels = Array.from(preview.querySelectorAll("label")).map((l) => l.textContent);
    expect(updatedLabels[0]).toContain("Email Address*");
    expect(updatedLabels[1]).toContain("Full Name");

    // Click Publish -> ConfirmModal opens, publishConfig NOT called yet
    const publishHeaderBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent.trim() === "Publish"
    );
    await act(async () => {
      publishHeaderBtn.click();
    });
    expect(mockPublishConfig).not.toHaveBeenCalled();

    // Confirm publish in modal
    const confirmBtn = Array.from(document.body.querySelectorAll("button")).filter(
      (b) => b.textContent.trim() === "Publish"
    ).pop();
    await act(async () => {
      confirmBtn.click();
    });
    expect(mockPublishConfig).toHaveBeenCalledTimes(1);
  });

  it("disables edit and publish controls for read-only roles", async () => {
    await act(async () => {
      root.render(renderBuilder({ role: "ADMISSION_OFFICER" }, () => false));
    });

    const titleInput = container.querySelector('input[aria-label="Form Title"]');
    const saveBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Save Draft")
    );
    const publishBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent.trim() === "Publish"
    );

    expect(titleInput.disabled).toBe(true);
    expect(saveBtn.disabled).toBe(true);
    expect(publishBtn.disabled).toBe(true);
  });

  it("saves duplicatePolicy, spamProtection, and field validation rules in payload", async () => {
    await act(async () => {
      root.render(renderBuilder({ role: "COLLEGE_ADMIN", collegeCode: "novaa01" }));
    });

    // Set Min Length on fullName
    const minLenInput = container.querySelector('input[aria-label="Min Length for fullName"]');
    expect(minLenInput).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value"
      ).set;
      setter.call(minLenInput, "3");
      minLenInput.dispatchEvent(new Event("input", { bubbles: true }));
      minLenInput.dispatchEvent(new Event("change", { bubbles: true }));
    });

    // Open Advanced Settings and toggle CAPTCHA + change duplicate windowDays
    const advHeader = Array.from(container.querySelectorAll(".card-header")).find((h) =>
      h.textContent.includes("Advanced Settings")
    );
    await act(async () => {
      advHeader.click();
    });

    const windowInput = container.querySelector(
      'input[aria-label="Duplicate detection window days"]'
    );
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value"
      ).set;
      setter.call(windowInput, "14");
      windowInput.dispatchEvent(new Event("input", { bubbles: true }));
      windowInput.dispatchEvent(new Event("change", { bubbles: true }));
    });

    const captchaSwitch = container.querySelector("#captcha-enabled-switch");
    await act(async () => {
      captchaSwitch.click();
    });

    const saveBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Save Draft")
    );
    await act(async () => {
      saveBtn.click();
    });

    expect(mockSaveConfig).toHaveBeenCalledTimes(1);
    const savedPayload = mockSaveConfig.mock.calls[0][0];
    expect(savedPayload.fields[0].validation).toEqual({ minLength: 3 });
    expect(savedPayload.duplicatePolicy).toEqual({
      enabled: true,
      windowDays: 14,
      matchOn: ["email", "phone"],
    });
    expect(savedPayload.spamProtection).toEqual({
      honeypotEnabled: true,
      captchaEnabled: true,
    });
  });
});
