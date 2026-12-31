import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import api from "../../../api/axios";
import Loading from "../../../components/Loading";
import Breadcrumb from "../../../components/Breadcrumb";
import ApiError from "../../../components/ApiError";
import { toast } from "react-toastify";
import { logger } from "../../../utils/logger";
import { formatConfiguredSubjectType } from "../../../utils/examTimetable.util";
import ExamSubjectTypeConfig, {
  getEditableExamTypeOptions,
  createInitialSubjectConfig,
  validateSubjectConfigs,
  buildSubjectPayloadEntry,
} from "../../../components/ExamSubjectTypeConfig";
import { getEligibleBacklogSubjects } from "../../../api/exam";
import {
  createExamSchedule,
  getExamSchedule,
  updateExamSchedule,
} from "../../../api/examSchedule";
import ExamTimetableTable from "../../../components/ExamTimetableTable";
import {
  findOverlappingSchedules,
  conflictingSubjectKeys,
  clearRowAndOverlapErrors,
  dateKey,
  toMinutes,
} from "../../../utils/examScheduleOverlap";
import "./CreateExam.css";

import {
  FaBookOpen,
  FaSave,
  FaArrowLeft,
  FaLayerGroup,
  FaSpinner,
  FaCheckCircle,
  FaExclamationTriangle,
  FaGraduationCap,
  FaChalkboardTeacher,
  FaUsers,
  FaClock,
  FaCalendarAlt,
  FaBook,
  FaTrash,
  FaUniversity,
  FaInfoCircle,
  FaLock,
} from "react-icons/fa";
import { motion } from "framer-motion";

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

/* =========================================================
   Internal CSS — identical navy/cyan token set and class
   names as CreateExam's .exam-form, so Create and Edit
   look and feel exactly the same. Scoped under .exam-form
   so it never leaks into other pages.
   ========================================================= */
