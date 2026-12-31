import React, { useEffect, useLayoutEffect, useState, useContext, useMemo, useRef, useCallback } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import api from "../../../../api/axios";
import { AuthContext } from "../../../../auth/AuthContext";
import Loading from "../../../../components/Loading";
import Breadcrumb from "../../../../components/Breadcrumb";
import ApiError from "../../../../components/ApiError";
import { toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import ConfirmModal from "../../../../components/ConfirmModal";
import SearchableSelect from "../../../../components/SearchableSelect";
import { filterEligibleSubstituteTeachers } from "../../../../utils/substituteEligibility.util";
import { logger } from "../../../../utils/logger";
import {
  FaCalendarAlt,
  FaChalkboardTeacher,
  FaDoorOpen,
  FaEdit,
  FaTrash,
  FaPlus,
  FaSyncAlt,
  FaCheckCircle,
  FaTimesCircle,
  FaInfoCircle,
  FaArrowLeft,
  FaUniversity,
  FaLayerGroup,
  FaBook,
  FaClock,
  FaLock,
  FaUserShield,
  FaExclamationTriangle,
  FaLightbulb,
  FaGraduationCap,
  FaShieldAlt,
  FaArchive,
  FaUserPlus,
} from "react-icons/fa";
import { motion, AnimatePresence } from "framer-motion";

/**
 * Format a Date as YYYY-MM-DD using LOCAL date parts (not toISOString which uses UTC).
 * This avoids off-by-one-day issues for timezones ahead of UTC (like IST).
 */
const toLocalDateStr = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * Parse a YYYY-MM-DD string to a local Date object without timezone shift.
 */
const parseLocalDate = (dateStr) => {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d); // month is 0-indexed
};

const getCurrentMonToSatRange = () => {
  const today = new Date();
  const dayOfWeek = today.getDay();
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(today);
  monday.setDate(today.getDate() + mondayOffset);
  const saturday = new Date(monday);
  saturday.setDate(monday.getDate() + 5);
  return {
    startDate: toLocalDateStr(monday),
    endDate: toLocalDateStr(saturday),
  };
};

const formatWeekSpanLabel = (startStr, endStr) => {
  const start = parseLocalDate(startStr);
  const end = parseLocalDate(endStr);
  const startMonth = start.toLocaleDateString("en-US", { month: "short" });
  const endMonth = end.toLocaleDateString("en-US", { month: "short" });
  const endYear = end.toLocaleDateString("en-US", { year: "numeric" });
  if (startMonth === endMonth) {
    return `${startMonth} ${start.getDate()} - ${end.getDate()}, ${endYear}`;
  }
  return `${startMonth} ${start.getDate()} - ${endMonth} ${end.getDate()}, ${endYear}`;
};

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
  slotTypes: {
    LECTURE: { bg: "#dbeafe", text: "#1e40af", border: "#bfdbfe" },
    LAB: { bg: "#ffedd5", text: "#c2410c", border: "#fed7aa" },
    TUTORIAL: { bg: "#dcfce7", text: "#15803d", border: "#bbf7d0" },
    PRACTICAL: { bg: "#ede9fe", text: "#5b21b6", border: "#ddd6fe" },
  },
};

