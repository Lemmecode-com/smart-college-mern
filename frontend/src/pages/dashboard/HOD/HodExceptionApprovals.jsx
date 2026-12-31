import { useContext, useEffect, useState, useRef } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { AuthContext } from "../../../auth/AuthContext";
import api from "../../../api/axios";
import Loading from "../../../components/Loading";
import ApiError from "../../../components/ApiError";
import Breadcrumb from "../../../components/Breadcrumb";
import PageHeader from "../../../components/PageHeader";
import Pagination from "../../../components/Pagination";
import CustomSelect from "../../../components/CustomSelect";
import SearchableSelect from "../../../components/SearchableSelect";
import { filterEligibleSubstituteTeachers } from "../../../utils/substituteEligibility.util";
import { toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import "./HodExceptionApprovals.css";
import {
  FaExclamationTriangle,
  FaCheck,
  FaTimes,
  FaInfoCircle,
  FaCalendarAlt,
  FaUser,
  FaBook,
  FaClock,
  FaUndo,
  FaSearch,
  FaUserPlus,
} from "react-icons/fa";
import { motion, AnimatePresence } from "framer-motion";

const STATUS_OPTIONS = [
  { value: "", label: "All Status" },
  { value: "PENDING", label: "Pending" },
  { value: "APPROVED", label: "Approved" },
  { value: "REJECTED", label: "Rejected" },
  { value: "WITHDRAWN", label: "Withdrawn" },
];

const TYPE_OPTIONS = [
  { value: "", label: "All Types" },
  { value: "HOLIDAY", label: "Holiday" },
  { value: "CANCELLED", label: "Cancelled Class" },
  { value: "EXTRA", label: "Extra/Makeup Class" },
  { value: "RESCHEDULED", label: "Rescheduled Class" },
  { value: "ROOM_CHANGE", label: "Room Change" },
  { value: "TEACHER_CHANGE", label: "Teacher Change" },
  { value: "SPECIAL_EVENT", label: "Special Event" },
  { value: "EXAM", label: "Exam Schedule" },
];

const STATUS_COLORS = {
  PENDING: { bg: "#fef3c7", text: "#92400e", border: "#fde68a" },
  APPROVED: { bg: "#e0f2fe", text: "#075985", border: "#bae6fd" },
  REJECTED: { bg: "#fee2e2", text: "#991b1b", border: "#fecaca" },
  WITHDRAWN: { bg: "#f1f5f9", text: "#475569", border: "#cbd5e1" },
};

const EXCEPTION_TYPES = {
  HOLIDAY: "Holiday",
  CANCELLED: "Cancelled Class",
  EXTRA: "Extra/Makeup Class",
  RESCHEDULED: "Rescheduled Class",
  ROOM_CHANGE: "Room Change",
  TEACHER_CHANGE: "Teacher Change",
  SPECIAL_EVENT: "Special Event",
  EXAM: "Exam Schedule",
};

const SHORT_TYPE_LABELS = {
  HOLIDAY: "Holiday",
  CANCELLED: "Cancel",
  EXTRA: "Extra class",
  RESCHEDULED: "Reschedule",
  ROOM_CHANGE: "Room change",
  TEACHER_CHANGE: "Teacher change",
  SPECIAL_EVENT: "Special event",
  EXAM: "Exam",
};

const formatShortDate = (dateStr) => {
  if (!dateStr) return "N/A";
  return new Date(dateStr).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  });
};

