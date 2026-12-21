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
  Modal,
  ButtonGroup,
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
  FaCopy,
  FaCheck,
  FaShareAlt,
  FaSlidersH,
  FaListUl,
  FaCog,
  FaExternalLinkAlt,
  FaEnvelopeOpenText,
  FaEdit,
  FaEye,
  FaUndo,
  FaDesktop,
  FaMobileAlt,
  FaChevronDown,
  FaChevronUp,
  FaExclamationTriangle,
  FaGlobe,
  FaBell,
  FaShieldAlt,
  FaCode,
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
    const isLocalhost =
      parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
    if (parsed.protocol !== "http:" || !isLocalhost || !import.meta.env.DEV) {
      return { valid: false, error: "Only https:// origins are allowed" };
    }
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

const slugifyOptionValue = (label) =>
  String(label || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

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

const validateBeforeSave = (draft) => {
  if (!String(draft?.title || "").trim()) {
    return {
      tab: "settings",
      settingsErrors: { title: "Form title is required" },
      message: "Form title is required",
    };
  }

  if (draft?.duplicatePolicy?.enabled !== false) {
    const rawDays = draft?.duplicatePolicy?.windowDays;
    const parsedDays = Number(rawDays);
    if (
      rawDays === "" ||
      rawDays === null ||
      rawDays === undefined ||
      !Number.isInteger(parsedDays) ||
      parsedDays < 1 ||
      parsedDays > 365
    ) {
      return {
        tab: "settings",
        settingsErrors: {
          windowDays: "Enter a whole number between 1 and 365 days",
        },
        message: "Duplicate detection window must be between 1 and 365 days",
      };
    }
  }

  for (const field of draft?.fields || []) {
    const errKey = field.key || field._uid;
    if (!String(field.label || "").trim()) {
      return {
        tab: "fields",
        fieldErrors: { [errKey]: "Field label is required" },
        expandUid: field._uid,
        message: "Each form field must have a label",
      };
    }
    if (field.type === "dropdown") {
      if (!field.options || field.options.length === 0) {
        return {
          tab: "fields",
          fieldErrors: { [errKey]: "Dropdown field requires at least one option" },
          expandUid: field._uid,
          message: `Dropdown field "${field.label}" requires at least one option`,
        };
      }
      const seen = new Set();
      for (const opt of field.options) {
        const lbl = String(opt?.label || "").trim();
        const val = String(opt?.value || "").trim().toLowerCase();
        if (!lbl || !val) {
          return {
            tab: "fields",
            fieldErrors: { [errKey]: "Each dropdown option needs a label and value" },
            expandUid: field._uid,
            message: `Dropdown field "${field.label}" has an incomplete option`,
          };
        }
        if (seen.has(val)) {
          return {
            tab: "fields",
            fieldErrors: { [errKey]: "Dropdown option values must be unique" },
            expandUid: field._uid,
            message: `Dropdown field "${field.label}" has duplicate option values`,
          };
        }
        seen.add(val);
      }
    }
    const minLen = field.validation?.minLength;
    const maxLen = field.validation?.maxLength;
    if (
      minLen !== undefined &&
      minLen !== "" &&
      maxLen !== undefined &&
      maxLen !== "" &&
      Number(minLen) > Number(maxLen)
    ) {
      return {
        tab: "fields",
        fieldErrors: { [errKey]: "Min Length cannot exceed Max Length" },
        expandUid: field._uid,
        message: `Field "${field.label}" has Min Length greater than Max Length`,
      };
    }
    const minVal = field.validation?.min;
    const maxVal = field.validation?.max;
    if (
      minVal !== undefined &&
      minVal !== "" &&
      maxVal !== undefined &&
      maxVal !== "" &&
      Number(minVal) > Number(maxVal)
    ) {
      return {
        tab: "fields",
        fieldErrors: { [errKey]: "Min Value cannot exceed Max Value" },
        expandUid: field._uid,
        message: `Field "${field.label}" has Min Value greater than Max Value`,
      };
    }
  }

  return null;
};

const validateBeforePublish = (draft) => {
  const baseIssue = validateBeforeSave(draft);
  if (baseIssue) return baseIssue;
  const hasContactField = (draft?.fields || []).some(
    (f) => f.enabled !== false && (f.key === "email" || f.key === "phone")
  );
  if (!hasContactField) {
    return {
      tab: "fields",
      fieldErrors: {},
      message: "Cannot publish: at least one of email or phone must be enabled",
    };
  }
  return null;
};

const SETTINGS_ERROR_CODES = new Set([
  "INVALID_TITLE",
  "INVALID_DESCRIPTION",
  "INVALID_EMBED_DOMAIN",
  "INVALID_EMBED_DOMAINS",
  "TOO_MANY_EMBED_DOMAINS",
  "INVALID_STAFF_EMAIL",
  "INVALID_STAFF_EMAILS",
  "TOO_MANY_STAFF_EMAILS",
  "INVALID_WINDOW_DAYS",
  "INVALID_MATCH_ON",
]);

export default function EnquiryFormBuilder() {
  const navigate = useNavigate();
  const { user, hasPermission } = useContext(AuthContext) || {};
  const canEdit =
    user?.role === "COLLEGE_ADMIN" ||
    Boolean(hasPermission?.("enquiry-config", "UPDATE"));
  const isReadOnly = !canEdit;

  const [config, setConfig] = useState(null);
  const [savedSnapshot, setSavedSnapshot] = useState(null);
  const [library, setLibrary] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [isDirty, setIsDirty] = useState(false);

  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [showPublishModal, setShowPublishModal] = useState(false);
  const [showUnpublishModal, setShowUnpublishModal] = useState(false);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [previewViewport, setPreviewViewport] = useState("desktop");
  const [previewValues, setPreviewValues] = useState({});
  const [pendingNavTarget, setPendingNavTarget] = useState(null);
  const [copiedShareKey, setCopiedShareKey] = useState("");
  const [showResizeScript, setShowResizeScript] = useState(false);
  const [openSettingsSections, setOpenSettingsSections] = useState({
    domains: false,
    notifications: false,
    duplicates: false,
    spam: false,
  });

  const toggleSettingsSection = (key) => {
    setOpenSettingsSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const [activeTab, setActiveTab] = useState("fields");
  const [expandedFieldUids, setExpandedFieldUids] = useState({});
  const [bannerError, setBannerError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [settingsErrors, setSettingsErrors] = useState({});

  const [selectedLibraryKey, setSelectedLibraryKey] = useState("");
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customErrors, setCustomErrors] = useState({});
  const [customDraft, setCustomDraft] = useState({
    type: "text",
    label: "",
    placeholder: "",
    required: false,
    optionsText: "",
  });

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
      setSavedSnapshot(toEditableConfig(cfgRes));
      setLibrary(Array.isArray(libRes?.library) ? libRes.library : []);
      setIsDirty(false);
      setBannerError("");
      setFieldErrors({});
      setSettingsErrors({});
      setCustomErrors({});
    } catch (err) {
      logger.error("Failed to load enquiry form builder", err);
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

  const toggleFieldExpanded = (uid) => {
    setExpandedFieldUids((prev) => ({ ...prev, [uid]: !prev[uid] }));
  };

  const applyServerError = (err, fallback) => {
    const code = err?.response?.data?.code;
    const message = err?.response?.data?.message || fallback;
    const data = err?.response?.data?.data || {};
    const lowerMsg = String(message || "").toLowerCase();
    const keyMatch = /Field "([^"]+)"/.exec(message || "");
    const targetFieldKey = data.fieldKey || (keyMatch ? keyMatch[1] : "");

    if (targetFieldKey) {
      setFieldErrors((prev) => ({ ...prev, [targetFieldKey]: message }));
      const targetField = config?.fields?.find((f) => f.key === targetFieldKey);
      if (targetField?._uid) {
        setExpandedFieldUids((prev) => ({ ...prev, [targetField._uid]: true }));
      }
      setActiveTab("fields");
    } else if (
      code === "ENQUIRY_CONFIG_INVALID" ||
      code === "INVALID_FIELD_CONFIG" ||
      lowerMsg.includes("field") ||
      lowerMsg.includes("dropdown") ||
      lowerMsg.includes("email or phone")
    ) {
      setActiveTab("fields");
    } else if (
      SETTINGS_ERROR_CODES.has(code) ||
      lowerMsg.includes("title") ||
      lowerMsg.includes("description") ||
      lowerMsg.includes("domain") ||
      lowerMsg.includes("windowdays") ||
      lowerMsg.includes("staff") ||
      lowerMsg.includes("matchon")
    ) {
      if (code === "INVALID_TITLE" || lowerMsg.includes("title")) {
        setSettingsErrors((prev) => ({ ...prev, title: message }));
      } else if (code === "INVALID_WINDOW_DAYS" || lowerMsg.includes("window")) {
        setSettingsErrors((prev) => ({ ...prev, windowDays: message }));
      }
      setActiveTab("settings");
    }

    setBannerError(message);
    toast.error(message);
  };

  const runClientValidation = (forPublish = false) => {
    const issue = forPublish
      ? validateBeforePublish(config)
      : validateBeforeSave(config);
    if (!issue) return true;
    setFieldErrors(issue.fieldErrors || {});
    setSettingsErrors(issue.settingsErrors || {});
    if (issue.expandUid) {
      setExpandedFieldUids((prev) => ({ ...prev, [issue.expandUid]: true }));
    }
    setActiveTab(issue.tab);
    setBannerError(issue.message);
    toast.error(issue.message);
    return false;
  };

  const handleOpenPublishModal = () => {
    if (isReadOnly || !config) return;
    setBannerError("");
    setFieldErrors({});
    setSettingsErrors({});
    if (!runClientValidation(true)) return;
    setShowPublishModal(true);
  };

  const handleDiscardChanges = () => {
    if (!savedSnapshot) return;
    setConfig(toEditableConfig(savedSnapshot));
    setIsDirty(false);
    setBannerError("");
    setFieldErrors({});
    setSettingsErrors({});
    setCustomErrors({});
    toast.info("Unsaved draft changes discarded");
  };

  const handleNavigateGuarded = (targetPath) => {
    if (isDirty) {
      setPendingNavTarget(targetPath);
      return;
    }
    navigate(targetPath);
  };

  const handleSaveDraft = async () => {
    if (isReadOnly || !config) return false;
    setBannerError("");
    setFieldErrors({});
    setSettingsErrors({});
    if (!runClientValidation()) return false;

    setSaving(true);
    try {
      const saved = await saveConfig(buildSavePayload(config));
      const editable = toEditableConfig(saved);
      setConfig(editable);
      setSavedSnapshot(editable);
      setIsDirty(false);
      toast.success("Form draft saved");
      return true;
    } catch (err) {
      logger.error("Failed to save enquiry config", err);
      applyServerError(err, "Failed to save form configuration");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmPublish = async () => {
    if (isReadOnly || !config) return;
    setBannerError("");
    setFieldErrors({});
    setSettingsErrors({});
    if (!runClientValidation(true)) {
      setShowPublishModal(false);
      return;
    }

    setPublishing(true);
    try {
      if (isDirty) {
        const saved = await saveConfig(buildSavePayload(config));
        const editable = toEditableConfig(saved);
        setConfig(editable);
        setSavedSnapshot(editable);
        setIsDirty(false);
      }
      const published = await publishConfig();
      const editablePub = toEditableConfig(published);
      setConfig(editablePub);
      setSavedSnapshot(editablePub);
      setIsDirty(false);
      setShowPublishModal(false);
      toast.success("Enquiry form published");
    } catch (err) {
      logger.error("Failed to publish enquiry form", err);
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
      const editableUnpub = toEditableConfig(unpublished);
      setConfig(editableUnpub);
      setSavedSnapshot(editableUnpub);
      setIsDirty(false);
      setShowUnpublishModal(false);
      toast.success("Enquiry form unpublished");
    } catch (err) {
      logger.error("Failed to unpublish enquiry form", err);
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
    const nextErrors = {};
    if (!label) {
      nextErrors.label = "Custom field label is required";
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
          nextErrors.optionsText = "Dropdown options must be unique";
          break;
        }
        seen.add(item.toLowerCase());
        options.push({ label: item, value: item });
      }
      if (!nextErrors.optionsText && options.length === 0) {
        nextErrors.optionsText = "Dropdown custom field requires at least one option";
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setCustomErrors(nextErrors);
      return;
    }

    setCustomErrors({});
    const newUid = makeClientId();
    updateDraft((prev) => ({
      ...prev,
      fields: [
        ...prev.fields,
        {
          _uid: newUid,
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
    setExpandedFieldUids((prev) => ({ ...prev, [newUid]: true }));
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

  const copyText = async (text, label, key = "") => {
    try {
      await navigator.clipboard?.writeText(text);
      if (key) {
        setCopiedShareKey(key);
        setTimeout(() => {
          setCopiedShareKey((prev) => (prev === key ? "" : prev));
        }, 1800);
      }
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

  const emailFieldEnabled = config.fields.some(
    (f) => f.key === "email" && f.enabled !== false
  );
  const phoneFieldEnabled = config.fields.some(
    (f) => f.key === "phone" && f.enabled !== false
  );
  const allFieldsExpanded =
    config.fields.length > 0 &&
    config.fields.every((f) => Boolean(expandedFieldUids[f._uid]));

  const toggleAllFields = () => {
    if (allFieldsExpanded) {
      setExpandedFieldUids({});
    } else {
      const next = {};
      config.fields.forEach((f) => {
        next[f._uid] = true;
      });
      setExpandedFieldUids(next);
    }
  };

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
              onClick={() => handleNavigateGuarded("/enquiries")}
            >
              <FaEnvelopeOpenText className="me-1" aria-hidden="true" />
              Enquiries
            </Button>
            <Button
              size="sm"
              className="enq-header-btn"
              data-testid="btn-preview-form"
              onClick={() => {
                setPreviewValues({});
                setShowPreviewModal(true);
              }}
            >
              <FaEye className="me-1" aria-hidden="true" />
              Preview
            </Button>
            <Button
              size="sm"
              className="enq-header-btn-solid"
              disabled={isReadOnly || saving || publishing}
              onClick={handleSaveDraft}
            >
              <FaSave className="me-1" aria-hidden="true" />
              {saving ? "Saving..." : "Save Draft"}
            </Button>
            {config.isPublished && (
              <Button
                size="sm"
                className="enq-header-btn"
                disabled={isReadOnly || saving || publishing}
                onClick={() => setShowUnpublishModal(true)}
              >
                <FaPauseCircle className="me-1" aria-hidden="true" />
                Unpublish
              </Button>
            )}
            <Button
              size="sm"
              className="enq-header-btn-accent"
              disabled={isReadOnly || saving || publishing}
              onClick={handleOpenPublishModal}
            >
              <FaRocket className="me-1" aria-hidden="true" />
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
        <Alert variant="info" className="mb-3 border-0 shadow-sm" role="status">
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
          role="alert"
        >
          {bannerError}
        </Alert>
      )}

      {/* 3-Tab Navigation */}
      <div
        className="enq-tablist mb-4"
        role="tablist"
        aria-label="Form Builder sections"
      >
        {[
          {
            id: "fields",
            label: "Fields",
            icon: <FaListUl aria-hidden="true" />,
            badge: `${config.fields.length}/30`,
            hasError: Object.keys(fieldErrors).length > 0,
          },
          {
            id: "settings",
            label: "Settings & Notifications",
            icon: <FaSlidersH aria-hidden="true" />,
            badge: null,
            hasError: Object.keys(settingsErrors).length > 0,
          },
          {
            id: "share",
            label: "Share & Embed",
            icon: <FaShareAlt aria-hidden="true" />,
            badge: config.isPublished ? "Live" : "Draft",
            hasError: false,
          },
        ].map((tab, idx, tabs) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`enq-tab-${tab.id}`}
              aria-selected={isActive}
              aria-controls={`enq-tabpanel-${tab.id}`}
              data-testid={`tab-${tab.id}`}
              className={`enq-tab-btn ${isActive ? "is-active" : ""}`}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight") {
                  e.preventDefault();
                  setActiveTab(tabs[(idx + 1) % tabs.length].id);
                } else if (e.key === "ArrowLeft") {
                  e.preventDefault();
                  setActiveTab(tabs[(idx - 1 + tabs.length) % tabs.length].id);
                }
              }}
            >
              <span className="d-inline-flex align-items-center gap-2">
                {tab.icon}
                <span>{tab.label}</span>
              </span>
              {tab.badge && (
                tab.id === "share" ? (
                  <span
                    className={`enq-tab-status enq-tab-status--${tab.badge.toLowerCase()}`}
                  >
                    <span className="enq-tab-status-dot" aria-hidden="true" />
                    {tab.badge}
                  </span>
                ) : (
                  <span className="enq-tab-count">{tab.badge}</span>
                )
              )}
              {tab.hasError && (
                <>
                  <span className="enq-tab-error" aria-hidden="true" />
                  <span className="visually-hidden">Contains errors</span>
                </>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab 1: Fields */}
      <div
        role="tabpanel"
        id="enq-tabpanel-fields"
        aria-labelledby="enq-tab-fields"
        hidden={activeTab !== "fields"}
      >
        <Card className="enq-card mb-4">
          <Card.Header className="enq-card-header flex-wrap enq-form-fields-header">
            <h6 className="enq-section-title">
              <span className="enq-section-icon" aria-hidden="true">
                <FaListUl />
              </span>
              Form Fields ({config.fields.length}/30)
            </h6>
            <div className="d-flex gap-2 flex-wrap align-items-center enq-form-fields-actions">
              {config.fields.length > 0 && (
                <Button
                  size="sm"
                  variant="outline-secondary"
                  onClick={toggleAllFields}
                >
                  {allFieldsExpanded ? "Collapse all" : "Expand all"}
                </Button>
              )}
              {availableLibraryFields.length > 0 && (
                <InputGroup size="sm" className="enq-library-field-group">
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
                    <FaPlus aria-hidden="true" /> Add
                  </Button>
                </InputGroup>
              )}
              <Button
                size="sm"
                className="enq-btn-primary"
                disabled={isReadOnly || config.fields.length >= 30}
                onClick={() => {
                  setCustomErrors({});
                  setShowCustomForm((prev) => !prev);
                }}
              >
                <FaPlus className="me-1" aria-hidden="true" />
                Add custom field
              </Button>
            </div>
          </Card.Header>
          <Card.Body className="p-3 p-md-4 enq-field-list">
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
                  <Form onSubmit={handleAddCustomField}>
                    <h6
                      className="fw-bold mb-3"
                      style={{ color: "#0f3a4a" }}
                    >
                      New Custom Field
                    </h6>
                    <Row className="g-2">
                    <Col xs={12} sm={4}>
                      <Form.Group controlId="custom-field-type">
                        <Form.Label className="small text-muted mb-1">
                          Type
                        </Form.Label>
                        <Form.Select
                          size="sm"
                          value={customDraft.type}
                          disabled={isReadOnly}
                          onChange={(e) => {
                            setCustomErrors((prev) => ({
                              ...prev,
                              optionsText: undefined,
                            }));
                            setCustomDraft((prev) => ({
                              ...prev,
                              type: e.target.value,
                            }));
                          }}
                          aria-label="Custom field type"
                        >
                          {CUSTOM_FIELD_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </Form.Select>
                      </Form.Group>
                    </Col>
                    <Col xs={12} sm={4}>
                      <Form.Group controlId="custom-field-label">
                        <Form.Label className="small text-muted mb-1">
                          Label
                        </Form.Label>
                        <Form.Control
                          size="sm"
                          type="text"
                          placeholder="Label"
                          value={customDraft.label}
                          disabled={isReadOnly}
                          isInvalid={Boolean(customErrors.label)}
                          aria-describedby={
                            customErrors.label ? "custom-label-err" : undefined
                          }
                          onChange={(e) => {
                            if (customErrors.label) {
                              setCustomErrors((prev) => ({
                                ...prev,
                                label: undefined,
                              }));
                            }
                            setCustomDraft((prev) => ({
                              ...prev,
                              label: e.target.value,
                            }));
                          }}
                          aria-label="Custom field label"
                        />
                        {customErrors.label && (
                          <Form.Control.Feedback
                            id="custom-label-err"
                            type="invalid"
                            className="d-block"
                            role="alert"
                          >
                            {customErrors.label}
                          </Form.Control.Feedback>
                        )}
                      </Form.Group>
                    </Col>
                    <Col xs={12} sm={4}>
                      <Form.Group controlId="custom-field-placeholder">
                        <Form.Label className="small text-muted mb-1">
                          Placeholder
                        </Form.Label>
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
                      </Form.Group>
                    </Col>
                    {customDraft.type === "dropdown" && (
                      <Col xs={12}>
                        <Form.Group controlId="custom-field-options">
                          <Form.Label className="small text-muted mb-1">
                            Options
                          </Form.Label>
                          <Form.Control
                            size="sm"
                            type="text"
                            placeholder="Options (comma-separated, e.g. Hostel, Transport)"
                            value={customDraft.optionsText}
                            disabled={isReadOnly}
                            isInvalid={Boolean(customErrors.optionsText)}
                            aria-describedby={
                              customErrors.optionsText
                                ? "custom-options-err"
                                : undefined
                            }
                            onChange={(e) => {
                              if (customErrors.optionsText) {
                                setCustomErrors((prev) => ({
                                  ...prev,
                                  optionsText: undefined,
                                }));
                              }
                              setCustomDraft((prev) => ({
                                ...prev,
                                optionsText: e.target.value,
                              }));
                            }}
                            aria-label="Custom field options"
                          />
                          {customErrors.optionsText && (
                            <Form.Control.Feedback
                              id="custom-options-err"
                              type="invalid"
                              className="d-block"
                              role="alert"
                            >
                              {customErrors.optionsText}
                            </Form.Control.Feedback>
                          )}
                        </Form.Group>
                      </Col>
                    )}
                    <Col
                      xs={12}
                      className="d-flex justify-content-between align-items-center pt-1 flex-wrap gap-2"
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
                          type="button"
                          size="sm"
                          variant="outline-secondary"
                          onClick={() => {
                            setCustomErrors({});
                            setShowCustomForm(false);
                          }}
                        >
                          Cancel
                        </Button>
                        <Button
                          type="submit"
                          size="sm"
                          className="enq-btn-primary"
                          disabled={isReadOnly}
                        >
                          Add Field
                        </Button>
                      </div>
                    </Col>
                  </Row>
                  </Form>
                </Card.Body>
              </Card>
            )}

            {config.fields.map((field, index) => {
              const fErr = field.key
                ? fieldErrors[field.key]
                : fieldErrors[field._uid] || "";
              const isExpanded = Boolean(expandedFieldUids[field._uid] || fErr);
              return (
                <Card
                  key={field._uid}
                  className={`mb-2 enq-field-card ${!field.enabled ? "is-disabled" : ""}`}
                  data-testid={`builder-field-${field.key || index}`}
                >
                  <Card.Body className="p-3">
                    <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 enq-field-row">
                      <div className="d-flex align-items-center gap-2 flex-wrap enq-field-identity">
                        <span className="enq-order-badge">{index + 1}</span>
                        <span className="fw-bold text-dark enq-field-name">
                          {field.label || "Untitled"}
                        </span>
                        <span className="enq-channel-pill">{field.type}</span>
                        <Badge
                          bg={field.source === "LIBRARY" ? "info" : "secondary"}
                          text={field.source === "LIBRARY" ? "dark" : undefined}
                          className="enq-field-source-badge"
                          pill
                        >
                          {field.source}
                        </Badge>
                        {field.required && (
                          <Badge
                            bg="light"
                            text="dark"
                            className="border enq-field-required-badge"
                            pill
                          >
                            Required
                          </Badge>
                        )}
                      </div>
                      <div className="d-flex align-items-center gap-2 flex-wrap enq-field-controls">
                        <Form.Check
                          type="switch"
                          id={`field-enabled-${field._uid}`}
                          label={field.enabled ? "Enabled" : "Disabled"}
                          checked={field.enabled}
                          disabled={isReadOnly}
                          className={`mb-0 small fw-semibold enq-field-toggle ${!field.enabled ? "is-disabled" : ""}`}
                          onChange={(e) => {
                            const nextEnabled = e.target.checked;
                            updateFieldAt(index, {
                              enabled: nextEnabled,
                              ...(!nextEnabled && { required: false }),
                            });
                          }}
                        />
                        <Form.Check
                          type="switch"
                          id={`field-required-${field._uid}`}
                          label="Required"
                          checked={field.required}
                          disabled={isReadOnly || !field.enabled}
                          className="mb-0 small fw-semibold enq-field-toggle"
                          onChange={(e) =>
                            updateFieldAt(index, { required: e.target.checked })
                          }
                        />
                        <div className="d-flex align-items-center gap-1 enq-field-actions">
                          <Button
                            size="sm"
                            className="enq-btn-outline-teal enq-field-action-btn"
                            aria-expanded={isExpanded}
                            aria-controls={`field-details-${field._uid}`}
                            aria-label={`${isExpanded ? "Collapse" : "Edit"} ${field.label || "field"}`}
                            onClick={() => toggleFieldExpanded(field._uid)}
                          >
                            <FaEdit className="me-1" aria-hidden="true" />
                            {isExpanded ? "Done" : "Edit"}
                          </Button>
                          <Button
                            size="sm"
                            className="enq-field-action-btn enq-field-move-btn"
                            variant="outline-secondary"
                            disabled={isReadOnly || index === 0}
                            onClick={() => moveField(index, -1)}
                            aria-label={`Move ${field.label} up`}
                          >
                            <FaArrowUp aria-hidden="true" />
                          </Button>
                          <Button
                            size="sm"
                            className="enq-field-action-btn enq-field-move-btn"
                            variant="outline-secondary"
                            disabled={
                              isReadOnly || index === config.fields.length - 1
                            }
                            onClick={() => moveField(index, 1)}
                            aria-label={`Move ${field.label} down`}
                          >
                            <FaArrowDown aria-hidden="true" />
                          </Button>
                          {field.source === "CUSTOM" && (
                            <Button
                              size="sm"
                              variant="outline-danger"
                              disabled={isReadOnly}
                              onClick={() => removeCustomField(index)}
                              aria-label={`Remove ${field.label}`}
                            >
                              <FaTrash aria-hidden="true" />
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>

                    <Collapse in={isExpanded} timeout={400}>
                      <div
                        id={`field-details-${field._uid}`}
                        className="enq-field-editor-collapse"
                      >
                        <div className="enq-field-editor-wrap">
                          <div className="enq-field-editor">
                            {fErr && (
                              <Alert
                                variant="danger"
                                className="py-1 px-2 small mb-2"
                                role="alert"
                              >
                                {fErr}
                              </Alert>
                            )}

                        <Row className="g-2 mb-2">
                          <Col sm={6}>
                            <Form.Group controlId={`field-label-${field._uid}`}>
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
                            </Form.Group>
                          </Col>
                          <Col sm={6}>
                            <Form.Group controlId={`field-placeholder-${field._uid}`}>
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
                            </Form.Group>
                          </Col>
                        </Row>

                        {(LENGTH_VALIDATION_TYPES.has(field.type) ||
                          MAX_LENGTH_ONLY_TYPES.has(field.type) ||
                          RANGE_VALIDATION_TYPES.has(field.type)) && (
                          <Row className="g-2 mt-2 pt-2 border-top">
                            {LENGTH_VALIDATION_TYPES.has(field.type) && (
                              <Col sm={6}>
                                <Form.Group controlId={`field-minlen-${field._uid}`}>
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
                                </Form.Group>
                              </Col>
                            )}
                            {(LENGTH_VALIDATION_TYPES.has(field.type) ||
                              MAX_LENGTH_ONLY_TYPES.has(field.type)) && (
                              <Col sm={6}>
                                <Form.Group controlId={`field-maxlen-${field._uid}`}>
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
                                </Form.Group>
                              </Col>
                            )}
                            {RANGE_VALIDATION_TYPES.has(field.type) && (
                              <>
                                <Col sm={6}>
                                  <Form.Group controlId={`field-minval-${field._uid}`}>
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
                                  </Form.Group>
                                </Col>
                                <Col sm={6}>
                                  <Form.Group controlId={`field-maxval-${field._uid}`}>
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
                                  </Form.Group>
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
                                <FaPlus className="me-1" aria-hidden="true" />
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
                                      aria-label={`Option ${optIdx + 1} label for ${field.label}`}
                                      onChange={(e) => {
                                        const nextLabel = e.target.value;
                                        const prevDefaultSlug = slugifyOptionValue(opt.label);
                                        const isDefaultOrSynced =
                                          !opt.value ||
                                          /^option_\d+$/.test(opt.value) ||
                                          opt.value === prevDefaultSlug;
                                        const nextOpts = field.options.map(
                                          (o, i) =>
                                            i === optIdx
                                              ? {
                                                  ...o,
                                                  label: nextLabel,
                                                  value: isDefaultOrSynced
                                                    ? slugifyOptionValue(nextLabel) || o.value
                                                    : o.value,
                                                }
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
                                      aria-label={`Option ${optIdx + 1} value for ${field.label}`}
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
                                      aria-label={`Remove option ${optIdx + 1}`}
                                    >
                                      <FaTrash aria-hidden="true" />
                                    </Button>
                                  </Col>
                                </Row>
                              );
                            })}
                          </div>
                        )}
                          </div>
                        </div>
                      </div>
                    </Collapse>
                  </Card.Body>
                </Card>
              );
            })}
          </Card.Body>
        </Card>
      </div>

      {/* Tab 2: Settings & Notifications */}
      <div
        role="tabpanel"
        id="enq-tabpanel-settings"
        aria-labelledby="enq-tab-settings"
        hidden={activeTab !== "settings"}
      >
        <Row className="g-4 enq-settings-layout">
          <Col lg={6}>
            <Card className="enq-card mb-4 enq-settings-card">
              <Card.Header className="enq-card-header flex-wrap">
                <h6 className="enq-section-title">
                  <span className="enq-section-icon" aria-hidden="true">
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
                <Form.Group className="mb-3" controlId="builder-form-title">
                  <Form.Label className="small fw-semibold text-muted">
                    Form Title
                  </Form.Label>
                  <Form.Control
                    type="text"
                    maxLength={120}
                    value={config.title}
                    disabled={isReadOnly}
                    isInvalid={Boolean(settingsErrors.title)}
                    aria-describedby={
                      settingsErrors.title ? "settings-title-err" : undefined
                    }
                    onChange={(e) => {
                      if (settingsErrors.title) {
                        setSettingsErrors((prev) => ({
                          ...prev,
                          title: undefined,
                        }));
                      }
                      updateDraft((prev) => ({ ...prev, title: e.target.value }));
                    }}
                    aria-label="Form Title"
                  />
                  {settingsErrors.title && (
                    <Form.Control.Feedback
                      id="settings-title-err"
                      type="invalid"
                      className="d-block"
                      role="alert"
                    >
                      {settingsErrors.title}
                    </Form.Control.Feedback>
                  )}
                </Form.Group>
                <Form.Group controlId="builder-form-description">
                  <Form.Label className="small fw-semibold text-muted">
                    Description
                  </Form.Label>
                  <Form.Control
                    as="textarea"
                    rows={3}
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
          </Col>

          <Col lg={6}>
            <Card className="enq-card mb-4 enq-settings-card">
              <Card.Header className="enq-card-header">
                <h6 className="enq-section-title">
                  <span className="enq-section-icon" aria-hidden="true">
                    <FaCog />
                  </span>
                  Domains, Notifications, Duplicates &amp; Spam
                </h6>
              </Card.Header>
              <Card.Body className="p-3 p-md-4 enq-settings-sections">
                {/* 1. Allowed Embed Domains */}
                <div className="border rounded-3 p-3 mb-3 bg-light bg-opacity-50 enq-settings-section">
                  <button
                    type="button"
                    className="btn btn-link p-0 w-100 text-start text-decoration-none d-flex align-items-center justify-content-between gap-2 enq-settings-section-toggle"
                    aria-expanded={openSettingsSections.domains || Boolean(domainError)}
                    aria-controls="settings-domains-collapse"
                    data-testid="toggle-settings-domains"
                    onClick={() => toggleSettingsSection("domains")}
                  >
                    <span className="fw-bold small d-flex align-items-center gap-2 enq-settings-section-title" style={{ color: "#0f3a4a" }}>
                      <FaGlobe aria-hidden="true" />
                      <span>Allowed Embed Domains ({config.allowedEmbedDomains.length}/10)</span>
                    </span>
                    <span className="d-inline-flex align-items-center gap-2 text-muted">
                      <Badge bg="light" text="dark" className="border enq-settings-count-badge" pill>
                        {config.allowedEmbedDomains.length} domains
                      </Badge>
                      {openSettingsSections.domains || Boolean(domainError) ? (
                        <FaChevronUp size={11} aria-hidden="true" />
                      ) : (
                        <FaChevronDown size={11} aria-hidden="true" />
                      )}
                    </span>
                  </button>
                  <Collapse in={openSettingsSections.domains || Boolean(domainError)}>
                    <div id="settings-domains-collapse" className="enq-settings-content">
                      <Form.Group controlId="builder-embed-domain" className="mb-1">
                      <InputGroup size="sm" className="enq-share-input-group">
                          <Form.Control
                            type="url"
                            placeholder={
                              import.meta.env.DEV
                                ? "https://www.college.edu or http://localhost:3000"
                                : "https://www.college.edu"
                            }
                            value={domainInput}
                            disabled={isReadOnly}
                            isInvalid={Boolean(domainError)}
                            aria-describedby={domainError ? "domain-err" : undefined}
                            onChange={(e) => {
                              setDomainInput(e.target.value);
                              setDomainError("");
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleAddDomain();
                              }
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
                      </Form.Group>
                      {import.meta.env.DEV && (
                        <Form.Text className="text-muted small d-block mb-1">
                          Development mode: <code>http://localhost</code> origins are also accepted.
                        </Form.Text>
                      )}
                      {domainError && (
                        <div id="domain-err" className="text-danger small mb-2" role="alert">
                          {domainError}
                        </div>
                      )}
                      <div className="d-flex flex-wrap gap-2 mt-2">
                        {config.allowedEmbedDomains.map((dom) => (
                          <Badge
                            key={dom}
                            bg="light"
                            text="dark"
                            className="border d-inline-flex align-items-center gap-2 py-1 px-2 enq-settings-recipient-badge"
                          >
                            <span>{dom}</span>
                            {!isReadOnly && (
                              <button
                                type="button"
                                className="btn-close enq-settings-remove"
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
                    </div>
                  </Collapse>
                </div>

                {/* 2. Notifications */}
                <div className="border rounded-3 p-3 mb-3 bg-light bg-opacity-50 enq-settings-section">
                  <button
                    type="button"
                    className="btn btn-link p-0 w-100 text-start text-decoration-none d-flex align-items-center justify-content-between gap-2 enq-settings-section-toggle"
                    aria-expanded={openSettingsSections.notifications || Boolean(staffEmailError)}
                    aria-controls="settings-notifications-collapse"
                    data-testid="toggle-settings-notifications"
                    onClick={() => toggleSettingsSection("notifications")}
                  >
                    <span className="fw-bold small d-flex align-items-center gap-2 enq-settings-section-title" style={{ color: "#0f3a4a" }}>
                      <FaBell aria-hidden="true" />
                      Notifications
                    </span>
                    <span className="d-inline-flex align-items-center gap-2 text-muted">
                      <Badge bg="light" text="dark" className="border enq-settings-count-badge" pill>
                        {config.notifications.notifyStaffOnNew
                          ? `${config.notifications.staffEmails.length} emails`
                          : "Off"}
                      </Badge>
                      {openSettingsSections.notifications || Boolean(staffEmailError) ? (
                        <FaChevronUp size={11} aria-hidden="true" />
                      ) : (
                        <FaChevronDown size={11} aria-hidden="true" />
                      )}
                    </span>
                  </button>
                  <Collapse in={openSettingsSections.notifications || Boolean(staffEmailError)}>
                    <div id="settings-notifications-collapse" className="enq-settings-content">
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

                      <Form.Group controlId="builder-staff-email">
                        <Form.Label className="small fw-semibold">
                          Staff Notification Emails (
                          {config.notifications.staffEmails.length}/10)
                        </Form.Label>
                        <InputGroup size="sm" className="mb-1">
                          <Form.Control
                            type="email"
                            placeholder="admissions@college.edu"
                            value={staffEmailInput}
                            disabled={isReadOnly || !config.notifications.notifyStaffOnNew}
                            isInvalid={Boolean(staffEmailError)}
                            aria-describedby={
                              staffEmailError ? "staff-email-err" : undefined
                            }
                            onChange={(e) => {
                              setStaffEmailInput(e.target.value);
                              setStaffEmailError("");
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleAddStaffEmail();
                              }
                            }}
                            aria-label="Staff notification email"
                          />
                          <Button
                            className="enq-btn-outline-teal"
                            disabled={
                              isReadOnly ||
                              !config.notifications.notifyStaffOnNew ||
                              config.notifications.staffEmails.length >= 10
                            }
                            onClick={handleAddStaffEmail}
                          >
                            Add
                          </Button>
                        </InputGroup>
                        <Form.Text className="text-muted small d-block mb-1">
                          {!config.notifications.notifyStaffOnNew
                            ? "Enable 'Notify staff on new enquiry' above to send staff email alerts."
                            : config.notifications.staffEmails.length === 0
                              ? "In-app notifications still alert College Admins and Admission Officers; add addresses above for email alerts."
                              : "Press Enter or click Add to include another recipient."}
                        </Form.Text>
                      </Form.Group>
                      {staffEmailError && (
                        <div id="staff-email-err" className="text-danger small mb-2" role="alert">
                          {staffEmailError}
                        </div>
                      )}
                      <div className="d-flex flex-wrap gap-2 mb-3 mt-2">
                        {config.notifications.staffEmails.map((em) => (
                          <Badge
                            key={em}
                            bg="light"
                            text="dark"
                            className="border d-inline-flex align-items-center gap-2 py-1 px-2 enq-settings-recipient-badge"
                          >
                            <span>{em}</span>
                            {!isReadOnly && (
                              <button
                                type="button"
                                className="btn-close enq-settings-remove"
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
                          <Form.Group className="mb-2" controlId="builder-ack-subject">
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
                          <Form.Group controlId="builder-ack-message">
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
                    </div>
                  </Collapse>
                </div>

                {/* 3. Duplicate Detection Policy */}
                <div className="border rounded-3 p-3 mb-3 bg-light bg-opacity-50 enq-settings-section">
                  <button
                    type="button"
                    className="btn btn-link p-0 w-100 text-start text-decoration-none d-flex align-items-center justify-content-between gap-2 enq-settings-section-toggle"
                    aria-expanded={
                      openSettingsSections.duplicates || Boolean(settingsErrors.windowDays)
                    }
                    aria-controls="settings-duplicates-collapse"
                    data-testid="toggle-settings-duplicates"
                    onClick={() => toggleSettingsSection("duplicates")}
                  >
                    <span className="fw-bold small d-flex align-items-center gap-2 enq-settings-section-title" style={{ color: "#0f3a4a" }}>
                      <FaCopy aria-hidden="true" />
                      Duplicate Detection Policy
                    </span>
                    <span className="d-inline-flex align-items-center gap-2 text-muted">
                      <Badge bg="light" text="dark" className="border enq-settings-count-badge" pill>
                        {config.duplicatePolicy.enabled !== false
                          ? `${config.duplicatePolicy.windowDays || 7}d`
                          : "Off"}
                      </Badge>
                      {openSettingsSections.duplicates || Boolean(settingsErrors.windowDays) ? (
                        <FaChevronUp size={11} aria-hidden="true" />
                      ) : (
                        <FaChevronDown size={11} aria-hidden="true" />
                      )}
                    </span>
                  </button>
                  <Collapse
                    in={
                      openSettingsSections.duplicates || Boolean(settingsErrors.windowDays)
                    }
                  >
                    <div id="settings-duplicates-collapse" className="enq-settings-content">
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
                        <Row className="g-2 align-items-start">
                          <Col sm={5}>
                            <Form.Group controlId="builder-window-days">
                              <Form.Label className="small text-muted mb-1">
                                Window (Days, 1–365)
                              </Form.Label>
                              <Form.Control
                                size="sm"
                                type="number"
                                min={1}
                                max={365}
                                value={config.duplicatePolicy.windowDays ?? ""}
                                disabled={isReadOnly}
                                isInvalid={Boolean(settingsErrors.windowDays)}
                                aria-describedby={
                                  settingsErrors.windowDays ? "window-days-err" : undefined
                                }
                                aria-label="Duplicate detection window days"
                                onChange={(e) => {
                                  if (settingsErrors.windowDays) {
                                    setSettingsErrors((prev) => ({
                                      ...prev,
                                      windowDays: undefined,
                                    }));
                                  }
                                  const val = e.target.value;
                                  updateDraft((prev) => ({
                                    ...prev,
                                    duplicatePolicy: {
                                      ...prev.duplicatePolicy,
                                      windowDays: val === "" ? "" : val,
                                    },
                                  }));
                                }}
                              />
                              {settingsErrors.windowDays && (
                                <Form.Control.Feedback
                                  id="window-days-err"
                                  type="invalid"
                                  className="d-block"
                                  role="alert"
                                >
                                  {settingsErrors.windowDays}
                                </Form.Control.Feedback>
                              )}
                            </Form.Group>
                          </Col>
                          <Col sm={7}>
                            <Form.Label className="small text-muted mb-1 d-block">
                              Match Duplicates On
                            </Form.Label>
                            <div className="d-flex gap-3 pt-1">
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
                            {(() => {
                              const activeMatchOn = config.duplicatePolicy.matchOn || ["email", "phone"];
                              const disabledWarnings = [];
                              if (activeMatchOn.includes("email") && !emailFieldEnabled) {
                                disabledWarnings.push("Email");
                              }
                              if (activeMatchOn.includes("phone") && !phoneFieldEnabled) {
                                disabledWarnings.push("Phone");
                              }
                              if (disabledWarnings.length === 0) return null;
                              return (
                                <Form.Text className="text-warning small d-block mt-1" role="status">
                                  {disabledWarnings.join(" and ")} matching is selected, but the corresponding{" "}
                                  {disabledWarnings.length === 1 ? "field is" : "fields are"} disabled in the Fields tab.
                                </Form.Text>
                              );
                            })()}
                          </Col>
                        </Row>
                      )}
                    </div>
                  </Collapse>
                </div>

                {/* 4. Spam Protection */}
                <div className="border rounded-3 p-3 bg-light bg-opacity-50 enq-settings-section">
                  <button
                    type="button"
                    className="btn btn-link p-0 w-100 text-start text-decoration-none d-flex align-items-center justify-content-between gap-2 enq-settings-section-toggle"
                    aria-expanded={openSettingsSections.spam}
                    aria-controls="settings-spam-collapse"
                    data-testid="toggle-settings-spam"
                    onClick={() => toggleSettingsSection("spam")}
                  >
                    <span className="fw-bold small d-flex align-items-center gap-2 enq-settings-section-title" style={{ color: "#0f3a4a" }}>
                      <FaShieldAlt aria-hidden="true" />
                      Spam Protection
                    </span>
                    <span className="d-inline-flex align-items-center gap-2 text-muted">
                      <Badge bg="light" text="dark" className="border enq-settings-count-badge" pill>
                        {config.spamProtection.honeypotEnabled !== false
                          ? "Honeypot On"
                          : "Off"}
                      </Badge>
                      {openSettingsSections.spam ? (
                        <FaChevronUp size={11} aria-hidden="true" />
                      ) : (
                        <FaChevronDown size={11} aria-hidden="true" />
                      )}
                    </span>
                  </button>
                  <Collapse in={openSettingsSections.spam}>
                    <div id="settings-spam-collapse" className="enq-settings-content">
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
                      <div className="d-flex align-items-center gap-2 flex-wrap">
                        <Form.Check
                          type="switch"
                          id="captcha-enabled-switch"
                          label="Enable CAPTCHA verification flag"
                          checked={Boolean(config.spamProtection.captchaEnabled)}
                          disabled
                          readOnly
                          aria-describedby="captcha-coming-soon"
                        />
                        <Badge
                          id="captcha-coming-soon"
                          bg="secondary"
                          className="enq-settings-coming-soon"
                          pill
                        >
                          Coming soon
                        </Badge>
                      </div>
                    </div>
                  </Collapse>
                </div>
              </Card.Body>
            </Card>
          </Col>
        </Row>
      </div>

      {/* Tab 3: Share & Embed */}
      <div
        role="tabpanel"
        id="enq-tabpanel-share"
        aria-labelledby="enq-tab-share"
        hidden={activeTab !== "share"}
      >
        {config.isPublished && !config.isEnabled && (
          <Alert
            variant="warning"
            className="mb-3 border-0 shadow-sm d-flex align-items-center justify-content-between flex-wrap gap-2"
            data-testid="share-collection-off-alert"
          >
            <span>
              This form is published, but <strong>Collect enquiries</strong> is currently switched OFF. Public visitors cannot submit until collection is enabled.
            </span>
            {!isReadOnly ? (
              <Button
                size="sm"
                variant="outline-dark"
                onClick={() =>
                  updateDraft((prev) => ({ ...prev, isEnabled: true }))
                }
              >
                Turn Collection On
              </Button>
            ) : (
              <Button
                size="sm"
                variant="outline-dark"
                onClick={() => setActiveTab("settings")}
              >
                View Settings
              </Button>
            )}
          </Alert>
        )}

        {config.isPublished ? (
          <Card className="enq-share-card shadow-sm" data-testid="share-card">
            <Card.Header className="enq-card-header bg-transparent enq-share-header">
              <h6 className="enq-section-title enq-share-title">
                <span className="enq-section-icon" aria-hidden="true">
                  <FaShareAlt />
                </span>
                Share &amp; Embed
              </h6>
              <a
                href={novaaLink}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-sm enq-btn-open-link"
              >
                <FaExternalLinkAlt className="me-1" aria-hidden="true" />
                Open Link
              </a>
            </Card.Header>
            <Card.Body className="p-3 p-md-4">
              <Form.Group className="mb-3" controlId="share-novaa-link">
                <Form.Label className="small fw-semibold">
                  NOVAA Public Enquiry Link
                </Form.Label>
                <InputGroup size="sm" className="enq-share-input-group">
                  <Form.Control type="text" readOnly value={novaaLink} />
                  <Button
                    className="enq-btn-outline-teal"
                    onClick={() => copyText(novaaLink, "NOVAA Link", "link")}
                  >
                    {copiedShareKey === "link" ? (
                      <>
                        <FaCheck className="me-1" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <FaCopy className="me-1" aria-hidden="true" />
                        Copy
                      </>
                    )}
                  </Button>
                </InputGroup>
              </Form.Group>
              <Form.Group className="mb-3" controlId="share-iframe-snippet">
                <Form.Label className="small fw-semibold">
                  External Website Embed Snippet
                </Form.Label>
                <InputGroup size="sm" className="enq-share-input-group">
                  <Form.Control
                    as="textarea"
                    rows={2}
                    readOnly
                    className="enq-share-code"
                    value={iframeSnippet}
                  />
                  <Button
                    className="enq-btn-outline-teal"
                    onClick={() => copyText(iframeSnippet, "Embed snippet", "iframe")}
                  >
                    {copiedShareKey === "iframe" ? (
                      <>
                        <FaCheck className="me-1" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <FaCopy className="me-1" aria-hidden="true" />
                        Copy
                      </>
                    )}
                  </Button>
                </InputGroup>
                {config.allowedEmbedDomains.length === 0 && (
                  <div className="enq-share-warning enq-share-alert">
                    <span className="enq-share-alert-icon" aria-hidden="true">
                      <FaExclamationTriangle />
                    </span>
                    <span className="enq-share-alert-text">
                      No allowed embed domains configured yet — add your website origin in Settings &amp; Notifications before embedding.
                    </span>
                  </div>
                )}
              </Form.Group>
              <div className="enq-share-accordion mt-3">
                <button
                  type="button"
                  className={`btn btn-link text-decoration-none enq-share-collapse-btn ${showResizeScript ? "is-open" : ""}`}
                  aria-expanded={showResizeScript}
                  aria-controls="share-resize-script-collapse"
                  onClick={() => setShowResizeScript((prev) => !prev)}
                  data-testid="toggle-resize-script"
                >
                  <span className="enq-share-accordion-lead">
                    <span className="enq-share-accordion-icon" aria-hidden="true">
                      <FaCode />
                    </span>
                    <span className="enq-share-accordion-heading">
                      <span className="enq-share-accordion-title-row">
                        <span className="enq-share-accordion-title">
                          Auto-resize Script
                        </span>
                        <span className="enq-share-optional-badge">
                          OPTIONAL
                        </span>
                      </span>
                      <span className="enq-share-accordion-sub">
                        (paste on your page)
                      </span>
                    </span>
                  </span>
                  <span className="enq-share-accordion-chevron" aria-hidden="true">
                    {showResizeScript ? (
                      <FaChevronUp size={12} />
                    ) : (
                      <FaChevronDown size={12} />
                    )}
                  </span>
                </button>
                <Collapse in={showResizeScript} timeout={400}>
                  <div id="share-resize-script-collapse">
                    <div className="enq-share-script-wrap">
                      <Form.Group controlId="share-resize-script">
                        <InputGroup size="sm" className="enq-share-input-group enq-share-script-group">
                          <Form.Control
                            as="textarea"
                            rows={6}
                            readOnly
                            className="enq-share-code enq-share-script-code"
                            value={resizeScript}
                          />
                          <Button
                            className="enq-btn-outline-teal enq-share-script-copy"
                            onClick={() =>
                              copyText(resizeScript, "Resize script", "resize")
                            }
                          >
                            {copiedShareKey === "resize" ? (
                              <>
                                <FaCheck className="me-1" aria-hidden="true" />
                                Copied
                              </>
                            ) : (
                              <>
                                <FaCopy className="me-1" aria-hidden="true" />
                                Copy
                              </>
                            )}
                          </Button>
                        </InputGroup>
                      </Form.Group>
                    </div>
                  </div>
                </Collapse>
                <Form.Text className="enq-share-note d-block">
                  <strong>Note:</strong> List your website origin (e.g.{" "}
                  <code>https://admissions.college.edu</code>) under{" "}
                  <strong>Allowed Embed Domains</strong> in Settings &amp;
                  Notifications. Changes take effect immediately — no rebuild or
                  deploy required.
                </Form.Text>
              </div>
            </Card.Body>
          </Card>
        ) : (
          <Card
            className="enq-card text-center"
            data-testid="share-unpublished-notice"
          >
            <Card.Body className="p-4 p-md-5">
              <div
                className="d-inline-flex align-items-center justify-content-center rounded-circle mb-3"
                style={{
                  width: 56,
                  height: 56,
                  background: "#e5f1f3",
                  color: "#0f3a4a",
                }}
                aria-hidden="true"
              >
                <FaShareAlt size={22} />
              </div>
              <h5 className="fw-bold text-dark mb-2">
                Publish your form to unlock links &amp; embed code
              </h5>
              <p className="text-muted small mb-4">
                Your form is currently in Draft mode. Once published, your
                NOVAA Link and website embed snippet will appear here.
              </p>
              <Button
                className="enq-btn-primary"
                disabled={isReadOnly || saving || publishing}
                onClick={handleOpenPublishModal}
              >
                <FaRocket className="me-1" aria-hidden="true" />
                Publish Form
              </Button>
            </Card.Body>
          </Card>
        )}
      </div>

      {isDirty && !isReadOnly && (
        <div
          className="position-sticky bottom-0 mt-4 d-flex align-items-center justify-content-between enq-unsaved-bar"
          style={{ zIndex: 20 }}
          data-testid="unsaved-sticky-bar"
        >
          <div className="enq-unsaved-message">
            <span className="enq-unsaved-icon" aria-hidden="true">
              <FaExclamationTriangle />
            </span>
            <div className="enq-unsaved-copy">
              <span className="enq-unsaved-title">Unsaved draft changes</span>
              <span className="enq-unsaved-description">
                You have changes that haven't been saved yet.
              </span>
            </div>
          </div>
          <div className="d-flex enq-unsaved-actions">
            <Button
              size="sm"
              variant="outline-secondary"
              className="enq-unsaved-discard"
              disabled={saving || publishing}
              onClick={handleDiscardChanges}
            >
              <FaUndo className="me-1" aria-hidden="true" />
              Discard
            </Button>
            <Button
              size="sm"
              className="enq-btn-primary enq-unsaved-save"
              disabled={saving || publishing}
              onClick={handleSaveDraft}
            >
              <FaSave className="me-1" aria-hidden="true" />
              {saving ? "Saving..." : "Save Draft"}
            </Button>
          </div>
        </div>
      )}

      <Modal
        show={showPreviewModal}
        onHide={() => setShowPreviewModal(false)}
        size="lg"
        centered
        scrollable
        dialogClassName="enq-preview-modal"
      >
        <Modal.Header closeButton className="enq-preview-header">
          <Modal.Title className="enq-preview-title">
            <span className="enq-preview-title-icon" aria-hidden="true">
              <FaEye />
            </span>
            <span>Form Draft Preview</span>
          </Modal.Title>
          <ButtonGroup
            size="sm"
            className="enq-preview-switcher"
            aria-label="Preview viewport"
          >
            <Button
              variant={previewViewport === "desktop" ? "dark" : "outline-secondary"}
              className={`enq-preview-switch-btn ${previewViewport === "desktop" ? "is-active" : ""}`}
              onClick={() => setPreviewViewport("desktop")}
            >
              <FaDesktop className="me-1" aria-hidden="true" />
              Desktop
            </Button>
            <Button
              variant={previewViewport === "mobile" ? "dark" : "outline-secondary"}
              className={`enq-preview-switch-btn ${previewViewport === "mobile" ? "is-active" : ""}`}
              onClick={() => setPreviewViewport("mobile")}
            >
              <FaMobileAlt className="me-1" aria-hidden="true" />
              Mobile
            </Button>
          </ButtonGroup>
        </Modal.Header>
        <Modal.Body className="enq-preview-body">
          <div
            className={`mx-auto enq-preview-frame ${previewViewport === "mobile" ? "is-mobile" : "is-desktop"}`}
            data-testid="form-preview-modal-body"
          >
            <DynamicEnquiryForm
              fields={config.fields}
              values={previewValues}
              onChange={(key, val) =>
                setPreviewValues((prev) => ({ ...prev, [key]: val }))
              }
              previewMode={true}
              title={config.title}
              description={config.description}
              submitLabel="Submit Enquiry"
              onSubmit={() =>
                toast.info("Preview looks valid — no enquiry was saved.")
              }
            />
          </div>
        </Modal.Body>
      </Modal>

      <ConfirmModal
        isOpen={Boolean(pendingNavTarget)}
        onClose={() => setPendingNavTarget(null)}
        onConfirm={() => {
          const target = pendingNavTarget;
          setPendingNavTarget(null);
          setIsDirty(false);
          if (target) navigate(target);
        }}
        title="Discard unsaved changes?"
        message="You have unsaved form builder changes. Leaving now will discard them."
        type="warning"
        confirmText="Leave without saving"
      />

      <ConfirmModal
        isOpen={showPublishModal}
        onClose={() => setShowPublishModal(false)}
        onConfirm={handleConfirmPublish}
        title="Publish Enquiry Form?"
        message={
          isDirty
            ? "This will save your current draft and publish your enquiry form live on the NOVAA Link and authorized embeds."
            : "This will make your configured enquiry form live on the NOVAA Link and authorized embeds."
        }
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
