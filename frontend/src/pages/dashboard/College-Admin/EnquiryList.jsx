import React, { useState, useEffect, useCallback, useContext } from "react";
import { useNavigate, Link } from "react-router-dom";
import {
  Container,
  Row,
  Col,
  Card,
  Table,
  Form,
  Button,
  ButtonGroup,
  Badge,
  InputGroup,
  Alert,
  Collapse,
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
  FaSort,
  FaSortUp,
  FaSortDown,
  FaArrowRight,
  FaSlidersH,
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
  updateStatus as updateEnquiryStatus,
  assign as assignEnquiry,
  ENQUIRY_STATUSES,
  ENQUIRY_CHANNELS,
} from "../../../api/enquiry";
import { logger } from "../../../utils/logger";
import { toast } from "react-toastify";
import { AuthContext } from "../../../auth/AuthContext";
import "../../../components/enquiry/enquiryTheme.css";

const extractExportErrorMessage = async (err, fallback) => {
  const data = err?.response?.data;
  if (data instanceof Blob && typeof data.text === "function") {
    try {
      const text = await data.text();
      const parsed = JSON.parse(text);
      if (parsed?.message) return parsed.message;
    } catch {
      // Non-JSON blob error payload
    }
  }
  return data?.message || err?.message || fallback;
};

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

