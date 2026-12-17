import React, { useState, useEffect, useCallback, useContext } from "react";
import { useNavigate } from "react-router-dom";
import {
  Container,
  Row,
  Col,
  Card,
  Form,
  Button,
  Badge,
  Alert,
  Collapse,
  InputGroup,
} from "react-bootstrap";
import {
  FaWpforms,
  FaSave,
  FaRocket,
  FaPauseCircle,
  FaArrowUp,
  FaArrowDown,
  FaTrash,
  FaPlus,
  FaDesktop,
  FaMobileAlt,
  FaCopy,
  FaChevronDown,
  FaChevronUp,
  FaShareAlt,
  FaSlidersH,
  FaListUl,
  FaCog,
  FaEye,
  FaExternalLinkAlt,
  FaEnvelopeOpenText,
} from "react-icons/fa";
import { toast } from "react-toastify";
import Breadcrumb from "../../../components/Breadcrumb";
import PageHeader from "../../../components/PageHeader";
import Loading from "../../../components/Loading";
import ApiError from "../../../components/ApiError";
import ConfirmModal from "../../../components/ConfirmModal";
import DynamicEnquiryForm from "../../../components/enquiry/DynamicEnquiryForm";
import { AuthContext } from "../../../auth/AuthContext";
import {
  getConfig,
  getConfigLibrary,
  saveConfig,
  publishConfig,
  unpublishConfig,
  CUSTOM_FIELD_TYPES,
} from "../../../api/enquiry";
import { logger } from "../../../utils/logger";
import "../../../components/enquiry/enquiryTheme.css";

const EMAIL_RE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

const validateEmbedOrigin = (raw) => {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return { valid: false, error: "Please enter a domain origin" };
  if (trimmed.includes("*")) {
    return { valid: false, error: "Wildcards (*) are not allowed" };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      error: "Enter a valid origin (e.g. https://admissions.college.edu)",
    };
  }
  if (parsed.protocol !== "https:") {
    return { valid: false, error: "Only https:// origins are allowed" };
  }
  if (
    (parsed.pathname && parsed.pathname !== "/") ||
    parsed.search ||
    parsed.hash
  ) {
    return {
      valid: false,
      error: "Do not include a path, query string, or hash",
    };
  }
  const normalized = `${parsed.protocol}//${parsed.hostname}${parsed.port ? `:${parsed.port}` : ""}`.toLowerCase();
  return { valid: true, value: normalized };
};

