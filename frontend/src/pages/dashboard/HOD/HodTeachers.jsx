import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import api from "../../../api/axios";
import {
  FaUsers,
  FaUserTie,
  FaEnvelope,
  FaPhone,
  FaGraduationCap,
  FaBriefcase,
  FaSearch,
  FaTimes,
  FaEye,
  FaBook,
  FaLayerGroup,
  FaCalendarAlt,
  FaMapMarkerAlt,
  FaIdBadge,
  FaCheckCircle,
  FaExclamationTriangle,
} from "react-icons/fa";
/* eslint-disable-next-line no-unused-vars */
import { motion, AnimatePresence } from "framer-motion";
import { toast } from "react-toastify";
import ApiError from "../../../components/ApiError";
import { logger } from "../../../utils/logger";
import Loading from "../../../components/Loading";
import Breadcrumb from "../../../components/Breadcrumb";

// Brand Color Palette (NOVAA ERP design system)
const BRAND = {
  primary: "#1a4b6d",
  primaryDark: "#0f3a4a",
  primaryLight: "#e8f1f8",
  accent: "#f97316",
  accentLight: "#fff7ed",
  success: "#16a34a",
  successLight: "#dcfce7",
  warning: "#f59e0b",
  warningLight: "#fef3c7",
  danger: "#dc2626",
  dangerLight: "#fee2e2",
  info: "#0891b2",
  infoLight: "#cffafe",
  ink: "#0f172a",
  muted: "#64748b",
  border: "#e2e8f0",
  bg: "#f8fafc",
  card: "#ffffff",
  surface: "#f1f5f9",
};

// Animation Variants
const fadeInVariants = {
  hidden: { opacity: 0, y: 12 },
  visible: (i = 0) => ({
    opacity: 1,
    y: 0,
    transition: { delay: i * 0.04, duration: 0.35, ease: "easeOut" },
  }),
};

const slideDown = {
  hidden: { opacity: 0, y: -10 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.35, ease: "easeOut" } },
};

// Helpers
const getInitials = (name) => {
  if (!name) return "T";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
};

const getTeacherPhone = (teacher) => teacher?.mobileNumber || teacher?.phone || "";

const formatJoiningDate = (dateValue) => {
  if (!dateValue) return "—";
  const parsed = new Date(dateValue);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
};

const getTeacherAddress = (teacher) =>
  [teacher?.address, teacher?.city, teacher?.state, teacher?.pincode]
    .filter(Boolean)
    .join(", ");