const formatLongDayDate = (dateStr) => {
  if (!dateStr) return "N/A";
  return new Date(dateStr).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

const MotionDiv = motion.div;
const MotionButton = motion.button;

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

export default function HodExceptionApprovals() {
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState("pending");
  const [pendingRequests, setPendingRequests] = useState([]);
  const [history, setHistory] = useState({ approved: [], rejected: [], withdrawn: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [approveModal, setApproveModal] = useState({
    isOpen: false,
    exceptionId: null,
  });
  const [assignModal, setAssignModal] = useState({
    isOpen: false,
    exception: null,
    substituteTeacher: "",
    reason: "",
  });

  // Search and filter state
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState("");
  const [searchType, setSearchType] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [pendingTotal, setPendingTotal] = useState(0);
  const [selectedExceptionId, setSelectedExceptionId] = useState(null);
  const [inlineRejectReason, setInlineRejectReason] = useState("");
  // Debounce refs
  const searchQueryRef = useRef(null);
  const searchTypeRef = useRef(null);
  const reviewPanelRef = useRef(null);
  const inlineRejectRef = useRef(null);

  const selectExceptionForReview = (exceptionId) => {
    setSelectedExceptionId(exceptionId);
    setInlineRejectReason("");
    if (typeof window !== "undefined" && window.innerWidth <= 991) {
      requestAnimationFrame(() => {
        reviewPanelRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      });
    }
  };

  // Combined search and filter params
  const getSearchParams = () => ({
    page: currentPage,
    limit: 20,
    ...(activeTab === "history" && statusFilter ? { status: statusFilter } : {}),
    type: typeFilter || undefined,
    search: debouncedSearchQuery || undefined,
  });

  const fetchPending = async () => {
    try {
      setLoading(true);
      setError(null);
      const params = getSearchParams();
      const res = await api.get("/timetable/exceptions/pending", { params });
      const data = res.data?.data || res.data || {};
      const list = data.exceptions || [];
      setPendingRequests(list);
      setTotalPages(data.pagination?.totalPages || 1);
      if (!debouncedSearchQuery && !typeFilter) {
        setPendingTotal(data.pagination?.total ?? list.length);
      }
    } catch (err) {
      const errorMsg =
        err.response?.data?.message || "Failed to load pending requests";
      setError({ message: errorMsg, statusCode: err.response?.status, errorCode: err.response?.data?.code });
    } finally {
      setLoading(false);
    }
  };

  const fetchHistory = async () => {
    try {
      setLoading(true);
      setError(null);
      const params = getSearchParams();
      const res = await api.get("/timetable/exceptions/history", { params });
      const data = res.data?.data || res.data || {};
      setHistory({
        approved: data.approved || [],
        rejected: data.rejected || [],
        withdrawn: data.withdrawn || [],
      });
      setTotalPages(data.pagination?.totalPages || 1);
      
    } catch (err) {
      const errorMsg =
        err.response?.data?.message || "Failed to load approval history";
      setError({ message: errorMsg, statusCode: err.response?.status, errorCode: err.response?.data?.code });
    } finally {
      setLoading(false);
    }
  };

  // Debounced search for teacher or subject
  useEffect(() => {
    if (searchQueryRef.current) {
      clearTimeout(searchQueryRef.current);
    }
    searchQueryRef.current = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
      setCurrentPage(1);
    }, 300);
    return () => clearTimeout(searchQueryRef.current);
  }, [searchQuery]);

  // Debounced search for type
  useEffect(() => {
    if (searchTypeRef.current) {
      clearTimeout(searchTypeRef.current);
    }
    searchTypeRef.current = setTimeout(() => {
      setTypeFilter(searchType);
      setCurrentPage(1);
    }, 300);
    return () => clearTimeout(searchTypeRef.current);
  }, [searchType]);

  useEffect(() => {
    if (activeTab === "pending") {
      fetchPending();
    } else {
      fetchHistory();
    }
  }, [
    activeTab,
    currentPage,
    statusFilter,
    typeFilter,
    debouncedSearchQuery,
  ]);

  const openApproveModal = (exceptionId) => {
    setApproveModal({ isOpen: true, exceptionId });
  };

  const handleApprove = async () => {
    if (!approveModal.exceptionId) return;

    try {
      setActionLoading(true);
      await api.put(`/timetable/exceptions/${approveModal.exceptionId}/approve`);
      toast.success("Exception approved successfully", {
        position: "top-right",
        autoClose: 3000,
      });
      setApproveModal({ isOpen: false, exceptionId: null });
      fetchPending();
    } catch (err) {
      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      const isAuthError =
        statusCode === 401 ||
        (errorCode && AUTH_ERROR_CODES.has(errorCode));
      if (!isAuthError) {
        toast.error(
          err.response?.data?.message || "Failed to approve exception",
          { position: "top-right", autoClose: 5000 },
        );
      }
    } finally {
      setActionLoading(false);
    }
  };

  const fetchTeachersForSearch = async (query) => {
    try {
      const res = await api.get("/hod/teachers", {
        params: { search: query },
      });
      const slotCourseId =
        assignModal.exception?.timetable_id?.course_id?._id ||
        assignModal.exception?.timetable_id?.course_id ||
        assignModal.exception?.slot_id?.subject_id?.course_id?._id ||
        assignModal.exception?.slot_id?.subject_id?.course_id ||
        null;
      const originalTeacherId =
        assignModal.exception?.slot_id?.teacher_id?._id ||
        assignModal.exception?.slot_id?.teacher_id ||
        null;
      const eligible = filterEligibleSubstituteTeachers(
        res.data?.teachers || [],
        slotCourseId,
        originalTeacherId,
      );
      return eligible.map((t) => ({
        value: t._id,
        label: t.employeeId ? `${t.name} (${t.employeeId})` : t.name,
        keywords: `${t.name || ""} ${t.employeeId || ""}`.trim(),
      }));
    } catch {
      return [];
    }
  };

  const openAssignSubstituteModal = (exception) => {
    setAssignModal({
      isOpen: true,
      exception,
      substituteTeacher: "",
      reason: "",
    });
  };

  const handleAssignSubstitute = async () => {
    if (!assignModal.exception?._id || !assignModal.substituteTeacher) {
      toast.error("Please select a substitute teacher", {
        position: "top-right",
        autoClose: 3000,
      });
      return;
    }

    try {
      setActionLoading(true);
      await api.put(
        `/timetable/exceptions/${assignModal.exception._id}/assign-substitute`,
        {
          substituteTeacher: assignModal.substituteTeacher,
          reason: assignModal.reason?.trim() || undefined,
        },
      );
      toast.success("Substitute teacher assigned successfully", {
        position: "top-right",
        autoClose: 3000,
      });
      setAssignModal({
        isOpen: false,
        exception: null,
        substituteTeacher: "",
        reason: "",
      });
      if (activeTab === "pending") {
        fetchPending();
      } else {
        fetchHistory();
      }
    } catch (err) {
      toast.error(
        err.response?.data?.message || "Failed to assign substitute teacher",
        { position: "top-right", autoClose: 5000 },
      );
    } finally {
      setActionLoading(false);
    }
  };

  const handleReject = async (targetId, reasonText) => {
    const targetReason = String(reasonText || "").trim();
    if (!targetId || !targetReason) {
      toast.error("Please provide a rejection reason", {
        position: "top-right",
        autoClose: 3000,
      });
      inlineRejectRef.current?.focus();
      return;
    }

    try {
      setActionLoading(true);
      await api.put(`/timetable/exceptions/${targetId}/reject`, {
        rejectionReason: targetReason,
      });
      toast.success("Exception rejected", {
        position: "top-right",
        autoClose: 3000,
      });
      setInlineRejectReason("");
      fetchPending();
    } catch (err) {
      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      const isAuthError =
        statusCode === 401 ||
        (errorCode && AUTH_ERROR_CODES.has(errorCode));
      if (!isAuthError) {
        toast.error(
          err.response?.data?.message || "Failed to reject exception",
          { position: "top-right", autoClose: 5000 },
        );
      }
    } finally {
      setActionLoading(false);
    }
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return "N/A";
    return new Date(dateStr).toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  };

  const formatDateTime = (dateStr) => {
    if (!dateStr) return "N/A";
    return new Date(dateStr).toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const renderExceptionDetails = (exc, options = {}) => {
    const rows = [];

    if (!exc.slot_id && ["HOLIDAY", "EXAM", "SPECIAL_EVENT"].includes(exc.type)) {
      rows.push({
        label: "Scope",
        value:
          exc.type === "HOLIDAY"
            ? "Full-Day Holiday (Affects ALL teachers & classes in this timetable)"
            : "Full-Day (Affects ALL scheduled classes in this timetable)",
      });
    }

    if (exc.type === "ROOM_CHANGE" && exc.newRoom?.trim()) {
      rows.push({ label: "New Room", value: exc.newRoom });
    }

    if (exc.type === "TEACHER_CHANGE" && exc.substituteTeacher?.name) {
      rows.push({ label: "Substitute Teacher", value: exc.substituteTeacher.name });
    }

    if (exc.reassignedExceptionId?.substituteTeacher?.name) {
      rows.push({
        label: "Reassigned Substitute",
        value: exc.reassignedExceptionId.substituteTeacher.name,
      });
    }

    if (exc.slot_id?.startTime && exc.slot_id?.endTime) {
      rows.push({
        label: "Time Slot",
        value: `${exc.slot_id.day ? `${exc.slot_id.day} · ` : ""}${exc.slot_id.startTime} - ${exc.slot_id.endTime}`,
      });
    }

    if (exc.type === "EXTRA") {
      const startTime = exc.extraSlot?.startTime;
      const endTime = exc.extraSlot?.endTime;
      const room = exc.extraSlot?.room?.trim();
      const extraSubjectName = exc.extraSlot?.subject_id?.name;
      const extraSubjectCode = exc.extraSlot?.subject_id?.code;
      const extraTeacherName = exc.extraSlot?.teacher_id?.name;

      if (extraSubjectName) {
        rows.push({
          label: "Extra Subject",
          value: extraSubjectCode
            ? `${extraSubjectName} (${extraSubjectCode})`
            : extraSubjectName,
        });
      }

      if (extraTeacherName) {
        rows.push({ label: "Assigned Teacher", value: extraTeacherName });
      }

      if (startTime || endTime) {
        rows.push({
          label: "Extra Slot",
          value: `${startTime || "N/A"} - ${endTime || "N/A"}`,
        });
      }

      if (room) {
        rows.push({ label: "Room", value: room });
      }
    }

    if (exc.type === "RESCHEDULED") {
      if (exc.rescheduledTo) {
        rows.push({ label: "Rescheduled To", value: formatDate(exc.rescheduledTo) });
      }

      if (
        exc.rescheduledSlotId?.day ||
        exc.rescheduledSlotId?.startTime ||
        exc.rescheduledSlotId?.endTime
      ) {
        rows.push({
          label: "Rescheduled Slot",
          value: `${exc.rescheduledSlotId?.day || "N/A"}, ${
            exc.rescheduledSlotId?.startTime || "N/A"
          } - ${exc.rescheduledSlotId?.endTime || "N/A"}`,
        });
      }
    }

    if (options.showActionBy) {
      if (exc.status === "APPROVED" && exc.approvedBy?.name) {
        rows.push({ label: "Approved By", value: exc.approvedBy.name });
      }

      if (exc.status === "REJECTED" && exc.rejectedBy?.name) {
        rows.push({ label: "Rejected By", value: exc.rejectedBy.name });
      }

      if (exc.status === "WITHDRAWN" && exc.withdrawnBy?.name) {
        rows.push({ label: "Withdrawn By", value: exc.withdrawnBy.name });
      }
    }

    if (rows.length === 0) return null;

    return (
      <div className="hod-exc-extra">
        {rows.map((row) => (
          <div className="hod-exc-extra-item" key={row.label}>
            <div className="hod-exc-extra-label">{row.label}</div>
            <div className="hod-exc-extra-value">{row.value}</div>
          </div>
        ))}
      </div>
    );
  };

  // Clear all filters
  const handleClearFilters = () => {
    setSearchQuery("");
    setDebouncedSearchQuery("");
    setSearchType("");
    setStatusFilter("");
    setTypeFilter("");
    setCurrentPage(1);
  };

  if (!user) return <Navigate to="/login" />;
  if (user.role !== "HOD") return <Navigate to="/hod/dashboard" />;

// Loading State
if (
  loading &&
  pendingRequests.length === 0 &&
  history.approved.length === 0 &&
  history.rejected.length === 0 &&
  history.withdrawn.length === 0
) {
  return (
    <div className="parent-portal-wrapper">
      <div
        className="parent-portal-container parent-loading-container"
        style={{ minHeight: "70vh" }}
      >
        <Loading
          size="md"
          color="primary"
          text="Loading Exception Approvals..."
        />
      </div>
    </div>
  );
}

  if (error && pendingRequests.length === 0 && history.approved.length === 0 && history.rejected.length === 0 && history.withdrawn.length === 0) {
    return (
      <ApiError
        title="Loading Error"
        message={error.message}
        statusCode={error.statusCode}
        errorCode={error.errorCode}
        onRetry={activeTab === "pending" ? fetchPending : fetchHistory}
        onGoBack={() => navigate("/hod/dashboard")}
      />
    );
  }

  const renderPendingCard = (exc, index) => (
    <MotionDiv
      key={exc._id}
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.05 }}
      className="hod-exc-card"
    >
      <div className="hod-exc-card-accent hod-exc-card-accent--pending" aria-hidden="true" />
      <div className="hod-exc-card-header">
        <div className="hod-exc-card-heading">
          <h3 className="hod-exc-card-title">
            {EXCEPTION_TYPES[exc.type] || exc.type || "Exception Request"}
          </h3>
          <p className="hod-exc-card-subtitle">
            {exc.timetable_id?.name ? `${exc.timetable_id.name}` : "Timetable exception"}
            {exc.timetable_id?.semester ? ` · Semester ${exc.timetable_id.semester}` : ""}
          </p>
        </div>
        <span className="hod-exc-status-badge hod-exc-status-badge--pending">
          <FaClock aria-hidden="true" />
          <span>Pending Approval</span>
        </span>
      </div>

      <div className="hod-exc-grid">
        <div className="hod-exc-info">
          <div className="hod-exc-info-icon"><FaUser aria-hidden="true" /></div>
          <div className="hod-exc-info-body">
            <div className="hod-exc-info-label">Teacher</div>
            <div className="hod-exc-info-value">{exc.createdBy?.name || "Unknown Teacher"}</div>
          </div>
        </div>
        <div className="hod-exc-info">
          <div className="hod-exc-info-icon"><FaBook aria-hidden="true" /></div>
          <div className="hod-exc-info-body">
            <div className="hod-exc-info-label">Subject</div>
            <div className="hod-exc-info-value">
              {exc.slot_id?.subject_id?.name || exc.extraSlot?.subject_id?.name || "N/A"}
            </div>
          </div>
        </div>
        <div className="hod-exc-info">
          <div className="hod-exc-info-icon"><FaCalendarAlt aria-hidden="true" /></div>
          <div className="hod-exc-info-body">
            <div className="hod-exc-info-label">Exception Date</div>
            <div className="hod-exc-info-value">{formatDate(exc.exceptionDate)}</div>
          </div>
        </div>
        <div className="hod-exc-info">
          <div className="hod-exc-info-icon"><FaClock aria-hidden="true" /></div>
          <div className="hod-exc-info-body">
            <div className="hod-exc-info-label">Requested At</div>
            <div className="hod-exc-info-value">{formatDateTime(exc.createdAt)}</div>
          </div>
        </div>
      </div>

      {exc.reason && (
        <div className="hod-exc-reason-block">
          <div className="hod-exc-reason-head">
            <FaInfoCircle aria-hidden="true" />
            <span>Reason</span>
          </div>
          <p className="hod-exc-reason-text">{exc.reason}</p>
        </div>
      )}

      {renderExceptionDetails(exc)}

      <div className="hod-exc-footer">
        <div className="hod-exc-timestamp">
          <FaClock aria-hidden="true" />
          <span>Requested: <strong>{formatDateTime(exc.createdAt)}</strong></span>
        </div>
        <div className="hod-exc-actions">
          {exc.type === "CANCELLED" && exc.slot_id && (
            <button
              type="button"
              onClick={() => openAssignSubstituteModal(exc)}
              disabled={actionLoading}
              className="hod-exc-btn"
              style={{
                background: "#eff6ff",
                color: "#1d4ed8",
                border: "1px solid #bfdbfe",
              }}
            >
              <FaUserPlus aria-hidden="true" />
              <span>Assign Substitute</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => openApproveModal(exc._id)}
            disabled={actionLoading}
            className="hod-exc-btn hod-exc-btn--approve"
          >
            <FaCheck aria-hidden="true" />
            <span>Approve</span>
          </button>
          <button
            type="button"
            onClick={() => openRejectModal(exc._id)}
            disabled={actionLoading}
            className="hod-exc-btn hod-exc-btn--reject"
          >
            <FaTimes aria-hidden="true" />
            <span>Reject</span>
          </button>
        </div>
      </div>
    </MotionDiv>
  );

  const renderHistoryCard = (exc, index, type) => {
    const actionBy =
      type === "approved"
        ? exc.approvedBy
        : type === "rejected"
          ? exc.rejectedBy
          : exc.withdrawnBy;
    const actionAt =
      type === "approved"
        ? exc.approvedAt
        : type === "rejected"
          ? exc.rejectedAt
          : exc.withdrawnAt;
    const actionLabel =
      type === "approved"
        ? "Approved By"
        : type === "rejected"
          ? "Rejected By"
          : "Withdrawn By";
    const statusLabel =
      type === "approved"
        ? "Approved"
        : type === "rejected"
          ? "Rejected"
          : "Withdrawn";
    const statusIcon =
      type === "approved" ? (
        <FaCheck aria-hidden="true" />
      ) : type === "rejected" ? (
        <FaTimes aria-hidden="true" />
      ) : (
        <FaUndo aria-hidden="true" />
      );
    const accentClass =
      type === "approved"
        ? "hod-exc-card-accent--approved"
        : type === "rejected"
          ? "hod-exc-card-accent--rejected"
          : "hod-exc-card-accent--withdrawn";
    const badgeClass =
      type === "approved"
        ? "hod-exc-status-badge--approved"
        : type === "rejected"
          ? "hod-exc-status-badge--rejected"
          : "hod-exc-status-badge--withdrawn";

    return (
      <MotionDiv
        key={exc._id}
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: index * 0.05 }}
        className="hod-exc-card"
      >
        <div className={`hod-exc-card-accent ${accentClass}`} aria-hidden="true" />
        <div className="hod-exc-card-header">
          <div className="hod-exc-card-heading">
            <h3 className="hod-exc-card-title">
              {EXCEPTION_TYPES[exc.type] || exc.type || "Exception Request"}
            </h3>
            <p className="hod-exc-card-subtitle">
              {exc.timetable_id?.name ? `${exc.timetable_id.name}` : "Timetable exception"}
              {exc.timetable_id?.semester ? ` · Semester ${exc.timetable_id.semester}` : ""}
            </p>
          </div>
          <span className={`hod-exc-status-badge ${badgeClass}`}>
            {statusIcon}
            <span>{statusLabel}</span>
          </span>
        </div>

        <div className="hod-exc-grid">
          <div className="hod-exc-info">
            <div className="hod-exc-info-icon"><FaUser aria-hidden="true" /></div>
            <div className="hod-exc-info-body">
              <div className="hod-exc-info-label">Teacher</div>
              <div className="hod-exc-info-value">{exc.createdBy?.name || "Unknown Teacher"}</div>
            </div>
          </div>
          <div className="hod-exc-info">
            <div className="hod-exc-info-icon"><FaBook aria-hidden="true" /></div>
            <div className="hod-exc-info-body">
              <div className="hod-exc-info-label">Subject</div>
              <div className="hod-exc-info-value">
                {exc.slot_id?.subject_id?.name || exc.extraSlot?.subject_id?.name || "N/A"}
              </div>
            </div>
          </div>
          <div className="hod-exc-info">
            <div className="hod-exc-info-icon"><FaCalendarAlt aria-hidden="true" /></div>
            <div className="hod-exc-info-body">
              <div className="hod-exc-info-label">Exception Date</div>
              <div className="hod-exc-info-value">{formatDate(exc.exceptionDate)}</div>
            </div>
          </div>
          <div className="hod-exc-info">
            <div className="hod-exc-info-icon"><FaUser aria-hidden="true" /></div>
            <div className="hod-exc-info-body">
              <div className="hod-exc-info-label">{actionLabel}</div>
              <div className="hod-exc-info-value">{actionBy?.name || "N/A"}</div>
            </div>
          </div>
        </div>

        {exc.reason && (
          <div className="hod-exc-reason-block">
            <div className="hod-exc-reason-head">
              <FaInfoCircle aria-hidden="true" />
              <span>Reason</span>
            </div>
            <p className="hod-exc-reason-text">{exc.reason}</p>
          </div>
        )}

        {renderExceptionDetails(exc)}

        {type === "rejected" && exc.rejectionReason && (
          <div className="hod-exc-reason-block hod-exc-reason-block--danger">
            <div className="hod-exc-reason-head">
              <FaTimes aria-hidden="true" />
              <span>Rejection Reason</span>
            </div>
            <p className="hod-exc-reason-text">{exc.rejectionReason}</p>
          </div>
        )}

        {type === "withdrawn" && exc.withdrawalReason && (
          <div className="hod-exc-reason-block hod-exc-reason-block--neutral">
            <div className="hod-exc-reason-head">
              <FaUndo aria-hidden="true" />
              <span>Withdrawal Reason</span>
            </div>
            <p className="hod-exc-reason-text">{exc.withdrawalReason}</p>
          </div>
        )}

        <div className="hod-exc-footer">
          <div className="hod-exc-timestamp">
            <FaCalendarAlt aria-hidden="true" />
            <span>{statusLabel} At: <strong>{formatDateTime(actionAt)}</strong></span>
          </div>
          {exc.type === "CANCELLED" &&
            exc.status === "APPROVED" &&
            exc.slot_id &&
            !exc.reassignedExceptionId && (
              <div className="hod-exc-actions">
                <button
                  type="button"
                  onClick={() => openAssignSubstituteModal(exc)}
                  disabled={actionLoading}
                  className="hod-exc-btn"
                  style={{
                    background: "#eff6ff",
                    color: "#1d4ed8",
                    border: "1px solid #bfdbfe",
                  }}
                >
                  <FaUserPlus aria-hidden="true" />
                  <span>Assign Substitute</span>
                </button>
              </div>
            )}
        </div>
      </MotionDiv>
    );
  };

  return (
    <div
      className="container-fluid p-0"
      style={{
        minHeight: "100vh",
        paddingTop: "0.5rem",
        background: "linear-gradient(135deg, #f0f4f8 0%, #e8edf2 100%)",
      }}
    >
       {/* Breadcrumb - ABOVE Exception Approvals Banner */}
            <div
              style={{
                width: "auto",
                margin: "0 24px",
                paddingTop: 0,
                height: "auto",
              }}
            >
              <div style={{ width: "100%" }}>
                <Breadcrumb
                  items={[
                    { label: "Dashboard", path: "/hod/dashboard" },
                    { label: "Approvals" },
                  ]}
                />
              </div>
            </div>

        {/* ================= PAGE HEADER ================= */}
        <div className="page-header-compo">
        <PageHeader
          icon={FaExclamationTriangle}
          title="Approvals"
          subtitle="Teacher requests waiting for your decision"
        />

        <style>{`
          .page-header-compo {
            margin: 0 24px 24px 24px;
            margin-bottom: -1.5rem;
          }
          .hod-kpi-row {
            display: grid;
            grid-template-columns: minmax(0, 320px);
            gap: 1rem;
            padding: 1rem 1.25rem 0.25rem;
          }
          .hod-kpi-card {
            background: #ffffff;
            border: 1px solid #e2e8f0;
            border-radius: 14px;
            padding: 1rem 1.25rem;
          }
          .hod-kpi-label {
            font-size: 0.84rem;
            color: #64748b;
            font-weight: 500;
            margin-bottom: 0.35rem;
          }
          .hod-kpi-value {
            font-size: 1.65rem;
            font-weight: 800;
            color: #0f172a;
            line-height: 1.1;
          }
          .hod-toolbar-row {
            display: flex;
            flex-wrap: wrap;
            align-items: flex-end;
            gap: 0.85rem;
            padding: 0.85rem 1.25rem 1rem;
          }
          .hod-split-grid {
            display: grid;
            grid-template-columns: minmax(0, 1.35fr) minmax(300px, 0.95fr);
            gap: 1rem;
            align-items: start;
          }
          .hod-table-card, .hod-review-card {
            background: #ffffff;
            border: 1px solid #e2e8f0;
            border-radius: 14px;
            overflow: hidden;
            box-shadow: 0 2px 8px rgba(15, 23, 42, 0.04);
          }
          .hod-review-card {
            padding: 1.15rem 1.25rem;
            position: sticky;
            top: 84px;
          }
          .hod-table-row-active {
            background-color: #eff6ff !important;
          }
          @media (max-width: 991px) {
            .hod-kpi-row { grid-template-columns: 1fr; }
            .hod-split-grid { grid-template-columns: 1fr; }
            .hod-review-card { position: static; }
          }
        `}</style>
        </div>

      <div className="hod-exc-page">
        <div className="hod-exc-shell">
          {/* Top KPI Card */}
          <div className="hod-kpi-row">
            <div className="hod-kpi-card">
              <div className="hod-kpi-label">Waiting for you</div>
              <div className="hod-kpi-value">{pendingTotal}</div>
            </div>
          </div>

          {/* Unified Tabs + Search + Type Filter Bar */}
          <div className="hod-toolbar-row">
            <div className="d-flex gap-2" role="tablist" aria-label="Exception approvals tabs">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "pending"}
                onClick={() => {
                  setActiveTab("pending");
                  setCurrentPage(1);
                  setSelectedExceptionId(null);
                  setInlineRejectReason("");
                }}
                className="btn fw-semibold px-3 py-2"
                style={{
                  borderRadius: "10px",
                  ...(activeTab === "pending"
                    ? { background: "#2563eb", borderColor: "#2563eb", color: "#fff" }
                    : { background: "#fff", border: "1px solid #cbd5e1", color: "#334155" }),
                }}
              >
                Pending ({pendingTotal})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "history"}
                onClick={() => {
                  setActiveTab("history");
                  setCurrentPage(1);
                  setSelectedExceptionId(null);
                  setInlineRejectReason("");
                }}
                className="btn fw-semibold px-3 py-2"
                style={{
                  borderRadius: "10px",
                  ...(activeTab === "history"
                    ? { background: "#2563eb", borderColor: "#2563eb", color: "#fff" }
                    : { background: "#fff", border: "1px solid #cbd5e1", color: "#334155" }),
                }}
              >
                History
              </button>
            </div>

            <div className="hod-exc-field" style={{ flex: "1 1 260px" }}>
              <label className="hod-exc-label">
                <FaSearch aria-hidden="true" />
                Search teacher or subject
              </label>
              <input
                type="text"
                className="hod-exc-input"
                placeholder="Search teacher or subject..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <div className="hod-exc-field" style={{ minWidth: "185px" }}>
              <label className="hod-exc-label">Type</label>
              <CustomSelect
                value={searchType}
                onChange={(e) => setSearchType(e.target.value)}
                options={TYPE_OPTIONS}
                placeholder="All types"
                aria-label="Search by exception type"
              />
            </div>

            {activeTab === "history" && (
              <div className="hod-exc-field" style={{ minWidth: "165px" }}>
                <label className="hod-exc-label">Status</label>
                <CustomSelect
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setCurrentPage(1);
                  }}
                  options={STATUS_OPTIONS}
                  placeholder="All Status"
                  aria-label="Filter by status"
                />
              </div>
            )}

            {(searchQuery ||
              searchType ||
              (activeTab === "history" && statusFilter) ||
              typeFilter) && (
              <MotionButton
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                onClick={handleClearFilters}
                className="hod-exc-clear-btn"
                type="button"
              >
                Clear
              </MotionButton>
            )}
          </div>

          <div className="hod-exc-content">
            {error && (
              <div
                className="alert alert-danger d-flex align-items-center justify-content-between gap-3 mb-3"
                role="alert"
                style={{ borderRadius: "12px" }}
              >
                <div className="d-flex align-items-center gap-2">
                  <FaExclamationTriangle aria-hidden="true" />
                  <span>{error.message || "Failed to load exception requests."}</span>
                </div>
                <button
                  type="button"
                  onClick={activeTab === "pending" ? fetchPending : fetchHistory}
                  className="btn btn-sm btn-outline-danger fw-semibold"
                >
                  Retry
                </button>
              </div>
            )}

            {(() => {
              const historyList = [
                ...history.approved,
                ...history.rejected,
                ...history.withdrawn,
              ].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

              const currentList = activeTab === "pending" ? pendingRequests : historyList;
              const selectedException =
                currentList.find((e) => e._id === selectedExceptionId) ||
                currentList[0] ||
                null;

              if (loading) {
                return (
                  <div className="hod-exc-loading">
                    <Loading
                      size="md"
                      text={
                        activeTab === "pending"
                          ? "Loading pending requests..."
                          : "Loading history..."
                      }
                    />
                  </div>
                );
              }

              if (currentList.length === 0) {
                return (
                  <div className="hod-exc-empty">
                    <div className="hod-exc-empty-card">
                      <div
                        className={
                          activeTab === "pending"
                            ? "hod-exc-empty-icon"
                            : "hod-exc-empty-history-icon"
                        }
                        aria-hidden="true"
                      >
                        {activeTab === "pending" ? <FaCheck /> : <FaExclamationTriangle />}
                      </div>
                      <h5 className="hod-exc-empty-title">
                        {activeTab === "pending" ? "You're All Caught Up!" : "No History Yet"}
                      </h5>
                      <p className="hod-exc-empty-text">
                        {activeTab === "pending"
                          ? "No pending exception requests at the moment."
                          : "Approved, rejected, and withdrawn exceptions will appear here."}
                      </p>
                    </div>
                  </div>
                );
              }

              const subjectOrScope = (exc) =>
                exc.slot_id?.subject_id?.name ||
                exc.extraSlot?.subject_id?.name ||
                (!exc.slot_id && ["HOLIDAY", "EXAM", "SPECIAL_EVENT"].includes(exc.type)
                  ? "All classes"
                  : exc.timetable_id?.name || "");

              return (
                <>
                  <div className="hod-split-grid">
                    {/* Left: Requests Table */}
                    <div>
                      <div className="hod-table-card">
                        <div className="table-responsive">
                          <table className="table table-hover align-middle mb-0">
                            <thead style={{ background: "#f8fafc" }}>
                              <tr>
                                <th className="py-3 px-3 text-muted small fw-bold">Teacher</th>
                                <th className="py-3 px-3 text-muted small fw-bold">Request</th>
                                <th className="py-3 px-3 text-muted small fw-bold">Class date</th>
                                {activeTab === "history" && (
                                  <th className="py-3 px-3 text-muted small fw-bold">Status</th>
                                )}
                                <th className="py-3 px-3 text-end text-muted small fw-bold"></th>
                              </tr>
                            </thead>
                            <tbody>
                              {currentList.map((exc) => {
                                const isSelected = selectedException?._id === exc._id;
                                const shortType = SHORT_TYPE_LABELS[exc.type] || exc.type;
                                const subj = subjectOrScope(exc);
                                const statusColor =
                                  STATUS_COLORS[exc.status] || STATUS_COLORS.PENDING;
                                return (
                                  <tr
                                    key={exc._id}
                                    onClick={() => selectExceptionForReview(exc._id)}
                                    className={isSelected ? "hod-table-row-active" : ""}
                                    style={{ cursor: "pointer" }}
                                  >
                                    <td className="py-3 px-3 text-dark fw-medium">
                                      {exc.createdBy?.name || "Unknown Teacher"}
                                    </td>
                                    <td className="py-3 px-3 text-dark">
                                      {[shortType, subj].filter(Boolean).join(" · ")}
                                    </td>
                                    <td className="py-3 px-3 text-nowrap text-dark">
                                      {formatShortDate(exc.exceptionDate)}
                                    </td>
                                    {activeTab === "history" && (
                                      <td className="py-3 px-3 text-nowrap">
                                        <span
                                          className="badge"
                                          style={{
                                            backgroundColor: statusColor.bg,
                                            color: statusColor.text,
                                            border: `1px solid ${statusColor.border}`,
                                          }}
                                        >
                                          {exc.status}
                                        </span>
                                      </td>
                                    )}
                                    <td className="py-3 px-3 text-end text-nowrap">
                                      <div className="d-inline-flex gap-2">
                                        {activeTab === "history" &&
                                          exc.type === "CANCELLED" &&
                                          exc.status === "APPROVED" &&
                                          exc.slot_id &&
                                          !exc.reassignedExceptionId && (
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                openAssignSubstituteModal(exc);
                                              }}
                                              disabled={actionLoading}
                                              className="btn btn-sm btn-outline-primary fw-semibold px-2"
                                              style={{ borderRadius: "8px" }}
                                            >
                                              <FaUserPlus className="me-1" />
                                              Assign Substitute
                                            </button>
                                          )}
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            selectExceptionForReview(exc._id);
                                          }}
                                          className="btn btn-sm btn-light border fw-semibold px-3"
                                          style={{ borderRadius: "8px" }}
                                        >
                                          {activeTab === "pending" ? "Review" : "View"}
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                      <Pagination
                        page={currentPage}
                        totalPages={totalPages}
                        setPage={setCurrentPage}
                      />
                    </div>

                    {/* Right: Review / Decision Panel */}
                    {selectedException && (
                      <div className="hod-review-card" ref={reviewPanelRef}>
                        <div className="mb-3">
                          {selectedException.status === "PENDING" ? (
                            <div
                              className="px-3 py-1 rounded-pill small fw-semibold d-inline-flex align-items-center gap-2"
                              style={{
                                background: "#fef3c7",
                                color: "#92400e",
                                width: "100%",
                              }}
                            >
                              <span>•</span>
                              <span>Needs your decision</span>
                            </div>
                          ) : (
                            <div
                              className="px-3 py-1 rounded-pill small fw-semibold d-inline-flex align-items-center gap-2"
                              style={{
                                background: (STATUS_COLORS[selectedException.status] || STATUS_COLORS.PENDING).bg,
                                color: (STATUS_COLORS[selectedException.status] || STATUS_COLORS.PENDING).text,
                                width: "100%",
                              }}
                            >
                              <span>{selectedException.status}</span>
                            </div>
                          )}
                        </div>

                        <h5 className="fw-bold text-dark mb-1">
                          {[
                            EXCEPTION_TYPES[selectedException.type] || selectedException.type,
                            subjectOrScope(selectedException),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </h5>

                        <div className="small text-muted mb-1">
                          {formatLongDayDate(selectedException.exceptionDate)}
                          {(selectedException.slot_id?.startTime ||
                            selectedException.extraSlot?.startTime) &&
                            ` · ${
                              selectedException.slot_id?.startTime ||
                              selectedException.extraSlot?.startTime
                            }–${
                              selectedException.slot_id?.endTime ||
                              selectedException.extraSlot?.endTime
                            }`}
                        </div>
                        <div className="small text-dark fw-medium mb-3">
                          {selectedException.createdBy?.name || "Unknown Teacher"}
                          {selectedException.timetable_id?.name
                            ? ` · ${selectedException.timetable_id.name}`
                            : ""}
                        </div>

                        {selectedException.reason && (
                          <div
                            className="p-2 px-3 rounded mb-3 small text-dark"
                            style={{
                              background: "#f8fafc",
                              border: "1px solid #e2e8f0",
                              fontStyle: "italic",
                            }}
                          >
                            &ldquo;{selectedException.reason}&rdquo;
                          </div>
                        )}

                        {renderExceptionDetails(selectedException, {
                          showActionBy: selectedException.status !== "PENDING",
                        })}

                        {selectedException.status === "PENDING" &&
                          selectedException.type === "CANCELLED" && (
                            <div
                              className="p-2 px-3 rounded small mb-3 mt-2"
                              style={{
                                background: "#eff6ff",
                                border: "1px solid #bfdbfe",
                                color: "#1e40af",
                              }}
                            >
                              If approved, this class is cancelled. You can then assign a substitute.
                            </div>
                          )}

                        {selectedException.status === "PENDING" &&
                          selectedException.type === "HOLIDAY" &&
                          !selectedException.slot_id && (
                            <div
                              className="p-2 px-3 rounded small mb-3 mt-2"
                              style={{
                                background: "#fef3c7",
                                border: "1px solid #fde68a",
                                color: "#92400e",
                              }}
                            >
                              Full-Day Holiday: affects ALL teachers &amp; classes in this timetable and blocks attendance.
                            </div>
                          )}

                        {selectedException.status === "REJECTED" &&
                          selectedException.rejectionReason && (
                            <div className="alert alert-danger py-2 px-3 small mt-2">
                              <strong>Rejection Reason:</strong>{" "}
                              {selectedException.rejectionReason}
                            </div>
                          )}

                        {selectedException.status === "WITHDRAWN" &&
                          selectedException.withdrawalReason && (
                            <div className="alert alert-secondary py-2 px-3 small mt-2">
                              <strong>Withdrawal Reason:</strong>{" "}
                              {selectedException.withdrawalReason}
                            </div>
                          )}

                        {selectedException.status === "PENDING" ? (
                          <div className="mt-3">
                            <label className="form-label small fw-semibold text-muted mb-1">
                              Rejection reason (only to reject)
                            </label>
                            <textarea
                              ref={inlineRejectRef}
                              className="form-control mb-3"
                              rows="2"
                              placeholder="Enter reason if rejecting..."
                              value={inlineRejectReason}
                              onChange={(e) => setInlineRejectReason(e.target.value)}
                              style={{
                                borderRadius: "10px",
                                border: "1px solid #cbd5e1",
                              }}
                            />
                            <div className="d-flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => openApproveModal(selectedException._id)}
                                disabled={actionLoading}
                                className="btn fw-bold text-white px-4"
                                style={{
                                  background: "#2563eb",
                                  borderRadius: "10px",
                                }}
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleReject(
                                    selectedException._id,
                                    inlineRejectReason,
                                  )
                                }
                                disabled={actionLoading}
                                className="btn btn-light border fw-semibold px-3"
                                style={{ borderRadius: "10px" }}
                              >
                                Reject
                              </button>
                            </div>
                          </div>
                        ) : (
                          selectedException.type === "CANCELLED" &&
                          selectedException.status === "APPROVED" &&
                          selectedException.slot_id &&
                          !selectedException.reassignedExceptionId && (
                            <div className="mt-3">
                              <button
                                type="button"
                                onClick={() =>
                                  openAssignSubstituteModal(selectedException)
                                }
                                disabled={actionLoading}
                                className="btn btn-outline-primary fw-semibold px-3"
                                style={{ borderRadius: "10px" }}
                              >
                                <FaUserPlus className="me-1" />
                                Assign Substitute
                              </button>
                            </div>
                          )
                        )}
                      </div>
                    )}
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      </div>

      {/* Approve Confirmation Modal */}
      <AnimatePresence>
        {approveModal.isOpen && (
          <MotionDiv
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="modal show d-block"
            tabIndex="-1"
            style={{ background: "rgba(0,0,0,0.6)", backdropFilter: "blur(4px)" }}
          >
            <MotionDiv
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              className="modal-dialog modal-dialog-centered"
              style={{ maxWidth: "500px" }}
            >
              <div
                className="modal-content border-0 shadow-lg"
                style={{ borderRadius: "16px", overflow: "hidden" }}
              >
                <div
                  className="modal-header border-0 text-white p-3"
                  style={{
                    background:
                      "linear-gradient(135deg, #10b981 0%, #059669 100%)",
                  }}
                >
                  <h5 className="modal-title fw-bold mb-0">Approve Exception Request</h5>
                  <button
                    type="button"
                    className="btn-close btn-close-white opacity-75"
                    onClick={() =>
                      setApproveModal({ isOpen: false, exceptionId: null })
                    }
                    style={{ filter: "brightness(0) invert(1)" }}
                  />
                </div>
                <div className="modal-body p-4" style={{ background: "#f8fafc" }}>
                  <div
                    className="alert alert-info border-0 mb-3"
                    style={{
                      background: "#d1fae5",
                      borderRadius: "10px",
                      color: "#065f46",
                    }}
                  >
                    <FaInfoCircle className="me-2" />
                    This action will notify all affected teachers and students.
                  </div>
                  {(() => {
                    const exc = pendingRequests.find(
                      (e) => e._id === approveModal.exceptionId,
                    );
                    if (!exc) return null;
                    const isFullDayHoliday = exc.type === "HOLIDAY" && !exc.slot_id;
                    return (
                      <>
                        {isFullDayHoliday && (
                          <div
                            className="alert alert-warning border-0 mb-3"
                            style={{
                              background: "#fef3c7",
                              borderRadius: "10px",
                              color: "#92400e",
                              fontWeight: 500,
                            }}
                          >
                            <FaExclamationTriangle className="me-2" />
                            Full-Day Holiday Warning: Approving this will mark the entire day as a Holiday for ALL teachers and classes in{" "}
                            <strong>{exc.timetable_id?.name || "this timetable"}</strong> and block attendance.
                          </div>
                        )}
                        <div className="small text-muted">
                          <div className="mb-2">
                            <strong>Date:</strong>{" "}
                            {exc.exceptionDate
                              ? new Date(exc.exceptionDate).toLocaleDateString(
                                  "en-US",
                                  {
                                    weekday: "long",
                                    month: "short",
                                    day: "numeric",
                                  },
                                )
                              : "N/A"}
                          </div>
                          <div className="mb-2">
                            <strong>Type:</strong>{" "}
                            {EXCEPTION_TYPES[exc.type] || exc.type}
                          </div>
                          <div className="mb-2">
                            <strong>Scope:</strong>{" "}
                            {exc.slot_id
                              ? `${exc.slot_id.day || ""} ${exc.slot_id.startTime || ""}-${exc.slot_id.endTime || ""} (${exc.slot_id.subject_id?.name || "Class Slot"})`
                              : "Full-Day (All Classes & Teachers)"}
                          </div>
                          <div className="mb-2">
                            <strong>Teacher:</strong>{" "}
                            {exc.createdBy?.name || "Unknown"}
                          </div>
                          <div className="mb-2">
                            <strong>Reason:</strong> {exc.reason}
                          </div>
                        </div>
                      </>
                    );
                  })()}
                </div>
                <div
                  className="modal-footer border-0 d-flex gap-2 p-3"
                  style={{ background: "white" }}
                >
                  <button
                    onClick={() =>
                      setApproveModal({ isOpen: false, exceptionId: null })
                    }
                    disabled={actionLoading}
                    className="btn px-4 py-2 fw-medium"
                    style={{
                      background: "#f1f5f9",
                      border: "1px solid #e2e8f0",
                      color: "#64748b",
                      borderRadius: "8px",
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleApprove}
                    disabled={actionLoading}
                    className="btn px-4 py-2 fw-bold text-white"
                    style={{
                      background:
                        "linear-gradient(135deg, #10b981 0%, #059669 100%)",
                      borderRadius: "8px",
                      boxShadow: "0 2px 8px rgba(16, 185, 129, 0.3)",
                      opacity: actionLoading ? 0.7 : 1,
                    }}
                  >
                    <FaCheck className="me-1" />
                    {actionLoading ? "Approving..." : "Confirm Approve"}
                  </button>
                </div>
              </div>
            </MotionDiv>
          </MotionDiv>
        )}
      </AnimatePresence>

      {/* Assign Substitute Modal */}
      <AnimatePresence>
        {assignModal.isOpen && (
          <MotionDiv
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="modal show d-block"
            tabIndex="-1"
            style={{ background: "rgba(0,0,0,0.6)", backdropFilter: "blur(4px)" }}
          >
            <MotionDiv
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              className="modal-dialog modal-dialog-centered"
              style={{ maxWidth: "520px" }}
            >
              <div
                className="modal-content border-0 shadow-lg"
                style={{ borderRadius: "16px", overflow: "hidden" }}
              >
                <div
                  className="modal-header border-0 text-white p-3"
                  style={{
                    background: "linear-gradient(135deg, #1d4ed8 0%, #1e40af 100%)",
                  }}
                >
                  <h5 className="modal-title fw-bold mb-0">
                    Assign Substitute Teacher
                  </h5>
                  <button
                    type="button"
                    className="btn-close btn-close-white opacity-75"
                    onClick={() =>
                      setAssignModal({
                        isOpen: false,
                        exception: null,
                        substituteTeacher: "",
                        reason: "",
                      })
                    }
                    style={{ filter: "brightness(0) invert(1)" }}
                  />
                </div>
                <div className="modal-body p-4" style={{ background: "#f8fafc" }}>
                  <div className="small text-muted mb-3">
                    <div>
                      <strong>Date:</strong>{" "}
                      {formatDate(assignModal.exception?.exceptionDate)}
                    </div>
                    <div>
                      <strong>Class:</strong>{" "}
                      {assignModal.exception?.slot_id?.subject_id?.name || "N/A"}{" "}
                      {assignModal.exception?.slot_id?.startTime
                        ? `(${assignModal.exception.slot_id.startTime} - ${assignModal.exception.slot_id.endTime})`
                        : ""}
                    </div>
                  </div>
                  <div className="mb-3">
                    <label className="form-label fw-bold text-dark mb-2">
                      Substitute Teacher <span className="text-danger">*</span>
                    </label>
                    <SearchableSelect
                      value={assignModal.substituteTeacher}
                      onChange={(e) =>
                        setAssignModal((prev) => ({
                          ...prev,
                          substituteTeacher: e.target.value,
                        }))
                      }
                      fetchOptions={fetchTeachersForSearch}
                      placeholder="Search teacher by name..."
                      aria-label="Select substitute teacher"
                    />
                  </div>
                  <div>
                    <label className="form-label fw-bold text-dark mb-2">
                      Note (Optional)
                    </label>
                    <input
                      type="text"
                      className="form-control"
                      placeholder="Optional note for substitute assignment..."
                      value={assignModal.reason}
                      onChange={(e) =>
                        setAssignModal((prev) => ({
                          ...prev,
                          reason: e.target.value,
                        }))
                      }
                    />
                  </div>
                </div>
                <div
                  className="modal-footer border-0 d-flex gap-2 p-3"
                  style={{ background: "white" }}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setAssignModal({
                        isOpen: false,
                        exception: null,
                        substituteTeacher: "",
                        reason: "",
                      })
                    }
                    disabled={actionLoading}
                    className="btn px-4 py-2 fw-medium"
                    style={{
                      background: "#f1f5f9",
                      border: "1px solid #e2e8f0",
                      color: "#64748b",
                      borderRadius: "8px",
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleAssignSubstitute}
                    disabled={actionLoading || !assignModal.substituteTeacher}
                    className="btn px-4 py-2 fw-bold text-white"
                    style={{
                      background: "linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)",
                      borderRadius: "8px",
                      opacity:
                        actionLoading || !assignModal.substituteTeacher ? 0.7 : 1,
                    }}
                  >
                    <FaUserPlus className="me-1" />
                    {actionLoading ? "Assigning..." : "Confirm Substitute"}
                  </button>
                </div>
              </div>
            </MotionDiv>
          </MotionDiv>
        )}
      </AnimatePresence>
    </div>
  );
}