const toIsoDay = (offsetDays = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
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

const formatMatchReason = (matchedOn) => {
  if (!Array.isArray(matchedOn) || matchedOn.length === 0) return "";
  const hasEmail = matchedOn.includes("email");
  const hasPhone = matchedOn.includes("phone");
  if (hasEmail && hasPhone) return "Both";
  if (hasPhone) return "Phone";
  if (hasEmail) return "Email";
  return "";
};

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
  const [kpiStats, setKpiStats] = useState({
    total: 0,
    duplicateCount: 0,
    uniqueCount: 0,
    byStatus: {},
  });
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
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [sortBy, setSortBy] = useState("-createdAt");
  const [pageSize, setPageSize] = useState(20);
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [exporting, setExporting] = useState(null);
  const [rowBusyId, setRowBusyId] = useState(null);

  const auth = useContext(AuthContext);
  const userRole = auth?.user?.role;
  const currentUserId = auth?.user?._id || auth?.user?.id || "";
  const EXPORT_ROLES = ["COLLEGE_ADMIN", "ADMISSION_OFFICER", "PRINCIPAL"];
  const canExport = EXPORT_ROLES.includes(userRole);
  const canEditFormBuilder =
    userRole === "COLLEGE_ADMIN" ||
    Boolean(auth?.hasPermission?.("enquiry-config", "UPDATE"));
  const canWriteCRM =
    userRole !== "PRINCIPAL" &&
    (["COLLEGE_ADMIN", "ADMISSION_OFFICER"].includes(userRole) ||
      Boolean(auth?.hasPermission?.("enquiry", "UPDATE")) ||
      Boolean(auth?.hasPermission?.("enquiry", "MANAGE")));
  const editableStatuses = ENQUIRY_STATUSES.filter((s) => s !== "CONVERTED");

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
      sort: sortBy !== "-createdAt" ? sortBy : undefined,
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
      sortBy,
    ]
  );

  const handleExport = async (format) => {
    if (!canExport) return;
    if (dateFrom && dateTo && dateFrom > dateTo) {
      toast.error("From Date must be on or before To Date.");
      return;
    }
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
      toast.success(`Exported ${defaultExt.toUpperCase()} successfully.`);
    } catch (err) {
      const msg = await extractExportErrorMessage(
        err,
        "Export failed. Please try again."
      );
      toast.error(msg);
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
      logger.error("Failed to load enquiry metadata", err);
    }
  }, []);

  const dateRangeInvalid = Boolean(dateFrom && dateTo && dateFrom > dateTo);

  const loadEnquiries = useCallback(async () => {
    if (dateFrom && dateTo && dateFrom > dateTo) {
      setError({
        message: "From Date must be on or before To Date.",
        statusCode: 400,
        errorCode: "DATE_RANGE_INVALID",
      });
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const params = {
        page,
        limit: pageSize,
        q: debouncedQuery || undefined,
        status: statusFilter || undefined,
        sourceChannel: sourceFilter || undefined,
        assignedTo: assigneeFilter || undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        followUpDue: followUpDue ? "true" : undefined,
        isDuplicate: duplicatesOnly ? "true" : undefined,
        sort: sortBy !== "-createdAt" ? sortBy : undefined,
      };
      const result = await fetchEnquiriesList(params);
      setEnquiries(result.enquiries);
      setPagination(result.pagination);
    } catch (err) {
      logger.error("Failed to load enquiries", err);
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
    pageSize,
    debouncedQuery,
    statusFilter,
    sourceFilter,
    assigneeFilter,
    dateFrom,
    dateTo,
    followUpDue,
    duplicatesOnly,
    sortBy,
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
    setSortBy("-createdAt");
    setPage(1);
  };

  const handleSortToggle = (field) => {
    setSortBy((prev) => (prev === `-${field}` ? field : `-${field}`));
    setPage(1);
  };

  const renderSortIcon = (field) => {
    if (sortBy === `-${field}`) {
      return <FaSortDown className="text-dark" aria-hidden="true" />;
    }
    if (sortBy === field) {
      return <FaSortUp className="text-dark" aria-hidden="true" />;
    }
    return <FaSort className="opacity-50" aria-hidden="true" />;
  };

  const applyDatePreset = (daysBack) => {
    setDateFrom(toIsoDay(-daysBack));
    setDateTo(toIsoDay(0));
    setPage(1);
  };

  const handleQuickStatusChange = async (item, nextStatus) => {
    if (!canWriteCRM || !nextStatus || nextStatus === item.status) return;
    setRowBusyId(item._id);
    try {
      const updated = await updateEnquiryStatus(item._id, nextStatus);
      setEnquiries((prev) =>
        prev.map((row) =>
          row._id === item._id
            ? { ...row, status: updated?.status || nextStatus }
            : row
        )
      );
      loadMetadata();
      toast.success(`Status updated to ${formatStatusLabel(nextStatus)}`);
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to update status");
    } finally {
      setRowBusyId(null);
    }
  };

  const handleQuickAssignChange = async (item, nextStaffId) => {
    if (!canWriteCRM) return;
    setRowBusyId(item._id);
    try {
      const updated = await assignEnquiry(item._id, nextStaffId || null);
      const matched = staffList.find((s) => String(s.id) === String(nextStaffId));
      setEnquiries((prev) =>
        prev.map((row) =>
          row._id === item._id
            ? {
                ...row,
                assignedTo: nextStaffId || null,
                assignedToName:
                  updated?.assignedToName ?? (matched ? matched.name : null),
              }
            : row
        )
      );
      toast.success(
        nextStaffId
          ? `Assigned to ${matched?.name || "staff"}`
          : "Enquiry unassigned"
      );
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to update assignee");
    } finally {
      setRowBusyId(null);
    }
  };

  const handleRefresh = () => {
    loadMetadata();
    loadEnquiries();
  };

  const advancedFilterCount = [
    Boolean(sourceFilter),
    Boolean(assigneeFilter),
    Boolean(dateFrom),
    Boolean(dateTo),
  ].filter(Boolean).length;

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

  const activateOnKey = (handler) => (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      handler();
    }
  };

  const handleRowKeyDown = (id) => (e) => {
    if (e.target.closest("a, button")) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      navigate(`/enquiries/${id}`);
    }
  };

  const isFatalLoadError =
    error &&
    enquiries.length === 0 &&
    !loading &&
    (!error.statusCode || error.statusCode === 403 || error.statusCode >= 500);

  if (isFatalLoadError) {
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
          <div className="d-flex flex-wrap gap-2 align-items-center">
            {canEditFormBuilder && (
              <Button
                size="sm"
                className="enq-header-btn-solid"
                onClick={() => navigate("/enquiries/form-builder")}
              >
                <FaWpforms className="me-1" aria-hidden="true" />
                Form Builder
              </Button>
            )}
            <Button
              size="sm"
              className="enq-header-btn"
              onClick={handleRefresh}
              disabled={loading}
            >
              <FaSyncAlt className="me-1" aria-hidden="true" />
              Refresh
            </Button>
            {canExport && (
              <ButtonGroup size="sm" aria-label="Export enquiries">
                <Button
                  size="sm"
                  className="enq-header-btn"
                  disabled={loading || exporting === "csv"}
                  onClick={() => handleExport("csv")}
                >
                  {exporting === "csv" ? (
                    <>
                      <FaSpinner className="spin-icon me-1" aria-hidden="true" />
                      Exporting...
                    </>
                  ) : (
                    <>
                      <FaFileCsv className="me-1" aria-hidden="true" />
                      Export CSV
                    </>
                  )}
                </Button>
                <Button
                  size="sm"
                  className="enq-header-btn"
                  disabled={loading || exporting === "xlsx"}
                  onClick={() => handleExport("xlsx")}
                >
                  {exporting === "xlsx" ? (
                    <>
                      <FaSpinner className="spin-icon me-1" aria-hidden="true" />
                      Exporting...
                    </>
                  ) : (
                    <>
                      <FaFileExcel className="me-1" aria-hidden="true" />
                      Export Excel
                    </>
                  )}
                </Button>
              </ButtonGroup>
            )}
          </div>
        }
      />

      {/* KPI Cards */}
      <div className="enq-kpi-grid mb-3" role="group" aria-label="Filter enquiries by status">
        <div>
          <Card
            role="button"
            tabIndex={0}
            aria-pressed={!statusFilter}
            title="Show all enquiries"
            className={`h-100 enq-kpi-card enq-kpi-total ${!statusFilter ? "is-active" : ""}`}
            onClick={() => {
              setStatusFilter("");
              setPage(1);
            }}
            onKeyDown={activateOnKey(() => {
              setStatusFilter("");
              setPage(1);
            })}
            data-testid="kpi-total"
          >
            <Card.Body className="py-2 px-3">
              <div className="d-flex justify-content-between align-items-center mb-1">
                <span
                  className="text-uppercase fw-bold"
                  style={{ fontSize: "0.7rem", letterSpacing: "0.05em", color: "#0f3a4a" }}
                >
                  TOTAL
                </span>
                {!statusFilter && (
                  <span className="small fw-semibold" style={{ fontSize: "0.68rem", color: "#0f3a4a" }}>
                    All
                  </span>
                )}
              </div>
              <div className="fs-4 fw-bold" style={{ color: "#0f3a4a", lineHeight: 1.1 }}>
                {kpiStats.total ?? 0}
              </div>
              {(() => {
                const dupCount = kpiStats.duplicateCount ?? 0;
                const uniqCount =
                  kpiStats.uniqueCount ??
                  Math.max(0, (kpiStats.total ?? 0) - dupCount);
                return (
                  <div
                    className="text-muted mt-1"
                    style={{ fontSize: "0.68rem", lineHeight: 1.2 }}
                    data-testid="kpi-total-sublabel"
                  >
                    {dupCount} {dupCount === 1 ? "duplicate" : "duplicates"} · {uniqCount} unique
                  </div>
                );
              })()}
            </Card.Body>
          </Card>
        </div>
        {ENQUIRY_STATUSES.map((status) => (
          <div key={status}>
            <Card
              role="button"
              tabIndex={0}
              aria-pressed={statusFilter === status}
              title={`Filter by ${formatStatusLabel(status)}`}
              className={`h-100 enq-kpi-card enq-kpi-${status} ${
                statusFilter === status ? "is-active" : ""
              }`}
              onClick={() => {
                setStatusFilter((prev) => (prev === status ? "" : status));
                setPage(1);
              }}
              onKeyDown={activateOnKey(() => {
                setStatusFilter((prev) => (prev === status ? "" : status));
                setPage(1);
              })}
              data-testid={`kpi-${status}`}
            >
              <Card.Body className="py-2 px-3">
                <div className="d-flex justify-content-between align-items-center mb-1 gap-1">
                  <span className={`enq-status-pill enq-status-${status}`}>
                    {formatStatusLabel(status)}
                  </span>
                </div>
                <div className="fs-4 fw-bold text-dark" style={{ lineHeight: 1.1 }}>
                  {kpiStats.byStatus?.[status] ?? 0}
                </div>
              </Card.Body>
            </Card>
          </div>
        ))}
      </div>

      {/* Compact Filters + Expandable More Filters */}
      <Card className="enq-card mb-3">
        <Card.Body className="p-3">
          <Row className="g-2 align-items-center">
            <Col xs={12} md={5} xl={4}>
              <InputGroup size="sm">
                <InputGroup.Text className="bg-light border-end-0 text-muted" aria-hidden="true">
                  <FaSearch />
                </InputGroup.Text>
                <Form.Control
                  type="text"
                  className="border-start-0"
                  placeholder="Search name, email, phone, or ENQ no..."
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  aria-label="Search enquiries"
                />
                {searchInput && (
                  <Button
                    variant="outline-secondary"
                    onClick={() => {
                      setSearchInput("");
                      setDebouncedQuery("");
                      setPage(1);
                    }}
                    aria-label="Clear search"
                  >
                    <FaTimes aria-hidden="true" />
                  </Button>
                )}
              </InputGroup>
            </Col>

            <Col xs={12} sm={6} md={3} xl={2}>
              <Form.Select
                size="sm"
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

            <Col xs={12} md={4} xl={6} className="d-flex flex-wrap align-items-center gap-2">
              <button
                type="button"
                className={`enq-chip-btn ${followUpDue ? "is-active" : ""}`}
                aria-pressed={followUpDue}
                onClick={() => {
                  setFollowUpDue((prev) => !prev);
                  setPage(1);
                }}
              >
                Follow-up Due
              </button>
              <button
                type="button"
                className={`enq-chip-btn ${duplicatesOnly ? "is-active" : ""}`}
                aria-pressed={duplicatesOnly}
                onClick={() => {
                  setDuplicatesOnly((prev) => !prev);
                  setPage(1);
                }}
              >
                {`Duplicates (${kpiStats.duplicateCount ?? 0})`}
              </button>
              <button
                type="button"
                className={`enq-chip-btn ${assigneeFilter === "unassigned" ? "is-active" : ""}`}
                aria-pressed={assigneeFilter === "unassigned"}
                onClick={() => {
                  setAssigneeFilter((prev) =>
                    prev === "unassigned" ? "" : "unassigned"
                  );
                  setPage(1);
                }}
              >
                Unassigned
              </button>
              {currentUserId && (
                <button
                  type="button"
                  className={`enq-chip-btn ${assigneeFilter === currentUserId ? "is-active" : ""}`}
                  aria-pressed={assigneeFilter === currentUserId}
                  onClick={() => {
                    setAssigneeFilter((prev) =>
                      prev === currentUserId ? "" : currentUserId
                    );
                    setPage(1);
                  }}
                >
                  My Enquiries
                </button>
              )}

              <Button
                size="sm"
                variant={showMoreFilters ? "dark" : "outline-secondary"}
                className="rounded-pill px-3 ms-auto"
                aria-expanded={showMoreFilters || dateRangeInvalid}
                aria-controls="enq-more-filters"
                onClick={() => setShowMoreFilters((prev) => !prev)}
                data-testid="toggle-more-filters"
              >
                <FaSlidersH className="me-1" aria-hidden="true" />
                Filters
                {advancedFilterCount > 0 && (
                  <Badge bg="info" text="dark" pill className="ms-1">
                    {advancedFilterCount}
                  </Badge>
                )}
              </Button>

              {hasActiveFilters && (
                <Button
                  variant="outline-secondary"
                  size="sm"
                  className="rounded-pill px-3"
                  onClick={handleClearFilters}
                >
                  <FaTimes className="me-1" aria-hidden="true" />
                  Clear ({activeFilterCount})
                </Button>
              )}
            </Col>
          </Row>

          <Collapse in={showMoreFilters || dateRangeInvalid}>
            <div id="enq-more-filters" className="mt-3 pt-3 border-top">
              <Row className="g-3">
                <Col xs={12} sm={6} lg={3}>
                  <Form.Group controlId="enq-filter-source">
                    <Form.Label className="small fw-semibold text-muted mb-1">
                      Source Channel
                    </Form.Label>
                    <Form.Select
                      size="sm"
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
                  </Form.Group>
                </Col>

                <Col xs={12} sm={6} lg={3}>
                  <Form.Group controlId="enq-filter-assignee">
                    <Form.Label className="small fw-semibold text-muted mb-1">
                      Assigned Staff
                    </Form.Label>
                    <Form.Select
                      size="sm"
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
                          {st.name || st.id} ({ROLE_LABELS[st.role] || st.role})
                        </option>
                      ))}
                    </Form.Select>
                  </Form.Group>
                </Col>

                <Col xs={12} sm={6} lg={3}>
                  <Form.Group controlId="enq-filter-date-from">
                    <Form.Label className="small fw-semibold text-muted mb-1">
                      From Date
                    </Form.Label>
                    <Form.Control
                      size="sm"
                      type="date"
                      value={dateFrom}
                      isInvalid={dateRangeInvalid}
                      onChange={(e) => {
                        setDateFrom(e.target.value);
                        setPage(1);
                      }}
                      aria-label="Filter from date"
                    />
                  </Form.Group>
                </Col>

                <Col xs={12} sm={6} lg={3}>
                  <Form.Group controlId="enq-filter-date-to">
                    <Form.Label className="small fw-semibold text-muted mb-1">
                      To Date
                    </Form.Label>
                    <Form.Control
                      size="sm"
                      type="date"
                      value={dateTo}
                      isInvalid={dateRangeInvalid}
                      onChange={(e) => {
                        setDateTo(e.target.value);
                        setPage(1);
                      }}
                      aria-label="Filter to date"
                    />
                    {dateRangeInvalid && (
                      <Form.Control.Feedback type="invalid" className="d-block" role="alert">
                        From Date must be on or before To Date.
                      </Form.Control.Feedback>
                    )}
                  </Form.Group>
                </Col>

                <Col xs={12} className="d-flex align-items-center flex-wrap gap-2">
                  <span className="small text-muted fw-semibold me-1">
                    <FaFilter className="me-1" aria-hidden="true" />
                    Quick Date:
                  </span>
                  <button
                    type="button"
                    className="enq-chip-btn"
                    onClick={() => applyDatePreset(0)}
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    className="enq-chip-btn"
                    onClick={() => applyDatePreset(7)}
                  >
                    Last 7 Days
                  </button>
                  <button
                    type="button"
                    className="enq-chip-btn"
                    onClick={() => applyDatePreset(30)}
                  >
                    Last 30 Days
                  </button>
                </Col>
              </Row>
            </div>
          </Collapse>
        </Card.Body>
      </Card>

      {/* Inline Filter / Query Error */}
      {error && (
        <Alert
          variant="danger"
          className="mb-3 d-flex align-items-center justify-content-between flex-wrap gap-2"
          data-testid="enquiry-list-inline-error"
        >
          <span>{error.message}</span>
          {error.statusCode !== 400 && (
            <Button
              size="sm"
              variant="outline-danger"
              onClick={handleRefresh}
            >
              Retry
            </Button>
          )}
        </Alert>
      )}

      {/* Table */}
      <Card className="enq-card">
        <Card.Header className="enq-card-header flex-wrap">
          <h6 className="enq-section-title">
            <span className="enq-section-icon" aria-hidden="true">
              <FaEnvelopeOpenText />
            </span>
            Enquiries Directory
          </h6>
          <div className="d-flex align-items-center gap-3 flex-wrap">
            <div className="d-flex align-items-center gap-2">
              <label htmlFor="enq-page-size" className="small text-muted fw-semibold mb-0">
                Show
              </label>
              <Form.Select
                id="enq-page-size"
                size="sm"
                style={{ width: "auto" }}
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                aria-label="Enquiries per page"
              >
                <option value={20}>20</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </Form.Select>
            </div>
            <span className="small text-muted fw-semibold">
              {pagination.total ?? enquiries.length}{" "}
              {(pagination.total ?? enquiries.length) === 1 ? "enquiry" : "enquiries"}
            </span>
          </div>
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
            <div className="table-responsive enq-table-responsive">
              <Table hover className="mb-0 align-middle enq-table" aria-label="Enquiries directory">
                <thead>
                  <tr>
                    <th scope="col">
                      <div className="d-flex align-items-center gap-2">
                        <button
                          type="button"
                          className="enq-sort-btn"
                          onClick={() => handleSortToggle("enquiryNumber")}
                          aria-label="Sort by Enquiry No."
                        >
                          <span>Enquiry</span>
                          {renderSortIcon("enquiryNumber")}
                        </button>
                        <button
                          type="button"
                          className="enq-sort-btn text-muted"
                          onClick={() => handleSortToggle("createdAt")}
                          aria-label="Sort by Created"
                          title="Sort by Created date"
                        >
                          <span>Date</span>
                          {renderSortIcon("createdAt")}
                        </button>
                      </div>
                    </th>
                    <th scope="col">
                      <button
                        type="button"
                        className="enq-sort-btn"
                        onClick={() => handleSortToggle("fullName")}
                        aria-label="Sort by Prospect"
                      >
                        <span>Prospect</span>
                        {renderSortIcon("fullName")}
                      </button>
                    </th>
                    <th scope="col">Department / Course</th>
                    <th scope="col">Assignee</th>
                    <th scope="col">
                      <button
                        type="button"
                        className="enq-sort-btn"
                        onClick={() => handleSortToggle("status")}
                        aria-label="Sort by Status"
                      >
                        <span>Status</span>
                        {renderSortIcon("status")}
                      </button>
                    </th>
                    <th scope="col">
                      <button
                        type="button"
                        className="enq-sort-btn"
                        onClick={() => handleSortToggle("nextFollowUpDate")}
                        aria-label="Sort by Next Follow-up"
                      >
                        <span>Next Follow-up</span>
                        {renderSortIcon("nextFollowUpDate")}
                      </button>
                    </th>
                    <th scope="col">Action</th>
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
                    const courseDeptText = [deptLabel, courseLabel]
                      .filter(Boolean)
                      .join(" / ");
                    const sourceLabel =
                      CHANNEL_LABELS[item.source?.channel] ||
                      item.source?.channel ||
                      "NOVAA Link";
                    const isRowBusy = rowBusyId === item._id;

                    return (
                      <tr
                        key={item._id}
                        tabIndex={0}
                        className={item.isDuplicate ? "enq-row-duplicate" : undefined}
                        style={{ cursor: "pointer" }}
                        onClick={() => navigate(`/enquiries/${item._id}`)}
                        onKeyDown={handleRowKeyDown(item._id)}
                        data-testid={`enquiry-row-${item._id}`}
                      >
                        <td data-label="Enquiry">
                          <div>
                            <Link
                              to={`/enquiries/${item._id}`}
                              className="enq-number-pill text-decoration-none"
                              onClick={(e) => e.stopPropagation()}
                              aria-label={`Open enquiry ${item.enquiryNumber}`}
                            >
                              {item.enquiryNumber}
                            </Link>
                            <div className="small text-muted mt-1" style={{ fontSize: "0.74rem" }}>
                              {formatDate(item.createdAt)} • {sourceLabel}
                            </div>
                          </div>
                        </td>
                        <td data-label="Prospect">
                          <div className="d-flex align-items-center gap-2">
                            <span className="enq-avatar" aria-hidden="true">
                              {getInitials(item.fullName)}
                            </span>
                            <div>
                              <div className="fw-semibold text-dark d-flex align-items-center gap-2 flex-wrap">
                                <span>{item.fullName || "Unnamed Prospect"}</span>
                                {item.isDuplicate && (() => {
                                  const matchReason = formatMatchReason(item.duplicateMatchedOn);
                                  if (item.duplicateOfId && item.duplicateOfEnquiryNumber) {
                                    return (
                                      <Link
                                        to={`/enquiries/${item.duplicateOfId}`}
                                        className="badge rounded-pill text-bg-warning text-dark text-decoration-none d-inline-flex align-items-center enq-dup-pill-link"
                                        onClick={(e) => e.stopPropagation()}
                                        title={`View original enquiry ${item.duplicateOfEnquiryNumber}`}
                                      >
                                        <FaExclamationTriangle className="me-1" aria-hidden="true" />
                                        <span>
                                          Dup of {item.duplicateOfEnquiryNumber}
                                          {matchReason ? ` • ${matchReason}` : ""}
                                        </span>
                                      </Link>
                                    );
                                  }
                                  return (
                                    <Badge bg="warning" text="dark" pill>
                                      <FaExclamationTriangle className="me-1" aria-hidden="true" />
                                      Duplicate
                                    </Badge>
                                  );
                                })()}
                              </div>
                              {(item.email || item.phone) && (
                                <div className="small text-muted d-flex flex-wrap gap-1 align-items-center">
                                  {item.email && <span>{item.email}</span>}
                                  {item.email && item.phone && <span aria-hidden="true">•</span>}
                                  {item.phone && (
                                    <a
                                      href={`tel:${item.phone}`}
                                      className="text-muted text-decoration-none"
                                      onClick={(e) => e.stopPropagation()}
                                      title={`Call ${item.phone}`}
                                    >
                                      {item.phone}
                                    </a>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td data-label="Department / Course" className="small text-muted">
                          {courseDeptText || "—"}
                        </td>
                        <td
                          data-label="Assignee"
                          className="small"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {canWriteCRM && staffList.length > 0 ? (
                            <Form.Select
                              size="sm"
                              value={item.assignedTo || ""}
                              disabled={isRowBusy}
                              aria-label={`Quick assign for ${item.enquiryNumber}`}
                              onChange={(e) =>
                                handleQuickAssignChange(item, e.target.value)
                              }
                            >
                              <option value="">Unassigned</option>
                              {staffList.map((st) => (
                                <option key={st.id} value={st.id}>
                                  {st.name || st.id}
                                </option>
                              ))}
                            </Form.Select>
                          ) : item.assignedToName ? (
                            <span className="fw-medium text-dark">
                              <FaUserTie className="me-1 text-muted" aria-hidden="true" />
                              {item.assignedToName}
                            </span>
                          ) : (
                            <span className="text-muted fst-italic">Unassigned</span>
                          )}
                        </td>
                        <td
                          data-label="Status"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {canWriteCRM && item.status !== "CONVERTED" ? (
                            <Form.Select
                              size="sm"
                              value={item.status}
                              disabled={isRowBusy}
                              aria-label={`Quick status for ${item.enquiryNumber}`}
                              onChange={(e) =>
                                handleQuickStatusChange(item, e.target.value)
                              }
                            >
                              {editableStatuses.map((s) => (
                                <option key={s} value={s}>
                                  {formatStatusLabel(s)}
                                </option>
                              ))}
                            </Form.Select>
                          ) : (
                            <span className={`enq-status-pill enq-status-${item.status}`}>
                              {formatStatusLabel(item.status)}
                            </span>
                          )}
                        </td>
                        <td data-label="Next Follow-up" className="small">
                          {item.nextFollowUpDate ? (
                            <span className="fw-medium text-dark">
                              <FaCalendarAlt className="me-1 text-muted" aria-hidden="true" />
                              {formatDate(item.nextFollowUpDate)}
                            </span>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                        <td
                          data-label="Action"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Link
                            to={`/enquiries/${item._id}`}
                            className="btn btn-sm enq-btn-outline-teal d-inline-flex align-items-center gap-1"
                            aria-label={`View ${item.enquiryNumber}`}
                          >
                            View <FaArrowRight size={10} aria-hidden="true" />
                          </Link>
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
