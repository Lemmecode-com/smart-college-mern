import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { AuthContext } from "../../../auth/AuthContext";
import api from "../../../api/axios";
import Loading from "../../../components/Loading";
import Pagination from "../../../components/Pagination";
import Breadcrumb from "../../../components/Breadcrumb";
import PageHeader from "../../../components/PageHeader";
import StandardListView from "../../../components/StandardListView/StandardListView";
import ConfirmModal from "../../../components/ConfirmModal";
import { toast } from "react-toastify";
import useRole from "../../../hooks/useRole";
import ApiError from "../../../components/ApiError";
import { logger } from "../../../utils/logger";
import { extractDivisionMetadata } from "../../../utils/divisionParser";
import { isRegistrationFeeBlocked } from "../../../utils/registrationFeeStatus";

import {
  FaSearch,
  FaClock,
  FaGraduationCap,
  FaBuilding,
  FaBookOpen,
  FaCalendarAlt,
  FaExclamationTriangle,
  FaSyncAlt,
  FaCheck,
  FaCheckCircle,
  FaTimes,
  FaEye,
  FaCheckDouble,
  FaSpinner,
  FaTimesCircle,
  FaClipboardCheck,
  FaUserCheck,
  FaUser,
  FaInfoCircle,
  FaCopy,
  FaEdit,
  FaMoneyBillWave,
} from "react-icons/fa";

const PAGE_SIZE = 10;
const BULK_APPROVE_BATCH_SIZE = 200;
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
const NON_WAIVABLE_PAYMENT_STATUSES = new Set([
  "SUCCESSFUL",
  "PAID",
  "WAIVED",
  "PROCESSING",
  "DISPUTED",
  "CHARGED_BACK",
  "REFUNDED",
  "PARTIALLY_REFUNDED",
]);

const matchesStudentSearch = (student, query = "") => {
  const normalized = String(query || "").trim().toLowerCase();
  if (!normalized) return true;
  return `${student?.fullName || ""} ${student?.email || ""} ${student?.department_id?.name || ""} ${student?.course_id?.name || ""} ${student?.admissionYear || ""}`
    .toLowerCase()
    .includes(normalized);
};

