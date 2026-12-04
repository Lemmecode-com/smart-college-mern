import { useEffect, useState, useMemo, useCallback, useRef } from "react";
import { showSuccess, showError } from "../../../../utils/toast";
import { toast } from "react-toastify";
import ApiError from "../../../../components/ApiError";
import { logger } from "../../../../utils/logger";

const PAGE_LOAD_TOAST_ID = "college-admin-reports-load";
import api from "../../../../api/axios";
import Loading from "../../../../components/Loading";
import ExportButtons from "../../../../components/ExportButtons";
import Breadcrumb from "../../../../components/Breadcrumb";
import PageHeader from "../../../../components/PageHeader";
import {
  FaUsers,
  FaCheckCircle,
  FaHourglassHalf,
  FaChartPie,
  FaSyncAlt,
  FaInfoCircle,
  FaGraduationCap,
  FaUniversity,
  FaTimesCircle,
  FaChartBar,
} from "react-icons/fa";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
} from "recharts";

/* ================= CONSTANTS & CONFIGURATION ================= */
const CONFIG = {
  MAX_RETRY: 3,
  THEME: {
    PRIMARY: "#0f3a4a",
    PRIMARY_DARK: "#0c2d3a",
    PRIMARY_LIGHT: "#1a4b6d",
    ACCENT: "#3db5e6",
    SUCCESS: "#28a745",
    WARNING: "#ffc107",
    DANGER: "#dc3545",
    INFO: "#17a2b8",
  },
};

// Authentication / session error codes that must NOT surface a toast.
// These are routed exclusively to ApiError for a friendly mapped screen.
const AUTH_ERROR_CODES = new Set([
  "TOKEN_MISSING",
  "TOKEN_EXPIRED",
  "INVALID_TOKEN",
  "TOKEN_BLACKLISTED",
  "TOKEN_INVALIDATED",
  "USER_NOT_FOUND",
  "ACCOUNT_DEACTIVATED",
  "UNAUTHORIZED",
]);

/* ================= MODULE-LEVEL FLAG (Persists across re-renders) ================= */

const COURSE_BAR_COLORS = [
  "#0f3a4a",
  "#1b6b87",
  "#247a92",
  "#3db5e6",
  "#28a745",
  "#17a2b8",
];

