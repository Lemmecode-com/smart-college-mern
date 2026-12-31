import { useEffect, useState, useContext, useRef, useCallback, useMemo } from "react";
import { AuthContext } from "../../../auth/AuthContext";
import api from "../../../api/axios";
import Loading from "../../../components/Loading";
import Breadcrumb from "../../../components/Breadcrumb";
import ApiError from "../../../components/ApiError";
import PageHero from "../../../components/common/PageHero";
import Pagination from "../../../components/Pagination";
import { toast } from "react-toastify";
import { logger } from "../../../utils/logger";
import { useNavigate } from "react-router-dom";
import {
  FaClipboardList,
  FaCheckCircle,
  FaTimesCircle,
  FaCalendarAlt,
  FaBook,
  FaFilter,
  FaSyncAlt,
  FaExclamationTriangle,
  FaInfoCircle,
  FaClock,
  FaChartBar,
  FaUniversity,
  FaDownload,
  FaQuestionCircle,
  FaLightbulb,
  FaChalkboardTeacher,
  FaDoorOpen,
  FaHourglassHalf,
} from "react-icons/fa";
import { motion } from "framer-motion";

const BRAND_COLORS = {
  primary: "#1a4b6d",
  success: "#1f7a34",
  info: "#0f6674",
  warning: "#8a6500",
  danger: "#b4232c",
};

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

const SESSIONS_PAGE_SIZE = 10;

const DAY_MAP_TT = { 0: "SUN", 1: "MON", 2: "TUE", 3: "WED", 4: "THU", 5: "FRI", 6: "SAT" };
const toLocalDateStrTT = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const formatTime12HourTT = (time24) => {
  if (!time24 || time24 === "N/A") return time24 || "";
  const parts = String(time24).split(":").map(Number);
  if (parts.length < 2 || Number.isNaN(parts[0])) return time24;
  const [hours, minutes] = parts;
  const period = hours >= 12 ? "PM" : "AM";
  const hours12 = hours % 12 || 12;
  return `${hours12}:${String(minutes).padStart(2, "0")} ${period}`;
};

const validateTimetableSlotTT = (slot) => {
  if (!slot) return false;
  if (!slot.day || !slot.startTime || !slot.endTime) return false;
  if (!slot.subject_id?.name) return false;
  if (slot.status === "HOLIDAY") return true;
  if (slot.startTime >= slot.endTime) return false;
  return true;
};

/**
 * Computes integer-based 75% attendance guidance per subject.
 * - T === 0: "No lectures yet"
 * - 4P >= 3T: "You can miss floor((4P-3T)/3)" (or "Don't miss the next lecture" if 0)
 * - 4P < 3T: "Attend the next (3T-4P)"
 */
export function getSubjectGuidance(totalRaw, presentRaw) {
  const T = Number(totalRaw) || 0;
  const P = Number(presentRaw) || 0;
  if (T <= 0) {
    return { text: "No lectures yet", tone: "neutral" };
  }
  if (4 * P >= 3 * T) {
    const canMiss = Math.floor((4 * P - 3 * T) / 3);
    if (canMiss === 0) {
      return { text: "Don't miss the next lecture", tone: "warning" };
    }
    return { text: `You can miss ${canMiss}`, tone: "good" };
  }
  const mustAttend = 3 * T - 4 * P;
  return { text: `Attend the next ${mustAttend}`, tone: "low" };
}

