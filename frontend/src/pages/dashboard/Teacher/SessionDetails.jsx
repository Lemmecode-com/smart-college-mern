import React, { useContext, useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import api from "../../../api/axios";
import { AuthContext } from "../../../auth/AuthContext";
import Loading from "../../../components/Loading";
import ApiError from "../../../components/ApiError";
import ConfirmModal from "../../../components/ConfirmModal";
import AttendanceToggle from "../../../components/AttendanceToggle";
import { toast } from "react-toastify";
import Breadcrumb from "../../../components/Breadcrumb";
import PageHeader from "../../../components/PageHeader";
import {
  FaCalendarAlt,
  FaChalkboardTeacher,
  FaUsers,
  FaCheck,
  FaCheckCircle,
  FaTimesCircle,
  FaPercentage,
  FaSyncAlt,
  FaTrash,
  FaLock,
  FaEye,
  FaArrowLeft,
  FaInfoCircle,
  FaSave,
  FaDoorClosed,
  FaListAlt,
  FaUserGraduate,
  FaClock,
  FaUniversity,
  FaBook,
  FaEnvelope,
  FaEdit,
  FaTimes,
  FaGraduationCap,
} from "react-icons/fa";
// eslint-disable-next-line no-unused-vars
import { motion, AnimatePresence } from "framer-motion";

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

// Brand Color Palette
const BRAND_COLORS = {
  primary: {
    main: "#1a4b6d",
    gradient: "linear-gradient(135deg, #1a4b6d 0%, #0f3a4a 100%)",
  },
  success: {
    main: "#28a745",
    gradient: "linear-gradient(135deg, #28a745 0%, #218838 100%)",
  },
  info: {
    main: "#17a2b8",
    gradient: "linear-gradient(135deg, #17a2b8 0%, #138496 100%)",
  },
  warning: {
    main: "#ffc107",
    gradient: "linear-gradient(135deg, #ffc107 0%, #e0a800 100%)",
  },
  danger: {
    main: "#dc3545",
    gradient: "linear-gradient(135deg, #dc3545 0%, #c82333 100%)",
  },
  secondary: {
    main: "#6c757d",
    gradient: "linear-gradient(135deg, #6c757d 0%, #545b62 100%)",
  },
};

// Animation Variants - Optimized without scaling
const fadeInVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: (i) => ({
    opacity: 1,
    y: 0,
    transition: { delay: i * 0.08, duration: 0.6, ease: "easeOut" },
  }),
};

const slideDownVariants = {
  hidden: { opacity: 0, y: -30 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.5, ease: "easeOut" },
  },
};

const pulseVariants = {
  initial: { opacity: 1 },
  pulse: {
    opacity: [1, 0.85, 1],
    transition: { duration: 2, repeat: Infinity, ease: "easeInOut" },
  },
};

const spinVariants = {
  animate: {
    rotate: 360,
    transition: { duration: 1, repeat: Infinity, ease: "linear" },
  },
};

