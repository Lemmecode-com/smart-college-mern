import React, { useEffect, useState, useRef, useContext } from "react";
import { useNavigate } from "react-router-dom";
import api from "../../../../api/axios";
import { toast } from "react-toastify";
import ConfirmModal from "../../../../components/ConfirmModal";
import Breadcrumb from "../../../../components/Breadcrumb";
import PageHeader from "../../../../components/PageHeader";
import Loading from "../../../../components/Loading";
import { AuthContext } from "../../../../auth/AuthContext";
import {
  FaCalendarAlt,
  FaChalkboardTeacher,
  FaDoorOpen,
  FaPlay,
  FaSyncAlt,
  FaCheckCircle,
  FaExclamationTriangle,
  FaInfoCircle,
  FaClock,
  FaUniversity,
  FaLayerGroup,
  FaBook,
  FaArrowLeft,
  FaBell,
  FaSun,
  FaPauseCircle,
  FaHourglassStart,
  FaHourglassEnd,
  FaLightbulb,
  FaTimesCircle,
  FaLock,
} from "react-icons/fa";
import { motion, AnimatePresence } from "framer-motion";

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
const floatVariants = {
  initial: { y: 0 },
  float: {
    y: [-3, 3, -3],
    transition: { duration: 2, repeat: Infinity, ease: "easeInOut" },
  },
};
const spinVariants = {
  animate: {
    rotate: 360,
    transition: { duration: 1, repeat: Infinity, ease: "linear" },
  },
};

const DAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT"];
const DAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const TIMES = [
  "09:00 - 10:00",
  "10:00 - 11:00",
  "11:00 - 12:00",
  "12:00 - 13:00",
  "13:00 - 14:00",
  "14:00 - 15:00",
  "15:00 - 16:00",
  "16:00 - 17:00",
];

// Helper function to format time in 12-hour format with AM/PM
const formatTime12Hour = (time24) => {
  if (!time24) return "";
  const [hours, minutes] = time24.split(":").map(Number);
  const period = hours >= 12 ? "PM" : "AM";
  const hours12 = hours % 12 || 12; // Convert 0 to 12 for 12 AM
  return `${hours12}:${minutes.toString().padStart(2, "0")} ${period}`;
};

