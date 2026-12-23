import { useContext, useEffect, useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { AuthContext } from "../../../auth/AuthContext";
import api from "../../../api/axios";
import ApiError from "../../../components/ApiError";
import Breadcrumb from "../../../components/Breadcrumb";
import PageHeader from "../../../components/PageHeader";
import Loading from "../../../components/Loading";
import { logger } from "../../../utils/logger";
import { showSuccess } from "../../../utils/toast";

import {
  FaBookOpen,
  FaSave,
  FaArrowLeft,
  FaLayerGroup,
  FaSpinner,
  FaExclamationTriangle,
  FaGraduationCap,
  FaChalkboardTeacher,
  FaUsers,
  FaClock,
  FaAward,
  FaCalendarAlt,
  FaEdit,
  FaMagic
} from "react-icons/fa";

const COURSE_CODE_REGEX = /^[A-Z0-9][A-Z0-9_-]{1,19}$/;
const STOP_WORDS = new Set(["OF", "IN", "AND", "FOR", "THE", "TO"]);

const generateCourseCode = (department, courseName) => {
  if (!department || !courseName) return "";

  const deptFromCode = String(department.code || "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .substring(0, 4)
    .toUpperCase();
  const deptFromName = String(department.name || "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .substring(0, 3)
    .toUpperCase();
  const deptPrefix = deptFromCode || deptFromName;

  const words = String(courseName)
    .replace(/\./g, "")
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim()
    .split(/\s+/)
    .map((w) => w.toUpperCase())
    .filter((w) => w.length > 0 && !STOP_WORDS.has(w));

  let courseSuffix = "";
  if (words.length === 1) {
    courseSuffix = words[0].substring(0, 4);
  } else if (words.length > 1) {
    const leadingInitials = words
      .slice(0, -1)
      .map((w) => w.charAt(0))
      .join("");
    const lastSegment = words[words.length - 1].substring(0, 3);
    courseSuffix = `${leadingInitials}${lastSegment}`.substring(0, 6);
  } else {
    courseSuffix = String(courseName)
      .replace(/[^a-zA-Z0-9]/g, "")
      .substring(0, 3)
      .toUpperCase();
  }

  if (!deptPrefix || !courseSuffix) return "";
  return `${deptPrefix}-${courseSuffix}`.substring(0, 20);
};

const PROGRAM_LEVEL_OPTIONS = [
  { value: "UG", label: "Undergraduate (UG)" },
  { value: "PG", label: "Postgraduate (PG)" },
  { value: "DIPLOMA", label: "Diploma" },
  { value: "PHD", label: "PhD" },
];

// Department programsOffered uses UG/PG/Diploma/PhD; course programLevel uses uppercase enum
const normalizeProgramLevels = (levels) =>
  (Array.isArray(levels) ? levels : [])
    .map((level) => String(level).trim().toUpperCase())
    .filter(Boolean);

export default function AddCourse() {
  const { user } = useContext(AuthContext);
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

  /* ================= SECURITY ================= */
  if (!user) return <Navigate to="/login" />;
  if (user.role !== "COLLEGE_ADMIN")
    return <Navigate to="/dashboard" />;

  /* ================= STATE ================= */
  const [departments, setDepartments] = useState([]);
  const [loadingDeps, setLoadingDeps] = useState(true);
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const [formData, setFormData] = useState({
    department_id: "",
    name: "",
    code: "",
    type: "THEORY",
    status: "ACTIVE",
    programLevel: "UG",
    durationSemesters: "",
    credits: "",
    maxStudents: ""
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showCodePreview, setShowCodePreview] = useState(false);
  const [isAutoCode, setIsAutoCode] = useState(true);

  /* ================= FIELD REFS FOR VALIDATION SCROLL ================= */
  const departmentRef = useRef(null);
  const programLevelRef = useRef(null);
  const nameRef = useRef(null);
  const codeRef = useRef(null);
  const durationSemestersRef = useRef(null);
  const creditsRef = useRef(null);
  const maxStudentsRef = useRef(null);

  const scrollToField = (ref) => {
    if (ref?.current) {
      ref.current.focus?.();
      const headerOffset = 110;
      const elementTop = ref.current.getBoundingClientRect().top;
      const offsetPosition = elementTop + window.pageYOffset - headerOffset;
      window.scrollTo({ top: offsetPosition, behavior: "smooth" });
    }
  };

  /* ================= LOAD DEPARTMENTS ================= */
  useEffect(() => {
    const fetchDepartments = async () => {
      try {
        const res = await api.get("/departments");
        const list = Array.isArray(res.data)
          ? res.data
          : res.data?.departments || res.data?.data?.departments || [];
        setDepartments(list);
      } catch {
        setDepartments([]);
      } finally {
        setLoadingDeps(false);
      }
    };

    fetchDepartments();
  }, []);

  const selectedDept = departments.find(
    (dep) => String(dep._id) === String(formData.department_id)
  );
  const deptSanctionedIntake =
    selectedDept && selectedDept.sanctionedStudentIntake !== undefined
      ? Number(selectedDept.sanctionedStudentIntake) || 0
      : null;
  const deptAllocatedCapacity =
    selectedDept && selectedDept.allocatedCourseCapacity !== undefined
      ? Number(selectedDept.allocatedCourseCapacity) || 0
      : null;
  const deptRemainingIntake =
    deptSanctionedIntake !== null && deptAllocatedCapacity !== null
      ? Math.max(0, deptSanctionedIntake - deptAllocatedCapacity)
      : null;
  const offeredProgramLevels = normalizeProgramLevels(selectedDept?.programsOffered);
  const isProgramLevelRestricted = Boolean(
    formData.department_id && offeredProgramLevels.length
  );

  /* ================= AUTO-GENERATE COURSE CODE ================= */
  useEffect(() => {
    if (isAutoCode && formData.department_id && formData.name) {
      const selectedDept = departments.find(
        (dep) => String(dep._id) === String(formData.department_id)
      );

      if (selectedDept) {
        const generatedCode = generateCourseCode(selectedDept, formData.name);

        setFormData((prev) => ({
          ...prev,
          code: generatedCode
        }));

        if (generatedCode) {
          setShowCodePreview(true);
          const timer = setTimeout(() => setShowCodePreview(false), 2000);
          return () => clearTimeout(timer);
        }
      }
    }
    return undefined;
  }, [isAutoCode, formData.department_id, formData.name, departments]);

  /* ================= TOGGLE CODE MODE ================= */
  const toggleCodeMode = () => {
    if (isAutoCode) {
      setIsAutoCode(false);
    } else {
      setIsAutoCode(true);
      const selectedDept = departments.find(
        (dep) => String(dep._id) === String(formData.department_id)
      );
      if (selectedDept && formData.name) {
        const generatedCode = generateCourseCode(selectedDept, formData.name);
        setFormData((prev) => ({ ...prev, code: generatedCode }));
      }
    }
  };

  /* ================= HANDLER ================= */
  const handleChange = (e) => {
    const { name, value } = e.target;

    if (name === "code") {
      if (isAutoCode) return;
      const sanitizedCode = value.replace(/\s+/g, "").toUpperCase();
      setFormData((prev) => ({
        ...prev,
        code: sanitizedCode
      }));
      return;
    }

    setFormData((prev) => ({
      ...prev,
      [name]: value
    }));

    // Reset auto-generated code when department or name changes.
    // Selecting a department also aligns the program level with offered levels.
    if (name === "department_id") {
      const dept = departments.find((dep) => String(dep._id) === String(value));
      const offered = normalizeProgramLevels(dept?.programsOffered);
      setFormData((prev) => {
        const currentLevel = String(prev.programLevel || "").toUpperCase();
        let nextLevel = prev.programLevel;
        if (!value) {
          nextLevel = "";
        } else if (offered.length === 1) {
          nextLevel = offered[0];
        } else if (offered.length > 1 && !offered.includes(currentLevel)) {
          nextLevel = "";
        }
        return {
          ...prev,
          ...(isAutoCode ? { code: "" } : {}),
          programLevel: nextLevel,
        };
      });
    } else if (name === "name" && isAutoCode) {
      setFormData((prev) => ({
        ...prev,
        code: ""
      }));
    }
  };

  const handleDepartmentClick = () => {
    setDropdownOpen(true);
    setTimeout(() => setDropdownOpen(false), 500);
  };

  /* ================= SUBMIT ================= */
  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!formData.department_id) {
      setError("Please select a department");
      scrollToField(departmentRef);
      return;
    }

    if (
      isProgramLevelRestricted &&
      !offeredProgramLevels.includes(String(formData.programLevel).toUpperCase())
    ) {
      setError(
        `Program level "${String(formData.programLevel || "—").toUpperCase()}" is not offered by the "${selectedDept.name}" department. Offered program levels: ${offeredProgramLevels.join(", ")}. Please select a valid program level.`
      );
      scrollToField(programLevelRef);
      return;
    }

    if (!formData.name.trim()) {
      setError("Please enter course name");
      scrollToField(nameRef);
      return;
    }

    const normalizedCode = String(formData.code || "").trim().toUpperCase();
    if (!normalizedCode) {
      setError("Please enter a course code");
      scrollToField(codeRef);
      return;
    }
    if (!COURSE_CODE_REGEX.test(normalizedCode)) {
      setError(
        "Course code must be 2-20 characters using letters, numbers, hyphens, or underscores"
      );
      scrollToField(codeRef);
      return;
    }

    if (!formData.durationSemesters || !formData.credits || !formData.maxStudents) {
      setError("Please fill all required fields");
      if (!formData.durationSemesters) scrollToField(durationSemestersRef);
      else if (!formData.credits) scrollToField(creditsRef);
      else scrollToField(maxStudentsRef);
      return;
    }

    const maxStudentsNum = Number(formData.maxStudents);
    if (!Number.isInteger(maxStudentsNum) || maxStudentsNum <= 0) {
      setError("Maximum Students must be greater than 0");
      scrollToField(maxStudentsRef);
      return;
    }

    if (
      formData.status !== "INACTIVE" &&
      deptRemainingIntake !== null &&
      maxStudentsNum > deptRemainingIntake
    ) {
      setError(
        `Course capacity (${maxStudentsNum}) exceeds "${selectedDept.name}" remaining department intake (${deptRemainingIntake} of ${deptSanctionedIntake} seats available).`
      );
      scrollToField(maxStudentsRef);
      return;
    }

    setLoading(true);
    setError("");

    try {
      await api.post("/courses", {
        department_id: formData.department_id,
        name: formData.name.trim(),
        code: normalizedCode,
        type: formData.type,
        status: formData.status,
        programLevel: formData.programLevel,
        durationSemesters: Number(formData.durationSemesters),
        credits: Number(formData.credits),
        maxStudents: Number(formData.maxStudents)
      });

      showSuccess("Course created successfully!");

      setTimeout(() => {
        navigate("/courses");
      }, 1500);
    } catch (err) {
      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      const errorMessage = err.response?.data?.message;
      
      if (statusCode === 401 || (errorCode && AUTH_ERROR_CODES.has(errorCode))) {
        logger.error("Auth error creating course:", statusCode, errorCode);
        setError({
          message: "Authentication error occurred.",
          statusCode,
          errorCode,
        });
      } else if (errorCode === "DUPLICATE_COURSE_CODE") {
        setError(
          `Course code "${normalizedCode}" already exists in this department. Switch to Manual mode to enter a unique code.`
        );
      } else {
        setError(
          errorMessage ||
          "Failed to create course. Please try again."
        );
      }
    } finally {
      setLoading(false);
    }
  };

  /* ================= LOADING ================= */
if (loadingDeps) {
  return (
    <div className="parent-portal-wrapper">
      <div
        className="parent-portal-container parent-loading-container"
        style={{ minHeight: "70vh" }}
      >
        <Loading
          size="md"
          color="primary"
          text="Add New Course..."
        />
      </div>
    </div>
  );
}
  return (
    <div className="container-fluid pt-2 pb-4 add-course-page">
      {error && typeof error === 'object' && !loading && (
        <ApiError
          title="Course Creation Error"
          message={error.message}
          statusCode={error.statusCode}
          errorCode={error.errorCode}
          onGoBack={() => navigate(-1)}
        />
      )}
      {/* ================= BREADCRUMB ================= */}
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
              { label: "Dashboard", path: "/dashboard" },
              { label: "Courses", path: "/courses" },
              { label: "Add New Course" },
            ]}
          />
        </div>
      </div>

      {/* HEADER */}
{/* PAGE HEADER */}
<PageHeader
  icon={FaBookOpen}
  title="Add New Course"
  subtitle="Create and manage academic courses"
  actions={
    <button
      type="button"
      onClick={() => navigate("/courses")}
      aria-label="Back to Courses"
      title="Back to Courses"
      style={{
                    minHeight: "48px",
                    padding: "0 20px",
                    border: "1px solid rgba(255, 255, 255, 0.35)",
                    borderRadius: "12px",
                    background: "rgba(255, 255, 255, 0.12)",
                    color: "#ffffff",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "9px",
                    fontSize: "15px",
                    fontWeight: 600,
                    cursor: "pointer",
                    transition: "all 0.2s ease",       
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.transform = "translateY(-2px)";
        e.currentTarget.style.boxShadow =
          "0 4px 10px rgba(0, 0, 0, 0.15)";
        e.currentTarget.style.background =
          "rgba(255, 255, 255, 0.18)";
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.transform = "translateY(0)";
        e.currentTarget.style.boxShadow = "none";
        e.currentTarget.style.background =
          "rgba(255, 255, 255, 0.12)";
      }}
    >
      <FaArrowLeft size={15} />
      <span>Back to Courses</span>
    </button>
  }
/>

      {/* ALERTS */}
      {error && typeof error === 'string' && (
        <div className="alert alert-danger alert-dismissible fade show animate-alert" role="alert">
          <div className="d-flex align-items-center">
            <FaExclamationTriangle className="me-2" size={20} />
            <div>{error}</div>
          </div>
          <button type="button" className="btn-close" onClick={() => setError("")}></button>
        </div>
      )}

      {/* FORM CARD */}
      <div className="form-container">
        <form onSubmit={handleSubmit} className="form-wrapper" noValidate>
          <div className="form-body">
            <div className="form-section-card">
              <div className="form-section-heading">
                <span className="form-section-icon">
                  <FaLayerGroup />
                </span>
                Course Information
              </div>
              <hr className="form-section-divider" />

              <div className="row g-4">
                {/* DEPARTMENT DROPDOWN */}
                <div className="col-12">
                  <div className="form-group">
                    <label className="form-label">
                      <FaLayerGroup className="me-2 label-icon" />
                      Select Department <span className="text-danger">*</span>
                    </label>
                    <div className={`dropdown-container ${dropdownOpen ? 'dropdown-open' : ''}`}>
                      <select
                        className="form-select form-control-lg"
                        name="department_id"
                        value={formData.department_id}
                        onChange={handleChange}
                        onClick={handleDepartmentClick}
                        required
                        ref={departmentRef}
                      >
                        <option value="">-- Select Department --</option>
                        {departments.map((dep) => (
                          <option key={dep._id} value={dep._id}>
                            {dep.name} {dep.code && `(${dep.code})`}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                {/* COURSE NAME */}
                <div className="col-12 col-md-8">
                  <div className="form-group">
                    <label className="form-label">
                      <FaChalkboardTeacher className="me-2 label-icon" />
                      Course Name <span className="text-danger">*</span>
                    </label>
                    <input
                      type="text"
                      className="form-control form-control-lg"
                      name="name"
                      value={formData.name}
                      onChange={handleChange}
                      placeholder="Enter course name (e.g., Computer Science)"
                      required
                      ref={nameRef}
                    />
                  </div>
                </div>

                {/* COURSE CODE (AUTO / MANUAL) */}
                <div className="col-12 col-md-4">
                  <div className="form-group">
                    <div className="d-flex justify-content-between align-items-center mb-2">
                      <label className="form-label mb-0">
                        <FaAward className="me-2 label-icon" />
                        Course Code <span className="text-danger">*</span>
                      </label>
                      <button
                        type="button"
                        className={`btn btn-sm code-mode-toggle ${isAutoCode ? "btn-primary" : "btn-outline-secondary"}`}
                        onClick={toggleCodeMode}
                        title={isAutoCode ? "Switch to manual entry" : "Switch to auto-generate"}
                        aria-label={isAutoCode ? "Switch to manual course code" : "Switch to auto-generate course code"}
                      >
                        {isAutoCode ? (
                          <>
                            <FaMagic /> Auto
                          </>
                        ) : (
                          <>
                            <FaEdit /> Manual
                          </>
                        )}
                      </button>
                    </div>
                    <div className={`code-preview ${showCodePreview ? 'code-blink' : ''}`}>
                      <input
                        type="text"
                        className="form-control form-control-lg"
                        name="code"
                        value={formData.code}
                        onChange={handleChange}
                        readOnly={isAutoCode}
                        maxLength={20}
                        style={{ textTransform: "uppercase" }}
                        placeholder={isAutoCode ? "Auto-generated" : "e.g., BSC-BIO"}
                        required
                        ref={codeRef}
                      />
                    </div>
                    <small className="text-muted">
                      {isAutoCode
                        ? "Auto-generated from department and course name. Click Auto to enter manually."
                        : "Enter 2-20 characters (letters, numbers, - or _). Click Manual to revert to Auto."}
                    </small>
                  </div>
                </div>
              </div>
            </div>

            <div className="form-section-card">
              <div className="form-section-heading">
                <span className="form-section-icon">
                  <FaChalkboardTeacher />
                </span>
                Academic Structure
              </div>
              <hr className="form-section-divider" />

              <div className="row g-4">
                {/* COURSE TYPE */}
                <div className="col-12 col-md-6">
                  <div className="form-group">
                    <label className="form-label">
                      <FaUsers className="me-2 label-icon" />
                      Course Type <span className="text-danger">*</span>
                    </label>
                    <select
                      className="form-select form-control-lg"
                      name="type"
                      value={formData.type}
                      onChange={handleChange}
                    >
                      <option value="THEORY">Theory</option>
                      <option value="PRACTICAL">Practical</option>
                      <option value="BOTH">Both Theory & Practical</option>
                    </select>
                  </div>
                </div>

                {/* PROGRAM LEVEL */}
                <div className="col-12 col-md-6">
                  <div className="form-group">
                    <label className="form-label">
                      <FaGraduationCap className="me-2 label-icon" />
                      Program Level <span className="text-danger">*</span>
                    </label>
                    <select
                      className="form-select form-control-lg"
                      name="programLevel"
                      value={formData.programLevel}
                      onChange={handleChange}
                      disabled={!formData.department_id}
                      required
                      ref={programLevelRef}
                    >
                      <option value="" disabled>
                        {formData.department_id ? "Select program level" : "Select a department first"}
                      </option>
                      {PROGRAM_LEVEL_OPTIONS.map((option) => {
                        const isNotOffered =
                          isProgramLevelRestricted &&
                          !offeredProgramLevels.includes(option.value);
                        return (
                          <option key={option.value} value={option.value} disabled={isNotOffered}>
                            {isNotOffered ? `${option.label} — Not offered` : option.label}
                          </option>
                        );
                      })}
                    </select>
                    <small className="text-muted d-block mt-1">
                      {!formData.department_id
                        ? "Select a department first to see offered program levels."
                        : isProgramLevelRestricted
                          ? `Offered by ${selectedDept?.name || "selected department"}: ${offeredProgramLevels.join(", ")}`
                          : "Select the academic level for this course."}
                    </small>
                  </div>
                </div>

                {/* PROGRAM DURATION (SEMESTERS) */}
                <div className="col-12 col-md-6">
                  <div className="form-group">
                    <label className="form-label">
                      <FaClock className="me-2 label-icon" />
                      Program Duration (Semesters) <span className="text-danger">*</span>
                    </label>
                    <input
                      type="number"
                      className="form-control form-control-lg"
                      name="durationSemesters"
                      value={formData.durationSemesters}
                      onChange={handleChange}
                      placeholder="e.g., 6"
                      min="1"
                      max="8"
                      required
                      ref={durationSemestersRef}
                    />
                    <small className="text-muted d-block">
                      Total semesters in this program (e.g., BCA = 6 semesters). Years will be auto-calculated.
                    </small>
{(() => {
                      const semNum = Number(formData.durationSemesters);
                      const years = formData.durationYears ? Number(formData.durationYears) : Math.ceil(semNum / 2);
                      if (!semNum || isNaN(semNum)) return null;

                      let warningMsg = null;
                      let lowDurationWarning = null;
                      let mildDurationWarning = null;

                      if (formData.durationYears && semNum < 2 * Number(formData.durationYears)) {
                        warningMsg = `Warning: Duration (${semNum} semesters) is less than 2 × durationYears (${2 * Number(formData.durationYears)} semesters).`;
                      } else if (semNum <= 2) {
                        lowDurationWarning = { semNum, years };
                      } else if (formData.programLevel === "UG" && semNum >= 3 && semNum <= 5) {
                        mildDurationWarning = "Shorter than typical undergraduate programs (usually 6–8 semesters).";
                      }

                      return (
                        <>
                          {lowDurationWarning && (
                            <div className="duration-warning">
                              <FaExclamationTriangle className="duration-warning-icon" />
                              <div className="duration-warning-content">
                                <div className="duration-warning-heading">Unusually short duration</div>
                                <div className="duration-warning-message">
                                  {`${lowDurationWarning.semNum} ${lowDurationWarning.semNum === 1 ? "semester" : "semesters"} (${lowDurationWarning.years} ${lowDurationWarning.years === 1 ? "year" : "years"}) is unusually low. Degree programs like B.Tech typically require 8 semesters (4 years).`}
                                </div>
                                <div className="duration-warning-guidance">
                                  Please verify that you entered semesters, not years.
                                </div>
                              </div>
                            </div>
                          )}
                          {mildDurationWarning && (
                            <span style={{ color: "#92400e", fontSize: "0.85rem", marginTop: "4px", display: "block", lineHeight: "1.4" }}>
                              {mildDurationWarning}
                            </span>
                          )}
                          {warningMsg && (
                            <div className="alert alert-warning py-2 px-3 mt-2 d-flex align-items-center gap-2" style={{ fontSize: "12px", borderRadius: "8px", border: "1px solid #fcd34d", background: "#fef3c7", color: "#92400e" }}>
                              <FaExclamationTriangle className="flex-shrink-0" />
                              <span>{warningMsg}</span>
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </div>
                </div>

                {/* CREDITS */}
                <div className="col-12 col-md-6">
                  <div className="form-group">
                    <label className="form-label">
                      <FaAward className="me-2 label-icon" />
                      Credits <span className="text-danger">*</span>
                    </label>
                    <input
                      type="number"
                      className="form-control form-control-lg"
                      name="credits"
                      value={formData.credits}
                      onChange={handleChange}
                      placeholder="e.g., 4"
                      min="1"
                      max="10"
                      required
                      ref={creditsRef}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="form-section-card">
              <div className="form-section-heading">
                <span className="form-section-icon">
                  <FaUsers />
                </span>
                Capacity &amp; Status
              </div>
              <hr className="form-section-divider" />

              <div className="row g-4">
                {/* MAX STUDENTS */}
                <div className="col-12 col-md-6">
                  <div className="form-group">
                    <label className="form-label">
                      <FaUsers className="me-2 label-icon" />
                      Max Students <span className="text-danger">*</span>
                    </label>
                    <input
                      type="number"
                      className="form-control form-control-lg"
                      name="maxStudents"
                      value={formData.maxStudents}
                      onChange={handleChange}
                      placeholder="e.g., 60"
                      min="1"
                      required
                      ref={maxStudentsRef}
                    />
                    {deptSanctionedIntake !== null && deptAllocatedCapacity !== null && (
                      <small
                        className={`d-block mt-1 ${
                          formData.status !== "INACTIVE" &&
                          Number(formData.maxStudents) > deptRemainingIntake
                            ? "text-danger fw-semibold"
                            : "text-muted"
                        }`}
                      >
                        Dept Quota: {deptAllocatedCapacity} / {deptSanctionedIntake} allocated
                        {" · "}
                        {deptRemainingIntake} remaining
                      </small>
                    )}
                  </div>
                </div>

                {/* STATUS */}
                <div className="col-12 col-md-6">
                  <div className="form-group">
                    <label className="form-label">
                      Status <span className="text-danger">*</span>
                    </label>
                    <select
                      className="form-select form-control-lg"
                      name="status"
                      value={formData.status}
                      onChange={handleChange}
                    >
                      <option value="ACTIVE">Active</option>
                      <option value="INACTIVE">Inactive</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="form-footer">
            <div className="d-flex justify-content-between align-items-center">
              <button
                type="button"
                className="btn btn-secondary px-4"
                onClick={() => navigate("/courses")}
                disabled={loading}
              >
                <FaArrowLeft className="me-1" />
                Cancel
              </button>

              <button
                type="submit"
                className="btn btn-primary btn-lg px-5 shadow"
                disabled={loading}
              >
                {loading ? (
                  <>
                    <FaSpinner className="spin-icon me-2" />
                    Creating...
                  </>
                ) : (
                  <>
                    <FaSave className="me-2" />
                    Create Course
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* STYLES */}
      <style>{`
 
        .form-container {
          animation: fadeIn 0.8s ease;
        }

        .form-container .form-wrapper {
          background: #ffffff;
          border: 1px solid #e5eaf0;
          border-radius: 16px;
          box-shadow: 0 8px 30px rgba(14, 55, 70, 0.08);
          overflow: hidden;
        }

        .form-container .form-body {
          padding: 1.5rem 1.75rem 1.75rem;
          background: #ffffff;
        }

        .form-container .form-section-card {
          background: #ffffff;
          border: 1px solid #e5eaf0;
          border-radius: 14px;
          padding: 1.35rem 1.5rem 1.5rem;
          margin-bottom: 1.25rem;
          box-shadow: 0 1px 2px rgba(14, 55, 70, 0.04);
        }

        .form-container .form-section-card:last-child {
          margin-bottom: 0;
        }

        .form-container .form-section-heading {
          display: flex;
          align-items: center;
          gap: 10px;
          margin-bottom: 15px;
          font-size: 16px;
          font-weight: 600;
          line-height: 1.3;
          color: #0e3746;
        }

        .form-container .form-section-divider {
          width: 100%;
          height: 0;
          margin: 0 0 18px;
          border: 0;
          border-top: 1px solid #d5e0e5;
        }

        .form-container .form-section-icon {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
          width: 32px;
          height: 32px;
          border-radius: 9px;
          background: rgba(34, 184, 230, 0.12);
          color: #22b8e6;
          font-size: 15px;
        }

        .form-container .form-footer {
          background: #fafbfc;
          padding: 1.15rem 1.75rem;
          border-top: 1px solid #e5eaf0;
        }

        .form-container .form-footer > .d-flex {
          gap: 12px;
        }

        .form-container .form-footer .btn-secondary {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-height: 48px;
          padding-top: 0.55rem;
          padding-bottom: 0.55rem;
          padding-left: 20px !important;
          padding-right: 20px !important;
          font-size: 14px;
          font-weight: 600;
          line-height: 1.2;
          color: #0e3746;
          background-color: #ffffff;
          border: 1px solid #d5e0e5;
          border-radius: 10px;
          box-shadow: none;
          transition:
            background-color 0.2s ease,
            border-color 0.2s ease,
            color 0.2s ease;
        }

        .form-container .form-footer .btn-secondary:disabled,
        .form-container .form-footer .btn-secondary:disabled:hover {
          background-color: #f5f7f8;
          border-color: #d5e0e5;
          color: #7b8794;
          transform: none;
          box-shadow: none;
          cursor: not-allowed;
          opacity: 1;
        }

        .form-container .form-footer .btn-primary {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-height: 48px;
          min-width: 190px;
          padding-top: 0.55rem;
          padding-bottom: 0.55rem;
          padding-left: 26px !important;
          padding-right: 26px !important;
          font-size: 15px;
          font-weight: 600;
          line-height: 1.2;
          color: #ffffff;
          background-color: #0e3746;
          border: 1px solid #0e3746;
          border-radius: 10px;
          box-shadow: 0 4px 14px rgba(14, 55, 70, 0.18);
          transition:
            background-color 0.2s ease,
            border-color 0.2s ease,
            box-shadow 0.2s ease;
        }

        .form-container .form-footer .btn-primary:disabled,
        .form-container .form-footer .btn-primary:disabled:hover {
          background-color: #5b7480;
          border-color: #5b7480;
          color: #ffffff;
          transform: none;
          box-shadow: none;
          cursor: not-allowed;
          opacity: 1;
        }

        .form-container .form-group {
          margin-bottom: 0;
        }

        .form-container .form-section-card .form-group > .d-flex {
          position: relative;
          height: 19.6px;
          min-height: 19.6px;
        }

        .form-container .form-section-card .form-group > .d-flex > .code-mode-toggle {
          position: absolute;
          top: 50%;
          right: 0;
          transform: translateY(-50%);
        }

        .form-container .code-mode-toggle {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 5px;
          height: 30px;
          min-height: 30px;
          padding: 0 9px;
          font-size: 12.5px;
          font-weight: 600;
          line-height: 1;
          border-radius: 8px;
          white-space: nowrap;
          transition: background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease;
        }

        .form-container .code-mode-toggle.btn-outline-secondary {
          background-color: #ffffff;
          border: 1px solid #d5e0e5;
          color: #52636b;
        }

        .form-container .code-mode-toggle.btn-outline-secondary:hover:not(:disabled) {
          background-color: #f4f8fa;
          border-color: #b9cbd3;
          color: #344454;
        }

        .form-container .form-label {
          display: flex;
          align-items: center;
          margin-bottom: 8px;
          font-size: 14px;
          font-weight: 600;
          line-height: 1.4;
          color: #344454;
        }

        .form-container .label-icon {
          color: #0e3746;
          font-size: 14px;
        }

        .form-container .form-control,
        .form-container .form-select {
          display: block;
          width: 100%;
          height: 48px;
          min-height: 48px;
          padding: 0.6rem 1rem;
          font-size: 15px;
          font-weight: 400;
          line-height: 1.4;
          color: #1f2d3a;
          background-color: #ffffff;
          border: 1px solid #dce4e9;
          border-radius: 10px;
          box-shadow: none;
          transition: border-color 0.2s ease, box-shadow 0.2s ease;
        }

        .form-container .form-select {
          padding-right: 2.25rem;
        }

        .form-container .form-control::placeholder {
          color: #7b8794;
          opacity: 1;
        }

        .form-container .form-control:focus,
        .form-container .form-select:focus {
          border-color: #0e3746;
          box-shadow: 0 0 0 3px rgba(34, 184, 230, 0.18);
          outline: none;
          transform: none;
        }

        .form-container .dropdown-container {
          position: relative;
          transition: all 0.3s ease;
        }

        .form-container .dropdown-open {
          animation: dropdownBounce 0.5s ease;
        }

        .form-container .code-preview {
          position: relative;
        }

        .form-container .code-blink {
          animation: codeBlink 0.5s ease;
        }

        .form-container .form-text,
        .form-container small.text-muted {
          display: block;
          margin-top: 6px;
          font-size: 12.5px;
          line-height: 1.5;
          color: #6b7a88;
        }

        .form-container .text-danger {
          color: #dc3545;
        }

        .form-container small.text-danger {
          font-size: 12.5px;
          line-height: 1.5;
        }

        .form-container .duration-warning {
          display: flex;
          align-items: flex-start;
          gap: 10px;
          margin-top: 10px;
          padding: 12px;
          background: #FFF8E8;
          border: 1px solid #F2D49A;
          border-radius: 8px;
        }

        .form-container .duration-warning-icon {
          flex-shrink: 0;
          margin-top: 1px;
          color: #B7791F;
          font-size: 16px;
        }

        .form-container .duration-warning-content {
          flex: 1;
          min-width: 0;
        }

        .form-container .duration-warning-heading {
          font-size: 13px;
          font-weight: 700;
          line-height: 1.3;
          color: #7A4A12;
        }

        .form-container .duration-warning-message {
          margin-top: 3px;
          font-size: 12.5px;
          line-height: 1.5;
          color: #7A4A12;
        }

        .form-container .duration-warning-guidance {
          margin-top: 4px;
          font-size: 12px;
          line-height: 1.5;
          color: #8A6A3A;
        }

        .alert {
          border-radius: 12px;
          border: none;
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
        }

        .animate-alert {
          animation: slideIn 0.5s ease;
        }

        .spin-icon {
          animation: spin 1s linear infinite;
        }

/* HOVER EFFECTS */
        .form-container .form-footer .btn-secondary:hover:not(:disabled) {
          background-color: #f0f7f8;
          border-color: #b9cbd3;
          color: #0e3746;
          transform: none;
          box-shadow: none;
        }

        .form-container .form-footer .btn-primary:hover:not(:disabled) {
          background-color: #092d39;
          border-color: #092d39;
          color: #ffffff;
          box-shadow: 0 6px 18px rgba(14, 55, 70, 0.24);
          transform: none;
        }

        /* ANIMATIONS */
        @keyframes fadeIn {
          from {
            opacity: 0;
            transform: translateY(20px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        @keyframes slideIn {
          from {
            opacity: 0;
            transform: translateX(-20px);
          }
          to {
            opacity: 1;
            transform: translateX(0);
          }
        }

        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }

        @keyframes dropdownBounce {
          0%, 100% { transform: scale(1); }
          50% { transform: scale(1.02); }
        }

        @keyframes codeBlink {
          0%, 100% { box-shadow: 0 0 0 0 rgba(14, 55, 70, 0.2); }
          50% { box-shadow: 0 0 0 8px rgba(14, 55, 70, 0.1); }
        }

        /* =====================================================
           RESPONSIVE - TABLET & MOBILE
           ===================================================== */

        @media (max-width: 992px) {
          .add-course-page {
            padding-left: 1.25rem !important;
            padding-right: 1.25rem !important;
          }

          .add-course-page > div:first-of-type {
            height: auto !important;
            margin: 0 0 1rem !important;
            padding-top: 0 !important;
          }

          .form-container .form-wrapper {
            border-radius: 14px;
          }

          .form-container .form-body {
            padding: 1.25rem;
          }

          .form-container .form-section-card {
            padding: 1.15rem 1.15rem 1.25rem;
          }

          .form-container .form-section-heading {
            margin-bottom: 15px;
            font-size: 15.5px;
          }

          .form-container .form-label {
            font-size: 14px;
            margin-bottom: 8px;
          }

          .form-container .form-control,
          .form-container .form-select {
            height: 48px;
            min-height: 48px;
            font-size: 15px;
          }

          .form-container .form-footer {
            padding: 1rem 1.25rem;
          }

          .form-container .form-footer > .d-flex {
            gap: 0.75rem;
          }

          .form-container .form-footer .btn {
            min-height: 48px;
          }

          .form-container .form-footer .btn-primary {
            min-width: 190px;
          }
        }

        @media (max-width: 576px) {
          .add-course-page {
            padding-left: 0.75rem !important;
            padding-right: 0.75rem !important;
          }

          .add-course-page > div:first-of-type {
            margin-bottom: 0.75rem !important;
          }

          .form-container .form-wrapper {
            border-radius: 12px;
          }

          .form-container .form-body {
            padding: 1rem;
          }

          .form-container .form-section-card {
            padding: 1rem 0.95rem 1.1rem;
            border-radius: 12px;
          }

          .form-container .form-section-heading {
            margin-bottom: 14px;
            font-size: 15px;
          }

          .form-container .form-section-icon {
            width: 28px;
            height: 28px;
            font-size: 14px;
          }

          .form-container .form-label {
            font-size: 14px;
            margin-bottom: 8px;
          }

          .form-container .form-control,
          .form-container .form-select {
            height: 46px;
            min-height: 46px;
            padding: 0.55rem 0.85rem;
            font-size: 15px;
          }

          .form-container .form-select {
            padding-right: 2.25rem;
          }

          .form-container .form-footer {
            padding: 0.85rem 1rem;
          }

          .form-container .form-footer > .d-flex {
            flex-direction: row !important;
            align-items: stretch !important;
            gap: 0.6rem;
          }

          .form-container .form-footer .btn {
            width: auto !important;
            min-width: 0;
            min-height: 48px;
            flex: 1;
            white-space: normal;
            padding: 0.6rem 0.75rem !important;
            font-size: 14px;
          }

          .form-container .form-footer .btn-primary {
            font-size: 15px;
            min-width: 0;
          }
        }
      `}</style>
    </div>
  );
}