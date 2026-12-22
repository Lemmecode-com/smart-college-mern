import { useContext, useEffect, useState, useRef } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { AuthContext } from "../../../auth/AuthContext";
import api from "../../../api/axios";
import { formatDate, formatDateTime, formatINR, formatNumberIN } from "../../../utils/format";
import Loading from "../../../components/Loading";
import Breadcrumb from "../../../components/Breadcrumb";
import PageHeader from "../../../components/PageHeader";
import ApiError from "../../../components/ApiError";
import ActionIconButton from "../../../components/common/ActionIconButton";
import { logger } from "../../../utils/logger";

import { ToastContainer, toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";

const PAGE_LOAD_TOAST_ID = "student-fees-load";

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

import {
  FaMoneyCheckAlt,
  FaUniversity,
  FaCheckCircle,
  FaTimesCircle,
  FaCreditCard,
  FaUserGraduate,
  FaCalendarAlt,
  FaReceipt,
  FaBell,
  FaArrowLeft,
  FaInfoCircle,
  FaSync,
  FaDownload,
  FaPrint,
  FaExclamationTriangle,
  FaSpinner,
  FaClock,
  FaGraduationCap,
  FaLayerGroup,
  FaIdCard,
  FaEnvelope,
  FaPhoneAlt,
  FaCopy,
} from "react-icons/fa";

export default function StudentFees() {
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();
  const loadTimeoutRef = useRef(null);
  const [toastShown, setToastShown] = useState({
    success: false,
    error: false,
  });
  const [copiedId, setCopiedId] = useState(null);

  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [retryCount, setRetryCount] = useState(0);
  const [isRetrying, setIsRetrying] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [studentProfile, setStudentProfile] = useState(null);

  /* ================= SECURITY ================= */
  if (!user) return <Navigate to="/login" />;
  if (user.role !== "STUDENT") return <Navigate to="/student/dashboard" />;

  /* ================= DATA VALIDATION HELPER ================= */
  const validateFeeDashboard = (data) => {
    const errors = [];

    if (!data) {
      errors.push("Dashboard data is missing");
    } else {
      if (typeof data.totalFee === "undefined")
        errors.push("Total fee is missing");
      if (typeof data.totalPaid === "undefined")
        errors.push("Total paid is missing");
      if (typeof data.totalDue === "undefined")
        errors.push("Total due is missing");
      if (!Array.isArray(data.installments))
        errors.push("Installments array is missing");
      if (!data.course) errors.push("Course information is missing");
    }

    return errors;
  };

  /* ================= FETCH STUDENT PROFILE ================= */
  useEffect(() => {
    const fetchProfile = async () => {
      try {
        const res = await api.get("/students/my-profile");
        if (res.data?.student) {
          setStudentProfile(res.data.student);
        }
      } catch (err) {
        // Continue without profile - use AuthContext data
      }
    };
    fetchProfile();
  }, []);

  /* ================= PRELOAD RAZORPAY SCRIPT ================= */
  useEffect(() => {
    if (typeof window !== "undefined" && !window.Razorpay) {
      const existing = document.querySelector(
        'script[src="https://checkout.razorpay.com/v1/checkout.js"]',
      );
      if (!existing) {
        const script = document.createElement("script");
        script.src = "https://checkout.razorpay.com/v1/checkout.js";
        script.async = true;
        document.body.appendChild(script);
      }
    }
  }, []);

  /* ================= CLEANUP TIMEOUT ================= */
  useEffect(() => {
    return () => {
      if (loadTimeoutRef.current) {
        clearTimeout(loadTimeoutRef.current);
      }
    };
  }, []);

  /* ================= FETCH FEE DASHBOARD ================= */
  const loadFees = async () => {
    // Clear any existing timeout
    if (loadTimeoutRef.current) {
      clearTimeout(loadTimeoutRef.current);
    }

    // Set timeout for 30 seconds
    loadTimeoutRef.current = setTimeout(() => {
      logger.warn("Student fees request timed out", {
        page: "StudentFees",
        role: user?.role,
      });
      setError({
        message:
          "Request timed out. Please check your connection and try again.",
        statusCode: 408,
        errorCode: undefined,
      });
      setLoading(false);
      toast.error("Request timed out. Please try again.", {
        position: "top-right",
        autoClose: 5000,
        icon: <FaExclamationTriangle />,
      });
    }, 30000);

    try {
      setLoading(true);
      setError(null);

      const res = await api.get("/student/payments/my-fee-dashboard");

      if (!res.data) {
        throw new Error("Invalid fee dashboard response");
      }

      // Validate dashboard data
      const validation = validateFeeDashboard(res.data);
      if (validation.length > 0) {
        throw new Error(`Invalid dashboard data: ${validation.join(", ")}`);
      }

      setDashboard(res.data);

      // Page-load success toast removed (requirement 8)

      // Clear timeout on success
      if (loadTimeoutRef.current) {
        clearTimeout(loadTimeoutRef.current);
      }
    } catch (err) {
      // Clear timeout on error
      if (loadTimeoutRef.current) {
        clearTimeout(loadTimeoutRef.current);
      }

      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      const backendMessage = err.response?.data?.message;

      logger.error("Student fees load error:", {
        statusCode,
        errorCode,
        backendMessage,
        page: "StudentFees",
        role: user?.role,
      });

      setError({
        message: "Unable to load fee dashboard. Please try again.",
        statusCode,
        errorCode,
      });

      const isAuthError =
        statusCode === 401 || (errorCode && AUTH_ERROR_CODES.has(errorCode));

      if (!isAuthError && !toastShown.error) {
        toast.error("Unable to load fee dashboard. Please try again.", {
          position: "top-right",
          autoClose: 5000,
          icon: <FaExclamationTriangle />,
        });
        setToastShown({ ...toastShown, error: true });
      }
    } finally {
      setLoading(false);
    }
  };

  // Handle retry action
  const handleRetry = async () => {
    if (retryCount >= 3) return;
    setIsRetrying(true);
    setRetryCount((prev) => prev + 1);
    await loadFees();
    setIsRetrying(false);
  };

  // Handle go back action
  const handleGoBack = () => {
    navigate("/student/dashboard");
  };

  useEffect(() => {
    loadFees();
    return () => {
      toast.dismiss(PAGE_LOAD_TOAST_ID);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ================= CALCULATIONS ================= */
  const progress =
    dashboard?.totalFee > 0
      ? Math.min(
          100,
          Math.round((dashboard.totalPaid / dashboard.totalFee) * 100),
        )
      : dashboard?.totalPaid === 0
        ? 100
        : 0;

  // Check if installment can be paid (previous installments must be paid first)
  const canPayInstallment = (installment) => {
    const order = installment.order || 0;
    if (order <= 1) return true;
    return !dashboard.installments.some(
      (i) => i.order < order && i.status !== "PAID",
    );
  };

  // Copy to clipboard handler
  const copyToClipboard = async (text, id) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      toast.success("Transaction ID copied!", {
        position: "top-right",
        autoClose: 2000,
        icon: <FaCheckCircle />,
      });
      setTimeout(() => setCopiedId(null), 2000);
    } catch (err) {
      toast.error("Failed to copy Transaction ID", {
        position: "top-right",
        autoClose: 2000,
        icon: <FaTimesCircle />,
      });
    }
  };

  const isNearDue = (date) => {
    const dueDate = new Date(date);
    const today = new Date();
    const diffTime = dueDate - today;
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    return diffDays > 0 && diffDays <= 7;
  };

  const getInstallmentStatusColor = (status, dueDate) => {
    if (status === "PAID") return "success";
    if (status === "PENDING") {
      if (new Date(dueDate) < new Date()) return "danger"; // Overdue
      if (isNearDue(dueDate)) return "warning"; // Due soon
      return "info";
    }
    return "secondary";
  };

  /* ================= PAYMENT HANDLER ================= */
  const handleRedirectPayment = (installment) => {
    if (!installment?._id || installment.status !== "PENDING") {
      toast.warning("Invalid payment request", {
        toastId: "payment-warning",
      });
      return;
    }

    // Check if previous installments are paid
    if (!canPayInstallment(installment)) {
      toast.error(
        "Cannot pay this installment. Please pay previous installments first.",
        {
          toastId: "order-error",
        },
      );
      return;
    }

    navigate("/student/make-payment", {
      state: {
        installmentId: installment._id,
        installmentName: installment.name,
        amount: installment.amount,
        dueDate: installment.dueDate,
        order: installment.order || 0,
      },
    });
  };

  /* ================= LOADING STATE ================= */
// Loading State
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
          text="Loading Fee Dashboard..."
        />
      </div>
    </div>
  );
}

  /* ================= ERROR STATE ================= */
  if (error) {
    return (
      <ApiError
        title="Fee Dashboard Error"
        message={
          error.message || "Unable to load fee dashboard. Please try again."
        }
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

  if (!dashboard) {
    return (
      <div className="erp-page erp-viewport-min-100" style={{ background: "linear-gradient(135deg, #f5f7fa 0%, #e8ecf1 100%)" }}>
        <div className="empty-wrapper fade-in">
          <div className="empty-content">
            <FaMoneyCheckAlt className="empty-icon" />
            <h3>No Fee Data Available</h3>
            <p className="empty-message">
              Your fee structure has not been configured yet. Please contact
              your college administration.
            </p>
            <button
              onClick={() => navigate("/student/dashboard")}
              className="back-btn"
            >
              <FaArrowLeft className="me-2" />
              Back to Dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="erp-page erp-viewport-min-100" style={{ background: "linear-gradient(135deg, #f5f7fa 0%, #e8ecf1 100%)" }}>
      <ToastContainer
        position="top-right"
        autoClose={3000}
        hideProgressBar={false}
        newestOnTop
        closeOnClick
        rtl={false}
        pauseOnFocusLoss
        draggable
        pauseOnHover
        theme="colored"
      />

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
                { label: "Dashboard", path: "/student/dashboard" },
                { label: "My Fees" },
              ]}
            />
          </div>
        </div>

      {/* Skip Link for Screen Readers */}
      <a href="#fee-content" className="sr-only sr-only-focusable">
        Skip to fee content
      </a>

        {/* ================= PAGE HEADER ================= */}
        <PageHeader
          icon={FaMoneyCheckAlt}
          title="Fee Management"
          subtitle={
            <>
              <FaGraduationCap className="me-1" aria-hidden="true" />
              {studentProfile?.fullName || user.name || "Student"} |{" "}
              {dashboard.course?.name || "Course"}
            </>
          }
          actions={
            <>
              <button
                onClick={() => navigate("/student/dashboard")}
                // className="btn-back"
                style={{
                    minHeight: "48px",
                    padding: "0 20px",
                    border: "1px solid rgba(255, 255, 255, 0.35)",
                    borderRadius: "12px",
                    background: "rgba(255, 255, 255, 0.12)",
                    color: "#ffffff",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "9px",
                    fontSize: "15px",
                    fontWeight: 600,
                    cursor: "pointer",
                    transition: "all 0.2s ease",       
                }}
                  onMouseEnter={(e) => {
                  e.currentTarget.style.transform = "translateY(-1px)";
                  e.currentTarget.style.boxShadow =
                    "0 4px 10px rgba(20, 27, 41, 0.18)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.transform = "translateY(0)";
                  e.currentTarget.style.boxShadow = "none";
                }}

                aria-label="Back to Dashboard"
              >
                <FaArrowLeft aria-hidden="true" />
                <span >Back</span>
              </button>

              <button
                onClick={() => setShowHelp(!showHelp)}
                
                aria-label={
                  showHelp ? "Close fee dashboard help" : "Show fee dashboard help"
                }
                style={{
                    minHeight: "48px",
                    padding: "0 20px",
                    border: "1px solid rgba(255, 255, 255, 0.35)",
                    borderRadius: "12px",
                    background: "rgba(255, 255, 255, 0.12)",
                    color: "#ffffff",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "9px",
                    fontSize: "15px",
                    fontWeight: 600,
                    cursor: "pointer",
                    transition: "all 0.2s ease",       
                }}
                  onMouseEnter={(e) => {
                  e.currentTarget.style.transform = "translateY(-1px)";
                  e.currentTarget.style.boxShadow =
                    "0 4px 10px rgba(20, 27, 41, 0.18)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.transform = "translateY(0)";
                  e.currentTarget.style.boxShadow = "none";
                }}

                aria-expanded={showHelp}
              >
                <FaInfoCircle aria-hidden="true" />
                <span>Help</span>
              </button>
            </>
          }
        />

      {/* ================= HELP SECTION ================= */}
      {showHelp && (
        <div className="help-section fade-in-up">
          <div className="help-content">
            <div className="help-header">
              <FaInfoCircle className="help-icon" />
              <h4>Fee Dashboard Guide</h4>
              <button className="help-close" onClick={() => setShowHelp(false)}>
                <FaTimesCircle />
              </button>
            </div>
            <div className="help-body">
              <ul>
                <li>
                  <strong>Fee Summary</strong>: Overview of total fees, amount
                  paid, and pending dues
                </li>
                <li>
                  <strong>Progress Bar</strong>: Visual representation of
                  payment completion
                </li>
                <li>
                  <strong>Installments</strong>: Detailed breakdown of payment
                  schedule
                </li>
                <li>
                  <strong>Status Indicators</strong>:
                  <ul className="help-sublist">
                    <li>
                      <span className="badge bg-success">PAID</span> - Payment
                      completed
                    </li>
                    <li>
                      <span className="badge bg-warning">PENDING</span> - Due
                      soon (yellow)
                    </li>
                    <li>
                      <span className="badge bg-danger">PENDING</span> - Overdue
                      (red)
                    </li>
                  </ul>
                </li>
                <li>
                  <strong>Actions</strong>: Pay pending installments or download
                  receipts for paid ones
                </li>
                <li>
                  <FaBell className="text-warning me-1" /> Bell icon indicates
                  payment due within 7 days
                </li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* ================= FEE SUMMARY CARDS ================= */}
      <section className="summary-section" aria-label="Fee summary">
        <div className="summary-grid">
          <FeeSummaryCard
            title="Total Fee"
            amount={dashboard.totalFee}
            icon={<FaUniversity aria-hidden="true" />}
            color="primary"
            subtitle="Complete academic year fee"
            delay="0.1s"
          />
          <FeeSummaryCard
            title="Amount Paid"
            amount={dashboard.totalPaid}
            icon={<FaCheckCircle aria-hidden="true" />}
            color="success"
            subtitle="Successfully paid installments"
            delay="0.2s"
          />
          <FeeSummaryCard
            title="Pending Due"
            amount={dashboard.totalDue}
            icon={<FaTimesCircle aria-hidden="true" />}
            color="danger"
            subtitle="Remaining payment amount"
            delay="0.3s"
          />
          <div
            className={`fee-summary-card scale-on-hover summary-progress ${
              progress === 100 ? "summary-success" : progress > 50 ? "summary-warning" : "summary-info"
            }`}
            style={{ animationDelay: "0.4s" }}
          >
            <div className="summary-card-top">
              <div
                className={`summary-icon-wrap text-${
                  progress === 100 ? "success" : progress > 50 ? "warning" : "info"
                }`}
              >
                <FaCreditCard aria-hidden="true" />
              </div>
              <span
                className={`summary-pill text-${
                  progress === 100 ? "success" : progress > 50 ? "warning" : "info"
                }`}
              >
                Payment Progress
              </span>
            </div>
            <div className="summary-card-body">
              <h6 className="summary-title">Payment Progress</h6>
              <div
                className={`amount text-${
                  progress === 100 ? "success" : progress > 50 ? "warning" : "info"
                }`}
              >
                {progress}%
              </div>
              <div className="subtitle">
                {`${formatNumberIN(dashboard.totalPaid)} of ${formatNumberIN(dashboard.totalFee)} paid`}
              </div>
              <div className="summary-mini-track" aria-hidden="true">
                <span
                  className={`summary-mini-fill ${
                    progress === 100 ? "bg-success" : progress > 50 ? "bg-warning" : "bg-info"
                  }`}
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ================= PROGRESS BAR SECTION ================= */}
      <section
        className="progress-section fade-in-up"
        aria-label="Payment progress"
      >
        <div className="progress-card">
          <div className="progress-header">
            <div className="progress-header-copy">
              <h3>
                <FaCreditCard className="me-2" aria-hidden="true" />
                Payment Progress
              </h3>
              <p>Track overall completion and installment status at a glance.</p>
            </div>
            <span
              className={`progress-badge ${
                progress === 100 ? "is-complete" : "is-active"
              }`}
            >
              {progress === 100 ? "Fully Paid" : "In Progress"}
            </span>
          </div>
          <div className="progress-body">
            <div className="progress-info">
              <div>
                <span className="progress-label">Fee Payment Status</span>
                <div className="progress-subvalue">
                  {formatINR(dashboard.totalPaid)} paid of {formatINR(dashboard.totalFee)}
                </div>
              </div>
              <span
                className={`progress-value ${
                  progress === 100 ? "text-success" : "text-primary"
                }`}
                aria-valuenow={progress}
                aria-valuemin={0}
                aria-valuemax={100}
                role="progressbar"
              >
                {progress}% Complete
              </span>
            </div>
            <div className="progress-bar-wrapper">
              <div
                className={`progress-bar ${
                  progress === 100
                    ? "bg-success"
                    : progress > 75
                      ? "bg-primary"
                      : progress > 50
                        ? "bg-warning"
                        : "bg-info"
                }`}
                role="progressbar"
                aria-valuenow={progress}
                aria-valuemin={0}
                aria-valuemax={100}
                style={{ width: `${progress}%` }}
              />
              <span className="progress-text">{progress}%</span>
            </div>
            <div className="progress-stats">
              <div className="stat-item stat-paid">
                <span className="stat-icon"><FaCheckCircle aria-hidden="true" /></span>
                <div>
                  <strong>{dashboard.installments?.filter((i) => i.status === "PAID").length || 0}</strong>
                  <span>Paid installments</span>
                </div>
              </div>
              <div className="stat-item stat-pending">
                <span className="stat-icon"><FaClock aria-hidden="true" /></span>
                <div>
                  <strong>{dashboard.installments?.filter((i) => i.status === "PENDING").length || 0}</strong>
                  <span>Pending installments</span>
                </div>
              </div>
              <div className="stat-item stat-total">
                <span className="stat-icon"><FaMoneyCheckAlt aria-hidden="true" /></span>
                <div>
                  <strong>{dashboard.installments?.length || 0}</strong>
                  <span>Total installments</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ================= INSTALLMENTS TABLE ================= */}
      <section
        className="installments-section fade-in-up"
        aria-label="Fee installments"
      >
        <div className="installments-card">
          <div className="installments-header">
            <div className="installments-header-copy">
              <h3 id="installments-heading">
                <FaCalendarAlt className="me-2" aria-hidden="true" />
                Fee Installments
              </h3>
              <p>Review due dates, payment status, and available actions.</p>
            </div>
            <div className="installments-meta">
              <span className="meta-chip">{dashboard.installments?.length || 0} total</span>
              <span className="meta-chip is-pending">{dashboard.installments?.filter((i) => i.status === "PENDING").length || 0} pending</span>
            </div>
          </div>
          <div
            className="installments-body"
            role="region"
            aria-labelledby="installments-heading"
          >
            {dashboard.installments?.length === 0 ? (
              <div className="empty-installments">
                <FaMoneyCheckAlt className="empty-icon" aria-hidden="true" />
                <h4>No Installments Found</h4>
                <p>
                  Your fee structure has not been configured with installments.
                  Please contact administration.
                </p>
                <button
                  onClick={() => navigate("/student/dashboard")}
                  className="back-btn"
                  aria-label="Go back to dashboard"
                >
                  <FaArrowLeft className="me-2" aria-hidden="true" />
                  Back to Dashboard
                </button>
              </div>
            ) : (
              <div className="table-responsive">
                <table
                  className="fees-table"
                  role="table"
                  aria-label="Fee installments table"
                >
                  <thead>
                    <tr>
                      <th className="col-installment" scope="col">
                        Installment
                      </th>
                      <th className="col-amount" scope="col">
                        Amount
                      </th>
                      <th className="col-due" scope="col">
                        Due Date
                      </th>
                      <th className="col-status" scope="col">
                        Status
                      </th>
                      <th className="col-payment" scope="col">
                        Payment Date
                      </th>
                      <th className="col-action" scope="col">
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {dashboard.installments.map((installment, idx) => (
                      <tr
                        key={installment._id}
                        className={`installment-row ${
                          installment.status === "PAID" ? "paid-row" : ""
                        }`}
                        style={{ animationDelay: `${idx * 0.05}s` }}
                      >
                        <td className="cell-installment" data-label="Installment">{installment.name}</td>
                        <td className="cell-amount" data-label="Amount">
                          ₹{formatNumberIN(installment.amount)}
                        </td>
                        <td className="cell-due" data-label="Due date">
                          <div className="due-date">
                            {formatDate(installment.dueDate)}
                          </div>
                          {isNearDue(installment.dueDate) &&
                            installment.status !== "PAID" && (
                              <small className="due-warning">
                                <FaClock className="me-1" aria-hidden="true" />
                                Due in{" "}
                                {Math.ceil(
                                  (new Date(installment.dueDate) - new Date()) /
                                    (1000 * 60 * 60 * 24),
                                )}{" "}
                                days
                              </small>
                            )}
                          {new Date(installment.dueDate) < new Date() &&
                            installment.status !== "PAID" && (
                              <small className="due-overdue">
                                <FaExclamationTriangle
                                  className="me-1"
                                  aria-hidden="true"
                                />
                                Overdue by{" "}
                                {Math.ceil(
                                  (new Date() - new Date(installment.dueDate)) /
                                    (1000 * 60 * 60 * 24),
                                )}{" "}
                                days
                              </small>
                            )}
                        </td>
                        <td className="cell-status" data-label="Status">
                          <span
                            className={`status-badge bg-${getInstallmentStatusColor(
                              installment.status,
                              installment.dueDate,
                            )}`}
                            aria-label={`Status: ${installment.status}`}
                          >
                            {installment.status === "PAID" && (
                              <FaCheckCircle
                                className="me-1"
                                aria-hidden="true"
                              />
                            )}
                            {installment.status}
                          </span>
                        </td>
                        <td className="cell-payment" data-label="Payment">
                          {installment.status === "PAID" ? (
                            <div className="payment-info">
                              <div className="payment-date">
                                {installment.paidAt
                                  ? formatDateTime(installment.paidAt)
                                  : "N/A"}
                              </div>
                              <small className="payment-ref">
                                Ref:{" "}
                                <span
                                  className={`ref-id ${copiedId === installment._id ? "copied" : ""}`}
                                  onClick={() =>
                                    copyToClipboard(
                                      installment.transactionId,
                                      installment._id,
                                    )
                                  }
                                  title="Click to copy Transaction ID"
                                  role="button"
                                  tabIndex={0}
                                  aria-label={`Copy transaction ID: ${installment.transactionId}`}
                                  onKeyPress={(e) => {
                                    if (e.key === "Enter" || e.key === " ") {
                                      copyToClipboard(
                                        installment.transactionId,
                                        installment._id,
                                      );
                                    }
                                  }}
                                >
                                  {copiedId === installment._id ? (
                                    <>
                                      <FaCheckCircle className="me-1" /> Copied!
                                    </>
                                  ) : (
                                    installment.transactionId || "N/A"
                                  )}
                                </span>
                              </small>
                              <span className="payment-method">
                                {(() => {
                                  // Display payment method based on paymentMode and paymentGateway
                                  const gateway =
                                    installment.paymentGateway || "STRIPE";
                                  const mode =
                                    installment.paymentMode || "ONLINE";

                                  if (gateway === "OFFLINE") {
                                    // Offline payments
                                    const modeLabels = {
                                      CASH: "💵 Cash",
                                      CHEQUE: "📝 Cheque",
                                      DD: "🏦 Demand Draft",
                                    };
                                    return modeLabels[mode] || "💵 Cash";
                                  } else {
                                    // Online payments
                                    const gatewayLabels = {
                                      STRIPE: "💳 Card",
                                      RAZORPAY: "📱 UPI/Card",
                                      MOCK: "🧪 Mock Payment",
                                    };
                                    return gatewayLabels[gateway] || "💳 Card";
                                  }
                                })()}
                              </span>
                            </div>
                          ) : (
                            <span className="not-paid">Not paid yet</span>
                          )}
                        </td>
                          <td className="cell-action" data-label="Action">
                           {installment.status === "PAID" ? (
                             <ActionIconButton
                               icon={FaReceipt}
                               iconClassName="fee-receipt-icon"
                               className="btn-receipt"
                               onClick={() =>
                                 navigate(
                                   `/student/fee-receipt/${installment._id}`,
                                 )
                               }
                               ariaLabel={`View receipt for ${installment.name}`}
                               tooltip={`View receipt for ${installment.name}`}
                             />
                           ) : canPayInstallment(installment) ? (
                             <ActionIconButton
                               icon={FaCreditCard}
                               className="btn-pay"
                               onClick={() => handleRedirectPayment(installment)}
                               ariaLabel={`Pay ${installment.name} - ₹${installment.amount}`}
                               tooltip={`Pay ${installment.name}`}
                             />
                           ) : (
                             <ActionIconButton
                               icon={FaCreditCard}
                               className="btn-pay"
                               disabled
                               ariaLabel={`Cannot pay ${installment.name} - previous installments pending`}
                               tooltip="Pay previous installments first"
                             />
                           )}
                         </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ================= FOOTER ================= */}
      <footer className="fees-footer fade-in-up">
        <div className="footer-content">
          <div className="footer-info">
            <p className="footer-primary">
              <FaMoneyCheckAlt className="me-1" aria-hidden="true" />
              Student Fee Dashboard <span className="footer-sep">•</span> Smart College ERP System
            </p>
            <p className="footer-secondary">
              <FaSync className="spin-icon me-1" aria-hidden="true" />
              Fee data last updated: <strong>{formatDateTime(new Date())}</strong>
            </p>
          </div>
          <div className="footer-actions">
            <button
              className="btn-footer btn-footer-primary"
              onClick={handleRetry}
              disabled={loading}
            >
              <FaSync size={12} className={loading ? "spin" : ""} />{" "}
              {loading ? "Refreshing..." : "Refresh Data"}
            </button>
            <button
              className="btn-footer btn-footer-secondary"
              onClick={() => navigate("/student/dashboard")}
            >
              <FaArrowLeft size={12} /> Back to Dashboard
            </button>
          </div>
        </div>
      </footer>

      {/* ================= CSS ================= */}
      <style>{`
        /* ================= LOADING ================= */
        .loading-wrapper {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          min-height: 80vh;
          gap: 2rem;
        }

        .loading-spinner {
          text-align: center;
        }

        .spin-icon {
          font-size: 1rem;
          color: #1a4b6d;
          animation: spin 1s linear infinite;
        }

        .loading-spinner p {
          margin-top: 1rem;
          color: #6c757d;
          font-weight: 500;
          font-size: 1.1rem;
        }

        .skeleton-cards {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
          gap: 1rem;
          width: 100%;
          max-width: 1200px;
        }

        .skeleton-card {
          height: 150px;
          background: linear-gradient(90deg, #e0e0e0 25%, #f0f0f0 50%, #e0e0e0 75%);
          background-size: 200% 100%;
          animation: shimmer 1.5s infinite;
          border-radius: 16px;
        }

        .skeleton-table {
          width: 100%;
          max-width: 1200px;
          background: white;
          border-radius: 16px;
          padding: 1.5rem;
          box-shadow: 0 8px 30px rgba(0, 0, 0, 0.1);
        }

        .skeleton-table-header {
          height: 50px;
          background: linear-gradient(90deg, #e0e0e0 25%, #f0f0f0 50%, #e0e0e0 75%);
          background-size: 200% 100%;
          animation: shimmer 1.5s infinite;
          border-radius: 8px;
          margin-bottom: 1rem;
        }

        .skeleton-table-row {
          height: 60px;
          background: linear-gradient(90deg, #e0e0e0 25%, #f0f0f0 50%, #e0e0e0 75%);
          background-size: 200% 100%;
          animation: shimmer 1.5s infinite;
          border-radius: 8px;
          margin-bottom: 0.75rem;
        }

        @keyframes shimmer {
          0% {
            background-position: -200% 0;
          }
          100% {
            background-position: 200% 0;
          }
        }

        /* ================= ERROR ================= */
        .error-wrapper,
        .empty-wrapper {
          display: flex;
          align-items: center;
          justify-content: center;
          min-height: 80vh;
        }

        .error-content,
        .empty-content {
          text-align: center;
          padding: 3rem;
          background: white;
          border-radius: 20px;
          box-shadow: 0 8px 30px rgba(0, 0, 0, 0.1);
          max-width: 500px;
        }

        .error-icon,
        .empty-icon {
          font-size: 5rem;
          color: #dc3545;
          margin-bottom: 1.5rem;
        }

        .empty-icon {
          color: #6c757d;
        }

        .error-content h3,
        .empty-content h3 {
          margin: 0 0 1rem;
          color: #1a4b6d;
          font-size: 1.75rem;
        }

        .error-message,
        .empty-message {
          color: #6c757d;
          margin-bottom: 2rem;
          font-size: 1rem;
          line-height: 1.6;
        }

        .error-actions {
          display: flex;
          gap: 1rem;
          justify-content: center;
          flex-wrap: wrap;
        }

        .retry-btn,
        .back-btn {
          padding: 0.875rem 2rem;
          background: linear-gradient(135deg, #1a4b6d 0%, #2d6f8f 100%);
          color: white;
          border: none;
          border-radius: 10px;
          font-size: 1rem;
          font-weight: 600;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 0.5rem;
          transition: all 0.3s ease;
        }

        .retry-btn:hover,
        .back-btn:hover {
          transform: translateY(-2px);
          box-shadow: 0 6px 20px rgba(26, 75, 109, 0.4);
        }

        .back-btn {
          background: white;
          border: 2px solid #6c757d;
          color: #6c757d;
        }

        .back-btn:hover {
          background: #6c757d;
          color: white;
        }

        /* ================= HEADER ================= */
        .fees-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 2rem;
          padding: 1.5rem 2rem;
          background: linear-gradient(180deg, #0f3a4a, #134952);
          border-radius: 16px;
          box-shadow: 0 4px 20px rgba(15, 58, 74, 0.3);
          flex-wrap: wrap;
          gap: 1rem;
        }

        .header-left {
          display: flex;
          align-items: center;
          gap: 1.25rem;
        }

        .btn-back {
          background: rgba(255, 255, 255, 0.2);
          border: none;
          color: white;
          width: 40px;
          height: 40px;
          border-radius: 50%;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          transition: all 0.3s ease;
        }

        .btn-back:hover {
          background: rgba(255, 255, 255, 0.3);
          transform: translateX(-3px);
        }

        .btn-back-label {
          display: none;
        }

        .header-info {
          display: flex;
          align-items: center;
          gap: 1rem;
        }

        .header-icon-wrapper {
          width: 50px;
          height: 50px;
          background: rgba(255, 255, 255, 0.15);
          border-radius: 12px;
          display: flex;
          align-items: center;
          justify-content: center;
          color: #4fc3f7;
          font-size: 1.5rem;
        }

        .header-title {
          margin: 0;
          font-size: 1.5rem;
          font-weight: 700;
          color: white;
        }

        .header-subtitle {
          margin: 0.25rem 0 0;
          color: rgba(255, 255, 255, 0.8);
          font-size: 0.9rem;
        }

        .header-actions {
          display: flex;
          gap: 0.75rem;
          flex-wrap: wrap;
        }

        .btn-action {
          padding: 0.75rem 1.25rem;
          background: rgba(255, 255, 255, 0.15);
          border: 1px solid rgba(255, 255, 255, 0.3);
          color: white;
          border-radius: 10px;
          font-weight: 600;
          cursor: pointer;
          display: flex;
          align-items: center;
          gap: 0.5rem;
          transition: all 0.3s ease;
          font-size: 0.9rem;
        }

        .btn-action:hover {
          background: rgba(255, 255, 255, 0.25);
          transform: translateY(-2px);
        }

        .btn-primary-action {
          background: linear-gradient(135deg, #4fc3f7, #29b6f6);
          border: none;
        }

        .btn-primary-action:hover {
          background: linear-gradient(135deg, #29b6f6, #0288d1);
          box-shadow: 0 6px 20px rgba(79, 195, 247, 0.4);
        }

        .btn-text {
          display: none;
        }

        @media (min-width: 768px) {
          .btn-text {
            display: inline;
          }
        }

        /* ================= HELP SECTION ================= */
        .help-section {
          margin-bottom: 2rem;
        }

        .help-content {
          background: rgba(23, 162, 184, 0.1);
          border: 1px solid rgba(23, 162, 184, 0.3);
          border-radius: 16px;
          padding: 1.5rem;
        }

        .help-header {
          display: flex;
          align-items: center;
          gap: 0.75rem;
          margin-bottom: 1rem;
        }

        .help-icon {
          font-size: 1.5rem;
          color: #17a2b8;
        }

        .help-header h4 {
          margin: 0;
          color: #1a4b6d;
          font-size: 1.1rem;
        }

        .help-close {
          margin-left: auto;
          background: none;
          border: none;
          color: #6c757d;
          cursor: pointer;
          font-size: 1.25rem;
          transition: color 0.3s ease;
        }

        .help-close:hover {
          color: #dc3545;
        }

        .help-body ul {
          margin: 0;
          padding-left: 1.5rem;
          color: #495057;
          line-height: 1.6;
        }

        .help-body .help-sublist {
          margin-top: 0.5rem;
          padding-left: 1.5rem;
        }

        /* ================= PROFILE SECTION ================= */
        .profile-section {
          margin-bottom: 2rem;
        }

        .profile-card {
          background: white;
          border-radius: 16px;
          box-shadow: 0 8px 30px rgba(0, 0, 0, 0.1);
          overflow: hidden;
        }

        .sf-profile-header {
          background: linear-gradient(180deg, #0f3a4a, #134952);
          padding: 2rem;
          color: white;
        }

        .profile-info {
          display: flex;
          align-items: center;
          gap: 1.5rem;
        }

        .sf-profile-avatar {
          width: 80px;
          height: 80px;
          border-radius: 50%;
          background: white;
          color: #1a4b6d;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 2rem;
          box-shadow: 0 4px 15px rgba(0, 0, 0, 0.2);
        }

        .profile-details {
          flex: 1;
        }

        .sf-profile-name {
          margin: 0 0 0.5rem;
          font-size: 1.5rem;
          font-weight: 700;
        }

        .profile-meta {
          display: flex;
          gap: 1.5rem;
          margin-bottom: 0.75rem;
          flex-wrap: wrap;
        }

        .meta-item {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          font-size: 0.9rem;
          opacity: 0.9;
        }

        .profile-contact {
          display: flex;
          gap: 1.5rem;
          flex-wrap: wrap;
        }

        .contact-item {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          font-size: 0.9rem;
          opacity: 0.9;
        }

        .profile-footer {
          padding: 1rem 2rem;
          background: #f8f9fa;
          display: flex;
          justify-content: space-between;
          align-items: center;
          flex-wrap: wrap;
          gap: 1rem;
        }

        .footer-info {
          display: flex;
          gap: 1.5rem;
          flex-wrap: wrap;
        }

        .info-item {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          font-size: 0.9rem;
          color: #495057;
        }

        .last-updated {
          color: #6c757d;
          font-size: 0.85rem;
        }

        /* ================= SUMMARY SECTION ================= */
        .summary-section {
          margin-bottom: 2rem;
        }

        .summary-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
          gap: 1.25rem;
        }

        .fee-summary-card {
          background: linear-gradient(180deg, #ffffff 0%, #fbfcfe 100%);
          border-radius: 18px;
          padding: 1.4rem 1.5rem;
          text-align: left;
          box-shadow: 0 10px 28px rgba(15, 58, 74, 0.08);
          transition: transform 0.25s ease, box-shadow 0.25s ease, border-color 0.25s ease;
          border: 1px solid #e7edf3;
          position: relative;
          overflow: hidden;
        }

        .fee-summary-card::after {
          content: "";
          position: absolute;
          top: 0;
          right: 0;
          width: 120px;
          height: 120px;
          background: radial-gradient(circle at top right, rgba(26, 75, 109, 0.08), transparent 70%);
          pointer-events: none;
        }

        .fee-summary-card:hover {
          transform: translateY(-4px);
          box-shadow: 0 16px 34px rgba(15, 58, 74, 0.12);
          border-color: #d8e4ee;
        }

        .summary-card-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 0.75rem;
          margin-bottom: 1rem;
        }

        .summary-icon-wrap {
          width: 46px;
          height: 46px;
          border-radius: 12px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          font-size: 1.25rem;
          background: #f1f5f9;
          color: #1a4b6d;
          flex-shrink: 0;
        }

        .summary-pill {
          display: inline-flex;
          align-items: center;
          padding: 0.3rem 0.6rem;
          border-radius: 999px;
          font-size: 0.72rem;
          font-weight: 700;
          letter-spacing: 0.02em;
          background: #f1f5f9;
          white-space: nowrap;
        }

        .summary-card-body {
          position: relative;
          z-index: 1;
        }

        .summary-title {
          font-size: 0.88rem;
          font-weight: 600;
          color: #607080;
          margin: 0 0 0.35rem;
        }

        .fee-summary-card .amount {
          font-size: 1.9rem;
          line-height: 1.15;
          font-weight: 800;
          margin: 0 0 0.35rem;
          letter-spacing: -0.02em;
          
        }

        .fee-summary-card .subtitle {
          font-size: 0.82rem;
          color: #748392;
          line-height: 1.45;
        }

        .summary-primary .summary-icon-wrap, .summary-primary .summary-pill { background: rgba(26, 75, 109, 0.1); }
        .summary-success .summary-icon-wrap, .summary-success .summary-pill { background: rgba(40, 167, 69, 0.12); }
        .summary-danger .summary-icon-wrap, .summary-danger .summary-pill { background: rgba(220, 53, 69, 0.1); }
        .summary-warning .summary-icon-wrap, .summary-warning .summary-pill { background: rgba(255, 193, 7, 0.16); }
        .summary-info .summary-icon-wrap, .summary-info .summary-pill { background: rgba(23, 162, 184, 0.12); }

        .summary-mini-track {
          margin-top: 0.85rem;
          width: 100%;
          height: 8px;
          background: #e9eef3;
          border-radius: 999px;
          overflow: hidden;
        }

        .summary-mini-fill {
          display: block;
          height: 100%;
          border-radius: 999px;
          transition: width 0.4s ease;
        }

        /* ================= PROGRESS SECTION ================= */
        .progress-section {
          margin-bottom: 2rem;
        }

        .progress-card {
          background: #ffffff;
          border-radius: 18px;
          box-shadow: 0 10px 28px rgba(15, 58, 74, 0.08);
          overflow: hidden;
          border: 1px solid #e7edf3;
        }

        .progress-header {
          padding: 1.25rem 1.5rem;
          background: linear-gradient(180deg, #f8fbfd 0%, #f1f6f9 100%);
          border-bottom: 1px solid #e4ebf1;
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 1rem;
        }

        .progress-header-copy h3 {
          margin: 0;
          font-size: 1.12rem;
          font-weight: 700;
          color: #0f3a4a;
          display: flex;
          align-items: center;
        }

        .progress-header-copy p {
          margin: 0.3rem 0 0;
          font-size: 0.85rem;
          color: #6b7b89;
        }

        .progress-badge {
          display: inline-flex;
          align-items: center;
          padding: 0.4rem 0.75rem;
          border-radius: 999px;
          font-size: 0.75rem;
          font-weight: 700;
          white-space: nowrap;
          border: 1px solid transparent;
        }

        .progress-badge.is-complete { background: rgba(40, 167, 69, 0.12); color: #1e7e34; border-color: rgba(40, 167, 69, 0.2); }
        .progress-badge.is-active { background: rgba(26, 75, 109, 0.1); color: #1a4b6d; border-color: rgba(26, 75, 109, 0.18); }

        .progress-body {
          padding: 1.5rem;
        }

        .progress-info {
          display: flex;
          justify-content: space-between;
          align-items: flex-end;
          margin-bottom: 1rem;
          gap: 1rem;
        }

        .progress-label {
          font-weight: 700;
          color: #1f3340;
          font-size: 0.95rem;
        }

        .progress-subvalue {
          margin-top: 0.2rem;
          font-size: 0.84rem;
          color: #6f7f8d;
        }

        .progress-value {
          font-weight: 800;
          font-size: 1.15rem;
          letter-spacing: -0.01em;
        }

        .progress-bar-wrapper {
          width: 100%;
          height: 18px;
          background: #e8edf2;
          border-radius: 999px;
          overflow: hidden;
          margin-bottom: 1.25rem;
          position: relative;
          display: flex;
          align-items: center;
          justify-content: center;
          box-shadow: inset 0 1px 2px rgba(15, 58, 74, 0.08);
        }

        .progress-bar {
          position: absolute;
          left: 0;
          top: 0;
          height: 100%;
          border-radius: 999px;
          transition: width 0.5s ease;
          min-width: 0;
        }

        .progress-text {
          position: relative;
          z-index: 1;
          display: flex;
          align-items: center;
          justify-content: center;
          width: 100%;
          height: 100%;
          color: #fff;
          font-weight: 700;
          font-size: 0.72rem;
          line-height: 1;
          text-shadow: 0 1px 2px rgba(0, 0, 0, 0.3);
          pointer-events: none;
        }

        .progress-stats {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 0.85rem;
        }

        .stat-item {
          display: flex;
          align-items: center;
          gap: 0.75rem;
          font-size: 0.9rem;
          color: #5f7080;
          padding: 0.85rem 0.95rem;
          border-radius: 14px;
          background: #f8fafc;
          border: 1px solid #e8eef3;
        }

        .stat-item > div {
          display: flex;
          flex-direction: column;
          gap: 0.1rem;
          min-width: 0;
        }

        .stat-item strong {
          color: #142b38;
          font-size: 1.05rem;
          line-height: 1.1;
        }

        .stat-item span {
          font-size: 0.78rem;
          color: #6b7c8b;
          line-height: 1.3;
        }

        .stat-icon {
          width: 36px;
          height: 36px;
          border-radius: 10px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
          font-size: 0.95rem;
        }

        .stat-paid .stat-icon { background: rgba(40, 167, 69, 0.12); color: #1f8a3d; }
        .stat-pending .stat-icon { background: rgba(255, 193, 7, 0.18); color: #a07900; }
        .stat-total .stat-icon { background: rgba(26, 75, 109, 0.12); color: #1a4b6d; }

        /* ================= INSTALLMENTS SECTION ================= */
        .installments-section {
          margin-bottom: 2rem;
        }

        .installments-card {
          background: white;
          border-radius: 18px;
          box-shadow: 0 10px 28px rgba(15, 58, 74, 0.08);
          overflow: hidden;
          border: 1px solid #e7edf3;
        }

        .installments-header {
          padding: 1.2rem 1.5rem;
          background: linear-gradient(180deg, #0f3a4a, #134952);
          color: white;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 1rem;
          flex-wrap: wrap;
        }

        .installments-header-copy h3 {
          margin: 0;
          font-size: 1.1rem;
          font-weight: 700;
          display: flex;
          align-items: center;
        }

        .installments-header-copy p {
          margin: 0.25rem 0 0;
          font-size: 0.82rem;
          color: rgba(255, 255, 255, 0.78);
        }

        .installments-meta {
          display: inline-flex;
          align-items: center;
          gap: 0.5rem;
          flex-wrap: wrap;
        }

        .meta-chip {
          display: inline-flex;
          align-items: center;
          padding: 0.35rem 0.65rem;
          border-radius: 999px;
          font-size: 0.74rem;
          font-weight: 700;
          background: rgba(255, 255, 255, 0.14);
          color: #fff;
          border: 1px solid rgba(255, 255, 255, 0.2);
        }

        .meta-chip.is-pending {
          background: rgba(255, 193, 7, 0.2);
          border-color: rgba(255, 193, 7, 0.35);
          color: #fff4cc;
        }

        .installments-body {
          padding: 0;
        }

        .empty-installments {
          text-align: center;
          padding: 3rem 1.5rem;
        }

        .empty-installments .empty-icon {
          font-size: 4rem;
          color: #6c757d;
          margin-bottom: 1rem;
        }

        .empty-installments h4 {
          margin: 0 0 0.5rem;
          color: #1a4b6d;
          font-size: 1.25rem;
        }

        .empty-installments p {
          color: #6c757d;
          margin-bottom: 1.5rem;
        }

        .table-responsive {
          overflow-x: auto;
          -webkit-overflow-scrolling: touch;
        }

        .fees-table {
          width: 100%;
          border-collapse: collapse;
          min-width: 800px;
        }

        .fees-table th {
          padding: 1rem 1.25rem;
          font-weight: 700;
          font-size: 0.85rem;
          text-transform: uppercase;
          letter-spacing: 0.5px;
          color: #495057;
          background: #f8f9fa;
          border-bottom: 2px solid #e9ecef;
          text-align: left;
        }

        .fees-table td {
          padding: 1rem 1.25rem;
          border-bottom: 1px solid #e9ecef;
          vertical-align: middle;
        }

        .fees-table tbody tr {
          transition: all 0.3s ease;
          animation: fadeInUp 0.6s ease forwards;
          opacity: 0;
        }

        .fees-table tbody tr:hover {
          background: rgba(26, 75, 109, 0.03);
        }

        .installment-row.paid-row {
          background: rgba(40, 167, 69, 0.05);
        }

        .cell-installment {
          font-weight: 600;
          color: #1a4b6d;
        }

        .cell-amount {
          font-weight: 700;
          color: #1a4b6d;
        }

        .cell-due {
          font-size: 0.9rem;
        }

        .due-date {
          font-weight: 500;
        }

        .due-warning,
        .due-overdue {
          display: block;
          margin-top: 0.25rem;
          font-size: 0.8rem;
        }

        .due-warning {
          color: #856404;
        }

        .due-overdue {
          color: #721c24;
        }

        .cell-status {
          text-align: center;
        }

        .status-badge {
          display: inline-flex;
          align-items: center;
          gap: 0.25rem;
          padding: 0.35rem 0.75rem;
          border-radius: 20px;
          font-size: 0.75rem;
          font-weight: 700;
          text-transform: uppercase;
        }

        .cell-payment {
          font-size: 0.9rem;
        }

        .payment-info {
          display: flex;
          flex-direction: column;
          gap: 0.25rem;
        }

        .payment-date {
          font-weight: 600;
          color: #1a4b6d;
        }

        .payment-ref {
          color: #6c757d;
        }

        .ref-id {
          color: #1a4b6d;
          cursor: pointer;
          transition: color 0.3s ease;
        }

        .ref-id:hover {
          color: #0f3a4a;
          text-decoration: underline;
        }

        .payment-method {
          display: inline-block;
          background: #e9ecef;
          padding: 0.15rem 0.5rem;
          border-radius: 4px;
          font-size: 0.7rem;
          font-weight: 600;
          color: #495057;
          margin-top: 0.25rem;
        }

        .not-paid {
          color: #6c757d;
          font-style: italic;
        }

        .cell-action {
          text-align: center;
        }

        .btn-receipt,
        .btn-pay {
          padding: 0.5rem 1rem;
          border-radius: 8px;
          font-weight: 600;
          font-size: 0.85rem;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 0.5rem;
          transition: all 0.3s ease;
          border: none;
        }

        .btn-receipt {
          background: white;
          color: #28a745;
          border: 2px solid #28a745;
        }

        .fees-table .cell-action .btn-receipt > .fee-receipt-icon {
          display: block !important;
          width: 16px !important;
          height: 16px !important;
          flex: 0 0 16px !important;
          color: currentColor !important;
          fill: currentColor;
          opacity: 1 !important;
          visibility: visible !important;
        }

        .fees-table .cell-action .btn-pay > svg {
          display: block !important;
          width: 16px !important;
          height: 16px !important;
          flex: 0 0 16px !important;
          color: currentColor !important;
          fill: currentColor !important;
          opacity: 1 !important;
          visibility: visible !important;
        }

        .btn-receipt:hover {
          background: #28a745;
          color: white;
        }

        .btn-pay {
          background: linear-gradient(135deg, #28a745, #1e7e34);
          color: white;
        }

        .btn-pay:hover {
          transform: translateY(-2px);
          box-shadow: 0 6px 20px rgba(40, 167, 69, 0.4);
        }

        /* ================= FOOTER ================= */
        .fees-footer {
          background: #ffffff;
          border-radius: 18px;
          padding: 1.25rem 1.5rem;
          box-shadow: 0 10px 28px rgba(15, 58, 74, 0.08);
          border: 1px solid #e7edf3;
        }

        .footer-content {
          display: flex;
          justify-content: space-between;
          align-items: center;
          flex-wrap: wrap;
          gap: 1rem 1.5rem;
        }

        .footer-info {
          display: flex;
          flex-direction: column;
          gap: 0.35rem;
          min-width: 0;
        }

        .footer-info p {
          margin: 0;
          color: #5f7080;
          font-size: 0.88rem;
          line-height: 1.45;
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 0.25rem;
        }

        .footer-primary {
          color: #1f3340;
          font-weight: 600;
        }

        .footer-secondary {
          font-size: 0.84rem;
          color: #6c7c8b;
        }

        .footer-sep {
          color: #a7b4c0;
          margin: 0 0.15rem;
        }

        .footer-actions {
          display: flex;
          gap: 0.75rem;
          flex-wrap: wrap;
        }

        .btn-footer {
          padding: 0.65rem 1rem;
          background: #fff;
          border: 1px solid #cfdae4;
          color: #4a5b6a;
          border-radius: 10px;
          font-weight: 600;
          font-size: 0.85rem;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 0.5rem;
          transition: all 0.2s ease;
          box-shadow: 0 2px 6px rgba(15, 58, 74, 0.04);
        }

        .btn-footer:hover:not(:disabled) {
          background: #f5f8fa;
          border-color: #b8c8d6;
          color: #183646;
          transform: translateY(-1px);
        }

        .btn-footer:disabled {
          opacity: 0.7;
          cursor: not-allowed;
        }

        .btn-footer-primary {
          background: linear-gradient(180deg, #0f3a4a, #134952);
          border-color: #134952;
          color: #fff;
        }

        .btn-footer-primary:hover:not(:disabled) {
          background: linear-gradient(180deg, #124657, #165666);
          border-color: #165666;
          color: #fff;
          box-shadow: 0 6px 16px rgba(19, 73, 82, 0.22);
        }

        .btn-footer-secondary {
          background: #fff;
        }

        @media (max-width: 1024px) {
          .fees-footer {
            margin-top: 1.25rem;
            padding: 1.25rem;
            border-radius: 16px;
          }

          .footer-content {
            align-items: stretch;
            gap: 1rem;
          }

          .footer-info {
            display: flex;
            flex-direction: column;
            gap: 0.55rem;
          }

          .footer-info p {
            padding: 0.65rem 0.75rem;
            margin: 0;
            border-radius: 10px;
            background: #f5f7fa;
            line-height: 1.45;
          }

          .footer-info p:last-child {
            background: #eef7fb;
            color: #1a4b6d;
          }

          .footer-actions {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 0.65rem;
            width: 100%;
          }

          .btn-footer {
            width: 100%;
            min-height: 44px;
            justify-content: center;
            padding: 0.65rem 0.75rem;
            font-size: 0.8rem;
            white-space: nowrap;
          }
        }

        @media (max-width: 480px) {
          .fees-footer {
            padding: 1rem;
          }

          .footer-actions {
            grid-template-columns: 1fr;
          }

          .footer-info p {
            font-size: 0.82rem;
          }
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
            transform: translateY(20px);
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

        .spin {
          animation: spin 1s linear infinite;
        }

        .blink {
          animation: blink 2s infinite;
        }

        .blink-fast {
          animation: blink 0.9s infinite;
        }

        @keyframes blink {
          0%, 100% {
            opacity: 1;
          }
          50% {
            opacity: 0.5;
          }
        }

        /* ================= SCREEN READER ONLY ================= */
        .sr-only {
          position: absolute;
          width: 1px;
          height: 1px;
          padding: 0;
          margin: -1px;
          overflow: hidden;
          clip: rect(0, 0, 0, 0);
          white-space: nowrap;
          border: 0;
        }

        .sr-only-focusable:focus {
          position: static;
          width: auto;
          height: auto;
          margin: 0;
          overflow: visible;
          clip: auto;
          white-space: normal;
        }

        /* ================= COPIED STATE ================= */
        .ref-id.copied {
          color: #28a745;
          font-weight: 600;
        }

        .ref-id.copied:hover {
          color: #1e7e34;
        }

        /* ================= RESPONSIVE ================= */
        @media (max-width: 1024px) {
          .installments-card {
            border-radius: 14px;
          }

          .installments-header {
            padding: 1rem 1.25rem;
          }

          .table-responsive {
            overflow: visible;
          }

          .fees-table,
          .fees-table tbody {
            display: block;
            width: 100%;
            min-width: 0;
          }

          .fees-table thead {
            display: none;
          }

          .fees-table tbody tr.installment-row {
            display: grid;
            grid-template-columns: minmax(0, 1.35fr) minmax(0, 0.9fr);
            gap: 0;
            margin: 0.75rem;
            padding: 1rem;
            border: 1px solid #dce5ec;
            border-radius: 14px;
            background: #fff;
            box-shadow: 0 3px 14px rgba(15, 58, 74, 0.08);
          }

          .fees-table tbody tr.installment-row.paid-row {
            border-left: 4px solid #28a745;
          }

          .fees-table tbody tr.installment-row:not(.paid-row) {
            border-left: 4px solid #f0ad00;
          }

          .fees-table td {
            display: flex;
            flex-direction: column;
            align-items: flex-start;
            gap: 0.25rem;
            min-width: 0;
            padding: 0.65rem;
            border: 0;
            overflow-wrap: anywhere;
          }

          .fees-table td::before {
            content: attr(data-label);
            color: #8492a1;
            font-size: 0.65rem;
            font-weight: 700;
            letter-spacing: 0.08em;
            text-transform: uppercase;
          }

          .fees-table .cell-installment,
          .fees-table .cell-amount {
            padding-top: 0.25rem;
            padding-bottom: 0.9rem;
            border-bottom: 1px solid #edf1f4;
            color: #1a4b6d;
            font-weight: 700;
            font-size: 1rem;
          }

          .fees-table .cell-amount {
            align-items: flex-end;
            text-align: right;
          }

          .fees-table .cell-amount::before {
            align-self: flex-end;
          }

          .fees-table .cell-due,
          .fees-table .cell-status {
            padding-top: 0.85rem;
          }

          .fees-table .cell-due .due-date {
            white-space: nowrap;
            font-weight: 600;
          }

          .fees-table .cell-status {
            align-items: flex-end;
          }

          .fees-table .cell-status::before {
            align-self: flex-end;
          }

          .fees-table .cell-payment,
          .fees-table .cell-action {
            grid-column: 1 / -1;
            border-top: 1px solid #edf1f4;
            margin-top: 0.35rem;
            padding-top: 0.8rem;
          }

          .fees-table .cell-action {
            align-items: stretch;
            padding-bottom: 0.15rem;
          }

          .fees-table .cell-action .btn-pay,
          .fees-table .cell-action .btn-receipt {
            width: 100%;
            justify-content: center;
          }
        }

        @media (max-width: 480px) {
          .fees-table tbody tr.installment-row {
            margin: 0.6rem;
            padding: 0.75rem;
          }

          .fees-table td {
            padding-left: 0.5rem;
            padding-right: 0.5rem;
          }

          .fees-table .cell-installment,
          .fees-table .cell-amount {
            font-size: 0.92rem;
          }
        }

        @media (max-width: 1024px) {
          .fees-header {
            padding: 1.25rem;
            flex-direction: column;
            text-align: center;
          }

          .header-left {
            flex-direction: column;
          }

          .header-actions {
            width: 100%;
            justify-content: center;
          }

          .profile-info {
            flex-direction: column;
            text-align: center;
          }

          .profile-meta,
          .profile-contact {
            justify-content: center;
          }

          .profile-footer {
            flex-direction: column;
            text-align: center;
          }

          .footer-info {
            justify-content: center;
          }
        }

        @media (max-width: 768px) {
          .fees-header {
            position: relative;
            margin: 0 0 1.25rem;
            padding: 1rem;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 0.75rem;
            text-align: center;
          }

          .header-left {
            width: 100%;
            flex-direction: column;
            align-items: center;
            gap: 0.75rem;
          }

          .fees-header .btn-back {
            position: absolute;
            top: 1rem;
            left: 1rem;
            width: auto;
            height: 40px;
            padding: 0 0.75rem;
            border-radius: 10px;
            gap: 0.4rem;
            font-size: 0.8rem;
            z-index: 1;
          }

          .fees-header .btn-back-label {
            display: inline;
          }

          .header-info {
            width: 100%;
            flex-direction: column;
            align-items: center;
            gap: 0.5rem;
          }

          .header-icon-wrapper {
            width: 48px;
            height: 48px;
            font-size: 1.35rem;
          }

          .header-title {
            font-size: 1.35rem;
            line-height: 1.2;
          }

          .header-subtitle {
            font-size: 0.85rem;
            line-height: 1.4;
            max-width: 100%;
            overflow-wrap: anywhere;
          }

          .header-actions {
            position: absolute;
            top: 1rem;
            right: 1rem;
            width: auto;
            z-index: 1;
          }

          .btn-action {
            min-width: 40px;
            width: 40px;
            min-height: 40px;
            height: 40px;
            justify-content: center;
            padding: 0;
            border-radius: 50%;
          }

          .btn-action .btn-text {
            display: none;
          }

          .fees-table th,
          .fees-table td {
            padding: 0.75rem 0.5rem;
            font-size: 0.85rem;
          }

          .col-installment,
          .col-amount,
          .col-due,
          .col-status {
            display: table-cell;
          }

          .col-payment,
          .col-action {
            display: none;
          }

          .summary-grid {
            grid-template-columns: repeat(2, 1fr);
          }

          .fee-summary-card .amount {
            font-size: 1.5rem;
          }

          .progress-stats {
            flex-direction: column;
            align-items: flex-start;
            gap: 0.5rem;
          }
        }

        @media (min-width: 768px) and (max-width: 1024px) {
          .fees-header {
            position: relative;
            margin: 0 0 1.5rem;
            padding: 1.25rem 1.5rem;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 0.75rem;
            text-align: center;
          }

          .header-left {
            width: 100%;
            flex-direction: column;
            align-items: center;
            gap: 0.75rem;
          }

          .fees-header .btn-back {
            position: absolute;
            top: 1.25rem;
            left: 1.5rem;
            width: auto;
            height: 40px;
            padding: 0 0.75rem;
            border-radius: 10px;
            gap: 0.4rem;
            font-size: 0.8rem;
            z-index: 1;
          }

          .fees-header .btn-back-label {
            display: inline;
          }

          .header-info {
            width: 100%;
            flex-direction: column;
            align-items: center;
            gap: 0.5rem;
          }

          .header-icon-wrapper {
            width: 48px;
            height: 48px;
            font-size: 1.35rem;
          }

          .header-title {
            font-size: 1.4rem;
            line-height: 1.2;
          }

          .header-subtitle {
            font-size: 0.85rem;
            line-height: 1.4;
            max-width: 100%;
            overflow-wrap: anywhere;
          }

          .header-actions {
            position: absolute;
            top: 1.25rem;
            right: 1.5rem;
            width: auto;
            z-index: 1;
          }

          .btn-action {
            min-width: 40px;
            width: 40px;
            min-height: 40px;
            height: 40px;
            justify-content: center;
            padding: 0;
            border-radius: 50%;
          }

          .btn-action .btn-text {
            display: none;
          }
        }

        @media (max-width: 480px) {
          .fees-header {
            margin: 0 0 1.25rem;
            padding: 1rem;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 0.75rem;
            text-align: center;
          }

          .header-left {
            width: 100%;
            flex-direction: column;
            align-items: center;
            gap: 0.75rem;
          }

          .header-info {
            width: 100%;
            flex-direction: column;
            align-items: center;
            gap: 0.5rem;
          }

          .header-icon-wrapper {
            width: 48px;
            height: 48px;
            font-size: 1.35rem;
          }

          .header-title {
            font-size: 1.35rem;
            line-height: 1.2;
          }

          .header-subtitle {
            font-size: 0.85rem;
            line-height: 1.4;
            max-width: 100%;
            overflow-wrap: anywhere;
          }

          .header-actions {
            position: absolute;
            top: 1rem;
            right: 1rem;
            width: auto;
            z-index: 1;
          }

          .btn-action {
            min-width: 40px;
            width: 40px;
            min-height: 40px;
            height: 40px;
            justify-content: center;
            padding: 0;
            border-radius: 50%;
          }

          .btn-action .btn-text {
            display: none;
          }

          .sf-profile-avatar {
            width: 60px;
            height: 60px;
            font-size: 1.5rem;
          }

          .sf-profile-name {
            font-size: 1.25rem;
          }

          .summary-grid {
            grid-template-columns: 1fr;
          }

          .fees-table {
            min-width: 0 !important;
            width: 100% !important;
          }

          .table-responsive {
            overflow-x: visible !important;
          }

          .col-installment,
          .col-amount,
          .col-due,
          .col-status {
            display: table-cell;
          }

          .col-payment,
          .col-action {
            display: none;
          }
        }

        /* ================= PRINT STYLES ================= */
        @media print {
          .fees-header {
            background: #1a4b6d !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }

          .header-actions,
          .help-section,
          .btn-back {
            display: none !important;
          }

          .profile-card,
          .progress-card,
          .installments-card,
          .fees-footer {
            box-shadow: none;
            border: 1px solid #ddd;
            page-break-inside: avoid;
          }

          .fees-table {
            page-break-inside: avoid;
          }

          .installment-row {
            break-inside: avoid;
          }
        }

        /* ================= TOASTIFY OVERRIDES ================= */
        .Toastify__toast {
          border-radius: 10px;
          font-weight: 500;
          box-shadow: 0 4px 20px rgba(0, 0, 0, 0.15);
        }

        .Toastify__toast--success {
          background: linear-gradient(135deg, #28a745, #1e7e34);
        }

        .Toastify__toast--error {
          background: linear-gradient(135deg, #dc3545, #c82333);
        }

        .Toastify__toast--warning {
          background: linear-gradient(135deg, #ffc107, #e0a800);
        }

        .Toastify__toast--info {
          background: linear-gradient(135deg, #17a2b8, #117a8b);
        }

        /* ================= ACCESSIBILITY ================= */
        @media (prefers-reduced-motion: reduce) {
          *,
          *::before,
          *::after {
            animation-duration: 0.01ms !important;
            animation-iteration-count: 1 !important;
            transition-duration: 0.01ms !important;
          }
        }

        .btn-back:focus-visible,
        .btn-action:focus-visible,
        .btn-receipt:focus-visible,
        .btn-pay:focus-visible {
          outline: 2px solid #1a4b6d;
          outline-offset: 2px;
        }
      `}</style>
    </div>
  );
}

/* ================= FEE SUMMARY CARD COMPONENT ================= */
function FeeSummaryCard({ title, amount, icon, color, subtitle, delay }) {
  return (
    <div
      className={`fee-summary-card scale-on-hover summary-${color}`}
      style={{ animationDelay: delay }}
    >
      <div className="summary-card-top">
        <div className={`summary-icon-wrap text-${color}`}>{icon}</div>
        <span className={`summary-pill text-${color}`}>{title}</span>
      </div>
      <div className="summary-card-body">
        <h6 className="summary-title">{title}</h6>
        <div className={`amount text-${color}`}>{formatINR(amount)}</div>
        {subtitle && <div className="subtitle">{subtitle}</div>}
      </div>
    </div>
  );
}
