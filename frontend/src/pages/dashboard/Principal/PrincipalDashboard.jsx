import React, { useContext, useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { AuthContext } from "../../../auth/AuthContext";
import api from "../../../api/axios";
import { Container, Row, Col, Card, Badge } from "react-bootstrap";
import { toast } from "react-toastify";
import { motion, AnimatePresence } from "framer-motion";
import ApiError from "../../../components/ApiError";
import { logger } from "../../../utils/logger";
import LogoImage, { preloadLogo } from "../../../components/common/LogoImage";
import "./PrincipalDashboard.css";

import {
  FaUsers,
  FaChalkboardTeacher,
  FaLayerGroup,
  FaUserCheck,
  FaUserGraduate,
  FaClock,
  FaCheckCircle,
  FaExclamationTriangle,
  FaArrowRight,
  FaEye,
  FaChartLine,
  FaEnvelope,
  FaMapMarkerAlt,
  FaPhone,
  FaCalendarAlt,
  FaBuilding,
  FaBook,
  FaMoneyBillWave,
  FaClipboardCheck,
  FaTimes,
  FaBarcode,
  FaCopy,
  FaCheck,
} from "react-icons/fa";
import {
  LuGraduationCap as GraduationCap,
  LuPresentation as Presentation,
  LuLayers as Layers,
  LuBookOpen as BookOpen,
  LuUserRoundCheck as UserRoundCheck,
  LuCircleCheck as CircleCheck,
  LuClock as Clock,
  LuCircleX as CircleX,
  LuUsers as Users,
  LuArrowUpRight,
  LuBuilding2 as BuildingIcon,
  LuBook as BookIcon,
  LuUserRound as StaffIcon,
  LuUserRoundCheck as StudentIcon,
  LuDollarSign as FeeIcon,
  LuActivity as AnalyticsIcon,
} from "react-icons/lu";
import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  Tooltip,
  Legend,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
} from "recharts";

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

const CHART_COLORS = ['#28a745', '#ffc107', '#dc3545', '#17a2b8', '#6f42c1'];

const fadeInVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: () => ({
    opacity: 1,
    y: 0,
    transition: { duration: 0.3, ease: "easeOut" }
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

/* ================= SAFE CLIPBOARD HELPER ================= */
const copyToClipboard = async (text) => {
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const textArea = document.createElement("textarea");
    textArea.value = text;
    textArea.style.position = "fixed";
    textArea.style.opacity = "0";
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    const successful = document.execCommand("copy");
    document.body.removeChild(textArea);
    return successful;
  } catch {
    return false;
  }
};

/* ================= DATE FORMAT HELPER ================= */
const formatRegistrationDate = (dateValue) => {
  if (!dateValue) return "—";
  const date = new Date(dateValue);
  if (isNaN(date.getTime())) return "—";
  const day = String(date.getDate()).padStart(2, "0");
  const month = date.toLocaleString("en-US", { month: "short" });
  const year = date.getFullYear();
  return `${day} ${month} ${year}`;
};

function StatCard({ icon: Icon, label, value, iconBg, iconColor, subtitle, path, loading = false }) {
  const navigate = useNavigate();

  const handleCardClick = () => {
    if (path) navigate(path);
  };

  return (
    <motion.div
      whileTap={{ scale: 0.98 }}
      className="stat-card"
      role="button"
      tabIndex={0}
      aria-label={`${label}: ${loading ? "Loading" : value}`}
      aria-busy={loading}
      onClick={handleCardClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleCardClick();
        }
      }}
      onFocus={(e) => {
        e.currentTarget.style.boxShadow = '0 5px 14px rgba(15, 58, 74, 0.08)';
        e.currentTarget.style.outline = '2px solid #1689A3';
        e.currentTarget.style.outlineOffset = '2px';
        e.currentTarget.style.borderColor = '#1689A3';
      }}
      onBlur={(e) => {
        e.currentTarget.style.boxShadow = '0 2px 8px rgba(15, 58, 74, 0.04)';
        e.currentTarget.style.outline = 'none';
        e.currentTarget.style.borderColor = '#E2E8EC';
      }}
    >
      <div className="stat-card-header">
        <div className="stat-card-icon" style={{ background: iconBg }}>
          <Icon style={{ color: iconColor }} />
        </div>
        <LuArrowUpRight className="stat-card-arrow" />
      </div>
      <div className="stat-card-value">
        {loading ? (
          <span className="principal-dashboard-skeleton principal-stat-value-skeleton" aria-hidden="true" />
        ) : value}
      </div>
      <div className="stat-card-label">{label}</div>
      <div className="stat-card-description">{subtitle}</div>
    </motion.div>
  );
}

function SectionCard({ title, icon, subtitle, color, children, className = "", compactHeader = false }) {
  return (
    <div className={`section-card ${className}`}>
      <div className="section-card-header">
        {compactHeader ? (
          <>
            <span className="section-card-icon principal-quick-access-icon" style={{ color }}>{icon}</span>
            <div className="principal-quick-access-heading">
              <h3 className="section-card-title">{title}</h3>
              {subtitle && <span className="section-card-subtitle">{subtitle}</span>}
            </div>
          </>
        ) : (
          <>
            <h3 className="section-card-title">
              <span className="section-card-icon" style={{ color }}>{icon}</span>
              {title}
            </h3>
            {subtitle && (
              <span className="section-card-subtitle">
                {subtitle}
              </span>
            )}
          </>
        )}
      </div>
      {children}
    </div>
  );
}

