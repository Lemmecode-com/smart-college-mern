import { useEffect, useState, useMemo, useCallback, useContext, useRef } from "react";
import { createPortal } from "react-dom";
import { useNavigate, Link, useLocation } from "react-router-dom";
import { AuthContext } from "../../../auth/AuthContext";
import api from "../../../api/axios";
import ActionIconButton from "../../../components/common/ActionIconButton";
import Loading from "../../../components/Loading";
import ApiError from "../../../components/ApiError";
import ExportButtons from "../../../components/ExportButtons";
import Breadcrumb from "../../../components/Breadcrumb";
import PageHeader from "../../../components/PageHeader";
import Pagination from "../../../components/Pagination";
import StandardListView from "../../../components/StandardListView/StandardListView";
import { showSuccess, showError } from "../../../utils/toast";
import { logger } from "../../../utils/logger";
import { toast } from "react-toastify";
import {
  FaFileInvoiceDollar,
  FaSearch,
  FaFilter,
  FaMoneyBillWave,
  FaClock,
  FaCheckCircle,
  FaTimesCircle,
  FaReceipt,
  FaSyncAlt,
  FaDownload,
  FaChevronLeft,
  FaChevronRight,
  FaChevronDown,
  FaChevronUp,
  FaExternalLinkAlt,
  FaUser,
} from "react-icons/fa";

const PAGE_LOAD_TOAST_ID = "college-payment-history-load";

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

const PAGE_SIZE = 10;

