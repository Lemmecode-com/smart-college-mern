import React, { useContext, useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { AuthContext } from "../../../auth/AuthContext";
import api from "../../../api/axios";
import Loading from "../../../components/Loading";
import Breadcrumb from "../../../components/Breadcrumb";
import PageHeader from "../../../components/PageHeader";
import StandardListView from "../../../components/StandardListView/StandardListView";
import Pagination from "../../../components/Pagination";
import useRole from "../../../hooks/useRole";

import {
  FaBuilding,
  FaEdit,
  FaUserTie,
  FaUserSlash,
  FaUserPlus,
  FaSearch,
  FaPlus,
  FaInfoCircle,
  FaSync,
  FaCheckCircle,
  FaTimesCircle,
  FaGraduationCap,
  FaChalkboardTeacher,
  FaBook,
  FaFilter,
  FaDownload,
  FaPrint,
  FaEye,
  FaArrowLeft,
  FaTimes,
  FaUsers,
} from "react-icons/fa";

import ConfirmModal from "../../../components/ConfirmModal";
import ActionIconButton from "../../../components/common/ActionIconButton";
import HodSubjectReassign from "../../../components/HodSubjectReassign";
import ApiError from "../../../components/ApiError";
import { toast } from "react-toastify";
import { logger } from "../../../utils/logger";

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

/* ==========================================================================
   Design tokens — same palette used across the department pages, so this
   list and the detail view read as one consistent product.
   ========================================================================== */
const T = {
  navy: "#1e3a5f",
  navyDark: "#14293f",
  navyTint: "#eaf0f6",
  teal: "#2d6e7e",
  tealTint: "#e5f1f3",
  amber: "#b56a1f",
  amberTint: "#fdf0e3",
  danger: "#b3261e",
  dangerTint: "#fbe9e7",
  bg: "#f6f7f9",
  surface: "#ffffff",
  border: "#e6e8ec",
  text: "#1f2530",
  textMuted: "#6b7280",
  success: "#157a4a",
  successBg: "#e3f6ec",
  inactive: "#6b7280",
  inactiveBg: "#eef0f2",
  headerTeal: "#0f4653",
  radiusLg: 14,
  radiusMd: 10,
  radiusSm: 7,
  shadow: "0 1px 2px rgba(20,27,41,0.04), 0 2px 8px rgba(20,27,41,0.05)",
  font: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
};

/* ================= small presentational helpers (inline styles only) ================= */

function useViewportWidth() {
  const [width, setWidth] = useState(
    typeof window !== "undefined" ? window.innerWidth : 1280
  );
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return width;
}

function Btn({ children, onClick, variant = "outline", color = T.navy, tint, disabled, title, type = "button" }) {
  const [hover, setHover] = useState(false);
  const solid = {
    background: hover ? T.navyDark : color,
    color: "#fff",
    border: `1px solid ${hover ? T.navyDark : color}`,
    boxShadow: hover ? "0 4px 10px rgba(20,27,41,0.18)" : "none",
  };
const outline = {
  background: hover ? (tint || T.navyTint) : (tint || T.surface),
  color,
  border: `1px solid ${hover ? color : T.border}`,
};
  return (
    <button
      type={type}
      title={title}
      disabled={disabled}
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "0.5rem",
        fontSize: "0.85rem",
        fontWeight: 600,
        borderRadius: T.radiusSm,
        padding: "0.6rem 1.1rem",
        cursor: disabled ? "not-allowed" : "pointer",
        transition: "background 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease, border-color 0.15s ease",
        opacity: disabled ? 0.6 : 1,
        transform: hover && !disabled ? "translateY(-1px)" : "translateY(0)",
        whiteSpace: "nowrap",
        ...(variant === "solid" ? solid : outline),
      }}
    >
      {children}
    </button>
  );
}

function IconAction({ icon, onClick, title, color, tint }) {
  const [hover, setHover] = useState(false);
  return (
    <button
      title={title}
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        width: 32,
        height: 32,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        borderRadius: T.radiusSm,
        border: `1px solid ${hover ? color : T.border}`,
        background: hover ? tint : T.surface,
        color,
        cursor: "pointer",
        transition: "all 0.15s ease",
      }}
    >
      {icon}
    </button>
  );
}

function Chip({ children, bg, color, dot }) {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        padding: "0.28rem 0.65rem",
        borderRadius: 999,
        fontSize: "0.72rem",
        fontWeight: 600,
        letterSpacing: "0.02em",
        textTransform: "uppercase",
        background: bg,
        color,
        whiteSpace: "nowrap",
      }}
    >
      {dot && <span style={{ width: 6, height: 6, borderRadius: "50%", background: color }} />}
      {children}
    </span>
  );
}