function QuickActionCard({ icon: Icon, label, color, gradient, path, delay = 0 }) {
  const navigate = useNavigate();

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: delay, duration: 0.5 }}
      whileHover={{ y: -5, boxShadow: '0 10px 25px rgba(0, 0, 0, 0.15)', borderColor: color }}
      whileTap={{ scale: 0.98 }}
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
      onFocus={(e) => {
        e.currentTarget.style.outline = '2px solid #1a4b6d';
        e.currentTarget.style.outlineOffset = '2px';
      }}
      onBlur={(e) => {
        e.currentTarget.style.outline = 'none';
      }}
    >
      <div className="quick-action-icon" style={{ background: gradient }}>
        <Icon />
      </div>
      <div className="quick-action-label">{label}</div>
      <div className="quick-action-arrow">
        <FaArrowRight />
      </div>
    </motion.div>
  );
}

function StudentItem({ student, isPending = false, onClick }) {
  const getStatusColor = (status) => {
    switch (status?.toUpperCase()) {
      case "APPROVED":
        return BRAND_COLORS.success.main;
      case "REJECTED":
        return BRAND_COLORS.danger.main;
      case "PENDING":
        return BRAND_COLORS.warning.main;
      default:
        return BRAND_COLORS.secondary.main;
    }
  };

  const getStatusIcon = (status) => {
    switch (status?.toUpperCase()) {
      case "APPROVED":
        return <FaCheckCircle />;
      case "REJECTED":
        return <FaExclamationTriangle />;
      case "PENDING":
        return <FaClock />;
      default:
        return <FaUserCheck />;
    }
  };

  return (
    <motion.div
      whileHover={{ x: 5, backgroundColor: '#f8fafc', borderColor: '#cbd5e1' }}
      whileTap={{ scale: 0.99 }}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
      className="student-item"
      tabIndex={0}
      role="button"
      aria-label={`View ${student.fullName}`}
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
        {student.fullName.charAt(0).toUpperCase()}
      </div>
      <div className="student-item-content">
        <div className="student-item-name">
          {student.fullName}
        </div>
        <div className="student-item-status">
          {isPending ? (
            <span className="status-badge status-pending">
              <FaClock size={14} />
              <span className="status-text">Pending</span>
            </span>
          ) : (
            <span className="status-badge" style={{ backgroundColor: `${getStatusColor(student.status)}15`, color: getStatusColor(student.status) }}>
              {getStatusIcon(student.status)}
              {student.status}
            </span>
          )}
        </div>
      </div>
      <div className="student-item-action">
        <FaEye size={16} />
      </div>
    </motion.div>
  );
}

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

const ProgressRing = ({ percentage, color, size = 96, strokeWidth = 8 }) => {
  const radius = (size - strokeWidth) / 2;
  const circumference = radius * 2 * Math.PI;
  const offset = circumference - (percentage / 100) * circumference;

  return (
    <svg
      width={size}
      height={size}
      className="progress-ring"
      role="img"
      aria-label={`${percentage}% pending`}
    >
      <circle
        className="progress-ring-bg"
        strokeWidth={strokeWidth}
        fill="transparent"
        r={radius}
        cx={size / 2}
        cy={size / 2}
      />
      <circle
        className="progress-ring-circle"
        strokeWidth={strokeWidth}
        fill="transparent"
        r={radius}
        cx={size / 2}
        cy={size / 2}
        style={{
          strokeDasharray: circumference,
          strokeDashoffset: offset,
          stroke: color
        }}
      />
      <text x="50%" y="50%" textAnchor="middle" dy=".3em" className="progress-ring-text">
        {percentage}%
      </text>
    </svg>
  );
};