const formStyles = `
.exam-form {
  --edx-bg: #f4f7fa;
  --edx-navy-950: #06192c;
  --edx-navy-900: #0c2b47;
  --edx-navy-800: #123a5e;
  --edx-navy-700: #1a4a73;
  --edx-cyan-600: #0e93ab;
  --edx-cyan-500: #17aecb;
  --edx-cyan-50: #e7f7fa;
  --edx-amber-600: #b6790d;
  --edx-amber-500: #e8a531;
  --edx-amber-50: #fdf1de;
  --edx-green-600: #1f8a5f;
  --edx-green-500: #2aa876;
  --edx-green-50: #e5f6ee;
  --edx-red-500: #e5484d;
  --edx-red-50: #fdecec;
  --edx-slate-900: #1d2733;
  --edx-slate-600: #55677c;
  --edx-slate-400: #8695a7;
  --edx-slate-200: #dfe6ec;
  --edx-slate-100: #eef2f6;

  background: var(--edx-bg);
  min-height: 100%;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  color: var(--edx-slate-900);
}

/* ---------- Breadcrumb spacing ---------- */
.exam-form nav.erp-breadcrumb { margin-bottom: 1.1rem; }

/* ---------- Card shell ---------- */
.exam-form .exam-card {
  background: #fff;
  border-radius: 16px;
  border: 1px solid var(--edx-slate-100);
  box-shadow: 0 4px 18px rgba(12, 43, 71, 0.08);
  overflow: hidden;
}
.exam-form .exam-card-header {
  background: #0e3746;
  padding: 1.25rem 1.5rem;
  display: flex;
  align-items: center;
  gap: 0.85rem;
}
.exam-form .exam-card-header-icon {
  width: 42px;
  height: 42px;
  border-radius: 11px;
  background: rgba(255, 255, 255, 0.12);
  color: var(--edx-cyan-500);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.05rem;
  flex-shrink: 0;
}
.exam-form .exam-card-title {
  color: #fff;
  font-size: 1.2rem;
  font-weight: 700;
  margin: 0;
}
.exam-form .exam-card-body {
  padding: 1.75rem;
}

/* ---------- Fields ---------- */
.exam-form .field-group { margin-bottom: 1.35rem; }
.exam-form .field-label {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  font-weight: 600;
  font-size: 0.88rem;
  color: var(--edx-navy-900);
  margin-bottom: 0.45rem;
}
.exam-form .field-label-icon { color: var(--edx-cyan-600); font-size: 0.85rem; }
.exam-form .required-asterisk { color: var(--edx-red-500); font-weight: 700; }

.exam-form .field-input {
  width: 100%;
  border: 1px solid var(--edx-slate-200);
  border-radius: 10px;
  padding: 0.62rem 0.9rem;
  font-size: 0.92rem;
  color: var(--edx-slate-900);
  background: #fff;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.exam-form .field-input:focus {
  outline: none;
  border-color: var(--edx-cyan-500);
  box-shadow: 0 0 0 3px var(--edx-cyan-50);
}
.exam-form .field-input:disabled {
  background: var(--edx-slate-100);
  color: var(--edx-slate-400);
  cursor: not-allowed;
}
.exam-form .field-input.is-invalid {
  border-color: var(--edx-red-500);
}
.exam-form .field-input.is-invalid:focus {
  box-shadow: 0 0 0 3px var(--edx-red-50);
}
.exam-form select.field-input {
  appearance: none;
  background-image: none;
  cursor: pointer;
}
.exam-form .field-feedback {
  color: var(--edx-red-500);
  font-size: 0.8rem;
  margin-top: 0.35rem;
}

/* ---------- Alerts ---------- */
.exam-form .alert-edx {
  display: flex;
  align-items: flex-start;
  gap: 0.6rem;
  border-radius: 10px;
  padding: 0.85rem 1rem;
  font-size: 0.88rem;
  border: 1px solid transparent;
}
.exam-form .alert-edx-info { background: var(--edx-cyan-50); color: var(--edx-cyan-600); border-color: rgba(23, 174, 203, 0.25); }
.exam-form .alert-edx-warning { background: var(--edx-amber-50); color: var(--edx-amber-600); border-color: rgba(232, 165, 49, 0.3); }
.exam-form .alert-edx-danger { background: var(--edx-red-50); color: var(--edx-red-500); border-color: rgba(229, 72, 77, 0.25); }
.exam-form .alert-edx-success { background: var(--edx-green-50); color: var(--edx-green-600); border-color: rgba(42, 168, 118, 0.3); }
.exam-form .alert-edx svg { margin-top: 0.15rem; flex-shrink: 0; }

/* ---------- Subject list ---------- */
.exam-form .subject-list {
  max-height: 320px;
  overflow-y: auto;
  border: 1px solid var(--edx-slate-200);
  border-radius: 12px;
  padding: 0.6rem;
  background: var(--edx-bg);
}
.exam-form .subject-item {
  display: flex;
  align-items: flex-start;
  gap: 0.7rem;
  padding: 0.7rem 0.85rem;
  border-radius: 10px;
  border: 1px solid var(--edx-slate-200);
  background: #fff;
  margin-bottom: 0.5rem;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease, box-shadow 0.15s ease;
}
.exam-form .subject-item:last-child { margin-bottom: 0; }
.exam-form .subject-item:hover { border-color: var(--edx-cyan-500); }
.exam-form .subject-item.selected {
  border-color: var(--edx-cyan-500);
  background: var(--edx-cyan-50);
  box-shadow: 0 0 0 1px var(--edx-cyan-500);
}
.exam-form .subject-item input[type="checkbox"] {
  width: 17px;
  height: 17px;
  margin-top: 0.15rem;
  accent-color: var(--edx-navy-800);
  cursor: pointer;
  flex-shrink: 0;
}
.exam-form .subject-item-icon {
  width: 30px;
  height: 30px;
  border-radius: 8px;
  background: var(--edx-cyan-50);
  color: var(--edx-navy-800);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0.8rem;
  flex-shrink: 0;
}
.exam-form .subject-main { flex: 1; min-width: 0; }
.exam-form .subject-top-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.6rem;
  flex-wrap: wrap;
}
.exam-form .subject-name { font-weight: 600; color: var(--edx-slate-900); font-size: 0.92rem; }
.exam-form .subject-credits {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  color: var(--edx-slate-600);
  font-size: 0.78rem;
  white-space: nowrap;
}
.exam-form .subject-teacher {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  color: var(--edx-slate-600);
  font-size: 0.78rem;
  margin-top: 0.3rem;
}
.exam-form .pill {
  display: inline-flex;
  align-items: center;
  padding: 0.18rem 0.55rem;
  border-radius: 999px;
  font-size: 0.72rem;
  font-weight: 600;
  margin-left: 0.4rem;
}
.exam-form .pill-slate { background: var(--edx-slate-100); color: var(--edx-slate-600); }
.exam-form .pill-cyan { background: var(--edx-cyan-50); color: var(--edx-cyan-600); }

/* ---------- Buttons ---------- */
.exam-form .btn-edx-primary {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  background: linear-gradient(135deg, var(--edx-navy-900), var(--edx-navy-700));
  color: #fff;
  border: none;
  border-radius: 10px;
  padding: 0.65rem 1.4rem;
  font-weight: 600;
  font-size: 0.92rem;
  cursor: pointer;
  transition: transform 0.15s ease, box-shadow 0.15s ease, background 0.15s ease, opacity 0.15s ease;
  box-shadow: 0 2px 6px rgba(12, 43, 71, 0.18);
}
.exam-form .btn-edx-primary:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: 0 8px 18px rgba(23, 174, 203, 0.28);
  background: linear-gradient(135deg, var(--edx-navy-800), var(--edx-cyan-600));
}
.exam-form .btn-edx-primary:disabled { opacity: 0.7; cursor: not-allowed; transform: none; }
.exam-form .btn-edx-primary:focus-visible { outline: 3px solid var(--edx-cyan-50); outline-offset: 2px; }

.exam-form .btn-edx-outline {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  background: #fff;
  color: var(--edx-navy-800);
  border: 1px solid var(--edx-slate-200);
  border-radius: 10px;
  padding: 0.65rem 1.4rem;
  font-weight: 600;
  font-size: 0.92rem;
  cursor: pointer;
  transition: all 0.15s ease;
}
.exam-form .btn-edx-outline:hover:not(:disabled) {
  border-color: var(--edx-navy-700);
  background: var(--edx-slate-100);
}
.exam-form .btn-edx-outline:disabled { opacity: 0.6; cursor: not-allowed; }

.exam-form .form-actions {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
  margin-top: 0.5rem;
  flex-wrap: wrap;
}

.exam-form .spin { animation: exam-form-spin 0.8s linear infinite; }
@keyframes exam-form-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }

.exam-form .success-screen {
  max-width: 520px;
  margin: 3rem auto;
  text-align: center;
}
.exam-form .success-icon {
  width: 64px;
  height: 64px;
  border-radius: 50%;
  background: var(--edx-green-50);
  color: var(--edx-green-600);
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0 auto 1rem;
  font-size: 1.6rem;
}

.exam-form .fallback-wrap { max-width: 560px; margin: 2rem auto; }

@media (max-width: 576px) {
  .exam-form .exam-card-body { padding: 1.25rem; }
  .exam-form .form-actions { flex-direction: column-reverse; }
  .exam-form .form-actions .btn-edx-primary,
  .exam-form .form-actions .btn-edx-outline { width: 100%; justify-content: center; }
}

@media (prefers-reduced-motion: reduce) {
  .exam-form * { animation: none !important; transition: none !important; }
}
`;

const computeRowStatus = (entry) => {
  if (!entry) return;
  const hasDate = Boolean(entry.examDate);
  const hasStart = Boolean(entry.startTime);
  const hasEnd = Boolean(entry.endTime);

  if (!hasDate) return "MISSING_DATE";
  if (!hasStart || !hasEnd) return "MISSING_TIME";

  const startMin = toMinutes(entry.startTime);
  const endMin = toMinutes(entry.endTime);
  if (startMin === null || endMin === null) return "MISSING_TIME";
  if (startMin >= endMin) return "INVALID_RANGE";

  return "SCHEDULED";
};

