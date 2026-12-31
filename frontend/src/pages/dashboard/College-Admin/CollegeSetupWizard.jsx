import { useState, useEffect, useContext } from "react";
import { useNavigate } from "react-router-dom";
import { AuthContext } from "../../../auth/AuthContext";
import api from "../../../api/axios";
import { toast } from "react-toastify";
import { logger } from "../../../utils/logger";
import ApiError from "../../../components/ApiError";
import SetupOverview from "./SetupOverview";
import "./Wizard.css";
import {
  FaEnvelope,
  FaUsers,
  FaBook,
  FaFileInvoiceDollar,
  FaUserPlus,
  FaCheckCircle,
  FaCheck,
  FaArrowRight,
  FaArrowLeft,
  FaTimes,
  FaRocket,
  FaInfoCircle,
  FaExclamationTriangle,
  FaCreditCard,
} from "react-icons/fa";

const STEPS = [
  {
    id: "email",
    title: "Configure Email (SMTP)",
    description:
      "Set up your college email service so system notifications reach students and staff.",
    hints: [
      "Delivers automated admission offer emails and enrollment numbers to approved students.",
      "Sends secure password-reset OTPs and 72-hour document re-upload links.",
      "Required before public student registrations can be enabled.",
    ],
    icon: FaEnvelope,
    path: "/system-settings/email-configuration",
    actionLabel: "Go to Email Settings",
    reviewLabel: "Review Email Settings",
  },
  {
    id: "departments",
    title: "Add Departments",
    description: "Create the academic departments for your college.",
    hints: [
      "Organizes courses, faculty, and Head of Department (HOD) responsibilities.",
      "Powers the department choices shown on your public registration portal.",
    ],
    icon: FaUsers,
    path: "/departments/add",
    reviewPath: "/departments",
    actionLabel: "Add Department",
    reviewLabel: "Review Departments",
  },
  {
    id: "courses",
    title: "Add Courses",
    description: "Create courses and link them to departments.",
    hints: [
      "Configures program level, duration, and student intake limits (maxStudents).",
      "Generates course codes used inside official student enrollment numbers.",
    ],
    icon: FaBook,
    path: "/courses/add",
    reviewPath: "/courses",
    actionLabel: "Add Course",
    reviewLabel: "Review Courses",
  },
  {
    id: "fees",
    title: "Set Up Fee Structures",
    description:
      "Define fee structures for each course so students can make payments.",
    hints: [
      "Maps tuition and installment schedules by course, category, and academic year.",
      "Automatically initializes fee ledgers when students are approved.",
    ],
    icon: FaFileInvoiceDollar,
    path: "/fees/create",
    reviewPath: "/fees/list",
    actionLabel: "Create Fee Structure",
    reviewLabel: "Review Fee Structures",
  },
  {
    id: "staff",
    title: "Add Staff Members",
    description:
      "Optional during initial setup: create accounts for teachers, HODs, and admission officers.",
    hints: [
      "Delegate document verification to Admission Officers and timetables to HODs.",
      "You can finish college setup without staff and add members anytime later.",
    ],
    icon: FaUserPlus,
    path: "/college/staff/create",
    reviewPath: "/college/staff",
    actionLabel: "Create Staff",
    reviewLabel: "Review Staff",
    optional: true,
  },
];

const REQUIRED_STEP_IDS = STEPS.filter((step) => !step.optional).map(
  (step) => step.id,
);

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

