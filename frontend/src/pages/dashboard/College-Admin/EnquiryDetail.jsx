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
  ListGroup,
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

const STATUS_BADGE_MAP = {
  NEW: "primary",
  CONTACTED: "info",
  FOLLOW_UP: "warning",
  CONVERTED: "success",
  NOT_INTERESTED: "secondary",
  INVALID: "danger",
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
      <Container fluid className="py-3">
        <Loading text="Loading enquiry details..." />
      </Container>
    );
  }

  if (error || !enquiry) {
    return (
      <Container fluid className="py-3">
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
    <Container fluid className="py-3">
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
          <span
            title="Coming soon"
            data-testid="convert-tooltip-wrapper"
          >
            <Button
              variant="light"
              size="sm"
              disabled
              title="Coming soon"
              style={{ pointerEvents: "none" }}
            >
              <FaUserGraduate className="me-1" />
              Convert to admission application
            </Button>
          </span>
        }
      >
        <Badge bg={STATUS_BADGE_MAP[enquiry.status] || "secondary"}>
          {enquiry.status}
        </Badge>
        {enquiry.isDuplicate && (
          <Badge bg="warning" text="dark">
            <FaExclamationTriangle className="me-1" />
            Possible Duplicate
          </Badge>
        )}
      </PageHeader>

      {isPrincipal && (
        <Alert variant="info" className="mb-3">
          Read-only view: Principals can review enquiries, notes, and history,
          while status and follow-up changes are restricted to Admissions staff.
        </Alert>
      )}

      {enquiry.isDuplicate && (
        <Alert variant="warning" className="mb-3">
          <FaExclamationTriangle className="me-2" />
          This enquiry was flagged as a possible duplicate of an earlier
          submission.
          {enquiry.duplicateOfId && (
            <>
              {" "}
              <Link to={`/enquiries/${enquiry.duplicateOfId}`} className="fw-bold">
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
        >
          {actionSuccess}
        </Alert>
      )}
      {actionError && (
        <Alert
          variant="danger"
          dismissible
          onClose={() => setActionError("")}
        >
          {actionError}
        </Alert>
      )}

      <Row className="g-4">
        {/* Left Column: Details, Snapshots, Source, Notes, History */}
        <Col lg={8}>
          <Card className="shadow-sm border-0 mb-4">
            <Card.Header className="bg-white fw-bold">
              Submitted Information
            </Card.Header>
            <Card.Body>
              <Row className="g-3 mb-3">
                <Col sm={6}>
                  <div className="small text-muted">Full Name</div>
                  <div className="fw-semibold">{enquiry.fullName || "—"}</div>
                </Col>
                <Col sm={6}>
                  <div className="small text-muted">Email</div>
                  <div className="fw-semibold">{enquiry.email || "—"}</div>
                </Col>
                <Col sm={6}>
                  <div className="small text-muted">Phone</div>
                  <div className="fw-semibold">{enquiry.phone || "—"}</div>
                </Col>
                <Col sm={6}>
                  <div className="small text-muted">City / State</div>
                  <div className="fw-semibold">
                    {[enquiry.city, enquiry.state].filter(Boolean).join(", ") || "—"}
                  </div>
                </Col>
                <Col sm={6}>
                  <div className="small text-muted">Qualification</div>
                  <div className="fw-semibold">
                    {enquiry.qualification || "—"}
                  </div>
                </Col>
                <Col sm={6}>
                  <div className="small text-muted">Date of Birth</div>
                  <div className="fw-semibold">
                    {enquiry.dateOfBirth
                      ? new Date(enquiry.dateOfBirth).toLocaleDateString("en-IN")
                      : "—"}
                  </div>
                </Col>
                {enquiry.message && (
                  <Col xs={12}>
                    <div className="small text-muted">Message</div>
                    <div className="p-2 bg-light rounded">{enquiry.message}</div>
                  </Col>
                )}
              </Row>

              {Array.isArray(enquiry.fieldSnapshots) &&
                enquiry.fieldSnapshots.length > 0 && (
                  <>
                    <hr />
                    <h6 className="fw-bold mb-3">
                      Form Snapshot (v{enquiry.formVersion || 1})
                    </h6>
                    <Row className="g-3">
                      {enquiry.fieldSnapshots.map((snap) => (
                        <Col sm={6} key={snap.fieldId || snap.key}>
                          <div className="small text-muted">{snap.label}</div>
                          <div className="fw-semibold">
                            {formatSnapshotValue(snap)}
                          </div>
                        </Col>
                      ))}
                    </Row>
                  </>
                )}
            </Card.Body>
          </Card>

          <Card className="shadow-sm border-0 mb-4">
            <Card.Header className="bg-white fw-bold">
              <FaLink className="me-2 text-muted" />
              Source &amp; Attribution
            </Card.Header>
            <Card.Body>
              <Row className="g-3 small">
                <Col sm={4}>
                  <div className="text-muted">Channel</div>
                  <div className="fw-semibold">{src.channel || "NOVAA_LINK"}</div>
                </Col>
                <Col sm={4}>
                  <div className="text-muted">UTM Source</div>
                  <div className="fw-semibold">{src.utmSource || "—"}</div>
                </Col>
                <Col sm={4}>
                  <div className="text-muted">UTM Medium</div>
                  <div className="fw-semibold">{src.utmMedium || "—"}</div>
                </Col>
                <Col sm={4}>
                  <div className="text-muted">UTM Campaign</div>
                  <div className="fw-semibold">{src.utmCampaign || "—"}</div>
                </Col>
                <Col sm={4}>
                  <div className="text-muted">UTM Term</div>
                  <div className="fw-semibold">{src.utmTerm || "—"}</div>
                </Col>
                <Col sm={4}>
                  <div className="text-muted">UTM Content</div>
                  <div className="fw-semibold">{src.utmContent || "—"}</div>
                </Col>
                <Col sm={6}>
                  <div className="text-muted">Referrer</div>
                  <div className="fw-semibold text-break">
                    {src.referrer || "—"}
                  </div>
                </Col>
                <Col sm={6}>
                  <div className="text-muted">Landing / Embed URL</div>
                  <div className="fw-semibold text-break">
                    {src.landingUrl || src.embedDomain || "—"}
                  </div>
                </Col>
              </Row>
            </Card.Body>
          </Card>

          {/* Notes */}
          <Card className="shadow-sm border-0 mb-4">
            <Card.Header className="bg-white fw-bold">
              <FaStickyNote className="me-2 text-muted" />
              Internal Follow-up Notes ({(enquiry.notes || []).length})
            </Card.Header>
            <Card.Body>
              <Form onSubmit={handleAddNote} className="mb-4">
                <Form.Group className="mb-2">
                  <Form.Label className="small fw-semibold">Add Note</Form.Label>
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
                      variant="primary"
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
                <ListGroup variant="flush">
                  {enquiry.notes.map((n) => (
                    <ListGroup.Item key={n._id} className="px-0">
                      <div className="d-flex justify-content-between small text-muted mb-1">
                        <strong>{n.authorName || "Staff"}</strong>
                        <span>{formatDateTime(n.createdAt)}</span>
                      </div>
                      <div>{n.note}</div>
                      {n.followUpDate && (
                        <div className="small text-info mt-1">
                          <FaCalendarAlt className="me-1" />
                          Follow-up set for{" "}
                          {new Date(n.followUpDate).toLocaleDateString("en-IN")}
                        </div>
                      )}
                    </ListGroup.Item>
                  ))}
                </ListGroup>
              )}
            </Card.Body>
          </Card>

          {/* History Timeline */}
          <Card className="shadow-sm border-0">
            <Card.Header className="bg-white fw-bold">
              <FaHistory className="me-2 text-muted" />
              Activity History
            </Card.Header>
            <Card.Body>
              {(enquiry.history || []).length === 0 ? (
                <p className="text-muted small mb-0">No history events recorded.</p>
              ) : (
                <ListGroup variant="flush">
                  {enquiry.history.map((h) => (
                    <ListGroup.Item key={h._id} className="px-0 small">
                      <div className="d-flex justify-content-between">
                        <span className="fw-semibold">{h.eventType}</span>
                        <span className="text-muted">
                          {formatDateTime(h.createdAt)}
                        </span>
                      </div>
                      <div className="text-muted">
                        By: {h.performedByName || "Public / System"}
                        {(h.oldValue !== null || h.newValue !== null) && (
                          <>
                            {" "}
                            • {formatHistoryValue(h.oldValue)} &rarr;{" "}
                            {formatHistoryValue(h.newValue)}
                          </>
                        )}
                      </div>
                    </ListGroup.Item>
                  ))}
                </ListGroup>
              )}
            </Card.Body>
          </Card>
        </Col>

        {/* Right Column: Management Controls */}
        <Col lg={4}>
          <Card className="shadow-sm border-0 mb-4">
            <Card.Header className="bg-white fw-bold">
              Workflow Controls
            </Card.Header>
            <Card.Body>
              <Form.Group className="mb-3">
                <Form.Label className="small fw-semibold">Status</Form.Label>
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
                <Form.Label className="small fw-semibold">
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

              <Form.Group className="mb-2">
                <Form.Label className="small fw-semibold">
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
                  variant="outline-primary"
                  size="sm"
                  disabled={!canEdit || submitting || !followUpInput}
                  onClick={() => handleSaveFollowUp(followUpInput)}
                >
                  Save Date
                </Button>
                <Button
                  variant="outline-secondary"
                  size="sm"
                  disabled={!canEdit || submitting || !enquiry.nextFollowUpDate}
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
        </Col>
      </Row>
    </Container>
  );
}
