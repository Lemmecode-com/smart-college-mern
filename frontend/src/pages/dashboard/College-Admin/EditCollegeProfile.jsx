import { useEffect, useState, useRef } from "react";
import api from "../../../api/axios";
import Loading from "../../../components/Loading";
import ConfirmModal from "../../../components/ConfirmModal";
import ApiError from "../../../components/ApiError";
import Breadcrumb from "../../../components/Breadcrumb";
import { logger } from "../../../utils/logger";
import { isValidEmail } from "../../../utils/emailValidator";
import { stripPasswordWhitespace } from "../../../utils/passwordValidator";
import {
  FaUniversity,
  FaSave,
  FaEnvelope,
  FaPhone,
  FaMapMarkerAlt,
  FaCalendarAlt,
  FaIdBadge,
  FaArrowLeft,
  FaSpinner,
  FaCheckCircle,
  FaExclamationTriangle,
  FaTimes,
  FaImage,
  FaUpload,
  FaKey,
  FaShieldAlt,
  FaLock,
  FaEye,
  FaEyeSlash,
} from "react-icons/fa";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import LogoImage from "../../../components/common/LogoImage";

// Authentication / session error codes that must NOT surface a toast.
// These are routed exclusively to ApiError for a friendly mapped screen.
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

const LOGO_MAX_SIZE = 5 * 1024 * 1024;
const LOGO_ALLOWED_TYPES = [
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
];

