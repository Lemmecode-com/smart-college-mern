import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "../../../api/axios";
import Loading from "../../../components/Loading";
import "./AdmissionDashboard.css";
import { motion, AnimatePresence } from "framer-motion";
import {
  FaFileAlt,
  FaClock,
  FaCheckCircle,
  FaTimesCircle,
  FaListOl,
  FaGraduationCap,
  FaUserTimes,
  FaArrowUp,
  FaUserGraduate,
  FaTachometerAlt,
  FaEye,
  FaArrowRight,
  FaUsers,
  FaPlus,
  FaEdit,
  FaSyncAlt,
  FaExclamationTriangle,
  FaEnvelopeOpenText,
} from "react-icons/fa";
import { ArrowUpRight, CircleCheck, CircleX, Clock3, MailOpen } from "lucide-react";

// Brand Color Palette - Matching Application Theme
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
  info: {
    main: '#17a2b8',
    dark: '#138496',
    light: '#17a2b8',
    gradient: 'linear-gradient(135deg, #17a2b8 0%, #138496 100%)'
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
  },
  secondary: {
    main: '#6c757d',
    dark: '#545b62',
    light: '#868e96',
    gradient: 'linear-gradient(135deg, #6c757d 0%, #545b62 100%)'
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

const pulseVariants = {
  initial: { scale: 1 },
  pulse: {
    scale: [1, 1.05, 1],
    transition: {
      duration: 2,
      repeat: Infinity,
      ease: "easeInOut"
    }
  }
};

const floatVariants = {
  initial: { y: 0 },
  float: {
    y: [-5, 5, -5],
    transition: {
      duration: 2,
      repeat: Infinity,
      ease: "easeInOut"
    }
  }
};

const spinVariants = {
  animate: {
    rotate: 360,
    transition: {
      duration: 1,
      repeat: Infinity,
      ease: "linear"
    }
  }
};

const getApplicationTimestamp = (createdAt) => {
  if (createdAt === null || createdAt === undefined || createdAt === "") return null;
  const timestamp = new Date(createdAt).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
};

const formatApplicationDate = (createdAt) => {
  const timestamp = getApplicationTimestamp(createdAt);
  return timestamp === null ? "—" : new Date(timestamp).toLocaleDateString();
};

export default function AdmissionDashboard() {
  const navigate = useNavigate();
  const [stats, setStats] = useState({ pendingCount: 0, approvalsThisWeek: 0, rejectionsThisWeek: 0 });
  const [enquiryStats, setEnquiryStats] = useState({ total: 0, newCount: 0 });
  const [recent, setRecent] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [currentTime, setCurrentTime] = useState(new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 60000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [res, enqRes] = await Promise.all([
          api.get("/admission/dashboard"),
          api.get("/enquiries/stats").catch(() => null),
        ]);
        setStats(res.data);
        setRecent(res.data.recentApplications || []);
        const rawEnq = enqRes?.data?.data || enqRes?.data || {};
        setEnquiryStats({
          total: Number(rawEnq.total) || 0,
          newCount: Number((rawEnq.byStatus || rawEnq.counts || {}).NEW) || 0,
        });
      } catch (err) {
        setError(err.response?.data?.message || "Failed to load dashboard");
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);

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
            text="Loading Admission Dashboard..."
          />
        </div>
      </div>
    );
  }
  if (error) return <ErrorDisplay message={error} onRetry={() => window.location.reload()} />;

  const { pendingCount, approvalsThisWeek, rejectionsThisWeek } = stats;

  const sortedRecent = [...recent].sort((a, b) => {
    const aTimestamp = getApplicationTimestamp(a?.createdAt);
    const bTimestamp = getApplicationTimestamp(b?.createdAt);
    if (aTimestamp === null) return bTimestamp === null ? 0 : 1;
    if (bTimestamp === null) return -1;
    return bTimestamp - aTimestamp;
  });

  return (
    <AnimatePresence mode="wait">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="dashboard-wrapper erp-page erp-viewport-min-100"
      >
        <div className="dashboard-container-inner">
          {/* ================= HEADER ================= */}
          <motion.div
            variants={slideDownVariants}
            initial="hidden"
            animate="visible"
            className="dashboard-header"
          >
            {/* Hero Section */}
            <div className="dashboard-header-hero">
              <div className="row g-3 g-sm-4 align-items-center">
                <div className="col-12 col-md-7 col-lg-8">
                  <div className="d-flex align-items-center gap-3">
                    <motion.div
                      variants={pulseVariants}
                      initial="initial"
                      animate="pulse"
                      className="header-icon-wrapper"
                    >
                      <FaUserGraduate />
                    </motion.div>
                    <div className="header-title-section">
                      <h1 className="header-title">
                        Admission Dashboard
                      </h1>
                      <p className="header-subtitle">
                        Manage student applications and admissions lifecycle
                      </p>
                    </div>
                  </div>
                </div>
                <div className="col-12 col-md-5 col-lg-4">
                  <div className="d-flex align-items-center gap-3 justify-content-center justify-content-md-end">
                    <div className="header-time-display">
                      <div className="time-label">Current Time</div>
                      <div className="time-value">
                        {currentTime.toLocaleTimeString('en-US', {
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: true
                        })}
                      </div>
                    </div>
                    <motion.button
                      whileHover={{ scale: 1.05, boxShadow: '0 8px 20px rgba(26, 75, 109, 0.4)' }}
                      whileTap={{ scale: 0.95 }}
                      onClick={() => window.location.reload()}
                      className="dashboard-btn btn-refresh"
                      onFocus={(e) => {
                        e.target.style.outline = '2px solid #1a4b6d';
                        e.target.style.outlineOffset = '2px';
                      }}
                      onBlur={(e) => {
                        e.target.style.outline = 'none';
                      }}
                    >
                      <motion.div  animate="animate">
                        <FaSyncAlt />
                      </motion.div>
                      <span className="btn-text">Refresh</span>
                    </motion.button>
                </div>
              </div>
            </div>
          </div>
        </motion.div>

          {/* ================= STATISTICS GRID ================= */}
          <motion.div
            variants={fadeInVariants}
            custom={0}
            initial="hidden"
            animate="visible"
            className="dashboard-section"
          >
            <div className="row g-3 g-md-4">
              <div className="col-12 col-sm-6 col-lg-3">
                <StatCard
                  icon={Clock3}
                  label="Pending Applications"
                  value={pendingCount}
                  color="#C58A00"
                  gradient={BRAND_COLORS.warning.gradient}
                  subtitle="Awaiting review"
                  path="/admission/applications"
                />
              </div>
              <div className="col-12 col-sm-6 col-lg-3">
                <StatCard
                  icon={CircleCheck}
                  label="Approvals This Week"
                  value={approvalsThisWeek}
                  color="#219653"
                  gradient={BRAND_COLORS.success.gradient}
                  subtitle="Students approved"
                  path="/admission/approved"
                />
              </div>
              <div className="col-12 col-sm-6 col-lg-3">
                <StatCard
                  icon={CircleX}
                  label="Rejections This Week"
                  value={rejectionsThisWeek}
                  color="#D9364C"
                  gradient={BRAND_COLORS.danger.gradient}
                  subtitle="Applications rejected"
                />
              </div>
              <div className="col-12 col-sm-6 col-lg-3">
                <StatCard
                  icon={MailOpen}
                  label="Student Enquiries"
                  value={enquiryStats.total}
                  color="#0284C7"
                  gradient={BRAND_COLORS.info.gradient}
                  subtitle={
                    enquiryStats.newCount > 0
                      ? `${enquiryStats.newCount} new leads`
                      : "Admission leads"
                  }
                  path="/enquiries"
                />
              </div>
            </div>
        </motion.div>
            {/* QUICK ACTIONS - Below Recent Pending Applications, horizontal layout */}
            <div className="col-12">
              <motion.div
                className="quick-actions-section"
                variants={fadeInVariants}
                custom={2}
                initial="hidden"
                animate="visible"
              >
                <SectionCard
                  title="Quick Actions"
                  icon={<FaArrowRight />}
                  subtitle="Frequently used operations"
                  color={BRAND_COLORS.primary.main}
                >
                  <div className="section-card-body">
                    <div className="quick-actions-row">
                      <QuickActionCard
                        icon={FaClock}
                        label="Pending Applications"
                        path="/admission/applications"
                      />
                      <QuickActionCard
                        icon={FaEnvelopeOpenText}
                        label="Student Enquiries"
                        path="/enquiries"
                      />
                      <QuickActionCard
                        icon={FaCheckCircle}
                        label="Approved Students"
                        path="/admission/approved"
                      />
                      <QuickActionCard
                        icon={FaArrowUp}
                        label="Student Promotion"
                        path="/admission/promotion"
                      />
                      <QuickActionCard
                        icon={FaGraduationCap}
                        label="View Alumni"
                        path="/admission/alumni"
                      />
                      <QuickActionCard
                        icon={FaUserTimes}
                        label="Deactivated Students"
                        path="/admission/deactivated"
                      />
                    </div>
                  </div>
                </SectionCard>
              </motion.div>
            </div>
          {/* ================= MAIN CONTENT GRID ================= */}
          <div className="row g-3 g-md-4 dashboard-main-content">
            {/* RECENT PENDING APPLICATIONS - Full width */}
            <div className="col-12">
              <motion.div
                variants={fadeInVariants}
                custom={1}
                initial="hidden"
                animate="visible"
              >
                <SectionCard
                  title="Recent Pending Applications"
                  icon={<FaClock />}
                  subtitle="Latest applications awaiting review"
                  color={BRAND_COLORS.warning.main}
                  badge={`${pendingCount} Pending`}
                >
                  <div className="section-card-body">
                    <div className="recent-apps-grid">
                      {sortedRecent.length > 0 ? (
                        sortedRecent.slice(0, 3).map((app) => (
                          <div key={app._id} className="recent-app-card">
                            <div className="app-card-top">
                              <div className="app-lead">
                                <div className="app-avatar">{app.fullName.charAt(0).toUpperCase()}</div>
                                <div className="app-info">
                                  <div className="app-name">{app.fullName}</div>
                                  <div className="app-id">{app._id.slice(-6).toUpperCase()}</div>
                                </div>
                              </div>
                            </div>
                            <div className="app-card-body">
                              <div className="app-meta-row">
                                <div className="app-status">
                                  <span className="status-badge status-pending">Pending</span>
                                </div>
                                <div className="app-date">Applied: {formatApplicationDate(app.createdAt)}</div>
                              </div>
                              <div className="app-email-group">
                                <span className="app-email-label">Email</span>
                                <a className="app-email" href={`mailto:${app.email}`}>
                                  {app.email}
                                </a>
                              </div>
                            </div>
                            <button className="app-review-btn" onClick={() => navigate(`/college/view-student/${app._id}`)}>
                              <FaEye className="me-1" /> Review
                            </button>
                          </div>
                        ))
                      ) : (
                        <div className="recent-apps-empty">
                          <EmptyState
                            icon={<FaCheckCircle style={{ color: BRAND_COLORS.success.main }} />}
                            title="No pending applications"
                            message="All student applications have been processed."
                            success={true}
                          />
                        </div>
                      )}
                    </div>
                    {pendingCount > 0 && (
                      <div className="recent-apps-view-all">
                        <a
                          onClick={() => navigate("/admission/applications")}
                          className="view-all-link"
                          role="link"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              navigate("/admission/applications");
                            }
                          }}
                        >
                          View All Applications
                          <span className="view-all-count">{pendingCount}</span>
                          <FaArrowRight className="view-all-arrow" aria-hidden="true" />
                        </a>
                      </div>
                    )}
                  </div>
                </SectionCard>
              </motion.div>
            </div>


          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}

