import React, { useState, useEffect, useCallback, useContext } from "react";
import { useParams, useNavigate, useLocation, Link } from "react-router-dom";
import {
  Container,
  Row,
  Col,
  Card,
  Form,
  Button,
  Badge,
  Alert,
} from "react-bootstrap";
import {
  FaEnvelopeOpenText,
  FaExclamationTriangle,
  FaUserTie,
  FaCalendarAlt,
  FaPhoneAlt,
  FaStickyNote,
  FaHistory,
  FaLink,
  FaUserGraduate,
  FaSlidersH,
  FaEnvelope,
  FaCopy,
  FaCheck,
  FaWhatsapp,
  FaGraduationCap,
  FaBuilding,
  FaChevronDown,
  FaChevronUp,
} from "react-icons/fa";
import { toast } from "react-toastify";
import Breadcrumb from "../../../components/Breadcrumb";
import PageHeader from "../../../components/PageHeader";
import Loading from "../../../components/Loading";
import ApiError from "../../../components/ApiError";
import { AuthContext } from "../../../auth/AuthContext";
import {
  getEnquiry,
  staffOptions as fetchStaffOptions,
  updateStatus,
  assign,
  setFollowUp,
  addNote,
  EDITABLE_ENQUIRY_STATUSES,
} from "../../../api/enquiry";
import { logger } from "../../../utils/logger";
import "../../../components/enquiry/enquiryTheme.css";

const CHANNEL_LABELS = {
  NOVAA_LINK: "NOVAA Link",
  EXTERNAL_EMBED: "External Website",
  MANUAL: "Manual",
  OTHER: "Other",
};

const ROLE_LABELS = {
  COLLEGE_ADMIN: "Admin",
  ADMISSION_OFFICER: "Admission Officer",
  PRINCIPAL: "Principal",
};

const formatDateTime = (value) => {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const toLocalIsoDate = (value = new Date()) => {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

const formatDateInputValue = (value) => (value ? toLocalIsoDate(value) : "");

const toLocalIsoOffset = (offsetDays = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return toLocalIsoDate(d);
};

const toWhatsAppDigits = (phone) => {
  let digits = String(phone || "").replace(/\D/g, "").replace(/^0+/, "");
  if (digits.length === 10) digits = `91${digits}`;
  return digits.length >= 10 && digits.length <= 15 ? digits : "";
};

const QUICK_NOTE_TEMPLATES = [
  "Called - No answer",
  "Requested callback",
  "Shared course & fee details",
];

const formatStatusLabel = (s) => (s ? String(s).replace(/_/g, " ") : "—");

const formatMatchReason = (matchedOn) => {
  if (!Array.isArray(matchedOn) || matchedOn.length === 0) return "";
  const hasEmail = matchedOn.includes("email");
  const hasPhone = matchedOn.includes("phone");
  if (hasEmail && hasPhone) return "Both";
  if (hasPhone) return "Phone";
  if (hasEmail) return "Email";
  return "";
};

const formatSnapshotValue = (snap, enquiry) => {
  if (snap.type === "department" && enquiry?.departmentName) {
    return enquiry.departmentName;
  }
  if (snap.type === "course" && enquiry?.courseName) {
    return enquiry.courseName;
  }
  if (snap.value === null || snap.value === undefined || snap.value === "") {
    return "—";
  }
  if (snap.type === "date") {
    const d = new Date(snap.value);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
    }
  }
  if (typeof snap.value === "object") {
    return snap.value.name || JSON.stringify(snap.value);
  }
  return String(snap.value);
};

const formatHistoryDetail = (h, staffMap) => {
  if (h.eventType === "CREATED") {
    const nv = h.newValue && typeof h.newValue === "object" ? h.newValue : null;
    if (!nv) return "";
    const channelLabel = CHANNEL_LABELS[nv.channel] || nv.channel || "Online Form";
    const statusLabel = nv.status ? formatStatusLabel(nv.status) : "NEW";
    return `Submitted via ${channelLabel} • Initial status: ${statusLabel}${
      nv.isDuplicate ? " (Possible duplicate)" : ""
    }`;
  }
  if (h.eventType === "STATUS_CHANGED") {
    return `${formatStatusLabel(h.oldValue)} → ${formatStatusLabel(h.newValue)}`;
  }
  if (h.eventType === "ASSIGNED") {
    const fromName =
      h.oldValueName || (h.oldValue ? staffMap.get(String(h.oldValue)) || "Staff" : "Unassigned");
    const toName =
      h.newValueName || (h.newValue ? staffMap.get(String(h.newValue)) || "Staff" : "Unassigned");
    return `${fromName} → ${toName}`;
  }
  if (h.eventType === "FOLLOW_UP_UPDATED") {
    const fmt = (v) => {
      if (!v) return "Unset";
      const d = new Date(v);
      return Number.isNaN(d.getTime())
        ? String(v)
        : d.toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric",
          });
    };
    return `${fmt(h.oldValue)} → ${fmt(h.newValue)}`;
  }
  if (h.oldValue === null && h.newValue === null) return "";
  const stringifyClean = (v) => {
    if (v === null || v === undefined || v === "") return "—";
    if (typeof v === "object") return Object.values(v).filter(Boolean).join(", ");
    return String(v);
  };
  return `${stringifyClean(h.oldValue)} → ${stringifyClean(h.newValue)}`;
};

