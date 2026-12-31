import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import StudentRegister from "../../pages/auth/StudentRegister";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const mockNavigate = vi.fn();
vi.mock("react-router-dom", () => ({
  useParams: () => ({ collegeCode: "aes001" }),
  useNavigate: () => mockNavigate,
}));

const { mockPublicGet } = vi.hoisted(() => ({
  mockPublicGet: vi.fn(),
}));

vi.mock("axios", () => ({
  default: {
    create: () => ({
      get: (...args) => mockPublicGet(...args),
      post: vi.fn(),
      interceptors: {
        response: { use: vi.fn() },
      },
    }),
  },
}));

vi.mock("framer-motion", () => ({
  motion: {
    div: ({ children, className }) => <div className={className}>{children}</div>,
  },
  AnimatePresence: ({ children }) => <>{children}</>,
}));

vi.mock("../../components/ConfirmModal", () => ({
  default: () => null,
}));

describe("StudentRegister Setup Gate", () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.clearAllMocks();
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("hides registration form and displays closed-admissions notice when setupCompleted is false", async () => {
    mockPublicGet.mockImplementation((url) => {
      if (url === "/public/departments/aes001") {
        return Promise.resolve({
          data: {
            departments: [],
            collegeName: "Anekan't Education Society",
            collegeCode: "aes001",
            setupCompleted: false,
          },
        });
      }
      return Promise.resolve({ data: { documents: [] } });
    });

    await act(async () => {
      root.render(<StudentRegister />);
    });

    expect(container.textContent).toContain("Anekan't Education Society");
    expect(container.textContent).toContain("Admissions Not Open Yet");
    expect(container.textContent).toContain("Student registrations are currently closed");
    expect(container.querySelector("form")).toBeNull();
    expect(container.querySelector('input[name="fullName"]')).toBeNull();
  });

  it("blocks registration form and displays College Not Found when /public/departments/:collegeCode returns 404", async () => {
    mockPublicGet.mockImplementation((url) => {
      if (url === "/public/departments/aes001") {
        return Promise.reject({
          response: {
            status: 404,
            data: { message: "College not found" },
          },
        });
      }
      return Promise.resolve({ data: { documents: [] } });
    });

    await act(async () => {
      root.render(<StudentRegister />);
    });

    expect(container.textContent).toContain("College Not Found");
    expect(container.textContent).toContain("aes001");
    expect(container.querySelector("form")).toBeNull();
    expect(container.querySelector('input[name="fullName"]')).toBeNull();
  });
});