/* ================= ERROR DISPLAY ================= */
function ErrorDisplay({ message, onRetry }) {
  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      justifyContent: 'center',
      alignItems: 'center',
      background: 'linear-gradient(135deg, #f8fafc 0%, #f5f7fb 100%)',
      padding: '2rem'
    }}>
      <div style={{
        backgroundColor: 'white',
        borderRadius: '1.5rem',
        boxShadow: '0 10px 40px rgba(0, 0, 0, 0.08)',
        maxWidth: '500px',
        width: '100%',
        padding: '2.5rem',
        textAlign: 'center'
      }}>
        <div style={{
          width: '80px',
          height: '80px',
          borderRadius: '50%',
          backgroundColor: 'rgba(220, 53, 69, 0.1)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          margin: '0 auto 1.5rem',
          color: BRAND_COLORS.danger.main,
          fontSize: '3rem'
        }}>
          <FaExclamationTriangle />
        </div>
        <h3 style={{
          margin: '0 0 0.5rem 0',
          fontWeight: 700,
          color: '#1e293b',
          fontSize: '1.75rem'
        }}>
          Dashboard Error
        </h3>
        <p style={{
          color: '#64748b',
          marginBottom: '1.5rem',
          lineHeight: 1.6
        }}>
          {message}
        </p>
        <motion.button
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
          onClick={onRetry}
          className="dashboard-btn"
          style={{
            backgroundColor: BRAND_COLORS.primary.main,
            color: 'white',
            border: 'none',
            padding: 'clamp(0.75rem, 2vw, 0.875rem) clamp(1.5rem, 3vw, 2rem)',
            borderRadius: '12px',
            fontSize: '1rem',
            fontWeight: 600,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            margin: '0 auto',
            boxShadow: '0 4px 15px rgba(26, 75, 109, 0.3)',
            minHeight: '48px'
          }}
        >
          <motion.div variants={spinVariants} animate="animate">
            <FaSyncAlt />
          </motion.div>
          Refresh Dashboard
        </motion.button>
      </div>
    </div>
  );
}