const validateRowsForSave = (rows) => {
  const errors = [];
  const rowErrors = new Map();

  rows.forEach((row) => {
    const hasStart = Boolean(row.startTime);
    const hasEnd = Boolean(row.endTime);

    if ((hasStart && !hasEnd) || (!hasStart && hasEnd)) {
      rowErrors.set(String(row.subject), {
        startTime: hasStart && !hasEnd ? "End time is required." : undefined,
        endTime: hasEnd && !hasStart ? "Start time is required." : undefined,
        message: "Start and end time are both required.",
      });
      return;
    }

    if (hasStart && hasEnd) {
      const startMin = toMinutes(row.startTime);
      const endMin = toMinutes(row.endTime);
      if (startMin !== null && endMin !== null && startMin >= endMin) {
        rowErrors.set(String(row.subject), {
          startTime: "Start time must be earlier than end time.",
          endTime: "End time must be later than start time.",
          message: "Start time must be earlier than end time.",
        });
      }
    }
  });

  const conflicts = findOverlappingSchedules(rows);
  if (conflicts.length > 0) {
    const conflictKeys = conflictingSubjectKeys(rows);
    for (const key of conflictKeys) {
      rowErrors.set(key, {
        startTime: "Time slot overlaps with another exam on the same date.",
        endTime: "Time slot overlaps with another exam on the same date.",
        message: "Time slot overlaps with another exam on the same date.",
        isOverlap: true,
      });
    }
    const first = conflicts[0];
    const aName = first.a.subjectName || String(first.a.subject);
    const bName = first.b.subjectName || String(first.b.subject);
    errors.push({
      title: "Overlapping exam times",
      message: `"${aName}" and "${bName}" overlap on the same date.`,
      rowErrors,
    });
  }

  if (rowErrors.size > 0 && errors.length === 0) {
    const list = Array.from(rowErrors.values());
    const first = list[0];
    errors.push({
      title:
        list.length === 1
          ? "One row has an issue"
          : `${list.length} rows have issues`,
      message: first?.message || "Please fix the highlighted time fields.",
      rowErrors,
    });
  }

  return errors;
};

const buildSchedulePayload = (examId, rows) => ({
  exam_id: examId,
  subjects: rows.map((row) => ({
    subject: row.subject,
    category: row.category || undefined,
    originalSemester:
      row.originalSemester !== undefined ? row.originalSemester : undefined,
    examDate: row.examDate || undefined,
    startTime: row.startTime || undefined,
    endTime: row.endTime || undefined,
    session: row.session || undefined,
    room: row.room || undefined,
  })),
});

