import React, { useState, useEffect, useCallback, useContext } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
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
  FaStickyNote,
  FaHistory,
  FaLink,
  FaUserGraduate,
  FaSlidersH,
  FaCheckCircle,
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

const formatDateInputValue = (value) => {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
};

const formatSnapshotValue = (snap) => {
  if (snap.value === null || snap.value === undefined || snap.value === "") {
    return "—";
  }
  if (snap.type === "date") {
    const d = new Date(snap.value);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString("en-IN");
    }
  }
  if (typeof snap.value === "object") {
    return snap.value.name || JSON.stringify(snap.value);
  }
  return String(snap.value);
};

const formatHistoryValue = (val) => {
  if (val === null || val === undefined || val === "") return "—";
  if (typeof val === "object") return JSON.stringify(val);
  return String(val);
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
  const { user, hasPermission } = useContext(AuthContext) || {};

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
  const [actionSuccess, setActionSuccess] = useState("");

  const [selectedStatus, setSelectedStatus] = useState("");
  const [selectedAssignee, setSelectedAssignee] = useState("");
  const [followUpInput, setFollowUpInput] = useState("");
  const [noteText, setNoteText] = useState("");
  const [noteFollowUpDate, setNoteFollowUpDate] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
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
      logger.logError("Failed to load enquiry detail", err);
      setError({
        message: err.response?.data?.message || "Failed to load enquiry details",
        statusCode: err.response?.status,
        errorCode: err.response?.data?.code,
      });
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const showSuccess = (msg) => {
    setActionError("");
    setActionSuccess(msg);
    toast.success(msg);
  };

  const showErr = (err, fallback) => {
    const msg = err?.response?.data?.message || fallback;
    setActionSuccess("");
    setActionError(msg);
    toast.error(msg);
  };

  const handleStatusChange = async (newStatus) => {
    if (!canEdit || !newStatus) return;
    setSubmitting(true);
    try {
      await updateStatus(id, newStatus);
      showSuccess("Enquiry status updated");
      await loadDetail();
    } catch (err) {
      logger.logError("Failed to update enquiry status", err);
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
      await loadDetail();
    } catch (err) {
      logger.logError("Failed to assign enquiry", err);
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
      await loadDetail();
    } catch (err) {
      logger.logError("Failed to update follow-up date", err);
      showErr(err, "Failed to update follow-up date");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddNote = async (e) => {
    e.preventDefault();
    if (!canEdit || !noteText.trim()) return;
    setSubmitting(true);
    try {
      await addNote(id, {
        note: noteText.trim(),
        followUpDate: noteFollowUpDate || undefined,
      });
      setNoteText("");
      setNoteFollowUpDate("");
      showSuccess("Note added successfully");
      await loadDetail();
    } catch (err) {
      logger.logError("Failed to add enquiry note", err);
      showErr(err, "Failed to add note");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <Container fluid className="py-3 enq-page">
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

  const todayStr = new Date().toISOString().slice(0, 10);
  const src = enquiry.source || {};

  return (
    <Container fluid className="py-3 enq-page">
      <Breadcrumb
        items={[
          { label: "Dashboard", path: "/dashboard" },
          { label: "Enquiries", path: "/enquiries" },
          { label: enquiry.enquiryNumber || "Detail" },
        ]}
      />

      <PageHeader
        icon={FaEnvelopeOpenText}
        title={enquiry.fullName || enquiry.enquiryNumber}
        subtitle={`Enquiry ${enquiry.enquiryNumber} • Submitted ${formatDateTime(enquiry.createdAt)}`}
        onBack={() => navigate("/enquiries")}
        backLabel="Back to Enquiries"
        actions={
          <span title="Coming soon" data-testid="convert-tooltip-wrapper">
            <Button
              size="sm"
              className="enq-header-btn"
              disabled
              title="Coming soon"
              style={{ pointerEvents: "none", opacity: 0.72 }}
            >
              <FaUserGraduate className="me-1" />
              Convert to admission application
            </Button>
          </span>
        }
      >
        <span className={`enq-status-pill enq-status-${enquiry.status}`}>
          {enquiry.status}
        </span>
        {enquiry.isDuplicate && (
          <Badge bg="warning" text="dark" pill>
            <FaExclamationTriangle className="me-1" />
            Possible Duplicate
          </Badge>
        )}
      </PageHeader>

      {isPrincipal && (
        <Alert variant="info" className="mb-3 border-0 shadow-sm">
          Read-only view: Principals can review enquiries, notes, and history,
          while status and follow-up changes are restricted to Admissions staff.
        </Alert>
      )}

      {enquiry.isDuplicate && (
        <Alert variant="warning" className="mb-3 border-0 shadow-sm">
          <FaExclamationTriangle className="me-2" />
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
        </Alert>
      )}

      {actionSuccess && (
        <Alert
          variant="success"
          dismissible
          onClose={() => setActionSuccess("")}
          className="border-0 shadow-sm"
        >
          <FaCheckCircle className="me-2" />
          {actionSuccess}
        </Alert>
      )}
      {actionError && (
        <Alert
          variant="danger"
          dismissible
          onClose={() => setActionError("")}
          className="border-0 shadow-sm"
        >
          {actionError}
        </Alert>
      )}

      <Row className="g-4">
        {/* Left Column: Details, Snapshots, Source, Notes, History */}
        <Col lg={8}>
          <Card className="enq-card mb-4">
            <Card.Header className="enq-card-header">
              <h6 className="enq-section-title">
                <span className="enq-section-icon">
                  <FaEnvelopeOpenText />
                </span>
                Submitted Information
              </h6>
              <span className="enq-number-pill">{enquiry.enquiryNumber}</span>
            </Card.Header>
            <Card.Body className="p-3 p-md-4">
              <Row className="g-3 mb-3">
                <Col sm={6}>
                  <div className="enq-info-tile">
                    <div className="enq-info-label">Full Name</div>
                    <div className="enq-info-value">
                      {enquiry.fullName || "—"}
                    </div>
                  </div>
                </Col>
                <Col sm={6}>
                  <div className="enq-info-tile">
                    <div className="enq-info-label">Email</div>
                    <div className="enq-info-value">{enquiry.email || "—"}</div>
                  </div>
                </Col>
                <Col sm={6}>
                  <div className="enq-info-tile">
                    <div className="enq-info-label">Phone</div>
                    <div className="enq-info-value">{enquiry.phone || "—"}</div>
                  </div>
                </Col>
                <Col sm={6}>
                  <div className="enq-info-tile">
                    <div className="enq-info-label">City / State</div>
                    <div className="enq-info-value">
                      {[enquiry.city, enquiry.state].filter(Boolean).join(", ") ||
                        "—"}
                    </div>
                  </div>
                </Col>
                <Col sm={6}>
                  <div className="enq-info-tile">
                    <div className="enq-info-label">Qualification</div>
                    <div className="enq-info-value">
                      {enquiry.qualification || "—"}
                    </div>
                  </div>
                </Col>
                <Col sm={6}>
                  <div className="enq-info-tile">
                    <div className="enq-info-label">Date of Birth</div>
                    <div className="enq-info-value">
                      {enquiry.dateOfBirth
                        ? new Date(enquiry.dateOfBirth).toLocaleDateString(
                            "en-IN"
                          )
                        : "—"}
                    </div>
                  </div>
                </Col>
                {enquiry.message && (
                  <Col xs={12}>
                    <div className="enq-info-tile">
                      <div className="enq-info-label">Message</div>
                      <div className="enq-info-value fw-normal">
                        {enquiry.message}
                      </div>
                    </div>
                  </Col>
                )}
              </Row>

              {Array.isArray(enquiry.fieldSnapshots) &&
                enquiry.fieldSnapshots.length > 0 && (
                  <>
                    <hr className="my-4" />
                    <div className="d-flex justify-content-between align-items-center mb-3">
                      <h6 className="fw-bold mb-0" style={{ color: "#0f3a4a" }}>
                        Form Snapshot (v{enquiry.formVersion || 1})
                      </h6>
                      <span className="small text-muted">
                        Preserved as submitted
                      </span>
                    </div>
                    <Row className="g-3">
                      {enquiry.fieldSnapshots.map((snap) => (
                        <Col sm={6} key={snap.fieldId || snap.key}>
                          <div className="enq-info-tile">
                            <div className="enq-info-label">{snap.label}</div>
                            <div className="enq-info-value">
                              {formatSnapshotValue(snap)}
                            </div>
                          </div>
                        </Col>
                      ))}
                    </Row>
                  </>
                )}
            </Card.Body>
          </Card>

          <Card className="enq-card mb-4">
            <Card.Header className="enq-card-header">
              <h6 className="enq-section-title">
                <span className="enq-section-icon">
                  <FaLink />
                </span>
                Source &amp; Attribution
              </h6>
              <span className="enq-channel-pill">
                {src.channel || "NOVAA_LINK"}
              </span>
            </Card.Header>
            <Card.Body className="p-3 p-md-4">
              <Row className="g-3 small">
                <Col sm={4}>
                  <div className="enq-info-tile">
                    <div className="enq-info-label">Channel</div>
                    <div className="enq-info-value">
                      {src.channel || "NOVAA_LINK"}
                    </div>
                  </div>
                </Col>
                <Col sm={4}>
                  <div className="enq-info-tile">
                    <div className="enq-info-label">UTM Source</div>
                    <div className="enq-info-value">{src.utmSource || "—"}</div>
                  </div>
                </Col>
                <Col sm={4}>
                  <div className="enq-info-tile">
                    <div className="enq-info-label">UTM Medium</div>
                    <div className="enq-info-value">{src.utmMedium || "—"}</div>
                  </div>
                </Col>
                <Col sm={4}>
                  <div className="enq-info-tile">
                    <div className="enq-info-label">UTM Campaign</div>
                    <div className="enq-info-value">
                      {src.utmCampaign || "—"}
                    </div>
                  </div>
                </Col>
                <Col sm={4}>
                  <div className="enq-info-tile">
                    <div className="enq-info-label">UTM Term</div>
                    <div className="enq-info-value">{src.utmTerm || "—"}</div>
                  </div>
                </Col>
                <Col sm={4}>
                  <div className="enq-info-tile">
                    <div className="enq-info-label">UTM Content</div>
                    <div className="enq-info-value">
                      {src.utmContent || "—"}
                    </div>
                  </div>
                </Col>
                <Col sm={6}>
                  <div className="enq-info-tile">
                    <div className="enq-info-label">Referrer</div>
                    <div className="enq-info-value text-break">
                      {src.referrer || "—"}
                    </div>
                  </div>
                </Col>
                <Col sm={6}>
                  <div className="enq-info-tile">
                    <div className="enq-info-label">Landing / Embed URL</div>
                    <div className="enq-info-value text-break">
                      {src.landingUrl || src.embedDomain || "—"}
                    </div>
                  </div>
                </Col>
              </Row>
            </Card.Body>
          </Card>

          {/* Notes */}
          <Card className="enq-card mb-4">
            <Card.Header className="enq-card-header">
              <h6 className="enq-section-title">
                <span className="enq-section-icon">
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
                <Form.Group className="mb-2">
                  <Form.Label className="small fw-semibold text-muted">
                    Add Internal Note
                  </Form.Label>
                  <Form.Control
                    as="textarea"
                    rows={3}
                    placeholder="Record call summary or next steps..."
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    disabled={!canEdit || submitting}
                    aria-label="Enquiry note"
                  />
                </Form.Group>
                <Row className="g-2 align-items-end">
                  <Col sm={5}>
                    <Form.Label className="small text-muted">
                      Optional Next Follow-up Date
                    </Form.Label>
                    <Form.Control
                      type="date"
                      min={todayStr}
                      value={noteFollowUpDate}
                      onChange={(e) => setNoteFollowUpDate(e.target.value)}
                      disabled={!canEdit || submitting}
                      aria-label="Note follow-up date"
                    />
                  </Col>
                  <Col sm="auto">
                    <Button
                      type="submit"
                      className="enq-btn-primary"
                      disabled={!canEdit || submitting || !noteText.trim()}
                    >
                      Add Note
                    </Button>
                  </Col>
                </Row>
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
                          <FaCalendarAlt className="me-1" />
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

          {/* History Timeline */}
          <Card className="enq-card">
            <Card.Header className="enq-card-header">
              <h6 className="enq-section-title">
                <span className="enq-section-icon">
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
                  {enquiry.history.map((h) => (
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
                        {(h.oldValue !== null || h.newValue !== null) && (
                          <>
                            {" "}
                            • {formatHistoryValue(h.oldValue)} &rarr;{" "}
                            {formatHistoryValue(h.newValue)}
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card.Body>
          </Card>
        </Col>

        {/* Right Column: Management Controls */}
        <Col lg={4}>
          <div className="sticky-top" style={{ top: "1rem" }}>
            <Card className="enq-card mb-4">
              <Card.Header className="enq-card-header">
                <h6 className="enq-section-title">
                  <span className="enq-section-icon">
                    <FaSlidersH />
                  </span>
                  Workflow Controls
                </h6>
              </Card.Header>
              <Card.Body className="p-3 p-md-4">
                <Form.Group className="mb-3">
                  <Form.Label className="small fw-semibold text-muted">
                    Status
                  </Form.Label>
                  <Form.Select
                    value={selectedStatus}
                    onChange={(e) => {
                      const next = e.target.value;
                      setSelectedStatus(next);
                      handleStatusChange(next);
                    }}
                    disabled={!canEdit || submitting}
                    aria-label="Enquiry status"
                  >
                    {EDITABLE_ENQUIRY_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s.replace(/_/g, " ")}
                      </option>
                    ))}
                  </Form.Select>
                </Form.Group>

                <Form.Group className="mb-3">
                  <Form.Label className="small fw-semibold text-muted">
                    <FaUserTie className="me-1" />
                    Assigned Staff
                  </Form.Label>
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
                        {st.name || st.id} ({st.role})
                      </option>
                    ))}
                  </Form.Select>
                </Form.Group>

                <Form.Group className="mb-3">
                  <Form.Label className="small fw-semibold text-muted">
                    <FaCalendarAlt className="me-1" />
                    Next Follow-up Date
                  </Form.Label>
                  <Form.Control
                    type="date"
                    min={todayStr}
                    value={followUpInput}
                    onChange={(e) => setFollowUpInput(e.target.value)}
                    disabled={!canEdit || submitting}
                    aria-label="Next follow-up date"
                  />
                </Form.Group>
                <div className="d-flex gap-2">
                  <Button
                    size="sm"
                    className="enq-btn-outline-teal flex-grow-1"
                    disabled={!canEdit || submitting || !followUpInput}
                    onClick={() => handleSaveFollowUp(followUpInput)}
                  >
                    Save Date
                  </Button>
                  <Button
                    variant="outline-secondary"
                    size="sm"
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
          </div>
        </Col>
      </Row>
    </Container>
  );
}