export default function PaymentHistory() {
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();
  const location = useLocation();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [paymentData, setPaymentData] = useState(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [activeDropdown, setActiveDropdown] = useState(null);
const [dropdownPos, setDropdownPos] = useState({ top: 0, left: 0, openUp: false, maxHeight: null });
const buttonRef = useRef(null);
const menuRef = useRef(null);

  // Date filtering state
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [showDateFilters, setShowDateFilters] = useState(false);
  const [shouldFetch, setShouldFetch] = useState(true);
  const fetchIdRef = useRef(0);

  // Fetch payment history from backend
  const fetchPaymentHistory = useCallback(async () => {
    fetchIdRef.current += 1;
    const currentFetchId = fetchIdRef.current;

    try {
      setLoading(true);
      setError(null);

      if (currentFetchId !== fetchIdRef.current) return;

      // Build query parameters for date filtering
      let queryParams = {};
      if (startDate) queryParams.startDate = startDate;
      if (endDate) queryParams.endDate = endDate;

      const queryString = new URLSearchParams(queryParams).toString();
      const url = `/admin/payments/report${queryString ? `?${queryString}` : ''}`;

      const res = await api.get(url);

      if (currentFetchId !== fetchIdRef.current) return;

      setPaymentData(res.data);

      if (currentFetchId !== fetchIdRef.current) return;

      toast.success("Payment history loaded successfully!", {
        toastId: PAGE_LOAD_TOAST_ID,
        autoClose: 3000,
      });
    } catch (err) {
      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      logger.error("Payment history fetch error:", statusCode, errorCode);
      const errorMsg =
        err.response?.data?.message ||
        "Failed to load payment history. Please try again.";
      setError({ message: errorMsg, statusCode, errorCode });

      if (currentFetchId !== fetchIdRef.current) return;

      const isAuthError =
        statusCode === 401 || (errorCode && AUTH_ERROR_CODES.has(errorCode));
      if (!isAuthError) {
        showError(errorMsg);
      }
    } finally {
      if (currentFetchId === fetchIdRef.current) {
         setLoading(false);
      }
    }
  }, [startDate, endDate]);

   useEffect(() => {
    if (shouldFetch) {
      fetchPaymentHistory();
      setShouldFetch(false);
    }
    return () => {
      toast.dismiss(PAGE_LOAD_TOAST_ID);
    };
  }, [shouldFetch, fetchPaymentHistory]);

  // Format currency
  const formatCurrency = (amount) => {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(amount || 0);
  };

  // Calculate payment status for a student fee record
  const calculateStatus = (paidAmount, totalFee) => {
    if (totalFee === 0) return "N/A";
    if (paidAmount >= totalFee) return "PAID";
    if (paidAmount === 0) return "DUE";
    return "PARTIAL";
  };

  // Get status badge class
  const getStatusBadgeClass = (status) => {
    const classes = {
      PAID: "status-paid",
      PARTIAL: "status-partial",
      DUE: "status-due",
      "N/A": "status-na",
    };
    return classes[status] || "status-default";
  };

  // Get status icon
  const getStatusIcon = (status) => {
    switch (status) {
      case "PAID":
        return <FaCheckCircle />;
      case "PARTIAL":
        return <FaClock />;
      case "DUE":
        return <FaTimesCircle />;
      default:
        return <FaMoneyBillWave />;
    }
  };

  // Flatten installments for detailed view
  const getInstallmentDetails = (record) => {
    if (!record.installments || record.installments.length === 0) return [];
    return record.installments.map((inst, idx) => ({
      _id: inst._id, // IMPORTANT: MongoDB _id for receipt link
      name: inst.name || `Installment ${idx + 1}`,
      amount: inst.amount || 0,
      status: inst.status || (inst.paidAt ? "PAID" : "PENDING"),
      paidAt: inst.paidAt || null,
      transactionId: inst.transactionId || null,
      paymentGateway: inst.paymentGateway || null,
    }));
  };

  // Toggle dropdown for a specific row (using index)
const toggleDropdown = (recordKey, event) => {
  event.stopPropagation();

  setActiveDropdown((prev) => {
    const next = prev === recordKey ? null : recordKey;
    if (next !== null) {
      const wrapper = event.currentTarget?.closest(".receipt-dropdown-wrapper");
      if (wrapper) {
        requestAnimationFrame(() => {
          wrapper.scrollIntoView({ behavior: "smooth", block: "nearest" });
        });
      }
    }
    return next;
  });
};

  // Position portaled receipt dropdown
  useEffect(() => {
    if (!activeDropdown || !buttonRef.current) return;
    const updatePos = () => {
      const rect = buttonRef.current.getBoundingClientRect();
      const menuH = menuRef.current ? menuRef.current.offsetHeight : 240;
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      let openUp = false;
      let maxHeight = null;
      if (spaceBelow < menuH && spaceAbove > spaceBelow) {
        openUp = true;
      }
      if (openUp && spaceAbove < menuH) {
        maxHeight = Math.max(120, spaceAbove - 16);
      } else if (!openUp && spaceBelow < menuH) {
        maxHeight = Math.max(120, spaceBelow - 16);
      }
      const left = Math.min(rect.left, window.innerWidth - 320);
      const top = openUp ? rect.top - (menuH > spaceAbove ? spaceAbove - 16 : menuH) - 8 : rect.bottom + 8;
      setDropdownPos({ top, left, openUp, maxHeight });
    };
    updatePos();
    window.addEventListener("resize", updatePos);
    window.addEventListener("scroll", updatePos, true);
    const tableContainer = buttonRef.current.closest(".payment-table-container");
    if (tableContainer) tableContainer.addEventListener("scroll", updatePos);
    return () => {
      window.removeEventListener("resize", updatePos);
      window.removeEventListener("scroll", updatePos, true);
      if (tableContainer) tableContainer.removeEventListener("scroll", updatePos);
    };
  }, [activeDropdown]);

  // Close dropdown when clicking outside
  useEffect(() => {
const handleClickOutside = (event) => {
  if (
    !event.target.closest(
      ".receipt-dropdown-wrapper, .receipt-dropdown-menu"
    )
  ) {
    setActiveDropdown(null);
  }
};
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Close dropdown on route change
  useEffect(() => {
    setActiveDropdown(null);
  }, [location.pathname]);

  // Filter and search logic
  const filteredRecords = useMemo(() => {
    if (!paymentData?.report) return [];

    return paymentData.report
      .filter((record) => {
        const status = calculateStatus(record.paidAmount, record.totalFee);
        const matchesStatus = statusFilter ? status === statusFilter : true;
        const studentName = record.student?.fullName?.toLowerCase() || "";
        const courseName = record.course?.name?.toLowerCase() || "";
        const matchesSearch = searchQuery
          ? studentName.includes(searchQuery.toLowerCase()) ||
            courseName.includes(searchQuery.toLowerCase())
          : true;
        return matchesStatus && matchesSearch;
      })
      .map((record) => ({
        ...record,
        calculatedStatus: calculateStatus(record.paidAmount, record.totalFee),
      }));
  }, [paymentData, statusFilter, searchQuery]);

  // Pagination
  const totalPages = Math.ceil(filteredRecords.length / PAGE_SIZE);
  const paginatedRecords = filteredRecords.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );

  // Reset to page 1 when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, searchQuery]);


  /* ================= STANDARD LIST COLUMNS ================= */

const columns = [
  {
    key: "student",
    label: "Student",
    sortable: true,
    width: "220px",
    render: (record) => (
      <div className="payment-student-info">
        <span className="payment-student-name">
          {record.student?.fullName || "N/A"}
        </span>

        <span className="payment-student-email">
          {record.student?.email || "N/A"}
        </span>
      </div>
    ),
  },

  {
    key: "course",
    label: "Course",
    sortable: true,
    width: "210px",
    render: (record) => (
      <span className="payment-course-badge">
        {record.course?.name || "N/A"}
      </span>
    ),
  },

  {
    key: "totalFee",
    label: "Total Fee",
    sortable: true,
    width: "120px",
    render: (record) => (
      <span className="payment-amount-cell">
        {formatCurrency(record.totalFee)}
      </span>
    ),
  },

  {
    key: "paidAmount",
    label: "Paid Amount",
    sortable: true,
    width: "120px",
    render: (record) => (
      <span className="payment-amount-cell payment-amount-paid">
        {formatCurrency(record.paidAmount)}
      </span>
    ),
  },

  {
    key: "pendingAmount",
    label: "Pending",
    sortable: true,
    width: "120px",
    render: (record) => (
      <span className="payment-amount-cell payment-amount-pending">
        {formatCurrency(record.pendingAmount)}
      </span>
    ),
  },

  {
    key: "calculatedStatus",
    label: "Status",
    sortable: true,
    width: "125px",
    render: (record) => (
      <span
        className={`payment-status-badge ${getStatusBadgeClass(
          record.calculatedStatus
        )}`}
      >
        {getStatusIcon(record.calculatedStatus)}
        {record.calculatedStatus}
      </span>
    ),
  },


];

/* ================= STANDARD LIST ACTIONS ================= */

const tableActions = {
  label: "Actions",
  width: "200px",
  icon: FaReceipt,
  items: [

  {
    key: "receipts",
    label: "Receipts",
    sortable: false,
    icon: FaReceipt,
    width: "210px",
    text: "Receipts",
    style: { background: "#427ed3", width: "230px", gap: "5px" },
    render: (record) => {
      const installments = getInstallmentDetails(record);

      const paidInstallments = installments.filter(
        (installment) => installment.status === "PAID"
      );

      const recordKey =
        record.student_id?._id ||
        record.student?._id ||
        record.student?.fullName ||
        record._id;

      if (paidInstallments.length === 0) {
        return (
          <span className="no-receipts-text">
            No Receipts
          </span>
        );
      }

      return (
        <div
          className={`receipt-dropdown-wrapper ${
            activeDropdown === recordKey ? "active" : ""
          }`}
        >
          <ActionIconButton
            icon={FaReceipt}
            iconClassName="receipt-icon"
            badge={paidInstallments.length}
            badgeClassName="receipt-count-badge"
            trailingIcon={
              activeDropdown === recordKey
                ? FaChevronUp
                : FaChevronDown
            }
            trailingIconClassName="dropdown-arrow"
            className="receipt-dropdown-btn"
onClick={(event) => {
  buttonRef.current = event.currentTarget;
  toggleDropdown(recordKey, event);
}}
            ariaLabel={`View ${paidInstallments.length} payment receipts`}
            ariaExpanded={activeDropdown === recordKey}
            ariaHasPopup="true"
            tooltip={`View ${paidInstallments.length} payment receipts`}
          />

          {activeDropdown === recordKey && createPortal(
            <div ref={menuRef} className="receipt-dropdown-menu" style={{ position: "fixed", top: dropdownPos.top, left: dropdownPos.left, maxHeight: dropdownPos.maxHeight || undefined, overflowY: dropdownPos.maxHeight ? "auto" : undefined }}>
              <div className="dropdown-header">
                <FaReceipt className="dropdown-icon" />
                <span>Payment Receipts</span>
              </div>

              <div className="dropdown-divider" />

              {paidInstallments.map((installment, installmentIndex) => (
                <Link
                  key={installment._id || installmentIndex}
                  to={`/student/fee-receipt/${installment._id}`}
                  className="dropdown-item"
                >
                  <div className="dropdown-item-icon">
                    <FaReceipt />
                  </div>

                  <div className="dropdown-item-content">
                    <span className="dropdown-item-name">
                      {installment.name}
                    </span>

                    <span className="dropdown-item-date">
                      {installment.paidAt
                        ? `Paid: ${new Date(
                            installment.paidAt
                          ).toLocaleDateString("en-IN")}`
                        : "Payment date unavailable"}
                    </span>
                  </div>

                  <div className="dropdown-item-amount">
                    {formatCurrency(installment.amount)}
                  </div>

                  <FaExternalLinkAlt className="dropdown-item-arrow" />
                </Link>
              ))}
            </div>,
            document.body
          )}
        </div>
      );
    },
  },


    {
      key: "report",
      label: "Report",
      icon: FaUser,
      className: "report-btn",
      text: "Report",
      style: { background: "#38a6b0", width: "230px", gap: "5px" },

      onClick: (record) => {
        if (record.student_id?._id) {
          navigate(
            `/college-admin/student-payment-report/${record.student_id._id}`
          );
        }
      },

      show: (record) => !!record.student_id?._id,
    },
  ],
};
  // Prepare export data
  const getExportData = () => {
    return filteredRecords.map((record) => {
      const installments = getInstallmentDetails(record);
      const paidInstallments = installments.filter((i) => i.status === "PAID");
      return {
        "Student Name": record.student?.fullName || "N/A",
        Email: record.student?.email || "N/A",
        Course: record.course?.name || "N/A",
        "Total Fee": formatCurrency(record.totalFee),
        "Paid Amount": formatCurrency(record.paidAmount),
        "Pending Amount": formatCurrency(record.pendingAmount),
        Status: record.calculatedStatus,
        "Paid Installments": paidInstallments.map((i) => i.name).join(", "),
        "Transaction IDs": paidInstallments
          .map((i) => i.transactionId || "N/A")
          .join(", "),
        "Payment Dates": paidInstallments
          .map((i) =>
            i.paidAt ? new Date(i.paidAt).toLocaleDateString() : "N/A",
          )
          .join(", "),
      };
    });
  };

  const exportColumns = [
    { header: "Student Name", key: "Student Name", width: 14, align: "left" },
    { header: "Email", key: "Email", width: 14, align: "left" },
    { header: "Course", key: "Course", width: 16, align: "left" },
    { header: "Total Fee", key: "Total Fee", width: 12, align: "right" },
    { header: "Paid Amount", key: "Paid Amount", width: 12, align: "right" },
    { header: "Pending Amount", key: "Pending Amount", width: 12, align: "right" },
    { header: "Status", key: "Status", width: 8, align: "center" },
    { header: "Paid Installments", key: "Paid Installments", width: 16, align: "left" },
    { header: "Transaction IDs", key: "Transaction IDs", width: 18, align: "left" },
    { header: "Payment Dates", key: "Payment Dates", width: 12, align: "center" },
  ];

  // Loading state
  if (loading) {
    return (
      <div className="parent-portal-wrapper">
        <div
          className="parent-portal-container parent-loading-container"
          style={{ minHeight: "70vh" }}
        >
          <Loading
            size="md"
            color="primary"
            text="Loading Payment History..."
          />
        </div>
      </div>
    );
  }

  // Error state
  if (error) {
    return (
      <ApiError
        title="Error Loading Payment History"
        message={error.message}
        statusCode={error.statusCode}
        errorCode={error.errorCode}
        onRetry={fetchPaymentHistory}
        onGoBack={() => navigate(-1)}
        retryCount={0}
        maxRetry={3}
        isRetryLoading={loading}
      />
    );
  }

  // Summary stats
  const summaryStats = {
    totalCollected: paymentData?.totalCollected || 0,
    totalStudents: paymentData?.totalStudents || 0,
    paidCount: filteredRecords.filter((r) => r.calculatedStatus === "PAID")
      .length,
    partialCount: filteredRecords.filter(
      (r) => r.calculatedStatus === "PARTIAL",
    ).length,
    dueCount: filteredRecords.filter((r) => r.calculatedStatus === "DUE")
      .length,
  };

   return (
     <div className="payment-history-container erp-page erp-viewport-min-100">
      <style>{`
        /* ================= CONTAINER ================= */
        .payment-history-container {
          background: linear-gradient(180deg, #f0f4f8 0%, #f5f7fb 100%);
          padding: 1.5rem;
          font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        }


 

        /* ================= SUMMARY CARDS ================= */
        .summary-grid {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 1rem;
          margin-bottom: 1.5rem;
        }

        .stat-card {
          background: white;
          padding: 1.25rem;
          border-radius: 12px;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.06);
          display: flex;
          align-items: center;
          gap: 0.75rem;
          border-left: 4px solid transparent;
          transition: all 0.3s ease;
        }

        .stat-card:hover {
          transform: translateY(-2px);
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
        }

        .stat-icon {
          width: 32px;
          height: 32px;
          border-radius: 6px;
          display: flex;
          align-items: center;
          justify-content: center;
          color: white;
          flex-shrink: 0;
          font-size: 0.85rem;
        }

        .stat-card.collected .stat-icon {
          background: linear-gradient(135deg, #28a745 0%, #1e7e34 100%);
        }

        .stat-card.paid .stat-icon {
          background: linear-gradient(135deg, #3db5e6 0%, #0f3a4a 100%);
        }

        .stat-card.partial .stat-icon {
          background: linear-gradient(135deg, #ffc107 0%, #ff9800 100%);
        }

        .stat-card.due .stat-icon {
          background: linear-gradient(135deg, #dc3545 0%, #c62828 100%);
        }

        .stat-content {
          flex: 1;
          min-width: 0;
        }

        .stat-label {
          font-size: 0.75rem;
          color: #666;
          font-weight: 600;
          margin-bottom: 0.25rem;
          line-height: 1.2;
        }

        .stat-value {
          font-size: 1.1rem;
          font-weight: 700;
          color: #1a4b6d;
          line-height: 1.2;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        @media (max-width: 1024px) {
          .summary-grid {
            grid-template-columns: repeat(2, 1fr);
          }
        }

        @media (max-width: 576px) {
          .summary-grid {
            grid-template-columns: 1fr;
          }
        }

        /* ================= CONTROLS CARD ================= */
        .payment-controls-card {
          background: white;
          border-radius: 16px;
          box-shadow: 0 4px 20px rgba(0, 0, 0, 0.08);
          margin-bottom: 1.5rem;
          overflow: hidden;
        }

        .payment-controls-body {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 1.25rem 1.75rem;
          flex-wrap: wrap;
          gap: 1rem;
        }

        .payment-search-box {
          position: relative;
          flex: 1;
          min-width: 280px;
        }

        .payment-search-icon {
          position: absolute;
          left: 1rem;
          top: 50%;
          transform: translateY(-50%);
          color: #666;
          font-size: 1rem;
        }

        .payment-search-input {
          width: 100%;
          padding: 0.75rem 1rem 0.75rem 2.5rem;
          border: 2px solid #e9ecef;
          border-radius: 10px;
          font-size: 0.95rem;
          transition: all 0.3s ease;
        }

        .payment-search-input:focus {
          border-color: #1a4b6d;
          box-shadow: 0 0 0 0.2rem rgba(26, 75, 109, 0.15);
          outline: none;
        }

        .payment-filter-dropdown {
          position: relative;
        }

        .payment-filter-select {
          padding: 0.75rem 1.25rem;
          background: white;
          border: 2px solid #e9ecef;
          border-radius: 10px;
          font-weight: 500;
          color: #2c3e50;
          cursor: pointer;
          transition: all 0.3s ease;
          font-size: 0.95rem;
        }

        .payment-filter-select:focus {
          border-color: #1a4b6d;
          outline: none;
        }

        /* ================= TABLE CARD ================= */
        .payment-table-card {
          background: white;
          border-radius: 16px;
          box-shadow: 0 4px 20px rgba(0, 0, 0, 0.08);
          overflow: hidden;
        }

        .payment-table-header {
          padding: 1.5rem 1.75rem;
          background: linear-gradient(135deg, #f8f9fa 0%, #e9ecef 100%);
          border-bottom: 1px solid #e9ecef;
          display: flex;
          justify-content: space-between;
          align-items: center;
        }

        .payment-table-header h3 {
          margin: 0;
          font-size: 1.35rem;
          font-weight: 700;
          color: #1a4b6d;
          display: flex;
          align-items: center;
          gap: 0.75rem;
        }

        .payment-record-count {
          background: rgba(26, 75, 109, 0.1);
          color: #1a4b6d;
          padding: 0.25rem 0.75rem;
          border-radius: 20px;
          font-size: 0.875rem;
          font-weight: 600;
        }

        .payment-table-container {
          overflow-x: auto;
          overflow-y: visible;
        }

        .payment-table {
          width: 100%;
          border-collapse: collapse;
          overflow: visible;
        }

        .payment-table tbody tr {
          position: relative;
        }

        .payment-table thead {
          background: linear-gradient(135deg, #0f3a4a 0%, #1a5263 100%);
        }

        .payment-table th {
          padding: 16px 20px;
          text-align: left;
          font-size: 12px;
          font-weight: 600;
          color: white;
          text-transform: uppercase;
          letter-spacing: 1px;
          border-bottom: none;
          white-space: nowrap;
        }

        .payment-table tbody tr {
          transition: all 0.25s ease;
          border-bottom: 1px solid #e2e8f0;
        }

        .payment-table tbody tr:hover {
          background: linear-gradient(135deg, #f0f9ff 0%, #e0f2fe 100%);
        }

        .payment-table td {
          padding: 18px 20px;
          border-bottom: 1px solid #e2e8f0;
          vertical-align: middle;
        }

        .payment-student-info {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }

        .payment-student-name {
          font-weight: 700;
          color: #0f3a4a;
          font-size: 15px;
        }

        .payment-student-email {
          font-size: 13px;
          color: #64748b;
        }

        .payment-course-badge {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 8px 16px;
          border-radius: 24px;
          font-size: 12px;
          font-weight: 700;
          background: linear-gradient(135deg, #0f3a4a 0%, #1a5263 100%);
          color: white;
          box-shadow: 0 2px 6px rgba(15, 58, 74, 0.3);
        }

        .payment-amount-cell {
          font-weight: 600;
          color: #475569;
          font-size: 14px;
        }

        .payment-amount-paid {
          color: #28a745;
          font-weight: 700;
        }

        .payment-amount-pending {
          color: #dc3545;
          font-weight: 700;
        }

        .payment-status-badge {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 8px 16px;
          border-radius: 24px;
          font-size: 12px;
          font-weight: 700;
          text-transform: uppercase;
        }

        .status-paid {
          background: linear-gradient(135deg, #28a745 0%, #1e7e34 100%);
          color: white;
          box-shadow: 0 2px 6px rgba(40, 167, 69, 0.3);
        }

        .status-partial {
          background: linear-gradient(135deg, #ffc107 0%, #ff9800 100%);
          color: white;
          box-shadow: 0 2px 6px rgba(255, 193, 7, 0.3);
        }

        .status-due {
          background: linear-gradient(135deg, #dc3545 0%, #c62828 100%);
          color: white;
          box-shadow: 0 2px 6px rgba(220, 53, 69, 0.3);
        }

        .status-na {
          background: linear-gradient(135deg, #6c757d 0%, #495057 100%);
          color: white;
        }

        .payment-action-btn {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 10px 18px;
          border: none;
          border-radius: 8px;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.3s ease;
          text-decoration: none;
          white-space: nowrap;
          background: linear-gradient(135deg, #3db5e6 0%, #0f3a4a 100%);
          color: white;
          box-shadow: 0 3px 10px rgba(61, 181, 230, 0.3);
        }

        .payment-action-btn:hover {
          transform: translateY(-3px);
          box-shadow: 0 5px 15px rgba(61, 181, 230, 0.4);
        }

        /* ================= RECEIPT DROPDOWN STYLES ================= */
        .payment-actions-cell {
          text-align: center;
          position: static;
          overflow: visible;
        }

        .payment-actions-cell > * {
          position: relative;
        }

        .receipt-dropdown-wrapper {
          position: relative;
          display: inline-block;
          z-index: 1;
        }

        .receipt-dropdown-wrapper.active {
          z-index: 10001;
          transform: translateZ(0);
        }

        .receipt-dropdown-btn {
          display: inline-flex;
          align-items: center;
          gap: 0.625rem;
          padding: 0.625rem 1rem;
          background: linear-gradient(135deg, #3b82f6 0%, #1e40af 100%);
          color: white;
          border: none;
          border-radius: 10px;
          font-weight: 600;
          font-size: 0.875rem;
          cursor: pointer;
          transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
          box-shadow: 0 2px 8px rgba(59, 130, 246, 0.3);
          position: relative;
          overflow: hidden;
        }

        .receipt-dropdown-btn::before {
          content: '';
          position: absolute;
          top: 0;
          left: -100%;
          width: 100%;
          height: 100%;
          background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.2), transparent);
          transition: left 0.5s;
        }

        .receipt-dropdown-btn:hover::before {
          left: 100%;
        }

        .receipt-dropdown-btn:hover {
          transform: translateY(-2px);
          box-shadow: 0 6px 20px rgba(59, 130, 246, 0.5);
        }

        .receipt-dropdown-btn:active {
          transform: translateY(0);
        }

        .receipt-icon {
          font-size: 1rem;
          flex-shrink: 0;
        }

        .receipt-btn-text {
          white-space: nowrap;
        }

        .receipt-count-badge {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-width: 24px;
          height: 24px;
          padding: 0 0.5rem;
          background: rgba(255, 255, 255, 0.95);
          color: #1e40af;
          border-radius: 12px;
          font-size: 0.75rem;
          font-weight: 700;
          box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
        }

        .dropdown-arrow {
          font-size: 0.75rem;
          transition: transform 0.3s ease;
          flex-shrink: 0;
        }

        .receipt-dropdown-menu {
          position: absolute;
          right: 0;
          top: calc(100% + 8px);
          min-width: 320px;
          max-width: 400px;
          background: white;
          border-radius: 12px;
          box-shadow: 0 10px 40px rgba(0, 0, 0, 0.15), 0 2px 8px rgba(0, 0, 0, 0.1);
          z-index: 100000 !important;
          overflow: hidden;
          border: 1px solid #e5e7eb;
          pointer-events: auto;
          transform-origin: top right;
        }

        @keyframes dropdownSlideIn {
          from {
            opacity: 0;
            transform: translateY(-5px) scale(0.98);
          }
          to {
            opacity: 1;
            transform: translateY(0) scale(1);
          }
        }

        .dropdown-header {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          padding: 1rem 1.25rem;
          background: linear-gradient(135deg, #f8fafc 0%, #e2e8f0 100%);
          color: #1e40af;
          font-weight: 700;
          font-size: 0.9375rem;
          border-bottom: 2px solid #e5e7eb;
        }

        .dropdown-icon {
          font-size: 1.125rem;
        }

        .dropdown-divider {
          height: 1px;
          background: #e5e7eb;
        }

        .dropdown-item {
          display: flex;
          align-items: center;
          gap: 0.875rem;
          padding: 0.875rem 1.25rem;
          text-decoration: none;
          color: inherit;
          transition: all 0.2s ease;
          cursor: pointer;
          border-left: 3px solid transparent;
        }

        .dropdown-item:hover {
          background: linear-gradient(135deg, #eff6ff 0%, #dbeafe 100%);
          border-left-color: #3b82f6;
        }

        .dropdown-item:not(:last-child) {
          border-bottom: 1px solid #f3f4f6;
        }

        .dropdown-item-icon {
          width: 40px;
          height: 40px;
          background: linear-gradient(135deg, #3b82f6 0%, #1e40af 100%);
          border-radius: 8px;
          display: flex;
          align-items: center;
          justify-content: center;
          color: white;
          font-size: 1rem;
          flex-shrink: 0;
        }

        .dropdown-item-content {
          flex: 1;
          display: flex;
          flex-direction: column;
          gap: 0.25rem;
          min-width: 0;
        }

        .dropdown-item-name {
          font-weight: 600;
          font-size: 0.9375rem;
          color: #1f2937;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .dropdown-item-date {
          font-size: 0.8125rem;
          color: #6b7280;
        }

        .dropdown-item-amount {
          font-weight: 700;
          font-size: 1rem;
          color: #10b981;
          flex-shrink: 0;
          white-space: nowrap;
        }

        .dropdown-item-arrow {
          color: #9ca3af;
          font-size: 0.875rem;
          transition: all 0.2s ease;
          flex-shrink: 0;
        }

        .dropdown-item:hover .dropdown-item-arrow {
          color: #3b82f6;
          transform: translateX(4px);
        }

        .no-receipts-text {
          color: #9ca3af;
          font-size: 0.875rem;
          font-style: italic;
        }

@media (max-width: 768px) {
  .receipt-dropdown-wrapper.active {
    transform: none !important;
  }

  .receipt-dropdown-menu {
    position: fixed !important;
    left: 1rem;
    right: 1rem;
    top: 50%;
    transform: translateY(-50%);
    max-width: none;
    max-height: 80vh;
    overflow-y: auto;
    z-index: 100000 !important;
  }

  .receipt-dropdown-btn {
    padding: 0.5rem 0.75rem;
    font-size: 0.8125rem;
  }

  .receipt-count-badge {
    min-width: 20px;
    height: 20px;
    font-size: 0.6875rem;
  }
}

        .payment-empty-state {
          text-align: center;
          padding: 3rem 2rem;
          color: #666;
        }

        .payment-empty-icon {
          width: 80px;
          height: 80px;
          margin: 0 auto 1.5rem;
          background: linear-gradient(135deg, rgba(26, 75, 109, 0.1) 0%, rgba(15, 58, 74, 0.1) 100%);
          border-radius: 20px;
          display: flex;
          align-items: center;
          justify-content: center;
          color: #1a4b6d;
          font-size: 2.5rem;
        }

        .payment-pagination {
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 1.5rem;
          border-top: 1px solid #e9ecef;
          gap: 0.5rem;
        }

        .payment-page-btn {
          width: 40px;
          height: 40px;
          border-radius: 8px;
          border: none;
          background: #f8f9fa;
          color: #1a4b6d;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.2s ease;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .payment-page-btn:hover:not(:disabled) {
          background: #e9ecef;
          transform: translateY(-1px);
        }

        .payment-page-btn:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .payment-page-btn.active {
          background: linear-gradient(135deg, #1a4b6d 0%, #0f3a4a 100%);
          color: white;
        }

        .payment-page-numbers {
          display: flex;
          gap: 0.25rem;
        }

        @media (max-width: 768px) {
          .payment-history-header {
            flex-direction: column;
            align-items: flex-start;
            gap: 1rem;
          }

           .summary-grid {
             grid-template-columns: repeat(2, 1fr);
           }

          .payment-controls-body {
            flex-direction: column;
            align-items: stretch;
          }

          .payment-search-box {
            min-width: auto;
          }

          .payment-table {
            min-width: 650px;
          }
        }

        /* ================= DATE FILTER STYLES ================= */
        .date-filter-controls {
          display: flex;
          justify-content: flex-end;
        }

        .filter-toggle-btn {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          padding: 0.75rem 1rem;
          background: linear-gradient(135deg, #1a4b6d 0%, #0f3a4a 100%);
          color: white;
          border: none;
          border-radius: 8px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.3s ease;
        }

        .filter-toggle-btn:hover {
          transform: translateY(-2px);
          box-shadow: 0 4px 15px rgba(26, 75, 109, 0.3);
        }

        .filter-toggle-btn.active {
          background: linear-gradient(135deg, #0f3a4a 0%, #1a4b6d 100%);
        }

        .date-filters-row {
          display: flex;
          align-items: flex-end;
          gap: 1rem;
          margin-top: 1rem;
          padding: 1rem;
          background: #f8f9fa;
          border-radius: 12px;
          border: 1px solid #e9ecef;
        }

        .date-input-group {
          display: flex;
          flex-direction: column;
          gap: 0.5rem;
        }

        .date-label {
          font-weight: 600;
          color: #1a4b6d;
          font-size: 0.875rem;
        }

        .date-input {
          padding: 0.75rem;
          border: 2px solid #e9ecef;
          border-radius: 8px;
          font-size: 0.875rem;
          transition: border-color 0.3s ease;
        }

        .date-input:focus {
          border-color: #1a4b6d;
          outline: none;
        }

        .date-actions {
          display: flex;
          gap: 0.5rem;
        }

        .apply-filter-btn,
        .clear-filter-btn {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          padding: 0.75rem 1rem;
          border: none;
          border-radius: 8px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.3s ease;
        }

        .apply-filter-btn {
          background: linear-gradient(135deg, #28a745 0%, #218838 100%);
          color: white;
        }

        .apply-filter-btn:hover {
          transform: translateY(-2px);
          box-shadow: 0 4px 15px rgba(40, 167, 69, 0.3);
        }

        .clear-filter-btn {
          background: #6c757d;
          color: white;
        }

        .clear-filter-btn:hover {
          background: #5a6268;
          transform: translateY(-2px);
        }

        @media (max-width: 768px) {
          .date-filters-row {
            flex-direction: column;
            align-items: stretch;
          }

          .date-actions {
            justify-content: center;
            margin-top: 1rem;
          }
        }

        /* =========================================================
   PAYMENT HISTORY - RESPONSIVE DESIGN
   Desktop remains unchanged
   ========================================================= */


/* =========================================================
   TABLET
   769px - 1024px
   ========================================================= */

@media (min-width: 769px) and (max-width: 1024px) {

  .payment-history-container {
    padding: 1rem;
  }

  /* ================= BREADCRUMB ================= */

  .payment-history-container .breadcrumb {
    margin-bottom: 1rem;
  }


  /* ================= HEADER ================= */

  .payment-history-header {
    padding: 1.35rem;
    margin-bottom: 1.1rem;
    gap: 1.25rem;
    border-radius: 14px;
  }

  .payment-history-header > div:first-child {
    min-width: 0;
    flex: 1;
  }

  .payment-history-header h1 {
    font-size: 1.5rem;
    gap: 0.65rem;
    line-height: 1.2;
  }

  .payment-history-header p {
    font-size: 0.9rem;
    line-height: 1.45;
    max-width: 500px;
  }

  .payment-history-header > div:last-child {
    flex-shrink: 0;
    display: flex !important;
    align-items: center;
    gap: 0.6rem !important;
  }

  .payment-history-header .payment-action-btn {
    padding: 0.65rem 0.85rem;
    font-size: 0.8rem;
  }


  /* ================= SUMMARY ================= */

  .summary-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.85rem;
    margin-bottom: 1.1rem;
  }

  .stat-card {
    min-width: 0;
    padding: 1rem;
    border-radius: 12px;
    gap: 0.7rem;
  }

  .stat-icon {
    width: 42px;
    height: 42px;
    min-width: 42px;
    border-radius: 9px;
    font-size: 0.95rem;
  }

  .stat-content {
    min-width: 0;
  }

  .stat-label {
    font-size: 0.8rem;
    line-height: 1.25;
  }

  .stat-value {
    font-size: 1.05rem;
    max-width: 100%;
  }


  /* ================= CONTROLS ================= */

  .payment-controls-card {
    margin-bottom: 1.1rem;
    border-radius: 14px;
  }

  .payment-controls-body {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto;
    align-items: center;
    padding: 1rem 1.15rem;
    gap: 0.75rem;
  }

  .payment-search-box {
    width: 100%;
    min-width: 0;
  }

  .payment-search-input {
    width: 100%;
    box-sizing: border-box;
    padding: 0.7rem 0.85rem 0.7rem 2.4rem;
    font-size: 0.88rem;
  }

  .payment-filter-dropdown {
    width: auto;
  }

  .payment-filter-select {
    min-width: 135px;
    padding: 0.7rem 0.85rem;
    font-size: 0.85rem;
  }

  .date-filter-controls {
    width: auto;
  }

  .filter-toggle-btn {
    white-space: nowrap;
    padding: 0.7rem 0.85rem;
    font-size: 0.82rem;
  }


  /* ================= DATE FILTER ================= */

  .date-filters-row {
    display: grid;
    grid-template-columns: 1fr 1fr auto;
    align-items: end;
    gap: 0.75rem;
    padding: 0.9rem;
    margin-top: 0.75rem;
  }

  .date-input {
    width: 100%;
    box-sizing: border-box;
    padding: 0.65rem;
    font-size: 0.8rem;
  }

  .date-actions {
    flex-wrap: wrap;
  }

  .apply-filter-btn,
  .clear-filter-btn {
    padding: 0.65rem 0.8rem;
    font-size: 0.8rem;
  }


  /* ================= TABLE ================= */

  .payment-table-card {
    border-radius: 14px;
  }

  .payment-table-header {
    padding: 1.1rem 1.25rem;
  }

  .payment-table-header h3 {
    font-size: 1.1rem;
    gap: 0.55rem;
  }

  .payment-record-count {
    font-size: 0.75rem;
    padding: 0.25rem 0.65rem;
  }

  .payment-table {
    min-width: 850px;
  }

  .payment-table th {
    padding: 13px 15px;
    font-size: 10px;
  }

  .payment-table td {
    padding: 14px 15px;
  }


  /* ================= RECEIPTS ================= */

  .receipt-dropdown-btn {
    padding: 0.5rem 0.75rem;
    font-size: 0.75rem;
  }

  .receipt-count-badge {
    min-width: 20px;
    height: 20px;
    font-size: 0.65rem;
  }


  /* =====================================================
     PAGINATION - TABLET
     ===================================================== */

  .payment-pagination {
    width: 100%;
    box-sizing: border-box;

    display: flex;
    align-items: center;
    justify-content: center;

    padding: 0.75rem 0.5rem;

    gap: 0.25rem;

    overflow: hidden;
  }

  .payment-page-numbers {
    display: flex;
    align-items: center;
    justify-content: center;

    gap: 0.15rem;

    flex-wrap: nowrap;
    flex-shrink: 0;
  }

  .payment-pagination .payment-page-btn {
    width: 28px !important;
    height: 28px !important;
    min-width: 28px !important;

    padding: 0 !important;
    margin: 0 !important;

    border-radius: 6px;

    font-size: 0.68rem;

    flex: 0 0 28px;
  }
}


/* =========================================================
   MOBILE
   0px - 768px
   ========================================================= */

@media (max-width: 768px) {

  .payment-history-container {
    padding: 0.7rem;
  }


  /* ================= HEADER ================= */

  .payment-history-header {
    padding: 1rem;
    margin-bottom: 0.9rem;

    flex-direction: column;
    align-items: stretch;

    gap: 0.85rem;

    border-radius: 14px;
  }

  .payment-history-header > div:first-child {
    width: 100%;
    min-width: 0;
  }

  .payment-history-header h1 {
    font-size: 1.35rem;
    line-height: 1.2;
    gap: 0.55rem;
  }

  .payment-history-header h1 svg {
    flex-shrink: 0;
    font-size: 1.25rem;
  }

  .payment-history-header p {
    margin-top: 0.4rem;
    font-size: 0.8rem;
    line-height: 1.45;
  }

  .payment-history-header > div:last-child {
    width: 100%;

    display: grid !important;
    grid-template-columns: 1fr 1fr;

    gap: 0.55rem !important;
  }

  .payment-history-header .payment-action-btn {
    width: 100%;
    min-height: 40px;

    padding: 0.55rem 0.65rem;

    justify-content: center;
    font-size: 0.78rem;
  }


  /* ================= SUMMARY ================= */

  .summary-grid {
    width: 100%;

    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));

    gap: 0.65rem;
    margin-bottom: 0.9rem;
  }

  .stat-card {
    width: 100%;
    min-width: 0;

    padding: 0.75rem;

    box-sizing: border-box;

    border-radius: 11px;
    gap: 0.6rem;
  }

  .stat-icon {
    width: 40px;
    height: 40px;
    min-width: 40px;

    border-radius: 9px;
    font-size: 0.9rem;
  }

  .stat-content {
    flex: 1;
    min-width: 0;
  }

  .stat-label {
    font-size: 0.76rem;
    line-height: 1.2;
    margin-bottom: 0.25rem;
  }

  .stat-value {
    width: 100%;

    font-size: 1rem;
    line-height: 1.2;

    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }


  /* ================= CONTROLS ================= */

  .payment-controls-card {
    width: 100%;
    margin-bottom: 0.9rem;

    border-radius: 14px;
    box-sizing: border-box;
  }

  .payment-controls-body {
    width: 100%;

    display: flex;
    flex-direction: column;
    align-items: stretch;

    padding: 0.9rem;
    gap: 0.7rem;

    box-sizing: border-box;
  }


  /* ================= SEARCH ================= */

  .payment-search-box {
    width: 100%;
    min-width: 0;
    flex: none;
    box-sizing: border-box;
  }

  .payment-search-input {
    width: 100%;
    height: 44px;

    box-sizing: border-box;

    padding: 0.65rem 0.75rem 0.65rem 2.35rem;

    font-size: 0.82rem;
    border-radius: 10px;
  }

  .payment-search-icon {
    left: 0.85rem;
    font-size: 0.9rem;
  }


  /* ================= STATUS FILTER ================= */

  .payment-filter-dropdown {
    width: 100%;
  }

  .payment-filter-select {
    width: 100%;
    height: 44px;

    box-sizing: border-box;

    padding: 0.65rem 0.8rem;

    font-size: 0.82rem;
    border-radius: 10px;
  }


  /* ================= DATE FILTER ================= */

  .date-filter-controls {
    width: 100%;
  }

  .filter-toggle-btn {
    width: 100%;
    min-height: 44px;

    justify-content: center;

    padding: 0.65rem 0.8rem;

    font-size: 0.8rem;
    border-radius: 9px;
  }


  /* ================= DATE RANGE ================= */

  .date-filters-row {
    width: 100%;

    display: flex;
    flex-direction: column;
    align-items: stretch;

    gap: 0.75rem;

    padding: 0.85rem;
    margin-top: 0;

    box-sizing: border-box;
  }

  .date-input-group {
    width: 100%;
  }

  .date-label {
    font-size: 0.78rem;
  }

  .date-input {
    width: 100%;
    height: 42px;

    box-sizing: border-box;

    padding: 0.6rem;

    font-size: 0.8rem;
  }

  .date-actions {
    width: 100%;

    display: grid;
    grid-template-columns: 1fr 1fr;

    gap: 0.55rem;

    margin-top: 0 !important;
  }

  .apply-filter-btn,
  .clear-filter-btn {
    width: 100%;
    min-height: 42px;

    justify-content: center;

    padding: 0.6rem;

    font-size: 0.78rem;
  }


  /* ================= TABLE ================= */

  .payment-table-card {
    width: 100%;

    border-radius: 14px;
    overflow: hidden;
  }

  .payment-table-header {
    padding: 0.9rem 1rem;
  }

  .payment-table-header h3 {
    font-size: 0.95rem;
    line-height: 1.3;
    gap: 0.45rem;
  }

  .payment-record-count {
    flex-shrink: 0;

    font-size: 0.68rem;
    padding: 0.22rem 0.55rem;
  }

  .payment-table-container {
    width: 100%;

    overflow-x: auto;

    -webkit-overflow-scrolling: touch;
  }

  .payment-table {
    min-width: 850px;
  }

  .payment-table th {
    padding: 12px 13px;
    font-size: 9px;
    letter-spacing: 0.7px;
  }

  .payment-table td {
    padding: 13px;
    font-size: 12px;
  }

  .payment-student-name {
    font-size: 13px;
  }

  .payment-student-email {
    font-size: 11px;
  }

  .payment-course-badge {
    padding: 6px 10px;
    font-size: 10px;
  }

  .payment-status-badge {
    padding: 6px 10px;
    font-size: 10px;
  }

  .payment-action-btn {
    padding: 8px 11px;
    font-size: 11px;
  }


  /* ================= RECEIPTS ================= */

  .receipt-dropdown-btn {
    padding: 0.5rem 0.65rem;
    font-size: 0.75rem;
    gap: 0.4rem;
  }

  .receipt-count-badge {
    min-width: 20px;
    height: 20px;
    font-size: 0.65rem;
  }


  /* =====================================================
     PAGINATION - MOBILE
     ===================================================== */

  .payment-pagination {
    width: 100%;
    max-width: 100%;

    box-sizing: border-box;

    display: flex;
    align-items: center;
    justify-content: center;

    padding: 0.65rem 0.25rem;

    gap: 0.12rem;

    overflow: hidden;
  }

  .payment-page-numbers {
    display: flex;
    align-items: center;
    justify-content: center;

    gap: 0.1rem;

    flex-wrap: nowrap;
    flex-shrink: 0;

    min-width: 0;
  }

  .payment-pagination .payment-page-btn {
    width: 25px !important;
    height: 25px !important;
    min-width: 25px !important;

    padding: 0 !important;
    margin: 0 !important;

    border-radius: 5px;

    font-size: 0.6rem;

    flex: 0 0 25px;
  }
}


/* =========================================================
   SMALL MOBILE
   0px - 480px
   ========================================================= */

@media (max-width: 480px) {

  .payment-history-container {
    padding: 0.55rem;
  }


  /* ================= HEADER ================= */

  .payment-history-header {
    padding: 0.85rem;
    border-radius: 12px;
  }

  .payment-history-header h1 {
    font-size: 1.15rem;
  }

  .payment-history-header h1 svg {
    font-size: 1.05rem;
  }

  .payment-history-header p {
    font-size: 0.72rem;
  }

  .payment-history-header > div:last-child {
    grid-template-columns: 1fr 1fr;
    gap: 0.45rem !important;
  }

  .payment-history-header .payment-action-btn {
    min-height: 38px;
    padding: 0.5rem 0.4rem;
    font-size: 0.7rem;
  }


  /* ================= SUMMARY ================= */

  .summary-grid {
    gap: 0.5rem;
  }

  .stat-card {
    padding: 0.65rem;
    gap: 0.45rem;
    border-radius: 10px;
  }

  .stat-icon {
    width: 36px;
    height: 36px;
    min-width: 36px;

    border-radius: 8px;
    font-size: 0.8rem;
  }

  .stat-label {
    font-size: 0.68rem;
  }

  .stat-value {
    font-size: 0.9rem;
  }


  /* ================= CONTROLS ================= */

  .payment-controls-body {
    padding: 0.75rem;
    gap: 0.6rem;
  }

  .payment-search-input,
  .payment-filter-select,
  .filter-toggle-btn {
    height: 41px;
    min-height: 41px;
    font-size: 0.74rem;
  }

  .payment-search-input {
    padding-left: 2.2rem;
  }

  .payment-search-icon {
    left: 0.75rem;
  }


  /* ================= DATE FILTER ================= */

  .date-filters-row {
    padding: 0.75rem;
    gap: 0.65rem;
  }

  .date-actions {
    grid-template-columns: 1fr;
  }


  /* ================= TABLE HEADER ================= */

  .payment-table-header {
    padding: 0.8rem;
  }

  .payment-table-header h3 {
    font-size: 0.85rem;
  }

  .payment-record-count {
    font-size: 0.62rem;
  }


  /* =====================================================
     PAGINATION - SMALL MOBILE
     ===================================================== */

  .payment-pagination {
    padding: 0.5rem 0.15rem;
    gap: 0.08rem;
  }

  .payment-page-numbers {
    gap: 0.06rem;
  }

  .payment-pagination .payment-page-btn {
    width: 22px !important;
    height: 22px !important;
    min-width: 22px !important;

    padding: 0 !important;
    margin: 0 !important;

    border-radius: 4px;

    font-size: 0.55rem;

    flex: 0 0 22px;
  }
}

/* =========================================
   PAYMENT HISTORY — ACTION BUTTONS
   ========================================= */

.payment-history-container .receipt-dropdown-btn,
.payment-history-container .standard-action-btn.report-btn {
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  gap: 8px !important;
  min-height: 40px;
  width: auto !important;
  padding: 9px 14px !important;
  border: 1px solid rgba(255, 255, 255, 0.16) !important;
  border-radius: 9px !important;
  color: #fff !important;
  font-family: inherit;
  font-size: 13px !important;
  font-weight: 600 !important;
  line-height: 1.2;
  white-space: nowrap;
  cursor: pointer;
  box-shadow: 0 2px 5px rgba(15, 58, 74, 0.12) !important;
  transition:
    background 0.2s ease,
    border-color 0.2s ease,
    box-shadow 0.2s ease,
    transform 0.2s ease !important;
}

/* Receipts button */
.payment-history-container .receipt-dropdown-btn {
  background: #2458a6 !important;
  border-color: #2458a6 !important;
}

.payment-history-container .receipt-dropdown-btn:hover {
  background: #1d4789 !important;
  border-color: #1d4789 !important;
  box-shadow: 0 4px 10px rgba(36, 88, 166, 0.22) !important;
  transform: translateY(-1px);
}

.payment-history-container .receipt-dropdown-btn:focus-visible,
.payment-history-container .standard-action-btn.report-btn:focus-visible {
  outline: 3px solid rgba(56, 189, 248, 0.45);
  outline-offset: 2px;
}

.payment-history-container .receipt-icon {
  font-size: 14px;
}

.payment-history-container .receipt-count-badge {
  min-width: 22px;
  height: 22px;
  padding: 0 6px;
  border-radius: 7px;
  background: rgba(255, 255, 255, 0.18);
  color: #fff;
  font-size: 11px;
  box-shadow: none;
}

.payment-history-container .dropdown-arrow {
  margin-left: 2px;
  font-size: 11px;
}

/* Report button */
.payment-history-container .standard-action-btn.report-btn {
  background: #0e5965 !important;
  border-color: #0e5965 !important;
  box-shadow: 0 2px 5px rgba(14, 89, 101, 0.15) !important;
}

.payment-history-container .standard-action-btn.report-btn:hover {
  background: #094650 !important;
  border-color: #094650 !important;
  box-shadow: 0 4px 10px rgba(14, 89, 101, 0.22) !important;
  transform: translateY(-1px);
}

/* Keep both actions aligned and spaced */
.payment-history-container .standard-table-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: nowrap;
}

.payment-history-container .receipt-dropdown-wrapper {
  display: inline-flex;
  align-items: center;
  position: relative;
}

.payment-history-container .receipt-dropdown-wrapper.active {
  z-index: 10001;
}

/* =========================================
   RECEIPT DROPDOWN MENU
   ========================================= */

.payment-history-container .receipt-dropdown-menu {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  width: 320px;
  min-width: 280px;
  max-width: min(320px, calc(100vw - 32px));
  padding: 5px;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 13px;
  box-shadow:
    0 8px 20px rgba(15, 42, 65, 0.10),
    0 2px 6px rgba(15, 42, 65, 0.05);
  overflow: hidden;
  transform-origin: top right;
  animation: receiptMenuEnter 0.18s ease-out;
  z-index: 100000;
}

@keyframes receiptMenuEnter {
  from {
    opacity: 0;
    transform: translateY(-5px) scale(0.985);
  }

to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

.payment-history-container .dropdown-header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  margin: -5px -5px 5px;
  background: #f0f5f8;
  color: #0e3746;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
}
  border-bottom: 1px solid #e2e8f0;
  font-size: 13px;
  font-weight: 700;
}

.payment-history-container .dropdown-icon {
  font-size: 15px;
  color: #2458a6;
}

.payment-history-container .dropdown-divider {
  display: none;
}

/* Each receipt */
.payment-history-container .dropdown-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  margin: 2px 0;
  color: #334155;
  text-decoration: none;
  border: 1px solid transparent;
  border-left: 3px solid transparent;
  border-radius: 8px;
  transition:
    background 0.18s ease,
    border-color 0.18s ease;
}

.payment-history-container .dropdown-item:not(:last-child) {
  border-bottom: 1px solid #edf1f5;
}

.payment-history-container .dropdown-item:hover {
  background: #f1f6fb;
  border-left-color: #2458a6;
}

.payment-history-container .dropdown-item-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  flex: 0 0 36px;
  border-radius: 9px;
  background: #e8f0fa;
  color: #2458a6;
  font-size: 14px;
}

.payment-history-container .dropdown-item-content {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.payment-history-container .dropdown-item-name {
  color: #183b50;
  font-size: 13px;
  font-weight: 650;
  line-height: 1.35;
}

.payment-history-container .dropdown-item-date {
  color: #718096;
  font-size: 11px;
  line-height: 1.4;
}

.payment-history-container .dropdown-item-amount {
  flex-shrink: 0;
  color: #15803d;
  font-size: 13px;
  font-weight: 700;
  white-space: nowrap;
}

.payment-history-container .dropdown-item-arrow {
  flex-shrink: 0;
  color: #94a3b8;
  font-size: 11px;
  transition: transform 0.18s ease, color 0.18s ease;
}

.payment-history-container .dropdown-item:hover .dropdown-item-arrow {
  color: #2458a6;
  transform: translateX(2px);
}

.payment-history-container .no-receipts-text {
  color: #718096;
  font-size: 12px;
  font-style: normal;
}

/* Smaller screens */
@media (max-width: 768px) {
  .payment-history-container .receipt-dropdown-menu {
    position: fixed !important;
    top: 50% !important;
    right: 16px !important;
    left: 16px !important;
    width: auto !important;
    min-width: 0 !important;
    max-width: none !important;
    max-height: 75vh;
    overflow-y: auto;
    transform: translateY(-50%);
    border-radius: 12px;
  }

.payment-history-container .standard-table-actions {
    gap: 6px;
  }

.payment-history-container .receipt-dropdown-btn,
  .payment-history-container .standard-action-btn.report-btn {
    min-height: 36px;
    padding: 8px 10px !important;
    font-size: 12px !important;
  }
}

.payment-history-container .standard-page-header-actions,
.payment-history-container .payment-history-header-actions {
display: flex;
align-items: center;
justify-content: flex-end;
flex-wrap: wrap;
gap: 10px;
}

.payment-history-container .payment-history-refresh {
min-height: 42px;
padding: 0 16px;
border: 1px solid rgba(255, 255, 255, 0.35);
border-radius: 9px;
background: rgba(255, 255, 255, 0.12);
color: #fff;
display: inline-flex;
align-items: center;
justify-content: center;
gap: 8px;
font: inherit;
font-size: 14px;
font-weight: 600;
cursor: pointer;
transition: background 0.2s ease, transform 0.2s ease;
}

.payment-history-container .payment-history-refresh:hover {
background: rgba(255, 255, 255, 0.2);
transform: translateY(-1px);
}

.payment-history-container .payment-history-refresh:focus-visible,
.payment-history-container .filter-toggle-btn:focus-visible,
.payment-history-container .apply-filter-btn:focus-visible,
.payment-history-container .clear-filter-btn:focus-visible {
outline: 3px solid rgba(61, 181, 230, 0.4);
outline-offset: 2px;
}

.payment-history-container .summary-grid {
grid-template-columns: repeat(4, minmax(0, 1fr));
gap: 14px;
margin-bottom: 16px;
}

.payment-history-container .stat-card {
min-height: 96px;
padding: 16px;
gap: 13px;
border: 1px solid #e4ebef;
border-left: 3px solid #0f5360;
border-radius: 13px;
box-shadow: 0 4px 14px rgba(15, 58, 74, 0.06);
}

.payment-history-container .stat-card.collected {
border-left-color: #16804a;
}

.payment-history-container .stat-card.partial {
border-left-color: #d49114;
}

.payment-history-container .stat-card.due {
border-left-color: #c74343;
}

.payment-history-container .stat-card:hover {
transform: translateY(-2px);
box-shadow: 0 7px 18px rgba(15, 58, 74, 0.1);
}

.payment-history-container .stat-icon {
width: 42px;
height: 42px;
border-radius: 11px;
font-size: 1rem;
}

.payment-history-container .stat-label {
color: #60737c;
font-size: 0.8rem;
font-weight: 600;
line-height: 1.35;
}

.payment-history-container .stat-value {
color: #153f4d;
font-size: clamp(1.05rem, 1.5vw, 1.35rem);
font-weight: 700;
line-height: 1.3;
}

.payment-history-container .payment-controls-card {
margin-bottom: 16px;
border: 1px solid #e4ebef;
border-radius: 13px;
box-shadow: 0 4px 14px rgba(15, 58, 74, 0.06);
}

.payment-history-container .payment-controls-body {
display: grid;
grid-template-columns: minmax(240px, 1fr) minmax(150px, 190px) auto;
align-items: center;
gap: 12px;
padding: 16px;
}

.payment-history-container .payment-search-box,
.payment-history-container .payment-filter-dropdown {
width: 100%;
min-width: 0;
}

.payment-history-container .payment-search-input,
.payment-history-container .payment-filter-select {
box-sizing: border-box;
width: 100%;
min-height: 42px;
padding-top: 9px;
padding-bottom: 9px;
border: 1px solid #d6e0e4;
border-radius: 9px;
background: #fff;
color: #294652;
font-size: 0.88rem;
}

.payment-history-container .payment-search-input {
padding-left: 40px;
}

.payment-history-container .payment-search-icon {
left: 14px;
color: #67818b;
font-size: 0.9rem;
}

.payment-history-container .payment-search-input:focus,
.payment-history-container .payment-filter-select:focus {
border-color: #1a6875;
box-shadow: 0 0 0 3px rgba(26, 104, 117, 0.12);
}

.payment-history-container .date-filter-controls {
justify-content: flex-end;
}

.payment-history-container .filter-toggle-btn,
.payment-history-container .apply-filter-btn,
.payment-history-container .clear-filter-btn {
min-height: 42px;
padding: 0 14px;
border-radius: 9px;
font-size: 0.85rem;
font-weight: 600;
}

.payment-history-container .filter-toggle-btn {
background: linear-gradient(135deg, #1a4b6d 0%, #0f3a4a 100%);
}

.payment-history-container .date-filters-row {
align-items: flex-end;
flex-wrap: wrap;
gap: 12px;
margin: 0 16px 16px;
padding: 14px;
background: #f7fafb;
border-color: #e4ebef;
border-radius: 10px;
}

.payment-history-container .date-input-group {
flex: 1 1 180px;
min-width: 0;
}

.payment-history-container .date-input {
box-sizing: border-box;
width: 100%;
min-height: 40px;
border: 1px solid #d6e0e4;
border-radius: 8px;
}

.payment-history-container .date-actions {
display: flex;
flex-wrap: wrap;
gap: 8px;
}

.payment-history-container .payment-history-list {
border: 1px solid #e4ebef;
border-radius: 13px;
box-shadow: 0 4px 16px rgba(15, 58, 74, 0.07);
}

.payment-history-container .payment-history-list .standard-list-header {
padding: 14px 18px;
}

.payment-history-container .payment-history-list .standard-table-container {
overflow-x: auto;
-webkit-overflow-scrolling: touch;
}

.payment-history-container .payment-history-list .standard-table {
min-width: 1120px;
}

.payment-history-container .payment-history-list .standard-table thead th {
padding: 13px 15px;
letter-spacing: 0.04em;
}

.payment-history-container .payment-history-list .standard-table tbody td {
padding: 13px 15px;
line-height: 1.45;
}

.payment-history-container .payment-history-list .standard-table tbody tr:nth-child(even) {
background: #f8fbfc;
}

.payment-history-container .payment-history-list .standard-table tbody tr:hover {
background: #eef7f8;
}

.payment-history-container .payment-student-info {
gap: 4px;
}

.payment-history-container .payment-student-name {
color: #173f4c;
font-size: 0.86rem;
line-height: 1.35;
}

.payment-history-container .payment-student-email {
font-size: 0.76rem;
overflow-wrap: anywhere;
}

.payment-history-container .payment-course-badge {
padding: 6px 10px;
border-radius: 8px;
font-size: 0.74rem;
box-shadow: none;
}

.payment-history-container .payment-amount-cell {
font-size: 0.82rem;
white-space: nowrap;
}

.payment-history-container .payment-status-badge {
padding: 6px 10px;
border-radius: 7px;
font-size: 0.7rem;
letter-spacing: 0.02em;
white-space: nowrap;
box-shadow: none;
}

.payment-history-container .receipt-dropdown-btn {
min-height: 36px;
padding: 7px 10px !important;
border-radius: 8px !important;
font-size: 0.76rem !important;
}

.payment-history-container .receipt-count-badge {
min-width: 19px;
height: 19px;
}

.payment-history-container .standard-action-btn.report-btn {
min-height: 36px;
padding: 7px 10px !important;
border-radius: 8px !important;
font-size: 0.76rem !important;
}

.payment-history-container .erp-pagination {
justify-content: center;
margin: 14px 0 0 !important;
border-color: #e4ebef;
border-radius: 11px;
background: #fff;
}

@media (max-width: 900px) {
.payment-history-container .summary-grid {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.payment-history-container .payment-controls-body {
  grid-template-columns: minmax(0, 1fr) minmax(150px, 0.55fr);
}

.payment-history-container .date-filter-controls {
  grid-column: 1 / -1;
  justify-content: flex-start;
}
}

@media (max-width: 600px) {
.payment-history-container {
  padding: 0.85rem;
}

.payment-history-container .standard-page-header-actions {
  width: 100%;
  justify-content: flex-start;
  gap: 8px;
}

.payment-history-container .payment-history-header-actions {
  width: 100%;
  justify-content: flex-start;
}

.payment-history-container .payment-history-refresh {
  min-height: 40px;
  padding: 0 12px;
  font-size: 0.82rem;
}

.payment-history-container .summary-grid {
  grid-template-columns: 1fr;
  gap: 10px;
}

.payment-history-container .stat-card {
  min-height: 82px;
  padding: 12px;
}

.payment-history-container .payment-controls-body {
  grid-template-columns: minmax(0, 1fr);
  padding: 12px;
  gap: 10px;
}

.payment-history-container .date-filter-controls {
  grid-column: auto;
  justify-content: stretch;
}

.payment-history-container .filter-toggle-btn {
  width: 100%;
  justify-content: center;
}

.payment-history-container .date-filters-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  margin: 0 12px 12px;
}

.payment-history-container .date-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
}

.payment-history-container .payment-history-list .standard-list-header {
  align-items: flex-start;
  padding: 12px;
}

.payment-history-container .payment-history-list .standard-table {
  min-width: 1040px;
}
}

    `}</style>

      {/* ================= BREADCRUMB ================= */}
      <Breadcrumb
        items={[
          {
            label: "Dashboard",
            path: user?.role === "ACCOUNTANT" ? "/dashboard/accountant" : "/dashboard"
          },
          { label: "Reports & Analytics", },
          { label: "Payment History" },
        ]}
      />

      {/* ================= PAGE HEADER ================= */}
      <PageHeader
        icon={FaFileInvoiceDollar}
        title="Payment History"
        subtitle="View and manage all student fee payment records"
        actions={
          <div className="payment-history-header-actions">
            <button
              type="button"
              className="payment-history-refresh"
              onClick={() => setShouldFetch(true)}
              title="Refresh payment history"
            >
              <FaSyncAlt />
              Refresh
            </button>

            <ExportButtons
              title="Payment History Report"
              columns={exportColumns}
              data={getExportData()}
              filename={`payment_history_${new Date().toISOString().split("T")[0]}`}
              showCSV
              showPDF={false}
              showExcel
              
            />
          </div>
        }
      />


      {/* ================= SUMMARY CARDS ================= */}
      <div className="summary-grid">
        <div className="stat-card collected">
          <div className="stat-icon">
            <FaMoneyBillWave />
          </div>
          <div className="stat-content">
            <div className="stat-label">Total Collected</div>
            <div className="stat-value">
              {formatCurrency(summaryStats.totalCollected)}
            </div>
          </div>
        </div>

        <div className="stat-card paid">
          <div className="stat-icon">
            <FaCheckCircle />
          </div>
          <div className="stat-content">
            <div className="stat-label">Fully Paid</div>
            <div className="stat-value">
              {summaryStats.paidCount}
            </div>
          </div>
        </div>

        <div className="stat-card partial">
          <div className="stat-icon">
            <FaClock />
          </div>
          <div className="stat-content">
            <div className="stat-label">Partial Payment</div>
            <div className="stat-value">
              {summaryStats.partialCount}
            </div>
          </div>
        </div>

        <div className="stat-card due">
          <div className="stat-icon">
            <FaTimesCircle />
          </div>
          <div className="stat-content">
            <div className="stat-label">Payment Due</div>
            <div className="stat-value">{summaryStats.dueCount}</div>
          </div>
        </div>
      </div>

      {/* ================= CONTROLS ================= */}
      <div className="payment-controls-card">
        <div className="payment-controls-body">
          <div className="payment-search-box">
            <FaSearch className="payment-search-icon" />
            <input
              type="text"
              placeholder="Search by student name or course..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="payment-search-input"
            />
          </div>

          <div className="payment-filter-dropdown">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="payment-filter-select"
            >
              <option value="">All Status</option>
              <option value="PAID">Paid</option>
              <option value="PARTIAL">Partial</option>
              <option value="DUE">Due</option>
            </select>
          </div>

          <div className="date-filter-controls">
            <button
              className={`filter-toggle-btn ${showDateFilters ? 'active' : ''}`}
              onClick={() => setShowDateFilters(!showDateFilters)}
            >
              <FaFilter />
              {showDateFilters ? 'Hide Date Filters' : 'Show Date Filters'}
            </button>
          </div>
        </div>

        {/* Date Range Filters */}
        {showDateFilters && (
          <div
            className="date-filters-row animate-fade-in"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <div className="date-input-group">
              <label className="date-label">Start Date:</label>
              <input
                type="date"
                className="date-input"
                style={{
                  pointerEvents: 'auto',
                  zIndex: 10
                }}
                value={startDate}
                onChange={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setStartDate(e.target.value);
                }}
                onClick={(e) => {
                  e.stopPropagation();
                }}
                onFocus={(e) => {
                  e.stopPropagation();
                }}
                onBlur={(e) => {
                  e.stopPropagation();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                  }
                }}
                onMouseDown={(e) => {
                  e.stopPropagation();
                }}
              />
            </div>
            <div className="date-input-group">
              <label className="date-label">End Date:</label>
              <input
                type="date"
                className="date-input"
                style={{
                  pointerEvents: 'auto',
                  zIndex: 10
                }}
                value={endDate}
                onChange={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setEndDate(e.target.value);
                }}
                onClick={(e) => {
                  e.stopPropagation();
                }}
                onFocus={(e) => {
                  e.stopPropagation();
                }}
                onBlur={(e) => {
                  e.stopPropagation();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                  }
                }}
                onMouseDown={(e) => {
                  e.stopPropagation();
                }}
              />
            </div>
            <div className="date-actions">
              <button
                className="apply-filter-btn"
                onClick={() => setShouldFetch(true)}
              >
                <FaSyncAlt /> Apply Filters
              </button>
              <button
                className="clear-filter-btn"
                onClick={() => {
                  setStartDate("");
                  setEndDate("");
                  setShouldFetch(true);
                }}
              >
                Clear
              </button>
            </div>
          </div>
        )}
      </div>

        {/* ================= STANDARD PAYMENT LIST ================= */}
        <StandardListView
          className="payment-history-list"
          title="Student Payment Records"
          icon={FaFileInvoiceDollar}
          count={filteredRecords.length}
          columns={columns}
          data={paginatedRecords}
          loading={false}
          emptyState={{
            icon: FaFileInvoiceDollar,

            title: "No Payment Records Found",

            description:
              searchQuery || statusFilter
                ? "No records match your search criteria. Try adjusting your filters."
                : "There are no payment records to display.",
          }}
          actions={tableActions}
        />

        {totalPages > 1 && (
          <div style={{ marginBottom: "8px" }}>
            <Pagination
              page={currentPage}
              totalPages={totalPages}
              setPage={setCurrentPage}
            />
          </div>
        )}
            </div>
          );
        }
