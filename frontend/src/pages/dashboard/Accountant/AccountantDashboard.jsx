import React, { useEffect, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import api from "../../../api/axios";
import Loading from "../../../components/Loading";
import ApiError from "../../../components/ApiError";
import Breadcrumb from "../../../components/Breadcrumb";
import PageHeader from "../../../components/PageHeader";
import { Button } from "react-bootstrap";
import { motion } from "framer-motion";
import {
  BadgeCheck,
  Banknote,
  ChartNoAxesCombined,
  Clock,
  FileText,
  IndianRupee,
  LayoutGrid,
  ReceiptText,
  TriangleAlert,
  Users,
  UserRoundX,
  Wallet,
} from "lucide-react";
import "./AccountantDashboard.css";
import {
   FaFileInvoiceDollar,
   FaChartLine,
   FaPlus,
   FaList,
   FaHistory,
   FaSyncAlt,
   FaUser,
   FaTimesCircle,
   FaChartBar,
   FaExternalLinkAlt,
   FaClipboardCheck,
} from "react-icons/fa";

// Brand Colors
const BRAND_COLORS = {
  primary: {
    main: '#1a4b6d',
    dark: '#0f3a4a',
    light: '#2a6b8d',
    gradient: 'linear-gradient(135deg, #1a4b6d 0%, #0f3a4a 100%)'
  },
  success: {
    main: '#28a745',
    dark: '#218838',
    light: '#28a745',
    gradient: 'linear-gradient(135deg, #28a745 0%, #218838 100%)'
  },
  warning: {
    main: '#ffc107',
    dark: '#e0a800',
    light: '#ffc107',
    gradient: 'linear-gradient(135deg, #ffc107 0%, #e0a800 100%)'
  },
  danger: {
    main: '#dc3545',
    dark: '#c82333',
    light: '#dc3545',
    gradient: 'linear-gradient(135deg, #dc3545 0%, #c82333 100%)'
  }
};

// Animation Variants
const fadeInVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: (i) => ({
    opacity: 1,
    y: 0,
    transition: { delay: i * 0.08, duration: 0.6, ease: "easeOut" }
  })
};

const slideDownVariants = {
  hidden: { opacity: 0, y: -30 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.5, ease: "easeOut" }
  }
};

export default function AccountantDashboard() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [stats, setStats] = useState(null);
  const [currentTime, setCurrentTime] = useState(new Date());

  // Fetch dashboard stats
  const fetchStats = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.get("/accountant/dashboard");
      setStats(res.data);
     } catch (err) {
       console.error("Dashboard stats fetch error:", err);
       const errorMsg = err.response?.data?.message || "Failed to load dashboard stats";
        setError({ message: errorMsg, statusCode: err.response?.status, errorCode: err.response?.data?.code });
     } finally {
       setLoading(false);
     }
   };

  // Update current time every minute
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 60000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    fetchStats();
  }, []);

  // Format currency
  const formatCurrency = (amount) => {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(amount || 0);
  };

  // Calculate payment status counts
  const paymentStats = useMemo(() => {
    if (!stats?.report) return { paid: 0, partial: 0, due: 0 };

    return stats.report.reduce((acc, record) => {
      const paidAmount = record.paidAmount || 0;
      const totalFee = record.totalFee || 0;

      if (paidAmount >= totalFee && totalFee > 0) {
        acc.paid++;
      } else if (paidAmount > 0) {
        acc.partial++;
      } else {
        acc.due++;
      }
      return acc;
    }, { paid: 0, partial: 0, due: 0 });
  }, [stats]);

  // Navigation handler
  const handleNavigate = (path) => {
    navigate(path);
  };

  // Loading state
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
            text="Loading Accountant Dashboard..."
          />
        </div>
      </div>
    );
  }

  // Error state
  if (error) {
    return (
      <ApiError
        title="Dashboard Error"
        message={error.message}
        statusCode={error.statusCode}
        errorCode={error.errorCode}
        onRetry={fetchStats}
        onGoBack={() => navigate(-1)}
      />
    );
  }

  return (
    <div className="accountant-dashboard erp-page erp-viewport-min-100">
      <Breadcrumb
        items={[
          { label: "Accountant Dashboard", path: "/dashboard/accountant" },
          { label: "Dashboard" },
        ]}
      />

<PageHeader
  className="accountant-page-header"
  icon={FaFileInvoiceDollar}
  title="Accountant Dashboard"
  subtitle="Manage fee collection, payments, and financial records"
  actions={
    <>
      {/* Date */}
      <div
        className="accountant-header-meta"
        style={{
          minWidth: "94px",
          padding: "0.4rem 0.65rem",
          borderRadius: "10px",
          background: "rgba(255, 255, 255, 0.12)",
          color: "#ffffff",
          textAlign: "center",
          border: "1px solid rgba(255, 255, 255, 0.18)",
        }}
      >
        <div
          style={{
            fontSize: "0.68rem",
            opacity: 0.75,
            marginBottom: "0.2rem",
          }}
        >
          Date
        </div>

        <div
          style={{
            fontSize: "0.9rem",
            fontWeight: 700,
          }}
        >
          {currentTime.toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
          })}
        </div>
      </div>

      {/* Time */}
      <div
        className="accountant-header-meta"
        style={{
          minWidth: "94px",
          padding: "0.4rem 0.65rem",
          borderRadius: "10px",
          background: "rgba(255, 255, 255, 0.12)",
          color: "#ffffff",
          textAlign: "center",
          border: "1px solid rgba(255, 255, 255, 0.18)",
        }}
      >
        <div
          style={{
            fontSize: "0.68rem",
            opacity: 0.75,
            marginBottom: "0.2rem",
          }}
        >
          Time
        </div>

        <div
          style={{
            fontSize: "0.9rem",
            fontWeight: 700,
          }}
        >
          {currentTime.toLocaleTimeString("en-IN", {
            hour: "2-digit",
            minute: "2-digit",
            // second: "2-digit",
            hour12: true,
          })}
        </div>
      </div>

      {/* Refresh */}
      <Button
        variant="outline-light"
        onClick={fetchStats}
        className="refresh-btn"
      >
        <FaSyncAlt />
        Refresh
      </Button>
    </>
  }
