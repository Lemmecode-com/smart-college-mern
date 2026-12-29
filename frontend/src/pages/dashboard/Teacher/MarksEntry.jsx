import { useContext, useEffect, useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { AuthContext } from "../../../auth/AuthContext";
import api from "../../../api/axios";
import { getExams } from "../../../api/exam";
import { getStudentRoster, saveMarks } from "../../../api/marks";
import Loading from "../../../components/Loading";
import Breadcrumb from "../../../components/Breadcrumb";
import PageHeader from "../../../components/PageHeader";
import ApiError from "../../../components/ApiError";
import { toast } from "react-toastify";
import { logger } from "../../../utils/logger";
import {
  formatExamType,
  formatConfiguredSubjectType,
  deriveExamSubjectTypeLabel,
} from "../../../utils/examTimetable.util";

import {
  FaBookOpen,
  FaLayerGroup,
  FaGraduationCap,
  FaEdit,
  FaArrowLeft,
  FaSave,
  FaUsers,
  FaSpinner,
  FaCheckCircle,
  FaInfoCircle,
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
};

const styles = `
.marks-entry {
  --me-bg: #f4f7fa;
  --me-navy-950: #06192c;
  --me-navy-900: #0c2b47;
  --me-navy-800: #123a5e;
  --me-navy-700: #1a4a73;
  --me-cyan-600: #0e93ab;
  --me-cyan-500: #17aecb;
  --me-cyan-50: #e7f7fa;
  --me-amber-600: #b6790d;
  --me-amber-500: #e8a531;
  --me-amber-50: #fdf1de;
  --me-green-600: #1f8a5f;
  --me-green-500: #2aa876;
  --me-green-50: #e5f6ee;
  --me-red-500: #e5484d;
  --me-red-50: #fdecec;
  --me-slate-900: #1d2733;
  --me-slate-600: #55677c;
  --me-slate-400: #8695a7;
  --me-slate-200: #dfe6ec;
  --me-slate-100: #eef2f6;

  background: var(--me-bg);
  min-height: 100%;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  color: var(--me-slate-900);
}

.marks-entry .marks-page-header {
  margin: 0 0 1.25rem !important;
}
.marks-entry .marks-page-back {
  min-height: 44px;
  padding: 0.6rem 1rem;
  border: 1px solid rgba(255, 255, 255, 0.3);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  font-size: 0.9rem;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.2s ease, transform 0.2s ease;
}
.marks-entry .marks-page-back:hover {
  transform: translateY(-1px);
  background: rgba(255, 255, 255, 0.2);
}
.marks-entry .marks-page-back:focus-visible {
  outline: 3px solid #7dd3fc;
  outline-offset: 3px;
}
.marks-entry .me-card {
  background: #fff;
  border-radius: 16px;
  border: 1px solid var(--me-slate-200);
  box-shadow: 0 6px 22px rgba(12, 43, 71, 0.07);
  overflow: hidden;
}
.marks-entry .me-card-body { padding: 1.75rem; }
.marks-entry .selection-field {
  height: 100%;
  padding: 1rem;
  border: 1px solid var(--me-slate-200);
  border-radius: 13px;
  background: #fff;
}
.marks-entry .selection-field .form-label {
  display: block;
  margin-bottom: 0.55rem;
  color: var(--me-navy-900);
  font-size: 0.9rem;
  font-weight: 700;
}
.marks-entry .selection-field .form-select {
  min-height: 46px;
  background-color: #fbfcfd;
  color: var(--me-slate-900);
  font-weight: 550;
}
.marks-entry .selection-field .form-select:disabled {
  border-color: #e2e8ee;
  background-color: #f1f4f7;
  color: #7b8998;
  opacity: 1;
  cursor: not-allowed;
}
.marks-entry .selection-help {
  display: block;
  margin-top: 0.55rem;
  color: var(--me-slate-600);
  font-size: 0.8rem;
  line-height: 1.45;
}

.marks-entry .form-label {
  font-weight: 600;
  color: var(--me-slate-900);
  margin-bottom: 0.4rem;
  font-size: 0.88rem;
}
.marks-entry .form-select,
.marks-entry .form-input {
  border: 1px solid var(--me-slate-200);
  border-radius: 10px;
  padding: 0.65rem 1rem;
  font-size: 0.92rem;
  width: 100%;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.marks-entry .form-select:focus,
.marks-entry .form-input:focus {
  outline: none;
  border-color: var(--me-cyan-500);
  box-shadow: 0 0 0 3px rgba(23, 174, 203, 0.12);
}

.marks-entry .table-card {
  border: 1px solid var(--me-slate-100);
  border-radius: 12px;
  overflow: hidden;
}
.marks-entry table { margin-bottom: 0; }
.marks-entry thead th {
  background: var(--me-slate-100);
  color: var(--me-navy-900);
  font-weight: 600;
  font-size: 0.82rem;
  border-bottom: 2px solid var(--me-cyan-500) !important;
  padding: 0.8rem 1rem;
  white-space: nowrap;
}
.marks-entry tbody td {
  padding: 0.75rem 1rem;
  vertical-align: middle;
  border-bottom: 1px solid var(--me-slate-100);
  font-size: 0.88rem;
}
.marks-entry tbody tr { transition: background 0.12s ease; }
.marks-entry tbody tr:hover { background: var(--me-cyan-50); }
.marks-entry tbody tr:last-child td { border-bottom: none; }

.marks-entry .btn-me-primary {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  background: linear-gradient(135deg, var(--me-navy-900), var(--me-navy-700));
  color: #fff;
  border: none;
  border-radius: 10px;
  padding: 0.65rem 1.4rem;
  font-weight: 600;
  font-size: 0.92rem;
  cursor: pointer;
  transition: transform 0.15s ease, box-shadow 0.15s ease, background 0.15s ease;
  box-shadow: 0 2px 6px rgba(12, 43, 71, 0.18);
}
.marks-entry .btn-me-primary:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: 0 8px 18px rgba(23, 174, 203, 0.28);
  background: linear-gradient(135deg, var(--me-navy-800), var(--me-cyan-600));
}
.marks-entry .btn-me-primary:disabled {
  opacity: 0.6;
  cursor: not-allowed;
  transform: none;
  box-shadow: none;
}
.marks-entry .btn-me-success {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  background: linear-gradient(135deg, var(--me-green-600), #27ae60) !important;
  color: #fff !important;
  border: none;
  border-radius: 10px;
  padding: 0.65rem 1.4rem;
  font-weight: 600;
  font-size: 0.92rem;
  box-shadow: 0 2px 6px rgba(39, 174, 96, 0.25);
  cursor: default;
}
.marks-entry .btn-me-success:disabled {
  opacity: 0.92 !important;
  cursor: not-allowed;
  transform: none;
  box-shadow: none;
}
@keyframes me-spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
.marks-entry .me-spin {
  animation: me-spin 0.9s linear infinite;
}

.marks-entry .btn-me-outline {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  background: #fff;
  color: var(--me-navy-800);
  border: 1px solid var(--me-slate-200);
  border-radius: 10px;
  padding: 0.65rem 1.4rem;
  font-weight: 600;
  font-size: 0.92rem;
  cursor: pointer;
  transition: all 0.15s ease;
}
.marks-entry .btn-me-outline:hover {
  border-color: var(--me-navy-700);
  background: var(--me-slate-100);
}

.marks-entry .alert-me {
  display: flex;
  align-items: flex-start;
  gap: 0.6rem;
  border-radius: 10px;
  padding: 0.85rem 1rem;
  font-size: 0.88rem;
  border: 1px solid transparent;
}
.marks-entry .alert-me-warning { background: var(--me-amber-50); color: var(--me-amber-600); border-color: rgba(232, 165, 49, 0.3); }
.marks-entry .alert-me-info {
  align-items: center;
  padding: 1rem 1.1rem;
  border-color: #d3e8ef;
  background: linear-gradient(135deg, #f3fafc 0%, #eaf5f8 100%);
  color: #285768;
  box-shadow: 0 3px 10px rgba(12, 43, 71, 0.035);
}
.marks-entry .alert-me-info svg {
  margin-top: 0;
  color: #17718b;
}
.marks-entry .alert-me-danger { background: var(--me-red-50); color: var(--me-red-500); border-color: rgba(229, 72, 77, 0.25); }
.marks-entry .alert-me svg { margin-top: 0.15rem; flex-shrink: 0; }

.marks-entry .badge-me {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.32rem 0.75rem;
  border-radius: 999px;
  font-size: 0.8rem;
  font-weight: 600;
  white-space: nowrap;
}
.marks-entry .badge-theory { background: rgba(12, 43, 71, 0.08); color: var(--me-navy-800); }
.marks-entry .badge-practical { background: var(--me-cyan-50); color: var(--me-cyan-600); }
.marks-entry .badge-composite { background: var(--me-amber-50); color: var(--me-amber-600); }
.marks-entry .badge-default { background: var(--me-slate-100); color: var(--me-slate-600); }
.marks-entry .badge-pass { background: var(--me-green-50); color: var(--me-green-600); }
.marks-entry .badge-fail { background: var(--me-red-50); color: var(--me-red-500); }
.marks-entry .badge-incomplete { background: var(--me-amber-50); color: var(--me-amber-600); }

@media (max-width: 640px) {
  .marks-entry .me-card-body { padding: 1.25rem; }
  .marks-entry .btn-me-primary,
  .marks-entry .btn-me-outline { width: 100%; justify-content: center; }
}
@media (max-width: 767px) {
  .marks-entry {
    padding-right: 1rem !important;
    padding-left: 1rem !important;
  }
  .marks-entry .selection-field {
    padding: 0.9rem;
  }
}
`;

export default function MarksEntry() {
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();

  if (!user) return <Navigate to="/login" />;

  const isHOD = user?.role === "HOD";
  const dashboardPath = isHOD ? "/hod/dashboard" : "/teacher/dashboard";
  const dashboardLabel = isHOD ? "HOD Dashboard" : "Teacher Dashboard";

  const [exams, setExams] = useState([]);
  const [selectedExamId, setSelectedExamId] = useState("");
  const [selectedSubjectId, setSelectedSubjectId] = useState("");
  const [roster, setRoster] = useState(null);
  const [loadingExams, setLoadingExams] = useState(true);
  const [loadingRoster, setLoadingRoster] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [error, setError] = useState(null);
  const [saveError, setSaveError] = useState(null);

  const [marksMap, setMarksMap] = useState({});

  // Synchronous mutex to prevent duplicate clicks / API calls before React re-render
  const isSavingRef = useRef(false);

  // Monotonic token so a late/in-flight roster response cannot overwrite a
  // newer selection. Incremented on every new loadRoster call and on resets.
  const rosterRequestRef = useRef(0);

  useEffect(() => {
    const fetchExams = async () => {
      try {
        setLoadingExams(true);
        const data = await getExams({ status: "PUBLISHED" });
        const rawList = Array.isArray(data) ? data : data?.data || [];
        const examsList = rawList.filter((exam) => exam.status === "PUBLISHED");
        setExams(examsList);
      } catch (err) {
        logger.error("Error fetching exams:", err);
        setError("Failed to load exams. Please try again.");
      } finally {
        setLoadingExams(false);
      }
    };
    fetchExams();
  }, []);

  const selectedExam = exams.find((e) => String(e._id) === String(selectedExamId));
  const subjects = selectedExam?.subjects || [];
  const isMarksEntryLocked = roster?.canEnterMarks === false;

  const getTimingLockMessage = () => {
    if (!roster || roster.canEnterMarks !== false) return null;
    const w = roster.scheduleWindow || {};
    const dateStr = w.examDate
      ? new Date(w.examDate).toLocaleDateString("en-GB")
      : null;
    const timeStr =
      w.startTime && w.endTime ? `${w.startTime}–${w.endTime}` : null;
    const slotInfo = [dateStr, timeStr].filter(Boolean).join(" • ");

    if (roster.timingStatus === "ONGOING") {
      return `Exam is currently ongoing${slotInfo ? ` (${slotInfo})` : ""}. Marks entry is locked until the exam ends.`;
    }
    if (roster.timingStatus === "UPCOMING") {
      return `Exam has not started yet${slotInfo ? ` (${slotInfo})` : ""}. Marks entry opens after the exam ends.`;
    }
    return "Marks entry is locked until the exam timetable is published and this subject is scheduled.";
  };
  const timingLockMessage = getTimingLockMessage();

  const getSubjectBadgeClass = (type) => {
    const variants = {
      THEORY: "badge-theory",
      PRACTICAL: "badge-practical",
      COMPOSITE: "badge-composite",
    };
    return `badge-me ${variants[type] || "badge-default"}`;
  };

  const handleExamChange = (e) => {
    const examId = e.target.value;
    rosterRequestRef.current += 1;
    isSavingRef.current = false;
    setSelectedExamId(examId);
    setSelectedSubjectId("");
    setRoster(null);
    setLoadingRoster(false);
    setSaving(false);
    setSaveSuccess(false);
    setHasUnsavedChanges(false);
    setMarksMap({});
    setError(null);
    setSaveError(null);
  };

  const loadRoster = async (examId, subjectId, options = {}) => {
    const { showSpinner = true, surfaceError = true } = options;

    if (!examId || !subjectId) {
      setRoster(null);
      return;
    }

    const requestId = ++rosterRequestRef.current;

    try {
      if (showSpinner) setLoadingRoster(true);
      if (surfaceError) setError(null);

      const data = await getStudentRoster({ examId, subjectId });
      if (requestId !== rosterRequestRef.current) return;

      const rosterData = data?.data || data;
      setRoster(rosterData);

      const rosterComponents = Array.isArray(rosterData?.markComponents)
        ? rosterData.markComponents
        : [];
      const initialMarks = {};
      for (const entry of rosterData?.roster || []) {
        const compEntryMap = {};
        if (rosterComponents.length > 0) {
          const existingCompMap = new Map(
            (entry.marks?.componentMarks || []).map((c) => [c.key, c.marks]),
          );
          for (const comp of rosterComponents) {
            compEntryMap[comp.key] = existingCompMap.has(comp.key)
              ? (existingCompMap.get(comp.key) ?? "")
              : "";
          }
        }
        initialMarks[String(entry.studentId)] = {
          internalMarks: entry.marks?.internalMarks ?? "",
          externalMarks: entry.marks?.externalMarks ?? "",
          componentMarks: compEntryMap,
        };
      }
      setMarksMap(initialMarks);
      setHasUnsavedChanges(false);
      setSaveSuccess(false);
    } catch (err) {
      if (requestId !== rosterRequestRef.current) return;

      const message = err.response?.data?.message || "Failed to load student roster.";
      if (surfaceError) {
        setError(message);
        setRoster(null);
      } else {
        setSaveError(message);
      }
      logger.error("Error fetching roster:", err);
    } finally {
      if (showSpinner && requestId === rosterRequestRef.current) {
        setLoadingRoster(false);
      }
    }
  };

  const handleBackClick = () => {
    navigate(dashboardPath);
  };

  const handleSubjectChange = async (e) => {
    const subjectId = e.target.value;
    isSavingRef.current = false;
    setSelectedSubjectId(subjectId);
    setMarksMap({});
    setSaving(false);
    setSaveSuccess(false);
    setHasUnsavedChanges(false);
    setSaveError(null);

    if (!subjectId || !selectedExamId) {
      rosterRequestRef.current += 1;
      setRoster(null);
      setLoadingRoster(false);
      return;
    }

    await loadRoster(selectedExamId, subjectId);
  };

  const handleMarksChange = (studentId, field, value) => {
    setMarksMap((prev) => ({
      ...prev,
      [String(studentId)]: {
        ...prev[String(studentId)],
        [field]: value,
      },
    }));
    setHasUnsavedChanges(true);
    setSaveSuccess(false);
    setSaveError(null);
  };

  const handleComponentMarkChange = (studentId, compKey, value) => {
    setMarksMap((prev) => {
      const current = prev[String(studentId)] || {};
      return {
        ...prev,
        [String(studentId)]: {
          ...current,
          componentMarks: {
            ...(current.componentMarks || {}),
            [compKey]: value,
          },
        },
      };
    });
    setHasUnsavedChanges(true);
    setSaveSuccess(false);
    setSaveError(null);
  };

  const handleSave = async () => {
    // 1. Synchronous mutex: drop any duplicate/concurrent clicks immediately
    if (isSavingRef.current || saving) {
      return;
    }

    if (!selectedExamId || !selectedSubjectId) {
      toast.warning("Please select an exam and subject first.");
      return;
    }

    if (!roster?.roster || roster.roster.length === 0) {
      toast.warning("No students available to save marks for.");
      return;
    }

    if (isMarksEntryLocked) {
      toast.error(timingLockMessage || "Marks entry is locked for this exam.");
      return;
    }

    const customComponents = Array.isArray(roster.markComponents)
      ? roster.markComponents
      : [];
    const hasCustomComponents = customComponents.length > 0;

    // Client-side marks bounds validation against snapshot max marks
    for (const entry of roster.roster) {
      const studentMarks = marksMap[String(entry.studentId)] || {};
      if (hasCustomComponents) {
        const compMarksObj = studentMarks.componentMarks || {};
        for (const comp of customComponents) {
          const rawVal = compMarksObj[comp.key];
          if (rawVal !== "" && rawVal !== null && rawVal !== undefined) {
            const val = Number(rawVal);
            if (isNaN(val) || val < 0) {
              toast.error(`Invalid ${comp.label} marks for ${entry.fullName}`);
              return;
            }
            if (val > comp.maxMarks) {
              toast.error(
                `${comp.label} marks for ${entry.fullName} cannot exceed maximum (${comp.maxMarks})`,
              );
              return;
            }
          }
        }
        continue;
      }

      if (
        studentMarks.internalMarks !== "" &&
        studentMarks.internalMarks !== null &&
        studentMarks.internalMarks !== undefined
      ) {
        const val = Number(studentMarks.internalMarks);
        if (isNaN(val) || val < 0) {
          toast.error(`Invalid internal marks for ${entry.fullName}`);
          return;
        }
        if (
          roster.internalMaxMarks !== undefined &&
          roster.internalMaxMarks !== null &&
          val > roster.internalMaxMarks
        ) {
          toast.error(
            `Internal marks for ${entry.fullName} cannot exceed maximum (${roster.internalMaxMarks})`,
          );
          return;
        }
      }
      if (
        studentMarks.externalMarks !== "" &&
        studentMarks.externalMarks !== null &&
        studentMarks.externalMarks !== undefined
      ) {
        const val = Number(studentMarks.externalMarks);
        if (isNaN(val) || val < 0) {
          toast.error(`Invalid external marks for ${entry.fullName}`);
          return;
        }
        if (
          roster.externalMaxMarks !== undefined &&
          roster.externalMaxMarks !== null &&
          val > roster.externalMaxMarks
        ) {
          toast.error(
            `External marks for ${entry.fullName} cannot exceed maximum (${roster.externalMaxMarks})`,
          );
          return;
        }
      }
    }

    const marksPayload = [];
    for (const entry of roster.roster) {
      const studentMarks = marksMap[String(entry.studentId)] || {};
      if (hasCustomComponents) {
        const compMarksObj = studentMarks.componentMarks || {};
        marksPayload.push({
          studentId: entry.studentId,
          componentMarks: customComponents.map((comp) => {
            const rawVal = compMarksObj[comp.key];
            return {
              key: comp.key,
              marks:
                rawVal !== "" && rawVal !== null && rawVal !== undefined
                  ? Number(rawVal)
                  : null,
            };
          }),
        });
      } else {
        marksPayload.push({
          studentId: entry.studentId,
          internalMarks:
            studentMarks.internalMarks !== "" &&
            studentMarks.internalMarks !== null &&
            studentMarks.internalMarks !== undefined
              ? Number(studentMarks.internalMarks)
              : null,
          externalMarks:
            studentMarks.externalMarks !== "" &&
            studentMarks.externalMarks !== null &&
            studentMarks.externalMarks !== undefined
              ? Number(studentMarks.externalMarks)
              : null,
        });
      }
    }

    try {
      isSavingRef.current = true;
      setSaving(true);
      setSaveError(null);
      setSaveSuccess(false);

      await saveMarks({
        examId: selectedExamId,
        subjectId: selectedSubjectId,
        marks: marksPayload,
      });

      // Re-fetch so server-derived values (Total, Status, markedCount) are
      // refreshed immediately. The table stays visible while this runs.
      await loadRoster(selectedExamId, selectedSubjectId, {
        showSpinner: false,
        surfaceError: false,
      });

      setSaveSuccess(true);
      setHasUnsavedChanges(false);
      toast.success("Marks saved successfully");
    } catch (err) {
      const message = err.response?.data?.message || "Failed to save marks.";
      setSaveError(message);
      toast.error(message);
      setSaveSuccess(false);
      logger.error("Error saving marks:", err);
    } finally {
      isSavingRef.current = false;
      setSaving(false);
    }
  };

  if (error) {
    return (
      <div className="marks-entry container-fluid px-4 pb-4 pt-2">
        <style>{styles}</style>
        <Breadcrumb items={[{ label: dashboardLabel, path: dashboardPath }, { label: "Marks Entry" }]} />
        <div className="fallback-wrap" style={{ maxWidth: 560, margin: "2rem auto" }}>
          <div className="alert-me alert-me-danger mb-3">
            <FaEdit />
            {error}
          </div>
          <button className="btn-me-outline" onClick={() => navigate(dashboardPath)}>
            <FaArrowLeft />
            Back to Dashboard
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="marks-entry container-fluid px-4 pb-4 pt-2">
      <style>{styles}</style>

      <Breadcrumb items={[{ label: dashboardLabel, path: dashboardPath }, { label: "Marks Entry" }]} />

      <PageHeader
        icon={FaEdit}
        title="Marks Entry"
        subtitle="Select an exam and subject to enter student marks."
        className="marks-page-header"
        actions={
          <button
            type="button"
            className="marks-page-back"
            onClick={handleBackClick}
          >
            <FaArrowLeft />
            Back
          </button>
        }
      />

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="me-card"
      >
        <div className="me-card-body">
          <div className="row g-3 mb-4">
            <div className="col-md-6">
              <div className="selection-field">
                <label className="form-label" htmlFor="marks-exam-select">
                  Exam
                </label>
                <select
                  id="marks-exam-select"
                  className="form-select"
                  value={selectedExamId}
                  onChange={handleExamChange}
                  disabled={loadingExams}
                >
                  <option value="">Select Exam</option>
                  {exams.map((exam) => {
                    const examTypeLabel = formatExamType(exam.exam_type);
                    const subjectTypeLabel = deriveExamSubjectTypeLabel(
                      exam.subjects,
                    );
                    return (
                      <option key={exam._id} value={exam._id}>
                        {exam.name} ({exam.academicYear}) [{examTypeLabel}]
                        {subjectTypeLabel ? ` [${subjectTypeLabel}]` : ""}
                      </option>
                    );
                  })}
                </select>
                <small className="selection-help">
                  Only published exams are available for marks entry.
                </small>
                {!loadingExams && exams.length === 0 && (
                  <div className="alert alert-info py-2 px-3 mt-2 mb-0">
                    No published exams found for your assigned subjects.
                  </div>
                )}
              </div>
            </div>
            <div className="col-md-6">
              <div className="selection-field">
                <label className="form-label" htmlFor="marks-subject-select">
                  Subject
                </label>
                <select
                  id="marks-subject-select"
                  className="form-select"
                  value={selectedSubjectId}
                  onChange={handleSubjectChange}
                  disabled={!selectedExamId || loadingRoster}
                >
                  <option value="">Select Subject</option>
                  {subjects.map((sub) => {
                    const subjectId = sub.subject?._id || sub.subject;
                    const subjectName = sub.subject?.name || sub.subject;
                    const subjectTypeLabel = formatConfiguredSubjectType(
                      sub.subjectType || sub.subject?.subjectType,
                    );
                    const isBacklog = sub.category === "BACKLOG";
                    const originalSem = sub.originalSemester;
                    return (
                      <option key={subjectId} value={subjectId}>
                        {subjectName}
                        {subjectTypeLabel ? ` [${subjectTypeLabel}]` : ""}
                        {isBacklog ? ` — BACKLOG (Sem ${originalSem})` : ""}
                      </option>
                    );
                  })}
                </select>
                <small className="selection-help">
                  Choose a subject from the selected exam.
                </small>
              </div>
            </div>
          </div>

          {selectedExam && selectedSubjectId && (
            <div className="d-flex flex-wrap gap-3 mb-3">
              <span className="badge-me" style={{ background: "var(--me-slate-100)", color: "var(--me-slate-600)" }}>
                <FaBookOpen />
                {selectedExam.course_id?.name || "N/A"}
              </span>
              <span className="badge-me" style={{ background: "var(--me-cyan-50)", color: "var(--me-cyan-600)" }}>
                <FaGraduationCap />
                Semester {selectedExam.semester}
              </span>
              <span className="badge-me" style={{ background: "var(--me-slate-100)", color: "var(--me-navy-800)" }}>
                {formatExamType(selectedExam.exam_type)}
              </span>
              {deriveExamSubjectTypeLabel(selectedExam.subjects) && (
                <span className="badge-me" style={{ background: "var(--me-cyan-50)", color: "var(--me-cyan-600)" }}>
                  {deriveExamSubjectTypeLabel(selectedExam.subjects)}
                </span>
              )}
              {(() => {
                const activeSub = subjects.find(
                  (s) => String(s.subject?._id || s.subject) === String(selectedSubjectId),
                );
                if (activeSub?.category === "BACKLOG" || roster?.category === "BACKLOG") {
                  const origSem = activeSub?.originalSemester ?? roster?.originalSemester;
                  return (
                    <span
                      className="badge-me"
                      style={{
                        background: "var(--me-amber-50)",
                        color: "var(--me-amber-600)",
                        border: "1px solid rgba(232, 165, 49, 0.4)",
                        fontWeight: 700,
                      }}
                    >
                      BACKLOG — Original Semester: {origSem}
                    </span>
                  );
                }
                return null;
              })()}
              {roster && (
                <>
                  <span className="badge-me" style={{ background: "var(--me-green-50)", color: "var(--me-green-600)" }}>
                    <FaUsers />
                    {roster.totalStudents} Students
                  </span>
                  <span className="badge-me" style={{ background: "var(--me-amber-50)", color: "var(--me-amber-600)" }}>
                    {roster.markedCount} Marked
                  </span>
                </>
              )}
            </div>
          )}

          {saveError && (
            <div className="alert-me alert-me-danger mb-3">
              <FaEdit />
              {saveError}
            </div>
          )}

          {isMarksEntryLocked && timingLockMessage && (
            <div className="alert-me alert-me-warning mb-3" role="alert">
              <FaInfoCircle />
              <span>{timingLockMessage}</span>
            </div>
          )}

          {loadingRoster ? (
            <Loading message="Loading student roster..." />
          ) : roster && roster.roster && roster.roster.length > 0 ? (
            <>
              <div className="table-card table-responsive">
                <table className="table">
                   <thead>
                      <tr>
                        <th>Sr. No.</th>
                        <th>Student Name</th>
                        <th>Enrollment No.</th>
                        {Array.isArray(roster.markComponents) && roster.markComponents.length > 0 ? (
                          roster.markComponents.map((comp) => (
                            <th key={comp.key}>
                              {comp.label}
                              <div style={{ fontSize: "0.7rem", fontWeight: 500, color: "var(--me-slate-400)" }}>
                                Max {comp.maxMarks} ({comp.bucket === "EXTERNAL" ? "Ext" : "Int"})
                              </div>
                            </th>
                          ))
                        ) : (
                          <>
                            <th>Internal Marks</th>
                            {(roster.subjectType === "THEORY" || roster.subjectType === "COMPOSITE") && (
                              <th>External Marks</th>
                            )}
                          </>
                        )}
                        <th>Total</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                  <tbody>
                    {roster.roster.map((entry, index) => {
                      const hasCustomComponents =
                        Array.isArray(roster.markComponents) && roster.markComponents.length > 0;
                      return (
                        <tr key={entry.studentId}>
                          <td>{index + 1}</td>
                          <td>{entry.fullName}</td>
                          <td>{entry.enrollmentNumber || entry.rollNumber || "N/A"}</td>
                          {hasCustomComponents ? (
                            roster.markComponents.map((comp) => (
                              <td key={comp.key}>
                                <input
                                  type="number"
                                  className="form-input"
                                  style={{ maxWidth: 110 }}
                                  min="0"
                                  max={comp.maxMarks ?? undefined}
                                  placeholder={`Max ${comp.maxMarks}`}
                                  aria-label={`${comp.label} for ${entry.fullName}`}
                                  value={
                                    marksMap[String(entry.studentId)]?.componentMarks?.[comp.key] ?? ""
                                  }
                                  disabled={saving || isMarksEntryLocked}
                                  onChange={(e) =>
                                    handleComponentMarkChange(
                                      entry.studentId,
                                      comp.key,
                                      e.target.value,
                                    )
                                  }
                                />
                              </td>
                            ))
                          ) : (
                            <>
                              <td>
                                <input
                                  type="number"
                                  className="form-input"
                                  style={{ maxWidth: 120 }}
                                  min="0"
                                  max={roster.internalMaxMarks ?? undefined}
                                  placeholder={roster.internalMaxMarks !== undefined ? `Max ${roster.internalMaxMarks}` : "0"}
                                  value={marksMap[String(entry.studentId)]?.internalMarks ?? ""}
                                  disabled={saving || isMarksEntryLocked}
                                  onChange={(e) =>
                                    handleMarksChange(entry.studentId, "internalMarks", e.target.value)
                                  }
                                />
                              </td>
                              {(roster.subjectType === "THEORY" || roster.subjectType === "COMPOSITE") && (
                                <td>
                                  <input
                                    type="number"
                                    className="form-input"
                                    style={{ maxWidth: 120 }}
                                    min="0"
                                    max={roster.externalMaxMarks ?? undefined}
                                    placeholder={roster.externalMaxMarks !== undefined ? `Max ${roster.externalMaxMarks}` : "0"}
                                    value={marksMap[String(entry.studentId)]?.externalMarks ?? ""}
                                    disabled={saving || isMarksEntryLocked}
                                    onChange={(e) =>
                                      handleMarksChange(entry.studentId, "externalMarks", e.target.value)
                                    }
                                  />
                                </td>
                              )}
                            </>
                          )}
                          <td>
                            {entry.calculation?.totalMarks ?? "-"}
                          </td>
                          <td>
                            {entry.calculation?.status ? (
                              <span
                                className={`badge-me ${
                                  entry.calculation.status === "PASS"
                                    ? "badge-pass"
                                    : entry.calculation.status === "FAIL"
                                    ? "badge-fail"
                                    : "badge-incomplete"
                                }`}
                              >
                                {entry.calculation.status}
                              </span>
                            ) : (
                              <span className="badge-me badge-incomplete">INCOMPLETE</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  
                </table>
              </div>

              <div className="d-flex justify-content-between mt-4">
                <button
                  type="button"
                  className="btn-me-outline"
                  onClick={() => navigate(dashboardPath)}
                >
                  <FaArrowLeft />
                  Back
                </button>
                <button
                  type="button"
                  className={`btn-me-primary ${saveSuccess && !hasUnsavedChanges ? "btn-me-success" : ""}`}
                  onClick={handleSave}
                  disabled={saving || isMarksEntryLocked || (saveSuccess && !hasUnsavedChanges) || !roster?.roster?.length}
                  title={
                    saving
                      ? "Saving marks..."
                      : isMarksEntryLocked
                      ? timingLockMessage || "Marks entry is locked"
                      : saveSuccess && !hasUnsavedChanges
                      ? "Marks saved successfully. Modify marks to save again."
                      : "Save Marks"
                  }
                >
                  {saving ? (
                    <>
                      <FaSpinner className="me-spin" />
                      Saving...
                    </>
                  ) : saveSuccess && !hasUnsavedChanges ? (
                    <>
                      <FaCheckCircle />
                      Marks Saved
                    </>
                  ) : (
                    <>
                      <FaSave />
                      Save Marks
                    </>
                  )}
                </button>
              </div>
            </>
          ) : selectedSubjectId ? (
            <div className="alert-me alert-me-warning">
              <FaUsers />
              No students found for the selected exam and subject.
            </div>
          ) : (
            <div className="alert-me alert-me-info">
              <FaInfoCircle />
              Select an exam and subject to view the student roster.
            </div>
          )}
        </div>
        
      </motion.div>

    </div>
  );
}