export default function AdminReports() {
  const [data, setData] = useState(null);
  const [courseWise, setCourseWise] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [retryCount, setRetryCount] = useState(0);
  const [lastRefresh, setLastRefresh] = useState(null);
  const hasLoadedRef = useRef(false);
  const fetchIdRef = useRef(0);

  /* ================= FETCH ADMISSION SUMMARY ================= */
  const fetchSummary = useCallback(async () => {
    fetchIdRef.current += 1;
    const currentFetchId = fetchIdRef.current;

    if (hasLoadedRef.current && currentFetchId === fetchIdRef.current) {
      return;
    }

    try {
      setLoading(true);
      setError(null);

      if (currentFetchId !== fetchIdRef.current) return;

      const [summaryRes, courseWiseRes] = await Promise.allSettled([
        api.get("/reports/admissions/college-admin-summary"),
        api.get("/reports/admissions/course-wise"),
      ]);

      if (currentFetchId !== fetchIdRef.current) return;

      if (summaryRes.status !== "fulfilled") {
        throw summaryRes.reason;
      }

      setData(summaryRes.value.data);
      if (courseWiseRes.status === "fulfilled") {
        setCourseWise(
          Array.isArray(courseWiseRes.value.data) ? courseWiseRes.value.data : [],
        );
      } else {
        logger.error("Course-wise admissions fetch error:", courseWiseRes.reason);
        setCourseWise([]);
      }
      setRetryCount(0);
      setLastRefresh(new Date());

      if (currentFetchId !== fetchIdRef.current) return;

      toast.success("Admission reports loaded successfully!", {
        toastId: PAGE_LOAD_TOAST_ID,
        autoClose: 3000,
      });
    } catch (err) {
      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      logger.error("Reports fetch error:", statusCode, errorCode);
      const errorMessage =
        err.response?.data?.message ||
        "Failed to load admission summary. Please try again.";
      setError({ message: errorMessage, statusCode, errorCode });

      if (currentFetchId !== fetchIdRef.current) return;

      const isAuthError =
        statusCode === 401 || (errorCode && AUTH_ERROR_CODES.has(errorCode));
      if (!isAuthError) {
        showError("Failed to load admission reports.");
      }
    } finally {
      if (currentFetchId === fetchIdRef.current) {
        setLoading(false);
        hasLoadedRef.current = true;
      }
    }
  }, []);

  const handleRefresh = useCallback(() => {
    hasLoadedRef.current = false;
    fetchSummary();
  }, [fetchSummary]);

  useEffect(() => {
    fetchSummary();
    return () => {
      hasLoadedRef.current = false;
      toast.dismiss(PAGE_LOAD_TOAST_ID);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ================= RETRY HANDLER ================= */
  const handleRetry = useCallback(() => {
    if (retryCount < CONFIG.MAX_RETRY) {
      setRetryCount((prev) => prev + 1);
      hasLoadedRef.current = false;
      fetchSummary();
    } else {
      showError("Maximum retry attempts reached.");
      setError({ message: "Maximum retry attempts reached. Please check your connection." });
    }
  }, [retryCount, fetchSummary]);

  /* ================= CALCULATED METRICS (MEMOIZED) ================= */
  const totalApplications = useMemo(
    () =>
      data?.totalApplications ??
      (data ? (data.approved || 0) + (data.pending || 0) + (data.rejected || 0) : 0),
    [data],
  );

  const approvalRate = useMemo(() =>
    data?.approved && totalApplications > 0
      ? Math.round((data.approved / totalApplications) * 100)
      : 0,
    [data?.approved, totalApplications]
  );

  const pendingRate = useMemo(() =>
    data?.pending && totalApplications > 0
      ? Math.round((data.pending / totalApplications) * 100)
      : 0,
    [data?.pending, totalApplications]
  );

  const rejectedRate = useMemo(() =>
    data?.rejected && totalApplications > 0
      ? Math.round((data.rejected / totalApplications) * 100)
      : 0,
    [data?.rejected, totalApplications]
  );

  const courseWiseTotal = useMemo(
    () => courseWise.reduce((sum, item) => sum + (Number(item.totalStudents) || 0), 0),
    [courseWise],
  );

  /* ================= EXPORT DATA PREPARATION ================= */
  const getExportData = () => {
    if (!data) return [];
    return [
      { metric: "Total Applications", value: totalApplications },
      { metric: "Approved Students", value: data.approved || 0 },
      { metric: "Pending Approvals", value: data.pending || 0 },
      { metric: "Rejected", value: data.rejected || 0 },
      { metric: "Approval Rate", value: `${approvalRate}%` },
      { metric: "Pending Rate", value: `${pendingRate}%` },
      { metric: "Rejected Rate", value: `${rejectedRate}%` },
      { metric: "Total Registered Records (All Statuses)", value: data.total || 0 },
    ];
  };

  /* ================= LEGACY EXPORT HANDLER (Keep for backward compatibility) ================= */
  const exportCSV = () => {
    const exportRows = getExportData();
    if (exportRows.length === 0) return;

    const headers = ["Metric", "Count"];
    const rows = exportRows.map((item) => [item.metric, item.value]);

    let csvContent =
      "text/csv;charset=utf-8," +
      headers.join(",") +
      "\n" +
      rows.map((e) => e.join(",")).join("\n");

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute(
      "download",
      `college_admission_summary_${new Date().toISOString().split("T")[0]}.csv`,
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  /* ================= ERROR STATE ================= */
  if (error && !loading) {
    return (
      <ApiError
        title="Reports Loading Error"
        message={error.message}
        statusCode={error.statusCode}
        errorCode={error.errorCode}
        onRetry={handleRetry}
        onGoBack={() => window.history.back()}
        retryCount={retryCount}
        maxRetry={3}
        isRetryLoading={loading}
      />
    );
  }

  /* ================= LOADING STATE ================= */
  if (loading) {
    return (
      <div className="parent-portal-wrapper">
        <div
          className="parent-portal-container parent-loading-container"
          style={{ minHeight: "70vh" }}
        >
          <Loading
            size="md"
            color="primary"
            text="Loading Admission Reports..."
          />
        </div>
      </div>
    );
  }

  return (
    <div className="erp-container" style={{ paddingTop: "0.5rem" }}>
      {/* BREADCRUMBS */}
      <Breadcrumb
        items={[
          { label: "Dashboard", path: "/dashboard" },
          { label: "Reports & Analytics", },
          { label: "Admission Reports" }
        ]}
      />

{/* ================= PAGE HEADER ================= */}
<PageHeader
  icon={FaChartPie}
  title="College Admission Analytics"
  subtitle="Real-time admission status and analytics for your institution"
  actions={
    <ExportButtons
      title="College Admission Analytics Report"
      columns={[
        { header: "Metric", key: "metric" },
        { header: "Value", key: "value" }
      ]}
      data={getExportData()}
      filename="admission_report"
      showPDF={true}
      showExcel={true}
    />
  }
/>

      {/* INFO BANNER */}
      <div className="info-banner animate-fade-in">
        <div className="info-icon">
          <FaUniversity className="pulse" />
        </div>
        <div className="info-content">
          <strong>College Admission Overview:</strong> This report provides
          real-time analytics of student admissions for your college. Data is
          updated automatically with each refresh.
        </div>
      </div>

      {/* STATS GRID */}
      <div className="stats-grid animate-fade-in">
        {/* TOTAL APPLICATIONS */}
        <div className="stat-card">
          <div className="stat-card-header">
            <div className="stat-icon-wrapper total">
              <FaUsers className="stat-icon" />
            </div>
            <div className="stat-title">Total Applications</div>
          </div>
          <div className="stat-card-body">
            <div className="stat-value">
              {totalApplications.toLocaleString()}
            </div>
            <div className="stat-trend neutral">
              <FaGraduationCap className="trend-icon" />
              {data.total > totalApplications
                ? `Approved + Pending + Rejected (${data.total.toLocaleString()} total records)`
                : "Approved + Pending + Rejected"}
            </div>
          </div>
        </div>

        {/* APPROVED STUDENTS */}
        <div className="stat-card">
          <div className="stat-card-header">
            <div className="stat-icon-wrapper approved">
              <FaCheckCircle className="stat-icon" />
            </div>
            <div className="stat-title">Approved Students</div>
          </div>
          <div className="stat-card-body">
            <div className="stat-value approved">
              {data.approved?.toLocaleString() || 0}
            </div>
            <div className="stat-trend positive">
              <FaCheckCircle className="trend-icon" />
              Approval Rate: {approvalRate}%
            </div>
          </div>
        </div>

        {/* PENDING APPROVALS */}
        <div className="stat-card">
          <div className="stat-card-header">
            <div className="stat-icon-wrapper pending">
              <FaHourglassHalf className="stat-icon" />
            </div>
            <div className="stat-title">Pending Approvals</div>
          </div>
          <div className="stat-card-body">
            <div className="stat-value pending">
              {data.pending?.toLocaleString() || 0}
            </div>
            <div className="stat-trend warning">
              <FaHourglassHalf className="trend-icon" />
              Pending Rate: {pendingRate}%
            </div>
          </div>
        </div>

        {/* REJECTED STUDENTS */}
        <div className="stat-card">
          <div className="stat-card-header">
            <div className="stat-icon-wrapper rejected">
              <FaTimesCircle className="stat-icon" />
            </div>
            <div className="stat-title">Rejected Applications</div>
          </div>
          <div className="stat-card-body">
            <div className="stat-value rejected">
              {data.rejected?.toLocaleString() || 0}
            </div>
            <div className="stat-trend negative">
              <FaTimesCircle className="trend-icon" />
              Rejected Rate: {rejectedRate}%
            </div>
          </div>
        </div>
      </div>

      {/* DETAILED METRICS SECTION */}
      <div className="erp-card animate-fade-in">
        <div className="erp-card-header">
          <h3>
            <FaChartPie className="erp-card-icon" />
            Admission Metrics Breakdown
          </h3>
        </div>
        <div className="erp-card-body">
          <div className="metrics-grid">
            <div className="metric-item">
              <div className="metric-icon approved">
                <FaCheckCircle />
              </div>
              <div className="metric-content">
                <div className="metric-label">Approval Rate</div>
                <div className="metric-value">{approvalRate}%</div>
                <div className="metric-description">
                  {data.approved || 0} out of {totalApplications}{" "}
                  applications approved
                </div>
              </div>
            </div>

            <div className="metric-item">
              <div className="metric-icon pending">
                <FaHourglassHalf />
              </div>
              <div className="metric-content">
                <div className="metric-label">Pending Rate</div>
                <div className="metric-value">{pendingRate}%</div>
                <div className="metric-description">
                  {data.pending || 0} applications awaiting review
                </div>
              </div>
            </div>

            <div className="metric-item">
              <div className="metric-icon rejected">
                <FaTimesCircle />
              </div>
              <div className="metric-content">
                <div className="metric-label">Rejected Rate</div>
                <div className="metric-value">{rejectedRate}%</div>
                <div className="metric-description">
                  {data.rejected || 0} applications not approved
                </div>
              </div>
            </div>

            <div className="metric-item">
              <div className="metric-icon total">
                <FaUsers />
              </div>
              <div className="metric-content">
                <div className="metric-label">Total Applications</div>
                <div className="metric-value">
                  {totalApplications.toLocaleString()}
                </div>
                <div className="metric-description">
                  Approved + Pending + Rejected
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* VISUAL SUMMARY SECTION */}
      <div className="erp-card animate-fade-in">
        <div className="erp-card-header">
          <h3>
            <FaGraduationCap className="erp-card-icon" />
            Admission Status Overview
          </h3>
        </div>
        <div className="erp-card-body">
          <div className="status-overview">
            <div className="status-item approved">
              <div className="status-icon">
                <FaCheckCircle />
              </div>
              <div className="status-content">
                <div className="status-count">{data.approved || 0}</div>
                <div className="status-label">Approved</div>
              </div>
              <div
                className="status-bar"
                style={{ width: `${approvalRate}%` }}
              ></div>
            </div>

            <div className="status-item pending">
              <div className="status-icon">
                <FaHourglassHalf />
              </div>
              <div className="status-content">
                <div className="status-count">{data.pending || 0}</div>
                <div className="status-label">Pending</div>
              </div>
              <div
                className="status-bar"
                style={{ width: `${pendingRate}%` }}
              ></div>
            </div>

            <div className="status-item rejected">
              <div className="status-icon">
                <FaTimesCircle />
              </div>
              <div className="status-content">
                <div className="status-count">{data.rejected || 0}</div>
                <div className="status-label">Rejected</div>
              </div>
              <div
                className="status-bar"
                style={{ width: `${rejectedRate}%` }}
              ></div>
            </div>

            <div className="status-item total">
              <div className="status-icon">
                <FaUsers />
              </div>
              <div className="status-content">
                <div className="status-count">{totalApplications}</div>
                <div className="status-label">Total Applications</div>
              </div>
              <div className="status-bar total-bar"></div>
            </div>
          </div>

          <div className="overview-footer">
            <div className="overview-note">
              <FaInfoCircle className="note-icon" />
              <span>Visual representation of current admission status</span>
            </div>
            <div className="overview-legend">
              <span className="legend-item approved">
                <span className="legend-color approved"></span>
                Approved
              </span>
              <span className="legend-item pending">
                <span className="legend-color pending"></span>
                Pending
              </span>
              <span className="legend-item rejected">
                <span className="legend-color rejected"></span>
                Rejected
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* COURSE-WISE ADMISSIONS CHART */}
      <div className="erp-card animate-fade-in">
        <div className="erp-card-header course-chart-header">
          <h3>
            <FaChartBar className="erp-card-icon" />
            Course-Wise Admissions
          </h3>
          <span className="course-total-pill">
            {courseWiseTotal.toLocaleString()} Approved &amp; Enrolled
          </span>
        </div>
        <div className="erp-card-body">
          {courseWise.length > 0 ? (
            <div className="course-chart-wrap" aria-label="Course-wise admissions chart">
              <ResponsiveContainer
                width="100%"
                height={Math.max(240, Math.min(440, courseWise.length * 46))}
              >
                <BarChart
                  data={courseWise}
                  layout="vertical"
                  margin={{ top: 8, right: 32, left: 8, bottom: 8 }}
                >
                  <CartesianGrid stroke="#e2e8f0" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} />
                  <YAxis
                    type="category"
                    dataKey="courseName"
                    width={170}
                    tick={{ fill: "#1e293b", fontSize: 12 }}
                    tickFormatter={(value) =>
                      value && value.length > 24 ? `${value.slice(0, 23)}…` : value
                    }
                  />
                  <Tooltip
                    formatter={(value) => [
                      Number(value).toLocaleString(),
                      "Admitted & Enrolled Students",
                    ]}
                  />
                  <Bar
                    dataKey="totalStudents"
                    name="Students"
                    radius={[0, 6, 6, 0]}
                    maxBarSize={26}
                  >
                    {courseWise.map((entry, idx) => (
                      <Cell
                        key={entry.courseId || entry.courseName || idx}
                        fill={COURSE_BAR_COLORS[idx % COURSE_BAR_COLORS.length]}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="course-empty-state">
              No approved or enrolled students found by course.
            </div>
          )}
          <div className="overview-footer">
            <div className="overview-note">
              <FaInfoCircle className="note-icon" />
              <span>
                Includes Approved, Enrolled, Seat Confirmed, and Offer Made students per course
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* FOOTER NOTE */}
      <div className="footer-note animate-fade-in">
        <FaInfoCircle className="note-icon" />
          <span>
            This report shows real-time admission status for your college. Data is
            automatically updated. Last refreshed: {lastRefresh ? lastRefresh.toLocaleString() : "Never"}
          </span>
          <button
            className="refresh-btn"
            onClick={handleRefresh}
            title="Refresh data"
          >
            <FaSyncAlt className="refresh-icon spin" />
          </button>
      </div>

      {/* STYLES */}
      <style>{`
        /* ================= DESIGN SYSTEM - SIDEBAR THEME MATCH ================= */
        :root {
          --primary-dark: #0c2d3a;
          --primary: #0f3a4a;
          --primary-light: #1a4b6d;
          --accent: #3db5e6;
          --accent-light: #4fc3f7;
          --success: #28a745;
          --warning: #ffc107;
          --danger: #dc3545;
          --info: #17a2b8;
          --text-primary: #212529;
          --text-secondary: #6c757d;
          --bg-light: #f8f9fa;
          --border-light: #e9ecef;
          --shadow-sm: 0 0.125rem 0.25rem rgba(0, 0, 0, 0.075);
          --shadow-md: 0 0.5rem 1rem rgba(0, 0, 0, 0.15);
          --shadow-lg: 0 1rem 3rem rgba(0, 0, 0, 0.175);
          --radius-sm: 0.375rem;
          --radius-md: 0.5rem;
          --radius-lg: 0.75rem;
          /* Sidebar Font Theme */
          --font-family-base: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', 'Helvetica Neue', Arial, sans-serif;
          --font-size-xs: 0.75rem;
          --font-size-sm: 0.875rem;
          --font-size-base: 1rem;
          --font-size-lg: 1.125rem;
          --font-size-xl: 1.25rem;
          --font-size-2xl: 1.5rem;
          --font-weight-normal: 400;
          --font-weight-medium: 500;
          --font-weight-semibold: 600;
          --font-weight-bold: 700;
          --line-height-base: 1.5;
        }

        /* ================= CONTAINER ================= */
.erp-container {
  padding: 1.5rem;
  background:
    radial-gradient(
      circle at 90% 0%,
      rgba(61, 181, 230, 0.06),
      transparent 28%
    ),
    #f5f7fa;
  min-height: 100vh;
  font-family: var(--font-family-base);
  font-size: var(--font-size-base);
  line-height: var(--line-height-base);
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}
        /* ================= HEADER - ENTERPRISE LAYOUT ================= */
        .erp-page-header {
  background: #0E3746;
  border-radius: 15px;
  padding: 1.5rem 1.75rem;
  margin-bottom: 1.25rem;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
  box-shadow: 0 8px 24px rgba(15, 69, 83, 0.18);
  color: white;
        }

        .erp-header-content {
  display: flex;
  align-items: center;
  gap: 1.25rem;
  min-width: 0;
        }

        .header-icon-wrapper {
  width: 52px;
  height: 52px;
  min-width: 52px;
  background: rgba(255, 255, 255, 0.12);
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.7rem;
        }

        .dashboard-title {
            margin: 0;
            font-size: 1.625rem;
            font-weight: 700;
            letter-spacing: -0.02em;
            line-height: 1.25;
        }

        .dashboard-subtitle {
          margin: 0;
          opacity: 0.8;
          font-size: 0.9rem;
          font-weight: 400;
          line-height: 1.5;
        }

        .header-actions {
          display: flex;
          align-items: center;
          gap: 1rem;
        }

        .export-actions-group {
          display: flex;
          align-items: center;
          gap: 0.5rem;
        }

        /* ================= EXPORT BUTTONS - ENHANCED UI ================= */
        .export-buttons {
          display: flex;
          gap: 0.5rem;
          flex-wrap: wrap;
        }

        .btn-export {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 0.5rem;
          padding: 0.625rem 1.125rem;
          border: 2px solid rgba(255, 255, 255, 0.4);
          border-radius: var(--radius-md);
          cursor: pointer;
          font-weight: var(--font-weight-semibold);
          font-size: var(--font-size-sm);
          transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
          background: rgba(255, 255, 255, 0.15);
          color: white;
          backdrop-filter: blur(10px);
          min-width: 100px;
          position: relative;
          overflow: hidden;
          font-family: var(--font-family-base);
        }

        .btn-export::before {
          content: "";
          position: absolute;
          top: 0;
          left: -100%;
          width: 100%;
          height: 100%;
          background: linear-gradient(
            90deg,
            transparent,
            rgba(255, 255, 255, 0.2),
            transparent
          );
          transition: left 0.5s;
        }

        .btn-export:hover::before {
          left: 100%;
        }

        .btn-export:hover:not(:disabled) {
          transform: translateY(-2px);
          box-shadow: 0 6px 20px rgba(0, 0, 0, 0.3);
        }

        .btn-export-pdf:hover:not(:disabled) {
          background: rgba(220, 53, 69, 0.9);
          border-color: rgba(255, 255, 255, 0.8);
          box-shadow: 0 6px 20px rgba(220, 53, 69, 0.4);
        }

        .btn-export-excel:hover:not(:disabled) {
          background: rgba(40, 167, 69, 0.9);
          border-color: rgba(255, 255, 255, 0.8);
          box-shadow: 0 6px 20px rgba(40, 167, 69, 0.4);
        }

        .btn-export:disabled {
          opacity: 0.5;
          cursor: not-allowed;
          transform: none;
        }

        .btn-export.exporting {
          background: rgba(255, 255, 255, 0.3);
        }

        .btn-export svg {
          font-size: 1rem;
          flex-shrink: 0;
        }

        .btn-export span {
          white-space: nowrap;
        }

        .spin-icon {
          animation: spin 1s linear infinite;
        }

        .btn-refresh {
          padding: 0.75rem 1.5rem;
          border-radius: var(--radius-lg);
          font-weight: var(--font-weight-semibold);
          display: flex;
          align-items: center;
          gap: 0.5rem;
          cursor: pointer;
          border: 1px solid rgba(255, 255, 255, 0.3);
          background: rgba(255, 255, 255, 0.15);
          color: white;
          transition: all var(--transition-base);
          font-size: var(--font-size-sm);
          font-family: var(--font-family-base);
        }

        .btn-refresh:hover {
          background: rgba(61, 181, 230, 0.25);
          border-color: var(--accent);
          transform: translateY(-2px);
          box-shadow: 0 6px 16px rgba(61, 181, 230, 0.3);
        }

        .spin-icon {
          animation: spin 1s linear infinite;
        }

        @keyframes spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }

        /* INFO BANNER */
.info-banner {
  background: #f0f9f2;
  border: 1px solid #d7ecd9;
  border-left: 4px solid #4caf50;
  border-radius: 12px;
  padding: 0.9rem 1.25rem;
  display: flex;
  align-items: center;
  gap: 0.9rem;
  margin-bottom: 1.5rem;
  box-shadow: 0 4px 14px rgba(76, 175, 80, 0.08);
}

        .info-icon {
          width: 40px;
          height: 40px;
          border-radius: 50%;
          background: rgba(76, 175, 80, 0.15);
          display: flex;
          align-items: center;
          justify-content: center;
          color: #4caf50;
          flex-shrink: 0;
        }

        .info-content {
          flex: 1;
          font-size: 0.95rem;
          color: #1b5e20;
          line-height: 1.5;
        }

        .info-content strong {
          font-weight: 600;
        }

        /* STATS GRID */
.stats-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 1.25rem;
  margin-bottom: 1.5rem;
  width: 100%;
}

 .stat-card {
  background: white;
  border-radius: 16px;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.08);
  overflow: hidden;
  transition: all 0.25s ease;
  display: flex;
  flex-direction: column;
  animation: fadeIn 0.5s ease forwards;

  /* remove these */
  /* height: 88%; */
  /* width: 90%; */

  width: 100%;
  min-height: 245px;
  box-sizing: border-box;
}

.stat-card:hover {
  transform: translateY(-3px);
  box-shadow: 0 12px 30px rgba(15, 58, 74, 0.12);
}

        .stat-card:nth-child(1) {
          animation-delay: 0.1s;
        }
        .stat-card:nth-child(2) {
          animation-delay: 0.2s;
        }
        .stat-card:nth-child(3) {
          animation-delay: 0.3s;
        }
        .stat-card:nth-child(4) {
          animation-delay: 0.4s;
        }

.stat-card-header {
  padding: 1.25rem 1.35rem;
  display: flex;
  align-items: center;
  gap: 0.9rem;
  border-bottom: 1px solid #eef1f4;
}

.stat-icon-wrapper {
  width: 50px;
  height: 50px;
  border-radius: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  font-size: 1.4rem;
}

        .stat-icon-wrapper.total {
          background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
        }
        .stat-icon-wrapper.approved {
          background: linear-gradient(135deg, #4caf50 0%, #43a047 100%);
        }
        .stat-icon-wrapper.pending {
          background: linear-gradient(135deg, #ff9800 0%, #f57c00 100%);
        }
        .stat-icon-wrapper.rejected {
          background: linear-gradient(135deg, #dc3545 0%, #c82333 100%);
        }

        .stat-icon {
          color: white;
          font-size: 1.4rem;
        }

.stat-title {
  font-weight: 650;
  color: #183b4a;
  font-size: 1rem;
  line-height: 1.3;
}

.stat-card-body {
  padding: 1.35rem;
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: center;
}

.stat-value {
  font-size: 2.5rem;
  font-weight: 800;
  color: #1a4b6d;
  line-height: 1;
  margin-bottom: 0.6rem;
}
  .stat-card {
  position: relative;
}

.stat-card::before {
  content: "";
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 4px;
  background: #1a4b6d;
}

.stat-card:nth-child(2)::before {
  background: #4caf50;
}

.stat-card:nth-child(3)::before {
  background: #ff9800;
}

.stat-card:nth-child(4)::before {
  background: #dc3545;
}
        .stat-value.approved {
          color: #4caf50;
        }
        .stat-value.pending {
          color: #ff9800;
        }
        .stat-value.rejected {
          color: #dc3545;
        }

        .stat-trend {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          font-size: 0.9rem;
          font-weight: 500;
        }

        .stat-trend.positive {
          color: #4caf50;
        }
        .stat-trend.warning {
          color: #ff9800;
        }
        .stat-trend.negative {
          color: #dc3545;
        }
        .stat-trend.neutral {
          color: #6c757d;
        }

        .trend-icon {
          font-size: 0.95rem;
        }

        /* DETAILED METRICS */
        .erp-card {
          background: white;
          border-radius: 16px;
          box-shadow: 0 4px 20px rgba(0, 0, 0, 0.08);
          margin-bottom: 1.5rem;
          overflow: hidden;
          animation: fadeIn 0.6s ease;
        }

        .erp-card-header {
          padding: 1.5rem 1.75rem;
          background: linear-gradient(135deg, #f8f9fa 0%, #e9ecef 100%);
          border-bottom: 1px solid #e9ecef;
        }

        .erp-card-header h3 {
          margin: 0;
          font-size: 1.35rem;
          font-weight: 700;
          color: #1a4b6d;
          display: flex;
          align-items: center;
          gap: 0.75rem;
        }

        .erp-card-icon {
          color: #1a4b6d;
          font-size: 1.25rem;
        }

        .erp-card-body {
          padding: 1.5rem;
        }

.metrics-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 1rem;
}
        
.metric-item {
  display: flex;
  align-items: center;
  gap: 1rem;
  padding: 1.15rem;
  background: #f8fafb;
  border: 1px solid #edf1f3;
  border-radius: 12px;
  transition: all 0.25s ease;
}

        .metric-item:hover {
          background: #f0f5ff;
          transform: translateX(5px);
        }

        .metric-icon {
          width: 44px;
          height: 44px;
          border-radius: 12px;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 1.3rem;
          flex-shrink: 0;
        }

        .metric-icon.approved {
          background: rgba(76, 175, 80, 0.15);
          color: #4caf50;
        }
        .metric-icon.pending {
          background: rgba(255, 152, 0, 0.15);
          color: #ff9800;
        }
        .metric-icon.rejected {
          background: rgba(220, 53, 69, 0.15);
          color: #dc3545;
        }
        .metric-icon.total {
          background: rgba(102, 126, 234, 0.15);
          color: #667eea;
        }

        .metric-content {
          flex: 1;
        }

        .metric-label {
          font-size: 0.9rem;
          color: #6c757d;
          margin-bottom: 0.25rem;
          font-weight: 500;
        }

        .metric-value {
          font-size: 1.5rem;
          font-weight: 700;
          color: #1a4b6d;
          margin-bottom: 0.25rem;
        }

        .metric-description {
          font-size: 0.85rem;
          color: #6c757d;
          line-height: 1.4;
        }

        /* STATUS OVERVIEW */
        .status-overview {
          display: flex;
          flex-direction: column;
          gap: 1.25rem;
          margin-bottom: 1.5rem;
        }

        .status-item {
          display: flex;
          align-items: center;
          gap: 1rem;
          padding: 1rem;
          border-radius: 12px;
          background: #f8f9fa;
          position: relative;
          overflow: hidden;
        }

        .status-item::before {
          content: "";
          position: absolute;
          top: 0;
          left: 0;
          width: 4px;
          height: 100%;
          background: var(--status-color);
        }

        .status-item.approved::before {
          --status-color: #4caf50;
        }
        .status-item.pending::before {
          --status-color: #ff9800;
        }
        .status-item.rejected::before {
          --status-color: #dc3545;
        }
        .status-item.total::before {
          --status-color: #667eea;
        }

        .status-icon {
          width: 40px;
          height: 40px;
          border-radius: 10px;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 1.25rem;
          flex-shrink: 0;
        }

        .status-item.approved .status-icon {
          background: rgba(76, 175, 80, 0.15);
          color: #4caf50;
        }
        .status-item.pending .status-icon {
          background: rgba(255, 152, 0, 0.15);
          color: #ff9800;
        }
        .status-item.rejected .status-icon {
          background: rgba(220, 53, 69, 0.15);
          color: #dc3545;
        }
        .status-item.total .status-icon {
          background: rgba(102, 126, 234, 0.15);
          color: #667eea;
        }

        .status-content {
          flex: 1;
        }

        .status-count {
          font-size: 1.75rem;
          font-weight: 700;
          color: #1a4b6d;
        }

        .status-label {
          font-size: 0.9rem;
          color: #6c757d;
          font-weight: 500;
        }

        .status-bar {
          position: absolute;
          bottom: 0;
          left: 0;
          height: 4px;
          background: var(--bar-color);
          border-radius: 0 4px 4px 0;
          transition: width 0.5s ease;
        }

        .status-item.approved .status-bar {
          --bar-color: #4caf50;
        }
        .status-item.pending .status-bar {
          --bar-color: #ff9800;
        }
        .status-item.rejected .status-bar {
          --bar-color: #dc3545;
        }
        .status-item.total .status-bar {
          --bar-color: #667eea;
          width: 100% !important;
        }

        .total-bar {
          width: 100% !important;
        }

        .overview-footer {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding-top: 1rem;
          border-top: 1px solid #f0f2f5;
          margin-top: 1rem;
        }

        .overview-note {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          font-size: 0.875rem;
          color: #6c757d;
        }

        .note-icon {
          font-size: 1rem;
          color: #1a4b6d;
        }

        .overview-legend {
          display: flex;
          gap: 1.5rem;
        }

        .legend-item {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          font-size: 0.85rem;
          color: #6c757d;
        }

        .legend-color {
          width: 12px;
          height: 12px;
          border-radius: 4px;
        }

        .legend-color.approved {
          background: #4caf50;
        }
        .legend-color.pending {
          background: #ff9800;
        }
        .legend-color.rejected {
          background: #dc3545;
        }

        /* FOOTER NOTE */
        .footer-note {
          background: #e3f2fd;
          border-radius: 12px;
          padding: 1rem 1.5rem;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 1rem;
          margin-top: 1rem;
          border-left: 4px solid #2196f3;
          font-size: 0.9rem;
          color: #0d47a1;
        }

        .note-icon {
          font-size: 1.25rem;
          flex-shrink: 0;
        }

        .refresh-btn {
          background: rgba(33, 150, 243, 0.15);
          border: none;
          width: 36px;
          height: 36px;
          border-radius: 8px;
          display: flex;
          align-items: center;
          justify-content: center;
          color: #2196f3;
          cursor: pointer;
          transition: all 0.3s ease;
          flex-shrink: 0;
        }

        .refresh-btn:hover {
          background: rgba(33, 150, 243, 0.25);
          transform: rotate(90deg);
        }

        .refresh-icon {
          font-size: 1.1rem;
        }

        /* SKELETON LOADING */
        .skeleton-container {
          padding: 1.5rem;
        }

        .skeleton-stats-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
          gap: 1.5rem;
          margin-bottom: 1.5rem;
        }

        .skeleton-stat-card {
          background: #f8f9fa;
          border-radius: 16px;
          padding: 1.5rem;
          display: flex;
          align-items: center;
          gap: 1.25rem;
        }

        .skeleton-stat-icon {
          width: 48px;
          height: 48px;
          border-radius: 14px;
          background: #e9ecef;
        }

        .skeleton-stat-content {
          flex: 1;
        }

        .skeleton-stat-label {
          height: 16px;
          background: #e9ecef;
          border-radius: 4px;
          width: 60%;
          margin-bottom: 0.5rem;
        }

        .skeleton-stat-value {
          height: 32px;
          background: #e9ecef;
          border-radius: 4px;
          width: 40%;
        }

        /* ERROR CONTAINER */
        .erp-error-container {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          min-height: 60vh;
          text-align: center;
          padding: 2rem;
          background: white;
          border-radius: 16px;
          box-shadow: 0 4px 20px rgba(0, 0, 0, 0.08);
          margin: 2rem;
        }

        .erp-error-icon {
          width: 80px;
          height: 80px;
          border-radius: 50%;
          background: rgba(244, 67, 54, 0.1);
          display: flex;
          align-items: center;
          justify-content: center;
          margin-bottom: 1.5rem;
          color: #f44336;
          font-size: 3rem;
        }

        .erp-error-container h3 {
          font-size: 1.8rem;
          color: #1a4b6d;
          margin-bottom: 1rem;
        }

        .erp-error-container p {
          color: #666;
          font-size: 1.1rem;
          max-width: 600px;
          margin-bottom: 1.5rem;
          line-height: 1.6;
        }

        .error-actions {
          display: flex;
          gap: 1rem;
          margin-top: 1rem;
        }

        /* LOADING CONTAINER */
        .erp-loading-container {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          min-height: 60vh;
          gap: 2rem;
          position: relative;
        }

        .erp-loading-spinner {
          position: relative;
          width: 80px;
          height: 80px;
        }

        .spinner-ring {
          position: absolute;
          width: 100%;
          height: 100%;
          border-radius: 50%;
          border: 4px solid transparent;
          border-top-color: #1a4b6d;
          animation: spin 1s linear infinite;
        }

        .spinner-ring:nth-child(2) {
          border-top-color: #0f3a4a;
          animation-delay: 0.1s;
        }

        .spinner-ring:nth-child(3) {
          border-top-color: rgba(26, 75, 109, 0.5);
          animation-delay: 0.2s;
        }

        .erp-loading-text {
          font-size: 1.35rem;
          font-weight: 600;
          color: #1a4b6d;
        }

        .loading-progress {
          width: 250px;
          height: 8px;
          background: #e9ecef;
          border-radius: 4px;
          overflow: hidden;
          margin-top: -1rem;
        }

        .progress-bar {
          height: 100%;
          background: linear-gradient(90deg, #1a4b6d 0%, #0f3a4a 100%);
          width: 35%;
          animation: progressPulse 1.8s ease-in-out infinite;
        }

        /* ANIMATIONS */
        @keyframes fadeIn {
          from {
            opacity: 0;
            transform: translateY(20px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        @keyframes slideDown {
          from {
            opacity: 0;
            transform: translateY(-30px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        @keyframes spin {
          from {
            transform: rotate(0deg);
          }
          to {
            transform: rotate(360deg);
          }
        }

        @keyframes pulse {
          0%,
          100% {
            transform: scale(1);
          }
          50% {
            transform: scale(1.05);
          }
        }

        @keyframes shake {
          0%,
          100% {
            transform: translateX(0);
          }
          25% {
            transform: translateX(-5px);
          }
          75% {
            transform: translateX(5px);
          }
        }

        @keyframes blink {
          0%,
          100% {
            opacity: 1;
          }
          50% {
            opacity: 0.3;
          }
        }

        @keyframes blink-pulse {
          0%,
          100% {
            opacity: 1;
            box-shadow: 0 0 0 0 rgba(26, 75, 109, 0.5);
          }
          50% {
            opacity: 0.7;
            box-shadow: 0 0 15px 5px rgba(26, 75, 109, 0.7);
          }
        }

        @keyframes progressPulse {
          0%,
          100% {
            width: 35%;
          }
          50% {
            width: 65%;
          }
        }

        .blink {
          animation: blink 1.5s infinite;
        }

        .blink-pulse {
          animation: blink-pulse 2s ease-in-out infinite;
        }

        .pulse {
          animation: pulse 1.5s ease-in-out infinite;
        }

        .shake {
          animation: shake 0.5s ease-in-out;
        }

        .spin {
          animation: spin 1s linear infinite;
        }

        .animate-fade-in {
          animation: fadeIn 0.6s ease;
        }

/* ================= RESPONSIVE DESIGN ================= */

/* =========================================================
   TABLET VIEW
   769px - 1024px
   ========================================================= */

@media (min-width: 769px) and (max-width: 1024px) {

  .erp-container {
    padding: 1.25rem;
  }


  /* ================= PAGE HEADER ================= */

  .erp-page-header {
    padding: 1.4rem;
    gap: 1.25rem;
    margin-bottom: 1.25rem;
  }

  .erp-header-content {
    gap: 1rem;
    min-width: 0;
  }

  .header-icon-wrapper {
    width: 56px;
    height: 56px;
    min-width: 56px;
    font-size: 1.7rem;
  }

  .dashboard-title {
    font-size: 1.65rem;
    line-height: 1.25;
  }

  .dashboard-subtitle {
    font-size: 0.9rem;
    line-height: 1.45;
  }


  /* ================= EXPORT BUTTONS ================= */

  .header-actions {
    width: auto;
    flex-shrink: 0;
  }

  .export-actions-group {
    width: auto;
  }

  .export-buttons {
    display: flex;
    flex-direction: row;
    flex-wrap: nowrap;
    gap: 0.5rem;
  }

  .btn-export {
    min-width: 90px;
    padding: 0.6rem 0.85rem;
    font-size: 0.82rem;
  }


  /* ================= INFO BANNER ================= */

  .info-banner {
    padding: 0.9rem 1.15rem;
    gap: 0.85rem;
    margin-bottom: 1.25rem;
  }

  .info-icon {
    width: 38px;
    height: 38px;
    min-width: 38px;
  }

  .info-content {
    font-size: 0.88rem;
    line-height: 1.45;
  }


  /* =========================================================
     STATISTICS
     ========================================================= */

  .stats-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: 1rem;
    margin-bottom: 1.25rem;
  }

  .stat-card {
    width: 100%;
    height: auto;
    min-height: 125px;

    display: grid !important;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;

    border-radius: 15px;
    overflow: hidden;
  }


  /* Left side */
  .stat-card-header {
    padding: 1rem;
    border-bottom: none !important;

    display: flex;
    align-items: center;

    gap: 0.75rem;
    min-width: 0;
  }

  .stat-icon-wrapper {
    width: 50px;
    height: 50px;
    min-width: 50px;

    border-radius: 12px;
    font-size: 1.35rem;
  }

  .stat-title {
    font-size: 0.92rem;
    line-height: 1.25;

    min-width: 0;
    overflow-wrap: normal;
    word-break: normal;
  }


  /* Right side */
  .stat-card-body {
    padding: 1rem;

    display: flex;
    flex-direction: column;
    align-items: flex-end;
    justify-content: center;

    min-width: 110px;
    text-align: right;

    border-top: none !important;
  }

  .stat-value {
    font-size: 1.9rem;
    line-height: 1;
    margin-bottom: 0.4rem;
  }

  .stat-trend {
    display: flex;
    align-items: center;
    justify-content: flex-end;

    gap: 0.3rem;

    font-size: 0.72rem;
    line-height: 1.2;

    white-space: nowrap;
  }

  .trend-icon {
    font-size: 0.75rem;
  }


  /* ================= ERP CARDS ================= */

  .erp-card {
    margin-bottom: 1.25rem;
    border-radius: 15px;
  }

  .erp-card-header {
    padding: 1.2rem 1.35rem;
  }

  .erp-card-body {
    padding: 1.25rem;
  }

  .erp-card-header h3 {
    font-size: 1.2rem;
  }


  /* ================= METRICS ================= */

  .metrics-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: 1rem;
  }

  .metric-item {
    padding: 1rem;
  }


  /* ================= STATUS ================= */

  .status-overview {
    gap: 0.9rem;
  }

  .overview-footer {
    gap: 1rem;
  }
}


/* =========================================================
   MOBILE VIEW
   0px - 768px
   ========================================================= */

@media (max-width: 768px) {

  .erp-container {
    padding: 0.75rem;
  }


  /* ================= PAGE HEADER ================= */

  .erp-page-header {
    padding: 1rem;
    border-radius: 14px;
    margin-bottom: 1rem;

    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 0.9rem;
  }

  .erp-header-content {
    display: flex;
    flex-direction: row;
    align-items: center;

    gap: 0.75rem;
    width: 100%;
  }

  .header-icon-wrapper {
    width: 48px;
    height: 48px;
    min-width: 48px;

    font-size: 1.35rem;
    border-radius: 10px;
    flex-shrink: 0;
  }

  .header-text {
    min-width: 0;
    flex: 1;
  }

  .dashboard-title {
    font-size: 1.25rem;
    line-height: 1.25;
    margin: 0;
  }

  .dashboard-subtitle {
    font-size: 0.78rem;
    line-height: 1.4;
    margin-top: 0.3rem;
  }


  /* ================= EXPORT BUTTONS ================= */

  .header-actions {
    width: 100%;
  }

  .export-actions-group {
    width: 100%;
  }

  .export-buttons {
    width: 100%;

    display: flex;
    flex-direction: row;
    gap: 0.6rem;
  }

  .btn-export {
    flex: 1;
    min-width: 0;

    padding: 0.65rem 0.7rem;
    min-height: 42px;

    font-size: 0.8rem;
  }


  /* ================= INFO BANNER ================= */

  .info-banner {
    padding: 0.85rem 0.9rem;
    gap: 0.7rem;
    margin-bottom: 1rem;

    display: flex;
    flex-direction: row;
    align-items: center;

    text-align: left;

    border-radius: 11px;
  }

  .info-icon {
    width: 36px;
    height: 36px;
    min-width: 36px;
  }

  .info-content {
    font-size: 0.8rem;
    line-height: 1.45;
  }


  /* =========================================================
     STATISTICS BLOCK
     ========================================================= */

  .stats-grid {
    display: grid;

    grid-template-columns: 1fr;

    gap: 0.8rem;

    margin-bottom: 1rem;
  }


  /* ================= STAT CARD ================= */

  .stat-card {
    width: 100% !important;
    height: auto !important;

    min-height: 118px;

    display: grid !important;

    grid-template-columns: minmax(0, 1fr) auto;

    align-items: center;

    border-radius: 14px;

    overflow: hidden;

    box-sizing: border-box;

    box-shadow:
      0 3px 12px rgba(20, 27, 41, 0.07);
  }


  /* ================= CARD LEFT ================= */

  .stat-card-header {
    width: auto !important;

    padding: 0.9rem 0.95rem !important;

    display: flex !important;

    flex-direction: row !important;

    align-items: center !important;

    gap: 0.7rem;

    min-width: 0;

    border-bottom: none !important;

    box-sizing: border-box;
  }


  /* Icon */

  .stat-icon-wrapper {
    width: 46px !important;
    height: 46px !important;

    min-width: 46px !important;

    border-radius: 12px;

    font-size: 1.25rem;

    flex-shrink: 0;
  }


  /* Title */

  .stat-title {
    font-size: 0.9rem;

    line-height: 1.25;

    font-weight: 600;

    min-width: 0;

    overflow-wrap: anywhere;
  }


  /* ================= CARD RIGHT ================= */

  .stat-card-body {
    width: auto !important;

    padding: 0.9rem 0.95rem !important;

    display: flex !important;

    flex-direction: column !important;

    align-items: flex-end !important;

    justify-content: center !important;

    text-align: right;

    min-width: 105px;

    border-top: none !important;

    box-sizing: border-box;
  }


  /* Number */

  .stat-value {
    font-size: 1.85rem;

    line-height: 1;

    font-weight: 700;

    margin: 0 0 0.35rem 0;
  }


  /* Rate */

  .stat-trend {
    display: flex;

    align-items: center;

    justify-content: flex-end;

    gap: 0.3rem;

    font-size: 0.7rem;

    line-height: 1.2;

    white-space: nowrap;
  }

  .trend-icon {
    font-size: 0.72rem;
  }


  /* =========================================================
     DETAILED METRICS
     ========================================================= */

  .erp-card {
    border-radius: 14px;
    margin-bottom: 1rem;
  }

  .erp-card-header {
    padding: 1rem;
  }

  .erp-card-header h3 {
    font-size: 1.05rem;
    line-height: 1.3;

    gap: 0.6rem;
  }

  .erp-card-icon {
    font-size: 1rem;
  }

  .erp-card-body {
    padding: 1rem;
  }


  /* ================= METRICS ================= */

  .metrics-grid {
    grid-template-columns: 1fr;
    gap: 0.7rem;
  }

  .metric-item {
    padding: 0.9rem;
    gap: 0.75rem;

    border-radius: 10px;
  }

  .metric-icon {
    width: 40px;
    height: 40px;

    min-width: 40px;

    font-size: 1.1rem;
  }

  .metric-label {
    font-size: 0.78rem;
  }

  .metric-value {
    font-size: 1.3rem;
  }

  .metric-description {
    font-size: 0.76rem;
    line-height: 1.35;
  }


  /* =========================================================
     STATUS OVERVIEW
     ========================================================= */

  .status-overview {
    gap: 0.65rem;
    margin-bottom: 1rem;
  }

  .status-item {
    gap: 0.75rem;
    padding: 0.8rem;
  }

  .status-icon {
    width: 38px;
    height: 38px;

    min-width: 38px;

    font-size: 1.1rem;
  }

  .status-count {
    font-size: 1.45rem;
  }

  .status-label {
    font-size: 0.78rem;
  }


  /* ================= OVERVIEW FOOTER ================= */

  .overview-footer {
    flex-direction: column;
    align-items: flex-start;

    gap: 0.7rem;
  }

  .overview-note {
    font-size: 0.78rem;
  }

  .overview-legend {
    width: 100%;

    justify-content: flex-start;

    flex-wrap: wrap;

    gap: 0.8rem;
  }

  .legend-item {
    font-size: 0.76rem;
  }


  /* ================= FOOTER NOTE ================= */

  .footer-note {
    padding: 0.8rem 0.9rem;

    flex-direction: row;
    align-items: center;

    gap: 0.65rem;

    font-size: 0.78rem;

    text-align: left;
  }

  .refresh-btn {
    width: 34px;
    height: 34px;

    min-width: 34px;
  }
}


/* =========================================================
   SMALL MOBILE
   0px - 480px
   ========================================================= */

@media (max-width: 480px) {

  .erp-container {
    padding: 0.6rem;
  }


  /* ================= HEADER ================= */

  .erp-page-header {
    padding: 0.85rem;
    border-radius: 12px;
  }

  .erp-header-content {
    gap: 0.65rem;
  }

  .header-icon-wrapper {
    width: 42px;
    height: 42px;

    min-width: 42px;

    font-size: 1.15rem;
  }

  .dashboard-title {
    font-size: 1.12rem;
  }

  .dashboard-subtitle {
    font-size: 0.72rem;
  }


  /* ================= EXPORT ================= */

  .export-buttons {
    gap: 0.5rem;
  }

  .btn-export {
    padding: 0.6rem 0.5rem;

    font-size: 0.76rem;

    min-height: 40px;
  }


  /* ================= INFO ================= */

  .info-banner {
    padding: 0.75rem;
  }

  .info-icon {
    width: 32px;
    height: 32px;

    min-width: 32px;
  }

  .info-content {
    font-size: 0.74rem;
  }


  /* =====================================================
     STAT CARDS
     ===================================================== */

  .stats-grid {
    gap: 0.7rem;
  }

  .stat-card {
    min-height: 105px;

    grid-template-columns: minmax(0, 1fr) auto;
  }


  /* Left */

  .stat-card-header {
    padding: 0.75rem !important;

    gap: 0.6rem;
  }

  .stat-icon-wrapper {
    width: 40px !important;
    height: 40px !important;

    min-width: 40px !important;

    border-radius: 10px;

    font-size: 1.05rem;
  }

  .stat-title {
    font-size: 0.8rem;
    line-height: 1.2;
  }


  /* Right */

  .stat-card-body {
    padding: 0.75rem !important;

    min-width: 94px;
  }

  .stat-value {
    font-size: 1.55rem;
  }

  .stat-trend {
    font-size: 0.65rem;

    gap: 0.25rem;
  }

  .trend-icon {
    font-size: 0.68rem;
  }


  /* ================= ERP CARDS ================= */

  .erp-card-header {
    padding: 0.85rem;
  }

  .erp-card-body {
    padding: 0.85rem;
  }

  .erp-card-header h3 {
    font-size: 0.95rem;
  }


  /* ================= METRICS ================= */

  .metric-item {
    padding: 0.8rem;
  }

  .metric-icon {
    width: 36px;
    height: 36px;

    min-width: 36px;

    font-size: 1rem;
  }

  .metric-value {
    font-size: 1.2rem;
  }

  .metric-description {
    font-size: 0.72rem;
  }


  /* ================= STATUS ================= */

  .status-item {
    padding: 0.7rem;
  }

  .status-icon {
    width: 34px;
    height: 34px;

    min-width: 34px;
  }

  .status-count {
    font-size: 1.3rem;
  }

  .status-label {
    font-size: 0.72rem;
  }


  /* ================= FOOTER ================= */

  .footer-note {
    font-size: 0.72rem;
    padding: 0.7rem;
  }
}

@media (min-width: 1025px) and (max-width: 1600px) {
  .stats-grid {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
  }

  .metrics-grid {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr));
  }

  .stat-card,
  .metric-item,
  .stat-card-header,
  .stat-card-body,
  .metric-content {
    min-width: 0;
  }

  .stat-title,
  .metric-label,
  .metric-description,
  .stat-trend {
    overflow-wrap: normal;
    word-break: normal;
  }
}

@media (max-width: 360px) {
  .stats-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .stat-card {
    grid-template-columns: minmax(0, 1fr) !important;
    min-width: 0;
  }

  .stat-card-header {
    padding: 0.65rem !important;
  }

  .stat-title {
    overflow-wrap: normal;
    word-break: normal;
  }

  .stat-card-body {
    min-width: 0 !important;
    padding: 0 0.65rem 0.65rem !important;
    flex-direction: row !important;
    align-items: center !important;
    justify-content: space-between !important;
    gap: 0.4rem;
    text-align: left;
  }

  .stat-value {
    margin: 0;
    font-size: 1.4rem;
  }

  .stat-trend {
    justify-content: flex-start;
    white-space: normal;
    overflow-wrap: normal;
    text-align: left;
  }
}

.erp-container {
  box-sizing: border-box;
  padding: 1rem 1.5rem 1.5rem;
  background: linear-gradient(135deg, #f7fafb 0%, #edf3f5 100%);
}
.erp-container .stats-grid {
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 1rem;
  margin-bottom: 1rem;
}
.erp-container .stat-card {
  min-width: 0;
  min-height: 150px;
  border: 1px solid #e1e9ed;
  border-radius: 14px;
  box-shadow: 0 4px 14px rgba(15, 58, 74, 0.06);
}
.erp-container .stat-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 8px 18px rgba(15, 58, 74, 0.1);
}
.erp-container .stat-card-header {
  gap: 0.7rem;
  padding: 1rem 1.1rem 0.65rem;
  border: 0;
}
.erp-container .stat-icon-wrapper {
  width: 42px;
  height: 42px;
  border-radius: 12px;
  font-size: 1.15rem;
}
.erp-container .stat-title {
  color: #355360;
  font-size: 0.88rem;
}
.erp-container .stat-card-body {
  justify-content: flex-start;
  padding: 0.15rem 1.1rem 1rem;
}
.erp-container .stat-value {
  margin-bottom: 0.35rem;
  color: #164e63;
  font-size: 2rem;
}
.erp-container .stat-trend {
  font-size: 0.78rem;
}
.erp-container .info-banner {
  margin-bottom: 1rem;
  border-color: #d7e7ec;
  border-left-color: #247a92;
  background: #f2f8fa;
  box-shadow: 0 3px 12px rgba(15, 58, 74, 0.045);
}
.erp-container .info-icon {
  width: 36px;
  height: 36px;
  background: #e0eff3;
  color: #17637b;
}
.erp-container .info-content {
  color: #385967;
  font-size: 0.88rem;
}
.erp-container .erp-card {
  margin-bottom: 1rem;
  border: 1px solid #e1e9ed;
  border-radius: 14px;
  box-shadow: 0 5px 17px rgba(15, 58, 74, 0.06);
}
.erp-container .erp-card-header {
  padding: 1rem 1.25rem;
  border-color: #e4ecef;
  background: linear-gradient(135deg, #f8fbfc 0%, #f1f7f8 100%);
}
.erp-container .erp-card-header h3 {
  color: #164e63;
  font-size: 1.1rem;
}
.erp-container .erp-card-icon {
  color: #17637b;
}
.erp-container .erp-card-body {
  padding: 1.1rem 1.25rem;
}
.erp-container .metrics-grid {
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.75rem;
}
.erp-container .metric-item {
  min-width: 0;
  gap: 0.75rem;
  padding: 0.9rem;
  border-color: #e2eaee;
  background: #f8fafb;
}
.erp-container .metric-item:hover {
  transform: translateY(-1px);
  background: #f3f8fa;
}
.erp-container .metric-icon {
  width: 38px;
  height: 38px;
  border-radius: 10px;
  font-size: 1.05rem;
}
.erp-container .metric-content {
  min-width: 0;
}
.erp-container .metric-label {
  color: #526b76;
  font-size: 0.8rem;
}
.erp-container .metric-value {
  margin-bottom: 0.15rem;
  color: #164e63;
  font-size: 1.3rem;
}
.erp-container .metric-description {
  color: #71838b;
  font-size: 0.75rem;
}
.erp-container .status-overview {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.75rem;
  margin-bottom: 0;
}
.erp-container .status-item {
  min-width: 0;
  min-height: 78px;
  gap: 0.7rem;
  padding: 0.85rem;
  border: 1px solid #e4eaee;
  border-radius: 11px;
  background: #fbfcfd;
}
.erp-container .status-icon {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  font-size: 1.05rem;
}
.erp-container .status-count {
  color: #164e63;
  font-size: 1.35rem;
  line-height: 1.2;
}
.erp-container .status-label {
  font-size: 0.78rem;
}
.erp-container .status-bar {
  height: 3px;
}
.erp-container .overview-footer {
  flex-wrap: wrap;
  gap: 0.75rem 1rem;
  margin-top: 0.85rem;
  padding-top: 0.8rem;
  border-color: #e7edf0;
}
.erp-container .overview-note,
.erp-container .legend-item {
  color: #657b85;
  font-size: 0.8rem;
}
.erp-container .overview-legend {
  gap: 1rem;
}
.erp-container .footer-note {
  margin-top: 0.75rem;
  padding: 0.75rem 1rem;
  border: 1px solid #dce8ed;
  border-left: 3px solid #247a92;
  border-radius: 11px;
  background: #f2f8fa;
  color: #45636f;
  box-shadow: 0 3px 12px rgba(15, 58, 74, 0.04);
  font-size: 0.82rem;
}
.erp-container .footer-note .note-icon {
  color: #247a92;
}
.erp-container .refresh-btn {
  background: #e2f0f3;
  color: #17637b;
}
.erp-container .refresh-btn:hover {
  background: #d3e8ed;
}
.erp-container .course-chart-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
}
.erp-container .course-total-pill {
  padding: 0.3rem 0.75rem;
  border-radius: 9999px;
  background: #e6f1f5;
  color: #0f3a4a;
  font-size: 0.8rem;
  font-weight: 600;
}
.erp-container .course-chart-wrap {
  width: 100%;
  min-height: 220px;
}
.erp-container .course-empty-state {
  padding: 2rem 1rem;
  text-align: center;
  color: #64748b;
  font-size: 0.9rem;
}
@media (max-width: 1024px) {
  .erp-container .stats-grid,
  .erp-container .metrics-grid,
  .erp-container .status-overview {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 768px) {
  .erp-container {
    padding: 0.75rem;
  }
  .erp-container .stats-grid,
  .erp-container .metrics-grid,
  .erp-container .status-overview {
    gap: 0.65rem;
  }
  .erp-container .stat-card {
    min-height: 132px;
  }
  .erp-container .erp-card-body {
    padding: 0.9rem;
  }
  .erp-container .footer-note {
    align-items: flex-start;
    font-size: 0.76rem;
  }
}
@media (max-width: 480px) {
  .erp-container .stats-grid,
  .erp-container .metrics-grid,
  .erp-container .status-overview {
    grid-template-columns: minmax(0, 1fr);
  }
  .erp-container .stat-card {
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
  }
  .erp-container .stat-card-header {
    padding: 0.8rem;
  }
  .erp-container .stat-card-body {
    align-items: flex-end;
    padding: 0.7rem 0.8rem;
    text-align: right;
  }
  .erp-container .stat-value {
    font-size: 1.5rem;
  }
  .erp-container .status-item {
    min-height: 68px;
  }
}
      `}</style>
    </div>
  );
}
