import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("../../api/enquiry", () => ({
  getPublicForm: vi.fn(),
  getPublicCourses: vi.fn(),
  submitPublicEnquiry: vi.fn(),
}));

vi.mock("../../components/enquiry/PublicEnquiryFormContainer", () => ({
  default: function MockPublicEnquiryFormContainer({
    collegeCode,
    sourceChannel,
    onHeightChange,
  }) {
    React.useEffect(() => {
      onHeightChange?.();
    }, [onHeightChange]);

    return (
      <div data-testid="mock-form-container">
        <h2>Enquiry Form for {collegeCode}</h2>
        <span data-testid="source-channel">{sourceChannel}</span>
      </div>
    );
  },
}));

import EmbedEnquiryPage from "../../pages/public/EmbedEnquiryPage";
import { isPublicRoutePath } from "../../auth/AuthContext";

describe("EmbedEnquiryPage", () => {
  let container;
  let root;
  let resizeCallback;
  const mockObserve = vi.fn();
  const mockDisconnect = vi.fn();
  const originalResizeObserver = globalThis.ResizeObserver;
  const originalParent = window.parent;
  const mockPostMessage = vi.fn();
  let scrollHeightDesc;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mockPostMessage.mockClear();
    mockObserve.mockClear();
    mockDisconnect.mockClear();
    resizeCallback = null;

    globalThis.ResizeObserver = class MockResizeObserver {
      constructor(cb) {
        resizeCallback = cb;
      }
      observe(...args) {
        mockObserve(...args);
      }
      disconnect(...args) {
        mockDisconnect(...args);
      }
    };

    Object.defineProperty(window, "parent", {
      configurable: true,
      value: { postMessage: mockPostMessage },
    });

    scrollHeightDesc = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "scrollHeight"
    );
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
      configurable: true,
      value: 520,
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    globalThis.ResizeObserver = originalResizeObserver;
    Object.defineProperty(window, "parent", {
      configurable: true,
      value: originalParent,
    });
    if (scrollHeightDesc) {
      Object.defineProperty(HTMLElement.prototype, "scrollHeight", scrollHeightDesc);
    } else {
      delete HTMLElement.prototype.scrollHeight;
    }
  });

  const renderEmbed = (path = "/embed/enquiry/testcol") =>
    act(async () => {
      root.render(
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route
              path="/embed/enquiry/:collegeCode"
              element={<EmbedEnquiryPage />}
            />
          </Routes>
        </MemoryRouter>
      );
    });

  it("renders without layout and passes sourceChannel EXTERNAL_EMBED", async () => {
    await renderEmbed();

    const pageEl = container.querySelector('[data-testid="embed-enquiry-page"]');
    const formEl = container.querySelector('[data-testid="mock-form-container"]');
    const channelEl = container.querySelector('[data-testid="source-channel"]');

    expect(pageEl).toBeTruthy();
    expect(pageEl.className).toContain("p-2");
    expect(pageEl.style.minHeight).toBe("");
    expect(formEl).toBeTruthy();
    expect(channelEl.textContent).toBe("EXTERNAL_EMBED");
    expect(container.textContent).toContain("Enquiry Form for testcol");
    expect(container.querySelector('[data-testid="enquiry-unavailable"]')).toBeNull();
  });

  it("posts height message on load and on ResizeObserver / window resize", async () => {
    await renderEmbed();

    expect(mockPostMessage).toHaveBeenCalledWith(
      { type: "novaa-enquiry-height", height: 520 },
      "*"
    );
    expect(mockObserve).toHaveBeenCalled();

    mockPostMessage.mockClear();
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
      configurable: true,
      value: 640,
    });

    act(() => {
      resizeCallback?.();
    });

    expect(mockPostMessage).toHaveBeenCalledWith(
      { type: "novaa-enquiry-height", height: 640 },
      "*"
    );

    mockPostMessage.mockClear();
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
      configurable: true,
      value: 710,
    });

    act(() => {
      window.dispatchEvent(new Event("resize"));
    });

    expect(mockPostMessage).toHaveBeenCalledWith(
      { type: "novaa-enquiry-height", height: 710 },
      "*"
    );
  });

  it("falls back cleanly when ResizeObserver is undefined and adds no message listener", async () => {
    globalThis.ResizeObserver = undefined;
    const addEventListenerSpy = vi.spyOn(window, "addEventListener");

    await renderEmbed();

    const messageListeners = addEventListenerSpy.mock.calls.filter(
      ([event]) => event === "message"
    );
    expect(messageListeners.length).toBe(0);
    expect(mockPostMessage).toHaveBeenCalledWith(
      { type: "novaa-enquiry-height", height: 520 },
      "*"
    );

    addEventListenerSpy.mockRestore();
  });
});

describe("isPublicRoutePath", () => {
  it("matches embed and public enquiry routes while protecting internal routes", () => {
    expect(isPublicRoutePath("/embed/enquiry/abc")).toBe(true);
    expect(isPublicRoutePath("/embed/enquiry/")).toBe(true);
    expect(isPublicRoutePath("/enquiry/abc")).toBe(true);
    expect(isPublicRoutePath("/register/abc")).toBe(true);
    expect(isPublicRoutePath("/dashboard")).toBe(false);
    expect(isPublicRoutePath("/enquiries")).toBe(false);
  });
});
