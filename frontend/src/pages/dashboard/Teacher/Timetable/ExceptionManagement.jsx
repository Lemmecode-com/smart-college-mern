import { useContext, useEffect, useState, useCallback } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { AuthContext } from "../../../../auth/AuthContext";
import api from "../../../../api/axios";
import Loading from "../../../../components/Loading";
import ApiError from "../../../../components/ApiError";
import Breadcrumb from "../../../../components/Breadcrumb";
import PageHeader from "../../../../components/PageHeader";
import { toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";

import {
  FaCalendarAlt,
  FaPlus,
  FaCheck,
  FaTimes,
  FaInfoCircle,
  FaExclamationTriangle,
  FaChevronLeft,
  FaChevronRight,
  FaUndo,
} from "react-icons/fa";
import { motion, AnimatePresence } from "framer-motion";
import { logger } from "../../../../utils/logger";

/**
 * Format a Date as YYYY-MM-DD using LOCAL date parts (not toISOString which uses UTC).
 */
const toLocalDateStr = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const IST_OFFSET_MS = 330 * 60 * 1000;

const toISTDateStr = (dateValue) => {
  if (!dateValue) return "";
  if (typeof dateValue === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateValue.trim())) {
    return dateValue.trim();
  }
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return "";
  const ist = new Date(d.getTime() + IST_OFFSET_MS);
  return `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, "0")}-${String(ist.getUTCDate()).padStart(2, "0")}`;
};

// Exception type display names
const EXCEPTION_TYPES = {
  HOLIDAY: "Holiday",
  CANCELLED: "Cancel",
  EXTRA: "Extra class",
  RESCHEDULED: "Reschedule",
  ROOM_CHANGE: "Room change",
  TEACHER_CHANGE: "Change teacher",
  SPECIAL_EVENT: "Special event",
  EXAM: "Exam",
};

const STATUS_TABS = [
  { key: "ALL", label: "All" },
  { key: "PENDING", label: "Waiting" },
  { key: "APPROVED", label: "Approved" },
  { key: "REJECTED", label: "Rejected" },
  { key: "WITHDRAWN", label: "Withdrawn" },
];

const STATUS_BADGE_META = {
  PENDING: { label: "Waiting for HOD", bg: "#fef3c7", text: "#92400e", border: "#fde68a", prefix: "•" },
  APPROVED: { label: "Approved", bg: "#dcfce7", text: "#166534", border: "#bbf7d0", prefix: "✓" },
  COMPLETED: { label: "Completed", bg: "#e0f2fe", text: "#075985", border: "#bae6fd", prefix: "✓" },
  REJECTED: { label: "Rejected", bg: "#fee2e2", text: "#991b1b", border: "#fecaca", prefix: "✕" },
  WITHDRAWN: { label: "Withdrawn", bg: "#f1f5f9", text: "#475569", border: "#cbd5e1", prefix: "↺" },
};

const formatShortDate = (dateStr) => {
  if (!dateStr) return "N/A";
  return new Date(dateStr).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  });
};

const buildRequestSummary = (exc) => {
  const typeLabel = EXCEPTION_TYPES[exc.type] || exc.type || "Request";
  const subj =
    exc.slot_id?.subject_id?.name ||
    exc.extraSlot?.subject_id?.name ||
    (!exc.slot_id && ["HOLIDAY", "EXAM", "SPECIAL_EVENT"].includes(exc.type)
      ? "all classes"
      : exc.timetable_id?.name || "");
  const time = exc.slot_id?.startTime || exc.extraSlot?.startTime || "";
  return [typeLabel, [subj, time].filter(Boolean).join(" ")].filter(Boolean).join(" · ");
};

// Status colors
const STATUS_COLORS = {
  PENDING: { bg: "#fef3c7", text: "#92400e", border: "#fde68a" },
  APPROVED: { bg: "#e0f2fe", text: "#075985", border: "#bae6fd" },
  REJECTED: { bg: "#fee2e2", text: "#991b1b", border: "#fecaca" },
  COMPLETED: { bg: "#f0f4f8", text: "#475569", border: "#cbd5e1" },
  WITHDRAWN: { bg: "#f1f5f9", text: "#475569", border: "#cbd5e1" },
};

