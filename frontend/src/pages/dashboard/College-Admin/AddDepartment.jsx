import { useContext, useState, useEffect } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { AuthContext } from "../../../auth/AuthContext";
import api from "../../../api/axios";
import Breadcrumb from "../../../components/Breadcrumb";
import PageHeader from "../../../components/PageHeader";
import ApiError from "../../../components/ApiError";
import { logger } from "../../../utils/logger";
import { showSuccess } from "../../../utils/toast";

import {
  FaBuilding,
  FaSave,
  FaArrowLeft,
  FaInfoCircle,
  FaGraduationCap,
  FaChalkboardTeacher,
  FaUsers,
  FaCalendarAlt,
  FaToggleOn,
  FaToggleOff,
  FaBookOpen,
  FaSync,
  FaExclamationTriangle,
  FaSpinner,
  FaMagic,
  FaKeyboard,
  FaCopy,
  FaCheck
} from "react-icons/fa";

export default function AddDepartment() {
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
  const [formData, setFormData] = useState({
    name: "",
    code: "",
    type: "ACADEMIC",
    status: "ACTIVE",
    programsOffered: [],
    startYear: "",
    sanctionedFacultyCount: "",
    sanctionedStudentIntake: ""
  });

  const [isAutoCode, setIsAutoCode] = useState(true); // Auto-generate mode
  const [copied, setCopied] = useState(false); // Copy feedback
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showHelp, setShowHelp] = useState(false);
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false); // Track form submission attempt

  /* ================= AUTO-GENERATE CODE LOGIC ================= */
  const generateCode = (name) => {
    if (!name.trim()) return "";
    
    // Clean and split name
    const words = name
      .trim()
      .replace(/[^a-zA-Z0-9\s]/g, '')
      .split(/\s+/)
      .filter(word => word.length > 0);
    
    if (words.length === 0) return "";
    
    // Generate code: First 3 letters of first word + first letter of second word (if exists)
    let code = words[0].substring(0, 3).toUpperCase();
    
    if (words.length > 1) {
      code += words[1].charAt(0).toUpperCase();
    } else if (words[0].length > 3) {
      code += words[0].charAt(3).toUpperCase();
    }
    
    // Ensure minimum 3 characters
    while (code.length < 3) {
      code += "X";
    }
    
    return code.substring(0, 6); // Max 6 characters
  };

  /* ================= AUTO-UPDATE CODE WHEN NAME CHANGES ================= */
  useEffect(() => {
    if (isAutoCode && formData.name) {
      const newCode = generateCode(formData.name);
      setFormData(prev => ({ ...prev, code: newCode }));
    }
  }, [formData.name, isAutoCode]);

  /* ================= COPY CODE HANDLER ================= */
  const copyCode = () => {
    navigator.clipboard.writeText(formData.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  /* ================= TOGGLE CODE MODE ================= */
  const toggleCodeMode = () => {
    if (isAutoCode) {
      // Switching to manual - keep current auto-generated value
      setIsAutoCode(false);
    } else {
      // Switching back to auto - regenerate from current name
      setIsAutoCode(true);
      if (formData.name) {
        const newCode = generateCode(formData.name);
        setFormData(prev => ({ ...prev, code: newCode }));
      }
    }
  };

  /* ================= HANDLERS ================= */
  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData({ ...formData, [name]: value });
    setTouched({ ...touched, [name]: true });
  };

  const handleCheckbox = (program) => {
    setFormData((prev) => ({
      ...prev,
      programsOffered: prev.programsOffered.includes(program)
        ? prev.programsOffered.filter((p) => p !== program)
        : [...prev.programsOffered, program]
    }));
    setTouched({ ...touched, programsOffered: true });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitted(true);
    setLoading(true);
    setError("");

    // Basic validation
    if (!formData.name || !formData.code || formData.programsOffered.length === 0) {
      setError("Please fill all required fields marked with *");
      setLoading(false);
      return;
    }

    try {
      await api.post("/departments", {
        ...formData,
        startYear: Number(formData.startYear),
        sanctionedFacultyCount: Number(formData.sanctionedFacultyCount),
        sanctionedStudentIntake: Number(formData.sanctionedStudentIntake)
      });

      showSuccess("Department created successfully!");

      // Reset form
      setFormData({
        name: "",
        code: "",
        type: "ACADEMIC",
        status: "ACTIVE",
        programsOffered: [],
        startYear: "",
        sanctionedFacultyCount: "",
        sanctionedStudentIntake: ""
      });
      setIsAutoCode(true);
      setTouched({});
      setSubmitted(false);
      
      setTimeout(() => {
        navigate("/departments");
      }, 2000);
    } catch (err) {
      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      if (statusCode === 401 || (errorCode && AUTH_ERROR_CODES.has(errorCode))) {
        logger.error("Auth error creating department:", statusCode, errorCode);
        setError({
          message: "Authentication error occurred.",
          statusCode,
          errorCode,
        });
      } else {
        setError(err.response?.data?.message || "Failed to create department. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  };

  /* ================= VALIDATION ================= */
  const getError = (field) => {
    if (!touched[field] && !(field === 'programsOffered' && submitted)) return null;
    if (field === 'name' && !formData.name) return "Department name is required";
    if (field === 'code' && !formData.code) return "Department code is required";
    if (field === 'programsOffered' && formData.programsOffered.length === 0) return "Select at least one program";
    return null;
  };

  return (
    <div className="container-fluid department-form-page pt-2 pb-3 pb-md-4 animate-fade-in">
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
              { label: "Departments", path: "/departments" },
              { label: "Add New Department" },
            ]}
          />
        </div>
      </div>
      {error && typeof error === 'object' && !loading && (
        <ApiError
          title="Department Creation Error"
          message={error.message}
          statusCode={error.statusCode}
          errorCode={error.errorCode}
          onGoBack={() => navigate(-1)}
        />
      )}

      {/* ================= PAGE HEADER ================= */}

        <PageHeader
          icon={FaBuilding}
          title="Add New Department"
          subtitle="Create and configure a new academic department"
          onBack={() => navigate("/departments")}
          backLabel="Back to Departments"
          actions={
            <button
              type="button"
              onClick={() => setShowHelp(!showHelp)}
              title="Department Creation Help"
              className="department-header-help"
            >
              <FaInfoCircle />
              <span>Help</span>
            </button>
          }
        />

      {/* ================= HELP SECTION ================= */}
      {showHelp && (
        <div className="alert alert-info border-0 bg-info bg-opacity-10 rounded-4 mb-3 mb-md-4 animate-fade-in">
          <div className="d-flex align-items-start gap-2">
            <FaInfoCircle className="mt-1 flex-shrink-0" size={20} />
            <div>
              <h6 className="fw-bold mb-1">Department Creation Guide</h6>
              <ul className="mb-0 small ps-3">
                <li><strong>Department Name *</strong>: Official full name (e.g., "Computer Science Engineering")</li>
                <li><strong>Department Code *</strong>: 
                  <ul className="mt-1 mb-0 ps-3">
                    <li>💡 <strong>Auto Mode (Recommended)</strong>: Code auto-generates from department name</li>
                    <li>⌨️ <strong>Manual Mode</strong>: Click "Manual" button to enter custom code</li>
                    <li>Max 6 characters, uppercase letters only</li>
                  </ul>
                </li>
                <li><strong>Programs Offered *</strong>: Select all applicable academic levels (UG, PG, etc.)</li>
                <li><strong>Capacity</strong>: Enter sanctioned faculty count and student intake numbers</li>
                <li>All fields marked with <span className="text-danger">*</span> are required</li>
              </ul>
              <button 
                onClick={() => setShowHelp(false)} 
                className="btn btn-sm btn-outline-info mt-2 px-3"
              >
                Got it!
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= ALERTS ================= */}
      {error && typeof error === 'string' && (
        <div className="alert alert-danger d-flex align-items-center alert-dismissible fade show mb-3 mb-md-4 animate-slide-down" role="alert">
          <FaExclamationTriangle className="me-2 flex-shrink-0" size={20} />
          <div><strong>Error:</strong> {error}</div>
          <button type="button" className="btn-close" onClick={() => setError("")}></button>
        </div>
      )}

      {/* ================= FORM CARD ================= */}
      <div className="card border-0 shadow-lg rounded-4 overflow-hidden animate-fade-in-up">
        <div className="card-header bg-gradient-primary text-white py-3 py-md-4" style={{ background: '#0E3746' }}>
          <h2 className="h5 h6-md fw-bold mb-0 d-flex align-items-center gap-2">
            <FaBuilding /> Department Details
          </h2>
        </div>
        
        <form onSubmit={handleSubmit}>
          <div className="card-body p-3 p-md-4">
            {/* BASIC INFO SECTION */}
            <div className="section-group mb-4">
              <h3 className="section-title">
                <FaGraduationCap className="me-2" /> Basic Information
              </h3>
              <div className="row g-3">
                <div className="col-md-6">
                  <div className="form-group">
                    <label className="form-label fw-semibold basic-info-label d-flex align-items-center justify-content-between">
                      <span className="basic-info-label-text">
                        Department Name <span className="text-danger">*</span>
                      </span>
                    </label>
                    <div className="input-with-icon">
                      <FaGraduationCap className="input-icon text-primary" />
                      <input
                        type="text"
                        className={`form-control ${touched.name && !formData.name ? 'is-invalid' : ''}`}
                        name="name"
                        value={formData.name}
                        onChange={handleChange}
                        onBlur={() => setTouched({...touched, name: true})}
                        placeholder="e.g., Computer Science Engineering"
                        required
                        autoFocus
                      />
                    </div>
                    {getError('name') && <div className="invalid-feedback d-block">{getError('name')}</div>}
                    <small className="form-text text-muted mt-1">
                      <FaInfoCircle className="me-1" size={12} />
                      Full official name of the department
                    </small>
                  </div>
                </div>
                
                <div className="col-md-6">
                  <div className="form-group">
                    <label className="form-label fw-semibold basic-info-label d-flex align-items-center justify-content-between">
                      <span className="basic-info-label-text">
                        Department Code <span className="text-danger">*</span>
                        <FaInfoCircle 
                          className="ms-1 text-primary cursor-help" 
                          size={14} 
                          title="Auto-generates from department name. Click 'Manual' to override."
                        />
                      </span>
                      <div className="code-mode-toggle basic-info-code-toggle">
                        <button
                          type="button"
                          className={`btn btn-sm ${isAutoCode ? 'btn-primary' : 'btn-outline-secondary'}`}
                          onClick={toggleCodeMode}
                          title={isAutoCode ? "Switch to manual entry" : "Switch to auto-generate"}
                        >
                          {isAutoCode ? (
                            <>
                              <FaMagic className="me-1 blink" /> Auto
                            </>
                          ) : (
                            <>
                              <FaKeyboard className="me-1" /> Manual
                            </>
                          )}
                        </button>
                      </div>
                    </label>
                    <div className="input-group input-with-icon">
                      <span className="input-group-text bg-light border-end-0">
                        <FaBookOpen className="text-primary" />
                      </span>
                      <input
                        type="text"
                        className={`form-control ${touched.code && !formData.code ? 'is-invalid' : ''}`}
                        name="code"
                        value={formData.code}
                        onChange={handleChange}
                        onBlur={() => setTouched({...touched, code: true})}
                        placeholder={isAutoCode ? "Auto-generated..." : "e.g., CSE"}
                        disabled={isAutoCode}
                        required
                        maxLength="6"
                        style={{ textTransform: 'uppercase' }}
                      />
                      <button
                        className="btn btn-outline-secondary"
                        type="button"
                        onClick={copyCode}
                        disabled={!formData.code}
                        title="Copy code"
                      >
                        {copied ? (
                          <FaCheck className="text-success" size={14} />
                        ) : (
                          <FaCopy size={14} />
                        )}
                      </button>
                    </div>
                    {getError('code') && <div className="invalid-feedback d-block">{getError('code')}</div>}
                    <small className="form-text text-muted mt-1">
                      {isAutoCode ? (
                        <>
                          <FaMagic className="me-1 blink-slow" />
                          <span>
                            Auto-generated from department name.
                            {formData.name && formData.code && (
                              <span className="ms-1">
                                Current: <strong className="text-primary">{formData.code}</strong>
                              </span>
                            )}
                          </span>
                        </>
                      ) : (
                        <>
                          <FaKeyboard className="me-1" /> 
                          Manual entry mode. Max 6 uppercase characters.
                        </>
                      )}
                    </small>
                  </div>
                </div>
              </div>
            </div>

            {/* CONFIGURATION SECTION */}
            <div className="section-group mb-4">
              <h3 className="section-title">
                <FaToggleOn className="me-2" /> Configuration
              </h3>
              <div className="row g-3">
                <div className="col-md-6">
                  <div className="form-group">
                    <label className="form-label fw-semibold">Department Type</label>
                    <div className="input-with-icon">
                      <FaGraduationCap className="input-icon text-muted" />
                      <select
                        className="form-select"
                        name="type"
                        value={formData.type}
                        onChange={handleChange}
                      >
                        <option value="ACADEMIC">Academic Department</option>
                        <option value="ADMINISTRATIVE">Administrative Department</option>
                      </select>
                    </div>
                    <small className="form-text text-muted mt-1">
                      <FaInfoCircle className="me-1" size={12} />
                      Academic departments offer courses and programs
                    </small>
                  </div>
                </div>
                
                <div className="col-md-6">
                  <div className="form-group">
                    <label className="form-label fw-semibold">Status</label>
                    <div className="input-with-icon">
                      {formData.status === "ACTIVE" ? (
                        <FaToggleOn className="input-icon text-success" />
                      ) : (
                        <FaToggleOff className="input-icon text-danger" />
                      )}
                      <select
                        className="form-select"
                        name="status"
                        value={formData.status}
                        onChange={handleChange}
                      >
                        <option value="ACTIVE">Active</option>
                        <option value="INACTIVE">Inactive</option>
                      </select>
                    </div>
                    <small className="form-text text-muted mt-1">
                      <FaInfoCircle className="me-1" size={12} />
                      {formData.status === "ACTIVE" 
                        ? "Department is operational and visible" 
                        : "Department is temporarily disabled"}
                    </small>
                  </div>
                </div>
              </div>
            </div>

            {/* PROGRAMS SECTION */}
            <div className="section-group mb-4">
              <h3 className="section-title">
                <FaBookOpen className="me-2" /> Programs Offered
              </h3>
              <p className="programs-helper-text">
                <FaInfoCircle className="me-1" size={14} />
                Select all academic programs offered by this department. At least one program is required.
              </p>
              <div className="programs-grid">
                {["UG", "PG", "Diploma", "PhD"].map((program) => (
                  <div 
                    key={program} 
                    className={`program-card ${formData.programsOffered.includes(program) ? 'selected' : ''}`}
                    onClick={() => handleCheckbox(program)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleCheckbox(program); } }}
                    role="button"
                    tabIndex={0}
                    aria-pressed={formData.programsOffered.includes(program)}
                    aria-label={`Toggle ${program} program`}
                  >
                    <div className="form-check d-flex align-items-center gap-2 mb-0">
                      <input
                        type="checkbox"
                        className="form-check-input"
                        checked={formData.programsOffered.includes(program)}
                        onChange={() => {}} 
                        onClick={(e) => e.stopPropagation()}
                        id={`program-${program}`}
                        aria-label={program}
                      />
                      <label className="form-check-label fw-semibold mb-0" htmlFor={`program-${program}`}>
                        {program}
                      </label>
                    </div>
                    <small className="text-muted mt-1 d-block">
                      {program === "UG" && "Undergraduate (B.Tech, B.Sc)"}
                      {program === "PG" && "Postgraduate (M.Tech, M.Sc)"}
                      {program === "Diploma" && "Diploma Programs"}
                      {program === "PhD" && "Doctoral Programs"}
                    </small>
                  </div>
                ))}
              </div>
              {(submitted || touched.programsOffered) && formData.programsOffered.length === 0 && (
                <div className="programs-error mt-2">
                  <FaExclamationTriangle className="me-1" size={14} />
                  Please select at least one program
                </div>
              )}
            </div>

            {/* CAPACITY SECTION */}
            <div className="section-group">
              <h3 className="section-title">
                <FaUsers className="me-2" /> Capacity Details
              </h3>
              <div className="row g-3">
                <div className="col-md-4">
                  <div className="form-group">
                    <label className="form-label fw-semibold d-flex align-items-center gap-1">
                      Start Year
                    </label>
                    <div className="input-with-icon">
                      <FaCalendarAlt className="input-icon text-muted" />
                      <input
                        type="number"
                        className="form-control"
                        name="startYear"
                        value={formData.startYear}
                        onChange={handleChange}
                        placeholder="e.g., 2010"
                        min="1900"
                        max={new Date().getFullYear()}
                      />
                    </div>
                    <small className="form-text text-muted mt-1">
                      <FaInfoCircle className="me-1" size={12} />
                      Year department was established
                    </small>
                  </div>
                </div>
                
                <div className="col-md-4">
                  <div className="form-group">
                    <label className="form-label fw-semibold d-flex align-items-center gap-1">
                      Sanctioned Faculty
                    </label>
                    <div className="input-with-icon">
                      <FaChalkboardTeacher className="input-icon text-primary" />
                      <input
                        type="number"
                        className="form-control"
                        name="sanctionedFacultyCount"
                        value={formData.sanctionedFacultyCount}
                        onChange={handleChange}
                        placeholder="e.g., 25"
                        min="0"
                      />
                    </div>
                    <small className="form-text text-muted mt-1">
                      <FaInfoCircle className="me-1" size={12} />
                      Approved faculty positions
                    </small>
                  </div>
                </div>
                
                <div className="col-md-4">
                  <div className="form-group">
                    <label className="form-label fw-semibold d-flex align-items-center gap-1">
                      Student Intake
                    </label>
                    <div className="input-with-icon">
                      <FaUsers className="input-icon text-success" />
                      <input
                        type="number"
                        className="form-control"
                        name="sanctionedStudentIntake"
                        value={formData.sanctionedStudentIntake}
                        onChange={handleChange}
                        placeholder="e.g., 120"
                        min="0"
                      />
                    </div>
                    <small className="form-text text-muted mt-1">
                      <FaInfoCircle className="me-1" size={12} />
                      Annual student admission capacity
                    </small>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* ================= FORM FOOTER ================= */}
          <div className="card-footer department-form-footer bg-light py-3 d-flex flex-column flex-md-row justify-content-between align-items-center gap-3">
            <div className="d-flex gap-2 flex-wrap department-footer-left">
              <button
                type="button"
                className="btn department-footer-btn department-footer-back d-flex align-items-center gap-2"
                onClick={() => navigate("/departments")}
              >
                <FaArrowLeft /> Back to List
              </button>

              <button
                type="button"
                className="btn department-footer-btn department-footer-reset d-flex align-items-center gap-2"
                onClick={() => {
                  setFormData({
                    name: "",
                    code: "",
                    type: "ACADEMIC",
                    status: "ACTIVE",
                    programsOffered: [],
                    startYear: "",
                    sanctionedFacultyCount: "",
                    sanctionedStudentIntake: ""
                  });
                  setIsAutoCode(true);
                  setTouched({});
                  setError("");
                }}
              >
                <FaSync /> Reset Form
              </button>
            </div>

            <button
              type="submit"
              className="btn department-footer-btn department-footer-primary d-flex align-items-center gap-2"
              disabled={loading || !formData.name || !formData.code || formData.programsOffered.length === 0}
            >
              {loading ? (
                <>
                  <FaSpinner className="spin-icon" /> Creating...
                </>
              ) : (
                <>
                  <FaSave /> Create Department
                </>
              )}
            </button>
          </div>
        </form>
      </div>

      {/* ================= FOOTER ================= */}
      <div className="card border-0 shadow-lg rounded-4 overflow-hidden mt-3 mt-md-4 animate-fade-in-up">
        <div className="card-body p-3 p-md-4 bg-light">
          <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-center gap-3">
            <div className="text-center text-md-start">
              <p className="mb-1">
                <small className="text-muted">
                  <FaBuilding className="me-1" />
                  Department Creation Form | Smart College ERP
                </small>
              </p>
              <p className="mb-0">
                <small className="text-muted">
                  Fields marked with <span className="text-danger">*</span> are required | 
                  <span className="ms-1">
                    <FaMagic className="me-1 blink-slow" /> 
                    Code auto-generates from department name
                  </span>
                </small>
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* ================= STYLES ================= */}
      <style>{`
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(20px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes slideDown {
          from { opacity: 0; transform: translateY(-20px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes slideUp {
          from { opacity: 0; transform: translateY(30px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes pulse {
          0% { transform: scale(1); box-shadow: 0 0 0 0 rgba(26, 75, 109, 0.4); }
          70% { transform: scale(1.02); box-shadow: 0 0 0 10px rgba(26, 75, 109, 0); }
          100% { transform: scale(1); box-shadow: 0 0 0 0 rgba(26, 75, 109, 0); }
        }
        @keyframes blink {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.4; }
        }
        @keyframes lift {
          to { transform: translateY(-5px); box-shadow: 0 10px 25px rgba(0,0,0,0.15); }
        }
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
        @keyframes float {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-10px); }
        }
        @keyframes gradientShift {
          0% { background-position: 0% 50%; }
          50% { background-position: 100% 50%; }
          100% { background-position: 0% 50%; }
        }

        .animate-fade-in { animation: fadeIn 0.6s ease-out forwards; }
        .animate-slide-down { animation: slideDown 0.5s ease-out forwards; }
        .animate-fade-in-up { animation: slideUp 0.6s ease-out forwards; }
        .pulse-icon { animation: pulse 2s infinite; }
        .blink { animation: blink 1.5s infinite; }
        .blink-slow { animation: blink 2.5s infinite; }
        .hover-lift:hover { animation: lift 0.3s ease forwards; }
        .spin-icon { animation: spin 1s linear infinite; }
        .float-badge { animation: float 3s ease-in-out infinite; }
        .pulse-button { position: relative; overflow: hidden; }
        .pulse-button::after {
          content: '';
          position: absolute;
          top: 50%;
          left: 50%;
          width: 5px;
          height: 5px;
          background: rgba(255,255,255,0.5);
          opacity: 0;
          border-radius: 100%;
          transform: scale(1, 1) translate(-50%);
          transform-origin: 50% 50%;
        }
        .pulse-button:focus:not(:active)::after {
          animation: ripple 1s ease-out;
        }
        @keyframes ripple {
          0% { transform: scale(0, 0); opacity: 0.5; }
          100% { transform: scale(100, 100); opacity: 0; }
        }

        .bg-gradient-primary {
          background: linear-gradient(135deg, #1a4b6d 0%, #0f3a4a 100%);
          background-size: 200% 200%;
          animation: gradientShift 8s ease infinite;
        }

        .form-logo-container {
          width: 60px;
          height: 60px;
          box-shadow: 0 8px 25px rgba(26, 75, 109, 0.4);
        }

        .section-group {
          padding: 1.5rem;
          background: rgba(248, 250, 249, 0.7);
          border-radius: 12px;
          border: 1px solid #e2e8f0;
          transition: all 0.3s ease;
        }
        .section-group:hover {
          background: rgba(241, 245, 249, 0.9);
          border-color: #cbd5e1;
          box-shadow: 0 4px 6px rgba(0,0,0,0.05);
        }

        .section-title {
          font-size: 1.1rem;
          font-weight: 700;
          color: #1e293b;
          margin-bottom: 1.25rem;
          padding-bottom: 0.75rem;
          border-bottom: 2px solid #e2e8f0;
          display: flex;
          align-items: center;
        }

        .input-with-icon {
          position: relative;
        }
        .input-icon {
          position: absolute;
          left: 12px;
          top: 50%;
          transform: translateY(-50%);
          opacity: 0.6;
        }
        .form-control, .form-select {
          padding-left: 2.75rem !important;
        }

        .code-mode-toggle {
          display: flex;
          align-items: center;
        }
        .basic-info-label {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          height: 2rem;
          margin-bottom: 0.5rem;
          line-height: 1.4;
        }
        .basic-info-label-text {
          display: flex;
          align-items: center;
          gap: 4px;
          min-width: 0;
          white-space: nowrap;
          flex-shrink: 0;
        }
        .basic-info-code-toggle {
          display: flex;
          align-items: center;
          flex-shrink: 0;
        }
        .code-mode-toggle .btn {
          transition: all 0.3s ease;
          padding: 0.25rem 0.5rem;
        }
        .code-mode-toggle .btn:hover {
          transform: translateY(-1px);
        }

        .programs-helper-text {
          display: flex;
          align-items: center;
          gap: 0.2rem;
          color: #64748b;
          font-size: 0.875rem;
          line-height: 1.5;
          margin-bottom: 0.5rem;
          padding: 0.5rem 0;
        }
        .programs-helper-text svg {
          align-self: flex-start;
          margin-top: calc((1.5em - 14px) / 2);
          margin-right: 0;
          flex-shrink: 0;
        }

        .department-form-page .card-body > .section-group:first-child .form-text {
          display: flex;
          align-items: center;
          gap: 0.2rem;
          line-height: 1.5;
        }
        .department-form-page .card-body > .section-group:first-child .row > .col-md-6:first-child .form-text svg {
          align-self: flex-start;
          margin-top: calc((1.5em - 12px) / 2);
          margin-right: 0;
          flex-shrink: 0;
        }
        .department-form-page .card-body > .section-group:first-child .row > .col-md-6:last-child .form-text svg {
          align-self: flex-start;
          margin-top: calc((1.5em - 14px) / 2);
          margin-right: 0;
          flex-shrink: 0;
        }
        .department-form-page .card-body > .section-group:nth-child(2) .form-text {
          display: flex;
          align-items: center;
          gap: 0.2rem;
          line-height: 1.5;
        }
        .department-form-page .card-body > .section-group:nth-child(2) .form-text svg {
          align-self: flex-start;
          margin-top: calc((1.5em - 12px) / 2);
          margin-right: 0;
          flex-shrink: 0;
        }
        .department-form-page .card-body > .section-group:nth-child(4) .form-text {
          display: flex;
          align-items: center;
          gap: 0.2rem;
          line-height: 1.5;
        }
        .department-form-page .card-body > .section-group:nth-child(4) .form-text svg {
          align-self: flex-start;
          margin-top: calc((1.5em - 12px) / 2);
          margin-right: 0;
          flex-shrink: 0;
        }

        .programs-error {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          color: #dc2626;
          font-size: 0.875rem;
          padding: 0.75rem 1rem;
          background: #fef2f2;
          border: 1px solid #fecaca;
          border-radius: 8px;
        }
        .programs-error .fa-exclamation-triangle {
          flex-shrink: 0;
        }

        .programs-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 1rem;
        }
        .program-card {
          padding: 1.25rem;
          border: 2px solid #E5EAF0;
          border-radius: 12px;
          cursor: pointer;
          transition: all 0.2s ease;
          background: white;
        }
        .program-card:hover {
          transform: translateY(-1px);
          box-shadow: 0 4px 12px rgba(14, 55, 70, 0.08);
          border-color: #0E3746;
          background: rgba(14, 55, 70, 0.02);
        }
        .program-card:focus-visible {
          outline: none;
          box-shadow: 0 0 0 3px rgba(14, 55, 70, 0.3);
          border-color: #0E3746;
        }
        .program-card.selected {
          border-color: #0E3746;
          background: rgba(14, 55, 70, 0.06);
          box-shadow: 0 0 0 3px rgba(14, 55, 70, 0.15);
        }
        .program-card.selected .form-check-label {
          color: #0E3746;
          font-weight: 600;
        }
        .program-card.selected .form-check-input {
          border-color: #0E3746;
          background-color: #0E3746;
        }

        .department-form-page .department-form-footer {
          display: flex;
          flex-wrap: wrap;
          gap: 12px;
          align-items: center;
          background: #F8FAFB;
          border-top: 1px solid #E2E8F0;
          padding: 16px 20px;
        }
        @media (min-width: 768px) {
          .department-form-page .department-form-footer {
            flex-direction: row;
            justify-content: space-between;
          }
        }
        @media (max-width: 767.98px) {
          .department-form-page .department-form-footer {
            flex-direction: column;
            align-items: stretch;
            justify-content: flex-start;
            padding: 14px;
          }
          .department-form-page .department-footer-left {
            width: 100%;
          }
          .department-form-page .department-form-footer .department-footer-primary {
            width: 100%;
          }
        }
        .department-form-page .department-footer-left {
          display: flex;
          align-items: center;
          gap: 10px;
          flex-wrap: wrap;
        }
        .department-form-page .department-form-footer .department-footer-btn {
          height: 44px;
          min-height: 44px;
          padding: 0 16px;
          font-size: 14px;
          font-weight: 600;
          border-radius: 8px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          white-space: nowrap;
          transition: background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease, transform 0.1s ease;
        }
        .department-form-page .department-form-footer .department-footer-btn svg {
          width: 16px;
          height: 16px;
          flex-shrink: 0;
        }
        .department-form-page .department-form-footer .department-footer-back {
          background: #FFFFFF;
          border: 1px solid #D5DEE5;
          color: #164E63;
        }
        .department-form-page .department-form-footer .department-footer-back:hover,
        .department-form-page .department-form-footer .department-footer-back:focus-visible {
          background: #F0F7F8;
          border-color: #B9D8F0;
          color: #164E63;
          box-shadow: 0 2px 8px rgba(22, 78, 99, 0.08);
        }
        .department-form-page .department-form-footer .department-footer-reset {
          background: #FFFFFF;
          border: 1px solid #B9D8F0;
          color: #1677D2;
        }
        .department-form-page .department-form-footer .department-footer-reset:hover,
        .department-form-page .department-form-footer .department-footer-reset:focus-visible {
          background: #EFF6FF;
          border-color: #93C5FD;
          color: #1677D2;
          box-shadow: 0 2px 8px rgba(22, 119, 210, 0.1);
        }
        .department-form-page .department-form-footer .department-footer-primary {
          background: #0E3746;
          border: 1px solid #0E3746;
          color: #FFFFFF;
        }
        .department-form-page .department-form-footer .department-footer-primary:hover,
        .department-form-page .department-form-footer .department-footer-primary:focus-visible {
          background: #164E63;
          border-color: #164E63;
          color: #FFFFFF;
          box-shadow: 0 6px 18px rgba(14, 55, 70, 0.22);
        }
        .department-form-page .department-form-footer .department-footer-primary:active {
          background: #0B2C36;
          border-color: #0B2C36;
          color: #FFFFFF;
          transform: translateY(1px);
          box-shadow: none;
        }
        .department-form-page .department-form-footer .department-footer-primary:disabled {
          background: #5B7480;
          border-color: #5B7480;
          color: #FFFFFF;
          opacity: 1;
          cursor: not-allowed;
          box-shadow: none;
        }
        .department-form-page .department-form-footer .department-footer-primary:disabled:hover {
          background: #5B7480;
          border-color: #5B7480;
          color: #FFFFFF;
          box-shadow: none;
          transform: none;
        }

        .cursor-help {
          cursor: help;
        }
        .department-header-help {
  min-height: 48px;
  padding: 0 20px;
  border: 1px solid rgba(255, 255, 255, 0.35);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.12);
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s ease;
}

.department-header-help:hover {
  transform: translateY(-2px);
  background: rgba(255, 255, 255, 0.18);
  box-shadow: 0 5px 12px rgba(0, 0, 0, 0.12);
}
        @media (max-width: 992px) {
          .programs-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
        }

        @media (max-width: 768px) {
          .programs-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
          .form-logo-container {
            width: 50px;
            height: 50px;
          }
          .section-title {
            font-size: 1rem;
          }
          .btn-sm {
            padding: 0.25rem 0.5rem !important;
            font-size: 0.75rem !important;
          }
          .code-mode-toggle {
            width: 100%;
            justify-content: flex-end;
            margin-top: 0.5rem;
          }
        }

        @media (max-width: 576px) {
          .programs-grid {
            grid-template-columns: 1fr;
          }
          .form-logo-container {
            width: 45px;
            height: 45px;
          }
          .input-group .form-control {
            font-size: 0.9rem;
          }
        }


/* =========================================================
   ADD DEPARTMENT - RESPONSIVE FORM
   ========================================================= */

/* Tablet */
@media (min-width: 768px) and (max-width: 1024px) {
  .department-form-page {
    width: 100%;
    max-width: 100%;
    min-width: 0;
  }

  /* Form columns */
  .department-form-page .row.g-3 > .col-md-4,
  .department-form-page .row.g-3 > .col-md-6 {
    flex: 0 0 50%;
    max-width: 50%;
    min-width: 0;
  }

  .department-form-page .form-control,
  .department-form-page .form-select {
    width: 100%;
    min-width: 0;
  }

  /* Programs Offered */
  .department-form-page .programs-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }

  .department-form-page .program-card {
    min-width: 0;
  }

  /* Reduce section padding */
  .department-form-page .section-group {
    padding: 1rem;
  }

  /* Help button */
  .department-form-page .department-header-help {
    min-height: 40px;
    padding: 0 12px;
    font-size: 13px;
  }
}

/* Mobile */
@media (max-width: 767.98px) {
  .department-form-page {
    width: 100%;
    max-width: 100%;
    min-width: 0;
    padding-left: 12px;
    padding-right: 12px;
  }

  .department-form-page .row.g-3 > .col-md-4,
  .department-form-page .row.g-3 > .col-md-6 {
    flex: 0 0 100%;
    max-width: 100%;
    min-width: 0;
  }

  .department-form-page .form-control,
  .department-form-page .form-select {
    width: 100%;
    min-width: 0;
  }

  .department-form-page .programs-grid {
    grid-template-columns: 1fr;
    gap: 10px;
  }

  .department-form-page .program-card {
    width: 100%;
    min-width: 0;
  }

  .department-form-page .section-group {
    padding: 1rem;
  }

  .department-form-page .section-title {
    font-size: 1rem;
    line-height: 1.4;
  }

  .department-form-page .department-header-help {
    min-height: 38px;
    padding: 0 10px;
    font-size: 12px;
  }
}

/* Small mobile */
@media (max-width: 480px) {
  .department-form-page .section-group {
    padding: 0.85rem;
  }

  .department-form-page .program-card {
    padding: 12px;
  }
}


      `}</style>
    </div>
  );
}