export default function SessionDetails() {
  const { sessionId } = useParams();
  const navigate = useNavigate();
  const authContext = useContext(AuthContext);
  const isHOD = authContext?.user?.role === "HOD";
  const dashboardPath = isHOD ? "/hod/dashboard" : "/teacher/dashboard";
  const sessionsLabel = isHOD ? "Department Sessions" : "My Sessions";

  const [session, setSession] = useState(null);
  const [records, setRecords] = useState([]);
  const [students, setStudents] = useState([]);
  const [attendance, setAttendance] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [retryCount, setRetryCount] = useState(0);
  const [isRetrying, setIsRetrying] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [closing, setClosing] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);
  const [isEditMode, setIsEditMode] = useState(false);

  const hasSavedRecords = records.length > 0;

  /* ================= PRELOAD ATTENDANCE HELPER ================= */
  const getAttendanceFromRecords = (studentList, recordList) => {
    const recordMap = new Map();
    (recordList || []).forEach((r) => {
      const sId = r.student_id?._id
        ? r.student_id._id.toString()
        : r.student_id
        ? r.student_id.toString()
        : null;
      if (sId && r.status) {
        recordMap.set(sId, r.status);
      }
    });

    const attendanceMap = {};
    (studentList || []).forEach((student) => {
      const sId = student._id?.toString() || student._id;
      if (sId) {
        attendanceMap[sId] = recordMap.get(sId) || "PRESENT";
      }
    });
    return attendanceMap;
  };

  /* ================= FETCH SESSION ================= */
  const fetchSession = async () => {
    try {
      const res = await api.get(`/attendance/sessions/${sessionId}`);
      setSession(res.data);
    } catch (err) {
      const errorMessage =
        err.response?.data?.message ||
        "Failed to load session details. Please try again.";
      const statusCode = err.response?.status;
      setError({ message: errorMessage, statusCode, errorCode: err.response?.data?.code });
    }
  };

  /* ================= FETCH RECORDS ================= */
  const fetchRecords = async () => {
    try {
      const res = await api.get(`/attendance/sessions/${sessionId}/records`);
      const recordList = res.data || [];
      setRecords(recordList);
      return recordList;
    } catch (err) {
      const errorMessage =
        err.response?.data?.message ||
        "Failed to load attendance records. Please try again.";
      const statusCode = err.response?.status;
      setError({ message: errorMessage, statusCode, errorCode: err.response?.data?.code });
      return [];
    }
  };

  /* ================= FETCH STUDENTS (ONLY IF OPEN) ================= */
  const fetchStudents = async () => {
    try {
      const res = await api.get(`/attendance/sessions/${sessionId}/students`);
      const studentList = res.data || [];
      setStudents(studentList);
      return studentList;
    } catch (err) {
      const errorMessage =
        err.response?.data?.message ||
        "Failed to load student list. Please try again.";
      const statusCode = err.response?.status;
      setError({ message: errorMessage, statusCode, errorCode: err.response?.data?.code });
      return [];
    }
  };

  useEffect(() => {
    if (students.length === 0) return;

    if (hasSavedRecords) {
      if (!isEditMode) {
        setAttendance(getAttendanceFromRecords(students, records));
      }
    } else {
      setAttendance((prev) => {
        const initial = {};
        students.forEach((student) => {
          const sId = student._id?.toString() || student._id;
          if (sId) {
            initial[sId] = prev[sId] || "PRESENT";
          }
        });
        return initial;
      });
    }
  }, [students, records, isEditMode, hasSavedRecords]);

  const handleCancelEdit = () => {
    setAttendance(getAttendanceFromRecords(students, records));
    setIsEditMode(false);
  };

  const handleMarkAll = (status) => {
    if (students.length === 0) return;
    const next = {};
    students.forEach((student) => {
      const sId = student._id?.toString() || student._id;
      if (sId) {
        next[sId] = status;
      }
    });
    setAttendance(next);
  };

  // Handle retry action
  const handleRetry = async () => {
    if (retryCount >= 3) return;
    setIsRetrying(true);
    setRetryCount((prev) => prev + 1);
    setError(null);
    setLoading(true);
    try {
      await Promise.all([fetchSession(), fetchRecords()]);
      if (session?.status === "OPEN") {
        await fetchStudents();
      }
    } finally {
      setLoading(false);
      setIsRetrying(false);
    }
  };

  // Handle go back action
  const handleGoBack = () => {
    navigate(-1);
  };

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        await Promise.all([fetchSession(), fetchRecords()]);
      } catch (err) {
        const errorMessage =
          err.response?.data?.message ||
          "Failed to load session data. Please try again.";
        const statusCode = err.response?.status;
        setError({ message: errorMessage, statusCode, errorCode: err.response?.data?.code });
      } finally {
        setLoading(false);
      }
    };
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  useEffect(() => {
    if (session?.status === "OPEN") {
      fetchStudents();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  /* ================= DELETE SESSION ================= */
  const deleteSession = async () => {
    setDeleting(true);
    try {
      await api.delete(`/attendance/sessions/${sessionId}`);
      toast.success("Session deleted successfully!", {
        position: "top-right",
        autoClose: 3000,
        icon: <FaCheckCircle />,
      });
      navigate("/attendance/sessions");
    } catch (err) {
      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      const isAuthError =
        statusCode === 401 ||
        (errorCode && AUTH_ERROR_CODES.has(errorCode));
      if (!isAuthError) {
        toast.error(
          err.response?.data?.message ||
            "Failed to delete session. Please try again.",
          {
            position: "top-right",
            autoClose: 5000,
            icon: <FaTimesCircle />,
          },
        );
      }
    } finally {
      setDeleting(false);
      setShowDeleteConfirm(false);
    }
  };

  /* ================= MARK / EDIT ATTENDANCE ================= */
  const saveAttendance = async () => {
    if (Object.keys(attendance).length === 0) {
      toast.warning(
        "Please mark attendance for at least one student before saving.",
        {
          position: "top-right",
          autoClose: 4000,
          icon: <FaInfoCircle />,
        },
      );
      return;
    }

    setSaving(true);
    try {
      const payload = {
        attendance: Object.keys(attendance).map((id) => ({
          student_id: id,
          status: attendance[id],
        })),
      };

      if (hasSavedRecords) {
        const res = await api.put(`/attendance/sessions/${sessionId}/edit`, payload);
        toast.success(res.data?.message || "Attendance updated successfully!", {
          position: "top-right",
          autoClose: 3000,
          icon: <FaCheckCircle />,
        });
        await fetchRecords();
        setIsEditMode(false);
      } else {
        const res = await api.post(`/attendance/sessions/${sessionId}/mark`, payload);
        toast.success(res.data?.message || "Attendance saved successfully!", {
          position: "top-right",
          autoClose: 3000,
          icon: <FaCheckCircle />,
        });
        await fetchRecords();
        setIsEditMode(false);
      }
    } catch (err) {
      const statusCode = err.response?.status;
      const errorCode =
        err.response?.data?.code || err.response?.data?.error?.code;
      const errorMessage =
        err.response?.data?.message || err.response?.data?.error?.message;
      const isAuthError =
        statusCode === 401 ||
        (errorCode && AUTH_ERROR_CODES.has(errorCode));

      if (errorCode === "SESSION_CLOSED") {
        toast.warning(
          errorMessage ||
            "This session is closed, so attendance can no longer be edited.",
          {
            position: "top-right",
            autoClose: 5000,
            icon: <FaInfoCircle />,
          },
        );
        setSession((prev) => (prev ? { ...prev, status: "CLOSED" } : prev));
        await fetchSession();
        await fetchRecords();
        setIsEditMode(false);
      } else if (errorCode === "ATTENDANCE_ALREADY_SAVED" || statusCode === 409) {
        toast.info(
          "Attendance already saved for this session. Loaded saved records. Use Edit Attendance to modify.",
          {
            position: "top-right",
            autoClose: 5000,
            icon: <FaInfoCircle />,
          },
        );
        await fetchRecords();
        setIsEditMode(false);
      } else if (!isAuthError) {
        toast.error(
          errorMessage ||
            "Failed to save attendance. Please try again.",
          {
            position: "top-right",
            autoClose: 5000,
            icon: <FaTimesCircle />,
          },
        );
      }
    } finally {
      setSaving(false);
    }
  };

  /* ================= CLOSE SESSION ================= */
  const closeSession = async () => {
    setClosing(true);
    try {
      await api.put(`/attendance/sessions/${sessionId}/close`);
      toast.success("Session closed successfully!", {
        position: "top-right",
        autoClose: 3000,
        icon: <FaCheckCircle />,
      });
      // Refresh session data instead of full page reload
      await fetchSession();
      await fetchRecords();
    } catch (err) {
      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      const isAuthError =
        statusCode === 401 ||
        (errorCode && AUTH_ERROR_CODES.has(errorCode));
      if (!isAuthError) {
        toast.error(
          err.response?.data?.message ||
            "Failed to close session. Please try again.",
          {
            position: "top-right",
            autoClose: 5000,
            icon: <FaTimesCircle />,
          },
        );
      }
    } finally {
      setClosing(false);
      setShowCloseConfirm(false);
    }
  };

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
          text="Loading Session Details..."
        />
      </div>
    </div>
  );
}

  if (error) {
    return (
      <ApiError
        title="Error Loading Session"
        message={error.message || "Failed to load session. Please try again."}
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

  if (!session) {
    return (
      <motion.div
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
        style={{
          margin: "2rem",
          padding: "2rem",
          borderRadius: "16px",
          backgroundColor: "white",
          boxShadow: "0 4px 20px rgba(0,0,0,0.08)",
          textAlign: "center",
          willChange: "opacity, transform",
          backfaceVisibility: "hidden",
        }}
      >
        <div
          style={{ fontSize: "4rem", marginBottom: "1rem", color: "#e2e8f0" }}
        >
          <FaListAlt />
        </div>
        <h3
          style={{ margin: "0 0 0.5rem 0", fontWeight: 600, color: "#1e293b" }}
        >
          Session Not Found
        </h3>
        <p style={{ color: "#64748b", marginBottom: "1.5rem" }}>
          The attendance session you're looking for doesn't exist or has been
          deleted.
        </p>
        <motion.button
          whileHover={{ y: -2, boxShadow: "0 8px 20px rgba(26, 75, 109, 0.3)" }}
          whileTap={{ y: 1 }}
          onClick={() => navigate("/attendance/sessions")}
          style={{
            backgroundColor: BRAND_COLORS.primary.main,
            color: "white",
            border: "none",
            padding: "0.75rem 1.75rem",
            borderRadius: "12px",
            fontSize: "1rem",
            fontWeight: 600,
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            gap: "0.5rem",
            boxShadow: "0 4px 15px rgba(26, 75, 109, 0.3)",
            willChange: "transform, box-shadow",
            backfaceVisibility: "hidden",
          }}
        >
          <FaArrowLeft /> Back to Sessions
        </motion.button>
      </motion.div>
    );
  }

  /* ================= CALCULATIONS ================= */
  const isSessionOpen = session.status === "OPEN";
  const showLiveAttendanceCounts =
    isSessionOpen && students.length > 0 && (!hasSavedRecords || isEditMode);
  const total = showLiveAttendanceCounts ? students.length : records.length;
  const present = showLiveAttendanceCounts
    ? students.filter((s) => (attendance[s._id] || "PRESENT") === "PRESENT").length
    : records.filter((r) => r.status === "PRESENT").length;
  const absent = showLiveAttendanceCounts
    ? students.filter((s) => attendance[s._id] === "ABSENT").length
    : records.filter((r) => r.status === "ABSENT").length;
  const percentage = total > 0 ? ((present / total) * 100).toFixed(1) : 0;
  const canToggleAttendance = isSessionOpen && (!hasSavedRecords || isEditMode) && !saving;
  const allPresentSelected =
    students.length > 0 &&
    students.every((s) => (attendance[s._id] || "PRESENT") === "PRESENT");
  const allAbsentSelected =
    students.length > 0 &&
    students.every((s) => attendance[s._id] === "ABSENT");

  return (
    <AnimatePresence mode="wait">
      <motion.div
        className="session-details-page"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        style={{
          minHeight: "100vh",
          background: "linear-gradient(135deg, #f8fafc 0%, #e0f2fe 100%)",
          paddingTop: "0.5rem",
          paddingBottom: "2rem",
          paddingLeft: "1rem",
          paddingRight: "1rem",
        }}
      >
        <div style={{ maxWidth: "100%", margin: "0 auto" }}>
          {/* ================= BREADCRUMB ================= */}
          <Breadcrumb
            items={[
              { label: "Dashboard", path: dashboardPath },
              { label: sessionsLabel, path: "/attendance/my-sessions-list" },
              { label: "Session Details" },
            ]}
          />

          {/* ================= HEADER ================= */}
          <motion.div
            variants={slideDownVariants}
            initial="hidden"
            animate="visible"
            className="session-details-header-wrap"
          >
            <PageHeader
              icon={FaGraduationCap}
              title="Attendance Session Details"
              subtitle={`${session.subject_id?.name || "N/A"} · Lecture #${session.lectureNumber}`}
              actions={
                <motion.div
                  className="session-details-status-pill"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.45rem",
                    padding: "0.5rem 1rem",
                    borderRadius: "999px",
                    fontWeight: 700,
                    fontSize: "0.88rem",
                    letterSpacing: "0.02em",
                    backgroundColor: isSessionOpen
                      ? "rgba(40, 167, 69, 0.22)"
                      : "rgba(255, 255, 255, 0.16)",
                    color: "#ffffff",
                    border: `1px solid ${isSessionOpen ? "rgba(134,239,172,0.55)" : "rgba(255,255,255,0.28)"}`,
                    boxShadow: isSessionOpen
                      ? "0 0 0 1px rgba(40,167,69,0.12)"
                      : "0 2px 8px rgba(0,0,0,0.08)",
                  }}
                >
                  {isSessionOpen ? <FaCheckCircle size={16} /> : <FaLock size={16} />}
                  {session.status}
                </motion.div>
              }
            >
              <div className="session-details-meta-row">
                <div className="session-details-meta-item">
                  <FaCalendarAlt className="session-details-meta-icon" />
                  <span className="session-details-meta-label">Session date</span>
                  <span className="session-details-meta-value">
                    {new Date(session.lectureDate).toLocaleDateString("en-IN", {
                      weekday: "long",
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    })}
                  </span>
                </div>
                <div className="session-details-meta-item">
                  <FaBook className="session-details-meta-icon" />
                  <span className="session-details-meta-label">Course</span>
                  <span className="session-details-meta-value">
                    {session.course_id?.name || "N/A"}
                  </span>
                </div>
              </div>
            </PageHeader>

            <style>{`
              .session-details-header-wrap .standard-page-header {
                background: linear-gradient(135deg, #0e3746 0%, #164e63 100%);
                border-radius: 16px;
                box-shadow: 0 10px 28px rgba(14, 55, 70, 0.18);
                border: 1px solid rgba(255,255,255,0.06);
              }
              .session-details-header-wrap .standard-page-header-icon {
                width: 56px;
                height: 56px;
                min-width: 56px;
                border-radius: 50%;
                background: rgba(255,255,255,0.14);
                border: 1px solid rgba(255,255,255,0.2);
                font-size: 1.55rem;
              }
              .session-details-header-wrap .standard-page-header-meta { margin-top: 12px; }
              .session-details-header-wrap .session-details-meta-row {
                display: flex;
                align-items: center;
                flex-wrap: wrap;
                gap: 0.75rem 1rem;
                width: 100%;
              }
              .session-details-header-wrap .session-details-meta-item {
                display: inline-flex;
                align-items: center;
                gap: 0.5rem;
                min-width: 0;
                padding: 0.45rem 0.75rem;
                border-radius: 10px;
                background: rgba(255,255,255,0.09);
                border: 1px solid rgba(255,255,255,0.12);
                color: rgba(255,255,255,0.95);
              }
              .session-details-header-wrap .session-details-meta-icon {
                flex-shrink: 0;
                font-size: 0.95rem;
                color: rgba(255,255,255,0.85);
              }
              .session-details-header-wrap .session-details-meta-label {
                font-size: 0.72rem;
                font-weight: 600;
                text-transform: uppercase;
                letter-spacing: 0.03em;
                color: rgba(255,255,255,0.65);
                white-space: nowrap;
              }
              .session-details-header-wrap .session-details-meta-value {
                font-size: 0.88rem;
                font-weight: 600;
                color: #ffffff;
                line-height: 1.3;
                overflow-wrap: anywhere;
              }
              .session-details-header-wrap .session-details-status-pill { flex-shrink: 0; }
              @media (max-width: 1024px) {
                .session-details-header-wrap .session-details-meta-row { gap: 0.6rem; }
                .session-details-header-wrap .session-details-meta-item { width: 100%; }
              }
              @media (max-width: 640px) {
                .session-details-header-wrap .session-details-meta-item {
                  align-items: flex-start;
                  flex-wrap: wrap;
                }
                .session-details-header-wrap .session-details-meta-label { width: auto; }
              }
            `}</style>
          </motion.div>

          {/* ================= SESSION STATS ================= */}
          <motion.div
            variants={fadeInVariants}
            custom={0}
            initial="hidden"
            animate="visible"
            style={{ marginBottom: "1.5rem" }}
          >
            <div
              style={{
                backgroundColor: "white",
                borderRadius: "1.5rem",
                boxShadow: "0 4px 20px rgba(0, 0, 0, 0.08)",
                padding: "1.5rem",
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
                gap: "1.25rem",
              }}
            >
              <StatItem
                icon={<FaUsers />}
                label="Total Students"
                value={total}
                color={BRAND_COLORS.primary.main}
              />
              <StatItem
                icon={<FaCheckCircle />}
                label="Present"
                value={present}
                color={BRAND_COLORS.success.main}
                subtitle={`${Math.round((present / total) * 100) || 0}% of total`}
              />
              <StatItem
                icon={<FaTimesCircle />}
                label="Absent"
                value={absent}
                color={BRAND_COLORS.danger.main}
                subtitle={`${Math.round((absent / total) * 100) || 0}% of total`}
              />
              <StatItem
                icon={<FaPercentage />}
                label="Attendance %"
                value={`${percentage}%`}
                color={
                  percentage >= 75
                    ? BRAND_COLORS.success.main
                    : BRAND_COLORS.warning.main
                }
                large
              />
            </div>
          </motion.div>

          {/* ================= ACTION BUTTONS (OPEN SESSION) ================= */}
          {isSessionOpen && (
            <motion.div
              variants={fadeInVariants}
              custom={1}
              initial="hidden"
              animate="visible"
              style={{ marginBottom: "1.5rem" }}
            >
              <div
                style={{
                  backgroundColor: "white",
                  borderRadius: "1.5rem",
                  boxShadow: "0 4px 20px rgba(0, 0, 0, 0.08)",
                  padding: "1.5rem",
                  display: "flex",
                  flexWrap: "wrap",
                  gap: "1rem",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    gap: "0.75rem",
                    flexWrap: "wrap",
                    justifyContent: "center",
                  }}
                >
                  {!hasSavedRecords && (
                    <ActionButton
                      icon={<FaSave />}
                      label="Save Attendance"
                      color={BRAND_COLORS.success.main}
                      onClick={saveAttendance}
                      loading={saving}
                      disabled={Object.keys(attendance).length === 0 || saving}
                    />
                  )}
                  {hasSavedRecords && !isEditMode && (
                    <ActionButton
                      icon={<FaEdit />}
                      label="Edit Attendance"
                      color={BRAND_COLORS.warning.main}
                      onClick={() => setIsEditMode(true)}
                      disabled={saving}
                    />
                  )}
                  {hasSavedRecords && isEditMode && (
                    <>
                      <ActionButton
                        icon={<FaSave />}
                        label="Save Changes"
                        color={BRAND_COLORS.success.main}
                        onClick={saveAttendance}
                        loading={saving}
                        disabled={saving}
                      />
                      <ActionButton
                        icon={<FaTimes />}
                        label="Cancel"
                        color={BRAND_COLORS.secondary.main}
                        onClick={handleCancelEdit}
                        disabled={saving}
                      />
                    </>
                  )}
                  <ActionButton
                    icon={<FaDoorClosed />}
                    label="Close Session"
                    color={BRAND_COLORS.warning.main}
                    onClick={() => setShowCloseConfirm(true)}
                    loading={closing}
                    disabled={saving}
                  />
                  <ActionButton
                    icon={<FaTrash />}
                    label="Delete Session"
                    color={BRAND_COLORS.danger.main}
                    onClick={() => setShowDeleteConfirm(true)}
                    loading={deleting}
                    disabled={saving}
                  />
                </div>
              </div>
            </motion.div>
          )}

          {/* ================= CLOSED SESSION BANNER ================= */}
          {!isSessionOpen && (
            <motion.div
              variants={fadeInVariants}
              custom={1}
              initial="hidden"
              animate="visible"
              style={{
                marginBottom: "1.5rem",
                padding: "1.25rem",
                borderRadius: "16px",
                backgroundColor: "#dbeafe",
                border: "1px solid #93c5fd",
                display: "flex",
                alignItems: "center",
                gap: "1rem",
                flexWrap: "wrap",
              }}
            >
              <FaLock
                size={24}
                style={{ color: BRAND_COLORS.primary.main, flexShrink: 0 }}
              />
              <div>
                <strong style={{ color: "#1e293b", fontSize: "1.1rem" }}>
                  Session Closed
                </strong>
                <p style={{ margin: "0.25rem 0 0 0", color: "#4a5568" }}>
                  This session is closed, so attendance can no longer be edited.
                  Attendance records are finalized.
                </p>
              </div>
            </motion.div>
          )}

          {/* ================= ATTENDANCE TABLE ================= */}
          <motion.div
            variants={fadeInVariants}
            custom={2}
            initial="hidden"
            animate="visible"
            style={{
              backgroundColor: "white",
              borderRadius: "1.5rem",
              boxShadow: "0 10px 40px rgba(0, 0, 0, 0.08)",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                padding: "1.5rem",
                borderBottom: "1px solid #e2e8f0",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "1rem",
              }}
            >
              <h2
                style={{
                  margin: 0,
                  fontSize: "1.5rem",
                  fontWeight: 700,
                  color: "#1e293b",
                  display: "flex",
                  alignItems: "center",
                  gap: "0.75rem",
                }}
              >
                {isSessionOpen ? (
                  <>
                    <FaUserGraduate
                      style={{ color: BRAND_COLORS.primary.main }}
                    />{" "}
                    {hasSavedRecords && !isEditMode
                      ? "Saved Attendance"
                      : isEditMode
                      ? "Edit Attendance"
                      : "Mark Attendance"}
                  </>
                ) : (
                  <>
                    <FaListAlt style={{ color: BRAND_COLORS.info.main }} />{" "}
                    Attendance Records
                  </>
                )}
              </h2>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.5rem",
                  backgroundColor: !isSessionOpen
                    ? "#dcfce7"
                    : hasSavedRecords
                    ? "#e0f2fe"
                    : "#ffedd5",
                  color: !isSessionOpen
                    ? "#166534"
                    : hasSavedRecords
                    ? "#0369a1"
                    : "#c2410c",
                  padding: "0.5rem 1rem",
                  borderRadius: "20px",
                  fontSize: "0.9rem",
                  fontWeight: 500,
                }}
              >
                <FaInfoCircle />{" "}
                {!isSessionOpen
                  ? `${records.length} records found`
                  : hasSavedRecords
                  ? `Attendance saved (${students.length} students)`
                  : `${students.length} students to mark`}
              </div>
            </div>

            {isSessionOpen ? (
              // OPEN SESSION: Mark Attendance Table
              <>
                {students.length > 0 && (
                  <div
                    style={{
                      padding: "0.875rem 1.5rem",
                      backgroundColor: "#f8fafc",
                      borderBottom: "1px solid #e2e8f0",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: "0.75rem",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "0.5rem",
                        flexWrap: "wrap",
                      }}
                    >
                      <span
                        style={{
                          fontSize: "0.88rem",
                          fontWeight: 600,
                          color: "#475569",
                          marginRight: "0.25rem",
                        }}
                      >
                        Quick Toggle (Default Present):
                      </span>
                      <button
                        type="button"
                        onClick={() => handleMarkAll("PRESENT")}
                        disabled={!canToggleAttendance || allPresentSelected}
                        aria-pressed={allPresentSelected}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "0.35rem",
                          padding: "0.45rem 0.9rem",
                          borderRadius: "8px",
                          fontSize: "0.85rem",
                          fontWeight: 600,
                          border: allPresentSelected
                            ? "1.5px solid #28a745"
                            : "1.5px solid #cbd5e1",
                          backgroundColor: allPresentSelected ? "#dcfce7" : "#ffffff",
                          color: allPresentSelected ? "#166534" : "#334155",
                          cursor:
                            !canToggleAttendance || allPresentSelected
                              ? "not-allowed"
                              : "pointer",
                          opacity: !canToggleAttendance ? 0.6 : 1,
                        }}
                      >
                        <FaCheck size={12} /> All Present
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMarkAll("ABSENT")}
                        disabled={!canToggleAttendance || allAbsentSelected}
                        aria-pressed={allAbsentSelected}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "0.35rem",
                          padding: "0.45rem 0.9rem",
                          borderRadius: "8px",
                          fontSize: "0.85rem",
                          fontWeight: 600,
                          border: allAbsentSelected
                            ? "1.5px solid #dc3545"
                            : "1.5px solid #cbd5e1",
                          backgroundColor: allAbsentSelected ? "#fee2e2" : "#ffffff",
                          color: allAbsentSelected ? "#991b1b" : "#334155",
                          cursor:
                            !canToggleAttendance || allAbsentSelected
                              ? "not-allowed"
                              : "pointer",
                          opacity: !canToggleAttendance ? 0.6 : 1,
                        }}
                      >
                        <FaTimes size={12} /> All Absent
                      </button>
                    </div>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "0.75rem",
                        fontSize: "0.85rem",
                        fontWeight: 600,
                      }}
                    >
                      <span style={{ color: "#15803d" }}>
                        Present: {present}
                      </span>
                      <span style={{ color: "#b91c1c" }}>
                        Absent: {absent}
                      </span>
                    </div>
                  </div>
                )}
                <div style={{ overflowX: "auto" }}>
                  {students.length > 0 ? (
                    <table
                      style={{
                        width: "100%",
                        borderCollapse: "collapse",
                        minWidth: "600px",
                      }}
                    >
                      <thead>
                        <tr
                          style={{
                            backgroundColor: "#f1f5f9",
                            borderBottom: "2px solid #e2e8f0",
                          }}
                        >
                          <th style={headerCellStyle}>Student</th>
                          <th style={headerCellStyle}>Email</th>
                          <th style={{ ...headerCellStyle, textAlign: "center" }}>
                            Status
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {students.map((student, idx) => (
                          <StudentRow
                            key={student._id}
                            student={student}
                            attendance={attendance[student._id] || "PRESENT"}
                            onChange={(status) =>
                              setAttendance((prev) => ({
                                ...prev,
                                [student._id]: status,
                              }))
                            }
                            delay={idx * 0.03}
                            disabled={hasSavedRecords && !isEditMode}
                          />
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <EmptyState
                      icon={<FaUsers />}
                      title="No Students Found"
                      message="No students are enrolled in this session. Please check the timetable configuration."
                    />
                  )}
                </div>
              </>
            ) : (
              // CLOSED SESSION: View Records Table
              <div style={{ overflowX: "auto" }}>
                {records.length > 0 ? (
                  <table
                    style={{
                      width: "100%",
                      borderCollapse: "collapse",
                      minWidth: "700px",
                    }}
                  >
                    <thead>
                      <tr
                        style={{
                          backgroundColor: "#f1f5f9",
                          borderBottom: "2px solid #e2e8f0",
                        }}
                      >
                        <th style={headerCellStyle}>Student</th>
                        <th style={headerCellStyle}>Email</th>
                        <th style={headerCellStyle}>Status</th>
                        <th style={headerCellStyle}>Marked At</th>
                      </tr>
                    </thead>
                    <tbody>
                      {records.map((record, idx) => (
                        <RecordRow
                          key={record._id || record.student_id?._id || `record-${idx}`}
                          record={record}
                          delay={idx * 0.03}
                        />
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <EmptyState
                    icon={<FaListAlt />}
                    title="No Attendance Records"
                    message="No attendance records have been marked for this session."
                  />
                )}
              </div>
            )}

            {/* Table Footer Actions */}
            {isSessionOpen && students.length > 0 && (
              <div
                style={{
                  padding: "1.25rem",
                  borderTop: "1px solid #e2e8f0",
                  backgroundColor: "#f8fafc",
                  display: "flex",
                  justifyContent: "center",
                  gap: "1rem",
                  flexWrap: "wrap",
                }}
              >
                <div
                  style={{
                    backgroundColor: "#dbeafe",
                    color: BRAND_COLORS.primary.main,
                    padding: "0.75rem 1.5rem",
                    borderRadius: "12px",
                    fontWeight: 500,
                    fontSize: "1.1rem",
                  }}
                >
                  {hasSavedRecords ? (
                    isEditMode ? (
                      <>
                        Editing attendance: <strong>{students.length} students</strong>
                      </>
                    ) : (
                      <>
                        Attendance saved (<strong>{students.length}</strong> students)
                      </>
                    )
                  ) : (
                    <>
                      Students to mark: <strong>{students.length}</strong>
                    </>
                  )}
                </div>
                {!hasSavedRecords && (
                  <ActionButton
                    icon={<FaSave />}
                    label="Save All Attendance"
                    color={BRAND_COLORS.primary.main}
                    onClick={saveAttendance}
                    loading={saving}
                    disabled={Object.keys(attendance).length === 0 || saving}
                    large
                  />
                )}
                {hasSavedRecords && !isEditMode && (
                  <ActionButton
                    icon={<FaEdit />}
                    label="Edit Attendance"
                    color={BRAND_COLORS.warning.main}
                    onClick={() => setIsEditMode(true)}
                    disabled={saving}
                    large
                  />
                )}
                {hasSavedRecords && isEditMode && (
                  <>
                    <ActionButton
                      icon={<FaSave />}
                      label="Save Changes"
                      color={BRAND_COLORS.success.main}
                      onClick={saveAttendance}
                      loading={saving}
                      disabled={saving}
                      large
                    />
                    <ActionButton
                      icon={<FaTimes />}
                      label="Cancel"
                      color={BRAND_COLORS.secondary.main}
                      onClick={handleCancelEdit}
                      disabled={saving}
                      large
                    />
                  </>
                )}
              </div>
            )}
          </motion.div>
        </div>

        {/* ================= CONFIRM MODALS ================= */}
        <ConfirmModal
          isOpen={showDeleteConfirm}
          onClose={() => setShowDeleteConfirm(false)}
          onConfirm={deleteSession}
          title="Delete Session"
          message={
            <>
              Are you sure you want to delete this attendance session?
              <br />
              <br />
              <strong style={{ color: BRAND_COLORS.danger.main }}>
                This action cannot be undone.
              </strong>
              <br />
              All attendance records for this session will be permanently
              deleted.
            </>
          }
          type="danger"
          confirmText="Delete Session"
          cancelText="Cancel"
          isLoading={deleting}
        />

        <ConfirmModal
          isOpen={showCloseConfirm}
          onClose={() => setShowCloseConfirm(false)}
          onConfirm={closeSession}
          title="Close Session"
          message={
            <>
              Are you sure you want to close this session?
              <br />
              <br />
              <strong>Attendance cannot be modified after closing.</strong>
              <br />
              All marked attendance will be finalized and saved.
            </>
          }
          type="warning"
          confirmText="Close Session"
          cancelText="Cancel"
          isLoading={closing}
        />
      </motion.div>
    </AnimatePresence>
  );
}

/* ================= STAT ITEM ================= */
function StatItem({ icon, label, value, color, subtitle, large = false }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
      style={{
        display: "flex",
        alignItems: "center",
        gap: "1rem",
        padding: "1rem",
        borderRadius: "16px",
        backgroundColor: `${color}08`,
        border: `1px solid ${color}20`,
        willChange: "opacity, transform",
        backfaceVisibility: "hidden",
      }}
    >
      <div
        style={{
          width: large ? "64px" : "52px",
          height: large ? "64px" : "52px",
          borderRadius: "16px",
          backgroundColor: `${color}15`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: color,
          fontSize: large ? "2rem" : "1.75rem",
          flexShrink: 0,
          boxShadow: `0 4px 12px ${color}20`,
        }}
      >
        {icon}
      </div>
      <div>
        <div
          style={{
            fontSize: "0.85rem",
            color: "#64748b",
            fontWeight: 500,
            marginBottom: "0.25rem",
            textTransform: "uppercase",
            letterSpacing: "0.5px",
          }}
        >
          {label}
        </div>
        <div
          style={{
            fontSize: large ? "2.25rem" : "1.75rem",
            fontWeight: 800,
            color: "#1e293b",
            lineHeight: 1,
          }}
        >
          {value}
        </div>
        {subtitle && (
          <div
            style={{
              fontSize: "0.85rem",
              color: color,
              fontWeight: 600,
              marginTop: "0.25rem",
            }}
          >
            {subtitle}
          </div>
        )}
      </div>
    </motion.div>
  );
}

/* ================= ACTION BUTTON ================= */
function ActionButton({
  icon,
  label,
  color,
  onClick,
  loading = false,
  disabled = false,
  large = false,
}) {
  return (
    <motion.button
      whileHover={{
        y: -2,
        boxShadow: loading || disabled ? "none" : `0 8px 20px ${color}40`,
      }}
      whileTap={{ y: 1 }}
      onClick={onClick}
      disabled={loading || disabled}
      style={{
        backgroundColor: loading || disabled ? "#cbd5e1" : color,
        color: "white",
        border: "none",
        padding: large ? "0.875rem 2rem" : "0.75rem 1.5rem",
        borderRadius: "12px",
        fontSize: large ? "1.1rem" : "1rem",
        fontWeight: 600,
        cursor: loading || disabled ? "not-allowed" : "pointer",
        display: "flex",
        alignItems: "center",
        gap: "0.5rem",
        transition: "all 0.3s ease",
        boxShadow: loading || disabled ? "none" : `0 4px 15px ${color}40`,
        minWidth: large ? "200px" : "auto",
        justifyContent: "center",
        willChange: "transform, box-shadow",
        backfaceVisibility: "hidden",
      }}
    >
      {loading ? (
        <>
          <motion.div variants={spinVariants} animate="animate">
            <FaSyncAlt size={large ? 18 : 16} />
          </motion.div>
          {large ? "Processing..." : "Loading..."}
        </>
      ) : (
        <>
          {icon}
          {label}
        </>
      )}
    </motion.button>
  );
}

/* ================= ACTION INFO ================= */
function ActionInfo({ children }) {
  return (
    <div
      style={{
        backgroundColor: "#dbeafe",
        color: BRAND_COLORS.primary.main,
        padding: "0.875rem 1.5rem",
        borderRadius: "16px",
        fontWeight: 500,
        fontSize: "1.05rem",
        display: "flex",
        alignItems: "center",
        gap: "0.75rem",
        flex: 1,
        maxWidth: "600px",
      }}
    >
      {children}
    </div>
  );
}

/* ================= STUDENT ROW (OPEN SESSION) ================= */
function StudentRow({ student, attendance, onChange, delay = 0, disabled = false }) {
  return (
    <motion.tr
      initial={{ opacity: 0, x: -20 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: delay, duration: 0.5 }}
      whileHover={{ backgroundColor: "#f8fafc" }}
      style={{
        borderBottom: "1px solid #e2e8f0",
        transition: "background-color 0.2s ease",
        willChange: "opacity, transform, background-color",
        backfaceVisibility: "hidden",
      }}
    >
      <td style={{ ...cellStyle, fontWeight: 600, color: "#1e293b" }}>
        {student.fullName}
      </td>
      <td style={cellStyle}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.5rem",
            color: "#4a5568",
            fontSize: "0.95rem",
          }}
        >
          <FaEnvelope size={14} />
          {student.email}
        </div>
      </td>
      <td style={{ ...cellStyle, textAlign: "center" }}>
        <AttendanceToggle
          studentId={student._id}
          studentName={student.fullName}
          status={attendance || "PRESENT"}
          onStatusChange={(_, nextStatus) => onChange(nextStatus)}
          disabled={disabled}
        />
      </td>
    </motion.tr>
  );
}

