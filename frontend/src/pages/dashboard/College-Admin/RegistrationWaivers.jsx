import { useContext, useEffect, useState, useCallback } from "react";
import { AuthContext } from "../../../auth/AuthContext";
import api from "../../../api/axios";
import Breadcrumb from "../../../components/Breadcrumb";
import PageHeader from "../../../components/PageHeader";
import Pagination from "../../../components/Pagination";
import { getRoleDashboardPath } from "../../../utils/roleDashboard";
import { toast } from "react-toastify";
import {
  FaCheckCircle,
  FaTimesCircle,
  FaClock,
  FaShieldAlt,
  FaSearch,
  FaSyncAlt,
  FaExclamationCircle,
  FaPlus,
} from "react-icons/fa";

const WAIVER_REASON_OPTIONS = [
  { value: "SCHOLARSHIP", label: "Scholarship" },
  { value: "ECONOMIC_HARDSHIP", label: "Economic Hardship" },
  { value: "STAFF_QUOTA", label: "Staff Quota" },
  { value: "MERIT_EXEMPTION", label: "Merit Exemption" },
  { value: "INSTITUTIONAL_DISCRETION", label: "Institutional Discretion" },
  { value: "OTHER", label: "Other" },
];

const WAIVER_STATUS_BADGE = {
  PENDING_APPROVAL: { label: "Pending Checker", bg: "#fef3c7", color: "#92400e" },
  REQUESTED: { label: "Pending Checker", bg: "#fef3c7", color: "#92400e" },
  APPROVED: { label: "Approved", bg: "#d1fae5", color: "#065f46" },
  REJECTED: { label: "Rejected", bg: "#fee2e2", color: "#991b1b" },
};

const ITEMS_PER_PAGE = 10;

