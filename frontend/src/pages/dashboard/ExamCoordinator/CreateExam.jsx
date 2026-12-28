import { useEffect, useState, useMemo, useRef, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import api from "../../../api/axios";
import {
  createExam,
  updateExam,
  getExams,
  publishExam,
  getEligibleBacklogSubjects,
} from "../../../api/exam";
import {
  createExamSchedule,
  updateExamSchedule,
  publishExamSchedule,
} from "../../../api/examSchedule";
import Breadcrumb from "../../../components/Breadcrumb";
import ApiError from "../../../components/ApiError";
import ConfirmModal from "../../../components/ConfirmModal";
import ExamTimetableTable from "../../../components/ExamTimetableTable";
import { toast } from "react-toastify";
import { logger } from "../../../utils/logger";
import { formatConfiguredSubjectType } from "../../../utils/examTimetable.util";
import ExamSubjectTypeConfig, {
  EXAM_TYPE_OPTIONS,
  createInitialSubjectConfig,
  validateSubjectConfigs,
  buildSubjectPayloadEntry,
} from "../../../components/ExamSubjectTypeConfig";
import {
  findOverlappingSchedules,
  conflictingSubjectKeys,
  clearRowAndOverlapErrors,
  toMinutes,
} from "../../../utils/examScheduleOverlap";

import {
  FaBookOpen,
  FaSave,
  FaArrowLeft,
  FaLayerGroup,
  FaSpinner,
  FaCheckCircle,
  FaExclamationTriangle,
  FaInfoCircle,
  FaGraduationCap,
  FaChalkboardTeacher,
  FaUsers,
  FaClock,
  FaAward,
  FaCalendarAlt,
  FaBook,
  FaTrash,
  FaBullhorn,
  FaUniversity,
} from "react-icons/fa";
// eslint-disable-next-line no-unused-vars
import { motion, AnimatePresence } from "framer-motion";

import "./CreateExam.css";

const BRAND_COLORS = {
  primary: {
    main: "#0E3746",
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

const fadeInVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: (i) => ({
    opacity: 1,
    y: 0,
    transition: { delay: i * 0.08, duration: 0.6, ease: "easeOut" },
  }),
};

/**
 * Build schedule row state from the selected subject objects (loaded from
 * the subjects API) and any existing rows. This mirrors the logic in
 * ExamSchedulePage.buildRowsFromExam but works with full subject objects
 * rather than exam-subject snapshots, avoiding the ObjectId-toString issue.
 * Existing row data is preserved for subjects that remain selected.
 */
const buildRowsFromSelectedSubjects = (
  selectedSubjectObjs,
  existingRows = [],
) => {
  const existingBySubject = new Map();
  for (const row of existingRows || []) {
    if (row.subject) existingBySubject.set(String(row.subject), row);
  }

  return (selectedSubjectObjs || []).map((subj) => {
    const key = String(subj._id);
    const existing = existingBySubject.get(key);
    if (existing) {
      return {
        ...existing,
        subject: subj._id,
        subjectName: subj.name || "Subject",
        subjectCode: subj.code || "",
        subjectType: subj.subjectType || existing.subjectType || "",
        category: subj.category || existing.category || "REGULAR",
        originalSemester:
          subj.originalSemester !== undefined
            ? subj.originalSemester
            : existing.originalSemester,
      };
    }
    return {
      subject: subj._id,
      subjectName: subj.name || "Subject",
      subjectCode: subj.code || "",
      subjectType: subj.subjectType || "",
      category: subj.category || "REGULAR",
      originalSemester: subj.originalSemester,
      examDate: "",
      startTime: "",
      endTime: "",
      session: "",
      room: "",
    };
  });
};

/* =========================================================
   Time / validation helpers
   (previously imported from ExamSchedulePage.jsx — now local
   so this file has no dependency on that page)
   ========================================================= */
const STATUS = {
  SCHEDULED: "SCHEDULED",
  MISSING_DATE: "MISSING_DATE",
  MISSING_TIME: "MISSING_TIME",
  INVALID_RANGE: "INVALID_RANGE",
};

const computeRowStatus = (entry) => {
  if (!entry) return;
  const hasDate = Boolean(entry.examDate);
  const hasStart = Boolean(entry.startTime);
  const hasEnd = Boolean(entry.endTime);

  if (!hasDate) return STATUS.MISSING_DATE;
  if (!hasStart || !hasEnd) return STATUS.MISSING_TIME;

  const startMin = toMinutes(entry.startTime);
  const endMin = toMinutes(entry.endTime);
  if (startMin === null || endMin === null) return STATUS.MISSING_TIME;
  if (startMin >= endMin) return STATUS.INVALID_RANGE;

  return STATUS.SCHEDULED;
};

const extractApiError = (err) => {
  const statusCode = err?.response?.status;
  const errorCode = err?.response?.data?.code;
  const message =
    err?.response?.data?.message ||
    err?.message ||
    "Something went wrong. Please try again.";
  return { statusCode, errorCode, message };
};

/**
 * Lightweight client-side validation that mirrors the backend rules for
 * the fields the backend actually rejects. We intentionally do NOT block
 * Save Draft on missing date or incomplete rows (backend permits drafts).
 */
const validateRowsForSave = (rows) => {
  const errors = [];
  const rowErrors = new Map();

  rows.forEach((row) => {
    const hasStart = Boolean(row.startTime);
    const hasEnd = Boolean(row.endTime);

    if ((hasStart && !hasEnd) || (!hasStart && hasEnd)) {
      rowErrors.set(row.subject, {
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
        rowErrors.set(row.subject, {
          startTime: "Start time must be earlier than end time.",
          endTime: "End time must be later than start time.",
          message: "Start time must be earlier than end time.",
        });
      }
    }
  });

  // Cross-row overlap check: reject same-date overlapping time slots.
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

/* =========================================================
   3-Step Progress Indicator (Phase 1 — informational only)
   ========================================================= */
const STEP_LABELS = [
  "Exam Information",
  "Select Subjects",
  "Subject-wise Schedule",
];

const CreateExamProgress = ({
  step1Complete,
  step2Complete,
  step3Complete,
}) => {
  const states = [
    step1Complete ? "completed" : "active",
    step2Complete ? "completed" : step1Complete ? "active" : "pending",
    step3Complete ? "completed" : step2Complete ? "active" : "pending",
  ];

  return (
    <nav className="create-exam-progress" aria-label="Create exam progress">
      {STEP_LABELS.map((label, index) => {
        const state = states[index];
        return (
          <div
            key={label}
            className={`create-exam-progress-step ${state}`}
            aria-current={state === "active" ? "step" : undefined}
          >
            <span className="create-exam-progress-marker" aria-hidden="true">
              {state === "completed" ? <FaCheckCircle /> : index + 1}
            </span>
            <span className="create-exam-progress-label">{label}</span>
          </div>
        );
      })}
    </nav>
  );
};

export default function CreateExam() {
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
  const [loadingDepartments, setLoadingDepartments] = useState(true);
  const [loadingCourses, setLoadingCourses] = useState(false);
  const [loadingSubjects, setLoadingSubjects] = useState(false);
  const [loadingBacklogs, setLoadingBacklogs] = useState(false);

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

  /* ================= SCHEDULE STATE ================= */
  const [scheduleRows, setScheduleRows] = useState([]);
  const [rowValidationErrors, setRowValidationErrors] = useState(new Map());
  const [publishError, setPublishError] = useState(null);
  const [showPublishConfirm, setShowPublishConfirm] = useState(false);
  const [showUnsavedConfirm, setShowUnsavedConfirm] = useState(false);

  /* ================= PUBLISHED / DUPLICATE PREVENTION STATE ================= */
  const [existingExams, setExistingExams] = useState([]);
  const [isPublished, setIsPublished] = useState(false);
  const createdExamIdRef = useRef(null);
  const submittingRef = useRef(false);

  useEffect(() => {
    const fetchExistingExams = async () => {
      try {
        const res = await getExams();
        const data = Array.isArray(res)
          ? res
          : Array.isArray(res?.data)
            ? res.data
            : [];
        setExistingExams(data);
      } catch (err) {
        logger.error("Error fetching existing exams in CreateExam:", err);
      }
    };
    fetchExistingExams();
  }, []);

  const isAlreadyPublished = useMemo(() => {
    if (
      !formData.course_id ||
      !formData.semester ||
      !formData.academicYear?.trim()
    ) {
      return false;
    }
    return existingExams.some(
      (ex) =>
        String(ex.course_id?._id || ex.course_id) ===
          String(formData.course_id) &&
        Number(ex.semester) === Number(formData.semester) &&
        String(ex.academicYear).trim().toLowerCase() ===
          String(formData.academicYear).trim().toLowerCase() &&
        (ex.exam_type || "REGULAR") === (formData.exam_type || "REGULAR") &&
        ex.status === "PUBLISHED",
    );
  }, [
    existingExams,
    formData.course_id,
    formData.semester,
    formData.academicYear,
    formData.exam_type,
  ]);

  /* ================= UNSAVED CHANGES TRACKING ================= */
  const [unsavedChanges, setUnsavedChanges] = useState(false);
  const initialStateRef = useRef(null);

  // Initialize the baseline state once formData and scheduleRows are ready
  const captureInitialState = useCallback(() => {
    // Only capture when we have actual data (not during initial empty load)
    if (formData.name || formData.department_id || formData.course_id || 
        formData.semester || formData.academicYear || formData.subjects.length > 0 ||
        scheduleRows.length > 0) {
      initialStateRef.current = {
        formData: {
          name: formData.name,
          exam_type: formData.exam_type,
          department_id: formData.department_id,
          course_id: formData.course_id,
          semester: formData.semester,
          academicYear: formData.academicYear,
          subjects: [...formData.subjects],
        },
        scheduleRows: scheduleRows.map((row) => ({
          subject: row.subject,
          subjectName: row.subjectName,
          subjectCode: row.subjectCode,
          subjectType: row.subjectType,
          examDate: row.examDate,
          startTime: row.startTime,
          endTime: row.endTime,
          session: row.session,
          room: row.room,
        })),
      };
      setUnsavedChanges(false);
    }
  }, [formData, scheduleRows]);

  // Track changes to formData and scheduleRows
  useEffect(() => {
    // Skip if we haven't captured initial state yet (initial load)
    if (initialStateRef.current === null) {
      captureInitialState();
      return;
    }

    const currentState = {
      formData: {
        name: formData.name,
        exam_type: formData.exam_type,
        department_id: formData.department_id,
        course_id: formData.course_id,
        semester: formData.semester,
        academicYear: formData.academicYear,
        subjects: [...formData.subjects],
      },
      scheduleRows: scheduleRows.map((row) => ({
        subject: row.subject,
        subjectName: row.subjectName,
        subjectCode: row.subjectCode,
        subjectType: row.subjectType,
        examDate: row.examDate,
        startTime: row.startTime,
        endTime: row.endTime,
        session: row.session,
        room: row.room,
      })),
    };

    const hasChanges = JSON.stringify(currentState) !== JSON.stringify(initialStateRef.current);
    setUnsavedChanges(hasChanges);
  }, [formData, scheduleRows, captureInitialState]);

  // Browser refresh/close protection
  useEffect(() => {
    if (!unsavedChanges) return;

    const handleBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [unsavedChanges]);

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
        const res = await api.get(
          `/subjects/course/${formData.course_id}?semester=${formData.semester}`,
        );
        const subjectsData = Array.isArray(res.data)
          ? res.data
          : Array.isArray(res.data.data)
            ? res.data.data
            : [];
        setSubjects(subjectsData);
      } catch {
        setSubjects([]);
      } finally {
        setLoadingSubjects(false);
      }

      // Fetch eligible backlog subjects if semester > 1
      if (Number(formData.semester) > 1) {
        setLoadingBacklogs(true);
        try {
          const res = await getEligibleBacklogSubjects(
            formData.course_id,
            formData.semester,
          );
          const backlogData = res?.data || res || [];
          setBacklogSubjects(Array.isArray(backlogData) ? backlogData : []);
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
  }, [formData.course_id, formData.semester]);

  /* ================= SYNC SCHEDULE ROWS WITH SELECTED SUBJECTS ================= */
  useEffect(() => {
    const allAvailableSubjects = [...subjects, ...backlogSubjects];
    setSubjectConfigs((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const s of allAvailableSubjects) {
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
    const allAvailableSubjects = [...subjects, ...backlogSubjects];
    const selectedSubjectObjs = formData.subjects
      .map((id) => {
        const found = allAvailableSubjects.find(
          (s) => String(s._id) === String(id),
        );
        if (!found) return null;
        const cfg = subjectConfigs[String(found._id)];
        return {
          ...found,
          subjectType: cfg?.subjectType || "",
        };
      })
      .filter(Boolean);
    setScheduleRows((prev) =>
      buildRowsFromSelectedSubjects(selectedSubjectObjs, prev),
    );
  }, [formData.subjects, subjects, backlogSubjects, subjectConfigs]);

  /* ================= HANDLERS ================= */
  const handleInputChange = (e) => {
    const { name, value } = e.target;
    const resetsSubjects =
      name === "department_id" || name === "course_id" || name === "semester";
    setFormData((prev) => ({
      ...prev,
      [name]: value,
      ...(name === "department_id"
        ? { course_id: "", semester: "", subjects: [] }
        : {}),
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

  const handleSubjectTypeChange = (subjectId, nextType) => {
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

  const toggleSubject = (subjectId) => {
    setFormData((prev) => {
      const exists = prev.subjects.includes(subjectId);
      return {
        ...prev,
        subjects: exists
          ? prev.subjects.filter((id) => id !== subjectId)
          : [...prev.subjects, subjectId],
      };
    });
  };

  /* ================= SCHEDULE ROW CHANGE ================= */
  const handleRowChange = (subjectKey, field, value) => {
    if (!subjectKey) return;
    setScheduleRows((prev) =>
      prev.map((row) =>
        String(row.subject) === String(subjectKey)
          ? { ...row, [field]: value }
          : row,
      ),
    );
    setRowValidationErrors((prev) => clearRowAndOverlapErrors(prev, subjectKey));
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

  const handleSubmit = async (mode) => {
    // mode: "DRAFT" | "PUBLISH"
    if (loading) return;

    if (!validateForm()) {
      toast.error("Please fix the validation errors");
      return;
    }

    // Validate schedule rows for time format / range errors
    const rowErrors = validateRowsForSave(scheduleRows);
    if (rowErrors.length > 0) {
      const first = rowErrors[0];
      setRowValidationErrors(first.rowErrors);
      toast.error(first.message);
      return;
    }
    setRowValidationErrors(new Map());

    // For Publish, every row must be fully scheduled
    if (mode === "PUBLISH") {
      const blocking = scheduleRows.filter(
        (r) => computeRowStatus(r) !== "SCHEDULED",
      );
      if (blocking.length > 0 || scheduleRows.length === 0) {
        const msg =
          "Complete the timetable for all subjects before publishing.";
        setPublishError({
          message: msg,
          errorCode: "SCHEDULE_INCOMPLETE",
        });
        toast.error(msg);
        return;
      }
    }

    if (isPublished || isAlreadyPublished) {
      const msg = "Exam Timetable is already published";
      setPublishError({
        message: msg,
        errorCode: "TIMETABLE_ALREADY_PUBLISHED",
      });
      toast.warning(msg);
      return;
    }

    if (submittingRef.current) return;
    submittingRef.current = true;

    setLoading(true);
    setError("");
    setPublishError(null);

    try {
      // Prepare subjects payload with category, originalSemester, and any subjectType override
      const payloadSubjects = formData.subjects.map((id) => {
        const key = String(id);
        const cfg = subjectConfigs[key];
        const backlogSub = backlogSubjects.find((b) => String(b._id) === key);
        if (backlogSub) {
          return buildSubjectPayloadEntry(
            id,
            {
              category: "BACKLOG",
              originalSemester:
                backlogSub.originalSemester || backlogSub.semester,
            },
            cfg,
          );
        }
        const regularSub = subjects.find((s) => String(s._id) === key);
        return buildSubjectPayloadEntry(
          id,
          {
            category: "REGULAR",
            originalSemester: regularSub?.semester || Number(formData.semester),
          },
          cfg,
        );
      });

      // Step 1: Create or Update the Exam (avoid creating duplicates on retries)
      let currentExamId = createdExamIdRef.current;
      if (!currentExamId) {
        const examRes = await createExam({
          name: formData.name.trim(),
          exam_type: formData.exam_type || "REGULAR",
          course_id: formData.course_id,
          semester: Number(formData.semester),
          academicYear: formData.academicYear.trim(),
          subjects: payloadSubjects,
        });

        const createdExam = examRes?.exam || examRes;
        currentExamId = createdExam?._id;

        if (!currentExamId) {
          throw new Error("Failed to get exam ID after creation");
        }
        createdExamIdRef.current = currentExamId;
      } else {
        await updateExam(currentExamId, {
          name: formData.name.trim(),
          exam_type: formData.exam_type || "REGULAR",
          course_id: formData.course_id,
          semester: Number(formData.semester),
          academicYear: formData.academicYear.trim(),
          subjects: payloadSubjects,
        });
      }

      toast.success("Exam created successfully!");

      // Step 2: Create / save the subject-wise timetable (DRAFT)
      const schedulePayload = {
        exam_id: currentExamId,
        subjects: scheduleRows.map((row) => ({
          subject: row.subject,
          category: row.category || undefined,
          originalSemester:
            row.originalSemester !== undefined
              ? row.originalSemester
              : undefined,
          examDate: row.examDate || undefined,
          startTime: row.startTime || undefined,
          endTime: row.endTime || undefined,
          session: row.session || undefined,
          room: row.room || undefined,
        })),
      };

      try {
        await createExamSchedule(currentExamId, schedulePayload);
      } catch (schedErr) {
        if (schedErr?.response?.data?.code === "SCHEDULE_ALREADY_EXISTS") {
          await updateExamSchedule(currentExamId, schedulePayload);
        } else {
          throw schedErr;
        }
      }

      if (mode === "DRAFT") {
        toast.success("Exam created and saved as draft!");
      }

      // Step 3: If Publish, publish the schedule and the exam
      if (mode === "PUBLISH") {
        await publishExamSchedule(currentExamId);
        await publishExam(currentExamId);
        setIsPublished(true);
        toast.success("Exam created and published successfully!");
      }

      // Reset dirty state since data has been successfully persisted
      initialStateRef.current = {
        formData: {
          name: formData.name,
          exam_type: formData.exam_type,
          department_id: formData.department_id,
          course_id: formData.course_id,
          semester: formData.semester,
          academicYear: formData.academicYear,
          subjects: [...formData.subjects],
        },
        scheduleRows: scheduleRows.map((row) => ({
          subject: row.subject,
          subjectName: row.subjectName,
          subjectCode: row.subjectCode,
          subjectType: row.subjectType,
          examDate: row.examDate,
          startTime: row.startTime,
          endTime: row.endTime,
          session: row.session,
          room: row.room,
        })),
      };
      setUnsavedChanges(false);

      setSuccess(true);
      setTimeout(() => {
        navigate("/dashboard/exam");
      }, 1500);
    } catch (err) {
      const { statusCode, errorCode, message } = extractApiError(err);
      logger.error("Error in exam creation workflow:", statusCode, errorCode);

      if (errorCode === "SCHEDULE_TIME_OVERLAP") {
        toast.error(message || "Exam time slots overlap. Please fix the schedule.");
        if (mode === "PUBLISH") {
          setPublishError({ message, errorCode });
        } else {
          setError(message);
        }
      } else if (
        errorCode === "TIMETABLE_ALREADY_PUBLISHED" ||
        message?.toLowerCase().includes("already published")
      ) {
        setIsPublished(true);
        const pubMsg = "Exam Timetable is already published";
        setPublishError({
          message: pubMsg,
          errorCode: "TIMETABLE_ALREADY_PUBLISHED",
        });
        toast.warning(pubMsg);
      } else if (AUTH_ERROR_CODES.has(errorCode)) {
        setError({
          message,
          statusCode,
          errorCode,
          isAuthError: true,
        });
      } else if (mode === "PUBLISH") {
        setPublishError({ message, errorCode });
      } else {
        setError(message);
      }
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  const handleSaveAsDraft = (e) => {
    e.preventDefault();
    if (isPublished || isAlreadyPublished) {
      toast.warning("Exam Timetable is already published");
      return;
    }
    if (loading || submittingRef.current) return;
    handleSubmit("DRAFT");
  };

  const handlePublishClick = (e) => {
    e.preventDefault();
    if (isPublished || isAlreadyPublished) {
      toast.warning("Exam Timetable is already published");
      return;
    }
    if (loading || submittingRef.current) return;

    const blocking = scheduleRows.filter(
      (r) => computeRowStatus(r) !== "SCHEDULED",
    );
    if (blocking.length > 0 || scheduleRows.length === 0) {
      const msg = "Complete the timetable for all subjects before publishing.";
      setPublishError({
        message: msg,
        errorCode: "SCHEDULE_INCOMPLETE",
      });
      toast.error(msg);
      return;
    }

    const rowErrors = validateRowsForSave(scheduleRows);
    if (rowErrors.length > 0) {
      const first = rowErrors[0];
      setRowValidationErrors(first.rowErrors);
      setPublishError({
        message: first.message,
        errorCode: "SCHEDULE_TIME_OVERLAP",
      });
      toast.error(first.message);
      return;
    }
    setRowValidationErrors(new Map());

    setPublishError(null);
    setShowPublishConfirm(true);
  };

  const confirmPublish = async () => {
    setShowPublishConfirm(false);
    await handleSubmit("PUBLISH");
  };

  /* ================= UNSAVED CHANGES HANDLERS ================= */
  const handleCancelClick = () => {
    if (unsavedChanges) {
      setShowUnsavedConfirm(true);
    } else {
      navigate("/dashboard/exam");
    }
  };

  const handleConfirmUnsaved = () => {
    setShowUnsavedConfirm(false);
    initialStateRef.current = null;
    navigate("/dashboard/exam");
  };

  const handleCancelUnsaved = () => {
    setShowUnsavedConfirm(false);
  };

  const selectedCourse = courses.find((c) => c._id === formData.course_id);

  /* ================= SCHEDULE DERIVED STATE ================= */
  const scheduledCount = useMemo(
    () =>
      scheduleRows.filter((r) => computeRowStatus(r) === "SCHEDULED").length,
    [scheduleRows],
  );
  const totalSelectedSubjects = scheduleRows.length;
  const allScheduled =
    totalSelectedSubjects > 0 && scheduledCount === totalSelectedSubjects;

  /* ================= PROGRESS INDICATOR STATE (informational only) ================= */
  const step1Complete = Boolean(
    formData.name.trim() &&
    formData.department_id &&
    formData.course_id &&
    formData.semester &&
    formData.academicYear.trim(),
  );
  const step2Complete = formData.subjects.length > 0;
  const step3Complete = step2Complete && allScheduled;

  /* ================= RENDER ================= */
  if (success) {
    return (
      <div className="exam-form create-exam container-fluid p-4">
        <div className="success-screen">
          <div className="success-icon">
            <FaCheckCircle />
          </div>
          <div
            className="alert-edx alert-edx-success"
            style={{ justifyContent: "center" }}
          >
            <FaCheckCircle />
            Exam created successfully! Redirecting...
          </div>
        </div>
      </div>
    );
  }

  if (error && typeof error === "object" && error.isAuthError) {
    return (
      <div className="exam-form create-exam container-fluid p-4">
        <ApiError
          statusCode={error.statusCode}
          errorCode={error.errorCode}
          message={error.message}
        />
      </div>
    );
  }

  return (
    
<div
  className="exam-form create-exam container-fluid pb-4 pt-2"
  style={{
    paddingLeft: "24px",
    paddingRight: "24px",
    boxSizing: "border-box",
  }}
>

      <Breadcrumb
        items={[
          { label: "Home", path: "/dashboard/exam" },
          { label: "Exam Dashboard", path: "/dashboard/exam" },
          { label: "Create Exam" },
        ]}
      />

      <div className="create-exam-page-header">
        <p className="create-exam-subtitle">
          Set exam details, select subjects, and configure the subject-wise
          timetable.
        </p>
        <CreateExamProgress
          step1Complete={step1Complete}
          step2Complete={step2Complete}
          step3Complete={step3Complete}
        />
      </div>

      <div className="row justify-content-center">
        <div className="col-">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
            className="exam-card"
          >
            <div className="exam-card-header" >
              <div className="exam-card-header-icon">
                <FaBookOpen />
              </div>
              <h4 className="exam-card-title">Create New Exam</h4>
            </div>
            <div className="exam-card-body">
              {error && typeof error === "string" && (
                <div className="alert-edx alert-edx-danger mb-3">
                  <FaExclamationTriangle />
                  {error}
                </div>
              )}

              <ConfirmModal
                isOpen={showPublishConfirm}
                onClose={() => setShowPublishConfirm(false)}
                onConfirm={confirmPublish}
                title="Publish Exam"
                message={
                  `Are you sure you want to publish "${formData.name}"?\n\n` +
                  `Total subjects: ${totalSelectedSubjects}\n` +
                  `Fully scheduled: ${scheduledCount}\n\n` +
                  "Publishing is permanent. The timetable will become read-only and cannot be reverted to draft."
                }
                type="success"
                confirmText="Publish Exam"
                cancelText="Cancel"
                isLoading={loading}
              />

              <ConfirmModal
                isOpen={showUnsavedConfirm}
                onClose={handleCancelUnsaved}
                onConfirm={handleConfirmUnsaved}
                title="Unsaved Changes"
                message="You have unsaved changes. Are you sure you want to leave without saving?"
                type="warning"
                confirmText="Discard Changes"
                cancelText="Stay Here"
                isLoading={false}
              />

              <form onSubmit={(e) => e.preventDefault()}>
                <div className="create-exam-section">
                  <div className="create-exam-section-header">
                    <span className="create-exam-section-num">1</span>
                    <div>
                      <h3 className="create-exam-section-title">
                        Exam Information
                      </h3>
                      <p className="create-exam-section-subtitle">
                        Enter the basic details for this examination.
                      </p>
                    </div>
                  </div>

                  <div className="create-exam-field-grid">
                    {/* Exam Name */}
                    <motion.div
                      custom={0}
                      initial="hidden"
                      animate="visible"
                      variants={fadeInVariants}
                      className="create-exam-field exam-name-field"
                    >
                      <label className="create-exam-field-label">
                        <FaBookOpen className="create-exam-field-label-icon" />
                        Exam Name{" "}
                        <span className="create-exam-required">*</span>
                      </label>
                      <input
                        type="text"
                        className={`create-exam-field-input ${validationErrors.name ? "is-invalid" : ""}`}
                        name="name"
                        value={formData.name}
                        onChange={handleInputChange}
                        placeholder="e.g. Mid-Term Examination"
                        disabled={loading}
                      />
                      {validationErrors.name ? (
                        <div className="create-exam-field-helper is-error">
                          <FaExclamationTriangle />
                          {validationErrors.name}
                        </div>
                      ) : (
                        <div className="create-exam-field-helper">
                          A clear, descriptive title for this examination.
                        </div>
                      )}
                    </motion.div>

                    {/* Exam Type */}
                    <motion.div
                      custom={1}
                      initial="hidden"
                      animate="visible"
                      variants={fadeInVariants}
                      className="create-exam-field"
                    >
                      <label
                        className="create-exam-field-label"
                        htmlFor="create-exam-type"
                      >
                        <FaLayerGroup className="create-exam-field-label-icon" />
                        Exam Type{" "}
                        <span className="create-exam-required">*</span>
                      </label>
                      <select
                        id="create-exam-type"
                        className="create-exam-field-input"
                        name="exam_type"
                        value={formData.exam_type}
                        onChange={handleInputChange}
                        disabled={loading}
                      >
                        {EXAM_TYPE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <div className="create-exam-field-helper">
                        Currently only Regular examinations can be created.
                      </div>
                    </motion.div>

                    {/* Department Selection */}
                    <motion.div
                      custom={1}
                      initial="hidden"
                      animate="visible"
                      variants={fadeInVariants}
                      className="create-exam-field"
                    >
                      <label className="create-exam-field-label">
                        <FaUniversity className="create-exam-field-label-icon" />
                        Department{" "}
                        <span className="create-exam-required">*</span>
                      </label>
                      {loadingDepartments ? (
                        <div className="create-exam-loading-state">
                          <FaSpinner className="spin" />
                          Loading departments...
                        </div>
                      ) : (
                        <select
                          className={`create-exam-field-input ${validationErrors.department_id ? "is-invalid" : ""}`}
                          name="department_id"
                          value={formData.department_id}
                          onChange={handleInputChange}
                          disabled={loading}
                        >
                          <option value="">Select Department</option>
                          {departments.map((dept) => (
                            <option key={dept._id} value={dept._id}>
                              {dept.name} ({dept.code})
                            </option>
                          ))}
                        </select>
                      )}
                      {validationErrors.department_id ? (
                        <div className="create-exam-field-helper is-error">
                          <FaExclamationTriangle />
                          {validationErrors.department_id}
                        </div>
                      ) : (
                        <div className="create-exam-field-helper">
                          Choose the department offering this course.
                        </div>
                      )}
                    </motion.div>

                    {/* Course Selection */}
                    <motion.div
                      custom={2}
                      initial="hidden"
                      animate="visible"
                      variants={fadeInVariants}
                      className="create-exam-field"
                    >
                      <label className="create-exam-field-label">
                        <FaGraduationCap className="create-exam-field-label-icon" />
                        Course <span className="create-exam-required">*</span>
                      </label>
                      {loadingCourses ? (
                        <div className="create-exam-loading-state">
                          <FaSpinner className="spin" />
                          Loading courses...
                        </div>
                      ) : (
                        <select
                          className={`create-exam-field-input ${validationErrors.course_id ? "is-invalid" : ""}`}
                          name="course_id"
                          value={formData.course_id}
                          onChange={handleInputChange}
                          disabled={loading || !formData.department_id}
                        >
                          <option value="">Select Course</option>
                          {courses.map((course) => (
                            <option key={course._id} value={course._id}>
                              {course.name} ({course.code})
                            </option>
                          ))}
                        </select>
                      )}
                      {validationErrors.course_id ? (
                        <div className="create-exam-field-helper is-error">
                          <FaExclamationTriangle />
                          {validationErrors.course_id}
                        </div>
                      ) : !formData.department_id ? (
                        <div className="create-exam-field-helper is-disabled">
                          Select a department first.
                        </div>
                      ) : courses.length === 0 ? (
                        <div className="create-exam-field-helper">
                          No courses available for the selected department.
                        </div>
                      ) : (
                        <div className="create-exam-field-helper">
                          Choose the course this exam belongs to.
                        </div>
                      )}
                    </motion.div>

                    {/* Semester Selection */}
                    <motion.div
                      custom={3}
                      initial="hidden"
                      animate="visible"
                      variants={fadeInVariants}
                      className="create-exam-field"
                    >
                      <label className="create-exam-field-label">
                        <FaLayerGroup className="create-exam-field-label-icon" />
                        Semester <span className="create-exam-required">*</span>
                      </label>
                      <select
                        className={`create-exam-field-input ${validationErrors.semester ? "is-invalid" : ""}`}
                        name="semester"
                        value={formData.semester}
                        onChange={handleInputChange}
                        disabled={loading || !formData.course_id}
                      >
                        <option value="">Select Semester</option>
                        {selectedCourse &&
                          Array.from(
                            { length: selectedCourse.durationSemesters },
                            (_, i) => i + 1,
                          ).map((sem) => (
                            <option key={sem} value={sem}>
                              Semester {sem}
                            </option>
                          ))}
                      </select>
                      {validationErrors.semester ? (
                        <div className="create-exam-field-helper is-error">
                          <FaExclamationTriangle />
                          {validationErrors.semester}
                        </div>
                      ) : !formData.course_id ? (
                        <div className="create-exam-field-helper is-disabled">
                          Select a course first.
                        </div>
                      ) : selectedCourse &&
                        selectedCourse.durationSemesters === 0 ? (
                        <div className="create-exam-field-helper">
                          No semesters configured for this course.
                        </div>
                      ) : (
                        <div className="create-exam-field-helper">
                          Select the semester for this exam.
                        </div>
                      )}
                    </motion.div>

                    {/* Academic Year */}
                    <motion.div
                      custom={4}
                      initial="hidden"
                      animate="visible"
                      variants={fadeInVariants}
                      className="create-exam-field"
                    >
                      <label className="create-exam-field-label">
                        <FaCalendarAlt className="create-exam-field-label-icon" />
                        Academic Year{" "}
                        <span className="create-exam-required">*</span>
                      </label>
                      <input
                        type="text"
                        className={`create-exam-field-input ${validationErrors.academicYear ? "is-invalid" : ""}`}
                        name="academicYear"
                        value={formData.academicYear}
                        onChange={handleInputChange}
                        placeholder="e.g. 2026-27"
                        disabled={loading}
                      />
                      {validationErrors.academicYear ? (
                        <div className="create-exam-field-helper is-error">
                          <FaExclamationTriangle />
                          {validationErrors.academicYear}
                        </div>
                      ) : (
                        <div className="create-exam-field-helper">
                          Use the academic year format, e.g. 2026-27.
                        </div>
                      )}
                    </motion.div>
                  </div>
                </div>

                {/* Subject Selection */}
                <motion.div
                  custom={5}
                  initial="hidden"
                  animate="visible"
                  variants={fadeInVariants}
                  className="field-group"
                >
                  <label className="field-label">Subjects *</label>
                  {!formData.course_id || !formData.semester ? (
                    <div className="alert-edx alert-edx-info">
                      <FaInfoCircle />
                      Please select a department, course, and semester first to
                      load available subjects.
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
                          <div
                            className="text-center py-3"
                            style={{ color: "var(--edx-slate-600)" }}
                          >
                            <FaSpinner className="spin me-2" />
                            Loading regular subjects...
                          </div>
                        ) : subjects.length === 0 ? (
                          <div className="alert-edx alert-edx-info">
                            <FaInfoCircle />
                            No regular subjects belong to Semester {formData.semester}.
                          </div>
                        ) : (
                          <div className="subject-list">
                            {subjects.map((subject) => {
                              const isSelected = formData.subjects.includes(
                                subject._id,
                              );
                              const subKey = String(subject._id);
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
                                  onClick={() => toggleSubject(subject._id)}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={() => toggleSubject(subject._id)}
                                    disabled={loading}
                                    onClick={(e) => e.stopPropagation()}
                                  />
                                  <div className="subject-item-icon">
                                    <FaBook />
                                  </div>
                                  <div className="subject-main">
                                    <div className="subject-top-row">
                                      <div>
                                        <span className="subject-name">
                                          {subject.name}
                                        </span>
                                        <span className="pill pill-slate ms-2">
                                          {subject.code}
                                        </span>
                                        <span className="pill pill-cyan ms-1">
                                          REGULAR
                                        </span>
                                        {activeTypeLabel && (
                                          <span className="pill pill-slate ms-1">
                                            {activeTypeLabel}
                                          </span>
                                        )}
                                      </div>
                                      <span className="subject-credits">
                                        <FaAward />
                                        {subject.credits} credits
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
                            <div
                              className="text-center py-3"
                              style={{ color: "var(--edx-slate-600)" }}
                            >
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
                                const isSelected = formData.subjects.includes(
                                  subject._id,
                                );
                                const subKey = String(subject._id);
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
                                    onClick={() => toggleSubject(subject._id)}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={isSelected}
                                      onChange={() => toggleSubject(subject._id)}
                                      disabled={loading}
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
                                          <span className="subject-name">
                                            {subject.name}
                                          </span>
                                          <span className="pill pill-slate ms-2">
                                            {subject.code}
                                          </span>
                                          <span className="pill pill-warning ms-1">
                                            BACKLOG (Sem {subject.originalSemester || subject.semester})
                                          </span>
                                          {activeTypeLabel && (
                                            <span className="pill pill-slate ms-1">
                                              {activeTypeLabel}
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
                                            <FaAward />
                                            {subject.credits || 0} credits
                                          </span>
                                        </div>
                                      </div>
                                      {isSelected && (
                                        <ExamSubjectTypeConfig
                                          subjectId={subKey}
                                          config={subjectConfigs[subKey]}
                                          errors={subjectConfigErrors[subKey]}
                                          disabled={loading}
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
                    <div className="field-feedback">
                      {validationErrors.subjects}
                    </div>
                  )}
                </motion.div>

                {/* Publish error banner */}
                {publishError && (
                  <div className="schedule-publish-error danger">
                    <FaExclamationTriangle />
                    <div>
                      <strong>{publishError.errorCode || "Error"}</strong>
                      <span>{publishError.message}</span>
                    </div>
                  </div>
                )}

                {/* Subject-wise Schedule */}
                <AnimatePresence>
                  {formData.subjects.length > 0 && (
                    <motion.div
                      className="schedule-section"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.4, ease: "easeOut" }}
                    >
                      <h5 className="schedule-section-title">
                        <FaCalendarAlt />
                        Subject-wise Schedule
                      </h5>
                      <div className="schedule-info">
                        <FaInfoCircle />
                        {scheduledCount} of {totalSelectedSubjects} subjects
                        scheduled.
                      </div>

                      {(isPublished || isAlreadyPublished) && (
                        <div
                          className="schedule-readiness is-published mb-3"
                          role="status"
                          style={{
                            background: "var(--edx-green-50, #e5f6ee)",
                            color: "var(--edx-green-600, #1f8a5f)",
                            border: "1px solid rgba(42, 168, 118, 0.3)",
                            borderRadius: "10px",
                            padding: "0.85rem 1.1rem",
                            display: "flex",
                            alignItems: "center",
                            gap: "0.6rem",
                            fontWeight: 600,
                          }}
                        >
                          <FaCheckCircle />
                          <span>Exam Timetable is already published</span>
                        </div>
                      )}

                      <ExamTimetableTable
                        rows={scheduleRows}
                        readOnly={isPublished || isAlreadyPublished}
                        onRowChange={handleRowChange}
                        validationErrors={rowValidationErrors}
                        statusAnnouncement=""
                      />

                      {!allScheduled && !isPublished && !isAlreadyPublished && (
                        <div
                          className="schedule-readiness is-pending"
                          role="status"
                        >
                          <FaExclamationTriangle />
                          <span>
                            {scheduledCount} of {totalSelectedSubjects} subjects
                            scheduled. Complete scheduling before publishing.
                          </span>
                        </div>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Actions */}
                <div className="form-actions">
                  <div className="actions-left">
                    <button
                      type="button"
                      className="btn-edx-outline"
                      onClick={handleCancelClick}
                      disabled={loading}
                    >
                      <FaArrowLeft />
                      Cancel
                    </button>
                  </div>

                  <div className="actions-right">
                    <button
                      type="button"
                      className="btn-edx-draft"
                      onClick={handleSaveAsDraft}
                      disabled={loading || isPublished || isAlreadyPublished}
                    >
                      {loading ? (
                        <>
                          <FaSpinner className="spin" />
                          Creating...
                        </>
                      ) : (
                        <>
                          <FaSave />
                          Save as Draft
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      className="btn-edx-publish"
                      onClick={handlePublishClick}
                      disabled={
                        loading ||
                        isPublished ||
                        isAlreadyPublished ||
                        !allScheduled ||
                        scheduleRows.length === 0
                      }
                      title={
                        isPublished || isAlreadyPublished
                          ? "Exam Timetable is already published"
                          : undefined
                      }
                    >
                      {loading ? (
                        <>
                          <FaSpinner className="spin" />
                          Publishing...
                        </>
                      ) : isPublished || isAlreadyPublished ? (
                        <>
                          <FaCheckCircle />
                          Published
                        </>
                      ) : (
                        <>
                          <FaBullhorn />
                          Publish
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </motion.div>
        </div>
      </div>
    </div>
  );
}
