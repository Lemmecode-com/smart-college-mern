import { useEffect, useState, useCallback } from "react";
import axios from "axios";
import {
  FaCreditCard,
  FaCheckCircle,
  FaSyncAlt,
  FaDownload,
  FaExclamationTriangle,
  FaClock,
  FaTimesCircle,
  FaShieldAlt,
  FaHistory,
  FaBan,
} from "react-icons/fa";
import RegistrationPaymentResumeLinkRequest from "./RegistrationPaymentResumeLinkRequest";
import { extractBlobErrorMessage } from "../utils/blobError";

const publicApi = axios.create({ baseURL: import.meta.env.VITE_API_BASE_URL });

publicApi.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.data?.error) {
      const { error: errorObj } = error.response.data;
      error.response.data.message = errorObj.message;
      error.response.data.code = errorObj.code;
    }
    return Promise.reject(error);
  },
);

const STATUS_CONFIG = {
  INITIATED: {
    label: "Payment Required",
    color: "#b45309",
    bg: "#fef3c7",
    border: "#f59e0b",
  },
  PROCESSING: {
    label: "Processing Payment",
    color: "#1d4ed8",
    bg: "#dbeafe",
    border: "#3b82f6",
  },
  SUCCESSFUL: {
    label: "Paid & Submitted",
    color: "#047857",
    bg: "#d1fae5",
    border: "#10b981",
  },
  PAID: {
    label: "Paid & Submitted",
    color: "#047857",
    bg: "#d1fae5",
    border: "#10b981",
  },
  WAIVED: {
    label: "Fee Waived",
    color: "#0f766e",
    bg: "#ccfbf1",
    border: "#14b8a6",
  },
  FAILED: {
    label: "Payment Failed (Retry Allowed)",
    color: "#b91c1c",
    bg: "#fee2e2",
    border: "#ef4444",
  },
  CANCELLED: {
    label: "Checkout Cancelled (Retry Allowed)",
    color: "#9a3412",
    bg: "#ffedd5",
    border: "#f97316",
  },
  EXPIRED: {
    label: "Session Expired (Retry Allowed)",
    color: "#9a3412",
    bg: "#ffedd5",
    border: "#f97316",
  },
  PARTIALLY_REFUNDED: {
    label: "Partially Refunded",
    color: "#6d28d9",
    bg: "#ede9fe",
    border: "#8b5cf6",
  },
  REFUNDED: {
    label: "Refunded (Approval Blocked)",
    color: "#991b1b",
    bg: "#fee2e2",
    border: "#dc2626",
  },
  DISPUTED: {
    label: "Disputed (Under Hold)",
    color: "#c2410c",
    bg: "#ffedd5",
    border: "#ea580c",
  },
  CHARGED_BACK: {
    label: "Charged Back (Final Reversal)",
    color: "#7f1d1d",
    bg: "#fecaca",
    border: "#b91c1c",
  },
};

function formatCurrency(amount, currency = "INR") {
  const num = Number(amount || 0);
  if (String(currency).toUpperCase() === "USD") {
    return `$${num.toLocaleString("en-US")}`;
  }
  return `₹${num.toLocaleString("en-IN")}`;
}

