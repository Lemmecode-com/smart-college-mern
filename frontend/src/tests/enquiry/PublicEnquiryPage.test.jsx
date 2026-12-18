import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { mockGetPublicForm, mockGetPublicCourses, mockSubmitPublicEnquiry } = vi.hoisted(() => ({
  mockGetPublicForm: vi.fn(),
  mockGetPublicCourses: vi.fn(),
  mockSubmitPublicEnquiry: vi.fn(),
}));

vi.mock("../../api/enquiry", () => ({
  getPublicForm: (...args) => mockGetPublicForm(...args),
  getPublicCourses: (...args) => mockGetPublicCourses(...args),
  submitPublicEnquiry: (...args) => mockSubmitPublicEnquiry(...args),
}));

import PublicEnquiryPage from "../../pages/public/PublicEnquiryPage";
import PublicEnquiryFormContainer from "../../components/enquiry/PublicEnquiryFormContainer";
import { isPublicRoutePath } from "../../auth/AuthContext";

const SAMPLE_PUBLIC_FORM = {
  collegeName: "Alpha College",
  title: "Admissions 2027",
  description: "Apply now",
  honeypotFieldName: "_hp_website",
  formToken: "tok-abc-123",
  fields: [
    {
      fieldId: "f1",
      key: "fullName",
      type: "text",
      label: "Full Name",
      placeholder: "Name",
      required: true,
      options: [],
    },
    {
      fieldId: "f2",
      key: "email",
      type: "email",
      label: "Email Address",
      placeholder: "Email",
      required: true,
      options: [],
    },
  ],
};

function setNativeInput(input, value) {
  const proto = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    "value"
  );
  proto.set.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function renderPage(code = "novaa01") {
  return (
    <MemoryRouter initialEntries={[`/enquiry/${code}`]}>
      <Routes>
        <Route path="/enquiry/:collegeCode" element={<PublicEnquiryPage />} />
      </Routes>
    </MemoryRouter>
  );
}