export default function CollegeSetupWizard() {
  const navigate = useNavigate();
  const { user } = useContext(AuthContext);
  const [currentStep, setCurrentStep] = useState(0);
  const [loading, setLoading] = useState(false);
  const [setupStatus, setSetupStatus] = useState(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [pageError, setPageError] = useState(null);

  useEffect(() => {
    if (!user) {
      navigate("/login");
      return;
    }
    if (user.role !== "COLLEGE_ADMIN") {
      navigate("/dashboard");
      return;
    }
  }, [user, navigate]);

  const fetchStatus = async () => {
    try {
      setStatusLoading(true);
      const res = await api.get("/college/setup-status");
      setSetupStatus(res.data);
      setPageError(null);
    } catch (err) {
      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      logger.error("Error loading setup status:", statusCode, errorCode);
      setPageError({ statusCode, errorCode });
    } finally {
      setStatusLoading(false);
    }
  };

  useEffect(() => {
    fetchStatus();
  }, [navigate]);

  const isStepComplete = (stepId) => {
    if (!setupStatus) return false;
    if (stepId === "email") return setupStatus.emailConfigured === true;
    return setupStatus.steps?.[stepId] === true;
  };

  const allStepsComplete = () => {
    if (!setupStatus) return false;
    return REQUIRED_STEP_IDS.every((id) => isStepComplete(id));
  };

  const getPendingRequiredSteps = () =>
    STEPS.filter((step) => !step.optional && !isStepComplete(step.id));

  const goToStep = (stepPath) => {
    navigate(stepPath);
  };

  const markComplete = async () => {
    setLoading(true);
    try {
      const res = await api.post("/college/setup-complete", {});
      try {
        sessionStorage.removeItem("setupWizardSkipped");
      } catch {
        // ignore storage errors
      }
      toast.success("College setup completed! Student admissions are now open.", {
        position: "top-right",
      });
      if (res?.data?.warning) {
        toast.info(res.data.warning, { position: "top-right", autoClose: 7000 });
      }
      navigate("/dashboard");
    } catch (err) {
      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      logger.error("Failed to mark setup complete:", statusCode, errorCode);
      if (statusCode === 401 || (errorCode && AUTH_ERROR_CODES.has(errorCode))) {
        return;
      }
      toast.error(
        err.response?.data?.message ||
          "Setup incomplete. Please complete all required steps first.",
        { position: "top-right" },
      );
    } finally {
      setLoading(false);
    }
  };

  const skipWizard = () => {
    try {
      sessionStorage.setItem("setupWizardSkipped", "true");
    } catch {
      // ignore storage errors
    }
    navigate("/dashboard");
  };

  if (!user || user.role !== "COLLEGE_ADMIN") return null;

  if (pageError) {
    return (
      <ApiError
        statusCode={pageError.statusCode}
        errorCode={pageError.errorCode}
        onRetry={fetchStatus}
        onGoBack={() => navigate(-1)}
      />
    );
  }

  // First load: show a neutral placeholder instead of flashing the wizard
  // and then swapping it for the overview.
  if (statusLoading && !setupStatus) {
    return (
      <div className="setup-wizard-container">
        <div
          className="setup-wizard-card setup-wizard-loading"
          role="status"
          aria-live="polite"
        >
          <span className="setup-wizard-spinner" aria-hidden="true" />
          <span>Loading college setup...</span>
        </div>
      </div>
    );
  }

  // Setup already finished: single-page overview instead of the wizard.
  if (setupStatus?.setupCompleted === true) {
    return <SetupOverview />;
  }

  const completedRequiredCount = REQUIRED_STEP_IDS.filter((id) =>
    isStepComplete(id),
  ).length;
  const totalRequiredCount = REQUIRED_STEP_IDS.length;
  const progressPct = Math.round(
    (completedRequiredCount / totalRequiredCount) * 100,
  );
  const activeStep = STEPS[currentStep];
  const ActiveStepIcon = activeStep?.icon;
  const activeStepComplete = activeStep ? isStepComplete(activeStep.id) : false;

  return (
    <div className="setup-wizard-container">
      <div className="setup-wizard-card">
        <header className="setup-wizard-header">
          <div className="setup-wizard-header-top">
            <div className="setup-wizard-brand">
              <div className="setup-wizard-brand-icon" aria-hidden="true">
                <FaRocket />
              </div>
              <div>
                <h2>Welcome to NOVAA!</h2>
                <p>
                  {allStepsComplete()
                    ? "All required steps are done. Finish setup to open student registrations."
                    : "Let's get your college fully set up. Complete the required steps to unlock student registrations."}
                </p>
              </div>
            </div>
            <button
              type="button"
              className="setup-wizard-close"
              onClick={skipWizard}
              title="Skip for now"
              aria-label="Skip college setup and return to dashboard"
            >
              <FaTimes aria-hidden="true" />
            </button>
          </div>

          <div className="setup-wizard-progress">
            <div className="setup-wizard-progress-meta">
              <span>
                {completedRequiredCount} of {totalRequiredCount} required steps
                completed
              </span>
              <span className="setup-wizard-progress-pct">{progressPct}%</span>
            </div>
            <div
              className="setup-wizard-progress-track"
              role="progressbar"
              aria-valuenow={progressPct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Required setup steps progress"
            >
              <div
                className="setup-wizard-progress-fill"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        </header>

        <nav className="setup-stepper-wrap" aria-label="College setup steps">
          <div className="setup-wizard-steps">
            {STEPS.map((step, index) => {
              const isActive = index === currentStep;
              const complete = isStepComplete(step.id);
              const statusText = complete
                ? "Completed"
                : step.optional
                  ? "Optional"
                  : "Required";

              return (
                <button
                  key={step.id}
                  type="button"
                  className={`setup-step ${isActive ? "active" : ""} ${complete ? "complete" : ""} ${step.optional ? "optional" : ""}`}
                  onClick={() => setCurrentStep(index)}
                  aria-current={isActive ? "step" : undefined}
                  aria-label={`Step ${index + 1}: ${step.title} (${statusText})`}
                >
                  <span className="setup-step-icon" aria-hidden="true">
                    {complete ? <FaCheck /> : index + 1}
                  </span>
                  <span className="setup-step-content">
                    <span className="setup-step-title">{step.title}</span>
                    {step.optional && !complete && (
                      <span className="setup-step-optional-tag">Optional</span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          {activeStep && (
            <div className="setup-stepper-mobile-label">
              <span>
                Step {currentStep + 1} of {STEPS.length}: {activeStep.title}
              </span>
              {!statusLoading && (
                <span
                  className={`setup-step-badge ${
                    activeStepComplete
                      ? "setup-step-badge--done"
                      : activeStep.optional
                        ? "setup-step-badge--optional"
                        : "setup-step-badge--pending"
                  }`}
                >
                  {activeStepComplete
                    ? "Completed"
                    : activeStep.optional
                      ? "Optional"
                      : "Required"}
                </span>
              )}
            </div>
          )}
        </nav>

        <div className="setup-wizard-body">
          {!statusLoading && allStepsComplete() && (
            <div className="setup-live-banner" role="status">
              <div className="setup-live-banner-content">
                <FaCheckCircle aria-hidden="true" />
                <span>
                  All required steps are complete. Finish setup to open
                  student registrations.
                </span>
              </div>
              <button
                type="button"
                className="erp-btn erp-btn-primary"
                disabled={loading}
                onClick={markComplete}
              >
                <span>{loading ? "Finalizing..." : "Finish Setup"}</span>
                <FaArrowRight className="erp-btn-icon" aria-hidden="true" />
              </button>
            </div>
          )}

          {activeStep && (
            <div key={activeStep.id} className="setup-step-detail">
              <div className="setup-step-heading-row">
                <div className="setup-step-title-group">
                  <div
                    className={`setup-step-feature-icon ${activeStepComplete ? "setup-step-feature-icon--done" : ""}`}
                    aria-hidden="true"
                  >
                    {ActiveStepIcon && <ActiveStepIcon />}
                  </div>
                  <div>
                    <span className="setup-step-kicker">
                      Step {currentStep + 1} of {STEPS.length}
                    </span>
                    <h3>{activeStep.title}</h3>
                  </div>
                </div>

                {!statusLoading && (
                  <span
                    className={`setup-step-badge ${
                      activeStepComplete
                        ? "setup-step-badge--done"
                        : activeStep.optional
                          ? "setup-step-badge--optional"
                          : "setup-step-badge--pending"
                    }`}
                  >
                    {activeStepComplete
                      ? "Completed"
                      : activeStep.optional
                        ? "Optional"
                        : "Required"}
                  </span>
                )}
              </div>

              <p className="setup-step-description">{activeStep.description}</p>

              <div className="setup-step-hints">
                <h4 className="setup-step-hints-title">
                  <FaInfoCircle aria-hidden="true" />
                  <span>Why this matters</span>
                </h4>
                <ul className="setup-step-hints-list">
                  {activeStep.hints.map((hint) => (
                    <li key={hint} className="setup-step-hint-item">
                      <FaCheck className="setup-hint-check" aria-hidden="true" />
                      <span>{hint}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="setup-step-actions">
                {!statusLoading && activeStepComplete ? (
                  <>
                    <span className="setup-step-complete-pill">
                      <FaCheckCircle aria-hidden="true" />
                      <span>Completed</span>
                    </span>
                    <button
                      type="button"
                      className="erp-btn erp-btn-secondary"
                      onClick={() => goToStep(activeStep.reviewPath || activeStep.path)}
                    >
                      <span>{activeStep.reviewLabel}</span>
                      <FaArrowRight
                        className="erp-btn-icon"
                        aria-hidden="true"
                      />
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="erp-btn erp-btn-primary"
                    onClick={() => goToStep(activeStep.path)}
                  >
                    <span>{activeStep.actionLabel}</span>
                    <FaArrowRight className="erp-btn-icon" aria-hidden="true" />
                  </button>
                )}
              </div>

              {activeStep.id === "fees" && !statusLoading && (
                setupStatus?.paymentGatewayConfigured === true ? (
                  <div className="setup-step-actions" style={{ marginTop: "14px" }}>
                    <span className="setup-step-complete-pill">
                      <FaCreditCard aria-hidden="true" />
                      <span>
                        Online Payment Gateway Active
                        {Array.isArray(setupStatus.activePaymentGateways) &&
                        setupStatus.activePaymentGateways.length > 0
                          ? ` (${setupStatus.activePaymentGateways.map((g) => g.toUpperCase()).join(", ")})`
                          : ""}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="erp-btn erp-btn-secondary"
                      onClick={() => goToStep("/system-settings/fees")}
                    >
                      <span>Manage Payment Gateways</span>
                      <FaArrowRight className="erp-btn-icon" aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  <div className="setup-missing-alert" role="note">
                    <FaCreditCard aria-hidden="true" />
                    <div style={{ flex: 1 }}>
                      <strong>
                        {setupStatus?.paymentGatewayConfigured === false
                          ? "No Online Payment Gateway Configured (Recommended):"
                          : "Online Payment Gateways (Optional for Offline / Required for Online Fees):"}
                      </strong>{" "}
                      Configure Stripe or Razorpay in Fee &amp; Payment Settings to accept online student payments.
                      <div style={{ marginTop: "10px" }}>
                        <button
                          type="button"
                          className="erp-btn erp-btn-secondary"
                          onClick={() => goToStep("/system-settings/fees")}
                        >
                          <FaCreditCard className="erp-btn-icon" aria-hidden="true" />
                          <span>Configure Payment Gateway</span>
                          <FaArrowRight className="erp-btn-icon" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                )
              )}

              {!statusLoading &&
                currentStep === STEPS.length - 1 &&
                setupStatus?.paymentGatewayConfigured === false && (
                  <div className="setup-missing-alert" role="note">
                    <FaCreditCard aria-hidden="true" />
                    <div>
                      <strong>Online payments disabled:</strong> No active Stripe or Razorpay gateway is configured. You can finish setup for offline fee collection now or{" "}
                      <button
                        type="button"
                        onClick={() => goToStep("/system-settings/fees")}
                        style={{
                          background: "none",
                          border: "none",
                          padding: 0,
                          color: "inherit",
                          fontWeight: 700,
                          textDecoration: "underline",
                          cursor: "pointer",
                        }}
                      >
                        configure a payment gateway
                      </button>
                      .
                    </div>
                  </div>
                )}

              {!statusLoading &&
                currentStep === STEPS.length - 1 &&
                !allStepsComplete() && (
                  <div className="setup-missing-alert" role="status">
                    <FaExclamationTriangle aria-hidden="true" />
                    <div>
                      <strong>Still required before finishing setup:</strong>{" "}
                      {getPendingRequiredSteps()
                        .map((step) => step.title)
                        .join(", ")}
                    </div>
                  </div>
                )}
            </div>
          )}
        </div>

        <footer className="setup-wizard-footer">
          <button
            type="button"
            className="erp-btn erp-btn-secondary"
            disabled={currentStep === 0}
            onClick={() => setCurrentStep((s) => s - 1)}
          >
            <FaArrowLeft className="erp-btn-icon" aria-hidden="true" />
            <span>Previous</span>
          </button>

          <button
            type="button"
            className="erp-btn erp-btn-outline"
            onClick={skipWizard}
          >
            Skip for Now
          </button>

          {currentStep < STEPS.length - 1 ? (
            <button
              type="button"
              className="erp-btn erp-btn-primary"
              onClick={() => setCurrentStep((s) => s + 1)}
              disabled={statusLoading}
            >
              <span>Next</span>
              <FaArrowRight className="erp-btn-icon" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              className="erp-btn erp-btn-success"
              onClick={markComplete}
              disabled={loading || statusLoading || !allStepsComplete()}
            >
              <FaCheckCircle className="erp-btn-icon" aria-hidden="true" />
              <span>
                {loading
                  ? "Saving..."
                  : statusLoading
                    ? "Checking..."
                    : !allStepsComplete()
                      ? "Complete all required steps"
                      : "Finish Setup"}
              </span>
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}