export default function PendingApprovals({ admissionOfficerMode = false }) {
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();
  const { canEdit } = useRole();
  const canApprove = canEdit('students');
  const isAuthorized = Boolean(
    user &&
      (admissionOfficerMode ||
        user.role === "COLLEGE_ADMIN" ||
        user.role === "PRINCIPAL"),
  );

  const [students, setStudents] = useState([]);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [serverPagination, setServerPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tableLoading, setTableLoading] = useState(false);
  const [error, setError] = useState(null);
  const [processingId, setProcessingId] = useState(null);
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [selectedStudentId, setSelectedStudentId] = useState(null);
  const [selectedStudentMap, setSelectedStudentMap] = useState(() => new Map());
  const [bulkApproving, setBulkApproving] = useState(false);
  const [bulkVerifyingDocs, setBulkVerifyingDocs] = useState(false);
  const [showApproveModal, setShowApproveModal] = useState(false);
  const [showBulkApproveModal, setShowBulkApproveModal] = useState(false);
  const [showBulkVerifyDocsModal, setShowBulkVerifyDocsModal] = useState(false);
  const [pendingApproveId, setPendingApproveId] = useState(null);
  const [parentAccountDetails, setParentAccountDetails] = useState(null);
  const [showParentDetailsModal, setShowParentDetailsModal] = useState(false);
  const [showDivisionModal, setShowDivisionModal] = useState(false);
  const [validDivisions, setValidDivisions] = useState([]);
  const [validDivisionMeta, setValidDivisionMeta] = useState(null);
  const [selectedDivision, setSelectedDivision] = useState("");
  const [assigningDivision, setAssigningDivision] = useState(false);
  const [loadingDivisions, setLoadingDivisions] = useState(false);
  const [assigningStudentId, setAssigningStudentId] = useState(null);
  const [approveOnlyReady, setApproveOnlyReady] = useState(false);
  const [activeQueueTab, setActiveQueueTab] = useState("READY");
  const [queueCounts, setQueueCounts] = useState({
    READY: 0,
    AWAITING_PAYMENT: 0,
    WAIVER_PENDING: 0,
    DISPUTE_HOLD: 0,
  });
  const [showWaiverModal, setShowWaiverModal] = useState(false);
  const [waiverTargetStudent, setWaiverTargetStudent] = useState(null);
  const [waiverCategory, setWaiverCategory] = useState("ECONOMIC_HARDSHIP");
  const [waiverDetails, setWaiverDetails] = useState("");
  const [submittingWaiver, setSubmittingWaiver] = useState(false);
  const [collegeAllowManualFeeWaiver, setCollegeAllowManualFeeWaiver] = useState(false);
  const [stats, setStats] = useState({
    total: 0,
    byDepartment: {},
    byCourse: {},
    byYear: {},
  });
  const tableSectionRef = useRef(null);
  const hasLoadedOnceRef = useRef(false);
  const latestFetchIdRef = useRef(0);
  const latestSummaryIdRef = useRef(0);

  const selectedStudents = useMemo(() => {
    return new Set(selectedStudentMap.keys());
  }, [selectedStudentMap]);

  const selectedStudentList = useMemo(() => {
    return Array.from(selectedStudentMap.values());
  }, [selectedStudentMap]);

  const readyForApprovalCount = useMemo(() => {
    return selectedStudentList.filter(
      (s) =>
        s.documentSummary?.status === "ALL_VERIFIED" &&
        !isRegistrationFeeBlocked(s),
    ).length;
  }, [selectedStudentList]);

  const notReadyForApprovalCount = useMemo(() => {
    return selectedStudentList.length - readyForApprovalCount;
  }, [selectedStudentList, readyForApprovalCount]);

  const missingDocsCount = useMemo(() => {
    return selectedStudentList.filter(
      (s) => s.documentSummary?.status === "MISSING",
    ).length;
  }, [selectedStudentList]);

  const canRequestWaiverForStudent = (student) => {
    if (!canApprove || !student) return false;
    if (!student.registrationPayment) return false;
    if (student.disputeHold) return false;
    if (!["PENDING", "PENDING_PAYMENT"].includes(student.status)) return false;
    if (
      !["PENDING", "PENDING_PAYMENT", "WAIVER_REJECTED"].includes(
        student.registrationFeeStatus,
      )
    ) {
      return false;
    }
    if (NON_WAIVABLE_PAYMENT_STATUSES.has(student.registrationPayment?.status)) {
      return false;
    }
    if (
      ["PENDING_APPROVAL", "REQUESTED", "APPROVED"].includes(
        student.registrationPayment?.waiver?.status,
      )
    ) {
      return false;
    }
    return (
      student.registrationPayment?.feeConfigSnapshot?.allowManualFeeWaiver === true ||
      collegeAllowManualFeeWaiver
    );
  };

  /* ================= FETCH PENDING STUDENTS ================= */
  const fetchQueueSummary = useCallback(async () => {
    const summaryId = ++latestSummaryIdRef.current;
    try {
      const res = await Promise.resolve(
        api.get("/students/registered-summary"),
      ).catch(() => null);
      if (summaryId !== latestSummaryIdRef.current) return;

      const payload = res?.data?.data || res?.data;
      if (payload && typeof payload === "object" && !Array.isArray(payload) && payload.counts) {
        setQueueCounts({
          READY: payload.counts.READY ?? 0,
          AWAITING_PAYMENT: payload.counts.AWAITING_PAYMENT ?? 0,
          WAIVER_PENDING: payload.counts.WAIVER_PENDING ?? 0,
          DISPUTE_HOLD: payload.counts.DISPUTE_HOLD ?? 0,
        });
        if (payload.stats) {
          setStats({
            total: payload.stats.total ?? 0,
            byDepartment: payload.stats.byDepartment || {},
            byCourse: payload.stats.byCourse || {},
            byYear: payload.stats.byYear || {},
          });
        }
      }
    } catch {
      // Keep counts non-blocking if summary endpoint fails
    }
  }, []);

  const fetchPendingStudents = useCallback(async (
    tabOverride = activeQueueTab,
    pageOverride = page,
    searchOverride = debouncedSearch,
  ) => {
    const resolvedTab = typeof tabOverride === "string" ? tabOverride : activeQueueTab;
    const resolvedPage =
      typeof pageOverride === "number" && Number.isFinite(pageOverride) && pageOverride >= 1
        ? pageOverride
        : page;
    const resolvedSearch =
      typeof searchOverride === "string" ? searchOverride : debouncedSearch;
    const trimmedSearch = resolvedSearch.trim();
    const fetchId = ++latestFetchIdRef.current;

    try {
      if (!hasLoadedOnceRef.current) {
        setLoading(true);
      } else {
        setTableLoading(true);
      }
      setError("");

      const params = {
        queue: resolvedTab,
        page: resolvedPage,
        limit: PAGE_SIZE,
      };
      if (trimmedSearch) {
        params.search = trimmedSearch;
      }

      const res = await api.get("/students/registered", { params });
      if (fetchId !== latestFetchIdRef.current) return;

      let data;
      if (Array.isArray(res.data)) {
        data = res.data;
      } else if (Array.isArray(res.data?.data)) {
        data = res.data.data;
      } else {
        data = [];
      }

      const pagination = res.data?.pagination || null;
      const list =
        resolvedTab === "READY"
          ? data.filter((s) => s.status === "PENDING" && !isRegistrationFeeBlocked(s))
          : data;
      setStudents(list);
      setServerPagination(pagination);

      if (pagination) {
        const nextTotal = pagination.total ?? list.length;
        const nextPages = pagination.pages ?? Math.ceil(nextTotal / PAGE_SIZE);
        if (!trimmedSearch) {
          setQueueCounts((prev) => ({ ...prev, [resolvedTab]: nextTotal }));
        }
        const clampedMaxPage = Math.max(1, nextPages);
        if (resolvedPage > clampedMaxPage) {
          setPage(clampedMaxPage);
        }
      } else if (!trimmedSearch) {
        setQueueCounts((prev) => ({ ...prev, [resolvedTab]: list.length }));
        const visibleIds = new Set(list.map((s) => s._id));
        setSelectedStudentMap((prev) => {
          if (prev.size === 0) return prev;
          let changed = false;
          const next = new Map();
          prev.forEach((student, id) => {
            if (visibleIds.has(id)) {
              next.set(id, student);
            } else {
              changed = true;
            }
          });
          return changed ? next : prev;
        });
      }
    } catch (err) {
      if (fetchId !== latestFetchIdRef.current) return;
      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      const backendMessage = err.response?.data?.message;
      const errorMessage = backendMessage || "Failed to load pending students.";

      logger.error("Error fetching pending students:", statusCode, errorCode);

      setError({
        message: errorMessage,
        statusCode,
        errorCode,
      });

      const isAuthError =
        statusCode === 401 ||
        (errorCode && AUTH_ERROR_CODES.has(errorCode));

      if (!isAuthError) {
        toast.error(errorMessage);
      }
    } finally {
      if (fetchId === latestFetchIdRef.current) {
        hasLoadedOnceRef.current = true;
        setLoading(false);
        setTableLoading(false);
      }
    }
  }, [activeQueueTab, page, debouncedSearch]);

  /* ================= SELECTION HANDLERS ================= */
  const toggleStudent = (id) => {
    if (!canApprove || activeQueueTab !== "READY") return;
    const target = students.find((s) => s._id === id) || selectedStudentMap.get(id);
    if (target && isRegistrationFeeBlocked(target)) return;
    setSelectedStudentMap((prev) => {
      const next = new Map(prev);
      if (next.has(id)) {
        next.delete(id);
      } else if (target) {
        next.set(id, target);
      }
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (!canApprove || activeQueueTab !== "READY") return;
    const selectable = paginatedStudents.filter((s) => !isRegistrationFeeBlocked(s));
    if (selectable.length === 0) return;

    const allOnPageSelected = selectable.every((s) => selectedStudents.has(s._id));
    setSelectedStudentMap((prev) => {
      const next = new Map(prev);
      if (allOnPageSelected) {
        selectable.forEach((s) => next.delete(s._id));
      } else {
        selectable.forEach((s) => next.set(s._id, s));
      }
      return next;
    });
  };

  const handleBulkApprove = async () => {
    if (!canApprove) return;
    if (selectedStudents.size === 0) {
      toast.warning("No students selected");
      return;
    }

    if (notReadyForApprovalCount > 0) {
      setApproveOnlyReady(true);
    } else {
      setApproveOnlyReady(false);
    }

    setShowBulkApproveModal(true);
  };

  const executeBulkApprove = async () => {
    if (!canApprove) return;
    setBulkApproving(true);
    try {
      let targetIds = selectedStudentList
        .filter((s) => !isRegistrationFeeBlocked(s))
        .map((s) => s._id);

      if (approveOnlyReady && notReadyForApprovalCount > 0) {
        targetIds = selectedStudentList
          .filter(
            (s) =>
              s.documentSummary?.status === "ALL_VERIFIED" &&
              !isRegistrationFeeBlocked(s),
          )
          .map((s) => s._id);
      }

      if (readyForApprovalCount === 0 || targetIds.length === 0) {
        toast.warning(
          "Selected students cannot be approved (verify documents and ensure registration fee is paid or waived).",
        );
        setBulkApproving(false);
        setShowBulkApproveModal(false);
        return;
      }

      const chunks = [];
      for (let i = 0; i < targetIds.length; i += BULK_APPROVE_BATCH_SIZE) {
        chunks.push(targetIds.slice(i, i + BULK_APPROVE_BATCH_SIZE));
      }

      const approvedList = [];
      const failedList = [];
      for (let idx = 0; idx < chunks.length; idx++) {
        try {
          const { data } = await api.post("/students/bulk-approve", {
            studentIds: chunks[idx],
          });
          if (Array.isArray(data?.approved)) {
            approvedList.push(...data.approved);
          }
          if (Array.isArray(data?.failed)) {
            failedList.push(...data.failed);
          }
        } catch (chunkErr) {
          const chunkReason =
            chunkErr.response?.data?.message ||
            `Batch ${idx + 1} of ${chunks.length} failed`;
          chunks[idx].forEach((id) => {
            const matched = selectedStudentMap.get(id);
            failedList.push({
              studentId: id,
              ...(matched?.fullName ? { fullName: matched.fullName } : {}),
              reason: chunkReason,
            });
          });
        }
      }

      if (approvedList.length > 0) {
        toast.success(
          `${approvedList.length} student${approvedList.length === 1 ? "" : "s"} approved`,
        );
      }

      // Show parent account creation info for bulk approvals
      const studentsWithParents = approvedList.filter(
        (student) => student.parentAccounts?.created > 0,
      );
      if (studentsWithParents.length > 0) {
        // Collect all parent accounts from bulk approval
        const allParentAccounts = [];
        studentsWithParents.forEach((student) => {
          student.parentAccounts.parents.forEach((parent) => {
            allParentAccounts.push({
              ...parent,
              studentName: student.fullName,
            });
          });
        });

        // Show modal with all parent account details
        setParentAccountDetails({
          created: allParentAccounts.length,
          parents: allParentAccounts,
          isBulk: true,
        });
        setShowParentDetailsModal(true);

        // Also show summary toast
        toast.success(
          `👨‍👩‍👧 ${allParentAccounts.length} parent account(s) created for ${studentsWithParents.length} student(s)!`,
          {
            position: "top-center",
            autoClose: 5000,
          }
        );
      }

      if (failedList.length > 0) {
        toast.warning(
          `${failedList.length} failed: ` +
            failedList
              .map((f) => `${f.fullName || f.studentId} — ${f.reason}`)
              .join("; "),
          { autoClose: 12000 },
        );
      }
      setSelectedStudentMap(new Map());
      await Promise.all([
        fetchPendingStudents(activeQueueTab, page, debouncedSearch),
        fetchQueueSummary(),
      ]);
    } catch (err) {
      toast.error(err.response?.data?.message || "Bulk approve failed");
    } finally {
      setBulkApproving(false);
      setShowBulkApproveModal(false);
    }
  };

  /* ================= BULK VERIFY DOCUMENTS HANDLER ================= */
  const handleBulkVerifyDocs = () => {
    if (!canApprove) return;
    if (selectedStudents.size === 0) {
      toast.warning("No students selected");
      return;
    }
    setShowBulkVerifyDocsModal(true);
  };

  const executeBulkVerifyDocs = async () => {
    if (!canApprove) return;
    setBulkVerifyingDocs(true);
    try {
      const { data } = await api.post("/students/bulk-verify-documents", {
        studentIds: [...selectedStudents],
      });

      const processed = data?.data?.totalStudentsProcessed || selectedStudents.size;
      const docCount = data?.data?.totalDocumentsVerified ?? 0;
      toast.success(
        data?.message || `Successfully verified ${docCount} document(s) for ${processed} student(s)!`,
        { autoClose: 5000 }
      );
      await fetchPendingStudents(activeQueueTab, page, debouncedSearch);
    } catch (err) {
      toast.error(err.response?.data?.message || "Bulk document verification failed");
    } finally {
      setBulkVerifyingDocs(false);
      setShowBulkVerifyDocsModal(false);
    }
  };

  useEffect(() => {
    if (!isAuthorized) return;
    fetchQueueSummary();
    Promise.resolve(api.get("/college/registration-fee-settings"))
      .then((res) => {
        const cfg = res?.data?.data || res?.data || {};
        setCollegeAllowManualFeeWaiver(Boolean(cfg.allowManualFeeWaiver));
      })
      .catch(() => {});
  }, [isAuthorized, fetchQueueSummary]);

  useEffect(() => {
    if (!search.trim()) {
      setDebouncedSearch("");
      return undefined;
    }
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!isAuthorized) return;
    fetchPendingStudents(activeQueueTab, page, debouncedSearch);
  }, [isAuthorized, activeQueueTab, page, debouncedSearch, fetchPendingStudents]);

  useLayoutEffect(() => {
    if (loading || tableLoading) return;

    const tableContainer = tableSectionRef.current?.querySelector(
      ".standard-table-container",
    );
    if (tableContainer) tableContainer.scrollLeft = 0;
  }, [loading, tableLoading, students]);

  /* ================= WAIVER REQUEST HANDLER ================= */
  const handleOpenWaiverModal = (student) => {
    if (!canRequestWaiverForStudent(student)) return;
    setWaiverTargetStudent(student);
    setWaiverCategory("ECONOMIC_HARDSHIP");
    setWaiverDetails("");
    setShowWaiverModal(true);
  };

  const executeWaiverRequest = async (e) => {
    e.preventDefault();
    if (submittingWaiver || !waiverTargetStudent?._id) return;
    if (!canRequestWaiverForStudent(waiverTargetStudent)) {
      setShowWaiverModal(false);
      setWaiverTargetStudent(null);
      return;
    }
    if (waiverDetails.trim().length < 10) {
      toast.error("Provide detailed justification (at least 10 characters).");
      return;
    }

    setSubmittingWaiver(true);
    try {
      const targetId = waiverTargetStudent._id;
      await api.post(
        `/students/${targetId}/registration-waiver/request`,
        {
          reasonCategory: waiverCategory,
          reasonDetails: waiverDetails.trim(),
        },
      );
      toast.success(
        "Waiver request submitted for Principal / College Admin approval.",
      );
      setSelectedStudentMap((prev) => {
        if (!prev.has(targetId)) return prev;
        const next = new Map(prev);
        next.delete(targetId);
        return next;
      });
      setShowWaiverModal(false);
      setWaiverTargetStudent(null);
      await Promise.all([
        fetchPendingStudents(activeQueueTab, page, debouncedSearch),
        fetchQueueSummary(),
      ]);
    } catch (err) {
      toast.error(
        err.response?.data?.message || "Failed to submit waiver request",
      );
    } finally {
      setSubmittingWaiver(false);
    }
  };

  /* ================= APPROVE HANDLER ================= */
  const handleApprove = (studentId) => {
    if (!canApprove) return;
    const target = students.find((s) => s._id === studentId);
    if (target && isRegistrationFeeBlocked(target)) {
      toast.error(
        target.disputeHold
          ? "Approval blocked: registration fee payment is under dispute or charged back."
          : "Approval blocked: student must pay or receive an approved waiver for the registration fee first.",
      );
      return;
    }
    setPendingApproveId(studentId);
    setShowApproveModal(true);
  };

  const executeApprove = async () => {
    if (!canApprove || !pendingApproveId) return;

    const approvedId = pendingApproveId;
    setProcessingId(approvedId);
    try {
      const response = await api.put(`/students/${approvedId}/approve`);

      // Show success message
      const approvalMsg =
        response.data.emailDelivered === false
          ? "Admission offer made. Email delivery failed - share credentials manually."
          : response.data.message || "Student approved successfully!";
      toast.success(approvalMsg, {
        position: "top-right",
        autoClose: response.data.emailDelivered ? 3000 : 5000,
      });

      if (response.data.temporaryPassword) {
        toast.info(
          `Temporary password: ${response.data.temporaryPassword} (share with student)`,
          { position: "top-right", autoClose: 8000 },
        );
      }

      // Show parent account creation info if any parents were created
      if (response.data.parentAccounts && response.data.parentAccounts.created > 0) {
        // Show modal with parent account details
        setParentAccountDetails(response.data.parentAccounts);
        setShowParentDetailsModal(true);

        // Also show toast notification
        toast.success(
          `👨‍👩‍👧 ${response.data.parentAccounts.created} parent account(s) created successfully!`,
          {
            position: "top-center",
            autoClose: 5000,
          }
        );
      }

      setSelectedStudentMap((prev) => {
        if (!prev.has(approvedId)) return prev;
        const next = new Map(prev);
        next.delete(approvedId);
        return next;
      });
      await Promise.all([
        fetchPendingStudents(activeQueueTab, page, debouncedSearch),
        fetchQueueSummary(),
      ]);
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to approve student", {
        position: "top-right",
        autoClose: 5000,
      });
    } finally {
      setShowApproveModal(false);
      setProcessingId(null);
      setPendingApproveId(null);
    }
  };

  /* ================= REJECT HANDLER ================= */
  const handleRejectClick = (studentId) => {
    setSelectedStudentId(studentId);
    setRejectReason("");
    setShowRejectModal(true);
  };

  const handleRejectSubmit = async () => {
    if (!rejectReason.trim()) {
      toast.warning("Please provide a rejection reason");
      return;
    }

    const rejectedId = selectedStudentId;
    setProcessingId(rejectedId);
    try {
      await api.put(`/students/${rejectedId}/reject`, {
        reason: rejectReason,
        allowReapply: true,
      });
      toast.success("Student rejected. Notification email sent to student.", {
        position: "top-right",
        autoClose: 3000,
      });
      setSelectedStudentMap((prev) => {
        if (!prev.has(rejectedId)) return prev;
        const next = new Map(prev);
        next.delete(rejectedId);
        return next;
      });
      setShowRejectModal(false);
      await Promise.all([
        fetchPendingStudents(activeQueueTab, page, debouncedSearch),
        fetchQueueSummary(),
      ]);
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to reject student", {
        position: "top-right",
        autoClose: 5000,
      });
    } finally {
      setProcessingId(null);
      setSelectedStudentId(null);
    }
  };

  /* ================= DIVISION ASSIGNMENT HANDLERS ================= */
  // eslint-disable-next-line no-unused-vars
  const handleOpenDivisionModal = async (studentId) => {
    setShowDivisionModal(true);
    setAssigningStudentId(studentId);
    setSelectedDivision("");
    setValidDivisionMeta(null);
    setLoadingDivisions(true);
    try {
      const res = await api.get(`/students/${studentId}/valid-divisions`);
      const meta = extractDivisionMetadata(res.data);
      setValidDivisions(meta.divisions);
      setValidDivisionMeta(meta);
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to load valid divisions");
      setValidDivisions([]);
      setValidDivisionMeta(null);
    } finally {
      setLoadingDivisions(false);
    }
  };

  const handleAssignDivisionFromPending = async () => {
    if (!assigningStudentId || !selectedDivision) return;
    try {
      setAssigningDivision(true);
      await api.put(`/students/${assigningStudentId}`, {
        division: selectedDivision,
      });
      toast.success("Division assigned successfully", {
        position: "top-right",
        autoClose: 3000,
      });
      setShowDivisionModal(false);
      fetchPendingStudents(activeQueueTab, page, debouncedSearch);
    } catch (err) {
      const message =
        err.response?.data?.message || "Failed to assign division";
      if (err.response?.data?.code === "INVALID_DIVISION") {
        toast.error(message, { autoClose: 6000 });
      } else {
        toast.error(message);
      }
    } finally {
      setAssigningDivision(false);
    }
  };

  /* ================= SEARCH ================= */
  const filteredStudents = useMemo(() => {
    if (serverPagination) {
      return students;
    }
    return students.filter((s) => matchesStudentSearch(s, search));
  }, [students, search, serverPagination]);

  /* ================= PAGINATION ================= */
  const totalItems = serverPagination
    ? (serverPagination.total ?? filteredStudents.length)
    : filteredStudents.length;
  const totalPages = serverPagination
    ? (serverPagination.pages ?? Math.ceil(totalItems / PAGE_SIZE))
    : Math.ceil(filteredStudents.length / PAGE_SIZE);
  const paginatedStudents = serverPagination
    ? filteredStudents
    : filteredStudents.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const selectableOnPage = useMemo(() => {
    if (activeQueueTab !== "READY") return [];
    return paginatedStudents.filter((s) => !isRegistrationFeeBlocked(s));
  }, [activeQueueTab, paginatedStudents]);

  const allSelectableOnPageSelected = useMemo(() => {
    return (
      selectableOnPage.length > 0 &&
      selectableOnPage.every((s) => selectedStudents.has(s._id))
    );
  }, [selectableOnPage, selectedStudents]);

  useEffect(() => {
    const maxPage = Math.max(1, totalPages);
    if (page > maxPage) {
      setPage(maxPage);
    }
  }, [page, totalPages]);

  /* ================= STANDARD TABLE COLUMNS ================= */

