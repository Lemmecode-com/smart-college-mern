import React, { useState, useEffect, useCallback, useRef, useContext } from "react";
import { useNavigate, Link, useSearchParams, useLocation } from "react-router-dom";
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
  Alert,
  Collapse,
} from "react-bootstrap";
import {
  FaEnvelopeOpenText,
  FaSearch,
  FaSyncAlt,
  FaFilter,
  FaExclamationTriangle,
  FaFileCsv,
  FaFileExcel,
  FaWpforms,
  FaChevronDown,
  FaTimes,
  FaSort,
  FaSortUp,
  FaSortDown,
  FaArrowRight,
  FaSlidersH,
  FaClock,
  FaUserSlash,
  FaUser,
  FaCalendarAlt,
  FaCopy,
  FaCheck,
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

const formatStudentName = (name) => {
  const trimmed = String(name || "").trim().replace(/\s+/g, " ");
  if (!trimmed) return "Unnamed Student";
  return trimmed.replace(
    /\b([a-zA-Z])([a-zA-Z]*)/g,
    (_, first, rest) =>
      first.toUpperCase() + (rest === rest.toUpperCase() ? rest.toLowerCase() : rest)
  );
};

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

const VALID_PAGE_SIZES = [10, 20, 50, 100];

export default function EnquiryList() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialQuery = searchParams.get("q") || "";
  const initialLimitRaw = Number(searchParams.get("limit"));
  const initialLimit = VALID_PAGE_SIZES.includes(initialLimitRaw) ? initialLimitRaw : 10;
  const initialPageRaw = Number(searchParams.get("page"));
  const initialPage = Number.isInteger(initialPageRaw) && initialPageRaw >= 1 ? initialPageRaw : 1;

  const [enquiries, setEnquiries] = useState([]);
  const [pagination, setPagination] = useState({
    total: 0,
    page: initialPage,
    limit: initialLimit,
    pages: 1,
  });
  const [kpiStats, setKpiStats] = useState({
    total: 0,
    duplicateCount: 0,
    uniqueCount: 0,
    byStatus: {},
  });
  const [staffList, setStaffList] = useState([]);

  const [searchInput, setSearchInput] = useState(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery.trim());
  const [statusFilter, setStatusFilter] = useState(searchParams.get("status") || "");
  const [sourceFilter, setSourceFilter] = useState(searchParams.get("sourceChannel") || "");
  const [assigneeFilter, setAssigneeFilter] = useState(searchParams.get("assignedTo") || "");
  const [dateFrom, setDateFrom] = useState(searchParams.get("dateFrom") || "");
  const [dateTo, setDateTo] = useState(searchParams.get("dateTo") || "");
  const [followUpDue, setFollowUpDue] = useState(searchParams.get("followUpDue") === "true");
  const [duplicatesOnly, setDuplicatesOnly] = useState(searchParams.get("isDuplicate") === "true");
  const [showMoreFilters, setShowMoreFilters] = useState(
    Boolean(
      searchParams.get("sourceChannel") ||
        searchParams.get("dateFrom") ||
        searchParams.get("dateTo")
    )
  );
  const [sortBy, setSortBy] = useState(searchParams.get("sort") || "-createdAt");
  const [pageSize, setPageSize] = useState(initialLimit);
  const [page, setPage] = useState(initialPage);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [exporting, setExporting] = useState(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [hoveredExportItem, setHoveredExportItem] = useState(null);
  const exportRef = useRef(null);
  const [rowBusyId, setRowBusyId] = useState(null);
  const [copiedPhoneId, setCopiedPhoneId] = useState(null);

  const auth = useContext(AuthContext);
  const userRole = auth?.user?.role;
  const currentUserId =
    auth?.user?.realId || auth?.user?._id || auth?.user?.id || "";
  const canFilterMyEnquiries =
    Boolean(currentUserId) &&
    ["COLLEGE_ADMIN", "ADMISSION_OFFICER"].includes(userRole);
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
      const trimmed = searchInput.trim();
      setDebouncedQuery((prev) => {
        if (prev !== trimmed) {
          setPage(1);
        }
        return trimmed;
      });
    }, 400);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const next = new URLSearchParams();
    if (debouncedQuery) next.set("q", debouncedQuery);
    if (statusFilter) next.set("status", statusFilter);
    if (sourceFilter) next.set("sourceChannel", sourceFilter);
    if (assigneeFilter) next.set("assignedTo", assigneeFilter);
    if (dateFrom) next.set("dateFrom", dateFrom);
    if (dateTo) next.set("dateTo", dateTo);
    if (followUpDue) next.set("followUpDue", "true");
    if (duplicatesOnly) next.set("isDuplicate", "true");
    if (sortBy && sortBy !== "-createdAt") next.set("sort", sortBy);
    if (pageSize !== 10) next.set("limit", String(pageSize));
    if (page > 1) next.set("page", String(page));

    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }, [
    debouncedQuery,
    statusFilter,
    sourceFilter,
    assigneeFilter,
    dateFrom,
    dateTo,
    followUpDue,
    duplicatesOnly,
    sortBy,
    pageSize,
    page,
    searchParams,
    setSearchParams,
  ]);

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
      if (result.pagination?.pages > 0 && page > result.pagination.pages) {
        setPage(result.pagination.pages);
      }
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

  useEffect(() => {
    const handleMousedown = (e) => {
      if (exportRef.current && !exportRef.current.contains(e.target)) {
        setExportOpen(false);
      }
    };
    const handleKeydown = (e) => {
      if (e.key === "Escape") {
        setExportOpen(false);
      }
    };
    document.addEventListener("mousedown", handleMousedown);
    document.addEventListener("keydown", handleKeydown);
    return () => {
      document.removeEventListener("mousedown", handleMousedown);
      document.removeEventListener("keydown", handleKeydown);
    };
  }, []);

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

  const handleCopyPhone = async (e, item) => {
    e.stopPropagation();
    e.preventDefault();
    const phone = String(item.phone || "").trim();
    if (!phone) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(phone);
      } else {
        const ta = document.createElement("textarea");
        ta.value = phone;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(ta);
        if (!ok) throw new Error("copy failed");
      }
      setCopiedPhoneId(item._id);
      toast.success("Phone number copied", { toastId: "enq-phone-copied" });
      setTimeout(() => {
        setCopiedPhoneId((prev) => (prev === item._id ? null : prev));
      }, 1800);
    } catch {
      toast.error("Unable to copy phone number");
    }
  };

  const handleRefresh = () => {
    loadMetadata();
    loadEnquiries();
  };

  const advancedFilterCount = [
    Boolean(sourceFilter),
    Boolean(
      assigneeFilter &&
        assigneeFilter !== "unassigned" &&
        assigneeFilter !== currentUserId
    ),
    Boolean(dateFrom || dateTo),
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
      navigate(`/enquiries/${id}`, { state: { fromSearch: location.search } });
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
              <div ref={exportRef} style={{ position: "relative", display: "inline-flex" }}>
                <Button
                  size="sm"
                  className="enq-header-btn"
                  aria-expanded={exportOpen}
                  aria-haspopup="menu"
                  onClick={() => setExportOpen((prev) => !prev)}
                >
                  <FaFileCsv className="me-1" aria-hidden="true" />
                  Export
                  <FaChevronDown className="ms-1" aria-hidden="true" />
                </Button>
                {exportOpen && (
                  <div
                    style={{
                      position: "absolute",
                      right: 0,
                      top: "calc(100% + 6px)",
                      minWidth: "180px",
                      background: "#ffffff",
                      border: "1px solid #e2e8f0",
                      borderRadius: "10px",
                      boxShadow: "0 8px 24px rgba(0, 0, 0, 0.12)",
                      padding: "4px",
                      zIndex: 1000,
                      display: "flex",
                      flexDirection: "column",
                    }}
                  >
                    <Button
                      onClick={() => {
                        setExportOpen(false);
                        handleExport("csv");
                      }}
                      disabled={loading || exporting === "csv"}
                      className="w-100 text-start"
                      style={{
                        padding: "8px 12px",
                        borderRadius: "8px",
                        textAlign: "left",
                        width: "100%",
                        border: "none",
                        background:
                          hoveredExportItem === "csv" ? "#f1f5f9" : "transparent",
                        color: "#1e293b",
                        fontSize: "0.9rem",
                        cursor: "pointer",
                      }}
                      onMouseEnter={() => setHoveredExportItem("csv")}
                      onMouseLeave={() => setHoveredExportItem(null)}
                    >
                      <FaFileCsv className="me-2" aria-hidden="true" />
                      Export as CSV
                    </Button>
                    <Button
                      onClick={() => {
                        setExportOpen(false);
                        handleExport("xlsx");
                      }}
                      disabled={loading || exporting === "xlsx"}
                      className="w-100 text-start"
                      style={{
                        padding: "8px 12px",
                        borderRadius: "8px",
                        textAlign: "left",
                        width: "100%",
                        border: "none",
                        background:
                          hoveredExportItem === "xlsx" ? "#f1f5f9" : "transparent",
                        color: "#1e293b",
                        fontSize: "0.9rem",
                        cursor: "pointer",
                      }}
                      onMouseEnter={() => setHoveredExportItem("xlsx")}
                      onMouseLeave={() => setHoveredExportItem(null)}
                    >
                      <FaFileExcel className="me-2" aria-hidden="true" />
                      Export as Excel
                    </Button>
                  </div>
                )}
              </div>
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
              <div className="enq-kpi-head">
                <span className="enq-status-pill enq-kpi-total-pill">TOTAL</span>
              </div>
              <div className="enq-kpi-num">{kpiStats.total ?? 0}</div>
              <div className="enq-kpi-sub" data-testid="kpi-total-sublabel">
                {(() => {
                  const dupCount = kpiStats.duplicateCount ?? 0;
                  const uniqCount =
                    kpiStats.uniqueCount ??
                    Math.max(0, (kpiStats.total ?? 0) - dupCount);
                  return `${uniqCount} Unique · ${dupCount} Duplicates`;
                })()}
              </div>
            </Card.Body>
          </Card>
        </div>
        {ENQUIRY_STATUSES.map((status) => {
          const count = kpiStats.byStatus?.[status] ?? 0;
          const isActive = statusFilter === status;
          const isEmpty = count === 0 && !isActive;
          const needsAttention = (status === "NEW" || status === "FOLLOW_UP") && count > 0;
          const dueLine =
            status === "FOLLOW_UP" && kpiStats.followUpDueCount && kpiStats.followUpDueCount > 0
              ? `${kpiStats.followUpDueCount} due today`
              : null;
          return (
            <div key={status}>
              <Card
                role="button"
                tabIndex={0}
                aria-pressed={isActive}
                title={isActive ? "Click to clear filter" : `Click to filter by ${formatStatusLabel(status)}`}
                className={`h-100 enq-kpi-card enq-kpi-${status} ${isActive ? "is-active position-relative" : ""} ${isEmpty ? "is-empty" : ""} ${needsAttention ? "needs-attention" : ""}`}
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
                  <div className="enq-kpi-head">
                    <span className={`enq-status-pill enq-status-${status}`}>
                      {formatStatusLabel(status)}
                    </span>
                    {isActive && <span className="enq-kpi-clear" aria-hidden="true">✕</span>}
                  </div>
                  <div className="enq-kpi-num">{count}</div>
                  <div className="enq-kpi-sub">
                    {dueLine && <span className="enq-kpi-due">{dueLine}</span>}
                  </div>
                </Card.Body>
              </Card>
            </div>
          );
        })}
      </div>

      {/* Compact Filters + Expandable More Filters */}
      <Card className="enq-card enq-filter-card mb-3">
        <div className="enq-filter-head">
          <span className="enq-filter-head-icon" aria-hidden="true">
            <FaFilter />
          </span>
          <div className="enq-filter-head-text">
            <div className="enq-filter-head-title">Filter Enquiries</div>
            <div className="enq-filter-head-sub">
              Search and narrow enquiries by status, source, staff or date
            </div>
          </div>
          <button
            type="button"
            className={`enq-toggle-btn ${showMoreFilters ? "is-open" : ""}`}
            aria-expanded={showMoreFilters || dateRangeInvalid}
            aria-controls="enq-more-filters"
            onClick={() => setShowMoreFilters((prev) => !prev)}
            data-testid="toggle-more-filters"
          >
            <FaSlidersH aria-hidden="true" />
            <span className="enq-toggle-label">Filters</span>
            {advancedFilterCount > 0 && (
              <span className="enq-toggle-count" aria-label={`${advancedFilterCount} advanced filters applied`}>
                {advancedFilterCount}
              </span>
            )}
            <FaChevronDown className="enq-toggle-chevron" aria-hidden="true" />
          </button>
        </div>
        <Card.Body className="p-3">
          <div className="enq-filter-row1">
            <div className="enq-filter-search">
              <InputGroup>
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
            </div>
            <div className="enq-filter-status">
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
            </div>
          </div>
          <div className="enq-filter-row2">
            <button
              type="button"
              className={`enq-chip-btn ${followUpDue ? "is-active" : ""}`}
              aria-pressed={followUpDue}
              onClick={() => {
                setFollowUpDue((prev) => !prev);
                setPage(1);
              }}
            >
              <FaClock className="me-1" aria-hidden="true" />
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
              <FaExclamationTriangle className="me-1" aria-hidden="true" />
              Duplicates
              <span className="enq-chip-count">{kpiStats.duplicateCount ?? 0}</span>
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
              <FaUserSlash className="me-1" aria-hidden="true" />
              Unassigned
            </button>
            {canFilterMyEnquiries && (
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
                <FaUser className="me-1" aria-hidden="true" />
                My Enquiries
              </button>
            )}
          </div>

          <Collapse in={showMoreFilters || dateRangeInvalid}>
            <div id="enq-more-filters">
              <div className="enq-filter-panel-wrap">
                <div className="enq-filter-panel">
          <Row className="g-3">
            <Col xs={12} className="d-flex align-items-center flex-wrap gap-2">
              <span className="small text-muted fw-semibold me-1">
                Quick date
              </span>
              <button
                type="button"
                className={`enq-chip-btn ${dateFrom === toIsoDay(0) && dateTo === toIsoDay(0) ? "is-active" : ""}`}
                onClick={() => applyDatePreset(0)}
              >
                Today
              </button>
              <button
                type="button"
                className={`enq-chip-btn ${dateFrom === toIsoDay(-7) && dateTo === toIsoDay(0) ? "is-active" : ""}`}
                onClick={() => applyDatePreset(7)}
              >
                Last 7 Days
              </button>
              <button
                type="button"
                className={`enq-chip-btn ${dateFrom === toIsoDay(-30) && dateTo === toIsoDay(0) ? "is-active" : ""}`}
                onClick={() => applyDatePreset(30)}
              >
                Last 30 Days
              </button>
            </Col>

            <Col xs={12} sm={6} lg={3}>
              <Form.Group controlId="enq-filter-source">
                <Form.Label className="enq-field-label">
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
              </Form.Group>
            </Col>

            <Col xs={12} sm={6} lg={3}>
              <Form.Group controlId="enq-filter-assignee">
                <Form.Label className="enq-field-label">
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
                      {st.name || st.id} ({ROLE_LABELS[st.role] || st.role})
                    </option>
                  ))}
                </Form.Select>
              </Form.Group>
            </Col>

            <Col xs={12} sm={6} lg={3}>
              <Form.Group controlId="enq-filter-date-from">
                <Form.Label className="enq-field-label">
                  From Date
                </Form.Label>
                <div className="enq-date-wrap">
                  <Form.Control
                    type="date"
                    value={dateFrom}
                  isInvalid={dateRangeInvalid}
                  onChange={(e) => {
                    setDateFrom(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Filter from date"
                  />
                  <FaCalendarAlt className="enq-date-icon" aria-hidden="true" />
                </div>
              </Form.Group>
            </Col>

            <Col xs={12} sm={6} lg={3}>
              <Form.Group controlId="enq-filter-date-to">
                <Form.Label className="enq-field-label">
                  To Date
                </Form.Label>
                <div className="enq-date-wrap">
                  <Form.Control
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
                  <FaCalendarAlt className="enq-date-icon" aria-hidden="true" />
                </div>
              </Form.Group>
            </Col>
          </Row>
                </div>
              </div>
            </div>
          </Collapse>
        </Card.Body>
        <div className="enq-filter-foot" data-testid="enq-active-filters">
          <span className="enq-active-summary">
            Showing {pagination.total ?? enquiries.length} of {kpiStats.total ?? 0} {(kpiStats.total ?? 0) === 1 ? "enquiry" : "enquiries"}
          </span>
          {hasActiveFilters && (
            <div className="enq-filter-tags">
              {debouncedQuery && (
            <span className="enq-filter-tag">
              Search: {debouncedQuery}
              <button
                type="button"
                aria-label="Remove Search"
                onClick={() => {
                  setSearchInput("");
                  setDebouncedQuery("");
                  setPage(1);
                }}
              >
                <FaTimes aria-hidden="true" />
              </button>
            </span>
          )}
          {statusFilter && (
            <span className="enq-filter-tag">
              Status: {formatStatusLabel(statusFilter)}
              <button
                type="button"
                aria-label={`Remove Status: ${formatStatusLabel(statusFilter)}`}
                onClick={() => {
                  setStatusFilter("");
                  setPage(1);
                }}
              >
                <FaTimes aria-hidden="true" />
              </button>
            </span>
          )}
          {followUpDue && (
            <span className="enq-filter-tag">
              Follow-up due
              <button
                type="button"
                aria-label="Remove Follow-up due"
                onClick={() => {
                  setFollowUpDue(false);
                  setPage(1);
                }}
              >
                <FaTimes aria-hidden="true" />
              </button>
            </span>
          )}
          {duplicatesOnly && (
            <span className="enq-filter-tag">
              Duplicates
              <button
                type="button"
                aria-label="Remove Duplicates"
                onClick={() => {
                  setDuplicatesOnly(false);
                  setPage(1);
                }}
              >
                <FaTimes aria-hidden="true" />
              </button>
            </span>
          )}
          {assigneeFilter && (
            <span className="enq-filter-tag">
              {assigneeFilter === "unassigned"
                ? "Unassigned"
                : assigneeFilter === currentUserId
                  ? "My enquiries"
                  : `Staff: ${staffList.find((s) => s.id === assigneeFilter)?.name || "Selected"}`}
              <button
                type="button"
                aria-label={`Remove ${assigneeFilter === "unassigned" ? "Unassigned" : assigneeFilter === currentUserId ? "My enquiries" : "Staff"}`}
                onClick={() => {
                  setAssigneeFilter("");
                  setPage(1);
                }}
              >
                <FaTimes aria-hidden="true" />
              </button>
            </span>
          )}
          {sourceFilter && (
            <span className="enq-filter-tag">
              Source: {CHANNEL_LABELS[sourceFilter] || sourceFilter}
              <button
                type="button"
                aria-label={`Remove Source: ${CHANNEL_LABELS[sourceFilter] || sourceFilter}`}
                onClick={() => {
                  setSourceFilter("");
                  setPage(1);
                }}
              >
                <FaTimes aria-hidden="true" />
              </button>
            </span>
          )}
          {dateFrom && (
            <span className="enq-filter-tag">
              From {formatDate(dateFrom)}
              <button
                type="button"
                aria-label={`Remove From ${formatDate(dateFrom)}`}
                onClick={() => {
                  setDateFrom("");
                  setPage(1);
                }}
              >
                <FaTimes aria-hidden="true" />
              </button>
            </span>
          )}
          {dateTo && (
            <span className="enq-filter-tag">
              To {formatDate(dateTo)}
              <button
                type="button"
                aria-label={`Remove To ${formatDate(dateTo)}`}
                onClick={() => {
                  setDateTo("");
                  setPage(1);
                }}
              >
                <FaTimes aria-hidden="true" />
              </button>
            </span>
          )}
          <button type="button" className="enq-reset-btn" onClick={handleClearFilters}>
            Reset filters
          </button>
            </div>
          )}
        </div>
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
      <Card className="enq-card enq-table-card">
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
                className="enq-show-select"
                style={{ width: "auto" }}
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                aria-label="Enquiries per page"
              >
                <option value={10}>10</option>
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
                        aria-label="Sort by Student Name"
                      >
                        <span>Student Name</span>
                        {renderSortIcon("fullName")}
                      </button>
                    </th>
                    <th scope="col">Department</th>
                    <th scope="col">Course</th>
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
                    const isRowBusy = rowBusyId === item._id;

                    return (
                      <tr
                        key={item._id}
                        tabIndex={0}
                        className={item.isDuplicate ? "enq-row-duplicate" : undefined}
                        style={{ cursor: "pointer" }}
                        onClick={() =>
                          navigate(`/enquiries/${item._id}`, {
                            state: { fromSearch: location.search },
                          })
                        }
                        onKeyDown={handleRowKeyDown(item._id)}
                        data-testid={`enquiry-row-${item._id}`}
                      >
                        <td data-label="Enquiry">
                          <div>
                            <Link
                              to={`/enquiries/${item._id}`}
                              state={{ fromSearch: location.search }}
                              className="enq-number-pill text-decoration-none"
                              onClick={(e) => e.stopPropagation()}
                              aria-label={`Open enquiry ${item.enquiryNumber}`}
                            >
                              {item.enquiryNumber}
                            </Link>
                            <div className="small text-muted mt-1" style={{ fontSize: "0.74rem" }}>
                              {formatDate(item.createdAt)}
                            </div>
                          </div>
                        </td>
                        <td data-label="Student Name">
                          <div className="d-flex align-items-center gap-2">
                            <span className="enq-avatar" aria-hidden="true">
                              {getInitials(formatStudentName(item.fullName))}
                            </span>
                            <div>
                              <div className="fw-semibold text-dark d-flex align-items-center gap-2 flex-wrap">
                                <span>{formatStudentName(item.fullName)}</span>
                                {item.isDuplicate && (() => {
                                  const matchReason = formatMatchReason(item.duplicateMatchedOn);
                                  if (item.duplicateOfId && item.duplicateOfEnquiryNumber) {
                                    return (
                                      <Link
                                        to={`/enquiries/${item.duplicateOfId}`}
                                        state={{ fromSearch: location.search }}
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
                              {item.phone && (
                                <div className="small text-muted">
                                  <button
                                    type="button"
                                    className={`enq-phone-copy ${copiedPhoneId === item._id ? "is-copied" : ""}`}
                                    onClick={(e) => handleCopyPhone(e, item)}
                                    onKeyDown={(e) => e.stopPropagation()}
                                    title="Click to copy phone number"
                                    aria-label={`Copy phone number ${item.phone}`}
                                  >
                                    <span>{item.phone}</span>
                                    {copiedPhoneId === item._id ? (
                                      <FaCheck aria-hidden="true" />
                                    ) : (
                                      <FaCopy aria-hidden="true" />
                                    )}
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td data-label="Department" className="small text-muted">
                          {deptLabel || "—"}
                        </td>
                        <td data-label="Course" className="small text-muted">
                          {courseLabel || "—"}
                        </td>
                        <td
                          data-label="Status"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {canWriteCRM && item.status !== "CONVERTED" ? (
                            <div className={`enq-sel enq-sel-${item.status}`}>
                              <Form.Select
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
                            </div>
                          ) : (
                            <span className={`enq-status-pill enq-status-${item.status}`}>
                              {formatStatusLabel(item.status)}
                            </span>
                          )}
                        </td>
                        <td
                          data-label="Action"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Link
                            to={`/enquiries/${item._id}`}
                            state={{ fromSearch: location.search }}
                            className="enq-view-btn"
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

        {!loading && enquiries.length > 0 && (
          <>
            <div
              className="small text-muted fw-medium"
              style={{ padding: "1rem 1.25rem 0" }}
              data-testid="enquiry-pagination-summary"
            >
              {(() => {
                const currentPage = pagination.page || page;
                const currentLimit = pagination.limit || pageSize;
                const total = pagination.total ?? enquiries.length;
                const from = (currentPage - 1) * currentLimit + 1;
                const to = Math.min(currentPage * currentLimit, total);
                return `Showing ${from} to ${to} of ${total} ${total === 1 ? "enquiry" : "enquiries"}`;
              })()}
            </div>
            {pagination.pages > 1 && (
              <Pagination
                page={pagination.page || page}
                totalPages={pagination.pages || 1}
                setPage={setPage}
              />
            )}
          </>
        )}
      </Card>
    </Container>
  );
}