export default function StudentAttendanceReport() {
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();
  const loadTimeoutRef = useRef(null);
  const timetableReqIdRef = useRef(0);

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [dateRangeError, setDateRangeError] = useState("");
  const [showFilters, setShowFilters] = useState(false);

  const [draftFilters, setDraftFilters] = useState({
    subjectId: "",
    startDate: "",
    endDate: "",
  });
  const [appliedFilters, setAppliedFilters] = useState({
    subjectId: "",
    startDate: "",
    endDate: "",
  });
  const [refreshTick, setRefreshTick] = useState(0);

  const [subjects, setSubjects] = useState([]);
  const [sessionStatusFilter, setSessionStatusFilter] = useState("ALL");
  const [currentPage, setCurrentPage] = useState(1);

  const [activeTooltip, setActiveTooltip] = useState(null);
  const [todayTimetable, setTodayTimetable] = useState([]);
  const [todayTimetableLoading, setTodayTimetableLoading] = useState(true);
  const [todayTimetableError, setTodayTimetableError] = useState(null);

  const validateAttendanceData = (payload) => {
    const errors = [];
    if (!payload) return ["Attendance data is missing"];
    if (!payload.summary) {
      errors.push("Summary data is missing");
    } else {
      if (typeof payload.summary.totalLectures === "undefined") {
        errors.push("Total lectures count is missing");
      }
      if (typeof payload.summary.percentage === "undefined") {
        errors.push("Attendance percentage is missing");
      }
    }
    if (!Array.isArray(payload.sessions)) {
      errors.push("Sessions array is missing");
    }
    return errors;
  };

  const handleRetry = () => {
    setError(null);
    setLoading(true);
    setTodayTimetableError(null);
    setTodayTimetableLoading(true);
    toast.info("Retrying...");
    setRefreshTick((t) => t + 1);
  };

  const refreshData = () => {
    setLoading(true);
    setTodayTimetableError(null);
    setTodayTimetableLoading(true);
    toast.info("Refreshing attendance and timetable data...");
    setRefreshTick((t) => t + 1);
  };

  const buildFilterParams = (filterObj) => {
    const params = {};
    if (filterObj.subjectId) params.subjectId = filterObj.subjectId;
    if (filterObj.startDate) params.startDate = filterObj.startDate;
    if (filterObj.endDate) params.endDate = filterObj.endDate;
    return params;
  };

  const handleDownloadReport = async () => {
    try {
      toast.info("Generating PDF report...");
      const response = await api.get("/attendance/student/report", {
        params: buildFilterParams(appliedFilters),
        responseType: "blob",
      });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute(
        "download",
        `attendance-report-${new Date().toISOString().split("T")[0]}.pdf`,
      );
      document.body.appendChild(link);
      link.click();
      link.remove();
      toast.success("Report downloaded successfully!");
    } catch {
      toast.error("Failed to download report. Please try again.");
    }
  };

  const fetchTodayTimetable = useCallback(async () => {
    const reqId = ++timetableReqIdRef.current;
    const today = new Date();
    const todayStr = toLocalDateStrTT(today);
    const todayDay = DAY_MAP_TT[today.getDay()];

    setTodayTimetableLoading(true);
    setTodayTimetableError(null);

    try {
      const timetableRes = await api.get("/timetable/student");
      const responseData = timetableRes.data?.data || timetableRes.data || {};
      const allSlots = Array.isArray(responseData.slots)
        ? responseData.slots
        : Array.isArray(responseData)
          ? responseData
          : [];

      const slotTimetableIds = allSlots
        .map((s) =>
          typeof s.timetable_id === "object"
            ? s.timetable_id?._id
            : s.timetable_id,
        )
        .filter(Boolean)
        .map(String);
      const explicitTimetableIds = Array.isArray(responseData.timetableIds)
        ? responseData.timetableIds.map(String).filter(Boolean)
        : [];
      const fallbackPrimary = responseData.primaryTimetableId
        ? [String(responseData.primaryTimetableId)]
        : [];
      const allTimetableIds = [
        ...new Set([
          ...slotTimetableIds,
          ...explicitTimetableIds,
          ...fallbackPrimary,
        ]),
      ];

      if (allTimetableIds.length === 0 && (!allSlots || allSlots.length === 0)) {
        if (reqId === timetableReqIdRef.current) setTodayTimetable([]);
        return;
      }

      let slotsForToday = [];
      if (allTimetableIds.length > 0) {
        const scheduleResults = await Promise.allSettled(
          allTimetableIds.map((tId) =>
            api.get(`/timetable/${tId}/schedule`, {
              params: { startDate: todayStr, endDate: todayStr },
            }),
          ),
        );

        const seenSlotIds = new Set();
        let anyScheduleSucceeded = false;

        scheduleResults.forEach((result) => {
          if (result.status !== "fulfilled") return;
          anyScheduleSucceeded = true;
          const schedulePayload = result.value?.data || {};
          const schedule = schedulePayload.schedule || [];
          const dayEntry =
            schedule.find((d) => d.date === todayStr) || schedule[0];
          if (
            dayEntry &&
            dayEntry.date === todayStr &&
            Array.isArray(dayEntry.slots)
          ) {
            dayEntry.slots.forEach((slot) => {
              const normalized = {
                ...slot,
                day: todayDay,
                exceptionDate: dayEntry.date,
                isHolidayOnly: !!dayEntry.isHoliday,
              };
              if (!validateTimetableSlotTT(normalized)) return;
              const dedupeKey = slot._id
                ? String(slot._id)
                : `${slot.startTime}-${slot.endTime}-${slot.subject_id?.name || ""}`;
              if (seenSlotIds.has(dedupeKey)) return;
              seenSlotIds.add(dedupeKey);
              slotsForToday.push(normalized);
            });
          }
        });

        if (!anyScheduleSucceeded && allSlots.length > 0) {
          slotsForToday = allSlots
            .filter((s) => (s.day || todayDay) === todayDay)
            .map((s) => ({ ...s, day: s.day || todayDay }))
            .filter(validateTimetableSlotTT);
        }
      } else {
        slotsForToday = allSlots
          .filter((s) => (s.day || todayDay) === todayDay)
          .map((s) => ({ ...s, day: s.day || todayDay }))
          .filter(validateTimetableSlotTT);
      }

      slotsForToday = slotsForToday.filter(
        (s) => s.status !== "HOLIDAY" && !s.isHolidayOnly,
      );
      slotsForToday.sort(
        (a, b) =>
          String(a.startTime || "").localeCompare(String(b.startTime || "")) ||
          String(a.endTime || "").localeCompare(String(b.endTime || "")),
      );

      if (reqId === timetableReqIdRef.current) setTodayTimetable(slotsForToday);
    } catch (err) {
      if (reqId === timetableReqIdRef.current) {
        setTodayTimetable([]);
        setTodayTimetableError(
          "Unable to load today's timetable. Please refresh to try again.",
        );
        logger.warn("Today's timetable load error:", {
          page: "MyAttendance",
          error: err?.response?.data || err?.message,
        });
      }
    } finally {
      if (reqId === timetableReqIdRef.current) setTodayTimetableLoading(false);
    }
  }, []);

  useEffect(() => {
    setCurrentPage(1);
  }, [appliedFilters, refreshTick, sessionStatusFilter]);

  useEffect(() => {
    if (loadTimeoutRef.current) {
      clearTimeout(loadTimeoutRef.current);
    }

    loadTimeoutRef.current = setTimeout(() => {
      logger.warn("Student attendance request timed out", {
        page: "MyAttendance",
        role: user?.role,
      });
      setError({
        message:
          "Request timed out. Please check your connection and try again.",
        statusCode: undefined,
        errorCode: undefined,
      });
      setLoading(false);
      toast.error("Request timed out. Please try again.");
    }, 30000);

    const fetchData = async () => {
      try {
        const reportRes = await api.get("/attendance/student", {
          params: buildFilterParams(appliedFilters),
        });

        const validation = validateAttendanceData(reportRes.data);
        if (validation.length > 0) {
          throw new Error(`Invalid attendance data: ${validation.join(", ")}`);
        }

        setData(reportRes.data);
        const incomingSubjects = (reportRes.data.subjectWise || [])
          .filter(
            (subj) =>
              subj && subj._id && !String(subj._id).startsWith("subject-"),
          )
          .map((subj) => ({
            _id: String(subj._id),
            name: subj.subject || subj.name,
            code: subj.code,
          }));

        if (incomingSubjects.length > 0) {
          setSubjects((prev) => {
            if (
              !appliedFilters.subjectId &&
              !appliedFilters.startDate &&
              !appliedFilters.endDate
            ) {
              return incomingSubjects;
            }
            const byId = new Map(prev.map((s) => [s._id, s]));
            incomingSubjects.forEach((s) => byId.set(s._id, s));
            return Array.from(byId.values());
          });
        }
        setError(null);

        if (loadTimeoutRef.current) {
          clearTimeout(loadTimeoutRef.current);
        }
      } catch (err) {
        if (loadTimeoutRef.current) {
          clearTimeout(loadTimeoutRef.current);
        }

        const statusCode = err.response?.status;
        const errorCode = err.response?.data?.code;
        const backendMessage = err.response?.data?.message;

        logger.error("Student attendance load error:", {
          statusCode,
          errorCode,
          backendMessage,
          page: "MyAttendance",
          role: user?.role,
        });

        setError({
          message: "Failed to load attendance report. Please try again later.",
          statusCode,
          errorCode,
        });

        const isAuthError =
          statusCode === 401 || (errorCode && AUTH_ERROR_CODES.has(errorCode));

        if (!isAuthError) {
          toast.error(
            "Failed to load attendance report. Please try again later.",
          );
        }
      } finally {
        setLoading(false);
      }
    };

    fetchData();
    fetchTodayTimetable();

    return () => {
      if (loadTimeoutRef.current) {
        clearTimeout(loadTimeoutRef.current);
      }
    };
  }, [appliedFilters, refreshTick, fetchTodayTimetable, user?.role]);

  const handleFilterChange = (e) => {
    const { name, value } = e.target;
    setDraftFilters((prev) => ({ ...prev, [name]: value }));
    if (name === "startDate" || name === "endDate") {
      setDateRangeError("");
    }
  };

  const applyFilters = () => {
    if (
      draftFilters.startDate &&
      draftFilters.endDate &&
      draftFilters.startDate > draftFilters.endDate
    ) {
      setDateRangeError("Start date must be before or equal to end date");
      toast.error(
        "Invalid date range: start date must be before or equal to end date",
      );
      return;
    }
    setDateRangeError("");
    setAppliedFilters({ ...draftFilters });
    toast.success("Filters applied successfully!");
  };

  const resetFilters = () => {
    const empty = { subjectId: "", startDate: "", endDate: "" };
    setDateRangeError("");
    setDraftFilters(empty);
    setAppliedFilters(empty);
    toast.info("Filters reset successfully!");
  };

  const openTooltip = (id, content, targetEl) => {
    const rect = targetEl.getBoundingClientRect();
    const tooltipWidth = 280;
    let left = rect.left + rect.width / 2;
    if (left + tooltipWidth / 2 > window.innerWidth - 12) {
      left = window.innerWidth - tooltipWidth / 2 - 12;
    } else if (left - tooltipWidth / 2 < 12) {
      left = tooltipWidth / 2 + 12;
    }
    const top = Math.max(12, rect.top - 12);
    setActiveTooltip({ id, content, top, left });
  };

  const closeTooltip = () => setActiveTooltip(null);

  const summary = data?.summary || {
    totalLectures: 0,
    present: 0,
    absent: 0,
    percentage: 0,
  };
  const sessions = data?.sessions || [];
  const attendanceToday = data?.today || [];
  const subjectWise = data?.subjectWise || [];

  const filteredSessions = useMemo(() => {
    if (sessionStatusFilter === "ALL") return sessions;
    return sessions.filter(
      (s) => String(s.status || "").toUpperCase() === sessionStatusFilter,
    );
  }, [sessions, sessionStatusFilter]);

  const totalSessionPages = Math.max(
    1,
    Math.ceil(filteredSessions.length / SESSIONS_PAGE_SIZE),
  );
  const paginatedSessions = useMemo(() => {
    const start = (currentPage - 1) * SESSIONS_PAGE_SIZE;
    return filteredSessions.slice(start, start + SESSIONS_PAGE_SIZE);
  }, [filteredSessions, currentPage]);

  const absentSessionCount = useMemo(
    () =>
      sessions.filter(
        (s) => String(s.status || "").toUpperCase() === "ABSENT",
      ).length,
    [sessions],
  );
  const presentSessionCount = useMemo(
    () =>
      sessions.filter(
        (s) => String(s.status || "").toUpperCase() === "PRESENT",
      ).length,
    [sessions],
  );

  if (loading) {
    return (
      <div
        className="erp-page erp-viewport-min-100"
        style={{
          background: "linear-gradient(135deg, #f8fafc 0%, #e0f2fe 100%)",
          padding: "1.5rem 1rem",
        }}
      >
        <div
          style={{
            minHeight: "70vh",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Loading
            size="md"
            color="primary"
            text="Loading Attendance Report..."
          />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <ApiError
        title="Attendance Loading Error"
        message={error.message}
        statusCode={error.statusCode}
        errorCode={error.errorCode}
        onRetry={handleRetry}
        onGoBack={() => navigate("/student/dashboard")}
      />
    );
  }

  const now = new Date();
  const todayDateLabel = now.toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  const normalizeText = (v) => String(v || "").trim().toLowerCase();
  const getSlotSubjectName = (slot) =>
    slot?.subject_id?.name || slot?.subject || slot?.subjectName || "Subject";
  const getSlotSubjectCode = (slot) =>
    slot?.subject_id?.code || slot?.subjectCode || slot?.code || "";
  const getSlotTeacher = (slot) =>
    slot?.teacher_id?.name ||
    slot?.teacher ||
    slot?.faculty_name ||
    slot?.teacherName ||
    "";
  const getSlotRoom = (slot) => slot?.room || slot?.classroom || "";

  const matchedRecordKeys = new Set();
  const getRecordKey = (r, idx = "") =>
    r?.sessionId
      ? String(r.sessionId)
      : `${r?.startTime || ""}-${r?.endTime || ""}-${normalizeText(r?.subject)}-${idx}`;

  const formatRecordStatusInfo = (record) => {
    const recStatus = String(record.status || "").toUpperCase();
    if (recStatus === "PRESENT")
      return { key: "present", label: "Present", tone: "success" };
    if (recStatus === "ABSENT")
      return { key: "absent", label: "Absent", tone: "danger" };
    return { key: "recorded", label: recStatus || "Recorded", tone: "neutral" };
  };

  const timetableItems = [...todayTimetable]
    .sort(
      (a, b) =>
        String(a.startTime || "").localeCompare(String(b.startTime || "")) ||
        String(a.endTime || "").localeCompare(String(b.endTime || "")),
    )
    .map((slot) => {
      const slotStart = String(slot.startTime || "");
      const slotEnd = String(slot.endTime || "");
      const slotSubject = normalizeText(getSlotSubjectName(slot));
      const slotCode = normalizeText(getSlotSubjectCode(slot));
      const recordIdx = attendanceToday.findIndex((r, idx) => {
        if (matchedRecordKeys.has(getRecordKey(r, idx))) return false;
        const rStart = String(r.startTime || "");
        const rEnd = String(r.endTime || "");
        const rSubject = normalizeText(r.subject);
        const rCode = normalizeText(r.subjectCode);
        const timeMatch =
          rStart && rEnd
            ? rStart === slotStart && rEnd === slotEnd
            : rStart === slotStart;
        if (!timeMatch) return false;
        if (slotCode && rCode) return slotCode === rCode;
        if (slotSubject && rSubject)
          return (
            slotSubject === rSubject ||
            slotSubject.includes(rSubject) ||
            rSubject.includes(slotSubject)
          );
        return timeMatch;
      });
      const record = recordIdx >= 0 ? attendanceToday[recordIdx] : null;
      if (record) {
        matchedRecordKeys.add(getRecordKey(record, recordIdx));
      }

      let statusInfo = { key: "upcoming", label: "Upcoming", tone: "info" };
      if (record) {
        statusInfo = formatRecordStatusInfo(record);
      } else {
        const [sh, sm] = slotStart.split(":").map(Number);
        const [eh, em] = slotEnd.split(":").map(Number);
        if (!Number.isNaN(sh) && !Number.isNaN(eh)) {
          const startDt = new Date(now);
          startDt.setHours(sh, sm || 0, 0, 0);
          const endDt = new Date(now);
          endDt.setHours(eh, em || 0, 0, 0);
          if (now > endDt)
            statusInfo = {
              key: "not-recorded",
              label: "Attendance not yet recorded",
              tone: "warning",
            };
          else if (now >= startDt && now <= endDt)
            statusInfo = {
              key: "in-progress",
              label: "In progress",
              tone: "info",
            };
          else statusInfo = { key: "upcoming", label: "Upcoming", tone: "info" };
        }
      }

      return {
        slotId:
          slot._id ||
          slot.slotId ||
          `${slotStart}-${slotEnd}-${getSlotSubjectName(slot)}`,
        startTime: slotStart,
        endTime: slotEnd,
        subject: record?.subject || getSlotSubjectName(slot),
        teacher:
          record?.teacher && record.teacher !== "N/A"
            ? record.teacher
            : getSlotTeacher(slot) || "",
        room:
          record?.room && record.room !== "N/A"
            ? record.room
            : getSlotRoom(slot) || "",
        statusInfo,
        hasRecord: !!record,
        isExtra: false,
      };
    });

  const extraTodayItems = [];
  attendanceToday.forEach((record, idx) => {
    const key = getRecordKey(record, idx);
    if (matchedRecordKeys.has(key)) return;
    matchedRecordKeys.add(key);
    extraTodayItems.push({
      slotId: record.sessionId || `extra-${key}`,
      startTime:
        record.startTime && record.startTime !== "N/A"
          ? String(record.startTime)
          : "",
      endTime:
        record.endTime && record.endTime !== "N/A"
          ? String(record.endTime)
          : "",
      subject: record.subject || "Subject",
      teacher:
        record.teacher && record.teacher !== "N/A" ? record.teacher : "",
      room:
        record.room &&
        record.room !== "N/A" &&
        record.room !== "Room not assigned"
          ? record.room
          : "",
      statusInfo: formatRecordStatusInfo(record),
      hasRecord: true,
      isExtra: true,
    });
  });

  const todaySchedule = [...timetableItems, ...extraTodayItems].sort(
    (a, b) =>
      String(a.startTime || "").localeCompare(String(b.startTime || "")) ||
      String(a.endTime || "").localeCompare(String(b.endTime || "")),
  );

  const formatPercent = (p) => {
    const n = Number(p);
    if (Number.isNaN(n)) return p ?? 0;
    return Number.isInteger(n) ? n : n.toFixed(2).replace(/\.00$/, "");
  };

  const overallPct = Number(summary.percentage) || 0;
  const overallEligible = summary.totalLectures === 0 || overallPct >= 75;
  const hasActiveFilters = Boolean(
    appliedFilters.subjectId || appliedFilters.startDate || appliedFilters.endDate,
  );

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="erp-page erp-viewport-min-100 att-root"
      style={{
        background: "linear-gradient(135deg, #f8fafc 0%, #e0f2fe 100%)",
        paddingTop: "0.5rem",
        paddingBottom: "2rem",
        paddingLeft: "1rem",
        paddingRight: "1rem",
      }}
      role="main"
      aria-label="Attendance report"
    >
      <a href="#attendance-content" className="sr-only sr-only-focusable">
        Skip to attendance content
      </a>

      <div id="attendance-content" className="att-container">
        <style>{`
          .att-root { overflow-x: hidden; max-width: 100%; box-sizing: border-box; }
          .att-container { width: 100%; max-width: 100%; margin: 0 auto; box-sizing: border-box; }
          .att-page-section { margin-bottom: 1.5rem; }
          .att-card { background: #fff; border-radius: 18px; box-shadow: 0 10px 30px rgba(15, 23, 42, 0.08); overflow: hidden; border: 1px solid #e8edf3; max-width: 100%; }
          .att-section-head { padding: 1rem 1.25rem; background: linear-gradient(135deg, #0E3746 0%, #164E63 100%); color: #fff; display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; flex-wrap: wrap; }
          .att-section-head-left { display: flex; flex-direction: column; gap: 0.15rem; min-width: 0; }
          .att-section-title { margin: 0; font-size: 1.08rem; font-weight: 700; display: inline-flex; align-items: center; gap: 0.55rem; color: #fff; }
          .att-section-sub { margin: 0; font-size: 0.82rem; color: rgba(255,255,255,0.84); }
          .att-head-meta { display: inline-flex; align-items: center; gap: 0.45rem; flex-wrap: wrap; }
          .att-chip { display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.35rem 0.65rem; border-radius: 999px; font-size: 0.78rem; font-weight: 600; background: rgba(255,255,255,0.14); color: #fff; border: 1px solid rgba(255,255,255,0.2); white-space: nowrap; }

          .att-hero-actions { display: flex; gap: 0.65rem; flex-wrap: wrap; }
          .att-hero-btn { min-height: 44px; padding: 0 16px; border: 1px solid rgba(255,255,255,0.35); border-radius: 12px; background: rgba(255,255,255,0.12); color: #fff; display: inline-flex; align-items: center; justify-content: center; gap: 8px; font-size: 0.9rem; font-weight: 600; cursor: pointer; }
          .att-hero-btn:focus-visible { outline: 3px solid #7dd3fc; outline-offset: 2px; }

          .att-summary-grid { padding: 1.25rem; background: #f8fafc; display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 1rem; }
          .att-summary-card { display: flex; align-items: center; gap: 0.9rem; padding: 0.95rem 1rem; border-radius: 14px; background: #fff; box-shadow: 0 4px 12px rgba(0,0,0,0.04); border: 1px solid #e2e8f0; min-width: 0; }
          .att-summary-icon { width: 46px; height: 46px; border-radius: 12px; display: flex; align-items: center; justify-content: center; font-size: 1.35rem; flex-shrink: 0; }
          .att-summary-label { font-size: 0.84rem; color: #475569; font-weight: 600; margin-bottom: 0.2rem; display: flex; align-items: center; gap: 0.35rem; }
          .att-summary-val { font-size: 1.55rem; font-weight: 800; color: #0f172a; line-height: 1.1; }
          .att-eligibility-banner { padding: 0.85rem 1.25rem; display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; flex-wrap: wrap; border-top: 1px solid #e2e8f0; font-size: 0.9rem; font-weight: 600; }
          .att-eligibility-banner.ok { background: #f0fdf4; color: #166534; }
          .att-eligibility-banner.low { background: #fef2f2; color: #991b1b; }

          .att-tooltip-trigger { background: none; border: none; padding: 2px; margin: 0; cursor: pointer; color: #0f6674; display: inline-flex; align-items: center; justify-content: center; border-radius: 999px; }
          .att-tooltip-trigger:focus-visible { outline: 2px solid #0284c7; outline-offset: 2px; }
          .att-tooltip-popover { position: fixed; transform: translate(-50%, -100%); background: #fff; color: #0f172a; padding: 0.85rem 1rem; border-radius: 10px; box-shadow: 0 10px 28px rgba(15,23,42,0.2); z-index: 1050; max-width: 280px; width: max-content; font-size: 0.85rem; border: 1px solid #cbd5e1; }

          .att-filters-wrap { padding: 1rem 1.25rem; background: #f8fafc; border-top: 1px solid #e2e8f0; }
          .att-filters-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 0.85rem; align-items: end; }
          .att-filter-actions { display: flex; gap: 0.6rem; justify-content: flex-end; flex-wrap: wrap; margin-top: 0.75rem; }
          .att-btn { padding: 0.6rem 1.05rem; border-radius: 10px; font-size: 0.9rem; font-weight: 600; cursor: pointer; border: 1px solid transparent; display: inline-flex; align-items: center; justify-content: center; gap: 0.4rem; }
          .att-btn.ghost { background: #fff; border-color: #cbd5e1; color: #334155; }
          .att-btn.primary { background: #1a4b6d; color: #fff; }
          .att-btn:focus-visible { outline: 3px solid #7dd3fc; outline-offset: 2px; }

          .att-today-body { padding: 1rem 1.1rem; }
          .att-timeline { display: flex; flex-direction: column; gap: 0.65rem; }
          .att-slot-row { display: grid; grid-template-columns: 148px 1fr auto; gap: 0.85rem; align-items: center; padding: 0.75rem 0.85rem; border: 1px solid #e6edf3; border-radius: 14px; background: #fbfdff; }
          .att-slot-time { display: flex; flex-direction: column; gap: 0.15rem; padding-right: 0.75rem; border-right: 1px solid #e6edf3; min-width: 0; }
          .att-time-main { font-weight: 700; color: #0f3a4a; font-size: 0.9rem; line-height: 1.2; }
          .att-time-sub { font-size: 0.75rem; color: #64748b; }
          .att-slot-main { min-width: 0; display: flex; flex-direction: column; gap: 0.3rem; }
          .att-slot-subject { font-weight: 700; color: #0f172a; font-size: 0.96rem; line-height: 1.25; overflow-wrap: anywhere; }
          .att-slot-meta { display: flex; flex-wrap: wrap; gap: 0.4rem 0.85rem; color: #475569; font-size: 0.8rem; }
          .att-meta-item { display: inline-flex; align-items: center; gap: 0.35rem; min-width: 0; }
          .att-slot-status { display: flex; justify-content: flex-end; }
          .att-badge { display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.32rem 0.6rem; border-radius: 999px; font-size: 0.76rem; font-weight: 700; border: 1px solid transparent; white-space: nowrap; }
          .att-badge.present { background: rgba(40,167,69,0.12); color: #166534; border-color: rgba(40,167,69,0.25); }
          .att-badge.absent { background: rgba(220,53,69,0.1); color: #991b1b; border-color: rgba(220,53,69,0.22); }
          .att-badge.upcoming, .att-badge.in-progress { background: rgba(23,162,184,0.12); color: #0f6674; border-color: rgba(23,162,184,0.22); }
          .att-badge.not-recorded { background: rgba(255,193,7,0.18); color: #7c5800; border-color: rgba(255,193,7,0.35); }
          .att-badge.neutral { background: #f1f5f9; color: #334155; border-color: #cbd5e1; }

          .att-guidance-pill { display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.28rem 0.6rem; border-radius: 999px; font-size: 0.76rem; font-weight: 700; }
          .att-guidance-pill.good { background: #ecfdf5; color: #166534; border: 1px solid #bbf7d0; }
          .att-guidance-pill.warning { background: #fffbeb; color: #92400e; border: 1px solid #fde68a; }
          .att-guidance-pill.low { background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; }
          .att-guidance-pill.neutral { background: #f1f5f9; color: #475569; border: 1px solid #e2e8f0; }

          .att-status-tabs { display: flex; flex-wrap: wrap; gap: 0.5rem; padding: 0.85rem 1.1rem; border-bottom: 1px solid #e2e8f0; background: #f8fafc; }
          .att-status-tab { padding: 0.42rem 0.85rem; border-radius: 999px; border: 1px solid #cbd5e1; background: #fff; color: #334155; font-size: 0.84rem; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 0.35rem; }
          .att-status-tab.active { background: #1a4b6d; color: #fff; border-color: #1a4b6d; }
          .att-status-tab:focus-visible { outline: 3px solid #7dd3fc; outline-offset: 2px; }

          .att-desktop-table { display: block; overflow-x: auto; -webkit-overflow-scrolling: touch; }
          .att-mobile-cards { display: none; }
          .att-table { width: 100%; border-collapse: separate; border-spacing: 0; }
          .att-table th { padding: 0.85rem 1rem; text-align: left; font-weight: 700; color: #334155; font-size: 0.76rem; text-transform: uppercase; letter-spacing: 0.04em; background: #f8fafc; border-bottom: 1px solid #e2e8f0; white-space: nowrap; }
          .att-table td { padding: 0.85rem 1rem; font-size: 0.9rem; color: #0f172a; border-bottom: 1px solid #eef2f6; vertical-align: middle; }
          .att-table tbody tr:hover { background: #f8fbfd; }
          .att-row-warning { background: #fff8f6; }
          .att-subject-cell { font-weight: 600; color: #0f172a; }
          .att-code-pill { display: inline-block; padding: 0.2rem 0.5rem; border-radius: 7px; background: #f1f5f9; color: #334155; font-size: 0.78rem; font-weight: 700; }
          .att-num { font-weight: 600; color: #334155; }
          .att-present { color: #166534; font-weight: 700; }
          .att-absent { color: #991b1b; font-weight: 700; }
          .att-pct-wrap { display: flex; align-items: center; gap: 0.55rem; min-width: 140px; }
          .att-pct-bar { flex: 1; height: 8px; border-radius: 999px; background: #e8eef4; overflow: hidden; min-width: 60px; }
          .att-pct-fill { height: 100%; border-radius: 999px; }
          .att-pct-val { font-weight: 800; font-size: 0.92rem; min-width: 48px; text-align: right; }
          .att-status-good { display: inline-flex; align-items: center; gap: 0.35rem; color: #166534; font-weight: 700; font-size: 0.85rem; }
          .att-status-low { display: inline-flex; align-items: center; gap: 0.35rem; color: #991b1b; font-weight: 700; font-size: 0.85rem; }
          .att-session-date { font-weight: 600; color: #0f172a; }
          .att-session-sub { font-size: 0.8rem; color: #64748b; margin-top: 0.15rem; }
          .att-record-badge { padding: 0.32rem 0.65rem; border-radius: 999px; font-weight: 700; font-size: 0.78rem; border: 1px solid; display: inline-flex; align-items: center; gap: 0.3rem; }
          .att-record-badge.present { background: rgba(40,167,69,0.12); color: #166534; border-color: rgba(40,167,69,0.22); }
          .att-record-badge.absent { background: rgba(220,53,69,0.1); color: #991b1b; border-color: rgba(220,53,69,0.2); }

          .att-mobile-card { border: 1px solid #e2e8f0; border-radius: 14px; padding: 0.85rem; background: #fbfdff; display: flex; flex-direction: column; gap: 0.55rem; }
          .att-mobile-card.warning { background: #fff8f6; border-color: #fecaca; }
          .att-mobile-card-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 0.5rem; }
          .att-mobile-metrics { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.5rem; text-align: center; background: #f8fafc; padding: 0.5rem; border-radius: 10px; }
          .att-mobile-metric-label { font-size: 0.7rem; color: #64748b; font-weight: 600; }
          .att-mobile-metric-val { font-size: 0.95rem; font-weight: 700; color: #0f172a; }

          .att-empty { text-align: center; padding: 1.5rem 0.75rem; display: flex; flex-direction: column; align-items: center; gap: 0.35rem; }
          .att-empty-icon { width: 44px; height: 44px; border-radius: 12px; background: #eef4f7; color: #0f4c5c; display: inline-flex; align-items: center; justify-content: center; font-size: 1.1rem; }
          .att-empty h3 { margin: 0; font-size: 1rem; color: #0f172a; font-weight: 700; }
          .att-empty p { margin: 0; color: #64748b; font-size: 0.88rem; max-width: 520px; }
          .att-inline-state { display: flex; align-items: center; justify-content: center; gap: 0.6rem; padding: 1.1rem; color: #475569; font-size: 0.9rem; }
          .att-inline-error { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; padding: 0.85rem 1rem; background: #fff8f8; border: 1px solid #fde2e2; color: #991b1b; border-radius: 12px; font-size: 0.88rem; flex-wrap: wrap; }
          .att-retry-btn { padding: 0.45rem 0.75rem; border-radius: 8px; border: 1px solid #fecaca; background: #fff; color: #991b1b; font-weight: 600; cursor: pointer; }
          .att-card-footer { padding: 0.9rem 1.2rem; border-top: 1px solid #e9eef4; background: #f8fafc; display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; flex-wrap: wrap; }
          .att-foot-note { display: inline-flex; align-items: center; gap: 0.5rem; color: #475569; font-size: 0.88rem; }
          .att-btn-secondary { padding: 0.55rem 1rem; border-radius: 10px; border: 1px solid #cbd5e1; background: #fff; color: #0f3a4a; font-size: 0.9rem; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 0.45rem; }

          @media (max-width: 1024px) {
            .att-slot-row { grid-template-columns: 125px 1fr; }
            .att-slot-status { grid-column: 1 / -1; justify-content: flex-start; }
          }

          @media (max-width: 767.98px) {
            .att-root { padding-left: 0.65rem !important; padding-right: 0.65rem !important; }
            .att-hero-actions { width: 100%; }
            .att-hero-btn { flex: 1; }
            .att-summary-grid { padding: 0.9rem; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.75rem; }
            .att-summary-card { padding: 0.75rem; gap: 0.65rem; }
            .att-summary-icon { width: 38px; height: 38px; font-size: 1.1rem; }
            .att-summary-val { font-size: 1.25rem; }
            .att-section-head { padding: 0.85rem 1rem; }
            .att-today-body { padding: 0.85rem; }
            .att-slot-row { grid-template-columns: 1fr; gap: 0.5rem; padding: 0.7rem 0.75rem; }
            .att-slot-time { border-right: none; padding-right: 0; padding-bottom: 0.35rem; border-bottom: 1px dashed #e2e8f0; flex-direction: row; align-items: baseline; gap: 0.5rem; }
            .att-slot-status { justify-content: flex-start; }
            .att-desktop-table { display: none; }
            .att-mobile-cards { display: flex; flex-direction: column; gap: 0.75rem; padding: 0.85rem; }
            .att-filter-actions { justify-content: stretch; }
            .att-filter-actions .att-btn { flex: 1; }
            .att-card-footer { flex-direction: column; align-items: stretch; }
            .att-btn-secondary { justify-content: center; }
          }
        `}</style>

        <Breadcrumb
          items={[
            { label: "Dashboard", path: "/student/dashboard" },
            { label: "My Attendance Report" },
          ]}
        />

        {/* ================= 1. HEADER ================= */}
        <PageHero
          icon={<FaClipboardList />}
          title="My Attendance Report"
          description="Track your attendance across all subjects and sessions"
          primaryAction={
            <div className="att-hero-actions">
              <button
                type="button"
                className="att-hero-btn"
                onClick={() => setShowFilters((v) => !v)}
                aria-expanded={showFilters}
                aria-label={showFilters ? "Hide filters" : "Show filters"}
              >
                <FaFilter aria-hidden="true" />
                {showFilters ? "Hide Filters" : "Show Filters"}
                {hasActiveFilters ? " •" : ""}
              </button>
              <button
                type="button"
                className="att-hero-btn"
                onClick={refreshData}
                aria-label="Refresh attendance data"
              >
                <FaSyncAlt aria-hidden="true" /> Refresh
              </button>
            </div>
          }
        />

        {/* ================= 2. OVERALL SUMMARY (+ COLLAPSIBLE FILTERS) ================= */}
        <section className="att-page-section" aria-label="Overall attendance summary">
          <div className="att-card">
            <div className="att-summary-grid">
              <SummaryCard
                id="summary-total"
                title="Total Lectures"
                value={summary.totalLectures}
                icon={<FaUniversity />}
                color={BRAND_COLORS.primary}
                tooltip="Total number of lectures conducted across all subjects"
                activeTooltipId={activeTooltip?.id}
                onOpenTooltip={openTooltip}
                onCloseTooltip={closeTooltip}
              />
              <SummaryCard
                id="summary-present"
                title="Present"
                value={summary.present}
                icon={<FaCheckCircle />}
                color={BRAND_COLORS.success}
                tooltip="Number of lectures you attended"
                activeTooltipId={activeTooltip?.id}
                onOpenTooltip={openTooltip}
                onCloseTooltip={closeTooltip}
              />
              <SummaryCard
                id="summary-absent"
                title="Absent"
                value={summary.absent}
                icon={<FaTimesCircle />}
                color={BRAND_COLORS.danger}
                tooltip="Number of lectures you missed"
                activeTooltipId={activeTooltip?.id}
                onOpenTooltip={openTooltip}
                onCloseTooltip={closeTooltip}
              />
              <SummaryCard
                id="summary-pct"
                title="Attendance %"
                value={`${formatPercent(summary.percentage)}%`}
                icon={<FaChartBar />}
                color={
                  overallEligible ? BRAND_COLORS.success : BRAND_COLORS.danger
                }
                tooltip="Your overall attendance percentage. Minimum 75% per subject is required to be eligible for exams."
                activeTooltipId={activeTooltip?.id}
                onOpenTooltip={openTooltip}
                onCloseTooltip={closeTooltip}
              />
            </div>

            <div
              className={`att-eligibility-banner ${overallEligible ? "ok" : "low"}`}
              role="status"
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem" }}>
                {overallEligible ? (
                  <FaCheckCircle aria-hidden="true" />
                ) : (
                  <FaExclamationTriangle aria-hidden="true" />
                )}
                {summary.totalLectures === 0
                  ? "No lectures recorded yet — exam eligibility will update once classes start."
                  : overallEligible
                    ? "Overall attendance is at or above 75%. Check each subject below for per-subject exam eligibility."
                    : "Overall attendance is below 75%. Attend upcoming classes to restore exam eligibility."}
              </span>
            </div>

            {showFilters && (
              <div className="att-filters-wrap" aria-label="Attendance filters">
                <div className="att-filters-grid">
                  <FormField
                    htmlFor="att-filter-subject"
                    icon={<FaBook />}
                    label="Subject"
                  >
                    <select
                      id="att-filter-subject"
                      name="subjectId"
                      value={draftFilters.subjectId}
                      onChange={handleFilterChange}
                      style={selectStyle}
                    >
                      <option value="">All Subjects</option>
                      {subjects.map((subject) => (
                        <option key={subject._id} value={subject._id}>
                          {subject.name} ({subject.code})
                        </option>
                      ))}
                    </select>
                  </FormField>

                  <FormField
                    htmlFor="att-filter-start"
                    icon={<FaCalendarAlt />}
                    label="Start Date"
                  >
                    <input
                      id="att-filter-start"
                      type="date"
                      name="startDate"
                      value={draftFilters.startDate}
                      onChange={handleFilterChange}
                      style={inputStyle}
                    />
                  </FormField>

                  <FormField
                    htmlFor="att-filter-end"
                    icon={<FaCalendarAlt />}
                    label="End Date"
                  >
                    <input
                      id="att-filter-end"
                      type="date"
                      name="endDate"
                      value={draftFilters.endDate}
                      onChange={handleFilterChange}
                      style={inputStyle}
                    />
                  </FormField>
                </div>

                {dateRangeError && (
                  <div
                    className="erp-alert erp-alert-danger"
                    role="alert"
                    style={{ marginTop: "0.75rem" }}
                  >
                    {dateRangeError}
                  </div>
                )}

                <div className="att-filter-actions">
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="att-btn ghost"
                  >
                    Reset Filters
                  </button>
                  <button
                    type="button"
                    onClick={applyFilters}
                    className="att-btn primary"
                  >
                    Apply Filters
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* ================= 3. TODAY'S ATTENDANCE ================= */}
        <section className="att-page-section" aria-label="Today's attendance">
          <div className="att-card">
            <div className="att-section-head">
              <div className="att-section-head-left">
                <h2 className="att-section-title">
                  <FaCalendarAlt aria-hidden="true" /> Today&apos;s Attendance
                </h2>
                <p className="att-section-sub">{todayDateLabel}</p>
              </div>
              <div className="att-head-meta">
                <span className="att-chip">
                  <FaClock size={12} aria-hidden="true" />{" "}
                  {todaySchedule.length}{" "}
                  {todaySchedule.length === 1 ? "class" : "classes"}
                </span>
              </div>
            </div>

            <div className="att-today-body">
              {todayTimetableLoading ? (
                <div className="att-inline-state" role="status" aria-live="polite">
                  <FaSyncAlt className="fa-spin" aria-hidden="true" /> Loading
                  today&apos;s timetable...
                </div>
              ) : todayTimetableError ? (
                <div className="att-inline-error" role="alert">
                  <span>
                    <FaExclamationTriangle aria-hidden="true" />{" "}
                    {todayTimetableError}
                  </span>
                  <button
                    type="button"
                    className="att-retry-btn"
                    onClick={fetchTodayTimetable}
                  >
                    Retry
                  </button>
                </div>
              ) : todaySchedule.length === 0 ? (
                <div className="att-empty">
                  <div className="att-empty-icon">
                    <FaCalendarAlt aria-hidden="true" />
                  </div>
                  <h3>No classes scheduled today</h3>
                  <p>
                    Your timetable confirms there are no classes scheduled for
                    today.
                  </p>
                </div>
              ) : (
                <div
                  className="att-timeline"
                  role="list"
                  aria-label="Today's scheduled classes"
                >
                  {todaySchedule.map((item) => {
                    const status = item.statusInfo;
                    const icon =
                      status.key === "present" ? (
                        <FaCheckCircle aria-hidden="true" />
                      ) : status.key === "absent" ? (
                        <FaTimesCircle aria-hidden="true" />
                      ) : status.key === "not-recorded" ? (
                        <FaHourglassHalf aria-hidden="true" />
                      ) : status.key === "in-progress" ? (
                        <FaClock aria-hidden="true" />
                      ) : (
                        <FaInfoCircle aria-hidden="true" />
                      );
                    return (
                      <div
                        key={item.slotId}
                        className="att-slot-row"
                        role="listitem"
                      >
                        <div className="att-slot-time">
                          <span className="att-time-main">
                            {formatTime12HourTT(item.startTime)} –{" "}
                            {formatTime12HourTT(item.endTime)}
                          </span>
                          <span className="att-time-sub">
                            {item.isExtra
                              ? "Extra session"
                              : item.endTime
                                ? "Scheduled"
                                : "Time TBD"}
                          </span>
                        </div>
                        <div className="att-slot-main">
                          <div className="att-slot-subject">
                            {item.subject}
                            {item.isExtra && (
                              <span
                                className="att-badge neutral"
                                style={{
                                  marginLeft: "0.5rem",
                                  fontSize: "0.7rem",
                                  verticalAlign: "middle",
                                }}
                              >
                                Extra
                              </span>
                            )}
                          </div>
                          <div className="att-slot-meta">
                            <span className="att-meta-item">
                              <FaChalkboardTeacher size={12} aria-hidden="true" />{" "}
                              {item.teacher || "Faculty not specified"}
                            </span>
                            <span className="att-meta-item">
                              <FaDoorOpen size={12} aria-hidden="true" />{" "}
                              {item.room || "Room not specified"}
                            </span>
                          </div>
                        </div>
                        <div className="att-slot-status">
                          <span
                            className={`att-badge ${
                              status.tone === "success"
                                ? "present"
                                : status.tone === "danger"
                                  ? "absent"
                                  : status.key
                            }`}
                          >
                            {icon} {status.label}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* ================= 4. SUBJECT-WISE ATTENDANCE ================= */}
        <section className="att-page-section" aria-label="Subject-wise attendance">
          <div className="att-card">
            <div className="att-section-head">
              <div className="att-section-head-left">
                <h2 className="att-section-title">
                  <FaBook aria-hidden="true" /> Subject-wise Attendance
                </h2>
                <p className="att-section-sub">
                  Minimum 75% per subject required for exam eligibility
                </p>
              </div>
              <div className="att-head-meta">
                <span className="att-chip">
                  <FaInfoCircle size={12} aria-hidden="true" />{" "}
                  {subjectWise.length} subjects
                </span>
              </div>
            </div>

            {subjectWise.length === 0 ? (
              <div className="att-empty">
                <div className="att-empty-icon">
                  <FaBook aria-hidden="true" />
                </div>
                <h3>No Attendance Data</h3>
                <p>Attendance records will appear here once classes begin.</p>
              </div>
            ) : (
              <>
                <div className="att-desktop-table">
                  <table
                    className="att-table"
                    role="table"
                    aria-label="Subject-wise attendance"
                  >
                    <thead>
                      <tr>
                        <th scope="col">Subject</th>
                        <th scope="col">Code</th>
                        <th scope="col">Total</th>
                        <th scope="col">Present</th>
                        <th scope="col">Absent</th>
                        <th scope="col">Percentage</th>
                        <th scope="col">Guidance</th>
                        <th scope="col">Eligibility</th>
                      </tr>
                    </thead>
                    <tbody>
                      {subjectWise.map((sub, index) => {
                        const pct = Number(sub.percentage) || 0;
                        const ok = pct >= 75;
                        const fillColor = ok
                          ? BRAND_COLORS.success
                          : pct >= 60
                            ? BRAND_COLORS.warning
                            : BRAND_COLORS.danger;
                        const guidance = getSubjectGuidance(
                          sub.total,
                          sub.present,
                        );
                        const tipId = `sub-tip-${sub._id || index}`;
                        return (
                          <tr
                            key={sub._id || `${sub.subject}-${index}`}
                            className={sub.warning ? "att-row-warning" : ""}
                          >
                            <td>
                              <div className="att-subject-cell">
                                {sub.subject}
                              </div>
                            </td>
                            <td>
                              <span className="att-code-pill">
                                {sub.code || "—"}
                              </span>
                            </td>
                            <td className="att-num">{sub.total}</td>
                            <td className="att-present">
                              <FaCheckCircle
                                size={12}
                                style={{ marginRight: 4 }}
                                aria-hidden="true"
                              />
                              {sub.present}
                            </td>
                            <td className="att-absent">
                              <FaTimesCircle
                                size={12}
                                style={{ marginRight: 4 }}
                                aria-hidden="true"
                              />
                              {sub.absent}
                            </td>
                            <td>
                              <div className="att-pct-wrap">
                                <div className="att-pct-bar" aria-hidden="true">
                                  <div
                                    className="att-pct-fill"
                                    style={{
                                      width: `${Math.min(100, Math.max(0, pct))}%`,
                                      backgroundColor: fillColor,
                                    }}
                                  />
                                </div>
                                <span
                                  className="att-pct-val"
                                  style={{ color: fillColor }}
                                >
                                  {formatPercent(sub.percentage)}%
                                </span>
                              </div>
                            </td>
                            <td>
                              <span
                                className={`att-guidance-pill ${guidance.tone}`}
                              >
                                {guidance.text}
                              </span>
                            </td>
                            <td>
                              {sub.warning ? (
                                <span className="att-status-low">
                                  <FaExclamationTriangle
                                    size={14}
                                    aria-hidden="true"
                                  />
                                  Below 75%
                                  <TooltipButton
                                    id={tipId}
                                    label={`Eligibility info for ${sub.subject}`}
                                    content="Your attendance is below 75%. Please attend more classes to maintain exam eligibility."
                                    isActive={activeTooltip?.id === tipId}
                                    onOpen={openTooltip}
                                    onClose={closeTooltip}
                                  />
                                </span>
                              ) : (
                                <span className="att-status-good">
                                  <FaCheckCircle size={14} aria-hidden="true" />{" "}
                                  Eligible
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div
                  className="att-mobile-cards"
                  aria-label="Subject-wise attendance cards"
                >
                  {subjectWise.map((sub, index) => {
                    const pct = Number(sub.percentage) || 0;
                    const ok = pct >= 75;
                    const fillColor = ok
                      ? BRAND_COLORS.success
                      : pct >= 60
                        ? BRAND_COLORS.warning
                        : BRAND_COLORS.danger;
                    const guidance = getSubjectGuidance(sub.total, sub.present);
                    return (
                      <div
                        key={`mob-${sub._id || index}`}
                        className={`att-mobile-card ${sub.warning ? "warning" : ""}`}
                      >
                        <div className="att-mobile-card-head">
                          <div>
                            <div className="att-subject-cell">
                              {sub.subject}
                            </div>
                            <span className="att-code-pill">
                              {sub.code || "—"}
                            </span>
                          </div>
                          {sub.warning ? (
                            <span className="att-status-low">
                              <FaExclamationTriangle
                                size={13}
                                aria-hidden="true"
                              />{" "}
                              Below 75%
                            </span>
                          ) : (
                            <span className="att-status-good">
                              <FaCheckCircle size={13} aria-hidden="true" />{" "}
                              Eligible
                            </span>
                          )}
                        </div>
                        <div className="att-pct-wrap">
                          <div className="att-pct-bar" aria-hidden="true">
                            <div
                              className="att-pct-fill"
                              style={{
                                width: `${Math.min(100, Math.max(0, pct))}%`,
                                backgroundColor: fillColor,
                              }}
                            />
                          </div>
                          <span
                            className="att-pct-val"
                            style={{ color: fillColor }}
                          >
                            {formatPercent(sub.percentage)}%
                          </span>
                        </div>
                        <div className="att-mobile-metrics">
                          <div>
                            <div className="att-mobile-metric-label">Total</div>
                            <div className="att-mobile-metric-val">
                              {sub.total}
                            </div>
                          </div>
                          <div>
                            <div className="att-mobile-metric-label">
                              Present
                            </div>
                            <div className="att-mobile-metric-val att-present">
                              {sub.present}
                            </div>
                          </div>
                          <div>
                            <div className="att-mobile-metric-label">
                              Absent
                            </div>
                            <div className="att-mobile-metric-val att-absent">
                              {sub.absent}
                            </div>
                          </div>
                        </div>
                        <div>
                          <span
                            className={`att-guidance-pill ${guidance.tone}`}
                          >
                            {guidance.text}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            <div className="att-card-footer">
              <div className="att-foot-note">
                <FaLightbulb
                  style={{ color: "#d97706" }}
                  aria-hidden="true"
                />
                <span>
                  <strong>Important:</strong> Minimum 75% attendance required in
                  each subject to be eligible for exams.
                </span>
              </div>
              <button
                type="button"
                onClick={handleDownloadReport}
                className="att-btn-secondary"
                aria-label="Download attendance report as PDF"
              >
                <FaDownload size={14} aria-hidden="true" /> Download Report
              </button>
            </div>
          </div>
        </section>

        {/* ================= 5. SESSION-WISE REPORT ================= */}
        <section className="att-page-section" aria-label="Session-wise report">
          <div className="att-card">
            <div className="att-section-head">
              <div className="att-section-head-left">
                <h2 className="att-section-title">
                  <FaClipboardList aria-hidden="true" /> Session-wise Report
                </h2>
                <p className="att-section-sub">
                  Detailed attendance records by session
                </p>
              </div>
              <div className="att-head-meta">
                <span className="att-chip">
                  <FaInfoCircle size={12} aria-hidden="true" />{" "}
                  {filteredSessions.length} sessions
                </span>
              </div>
            </div>

            <div
              className="att-status-tabs"
              role="group"
              aria-label="Filter sessions by attendance status"
            >
              <button
                type="button"
                className={`att-status-tab ${sessionStatusFilter === "ALL" ? "active" : ""}`}
                aria-pressed={sessionStatusFilter === "ALL"}
                onClick={() => setSessionStatusFilter("ALL")}
              >
                All ({sessions.length})
              </button>
              <button
                type="button"
                className={`att-status-tab ${sessionStatusFilter === "ABSENT" ? "active" : ""}`}
                aria-pressed={sessionStatusFilter === "ABSENT"}
                onClick={() => setSessionStatusFilter("ABSENT")}
              >
                <FaTimesCircle size={12} aria-hidden="true" /> Absent (
                {absentSessionCount})
              </button>
              <button
                type="button"
                className={`att-status-tab ${sessionStatusFilter === "PRESENT" ? "active" : ""}`}
                aria-pressed={sessionStatusFilter === "PRESENT"}
                onClick={() => setSessionStatusFilter("PRESENT")}
              >
                <FaCheckCircle size={12} aria-hidden="true" /> Present (
                {presentSessionCount})
              </button>
            </div>

            {filteredSessions.length === 0 ? (
              <div className="att-empty">
                <div className="att-empty-icon">
                  <FaClipboardList aria-hidden="true" />
                </div>
                <h3>No Attendance Records</h3>
                <p>
                  {sessions.length === 0
                    ? "Your attendance records will appear here once classes begin."
                    : "No sessions match the selected status filter."}
                </p>
              </div>
            ) : (
              <>
                <div className="att-desktop-table">
                  <table
                    className="att-table"
                    role="table"
                    aria-label="Session-wise attendance records"
                  >
                    <thead>
                      <tr>
                        <th scope="col">Date</th>
                        <th scope="col">Subject</th>
                        <th scope="col">Lecture</th>
                        <th scope="col">Time</th>
                        <th scope="col">Room</th>
                        <th scope="col">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedSessions.map((session, index) => {
                        const sStatus = String(
                          session.status || "",
                        ).toUpperCase();
                        const isPresent = sStatus === "PRESENT";
                        const isAbsent = sStatus === "ABSENT";
                        const dateObj = session.date
                          ? new Date(session.date)
                          : null;
                        const validDate =
                          dateObj && !Number.isNaN(dateObj.getTime());
                        return (
                          <tr
                            key={
                              session.sessionId ||
                              session._id ||
                              `${session.date}-${index}`
                            }
                          >
                            <td>
                              <div className="att-session-date">
                                {validDate
                                  ? dateObj.toLocaleDateString("en-IN", {
                                      weekday: "short",
                                      day: "numeric",
                                      month: "short",
                                    })
                                  : session.date || "—"}
                              </div>
                              <div className="att-session-sub">
                                {validDate
                                  ? dateObj.toLocaleDateString("en-IN")
                                  : ""}
                              </div>
                            </td>
                            <td>
                              <div className="att-subject-cell">
                                {session.subject || "—"}
                              </div>
                              <div className="att-session-sub">
                                {session.teacher && session.teacher !== "N/A"
                                  ? session.teacher
                                  : "Faculty not specified"}
                              </div>
                            </td>
                            <td className="att-num">
                              {session.lectureNumber
                                ? `Lecture ${session.lectureNumber}`
                                : "—"}
                            </td>
                            <td>
                              <div className="att-num">
                                {session.startTime && session.endTime
                                  ? `${formatTime12HourTT(session.startTime)} – ${formatTime12HourTT(session.endTime)}`
                                  : session.startTime || "—"}
                              </div>
                            </td>
                            <td>
                              <span className="att-code-pill">
                                {session.room && session.room !== "N/A"
                                  ? session.room
                                  : "N/A"}
                              </span>
                            </td>
                            <td>
                              <span
                                className={`att-record-badge ${isPresent ? "present" : isAbsent ? "absent" : ""}`}
                              >
                                {isPresent ? (
                                  <FaCheckCircle size={12} aria-hidden="true" />
                                ) : isAbsent ? (
                                  <FaTimesCircle size={12} aria-hidden="true" />
                                ) : (
                                  <FaInfoCircle size={12} aria-hidden="true" />
                                )}
                                {sStatus || "N/A"}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div
                  className="att-mobile-cards"
                  aria-label="Session-wise attendance cards"
                >
                  {paginatedSessions.map((session, index) => {
                    const sStatus = String(session.status || "").toUpperCase();
                    const isPresent = sStatus === "PRESENT";
                    const isAbsent = sStatus === "ABSENT";
                    const dateObj = session.date
                      ? new Date(session.date)
                      : null;
                    const validDate =
                      dateObj && !Number.isNaN(dateObj.getTime());
                    return (
                      <div
                        key={`mob-sess-${session.sessionId || session._id || index}`}
                        className="att-mobile-card"
                      >
                        <div className="att-mobile-card-head">
                          <div>
                            <div className="att-subject-cell">
                              {session.subject || "—"}
                            </div>
                            <div className="att-session-sub">
                              {validDate
                                ? dateObj.toLocaleDateString("en-IN", {
                                    weekday: "short",
                                    day: "numeric",
                                    month: "short",
                                    year: "numeric",
                                  })
                                : session.date || "—"}
                            </div>
                          </div>
                          <span
                            className={`att-record-badge ${isPresent ? "present" : isAbsent ? "absent" : ""}`}
                          >
                            {isPresent ? (
                              <FaCheckCircle size={12} aria-hidden="true" />
                            ) : isAbsent ? (
                              <FaTimesCircle size={12} aria-hidden="true" />
                            ) : (
                              <FaInfoCircle size={12} aria-hidden="true" />
                            )}
                            {sStatus || "N/A"}
                          </span>
                        </div>
                        <div className="att-slot-meta">
                          <span className="att-meta-item">
                            <FaClock size={12} aria-hidden="true" />
                            {session.startTime && session.endTime
                              ? `${formatTime12HourTT(session.startTime)} – ${formatTime12HourTT(session.endTime)}`
                              : session.startTime || "—"}
                          </span>
                          <span className="att-meta-item">
                            <FaDoorOpen size={12} aria-hidden="true" />
                            {session.room && session.room !== "N/A"
                              ? session.room
                              : "N/A"}
                          </span>
                          {session.teacher && session.teacher !== "N/A" && (
                            <span className="att-meta-item">
                              <FaChalkboardTeacher
                                size={12}
                                aria-hidden="true"
                              />
                              {session.teacher}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            <Pagination
              page={currentPage}
              totalPages={totalSessionPages}
              setPage={setCurrentPage}
            />
          </div>
        </section>

        {activeTooltip && (
          <div
            role="tooltip"
            className="att-tooltip-popover"
            style={{
              top: activeTooltip.top,
              left: activeTooltip.left,
            }}
          >
            <div style={{ display: "flex", alignItems: "flex-start", gap: "0.45rem" }}>
              <FaInfoCircle
                style={{ color: BRAND_COLORS.primary, marginTop: 2, flexShrink: 0 }}
                aria-hidden="true"
              />
              <span>{activeTooltip.content}</span>
            </div>
          </div>
        )}
      </div>
    </motion.div>
  );
}

function TooltipButton({ id, label, content, isActive, onOpen, onClose }) {
  return (
    <button
      type="button"
      className="att-tooltip-trigger"
      aria-label={label}
      aria-expanded={isActive}
      onMouseEnter={(e) => onOpen(id, content, e.currentTarget)}
      onMouseLeave={onClose}
      onFocus={(e) => onOpen(id, content, e.currentTarget)}
      onBlur={onClose}
      onClick={(e) => {
        if (isActive) onClose();
        else onOpen(id, content, e.currentTarget);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <FaQuestionCircle size={13} aria-hidden="true" />
    </button>
  );
}

function FormField({ htmlFor, icon, label, children }) {
  return (
    <div style={{ marginBottom: "0.25rem" }}>
      <label
        htmlFor={htmlFor}
        style={{
          display: "flex",
          alignItems: "center",
          gap: "0.45rem",
          marginBottom: "0.4rem",
          fontWeight: 600,
          color: "#1e293b",
          fontSize: "0.9rem",
        }}
      >
        {icon}
        {label}
      </label>
      {children}
    </div>
  );
}

function SummaryCard({
  id,
  title,
  value,
  icon,
  color,
  tooltip,
  activeTooltipId,
  onOpenTooltip,
  onCloseTooltip,
}) {
  return (
    <div className="att-summary-card">
      <div
        className="att-summary-icon"
        style={{ backgroundColor: `${color}15`, color }}
        aria-hidden="true"
      >
        {icon}
      </div>
      <div style={{ minWidth: 0 }}>
        <div className="att-summary-label">
          <span>{title}</span>
          <TooltipButton
            id={id}
            label={`More information about ${title}`}
            content={tooltip}
            isActive={activeTooltipId === id}
            onOpen={onOpenTooltip}
            onClose={onCloseTooltip}
          />
        </div>
        <div className="att-summary-val">{value}</div>
      </div>
    </div>
  );
}

const inputStyle = {
  width: "100%",
  padding: "0.75rem 1rem",
  borderRadius: "10px",
  border: "1px solid #cbd5e1",
  fontSize: "0.95rem",
  backgroundColor: "#fff",
  color: "#1e293b",
  fontWeight: 500,
  boxSizing: "border-box",
};

const selectStyle = {
  ...inputStyle,
  appearance: "none",
  paddingRight: "2.25rem",
  backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='%234a5568' viewBox='0 0 16 16'%3E%3Cpath d='M7.247 11.14 2.451 5.658C1.885 5.013 2.345 4 3.204 4h9.592a1 1 0 0 1 .753 1.659l-4.796 5.48a1 1 0 0 1-1.506 0z'/%3E%3C/svg%3E")`,
  backgroundRepeat: "no-repeat",
  backgroundPosition: "right 0.85rem center",
  backgroundSize: "16px",
};
