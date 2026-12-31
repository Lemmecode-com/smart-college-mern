import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { toast } from "react-toastify";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const {
  mockList,
  mockStats,
  mockStaffOptions,
  mockExportEnquiries,
  mockUpdateStatus,
  mockAssign,
} = vi.hoisted(() => ({
  mockList: vi.fn(),
  mockStats: vi.fn(),
  mockStaffOptions: vi.fn(),
  mockExportEnquiries: vi.fn(),
  mockUpdateStatus: vi.fn(),
  mockAssign: vi.fn(),
}));

vi.mock("../../auth/AuthContext", async () => {
  const React = await import("react");
  return {
    AuthContext: React.createContext({ user: { role: "COLLEGE_ADMIN" } }),
  };
});

vi.mock("../../api/enquiry", () => ({
  ENQUIRY_STATUSES: [
    "NEW",
    "CONTACTED",
    "FOLLOW_UP",
    "CONVERTED",
    "NOT_INTERESTED",
    "INVALID",
  ],
  ENQUIRY_CHANNELS: ["NOVAA_LINK", "EXTERNAL_EMBED", "MANUAL", "OTHER"],
  list: (...args) => mockList(...args),
  stats: (...args) => mockStats(...args),
  staffOptions: (...args) => mockStaffOptions(...args),
  exportEnquiries: (...args) => mockExportEnquiries(...args),
  updateStatus: (...args) => mockUpdateStatus(...args),
  assign: (...args) => mockAssign(...args),
}));

import { AuthContext } from "../../auth/AuthContext";
import EnquiryList from "../../pages/dashboard/College-Admin/EnquiryList";
import { navigationConfig } from "../../components/Sidebar/config/navigation.config";

