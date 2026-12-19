import { useContext, useEffect, useState, useCallback } from "react";
import api from "../../../api/axios";
import { AuthContext } from "../../../auth/AuthContext";
import Breadcrumb from "../../../components/Breadcrumb";
import PageHeader from "../../../components/PageHeader";
import Pagination from "../../../components/Pagination";
import "./RegistrationReconciliation.css";
import { toast } from "react-toastify";
import { extractBlobErrorMessage } from "../../../utils/blobError";
import { getRoleDashboardPath } from "../../../utils/roleDashboard";
import {
  FaBalanceScale,
  FaSyncAlt,
  FaCheckCircle,
  FaTimesCircle,
  FaHistory,
  FaDownload,
  FaExclamationTriangle,
  FaShieldAlt,
} from "react-icons/fa";

const STATE_BADGE_MAP = {
  INITIATED: { bg: "#fef3c7", color: "#92400e", label: "INITIATED" },
  PROCESSING: { bg: "#dbeafe", color: "#1e40af", label: "PROCESSING" },
  SUCCESSFUL: { bg: "#d1fae5", color: "#065f46", label: "SUCCESSFUL" },
  PAID: { bg: "#d1fae5", color: "#065f46", label: "PAID" },
  WAIVED: { bg: "#ccfbf1", color: "#115e59", label: "WAIVED" },
  FAILED: { bg: "#fee2e2", color: "#991b1b", label: "FAILED" },
  CANCELLED: { bg: "#ffedd5", color: "#9a3412", label: "CANCELLED" },
  EXPIRED: { bg: "#ffedd5", color: "#9a3412", label: "EXPIRED" },
  PARTIALLY_REFUNDED: { bg: "#ede9fe", color: "#5b21b6", label: "PARTIALLY_REFUNDED" },
  REFUNDED: { bg: "#fee2e2", color: "#991b1b", label: "REFUNDED" },
  DISPUTED: { bg: "#ffedd5", color: "#c2410c", label: "DISPUTED (HOLD)" },
  CHARGED_BACK: { bg: "#fecaca", color: "#7f1d1d", label: "CHARGED_BACK (FINAL)" },
};

const ITEMS_PER_PAGE = 10;

