import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { AuthContext } from "../../../auth/AuthContext";
import api from "../../../api/axios";
import Loading from "../../../components/Loading";
import Pagination from "../../../components/Pagination";
import Breadcrumb from "../../../components/Breadcrumb";
import PageHeader from "../../../components/PageHeader";
import StandardListView from "../../../components/StandardListView/StandardListView";
import { FaSearch, FaEye, FaCheckCircle, FaGraduationCap, FaBuilding, FaBookOpen, FaCalendarAlt, FaChevronLeft, FaChevronRight, FaExclamationTriangle, FaSyncAlt, FaUserCheck, FaUserTimes, FaEnvelope, FaUsers, FaCheckDouble, FaEdit, FaCopy, FaCheck } from "react-icons/fa";
import { toast } from "react-toastify";
import ConfirmModal from "../../../components/ConfirmModal";
import ApiError from "../../../components/ApiError";
import { logger } from "../../../utils/logger";
import {
  extractDivisionsList,
  extractDivisionMetadata,
  isStudentDivisionMissingForEnrollment,
  needsNoTimetableConfirmation,
} from "../../../utils/divisionParser";

const STUDENT_STATUS = {
  PENDING: "PENDING",
  APPROVED: "APPROVED",
  OFFER_MADE: "OFFER_MADE",
  SEAT_CONFIRMED: "SEAT_CONFIRMED",
  ENROLLED: "ENROLLED",
  REJECTED: "REJECTED",
  DELETED: "DELETED",
  ALUMNI: "ALUMNI",
  DEACTIVATED: "DEACTIVATED",
};

const PAGE_SIZE = 10;

