import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  FaBalanceScale,
  FaCheckCircle,
  FaDownload,
  FaExclamationTriangle,
  FaFileInvoiceDollar,
  FaFilter,
  FaHandHoldingUsd,
  FaHourglassHalf,
  FaMoneyBillWave,
  FaRedo,
  FaShieldAlt,
  FaSyncAlt,
  FaTimesCircle,
  FaUndoAlt,
} from "react-icons/fa";
import api from "../../../../api/axios";
import { AuthContext } from "../../../../auth/AuthContext";
import ApiError from "../../../../components/ApiError";
import Breadcrumb from "../../../../components/Breadcrumb";
import ExportButtons from "../../../../components/ExportButtons";
import Loading from "../../../../components/Loading";
import PageHeader from "../../../../components/PageHeader";
import Pagination from "../../../../components/Pagination";
import StandardListView from "../../../../components/StandardListView/StandardListView";
import { showError, showSuccess } from "../../../../utils/toast";
import { extractBlobErrorMessage } from "../../../../utils/blobError";
import { getRoleDashboardPath } from "../../../../utils/roleDashboard";
import "./RegistrationRevenueReport.css";

const PAGE_SIZE = 10;

const RECEIPT_ELIGIBLE_STATUSES = new Set([
  "SUCCESSFUL",
  "PAID",
  "PARTIALLY_REFUNDED",
  "REFUNDED",
  "WAIVED",
]);

const STATUS_BADGE_MAP = {
  SUCCESSFUL: { label: "SUCCESSFUL", className: "reg-revenue-badge--success" },
  PAID: { label: "PAID", className: "reg-revenue-badge--success" },
  WAIVED: { label: "WAIVED", className: "reg-revenue-badge--waived" },
  PROCESSING: { label: "PROCESSING", className: "reg-revenue-badge--processing" },
  INITIATED: { label: "INITIATED", className: "reg-revenue-badge--initiated" },
  FAILED: { label: "FAILED", className: "reg-revenue-badge--failed" },
  CANCELLED: { label: "CANCELLED", className: "reg-revenue-badge--expired" },
  EXPIRED: { label: "EXPIRED", className: "reg-revenue-badge--expired" },
  PARTIALLY_REFUNDED: {
    label: "PARTIALLY REFUNDED",
    className: "reg-revenue-badge--refunded",
  },
  REFUNDED: { label: "REFUNDED", className: "reg-revenue-badge--refunded" },
  DISPUTED: { label: "DISPUTED", className: "reg-revenue-badge--disputed" },
  CHARGED_BACK: {
    label: "CHARGED BACK",
    className: "reg-revenue-badge--chargedback",
  },
};

const FILTER_STATUS_OPTIONS = [
  "SUCCESSFUL",
  "PAID",
  "WAIVED",
  "INITIATED",
  "PROCESSING",
  "FAILED",
  "CANCELLED",
  "EXPIRED",
  "PARTIALLY_REFUNDED",
  "REFUNDED",
  "DISPUTED",
  "CHARGED_BACK",
];

function formatMoney(amount, currency = "INR") {
  const numeric = Number(amount) || 0;
  const prefix = !currency || currency === "INR" ? "Rs" : currency;
  return `${prefix} ${numeric.toLocaleString("en-IN")}`;
}

function getEffectiveDate(payment) {
  return payment?.paidAt || payment?.createdAt || payment?.updatedAt || null;
}