export default function RegistrationReconciliation() {
  const { user } = useContext(AuthContext) || {};
  const [filterMode, setFilterMode] = useState("EXCEPTIONS");
  const [payments, setPayments] = useState([]);
  const [summary, setSummary] = useState({
    total: 0,
    requiresActionCount: 0,
    processingCount: 0,
    disputedCount: 0,
    chargedBackCount: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeAction, setActiveAction] = useState(null); // { payment, action }
  const [txIdInput, setTxIdInput] = useState("");
  const [gatewayInput, setGatewayInput] = useState("RAZORPAY");
  const [notesInput, setNotesInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [eventsModalPayment, setEventsModalPayment] = useState(null);
  const [page, setPage] = useState(1);

  const fetchQueue = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.get("/admin/payments/registration-reconciliation", {
        params: { filter: filterMode },
      });
      const data = res.data?.data || res.data || {};
      setPayments(data.payments || []);
      if (data.summary) setSummary(data.summary);
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Failed to load registration fee reconciliation queue.",
      );
    } finally {
      setLoading(false);
    }
  }, [filterMode]);

  useEffect(() => {
    fetchQueue();
  }, [fetchQueue]);

  useEffect(() => {
    setPage(1);
  }, [filterMode]);

  const totalPages = Math.ceil(payments.length / ITEMS_PER_PAGE);
  const paginatedPayments = payments.slice(
    (page - 1) * ITEMS_PER_PAGE,
    page * ITEMS_PER_PAGE,
  );

  useEffect(() => {
    if (page > 1 && page > totalPages) setPage(Math.max(1, totalPages));
  }, [page, totalPages]);

  const handleProbeGateway = async (payment) => {
    try {
      const res = await api.post(
        `/admin/payments/registration-reconciliation/${payment._id}/reconcile`,
        { action: "PROBE_GATEWAY" },
      );
      const data = res.data?.data || res.data || {};
      if (data.settled) {
        toast.success("Gateway confirmed payment. Application moved to Admin Approval Queue.");
      } else {
        toast.info("Gateway probed: no settled payment captured yet.");
      }
      fetchQueue();
    } catch (err) {
      toast.error(err.response?.data?.message || "Gateway probe failed");
    }
  };

  const handleConfirmManualAction = async (e) => {
    e.preventDefault();
    if (!activeAction?.payment) return;
    if (notesInput.trim().length < 5) {
      toast.error("Reconciliation notes (minimum 5 characters) are required.");
      return;
    }

    setSubmitting(true);
    try {
      await api.post(
        `/admin/payments/registration-reconciliation/${activeAction.payment._id}/reconcile`,
        {
          action: activeAction.action,
          transactionId: txIdInput.trim() || undefined,
          gateway: gatewayInput,
          notes: notesInput.trim(),
        },
      );
      toast.success(`Reconciliation action ${activeAction.action} recorded.`);
      setActiveAction(null);
      setTxIdInput("");
      setNotesInput("");
      fetchQueue();
    } catch (err) {
      toast.error(err.response?.data?.message || "Reconciliation failed");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadReceipt = async (payment) => {
    try {
      const response = await api.get(
        `/admin/payments/registration-receipt/${payment._id}`,
        { responseType: "blob" },
      );
      const blob = new Blob([response.data], { type: "application/pdf" });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `registration-receipt-${payment.receiptNumber || payment._id}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(await extractBlobErrorMessage(err, "Receipt download failed"));
    }
  };

  return (
    <div className="registration-reconciliation-page" style={{ padding: "1.25rem" }}>
      <Breadcrumb
        items={[
          { label: "Dashboard", path: getRoleDashboardPath(user?.role) },
          { label: "Registration Fee Reconciliation" },
        ]}
      />

      <PageHeader
        icon={FaBalanceScale}
        title="Registration Fee Reconciliation Queue"
        subtitle="Layer-3 Finance Recovery for stuck, failed, disputed, and charged-back registration fee payments. Reconciling moves paid applicants only to Admin Approval Queue."
        actions={
          <button
            type="button"
            onClick={fetchQueue}
            disabled={loading}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.4rem",
              padding: "0.55rem 0.9rem",
              borderRadius: "8px",
              border: "1px solid #cbd5e1",
              background: "#ffffff",
              cursor: "pointer",
            }}
          >
            <FaSyncAlt />
            <span>Refresh Queue</span>
          </button>
        }
      />

      {/* KPI Strip */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
          gap: "0.85rem",
          margin: "1rem 0",
        }}
      >
        {[
          { label: "Records Listed", value: summary.total, color: "#0f172a" },
          { label: "Escalated >1h", value: summary.requiresActionCount, color: "#b45309" },
          { label: "Processing", value: summary.processingCount, color: "#1d4ed8" },
          { label: "Disputed (Hold)", value: summary.disputedCount, color: "#c2410c" },
          { label: "Charged Back (Final)", value: summary.chargedBackCount, color: "#7f1d1d" },
        ].map((card) => (
          <div
            key={card.label}
            style={{
              background: "#ffffff",
              border: "1px solid #e2e8f0",
              borderRadius: "10px",
              padding: "0.85rem 1rem",
            }}
          >
            <div style={{ fontSize: "0.78rem", color: "#64748b" }}>{card.label}</div>
            <div style={{ fontSize: "1.4rem", fontWeight: 800, color: card.color }}>
              {card.value}
            </div>
          </div>
        ))}
      </div>

      {/* Filters */}

            <div
               style={{
                display: "inline-flex",
                gap: "0.35rem",
                flexWrap: "wrap",
                padding: "0.35rem",
                borderRadius: "12px",
                background: "#f1f5f9",
                border: "1px solid #d8dde4",
              }}
            >
            {[
              { key: "EXCEPTIONS", label: "Exceptions & Retries" },
              { key: "DISPUTES", label: "Disputes, Chargebacks & Refunds" },
              { key: "ALL", label: "All Registration Payments" },
            ].map((tab) => {
              const isActive = filterMode === tab.key;

              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFilterMode(tab.key)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "0.45rem",
                    padding: "0.45rem 0.9rem",
                    borderRadius: "8px",
                    border: "none",
                    background: isActive ? "#1a4b6d" : "transparent",
                    color: isActive ? "#ffffff" : "#475569",
                    fontWeight: 600,
                    fontSize: "0.84rem",
                    whiteSpace: "nowrap",
                    cursor: "pointer",
                    boxShadow: isActive
                      ? "0 1px 3px rgba(15, 23, 42, 0.14)"
                      : "none",
                    transition: "all 0.15s ease",
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>


      {error && (
        <div
          style={{
            padding: "0.85rem 1rem",
            borderRadius: "8px",
            background: "#fef2f2",
            border: "1px solid #fecaca",
            color: "#991b1b",
            marginBottom: "1rem",
          }}
        >
          <FaExclamationTriangle style={{ marginRight: "0.4rem" }} />
          {error}
        </div>
      )}

      {loading ? (
        <div style={{ padding: "2rem", textAlign: "center", color: "#64748b" }}>
          Loading reconciliation queue...
        </div>
      ) : payments.length === 0 ? (
        <div
          style={{
            padding: "2.5rem",
            textAlign: "center",
            background: "#ffffff",
            borderRadius: "12px",
            border: "1px solid #e2e8f0",
            color: "#64748b",
          }}
        >
          No registration payment exceptions matched this filter.
        </div>
      ) : (
        <div
          style={{
            background: "#ffffff",
            borderRadius: "12px",
            border: "1px solid #e2e8f0",
            overflowX: "auto",
          }}
        >
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.86rem", }}>
            <thead>
              <tr style={{ background: "#f8fafc", textAlign: "left", borderBottom: "1px solid #e2e8f0" }}>
                <th style={{ padding: "0.85rem 1rem", background: "#0e3746", color: "white" }}>Applicant</th>
                <th style={{ padding: "0.85rem 1rem", background: "#0e3746", color: "white" }}>Snapshot Fee & Gateway</th>
                <th style={{ padding: "0.85rem 1rem", background: "#0e3746", color: "white" }}>Payment Status</th>
                <th style={{ padding: "0.85rem 1rem", background: "#0e3746", color: "white" }}>Reconciliation Info</th>
                <th style={{ padding: "0.85rem 1rem", background: "#0e3746", color: "white" }}>Finance Actions</th>
              </tr>
            </thead>
            <tbody>
              {paginatedPayments.map((p) => {
                const badge = STATE_BADGE_MAP[p.status] || {
                  bg: "#f1f5f9",
                  color: "#334155",
                  label: p.status,
                };
                const isSettled = ["SUCCESSFUL", "PAID", "WAIVED"].includes(p.status);
                const isDisputed = p.status === "DISPUTED";
                const isChargedBack = p.status === "CHARGED_BACK";
                const isRefunded = ["REFUNDED", "PARTIALLY_REFUNDED"].includes(p.status);
                const canMarkPaidOrFailed = !isSettled && !isDisputed && !isChargedBack && !isRefunded;

                return (
                  <tr key={p._id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                    <td style={{ padding: "0.85rem 1rem" }}>
                      <strong>{p.student_id?.fullName || "N/A"}</strong>
                      <div style={{ fontSize: "0.78rem", color: "#64748b" }}>
                        {p.student_id?.email}
                      </div>
                      <div style={{ fontSize: "0.74rem", color: "#475569" }}>
                        App Status: {p.student_id?.status}
                      </div>
                    </td>
                    <td style={{ padding: "0.85rem 1rem" }}>
                      <div style={{ fontWeight: 700 }}>
                        {p.currency} {p.amount}
                      </div>
                      <div style={{ fontSize: "0.76rem", color: "#64748b" }}>
                        Gateway: {p.paymentGateway || "Not Started"}
                      </div>
                      {p.transactionId && (
                        <div style={{ fontSize: "0.74rem", color: "#475569" }}>
                          Tx: {p.transactionId}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: "0.85rem 1rem" }}>
                      <span
                        style={{
                          display: "inline-block",
                          padding: "0.25rem 0.6rem",
                          borderRadius: "999px",
                          fontSize: "0.74rem",
                          fontWeight: 700,
                          background: badge.bg,
                          color: badge.color,
                        }}
                      >
                        {badge.label}
                      </span>
                      {p.netAmount !== undefined && p.status !== "INITIATED" && (
                        <div style={{ fontSize: "0.74rem", color: "#64748b", marginTop: "0.25rem" }}>
                          Paid: {p.paidAmount || 0} • Net: {p.netAmount}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: "0.85rem 1rem", maxWidth: "240px" }}>
                      {p.reconciliationStatus && (
                        <div style={{ fontWeight: 700, color: "#0f172a", fontSize: "0.78rem" }}>
                          {p.reconciliationStatus}
                        </div>
                      )}
                      {p.reconciliationFlag && (
                        <div style={{ fontSize: "0.75rem", color: "#b45309" }}>
                          {p.reconciliationFlag}
                        </div>
                      )}
                      {p.reconciliationNotes && (
                        <div style={{ fontSize: "0.75rem", color: "#475569" }}>
                          Note: {p.reconciliationNotes}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: "0.85rem 1rem" }}>
                      <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                        {canMarkPaidOrFailed && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleProbeGateway(p)}
                              style={{
                                padding: "0.35rem 0.6rem",
                                borderRadius: "6px",
                                border: "1px solid #0284c7",
                                background: "#e0f2fe",
                                color: "#0369a1",
                                fontWeight: 600,
                                cursor: "pointer",
                              }}
                            >
                              <FaSyncAlt /> Probe
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveAction({ payment: p, action: "MARK_PAID" });
                                setGatewayInput(p.paymentGateway || "RAZORPAY");
                                setTxIdInput(p.transactionId || "");
                                setNotesInput("");
                              }}
                              style={{
                                padding: "0.35rem 0.6rem",
                                borderRadius: "6px",
                                border: "none",
                                background: "#059669",
                                color: "#ffffff",
                                fontWeight: 600,
                                cursor: "pointer",
                              }}
                            >
                              <FaCheckCircle /> Mark Paid
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveAction({ payment: p, action: "MARK_FAILED" });
                                setGatewayInput(p.paymentGateway || "RAZORPAY");
                                setNotesInput("");
                              }}
                              style={{
                                padding: "0.35rem 0.6rem",
                                borderRadius: "6px",
                                border: "none",
                                background: "#dc2626",
                                color: "#ffffff",
                                fontWeight: 600,
                                cursor: "pointer",
                              }}
                            >
                              <FaTimesCircle /> Mark Failed
                            </button>
                          </>
                        )}

                        {isDisputed && (
                          <button
                            type="button"
                            onClick={() => {
                              setActiveAction({ payment: p, action: "RESOLVE_DISPUTE_HOLD" });
                              setNotesInput("");
                            }}
                            style={{
                              padding: "0.35rem 0.65rem",
                              borderRadius: "6px",
                              border: "none",
                              background: "#d97706",
                              color: "#ffffff",
                              fontWeight: 600,
                              cursor: "pointer",
                            }}
                          >
                            <FaShieldAlt /> Resolve Dispute Hold
                          </button>
                        )}

                        {(isSettled || isRefunded) && (
                          <button
                            type="button"
                            onClick={() => handleDownloadReceipt(p)}
                            style={{
                              padding: "0.35rem 0.6rem",
                              borderRadius: "6px",
                              border: "1px solid #cbd5e1",
                              background: "#ffffff",
                              color: "#0f172a",
                              fontWeight: 600,
                              cursor: "pointer",
                            }}
                          >
                            <FaDownload /> Receipt
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setEventsModalPayment(p)}
                          style={{
                            padding: "0.35rem 0.6rem",
                            borderRadius: "6px",
                            border: "1px solid #cbd5e1",
                            background: "#f8fafc",
                            color: "#334155",
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          <FaHistory /> Events ({p.events?.length || 0})
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {!loading && payments.length > 0 && totalPages > 1 && (
        <div style={{ marginTop: "12px", marginBottom: "8px" }}>
          <Pagination page={page} totalPages={totalPages} setPage={setPage} />
        </div>
      )}

      {/* Manual Reconciliation Action Modal */}
      {activeAction && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.55)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1200,
            padding: "1rem",
          }}
          onClick={() => setActiveAction(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleConfirmManualAction}
            style={{
              maxWidth: "460px",
              width: "100%",
              background: "#ffffff",
              borderRadius: "12px",
              padding: "1.5rem",
              boxShadow: "0 16px 40px rgba(15, 23, 42, 0.25)",
            }}
          >
            <h4 style={{ marginTop: 0, color: "#0f172a" }}>
              {activeAction.action.replace(/_/g, " ")}
            </h4>
            <p style={{ fontSize: "0.85rem", color: "#475569" }}>
              Applicant: <strong>{activeAction.payment.student_id?.fullName}</strong> —{" "}
              {activeAction.payment.currency} {activeAction.payment.amount}
            </p>

            {activeAction.action === "MARK_PAID" && (
              <>
                <div style={{ marginBottom: "0.75rem" }}>
                  <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 600 }}>
                    Gateway
                  </label>
                  <select
                    value={gatewayInput}
                    onChange={(e) => setGatewayInput(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "0.5rem",
                      borderRadius: "8px",
                      border: "1px solid #cbd5e1",
                    }}
                  >
                    <option value="RAZORPAY">RAZORPAY</option>
                    <option value="STRIPE">STRIPE</option>
                  </select>
                </div>
                <div style={{ marginBottom: "0.75rem" }}>
                  <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 600 }}>
                    Gateway Transaction ID
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. pay_XYZ or pi_XYZ"
                    value={txIdInput}
                    onChange={(e) => setTxIdInput(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "0.5rem",
                      borderRadius: "8px",
                      border: "1px solid #cbd5e1",
                    }}
                  />
                </div>
              </>
            )}

            <div style={{ marginBottom: "1rem" }}>
              <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 600 }}>
                Audit / Reconciliation Notes *
              </label>
              <textarea
                rows={3}
                required
                placeholder="Explain evidence verified in Razorpay / Stripe dashboard (min 5 chars)..."
                value={notesInput}
                onChange={(e) => setNotesInput(e.target.value)}
                style={{
                  width: "100%",
                  padding: "0.55rem",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                }}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.6rem" }}>
              <button
                type="button"
                onClick={() => setActiveAction(null)}
                style={{
                  padding: "0.5rem 0.9rem",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  cursor: "pointer",
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                style={{
                  padding: "0.5rem 1rem",
                  borderRadius: "8px",
                  border: "none",
                  background: "#0284c7",
                  color: "#ffffff",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                {submitting ? "Saving..." : "Confirm Reconciliation"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Event History Modal */}
      {eventsModalPayment && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.55)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1200,
            padding: "1rem",
          }}
          onClick={() => setEventsModalPayment(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              maxWidth: "620px",
              width: "100%",
              maxHeight: "80vh",
              overflowY: "auto",
              background: "#ffffff",
              borderRadius: "12px",
              padding: "1.5rem",
            }}
          >
            <h4 style={{ marginTop: 0 }}>
              Immutable Transaction Event History —{" "}
              {eventsModalPayment.student_id?.fullName}
            </h4>
            {(eventsModalPayment.events || []).length === 0 ? (
              <p style={{ color: "#64748b" }}>No events logged yet.</p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
                {eventsModalPayment.events.map((ev, i) => (
                  <div
                    key={ev.eventId || i}
                    style={{
                      padding: "0.65rem 0.85rem",
                      borderRadius: "8px",
                      background: "#f8fafc",
                      border: "1px solid #e2e8f0",
                      fontSize: "0.82rem",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700 }}>
                      <span>
                        {ev.eventType} ({ev.source})
                      </span>
                      <span style={{ color: "#64748b", fontWeight: 500 }}>
                        {ev.occurredAt ? new Date(ev.occurredAt).toLocaleString() : ""}
                      </span>
                    </div>
                    <div>
                      Transition: {ev.previousStatus || "NONE"} → <strong>{ev.newStatus}</strong>
                      {ev.gateway ? ` via ${ev.gateway}` : ""}
                      {ev.gatewayRefId ? ` (${ev.gatewayRefId})` : ""}
                    </div>
                    {ev.notes && <div style={{ color: "#475569" }}>Notes: {ev.notes}</div>}
                  </div>
                ))}
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "1rem" }}>
              <button
                type="button"
                onClick={() => setEventsModalPayment(null)}
                style={{
                  padding: "0.45rem 0.9rem",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  cursor: "pointer",
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