export default function RegistrationWaivers() {
  const { user } = useContext(AuthContext);
  const isCheckerRole = ["PRINCIPAL", "COLLEGE_ADMIN"].includes(user?.role);
  const isMakerRole = ["ACCOUNTANT", "ADMISSION_OFFICER", "COLLEGE_ADMIN"].includes(
    user?.role,
  );

  const [statusFilter, setStatusFilter] = useState("PENDING_APPROVAL");
  const [search, setSearch] = useState("");
  const [waivers, setWaivers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);

  // Checker review modal state
  const [reviewTarget, setReviewTarget] = useState(null);
  const [decision, setDecision] = useState("APPROVE");
  const [remarks, setRemarks] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Maker request modal state
  const [makerModalOpen, setMakerModalOpen] = useState(false);
  const [eligibleApplicants, setEligibleApplicants] = useState([]);
  const [eligibleLoading, setEligibleLoading] = useState(false);
  const [eligibleSearch, setEligibleSearch] = useState("");
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [makerCategory, setMakerCategory] = useState("ECONOMIC_HARDSHIP");
  const [makerDetails, setMakerDetails] = useState("");
  const [makerSubmitting, setMakerSubmitting] = useState(false);

  const fetchWaivers = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.get("/admin/payments/registration-waivers", {
        params: {
          status: statusFilter,
          ...(search.trim() ? { search: search.trim() } : {}),
        },
      });
      const list = res.data?.data?.waivers || res.data?.waivers || [];
      setWaivers(list);
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Failed to load registration fee waiver requests.",
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    fetchWaivers();
  }, [fetchWaivers]);

  useEffect(() => {
    setPage(1);
  }, [statusFilter, search]);

  const totalPages = Math.ceil(waivers.length / ITEMS_PER_PAGE);
  const paginatedWaivers = waivers.slice(
    (page - 1) * ITEMS_PER_PAGE,
    page * ITEMS_PER_PAGE,
  );

  useEffect(() => {
    if (page > 1 && page > totalPages) setPage(Math.max(1, totalPages));
  }, [page, totalPages]);

  const handleOpenReview = (row, chosenDecision) => {
    setReviewTarget(row);
    setDecision(chosenDecision);
    setRemarks("");
  };

  const handleSubmitReview = async (e) => {
    e.preventDefault();
    if (!reviewTarget?.student_id?._id) return;

    if (decision === "REJECT" && remarks.trim().length < 5) {
      toast.error("Please provide rejection remarks (minimum 5 characters).");
      return;
    }

    setSubmitting(true);
    try {
      await api.put(
        `/students/${reviewTarget.student_id._id}/registration-waiver/review`,
        {
          decision,
          reviewRemarks: remarks.trim() || undefined,
        },
      );
      toast.success(
        decision === "APPROVE"
          ? "Fee waiver approved. Student moved to Admin Approval Queue."
          : "Fee waiver request rejected.",
      );
      setReviewTarget(null);
      setRemarks("");
      fetchWaivers();
    } catch (err) {
      toast.error(
        err.response?.data?.message || "Unable to submit waiver decision.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const fetchEligibleApplicants = useCallback(async (query = "") => {
    setEligibleLoading(true);
    try {
      const res = await api.get("/admin/payments/registration-waiver-eligible", {
        params: { search: query.trim() || undefined },
      });
      const data = res.data?.data || res.data || {};
      const list = data.applicants || [];
      setEligibleApplicants(list);
      setSelectedStudentId((prev) =>
        list.some((a) => String(a.studentId) === String(prev))
          ? prev
          : list[0]?.studentId || "",
      );
    } catch (err) {
      toast.error(
        err.response?.data?.message || "Unable to load eligible applicants.",
      );
      setEligibleApplicants([]);
    } finally {
      setEligibleLoading(false);
    }
  }, []);

  const handleOpenMakerModal = () => {
    setMakerModalOpen(true);
    setEligibleSearch("");
    setMakerCategory("ECONOMIC_HARDSHIP");
    setMakerDetails("");
    fetchEligibleApplicants("");
  };

  const handleSubmitMakerRequest = async (e) => {
    e.preventDefault();
    if (!selectedStudentId) {
      toast.error("Please select an eligible applicant.");
      return;
    }
    if (makerDetails.trim().length < 10) {
      toast.error("Please enter waiver justification (at least 10 characters).");
      return;
    }
    setMakerSubmitting(true);
    try {
      await api.post(`/students/${selectedStudentId}/registration-waiver/request`, {
        reasonCategory: makerCategory,
        reasonDetails: makerDetails.trim(),
      });
      toast.success("Waiver request submitted for Principal / College Admin review.");
      setMakerModalOpen(false);
      fetchWaivers();
    } catch (err) {
      toast.error(
        err.response?.data?.message || "Failed to submit waiver request.",
      );
    } finally {
      setMakerSubmitting(false);
    }
  };

  return (
    <div className="registration-waivers-page" style={{ padding: "1.25rem" }}>
      <Breadcrumb
        items={[
          { label: "Dashboard", path: getRoleDashboardPath(user?.role) },
          { label: "Registration Fee Waivers" },
        ]}
      />

      <PageHeader
        icon={FaShieldAlt}
        title="Registration Fee Waivers (Maker-Checker)"
        subtitle="Audit-logged fee waiver queue. Only Principal or another College Admin can approve or reject submitted requests."
        actions={
          <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
            {isMakerRole && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleOpenMakerModal}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.4rem",
                  padding: "0.55rem 0.95rem",
                  borderRadius: "8px",
                  border: "none",
                  background: "#1a4b6d",
                  color: "#ffffff",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                <FaPlus />
                <span>Request Fee Waiver</span>
              </button>
            )}
            <button
              type="button"
              className="btn btn-outline-primary"
              onClick={fetchWaivers}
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
              <span>Refresh</span>
            </button>
          </div>
        }
      />

      {/* Filter Tabs + Search */}

<div
  style={{
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "1rem",
    flexWrap: "wrap",
    margin: "1rem 0",
    borderRadius: "12px",
    border: "1px solid #d8dde4",
  }}
>
  <div
    style={{
      display: "flex",
      alignItems: "center",
      gap: "0.25rem",
      padding: "0.3rem",
      background: "#f1f5f9",
      borderRadius: "10px",
      flexWrap: "wrap",
    }}
  >
    {["PENDING_APPROVAL", "APPROVED", "REJECTED", "ALL"].map((tab) => {
      const isActive = statusFilter === tab;

      return (
        <button
          key={tab}
          type="button"
          onClick={() => setStatusFilter(tab)}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "0.45rem",
            padding: "0.45rem 0.9rem",
            borderRadius: "8px",
            border: "none",
            background: isActive ? "#0E3742" : "transparent",
            color: isActive ? "#ffffff" : "#475569",
            fontWeight: 600,
            fontSize: "0.84rem",
            cursor: "pointer",
            boxShadow: isActive
              ? "0 1px 3px rgba(15, 23, 42, 0.14)"
              : "none",
            transition: "all 0.15s ease",
          }}
        >
          {tab === "PENDING_APPROVAL"
            ? "Pending Checker Review"
            : tab.charAt(0) + tab.slice(1).toLowerCase()}
        </button>
      );
    })}
  </div>