function Pill({ children, bg, color, mono }) {
  return (
    <span
      style={{
        display: "inline-block",
        padding: "0.25rem 0.6rem",
        borderRadius: 999,
        fontSize: "0.75rem",
        fontWeight: 500,
        background: bg,
        color,
        whiteSpace: "nowrap",
        fontFamily: mono ? "ui-monospace, SFMono-Regular, Menlo, monospace" : undefined,
      }}
    >
      {children}
    </span>
  );
}

function FilterBadge({ label, onClear }) {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        padding: "0.3rem 0.5rem 0.3rem 0.75rem",
        borderRadius: 999,
        fontSize: "0.78rem",
        fontWeight: 500,
        background: T.navyTint,
        color: T.navyDark,
      }}
    >
      {label}
      <button
        onClick={onClear}
        style={{
          width: 16,
          height: 16,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: "50%",
          background: "rgba(20,41,63,0.12)",
          color: T.navyDark,
          border: "none",
          cursor: "pointer",
          padding: 0,
        }}
      >
        <FaTimes size={8} />
      </button>
    </span>
  );
}

const inputStyle = {
  width: "100%",
  border: `1px solid ${T.border}`,
  borderRadius: T.radiusSm,
  padding: "0.55rem 0.75rem",
  fontSize: "0.88rem",
  color: T.text,
  background: T.surface,
  outline: "none",
};

const labelStyle = {
  display: "block",
  fontSize: "0.75rem",
  fontWeight: 600,
  color: T.textMuted,
  marginBottom: "0.4rem",
  textTransform: "uppercase",
  letterSpacing: "0.03em",
};