export default function PrincipalDashboard() {
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();

  const [stats, setStats] = useState({
    totalStudents: 0,
    totalTeachers: 0,
    totalDepartments: 0,
    totalCourses: 0,
    pendingAdmissions: 0,
    totalApproved: 0,
    totalRejected: 0,
    totalApplications: 0,
    approvedPercentage: 0,
    pendingPercentage: 0,
    rejectedPercentage: 0,
  });
  const [college, setCollege] = useState(null);
  const [recentStudents, setRecentStudents] = useState([]);
  const [departmentData, setDepartmentData] = useState([]);
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const [admissionLoading, setAdmissionLoading] = useState(true);
  const [departmentLoading, setDepartmentLoading] = useState(true);
  const [collegeLoading, setCollegeLoading] = useState(true);
  const [error, setError] = useState(null);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 60000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const reportLoadError = (err) => {
      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      const backendMessage = err.response?.data?.message;

      logger.error("Principal dashboard load error:", statusCode, errorCode, err);
      setError((currentError) => currentError || {
        message: backendMessage || "Failed to load dashboard data",
        statusCode,
        errorCode,
      });
    };

    api.get("/dashboard/principal")
      .then((res) => {
        const dData = res.data;
        if (dData?.college) {
          const docId = dData.college.logoDocumentId;
          if (docId) preloadLogo(docId);
          setCollege((prev) => ({ ...dData.college, ...(prev || {}) }));
        }

        setStats((currentStats) => ({
          ...currentStats,
          totalStudents: dData?.stats?.totalStudents || 0,
          totalTeachers: dData?.stats?.totalTeachers || 0,
          totalDepartments: dData?.stats?.totalDepartments || 0,
          totalCourses: dData?.stats?.totalCourses || 0,
          pendingAdmissions: dData?.stats?.pendingAdmissions || 0,
        }));
        setRecentStudents(dData?.recentStudents || []);
      })
      .catch(reportLoadError)
      .finally(() => setDashboardLoading(false));

    api.get("/reports/admissions/college-admin-summary")
      .then((res) => {
        const admData = res.data;
        setStats((currentStats) => ({
          ...currentStats,
          totalApproved: admData?.approved || 0,
          totalRejected: admData?.rejected || 0,
          totalApplications: admData?.totalApplications || 0,
          approvedPercentage: admData?.approvedPercentage || 0,
          pendingPercentage: admData?.pendingPercentage || 0,
          rejectedPercentage: admData?.rejectedPercentage || 0,
        }));
      })
      .catch(reportLoadError)
      .finally(() => setAdmissionLoading(false));

    api.get("/departments")
      .then((res) => {
        const deptData = Array.isArray(res.data) ? res.data :
                         Array.isArray(res.data?.departments) ? res.data.departments :
                         Array.isArray(res.data?.data) ? res.data.data : [];
        const deptChart = deptData.slice(0, 6).map(dept => ({
          name: dept.name?.length > 12 ? dept.name.substring(0, 12) + '...' : dept.name,
          Teachers: (dept.sanctionedFacultyCount || 0),
          Capacity: (dept.sanctionedStudentIntake || 0) / 10
        }));
        setDepartmentData(deptChart);
      })
      .catch(reportLoadError)
      .finally(() => setDepartmentLoading(false));

    api.get("/college/my-college")
      .then((res) => {
        if (res?.data) {
          const docId = res.data.documentRefs?.logo?.documentId || res.data.logoDocumentId;
          if (docId) preloadLogo(docId);
          setCollege((prev) => ({ ...(prev || {}), ...res.data }));
        }
      })
      .catch(reportLoadError)
      .finally(() => setCollegeLoading(false));
  }, []);

  // Copy institution code
  const handleCopyCode = async () => {
    if (!college?.code) return;
    const ok = await copyToClipboard(college.code);
    if (ok) {
      setCopiedCode(true);
      toast.success("Institution code copied!");
      setTimeout(() => setCopiedCode(false), 2000);
    } else {
      toast.error("Failed to copy code. Please copy manually.");
    }
  };

  const {
    totalStudents,
    totalTeachers,
    totalDepartments,
    totalCourses,
    pendingAdmissions,
    totalApproved,
    totalRejected,
    totalApplications,
    approvedPercentage,
    pendingPercentage,
    rejectedPercentage,
  } = stats;
  const approvalRate = approvedPercentage;
  const admissionsLoading = dashboardLoading || admissionLoading;
  const collegeInfoLoading = dashboardLoading || collegeLoading;

  const quickActions = [
    { icon: FaBuilding, label: "Departments", path: "/departments", color: BRAND_COLORS.info, count: totalDepartments },
    { icon: FaBook, label: "Courses", path: "/courses", color: BRAND_COLORS.success, count: totalCourses },
    { icon: FaChalkboardTeacher, label: "Staff", path: "/college/staff", color: BRAND_COLORS.warning, count: totalTeachers },
    { icon: FaUserGraduate, label: "Students", path: "/students/pending-approvals", color: BRAND_COLORS.primary, count: totalStudents },
  ];

  const admissionBreakdown = [
    { name: 'Approved', value: totalApproved, color: '#239B59' },
    { name: 'Pending', value: pendingAdmissions, color: '#E7AD12' },
    { name: 'Rejected', value: totalRejected, color: '#D94A5B' },
  ];

  const quickLinks = [
    { label: 'View Departments', path: '/departments', icon: BuildingIcon, iconColor: '#00897B', bgColor: '#E0F7FA' },
    { label: 'View Courses', path: '/courses', icon: BookIcon, iconColor: '#2E7D32', bgColor: '#E8F5E9' },
    { label: 'View Staff', path: '/college/staff', icon: StaffIcon, iconColor: '#F9A825', bgColor: '#FFFDE7' },
    { label: 'Review Students', path: '/students/pending-approvals', icon: StudentIcon, iconColor: '#0F4C5C', bgColor: '#E3F2FD' },
    { label: 'Fee Structures', path: '/fees/list', icon: FeeIcon, iconColor: '#C2185B', bgColor: '#FFEBEE' },
    { label: 'Analytics Reports', path: '/college-admin/reports-dashboard', icon: AnalyticsIcon, iconColor: '#607D8B', bgColor: '#F5F5F5' },
  ];

  const timeStr = currentTime.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });

  const dateStr = currentTime.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  });

  return (
    <AnimatePresence mode="wait">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="erp-page erp-viewport-min-100"
        style={{ background: "var(--bg-gradient)" }}
      >
        <div className="erp-page-content">
          {/* ================= HEADER ================= */}
          <motion.div
            variants={slideDownVariants}
            initial="hidden"
            animate="visible"
            className="dashboard-header"
          >
            <div className="dashboard-header-top">
              <div className="dashboard-header-brand">
                <div className="dashboard-header-logo" aria-hidden="true">
                  <LogoImage
                    documentId={
                      college?.documentRefs?.logo?.documentId ||
                      college?.logoDocumentId
                    }
                    size={54}
                  />
                </div>
                <div className="dashboard-header-titles">
                  <h1 className="dashboard-header-title">
                    {college?.name || 'Principal Dashboard'}
                  </h1>
                  <p className="dashboard-header-subtitle">
                    Real-time overview of institution's key metrics
                  </p>
                </div>
              </div>

              <div className="dashboard-header-actions">
                <div
                  className="dashboard-header-clock"
                  aria-label={`Current time: ${timeStr}, ${dateStr}`}
                  role="timer"
                >
                  <div className="dashboard-clock-time">{timeStr}</div>
                  <div className="dashboard-clock-date">{dateStr}</div>
                </div>

                <motion.button
                  whileHover={{ scale: 1.05, boxShadow: '0 8px 20px rgba(26, 75, 109, 0.4)' }}
                  whileTap={{ scale: 0.95 }}
                  onClick={() => navigate("/college/profile")}
                  className="dashboard-btn btn-profile"
                  onFocus={(e) => {
                    e.target.style.outline = '2px solid #1a4b6d';
                    e.target.style.outlineOffset = '2px';
                  }}
                  onBlur={(e) => {
                    e.target.style.outline = 'none';
                  }}
                >
                  <FaEye className="me-1" /> <span className="btn-text">View Profile</span>
                </motion.button>
              </div>
            </div>

            {/* Institution Info Chips (inside the same gradient container) */}
            {college ? (
              <div className="dashboard-header-info" aria-label="Institution metadata">
                <div className="dashboard-chip" title="Institution email">
                  <FaEnvelope className="dashboard-chip-icon" aria-hidden="true" />
                  <span>{college.email}</span>
                </div>

                <div className="dashboard-chip" title="Established year">
                  <FaCalendarAlt className="dashboard-chip-icon" aria-hidden="true" />
                  <span>Est. {college.establishedYear}</span>
                </div>

                <div className="dashboard-chip" title="Institution code">
                  <FaBarcode className="dashboard-chip-icon" aria-hidden="true" />
                  <span>Code: {college.code}</span>
                  <button
                    type="button"
                    className="dashboard-chip-copy"
                    onClick={handleCopyCode}
                    title="Copy institution code"
                    aria-label="Copy institution code"
                  >
                    {copiedCode ? <FaCheck style={{ color: "#86efac" }} /> : <FaCopy />}
                  </button>
                </div>

                <div className="dashboard-chip dashboard-chip-badge">
                  <FaCheckCircle aria-hidden="true" style={{ color: '#86efac' }} />
                  <span>Active Institution</span>
                </div>
              </div>
            ) : collegeInfoLoading ? (
              <div className="dashboard-header-info dashboard-header-info-loading" aria-label="Loading institution metadata" aria-busy="true">
                {[1, 2, 3, 4].map((chip) => (
                  <span
                    key={chip}
                    className={`principal-dashboard-skeleton dashboard-loading-chip dashboard-loading-chip-${chip}`}
                    aria-hidden="true"
                  />
                ))}
              </div>
            ) : null}
          </motion.div>



            {/* QUICK ACCESS */}
            <Col xs={12}>
              <motion.div
                variants={fadeInVariants}
                initial="hidden"
                animate="visible"
              >
                <SectionCard
                  title="Quick Access"
                  icon={<FaArrowRight />}
                  subtitle="Frequently used shortcuts"
                  color={BRAND_COLORS.secondary.main}
                  className="principal-quick-access-card"
                  compactHeader
                >
                  <div className="section-card-body">
                    <div className="quick-links-grid">
                      {quickLinks.map((link, idx) => (
                        <motion.div
                          key={idx}
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.25 }}
                          whileHover={{ boxShadow: '0 10px 25px rgba(0, 0, 0, 0.15)', borderColor: link.bgColor || '#1689A3' }}
                          whileTap={{ scale: 0.98 }}
                          onClick={() => navigate(link.path)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              navigate(link.path);
                            }
                          }}
                          className="quick-action-card compact"
                          tabIndex={0}
                          role="button"
                          aria-label={link.label}
                          onFocus={(e) => {
                            e.currentTarget.style.outline = '2px solid #1a4b6d';
                            e.currentTarget.style.outlineOffset = '2px';
                          }}
                          onBlur={(e) => {
                            e.currentTarget.style.outline = 'none';
                          }}
                        >
                          <div className="quick-action-icon" style={{ background: link.bgColor }}>
                            <link.icon strokeWidth={2} color={link.iconColor} />
                          </div>
                          <div className="quick-action-label">{link.label}</div>
                        </motion.div>
                      ))}
                    </div>
                  </div>
                </SectionCard>
              </motion.div>
            </Col>
          {/* ================= STATISTICS GRID ================= */}
          <motion.div
            variants={fadeInVariants}
            custom={0}
            initial="hidden"
            animate="visible"
            className="dashboard-section"
          >
            <div className="stat-card-grid">
              <StatCard
                icon={GraduationCap}
                label="Total Students"
                value={totalStudents}
                iconBg="#E8F5ED"
                iconColor="#258B55"
                subtitle="Enrolled students"
                path="/students/pending-approvals"
                loading={dashboardLoading}
              />
              <StatCard
                icon={Presentation}
                label="Total Teachers"
                value={totalTeachers}
                iconBg="#E6F5F5"
                iconColor="#219AA0"
                subtitle="Active faculty members"
                path="/college/staff"
                loading={dashboardLoading}
              />
              <StatCard
                icon={Layers}
                label="Total Departments"
                value={totalDepartments}
                iconBg="#FFF5DD"
                iconColor="#D49B13"
                subtitle="Academic departments"
                path="/departments"
                loading={dashboardLoading}
              />
              <StatCard
                icon={BookOpen}
                label="Total Courses"
                value={totalCourses}
                iconBg="#EAF1F7"
                iconColor="#24566B"
                subtitle="Active courses"
                path="/courses"
                loading={dashboardLoading}
              />
              <StatCard
                icon={UserRoundCheck}
                label="Pending Admissions"
                value={pendingAdmissions}
                iconBg="#FCEBED"
                iconColor="#D64A5B"
                subtitle="Awaiting approval"
                path="/students/pending-approvals"
                loading={dashboardLoading}
              />
              <StatCard
                icon={CircleCheck}
                label="Approval Rate"
                value={`${approvalRate}%`}
                iconBg="#E8F5ED"
                iconColor="#258B55"
                subtitle="Approved applications"
                path="/college-admin/reports-dashboard"
                loading={admissionLoading}
              />
            </div>
          </motion.div>

          {/* ================= MAIN CONTENT GRID ================= */}
          <Row className="g-3 g-md-4 dashboard-main-content">
            {/* PENDING ADMISSIONS */}
            <Col xs={12} lg={6}>
              <motion.div
                variants={fadeInVariants}
                custom={1}
                initial="hidden"
                animate="visible"
              >
                <div className="principal-approval-card">
                  <SectionCard
                    title="Pending Approvals"
                    subtitle="Admission overview"
                    icon={<FaClipboardCheck />}
                    color="#D64A5B"
                  >
                    <div className="section-card-body principal-approval-body">
                      {admissionsLoading ? (
                        <div className="principal-approval-loading" role="status" aria-label="Loading admissions">
                          <div className="principal-dashboard-skeleton principal-approval-loading-total" />
                          <div className="principal-approval-status-grid">
                            {[1, 2, 3].map((status) => (
                              <div className="principal-approval-status principal-approval-loading-status" key={status}>
                                <span className="principal-dashboard-skeleton principal-approval-loading-icon" />
                                <span className="principal-dashboard-skeleton principal-approval-loading-copy" />
                              </div>
                            ))}
                          </div>
                          <div className="principal-approval-loading-distribution">
                            <span className="principal-dashboard-skeleton principal-approval-loading-heading" />
                            <span className="principal-dashboard-skeleton principal-approval-loading-bar" />
                            <span className="principal-dashboard-skeleton principal-approval-loading-labels" />
                          </div>
                        </div>
                      ) : totalApplications > 0 ? (
                        <>
                          <div className="principal-approval-total">
                            <div className="principal-approval-total-value">{totalApplications}</div>
                            <div className="principal-approval-total-label">Total Applications</div>
                          </div>

                          <div className="principal-approval-status-grid">
                            <div className="principal-approval-status status-approved">
                              <span className="status-icon" style={{ color: BRAND_COLORS.success.main }}>
                                <FaCheckCircle />
                              </span>
                              <div className="status-info">
                                <div className="status-count">{totalApproved}</div>
                                <div className="status-name">Approved</div>
                              </div>
                            </div>
                            <div className="principal-approval-status status-pending">
                              <span className="status-icon" style={{ color: BRAND_COLORS.warning.main }}>
                                <FaClock />
                              </span>
                              <div className="status-info">
                                <div className="status-count">{pendingAdmissions}</div>
                                <div className="status-name">Pending</div>
                              </div>
                            </div>
                            <div className="principal-approval-status status-rejected">
                              <span className="status-icon" style={{ color: BRAND_COLORS.danger.main }}>
                                <FaTimes />
                              </span>
                              <div className="status-info">
                                <div className="status-count">{totalRejected}</div>
                                <div className="status-name">Rejected</div>
                              </div>
                            </div>
                          </div>

                          <div className="principal-approval-distribution">
                            <div className="principal-approval-distribution-heading">Application Distribution</div>
                            <div className="principal-approval-progress-bar">
                              <div
                                className="progress-segment progress-approved"
                                style={{ width: `${approvedPercentage}%`, backgroundColor: BRAND_COLORS.success.main }}
                              />
                              <div
                                className="progress-segment progress-pending"
                                style={{ width: `${pendingPercentage}%`, backgroundColor: BRAND_COLORS.warning.main }}
                              />
                              <div
                                className="progress-segment progress-rejected"
                                style={{ width: `${rejectedPercentage}%`, backgroundColor: BRAND_COLORS.danger.main }}
                              />
                            </div>
                            <div className="principal-approval-progress-labels">
                              <span className="progress-label-left">{approvedPercentage}% Approved</span>
                              {rejectedPercentage > 0 && <span className="progress-label-center">{rejectedPercentage}%</span>}
                              <span className="progress-label-right">{pendingPercentage}% Pending</span>
                            </div>
                          </div>
                        </>
                      ) : (
                        <EmptyState
                          icon={<FaCheckCircle style={{ color: BRAND_COLORS.success.main }} />}
                          title="All caught up!"
                          message="No pending student approvals"
                          success={true}
                        />
                      )}
                      <div className="principal-approval-actions">
                        <motion.button
                          whileHover={{ scale: 1.02 }}
                          whileTap={{ scale: 0.98 }}
                          onClick={() => navigate("/students/pending-approvals")}
                          className="dashboard-btn btn-review-all w-100"
                          onFocus={(e) => {
                            e.target.style.outline = '2px solid #1a4b6d';
                            e.target.style.outlineOffset = '2px';
                          }}
                          onBlur={(e) => {
                            e.target.style.outline = 'none';
                          }}
                        >
                          <FaArrowRight className="me-2" /> Review All Admissions
                        </motion.button>
                      </div>
                    </div>
                  </SectionCard>
                </div>
              </motion.div>
            </Col>

            {/* COLLEGE OVERVIEW */}
            <Col xs={12} lg={6}>
              <motion.div
                variants={fadeInVariants}
                custom={2}
                initial="hidden"
                animate="visible"
              >
                <div className="principal-college-overview-card">
                  <SectionCard
                    title="College Overview"
                    subtitle="Institution information"
                    icon={<FaBuilding />}
                    color="#1689A3"
                  >
                    <div className="section-card-body principal-college-body">
                      {college ? (
                        <>
                          <div className="principal-college-detail-row">
                            <span className="principal-college-detail-icon"><FaMapMarkerAlt /></span>
                            <div className="principal-college-detail-info">
                              <div className="principal-college-detail-label">ADDRESS</div>
                              <div className="principal-college-detail-value">{college.address}</div>
                            </div>
                          </div>
                          <div className="principal-college-divider" />
                          <div className="principal-college-detail-row">
                            <span className="principal-college-detail-icon"><FaEnvelope /></span>
                            <div className="principal-college-detail-info">
                              <div className="principal-college-detail-label">EMAIL ADDRESS</div>
                              <div className="principal-college-detail-value">{college.email}</div>
                            </div>
                          </div>
                          <div className="principal-college-divider" />
                          <div className="principal-college-detail-row">
                            <span className="principal-college-detail-icon"><FaPhone /></span>
                            <div className="principal-college-detail-info">
                              <div className="principal-college-detail-label">CONTACT NUMBER</div>
                              <div className="principal-college-detail-value">{college.contactNumber}</div>
                            </div>
                          </div>
                          <div className="principal-college-divider" />
                          <div className="principal-college-detail-row">
                            <span className="principal-college-detail-icon"><FaCalendarAlt /></span>
                            <div className="principal-college-detail-info">
                              <div className="principal-college-detail-label">ESTABLISHED</div>
                              <div className="principal-college-detail-value">{college.establishedYear}</div>
                            </div>
                          </div>
                        </>
                      ) : collegeInfoLoading ? (
                        <div className="principal-college-loading" role="status" aria-label="Loading college information">
                          {[1, 2, 3, 4].map((row, index) => (
                            <React.Fragment key={row}>
                              <div className="principal-college-detail-row">
                                <span className="principal-college-detail-icon">
                                  <span className="principal-dashboard-skeleton principal-college-loading-icon" />
                                </span>
                                <div className="principal-college-detail-info">
                                  <span className="principal-dashboard-skeleton principal-college-loading-label" />
                                  <span className="principal-dashboard-skeleton principal-college-loading-value" />
                                </div>
                              </div>
                              {index < 3 && <div className="principal-college-divider" />}
                            </React.Fragment>
                          ))}
                        </div>
                      ) : (
                        <p className="text-muted mb-0">College details not available</p>
                      )}
                      <div className="principal-college-actions">
                        <motion.button
                          whileHover={{ scale: 1.02 }}
                          whileTap={{ scale: 0.98 }}
                          onClick={() => navigate("/college/profile")}
                          className="dashboard-btn btn-outline-primary w-100"
                          onFocus={(e) => {
                            e.target.style.outline = '2px solid #1a4b6d';
                            e.target.style.outlineOffset = '2px';
                          }}
                          onBlur={(e) => {
                            e.target.style.outline = 'none';
                          }}
                        >
                          <FaEye className="me-2" /> View Full Profile
                        </motion.button>
                      </div>
                    </div>
                  </SectionCard>
                </div>
              </motion.div>
            </Col>

            {/* ADMISSION METRICS BREAKDOWN */}
            <Col xs={12}>
              <motion.div
                variants={fadeInVariants}
                custom={3}
                initial="hidden"
                animate="visible"
              >
                <SectionCard
                  title="Admission Metrics Breakdown"
                  icon={<FaClipboardCheck />}
                  color={BRAND_COLORS.success.main}
                >
                  <div className="section-card-body principal-admission-body">
                    <div className="principal-admission-grid">
                      {admissionsLoading ? [1, 2, 3, 4].map((card) => (
                        <div className="principal-admission-card principal-admission-loading-card" key={card}>
                          <span className="principal-dashboard-skeleton principal-admission-loading-icon" />
                          <span className="principal-dashboard-skeleton principal-admission-loading-value" />
                          <span className="principal-dashboard-skeleton principal-admission-loading-label" />
                          <span className="principal-dashboard-skeleton principal-admission-loading-description" />
                        </div>
                      )) : <>
                      <div className="principal-admission-card principal-card-approved">
                        <div className="principal-admission-icon principal-icon-approved">
                          <CircleCheck style={{ color: '#258B55' }} />
                        </div>
                        <div className="principal-admission-value">{approvedPercentage}%</div>
                        <div className="principal-admission-label">Approval Rate</div>
                        <div className="principal-admission-description">
                          {totalApproved} out of {totalApplications} applications approved
                        </div>
                      </div>
                      <div className="principal-admission-card principal-card-pending">
                        <div className="principal-admission-icon principal-icon-pending">
                          <Clock style={{ color: '#D49B13' }} />
                        </div>
                        <div className="principal-admission-value">{pendingPercentage}%</div>
                        <div className="principal-admission-label">Pending Rate</div>
                        <div className="principal-admission-description">
                          {pendingAdmissions} applications awaiting review
                        </div>
                      </div>
                      <div className="principal-admission-card principal-card-rejected">
                        <div className="principal-admission-icon principal-icon-rejected">
                          <CircleX style={{ color: '#D64A5B' }} />
                        </div>
                        <div className="principal-admission-value">{rejectedPercentage}%</div>
                        <div className="principal-admission-label">Rejected Rate</div>
                        <div className="principal-admission-description">
                          {totalRejected} applications not approved
                        </div>
                      </div>
                      <div className="principal-admission-card principal-card-total">
                        <div className="principal-admission-icon principal-icon-total">
                          <Users style={{ color: '#1689A3' }} />
                        </div>
                        <div className="principal-admission-value">{totalApplications}</div>
                        <div className="principal-admission-label">Applications</div>
                        <div className="principal-admission-description">
                          Approved + Pending + Rejected
                        </div>
                      </div>
                      </>}
                    </div>
                  </div>
                </SectionCard>
              </motion.div>
            </Col>

            {/* CHARTS */}
            <Col xs={12} lg={6}>
              <motion.div
                variants={fadeInVariants}
                custom={4}
                initial="hidden"
                animate="visible"
              >
                <div className="principal-chart-card principal-admission-overview-card">
                  <SectionCard
                    title="Admission Overview"
                    icon={<FaChartLine />}
                    subtitle="Application status distribution"
                    color="#1689A3"
                  >
                    <div className="section-card-body chart-body">
                      <div className="principal-donut-wrapper">
                        {admissionsLoading ? (
                          <div className="principal-donut-loading" role="status" aria-label="Loading admission chart">
                            <span className="principal-dashboard-skeleton principal-donut-loading-ring" />
                          </div>
                        ) : (
                          <>
                            <div className="principal-donut-chart">
                              <ResponsiveContainer width="100%" height="100%">
                                <PieChart>
                                  <Pie
                                    data={admissionBreakdown}
                                    cx="50%"
                                    cy="50%"
                                    innerRadius={70}
                                    outerRadius={95}
                                    paddingAngle={4}
                                    dataKey="value"
                                  >
                                    {admissionBreakdown.map((entry, index) => (
                                      <Cell key={`cell-${index}`} fill={entry.color} />
                                    ))}
                                  </Pie>
                                  <Tooltip
                                    contentStyle={{
                                      borderRadius: '8px',
                                      border: 'none',
                                      boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
                                    }}
                                  />
                                </PieChart>
                              </ResponsiveContainer>
                            </div>
                            <div className="principal-donut-center">
                              <div className="principal-donut-center-value">{totalApplications}</div>
                              <div className="principal-donut-center-label">Applications</div>
                            </div>
                          </>
                        )}
                      </div>
                      <div className="principal-donut-legend">
                        {admissionBreakdown.map((entry) => (
                          <div
                            key={entry.name}
                            className="principal-legend-item"
                          >
                            <span className="principal-legend-dot" style={{ backgroundColor: entry.color }} />
                            <span className="principal-legend-label">{entry.name}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </SectionCard>
                </div>
              </motion.div>
            </Col>

            <Col xs={12} lg={6}>
              <motion.div
                variants={fadeInVariants}
                custom={5}
                initial="hidden"
                animate="visible"
              >
                <div className="principal-chart-card principal-department-overview-card">
                  <SectionCard
                    title="Department Overview"
                    icon={<FaBook />}
                    subtitle="Faculty and capacity distribution"
                    color="#239B59"
                  >
                    <div className="section-card-body chart-body">
                      <div className="principal-chart-content">
                        {departmentLoading ? (
                          <div className="principal-bar-chart principal-dashboard-skeleton principal-department-loading" role="status" aria-label="Loading department chart" />
                        ) : (
                          <div className="principal-bar-chart">
                            <ResponsiveContainer width="100%" height={350}>
                              <BarChart data={departmentData} margin={{ top: 20, right: 30, left: 0, bottom: 10 }}>
                                <CartesianGrid strokeDasharray="3 3" stroke="#e9ecef" vertical={false} />
                                <XAxis
                                  dataKey="name"
                                  fontSize={11}
                                  tick={{ fill: '#6c757d', rotate: 0 }}
                                  axisLine={false}
                                  tickLine={false}
                                  height={60}
                                />
                                <YAxis fontSize={12} tick={{ fill: '#6c757d' }} axisLine={false} tickLine={false} />
                                <Tooltip
                                  cursor={{ fill: 'rgba(0,0,0,0.03)' }}
                                  contentStyle={{
                                    borderRadius: '8px',
                                    border: 'none',
                                    boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
                                  }}
                                />
                                <Bar dataKey="Teachers" fill="#239B59" radius={[4, 4, 0, 0]} />
                                <Bar dataKey="Capacity" fill="#19A2B4" radius={[4, 4, 0, 0]} />
                              </BarChart>
                            </ResponsiveContainer>
                          </div>
                        )}
                        <div className="principal-bar-legend">
                          <div className="principal-legend-item">
                            <span className="principal-legend-dot" style={{ backgroundColor: '#19A2B4' }} />
                            <span className="principal-legend-label">Capacity</span>
                          </div>
                          <div className="principal-legend-item">
                            <span className="principal-legend-dot" style={{ backgroundColor: '#239B59' }} />
                            <span className="principal-legend-label">Teachers</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </SectionCard>
                </div>
              </motion.div>
            </Col>

            {/* RECENT ADMISSIONS */}
            <Col xs={12}>
              <motion.div
                variants={fadeInVariants}
                custom={6}
                initial="hidden"
                animate="visible"
              >
                <div className="principal-recent-admissions-card">
                  <SectionCard
                    title="Recent Admissions"
                    icon={<FaUserGraduate />}
                    subtitle="Latest student registrations"
                    color={BRAND_COLORS.primary.main}
                  >
                    <div className="section-card-body p-0">
                      {dashboardLoading ? (
                        <div className="principal-recent-loading" role="status" aria-label="Loading recent admissions">
                          {Array.from({ length: 6 }, (_, row) => (
                            <div className="principal-recent-loading-row" key={row}>
                              {Array.from({ length: 6 }, (_, cell) => (
                                <span className="principal-dashboard-skeleton principal-recent-loading-cell" key={cell} />
                              ))}
                            </div>
                          ))}
                        </div>
                      ) : recentStudents && recentStudents.length > 0 ? (
                        <div className="admissions-table-responsive">
                          <table className="admissions-table">
                            <thead>
                              <tr>
                                <th>Student</th>
                                <th>Course</th>
                                <th>Department</th>
                                <th>Status</th>
                                <th>Registered</th>
                                <th className="text-end">Actions</th>
                              </tr>
                            </thead>
                            <tbody>
                              {recentStudents.slice(0, 5).map((student) => {
                                const status = student.status || "UNKNOWN";
                                const formattedDate = formatRegistrationDate(student.createdAt);
                                const initials = student.fullName?.charAt(0)?.toUpperCase() || "S";
                                return (
                                  <tr key={student._id}>
                                    <td className="student-col">
                                      <div className="student-cell">
                                        <div className="avatar-circle">{initials}</div>
                                        <div>
                                          <div className="student-name">{student.fullName}</div>
                                          <div className="student-email">{student.email}</div>
                                        </div>
                                      </div>
                                    </td>
                                    <td className="course-col">{student.course_id?.name || "N/A"}</td>
                                    <td className="department-col">{student.department_id?.name || "N/A"}</td>
                                    <td className="status-col">
                                      <span className={`status-badge status-${status.toLowerCase()}`}>
                                        {status}
                                      </span>
                                    </td>
                                    <td className="registered-col">{formattedDate}</td>
                                    <td className="actions-col text-end">
                                      <motion.button
                                        whileHover={{ scale: 1.02 }}
                                        whileTap={{ scale: 0.98 }}
                                        onClick={() => {
                                          if (student.status === "PENDING") {
                                            navigate(`/college/view-student/${student._id}`);
                                          } else {
                                            navigate(`/college/view-approved-student/${student._id}`);
                                          }
                                        }}
                                        className="dashboard-btn btn-view btn-outline-primary"
                                        onFocus={(e) => {
                                          e.target.style.outline = "2px solid #1a4b6d";
                                          e.target.style.outlineOffset = "2px";
                                        }}
                                        onBlur={(e) => {
                                          e.target.style.outline = "none";
                                        }}
                                      >
                                        <FaEye className="me-1" /> View
                                      </motion.button>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <EmptyState
                          icon={<FaUserGraduate />}
                          title="No recent admissions"
                          message="New student registrations will appear here"
                        />
                      )}
                      {recentStudents && recentStudents.length > 5 && (
                        <div className="section-card-footer">
                          <motion.button
                            whileHover={{ scale: 1.02 }}
                            whileTap={{ scale: 0.98 }}
                            onClick={() => navigate("/students/pending-approvals")}
                            className="dashboard-btn btn-view-all btn-primary w-100"
                            onFocus={(e) => {
                              e.target.style.outline = "2px solid #1a4b6d";
                              e.target.style.outlineOffset = "2px";
                            }}
                            onBlur={(e) => {
                              e.target.style.outline = "none";
                            }}
                          >
                            <FaEye className="me-2" /> View All Students
                          </motion.button>
                        </div>
                      )}
                    </div>
                  </SectionCard>
                </div>
              </motion.div>
            </Col>


          </Row>
          {error && (
            <ApiError
              title="Dashboard Loading Error"
              message={error.message}
              statusCode={error.statusCode}
              errorCode={error.errorCode}
              onRetry={() => window.location.reload()}
              onGoBack={() => navigate(-1)}
            />
          )}
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