/* ================= STAT CARD ================= */
function StatCard({ icon: Icon, label, value, color, gradient, subtitle, path }) {
  const navigate = useNavigate();
  const isClickable = !!path;
  const iconBg = {
    '#C58A00': '#FFF4D6',
    '#219653': '#E5F5EA',
    '#D9364C': '#FCE8EA',
  }[color] || '#F3F4F6';
  return (
    <motion.div
      className={`stat-card${isClickable ? ' stat-card--clickable' : ''}`}
      style={{ "--stat-card-color": color }}
      tabIndex={0}
      role="region"
      aria-label={`${label}: ${value}`}
      aria-current={isClickable ? 'page' : undefined}
      onClick={isClickable ? () => navigate(path) : undefined}
      onKeyDown={(e) => {
        if (isClickable && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          navigate(path);
        }
      }}
    >
      <div className="stat-card-icon" style={{ background: iconBg }}>
        <Icon style={{ color }} />
      </div>
      {isClickable && (
        <div className="stat-card-arrow">
          <ArrowUpRight />
        </div>
      )}
      <div className="stat-card-content">
        <div className="card-value">{value}</div>
        <div className="card-label">{label}</div>
        {subtitle && <div className="card-subtitle">{subtitle}</div>}
      </div>
      <div className="stat-card-accent" style={{ backgroundColor: color }}></div>
    </motion.div>
  );
}

