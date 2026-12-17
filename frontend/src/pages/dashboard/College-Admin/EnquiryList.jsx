import React, { useState, useEffect, useCallback, useContext } from "react";
import { useNavigate } from "react-router-dom";
import {
  Container,
  Row,
  Col,
  Card,
  Table,
  Form,
  Button,
  Badge,
  InputGroup,
} from "react-bootstrap";
import {
  FaEnvelopeOpenText,
  FaSearch,
  FaSyncAlt,
  FaFilter,
  FaCalendarAlt,
  FaUserTie,
  FaExclamationTriangle,
  FaFileCsv,
  FaFileExcel,
  FaSpinner,
  FaWpforms,
  FaTimes,
} from "react-icons/fa";
import Breadcrumb from "../../../components/Breadcrumb";
import PageHeader from "../../../components/PageHeader";
import Pagination from "../../../components/Pagination";
import Loading from "../../../components/Loading";
import ApiError from "../../../components/ApiError";
import {
  list as fetchEnquiriesList,
  stats as fetchEnquiryStats,
  staffOptions as fetchStaffOptions,
  exportEnquiries,
  ENQUIRY_STATUSES,
  ENQUIRY_CHANNELS,
} from "../../../api/enquiry";
import { logger } from "../../../utils/logger";
import { toast } from "react-toastify";
import { AuthContext } from "../../../auth/AuthContext";
import "../../../components/enquiry/enquiryTheme.css";

const CHANNEL_LABELS = {
  NOVAA_LINK: "NOVAA Link",
  EXTERNAL_EMBED: "External Website",
  MANUAL: "Manual",
  OTHER: "Other",
};