describe("EnquiryList (#615 Step 7)", () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.clearAllMocks();

    mockStats.mockResolvedValue({
      total: 12,
      duplicateCount: 2,
      uniqueCount: 10,
      byStatus: {
        NEW: 5,
        CONTACTED: 3,
        FOLLOW_UP: 2,
        CONVERTED: 1,
        NOT_INTERESTED: 1,
        INVALID: 0,
      },
    });
    mockStaffOptions.mockResolvedValue([
      { id: "staff-1", name: "Anita Sharma", role: "ADMISSION_OFFICER" },
    ]);
    mockUpdateStatus.mockResolvedValue({ status: "CONTACTED" });
    mockAssign.mockResolvedValue({ assignedToName: "Anita Sharma" });
    mockList.mockResolvedValue({
      enquiries: [
        {
          _id: "enq-1",
          enquiryNumber: "ENQ-202612-0001",
          fullName: "Rohan Mehta",
          email: "rohan@test.com",
          phone: "9876543210",
          departmentName: "Computer Science",
          courseName: "BTech CS",
          source: { channel: "NOVAA_LINK" },
          assignedToName: "Anita Sharma",
          status: "NEW",
          isDuplicate: true,
          createdAt: "2026-12-16T05:00:00.000Z",
        },
      ],
      pagination: { total: 1, page: 1, limit: 20, pages: 1 },
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("renders KPI cards and enquiry rows", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <EnquiryList />
        </MemoryRouter>
      );
    });

    expect(container.querySelector('[data-testid="kpi-total"]').textContent).toContain("12");
    expect(container.querySelector('[data-testid="kpi-NEW"]').textContent).toContain("5");
    expect(container.textContent).toContain("ENQ-202612-0001");
    expect(container.textContent).toContain("Rohan Mehta");
    const headerTexts = Array.from(container.querySelectorAll("thead th")).map((th) =>
      th.textContent.trim()
    );
    expect(headerTexts).toContain("Student Name");
    expect(headerTexts).toContain("Department");
    expect(headerTexts).toContain("Course");
    expect(headerTexts).not.toContain("Department / Course");
    expect(container.querySelector('td[data-label="Department"]').textContent).toBe(
      "Computer Science"
    );
    expect(container.querySelector('td[data-label="Course"]').textContent).toBe("BTech CS");
    expect(headerTexts).not.toContain("Prospect");
    expect(headerTexts).not.toContain("Assignee");
    expect(headerTexts).not.toContain("Next Follow-up");
    const tbodyText = container.querySelector("tbody").textContent;
    expect(tbodyText).not.toContain("NOVAA Link");
    expect(tbodyText).not.toContain("rohan@test.com");
    expect(tbodyText).toContain("9876543210");
    expect(container.textContent).toContain("Duplicate");
  });

  it("calls list API with updated params when filters change", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <EnquiryList />
        </MemoryRouter>
      );
    });

    const statusSelect = container.querySelector('select[aria-label="Filter by status"]');
    await act(async () => {
      statusSelect.value = "FOLLOW_UP";
      statusSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(mockList).toHaveBeenLastCalledWith(
      expect.objectContaining({
        page: 1,
        status: "FOLLOW_UP",
      })
    );
  });

  it("renders both Export CSV and Export Excel buttons and triggers xlsx export", async () => {
    mockExportEnquiries.mockResolvedValue({
      data: new Blob(["xlsx-bytes"]),
      headers: { "content-disposition": 'attachment; filename="enquiries-test.xlsx"' },
    });
    if (!URL.createObjectURL) URL.createObjectURL = vi.fn(() => "blob:test");
    if (!URL.revokeObjectURL) URL.revokeObjectURL = vi.fn();

    await act(async () => {
      root.render(
        <MemoryRouter>
          <EnquiryList />
        </MemoryRouter>
      );
    });

    const exportToggle = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.trim() === "Export"
    );
    expect(exportToggle).toBeDefined();
    await act(async () => {
      exportToggle.click();
    });

    const csvBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Export as CSV")
    );
    const excelBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Export as Excel")
    );
    expect(csvBtn).toBeDefined();
    expect(excelBtn).toBeDefined();

    await act(async () => {
      excelBtn.click();
    });

    expect(mockExportEnquiries).toHaveBeenCalledWith(expect.any(Object), "xlsx");
  });

  it("parses Blob error payloads on export failure", async () => {
    const errorSpy = vi.spyOn(toast, "error").mockImplementation(() => {});
    mockExportEnquiries.mockRejectedValueOnce({
      response: {
        status: 400,
        data: new Blob([JSON.stringify({ message: "Too many rows to export" })], {
          type: "application/json",
        }),
      },
    });

    await act(async () => {
      root.render(
        <MemoryRouter>
          <EnquiryList />
        </MemoryRouter>
      );
    });

    const exportToggle = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.trim() === "Export"
    );
    await act(async () => {
      exportToggle.click();
    });

    const csvBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Export as CSV")
    );
    await act(async () => {
      csvBtn.click();
    });

    expect(errorSpy).toHaveBeenCalledWith("Too many rows to export");
    errorSpy.mockRestore();
  });

  it("keeps filters mounted and shows inline error when dateFrom exceeds dateTo", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <EnquiryList />
        </MemoryRouter>
      );
    });
    mockList.mockClear();

    const setNativeInput = (input, val) => {
      const proto = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value"
      );
      proto.set.call(input, val);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    };

    const fromInput = container.querySelector('input[aria-label="Filter from date"]');
    const toInput = container.querySelector('input[aria-label="Filter to date"]');
    await act(async () => {
      setNativeInput(fromInput, "2026-12-20");
    });
    await act(async () => {
      setNativeInput(toInput, "2026-12-10");
    });

    expect(mockList).toHaveBeenCalledTimes(1);
    expect(mockList).toHaveBeenLastCalledWith(
      expect.objectContaining({ dateFrom: "2026-12-20" })
    );
    expect(container.querySelector('[data-testid="enquiry-list-inline-error"]').textContent).toContain(
      "From Date must be on or before To Date."
    );
    expect(container.querySelector('select[aria-label="Filter by status"]')).toBeTruthy();
  });

  it("supports keyboard activation on KPI filter cards and accessible row links", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <EnquiryList />
        </MemoryRouter>
      );
    });

    const newCard = container.querySelector('[data-testid="kpi-NEW"]');
    expect(newCard.getAttribute("role")).toBe("button");
    expect(newCard.getAttribute("tabindex")).toBe("0");
    expect(newCard.getAttribute("aria-pressed")).toBe("false");

    await act(async () => {
      newCard.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })
      );
    });

    expect(mockList).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: "NEW", page: 1 })
    );
    expect(newCard.getAttribute("aria-pressed")).toBe("true");

    const row = container.querySelector('[data-testid="enquiry-row-enq-1"]');
    expect(row.getAttribute("tabindex")).toBe("0");
    const link = row.querySelector('a[href="/enquiries/enq-1"]');
    expect(link).toBeTruthy();
    expect(row.querySelector('td[data-label="Department"]')).toBeTruthy();
    expect(row.querySelector('td[data-label="Course"]')).toBeTruthy();
  });

  it("supports quick filter chips, column sorting, page size, inline status/assign, and role-scoped Form Builder button", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <EnquiryList />
        </MemoryRouter>
      );
    });

    // Quick chip: Duplicates
    const dupChip = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.trim().startsWith("Duplicates")
    );
    expect(dupChip.textContent).toContain("Duplicates");
    expect(dupChip.querySelector(".enq-chip-count")?.textContent).toBe("2");
    await act(async () => {
      dupChip.click();
    });
    expect(mockList).toHaveBeenLastCalledWith(
      expect.objectContaining({ isDuplicate: "true", page: 1 })
    );

    // Sort by Student Name
    const sortNameBtn = container.querySelector('button[aria-label="Sort by Student Name"]');
    await act(async () => {
      sortNameBtn.click();
    });
    expect(mockList).toHaveBeenLastCalledWith(
      expect.objectContaining({ sort: "-fullName", page: 1 })
    );

    // Page size 50
    const pageSizeSelect = container.querySelector('select[aria-label="Enquiries per page"]');
    await act(async () => {
      pageSizeSelect.value = "50";
      pageSizeSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(mockList).toHaveBeenLastCalledWith(
      expect.objectContaining({ limit: 50, page: 1 })
    );

    // Inline Quick Status update
    const quickStatus = container.querySelector('select[aria-label="Quick status for ENQ-202612-0001"]');
    await act(async () => {
      quickStatus.value = "CONTACTED";
      quickStatus.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(mockUpdateStatus).toHaveBeenCalledWith("enq-1", "CONTACTED");

    // Inline Quick Assign and Next Follow-up columns removed from list table (kept on view page)
    expect(container.querySelector('select[aria-label="Quick assign for ENQ-202612-0001"]')).toBeNull();
    expect(container.querySelector('td[data-label="Assignee"]')).toBeNull();
    expect(container.querySelector('td[data-label="Next Follow-up"]')).toBeNull();

    // Readable Staff role label in More Filters
    expect(container.textContent).toContain("Anita Sharma (Admission Officer)");

    // Form Builder hidden for ADMISSION_OFFICER without enquiry-config UPDATE permission
    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { role: "ADMISSION_OFFICER" }, hasPermission: () => false }}>
          <MemoryRouter>
            <EnquiryList />
          </MemoryRouter>
        </AuthContext.Provider>
      );
    });
    const fbBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Form Builder")
    );
    expect(fbBtn).toBeUndefined();
  });

  it("renders duplicate chip count, TOTAL sub-label, extended Dup pill with match reason, and legacy fallback", async () => {
    mockStats.mockResolvedValue({
      total: 5,
      duplicateCount: 2,
      uniqueCount: 3,
      byStatus: { NEW: 5, CONTACTED: 0, FOLLOW_UP: 0, CONVERTED: 0, NOT_INTERESTED: 0, INVALID: 0 },
    });
    mockList.mockResolvedValue({
      enquiries: [
        {
          _id: "dup-phone",
          enquiryNumber: "ENQ-202612-0002",
          fullName: "Phone Dup",
          status: "NEW",
          isDuplicate: true,
          duplicateOfId: "orig-1",
          duplicateOfEnquiryNumber: "ENQ-202612-0001",
          duplicateMatchedOn: ["phone"],
          source: { channel: "NOVAA_LINK" },
          createdAt: "2026-12-17T05:00:00.000Z",
        },
        {
          _id: "dup-both",
          enquiryNumber: "ENQ-202612-0003",
          fullName: "Both Dup",
          status: "NEW",
          isDuplicate: true,
          duplicateOfId: "orig-1",
          duplicateOfEnquiryNumber: "ENQ-202612-0001",
          duplicateMatchedOn: ["email", "phone"],
          source: { channel: "NOVAA_LINK" },
          createdAt: "2026-12-17T06:00:00.000Z",
        },
        {
          _id: "dup-legacy",
          enquiryNumber: "ENQ-202612-0004",
          fullName: "arjun  PAWAR",
          status: "NEW",
          isDuplicate: true,
          duplicateOfId: "orig-0",
          source: { channel: "NOVAA_LINK" },
          createdAt: "2026-12-17T07:00:00.000Z",
        },
      ],
      pagination: { total: 3, page: 1, limit: 20, pages: 1 },
    });

    await act(async () => {
      root.render(
        <MemoryRouter>
          <EnquiryList />
        </MemoryRouter>
      );
    });

    expect(container.querySelector('[data-testid="kpi-total-sublabel"]').textContent).toBe(
      "3 Unique · 2 Duplicates"
    );
    const dupChip = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Duplicates")
    );
    expect(dupChip.textContent).toContain("Duplicates");
    expect(dupChip.querySelector(".enq-chip-count")?.textContent).toBe("2");

    const phoneRow = container.querySelector('[data-testid="enquiry-row-dup-phone"]');
    expect(phoneRow.className).toContain("enq-row-duplicate");
    const phonePill = phoneRow.querySelector('a[href="/enquiries/orig-1"]');
    expect(phonePill).toBeTruthy();
    expect(phonePill.textContent).toContain("Dup of ENQ-202612-0001 • Phone");

    const bothRow = container.querySelector('[data-testid="enquiry-row-dup-both"]');
    const bothPill = bothRow.querySelector('a[href="/enquiries/orig-1"]');
    expect(bothPill.textContent).toContain("Dup of ENQ-202612-0001 • Both");

    // Legacy record without duplicateOfEnquiryNumber falls back to "Duplicate" badge and formats name cleanly
    const legacyRow = container.querySelector('[data-testid="enquiry-row-dup-legacy"]');
    expect(legacyRow.textContent).toContain("Arjun Pawar");
    expect(legacyRow.textContent).toContain("Duplicate");
    expect(legacyRow.textContent).not.toContain("Dup of");
  });

  it("uses auth user realId (not opaque id) for My Enquiries filter and hides it for Principal", async () => {
    const mongoId = "69d76d91053bd05a5d42a77c";
    await act(async () => {
      root.render(
        <AuthContext.Provider
          value={{
            user: {
              id: "opaque_token_user_hash",
              realId: mongoId,
              role: "COLLEGE_ADMIN",
            },
            hasPermission: () => false,
          }}
        >
          <MemoryRouter>
            <EnquiryList />
          </MemoryRouter>
        </AuthContext.Provider>
      );
    });

    const myBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent.trim() === "My Enquiries"
    );
    expect(myBtn).toBeTruthy();

    await act(async () => {
      myBtn.click();
    });
    expect(mockList).toHaveBeenLastCalledWith(
      expect.objectContaining({ assignedTo: mongoId, page: 1 })
    );

    // Principal cannot be assigned enquiries, so My Enquiries chip is hidden
    await act(async () => {
      root.render(
        <AuthContext.Provider
          value={{
            user: {
              id: "opaque_principal",
              realId: mongoId,
              role: "PRINCIPAL",
            },
            hasPermission: () => false,
          }}
        >
          <MemoryRouter>
            <EnquiryList />
          </MemoryRouter>
        </AuthContext.Provider>
      );
    });
    const myBtnPrincipal = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent.trim() === "My Enquiries"
    );
    expect(myBtnPrincipal).toBeUndefined();
  });

  it("exposes Enquiries sidebar section on PRINCIPAL navigation and not ACCOUNTANT", () => {
    const principalEnq = navigationConfig.PRINCIPAL.sections.find(
      (s) => s.id === "principal-enquiries"
    );
    expect(principalEnq).toBeDefined();
    expect(principalEnq.items.some((i) => i.path === "/enquiries")).toBe(true);

    const accountantEnq = navigationConfig.ACCOUNTANT.sections.find(
      (s) => s.id === "principal-enquiries"
    );
    expect(accountantEnq).toBeUndefined();
  });

  it("renders Showing summary and existing Pagination controls when total pages > 1", async () => {
    mockList.mockResolvedValue({
      enquiries: [
        {
          _id: "enq-p1",
          enquiryNumber: "ENQ-202612-0010",
          fullName: "Page One Student",
          phone: "9876543210",
          status: "NEW",
          isDuplicate: false,
          source: { channel: "NOVAA_LINK" },
          createdAt: "2026-12-16T05:00:00.000Z",
        },
      ],
      pagination: { total: 25, page: 1, limit: 10, pages: 3 },
    });

    await act(async () => {
      root.render(
        <MemoryRouter>
          <EnquiryList />
        </MemoryRouter>
      );
    });

    expect(mockList).toHaveBeenCalledWith(expect.objectContaining({ page: 1, limit: 10 }));
    expect(container.querySelector('[data-testid="enquiry-pagination-summary"]').textContent).toBe(
      "Showing 1 to 10 of 25 enquiries"
    );

    const nav = container.querySelector('[aria-label="Pagination"]');
    expect(nav).toBeTruthy();
    expect(nav.textContent).toContain("Page 1 of 3");

    const nextBtn = container.querySelector('button[aria-label="Next page"]');
    expect(nextBtn).toBeTruthy();
    await act(async () => {
      nextBtn.click();
    });
    expect(mockList).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2, limit: 10 }));
  });

  it("restores filters, page, and page size from URL query params", async () => {
    mockList.mockResolvedValueOnce({
      enquiries: [
        {
          _id: "enq-p2",
          enquiryNumber: "ENQ-202612-0021",
          fullName: "Page Two Student",
          phone: "9876543210",
          status: "CONTACTED",
          isDuplicate: false,
          source: { channel: "NOVAA_LINK" },
          createdAt: "2026-12-16T05:00:00.000Z",
        },
      ],
      pagination: { total: 35, page: 2, limit: 20, pages: 2 },
    });

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/enquiries?status=CONTACTED&page=2&limit=20"]}>
          <EnquiryList />
        </MemoryRouter>
      );
    });

    expect(mockList).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: "CONTACTED", page: 2, limit: 20 })
    );
  });
});