/>
      <section className="financial-overview-section">
        <div className="financial-overview-heading accountant-section-heading">
          <div className="accountant-section-heading-icon"><ChartNoAxesCombined /></div>
          <div className="accountant-section-heading-copy">
            <h2 className="accountant-section-title">Financial Overview</h2>
            <p>Your institution&apos;s fee collection snapshot</p>
          </div>
          <div className="financial-live-summary">
            <span className="financial-live-dot" aria-hidden="true" />
            Live Summary
          </div>
        </div>
        <motion.div
          variants={fadeInVariants}
          initial="hidden"
          animate="visible"
          className="stats-grid"
        >
          <div className="stat-card collected">
            <div className="stat-card-top">
              <div className="financial-kpi-icon"><Wallet /></div>
              <span className="stat-indicator" aria-hidden="true" />
            </div>
            <div className="stat-content">
              <div className="stat-value">{formatCurrency(stats?.totalCollected || 0)}</div>
              <div className="stat-label">Total Collected</div>
              <p className="stat-description">Collected from fee payments</p>
            </div>
          </div>

          <div className="stat-card students">
            <div className="stat-card-top">
              <div className="financial-kpi-icon"><Users /></div>
              <span className="stat-indicator" aria-hidden="true" />
            </div>
            <div className="stat-content">
              <div className="stat-value">{stats?.totalStudents || 0}</div>
              <div className="stat-label">Total Students</div>
              <p className="stat-description">Students in fee records</p>
            </div>
          </div>

          <div className="stat-card paid">
            <div className="stat-card-top">
              <div className="financial-kpi-icon"><BadgeCheck /></div>
              <span className="stat-indicator" aria-hidden="true" />
            </div>
            <div className="stat-content">
              <div className="stat-value">{paymentStats.paid}</div>
              <div className="stat-label">Fully Paid</div>
              <p className="stat-description">Paid in full</p>
            </div>
          </div>

          <div className="stat-card partial">
            <div className="stat-card-top">
              <div className="financial-kpi-icon"><Clock /></div>
              <span className="stat-indicator" aria-hidden="true" />
            </div>
            <div className="stat-content">
              <div className="stat-value">{paymentStats.partial}</div>
              <div className="stat-label">Partial Payment</div>
              <p className="stat-description">Payment made toward balance</p>
            </div>
          </div>

          <div className="stat-card due">
            <div className="stat-card-top">
              <div className="financial-kpi-icon"><UserRoundX /></div>
              <span className="stat-indicator" aria-hidden="true" />
            </div>
            <div className="stat-content">
              <div className="stat-value">{paymentStats.due}</div>
              <div className="stat-label">Unpaid Students</div>
              <p className="stat-description">No payment recorded</p>
            </div>
          </div>

          <div className="stat-card overdue">
            <div className="stat-card-top">
              <div className="financial-kpi-icon"><TriangleAlert /></div>
              <span className="stat-indicator" aria-hidden="true" />
            </div>
            <div className="stat-content">
              <div className="stat-value">{stats?.criticalOverdueCount || 0}</div>
              <div className="stat-label">Critical Overdue</div>
              <p className="stat-description">Require follow-up</p>
            </div>
          </div>

          <div className="stat-card pending">
            <div className="stat-card-top">
              <div className="financial-kpi-icon"><IndianRupee /></div>
              <div className="stat-status">
                <span className="stat-indicator" aria-hidden="true" />
                <span className="stat-status-badge">Outstanding</span>
              </div>
            </div>
            <div className="stat-content">
              <div className="stat-value stat-value-highlight">{formatCurrency(stats?.pendingAmountFromDefaulters || 0)}</div>
              <div className="stat-label">Total Overdue Dues</div>
              <p className="stat-description">Outstanding dues from defaulters</p>
            </div>
          </div>
        </motion.div>
      </section>

      <section className="financial-operations-section">
        <div className="financial-operations-heading accountant-section-heading">
          <div className="accountant-section-heading-icon"><LayoutGrid /></div>
          <div className="accountant-section-heading-copy">
            <h2 className="accountant-section-title">Financial Operations</h2>
            <p>Access fee management, payments and reports</p>
          </div>
        </div>
       <motion.div
         variants={fadeInVariants}
         initial="hidden"
         animate="visible"
         custom={1}
         className="actions-grid"
       >
          <div className="action-card">
            <div className="action-header">
              <div className="action-icon"><FileText /></div>
              <div className="action-header-copy">
                <h3>Fee Structure Management</h3>
                <p>Create and manage student fee structures</p>
              </div>
            </div>
            <div className="action-body">
              <div className="action-buttons">
                <button
                  className="action-btn"
                  onClick={() => handleNavigate("/fees/list")}
                >
                  <span className="action-btn-label"><FaList /> View Fee Structures</span>
                  <FaExternalLinkAlt className="action-btn-arrow" aria-hidden="true" />
                </button>
                <button
                  className="action-btn"
                  onClick={() => handleNavigate("/fees/create")}
                >
                  <span className="action-btn-label"><FaPlus /> Create Fee Structure</span>
                  <FaExternalLinkAlt className="action-btn-arrow" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          <div className="action-card">
            <div className="action-header">
              <div className="action-icon"><Banknote /></div>
              <div className="action-header-copy">
                <h3>Offline Payments</h3>
                <p>Record and review offline transactions</p>
              </div>
            </div>
            <div className="action-body">
              <div className="action-buttons">
                <button
                  className="action-btn"
                  onClick={() => handleNavigate("/accountant/record-offline-payment")}
                >
                  <span className="action-btn-label"><FaPlus /> Record Offline Payment</span>
                  <FaExternalLinkAlt className="action-btn-arrow" aria-hidden="true" />
                </button>
                <button
                  className="action-btn secondary"
                  onClick={() => handleNavigate("/accountant/defaulters")}
                >
                  <span className="action-btn-label"><FaTimesCircle /> Pending Dues</span>
                  <FaExternalLinkAlt className="action-btn-arrow" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          <div className="action-card">
            <div className="action-header">
              <div className="action-icon"><ReceiptText /></div>
              <div className="action-header-copy">
                <h3>Payment Management</h3>
                <p>Track payment history and records</p>
              </div>
            </div>
            <div className="action-body">
              <div className="action-buttons">
                <button
                  className="action-btn"
                  onClick={() => handleNavigate("/college-admin/payment-history")}
                >
                  <span className="action-btn-label"><FaHistory /> Payment History</span>
                  <FaExternalLinkAlt className="action-btn-arrow" aria-hidden="true" />
                </button>
                <button
                  className="action-btn secondary"
                  onClick={() => handleNavigate("/college-admin/reports/payment-summary")}
                >
                  <span className="action-btn-label"><FaChartLine /> Financial Reports</span>
                  <FaExternalLinkAlt className="action-btn-arrow" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          <div className="action-card">
            <div className="action-header">
              <div className="action-icon"><ChartNoAxesCombined /></div>
              <div className="action-header-copy">
                <h3>Analytics &amp; Reports</h3>
                <p>Understand collection and student trends</p>
              </div>
            </div>
            <div className="action-body">
              <div className="action-buttons">
                <button
                  className="action-btn"
                  onClick={() => handleNavigate("/college-admin/reports/payment-trends")}
                >
                  <span className="action-btn-label"><FaChartBar /> Payment Trends</span>
                  <FaExternalLinkAlt className="action-btn-arrow" aria-hidden="true" />
                </button>
                <button
                  className="action-btn secondary"
                  onClick={() => handleNavigate("/college-admin/student-reports")}
                >
                  <span className="action-btn-label"><FaUser /> Student Reports</span>
                  <FaExternalLinkAlt className="action-btn-arrow" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          <div className="action-card">
            <div className="action-header">
              <div className="action-icon"><BadgeCheck /></div>
              <div className="action-header-copy">
                <h3>Registration Fee Governance</h3>
                <p>Waiver requests, reconciliation, and revenue ledger</p>
              </div>
            </div>
            <div className="action-body">
              <div className="action-buttons">
                <button
                  className="action-btn"
                  onClick={() => handleNavigate("/admissions/registration-waivers")}
                >
                  <span className="action-btn-label"><FaClipboardCheck /> Registration Fee Waivers</span>
                  <FaExternalLinkAlt className="action-btn-arrow" aria-hidden="true" />
                </button>
                <button
                  className="action-btn secondary"
                  onClick={() => handleNavigate("/finance/registration-reconciliation")}
                >
                  <span className="action-btn-label"><FaHistory /> Registration Reconciliation</span>
                  <FaExternalLinkAlt className="action-btn-arrow" aria-hidden="true" />
                </button>
                <button
                  className="action-btn secondary"
                  onClick={() => handleNavigate("/college-admin/reports/registration-revenue")}
                >
                  <span className="action-btn-label"><FaFileInvoiceDollar /> Registration Revenue Report</span>
                  <FaExternalLinkAlt className="action-btn-arrow" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
       </motion.div>
      </section>
      </div>
  );
}