/* ================= SECTION CARD ================= */
function SectionCard({ title, icon, subtitle, color, badge, children }) {
  return (
    <div className="section-card">
      <div className="section-card-header">
        <h3 className="section-card-title">
          <span className="section-card-icon" style={{ color }}>{icon}</span>
          {title}
          {badge && <span className="section-card-badge">{badge}</span>}
        </h3>
        {subtitle && (
          <span className="section-card-subtitle">
            {subtitle}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

/* ================= QUICK ACTION CARD ================= */
function QuickActionCard({ icon: Icon, label, path }) {
  const navigate = useNavigate();

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
      whileHover={{ y: -3, transition: { duration: 0.2 } }}
      onClick={() => navigate(path)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          navigate(path);
        }
      }}
      className="quick-action-card"
      tabIndex={0}
      role="button"
      aria-label={label}
    >
      <div className="quick-action-icon">
        <Icon />
      </div>
      <div className="quick-action-label">{label}</div>
      <div className="quick-action-arrow">
        <ArrowUpRight />
      </div>
    </motion.div>
  );
}

/* ================= APPLICATION ITEM ================= */
function ApplicationItem({ application, delay = 0, onClick }) {
  const handleClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (onClick) onClick();
  };

  return (
    <motion.div
      initial={{ opacity: 0, x: -20 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: delay, duration: 0.5 }}
      whileHover={{ x: 5, backgroundColor: '#f8fafc', borderColor: '#cbd5e1' }}
      whileTap={{ scale: 0.99 }}
      onClick={handleClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
      className="student-item"
      tabIndex={0}
      role="button"
      aria-label={`Review application for ${application.fullName}`}
      onFocus={(e) => {
        e.currentTarget.style.outline = '2px solid #1a4b6d';
        e.currentTarget.style.outlineOffset = '2px';
        e.currentTarget.style.backgroundColor = '#f8fafc';
        e.currentTarget.style.borderColor = '#cbd5e1';
      }}
      onBlur={(e) => {
        e.currentTarget.style.outline = 'none';
        e.currentTarget.style.backgroundColor = 'white';
        e.currentTarget.style.borderColor = '#e2e8f0';
      }}
    >
      <div className="student-item-avatar">
        {application.fullName.charAt(0).toUpperCase()}
      </div>
      <div className="student-item-content">
        <div className="student-item-name">
          {application.fullName}
        </div>
        <div className="student-item-status">
          <span className="status-badge status-pending">
            <FaClock size={14} />
            <span className="status-text">Pending Review</span>
          </span>
        </div>
        <div className="student-item-meta">
          <div className="meta-item">
            <span className="meta-label">Email:</span>
            <span className="meta-value">{application.email}</span>
          </div>
          <div className="meta-item">
            <span className="meta-label">Applied:</span>
            <span className="meta-value">{new Date(application.createdAt).toLocaleDateString()}</span>
          </div>
          <div className="meta-item">
            <span className="meta-label">ID:</span>
            <span className="meta-value">{application._id.slice(-6).toUpperCase()}</span>
          </div>
        </div>
      </div>
      <div className="student-item-action">
        <div className="action-button">
          <FaEye size={16} />
        </div>
      </div>
    </motion.div>
  );
}

/* ================= EMPTY STATE ================= */
function EmptyState({ icon, title, message, success = false }) {
  return (
    <div className="empty-state">
      <div className="empty-state-icon" style={{ opacity: success ? 0.9 : 0.6, color: success ? BRAND_COLORS.success.main : '#e2e8f0' }}>
        {icon}
      </div>
      <h4 className="empty-state-title">{title}</h4>
      <p className="empty-state-message">{message}</p>
    </div>
  );
}
