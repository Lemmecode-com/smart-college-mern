import React, { useState, useEffect, useCallback, useRef } from "react";
import { Card, Alert, Button, Placeholder } from "react-bootstrap";
import {
  FaCheckCircle,
  FaExclamationCircle,
  FaCopy,
  FaCheck,
} from "react-icons/fa";
import DynamicEnquiryForm from "./DynamicEnquiryForm";
import { validateEnquiryFields } from "./enquiryValidation";
import "./enquiryTheme.css";
import {
  getPublicForm,
  getPublicCourses,
  submitPublicEnquiry,
} from "../../api/enquiry";

const UTM_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
];

const extractEmbedDomain = (referrer) => {
  if (typeof referrer !== "string" || !referrer.trim()) return "";
  try {
    const parsed = new URL(referrer.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return "";
    }
    return `${parsed.protocol}//${parsed.hostname}${parsed.port ? `:${parsed.port}` : ""}`;
  } catch {
    return "";
  }
};

const extractAttribution = (sourceChannel) => {
  const search = typeof window !== "undefined" ? window.location.search : "";
  const href = typeof window !== "undefined" ? window.location.href : "";
  const params = new URLSearchParams(search || "");

  const utmSource = params.get("utm_source") || "";
  const utmMedium = params.get("utm_medium") || "";
  const utmCampaign = params.get("utm_campaign") || "";
  const utmTerm = params.get("utm_term") || "";
  const utmContent = params.get("utm_content") || "";

  let landingUrl = "";
  if (href) {
    try {
      const parsed = new URL(href);
      const utmOnly = new URLSearchParams();
      UTM_KEYS.forEach((key) => {
        const val = parsed.searchParams.get(key);
        if (val) utmOnly.set(key, val);
      });
      const qs = utmOnly.toString();
      landingUrl = `${parsed.origin}${parsed.pathname}${qs ? `?${qs}` : ""}`;
    } catch {
      landingUrl = "";
    }
  }

  const referrer =
    typeof document !== "undefined" ? document.referrer || "" : "";

  const channel = sourceChannel || "NOVAA_LINK";
  const attribution = {
    channel,
    utmSource,
    utmMedium,
    utmCampaign,
    utmTerm,
    utmContent,
    referrer,
    landingUrl,
  };

  if (channel === "EXTERNAL_EMBED") {
    const embedDomain = extractEmbedDomain(referrer);
    if (embedDomain) {
      attribution.embedDomain = embedDomain;
    }
  }

  return attribution;
};