const columns = [
  {
    key: "fullName",
    label: "Student Name",
    sortable: true,
    width: "280px",
    render: (student) => (
      <div className="student-info">
        <span className="student-avatar" aria-hidden="true">
          {getInitials(student.fullName)}
        </span>

        <div className="student-info-text">
          <span className="student-name-cell">
            {student.fullName}
          </span>

          <span className="student-email">
            {student.email}
          </span>
        </div>
      </div>
    ),
  },

  {
    key: "department",
    label: "Department",
    sortable: true,
    width: "200px",
    render: (student) => (
      <span className="department-name">
        {student.department_id?.name ||
          student.department_id?.code ||
          (typeof student.department_id === "string"
            ? student.department_id
            : student.course_id?.name || "N/A")}
      </span>
    ),
  },

  {
    key: "admissionYear",
    label: "Admission Year",
    sortable: true,
    width: "110px",
    render: (student) => (
      <span className="badge badge-graduation-year">
        <FaCalendarAlt className="badge-icon" />
        {student.admissionYear || "N/A"}
      </span>
    ),
  },

  {
    key: "registrationFeeStatus",
    label: "Application Fee Status",
    sortable: false,
    width: "165px",
    render: (student) => {
      const feeStatus = student.registrationFeeStatus || "NOT_REQUIRED";
      const payStatus = student.registrationPayment?.status;
      const badgeStyles = {
        PAID: { label: "Fee Paid", bg: "#d1fae5", color: "#065f46" },
        WAIVED: { label: "Waived", bg: "#ccfbf1", color: "#115e59" },
        NOT_REQUIRED: { label: "No Fee", bg: "#f1f5f9", color: "#475569" },
        PENDING: { label: "Awaiting Payment", bg: "#fef3c7", color: "#92400e" },
        PENDING_PAYMENT: { label: "Awaiting Payment", bg: "#fef3c7", color: "#92400e" },
        WAIVER_PENDING: { label: "Waiver Pending", bg: "#e0e7ff", color: "#3730a3" },
        WAIVER_REJECTED: { label: "Waiver Rejected", bg: "#ffe4e6", color: "#9f1239" },
        DISPUTE_HOLD: { label: "Dispute Hold", bg: "#ffedd5", color: "#c2410c" },
        CHARGED_BACK: { label: "Charged Back", bg: "#fecaca", color: "#7f1d1d" },
        REFUNDED: { label: "Refunded", bg: "#fee2e2", color: "#991b1b" },
        PARTIALLY_REFUNDED: { label: "Partial Refund", bg: "#ede9fe", color: "#5b21b6" },
      };
      const meta =
        payStatus === "CHARGED_BACK"
          ? badgeStyles.CHARGED_BACK
          : badgeStyles[feeStatus] || badgeStyles.NOT_REQUIRED;
      return (
        <span
          style={{
            display: "inline-block",
            padding: "0.25rem 0.55rem",
            borderRadius: "999px",
            fontSize: "0.68rem",
            fontWeight: 700,
            background: meta.bg,
            color: meta.color,
          }}
        >
          {meta.label}
        </span>
      );
    },
  },

  {
    key: "documents",
    label: "Documents",
    sortable: false,
    width: "155px",
    style: { textAlign: "center", fontSize: "14px" },
    render: (student) => {
      const summary = student.documentSummary;
      if (!summary) return <span style={{ color: "#94a3b8" }}>—</span>;

      if (summary.status === "ALL_VERIFIED") {
        return (
          <span
            className="badge badge-doc-verified"
            title={
              summary.totalRequired > 0
                ? `All ${summary.totalRequired} required document(s) verified`
                : "All uploaded document(s) verified"
            }
          >
            <FaCheckCircle className="badge-icon" />
            Verified {summary.totalRequired > 0 ? `(${summary.verifiedRequired}/${summary.totalRequired})` : ""}
          </span>
        );
      }

      if (summary.status === "REJECTED") {
        return (
          <span
            className="badge badge-doc-rejected"
            title="One or more documents were rejected. Replacement required."
          >
            <FaTimesCircle className="badge-icon" />
            Doc Rejected
          </span>
        );
      }

      if (summary.status === "MISSING") {
        const missingStr = summary.missingTypes?.join(", ");
        return (
          <span
            className="badge badge-doc-missing"
            title={`Missing required documents: ${missingStr}`}
          >
            <FaExclamationTriangle className="badge-icon" />
            Missing Docs ({summary.uploadedRequired}/{summary.totalRequired})
          </span>
        );
      }

      return (
        <span
          className="badge badge-doc-unverified"
          title={
            summary.unverifiedTypes?.length > 0
              ? `Unverified: ${summary.unverifiedTypes.join(", ")}`
              : "Documents pending verification"
          }
        >
          <FaClock className="badge-icon" />
          Unverified ({summary.uploadedRequired}/{summary.totalRequired || summary.uploadedRequired})
        </span>
      );
    },
  },
];

/* ================= STANDARD TABLE ACTIONS ================= */