export default function EditCollegeProfile() {
  const navigate = useNavigate();
  const formRef = useRef(null);

  // ================= FORM STATE =================
  const [form, setForm] = useState({
    name: "",
    code: "",
    email: "",
    contactNumber: "",
    address: "",
    establishedYear: "",
    logo: null,
  });

  // ================= UI STATE =================
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [validationErrors, setValidationErrors] = useState({});
  const [touchedFields, setTouchedFields] = useState({});
  const [unsavedChanges, setUnsavedChanges] = useState(false);
  const [fetchError, setFetchError] = useState(false);
  const [errorDetails, setErrorDetails] = useState({
    statusCode: null,
    errorCode: null,
  });
  const [showDiscardModal, setShowDiscardModal] = useState(false);
  const [hasUserModified, setHasUserModified] = useState(false);
  const [logoFile, setLogoFile] = useState(null);
  const [logoError, setLogoError] = useState("");
  const [logoPreview, setLogoPreview] = useState(null);
  const [existingLogoDocumentId, setExistingLogoDocumentId] = useState(null);

  // ================= EMAIL CHANGE MODAL STATE =================
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [emailChangeStep, setEmailChangeStep] = useState(1); // 1: new email + password, 2: OTP
  const [emailChangeForm, setEmailChangeForm] = useState({
    newEmail: "",
    currentPassword: "",
    otp: "",
  });
  const [emailChangeErrors, setEmailChangeErrors] = useState({});
  const [emailChangeSaving, setEmailChangeSaving] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // ================= LOAD COLLEGE =================
  useEffect(() => {
    fetchCollege();
    return () => {
      // Cleanup: warn about unsaved changes on unmount
      if (unsavedChanges && !saving) {
        // Could show confirm dialog here if needed
      }
    };
  }, []);

  // Track unsaved changes - check if user has modified any field
  useEffect(() => {
    if (!loading && hasUserModified) {
      setUnsavedChanges(true);
    }
  }, [form, loading, hasUserModified]);

  const fetchCollege = async () => {
    try {
      setLoading(true);
      setFetchError(false);
      const res = await api.get("/college/my-college");

      // Defensive: Check if response data exists and is valid
      const collegeData = res?.data;

      if (!collegeData) {
        toast.error("No college profile found. Please contact admin.", {
          position: "top-right",
          autoClose: 5000,
          icon: <FaExclamationTriangle />,
        });
        setFetchError(true);
        const emptyForm = {
          name: "",
          code: "",
          email: "",
          contactNumber: "",
          address: "",
          establishedYear: "",
          logo: null,
        };
        setForm(emptyForm);
        setExistingLogoDocumentId(null);
        setHasUserModified(false);
        return;
      }

      // Defensive: Safely extract each field with fallbacks
      const formData = {
        name: typeof collegeData.name === "string" ? collegeData.name : "",
        code: typeof collegeData.code === "string" ? collegeData.code : "",
        email: typeof collegeData.email === "string" ? collegeData.email : "",
        contactNumber:
          typeof collegeData.contactNumber === "string"
            ? collegeData.contactNumber
            : "",
        address: typeof collegeData.address === "string" ? collegeData.address : "",
        establishedYear: collegeData.establishedYear != null
          ? String(collegeData.establishedYear)
          : "",
        logo: collegeData.logo || null,
      };
      
      setForm(formData);
      setExistingLogoDocumentId(collegeData.logoDocumentId || null);
      setHasUserModified(false);
    } catch (err) {
      // Defensive: Handle different error types
      const statusCode = err?.response?.status;
      const errorCode = err?.response?.data?.code;
      const backendMessage =
        err?.response?.data?.message || err?.message;

      logger.error("Edit college profile load error:", {
        statusCode,
        errorCode,
        backendMessage,
        page: "EditCollegeProfile",
      });

      const isAuthError =
        statusCode === 401 || (errorCode && AUTH_ERROR_CODES.has(errorCode));

      setFetchError(true);
      setErrorDetails({ statusCode, errorCode });

      // Authentication failures are routed to ApiError; never surface a toast.
      if (!isAuthError) {
        toast.error("Failed to load college profile. Please try again.", {
          position: "top-right",
          autoClose: 5000,
          hideProgressBar: false,
          closeOnClick: true,
          pauseOnHover: true,
          draggable: true,
          icon: <FaExclamationTriangle />,
        });
      }

// Set empty form state on error
       const emptyForm = {
         name: "",
         code: "",
         email: "",
         contactNumber: "",
         address: "",
         establishedYear: "",
         logo: null,
       };
       setForm(emptyForm);
       setExistingLogoDocumentId(null);
       setHasUserModified(false);
    } finally {
      setLoading(false);
    }
  };

  // ================= VALIDATION =================
  const validateField = (name, value) => {
    switch (name) {
      case "name":
        if (!value || value.trim().length < 3) {
          return "College name must be at least 3 characters";
        }
        break;
      case "code":
        if (!value || value.trim().length < 3) {
          return "College code must be at least 3 characters";
        }
        if (!/^[A-Z0-9-]+$/i.test(value)) {
          return "Code can only contain letters, numbers, and hyphens";
        }
        break;
      case "contactNumber":
        const phoneRegex = /^[6-9]\d{9}$/;
        const cleaned = value.replace(/\s/g, "");
        if (!value || !phoneRegex.test(cleaned)) {
          return "Please enter a valid 10-digit Indian mobile number";
        }
        break;
      case "address":
        if (!value || value.trim().length < 10) {
          return "Address must be at least 10 characters";
        }
        break;
      case "establishedYear":
        const currentYear = new Date().getFullYear();
        const year = parseInt(value);
        if (!value || isNaN(year) || year < 1900 || year > currentYear) {
          return `Please enter a valid year (1900-${currentYear})`;
        }
        break;
      default:
        break;
    }
    return "";
  };

  const validateForm = () => {
    const errors = {};
    Object.keys(form).forEach((key) => {
      const error = validateField(key, form[key]);
      if (error) errors[key] = error;
    });
    setValidationErrors(errors);
    return Object.keys(errors).length === 0;
  };

  // ================= CHANGE HANDLER =================
  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    setHasUserModified(true); // Mark that user has made changes

    // Real-time validation after field is touched
    if (touchedFields[name]) {
      const error = validateField(name, value);
      setValidationErrors((prev) => ({
        ...prev,
        [name]: error,
      }));
    }
  };

  const handleBlur = (e) => {
    const { name } = e.target;
    setTouchedFields((prev) => ({ ...prev, [name]: true }));
    const error = validateField(name, form[name]);
    setValidationErrors((prev) => ({
      ...prev,
      [name]: error,
    }));
  };

  // Format phone number as user types
  const handlePhoneChange = (e) => {
    let value = e.target.value.replace(/\D/g, "");
    if (value.length > 10) value = value.slice(0, 10);
    // Add spaces for readability: XXXXX XXXXX
    if (value.length > 5) {
      value = `${value.slice(0, 5)} ${value.slice(5)}`;
    }
    setForm((prev) => ({ ...prev, contactNumber: value }));
    setHasUserModified(true); // Mark that user has made changes
    if (touchedFields.contactNumber) {
      const error = validateField("contactNumber", value);
      setValidationErrors((prev) => ({
        ...prev,
        contactNumber: error,
      }));
    }
  };

  const handleLogoChange = (e) => {
    const file = e.target.files[0];
    setLogoError("");
    setLogoPreview(null);

    if (!file) {
      setLogoFile(null);
      return;
    }

    if (!LOGO_ALLOWED_TYPES.includes(file.type)) {
      setLogoError("Only PNG, JPG, JPEG, and WEBP formats are allowed");
      setLogoFile(null);
      return;
    }

    if (file.size > LOGO_MAX_SIZE) {
      setLogoError("Logo file size must be less than 5MB");
      setLogoFile(null);
      return;
    }

    setLogoFile(file);
    setLogoPreview(URL.createObjectURL(file));
  };

  const removeLogo = () => {
    setLogoFile(null);
    setLogoPreview(null);
    setLogoError("");
  };

  useEffect(() => {
    return () => {
      if (logoPreview) URL.revokeObjectURL(logoPreview);
    };
  }, [logoPreview]);

  // ================= SUBMIT HANDLER =================
  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!validateForm()) {
      // Focus first error field
      const firstError = Object.keys(validationErrors)[0];
      if (firstError && formRef.current) {
        const input = formRef.current.querySelector(`[name="${firstError}"]`);
        if (input) input.focus();
      }
      toast.error("Please fix the form errors before submitting", {
        position: "top-right",
        autoClose: 4000,
        icon: <FaExclamationTriangle />,
      });
      return;
    }

    setSaving(true);

    try {
       const payload = new FormData();
      payload.append("name", form.name.trim());
      payload.append("code", form.code.trim());
      payload.append(
        "contactNumber",
        form.contactNumber.replace(/\s/g, "")
      );
      payload.append("address", form.address.trim());
      payload.append("establishedYear", Number(form.establishedYear));
      if (logoFile) {
        payload.append("logo", logoFile);
      }

      const res = await api.put("/college/edit/my-college", payload);

      setValidationErrors({});
      setUnsavedChanges(false);
      setHasUserModified(false);

      toast.success(res.data?.message || "Profile updated successfully!", {
        position: "top-right",
        autoClose: 3000,
        icon: <FaCheckCircle />,
        progressStyle: { background: "#28a745" },
      });

      setTimeout(() => {
        navigate("/college/profile");
      }, 300);
    } catch (err) {
      toast.error(
        err.response?.data?.message || "Failed to update college profile",
        {
          position: "top-right",
          autoClose: 5000,
          icon: <FaExclamationTriangle />,
          progressStyle: { background: "#dc3545" },
        }
      );
    } finally {
      setSaving(false);
    }
  };

  // ================= NAVIGATION GUARD =================
  const handleBack = () => {
    if (unsavedChanges) {
      setShowDiscardModal(true);
    } else {
      navigate(-1);
    }
  };

  const confirmDiscardChanges = () => {
    setUnsavedChanges(false);
    setShowDiscardModal(false);
    navigate(-1);
  };

  const cancelDiscardChanges = () => {
    setShowDiscardModal(false);
  };

  // ================= EMAIL CHANGE HANDLERS =================
  const validateEmailChangeField = (name, value) => {
    switch (name) {
      case "newEmail": {
        if (!value || !isValidEmail(value)) {
          return "Please enter a valid email address";
        }
        return "";
      }
      case "currentPassword":
        return !value ? "Current password is required" : "";
      case "otp":
        return !value || value.length !== 6
          ? "Please enter the 6-digit OTP"
          : "";
      default:
        return "";
    }
  };

  const validateEmailChangeForm = () => {
    const errors = {};
    const fields = emailChangeStep === 1 ? ["newEmail", "currentPassword"] : ["otp"];
    fields.forEach((field) => {
      const error = validateEmailChangeField(field, emailChangeForm[field]);
      if (error) errors[field] = error;
    });
    setEmailChangeErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleEmailChangeSubmit = async (e) => {
    e.preventDefault();

    if (!validateEmailChangeForm()) {
      toast.error("Please fix the errors before submitting.", {
        position: "top-right",
        autoClose: 4000,
        icon: <FaExclamationTriangle />,
      });
      return;
    }

    if (emailChangeStep === 1) {
      setEmailChangeSaving(true);
      try {
        const res = await api.post("/college/change-email/request", {
          email: emailChangeForm.newEmail.trim().toLowerCase(),
          currentPassword: emailChangeForm.currentPassword,
        });

        if (res.data?.success) {
          toast.success(res.data.message || "OTP sent successfully to your email.", {
            position: "top-right",
            autoClose: 3000,
            icon: <FaCheckCircle />,
            progressStyle: { background: "#28a745" },
          });
          setEmailChangeStep(2);
        }
      } catch (err) {
        const msg =
          err.response?.data?.message ||
          err.response?.data?.error?.message ||
          "Failed to send OTP. Please try again.";
        toast.error(msg, {
          position: "top-right",
          autoClose: 5000,
          icon: <FaExclamationTriangle />,
          progressStyle: { background: "#dc3545" },
        });
      } finally {
        setEmailChangeSaving(false);
      }
    } else if (emailChangeStep === 2) {
      setEmailChangeSaving(true);
      try {
        const res = await api.post("/college/change-email/verify", {
          email: emailChangeForm.newEmail.trim().toLowerCase(),
          otp: emailChangeForm.otp,
        });

        if (res.data?.success) {
          toast.success("College email updated successfully.", {
            position: "top-right",
            autoClose: 3000,
            icon: <FaCheckCircle />,
            progressStyle: { background: "#28a745" },
          });
          setEmailModalOpen(false);
          setEmailChangeStep(1);
          fetchCollege();
        }
      } catch (err) {
        const code = err.response?.data?.code;
        const msg =
          err.response?.data?.message ||
          err.response?.data?.error?.message ||
          "Failed to verify OTP. Please try again.";
        toast.error(msg, {
          position: "top-right",
          autoClose: 5000,
          icon: <FaExclamationTriangle />,
          progressStyle: { background: "#dc3545" },
        });

        if (code === "OTP_MAX_ATTEMPTS") {
          setEmailModalOpen(false);
          setEmailChangeStep(1);
          setEmailChangeForm({ newEmail: "", currentPassword: "", otp: "" });
          setEmailChangeErrors({});
        }
      } finally {
        setEmailChangeSaving(false);
      }
    }
  };

  const handleEmailChangeInputChange = (e) => {
    const { name, value } = e.target;
    const nextValue =
      name === "currentPassword" ? stripPasswordWhitespace(value) : value;
    setEmailChangeForm((prev) => ({ ...prev, [name]: nextValue }));
  };

  const closeEmailModal = () => {
    setEmailModalOpen(false);
    setEmailChangeStep(1);
    setEmailChangeForm({ newEmail: "", currentPassword: "", otp: "" });
    setEmailChangeErrors({});
    setShowPassword(false);
  };

  // ================= LOADING STATE =================
  if (loading) {
    return <Loading fullScreen size="lg" text="Loading college profile..." />;
  }

  // ================= ERROR STATE =================
  if (fetchError) {
    return (
      <ApiError
        title="Profile Loading Error"
        message="Failed to load college profile. Please try again."
        statusCode={errorDetails.statusCode}
        errorCode={errorDetails.errorCode}
        onRetry={fetchCollege}
        onGoBack={handleBack}
        retryCount={0}
        maxRetry={3}
        isRetryLoading={loading}
      />
    );
  }

  return (
    <div className="edit-college-profile-container" style={{ paddingTop: "0.5rem" }}>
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
            { label: "Dashboard", path: "/dashboard/college-admin" },
            { label: "College Profile", path: "/college/profile" },
            { label: "Edit Institute Profile" },
          ]}
        />
      </div>
    </div>

      {/* HEADER */}
      <header className="glass-header mb-4">
        <div className="header-content">
          <div className="header-left">
            <button
              className="btn-back"
              onClick={handleBack}
              aria-label="Go back"
              disabled={saving}
            >
              <FaArrowLeft />
            </button>
            <div>
              <h1 className="header-title">
                <FaUniversity className="header-icon blink" aria-hidden="true" />
                Edit Institute Profile
              </h1>
              <p className="header-subtitle">Update your institute details</p>
            </div>
          </div>
          {unsavedChanges && (
            <div className="unsaved-badge">
              <span className="dot" /> Unsaved Changes
            </div>
          )}
        </div>
      </header>

      {/* FORM */}
      <main className="form-wrapper">
        <div className="row">
          <div className="col-12">
            <div className="glass-card">
              <form ref={formRef} onSubmit={handleSubmit} noValidate>
                {/* NAME */}
                <div className="form-group">
                  <label htmlFor="name" className="form-label">
                    <FaUniversity className="me-2 text-primary blink" aria-hidden="true" />
                    College Name <span className="text-danger" aria-hidden="true">*</span>
                  </label>
                  <div className="input-wrapper">
                    <input
                      type="text"
                      id="name"
                      name="name"
                      className={`form-control ${validationErrors.name && touchedFields.name ? "is-invalid" : ""} ${
                        touchedFields.name && !validationErrors.name ? "is-valid" : ""
                      }`}
                      value={form.name}
                      onChange={handleChange}
                      onBlur={handleBlur}
                      placeholder="Enter college name"
                      disabled={saving}
                      required
                      aria-required="true"
                      aria-invalid={!!(validationErrors.name && touchedFields.name)}
                      aria-describedby={validationErrors.name ? "name-error" : undefined}
                    />
                    {touchedFields.name && !validationErrors.name && (
                      <FaCheckCircle className="validation-icon valid" aria-hidden="true" />
                    )}
                  </div>
                  {validationErrors.name && touchedFields.name && (
                    <div id="name-error" className="invalid-feedback" role="alert">
                      <FaExclamationTriangle className="me-1" aria-hidden="true" />
                      {validationErrors.name}
                    </div>
                  )}
                </div>

                {/* CODE */}
                <div className="form-group">
                  <label htmlFor="code" className="form-label">
                    <FaIdBadge className="me-2 text-warning blink" aria-hidden="true" />
                    College Code <span className="text-danger" aria-hidden="true">*</span>
                  </label>
                  <div className="input-wrapper">
                    <input
                      type="text"
                      id="code"
                      name="code"
                      className={`form-control ${validationErrors.code && touchedFields.code ? "is-invalid" : ""} ${
                        touchedFields.code && !validationErrors.code ? "is-valid" : ""
                      }`}
                      value={form.code}
                      onChange={handleChange}
                      onBlur={handleBlur}
                      placeholder="e.g., NOVAA-2024"
                      disabled={saving}
                      required
                      aria-required="true"
                      aria-invalid={!!(validationErrors.code && touchedFields.code)}
                      aria-describedby={validationErrors.code ? "code-error" : undefined}
                    />
                    {touchedFields.code && !validationErrors.code && (
                      <FaCheckCircle className="validation-icon valid" aria-hidden="true" />
                    )}
                  </div>
                  {validationErrors.code && touchedFields.code && (
                    <div id="code-error" className="invalid-feedback" role="alert">
                      <FaExclamationTriangle className="me-1" aria-hidden="true" />
                      {validationErrors.code}
                    </div>
                  )}
                  <small className="form-hint">Use letters, numbers, and hyphens only</small>
                </div>

                {/* EMAIL — read-only with secure change flow */}
                <div className="form-group">
                  <label htmlFor="email" className="form-label">
                    <FaEnvelope className="me-2 text-success blink" aria-hidden="true" />
                    Official Email <span className="text-danger" aria-hidden="true">*</span>
                  </label>
                  <div className="input-wrapper">
                    <input
                      type="email"
                      id="email"
                      name="email"
                      className="form-control"
                      value={form.email || ""}
                      readOnly
                      disabled
                      aria-readonly="true"
                      aria-describedby="email-change-help"
                      style={{ backgroundColor: "#f8f9fa", cursor: "not-allowed" }}
                    />
                    <FaShieldAlt className="validation-icon" aria-hidden="true" style={{ color: "#28a745" }} />
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-primary position-absolute top-50 end-0 translate-middle-y me-2"
                      style={{ zIndex: 1 }}
                      onClick={() => {
                        setEmailChangeStep(1);
                        setEmailChangeForm({ newEmail: "", currentPassword: "", otp: "" });
                        setEmailChangeErrors({});
                        setShowPassword(false);
                        setEmailModalOpen(true);
                      }}
                      aria-label="Change official email"
                    >
                      Change Official Email
                    </button>
                  </div>
                  <small id="email-change-help" className="form-hint">
                    Official college email cannot be edited directly. Click "Change Official Email" to use the secure verification flow.
                  </small>
                </div>

                {/* PHONE */}
                <div className="form-group">
                  <label htmlFor="contactNumber" className="form-label">
                    <FaPhone className="me-2 text-info blink" aria-hidden="true" />
                    Contact Number <span className="text-danger" aria-hidden="true">*</span>
                  </label>
                  <div className="input-wrapper">
                    <input
                      type="tel"
                      id="contactNumber"
                      name="contactNumber"
                      className={`form-control ${
                        validationErrors.contactNumber && touchedFields.contactNumber
                          ? "is-invalid"
                          : ""
                      } ${
                        touchedFields.contactNumber && !validationErrors.contactNumber
                          ? "is-valid"
                          : ""
                      }`}
                      value={form.contactNumber}
                      onChange={handlePhoneChange}
                      onBlur={handleBlur}
                      placeholder="98765 43210"
                      maxLength={11}
                      disabled={saving}
                      required
                      aria-required="true"
                      aria-invalid={!!(
                        validationErrors.contactNumber && touchedFields.contactNumber
                      )}
                      aria-describedby={
                        validationErrors.contactNumber ? "phone-error" : undefined
                      }
                    />
                    {touchedFields.contactNumber && !validationErrors.contactNumber && (
                      <FaCheckCircle className="validation-icon valid" aria-hidden="true" />
                    )}
                  </div>
                  {validationErrors.contactNumber && touchedFields.contactNumber && (
                    <div id="phone-error" className="invalid-feedback" role="alert">
                      <FaExclamationTriangle className="me-1" aria-hidden="true" />
                      {validationErrors.contactNumber}
                    </div>
                  )}
                  <small className="form-hint">Indian mobile number (10 digits)</small>
                </div>

                {/* ADDRESS */}
                <div className="form-group">
                  <label htmlFor="address" className="form-label">
                    <FaMapMarkerAlt className="me-2 text-danger blink" aria-hidden="true" />
                    Full Address <span className="text-danger" aria-hidden="true">*</span>
                  </label>
                  <div className="input-wrapper">
                    <textarea
                      id="address"
                      name="address"
                      className={`form-control ${
                        validationErrors.address && touchedFields.address ? "is-invalid" : ""
                      } ${
                        touchedFields.address && !validationErrors.address ? "is-valid" : ""
                      }`}
                      rows="4"
                      value={form.address}
                      onChange={handleChange}
                      onBlur={handleBlur}
                      placeholder="Enter complete address with city, state, and PIN"
                      disabled={saving}
                      required
                      aria-required="true"
                      aria-invalid={!!(validationErrors.address && touchedFields.address)}
                      aria-describedby={
                        validationErrors.address ? "address-error" : "address-hint"
                      }
                    />
                    {touchedFields.address && !validationErrors.address && (
                      <FaCheckCircle className="validation-icon valid" aria-hidden="true" />
                    )}
                  </div>
                  <div className="form-footer">
                    {validationErrors.address && touchedFields.address ? (
                      <div id="address-error" className="invalid-feedback" role="alert">
                        <FaExclamationTriangle className="me-1" aria-hidden="true" />
                        {validationErrors.address}
                      </div>
                    ) : (
                      <small id="address-hint" className="form-hint">
                        {form.address.length}/10 characters minimum
                      </small>
                    )}
                  </div>
                </div>

                {/* YEAR */}
                <div className="form-group">
                  <label htmlFor="establishedYear" className="form-label">
                    <FaCalendarAlt className="me-2 text-secondary blink" aria-hidden="true" />
                    Established Year <span className="text-danger" aria-hidden="true">*</span>
                  </label>
                  <div className="input-wrapper">
                    <input
                      type="number"
                      id="establishedYear"
                      name="establishedYear"
                      className={`form-control ${
                        validationErrors.establishedYear && touchedFields.establishedYear
                          ? "is-invalid"
                          : ""
                      } ${
                        touchedFields.establishedYear && !validationErrors.establishedYear
                          ? "is-valid"
                          : ""
                      }`}
                      value={form.establishedYear}
                      onChange={handleChange}
                      onBlur={handleBlur}
                      placeholder="e.g., 2010"
                      min="1900"
                      max={new Date().getFullYear()}
                      disabled={saving}
                      required
                      aria-required="true"
                      aria-invalid={!!(
                        validationErrors.establishedYear && touchedFields.establishedYear
                      )}
                      aria-describedby={
                        validationErrors.establishedYear ? "year-error" : "year-hint"
                      }
                    />
                    {touchedFields.establishedYear && !validationErrors.establishedYear && (
                      <FaCheckCircle className="validation-icon valid" aria-hidden="true" />
                    )}
                  </div>
                  <div className="form-footer">
                    {validationErrors.establishedYear && touchedFields.establishedYear ? (
                      <div id="year-error" className="invalid-feedback" role="alert">
                        <FaExclamationTriangle className="me-1" aria-hidden="true" />
                        {validationErrors.establishedYear}
                      </div>
                    ) : (
                      <small id="year-hint" className="form-hint">
                        Year college was founded (1900-{new Date().getFullYear()})
                      </small>
                    )}
                   </div>
                 </div>

                 {/* COLLEGE LOGO UPLOAD */}
                 <div className="form-group">
                   <label htmlFor="logo" className="form-label">
                     <FaImage className="me-2 text-primary blink" aria-hidden="true" />
                     College Logo
                   </label>
                   <div className="logo-upload-area">
                     {logoPreview ? (
                       <div className="logo-preview-container">
                         <img
                           src={logoPreview}
                           alt="New logo preview"
                           className="logo-preview-img"
                         />
                         <button
                           type="button"
                           className="logo-remove-btn"
                           onClick={removeLogo}
                           aria-label="Remove logo"
                         >
                           <FaTimes />
                         </button>
                       </div>
                      ) : existingLogoDocumentId ? (
                        <div className="logo-preview-container">
                          <LogoImage
                            documentId={existingLogoDocumentId}
                            alt="Current logo"
                            size={80}
                          />
                          <span className="text-muted ms-2">
                            Current logo (select a new file to replace)
                          </span>
                        </div>
                      ) : (
                       <div className="logo-upload-placeholder">
                         <FaUpload className="logo-upload-icon" />
                         <span>Click to upload or drag and drop</span>
                         <span className="logo-upload-hint">
                           PNG, JPG, JPEG, WEBP (max 5MB)
                         </span>
                       </div>
                     )}
                     <input
                       type="file"
                       id="logo"
                       name="logo"
                       accept=".png,.jpg,.jpeg,.webp"
                       className="logo-file-input"
                       onChange={handleLogoChange}
                       aria-label="Upload college logo"
                     />
                   </div>
                   {logoError && (
                     <div className="invalid-feedback d-block mt-1">
                       <FaExclamationTriangle className="me-1" aria-hidden="true" />
                       {logoError}
                     </div>
                   )}
                 </div>

                 {/* ACTION BUTTONS */}
                 <div className="form-actions">
                  <button
                    type="button"
                    className="btn btn-outline-secondary"
                    onClick={handleBack}
                    disabled={saving}
                  >
                    <FaArrowLeft className="me-2" aria-hidden="true" />
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={saving}
                  >
                    {saving ? (
                      <>
                        <FaSpinner className="spin me-2" aria-hidden="true" />
                        Saving Changes...
                      </>
                    ) : (
                      <>
                        <FaSave className="me-2" aria-hidden="true" />
                        Save Changes
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      </main>

      {/* DISCARD CHANGES CONFIRM MODAL */}
      <ConfirmModal
        isOpen={showDiscardModal}
        onClose={cancelDiscardChanges}
        onConfirm={confirmDiscardChanges}
        title="Discard Changes?"
        message="You have unsaved changes. If you leave now, all your modifications will be lost."
        type="warning"
        confirmText="Yes, Discard"
        cancelText="No, Keep Editing"
      />

      {/* COLLEGE OFFICIAL EMAIL CHANGE MODAL */}
      {emailModalOpen && (
        <div className="email-modal-overlay" onClick={closeEmailModal}>
          <div
            className="email-modal-content"
            onClick={(e) => e.stopPropagation()}
            aria-modal="true"
            role="dialog"
          >
            <div className="email-modal-header">
              <h3 className="email-modal-title">
                <FaShieldAlt className="me-2 text-primary" aria-hidden="true" />
                Change Official Email
              </h3>
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                onClick={closeEmailModal}
                aria-label="Close"
              >
                <FaTimes />
              </button>
            </div>

            <div className="email-modal-body">
              {emailChangeStep === 1 && (
                <>
                  <p className="email-modal-intro">
                    Enter your new official college email and current password to receive a verification OTP.
                  </p>

                  <div className="form-group">
                    <label htmlFor="newEmail" className="form-label">
                      <FaEnvelope className="me-2 text-success" aria-hidden="true" />
                      New Official Email
                    </label>
                    <input
                      type="email"
                      id="newEmail"
                      name="newEmail"
                      className={`form-control ${emailChangeErrors.newEmail ? "is-invalid" : ""}`}
                      value={emailChangeForm.newEmail}
                      onChange={handleEmailChangeInputChange}
                      placeholder="newcollege@example.com"
                      disabled={emailChangeSaving}
                      aria-invalid={!!emailChangeErrors.newEmail}
                      aria-describedby={emailChangeErrors.newEmail ? "newEmail-error" : undefined}
                    />
                    {emailChangeErrors.newEmail && (
                      <div id="newEmail-error" className="invalid-feedback" role="alert">
                        <FaExclamationTriangle className="me-1" aria-hidden="true" />
                        {emailChangeErrors.newEmail}
                      </div>
                    )}
                  </div>

                  <div className="form-group">
                    <label htmlFor="currentPassword" className="form-label">
                      <FaKey className="me-2 text-warning" aria-hidden="true" />
                      Current Password
                    </label>
                    <div className="input-wrapper">
                      <input
                        type={showPassword ? "text" : "password"}
                        id="currentPassword"
                        name="currentPassword"
                        className={`form-control ${emailChangeErrors.currentPassword ? "is-invalid" : ""}`}
                        value={emailChangeForm.currentPassword}
                        onChange={handleEmailChangeInputChange}
                        placeholder="Enter your current password"
                        disabled={emailChangeSaving}
                        aria-invalid={!!emailChangeErrors.currentPassword}
                        aria-describedby={emailChangeErrors.currentPassword ? "currentPassword-error" : undefined}
                      />
                      <button
                        type="button"
                        className="password-toggle-btn"
                        onClick={() => setShowPassword(!showPassword)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        disabled={emailChangeSaving}
                      >
                        {showPassword ? <FaEyeSlash /> : <FaEye />}
                      </button>
                    </div>
                    {emailChangeErrors.currentPassword && (
                      <div id="currentPassword-error" className="invalid-feedback" role="alert">
                        <FaExclamationTriangle className="me-1" aria-hidden="true" />
                        {emailChangeErrors.currentPassword}
                      </div>
                    )}
                  </div>

                  <div className="form-actions">
                    <button
                      type="button"
                      className="btn btn-outline-secondary"
                      onClick={closeEmailModal}
                      disabled={emailChangeSaving}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={handleEmailChangeSubmit}
                      disabled={emailChangeSaving}
                    >
                      {emailChangeSaving ? (
                        <>
                          <FaSpinner className="spin me-2" aria-hidden="true" />
                          Sending OTP...
                        </>
                      ) : (
                        <>
                          <FaShieldAlt className="me-2" aria-hidden="true" />
                          Send OTP
                        </>
                      )}
                    </button>
                  </div>
                </>
              )}

              {emailChangeStep === 2 && (
                <>
                  <p className="email-modal-intro">
                    Enter the 6-digit OTP sent to <strong>{emailChangeForm.newEmail}</strong>.
                  </p>

                  <div className="form-group">
                    <label htmlFor="otp" className="form-label">
                      <FaKey className="me-2 text-primary" aria-hidden="true" />
                      Verification OTP
                    </label>
                    <input
                      type="text"
                      id="otp"
                      name="otp"
                      className={`form-control otp-input ${emailChangeErrors.otp ? "is-invalid" : ""}`}
                      value={emailChangeForm.otp}
                      onChange={handleEmailChangeInputChange}
                      placeholder="______"
                      maxLength={6}
                      disabled={emailChangeSaving}
                      aria-invalid={!!emailChangeErrors.otp}
                      aria-describedby={emailChangeErrors.otp ? "otp-error" : undefined}
                    />
                    {emailChangeErrors.otp && (
                      <div id="otp-error" className="invalid-feedback" role="alert">
                        <FaExclamationTriangle className="me-1" aria-hidden="true" />
                        {emailChangeErrors.otp}
                      </div>
                    )}
                  </div>

                  <div className="form-actions">
                    <button
                      type="button"
                      className="btn btn-outline-secondary"
                      onClick={() => {
                        setEmailChangeStep(1);
                        setEmailChangeForm((prev) => ({ ...prev, otp: "" }));
                        setEmailChangeErrors({});
                      }}
                      disabled={emailChangeSaving}
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={handleEmailChangeSubmit}
                      disabled={emailChangeSaving || emailChangeForm.otp.length !== 6}
                    >
                      {emailChangeSaving ? (
                        <>
                          <FaSpinner className="spin me-2" aria-hidden="true" />
                          Verifying...
                        </>
                      ) : (
                        <>
                          <FaCheckCircle className="me-2" aria-hidden="true" />
                          Verify &amp; Change Email
                        </>
                      )}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CSS */}
      <style>{`
        /* ================= CONTAINER ================= */
        .edit-college-profile-container {
          padding: 2rem;
          background: linear-gradient(135deg, #f5f7fa 0%, #e8ecf1 100%);
          min-height: 100vh;
        }

        /* ================= LOADING SKELETON ================= */
        .loading-container {
          display: flex;
          align-items: center;
          justify-content: center;
          min-height: 100vh;
          background: linear-gradient(135deg, #f5f7fa 0%, #e8ecf1 100%);
        }

        .loading-skeleton {
          width: 100%;
          max-width: 700px;
        }

        .skeleton-header {
          height: 80px;
          background: linear-gradient(90deg, #e0e0e0 25%, #f0f0f0 50%, #e0e0e0 75%);
          background-size: 200% 100%;
          animation: shimmer 1.5s infinite;
          border-radius: 16px;
          margin-bottom: 1.5rem;
        }

        .skeleton-card {
          background: white;
          border-radius: 20px;
          padding: 2rem;
          box-shadow: 0 8px 30px rgba(0, 0, 0, 0.1);
        }

        .skeleton-row {
          margin-bottom: 1.5rem;
        }

        .skeleton-label {
          height: 16px;
          width: 120px;
          background: #e0e0e0;
          border-radius: 4px;
          margin-bottom: 0.5rem;
        }

        .skeleton-input {
          height: 44px;
          background: #f0f0f0;
          border-radius: 10px;
          animation: shimmer 1.5s infinite;
        }

        .skeleton-buttons {
          display: flex;
          gap: 1rem;
          margin-top: 2rem;
        }

        .skeleton-btn {
          flex: 1;
          height: 48px;
          background: #e0e0e0;
          border-radius: 50px;
          animation: shimmer 1.5s infinite;
        }

        @keyframes shimmer {
          0% {
            background-position: -200% 0;
          }
          100% {
            background-position: 200% 0;
          }
        }

        /* ================= HEADER ================= */
        .glass-header {
          background: linear-gradient(180deg, #0f3a4a, #134952);
          color: white;
          padding: 1.5rem 2rem;
          border-radius: 16px;
          box-shadow: 0 4px 20px rgba(15, 58, 74, 0.3);
        }

        .header-content {
          display: flex;
          justify-content: space-between;
          align-items: center;
          flex-wrap: wrap;
          gap: 1rem;
        }

        .header-left {
          display: flex;
          align-items: center;
          gap: 1rem;
        }

        .btn-back {
          background: rgba(255, 255, 255, 0.2);
          border: none;
          color: white;
          width: 40px;
          height: 40px;
          border-radius: 50%;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          transition: all 0.3s ease;
        }

        .btn-back:hover:not(:disabled) {
          background: rgba(255, 255, 255, 0.3);
          transform: translateX(-3px);
        }

        .btn-back:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        .header-title {
          margin: 0;
          font-size: 1.5rem;
          font-weight: 700;
          display: flex;
          align-items: center;
          gap: 0.75rem;
        }

        .header-icon {
          color: #4fc3f7;
        }

        .header-subtitle {
          margin: 0.25rem 0 0;
          opacity: 0.8;
          font-size: 0.9rem;
        }

        .unsaved-badge {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          background: rgba(255, 255, 255, 0.2);
          padding: 0.5rem 1rem;
          border-radius: 20px;
          font-size: 0.85rem;
          font-weight: 500;
        }

        .unsaved-badge .dot {
          width: 8px;
          height: 8px;
          background: #ffc107;
          border-radius: 50%;
          animation: pulse 2s infinite;
        }

        /* ================= FORM WRAPPER ================= */
        .form-wrapper {
          padding: 0 1rem;
        }

        .glass-card {
          background: rgba(255, 255, 255, 0.98);
          border-radius: 20px;
          backdrop-filter: blur(10px);
          box-shadow: 0 8px 30px rgba(0, 0, 0, 0.1);
          animation: fadeUp 0.6s ease;
          border: 1px solid rgba(255, 255, 255, 0.5);
          padding: 2rem;
        }

        /* ================= FORM GROUPS ================= */
        .form-group {
          margin-bottom: 1.5rem;
        }

        .form-label {
          font-weight: 600;
          color: #1a4b6d;
          margin-bottom: 0.5rem;
          display: flex;
          align-items: center;
          font-size: 0.95rem;
        }

        .form-label .blink {
          animation: blink 2s infinite;
        }

        .input-wrapper {
          position: relative;
        }

        .form-control {
          width: 100%;
          border: 2px solid #e9ecef;
          border-radius: 10px;
          padding: 0.75rem 1rem;
          font-size: 0.95rem;
          transition: all 0.3s ease;
          background: white;
        }

        .form-control:focus {
          border-color: #1a4b6d;
          box-shadow: 0 0 0 0.2rem rgba(26, 75, 109, 0.15);
          outline: none;
        }

        .form-control:disabled {
          background-color: #f8f9fa;
          cursor: not-allowed;
          opacity: 0.7;
        }

        .form-control.is-invalid {
          border-color: #dc3545;
        }

        .form-control.is-invalid:focus {
          box-shadow: 0 0 0 0.2rem rgba(220, 53, 69, 0.15);
        }

        .form-control.is-valid {
          border-color: #28a745;
        }

        .form-control.is-valid:focus {
          box-shadow: 0 0 0 0.2rem rgba(40, 167, 69, 0.15);
        }

        .validation-icon {
          position: absolute;
          right: 12px;
          top: 50%;
          transform: translateY(-50%);
          font-size: 1.1rem;
        }

        .validation-icon.valid {
          color: #28a745;
        }

        .invalid-feedback {
          color: #dc3545;
          font-size: 0.85rem;
          margin-top: 0.5rem;
          display: flex;
          align-items: center;
          font-weight: 500;
        }

        .form-hint {
          font-size: 0.8rem;
          color: #6c757d;
          margin-top: 0.25rem;
          display: block;
        }

        .form-footer {
          margin-top: 0.25rem;
          min-height: 20px;
        }

        /* ================= BUTTONS ================= */
        .form-actions {
          display: flex;
          gap: 1rem;
          margin-top: 2.5rem;
          padding-top: 1.5rem;
          border-top: 1px solid #e9ecef;
        }

        .btn {
          padding: 0.75rem 1.5rem;
          font-weight: 600;
          transition: all 0.3s ease;
          border-radius: 50px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 0.5rem;
          font-size: 0.95rem;
          flex: 1;
          max-width: 200px;
        }

        .btn-primary {
          background: linear-gradient(135deg, #1a4b6d 0%, #2d6f8f 100%);
          border: none;
          color: white;
        }

        .btn-primary:hover:not(:disabled) {
          background: linear-gradient(135deg, #0f3a4a 0%, #1a4b6d 100%);
          transform: translateY(-2px);
          box-shadow: 0 6px 20px rgba(26, 75, 109, 0.4);
        }

        .btn-primary:disabled {
          opacity: 0.7;
          cursor: not-allowed;
          transform: none;
          box-shadow: none;
        }

        .btn-outline-secondary {
          background: white;
          border: 2px solid #6c757d;
          color: #6c757d;
        }

        .btn-outline-secondary:hover:not(:disabled) {
          background: #6c757d;
          color: white;
          transform: translateY(-2px);
          box-shadow: 0 6px 20px rgba(108, 117, 125, 0.3);
        }

        .btn-outline-secondary:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        /* ================= ANIMATIONS ================= */
        .blink {
          animation: blink 2s infinite;
        }

        .spin {
          animation: spin 1s linear infinite;
        }

        @keyframes blink {
          0%, 100% {
            opacity: 1;
          }
          50% {
            opacity: 0.5;
          }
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
            opacity: 0.6;
            transform: scale(0.9);
          }
        }

        @keyframes fadeUp {
          from {
            opacity: 0;
            transform: translateY(20px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        /* ================= TOASTIFY OVERRIDES ================= */
        .Toastify__toast {
          border-radius: 10px;
          font-weight: 500;
          box-shadow: 0 4px 20px rgba(0, 0, 0, 0.15);
        }

        .Toastify__toast--success {
          background: linear-gradient(135deg, #28a745, #1e7e34);
        }

        .Toastify__toast--error {
          background: linear-gradient(135deg, #dc3545, #c82333);
        }

        .Toastify__progress-bar {
          background: rgba(255, 255, 255, 0.5);
        }

        /* ================= ERROR STATE ================= */
        .error-state {
          text-align: center;
          padding: 3rem 2rem;
          color: #475569;
        }

        .error-icon {
          color: #dc3545;
          margin-bottom: 1.5rem;
          animation: shake 0.5s ease-in-out;
        }

        @keyframes shake {
          0%, 100% { transform: translateX(0); }
          10%, 30%, 50%, 70%, 90% { transform: translateX(-5px); }
          20%, 40%, 60%, 80% { transform: translateX(5px); }
        }

        .error-state h3 {
          font-size: 1.5rem;
          font-weight: 600;
          color: #1e293b;
          margin-bottom: 0.75rem;
        }

        .error-state > p {
          color: #64748b;
          margin-bottom: 1.5rem;
        }

        .error-reasons {
          text-align: left;
          background: #f8fafc;
          border-radius: 12px;
          padding: 1.25rem 1.25rem 1.25rem 2.5rem;
          margin: 1.5rem auto;
          max-width: 500px;
          color: #475569;
        }

        .error-reasons li {
          margin-bottom: 0.5rem;
          line-height: 1.6;
        }

        .error-reasons li:last-child {
          margin-bottom: 0;
        }

        .error-actions {
          display: flex;
          gap: 1rem;
          justify-content: center;
          margin-top: 2rem;
          flex-wrap: wrap;
        }

        .error-actions .btn {
          min-width: 140px;
        }

        /* ================= RESPONSIVE ================= */
        @media (max-width: 768px) {
          .edit-college-profile-container {
            padding: 1rem;
          }

          .glass-header {
            padding: 1rem;
            border-radius: 12px;
          }

          .header-title {
            font-size: 1.25rem;
          }

          .header-subtitle {
            font-size: 0.85rem;
          }

          .glass-card {
            padding: 1.5rem;
          }

          .form-actions {
            flex-direction: column;
          }

          .btn {
            max-width: 100%;
          }

          .unsaved-badge {
            width: 100%;
            justify-content: center;
          }
        }

        @media (max-width: 480px) {
          .header-title {
            font-size: 1.1rem;
          }

          .header-subtitle {
            font-size: 0.8rem;
          }

          .form-control {
            font-size: 0.9rem;
          }

          .form-label {
            font-size: 0.9rem;
          }

          .glass-card {
            padding: 1.25rem;
          }
        }

        /* ================= ACCESSIBILITY ================= */
        @media (prefers-reduced-motion: reduce) {
          *,
          *::before,
          *::after {
            animation-duration: 0.01ms !important;
            animation-iteration-count: 1 !important;
            transition-duration: 0.01ms !important;
          }
        }

        .form-control:focus-visible,
        .btn:focus-visible {
          outline: 2px solid #1a4b6d;
          outline-offset: 2px;
        }

        /* Hide visually but keep for screen readers */
        .sr-only {
          position: absolute;
          width: 1px;
          height: 1px;
          padding: 0;
          margin: -1px;
          overflow: hidden;
          clip: rect(0, 0, 0, 0);
          white-space: nowrap;
          border: 0;
        }
        /* ================= LOGO UPLOAD ================= */
        .logo-upload-area {
          position: relative;
          border: 2px dashed #e9ecef;
          border-radius: 12px;
          padding: 1.5rem;
          background: #f8f9fa;
          transition: all 0.3s ease;
          cursor: pointer;
        }

        /* ================= EMAIL CHANGE MODAL ================= */
        .email-modal-overlay {
          position: fixed;
          inset: 0;
          background: rgba(0, 0, 0, 0.6);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 1000;
          padding: 1rem;
        }

        .email-modal-content {
          background: rgba(255, 255, 255, 0.98);
          border-radius: 20px;
          max-width: 500px;
          width: 100%;
          box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
          animation: fadeUp 0.3s ease;
          border: 1px solid rgba(255, 255, 255, 0.5);
          overflow: hidden;
          display: flex;
          flex-direction: column;
          max-height: 80vh;
        }

        .email-modal-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 1.5rem 2rem;
          background: linear-gradient(180deg, #0f3a4a, #134952);
          color: white;
        }

        .email-modal-title {
          margin: 0;
          font-size: 1.25rem;
          font-weight: 600;
          display: flex;
          align-items: center;
          gap: 0.5rem;
        }

        .email-modal-header .btn {
          flex-shrink: 0;
        }

        .email-modal-body {
          padding: 1.5rem 2rem;
          overflow-y: auto;
          flex: 1;
        }

        .email-modal-intro {
          color: #6c757d;
          font-size: 0.9rem;
          margin-bottom: 1.5rem;
          line-height: 1.5;
        }

        .password-toggle-btn {
          position: absolute;
          right: 12px;
          top: 50%;
          transform: translateY(-50%);
          background: none;
          border: none;
          color: #6c757d;
          cursor: pointer;
          padding: 0;
          font-size: 1.1rem;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .password-toggle-btn:hover {
          color: #1a4b6d;
        }

        .otp-input {
          font-family: "Courier New", monospace;
          font-size: 1.5rem;
          text-align: center;
          letter-spacing: 0.5rem;
          padding: 0.75rem 1rem;
        }

        .email-modal-body .form-actions {
          margin-top: 0;
          padding-top: 0;
          border-top: none;
        }

        @media (max-width: 768px) {
          .email-modal-content {
            max-width: 95vw;
            max-height: 85vh;
          }

          .email-modal-header {
            padding: 1rem 1.5rem;
          }

          .email-modal-body {
            padding: 1rem 1.5rem;
          }
        }


        .logo-upload-area:hover {
          border-color: #1a4b6d;
          background: rgba(26, 75, 109, 0.02);
        }

        .logo-file-input {
          position: absolute;
          inset: 0;
          opacity: 0;
          cursor: pointer;
        }

        .logo-upload-placeholder {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 0.5rem;
          padding: 1rem;
          pointer-events: none;
        }

        .logo-upload-icon {
          font-size: 2rem;
          color: #1a4b6d;
          opacity: 0.5;
        }

        .logo-upload-placeholder span {
          font-size: 0.9rem;
          color: #6c757d;
        }

        .logo-upload-hint {
          font-size: 0.8rem !important;
          color: #adb5bd !important;
        }

        .logo-preview-container {
          position: relative;
          display: flex;
          align-items: center;
          gap: 1rem;
          padding: 0.5rem;
        }

        .logo-preview-img {
          width: 80px;
          height: 80px;
          object-fit: cover;
          border-radius: 10px;
          border: 2px solid #e9ecef;
        }

        .logo-remove-btn {
          background: rgba(220, 53, 69, 0.1);
          border: 1px solid rgba(220, 53, 69, 0.3);
          color: #dc3545;
          width: 32px;
          height: 32px;
          border-radius: 50%;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          transition: all 0.2s ease;
          flex-shrink: 0;
        }

        .logo-remove-btn:hover {
          background: rgba(220, 53, 69, 0.2);
          border-color: #dc3545;
          transform: scale(1.1);
        }
/* =========================================================
   EDIT COLLEGE PROFILE
   RESPONSIVE + DESKTOP UI IMPROVEMENTS
   Banner/header intentionally kept unchanged
   ========================================================= */


/* =========================================================
   LARGE DESKTOP
   ========================================================= */

@media (min-width: 1200px) {

  .edit-college-profile-container {
    padding: 1.5rem 2rem 3rem;
  }

  .form-wrapper {
    padding: 0 0.75rem;
  }

  .form-wrapper .col-lg-8 {
    max-width: 850px;
  }

  .glass-card {
    padding: 2rem 2.25rem;
    border-radius: 22px;
    box-shadow: 0 10px 35px rgba(0, 0, 0, 0.08);
  }

  .form-group {
    margin-bottom: 1.5rem;
  }

  .form-label {
    font-size: 0.96rem;
    margin-bottom: 0.55rem;
  }

  .form-control {
    min-height: 52px;
    padding: 0.8rem 1rem;
    font-size: 0.95rem;
  }

  textarea.form-control {
    min-height: 125px;
  }

  .form-hint {
    font-size: 0.8rem;
  }

  .form-actions {
    margin-top: 2rem;
  }
}


/* =========================================================
   DESKTOP
   ========================================================= */

@media (min-width: 769px) {

  /* Keep the form visually centered and controlled */
  .form-wrapper {
    padding-left: 1rem;
    padding-right: 1rem;
  }

  .form-wrapper .row {
    margin-left: 0;
    margin-right: 0;
  }

  .form-wrapper .col-lg-8 {
    margin-left: auto;
    margin-right: auto;
  }

  .glass-card {
    padding: 2rem;
    border-radius: 20px;
  }

  /* Better field spacing */
  .form-group {
    margin-bottom: 1.45rem;
  }

  .form-label {
    margin-bottom: 0.55rem;
    font-size: 0.95rem;
  }

  .form-control {
    min-height: 50px;
    padding: 0.75rem 1rem;
  }

  textarea.form-control {
    min-height: 120px;
  }


  /* =====================================================
     OFFICIAL EMAIL - DESKTOP
     Keep button beside the input, but reserve space for it.
     ===================================================== */

  .edit-college-profile-container
  .form-group:has(#email)
  .input-wrapper {
    position: relative;
  }

  .edit-college-profile-container
  .form-group:has(#email)
  .input-wrapper .form-control {
    padding-right: 220px !important;
  }

  .edit-college-profile-container
  .form-group:has(#email)
  .input-wrapper > button {
    position: absolute !important;
    top: 50%;
    right: 8px;
    transform: translateY(-50%) !important;

    width: 205px;
    min-height: 40px;

    margin: 0 !important;
    padding: 0.45rem 0.75rem;

    border-radius: 22px;
    z-index: 3;

    white-space: normal;
    line-height: 1.2;
  }

  /*
     Move the shield slightly left so it doesn't sit underneath
     the Change Official Email button.
  */
  .edit-college-profile-container
  .form-group:has(#email)
  .input-wrapper .validation-icon {
    right: 220px;
    z-index: 4;
  }


  /* Better action buttons */
  .form-actions {
    align-items: center;
  }

  .form-actions .btn {
    min-height: 46px;
  }
}


/* =========================================================
   TABLET
   ========================================================= */

@media (min-width: 769px) and (max-width: 1024px) {

  .edit-college-profile-container {
    padding: 1.25rem;
  }

  .form-wrapper {
    padding: 0 0.5rem;
  }

  .glass-card {
    padding: 1.5rem;
    border-radius: 18px;
  }

  .form-group {
    margin-bottom: 1.3rem;
  }

  .form-control {
    min-height: 48px;
  }

  .form-label {
    font-size: 0.92rem;
  }


  /* Email */
  .edit-college-profile-container
  .form-group:has(#email)
  .input-wrapper .form-control {
    padding-right: 185px !important;
  }

  .edit-college-profile-container
  .form-group:has(#email)
  .input-wrapper > button {
    position: absolute !important;
    top: 50%;
    right: 7px;
    transform: translateY(-50%) !important;

    width: 170px;
    min-height: 38px;

    padding: 0.4rem 0.6rem;
    font-size: 0.78rem;
    line-height: 1.2;
  }

  .edit-college-profile-container
  .form-group:has(#email)
  .input-wrapper .validation-icon {
    right: 180px;
  }
}


/* =========================================================
   MOBILE
   ========================================================= */

@media (max-width: 768px) {

  .edit-college-profile-container {
    padding: 0.75rem;
  }

  /*
     Don't touch the banner design.
     Only adjust its spacing around the page.
  */
  .glass-header {
    margin-bottom: 1rem !important;
  }

  .form-wrapper {
    padding: 0;
  }

  .form-wrapper .row {
    margin-left: 0;
    margin-right: 0;
  }

  .form-wrapper .col-lg-8 {
    width: 100%;
    padding-left: 0;
    padding-right: 0;
  }


  /* Form card */
  .glass-card {
    width: 100%;
    padding: 1.15rem;
    border-radius: 16px;
    box-shadow: 0 7px 25px rgba(0, 0, 0, 0.07);
  }


  /* Fields */
  .form-group {
    margin-bottom: 1.2rem;
  }

  .form-label {
    font-size: 0.9rem;
    line-height: 1.35;
    margin-bottom: 0.45rem;
  }

  .form-control {
    width: 100%;
    min-height: 46px;
    padding: 0.7rem 0.85rem;
    font-size: 0.92rem;
    border-radius: 10px;
  }

  textarea.form-control {
    min-height: 110px;
  }

  .form-hint {
    font-size: 0.76rem;
    line-height: 1.4;
  }


  /* =====================================================
     EMAIL - MOBILE
     Stack the button BELOW the input.
     ===================================================== */

  .edit-college-profile-container
  .form-group:has(#email)
  .input-wrapper {
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
  }

  .edit-college-profile-container
  .form-group:has(#email)
  .input-wrapper .form-control {
    padding-right: 2.5rem !important;
  }

  .edit-college-profile-container
  .form-group:has(#email)
  .input-wrapper > button {
    position: static !important;
    transform: none !important;

    width: 100%;
    min-height: 44px;

    margin: 0 !important;

    border-radius: 10px;
    padding: 0.65rem 0.75rem;

    font-size: 0.88rem;
    line-height: 1.25;

    z-index: auto !important;
  }

  .edit-college-profile-container
  .form-group:has(#email)
  .input-wrapper .validation-icon {
    top: 23px;
    right: 10px;
    transform: translateY(-50%);
    z-index: 2;
  }


  /* Address */
  #address {
    min-height: 110px;
    resize: vertical;
  }


  /* Logo */
  .logo-upload-area {
    padding: 1rem;
  }

  .logo-upload-placeholder {
    padding: 0.75rem 0.5rem;
    text-align: center;
  }

  .logo-upload-placeholder span {
    font-size: 0.82rem;
    line-height: 1.4;
  }

  .logo-preview-container {
    flex-wrap: wrap;
    justify-content: center;
    text-align: center;
  }


  /* Buttons */
  .form-actions {
    flex-direction: column;
    gap: 0.75rem;

    margin-top: 1.75rem;
    padding-top: 1.25rem;
  }

  .form-actions .btn {
    width: 100%;
    max-width: none;
    min-height: 46px;
  }


  /* Email modal */
  .email-modal-overlay {
    padding: 0.75rem;
  }

  .email-modal-content {
    width: 100%;
    max-width: 100%;
    max-height: 90vh;
    border-radius: 16px;
  }

  .email-modal-header {
    padding: 1rem;
  }

  .email-modal-body {
    padding: 1rem;
  }

  .email-modal-title {
    font-size: 1rem;
  }

  .email-modal-body .form-actions {
    flex-direction: column;
  }

  .email-modal-body .form-actions .btn {
    width: 100%;
    max-width: none;
  }
}


/* =========================================================
   SMALL MOBILE
   ========================================================= */

@media (max-width: 480px) {

  .edit-college-profile-container {
    padding: 0.5rem;
  }

  .glass-card {
    padding: 1rem;
    border-radius: 14px;
  }

  .form-label {
    font-size: 0.86rem;
  }

  .form-control {
    min-height: 44px;
    font-size: 0.9rem;
  }

  textarea.form-control {
    min-height: 105px;
  }

  .form-group {
    margin-bottom: 1.1rem;
  }

  .form-actions .btn {
    min-height: 44px;
    font-size: 0.9rem;
  }

  .email-modal-header {
    padding: 0.9rem;
  }

  .email-modal-body {
    padding: 0.9rem;
  }
}


/* =========================================================
   VERY SMALL PHONES
   ========================================================= */

@media (max-width: 360px) {

  .edit-college-profile-container {
    padding: 0.35rem;
  }

  .glass-card {
    padding: 0.85rem;
  }

  .form-label {
    font-size: 0.82rem;
  }

  .form-control {
    font-size: 0.86rem;
  }

  .form-hint {
    font-size: 0.7rem;
  }
}
        /* =========================================================
   MOBILE & TABLET RESPONSIVE IMPROVEMENTS
   Desktop layout remains unchanged
   ========================================================= */

/* ---------- TABLET ---------- */
@media (min-width: 769px) and (max-width: 1024px) {
  .edit-college-profile-container {
    padding: 1.25rem;
  }

  .form-wrapper {
    padding: 0 0.5rem;
  }

  .glass-header {
    padding: 1.25rem 1.5rem;
  }

  .glass-card {
    padding: 1.75rem;
  }

  .header-title {
    font-size: 1.35rem;
  }

  .header-subtitle {
    font-size: 0.9rem;
  }

  .form-group {
    margin-bottom: 1.35rem;
  }

  .form-control {
    min-height: 46px;
  }

  .email-modal-content {
    max-width: 90vw;
  }
}


/* ---------- MOBILE ---------- */
@media (max-width: 768px) {

  .edit-college-profile-container {
    padding: 0.75rem;
    min-height: 100vh;
  }

  /* Header */
  .glass-header {
    padding: 1rem;
    margin-bottom: 1rem !important;
    border-radius: 14px;
  }

  .header-content {
    gap: 0.75rem;
  }

  .header-left {
    width: 100%;
    gap: 0.75rem;
    align-items: center;
  }

  .btn-back {
    width: 42px;
    height: 42px;
    flex-shrink: 0;
  }

  .header-title {
    font-size: 1.2rem;
    line-height: 1.3;
    gap: 0.5rem;
  }

  .header-subtitle {
    font-size: 0.82rem;
    line-height: 1.4;
    margin-top: 0.2rem;
  }

  .unsaved-badge {
    width: 100%;
    justify-content: center;
    font-size: 0.78rem;
    padding: 0.45rem 0.75rem;
  }


  /* Form wrapper */
  .form-wrapper {
    padding: 0;
  }

  .form-wrapper .row {
    margin-left: 0;
    margin-right: 0;
  }

  .form-wrapper .col-lg-8 {
    padding-left: 0;
    padding-right: 0;
    width: 100%;
  }


  /* Main card */
  .glass-card {
    width: 100%;
    padding: 1.15rem;
    border-radius: 16px;
  }


  /* Form fields */
  .form-group {
    margin-bottom: 1.25rem;
  }

  .form-label {
    font-size: 0.9rem;
    margin-bottom: 0.45rem;
    line-height: 1.35;
  }

  .form-control {
    width: 100%;
    min-height: 46px;
    padding: 0.7rem 0.85rem;
    font-size: 0.92rem;
    border-radius: 10px;
  }

  textarea.form-control {
    min-height: 110px;
  }

  .form-hint {
    font-size: 0.76rem;
    line-height: 1.4;
  }

  .invalid-feedback {
    font-size: 0.78rem;
    line-height: 1.4;
  }


  /* Validation icon */
  .validation-icon {
    right: 10px;
    font-size: 1rem;
  }


  /* =====================================================
     OFFICIAL EMAIL
     Prevent Change Official Email button from overlapping
     the input on mobile.
     ===================================================== */

  .edit-college-profile-container
  .form-group:has(#email) .input-wrapper {
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
  }

  .edit-college-profile-container
  .form-group:has(#email) .input-wrapper .form-control {
    padding-right: 2.5rem;
  }

  .edit-college-profile-container
  .form-group:has(#email)
  .input-wrapper > button {
    position: static !important;
    transform: none !important;
    width: 100%;
    margin: 0 !important;
    min-height: 44px;
    border-radius: 10px;
    z-index: auto !important;
  }

  .edit-college-profile-container
  .form-group:has(#email)
  .input-wrapper .validation-icon {
    top: 23px;
    transform: translateY(-50%);
  }

  .edit-college-profile-container
  .form-group:has(#email) .form-hint {
    line-height: 1.45;
  }


  /* Address */
  #address {
    min-height: 115px;
    resize: vertical;
  }


  /* Logo upload */
  .logo-upload-area {
    padding: 1rem;
  }

  .logo-upload-placeholder {
    padding: 0.75rem 0.5rem;
    text-align: center;
  }

  .logo-upload-placeholder span {
    font-size: 0.82rem;
    line-height: 1.4;
  }

  .logo-upload-hint {
    font-size: 0.72rem !important;
  }

  .logo-preview-container {
    flex-wrap: wrap;
    justify-content: center;
    text-align: center;
  }


  /* Buttons */
  .form-actions {
    flex-direction: column;
    gap: 0.75rem;
    margin-top: 2rem;
    padding-top: 1.25rem;
  }

  .form-actions .btn {
    width: 100%;
    max-width: none;
    min-height: 46px;
  }


  /* Email modal */
  .email-modal-overlay {
    padding: 0.75rem;
  }

  .email-modal-content {
    width: 100%;
    max-width: 100%;
    max-height: 90vh;
    border-radius: 16px;
  }

  .email-modal-header {
    padding: 1rem;
  }

  .email-modal-title {
    font-size: 1rem;
    line-height: 1.3;
  }

  .email-modal-body {
    padding: 1rem;
  }

  .email-modal-intro {
    font-size: 0.82rem;
    line-height: 1.5;
  }

  .email-modal-body .form-actions {
    flex-direction: column;
  }

  .email-modal-body .form-actions .btn {
    width: 100%;
    max-width: none;
  }

  .otp-input {
    font-size: 1.25rem;
    letter-spacing: 0.35rem;
  }
}


/* ---------- SMALL PHONES ---------- */
@media (max-width: 480px) {

  .edit-college-profile-container {
    padding: 0.5rem;
  }

  .glass-header {
    padding: 0.85rem;
    border-radius: 12px;
  }

  .btn-back {
    width: 38px;
    height: 38px;
  }

  .header-title {
    font-size: 1.05rem;
  }

  .header-subtitle {
    font-size: 0.76rem;
  }

  .glass-card {
    padding: 1rem;
    border-radius: 14px;
  }

  .form-label {
    font-size: 0.86rem;
  }

  .form-control {
    min-height: 44px;
    font-size: 0.9rem;
  }

  textarea.form-control {
    min-height: 105px;
  }

  .form-group {
    margin-bottom: 1.15rem;
  }

  .form-actions {
    margin-top: 1.75rem;
  }

  .form-actions .btn {
    min-height: 44px;
    font-size: 0.9rem;
  }

  .email-modal-title {
    font-size: 0.95rem;
  }

  .email-modal-body {
    padding: 0.9rem;
  }

  .email-modal-header {
    padding: 0.9rem;
  }
}


/* ---------- VERY SMALL PHONES ---------- */
@media (max-width: 360px) {

  .edit-college-profile-container {
    padding: 0.35rem;
  }

  .glass-card {
    padding: 0.85rem;
  }

  .header-title {
    font-size: 0.98rem;
  }

  .header-subtitle {
    font-size: 0.72rem;
  }

  .form-control {
    font-size: 0.86rem;
  }

  .form-label {
    font-size: 0.82rem;
  }

  .form-hint {
    font-size: 0.7rem;
  }
}


/* Align the form card with the page header and breadcrumb */
.edit-college-profile-container .form-wrapper {
  padding-left: 0 !important;
  padding-right: 0 !important;
}

.edit-college-profile-container .form-wrapper > .row {
  margin-left: 0;
  margin-right: 0;
}

.edit-college-profile-container .form-wrapper > .row > .col-12 {
  width: 100%;
  max-width: none;
  padding-left: 0;
  padding-right: 0;
}

.edit-college-profile-container .form-wrapper .glass-card {
  width: 100%;
  box-sizing: border-box;
}
      `}</style>
    </div>
  );
}