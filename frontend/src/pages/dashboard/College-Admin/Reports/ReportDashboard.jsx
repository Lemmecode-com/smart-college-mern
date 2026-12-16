import { useEffect, useState, useMemo, useCallback, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import api from "../../../../api/axios";
import Loading from "../../../../components/Loading";
import ApiError from "../../../../components/ApiError";
import Breadcrumb from "../../../../components/Breadcrumb";
import PageHeader from "../../../../components/PageHeader";
import ExportButtons from "../../../../components/ExportButtons";
import Pagination from "../../../../components/Pagination";
import { showSuccess, showError } from "../../../../utils/toast";
import { toast } from "react-toastify";

const PAGE_LOAD_TOAST_ID = "college-report-dashboard-load";
import {
  FaGraduationCap,
  FaCheckCircle,
  FaClock,
  FaTimesCircle,
  FaRupeeSign,
  FaChartPie,
  FaChartBar,
  FaChartLine,
  FaTable,
  FaFilter,
  FaSearch,
  FaExclamationTriangle,
  FaSpinner,
  FaSyncAlt,
  FaUsers,
  FaWallet,
  FaCalendarCheck,
  FaEye,
} from "react-icons/fa";
import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  LineChart,
  Line,
  AreaChart,
  Area,
} from "recharts";
import { logger } from "../../../../utils/logger";

