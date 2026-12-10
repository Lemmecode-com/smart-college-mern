import { useEffect, useState } from "react";
import axios from "axios";
import "./RegistrationPaymentResumeLinkRequest.css";

const publicApi = axios.create({ baseURL: import.meta.env.VITE_API_BASE_URL });
const GENERIC_MESSAGE =
  "If an application is waiting for payment, we have emailed a link to that address.";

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

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSending(true);
    setError("");
    try {
      await publicApi.post("/public/registration-fee/resume-link", {
        collegeCode: code.trim(),
        email: email.trim(),
      });
      setRequestSent(true);
      setCooldown(60);
    } catch {
      setError("We couldn't send the request. Please try again.");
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
        <label className="registration-resume-request__field">
          <span>Email used for your application</span>
          <input
            id="resumeEmail"
            name="resumeEmail"
            type="email"
            autoComplete="off"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
        </label>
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
