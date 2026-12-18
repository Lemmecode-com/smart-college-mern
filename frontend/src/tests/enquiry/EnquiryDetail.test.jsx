import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const {
  mockGetEnquiry,
  mockStaffOptions,
  mockUpdateStatus,
  mockAssign,
  mockSetFollowUp,
  mockAddNote,
} = vi.hoisted(() => ({
  mockGetEnquiry: vi.fn(),
  mockStaffOptions: vi.fn(),
  mockUpdateStatus: vi.fn(),
  mockAssign: vi.fn(),
  mockSetFollowUp: vi.fn(),
  mockAddNote: vi.fn(),
}));

vi.mock("../../api/enquiry", () => ({
  EDITABLE_ENQUIRY_STATUSES: [
    "NEW",
    "CONTACTED",
    "FOLLOW_UP",
    "NOT_INTERESTED",
    "INVALID",
  ],
  getEnquiry: (...args) => mockGetEnquiry(...args),
  staffOptions: (...args) => mockStaffOptions(...args),
  updateStatus: (...args) => mockUpdateStatus(...args),
  assign: (...args) => mockAssign(...args),
  setFollowUp: (...args) => mockSetFollowUp(...args),
  addNote: (...args) => mockAddNote(...args),
}));

vi.mock("react-toastify", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import { AuthContext } from "../../auth/AuthContext";
import EnquiryDetail from "../../pages/dashboard/College-Admin/EnquiryDetail";

const SAMPLE_ENQUIRY = {
  _id: "enq-1",
  enquiryNumber: "ENQ-202612-0001",
  formVersion: 2,
  status: "NEW",
  fullName: "Priya Verma",
  email: "priya@test.com",
  phone: "9876543210",
  isDuplicate: true,
  duplicateOfId: "enq-0",
  assignedTo: "staff-1",
  assignedToName: "Anita Sharma",
  source: {
    channel: "EXTERNAL_EMBED",
    utmSource: "homepage",
    referrer: "https://college.edu/apply",
  },
  fieldSnapshots: [
    {
      fieldId: "f1",
      key: "fullName",
      label: "Original Snapshot Full Name Label",
      type: "text",
      value: "Priya Verma",
    },
  ],
  notes: [],
  history: [],
  createdAt: "2026-12-16T05:00:00.000Z",
};

function renderWithAuth(user) {
  return (
    <AuthContext.Provider
      value={{
        user,
        hasPermission: () => false,
      }}
    >
      <MemoryRouter initialEntries={["/enquiries/enq-1"]}>
        <Routes>
          <Route path="/enquiries/:id" element={<EnquiryDetail />} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>
  );
}

describe("EnquiryDetail (#615 Step 7)", () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.clearAllMocks();

    mockGetEnquiry.mockResolvedValue(SAMPLE_ENQUIRY);
    mockStaffOptions.mockResolvedValue([
      { id: "staff-1", name: "Anita Sharma", role: "ADMISSION_OFFICER" },
    ]);
    mockUpdateStatus.mockResolvedValue({ ...SAMPLE_ENQUIRY, status: "CONTACTED" });
    mockAssign.mockResolvedValue({ ...SAMPLE_ENQUIRY, assignedTo: "staff-1" });
    mockSetFollowUp.mockResolvedValue({ ...SAMPLE_ENQUIRY });
    mockAddNote.mockResolvedValue({ _id: "n-1", note: "Called" });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("renders snapshot labels, excludes CONVERTED from status options, and updates status via API", async () => {
    await act(async () => {
      root.render(renderWithAuth({ role: "ADMISSION_OFFICER" }));
    });

    expect(container.textContent).toContain("Original Snapshot Full Name Label");
    expect(container.textContent).toContain("https://college.edu/apply");
    expect(container.textContent).toContain("View original enquiry");

    const convertBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Convert to admission application")
    );
    expect(convertBtn.disabled).toBe(true);
    expect(convertBtn.getAttribute("title")).toBe("Coming soon");

    const statusSelect = container.querySelector('select[aria-label="Enquiry status"]');
    const optionValues = Array.from(statusSelect.options).map((o) => o.value);
    expect(optionValues).not.toContain("CONVERTED");

    await act(async () => {
      statusSelect.value = "CONTACTED";
      statusSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(mockUpdateStatus).toHaveBeenCalledWith("enq-1", "CONTACTED");
  });

  it("disables all edit controls when user role is PRINCIPAL", async () => {
    await act(async () => {
      root.render(renderWithAuth({ role: "PRINCIPAL" }));
    });

    const statusSelect = container.querySelector('select[aria-label="Enquiry status"]');
    const assigneeSelect = container.querySelector('select[aria-label="Assigned staff"]');
    const followUpInput = container.querySelector('input[aria-label="Next follow-up date"]');
    const noteInput = container.querySelector('textarea[aria-label="Enquiry note"]');
    const addNoteBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Add Note")
    );

    expect(statusSelect.disabled).toBe(true);
    expect(assigneeSelect.disabled).toBe(true);
    expect(followUpInput.disabled).toBe(true);
    expect(noteInput.disabled).toBe(true);
    expect(addNoteBtn.disabled).toBe(true);
  });

  it("renders departmentName/courseName in snapshots, human-readable history, and clickable contact links", async () => {
    mockGetEnquiry.mockResolvedValueOnce({
      ...SAMPLE_ENQUIRY,
      departmentName: "Social Sciences",
      courseName: "Bachelor of Arts (B.A.)",
      source: { channel: "NOVAA_LINK" },
      fieldSnapshots: [
        ...SAMPLE_ENQUIRY.fieldSnapshots,
        { fieldId: "f2", key: "email", label: "Email Address", type: "email", value: "priya@test.com" },
        { fieldId: "f3", key: "phone", label: "Phone Number", type: "phone", value: "9876543210" },
        { fieldId: "f4", key: "department", label: "Department", type: "department", value: "6ae4496f083808d910231c61" },
        { fieldId: "f5", key: "course", label: "Course Interested In", type: "course", value: "6ae449b3083808d910231cc8" },
      ],
      history: [
        {
          _id: "h1",
          eventType: "CREATED",
          oldValue: null,
          newValue: { status: "NEW", channel: "NOVAA_LINK", isDuplicate: false },
          performedByName: null,
          createdAt: "2026-12-16T05:00:00.000Z",
        },
        {
          _id: "h2",
          eventType: "ASSIGNED",
          oldValue: null,
          newValue: "staff-1",
          newValueName: "Anita Sharma",
          performedByName: "Admin",
          createdAt: "2026-12-16T06:00:00.000Z",
        },
      ],
    });

    await act(async () => {
      root.render(renderWithAuth({ role: "ADMISSION_OFFICER" }));
    });

    expect(container.textContent).toContain("Social Sciences");
    expect(container.textContent).toContain("Bachelor of Arts (B.A.)");
    expect(container.textContent).not.toContain("6ae4496f083808d910231c61");
    expect(container.textContent).not.toContain("6ae449b3083808d910231cc8");
    expect(container.textContent).toContain("Submitted via NOVAA Link");
    expect(container.textContent).not.toContain('"channel":"NOVAA_LINK"');
    expect(container.textContent).toContain("Unassigned → Anita Sharma");
    expect(container.textContent).toContain("Anita Sharma (Admission Officer)");
    expect(container.querySelector('a[href="mailto:priya@test.com"]')).toBeTruthy();
    expect(container.querySelector('a[href="tel:9876543210"]')).toBeTruthy();
  });

  it("shows original enquiry number, status, match reason, and link in duplicate alert when duplicateOf is present", async () => {
    mockGetEnquiry.mockResolvedValueOnce({
      ...SAMPLE_ENQUIRY,
      duplicateMatchedOn: ["email", "phone"],
      duplicateOf: {
        _id: "enq-0",
        enquiryNumber: "ENQ-202612-0000",
        fullName: "Priya Verma",
        status: "FOLLOW_UP",
        createdAt: "2026-12-15T05:00:00.000Z",
      },
    });

    await act(async () => {
      root.render(renderWithAuth({ role: "ADMISSION_OFFICER" }));
    });

    const origLink = container.querySelector('a[href="/enquiries/enq-0"]');
    expect(origLink).toBeTruthy();
    expect(origLink.textContent).toBe("ENQ-202612-0000");
    expect(container.textContent).toContain("FOLLOW UP");
    expect(container.textContent).toContain("Matched on Both");
  });

  it("renders quick contact strip, collapses unanswered fields, and handles Assign to me + Tomorrow preset + Ctrl+Enter note without loading flash", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    mockGetEnquiry.mockResolvedValue({
      ...SAMPLE_ENQUIRY,
      assignedTo: null,
      assignedToName: null,
      status: "NEW",
      departmentName: "Engineering",
      courseName: "B.Tech CS",
      fieldSnapshots: [
        { fieldId: "f1", key: "fullName", label: "Full Name", type: "text", value: "Priya Verma" },
        { fieldId: "f2", key: "city", label: "City", type: "text", value: "" },
        { fieldId: "f3", key: "state", label: "State", type: "text", value: null },
      ],
    });

    await act(async () => {
      root.render(
        renderWithAuth({ role: "ADMISSION_OFFICER", realId: "staff-1" })
      );
    });

    // Quick contact bar with WhatsApp and Copy Phone (without Call button)
    const contactBar = container.querySelector('[data-testid="enquiry-quick-contact-bar"]');
    expect(contactBar).toBeTruthy();
    expect(contactBar.textContent).toContain("Engineering");
    expect(contactBar.textContent).toContain("B.Tech CS");
    expect(contactBar.querySelector('a[href^="tel:"]')).toBeNull();
    expect(contactBar.querySelector('a[href="https://wa.me/919876543210"]')).toBeTruthy();

    const copyPhoneBtn = contactBar.querySelector('button[aria-label="Copy phone number"]');
    await act(async () => {
      copyPhoneBtn.click();
    });
    expect(writeText).toHaveBeenCalledWith("9876543210");

    // Unanswered optional fields collapsed by default
    expect(container.textContent).toContain("Show 2 unanswered fields");
    const toggleEmptyBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Show 2 unanswered fields")
    );
    await act(async () => {
      toggleEmptyBtn.click();
    });
    expect(container.textContent).toContain("Hide 2 unanswered fields");

    // Assign to me quick button
    const assignMeBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Assign to me")
    );
    expect(assignMeBtn).toBeTruthy();
    await act(async () => {
      assignMeBtn.click();
    });
    expect(mockAssign).toHaveBeenCalledWith("enq-1", "staff-1");
    expect(container.textContent).not.toContain("Loading enquiry details...");

    // Tomorrow follow-up preset
    const tomorrowBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent.trim() === "Tomorrow"
    );
    await act(async () => {
      tomorrowBtn.click();
    });
    expect(mockSetFollowUp).toHaveBeenCalledWith("enq-1", expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));

    // Quick note template + Ctrl+Enter submit
    const noteTpl = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Called - No answer")
    );
    await act(async () => {
      noteTpl.click();
    });
    const noteInput = container.querySelector('textarea[aria-label="Enquiry note"]');
    expect(noteInput.value).toBe("Called - No answer");

    await act(async () => {
      noteInput.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true })
      );
    });
    expect(mockAddNote).toHaveBeenCalledWith("enq-1", {
      note: "Called - No answer",
      followUpDate: undefined,
    });
  });

  it("hides Convert button for PRINCIPAL and shows CONVERTED option cleanly when status is CONVERTED", async () => {
    mockGetEnquiry.mockResolvedValueOnce({
      ...SAMPLE_ENQUIRY,
      status: "CONVERTED",
    });

    await act(async () => {
      root.render(renderWithAuth({ role: "PRINCIPAL" }));
    });

    const convertBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Convert to admission application")
    );
    expect(convertBtn).toBeUndefined();

    const statusSelect = container.querySelector('select[aria-label="Enquiry status"]');
    expect(statusSelect.value).toBe("CONVERTED");
    expect(statusSelect.disabled).toBe(true);
  });
});
