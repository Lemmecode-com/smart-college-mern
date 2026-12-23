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

// Exception type display names
const EXCEPTION_TYPES = {
  HOLIDAY: "Holiday",
  CANCELLED: "Cancelled Class",
  EXTRA: "Extra/Makup Class",
  RESCHEDULED: "Rescheduled Class",
  ROOM_CHANGE: "Room Change",
  TEACHER_CHANGE: "Teacher Change",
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
    const today = new Date();
    const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    const endOfMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0);
    return {
      startDate: toLocalDateStr(startOfMonth),
      endDate: toLocalDateStr(endOfMonth),
    };
  });
  const [pendingCount, setPendingCount] = useState(0);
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

      let exceptionsList = [];
      if (!selectedTimetable || selectedTimetable === "ALL") {
        const res = await api.get("/timetable/exceptions/my", {
          params: { limit: 100 },
        });
        const responseData = res.data?.data || res.data || {};
        const allMine = responseData.exceptions || [];
        exceptionsList = allMine.filter((exc) => {
          if (!exc.exceptionDate) return true;
          const d = new Date(exc.exceptionDate);
          const dateStr = toLocalDateStr(d);
          return dateStr >= dateRange.startDate && dateStr <= dateRange.endDate;
        });
      } else {
        const res = await api.get(
          `/timetable/${selectedTimetable._id}/exceptions`,
          {
            params: {
              startDate: dateRange.startDate,
              endDate: dateRange.endDate,
            },
          },
        );
        const responseData = res.data?.data || res.data || {};
        exceptionsList = responseData.exceptions || [];
      }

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
  if (!["TEACHER", "HOD"].includes(user.role)) {
    return <Navigate to="/dashboard" />;
  }

  /* ================= LOADING ================= */
