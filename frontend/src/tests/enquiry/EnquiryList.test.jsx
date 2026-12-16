import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { mockList, mockStats, mockStaffOptions } = vi.hoisted(() => ({
  mockList: vi.fn(),
  mockStats: vi.fn(),
  mockStaffOptions: vi.fn(),
}));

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
}));

import EnquiryList from "../../pages/dashboard/College-Admin/EnquiryList";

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
    mockList.mockResolvedValue({
      enquiries: [
        {
          _id: "enq-1",
          enquiryNumber: "ENQ-202612-0001",
          fullName: "Rohan Mehta",
          email: "rohan@test.com",
          phone: "9876543210",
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
    expect(container.textContent).toContain("Anita Sharma");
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
});