const HISTORY_EVENT_LABELS = {
  CREATED: "Enquiry submitted",
  STATUS_CHANGED: "Status updated",
  ASSIGNED: "Assignee updated",
  NOTE_ADDED: "Internal note added",
  FOLLOW_UP_UPDATED: "Follow-up date updated",
  CONVERTED: "Converted to admission",
};

export default function EnquiryDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, hasPermission } = useContext(AuthContext) || {};

  const backToListPath = location.state?.fromSearch
    ? `/enquiries${location.state.fromSearch}`
    : "/enquiries";
  const currentUserId = String(user?.realId || user?._id || user?.id || "");
  const isPrincipal = user?.role === "PRINCIPAL";
  const canEdit =
    !isPrincipal &&
    (["COLLEGE_ADMIN", "ADMISSION_OFFICER"].includes(user?.role) ||
      Boolean(hasPermission?.("enquiry", "UPDATE")) ||
      Boolean(hasPermission?.("enquiry", "MANAGE")));

  const [enquiry, setEnquiry] = useState(null);
  const [staffList, setStaffList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState("");
  const [copiedKey, setCopiedKey] = useState("");
  const [showEmptyFields, setShowEmptyFields] = useState(false);

  const [selectedStatus, setSelectedStatus] = useState("");
  const [selectedAssignee, setSelectedAssignee] = useState("");
  const [followUpInput, setFollowUpInput] = useState("");
  const [noteText, setNoteText] = useState("");
  const [noteFollowUpDate, setNoteFollowUpDate] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadDetail = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const [detailData, staffData] = await Promise.all([
          getEnquiry(id),
          fetchStaffOptions(),
        ]);
        setEnquiry(detailData);
        setStaffList(staffData);
        setSelectedStatus(detailData.status || "NEW");
        setSelectedAssignee(
          detailData.assignedTo ? String(detailData.assignedTo) : ""
        );
        setFollowUpInput(formatDateInputValue(detailData.nextFollowUpDate));
      } catch (err) {
        logger.error("Failed to load enquiry detail", err);
        if (!silent) {
          setError({
            message: err.response?.data?.message || "Failed to load enquiry details",
            statusCode: err.response?.status,
            errorCode: err.response?.data?.code,
          });
        } else {
          toast.error(err.response?.data?.message || "Failed to refresh enquiry");
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [id]
  );

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const showSuccess = (msg) => {
    setActionError("");
    toast.success(msg);
  };

  const showErr = (err, fallback) => {
    const msg = err?.response?.data?.message || fallback;
    setActionError(msg);
    toast.error(msg);
  };

  const handleCopy = async (text, key, label) => {
    if (!text) return;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(String(text));
      }
      setCopiedKey(key);
      toast.success(`${label} copied`);
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? "" : prev));
      }, 1800);
    } catch {
      toast.error(`Unable to copy ${label.toLowerCase()}`);
    }
  };

  const handleStatusChange = async (newStatus) => {
    if (!canEdit || !newStatus) return;
    setSubmitting(true);
    try {
      await updateStatus(id, newStatus);
      showSuccess("Enquiry status updated");
      await loadDetail({ silent: true });
    } catch (err) {
      logger.error("Failed to update enquiry status", err);
      showErr(err, "Failed to update status");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAssignChange = async (newAssigneeId) => {
    if (!canEdit) return;
    setSubmitting(true);
    try {
      await assign(id, newAssigneeId || null);
      showSuccess("Enquiry assignment updated");
      await loadDetail({ silent: true });
    } catch (err) {
      logger.error("Failed to assign enquiry", err);
      showErr(err, "Failed to update assignee");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveFollowUp = async (dateVal) => {
    if (!canEdit) return;
    setSubmitting(true);
    try {
      await setFollowUp(id, dateVal || null);
      showSuccess(dateVal ? "Follow-up date updated" : "Follow-up date cleared");
      await loadDetail({ silent: true });
    } catch (err) {
      logger.error("Failed to update follow-up date", err);
      showErr(err, "Failed to update follow-up date");
    } finally {
      setSubmitting(false);
    }
  };

  const submitNote = async () => {
    if (!canEdit || !noteText.trim() || submitting) return;
    setSubmitting(true);
    try {
      await addNote(id, {
        note: noteText.trim(),
        followUpDate: noteFollowUpDate || undefined,
      });
      setNoteText("");
      setNoteFollowUpDate("");
      showSuccess("Note added successfully");
      await loadDetail({ silent: true });
    } catch (err) {
      logger.error("Failed to add enquiry note", err);
      showErr(err, "Failed to add note");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddNote = async (e) => {
    e.preventDefault();
    await submitNote();
  };

  if (loading) {
    return (
      <Container fluid className="py-3 enq-page enq-detail">
        <Loading text="Loading enquiry details..." />
      </Container>
    );
  }

  if (error || !enquiry) {
    return (
      <Container fluid className="py-3 enq-page">
        <ApiError
          title="Unable to Load Enquiry"
          message={error?.message || "Enquiry not found"}
          statusCode={error?.statusCode}
          errorCode={error?.errorCode}
          onRetry={loadDetail}
          onGoBack={() => navigate("/enquiries")}
        />
      </Container>
    );
  }

  const todayStr = toLocalIsoDate();
  const src = enquiry.source || {};
  const staffMap = new Map(
    (staffList || []).map((st) => [String(st.id), st.name || st.id])
  );
  const snapshots = Array.isArray(enquiry.fieldSnapshots)
    ? enquiry.fieldSnapshots
    : [];
  const snapshotKeys = new Set(snapshots.map((s) => s.key));

  const fallbackTiles = [];
  if (!snapshotKeys.has("fullName") && (enquiry.fullName || snapshots.length === 0)) {
    fallbackTiles.push({ key: "fullName", label: "Full Name", type: "text", value: enquiry.fullName });
  }
  if (!snapshotKeys.has("email") && (enquiry.email || snapshots.length === 0)) {
    fallbackTiles.push({ key: "email", label: "Email", type: "email", value: enquiry.email });
  }
  if (!snapshotKeys.has("phone") && (enquiry.phone || snapshots.length === 0)) {
    fallbackTiles.push({ key: "phone", label: "Phone", type: "phone", value: enquiry.phone });
  }
  if (!snapshotKeys.has("department") && enquiry.departmentName) {
    fallbackTiles.push({ key: "department", label: "Department", type: "department", value: enquiry.departmentName });
  }
  if (!snapshotKeys.has("course") && enquiry.courseName) {
    fallbackTiles.push({ key: "course", label: "Course", type: "course", value: enquiry.courseName });
  }
  if (!snapshotKeys.has("city") && !snapshotKeys.has("state") && (enquiry.city || enquiry.state)) {
    fallbackTiles.push({
      key: "cityState",
      label: "City / State",
      type: "text",
      value: [enquiry.city, enquiry.state].filter(Boolean).join(", "),
    });
  }
  if (!snapshotKeys.has("qualification") && enquiry.qualification) {
    fallbackTiles.push({ key: "qualification", label: "Qualification", type: "text", value: enquiry.qualification });
  }
  if (!snapshotKeys.has("dateOfBirth") && enquiry.dateOfBirth) {
    fallbackTiles.push({ key: "dateOfBirth", label: "Date of Birth", type: "date", value: enquiry.dateOfBirth });
  }
  if (!snapshotKeys.has("message") && enquiry.message) {
    fallbackTiles.push({ key: "message", label: "Message", type: "textarea", value: enquiry.message });
  }

  const submittedEntries = [...snapshots, ...fallbackTiles];
  const answeredEntries = submittedEntries.filter(
    (entry) => formatSnapshotValue(entry, enquiry) !== "—"
  );
  const unansweredEntries = submittedEntries.filter(
    (entry) => formatSnapshotValue(entry, enquiry) === "—"
  );
  const visibleEntries =
    answeredEntries.length === 0 || showEmptyFields
      ? submittedEntries
      : answeredEntries;

  const savedFollowUp = formatDateInputValue(enquiry.nextFollowUpDate);
  const isFollowUpDirty = followUpInput !== savedFollowUp;
  const isFollowUpDueOrOverdue = Boolean(savedFollowUp && savedFollowUp <= todayStr);
  const whatsappDigits = toWhatsAppDigits(enquiry.phone);
  const isCurrentUserInStaffList =
    Boolean(currentUserId) &&
    (staffList || []).some((st) => String(st.id) === currentUserId);
  const isConverted = enquiry.status === "CONVERTED";

  const utmEntries = [
    { label: "UTM Source", value: src.utmSource },
    { label: "UTM Medium", value: src.utmMedium },
    { label: "UTM Campaign", value: src.utmCampaign },
    { label: "UTM Term", value: src.utmTerm },
    { label: "UTM Content", value: src.utmContent },
  ].filter((u) => Boolean(u.value));

  return (
    <Container fluid className="py-3 enq-page enq-detail">
      <Breadcrumb
        items={[
          { label: "Dashboard", path: "/dashboard" },
          { label: "Enquiries", path: backToListPath },
          { label: enquiry.enquiryNumber || "Detail" },
        ]}
      />

      <PageHeader
        icon={FaEnvelopeOpenText}
        title={enquiry.fullName || enquiry.enquiryNumber}
        subtitle={undefined}
        onBack={() => navigate(backToListPath)}
        backLabel="Back"
        actions={
          !isPrincipal ? (
            <span
              title="Coming soon"
              data-testid="convert-tooltip-wrapper"
              className="d-inline-block"
            >
              <Button
                size="sm"
                className="enq-header-btn enq-convert-btn"
                disabled
                title="Coming soon"
              >
                <FaUserGraduate className="me-1" aria-hidden="true" />
                Convert to admission application
                <Badge bg="light" text="dark" pill className="ms-2">
                  Coming soon
                </Badge>
              </Button>
            </span>
          ) : null
        }
      >
        <div className="enq-detail-header-meta">
          <div className="enq-detail-header-row enq-detail-header-number-row">
            <span className="enq-detail-header-enq">
              Enquiry {enquiry.enquiryNumber}
            </span>
            <button
              type="button"
              className="enq-detail-header-copy"
              onClick={() => handleCopy(enquiry.enquiryNumber, "enq", "Enquiry number")}
              aria-label="Copy enquiry number"
            >
              {copiedKey === "enq" ? <FaCheck className="me-1" /> : <FaCopy className="me-1" />}
            </button>
          </div>
          <div className="enq-detail-header-row enq-detail-header-date-row">
            <span className="enq-detail-header-date">
              Submitted {formatDateTime(enquiry.createdAt)}
            </span>
            <span className={`enq-status-pill enq-status-${enquiry.status} enq-hero-status`}>
              {formatStatusLabel(enquiry.status)}
            </span>
          </div>
          {enquiry.isDuplicate && (
            <Badge bg="warning" text="dark" pill>
              <FaExclamationTriangle className="me-1" aria-hidden="true" />
              Possible Duplicate
            </Badge>
          )}
        </div>
      </PageHeader>

      {isPrincipal && (
        <Alert variant="info" className="mb-3 border-0 shadow-sm">
          Read-only view: Principals can review enquiries, notes, and history,
          while status and follow-up changes are restricted to Admissions staff.
        </Alert>
      )}

      {enquiry.isDuplicate && (() => {
        const matchReason = formatMatchReason(enquiry.duplicateMatchedOn);
        return (
          <Alert variant="warning" className="mb-3 border-0 shadow-sm">
            <FaExclamationTriangle className="me-2" />
            {enquiry.duplicateOf ? (
              <>
                This enquiry was flagged as a possible duplicate of{" "}
                <Link
                  to={`/enquiries/${enquiry.duplicateOf._id || enquiry.duplicateOfId}`}
                  className="fw-bold text-decoration-underline"
                >
                  {enquiry.duplicateOf.enquiryNumber || "View original enquiry"}
                </Link>
                {enquiry.duplicateOf.status && (
                  <> ({formatStatusLabel(enquiry.duplicateOf.status)})</>
                )}
                {matchReason && <> · Matched on {matchReason}</>}.
              </>
            ) : (
              <>
                This enquiry was flagged as a possible duplicate of an earlier
                submission.
                {enquiry.duplicateOfId && (
                  <>
                    {" "}
                    <Link
                      to={`/enquiries/${enquiry.duplicateOfId}`}
                      className="fw-bold text-decoration-underline"
                    >
                      View original enquiry
                    </Link>
                  </>
                )}
              </>
            )}
          </Alert>
        );
      })()}

      {actionError && (
        <Alert
          variant="danger"
          dismissible
          onClose={() => setActionError("")}
          className="border-0 shadow-sm"
          role="alert"
        >
          {actionError}
        </Alert>
      )}

      {/* Quick Contact & Summary Strip */}
      <Card className="enq-card mb-3" data-testid="enquiry-quick-contact-bar">
        <Card.Body className="py-2 px-3 d-flex flex-wrap align-items-center justify-content-between gap-2">
          <div className="d-flex flex-wrap align-items-center gap-2">
            {enquiry.departmentName && (
              <Badge bg="light" text="dark" className="border fw-medium px-2 py-1 enq-info-chip">
                <FaBuilding className="me-1 text-muted" aria-hidden="true" />
                {enquiry.departmentName}
              </Badge>
            )}
            {enquiry.courseName && (
              <Badge bg="light" text="dark" className="border fw-medium px-2 py-1 enq-info-chip">
                <FaGraduationCap className="me-1 text-muted" aria-hidden="true" />
                {enquiry.courseName}
              </Badge>
            )}
            {savedFollowUp && (
              <Badge
                bg={isFollowUpDueOrOverdue ? "warning" : "info"}
                text="dark"
                pill
                className="px-2 py-1"
              >
                <FaCalendarAlt className="me-1" aria-hidden="true" />
                Follow-up: {new Date(enquiry.nextFollowUpDate).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}
              </Badge>
            )}
          </div>

          <div className="d-flex flex-wrap align-items-center gap-2">
            {enquiry.phone && (
              <a
                className="enq-act-btn enq-act-btn--call"
                href={`tel:${enquiry.phone}`}
              >
                <FaPhoneAlt aria-hidden="true" />
                Call
              </a>
            )}
            <Button
              className="enq-act-btn"
              onClick={() => handleCopy(enquiry.enquiryNumber, "enq", "Enquiry number")}
              aria-label="Copy enquiry number"
            >
              {copiedKey === "enq" ? <FaCheck className="me-1" /> : <FaCopy className="me-1" />}
              {enquiry.enquiryNumber}
            </Button>
            {enquiry.phone && (
              <>
                <Button
                  className="enq-act-btn"
                  onClick={() => handleCopy(enquiry.phone, "phone", "Phone number")}
                  aria-label="Copy phone number"
                >
                  {copiedKey === "phone" ? <FaCheck className="me-1" /> : <FaCopy className="me-1" />}
                  Copy Phone
                </Button>
                {whatsappDigits && (
                  <a
                    href={`https://wa.me/${whatsappDigits}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="enq-act-btn enq-act-btn--wa"
                    aria-label="Message on WhatsApp"
                  >
                    <FaWhatsapp aria-hidden="true" />
                    WhatsApp
                  </a>
                )}
              </>
            )}
            {enquiry.email && (
              <Button
                className="enq-act-btn"
                onClick={() => handleCopy(enquiry.email, "email", "Email")}
                aria-label="Copy email address"
              >
                {copiedKey === "email" ? <FaCheck className="me-1" /> : <FaEnvelope className="me-1" />}
                Copy Email
              </Button>
            )}
          </div>
        </Card.Body>
      </Card>

      <Row className="g-4">
        {/* Left Column on Desktop (Below Workflow on Mobile): Submitted Details, Notes, Source */}
        <Col lg={8} className="order-2 order-lg-1">
          <Card className="enq-card mb-4">
            <Card.Header className="enq-card-header flex-wrap">
              <h6 className="enq-section-title">
                <span className="enq-section-icon" aria-hidden="true">
                  <FaEnvelopeOpenText />
                </span>
                Submitted Information
              </h6>
              <div className="d-flex align-items-center gap-2">
                {snapshots.length > 0 && (
                  <Badge bg="light" text="dark" className="border" pill>
                    Form v{enquiry.formVersion || 1}
                  </Badge>
                )}
                <span className="enq-number-pill">{enquiry.enquiryNumber}</span>
              </div>
            </Card.Header>
            <Card.Body className="p-3 p-md-4">
              <Row className="g-3">
                {visibleEntries.map((entry) => {
                  const displayText = formatSnapshotValue(entry, enquiry);
                  const isWide = entry.type === "textarea";
                  return (
                    <Col
                      xs={12}
                      sm={isWide ? 12 : 6}
                      key={entry.fieldId || entry.key}
                    >
                      <div className="enq-info-tile">
                        <div className="enq-info-label">{entry.label}</div>
                        <div className="enq-info-value">
                          {entry.type === "email" && displayText !== "—" ? (
                            <a
                              href={`mailto:${displayText}`}
                              className="text-decoration-none"
                              style={{ color: "#0f3a4a" }}
                            >
                              {displayText}
                            </a>
                          ) : entry.type === "phone" && displayText !== "—" ? (
                            <a
                              href={`tel:${displayText}`}
                              className="text-decoration-none"
                              style={{ color: "#0f3a4a" }}
                            >
                              {displayText}
                            </a>
                          ) : (
                            displayText
                          )}
                        </div>
                      </div>
                    </Col>
                  );
                })}
              </Row>
              {answeredEntries.length > 0 && unansweredEntries.length > 0 && (
                <div className="mt-3 pt-2 border-top">
                  <button
                    type="button"
                    className="btn btn-link btn-sm text-muted p-0 text-decoration-none d-inline-flex align-items-center gap-1"
                    onClick={() => setShowEmptyFields((prev) => !prev)}
                  >
                    {showEmptyFields ? <FaChevronUp size={10} /> : <FaChevronDown size={10} />}
                    {showEmptyFields
                      ? `Hide ${unansweredEntries.length} unanswered ${unansweredEntries.length === 1 ? "field" : "fields"}`
                      : `Show ${unansweredEntries.length} unanswered ${unansweredEntries.length === 1 ? "field" : "fields"}`}
                  </button>
                </div>
              )}
            </Card.Body>
          </Card>

          {/* Notes */}
          <Card className="enq-card mb-4">
            <Card.Header className="enq-card-header">
              <h6 className="enq-section-title">
                <span className="enq-section-icon" aria-hidden="true">
                  <FaStickyNote />
                </span>
                Internal Follow-up Notes ({(enquiry.notes || []).length})
              </h6>
            </Card.Header>
            <Card.Body className="p-3 p-md-4">
              <Form
                onSubmit={handleAddNote}
                className="p-3 rounded-3 mb-4"
                style={{ background: "#f8fafc", border: "1px solid #eef2f6" }}
              >
                <Form.Group className="mb-2" controlId="enquiry-note-input">
                  <Form.Label className="small fw-semibold text-muted">
                    Add Internal Note
                  </Form.Label>
                  <Form.Control
                    as="textarea"
                    rows={3}
                    placeholder="Record call summary or next steps... (Ctrl+Enter to submit)"
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                        e.preventDefault();
                        submitNote();
                      }
                    }}
                    disabled={!canEdit || submitting}
                    aria-label="Enquiry note"
                  />
                  {canEdit && (
                    <div className="d-flex flex-wrap gap-1 mt-2">
                      {QUICK_NOTE_TEMPLATES.map((tpl) => (
                          <button
                            key={tpl}
                            type="button"
                            className="enq-quicknote-chip"
                            style={{ fontSize: "0.72rem", padding: "0.18rem 0.55rem" }}
                          onClick={() =>
                            setNoteText((prev) =>
                              prev.trim() ? `${prev.trim()} — ${tpl}` : tpl
                            )
                          }
                        >
                          + {tpl}
                        </button>
                      ))}
                    </div>
                  )}
                </Form.Group>
                <div className="enq-note-row">
                  <div className="enq-note-row-field">
                    <Form.Group controlId="enquiry-note-followup">
                      <Form.Label className="small text-muted mb-1">
                        Update Next Follow-up Date (optional)
                      </Form.Label>
                      <div className="enq-date-wrap">
                        <Form.Control
                          type="date"
                          min={todayStr}
                          value={noteFollowUpDate}
                          onChange={(e) => setNoteFollowUpDate(e.target.value)}
                          disabled={!canEdit || submitting}
                          aria-label="Note follow-up date"
                        />
                        <FaCalendarAlt className="enq-date-icon" aria-hidden="true" />
                      </div>
                      <Form.Text className="text-muted small">
                        Leave blank to keep the current follow-up date.
                      </Form.Text>
                    </Form.Group>
                  </div>
                  <Button
                    type="submit"
                    className="enq-btn-primary"
                    disabled={!canEdit || submitting || !noteText.trim()}
                  >
                    Add Note
                  </Button>
                </div>
              </Form>

              {(enquiry.notes || []).length === 0 ? (
                <p className="text-muted small mb-0">No internal notes yet.</p>
              ) : (
                <div className="d-flex flex-column gap-3">
                  {enquiry.notes.map((n) => (
                    <div
                      key={n._id}
                      className="p-3 rounded-3 border"
                      style={{ background: "#ffffff", borderColor: "#e6e8ec" }}
                    >
                      <div className="d-flex justify-content-between align-items-center small mb-2">
                        <span
                          className="fw-bold"
                          style={{ color: "#0f3a4a" }}
                        >
                          {n.authorName || "Staff"}
                        </span>
                        <span className="text-muted">
                          {formatDateTime(n.createdAt)}
                        </span>
                      </div>
                      <div className="text-dark">{n.note}</div>
                      {n.followUpDate && (
                        <div
                          className="small mt-2 fw-semibold"
                          style={{ color: "#0e7490" }}
                        >
                          <FaCalendarAlt className="me-1" aria-hidden="true" />
                          Follow-up set for{" "}
                          {new Date(n.followUpDate).toLocaleDateString("en-IN")}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Card.Body>
          </Card>

          {/* Source & Attribution */}
          <Card className="enq-card">
            <Card.Header className="enq-card-header">
              <h6 className="enq-section-title">
                <span className="enq-section-icon" aria-hidden="true">
                  <FaLink />
                </span>
                Source &amp; Attribution
              </h6>
              <span className="enq-channel-pill">
                {CHANNEL_LABELS[src.channel] || src.channel || "NOVAA Link"}
              </span>
            </Card.Header>
            <Card.Body className="p-3 p-md-4">
              <Row className="g-3 small">
                {src.referrer && (
                  <Col sm={6}>
                    <div className="enq-info-tile">
                      <div className="enq-info-label">Referrer</div>
                      <div className="enq-info-value text-break">
                        {src.referrer}
                      </div>
                    </div>
                  </Col>
                )}
                {(src.landingUrl || src.embedDomain) && (
                  <Col sm={src.referrer ? 6 : 12}>
                    <div className="enq-info-tile">
                      <div className="enq-info-label">Landing / Embed URL</div>
                      <div className="enq-info-value text-break">
                        {src.landingUrl || src.embedDomain}
                      </div>
                    </div>
                  </Col>
                )}
                {utmEntries.map((u) => (
                  <Col sm={4} key={u.label}>
                    <div className="enq-info-tile">
                      <div className="enq-info-label">{u.label}</div>
                      <div className="enq-info-value">{u.value}</div>
                    </div>
                  </Col>
                ))}
                {!src.referrer &&
                  !src.landingUrl &&
                  !src.embedDomain &&
                  utmEntries.length === 0 && (
                    <Col xs={12}>
                      <span className="text-muted small">
                        Submitted directly via{" "}
                        {CHANNEL_LABELS[src.channel] || "NOVAA Link"} with no extra UTM parameters.
                      </span>
                    </Col>
                  )}
              </Row>
              {answeredEntries.length > 0 && unansweredEntries.length > 0 && (
                <div className="mt-3 pt-2 border-top">
                  <button
                    type="button"
                    className="btn btn-link btn-sm text-muted p-0 text-decoration-none d-inline-flex align-items-center gap-1"
                    onClick={() => setShowEmptyFields((prev) => !prev)}
                  >
                    {showEmptyFields ? <FaChevronUp size={10} /> : <FaChevronDown size={10} />}
                    {showEmptyFields
                      ? `Hide ${unansweredEntries.length} unanswered ${unansweredEntries.length === 1 ? "field" : "fields"}`
                      : `Show ${unansweredEntries.length} unanswered ${unansweredEntries.length === 1 ? "field" : "fields"}`}
                  </button>
                </div>
              )}
            </Card.Body>
          </Card>
        </Col>

        {/* Right Column on Desktop (First on Mobile): Workflow Controls */}
        <Col lg={4} className="order-1 order-lg-2">
          <div className="sticky-top" style={{ top: "1rem" }}>
            <div className="enq-side-stack">
              <Card className="enq-card mb-4">
              <Card.Header className="enq-card-header">
                <h6 className="enq-section-title">
                  <span className="enq-section-icon" aria-hidden="true">
                    <FaSlidersH />
                  </span>
                  Workflow Controls
                </h6>
              </Card.Header>
              <Card.Body className="p-3 p-md-4 enq-wf">
                <Form.Group className="mb-3" controlId="workflow-status-select">
                  <Form.Label className="small fw-semibold text-muted d-block">
                    Status
                  </Form.Label>
                  <div className={`enq-sel enq-sel-${selectedStatus}`}>
                    <Form.Select
                      value={selectedStatus}
                      onChange={(e) => {
                        const next = e.target.value;
                        setSelectedStatus(next);
                        handleStatusChange(next);
                      }}
                      disabled={!canEdit || submitting || isConverted}
                      aria-label="Enquiry status"
                    >
                      {EDITABLE_ENQUIRY_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {formatStatusLabel(s)}
                        </option>
                      ))}
                      {isConverted && <option value="CONVERTED">CONVERTED</option>}
                    </Form.Select>
                  </div>
                </Form.Group>

                <Form.Group className="mb-3" controlId="workflow-assignee-select">
                  <div className="d-flex justify-content-between align-items-center enq-wf-labelrow">
                    <Form.Label className="small fw-semibold text-muted mb-0">
                      <FaUserTie className="me-1" aria-hidden="true" />
                      Assigned Staff
                    </Form.Label>
                    {canEdit &&
                      isCurrentUserInStaffList &&
                      selectedAssignee !== currentUserId && (
                        <button
                          type="button"
                          className="btn btn-link btn-sm p-0 text-decoration-none fw-semibold"
                          disabled={submitting}
                          onClick={() => {
                            setSelectedAssignee(currentUserId);
                            handleAssignChange(currentUserId);
                          }}
                        >
                          Assign to me
                        </button>
                      )}
                  </div>
                  <Form.Select
                    value={selectedAssignee}
                    onChange={(e) => {
                      const next = e.target.value;
                      setSelectedAssignee(next);
                      handleAssignChange(next);
                    }}
                    disabled={!canEdit || submitting}
                    aria-label="Assigned staff"
                  >
                    <option value="">Unassigned</option>
                    {staffList.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name || st.id} ({ROLE_LABELS[st.role] || st.role})
                      </option>
                    ))}
                  </Form.Select>
                </Form.Group>

                <Form.Group className="mb-2" controlId="workflow-followup-date">
                  <div className="d-flex justify-content-between align-items-center enq-wf-labelrow">
                    <Form.Label className="small fw-semibold text-muted mb-0">
                      <FaCalendarAlt className="me-1" aria-hidden="true" />
                      Next Follow-up Date
                    </Form.Label>
                    {isFollowUpDirty && canEdit && (
                      <Badge bg="warning" text="dark" pill>
                        Unsaved
                      </Badge>
                    )}
                  </div>
                  <div className="enq-date-wrap">
                    <Form.Control
                      type="date"
                      min={todayStr}
                      value={followUpInput}
                      onChange={(e) => setFollowUpInput(e.target.value)}
                      disabled={!canEdit || submitting}
                      aria-label="Next follow-up date"
                    />
                    <FaCalendarAlt className="enq-date-icon" aria-hidden="true" />
                  </div>
                </Form.Group>
                {canEdit && (
                  <div className="enq-wf-presets">
                    {[
                      { label: "Today", offset: 0 },
                      { label: "Tomorrow", offset: 1 },
                      { label: "+3 Days", offset: 3 },
                      { label: "+1 Week", offset: 7 },
                    ].map((preset) => {
                      const target = toLocalIsoOffset(preset.offset);
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          className="enq-preset-chip"
                          disabled={submitting}
                          onClick={() => {
                            setFollowUpInput(target);
                            handleSaveFollowUp(target);
                          }}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                )}
                <div className="enq-btn-row">
                  <Button
                    variant={null}
                    className="enq-wf-save"
                    disabled={!canEdit || submitting || !followUpInput}
                    onClick={() => handleSaveFollowUp(followUpInput)}
                  >
                    {isFollowUpDirty ? "Save Date*" : "Save Date"}
                  </Button>
                  <Button
                    variant={null}
                    className="enq-wf-clear"
                    disabled={
                      !canEdit || submitting || !enquiry.nextFollowUpDate
                    }
                    onClick={() => {
                      setFollowUpInput("");
                      handleSaveFollowUp(null);
                    }}
                  >
                    Clear
                  </Button>
                </div>
              </Card.Body>
            </Card>
            <Card className="enq-card mb-4">
              <Card.Header className="enq-card-header">
                <h6 className="enq-section-title">
                  <span className="enq-section-icon" aria-hidden="true">
                    <FaHistory />
                  </span>
                  Activity History
                </h6>
              </Card.Header>
              <Card.Body className="p-3 p-md-4">
                {(enquiry.history || []).length === 0 ? (
                  <p className="text-muted small mb-0">
                    No history events recorded.
                  </p>
                ) : (
                  <div className="enq-timeline">
                    {enquiry.history.map((h) => {
                      const detailText = formatHistoryDetail(h, staffMap);
                      return (
                        <div key={h._id} className="enq-timeline-item small">
                          <span className="enq-timeline-dot" />
                          <div className="d-flex justify-content-between flex-wrap gap-1">
                            <span className="fw-bold text-dark">
                              {HISTORY_EVENT_LABELS[h.eventType] || h.eventType}
                            </span>
                            <span className="text-muted">
                              {formatDateTime(h.createdAt)}
                            </span>
                          </div>
                          <div className="text-muted mt-1">
                            By: {h.performedByName || "Public / System"}
                            {detailText && <> • {detailText}</>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card.Body>
            </Card>
          </div>
        </div>
        </Col>
      </Row>
    </Container>
  );
}