if (loading && exceptions.length === 0) {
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
        onGoBack={() => navigate("/teacher/dashboard")}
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
                        { label: "Dashboard", path: "/teacher/dashboard" },
                        { label: "My Exceptions" },
                      ]}
                    />
                  </div>
                </div>

      <PageHeader
        icon={FaExclamationTriangle}
        title="Exception Management"
        subtitle="Manage holidays, cancellations, and special events"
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
                {pendingCount} Pending
              </MotionSpan>
            )}
            <MotionButton
              type="button"
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => navigate("/timetable/create/exceptions")}
              className="exception-add-button"
            >
              <FaPlus /> <span>Add Exception</span>
            </MotionButton>
          </div>
        }
      />

      <div className="exception-controls-panel">
          <div className="exception-controls">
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
                {new Date(dateRange.startDate).toLocaleDateString("en-US", {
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
    align-items: stretch;
  }
  .exception-timetable-select {
    flex: 1;
    width: auto;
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
  .exception-timetable-selector {
    flex-direction: column;
    align-items: stretch;
    gap: 7px;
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
        {exceptions.length === 0 ? (
          <MotionDiv
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="card border-0 exception-empty-state"
          >
            <div
              className="exception-empty-icon"
            >
              <FaCalendarAlt />
            </div>
            <h5 className="exception-empty-title">No Timetables Available</h5>
            <p className="exception-empty-description">
              You don't have any timetables assigned. Please contact your administrator.
            </p>
            <MotionButton
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => navigate("/teacher/dashboard")}
              className="exception-empty-back-button"
            >
              <FaChevronLeft className="me-1" /> Back to Dashboard
            </MotionButton>
          </MotionDiv>
        ) : exceptions.length === 0 ? (
          <MotionDiv
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="card border-0 exception-empty-state"
          >
            <div
              className="exception-empty-icon"
            >
              <FaCalendarAlt />
            </div>
            <h5 className="exception-empty-title">No Exceptions Found</h5>
            <p className="exception-empty-description">
              No holidays, cancellations, or special events for this period.
            </p>
            <MotionButton
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => navigate("/timetable/create/exceptions")}
              className="exception-empty-add-button"
            >
              <FaPlus className="me-1" /> Add First Exception
            </MotionButton>
          </MotionDiv>
        ) : (
          <div className="row g-3">
            {exceptions.map((exc, index) => {
              const statusColors =
                STATUS_COLORS[exc.status] || STATUS_COLORS.PENDING;

              return (
                <MotionDiv
                  className="col-12 col-md-6 exception-card-column"
                  key={exc._id}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: index * 0.03 }}
                >
                  <MotionDiv
                    whileHover={{ y: -2 }}
                    className="card exception-card"
                    style={{
                      borderRadius: "12px",
                      overflow: "hidden",
                      background: "white",
                      border: "1px solid #e2e8f0",
                      transition: "all 0.2s ease",
                    }}
                  >
                    {/* Status Indicator Bar */}
                    <div
                      style={{
                        height: "4px",
                        background: `linear-gradient(90deg, ${statusColors.border} 0%, ${statusColors.bg} 100%)`,
                      }}
                    />

                    <div className="card-body exception-card-body">
                      <div className="d-flex align-items-start justify-content-between gap-3">
                        <div className="flex-grow-1">
                          {/* Header with Type and Status */}
                          <div className="d-flex align-items-center gap-2 mb-2 flex-wrap">
                            <div
                              className="d-flex align-items-center gap-2 px-2 py-1 rounded"
                              style={{
                                background: `${statusColors.bg}`,
                                border: `1px solid ${statusColors.border}`,
                              }}
                            >
                              <FaExclamationTriangle
                                size={12}
                                style={{ color: statusColors.text }}
                              />
                              <h6
                                className="fw-bold mb-0 small"
                                style={{ color: statusColors.text }}
                              >
                                {EXCEPTION_TYPES[exc.type] || exc.type}
                              </h6>
                            </div>
                            <span
                              className="badge fw-medium"
                              style={{
                                backgroundColor: statusColors.bg,
                                color: statusColors.text,
                                border: `1px solid ${statusColors.border}`,
                                fontSize: "0.7rem",
                                padding: "0.35rem 0.65rem",
                                borderRadius: "6px",
                              }}
                            >
                              {exc.status === "PENDING" && (
                                <>
                                  <FaExclamationTriangle
                                    className="me-1"
                                    size={10}
                                  />
                                </>
                              )}
                              {exc.status === "APPROVED" && (
                                <>
                                  <FaCheck className="me-1" size={10} />
                                </>
                              )}
                              {exc.status === "REJECTED" && (
                                <>
                                  <FaTimes className="me-1" size={10} />
                                </>
                              )}
                              {exc.status}
                            </span>
                          </div>

                          {/* Date */}
                          <div className="d-flex align-items-center mb-2">
                            <FaCalendarAlt
                              className="me-2"
                              size={14}
                              style={{
                                color: "var(--sidebar-accent, #3db5e6)",
                              }}
                            />
                            <p className="small text-dark mb-0 fw-medium">
                              {new Date(exc.exceptionDate).toLocaleDateString(
                                "en-US",
                                {
                                  weekday: "long",
                                  year: "numeric",
                                  month: "long",
                                  day: "numeric",
                                },
                              )}
                            </p>
                          </div>

                          {/* Reason */}
                          <div className="d-flex align-items-start mb-2">
                            <FaInfoCircle
                              className="me-2 mt-1"
                              size={14}
                              style={{ color: "#64748b" }}
                            />
                            <p className="small text-dark mb-0">{exc.reason}</p>
                          </div>

                          {renderExceptionDetails(exc, { showActionBy: true })}
                        </div>

{/* Actions */}
                         <div className="d-flex flex-column gap-2">
                           {(() => {
                             const canWithdraw = exc.status === "PENDING";

                             return canWithdraw ? (
                              <MotionButton
                                whileHover={{ scale: 1.05 }}
                                whileTap={{ scale: 0.95 }}
                                onClick={() => openWithdrawModal(exc._id)}
                                className="btn btn-sm d-flex align-items-center justify-content-center"
                                style={{
                                  width: "32px",
                                  height: "32px",
                                  padding: 0,
                                  borderRadius: "8px",
                                  background: "#fff7ed",
                                  border: "1px solid #fed7aa",
                                  color: "#c2410c",
                                  transition: "all 0.2s ease",
                                }}
                                title="Withdraw"
                              >
                                <FaUndo size={12} />
                              </MotionButton>
                            ) : null;
                          })()}
                        </div>
                      </div>
                    </div>
                  </MotionDiv>
                </MotionDiv>
              );
            })}
          </div>
        )}
      </div>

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