const formatDate = (dateStr) => {
  if (!dateStr) return "N/A";
  return new Date(dateStr).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

const renderExceptionDetails = (exc, options = {}) => {
  const rows = [];

  if (!exc.slot_id && ["HOLIDAY", "EXAM", "SPECIAL_EVENT"].includes(exc.type)) {
    rows.push({
      label: "Scope",
      value:
        exc.type === "HOLIDAY"
          ? "Full-Day Holiday (All Classes & Teachers)"
          : "Full-Day (All Scheduled Classes)",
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
      label: "Substitute Assigned",
      value: exc.reassignedExceptionId.substituteTeacher.name,
    });
  }

  if (exc.slot_id?.subject_id?.name || exc.slot_id?.startTime) {
    const subj = exc.slot_id?.subject_id?.name ? `${exc.slot_id.subject_id.name} ` : "";
    const time =
      exc.slot_id?.startTime && exc.slot_id?.endTime
        ? `(${exc.slot_id.startTime} - ${exc.slot_id.endTime})`
        : "";
    rows.push({
      label: "Class Slot",
      value: `${subj}${time}`.trim(),
    });
  }

  if (exc.type === "EXTRA") {
    const startTime = exc.extraSlot?.startTime;
    const endTime = exc.extraSlot?.endTime;
    const room = exc.extraSlot?.room?.trim();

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
    <div className="mt-2">
      {rows.map((row) => (
        <div className="d-flex align-items-start mb-2" key={row.label}>
          <FaChevronRight className="me-2 mt-1" size={14} style={{ color: "#3b82f6" }} />
          <p className="small mb-0">
            <span className="fw-semibold">{row.label}: </span>
            {row.value}
          </p>
        </div>
      ))}
    </div>
  );
};

const MotionDiv = motion.div;
const MotionSpan = motion.span;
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

export default function ExceptionManagement() {
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();

  const [timetables, setTimetables] = useState([]);
  const [selectedTimetable, setSelectedTimetable] = useState("ALL");
  const [exceptions, setExceptions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [dateRange, setDateRange] = useState(() => {
    const istTodayStr = toISTDateStr(new Date());
    const [year, month] = istTodayStr.split("-").map(Number);
    const startOfMonth = new Date(year, month - 1, 1);
    const endOfMonth = new Date(year, month, 0);
    return {
      startDate: toLocalDateStr(startOfMonth),
      endDate: toLocalDateStr(endOfMonth),
    };
  });
  const [pendingCount, setPendingCount] = useState(0);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [viewException, setViewException] = useState(null);
  const [withdrawModal, setWithdrawModal] = useState({
    isOpen: false,
    exceptionId: null,
  });
  const [withdrawalReason, setWithdrawalReason] = useState("");
  const [withdrawLoading, setWithdrawLoading] = useState(false);

  /* ================= FETCH TIMETABLES ================= */
  const fetchTimetables = async () => {
    try {
      const res = await api.get("/timetable");
      const timetablesList = res.data.timetables || [];
      setTimetables(timetablesList);
    } catch (err) {
      const errorMsg =
        err.response?.data?.message || "Failed to load timetables";
      setError({
        message: errorMsg,
        statusCode: err.response?.status,
        errorCode: err.response?.data?.code,
      });
      setLoading(false);
      logger.error("Failed to fetch timetables:", err);
    }
  };

  /* ================= FETCH EXCEPTIONS ================= */
  const fetchExceptions = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const res = await api.get("/timetable/exceptions/my", {
        params: { limit: 100 },
      });
      const responseData = res.data?.data || res.data || {};
      const allMine = responseData.exceptions || [];

      const exceptionsList = allMine.filter((exc) => {
        if (selectedTimetable && selectedTimetable !== "ALL") {
          const excTtId = String(exc.timetable_id?._id || exc.timetable_id || "");
          if (excTtId !== String(selectedTimetable._id)) return false;
        }
        if (!exc.exceptionDate) return true;
        const dateStr = toISTDateStr(exc.exceptionDate);
        return dateStr >= dateRange.startDate && dateStr <= dateRange.endDate;
      });

      setExceptions(exceptionsList);

      const pending =
        exceptionsList.filter((e) => e.status === "PENDING").length || 0;
      setPendingCount(pending);
    } catch (err) {
      const errorMsg =
        err.response?.data?.message || "Failed to load exceptions";
      setError({ message: errorMsg, statusCode: err.response?.status, errorCode: err.response?.data?.code });
    } finally {
      setLoading(false);
    }
  }, [selectedTimetable, dateRange]);

  useEffect(() => {
    fetchTimetables();
  }, []);

  useEffect(() => {
    fetchExceptions();
  }, [selectedTimetable, dateRange, fetchExceptions]);

  /* ================= WITHDRAW EXCEPTION ================= */
  const openWithdrawModal = (exceptionId) => {
    setWithdrawModal({ isOpen: true, exceptionId });
    setWithdrawalReason("");
  };

  const handleConfirmWithdraw = async () => {
    if (!withdrawModal.exceptionId) return;

    setWithdrawLoading(true);
    try {
      await api.put(`/timetable/exceptions/${withdrawModal.exceptionId}/withdraw`, {
        withdrawalReason: withdrawalReason.trim() || "No reason provided",
      });
      toast.success("Exception request withdrawn successfully", {
        position: "top-right",
        autoClose: 3000,
      });
      setWithdrawModal({ isOpen: false, exceptionId: null });
      setWithdrawalReason("");
      fetchExceptions();
    } catch (err) {
      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      const isAuthError =
        statusCode === 401 ||
        (errorCode && AUTH_ERROR_CODES.has(errorCode));
      if (!isAuthError) {
        toast.error(err.response?.data?.message || "Failed to withdraw exception", {
          position: "top-right",
          autoClose: 5000,
        });
      }
    } finally {
      setWithdrawLoading(false);
    }
  };

  /* ================= NAVIGATION ================= */
  const goToPreviousMonth = () => {
    const start = new Date(dateRange.startDate.replace(/-/g, "/"));
    start.setMonth(start.getMonth() - 1);
    const end = new Date(start.getFullYear(), start.getMonth() + 1, 0);
    setDateRange({
      startDate: toLocalDateStr(start),
      endDate: toLocalDateStr(end),
    });
  };

  const goToNextMonth = () => {
    const start = new Date(dateRange.startDate.replace(/-/g, "/"));
    start.setMonth(start.getMonth() + 1);
    const end = new Date(start.getFullYear(), start.getMonth() + 1, 0);
    setDateRange({
      startDate: toLocalDateStr(start),
      endDate: toLocalDateStr(end),
    });
  };

  /* ================= SECURITY ================= */
  if (!user) return <Navigate to="/login" />;
  if (!["TEACHER", "HOD", "COLLEGE_ADMIN", "PRINCIPAL"].includes(user.role)) {
    return <Navigate to="/dashboard" />;
  }

  const dashboardPath =
    user.role === "HOD"
      ? "/hod/dashboard"
      : user.role === "COLLEGE_ADMIN"
        ? "/dashboard"
        : user.role === "PRINCIPAL"
          ? "/dashboard/principal"
          : "/teacher/dashboard";

  const pageTitle = user.role === "HOD" ? "My Entries" : "My Requests";

  /* ================= LOADING ================= */