const makeClientId = () =>
  `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

const toEditableConfig = (cfg) => ({
  collegeCode: cfg?.collegeCode || "",
  isEnabled: Boolean(cfg?.isEnabled),
  isPublished: Boolean(cfg?.isPublished),
  version: cfg?.version || 1,
  publishedAt: cfg?.publishedAt || null,
  title: cfg?.title || "Enquiry Form",
  description: cfg?.description || "",
  fields: (cfg?.fields || [])
    .slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((f, idx) => ({
      _uid: f.fieldId || makeClientId(),
      fieldId: f.fieldId || undefined,
      key: f.key,
      source: f.source,
      type: f.type,
      label: f.label || "",
      placeholder: f.placeholder || "",
      required: Boolean(f.required),
      enabled: f.enabled !== false,
      order: idx,
      options: (f.options || []).map((o) => ({
        label: o.label || "",
        value: o.value || "",
      })),
      validation: f.validation || {},
    })),
  allowedEmbedDomains: [...(cfg?.allowedEmbedDomains || [])],
  notifications: {
    notifyStaffOnNew: cfg?.notifications?.notifyStaffOnNew !== false,
    staffEmails: [...(cfg?.notifications?.staffEmails || [])],
    sendProspectAck: Boolean(cfg?.notifications?.sendProspectAck),
    ackSubject: cfg?.notifications?.ackSubject || "",
    ackMessage: cfg?.notifications?.ackMessage || "",
  },
  duplicatePolicy: cfg?.duplicatePolicy || {
    enabled: true,
    windowDays: 7,
    matchOn: ["email", "phone"],
  },
  spamProtection: cfg?.spamProtection || {
    honeypotEnabled: true,
    captchaEnabled: false,
  },
});

const LENGTH_VALIDATION_TYPES = new Set(["text", "textarea", "phone"]);
const MAX_LENGTH_ONLY_TYPES = new Set(["email"]);
const RANGE_VALIDATION_TYPES = new Set(["number"]);

const cleanValidationForPayload = (type, validation) => {
  if (!validation || typeof validation !== "object") return undefined;
  const out = {};
  if (LENGTH_VALIDATION_TYPES.has(type)) {
    if (
      validation.minLength !== "" &&
      validation.minLength !== undefined &&
      validation.minLength !== null
    ) {
      const n = Number(validation.minLength);
      if (Number.isInteger(n)) out.minLength = n;
    }
    if (
      validation.maxLength !== "" &&
      validation.maxLength !== undefined &&
      validation.maxLength !== null
    ) {
      const n = Number(validation.maxLength);
      if (Number.isInteger(n)) out.maxLength = n;
    }
  } else if (MAX_LENGTH_ONLY_TYPES.has(type)) {
    if (
      validation.maxLength !== "" &&
      validation.maxLength !== undefined &&
      validation.maxLength !== null
    ) {
      const n = Number(validation.maxLength);
      if (Number.isInteger(n)) out.maxLength = n;
    }
  } else if (RANGE_VALIDATION_TYPES.has(type)) {
    if (
      validation.min !== "" &&
      validation.min !== undefined &&
      validation.min !== null
    ) {
      const n = Number(validation.min);
      if (Number.isFinite(n)) out.min = n;
    }
    if (
      validation.max !== "" &&
      validation.max !== undefined &&
      validation.max !== null
    ) {
      const n = Number(validation.max);
      if (Number.isFinite(n)) out.max = n;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
};

const buildSavePayload = (draft) => ({
  title: draft.title,
  description: draft.description,
  isEnabled: draft.isEnabled,
  fields: draft.fields.map((f, idx) => {
    const out = {
      source: f.source,
      type: f.type,
      label: f.label,
      placeholder: f.placeholder,
      required: Boolean(f.required),
      enabled: Boolean(f.enabled),
      order: idx,
      options: f.type === "dropdown" ? f.options : [],
    };
    if (f.fieldId) {
      out.fieldId = f.fieldId;
    }
    if (f.key) {
      out.key = f.key;
    }
    const cleanVal = cleanValidationForPayload(f.type, f.validation);
    if (cleanVal) {
      out.validation = cleanVal;
    }
    return out;
  }),
  allowedEmbedDomains: draft.allowedEmbedDomains,
  notifications: {
    notifyStaffOnNew: draft.notifications.notifyStaffOnNew,
    staffEmails: draft.notifications.staffEmails,
    sendProspectAck: draft.notifications.sendProspectAck,
    ackSubject: draft.notifications.ackSubject,
    ackMessage: draft.notifications.ackMessage,
  },
  duplicatePolicy: {
    enabled: draft.duplicatePolicy?.enabled !== false,
    windowDays: Math.min(
      365,
      Math.max(1, Number(draft.duplicatePolicy?.windowDays) || 7)
    ),
    matchOn:
      Array.isArray(draft.duplicatePolicy?.matchOn) &&
      draft.duplicatePolicy.matchOn.length > 0
        ? draft.duplicatePolicy.matchOn
        : ["email", "phone"],
  },
  spamProtection: {
    honeypotEnabled: draft.spamProtection?.honeypotEnabled !== false,
    captchaEnabled: Boolean(draft.spamProtection?.captchaEnabled),
  },
});

export default function EnquiryFormBuilder() {
  const navigate = useNavigate();
  const { user, hasPermission } = useContext(AuthContext) || {};
  const canEdit =
    user?.role === "COLLEGE_ADMIN" ||
    Boolean(hasPermission?.("enquiry-config", "UPDATE"));
  const isReadOnly = !canEdit;

  const [config, setConfig] = useState(null);
  const [library, setLibrary] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [isDirty, setIsDirty] = useState(false);

  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [showPublishModal, setShowPublishModal] = useState(false);
  const [showUnpublishModal, setShowUnpublishModal] = useState(false);

  const [bannerError, setBannerError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [previewWidth, setPreviewWidth] = useState("desktop");
  const [previewValues, setPreviewValues] = useState({});

  const [selectedLibraryKey, setSelectedLibraryKey] = useState("");
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customDraft, setCustomDraft] = useState({
    type: "text",
    label: "",
    placeholder: "",
    required: false,
    optionsText: "",
  });

  const [showAdvanced, setShowAdvanced] = useState(false);
  const [domainInput, setDomainInput] = useState("");
  const [domainError, setDomainError] = useState("");
  const [staffEmailInput, setStaffEmailInput] = useState("");
  const [staffEmailError, setStaffEmailError] = useState("");

  const loadInitialData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [cfgRes, libRes] = await Promise.all([
        getConfig(),
        getConfigLibrary(),
      ]);
      setConfig(toEditableConfig(cfgRes));
      setLibrary(Array.isArray(libRes?.library) ? libRes.library : []);
      setIsDirty(false);
      setBannerError("");
      setFieldErrors({});
    } catch (err) {
      logger.logError("Failed to load enquiry form builder", err);
      setLoadError({
        message: err.response?.data?.message || "Failed to load form builder",
        statusCode: err.response?.status,
        errorCode: err.response?.data?.code,
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  useEffect(() => {
    if (!isDirty) return undefined;
    const onBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isDirty]);

  const updateDraft = (updater) => {
    if (isReadOnly) return;
    setConfig((prev) => (typeof updater === "function" ? updater(prev) : updater));
    setIsDirty(true);
    setBannerError("");
  };

  const applyServerError = (err, fallback) => {
    const code = err?.response?.data?.code;
    const message = err?.response?.data?.message || fallback;
    const data = err?.response?.data?.data || {};

    if (code === "ENQUIRY_CONFIG_INVALID") {
      if (data.fieldKey) {
        setFieldErrors((prev) => ({ ...prev, [data.fieldKey]: message }));
      }
      setBannerError(message);
    } else {
      const keyMatch = /Field "([^"]+)"/.exec(message || "");
      if (keyMatch) {
        setFieldErrors((prev) => ({ ...prev, [keyMatch[1]]: message }));
      }
      setBannerError(message);
    }
    toast.error(message);
  };

  const handleSaveDraft = async () => {
    if (isReadOnly || !config) return false;
    setSaving(true);
    setBannerError("");
    setFieldErrors({});
    try {
      const saved = await saveConfig(buildSavePayload(config));
      setConfig(toEditableConfig(saved));
      setIsDirty(false);
      toast.success("Form draft saved");
      return true;
    } catch (err) {
      logger.logError("Failed to save enquiry config", err);
      applyServerError(err, "Failed to save form configuration");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmPublish = async () => {
    if (isReadOnly || !config) return;
    setPublishing(true);
    setBannerError("");
    setFieldErrors({});
    try {
      if (isDirty) {
        await saveConfig(buildSavePayload(config));
      }
      const published = await publishConfig();
      setConfig(toEditableConfig(published));
      setIsDirty(false);
      setShowPublishModal(false);
      toast.success("Enquiry form published");
    } catch (err) {
      logger.logError("Failed to publish enquiry form", err);
      setShowPublishModal(false);
      applyServerError(err, "Failed to publish form");
    } finally {
      setPublishing(false);
    }
  };

  const handleConfirmUnpublish = async () => {
    if (isReadOnly || !config) return;
    setPublishing(true);
    setBannerError("");
    try {
      const unpublished = await unpublishConfig();
      setConfig(toEditableConfig(unpublished));
      setShowUnpublishModal(false);
      toast.success("Enquiry form unpublished");
    } catch (err) {
      logger.logError("Failed to unpublish enquiry form", err);
      setShowUnpublishModal(false);
      applyServerError(err, "Failed to unpublish form");
    } finally {
      setPublishing(false);
    }
  };

  const moveField = (index, direction) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= config.fields.length) return;
    updateDraft((prev) => {
      const next = [...prev.fields];
      const [moved] = next.splice(index, 1);
      next.splice(targetIdx, 0, moved);
      return {
        ...prev,
        fields: next.map((f, idx) => ({ ...f, order: idx })),
      };
    });
  };

  const updateFieldAt = (index, patch) => {
    const targetKey = config.fields[index]?.key;
    if (targetKey && fieldErrors[targetKey]) {
      setFieldErrors((prev) => {
        const copy = { ...prev };
        delete copy[targetKey];
        return copy;
      });
    }
    updateDraft((prev) => ({
      ...prev,
      fields: prev.fields.map((f, idx) =>
        idx === index ? { ...f, ...patch } : f
      ),
    }));
  };

  const removeCustomField = (index) => {
    updateDraft((prev) => ({
      ...prev,
      fields: prev.fields
        .filter((_, idx) => idx !== index)
        .map((f, idx) => ({ ...f, order: idx })),
    }));
  };

  const handleAddLibraryField = () => {
    if (!selectedLibraryKey) return;
    const lib = library.find((item) => item.key === selectedLibraryKey);
    if (!lib) return;
    updateDraft((prev) => ({
      ...prev,
      fields: [
        ...prev.fields,
        {
          _uid: makeClientId(),
          key: lib.key,
          source: "LIBRARY",
          type: lib.type,
          label: lib.label,
          placeholder: lib.placeholder || "",
          required: Boolean(lib.required),
          enabled: true,
          order: prev.fields.length,
          options: [],
          validation: lib.validation || {},
        },
      ],
    }));
    setSelectedLibraryKey("");
  };

  const handleAddCustomField = (e) => {
    e.preventDefault();
    const label = customDraft.label.trim();
    if (!label) {
      setBannerError("Custom field label is required");
      return;
    }

    let options = [];
    if (customDraft.type === "dropdown") {
      const rawLines = customDraft.optionsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const seen = new Set();
      for (const item of rawLines) {
        if (seen.has(item.toLowerCase())) {
          setBannerError("Dropdown options must be unique");
          return;
        }
        seen.add(item.toLowerCase());
        options.push({ label: item, value: item });
      }
      if (options.length === 0) {
        setBannerError("Dropdown custom field requires at least one option");
        return;
      }
    }

    updateDraft((prev) => ({
      ...prev,
      fields: [
        ...prev.fields,
        {
          _uid: makeClientId(),
          source: "CUSTOM",
          type: customDraft.type,
          label,
          placeholder: customDraft.placeholder.trim(),
          required: Boolean(customDraft.required),
          enabled: true,
          order: prev.fields.length,
          options,
          validation: {},
        },
      ],
    }));
    setCustomDraft({
      type: "text",
      label: "",
      placeholder: "",
      required: false,
      optionsText: "",
    });
    setShowCustomForm(false);
  };

  const handleAddDomain = () => {
    setDomainError("");
    if (config.allowedEmbedDomains.length >= 10) {
      setDomainError("Maximum 10 embed domains allowed");
      return;
    }
    const res = validateEmbedOrigin(domainInput);
    if (!res.valid) {
      setDomainError(res.error);
      return;
    }
    if (config.allowedEmbedDomains.includes(res.value)) {
      setDomainError("Domain already added");
      return;
    }
    updateDraft((prev) => ({
      ...prev,
      allowedEmbedDomains: [...prev.allowedEmbedDomains, res.value],
    }));
    setDomainInput("");
  };

  const handleAddStaffEmail = () => {
    setStaffEmailError("");
    const email = staffEmailInput.trim().toLowerCase();
    if (!email || !EMAIL_RE.test(email)) {
      setStaffEmailError("Enter a valid email address");
      return;
    }
    if (config.notifications.staffEmails.length >= 10) {
      setStaffEmailError("Maximum 10 staff emails allowed");
      return;
    }
    if (config.notifications.staffEmails.includes(email)) {
      setStaffEmailError("Email already added");
      return;
    }
    updateDraft((prev) => ({
      ...prev,
      notifications: {
        ...prev.notifications,
        staffEmails: [...prev.notifications.staffEmails, email],
      },
    }));
    setStaffEmailInput("");
  };

  const copyText = async (text, label) => {
    try {
      await navigator.clipboard?.writeText(text);
      toast.success(`${label} copied`);
    } catch {
      toast.error(`Unable to copy ${label}`);
    }
  };

  if (loading) {
    return (
      <Container fluid className="py-3 enq-page">
        <Loading text="Loading enquiry form builder..." />
      </Container>
    );
  }

  if (loadError || !config) {
    return (
      <Container fluid className="py-3 enq-page">
        <ApiError
          title="Unable to Load Form Builder"
          message={loadError?.message || "Configuration unavailable"}
          statusCode={loadError?.statusCode}
          errorCode={loadError?.errorCode}
          onRetry={loadInitialData}
        />
      </Container>
    );
  }

  const availableLibraryFields = library.filter(
    (lf) => !config.fields.some((f) => f.key === lf.key)
  );
  const collegeCode =
    config.collegeCode || user?.collegeCode || user?.college?.code || "";
  const origin =
    typeof window !== "undefined" ? window.location.origin : "";
  const novaaLink = `${origin}/enquiry/${collegeCode}`;
  const iframeSnippet = `<iframe src="${origin}/embed/enquiry/${collegeCode}" width="100%" height="650" frameborder="0" title="Enquiry Form"></iframe>`;
  const resizeScript = `<script>
  (function () {
    var novaaOrigin = "${origin}";
    window.addEventListener("message", function (event) {
      if (event.origin !== novaaOrigin) return;
      var data = event.data;
      if (!data || data.type !== "novaa-enquiry-height") return;
      var iframe = document.querySelector('iframe[src*="/embed/enquiry/"]');
      if (iframe && typeof data.height === "number") {
        iframe.style.height = data.height + "px";
      }
    });
  })();
