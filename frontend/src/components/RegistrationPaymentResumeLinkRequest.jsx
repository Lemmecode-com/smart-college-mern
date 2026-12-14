import { useEffect, useState } from "react";
import { FaExclamationCircle } from "react-icons/fa";
import publicApi from "../api/publicAxios";
import "./RegistrationPaymentResumeLinkRequest.css";
const GENERIC_MESSAGE =
  "If an application is waiting for payment, we have emailed a link to that address.";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function RegistrationPaymentResumeLinkRequest({
  collegeCode = "",
  initialEmail = "",
  compact = false,
}) {
  const [code, setCode] = useState(collegeCode);
  const [email, setEmail] = useState(initialEmail);
  const [sending, setSending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [requestSent, setRequestSent] = useState(false);
  const [error, setError] = useState("");
  const [validationError, setValidationError] = useState("");

  useEffect(() => {
    if (collegeCode) setCode(collegeCode);
  }, [collegeCode]);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = window.setTimeout(
      () => setCooldown((value) => Math.max(0, value - 1)),
      1000,
    );
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  const validateEmail = (value) => {
    if (!value || value.trim() === "") {
      return "Please enter the email address used for your application.";
    }
    if (!EMAIL_REGEX.test(value.trim())) {
      return "Please enter a valid email address.";
    }
    return "";
  };

  const handleEmailChange = (event) => {
    const value = event.target.value;
    setEmail(value);
    if (validationError) {
      const newError = validateEmail(value);
      setValidationError(newError);
    }
  };

  const handleBlur = () => {
    if (email && email.trim() !== "") {
      const newError = validateEmail(email);
      setValidationError(newError);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!collegeCode && !code.trim()) {
      setError("Please enter your college code.");
      return;
    }
    const validation = validateEmail(email);
    if (validation) {
      setValidationError(validation);
      return;
    }
    setValidationError("");
    setSending(true);
    setError("");
    try {
      await publicApi.post("/public/registration-fee/resume-link", {
        collegeCode: code.trim(),
        email: email.trim(),
      });
      setRequestSent(true);
      setCooldown(60);
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "We couldn't send the request. Please try again.",
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className={`registration-resume-request${compact ? " registration-resume-request--compact" : ""}`}
    >
      <form className="registration-resume-request__form" onSubmit={handleSubmit}>
        {!collegeCode && (
          <label className="registration-resume-request__field">
            <span>College code</span>
            <input
              id="resumeCollegeCode"
              name="resumeCollegeCode"
              type="text"
              autoComplete="off"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              required
            />
          </label>
        )}
        <div className="registration-resume-request__field">
          <label htmlFor="resumeEmail">Email used for your application</label>
          <div className="registration-resume-request__email-row">
            <div className="registration-resume-request__email-control">
              <input
                id="resumeEmail"
                name="resumeEmail"
                type="email"
                autoComplete="off"
                value={email}
                onChange={handleEmailChange}
                onBlur={handleBlur}
                className={validationError ? "registration-resume-request__input--error" : ""}
              />
              {validationError && (
                <div className="registration-resume-request__validation-error">
                  <FaExclamationCircle size={12} />
                  <span>{validationError}</span>
                </div>
              )}
            </div>
            <button
              type="submit"
              className="registration-resume-request__button"
              disabled={sending || cooldown > 0}
            >
              {sending
                ? "Sending..."
                : requestSent && cooldown > 0
                  ? `Resend link (${cooldown}s)`
                  : requestSent
                    ? "Resend link"
                    : "Send link"}
            </button>
          </div>
        </div>
      </form>
      {requestSent && (
        <div className="registration-resume-request__success" role="status">
          <p>{GENERIC_MESSAGE}</p>
          <p>Check your spam folder if the email isn't in your inbox.</p>
        </div>
      )}
      {error && (
        <p className="registration-resume-request__error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