<div
  style={{
    position: "relative",
    width: "300px",
    maxWidth: "100%",
    minWidth: "240px",
  }}
>
  <FaSearch
    style={{
      position: "absolute",
      left: "14px",
      top: "50%",
      transform: "translateY(-50%)",
      color: "#64748b",
      fontSize: "15px",
      pointerEvents: "none",
    }}
  />

  <input
    type="text"
    placeholder="Search student name or email..."
    value={search}
    onChange={(e) => setSearch(e.target.value)}
    style={{
      width: "100%",
      boxSizing: "border-box",
      height: "42px",
      padding: "0 14px 0 40px",
      borderRadius: "10px",
      border: "1px solid #D5DEE7",
      background: "#FFFFFF",
      color: "#334155",
      fontSize: "13.5px",
      fontWeight: 500,
      outline: "none",
      boxShadow: "0 1px 2px rgba(15, 23, 42, 0.04)",
      transition: "border-color 0.2s ease, box-shadow 0.2s ease",
    }}
  />
</div>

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
          <FaExclamationCircle style={{ marginRight: "0.4rem" }} />
          {error}
        </div>
      )}

      {loading ? (
        <div style={{ padding: "2rem", textAlign: "center", color: "#64748b" }}>
          Loading waiver requests...
        </div>
   ) : waivers.length === 0 ? (
        (() => {
          const hasSearch = search.trim().length > 0;
          const emptyCopy = {
            PENDING_APPROVAL: {
              title: "You're all caught up",
              text: "No waiver requests are waiting for review. New requests submitted by staff will appear here.",
            },
            APPROVED: {
              title: "No approved waivers yet",
              text: "Waivers that a checker approves will be listed here with their audit details.",
            },
            REJECTED: {
              title: "No rejected waivers",
              text: "Rejected requests and the reason given will appear here.",
            },
            ALL: {
              title: "No waiver requests yet",
              text: "Once a waiver is submitted for a registration fee, it will show up here.",
            },
          }[statusFilter] || {
            title: "No fee waiver requests",
            text: "There is nothing to show in this view.",
          };
          const btnBase = {
            display: "inline-flex",
            alignItems: "center",
            gap: "0.4rem",
            height: "38px",
            padding: "0 1rem",
            borderRadius: "8px",
            fontSize: "0.85rem",
            fontWeight: 600,
            cursor: "pointer",
          };
          return (
            <div
              style={{
                padding: "2.75rem 1.5rem",
                textAlign: "center",
                background: "#ffffff",
                borderRadius: "12px",
                border: "1px solid #e2e8f0",
              }}
            >
              <div
                aria-hidden="true"
                style={{
                  width: "56px",
                  height: "56px",
                  margin: "0 auto 0.9rem",
                  borderRadius: "50%",
                  background: "#e8f0f6",
                  color: "#1a4b6d",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: "1.5rem",
                }}
              >
                {hasSearch ? <FaSearch /> : <FaCheckCircle />}
              </div>
              <h4 style={{ margin: "0 0 0.35rem", fontSize: "1rem", fontWeight: 700, color: "#0f172a" }}>
                {hasSearch ? "No matching requests" : emptyCopy.title}
              </h4>
              <p style={{ maxWidth: "380px", margin: "0 auto 1.1rem", fontSize: "0.85rem", lineHeight: 1.5, color: "#64748b" }}>
                {hasSearch
                  ? `Nothing matches "${search.trim()}" in this view. Try a different name or email.`
                  : emptyCopy.text}
              </p>
              <div style={{ display: "flex", justifyContent: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                {hasSearch && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    style={{ ...btnBase, border: "none", background: "#1a4b6d", color: "#ffffff" }}
                  >
                    Clear search
                  </button>
                )}
                <button
                  type="button"
                  onClick={fetchWaivers}
                  style={{ ...btnBase, border: "1px solid #cbd5e1", background: "#ffffff", color: "#1a4b6d" }}
                >
                  <FaSyncAlt /> Refresh
                </button>
                {!hasSearch && statusFilter === "PENDING_APPROVAL" && (
                  <button
                    type="button"
                    onClick={() => setStatusFilter("ALL")}
                    style={{ ...btnBase, border: "none", background: "#1a4b6d", color: "#ffffff" }}
                  >
                    View all requests
                  </button>
                )}
              </div>
            </div>
          );
        })()
      ) : (
        <div
          style={{
            background: "#ffffff",
            borderRadius: "12px",
            border: "1px solid #E2E8F0",
            overflowX: "auto",
            boxShadow: "0 2px 8px rgba(15, 23, 42, 0.04)",
          }}
        >
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
            <thead>
              <tr style={{ background: "#0E3746", textAlign: "left", borderBottom: "1px solid #E2E8F0" }}>
                <th style={{ padding: "0.75rem 1rem", color: "#fcfdfe", fontWeight: 600, fontSize: "13px" }}>Applicant</th>
                <th style={{ padding: "0.75rem 1rem", color: "#fcfdfe", fontWeight: 600, fontSize: "13px" }}>Course & Snapshot Fee</th>
                <th style={{ padding: "0.75rem 1rem", color: "#fcfdfe", fontWeight: 600, fontSize: "13px" }}>Maker Request</th>
                <th style={{ padding: "0.75rem 1rem", color: "#fcfdfe", fontWeight: 600, fontSize: "13px" }}>Status & Reviewer</th>
                <th style={{ padding: "0.75rem 1rem", color: "#fcfdfe", fontWeight: 600, fontSize: "13px" }}>Checker Actions</th>
              </tr>
            </thead>
            <tbody>
              {paginatedWaivers.map((w) => {
                const badge =
                  WAIVER_STATUS_BADGE[w.waiver?.status] ||
                  WAIVER_STATUS_BADGE.PENDING_APPROVAL;
                const requestedById =
                  w.waiver?.requestedBy?._id || w.waiver?.requestedBy;
                const isSelfMaker =
                  requestedById &&
                  user?.id &&
                  String(requestedById) === String(user.id);
                const canReview =
                  isCheckerRole &&
                  ["PENDING_APPROVAL", "REQUESTED"].includes(w.waiver?.status) &&
                  !isSelfMaker;

                return (
                  <tr key={w._id} style={{ borderBottom: "1px solid #E9EEF3", background: "#ffffff", transition: "background-color 0.12s ease" }} onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = "#F8FAFC"; }} onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = "#ffffff"; }}>
                    <td style={{ padding: "0.85rem 1rem" }}>
                      <div style={{ fontWeight: 600, color: "#0f172a", fontSize: "13px" }}>{w.student_id?.fullName || "N/A"}</div>
                      <div style={{ fontSize: "0.78rem", color: "#64748b", marginTop: "0.15rem" }}>
                        {w.student_id?.email}
                      </div>
                    </td>
                    <td style={{ padding: "0.85rem 1rem" }}>
                      <div style={{ color: "#1e293b", fontSize: "13px" }}>{w.student_id?.course_id?.name || "—"}</div>
                      <div style={{ fontSize: "13px", fontWeight: 600, color: "#0f172a", marginTop: "0.2rem" }}>
                        {w.currency || "INR"} {w.amount}
                      </div>
                    </td>
                    <td style={{ padding: "0.85rem 1rem", maxWidth: "300px" }}>
                      <div style={{ fontWeight: 600, color: "#1e293b", fontSize: "13px" }}>
                        {w.waiver?.reasonCategory}
                      </div>
                      <div style={{ fontSize: "0.8rem", color: "#475569", margin: "0.25rem 0" }}>
                        {w.waiver?.reasonDetails}
                      </div>
                      <div style={{ fontSize: "0.74rem", color: "#64748b" }}>
                        Requested by: {w.waiver?.requestedBy?.name || "Staff"} (
                        {w.waiver?.requestedByRole || "STAFF"})
                      </div>
                    </td>
                    <td style={{ padding: "0.85rem 1rem" }}>
                      <span
                        style={{
                          display: "inline-block",
                          padding: "0.25rem 0.65rem",
                          borderRadius: "999px",
                          fontSize: "0.72rem",
                          fontWeight: 700,
                          background: badge.bg,
                          color: badge.color,
                          letterSpacing: "0.01em",
                        }}
                      >
                        {badge.label}
                      </span>
                      {w.waiver?.reviewedBy && (
                        <div style={{ fontSize: "0.75rem", color: "#475569", marginTop: "0.35rem", lineHeight: 1.5 }}>
                          <div>By: {w.waiver.reviewedBy.name} ({w.waiver.reviewedByRole})</div>
                          {w.waiver.reviewRemarks && (
                            <div style={{ marginTop: "0.2rem" }}>Notes: {w.waiver.reviewRemarks}</div>
                          )}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: "0.85rem 1rem" }}>
                      {canReview ? (
                        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                          <button
                            type="button"
                            onClick={() => handleOpenReview(w, "APPROVE")}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "0.35rem",
                              padding: "0.75rem 0.85rem",
                              borderRadius: "8px",
                              border: "none",
                              background: "#059669",
                              color: "#ffffff",
                              fontWeight: 600,
                              fontSize: "0.82rem",
                              cursor: "pointer",
                              lineHeight: 1,
                              transition: "background-color 0.15s ease, box-shadow 0.15s ease",
                            }}
                            onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = "#047857"; }}
                            onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = "#059669"; }}
                          >
                            <FaCheckCircle style={{ fontSize: "14px" }} /> Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenReview(w, "REJECT")}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "0.35rem",
                              padding: "0.75rem 0.85rem",
                              borderRadius: "8px",
                              border: "none",
                              background: "#dc2626",
                              color: "#ffffff",
                              fontWeight: 600,
                              fontSize: "0.82rem",
                              cursor: "pointer",
                              lineHeight: 1,
                              transition: "background-color 0.15s ease, box-shadow 0.15s ease",
                            }}
                            onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = "#b91c1c"; }}
                            onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = "#dc2626"; }}
                          >
                            <FaTimesCircle style={{ fontSize: "14px" }} /> Reject
                          </button>
                        </div>
                      ) : ["PENDING_APPROVAL", "REQUESTED"].includes(w.waiver?.status) && isSelfMaker ? (
                        <span style={{ fontSize: "0.78rem", color: "#b45309", fontWeight: 600, display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
                          <FaClock style={{ fontSize: "12px" }} />
                          Awaiting another Checker (Maker-Checker)
                        </span>
                      ) : (
                        <span style={{ fontSize: "0.78rem", color: "#64748b" }}>
                          {isCheckerRole ? "Completed" : "Checker Review Only"}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {!loading && waivers.length > 0 && totalPages > 1 && (
        <div style={{ marginTop: "12px", marginBottom: "8px" }}>
          <Pagination page={page} totalPages={totalPages} setPage={setPage} />
        </div>
      )}

      {reviewTarget && (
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
          onClick={() => setReviewTarget(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSubmitReview}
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
              {decision === "APPROVE"
                ? "Approve Registration Fee Waiver"
                : "Reject Registration Fee Waiver"}
            </h4>
            <p style={{ fontSize: "0.875rem", color: "#475569" }}>
              Applicant: <strong>{reviewTarget.student_id?.fullName}</strong> (
              {reviewTarget.currency} {reviewTarget.amount})
            </p>
            <div style={{ marginBottom: "1rem" }}>
              <label style={{ display: "block", fontSize: "0.84rem", fontWeight: 600, marginBottom: "0.35rem" }}>
                Review Remarks {decision === "REJECT" ? "*" : "(Optional)"}
              </label>
              <textarea
                rows={3}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                required={decision === "REJECT"}
                placeholder={
                  decision === "APPROVE"
                    ? "Enter approval note..."
                    : "Reason for rejecting waiver request (min 5 chars)..."
                }
                style={{
                  width: "100%",
                  padding: "0.6rem",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                }}
              />
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.6rem" }}>
              <button
                type="button"
                onClick={() => setReviewTarget(null)}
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
                  background: decision === "APPROVE" ? "#059669" : "#dc2626",
                  color: "#ffffff",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                {submitting
                  ? "Submitting..."
                  : decision === "APPROVE"
                    ? "Confirm Approval"
                    : "Confirm Rejection"}
              </button>
            </div>
          </form>
        </div>
      )}

      {makerModalOpen && (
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
          onClick={() => setMakerModalOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSubmitMakerRequest}
            style={{
              maxWidth: "520px",
              width: "100%",
              background: "#ffffff",
              borderRadius: "12px",
              padding: "1.5rem",
              boxShadow: "0 16px 40px rgba(15, 23, 42, 0.25)",
            }}
          >
            <h4 style={{ marginTop: 0, color: "#0f172a" }}>
              Request Registration Fee Waiver (Maker)
            </h4>
            <p style={{ fontSize: "0.84rem", color: "#475569", marginBottom: "1rem" }}>
              Select an unpaid applicant to submit a fee waiver request for Checker approval.
            </p>

            <div style={{ marginBottom: "0.85rem" }}>
              <label style={{ display: "block", fontSize: "0.84rem", fontWeight: 600, marginBottom: "0.35rem" }}>
                Search Eligible Applicant
              </label>
              <div style={{ display: "flex", gap: "0.5rem" }}>
                <input
                  type="text"
                  value={eligibleSearch}
                  onChange={(e) => setEligibleSearch(e.target.value)}
                  placeholder="Filter by name or email..."
                  style={{
                    flex: 1,
                    padding: "0.5rem 0.65rem",
                    borderRadius: "8px",
                    border: "1px solid #cbd5e1",
                  }}
                />
                <button
                  type="button"
                  onClick={() => fetchEligibleApplicants(eligibleSearch)}
                  disabled={eligibleLoading}
                  style={{
                    padding: "0.5rem 0.85rem",
                    borderRadius: "8px",
                    border: "1px solid #cbd5e1",
                    background: "#f8fafc",
                    cursor: "pointer",
                  }}
                >
                  {eligibleLoading ? "..." : "Find"}
                </button>
              </div>
            </div>

            <div style={{ marginBottom: "0.85rem" }}>
              <label style={{ display: "block", fontSize: "0.84rem", fontWeight: 600, marginBottom: "0.35rem" }}>
                Applicant *
              </label>
              <select
                value={selectedStudentId}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                required
                disabled={eligibleLoading || eligibleApplicants.length === 0}
                style={{
                  width: "100%",
                  padding: "0.55rem",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                }}
              >
                {eligibleApplicants.length === 0 ? (
                  <option value="">
                    {eligibleLoading
                      ? "Loading eligible applicants..."
                      : "No waiver-eligible pending applicants found"}
                  </option>
                ) : (
                  eligibleApplicants.map((app) => (
                    <option key={app.studentId} value={app.studentId}>
                      {app.fullName} ({app.email}) — {app.currency} {app.amount} [{app.courseName}]
                    </option>
                  ))
                )}
              </select>
            </div>

            <div style={{ marginBottom: "0.85rem" }}>
              <label style={{ display: "block", fontSize: "0.84rem", fontWeight: 600, marginBottom: "0.35rem" }}>
                Reason Category *
              </label>
              <select
                value={makerCategory}
                onChange={(e) => setMakerCategory(e.target.value)}
                required
                style={{
                  width: "100%",
                  padding: "0.55rem",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                }}
              >
                {WAIVER_REASON_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div style={{ marginBottom: "1rem" }}>
              <label style={{ display: "block", fontSize: "0.84rem", fontWeight: 600, marginBottom: "0.35rem" }}>
                Justification Details * (min 10 characters)
              </label>
              <textarea
                rows={3}
                value={makerDetails}
                onChange={(e) => setMakerDetails(e.target.value)}
                required
                minLength={10}
                placeholder="Enter justification for fee waiver..."
                style={{
                  width: "100%",
                  padding: "0.6rem",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                }}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.6rem" }}>
              <button
                type="button"
                onClick={() => setMakerModalOpen(false)}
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
                disabled={makerSubmitting || !selectedStudentId}
                style={{
                  padding: "0.5rem 1rem",
                  borderRadius: "8px",
                  border: "none",
                  background: "#1a4b6d",
                  color: "#ffffff",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                {makerSubmitting ? "Submitting..." : "Submit Waiver Request"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
