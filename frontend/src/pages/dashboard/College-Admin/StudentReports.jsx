import React, { useState, useContext, useRef, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { AuthContext } from "../../../auth/AuthContext";
import api from "../../../api/axios";
import Loading from "../../../components/Loading";
import ApiError from "../../../components/ApiError";
import Breadcrumb from "../../../components/Breadcrumb";
import PageHeader from "../../../components/PageHeader";
import {
  FaSearch,
  FaUser,
  FaArrowLeft,
  FaFileInvoiceDollar,
  FaMoneyBillWave,
  FaCalendarAlt,
} from "react-icons/fa";
import { showSuccess, showInfo, showWarning, showError } from "../../../utils/toast";
import { logger } from "../../../utils/logger";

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

export default function StudentReports() {
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();
  const [searchTerm, setSearchTerm] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const searchInputRef = useRef(null);
  const searchTimeoutRef = useRef(null);

  // Security check
  if (!user) {
    navigate("/login");
    return null;
  }

  if (user.role !== "COLLEGE_ADMIN" && user.role !== "ACCOUNTANT" && user.role !== "PRINCIPAL") {
    navigate("/dashboard");
    return null;
  }

  const handleSearch = async () => {
    if (!searchTerm.trim()) {
      showWarning("Please enter a search term");
      return;
    }

    performSearch(searchTerm.trim());
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      // Clear any pending search
      if (searchTimeoutRef.current) {
        clearTimeout(searchTimeoutRef.current);
      }
      // Use the current input value directly to avoid state update timing issues
      const currentValue = e.target.value.trim();
      if (currentValue) {
        performSearch(currentValue);
      } else {
        showWarning("Please enter a search term");
      }
    }
  };

  // Automatic search with debounce
  useEffect(() => {
    // Clear previous timeout
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
    }

    // Don't search if search term is too short
    if (searchTerm.trim().length < 2) {
      setSearchResults([]);
      setError(null);
      return;
    }

    // Set new timeout for debounced search
    searchTimeoutRef.current = setTimeout(() => {
      performSearch(searchTerm.trim());
    }, 500); // 500ms delay

    // Cleanup function
    return () => {
      if (searchTimeoutRef.current) {
        clearTimeout(searchTimeoutRef.current);
      }
    };
  }, [searchTerm]);

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (searchTimeoutRef.current) {
        clearTimeout(searchTimeoutRef.current);
      }
    };
  }, []);

  const performSearch = async (searchValue) => {
    try {
      setLoading(true);
      setError(null);

      // Search for students by name or email
      const response = await api.get(`/students/search?q=${encodeURIComponent(searchValue)}`);
      setSearchResults(response.data.students || []);

      if (response.data.students?.length === 0) {
        showInfo("No students found matching your search");
      }
    } catch (err) {
      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      logger.error("Student search error:", statusCode, errorCode);
      const errorMsg = err.response?.data?.message || "Failed to search students";
      setError({ message: errorMsg, statusCode, errorCode });
      const isAuthError =
        statusCode === 401 || (errorCode && AUTH_ERROR_CODES.has(errorCode));
      if (!isAuthError) {
        showError(errorMsg);
      }
    } finally {
      setLoading(false);
    }
  };

  const viewStudentReport = (studentId) => {
    navigate(`/college-admin/student-payment-report/${studentId}`);
  };

  return (
    <div className="student-reports-page" style={{ paddingTop: "0.5rem" }}>
      <style>{`
        .student-reports-page {
          min-height: 100vh;
          background: linear-gradient(180deg, #f0f4f8 0%, #f5f7fb 100%);
          padding: 1.5rem;
          font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        }

        .layout-wrapper:has(.student-reports-page),
        .layout-content:has(.student-reports-page) {
          overflow-x: clip;
          overflow-y: visible;
        }

        .student-reports-page .student-reports-sticky-header {
          position: sticky;
          top: var(--erp-navbar-height, 64px);
          z-index: 1010;
          background: linear-gradient(135deg, #0f3a4a 0%, #164e63 100%);
        }

        .search-section {
          background: #ffffff;
          border: 1px solid #dce6ef;
          border-radius: 14px;
          box-shadow: 0 2px 10px rgba(15, 58, 74, 0.06);
          padding: 20px;
          margin-bottom: 20px;
        }

        .search-section-heading {
          margin-bottom: 16px;
        }

        .search-section-heading h2 {
          margin: 0;
          color: #0e3746;
          font-size: 1.1rem;
          font-weight: 700;
        }

        .search-section-heading p {
          margin: 5px 0 0;
          color: #64748b;
          font-size: 0.875rem;
        }

        .search-form {
          margin-bottom: 10px;
        }

        .search-input-wrapper {
          position: relative;
          width: 100%;
        }

        .search-leading-icon {
          position: absolute;
          top: 50%;
          left: 15px;
          width: 18px;
          height: 18px;
          color: #0e5362;
          transform: translateY(-50%);
          pointer-events: none;
        }

        .search-input {
          box-sizing: border-box;
          width: 100%;
          min-height: 50px;
          padding: 12px 48px 12px 44px;
          border: 1px solid #d4e0e8;
          border-radius: 10px;
          color: #0e3746;
          font-size: 1rem;
          transition: border-color 180ms ease, box-shadow 180ms ease;
        }

        .search-input:focus {
          border-color: #22b8e6;
          outline: none;
          box-shadow: 0 0 0 3px rgba(34, 184, 230, 0.14);
        }

        .search-loading {
          position: absolute;
          right: 15px;
          top: 50%;
          transform: translateY(-50%);
          display: flex;
          align-items: center;
        }

        .search-spinner {
          width: 20px;
          height: 20px;
          border: 2px solid #dce6ef;
          border-top: 2px solid #0e5362;
          border-radius: 50%;
          animation: spin 1s linear infinite;
        }

        .search-hint {
          margin: 0;
          color: #64748b;
          font-size: 0.8125rem;
        }

        @keyframes spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }

.reports-header {
  position: relative;
  background: linear-gradient(135deg, #1a4b6d 0%, #0f3a4a 100%);
  min-height: -10vh;
  padding: 1.5rem 3rem;
  border-radius: 20px;
  margin-bottom: 2rem;
  color: white;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  box-shadow: 0 8px 24px rgba(15, 58, 74, 0.16);
  overflow: hidden;
}

.reports-header h1 {
  margin-right: 32rem;
  // margin-bottom: 0.6rem;
  font-size: 1.65rem;
  line-height: 1.15;
  font-weight: 750;
  letter-spacing: -0.02em;
}

.reports-header p {
  margin-right: 25rem;
  // margin: 0;
  max-width: 760px;
  font-size: 0.85rem;
  line-height: 1.6;
  font-weight: 400;
  opacity: 0.88;
}
        .results-section {
          background: white;
          border-radius: 16px;
          box-shadow: 0 4px 16px rgba(0, 0, 0, 0.08);
          overflow: hidden;
        }

        .results-header {
          padding: 1.5rem 2rem;
          background: linear-gradient(135deg, #f8f9fa 0%, #e9ecef 100%);
          border-bottom: 1px solid #e9ecef;
        }

        .results-title {
          margin: 0;
          font-size: 1.25rem;
          font-weight: 700;
          color: #1a4b6d;
          display: flex;
          align-items: center;
          gap: 0.75rem;
        }

        .student-card {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 1.5rem 2rem;
          border-bottom: 1px solid #f1f3f4;
          transition: background-color 0.3s ease;
        }

        .student-card:hover {
          background-color: #f8f9fa;
        }

        .student-card:last-child {
          border-bottom: none;
        }

        .student-info {
          display: flex;
          align-items: center;
          gap: 1rem;
        }

        .student-avatar {
          width: 50px;
          height: 50px;
          border-radius: 50%;
          background: linear-gradient(135deg, #1a4b6d 0%, #0f3a4a 100%);
          display: flex;
          align-items: center;
          justify-content: center;
          color: white;
          font-size: 1.25rem;
        }

        .student-details h3 {
          margin: 0 0 0.25rem 0;
          font-size: 1.1rem;
          font-weight: 600;
          color: #1a4b6d;
        }

        .student-details p {
          margin: 0;
          color: #6c757d;
          font-size: 0.9rem;
        }

        .student-meta {
          display: flex;
          gap: 1rem;
          margin-top: 0.5rem;
        }

        .student-meta-item {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          font-size: 0.85rem;
          color: #6c757d;
        }

        .view-report-btn {
          background: linear-gradient(135deg, #17a2b8 0%, #138496 100%);
          color: white;
          border: none;
          padding: 0.75rem 1.5rem;
          border-radius: 8px;
          font-weight: 600;
          cursor: pointer;
          display: flex;
          align-items: center;
          gap: 0.5rem;
          transition: all 0.3s ease;
        }

        .view-report-btn:hover {
          transform: translateY(-2px);
          box-shadow: 0 4px 15px rgba(23, 162, 184, 0.3);
        }

        .no-results {
          text-align: center;
          padding: 3rem 2rem;
          color: #6c757d;
        }

        .no-results-icon {
          font-size: 3rem;
          margin-bottom: 1rem;
          opacity: 0.5;
        }

        .initial-results-section {
          background: #ffffff;
          border: 1px solid #dce6ef;
          border-radius: 14px;
          box-shadow: 0 2px 10px rgba(15, 58, 74, 0.05);
        }

        .initial-search-state {
          padding: 28px 20px;
          color: #64748b;
        }

        .initial-search-icon {
          width: 60px;
          height: 60px;
          margin: 0 auto 14px;
          border-radius: 16px;
          background: #e4f2f5;
          color: #0e3746;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 24px;
        }

        .initial-search-state h3 {
          margin: 0;
          color: #0e3746;
          font-size: 1.125rem;
          font-weight: 700;
        }

        .initial-search-state p {
          max-width: 560px;
          margin: 8px auto 0;
          color: #64748b;
          font-size: 0.9rem;
          line-height: 1.55;
        }

        .initial-search-hint {
          display: block;
          margin-top: 12px;
          color: #94a3b8;
          font-size: 0.8125rem;
        }

.back-btn {
  position: absolute;
  top: 2.15rem;
  left: 1.75rem;

  background: rgba(255, 255, 255, 0.14);
  border: 1px solid rgba(255, 255, 255, 0.28);
  color: white;

  padding: 0.56rem 1.05rem;
  border-radius: 10px;

  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.55rem;

  font-size: 0.95rem;
  font-weight: 600;

  cursor: pointer;
  transition: all 0.2s ease;

  margin: 0;
  z-index: 2;
}

.back-btn:hover {
  background: rgba(255, 255, 255, 0.22);
  border-color: rgba(255, 255, 255, 0.42);
  transform: translateY(-1px);
}

        @media (max-width: 767.98px) {
          .student-reports-page .student-reports-sticky-header {
            top: var(--erp-navbar-height-mobile, 56px);
          }
        }

        @media (max-width: 768px) {
          .student-reports-page {
            padding: 1rem;
          }

          .search-section {
            padding: 16px;
          }

          .search-section-heading h2 {
            font-size: 1.05rem;
          }

          .initial-search-state {
            padding: 24px 16px;
          }

          .reports-header {
            padding: 1.5rem;
          }

          .reports-header h1 {
            font-size: 1.5rem;
          }

          .student-card {
            flex-direction: column;
            align-items: flex-start;
            gap: 1rem;
          }

          .student-info {
            width: 100%;
          }

          .view-report-btn {
            width: 100%;
            justify-content: center;
          }
        }
      `}</style>

      <Breadcrumb
        items={[
          { label: "Dashboard", path: user?.role === "ACCOUNTANT" ? "/dashboard/accountant" : "/dashboard" },
          { label: "Student Reports" },
        ]}
      />

     
{/* HEADER */}
<PageHeader
  className="student-reports-sticky-header"
  icon={FaFileInvoiceDollar}
  title="Student Payment Reports"
  subtitle="Search and access detailed payment reports for individual students"
  actions={
    <button
      type="button"
      onClick={() => navigate(-1)}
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
                  e.currentTarget.style.transform = "translateY(-1px)";
                  e.currentTarget.style.boxShadow =
                    "0 4px 10px rgba(20, 27, 41, 0.18)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.transform = "translateY(0)";
                  e.currentTarget.style.boxShadow = "none";
                }}
    >
      <FaArrowLeft />
      <span>Back</span>
    </button>
  }