/* ================= CONSTANTS & CONFIGURATION ================= */
const CONFIG = {
  ITEMS_PER_PAGE: 10,
  CHART: {
    PIE: { innerRadius: 70, outerRadius: 110, height: 300 },
    BAR: { height: 300 },
    AREA: { height: 300, domain: [0, 100] },
    LINE: { height: 300 },
  },
  // Sidebar-matched theme colors
  THEME: {
    PRIMARY: "#0f3a4a",
    PRIMARY_DARK: "#0c2d3a",
    PRIMARY_LIGHT: "#1a4b6d",
    ACCENT: "#3db5e6",
    ACCENT_LIGHT: "#4fc3f7",
    SUCCESS: "#28a745",
    WARNING: "#ffc107",
    DANGER: "#dc3545",
    INFO: "#17a2b8",
  },
  // Chart colors matching theme
  CHART_COLORS: {
    APPROVED: "#28a745",
    PENDING: "#ffc107",
    REJECTED: "#dc3545",
    COLLECTED: "#28a745",
    PENDING_FEE: "#dc3545",
    ATTENDANCE: "#0f3a4a",
    PRIMARY: "#0f3a4a",
    ACCENT: "#3db5e6",
    GRADIENTS: {
      PRIMARY: "linear-gradient(135deg, #0f3a4a 0%, #0c2d3a 100%)",
      SUCCESS: "linear-gradient(135deg, #28a745 0%, #1e7e34 100%)",
      WARNING: "linear-gradient(135deg, #ffc107 0%, #ff9800 100%)",
      DANGER: "linear-gradient(135deg, #dc3545 0%, #c62828 100%)",
      INFO: "linear-gradient(135deg, #17a2b8 0%, #00838f 100%)",
    },
  },
  PAYMENT_STATUS: ["PAID", "PARTIAL", "DUE"],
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

export default function ReportDashboard() {
  // ================= STATE MANAGEMENT =================
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [retryCount, setRetryCount] = useState(0);
  const [isRetrying, setIsRetrying] = useState(false);
  const fetchIdRef = useRef(0);

  // Report Data States
  const [admissionData, setAdmissionData] = useState(null);
  const [courseWiseAdmissions, setCourseWiseAdmissions] = useState([]);
  const [paymentData, setPaymentData] = useState(null);
  const [attendanceData, setAttendanceData] = useState(null);
  const [studentPayments, setStudentPayments] = useState([]);
  const [lowAttendanceStudents, setLowAttendanceStudents] = useState([]);
  const [availableCourses, setAvailableCourses] = useState([]);
  const [coursesLoading, setCoursesLoading] = useState(false);

  // Filter States
  const [courseFilter, setCourseFilter] = useState("");
  const [paymentStatusFilter, setPaymentStatusFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [attendanceCourseFilter, setAttendanceCourseFilter] = useState("");

  // Tab State
  const [activeTab, setActiveTab] = useState("admission");

  // Pagination States
  const [currentPaymentPage, setCurrentPaymentPage] = useState(1);
  const [currentLowAttendancePage, setCurrentLowAttendancePage] = useState(1);
  const [itemsPerPage] = useState(CONFIG.ITEMS_PER_PAGE);
  const [expandedStudentId, setExpandedStudentId] = useState(null);

  // ================= EXPORT HELPER FUNCTIONS =================
  const formatCurrency = (amount) => {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(amount);
  };

  const getStatusBadgeClass = (status) => {
    const classes = {
      PAID: "badge-paid",
      PARTIAL: "badge-partial",
      DUE: "badge-due",
      WARNING: "badge-warning",
      CRITICAL: "badge-critical",
    };
    return classes[status] || "badge-default";
  };

  const totalApplications = useMemo(
    () =>
      admissionData?.totalApplications ??
      (admissionData
        ? (admissionData.approved || 0) +
          (admissionData.pending || 0) +
          (admissionData.rejected || 0)
        : 0),
    [admissionData],
  );

  // Prepare admission data for export
  const getAdmissionExportData = () => {
    if (!admissionData) return [];
    return [
      { metric: "Total Applications", value: totalApplications },
      { metric: "Approved", value: admissionData.approved || 0 },
      { metric: "Pending", value: admissionData.pending || 0 },
      { metric: "Rejected", value: admissionData.rejected || 0 },
      {
        metric: "Approval Rate",
        value: parseFloat((admissionData.approvedPercentage || 0).toFixed(1)),
      },
      {
        metric: "Pending Rate",
        value: parseFloat((admissionData.pendingPercentage || 0).toFixed(1)),
      },
      {
        metric: "Total Registered Records (All Statuses)",
        value: admissionData.total || 0,
      },
    ];
  };

  // Prepare payment data for export
  const getPaymentExportData = () => {
    if (!paymentData) return [];
    return [
      {
        metric: "Total Expected Fee",
        value: paymentData.totalExpectedFee || 0,
      },
      {
        metric: "Total Collected",
        value: paymentData.totalCollected || 0,
      },
      {
        metric: "Total Pending",
        value: paymentData.totalPending || 0,
      },
      {
        metric: "Collection Rate",
        value: parseFloat((paymentData.collectionRate || 0).toFixed(1)),
      },
    ];
  };

  // Prepare student payment details for export
  const getStudentPaymentsExportData = () => {
    return filteredStudentPayments.map((student) => ({
      name: student.name,
      course: student.course,
      totalFee: student.totalFee || 0,
      paid: student.paid || 0,
      pending: student.pending || 0,
      status: student.calculatedStatus,
    }));
  };

  // Prepare attendance data for export
  const getAttendanceExportData = () => {
    if (!attendanceData) return [];
    return [
      {
        metric: "Overall Attendance %",
        value: parseFloat((attendanceData.averageAttendance || 0).toFixed(1)),
      },
      {
        metric: "Total Sessions",
        value: attendanceData.totalSessions || attendanceData.totalRecords || 0,
      },
      {
        metric: "Total Records",
        value: attendanceData.totalRecords || 0,
      },
      {
        metric: "Average Attendance",
        value: attendanceData.averageAttendance || attendanceData.present || 0,
      },
    ];
  };

  // Prepare low attendance students data for export
  const getLowAttendanceExportData = () => {
    return filteredLowAttendance.map((student) => ({
      name: student.name,
      course: student.course,
      attendance: parseFloat((student.attendance || 0).toFixed(1)),
      status: student.status,
    }));
  };

  // ================= FETCH DATA =================
  const fetchAllReports = useCallback(async () => {
    fetchIdRef.current += 1;
    const currentFetchId = fetchIdRef.current;

    try {
      setLoading(true);
      setError(null);

      if (currentFetchId !== fetchIdRef.current) return;

      // Fetch courses for filter dropdown
      try {
        setCoursesLoading(true);
        const coursesRes = await api.get("/courses");
        const courseNames = coursesRes.data.map((course) => course.name);
        setAvailableCourses(courseNames);
      } catch (err) {
        logger.error("Failed to fetch courses:", err);
        setAvailableCourses([]);
      } finally {
        if (currentFetchId === fetchIdRef.current) {
          setCoursesLoading(false);
        }
      }

      if (currentFetchId !== fetchIdRef.current) return;

      // Fetch all reports in parallel — tolerate individual failures
      const [
        admissionRes,
        courseWiseRes,
        paymentRes,
        attendanceRes,
        studentPaymentsRes,
        lowAttendanceRes,
      ] = await Promise.allSettled([
        api.get("/reports/admissions/college-admin-summary"),
        api.get("/reports/admissions/course-wise"),
        api.get("/reports/payments/summary"),
        api.get("/reports/attendance/summary"),
        api.get("/reports/payments/students"),
        api.get("/reports/attendance/low-attendance"),
      ]);

      if (admissionRes.status === "fulfilled") setAdmissionData(admissionRes.value.data);
      else logger.error("Admission summary failed:", admissionRes.reason);

      if (courseWiseRes.status === "fulfilled") {
        setCourseWiseAdmissions(
          Array.isArray(courseWiseRes.value.data) ? courseWiseRes.value.data : [],
        );
      } else {
        logger.error("Course-wise admissions failed:", courseWiseRes.reason);
        setCourseWiseAdmissions([]);
      }

      if (paymentRes.status === "fulfilled") setPaymentData(paymentRes.value.data);
      else logger.error("Payment summary failed:", paymentRes.reason);

      if (attendanceRes.status === "fulfilled") {
        const data = attendanceRes.value.data;
        const attendanceData = Array.isArray(data) ? data[0] || {} : data;
        setAttendanceData(attendanceData);
      } else {
        logger.error("Attendance summary failed:", attendanceRes.reason);
      }

      if (studentPaymentsRes.status === "fulfilled") {
        setStudentPayments(
          Array.isArray(studentPaymentsRes.value.data)
            ? studentPaymentsRes.value.data
            : [],
        );
      } else {
        logger.error("Student payments failed:", studentPaymentsRes.reason);
        setStudentPayments([]);
      }

      if (lowAttendanceRes.status === "fulfilled") {
        setLowAttendanceStudents(
          lowAttendanceRes.value.data && Array.isArray(lowAttendanceRes.value.data)
            ? lowAttendanceRes.value.data
            : [],
        );
      } else {
        logger.error("Low attendance failed:", lowAttendanceRes.reason);
        setLowAttendanceStudents([]);
      }

      if (currentFetchId !== fetchIdRef.current) return;

      toast.success("Reports loaded successfully!", {
        toastId: PAGE_LOAD_TOAST_ID,
        autoClose: 3000,
      });
    } catch (err) {
      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      logger.error("Unexpected error fetching reports:", statusCode, errorCode);
      const errorMessage =
        err.response?.data?.message ||
        "Failed to load reports. Please try again.";
      setError({ message: errorMessage, statusCode, errorCode });

      if (currentFetchId !== fetchIdRef.current) return;

      const isAuthError =
        statusCode === 401 || (errorCode && AUTH_ERROR_CODES.has(errorCode));
      if (!isAuthError) {
        showError(errorMessage);
      }
    } finally {
      if (currentFetchId === fetchIdRef.current) {
        setLoading(false);
      }
    }
  }, []);

  // Handle retry action
  const handleRetry = async () => {
    if (retryCount >= 3) return;
    setIsRetrying(true);
    setRetryCount((prev) => prev + 1);
    setError(null);
    await fetchAllReports();
    setIsRetrying(false);
  };

  // Handle go back action
  const handleGoBack = () => {
    navigate(-1);
  };

  // Fetch data on mount only once
   useEffect(() => {
    fetchAllReports();
    return () => {
      toast.dismiss(PAGE_LOAD_TOAST_ID);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ================= FILTER FUNCTIONS (MEMOIZED) =================
  // Calculate payment status based on paid amount vs total fee
  const calculatePaymentStatus = (paid, totalFee) => {
    const paidAmount = Number(paid) || 0;
    const totalAmount = Number(totalFee) || 0;

    if (totalAmount === 0) return "N/A";
    if (paidAmount >= totalAmount) return "PAID";
    if (paidAmount === 0) return "DUE";
    return "PARTIAL";
  };

  const filteredStudentPayments = useMemo(() => {
    return studentPayments
      .map((student) => ({
        ...student,
        calculatedStatus: calculatePaymentStatus(
          student.paid,
          student.totalFee,
        ),
      }))
      .filter((student) => {
        const matchesCourse = courseFilter
          ? student.course === courseFilter
          : true;
        const matchesStatus = paymentStatusFilter
          ? student.calculatedStatus === paymentStatusFilter
          : true;
        const matchesSearch = searchQuery
          ? student.name.toLowerCase().includes(searchQuery.toLowerCase())
          : true;
        return matchesCourse && matchesStatus && matchesSearch;
      });
  }, [studentPayments, courseFilter, paymentStatusFilter, searchQuery]);

  const filteredLowAttendance = useMemo(() => {
    return lowAttendanceStudents.filter((student) => {
      const matchesCourse = attendanceCourseFilter
        ? student.course === attendanceCourseFilter
        : true;
      return matchesCourse;
    });
  }, [lowAttendanceStudents, attendanceCourseFilter]);

  // ================= PAGINATION CALCULATIONS (MEMOIZED) =================
  const paymentPagination = useMemo(() => {
    const totalPages = Math.ceil(filteredStudentPayments.length / itemsPerPage);
    const startIndex = (currentPaymentPage - 1) * itemsPerPage;
    const endIndex = Math.min(
      startIndex + itemsPerPage,
      filteredStudentPayments.length,
    );
    return {
      totalPages,
      startIndex,
      endIndex,
      data: filteredStudentPayments.slice(startIndex, endIndex),
    };
  }, [filteredStudentPayments, itemsPerPage, currentPaymentPage]);

  const lowAttendancePagination = useMemo(() => {
    const totalPages = Math.ceil(filteredLowAttendance.length / itemsPerPage);
    const startIndex = (currentLowAttendancePage - 1) * itemsPerPage;
    const endIndex = Math.min(
      startIndex + itemsPerPage,
      filteredLowAttendance.length,
    );
    return {
      totalPages,
      startIndex,
      endIndex,
      data: filteredLowAttendance.slice(startIndex, endIndex),
    };
  }, [filteredLowAttendance, itemsPerPage, currentLowAttendancePage]);

  // Reset to page 1 when filters change
  useEffect(() => {
    setCurrentPaymentPage(1);
  }, [searchQuery, courseFilter, paymentStatusFilter]);

  useEffect(() => {
    setCurrentLowAttendancePage(1);
  }, [attendanceCourseFilter]);

  // ================= CHART DATA (MEMOIZED) =================
  const admissionPieData = useMemo(() => {
    if (!admissionData) return [];
    return [
      {
        name: "Approved",
        value: admissionData.approved || 0,
        color: CONFIG.CHART_COLORS.APPROVED,
      },
      {
        name: "Pending",
        value: admissionData.pending || 0,
        color: CONFIG.CHART_COLORS.PENDING,
      },
      {
        name: "Rejected",
        value: admissionData.rejected || 0,
        color: CONFIG.CHART_COLORS.REJECTED,
      },
    ];
  }, [admissionData]);

  const paymentBarData = useMemo(() => {
    if (!paymentData && studentPayments.length === 0) return [];

    // Calculate from API or fallback to student payments
    const collected =
      paymentData?.collected ||
      paymentData?.totalCollected ||
      studentPayments.reduce(
        (sum, student) => sum + (Number(student.paid) || 0),
        0,
      );
    const total =
      paymentData?.total ||
      paymentData?.totalExpected ||
      studentPayments.reduce(
        (sum, student) => sum + (Number(student.totalFee) || 0),
        0,
      );
    const pending = total - collected;

    return [
      {
        name: "Collected",
        amount: collected,
        fill: CONFIG.CHART_COLORS.COLLECTED,
      },
      {
        name: "Pending",
        amount: pending,
        fill: CONFIG.CHART_COLORS.PENDING_FEE,
      },
    ];
  }, [paymentData, studentPayments]);

  const attendanceLineData = useMemo(() => {
    return (
      attendanceData?.trend || [
        { month: "Jan", attendance: 75 },
        { month: "Feb", attendance: 78 },
        { month: "Mar", attendance: 82 },
        { month: "Apr", attendance: 80 },
        { month: "May", attendance: 85 },
        { month: "Jun", attendance: 88 },
      ]
    );
  }, [attendanceData?.trend]);

  // ================= LOADING STATE =================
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
            text="Loading Reports Dashboard..."
          />
        </div>
      </div>
    );
  }

  // ================= ERROR STATE =================
  if (error) {
    return (
      <ApiError
        title="Error Loading Reports"
        message={error.message || "Failed to load reports. Please try again."}
        statusCode={error.statusCode}
        errorCode={error.errorCode}
        onRetry={handleRetry}
        onGoBack={handleGoBack}
        retryCount={retryCount}
        maxRetry={3}
        isRetryLoading={isRetrying}
      />
    );
  }

  return (
    <div className="report-dashboard-container" style={{ paddingTop: "0.5rem" }}>
      {/* ================= BREADCRUMB ================= */}
      <div
        style={{
          width: "100%",
          margin: "0 auto",
          paddingTop: 0,
          height: "auto",
        }}
      >
        <div style={{ width: "100%" }}>
          <Breadcrumb
            items={[
              { label: "Dashboard", path: "/dashboard" },
              { label: "Reports & Analytics", },
              { label: "Reports Dashboard" },
            ]}
          />
        </div>
      </div>

     
      {/* ================= PAGE HEADER ================= */}
      <PageHeader
        icon={FaChartBar}
        title="Reports & Analytics Dashboard"
        subtitle="Comprehensive overview of college performance metrics"
        actions={
          <button
            className="btn-refresh reports-refresh-button"
            onClick={fetchAllReports}
            aria-label="Refresh report data"
          >
            <FaSyncAlt style={{ marginRight: "0.4rem", }} />
            Refresh 
          </button>
        }
      />
      {/* ================= DYNAMIC SUMMARY CARDS ================= */}
      <div className="summary-cards-grid">
        {/* Total Applications Card */}
        <div className="summary-card">
          <div className="card-icon-wrapper primary">
            <FaUsers />
          </div>
          <div className="card-content">
            <h3>{totalApplications}</h3>
            <p>Total Applications</p>
          </div>
        </div>

        {/* Total Collected Card */}
        <div className="summary-card">
          <div className="card-icon-wrapper success">
            <FaWallet />
          </div>
          <div className="card-content">
            <h3>
              {formatCurrency(
                paymentData?.collected ||
                  paymentData?.totalCollected ||
                  studentPayments.reduce(
                    (sum, student) => sum + (Number(student.paid) || 0),
                    0,
                  ),
              )}
            </h3>
            <p>Total Collected</p>
          </div>
        </div>

        {/* Avg Attendance Card */}
        <div className="summary-card">
          <div className="card-icon-wrapper info">
            <FaCalendarCheck />
          </div>
          <div className="card-content">
            <h3>
              {attendanceData?.averageAttendance !== undefined &&
              attendanceData?.averageAttendance !== null
                ? `${Math.round(attendanceData.averageAttendance)}%`
                : attendanceData?.percentage !== undefined
                  ? `${attendanceData.percentage}%`
                  : "0%"}
            </h3>
            <p>Avg Attendance</p>
          </div>
        </div>

        {/* Low Attendance Card */}
        <div className="summary-card warning">
          <div className="card-icon-wrapper warning">
            <FaExclamationTriangle />
          </div>
          <div className="card-content">
            <h3>{lowAttendanceStudents?.length || 0}</h3>
            <p>Low Attendance</p>
          </div>
        </div>
      </div>

      {/* ================= TAB NAVIGATION ================= */}
      <div className="report-tabs">
        {[
          { id: "admission", label: "Admission Summary" },
          { id: "payment", label: "Payment Summary" },
          { id: "payment-status", label: "Payment Status" },
          { id: "attendance", label: "Attendance Summary" },
          { id: "low-attendance", label: "Low Attendance" },
        ].map((tab) => (
          <button
            key={tab.id}
            className={`tab-btn${activeTab === tab.id ? " tab-btn--active" : ""}`}
            aria-pressed={activeTab === tab.id}
            onClick={() => {
              setActiveTab(tab.id);
              if (tab.id === "payment-status") setCurrentPaymentPage(1);
              if (tab.id === "low-attendance") setCurrentLowAttendancePage(1);
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* ================= MAIN CONTENT ================= */}
      <div className="tab-content fade-in">
        {/* ================= ADMISSION SUMMARY ================= */}
        {activeTab === "admission" && <div className="report-card admission-card fade-in-up">
          <div className="card-header">
            <div className="card-title-wrapper">
              <FaGraduationCap className="card-icon" />
              <h3>Admission Summary</h3>
            </div>
            <div
              style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}
            >
              <ExportButtons
                title="Admission Summary Report"
                columns={[
                  { header: "Metric", key: "metric" },
                  { header: "Value", key: "value" },
                ]}
                data={getAdmissionExportData()}
                filename="admission_summary"
                showCSV={false}
              />
            </div>
          </div>

          <div className="card-body">
            <div className="stats-grid">
              <div className="stat-box">
                <FaUsers className="stat-icon total" />
                <div>
                  <span className="stat-value">
                    {totalApplications}
                  </span>
                  <span className="stat-label">Total Applications</span>
                </div>
              </div>

              <div className="stat-box">
                <FaCheckCircle className="stat-icon approved" />
                <div>
                  <span className="stat-value">
                    {admissionData?.approved || 0}
                  </span>
                  <span className="stat-label">Approved</span>
                  <span className="stat-percentage">
                    {admissionData?.approvedPercentage || 0}%
                  </span>
                </div>
              </div>

              <div className="stat-box">
                <FaClock className="stat-icon pending" />
                <div>
                  <span className="stat-value">
                    {admissionData?.pending || 0}
                  </span>
                  <span className="stat-label">Pending</span>
                  <span className="stat-percentage">
                    {admissionData?.pendingPercentage || 0}%
                  </span>
                </div>
              </div>

              <div className="stat-box">
                <FaTimesCircle className="stat-icon rejected" />
                <div>
                  <span className="stat-value">
                    {admissionData?.rejected || 0}
                  </span>
                  <span className="stat-label">Rejected</span>
                  <span className="stat-percentage">
                    {admissionData?.rejectedPercentage || 0}%
                  </span>
                </div>
              </div>
            </div>

            <div className="chart-container">
              <ResponsiveContainer
                width="100%"
                height={CONFIG.CHART.PIE.height}
              >
                <PieChart>
                  <Pie
                    data={admissionPieData}
                    cx="50%"
                    cy="50%"
                    innerRadius={CONFIG.CHART.PIE.innerRadius}
                    outerRadius={CONFIG.CHART.PIE.outerRadius}
                    paddingAngle={5}
                    dataKey="value"
                    label={false}
                    labelLine={false}
                  >
                    {admissionPieData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value, name, props) => [
                      `${value} (${name})`,
                      "Status",
                    ]}
                    contentStyle={{
                      borderRadius: "8px",
                      border: "none",
                      boxShadow: "0 4px 12px rgba(0,0,0,0.15)",
                      padding: "12px",
                      fontSize: "14px",
                    }}
                  />
                  <Legend
                    verticalAlign="bottom"
                    height={36}
                    formatter={(value, entry, index) => {
                      const data = admissionPieData[index];
                      return `${value}: ${data?.value || 0}`;
                    }}
                    wrapperStyle={{
                      paddingTop: "20px",
                      fontSize: "14px",
                      fontWeight: "500",
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>

            {courseWiseAdmissions.length > 0 && (
              <div style={{ marginTop: "2rem", borderTop: "1px solid #e9ecef", paddingTop: "1.5rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", flexWrap: "wrap", gap: "0.5rem" }}>
                  <h4 style={{ margin: 0, fontSize: "1rem", fontWeight: 600, color: "#0f3a4a" }}>
                    Course-Wise Admissions
                  </h4>
                  <span style={{ fontSize: "0.85rem", color: "#475569", fontWeight: 500 }}>
                    {courseWiseAdmissions.reduce((sum, item) => sum + (Number(item.totalStudents) || 0), 0)} Approved &amp; Enrolled
                  </span>
                </div>
                <ResponsiveContainer
                  width="100%"
                  height={Math.max(220, Math.min(400, courseWiseAdmissions.length * 42))}
                >
                  <BarChart
                    data={courseWiseAdmissions}
                    layout="vertical"
                    margin={{ top: 5, right: 24, left: 10, bottom: 5 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                    <XAxis type="number" allowDecimals={false} />
                    <YAxis
                      type="category"
                      dataKey="courseName"
                      width={160}
                      tick={{ fontSize: 12 }}
                      tickFormatter={(value) =>
                        value && value.length > 22 ? `${value.slice(0, 21)}…` : value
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
                      fill={CONFIG.CHART_COLORS.ACCENT}
                      radius={[0, 6, 6, 0]}
                      maxBarSize={24}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>

        }

        {/* ================= PAYMENT SUMMARY ================= */}
        {activeTab === "payment" && <div className="report-card payment-card fade-in-up">
          <div className="card-header">
            <div className="card-title-wrapper">
              <FaWallet className="card-icon" />
              <h3>Payment Summary</h3>
            </div>
            <div
              style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}
            >
              <ExportButtons
                title="Payment Summary Report"
                columns={[
                  { header: "Metric", key: "metric" },
                  { header: "Value", key: "value" },
                ]}
                data={getPaymentExportData()}
                filename="payment_summary"
                showCSV={false}
              />
            </div>
          </div>

          <div className="card-body">
            <div className="payment-overview">
              <div className="payment-stat">
                <span className="payment-label">Total Expected</span>
                <span className="payment-value">
                  {formatCurrency(
                    paymentData?.total ||
                      paymentData?.totalExpected ||
                      studentPayments.reduce(
                        (sum, student) => sum + (Number(student.totalFee) || 0),
                        0,
                      ),
                  )}
                </span>
              </div>
              <div className="payment-stat collected">
                <span className="payment-label">Total Collected</span>
                <span className="payment-value">
                  {formatCurrency(
                    paymentData?.collected ||
                      paymentData?.totalCollected ||
                      studentPayments.reduce(
                        (sum, student) => sum + (Number(student.paid) || 0),
                        0,
                      ),
                  )}
                </span>
              </div>
              <div className="payment-stat pending">
                <span className="payment-label">Total Pending</span>
                <span className="payment-value">
                  {formatCurrency(
                    (paymentData?.totalPending ??
                      paymentData?.pending ??
                      0) ||
                      studentPayments.reduce(
                        (sum, student) => sum + (Number(student.totalFee) || 0),
                        0,
                      ) -
                        studentPayments.reduce(
                          (sum, student) => sum + (Number(student.paid) || 0),
                          0,
                        ),
                  )}
                </span>
              </div>
              <div className="payment-stat rate">
                <span className="payment-label">Collection Rate</span>
                <span className="payment-value">
                  {paymentData?.collectionRate ||
                    (studentPayments.length > 0
                      ? Math.round(
                          (studentPayments.reduce(
                            (sum, student) => sum + (Number(student.paid) || 0),
                            0,
                          ) /
                            studentPayments.reduce(
                              (sum, student) =>
                                sum + (Number(student.totalFee) || 0),
                              0,
                            )) *
                            100,
                        )
                      : 0)}
                  %
                </span>
              </div>
            </div>

            <div className="chart-container">
              <ResponsiveContainer
                width="100%"
                height={CONFIG.CHART.BAR.height}
              >
                <BarChart data={paymentBarData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e0e0e0" />
                  <XAxis dataKey="name" />
                  <YAxis />
                  <Tooltip formatter={(value) => formatCurrency(value)} />
                  <Legend />
                  <Bar dataKey="amount" name="Amount (₹)" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        }

        {/* ================= STUDENT PAYMENT STATUS ================= */}
        {activeTab === "payment-status" && <div className="report-card payment-table-card fade-in-up">
          <div className="card-header">
            <div className="card-title-wrapper">
              <FaTable className="card-icon" />
              <h3>Student Payment Status</h3>
            </div>
            <div
              className="payment-export-actions"
              style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}
            >
              <ExportButtons
                title="Student Payment Status Report"
                columns={[
                  { header: "Student Name", key: "name" },
                  { header: "Course", key: "course" },
                  { header: "Total Fee", key: "totalFee" },
                  { header: "Paid", key: "paid" },
                  { header: "Pending", key: "pending" },
                  { header: "Status", key: "status" },
                ]}
                data={getStudentPaymentsExportData()}
                filename="student_payment_status"
              />
            </div>
          </div>

          <div className="card-body">
            {/* Filters */}
            <div className="filters-row">
              <div className="filter-group">
                <FaSearch className="filter-icon" />
                <input
                  type="text"
                  placeholder="Search by student name..."
                  aria-label="Search by student name"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="search-input"
                />
              </div>

              <select
                aria-label="Filter payment status by course"
                value={courseFilter}
                onChange={(e) => setCourseFilter(e.target.value)}
                className="filter-select"
                disabled={coursesLoading}
              >
                <option value="">All Courses</option>
                {availableCourses.map((course, index) => (
                  <option key={`${course}-${index}`} value={course}>
                    {course}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by payment status"
                value={paymentStatusFilter}
                onChange={(e) => setPaymentStatusFilter(e.target.value)}
                className="filter-select"
              >
                <option value="">All Status</option>
                {CONFIG.PAYMENT_STATUS.map((status, index) => (
                  <option key={`${status}-${index}`} value={status}>
                    {status}
                  </option>
                ))}
              </select>
            </div>

            {/* Results count */}
            <div className="results-count">
              Showing {paymentPagination.data.length} of{" "}
              {filteredStudentPayments.length} students
            </div>

            {/* Table */}
            <div className="table-responsive">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Student Name</th>
                    <th>Course</th>
                    <th>Total Fee</th>
                    <th>Paid</th>
                    <th>Pending</th>
                    <th>Status</th>
                  </tr>
                </thead>
                 <tbody>
                   {paymentPagination.data.length === 0 ? (
                     <tr>
                       <td className="payment-empty-cell" colSpan="6">
                         <div className="payment-empty-state">
                           <FaWallet />
                         <span>
                           {studentPayments.length === 0
                             ? "No student payment records are available."
                             : "No payment records match these filters."}
                         </span>
                         </div>
                       </td>
                     </tr>
                   ) : paymentPagination.data.map((student) => (
                     <>
                       <tr key={student._id}>
                         <td className="student-name" data-label="Student Name">{student.name}</td>
                         <td data-label="Course">{student.course}</td>
                         <td data-label="Total Fee">{formatCurrency(student.totalFee)}</td>
                         <td className="text-success" data-label="Paid">
                           {formatCurrency(student.paid)}
                         </td>
                         <td className="text-danger" data-label="Pending">
                           {formatCurrency(student.pending)}
                         </td>
                         <td data-label="Status">
                           <div
                             style={{
                               display: "flex",
                               alignItems: "center",
                               gap: "0.5rem",
                             }}
                           >
                             <span
                               className={`status-badge ${getStatusBadgeClass(
                                 student.calculatedStatus,
                               )}`}
                             >
                               {student.calculatedStatus}
                             </span>
                             {student.feeRecords &&
                               student.feeRecords.length > 1 && (
                                 <button
                                   onClick={() =>
                                     setExpandedStudentId(
                                       expandedStudentId ===
                                       student._id?.toString()
                                         ? null
                                         : student._id?.toString(),
                                     )
                                   }
                                   style={{
                                     background: "none",
                                     border: "none",
                                     cursor: "pointer",
                                     padding: "2px 6px",
                                     fontSize: "0.7rem",
                                     color: "#6c757d",
                                   }}
                                   title="View fee records"
                                   aria-label="Toggle fee records"
                                 >
                                   {expandedStudentId ===
                                   student._id?.toString()
                                     ? "▲"
                                     : "▼"}
                                 </button>
                               )}
                           </div>
                         </td>
                       </tr>
                       {expandedStudentId === student._id?.toString() &&
                         student.feeRecords && (
                           <tr className="payment-details-row">
                             <td
                               colSpan="6"
                               style={{
                                 padding: "8px 12px",
                                 backgroundColor: "#f8f9fa",
                               }}
                             >
                               <div
                                 style={{
                                   fontSize: "0.8rem",
                                   color: "#495057",
                                 }}
                               >
                                 <div
                                   style={{
                                     fontWeight: 600,
                                     marginBottom: "6px",
                                   }}
                                 >
                                   Fee Records
                                 </div>
                                 <table
                                   className="fee-records-table"
                                   style={{
                                     width: "100%",
                                     borderCollapse: "collapse",
                                   }}
                                 >
                                   <thead>
                                     <tr>
                                       <th
                                         style={{
                                           textAlign: "left",
                                           padding: "4px 8px",
                                           borderBottom:
                                             "1px solid #dee2e6",
                                         }}
                                       >
                                         Fee Record
                                       </th>
                                       <th
                                         style={{
                                           textAlign: "right",
                                           padding: "4px 8px",
                                           borderBottom:
                                             "1px solid #dee2e6",
                                         }}
                                       >
                                         Total Fee
                                       </th>
                                       <th
                                         style={{
                                           textAlign: "right",
                                           padding: "4px 8px",
                                           borderBottom:
                                             "1px solid #dee2e6",
                                         }}
                                       >
                                         Paid
                                       </th>
                                       <th
                                         style={{
                                           textAlign: "right",
                                           padding: "4px 8px",
                                           borderBottom:
                                             "1px solid #dee2e6",
                                         }}
                                       >
                                         Pending
                                       </th>
                                       <th
                                         style={{
                                           textAlign: "center",
                                           padding: "4px 8px",
                                           borderBottom:
                                             "1px solid #dee2e6",
                                         }}
                                       >
                                         Status
                                       </th>
                                     </tr>
                                   </thead>
                                   <tbody>
                                     {student.feeRecords.map((record) => (
                                       <tr
                                         key={
                                           record._id
                                             ? record._id.toString()
                                             : `fee-${record.feeType}`
                                         }
                                       >
                                         <td
                                           style={{
                                             padding: "4px 8px",
                                             borderBottom:
                                               "1px solid #e9ecef",
                                           }}
                                         >
                                           {record.feeType === "enrollment"
                                             ? "Enrollment Fee"
                                             : `Semester ${record.semester}`}
                                         </td>
                                         <td
                                           style={{
                                             textAlign: "right",
                                             padding: "4px 8px",
                                             borderBottom:
                                               "1px solid #e9ecef",
                                           }}
                                         >
                                           {formatCurrency(record.totalFee)}
                                         </td>
                                         <td
                                           style={{
                                             textAlign: "right",
                                             padding: "4px 8px",
                                             borderBottom:
                                               "1px solid #e9ecef",
                                           }}
                                         >
                                           {formatCurrency(record.paidAmount)}
                                         </td>
                                         <td
                                           style={{
                                             textAlign: "right",
                                             padding: "4px 8px",
                                             borderBottom:
                                               "1px solid #e9ecef",
                                           }}
                                         >
                                           {formatCurrency(
                                             record.pendingAmount,
                                           )}
                                         </td>
                                         <td
                                           style={{
                                             textAlign: "center",
                                             padding: "4px 8px",
                                             borderBottom:
                                               "1px solid #e9ecef",
                                           }}
                                         >
                                           <span
                                             className={`status-badge ${getStatusBadgeClass(
                                               record.status,
                                             )}`}
                                           >
                                             {record.status}
                                           </span>
                                         </td>
                                       </tr>
                                     ))}
                                   </tbody>
                                 </table>
                               </div>
                             </td>
                           </tr>
                         )}
                     </>
                   ))}
                 </tbody>
              </table>
            </div>

            {/* Pagination */}
            {paymentPagination.totalPages > 1 && (
              <div className="card-footer-pagination">
                <Pagination
                  page={currentPaymentPage}
                  totalPages={paymentPagination.totalPages}
                  setPage={setCurrentPaymentPage}
                />
              </div>
            )}
          </div>
        </div>

        }

        {/* ================= ATTENDANCE SUMMARY ================= */}
        {activeTab === "attendance" && <div className="report-card attendance-card fade-in-up">
          <div className="card-header">
            <div className="card-title-wrapper">
              <FaCalendarCheck className="card-icon" />
              <h3>Attendance Summary</h3>
            </div>
            <div
              style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}
            >
              <ExportButtons
                title="Attendance Summary Report"
                columns={[
                  { header: "Metric", key: "metric" },
                  { header: "Value", key: "value" },
                ]}
                data={getAttendanceExportData()}
                filename="attendance_summary"
                showCSV={false}
              />
            </div>
          </div>

          <div className="card-body">
            <div className="attendance-stats">
              <div className="stat-item">
                <span className="stat-label">Overall Attendance</span>
                <span className="stat-value large">
                  {attendanceData?.averageAttendance !== undefined &&
                  attendanceData?.averageAttendance !== null
                    ? `${Math.round(attendanceData.averageAttendance)}%`
                    : attendanceData?.percentage !== undefined
                      ? `${attendanceData.percentage}%`
                      : "0%"}
                </span>
              </div>
              <div className="stat-item">
                <span className="stat-label">Total Sessions</span>
                <span className="stat-value">
                  {attendanceData?.totalSessions !== undefined &&
                  attendanceData?.totalSessions !== null
                    ? attendanceData.totalSessions
                    : attendanceData?.totalRecords !== undefined
                      ? attendanceData.totalRecords
                      : attendanceData?.total || 0}
                </span>
              </div>
              <div className="stat-item">
                <span className="stat-label">Avg Attendance</span>
                <span className="stat-value">
                  {attendanceData?.averageAttendance !== undefined &&
                  attendanceData?.averageAttendance !== null
                    ? Math.round(attendanceData.averageAttendance)
                    : attendanceData?.present !== undefined
                      ? Math.round(attendanceData.present)
                      : 0}
                </span>
              </div>
            </div>

            <div className="chart-container">
              <ResponsiveContainer
                width="100%"
                height={CONFIG.CHART.AREA.height}
              >
                <AreaChart data={attendanceLineData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e0e0e0" />
                  <XAxis dataKey="month" />
                  <YAxis domain={CONFIG.CHART.AREA.domain} />
                  <Tooltip formatter={(value) => `${value}%`} />
                  <Legend />
                  <Area
                    type="monotone"
                    dataKey="attendance"
                    name="Attendance %"
                    stroke={CONFIG.CHART_COLORS.PRIMARY}
                    fill={CONFIG.CHART_COLORS.PRIMARY}
                    fillOpacity={0.3}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        }

        {/* ================= LOW ATTENDANCE STUDENTS ================= */}
        {activeTab === "low-attendance" && <div className="report-card low-attendance-card fade-in-up">
          <div className="card-header">
            <div className="card-title-wrapper">
              <FaExclamationTriangle className="card-icon" />
              <h3>Low Attendance Students</h3>
            </div>
            <div
              style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}
            >
              <ExportButtons
                title="Low Attendance Students Report"
                columns={[
                  { header: "Student Name", key: "name" },
                  { header: "Course", key: "course" },
                  { header: "Attendance %", key: "attendance" },
                  { header: "Status", key: "status" },
                ]}
                data={getLowAttendanceExportData()}
                filename="low_attendance_students"
              />
              <select
                value={attendanceCourseFilter}
                onChange={(e) => setAttendanceCourseFilter(e.target.value)}
                className="filter-select-small"
                disabled={coursesLoading}
                style={{ marginLeft: "0.5rem" }}
              >
                <option value="">All Courses</option>
                {availableCourses.map((course, index) => (
                  <option key={`${course}-${index}-attendance`} value={course}>
                    {course}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="card-body">
            {lowAttendancePagination.data.length === 0 ? (
              <div
                className="empty-state report-empty-state"
                style={{ padding: "3rem", textAlign: "center" }}
              >
                <FaExclamationTriangle
                  className="report-empty-icon"
                  style={{
                    fontSize: "3rem",
                    color: "#ffc107",
                    marginBottom: "1rem",
                  }}
                />
                <h3 className="report-empty-title">No Low Attendance Students</h3>
                <p className="report-empty-description">
                  {(() => {
                    const totalSessions =
                      attendanceData?.totalSessions ?? attendanceData?.totalRecords ?? 0;
                    if (totalSessions === 0) {
                      return "No attendance data available. Attendance has not been recorded yet.";
                    }
                    if (lowAttendanceStudents.length === 0) {
                      return "All students have attendance above 75%. Great job!";
                    }
                    return "No students match the current filter.";
                  })()}
                </p>
              </div>
            ) : (
              <div className="table-responsive">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Student Name</th>
                      <th>Course</th>
                      <th>Attendance %</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lowAttendancePagination.data.map((student, index) => (
                      <tr
                        key={student._id || student.name || `student-${index}`}
                        className={
                          student.attendance < 60 ? "critical-row" : ""
                        }
                      >
                        <td className="student-name">{student.name}</td>
                        <td>{student.course}</td>
                        <td>
                          <div className="attendance-bar-wrapper">
                            <div
                              className={`attendance-bar ${
                                student.attendance < 60 ? "critical" : "warning"
                              }`}
                              style={{ width: `${student.attendance}%` }}
                            />
                          </div>
                          <span className="attendance-percentage">
                            {student.attendance}%
                          </span>
                        </td>
                        <td>
                          <span
                            className={`status-badge ${getStatusBadgeClass(
                              student.status,
                            )}`}
                          >
                            {student.status}
                          </span>
                        </td>
                        <td>
                          <button
                            className="btn-action"
                            onClick={() => navigate(`/college/view-student/${student._id}`)}
                          >
                            <FaEye /> View
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Pagination */}
            {lowAttendancePagination.totalPages > 1 && (
              <div className="card-footer-pagination">
                <Pagination
                  page={currentLowAttendancePage}
                  totalPages={lowAttendancePagination.totalPages}
                  setPage={setCurrentLowAttendancePage}
                />
              </div>
            )}
          </div>
        </div>
        }
      </div>

      {/* ================= STYLES ================= */}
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
          --font-weight-normal: 400;
          --font-weight-medium: 500;
          --font-weight-semibold: 600;
          --font-weight-bold: 700;
          --line-height-base: 1.5;
        }

        /* ================= CONTAINER ================= */
        .report-dashboard-container {
          padding: 1.5rem;
          background: linear-gradient(135deg, #f5f7fa 0%, #e8ecf1 100%);
          min-height: 100vh;
          font-family: var(--font-family-base);
          font-size: var(--font-size-base);
          line-height: var(--line-height-base);
          -webkit-font-smoothing: antialiased;
          -moz-osx-font-smoothing: grayscale;
        }

        /* ================= LOADING & ERROR ================= */
        .reports-loading,
        .reports-error {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          min-height: 100vh;
          gap: 1rem;
        }

        .reports-error .error-icon {
          font-size: 4rem;
          color: var(--danger);
        }

        .retry-btn {
          padding: 0.75rem 1.5rem;
          background: var(--primary);
          color: white;
          border: none;
          border-radius: var(--radius-md);
          cursor: pointer;
          font-weight: 600;
          transition: all 0.3s ease;
        }

        .retry-btn:hover {
          background: var(--primary-dark);
          transform: translateY(-2px);
          box-shadow: var(--shadow-md);
        }




        .btn-export {
          background: white;
          color: var(--primary);
        }

        .btn-export:hover {
          background: rgba(255, 255, 255, 0.9);
          transform: translateY(-2px);
          box-shadow: 0 6px 16px rgba(0, 0, 0, 0.2);
        }

      

       

        /* ================= SUMMARY CARDS - CLEAN DESIGN ================= */
        .summary-cards-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
          gap: 1.5rem;
          margin-bottom: 2rem;
        }

        .summary-card {
          display: flex;
          align-items: center;
          gap: 1.25rem;
          padding: 1.5rem;
          background: white;
          border-radius: var(--radius-lg);
          box-shadow: var(--shadow-md);
          transition: all 0.3s ease;
          border-left: 4px solid transparent;
        }

        .summary-card:hover {
          transform: translateY(-4px);
          box-shadow: var(--shadow-lg);
        }

        .summary-card.warning {
          border-left-color: var(--warning);
        }

        .card-icon-wrapper {
          width: 64px;
          height: 64px;
          border-radius: var(--radius-md);
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 1.75rem;
          color: white;
          flex-shrink: 0;
        }

        .card-icon-wrapper.primary {
          background: var(--primary);
        }
        .card-icon-wrapper.success {
          background: var(--success);
        }
        .card-icon-wrapper.info {
          background: var(--info);
        }
        .card-icon-wrapper.warning {
          background: var(--warning);
        }

        .card-content {
          flex: 1;
        }

        .card-content h3 {
          margin: 0;
          font-size: var(--font-size-2xl);
          color: var(--primary);
          font-weight: var(--font-weight-bold);
          line-height: var(--line-height-base);
          font-family: var(--font-family-base);
        }

        .card-content p {
          margin: 0.375rem 0 0;
          font-size: var(--font-size-sm);
          color: var(--text-secondary);
          font-weight: var(--font-weight-medium);
          font-family: var(--font-family-base);
        }

        /* ================= TAB NAVIGATION ================= */
        .report-tabs {
          display: flex;
          flex-wrap: wrap;
          gap: 0.5rem;
          margin-bottom: 1.5rem;
          background: white;
          padding: 0.75rem;
          border-radius: var(--radius-lg);
          box-shadow: var(--shadow-sm);
        }

        .tab-btn {
          padding: 0.6rem 1.25rem;
          border: 2px solid transparent;
          border-radius: var(--radius-md);
          background: transparent;
          color: var(--text-secondary);
          font-size: var(--font-size-sm);
          font-weight: var(--font-weight-semibold);
          cursor: pointer;
          transition: all 0.2s ease;
          white-space: nowrap;
        }

        .tab-btn:hover {
          background: rgba(15, 58, 74, 0.06);
          color: var(--primary);
          border-color: rgba(15, 58, 74, 0.15);
        }

        .tab-btn--active {
          background: var(--primary);
          color: white;
          border-color: var(--primary);
        }

        .tab-btn--active:hover {
          background: var(--primary-dark);
          border-color: var(--primary-dark);
          color: white;
        }

        .tab-content {
          min-height: 400px;
        }

        @media (max-width: 480px) {
          .tab-btn {
            flex: 1 1 100%;
            text-align: center;
          }
        }

        /* ================= REPORTS GRID ================= */
        .reports-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(min(100%, 350px), 1fr));
          gap: 1.5rem;
        }

        /* ================= CARD STYLES - ENTERPRISE ================= */
        .report-card {
          background: white;
          border-radius: var(--radius-lg);
          box-shadow: var(--shadow-md);
          overflow: hidden;
          transition: all 0.3s ease;
        }

        .report-card:hover {
          box-shadow: var(--shadow-lg);
          transform: translateY(-2px);
        }

        .card-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 1.25rem 1.5rem;
          border-bottom: 2px solid rgba(61, 181, 230, 0.2);
          background: linear-gradient(135deg, rgba(15, 58, 74, 0.03) 0%, rgba(12, 45, 58, 0.05) 100%);
        }

        .card-title-wrapper {
          display: flex;
          align-items: center;
          gap: 0.875rem;
        }

        .card-icon {
          font-size: 1.35rem;
          color: var(--primary);
        }

        .card-header h3 {
          margin: 0;
          font-size: var(--font-size-lg);
          color: var(--primary);
          font-weight: var(--font-weight-bold);
          font-family: var(--font-family-base);
        }

        .view-all-link {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          color: var(--accent);
          text-decoration: none;
          font-size: var(--font-size-sm);
          font-weight: var(--font-weight-semibold);
          transition: all var(--transition-base);
          font-family: var(--font-family-base);
        }

        .view-all-link:hover {
          color: var(--primary);
          transform: translateX(2px);
        }

        .card-body {
          padding: 1.5rem;
        }

        /* ================= TABLE - ENTERPRISE DESIGN ================= */
        .table-responsive {
          overflow-x: auto;
          border-radius: var(--radius-sm);
        }

        .data-table {
          width: 100%;
          border-collapse: collapse;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
        }

        .data-table th {
          padding: 1rem 1.25rem;
          text-align: left;
          font-weight: 700;
          font-size: 0.8rem;
          text-transform: uppercase;
          letter-spacing: 0.5px;
          color: var(--primary);
          background: rgba(15, 58, 74, 0.03);
          border-bottom: 2px solid rgba(61, 181, 230, 0.2);
          white-space: nowrap;
        }

        .data-table td {
          padding: 1rem 1.25rem;
          color: var(--text-primary);
          font-size: 0.9rem;
          border-bottom: 1px solid var(--border-light);
          vertical-align: middle;
        }

        .data-table tbody tr {
          transition: all 0.2s ease;
        }

        .data-table tbody tr:hover {
          background: rgba(61, 181, 230, 0.04);
        }

        .student-name {
          font-weight: var(--font-weight-semibold);
          color: var(--primary);
          font-size: var(--font-size-base);
          font-family: var(--font-family-base);
          letter-spacing: 0.3px;
          -webkit-font-smoothing: antialiased;
          -moz-osx-font-smoothing: grayscale;
        }

        .text-success {
          color: var(--success) !important;
          font-weight: 600;
        }

        .text-danger {
          color: var(--danger) !important;
          font-weight: 600;
        }

        /* ================= STATUS BADGES ================= */
        .status-badge {
          padding: 0.375rem 0.875rem;
          border-radius: 20px;
          font-size: 0.75rem;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.5px;
          display: inline-block;
        }

        .badge-paid {
          background: rgba(40, 167, 69, 0.12);
          color: var(--success);
        }

        .badge-partial {
          background: rgba(255, 193, 7, 0.12);
          color: #b8860b;
        }

        .badge-due {
          background: rgba(220, 53, 69, 0.12);
          color: var(--danger);
        }

        .badge-warning {
          background: rgba(255, 193, 7, 0.12);
          color: #b8860b;
        }

        .badge-critical {
          background: rgba(220, 53, 69, 0.12);
          color: var(--danger);
        }

        /* ================= ADMISSION STATS ================= */
        .stats-grid {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 0.75rem;
          margin-bottom: 1.25rem;
        }

        .stat-box {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          padding: 0.75rem;
          background: #f8f9fa;
          border-radius: 8px;
        }

        .stat-icon {
          font-size: 1.25rem;
        }

        .stat-icon.approved {
          color: #28a745;
        }
        .stat-icon.pending {
          color: #ffc107;
        }
        .stat-icon.rejected {
          color: #dc3545;
        }
        .stat-icon.total {
          color: #17a2b8;
        }

        .stat-box > div {
          display: flex;
          flex-direction: column;
        }

        .stat-value {
          font-size: 1.25rem;
          font-weight: 700;
          color: #1a4b6d;
        }

        .stat-label {
          font-size: 0.75rem;
          color: #6c757d;
        }

        .stat-percentage {
          font-size: 0.75rem;
          font-weight: 600;
          color: #1a4b6d;
        }

        /* ================= PAYMENT OVERVIEW ================= */
        .payment-overview {
          display: grid;
          grid-template-columns: repeat(2, 1fr);
          gap: 1rem;
          margin-bottom: 1.5rem;
        }

        .payment-stat {
          padding: 1rem;
          background: #f8f9fa;
          border-radius: 8px;
          text-align: center;
        }

        .payment-stat.collected {
          background: #d4edda;
        }

        .payment-stat.pending {
          background: #fff3cd;
        }

        .payment-stat.rate {
          background: #d1ecf1;
        }

        .payment-label {
          display: block;
          font-size: 0.75rem;
          color: #6c757d;
          margin-bottom: 0.5rem;
        }

        .payment-value {
          display: block;
          font-size: 1.1rem;
          font-weight: 700;
          color: #1a4b6d;
        }

        /* ================= CHART CONTAINER ================= */
        .chart-container {
          margin-top: 1.5rem;
          aspect-ratio: 16 / 9;
          min-height: 250px;
        }

        /* ================= ATTENDANCE STATS ================= */
        .attendance-stats {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 1rem;
          margin-bottom: 1.5rem;
        }

        .stat-item {
          text-align: center;
          padding: 1rem;
          background: #f8f9fa;
          border-radius: 8px;
        }

        .stat-item .stat-label {
          display: block;
          font-size: 0.85rem;
          color: #6c757d;
          margin-bottom: 0.5rem;
        }

        .stat-item .stat-value {
          display: block;
          font-size: 1.5rem;
          font-weight: 700;
          color: #1a4b6d;
        }

        .stat-item .stat-value.large {
          font-size: 2rem;
          color: #28a745;
        }

        /* ================= FILTERS ================= */
        .filters-row {
          display: flex;
          gap: 1rem;
          margin-bottom: 1.5rem;
          flex-wrap: wrap;
        }

        .filter-group {
          flex: 1;
          min-width: min(100%, 280px);
          position: relative;
        }

        .filter-icon {
          position: absolute;
          left: 12px;
          top: 50%;
          transform: translateY(-50%);
          color: #6c757d;
        }

        .search-input {
          width: 100%;
          padding: 0.75rem 1rem 0.75rem 2.5rem;
          border: 2px solid #e9ecef;
          border-radius: 8px;
          font-size: 0.9rem;
          transition: border-color 0.3s ease;
        }

        .search-input:focus {
          outline: none;
          border-color: #1a4b6d;
        }

        .filter-select,
        .filter-select-small {
          padding: 0.75rem 1rem;
          border: 2px solid #e9ecef;
          border-radius: 8px;
          font-size: 0.9rem;
          cursor: pointer;
          background: white;
          transition: border-color 0.3s ease;
        }

        .filter-select:focus,
        .filter-select-small:focus {
          outline: none;
          border-color: #1a4b6d;
        }

        .results-count {
          padding: 0.75rem 1rem;
          background: #f8f9fa;
          border-radius: 8px;
          font-size: 0.875rem;
          font-weight: 600;
          color: #1a4b6d;
          margin-bottom: 1rem;
        }

        // .card-footer-pagination {
        //   padding: 1.25rem 1.5rem;
        //   background: linear-gradient(135deg, #f8f9fa 0%, #e9ecef 100%);
        //   border-top: 1px solid #e9ecef;
        //   display: flex;
        //   justify-content: center;
        //   align-items: center;
        //   margin: 0 -1.5rem -1.5rem;
        // }

        .btn-filter {
          padding: 0.75rem 1.25rem;
          background: #f8f9fa;
          border: 2px solid #1a4b6d;
          color: #1a4b6d;
          border-radius: 8px;
          cursor: pointer;
          font-weight: 600;
          display: flex;
          align-items: center;
          gap: 0.5rem;
          transition: all 0.3s ease;
        }

        .btn-filter:hover {
          background: #1a4b6d;
          color: white;
        }

        /* ================= TABLE ================= */
        .table-responsive {
          overflow-x: auto;
        }

        .data-table {
          width: 100%;
          border-collapse: collapse;
        }

        .data-table th,
        .data-table td {
          padding: 1rem;
          text-align: left;
          border-bottom: 1px solid #e9ecef;
        }

        .data-table th {
          background: #f8f9fa;
          font-weight: 700;
          color: #1a4b6d;
          font-size: 0.85rem;
          text-transform: uppercase;
        }

        .data-table tbody tr:hover {
          background: #f8f9fa;
        }

        .student-name {
          font-weight: 600;
          color: #1a4b6d;
        }

        .text-success {
          color: #28a745;
          font-weight: 600;
        }

        .text-danger {
          color: #dc3545;
          font-weight: 600;
        }

        /* ================= STATUS BADGES ================= */
        .status-badge {
          padding: 0.35rem 0.75rem;
          border-radius: 20px;
          font-size: 0.75rem;
          font-weight: 700;
          text-transform: uppercase;
        }

        .badge-paid {
          background: #d4edda;
          color: #155724;
        }

        .badge-partial {
          background: #fff3cd;
          color: #856404;
        }

        .badge-due {
          background: #f8d7da;
          color: #721c24;
        }

        .badge-warning {
          background: #fff3cd;
          color: #856404;
        }

        .badge-critical {
          background: #f8d7da;
          color: #721c24;
        }

        /* ================= ATTENDANCE BAR ================= */
        .attendance-bar-wrapper {
          width: 100%;
          height: 8px;
          background: #e9ecef;
          border-radius: 4px;
          overflow: hidden;
          margin-bottom: 0.5rem;
        }

        .attendance-bar {
          height: 100%;
          border-radius: 4px;
          transition: width 0.5s ease;
        }

        .attendance-bar.warning {
          background: #ffc107;
        }

        .attendance-bar.critical {
          background: #dc3545;
        }

        .attendance-percentage {
          font-size: 0.85rem;
          font-weight: 600;
        }

        .critical-row {
          background: #fff5f5 !important;
        }

        .btn-action {
          padding: 0.5rem 1rem;
          background: #1a4b6d;
          color: white;
          border: none;
          border-radius: 6px;
          cursor: pointer;
          font-size: 0.85rem;
          display: flex;
          align-items: center;
          gap: 0.5rem;
          transition: all 0.3s ease;
        }

        .btn-action:hover {
          background: #2d6f8f;
        }

        /* ================= ANIMATIONS ================= */
        .fade-in {
          animation: fadeIn 0.6s ease forwards;
        }

        .fade-in-up {
          animation: fadeInUp 0.6s ease forwards;
          opacity: 0;
        }

        .fade-in-up:nth-child(1) {
          animation-delay: 0.1s;
        }
        .fade-in-up:nth-child(2) {
          animation-delay: 0.2s;
        }
        .fade-in-up:nth-child(3) {
          animation-delay: 0.3s;
        }
        .fade-in-up:nth-child(4) {
          animation-delay: 0.4s;
        }
        .fade-in-up:nth-child(5) {
          animation-delay: 0.5s;
        }

        @keyframes fadeIn {
          from {
            opacity: 0;
          }
          to {
            opacity: 1;
          }
        }

        @keyframes fadeInUp {
          from {
            opacity: 0;
            transform: translateY(30px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

 /* ================= RESPONSIVE ================= */

/* ================= TABLET ================= */
@media (min-width: 769px) and (max-width: 1024px) {

  .report-dashboard-container {
    padding: 1.25rem;
  }

  /* Header */
  .dashboard-header {
    padding: 1.5rem;
    gap: 1.25rem;
    margin-bottom: 1.5rem;
  }

  .header-content {
    gap: 1rem;
    min-width: 0;
  }

  .header-icon-wrapper {
    width: 56px;
    height: 56px;
    font-size: 1.6rem;
    flex-shrink: 0;
  }

  .dashboard-title {
    font-size: 1.65rem;
    line-height: 1.25;
  }

  .dashboard-subtitle {
    font-size: 0.9rem;
    line-height: 1.45;
  }

  .header-actions {
    flex-shrink: 0;
  }

  .btn-refresh {
    padding: 0.7rem 1rem;
    white-space: nowrap;
  }


  /* Summary Cards */
  .summary-cards-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1rem;
    margin-bottom: 1.5rem;
  }

  .summary-card {
    padding: 1.15rem;
    gap: 1rem;
  }

  .card-icon-wrapper {
    width: 56px;
    height: 56px;
    font-size: 1.5rem;
  }

  .card-content h3 {
    font-size: 1.35rem;
  }

  .card-content p {
    font-size: 0.85rem;
  }


  /* Tabs */
  .report-tabs {
    flex-wrap: nowrap;
    overflow-x: auto;
    gap: 0.4rem;
    padding: 0.6rem;
    margin-bottom: 1.25rem;
    scrollbar-width: thin;
  }

  .tab-btn {
    flex: 0 0 auto;
    padding: 0.6rem 0.9rem;
    font-size: 0.82rem;
  }


  /* Report Cards */
  .card-header {
    padding: 1rem 1.25rem;
  }

  .card-body {
    padding: 1.25rem;
  }

  .card-header h3 {
    font-size: 1rem;
  }

  .card-icon {
    font-size: 1.2rem;
  }


  /* Charts */
  .chart-container {
    min-height: 260px;
    aspect-ratio: 16 / 10;
  }


  /* Filters */
  .filters-row {
    gap: 0.75rem;
  }

  .filter-group {
    min-width: 220px;
  }
}


/* ================= MOBILE ================= */
@media (max-width: 768px) {

  .report-dashboard-container {
    padding: 0.75rem;
  }


  /* ================= DASHBOARD HEADER ================= */

  .dashboard-header {
    flex-direction: column;
    align-items: stretch;
    gap: 1rem;
    padding: 1.25rem;
    margin-bottom: 1.25rem;
    border-radius: 14px;
    text-align: left;
  }

  .header-content {
    display: flex;
    flex-direction: row;
    align-items: flex-start;
    gap: 0.85rem;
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
    font-size: 1.35rem;
    line-height: 1.25;
    margin: 0;
  }

  .dashboard-subtitle {
    font-size: 0.82rem;
    line-height: 1.45;
    margin-top: 0.4rem;
  }

  .header-actions {
    width: 100%;
  }

  .btn-refresh {
    width: 100%;
    justify-content: center;
    min-height: 44px;
    padding: 0.7rem 1rem;
    font-size: 0.88rem;
  }


  /* ================= SUMMARY CARDS ================= */

  .summary-cards-grid {
    grid-template-columns: 1fr;
    gap: 0.85rem;
    margin-bottom: 1.25rem;
  }

  .summary-card {
    min-height: 96px;
    padding: 1rem;
    gap: 1rem;
    border-radius: 14px;
  }

  .card-icon-wrapper {
    width: 58px;
    height: 58px;
    min-width: 58px;
    font-size: 1.45rem;
    border-radius: 11px;
  }

  .card-content {
    min-width: 0;
  }

  .card-content h3 {
    font-size: 1.3rem;
    line-height: 1.25;
    overflow-wrap: anywhere;
  }

  .card-content p {
    font-size: 0.82rem;
    margin-top: 0.3rem;
  }


  /* ================= TABS ================= */

  .report-tabs {
    display: flex;
    flex-wrap: nowrap;
    overflow-x: auto;
    gap: 0.45rem;
    padding: 0.55rem;
    margin-bottom: 1rem;
    border-radius: 12px;

    scrollbar-width: none;
    -ms-overflow-style: none;
  }

  .report-tabs::-webkit-scrollbar {
    display: none;
  }

  .tab-btn {
    flex: 0 0 auto;
    padding: 0.6rem 0.85rem;
    font-size: 0.78rem;
    white-space: nowrap;
    border-width: 1px;
  }


  /* ================= REPORT CARD ================= */

  .report-card {
    border-radius: 14px;
  }

  .card-header {
    flex-direction: column;
    align-items: flex-start;
    gap: 0.75rem;
    padding: 1rem;
  }

  .card-title-wrapper {
    width: 100%;
    gap: 0.65rem;
  }

  .card-header h3 {
    font-size: 1rem;
    line-height: 1.3;
  }

  .card-icon {
    font-size: 1.15rem;
    flex-shrink: 0;
  }

  .card-header > div:last-child {
    width: 100%;
  }

  .card-body {
    padding: 1rem;
  }


  /* ================= STATISTICS ================= */

  .stats-grid,
  .payment-overview,
  .attendance-stats {
    grid-template-columns: 1fr;
    gap: 0.75rem;
  }

  .stat-box {
    padding: 0.9rem;
  }

  .stat-item {
    padding: 0.85rem;
  }

  .stat-item .stat-value.large {
    font-size: 1.7rem;
  }


  /* ================= FILTERS ================= */

  .filters-row {
    flex-direction: column;
    gap: 0.7rem;
    margin-bottom: 1rem;
  }

  .filter-group {
    width: 100%;
    min-width: 100%;
  }

  .search-input,
  .filter-select,
  .filter-select-small {
    width: 100%;
    min-height: 44px;
    box-sizing: border-box;
  }


  /* ================= TABLE ================= */

  .table-responsive {
    width: 100%;
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
  }

  .data-table {
    min-width: 650px;
  }

  .data-table th,
  .data-table td {
    padding: 0.7rem 0.65rem;
    font-size: 0.8rem;
    white-space: nowrap;
  }


  /* ================= CHARTS ================= */

  .chart-container {
    width: 100%;
    height: 260px;
    min-height: 260px;
    aspect-ratio: auto;
    margin-top: 1rem;
  }
}


/* ================= SMALL MOBILE ================= */
@media (max-width: 480px) {

  .report-dashboard-container {
    padding: 0.6rem;
  }


  /* Header */
  .dashboard-header {
    padding: 1rem;
    border-radius: 13px;
    gap: 0.85rem;
  }

  .header-content {
    gap: 0.7rem;
  }

  .header-icon-wrapper {
    width: 44px;
    height: 44px;
    min-width: 44px;
    font-size: 1.2rem;
  }

  .dashboard-title {
    font-size: 1.2rem;
    line-height: 1.25;
  }

  .dashboard-subtitle {
    font-size: 0.76rem;
    line-height: 1.45;
  }


  /* Summary */
  .summary-cards-grid {
    gap: 0.7rem;
  }

  .summary-card {
    min-height: 82px;
    padding: 0.85rem;
    gap: 0.8rem;
  }

  .card-icon-wrapper {
    width: 50px;
    height: 50px;
    min-width: 50px;
    font-size: 1.25rem;
  }

  .card-content h3 {
    font-size: 1.15rem;
  }

  .card-content p {
    font-size: 0.76rem;
  }


  /* Tabs */
  .report-tabs {
    padding: 0.45rem;
    gap: 0.35rem;
  }

  .tab-btn {
    padding: 0.55rem 0.7rem;
    font-size: 0.72rem;
  }


  /* Cards */
  .card-header {
    padding: 0.85rem;
  }

  .card-body {
    padding: 0.85rem;
  }

  .card-header h3 {
    font-size: 0.92rem;
  }


  /* Charts */
  .chart-container {
    height: 220px;
    min-height: 220px;
  }


  /* Tables */
  .data-table th,
  .data-table td {
    padding: 0.65rem 0.55rem;
    font-size: 0.76rem;
  }
}

@media (max-width: 600px) {
  .payment-table-card .card-header {
    gap: 0.6rem;
  }

  .payment-table-card .card-title-wrapper {
    min-width: 0;
  }

  .payment-table-card .payment-export-actions,
  .payment-table-card .payment-export-actions .export-buttons {
    width: 100%;
    justify-content: flex-start;
  }

  .payment-table-card .payment-export-actions .export-buttons {
    display: flex !important;
    flex-direction: row !important;
    gap: 0.5rem;
  }

  .payment-table-card .payment-export-actions .btn-export {
    width: auto;
    min-height: 36px;
    padding: 0.45rem 0.7rem;
  }

  .payment-table-card .card-body {
    min-width: 0;
    padding: 0.75rem;
  }

  .payment-table-card .filters-row {
    gap: 0.55rem;
  }

  .payment-table-card .filter-group,
  .payment-table-card .filter-select {
    min-width: 0;
  }

  .payment-table-card .results-count {
    margin-bottom: 0.65rem;
    padding: 0.6rem 0.75rem;
  }

  .payment-table-card .table-responsive {
    width: 100%;
    overflow-x: hidden;
  }

  .payment-table-card .data-table {
    width: 100%;
    min-width: 0;
    table-layout: fixed;
  }

  .payment-table-card .data-table thead {
    display: none;
  }

  .payment-table-card .data-table tbody tr:not(.payment-details-row) {
    display: block;
    margin: 0 0 0.65rem;
    padding: 0.35rem 0.7rem;
    border: 1px solid #e3eaf0;
    border-radius: 10px;
    background: #fff;
    box-shadow: 0 2px 6px rgba(15, 58, 74, 0.06);
  }

  .payment-table-card .data-table tbody tr:not(.payment-details-row) td {
    display: grid;
    grid-template-columns: minmax(88px, 34%) minmax(0, 1fr);
    align-items: center;
    gap: 0.5rem;
    width: 100%;
    box-sizing: border-box;
    padding: 0.55rem 0;
    border-bottom: 1px solid #edf2f6;
    font-size: 0.8rem;
    white-space: normal;
    overflow-wrap: anywhere;
  }

  .payment-table-card .data-table tbody tr:not(.payment-details-row) td::before {
    content: attr(data-label);
    color: #64748b;
    font-size: 0.68rem;
    font-weight: 700;
  }

  .payment-table-card .data-table tbody tr:not(.payment-details-row) td:last-child {
    border-bottom: 0;
  }

  .payment-table-card .data-table tbody tr:not(.payment-details-row) td > div {
    min-width: 0;
    flex-wrap: wrap;
  }

  .payment-table-card .data-table tbody tr.payment-details-row {
    display: block;
    margin: -0.5rem 0 0.75rem;
  }

  .payment-table-card .payment-details-row > td {
    display: block;
    width: 100%;
    box-sizing: border-box;
    overflow-x: auto;
  }

  .payment-table-card .fee-records-table {
    min-width: 480px;
  }
}

@media (max-width: 360px) {
  .payment-table-card .card-body {
    padding: 0.6rem;
  }

  .payment-table-card .data-table tbody tr:not(.payment-details-row) td {
    grid-template-columns: minmax(0, 1fr);
    gap: 0.25rem;
    font-size: 0.78rem;
  }

  .payment-table-card .data-table tbody tr:not(.payment-details-row) td::before {
    font-size: 0.66rem;
  }

  .payment-table-card .payment-export-actions .btn-export {
    min-width: 0;
    padding: 0.4rem 0.5rem;
    font-size: 0.72rem;
  }
}

.report-dashboard-container {
  box-sizing: border-box;
  padding: 1rem 1.5rem 1.5rem;
  background: linear-gradient(135deg, #f7fafb 0%, #edf3f5 100%);
}
.report-dashboard-container .report-tabs,
.report-dashboard-container .tab-content,
.report-dashboard-container .report-card,
.report-dashboard-container .summary-cards-grid,
.report-dashboard-container .summary-card,
.report-dashboard-container .chart-container,
.report-dashboard-container .filters-row,
.report-dashboard-container .filter-group,
.report-dashboard-container .filter-select,
.report-dashboard-container .search-input,
.report-dashboard-container .results-count,
.report-dashboard-container .card-footer-pagination,
.report-dashboard-container .data-table,
.report-dashboard-container .empty-state {
  box-sizing: border-box;
}
.report-dashboard-container > .standard-page-header {
  margin-bottom: 1.15rem;
}
.report-dashboard-container .reports-refresh-button {
  min-height: 44px;
  padding: 0.65rem 1rem;
  border: 1px solid rgba(255, 255, 255, 0.35);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
  box-shadow: none;
  transition: background 0.2s ease, transform 0.2s ease;
  font-weight: 600;
  
}
.report-dashboard-container .reports-refresh-button:hover {
  transform: translateY(-1px);
  background: rgba(255, 255, 255, 0.2);
}
.report-dashboard-container .summary-cards-grid {
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 1rem;
  margin-bottom: 1.15rem;
}
.report-dashboard-container .summary-card {
  min-width: 0;
  min-height: 106px;
  gap: 1rem;
  padding: 1.1rem;
  border: 1px solid #e1e9ed;
  border-left: 3px solid rgba(15, 58, 74, 0.18);
  border-radius: 14px;
  box-shadow: 0 4px 14px rgba(15, 58, 74, 0.055);
}
.report-dashboard-container .summary-card.warning {
  border-left-color: #e6b23c;
}
.report-dashboard-container .summary-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 8px 18px rgba(15, 58, 74, 0.09);
}
.report-dashboard-container .card-icon-wrapper {
  width: 48px;
  height: 48px;
  border-radius: 13px;
  font-size: 1.25rem;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.2);
}
.report-dashboard-container .card-content {
  min-width: 0;
}
.report-dashboard-container .card-content h3 {
  font-size: clamp(1.15rem, 1.7vw, 1.55rem);
  line-height: 1.2;
  overflow-wrap: anywhere;
}
.report-dashboard-container .card-content p {
  margin-top: 0.25rem;
  line-height: 1.35;
}
.report-dashboard-container .report-tabs {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 0.35rem;
  margin-bottom: 1rem;
  padding: 0.45rem;
  border: 1px solid #e0e8ec;
  border-radius: 13px;
  background: #fff;
  box-shadow: 0 3px 12px rgba(15, 58, 74, 0.045);
}
.report-dashboard-container .tab-btn {
  min-width: 0;
  padding: 0.65rem 0.55rem;
  border: 1px solid transparent;
  border-radius: 9px;
  font-size: 0.86rem;
}
.report-dashboard-container .tab-btn:focus-visible {
  outline: 3px solid #6bb5c8;
  outline-offset: 2px;
}
.report-dashboard-container .tab-content {
  min-height: 0;
}
.report-dashboard-container .report-card {
  border: 1px solid #e0e8ec;
  border-radius: 15px;
  box-shadow: 0 5px 18px rgba(15, 58, 74, 0.06);
}
.report-dashboard-container .report-card:hover {
  transform: none;
  box-shadow: 0 7px 21px rgba(15, 58, 74, 0.075);
}
.report-dashboard-container .card-header {
  padding: 1rem 1.25rem;
  border-bottom: 1px solid #e4ecef;
  background: linear-gradient(135deg, #f8fbfc 0%, #f1f7f8 100%);
}
.report-dashboard-container .card-title-wrapper {
  gap: 0.7rem;
  min-width: 0;
}
.report-dashboard-container .card-icon {
  color: #17637b;
}
.report-dashboard-container .card-header h3 {
  font-size: 1.05rem;
}
.report-dashboard-container .card-body {
  padding: 1.25rem;
}
.report-dashboard-container .stats-grid {
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.75rem;
}
.report-dashboard-container .stat-box,
.report-dashboard-container .payment-stat,
.report-dashboard-container .stat-item {
  min-width: 0;
  padding: 0.85rem 1rem;
  border: 1px solid #e5ecef;
  border-radius: 11px;
  background: #f8fafb;
}
.report-dashboard-container .payment-stat.collected {
  background: #f0f8f3;
  border-color: #d7eadc;
}
.report-dashboard-container .payment-stat.pending {
  background: #fff9eb;
  border-color: #f1e4c2;
}
.report-dashboard-container .payment-stat.rate {
  background: #eff8fa;
  border-color: #d6e9ed;
}
.report-dashboard-container .payment-overview {
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.75rem;
  margin-bottom: 0.75rem;
}
.report-dashboard-container .attendance-stats {
  gap: 0.75rem;
  margin-bottom: 0.75rem;
}
.report-dashboard-container .chart-container {
  width: 100%;
  height: 300px;
  min-height: 0;
  margin-top: 0.75rem;
  aspect-ratio: auto;
}
.report-dashboard-container .chart-container > .recharts-responsive-container {
  height: 300px !important;
}
.report-dashboard-container .filters-row {
  display: grid;
  grid-template-columns: minmax(240px, 1.5fr) repeat(2, minmax(160px, 1fr));
  gap: 0.75rem;
  margin-bottom: 0.85rem;
}
.report-dashboard-container .filter-group {
  width: 100%;
  min-width: 0;
}
.report-dashboard-container .filter-icon {
  left: 14px;
  color: #718493;
}
.report-dashboard-container .search-input,
.report-dashboard-container .filter-select,
.report-dashboard-container .filter-select-small {
  min-height: 44px;
  padding: 0.65rem 0.85rem;
  border: 1px solid #dce6eb;
  border-radius: 9px;
  background-color: #fff;
  color: #2b4653;
  font-size: 0.88rem;
}
.report-dashboard-container .search-input {
  padding-left: 2.5rem;
}
.report-dashboard-container .search-input:focus,
.report-dashboard-container .filter-select:focus,
.report-dashboard-container .filter-select-small:focus {
  border-color: #4a91a6;
  box-shadow: 0 0 0 3px rgba(23, 99, 123, 0.11);
}
.report-dashboard-container .results-count {
  width: fit-content;
  margin: 0 0 0.75rem;
  padding: 0.5rem 0.75rem;
  border: 1px solid #deeaee;
  border-radius: 8px;
  background: #f4f9fa;
  color: #345b69;
  font-size: 0.82rem;
}
.report-dashboard-container .table-responsive {
  border: 1px solid #e2e9ed;
  border-radius: 10px;
}
.report-dashboard-container .data-table th {
  padding: 0.8rem 1rem;
  border-bottom: 1px solid #dce7eb;
  background: #f4f8f9;
  color: #315564;
  font-size: 0.75rem;
  letter-spacing: 0.04em;
}
.report-dashboard-container .data-table td {
  padding: 0.8rem 1rem;
  border-bottom-color: #edf1f3;
  font-size: 0.86rem;
}
.report-dashboard-container .data-table tbody tr:nth-child(even) {
  background: #fcfdfe;
}
.report-dashboard-container .data-table tbody tr:hover {
  background: #f2f8fa;
}
.report-dashboard-container .payment-empty-cell {
  padding: 0 !important;
}
.report-dashboard-container .payment-table-card .payment-empty-cell {
  display: block !important;
}
.report-dashboard-container .payment-empty-state {
  min-height: 140px;
  padding: 1.5rem;
  color: #657b87;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.65rem;
  text-align: center;
}
.report-dashboard-container .payment-empty-state svg {
  color: #398198;
}
.report-dashboard-container .card-footer-pagination {
  justify-content: center;
  margin: 0.85rem 0 0;
  padding: 0.75rem 0.5rem 0;
  border-top: 1px solid #e8eef1;
  background: transparent;
}
.report-dashboard-container .empty-state.report-empty-state {
  min-height: 220px;
  padding: 2rem 1.25rem !important;
  border: 1px dashed #d4e1e6;
  border-radius: 13px;
  background: linear-gradient(135deg, #fbfdfe 0%, #f5f9fa 100%);
}
.report-dashboard-container .report-empty-icon {
  margin-bottom: 0.65rem !important;
  color: #b38a2c !important;
  font-size: 2.25rem !important;
}
.report-dashboard-container .report-empty-title {
  margin: 0 0 0.4rem;
  color: #244653;
  font-size: 1.1rem;
}
.report-dashboard-container .report-empty-description {
  width: 100%;
  max-width: 480px;
  margin: 0 auto;
  color: #657b87 !important;
  font-size: 0.88rem;
  line-height: 1.5;
  text-align: center;
}
@media (max-width: 1024px) {
  .report-dashboard-container .summary-cards-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .report-dashboard-container .stats-grid,
  .report-dashboard-container .payment-overview {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .report-dashboard-container .filters-row {
    grid-template-columns: minmax(0, 1fr) repeat(2, minmax(150px, 0.75fr));
  }
  .report-dashboard-container .chart-container,
  .report-dashboard-container .chart-container > .recharts-responsive-container {
    height: 280px !important;
  }
}
@media (max-width: 768px) {
  .report-dashboard-container {
    padding: 0.75rem;
  }
  .report-dashboard-container .report-tabs {
    display: flex;
    flex-wrap: nowrap;
    overflow-x: auto;
    scrollbar-width: thin;
    -webkit-overflow-scrolling: touch;
  }
  .report-dashboard-container .tab-btn {
    flex: 0 0 auto;
    padding: 0.6rem 0.85rem;
  }
  .report-dashboard-container .filters-row {
    grid-template-columns: minmax(0, 1fr);
  }
  .report-dashboard-container .filter-group,
  .report-dashboard-container .filter-select,
  .report-dashboard-container .search-input {
    width: 100%;
  }
  .report-dashboard-container .chart-container,
  .report-dashboard-container .chart-container > .recharts-responsive-container {
    height: 260px !important;
  }
}
@media (max-width: 480px) {
  .report-dashboard-container {
    padding: 0.6rem;
  }
  .report-dashboard-container .summary-cards-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.65rem;
    margin-bottom: 0.85rem;
  }
  .report-dashboard-container .summary-card {
    min-height: 88px;
    padding: 0.75rem;
    gap: 0.65rem;
    border-radius: 11px;
  }
  .report-dashboard-container .card-icon-wrapper {
    width: 38px;
    height: 38px;
    min-width: 38px;
    border-radius: 10px;
    font-size: 1rem;
  }
  .report-dashboard-container .card-content h3 {
    font-size: 1.05rem;
  }
  .report-dashboard-container .card-content p {
    font-size: 0.72rem;
  }
  .report-dashboard-container .stats-grid,
  .report-dashboard-container .payment-overview,
  .report-dashboard-container .attendance-stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .report-dashboard-container .card-body {
    padding: 0.85rem;
  }
}
      `}</style>
    </div>
  );
}