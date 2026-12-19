import { useContext, useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { AuthContext } from "../../../auth/AuthContext";
import api from "../../../api/axios";
import ApiError from "../../../components/ApiError";
import Breadcrumb from "../../../components/Breadcrumb";
import PageHeader from "../../../components/PageHeader";
import Loading from "../../../components/Loading";
import { logger } from "../../../utils/logger";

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
  FaAward,
  FaCalendarAlt,
  FaMagic,
  FaKeyboard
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
  const [success, setSuccess] = useState(false);
  const [showCodePreview, setShowCodePreview] = useState(false);
  const [isAutoCode, setIsAutoCode] = useState(true);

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

    // Reset auto-generated code when department or name changes (preserve manual edits).
    // Selecting a department also clears the program level when it is not offered there.
    if (name === "department_id") {
      const dept = departments.find((dep) => String(dep._id) === String(value));
      const offered = normalizeProgramLevels(dept?.programsOffered);
      setFormData((prev) => ({
        ...prev,
        ...(isAutoCode ? { code: "" } : {}),
        ...(offered.length &&
        !offered.includes(String(prev.programLevel).toUpperCase())
          ? { programLevel: "" }
          : {}),
      }));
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
      return;
    }

    if (
      isProgramLevelRestricted &&
      !offeredProgramLevels.includes(String(formData.programLevel).toUpperCase())
    ) {
      setError(
        `Program level "${String(formData.programLevel || "—").toUpperCase()}" is not offered by the "${selectedDept.name}" department. Offered program levels: ${offeredProgramLevels.join(", ")}. Please select a valid program level.`
      );
      return;
    }

    if (!formData.name.trim()) {
      setError("Please enter course name");
      return;
    }

    const normalizedCode = String(formData.code || "").trim().toUpperCase();
    if (!normalizedCode) {
      setError("Please enter a course code");
      return;
    }
    if (!COURSE_CODE_REGEX.test(normalizedCode)) {
      setError(
        "Course code must be 2-20 characters using letters, numbers, hyphens, or underscores"
      );
      return;
    }

    if (!formData.durationSemesters || !formData.credits || !formData.maxStudents) {
      setError("Please fill all required fields");
      return;
    }

    const maxStudentsNum = Number(formData.maxStudents);
    if (!Number.isInteger(maxStudentsNum) || maxStudentsNum <= 0) {
      setError("Maximum Students must be greater than 0");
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

      setSuccess(true);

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
    <div className="container-fluid pt-2 pb-4">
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

      {success && (
        <div className="alert alert-success alert-dismissible fade show animate-alert" role="alert">
          <div className="d-flex align-items-center">
            <FaCheckCircle className="me-2" size={20} />
            <div>Course created successfully! Redirecting...</div>
          </div>
        </div>
      )}

      {/* FORM CARD */}
      <div className="form-container">
        <form onSubmit={handleSubmit} className="form-wrapper" noValidate>
          <div className="form-header">
            <h5 className="mb-0">
              <FaGraduationCap  className="me-2 text-primary" />
              Course Details
            </h5>
          </div>

          <div className="form-body">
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
              <div className="col-md-8">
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
                  />
                </div>
              </div>

              {/* COURSE CODE (AUTO / MANUAL) */}
              <div className="col-md-4">
                <div className="form-group">
                  <div className="d-flex justify-content-between align-items-center mb-2">
                    <label className="form-label mb-0">
                      <FaAward className="me-2 label-icon" />
                      Course Code <span className="text-danger">*</span>
                    </label>
                    <button
                      type="button"
                      className={`btn btn-sm ${isAutoCode ? "btn-primary" : "btn-outline-secondary"}`}
                      onClick={toggleCodeMode}
                      title={isAutoCode ? "Switch to manual entry" : "Switch to auto-generate"}
                      aria-label={isAutoCode ? "Switch to manual course code" : "Switch to auto-generate course code"}
                    >
                      {isAutoCode ? (
                        <>
                          <FaMagic className="me-1" /> Auto
                        </>
                      ) : (
                        <>
                          <FaKeyboard className="me-1" /> Manual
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
                    />
                    {formData.code && (
                      <span className="code-badge">
                        {isAutoCode ? "Auto" : "Manual"}
                      </span>
                    )}
                  </div>
                  <small className="text-muted">
                    {isAutoCode
                      ? "Auto-generated from department and course name. Click Auto to enter manually."
                      : "Enter 2-20 characters (letters, numbers, - or _). Click Manual to revert to Auto."}
                  </small>
                </div>
              </div>

              {/* COURSE TYPE */}
              <div className="col-md-6">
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
              <div className="col-md-6">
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
                  >
                    <option value="" disabled>Select program level</option>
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
                </div>
              </div>

              {/* PROGRAM DURATION (SEMESTERS) */}
              <div className="col-md-6">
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
                  />
                  <small className="text-muted d-block">
                    Total semesters in this program (e.g., BCA = 6 semesters). Years will be auto-calculated.
                  </small>
                  {(() => {
                    const semNum = Number(formData.durationSemesters);
                    const years = formData.durationYears ? Number(formData.durationYears) : Math.ceil(semNum / 2);
                    if (!semNum || isNaN(semNum)) return null;

                    let warningMsg = null;
                    if (formData.durationYears && semNum < 2 * Number(formData.durationYears)) {
                      warningMsg = `Warning: Duration (${semNum} semesters) is less than 2 × durationYears (${2 * Number(formData.durationYears)} semesters).`;
                    } else if (semNum <= 2) {
                      warningMsg = `Warning: ${semNum} semester(s) (${years} year) is unusually low. Degree programs like B.Tech typically require 8 semesters (4 years). Please verify you did not enter years instead of semesters.`;
                    } else if (formData.programLevel === "UG" && semNum < 6) {
                      warningMsg = `Warning: ${semNum} semester(s) is lower than typical undergraduate programs (usually 6–8 semesters).`;
                    }

                    if (!warningMsg) return null;
                    return (
                      <div
                        className="alert alert-warning py-2 px-3 mt-2 d-flex align-items-center gap-2"
                        style={{ fontSize: "12px", borderRadius: "8px", border: "1px solid #fcd34d", background: "#fef3c7", color: "#92400e" }}
                      >
                        <FaExclamationTriangle className="flex-shrink-0" />
                        <span>{warningMsg}</span>
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* CREDITS */}
              <div className="col-md-4">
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
                  />
                </div>
              </div>

              {/* MAX STUDENTS */}
              <div className="col-md-4">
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
              <div className="col-12">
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

        .form-wrapper {
          background: white;
          border-radius: 16px;
          box-shadow: 0 4px 20px rgba(0, 0, 0, 0.1);
          overflow: hidden;
        }

        .form-header {
          background: #0E3746;
          padding: 1.5rem 2rem;
          color: white;
          border-bottom: 3px solid rgba(255, 255, 255, 0.2);
        }

        .form-body {
          padding: 2.5rem;
        }

        .form-footer {
          background: #f8f9fa;
          padding: 1.5rem 2.5rem;
          border-top: 1px solid #e9ecef;
        }

        .form-group {
          margin-bottom: 1.5rem;
        }

        .form-label {
          font-weight: 600;
          color: #2c3e50;
          font-size: 0.95rem;
          margin-bottom: 0.75rem;
          display: flex;
          align-items: center;
        }

        .label-icon {
          color: #1a4b6d;
        }

        .form-control,
        .form-select {
          border: 2px solid #e9ecef;
          border-radius: 10px;
          padding: 0.75rem 1.25rem;
          font-size: 1rem;
          transition: all 0.3s ease;
        }

        .form-control:focus,
        .form-select:focus {
          border-color: #1a4b6d;
          box-shadow: 0 0 0 0.2rem rgba(26, 75, 109, 0.25);
          transform: translateY(-2px);
        }

        .dropdown-container {
          position: relative;
          transition: all 0.3s ease;
        }

        .dropdown-open {
          animation: dropdownBounce 0.5s ease;
        }

        .code-preview {
          position: relative;
        }

        .code-blink {
          animation: codeBlink 0.5s ease;
        }

        .code-badge {
          position: absolute;
          top: -10px;
          right: 10px;
          background: linear-gradient(135deg, #28a745, #20c997);
          color: white;
          padding: 0.25rem 0.75rem;
          border-radius: 20px;
          font-size: 0.75rem;
          font-weight: 600;
          box-shadow: 0 4px 12px rgba(40, 167, 69, 0.4);
          animation: badgeFloat 2s ease-in-out infinite;
        }

        .alert {
          border-radius: 12px;
          border: none;
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
        }

        .animate-alert {
          animation: slideIn 0.5s ease;
        }

        /* ANIMATIONS */
        @keyframes blink {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.5; transform: scale(0.95); }
        }

        @keyframes slideDown {
          from {
            opacity: 0;
            transform: translateY(-30px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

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
          0%, 100% { box-shadow: 0 0 0 0 rgba(26, 75, 109, 0.2); }
          50% { box-shadow: 0 0 0 8px rgba(26, 75, 109, 0.1); }
        }

        @keyframes badgeFloat {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-3px); }
        }

        .spin-icon {
          animation: spin 1s linear infinite;
        }

        /* HOVER EFFECTS */
        .btn-primary:hover {
          transform: translateY(-2px);
          box-shadow: 0 6px 20px rgba(26, 75, 109, 0.4);
        }

        .btn-secondary:hover {
          transform: translateY(-2px);
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
        }

        .hover-lift:hover { animation: lift 0.3s ease forwards; }
        @keyframes lift {
          to { transform: translateY(-5px); box-shadow: 0 10px 25px rgba(0, 0, 0, 0.15); }
        }

 /* =====================================================
   RESPONSIVE - TABLET & MOBILE
   Desktop remains unchanged
   ===================================================== */

@media (max-width: 992px) {

  /* PAGE CONTAINER */
  .container-fluid {
    padding: 1.25rem !important;
  }

  /* BREADCRUMB */
  .container-fluid > div:first-of-type {
    height: auto !important;
    margin: 0 0 1rem !important;
    padding-top: 0 !important;
  }

  /* HEADER / BANNER */
  .header-section {
    padding: 1.25rem 1.5rem !important;
    margin-bottom: 1.25rem !important;
    border-radius: 14px !important;
  }

  .header-section > .d-flex {
    gap: 1rem;
  }

.header-content {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
}

  .header-title {
    font-size: 1.5rem !important;
    line-height: 1.2;
    margin-bottom: 0.4rem;
  }

  .header-subtitle {
    font-size: 0.9rem;
    line-height: 1.4;
  }

  /* BACK BUTTON */
  .header-section .btn-outline-light {
    flex-shrink: 0;
    min-height: 44px;
    padding: 0.55rem 0.85rem !important;
    font-size: 0.85rem;
    border-radius: 8px;
    white-space: nowrap;
  }

  /* FORM CARD */
  .form-wrapper {
    border-radius: 14px;
  }

  .form-header {
    padding: 1rem 1.25rem;
  }

  .form-header h5 {
    font-size: 1.15rem;
  }

  .form-body {
    padding: 1.5rem !important;
  }

  .form-group {
    margin-bottom: 1.15rem;
  }

  .form-label {
    font-size: 0.9rem;
    margin-bottom: 0.5rem;
  }

  .form-control,
  .form-select {
    min-height: 46px;
    padding: 0.65rem 1rem;
    font-size: 0.9rem;
  }

  .form-body .row {
    --bs-gutter-y: 1.25rem;
  }

  /* FOOTER */
  .form-footer {
    padding: 1rem 1.5rem !important;
  }

  .form-footer > .d-flex {
    gap: 0.75rem;
  }

  .form-footer .btn {
    min-height: 46px;
    padding: 0.65rem 1rem !important;
    font-size: 0.9rem;
  }

  .form-footer .btn-primary {
    min-width: 150px;
  }
}


/* =====================================================
   MOBILE
   ===================================================== */

@media (max-width: 576px) {

  .container-fluid {
    padding: 0.75rem !important;
  }

  /* BREADCRUMB */
  .container-fluid > div:first-of-type {
    margin-bottom: 0.75rem !important;
  }

  /* HEADER / BANNER */
  .header-section {
    padding: 1rem !important;
    margin-bottom: 1rem !important;
    border-radius: 12px !important;
  }

  .header-section > .d-flex {
    flex-direction: column;
    align-items: stretch !important;
    gap: 0.75rem;
  }

  .header-content {
    width: 100%;
  }

  .header-title {
    font-size: 1.3rem !important;
    line-height: 1.2;
  }

  .header-icon {
    font-size: 1.1rem;
  }

  .header-subtitle {
    font-size: 0.8rem;
    line-height: 1.4;
  }

  /* COMPACT BACK BUTTON */
  .header-section .btn-outline-light {
    width: fit-content !important;
    min-height: 40px;
    padding: 0.45rem 0.75rem !important;
    font-size: 0.8rem;
    border-radius: 8px;
    align-self: flex-start;
  }

  /* FORM */
  .form-wrapper {
    border-radius: 12px;
  }

  .form-header {
    padding: 0.9rem 1rem;
  }

  .form-header h5 {
    font-size: 1rem;
  }

  .form-body {
    padding: 1rem !important;
  }

  .form-body .row {
    --bs-gutter-y: 0.9rem;
  }

  .form-group {
    margin-bottom: 0.85rem;
  }

  .form-label {
    font-size: 0.85rem;
    margin-bottom: 0.4rem;
  }

  .label-icon {
    margin-right: 0.35rem !important;
  }

  .form-control,
  .form-select {
    min-height: 44px;
    padding: 0.6rem 0.85rem;
    font-size: 0.85rem;
    border-radius: 9px;
  }

  .form-control::placeholder {
    font-size: 0.82rem;
  }

  /* FOOTER BUTTONS */
  .form-footer {
    padding: 0.85rem 1rem !important;
  }

  .form-footer > .d-flex {
    flex-direction: row !important;
    align-items: stretch !important;
    gap: 0.6rem;
  }

  .form-footer .btn {
    width: auto !important;
    min-height: 44px;
    flex: 1;
    padding: 0.6rem 0.75rem !important;
    font-size: 0.85rem;
  }

  .form-footer .btn-primary {
    min-width: 0;
  }
}
      `}</style>
    </div>
  );
}