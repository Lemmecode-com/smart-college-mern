import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import RegistrationPaymentCheckout from "../../components/RegistrationPaymentCheckout";
import { FaExclamationTriangle, FaLock, FaUniversity } from "react-icons/fa";

const publicApi = axios.create({ baseURL: import.meta.env.VITE_API_BASE_URL });

export default function RegistrationPaymentCancel() {
  const navigate = useNavigate();
  const params = new URLSearchParams(window.location.search);
  const paymentId = params.get("paymentId");
  const [token, setToken] = useState(() => {
    if (!paymentId) return "";
    try {
      return sessionStorage.getItem(`novaa_reg_payment_${paymentId}`) || "";
    } catch {
      return "";
    }
  });
  const [resumeState, setResumeState] = useState(null);
  const [collegeCode, setCollegeCode] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!paymentId || !token) return;
    publicApi
      .post(`/public/registration-fee/${paymentId}/mark-client-state`, {
        token,
        targetState: "CANCELLED",
        gateway: "STRIPE",
        reason: "Stripe Checkout cancelled by applicant",
      })
      .catch(() => {});
  }, [paymentId, token]);

  const handleResumeSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await publicApi.post("/public/registration-fee/resume", {
        collegeCode,
        email,
        password,
      });
      const data = res.data?.data || res.data || {};
      setToken(data.paymentToken || "");
      setResumeState(data);
    } catch (err) {
      setError(err.response?.data?.message || "Failed to resume payment draft");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "linear-gradient(145deg, #e8f6fd 0%, #cce8f6 100%)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "1.5rem",
      }}
    >
      <div style={{ maxWidth: "680px", width: "100%" }}>
        <div
          style={{
            background: "#fff7ed",
            border: "1px solid #fdba74",
            borderRadius: "12px",
            padding: "1rem 1.25rem",
            color: "#9a3412",
            display: "flex",
            alignItems: "center",
            gap: "0.65rem",
            marginBottom: "1rem",
          }}
        >
          <FaExclamationTriangle />
          <span>
            Payment checkout was cancelled before completion. Your registration details remain safely saved — you can retry payment without re-entering your form.
          </span>
        </div>

        {token && (paymentId || resumeState?.registrationPayment?._id) ? (
          <RegistrationPaymentCheckout
            paymentId={resumeState?.registrationPayment?._id || paymentId}
            token={token}
            initialPayment={resumeState?.registrationPayment || null}
            initialStudent={resumeState?.student || null}
            initialCollege={resumeState?.college || null}
            initialPaymentOptions={resumeState?.paymentOptions || null}
            onBack={() => navigate("/")}
          />
        ) : (
          <form
            onSubmit={handleResumeSubmit}
            style={{
              background: "#ffffff",
              borderRadius: "14px",
              padding: "1.5rem",
              border: "1px solid #cbd5e1",
              boxShadow: "0 8px 24px rgba(15, 23, 42, 0.08)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "1rem" }}>
              <FaUniversity color="#0284c7" />
              <h3 style={{ fontSize: "1.1rem", fontWeight: 700, color: "#0f172a" }}>
                Resume Pending Payment Session
              </h3>
            </div>

            {error && (
              <div style={{ color: "#b91c1c", fontSize: "0.875rem", marginBottom: "0.75rem" }}>
                {error}
              </div>
            )}

            <div style={{ display: "grid", gap: "0.85rem" }}>
              <input
                type="text"
                placeholder="College Code (e.g. MIT2025)"
                value={collegeCode}
                onChange={(e) => setCollegeCode(e.target.value)}
                required
                style={{ padding: "0.65rem", borderRadius: "8px", border: "1px solid #cbd5e1" }}
              />
              <input
                type="email"
                placeholder="Registered Email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                style={{ padding: "0.65rem", borderRadius: "8px", border: "1px solid #cbd5e1" }}
              />
              <input
                type="password"
                placeholder="Registration Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                style={{ padding: "0.65rem", borderRadius: "8px", border: "1px solid #cbd5e1" }}
              />
              <button
                type="submit"
                disabled={loading}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "0.45rem",
                  padding: "0.7rem 1.2rem",
                  borderRadius: "8px",
                  border: "none",
                  background: "#0284c7",
                  color: "#ffffff",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                <FaLock />
                <span>{loading ? "Resuming..." : "Resume Checkout"}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