function formatDateDisplay(value) {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function resolveGatewayLabel(payment) {
  if (payment?.paymentGateway) return payment.paymentGateway;
  if (payment?.status === "WAIVED") return "WAIVED";
  return "—";
}

function isRowFlagged(payment) {
  return (
    payment?.status === "DISPUTED" ||
    payment?.status === "CHARGED_BACK" ||
    payment?.reconciliationStatus === "REQUIRES_ACTION"
  );
}

export default function RegistrationRevenueReport() {
  const { user } = useContext(AuthContext) || {};
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [retryCount, setRetryCount] = useState(0);
  const [downloadingId, setDownloadingId] = useState(null);

  // Filters
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [gatewayFilter, setGatewayFilter] = useState("ALL");
  const [searchTerm, setSearchTerm] = useState("");
  const [currentPage, setCurrentPage] = useState(1);

  const hasLoadedRef = useRef(false);

  const fetchReport = useCallback(async ({ isRetry = false } = {}) => {
    if (isRetry) {
      setRetryCount((prev) => prev + 1);
    }

    if (hasLoadedRef.current) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);

    try {
      const res = await api.get("/admin/payments/registration-report");
      const raw = res?.data;
      const payload =
        raw?.summary || Array.isArray(raw?.payments)
          ? raw
          : raw?.data || raw || {};

      setPayments(Array.isArray(payload.payments) ? payload.payments : []);
      hasLoadedRef.current = true;
    } catch (err) {
      const statusCode = err?.response?.status;
      const errorCode = err?.response?.data?.code;
      const message =
        err?.response?.data?.message ||
        "Failed to load registration revenue report.";
      setError({ statusCode, errorCode, message });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  const hasActiveFilters = Boolean(
    startDate ||
      endDate ||
      statusFilter !== "ALL" ||
      gatewayFilter !== "ALL" ||
      searchTerm.trim(),
  );

  const filteredPayments = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    const startMs = startDate ? new Date(`${startDate}T00:00:00`).getTime() : null;
    const endMs = endDate ? new Date(`${endDate}T23:59:59.999`).getTime() : null;

    return payments.filter((payment) => {
      if (statusFilter !== "ALL" && payment.status !== statusFilter) {
        return false;
      }

      if (gatewayFilter !== "ALL") {
        const effectiveGateway = resolveGatewayLabel(payment);
        if (effectiveGateway !== gatewayFilter) {
          return false;
        }
      }

      if (startMs !== null || endMs !== null) {
        const rawDate = getEffectiveDate(payment);
        if (!rawDate) return false;
        const dateMs = new Date(rawDate).getTime();
        if (Number.isNaN(dateMs)) return false;
        if (startMs !== null && dateMs < startMs) return false;
        if (endMs !== null && dateMs > endMs) return false;
      }

      if (query) {
        const name = (payment.student_id?.fullName || "").toLowerCase();
        const email = (payment.student_id?.email || "").toLowerCase();
        const receipt = (payment.receiptNumber || "").toLowerCase();
        if (
          !name.includes(query) &&
          !email.includes(query) &&
          !receipt.includes(query)
        ) {
          return false;
        }
      }

      return true;
    });
  }, [payments, startDate, endDate, statusFilter, gatewayFilter, searchTerm]);

  // Reset to page 1 when filters narrow below current page
  const totalPages = Math.max(1, Math.ceil(filteredPayments.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);

  const paginatedPayments = useMemo(() => {
    const startIdx = (safePage - 1) * PAGE_SIZE;
    return filteredPayments.slice(startIdx, startIdx + PAGE_SIZE);
  }, [filteredPayments, safePage]);

  const kpiCurrency = useMemo(() => {
    const currencies = Array.from(
      new Set(
        filteredPayments
          .map((p) => (p?.currency ? String(p.currency).toUpperCase() : null))
          .filter(Boolean),
      ),
    );
    return currencies.length === 1 ? currencies[0] : "INR";
  }, [filteredPayments]);

  // Compute KPIs directly from filtered rows using backend fields (paidAmount, refundedAmount, netAmount).
  // WAIVED records always contribute 0 to collected and net revenue.
  const filteredKpis = useMemo(() => {
    return filteredPayments.reduce(
      (acc, payment) => {
        const isWaived = payment.status === "WAIVED";
        const paid = isWaived ? 0 : Number(payment.paidAmount) || 0;
        const refunded = Number(payment.refundedAmount) || 0;
        const net = isWaived ? 0 : Number(payment.netAmount) || 0;

        acc.totalCollected += paid;
        acc.totalRefunded += refunded;
        acc.netRevenue += net;

        if (["SUCCESSFUL", "PAID"].includes(payment.status)) {
          acc.paidCount += 1;
        } else if (isWaived) {
          acc.waivedCount += 1;
        } else if (["INITIATED", "PROCESSING"].includes(payment.status)) {
          acc.pendingCount += 1;
        } else if (["FAILED", "CANCELLED", "EXPIRED"].includes(payment.status)) {
          acc.failedExpiredCount += 1;
        } else if (payment.status === "DISPUTED") {
          acc.disputedCount += 1;
        } else if (payment.status === "CHARGED_BACK") {
          acc.chargedBackCount += 1;
        }

        return acc;
      },
      {
        totalCollected: 0,
        totalRefunded: 0,
        netRevenue: 0,
        paidCount: 0,
        waivedCount: 0,
        pendingCount: 0,
        failedExpiredCount: 0,
        disputedCount: 0,
        chargedBackCount: 0,
      },
    );
  }, [filteredPayments]);

  const hasSnapshotCourseOrDept = useMemo(
    () =>
      payments.some(
        (p) =>
          p.feeConfigSnapshot?.courseName ||
          p.feeConfigSnapshot?.departmentName,
      ),
    [payments],
  );

  const handleClearFilters = () => {
    setStartDate("");
    setEndDate("");
    setStatusFilter("ALL");
    setGatewayFilter("ALL");
    setSearchTerm("");
    setCurrentPage(1);
  };

  const handleDownloadReceipt = useCallback(async (payment) => {
    if (!payment?._id || !RECEIPT_ELIGIBLE_STATUSES.has(payment.status)) {
      return;
    }

    setDownloadingId(payment._id);
    try {
      const response = await api.get(
        `/admin/payments/registration-receipt/${payment._id}`,
        { responseType: "blob" },
      );
      const blob = new Blob([response.data], { type: "application/pdf" });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `registration-receipt-${payment.receiptNumber || payment._id}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      showSuccess("Registration fee receipt downloaded.");
    } catch (err) {
      showError(await extractBlobErrorMessage(err, "Failed to download receipt."));
    } finally {
      setDownloadingId(null);
    }
  }, []);

  const exportColumns = useMemo(() => {
    const baseCols = [
      { header: "Student Name", key: "studentName" },
      { header: "Email", key: "email" },
      { header: "Application Status", key: "applicationStatus" },
    ];
    if (hasSnapshotCourseOrDept) {
      baseCols.push({ header: "Course / Department", key: "program" });
    }
    return [
      ...baseCols,
      { header: "Configured Fee", key: "configuredFee" },
      { header: "Paid Amount", key: "paidAmount" },
      { header: "Refunded Amount", key: "refundedAmount" },
      { header: "Net Amount", key: "netAmount" },
      { header: "Payment Status", key: "status" },
      { header: "Gateway", key: "gateway" },
      { header: "Receipt No", key: "receiptNumber" },
      { header: "Date", key: "date" },
    ];
  }, [hasSnapshotCourseOrDept]);

  const getExportData = useCallback(
    () =>
      filteredPayments.map((payment) => {
        const isWaived = payment.status === "WAIVED";
        const row = {
          studentName: payment.student_id?.fullName || "N/A",
          email: payment.student_id?.email || "—",
          applicationStatus: payment.student_id?.status || "—",
          configuredFee: formatMoney(
            payment.feeConfigSnapshot?.amount ?? payment.amount ?? 0,
            payment.currency,
          ),
          paidAmount: formatMoney(
            isWaived ? 0 : payment.paidAmount || 0,
            payment.currency,
          ),
          refundedAmount: formatMoney(
            payment.refundedAmount || 0,
            payment.currency,
          ),
          netAmount: formatMoney(
            isWaived ? 0 : payment.netAmount || 0,
            payment.currency,
          ),
          status: payment.status,
          gateway: resolveGatewayLabel(payment),
          receiptNumber: payment.receiptNumber || "—",
          date: formatDateDisplay(getEffectiveDate(payment)),
        };
        if (hasSnapshotCourseOrDept) {
          const course = payment.feeConfigSnapshot?.courseName;
          const dept = payment.feeConfigSnapshot?.departmentName;
          row.program = [course, dept].filter(Boolean).join(" / ") || "—";
        }
        return row;
      }),
    [filteredPayments, hasSnapshotCourseOrDept],
  );

  const columns = useMemo(() => {
    const cols = [
      {
        key: "student",
        label: "Student",
        sortable: true,
        width: "190px",
        sortValue: (row) => row.student_id?.fullName || "",
        render: (row) => (
          <div className="reg-revenue-student-cell">
            <span className="reg-revenue-student-name">
              {row.student_id?.fullName || "N/A"}
            </span>
            <span className="reg-revenue-student-email">
              {row.student_id?.email || "—"}
            </span>
          </div>
        ),
      },
      {
        key: "applicationStatus",
        label: "Application Status",
        sortable: true,
        width: "140px",
        sortValue: (row) => row.student_id?.status || "",
        render: (row) => row.student_id?.status || "—",
      },
    ];

    if (hasSnapshotCourseOrDept) {
      cols.push({
        key: "program",
        label: "Course / Dept",
        sortable: true,
        width: "150px",
        sortValue: (row) =>
          row.feeConfigSnapshot?.courseName ||
          row.feeConfigSnapshot?.departmentName ||
          "",
        render: (row) =>
          [
            row.feeConfigSnapshot?.courseName,
            row.feeConfigSnapshot?.departmentName,
          ]
            .filter(Boolean)
            .join(" • ") || "—",
      });
    }

    cols.push(
      {
        key: "snapshotFee",
        label: "Fee",
        sortable: true,
        width: "100px",
        sortValue: (row) =>
          Number(row.feeConfigSnapshot?.amount ?? row.amount ?? 0),
        render: (row) => (
          <span className="reg-revenue-money">
            {formatMoney(
              row.feeConfigSnapshot?.amount ?? row.amount ?? 0,
              row.currency,
            )}
          </span>
        ),
      },
      {
        key: "paidAmount",
        label: "Paid",
        sortable: true,
        width: "100px",
        sortValue: (row) =>
          row.status === "WAIVED" ? 0 : Number(row.paidAmount) || 0,
        render: (row) => (
          <span
            className={`reg-revenue-money ${
              row.status === "WAIVED" ? "reg-revenue-money--waived" : ""
            }`}
          >
            {formatMoney(
              row.status === "WAIVED" ? 0 : row.paidAmount || 0,
              row.currency,
            )}
          </span>
        ),
      },
      {
        key: "refundedAmount",
        label: "Refunded",
        sortable: true,
        width: "105px",
        sortValue: (row) => Number(row.refundedAmount) || 0,
        render: (row) => (
          <span
            className={`reg-revenue-money ${
              Number(row.refundedAmount) > 0 ? "reg-revenue-money--refunded" : ""
            }`}
          >
            {formatMoney(row.refundedAmount || 0, row.currency)}
          </span>
        ),
      },
      {
        key: "netAmount",
        label: "Net",
        sortable: true,
        width: "100px",
        sortValue: (row) =>
          row.status === "WAIVED" ? 0 : Number(row.netAmount) || 0,
        render: (row) => (
          <span className="reg-revenue-money">
            {formatMoney(
              row.status === "WAIVED" ? 0 : row.netAmount || 0,
              row.currency,
            )}
          </span>
        ),
      },
      {
        key: "status",
        label: "Payment Status",
        sortable: true,
        width: "165px",
        sortValue: (row) => row.status || "",
        render: (row) => {
          const badge = STATUS_BADGE_MAP[row.status] || {
            label: row.status || "UNKNOWN",
            className: "reg-revenue-badge--initiated",
          };
          const flagged = isRowFlagged(row);

          return (
            <div className="reg-revenue-status-wrap">
              <span className={`reg-revenue-badge ${badge.className}`}>
                {flagged && <FaExclamationTriangle aria-hidden="true" />}
                {badge.label}
              </span>
              {row.status === "DISPUTED" && (
                <span className="reg-revenue-flag-note">
                  Flagged: Dispute Hold
                </span>
              )}
              {row.status === "CHARGED_BACK" && (
                <span className="reg-revenue-flag-note">
                  Flagged: Chargeback
                </span>
              )}
            </div>
          );
        },
      },
      {
        key: "paymentGateway",
        label: "Gateway",
        sortable: true,
        width: "110px",
        sortValue: (row) => resolveGatewayLabel(row),
        render: (row) => resolveGatewayLabel(row),
      },
      {
        key: "receiptNumber",
        label: "Receipt No",
        sortable: true,
        width: "150px",
        sortValue: (row) => row.receiptNumber || "",
        render: (row) => (
          <span className="reg-revenue-code">{row.receiptNumber || "—"}</span>
        ),
      },
      {
        key: "date",
        label: "Date",
        sortable: true,
        width: "120px",
        sortValue: (row) => {
          const raw = getEffectiveDate(row);
          return raw ? new Date(raw).getTime() || 0 : 0;
        },
        render: (row) => formatDateDisplay(getEffectiveDate(row)),
      },
    );

    return cols;
  }, [hasSnapshotCourseOrDept]);

  if (loading && !hasLoadedRef.current) {
    return <Loading text="Loading Registration Revenue Report..." />;
  }

  if (error && !hasLoadedRef.current) {
    return (
      <div className="reg-revenue-page">
        <ApiError
          title="Unable to Load Registration Revenue Report"
          message={error.message}
          statusCode={error.statusCode}
          errorCode={error.errorCode}
          retryCount={retryCount}
          onRetry={() => fetchReport({ isRetry: true })}
        />
      </div>
    );
  }

  return (
    <div className="reg-revenue-page">
      <Breadcrumb
        items={[
          { label: "Dashboard", path: getRoleDashboardPath(user?.role) },
          { label: "Reports", path: "/college-admin/reports-dashboard" },
          { label: "Registration Revenue Report" },
        ]}
      />

      <PageHeader
        icon={FaFileInvoiceDollar}
        title="Registration Fee Revenue Report"
        subtitle="Admission registration fee ledger, refunds, waivers, and settlement status — strictly isolated from course tuition StudentFee reports."
        actions={
          <div className="reg-revenue-header-actions">
            <ExportButtons
              title="Registration Fee Revenue Report"
              columns={exportColumns}
              data={getExportData}
              filename="registration_revenue_report"
              showPDF={true}
              showExcel={true}
              userRole={user?.role}
            />
            <button
              type="button"
              className="reg-revenue-refresh-btn"
              onClick={() => fetchReport()}
              disabled={refreshing}
            >
              <FaSyncAlt
                className={refreshing ? "reg-revenue-spin" : ""}
                aria-hidden="true"
              />
              <span>{refreshing ? "Refreshing..." : "Refresh"}</span>
            </button>
          </div>
        }
      />

      <div className="reg-revenue-isolation-note">
        <span>
          <strong>Scope:</strong> Admission Registration Fee ledger only (separate
          from StudentFee tuition installments). Waived entries remain at Rs 0 and
          are never counted as collected revenue.
        </span>
        {/* <span className="reg-revenue-scope-pill">
          <FaShieldAlt aria-hidden="true" /> Showing {filteredPayments.length} of{" "}
          {payments.length} records
        </span> */}
      </div>

      {/* KPI Cards computed strictly from FILTERED rows */}
      <section
        className="reg-revenue-kpi-section"
        aria-label="Filtered Registration Revenue Summary"
      >
        <div className="reg-revenue-kpi-summary">
          <div className="reg-revenue-section-bar">
          <h3 className="reg-revenue-section-title">
            <FaMoneyBillWave aria-hidden="true" />
            <span>
              {hasActiveFilters
                ? "Filtered Revenue KPI Summary"
                : "Registration Revenue KPI Summary (Filtered View)"}
            </span>
          </h3>
          <span className="reg-revenue-filtered-tag">
            Computed from {filteredPayments.length} filtered{" "}
            {filteredPayments.length === 1 ? "record" : "records"}
          </span>
        </div>

        <div className="reg-revenue-kpi-grid reg-revenue-kpi-grid--row-1">
          <div className="reg-revenue-kpi-card reg-revenue-kpi-card--primary">
            <div className="reg-revenue-kpi-top">
              <span className="reg-revenue-kpi-label">Total Collected</span>
              <FaMoneyBillWave className="reg-revenue-kpi-icon" aria-hidden="true" />
            </div>
            <div className="reg-revenue-kpi-value">
              {formatMoney(filteredKpis.totalCollected, kpiCurrency)}
            </div>
            <span className="reg-revenue-kpi-sub">
              Sum of paid amounts (excludes waivers)
            </span>
          </div>

          <div className="reg-revenue-kpi-card reg-revenue-kpi-card--danger">
            <div className="reg-revenue-kpi-top">
              <span className="reg-revenue-kpi-label">Total Refunded</span>
              <FaUndoAlt className="reg-revenue-kpi-icon" aria-hidden="true" />
            </div>
            <div className="reg-revenue-kpi-value">
              {formatMoney(filteredKpis.totalRefunded, kpiCurrency)}
            </div>
            <span className="reg-revenue-kpi-sub">
              Refunds / chargebacks issued
            </span>
          </div>

          <div className="reg-revenue-kpi-card reg-revenue-kpi-card--teal">
            <div className="reg-revenue-kpi-top">
              <span className="reg-revenue-kpi-label">Net Revenue</span>
              <FaBalanceScale className="reg-revenue-kpi-icon" aria-hidden="true" />
            </div>
            <div className="reg-revenue-kpi-value">
              {formatMoney(filteredKpis.netRevenue, kpiCurrency)}
            </div>
            <span className="reg-revenue-kpi-sub">
              Collected minus refunded (from ledger)
            </span>
          </div>

          <div className="reg-revenue-kpi-card reg-revenue-kpi-card--accent">
            <div className="reg-revenue-kpi-top">
              <span className="reg-revenue-kpi-label">Paid Count</span>
              <FaCheckCircle className="reg-revenue-kpi-icon" aria-hidden="true" />
            </div>
            <div className="reg-revenue-kpi-value">{filteredKpis.paidCount}</div>
            <span className="reg-revenue-kpi-sub">Settled applicant payments</span>
          </div>

          <div className="reg-revenue-kpi-card reg-revenue-kpi-card--teal">
            <div className="reg-revenue-kpi-top">
              <span className="reg-revenue-kpi-label">Waived Count</span>
              <FaHandHoldingUsd className="reg-revenue-kpi-icon" aria-hidden="true" />
            </div>
            <div className="reg-revenue-kpi-value">{filteredKpis.waivedCount}</div>
            <span className="reg-revenue-kpi-sub">
              Rs 0 collected (never added to revenue)
            </span>
          </div>
        </div>

        <div className="reg-revenue-kpi-grid reg-revenue-kpi-grid--row-2">
          <div className="reg-revenue-kpi-card reg-revenue-kpi-card--warning">
            <div className="reg-revenue-kpi-top">
              <span className="reg-revenue-kpi-label">Pending</span>
              <FaHourglassHalf className="reg-revenue-kpi-icon" aria-hidden="true" />
            </div>
            <div className="reg-revenue-kpi-value">{filteredKpis.pendingCount}</div>
            <span className="reg-revenue-kpi-sub">Initiated or processing</span>
          </div>

          <div className="reg-revenue-kpi-card reg-revenue-kpi-card--danger">
            <div className="reg-revenue-kpi-top">
              <span className="reg-revenue-kpi-label">Failed / Expired</span>
              <FaTimesCircle className="reg-revenue-kpi-icon" aria-hidden="true" />
            </div>
            <div className="reg-revenue-kpi-value">
              {filteredKpis.failedExpiredCount}
            </div>
            <span className="reg-revenue-kpi-sub">Failed, cancelled, expired</span>
          </div>

          <div className="reg-revenue-kpi-card reg-revenue-kpi-card--warning">
            <div className="reg-revenue-kpi-top">
              <span className="reg-revenue-kpi-label">Disputed</span>
              <FaExclamationTriangle
                className="reg-revenue-kpi-icon"
                aria-hidden="true"
              />
            </div>
            <div className="reg-revenue-kpi-value">{filteredKpis.disputedCount}</div>
            <span className="reg-revenue-kpi-sub">Flagged holds under review</span>
          </div>

          <div className="reg-revenue-kpi-card reg-revenue-kpi-card--danger">
            <div className="reg-revenue-kpi-top">
              <span className="reg-revenue-kpi-label">Charged Back</span>
              <FaShieldAlt className="reg-revenue-kpi-icon" aria-hidden="true" />
            </div>
            <div className="reg-revenue-kpi-value">
              {filteredKpis.chargedBackCount}
            </div>
            <span className="reg-revenue-kpi-sub">Lost chargeback disputes</span>
          </div>
        </div>
        </div>
      </section>

      {/* Client-side Filter Bar */}
      <section
        className="reg-revenue-filters-card"
        aria-label="Registration Payment Filters"
      >
        <div className="reg-revenue-filters-grid">
          <div className="reg-revenue-filter-field">
            <label htmlFor="reg-rev-start-date">From Date</label>
            <input
              id="reg-rev-start-date"
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setCurrentPage(1);
              }}
            />
          </div>

          <div className="reg-revenue-filter-field">
            <label htmlFor="reg-rev-end-date">To Date</label>
            <input
              id="reg-rev-end-date"
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setCurrentPage(1);
              }}
            />
          </div>

          <div className="reg-revenue-filter-field">
            <label htmlFor="reg-rev-status-filter">Payment Status</label>
            <select
              id="reg-rev-status-filter"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setCurrentPage(1);
              }}
            >
              <option value="ALL">All Statuses</option>
              {FILTER_STATUS_OPTIONS.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </div>

          <div className="reg-revenue-filter-field">
            <label htmlFor="reg-rev-gateway-filter">Gateway</label>
            <select
              id="reg-rev-gateway-filter"
              value={gatewayFilter}
              onChange={(e) => {
                setGatewayFilter(e.target.value);
                setCurrentPage(1);
              }}
            >
              <option value="ALL">All Gateways</option>
              <option value="RAZORPAY">RAZORPAY</option>
              <option value="STRIPE">STRIPE</option>
              <option value="WAIVED">WAIVED</option>
            </select>
          </div>

          <button
            type="button"
            className="reg-revenue-clear-btn"
            onClick={handleClearFilters}
            disabled={!hasActiveFilters}
          >
            <FaRedo aria-hidden="true" />
            <span>Clear Filters</span>
          </button>
        </div>
      </section>

      <div className="reg-revenue-list">
        <StandardListView
          title="Registration Payments"
          icon={FaFilter}
          count={filteredPayments.length}
          search={{
            value: searchTerm,
            onChange: (value) => {
              setSearchTerm(value);
              setCurrentPage(1);
            },
            placeholder: "Search by student name, email, or receipt number...",
          }}
          columns={columns}
          data={paginatedPayments}
          loading={refreshing}
          actions={{
            label: "Receipt",
            width: "90px",

            items: [
              {
                key: "download-receipt",
                label: "Download Receipt",
                icon: FaDownload,
                className: "reg-revenue-receipt-action",
                show: (row) => RECEIPT_ELIGIBLE_STATUSES.has(row.status),
                disabled: (row) => downloadingId === row._id,
                title: "Download Registration Fee Receipt (PDF)",
                onClick: handleDownloadReceipt,
              },
            ],
          }}
          emptyState={
            payments.length === 0
              ? {
                  icon: FaFileInvoiceDollar,
                  title: "No registration payments yet",
                  description:
                    "Applicant registration fee transactions will appear here once registration fee collection is active.",
                }
              : {
                  icon: FaFilter,
                  title: "No matching registration payments",
                  description:
                    "Try adjusting or clearing your date, status, gateway, or search filters.",
                  action: {
                    label: "Clear Filters",
                    icon: FaRedo,
                    onClick: handleClearFilters,
                  },
                }
          }
        />

        <Pagination
          page={safePage}
          totalPages={totalPages}
          setPage={setCurrentPage}
        />
      </div>
    </div>
  );
}