// Animation Variants
const fadeInVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: (i) => ({
    opacity: 1,
    y: 0,
    transition: { delay: i * 0.05, duration: 0.6, ease: "easeOut" },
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
  initial: { scale: 1 },
  pulse: {
    scale: [1, 1.05, 1],
    transition: { duration: 2, repeat: Infinity, ease: "easeInOut" },
  },
};

const spinVariants = {
  animate: {
    rotate: 360,
    transition: { duration: 1, repeat: Infinity, ease: "linear" },
  },
};

const scaleVariants = {
  hidden: { scale: 0.9, opacity: 0 },
  visible: { scale: 1, opacity: 1, transition: { duration: 0.3 } },
  exit: { scale: 0.9, opacity: 0, transition: { duration: 0.2 } },
};

const DAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT"];
const DAY_MAP = {
  0: "SUN",
  1: "MON",
  2: "TUE",
  3: "WED",
  4: "THU",
  5: "FRI",
  6: "SAT",
};
const DAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

// Helper function to format time in 12-hour format with AM/PM
const formatTime12Hour = (time24) => {
  if (!time24) return "";
  const [hours, minutes] = time24.split(":").map(Number);
  const period = hours >= 12 ? "PM" : "AM";
  const hours12 = hours % 12 || 12; // Convert 0 to 12 for 12 AM
  return `${hours12}:${minutes.toString().padStart(2, "0")} ${period}`;
};

const DEFAULT_INITIAL_TIME_ROWS = [
  { start: "09:00", end: "10:00" },
  { start: "10:00", end: "11:00" },
  { start: "11:00", end: "12:00" },
  { start: "12:00", end: "13:00" },
];

const addMinutesToTime = (timeStr, minutesToAdd = 60) => {
  if (!timeStr || !/^\d{2}:\d{2}$/.test(timeStr)) return "09:00";
  const [h, m] = timeStr.split(":").map(Number);
  const total = Math.min(23 * 60 + 59, Math.max(0, h * 60 + m + minutesToAdd));
  const nh = String(Math.floor(total / 60)).padStart(2, "0");
  const nm = String(total % 60).padStart(2, "0");
  return `${nh}:${nm}`;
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

export default function WeeklyTimetable() {
  const { user } = useContext(AuthContext);
  const { timetableId } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const includeArchived = searchParams.get("includeArchived") === "true";

  const [timetable, setTimetable] = useState(null);
  const [weekly, setWeekly] = useState({});
  const [holidays, setHolidays] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [modalError, setModalError] = useState("");
  const [subjects, setSubjects] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [form, setForm] = useState({
    timetable_id: "",
    day: "",
    startTime: "",
    endTime: "",
    subject_id: "",
    teacher_id: "",
    room: "",
    slotType: "LECTURE",
  });
  const [editSlot, setEditSlot] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    action: "delete",
    slotId: null,
    title: "",
    message: "",
    type: "danger",
  });
  const [publishing, setPublishing] = useState(false);
  const [customTimeRows, setCustomTimeRows] = useState(DEFAULT_INITIAL_TIME_ROWS);
  const [removedDefaultRows, setRemovedDefaultRows] = useState([]);
  const [editingRowKey, setEditingRowKey] = useState(null);
  const [rowTimeDraft, setRowTimeDraft] = useState({ start: "", end: "" });
  const [savingRowTime, setSavingRowTime] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [isRetrying, setIsRetrying] = useState(false);
  const [timetableIdForSchedule, setTimetableIdForSchedule] = useState(null);
  const [isNavigating, setIsNavigating] = useState(false);
  const [hasNavigatedWeek, setHasNavigatedWeek] = useState(false);
  const [navbarOffset, setNavbarOffset] = useState(null);
  const [isStickyHeaderVisible, setIsStickyHeaderVisible] = useState(false);
  const [colWidths, setColWidths] = useState([]);

  const toolbarChromeRef = useRef(null);
  const tableScrollRef = useRef(null);
  const stickyHeaderScrollRef = useRef(null);
  const tableRef = useRef(null);
  const theadRef = useRef(null);
  const [substituteModal, setSubstituteModal] = useState({
    isOpen: false,
    slot: null,
    substituteTeacher: "",
    reason: "",
  });
  const [assigningSubstitute, setAssigningSubstitute] = useState(false);

  // Date range state for navigation (Monday to Saturday)
  const [dateRange, setDateRange] = useState(() => getCurrentMonToSatRange());

  // Tooltip state
  const [showTooltip, setShowTooltip] = useState(false);
  const [tooltipContent, setTooltipContent] = useState("");
  const [tooltipPosition, setTooltipPosition] = useState({ top: 0, left: 0 });

  // Info modal state
  const [showInfoModal, setShowInfoModal] = useState(false);
  const [infoContent, setInfoContent] = useState("");

  const isReadOnly = includeArchived && timetable?.status === "ARCHIVED";

  // ✅ FIXED: Only HOD and COLLEGE_ADMIN can manage timetables.
  // This prevents 403 Forbidden errors when regular TEACHERs try to fetch restricted data.
  // Read-only mode is enforced when viewing an ARCHIVED timetable via ?includeArchived=true
  const canManageTimetable = useMemo(() => {
    return (
      (user?.role === "COLLEGE_ADMIN" || user?.role === "HOD") &&
      !isReadOnly
    );
  }, [user, isReadOnly]);

  // Build visible time period rows dynamically from saved slots + custom rows
  const timeRows = useMemo(() => {
    const map = new Map();
    const removedSet = new Set(removedDefaultRows);
    customTimeRows.forEach((r) => {
      if (r?.start && r?.end) {
        const key = `${r.start}-${r.end}`;
        if (!removedSet.has(key)) {
          map.set(key, { start: r.start, end: r.end });
        }
      }
    });
    Object.values(weekly || {})
      .flat()
      .forEach((slot) => {
        if (slot?.startTime && slot?.endTime && !slot?.isHolidayOnly) {
          const key = `${slot.startTime}-${slot.endTime}`;
          map.set(key, { start: slot.startTime, end: slot.endTime });
        }
      });
    return Array.from(map.values()).sort((a, b) =>
      a.start !== b.start
        ? a.start.localeCompare(b.start)
        : a.end.localeCompare(b.end),
    );
  }, [customTimeRows, removedDefaultRows, weekly]);

  // Measure fixed navbar height so sticky toolbar & day header sit directly below it without clipping
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const measureNavbar = () => {
      const navEl = document.querySelector(".layout-main .navbar, .navbar");
      if (navEl && typeof navEl.getBoundingClientRect === "function") {
        const rect = navEl.getBoundingClientRect();
        if (rect.height > 0) {
          setNavbarOffset(Math.round(Math.max(0, rect.bottom)));
        }
      }
    };

    measureNavbar();
    window.addEventListener("resize", measureNavbar);

    let ro;
    const navEl = document.querySelector(".layout-main .navbar, .navbar");
    if (navEl && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(measureNavbar);
      ro.observe(navEl);
    }

    return () => {
      window.removeEventListener("resize", measureNavbar);
      if (ro) ro.disconnect();
    };
  }, []);

  // Keep sticky day header column widths & visibility synced with real table & single vertical page scroll
  const syncStickyHeader = useCallback(() => {
    const theadEl = theadRef.current;
    const tableEl = tableRef.current;
    const toolbarEl = toolbarChromeRef.current;
    if (!theadEl || !tableEl || !toolbarEl) {
      setIsStickyHeaderVisible(false);
      return;
    }

    const thEls = Array.from(theadEl.querySelectorAll("th"));
    if (thEls.length > 0) {
      const measured = thEls.map((th) => th.getBoundingClientRect().width);
      if (measured.some((w) => w > 0)) {
        setColWidths((prev) =>
          prev.length === measured.length &&
          prev.every((val, idx) => Math.abs(val - measured[idx]) < 0.5)
            ? prev
            : measured,
        );
      }
    }

    const theadRect = theadEl.getBoundingClientRect();
    const tableRect = tableEl.getBoundingClientRect();
    const toolbarRect = toolbarEl.getBoundingClientRect();
    const shouldShow =
      theadRect.height > 0 &&
      theadRect.top < toolbarRect.bottom - 1 &&
      tableRect.bottom > toolbarRect.bottom + theadRect.height;

    setIsStickyHeaderVisible((prev) => (prev === shouldShow ? prev : shouldShow));
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || loading || error) return undefined;

    let rafId = null;
    const scheduleSync = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        syncStickyHeader();
      });
    };

    syncStickyHeader();
    window.addEventListener("scroll", scheduleSync, { passive: true });
    window.addEventListener("resize", scheduleSync);

    let ro;
    if (typeof ResizeObserver !== "undefined" && tableRef.current) {
      ro = new ResizeObserver(scheduleSync);
      ro.observe(tableRef.current);
      if (toolbarChromeRef.current) {
        ro.observe(toolbarChromeRef.current);
      }
    }

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", scheduleSync);
      window.removeEventListener("resize", scheduleSync);
      if (ro) ro.disconnect();
    };
  }, [loading, error, syncStickyHeader, weekly, holidays, timeRows]);

  useLayoutEffect(() => {
    if (
      isStickyHeaderVisible &&
      stickyHeaderScrollRef.current &&
      tableScrollRef.current
    ) {
      stickyHeaderScrollRef.current.scrollLeft =
        tableScrollRef.current.scrollLeft;
    }
  }, [isStickyHeaderVisible]);

  const handleTableHorizontalScroll = useCallback((e) => {
    if (stickyHeaderScrollRef.current) {
      stickyHeaderScrollRef.current.scrollLeft = e.currentTarget.scrollLeft;
    }
  }, []);

  /* ================= LOAD WEEKLY ================= */
  useEffect(() => {
     if (!timetableId) {
       const loadTeacherWeekly = async () => {
         try {
           setLoading(true);
           setError(null);
           const res = await api.get("/timetable/weekly");
           setWeekly(res.data.weekly || {});
           setHolidays(res.data?.holidays || {});
         } catch (err) {
           const errorMessage = err.response?.data?.message || "Failed to load weekly timetable. Please try again.";
           const statusCode = err.response?.status;
            setError({ message: errorMessage, statusCode, errorCode: err.response?.data?.code });
         } finally {
           setLoading(false);
         }
       };
       loadTeacherWeekly();
       return;
     }

      const load = async () => {
        if (!timetableId) return;

        try {
          setLoading(true);
          setError(null);
          const url = `/timetable/${timetableId}/weekly${includeArchived ? "?includeArchived=true" : ""}`;
          const res = await api.get(url);
          setTimetable(res.data?.timetable);
          setWeekly(res.data?.weekly || {});
          setHolidays(res.data?.holidays || {});

            if (res.data?.timetable) {
            setForm((f) => ({ ...f, timetable_id: res.data.timetable._id }));
            
            // ✅ FIXED: Only fetch subjects/teachers if user has management permissions
            if (canManageTimetable) {
              try {
                const subRes = await api.get(`/subjects/course/${res.data.timetable.course_id}?semester=${res.data.timetable.semester}`);
                setSubjects(subRes.data || []);
              } catch (subErr) {
               logger.warn("Failed to load subjects:", subErr.response?.status);
               setSubjects([]);
             }

             try {
               const teachRes = await api.get(`/teachers/department/${res.data.timetable.department_id}`);
               setTeachers(teachRes.data || []);
             } catch (teachErr) {
               logger.warn("Failed to load teachers:", teachErr.response?.status);
               setTeachers([]);
             }
           }
         }
       } catch (err) {
         const errorMessage = err.response?.data?.message || "Failed to load weekly timetable. Please try again.";
         const statusCode = err.response?.status;
          setError({ message: errorMessage, statusCode, errorCode: err.response?.data?.code });
       } finally {
         setLoading(false);
       }
     };

      load();
    }, [timetableId, user]);

  // Handle retry action
  const handleRetry = async () => {
    if (retryCount >= 3) return;
    setIsRetrying(true);
    setRetryCount((prev) => prev + 1);
    setError(null);
    setLoading(true);

    try {
       if (!timetableId) {
         const res = await api.get("/timetable/weekly");
         setWeekly(res.data.weekly || {});
         setHolidays(res.data?.holidays || {});
        } else {
          const url = `/timetable/${timetableId}/weekly${includeArchived ? "?includeArchived=true" : ""}`;
          const res = await api.get(url);
          setTimetable(res.data?.timetable || null);
          setWeekly(res.data?.weekly || {});
          setHolidays(res.data?.holidays || {});

          if (res.data?.timetable && !isReadOnly) {
            setForm((f) => ({ ...f, timetable_id: res.data.timetable._id }));

             if (canManageTimetable) {
              try {
                const subRes = await api.get(`/subjects/course/${res.data.timetable.course_id}?semester=${res.data.timetable.semester}`);
                setSubjects(subRes.data || []);
              } catch (subErr) {
                setSubjects([]);
              }

              try {
                const teachRes = await api.get(`/teachers/department/${res.data.timetable.department_id}`);
                setTeachers(teachRes.data || []);
              } catch (teachErr) {
                setTeachers([]);
              }
            }
          }
        }
       setError(null);
     } catch (err) {
      const errorMessage = err.response?.data?.message || "Failed to load weekly timetable. Please try again.";
      const statusCode = err.response?.status;
       setError({ message: errorMessage, statusCode, errorCode: err.response?.data?.code });
    } finally {
      setLoading(false);
      setIsRetrying(false);
    }
  };

  // Handle go back action
  const handleGoBack = () => {
    navigate(-1);
  };

  /* ================= REFRESH WEEKLY ================= */
  const refreshWeekly = async (targetWeekStart = dateRange.startDate) => {
    try {
      if (!timetableId) {
        const res = await api.get("/timetable/weekly");
        setWeekly(res.data.weekly || {});
        setHolidays(res.data?.holidays || {});
      } else {
        const params = new URLSearchParams();
        if (includeArchived) params.set("includeArchived", "true");
        if (targetWeekStart) params.set("weekStartDate", targetWeekStart);
        const qs = params.toString();
        const res = await api.get(
          `/timetable/${timetableId}/weekly${qs ? `?${qs}` : ""}`,
        );
        setTimetable(res.data?.timetable || null);
        setWeekly(res.data?.weekly || {});
        setHolidays(res.data?.holidays || {});

        if (res.data?.timetable && canManageTimetable) {
          try {
            const subRes = await api.get(`/subjects/course/${res.data.timetable.course_id}?semester=${res.data.timetable.semester}`);
            setSubjects(subRes.data || []);
          } catch (subErr) {
            setSubjects([]);
          }

          try {
            const teachRes = await api.get(`/teachers/department/${res.data.timetable.department_id}`);
            setTeachers(teachRes.data || []);
          } catch (teachErr) {
            setTeachers([]);
          }
        }
      }
    } catch (err) {
      logger.error("Failed to refresh weekly timetable:", err.response?.status, err.response?.data?.code);
    }
  };

  /* ================= FETCH SCHEDULE FOR DATE RANGE ================= */
  const fetchScheduleForDateRange = async (startDate, endDate) => {
    if (!timetableId && !timetableIdForSchedule) {
      await refreshWeekly();
      return;
    }

    const effectiveTimetableId = timetableId || timetableIdForSchedule;

    try {
      setHasNavigatedWeek(true);
      setIsNavigating(true);
      setError(null);

      const res = await api.get(`/timetable/${effectiveTimetableId}/schedule`, {
        params: {
          startDate,
          endDate,
          includeTemplateSlots: true,
          ...(includeArchived ? { includeArchived: true } : {}),
        },
      });

      const scheduleObj =
        res.data?.schedule !== undefined ? res.data : res.data?.data || {};
      const schedule = Array.isArray(scheduleObj.schedule)
        ? scheduleObj.schedule
        : [];
      const timetableData = scheduleObj.timetable || null;

      if (timetableData) {
        setTimetable(timetableData);
        if (!form.timetable_id) {
          setForm((f) => ({ ...f, timetable_id: timetableData._id }));
        }
      }

      if (schedule && schedule.length > 0) {
        const weeklyData = { MON: [], TUE: [], WED: [], THU: [], FRI: [], SAT: [] };
        const holidayMap = {};

        schedule.forEach((daySchedule) => {
          const date = parseLocalDate(daySchedule.date);
          const dayName = DAY_MAP[date.getDay()];

          if (!weeklyData[dayName]) return;

          const daySlots = Array.isArray(daySchedule.slots) ? daySchedule.slots : [];
          const holidayMarkerSlot = daySlots.find((s) => s?.isHolidayOnly);
          const isFullDayHoliday =
            Boolean(daySchedule.isFullDayHoliday) ||
            (Boolean(daySchedule.isHoliday) && Boolean(holidayMarkerSlot));

          if (isFullDayHoliday) {
            holidayMap[dayName] = {
              exceptionId: daySchedule.holidayExceptionId || holidayMarkerSlot?.exception?.exceptionId || null,
              date: daySchedule.date,
              reason:
                daySchedule.holidayReason ||
                holidayMarkerSlot?.exception?.reason ||
                "Holiday",
              isFullDay: true,
            };
          }

          const visibleSlots = daySlots
            .filter((slot) => !slot?.isHolidayOnly)
            .map((slot) => ({
              ...slot,
              exceptionDate: daySchedule.date,
            }));

          if (visibleSlots.length > 0) {
            weeklyData[dayName].push(...visibleSlots);
          }
        });

        setWeekly(weeklyData);
        setHolidays(holidayMap);
      } else {
        setWeekly({ MON: [], TUE: [], WED: [], THU: [], FRI: [], SAT: [] });
        setHolidays({});
      }
    } catch (err) {
      logger.error("Schedule fetch error:", err.response?.status, err.response?.data?.code);
      await refreshWeekly();
    } finally {
      setIsNavigating(false);
    }
  };

  /* ================= WEEK NAVIGATION ================= */
  const goToPreviousWeek = async () => {
    const start = new Date(dateRange.startDate.replace(/-/g, "/"));
    start.setDate(start.getDate() - 7);
    const end = new Date(dateRange.endDate.replace(/-/g, "/"));
    end.setDate(end.getDate() - 7);
    const newStartStr = toLocalDateStr(start);
    const newEndStr = toLocalDateStr(end);
    setDateRange({ startDate: newStartStr, endDate: newEndStr });
    await fetchScheduleForDateRange(newStartStr, newEndStr);
  };

  const goToNextWeek = async () => {
    const start = new Date(dateRange.startDate.replace(/-/g, "/"));
    start.setDate(start.getDate() + 7);
    const end = new Date(dateRange.endDate.replace(/-/g, "/"));
    end.setDate(end.getDate() + 7);
    const newStartStr = toLocalDateStr(start);
    const newEndStr = toLocalDateStr(end);
    setDateRange({ startDate: newStartStr, endDate: newEndStr });
    await fetchScheduleForDateRange(newStartStr, newEndStr);
  };

  const goToCurrentWeek = async () => {
    const { startDate: newStartStr, endDate: newEndStr } = getCurrentMonToSatRange();
    setDateRange({ startDate: newStartStr, endDate: newEndStr });
    await fetchScheduleForDateRange(newStartStr, newEndStr);
  };

  const formatDateRange = () => formatWeekSpanLabel(dateRange.startDate, dateRange.endDate);

  /* ================= AUTO SET TEACHER ================= */
  useEffect(() => {
    if (!form.subject_id) return;
    const subject = subjects.find((s) => s._id === form.subject_id);
    if (subject?.teacher_id?._id) {
      setForm((prev) => ({ ...prev, teacher_id: subject.teacher_id._id }));
    }
  }, [form.subject_id, subjects]);

  /* ================= ACTIONS ================= */
  const openCreate = (day, time) => {
    setEditSlot(null);
    setForm({
      timetable_id: timetable?._id || "",
      day,
      startTime: time.start,
      endTime: time.end,
      subject_id: "",
      teacher_id: "",
      room: "",
      slotType: "LECTURE",
    });
    setShowModal(true);
  };

  const openEdit = (slot, day) => {
    setEditSlot(slot);
    setForm({
      timetable_id: timetable?._id || "",
      day,
      startTime: slot.startTime,
      endTime: slot.endTime,
      subject_id: slot.subject_id?._id || "",
      teacher_id: slot.teacher_id?._id || "",
      room: slot.room || "",
      slotType: slot.slotType || "LECTURE",
    });
    setShowModal(true);
  };

  const submitSlot = async () => {
    if (!form.subject_id) {
      setModalError("Please select a subject");
      return;
    }
    if (!form.startTime || !form.endTime || form.startTime >= form.endTime) {
      setModalError("Start time must be before end time");
      return;
    }

    setSubmitting(true);
    setModalError("");

    try {
      const payload = {
        ...form,
        room: form.room ? form.room.trim().toUpperCase() : "",
        weekStartDate: dateRange.startDate,
      };
      if (editSlot) {
        await api.put(`/timetable/slot/${editSlot._id}`, payload);
      } else {
        await api.post("/timetable/slot", payload);
      }

      const rowKey = `${form.startTime}-${form.endTime}`;
      setRemovedDefaultRows((prev) => prev.filter((k) => k !== rowKey));
      setCustomTimeRows((prev) => {
        const exists = prev.some(
          (r) => r.start === form.startTime && r.end === form.endTime,
        );
        return exists
          ? prev
          : [...prev, { start: form.startTime, end: form.endTime }];
      });

      setShowModal(false);
      toast.success(
        editSlot ? "Slot updated successfully!" : "Slot added successfully!",
        { position: "top-right", autoClose: 3000, icon: <FaCheckCircle /> }
      );
      if (hasNavigatedWeek) {
        await fetchScheduleForDateRange(dateRange.startDate, dateRange.endDate);
      } else {
        await refreshWeekly();
      }
    } catch (err) {
      const errorMsg = err.response?.data?.message || "Cannot modify published timetable or only HOD has access.";
      setModalError(errorMsg);
      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      const isAuthError =
        statusCode === 401 ||
        (errorCode && AUTH_ERROR_CODES.has(errorCode));
      if (!isAuthError) {
        toast.error(errorMsg, { position: "top-right", autoClose: 5000, icon: <FaExclamationTriangle /> });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const showDeleteConfirm = (slotId) => {
    setConfirmModal({
      isOpen: true,
      action: "delete",
      slotId: slotId,
      title: "Delete Slot?",
      message: "Are you sure you want to delete this timetable slot? This action cannot be undone.",
      type: "danger",
    });
  };

  const showPublishConfirm = () => {
    setConfirmModal({
      isOpen: true,
      action: "publish",
      slotId: null,
      title: "Publish Timetable?",
      message:
        "Are you sure you want to publish this timetable? Students and teachers will be able to view it immediately.",
      type: "warning",
    });
  };

  const confirmPublishTimetable = async () => {
    if (!timetable?._id) return;
    setPublishing(true);
    try {
      await api.put(`/timetable/${timetable._id}/publish`);
      toast.success("Timetable published successfully!", {
        position: "top-right",
        autoClose: 3000,
        icon: <FaCheckCircle />,
      });
      setConfirmModal({ ...confirmModal, isOpen: false });
      if (hasNavigatedWeek) {
        await fetchScheduleForDateRange(dateRange.startDate, dateRange.endDate);
      } else {
        await refreshWeekly();
      }
    } catch (err) {
      const errorMsg =
        err.response?.data?.message || "Failed to publish timetable.";
      toast.error(errorMsg, {
        position: "top-right",
        autoClose: 5000,
        icon: <FaExclamationTriangle />,
      });
    } finally {
      setPublishing(false);
    }
  };

  const handleAddTimeRow = () => {
    const lastRow = timeRows[timeRows.length - 1];
    let nextStart = lastRow ? lastRow.end : "09:00";
    if (nextStart >= "23:00") nextStart = "08:00";
    let nextEnd = addMinutesToTime(nextStart, 60);
    // Avoid colliding with an existing row
    const existingKeys = new Set(timeRows.map((r) => `${r.start}-${r.end}`));
    while (existingKeys.has(`${nextStart}-${nextEnd}`) && nextStart < "23:00") {
      nextStart = addMinutesToTime(nextStart, 30);
      nextEnd = addMinutesToTime(nextStart, 60);
    }
    if (nextStart >= nextEnd) {
      toast.warning("No more valid time slots available to add.");
      return;
    }
    const key = `${nextStart}-${nextEnd}`;
    setRemovedDefaultRows((prev) => prev.filter((k) => k !== key));
    setCustomTimeRows((prev) => [...prev, { start: nextStart, end: nextEnd }]);
    setEditingRowKey(key);
    setRowTimeDraft({ start: nextStart, end: nextEnd });
  };

  const handleRemoveEmptyTimeRow = (row) => {
    if (timeRows.length <= 1) return;
    const key = `${row.start}-${row.end}`;
    setCustomTimeRows((prev) =>
      prev.filter((r) => `${r.start}-${r.end}` !== key),
    );
    setRemovedDefaultRows((prev) =>
      prev.includes(key) ? prev : [...prev, key],
    );
    if (editingRowKey === key) setEditingRowKey(null);
  };

  const startEditRowTime = (row) => {
    setEditingRowKey(`${row.start}-${row.end}`);
    setRowTimeDraft({ start: row.start, end: row.end });
  };

  const saveEditRowTime = async (oldRow) => {
    const newStart = rowTimeDraft.start;
    const newEnd = rowTimeDraft.end;
    if (!newStart || !newEnd || newStart >= newEnd) {
      toast.error("Start time must be before end time.");
      return;
    }
    const oldKey = `${oldRow.start}-${oldRow.end}`;
    const newKey = `${newStart}-${newEnd}`;
    if (oldKey === newKey) {
      setEditingRowKey(null);
      return;
    }
    if (timeRows.some((r) => `${r.start}-${r.end}` === newKey)) {
      toast.error("A time row with this period already exists.");
      return;
    }

    const rowSlots = Object.values(weekly || {})
      .flat()
      .filter(
        (s) =>
          s?._id &&
          !s?.isHolidayOnly &&
          s.startTime === oldRow.start &&
          s.endTime === oldRow.end,
      );

    if (rowSlots.length > 0) {
      setSavingRowTime(true);
      try {
        await Promise.all(
          rowSlots.map((slot) =>
            api.put(`/timetable/slot/${slot._id}`, {
              startTime: newStart,
              endTime: newEnd,
              weekStartDate: dateRange.startDate,
            }),
          ),
        );
        toast.success("Time period updated for scheduled slots!", {
          position: "top-right",
          autoClose: 3000,
          icon: <FaCheckCircle />,
        });
        if (hasNavigatedWeek) {
          await fetchScheduleForDateRange(dateRange.startDate, dateRange.endDate);
        } else {
          await refreshWeekly();
        }
      } catch (err) {
        const msg =
          err.response?.data?.message || "Failed to update time period.";
        toast.error(msg, {
          position: "top-right",
          autoClose: 5000,
          icon: <FaExclamationTriangle />,
        });
        setSavingRowTime(false);
        return;
      } finally {
        setSavingRowTime(false);
      }
    }

    setRemovedDefaultRows((prev) => {
      const filtered = prev.filter((k) => k !== newKey);
      return filtered.includes(oldKey) ? filtered : [...filtered, oldKey];
    });
    setCustomTimeRows((prev) => {
      const updated = prev.filter((r) => `${r.start}-${r.end}` !== oldKey);
      return [...updated, { start: newStart, end: newEnd }];
    });
    setEditingRowKey(null);
  };

  const confirmDeleteSlot = async () => {
    try {
      await api.delete(`/timetable/slot/${confirmModal.slotId}`, {
        params: { weekStartDate: dateRange.startDate },
      });
      toast.success("Slot deleted successfully!", { position: "top-right", autoClose: 3000, icon: <FaCheckCircle /> });
      if (hasNavigatedWeek) {
        await fetchScheduleForDateRange(dateRange.startDate, dateRange.endDate);
      } else {
        await refreshWeekly();
      }
      setConfirmModal({ ...confirmModal, slotId: null, isOpen: false });
    } catch (err) {
      const errorMsg = err.response?.data?.message || "Delete failed. Only HOD can delete slots or timetable may be published.";
      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      const isAuthError =
        statusCode === 401 ||
        (errorCode && AUTH_ERROR_CODES.has(errorCode));
      if (!isAuthError) {
        toast.error(errorMsg, { position: "top-right", autoClose: 5000, icon: <FaExclamationTriangle /> });
      }
    }
  };

  /* ================= INFO TOOLTIP ================= */
  const handleTooltip = (e, content) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setTooltipContent(content);
    setTooltipPosition({
      top: rect.top + window.scrollY + 30,
      left: rect.left + window.scrollX + rect.width / 2,
    });
    setShowTooltip(true);
  };

  const handleTooltipLeave = () => {
    setShowTooltip(false);
  };

  /* ================= INFO MODAL ================= */
  const openInfoModal = (content) => {
    setInfoContent(content);
    setShowInfoModal(true);
  };

  const renderHeaderRow = (isStickyClone = false) => (
    <tr style={{ margin: 0 }}>
      <th className="py-3 px-2 fw-semibold text-center erp-timetable-time" style={headerCellStyle}>
        Time
      </th>
      {DAYS.map((day, idx) => {
        const dayHoliday = holidays[day];
        return (
          <th
            key={day}
            className="py-3 px-2 fw-semibold text-center position-relative erp-timetable-day"
            style={{
              ...headerCellStyle,
              overflow: "hidden",
              backgroundColor: dayHoliday ? "#fef2f2" : headerCellStyle.backgroundColor,
              color: dayHoliday ? "#991b1b" : headerCellStyle.color,
            }}
          >
            <div>
              <div className="d-flex align-items-center justify-content-center gap-2">
                {day}
                {!isStickyClone && (
                  <motion.span
                    whileHover={{ scale: 1.2 }}
                    className="text-info"
                    style={{ cursor: "pointer", fontSize: "0.85rem" }}
                    onMouseEnter={(e) =>
                      handleTooltip(
                        e,
                        `${DAY_NAMES[idx]} is day ${idx + 1} of the academic week.`,
                      )
                    }
                    onMouseLeave={handleTooltipLeave}
                  >
                    <FaInfoCircle />
                  </motion.span>
                )}
              </div>
              {dayHoliday && (
                <div
                  className="mt-1 d-inline-flex align-items-center gap-1 px-2 py-0 rounded-pill"
                  style={{
                    backgroundColor: "#fee2e2",
                    border: "1px solid #fecaca",
                    color: "#b91c1c",
                    fontSize: "0.68rem",
                    fontWeight: 700,
                    textTransform: "none",
                    whiteSpace: "normal",
                    lineHeight: 1.3,
                    paddingTop: "2px",
                    paddingBottom: "2px",
                  }}
                >
                  <FaCalendarAlt size={9} />
                  <span>Holiday: {dayHoliday.reason}</span>
                </div>
              )}
            </div>
          </th>
        );
      })}
    </tr>
  );

  if (loading) {
    return <Loading fullScreen size="lg" text="Loading Timetable..." />;
  }

  if (error) {
    return (
      <ApiError
        title="Error Loading Timetable"
        message={error.message || "Failed to load timetable. Please try again."}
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

  return (
    <>
      <AnimatePresence mode="wait">
        <>
          <motion.div
            className="weekly-timetable-page"
            key="weekly-timetable-main"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            style={{
              minHeight: "100%",
              background: "linear-gradient(135deg, #f8fafc 0%, #e0f2fe 100%)",
              paddingTop: "0.75rem",
              paddingBottom: "1.5rem",
              paddingLeft: "0.5rem",
              paddingRight: "0.5rem",
              "--wt-navbar-offset":
                navbarOffset !== null
                  ? `${navbarOffset}px`
                  : "var(--erp-navbar-height, 60px)",
            }}
          >
        <div style={{ width: "100%", maxWidth: "none", margin: "0 auto" }}>
            <div
              style={{
                width: "100%",
                margin: "0 auto",
                paddingTop: 0,
                height: "auto",
              }}
            >
              <div style={{ width: "100%" }}>
                <Breadcrumb
                  items={[
                    { label: "Dashboard", path: "/hod/dashboard" },
                    { label: "Timetable Management", path: "/timetable/list" },
                    { label: "View Timetable" },
                  ]}
                />
              </div>
            </div>
          {/* ================= HEADER ================= */}
              <motion.div
                className="weekly-timetable-hero"
                variants={slideDownVariants}
                initial="hidden"
                animate="visible"
                style={{
                  marginBottom: "1.5rem",
                  backgroundColor: "linear-gradient(135deg, #0f3a4a 0%, #164e63 100%)",
                  borderRadius: "15px",
                  overflow: "hidden",
                  boxShadow: "0 10px 30px rgba(14, 55, 70, 0.18)",
                }}
              >
                        
                          <div
                className="weekly-timetable-hero-row"
                style={{
                  minHeight: "104px",
                  padding: "1.5rem 2rem",
                  background: "linear-gradient(135deg, #0f3a4a 0%, #164e63 100%)",
                  color: "white",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "1.5rem",
                }}
              >
              <div className="weekly-timetable-hero-main" style={{ display: "flex", alignItems: "center", gap: "1.5rem", minWidth: 0 }}>
              <motion.div
                variants={pulseVariants}
                initial="initial"
                animate="pulse"
                style={{
                  width: "62px",
                  height: "62px",
                  minWidth: "52px",
                  backgroundColor: "rgba(255, 255, 255, 0.12)",
                  borderRadius: "50%",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: "1.45rem",
                  flexShrink: 0,
                  border: "1px solid rgba(255, 255, 255, 0.18)",
                  boxShadow: "none",
                }}
              >
                  <FaCalendarAlt />
                </motion.div>
                <div className="weekly-timetable-hero-details">
                  <h1 style={{
                    margin: 0,
                    fontSize: "1.65rem",
                    fontWeight: 700,
                    lineHeight: 1.25,
                    letterSpacing: "-0.02em",
                  }}>
                    {timetable?.name || "Weekly Timetable"}
                  </h1>
                  <div style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "1rem",
                    flexWrap: "wrap",
                    marginTop: "0.35rem",
                    fontSize: "0.9rem",
                  }}>
                    {timetable?.yearLabel && (
                      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                        <FaBook />
                        <span style={{ opacity: 0.9 }}>{timetable.yearLabel}</span>
                      </div>
                    )}
                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                      <FaUniversity />
                      <span style={{ opacity: 0.9 }}>Semester {timetable?.semester}</span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                      <FaClock />
                      <span style={{ opacity: 0.9 }}>{timetable?.academicYear}</span>
                    </div>
                    {timetable?.division && (
                      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                        <FaLayerGroup />
                        <span style={{ opacity: 0.9 }}>Division {timetable.division}</span>
                      </div>
                    )}
                    {timetable?.department_id?.name && (
                      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                        <FaLayerGroup />
                        <span style={{ opacity: 0.9 }}>{timetable?.department_id?.name}</span>
                      </div>
                    )}
                    <motion.div
                      style={{
                        padding: "0.375rem 1rem", borderRadius: "20px",
                        backgroundColor: timetable?.status === "PUBLISHED" 
                          ? `${BRAND_COLORS.success.main}20` 
                          : timetable?.status === "ARCHIVED"
                            ? `${BRAND_COLORS.secondary.main}20`
                            : `${BRAND_COLORS.warning.main}20`,
                        color: timetable?.status === "PUBLISHED" 
                          ? BRAND_COLORS.success.main 
                          : timetable?.status === "ARCHIVED"
                            ? BRAND_COLORS.secondary.main
                            : BRAND_COLORS.warning.main,
                        fontWeight: 600, fontSize: "0.9rem", display: "flex", alignItems: "center", gap: "0.5rem",
                        border: `1px solid ${timetable?.status === "PUBLISHED" 
                          ? BRAND_COLORS.success.main 
                          : timetable?.status === "ARCHIVED"
                            ? BRAND_COLORS.secondary.main
                            : BRAND_COLORS.warning.main}40`,
                      }}
                    >
                      {timetable?.status === "PUBLISHED" 
                        ? <FaCheckCircle size={14} /> 
                        : timetable?.status === "ARCHIVED"
                          ? <FaArchive size={14} />
                          : <FaLock size={14} />}
                      {timetable?.status}
                    </motion.div>
                  </div>
          <style>

            {`
          /* =========================================================
            STICKY TOOLBAR, STICKY HEADERS & SINGLE-PAGE VERTICAL SCROLL
            ========================================================= */

          .weekly-timetable-page .wt-sticky-chrome {
            position: sticky;
            top: var(--wt-navbar-offset, var(--erp-navbar-height, 60px));
            z-index: 25;
            background-color: rgba(255, 255, 255, 0.98);
            backdrop-filter: blur(8px);
            border-top-left-radius: 1.5rem;
            border-top-right-radius: 1.5rem;
            box-shadow: 0 4px 14px rgba(15, 23, 42, 0.06);
          }

          .weekly-timetable-page .wt-sticky-day-header {
            position: absolute;
            top: 100%;
            left: 0;
            right: 0;
            z-index: 24;
            overflow: hidden;
            background-color: #f1f5f9;
            box-shadow: 0 6px 14px rgba(15, 23, 42, 0.1);
            pointer-events: none;
          }

          .weekly-timetable-page .wt-sticky-day-header th.erp-timetable-time {
            position: sticky !important;
            left: 0;
            z-index: 30 !important;
            background-color: #e2e8f0 !important;
            box-shadow: 2px 0 6px rgba(15, 23, 42, 0.08), inset 0 -2px 0 #cbd5e1;
          }

          .weekly-timetable-page .erp-timetable-responsive {
            width: 100%;
            overflow-x: auto;
            overflow-y: visible;
            -webkit-overflow-scrolling: touch;
            border-bottom-left-radius: 1.5rem;
            border-bottom-right-radius: 1.5rem;
          }

          .weekly-timetable-page .erp-timetable-responsive table.wt-grid-table {
            width: 100%;
            min-width: 1017px;
            table-layout: fixed;
          }

          .weekly-timetable-page .erp-timetable-responsive thead th.erp-timetable-time {
            position: sticky !important;
            left: 0;
            z-index: 20 !important;
            background-color: #e2e8f0 !important;
            box-shadow: 2px 0 6px rgba(15, 23, 42, 0.08), inset 0 -2px 0 #cbd5e1;
          }

          .weekly-timetable-page .erp-timetable-responsive tbody td.erp-timetable-time {
            position: sticky;
            left: 0;
            z-index: 15;
            background-color: #ffffff;
            box-shadow: 2px 0 6px rgba(15, 23, 42, 0.08);
          }

          .weekly-timetable-page .wt-navigating-overlay {
            position: absolute;
            inset: 0;
            background: rgba(255, 255, 255, 0.85);
            backdrop-filter: blur(2px);
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 0.75rem;
            z-index: 35;
            border-radius: 1.5rem;
            color: #1a4b6d;
            font-weight: 600;
            font-size: 0.95rem;
          }
          .weekly-timetable-page .wt-navigating-spinner {
            animation: wt-spin 1s linear infinite;
            font-size: 1.25rem;
          }
          @keyframes wt-spin {
            from { transform: rotate(0deg); }
            to { transform: rotate(360deg); }
          }

            /* =========================================================
            WEEKLY TIMETABLE RESPONSIVE
            Mobile + Tablet only
            Desktop remains unchanged
            ========================================================= */

          @media (max-width: 991.98px) {

            .weekly-timetable-page {
              padding-left: 0.5rem !important;
              padding-right: 0.5rem !important;
            }

            /* Main timetable header */
            .weekly-timetable-page .rounded-4 {
              border-radius: 18px !important;
            }

            /* Header content */
            .weekly-timetable-page .rounded-4 > .p-4 {
              padding: 1.25rem !important;
            }

            /* Title + calendar */
            .weekly-timetable-page .rounded-4 > .p-4 > .d-flex {
              gap: 1rem !important;
            }

            /* Calendar icon */
            .weekly-timetable-page .rounded-4 > .p-4 > .d-flex > .d-flex:first-child {
              min-width: 0;
            }

            /* Header title */
            .weekly-timetable-page h1,
            .weekly-timetable-page h2,
            .weekly-timetable-page h3 {
              overflow-wrap: anywhere;
            }

            /* Timetable title */
            .weekly-timetable-page h1 {
              font-size: 1.6rem !important;
              line-height: 1.25 !important;
            }

            /* Header information */
            .weekly-timetable-page .rounded-4 > .p-4 > .d-flex:first-child {
              flex-wrap: wrap !important;
            }

            /* Create button */
            .weekly-timetable-page .rounded-4 button {
              max-width: 100%;
            }

            /* Timetable table */
            .weekly-timetable-page .erp-timetable-responsive table.wt-grid-table,
            .weekly-timetable-page .wt-sticky-day-header table.wt-grid-table {
              min-width: 960px !important;
            }
          }


          /* =========================================================
            MOBILE
            ========================================================= */

          @media (max-width: 767.98px) {

            .weekly-timetable-page {
              padding: 0.5rem !important;
            }

            .weekly-timetable-page .wt-sticky-chrome {
              top: var(--wt-navbar-offset, var(--erp-navbar-height-mobile, 56px)) !important;
            }

            .weekly-timetable-page .weekly-schedule-toolbar {
              padding: 0.85rem 1rem !important;
            }

            .weekly-timetable-page .weekly-timetable-hero-row {
              min-height: 0 !important;
              padding: 1rem !important;
              flex-wrap: wrap !important;
              gap: 1rem !important;
            }

            .weekly-timetable-page .weekly-timetable-hero-main,
            .weekly-timetable-page .weekly-timetable-hero-details {
              min-width: 0;
              width: 100%;
            }

            .weekly-timetable-page .weekly-timetable-hero-main {
              align-items: flex-start !important;
              gap: 0.75rem !important;
            }

            .weekly-timetable-page .weekly-timetable-hero-main h1 {
              font-size: 1.2rem !important;
              overflow-wrap: anywhere;
            }

            .weekly-timetable-page .weekly-timetable-hero > .weekly-timetable-hero-row > button {
              width: 100%;
              justify-content: center;
            }

            /* ================= HEADER ================= */

            .weekly-timetable-page .rounded-4 > .p-4 {
              padding: 1rem !important;
            }

            /*
              Stack header vertically on mobile.
              Prevents the timetable title from becoming
              extremely narrow.
            */
            .weekly-timetable-page
              .rounded-4
              > .p-4
              > .d-flex {

              flex-direction: column !important;
              align-items: stretch !important;
              gap: 1rem !important;
            }

            /* Title section */
            .weekly-timetable-page
              .rounded-4
              > .p-4
              > .d-flex
              > div:first-child {

              width: 100% !important;
              min-width: 0 !important;
            }

            /* Calendar + title row */
            .weekly-timetable-page
              .rounded-4
              > .p-4
              > .d-flex
              > div:first-child
              > div {

              min-width: 0 !important;
            }

            /* Calendar icon */
            .weekly-timetable-page
              .rounded-4
              > .p-4
              > .d-flex
              > div:first-child
              > div:first-child {

              width: 50px !important;
              height: 50px !important;
              min-width: 50px !important;

              font-size: 1.35rem !important;
            }

            /* Timetable title */
            .weekly-timetable-page h1 {
              font-size: 1.35rem !important;
              line-height: 1.25 !important;
            }

            /* Header details */
            .weekly-timetable-page
              .rounded-4
              > .p-4
              > .d-flex
              > div:first-child
              > div:last-child
              > div {

              gap: 0.5rem !important;
              margin-top: 0.5rem !important;
            }

            /* Metadata */
            .weekly-timetable-page
              .rounded-4
              > .p-4
              > .d-flex
              > div:first-child
              > div:last-child
              > div
              > div {

              font-size: 0.8rem !important;
            }

            /* Create timetable button */
            .weekly-timetable-page
              .rounded-4
              > .p-4
              > .d-flex
              > div:last-child {

              width: 100% !important;
            }

            .weekly-timetable-page
              .rounded-4
              > .p-4
              > .d-flex
              > div:last-child
              button {

              width: 100% !important;
              justify-content: center !important;

              padding: 0.75rem 1rem !important;

              font-size: 0.9rem !important;
            }


            /* ================= INFO BANNER ================= */

            .weekly-timetable-page
              .rounded-4
              > div:last-child {

              padding: 0.9rem 1rem !important;
            }

            .weekly-timetable-page
              .rounded-4
              > div:last-child
              span {

              font-size: 0.8rem !important;
              line-height: 1.45 !important;
            }


            /* ================= WEEKLY SCHEDULE ================= */

            .weekly-timetable-page
              .erp-timetable-responsive
              + div {

              overflow-x: auto;
            }

            /* Schedule heading area */
            .weekly-timetable-page
              .erp-timetable-responsive
              ~ div {

              max-width: 100%;
            }

            /* Keep timetable horizontally scrollable */
            .weekly-timetable-page .erp-timetable-responsive {
              border-radius: 0;
            }

            .weekly-timetable-page .erp-timetable-responsive table.wt-grid-table,
            .weekly-timetable-page .wt-sticky-day-header table.wt-grid-table {
              min-width: 960px !important;
            }

            .weekly-timetable-page .erp-timetable-responsive th,
            .weekly-timetable-page .wt-sticky-day-header th {
              font-size: 0.75rem !important;
              padding: 0.65rem 0.4rem !important;
            }

            .weekly-timetable-page .erp-timetable-responsive td {
              font-size: 0.75rem !important;
              padding: 0.45rem !important;
            }

            /* Time column */
            .weekly-timetable-page .erp-timetable-responsive .erp-timetable-time,
            .weekly-timetable-page .wt-sticky-day-header .erp-timetable-time {
              min-width: 96px !important;
              width: 96px !important;
            }

            /* Day columns */
            .weekly-timetable-page .erp-timetable-responsive .erp-timetable-day,
            .weekly-timetable-page .wt-sticky-day-header .erp-timetable-day {
              min-width: 144px !important;
            }


            /* ================= MODALS ================= */

            .weekly-timetable-page + * .modal-box {
              width: calc(100% - 1rem) !important;
              max-width: calc(100% - 1rem) !important;
            }
          }


          /* =========================================================
            SMALL MOBILE
            ========================================================= */

          @media (max-width: 480px) {

            .weekly-timetable-page {
              padding: 0.45rem !important;
            }

            .weekly-timetable-page
              .rounded-4
              > .p-4 {

              padding: 0.9rem !important;
            }

            .weekly-timetable-page h1 {
              font-size: 1.15rem !important;
            }

            .weekly-timetable-page
              .rounded-4
              > .p-4
              > .d-flex
              > div:first-child
              > div:first-child {

              width: 44px !important;
              height: 44px !important;
              min-width: 44px !important;

              font-size: 1.1rem !important;
            }

            .weekly-timetable-page
              .rounded-4
              > .p-4
              > .d-flex
              > div:first-child {

              gap: 0.7rem !important;
            }

            .weekly-timetable-page .erp-timetable-responsive table.wt-grid-table,
            .weekly-timetable-page .wt-sticky-day-header table.wt-grid-table {
              min-width: 930px !important;
            }

            .weekly-timetable-page .erp-timetable-responsive .erp-timetable-day,
            .weekly-timetable-page .wt-sticky-day-header .erp-timetable-day {
              min-width: 139px !important;
            }
          }
            `}
</style>

                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
                <motion.button
                  type="button"
                  whileHover={{ y: -2, boxShadow: "0 6px 16px rgba(0, 0, 0, 0.18)" }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => navigate("/timetable/list")}
                  style={{
                    backgroundColor: "rgba(255, 255, 255, 0.14)",
                    color: "white",
                    border: "1px solid rgba(255, 255, 255, 0.35)",
                    padding: "0 1rem",
                    height: "42px",
                    borderRadius: "12px",
                    fontSize: "0.9rem",
                    fontWeight: 600,
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "0.4rem",
                    flexShrink: 0,
                    whiteSpace: "nowrap",
                  }}
                >
                  <FaArrowLeft size={13} />
                  Back
                </motion.button>
                {canManageTimetable &&
                  user?.role === "HOD" &&
                  timetable?.status === "DRAFT" && (
                    <motion.button
                      type="button"
                      whileHover={{
                        y: -2,
                        boxShadow: "0 6px 16px rgba(0, 0, 0, 0.18)",
                      }}
                      whileTap={{ scale: 0.98 }}
                      onClick={showPublishConfirm}
                      disabled={publishing}
                      style={{
                        backgroundColor: BRAND_COLORS.success.main,
                        color: "white",
                        border: "1px solid rgba(255, 255, 255, 0.3)",
                        padding: "0 1rem",
                        height: "42px",
                        borderRadius: "12px",
                        fontSize: "0.9rem",
                        fontWeight: 600,
                        cursor: publishing ? "not-allowed" : "pointer",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "0.4rem",
                        flexShrink: 0,
                        whiteSpace: "nowrap",
                        boxShadow: "0 4px 12px rgba(0, 0, 0, 0.16)",
                      }}
                    >
                      <FaCheckCircle size={14} />
                      {publishing ? "Publishing..." : "Publish Timetable"}
                    </motion.button>
                  )}
                {canManageTimetable && (
                  <motion.button
                    type="button"
                    whileHover={{
                      y: -2,
                      boxShadow: "0 6px 16px rgba(0, 0, 0, 0.18)",
                    }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => navigate(`/timetable/create-timetable`)}
                    style={{
                      backgroundColor: "white",
                      color: "#0E3746",
                      border: "1px solid rgba(255, 255, 255, 0.8)",
                      padding: "0 1rem",
                      height: "42px",
                      borderRadius: "12px",
                      fontSize: "0.9rem",
                      fontWeight: 600,
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "0.3rem",
                      transition: "all 0.25s ease",
                      flexShrink: 0,
                      whiteSpace: "nowrap",
                      boxShadow: "0 4px 12px rgba(0, 0, 0, 0.12)",
                    }}
                  >
                    <FaPlus />
                    Create New Timetable
                  </motion.button>
                )}
              </div>
            </div>

            {/* Info Banner */}
            {isReadOnly ? (
              <div
                style={{
                  padding: "1rem 2rem", backgroundColor: "#f1f5f9",
                  borderTop: "2px solid", borderColor: BRAND_COLORS.secondary.main,
                  display: "flex", alignItems: "center", gap: "1rem", flexWrap: "wrap",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flex: 1 }}>
                  <FaArchive style={{ color: BRAND_COLORS.secondary.main, fontSize: "1.25rem" }} />
                  <span style={{ color: "#1e293b", fontWeight: 500 }}>
                    This timetable has been archived and is available for historical reference only. No modifications are permitted.
                  </span>
                </div>
              </div>
            ) : (
              <div
                style={{
                  padding: "1rem 2rem", backgroundColor: timetable?.status === "PUBLISHED" ? "#dcfce7" : "#ffedd5",
                  borderTop: "1px solid", borderColor: timetable?.status === "PUBLISHED" ? "#bbf7d0" : "#fed7aa",
                  display: "flex", alignItems: "center", gap: "1rem", flexWrap: "wrap",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flex: 1 }}>
                  <FaInfoCircle
                    style={{
                      color: timetable?.status === "PUBLISHED" ? BRAND_COLORS.success.main : BRAND_COLORS.warning.main,
                      fontSize: "1.2rem",
                    }}
                  />
                  <span style={{ color: "#1e293b", fontWeight: 500, fontSize: "0.9rem" }}>
                    {timetable?.status === "PUBLISHED"
                      ? "This timetable is published and visible to students. Only HOD can modify it."
                      : "This timetable is in draft mode. Complete it and publish when ready."}
                  </span>
                </div>
                {canManageTimetable && (
                  <div
                    style={{
                      display: "flex", alignItems: "center", gap: "0.5rem",
                      backgroundColor: timetable?.status === "PUBLISHED" ? "#bbf7d0" : "#fed7aa",
                      color: timetable?.status === "PUBLISHED" ? "#166534" : "#92400e",
                      padding: "0.375rem 1rem", borderRadius: "20px", fontSize: "0.85rem", fontWeight: 600,
                    }}
                  >
                    <FaUserShield size={14} />
                    HOD Access: Enabled
                  </div>
                )}
              </div>
            )}
          </motion.div>

          {/* ================= TIMETABLE GRID ================= */}
          <motion.div
            variants={fadeInVariants} custom={0} initial="hidden" animate="visible"
            style={{
              backgroundColor: "white", borderRadius: "1.5rem", boxShadow: "0 10px 40px rgba(0, 0, 0, 0.08)",
              overflow: "clip", position: "relative",
            }}
          >
            {isNavigating && (
              <div className="wt-navigating-overlay">
                <FaSyncAlt className="wt-navigating-spinner" />
                <span>Loading timetable...</span>
              </div>
            )}
            <div ref={toolbarChromeRef} className="wt-sticky-chrome">
              <div
                className="weekly-schedule-toolbar"
                style={{
                  padding: "1.1rem 1.5rem", borderBottom: "1px solid #e2e8f0", display: "flex",
                  justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "1rem",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "0.75rem" }}>
                  <h2 style={{ margin: 0, fontSize: "1.4rem", fontWeight: 700, color: "#1e293b", display: "flex", alignItems: "center", gap: "0.65rem" }}>
                    <FaCalendarAlt style={{ color: BRAND_COLORS.primary.main }} /> Weekly Schedule
                  </h2>
                  {timetable?.name && (
                    <span
                      className="badge"
                      style={{
                        backgroundColor: "#f1f5f9",
                        color: "#334155",
                        border: "1px solid #cbd5e1",
                        fontSize: "0.8rem",
                        fontWeight: 600,
                        padding: "0.4rem 0.7rem",
                        borderRadius: "999px",
                      }}
                    >
                      {timetable.name}
                    </span>
                  )}
                </div>
                <div className="d-flex align-items-center gap-2">
                  <button onClick={goToPreviousWeek} className="btn btn-sm btn-outline-secondary" title="Previous Week">
                    <FaArrowLeft size={12} />
                  </button>
                  <button onClick={goToCurrentWeek} className="btn btn-sm btn-primary">
                    <FaCalendarAlt size={12} /> Current Week
                  </button>
                  <button onClick={goToNextWeek} className="btn btn-sm btn-outline-secondary" title="Next Week">
                    <FaArrowLeft size={12} style={{ transform: "rotate(180deg)" }} />
                  </button>
                  <span className="text-muted fw-medium small ms-2" style={{ fontSize: "0.85rem" }}>
                    {formatDateRange()}
                  </span>
                </div>
                <div
                  style={{
                    display: "flex", alignItems: "center", gap: "0.5rem", backgroundColor: "#dbeafe",
                    color: BRAND_COLORS.primary.main, padding: "0.5rem 1rem", borderRadius: "20px", fontSize: "0.9rem", fontWeight: 500,
                  }}
                >
                  <FaInfoCircle /> {Object.values(weekly).flat().length} slots scheduled
                </div>
              </div>
              {isStickyHeaderVisible && (
                <div
                  ref={stickyHeaderScrollRef}
                  className="wt-sticky-day-header"
                  aria-hidden="true"
                >
                  <table
                    className="table table-bordered align-middle mb-0 wt-grid-table"
                    style={{
                      width:
                        colWidths.length === DAYS.length + 1
                          ? `${colWidths.reduce((sum, w) => sum + w, 0)}px`
                          : "100%",
                      minWidth: "1017px",
                      tableLayout: "fixed",
                    }}
                  >
                    <colgroup>
                      <col
                        className="wt-col-time"
                        style={{ width: colWidths[0] ? `${colWidths[0]}px` : "105px" }}
                      />
                      {DAYS.map((day, idx) => (
                        <col
                          key={day}
                          className="wt-col-day"
                          style={colWidths[idx + 1] ? { width: `${colWidths[idx + 1]}px` } : undefined}
                        />
                      ))}
                    </colgroup>
                    <thead className="table-light">{renderHeaderRow(true)}</thead>
                  </table>
                </div>
              )}
            </div>
            <div
              ref={tableScrollRef}
              onScroll={handleTableHorizontalScroll}
              className="table-responsive erp-timetable-responsive"
            >
              <table
                ref={tableRef}
                className="table table-bordered align-middle mb-0 wt-grid-table"
                style={{ width: "100%", minWidth: "1017px", tableLayout: "fixed" }}
              >
                <colgroup>
                  <col className="wt-col-time" style={{ width: "105px" }} />
                  {DAYS.map((day) => (
                    <col key={day} className="wt-col-day" />
                  ))}
                </colgroup>
                <thead ref={theadRef} className="table-light">
                  {renderHeaderRow(false)}
                </thead>
                <tbody>
                  {timeRows.map((timeSlot, timeIdx) => {
                    const rowKey = `${timeSlot.start}-${timeSlot.end}`;
                    const isEditingThisRow = editingRowKey === rowKey;
                    const rowHasSlots = DAYS.some((day) =>
                      (weekly[day] || []).some(
                        (s) =>
                          s.startTime === timeSlot.start &&
                          s.endTime === timeSlot.end,
                      ),
                    );
                    return (
                      <motion.tr
                        key={rowKey}
                        variants={fadeInVariants}
                        custom={timeIdx + 1}
                        initial="hidden"
                        animate="visible"
                        className="bg-white"
                      >
                        <td
                          className="py-3 px-1 fw-semibold border-end erp-timetable-time"
                          style={{
                            color: "#1e293b",
                            fontSize: "0.85rem",
                            whiteSpace: "nowrap",
                            width: "105px",
                            minWidth: "105px",
                          }}
                        >
                          {isEditingThisRow ? (
                            <div
                              style={{
                                display: "flex",
                                flexDirection: "column",
                                gap: "0.35rem",
                              }}
                            >
                              <input
                                type="time"
                                aria-label="Row start time"
                                value={rowTimeDraft.start}
                                onChange={(e) =>
                                  setRowTimeDraft((p) => ({
                                    ...p,
                                    start: e.target.value,
                                  }))
                                }
                                className="form-control form-control-sm"
                              />
                              <input
                                type="time"
                                aria-label="Row end time"
                                value={rowTimeDraft.end}
                                onChange={(e) =>
                                  setRowTimeDraft((p) => ({
                                    ...p,
                                    end: e.target.value,
                                  }))
                                }
                                className="form-control form-control-sm"
                              />
                              <div className="d-flex gap-1 justify-content-center">
                                <button
                                  type="button"
                                  className="btn btn-xs btn-success py-0 px-2"
                                  style={{ fontSize: "0.75rem" }}
                                  disabled={savingRowTime}
                                  onClick={() => saveEditRowTime(timeSlot)}
                                >
                                  {savingRowTime ? "..." : "Save"}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-xs btn-outline-secondary py-0 px-2"
                                  style={{ fontSize: "0.75rem" }}
                                  disabled={savingRowTime}
                                  onClick={() => setEditingRowKey(null)}
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div style={{ lineHeight: 1.3, textAlign: "center" }}>
                              <div>{formatTime12Hour(timeSlot.start)}</div>
                              <div style={{ fontSize: "0.75rem", color: "#64748b" }}>
                                to
                              </div>
                              <div>{formatTime12Hour(timeSlot.end)}</div>
                              {canManageTimetable && (
                                <div className="d-flex justify-content-center gap-1 mt-1">
                                  <button
                                    type="button"
                                    className="btn btn-link btn-sm p-0 text-primary"
                                    title="Edit time period"
                                    aria-label={`Edit time period ${timeSlot.start} to ${timeSlot.end}`}
                                    onClick={() => startEditRowTime(timeSlot)}
                                    style={{ fontSize: "0.75rem" }}
                                  >
                                    <FaEdit />
                                  </button>
                                  {!rowHasSlots && timeRows.length > 1 && (
                                    <button
                                      type="button"
                                      className="btn btn-link btn-sm p-0 text-danger"
                                      title="Remove empty row"
                                      aria-label={`Remove empty row ${timeSlot.start} to ${timeSlot.end}`}
                                      onClick={() =>
                                        handleRemoveEmptyTimeRow(timeSlot)
                                      }
                                      style={{ fontSize: "0.75rem" }}
                                    >
                                      <FaTrash />
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                        {DAYS.map((day) => {
                          const slots = weekly[day] || [];
                          const dayHoliday = holidays[day];
                          const slot = slots.find(
                            (s) =>
                              s.startTime === timeSlot.start &&
                              s.endTime === timeSlot.end,
                          );
                          const displaySlot =
                            slot && dayHoliday && slot.status !== "HOLIDAY" && slot.exception?.type !== "HOLIDAY"
                              ? {
                                  ...slot,
                                  status: "HOLIDAY",
                                  exception: {
                                    exceptionId: dayHoliday.exceptionId,
                                    type: "HOLIDAY",
                                    reason: dayHoliday.reason,
                                  },
                                }
                              : slot;
                          return (
                            <td
                              key={`${day}-${rowKey}`}
                              className="py-2 px-2 align-top erp-timetable-cell"
                              style={{
                                ...cellStyle,
                                padding: "0.5rem",
                                backgroundColor: dayHoliday
                                  ? "#fff5f5"
                                  : displaySlot
                                    ? "white"
                                    : "#f8fafc",
                                borderLeft: displaySlot
                                  ? `3px solid ${dayHoliday ? "#dc2626" : BRAND_COLORS.primary.main}`
                                  : "1px solid #e2e8f0",
                              }}
                            >
                              {displaySlot ? (
                                <TimetableSlot
                                  slot={displaySlot}
                                  canManageTimetable={canManageTimetable}
                                  canAssignSubstitute={
                                    canManageTimetable && user?.role === "HOD"
                                  }
                                  onEdit={() => openEdit(displaySlot, day)}
                                  onDelete={() => showDeleteConfirm(displaySlot._id)}
                                  onAssignSubstitute={() =>
                                    setSubstituteModal({
                                      isOpen: true,
                                      slot: displaySlot,
                                      substituteTeacher: "",
                                      reason: "",
                                    })
                                  }
                                  handleTooltip={handleTooltip}
                                  handleTooltipLeave={handleTooltipLeave}
                                />
                              ) : dayHoliday ? (
                                <div
                                  className="erp-holiday-cell"
                                  style={{
                                    width: "100%",
                                    minHeight: "62px",
                                    border: "1px dashed #fca5a5",
                                    borderRadius: "10px",
                                    backgroundColor: "#fef2f2",
                                    color: "#b91c1c",
                                    display: "flex",
                                    flexDirection: "column",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    gap: "2px",
                                    padding: "8px",
                                    textAlign: "center",
                                  }}
                                >
                                  <span style={{ fontSize: "0.72rem", fontWeight: 700, textTransform: "uppercase" }}>
                                    Holiday
                                  </span>
                                  <span style={{ fontSize: "0.72rem", color: "#991b1b" }}>
                                    {dayHoliday.reason}
                                  </span>
                                </div>
                              ) : canManageTimetable ? (
                                <AddSlotButton
                                  onClick={() => openCreate(day, timeSlot)}
                                  time={timeSlot}
                                  day={day}
                                  handleTooltip={handleTooltip}
                                  handleTooltipLeave={handleTooltipLeave}
                                />
                              ) : (
                                <div
                                  style={{
                                    height: "100%",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    color: "#cbd5e1",
                                    fontSize: "2rem",
                                  }}
                                >
                                  —
                                </div>
                              )}
                            </td>
                          );
                        })}
                      </motion.tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {canManageTimetable && (
              <div
                style={{
                  padding: "0.85rem 1.5rem",
                  borderTop: "1px solid #e2e8f0",
                  backgroundColor: "#ffffff",
                  display: "flex",
                  justifyContent: "center",
                }}
              >
                <button
                  type="button"
                  onClick={handleAddTimeRow}
                  className="btn btn-sm btn-outline-primary d-inline-flex align-items-center gap-2 fw-semibold"
                  style={{ borderRadius: "10px", padding: "0.45rem 1rem" }}
                >
                  <FaPlus size={12} />
                  Add Time Row
                </button>
              </div>
            )}

            {/* Legend */}
            <div style={{ padding: "1.5rem", borderTop: "1px solid #e2e8f0", display: "flex", flexWrap: "wrap", gap: "1.5rem", justifyContent: "center", backgroundColor: "#f8fafc" }}>
              {["LECTURE", "LAB", "TUTORIAL", "PRACTICAL"].map((type) => (
                <div key={type} style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <div style={{ width: "16px", height: "16px", borderRadius: "4px", backgroundColor: BRAND_COLORS.slotTypes[type].bg, border: `1px solid ${BRAND_COLORS.slotTypes[type].border}` }} />
                  <span style={{ fontSize: "0.85rem", color: "#4a5568" }}>{type.charAt(0) + type.slice(1).toLowerCase()}</span>
                </div>
              ))}
              {canManageTimetable && (
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <div
                    style={{
                      width: "20px",
                      height: "20px",
                      borderRadius: "4px",
                      backgroundColor: "#eff6ff",
                      border: "1.5px dashed #93c5fd",
                      color: BRAND_COLORS.primary.main,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <FaPlus size={10} />
                  </div>
                  <span style={{ fontSize: "0.85rem", color: "#4a5568" }}>Click to add slot (HOD only)</span>
                </div>
              )}
            </div>
          </motion.div>

          {/* ================= MODAL ================= */}
          <AnimatePresence>
            {showModal && (
              <motion.div
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                style={{
                  position: "fixed", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0, 0, 0, 0.6)",
                  display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000, padding: "1rem",
                }}
                onClick={() => setShowModal(false)}
              >
                <motion.div
                  variants={scaleVariants} initial="hidden" animate="visible" exit="exit"
                  style={{
                    backgroundColor: "white", borderRadius: "16px", boxShadow: "0 20px 50px rgba(0, 0, 0, 0.3)",
                    width: "100%", maxWidth: "500px", maxHeight: "90vh", overflowY: "auto",
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div style={{ padding: "1.75rem" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.5rem" }}>
                      <h3 style={{ margin: 0, fontSize: "1.5rem", fontWeight: 700, color: "#1e293b", display: "flex", alignItems: "center", gap: "0.75rem" }}>
                        {editSlot ? <FaEdit /> : <FaPlus />} {editSlot ? "Edit Timetable Slot" : "Add New Timetable Slot"}
                      </h3>
                      <motion.button
                        whileHover={{ scale: 1.1 }} whileTap={{ scale: 0.9 }} onClick={() => setShowModal(false)}
                        style={{
                          background: "none", border: "none", fontSize: "1.5rem", color: "#64748b", cursor: "pointer",
                          width: "32px", height: "32px", display: "flex", alignItems: "center", justifyContent: "center",
                          borderRadius: "8px", transition: "all 0.2s ease",
                        }}
                        onMouseEnter={(e) => (e.target.style.backgroundColor = "#f1f5f9")}
                        onMouseLeave={(e) => (e.target.style.backgroundColor = "transparent")}
                      >
                        &times;
                      </motion.button>
                    </div>

                    {modalError && (
                      <motion.div
                        initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
                        style={{
                          marginBottom: "1.5rem", padding: "1rem", borderRadius: "12px",
                          backgroundColor: `${BRAND_COLORS.danger.main}0a`, border: `1px solid ${BRAND_COLORS.danger.main}`,
                          color: BRAND_COLORS.danger.main, display: "flex", alignItems: "center", gap: "0.75rem",
                        }}
                      >
                        <FaTimesCircle size={20} /> <span>{modalError}</span>
                      </motion.div>
                    )}

                    <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
                      <FormField label="Subject" icon={<FaBook />}>
                        <select
                          value={form.subject_id}
                          onChange={(e) => setForm({ ...form, subject_id: e.target.value })}
                          style={inputStyle}
                        >
                          <option value="">Select subject</option>
                          {/* ✅ FIXED: Fallback key prevents "same key" warning if _id is missing */}
                          {subjects.map((s, index) => (
                            <option key={s._id || s.name || `subject-${index}`} value={s._id || ""}>
                              {s.name} ({s.code})
                            </option>
                          ))}
                        </select>
                      </FormField>

                      <FormField label="Assigned Teacher" icon={<FaChalkboardTeacher />}>
                        <input
                          type="text"
                          value={teachers.find((t) => t._id === form.teacher_id)?.name || "Select a subject to auto-assign teacher"}
                          disabled
                          style={{
                            ...inputStyle, backgroundColor: form.teacher_id ? "#f0fdf4" : "#f8fafc",
                            color: form.teacher_id ? BRAND_COLORS.success.main : "#94a3b8",
                            fontWeight: form.teacher_id ? 600 : 400, fontStyle: form.teacher_id ? "normal" : "italic",
                          }}
                        />
                      </FormField>

                      <FormField label="Room Number" icon={<FaDoorOpen />}>
                        <input
                          type="text" placeholder="e.g., A-101, LAB-2" value={form.room}
                          onChange={(e) => setForm({ ...form, room: e.target.value.toUpperCase() })}
                          style={{ ...inputStyle, textTransform: "uppercase" }}
                        />
                      </FormField>

                      <FormField label="Slot Type" icon={<FaLayerGroup />}>
                        <select
                          value={form.slotType} onChange={(e) => setForm({ ...form, slotType: e.target.value })} style={inputStyle}
                        >
                          <option value="LECTURE">Lecture</option>
                          <option value="LAB">Lab</option>
                          <option value="TUTORIAL">Tutorial</option>
                          <option value="PRACTICAL">Practical</option>
                        </select>
                      </FormField>

                      <div className="row g-2">
                        <div className="col-6">
                          <FormField label="Start Time" icon={<FaClock />}>
                            <input
                              type="time"
                              aria-label="Slot start time"
                              value={form.startTime}
                              onChange={(e) =>
                                setForm({ ...form, startTime: e.target.value })
                              }
                              style={inputStyle}
                            />
                          </FormField>
                        </div>
                        <div className="col-6">
                          <FormField label="End Time" icon={<FaClock />}>
                            <input
                              type="time"
                              aria-label="Slot end time"
                              value={form.endTime}
                              onChange={(e) =>
                                setForm({ ...form, endTime: e.target.value })
                              }
                              style={inputStyle}
                            />
                          </FormField>
                        </div>
                      </div>

                      <div style={{ padding: "0.85rem 1rem", borderRadius: "12px", backgroundColor: "#dbeafe", border: "1px solid #93c5fd", display: "flex", alignItems: "center", gap: "0.75rem" }}>
                        <FaInfoCircle style={{ color: BRAND_COLORS.primary.main, flexShrink: 0 }} />
                        <span style={{ fontSize: "0.9rem", color: "#1e293b" }}>
                          <strong>Day:</strong> {form.day} • <strong>Period:</strong> {formatTime12Hour(form.startTime)} - {formatTime12Hour(form.endTime)}
                        </span>
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: "0.75rem", marginTop: "1.5rem", justifyContent: "flex-end" }}>
                      <motion.button
                        whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.98 }} onClick={() => setShowModal(false)}
                        style={{
                          padding: "0.75rem 1.5rem", borderRadius: "12px", border: "1px solid #e2e8f0",
                          backgroundColor: "white", color: "#1e293b", fontSize: "1rem", fontWeight: 600,
                          cursor: "pointer", transition: "all 0.3s ease",
                        }}
                      >
                        Cancel
                      </motion.button>

                      <motion.button
                        whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.98 }} onClick={submitSlot}
                        disabled={submitting || !form.subject_id}
                        style={{
                          padding: "0.75rem 1.5rem", borderRadius: "12px", border: "none",
                          backgroundColor: !form.subject_id || submitting ? "#cbd5e1" : BRAND_COLORS.primary.main,
                          color: "white", fontSize: "1rem", fontWeight: 600,
                          cursor: !form.subject_id || submitting ? "not-allowed" : "pointer",
                          display: "flex", alignItems: "center", gap: "0.5rem", transition: "all 0.3s ease",
                          boxShadow: !form.subject_id || submitting ? "none" : "0 4px 15px rgba(26, 75, 109, 0.3)",
                        }}
                      >
                        {submitting ? (
                          <><motion.div variants={spinVariants} animate="animate"><FaSyncAlt size={16} /></motion.div> Saving...</>
                        ) : (
                          <><FaCheckCircle /> {editSlot ? "Update Slot" : "Add Slot"}</>
                        )}
                      </motion.button>
                    </div>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* ================= INFO TOOLTIP ================= */}
          {showTooltip && (
            <motion.div
              initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
              style={{
                position: "fixed", top: tooltipPosition.top, left: tooltipPosition.left, transform: "translateX(-50%)",
                backgroundColor: "white", padding: "1rem", borderRadius: "8px", boxShadow: "0 4px 12px rgba(0, 0, 0, 0.15)",
                zIndex: 1001, maxWidth: "300px", fontSize: "0.9rem", border: "1px solid #e2e8f0",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <FaInfoCircle style={{ color: BRAND_COLORS.primary.main }} /> <span>{tooltipContent}</span>
              </div>
            </motion.div>
          )}

          {/* ================= INFO MODAL ================= */}
          <AnimatePresence>
            {showInfoModal && (
              <motion.div
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                style={{
                  position: "fixed", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0, 0, 0, 0.6)",
                  display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1001, padding: "1rem",
                }}
                onClick={() => setShowInfoModal(false)}
              >
                <motion.div
                  variants={scaleVariants} initial="hidden" animate="visible" exit="exit"
                  style={{
                    backgroundColor: "white", borderRadius: "16px", boxShadow: "0 20px 50px rgba(0, 0, 0, 0.3)",
                    width: "100%", maxWidth: "500px", maxHeight: "90vh", overflowY: "auto",
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div style={{ padding: "1.75rem" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.5rem" }}>
                      <h3 style={{ margin: 0, fontSize: "1.5rem", fontWeight: 700, color: "#1e293b", display: "flex", alignItems: "center", gap: "0.75rem" }}>
                        <FaInfoCircle /> Information
                      </h3>
                      <motion.button
                        whileHover={{ scale: 1.1 }} whileTap={{ scale: 0.9 }} onClick={() => setShowInfoModal(false)}
                        style={{
                          background: "none", border: "none", fontSize: "1.5rem", color: "#64748b", cursor: "pointer",
                          width: "32px", height: "32px", display: "flex", alignItems: "center", justifyContent: "center",
                          borderRadius: "8px", transition: "all 0.2s ease",
                        }}
                        onMouseEnter={(e) => (e.target.style.backgroundColor = "#f1f5f9")}
                        onMouseLeave={(e) => (e.target.style.backgroundColor = "transparent")}
                      >
                        &times;
                      </motion.button>
                    </div>
                    <div style={{ padding: "1rem", borderRadius: "12px", backgroundColor: "#f8fafc", border: "1px solid #e2e8f0" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", marginBottom: "0.75rem" }}>
                        <FaLightbulb style={{ color: BRAND_COLORS.warning.main }} />
                        <h4 style={{ margin: 0, color: "#1e293b", fontWeight: 600 }}>Timetable Information</h4>
                      </div>
                      <p style={{ margin: 0, color: "#4a5568", lineHeight: 1.6 }}>{infoContent}</p>
                    </div>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        </motion.div>

      </>

      </AnimatePresence>

      {/* ================= ASSIGN SUBSTITUTE MODAL (HOD) ================= */}
      {substituteModal.isOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            backgroundColor: "rgba(0,0,0,0.55)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1050,
            padding: "1rem",
          }}
          onClick={() =>
            setSubstituteModal({
              isOpen: false,
              slot: null,
              substituteTeacher: "",
              reason: "",
            })
          }
        >
          <div
            style={{
              backgroundColor: "white",
              borderRadius: "16px",
              width: "100%",
              maxWidth: "480px",
              padding: "1.5rem",
              boxShadow: "0 20px 50px rgba(0,0,0,0.25)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h4 style={{ margin: "0 0 0.5rem", fontWeight: 700, color: "#1e293b" }}>
              Assign Substitute Teacher
            </h4>
            <p style={{ margin: "0 0 1rem", fontSize: "0.85rem", color: "#64748b" }}>
              {substituteModal.slot?.subject_id?.name || "Class"} ·{" "}
              {substituteModal.slot?.exceptionDate} ({substituteModal.slot?.startTime} -{" "}
              {substituteModal.slot?.endTime})
            </p>
            <div style={{ marginBottom: "1rem" }}>
              <label
                style={{
                  display: "block",
                  fontWeight: 600,
                  marginBottom: "0.4rem",
                  fontSize: "0.9rem",
                }}
              >
                Substitute Teacher *
              </label>
              <SearchableSelect
                value={substituteModal.substituteTeacher}
                onChange={(e) =>
                  setSubstituteModal((prev) => ({
                    ...prev,
                    substituteTeacher: e.target.value,
                  }))
                }
                options={filterEligibleSubstituteTeachers(
                  teachers,
                  timetable?.course_id?._id ||
                    timetable?.course_id ||
                    substituteModal.slot?.timetable_id?.course_id?._id ||
                    substituteModal.slot?.timetable_id?.course_id ||
                    substituteModal.slot?.subject_id?.course_id?._id ||
                    substituteModal.slot?.subject_id?.course_id ||
                    null,
                  substituteModal.slot?.teacher_id?._id ||
                    substituteModal.slot?.teacher_id ||
                    null,
                ).map((t) => ({
                  value: t._id,
                  label: t.employeeId ? `${t.name} (${t.employeeId})` : t.name,
                  keywords: `${t.name || ""} ${t.employeeId || ""}`.trim(),
                }))}
                placeholder="Select substitute teacher..."
                searchPlaceholder="Search teacher..."
                aria-label="Select substitute teacher"
              />
            </div>
            <div style={{ marginBottom: "1.25rem" }}>
              <label
                style={{
                  display: "block",
                  fontWeight: 600,
                  marginBottom: "0.4rem",
                  fontSize: "0.9rem",
                }}
              >
                Note (Optional)
              </label>
              <input
                type="text"
                className="form-control"
                placeholder="Optional note..."
                value={substituteModal.reason}
                onChange={(e) =>
                  setSubstituteModal((prev) => ({ ...prev, reason: e.target.value }))
                }
              />
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem" }}>
              <button
                type="button"
                className="btn btn-light"
                disabled={assigningSubstitute}
                onClick={() =>
                  setSubstituteModal({
                    isOpen: false,
                    slot: null,
                    substituteTeacher: "",
                    reason: "",
                  })
                }
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={assigningSubstitute || !substituteModal.substituteTeacher}
                onClick={async () => {
                  const exceptionId = substituteModal.slot?.exception?.exceptionId;
                  if (!exceptionId) return;
                  setAssigningSubstitute(true);
                  try {
                    await api.put(
                      `/timetable/exceptions/${exceptionId}/assign-substitute`,
                      {
                        substituteTeacher: substituteModal.substituteTeacher,
                        reason: substituteModal.reason?.trim() || undefined,
                      },
                    );
                    toast.success("Substitute teacher assigned successfully");
                    setSubstituteModal({
                      isOpen: false,
                      slot: null,
                      substituteTeacher: "",
                      reason: "",
                    });
                    if (hasNavigatedWeek) {
                      await fetchScheduleForDateRange(
                        dateRange.startDate,
                        dateRange.endDate,
                      );
                    } else {
                      await refreshWeekly();
                    }
                  } catch (err) {
                    toast.error(
                      err.response?.data?.message ||
                        "Failed to assign substitute teacher",
                    );
                  } finally {
                    setAssigningSubstitute(false);
                  }
                }}
              >
                {assigningSubstitute ? "Assigning..." : "Confirm Substitute"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= CONFIRM MODAL ================= */}
      <ConfirmModal
        isOpen={confirmModal.isOpen}
        onClose={() =>
          setConfirmModal({
            isOpen: false,
            action: "delete",
            slotId: null,
            title: "",
            message: "",
            type: "danger",
          })
        }
        onConfirm={
          confirmModal.action === "publish"
            ? confirmPublishTimetable
            : confirmDeleteSlot
        }
        title={confirmModal.title}
        message={confirmModal.message}
        type={confirmModal.type}
        confirmText={confirmModal.action === "publish" ? "Publish" : "Delete"}
        isLoading={submitting || publishing}
      />

    </>
  );
}

/* ================= FORM FIELD ================= */
function FormField({ label, icon, children }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
      <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontWeight: 600, color: "#1e293b", fontSize: "0.95rem" }}>
        {icon} {label}
      </label>
      {children}
    </div>
  );
}

/* ================= TIMETABLE SLOT ================= */
function TimetableSlot({ slot, canManageTimetable, canAssignSubstitute, onEdit, onDelete, onAssignSubstitute, handleTooltip, handleTooltipLeave }) {
  const slotType = BRAND_COLORS.slotTypes[slot.slotType] || BRAND_COLORS.slotTypes.LECTURE;

  const exception = slot.exception;
  const isCancelled = slot.status === "CANCELLED" || exception?.type === "CANCELLED";
  const isExtra = slot.status === "EXTRA" || exception?.type === "EXTRA";
  const isRescheduled = slot.status === "RESCHEDULED" || exception?.type === "RESCHEDULED";
  const isHoliday = slot.status === "HOLIDAY" || exception?.type === "HOLIDAY";
  const isTeacherChange = exception?.type === "TEACHER_CHANGE";

  let adjustedBg = slotType.bg;
  let adjustedText = slotType.text;
  let adjustedBorder = slotType.border;
  let borderColor = slotType.border;

  if (isCancelled) { adjustedBg = "#fee2e2"; adjustedText = "#dc2626"; adjustedBorder = "#fecaca"; borderColor = "#dc2626"; } 
  else if (isExtra) { adjustedBg = "#dcfce7"; adjustedText = "#16a34a"; adjustedBorder = "#bbf7d0"; borderColor = "#16a34a"; } 
  else if (isRescheduled) { adjustedBg = "#dbeafe"; adjustedText = "#2563eb"; adjustedBorder = "#bfdbfe"; borderColor = "#2563eb"; } 
  else if (isHoliday) { adjustedBg = "#fef2f2"; adjustedText = "#dc2626"; adjustedBorder = "#fecaca"; borderColor = "#dc2626"; }
  else if (isTeacherChange) { adjustedBg = "#eff6ff"; adjustedText = "#1d4ed8"; adjustedBorder = "#bfdbfe"; borderColor = "#2563eb"; }

  return (
    <motion.div
      whileHover={{ y: -2, boxShadow: "0 8px 20px rgba(0, 0, 0, 0.1)", scale: 1.02 }}
      style={{
        backgroundColor: adjustedBg, border: `1px solid ${adjustedBorder}`, borderLeft: `3px solid ${borderColor}`,
        borderRadius: "12px", padding: "0.75rem 0.65rem", height: "100%", display: "flex", flexDirection: "column",
        gap: "0.45rem", transition: "all 0.3s ease", position: "relative", overflow: "visible", minWidth: 0,
        opacity: isCancelled || isHoliday ? 0.78 : 1,
      }}
    >
      {(isCancelled || isExtra || isRescheduled || isHoliday || isTeacherChange) && (
        <div className="mb-1">
          {isCancelled && <span className="badge bg-danger me-1 mb-1" style={{ fontSize: "0.65rem" }}><FaExclamationTriangle size={8} className="me-1" /> CANCELLED</span>}
          {isExtra && <span className="badge bg-success me-1 mb-1" style={{ fontSize: "0.65rem" }}><FaCheckCircle size={8} className="me-1" /> EXTRA</span>}
          {isRescheduled && <span className="badge bg-primary me-1 mb-1" style={{ fontSize: "0.65rem" }}><FaCalendarAlt size={8} className="me-1" /> RESCHEDULED</span>}
          {isHoliday && <span className="badge bg-danger me-1 mb-1" style={{ fontSize: "0.65rem" }}><FaCalendarAlt size={8} className="me-1" /> HOLIDAY</span>}
          {isTeacherChange && <span className="badge bg-info text-dark me-1 mb-1" style={{ fontSize: "0.65rem" }}><FaUserPlus size={8} className="me-1" /> SUBSTITUTE</span>}
        </div>
      )}

      <div style={{ fontWeight: 700, color: adjustedText, fontSize: "0.9rem", display: "flex", alignItems: "center", gap: "0.375rem" }}>
        <FaBook size={14} />{" "}
        <span style={{ textDecoration: isCancelled ? "line-through" : "none" }}>
          {slot.subject_id?.name || "Subject not assigned"}
        </span>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap", fontSize: "0.8rem", color: "#64748b" }}>
        <span style={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
          <FaChalkboardTeacher size={12} /> {slot.teacher_id?.name || "Teacher not assigned"}
        </span>
        {slot.room && (
          <span style={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
            <FaDoorOpen size={12} /> Room {slot.room}
          </span>
        )}
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.375rem", marginTop: "0.25rem" }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", padding: "0.25rem 0.625rem", borderRadius: "6px", backgroundColor: adjustedBg, color: adjustedText, fontSize: "0.75rem", fontWeight: 600, border: `1px solid ${adjustedBorder}` }}>
          <FaLayerGroup size={10} /> {slot.slotType}
        </span>
      </div>

      {exception?.reason && (
        <div style={{ padding: "0.375rem 0.5rem", borderRadius: "6px", backgroundColor: isCancelled ? "#fee2e2" : isExtra ? "#dcfce7" : isRescheduled ? "#dbeafe" : "#fef2f2", border: `1px solid ${isCancelled ? "#fecaca" : isExtra ? "#bbf7d0" : isRescheduled ? "#bfdbfe" : "#fecaca"}`, fontSize: "0.7rem", color: adjustedText, marginTop: "0.25rem" }}>
          <FaInfoCircle size={8} className="me-1" /> {exception.reason}
          {exception.rescheduledTo && <span className="ms-1 fw-bold"> → {new Date(exception.rescheduledTo).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>}
        </div>
      )}

      {canManageTimetable && (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem", marginTop: "0.5rem", paddingTop: "0.5rem", borderTop: "1px dashed #e2e8f0", textDecoration: "none" }}>
          {canAssignSubstitute && isCancelled && exception?.exceptionId && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAssignSubstitute?.();
              }}
              style={{
                width: "100%",
                padding: "0.45rem 0.6rem",
                borderRadius: "8px",
                border: "1px solid #93c5fd",
                backgroundColor: "#eff6ff",
                color: "#1d4ed8",
                fontSize: "0.8rem",
                fontWeight: 600,
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "0.35rem",
              }}
            >
              <FaUserPlus size={12} /> Assign Substitute
            </button>
          )}
          <div style={{ display: "flex", gap: "0.375rem", flexWrap: "wrap" }}>
            <motion.button whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }} onClick={(e) => { e.stopPropagation(); onEdit(); }} style={{ flex: 1, flexShrink: 0, padding: "0.375rem 0.45rem", borderRadius: "8px", border: "1px solid #cbd5e1", backgroundColor: "white", color: BRAND_COLORS.primary.main, fontSize: "0.78rem", fontWeight: 600, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: "0.25rem", transition: "all 0.2s ease", whiteSpace: "nowrap" }}>
              <FaEdit size={13} /> Edit
            </motion.button>
            <motion.button whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }} onClick={(e) => { e.stopPropagation(); onDelete(); }} style={{ flex: 1, flexShrink: 0, padding: "0.375rem 0.45rem", borderRadius: "8px", border: "1px solid #fecaca", backgroundColor: "#fee2e2", color: BRAND_COLORS.danger.main, fontSize: "0.78rem", fontWeight: 600, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: "0.25rem", transition: "all 0.2s ease", whiteSpace: "nowrap" }}>
              <FaTrash size={13} /> Delete
            </motion.button>
          </div>
        </div>
      )}
    </motion.div>
  );
}

/* ================= ADD SLOT BUTTON ================= */

function AddSlotButton({ onClick, time, day, handleTooltip, handleTooltipLeave }) {
  return (
    <motion.button
      type="button"
      whileHover={{
        scale: 1.02,
        backgroundColor: "#dbeafe",
        transform: "translateY(-2px)",
      }}
      whileTap={{ scale: 0.98 }}
      onClick={onClick}
      style={{
        width: "100%",
        minHeight: "62px",
        border: "1.5px dashed #93c5fd",
        borderRadius: "10px",
        backgroundColor: "#eff6ff",
        color: BRAND_COLORS.primary.main,
        cursor: "pointer",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: "4px",
        padding: "8px",
        transition: "all 0.2s ease",
      }}
    >
      <FaPlus size={18} />
      <span style={{ fontSize: "0.75rem", fontWeight: 600 }}>
        Add Slot
      </span>
      <span style={{ fontSize: "0.68rem", color: "#64748b" }}>
        {day} · {formatTime12Hour(time.start)}–{formatTime12Hour(time.end)}
      </span>
    </motion.button>
  );
}

/* ================= STYLES ================= */
const headerCellStyle = {
  padding: "0.85rem 0.5rem",
  textAlign: "center",
  fontWeight: 700,
  color: "#1e293b",
  fontSize: "0.85rem",
  textTransform: "uppercase",
  letterSpacing: "0.5px",
  backgroundColor: "#f1f5f9",
  boxShadow: "inset 0 -2px 0 #e2e8f0",
  minWidth: "152px",
  whiteSpace: "nowrap",
};

const cellStyle = {
  padding: "0.5rem",
  fontSize: "0.9rem",
  color: "#1e293b",
  borderBottom: "1px solid #e2e8f0",
  verticalAlign: "middle",
  minWidth: "152px",
};

const inputStyle = {
  width: "100%",
  padding: "0.875rem 1.25rem",
  borderRadius: "12px",
  border: "1px solid #e2e8f0",
  fontSize: "1rem",
  backgroundColor: "white",
  color: "#1e293b",
  fontWeight: 500,
};