/* ================= RECORD ROW (CLOSED SESSION) ================= */
function RecordRow({ record, delay = 0 }) {
  const isPresent = record.status === "PRESENT";
  const statusColor = isPresent
    ? BRAND_COLORS.success.main
    : BRAND_COLORS.danger.main;

  return (
    <motion.tr
      initial={{ opacity: 0, x: -20 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: delay, duration: 0.5 }}
      whileHover={{ backgroundColor: "#f8fafc" }}
      style={{
        borderBottom: "1px solid #e2e8f0",
        transition: "background-color 0.2s ease",
        willChange: "opacity, transform, background-color",
        backfaceVisibility: "hidden",
      }}
    >
      <td style={{ ...cellStyle, fontWeight: 600, color: "#1e293b" }}>
        {record.student_id?.fullName || "N/A"}
      </td>
      <td style={cellStyle}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.5rem",
            color: "#4a5568",
            fontSize: "0.95rem",
          }}
        >
          <FaEnvelope size={14} />
          {record.student_id?.email || "N/A"}
        </div>
      </td>
      <td style={cellStyle}>
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "0.375rem",
            padding: "0.375rem 0.875rem",
            borderRadius: "20px",
            backgroundColor: `${statusColor}15`,
            color: statusColor,
            fontSize: "0.85rem",
            fontWeight: 600,
            border: `1px solid ${statusColor}30`,
          }}
        >
          {isPresent ? (
            <FaCheckCircle size={12} />
          ) : (
            <FaTimesCircle size={12} />
          )}
          {record.status}
        </div>
      </td>
      <td style={cellStyle}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.5rem",
            color: "#64748b",
            fontSize: "0.9rem",
          }}
        >
          <FaClock size={14} />
          {new Date(record.createdAt).toLocaleString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          })}
        </div>
      </td>
    </motion.tr>
  );
}