export default function DepartmentList() {
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();
  const { canCreate, canEdit, canDelete, hasAccess } = useRole();

  const [departments, setDepartments] = useState([]);
  const [error, setError] = useState(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [typeFilter, setTypeFilter] = useState("All");
  const [loading, setLoading] = useState(true);
  const [showHelp, setShowHelp] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage] = useState(10); // Fixed at 10 records per page
  const [showRemoveHodModal, setShowRemoveHodModal] = useState(false);
  const [selectedDepartment, setSelectedDepartment] = useState(null);
  const [removingHod, setRemovingHod] = useState(false);
  const [hodSubjectCount, setHodSubjectCount] = useState(null);
  const [showReassignSubjectsModal, setShowReassignSubjectsModal] = useState(false);
  const [lifecycleModal, setLifecycleModal] = useState({
    isOpen: false,
    department: null,
    type: null, // "deactivate" | "reactivate"
    loading: false,
  });

  const [hoveredRow, setHoveredRow] = useState(null);
  const [mounted, setMounted] = useState(false);
  const width = useViewportWidth();

  /* ================= SECURITY ================= */
  if (!user) return <Navigate to="/login" />;
  if (user.role !== "COLLEGE_ADMIN" && user.role !== "PRINCIPAL") return <Navigate to="/dashboard" replace />;

  /* ================= FETCH ================= */
  const fetchDepartments = async () => {
    try {
      logger.info('Fetching departments...');
      const res = await api.get("/departments?includeInactive=true");
      logger.info('Departments API response received');
      const list = Array.isArray(res.data)
        ? res.data
        : res.data?.departments || res.data?.data?.departments || [];
      setDepartments(list);
    } catch (err) {
      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      const backendMessage = err.response?.data?.message;
      const errorMessage = backendMessage || "Failed to load departments. Please try again later.";

      logger.error("Error fetching departments:", statusCode, errorCode);

      setError({
        message: errorMessage,
        statusCode,
        errorCode,
      });

      const isAuthError =
        statusCode === 401 ||
        (errorCode && AUTH_ERROR_CODES.has(errorCode));

      if (!isAuthError) {
        toast.error(errorMessage, {
          position: "top-right",
          autoClose: 5000,
        });
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDepartments();
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setMounted(true), 10);
    return () => clearTimeout(t);
  }, []);

  /* ================= DEACTIVATE / REACTIVATE LIFECYCLE ================= */
  const handleOpenDeactivateModal = (department) => {
    setLifecycleModal({
      isOpen: true,
      department,
      type: "deactivate",
      loading: false,
    });
  };

  const handleOpenReactivateModal = (department) => {
    setLifecycleModal({
      isOpen: true,
      department,
      type: "reactivate",
      loading: false,
    });
  };

  const handleLifecycleConfirm = async () => {
    const { department, type } = lifecycleModal;
    if (!department) return;

    setLifecycleModal((prev) => ({ ...prev, loading: true }));
    try {
      const endpoint = `/departments/${department._id}/${type}`;
      const res = await api.put(endpoint);
      const updatedDepartment = res.data?.data?.department;

      toast.success(
        res.data?.message ||
          (type === "deactivate"
            ? `"${department.name}" deactivated successfully`
            : `"${department.name}" reactivated successfully`)
      );

      // In-place update without full reload
      setDepartments((prev) =>
        prev.map((d) =>
          d._id === department._id
            ? {
                ...d,
                ...(updatedDepartment || {}),
                status: type === "deactivate" ? "INACTIVE" : "ACTIVE",
                isActive: type !== "deactivate",
              }
            : d
        )
      );

      setLifecycleModal({
        isOpen: false,
        department: null,
        type: null,
        loading: false,
      });
    } catch (err) {
      logger.error(`Error during department ${type}:`, err);
      const serverMessage =
        err.response?.data?.message ||
        `Failed to ${type} department. Please try again.`;
      toast.error(serverMessage);
      setLifecycleModal((prev) => ({ ...prev, loading: false }));
    }
  };

  /* ================= REMOVE HOD ================= */
  const fetchHodSubjectCount = async (hodTeacherId) => {
    try {
      const res = await api.get(
        `/teachers/${hodTeacherId}/reassignment-data`,
      );
      const payload = res.data?.data || res.data;
      const subjects = payload?.subjects || [];
      return subjects.length;
    } catch {
      return null;
    }
  };

  const handleRemoveHodClick = async (department) => {
    const hodId = department.hod_id?._id || department.hod_id;
    if (!hodId) return;

    setSelectedDepartment(department);
    setHodSubjectCount(null);
    const count = await fetchHodSubjectCount(hodId);
    setHodSubjectCount(count);
    setShowRemoveHodModal(true);
  };

  const handleRemoveHod = async () => {
    if (!selectedDepartment) return;

    setRemovingHod(true);
    try {
      await api.delete(`/departments/${selectedDepartment._id}/hod`);
      setShowRemoveHodModal(false);
      setSelectedDepartment(null);
      setHodSubjectCount(null);
      fetchDepartments();
    } catch (err) {
      const backendMessage =
        err.response?.data?.error?.message ||
        err.response?.data?.message ||
        "Failed to remove HOD. Please try again.";
      toast.error(backendMessage, {
        position: "top-right",
        autoClose: 5000,
      });
    } finally {
      setRemovingHod(false);
    }
  };

  /* ================= REASSIGN HOD SUBJECTS =================
     Triggered from the blocked state of the Remove HOD confirmation
     (see the ConfirmModal below). This never removes or replaces the
     HOD — it only moves subjects/slots/sessions to another teacher so
     the admin can, in a separate explicit step, remove the HOD once
     the active subject count reaches zero. */
  const handleOpenReassignModal = () => {
    // Keep selectedDepartment set — the reassignment modal needs the
    // same department/HOD context. Just swap which dialog is visible.
    setShowRemoveHodModal(false);
    setShowReassignSubjectsModal(true);
  };

  const handleReassignModalClose = () => {
    setShowReassignSubjectsModal(false);
  };

  const handleReassignSuccess = () => {
    // Do NOT call handleRemoveHod here — removal must remain an explicit,
    // separate admin action. We just clear stale state so the next
    // "Remove HOD" click re-fetches a fresh (now lower/zero) count.
    setShowReassignSubjectsModal(false);
    setSelectedDepartment(null);
    setHodSubjectCount(null);
    fetchDepartments();
  };

  /* ================= FILTER LOGIC ================= */
  const filteredDepartments = departments.filter((d) => {
    const matchesSearch =
      d.name?.toLowerCase().includes(search.toLowerCase()) ||
      d.code?.toLowerCase().includes(search.toLowerCase()) ||
      d.type?.toLowerCase().includes(search.toLowerCase());

    const isDeptActive = d.status === "ACTIVE" && d.isActive !== false;
    const matchesStatus =
      statusFilter === "All" ||
      (statusFilter === "ACTIVE" && isDeptActive) ||
      (statusFilter === "INACTIVE" && !isDeptActive);

    const matchesType = typeFilter === "All" || d.type === typeFilter;

    return matchesSearch && matchesStatus && matchesType;
  });

  /* ================= PAGINATION LOGIC ================= */
  const totalPages = Math.ceil(filteredDepartments.length / itemsPerPage);
  const indexOfLastItem = currentPage * itemsPerPage;
  const indexOfFirstItem = indexOfLastItem - itemsPerPage;
  const currentItems = filteredDepartments.slice(indexOfFirstItem, indexOfLastItem);

  const hasActiveFilters = search || statusFilter !== "All" || typeFilter !== "All";
  const columns = [
  {
    key: "srNo",
    label: "Sr.No",
    sortable: false,
    width: "56px",
    render: (department, index) => (
      <span className="department-index">
        {indexOfFirstItem + index + 1}
      </span>
    ),
  },

  {
    key: "name",
    label: "Department",
    sortable: true,
    width: "250px",
    render: (department) => (
      <div className="department-info">
        <div className="department-avatar">
          <FaGraduationCap size={15} />
        </div>

        <div className="department-details">
          <div className="department-name">
            {department.name}
          </div>

          <div className="department-year">
            {department.establishedYear}
          </div>
        </div>
      </div>
    ),
  },

  {
    key: "code",
    label: "Code",
    sortable: true,
    width: "90px",
    render: (department) => (
      <span className="department-code">
        {department.code}
      </span>
    ),
  },

  {
    key: "type",
    label: "Type",
    sortable: true,
    width: "100px",
    render: (department) => (
      <span className="department-type">
        {department.type}
      </span>
    ),
  },

  {
    key: "status",
    label: "Status",
    sortable: true,
    width: "105px",
    render: (department) => {
      const isActive = department.status === "ACTIVE" && department.isActive !== false;

      return (
        <span
          className={`department-status ${
            isActive ? "active" : "inactive"
          }`}
        >
          <span className="status-dot" />
          {isActive ? "Active" : "Inactive"}
        </span>
      );
    },
  },

  {
    key: "programsOffered",
    label: "Programs",
    sortable: false,
    width: "135px",
    render: (department) => (
      <div className="department-programs">
        {(department.programsOffered || [])
          .slice(0, 2)
          .map((program, index) => (
            <span key={index} className="program-pill">
              {program}
            </span>
          ))}

        {(department.programsOffered || []).length > 2 && (
          <span className="program-pill more">
            +{department.programsOffered.length - 2}
          </span>
        )}
      </div>
    ),
  },

  {
    key: "startYear",
    label: "Start Year",
    sortable: true,
    width: "90px",
    render: (department) =>
      department.startYear || "N/A",
  },

  {
    key: "sanctionedFacultyCount",
    label: "Faculty",
    sortable: true,
    width: "90px",
    render: (department) => (
      <div className="department-count">
        <FaChalkboardTeacher />
        <span>
          {department.sanctionedFacultyCount || 0}
        </span>
      </div>
    ),
  },

  {
    key: "sanctionedStudentIntake",
    label: "Intake Quota",
    sortable: true,
    sortValue: (department) => Number(department.allocatedCourseCapacity ?? department.sanctionedStudentIntake ?? 0),
    width: "150px",
    render: (department) => {
      const sanctioned = Number(department.sanctionedStudentIntake) || 0;
      const allocated = Number(department.allocatedCourseCapacity) || 0;
      const isOverAllocated = allocated > sanctioned;

      return (
        <div
          className="department-intake"
          title={`Allocated active course capacity: ${allocated} / Sanctioned intake: ${sanctioned}`}
        >
          <div className="department-count department-intake-value">
            <FaGraduationCap />
            <span style={{ color: isOverAllocated ? T.danger : T.text }}>
              {allocated} / {sanctioned}
            </span>
          </div>
          <span
            className="department-intake-label"
            style={{
              fontWeight: isOverAllocated ? 600 : 500,
              color: isOverAllocated ? T.danger : T.textMuted,
            }}
          >
            {isOverAllocated
              ? `Over quota (+${allocated - sanctioned})`
              : "Allocated / Sanctioned"}
          </span>
        </div>
      );
    },
  },

  {
    key: "enrolledStudentsCount",
    label: "Enrolled",
    sortable: true,
    sortValue: (department) => Number(department.enrolledStudentsCount || 0),
    width: "90px",
    render: (department) => {
      const enrolled = Number(department.enrolledStudentsCount ?? 0);
      const pending = Number(department.pendingEnrollmentCount ?? 0);
      const titleText =
        pending > 0
          ? `${enrolled} enrolled, ${pending} approved/pending enrollment`
          : "Enrolled students";
      return (
        <div className="department-count" title={titleText}>
          <FaUsers />
          <span>{enrolled}</span>
        </div>
      );
    },
  },

  {
    key: "actions",
    label: "Actions",
    sortable: false,
    width: "180px",
    render: (department) => {
      const isDeptActive = department.status === "ACTIVE" && department.isActive !== false;
      const canManage = canEdit("departments");

      return (
        <div className="standard-table-actions erp-staff-actions erp-dept-actions">
          {(hasAccess("departments") || hasAccess("departments-view")) && (
            <ActionIconButton
              icon={FaEye}
              className="view-btn"
              ariaLabel={`View details of ${department.name}`}
              tooltip={`View details of ${department.name}`}
              onClick={() => navigate(`/departments/view/${department._id}`)}
            />
          )}

          {canManage && (
            <ActionIconButton
              icon={FaEdit}
              className="edit-btn"
              ariaLabel={`Edit ${department.name}`}
              tooltip={`Edit ${department.name}`}
              onClick={() => navigate(`/departments/edit/${department._id}`)}
            />
          )}

          {canManage && !!department.hod_id && (
            <ActionIconButton
              icon={FaUserSlash}
              className="remove-btn"
              ariaLabel={`Remove HOD of ${department.name}`}
              tooltip={`Remove HOD of ${department.name}`}
              onClick={() => handleRemoveHodClick(department)}
            />
          )}

          {canManage && isDeptActive && !department.hod_id && (
            <ActionIconButton
              icon={FaUserPlus}
              className="assign-btn"
              ariaLabel={`Assign HOD to ${department.name}`}
              tooltip={`Assign HOD to ${department.name}`}
              onClick={() => navigate(`/departments/assign-hod/${department._id}`)}
            />
          )}

          {canManage && isDeptActive && (
            <ActionIconButton
              icon={FaTimesCircle}
              className="deactivate-btn"
              ariaLabel={`Deactivate ${department.name}`}
              tooltip={`Deactivate ${department.name}. It will no longer be available for new students, courses or teachers.`}
              onClick={() => handleOpenDeactivateModal(department)}
            />
          )}

          {canManage && !isDeptActive && (
            <ActionIconButton
              icon={FaCheckCircle}
              className="reactivate-btn"
              ariaLabel={`Reactivate ${department.name}`}
              tooltip={`Reactivate ${department.name}. Makes it available again.`}
              onClick={() => handleOpenReactivateModal(department)}
            />
          )}
        </div>
      );
    },
  },
];



  /* ================= EFFECTS FOR PAGINATION AND FILTERS ================= */

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [search, statusFilter, typeFilter]);

  // Adjust current page when total pages change
  useEffect(() => {
    const calculatedTotalPages = Math.ceil(filteredDepartments.length / itemsPerPage);
    if (currentPage > calculatedTotalPages && calculatedTotalPages > 0) {
      setCurrentPage(calculatedTotalPages);
    } else if (calculatedTotalPages === 0 && currentPage !== 1) {
      setCurrentPage(1);
    }
  }, [currentPage, filteredDepartments.length, itemsPerPage]);

  /* ================= RESET FILTERS ================= */
  const resetFilters = () => {
    setSearch("");
    setStatusFilter("All");
    setTypeFilter("All");
  };

  /* ================= GET UNIQUE TYPES ================= */
  const getUniqueTypes = () => {
    const types = new Set();
    departments.forEach((d) => {
      if (d.type) types.add(d.type);
    });
    return Array.from(types);
  };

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
          text="Loading Departments..."
        />
      </div>
    </div>
  );
}

  /* ================= ERROR STATE ================= */
  if (error) {
    return (
      <ApiError
        title="Department Loading Error"
        message={error.message}
        statusCode={error.statusCode}
        errorCode={error.errorCode}
        onRetry={fetchDepartments}
        onGoBack={() => navigate(-1)}
      />
    );
  }

  

  // Responsive column visibility — fixes the old CSS breakpoints, which
  // accidentally hid the Actions column on tablet widths.
  const showSrNo = width >= 576;
  const showCode = width >= 576;
  const showType = width >= 768;
  const showFaculty = width >= 768;
  const showPrograms = width >= 992;
  const showStartYear = width >= 992;
  const showStudents = width >= 992;

  return (
    
    <div
    className="department-list-responsive"
      style={{
        background: T.bg,
        minHeight: "100vh",
        fontFamily: T.font,
        color: T.text,
        opacity: mounted ? 1 : 0,
        transform: mounted ? "translateY(0)" : "translateY(8px)",
        transition: "opacity 0.4s ease, transform 0.4s ease",
      }}
      
    >
      <style>{`
  /* Department List page only */
  .department-list-responsive {
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
  }

  .department-list-responsive * {
    box-sizing: border-box;
  }

  /* Tablet */
  @media (max-width: 991.98px) {
    .department-list-responsive > div {
      min-width: 0;
    }
  }

  /* Mobile */
  @media (max-width: 575.98px) {
    .department-list-responsive {
      padding: 0;
    }

    .department-list-responsive > div {
      padding: 0.5rem 0.75rem 1rem !important;
      width: 100%;
      max-width: 100%;
    }
  }

  /* ===== Department table: widths, row rhythm, alignment (page-scoped) =====
     Column widths: 56 + 250 + 90 + 100 + 105 + 135 + 90 + 90 + 150 + 90 + 180 = 1336px.
     min-width only (no fixed table width): the table stretches on wide
     screens and scrolls horizontally in its container when narrower. */
  .department-list-responsive .standard-table {
    min-width: 1336px;
  }

  /* Consistent ~64px+ row rhythm; content centers vertically (shared
     vertical-align: middle) and taller content expands naturally. */
  .department-list-responsive .standard-table tbody td {
    padding-top: 0.9rem;
    padding-bottom: 0.9rem;
  }

  .department-list-responsive .standard-table tbody tr:hover {
    background-color: #f0f6f8;
  }

  /* Sr. No: compact, centered */
  .department-list-responsive .standard-table thead th:nth-child(1),
  .department-list-responsive .standard-table tbody td:nth-child(1) {
    padding-left: 0.5rem;
    padding-right: 0.5rem;
    text-align: center;
  }

  .department-list-responsive .standard-table thead th:nth-child(1) .standard-table-header-content {
    justify-content: center;
  }

  /* Department: slightly tighter padding gives names more single-line room */
  .department-list-responsive .standard-table thead th:nth-child(2),
  .department-list-responsive .standard-table tbody td:nth-child(2) {
    padding-left: 0.75rem;
    padding-right: 0.75rem;
  }

  .department-list-responsive .department-details {
    flex: 1 1 auto;
  }

  .department-list-responsive .department-name {
    overflow-wrap: anywhere;
    line-height: 1.35;
  }

  /* Programs: reduced horizontal padding */
  .department-list-responsive .standard-table thead th:nth-child(6),
  .department-list-responsive .standard-table tbody td:nth-child(6) {
    padding-left: 0.5rem;
    padding-right: 0.5rem;
  }

  /* Intake Quota: tighter padding so heading/value/label fit on one line */
  .department-list-responsive .standard-table thead th:nth-child(9),
  .department-list-responsive .standard-table tbody td:nth-child(9) {
    padding-left: 0.5rem;
    padding-right: 0.5rem;
  }

  /* Faculty / Intake / Enrolled: consistent centered numeric alignment */
  .department-list-responsive .standard-table tbody td:nth-child(8),
  .department-list-responsive .standard-table tbody td:nth-child(9),
  .department-list-responsive .standard-table tbody td:nth-child(10) {
    text-align: center;
  }

  .department-list-responsive .department-count {
    font-size: 0.88rem;
    font-weight: 600;
  }

  .department-list-responsive .department-count svg {
    flex-shrink: 0;
  }

  /* Intake quota hierarchy: prominent value, smaller muted description
     (over-quota red treatment preserved via inline conditional color) */
  .department-list-responsive .department-intake {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
  }

  .department-list-responsive .department-intake-value {
    font-size: 0.95rem;
    font-weight: 700;
    white-space: nowrap;
  }

  .department-list-responsive .department-intake-label {
    font-size: 0.68rem;
    line-height: 1.2;
    white-space: nowrap;
  }

  .dm-toolbar { background:#fff; border:1px solid #e2e8f0; border-radius:12px; padding:12px 14px; margin-bottom:1rem; }
  .dm-toolbar__row { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
  .dm-search { position:relative; flex:1 1 260px; min-width:0; }
  .dm-search__icon { position:absolute; left:11px; top:50%; transform:translateY(-50%); color:#94a3b8; font-size:14px; }
  .dm-search__input { width:100%; box-sizing:border-box; height:38px; padding:0 12px 0 34px; border:1px solid #d5dee6; border-radius:8px; font-size:13px; outline:none; background:#fff; }
  .dm-select { flex:0 1 170px; min-width:0; height:38px; padding:0 10px; border:1px solid #d5dee6; border-radius:8px; font-size:13px; background:#fff; color:#1e293b; }
  .dm-search__input:focus, .dm-select:focus { border-color:#1a4b6d; box-shadow:0 0 0 3px rgba(26,75,109,.12); }
  .dm-toolbar__chips { display:flex; flex-wrap:wrap; align-items:center; gap:6px; margin-top:10px; }
  .dm-chip { display:inline-flex; align-items:center; gap:4px; padding:3px 4px 3px 10px; border-radius:999px; background:#e8f0f6; color:#1a4b6d; font-size:12px; font-weight:600; }
  .dm-chip button { width:18px; height:18px; padding:0; border:0; background:transparent; color:inherit; cursor:pointer; font-size:14px; line-height:1; border-radius:50%; }
  .dm-chip button:hover { background:rgba(0,0,0,.08); }
  .dm-clear { background:none; border:0; padding:2px 4px; color:#0f6b78; font-size:12px; font-weight:600; cursor:pointer; }
  @media (max-width:640px) { .dm-select { flex:1 1 45%; } }
`}</style>
<div
  style={{
    width: "100%",
    maxWidth: "none",
    margin: "0 auto",
    padding: "0.5rem clamp(0.75rem, 2vw, 1.5rem) 1.5rem",
    boxSizing: "border-box",
  }}
>

        {/* ================= BREADCRUMB ================= */}
          <div
            style={{
              width: "100%",
              margin: "0 auto",
              paddingTop: 0,
            }}
          >
            <div style={{ width: "100%" }}>
              <Breadcrumb
                items={[
                  { label: "Dashboard", path: "/dashboard" },
                  { label: "Department Management" },
                ]}
              />
            </div>
          </div>

        {/* ================= TOP BAR ================= */}
        <PageHeader
          title="Department Management"
          subtitle="Manage academic departments and faculty assignments"
          icon={FaBuilding}
          actions={
            <>
              <button
                type="button"
                onClick={() => setShowHelp(!showHelp)}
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
                >
                <FaInfoCircle size={15} />
                Help
              </button>

              {canCreate("departments") && (
                <button
                  type="button"
                  style={{
                    minHeight: "48px",
                    padding: "0 20px",
                    border: "1px solid rgba(255, 255, 255, 0.35)",
                    borderRadius: "12px",
                    background: "white",
                    color: "#0E3746",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "9px",
                    fontSize: "15px",
                    fontWeight: 600,
                    cursor: "pointer",
                    transition: "all 0.2s ease",
                  }}
                  onClick={() => navigate("/departments/add")}
                  onMouseEnter={(e) => {
                  e.currentTarget.style.transform = "translateY(-1px)";
                  e.currentTarget.style.boxShadow =
                    "0 4px 10px rgba(20, 27, 41, 0.18)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.transform = "translateY(0)";
                  e.currentTarget.style.boxShadow = "none";
                }}
                >
                  <FaPlus size={14} />
                  Add Department
                </button>
              )}
            </>
          }
        />

        {/* ================= HELP TOOLTIP ================= */}
        {showHelp && (
          <div
            style={{
              background: T.tealTint,
              borderRadius: T.radiusLg,
              padding: "1.1rem 1.35rem",
              marginBottom: "1.25rem",
              display: "flex",
              alignItems: "flex-start",
              gap: "0.75rem",
            }}
          >
            <FaInfoCircle style={{ color: T.teal, marginTop: 3, flexShrink: 0 }} size={18} />
            <div>
              <h6 style={{ fontWeight: 700, margin: "0 0 0.5rem", fontSize: "0.92rem", color: T.text }}>
                Department Management Tips
              </h6>
              <ul style={{ margin: 0, paddingLeft: "1.1rem", fontSize: "0.85rem", color: T.text, lineHeight: 1.9 }}>
                <li>Use search to find departments by name, code, or type</li>
                <li>Filter by status (Active/Inactive) or department type</li>
                <li>
                  Click <FaEdit style={{ margin: "0 4px" }} size={12} /> to edit department details
                </li>
                <li>Only departments with no students can be deleted</li>
              </ul>
              <div style={{ marginTop: "0.75rem" }}>
                <Btn onClick={() => setShowHelp(false)} color={T.teal} tint={T.surface}>
                  Got it!
                </Btn>
              </div>
            </div>
          </div>
        )}

        {/* ================= SEARCH & FILTER BAR ================= */}
        <div className="dm-toolbar">
          <div className="dm-toolbar__row">
            <div className="dm-search">
              <FaSearch className="dm-search__icon" aria-hidden="true" />
              <input
                type="search"
                className="dm-search__input"
                placeholder="Search by name, code, or type..."
                aria-label="Search departments"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select
              className="dm-select"
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="All">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
            </select>
            <select
              className="dm-select"
              aria-label="Filter by type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
            >
              <option value="All">All types</option>
              {getUniqueTypes().map((type, idx) => (
                <option key={idx} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </div>
          {hasActiveFilters && (
            <div className="dm-toolbar__chips">
              {search && (
                <span className="dm-chip">
                  Search: "{search}"
                  <button type="button" aria-label="Remove search filter" onClick={() => setSearch("")}>×</button>
                </span>
              )}
              {statusFilter !== "All" && (
                <span className="dm-chip">
                  Status: {statusFilter}
                  <button type="button" aria-label="Remove status filter" onClick={() => setStatusFilter("All")}>×</button>
                </span>
              )}
              {typeFilter !== "All" && (
                <span className="dm-chip">
                  Type: {typeFilter}
                  <button type="button" aria-label="Remove type filter" onClick={() => setTypeFilter("All")}>×</button>
                </span>
              )}
              <button type="button" className="dm-clear" onClick={resetFilters}>Clear all</button>
            </div>
          )}
        </div>

        {/* ================= STANDARD DEPARTMENT LIST ================= */}

          <StandardListView
            title="Department List"
            icon={FaBuilding}
            count={filteredDepartments.length}
            columns={columns}
            data={currentItems}
            loading={false}
            emptyState={{
              icon: FaBuilding,
              title: "No Departments Found",
              description: hasActiveFilters
                ? "Try adjusting your filters or search criteria."
                : "No departments available in the system.",

              action: hasActiveFilters
                ? {
                    label: "Clear Filters",
                    icon: FaTimes,
                    onClick: resetFilters,
                  }
                : canCreate("departments")
                ? {
                    label: "Add Department",
                    icon: FaPlus,
                    onClick: () =>
                      navigate("/departments/add"),
                  }
                : null,
            }}
          />

          {filteredDepartments.length > 0 && (
            <div >
              {/* <div className="department-list-showing">
                Showing {Math.min(indexOfLastItem, filteredDepartments.length)} of{" "}
                {filteredDepartments.length} departments
              </div> */}

              <Pagination
                page={currentPage}
                totalPages={totalPages}
                setPage={setCurrentPage}
              />
            </div>

            
          )}



        {/* ================= FOOTER ================= */}
        <div
          style={{
            background: T.surface,
            border: `1px solid ${T.border}`,
            borderRadius: T.radiusLg,
            boxShadow: T.shadow,
            padding: "1.1rem 1.35rem",
            marginTop: "1.25rem",
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "0.75rem",
            
          }}
        >
          <p style={{ margin: 0, fontSize: "0.8rem", color: T.textMuted, display: "flex", alignItems: "center", gap: 6 }}>
            <FaBuilding size={12} />
            Department Management System | Smart College ERP
          </p>
          <Btn onClick={() => navigate("/dashboard")} color={T.navy}>
            <FaArrowLeft size={12} /> Back to Dashboard
          </Btn>
        </div>
      </div>

      <ConfirmModal
        isOpen={showRemoveHodModal}
        onClose={() => {
          setShowRemoveHodModal(false);
          setSelectedDepartment(null);
          setHodSubjectCount(null);
        }}
        onConfirm={
          hodSubjectCount && hodSubjectCount > 0
            ? handleOpenReassignModal
            : handleRemoveHod
        }
        title={
          hodSubjectCount && hodSubjectCount > 0
            ? "Subjects Still Assigned"
            : "Remove HOD"
        }
        message={
          selectedDepartment
            ? hodSubjectCount === null
              ? "Checking assigned subjects..."
              : hodSubjectCount > 0
                ? `This HOD has ${hodSubjectCount} active subject(s) assigned. Reassign these subjects to another teacher before removing the HOD.`
                : `Are you sure you want to remove the HOD from "${selectedDepartment.name}"? The teacher will retain their TEACHER role and all assignments will remain intact.`
            : ""
        }
        type="warning"
        confirmText={
          hodSubjectCount && hodSubjectCount > 0 ? "Reassign Subjects" : "Remove HOD"
        }
        cancelText="Cancel"
        confirmDisabled={hodSubjectCount === null}
        isLoading={removingHod}
      />

      <HodSubjectReassign
        isOpen={showReassignSubjectsModal}
        onClose={handleReassignModalClose}
        departmentId={selectedDepartment?._id}
        hodTeacherId={
          selectedDepartment?.hod_id?._id || selectedDepartment?.hod_id
        }
        hodName={selectedDepartment?.hod_id?.name}
        onSuccess={handleReassignSuccess}
      />

      <ConfirmModal
        isOpen={lifecycleModal.isOpen}
        onClose={() =>
          !lifecycleModal.loading &&
          setLifecycleModal({
            isOpen: false,
            department: null,
            type: null,
            loading: false,
          })
        }
        onConfirm={handleLifecycleConfirm}
        title={
          lifecycleModal.type === "deactivate"
            ? "Deactivate Department"
            : "Reactivate Department"
        }
        message={
          lifecycleModal.department
            ? lifecycleModal.type === "deactivate"
              ? `Are you sure you want to deactivate "${lifecycleModal.department.name}"? It will no longer be available for new students, courses or teachers.`
              : `Are you sure you want to reactivate "${lifecycleModal.department.name}"? This will make the department available again for new courses, teachers, and student admissions.`
            : ""
        }
        type={lifecycleModal.type === "deactivate" ? "warning" : "primary"}
        confirmText={
          lifecycleModal.type === "deactivate"
            ? "Deactivate Department"
            : "Reactivate Department"
        }
        cancelText="Cancel"
        isLoading={lifecycleModal.loading}
      />
    </div>
    
  );
  

}

const thStyle = (width) => ({
  width,
  textAlign: "left",
  padding: "0.7rem 0.75rem",
  fontSize: "0.72rem",
  fontWeight: 700,
  textTransform: "uppercase",
  letterSpacing: "0.04em",
  color: "#495057",
  whiteSpace: "nowrap",
});

const tdStyle = {
  padding: "0.7rem 0.75rem",
  verticalAlign: "middle",
  color: "#1f2530",
};
