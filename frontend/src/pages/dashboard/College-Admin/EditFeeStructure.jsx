import { useContext, useEffect, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { AuthContext } from "../../../auth/AuthContext";
import api from "../../../api/axios";
import Loading from "../../../components/Loading";
import Breadcrumb from "../../../components/Breadcrumb";
import PageHeader from "../../../components/PageHeader";
import ApiError from "../../../components/ApiError";
import { toast } from "react-toastify";
import { logger } from "../../../utils/logger";
import {
  validateFeeStructure,
  splitEqually,
  mapBackendError,
} from "../../../utils/validateFeeStructure";

import {
  FaMoneyBillWave,
  FaLayerGroup,
  FaUsers,
  FaPlus,
  FaTrash,
  FaSave,
  FaUniversity,
  FaArrowLeft,
  FaCheckCircle,
  FaExclamationTriangle,
  FaBolt,
  FaPercentage,
} from "react-icons/fa";

export default function EditFeeStructure() {
  const { user } = useContext(AuthContext);
  const { id } = useParams();
  const navigate = useNavigate();

  const [departments, setDepartments] = useState([]);
  const [courses, setCourses] = useState([]);

  const [department_id, setDepartmentId] = useState("");
  const [course_id, setCourseId] = useState("");
  const [category, setCategory] = useState("");
  const [totalFee, setTotalFee] = useState("");
  const [installments, setInstallments] = useState([]);

  const [fieldErrors, setFieldErrors] = useState({});
  const [formErrorSummary, setFormErrorSummary] = useState(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // Five statutory fee component fields
  const [tuitionFee, setTuitionFee] = useState("");
  const [labFee, setLabFee] = useState("");
  const [sportsFee, setSportsFee] = useState("");
  const [libraryFee, setLibraryFee] = useState("");
  const [transportFee, setTransportFee] = useState("");

  const numTuition = Number(tuitionFee) || 0;
  const numLab = Number(labFee) || 0;
  const numSports = Number(sportsFee) || 0;
  const numLibrary = Number(libraryFee) || 0;
  const numTransport = Number(transportFee) || 0;

  const hasStatutoryBreakdown =
    numTuition > 0 || numLab > 0 || numSports > 0 || numLibrary > 0 || numTransport > 0;

  const totalBaseAmount = numTuition + numLab + numSports + numLibrary + numTransport;
  const tuitionGst = 0;
  const labGst = Math.round(numLab * 0.18 * 100) / 100;
  const sportsGst = Math.round(numSports * 0.18 * 100) / 100;
  const libraryGst = 0;
  const transportGst = Math.round(numTransport * 0.05 * 100) / 100;

  const totalGstAmount = Math.round((tuitionGst + labGst + sportsGst + libraryGst + transportGst) * 100) / 100;
  const grossCalculatedTotal = Math.round((totalBaseAmount + totalGstAmount) * 100) / 100;

  useEffect(() => {
    if (hasStatutoryBreakdown && !loading) {
      setTotalFee(grossCalculatedTotal > 0 ? grossCalculatedTotal.toString() : "");
    }
  }, [hasStatutoryBreakdown, grossCalculatedTotal, loading]);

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

  /* ================= LOAD ================= */
  const loadData = async () => {
    try {
      const [feeRes, deptRes] = await Promise.all([
        api.get(`/fees/structure/${id}`),
        api.get("/departments"),
      ]);

      const fee = feeRes.data.feeStructure || feeRes.data;

      setCategory(fee.category);
      setTotalFee(fee.totalFee);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const initialInstallments = (fee.installments || []).map((inst) => {
        const d = inst.dueDate ? new Date(String(inst.dueDate).substring(0, 10) + "T00:00:00") : null;
        return {
          ...inst,
          isExistingPast: Boolean(d && !isNaN(d.getTime()) && d < today),
        };
      });
      setInstallments(initialInstallments);

      // Populate fee types from fee fields or components
      let tFee = fee.tuitionFee || 0;
      let lFee = fee.labFee || 0;
      let sFee = fee.sportsFee || 0;
      let libFee = fee.libraryFee || 0;
      let trFee = fee.transportFee || 0;

      if (!tFee && !lFee && !sFee && !libFee && !trFee && Array.isArray(fee.components)) {
        for (const c of fee.components) {
          const n = (c.name || "").toLowerCase();
          if (n.includes("tuition")) tFee = c.baseAmount || 0;
          if (n.includes("lab") || n.includes("laboratory")) lFee = c.baseAmount || 0;
          if (n.includes("sports")) sFee = c.baseAmount || 0;
          if (n.includes("library")) libFee = c.baseAmount || 0;
          if (n.includes("transport")) trFee = c.baseAmount || 0;
        }
      }

      setTuitionFee(tFee ? tFee.toString() : "");
      setLabFee(lFee ? lFee.toString() : "");
      setSportsFee(sFee ? sFee.toString() : "");
      setLibraryFee(libFee ? libFee.toString() : "");
      setTransportFee(trFee ? trFee.toString() : "");

      const deptRef = fee.course_id?.department_id;
      const courseRef = fee.course_id?._id || fee.course_id || "";

      setDepartmentId(deptRef?._id || deptRef || "");
      setCourseId(courseRef);

      setDepartments(deptRes.data || []);

      if (deptRef) {
        const deptId = deptRef?._id || deptRef;
        loadCourses(deptId);
      }
    } catch (err) {
      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      const backendMessage = err.response?.data?.message;
      const errorMessage = statusCode === 401 || (errorCode && AUTH_ERROR_CODES.has(errorCode))
        ? "Authentication error occurred."
        : backendMessage || "Failed to load fee structure details. Please try again.";

      logger.error("Error fetching fee structure:", statusCode, errorCode);
      setError({
        message: errorMessage,
        statusCode,
        errorCode,
      });
    } finally {
      setLoading(false);
    }
  };

  /* ================= LOAD COURSES ================= */
  const loadCourses = async (deptId) => {
    try {
      const res = await api.get(`/courses/department/${deptId}`);
      setCourses(res.data || []);
    } catch {
      setCourses([]);
      setError("Failed to load courses for selected department");
    }
  };

  useEffect(() => {
    if (user && (user.role === "COLLEGE_ADMIN" || user.role === "ACCOUNTANT")) {
      loadData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, user]);

  /* ================= SECURITY ================= */
  if (!user) return <Navigate to="/login" />;
  if (user.role !== "COLLEGE_ADMIN" && user.role !== "ACCOUNTANT") return <Navigate to="/dashboard" />;

  /* ================= HANDLERS & VALIDATION ================= */
  const addInstallment = () => {
    const nextOrder = installments.length + 1;
    setInstallments([
      ...installments,
      { name: `Installment ${nextOrder}`, amount: "", dueDate: "", order: nextOrder },
    ]);
  };

  const removeInstallment = (i) => {
    const nextInst = installments.filter((_, index) => index !== i);
    setInstallments(nextInst);
    setFieldErrors((prev) => {
      const next = { ...prev };
      delete next.installmentTotal;
      if (next.installments) {
        delete next.installments;
      }
      return next;
    });
  };

  const clearFieldError = (fieldName) => {
    if (fieldErrors[fieldName]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[fieldName];
        return next;
      });
    }
  };

  const scrollToFirstError = (fieldName) => {
    if (!fieldName) return;
    setTimeout(() => {
      const element = document.querySelector(`[data-field="${fieldName}"]`);
      if (element) {
        element.scrollIntoView({ behavior: "smooth", block: "center" });
        if (typeof element.focus === "function") {
          element.focus();
        }
      }
    }, 100);
  };

  const handleInstallmentChange = (i, field, value) => {
    const updated = [...installments];
    const isDueDate = field === "dueDate";
    updated[i] = {
      ...updated[i],
      [field]: value,
      ...(isDueDate ? { isExistingPast: false } : {}),
    };
    setInstallments(updated);

    // Clear specific installment field error
    if (fieldErrors.installments?.[i]?.[field]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        if (next.installments?.[i]) {
          const row = { ...next.installments[i] };
          delete row[field];
          if (Object.keys(row).length === 0) {
            const nextInst = { ...next.installments };
            delete nextInst[i];
            if (Object.keys(nextInst).length === 0) {
              delete next.installments;
            } else {
              next.installments = nextInst;
            }
          } else {
            next.installments = { ...next.installments, [i]: row };
          }
        }
        return next;
      });
    }

    // Auto-clear installmentTotal error if amount changed and now matches totalFee
    if (field === "amount" && fieldErrors.installmentTotal) {
      const newSum = updated.reduce((acc, inst) => acc + (Number(inst.amount) || 0), 0);
      if (Math.abs(newSum - Number(totalFee)) < 0.01) {
        setFieldErrors((prev) => {
          const next = { ...prev };
          delete next.installmentTotal;
          return next;
        });
      }
    }
  };

  const handleSplitEqually = () => {
    if (!totalFee || Number(totalFee) <= 0 || installments.length === 0) return;
    const splitAmounts = splitEqually(totalFee, installments.length);
    const updated = installments.map((inst, idx) => ({
      ...inst,
      amount: splitAmounts[idx] !== undefined ? String(splitAmounts[idx]) : inst.amount,
    }));
    setInstallments(updated);

    setFieldErrors((prev) => {
      const next = { ...prev };
      delete next.installmentTotal;
      if (next.installments) {
        const nextInst = { ...next.installments };
        Object.keys(nextInst).forEach((k) => {
          if (nextInst[k]?.amount) {
            const row = { ...nextInst[k] };
            delete row.amount;
            if (Object.keys(row).length === 0) {
              delete nextInst[k];
            } else {
              nextInst[k] = row;
            }
          }
        });
        if (Object.keys(nextInst).length === 0) {
          delete next.installments;
        } else {
          next.installments = nextInst;
        }
      }
      return next;
    });
  };

  const installmentSum = Math.round(
    installments.reduce((sum, i) => sum + Number(i.amount || 0), 0) * 100
  ) / 100;

  /* ================= UPDATE ================= */
  const handleSubmit = async () => {
    setError("");
    setSuccess("");
    setFormErrorSummary(null);

    const validation = validateFeeStructure(
      {
        course_id,
        category,
        totalFee,
        installments,
      },
      { requireDepartment: false, isEdit: true }
    );

    if (!validation.isValid) {
      setFieldErrors(validation.errors);
      setFormErrorSummary(validation.summaryMessage);
      scrollToFirstError(validation.firstErrorField);
      return;
    }

    setFieldErrors({});

    try {
      setSaving(true);

      await api.put(`/fees/structure/${id}`, {
        course_id,
        category,
        tuitionFee: numTuition,
        labFee: numLab,
        sportsFee: numSports,
        libraryFee: numLibrary,
        transportFee: numTransport,
        totalFee: Number(totalFee),
        installments: installments.map((installment, idx) => ({
          ...installment,
          name: String(installment.name).trim(),
          amount: Number(installment.amount),
          order: installment.order || idx + 1,
        })),
      });

      toast.success("Fee structure updated successfully");
      setSuccess("Fee structure updated successfully!");
      setTimeout(() => navigate("/fees/list"), 1500);
    } catch (err) {
      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      if (statusCode === 401 || (errorCode && AUTH_ERROR_CODES.has(errorCode))) {
        logger.error("Auth error updating fee structure:", statusCode, errorCode);
        setError({
          message: "Authentication error occurred.",
          statusCode,
          errorCode,
        });
      } else {
        const backendErr = mapBackendError(err);
        if (Object.keys(backendErr.errors).length > 0) {
          setFieldErrors(backendErr.errors);
          setFormErrorSummary(backendErr.message);
          scrollToFirstError(backendErr.field);
        } else {
          setError(backendErr.message);
        }
      }
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <Loading fullScreen size="lg" text="Loading fee structure details..." />;
  }

  if (error && typeof error === 'object') {
    return (
      <ApiError
        title="Fee Structure Loading Error"
        message={error.message}
        statusCode={error.statusCode}
        errorCode={error.errorCode}
        onRetry={loadData}
        onGoBack={() => navigate(-1)}
      />
    );
  }

  return (
    <div className="container-fluid pt-2 pb-4 edit-fee-page">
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
            { label: "Dashboard", path: "/dashboard/college-admin" },
            { label: "Fee Management", path: "/fee-structures" },
            { label: "Edit Fee Structure" },
          ]}
        />
      </div>
    </div>
{/* ================= PAGE HEADER ================= */}
<PageHeader
  icon={FaMoneyBillWave}
  title="Edit Fee Structure"
  subtitle="Update course fee details and payment schedule"
  actions={
    <>
      <button
        onClick={() => navigate("/fees/list")}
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
                  e.currentTarget.style.transform = "translateY(-1px)";
                  e.currentTarget.style.boxShadow =
                    "0 4px 10px rgba(20, 27, 41, 0.18)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.transform = "translateY(0)";
                  e.currentTarget.style.boxShadow = "none";
                }}
      >
        Cancel
      </button>

      <button
        onClick={handleSubmit}
        disabled={saving}
         style={{
                    minHeight: "48px",
                    padding: "0 20px",
                    border: "1px solid rgba(255, 255, 255, 0.35)",
                    borderRadius: "12px",
                    background: "rgb(252, 254, 252)",
                    color: "#0E3746",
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
                  e.currentTarget.style.transform = "translateY(-1px)";
                  e.currentTarget.style.boxShadow =
                    "0 4px 10px rgba(20, 27, 41, 0.18)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.transform = "translateY(0)";
                  e.currentTarget.style.boxShadow = "none";
                }}
        className={`btn px-4 py-2 d-flex align-items-center gap-2 transition-all ${
          saving
            ? "btn-secondary"
            : Math.abs(installmentSum - Number(totalFee)) < 0.01 && Number(totalFee) > 0
              ? "btn-success hover-lift"
              : "btn-outline-success hover-lift"
        }`}
      >
        {saving ? (
          <>
            <span
              className="spinner-border spinner-border-sm"
              role="status"
              aria-hidden="true"
            ></span>
            Updating...
          </>
        ) : (
          <>
            <FaSave size={18} /> Update Fee Structure
          </>
        )}
      </button>
    </>
  }