export default function EditExam() {
  const { id } = useParams();
  const navigate = useNavigate();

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

  const [departments, setDepartments] = useState([]);
  const [courses, setCourses] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [backlogSubjects, setBacklogSubjects] = useState([]);
  const [scheduleRows, setScheduleRows] = useState([]);
  const [scheduleExists, setScheduleExists] = useState(false);
  const [scheduleStatus, setScheduleStatus] = useState("NONE");
  const [rowValidationErrors, setRowValidationErrors] = useState(new Map());
  const [loadingDepartments, setLoadingDepartments] = useState(true);
  const [loadingCourses, setLoadingCourses] = useState(false);
  const [loadingSubjects, setLoadingSubjects] = useState(false);
  const [loadingBacklogs, setLoadingBacklogs] = useState(false);
  const [loadingExam, setLoadingExam] = useState(true);
  const [exam, setExam] = useState(null);

  const [formData, setFormData] = useState({
    department_id: "",
    name: "",
    exam_type: "REGULAR",
    course_id: "",
    semester: "",
    academicYear: "",
    subjects: [],
  });
  const [subjectConfigs, setSubjectConfigs] = useState({});
  const [subjectConfigErrors, setSubjectConfigErrors] = useState({});

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [validationErrors, setValidationErrors] = useState({});

  /* ================= LOAD EXAM ================= */
  useEffect(() => {
    const fetchExam = async () => {
      try {
        const res = await api.get(`/exam/${id}`);
        const examData = res.data?.exam || res.data;
        setExam(examData);
        const courseDeptId =
          examData.course_id?.department_id
            ? String(
                examData.course_id.department_id._id ||
                  examData.course_id.department_id,
              )
            : "";
        setFormData({
          department_id: courseDeptId,
          name: examData.name || "",
          exam_type: examData.exam_type || "REGULAR",
          course_id: examData.course_id?._id || examData.course_id || "",
          semester: examData.semester || "",
          academicYear: examData.academicYear || "",
          subjects: examData.subjects?.map((s) => s.subject?._id || s.subject) || [],
        });

        const initialConfigs = {};
        for (const es of examData.subjects || []) {
          const subObj = es.subject && typeof es.subject === "object" ? es.subject : {};
          const subId = String(es.subject?._id || es.subject);
          initialConfigs[subId] = createInitialSubjectConfig({
            subjectType: es.subjectType || subObj.subjectType || "",
            internalMaxMarks: es.internalMaxMarks ?? subObj.internalMaxMarks,
            externalMaxMarks: es.externalMaxMarks ?? subObj.externalMaxMarks,
            internalPassMarks: es.internalPassMarks ?? subObj.internalPassMarks,
            externalPassMarks: es.externalPassMarks ?? subObj.externalPassMarks,
            passMarks: es.passMarks ?? subObj.passMarks,
            markComponents:
              Array.isArray(es.markComponents) && es.markComponents.length > 0
                ? es.markComponents
                : subObj.markComponents,
          });
        }
        setSubjectConfigs(initialConfigs);
        try {
          const schedRes = await getExamSchedule(examData._id || id);
          const schedData =
            schedRes?.schedule ||
            schedRes?.data?.schedule ||
            schedRes?.data ||
            schedRes;
          const rows = Array.isArray(schedData?.subjects)
            ? schedData.subjects
            : [];
          const examSubjectMeta = new Map(
            (examData.subjects || []).map((es) => [
              String(es.subject?._id || es.subject),
              es,
            ]),
          );
          setScheduleExists(Boolean(schedData && schedData._id));
          setScheduleStatus(schedData?.status || "DRAFT");
          setScheduleRows(
            rows.map((r) => {
              const subId = r.subject?._id || r.subject;
              const esMeta = examSubjectMeta.get(String(subId));
              return {
                subject: subId,
                subjectName:
                  r.subjectName ||
                  r.subject?.name ||
                  esMeta?.subject?.name ||
                  "Subject",
                subjectCode:
                  r.subjectCode ||
                  r.subject?.code ||
                  esMeta?.subject?.code ||
                  "",
                subjectType:
                  r.subjectType ||
                  r.subject?.subjectType ||
                  esMeta?.subjectType ||
                  esMeta?.subject?.subjectType ||
                  "",
                category: r.category || esMeta?.category || "REGULAR",
                originalSemester:
                  r.originalSemester !== undefined
                    ? r.originalSemester
                    : esMeta?.originalSemester,
                examDate: dateKey(r.examDate) || "",
                startTime: r.startTime || "",
                endTime: r.endTime || "",
                session: r.session || "",
                room: r.room || "",
              };
            }),
          );
        } catch (schedErr) {
          setScheduleExists(false);
          setScheduleStatus("NONE");
          setScheduleRows([]);
          const status = schedErr?.response?.status;
          const code = schedErr?.response?.data?.code;
          if (status !== 404 && code !== "SCHEDULE_NOT_FOUND") {
            logger.error("Error fetching exam schedule in EditExam:", status, code);
          }
        }
      } catch (err) {
        const statusCode = err.response?.status;
        const errorCode = err.response?.data?.code;
        const backendMessage = err.response?.data?.message;
        setError({ message: backendMessage || "Failed to load exam details.", statusCode, errorCode });
      } finally {
        setLoadingExam(false);
      }
    };

    if (id) fetchExam();
  }, [id]);

  /* ================= LOAD DEPARTMENTS ================= */
  useEffect(() => {
    const fetchDepartments = async () => {
      try {
        const res = await api.get("/departments");
        const depts = Array.isArray(res.data)
          ? res.data
          : Array.isArray(res.data?.data)
          ? res.data.data
          : Array.isArray(res.data?.departments)
          ? res.data.departments
          : [];
        setDepartments(depts);
      } catch {
        setDepartments([]);
      } finally {
        setLoadingDepartments(false);
      }
    };

    fetchDepartments();
  }, []);

  /* ================= LOAD COURSES BY DEPARTMENT ================= */
  useEffect(() => {
    if (!formData.department_id) {
      setCourses([]);
      return;
    }

    const fetchCourses = async () => {
      setLoadingCourses(true);
      try {
        const res = await api.get(
          `/courses?departmentId=${formData.department_id}`,
        );
        const coursesData = Array.isArray(res.data)
          ? res.data
          : Array.isArray(res.data?.data)
          ? res.data.data
          : Array.isArray(res.data?.courses)
          ? res.data.courses
          : [];
        setCourses(coursesData);
      } catch {
        setCourses([]);
      } finally {
        setLoadingCourses(false);
      }
    };

    fetchCourses();
  }, [formData.department_id]);

  /* ================= LOAD SUBJECTS WHEN COURSE/SEMESTER CHANGES ================= */
  useEffect(() => {
    const fetchSubjects = async () => {
      if (!formData.course_id || !formData.semester) {
        setSubjects([]);
        setBacklogSubjects([]);
        return;
      }

      setLoadingSubjects(true);
      try {
        const res = await api.get(`/subjects/course/${formData.course_id}?semester=${formData.semester}`);
        const subjectsData = Array.isArray(res.data) ? res.data :
                             Array.isArray(res.data.data) ? res.data.data : [];
        setSubjects(subjectsData);
      } catch {
        setSubjects([]);
      } finally {
        setLoadingSubjects(false);
      }

      if (Number(formData.semester) > 1) {
        setLoadingBacklogs(true);
        try {
          const res = await getEligibleBacklogSubjects(formData.course_id, formData.semester);
          let backlogData = res?.data || res || [];
          if (!Array.isArray(backlogData)) backlogData = [];

          // If the existing exam being edited already has backlog subjects, ensure they are present in the list
          if (exam?.subjects) {
            for (const es of exam.subjects) {
              const subObj = es.subject;
              if (es.category === "BACKLOG" && subObj) {
                const subId = String(subObj._id || subObj);
                const alreadyInList = backlogData.some((b) => String(b._id) === subId);
                if (!alreadyInList) {
                  backlogData.push({
                    _id: subId,
                    name: subObj.name || "Backlog Subject",
                    code: subObj.code || "",
                    semester: es.originalSemester || subObj.semester,
                    subjectType: es.subjectType || subObj.subjectType,
                    credits: subObj.credits || 0,
                    category: "BACKLOG",
                    originalSemester: es.originalSemester || subObj.semester,
                  });
                }
              }
            }
          }
          setBacklogSubjects(backlogData);
        } catch {
          setBacklogSubjects([]);
        } finally {
          setLoadingBacklogs(false);
        }
      } else {
        setBacklogSubjects([]);
      }
    };

    fetchSubjects();
  }, [formData.course_id, formData.semester, exam]);

  /* ================= HANDLERS ================= */
  const handleInputChange = (e) => {
    const { name, value } = e.target;
    const resetsSubjects = name === "department_id" || name === "course_id" || name === "semester";
    setFormData((prev) => ({
      ...prev,
      [name]: value,
      ...(name === "department_id" ? { course_id: "", semester: "", subjects: [] } : {}),
      ...(resetsSubjects && name !== "department_id" ? { subjects: [] } : {}),
    }));
    if (resetsSubjects) {
      setSubjects([]);
      setBacklogSubjects([]);
      setSubjectConfigs({});
      setSubjectConfigErrors({});
    }
    if (validationErrors[name]) {
      setValidationErrors((prev) => ({ ...prev, [name]: "" }));
    }
    if (resetsSubjects && validationErrors.subjects) {
      setValidationErrors((prev) => ({ ...prev, subjects: "" }));
    }
  };

  const isTypeConfigLocked = Boolean(
    exam?.isTypeConfigLocked || exam?.hasEnteredMarks || exam?.hasPublishedResults,
  );

  const handleSubjectTypeChange = (subjectId, nextType) => {
    if (isTypeConfigLocked) return;
    const key = String(subjectId);
    setSubjectConfigs((prev) => {
      const current = prev[key] || createInitialSubjectConfig();
      return {
        ...prev,
        [key]: {
          ...current,
          subjectType: nextType,
        },
      };
    });
    setSubjectConfigErrors((prev) => {
      if (!prev[key]) return prev;
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
  };

  const handleSubjectMarkChange = (subjectId, field, value) => {
    if (isTypeConfigLocked) return;
    const key = String(subjectId);
    setSubjectConfigs((prev) => {
      const current = prev[key] || createInitialSubjectConfig();
      return {
        ...prev,
        [key]: {
          ...current,
          [field]: value,
          marksEdited: true,
        },
      };
    });
    setSubjectConfigErrors((prev) => {
      if (!prev[key]?.[field]) return prev;
      return {
        ...prev,
        [key]: {
          ...prev[key],
          [field]: undefined,
        },
      };
    });
  };

  const isSchedulePublished = scheduleStatus === "PUBLISHED";

  const getSubjectRemovalLock = (subjectId) => {
    const subKey = String(subjectId);
    const serverLock = exam?.subjectRemovalLocks?.[subKey];
    if (serverLock?.locked) {
      return serverLock;
    }

    const originalSubjectIds = new Set(
      (exam?.subjects || []).map((es) => String(es.subject?._id || es.subject)),
    );
    if (!originalSubjectIds.has(subKey)) {
      return { locked: false, reason: null };
    }

    if (isSchedulePublished) {
      const schedRow = scheduleRows.find((r) => String(r.subject) === subKey);
      if (schedRow?.examDate && schedRow?.startTime && schedRow?.endTime) {
        const now = new Date();
        const startAt = new Date(`${schedRow.examDate}T${schedRow.startTime}:00+05:30`);
        const endAt = new Date(`${schedRow.examDate}T${schedRow.endTime}:00+05:30`);
        if (!Number.isNaN(startAt.getTime()) && !Number.isNaN(endAt.getTime())) {
          if (now >= startAt && now < endAt) {
            return {
              locked: true,
              reason: "Cannot remove: exam is currently ongoing for this subject",
              timingStatus: "ONGOING",
            };
          }
          if (now >= endAt) {
            return {
              locked: true,
              reason: "Cannot remove: exam has already ended for this subject",
              timingStatus: "ENDED",
            };
          }
        }
      }
      return {
        locked: true,
        reason: "Cannot remove: exam timetable is already published",
      };
    }

    return { locked: false, reason: null };
  };

  const hasAnyLockedSubject = formData.subjects.some(
    (subId) => getSubjectRemovalLock(subId).locked,
  );

  const handleRowChange = (subjectKey, field, value) => {
    if (!subjectKey || isSchedulePublished) return;
    setScheduleRows((prev) =>
      prev.map((row) =>
        String(row.subject) === String(subjectKey)
          ? { ...row, [field]: value }
          : row
      )
    );
    setRowValidationErrors((prev) => clearRowAndOverlapErrors(prev, subjectKey));
  };
  const toggleSubject = (subjectId) => {
    if (isSchedulePublished) {
      toast.warning("Exam Timetable is already published. Subjects cannot be added or removed.");
      return;
    }
    const exists = formData.subjects.includes(subjectId);
    if (exists) {
      const lock = getSubjectRemovalLock(subjectId);
      if (lock.locked) {
        toast.warning(lock.reason || "This subject cannot be removed from the exam.");
        return;
      }
    }
    setFormData((prev) => ({
      ...prev,
      subjects: exists
        ? prev.subjects.filter((id) => id !== subjectId)
        : [...prev.subjects, subjectId],
    }));
  };

  const validateForm = () => {
    const errors = {};

    if (!formData.name.trim()) {
      errors.name = "Exam name is required";
    }

    if (!formData.department_id) {
      errors.department_id = "Department is required";
    }

    if (!formData.course_id) {
      errors.course_id = "Course is required";
    }

    if (!formData.semester) {
      errors.semester = "Semester is required";
    }

    if (!formData.academicYear.trim()) {
      errors.academicYear = "Academic year is required";
    }

    if (formData.subjects.length === 0) {
      errors.subjects = "At least one subject must be selected";
    }

    const { isValid: subjectConfigsValid, errors: cfgErrors } =
      validateSubjectConfigs(formData.subjects, subjectConfigs);
    setSubjectConfigErrors(cfgErrors);

    setValidationErrors(errors);
    return Object.keys(errors).length === 0 && subjectConfigsValid;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!validateForm()) {
      toast.error("Please fix the validation errors");
      return;
    }

    if (!isSchedulePublished && scheduleRows.length > 0) {
      const rowErrors = validateRowsForSave(scheduleRows);
      if (rowErrors.length > 0) {
        const first = rowErrors[0];
        setRowValidationErrors(first.rowErrors);
        toast.error(first.message);
        return;
      }
    }
    setRowValidationErrors(new Map());

    setLoading(true);
    setError("");

    try {
      // Prepare subjects payload with category, originalSemester, and any subjectType override
      const payloadSubjects = formData.subjects.map((subId) => {
        const key = String(subId);
        const cfg = subjectConfigs[key];
        const backlogSub = backlogSubjects.find((b) => String(b._id) === key);
        if (backlogSub) {
          return buildSubjectPayloadEntry(
            subId,
            {
              category: "BACKLOG",
              originalSemester:
                backlogSub.originalSemester || backlogSub.semester,
            },
            cfg,
          );
        }
        const examSub = exam?.subjects?.find(
          (s) => String(s.subject?._id || s.subject) === key,
        );
        if (examSub?.category === "BACKLOG") {
          return buildSubjectPayloadEntry(
            subId,
            {
              category: "BACKLOG",
              originalSemester:
                examSub.originalSemester || examSub.subject?.semester,
            },
            cfg,
          );
        }
        const regularSub = subjects.find((s) => String(s._id) === key);
        return buildSubjectPayloadEntry(
          subId,
          {
            category: "REGULAR",
            originalSemester:
              regularSub?.semester ||
              examSub?.originalSemester ||
              Number(formData.semester),
          },
          cfg,
        );
      });

      await api.put(`/exam/${id}`, {
        name: formData.name.trim(),
        exam_type: formData.exam_type || "REGULAR",
        course_id: formData.course_id,
        semester: Number(formData.semester),
        academicYear: formData.academicYear.trim(),
        subjects: payloadSubjects,
      });

      if (!isSchedulePublished) {
        const schedulePayload = buildSchedulePayload(id, scheduleRows);
        if (scheduleExists) {
          try {
            await updateExamSchedule(id, schedulePayload);
          } catch (schedErr) {
            if (
              schedErr?.response?.status === 404 ||
              schedErr?.response?.data?.code === "SCHEDULE_NOT_FOUND"
            ) {
              await createExamSchedule(id, schedulePayload);
              setScheduleExists(true);
            } else {
              throw schedErr;
            }
          }
        } else {
          try {
            await createExamSchedule(id, schedulePayload);
            setScheduleExists(true);
          } catch (schedErr) {
            if (schedErr?.response?.data?.code === "SCHEDULE_ALREADY_EXISTS") {
              await updateExamSchedule(id, schedulePayload);
              setScheduleExists(true);
            } else {
              throw schedErr;
            }
          }
        }
      }

      toast.success("Exam updated successfully!");
      setSuccess(true);
      setTimeout(() => {
        navigate("/dashboard/exam");
      }, 1500);
    } catch (err) {
      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      const backendMessage = err.response?.data?.message;

      logger.error("Error updating exam:", statusCode, errorCode);

      if (errorCode === "SCHEDULE_TIME_OVERLAP") {
        toast.error(backendMessage || "Exam time slots overlap. Please fix the schedule.");
        setError(backendMessage);
      } else if (AUTH_ERROR_CODES.has(errorCode)) {
        setError({ message: backendMessage, statusCode, errorCode, isAuthError: true });
      } else {
        const msg = backendMessage || "Failed to update exam. Please try again.";
        setError(msg);
        toast.error(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const allAvailable = [...subjects, ...backlogSubjects];
    if (allAvailable.length === 0) return;
    setSubjectConfigs((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const s of allAvailable) {
        const key = String(s._id);
        if (!next[key]) {
          next[key] = createInitialSubjectConfig(s);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [subjects, backlogSubjects]);

  useEffect(() => {
    if (loadingExam || loadingSubjects || loadingBacklogs) return;

    const availableById = new Map();
    for (const s of subjects) {
      availableById.set(String(s._id), { ...s, category: "REGULAR" });
    }
    for (const b of backlogSubjects) {
      availableById.set(String(b._id), { ...b, category: "BACKLOG" });
    }
    for (const es of exam?.subjects || []) {
      const subObj = es.subject && typeof es.subject === "object" ? es.subject : null;
      const subId = String(es.subject?._id || es.subject);
      if (!availableById.has(subId) && subObj) {
        availableById.set(subId, {
          _id: subId,
          name: subObj.name || "Subject",
          code: subObj.code || "",
          subjectType: es.subjectType || subObj.subjectType || "",
          category: es.category || "REGULAR",
          originalSemester: es.originalSemester,
          semester: subObj.semester,
        });
      }
    }

    setScheduleRows((prev) => {
      const existingBySubject = new Map(prev.map((r) => [String(r.subject), r]));
      return formData.subjects.map((subId) => {
        const key = String(subId);
        const existing = existingBySubject.get(key);
        const subj = availableById.get(key);
        const configuredType =
          subjectConfigs[key]?.subjectType ?? subj?.subjectType ?? "";
        if (existing) {
          return {
            ...existing,
            subject: existing.subject || subId,
            subjectName: subj?.name || existing.subjectName || "Subject",
            subjectCode: subj?.code || existing.subjectCode || "",
            subjectType: configuredType || existing.subjectType || "",
            category: subj?.category || existing.category || "REGULAR",
            originalSemester:
              subj?.originalSemester !== undefined
                ? subj.originalSemester
                : existing.originalSemester !== undefined
                  ? existing.originalSemester
                  : subj?.semester,
          };
        }
        return {
          subject: subId,
          subjectName: subj?.name || "Subject",
          subjectCode: subj?.code || "",
          subjectType: configuredType,
          category: subj?.category || "REGULAR",
          originalSemester:
            subj?.originalSemester !== undefined
              ? subj.originalSemester
              : subj?.semester,
          examDate: "",
          startTime: "",
          endTime: "",
          session: "",
          room: "",
        };
      });
    });

    setRowValidationErrors((prev) => {
      if (!prev || prev.size === 0) return prev;
      const selectedSet = new Set(formData.subjects.map(String));
      const next = new Map();
      for (const [k, v] of prev.entries()) {
        if (k === "__overlap__" || selectedSet.has(String(k))) {
          next.set(k, v);
        }
      }
      return next;
    });
  }, [
    formData.subjects,
    subjects,
    backlogSubjects,
    subjectConfigs,
    exam,
    loadingExam,
    loadingSubjects,
    loadingBacklogs,
  ]);

  const selectedCourse = courses.find((c) => c._id === formData.course_id);

  /* ================= RENDER ================= */
  if (loadingExam) {
    return <Loading message="Loading exam details..." />;
  }

  if (error && !exam) {
    if (error && typeof error === "object" && error.isAuthError) {
      return (
        <ApiError
          statusCode={error.statusCode}
          errorCode={error.errorCode}
          message={error.message}
        />
      );
    }
    return (
      <div className="exam-form container-fluid p-4">
        <style>{formStyles}</style>
        <div className="fallback-wrap">
          <div className="alert-edx alert-edx-danger mb-3">
            <FaExclamationTriangle />
            {error.message || error}
          </div>
          <button className="btn-edx-primary" onClick={() => navigate("/dashboard/exam")}>
            <FaArrowLeft />
            Back to Exams
          </button>
        </div>
      </div>
    );
  }

  if (success) {
    return (
      <div className="exam-form container-fluid p-4">
        <style>{formStyles}</style>
        <div className="success-screen">
          <div className="success-icon">
            <FaCheckCircle />
          </div>
          <div className="alert-edx alert-edx-success" style={{ justifyContent: "center" }}>
            <FaCheckCircle />
            Exam updated successfully! Redirecting...
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="exam-form container-fluid px-4 pb-4 pt-2">
      <style>{formStyles}</style>

      <Breadcrumb
        items={[
          { label: "Home", path: "/dashboard/exam" },
          { label: "Exam Dashboard", path: "/dashboard/exam" },
          { label: exam?.name || "Edit Exam" },
        ]}
      />

      <div className="row justify-content-center">
        <div className="col-12">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
            className="exam-card mt-3"
          >
            <div className="exam-card-header">
              <div className="exam-card-header-icon">
                <FaBookOpen />
              </div>
              <h4 className="exam-card-title">Edit Exam</h4>
            </div>
            <div className="exam-card-body">
              {error && typeof error === "string" && (
                <div className="alert-edx alert-edx-danger mb-3">
                  <FaExclamationTriangle />
                  {error}
                </div>
              )}

              {isTypeConfigLocked && (
                <div className="alert-edx alert-edx-warning mb-3" role="status">
                  <FaLock />
                  <div>
                    <strong>Type configuration locked:</strong>{" "}
                    {exam?.hasPublishedResults
                      ? "Results have been published for this exam."
                      : "Marks have already been entered for this exam."}{" "}
                    Exam Type and Subject Type changes are disabled.
                  </div>
                </div>
              )}

              <form onSubmit={handleSubmit}>
                {/* Exam Name */}
                <div className="field-group">
                  <label className="field-label">Exam Name <span className="required-asterisk">*</span></label>
                  <input
                    type="text"
                    className={`field-input ${validationErrors.name ? "is-invalid" : ""}`}
                    name="name"
                    value={formData.name}
                    onChange={handleInputChange}
                    placeholder="e.g. Mid-Term Examination"
                    disabled={loading}
                  />
                  {validationErrors.name && (
                    <div className="field-feedback">{validationErrors.name}</div>
                  )}
                </div>

                {/* Exam Type */}
                <div className="field-group">
                  <label className="field-label" htmlFor="edit-exam-type">
                    <FaLayerGroup className="field-label-icon" />
                    Exam Type <span className="required-asterisk">*</span>
                  </label>
                  <select
                    id="edit-exam-type"
                    className="field-input"
                    name="exam_type"
                    value={formData.exam_type}
                    onChange={handleInputChange}
                    disabled={loading || isTypeConfigLocked}
                  >
                    {getEditableExamTypeOptions(exam?.exam_type).map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Department Selection */}
                <div className="field-group">
                  <label className="field-label">
                    <FaUniversity className="field-label-icon" />
                    Department <span className="required-asterisk">*</span>
                  </label>
                  {loadingDepartments ? (
                    <div className="text-center py-2" style={{ color: "var(--edx-slate-600)" }}>
                      <FaSpinner className="spin me-2" />
                      Loading departments...
                    </div>
                  ) : (
                    <select
                      className={`field-input ${validationErrors.department_id ? "is-invalid" : ""}`}
                      name="department_id"
                      value={formData.department_id}
                      onChange={handleInputChange}
                      disabled={loading || isSchedulePublished || hasAnyLockedSubject}
                    >
                      <option value="">Select Department</option>
                      {departments.map((dept) => (
                        <option key={dept._id} value={dept._id}>
                          {dept.name} ({dept.code})
                        </option>
                      ))}
                    </select>
                  )}
                  {validationErrors.department_id && (
                    <div className="field-feedback">{validationErrors.department_id}</div>
                  )}
                </div>

                {/* Course Selection */}
                <div className="field-group">
                  <label className="field-label">
                    <FaGraduationCap className="field-label-icon" />
                    Course <span className="required-asterisk">*</span>
                  </label>
                  {loadingCourses ? (
                    <div className="text-center py-2" style={{ color: "var(--edx-slate-600)" }}>
                      <FaSpinner className="spin me-2" />
                      Loading courses...
                    </div>
                  ) : (
                    <select
                      className={`field-input ${validationErrors.course_id ? "is-invalid" : ""}`}
                      name="course_id"
                      value={formData.course_id}
                      onChange={handleInputChange}
                      disabled={loading || !formData.department_id || isSchedulePublished || hasAnyLockedSubject}
                    >
                      <option value="">Select Course</option>
                      {courses.map((course) => (
                        <option key={course._id} value={course._id}>
                          {course.name} ({course.code})
                        </option>
                      ))}
                    </select>
                  )}
                  {validationErrors.course_id && (
                    <div className="field-feedback">{validationErrors.course_id}</div>
                  )}
                </div>

                {/* Semester Selection */}
                <div className="field-group">
                  <label className="field-label">
                    <FaLayerGroup className="field-label-icon" />
                    Semester <span className="required-asterisk">*</span>
                  </label>
                  <select
                    className={`field-input ${validationErrors.semester ? "is-invalid" : ""}`}
                    name="semester"
                    value={formData.semester}
                    onChange={handleInputChange}
                    disabled={loading || !formData.course_id || isSchedulePublished || hasAnyLockedSubject}
                  >
                    <option value="">Select Semester</option>
                    {selectedCourse &&
                      Array.from({ length: selectedCourse.durationSemesters }, (_, i) => i + 1).map(
                        (sem) => (
                          <option key={sem} value={sem}>
                            Semester {sem}
                          </option>
                        )
                      )}
                  </select>
                  {validationErrors.semester && (
                    <div className="field-feedback">{validationErrors.semester}</div>
                  )}
                </div>

                {/* Academic Year */}
                <div className="field-group">
                  <label className="field-label">
                    <FaClock className="field-label-icon" />
Academic Year <span className="required-asterisk">*</span>
                  </label>
                  <input
                    type="text"
                    className={`field-input ${validationErrors.academicYear ? "is-invalid" : ""}`}
                    name="academicYear"
                    value={formData.academicYear}
                    onChange={handleInputChange}
                    placeholder="e.g. 2026-27"
                    disabled={loading}
                  />
                  {validationErrors.academicYear && (
                    <div className="field-feedback">{validationErrors.academicYear}</div>
                  )}
                </div>

                {/* Subject Selection */}
                <div className="field-group">
                  <label className="field-label">Subjects <span className="required-asterisk">*</span></label>
                  {!formData.course_id || !formData.semester ? (
                    <div className="alert-edx alert-edx-info">
                      Select a department, course, and semester to load subjects.
                    </div>
                  ) : (
                    <>
                      {/* Regular Subjects Section */}
                      <div className="mb-4">
                        <div className="d-flex align-items-center justify-content-between mb-2">
                          <span style={{ fontWeight: 600, fontSize: "0.9rem", color: "var(--edx-navy-900)" }}>
                            Regular Subjects (Semester {formData.semester})
                          </span>
                          <span className="pill pill-cyan pill-sm">REGULAR</span>
                        </div>
                        {loadingSubjects ? (
                          <div className="text-center py-3" style={{ color: "var(--edx-slate-600)" }}>
                            <FaSpinner className="spin me-2" />
                            Loading regular subjects...
                          </div>
                        ) : subjects.length === 0 ? (
                          <div className="alert-edx alert-edx-info">
                            <FaInfoCircle />
                            No regular subjects found for Semester {formData.semester}.
                          </div>
                        ) : (
                          <div className="subject-list">
                            {subjects.map((subject) => {
                              const isSelected = formData.subjects.includes(subject._id);
                              const subKey = String(subject._id);
                              const removalLock = isSelected
                                ? getSubjectRemovalLock(subject._id)
                                : { locked: false, reason: null };
                              const activeType =
                                subjectConfigs[subKey]?.subjectType ??
                                subject.subjectType ??
                                "";
                              const activeTypeLabel =
                                formatConfiguredSubjectType(activeType);
                              return (
                                <div
                                  key={subject._id}
                                  className={`subject-item ${isSelected ? "selected" : ""}`}
                                  title={removalLock.locked ? removalLock.reason : undefined}
                                  onClick={() => toggleSubject(subject._id)}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={() => toggleSubject(subject._id)}
                                    disabled={loading || isSchedulePublished || removalLock.locked}
                                    onClick={(e) => e.stopPropagation()}
                                  />
                                  <div className="subject-item-icon">
                                    <FaBook />
                                  </div>
                                  <div className="subject-main">
                                    <div className="subject-top-row">
                                      <div>
                                        <span className="subject-name">{subject.name}</span>
                                        <span className="pill pill-slate ms-2">{subject.code}</span>
                                        <span className="pill pill-cyan ms-1">REGULAR</span>
                                        {activeTypeLabel && (
                                          <span className="pill pill-slate ms-1">
                                            {activeTypeLabel}
                                          </span>
                                        )}
                                        {removalLock.locked && (
                                          <span className="pill pill-warning ms-1">
                                            <FaLock className="me-1" />
                                            {removalLock.timingStatus === "ONGOING"
                                              ? "Exam Ongoing"
                                              : removalLock.timingStatus === "ENDED"
                                              ? "Exam Ended"
                                              : removalLock.hasMarks
                                              ? "Marks Entered"
                                              : "Locked"}
                                          </span>
                                        )}
                                      </div>
                                      <span className="subject-credits">
                                        Credits: {subject.credits}
                                      </span>
                                    </div>
                                    {subject.teacher_id?.name && (
                                      <div className="subject-teacher">
                                        <FaChalkboardTeacher />
                                        {subject.teacher_id.name}
                                      </div>
                                    )}
                                    {isSelected && (
                                      <ExamSubjectTypeConfig
                                        subjectId={subKey}
                                        config={subjectConfigs[subKey]}
                                        errors={subjectConfigErrors[subKey]}
                                        disabled={loading}
                                        locked={isTypeConfigLocked}
                                        onChangeType={handleSubjectTypeChange}
                                        onChangeField={handleSubjectMarkChange}
                                      />
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {/* Eligible Backlog Subjects Section (for semester > 1) */}
                      {Number(formData.semester) > 1 && (
                        <div className="mb-3">
                          <div className="d-flex align-items-center justify-content-between mb-2">
                            <span style={{ fontWeight: 600, fontSize: "0.9rem", color: "var(--edx-navy-900)" }}>
                              Eligible Backlog Subjects (Previous Semesters)
                            </span>
                            <span className="pill pill-warning pill-sm">BACKLOG</span>
                          </div>
                          {loadingBacklogs ? (
                            <div className="text-center py-3" style={{ color: "var(--edx-slate-600)" }}>
                              <FaSpinner className="spin me-2" />
                              Loading eligible backlog subjects...
                            </div>
                          ) : backlogSubjects.length === 0 ? (
                            <div className="alert-edx alert-edx-info">
                              <FaInfoCircle />
                              No active open backlogs found for previous semesters in this course.
                            </div>
                          ) : (
                            <div className="subject-list">
                              {backlogSubjects.map((subject) => {
                                const isSelected = formData.subjects.includes(subject._id);
                                const subKey = String(subject._id);
                                const removalLock = isSelected
                                  ? getSubjectRemovalLock(subject._id)
                                  : { locked: false, reason: null };
                                const activeType =
                                  subjectConfigs[subKey]?.subjectType ??
                                  subject.subjectType ??
                                  "";
                                const activeTypeLabel =
                                  formatConfiguredSubjectType(activeType);
                                return (
                                  <div
                                    key={subject._id}
                                    className={`subject-item ${isSelected ? "selected" : ""}`}
                                    title={removalLock.locked ? removalLock.reason : undefined}
                                    onClick={() => toggleSubject(subject._id)}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={isSelected}
                                      onChange={() => toggleSubject(subject._id)}
                                      disabled={loading || isSchedulePublished || removalLock.locked}
                                      onClick={(e) => e.stopPropagation()}
                                    />
                                    <div
                                      className="subject-item-icon"
                                      style={{ background: "var(--edx-amber-50)", color: "var(--edx-amber-600)" }}
                                    >
                                      <FaBook />
                                    </div>
                                    <div className="subject-main">
                                      <div className="subject-top-row">
                                        <div>
                                          <span className="subject-name">{subject.name}</span>
                                          <span className="pill pill-slate ms-2">{subject.code}</span>
                                          <span className="pill pill-warning ms-1">
                                            BACKLOG (Sem {subject.originalSemester || subject.semester})
                                          </span>
                                          {activeTypeLabel && (
                                            <span className="pill pill-slate ms-1">
                                              {activeTypeLabel}
                                            </span>
                                          )}
                                          {removalLock.locked && (
                                            <span className="pill pill-warning ms-1">
                                              <FaLock className="me-1" />
                                              {removalLock.timingStatus === "ONGOING"
                                                ? "Exam Ongoing"
                                                : removalLock.timingStatus === "ENDED"
                                                ? "Exam Ended"
                                                : removalLock.hasMarks
                                                ? "Marks Entered"
                                                : "Locked"}
                                            </span>
                                          )}
                                        </div>
                                        <div className="d-flex align-items-center gap-2">
                                          {subject.studentCount !== undefined && (
                                            <span className="pill pill-warning pill-sm">
                                              <FaUsers className="me-1" />
                                              {subject.studentCount} student{subject.studentCount === 1 ? "" : "s"}
                                            </span>
                                          )}
                                          <span className="subject-credits">
                                            Credits: {subject.credits || 0}
                                          </span>
                                        </div>
                                      </div>
                                      {isSelected && (
                                        <ExamSubjectTypeConfig
                                          subjectId={subKey}
                                          config={subjectConfigs[subKey]}
                                          errors={subjectConfigErrors[subKey]}
                                          disabled={loading}
                                          locked={isTypeConfigLocked}
                                          onChangeType={handleSubjectTypeChange}
                                          onChangeField={handleSubjectMarkChange}
                                        />
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}
                  {validationErrors.subjects && (
                    <div className="field-feedback">{validationErrors.subjects}</div>
                  )}
                </div>

{/* Timetable */}
                {formData.subjects.length > 0 && (
                  <div className="field-group schedule-section">
                    <label className="field-label">
                      <FaCalendarAlt className="field-label-icon" />
                      Subject-wise Schedule
                    </label>
                    <div className="schedule-info mb-2">
                      <FaInfoCircle />
                      {scheduleRows.filter((r) => computeRowStatus(r) === "SCHEDULED").length} of{" "}
                      {scheduleRows.length} subjects scheduled.
                    </div>
                    {isSchedulePublished && (
                      <div className="alert-edx alert-edx-info mb-2" role="status">
                        <FaCheckCircle />
                        Exam Timetable is already published and read-only.
                      </div>
                    )}
                    <ExamTimetableTable
                      rows={scheduleRows}
                      readOnly={isSchedulePublished}
                      onRowChange={handleRowChange}
                      onRemoveRow={isSchedulePublished ? undefined : toggleSubject}
                      getRowLock={getSubjectRemovalLock}
                      validationErrors={rowValidationErrors}
                      statusAnnouncement=""
                    />
                  </div>
                )}

                {/* Actions */}
                <div className="form-actions">
                  <button
                    type="button"
                    className="btn-edx-outline"
                    onClick={() => navigate("/dashboard/exam/list")}
                    disabled={loading}
                  >
                    <FaArrowLeft />
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn-edx-primary"
                    disabled={loading}
                  >
                    {loading ? (
                      <>
                        <FaSpinner className="spin" />
                        Saving...
                      </>
                    ) : (
                      <>
                        <FaSave />
                        Update Exam
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </motion.div>
        </div>
      </div>
    </div>
  );
}