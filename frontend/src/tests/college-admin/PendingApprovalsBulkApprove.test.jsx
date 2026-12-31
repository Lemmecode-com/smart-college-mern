import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import PendingApprovals from "../../pages/dashboard/College-Admin/PendingApprovals";
import { AuthContext } from "../../auth/AuthContext";
import api from "../../api/axios";
import { toast } from "react-toastify";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const mockNavigate = vi.fn();
vi.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
  Navigate: ({ to }) => <div data-testid="mock-navigate" data-to={to} />,
}));

vi.mock("../../api/axios", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
  },
}));

vi.mock("react-toastify", () => ({
  toast: {
    success: vi.fn(),
    warning: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

vi.mock("../../components/Loading", () => ({
  default: ({ text }) => <div data-testid="loading">{text}</div>,
}));

vi.mock("../../components/ApiError", () => ({
  default: () => <div data-testid="api-error" />,
}));

vi.mock("../../components/Breadcrumb", () => ({
  default: () => <div data-testid="breadcrumb" />,
}));

vi.mock("../../components/PageHeader", () => ({
  default: ({ title }) => <div data-testid="page-header">{title}</div>,
}));

vi.mock("../../components/Pagination", () => ({
  default: ({ page, totalPages, setPage }) => (
    <div data-testid="pagination" data-page={page} data-total-pages={totalPages}>
      {Array.from({ length: totalPages }, (_, idx) => (
        <button
          key={idx + 1}
          type="button"
          data-testid={`page-btn-${idx + 1}`}
          onClick={() => setPage(idx + 1)}
        >
          {idx + 1}
        </button>
      ))}
    </div>
  ),
}));

vi.mock("../../components/StandardListView/StandardListView", () => ({
  default: ({ title, data, selection, actions }) => (
    <div data-testid="standard-list-view">
      <span>{title}</span>
      <span>{data?.length || 0}</span>
      {data?.map((row) => (
        <div key={row._id} data-testid={`row-${row._id}`}>
          {selection?.enabled && (
            <input
              type="checkbox"
              data-testid={`row-checkbox-${row._id}`}
              checked={selection.selectedIds.has(row._id)}
              onChange={() => selection.onToggle(row._id)}
            />
          )}
          <span>{row.fullName}</span>
          {actions?.items?.map((action) => {
            const show =
              typeof action.show === "function" ? action.show(row) : action.show !== false;
            if (!show) return null;
            const disabled =
              typeof action.disabled === "function"
                ? action.disabled(row)
                : Boolean(action.disabled);
            return (
              <button
                key={action.key}
                type="button"
                data-testid={`action-${action.key}-${row._id}`}
                disabled={disabled}
                onClick={() => action.onClick?.(row)}
              >
                {action.text || action.label}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  ),
}));

vi.mock("../../components/ConfirmModal", () => ({
  default: ({ isOpen, onConfirm, title, confirmText, confirmDisabled, message }) =>
    isOpen ? (
      <div data-testid="confirm-modal">
        <span>{title}</span>
        {message && <p>{message}</p>}
        <button
          type="button"
          data-testid="confirm-modal-btn"
          disabled={Boolean(confirmDisabled)}
          onClick={onConfirm}
        >
          {confirmText || "Confirm"}
        </button>
      </div>
    ) : null,
}));

let mockCanEditStudents = true;
vi.mock("../../hooks/useRole", () => ({
  default: () => ({
    canEdit: () => mockCanEditStudents,
  }),
}));

const flushPromises = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe("PendingApprovals bulk approve toast feedback", () => {
  let container;
  let root;

  const mockAdminUser = {
    id: "admin_1",
    role: "COLLEGE_ADMIN",
    name: "College Admin",
    college_id: "col_1",
  };

  const pendingStudents = [
    {
      _id: "6b0d51b0ef3de44a117eb911",
      fullName: "Tanmay Bhatt",
      email: "tanmay@gmail.com",
      status: "PENDING",
      admissionYear: 2026,
      department_id: { name: "Computer Science and Engineering" },
      course_id: { name: "B.Tech CSE" },
      documentSummary: { status: "ALL_VERIFIED" },
    },
    {
      _id: "6b0d50d9ef3de44a117eb740",
      fullName: "Mithlesh",
      email: "mithlesh@gmail.com",
      status: "PENDING",
      admissionYear: 2026,
      department_id: { name: "Computer Science and Engineering" },
      course_id: { name: "B.Tech CSE" },
      documentSummary: { status: "ALL_VERIFIED" },
    },
  ];

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mockCanEditStudents = true;
    vi.clearAllMocks();

    api.get.mockResolvedValue({
      data: { data: pendingStudents },
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  const triggerBulkApprove = async () => {
    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: mockAdminUser }}>
          <PendingApprovals />
        </AuthContext.Provider>,
      );
    });
    await flushPromises();

    const selectAllCheckbox = container.querySelector(".select-all-checkbox");
    expect(selectAllCheckbox).toBeTruthy();

    await act(async () => {
      selectAllCheckbox.click();
    });

    const bulkApproveButton = container.querySelector(".btn-bulk-approve");
    expect(bulkApproveButton).toBeTruthy();

    await act(async () => {
      bulkApproveButton.click();
    });

    const modal = container.querySelector('[data-testid="confirm-modal"]');
    expect(modal).toBeTruthy();

    const confirmButton = modal.querySelector("button");
    await act(async () => {
      confirmButton.click();
    });
    await flushPromises();
  };

  it("does not show a '0 students approved' success toast when all selected approvals fail", async () => {
    api.post.mockResolvedValueOnce({
      data: {
        approved: [],
        failed: [
          {
            studentId: "6b0d51b0ef3de44a117eb911",
            fullName: "Tanmay Bhatt",
            reason: "No fee structure for B.Tech CSE (GEN)",
          },
          {
            studentId: "6b0d50d9ef3de44a117eb740",
            fullName: "Mithlesh",
            reason: "No fee structure for B.Tech CSE (GEN)",
          },
        ],
      },
    });

    await triggerBulkApprove();

    expect(api.post).toHaveBeenCalledWith("/students/bulk-approve", {
      studentIds: ["6b0d51b0ef3de44a117eb911", "6b0d50d9ef3de44a117eb740"],
    });
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.warning).toHaveBeenCalledWith(
      "2 failed: Tanmay Bhatt — No fee structure for B.Tech CSE (GEN); Mithlesh — No fee structure for B.Tech CSE (GEN)",
      { autoClose: 12000 },
    );
  });

  it("shows singular success toast and warning toast on partial bulk approval", async () => {
    api.post.mockResolvedValueOnce({
      data: {
        approved: [
          {
            studentId: "6b0d51b0ef3de44a117eb911",
            fullName: "Tanmay Bhatt",
            email: "tanmay@gmail.com",
          },
        ],
        failed: [
          {
            studentId: "6b0d50d9ef3de44a117eb740",
            fullName: "Mithlesh",
            reason: "Admission capacity reached",
          },
        ],
      },
    });

    await triggerBulkApprove();

    expect(toast.success).toHaveBeenCalledWith("1 student approved");
    expect(toast.warning).toHaveBeenCalledWith(
      "1 failed: Mithlesh — Admission capacity reached",
      { autoClose: 12000 },
    );
  });

  it("hides selection toolbar off READY tab and when user lacks edit permissions", async () => {
    api.get.mockImplementation((url, config) => {
      if (url === "/students/registered-summary") {
        return Promise.resolve({
          data: {
            data: {
              counts: { READY: 2, AWAITING_PAYMENT: 1, WAIVER_PENDING: 0, DISPUTE_HOLD: 0 },
              stats: { total: 3, byDepartment: {}, byCourse: {}, byYear: {} },
            },
          },
        });
      }
      if (url === "/students/registered" && config?.params?.queue === "AWAITING_PAYMENT") {
        return Promise.resolve({
          data: {
            data: [
              {
                _id: "unpaid_1",
                fullName: "Unpaid Student",
                email: "unpaid@test.com",
                status: "PENDING_PAYMENT",
                registrationFeeStatus: "PENDING_PAYMENT",
              },
            ],
            pagination: { page: 1, limit: 10, total: 1, pages: 1 },
          },
        });
      }
      return Promise.resolve({
        data: {
          data: pendingStudents,
          pagination: { page: 1, limit: 10, total: 2, pages: 1 },
        },
      });
    });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: mockAdminUser }}>
          <PendingApprovals />
        </AuthContext.Provider>,
      );
    });
    await flushPromises();

    expect(container.querySelector(".select-all-checkbox")).toBeTruthy();

    // Switch to AWAITING_PAYMENT tab -> toolbar selection must be hidden
    const awaitingTab = Array.from(container.querySelectorAll('[role="tab"]')).find((b) =>
      b.textContent.includes("Awaiting Fee Payment"),
    );
    await act(async () => {
      awaitingTab.click();
    });
    await flushPromises();

    expect(container.querySelector(".select-all-checkbox")).toBeNull();
    expect(container.querySelector(".btn-bulk-approve")).toBeNull();

    // Switch back to READY without edit permissions -> toolbar selection must stay hidden
    mockCanEditStudents = false;
    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: { ...mockAdminUser, role: "PRINCIPAL" } }}>
          <PendingApprovals />
        </AuthContext.Provider>,
      );
    });
    await flushPromises();

    const readyTab = Array.from(container.querySelectorAll('[role="tab"]')).find((b) =>
      b.textContent.includes("Ready for Review"),
    );
    await act(async () => {
      readyTab.click();
    });
    await flushPromises();

    expect(container.querySelector(".select-all-checkbox")).toBeNull();
  });

  it("merges per-page select-all across pages without wiping earlier pages and reflects header checkbox state", async () => {
    const page1Students = Array.from({ length: 10 }, (_, idx) => ({
      _id: `p1_${idx + 1}`,
      fullName: `Page1 Student ${idx + 1}`,
      email: `p1_${idx + 1}@test.com`,
      status: "PENDING",
      documentSummary: { status: "ALL_VERIFIED" },
    }));
    const page2Students = Array.from({ length: 2 }, (_, idx) => ({
      _id: `p2_${idx + 1}`,
      fullName: `Page2 Student ${idx + 1}`,
      email: `p2_${idx + 1}@test.com`,
      status: "PENDING",
      documentSummary: { status: "ALL_VERIFIED" },
    }));

    api.get.mockImplementation((url, config) => {
      if (url === "/students/registered-summary") {
        return Promise.resolve({
          data: {
            data: {
              counts: { READY: 12, AWAITING_PAYMENT: 0, WAIVER_PENDING: 0, DISPUTE_HOLD: 0 },
              stats: { total: 12, byDepartment: {}, byCourse: {}, byYear: {} },
            },
          },
        });
      }
      if (url === "/students/registered") {
        const reqPage = config?.params?.page || 1;
        return Promise.resolve({
          data: {
            data: reqPage === 2 ? page2Students : page1Students,
            pagination: { page: reqPage, limit: 10, total: 12, pages: 2, hasMore: reqPage === 1 },
          },
        });
      }
      return Promise.resolve({ data: { data: [] } });
    });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: mockAdminUser }}>
          <PendingApprovals />
        </AuthContext.Provider>,
      );
    });
    await flushPromises();

    // Select 1 student on Page 1
    await act(async () => {
      container.querySelector('[data-testid="row-checkbox-p1_1"]').click();
    });
    expect(container.querySelector(".selection-summary").textContent).toContain("1");
    expect(container.querySelector(".select-all-checkbox").checked).toBe(false);

    // Go to Page 2
    await act(async () => {
      container.querySelector('[data-testid="page-btn-2"]').click();
    });
    await flushPromises();
    expect(container.querySelector(".select-all-checkbox").checked).toBe(false);

    // Select all on Page 2 -> merges (1 + 2 = 3 selected)
    await act(async () => {
      container.querySelector(".select-all-checkbox").click();
    });
    expect(container.querySelector(".select-all-checkbox").checked).toBe(true);
    expect(container.querySelector(".selection-summary").textContent).toContain("3");

    // Toggle select-all again on Page 2 -> deselects only Page 2, preserving Page 1 (1 selected)
    await act(async () => {
      container.querySelector(".select-all-checkbox").click();
    });
    expect(container.querySelector(".select-all-checkbox").checked).toBe(false);
    expect(container.querySelector(".selection-summary").textContent).toContain("1");
  });

  it("disables bulk-approve confirm when readyForApprovalCount is 0 and excludes fee-blocked rows from ready count", async () => {
    api.get.mockResolvedValue({
      data: {
        data: [
          {
            _id: "unverified_1",
            fullName: "Unverified One",
            email: "u1@test.com",
            status: "PENDING",
            documentSummary: { status: "PENDING_VERIFICATION" },
          },
          {
            _id: "waiver_pending_doc_ok",
            fullName: "Waiver Pending",
            email: "wp@test.com",
            status: "PENDING",
            documentSummary: { status: "ALL_VERIFIED" },
            registrationPayment: { _id: "rp1", status: "INITIATED", waiver: { status: "PENDING_APPROVAL" } },
          },
        ],
      },
    });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: mockAdminUser }}>
          <PendingApprovals />
        </AuthContext.Provider>,
      );
    });
    await flushPromises();

    // Only unverified_1 is in READY tab (waiver_pending_doc_ok is excluded by isRegistrationFeeBlocked)
    expect(container.querySelector('[data-testid="row-waiver_pending_doc_ok"]')).toBeNull();

    await act(async () => {
      container.querySelector(".select-all-checkbox").click();
    });
    await act(async () => {
      container.querySelector(".btn-bulk-approve").click();
    });

    const confirmBtn = container.querySelector('[data-testid="confirm-modal-btn"]');
    expect(confirmBtn).toBeTruthy();
    expect(confirmBtn.disabled).toBe(true);
    expect(confirmBtn.textContent).toContain("Approve 0 Ready Students");
  });

  it("chunks bulk approval requests into batches of 200 and aggregates results", async () => {
    const manyStudents = Array.from({ length: 205 }, (_, idx) => ({
      _id: `bulk_${idx + 1}`,
      fullName: `Student ${idx + 1}`,
      email: `s${idx + 1}@test.com`,
      status: "PENDING",
      documentSummary: { status: "ALL_VERIFIED" },
    }));

    api.get.mockResolvedValue({
      data: { data: manyStudents },
    });

    api.post
      .mockResolvedValueOnce({
        data: {
          approved: manyStudents.slice(0, 200).map((s) => ({
            studentId: s._id,
            fullName: s.fullName,
          })),
          failed: [],
        },
      })
      .mockResolvedValueOnce({
        data: {
          approved: manyStudents.slice(200, 204).map((s) => ({
            studentId: s._id,
            fullName: s.fullName,
          })),
          failed: [{ studentId: "bulk_205", fullName: "Student 205", reason: "Capacity reached" }],
        },
      });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: mockAdminUser }}>
          <PendingApprovals />
        </AuthContext.Provider>,
      );
    });
    await flushPromises();

    // Select across 21 pages via pagination buttons
    for (let p = 1; p <= 21; p++) {
      if (p > 1) {
        await act(async () => {
          container.querySelector(`[data-testid="page-btn-${p}"]`).click();
        });
      }
      await act(async () => {
        container.querySelector(".select-all-checkbox").click();
      });
    }

    await act(async () => {
      container.querySelector(".btn-bulk-approve").click();
    });
    await act(async () => {
      container.querySelector('[data-testid="confirm-modal-btn"]').click();
    });
    await flushPromises();

    expect(api.post).toHaveBeenCalledTimes(2);
    expect(api.post.mock.calls[0][1].studentIds).toHaveLength(200);
    expect(api.post.mock.calls[1][1].studentIds).toHaveLength(5);
    expect(toast.success).toHaveBeenCalledWith("204 students approved");
    expect(toast.warning).toHaveBeenCalledWith(
      "1 failed: Student 205 — Capacity reached",
      { autoClose: 12000 },
    );
  });

  it("prunes stale selections on search and single approve, and clamps page after last item on page 2 is approved", async () => {
    const page1 = Array.from({ length: 10 }, (_, idx) => ({
      _id: `c1_${idx + 1}`,
      fullName: `Alpha ${idx + 1}`,
      email: `alpha${idx + 1}@test.com`,
      status: "PENDING",
      documentSummary: { status: "ALL_VERIFIED" },
    }));
    let page2Present = true;
    const page2Item = {
      _id: "c2_1",
      fullName: "Zeta Last",
      email: "zeta@test.com",
      status: "PENDING",
      documentSummary: { status: "ALL_VERIFIED" },
    };

    api.put.mockResolvedValue({ data: { message: "Approved", emailDelivered: true } });
    api.get.mockImplementation((url, config) => {
      if (url === "/students/registered-summary") {
        return Promise.resolve({
          data: {
            data: {
              counts: { READY: page2Present ? 11 : 10, AWAITING_PAYMENT: 0, WAIVER_PENDING: 0, DISPUTE_HOLD: 0 },
              stats: { total: page2Present ? 11 : 10, byDepartment: {}, byCourse: {}, byYear: {} },
            },
          },
        });
      }
      if (url === "/students/registered") {
        const reqPage = config?.params?.page || 1;
        const total = page2Present ? 11 : 10;
        const pages = page2Present ? 2 : 1;
        return Promise.resolve({
          data: {
            data: reqPage === 2 && page2Present ? [page2Item] : page1,
            pagination: { page: reqPage, limit: 10, total, pages, hasMore: reqPage < pages },
          },
        });
      }
      return Promise.resolve({ data: { data: [] } });
    });

    await act(async () => {
      root.render(
        <AuthContext.Provider value={{ user: mockAdminUser }}>
          <PendingApprovals />
        </AuthContext.Provider>,
      );
    });
    await flushPromises();

    // Select c1_1 on Page 1, then navigate to Page 2 and select c2_1
    await act(async () => {
      container.querySelector('[data-testid="row-checkbox-c1_1"]').click();
    });
    await act(async () => {
      container.querySelector('[data-testid="page-btn-2"]').click();
    });
    await flushPromises();
    await act(async () => {
      container.querySelector('[data-testid="row-checkbox-c2_1"]').click();
    });
    expect(container.querySelector(".selection-summary").textContent).toContain("2");

    // Approve c2_1 (the only item on Page 2) -> selection prunes c2_1 and page clamps to 1
    page2Present = false;
    await act(async () => {
      container.querySelector('[data-testid="action-approve-c2_1"]').click();
    });
    await act(async () => {
      container.querySelector('[data-testid="confirm-modal-btn"]').click();
    });
    await flushPromises();

    expect(api.put).toHaveBeenCalledWith("/students/c2_1/approve");
    expect(container.querySelector('[data-testid="pagination"]')).toBeNull();
    expect(container.querySelector(".selection-summary").textContent).toContain("1");

    // Typing a search query that doesn't match Alpha 1 prunes c1_1 from selection
    const searchInput = container.querySelector('input[aria-label="Search pending students"]');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      ).set;
      setter.call(searchInput, "NonMatchingQuery");
      searchInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.querySelector(".selection-summary")).toBeNull();
  });
});