const tableActions = {
  label: "Actions",
  width: "220px",
  items: [
    {
      key: "view",
      label: "View Student",
      icon: FaEye,
      className: "view-btn",
      text: "View",
      style: {
      width: "40px",
      height: "30px",
      fontSize: "14px",
      fontWeight: "600",
      gap: "5px",
        },
      onClick: (student) =>
        navigate(`/college/view-student/${student._id}`),
      
    },

    {
      key: "approve",
      label: "Approve Student",
      icon: FaCheck,
      className: "approve-btn",
      text: "Approve",
      style: {
      width: "40px",
      height: "30px",
      color: "white",
      background: "linear-gradient(90deg, #60b662 0%, #2d9530 100%)",
      fontSize: "14px",
      fontWeight: "600",
      gap: "5px",
        },
      show: () => canEdit("students"),
      disabled: (student) => isRegistrationFeeBlocked(student),
      title: (student) =>
        isRegistrationFeeBlocked(student)
          ? "Blocked until registration fee is paid/waived and dispute-free"
          : "Approve Student",
      onClick: (student) => handleApprove(student._id),

    },

    {
      key: "request-waiver",
      label: "Request Waiver",
      icon: FaMoneyBillWave,
      className: "view-btn",
      text: "Waiver",
      style: {
      width: "40px",
      height: "30px",
      color: "white",
      background: "linear-gradient(90deg, #0070b5 0%, #3a79a0 100%)",
      fontSize: "14px",
      fontWeight: "600",
      gap: "5px",
        },
      show: (student) => canRequestWaiverForStudent(student),
      title: "Submit Maker-Checker Fee Waiver Request",
      onClick: (student) => handleOpenWaiverModal(student),
    },

    {
      key: "reject",
      label: "Reject Student",
      icon: FaTimes,
      className: "delete-btn",
      text: "Reject",
      style: {
    width: "40px",
    height: "30px",
    fontSize: "14px",
    fontWeight: "600",
    gap: "5px",
    background: "linear-gradient(90deg, #e74c3c 0%, #c0392b 100%)",
  },
      show: () => canEdit("students"),
      onClick: (student) => handleRejectClick(student._id),
    },
  ],
};

  /* ================= HELPERS (display only) ================= */
  const getInitials = (name = "") =>
    name
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "?";

  /* ================= SECURITY ================= */
  if (!user) return <Navigate to="/login" />;
  if (!admissionOfficerMode && user.role !== "COLLEGE_ADMIN" && user.role !== "PRINCIPAL") {
    return <Navigate to="/dashboard" />;
  }

  const isDashboardRole =
    !admissionOfficerMode &&
    (user.role === "PRINCIPAL" || user.role === "COLLEGE_ADMIN");
  const pageClassName = `erp-container pending-approvals-page${isDashboardRole || admissionOfficerMode ? " pending-approvals-dashboard-page" : ""}`;
  const breadcrumbItems = admissionOfficerMode
    ? [
        { label: "Dashboard", path: "/dashboard/admission" },
        { label: "Admissions", path: "/admission/applications" },
        { label: "Pending Applications" },
      ]
    : [
        { label: "Dashboard", path: "/dashboard" },
        { label: "Students" },
        { label: "Pending Approvals" },
      ];
  const pageHeader = (
    <>
      <Breadcrumb items={breadcrumbItems} />
      <PageHeader
        icon={FaClock}
        title="Pending Student Approvals"
        subtitle="Review and approve or reject student admission applications"
        actions={
          <button
            type="button"
            onClick={() => {
              fetchPendingStudents(activeQueueTab, page, debouncedSearch);
              fetchQueueSummary();
            }}
            aria-label="Refresh list"
            title="Refresh list"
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
              e.currentTarget.style.transform = "translateY(-2px)";
              e.currentTarget.style.boxShadow =
                "0 4px 10px rgba(0, 0, 0, 0.15)";
              e.currentTarget.style.background =
                "rgba(255, 255, 255, 0.18)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = "translateY(0)";
              e.currentTarget.style.boxShadow = "none";
              e.currentTarget.style.background =
                "rgba(255, 255, 255, 0.12)";
            }}
          >
            <FaSyncAlt size={15} />
            <span>Refresh</span>
          </button>
        }
      />
    </>
  );
  const pageShellStyles = (
    <style>{`
      .pending-approvals-page,
      .pending-approvals-page * {
        box-sizing: border-box;
      }

      .pending-approvals-page {
        padding: 1.5rem;
        background: #f5f7fa;
        min-height: 100vh;
        font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', sans-serif;
        -webkit-font-smoothing: antialiased;
      }

      .pending-approvals-page .pending-approvals-loading {
        min-height: 70vh;
        display: flex;
        align-items: center;
        justify-content: center;
      }
    `}</style>
  );

  /* ================= ERROR STATE ================= */
  if (error) {
    return (
      <>
        {pageShellStyles}
        <div className={pageClassName} style={{ paddingTop: "0.5rem" }}>
          {pageHeader}
          <ApiError
            title="Pending Approvals Loading Error"
            message={error.message}
            statusCode={error.statusCode}
            errorCode={error.errorCode}
            onRetry={fetchPendingStudents}
            onGoBack={() => navigate(-1)}
          />
        </div>
      </>
    );
  }

  /* ================= LOADING STATE ================= */
  if (loading) {
    return (
      <>
        {pageShellStyles}
        <div className={pageClassName} style={{ paddingTop: "0.5rem" }}>
          {pageHeader}
          <div className="pending-approvals-loading">
            <Loading
              size="md"
              color="primary"
              text="Loading pending approvals..."
            />
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      {pageShellStyles}
      <div className={pageClassName} style={{ paddingTop: "0.5rem" }}>
        {pageHeader}

      {/* STATS CARDS */}
      <div className="stats-grid">
        <div className="stat-card stat-card--accent">
          <div className="stat-card-heading">
            <div className="stat-card-icon stat-card-icon--amber">
              <FaClock />
            </div>
            <div className="stat-card-label">Pending Approvals</div>
          </div>
          <div className="stat-card-content">
            <div className="stat-card-value">{stats.total}</div>
            <div className="stat-card-description">Students awaiting review</div>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-card-heading">
            <div className="stat-card-icon stat-card-icon--cyan">
              <FaBuilding />
            </div>
            <div className="stat-card-label">Departments</div>
          </div>
          <div className="stat-card-content">
            <div className="stat-card-value">
              {Object.keys(stats.byDepartment).length}
            </div>
            <div className="stat-card-description">Registered departments</div>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-card-heading">
            <div className="stat-card-icon stat-card-icon--green">
              <FaBookOpen />
            </div>
            <div className="stat-card-label">Courses</div>
          </div>
          <div className="stat-card-content">
            <div className="stat-card-value">
              {Object.keys(stats.byCourse).length}
            </div>
            <div className="stat-card-description">Available courses</div>
          </div>
        </div>
      </div>

      {/* QUEUE TABS (#608) */}
      {(() => {
        const QUEUE_TABS = [
          {
            key: "READY",
            label: "Ready for Review",
            hint: "Applications with completed fee (or fee exempt) ready for final admission approval.",
          },
          {
            key: "AWAITING_PAYMENT",
            label: "Awaiting Fee Payment",
            hint: "Applicants have not yet completed online fee payment. Approve stays locked until paid or waived.",
          },
          {
            key: "WAIVER_PENDING",
            label: "Waiver Pending",
            hint: "Fee waiver requests awaiting Principal or College Admin approval.",
          },
          {
            key: "DISPUTE_HOLD",
            label: "Dispute / Chargeback Hold",
            hint: "Applications paused due to an active payment dispute or chargeback.",
          },
        ];
        const currentTabMeta =
          QUEUE_TABS.find((t) => t.key === activeQueueTab) || QUEUE_TABS[0];

        return (
          <div style={{ marginBottom: "0.75rem" }}>
            <div
              role="tablist"
              aria-label="Approval queues"
              className="approval-tabs"
            >
              {QUEUE_TABS.map((tab) => {
                const isActive = activeQueueTab === tab.key;
                const count = queueCounts[tab.key] ?? 0;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => {
                      if (tab.key === activeQueueTab) return;
                      setSelectedStudentMap(new Map());
                      setPage(1);
                      setActiveQueueTab(tab.key);
                    }}
                  >
                    <span>{tab.label}</span>
                    <span className="tab-count">{count}</span>
                  </button>
                );
              })}
            </div>
            <div className="tab-description">
              {currentTabMeta.hint}
            </div>
          </div>
        );
      })()}

      {/* CONTROLS + BULK ACTIONS */}
      <div className="erp-card erp-toolbar-card">
        <div className="erp-card-body erp-toolbar">
          <div className="toolbar-left">
            <div className="search-box">
              <FaSearch className="search-icon" />
              <input
                type="text"
                placeholder="Search by name, email, department, or course…"
                value={search}
                onChange={(e) => {
                  const nextSearch = e.target.value;
                  setSearch(nextSearch);
                  setPage(1);
                  setSelectedStudentMap((prev) => {
                    if (prev.size === 0) return prev;
                    const next = new Map();
                    prev.forEach((student, id) => {
                      if (matchesStudentSearch(student, nextSearch)) {
                        next.set(id, student);
                      }
                    });
                    return next;
                  });
                }}
                aria-label="Search pending students"
              />
            </div>
          </div>

          <div className="toolbar-right">
            {activeQueueTab === "READY" && canApprove && filteredStudents.length > 0 && (
              <div className="toolbar-selection">
                <label className="select-all-label">
                  <input
                    type="checkbox"
                    checked={allSelectableOnPageSelected}
                    disabled={selectableOnPage.length === 0}
                    onChange={toggleSelectAll}
                    className="select-all-checkbox"
                  />
                  <span>
                    Select all on page{" "}
                    <span className="select-all-count">
                      ({selectableOnPage.length})
                    </span>
                  </span>
                </label>

                {selectedStudents.size > 0 && canApprove && (
                  <>
                    <div className="selection-summary">
                      <FaUserCheck className="selection-icon" />
                      <span><strong>{selectedStudents.size}</strong> student{selectedStudents.size !== 1 ? 's' : ''} selected</span>
                    </div>
                    <div className="bulk-actions-group">
                      <button
                        className="btn btn-bulk-verify-docs"
                        onClick={handleBulkVerifyDocs}
                        disabled={bulkVerifyingDocs || bulkApproving}
                        title="Verify all uploaded documents for selected students"
                      >
                        {bulkVerifyingDocs ? (
                          <>
                            <FaSpinner className="spin" /> Verifying Docs…
                          </>
                        ) : (
                          <>
                            <FaClipboardCheck /> Verify Documents
                          </>
                        )}
                      </button>

                      <button
                        className="btn btn-bulk-approve"
                        onClick={handleBulkApprove}
                        disabled={bulkApproving || bulkVerifyingDocs}
                      >
                        {bulkApproving ? (
                          <>
                            <FaSpinner className="spin" /> Approving…
                          </>
                        ) : (
                          <>
                            <FaCheckDouble /> Approve Selected
                          </>
                        )}
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

{/* ================= STANDARD STUDENT LIST ================= */}

<div ref={tableSectionRef} aria-busy={tableLoading}>
  <StandardListView
    className="pending-approvals-list"
    title={
      activeQueueTab === "AWAITING_PAYMENT"
        ? "Awaiting Fee Payment"
        : activeQueueTab === "WAIVER_PENDING"
          ? "Fee Waiver Approval Queue"
          : activeQueueTab === "DISPUTE_HOLD"
            ? "Payment Dispute Hold Queue"
            : "Ready for Review"
    }
    icon={FaClock}
    count={totalItems}
    columns={columns}
    data={paginatedStudents}
    selection={{
      enabled: activeQueueTab === "READY" && canApprove,
      selectedIds: selectedStudents,
      getRowId: (student) => student._id,
      onToggle: toggleStudent,
      onToggleAll: toggleSelectAll,
    }}
    loading={tableLoading}
    emptyState={{
      icon: search ? FaSearch : FaClipboardCheck,
      title: search ? "No matching applications" : "You're all caught up!",
      description: search ? (
        "No applications match your current search."
      ) : (
        <>
          {activeQueueTab === "AWAITING_PAYMENT"
            ? "No applicants are currently waiting to complete payment."
            : activeQueueTab === "WAIVER_PENDING"
              ? "No registration fee waiver requests are pending approval."
              : activeQueueTab === "DISPUTE_HOLD"
                ? "No applications are currently on payment dispute hold."
                : "There are currently no student applications waiting for your review."}
          <span className="pa-empty-badge">0 applications</span>
          <span className="pa-empty-hint">
            Refresh to check for newly submitted applications.
          </span>
        </>
      ),
    }}
    actions={tableActions}
  />
</div>

{totalPages > 1 && (
  <div style={{ marginBottom: "8px" }}>
    <Pagination
      page={page}
      totalPages={totalPages}
      setPage={setPage}
    />
  </div>
)}
      {/* CONFIRM APPROVE MODAL */}
      <ConfirmModal
        isOpen={showApproveModal}
        onClose={() => {
          setShowApproveModal(false);
          setPendingApproveId(null);
        }}
        onConfirm={executeApprove}
        title="Approve Student"
        message="Are you sure you want to approve this student? An approval email will be sent to them."
        type="success"
        confirmText="Approve"
        cancelText="Cancel"
        isLoading={processingId === pendingApproveId}
      />

      {/* CONFIRM BULK APPROVE MODAL */}
      <ConfirmModal
        isOpen={showBulkApproveModal}
        onClose={() => setShowBulkApproveModal(false)}
        onConfirm={executeBulkApprove}
        title="Bulk Approve Students"
        message={
          notReadyForApprovalCount > 0 && approveOnlyReady
            ? `Approve ${readyForApprovalCount} student(s) with verified documents? Approval emails will be sent.`
            : `Are you sure you want to approve ${selectedStudents.size} student(s)? Approval emails will be sent to all selected students.`
        }
        type="success"
        confirmText={
          notReadyForApprovalCount > 0 && approveOnlyReady
            ? `Approve ${readyForApprovalCount} Ready Students`
            : `Approve ${selectedStudents.size} Students`
        }
        cancelText="Cancel"
        isLoading={bulkApproving}
        confirmDisabled={readyForApprovalCount === 0}
        customContent={
          notReadyForApprovalCount > 0 ? (
            <div style={{ marginTop: "1rem", textAlign: "left", fontSize: "0.9rem" }}>
              <div
                style={{
                  background: "#fffbeb",
                  border: "1px solid #fde68a",
                  borderRadius: "8px",
                  padding: "10px 14px",
                  color: "#92400e",
                  marginBottom: "12px",
                }}
              >
                <div style={{ fontWeight: 600, display: "flex", alignItems: "center", gap: "6px" }}>
                  <FaExclamationTriangle />
                  {notReadyForApprovalCount} student(s) do not have all required documents verified!
                </div>
                <div style={{ fontSize: "0.82rem", marginTop: "4px" }}>
                  Bulk approval will fail for students with unverified or missing documents.
                </div>
              </div>

              <div style={{ display: "flex", gap: "10px", marginBottom: "12px", flexWrap: "wrap" }}>
                <span className="badge badge-doc-verified" style={{ padding: "4px 8px" }}>
                  ✓ Ready for Approval: {readyForApprovalCount}
                </span>
                <span className="badge badge-doc-missing" style={{ padding: "4px 8px" }}>
                  ⚠ Incomplete / Missing: {notReadyForApprovalCount}
                </span>
              </div>

              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  cursor: "pointer",
                  fontWeight: 600,
                  color: "#1e293b",
                  userSelect: "none",
                }}
              >
                <input
                  type="checkbox"
                  checked={approveOnlyReady}
                  onChange={(e) => setApproveOnlyReady(e.target.checked)}
                />
                Approve only the {readyForApprovalCount} ready student(s) with verified documents
              </label>
            </div>
          ) : null
        }
      />

      {/* CONFIRM BULK VERIFY DOCUMENTS MODAL */}
      <ConfirmModal
        isOpen={showBulkVerifyDocsModal}
        onClose={() => setShowBulkVerifyDocsModal(false)}
        onConfirm={executeBulkVerifyDocs}
        title="Bulk Verify Documents"
        message={`Are you sure you want to verify all uploaded documents for the ${selectedStudents.size} selected student(s)? This will mark their active uploaded documents as VERIFIED, making them ready for approval.`}
        type="info"
        confirmText={`Verify Documents (${selectedStudents.size})`}
        cancelText="Cancel"
        isLoading={bulkVerifyingDocs}
        customContent={
          missingDocsCount > 0 ? (
            <div
              style={{
                marginTop: "1rem",
                textAlign: "left",
                fontSize: "0.85rem",
                background: "#f0fdf4",
                border: "1px solid #bbf7d0",
                borderRadius: "8px",
                padding: "10px 14px",
                color: "#166534",
              }}
            >
              <div style={{ fontWeight: 600, display: "flex", alignItems: "center", gap: "6px" }}>
                <FaInfoCircle />
                Note on Missing Documents ({missingDocsCount} student(s))
              </div>
              <div style={{ marginTop: "4px", fontSize: "0.8rem", color: "#15803d" }}>
                Bulk verification updates all existing uploaded documents. Students who have not uploaded mandatory documents will still show as missing.
              </div>
            </div>
          ) : null
        }
      />

      {/* REJECT MODAL */}
      {showRejectModal && (
        <div
          className="modal-overlay"
          onClick={() => setShowRejectModal(false)}
        >
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header modal-header--danger">
              <h3>
                <FaTimesCircle className="modal-header-icon" />
                Reject Student Application
              </h3>
              <button
                className="btn-close"
                onClick={() => setShowRejectModal(false)}
                aria-label="Close"
              >
                <FaTimes />
              </button>
            </div>
            <div className="modal-body">
              <p className="modal-lead">
                Please provide a reason for rejection. The student will receive
                this information via email.
              </p>
              <div className="form-group">
                <label className="form-label">Rejection Reason *</label>
                <textarea
                  className="form-control"
                  rows="4"
                  placeholder="E.g., Incomplete documents, does not meet eligibility criteria, etc."
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  autoFocus
                />
              </div>
              <label className="form-check">
                <input
                  className="form-check-input"
                  type="checkbox"
                  id="allowReapply"
                  defaultChecked
                />
                <span>Allow student to reapply after addressing issues</span>
              </label>
            </div>
            <div className="modal-footer">
              <button
                className="btn btn-secondary"
                onClick={() => setShowRejectModal(false)}
              >
                Cancel
              </button>
              <button
                className="btn btn-danger"
                onClick={handleRejectSubmit}
                disabled={!rejectReason.trim() || !!processingId}
              >
                {processingId ? (
                  <>
                    <FaSpinner className="spin" /> Processing…
                  </>
                ) : (
                  "Confirm Rejection"
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DIVISION ASSIGNMENT MODAL */}
      {showDivisionModal && (
        <div
          className="modal-overlay"
          onClick={() => setShowDivisionModal(false)}
        >
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header modal-header--info">
              <h3>
                <FaEdit className="modal-header-icon" />
                Assign Division
              </h3>
              <button
                className="btn-close"
                onClick={() => setShowDivisionModal(false)}
                aria-label="Close"
              >
                <FaTimes />
              </button>
            </div>
            <div className="modal-body">
              <p className="modal-lead">
                Select a valid division for this student. Only divisions matching the student's academic context are shown.
              </p>
              {loadingDivisions ? (
                <div className="division-loading">
                  <div className="division-spinner" />
                  <span>Loading valid divisions...</span>
                </div>
              ) : (
                <div className="form-group">
                  <label className="form-label">Division</label>
                  <select
                    className="form-control division-select"
                    value={selectedDivision}
                    onChange={(e) => setSelectedDivision(e.target.value)}
                    disabled={validDivisions.length === 0}
                  >
                    <option value="">-- Select Division --</option>
                    {validDivisions.map((div) => (
                      <option key={div} value={div}>
                        Division {div}
                      </option>
                    ))}
                  </select>
                  {validDivisions.length === 0 && (
                    <p className="division-warning">
                      {validDivisionMeta?.hasActiveTimetable === false
                        ? "No active timetable exists for this student's course and semester yet. Enrollment will require explicit confirmation without a timetable."
                        : validDivisionMeta?.divisionRequired === false
                          ? "Common timetable configured without divisions. Division assignment is not required."
                          : "No valid divisions found for this student's academic context. Ensure a timetable with a division exists for the student's Department, Course, Semester, and Academic Year."}
                    </p>
                  )}
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button
                className="btn btn-secondary"
                onClick={() => setShowDivisionModal(false)}
                disabled={assigningDivision}
              >
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={handleAssignDivisionFromPending}
                disabled={assigningDivision || loadingDivisions || !selectedDivision}
              >
                {assigningDivision ? (
                  <>
                    <FaSpinner className="spin" /> Saving…
                  </>
                ) : (
                  "Save Division"
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PARENT ACCOUNT DETAILS MODAL */}
      {showParentDetailsModal && parentAccountDetails && (
        <div
          className="modal-overlay"
          onClick={() => {
            setShowParentDetailsModal(false);
            setParentAccountDetails(null);
          }}
        >
          <div
            className="modal-content modal-content--lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header modal-header--success">
              <h3>
                <FaUserCheck className="modal-header-icon" />
                Parent Accounts Created
              </h3>
              <button
                className="btn-close"
                onClick={() => {
                  setShowParentDetailsModal(false);
                  setParentAccountDetails(null);
                }}
                aria-label="Close"
              >
                <FaTimes />
              </button>
            </div>
            <div className="modal-body">
              <div className="callout callout-info">
                <FaInfoCircle className="callout-icon" />
                <p>
                  <strong>Important:</strong> Parent accounts have been created
                  with temporary passwords. Parents will receive email
                  notifications and must change their passwords on first
                  login.
                </p>
              </div>

              <div className="parent-account-grid">
                {parentAccountDetails.parents.map((parent, index) => (
                  <div key={index} className="parent-account-card">
                    <div className="parent-account-card-header">
                      <FaUser />
                      <span>
                        {parent.relation.charAt(0).toUpperCase() +
                          parent.relation.slice(1)}{" "}
                        Account
                      </span>
                      {parent.studentName && (
                        <span className="parent-account-student">
                          {parent.studentName}
                        </span>
                      )}
                    </div>
                    <div className="parent-account-card-body">
                      <div className="parent-account-row">
                        <span className="parent-account-key">Email</span>
                        <span className="parent-account-value">
                          {parent.email}
                        </span>
                      </div>
                      <div className="parent-account-row">
                        <span className="parent-account-key">
                          Temp. Password
                        </span>
                        <code className="parent-account-code">
                          {parent.tempPassword}
                        </code>
                      </div>
                      <p className="parent-account-note">
                        <FaExclamationTriangle />
                        Password must be changed on first login
                      </p>
                    </div>
                  </div>
                ))}
              </div>

              <div className="callout callout-warning">
                <FaExclamationTriangle className="callout-icon" />
                <p>
                  <strong>Security note:</strong> Please securely communicate
                  these temporary passwords to the respective parents. The
                  passwords are also sent via email to the parent accounts.
                </p>
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setShowParentDetailsModal(false);
                  setParentAccountDetails(null);
                }}
              >
                Close
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  // Copy all parent details to clipboard
                  const details = parentAccountDetails.parents
                    .map(p => `${p.relation.toUpperCase()}: ${p.email} - Password: ${p.tempPassword}`)
                    .join('\n');
                  navigator.clipboard.writeText(details);
                  toast.success("Parent account details copied to clipboard!");
                }}
              >
                <FaCopy />
                Copy All Details
              </button>
            </div>
          </div>
        </div>
      )}

      {/* REQUEST WAIVER MODAL (MAKER) */}
      {showWaiverModal && waiverTargetStudent && (
        <div
          className="modal-overlay"
          onClick={() => setShowWaiverModal(false)}
        >
          <form
            className="modal-content"
            onClick={(e) => e.stopPropagation()}
            onSubmit={executeWaiverRequest}
            style={{ maxWidth: "480px", width: "100%", padding: "1.5rem" }}
          >
            <div className="modal-header">
              <h3>Request Registration Fee Waiver</h3>
              <button
                type="button"
                className="btn-close"
                onClick={() => setShowWaiverModal(false)}
                aria-label="Close"
              >
                <FaTimes />
              </button>
            </div>
            <div className="modal-body" style={{ display: "grid", gap: "0.85rem" }}>
              <p style={{ margin: 0, fontSize: "0.88rem", color: "#334155" }}>
                Applicant: <strong>{waiverTargetStudent.fullName}</strong> (
                {waiverTargetStudent.registrationPayment?.currency || "INR"}{" "}
                {waiverTargetStudent.registrationPayment?.amount || 0})
              </p>
              <div>
                <label style={{ display: "block", fontWeight: 600, fontSize: "0.84rem", marginBottom: "0.3rem" }}>
                  Reason Category
                </label>
                <select
                  value={waiverCategory}
                  onChange={(e) => setWaiverCategory(e.target.value)}
                  style={{ width: "100%", padding: "0.55rem", borderRadius: "8px", border: "1px solid #cbd5e1" }}
                >
                  <option value="ECONOMIC_HARDSHIP">Economic Hardship</option>
                  <option value="SCHOLARSHIP">Scholarship</option>
                  <option value="STAFF_QUOTA">Staff Quota</option>
                  <option value="MERIT_EXEMPTION">Merit Exemption</option>
                  <option value="INSTITUTIONAL_DISCRETION">Institutional Discretion</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>
              <div>
                <label style={{ display: "block", fontWeight: 600, fontSize: "0.84rem", marginBottom: "0.3rem" }}>
                  Detailed Justification (Min 10 characters) *
                </label>
                <textarea
                  rows={3}
                  value={waiverDetails}
                  onChange={(e) => setWaiverDetails(e.target.value)}
                  required
                  placeholder="Enter verified scholarship / hardship reference details..."
                  style={{ width: "100%", padding: "0.55rem", borderRadius: "8px", border: "1px solid #cbd5e1" }}
                />
              </div>
            </div>
            <div className="modal-footer" style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem" }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowWaiverModal(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={submittingWaiver}
              >
                {submittingWaiver ? "Submitting..." : "Submit Waiver Request"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* STYLES */}
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Poppins:wght@500;600;700&display=swap');`}</style>
      <style>{`
        .pending-approvals-page {
          --erp-navy-deep: #0f3a4a;
          --erp-navy: #1a4b6d;
          --erp-navy-light: #1a5263;
          --erp-blue: #3db5e6;
          --erp-purple-1: #667eea;
          --erp-purple-2: #764ba2;
          --erp-pink-1: #f093fb;
          --erp-pink-2: #f5576c;
          --erp-green-1: #059669;
          --erp-green-2: #047857;
          --erp-red-1: #ef4444;
          --erp-red-2: #dc2626;
          --erp-amber-1: #f59e0b;
          --erp-amber-2: #d97706;
          --erp-slate-900: #0f172a;
          --erp-slate-700: #334155;
          --erp-slate-500: #64748b;
          --erp-slate-400: #94a3b8;
          --erp-slate-200: #e2e8f0;
          --erp-slate-100: #f1f5f9;
          --erp-bg: #f5f7fa;
        }

        /* ---------- STATS ---------- */
        .stats-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
          gap: 1.25rem;
          margin-bottom: 1.5rem;
          animation: erpFadeUp 0.35s ease both;
        }

        .stat-card {
          background: white;
          padding: 1.5rem 1.6rem;
          border-radius: 14px;
          box-shadow: 0 4px 16px rgba(15, 23, 42, 0.06);
          display: flex;
          align-items: center;
          gap: 1.1rem;
          border: 1px solid var(--erp-slate-200);
          transition: transform 0.2s ease, box-shadow 0.2s ease;
        }

        .stat-card:hover {
          transform: translateY(-3px);
          box-shadow: 0 10px 26px rgba(15, 23, 42, 0.1);
        }

        .stat-card--accent {
          border-color: rgba(61, 181, 230, 0.35);
          background: linear-gradient(180deg, #ffffff 0%, #f2fbff 100%);
        }

        .stat-card-icon {
          flex-shrink: 0;
          width: 50px;
          height: 50px;
          border-radius: 12px;
          display: flex;
          align-items: center;
          justify-content: center;
          color: white;
          font-size: 1.3rem;
          background: linear-gradient(135deg, var(--erp-blue) 0%, var(--erp-navy-deep) 100%);
        }

        .stat-card-icon--purple {
          background: linear-gradient(135deg, var(--erp-purple-1) 0%, var(--erp-purple-2) 100%);
        }

        .stat-card-icon--pink {
          background: linear-gradient(135deg, var(--erp-pink-1) 0%, var(--erp-pink-2) 100%);
        }

        .stat-card-content {
          flex: 1;
          min-width: 0;
        }

        .stat-card-label {
          font-size: 0.82rem;
          color: var(--erp-slate-500);
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.03em;
        }

        .stat-card-value {
          font-size: 1.9rem;
          font-weight: 700;
          color: var(--erp-navy-deep);
          font-family: 'Poppins', sans-serif;
          line-height: 1.2;
        }

        /* ---------- CARD SHELL ---------- */
        .erp-card {
          background: white;
          border-radius: 14px;
          box-shadow: 0 4px 16px rgba(15, 23, 42, 0.06);
          border: 1px solid var(--erp-slate-200);
          margin-bottom: 1.5rem;
          overflow: hidden;
        }

        .erp-card-header {
          padding: 1.15rem 1.75rem;
          background: linear-gradient(135deg, #f8fafc 0%, #ffffff 100%);
          border-bottom: 1px solid var(--erp-slate-200);
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 1rem;
          flex-wrap: wrap;
        }

        .erp-card-header h3 {
          margin: 0;
          font-size: 1.1rem;
          font-weight: 700;
          color: var(--erp-navy-deep);
          display: flex;
          align-items: center;
          gap: 0.6rem;
        }

        .erp-card-icon {
          color: var(--erp-navy);
        }

        .record-count {
          background: linear-gradient(135deg, var(--erp-navy) 0%, var(--erp-navy-deep) 100%);
          color: white;
          padding: 0.35rem 0.9rem;
          border-radius: 20px;
          font-size: 0.8rem;
          font-weight: 600;
          white-space: nowrap;
        }

        .erp-card-body {
          padding: 1.5rem 1.75rem;
        }

        .erp-card-body--flush {
          padding: 0;
        }

        /* ---------- TOOLBAR ---------- */
        .erp-toolbar-card {
          margin-bottom: 1rem;
      }
        .erp-toolbar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 1.25rem;
          flex-wrap: wrap;
        }

        .search-box {
          position: relative;
          flex: 1 1 320px;
          max-width: 480px;
        }

        .search-icon {
          position: absolute;
          left: 1.1rem;
          top: 50%;
          transform: translateY(-50%);
          color: var(--erp-slate-400);
          font-size: 0.9rem;
        }

        .search-box input {
          width: 100%;
          padding: 0.7rem 1rem 0.7rem 2.6rem;
          border: 1.5px solid var(--erp-slate-200);
          border-radius: 10px;
          font-size: 0.92rem;
          font-family: inherit;
          background: var(--erp-slate-100);
          transition: border-color 0.2s ease, background 0.2s ease, box-shadow 0.2s ease;
        }

        .search-box input:focus {
          border-color: var(--erp-blue);
          outline: none;
          background: white;
          box-shadow: 0 0 0 4px rgba(61, 181, 230, 0.12);
        }

        .toolbar-selection {
          display: flex;
          align-items: center;
          gap: 1.25rem;
          flex-wrap: wrap;
        }

        .select-all-label {
          display: flex;
          align-items: center;
          gap: 0.55rem;
          font-weight: 600;
          color: var(--erp-slate-700);
          cursor: pointer;
          font-size: 0.88rem;
          white-space: nowrap;
        }

        .select-all-count {
          color: var(--erp-slate-500);
          font-weight: 500;
        }

        .select-all-checkbox,
        .row-checkbox {
          width: 17px;
          height: 17px;
          cursor: pointer;
          accent-color: var(--erp-green-1);
        }

        .btn-bulk-approve {
          background: linear-gradient(135deg, var(--erp-green-1) 0%, var(--erp-green-2) 100%);
          color: white;
          padding: 0.65rem 1.3rem;
          font-size: 0.88rem;
          font-weight: 700;
          border-radius: 9px;
          display: inline-flex;
          align-items: center;
          gap: 0.5rem;
          box-shadow: 0 4px 12px rgba(5, 150, 105, 0.28);
          white-space: nowrap;
        }

        .btn-bulk-approve:hover:not(:disabled) {
          transform: translateY(-2px);
          box-shadow: 0 8px 20px rgba(5, 150, 105, 0.36);
        }

        .btn-bulk-approve:disabled {
          opacity: 0.6;
          cursor: not-allowed;
          transform: none;
        }

        .btn-bulk-verify-docs {
          background: linear-gradient(135deg, #0284c7 0%, #0369a1 100%);
          color: white;
          padding: 0.65rem 1.3rem;
          font-size: 0.88rem;
          font-weight: 700;
          border-radius: 9px;
          display: inline-flex;
          align-items: center;
          gap: 0.5rem;
          border: none;
          cursor: pointer;
          box-shadow: 0 4px 12px rgba(2, 132, 199, 0.28);
          white-space: nowrap;
          transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
        }

        .btn-bulk-verify-docs:hover:not(:disabled) {
          transform: translateY(-2px);
          box-shadow: 0 8px 20px rgba(2, 132, 199, 0.36);
        }

        .btn-bulk-verify-docs:disabled {
          opacity: 0.6;
          cursor: not-allowed;
          transform: none;
        }

        /* ---------- TABLE ---------- */
        .table-container {
          overflow-x: auto;
        }

        .erp-table {
          width: 100%;
          border-collapse: collapse;
          min-width: 720px;
        }

        .erp-table thead {
          background: linear-gradient(135deg, var(--erp-navy-deep) 0%, var(--erp-navy-light) 100%);
        }

        .erp-table th {
          padding: 14px 18px;
          text-align: left;
          font-size: 11.5px;
          font-weight: 700;
          color: white;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          white-space: nowrap;
        }

        .header-icon {
          margin-right: 0.4rem;
          color: var(--erp-blue);
        }

        .erp-table tbody tr {
          transition: background 0.15s ease;
        }

        .erp-table tbody tr:not(:last-child) {
          border-bottom: 1px solid var(--erp-slate-200);
        }

        .erp-table tbody tr:hover {
          background: #f0f9ff;
        }

        .erp-table td {
          padding: 14px 18px;
          vertical-align: middle;
        }

        .th-checkbox,
        .cell-checkbox {
          width: 44px;
          text-align: center;
        }

        .pending-approvals-page .pending-approvals-list .student-info {
          display: flex;
          flex-direction: row;
          align-items: center;
          gap: 0.75rem;
        }

        .pending-approvals-page .pending-approvals-list .student-avatar {
          flex-shrink: 0;
          width: 38px;
          height: 38px;
          border-radius: 10px;
          background: linear-gradient(135deg, var(--erp-blue) 0%, var(--erp-navy) 100%);
          color: white;
          font-weight: 700;
          font-size: 0.8rem;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .pending-approvals-page .pending-approvals-list .student-info-text {
          display: flex;
          flex-direction: column;
          gap: 2px;
          min-width: 0;
        }

        .pending-approvals-page .pending-approvals-list .student-name-cell {
          font-weight: 700;
          color: var(--erp-navy-deep);
          font-size: 0.92rem;
        }

        .pending-approvals-page .pending-approvals-list .student-email {
          font-size: 12.5px;
          color: var(--erp-slate-500);
        }

        .badge {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 5px 12px;
          border-radius: 20px;
          font-size: 11px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.02em;
        }

        .badge-icon {
          font-size: 10px;
        }

        .badge-course {
          background: linear-gradient(135deg, var(--erp-navy-deep) 0%, var(--erp-navy-light) 100%);
          color: white;
        }

        .badge-graduation-year {
          background: linear-gradient(135deg, var(--erp-purple-1) 0%, var(--erp-purple-2) 100%);
          color: white;
        }

        .badge-pending {
          background: linear-gradient(135deg, var(--erp-amber-1) 0%, var(--erp-amber-2) 100%);
          color: white;
          font-size: 10.5px;
          font-weight: 700;
        }

        .badge-warning {
          margin-top: 6px;
          background: #fff1f2;
          color: #be123c;
          border: 1px solid #fecdd3;
          text-transform: none;
          letter-spacing: 0;
          font-size: 10.5px;
          font-weight: 700;
          display: inline-flex;
        }

        .badge-doc-verified {
          background: #ecfdf5;
          color: #065f46;
          border: 1px solid #a7f3d0;
          font-size: 11px;
          font-weight: 600;
        }

        .badge-doc-missing {
          background: #fffbeb;
          color: #92400e;
          border: 1px solid #fde68a;
          font-size: 11px;
          font-weight: 600;
        }

        .badge-doc-rejected {
          background: #fef2f2;
          color: #991b1b;
          border: 1px solid #fecaca;
          font-size: 11px;
          font-weight: 600;
        }

        .badge-doc-unverified {
          background: #eff6ff;
          color: #1e40af;
          border: 1px solid #bfdbfe;
          font-size: 11px;
          font-weight: 600;
        }

        .cell-status {
          display: table-cell;
        }

        .cell-status .badge + .badge {
          display: flex;
          width: fit-content;
        }

        .department-name {
          color: var(--erp-slate-700);
          font-weight: 600;
          font-size: 0.9rem;
        }

        .text-center {
          text-align: center;
        }

        .action-buttons {
          display: flex;
          gap: 8px;
          justify-content: center;
          flex-wrap: wrap;
        }

        /* ---------- BUTTONS ---------- */
        .btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 7px;
          padding: 9px 16px;
          border: none;
          border-radius: 8px;
          font-size: 12.5px;
          font-weight: 700;
          font-family: inherit;
          cursor: pointer;
          transition: transform 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease;
        }

        .btn:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .btn:hover:not(:disabled) {
          transform: translateY(-2px);
          box-shadow: 0 6px 16px rgba(0, 0, 0, 0.16);
        }

        .btn-action {
          padding: 8px 14px;
        }

        .btn-view-student {
          background: linear-gradient(135deg, var(--erp-blue) 0%, var(--erp-navy-deep) 100%);
          color: white;
        }

        .btn-approve {
          background: linear-gradient(135deg, var(--erp-green-1) 0%, var(--erp-green-2) 100%);
          color: white;
        }

        .btn-reject {
          background: linear-gradient(135deg, var(--erp-red-1) 0%, var(--erp-red-2) 100%);
          color: white;
        }

        .btn-assign-division {
          background: linear-gradient(135deg, var(--erp-blue) 0%, var(--erp-navy-deep) 100%);
          color: white;
        }

        .btn-secondary {
          background: var(--erp-slate-500);
          color: white;
        }

        .btn-primary {
          background: linear-gradient(135deg, var(--erp-navy) 0%, var(--erp-navy-deep) 100%);
          color: white;
        }

        /* Division Modal */
        .modal-header--info h3 { color: var(--erp-blue); }

        .division-loading {
          display: flex;
          align-items: center;
          gap: 0.75rem;
          padding: 1rem;
          color: var(--erp-slate-500);
          font-size: 0.9rem;
        }

        .division-spinner {
          width: 20px;
          height: 20px;
          border: 2px solid var(--erp-slate-200);
          border-top-color: var(--erp-blue);
          border-radius: 50%;
          animation: spin 0.8s linear infinite;
        }

        .division-select {
          width: 100%;
          padding: 0.7rem 1rem;
          border: 1.5px solid var(--erp-slate-200);
          border-radius: 9px;
          font-size: 0.9rem;
          font-family: inherit;
          background: white;
          transition: border-color 0.2s ease, box-shadow 0.2s ease;
          appearance: none;
          background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath fill='%2364748b' d='M6 8L1 3h10z'/%3E%3C/svg%3E");
          background-repeat: no-repeat;
          background-position: right 1rem center;
          padding-right: 2.5rem;
        }

        .division-select:focus {
          border-color: var(--erp-blue);
          outline: none;
          box-shadow: 0 0 0 4px rgba(61, 181, 230, 0.12);
        }

        .division-warning {
          margin: 0.75rem 0 0 0;
          padding: 0.7rem 1rem;
          background: #fff7ed;
          border: 1px solid #fed7aa;
          border-radius: 8px;
          color: #c2410c;
          font-size: 0.85rem;
          line-height: 1.5;
        }

        @keyframes spin {
          from { transform: rotate(0deg); }
          to   { transform: rotate(360deg); }
        }

        .spin {
          animation: spin 0.9s linear infinite;
        }

        @keyframes erpFadeUp {
          from { opacity: 0; transform: translateY(8px); }
          to   { opacity: 1; transform: translateY(0); }
        }

        // /* ---------- PAGINATION / EMPTY ---------- */
        // .erp-pagination {
        //   display: flex;
        //   justify-content: center;
        //   padding: 1.25rem;
        //   border-top: 1px solid var(--erp-slate-200);
        // }

        .empty-state {
          text-align: center;
          padding: 4rem 2rem;
        }

        .empty-icon {
          font-size: 3.25rem;
          color: #cbd5e1;
          margin-bottom: 0.75rem;
        }

        .empty-state h3 {
          color: var(--erp-slate-700);
          margin: 0 0 0.4rem;
          font-size: 1.1rem;
        }

        .empty-description {
          color: var(--erp-slate-400);
          margin: 0;
          font-size: 0.92rem;
        }

        /* ---------- MODALS (shared shell) ---------- */
        .modal-overlay {
          position: fixed;
          inset: 0;
          background: rgba(15, 23, 42, 0.55);
          backdrop-filter: blur(2px);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 9999;
          padding: 1rem;
          animation: erpFadeUp 0.2s ease both;
        }

        .modal-content {
          background: white;
          border-radius: 16px;
          width: 100%;
          max-width: 480px;
          max-height: 90vh;
          overflow-y: auto;
          box-shadow: 0 24px 64px rgba(0, 0, 0, 0.32);
        }

        .modal-content--lg {
          max-width: 760px;
        }

        .modal-header {
          padding: 1.25rem 1.5rem;
          border-bottom: 1px solid var(--erp-slate-200);
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 1rem;
          position: sticky;
          top: 0;
          background: white;
          z-index: 1;
        }

        .modal-header--danger h3 { color: var(--erp-red-2); }
        .modal-header--success h3 { color: var(--erp-green-2); }

        .modal-header h3 {
          margin: 0;
          font-size: 1.1rem;
          color: var(--erp-navy-deep);
          display: flex;
          align-items: center;
          gap: 0.6rem;
        }

        .modal-header-icon {
          font-size: 1rem;
        }

        .btn-close {
          width: 32px;
          height: 32px;
          border-radius: 8px;
          border: none;
          background: var(--erp-slate-100);
          color: var(--erp-slate-500);
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          transition: background 0.15s ease, color 0.15s ease;
        }

        .btn-close:hover {
          background: #fee2e2;
          color: var(--erp-red-2);
        }

        .modal-body {
          padding: 1.5rem;
        }

        .modal-lead {
          margin: 0 0 1rem;
          color: var(--erp-slate-700);
          font-size: 0.92rem;
          line-height: 1.5;
        }

        .modal-footer {
          padding: 1.15rem 1.5rem;
          border-top: 1px solid var(--erp-slate-200);
          display: flex;
          justify-content: flex-end;
          gap: 0.75rem;
          position: sticky;
          bottom: 0;
          background: white;
        }

        .form-group {
          margin-bottom: 1rem;
        }

        .form-label {
          display: block;
          font-weight: 600;
          color: var(--erp-slate-700);
          font-size: 0.85rem;
          margin-bottom: 0.4rem;
        }

        .form-control {
          width: 100%;
          padding: 0.7rem 0.9rem;
          border: 1.5px solid var(--erp-slate-200);
          border-radius: 9px;
          font-family: inherit;
          font-size: 0.9rem;
          resize: vertical;
        }

        .form-control:focus {
          border-color: var(--erp-blue);
          outline: none;
          box-shadow: 0 0 0 4px rgba(61, 181, 230, 0.12);
        }

        .form-check {
          display: flex;
          align-items: center;
          gap: 0.55rem;
          font-size: 0.88rem;
          color: var(--erp-slate-700);
          cursor: pointer;
        }

        .form-check-input {
          width: 16px;
          height: 16px;
          accent-color: var(--erp-navy);
          cursor: pointer;
        }

        /* ---------- CALLOUTS ---------- */
        .callout {
          display: flex;
          gap: 0.7rem;
          padding: 0.9rem 1.05rem;
          border-radius: 10px;
          font-size: 0.85rem;
          line-height: 1.5;
          margin-bottom: 1.1rem;
        }

        .callout p {
          margin: 0;
        }

        .callout-icon {
          flex-shrink: 0;
          margin-top: 2px;
        }

        .callout-info {
          background: #eff6ff;
          color: #1e40af;
          border: 1px solid #bfdbfe;
        }

        .callout-warning {
          background: #fffbeb;
          color: #92400e;
          border: 1px solid #fde68a;
          margin-bottom: 0;
        }

        /* ---------- PARENT ACCOUNT CARDS ---------- */
        .parent-account-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
          gap: 1rem;
          margin-bottom: 1.1rem;
        }

        .parent-account-card {
          border: 1.5px solid var(--erp-slate-200);
          border-radius: 12px;
          overflow: hidden;
        }

        .parent-account-card-header {
          background: linear-gradient(135deg, var(--erp-navy) 0%, var(--erp-navy-deep) 100%);
          color: white;
          padding: 0.7rem 1rem;
          display: flex;
          align-items: center;
          gap: 0.5rem;
          font-weight: 600;
          font-size: 0.85rem;
        }

        .parent-account-student {
          margin-left: auto;
          font-size: 0.75rem;
          font-weight: 500;
          opacity: 0.85;
        }

        .parent-account-card-body {
          padding: 0.9rem 1rem;
        }

        .parent-account-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 0.75rem;
          padding: 0.4rem 0;
          font-size: 0.85rem;
        }

        .parent-account-key {
          color: var(--erp-slate-500);
          font-weight: 600;
        }

        .parent-account-value {
          color: var(--erp-slate-900);
          font-weight: 600;
          text-align: right;
          word-break: break-all;
        }

        .parent-account-code {
          background: var(--erp-slate-100);
          border: 1px solid var(--erp-slate-200);
          padding: 3px 9px;
          border-radius: 6px;
          font-weight: 700;
          color: var(--erp-navy-deep);
        }

        .parent-account-note {
          margin: 0.6rem 0 0;
          display: flex;
          align-items: center;
          gap: 0.4rem;
          font-size: 0.76rem;
          color: var(--erp-slate-500);
        }

 /* ---------- RESPONSIVE ---------- */

@media (max-width: 991px) {
  .pending-approvals-page {
    padding: 1rem;
  }

  /* Header / Banner */
  .erp-page-header {
    padding: 1.35rem 1.4rem;
    border-radius: 14px;
    margin: 0.8rem 0 1.15rem;
    min-height: 150px;
  }

  .erp-header-content {
    gap: 1rem;
    width: 100%;
  }

  .erp-header-icon {
    width: 52px;
    height: 52px;
    border-radius: 12px;
    font-size: 1.4rem;
  }

  .erp-page-title {
    font-size: 1.35rem;
    line-height: 1.25;
  }

  .erp-page-subtitle {
    font-size: 0.86rem;
    line-height: 1.5;
    max-width: 500px;
  }

  .btn-refresh {
    width: 40px;
    height: 40px;
  }

  /* Stats */
  .stats-grid {
    gap: 0.85rem;
    margin-bottom: 1.15rem;
  }

  .stat-card {
    padding: 1.1rem 1.15rem;
    gap: 0.85rem;
  }

  .stat-card-icon {
    width: 46px;
    height: 46px;
    font-size: 1.15rem;
  }

  .stat-card-label {
    font-size: 0.76rem;
  }

  .stat-card-value {
    font-size: 1.65rem;
  }

  /* Search / Toolbar */
  .erp-card-body {
    padding: 1.15rem;
  }

  .search-box {
    max-width: none;
  }

  /* Main cards */
  .erp-card {
    border-radius: 13px;
    margin-bottom: 1.15rem;
  }

  .erp-card-header {
    padding: 1rem 1.15rem;
  }

  .erp-card-header h3 {
    font-size: 1rem;
  }
}


/* ================= TABLET ================= */

@media (min-width: 576px) and (max-width: 991px) {
  .erp-page-header {
    min-height: 145px;
  }

  .erp-header-content {
    max-width: calc(100% - 55px);
  }

  .erp-page-title {
    font-size: 1.45rem;
  }

  .erp-page-subtitle {
    font-size: 0.9rem;
  }

  .stats-grid {
    grid-template-columns: repeat(3, 1fr);
  }

  .stat-card {
    min-width: 0;
  }

  .stat-card-label {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .erp-toolbar {
    gap: 1rem;
  }

  .search-box {
    flex: 1 1 100%;
  }

  .toolbar-selection {
    width: 100%;
    justify-content: space-between;
  }
}


/* ================= MOBILE ================= */

@media (max-width: 575px) {
  .pending-approvals-page {
    padding: 0.75rem;
  }

  /* Header / Banner */
  .erp-page-header {
    padding: 1.15rem;
    border-radius: 14px;
    margin: 0.65rem 0 1rem;
    min-height: 0;
    display: block;
  }

  .erp-header-content {
    display: flex;
    align-items: center;
    gap: 0.85rem;
    width: calc(100% - 42px);
  }

  .erp-header-icon {
    width: 48px;
    height: 48px;
    border-radius: 11px;
    font-size: 1.25rem;
  }

  .erp-header-text {
    min-width: 0;
  }

  .erp-page-title {
    font-size: 1.15rem;
    line-height: 1.25;
    letter-spacing: 0;
  }

  .erp-page-subtitle {
    font-size: 0.78rem;
    line-height: 1.45;
    margin-top: 0.3rem;
  }

  .btn-refresh {
    position: absolute;
    top: 1rem;
    right: 1rem;
    width: 36px;
    height: 36px;
    margin: 0;
  }

  /* Stats */
  .stats-grid {
    grid-template-columns: 1fr;
    gap: 0.75rem;
    margin-bottom: 1rem;
  }

  .stat-card {
    padding: 0.9rem 1rem;
    min-height: 76px;
    border-radius: 12px;
    gap: 0.8rem;
  }

  .stat-card-icon {
    width: 44px;
    height: 44px;
    border-radius: 11px;
    font-size: 1.1rem;
  }

  .stat-card-label {
    font-size: 0.72rem;
  }

  .stat-card-value {
    font-size: 1.55rem;
  }

  /* Search */
  .erp-toolbar-card {
    margin-bottom: 0.9rem;
  }

  .erp-toolbar {
    gap: 0.8rem;
  }

  .erp-card-body {
    padding: 1rem;
  }

  .search-box input {
    padding: 0.7rem 0.85rem 0.7rem 2.45rem;
    font-size: 0.84rem;
  }

  .toolbar-selection {
    width: 100%;
    flex-direction: column;
    align-items: stretch;
    gap: 0.75rem;
  }

  .select-all-label {
    font-size: 0.82rem;
  }

  .btn-bulk-approve {
    width: 100%;
    justify-content: center;
  }

  /* Main card */
  .erp-card {
    border-radius: 12px;
    margin-bottom: 1rem;
  }

  .erp-card-header {
    padding: 0.9rem 1rem;
    gap: 0.6rem;
  }

  .erp-card-header h3 {
    font-size: 0.92rem;
  }

  .record-count {
    font-size: 0.7rem;
    padding: 0.3rem 0.65rem;
  }

  /* Student cards */
  .erp-table tbody tr {
    border-radius: 11px;
    margin-bottom: 10px;
    padding: 10px 12px;
  }

  .erp-table td {
    padding: 7px 0;
  }

  .pending-approvals-page .pending-approvals-list .student-info {
    gap: 0.6rem;
  }

  .pending-approvals-page .pending-approvals-list .student-avatar {
    width: 36px;
    height: 36px;
  }

  .pending-approvals-page .pending-approvals-list .student-name-cell {
    font-size: 0.86rem;
  }

  .pending-approvals-page .pending-approvals-list .student-email {
    font-size: 11.5px;
    word-break: break-word;
  }

  .department-name {
    font-size: 0.84rem;
  }

  .action-buttons {
    gap: 6px;
  }

  .btn-action {
    flex: 1;
    min-width: 0;
    padding: 8px 10px;
  }
}

@media (max-width: 1400px) {
  .pending-approvals-list .standard-table-container {
    overflow-x: auto;
  }

  .pending-approvals-list .standard-table {
    display: block;
    width: 100%;
    min-width: 0;
    table-layout: auto;
  }

  .pending-approvals-list .standard-table thead {
    display: none;
  }

  .pending-approvals-list .standard-table tbody {
    display: block;
    width: 100%;
  }

  .pending-approvals-list .standard-table tbody tr {
    display: block;
    width: auto;
    margin: 0 0 12px;
    padding: 10px 12px;
    box-sizing: border-box;
    border: 1px solid #e4ebf1;
    border-radius: 12px;
    background: #fff;
    box-shadow: 0 2px 8px rgba(15, 58, 74, 0.06);
  }

  .pending-approvals-list .standard-table tbody tr:last-child td {
    border-bottom: 0;
  }

  .pending-approvals-list .standard-table tbody td {
    display: grid;
    grid-template-columns: minmax(82px, 30%) minmax(0, 1fr);
    align-items: center;
    gap: 8px;
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
    padding: 8px 0;
    border-bottom: 1px solid #edf2f6;
    overflow-wrap: anywhere;
  }

  .pending-approvals-list .standard-table tbody td::before {
    content: attr(data-label);
    color: #64748b;
    font-size: 0.72rem;
    font-weight: 700;
  }

  .pending-approvals-list .standard-table tbody .standard-selection-cell {
    display: grid;
    grid-template-columns: minmax(82px, 30%) minmax(0, 1fr);
    justify-content: space-between;
    align-items: center;
    width: 100%;
    min-width: 0;
    text-align: left;
  }

  .pending-approvals-list .standard-table tbody td.standard-selection-cell::before {
    content: "Select";
  }

  .pending-approvals-list .standard-selection-cell input {
    justify-self: end;
    flex: 0 0 auto;
    margin: 0 4px;
  }

  .pending-approvals-page .pending-approvals-list .student-info {
    min-width: 0;
    align-items: flex-start;
  }

  .pending-approvals-page .pending-approvals-list .student-info-text,
  .pending-approvals-page .pending-approvals-list .student-name-cell,
  .pending-approvals-page .pending-approvals-list .student-email {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .pending-approvals-page .pending-approvals-list .student-email {
    white-space: normal;
  }

  .pending-approvals-list .student-status-cell {
    min-width: 0;
    flex-wrap: wrap;
  }

  .pending-approvals-list .standard-table tbody td.standard-table-actions-cell {
    grid-template-columns: minmax(88px, 30%) minmax(0, 1fr);
    text-align: left;
  }

  .pending-approvals-list .standard-table-actions {
    justify-content: flex-start;
    flex-wrap: nowrap;
    gap: 6px;
    width: 100%;
    min-width: 0;
    white-space: normal;
  }

  .pending-approvals-list .standard-table-actions .standard-action-btn {
    flex: 0 0 31px;
    width: 31px !important;
    min-width: 31px !important;
    max-width: 31px;
    padding: 0 !important;
  }
}

/* ============================================================
   TARGETED REFINEMENTS — scoped to .pending-approvals-page only
   ============================================================ */

/* ---- Summary cards ---- */
.pending-approvals-page .stats-grid {
  gap: 1.1rem;
  margin-bottom: 1.35rem;
}

.pending-approvals-page .stat-card {
  height: 100%;
  padding: 1.25rem 1.4rem;
  align-items: center;
  gap: 1rem;
  border-radius: 14px;
  border: 1px solid #DCE6EF;
  box-shadow: 0 1px 2px rgba(16, 42, 60, 0.05), 0 8px 22px rgba(16, 42, 60, 0.05);
}

.pending-approvals-page .stat-card--accent {
  border-color: rgba(34, 184, 230, 0.5);
  background: linear-gradient(135deg, #ffffff 0%, #ecfaff 100%);
  box-shadow: 0 1px 2px rgba(16, 42, 60, 0.05), 0 8px 22px rgba(34, 184, 230, 0.16);
}

.pending-approvals-page .stat-card-icon {
  width: 48px;
  height: 48px;
  border-radius: 12px;
  font-size: 1.2rem;
}

.pending-approvals-page .stat-card-content {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  min-width: 0;
}

.pending-approvals-page .stat-card-label {
  font-size: 0.72rem;
  font-weight: 600;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: #5b7183;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pending-approvals-page .stat-card-value {
  font-family: 'Poppins', 'Inter', sans-serif;
  font-size: 2rem;
  font-weight: 700;
  line-height: 1.05;
  color: #0E3746;
}

/* ---- Search toolbar ---- */
.pending-approvals-page .erp-toolbar-card {
  margin-bottom: 1.15rem;
}

.pending-approvals-page .erp-toolbar-card .erp-card-body {
  padding: 0.7rem 0.9rem;
}

.pending-approvals-page .erp-toolbar {
  gap: 0.9rem;
}

.pending-approvals-page .search-box {
  flex: 1 1 420px;
  max-width: 640px;
}

.pending-approvals-page .search-box input {
  height: 42px;
  padding: 0 0.95rem 0 2.5rem;
  background: #eef3f8;
  border: 1.5px solid #DCE6EF;
  border-radius: 10px;
}

.pending-approvals-page .search-box input:focus {
  background: #ffffff;
}

/* ---- Awaiting Your Review section ---- */
.pending-approvals-page .pending-approvals-list .standard-list-header {
  padding: 0.8rem 1.15rem;
  align-items: center;
}

.pending-approvals-page .pending-approvals-list .standard-list-header-icon {
  border-radius: 10px;
}

.pending-approvals-page .pending-approvals-list .standard-list-title-row h3 {
  font-size: 1rem;
}

.pending-approvals-page .pending-approvals-list .standard-list-count {
  padding: 0.28rem 0.7rem;
  font-size: 0.74rem;
  font-weight: 700;
  color: #eaf9ff;
  background: rgba(34, 184, 230, 0.22);
  border: 1px solid rgba(34, 184, 230, 0.35);
}

.pending-approvals-page .pending-approvals-list .standard-table tbody tr:hover {
  background: #f5fbfe;
}

@media (min-width: 1401px) {
  .pending-approvals-page .pending-approvals-list .standard-table tbody td {
    padding-top: 0.8rem;
    padding-bottom: 0.8rem;
  }
}

/* ---- Empty state ---- */
.pending-approvals-page .pending-approvals-list .standard-empty-state {
  padding: 2.6rem 1.5rem 2.8rem;
}

.pending-approvals-page .pending-approvals-list .standard-empty-icon {
  width: 72px;
  height: 72px;
  margin: 0 auto 1.1rem;
  border-radius: 20px;
  color: #22B8E6;
  font-size: 1.8rem;
  background: linear-gradient(160deg, #e8f7fd 0%, #d3eefb 100%);
  border: 1px solid #c6e7f7;
  box-shadow: 0 10px 24px rgba(34, 184, 230, 0.18);
}

.pending-approvals-page .pending-approvals-list .standard-empty-state h3 {
  margin: 0 0 0.4rem;
  color: #0E3746;
  font-size: 1.15rem;
}

.pending-approvals-page .pending-approvals-list .standard-empty-description {
  max-width: 460px;
  margin: 0 auto;
  color: #5b7183;
  font-size: 0.88rem;
  line-height: 1.55;
}

.pending-approvals-page .pending-approvals-list .pa-empty-badge {
  display: flex;
  width: fit-content;
  margin: 0.9rem auto 0;
  padding: 0.3rem 0.75rem;
  border-radius: 999px;
  align-items: center;
  gap: 0.4rem;
  background: #e8f7fd;
  border: 1px solid rgba(34, 184, 230, 0.3);
  color: #164E63;
  font-size: 0.75rem;
  font-weight: 700;
}

.pending-approvals-page .pending-approvals-list .pa-empty-badge::before {
  content: "";
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #22B8E6;
}

.pending-approvals-page .pending-approvals-list .pa-empty-hint {
  display: block;
  margin-top: 0.85rem;
  color: #8497a8;
  font-size: 0.78rem;
}

/* ---- Approval Tabs ---- */
.pending-approvals-page .approval-tabs {
  display: flex;
  gap: 0.25rem;
  padding: 0.25rem;
  border-radius: 10px;
  background: #f1f5f9;
  border: 1px solid #d8dde4;
  overflow-x: auto;
  flex-wrap: nowrap;
  scrollbar-width: thin;
  scrollbar-color: #cbd5e1 transparent;
}
.pending-approvals-page .approval-tabs::-webkit-scrollbar {
  height: 4px;
}
.pending-approvals-page .approval-tabs::-webkit-scrollbar-track {
  background: transparent;
}
.pending-approvals-page .approval-tabs::-webkit-scrollbar-thumb {
  background-color: #cbd5e1;
  border-radius: 2px;
}
.pending-approvals-page .approval-tabs button {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.4rem 0.8rem;
  border-radius: 7px;
  border: none;
  background: transparent;
  color: #475569;
  font-weight: 600;
  font-size: 0.8rem;
  white-space: nowrap;
  cursor: pointer;
  transition: all 0.15s ease;
}
.pending-approvals-page .approval-tabs button:hover {
  background: #e2e8f0;
}
.pending-approvals-page .approval-tabs button[aria-selected="true"] {
  background: #164E63;
  color: #ffffff;
  box-shadow: 0 1px 3px rgba(22, 78, 99, 0.2);
}
.pending-approvals-page .approval-tabs button[aria-selected="true"] .tab-count {
  background: rgba(255, 255, 255, 0.2);
  color: #ffffff;
}
.pending-approvals-page .approval-tabs .tab-count {
  font-size: 0.68rem;
  font-weight: 700;
  padding: 0.06rem 0.4rem;
  border-radius: 999px;
  background: #e2e8f0;
  color: #334155;
}
.pending-approvals-page .tab-description {
  margin-top: 0.35rem;
  font-size: 0.78rem;
  color: #64748b;
  line-height: 1.4;
}

/* ---- Toolbar ---- */
.pending-approvals-page .erp-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
}
.pending-approvals-page .toolbar-left {
  flex: 1 1 420px;
  max-width: 680px;
}
.pending-approvals-page .toolbar-right {
  display: flex;
  align-items: center;
  gap: 1rem;
  flex-wrap: wrap;
  flex-shrink: 0;
}

/* ---- Search box ---- */
.pending-approvals-page .search-box {
  flex: 1 1 420px;
  max-width: 680px;
}
.pending-approvals-page .search-box input {
  height: 42px;
  padding: 0 0.95rem 0 2.5rem;
  background: #ffffff;
  border: 1.5px solid #DCE6EF;
  border-radius: 10px;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}
.pending-approvals-page .search-box input:focus {
  border-color: #22B8E6;
  box-shadow: 0 0 0 4px rgba(34, 184, 230, 0.12);
}
.pending-approvals-page .search-icon {
  color: #94a3b8;
  font-size: 0.9rem;
}

/* ---- Selection summary ---- */
.pending-approvals-page .toolbar-selection {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;
}
.pending-approvals-page .select-all-label {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  font-weight: 600;
  color: #334155;
  cursor: pointer;
  font-size: 0.85rem;
  white-space: nowrap;
}
.pending-approvals-page .select-all-count {
  color: #64748b;
  font-weight: 500;
}
.pending-approvals-page .select-all-checkbox,
.pending-approvals-page .row-checkbox {
  width: 16px;
  height: 16px;
  cursor: pointer;
  accent-color: #059669;
}
.pending-approvals-page .selection-summary {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.35rem 0.7rem;
  background: #ecfdf5;
  border: 1px solid #a7f3d0;
  border-radius: 7px;
  font-size: 0.8rem;
  color: #065f46;
  font-weight: 600;
}
.pending-approvals-page .selection-summary .selection-icon {
  color: #059669;
  font-size: 0.85rem;
}
.pending-approvals-page .selection-summary strong {
  color: #065f46;
}

/* ---- Bulk actions ---- */
.pending-approvals-page .bulk-actions-group {
  display: inline-flex;
  gap: 0.5rem;
  align-items: center;
  flex-wrap: wrap;
}
.pending-approvals-page .bulk-actions-group .btn {
  padding: 0.55rem 1.1rem;
  font-size: 0.82rem;
  font-weight: 700;
  border-radius: 8px;
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  white-space: nowrap;
}
.pending-approvals-page .btn-bulk-verify-docs {
  background: linear-gradient(135deg, #0284c7 0%, #0369a1 100%);
  color: white;
  border: none;
  box-shadow: 0 4px 12px rgba(2, 132, 199, 0.28);
}
.pending-approvals-page .btn-bulk-verify-docs:hover:not(:disabled) {
  transform: translateY(-2px);
  box-shadow: 0 8px 20px rgba(2, 132, 199, 0.36);
}
.pending-approvals-page .btn-bulk-verify-docs:disabled {
  opacity: 0.6;
  cursor: not-allowed;
  transform: none;
}
.pending-approvals-page .btn-bulk-approve {
  background: linear-gradient(135deg, #059669 0%, #047857 100%);
  color: white;
  border: none;
  box-shadow: 0 4px 12px rgba(5, 150, 105, 0.28);
}
.pending-approvals-page .btn-bulk-approve:hover:not(:disabled) {
  transform: translateY(-2px);
  box-shadow: 0 8px 20px rgba(5, 150, 105, 0.36);
}
.pending-approvals-page .btn-bulk-approve:disabled {
  opacity: 0.6;
  cursor: not-allowed;
  transform: none;
}

/* ---- Responsive ---- */
@media (max-width: 900px) {
  .pending-approvals-page .toolbar-left,
  .pending-approvals-page .toolbar-right {
    flex: 1 1 100%;
    max-width: none;
  }
  .pending-approvals-page .toolbar-right {
    justify-content: flex-start;
  }
  .pending-approvals-page .toolbar-selection {
    width: 100%;
    flex-wrap: wrap;
  }
}

.pending-approvals-dashboard-page .stats-grid {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.85rem;
}

.pending-approvals-dashboard-page .stat-card {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 2px;
  min-height: 120px;
  padding: 16px;
  background: #ffffff;
  border: 1px solid #dce6ef;
  border-radius: 12px;
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.04);
}

.pending-approvals-dashboard-page .stat-card--accent {
  background: #ffffff;
  border-color: #dce6ef;
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.04);
}

.pending-approvals-dashboard-page .stat-card-heading {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.pending-approvals-dashboard-page .stat-card-icon {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  font-size: 1rem;
}

.pending-approvals-dashboard-page .stat-card-icon--amber {
  background: #fff4d6;
  color: #b7791f;
}

.pending-approvals-dashboard-page .stat-card-icon--cyan {
  background: #e0f7fa;
  color: #00838f;
}

.pending-approvals-dashboard-page .stat-card-icon--green {
  background: #e8f5e9;
  color: #2e7d32;
}

.pending-approvals-dashboard-page .stat-card-content {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.pending-approvals-dashboard-page .stat-card-label {
  color: #334155;
  font-size: 18px;
  font-weight: 700;
  letter-spacing: normal;
  text-transform: none;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pending-approvals-dashboard-page .stat-card-value {
  font-size: 1.875rem;
  line-height: 1.5;
  margin-left: 0.55rem;
}

.pending-approvals-dashboard-page .stat-card-description {
  color: #64748b;
  font-size: 0.75rem;
  line-height: 1.5;
}

.pending-approvals-dashboard-page .stat-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 4px 10px rgba(15, 23, 42, 0.07);
}

@media (max-width: 575px) {
  .pending-approvals-dashboard-page .stats-grid {
    grid-template-columns: 1fr;
  }
}
      `}</style>
    </div>
    </>
  );
}