describe("PublicEnquiryPage & isPublicRoutePath (#615 Step 5)", () => {
  let container;
  let root;
  const origHref = window.location.href;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.clearAllMocks();
    window.history.replaceState(
      {},
      "",
      "/enquiry/novaa01?utm_source=google&utm_medium=cpc&utm_campaign=fall&secret=dropme"
    );
    mockGetPublicForm.mockResolvedValue(SAMPLE_PUBLIC_FORM);
    mockGetPublicCourses.mockResolvedValue([]);
    mockSubmitPublicEnquiry.mockResolvedValue({
      enquiryNumber: "ENQ-202612-0007",
      message: "Thank you. Your enquiry has been submitted.",
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    window.history.replaceState({}, "", origHref);
  });

  it("loads and renders form with college name and document title", async () => {
    await act(async () => {
      root.render(renderPage());
    });

    expect(container.textContent).toContain("Alpha College");
    expect(container.textContent).toContain("Admissions 2027");
    expect(document.title).toBe("Alpha College - Enquiry");
    expect(container.querySelector('input[name="fullName"]')).toBeTruthy();
  });

  it("shows friendly unavailable message when form is disabled", async () => {
    mockGetPublicForm.mockRejectedValueOnce({
      response: {
        status: 403,
        data: { code: "ENQUIRY_FORM_DISABLED", message: "Internal technical msg" },
      },
    });

    await act(async () => {
      root.render(renderPage());
    });

    const box = container.querySelector('[data-testid="enquiry-unavailable"]');
    expect(box).toBeTruthy();
    expect(box.textContent).toContain("Enquiry Form Not Available");
    expect(box.textContent).not.toContain("ENQUIRY_FORM_DISABLED");
  });

  it("shows required errors on empty submit and maps 422 server field errors", async () => {
    await act(async () => {
      root.render(renderPage());
    });

    const form = container.querySelector("form");
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(mockSubmitPublicEnquiry).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Full Name is required");

    mockSubmitPublicEnquiry.mockRejectedValueOnce({
      response: {
        status: 422,
        data: {
          code: "VALIDATION_ERROR",
          error: { data: { errors: { email: "Please enter a valid email address" } } },
        },
      },
    });

    await act(async () => {
      setNativeInput(container.querySelector('input[name="fullName"]'), "Neha");
      setNativeInput(container.querySelector('input[name="email"]'), "bad");
    });
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(mockSubmitPublicEnquiry).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Please enter a valid email address");

    await act(async () => {
      setNativeInput(container.querySelector('input[name="email"]'), "neha@domain.com");
    });
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(mockSubmitPublicEnquiry).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("Please enter a valid email address");
  });

  it("submits with NOVAA_LINK, formToken, UTMs without extra params, prevents double submit, and shows enquiryNumber", async () => {
    let resolveSubmit;
    mockSubmitPublicEnquiry.mockImplementationOnce(
      () =>
        new Promise((res) => {
          resolveSubmit = res;
        })
    );

    await act(async () => {
      root.render(renderPage());
    });

    await act(async () => {
      setNativeInput(container.querySelector('input[name="fullName"]'), "Neha Kulkarni");
      setNativeInput(container.querySelector('input[name="email"]'), "neha@test.com");
    });

    const form = container.querySelector("form");
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(mockSubmitPublicEnquiry).toHaveBeenCalledTimes(1);
    const [, sentPayload] = mockSubmitPublicEnquiry.mock.calls[0];
    expect(sentPayload.formToken).toBe("tok-abc-123");
    expect(sentPayload._hp_website).toBe("");
    expect(sentPayload.source.channel).toBe("NOVAA_LINK");
    expect(sentPayload.source.utmSource).toBe("google");
    expect(sentPayload.source.utmMedium).toBe("cpc");
    expect(sentPayload.source.utmCampaign).toBe("fall");
    expect(sentPayload.source.landingUrl).toContain("utm_source=google");
    expect(sentPayload.source.landingUrl).not.toContain("secret=dropme");

    await act(async () => {
      resolveSubmit({
        enquiryNumber: "ENQ-202612-0007",
        message: "Thank you. Your enquiry has been submitted.",
      });
    });

    expect(container.querySelector('[data-testid="enquiry-success"]').textContent).toContain(
      "ENQ-202612-0007"
    );
  });

  it("isPublicRoutePath matches /enquiry/abc and keeps /register/abc working", () => {
    expect(isPublicRoutePath("/enquiry/abc")).toBe(true);
    expect(isPublicRoutePath("/register/abc")).toBe(true);
    expect(isPublicRoutePath("/enquiries")).toBe(false);
  });

  it("shows Refresh Form action on 400/ENQUIRY_SPAM_SUSPECTED and preserves typed values", async () => {
    mockSubmitPublicEnquiry.mockRejectedValueOnce({
      response: {
        status: 400,
        data: {
          code: "ENQUIRY_SPAM_SUSPECTED",
          message: "Please wait a moment and try submitting again.",
        },
      },
    });
    mockGetPublicForm
      .mockResolvedValueOnce(SAMPLE_PUBLIC_FORM)
      .mockResolvedValueOnce({ ...SAMPLE_PUBLIC_FORM, formToken: "tok-refreshed-456" });

    await act(async () => {
      root.render(renderPage());
    });

    await act(async () => {
      setNativeInput(container.querySelector('input[name="fullName"]'), "Priya Rao");
      setNativeInput(container.querySelector('input[name="email"]'), "priya@test.com");
    });

    const form = container.querySelector("form");
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(container.textContent).toContain("Please wait a moment and try submitting again.");
    const refreshBtn = container.querySelector('[data-testid="refresh-form-token-btn"]');
    expect(refreshBtn).toBeTruthy();

    await act(async () => {
      refreshBtn.click();
    });

    expect(mockGetPublicForm).toHaveBeenCalledTimes(2);
    expect(container.querySelector('input[name="fullName"]').value).toBe("Priya Rao");
    expect(container.querySelector('input[name="email"]').value).toBe("priya@test.com");

    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(mockSubmitPublicEnquiry).toHaveBeenLastCalledWith(
      "novaa01",
      expect.objectContaining({ formToken: "tok-refreshed-456" })
    );
  });

  it("does not render unused collegeLogo img branch even if API payload includes logo", async () => {
    mockGetPublicForm.mockResolvedValueOnce({
      ...SAMPLE_PUBLIC_FORM,
      collegeLogo: "https://example.com/logo.png",
    });

    await act(async () => {
      root.render(renderPage());
    });

    expect(container.querySelector("img")).toBeNull();
  });

  it("sends embedDomain from document.referrer origin for EXTERNAL_EMBED only and omits it when invalid or NOVAA_LINK", async () => {
    const origReferrerDesc = Object.getOwnPropertyDescriptor(
      Document.prototype,
      "referrer"
    );
    const setReferrer = (val) => {
      Object.defineProperty(document, "referrer", {
        configurable: true,
        get: () => val,
      });
    };

    try {
      // 1. Valid HTTPS referrer for EXTERNAL_EMBED
      setReferrer("https://Partner.Example.edu:8443/admissions/apply?ref=banner");
      await act(async () => {
        root.render(
          <PublicEnquiryFormContainer
            collegeCode="novaa01"
            sourceChannel="EXTERNAL_EMBED"
          />
        );
      });
      await act(async () => {
        setNativeInput(container.querySelector('input[name="fullName"]'), "Asha");
        setNativeInput(container.querySelector('input[name="email"]'), "asha@test.com");
      });
      await act(async () => {
        container
          .querySelector("form")
          .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });
      let [, payload] = mockSubmitPublicEnquiry.mock.calls.at(-1);
      expect(payload.source.channel).toBe("EXTERNAL_EMBED");
      expect(payload.source.embedDomain).toBe("https://partner.example.edu:8443");

      // 2. Empty or invalid referrer omits embedDomain
      setReferrer("not-a-valid-url");
      await act(async () => {
        root.render(
          <PublicEnquiryFormContainer
            collegeCode="novaa01"
            sourceChannel="EXTERNAL_EMBED"
            key="invalid-ref"
          />
        );
      });
      await act(async () => {
        setNativeInput(container.querySelector('input[name="fullName"]'), "Asha");
        setNativeInput(container.querySelector('input[name="email"]'), "asha@test.com");
      });
      await act(async () => {
        container
          .querySelector("form")
          .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });
      [, payload] = mockSubmitPublicEnquiry.mock.calls.at(-1);
      expect(Object.prototype.hasOwnProperty.call(payload.source, "embedDomain")).toBe(false);

      // 3. NOVAA_LINK omits embedDomain even when document.referrer exists
      setReferrer("https://google.com/search?q=college");
      await act(async () => {
        root.render(
          <PublicEnquiryFormContainer
            collegeCode="novaa01"
            sourceChannel="NOVAA_LINK"
            key="novaa-link"
          />
        );
      });
      await act(async () => {
        setNativeInput(container.querySelector('input[name="fullName"]'), "Asha");
        setNativeInput(container.querySelector('input[name="email"]'), "asha@test.com");
      });
      await act(async () => {
        container
          .querySelector("form")
          .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });
      [, payload] = mockSubmitPublicEnquiry.mock.calls.at(-1);
      expect(Object.prototype.hasOwnProperty.call(payload.source, "embedDomain")).toBe(false);
    } finally {
      if (origReferrerDesc) {
        Object.defineProperty(document, "referrer", origReferrerDesc);
      } else {
        delete document.referrer;
      }
    }
  });

  it("supports copying reference number and submitting another enquiry with a fresh form token", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const origClipboard = navigator.clipboard;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    mockGetPublicForm
      .mockResolvedValueOnce(SAMPLE_PUBLIC_FORM)
      .mockResolvedValueOnce({ ...SAMPLE_PUBLIC_FORM, formToken: "tok-next-789" });
    mockSubmitPublicEnquiry.mockResolvedValueOnce({
      enquiryNumber: "ENQ-2026-0099",
      message: "Thank you. Your enquiry has been submitted.",
    });

    try {
      await act(async () => {
        root.render(renderPage());
      });

      await act(async () => {
        setNativeInput(container.querySelector('input[name="fullName"]'), "Rohan Patil");
        setNativeInput(container.querySelector('input[name="email"]'), "rohan@test.com");
      });

      await act(async () => {
        container
          .querySelector("form")
          .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });

      expect(container.querySelector('[data-testid="enquiry-success"]')).toBeTruthy();

      const copyBtn = container.querySelector('[data-testid="copy-ref-btn"]');
      expect(copyBtn).toBeTruthy();
      await act(async () => {
        copyBtn.click();
      });
      expect(writeText).toHaveBeenCalledWith("ENQ-2026-0099");
      expect(copyBtn.textContent).toContain("Copied");

      const anotherBtn = container.querySelector('[data-testid="submit-another-btn"]');
      expect(anotherBtn).toBeTruthy();
      await act(async () => {
        anotherBtn.click();
      });

      expect(mockGetPublicForm).toHaveBeenCalledTimes(2);
      expect(container.querySelector('[data-testid="enquiry-success"]')).toBeNull();
      expect(container.querySelector('input[name="fullName"]').value).toBe("");
      expect(container.querySelector('input[name="email"]').value).toBe("");
    } finally {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: origClipboard,
      });
    }
  });

  it("shows friendly quick-submit fallback when 400 occurs within 3.5s without server message", async () => {
    mockGetPublicForm.mockResolvedValueOnce(SAMPLE_PUBLIC_FORM);
    mockSubmitPublicEnquiry.mockRejectedValueOnce({
      response: {
        status: 400,
        data: { code: "ENQUIRY_SPAM_SUSPECTED" },
      },
    });

    await act(async () => {
      root.render(renderPage());
    });

    await act(async () => {
      setNativeInput(container.querySelector('input[name="fullName"]'), "Maya Deshmukh");
      setNativeInput(container.querySelector('input[name="email"]'), "maya@test.com");
    });

    await act(async () => {
      container
        .querySelector("form")
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(container.textContent).toContain(
      "Submitted too quickly. Please wait a moment and try again, or refresh the form below."
    );
    expect(
      container.querySelector('[data-testid="refresh-form-token-btn"]')
    ).toBeTruthy();
  });
});