/* ================= EMPTY STATE ================= */
function EmptyState({ icon, title, message }) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      style={{
        padding: "3rem 1.5rem",
        textAlign: "center",
        color: "#64748b",
        willChange: "opacity, transform",
        backfaceVisibility: "hidden",
      }}
    >
      <div
        style={{
          fontSize: "4rem",
          marginBottom: "1.5rem",
          opacity: 0.3,
          color: "#e2e8f0",
        }}
      >
        {icon}
      </div>
      <h3
        style={{
          margin: "0 0 0.75rem 0",
          color: "#1e293b",
          fontWeight: 700,
          fontSize: "1.75rem",
        }}
      >
        {title}
      </h3>
      <p
        style={{
          margin: "0 auto",
          fontSize: "1.1rem",
          maxWidth: "600px",
          lineHeight: 1.6,
        }}
      >
        {message}
      </p>
    </motion.div>
  );
}

/* ================= STYLES ================= */
const headerCellStyle = {
  padding: "1rem",
  textAlign: "left",
  fontWeight: 700,
  color: "#1e293b",
  fontSize: "0.9rem",
  textTransform: "uppercase",
  letterSpacing: "0.5px",
  position: "sticky",
  top: 0,
  zIndex: 10,
  backgroundColor: "#f1f5f9",
};

const cellStyle = {
  padding: "1rem",
  fontSize: "0.95rem",
  color: "#1e293b",
  borderBottom: "1px solid #e2e8f0",
  verticalAlign: "middle",
};
