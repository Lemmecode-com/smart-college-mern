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
  FaChartPie,
  FaSyncAlt,
  FaInfoCircle,
  FaGraduationCap,
  FaUniversity,
  FaChartBar,
} from "react-icons/fa";
import {
  LuClipboardList,
  LuUserRoundCheck,
  LuClock,
  LuFileX,
} from "react-icons/lu";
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
    <div className="admission-reports-page" style={{ paddingTop: "0.5rem" }}>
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
          <div className="stat-card-heading">
            <div className="stat-card-icon stat-card-icon--purple">
              <LuClipboardList />
            </div>
            <div className="stat-card-label">Total Applications</div>
          </div>
          <div className="stat-card-content">
            <div className="stat-card-value">{totalApplications.toLocaleString()}</div>
            <div className="stat-card-description">
              {data.total > totalApplications
                ? `Approved + Pending + Rejected (${data.total.toLocaleString()} total records)`
                : "Approved + Pending + Rejected"}
            </div>
          </div>
        </div>

        {/* APPROVED STUDENTS */}
        <div className="stat-card">
          <div className="stat-card-heading">
            <div className="stat-card-icon stat-card-icon--green">
              <LuUserRoundCheck />
            </div>
            <div className="stat-card-label">Approved Students</div>
          </div>
          <div className="stat-card-content">
            <div className="stat-card-value approved">{data.approved?.toLocaleString() || 0}</div>
            <div className="stat-card-description">Approval Rate: {approvalRate}%</div>
          </div>
        </div>

        {/* PENDING APPROVALS */}
        <div className="stat-card">
          <div className="stat-card-heading">
            <div className="stat-card-icon stat-card-icon--amber">
              <LuClock />
            </div>
            <div className="stat-card-label">Pending Approvals</div>
          </div>
          <div className="stat-card-content">
            <div className="stat-card-value pending">{data.pending?.toLocaleString() || 0}</div>
            <div className="stat-card-description">Pending Rate: {pendingRate}%</div>
          </div>
        </div>

        {/* REJECTED APPLICATIONS */}
        <div className="stat-card">
          <div className="stat-card-heading">
            <div className="stat-card-icon stat-card-icon--red">
              <LuFileX />
            </div>
            <div className="stat-card-label">Rejected Applications</div>
          </div>
          <div className="stat-card-content">
            <div className="stat-card-value rejected">{data.rejected?.toLocaleString() || 0}</div>
            <div className="stat-card-description">Rejected Rate: {rejectedRate}%</div>
          </div>
        </div>
      </div>

      {/* ADMISSION STATUS DISTRIBUTION */}
      <div className="erp-card animate-fade-in">
        <div className="erp-card-header">
          <h3>
            <FaGraduationCap className="erp-card-icon" />
            Admission Status Distribution
          </h3>
        </div>
        <div className="erp-card-body">
          <div className="distribution-section">
            <div className="distribution-bar-container">
              <div className="distribution-bar" role="img" aria-label={`Admission distribution: ${approvalRate}% approved, ${pendingRate}% pending, ${rejectedRate}% rejected`}>
                {totalApplications > 0 ? (
                  <>
                    <div
                      className="distribution-segment approved"
                      style={{ width: `${approvalRate}%` }}
                      title={`Approved: ${data.approved || 0} (${approvalRate}%)`}
                    ></div>
                    <div
                      className="distribution-segment pending"
                      style={{ width: `${pendingRate}%` }}
                      title={`Pending: ${data.pending || 0} (${pendingRate}%)`}
                    ></div>
                    <div
                      className="distribution-segment rejected"
                      style={{ width: `${rejectedRate}%` }}
                      title={`Rejected: ${data.rejected || 0} (${rejectedRate}%)`}
                    ></div>
                  </>
                ) : (
                  <div className="distribution-empty" title="No applications">
                    No applications
                  </div>
                )}
              </div>
            </div>

            <div className="distribution-legend">
              <div className="legend-row">
                <div className="legend-item approved">
                  <span className="legend-color approved"></span>
                  <span className="legend-label">Approved</span>
                  <span className="legend-count">{data.approved || 0}</span>
                  <span className="legend-percent">({approvalRate}%)</span>
                </div>
                <div className="legend-item pending">
                  <span className="legend-color pending"></span>
                  <span className="legend-label">Pending</span>
                  <span className="legend-count">{data.pending || 0}</span>
                  <span className="legend-percent">({pendingRate}%)</span>
                </div>
                <div className="legend-item rejected">
                  <span className="legend-color rejected"></span>
                  <span className="legend-label">Rejected</span>
                  <span className="legend-count">{data.rejected || 0}</span>
                  <span className="legend-percent">({rejectedRate}%)</span>
                </div>
              </div>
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
                height={Math.max(200, Math.min(360, courseWise.length * 40))}
              >
                <BarChart
                  data={courseWise}
                  layout="vertical"
                  margin={{ top: 4, right: 28, left: 4, bottom: 4 }}
                >
                  <CartesianGrid stroke="#e2e8f0" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} />
                  <YAxis
                    type="category"
                    dataKey="courseName"
                    width={160}
                    tick={{ fill: "#1e293b", fontSize: 11 }}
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
                    maxBarSize={24}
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
.admission-reports-page {
  padding: 0.75rem 1rem 1rem;
  background:
    radial-gradient(
      circle at 90% 0%,
      rgba(61, 181, 230, 0.05),
      transparent 25%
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
.admission-reports-page .erp-page-header {
  background: #0E3746;
  border-radius: 12px;
  padding: 1.1rem 1.25rem;
  margin-bottom: 0.85rem;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.75rem;
  box-shadow: 0 6px 18px rgba(15, 69, 83, 0.15);
  color: white;
}

.admission-reports-page .erp-header-content {
  display: flex;
  align-items: center;
  gap: 0.9rem;
  min-width: 0;
}

.admission-reports-page .header-icon-wrapper {
  width: 44px;
  height: 44px;
  min-width: 44px;
  background: rgba(255, 255, 255, 0.12);
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.4rem;
}

.admission-reports-page .dashboard-title {
    margin: 0;
    font-size: 1.35rem;
    font-weight: 700;
    letter-spacing: -0.02em;
    line-height: 1.2;
}

.admission-reports-page .dashboard-subtitle {
  margin: 0;
  opacity: 0.85;
  font-size: 0.8rem;
  font-weight: 400;
  line-height: 1.4;
}

.admission-reports-page .header-actions {
  display: flex;
  align-items: center;
  gap: 0.6rem;
}

.admission-reports-page .export-actions-group {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}

/* ================= EXPORT BUTTONS - ENHANCED UI ================= */
.admission-reports-page .export-buttons {
  display: flex;
  gap: 0.4rem;
  flex-wrap: wrap;
}

.admission-reports-page .btn-export {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  padding: 0.5rem 0.85rem;
  border: 2px solid rgba(255, 255, 255, 0.4);
  border-radius: var(--radius-md);
  cursor: pointer;
  font-weight: var(--font-weight-semibold);
  font-size: var(--font-size-sm);
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
  background: rgba(255, 255, 255, 0.15);
  color: white;
  backdrop-filter: blur(10px);
  min-width: 90px;
  position: relative;
  overflow: hidden;
  font-family: var(--font-family-base);
}

.admission-reports-page .btn-export::before {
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

.admission-reports-page .btn-export:hover::before {
  left: 100%;
}

.admission-reports-page .btn-export:hover:not(:disabled) {
  transform: translateY(-2px);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.3);
}

.admission-reports-page .btn-export-pdf:hover:not(:disabled) {
  background: rgba(220, 53, 69, 0.9);
  border-color: rgba(255, 255, 255, 0.8);
  box-shadow: 0 6px 20px rgba(220, 53, 69, 0.4);
}

.admission-reports-page .btn-export-excel:hover:not(:disabled) {
  background: rgba(40, 167, 69, 0.9);
  border-color: rgba(255, 255, 255, 0.8);
  box-shadow: 0 6px 20px rgba(40, 167, 69, 0.4);
}

.admission-reports-page .btn-export:disabled {
  opacity: 0.5;
  cursor: not-allowed;
  transform: none;
}

.admission-reports-page .btn-export.exporting {
  background: rgba(255, 255, 255, 0.3);
}

.admission-reports-page .btn-export svg {
  font-size: 0.85rem;
  flex-shrink: 0;
}

.admission-reports-page .btn-export span {
  white-space: nowrap;
}

.admission-reports-page .spin-icon {
  animation: spin 1s linear infinite;
}

.admission-reports-page .btn-refresh {
  padding: 0.6rem 1.2rem;
  border-radius: var(--radius-lg);
  font-weight: var(--font-weight-semibold);
  display: flex;
  align-items: center;
  gap: 0.4rem;
  cursor: pointer;
  border: 1px solid rgba(255, 255, 255, 0.3);
  background: rgba(255, 255, 255, 0.15);
  color: white;
  transition: all var(--transition-base);
  font-size: var(--font-size-sm);
  font-family: var(--font-family-base);
}

.admission-reports-page .btn-refresh:hover {
  background: rgba(61, 181, 230, 0.25);
  border-color: var(--accent);
  transform: translateY(-2px);
  box-shadow: 0 6px 16px rgba(61, 181, 230, 0.3);
}

.admission-reports-page .spin-icon {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  0% { transform: rotate(0deg); }
  100% { transform: rotate(360deg); }
}

/* INFO BANNER */
.admission-reports-page .info-banner {
  background: #f0f9f2;
  border: 1px solid #d7ecd9;
  border-left: 4px solid #4caf50;
  border-radius: 10px;
  padding: 0.65rem 0.9rem;
  display: flex;
  align-items: center;
  gap: 0.7rem;
  margin-bottom: 1rem;
  box-shadow: 0 3px 10px rgba(76, 175, 80, 0.06);
}

.admission-reports-page .info-icon {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: rgba(76, 175, 80, 0.15);
  display: flex;
  align-items: center;
  justify-content: center;
  color: #4caf50;
  flex-shrink: 0;
}

.admission-reports-page .info-content {
  flex: 1;
  font-size: 0.82rem;
  color: #1b5e20;
  line-height: 1.4;
}

.admission-reports-page .info-content strong {
  font-weight: 600;
}

/* STATS GRID */
.admission-reports-page .stats-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 1.1rem;
  margin-bottom: 1.35rem;
  width: 100%;
}

.admission-reports-page .stat-card {
  background: white;
  border: 1px solid #E5EAF0;
  border-radius: 14px;
  box-shadow: 0 1px 2px rgba(16, 42, 60, 0.05), 0 8px 22px rgba(16, 42, 60, 0.05);
  padding: 1.25rem 1.4rem;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.75rem;
  transition: all 0.2s ease;
  animation: fadeIn 0.4s ease forwards;
  width: 100%;
  box-sizing: border-box;
  min-height: 130px;
}

.admission-reports-page .stat-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 4px 10px rgba(15, 23, 42, 0.07);
}