/>

      {/* SEARCH SECTION */}
      <div className="search-section">
        <div className="search-section-heading">
          <h2>Find Student Payment Report</h2>
          <p>Search using a student's name or email address.</p>
        </div>
        <div className="search-form">
          <div className="search-input-wrapper">
            <FaSearch className="search-leading-icon" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="text"
              className="search-input"
              placeholder="Search by student name or email..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              onKeyDown={handleKeyDown}
            />
            {loading && (
              <div className="search-loading">
                <div className="search-spinner"></div>
              </div>
            )}
          </div>
        </div>
        <p className="search-hint">
          Enter at least 2 characters to search
        </p>
        {searchTerm.length > 0 && searchTerm.length < 2 && (
          <p className="search-tip" style={{ color: '#6c757d', fontSize: '0.875rem', marginTop: '0.5rem' }}>
            Type at least 2 characters to start searching...
          </p>
        )}
      </div>

      {/* RESULTS SECTION */}
      {searchResults.length > 0 && (
        <div className="results-section">
          <div className="results-header">
            <h2 className="results-title">
              <FaFileInvoiceDollar />
              Search Results ({searchResults.length})
            </h2>
          </div>

          {searchResults.map((student) => (
            <div key={student._id} className="student-card">
              <div className="student-info">
                <div className="student-avatar">
                  <FaUser />
                </div>
                <div className="student-details">
                  <h3>{student.fullName}</h3>
                  <p>{student.email}</p>
                  <div className="student-meta">
                    <div className="student-meta-item">
                      <FaFileInvoiceDollar />
                      {student.course_id?.name || 'N/A'}
                    </div>
                    <div className="student-meta-item">
                      <FaCalendarAlt />
                      Year: {student.admissionYear || 'N/A'}
                    </div>
                    <div className="student-meta-item">
                      <FaMoneyBillWave />
                      Status: {student.status || 'Active'}
                    </div>
                  </div>
                </div>
              </div>

              <button
                className="view-report-btn"
                onClick={() => viewStudentReport(student._id)}
              >
                <FaFileInvoiceDollar />
                View Payment Report
              </button>
            </div>
          ))}
        </div>
      )}

      {/* NO RESULTS */}
      {searchTerm && !loading && searchResults.length === 0 && searchTerm.length >= 2 && (
        <div className="results-section">
          <div className="no-results">
            <FaUser className="no-results-icon" />
            <h3>No Students Found</h3>
            <p>Try searching with a different name or email address.</p>
          </div>
        </div>
      )}

      {/* INITIAL STATE */}
      {!searchTerm && (
        <div className="results-section initial-results-section">
          <div className="no-results initial-search-state">
            <div className="initial-search-icon">
              <FaSearch />
            </div>
            <h3>Find a Student Report</h3>
            <p>Search for a student to view their fee payments, outstanding dues and transaction history.</p>
            <span className="initial-search-hint">Search results will appear here</span>
          </div>
        </div>
      )}

  

      {/* ERROR */}
      {error && !loading && (
        <ApiError
          title="Search Error"
          message={error.message}
          statusCode={error.statusCode}
          errorCode={error.errorCode}
          onRetry={handleSearch}
          onGoBack={() => navigate(-1)}
        />
      )}
    </div>
  );
}