</script>`;

  const statusBadge = !config.isEnabled ? (
    <Badge bg="secondary" pill data-testid="config-status-badge">
      Collection off
    </Badge>
  ) : config.isPublished ? (
    <Badge bg="success" pill data-testid="config-status-badge">
      Published (v{config.version || 1})
    </Badge>
  ) : (
    <Badge bg="warning" text="dark" pill data-testid="config-status-badge">
      Draft
    </Badge>
  );

  return (
    <Container fluid className="py-3 enq-page">
      <Breadcrumb
        items={[
          { label: "Dashboard", path: "/dashboard" },
          { label: "Enquiries", path: "/enquiries" },
          { label: "Form Builder" },
        ]}
      />

      <PageHeader
        icon={FaWpforms}
        title="Enquiry Form Builder"
        subtitle="Configure public enquiry fields, validation, notifications, and publishing"
        actions={
          <div className="d-flex gap-2 flex-wrap">
            <Button
              size="sm"
              className="enq-header-btn"
              onClick={() => navigate("/enquiries")}
            >
              <FaEnvelopeOpenText className="me-1" />
              Enquiries
            </Button>
            <Button
              size="sm"
              className="enq-header-btn-solid"
              disabled={isReadOnly || saving || publishing}
              onClick={handleSaveDraft}
            >
              <FaSave className="me-1" />
              {saving ? "Saving..." : "Save Draft"}
            </Button>
            {config.isPublished && (
              <Button
                size="sm"
                className="enq-header-btn"
                disabled={isReadOnly || saving || publishing}
                onClick={() => setShowUnpublishModal(true)}
              >
                <FaPauseCircle className="me-1" />
                Unpublish
              </Button>
            )}
            <Button
              size="sm"
              className="enq-header-btn-accent"
              disabled={isReadOnly || saving || publishing}
              onClick={() => setShowPublishModal(true)}
            >
              <FaRocket className="me-1" />
              {config.isPublished ? "Republish" : "Publish"}
            </Button>
          </div>
        }
      >
        {statusBadge}
        {isDirty && (
          <Badge bg="info" text="dark" pill>
            Unsaved changes
          </Badge>
        )}
      </PageHeader>

      {isReadOnly && (
        <Alert variant="info" className="mb-3 border-0 shadow-sm">
          Read-only view: Only College Admins can edit or publish enquiry form
          configurations.
        </Alert>
      )}

      {bannerError && (
        <Alert
          variant="danger"
          dismissible
          onClose={() => setBannerError("")}
          className="mb-3 border-0 shadow-sm"
        >
          {bannerError}
        </Alert>
      )}

      <Row className="g-4">
        {/* Left: Builder Controls */}
        <Col lg={7}>
          <Card className="enq-card mb-4">
            <Card.Header className="enq-card-header">
              <h6 className="enq-section-title">
                <span className="enq-section-icon">
                  <FaSlidersH />
                </span>
                General Settings
              </h6>
              <Form.Check
                type="switch"
                id="collect-enquiries-switch"
                label="Collect enquiries"
                checked={config.isEnabled}
                disabled={isReadOnly}
                onChange={(e) =>
                  updateDraft((prev) => ({
                    ...prev,
                    isEnabled: e.target.checked,
                  }))
                }
                className="fw-semibold mb-0"
              />
            </Card.Header>
            <Card.Body className="p-3 p-md-4">
              <Form.Group className="mb-3">
                <Form.Label className="small fw-semibold text-muted">
                  Form Title
                </Form.Label>
                <Form.Control
                  type="text"
                  maxLength={120}
                  value={config.title}
                  disabled={isReadOnly}
                  onChange={(e) =>
                    updateDraft((prev) => ({ ...prev, title: e.target.value }))
                  }
                  aria-label="Form Title"
                />
              </Form.Group>
              <Form.Group>
                <Form.Label className="small fw-semibold text-muted">
                  Description
                </Form.Label>
                <Form.Control
                  as="textarea"
                  rows={2}
                  maxLength={1000}
                  value={config.description}
                  disabled={isReadOnly}
                  onChange={(e) =>
                    updateDraft((prev) => ({
                      ...prev,
                      description: e.target.value,
                    }))
                  }
                  aria-label="Form Description"
                />
              </Form.Group>
            </Card.Body>
          </Card>

          <Card className="enq-card mb-4">
            <Card.Header className="enq-card-header flex-wrap">
              <h6 className="enq-section-title">
                <span className="enq-section-icon">
                  <FaListUl />
                </span>
                Form Fields ({config.fields.length}/30)
              </h6>
              <div className="d-flex gap-2 flex-wrap">
                {availableLibraryFields.length > 0 && (
                  <InputGroup size="sm" style={{ width: "auto" }}>
                    <Form.Select
                      value={selectedLibraryKey}
                      disabled={isReadOnly || config.fields.length >= 30}
                      onChange={(e) => setSelectedLibraryKey(e.target.value)}
                      aria-label="Add field from library"
                    >
                      <option value="">Add field from library...</option>
                      {availableLibraryFields.map((lf) => (
                        <option key={lf.key} value={lf.key}>
                          {lf.label} ({lf.type})
                        </option>
                      ))}
                    </Form.Select>
                    <Button
                      className="enq-btn-outline-teal"
                      disabled={
                        isReadOnly ||
                        !selectedLibraryKey ||
                        config.fields.length >= 30
                      }
                      onClick={handleAddLibraryField}
                    >
                      <FaPlus /> Add
                    </Button>
                  </InputGroup>
                )}
                <Button
                  size="sm"
                  className="enq-btn-primary"
                  disabled={isReadOnly || config.fields.length >= 30}
                  onClick={() => setShowCustomForm((prev) => !prev)}
                >
                  <FaPlus className="me-1" />
                  Add custom field
                </Button>
              </div>
            </Card.Header>
            <Card.Body className="p-3 p-md-4">
              {showCustomForm && (
                <Card
                  className="mb-3 border"
                  style={{
                    background: "#f0f9fc",
                    borderColor: "#b6e3f4",
                    borderRadius: "12px",
                  }}
                >
                  <Card.Body className="p-3">
                    <h6
                      className="fw-bold mb-3"
                      style={{ color: "#0f3a4a" }}
                    >
                      New Custom Field
                    </h6>
                    <Row className="g-2">
                      <Col sm={4}>
                        <Form.Select
                          size="sm"
                          value={customDraft.type}
                          disabled={isReadOnly}
                          onChange={(e) =>
                            setCustomDraft((prev) => ({
                              ...prev,
                              type: e.target.value,
                            }))
                          }
                          aria-label="Custom field type"
                        >
                          {CUSTOM_FIELD_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </Form.Select>
                      </Col>
                      <Col sm={4}>
                        <Form.Control
                          size="sm"
                          type="text"
                          placeholder="Label"
                          value={customDraft.label}
                          disabled={isReadOnly}
                          onChange={(e) =>
                            setCustomDraft((prev) => ({
                              ...prev,
                              label: e.target.value,
                            }))
                          }
                          aria-label="Custom field label"
                        />
                      </Col>
                      <Col sm={4}>
                        <Form.Control
                          size="sm"
                          type="text"
                          placeholder="Placeholder"
                          value={customDraft.placeholder}
                          disabled={isReadOnly}
                          onChange={(e) =>
                            setCustomDraft((prev) => ({
                              ...prev,
                              placeholder: e.target.value,
                            }))
                          }
                          aria-label="Custom field placeholder"
                        />
                      </Col>
                      {customDraft.type === "dropdown" && (
                        <Col xs={12}>
                          <Form.Control
                            size="sm"
                            type="text"
                            placeholder="Options (comma-separated, e.g. Hostel, Transport)"
                            value={customDraft.optionsText}
                            disabled={isReadOnly}
                            onChange={(e) =>
                              setCustomDraft((prev) => ({
                                ...prev,
                                optionsText: e.target.value,
                              }))
                            }
                            aria-label="Custom field options"
                          />
                        </Col>
                      )}
                      <Col
                        xs={12}
                        className="d-flex justify-content-between align-items-center pt-1"
                      >
                        <Form.Check
                          type="switch"
                          id="custom-field-required"
                          label="Required"
                          checked={customDraft.required}
                          disabled={isReadOnly}
                          onChange={(e) =>
                            setCustomDraft((prev) => ({
                              ...prev,
                              required: e.target.checked,
                            }))
                          }
                        />
                        <div className="d-flex gap-2">
                          <Button
                            size="sm"
                            variant="outline-secondary"
                            onClick={() => setShowCustomForm(false)}
                          >
                            Cancel
                          </Button>
                          <Button
                            size="sm"
                            className="enq-btn-primary"
                            disabled={isReadOnly}
                            onClick={handleAddCustomField}
                          >
                            Add Field
                          </Button>
                        </div>
                      </Col>
                    </Row>
                  </Card.Body>
                </Card>
              )}

              {config.fields.map((field, index) => {
                const fErr = field.key ? fieldErrors[field.key] : "";
                return (
                  <Card
                    key={field._uid}
                    className={`mb-3 enq-field-card ${!field.enabled ? "is-disabled" : ""}`}
                    data-testid={`builder-field-${field.key || index}`}
                  >
                    <Card.Body className="p-3">
                      <div className="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2">
                        <div className="d-flex align-items-center gap-2">
                          <span className="enq-order-badge">{index + 1}</span>
                          <span className="fw-bold text-dark">
                            {field.label || "Untitled"}
                          </span>
                          <span className="enq-channel-pill">
                            {field.type}
                          </span>
                          <Badge
                            bg={
                              field.source === "LIBRARY" ? "info" : "secondary"
                            }
                            text={field.source === "LIBRARY" ? "dark" : undefined}
                            pill
                          >
                            {field.source}
                          </Badge>
                        </div>
                        <div className="d-flex align-items-center gap-1">
                          <Button
                            size="sm"
                            variant="outline-secondary"
                            disabled={isReadOnly || index === 0}
                            onClick={() => moveField(index, -1)}
                            aria-label={`Move ${field.label} up`}
                          >
                            <FaArrowUp />
                          </Button>
                          <Button
                            size="sm"
                            variant="outline-secondary"
                            disabled={
                              isReadOnly || index === config.fields.length - 1
                            }
                            onClick={() => moveField(index, 1)}
                            aria-label={`Move ${field.label} down`}
                          >
                            <FaArrowDown />
                          </Button>
                          {field.source === "CUSTOM" && (
                            <Button
                              size="sm"
                              variant="outline-danger"
                              disabled={isReadOnly}
                              onClick={() => removeCustomField(index)}
                              aria-label={`Remove ${field.label}`}
                            >
                              <FaTrash />
                            </Button>
                          )}
                        </div>
                      </div>

                      {fErr && (
                        <Alert variant="danger" className="py-1 px-2 small mb-2">
                          {fErr}
                        </Alert>
                      )}

                      <Row className="g-2 mb-2">
                        <Col sm={6}>
                          <Form.Label className="small text-muted mb-1">
                            Label
                          </Form.Label>
                          <Form.Control
                            size="sm"
                            type="text"
                            maxLength={100}
                            value={field.label}
                            disabled={isReadOnly}
                            onChange={(e) =>
                              updateFieldAt(index, { label: e.target.value })
                            }
                            aria-label={`Label for ${field.key || field.label}`}
                          />
                        </Col>
                        <Col sm={6}>
                          <Form.Label className="small text-muted mb-1">
                            Placeholder
                          </Form.Label>
                          <Form.Control
                            size="sm"
                            type="text"
                            maxLength={150}
                            value={field.placeholder}
                            disabled={isReadOnly}
                            onChange={(e) =>
                              updateFieldAt(index, {
                                placeholder: e.target.value,
                              })
                            }
                            aria-label={`Placeholder for ${field.key || field.label}`}
                          />
                        </Col>
                      </Row>

                      <div className="d-flex gap-4 pt-1">
                        <Form.Check
                          type="switch"
                          id={`field-enabled-${field._uid}`}
                          label="Enabled"
                          checked={field.enabled}
                          disabled={isReadOnly}
                          onChange={(e) =>
                            updateFieldAt(index, { enabled: e.target.checked })
                          }
                        />
                        <Form.Check
                          type="switch"
                          id={`field-required-${field._uid}`}
                          label="Required"
                          checked={field.required}
                          disabled={isReadOnly}
                          onChange={(e) =>
                            updateFieldAt(index, { required: e.target.checked })
                          }
                        />
                      </div>

                      {(LENGTH_VALIDATION_TYPES.has(field.type) ||
                        MAX_LENGTH_ONLY_TYPES.has(field.type) ||
                        RANGE_VALIDATION_TYPES.has(field.type)) && (
                        <Row className="g-2 mt-2 pt-2 border-top">
                          {LENGTH_VALIDATION_TYPES.has(field.type) && (
                            <Col sm={6}>
                              <Form.Label className="small text-muted mb-1">
                                Min Length
                              </Form.Label>
                              <Form.Control
                                size="sm"
                                type="number"
                                min={0}
                                max={5000}
                                placeholder="Optional"
                                value={field.validation?.minLength ?? ""}
                                disabled={isReadOnly}
                                aria-label={`Min Length for ${field.key || field.label}`}
                                onChange={(e) =>
                                  updateFieldAt(index, {
                                    validation: {
                                      ...(field.validation || {}),
                                      minLength:
                                        e.target.value === ""
                                          ? undefined
                                          : Number(e.target.value),
                                    },
                                  })
                                }
                              />
                            </Col>
                          )}
                          {(LENGTH_VALIDATION_TYPES.has(field.type) ||
                            MAX_LENGTH_ONLY_TYPES.has(field.type)) && (
                            <Col sm={6}>
                              <Form.Label className="small text-muted mb-1">
                                Max Length
                              </Form.Label>
                              <Form.Control
                                size="sm"
                                type="number"
                                min={1}
                                max={5000}
                                placeholder="Optional"
                                value={field.validation?.maxLength ?? ""}
                                disabled={isReadOnly}
                                aria-label={`Max Length for ${field.key || field.label}`}
                                onChange={(e) =>
                                  updateFieldAt(index, {
                                    validation: {
                                      ...(field.validation || {}),
                                      maxLength:
                                        e.target.value === ""
                                          ? undefined
                                          : Number(e.target.value),
                                    },
                                  })
                                }
                              />
                            </Col>
                          )}
                          {RANGE_VALIDATION_TYPES.has(field.type) && (
                            <>
                              <Col sm={6}>
                                <Form.Label className="small text-muted mb-1">
                                  Min Value
                                </Form.Label>
                                <Form.Control
                                  size="sm"
                                  type="number"
                                  placeholder="Optional"
                                  value={field.validation?.min ?? ""}
                                  disabled={isReadOnly}
                                  aria-label={`Min Value for ${field.key || field.label}`}
                                  onChange={(e) =>
                                    updateFieldAt(index, {
                                      validation: {
                                        ...(field.validation || {}),
                                        min:
                                          e.target.value === ""
                                            ? undefined
                                            : Number(e.target.value),
                                      },
                                    })
                                  }
                                />
                              </Col>
                              <Col sm={6}>
                                <Form.Label className="small text-muted mb-1">
                                  Max Value
                                </Form.Label>
                                <Form.Control
                                  size="sm"
                                  type="number"
                                  placeholder="Optional"
                                  value={field.validation?.max ?? ""}
                                  disabled={isReadOnly}
                                  aria-label={`Max Value for ${field.key || field.label}`}
                                  onChange={(e) =>
                                    updateFieldAt(index, {
                                      validation: {
                                        ...(field.validation || {}),
                                        max:
                                          e.target.value === ""
                                            ? undefined
                                            : Number(e.target.value),
                                      },
                                    })
                                  }
                                />
                              </Col>
                            </>
                          )}
                        </Row>
                      )}

                      {field.type === "dropdown" && (
                        <div className="mt-3 pt-2 border-top">
                          <div className="d-flex justify-content-between align-items-center mb-2">
                            <span className="small fw-semibold">
                              Dropdown Options ({field.options.length}/50)
                            </span>
                            <Button
                              size="sm"
                              className="enq-btn-outline-teal"
                              disabled={isReadOnly || field.options.length >= 50}
                              onClick={() => {
                                const nextIdx = field.options.length + 1;
                                updateFieldAt(index, {
                                  options: [
                                    ...field.options,
                                    {
                                      label: `Option ${nextIdx}`,
                                      value: `option_${nextIdx}`,
                                    },
                                  ],
                                });
                              }}
                            >
                              <FaPlus className="me-1" />
                              Option
                            </Button>
                          </div>
                          {field.options.map((opt, optIdx) => {
                            const hasDup =
                              field.options.filter(
                                (o) =>
                                  o.value.trim().toLowerCase() ===
                                  opt.value.trim().toLowerCase()
                              ).length > 1;
                            return (
                              <Row
                                key={optIdx}
                                className="g-2 mb-1 align-items-center"
                              >
                                <Col>
                                  <Form.Control
                                    size="sm"
                                    placeholder="Label"
                                    value={opt.label}
                                    disabled={isReadOnly}
                                    onChange={(e) => {
                                      const nextOpts = field.options.map(
                                        (o, i) =>
                                          i === optIdx
                                            ? { ...o, label: e.target.value }
                                            : o
                                      );
                                      updateFieldAt(index, {
                                        options: nextOpts,
                                      });
                                    }}
                                  />
                                </Col>
                                <Col>
                                  <Form.Control
                                    size="sm"
                                    placeholder="Value"
                                    value={opt.value}
                                    isInvalid={hasDup || !opt.value.trim()}
                                    disabled={isReadOnly}
                                    onChange={(e) => {
                                      const nextOpts = field.options.map(
                                        (o, i) =>
                                          i === optIdx
                                            ? { ...o, value: e.target.value }
                                            : o
                                      );
                                      updateFieldAt(index, {
                                        options: nextOpts,
                                      });
                                    }}
                                  />
                                </Col>
                                <Col xs="auto">
                                  <Button
                                    size="sm"
                                    variant="outline-danger"
                                    disabled={isReadOnly}
                                    onClick={() => {
                                      const nextOpts = field.options.filter(
                                        (_, i) => i !== optIdx
                                      );
                                      updateFieldAt(index, {
                                        options: nextOpts,
                                      });
                                    }}
                                    aria-label="Remove option"
                                  >
                                    <FaTrash />
                                  </Button>
                                </Col>
                              </Row>
                            );
                          })}
                        </div>
                      )}
                    </Card.Body>
                  </Card>
                );
              })}
            </Card.Body>
          </Card>

          {/* Collapsible Advanced */}
          <Card className="enq-card mb-4">
            <Card.Header
              className="enq-card-header"
              style={{ cursor: "pointer" }}
              onClick={() => setShowAdvanced((prev) => !prev)}
            >
              <span className="enq-section-title">
                <span className="enq-section-icon">
                  <FaCog />
                </span>
                Advanced Settings
              </span>
              {showAdvanced ? <FaChevronUp /> : <FaChevronDown />}
            </Card.Header>
            <Collapse in={showAdvanced}>
              <div>
                <Card.Body className="p-3 p-md-4">
                  <h6 className="fw-bold mb-2" style={{ color: "#0f3a4a" }}>
                    Allowed Embed Domains ({config.allowedEmbedDomains.length}/10)
                  </h6>
                  <InputGroup size="sm" className="mb-1">
                    <Form.Control
                      type="url"
                      placeholder="https://www.college.edu"
                      value={domainInput}
                      disabled={isReadOnly}
                      isInvalid={Boolean(domainError)}
                      onChange={(e) => {
                        setDomainInput(e.target.value);
                        setDomainError("");
                      }}
                      aria-label="Allowed embed domain"
                    />
                    <Button
                      className="enq-btn-outline-teal"
                      disabled={
                        isReadOnly || config.allowedEmbedDomains.length >= 10
                      }
                      onClick={handleAddDomain}
                    >
                      Add
                    </Button>
                  </InputGroup>
                  {domainError && (
                    <div className="text-danger small mb-2">{domainError}</div>
                  )}
                  <div className="d-flex flex-wrap gap-2 mb-4 mt-2">
                    {config.allowedEmbedDomains.map((dom) => (
                      <Badge
                        key={dom}
                        bg="light"
                        text="dark"
                        className="border d-inline-flex align-items-center gap-2 py-1 px-2"
                      >
                        <span>{dom}</span>
                        {!isReadOnly && (
                          <button
                            type="button"
                            className="btn-close"
                            style={{ fontSize: "0.6rem" }}
                            aria-label={`Remove ${dom}`}
                            onClick={() =>
                              updateDraft((prev) => ({
                                ...prev,
                                allowedEmbedDomains:
                                  prev.allowedEmbedDomains.filter(
                                    (d) => d !== dom
                                  ),
                              }))
                            }
                          />
                        )}
                      </Badge>
                    ))}
                  </div>

                  <hr />
                  <h6 className="fw-bold mb-2" style={{ color: "#0f3a4a" }}>
                    Notifications
                  </h6>
                  <Form.Check
                    type="switch"
                    id="notify-staff-switch"
                    label="Notify staff on new enquiry"
                    checked={config.notifications.notifyStaffOnNew}
                    disabled={isReadOnly}
                    onChange={(e) =>
                      updateDraft((prev) => ({
                        ...prev,
                        notifications: {
                          ...prev.notifications,
                          notifyStaffOnNew: e.target.checked,
                        },
                      }))
                    }
                    className="mb-2"
                  />

                  <Form.Label className="small fw-semibold">
                    Staff Notification Emails (
                    {config.notifications.staffEmails.length}/10)
                  </Form.Label>
                  <InputGroup size="sm" className="mb-1">
                    <Form.Control
                      type="email"
                      placeholder="admissions@college.edu"
                      value={staffEmailInput}
                      disabled={isReadOnly}
                      isInvalid={Boolean(staffEmailError)}
                      onChange={(e) => {
                        setStaffEmailInput(e.target.value);
                        setStaffEmailError("");
                      }}
                      aria-label="Staff notification email"
                    />
                    <Button
                      className="enq-btn-outline-teal"
                      disabled={
                        isReadOnly ||
                        config.notifications.staffEmails.length >= 10
                      }
                      onClick={handleAddStaffEmail}
                    >
                      Add
                    </Button>
                  </InputGroup>
                  {staffEmailError && (
                    <div className="text-danger small mb-2">
                      {staffEmailError}
                    </div>
                  )}
                  <div className="d-flex flex-wrap gap-2 mb-3 mt-2">
                    {config.notifications.staffEmails.map((em) => (
                      <Badge
                        key={em}
                        bg="light"
                        text="dark"
                        className="border d-inline-flex align-items-center gap-2 py-1 px-2"
                      >
                        <span>{em}</span>
                        {!isReadOnly && (
                          <button
                            type="button"
                            className="btn-close"
                            style={{ fontSize: "0.6rem" }}
                            aria-label={`Remove ${em}`}
                            onClick={() =>
                              updateDraft((prev) => ({
                                ...prev,
                                notifications: {
                                  ...prev.notifications,
                                  staffEmails:
                                    prev.notifications.staffEmails.filter(
                                      (x) => x !== em
                                    ),
                                },
                              }))
                            }
                          />
                        )}
                      </Badge>
                    ))}
                  </div>

                  <Form.Check
                    type="switch"
                    id="send-ack-switch"
                    label="Send acknowledgement email to prospect"
                    checked={config.notifications.sendProspectAck}
                    disabled={isReadOnly}
                    onChange={(e) =>
                      updateDraft((prev) => ({
                        ...prev,
                        notifications: {
                          ...prev.notifications,
                          sendProspectAck: e.target.checked,
                        },
                      }))
                    }
                    className="mb-2"
                  />
                  {config.notifications.sendProspectAck && (
                    <>
                      <Form.Group className="mb-2">
                        <Form.Label className="small text-muted">
                          Acknowledgement Subject
                        </Form.Label>
                        <Form.Control
                          size="sm"
                          type="text"
                          maxLength={200}
                          value={config.notifications.ackSubject}
                          disabled={isReadOnly}
                          onChange={(e) =>
                            updateDraft((prev) => ({
                              ...prev,
                              notifications: {
                                ...prev.notifications,
                                ackSubject: e.target.value,
                              },
                            }))
                          }
                        />
                      </Form.Group>
                      <Form.Group>
                        <Form.Label className="small text-muted">
                          Acknowledgement Message
                        </Form.Label>
                        <Form.Control
                          size="sm"
                          as="textarea"
                          rows={2}
                          maxLength={1000}
                          value={config.notifications.ackMessage}
                          disabled={isReadOnly}
                          onChange={(e) =>
                            updateDraft((prev) => ({
                              ...prev,
                              notifications: {
                                ...prev.notifications,
                                ackMessage: e.target.value,
                              },
                            }))
                          }
                        />
                      </Form.Group>
                    </>
                  )}

                  <hr />
                  <h6 className="fw-bold mb-2" style={{ color: "#0f3a4a" }}>
                    Duplicate Detection Policy
                  </h6>
                  <Form.Check
                    type="switch"
                    id="duplicate-policy-switch"
                    label="Flag possible duplicate submissions"
                    checked={config.duplicatePolicy.enabled !== false}
                    disabled={isReadOnly}
                    onChange={(e) =>
                      updateDraft((prev) => ({
                        ...prev,
                        duplicatePolicy: {
                          ...prev.duplicatePolicy,
                          enabled: e.target.checked,
                        },
                      }))
                    }
                    className="mb-2"
                  />
                  {config.duplicatePolicy.enabled !== false && (
                    <Row className="g-2 mb-3 align-items-center">
                      <Col sm={4}>
                        <Form.Label className="small text-muted mb-1">
                          Window (Days, 1–365)
                        </Form.Label>
                        <Form.Control
                          size="sm"
                          type="number"
                          min={1}
                          max={365}
                          value={config.duplicatePolicy.windowDays ?? 7}
                          disabled={isReadOnly}
                          aria-label="Duplicate detection window days"
                          onChange={(e) =>
                            updateDraft((prev) => ({
                              ...prev,
                              duplicatePolicy: {
                                ...prev.duplicatePolicy,
                                windowDays: Number(e.target.value) || 1,
                              },
                            }))
                          }
                        />
                      </Col>
                      <Col sm={8}>
                        <Form.Label className="small text-muted mb-1 d-block">
                          Match Duplicates On
                        </Form.Label>
                        <div className="d-flex gap-3">
                          {["email", "phone"].map((key) => {
                            const matchOn = config.duplicatePolicy.matchOn || [
                              "email",
                              "phone",
                            ];
                            const checked = matchOn.includes(key);
                            return (
                              <Form.Check
                                key={key}
                                type="checkbox"
                                id={`dup-match-${key}`}
                                label={key === "email" ? "Email" : "Phone"}
                                checked={checked}
                                disabled={
                                  isReadOnly || (checked && matchOn.length <= 1)
                                }
                                onChange={(e) => {
                                  const next = e.target.checked
                                    ? [...new Set([...matchOn, key])]
                                    : matchOn.filter((m) => m !== key);
                                  if (next.length === 0) return;
                                  updateDraft((prev) => ({
                                    ...prev,
                                    duplicatePolicy: {
                                      ...prev.duplicatePolicy,
                                      matchOn: next,
                                    },
                                  }));
                                }}
                              />
                            );
                          })}
                        </div>
                      </Col>
                    </Row>
                  )}

                  <hr />
                  <h6 className="fw-bold mb-2" style={{ color: "#0f3a4a" }}>
                    Spam Protection
                  </h6>
                  <Form.Check
                    type="switch"
                    id="honeypot-enabled-switch"
                    label="Enable honeypot field trap"
                    checked={config.spamProtection.honeypotEnabled !== false}
                    disabled={isReadOnly}
                    onChange={(e) =>
                      updateDraft((prev) => ({
                        ...prev,
                        spamProtection: {
                          ...prev.spamProtection,
                          honeypotEnabled: e.target.checked,
                        },
                      }))
                    }
                    className="mb-2"
                  />
                  <Form.Check
                    type="switch"
                    id="captcha-enabled-switch"
                    label="Enable CAPTCHA verification flag"
                    checked={Boolean(config.spamProtection.captchaEnabled)}
                    disabled={isReadOnly}
                    onChange={(e) =>
                      updateDraft((prev) => ({
                        ...prev,
                        spamProtection: {
                          ...prev.spamProtection,
                          captchaEnabled: e.target.checked,
                        },
                      }))
                    }
                  />
                </Card.Body>
              </div>
            </Collapse>
          </Card>

          {/* Share Card (shown only when published) */}
          {config.isPublished && (
            <Card className="enq-share-card shadow-sm" data-testid="share-card">
              <Card.Header className="enq-card-header bg-transparent">
                <h6 className="enq-section-title">
                  <span className="enq-section-icon">
                    <FaShareAlt />
                  </span>
                  Share &amp; Embed
                </h6>
                <a
                  href={novaaLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-sm enq-btn-outline-teal"
                >
                  <FaExternalLinkAlt className="me-1" />
                  Open Link
                </a>
              </Card.Header>
              <Card.Body className="p-3 p-md-4">
                <Form.Group className="mb-3">
                  <Form.Label className="small fw-semibold">
                    NOVAA Public Enquiry Link
                  </Form.Label>
                  <InputGroup size="sm">
                    <Form.Control type="text" readOnly value={novaaLink} />
                    <Button
                      className="enq-btn-outline-teal"
                      onClick={() => copyText(novaaLink, "NOVAA Link")}
                    >
                      <FaCopy className="me-1" />
                      Copy
                    </Button>
                  </InputGroup>
                </Form.Group>
                <Form.Group className="mb-3">
                  <Form.Label className="small fw-semibold">
                    External Website Embed Snippet
                  </Form.Label>
                  <InputGroup size="sm">
                    <Form.Control
                      as="textarea"
                      rows={2}
                      readOnly
                      value={iframeSnippet}
                    />
                    <Button
                      className="enq-btn-outline-teal"
                      onClick={() => copyText(iframeSnippet, "Embed snippet")}
                    >
                      <FaCopy className="me-1" />
                      Copy
                    </Button>
                  </InputGroup>
                </Form.Group>
                <Form.Group>
                  <Form.Label className="small fw-semibold">
                    Optional: Auto-resize Script (paste on your page)
                  </Form.Label>
                  <InputGroup size="sm">
                    <Form.Control
                      as="textarea"
                      rows={6}
                      readOnly
                      value={resizeScript}
                    />
                    <Button
                      variant="outline-secondary"
                      onClick={() => copyText(resizeScript, "Resize script")}
                    >
                      <FaCopy className="me-1" />
                      Copy
                    </Button>
                  </InputGroup>
                  <Form.Text className="text-muted small mt-1 d-block">
                    <strong>Note:</strong> The college must list its website
                    origin (e.g. <code>https://admissions.college.edu</code>)
                    under <strong>Allowed Embed Domains</strong> in Advanced
                    Settings. Changes take effect immediately — no rebuild or
                    deploy required.
                  </Form.Text>
                </Form.Group>
              </Card.Body>
            </Card>
          )}
        </Col>

        {/* Right: Live Preview */}
        <Col lg={5}>
          <Card className="enq-card sticky-top" style={{ top: "1rem" }}>
            <Card.Header className="enq-card-header">
              <h6 className="enq-section-title">
                <span className="enq-section-icon">
                  <FaEye />
                </span>
                Live Preview
              </h6>
              <div className="btn-group btn-group-sm">
                <Button
                  className={
                    previewWidth === "desktop"
                      ? "enq-btn-primary"
                      : "btn-outline-secondary"
                  }
                  onClick={() => setPreviewWidth("desktop")}
                  aria-label="Desktop preview"
                >
                  <FaDesktop className="me-1" />
                  Desktop
                </Button>
                <Button
                  className={
                    previewWidth === "mobile"
                      ? "enq-btn-primary"
                      : "btn-outline-secondary"
                  }
                  onClick={() => setPreviewWidth("mobile")}
                  aria-label="Mobile preview"
                >
                  <FaMobileAlt className="me-1" />
                  Mobile
                </Button>
              </div>
            </Card.Header>
            <Card.Body
              className="bg-light d-flex justify-content-center p-3 p-md-4"
              data-testid="live-preview-panel"
            >
              <div
                className={`bg-white p-3 p-md-4 rounded border w-100 ${
                  previewWidth === "mobile" ? "enq-preview-mobile-frame" : ""
                }`}
                style={{
                  maxWidth: previewWidth === "mobile" ? "375px" : "100%",
                  transition: "max-width 0.2s ease",
                }}
              >
                <DynamicEnquiryForm
                  title={config.title}
                  description={config.description}
                  fields={config.fields}
                  values={previewValues}
                  onChange={(k, v) =>
                    setPreviewValues((prev) => ({ ...prev, [k]: v }))
                  }
                  previewMode
                />
              </div>
            </Card.Body>
          </Card>
        </Col>
      </Row>

      <ConfirmModal
        isOpen={showPublishModal}
        onClose={() => setShowPublishModal(false)}
        onConfirm={handleConfirmPublish}
        title="Publish Enquiry Form?"
        message="This will make your configured enquiry form live on the NOVAA Link and authorized embeds."
        type="info"
        confirmText="Publish"
        isLoading={publishing}
      />

      <ConfirmModal
        isOpen={showUnpublishModal}
        onClose={() => setShowUnpublishModal(false)}
        onConfirm={handleConfirmUnpublish}
        title="Unpublish Enquiry Form?"
        message="New public submissions will stop immediately. Existing enquiries will remain accessible."
        type="warning"
        confirmText="Unpublish"
        isLoading={publishing}
      />
    </Container>
  );
}