// CSS Styles
const componentStyles = `
.schedule-container {
  min-height: 100vh;
  background: linear-gradient(135deg, #f8fafc 0%, #e0f2fe 100%);
  padding: 0.5rem 1.5rem 1.5rem;
}
.schedule-content {
  width: 100%;
  margin: 0 auto;
}
.loading-wrapper {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 80vh;
}
.loading-spinner {
  text-align: center;
}
.spinner-icon {
  font-size: 4rem;
  color: #1a4b6d;
  margin-bottom: 1.5rem;
}
.loading-spinner h3 {
  margin: 0 0 0.5rem 0;
  color: #1e293b;
  font-weight: 700;
  font-size: 1.5rem;
}
.loading-spinner p {
  color: #64748b;
  margin: 0;
}
.breadcrumb {
  margin-bottom: 1rem;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-wrap: wrap;
}
.btn-breadcrumb {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  color: #1a4b6d;
  background: none;
  border: none;
  font-size: 0.95rem;
  font-weight: 500;
  cursor: pointer;
  padding: 0.5rem;
  border-radius: 8px;
  transition: all 0.3s ease;
}
.btn-breadcrumb:hover {
  background-color: #f1f5f9;
}
.breadcrumb-separator {
  color: #94a3b8;
}
.breadcrumb-current {
  color: #1a4b6d;
  font-weight: 600;
  font-size: 1rem;
}
.btn-text {
  display: none;
}
@media (min-width: 768px) {
  .btn-text {
    display: inline;
  }
}
.stats-bar {
  margin-bottom: 1.5rem;
}
.stats-items {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 1rem;
}
.stat-item {
  display: flex;
  align-items: center;
  gap: 0.875rem;
  min-width: 0;
  min-height: 96px;
  padding: 1rem 1.125rem;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-left: 4px solid var(--stat-accent, #1a4b6d);
  border-radius: 14px;
  box-shadow: 0 4px 14px rgba(15, 58, 74, 0.05);
  transition: border-color 0.2s ease, box-shadow 0.2s ease, transform 0.2s ease;
}
.stat-item:hover {
  transform: translateY(-2px);
  box-shadow: 0 8px 18px rgba(15, 58, 74, 0.08);
}
.stat-icon {
  width: 42px;
  height: 42px;
  border-radius: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.stat-info {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.stat-label {
  font-size: 0.82rem;
  color: #64748b;
  font-weight: 600;
  line-height: 1.35;
}
.stat-value {
  margin-top: 0.2rem;
  font-size: 1.35rem;
  line-height: 1.2;
  font-weight: 750;
  color: #0f3a4a;
  overflow-wrap: anywhere;
}
.schedule-header-actions {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}
.schedule-current-time {
  min-width: 116px;
  padding: 0.55rem 0.8rem;
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 11px;
  background: rgba(255, 255, 255, 0.1);
  text-align: center;
}
.schedule-current-time-label {
  margin-bottom: 0.15rem;
  color: rgba(255, 255, 255, 0.75);
  font-size: 0.7rem;
}
.schedule-current-time-value {
  color: #ffffff;
  font-size: 1rem;
  font-weight: 700;
}
.schedule-refresh {
  min-height: 44px;
  padding: 0.65rem 1rem;
  border: 1px solid #ffffff;
  border-radius: 10px;
  background: #ffffff;
  color: #0e3746;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  font-size: 0.9rem;
  font-weight: 650;
  white-space: nowrap;
  cursor: pointer;
  transition: transform 0.2s ease, box-shadow 0.2s ease;
}
.schedule-refresh:hover {
  transform: translateY(-2px);
  box-shadow: 0 5px 13px rgba(0, 0, 0, 0.16);
}
.schedule-refresh:focus-visible,
.btn-action:focus-visible {
  outline: 3px solid #60a5fa;
  outline-offset: 3px;
}
.error-banner {
  margin-bottom: 1.5rem;
  padding: 1rem;
  border-radius: 12px;
  background: rgba(220, 53, 69, 0.05);
  border: 1px solid #dc3545;
  color: #dc3545;
  display: flex;
  align-items: center;
  gap: 0.75rem;
}
.error-close {
  margin-left: auto;
  background: none;
  border: none;
  color: #dc3545;
  cursor: pointer;
  font-size: 1.25rem;
}
.schedule-card {
  background: white;
  border: 1px solid #e2e8f0;
  border-radius: 18px;
  box-shadow: 0 8px 26px rgba(15, 58, 74, 0.07);
  overflow: hidden;
  margin-bottom: 1.5rem;
}
.card-header {
  padding: 1.25rem 1.5rem;
  border-bottom: 1px solid #e2e8f0;
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 1rem;
  background: linear-gradient(135deg, #f8fbfc 0%, #eef6f8 100%);
}
.card-header h2 {
  margin: 0;
  font-size: 1.25rem;
  font-weight: 700;
  color: #1e293b;
  display: flex;
  align-items: center;
  gap: 0.75rem;
}
.sun-icon {
  color: #ffc107;
}
.info-badge {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  background: #e8f2f5;
  color: #164e63;
  border: 1px solid #d5e6eb;
  padding: 0.5rem 0.8rem;
  border-radius: 20px;
  font-size: 0.82rem;
  font-weight: 600;
}
.info-text {
  display: inline;
}
@media (max-width: 480px) {
  .info-badge {
    justify-content: center;
    flex-wrap: wrap;
    white-space: normal;
    text-align: center;
  }
}
.slots-list {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.schedule-row {
  background: white;
  border: 1px solid;
  border-radius: 15px;
  padding: 1.25rem;
  display: flex;
  transition: all 0.3s ease;
  position: relative;
  overflow: hidden;
}
.schedule-row:hover {
  transform: translateY(-3px);
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.1);
}
.active-indicator {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 4px;
  background: linear-gradient(135deg, #1a4b6d 0%, #0f3a4a 100%);
  z-index: 1;
}
.time-column {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 0.875rem;
  border-radius: 12px;
  margin-bottom: 0;
}
.time-start {
  font-size: 1.05rem;
  color: #123f50;
  font-weight: 750;
  margin-bottom: 0.25rem;
}
.time-end {
  font-size: 0.9rem;
  color: #64748b;
  font-weight: 500;
}
.status-badge {
  margin-top: 0.75rem;
  padding: 0.3rem 0.7rem;
  border-radius: 999px;
  font-size: 0.8rem;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  justify-content: center;
}
.status-active {
  background: #e0f2fe;
  color: #0369a1;
  border: 1px solid #bae6fd;
}
.status-completed {
  background: #f1f5f9;
  color: #475569;
  border: 1px solid #e2e8f0;
}
.status-session-active {
  background: #dcfce7;
  color: #166534;
  border: 1px solid #bbf7d0;
}
.content-column {
  flex: 1;
  width: 100%;
  min-width: 0;
}
.content-top {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 1.25rem;
  margin-bottom: 1rem;
}
.subject-info {
  flex: 1;
  min-width: 0;
}
.subject-name {
  font-weight: 700;
  font-size: 1.2rem;
  line-height: 1.3;
  color: #0f172a;
  margin-bottom: 0.6rem;
}
.subject-meta {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-wrap: wrap;
}
.badge-type,
.badge-room,
.badge-status,
.badge-academic {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.35rem 0.7rem;
  border-radius: 8px;
  font-size: 0.82rem;
  font-weight: 600;
  line-height: 1.2;
}
.badge-room,
.badge-academic {
  background: #f8fafc;
  color: #475569;
  border: 1px solid #e2e8f0;
}
.badge-status.published {
  background: #ecfdf3;
  color: #166534;
  border: 1px solid #bbf7d0;
}
.badge-status.draft {
  background: #fff1f2;
  color: #9f1239;
  border: 1px solid #fecdd3;
}
.timetable-info {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  flex-shrink: 0;
  max-width: 220px;
  text-align: right;
}
.timetable-name {
  font-size: 0.9rem;
  color: #334155;
  font-weight: 600;
  margin-bottom: 0.2rem;
  overflow-wrap: anywhere;
}
.timetable-meta {
  font-size: 0.82rem;
  color: #64748b;
  overflow-wrap: anywhere;
}
.content-bottom {
  padding-top: 1rem;
  border-top: 1px solid #e2e8f0;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
.teacher-info {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  color: #475569;
  font-size: 0.92rem;
}
.teacher-icon {
  color: #1a4b6d;
}
.btn-action {
  width: 100%;
  min-height: 46px;
  padding: 0.75rem 1rem;
  border-radius: 10px;
  border: none;
  font-size: 0.95rem;
  font-weight: 600;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.625rem;
  transition: all 0.2s ease;
}
.btn-action:disabled {
  cursor: not-allowed;
  opacity: 0.8;
}
.btn-creating {
  background: #16a34a;
  color: white;
}
.btn-active {
  background: #ecfdf3;
  color: #166534;
  border: 1px solid #86efac;
}
.btn-ended {
  background: #f8fafc;
  color: #475569;
  border: 1px solid #e2e8f0;
}
.btn-unpublished {
  background: #fff1f2;
  color: #9f1239;
  border: 1px solid #fecdd3;
}
.btn-upcoming {
  background: #f0f9ff;
  color: #0c4a6e;
  border: 1px solid #bae6fd;
}
.btn-cancelled {
  background: #fef2f2;
  color: #991b1b;
  border: 1px solid #fecaca;
}
.btn-holiday {
  background: #fffbeb;
  color: #92400e;
  border: 1px solid #fde68a;
}
.btn-rescheduled {
  background: #ecfeff;
  color: #155e75;
  border: 1px solid #a5f3fc;
}
.btn-start {
  background: linear-gradient(135deg, #16a34a 0%, #15803d 100%);
  color: white;
  box-shadow: 0 3px 10px rgba(22, 163, 74, 0.22);
}
.btn-start:hover {
  transform: translateY(-1px);
  box-shadow: 0 6px 14px rgba(22, 163, 74, 0.28);
}
.info-message {
  padding: 0.75rem 0.875rem;
  border-radius: 10px;
  font-size: 0.88rem;
  line-height: 1.5;
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
}
.info-message svg {
  margin-top: 0.1rem;
  flex-shrink: 0;
}
.info-error {
  background: #f8fafc;
  color: #475569;
  border: 1px solid #e2e8f0;
}
.info-success {
  background: #f0f9ff;
  color: #075985;
  border: 1px solid #bae6fd;
}
.info-info {
  background: #f0f9ff;
  color: #075985;
  border: 1px solid #bae6fd;
}
.info-warning {
  background: #fffbeb;
  color: #92400e;
  border: 1px solid #fde68a;
}
.info-banner {
  margin-top: 1.5rem;
  padding: 1.125rem 1.25rem;
  border-radius: 14px;
  background: #fffbeb;
  border: 1px solid #fcd34d;
  display: flex;
  align-items: flex-start;
  gap: 0.875rem;
}
.info-banner-icon {
  color: #d97706;
  flex-shrink: 0;
  margin-top: 0.15rem;
  font-size: 1.25rem;
}
.info-banner-content {
  color: #92400e;
  font-size: 0.93rem;
  line-height: 1.65;
  overflow-wrap: anywhere;
}
.empty-state {
  padding: 3rem 1.5rem;
  text-align: center;
  color: #64748b;
}
.empty-icon {
  margin-bottom: 1.5rem;
  opacity: 0.3;
  color: #e2e8f0;
}
.empty-title {
  margin: 0 0 0.75rem 0;
  color: #1e293b;
  font-weight: 700;
  font-size: 1.75rem;
}
.empty-message {
  margin: 0;
  font-size: 1.1rem;
  max-width: 600px;
  margin: 0 auto;
  line-height: 1.6;
}
.spin {
  animation: spin 1s linear infinite;
}
@keyframes spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}
@keyframes pulse {
  0%, 100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.9;
    transform: scale(1.02);
  }
}
@media (max-width: 1024px) {
  .schedule-container {
    padding: 0.5rem 1rem 1rem;
  }
  .stats-items {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 768px) {
  .card-header {
    flex-direction: column;
    text-align: center;
  }
  .content-top {
    flex-direction: column;
  }
  .timetable-info {
    align-items: flex-start;
    min-width: 100%;
    max-width: 100%;
    text-align: left;
    margin-top: 0.25rem;
  }
  .btn-action {
    font-size: 0.95rem;
    padding: 0.75rem;
  }
}
@media (max-width: 480px) {
  .subject-name {
    font-size: 1.1rem;
  }
  .schedule-row {
    padding: 1rem;
  }
}

@media (max-width: 767.98px) {
  .schedule-container {
    padding: 0.5rem !important;
  }
  .schedule-container .schedule-header-actions {
    width: 100%;
    justify-content: space-between;
  }
  .schedule-container .schedule-current-time {
    flex: 1;
  }
  .schedule-container .stats-items {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.75rem;
  }
  .schedule-container .stat-item {
    padding: 0.85rem;
    min-height: 88px;
  }
  .schedule-container .stat-label {
    overflow-wrap: anywhere;
  }
}

@media (max-width: 450px) {
  .schedule-container .stats-items {
    grid-template-columns: minmax(0, 1fr);
  }
  .schedule-container .stat-info {
    min-width: 0;
  }
  .schedule-container .stat-label {
    overflow-wrap: anywhere;
  }
  .schedule-container .schedule-header-actions {
    gap: 0.5rem;
  }
  .schedule-container .schedule-refresh {
    min-width: 44px;
    padding: 0.65rem;
  }
  .schedule-container .btn-text {
    display: none;
  }
}

/* ================= TOAST NOTIFICATIONS ================= */
.Toastify__toast {
  border-radius: 12px;
  font-weight: 600;
  font-size: 0.95rem;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.15);
  padding: 14px 18px;
  min-width: 320px;
}

.Toastify__toast--success {
  background: linear-gradient(135deg, #10b981 0%, #059669 100%);
  color: #ffffff;
}

.Toastify__toast--success .Toastify__progress-bar {
  background: linear-gradient(90deg, #34d399 0%, #10b981 100%);
}

.Toastify__toast--error {
  background: linear-gradient(135deg, #ef4444 0%, #dc2626 100%);
  color: #ffffff;
}

.Toastify__toast--error .Toastify__progress-bar {
  background: linear-gradient(90deg, #f87171 0%, #ef4444 100%);
}

.Toastify__toast--warning {
  background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%);
  color: #ffffff;
}

.Toastify__toast--warning .Toastify__progress-bar {
  background: linear-gradient(90deg, #fbbf24 0%, #f59e0b 100%);
}

.Toastify__toast--info {
  background: linear-gradient(135deg, #3b82f6 0%, #2563eb 100%);
  color: #ffffff;
}

.Toastify__toast--info .Toastify__progress-bar {
  background: linear-gradient(90deg, #60a5fa 0%, #3b82f6 100%);
}

.Toastify__toast-body {
  font-weight: 600;
  letter-spacing: 0.01em;
}

.Toastify__close-button {
  color: rgba(255, 255, 255, 0.8);
  opacity: 0.7;
  transition: opacity 0.2s ease;
}

.Toastify__close-button:hover {
  opacity: 1;
}
`;

