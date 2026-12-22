import { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import publicApi from "../../api/publicAxios";
import RegistrationPaymentResumeLinkRequest from "../../components/RegistrationPaymentResumeLinkRequest";
import { extractBlobErrorMessage } from "../../utils/blobError";
import {
  FaCheckCircle,
  FaClock,
  FaDownload,
  FaExclamationTriangle,
  FaSyncAlt,
  FaUniversity,
} from "react-icons/fa";

export default function RegistrationPaymentSuccess() {
  const navigate = useNavigate();
  const params = new URLSearchParams(window.location.search);
  const paymentId = params.get("paymentId");
  const sessionId = params.get("session_id");
  const queryToken = params.get("token");

  let storedToken = queryToken || "";
  if (!storedToken && paymentId) {
    try {
      storedToken = sessionStorage.getItem(`novaa_reg_payment_${paymentId}`) || "";
    } catch {
      storedToken = "";
    }
  }

  const [verifying, setVerifying] = useState(true);
  const [settled, setSettled] = useState(false);
  const [payment, setPayment] = useState(null);
  const [student, setStudent] = useState(null);
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState(false);

  const verifyStripe = useCallback(async () => {
    if (!paymentId || (!sessionId && !storedToken)) {
      setError("Missing payment reference parameters. Use the registration resume link to check status.");
      setVerifying(false);
      return;
    }

    setVerifying(true);
    setError("");
    try {
      const res = await publicApi.post(
        `/public/registration-fee/${paymentId}/verify/stripe`,
        {
          sessionId,
          ...(storedToken ? { token: storedToken } : {}),
        },
      );
      const data = res.data?.data || res.data || {};
      if (data.payment) setPayment(data.payment);
      if (data.student) setStudent(data.student);
      const isPaid = ["SUCCESSFUL", "PAID", "WAIVED"].includes(data.payment?.status);
      setSettled(isPaid);
      if (!isPaid) {
        setError("Stripe confirmation is still pending. Please click Refresh Status in a few seconds.");
      }
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Could not confirm payment immediately. No second charge will be taken — retry checking status below.",
      );
    } finally {
      setVerifying(false);
    }
  }, [paymentId, sessionId, storedToken]);

  useEffect(() => {
    verifyStripe();
  }, [verifyStripe]);

  const handleDownloadReceipt = async () => {
    if (!paymentId || (!storedToken && !sessionId)) return;
    setDownloading(true);
    try {
      const response = await publicApi.get(
        `/public/registration-fee/${paymentId}/receipt`,
        {
          params: storedToken ? { token: storedToken } : { sessionId },
          responseType: "blob",
        },
      );
      const blob = new Blob([response.data], { type: "application/pdf" });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `registration-receipt-${payment?.receiptNumber || paymentId}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setError(
        await extractBlobErrorMessage(
          err,
          "Could not download the receipt. Request a new payment link by email and try again.",
        ),
      );
    } finally {
      setDownloading(false);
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
      <div
        style={{
          maxWidth: "580px",
          width: "100%",
          background: "#ffffff",
          borderRadius: "16px",
          padding: "2rem",
          boxShadow: "0 14px 36px rgba(15, 23, 42, 0.12)",
          border: "1px solid #cbd5e1",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", marginBottom: "1rem" }}>
          <FaUniversity size={24} color="#0284c7" />
          <h2 style={{ fontSize: "1.3rem", fontWeight: 800, color: "#0f172a" }}>
            NOVAA Registration Fee Verification
          </h2>
        </div>

        {verifying ? (
          <div style={{ display: "flex", alignItems: "center", gap: "0.65rem", color: "#1d4ed8", padding: "1rem 0" }}>
            <FaClock />
            <span>Verifying your Stripe payment session securely...</span>
          </div>
        ) : settled ? (
          <div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.6rem",
                padding: "1rem",
                borderRadius: "10px",
                background: "#ecfdf5",
                border: "1px solid #a7f3d0",
                color: "#065f46",
                fontWeight: 700,
                marginBottom: "1rem",
              }}
            >
              <FaCheckCircle />
              <span>Registration Fee Verified! Application In Approval Queue.</span>
            </div>

            <div style={{ fontSize: "0.9rem", color: "#334155", lineHeight: 1.7, marginBottom: "1.25rem" }}>
              {student?.fullName && (
                <div>
                  Applicant: <strong>{student.fullName}</strong> ({student.email})
                </div>
              )}
              <div>
                Receipt Number: <strong>{payment?.receiptNumber || "Generated"}</strong>
              </div>
              <div>
                Transaction ID: <strong>{payment?.transactionId || "—"}</strong>
              </div>
              <div>
                Application Status: <strong>PENDING (Admin Approval Queue)</strong>
              </div>
            </div>

            <div
              style={{
                padding: "0.75rem 1rem",
                borderRadius: "8px",
                background: "#f8fafc",
                border: "1px solid #e2e8f0",
                color: "#334155",
                fontSize: "0.875rem",
                marginBottom: "1rem",
              }}
            >
              Your application is awaiting college review. The admissions team will email you after reviewing it.
            </div>

            <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
              {(storedToken || sessionId) && (
                <button
                  type="button"
                  onClick={handleDownloadReceipt}
                  disabled={downloading}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.45rem",
                    padding: "0.65rem 1.15rem",
                    borderRadius: "8px",
                    border: "none",
                    background: "#047857",
                    color: "#ffffff",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  <FaDownload />
                  <span>{downloading ? "Downloading..." : "Download PDF Receipt"}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => navigate("/")}
                style={{
                  padding: "0.65rem 1.15rem",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  color: "#0f172a",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Back to Home
              </button>
            </div>
          </div>
        ) : (
          <div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.6rem",
                padding: "1rem",
                borderRadius: "10px",
                background: "#fffbeb",
                border: "1px solid #fde68a",
                color: "#92400e",
                marginBottom: "1rem",
              }}
            >
              <FaExclamationTriangle />
              <span>{error}</span>
            </div>

            <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", marginBottom: "1rem" }}>
              <button
                type="button"
                onClick={verifyStripe}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.4rem",
                  padding: "0.65rem 1.15rem",
                  borderRadius: "8px",
                  border: "none",
                  background: "#0284c7",
                  color: "#ffffff",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                <FaSyncAlt />
                <span>Refresh Status</span>
              </button>
              <button
                type="button"
                onClick={() => navigate("/")}
                style={{
                  padding: "0.65rem 1.15rem",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  color: "#0f172a",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Back to Home
              </button>
            </div>

            <div
              style={{
                paddingTop: "1rem",
                borderTop: "1px solid #e2e8f0",
              }}
            >
              <p style={{ fontSize: "0.84rem", color: "#475569", marginBottom: "0.5rem" }}>
                Need a fresh payment or status link?
              </p>
              <RegistrationPaymentResumeLinkRequest compact />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