if (loading && exceptions.length === 0 && !error) {
  return (
    <div className="parent-portal-wrapper">
      <div
        className="parent-portal-container parent-loading-container"
        style={{ minHeight: "70vh" }}
      >
        <Loading
          size="md"
          color="primary"
          text="Loading Exceptions..."
        />
      </div>
    </div>
  );
}

  /* ================= ERROR STATE ================= */
  if (error && exceptions.length === 0) {
    return (
      <ApiError
        title="Exception Loading Error"
        message={error.message}
        statusCode={error.statusCode}
        errorCode={error.errorCode}
        onRetry={fetchExceptions}
        onGoBack={() => navigate(dashboardPath)}
      />
    );
  }

  return (
    <div className="container-fluid p-0 exception-management-page">
            {/* ================= BREADCRUMB ================= */}   
                      <div
                  style={{
                    width: "97%",
                    margin: "0 auto",
                    paddingTop: 0,
                  }}
                >
                  <div style={{ width: "100%" }}>
                    <Breadcrumb
                      items={[
                        { label: "Dashboard", path: dashboardPath },
                        { label: pageTitle },
                      ]}
                    />
                  </div>
                </div>

      <PageHeader
        icon={FaExclamationTriangle}
        title={pageTitle}
        subtitle="Newest first"
        className="exception-page-header"
        actions={
          <div className="exception-header-actions">
            {pendingCount > 0 && (
              <MotionSpan
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                className="exception-pending-count"
              >
                <FaExclamationTriangle />
                {pendingCount} Waiting
              </MotionSpan>
            )}
            <MotionButton
              type="button"
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => navigate("/timetable/create/exceptions")}
              className="exception-add-button"
              style={{
                background: "#ffffff",
                color: "#0f3a4a",
                borderColor: "#ffffff",
              }}
            >
              <FaPlus /> <span>New Request</span>
            </MotionButton>
          </div>
        }
      />

      <div className="exception-controls-panel">
          <div className="exception-controls">
            {/* Status Filter Pills */}
            <div className="d-flex flex-wrap gap-2" role="group" aria-label="Filter by status">
              {STATUS_TABS.map((tab) => {
                const isActive = statusFilter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setStatusFilter(tab.key)}
                    className={`btn btn-sm fw-semibold px-3 py-2 ${
                      isActive ? "btn-primary" : "btn-outline-secondary"
                    }`}
                    style={{
                      borderRadius: "10px",
                      ...(isActive
                        ? { background: "#2563eb", borderColor: "#2563eb", color: "#fff" }
                        : { background: "#fff", borderColor: "#cbd5e1", color: "#334155" }),
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="exception-filter-right">
              {/* Date Navigation */}
              <div className="exception-date-navigation">
                <MotionButton
                  type="button"
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.95 }}
                  onClick={goToPreviousMonth}
                  className="exception-month-button"
                  aria-label="Previous month"
                >
                  <FaChevronLeft />
                </MotionButton>
                <span className="exception-month-label">
                  {new Date(dateRange.startDate.replace(/-/g, "/")).toLocaleDateString("en-US", {
                    month: "long",
                    year: "numeric",
                  })}
                </span>
                <MotionButton
                  type="button"
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.95 }}
                  onClick={goToNextMonth}
                  className="exception-month-button"
                  aria-label="Next month"
                >
                  <FaChevronRight />
                </MotionButton>
              </div>

              {/* Timetable Selector */}
              <div className="exception-timetable-selector">
                <label className="exception-timetable-label" htmlFor="exception-timetable">
                  <FaCalendarAlt />
                  Timetable
                </label>
                <select
                  id="exception-timetable"
                  className="form-select exception-timetable-select"
                  value={selectedTimetable === "ALL" ? "ALL" : selectedTimetable?._id || "ALL"}
                  onChange={(e) => {
                    if (e.target.value === "ALL") {
                      setSelectedTimetable("ALL");
                    } else {
                      const tt = timetables.find((t) => t._id === e.target.value);
                      setSelectedTimetable(tt || "ALL");
                    }
                  }}
                >
                  <option value="ALL">All My Requests (All Timetables)</option>
                  {timetables.map((tt) => (
                    <option key={tt._id} value={tt._id}>
                      {tt.name} (Sem {tt.semester})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
      </div>

<style>{`
.exception-management-page {
  min-height: 100vh;
  padding: 0.5rem 0 1.5rem;
  background: linear-gradient(135deg, #f8fafc 0%, #edf4f6 100%);
}
.exception-page-header {
  margin: 0 16px 16px !important;
}
.exception-header-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 10px;
}
.exception-pending-count {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 10px 13px;
  border: 1px solid rgba(251, 191, 36, 0.35);
  border-radius: 10px;
  background: rgba(251, 191, 36, 0.16);
  color: #ffdf83;
  font-size: 0.84rem;
  font-weight: 700;
  white-space: nowrap;
}
.exception-add-button,
.exception-empty-add-button {
  min-height: 44px;
  padding: 0.65rem 1rem;
  border: 1px solid rgba(255, 255, 255, 0.24);
  border-radius: 10px;
  background: linear-gradient(135deg, #1685a2 0%, #116b80 100%);
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  font-size: 0.9rem;
  font-weight: 700;
  box-shadow: 0 4px 12px rgba(4, 33, 45, 0.18);
  cursor: pointer;
  transition: transform 0.2s ease, box-shadow 0.2s ease;
}
.exception-add-button:hover,
.exception-empty-add-button:hover {
  color: #ffffff;
  box-shadow: 0 7px 16px rgba(4, 33, 45, 0.24);
}
.exception-add-button:focus-visible,
.exception-empty-add-button:focus-visible,
.exception-month-button:focus-visible,
.exception-timetable-select:focus-visible {
  outline: 3px solid #60a5fa;
  outline-offset: 3px;
}
.exception-controls-panel {
  margin: 0 16px 18px;
  padding: 16px 18px;
  border: 1px solid #e1e9ed;
  border-radius: 15px;
  background: #ffffff;
  box-shadow: 0 5px 18px rgba(15, 58, 74, 0.06);
}
.exception-controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 16px 24px;
}
.exception-filter-right {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  min-width: 0;
}
.exception-timetable-selector {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.exception-timetable-label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: #415866;
  font-size: 0.87rem;
  font-weight: 700;
  white-space: nowrap;
}
.exception-timetable-label svg {
  color: #17637b;
}
.exception-timetable-select {
  width: min(360px, 52vw);
  min-width: 240px;
  min-height: 44px;
  border: 1px solid #dce6eb;
  border-radius: 10px;
  background-color: #f8fafb;
  color: #263f4a;
  font-size: 0.9rem;
  font-weight: 600;
  box-shadow: none;
}
.exception-timetable-select:focus {
  border-color: #5b9aad;
  box-shadow: 0 0 0 3px rgba(22, 99, 123, 0.12);
}
.exception-date-navigation {
  display: grid;
  grid-template-columns: 42px minmax(160px, auto) 42px;
  align-items: center;
  gap: 9px;
}
.exception-month-button {
  width: 42px;
  height: 42px;
  padding: 0;
  border: 1px solid #dce6eb;
  border-radius: 10px;
  background: #f8fafb;
  color: #164e63;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background 0.2s ease, border-color 0.2s ease;
}
.exception-month-button:hover {
  border-color: #b7d0d9;
  background: #edf5f7;
}
.exception-month-label {
  min-height: 42px;
  padding: 0 16px;
  border: 1px solid #dce6eb;
  border-radius: 10px;
  background: #f8fafb;
  color: #234452;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0.94rem;
  font-weight: 700;
  white-space: nowrap;
}
.exception-list-container {
  padding: 0 16px 16px;
}
.exception-empty-state {
  width: 100%;
  min-height: 330px;
  margin: 0 auto;
  padding: 3rem 2rem;
  border: 1px solid #e1e9ed !important;
  border-radius: 18px;
  background: linear-gradient(145deg, #ffffff 0%, #f9fbfc 100%);
  box-shadow: 0 8px 26px rgba(15, 58, 74, 0.07);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
}
.exception-empty-icon {
  width: 76px;
  height: 76px;
  margin-bottom: 1.25rem;
  border: 1px solid #d6e8ed;
  border-radius: 22px;
  background: linear-gradient(145deg, #eaf5f7 0%, #dceef2 100%);
  color: #17637b;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 8px 18px rgba(22, 99, 123, 0.1);
}
.exception-empty-icon svg {
  width: 31px;
  height: 31px;
}
.exception-empty-title {
  margin-bottom: 0.55rem;
  color: #173c4a;
  font-size: 1.35rem;
  font-weight: 750;
  letter-spacing: -0.02em;
}
.exception-empty-description {
  max-width: 490px;
  margin: 0 0 1.5rem;
  color: #647783;
  font-size: 0.96rem;
  line-height: 1.6;
}
.exception-empty-add-button {
  min-width: 190px;
  border: 0;
  background: linear-gradient(135deg, #1a7188 0%, #125569 100%);
}
.exception-empty-back-button {
  min-height: 44px;
  padding: 0.65rem 1rem;
  border: 1px solid #d7e3e8;
  border-radius: 10px;
  background: #f4f8fa;
  color: #315564;
  font-weight: 700;
}
.exception-card-column {
  display: flex;
}
.exception-card {
  width: 100%;
  height: 100%;
  border: 1px solid #e1e9ed !important;
  border-radius: 14px !important;
  box-shadow: 0 4px 14px rgba(15, 58, 74, 0.055);
}
.exception-card-body {
  padding: 1.15rem !important;
}
@media (max-width: 991px) {
  .exception-controls {
    flex-direction: column;
    align-items: stretch;
  }
  .exception-filter-right {
    width: 100%;
    justify-content: space-between;
  }
  .exception-timetable-selector {
    flex: 1 1 240px;
  }
  .exception-timetable-select {
    flex: 1;
    width: 100%;
    min-width: 0;
  }
  .exception-date-navigation {
    align-self: flex-start;
  }
}
@media (max-width: 575px) {
  .exception-page-header {
    margin: 0 10px 12px !important;
  }
  .exception-header-actions {
    justify-content: space-between;
    width: 100%;
  }
  .exception-add-button {
    flex: 1;
  }
  .exception-controls-panel {
    margin: 0 10px 14px;
    padding: 14px;
  }
  .exception-controls {
    gap: 14px;
  }
  .exception-filter-right {
    flex-direction: column;
    align-items: stretch;
  }
  .exception-timetable-selector {
    flex-direction: column;
    align-items: stretch;
    gap: 7px;
    flex: none;
  }
  .exception-timetable-select {
    width: 100%;
  }
  .exception-date-navigation {
    width: 100%;
    grid-template-columns: 42px minmax(0, 1fr) 42px;
  }
  .exception-list-container {
    padding: 0 10px 12px;
  }
  .exception-empty-state {
    min-height: 300px;
    padding: 2rem 1.25rem;
  }
  .exception-empty-title {
    font-size: 1.2rem;
  }
  .exception-empty-description {
    font-size: 0.9rem;
  }
  .exception-card-body {
    padding: 1rem !important;
  }
}
`}</style>


      {/* ================= EXCEPTIONS LIST ================= */}
      <div className="exception-list-container">
        {error && (
          <div
            className="alert alert-danger d-flex align-items-center justify-content-between gap-3 mb-3"
            role="alert"
            style={{ borderRadius: "12px" }}
          >
            <div className="d-flex align-items-center gap-2">
              <FaExclamationTriangle aria-hidden="true" />
              <span>{error.message || "Failed to load exceptions."}</span>
            </div>
            <button
              type="button"
              onClick={fetchExceptions}
              className="btn btn-sm btn-outline-danger fw-semibold"
            >
              Retry
            </button>
          </div>
        )}

        {loading && (
          <div className="py-3 d-flex justify-content-center">
            <Loading size="sm" color="primary" text="Loading Exceptions..." />
          </div>
        )}

        {(() => {
          const visibleExceptions = exceptions.filter((exc) => {
            if (statusFilter === "ALL") return true;
            if (statusFilter === "APPROVED") {
              return exc.status === "APPROVED" || exc.status === "COMPLETED";
            }
            return exc.status === statusFilter;
          });

          if (visibleExceptions.length === 0) {
            return (
              <MotionDiv
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="card border-0 exception-empty-state"
              >
                <div className="exception-empty-icon">
                  <FaCalendarAlt />
                </div>
                <h5 className="exception-empty-title">
                  {selectedTimetable !== "ALL" && timetables.length === 0
                    ? "No Timetables Available"
                    : "No Requests Found"}
                </h5>
                <p className="exception-empty-description">
                  {selectedTimetable !== "ALL" && timetables.length === 0
                    ? "You don't have any timetables assigned. Please contact your administrator."
                    : "No requests match the selected month and filter."}
                </p>
                <MotionButton
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => navigate("/timetable/create/exceptions")}
                  className="exception-empty-add-button"
                >
                  <FaPlus className="me-1" /> New Request
                </MotionButton>
              </MotionDiv>
            );
          }

          return (
            <div
              className="card border-0"
              style={{
                borderRadius: "14px",
                border: "1px solid #e1e9ed",
                boxShadow: "0 4px 14px rgba(15, 58, 74, 0.055)",
                overflow: "hidden",
              }}
            >
              <div className="table-responsive">
                <table className="table table-hover align-middle mb-0">
                  <thead style={{ background: "#f8fafc" }}>
                    <tr>
                      <th className="py-3 px-4 text-muted small fw-bold">Request</th>
                      <th className="py-3 px-3 text-muted small fw-bold">Class date</th>
                      <th className="py-3 px-3 text-muted small fw-bold">Status</th>
                      <th className="py-3 px-4 text-end text-muted small fw-bold">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleExceptions.map((exc) => {
                      const badge = STATUS_BADGE_META[exc.status] || STATUS_BADGE_META.PENDING;
                      return (
                        <tr key={exc._id}>
                          <td className="py-3 px-4">
                            <div className="fw-semibold text-dark">
                              {buildRequestSummary(exc)}
                            </div>
                            {exc.reason && (
                              <div className="text-muted small text-truncate" style={{ maxWidth: "420px" }}>
                                {exc.reason}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 text-nowrap fw-medium text-dark">
                            {formatShortDate(exc.exceptionDate)}
                          </td>
                          <td className="py-3 px-3 text-nowrap">
                            <span
                              className="d-inline-flex align-items-center gap-1 px-2 py-1 fw-semibold"
                              style={{
                                backgroundColor: badge.bg,
                                color: badge.text,
                                border: `1px solid ${badge.border}`,
                                borderRadius: "999px",
                                fontSize: "0.78rem",
                              }}
                            >
                              <span>{badge.prefix}</span>
                              <span>{badge.label}</span>
                            </span>
                          </td>
                          <td className="py-3 px-4 text-end text-nowrap">
                            <div className="d-inline-flex gap-2">
                              {exc.status === "PENDING" && (
                                <button
                                  type="button"
                                  onClick={() => openWithdrawModal(exc._id)}
                                  className="btn btn-sm btn-outline-secondary fw-semibold px-3"
                                  style={{ borderRadius: "8px" }}
                                >
                                  Withdraw
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setViewException(exc)}
                                className="btn btn-sm btn-light border fw-semibold px-3"
                                style={{ borderRadius: "8px" }}
                              >
                                View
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
          );
        })()}
      </div>

      {/* ================= VIEW DETAILS MODAL ================= */}
      <AnimatePresence>
        {viewException && (
          <MotionDiv
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="modal show d-block"
            tabIndex="-1"
            style={{
              background: "rgba(0,0,0,0.6)",
              backdropFilter: "blur(4px)",
            }}
            onClick={() => setViewException(null)}
          >
            <MotionDiv
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="modal-dialog modal-dialog-centered"
              style={{ maxWidth: "560px" }}
              onClick={(e) => e.stopPropagation()}
            >
              <div
                className="modal-content border-0 shadow-lg"
                style={{ borderRadius: "16px", overflow: "hidden" }}
              >
                <div
                  className="modal-header border-0 text-white p-3"
                  style={{
                    background:
                      "linear-gradient(135deg, var(--sidebar-bg-gradient-start, #0f3a4a) 0%, var(--sidebar-bg-gradient-end, #0c2d3a) 100%)",
                  }}
                >
                  <h5 className="modal-title fw-bold mb-0">
                    {buildRequestSummary(viewException)}
                  </h5>
                  <button
                    type="button"
                    className="btn-close btn-close-white opacity-75"
                    onClick={() => setViewException(null)}
                    style={{ filter: "brightness(0) invert(1)" }}
                  />
                </div>
                <div className="modal-body p-4" style={{ background: "#f8fafc" }}>
                  <div className="mb-2 small">
                    <strong>Status:</strong>{" "}
                    {(STATUS_BADGE_META[viewException.status] || STATUS_BADGE_META.PENDING).label}
                  </div>
                  <div className="mb-2 small">
                    <strong>Date:</strong> {formatDate(viewException.exceptionDate)}
                  </div>
                  {viewException.timetable_id?.name && (
                    <div className="mb-2 small">
                      <strong>Timetable:</strong> {viewException.timetable_id.name}
                    </div>
                  )}
                  <div className="mb-2 small">
                    <strong>Reason:</strong> {viewException.reason || "N/A"}
                  </div>
                  {viewException.rejectionReason && (
                    <div className="alert alert-danger py-2 px-3 small mt-2">
                      <strong>Rejection Reason:</strong> {viewException.rejectionReason}
                    </div>
                  )}
                  {viewException.withdrawalReason && (
                    <div className="alert alert-secondary py-2 px-3 small mt-2">
                      <strong>Withdrawal Reason:</strong> {viewException.withdrawalReason}
                    </div>
                  )}
                  {renderExceptionDetails(viewException, { showActionBy: true })}
                </div>
                <div className="modal-footer border-0 p-3" style={{ background: "white" }}>
                  {viewException.status === "PENDING" && (
                    <button
                      type="button"
                      onClick={() => {
                        const id = viewException._id;
                        setViewException(null);
                        openWithdrawModal(id);
                      }}
                      className="btn btn-outline-warning fw-semibold px-3"
                      style={{ borderRadius: "8px" }}
                    >
                      Withdraw
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setViewException(null)}
                    className="btn btn-secondary px-4"
                    style={{ borderRadius: "8px" }}
                  >
                    Close
                  </button>
                </div>
              </div>
            </MotionDiv>
          </MotionDiv>
        )}
      </AnimatePresence>

      {/* ================= WITHDRAW MODAL ================= */}
      <AnimatePresence>
        {withdrawModal.isOpen && (
          <MotionDiv
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="modal show d-block"
            tabIndex="-1"
            style={{
              background: "rgba(0,0,0,0.6)",
              backdropFilter: "blur(4px)",
            }}
            onClick={() =>
              setWithdrawModal({ isOpen: false, exceptionId: null })
            }
          >
            <MotionDiv
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="modal-dialog modal-dialog-centered"
              style={{ maxWidth: "520px" }}
              onClick={(e) => e.stopPropagation()}
            >
              <div
                className="modal-content border-0 shadow-lg"
                style={{ borderRadius: "16px", overflow: "hidden" }}
              >
                <div
                  className="modal-header border-0 text-white p-3"
                  style={{
                    background:
                      "linear-gradient(135deg, var(--sidebar-bg-gradient-start, #0f3a4a) 0%, var(--sidebar-bg-gradient-end, #0c2d3a) 100%)",
                  }}
                >
                  <h5 className="modal-title fw-bold mb-0">
                    Withdraw Exception Request
                  </h5>
                  <button
                    type="button"
                    className="btn-close btn-close-white opacity-75"
                    onClick={() =>
                      setWithdrawModal({ isOpen: false, exceptionId: null })
                    }
                    style={{ filter: "brightness(0) invert(1)" }}
                  />
                </div>

                <div className="modal-body p-4" style={{ background: "#f8fafc" }}>
                  <div className="alert alert-info border-0 mb-3" style={{ background: "#eff6ff", color: "#1e40af" }}>
                    <FaInfoCircle className="me-2" />
                    Withdrawing removes this request from HOD pending approvals. Create a new exception request if corrections are needed.
                  </div>
                  <label className="form-label fw-bold text-dark mb-2">
                    Withdrawal Reason
                  </label>
                  <textarea
                    className="form-control border-0"
                    rows="4"
                    value={withdrawalReason}
                    onChange={(e) => setWithdrawalReason(e.target.value)}
                    placeholder="Optional: Explain why you are withdrawing this request..."
                    style={{
                      background: "white",
                      borderRadius: "10px",
                      padding: "1rem",
                      boxShadow: "0 1px 3px rgba(0, 0, 0, 0.05)",
                      border: "1px solid #e2e8f0",
                    }}
                  />
                </div>

                <div
                  className="modal-footer border-0 d-flex gap-2 p-3"
                  style={{ background: "white" }}
                >
                  <button
                    onClick={() =>
                      setWithdrawModal({ isOpen: false, exceptionId: null })
                    }
                    disabled={withdrawLoading}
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
                    onClick={handleConfirmWithdraw}
                    disabled={withdrawLoading}
                    className="btn px-4 py-2 fw-bold text-white"
                    style={{
                      background:
                        "linear-gradient(135deg, #f97316 0%, #ea580c 100%)",
                      borderRadius: "8px",
                      boxShadow: "0 2px 8px rgba(249, 115, 22, 0.3)",
                      opacity: withdrawLoading ? 0.7 : 1,
                    }}
                  >
                    {withdrawLoading ? (
                      <>
                        <span
                          className="spinner-border spinner-border-sm me-2"
                          role="status"
                          aria-hidden="true"
                        />
                        Withdrawing...
                      </>
                    ) : (
                      <>
                        <FaUndo className="me-1" /> Withdraw Request
                      </>
                    )}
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