export default function HodTeachers() {
  const navigate = useNavigate();
  const [teachers, setTeachers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [search, setSearch] = useState("");
  const [selectedTeacherDetails, setSelectedTeacherDetails] = useState(null);
  const [assignTeacherTarget, setAssignTeacherTarget] = useState(null);
  const [departmentSubjects, setDepartmentSubjects] = useState([]);
  const [subjectsLoading, setSubjectsLoading] = useState(false);
  const [subjectsError, setSubjectsError] = useState(null);
  const [selectedSubjectIds, setSelectedSubjectIds] = useState([]);
  const [subjectSearch, setSubjectSearch] = useState("");
  const [savingSubjects, setSavingSubjects] = useState(false);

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

  useEffect(() => {
    fetchTeachers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchTeachers = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.get("/hod/teachers");
      const rawTeachers =
        res.data?.data?.teachers ||
        res.data?.teachers ||
        (Array.isArray(res.data?.data) ? res.data.data : null) ||
        (Array.isArray(res.data) ? res.data : []);
      setTeachers(Array.isArray(rawTeachers) ? rawTeachers : []);
    } catch (err) {
      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      const backendMessage = err.response?.data?.message;
      const errorMessage = backendMessage || "Failed to load teachers";

      logger.error("Error fetching teachers:", statusCode, errorCode);

      setError({
        message: errorMessage,
        statusCode,
        errorCode,
      });

      const isAuthError =
        statusCode === 401 ||
        (errorCode && AUTH_ERROR_CODES.has(errorCode));

      if (!isAuthError) {
        toast.error(errorMessage);
      }
    } finally {
      setLoading(false);
    }
  };

  const openAssignModal = async (teacher) => {
    setAssignTeacherTarget(teacher);
    setSubjectSearch("");
    setSubjectsError(null);
    setSelectedSubjectIds(
      (teacher.assignedSubjects || []).map((s) => String(s._id)),
    );
    try {
      setSubjectsLoading(true);
      const res = await api.get("/hod/subjects");
      const rawSubjects = Array.isArray(res.data)
        ? res.data
        : res.data?.subjects || res.data?.data?.subjects || [];
      setDepartmentSubjects(Array.isArray(rawSubjects) ? rawSubjects : []);
    } catch (err) {
      const msg = err.response?.data?.message || "Failed to load department subjects";
      logger.error("Error fetching HOD subjects:", err);
      setSubjectsError(msg);
      toast.error(msg);
    } finally {
      setSubjectsLoading(false);
    }
  };

  const toggleSubjectSelection = (subjectId) => {
    const idStr = String(subjectId);
    setSelectedSubjectIds((prev) =>
      prev.includes(idStr)
        ? prev.filter((id) => id !== idStr)
        : [...prev, idStr],
    );
  };

  const handleSaveSubjects = async () => {
    if (!assignTeacherTarget) return;
    try {
      setSavingSubjects(true);
      const res = await api.put(
        `/hod/teachers/${assignTeacherTarget._id}/subjects`,
        { subjectIds: selectedSubjectIds },
      );
      const payload = res.data?.data || res.data || {};
      const assignmentErrors = payload.errors || [];
      if (assignmentErrors.length > 0) {
        toast.warning(
          `Saved with ${assignmentErrors.length} warning(s): ${assignmentErrors
            .map((e) => e.message)
            .join("; ")}`,
        );
      } else {
        toast.success(`Subjects updated for ${assignTeacherTarget.name}`);
      }
      setAssignTeacherTarget(null);
      await fetchTeachers();
    } catch (err) {
      const msg =
        err.response?.data?.message || "Failed to update subject assignments";
      logger.error("Error saving HOD teacher subjects:", err);
      toast.error(msg);
    } finally {
      setSavingSubjects(false);
    }
  };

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
            text="Loading Department Teachers..."
          />
        </div>
      </div>
    );
  }

  // Error State
  if (error) {
    return (
      <ApiError
        title="Teachers Loading Error"
        message={error.message}
        statusCode={error.statusCode}
        errorCode={error.errorCode}
        onRetry={fetchTeachers}
        onGoBack={() => navigate("/hod/dashboard")}
      />
    );
  }

  // Filtered teachers list (case-insensitive search across name, email, employeeId, designation, phone, subjects)
  const query = search.trim().toLowerCase();
  const filtered = teachers.filter((t) => {
    if (!query) return true;
    const nameMatch = t.name?.toLowerCase().includes(query);
    const emailMatch = t.email?.toLowerCase().includes(query);
    const idMatch = t.employeeId?.toLowerCase().includes(query);
    const designationMatch = t.designation?.toLowerCase().includes(query);
    const phoneMatch = getTeacherPhone(t).toLowerCase().includes(query);
    const subjectMatch = (t.assignedSubjects || []).some(
      (s) =>
        s.name?.toLowerCase().includes(query) ||
        s.code?.toLowerCase().includes(query),
    );
    return Boolean(
      nameMatch ||
        emailMatch ||
        idMatch ||
        designationMatch ||
        phoneMatch ||
        subjectMatch,
    );
  });

  const isSearching = Boolean(search.trim());

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="erp-page erp-viewport-min-100"
      style={{
        background: `linear-gradient(180deg, ${BRAND.bg} 0%, #eef4fb 100%)`,
        padding: "0.5rem 1rem 2.5rem",
      }}
    >
      <div className="erp-page-content" style={{ width: "100%", maxWidth: "none" }}>
        {/* ================= BREADCRUMB ================= */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "0.75rem",
            marginBottom: 0,
          }}
        >
          <Breadcrumb
            items={[
              { label: "Dashboard", path: "/hod/dashboard" },
              { label: "Department Teachers" },
            ]}
          />
        </div>

        {/* ================= COMPACT PAGE HEADER ================= */}
        <motion.div
          variants={slideDown}
          initial="hidden"
          animate="visible"
          style={{
            background: "linear-gradient(135deg, #0e3746 0%, #164e63 100%)",
            borderRadius: 14,
            padding: "1.25rem 1.5rem",
            color: "#fff",
            boxShadow: "0 10px 30px -10px rgba(14, 55, 70, 0.4)",
            marginBottom: "1.25rem",
            position: "relative",
            overflow: "hidden",
          }}
        >
          {/* Subtle decorative glow */}
          <div
            style={{
              position: "absolute",
              top: 0,
              right: 0,
              width: 220,
              height: "100%",
              background: `linear-gradient(120deg, transparent, ${BRAND.accent}20)`,
              borderTopRightRadius: 16,
              pointerEvents: "none",
            }}
          />

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: "1rem",
              position: "relative",
              zIndex: 1,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "0.85rem" }}>
              <div
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 12,
                  background: "rgba(255,255,255,0.15)",
                  backdropFilter: "blur(8px)",
                  border: "1px solid rgba(255,255,255,0.25)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: "1.2rem",
                  color: "#fff",
                  flexShrink: 0,
                }}
              >
                <FaUsers />
              </div>
              <div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.6rem",
                    flexWrap: "wrap",
                  }}
                >
                  <h2
                    style={{
                      margin: 0,
                      fontSize: "clamp(1.15rem, 2vw, 1.45rem)",
                      fontWeight: 700,
                      color: "#fff",
                      lineHeight: 1.25,
                    }}
                  >
                    Department Teachers
                  </h2>
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      padding: "0.2rem 0.65rem",
                      background: "rgba(255,255,255,0.15)",
                      border: "1px solid rgba(255,255,255,0.25)",
                      borderRadius: 20,
                      fontSize: "0.75rem",
                      fontWeight: 700,
                      color: "#fff",
                      letterSpacing: 0.3,
                    }}
                  >
                    {teachers.length} {teachers.length === 1 ? "teacher" : "teachers"}
                  </span>
                </div>
                <p
                  style={{
                    margin: "0.2rem 0 0",
                    fontSize: "0.84rem",
                    color: "rgba(255,255,255,0.85)",
                    fontWeight: 500,
                  }}
                >
                  Manage and view teachers in your department
                </p>
              </div>
            </div>
          </div>
        </motion.div>

        {/* ================= COMPACT SEARCH TOOLBAR ================= */}
        <motion.div
          variants={fadeInVariants}
          custom={0}
          initial="hidden"
          animate="visible"
          style={{
            background: BRAND.card,
            borderRadius: 12,
            border: `1px solid ${BRAND.border}`,
            padding: "0.65rem 1rem",
            marginBottom: "1.25rem",
            boxShadow: "0 1px 3px rgba(15,23,42,0.03)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "0.75rem",
          }}
        >
          {/* Search Input Container */}
          <div
            style={{
              position: "relative",
              flex: "1 1 280px",
              minWidth: 0,
              maxWidth: 520,
            }}
          >
            <FaSearch
              style={{
                position: "absolute",
                left: "0.75rem",
                top: "50%",
                transform: "translateY(-50%)",
                color: BRAND.muted,
                fontSize: "0.82rem",
                pointerEvents: "none",
              }}
            />
            <input
              type="text"
              className="form-control"
              placeholder="Search by name, email, or employee ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{
                paddingLeft: "2.1rem",
                paddingRight: search ? "2.2rem" : "0.75rem",
                paddingTop: "0.45rem",
                paddingBottom: "0.45rem",
                fontSize: "0.85rem",
                borderRadius: 8,
                border: `1px solid ${BRAND.border}`,
                background: BRAND.bg,
                color: BRAND.ink,
              }}
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Clear search"
                style={{
                  position: "absolute",
                  right: "0.5rem",
                  top: "50%",
                  transform: "translateY(-50%)",
                  background: "transparent",
                  border: "none",
                  color: BRAND.muted,
                  cursor: "pointer",
                  fontSize: "0.85rem",
                  padding: "0.2rem 0.4rem",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <FaTimes />
              </button>
            )}
          </div>

          {/* Result Count Indicator */}
          <div
            style={{
              fontSize: "0.8rem",
              color: BRAND.muted,
              fontWeight: 500,
              whiteSpace: "nowrap",
            }}
          >
            {isSearching ? (
              <span>
                Showing <strong>{filtered.length}</strong> of <strong>{teachers.length}</strong> teachers
              </span>
            ) : (
              <span>
                Total: <strong>{teachers.length}</strong> {teachers.length === 1 ? "teacher" : "teachers"}
              </span>
            )}
          </div>
        </motion.div>

        {/* ================= TEACHERS GRID ================= */}
        {teachers.length === 0 ? (
          /* Empty State: No Teachers in Department */
          <motion.div
            variants={fadeInVariants}
            custom={1}
            initial="hidden"
            animate="visible"
            style={{
              background: BRAND.card,
              borderRadius: 14,
              border: `1px solid ${BRAND.border}`,
              padding: "3rem 1.5rem",
              textAlign: "center",
              boxShadow: "0 1px 3px rgba(15,23,42,0.03)",
            }}
          >
            <div
              style={{
                width: 64,
                height: 64,
                borderRadius: 16,
                background: BRAND.primaryLight,
                color: BRAND.primary,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "1.6rem",
                margin: "0 auto 1rem",
              }}
            >
              <FaUserTie />
            </div>
            <h4
              style={{
                color: BRAND.ink,
                fontWeight: 700,
                fontSize: "1.1rem",
                marginBottom: "0.35rem",
              }}
            >
              No teachers assigned
            </h4>
            <p style={{ color: BRAND.muted, fontSize: "0.85rem", margin: 0 }}>
              There are currently no teachers assigned to this department.
            </p>
          </motion.div>
        ) : filtered.length === 0 ? (
          /* Empty Search Results State */
          <motion.div
            variants={fadeInVariants}
            custom={1}
            initial="hidden"
            animate="visible"
            style={{
              background: BRAND.card,
              borderRadius: 14,
              border: `1px solid ${BRAND.border}`,
              padding: "3rem 1.5rem",
              textAlign: "center",
              boxShadow: "0 1px 3px rgba(15,23,42,0.03)",
            }}
          >
            <div
              style={{
                width: 64,
                height: 64,
                borderRadius: 16,
                background: BRAND.warningLight,
                color: BRAND.warning,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "1.5rem",
                margin: "0 auto 1rem",
              }}
            >
              <FaSearch />
            </div>
            <h4
              style={{
                color: BRAND.ink,
                fontWeight: 700,
                fontSize: "1.1rem",
                marginBottom: "0.35rem",
              }}
            >
              No teachers match your search
            </h4>
            <p
              style={{
                color: BRAND.muted,
                fontSize: "0.85rem",
                marginBottom: "1.25rem",
              }}
            >
              No results found for "{search}". Try searching by another name, email, or employee ID.
            </p>
            <button
              type="button"
              onClick={() => setSearch("")}
              className="btn btn-sm btn-primary"
              style={{
                background: BRAND.primary,
                borderColor: BRAND.primary,
                padding: "0.45rem 1.1rem",
                borderRadius: 8,
                fontWeight: 600,
                fontSize: "0.82rem",
              }}
            >
              Clear Search
            </button>
          </motion.div>
        ) : (
          /* Responsive 3-Column Teacher Card Grid */
          <div className="row g-3">
            {filtered.map((teacher, index) => {
              const initials = getInitials(teacher.name);
              const isActive = teacher.status === "ACTIVE";
              const hasStatus = Boolean(teacher.status);
              const statusColor = isActive ? BRAND.success : BRAND.danger;
              const statusLabel = isActive ? "Active" : "Inactive";

              return (
                <motion.div
                  key={teacher._id || teacher.id || teacher.employeeId || index}
                  variants={fadeInVariants}
                  custom={index}
                  initial="hidden"
                  animate="visible"
                  className="col-12 col-md-6 col-lg-4"
                >
                  <div
                    style={{
                      background: BRAND.card,
                      borderRadius: 14,
                      border: `1px solid ${BRAND.border}`,
                      boxShadow: "0 1px 3px rgba(15,23,42,0.03), 0 4px 12px rgba(15,23,42,0.03)",
                      display: "flex",
                      flexDirection: "column",
                      height: "100%",
                      overflow: "hidden",
                      transition: "transform 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease",
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.transform = "translateY(-2px)";
                      e.currentTarget.style.boxShadow =
                        "0 4px 12px rgba(15,23,42,0.06), 0 12px 24px rgba(15,23,42,0.05)";
                      e.currentTarget.style.borderColor = "#cbd5e1";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.transform = "translateY(0)";
                      e.currentTarget.style.boxShadow =
                        "0 1px 3px rgba(15,23,42,0.03), 0 4px 12px rgba(15,23,42,0.03)";
                      e.currentTarget.style.borderColor = BRAND.border;
                    }}
                  >
                    {/* Top Row: Avatar, Name, Employee ID, Status Pill */}
                    <div
                      style={{
                        padding: "1.1rem 1.15rem 0.85rem",
                        display: "flex",
                        alignItems: "flex-start",
                        gap: "0.75rem",
                        borderBottom: `1px solid ${BRAND.border}`,
                        background: BRAND.bg,
                      }}
                    >
                      {/* Avatar initials badge */}
                      <div
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: 12,
                          background: BRAND.primaryLight,
                          color: BRAND.primary,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontWeight: 700,
                          fontSize: "1.05rem",
                          letterSpacing: "0.02em",
                          flexShrink: 0,
                          border: `1px solid ${BRAND.primary}20`,
                        }}
                      >
                        {initials}
                      </div>

                      {/* Name & ID */}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: "0.5rem",
                          }}
                        >
                          <h5
                            title={teacher.name}
                            style={{
                              margin: 0,
                              fontWeight: 700,
                              color: BRAND.ink,
                              fontSize: "0.92rem",
                              lineHeight: 1.3,
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {teacher.name || "Teacher"}
                          </h5>

                          {hasStatus && (
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                                padding: "0.15rem 0.5rem",
                                background: statusColor + "15",
                                border: `1px solid ${statusColor}35`,
                                borderRadius: 12,
                                fontSize: "0.7rem",
                                fontWeight: 700,
                                color: statusColor,
                                flexShrink: 0,
                                textTransform: "uppercase",
                                letterSpacing: 0.3,
                              }}
                            >
                              <span
                                style={{
                                  width: 5,
                                  height: 5,
                                  borderRadius: "50%",
                                  background: statusColor,
                                }}
                              />
                              {statusLabel}
                            </span>
                          )}
                        </div>

                        {teacher.employeeId && (
                          <div
                            style={{
                              fontSize: "0.76rem",
                              color: BRAND.muted,
                              fontWeight: 600,
                              marginTop: 2,
                            }}
                          >
                            ID: {teacher.employeeId}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Card Body: Contact and Credentials */}
                    <div
                      style={{
                        padding: "0.85rem 1.15rem 1rem",
                        display: "flex",
                        flexDirection: "column",
                        gap: "0.5rem",
                        flex: 1,
                      }}
                    >
                      {/* Email */}
                      {teacher.email && (
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "0.5rem",
                            fontSize: "0.82rem",
                            color: BRAND.ink,
                            minWidth: 0,
                          }}
                        >
                          <FaEnvelope
                            style={{
                              color: BRAND.primary,
                              fontSize: "0.75rem",
                              flexShrink: 0,
                              opacity: 0.8,
                            }}
                          />
                          <span
                            title={teacher.email}
                            style={{
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              color: BRAND.ink,
                            }}
                          >
                            {teacher.email}
                          </span>
                        </div>
                      )}

                      {/* Phone */}
                      {getTeacherPhone(teacher) && (
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "0.5rem",
                            fontSize: "0.82rem",
                            color: BRAND.ink,
                            minWidth: 0,
                          }}
                        >
                          <FaPhone
                            style={{
                              color: BRAND.success,
                              fontSize: "0.75rem",
                              flexShrink: 0,
                              opacity: 0.8,
                            }}
                          />
                          <span
                            style={{
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {getTeacherPhone(teacher)}
                          </span>
                        </div>
                      )}

                      {/* Designation */}
                      {teacher.designation && (
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "0.5rem",
                            fontSize: "0.82rem",
                            color: BRAND.ink,
                            minWidth: 0,
                          }}
                        >
                          <FaIdBadge
                            style={{
                              color: BRAND.primary,
                              fontSize: "0.78rem",
                              flexShrink: 0,
                              opacity: 0.85,
                            }}
                          />
                          <span
                            title={teacher.designation}
                            style={{
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {teacher.designation}
                            {teacher.experienceYears !== undefined &&
                            teacher.experienceYears !== null
                              ? ` • ${teacher.experienceYears} yrs exp`
                              : ""}
                          </span>
                        </div>
                      )}

                      {/* Specialization */}
                      {teacher.specialization && (
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "0.5rem",
                            fontSize: "0.82rem",
                            color: BRAND.ink,
                            minWidth: 0,
                          }}
                        >
                          <FaGraduationCap
                            style={{
                              color: BRAND.accent,
                              fontSize: "0.8rem",
                              flexShrink: 0,
                              opacity: 0.85,
                            }}
                          />
                          <span
                            title={teacher.specialization}
                            style={{
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {teacher.specialization}
                          </span>
                        </div>
                      )}

                      {/* Qualification (only if provided) */}
                      {teacher.qualification && (
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "0.5rem",
                            fontSize: "0.82rem",
                            color: BRAND.ink,
                            minWidth: 0,
                          }}
                        >
                          <FaBriefcase
                            style={{
                              color: BRAND.info,
                              fontSize: "0.75rem",
                              flexShrink: 0,
                              opacity: 0.8,
                            }}
                          />
                          <span
                            title={teacher.qualification}
                            style={{
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {teacher.qualification}
                          </span>
                        </div>
                      )}

                      {/* Assigned Subjects Summary */}
                      <div
                        style={{
                          marginTop: "0.25rem",
                          paddingTop: "0.45rem",
                          borderTop: `1px dashed ${BRAND.border}`,
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            fontSize: "0.74rem",
                            fontWeight: 700,
                            color: BRAND.muted,
                            marginBottom: "0.35rem",
                          }}
                        >
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                            <FaBook style={{ color: BRAND.primary }} />
                            Assigned Subjects
                          </span>
                          <span>{(teacher.assignedSubjects || []).length}</span>
                        </div>
                        {(teacher.assignedSubjects || []).length > 0 ? (
                          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.3rem" }}>
                            {teacher.assignedSubjects.slice(0, 3).map((subj) => (
                              <span
                                key={subj._id}
                                title={`${subj.code ? `${subj.code} - ` : ""}${subj.name}`}
                                style={{
                                  display: "inline-block",
                                  padding: "0.15rem 0.48rem",
                                  borderRadius: 6,
                                  fontSize: "0.72rem",
                                  fontWeight: 600,
                                  background: BRAND.primaryLight,
                                  color: BRAND.primaryDark,
                                  maxWidth: "100%",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {subj.code ? `${subj.code}: ` : ""}
                                {subj.name}
                              </span>
                            ))}
                            {teacher.assignedSubjects.length > 3 && (
                              <span
                                style={{
                                  display: "inline-block",
                                  padding: "0.15rem 0.48rem",
                                  borderRadius: 6,
                                  fontSize: "0.72rem",
                                  fontWeight: 600,
                                  background: BRAND.surface,
                                  color: BRAND.muted,
                                }}
                              >
                                +{teacher.assignedSubjects.length - 3} more
                              </span>
                            )}
                          </div>
                        ) : (
                          <div style={{ fontSize: "0.75rem", color: BRAND.muted }}>
                            No subjects assigned yet
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Card Footer Actions */}
                    <div
                      style={{
                        padding: "0.7rem 1.15rem",
                        borderTop: `1px solid ${BRAND.border}`,
                        background: BRAND.bg,
                        display: "flex",
                        gap: "0.5rem",
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedTeacherDetails(teacher)}
                        style={{
                          flex: 1,
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: "0.4rem",
                          padding: "0.45rem 0.65rem",
                          borderRadius: 8,
                          border: `1px solid ${BRAND.border}`,
                          background: BRAND.card,
                          color: BRAND.ink,
                          fontSize: "0.78rem",
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        <FaEye size={12} />
                        View Details
                      </button>
                      <button
                        type="button"
                        onClick={() => openAssignModal(teacher)}
                        style={{
                          flex: 1,
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: "0.4rem",
                          padding: "0.45rem 0.65rem",
                          borderRadius: 8,
                          border: "none",
                          background: BRAND.primary,
                          color: "#ffffff",
                          fontSize: "0.78rem",
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        <FaBook size={12} />
                        Assign Subjects
                      </button>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}
      </div>

      {/* ================= TEACHER DETAILS MODAL ================= */}
      <AnimatePresence>
        {selectedTeacherDetails && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Teacher details for ${selectedTeacherDetails.name}`}
            style={{
              position: "fixed",
              inset: 0,
              backgroundColor: "rgba(15, 23, 42, 0.55)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 1050,
              padding: "1rem",
            }}
            onClick={() => setSelectedTeacherDetails(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              onClick={(e) => e.stopPropagation()}
              style={{
                background: BRAND.card,
                borderRadius: 16,
                width: "100%",
                maxWidth: 680,
                maxHeight: "90vh",
                overflowY: "auto",
                boxShadow: "0 20px 45px rgba(15, 23, 42, 0.25)",
                border: `1px solid ${BRAND.border}`,
              }}
            >
              <div
                style={{
                  padding: "1.1rem 1.35rem",
                  borderBottom: `1px solid ${BRAND.border}`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "1rem",
                  background: BRAND.bg,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "0.85rem" }}>
                  <div
                    style={{
                      width: 46,
                      height: 46,
                      borderRadius: 12,
                      background: `linear-gradient(135deg, ${BRAND.primary} 0%, ${BRAND.primaryDark} 100%)`,
                      color: "#fff",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontWeight: 800,
                      fontSize: "1rem",
                    }}
                  >
                    {getInitials(selectedTeacherDetails.name)}
                  </div>
                  <div>
                    <h4 style={{ margin: 0, fontWeight: 700, color: BRAND.ink, fontSize: "1.05rem" }}>
                      {selectedTeacherDetails.name}
                    </h4>
                    <div style={{ fontSize: "0.8rem", color: BRAND.muted, marginTop: 2 }}>
                      {selectedTeacherDetails.designation || "Faculty"}
                      {selectedTeacherDetails.employeeId ? ` • ID: ${selectedTeacherDetails.employeeId}` : ""}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Close teacher details"
                  onClick={() => setSelectedTeacherDetails(null)}
                  style={{
                    border: "none",
                    background: "transparent",
                    color: BRAND.muted,
                    cursor: "pointer",
                    padding: 6,
                    display: "flex",
                  }}
                >
                  <FaTimes size={18} />
                </button>
              </div>

              <div style={{ padding: "1.25rem 1.35rem", display: "flex", flexDirection: "column", gap: "1rem" }}>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                    gap: "0.85rem",
                  }}
                >
                  <div>
                    <div style={{ fontSize: "0.72rem", fontWeight: 700, color: BRAND.muted, textTransform: "uppercase" }}>
                      Email
                    </div>
                    <div style={{ fontSize: "0.88rem", color: BRAND.ink, fontWeight: 500, marginTop: 2 }}>
                      {selectedTeacherDetails.email || "—"}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: "0.72rem", fontWeight: 700, color: BRAND.muted, textTransform: "uppercase" }}>
                      Mobile Number
                    </div>
                    <div style={{ fontSize: "0.88rem", color: BRAND.ink, fontWeight: 500, marginTop: 2 }}>
                      {getTeacherPhone(selectedTeacherDetails) || "—"}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: "0.72rem", fontWeight: 700, color: BRAND.muted, textTransform: "uppercase" }}>
                      Qualification
                    </div>
                    <div style={{ fontSize: "0.88rem", color: BRAND.ink, fontWeight: 500, marginTop: 2 }}>
                      {selectedTeacherDetails.qualification || "—"}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: "0.72rem", fontWeight: 700, color: BRAND.muted, textTransform: "uppercase" }}>
                      Specialization
                    </div>
                    <div style={{ fontSize: "0.88rem", color: BRAND.ink, fontWeight: 500, marginTop: 2 }}>
                      {selectedTeacherDetails.specialization || "—"}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: "0.72rem", fontWeight: 700, color: BRAND.muted, textTransform: "uppercase" }}>
                      Experience & Type
                    </div>
                    <div style={{ fontSize: "0.88rem", color: BRAND.ink, fontWeight: 500, marginTop: 2 }}>
                      {selectedTeacherDetails.experienceYears !== undefined &&
                      selectedTeacherDetails.experienceYears !== null
                        ? `${selectedTeacherDetails.experienceYears} years`
                        : "—"}
                      {selectedTeacherDetails.employmentType
                        ? ` • ${selectedTeacherDetails.employmentType}`
                        : ""}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: "0.72rem", fontWeight: 700, color: BRAND.muted, textTransform: "uppercase" }}>
                      Joining Date
                    </div>
                    <div style={{ fontSize: "0.88rem", color: BRAND.ink, fontWeight: 500, marginTop: 2, display: "flex", alignItems: "center", gap: 6 }}>
                      <FaCalendarAlt size={12} color={BRAND.muted} />
                      {formatJoiningDate(selectedTeacherDetails.joiningDate)}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: "0.72rem", fontWeight: 700, color: BRAND.muted, textTransform: "uppercase" }}>
                      Gender & Status
                    </div>
                    <div style={{ fontSize: "0.88rem", color: BRAND.ink, fontWeight: 500, marginTop: 2 }}>
                      {selectedTeacherDetails.gender || "—"}
                      {selectedTeacherDetails.status ? ` • ${selectedTeacherDetails.status}` : ""}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: "0.72rem", fontWeight: 700, color: BRAND.muted, textTransform: "uppercase" }}>
                      Address
                    </div>
                    <div style={{ fontSize: "0.88rem", color: BRAND.ink, fontWeight: 500, marginTop: 2, display: "flex", alignItems: "flex-start", gap: 6 }}>
                      <FaMapMarkerAlt size={12} color={BRAND.muted} style={{ marginTop: 3, flexShrink: 0 }} />
                      <span>{getTeacherAddress(selectedTeacherDetails) || "—"}</span>
                    </div>
                  </div>
                </div>

                {/* Assigned Courses */}
                <div style={{ borderTop: `1px solid ${BRAND.border}`, paddingTop: "0.85rem" }}>
                  <div style={{ fontSize: "0.78rem", fontWeight: 700, color: BRAND.ink, marginBottom: "0.45rem", display: "flex", alignItems: "center", gap: 6 }}>
                    <FaLayerGroup color={BRAND.primary} />
                    Assigned Courses ({(selectedTeacherDetails.courses || []).length})
                  </div>
                  {(selectedTeacherDetails.courses || []).length > 0 ? (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
                      {selectedTeacherDetails.courses.map((course) => (
                        <span
                          key={course._id || course.name}
                          style={{
                            padding: "0.25rem 0.65rem",
                            borderRadius: 8,
                            fontSize: "0.78rem",
                            fontWeight: 600,
                            background: BRAND.surface,
                            color: BRAND.ink,
                            border: `1px solid ${BRAND.border}`,
                          }}
                        >
                          {course.code ? `${course.code} — ` : ""}
                          {course.name}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div style={{ fontSize: "0.82rem", color: BRAND.muted }}>
                      No courses linked to this teacher profile.
                    </div>
                  )}
                </div>

                {/* Assigned Subjects */}
                <div style={{ borderTop: `1px solid ${BRAND.border}`, paddingTop: "0.85rem" }}>
                  <div style={{ fontSize: "0.78rem", fontWeight: 700, color: BRAND.ink, marginBottom: "0.45rem", display: "flex", alignItems: "center", gap: 6 }}>
                    <FaBook color={BRAND.primary} />
                    Assigned Subjects ({(selectedTeacherDetails.assignedSubjects || []).length})
                  </div>
                  {(selectedTeacherDetails.assignedSubjects || []).length > 0 ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
                      {selectedTeacherDetails.assignedSubjects.map((subj) => (
                        <div
                          key={subj._id}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            padding: "0.5rem 0.75rem",
                            borderRadius: 8,
                            background: BRAND.primaryLight,
                            fontSize: "0.82rem",
                          }}
                        >
                          <div>
                            <span style={{ fontWeight: 700, color: BRAND.primaryDark }}>
                              {subj.code ? `${subj.code} — ` : ""}
                              {subj.name}
                            </span>
                            {subj.course_id?.name && (
                              <span style={{ color: BRAND.muted, marginLeft: 8, fontSize: "0.76rem" }}>
                                ({subj.course_id.name})
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: "0.75rem", color: BRAND.muted, fontWeight: 600 }}>
                            {subj.semester ? `Sem ${subj.semester}` : ""}
                            {subj.credits ? ` • ${subj.credits} Cr` : ""}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div style={{ fontSize: "0.82rem", color: BRAND.muted }}>
                      No subjects assigned yet.
                    </div>
                  )}
                </div>
              </div>

              <div
                style={{
                  padding: "0.9rem 1.35rem",
                  borderTop: `1px solid ${BRAND.border}`,
                  background: BRAND.bg,
                  display: "flex",
                  justifyContent: "flex-end",
                  gap: "0.65rem",
                }}
              >
                <button
                  type="button"
                  onClick={() => setSelectedTeacherDetails(null)}
                  style={{
                    padding: "0.5rem 1rem",
                    borderRadius: 8,
                    border: `1px solid ${BRAND.border}`,
                    background: BRAND.card,
                    color: BRAND.ink,
                    fontWeight: 600,
                    fontSize: "0.82rem",
                    cursor: "pointer",
                  }}
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = selectedTeacherDetails;
                    setSelectedTeacherDetails(null);
                    openAssignModal(target);
                  }}
                  style={{
                    padding: "0.5rem 1rem",
                    borderRadius: 8,
                    border: "none",
                    background: BRAND.primary,
                    color: "#fff",
                    fontWeight: 600,
                    fontSize: "0.82rem",
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <FaBook size={12} />
                  Assign Subjects
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ================= ASSIGN SUBJECTS MODAL ================= */}
      <AnimatePresence>
        {assignTeacherTarget && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Assign subjects to ${assignTeacherTarget.name}`}
            style={{
              position: "fixed",
              inset: 0,
              backgroundColor: "rgba(15, 23, 42, 0.55)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 1050,
              padding: "1rem",
            }}
            onClick={() => !savingSubjects && setAssignTeacherTarget(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              onClick={(e) => e.stopPropagation()}
              style={{
                background: BRAND.card,
                borderRadius: 16,
                width: "100%",
                maxWidth: 640,
                maxHeight: "90vh",
                display: "flex",
                flexDirection: "column",
                boxShadow: "0 20px 45px rgba(15, 23, 42, 0.25)",
                border: `1px solid ${BRAND.border}`,
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  padding: "1rem 1.35rem",
                  borderBottom: `1px solid ${BRAND.border}`,
                  background: BRAND.bg,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <div>
                  <h4 style={{ margin: 0, fontWeight: 700, color: BRAND.ink, fontSize: "1rem" }}>
                    Assign Subjects — {assignTeacherTarget.name}
                  </h4>
                  <div style={{ fontSize: "0.78rem", color: BRAND.muted, marginTop: 2 }}>
                    Select department subjects for this teacher. Only subjects matching the teacher&apos;s assigned courses can be linked.
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Close assign subjects modal"
                  disabled={savingSubjects}
                  onClick={() => setAssignTeacherTarget(null)}
                  style={{
                    border: "none",
                    background: "transparent",
                    color: BRAND.muted,
                    cursor: savingSubjects ? "not-allowed" : "pointer",
                    padding: 6,
                    display: "flex",
                  }}
                >
                  <FaTimes size={18} />
                </button>
              </div>

              <div style={{ padding: "0.85rem 1.35rem 0.5rem" }}>
                <div
                  style={{
                    position: "relative",
                    display: "flex",
                    alignItems: "center",
                  }}
                >
                  <FaSearch
                    style={{
                      position: "absolute",
                      left: 12,
                      color: BRAND.muted,
                      fontSize: "0.8rem",
                    }}
                  />
                  <input
                    type="text"
                    value={subjectSearch}
                    onChange={(e) => setSubjectSearch(e.target.value)}
                    placeholder="Search subjects by name, code, or course..."
                    style={{
                      width: "100%",
                      padding: "0.5rem 0.75rem 0.5rem 2.1rem",
                      borderRadius: 8,
                      border: `1px solid ${BRAND.border}`,
                      fontSize: "0.84rem",
                      outline: "none",
                    }}
                  />
                </div>
              </div>

              <div
                style={{
                  padding: "0.5rem 1.35rem 1rem",
                  overflowY: "auto",
                  flex: 1,
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.5rem",
                }}
              >
                {subjectsLoading ? (
                  <div style={{ padding: "2rem 0", textAlign: "center", color: BRAND.muted, fontSize: "0.86rem" }}>
                    Loading department subjects...
                  </div>
                ) : subjectsError ? (
                  <div style={{ padding: "1rem", borderRadius: 8, background: BRAND.dangerLight, color: BRAND.danger, fontSize: "0.84rem" }}>
                    {subjectsError}
                  </div>
                ) : departmentSubjects.length === 0 ? (
                  <div style={{ padding: "2rem 0", textAlign: "center", color: BRAND.muted, fontSize: "0.86rem" }}>
                    No active subjects found in your department.
                  </div>
                ) : (
                  (() => {
                    const teacherCourseIds = new Set(
                      (assignTeacherTarget.courses || []).map((c) => String(c._id || c)),
                    );
                    const sq = subjectSearch.trim().toLowerCase();
                    const visibleSubjects = departmentSubjects.filter((subj) => {
                      if (!sq) return true;
                      return (
                        subj.name?.toLowerCase().includes(sq) ||
                        subj.code?.toLowerCase().includes(sq) ||
                        subj.course_id?.name?.toLowerCase().includes(sq)
                      );
                    });

                    if (visibleSubjects.length === 0) {
                      return (
                        <div style={{ padding: "1.5rem 0", textAlign: "center", color: BRAND.muted, fontSize: "0.84rem" }}>
                          No subjects match &quot;{subjectSearch}&quot;.
                        </div>
                      );
                    }

                    return visibleSubjects.map((subj) => {
                      const subjId = String(subj._id);
                      const subjCourseId = String(subj.course_id?._id || subj.course_id || "");
                      const isCourseCompatible =
                        teacherCourseIds.size === 0
                          ? false
                          : teacherCourseIds.has(subjCourseId);
                      const isSelected = selectedSubjectIds.includes(subjId);
                      const assignedOther =
                        subj.teacher_id &&
                        String(subj.teacher_id._id || subj.teacher_id) !==
                          String(assignTeacherTarget._id)
                          ? subj.teacher_id.name || "Another teacher"
                          : null;
                      const disabled = !isCourseCompatible && !isSelected;

                      return (
                        <label
                          key={subjId}
                          style={{
                            display: "flex",
                            alignItems: "flex-start",
                            gap: "0.65rem",
                            padding: "0.65rem 0.8rem",
                            borderRadius: 10,
                            border: `1px solid ${isSelected ? BRAND.primary : BRAND.border}`,
                            background: isSelected ? BRAND.primaryLight : BRAND.card,
                            opacity: disabled ? 0.65 : 1,
                            cursor: disabled ? "not-allowed" : "pointer",
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={isSelected}
                            disabled={disabled}
                            onChange={() => toggleSubjectSelection(subjId)}
                            style={{ marginTop: 3 }}
                          />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                              <span style={{ fontWeight: 700, fontSize: "0.86rem", color: BRAND.ink }}>
                                {subj.code ? `${subj.code} — ` : ""}
                                {subj.name}
                              </span>
                              {subj.semester && (
                                <span style={{ fontSize: "0.73rem", fontWeight: 600, color: BRAND.muted }}>
                                  Sem {subj.semester}
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: "0.76rem", color: BRAND.muted, marginTop: 2 }}>
                              Course: {subj.course_id?.name || "N/A"}
                              {subj.subjectType ? ` • ${subj.subjectType}` : ""}
                              {subj.credits ? ` • ${subj.credits} Cr` : ""}
                            </div>
                            {assignedOther && (
                              <div style={{ fontSize: "0.73rem", color: BRAND.warning, marginTop: 3, display: "flex", alignItems: "center", gap: 4 }}>
                                <FaExclamationTriangle size={11} />
                                Currently assigned to {assignedOther} (selecting will reassign)
                              </div>
                            )}
                            {!isCourseCompatible && (
                              <div style={{ fontSize: "0.73rem", color: BRAND.danger, marginTop: 3 }}>
                                Teacher is not enrolled in {subj.course_id?.name || "this course"}
                              </div>
                            )}
                          </div>
                        </label>
                      );
                    });
                  })()
                )}
              </div>

              <div
                style={{
                  padding: "0.9rem 1.35rem",
                  borderTop: `1px solid ${BRAND.border}`,
                  background: BRAND.bg,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <span style={{ fontSize: "0.8rem", fontWeight: 600, color: BRAND.muted, display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <FaCheckCircle color={BRAND.primary} size={13} />
                  {selectedSubjectIds.length} subject(s) selected
                </span>
                <div style={{ display: "flex", gap: "0.6rem" }}>
                  <button
                    type="button"
                    disabled={savingSubjects}
                    onClick={() => setAssignTeacherTarget(null)}
                    style={{
                      padding: "0.5rem 1rem",
                      borderRadius: 8,
                      border: `1px solid ${BRAND.border}`,
                      background: BRAND.card,
                      color: BRAND.ink,
                      fontWeight: 600,
                      fontSize: "0.82rem",
                      cursor: savingSubjects ? "not-allowed" : "pointer",
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={savingSubjects || subjectsLoading}
                    onClick={handleSaveSubjects}
                    style={{
                      padding: "0.5rem 1.1rem",
                      borderRadius: 8,
                      border: "none",
                      background: BRAND.primary,
                      color: "#fff",
                      fontWeight: 600,
                      fontSize: "0.82rem",
                      cursor: savingSubjects || subjectsLoading ? "not-allowed" : "pointer",
                      opacity: savingSubjects || subjectsLoading ? 0.7 : 1,
                    }}
                  >
                    {savingSubjects ? "Saving..." : "Save Assignments"}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}