.admission-reports-page .stat-card:nth-child(1) {
  animation-delay: 0.05s;
}
.admission-reports-page .stat-card:nth-child(2) {
  animation-delay: 0.1s;
}
.admission-reports-page .stat-card:nth-child(3) {
  animation-delay: 0.15s;
}
.admission-reports-page .stat-card:nth-child(4) {
  animation-delay: 0.2s;
}

.admission-reports-page .stat-card-heading {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
}

.admission-reports-page .stat-card-icon {
  flex-shrink: 0;
  width: 40px;
  height: 40px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1rem;
}

.admission-reports-page .stat-card-icon--purple {
  background: #f3e8ff;
  color: #7c3aed;
}

.admission-reports-page .stat-card-icon--green {
  background: #e8f5e9;
  color: #2e7d32;
}

.admission-reports-page .stat-card-icon--amber {
  background: #fff4d6;
  color: #b7791f;
}

.admission-reports-page .stat-card-icon--red {
  background: #fdeaea;
  color: #c62828;
}

.admission-reports-page .stat-card-content {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  width: 100%;
}

.admission-reports-page .stat-card-label {
  color: #334155;
  font-size: 18px;
  font-weight: 700;
  letter-spacing: normal;
  text-transform: none;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.admission-reports-page .stat-card-value {
  font-family: 'Poppins', 'Inter', sans-serif;
  font-size: 1.875rem;
  font-weight: 700;
  line-height: 1.5;
  color: #0E3746;
}

.admission-reports-page .stat-card-value.approved {
  color: #2e7d32;
}

.admission-reports-page .stat-card-value.pending {
  color: #b7791f;
}

.admission-reports-page .stat-card-value.rejected {
  color: #c62828;
}

.admission-reports-page .stat-card-description {
  color: #64748b;
  font-size: 0.75rem;
  line-height: 1.5;
}

/* ERP CARD BASE */
.admission-reports-page .erp-card {
  background: white;
  border-radius: 13px;
  box-shadow: 0 3px 14px rgba(0, 0, 0, 0.06);
  margin-bottom: 1rem;
  overflow: hidden;
  animation: fadeIn 0.5s ease;
}

.admission-reports-page .erp-card-header {
  padding: 1rem 1.2rem;
  background: linear-gradient(135deg, #f8f9fa 0%, #e9ecef 100%);
  border-bottom: 1px solid #e9ecef;
}

.admission-reports-page .erp-card-header h3 {
  margin: 0;
  font-size: 1.1rem;
  font-weight: 700;
  color: #1a4b6d;
  display: flex;
  align-items: center;
  gap: 0.6rem;
}

.admission-reports-page .erp-card-icon {
  color: #1a4b6d;
  font-size: 1.1rem;
}

.admission-reports-page .erp-card-body {
  padding: 1.1rem 1.2rem;
}

/* DISTRIBUTION BAR SECTION */
.admission-reports-page .distribution-section {
  display: flex;
  flex-direction: column;
  gap: 0.7rem;
}

.admission-reports-page .distribution-bar-container {
  width: 100%;
}

.admission-reports-page .distribution-bar {
  display: flex;
  width: 100%;
  height: 30px;
  border-radius: 8px;
  background: #f0f2f5;
  overflow: hidden;
  box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.04);
}

.admission-reports-page .distribution-segment {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: white;
  font-size: 0.7rem;
  font-weight: 600;
  white-space: nowrap;
  min-width: 0;
  transition: width 0.4s ease;
}

.admission-reports-page .distribution-segment.approved {
  background: linear-gradient(135deg, #4caf50 0%, #43a047 100%);
}

.admission-reports-page .distribution-segment.pending {
  background: linear-gradient(135deg, #ff9800 0%, #f57c00 100%);
}

.admission-reports-page .distribution-segment.rejected {
  background: linear-gradient(135deg, #dc3545 0%, #c82333 100%);
}

.admission-reports-page .distribution-empty {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #9ca3af;
  font-size: 0.8rem;
  font-weight: 500;
}

.admission-reports-page .distribution-legend {
  padding-top: 0.35rem;
}

.admission-reports-page .legend-row {
  display: flex;
  justify-content: center;
  gap: 1.5rem;
  flex-wrap: wrap;
}

.admission-reports-page .legend-item {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  font-size: 0.8rem;
  color: #374151;
  white-space: nowrap;
}

.admission-reports-page .legend-color {
  width: 12px;
  height: 12px;
  border-radius: 3px;
  flex-shrink: 0;
}

.admission-reports-page .legend-color.approved {
  background: #4caf50;
}

.admission-reports-page .legend-color.pending {
  background: #ff9800;
}

.admission-reports-page .legend-color.rejected {
  background: #dc3545;
}

.admission-reports-page .legend-label {
  font-weight: 500;
}

.admission-reports-page .legend-count {
  font-weight: 700;
  color: #1a4b6d;
}

.admission-reports-page .legend-percent {
  color: #6c757d;
  font-weight: 500;
}

/* COURSE CHART HEADER */
.admission-reports-page .course-chart-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.6rem;
  flex-wrap: wrap;
}

.admission-reports-page .course-total-pill {
  padding: 0.25rem 0.65rem;
  border-radius: 9999px;
  background: #e6f1f5;
  color: #0f3a4a;
  font-size: 0.75rem;
  font-weight: 600;
}

.admission-reports-page .course-chart-wrap {
  width: 100%;
  min-height: 200px;
}

.admission-reports-page .course-empty-state {
  padding: 1.5rem 1rem;
  text-align: center;
  color: #64748b;
  font-size: 0.85rem;
}

/* OVERVIEW FOOTER (for course chart) */
.admission-reports-page .overview-footer {
  margin-top: 0.6rem;
  padding-top: 0.6rem;
  border-top: 1px solid #f0f2f5;
}

.admission-reports-page .overview-note {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  font-size: 0.75rem;
  color: #6c757d;
}

.admission-reports-page .note-icon {
  font-size: 0.9rem;
  color: #1a4b6d;
}

/* FOOTER NOTE */
.admission-reports-page .footer-note {
  background: #e3f2fd;
  border-radius: 10px;
  padding: 0.7rem 1rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-top: 0.75rem;
  border-left: 3px solid #2196f3;
  font-size: 0.8rem;
  color: #0d47a1;
}

.admission-reports-page .note-icon {
  font-size: 1rem;
  flex-shrink: 0;
}

.admission-reports-page .refresh-btn {
  background: rgba(33, 150, 243, 0.15);
  border: none;
  width: 32px;
  height: 32px;
  border-radius: 7px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #2196f3;
  cursor: pointer;
  transition: all 0.25s ease;
  flex-shrink: 0;
}

.admission-reports-page .refresh-btn:hover {
  background: rgba(33, 150, 243, 0.22);
  transform: rotate(90deg);
}

.admission-reports-page .refresh-icon {
  font-size: 1rem;
}

/* SKELETON LOADING */
.admission-reports-page .skeleton-container {
  padding: 1rem;
}

.admission-reports-page .skeleton-stats-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 1rem;
  margin-bottom: 1rem;
}

.admission-reports-page .skeleton-stat-card {
  background: #f8f9fa;
  border-radius: 12px;
  padding: 1rem;
  display: flex;
  align-items: center;
  gap: 0.9rem;
}

.admission-reports-page .skeleton-stat-icon {
  width: 40px;
  height: 40px;
  border-radius: 11px;
  background: #e9ecef;
}

.admission-reports-page .skeleton-stat-content {
  flex: 1;
}

.admission-reports-page .skeleton-stat-label {
  height: 14px;
  background: #e9ecef;
  border-radius: 4px;
  width: 60%;
  margin-bottom: 0.4rem;
}

.admission-reports-page .skeleton-stat-value {
  height: 26px;
  background: #e9ecef;
  border-radius: 4px;
  width: 40%;
}

/* ERROR CONTAINER */
.admission-reports-page .erp-error-container {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 50vh;
  text-align: center;
  padding: 1.5rem;
  background: white;
  border-radius: 13px;
  box-shadow: 0 3px 14px rgba(0, 0, 0, 0.06);
  margin: 1.5rem;
}

.admission-reports-page .erp-error-icon {
  width: 64px;
  height: 64px;
  border-radius: 50%;
  background: rgba(244, 67, 54, 0.1);
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 1rem;
  color: #f44336;
  font-size: 2.5rem;
}

.admission-reports-page .erp-error-container h3 {
  font-size: 1.5rem;
  color: #1a4b6d;
  margin-bottom: 0.75rem;
}

.admission-reports-page .erp-error-container p {
  color: #666;
  font-size: 1rem;
  max-width: 500px;
  margin-bottom: 1.25rem;
  line-height: 1.5;
}

.admission-reports-page .error-actions {
  display: flex;
  gap: 0.75rem;
  margin-top: 0.75rem;
}

/* LOADING CONTAINER */
.admission-reports-page .erp-loading-container {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 50vh;
  gap: 1.5rem;
  position: relative;
}

.admission-reports-page .erp-loading-spinner {
  position: relative;
  width: 64px;
  height: 64px;
}

.admission-reports-page .spinner-ring {
  position: absolute;
  width: 100%;
  height: 100%;
  border-radius: 50%;
  border: 3px solid transparent;
  border-top-color: #1a4b6d;
  animation: spin 1s linear infinite;
}

.admission-reports-page .spinner-ring:nth-child(2) {
  border-top-color: #0f3a4a;
  animation-delay: 0.1s;
}

.admission-reports-page .spinner-ring:nth-child(3) {
  border-top-color: rgba(26, 75, 109, 0.5);
  animation-delay: 0.2s;
}

.admission-reports-page .erp-loading-text {
  font-size: 1.15rem;
  font-weight: 600;
  color: #1a4b6d;
}

.admission-reports-page .loading-progress {
  width: 200px;
  height: 6px;
  background: #e9ecef;
  border-radius: 3px;
  overflow: hidden;
  margin-top: -0.75rem;
}

.admission-reports-page .progress-bar {
  height: 100%;
  background: linear-gradient(90deg, #1a4b6d 0%, #0f3a4a 100%);
  width: 35%;
  animation: progressPulse 1.8s ease-in-out infinite;
}

/* ANIMATIONS */
@keyframes fadeIn {
  from {
    opacity: 0;
    transform: translateY(16px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@keyframes slideDown {
  from {
    opacity: 0;
    transform: translateY(-24px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

@keyframes pulse {
  0%, 100% { transform: scale(1); }
  50% { transform: scale(1.04); }
}

@keyframes shake {
  0%, 100% { transform: translateX(0); }
  25% { transform: translateX(-4px); }
  75% { transform: translateX(4px); }
}

@keyframes blink {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.3; }
}

@keyframes blink-pulse {
  0%, 100% {
    opacity: 1;
    box-shadow: 0 0 0 0 rgba(26, 75, 109, 0.5);
  }
  50% {
    opacity: 0.7;
    box-shadow: 0 0 12px 4px rgba(26, 75, 109, 0.7);
  }
}

@keyframes progressPulse {
  0%, 100% { width: 35%; }
  50% { width: 65%; }
}

.blink { animation: blink 1.5s infinite; }
.blink-pulse { animation: blink-pulse 2s ease-in-out infinite; }
.pulse { animation: pulse 1.5s ease-in-out infinite; }
.shake { animation: shake 0.5s ease-in-out; }
.spin { animation: spin 1s linear infinite; }

.admission-reports-page .animate-fade-in {
  animation: fadeIn 0.5s ease;
}

/* ================= RESPONSIVE DESIGN ================= */

/* TABLET VIEW: 769px - 1024px */
@media (min-width: 769px) and (max-width: 1024px) {

  .admission-reports-page {
    padding: 0.75rem;
  }

  .admission-reports-page .erp-page-header {
    padding: 1rem 1.1rem;
    gap: 0.85rem;
    margin-bottom: 0.75rem;
  }

  .admission-reports-page .erp-header-content {
    gap: 0.75rem;
    min-width: 0;
  }

  .admission-reports-page .header-icon-wrapper {
    width: 40px;
    height: 40px;
    min-width: 40px;
    font-size: 1.25rem;
  }

  .admission-reports-page .dashboard-title {
    font-size: 1.2rem;
    line-height: 1.2;
  }

  .admission-reports-page .dashboard-subtitle {
    font-size: 0.75rem;
    line-height: 1.35;
  }

  .admission-reports-page .header-actions {
    width: auto;
    flex-shrink: 0;
  }

  .admission-reports-page .export-actions-group {
    width: auto;
  }

  .admission-reports-page .export-buttons {
    display: flex;
    flex-direction: row;
    flex-wrap: nowrap;
    gap: 0.4rem;
  }

  .admission-reports-page .btn-export {
    min-width: 80px;
    padding: 0.5rem 0.7rem;
    font-size: 0.78rem;
  }

  .admission-reports-page .info-banner {
    padding: 0.6rem 0.85rem;
    gap: 0.6rem;
    margin-bottom: 0.85rem;
  }

  .admission-reports-page .info-icon {
    width: 32px;
    height: 32px;
    min-width: 32px;
  }

  .admission-reports-page .info-content {
    font-size: 0.78rem;
    line-height: 1.35;
  }

  .admission-reports-page .stats-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: 0.75rem;
    margin-bottom: 0.85rem;
  }

  .admission-reports-page .stat-card {
    width: 100%;
    height: auto;
    min-height: 120px;

    display: grid !important;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;

    border-radius: 11px;
    overflow: hidden;
  }

  /* Left side */
  .admission-reports-page .stat-card-header {
    padding: 0.8rem 0.9rem;
    border-bottom: none !important;

    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-width: 0;
  }

  .admission-reports-page .stat-icon-wrapper {
    width: 42px;
    height: 42px;
    min-width: 42px;
    border-radius: 10px;
    font-size: 1.1rem;
  }

  .admission-reports-page .stat-title {
    font-size: 0.85rem;
    line-height: 1.2;

    min-width: 0;
    overflow-wrap: normal;
    word-break: normal;
  }


  /* Right side */
  .admission-reports-page .stat-card-body {
    padding: 0.8rem 0.9rem;

    display: flex;
    flex-direction: column;
    align-items: flex-end;
    justify-content: center;

    min-width: 100px;
    text-align: right;

    border-top: none !important;
  }

  .admission-reports-page .stat-value {
    font-size: 1.7rem;
    line-height: 1;
    margin-bottom: 0.3rem;
  }

  .admission-reports-page .stat-trend {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 0.25rem;
    font-size: 0.68rem;
    line-height: 1.15;
    white-space: nowrap;
  }

  .admission-reports-page .trend-icon {
    font-size: 0.7rem;
  }


  /* ERP CARDS */
  .admission-reports-page .erp-card {
    margin-bottom: 0.85rem;
    border-radius: 11px;
  }

  .admission-reports-page .erp-card-header {
    padding: 0.9rem 1.1rem;
  }

  .admission-reports-page .erp-card-body {
    padding: 1rem 1.1rem;
  }

  .admission-reports-page .erp-card-header h3 {
    font-size: 1rem;
  }


  /* DISTRIBUTION BAR */
  .admission-reports-page .distribution-section {
    gap: 0.6rem;
  }

  .admission-reports-page .distribution-bar {
    height: 28px;
  }

  .admission-reports-page .distribution-segment {
    font-size: 0.65rem;
  }

  .admission-reports-page .legend-row {
    gap: 1.25rem;
  }

  .admission-reports-page .legend-item {
    font-size: 0.75rem;
  }

  .admission-reports-page .legend-color {
    width: 10px;
    height: 10px;
  }

  .admission-reports-page .legend-count {
    font-size: 0.8rem;
  }

  .admission-reports-page .legend-percent {
    font-size: 0.7rem;
  }
}


/* MOBILE VIEW: 0px - 768px */
@media (max-width: 768px) {

  .admission-reports-page {
    padding: 0.6rem;
  }


  /* PAGE HEADER */
  .admission-reports-page .erp-page-header {
    padding: 0.85rem;
    border-radius: 11px;
    margin-bottom: 0.75rem;

    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 0.75rem;
  }

  .admission-reports-page .erp-header-content {
    display: flex;
    flex-direction: row;
    align-items: center;

    gap: 0.65rem;
    width: 100%;
  }

  .admission-reports-page .header-icon-wrapper {
    width: 42px;
    height: 42px;
    min-width: 42px;

    font-size: 1.2rem;
    border-radius: 9px;
    flex-shrink: 0;
  }

  .admission-reports-page .header-text {
    min-width: 0;
    flex: 1;
  }

  .admission-reports-page .dashboard-title {
    font-size: 1.1rem;
    line-height: 1.2;
    margin: 0;
  }

  .admission-reports-page .dashboard-subtitle {
    font-size: 0.72rem;
    line-height: 1.35;
    margin-top: 0.25rem;
  }


  /* EXPORT BUTTONS */
  .admission-reports-page .header-actions {
    width: 100%;
  }

  .admission-reports-page .export-actions-group {
    width: 100%;
  }

  .admission-reports-page .export-buttons {
    width: 100%;

    display: flex;
    flex-direction: row;
    gap: 0.5rem;
  }

  .admission-reports-page .btn-export {
    flex: 1;
    min-width: 0;

    padding: 0.55rem 0.6rem;
    min-height: 38px;

    font-size: 0.75rem;
  }


  /* INFO BANNER */
  .admission-reports-page .info-banner {
    padding: 0.6rem 0.7rem;
    gap: 0.55rem;
    margin-bottom: 0.75rem;

    display: flex;
    flex-direction: row;
    align-items: center;

    text-align: left;

    border-radius: 9px;
  }

  .admission-reports-page .info-icon {
    width: 30px;
    height: 30px;
    min-width: 30px;
  }

  .admission-reports-page .info-content {
    font-size: 0.72rem;
    line-height: 1.35;
  }


  /* STATISTICS BLOCK */
  .admission-reports-page .stats-grid {
    display: grid;

    grid-template-columns: 1fr;

    gap: 0.65rem;

    margin-bottom: 0.85rem;
  }


  /* STAT CARD */
  .admission-reports-page .stat-card {
    width: 100% !important;
    height: auto !important;

    min-height: 105px;

    display: grid !important;

    grid-template-columns: minmax(0, 1fr) auto;

    align-items: center;

    border-radius: 10px;

    overflow: hidden;

    box-sizing: border-box;

    box-shadow:
      0 2px 10px rgba(20, 27, 41, 0.06);
  }


  /* Left */
  .admission-reports-page .stat-card-header {
    width: auto !important;

    padding: 0.75rem 0.8rem !important;

    display: flex !important;

    flex-direction: row !important;

    align-items: center !important;

    gap: 0.55rem;

    min-width: 0;

    border-bottom: none !important;

    box-sizing: border-box;
  }

  .admission-reports-page .stat-icon-wrapper {
    width: 38px !important;
    height: 38px !important;

    min-width: 38px !important;

    border-radius: 9px;

    font-size: 1rem;
  }


  /* Title */
  .admission-reports-page .stat-title {
    font-size: 0.8rem;

    line-height: 1.15;

    font-weight: 600;

    min-width: 0;

    overflow-wrap: anywhere;
  }


  /* Right */
  .admission-reports-page .stat-card-body {
    width: auto !important;

    padding: 0.75rem 0.8rem !important;

    display: flex !important;

    flex-direction: column !important;

    align-items: flex-end !important;

    justify-content: center !important;

    text-align: right;

    min-width: 90px;

    border-top: none !important;

    box-sizing: border-box.
  }


  /* Number */
  .admission-reports-page .stat-value {
    font-size: 1.6rem;

    line-height: 1.

    font-weight: 700.

    margin: 0 0 0.3rem 0.
  }


  /* Rate */
  .admission-reports-page .stat-trend {
    display: flex.

    align-items: center.

    justify-content: flex-end.

    gap: 0.25rem.

    font-size: 0.62rem.

    line-height: 1.15.

    white-space: nowrap.
  }

  .admission-reports-page .trend-icon {
    font-size: 0.65rem.
  }


  /* ERP CARDS */
  .admission-reports-page .erp-card {
    border-radius: 10px.
    margin-bottom: 0.75rem.
  }

  .admission-reports-page .erp-card-header {
    padding: 0.8rem 0.9rem.
  }

  .admission-reports-page .erp-card-body {
    padding: 0.85rem 0.9rem.
  }

  .admission-reports-page .erp-card-header h3 {
    font-size: 0.9rem.
    line-height: 1.25.
    gap: 0.5rem.
  }

  .admission-reports-page .erp-card-icon {
    font-size: 0.9rem.
  }


  /* DISTRIBUTION BAR */
  .admission-reports-page .distribution-section {
    gap: 0.45rem.
  }

  .admission-reports-page .distribution-bar {
    height: 24px.
  }

  .admission-reports-page .distribution-segment {
    font-size: 0.6rem.
  }

  .admission-reports-page .legend-row {
    gap: 0.85rem.
  }

  .admission-reports-page .legend-item {
    font-size: 0.7rem.
  }

  .admission-reports-page .legend-color {
    width: 9px.
    height: 9px.
  }

  .admission-reports-page .legend-count {
    font-size: 0.72rem.
  }

  .admission-reports-page .legend-percent {
    font-size: 0.62rem.
  }


  /* COURSE CHART */
  .admission-reports-page .course-chart-header {
    gap: 0.5rem.
  }

  .admission-reports-page .course-total-pill {
    padding: 0.2rem 0.55rem.
    font-size: 0.68rem.
  }

  .admission-reports-page .course-chart-wrap {
    min-height: 180px.
  }

  .admission-reports-page .course-empty-state {
    padding: 1.25rem 0.85rem.
    font-size: 0.78rem.
  }

  .admission-reports-page .overview-footer {
    margin-top: 0.4rem.
    padding-top: 0.4rem.
  }

  .admission-reports-page .overview-note {
    font-size: 0.68rem.
  }

  .admission-reports-page .note-icon {
    font-size: 0.8rem.
  }


  /* FOOTER NOTE */
  .admission-reports-page .footer-note {
    padding: 0.6rem 0.75rem.

    flex-direction: row.
    align-items: center.

    gap: 0.5rem.

    font-size: 0.68rem.

    text-align: left.
  }

  .admission-reports-page .refresh-btn {
    width: 30px.
    height: 30px.

    min-width: 30px.
  }
}


/* SMALL MOBILE: 0px - 480px */
@media (max-width: 480px) {

  .admission-reports-page {
    padding: 0.5rem.
  }


  /* HEADER */
  .admission-reports-page .erp-page-header {
    padding: 0.7rem.
    border-radius: 9px.
  }

  .admission-reports-page .erp-header-content {
    gap: 0.55rem.
  }

  .admission-reports-page .header-icon-wrapper {
    width: 36px.
    height: 36px.

    min-width: 36px.

    font-size: 1.05rem.
  }

  .admission-reports-page .dashboard-title {
    font-size: 0.98rem.
  }

  .admission-reports-page .dashboard-subtitle {
    font-size: 0.66rem.
  }


  /* EXPORT */
  .admission-reports-page .export-buttons {
    gap: 0.45rem.
  }

  .admission-reports-page .btn-export {
    padding: 0.5rem 0.45rem.

    font-size: 0.7rem.

    min-height: 36px.
  }


  /* INFO */
  .admission-reports-page .info-banner {
    padding: 0.55rem.
  }

  .admission-reports-page .info-icon {
    width: 28px.
    height: 28px.

    min-width: 28px.
  }

  .admission-reports-page .info-content {
    font-size: 0.68rem.
  }


  /* STAT CARDS */
  .admission-reports-page .stats-grid {
    gap: 0.55rem.
  }

  .admission-reports-page .stat-card {
    min-height: 95px.

    grid-template-columns: minmax(0, 1fr) auto.
  }


  /* Left */
  .admission-reports-page .stat-card-header {
    padding: 0.65rem 0.7rem !important.

    gap: 0.5rem.
  }

  .admission-reports-page .stat-icon-wrapper {
    width: 34px !important.
    height: 34px !important.

    min-width: 34px !important.

    border-radius: 8px.

    font-size: 0.9rem.
  }

  .admission-reports-page .stat-title {
    font-size: 0.72rem.
    line-height: 1.1.
  }


  /* Right */
  .admission-reports-page .stat-card-body {
    padding: 0.65rem 0.7rem !important.

    min-width: 82px.
  }

  .admission-reports-page .stat-value {
    font-size: 1.35rem.
  }

  .admission-reports-page .stat-trend {
    font-size: 0.58rem.

    gap: 0.2rem.
  }

  .admission-reports-page .trend-icon {
    font-size: 0.6rem.
  }


  /* ERP CARDS */
  .admission-reports-page .erp-card-header {
    padding: 0.7rem 0.8rem.
  }

  .admission-reports-page .erp-card-body {
    padding: 0.75rem 0.8rem.
  }

  .admission-reports-page .erp-card-header h3 {
    font-size: 0.82rem.
  }


  /* DISTRIBUTION BAR */
  .admission-reports-page .distribution-section {
    gap: 0.35rem.
  }

  .admission-reports-page .distribution-bar {
    height: 20px.
  }

  .admission-reports-page .distribution-segment {
    font-size: 0.55rem.
  }

  .admission-reports-page .legend-row {
    gap: 0.6rem.
  }

  .admission-reports-page .legend-item {
    font-size: 0.62rem.
  }

  .admission-reports-page .legend-color {
    width: 7px.
    height: 7px.
  }

  .admission-reports-page .legend-count {
    font-size: 0.68rem.
  }

  .admission-reports-page .legend-percent {
    font-size: 0.58rem.
  }


  /* COURSE CHART */
  .admission-reports-page .course-chart-header {
    gap: 0.4rem.
  }

  .admission-reports-page .course-total-pill {
    padding: 0.18rem 0.5rem.
    font-size: 0.62rem.
  }

  .admission-reports-page .course-chart-wrap {
    min-height: 160px.
  }

  .admission-reports-page .course-empty-state {
    padding: 1rem 0.7rem.
    font-size: 0.7rem.
  }

  .admission-reports-page .overview-footer {
    margin-top: 0.3rem.
    padding-top: 0.3rem.
  }

  .admission-reports-page .overview-note {
    font-size: 0.62rem.
  }

  .admission-reports-page .note-icon {
    font-size: 0.7rem.
  }


  /* FOOTER */
  .admission-reports-page .footer-note {
    font-size: 0.62rem.
    padding: 0.55rem.
  }
}


/* MEDIUM DESKTOP: 1025px - 1600px */
@media (min-width: 1025px) and (max-width: 1600px) {
  .admission-reports-page .stats-grid {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr));
  }

  .admission-reports-page .stat-card,
  .admission-reports-page .stat-card-header,
  .admission-reports-page .stat-card-body {
    min-width: 0;
  }

  .admission-reports-page .stat-title,
  .admission-reports-page .stat-trend {
    overflow-wrap: normal;
    word-break: normal;
  }
}


/* EXTRA SMALL: max-width: 360px */
@media (max-width: 360px) {
  .admission-reports-page .stats-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .admission-reports-page .stat-card {
    grid-template-columns: minmax(0, 1fr) !important;
    min-width: 0;
  }

  .admission-reports-page .stat-card-header {
    padding: 0.55rem !important;
  }

  .admission-reports-page .stat-title {
    overflow-wrap: normal;
    word-break: normal;
  }

  .admission-reports-page .stat-card-body {
    min-width: 0 !important;
    padding: 0 0.55rem 0.55rem !important;
    flex-direction: row !important;
    align-items: center !important;
    justify-content: space-between !important;
    gap: 0.35rem;
    text-align: left.
  }

  .admission-reports-page .stat-value {
    margin: 0.
    font-size: 1.25rem.
  }

  .admission-reports-page .stat-trend {
    justify-content: flex-start.
    white-space: normal.
    overflow-wrap: normal.
    text-align: left.
  }
}


/* ================= ERP CONTAINER OVERRIDES (scoped) ================= */
.admission-reports-page {
  box-sizing: border-box.
  padding: 0.75rem 1rem 1rem.
  background: linear-gradient(135deg, #f7fafb 0%, #edf3f5 100%).
}

.admission-reports-page .stats-grid {
  grid-template-columns: repeat(4, minmax(0, 1fr)).
  gap: 0.85rem.
  margin-bottom: 1rem.
}

.admission-reports-page .stat-card {
  min-width: 0.
  min-height: 148px.
  border: 1px solid #e1e9ed.
  border-radius: 12px.
  box-shadow: 0 3px 12px rgba(15, 58, 74, 0.05).
}

.admission-reports-page .stat-card:hover {
  transform: translateY(-2px).
  box-shadow: 0 6px 16px rgba(15, 58, 74, 0.08).
}

.admission-reports-page .stat-card-header {
  gap: 0.6rem.
  padding: 0.85rem 0.95rem.
  border: 0.
}

.admission-reports-page .stat-icon-wrapper {
  width: 38px.
  height: 38px.
  border-radius: 11px.
  font-size: 1.05rem.
}

.admission-reports-page .stat-title {
  color: #355360.
  font-size: 0.82rem.
}

.admission-reports-page .stat-card-body {
  justify-content: flex-start.
  padding: 0.15rem 0.95rem 0.85rem.
}

.admission-reports-page .stat-value {
  margin-bottom: 0.3rem.
  color: #164e63.
  font-size: 1.8rem.
}

.admission-reports-page .stat-trend {
  font-size: 0.7rem.
}

.admission-reports-page .info-banner {
  margin-bottom: 1rem.
  border-color: #d7e7ec.
  border-left-color: #247a92.
  background: #f2f8fa.
  box-shadow: 0 2px 10px rgba(15, 58, 74, 0.04).
}

.admission-reports-page .info-icon {
  width: 32px.
  height: 32px.
  background: #e0eff3.
  color: #17637b.
}

.admission-reports-page .info-content {
  color: #385967.
  font-size: 0.82rem.
}

.admission-reports-page .erp-card {
  margin-bottom: 1rem.
  border: 1px solid #e1e9ed.
  border-radius: 13px.
  box-shadow: 0 4px 14px rgba(15, 58, 74, 0.05).
}

.admission-reports-page .erp-card-header {
  padding: 0.9rem 1.15rem.
  border-color: #e4ecef.
  background: linear-gradient(135deg, #f8fbfc 0%, #f1f7f8 100%).
}

.admission-reports-page .erp-card-header h3 {
  color: #164e63.
  font-size: 1rem.
}

.admission-reports-page .erp-card-icon {
  color: #17637b.
}

.admission-reports-page .erp-card-body {
  padding: 1rem 1.15rem.
}

.admission-reports-page .distribution-section {
  display: flex.
  flex-direction: column.
  gap: 0.7rem.
}

.admission-reports-page .distribution-bar-container {
  width: 100%.
}

.admission-reports-page .distribution-bar {
  display: flex.
  width: 100%.
  height: 30px.
  border-radius: 8px.
  background: #f0f2f5.
  overflow: hidden.
  box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.04).
}

.admission-reports-page .distribution-segment {
  height: 100%.
  display: flex.
  align-items: center.
  justify-content: center.
  color: white.
  font-size: 0.7rem.
  font-weight: 600.
  white-space: nowrap.
  min-width: 0.
  transition: width 0.4s ease.
}

.admission-reports-page .distribution-segment.approved {
  background: linear-gradient(135deg, #4caf50 0%, #43a047 100%).
}

.admission-reports-page .distribution-segment.pending {
  background: linear-gradient(135deg, #ff9800 0%, #f57c00 100%).
}

.admission-reports-page .distribution-segment.rejected {
  background: linear-gradient(135deg, #dc3545 0%, #c82333 100%).
}

.admission-reports-page .distribution-empty {
  width: 100%.
  height: 100%.
  display: flex.
  align-items: center.
  justify-content: center.
  color: #9ca3af.
  font-size: 0.8rem.
  font-weight: 500.
}

.admission-reports-page .distribution-legend {
  padding-top: 0.35rem.
}

.admission-reports-page .legend-row {
  display: flex.
  justify-content: center.
  gap: 1.5rem.
  flex-wrap: wrap.
}

.admission-reports-page .legend-item {
  display: flex.
  align-items: center.
  gap: 0.4rem.
  font-size: 0.8rem.
  color: #374151.
  white-space: nowrap.
}

.admission-reports-page .legend-color {
  width: 12px.
  height: 12px.
  border-radius: 3px.
  flex-shrink: 0.
}

.admission-reports-page .legend-color.approved {
  background: #4caf50.
}

.admission-reports-page .legend-color.pending {
  background: #ff9800.
}

.admission-reports-page .legend-color.rejected {
  background: #dc3545.
}

.admission-reports-page .legend-label {
  font-weight: 500.
}

.admission-reports-page .legend-count {
  font-weight: 700.
  color: #1a4b6d.
}

.admission-reports-page .legend-percent {
  color: #6c757d.
  font-weight: 500.
}

.admission-reports-page .footer-note {
  margin-top: 0.65rem.
  padding: 0.65rem 0.9rem.
  border: 1px solid #dce8ed.
  border-left: 3px solid #247a92.
  border-radius: 10px.
  background: #f2f8fa.
  color: #45636f.
  box-shadow: 0 2px 10px rgba(15, 58, 74, 0.03).
  font-size: 0.78rem.
}

.admission-reports-page .footer-note .note-icon {
  color: #247a92.
}

.admission-reports-page .refresh-btn {
  background: #e2f0f3.
  color: #17637b.
}

.admission-reports-page .refresh-btn:hover {
  background: #d3e8ed.
}

.admission-reports-page .course-chart-header {
  display: flex.
  align-items: center.
  justify-content: space-between.
  gap: 0.6rem.
  flex-wrap: wrap.
}

.admission-reports-page .course-total-pill {
  padding: 0.25rem 0.65rem.
  border-radius: 9999px.
  background: #e6f1f5.
  color: #0f3a4a.
  font-size: 0.75rem.
  font-weight: 600.
}

.admission-reports-page .course-chart-wrap {
  width: 100%.
  min-height: 200px.
}

.admission-reports-page .course-empty-state {
  padding: 1.5rem 1rem.
  text-align: center.
  color: #64748b.
  font-size: 0.85rem.
}

@media (max-width: 1024px) {
  .admission-reports-page .stats-grid,
  .admission-reports-page .distribution-legend {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 768px) {
  .admission-reports-page {
    padding: 0.6rem;
  }
  .admission-reports-page .stats-grid,
  .admission-reports-page .distribution-legend {
    gap: 0.55rem;
  }
  .admission-reports-page .stat-card {
    padding: 1rem 1.1rem;
  }
  .admission-reports-page .erp-card-body {
    padding: 0.85rem;
  }
  .admission-reports-page .footer-note {
    align-items: flex-start;
    font-size: 0.72rem;
  }
}

@media (max-width: 480px) {
  .admission-reports-page .stats-grid,
  .admission-reports-page .distribution-legend {
    grid-template-columns: minmax(0, 1fr);
  }
  .admission-reports-page .stat-card {
    padding: 0.85rem 1rem;
    gap: 0.75rem;
  }
  .admission-reports-page .stat-card-icon {
    width: 36px;
    height: 36px;
    font-size: 0.9rem;
  }
  .admission-reports-page .stat-card-label {
    font-size: 16px;
  }
  .admission-reports-page .stat-card-value {
    font-size: 1.5rem;
  }
  .admission-reports-page .stat-card-description {
    font-size: 0.7rem;
  }
}

            `}</style>
    </div>
  );
}
