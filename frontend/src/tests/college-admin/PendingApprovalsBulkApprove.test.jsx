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
  default: () => <div data-testid="pagination" />,
}));

vi.mock("../../components/StandardListView/StandardListView", () => ({
  default: ({ title, data }) => (
    <div data-testid="standard-list-view">
      <span>{title}</span>
      <span>{data?.length || 0}</span>
    </div>
  ),
}));

vi.mock("../../components/ConfirmModal", () => ({
  default: ({ isOpen, onConfirm, title, confirmText }) =>
    isOpen ? (
      <div data-testid="confirm-modal">
        <span>{title}</span>
        <button type="button" onClick={onConfirm}>
          {confirmText || "Confirm"}
        </button>
      </div>
    ) : null,
}));

vi.mock("../../hooks/useRole", () => ({
  default: () => ({
    canEdit: () => true,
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
});