const PAGE_LOAD_TOAST_ID = "teacher-my-schedule-load";

export default function MySchedule() {
  const [weekly, setWeekly] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [creating, setCreating] = useState(null);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [activeSessions, setActiveSessions] = useState({});
  const [attendanceSessions, setAttendanceSessions] = useState({});
  const [sessionsLoaded, setSessionsLoaded] = useState(false);
  const [sessionTimers, setSessionTimers] = useState({});
  const [todaySlotsData, setTodaySlotsData] = useState(null);
  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    slot: null,
    timeSlot: null,
  });
  const [teacherId, setTeacherId] = useState(null);
  const [onlyMyClasses, setOnlyMyClasses] = useState(false);
  const { user } = useContext(AuthContext);
  const isHod = user?.role === "HOD";
  const navigate = useNavigate();
  const toastIds = useRef({});

  // Safe window check
  const isClient = typeof window !== "undefined";
  const getWindowWidth = () => (isClient ? window.innerWidth : 1024);

  // Update current time every minute
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 60000);
    return () => clearInterval(timer);
  }, []);

  // Load from localStorage on mount (scoped by logged-in user id)
  useEffect(() => {
    if (!isClient) return;
    const uid = user?.id || user?.realId;
    if (!uid) {
      setSessionsLoaded(true);
      return;
    }
    const today = new Date().toISOString().split("T")[0];
    // Read only user-scoped keys (ignore old unscoped keys to prevent cross-user leakage)
    const storedSessions = localStorage.getItem(`${uid}_activeSessions_${today}`);
    const storedAttendance = localStorage.getItem(
      `${uid}_attendanceSessions_${today}`,
    );
    if (storedSessions) {
      try {
        setActiveSessions(JSON.parse(storedSessions));
      } catch (e) {
        // Failed to parse stored sessions
      }
    }
    if (storedAttendance) {
      try {
        setAttendanceSessions(JSON.parse(storedAttendance));
      } catch (e) {
        // Failed to parse stored attendance
      }
    }
    setSessionsLoaded(true);
  }, [isClient, user?.id, user?.realId]);

  // Fetch current teacher profile for HOD ownership validation
  useEffect(() => {
    const fetchTeacherProfile = async () => {
      if (!user || (user.role !== "TEACHER" && user.role !== "HOD")) return;
      try {
        const res = await api.get("/teachers/my-profile");
        setTeacherId(res.data.teacher?._id);
      } catch (err) {
        console.error("Failed to fetch teacher profile:", err);
      }
    };
    fetchTeacherProfile();
  }, [user]);

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        setError(null);

        // Load weekly schedule (all slots for teacher)
        const res = await api.get("/timetable/weekly");
        setWeekly(res.data.weekly || {});

        // Fetch today's slots with attendance status (NEW)
        await loadTodaySlots();

        // Fetch active attendance sessions
        await loadActiveSessions();

        if (!toastIds.current.success) {
          toast.success("Schedule loaded successfully!", {
            toastId: PAGE_LOAD_TOAST_ID,
            position: "top-right",
            autoClose: 3000,
            icon: <FaCheckCircle />,
          });
          toastIds.current.success = true;
        }
      } catch (err) {
        const errorMsg =
          err.response?.data?.message ||
          "Failed to load your schedule. Please try again.";
        setError(errorMsg);
        if (!toastIds.current.error) {
          toast.error(errorMsg, {
            toastId: "schedule-error",
            position: "top-right",
            autoClose: 5000,
            icon: <FaExclamationTriangle />,
          });
          toastIds.current.error = true;
        }
      } finally {
        setLoading(false);
      }
    };
    load();
    return () => {
      toast.dismiss(PAGE_LOAD_TOAST_ID);
    };
  }, []);

  // Load today's slots with attendance status (NEW FUNCTION)
  const loadTodaySlots = async () => {
    try {
      const res = await api.get("/attendance/today-slots");
      setTodaySlotsData(res.data);
      // Store today's slots in localStorage for quick access (scoped to user)
      if (isClient) {
        const uid = user?.id || user?.realId;
        if (uid) {
          const today = new Date().toISOString().split("T")[0];
          localStorage.setItem(`${uid}_todaySlots_${today}`, JSON.stringify(res.data));
        }
      }
    } catch (err) {
      // Don't fail the entire load, just use weekly data
    }
  };

  // Load active attendance sessions
  const loadActiveSessions = async () => {
    try {
      const today = new Date();
      const todayStr = today.toISOString().split("T")[0];
      const res = await api.get("/attendance/sessions", {
        params: { date: todayStr, limit: 100 },
      });
      const sessionsList = Array.isArray(res.data)
        ? res.data
        : res.data?.sessions || [];
      // Map OPEN sessions to activeSessions and CLOSED sessions to attendanceSessions
      const sessionsMap = {};
      const closedMap = {};
      sessionsList.forEach((session) => {
        if (!session) return;
        if (session.lectureDate) {
          const parsedDate = new Date(session.lectureDate);
          if (!Number.isNaN(parsedDate.getTime())) {
            const utcDate = parsedDate.toISOString().slice(0, 10);
            const localDate = `${parsedDate.getFullYear()}-${String(parsedDate.getMonth() + 1).padStart(2, "0")}-${String(parsedDate.getDate()).padStart(2, "0")}`;
            if (utcDate !== todayStr && localDate !== todayStr) return;
          }
        }
        const rawSlotId = session.slot_id?._id || session.slot_id;
        if (!rawSlotId) return;
        const slotId = String(rawSlotId);
        if (session.status === "OPEN") {
          sessionsMap[slotId] = session;
        } else if (session.status === "CLOSED") {
          closedMap[slotId] = session;
        }
      });
      setActiveSessions(sessionsMap);
      setAttendanceSessions(closedMap);
      // Store in localStorage (scoped to user)
      if (isClient) {
        const uid = user?.id || user?.realId;
        if (uid) {
          localStorage.setItem(
            `${uid}_activeSessions_${todayStr}`,
            JSON.stringify(sessionsMap),
          );
          localStorage.setItem(
            `${uid}_attendanceSessions_${todayStr}`,
            JSON.stringify(closedMap),
          );
        }
      }
    } catch (err) {
      // Don't show error toast for this, just use empty state
    }
  };

  // Calculate time remaining for active sessions
  useEffect(() => {
    if (!isClient) return;
    const timer = setInterval(() => {
      const newTimers = {};
      Object.keys(activeSessions).forEach((slotId) => {
        const slot = findSlotById(slotId);
        if (slot) {
          const endTime = slot.endTime;
          const [endHour, endMin] = endTime.split(":").map(Number);
          const now = new Date();
          const endDateTime = new Date();
          endDateTime.setHours(endHour, endMin, 0, 0);
          const diffMs = endDateTime - now;
          const diffMins = Math.max(0, Math.floor(diffMs / 60000));
          const diffSecs = Math.max(0, Math.floor((diffMs % 60000) / 1000));
          newTimers[slotId] = {
            minutes: diffMins,
            seconds: diffSecs,
            isActive: diffMs > 0,
          };
        }
      });
      setSessionTimers(newTimers);
    }, 1000);
    return () => clearInterval(timer);
  }, [activeSessions, weekly, isClient]);

  // Find slot by ID
  const findSlotById = (slotId) => {
    for (const day of DAYS) {
      const slots = weekly[day] || [];
      const slot = slots.find((s) => s._id === slotId);
      if (slot) return slot;
    }
    return null;
  };

  /* ================= OPEN CONFIRM MODAL ================= */
  const openConfirmModal = (slot, timeSlot) => {
    const today = new Date();

    // Get today's day abbreviation
    const dayMap = {
      0: "SUN",
      1: "MON",
      2: "TUE",
      3: "WED",
      4: "THU",
      5: "FRI",
      6: "SAT",
    };
    const currentDayAbbr = dayMap[today.getDay()];

    // Check if it's today's lecture
    if (slot.day !== currentDayAbbr) {
      toast.error("Attendance can only be started for today's lectures.", {
        toastId: "day-error",
        position: "top-right",
        autoClose: 4000,
        icon: <FaExclamationTriangle />,
      });
      return;
    }

    // STRICT TIME CHECK: Verify current time is within slot time
    const [startTime, endTime] = timeSlot.split(" - ");
    const [startHour, startMin] = startTime.split(":").map(Number);
    const [endHour, endMin] = endTime.split(":").map(Number);
    const now = new Date();
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    const startMinutes = startHour * 60 + startMin;
    const endMinutes = endHour * 60 + endMin;

    // Check if class time has started
    if (currentMinutes < startMinutes) {
      toast.error(
        `Class hasn't started yet. Attendance can be started from ${startTime}.`,
        {
          toastId: "before-time",
          position: "top-right",
          autoClose: 5000,
          icon: <FaHourglassStart />,
        },
      );
      return;
    }

    // Check if class time has ended
    if (currentMinutes >= endMinutes) {
      toast.error(
        `Class has ended at ${endTime}. Attendance cannot be started after class time.`,
        {
          toastId: "after-time",
          position: "top-right",
          autoClose: 5000,
          icon: <FaHourglassEnd />,
        },
      );
      return;
    }

    // Check if attendance is already active (from backend data)
    if (slot.hasOpenSession) {
      toast.warning("Attendance session is already active for this lecture.", {
        toastId: "already-active",
        position: "top-right",
        autoClose: 4000,
        icon: <FaInfoCircle />,
      });
      return;
    }

    // Check if attendance already exists (closed session)
    if (slot.hasClosedSession) {
      toast.warning("Attendance session is already closed for this lecture.", {
        toastId: "already-closed",
        position: "top-right",
        autoClose: 4000,
        icon: <FaInfoCircle />,
      });
      return;
    }

    // Open the confirm modal instead of using window.confirm()
    setConfirmModal({
      isOpen: true,
      slot,
      timeSlot,
    });
  };

  /* ================= CREATE ATTENDANCE (API CALL) ================= */
  const createAttendanceSession = async () => {
    const { slot, timeSlot } = confirmModal;
    if (!slot || !timeSlot) return;

    const today = new Date();

    try {
      setCreating(slot._id);
      const todayDate = today.toISOString().split("T")[0];

      const res = await api.post("/attendance/sessions", {
        slot_id: slot._id,
        lectureDate: todayDate,
        lectureNumber: 1,
      });

      const newSession = res.data.session;
      const slotId = slot._id;

      // Update state
      const newActiveSessions = {
        ...activeSessions,
        [slotId]: newSession,
      };
      setActiveSessions(newActiveSessions);

      // Store in localStorage (scoped to user)
      if (isClient) {
        const uid = user?.id || user?.realId;
        if (uid) {
          const todayStr = today.toISOString().split("T")[0];
          localStorage.setItem(
            `${uid}_activeSessions_${todayStr}`,
            JSON.stringify(newActiveSessions),
          );
        }
      }

      toast.success("Attendance session started successfully! Redirecting...", {
        toastId: "start-success",
        position: "top-right",
        autoClose: 2000,
        icon: <FaCheckCircle />,
      });

      // Close the modal
      setConfirmModal({ isOpen: false, slot: null, timeSlot: null });

      // Refresh today's slots data
      await loadTodaySlots();

      // Navigate to session page
      setTimeout(() => {
        navigate(`/attendance/session/${newSession._id}`);
      }, 2000);
    } catch (err) {
      const message =
        err.response?.data?.message ||
        "Failed to create attendance session. Please try again.";
      toast.error(message, {
        toastId: "start-error",
        position: "top-right",
        autoClose: 5000,
        icon: <FaExclamationTriangle />,
      });

      // If error says attendance already exists, refresh session state from backend
      if (
        message.toLowerCase().includes("already") ||
        message.toLowerCase().includes("exists") ||
        message.toLowerCase().includes("duplicate")
      ) {
        await loadActiveSessions();
      }

      // Close the modal on error
      setConfirmModal({ isOpen: false, slot: null, timeSlot: null });
    } finally {
      setCreating(null);
    }
  };

  // Get current day and time for highlighting
  const today = new Date();

  // ✅ CORRECT: Get today's day abbreviation
  const dayMap = {
    0: "SUN",
    1: "MON",
    2: "TUE",
    3: "WED",
    4: "THU",
    5: "FRI",
    6: "SAT",
  };
  const currentDayAbbr = dayMap[today.getDay()];
  const currentDayName =
    DAY_NAMES[DAYS.indexOf(currentDayAbbr)] || currentDayAbbr;
  const currentHour = currentTime.getHours();
  const currentMinute = currentTime.getMinutes();

  // Filter today's slots only - Use todaySlotsData if available, otherwise fall back to weekly
  const todaysSlots = todaySlotsData?.slots || weekly[currentDayAbbr] || [];
  const displayedSlots =
    isHod && onlyMyClasses
      ? todaysSlots.filter((slot) => {
          const slotTeacherId = slot.teacher_id?._id || slot.teacher_id;
          return (
            teacherId &&
            slotTeacherId &&
            String(slotTeacherId) === String(teacherId)
          );
        })
      : todaysSlots;

  // Responsive styles
  const getResponsiveStyles = () => {
    const width = getWindowWidth();
    const isMobile = width < 768;
    const isTablet = width >= 768 && width < 1024;
    return {
      container: {
        maxWidth: isMobile ? "100%" : "none",
        padding: isMobile ? "0.75rem" : "1.5rem",
      },
      statsLabel: {
        fontSize: isMobile ? "0.75rem" : "0.85rem",
      },
      statsValue: {
        fontSize: isMobile ? "1rem" : "1.15rem",
      },
      cardPadding: {
        padding: isMobile ? "1rem" : "1.5rem",
      },
      timeColumn: {
        minWidth: isMobile ? "90px" : "120px",
        fontSize: isMobile ? "1.2rem" : "1.5rem",
      },
      buttonPadding: {
        padding: isMobile ? "0.75rem" : "0.875rem",
      },
    };
  };
  const styles = getResponsiveStyles();