const formatDate = (value) => {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const formatStatusLabel = (s) => (s ? s.replace(/_/g, " ") : "—");

const getInitials = (name) => {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

export default function EnquiryList() {
  const navigate = useNavigate();

  const [enquiries, setEnquiries] = useState([]);
  const [pagination, setPagination] = useState({
    total: 0,
    page: 1,
    limit: 20,
    pages: 1,
  });
  const [kpiStats, setKpiStats] = useState({ total: 0, byStatus: {} });
  const [staffList, setStaffList] = useState([]);

  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState("");
  const [assigneeFilter, setAssigneeFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [followUpDue, setFollowUpDue] = useState(false);
  const [duplicatesOnly, setDuplicatesOnly] = useState(false);
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [exporting, setExporting] = useState(null);

  const auth = useContext(AuthContext);
  const userRole = auth?.user?.role;
  const EXPORT_ROLES = ["COLLEGE_ADMIN", "ADMISSION_OFFICER", "PRINCIPAL"];
  const canExport = EXPORT_ROLES.includes(userRole);

  const exportParams = useCallback(
    () => ({
      q: debouncedQuery || undefined,
      status: statusFilter || undefined,
      sourceChannel: sourceFilter || undefined,
      assignedTo: assigneeFilter || undefined,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
      followUpDue: followUpDue ? "true" : undefined,
      isDuplicate: duplicatesOnly ? "true" : undefined,
    }),
    [
      debouncedQuery,
      statusFilter,
      sourceFilter,
      assigneeFilter,
      dateFrom,
      dateTo,
      followUpDue,
      duplicatesOnly,
    ]
  );

  const handleExport = async (format) => {
    if (!canExport) return;
    setExporting(format);
    try {
      const res = await exportEnquiries(exportParams(), format);
      const blob = res.data;
      const disposition =
        res.headers?.["content-disposition"] ||
        res.headers?.["Content-Disposition"];
      const defaultExt = format === "xlsx" ? "xlsx" : "csv";
      let filename = `enquiries-export-${new Date().toISOString().slice(0, 10)}.${defaultExt}`;
      const match =
        disposition &&
        String(disposition).match(
          /filename\*?=(?:UTF-8''|utf-8'')?["']?([^;"]+)["']?/
        );
      if (match) filename = match[1];
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(
        err.response?.data?.message || "Export failed. Please try again."
      );
    } finally {
      setExporting(null);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setPage(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadMetadata = useCallback(async () => {
    try {
      const [statsRes, staffRes] = await Promise.all([
        fetchEnquiryStats(),
        fetchStaffOptions(),
      ]);
      setKpiStats(statsRes);
      setStaffList(staffRes);
    } catch (err) {
      logger.logError("Failed to load enquiry metadata", err);
    }
  }, []);

  const loadEnquiries = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = {
        page,
        limit: 20,
        q: debouncedQuery || undefined,
        status: statusFilter || undefined,
        sourceChannel: sourceFilter || undefined,
        assignedTo: assigneeFilter || undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        followUpDue: followUpDue ? "true" : undefined,
        isDuplicate: duplicatesOnly ? "true" : undefined,
      };
      const result = await fetchEnquiriesList(params);
      setEnquiries(result.enquiries);
      setPagination(result.pagination);
    } catch (err) {
      logger.logError("Failed to load enquiries", err);
      setError({
        message: err.response?.data?.message || "Failed to load enquiries",
        statusCode: err.response?.status,
        errorCode: err.response?.data?.code,
      });
    } finally {
      setLoading(false);
    }
  }, [
    page,
    debouncedQuery,
    statusFilter,
    sourceFilter,
    assigneeFilter,
    dateFrom,
    dateTo,
    followUpDue,
    duplicatesOnly,
  ]);

  useEffect(() => {
    loadMetadata();
  }, [loadMetadata]);

  useEffect(() => {
    loadEnquiries();
  }, [loadEnquiries]);

  const handleClearFilters = () => {
    setSearchInput("");
    setDebouncedQuery("");
    setStatusFilter("");
    setSourceFilter("");
    setAssigneeFilter("");
    setDateFrom("");
    setDateTo("");
    setFollowUpDue(false);
    setDuplicatesOnly(false);
    setPage(1);
  };

  const handleRefresh = () => {
    loadMetadata();
    loadEnquiries();
  };

  const activeFilterCount = [
    Boolean(searchInput),
    Boolean(statusFilter),
    Boolean(sourceFilter),
    Boolean(assigneeFilter),
    Boolean(dateFrom),
    Boolean(dateTo),
    followUpDue,
    duplicatesOnly,
  ].filter(Boolean).length;

  const hasActiveFilters = activeFilterCount > 0;

  if (error && enquiries.length === 0 && !loading) {
    return (
      <Container fluid className="py-3 enq-page">
        <ApiError
          title="Unable to Load Enquiries"
          message={error.message}
          statusCode={error.statusCode}
          errorCode={error.errorCode}
          onRetry={handleRefresh}
        />
      </Container>
    );
  }

  return (
    <Container fluid className="py-3 enq-page">
      <Breadcrumb
        items={[
          { label: "Dashboard", path: "/dashboard" },
          { label: "Enquiries" },
        ]}
      />

      <PageHeader
        icon={FaEnvelopeOpenText}
        title="Enquiry Management"
        subtitle="Track, assign, and follow up on prospective student enquiries"
        actions={
          <div className="d-flex flex-wrap gap-2">
            <Button
              size="sm"
              className="enq-header-btn"
              onClick={() => navigate("/enquiries/form-builder")}
            >
              <FaWpforms className="me-1" />
              Form Builder
            </Button>
            <Button
              size="sm"
              className="enq-header-btn"
              onClick={handleRefresh}
              disabled={loading}
            >
              <FaSyncAlt className="me-1" />
              Refresh
            </Button>
            {canExport && (
              <>
                <Button
                  size="sm"
                  className="enq-header-btn-solid"
                  disabled={loading || exporting === "csv"}
                  onClick={() => handleExport("csv")}
                >
                  {exporting === "csv" ? (
                    <>
                      <FaSpinner className="spin-icon me-1" />
                      Exporting...
                    </>
                  ) : (
                    <>
                      <FaFileCsv className="me-1" />
                      Export CSV
                    </>
                  )}
                </Button>
                <Button
                  size="sm"
                  className="enq-header-btn-accent"
                  disabled={loading || exporting === "xlsx"}
                  onClick={() => handleExport("xlsx")}
                >
                  {exporting === "xlsx" ? (
                    <>
                      <FaSpinner className="spin-icon me-1" />
                      Exporting...
                    </>
                  ) : (
                    <>
                      <FaFileExcel className="me-1" />
                      Export Excel
                    </>
                  )}
                </Button>
              </>
            )}
          </div>
        }
      />

      {/* KPI Cards */}
      <div className="enq-kpi-grid mb-4">
        <div>
          <Card
            className={`h-100 enq-kpi-card enq-kpi-total ${!statusFilter ? "is-active" : ""}`}
            onClick={() => {
              setStatusFilter("");
              setPage(1);
            }}
            data-testid="kpi-total"
          >
            <Card.Body className="py-3 px-3">
              <div className="d-flex justify-content-between align-items-center mb-2">
                <span
                  className="text-uppercase fw-bold"
                  style={{ fontSize: "0.7rem", letterSpacing: "0.05em", color: "#0f3a4a" }}
                >
                  TOTAL
                </span>
              </div>
              <div className="fs-3 fw-bold" style={{ color: "#0f3a4a", lineHeight: 1.1 }}>
                {kpiStats.total ?? 0}
              </div>
            </Card.Body>
          </Card>
        </div>
        {ENQUIRY_STATUSES.map((status) => (
          <div key={status}>
            <Card
              className={`h-100 enq-kpi-card enq-kpi-${status} ${
                statusFilter === status ? "is-active" : ""
              }`}
              onClick={() => {
                setStatusFilter((prev) => (prev === status ? "" : status));
                setPage(1);
              }}
              data-testid={`kpi-${status}`}
            >
              <Card.Body className="py-3 px-3">
                <div className="mb-2">
                  <span className={`enq-status-pill enq-status-${status}`}>
                    {formatStatusLabel(status)}
                  </span>
                </div>
                <div className="fs-3 fw-bold text-dark" style={{ lineHeight: 1.1 }}>
                  {kpiStats.byStatus?.[status] ?? 0}
                </div>
              </Card.Body>
            </Card>
          </div>
        ))}
      </div>

      {/* Filters */}
      <Card className="enq-card mb-4">
        <Card.Header className="enq-card-header">
          <h6 className="enq-section-title">
            <span className="enq-section-icon">
              <FaFilter />
            </span>
            Search &amp; Filters
            {hasActiveFilters && (
              <Badge bg="info" text="dark" pill className="ms-1">
                {activeFilterCount} active
              </Badge>
            )}
          </h6>
          {hasActiveFilters && (
            <Button
              variant="outline-secondary"
              size="sm"
              className="rounded-pill px-3"
              onClick={handleClearFilters}
            >
              <FaTimes className="me-1" />
              Clear Filters
            </Button>
          )}
        </Card.Header>
        <Card.Body className="p-3 p-md-4">
          <Row className="g-3">
            <Col md={4}>
              <Form.Label className="small fw-semibold text-muted mb-1">
                Search
              </Form.Label>
              <InputGroup>
                <InputGroup.Text className="bg-light border-end-0 text-muted">
                  <FaSearch />
                </InputGroup.Text>
                <Form.Control
                  type="text"
                  className="border-start-0"
                  placeholder="Name, email, phone, or enquiry no..."
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  aria-label="Search enquiries"
                />
              </InputGroup>
            </Col>

            <Col md={2}>
              <Form.Label className="small fw-semibold text-muted mb-1">
                Status
              </Form.Label>
              <Form.Select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by status"
              >
                <option value="">All Statuses</option>
                {ENQUIRY_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {formatStatusLabel(s)}
                  </option>
                ))}
              </Form.Select>
            </Col>

            <Col md={3}>
              <Form.Label className="small fw-semibold text-muted mb-1">
                Source Channel
              </Form.Label>
              <Form.Select
                value={sourceFilter}
                onChange={(e) => {
                  setSourceFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by source"
              >
                <option value="">All Sources</option>
                {ENQUIRY_CHANNELS.map((ch) => (
                  <option key={ch} value={ch}>
                    {CHANNEL_LABELS[ch] || ch}
                  </option>
                ))}
              </Form.Select>
            </Col>

            <Col md={3}>
              <Form.Label className="small fw-semibold text-muted mb-1">
                Assigned Staff
              </Form.Label>
              <Form.Select
                value={assigneeFilter}
                onChange={(e) => {
                  setAssigneeFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by assignee"
              >
                <option value="">All Staff</option>
                <option value="unassigned">Unassigned</option>
                {staffList.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.name || st.id} ({st.role})
                  </option>
                ))}
              </Form.Select>
            </Col>

            <Col md={3}>
              <Form.Label className="small fw-semibold text-muted mb-1">
                From Date
              </Form.Label>
              <Form.Control
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter from date"
              />
            </Col>

            <Col md={3}>
              <Form.Label className="small fw-semibold text-muted mb-1">
                To Date
              </Form.Label>
              <Form.Control
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter to date"
              />
            </Col>

            <Col md={6} className="d-flex align-items-end gap-4 pb-1 flex-wrap">
              <Form.Check
                type="switch"
                id="filter-followup-due"
                label="Follow-up Due"
                className="fw-semibold small"
                checked={followUpDue}
                onChange={(e) => {
                  setFollowUpDue(e.target.checked);
                  setPage(1);
                }}
              />
              <Form.Check
                type="switch"
                id="filter-duplicates-only"
                label="Duplicates Only"
                className="fw-semibold small"
                checked={duplicatesOnly}
                onChange={(e) => {
                  setDuplicatesOnly(e.target.checked);
                  setPage(1);
                }}
              />
            </Col>
          </Row>
        </Card.Body>
      </Card>

      {/* Table */}
      <Card className="enq-card">
        <Card.Header className="enq-card-header">
          <h6 className="enq-section-title">
            <span className="enq-section-icon">
              <FaEnvelopeOpenText />
            </span>
            Enquiries Directory
          </h6>
          <span className="small text-muted fw-semibold">
            {pagination.total ?? enquiries.length}{" "}
            {(pagination.total ?? enquiries.length) === 1 ? "enquiry" : "enquiries"}
          </span>
        </Card.Header>
        <Card.Body className="p-0">
          {loading ? (
            <div className="py-5">
              <Loading text="Loading enquiries..." />
            </div>
          ) : enquiries.length === 0 ? (
            <div className="text-center py-5 px-3 text-muted">
              <div
                className="d-inline-flex align-items-center justify-content-center rounded-circle mb-3"
                style={{ width: 64, height: 64, background: "#e5f1f3", color: "#0f3a4a" }}
              >
                <FaEnvelopeOpenText size={26} />
              </div>
              <h5 className="fw-bold text-dark mb-1">No enquiries found</h5>
              <p className="mb-3 small">
                {hasActiveFilters
                  ? "Try clearing or adjusting your active filters."
                  : "Enquiries submitted via NOVAA Link or embedded forms will appear here."}
              </p>
              {hasActiveFilters && (
                <Button
                  size="sm"
                  className="enq-btn-outline-teal"
                  onClick={handleClearFilters}
                >
                  Reset Filters
                </Button>
              )}
            </div>
          ) : (
            <div className="table-responsive">
              <Table hover className="mb-0 align-middle enq-table">
                <thead>
                  <tr>
                    <th>Enquiry No.</th>
                    <th>Prospect</th>
                    <th>Course / Dept</th>
                    <th>Source</th>
                    <th>Assignee</th>
                    <th>Status</th>
                    <th>Next Follow-up</th>
                    <th>Created</th>
                    <th>Flags</th>
                  </tr>
                </thead>
                <tbody>
                  {enquiries.map((item) => {
                    const courseLabel =
                      item.courseName ||
                      item.course_id?.name ||
                      item.courseId?.name ||
                      "";
                    const deptLabel =
                      item.departmentName ||
                      item.department_id?.name ||
                      item.departmentId?.name ||
                      "";
                    const courseDeptText = [courseLabel, deptLabel]
                      .filter(Boolean)
                      .join(" / ");

                    return (
                      <tr
                        key={item._id}
                        style={{ cursor: "pointer" }}
                        onClick={() => navigate(`/enquiries/${item._id}`)}
                        data-testid={`enquiry-row-${item._id}`}
                      >
                        <td>
                          <span className="enq-number-pill">
                            {item.enquiryNumber}
                          </span>
                        </td>
                        <td>
                          <div className="d-flex align-items-center gap-2">
                            <span className="enq-avatar">
                              {getInitials(item.fullName)}
                            </span>
                            <div>
                              <div className="fw-semibold text-dark">
                                {item.fullName || "Unnamed Prospect"}
                              </div>
                              {(item.email || item.phone) && (
                                <div className="small text-muted">
                                  {[item.email, item.phone]
                                    .filter(Boolean)
                                    .join(" • ")}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="small text-muted">
                          {courseDeptText || "—"}
                        </td>
                        <td>
                          <span className="enq-channel-pill">
                            {CHANNEL_LABELS[item.source?.channel] ||
                              item.source?.channel ||
                              "NOVAA Link"}
                          </span>
                        </td>
                        <td className="small">
                          {item.assignedToName ? (
                            <span className="fw-medium text-dark">
                              <FaUserTie className="me-1 text-muted" />
                              {item.assignedToName}
                            </span>
                          ) : (
                            <span className="text-muted fst-italic">Unassigned</span>
                          )}
                        </td>
                        <td>
                          <span className={`enq-status-pill enq-status-${item.status}`}>
                            {formatStatusLabel(item.status)}
                          </span>
                        </td>
                        <td className="small">
                          {item.nextFollowUpDate ? (
                            <span className="fw-medium text-dark">
                              <FaCalendarAlt className="me-1 text-muted" />
                              {formatDate(item.nextFollowUpDate)}
                            </span>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                        <td className="small text-muted">
                          {formatDate(item.createdAt)}
                        </td>
                        <td>
                          {item.isDuplicate ? (
                            <Badge bg="warning" text="dark" pill>
                              <FaExclamationTriangle className="me-1" />
                              Duplicate
                            </Badge>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            </div>
          )}
        </Card.Body>

        {!loading && pagination.pages > 1 && (
          <Card.Footer className="bg-white border-top py-3 px-4">
            <Pagination
              page={pagination.page || page}
              totalPages={pagination.pages || 1}
              setPage={setPage}
            />
          </Card.Footer>
        )}
      </Card>
    </Container>
  );
}
