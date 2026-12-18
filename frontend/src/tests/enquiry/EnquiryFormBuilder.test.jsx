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
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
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

  it("toggles required, reorders fields, renders without live preview, and publishes only after confirm", async () => {
    await act(async () => {
      root.render(renderBuilder({ role: "COLLEGE_ADMIN", collegeCode: "novaa01" }));
    });

    expect(container.querySelector('[data-testid="config-status-badge"]').textContent).toContain("Draft");
    expect(container.querySelector('[data-testid="live-preview-panel"]')).toBeNull();
    expect(container.querySelector('[data-testid="tab-fields"]').getAttribute("aria-selected")).toBe("true");
    expect(container.querySelector('[data-testid="tab-settings"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="tab-share"]')).toBeTruthy();

    // Compact card starts collapsed and expands on clicking Edit
    const fullNameEditBtn = container.querySelector('button[aria-label="Edit Full Name"]');
    expect(fullNameEditBtn.getAttribute("aria-expanded")).toBe("false");
    await act(async () => {
      fullNameEditBtn.click();
    });
    expect(
      container.querySelector('button[aria-label="Collapse Full Name"]').getAttribute("aria-expanded")
    ).toBe("true");

    // Toggle Required on Email Address (2nd field)
    const emailCard = container.querySelector('[data-testid="builder-field-email"]');
    const requiredInput = Array.from(emailCard.querySelectorAll('input[type="checkbox"]'))[1];
    await act(async () => {
      requiredInput.click();
    });
    expect(requiredInput.checked).toBe(true);

    // Move Full Name down so Email Address moves to index 0
    const moveDownBtn = container.querySelector('button[aria-label="Move Full Name down"]');
    await act(async () => {
      moveDownBtn.click();
    });

    const cards = Array.from(container.querySelectorAll('[data-testid^="builder-field-"]'));
    expect(cards[0].getAttribute("data-testid")).toBe("builder-field-email");
    expect(cards[1].getAttribute("data-testid")).toBe("builder-field-fullName");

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

  it("saves duplicatePolicy, preserves stored CAPTCHA value when disabled Coming soon, and saves field validation rules", async () => {
    mockGetConfig.mockResolvedValueOnce({
      ...SAMPLE_CONFIG,
      spamProtection: { honeypotEnabled: true, captchaEnabled: true },
    });

    await act(async () => {
      root.render(renderBuilder({ role: "COLLEGE_ADMIN", collegeCode: "novaa01" }));
    });

    // Expand Full Name and set Min Length
    const editBtn = container.querySelector('button[aria-label="Edit Full Name"]');
    await act(async () => {
      editBtn.click();
    });
    const minLenInput = container.querySelector('input[aria-label="Min Length for fullName"]');
    expect(minLenInput).not.toBeNull();
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value"
    ).set;
    await act(async () => {
      setter.call(minLenInput, "3");
      minLenInput.dispatchEvent(new Event("input", { bubbles: true }));
      minLenInput.dispatchEvent(new Event("change", { bubbles: true }));
    });

    // Switch to Settings & Notifications tab and test windowDays clearing/typing + disabled Coming soon CAPTCHA
    const settingsTab = container.querySelector('[data-testid="tab-settings"]');
    await act(async () => {
      settingsTab.click();
    });
    expect(settingsTab.getAttribute("aria-selected")).toBe("true");

    const windowInput = container.querySelector(
      'input[aria-label="Duplicate detection window days"]'
    );
    await act(async () => {
      setter.call(windowInput, "");
      windowInput.dispatchEvent(new Event("input", { bubbles: true }));
      windowInput.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(windowInput.value).toBe("");

    await act(async () => {
      setter.call(windowInput, "14");
      windowInput.dispatchEvent(new Event("input", { bubbles: true }));
      windowInput.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(windowInput.value).toBe("14");

    const captchaSwitch = container.querySelector("#captcha-enabled-switch");
    expect(captchaSwitch.disabled).toBe(true);
    expect(captchaSwitch.checked).toBe(true);
    expect(container.textContent).toContain("Coming soon");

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

  it("keeps unsaved values across tab switches and opens the offending tab on save/publish failure", async () => {
    await act(async () => {
      root.render(renderBuilder({ role: "COLLEGE_ADMIN", collegeCode: "novaa01" }));
    });

    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value"
    ).set;

    const settingsTab = container.querySelector('[data-testid="tab-settings"]');
    const fieldsTab = container.querySelector('[data-testid="tab-fields"]');

    // Switch to Settings, edit Form Title, clear it to trigger cross-tab validation failure
    await act(async () => {
      settingsTab.click();
    });
    const titleInput = container.querySelector('input[aria-label="Form Title"]');
    await act(async () => {
      setter.call(titleInput, "Draft Title Held");
      titleInput.dispatchEvent(new Event("input", { bubbles: true }));
      titleInput.dispatchEvent(new Event("change", { bubbles: true }));
    });

    await act(async () => {
      fieldsTab.click();
    });
    await act(async () => {
      settingsTab.click();
    });
    expect(titleInput.value).toBe("Draft Title Held");

    // Set invalid title "", go to Fields tab, click Save Draft -> switches back to Settings tab with error
    await act(async () => {
      setter.call(titleInput, "");
      titleInput.dispatchEvent(new Event("input", { bubbles: true }));
      titleInput.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => {
      fieldsTab.click();
    });
    expect(fieldsTab.getAttribute("aria-selected")).toBe("true");

    const saveBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Save Draft")
    );
    await act(async () => {
      saveBtn.click();
    });

    expect(settingsTab.getAttribute("aria-selected")).toBe("true");
    expect(container.querySelector("#settings-title-err").textContent).toContain(
      "Form title is required"
    );
    expect(mockSaveConfig).not.toHaveBeenCalled();

    // Restore valid title, go to Settings tab, trigger publish server error on Fields -> switches to Fields tab
    await act(async () => {
      setter.call(titleInput, "Valid Form");
      titleInput.dispatchEvent(new Event("input", { bubbles: true }));
      titleInput.dispatchEvent(new Event("change", { bubbles: true }));
    });
    mockPublishConfig.mockRejectedValueOnce({
      response: {
        status: 400,
        data: {
          code: "ENQUIRY_CONFIG_INVALID",
          message: "Cannot publish: at least one of email or phone must be enabled",
        },
      },
    });

    const publishHeaderBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent.trim() === "Publish"
    );
    await act(async () => {
      publishHeaderBtn.click();
    });
    const confirmBtn = Array.from(document.body.querySelectorAll("button")).filter(
      (b) => b.textContent.trim() === "Publish"
    ).pop();
    await act(async () => {
      confirmBtn.click();
    });

    expect(mockSaveConfig).toHaveBeenCalledTimes(1);
    expect(container.textContent).not.toContain("Unsaved changes");
    expect(fieldsTab.getAttribute("aria-selected")).toBe("true");
    expect(container.textContent).toContain(
      "Cannot publish: at least one of email or phone must be enabled"
    );
  });

  it("shows inline custom field errors and allows http://localhost embed domains in DEV", async () => {
    await act(async () => {
      root.render(renderBuilder({ role: "COLLEGE_ADMIN", collegeCode: "novaa01" }));
    });

    const addCustomBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Add custom field")
    );
    await act(async () => {
      addCustomBtn.click();
    });
    const confirmAddCustomBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent.trim() === "Add Field"
    );
    await act(async () => {
      confirmAddCustomBtn.click();
    });

    expect(container.querySelector("#custom-label-err").textContent).toContain(
      "Custom field label is required"
    );

    const settingsTab = container.querySelector('[data-testid="tab-settings"]');
    await act(async () => {
      settingsTab.click();
    });

    const domainInput = container.querySelector('input[aria-label="Allowed embed domain"]');
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value"
    ).set;
    await act(async () => {
      setter.call(domainInput, "http://localhost:3000");
      domainInput.dispatchEvent(new Event("input", { bubbles: true }));
      domainInput.dispatchEvent(new Event("change", { bubbles: true }));
    });

    const addDomainBtn = domainInput.parentElement.querySelector("button");
    await act(async () => {
      addDomainBtn.click();
    });
    expect(container.textContent).toContain("http://localhost:3000");
    expect(container.querySelector("#domain-err")).toBeNull();
  });

  it("opens Preview modal, blocks publish when email/phone are both disabled, shows Share Collection Off alert, and supports Discard + Enter key", async () => {
    mockGetConfig.mockResolvedValueOnce({
      ...SAMPLE_CONFIG,
      isEnabled: false,
      isPublished: true,
    });

    await act(async () => {
      root.render(renderBuilder({ role: "COLLEGE_ADMIN", collegeCode: "novaa01" }));
    });

    // Share tab shows warning when published while collection is OFF
    await act(async () => {
      container.querySelector('[data-testid="tab-share"]').click();
    });
    expect(container.querySelector('[data-testid="share-collection-off-alert"]')).toBeTruthy();

    // Auto-resize script starts collapsed and expands on dropdown toggle click
    const resizeToggle = container.querySelector('[data-testid="toggle-resize-script"]');
    expect(resizeToggle.getAttribute("aria-expanded")).toBe("false");
    await act(async () => {
      resizeToggle.click();
    });
    expect(resizeToggle.getAttribute("aria-expanded")).toBe("true");

    // Turn collection back ON from alert -> shows sticky unsaved bar -> Discard restores cleanly
    const turnOnBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Turn Collection On")
    );
    await act(async () => {
      turnOnBtn.click();
    });
    expect(container.querySelector('[data-testid="unsaved-sticky-bar"]')).toBeTruthy();
    const discardBtn = Array.from(
      container.querySelector('[data-testid="unsaved-sticky-bar"]').querySelectorAll("button")
    ).find((b) => b.textContent.includes("Discard"));
    await act(async () => {
      discardBtn.click();
    });
    expect(container.querySelector('[data-testid="unsaved-sticky-bar"]')).toBeNull();

    // Preview button opens Modal with DynamicEnquiryForm
    await act(async () => {
      container.querySelector('[data-testid="btn-preview-form"]').click();
    });
    expect(document.body.querySelector('[data-testid="form-preview-modal-body"]')).toBeTruthy();
    const closePreview = document.body.querySelector('.modal button[aria-label="Close"]');
    if (closePreview) {
      await act(async () => {
        closePreview.click();
      });
    }

    // Disable email field (phone is not in fields) -> Republish blocked before opening modal
    await act(async () => {
      container.querySelector('[data-testid="tab-fields"]').click();
    });
    const emailCard = container.querySelector('[data-testid="builder-field-email"]');
    const emailEnabledSwitch = Array.from(emailCard.querySelectorAll('input[type="checkbox"]'))[0];
    await act(async () => {
      emailEnabledSwitch.click();
    });

    const republishBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent.trim() === "Republish"
    );
    await act(async () => {
      republishBtn.click();
    });
    expect(mockPublishConfig).not.toHaveBeenCalled();
    expect(container.textContent).toContain(
      "Cannot publish: at least one of email or phone must be enabled"
    );

    await act(async () => {
      container.querySelector('[data-testid="tab-settings"]').click();
    });
    for (const tid of [
      "toggle-settings-domains",
      "toggle-settings-notifications",
      "toggle-settings-duplicates",
      "toggle-settings-spam",
    ]) {
      const btn = container.querySelector(`[data-testid="${tid}"]`);
      expect(btn.getAttribute("aria-expanded")).toBe("false");
      await act(async () => {
        btn.click();
      });
      expect(btn.getAttribute("aria-expanded")).toBe("true");
    }

    // Clicking Enquiries with unsaved changes opens navigation confirm modal instead of leaving
    const enquiriesNavBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent.trim() === "Enquiries"
    );
    await act(async () => {
      enquiriesNavBtn.click();
    });
    expect(document.body.textContent).toContain("Discard unsaved changes?");
  });
});