function loadRazorpayScript() {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);

  return new Promise((resolve) => {
    const existing = document.querySelector(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]',
    );
    if (existing) {
      existing.addEventListener("load", () => resolve(Boolean(window.Razorpay)));
      existing.addEventListener("error", () => resolve(false));
      return;
    }

    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export default function RegistrationPaymentCheckout({
  paymentId,
  token,
  initialPayment = null,
  initialStudent = null,
  initialCollege = null,
  initialPaymentOptions = null,
  onPaid = null,
  onBack = null,
}) {
  const [payment, setPayment] = useState(initialPayment);
  const [student, setStudent] = useState(initialStudent);
  const [college, setCollege] = useState(initialCollege);
  const [paymentOptions, setPaymentOptions] = useState(initialPaymentOptions);
  const [selectedGateway, setSelectedGateway] = useState(
    initialPaymentOptions?.defaultGateway ||
      initialPaymentOptions?.gateways?.[0]?.code ||
      "",
  );
  const [busyGateway, setBusyGateway] = useState("");
  const [cancellingAttempt, setCancellingAttempt] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const [infoMessage, setInfoMessage] = useState("");
  const [showTimeline, setShowTimeline] = useState(false);
  const [linkNeedsRenewal, setLinkNeedsRenewal] = useState(false);
  const [showNewLinkForm, setShowNewLinkForm] = useState(false);

  const effectiveId = paymentId || payment?._id;
  const isSettled = ["SUCCESSFUL", "PAID", "WAIVED"].includes(payment?.status);
  const isLockedDispute = [
    "DISPUTED",
    "CHARGED_BACK",
    "REFUNDED",
    "PARTIALLY_REFUNDED",
  ].includes(payment?.status);
  const canRetryPay = !isSettled && !isLockedDispute;
  const hasUnexpiredAttempt = Boolean(
    payment?.activeAttemptExpiresAt &&
      new Date(payment.activeAttemptExpiresAt).getTime() > Date.now(),
  );
  const isProcessingActive =
    payment?.status === "PROCESSING" &&
    (!payment?.activeAttemptExpiresAt || hasUnexpiredAttempt);

  const fetchStatus = useCallback(
    async ({ sync = false } = {}) => {
      if (!effectiveId || !token) return;
      setSyncing(true);
      try {
        const res = await publicApi.get(
          `/public/registration-fee/${effectiveId}/status`,
          { params: { token, ...(sync ? { sync: "true" } : {}) } },
        );
        const payload = res.data?.data || res.data || {};
        if (payload.payment) setPayment(payload.payment);
        if (payload.student) setStudent(payload.student);
        if (payload.college) setCollege(payload.college);
        if (payload.paymentOptions) {
          setPaymentOptions(payload.paymentOptions);
          if (!selectedGateway && payload.paymentOptions.defaultGateway) {
            setSelectedGateway(payload.paymentOptions.defaultGateway);
          } else if (
            !selectedGateway &&
            payload.paymentOptions.gateways?.length > 0
          ) {
            setSelectedGateway(payload.paymentOptions.gateways[0].code);
          }
        }
        if (["SUCCESSFUL", "PAID", "WAIVED"].includes(payload.payment?.status)) {
          onPaid?.(payload);
        }
      } catch (err) {
        const code = err.response?.data?.code || err.response?.data?.error?.code;
        const expired =
          code === "PAYMENT_TOKEN_EXPIRED" ||
          code === "RESUME_LINK_INVALID" ||
          /request a new email link|expired or was already used/i.test(
            err.response?.data?.message || "",
          );
        setLinkNeedsRenewal(expired);
        setError(
          expired
            ? "This payment link has expired or was already used. Request a new email link to continue."
            : err.response?.data?.message || "Failed to refresh payment status",
        );
      } finally {
        setSyncing(false);
      }
    },
    [effectiveId, token, selectedGateway, onPaid],
  );

  useEffect(() => {
    if (token && effectiveId) {
      try {
        sessionStorage.setItem(`novaa_reg_payment_${effectiveId}`, token);
      } catch {
        // Ignore storage quota errors
      }
    }
  }, [effectiveId, token]);

  useEffect(() => {
    if (!payment && effectiveId && token) {
      fetchStatus({ sync: false });
    }
  }, [payment, effectiveId, token, fetchStatus]);

  useEffect(() => {
    if (payment?.status !== "PROCESSING" || !effectiveId || !token) return undefined;
    const timer = setInterval(() => {
      fetchStatus({ sync: true });
    }, 8000);
    return () => clearInterval(timer);
  }, [payment?.status, effectiveId, token, fetchStatus]);

  const handleMarkClientState = async (targetState, gateway, ref = {}) => {
    try {
      const res = await publicApi.post(
        `/public/registration-fee/${effectiveId}/mark-client-state`,
        {
          token,
          targetState,
          gateway,
          ...ref,
        },
      );
      const updated = res.data?.data?.payment;
      if (updated) setPayment(updated);
    } catch {
      // Non-blocking telemetry
    }
  };

  const handleCancelAttempt = async () => {
    if (!effectiveId || !token || cancellingAttempt) return;
    setCancellingAttempt(true);
    setError("");
    setInfoMessage("");
    try {
      const res = await publicApi.post(
        `/public/registration-fee/${effectiveId}/cancel-attempt`,
        { token },
      );
      const data = res.data?.data || res.data || {};
      if (data.payment) setPayment(data.payment);
      if (data.student) setStudent(data.student);

      if (data.alreadyPaid || ["SUCCESSFUL", "PAID", "WAIVED"].includes(data.payment?.status)) {
        setInfoMessage(
          "Your payment was already confirmed! Application moved to College Approval Queue.",
        );
        onPaid?.(data);
      } else {
        setInfoMessage(
          "Previous unpaid attempt cancelled. Please select a payment method and click Pay Now.",
        );
      }
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Could not cancel previous attempt. Please refresh payment status.",
      );
    } finally {
      setCancellingAttempt(false);
    }
  };

  const handlePayNow = async (gatewayOverride = null) => {
    const gatewayCode = (gatewayOverride || selectedGateway || "").toLowerCase();
    if (!gatewayCode || busyGateway) return;

    setBusyGateway(gatewayCode);
    setError("");
    setInfoMessage("");

    try {
      const res = await publicApi.post(
        `/public/registration-fee/${effectiveId}/checkout`,
        { gateway: gatewayCode, token },
      );
      const data = res.data?.data || res.data || {};

      if (data.alreadyPaid) {
        if (data.payment) setPayment(data.payment);
        if (data.student) setStudent(data.student);
        setInfoMessage(
          "Your registration fee is already verified! Application moved to College Approval Queue.",
        );
        onPaid?.(data);
        setBusyGateway("");
        return;
      }

      if (data.registrationPayment) {
        setPayment(data.registrationPayment);
      }

      if (data.gateway === "STRIPE") {
        try {
          sessionStorage.setItem(`novaa_reg_payment_${effectiveId}`, token);
        } catch {
          // Ignore storage issues
        }
        window.location.href = data.checkoutUrl;
        return;
      }

      if (data.gateway === "RAZORPAY") {
        const sdkLoaded = await loadRazorpayScript();
        if (!sdkLoaded || !window.Razorpay) {
          setError(
            "Unable to load Razorpay Checkout SDK. Check your connection and retry.",
          );
          setBusyGateway("");
          return;
        }

        await handleMarkClientState("PROCESSING", "RAZORPAY", {
          orderId: data.orderId,
        });

        const rzp = new window.Razorpay({
          key: data.keyId,
          amount: data.amount,
          currency: data.currency || "INR",
          name: college?.name || "NOVAA Registration Fee",
          description: "Admission Registration Fee (Phase 1 Flat Fee)",
          order_id: data.orderId,
          prefill: data.prefill || {},
          handler: async (rzpResponse) => {
            try {
              const verifyRes = await publicApi.post(
                `/public/registration-fee/${effectiveId}/verify/razorpay`,
                {
                  token,
                  razorpay_order_id: rzpResponse.razorpay_order_id,
                  razorpay_payment_id: rzpResponse.razorpay_payment_id,
                  razorpay_signature: rzpResponse.razorpay_signature,
                },
              );
              const vData = verifyRes.data?.data || verifyRes.data || {};
              if (vData.payment) setPayment(vData.payment);
              if (vData.student) setStudent(vData.student);
              const settledStatus = ["SUCCESSFUL", "PAID", "WAIVED"].includes(
                vData.payment?.status,
              );
              if (
                !settledStatus &&
                (vData.processing || vData.settled === false || vData.payment?.status === "PROCESSING")
              ) {
                setInfoMessage(
                  "Payment is authorized and awaiting capture. Your application will be submitted once capture is confirmed. Please do not pay again — refresh payment status shortly.",
                );
                return;
              }
              setInfoMessage(
                "Payment verified! Your application is now in the College Approval Queue.",
              );
              onPaid?.(vData);
            } catch (verifyErr) {
              setError(
                verifyErr.response?.data?.message ||
                  "Payment captured verification failed. Click Refresh Status before retrying.",
              );
            } finally {
              setBusyGateway("");
            }
          },
          modal: {
            ondismiss: async () => {
              await handleMarkClientState("CANCELLED", "RAZORPAY", {
                orderId: data.orderId,
                reason: "Checkout closed by applicant",
              });
              setInfoMessage(
                "Checkout window closed. If money was debited, click 'Refresh Payment Status' before paying again.",
              );
              setBusyGateway("");
            },
          },
        });

        rzp.on?.("payment.failed", async (failEvent) => {
          await handleMarkClientState("FAILED", "RAZORPAY", {
            orderId: data.orderId,
            reason:
              failEvent?.error?.description ||
              failEvent?.error?.reason ||
              "Razorpay payment failed",
          });
          setError(
            failEvent?.error?.description ||
              "Payment did not succeed. You can retry securely.",
          );
          setBusyGateway("");
        });

        rzp.open();
      }
    } catch (err) {
      const code = err.response?.data?.code || err.response?.data?.error?.code;
      const expired =
        code === "PAYMENT_TOKEN_EXPIRED" ||
        code === "RESUME_LINK_INVALID" ||
        /request a new email link|expired or was already used/i.test(
          err.response?.data?.message || "",
        );
      setLinkNeedsRenewal(expired);
      setError(
        expired
          ? "This payment link has expired or was already used. Request a new email link to continue."
          : err.response?.data?.message || "Could not start payment checkout",
      );
      setBusyGateway("");
    }
  };

  const handleDownloadReceipt = async () => {
    if (!effectiveId || !token) return;
    setDownloading(true);
    try {
      const response = await publicApi.get(
        `/public/registration-fee/${effectiveId}/receipt`,
        {
          params: { token },
          responseType: "blob",
        },
      );
      const blob = new Blob([response.data], { type: "application/pdf" });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `registration-receipt-${
        payment?.receiptNumber || effectiveId
      }.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setError(
        await extractBlobErrorMessage(err, "Failed to download PDF receipt"),
      );
    } finally {
      setDownloading(false);
    }
  };

  const statusMeta = STATUS_CONFIG[payment?.status] || STATUS_CONFIG.INITIATED;
  const activeGateways = paymentOptions?.gateways || [];

  return (
    <div
      style={{
        background: "#ffffff",
        border: "1px solid #cbd5e1",
        borderRadius: "14px",
        padding: "1.5rem",
        boxShadow: "0 8px 24px rgba(15, 23, 42, 0.08)",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: "1rem",
          flexWrap: "wrap",
          marginBottom: "1.25rem",
        }}
      >
        <div>
          <p
            style={{
              fontSize: "0.75rem",
              fontWeight: 700,
              color: "#0284c7",
              textTransform: "uppercase",
              letterSpacing: "0.06em",
              marginBottom: "0.25rem",
            }}
          >
            Phase 1 Admission Registration Fee
          </p>
          <h3 style={{ fontSize: "1.25rem", fontWeight: 700, color: "#0f172a" }}>
            {college?.name || "College"} — Registration Checkout
          </h3>
          {student && (
            <p style={{ fontSize: "0.875rem", color: "#475569", marginTop: "0.25rem" }}>
              Applicant: <strong>{student.fullName}</strong> ({student.email})
            </p>
          )}
        </div>

        <span
          style={{
            padding: "0.4rem 0.85rem",
            borderRadius: "999px",
            fontSize: "0.8rem",
            fontWeight: 700,
            color: statusMeta.color,
            background: statusMeta.bg,
            border: `1px solid ${statusMeta.border}`,
          }}
        >
          {statusMeta.label}
        </span>
      </div>

      {/* Fee Snapshot Box */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
          gap: "0.75rem",
          background: "#f8fafc",
          border: "1px solid #e2e8f0",
          borderRadius: "10px",
          padding: "1rem",
          marginBottom: "1rem",
        }}
      >
        <div>
          <span style={{ fontSize: "0.75rem", color: "#64748b" }}>Locked Fee Amount</span>
          <div style={{ fontSize: "1.35rem", fontWeight: 800, color: "#0f172a" }}>
            {formatCurrency(payment?.amount, payment?.currency)}
          </div>
          <span style={{ fontSize: "0.72rem", color: "#64748b" }}>
            {payment?.currency || "INR"} • Exempt from GST (Phase 1 Flat Fee)
          </span>
        </div>

        <div>
          <span style={{ fontSize: "0.75rem", color: "#64748b" }}>Application Status</span>
          <div style={{ fontSize: "0.95rem", fontWeight: 700, color: "#0f172a", marginTop: "0.2rem" }}>
            {isSettled
              ? "PENDING (Admin Approval Queue)"
              : student?.status || "PENDING_PAYMENT"}
          </div>
          <span style={{ fontSize: "0.72rem", color: "#64748b" }}>
            Fee success submits to Admin Queue (no auto-approval)
          </span>
        </div>

        {payment?.receiptNumber && (
          <div>
            <span style={{ fontSize: "0.75rem", color: "#64748b" }}>Receipt & Tx ID</span>
            <div style={{ fontSize: "0.88rem", fontWeight: 700, color: "#0f172a" }}>
              {payment.receiptNumber}
            </div>
            <span style={{ fontSize: "0.72rem", color: "#64748b", wordBreak: "break-all" }}>
              {payment.transactionId || "—"}
            </span>
          </div>
        )}
      </div>

      {error && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.5rem",
            padding: "0.75rem 1rem",
            borderRadius: "8px",
            background: "#fef2f2",
            border: "1px solid #fecaca",
            color: "#991b1b",
            fontSize: "0.875rem",
            marginBottom: "1rem",
          }}
        >
          <FaTimesCircle />
          <span>{error}</span>
        </div>
      )}
      {linkNeedsRenewal && (
        <div className="registration-resume-renewal">
          {!showNewLinkForm ? (
            <button
              type="button"
              aria-expanded={showNewLinkForm}
              onClick={() => setShowNewLinkForm(true)}
            >
              Get a new link
            </button>
          ) : (
            <RegistrationPaymentResumeLinkRequest
              collegeCode={college?.code || ""}
              initialEmail={student?.email || ""}
              compact
            />
          )}
        </div>
      )}

      {infoMessage && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.5rem",
            padding: "0.75rem 1rem",
            borderRadius: "8px",
            background: "#eff6ff",
            border: "1px solid #bfdbfe",
            color: "#1e40af",
            fontSize: "0.875rem",
            marginBottom: "1rem",
          }}
        >
          <FaCheckCircle />
          <span>{infoMessage}</span>
        </div>
      )}

      {isSettled && (
        <div
          style={{
            padding: "1rem",
            borderRadius: "10px",
            background: "#ecfdf5",
            border: "1px solid #a7f3d0",
            marginBottom: "1rem",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", color: "#065f46", fontWeight: 700 }}>
            <FaCheckCircle />
            <span>
              {payment?.status === "WAIVED"
                ? "Registration Fee Waived — Application Submitted for Admin Review"
                : "Registration Fee Paid & Verified — Application In Admin Approval Queue"}
            </span>
          </div>
          <p style={{ fontSize: "0.85rem", color: "#047857", marginTop: "0.35rem" }}>
            Admissions staff will verify your documents and notify you by email once approved.
          </p>
          <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", marginTop: "0.85rem" }}>
            <button
              type="button"
              onClick={handleDownloadReceipt}
              disabled={downloading}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.45rem",
                padding: "0.6rem 1rem",
                borderRadius: "8px",
                border: "none",
                background: "#047857",
                color: "#ffffff",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              <FaDownload />
              <span>{downloading ? "Preparing PDF..." : "Download PDF Receipt"}</span>
            </button>
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                style={{
                  padding: "0.6rem 1rem",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  color: "#0f172a",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Back to Registration Page
              </button>
            )}
          </div>
        </div>
      )}

      {isLockedDispute && (
        <div
          style={{
            padding: "1rem",
            borderRadius: "10px",
            background: "#fff7ed",
            border: "1px solid #fdba74",
            color: "#9a3412",
            marginBottom: "1rem",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontWeight: 700 }}>
            {payment?.status === "CHARGED_BACK" ? <FaBan /> : <FaExclamationTriangle />}
            <span>
              {payment?.status === "CHARGED_BACK"
                ? "Chargeback Recorded — Online Checkout Locked"
                : payment?.status === "REFUNDED"
                  ? "Payment Refunded — Online Checkout Locked"
                  : payment?.status === "PARTIALLY_REFUNDED"
                    ? "Partial Refund Recorded — Online Checkout Locked"
                    : "Payment Disputed — Application Hold Active"}
            </span>
          </div>
          <p style={{ fontSize: "0.85rem", marginTop: "0.35rem" }}>
            {payment?.status === "CHARGED_BACK"
              ? "A final chargeback was recorded on this payment. Please contact the college finance office."
              : payment?.status === "REFUNDED" || payment?.status === "PARTIALLY_REFUNDED"
                ? "A refund has been recorded for this registration payment. Please contact the college finance or admissions office for next steps."
                : "Your transaction is currently under dispute review by the payment gateway and college finance team."}
          </p>
        </div>
      )}

      {canRetryPay && (
        <div>
          {payment?.status === "PROCESSING" && (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "0.65rem",
                padding: "0.85rem",
                borderRadius: "8px",
                background: "#eff6ff",
                border: "1px solid #93c5fd",
                color: "#1e40af",
                fontSize: "0.85rem",
                marginBottom: "0.85rem",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <FaClock style={{ flexShrink: 0 }} />
                <span>
                  {isProcessingActive
                    ? "A previous checkout attempt is still marked in progress. Refresh status first if you completed payment, or cancel the unpaid attempt to retry."
                    : "Your previous payment attempt window has expired. You can start a fresh payment attempt below."}
                </span>
              </div>
              {isProcessingActive && (
                <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
                  {payment?.paymentGateway === "STRIPE" &&
                    payment?.activeCheckoutUrl &&
                    hasUnexpiredAttempt && (
                      <a
                        href={payment.activeCheckoutUrl}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "0.35rem",
                          padding: "0.42rem 0.85rem",
                          borderRadius: "7px",
                          background: "#1d4ed8",
                          color: "#ffffff",
                          fontSize: "0.8rem",
                          fontWeight: 700,
                          textDecoration: "none",
                        }}
                      >
                        Continue Ongoing Stripe Checkout
                      </a>
                    )}
                  <button
                    type="button"
                    onClick={handleCancelAttempt}
                    disabled={cancellingAttempt || syncing}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "0.35rem",
                      padding: "0.42rem 0.85rem",
                      borderRadius: "7px",
                      border: "1px solid #93c5fd",
                      background: "#ffffff",
                      color: "#1e3a8a",
                      fontSize: "0.8rem",
                      fontWeight: 700,
                      cursor: cancellingAttempt ? "wait" : "pointer",
                    }}
                  >
                    <span>
                      {cancellingAttempt
                        ? "Checking & Cancelling..."
                        : "Cancel Unpaid Attempt & Retry"}
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}

          {activeGateways.length === 0 ? (
            <div
              style={{
                padding: "0.9rem",
                borderRadius: "8px",
                background: "#fef2f2",
                border: "1px solid #fecaca",
                color: "#991b1b",
                fontSize: "0.875rem",
              }}
            >
              No online payment gateway is currently active for this college. Please contact college admissions.
            </div>
          ) : (
            <>
              <div style={{ marginBottom: "0.9rem" }}>
                <label
                  style={{
                    display: "block",
                    fontSize: "0.85rem",
                    fontWeight: 600,
                    color: "#334155",
                    marginBottom: "0.5rem",
                  }}
                >
                  Select Online Payment Method
                </label>
                <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
                  {activeGateways.map((gw) => {
                    const active = selectedGateway === gw.code;
                    return (
                      <button
                        key={gw.code}
                        type="button"
                        onClick={() => setSelectedGateway(gw.code)}
                        disabled={Boolean(busyGateway)}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "0.45rem",
                          padding: "0.65rem 1.15rem",
                          borderRadius: "9px",
                          border: active
                            ? "2px solid #0284c7"
                            : "1px solid #cbd5e1",
                          background: active ? "#e0f2fe" : "#ffffff",
                          color: active ? "#0369a1" : "#334155",
                          fontWeight: 700,
                          cursor: busyGateway ? "not-allowed" : "pointer",
                        }}
                      >
                        <FaCreditCard />
                        <span>
                          {gw.code === "razorpay" ? "Razorpay (UPI / Card / NetBanking)" : "Stripe (Card Checkout)"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", alignItems: "center" }}>
                <button
                  type="button"
                  onClick={() => handlePayNow()}
                  disabled={!selectedGateway || Boolean(busyGateway) || isProcessingActive}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.5rem",
                    padding: "0.75rem 1.4rem",
                    borderRadius: "9px",
                    border: "none",
                    background:
                      !selectedGateway || busyGateway || isProcessingActive
                        ? "#94a3b8"
                        : "linear-gradient(135deg, #0284c7 0%, #0369a1 100%)",
                    color: "#ffffff",
                    fontWeight: 700,
                    cursor:
                      !selectedGateway || busyGateway || isProcessingActive
                        ? "not-allowed"
                        : "pointer",
                  }}
                >
                  <FaShieldAlt />
                  <span>
                    {busyGateway
                      ? `Opening ${busyGateway.toUpperCase()} Checkout...`
                      : `Pay ${formatCurrency(payment?.amount, payment?.currency)} Now`}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => fetchStatus({ sync: true })}
                  disabled={syncing}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.4rem",
                    padding: "0.72rem 1rem",
                    borderRadius: "9px",
                    border: "1px solid #cbd5e1",
                    background: "#ffffff",
                    color: "#0f172a",
                    fontWeight: 600,
                    cursor: syncing ? "wait" : "pointer",
                  }}
                >
                  <FaSyncAlt />
                  <span>{syncing ? "Checking Gateway..." : "Refresh Payment Status"}</span>
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Event History Disclosure */}
      {Array.isArray(payment?.events) && payment.events.length > 0 && (
        <div style={{ marginTop: "1.1rem", borderTop: "1px solid #e2e8f0", paddingTop: "0.75rem" }}>
          <button
            type="button"
            onClick={() => setShowTimeline((v) => !v)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.4rem",
              background: "transparent",
              border: "none",
              color: "#475569",
              fontSize: "0.82rem",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <FaHistory />
            <span>
              {showTimeline ? "Hide" : "View"} Payment Event History ({payment.events.length})
            </span>
          </button>

          {showTimeline && (
            <div style={{ marginTop: "0.5rem", display: "flex", flexDirection: "column", gap: "0.4rem" }}>
              {payment.events.map((evt, idx) => (
                <div
                  key={evt.eventId || idx}
                  style={{
                    fontSize: "0.78rem",
                    padding: "0.45rem 0.65rem",
                    borderRadius: "6px",
                    background: "#f8fafc",
                    border: "1px solid #e2e8f0",
                    display: "flex",
                    justifyContent: "space-between",
                    gap: "0.75rem",
                    flexWrap: "wrap",
                  }}
                >
                  <span>
                    <strong>{evt.eventType}</strong> ({evt.source}) —{" "}
                    {evt.previousStatus ? `${evt.previousStatus} → ` : ""}
                    {evt.newStatus}
                    {evt.notes ? ` • ${evt.notes}` : ""}
                  </span>
                  <span style={{ color: "#64748b" }}>
                    {evt.occurredAt ? new Date(evt.occurredAt).toLocaleString() : ""}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