// Loading State
if (loading || !sessionsLoaded) {
  return (
    <div className="parent-portal-wrapper">
      <div
        className="parent-portal-container parent-loading-container"
        style={{ minHeight: "70vh" }}
      >
        <Loading
          size="md"
          color="primary"
          text="Loading Today's Schedule..."
        />
      </div>
    </div>
  );
}

  return (
    <AnimatePresence mode="wait">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="schedule-container"
      >
        <style>{componentStyles}</style>
        <div
          className="schedule-content"
          style={{ maxWidth: styles.container.maxWidth }}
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
                    {
                      label: "Dashboard",
                      path:
                        user?.role === "TEACHER"
                          ? "/teacher/dashboard"
                          : "/hod/dashboard",
                    },
                    { label: "Today's Schedule" },
                  ]}
                />
              </div>
            </div>
          <PageHeader
            icon={FaCalendarAlt}
            title="Today's Schedule"
            subtitle={`${currentDayName}, ${today.toLocaleDateString("en-US", {
              month: "long",
              day: "numeric",
              year: "numeric",
            })}`}
            className="schedule-page-header"
            actions={
              <div className="schedule-header-actions">
                <div className="schedule-current-time">
                  <div className="schedule-current-time-label">Current Time</div>
                  <div className="schedule-current-time-value">
                    {currentTime.toLocaleTimeString("en-US", {
                      hour: "2-digit",
                      minute: "2-digit",
                      hour12: true,
                    })}
                  </div>
                </div>
                <motion.button
                  type="button"
                  whileHover={{ y: -2 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={async () => {
                    setLoading(true);
                    await loadActiveSessions();
                    setLoading(false);
                    toast.info("Schedule refreshed!", {
                      position: "top-right",
                      autoClose: 2000,
                      icon: <FaSyncAlt />,
                    });
                  }}
                  className="schedule-refresh"
                >
                  <FaSyncAlt className={loading ? "spin" : ""} />
                  <span className="btn-text">Refresh</span>
                </motion.button>
              </div>
            }
          />
          <div className="stats-bar">
            <div className="stats-items">
              <StatItem
                icon={<FaUniversity />}
                label="Total Classes"
                value={displayedSlots.length}
                color="#2563eb"
                styles={styles}
              />
              <StatItem
                icon={<FaCheckCircle />}
                label="Available for Attendance"
                value={
                  isHod && onlyMyClasses
                    ? displayedSlots.filter(
                        (s) => s.timetable_id?.status === "PUBLISHED",
                      ).length
                    : todaySlotsData?.availableForAttendance ||
                      displayedSlots.filter(
                        (s) => s.timetable_id?.status === "PUBLISHED",
                      ).length
                }
                color="#16a34a"
                styles={styles}
              />
              <StatItem
                icon={<FaBell />}
                label="Active Sessions"
                value={
                  displayedSlots.filter(
                    (s) => !!activeSessions[s._id] || s.hasOpenSession,
                  ).length
                }
                color="#d97706"
                styles={styles}
              />
              <StatItem
                icon={<FaCalendarAlt />}
                label="Current Day"
                value={currentDayName}
                color="#0f766e"
                styles={styles}
              />
            </div>
          </div>
          {/* ================= ERROR STATE ================= */}
          {error && (
            <motion.div
              initial={{ opacity: 0, y: -20 }}
              animate={{ opacity: 1, y: 0 }}
              className="error-banner"
            >
              <FaExclamationTriangle size={getWindowWidth() < 768 ? 16 : 20} />
              <span>{error}</span>
              <button
                onClick={() => {
                  setError(null);
                  toastIds.current.error = false;
                }}
                className="error-close"
              >
                <FaTimesCircle />
              </button>
            </motion.div>
          )}
          {/* ================= TODAY'S SCHEDULE ================= */}
          <motion.div
            variants={fadeInVariants}
            custom={0}
            initial="hidden"
            animate="visible"
            className="schedule-card"
          >
            <div className="card-header">
              <h2>
                <FaSun className="sun-icon" /> Today's Classes
              </h2>
              <div className="d-flex align-items-center gap-3 flex-wrap">
                {isHod && (
                  <label
                    className="form-check form-switch d-inline-flex align-items-center gap-2 m-0 px-3 py-1 rounded-pill"
                    style={{
                      backgroundColor: onlyMyClasses ? "#dbeafe" : "#f1f5f9",
                      border: `1px solid ${onlyMyClasses ? "#93c5fd" : "#cbd5e1"}`,
                      cursor: "pointer",
                      userSelect: "none",
                    }}
                  >
                    <input
                      type="checkbox"
                      className="form-check-input m-0"
                      role="switch"
                      aria-label="My Classes"
                      checked={onlyMyClasses}
                      onChange={(e) => setOnlyMyClasses(e.target.checked)}
                      style={{ cursor: "pointer" }}
                    />
                    <span
                      style={{
                        fontSize: "0.85rem",
                        fontWeight: 600,
                        color: onlyMyClasses ? "#1e40af" : "#334155",
                      }}
                    >
                      My Classes
                    </span>
                  </label>
                )}
                <div className="info-badge">
                  <FaInfoCircle />
                  <span className="info-text">
                    Only today's classes are shown
                  </span>
                </div>
              </div>
            </div>
            <div
              className="card-body"
              style={{ padding: styles.cardPadding.padding }}
            >
              {displayedSlots.length === 0 ? (
                <EmptyState
                  icon={<FaCalendarAlt />}
                  title="No Classes Today"
                  message={
                    isHod && onlyMyClasses
                      ? `You don't have any personal classes scheduled for ${currentDayName}.`
                      : `You don't have any scheduled classes for ${currentDayName}. Enjoy your day off!`
                  }
                />
              ) : (
                <div className="slots-list">
                  {displayedSlots.map((slot, idx) => {
                    const time = `${slot.startTime} - ${slot.endTime}`;
                    return (
<ScheduleRow
                         key={slot._id || slot.startTime || `schedule-${time}`}
                         time={time}
                         slot={slot}
                         isCurrent={isCurrentTimeSlot(time)}
                         onStartAttendance={openConfirmModal}
                         creating={creating === slot._id}
                         delay={idx * 0.05}
                         hasActiveSession={
                           !!activeSessions[slot._id] || slot.hasOpenSession
                         }
                         activeSessionId={
                           activeSessions[slot._id]?._id ||
                           slot.openSessionId ||
                           null
                         }
                         onMarkAttendance={(sessionId) =>
                           navigate(`/attendance/session/${sessionId}`)
                         }
                         hasAttendanceSession={
                           !!attendanceSessions[slot._id] ||
                           slot.hasClosedSession
                         }
                         sessionTimer={sessionTimers[slot._id]}
                         styles={styles}
                         attendanceMessage={slot.message}
                          isHod={isHod}
                          teacherId={teacherId}
                        />
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>
          {/* Info Banner */}
          <motion.div
            variants={fadeInVariants}
            custom={1}
            initial="hidden"
            animate="visible"
            className="info-banner"
          >
            <FaLightbulb className="info-banner-icon" />
            <div className="info-banner-content">
              <strong>Attendance Policy:</strong> You can only start attendance
              for currently active classes (between start and end time). The
              button will automatically enable at start time and disable after
              end time. Once started, attendance cannot be created again.
            </div>
          </motion.div>

          {/* Confirm Modal */}
          <ConfirmModal
            isOpen={confirmModal.isOpen}
            onClose={() =>
              setConfirmModal({ isOpen: false, slot: null, timeSlot: null })
            }
            onConfirm={createAttendanceSession}
            title="Start Attendance"
            message={
              confirmModal.slot ? (
                <>
                  Start attendance for{" "}
                  <strong>{confirmModal.slot.subject_id?.name}</strong>?
                  <br />
                  <br />
                  <strong>Time:</strong> {confirmModal.timeSlot}
                  <br />
                  <strong>Room:</strong> {confirmModal.slot.room || "N/A"}
                  <br />
                  <br />
                  This will create a new attendance session for today's lecture.
                </>
              ) : (
                ""
              )
            }
            type="info"
            confirmText="Start Attendance"
            cancelText="Cancel"
            isLoading={creating === confirmModal.slot?._id}
          />
        </div>
      </motion.div>
    </AnimatePresence>
  );
}

/* ================= HELPER FUNCTIONS ================= */
function isCurrentTimeSlot(timeSlot) {
  const [startTime, endTime] = timeSlot.split(" - ");
  const [startHour, startMin] = startTime.split(":").map(Number);
  const [endHour, endMin] = endTime.split(":").map(Number);
  const now = new Date();
  const currentHour = now.getHours();
  const currentMinute = now.getMinutes();
  const startMinutes = startHour * 60 + startMin;
  const endMinutes = endHour * 60 + endMin;
  const currentMinutes = currentHour * 60 + currentMinute;
  return currentMinutes >= startMinutes && currentMinutes < endMinutes;
}

/* ================= STAT ITEM ================= */
function StatItem({ icon, label, value, color, styles }) {
  return (
    <div className="stat-item" style={{ "--stat-accent": color }}>
      <div
        className="stat-icon"
        style={{
          backgroundColor: `${color}15`,
          color: color,
          fontSize: "1.1rem",
        }}
      >
        {icon}
      </div>
      <div className="stat-info">
        <div
          className="stat-label"
          style={{ fontSize: styles.statsLabel.fontSize }}
        >
          {label}
        </div>
        <div
          className="stat-value"
          style={{ fontSize: styles.statsValue.fontSize }}
        >
          {value}
        </div>
      </div>
    </div>
  );
}

/* ================= SCHEDULE ROW ================= */
function ScheduleRow({
  time,
  slot,
  isCurrent,
  onStartAttendance,
  creating,
  delay = 0,
  hasActiveSession,
  activeSessionId,
  onMarkAttendance,
  hasAttendanceSession,
  sessionTimer,
  styles,
  attendanceMessage,
  isHod = false,
  teacherId,
}) {
  const slotType =
    BRAND_COLORS.slotTypes[slot.slotType] || BRAND_COLORS.slotTypes.LECTURE;
  const isPublished = slot.timetable_id?.status === "PUBLISHED";
  const isMobile =
    typeof window !== "undefined" ? window.innerWidth < 768 : false;

  // Determine slot status
  const [startTime, endTime] = time.split(" - ");
  const [startHour, startMin] = startTime.split(":").map(Number);
  const [endHour, endMin] = endTime.split(":").map(Number);
  const now = new Date();
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const startMinutes = startHour * 60 + startMin;
  const endMinutes = endHour * 60 + endMin;

  // ✅ Check backend status first (highest priority)
  const hasClosedSession = slot.hasClosedSession || hasAttendanceSession;
  const hasOpenSession = slot.hasOpenSession || hasActiveSession;

  let slotStatus = "upcoming";
  if (currentMinutes >= endMinutes) {
    slotStatus = "past";
  } else if (currentMinutes >= startMinutes && currentMinutes < endMinutes) {
    slotStatus = "active";
  }

  // ✅ Check if slot has an exception that blocks attendance
  const exception = slot.exception;
  const isCancelled =
    slot.status === "CANCELLED" || exception?.type === "CANCELLED";
  const isHoliday = slot.status === "HOLIDAY" || exception?.type === "HOLIDAY";
  const isRescheduled =
    slot.status === "RESCHEDULED" || exception?.type === "RESCHEDULED";
  const isExceptionBlocked = isCancelled || isHoliday || isRescheduled;

  // ✅ Button is enabled ONLY if ALL conditions are met:
  // 1. Timetable is published
  // 2. Currently within class time (not before, not after)
  // 3. No existing open session
  // 4. No existing closed session
  // 5. Slot is not cancelled, holiday, or rescheduled
  // 6. HOD can only start attendance for subjects assigned to them
  const isOwnSlot = !isHod || (teacherId && slot.teacher_id?._id === teacherId);
  const canStartAttendance =
    isPublished &&
    !isExceptionBlocked &&
    slotStatus === "active" && // ✅ STRICT: Must be within time window
    !hasOpenSession &&
    !hasClosedSession &&
    isOwnSlot;

  // Determine button state (priority order)
  let buttonState = "start";
  if (creating === slot._id) {
    buttonState = "creating";
  } else if (isCancelled) {
    buttonState = "cancelled";
  } else if (isHoliday) {
    buttonState = "holiday";
  } else if (isRescheduled) {
    buttonState = "rescheduled";
  } else if (hasOpenSession) {
    buttonState = "active"; // ✅ Backend says session is open
  } else if (hasClosedSession) {
    buttonState = "ended"; // ✅ Backend says session is closed
  } else if (slotStatus === "past") {
    buttonState = "ended"; // ✅ Time-based: class ended
  } else if (!isPublished) {
    buttonState = "unpublished";
  } else if (slotStatus === "upcoming") {
    buttonState = "upcoming";
  }
  return (
    <motion.div
      initial={{ opacity: 0, x: -20 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: delay, duration: 0.5 }}
      whileHover={{
        y: isMobile ? 0 : -3,
        boxShadow: isMobile
          ? "0 2px 8px rgba(0, 0, 0, 0.06)"
          : "0 8px 20px rgba(0, 0, 0, 0.1)",
      }}
      className="schedule-row"
      style={{
        borderColor: slotType.border,
        flexDirection: isMobile ? "column" : "row",
        gap: isMobile ? "1rem" : "1.5rem",
        padding: isMobile ? "1rem" : "1.25rem",
        boxShadow:
          isCurrent && !hasActiveSession
            ? `0 0 0 3px ${BRAND_COLORS.primary.main}20`
            : "0 2px 8px rgba(0, 0, 0, 0.06)",
        opacity: slotStatus === "past" ? 0.7 : 1,
      }}
    >
      {isCurrent && !hasActiveSession && <div className="active-indicator" />}
      {/* Time Column */}
      <div
        className="time-column"
        style={{
          minWidth: isMobile ? "100%" : styles.timeColumn.minWidth,
          fontSize: styles.timeColumn.fontSize,
          borderRight: isMobile ? "none" : `1px solid ${slotType.border}`,
          borderBottom: isMobile ? `1px solid ${slotType.border}` : "none",
          backgroundColor: `${slotType.bg}30`,
          marginBottom: isMobile ? "0.5rem" : "0",
        }}
      >
        <div className="time-start">
          {formatTime12Hour(time.split(" - ")[0])}
        </div>
        <div className="time-end">
          to {formatTime12Hour(time.split(" - ")[1])}
        </div>
        {isCurrent && !hasActiveSession && (
          <motion.div
            variants={floatVariants}
            initial="initial"
            animate="float"
            className="status-badge status-active"
          >
            <FaClock size={12} />
            Currently Active
          </motion.div>
        )}
        {slotStatus === "past" && (
          <div className="status-badge status-completed">
            <FaClock size={12} />
            Completed
          </div>
        )}
        {hasActiveSession && sessionTimer && sessionTimer.isActive && (
          <div className="status-badge status-session-active">
            <FaCheckCircle size={12} />
            {sessionTimer.minutes}m {sessionTimer.seconds}s remaining
          </div>
        )}
        {hasActiveSession && (!sessionTimer || !sessionTimer.isActive) && (
          <div className="status-badge status-session-active">
            <FaCheckCircle size={12} />
            Attendance Active
          </div>
        )}
      </div>
      {/* Content Column */}
      <div className="content-column">
        <div className="content-top">
          <div className="subject-info">
            <div className="subject-name">
              {slot.subject_id?.name}
            </div>
            <div className="subject-meta">
              {slot.timetable_id?.course_id?.name && (
                <span className="badge-academic">
                  {slot.timetable_id.course_id.name}
                </span>
              )}
              {slot.timetable_id?.semester && (
                <span className="badge-academic">
                  Sem {slot.timetable_id.semester}
                </span>
              )}
              {slot.timetable_id?.academicYear && (
                <span className="badge-academic">
                  {slot.timetable_id.academicYear}
                </span>
              )}
              <span
                className="badge-type"
                style={{
                  backgroundColor: slotType.bg,
                  color: slotType.text,
                  borderColor: slotType.border,
                }}
              >
                <FaLayerGroup size={12} />
                {slot.slotType}
              </span>
              {slot.room && (
                <span className="badge-room">
                  <FaDoorOpen size={12} />
                  Room {slot.room}
                </span>
              )}
              <span
                className={`badge-status ${isPublished ? "published" : "draft"}`}
              >
                {isPublished ? (
                  <>
                    <FaCheckCircle size={12} />
                    Published
                  </>
                ) : (
                  <>
                    <FaExclamationTriangle size={12} />
                    Draft
                  </>
                )}
              </span>
              </div>
            </div>
            <div className="timetable-info">
              <div className="timetable-name">{slot.timetable_id?.name}</div>
              <div className="timetable-meta">
                {slot.timetable_id?.course_id?.name && (
                  <span>{slot.timetable_id.course_id.name}</span>
                )}
              </div>
            </div>
          </div>
          <div className="content-bottom">
            {isHod && (
              <div className="teacher-info">
                <FaChalkboardTeacher
                  size={isMobile ? 14 : 16}
                  className="teacher-icon"
                />
                <span>Faculty: {slot.teacher_id?.name || "N/A"}</span>
              </div>
            )}
            {buttonState === "creating" ? (
              <motion.button
                disabled
                className="btn-action btn-creating"
              style={{
                background: "linear-gradient(135deg, #28a745, #1e7e34)",
                color: "white",
                cursor: "not-allowed",
                opacity: 0.8,
              }}
            >
              <motion.div variants={spinVariants} animate="animate">
                <FaSyncAlt />
              </motion.div>
              Starting Session...
            </motion.button>
          ) : buttonState === "active" ? (
            <motion.button
              type="button"
              whileHover={
                activeSessionId
                  ? {
                      y: -1,
                      boxShadow: "0 6px 14px rgba(22, 163, 74, 0.28)",
                    }
                  : undefined
              }
              whileTap={activeSessionId ? { scale: 0.98 } : undefined}
              onClick={() => {
                if (activeSessionId && onMarkAttendance) {
                  onMarkAttendance(activeSessionId);
                }
              }}
              disabled={!activeSessionId}
              className="btn-action btn-active"
              style={{
                cursor: activeSessionId ? "pointer" : "default",
              }}
            >
              <FaCheckCircle size={isMobile ? 18 : 20} />
              <span>
                {activeSessionId
                  ? "Attendance Active — Mark Attendance"
                  : "Attendance Active"}
              </span>
            </motion.button>
          ) : buttonState === "ended" ? (
            <div className="info-message info-error info-closed-panel">
              <FaLock size={16} />
              <span>
                {hasClosedSession && slotStatus !== "past"
                  ? "Attendance has been completed and session is closed."
                  : `This class ended at ${formatTime12Hour(endTime)}. Attendance session is closed.`}
              </span>
            </div>
          ) : buttonState === "cancelled" ? (
            <div
              className="btn-action btn-cancelled"
              style={{
                cursor: "not-allowed",
                opacity: 0.7,
                background: "linear-gradient(135deg, #dc3545, #c82333)",
                color: "white",
              }}
            >
              <FaTimesCircle size={16} />
              <span>
                Class Cancelled
                {exception?.reason && ` — ${exception.reason}`}
              </span>
            </div>
          ) : buttonState === "holiday" ? (
            <div
              className="btn-action btn-holiday"
              style={{
                cursor: "not-allowed",
                opacity: 0.7,
                background: "linear-gradient(135deg, #ffc107, #e0a800)",
                color: "#212529",
              }}
            >
              <FaCalendarAlt size={16} />
              <span>
                Holiday
                {exception?.reason && ` — ${exception.reason}`}
              </span>
            </div>
          ) : buttonState === "rescheduled" ? (
            <div
              className="btn-action btn-rescheduled"
              style={{
                cursor: "not-allowed",
                opacity: 0.7,
                background: "linear-gradient(135deg, #17a2b8, #138496)",
                color: "white",
              }}
            >
              <FaCalendarAlt size={16} />
              <span>
                Rescheduled
                {exception?.rescheduledTo &&
                  ` → ${new Date(exception.rescheduledTo).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`}
              </span>
            </div>
          ) : buttonState === "unpublished" ? (
            <div
              className="btn-action btn-unpublished"
              style={{
                cursor: "not-allowed",
                opacity: 0.6,
              }}
            >
              <FaExclamationTriangle size={16} />
              <span>Timetable Not Published</span>
            </div>
          ) : buttonState === "upcoming" ? (
            <div
              className="btn-action btn-upcoming"
              style={{
                cursor: "not-allowed",
                opacity: 0.6,
              }}
            >
              <FaHourglassStart size={16} />
              <span>Starts at {startTime}</span>
            </div>
          ) : canStartAttendance ? (
            <motion.button
              whileHover={{
                y: -1,
                boxShadow: "0 6px 14px rgba(22, 163, 74, 0.28)",
              }}
              whileTap={{ scale: 0.98 }}
              onClick={() => onStartAttendance(slot, time)}
              className="btn-action btn-start"
            >
              <FaPlay />
              <span>Start Attendance</span>
            </motion.button>
          ) : (
            <button
              disabled
              className="btn-action btn-start"
              style={{
                background: "#e9ecef",
                color: "#6c757d",
                cursor: "not-allowed",
                opacity: 0.6,
                boxShadow: "none",
              }}
            >
              <FaPlay />
              <span>Not Available</span>
            </button>
          )}
          {/* Info Messages */}
          {buttonState === "start" && attendanceMessage && (
            <div
              className={`info-message info-${
                attendanceMessage.includes("already")
                  ? "warning"
                  : attendanceMessage.includes("ended") ||
                      attendanceMessage.includes("closed")
                    ? "error"
                    : "info"
              }`}
            >
              <FaInfoCircle size={16} />
              <span>{attendanceMessage}</span>
            </div>
          )}
          {buttonState === "active" && (
            <div className="info-message info-success">
              <FaCheckCircle size={16} />
              <span>
                Attendance is active. Click the button above to mark student
                attendance.
              </span>
            </div>
          )}
          {buttonState === "upcoming" && (
            <div className="info-message info-info">
              <FaInfoCircle size={16} />
              <span>
                Attendance will be available from {startTime} to {endTime}
              </span>
            </div>
          )}
          {buttonState === "unpublished" && (
            <div className="info-message info-warning">
              <FaExclamationTriangle size={16} />
              <span>
                Please ask HOD to publish the timetable to enable attendance.
              </span>
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}

/* ================= EMPTY STATE ================= */
function EmptyState({ icon, title, message }) {
  const isMobile =
    typeof window !== "undefined" ? window.innerWidth < 768 : false;
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      className="empty-state"
    >
      <div
        className="empty-icon"
        style={{ fontSize: isMobile ? "3.5rem" : "5rem" }}
      >
        {icon}
      </div>
      <h3 className="empty-title">{title}</h3>
      <p className="empty-message">{message}</p>
    </motion.div>
  );
}