/>
      {/* ================= ALERTS ================= */}
      {formErrorSummary && (
        <div className="alert alert-danger d-flex align-items-center alert-dismissible fade show animate-slide-down" role="alert">
          <FaExclamationTriangle className="me-2" size={20} />
          <div><strong>Validation Error:</strong> {formErrorSummary}</div>
          <button type="button" className="btn-close" onClick={() => setFormErrorSummary(null)}></button>
        </div>
      )}

      {error && typeof error === 'string' && (
        <div className="alert alert-danger d-flex align-items-center alert-dismissible fade show animate-slide-down" role="alert">
          <FaExclamationTriangle className="me-2" size={20} />
          <div><strong>Error:</strong> {error}</div>
          <button type="button" className="btn-close" onClick={() => setError("")}></button>
        </div>
      )}
      
      {success && (
        <div className="alert alert-success d-flex align-items-center alert-dismissible fade show animate-slide-down" role="alert">
          <FaCheckCircle className="me-2" size={20} />
          <div><strong>Success!</strong> {success}</div>
          <button type="button" className="btn-close" onClick={() => setSuccess("")}></button>
        </div>
      )}

      {/* ================= MAIN CONTENT GRID ================= */}
      <div className="row g-4">
        {/* LEFT COLUMN - FORM */}
        <div className="col-lg-8 ">
          <div className="card border-0 shadow-sm rounded-4 overflow-hidden animate-fade-in-up">
            <div className="card-header text-white py-4" style={{ background: "#0E3746"}}>
              <h2 className="h5 fw-bold mb-0 d-flex align-items-center gap-2">
                <FaLayerGroup /> Fee Structure Details
              </h2>
            </div>
            <div className="card-body p-4">
              {/* COURSE SELECTION */}
              <div className="mb-4 pb-3 border-bottom">
                <h3 className="efs-section-heading mb-3">Course Selection</h3>
                <div className="row g-3">
                  <div className="col-md-6">
                    <label className="form-label fw-semibold text-dark">Department <span className="text-danger">*</span></label>
                    <div className="input-group">
                      <span className="input-group-text bg-light border-end-0">
                        <FaUniversity className="text-primary" />
                      </span>
                      <select
                        className="form-select border-start-0 ps-0 shadow-none"
                        value={department_id}
                        onChange={(e) => {
                          setDepartmentId(e.target.value);
                          setCourseId("");
                          loadCourses(e.target.value);
                        }}
                      >
                        <option value="">-- Select Department --</option>
                        {departments.map((d) => (
                          <option key={d._id} value={d._id}>{d.name}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  
                  <div className="col-md-6">
                    <label className="form-label fw-semibold text-dark">Course <span className="text-danger">*</span></label>
                    <div className="input-group">
                      <span className="input-group-text bg-light border-end-0">
                        <FaLayerGroup className="text-primary" />
                      </span>
                      <select
                        data-field="course_id"
                        className={`form-select border-start-0 ps-0 shadow-none ${fieldErrors.course_id ? "erp-input-error is-invalid" : ""}`}
                        value={course_id}
                        aria-invalid={Boolean(fieldErrors.course_id)}
                        onChange={(e) => {
                          setCourseId(e.target.value);
                          clearFieldError("course_id");
                        }}
                        disabled={!department_id}
                      >
                        <option value="">-- Select Course --</option>
                        {courses.map((c) => (
                          <option key={c._id} value={c._id}>{c.name}</option>
                        ))}
                      </select>
                    </div>
                    {fieldErrors.course_id && (
                      <div className="erp-field-error" role="alert">
                        <FaExclamationTriangle size={12} /> {fieldErrors.course_id}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* FEE DETAILS */}
              <div className="mb-4 pb-3 border-bottom">
                <h3 className="efs-section-heading mb-3">Fee Configuration &amp; Statutory GST</h3>
                <div className="row g-3">
                  <div className="col-md-6">
                    <label className="form-label fw-semibold text-dark">Category <span className="text-danger">*</span></label>
                    <div className="input-group">
                      <span className="input-group-text bg-light border-end-0">
                        <FaUsers className="text-primary" />
                      </span>
                      <select
                        data-field="category"
                        className={`form-select border-start-0 ps-0 shadow-none ${fieldErrors.category ? "erp-input-error is-invalid" : ""}`}
                        value={category}
                        aria-invalid={Boolean(fieldErrors.category)}
                        onChange={(e) => {
                          setCategory(e.target.value);
                          clearFieldError("category");
                        }}
                      >
                        <option value="">-- Select Category --</option>
                        <option>GEN</option>
                        <option>OBC</option>
                        <option>SC</option>
                        <option>ST</option>
                        <option>EWS</option>
                      </select>
                    </div>
                    {fieldErrors.category && (
                      <div className="erp-field-error" role="alert">
                        <FaExclamationTriangle size={12} /> {fieldErrors.category}
                      </div>
                    )}
                  </div>
                  
                  <div className="col-md-6">
                    <label className="form-label fw-semibold text-dark">
                      Total Fee (₹) <span className="text-danger">*</span>
                      {hasStatutoryBreakdown && (
                        <span className="badge bg-primary-subtle text-primary ms-2" style={{ fontSize: "11px" }}>
                          Auto-calculated with GST
                        </span>
                      )}
                    </label>
                    <div className="input-group">
                      <span className="input-group-text bg-light border-end-0">₹</span>
                      <input
                        type="number"
                        data-field="totalFee"
                        className={`form-control border-start-0 ps-0 shadow-none ${fieldErrors.totalFee ? "erp-input-error is-invalid" : ""}`}
                        placeholder="Enter total fee amount"
                        value={totalFee}
                        aria-invalid={Boolean(fieldErrors.totalFee)}
                        onChange={(e) => {
                          setTotalFee(e.target.value);
                          clearFieldError("totalFee");
                        }}
                        min="0"
                        readOnly={hasStatutoryBreakdown}
                        style={hasStatutoryBreakdown ? { backgroundColor: "#f8fafc", cursor: "not-allowed" } : {}}
                      />
                    </div>
                    {fieldErrors.totalFee && (
                      <div className="erp-field-error" role="alert">
                        <FaExclamationTriangle size={12} /> {fieldErrors.totalFee}
                      </div>
                    )}
                  </div>

                  {/* 5 STATUTORY FEE TYPE INPUTS */}
                  <div className="col-md-4">
                    <label className="form-label fw-semibold text-dark small">Tuition Fee (0% GST - Exempt)</label>
                    <div className="input-group">
                      <span className="input-group-text bg-light border-end-0">₹</span>
                      <input
                        type="number"
                        className="form-control border-start-0 ps-0 shadow-none"
                        placeholder="e.g. 50000"
                        value={tuitionFee}
                        onChange={(e) => setTuitionFee(e.target.value)}
                        min="0"
                      />
                    </div>
                  </div>

                  <div className="col-md-4">
                    <label className="form-label fw-semibold text-dark small">Lab Fee (18% GST)</label>
                    <div className="input-group">
                      <span className="input-group-text bg-light border-end-0">₹</span>
                      <input
                        type="number"
                        className="form-control border-start-0 ps-0 shadow-none"
                        placeholder="e.g. 10000"
                        value={labFee}
                        onChange={(e) => setLabFee(e.target.value)}
                        min="0"
                      />
                    </div>
                  </div>

                  <div className="col-md-4">
                    <label className="form-label fw-semibold text-dark small">Sports Fee (18% GST)</label>
                    <div className="input-group">
                      <span className="input-group-text bg-light border-end-0">₹</span>
                      <input
                        type="number"
                        className="form-control border-start-0 ps-0 shadow-none"
                        placeholder="e.g. 5000"
                        value={sportsFee}
                        onChange={(e) => setSportsFee(e.target.value)}
                        min="0"
                      />
                    </div>
                  </div>

                  <div className="col-md-6">
                    <label className="form-label fw-semibold text-dark small">Library Fee (0% GST - Exempt)</label>
                    <div className="input-group">
                      <span className="input-group-text bg-light border-end-0">₹</span>
                      <input
                        type="number"
                        className="form-control border-start-0 ps-0 shadow-none"
                        placeholder="e.g. 2000"
                        value={libraryFee}
                        onChange={(e) => setLibraryFee(e.target.value)}
                        min="0"
                      />
                    </div>
                  </div>

                  <div className="col-md-6">
                    <label className="form-label fw-semibold text-dark small">Transport Fee (5% GST)</label>
                    <div className="input-group">
                      <span className="input-group-text bg-light border-end-0">₹</span>
                      <input
                        type="number"
                        className="form-control border-start-0 ps-0 shadow-none"
                        placeholder="e.g. 8000"
                        value={transportFee}
                        onChange={(e) => setTransportFee(e.target.value)}
                        min="0"
                      />
                    </div>
                  </div>

                  {/* LIVE PREVIEW OF GST AND TOTAL */}
                  {hasStatutoryBreakdown && (
                    <div className="col-12">
                      <div
                        style={{
                          background: "#f0f7ff",
                          border: "1px solid #bfdbfe",
                          borderRadius: "8px",
                          padding: "16px",
                          marginTop: "8px",
                        }}
                      >
                        <h5 style={{ margin: "0 0 10px 0", color: "#1e40af", fontSize: "14px", fontWeight: "600", display: "flex", alignItems: "center", gap: "8px" }}>
                          <FaPercentage /> Live GST & Total Fee Preview
                        </h5>
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "10px", marginBottom: "10px" }}>
                          <div>
                            <span style={{ fontSize: "11px", color: "#64748b" }}>Base Fee (Pre-tax)</span>
                            <div style={{ fontSize: "15px", fontWeight: "600", color: "#0f172a" }}>₹{totalBaseAmount.toLocaleString("en-IN")}</div>
                          </div>
                          <div>
                            <span style={{ fontSize: "11px", color: "#64748b" }}>Total GST</span>
                            <div style={{ fontSize: "15px", fontWeight: "600", color: "#2563eb" }}>₹{totalGstAmount.toLocaleString("en-IN")}</div>
                          </div>
                          <div>
                            <span style={{ fontSize: "11px", color: "#64748b" }}>Gross Total</span>
                            <div style={{ fontSize: "16px", fontWeight: "700", color: "#16a34a" }}>₹{grossCalculatedTotal.toLocaleString("en-IN")}</div>
                          </div>
                        </div>
                        <div style={{ fontSize: "11px", color: "#475569", borderTop: "1px solid #e2e8f0", paddingTop: "6px" }}>
                          <strong>Breakdown:</strong> Tuition (0%): ₹0 | Lab (18%): ₹{labGst.toLocaleString("en-IN")} | Sports (18%): ₹{sportsGst.toLocaleString("en-IN")} | Library (0%): ₹0 | Transport (5%): ₹{transportGst.toLocaleString("en-IN")}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* INSTALLMENTS */}
              <div>
                <div className="d-flex justify-content-between align-items-center mb-3">
                  <h3 className="efs-section-heading mb-0">Payment Schedule</h3>
                  <div className="d-flex align-items-center gap-2">
                    <button 
                      type="button"
                      className="btn btn-sm btn-outline-secondary d-flex align-items-center gap-1 hover-lift"
                      onClick={handleSplitEqually}
                      disabled={!totalFee || Number(totalFee) <= 0 || installments.length === 0}
                      title="Distribute total fee evenly among installments"
                    >
                      <FaBolt size={12} className="text-warning" /> Split Equally
                    </button>
                    <button 
                      type="button"
                      className="efs-add-btn d-flex align-items-center gap-2"
                      onClick={addInstallment}
                    >
                      <FaPlus size={13} /> Add Installment
                    </button>
                  </div>
                </div>
                
                {installments.length === 0 ? (
                  <div className="alert alert-info text-center py-4 mb-0">
                    <FaMoneyBillWave className="mb-2" size={32} />
                    <p className="mb-0">No installments added yet. Click "Add Installment" to create payment schedule.</p>
                  </div>
                ) : (
                  <div className="table-responsive">
                    <table className="table table-hover align-middle mb-0">
                      <thead className="table-light">
                        <tr>
                          <th width="35%">Installment Name <span className="text-danger">*</span></th>
                          <th width="25%">Amount (₹) <span className="text-danger">*</span></th>
                          <th width="30%">Due Date <span className="text-danger">*</span></th>
                          <th width="10%" className="text-center">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {installments.map((inst, idx) => {
                          const instErr = fieldErrors.installments?.[idx] || {};

                          return (
                            <tr 
                              key={idx} 
                              className="animate-fade-in"
                              style={{ animationDelay: `${idx * 0.05}s` }}
                            >
                              <td>
                                <input
                                  type="text"
                                  data-field={`installments[${idx}].name`}
                                  className={`form-control form-control-sm shadow-none border ${instErr.name ? "erp-input-error is-invalid" : ""}`}
                                  placeholder="e.g., Semester Fee"
                                  value={inst.name}
                                  aria-invalid={Boolean(instErr.name)}
                                  onChange={(e) => handleInstallmentChange(idx, "name", e.target.value)}
                                />
                                {instErr.name && (
                                  <div className="erp-field-error" role="alert">
                                    <FaExclamationTriangle size={12} /> {instErr.name}
                                  </div>
                                )}
                              </td>
                              <td>
                                <div className="input-group input-group-sm">
                                  <span className="input-group-text bg-light border-end-0">₹</span>
                                  <input
                                    type="number"
                                    data-field={`installments[${idx}].amount`}
                                    className={`form-control border-start-0 ps-1 shadow-none ${instErr.amount ? "erp-input-error is-invalid" : ""}`}
                                    placeholder="0"
                                    value={inst.amount}
                                    aria-invalid={Boolean(instErr.amount)}
                                    onChange={(e) => handleInstallmentChange(idx, "amount", e.target.value)}
                                    min="0"
                                  />
                                </div>
                                {instErr.amount && (
                                  <div className="erp-field-error" role="alert">
                                    <FaExclamationTriangle size={12} /> {instErr.amount}
                                  </div>
                                )}
                              </td>
                              <td>
                                <input
                                  type="date"
                                  data-field={`installments[${idx}].dueDate`}
                                  className={`form-control form-control-sm shadow-none border ${instErr.dueDate ? "erp-input-error is-invalid" : ""}`}
                                  value={inst.dueDate?.substring(0, 10)}
                                  min={inst.isExistingPast ? undefined : new Date().toISOString().split("T")[0]}
                                  aria-invalid={Boolean(instErr.dueDate)}
                                  onChange={(e) => handleInstallmentChange(idx, "dueDate", e.target.value)}
                                />
                                {instErr.dueDate && (
                                  <div className="erp-field-error" role="alert">
                                    <FaExclamationTriangle size={12} /> {instErr.dueDate}
                                  </div>
                                )}
                              </td>
                              <td className="text-center">
                                <button
                                  type="button"
                                  className="btn btn-sm btn-danger d-flex align-items-center justify-content-center shadow-sm hover-lift"
                                  onClick={() => removeInstallment(idx)}
                                  title="Remove installment"
                                >
                                  <FaTrash size={14} />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN - SUMMARY */}
        <div className="col-lg-4">
          <div className="sticky-top" style={{ top: "20px" }}>
            <div className="card border-0 shadow-sm rounded-4 overflow-hidden animate-fade-in-up" style={{ animationDelay: "0.1s" }}>
              <div className="card-header bg-gradient-success text-white py-3">
                <h2 className="h6 fw-bold mb-0 d-flex align-items-center gap-2">
                  <FaMoneyBillWave /> Summary
                </h2>
              </div>
              <div className="card-body p-4">
                <div className="d-flex justify-content-between mb-3 pb-2 border-bottom">
                  <span className="text-muted">Total Fee</span>
                  <span className="h5 fw-bold text-success">₹{Number(totalFee).toLocaleString() || '0'}</span>
                </div>
                
                {(() => {
                  const numTotal = Number(totalFee) || 0;
                  const isMatch = numTotal > 0 && Math.abs(installmentSum - numTotal) < 0.01;
                  const diff = Math.round((numTotal - installmentSum) * 100) / 100;

                  return (
                    <>
                      <div className="d-flex justify-content-between mb-3 pb-2 border-bottom">
                        <span className="text-muted">Installments Total</span>
                        <span className={`h5 fw-bold ${
                          isMatch 
                            ? "text-success installment-total-ok" 
                            : "text-danger installment-total-bad animate-shake"
                        }`}>
                          ₹{installmentSum.toLocaleString("en-IN")}
                          {isMatch && (
                            <span className="badge bg-success-subtle text-success ms-2 small">✓ Match</span>
                          )}
                          {!isMatch && numTotal > 0 && diff > 0 && (
                            <span className="badge bg-danger-subtle text-danger ms-2 small">Remaining: ₹{diff.toLocaleString("en-IN")}</span>
                          )}
                          {!isMatch && numTotal > 0 && diff < 0 && (
                            <span className="badge bg-danger-subtle text-danger ms-2 small">Exceeds: ₹{Math.abs(diff).toLocaleString("en-IN")}</span>
                          )}
                        </span>
                      </div>
                      
                      {fieldErrors.installmentTotal && (
                        <div className="alert alert-danger py-2 px-3 mb-3 small" role="alert" data-field="installmentTotal">
                          <FaExclamationTriangle className="me-1" /> {fieldErrors.installmentTotal}
                        </div>
                      )}
                    </>
                  );
                })()}
                
                <div className="d-flex justify-content-between mb-4">
                  <span className="text-muted">Installments Count</span>
                  <span className="fw-bold text-primary">{installments.length}</span>
                </div>
                
                <div className="alert alert-warning border-0 bg-warning bg-opacity-10 py-3 mb-4">
                  <div className="d-flex align-items-start gap-2">
                    <FaExclamationTriangle className="mt-1 flex-shrink-0" />
                    <p className="mb-0 small">
                      <strong>Important:</strong> Installment total must match Total Fee amount within rounding tolerance to save changes.
                    </p>
                  </div>
                </div>
                
                <div className="d-grid gap-2">
                  <button 
                    onClick={handleSubmit}
                    disabled={saving}
                    className={`btn ${
                      Math.abs(installmentSum - Number(totalFee)) < 0.01 && Number(totalFee) > 0
                        ? "btn-success btn-lg" 
                        : "btn-primary btn-lg"
                    } d-flex align-items-center justify-content-center gap-2 py-3`}
                  >
                    <FaSave size={20} /> 
                    {saving ? "Updating..." : "Save Changes"}
                  </button>
                  
                  <button 
                    onClick={() => navigate("/fees/list")}
                    className="btn btn-outline-secondary d-flex align-items-center justify-content-center gap-2 py-2"
                  >
                    <FaArrowLeft /> Cancel Editing
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ================= STYLES ================= */}
      <style>{`
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(10px); }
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
          0% { transform: scale(1); opacity: 1; }
          50% { transform: scale(1.05); opacity: 0.8; }
          100% { transform: scale(1); opacity: 1; }
        }
        @keyframes shake {
          0%, 100% { transform: translateX(0); }
          25% { transform: translateX(-5px); }
          75% { transform: translateX(5px); }
        }
        @keyframes lift {
          to { transform: translateY(-3px); box-shadow: 0 6px 12px rgba(0,0,0,0.15); }
        }
        
        .animate-fade-in { animation: fadeIn 0.4s ease-out forwards; }
        .animate-fade-in-up { animation: fadeIn 0.5s ease-out forwards; }
        .animate-slide-down { animation: slideDown 0.3s ease-out; }
        .animate-shake { animation: shake 0.5s ease-in-out; }
        .hover-lift:hover { animation: lift 0.3s ease forwards; }
        
        .pulse-icon { animation: pulse 2s infinite; }
        
        .bg-gradient-primary {
          background: linear-gradient(120deg, #1a4b6d 0%, #0f3a4a 100%);
        }
        
        .bg-gradient-success {
          background: linear-gradient(120deg, #1e6f5c 0%, #155447 100%);
        }
        
        .icon-container {
          width: 56px;
          height: 56px;
          box-shadow: 0 4px 12px rgba(26, 75, 109, 0.35);
        }
        
        .form-control:focus, 
        .form-select:focus {
          border-color: #4d90a5;
          box-shadow: 0 0 0 0.2rem rgba(77, 144, 165, 0.25);
        }
        
        .input-group-text {
          background-color: #f8f9fa;
          border-color: #dee2e6;
          color: #495057;
        }
        
        .table tr:hover td {
          background-color: rgba(248, 249, 250, 0.7);
        }
        
        .btn:disabled {
          cursor: not-allowed;
          opacity: 0.65;
        }

        .erp-input-error {
          border-color: #ef4444 !important;
          background-color: #fffbfa !important;
          box-shadow: 0 0 0 3px rgba(239, 68, 68, 0.15) !important;
        }

        .erp-field-error {
          color: #ef4444;
          font-size: 0.78rem;
          font-weight: 500;
          margin-top: 4px;
          display: flex;
          align-items: center;
          gap: 4px;
        }

        .installment-total-ok {
          color: #10b981 !important;
        }

        .installment-total-bad {
          color: #ef4444 !important;
        }
        
 /* =========================================================
   RESPONSIVE - EDIT FEE STRUCTURE
   Desktop remains unchanged
   ========================================================= */

@media (max-width: 1199px) {

  /* Prevent horizontal overflow */
  .container-fluid.py-4 {
    width: 100%;
    max-width: 100%;
    padding-left: 1rem !important;
    padding-right: 1rem !important;
    overflow-x: hidden;
  }


  /* =====================================================
     HEADER
     ===================================================== */

  .animate-fade-in {
    display: flex !important;
    flex-wrap: wrap !important;
    align-items: center !important;
    gap: 1rem !important;
  }

  /* Back + icon + title */
  .animate-fade-in > .d-flex:first-child {
    width: 100%;
    min-width: 0;

    display: flex !important;
    flex-direction: row !important;
    align-items: center !important;

    gap: 0.65rem !important;
  }

  /* -----------------------------------------------------
     BACK BUTTON
     Mobile/tablet: icon only, circular
     ----------------------------------------------------- */

  .animate-fade-in > .d-flex:first-child > button {
    width: 44px !important;
    height: 44px !important;
    min-width: 44px !important;
    flex: 0 0 44px !important;

    padding: 0 !important;
    margin: 0 !important;

    border-radius: 50% !important;

    display: flex !important;
    align-items: center !important;
    justify-content: center !important;

    font-size: 0 !important;
    line-height: 1 !important;
  }

  .animate-fade-in > .d-flex:first-child > button svg {
    margin: 0 !important;
    font-size: 17px !important;
    display: block;
  }

  /* If Back to List is wrapped in a span */
  .animate-fade-in > .d-flex:first-child > button span {
    display: none !important;
  }


  /* -----------------------------------------------------
     FEE ICON + TITLE
     ----------------------------------------------------- */

  .animate-fade-in > .d-flex:first-child > .d-flex:last-child {
    min-width: 0;
    flex: 1;

    display: flex !important;
    flex-direction: row !important;
    align-items: center !important;

    gap: 0.65rem !important;
  }

  .icon-container {
    width: 48px;
    height: 48px;
    min-width: 48px;
    flex: 0 0 48px;

    display: flex;
    align-items: center;
    justify-content: center;
  }

  .animate-fade-in h1 {
    margin: 0 !important;
    font-size: clamp(1.05rem, 2.5vw, 1.5rem) !important;
    line-height: 1.25;
  }

  .animate-fade-in p {
    margin: 0 !important;
    font-size: 0.82rem;
    line-height: 1.4;
  }


  /* -----------------------------------------------------
     HEADER ACTIONS
     ----------------------------------------------------- */

  .animate-fade-in > .d-flex:last-child {
    width: 100%;

    display: flex !important;
    gap: 0.75rem !important;
  }

  .animate-fade-in > .d-flex:last-child .btn {
    flex: 1;
    min-height: 44px;

    display: flex;
    align-items: center;
    justify-content: center;
  }


  /* =====================================================
     MAIN CONTENT
     ===================================================== */

  .row.g-4 {
    --bs-gutter-y: 1.25rem;
  }

  .sticky-top {
    position: static !important;
  }


  /* =====================================================
     FORM CARD
     ===================================================== */

  .card {
    width: 100%;
    max-width: 100%;
  }

  .card-body.p-4 {
    padding: 1.5rem !important;
  }

  .form-control,
  .form-select {
    min-height: 44px;
  }


  /* =====================================================
     INSTALLMENT TABLE
     ===================================================== */

  .table-responsive {
    width: 100%;
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
  }

  .table-responsive table {
    min-width: 680px;
  }
}


/* =========================================================
   MOBILE
   ========================================================= */

@media (max-width: 767px) {

  .container-fluid.py-4 {
    padding: 0.75rem !important;
  }


  /* Header */
  .animate-fade-in {
    gap: 0.75rem !important;
  }

  .animate-fade-in > .d-flex:first-child {
    gap: 0.5rem !important;
  }


  /* Circular back button */
  .animate-fade-in > .d-flex:first-child > button {
    width: 40px !important;
    height: 40px !important;
    min-width: 40px !important;
    flex-basis: 40px !important;

    border-radius: 50% !important;
  }

  .animate-fade-in > .d-flex:first-child > button svg {
    font-size: 15px !important;
  }


  /* Fee icon */
  .icon-container {
    width: 42px;
    height: 42px;
    min-width: 42px;
    flex-basis: 42px;
  }


  /* Title */
  .animate-fade-in h1 {
    font-size: 1.05rem !important;
  }

  .animate-fade-in p {
    font-size: 0.73rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }


  /* Cancel + Update */
  .animate-fade-in > .d-flex:last-child {
    flex-direction: column !important;
    gap: 0.6rem !important;
  }

  .animate-fade-in > .d-flex:last-child .btn {
    width: 100%;
    flex: none;
  }


  /* Form */
  .card-body.p-4 {
    padding: 1rem !important;
  }

  .card-header.bg-gradient-primary {
    padding: 1rem !important;
  }

  .card-header h2 {
    font-size: 1rem !important;
  }

  .card-body .col-md-6 {
    width: 100%;
  }

  .form-label {
    font-size: 0.85rem;
  }

  .form-control,
  .form-select {
    font-size: 0.9rem;
  }


  /* Payment schedule */
  .card-body > div > .d-flex.justify-content-between {
    flex-wrap: wrap;
    gap: 0.6rem;
  }

  .card-body > div > .d-flex.justify-content-between .btn {
    width: auto;
    flex: none;
  }


  /* Table */
  .table-responsive table {
    min-width: 680px;
  }


  /* Summary */
  .col-lg-4 .card-body {
    padding: 1rem !important;
  }

  .col-lg-4 .btn {
    width: 100%;
  }
}
        
  /* ===== Standardized Edit Fee Structure (page-scoped) ===== */
  .edit-fee-page .card {
    border: 1px solid #DCE6EF;
    border-radius: 14px;
    box-shadow: 0 1px 2px rgba(16,42,60,.05), 0 8px 24px rgba(16,42,60,.06);
    background: #ffffff;
  }
  .edit-fee-page .card-header {
    border-radius: 14px 14px 0 0;
  }
  .edit-fee-page .card-header h2 { font-size: 1.05rem; font-weight: 700; }
  .edit-fee-page .card-body { padding: 1.25rem 1.5rem 1.5rem; }

  .edit-fee-page .form-label { font-size: 0.78rem; font-weight: 600; color: #0f2b3a; }
  .edit-fee-page .form-control, .edit-fee-page .form-select {
    height: 42px;
    border: 1.5px solid #DCE6EF;
    border-radius: 10px;
    background-color: #f7fafc;
    font-size: 0.88rem;
    transition: border-color 0.18s ease, background-color 0.18s ease, box-shadow 0.18s ease;
  }
  .edit-fee-page .form-control:focus, .edit-fee-page .form-select:focus {
    border-color: #22B8E6;
    background-color: #ffffff;
    box-shadow: 0 0 0 4px rgba(34,184,230,0.14);
    outline: none;
  }
  .edit-fee-page .input-group-text {
    border: 1.5px solid #DCE6EF;
    border-right: 0;
    background: #f1f5f9;
    color: #5b7183;
    border-radius: 10px 0 0 10px;
  }
  .edit-fee-page .input-group .form-control { border-left: 0; border-radius: 0 10px 10px 0; }

  /* Section headings */
  .edit-fee-page h3.h6, .edit-fee-page .section-heading {
    font-size: 0.85rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: #0E3746;
    margin-bottom: 0.75rem;
  }

  /* Summary panel */
  .edit-fee-page .col-lg-4 .card-header {
    background: linear-gradient(135deg, #0E3746 0%, #164E63 100%) !important;
  }
  .edit-fee-page .col-lg-4 .card-body { padding: 1rem 1.15rem 1.25rem !important; }
  .edit-fee-page .col-lg-4 .btn { width: 100%; height: 42px; border-radius: 10px; font-weight: 600; }

  /* Payment schedule table */
  .edit-fee-page .table-responsive { border-radius: 10px; border: 1px solid #DCE6EF; }
  .edit-fee-page .table thead th {
    background: #eef3f8;
    color: #0E3746;
    font-size: 0.72rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    border-bottom: 1px solid #DCE6EF;
    padding: 0.7rem 0.85rem;
  }
  .edit-fee-page .table tbody td {
    padding: 0.6rem 0.85rem;
    vertical-align: middle;
    border-bottom: 1px solid #eef3f8;
  }
  .edit-fee-page .table tbody tr:hover { background: #f5fbfe; }
  .edit-fee-page .table .form-control { height: 38px; font-size: 0.85rem; }
  .edit-fee-page .table .btn-danger, .edit-fee-page .table .btn-outline-danger {
    padding: 0.3rem 0.6rem;
    border-radius: 8px;
  }

  /* Buttons */
  .edit-fee-page .btn-success {
    background: linear-gradient(135deg, #22c55e 0%, #15803d 100%);
    border: none;
    border-radius: 10px;
    font-weight: 600;
    box-shadow: 0 4px 12px rgba(21,128,61,0.28);
  }
  .edit-fee-page .btn-success:hover:not(:disabled) {
    transform: translateY(-1px);
    box-shadow: 0 8px 20px rgba(21,128,61,0.36);
  }
  .edit-fee-page .btn-outline-secondary {
    border: 1.5px solid #DCE6EF;
    color: #0f2b3a;
    border-radius: 10px;
    font-weight: 600;
  }
  .edit-fee-page .btn-outline-secondary:hover {
    background: #f1f5f9;
    border-color: #22B8E6;
    color: #0E3746;
  }

  /* Responsive */
  @media (max-width: 992px) {
    .edit-fee-page .col-lg-8, .edit-fee-page .col-lg-4 { flex: 0 0 100%; max-width: 100%; }
  }
  @media (max-width: 768px) {
    .edit-fee-page .card-body { padding: 1rem 1.1rem 1.2rem; }
    .edit-fee-page .row.g-3 { gap: 0.75rem; }
  }

  /* ===== Refinement pass (page-scoped) ===== */

  /* Add Installment button - prominent cyan filled */
  .edit-fee-page .efs-add-btn {
    height: 41px;
    padding: 0 1.1rem;
    border: none;
    border-radius: 10px;
    background: linear-gradient(135deg, #22B8E6 0%, #0e9ac4 100%);
    color: #ffffff;
    font-size: 0.85rem;
    font-weight: 600;
    letter-spacing: 0.01em;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.45rem;
    cursor: pointer;
    box-shadow: 0 4px 12px rgba(34, 184, 230, 0.32);
    transition: transform 0.16s ease, box-shadow 0.16s ease, background 0.16s ease;
  }
  .edit-fee-page .efs-add-btn:hover {
    transform: translateY(-1px);
    background: linear-gradient(135deg, #0ea5c4 0%, #0b86a3 100%);
    box-shadow: 0 8px 20px rgba(34, 184, 230, 0.42);
  }
  .edit-fee-page .efs-add-btn:focus {
    outline: none;
    box-shadow: 0 0 0 4px rgba(34, 184, 230, 0.22), 0 4px 12px rgba(34, 184, 230, 0.32);
  }
  .edit-fee-page .efs-add-btn:active { transform: translateY(0); }

  /* Section headings */
  .edit-fee-page .efs-section-heading {
    font-size: 0.8rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: #0E3746;
    margin-bottom: 0.85rem;
    padding-bottom: 0.5rem;
    border-bottom: 1px solid #e9f0f6;
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  /* Payment schedule table polish */
  .edit-fee-page .table-responsive {
    border: 1px solid #DCE6EF;
    border-radius: 12px;
    overflow: hidden;
    background: #ffffff;
  }
  .edit-fee-page .table-responsive table { min-width: 680px; margin: 0; }
  .edit-fee-page .table thead th {
    background: #eef3f8;
    color: #0E3746;
    font-size: 0.7rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    border-bottom: 1px solid #DCE6EF;
    padding: 0.75rem 0.9rem;
    white-space: nowrap;
  }
  .edit-fee-page .table tbody td {
    padding: 0.65rem 0.9rem;
    vertical-align: middle;
    border-bottom: 1px solid #f1f5f9;
  }
  .edit-fee-page .table tbody tr { transition: background 0.15s ease; }
  .edit-fee-page .table tbody tr:hover { background: #f5fbfe; }
  .edit-fee-page .table tbody tr:last-child td { border-bottom: none; }
  .edit-fee-page .table .form-control {
    height: 38px;
    font-size: 0.85rem;
    border: 1.5px solid #DCE6EF;
    border-radius: 8px;
    background: #f7fafc;
  }
  .edit-fee-page .table .form-control:focus {
    border-color: #22B8E6;
    background: #ffffff;
    box-shadow: 0 0 0 3px rgba(34,184,230,0.12);
  }
  .edit-fee-page .table .btn-outline-danger,
  .edit-fee-page .table .btn-danger {
    width: 34px;
    height: 34px;
    padding: 0;
    border-radius: 8px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: #fef2f2;
    border: 1px solid #fecaca;
    color: #dc2626;
    transition: background 0.15s ease, transform 0.15s ease;
  }
  .edit-fee-page .table .btn-outline-danger:hover,
  .edit-fee-page .table .btn-danger:hover {
    background: #fee2e2;
    border-color: #f87171;
    color: #b91c1c;
    transform: translateY(-1px);
  }

  /* Summary panel hierarchy */
  .edit-fee-page .col-lg-4 .card { border: 1px solid #DCE6EF; }
  .edit-fee-page .col-lg-4 .card-body .h5,
  .edit-fee-page .col-lg-4 .card-body .fw-bold { color: #0E3746; }
  .edit-fee-page .col-lg-4 .btn-success {
    background: linear-gradient(135deg, #22c55e 0%, #15803d 100%);
    border: none;
    border-radius: 10px;
    font-weight: 600;
    box-shadow: 0 4px 12px rgba(21,128,61,0.28);
  }
  .edit-fee-page .col-lg-4 .btn-outline-secondary {
    border: 1.5px solid #DCE6EF;
    color: #0f2b3a;
    border-radius: 10px;
    font-weight: 600;
  }
  .edit-fee-page .col-lg-4 .btn-outline-secondary:hover {
    background: #f1f5f9;
    border-color: #22B8E6;
    color: #0E3746;
  }

  /* Card presentation consistency */
  .edit-fee-page .card {
    border: 1px solid #DCE6EF;
    border-radius: 14px;
    box-shadow: 0 1px 2px rgba(16,42,60,.05), 0 8px 24px rgba(16,42,60,.06);
  }
  .edit-fee-page .card-header { border-radius: 14px 14px 0 0; }
  .edit-fee-page .card-body { padding: 1.25rem 1.5rem 1.5rem; }

  /* Responsive */
  @media (max-width: 992px) {
    .edit-fee-page .col-lg-8, .edit-fee-page .col-lg-4 { flex: 0 0 100%; max-width: 100%; }
  }
  @media (max-width: 768px) {
    .edit-fee-page .card-body { padding: 1rem 1.1rem 1.2rem; }
  }

        `}</style>
    </div>
  );
}