export default function ApproveStudents({ admissionOfficerMode = false, principalMode = false }) {
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();
  const location = useLocation();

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

  const [students, setStudents] = useState([]);
  const [search, setSearch] = useState("");
  const [divisionFilter, setDivisionFilter] = useState("ALL");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [stats, setStats] = useState({
    total: 0,
    byDepartment: {},
    byCourse: {},
    byYear: {},
  });
  const [processingId, setProcessingId] = useState(null);
  const [showToggleActiveModal, setShowToggleActiveModal] = useState(false);
  const [selectedActiveStudent, setSelectedActiveStudent] = useState(null);
  const [togglingActive, setTogglingActive] = useState(false);
  const [showEnrollModal, setShowEnrollModal] = useState(false);
  const [enrollStudentId, setEnrollStudentId] = useState(null);
  const [confirmWithoutTimetable, setConfirmWithoutTimetable] = useState(false);
  const [parentCreds, setParentCreds] = useState(null);
  const [copiedCredKey, setCopiedCredKey] = useState(null);
  const copyTimerRef = useRef(null);
  const [showDivisionModal, setShowDivisionModal] = useState(false);
  const [validDivisions, setValidDivisions] = useState([]);
  const [validDivisionMeta, setValidDivisionMeta] = useState(null);
  const [selectedDivision, setSelectedDivision] = useState("");
  const [assigningDivision, setAssigningDivision] = useState(false);
  const [loadingDivisions, setLoadingDivisions] = useState(false);
  const [assigningStudentId, setAssigningStudentId] = useState(null);
  const [divisionError, setDivisionError] = useState(null);

  // Bulk division assignment state
  const [selectedApprovedStudents, setSelectedApprovedStudents] = useState(new Set());
  const [showBulkDivisionModal, setShowBulkDivisionModal] = useState(false);
  const [bulkDivision, setBulkDivision] = useState("");
  const [bulkAssigningDivision, setBulkAssigningDivision] = useState(false);
  const [collegeDivisions, setCollegeDivisions] = useState([]);
  const [loadingCollegeDivisions, setLoadingCollegeDivisions] = useState(false);

  // Bulk enrollment state
  const [bulkEnrolling, setBulkEnrolling] = useState(false);
  const [showBulkEnrollModal, setShowBulkEnrollModal] = useState(false);
  const [bulkConfirmWithoutTimetable, setBulkConfirmWithoutTimetable] = useState(false);

  /* ================= SECURITY ================= */
  if (!user) return <Navigate to="/login" />;
  if (principalMode && user.role !== "PRINCIPAL") {
    return <Navigate to="/dashboard" />;
  }
  if (!admissionOfficerMode && !principalMode && user.role !== "COLLEGE_ADMIN") {
    return <Navigate to="/dashboard" />;
  }
  // When admissionOfficerMode is true, we allow ADMISSION_OFFICER (ProtectedRoute already validated)

  /* ================= FETCH APPROVED STUDENTS ================= */
  const fetchApprovedStudents = async (activeDivisionFilter = divisionFilter) => {
    try {
      setLoading(true);
      setError(null);
      // Fetch the full set (not just the default page of 20) so the
      // Total Approved / Departments / Courses stat cards reflect all
      // approved students instead of only the first paginated page.
      const queryUrl =
        activeDivisionFilter && activeDivisionFilter !== "ALL"
          ? `/students/approved-students?limit=10000&divisionFilter=${encodeURIComponent(activeDivisionFilter)}`
          : "/students/approved-students?limit=10000";

      let res;
      try {
        res = await api.get(queryUrl);
      } catch (filterErr) {
        if (activeDivisionFilter && activeDivisionFilter !== "ALL") {
          res = await api.get("/students/approved-students?limit=10000");
        } else {
          throw filterErr;
        }
      }

      let data;
      if (res.data.data) {
        data = res.data.data;
      } else if (Array.isArray(res.data)) {
        data = res.data;
      } else {
        data = [];
      }

      setStudents(data);
      calculateStats(data);
    } catch (err) {
      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      const backendMessage = err.response?.data?.message;
      const errorMessage = backendMessage || "Failed to load approved students.";

      logger.error("Error fetching approved students:", statusCode, errorCode);

      setError({
        message: errorMessage,
        statusCode,
        errorCode,
      });

      const isAuthError =
        statusCode === 401 ||
        (errorCode && AUTH_ERROR_CODES.has(errorCode));

      if (!isAuthError) {
        toast.error(errorMessage);
      }
    } finally {
      setLoading(false);
    }
  };

  /* ================= FETCH ALL STUDENTS (PRINCIPAL) ================= */
  const fetchAllStudents = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.get("/students/approved");
      const data = Array.isArray(res.data)
        ? res.data
        : Array.isArray(res.data.data)
        ? res.data.data
        : [];
      setStudents(data);
      calculateStats(data);
    } catch (err) {
      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      const backendMessage = err.response?.data?.message;
      const errorMessage = backendMessage || "Failed to load students.";

      logger.error("Error fetching students:", statusCode, errorCode);

      setError({
        message: errorMessage,
        statusCode,
        errorCode,
      });

      const isAuthError =
        statusCode === 401 ||
        (errorCode && AUTH_ERROR_CODES.has(errorCode));

      if (!isAuthError) {
        toast.error(errorMessage);
      }
    } finally {
      setLoading(false);
    }
  };

  // Initial data fetch on mount & division filter change
  useEffect(() => {
    principalMode ? fetchAllStudents() : fetchApprovedStudents(divisionFilter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [divisionFilter]);

  // Refresh when navigating from approval action
  useEffect(() => {
    if (location.state?.refresh) {
      principalMode ? fetchAllStudents() : fetchApprovedStudents();
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [location.state?.refresh]);

  // Refresh on page focus (when user returns to tab) - with debounce to prevent excessive calls
  useEffect(() => {
    let lastRefreshTime = 0;
    const MIN_REFRESH_INTERVAL = 30000; // Minimum 30 seconds between refreshes

    const handleVisibilityChange = () => {
      const now = Date.now();
      if (
        document.visibilityState === "visible" &&
        now - lastRefreshTime > MIN_REFRESH_INTERVAL
      ) {
        lastRefreshTime = now;
        principalMode ? fetchAllStudents() : fetchApprovedStudents();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  /* ================= RETRY HANDLER ================= */
  const handleRetry = () => {
    principalMode ? fetchAllStudents() : fetchApprovedStudents();
  };

  /* ================= CALCULATE STATS ================= */
  const calculateStats = (studentList) => {
    const byDepartment = {};
    const byCourse = {};
    const byYear = {};

    studentList.forEach((student) => {
      const dept = student.department_id?.name || "Unknown";
      byDepartment[dept] = (byDepartment[dept] || 0) + 1;

      const course = student.course_id?.name || "Unknown";
      byCourse[course] = (byCourse[course] || 0) + 1;

      const year = student.admissionYear || "Unknown";
      byYear[year] = (byYear[year] || 0) + 1;
    });

    setStats({
      total: studentList.length,
      byDepartment,
      byCourse,
      byYear,
    });
  };

  /* ================= SEARCH & DIVISION FILTER ================= */
  const filteredStudents = useMemo(() => {
    return students.filter((s) => {
      const hasDivision = Boolean(s.division && String(s.division).trim() !== "");
      if (divisionFilter === "WITHOUT_DIVISION" && hasDivision) return false;
      if (divisionFilter === "WITH_DIVISION" && !hasDivision) return false;

      if (!search.trim()) return true;
      return `${s.fullName} ${s.email} ${s.department_id?.name || ""} ${s.course_id?.name || ""} ${s.admissionYear || ""} ${s.division || ""}`
        .toLowerCase()
        .includes(search.toLowerCase());
    });
  }, [students, search, divisionFilter]);


/* ================= DEACTIVATE / REACTIVATE ================= */

// Open the custom confirmation modal
const handleToggleActive = (student) => {
  setSelectedActiveStudent(student);
  setShowToggleActiveModal(true);
};

// Execute the action only after confirmation
const executeToggleActive = async () => {
  if (!selectedActiveStudent?.user_id) return;

  const student = selectedActiveStudent;
  const isDeactivated =
    student.status === STUDENT_STATUS.DEACTIVATED;

  setTogglingActive(true);

  try {
    if (isDeactivated) {
      await api.put(`/users/${student.user_id}/reactivate`);

      toast.success(`${student.fullName} reactivated`, {
        position: "top-right",
      });
    } else {
      await api.put(`/users/${student.user_id}/deactivate`);

      toast.success(`${student.fullName} deactivated`, {
        position: "top-right",
      });
    }

    setShowToggleActiveModal(false);
    setSelectedActiveStudent(null);

    principalMode ? fetchAllStudents() : fetchApprovedStudents();
  } catch (e) {
    toast.error(
      e.response?.data?.message ||
        `Failed to ${isDeactivated ? "reactivate" : "deactivate"} student`,
      { position: "top-right" }
    );
  } finally {
    setTogglingActive(false);
  }
};


  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const closeParentCredsModal = () => {
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    setCopiedCredKey(null);
    setParentCreds(null);
  };

  const handleCopyParentCred = async (key, value, label) => {
    if (!value) return;
    try {
      if (!navigator?.clipboard?.writeText) {
        throw new Error("Clipboard API unavailable");
      }
      await navigator.clipboard.writeText(value);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      setCopiedCredKey(key);
      copyTimerRef.current = setTimeout(() => {
        setCopiedCredKey(null);
        copyTimerRef.current = null;
      }, 2000);
      toast.success(`${label} copied to clipboard!`, {
        position: "top-right",
        autoClose: 2000,
      });
    } catch {
      toast.error(`Failed to copy ${label.toLowerCase()}`, {
        position: "top-right",
      });
    }
  };

  /* ================= CONFIRM ENROLLMENT ================= */
  const handleConfirmEnrollment = (studentId) => {
    setEnrollStudentId(studentId);
    setConfirmWithoutTimetable(false);
    setShowEnrollModal(true);
  };

  const executeConfirmEnrollment = async () => {
    if (!enrollStudentId) return;

    const targetStudent = students.find((s) => s._id === enrollStudentId);
    const requiresNoTimetableConfirm = needsNoTimetableConfirmation(targetStudent);
    if (requiresNoTimetableConfirm && !confirmWithoutTimetable) {
      toast.warning("Please confirm enrollment without an active timetable to proceed.");
      return;
    }

    setProcessingId(enrollStudentId);
    try {
      const payload = confirmWithoutTimetable
        ? { confirmWithoutTimetable: true }
        : {};
      const { data } = await api.put(`/students/${enrollStudentId}/confirm-enrollment`, payload);
      toast.success("Enrollment confirmed successfully!", {
        position: "top-right",
      });
      if (data?.parentAccounts?.parents?.length) {
        setParentCreds(data.parentAccounts.parents);
      } else if (data?.parentAccounts?.warning) {
        toast.info(data.parentAccounts.warning, {
          position: "top-right",
          autoClose: 6000,
        });
      }
      fetchApprovedStudents();
    } catch (e) {
      toast.error(e.response?.data?.message || "Failed to confirm enrollment", {
        position: "top-right",
      });
    } finally {
      setShowEnrollModal(false);
      setEnrollStudentId(null);
      setConfirmWithoutTimetable(false);
      setProcessingId(null);
    }
  };

  /* ================= DIVISION ASSIGNMENT HANDLERS ================= */
  const handleCloseDivisionModal = () => {
    if (assigningDivision) return;
    setShowDivisionModal(false);
    setAssigningStudentId(null);
    setSelectedDivision("");
    setDivisionError(null);
  };

  const handleOpenDivisionModal = async (studentId) => {
    setShowDivisionModal(true);
    setAssigningStudentId(studentId);
    setSelectedDivision("");
    setDivisionError(null);
    setValidDivisionMeta(null);
    setLoadingDivisions(true);
    try {
      const res = await api.get(`/students/${studentId}/valid-divisions`);
      const meta = extractDivisionMetadata(res.data);
      setValidDivisions(meta.divisions);
      setValidDivisionMeta(meta);
    } catch (err) {
      const message =
        err.response?.data?.message || "Failed to load valid divisions";
      setDivisionError(message);
      setValidDivisions([]);
      setValidDivisionMeta(null);
    } finally {
      setLoadingDivisions(false);
    }
  };

  const handleAssignDivisionFromPending = async () => {
    if (!assigningStudentId || !selectedDivision) return;
    try {
      setAssigningDivision(true);
      await api.put(`/students/${assigningStudentId}`, {
        division: selectedDivision,
      });
      toast.success("Division assigned successfully", {
        position: "top-right",
        autoClose: 3000,
      });
      setShowDivisionModal(false);
      setAssigningStudentId(null);
      setSelectedDivision("");
      setDivisionError(null);
      principalMode ? fetchAllStudents() : fetchApprovedStudents();
    } catch (err) {
      const message =
        err.response?.data?.message || "Failed to assign division";
      if (err.response?.data?.code === "INVALID_DIVISION") {
        toast.error(message, { position: "top-right", autoClose: 6000 });
      } else {
        toast.error(message, { position: "top-right", autoClose: 5000 });
      }
    } finally {
      setAssigningDivision(false);
    }
  };

  /* ================= BULK DIVISION ASSIGNMENT HANDLERS ================= */
  const canAssignDivision = !principalMode && (user?.role === "COLLEGE_ADMIN" || user?.role === "ADMISSION_OFFICER");

  const toggleStudent = (id) => {
    const next = new Set(selectedApprovedStudents);
    next.has(id) ? next.delete(id) : next.add(id);
    setSelectedApprovedStudents(next);
  };

  const toggleSelectAll = () => {
    if (selectedApprovedStudents.size === paginatedStudents.length) {
      setSelectedApprovedStudents(new Set());
    } else {
      setSelectedApprovedStudents(new Set(paginatedStudents.map((s) => s._id)));
    }
  };

  const handleOpenBulkDivisionModal = async () => {
    if (selectedApprovedStudents.size === 0) {
      toast.warning("No students selected");
      return;
    }

    setShowBulkDivisionModal(true);
    setBulkDivision("");
    setLoadingCollegeDivisions(true);

    try {
      const res = await api.get("/students/college-divisions");
      const divs = extractDivisionsList(res.data);
      setCollegeDivisions(divs);
    } catch (err) {
      setCollegeDivisions([]);
      toast.error(err.response?.data?.message || "Failed to load college divisions");
    } finally {
      setLoadingCollegeDivisions(false);
    }
  };

  const executeBulkAssignDivision = async () => {
    if (selectedApprovedStudents.size === 0 || !bulkDivision) return;

    setBulkAssigningDivision(true);
    try {
      const { data } = await api.post("/students/bulk-assign-division", {
        studentIds: [...selectedApprovedStudents],
        division: bulkDivision,
      });

      const payload = data?.data || data || {};
      const updatedCount = payload.updatedCount ?? selectedApprovedStudents.size;
      const failedCount = payload.failedCount ?? 0;

      if (updatedCount > 0) {
        toast.success(`Successfully assigned Division ${bulkDivision} to ${updatedCount} student(s)!`);
      }

      if (failedCount > 0 && Array.isArray(payload.failed)) {
        toast.warning(
          `${failedCount} student(s) could not be assigned: ` +
            payload.failed.map((f) => `${f.fullName || f.studentId} (${f.reason})`).join("; "),
          { autoClose: 10000 }
        );
      }

      setSelectedApprovedStudents(new Set());
      setShowBulkDivisionModal(false);
      principalMode ? fetchAllStudents() : fetchApprovedStudents();
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to bulk assign division");
    } finally {
      setBulkAssigningDivision(false);
    }
  };

  /* ================= BULK ENROLLMENT HANDLERS ================= */
  const handleOpenBulkEnrollModal = () => {
    if (selectedApprovedStudents.size === 0) {
      toast.warning("No students selected");
      return;
    }
    setBulkConfirmWithoutTimetable(false);
    setShowBulkEnrollModal(true);
  };

  const executeBulkConfirmEnrollment = async () => {
    if (selectedApprovedStudents.size === 0) return;

    setBulkEnrolling(true);
    try {
      const { data } = await api.post("/students/bulk-confirm-enrollment", {
        studentIds: [...selectedApprovedStudents],
        ...(bulkConfirmWithoutTimetable ? { confirmWithoutTimetable: true } : {}),
      });

      const enrolledCount = data?.enrolled?.length ?? 0;
      const failedCount = data?.failed?.length ?? 0;

      if (enrolledCount > 0) {
        toast.success(`Successfully confirmed enrollment for ${enrolledCount} student(s)!`);
      }

      if (data?.parentAccounts?.parents?.length) {
        setParentCreds(data.parentAccounts.parents);
      }

      if (failedCount > 0 && Array.isArray(data?.failed)) {
        toast.warning(
          `${failedCount} student(s) could not be enrolled: ` +
            data.failed.map((f) => `${f.fullName || f.studentId} (${f.reason})`).join("; "),
          { autoClose: 10000 }
        );
      }

      setSelectedApprovedStudents(new Set());
      setShowBulkEnrollModal(false);
      principalMode ? fetchAllStudents() : fetchApprovedStudents();
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to bulk confirm enrollment");
    } finally {
      setBulkEnrolling(false);
    }
  };

  const tableActions = {
  label: "Actions",
  width: "17%",
  text: "Actions",

  items: [
    {
      key: "view",
      label: "View Student",
      icon: FaEye,
      className: "view-btn",
      text: "View Student",
      style: {fontSize: "11px", fontWeight: "500",},
      show: () => !principalMode,
      onClick: (student) =>
        navigate(`/college/view-approved-student/${student._id}`),
    },

    {
      key: "assign-division",
      label: "Assign Division",
      icon: FaEdit,
      className: "edit-btn",
      text: "Assign Division",
      style: {fontSize: "11px", fontWeight: "500"},

      show: (student) =>
        !principalMode &&
        (
          student.status === STUDENT_STATUS.APPROVED ||
          student.status === STUDENT_STATUS.OFFER_MADE ||
          student.status === STUDENT_STATUS.SEAT_CONFIRMED ||
          student.status === STUDENT_STATUS.ENROLLED
        ) &&
        !student.division,

      onClick: (student) =>
        handleOpenDivisionModal(student._id),
    },

    {
      key: "confirm-enrollment",
      label: "Confirm Enrollment",
      icon: FaCheckDouble,
      className: "approve-btn",
      text: "Confirm Enrollment",
      style: {fontSize: "11px", fontWeight: "500"},
      show: (student) =>
        !principalMode &&
        (
          student.status === STUDENT_STATUS.APPROVED ||
          student.status === STUDENT_STATUS.OFFER_MADE ||
          student.status === STUDENT_STATUS.SEAT_CONFIRMED
        ),

      onClick: (student) =>
        handleConfirmEnrollment(student._id),

      disabled: (student) =>
        processingId === student._id ||
        (student.hasActiveTimetable !== false &&
          (isStudentDivisionMissingForEnrollment(student) ||
            Boolean(student.hasUnlistedDivision))),

      title: (student) =>
        student.hasActiveTimetable !== false && student.hasUnlistedDivision
          ? "Assigned division is not listed in active timetables"
          : student.hasActiveTimetable !== false &&
              isStudentDivisionMissingForEnrollment(student)
          ? "Assign division before enrollment"
          : processingId === student._id
          ? "Processing..."
          : "Confirm Enrollment",
    },

    {
      key: "toggle-active",
      label: "Deactivate",
      icon: FaUserTimes,
      className: "warning-btn",
      text: "Deactivate",
      style: {fontSize: "11px", fontWeight: "500"},
      show: (student) =>
        !principalMode && !!student.user_id,

      onClick: (student) =>
        handleToggleActive(student),

      getLabel: (student) =>
        student.status === STUDENT_STATUS.DEACTIVATED
          ? "Reactivate"
          : "Deactivate",

      getIcon: (student) =>
        student.status === STUDENT_STATUS.DEACTIVATED
          ? FaUserCheck
          : FaUserTimes,
    },
  ],
};

  /* ================= PAGINATION ================= */
  const totalPages = Math.ceil(filteredStudents.length / PAGE_SIZE);
  const paginatedStudents = filteredStudents.slice(
    (page - 1) * PAGE_SIZE,
    page * PAGE_SIZE,
  );

  const columns = [
  {
    key: "fullName",
    label: "Student Name",
    sortable: false,
    width: "22%",
    render: (student) => (
      <div className="student-info">
        <span className="student-name-cell" title={student.fullName}>
          {student.fullName}
        </span>

        <span className="student-email" title={student.email}>
          {student.email}
        </span>
      </div>
    ),
  },

  {
    key: "course",
    label: "Course",
    sortable: false,
    width: "18%",

    render: (student) => {
      const courseName = student.course_id?.name || "N/A";
      return (
        <span className="badge badge-course" title={courseName}>
          {courseName}
        </span>
      );
    },
  },

  {
    key: "department",
    label: "Department",
    sortable: false,
    width: "20%",
    render: (student) => {
      const deptName = student.department_id?.name || "N/A";
      return (
        <span className="department-name" title={deptName}>
          {deptName}
        </span>
      );
    },
  },

  {
    key: "admissionYear",
    label: "Admission Year",
    sortable: false,
    width: "10%",
    render: (student) => (
      <span className="badge badge-graduation-year" title={student.admissionYear || "N/A"}>
        <FaCalendarAlt className="badge-icon" />
        {student.admissionYear || "N/A"}
      </span>
    ),
  },

  {
    key: "status",
    label: "Status",
    sortable: false,
    width: "12%",
    render: (student) => {
      if (student.status === STUDENT_STATUS.OFFER_MADE) {
        return (
          <span className="badge badge-offer-made" title="Offer Made">
            <FaEnvelope className="badge-icon" />
            OFFER MADE
          </span>
        );
      }

      if (student.status === STUDENT_STATUS.ENROLLED) {
        return (
          <span className="badge badge-enrolled" title="Enrolled">
            <FaCheckDouble className="badge-icon" />
            ENROLLED
          </span>
        );
      }

      return (
        <span className="badge badge-status" title="Approved">
          <FaCheckCircle className="badge-icon" />
          APPROVED
        </span>
      );
    },
  },
];

  /* ================= ERROR STATE ================= */
  if (error && !loading) {
    return (
      <ApiError
        title="Approved Students Loading Error"
        message={error.message}
        statusCode={error.statusCode}
        errorCode={error.errorCode}
        onRetry={handleRetry}
        onGoBack={() => navigate(-1)}
      />
    );
  }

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
            text="Loading approved students..."
          />
        </div>
      </div>
    );
  }

  return (
    <div className="erp-container approved-students-page" style={{ paddingTop: "0.5rem" }}>
        {/* BREADCRUMBS */}
        <Breadcrumb
          items={principalMode
            ? [
                { label: "Dashboard", path: "/dashboard/principal" },
                { label: "Students",},
                { label: "All Students" },
              ]
            : admissionOfficerMode
            ? [
                { label: "Dashboard", path: "/dashboard/admission" },
                { label: "Admissions",},
                { label: "Approved Students" },
              ]
            : [
                { label: "Dashboard", path: "/dashboard" },
                { label: "Students", },
                { label: "Approved Students" },
              ]
          }
        />

        {/* HEADER */}
        <PageHeader
          icon={principalMode ? FaUsers : FaCheckCircle}
          title={principalMode ? "All Students" : "Approved Students"}
          subtitle={
            principalMode
              ? "View all students across the college"
              : "View and manage students approved for admission"
          }
        />

        {/* STATS CARDS */}
        <div className="stats-grid animate-fade-in">
          <div className="stat-card">
            <div
              className="stat-card-icon"
            >
              <FaUserCheck />
            </div>
            <div className="stat-card-content">
              <div className="stat-card-label">
                {principalMode ? "Total Students" : "Total Approved"}
              </div>
              <div className="stat-card-value">{stats.total}</div>
              {!principalMode && <small>Students approved</small>}
            </div>
          </div>
        <div className="stat-card">
          <div className="stat-card-icon">
            <FaBuilding />
          </div>
          <div className="stat-card-content">
            <div className="stat-card-label">Departments</div>
            <div className="stat-card-value">
              {Object.keys(stats.byDepartment).length}
            </div>
            {!principalMode && <small>Departments represented</small>}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-card-icon">
            <FaBookOpen />
          </div>
          <div className="stat-card-content">
            <div className="stat-card-label">Courses</div>
            <div className="stat-card-value">
              {Object.keys(stats.byCourse).length}
            </div>
            {!principalMode && <small>Courses represented</small>}
          </div>
        </div>
      </div>

      {/* CONTROLS SECTION */}
      <div className="erp-card animate-fade-in">
        <div className="erp-card-body">
          <div className="controls-container" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
            <div className="search-box" style={{ flex: 1, minWidth: '260px' }}>
              <FaSearch className="search-icon" />
              <input
                type="text"
                placeholder="Search by name, email, department, course or division"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                aria-label="Search approved students"
              />
            </div>

            <div style={{ minWidth: '190px' }}>
              <select
                aria-label="Filter by division"
                className="form-select"
                value={divisionFilter}
                onChange={(e) => {
                  setDivisionFilter(e.target.value);
                  setSelectedApprovedStudents(new Set());
                  setPage(1);
                }}
                style={{
                  padding: '0.58rem 0.9rem',
                  borderRadius: '8px',
                  border: '1.5px solid #e2e8f0',
                  fontSize: '0.9rem',
                  color: '#334155',
                  backgroundColor: '#fff',
                }}
              >
                <option value="ALL">All Divisions</option>
                <option value="WITHOUT_DIVISION">Without Division</option>
                <option value="WITH_DIVISION">With Division</option>
              </select>
            </div>

            {canAssignDivision && selectedApprovedStudents.size > 0 && (
              <div className="bulk-division-action-bar animate-fade-in" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                <span className="badge badge-info" style={{ padding: '0.55rem 0.85rem', fontSize: '0.85rem', fontWeight: 600 }}>
                  {selectedApprovedStudents.size} Student(s) Selected
                </span>
                <button
                  type="button"
                  className="btn btn-bulk-division"
                  onClick={handleOpenBulkDivisionModal}
                  style={{
                    background: 'linear-gradient(135deg, #4f46e5 0%, #4338ca 100%)',
                    color: 'white',
                    padding: '0.65rem 1.25rem',
                    borderRadius: '8px',
                    fontWeight: 700,
                    fontSize: '0.88rem',
                    border: 'none',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    boxShadow: '0 4px 12px rgba(79, 70, 229, 0.28)',
                  }}
                >
                  <FaUsers /> Assign Division ({selectedApprovedStudents.size})
                </button>
                <button
                  type="button"
                  className="btn btn-bulk-enroll"
                  onClick={handleOpenBulkEnrollModal}
                  disabled={bulkEnrolling}
                  style={{
                    background: 'linear-gradient(135deg, #059669 0%, #047857 100%)',
                    color: 'white',
                    padding: '0.65rem 1.25rem',
                    borderRadius: '8px',
                    fontWeight: 700,
                    fontSize: '0.88rem',
                    border: 'none',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    boxShadow: '0 4px 12px rgba(5, 150, 105, 0.28)',
                  }}
                >
                  {bulkEnrolling ? (
                    <>
                      <FaSyncAlt className="spin" /> Enrolling…
                    </>
                  ) : (
                    <>
                      <FaCheckDouble /> Confirm Enrollment ({selectedApprovedStudents.size})
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

{/* ================= STANDARD STUDENT LIST ================= */}

<StandardListView
  className="approve-students-list"
  title={principalMode ? "Student Records" : "Approved Student Records"}
  icon={FaGraduationCap}
  count={filteredStudents.length}
  columns={columns}
  data={paginatedStudents}
  loading={false}
  selection={canAssignDivision ? {
    enabled: true,
    selectedIds: selectedApprovedStudents,
    getRowId: (row) => row._id,
    onToggleAll: toggleSelectAll,
    onToggle: toggleStudent,
  } : undefined}
  emptyState={{
    icon: FaCheckCircle,

    title: principalMode
      ? "No Students Found"
      : "No Approved Students Found",

    description: search
      ? "No approved students match your search criteria."
      : "There are no approved students yet. Students will appear here after approval.",
  }}
  actions={tableActions}
/>

{totalPages > 1 && (
  <div className="erp-pagination">
    <Pagination
      page={page}
      totalPages={totalPages}
      setPage={setPage}
    />
  </div>
)}
      {/* STYLES */}
      <style>{`
        /* ================= GLOBAL TYPOGRAPHY ================= */
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Poppins:wght@400;500;600;700&display=swap');

        .erp-container {
          padding: 1.5rem;
          background: #f5f7fa;
          min-height: 100vh;
          font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', sans-serif;
          animation: fadeIn 0.6s ease;
        }

/* ================= APPROVED STUDENTS TABLE & LAYOUT ================= */

/* Table container horizontal scrolling */
.approve-students-list .standard-table-container {
  width: 100%;
  max-width: 100%;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
}

/* Fixed table layout with min-width */
.approve-students-list .standard-table {
  width: 100%;
  min-width: 900px;
  table-layout: fixed;
  border-collapse: separate;
  border-spacing: 0;
}

/* Cell padding and vertical alignment */
.approve-students-list .standard-table thead th {
  padding: 14px 16px;
  vertical-align: middle;
  text-align: left;
  box-sizing: border-box;
}

.approve-students-list .standard-table tbody td {
  padding: 14px 16px;
  vertical-align: middle;
  text-align: left;
  box-sizing: border-box;
}

/* Alignments */
.approve-students-list .standard-table thead th.standard-table-actions-header,
.approve-students-list .standard-table tbody td.standard-table-actions-cell {
  text-align: center !important;
  width: 14%;
  min-width: 156px;
  padding: 12px 8px;
}

/* Actions cell buttons */
.approve-students-list .standard-table-actions-cell > div,
.approve-students-list .standard-table-actions {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  flex-wrap: nowrap;
  width: 100%;
}

/* Common action button */
.approve-students-list .standard-action-btn {
  box-sizing: border-box;
  width: 32px;
  height: 32px;
  min-width: 32px;
  min-height: 32px;
  padding: 0;
  flex: 0 0 32px;
  border-radius: 8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  overflow: visible;
}

/* Icon */
.approve-students-list .standard-action-btn svg {
  font-size: 13px;
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  margin: 0;
}

/* View */
.approve-students-list .standard-action-btn.view-btn {
  min-width: 0;
  width: 32px;
}

.approve-students-list .standard-action-btn.view-btn:hover:not(:disabled) {
  transform: translateY(-2px);
  box-shadow: 0 8px 18px rgba(61, 181, 230, 0.35);
}

/* Assign Division */
.approve-students-list .standard-action-btn.edit-btn {
  min-width: 0;
  width: 32px;
}

.approve-students-list .standard-action-btn.edit-btn:hover:not(:disabled) {
  transform: translateY(-2px);
  box-shadow: 0 8px 18px rgba(245, 158, 11, 0.35);
}

/* Confirm Enrollment */
.approve-students-list .standard-action-btn.approve-btn {
  min-width: 0;
  width: 32px;
  background: linear-gradient(135deg, #123978 0%, #475d8d 100%);
  color: #ffffff;
  box-shadow: 0 4px 12px rgba(59, 130, 246, 0.28);
}

.approve-students-list .standard-action-btn.approve-btn:hover:not(:disabled) {
  transform: translateY(-2px);
  box-shadow: 0 8px 18px rgba(59, 130, 246, 0.35);
}

/* Disabled Confirm Enrollment */
.approve-students-list .standard-action-btn.approve-btn:disabled {
  background: #6b9ee8;
  color: #64748b;
  opacity: 0.85;
  cursor: not-allowed;
  box-shadow: none;
}

/* Deactivate */
.approve-students-list .standard-action-btn.warning-btn {
  min-width: 0;
  width: 32px;
  background: linear-gradient(135deg, #d40000 0%, #d63737 100%);
  color: #ffffff;
  box-shadow: 0 4px 12px rgba(239, 68, 68, 0.28);
}

.approve-students-list .standard-action-btn.warning-btn:hover:not(:disabled) {
  transform: translateY(-2px);
  box-shadow: 0 8px 18px rgba(245, 158, 11, 0.35);
}

/* Reactivate */
.approve-students-list .standard-action-btn.warning-btn.reactivate {
  background: linear-gradient(135deg, #10b981 0%, #059669 100%);
}

/* Active press */
.approve-students-list .standard-action-btn:active:not(:disabled) {
  transform: translateY(0);
}

/* Student Info Cell */
.approve-students-list .student-info {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  word-break: break-word;
  overflow-wrap: anywhere;
}

.approve-students-list .student-name-cell {
  font-weight: 700;
  color: #0f3a4a;
  font-size: 14px;
  line-height: 1.35;
  word-break: break-word;
  overflow-wrap: anywhere;
}

.approve-students-list .student-email {
  font-size: 12px;
  color: #64748b;
  line-height: 1.3;
  word-break: break-all;
  overflow-wrap: anywhere;
}

/* Department Cell */
.approve-students-list .department-name {
  display: inline-block;
  max-width: 100%;
  color: #475569;
  font-weight: 600;
  font-size: 13px;
  line-height: 1.35;
  word-break: break-word;
  overflow-wrap: anywhere;
}

/* Course Badge Overflow Fix */
.approve-students-list .badge-course,
.badge-course {
  display: inline-block !important;
  max-width: 100% !important;
  box-sizing: border-box;
  white-space: normal !important;
  word-break: break-word;
  overflow-wrap: break-word;
  line-height: 1.35;
  padding: 6px 10px;
  border-radius: 12px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.2px;
  text-transform: uppercase;
  text-align: left;
}

/* Badges common styling */
.badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 16px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.3px;
  text-transform: uppercase;
  font-family: 'Inter', sans-serif;
  max-width: 100%;
  box-sizing: border-box;
}

/* Small screen / Mobile stacked cards below 768px */
@media (max-width: 768px) {
  .approve-students-list .standard-table-container {
    overflow-x: visible;
  }

  .approve-students-list .standard-table,
  .approve-students-list .standard-table tbody {
    display: block;
    width: 100%;
    min-width: 0;
  }

  .approve-students-list .standard-table thead {
    display: none;
  }

  .approve-students-list .standard-table tbody tr {
    display: block;
    width: 100%;
    box-sizing: border-box;
    margin: 0 0 14px;
    padding: 12px 14px;
    border: 1px solid #e4ebf1;
    border-radius: 14px;
    background: #fff;
    box-shadow: 0 2px 8px rgba(15, 58, 74, 0.06);
  }

  .approve-students-list .standard-table tbody td {
    display: grid;
    grid-template-columns: minmax(90px, 32%) minmax(0, 1fr);
    align-items: center;
    gap: 8px;
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
    padding: 9px 0;
    border-bottom: 1px solid #edf2f6;
    overflow-wrap: anywhere;
    text-align: left !important;
  }

  .approve-students-list .standard-table tbody td::before {
    content: attr(data-label);
    color: #64748b;
    font-size: 0.75rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }

  .approve-students-list .standard-table tbody td:last-child {
    border-bottom: 0;
  }

  .approve-students-list .standard-table-actions-cell {
    min-width: 0 !important;
    width: 100% !important;
    padding: 9px 0 !important;
  }

  .approve-students-list .standard-table-actions-cell > div,
  .approve-students-list .standard-table-actions {
    justify-content: flex-start;
    flex-wrap: wrap;
    gap: 8px;
    min-width: 0;
  }

  .approve-students-list .standard-action-btn {
    flex: 0 0 34px;
    width: 34px;
    height: 34px;
    min-width: 34px;
    min-height: 34px;
    padding: 0;
  }
}
        /* ================= STATS GRID ================= */
        .approved-students-page .stats-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 0.85rem;
          margin-bottom: 1.5rem;
        }

        .approved-students-page .stat-card {
          box-sizing: border-box;
          min-width: 0;
          min-height: 112px;
          padding: 1rem 1.1rem;
          background: #fff;
          border: 1px solid #e2e8f0;
          border-radius: 14px;
          box-shadow: 0 2px 8px rgba(15, 58, 74, 0.06);
          display: flex;
          align-items: center;
          gap: 0.9rem;
          transition: transform 180ms ease, box-shadow 180ms ease, border-color 180ms ease;
        }

        .approved-students-page .stat-card:hover {
          transform: translateY(-2px);
          box-shadow: 0 5px 14px rgba(15, 58, 74, 0.1);
          border-color: #cbd9e3;
        }

        .approved-students-page .stat-card-icon {
          width: 42px;
          height: 42px;
          border-radius: 12px;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
          font-size: 1.1rem;
          background: #f1f5f9;
          color: #475569;
        }

        .approved-students-page .stat-card:nth-child(1) .stat-card-icon {
          background: #e8f5e9;
          color: #2e7d32;
        }

        .approved-students-page .stat-card:nth-child(2) .stat-card-icon {
          background: #e0f7fa;
          color: #00838f;
        }

        .approved-students-page .stat-card:nth-child(3) .stat-card-icon {
          background: #f3e8ff;
          color: #7e22ce;
        }

        .approved-students-page .stat-card-content {
          flex: 1;
          min-width: 0;
          display: flex;
          flex-direction: column;
          align-items: flex-start;
        }

        .approved-students-page .stat-card-label {
          margin-bottom: 0.15rem;
          color: #475569;
          font-size: 0.84rem;
          font-weight: 600;
          font-family: 'Inter', sans-serif;
          line-height: 1.25;
        }

        .approved-students-page .stat-card-value {
          color: #123b49;
          font-size: 1.65rem;
          font-weight: 700;
          line-height: 1.1;
          font-family: 'Poppins', sans-serif;
        }

        .approved-students-page .stat-card-content small {
          margin-top: 0.2rem;
          color: #84919b;
          font-size: 0.72rem;
          line-height: 1.25;
        }
        
        /* ================= CONTROLS CARD ================= */
        .erp-card {
          background: white;
          border-radius: 16px;
          box-shadow: 0 4px 20px rgba(0, 0, 0, 0.08);
          margin-bottom: 1.5rem;
          overflow: hidden;
          transition: all 0.3s ease;
          border: 1px solid #e2e8f0;
        }

        .erp-card:hover {
          box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
        }

        .erp-card-header {
          padding: 1.5rem 2rem;
          background: linear-gradient(135deg, #f8f9fa 0%, #ffffff 100%);
          border-bottom: 1px solid #e2e8f0;
          display: flex;
          justify-content: space-between;
          align-items: center;
        }

        .erp-card-header h3 {
          margin: 0;
          font-size: 1.25rem;
          font-weight: 700;
          color: #0f3a4a;
          display: flex;
          align-items: center;
          gap: 0.75rem;
          font-family: 'Poppins', sans-serif;
        }

        .erp-card-icon {
          color: #3db5e6;
          font-size: 1.25rem;
        }

        .record-count {
          background: linear-gradient(135deg, #059669 0%, #047857 100%);
          color: white;
          padding: 0.375rem 1rem;
          border-radius: 20px;
          font-size: 0.875rem;
          font-weight: 600;
          box-shadow: 0 2px 8px rgba(5, 150, 105, 0.2);
        }

        .erp-card-body {
          padding: 0;
        }

        .controls-container {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 1.5rem 2rem;
          flex-wrap: wrap;
          gap: 1rem;
        }

        .search-box {
          position: relative;
          flex: 1;
          width: 100%;
          min-width: 280px;
          max-width: 600px;
        }

        .search-icon {
          position: absolute;
          left: 1.25rem;
          top: 50%;
          transform: translateY(-50%);
          color: #94a3b8;
          font-size: 1rem;
        }

        .search-box input {
          width: 100%;
          padding: 0.875rem 1.25rem 0.875rem 2.75rem;
          border: 2px solid #e2e8f0;
          border-radius: 12px;
          font-size: 0.95rem;
          transition: all 0.3s ease;
          font-family: 'Inter', sans-serif;
        }

        .search-box input:focus {
          border-color: #3db5e6;
          box-shadow: 0 0 0 0.25rem rgba(61, 181, 230, 0.1);
          outline: none;
        }

        .search-box input::placeholder {
          color: #94a3b8;
        }

        /* ================= TABLE ================= */
        .table-container {
          overflow-x: auto;
          border-radius: 12px;
        }

        .erp-table {
          width: 100%;
          border-collapse: collapse;
        }

        .erp-table thead {
          background: linear-gradient(135deg, #0f3a4a 0%, #1a5263 100%);
        }

        .erp-table th {
          padding: 16px 20px;
          text-align: left;
          font-size: 12px;
          font-weight: 600;
          color: white;
          text-transform: uppercase;
          letter-spacing: 1px;
          border-bottom: none;
          white-space: nowrap;
          opacity: 0.95;
          font-family: 'Inter', sans-serif;
        }

        .erp-table th:first-child {
          border-top-left-radius: 12px;
        }

        .erp-table th:last-child {
          border-top-right-radius: 12px;
        }

        .header-icon {
          margin-right: 0.5rem;
          font-size: 0.9rem;
          color: #3db5e6;
        }

        .erp-table tbody tr {
          transition: all 0.25s ease;
          border-bottom: 1px solid #e2e8f0;
        }

        .erp-table tbody tr:hover {
          background: linear-gradient(135deg, #f0f9ff 0%, #e0f2fe 100%);
          box-shadow: 0 2px 8px rgba(61, 181, 230, 0.1);
        }

        .erp-table td {
          padding: 18px 20px;
          border-bottom: 1px solid #e2e8f0;
          vertical-align: middle;
          font-family: 'Inter', sans-serif;
        }

        /* Table Cell Styles */
        .th-student,
        .cell-student {
          min-width: 240px;
        }

        .th-course,
        .cell-course {
          min-width: 180px;
        }

        .th-department,
        .cell-department {
          min-width: 200px;
        }

        .th-year,
        .cell-year {
          min-width: 150px;
        }

        .th-status,
        .cell-status {
          min-width: 140px;
        }

        .th-actions,
        .cell-actions {
          min-width: 140px;
        }

        /* Student Info Cell */
        .student-info {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }

        .student-name-cell {
          font-weight: 700;
          color: #0f3a4a;
          font-size: 15px;
          font-family: 'Inter', sans-serif;
        }

        .student-email {
          font-size: 13px;
          color: #64748b;
          font-family: 'Inter', sans-serif;
        }

        /* Badges */
        .badge {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 6px 10px;
          border-radius: 16px;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.3px;
          text-transform: uppercase;
          font-family: 'Inter', sans-serif;
          max-width: 100%;
          box-sizing: border-box;
        }

        .badge-icon {
          font-size: 11px;
        }

        .badge-course {
          display: inline-block !important;
          max-width: 100% !important;
          box-sizing: border-box;
          white-space: normal !important;
          word-break: break-word;
          overflow-wrap: break-word;
          line-height: 1.35;
          padding: 6px 10px;
          border-radius: 12px;
          font-size: 11px;
          font-weight: 600;
          letter-spacing: 0.2px;
          background: linear-gradient(135deg, #0f3a4a 0%, #1a5263 100%);
          color: #ffffff;
          box-shadow: 0 2px 6px rgba(15, 58, 74, 0.3);
          text-align: left;
        }

        .badge-graduation-year {
          background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%);
          color: #ffffff;
          box-shadow: 0 2px 6px rgba(245, 158, 11, 0.3);
        }

        .badge-status {
          background: linear-gradient(135deg, #059669 0%, #047857 100%);
          color: #ffffff;
          box-shadow: 0 2px 6px rgba(5, 150, 105, 0.3);
        }

        .department-name {
          display: inline-block;
          max-width: 100%;
          color: #475569;
          font-weight: 600;
          font-size: 13px;
          line-height: 1.35;
          word-break: break-word;
          overflow-wrap: anywhere;
          font-family: 'Inter', sans-serif;
        }

        .text-center {
          text-align: center;
        }

        /* Action Buttons */
        .action-buttons {
          display: flex;
          gap: 8px;
          justify-content: center;
        }

        .btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          padding: 10px 18px;
          border: none;
          border-radius: 8px;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.3s ease;
          text-decoration: none;
          white-space: nowrap;
          font-family: 'Inter', sans-serif;
        }

        .btn:hover:not(:disabled) {
          transform: translateY(-3px);
          box-shadow: 0 8px 20px rgba(0, 0, 0, 0.15);
        }

        .btn:active {
          transform: translateY(-1px);
        }

        .btn-action {
          padding: 10px 18px;
          font-size: 13px;
          border-radius: 8px;
          transition: all 0.25s ease;
        }

        .btn-action svg {
          font-size: 14px;
        }

        .btn-view-student {
          background: linear-gradient(135deg, #3db5e6 0%, #0f3a4a 100%);
          color: white;
          box-shadow: 0 3px 10px rgba(61, 181, 230, 0.3);
        }

        .btn-view-student:hover {
          background: linear-gradient(135deg, #0f3a4a 0%, #3db5e6 100%);
          box-shadow: 0 5px 15px rgba(61, 181, 230, 0.4);
        }

        .btn-deactivate-student {
          background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%);
          color: white;
          box-shadow: 0 3px 10px rgba(245, 158, 11, 0.3);
        }

        .btn-deactivate-student:hover {
          background: linear-gradient(135deg, #d97706 0%, #f59e0b 100%);
          box-shadow: 0 5px 15px rgba(245, 158, 11, 0.4);
        }

        .btn-reactivate-student {
          background: linear-gradient(135deg, #10b981 0%, #059669 100%);
          color: white;
          box-shadow: 0 3px 10px rgba(16, 185, 129, 0.3);
        }

        .btn-reactivate-student:hover {
          background: linear-gradient(135deg, #059669 0%, #10b981 100%);
          box-shadow: 0 5px 15px rgba(16, 185, 129, 0.4);
        }

        .btn-text {
          margin-left: 4px;
        }
        
        /* ================= PAGINATION ================= */
        // .erp-pagination {
        //   display: flex;
        //   align-items: center;
        //   justify-content: center;
        //   padding: 1.5rem;
        //   border-top: 1px solid #e2e8f0;
        //   gap: 0.5rem;
        // }

        .page-btn {
          width: 40px;
          height: 40px;
          border-radius: 10px;
          border: 1px solid #e2e8f0;
          background: white;
          color: #0f3a4a;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.2s ease;
          display: flex;
          align-items: center;
          justify-content: center;
          font-family: 'Inter', sans-serif;
        }

        .page-btn:hover:not(:disabled) {
          background: #f6fbff;
          border-color: #3db5e6;
          transform: translateY(-1px);
        }

        .page-btn:disabled {
          opacity: 0.4;
          cursor: not-allowed;
        }

        .page-btn.active {
          background: linear-gradient(135deg, #3db5e6 0%, #0f3a4a 100%);
          color: white;
          border-color: transparent;
          box-shadow: 0 3px 10px rgba(61, 181, 230, 0.3);
        }

        .page-numbers {
          display: flex;
          gap: 0.375rem;
        }

        /* ================= EMPTY STATE ================= */
        .empty-state {
          text-align: center;
          padding: 4rem 2rem;
          color: #64748b;
        }

        .empty-icon {
          width: 96px;
          height: 96px;
          margin: 0 auto 2rem;
          background: linear-gradient(135deg, rgba(5, 150, 105, 0.1) 0%, rgba(4, 120, 87, 0.08) 100%);
          border-radius: 24px;
          display: flex;
          align-items: center;
          justify-content: center;
          color: #059669;
          font-size: 3rem;
        }

        .empty-state h3 {
          font-size: 1.5rem;
          color: #0f3a4a;
          margin-bottom: 0.75rem;
          font-family: 'Poppins', sans-serif;
          font-weight: 600;
        }

        .empty-description {
          font-size: 1rem;
          margin-bottom: 1.5rem;
          max-width: 500px;
          margin-left: auto;
          margin-right: auto;
          color: #64748b;
          line-height: 1.6;
          font-family: 'Inter', sans-serif;
        }

        /* ================= ERROR CONTAINER ================= */
        .erp-error-container {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          min-height: 60vh;
          text-align: center;
          padding: 2rem;
          background: white;
          border-radius: 16px;
          box-shadow: 0 4px 20px rgba(0, 0, 0, 0.08);
          margin: 2rem;
        }

        .erp-error-icon {
          width: 80px;
          height: 80px;
          border-radius: 50%;
          background: rgba(239, 68, 68, 0.1);
          display: flex;
          align-items: center;
          justify-content: center;
          margin-bottom: 1.5rem;
          color: #ef4444;
          font-size: 3rem;
        }

        .erp-error-container h3 {
          font-size: 1.75rem;
          color: #0f3a4a;
          margin-bottom: 1rem;
          font-family: 'Poppins', sans-serif;
          font-weight: 600;
        }

        .erp-error-container p {
          color: #64748b;
          font-size: 1rem;
          max-width: 500px;
          margin-bottom: 1.5rem;
          line-height: 1.6;
          font-family: 'Inter', sans-serif;
        }

        .error-actions {
          display: flex;
          gap: 1rem;
          margin-top: 1rem;
        }

        /* ================= ANIMATIONS ================= */
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(20px); }
          to { opacity: 1; transform: translateY(0); }
        }

        @keyframes slideDown {
          from { opacity: 0; transform: translateY(-30px); }
          to { opacity: 1; transform: translateY(0); }
        }

        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }

        .animate-fade-in {
          animation: fadeIn 0.6s ease;
        }

        /* ================= RESPONSIVE DESIGN ================= */
        @media (max-width: 992px) {
          .controls-container {
            flex-direction: column;
            align-items: stretch;
          }

          .search-box {
            min-width: auto;
            max-width: 100%;
          }

          .erp-table {
            min-width: 750px;
          }
        }

        @media (max-width: 768px) {
          .erp-container {
            padding: 1rem;
          }

          .erp-page-header {
            padding: 1.5rem;
            flex-direction: column;
            align-items: flex-start;
            gap: 1rem;
          }

          .erp-header-content {
            gap: 1rem;
          }

          .erp-header-icon {
            width: 56px;
            height: 56px;
            font-size: 1.75rem;
          }

          .erp-page-title {
            font-size: 1.5rem;
          }

          .approved-students-page .stats-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 0.75rem;
          }

          .approved-students-page .stat-card {
            min-height: 104px;
            padding: 0.85rem;
            gap: 0.7rem;
          }

          .approved-students-page .stat-card-icon {
            width: 40px;
            height: 40px;
            font-size: 1rem;
          }

          .approved-students-page .stat-card-value {
            font-size: 1.55rem;
          }

          .erp-card-header {
            flex-direction: column;
            align-items: flex-start;
            gap: 1rem;
            padding: 1.25rem 1.5rem;
          }

          .record-count {
            align-self: flex-end;
          }

          .controls-container {
            padding: 1.25rem 1.5rem;
          }

          .search-box {
            min-width: 100%;
          }

          .erp-table {
            min-width: 650px;
          }

          .erp-table th {
            padding: 14px 16px;
            font-size: 11px;
          }

          .erp-table td {
            padding: 16px 16px;
          }

          .page-numbers {
            flex-wrap: wrap;
          }

          .page-btn {
            width: 36px;
            height: 36px;
            font-size: 0.85rem;
          }

          .empty-icon {
            width: 80px;
            height: 80px;
            font-size: 2.5rem;
          }

          .empty-state h3 {
            font-size: 1.25rem;
          }

          .btn-action {
            padding: 8px 14px;
            font-size: 12px;
          }
        }

        @media (max-width: 480px) {
          .erp-table {
            min-width: 550px;
          }

          .erp-card-header h3 {
            font-size: 1.125rem;
          }

          .erp-card-header .erp-card-icon {
            font-size: 1.1rem;
          }

          .student-name-cell {
            font-size: 14px;
          }

          .student-email {
            font-size: 12px;
          }

          .department-name {
            font-size: 13px;
          }

          .badge {
            font-size: 11px;
            padding: 6px 12px;
          }

          .approved-students-page .stat-card-label {
            font-size: 0.8rem;
          }

          .approved-students-page .stat-card-value {
            font-size: 1.45rem;
          }

          .approved-students-page .stats-grid {
            grid-template-columns: 1fr;
          }

          .approved-students-page .stat-card {
            min-height: 96px;
          }

          .erp-page-title {
            font-size: 1.375rem;
          }

          .erp-table th {
            padding: 12px 14px;
            font-size: 10px;
          }

          .erp-table td {
            padding: 14px 14px;
          }
        }

        /* Badge styles for new statuses */
        .badge-offer-made {
          background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%);
          color: white;
          box-shadow: 0 2px 6px rgba(245, 158, 11, 0.3);
        }

        .badge-enrolled {
          background: linear-gradient(135deg, #0d6efd 0%, #0b5ed7 100%);
          color: white;
          box-shadow: 0 2px 6px rgba(13, 110, 253, 0.3);
        }

        .btn-confirm-enrollment {
          background: linear-gradient(135deg, #0d6efd 0%, #0b5ed7 100%);
          color: white;
          box-shadow: 0 3px 10px rgba(13, 110, 253, 0.3);
        }

        .btn-confirm-enrollment:hover {
          background: linear-gradient(135deg, #0b5ed7 0%, #0d6efd 100%);
          box-shadow: 0 5px 15px rgba(13, 110, 253, 0.4);
        }

        .parent-creds-overlay {
          position: fixed;
          inset: 0;
          background: rgba(0, 0, 0, 0.55);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 2000;
          padding: 16px;
        }

        .parent-creds-modal {
          background: #fff;
          border-radius: 12px;
          width: 100%;
          max-width: 460px;
          padding: 22px 24px;
          box-shadow: 0 12px 40px rgba(0, 0, 0, 0.25);
          max-height: 85vh;
          overflow-y: auto;
        }

        .parent-creds-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
        }

        .parent-creds-header h3 {
          margin: 0;
          font-size: 18px;
          color: #1f2d3d;
        }

        .parent-creds-close {
          border: none;
          background: transparent;
          font-size: 26px;
          line-height: 1;
          cursor: pointer;
          color: #6c757d;
        }

        .parent-creds-note {
          font-size: 13px;
          color: #6c757d;
          margin: 8px 0 16px;
        }

        .parent-creds-card {
          border: 1px solid #e3e6ea;
          border-radius: 8px;
          padding: 12px 14px;
          margin-bottom: 12px;
          background: #f8f9fb;
        }

        .parent-creds-relation {
          font-weight: 600;
          color: #0d6efd;
          margin-bottom: 8px;
        }

        .parent-creds-row {
          display: flex;
          align-items: center;
          gap: 8px;
          margin-top: 6px;
          font-size: 14px;
        }

        .parent-creds-label {
          font-weight: 600;
          color: #495057;
          min-width: 70px;
        }

        .parent-creds-value {
          flex: 1;
          word-break: break-all;
          color: #212529;
        }

        .parent-creds-copy {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          border: none;
          background: #0d6efd;
          color: #fff;
          border-radius: 6px;
          padding: 5px 11px;
          cursor: pointer;
          font-size: 12px;
          font-weight: 600;
          transition: background-color 0.15s ease, transform 0.1s ease, box-shadow 0.15s ease;
        }

        .parent-creds-copy:hover {
          background: #0b5ed7;
          box-shadow: 0 2px 6px rgba(13, 110, 253, 0.35);
        }

        .parent-creds-copy:active {
          transform: scale(0.96);
        }

        .parent-creds-copy:focus-visible {
          outline: 2px solid #0b5ed7;
          outline-offset: 2px;
        }

        .parent-creds-copy.is-copied {
          background: #198754;
        }

        .parent-creds-copy.is-copied:hover {
          background: #157347;
          box-shadow: 0 2px 6px rgba(25, 135, 84, 0.35);
        }

        .parent-creds-done {
          width: 100%;
          margin-top: 6px;
          border: none;
          background: #198754;
          color: #fff;
          border-radius: 8px;
          padding: 10px;
          cursor: pointer;
          font-size: 15px;
          font-weight: 600;
        }

        .btn-assign-division {
          background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%);
          color: white;
          box-shadow: 0 2px 6px rgba(245, 158, 11, 0.3);
        }

        .btn-assign-division:hover {
          background: linear-gradient(135deg, #d97706 0%, #b45309 100%);
          box-shadow: 0 4px 12px rgba(245, 158, 11, 0.4);
        }

        .modal-header--info {
          background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%);
          color: white;
        }

        .modal-header-icon {
          margin-right: 8px;
        }

        .modal-overlay {
          position: fixed;
          inset: 0;
          background: rgba(0, 0, 0, 0.55);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 2000;
          padding: 16px;
        }

        .modal-content {
          background: #fff;
          border-radius: 12px;
          width: 100%;
          max-width: 460px;
          box-shadow: 0 12px 40px rgba(0, 0, 0, 0.25);
          max-height: 85vh;
          overflow-y: auto;
        }

        .modal-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 16px 20px;
          border-bottom: 1px solid rgba(0, 0, 0, 0.05);
        }

        .modal-header h3 {
          margin: 0;
          font-size: 18px;
          font-weight: 600;
          display: flex;
          align-items: center;
          gap: 8px;
        }

        .modal-body {
          padding: 20px;
        }

        .modal-footer {
          display: flex;
          justify-content: flex-end;
          gap: 10px;
          padding: 16px 20px;
          border-top: 1px solid #e5e7eb;
        }

        .btn-close {
          border: none;
          background: transparent;
          font-size: 26px;
          line-height: 1;
          cursor: pointer;
          color: white;
          opacity: 0.9;
          transition: opacity 0.2s;
        }

        .btn-close:hover {
          opacity: 1;
        }

        .modal-body {
          padding: 20px;
        }

        .form-group {
          margin-bottom: 16px;
        }

        .form-group label {
          display: block;
          margin-bottom: 6px;
          font-weight: 500;
          color: #374151;
        }

        .form-control {
          width: 100%;
          padding: 8px 12px;
          border: 1px solid #d1d5db;
          border-radius: 6px;
          font-size: 14px;
        }

        .text-muted {
          color: #6b7280;
          font-size: 14px;
        }


      `}</style>

      {/* CONFIRM ENROLLMENT MODAL */}
      {(() => {
        const enrollTarget = students.find((s) => s._id === enrollStudentId);
        const needsNoTimetableConfirm = needsNoTimetableConfirmation(enrollTarget);
        return (
          <ConfirmModal
            isOpen={showEnrollModal}
            onClose={() => {
              setShowEnrollModal(false);
              setEnrollStudentId(null);
              setConfirmWithoutTimetable(false);
            }}
            onConfirm={executeConfirmEnrollment}
            title="Confirm Enrollment"
            message="Are you sure you want to confirm enrollment for this student? This will finalize their admission status."
            type={needsNoTimetableConfirm ? "warning" : "success"}
            confirmText="Confirm Enrollment"
            cancelText="Cancel"
            isLoading={processingId === enrollStudentId}
            confirmDisabled={needsNoTimetableConfirm && !confirmWithoutTimetable}
          >
            {needsNoTimetableConfirm && (
              <div
                style={{
                  marginTop: "1rem",
                  padding: "0.85rem 1rem",
                  background: "#fffbeb",
                  border: "1px solid #fcd34d",
                  borderRadius: "10px",
                  color: "#92400e",
                  fontSize: "0.9rem",
                }}
              >
                <p style={{ margin: "0 0 0.65rem", fontWeight: 600 }}>
                  No active timetable exists for this student&apos;s course and semester.
                </p>
                <label
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: "0.55rem",
                    cursor: "pointer",
                    margin: 0,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={confirmWithoutTimetable}
                    onChange={(e) => setConfirmWithoutTimetable(e.target.checked)}
                    style={{ marginTop: "0.2rem" }}
                  />
                  <span>
                    I explicitly confirm enrolling this student without an active timetable.
                  </span>
                </label>
              </div>
            )}
          </ConfirmModal>
        );
      })()}


{/* DEACTIVATE / REACTIVATE CONFIRMATION MODAL */}
<ConfirmModal
  isOpen={showToggleActiveModal && !!selectedActiveStudent}
  onClose={() => {
    if (togglingActive) return;

    setShowToggleActiveModal(false);
    setSelectedActiveStudent(null);
  }}
  onConfirm={executeToggleActive}
  title={
    selectedActiveStudent?.status === STUDENT_STATUS.DEACTIVATED
      ? "Reactivate Student"
      : "Deactivate Student"
  }
  message={
    selectedActiveStudent?.status === STUDENT_STATUS.DEACTIVATED
      ? `Are you sure you want to reactivate "${selectedActiveStudent?.fullName}"? They will regain access.`
      : `Are you sure you want to deactivate "${selectedActiveStudent?.fullName}"? They will lose access.`
  }
  type={
    selectedActiveStudent?.status === STUDENT_STATUS.DEACTIVATED
      ? "success"
      : "danger"
  }
  confirmText={
    selectedActiveStudent?.status === STUDENT_STATUS.DEACTIVATED
      ? "Reactivate Student"
      : "Deactivate Student"
  }
  cancelText="Cancel"
  isLoading={togglingActive}
/>


      {/* ASSIGN DIVISION MODAL */}
      {showDivisionModal && (
        <div className="modal-overlay" onClick={handleCloseDivisionModal}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header modal-header--info">
              <h3>
                <FaEdit className="modal-header-icon" />
                Assign Division
              </h3>
              <button
                className="btn-close"
                onClick={handleCloseDivisionModal}
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <div className="modal-body">
              {loadingDivisions ? (
                <p>Loading valid divisions...</p>
              ) : divisionError ? (
                <p className="text-danger">
                  Failed to load divisions: {divisionError}
                </p>
              ) : validDivisions.length > 0 ? (
                <div className="form-group">
                  <label>Select Division</label>
                  <select
                    value={selectedDivision}
                    onChange={(e) => setSelectedDivision(e.target.value)}
                    className="form-control"
                  >
                    <option value="">-- Select Division --</option>
                    {validDivisions.map((div) => (
                      <option key={div} value={div}>
                        {div}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <p className="text-muted">
                  {validDivisionMeta?.divisionRequired === false
                    ? "No divisions are configured for this student's course or timetable. You can confirm enrollment directly without assigning a division."
                    : "No valid divisions available for this student's academic context. Ensure a non-archived timetable with a division exists for the student's Department, Course, Semester, and Academic Year."}
                </p>
              )}
            </div>
            <div className="modal-footer">
              <button
                className="btn btn-secondary"
                onClick={handleCloseDivisionModal}
                disabled={assigningDivision}
              >
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={handleAssignDivisionFromPending}
                disabled={assigningDivision || loadingDivisions || !selectedDivision}
              >
                {assigningDivision ? (
                  <>
                    <FaSyncAlt className="spin" /> Saving…
                  </>
                ) : (
                  "Save Division"
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BULK DIVISION ASSIGNMENT MODAL */}
      {showBulkDivisionModal && (
        <div
          className="modal-overlay"
          onClick={() => setShowBulkDivisionModal(false)}
        >
          <div
            className="modal-content"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: "480px", borderRadius: "14px", overflow: "hidden" }}
          >
            <div className="modal-header modal-header--info">
              <h3>
                <FaUsers className="modal-header-icon" />
                Assign Division to {selectedApprovedStudents.size} Student(s)
              </h3>
              <button
                className="btn-close"
                onClick={() => setShowBulkDivisionModal(false)}
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <div className="modal-body">
              <p style={{ color: "#4b5563", marginBottom: "1.2rem", fontSize: "0.92rem", lineHeight: 1.5 }}>
                Select a division to assign to all <strong>{selectedApprovedStudents.size}</strong> selected student(s).
              </p>

              {loadingCollegeDivisions ? (
                <div style={{ textAlign: "center", padding: "1.5rem" }}>
                  <FaSyncAlt className="spin" style={{ fontSize: "1.5rem", color: "#4f46e5" }} />
                  <p style={{ marginTop: "0.5rem", color: "#6b7280" }}>Loading valid divisions...</p>
                </div>
              ) : collegeDivisions.length > 0 ? (
                <div className="form-group" style={{ marginBottom: "1rem" }}>
                  <label style={{ display: "block", fontWeight: 600, color: "#374151", marginBottom: "0.5rem" }}>
                    Select Division
                  </label>
                  <select
                    value={bulkDivision}
                    onChange={(e) => setBulkDivision(e.target.value)}
                    className="form-control"
                    style={{ width: "100%", padding: "0.7rem", borderRadius: "8px", border: "1.5px solid #d1d5db", fontSize: "0.95rem" }}
                  >
                    <option value="">-- Choose Division --</option>
                    {collegeDivisions.map((div) => (
                      <option key={div} value={div}>
                        Division {div}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <p style={{ color: "#6b7280", background: "#f9fafb", padding: "0.9rem 1rem", borderRadius: "8px", border: "1px solid #e5e7eb", marginBottom: "1rem", fontSize: "0.9rem" }}>
                  No divisions are configured in active timetables for this college. Courses without divisions can be enrolled directly without assigning a division.
                </p>
              )}
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowBulkDivisionModal(false)}
                disabled={bulkAssigningDivision}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={executeBulkAssignDivision}
                disabled={bulkAssigningDivision || loadingCollegeDivisions || !bulkDivision}
              >
                {bulkAssigningDivision ? (
                  <>
                    <FaSyncAlt className="spin" /> Assigning…
                  </>
                ) : (
                  `Assign Division ${bulkDivision ? `(${bulkDivision})` : ""}`
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BULK CONFIRM ENROLLMENT MODAL */}
      {showBulkEnrollModal && (() => {
        const selectedList = students.filter((s) => selectedApprovedStudents.has(s._id));
        const needsTimetableConfirm = selectedList.filter(
          (s) => s.status !== STUDENT_STATUS.ENROLLED && needsNoTimetableConfirmation(s)
        );
        const readyWithTimetable = selectedList.filter(
          (s) =>
            s.status !== STUDENT_STATUS.ENROLLED &&
            !needsNoTimetableConfirmation(s) &&
            !isStudentDivisionMissingForEnrollment(s) &&
            !s.hasUnlistedDivision
        );
        const missingDivision = selectedList.filter(
          (s) =>
            s.status !== STUDENT_STATUS.ENROLLED &&
            !needsNoTimetableConfirmation(s) &&
            (isStudentDivisionMissingForEnrollment(s) || Boolean(s.hasUnlistedDivision))
        );
        const alreadyEnrolled = selectedList.filter((s) => s.status === STUDENT_STATUS.ENROLLED);
        const enrollableCount =
          readyWithTimetable.length +
          (bulkConfirmWithoutTimetable ? needsTimetableConfirm.length : 0);

        return (
          <div
            className="modal-overlay"
            onClick={() => setShowBulkEnrollModal(false)}
          >
            <div
              className="modal-content"
              onClick={(e) => e.stopPropagation()}
              style={{ maxWidth: "540px", borderRadius: "14px", overflow: "hidden" }}
            >
              <div className="modal-header" style={{ background: "linear-gradient(135deg, #059669 0%, #047857 100%)", color: "white", padding: "1.2rem 1.5rem" }}>
                <h3 style={{ margin: 0, fontSize: "1.15rem", fontWeight: 700, display: "flex", alignItems: "center", gap: "0.6rem" }}>
                  <FaCheckDouble /> Confirm Enrollment ({selectedApprovedStudents.size} Students)
                </h3>
                <button
                  className="btn-close"
                  onClick={() => setShowBulkEnrollModal(false)}
                  aria-label="Close"
                  style={{ color: "white" }}
                >
                  ×
                </button>
              </div>

              <div className="modal-body" style={{ padding: "1.5rem" }}>
                <p style={{ color: "#374151", marginBottom: "1rem", fontSize: "0.95rem", lineHeight: 1.5 }}>
                  Are you sure you want to confirm enrollment for the selected students? This will officially finalize their admission, mark their status as <strong>ENROLLED</strong>, and generate parent portal credentials.
                </p>

                {/* Pre-flight status summary */}
                <div style={{ background: "#f9fafb", borderRadius: "10px", padding: "1rem", border: "1px solid #e5e7eb", marginBottom: "1rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.6rem" }}>
                    <span style={{ fontSize: "0.9rem", color: "#4b5563" }}>Total Selected:</span>
                    <strong style={{ fontSize: "0.95rem" }}>{selectedApprovedStudents.size}</strong>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.6rem" }}>
                    <span style={{ fontSize: "0.9rem", color: "#065f46" }}>✓ Ready to Enroll:</span>
                    <strong style={{ fontSize: "0.95rem", color: "#065f46" }}>{readyWithTimetable.length}</strong>
                  </div>
                  {needsTimetableConfirm.length > 0 && (
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.6rem" }}>
                      <span style={{ fontSize: "0.9rem", color: "#92400e" }}>⚠ No Active Timetable (Confirmation Required):</span>
                      <strong style={{ fontSize: "0.95rem", color: "#92400e" }}>{needsTimetableConfirm.length}</strong>
                    </div>
                  )}
                  {missingDivision.length > 0 && (
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.6rem" }}>
                      <span style={{ fontSize: "0.9rem", color: "#b45309" }}>⚠ Missing / Unlisted Division (Will be skipped):</span>
                      <strong style={{ fontSize: "0.95rem", color: "#b45309" }}>{missingDivision.length}</strong>
                    </div>
                  )}
                  {alreadyEnrolled.length > 0 && (
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ fontSize: "0.9rem", color: "#6b7280" }}>ℹ Already Enrolled:</span>
                      <strong style={{ fontSize: "0.95rem", color: "#6b7280" }}>{alreadyEnrolled.length}</strong>
                    </div>
                  )}
                </div>

                {needsTimetableConfirm.length > 0 && (
                  <div
                    style={{
                      background: "#fffbeb",
                      border: "1px solid #fcd34d",
                      borderRadius: "8px",
                      padding: "0.75rem 0.9rem",
                      marginBottom: missingDivision.length > 0 ? "0.75rem" : 0,
                      color: "#92400e",
                      fontSize: "0.86rem",
                    }}
                  >
                    <label style={{ display: "flex", alignItems: "flex-start", gap: "0.55rem", cursor: "pointer", margin: 0 }}>
                      <input
                        type="checkbox"
                        checked={bulkConfirmWithoutTimetable}
                        onChange={(e) => setBulkConfirmWithoutTimetable(e.target.checked)}
                        style={{ marginTop: "0.18rem" }}
                      />
                      <span>
                        Confirm enrollment for <strong>{needsTimetableConfirm.length}</strong> student(s) with no active timetable (applies only to students with no timetable; never bypasses division checks).
                      </span>
                    </label>
                  </div>
                )}

                {missingDivision.length > 0 && (
                  <p style={{ color: "#b45309", fontSize: "0.85rem", background: "#fef3c7", padding: "0.6rem 0.8rem", borderRadius: "8px", margin: 0 }}>
                    💡 Tip: {missingDivision.length} student(s) lack a valid listed division. Use <strong>Assign Division</strong> first; confirming without a timetable will not bypass their division requirement.
                  </p>
                )}
              </div>

              <div className="modal-footer" style={{ padding: "1rem 1.5rem", background: "#f9fafb", display: "flex", justifyContent: "flex-end", gap: "0.75rem", borderTop: "1px solid #e5e7eb" }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowBulkEnrollModal(false)}
                  disabled={bulkEnrolling}
                  style={{ padding: "0.6rem 1.2rem", borderRadius: "8px", fontWeight: 600 }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={executeBulkConfirmEnrollment}
                  disabled={bulkEnrolling || enrollableCount === 0}
                  style={{
                    background: "linear-gradient(135deg, #059669 0%, #047857 100%)",
                    color: "white",
                    padding: "0.6rem 1.4rem",
                    borderRadius: "8px",
                    fontWeight: 700,
                    border: "none",
                    cursor: enrollableCount === 0 ? "not-allowed" : "pointer",
                    opacity: enrollableCount === 0 ? 0.6 : 1,
                  }}
                >
                  {bulkEnrolling ? (
                    <>
                      <FaSyncAlt className="spin" /> Enrolling…
                    </>
                  ) : (
                    `Confirm Enrollment (${enrollableCount})`
                  )}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* PARENT CREDENTIALS MODAL */}
      {parentCreds && (
        <div className="parent-creds-overlay" onClick={closeParentCredsModal}>
          <div className="parent-creds-modal" onClick={(e) => e.stopPropagation()}>
            <div className="parent-creds-header">
              <h3>Parent/Guardian Account Credentials</h3>
              <button type="button" className="parent-creds-close" onClick={closeParentCredsModal} aria-label="Close">
                ×
              </button>
            </div>
            <p className="parent-creds-note">
              Share these credentials with the respective parent/guardian. They must change the password on first login.
            </p>
            {parentCreds.map((p, i) => {
              const emailKey = `email-${i}`;
              const passwordKey = `password-${i}`;
              const isEmailCopied = copiedCredKey === emailKey;
              const isPasswordCopied = copiedCredKey === passwordKey;
              return (
                <div className="parent-creds-card" key={i}>
                  <div className="parent-creds-relation">
                    {p.relation ? p.relation.charAt(0).toUpperCase() + p.relation.slice(1) : "Parent"} — {p.name}
                  </div>
                  <div className="parent-creds-row">
                    <span className="parent-creds-label">Email:</span>
                    <span className="parent-creds-value">{p.email}</span>
                    <button
                      type="button"
                      className={`parent-creds-copy ${isEmailCopied ? "is-copied" : ""}`}
                      onClick={() => handleCopyParentCred(emailKey, p.email, "Email")}
                      aria-label={`Copy email for ${p.name || "parent"}`}
                    >
                      {isEmailCopied ? <><FaCheck aria-hidden="true" /> Copied!</> : <><FaCopy aria-hidden="true" /> Copy</>}
                    </button>
                  </div>
                  {p.tempPassword && (
                    <div className="parent-creds-row">
                      <span className="parent-creds-label">Password:</span>
                      <span className="parent-creds-value">{p.tempPassword}</span>
                      <button
                        type="button"
                        className={`parent-creds-copy ${isPasswordCopied ? "is-copied" : ""}`}
                        onClick={() => handleCopyParentCred(passwordKey, p.tempPassword, "Password")}
                        aria-label={`Copy password for ${p.name || "parent"}`}
                      >
                        {isPasswordCopied ? <><FaCheck aria-hidden="true" /> Copied!</> : <><FaCopy aria-hidden="true" /> Copy</>}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
            <button type="button" className="parent-creds-done" onClick={closeParentCredsModal}>
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