export default function PublicEnquiryFormContainer({
  collegeCode,
  sourceChannel = "NOVAA_LINK",
  onHeightChange,
  onFormLoaded,
}) {
  const [formData, setFormData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [loadError, setLoadError] = useState("");

  const [values, setValues] = useState({});
  const [honeypotValue, setHoneypotValue] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState("");
  const [needsTokenRefresh, setNeedsTokenRefresh] = useState(false);
  const [refreshingToken, setRefreshingToken] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  const [submittedResult, setSubmittedResult] = useState(null);
  const [copiedRef, setCopiedRef] = useState(false);
  const containerRef = useRef(null);
  const formLoadedAtRef = useRef(Date.now());
  const copyTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const loadForm = useCallback(async () => {
    if (!collegeCode) {
      setUnavailable(true);
      setLoading(false);
      return;
    }
    setLoading(true);
    setUnavailable(false);
    setLoadError("");
    try {
      const data = await getPublicForm(collegeCode);
      setFormData(data);
      formLoadedAtRef.current = Date.now();
      onFormLoaded?.({
        collegeName: data?.collegeName || "",
      });
    } catch (err) {
      const status = err?.response?.status;
      const code = err?.response?.data?.code;
      if (
        status === 404 ||
        status === 403 ||
        code === "ENQUIRY_FORM_DISABLED" ||
        code === "COLLEGE_INACTIVE" ||
        code === "COLLEGE_NOT_FOUND"
      ) {
        setUnavailable(true);
      } else {
        setLoadError("Unable to load the enquiry form right now. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  }, [collegeCode, onFormLoaded]);

  useEffect(() => {
    loadForm();
  }, [loadForm]);

  useEffect(() => {
    onHeightChange?.();
  }, [loading, unavailable, loadError, submittedResult, formData, submitError, fieldErrors, onHeightChange]);

  const handleFieldChange = (key, value) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    if (fieldErrors[key]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
    if (submitError) setSubmitError("");
  };

  const refreshFormToken = async () => {
    if (!collegeCode || refreshingToken) return;
    setRefreshingToken(true);
    try {
      const data = await getPublicForm(collegeCode);
      setFormData(data);
      formLoadedAtRef.current = Date.now();
      setNeedsTokenRefresh(false);
      setSubmitError("");
    } catch {
      setSubmitError("Unable to refresh the form right now. Please try again.");
    } finally {
      setRefreshingToken(false);
    }
  };

  const handleLoadCourses = useCallback(
    (departmentId) => getPublicCourses(collegeCode, departmentId),
    [collegeCode]
  );

  const handleSubmit = async (currentValues) => {
    if (submitLockRef.current || submitting || !formData) return;

    const enabledFields = (formData.fields || []).filter(
      (f) => f && f.enabled !== false
    );
    const clientErrors = validateEnquiryFields(enabledFields, currentValues);
    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors);
      return;
    }

    submitLockRef.current = true;
    setSubmitting(true);
    setSubmitError("");
    setNeedsTokenRefresh(false);
    setFieldErrors({});

    try {
      const payload = {
        formToken: formData.formToken,
        source: extractAttribution(sourceChannel),
      };

      if (formData.honeypotFieldName) {
        payload[formData.honeypotFieldName] = honeypotValue;
      }

      for (const f of enabledFields) {
        const val = currentValues[f.key];
        if (val !== undefined && val !== null && val !== "") {
          payload[f.key] = val;
        }
      }

      const result = await submitPublicEnquiry(collegeCode, payload);
      setSubmittedResult(result);
      containerRef.current?.scrollIntoView?.({
        behavior: "smooth",
        block: "start",
      });
    } catch (err) {
      const status = err?.response?.status;
      const code = err?.response?.data?.code;
      if (status === 422) {
        const serverErrors =
          err?.response?.data?.error?.data?.errors ||
          err?.response?.data?.data?.errors ||
          err?.response?.data?.details?.errors ||
          err?.response?.data?.details ||
          {};
        setFieldErrors(serverErrors);
        setSubmitError("Please review the highlighted fields below.");
      } else if (status === 429 || code === "RATE_LIMIT_EXCEEDED") {
        setSubmitError("Too many attempts, please try again later.");
        containerRef.current?.scrollIntoView?.({
          behavior: "smooth",
          block: "start",
        });
      } else if (
        status === 403 ||
        status === 404 ||
        code === "ENQUIRY_FORM_DISABLED" ||
        code === "COLLEGE_INACTIVE"
      ) {
        setUnavailable(true);
      } else if (status === 400 || code === "ENQUIRY_SPAM_SUSPECTED") {
        const serverMessage =
          err?.response?.data?.message || err?.response?.data?.error?.message;
        const submittedFast = Date.now() - formLoadedAtRef.current < 3500;
        setSubmitError(
          serverMessage ||
            (submittedFast
              ? "Submitted too quickly. Please wait a moment and try again, or refresh the form below."
              : "Your form session could not be verified or has expired. Please refresh the form token and try submitting again.")
        );
        setNeedsTokenRefresh(true);
        containerRef.current?.scrollIntoView?.({
          behavior: "smooth",
          block: "start",
        });
      } else {
        setSubmitError(
          "We could not submit your enquiry right now. Please refresh the page and try again."
        );
        containerRef.current?.scrollIntoView?.({
          behavior: "smooth",
          block: "start",
        });
      }
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <Card
        className="enq-public-card"
        data-testid="enquiry-loading-skeleton"
        role="status"
        aria-label="Loading enquiry form"
      >
        <Card.Body className="p-3 p-sm-4">
          <Placeholder as="h4" animation="glow" className="mb-3">
            <Placeholder xs={6} />
          </Placeholder>
          <Placeholder as="p" animation="glow" className="mb-4">
            <Placeholder xs={9} />
          </Placeholder>
          <Placeholder as="div" animation="glow">
            <Placeholder xs={12} className="mb-3" style={{ height: "38px" }} />
            <Placeholder xs={12} className="mb-3" style={{ height: "38px" }} />
            <Placeholder xs={12} style={{ height: "38px" }} />
          </Placeholder>
        </Card.Body>
      </Card>
    );
  }

  if (unavailable) {
    return (
      <Card
        className="enq-public-card text-center"
        data-testid="enquiry-unavailable"
        role="alert"
      >
        <Card.Body className="p-4 p-md-5">
          <FaExclamationCircle size={40} className="text-secondary mb-3" aria-hidden="true" />
          <h5 className="fw-bold mb-2" style={{ color: "#0f3a4a" }}>
            Enquiry Form Not Available
          </h5>
          <p className="text-muted mb-0">
            This college is not currently accepting online enquiries. Please check
            back later or contact the college admissions office directly.
          </p>
        </Card.Body>
      </Card>
    );
  }

  if (loadError || !formData) {
    return (
      <Card className="enq-public-card text-center">
        <Card.Body className="p-4">
          <Alert variant="warning" className="mb-3">
            {loadError || "Enquiry form could not be loaded."}
          </Alert>
          <Button className="enq-btn-primary" onClick={loadForm}>
            Try Again
          </Button>
        </Card.Body>
      </Card>
    );
  }

  const handleCopyReference = async () => {
    const refNumber = submittedResult?.enquiryNumber;
    if (!refNumber) return;
    try {
      await navigator.clipboard?.writeText(refNumber);
    } catch {
      // Clipboard write may be unavailable in restricted contexts
    }
    setCopiedRef(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedRef(false), 2000);
  };

  const handleSubmitAnother = () => {
    setSubmittedResult(null);
    setValues({});
    setHoneypotValue("");
    setFieldErrors({});
    setSubmitError("");
    setNeedsTokenRefresh(false);
    setCopiedRef(false);
    loadForm();
  };

  if (submittedResult) {
    return (
      <Card
        ref={containerRef}
        className="enq-public-card text-center"
        data-testid="enquiry-success"
        role="status"
        aria-live="polite"
      >
        <Card.Body className="p-4 p-md-5">
          <FaCheckCircle size={48} className="text-success mb-3" aria-hidden="true" />
          <h4 className="fw-bold mb-2" style={{ color: "#0f3a4a" }}>
            Enquiry Submitted
          </h4>
          <p className="text-muted mb-3">
            {submittedResult.message ||
              "Thank you. Your enquiry has been submitted."}
          </p>
          {submittedResult.enquiryNumber && (
            <div
              className="d-inline-block px-4 py-3 rounded-3"
              style={{
                background: "#f0f9fc",
                border: "1px solid #b6e3f4",
                borderLeft: "4px solid #3db5e6",
              }}
            >
              <span className="small text-muted d-block fw-semibold">
                Reference Number
              </span>
              <div className="d-flex align-items-center justify-content-center gap-2 mt-1">
                <strong
                  className="fs-5 font-monospace"
                  style={{ color: "#0f3a4a" }}
                >
                  {submittedResult.enquiryNumber}
                </strong>
                <Button
                  type="button"
                  size="sm"
                  variant={copiedRef ? "success" : "outline-secondary"}
                  className="d-inline-flex align-items-center gap-1 py-1 px-2"
                  onClick={handleCopyReference}
                  aria-label="Copy reference number"
                  data-testid="copy-ref-btn"
                >
                  {copiedRef ? (
                    <>
                      <FaCheck size={11} aria-hidden="true" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <FaCopy size={11} aria-hidden="true" />
                      <span>Copy</span>
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}
          <div className="mt-4">
            <Button
              type="button"
              variant="outline-secondary"
              size="sm"
              onClick={handleSubmitAnother}
              data-testid="submit-another-btn"
            >
              Submit another enquiry
            </Button>
          </div>
        </Card.Body>
      </Card>
    );
  }

  return (
    <Card ref={containerRef} className="enq-public-card">
      <Card.Body className="p-3 p-md-4">
        {submitError && (
          <Alert
            variant="danger"
            dismissible
            onClose={() => {
              setSubmitError("");
              setNeedsTokenRefresh(false);
            }}
            className="mb-3"
          >
            <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
              <span>{submitError}</span>
              {needsTokenRefresh && (
                <Button
                  size="sm"
                  variant="outline-danger"
                  onClick={refreshFormToken}
                  disabled={refreshingToken}
                  data-testid="refresh-form-token-btn"
                >
                  {refreshingToken ? "Refreshing..." : "Refresh Form"}
                </Button>
              )}
            </div>
          </Alert>
        )}

        <DynamicEnquiryForm
          title={formData.title}
          description={formData.description}
          fields={formData.fields || []}
          values={values}
          onChange={handleFieldChange}
          errors={fieldErrors}
          onSubmit={handleSubmit}
          submitting={submitting}
          honeypotName={formData.honeypotFieldName || ""}
          honeypotValue={honeypotValue}
          onHoneypotChange={setHoneypotValue}
          departments={formData.departments || []}
          loadCourses={handleLoadCourses}
        />
      </Card.Body>
    </Card>
  );
}
