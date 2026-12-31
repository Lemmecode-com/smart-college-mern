import React, { useContext, useEffect, useState, useRef, useMemo } from "react";
import PropTypes from "prop-types";
import { useNavigate, useParams } from "react-router-dom";
import { AuthContext } from "../../../auth/AuthContext";
import api from "../../../api/axios";
import {
  getMyResults,
  getMyConsolidatedResult,
  getChildResults,
  getChildConsolidatedResult,
} from "../../../api/results";
import Loading from "../../../components/Loading";
import Breadcrumb from "../../../components/Breadcrumb";
import PageHeader from "../../../components/PageHeader";
import ApiError from "../../../components/ApiError";
import { logger } from "../../../utils/logger";
import { toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import {
  FaFileAlt,
  FaSyncAlt,
  FaExclamationTriangle,
  FaGraduationCap,
  FaEye,
  FaDownload,
  FaSpinner,
  FaArrowLeft,
  FaLayerGroup,
  FaHistory,
  FaCheckCircle,
  FaTimesCircle,
  FaTimes,
  FaClock,
  FaChevronDown,
  FaChevronUp,
  FaClipboardList,
  FaCalendarAlt,
  FaBook,
} from "react-icons/fa";

// CSS Stylesheet
import "./StudentResults.css";

// Subcomponents (Modals & Cards)
import YearSemesterResultCards from "./components/results/YearSemesterResultCards";
import ResultStatementModal from "./components/results/ResultStatementModal";
import ConsolidatedStatementModal from "./components/results/ConsolidatedStatementModal";

// Formatters & Utilities
import {
  groupBacklogsBySubject,
  formatMark,
  formatSubjectType,
  getResultStatusLabel,
  getResultStatusTone,
  calculateBacklogSummary,
} from "../../../utils/resultFormatters.util";
import { formatDate } from "../../../utils/format";
import {
  deriveAcademicYearsForCourse,
  groupSemestersByYear,
  mapResultToStatement,
} from "../../../utils/resultStatementDataMapper";

const AUTH_ERROR_CODES = new Set([
  "TOKEN_MISSING",
  "TOKEN_EXPIRED",
  "INVALID_TOKEN",
  "TOKEN_BLACKLISTED",
  "TOKEN_INVALIDATED",
  "USER_NOT_FOUND",
  "ACCOUNT_DEACTIVATED",
  "UNAUTHORIZED",
  "STUDENT_NOT_FOUND",
]);

export default function StudentResults({ mode = "student" }) {
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();
  const { childId, studentId: paramStudentId } = useParams();
  const isParentView = mode === "parent";
  const targetStudentId = isParentView ? (childId || paramStudentId) : null;
  const loadTimeoutRef = useRef(null);

  const [results, setResults] = useState([]);
  const [allBacklogResults, setAllBacklogResults] = useState([]);
  const [studentProfile, setStudentProfile] = useState(null);
  const [selectedYear, setSelectedYear] = useState(null);
  const userSelectedYearRef = useRef(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [retryCount, setRetryCount] = useState(0);

  // Consolidated Course Result State
  const [consolidatedResult, setConsolidatedResult] = useState(null);
  const [consolidatedLoading, setConsolidatedLoading] = useState(true);
  const [consolidatedError, setConsolidatedError] = useState(null);

  // Statement Preview Modal State (Single Semester)
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [activeStatementData, setActiveStatementData] = useState(null);

  // Final Consolidated Statement Modal State (Full Course)
  const [finalStatementModalOpen, setFinalStatementModalOpen] = useState(false);
  const [finalStatementAutoDownload, setFinalStatementAutoDownload] = useState(false);

  // Authoritative course configuration from profile or published results
  const courseConfig = useMemo(() => {
    return (
      studentProfile?.course ||
      studentProfile?.student?.course_id ||
      results[0]?.course_id ||
      null
    );
  }, [studentProfile, results]);

  // Dynamically derived academic year filters matching the course duration
  const academicYears = useMemo(() => {
    return deriveAcademicYearsForCourse(courseConfig, results);
  }, [courseConfig, results]);

  // Derived in-memory models (called unconditionally at top of component)
  const groupedYears = useMemo(
    () => groupSemestersByYear(results, courseConfig),
    [results, courseConfig]
  );

  // Latest academic/curriculum year that contains at least one published semester result
  const latestPublishedYear = useMemo(() => {
    if (!Array.isArray(groupedYears) || groupedYears.length === 0) {
      return academicYears[0]?.yearNumber || 1;
    }
    const yearsWithResults = groupedYears
      .filter((g) => Array.isArray(g.semesters) && g.semesters.length > 0)
      .map((g) => g.yearNumber);

    return yearsWithResults.length > 0
      ? Math.max(...yearsWithResults)
      : academicYears[0]?.yearNumber || 1;
  }, [groupedYears, academicYears]);

  // Synchronize default selected year with latest published year when results load
  useEffect(() => {
    const validYearNumbers = new Set(academicYears.map((y) => y.yearNumber));
    if (!userSelectedYearRef.current) {
      setSelectedYear(latestPublishedYear);
    } else if (selectedYear !== null && !validYearNumbers.has(selectedYear)) {
      setSelectedYear(latestPublishedYear);
    }
  }, [latestPublishedYear, selectedYear, academicYears]);

  // Effective active year (fallback to latestPublishedYear if not explicitly set)
  const currentSelectedYear = selectedYear ?? latestPublishedYear;

  const handleSelectYear = (yearNumber) => {
    userSelectedYearRef.current = true;
    setSelectedYear(yearNumber);
  };

  const selectedYearObj = useMemo(
    () => academicYears.find((y) => y.yearNumber === currentSelectedYear),
    [academicYears, currentSelectedYear]
  );
  const selectedYearLabel = selectedYearObj ? selectedYearObj.label : `Year ${currentSelectedYear}`;

  const selectedYearGroup = useMemo(() => {
    return (
      groupedYears.find((g) => Number(g.yearNumber) === Number(currentSelectedYear)) || null
    );
  }, [groupedYears, currentSelectedYear]);

  const hasSelectedYearResults = Boolean(
    selectedYearGroup &&
      Array.isArray(selectedYearGroup.semesters) &&
      selectedYearGroup.semesters.length > 0
  );

  const groupedBacklogs = useMemo(
    () => groupBacklogsBySubject(allBacklogResults),
    [allBacklogResults]
  );

  // Fetch published results and profile metadata
  useEffect(() => {
    const hasAccess = isParentView
      ? user?.role === "PARENT_GUARDIAN" && Boolean(targetStudentId)
      : user?.role === "STUDENT";

    if (!user || !hasAccess) {
      setLoading(false);
      return;
    }

    let isMounted = true;

    if (loadTimeoutRef.current) {
      clearTimeout(loadTimeoutRef.current);
    }

    loadTimeoutRef.current = setTimeout(() => {
      logger.warn("Student results request timed out", {
        page: "StudentResults",
        role: user?.role,
      });
      setError({
        message: "Request timed out. Please check your connection and try again.",
        statusCode: 408,
        errorCode: undefined,
      });
      setLoading(false);
    }, 30000);

    const fetchResults = async () => {
      try {
        setLoading(true);
        setError(null);
        setConsolidatedLoading(true);
        setConsolidatedError(null);

        // Concurrently fetch authoritative results, profile metadata, and consolidated status
        const [resultsRes, profileRes, consolidatedRes] = await Promise.allSettled([
          isParentView ? getChildResults(targetStudentId) : getMyResults(),
          isParentView
            ? api.get(`/parent/student/${targetStudentId}/profile`)
            : api.get("/students/my-profile"),
          isParentView
            ? getChildConsolidatedResult(targetStudentId)
            : getMyConsolidatedResult(),
        ]);

        if (!isMounted) return;

        if (resultsRes.status === "fulfilled") {
          const data = resultsRes.value;
          const regularResults = Array.isArray(data)
            ? data
            : (data?.data || data?.regularResults || []);

          const rawBacklogs = Array.isArray(data?.backlogResults)
            ? data.backlogResults
            : Array.isArray(data?.data?.backlogResults)
              ? data.data.backlogResults
              : regularResults.flatMap((r) => r.backlogResults || []);

          setResults(regularResults);
          setAllBacklogResults(rawBacklogs);
        } else {
          throw resultsRes.reason;
        }

        if (profileRes.status === "fulfilled" && profileRes.value?.data) {
          if (isParentView) {
            const rawChild = profileRes.value.data?.data || profileRes.value.data;
            setStudentProfile({
              student: rawChild,
              course: rawChild?.course_id || null,
              college: rawChild?.college_id || null,
            });
          } else {
            setStudentProfile(profileRes.value.data);
          }
        }

        // Handle consolidated result evaluation (non-fatal if it fails)
        if (consolidatedRes.status === "fulfilled") {
          const cData = consolidatedRes.value?.data ?? consolidatedRes.value;
          setConsolidatedResult(cData);
          setConsolidatedError(null);
        } else {
          const cErr = consolidatedRes.reason;
          logger.warn("Consolidated academic result load failed (non-fatal):", {
            statusCode: cErr?.response?.status,
            errorCode: cErr?.response?.data?.code || cErr?.response?.data?.error?.code,
            message: cErr?.message,
          });
          setConsolidatedError({
            message:
              cErr?.response?.data?.message ||
              cErr?.message ||
              "Failed to load consolidated academic result.",
            statusCode: cErr?.response?.status,
            errorCode: cErr?.response?.data?.code || cErr?.response?.data?.error?.code,
          });
          setConsolidatedResult(null);
        }
        setConsolidatedLoading(false);

        if (loadTimeoutRef.current) {
          clearTimeout(loadTimeoutRef.current);
        }
      } catch (err) {
        if (!isMounted) return;
        if (loadTimeoutRef.current) {
          clearTimeout(loadTimeoutRef.current);
        }

        const statusCode = err.response?.status;
        const errorCode = err.response?.data?.code;
        const backendMessage = err.response?.data?.message;

        logger.error("Student results load error:", {
          statusCode,
          errorCode,
          backendMessage,
          page: "StudentResults",
          role: user?.role,
        });

        if (AUTH_ERROR_CODES.has(errorCode)) {
          return;
        }

        setError({
          message:
            backendMessage ||
            "Failed to load your examination results. Please try again later.",
          statusCode,
          errorCode,
        });

        toast.error("Failed to load results. Please try again.", {
          position: "top-right",
          autoClose: 5000,
          icon: <FaExclamationTriangle />,
        });
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    fetchResults();

    return () => {
      isMounted = false;
      if (loadTimeoutRef.current) {
        clearTimeout(loadTimeoutRef.current);
      }
    };
  }, [retryCount, user, isParentView, targetStudentId]);

  const handleRetry = () => {
    setRetryCount((prev) => prev + 1);
  };

  const handleRetryConsolidated = async () => {
    try {
      setConsolidatedLoading(true);
      setConsolidatedError(null);
      const res = isParentView
        ? await getChildConsolidatedResult(targetStudentId)
        : await getMyConsolidatedResult();
      const cData = res?.data ?? res;
      setConsolidatedResult(cData);
    } catch (err) {
      logger.warn("Consolidated result retry failed:", err);
      setConsolidatedError({
        message:
          err?.response?.data?.message ||
          err?.message ||
          "Failed to load consolidated academic result.",
        statusCode: err?.response?.status,
        errorCode: err?.response?.data?.code || err?.response?.data?.error?.code,
      });
    } finally {
      setConsolidatedLoading(false);
    }
  };

  const handleGoBack = () => {
    if (isParentView) {
      navigate(
        targetStudentId
          ? `/dashboard/parent/child/${targetStudentId}`
          : "/dashboard/parent/children"
      );
      return;
    }
    navigate("/student/dashboard");
  };

  // Preview Result handler: maps data to marksheet format and opens modal
  const handlePreviewResult = (semesterResult) => {
    const statement = mapResultToStatement(
      semesterResult,
      studentProfile,
      isParentView ? null : user
    );
    setActiveStatementData(statement);
    setPreviewModalOpen(true);
  };

  // Download PDF handler: opens modal with statement to trigger A4 generation
  const handleDownloadPdf = (semesterResult) => {
    const statement = mapResultToStatement(
      semesterResult,
      studentProfile,
      isParentView ? null : user
    );
    setActiveStatementData(statement);
    setPreviewModalOpen(true);
  };

  // Final Consolidated Statement Handlers
  const handlePreviewFinalResult = () => {
    setFinalStatementAutoDownload(false);
    setFinalStatementModalOpen(true);
  };

  const handleDownloadFinalPdf = () => {
    setFinalStatementAutoDownload(true);
    setFinalStatementModalOpen(true);
  };

  const finalStatementData = useMemo(() => {
    if (!consolidatedResult) return null;
    const cData = consolidatedResult?.data || consolidatedResult;
    const collegeData = studentProfile?.college || results[0]?.college_id || {};

    return {
      student: {
        name:
          cData.student?.fullName ||
          studentProfile?.student?.fullName ||
          (isParentView ? "Student" : user?.name) ||
          "Student",
        enrollmentNumber: cData.student?.enrollmentNumber || studentProfile?.student?.enrollmentNumber || "—",
        motherName: cData.student?.motherName || studentProfile?.student?.motherName || "—",
        fatherName: cData.student?.fatherName || studentProfile?.student?.fatherName || "—",
        status: cData.student?.status || studentProfile?.student?.status,
      },
      college: {
        name: collegeData.name || "COLLEGE / INSTITUTION NAME",
        code: collegeData.code || "",
        logo: collegeData.logo || null,
        address: collegeData.address || "",
      },
      course: {
        name: cData.course?.name || courseConfig?.name || "Course",
        code: cData.course?.code || courseConfig?.code || "",
        durationYears: cData.course?.durationYears ?? courseConfig?.durationYears ?? null,
        durationSemesters: cData.course?.durationSemesters ?? courseConfig?.durationSemesters ?? null,
        programLevel: cData.course?.programLevel || courseConfig?.programLevel || "UG",
      },
      semesters: cData.semesters || [],
      clearedBacklogs: cData.clearedBacklogs || [],
      grandTotalMarks: cData.grandTotalMarks,
      grandTotalMaxMarks: cData.grandTotalMaxMarks,
      aggregatePercentage: cData.aggregatePercentage,
      summary: cData.summary || {
        grandTotalMarks: cData.grandTotalMarks,
        grandTotalMaxMarks: cData.grandTotalMaxMarks,
        aggregatePercentage: cData.aggregatePercentage,
        overallResult: cData.isEligible ? "PASS" : "INCOMPLETE",
      },
    };
  }, [consolidatedResult, studentProfile, results, courseConfig, user, isParentView]);

  // Auth protection guard (rendered after all hooks have been declared)
  if (!user || (isParentView ? user.role !== "PARENT_GUARDIAN" : user.role !== "STUDENT")) {
    return null;
  }

  const studentName = studentProfile?.student?.fullName || "";
  const pageTitle = isParentView
    ? (studentName ? `${studentName}'s Results` : "Child Results")
    : "My Results";
  const breadcrumbItems = isParentView
    ? [
        { label: "Dashboard", path: "/dashboard/parent" },
        { label: "My Children", path: "/dashboard/parent/children" },
        ...(targetStudentId
          ? [{ label: studentName || "Child Profile", path: `/dashboard/parent/child/${targetStudentId}` }]
          : []),
        { label: "Results" },
      ]
    : [
        { label: "Dashboard", path: "/student/dashboard" },
        { label: "My Results" },
      ];

  // Loading State
  if (loading) {
    return (
      <div className="student-results-page" style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
        <Loading
          size="md"
          color="primary"
          text="Loading your results... Please wait while we retrieve your examination records."
        />
      </div>
    );
  }

  // Error State
  if (error) {
    return (
      <div className="student-results-page">
        <Breadcrumb items={breadcrumbItems} />
        <ApiError
          title="Results Loading Error"
          message={error.message}
          statusCode={error.statusCode}
          errorCode={error.errorCode}
          onRetry={handleRetry}
          onGoBack={handleGoBack}
          retryCount={retryCount}
          maxRetry={3}
        />
      </div>
    );
  }

  // Zero published results overall
  const hasNoResultsAtAll = results.length === 0 && allBacklogResults.length === 0;

  return (
    <div
      className="student-results-page"
      role="main"
      aria-label={pageTitle}
    >
      <Breadcrumb items={breadcrumbItems} />

      <PageHeader
        icon={FaFileAlt}
        title={pageTitle}
        subtitle="Academic Performance & Examination Records"
        actions={
          <div className="student-results-header-actions">
            <button
              type="button"
              className="student-results-refresh-btn"
              onClick={handleRetry}
              aria-label="Refresh examination results"
            >
              <FaSyncAlt aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>
        }
      />

      {/* Consolidated Academic Result & Course Completion Status Banner */}
      <ConsolidatedResultBanner
        data={consolidatedResult}
        loading={consolidatedLoading}
        error={consolidatedError}
        onPreview={handlePreviewFinalResult}
        onDownload={handleDownloadFinalPdf}
      />

      {/* Year Quick Filters */}
      <nav
        className="sr-year-quick-filters-wrapper sr-semester-selector-wrapper"
        aria-label="Filter results by academic year"
      >
        <span className="sr-semester-selector-label">
          <FaGraduationCap style={{ marginRight: "6px" }} aria-hidden="true" />
          Year:
        </span>
        <div className="sr-year-quick-filters-pills sr-semester-pills" role="tablist">
          {academicYears.map((year) => {
            const isSelected = currentSelectedYear === year.yearNumber;
            return (
              <button
                key={year.yearNumber}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-pressed={isSelected}
                className={`sr-year-filter-btn sr-semester-pill ${
                  isSelected ? "active" : ""
                }`}
                onClick={() => handleSelectYear(year.yearNumber)}
              >
                <span>{year.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {hasNoResultsAtAll ? (
        <ResultsEmptyState
          type="no-published-results"
          onGoBack={handleGoBack}
        />
      ) : (
        <>
          {/* Selected Year Results */}
          <div className="sr-selected-year-container" aria-label={`${selectedYearLabel} Results`}>
            {hasSelectedYearResults ? (
              <YearSemesterResultCards
                groupedYears={groupedYears}
                selectedYear={currentSelectedYear}
                onPreview={handlePreviewResult}
                onDownload={handleDownloadPdf}
              />
            ) : (
              <ResultsEmptyState
                type="no-year-results"
                yearLabel={selectedYearLabel}
              />
            )}
          </div>

          {/* Backlog & Re-Examination Section */}
          <BacklogSection groupedBacklogs={groupedBacklogs} />

          {/* Statement of Marks Preview & PDF Download Modal (Single Semester) */}
          <ResultStatementModal
            isOpen={previewModalOpen}
            onClose={() => setPreviewModalOpen(false)}
            statementData={activeStatementData}
          />

          {/* Final Consolidated Marksheet Preview & PDF Download Modal (Full Course) */}
          <ConsolidatedStatementModal
            isOpen={finalStatementModalOpen}
            onClose={() => setFinalStatementModalOpen(false)}
            statementData={finalStatementData}
            autoDownload={finalStatementAutoDownload}
          />
        </>
      )}
    </div>
  );
}

/**
 * Concise status description for final consolidated action bar.
 */
const getConciseStatusHint = ({ isEligible, status, loading, error, activeBacklogsCount }) => {
  if (loading) return "Verifying academic completion...";
  if (error) return "Status unavailable";
  if (isEligible) return "Course Completed — Verified";

  switch (status) {
    case "UNKNOWN_ADMISSION_PATH":
      return "Admission verification required";
    case "ACTIVE_BACKLOGS":
      return `${activeBacklogsCount || 1} active backlog(s) pending clearance`;
    case "FAILED_SEMESTERS":
      return "Course requirements incomplete (Failed semester)";
    case "INCOMPLETE_SEMESTERS":
      return "Evaluation incomplete";
    case "UNPUBLISHED_SEMESTERS":
      return "Results awaiting publication";
    case "MISSING_SEMESTERS":
      return "Course in progress";
    case "AMBIGUOUS_RESULT":
      return "Conflicting result records detected";
    case "INELIGIBLE":
    default:
      return "Course requirements in progress";
  }
};

/**
 * Clean Final Consolidated Result Action Bar.
 */
export function ConsolidatedResultBanner({
  data = null,
  loading = false,
  error = null,
  onPreview,
  onDownload,
}) {
  const bannerData = data?.data || data;

  const isEligibleAuthoritative = Boolean(
    !loading &&
    !error &&
    bannerData &&
    bannerData.isEligible === true &&
    bannerData.status === "ELIGIBLE"
  );

  const statusHint = getConciseStatusHint({
    isEligible: isEligibleAuthoritative,
    status: bannerData?.status,
    loading,
    error,
    activeBacklogsCount: bannerData?.activeBacklogsCount,
  });

  const disabledTooltip = !isEligibleAuthoritative
    ? `Final result actions disabled: ${statusHint}`
    : "";

  return (
    <section
      className="crb-final-action-bar"
      aria-label="Final Consolidated Result Actions"
      data-testid="final-consolidated-result-section"
    >
      <div className="crb-final-info">
        <div className="crb-final-icon" aria-hidden="true">
          {loading ? (
            <FaSpinner className="fa-spin" />
          ) : (
            <FaGraduationCap />
          )}
        </div>
        <div className="crb-final-text">
          <div className="crb-final-title-group">
            <h3 className="crb-final-title">Final Consolidated Result</h3>
            <span
              className={`crb-final-status-badge ${
                isEligibleAuthoritative
                  ? "eligible"
                  : loading
                  ? "loading"
                  : "ineligible"
              }`}
            >
              {statusHint}
            </span>
          </div>
          <span className="crb-final-subtitle">
            {isEligibleAuthoritative
              ? "Authoritative full-course academic statement and marksheet."
              : "Final marksheet is issued upon completing all course semesters with 0 active backlogs."}
          </span>
        </div>
      </div>

      <div className="crb-final-buttons" role="group" aria-label="Final Result Actions">
        <button
          type="button"
          className="crb-action-button preview-btn"
          onClick={onPreview}
          disabled={!isEligibleAuthoritative}
          title={isEligibleAuthoritative ? "Preview Final Consolidated Marksheet" : disabledTooltip}
          aria-label="Preview Final Result"
          data-testid="preview-final-result-btn"
        >
          <FaEye aria-hidden="true" />
          <span>Preview Final Result</span>
        </button>

        <button
          type="button"
          className="crb-action-button download-btn"
          onClick={onDownload}
          disabled={!isEligibleAuthoritative}
          title={isEligibleAuthoritative ? "Download Final Consolidated PDF" : disabledTooltip}
          aria-label="Download Final Result PDF"
          data-testid="download-final-pdf-btn"
        >
          <FaDownload aria-hidden="true" />
          <span>Download PDF</span>
        </button>
      </div>
    </section>
  );
}

ConsolidatedResultBanner.propTypes = {
  data: PropTypes.shape({
    isEligible: PropTypes.bool,
    status: PropTypes.string,
    activeBacklogsCount: PropTypes.number,
    reasons: PropTypes.array,
    data: PropTypes.object,
  }),
  loading: PropTypes.bool,
  error: PropTypes.any,
  onPreview: PropTypes.func,
  onDownload: PropTypes.func,
};

/**
 * Student-friendly Empty State for results.
 */
export function ResultsEmptyState({
  type = "no-published-results",
  semesterNumber,
  yearLabel,
  onResetFilter,
  onGoBack,
}) {
  if (type === "no-year-results") {
    return (
      <div className="sr-empty-card" role="status">
        <div className="sr-empty-icon-wrap" aria-hidden="true">
          <FaGraduationCap />
        </div>
        <h3 className="sr-empty-title">
          No published results for {yearLabel || "this year"} yet.
        </h3>
        <p className="sr-empty-description">
          There are currently no published examination results available for {yearLabel || "this academic year"}. Once your results are officially approved and published, they will appear here.
        </p>
      </div>
    );
  }

  if (type === "no-semester-results") {
    return (
      <div className="sr-empty-card" role="status">
        <div className="sr-empty-icon-wrap" aria-hidden="true">
          <FaLayerGroup />
        </div>
        <h3 className="sr-empty-title">
          No Published Result for Semester {semesterNumber}
        </h3>
        <p className="sr-empty-description">
          There is currently no published examination result available for this specific semester.
        </p>
        {onResetFilter && (
          <button
            type="button"
            className="sr-empty-action-btn"
            onClick={onResetFilter}
          >
            <FaLayerGroup aria-hidden="true" /> View All Semesters
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="sr-empty-card" role="status">
      <div className="sr-empty-icon-wrap" aria-hidden="true">
        <FaFileAlt />
      </div>
      <h3 className="sr-empty-title">No Results Published Yet</h3>
      <p className="sr-empty-description">
        Your examination results haven't been published yet. Once your results are officially approved and published by the exam coordinator, they will appear here.
      </p>
      {onGoBack && (
        <button
          type="button"
          className="sr-empty-action-btn"
          onClick={onGoBack}
        >
          <FaArrowLeft aria-hidden="true" /> Back to Dashboard
        </button>
      )}
    </div>
  );
}

ResultsEmptyState.propTypes = {
  type: PropTypes.oneOf(["no-published-results", "no-semester-results", "no-year-results"]),
  semesterNumber: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  yearLabel: PropTypes.string,
  onResetFilter: PropTypes.func,
  onGoBack: PropTypes.func,
};

/**
 * Backlog & Re-Examination Section.
 * Renders a clean, compact summary card with a single action button:
 * "View Backlog Subjects Records" which opens the full history and attempt breakdown in a dedicated modal.
 */
export function BacklogSection({ groupedBacklogs = [], defaultOpen = false }) {
  const [isModalOpen, setIsModalOpen] = useState(defaultOpen);
  const [expandedBacklogIds, setExpandedBacklogIds] = useState(() => new Set());

  const toggleExpand = (id) => {
    setExpandedBacklogIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  // Close modal on Escape key press
  useEffect(() => {
    if (!isModalOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        setIsModalOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isModalOpen]);

  // Lock body scroll when modal is open
  useEffect(() => {
    if (isModalOpen) {
      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = originalOverflow;
      };
    }
  }, [isModalOpen]);

  const summary = calculateBacklogSummary(groupedBacklogs);

  const renderModal = () => (
    <div
      className="sr-backlog-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) setIsModalOpen(false);
      }}
      role="presentation"
    >
      <div
        className="sr-backlog-modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sr-backlog-modal-title"
      >
        {/* Modal Header */}
        <div className="sr-backlog-modal-header">
          <div className="sr-backlog-modal-title-group">
            <div className="sr-backlog-modal-header-icon" aria-hidden="true">
              <FaHistory />
            </div>
            <div>
              <h3 id="sr-backlog-modal-title" className="sr-backlog-modal-title">
                Backlog & Re-Examination Records
              </h3>
              <span className="sr-backlog-modal-subtitle">
                {groupedBacklogs.length} {groupedBacklogs.length === 1 ? "Subject" : "Subjects"} Recorded
              </span>
            </div>
          </div>
          <button
            type="button"
            className="sr-backlog-modal-close-btn"
            onClick={() => setIsModalOpen(false)}
            aria-label="Close backlog records modal"
          >
            <FaTimes aria-hidden="true" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="sr-backlog-modal-body">
          {groupedBacklogs.length === 0 ? (
            <div className="sr-backlog-modal-empty">
              <FaCheckCircle className="sr-backlog-modal-empty-icon" aria-hidden="true" />
              <h4>No Backlog Records</h4>
              <p>Great! You currently don't have any backlog subjects in your available academic results.</p>
            </div>
          ) : (
            <>
              {/* Summary Metrics Strip */}
              <div className="sr-backlog-summary-strip" aria-label="Backlog summary metrics">
                <div className="sr-backlog-summary-item">
                  <span className="sr-backlog-summary-value">{summary.total}</span>
                  <span className="sr-backlog-summary-label">Total Backlogs</span>
                </div>
                <div className="sr-backlog-summary-item" style={{ borderColor: "#bbf7d0" }}>
                  <span className="sr-backlog-summary-value" style={{ color: "#15803d" }}>
                    {summary.cleared}
                  </span>
                  <span className="sr-backlog-summary-label" style={{ color: "#166534" }}>
                    Cleared
                  </span>
                </div>
                {summary.reappear > 0 && (
                  <div className="sr-backlog-summary-item" style={{ borderColor: "#fecaca" }}>
                    <span className="sr-backlog-summary-value" style={{ color: "#b91c1c" }}>
                      {summary.reappear}
                    </span>
                    <span className="sr-backlog-summary-label" style={{ color: "#991b1b" }}>
                      Re-appear Required
                    </span>
                  </div>
                )}
                {summary.pending > 0 && (
                  <div className="sr-backlog-summary-item" style={{ borderColor: "#bae6fd" }}>
                    <span className="sr-backlog-summary-value" style={{ color: "#0369a1" }}>
                      {summary.pending}
                    </span>
                    <span className="sr-backlog-summary-label" style={{ color: "#075985" }}>
                      Evaluation Pending
                    </span>
                  </div>
                )}
              </div>

              {/* Unique Backlog Subject Cards */}
              <div className="sr-backlog-cards-container" role="list">
                {groupedBacklogs.map((item) => {
                  const cardKey = String(item.backlogId || item.subjectId || item.subjectCode);
                  const isExpanded = expandedBacklogIds.has(cardKey);
                  const finalTone = item.finalStatusTone;

                  return (
                    <div
                      key={cardKey}
                      className={`sr-backlog-card ${item.isCleared ? "is-cleared" : ""}`}
                      role="listitem"
                    >
                      <div className="sr-backlog-card-header">
                        <div className="sr-backlog-subject-info">
                          <div className="sr-backlog-subject-title">
                            <span>{item.subjectName || "Subject"}</span>
                            <span className="sr-type-badge">
                              {formatSubjectType(item.subjectType)}
                            </span>
                          </div>
                          <div className="sr-backlog-meta-tags">
                            <span>Code: {item.subjectCode || "N/A"}</span>
                            {item.originalSemester && (
                              <span>
                                • Original Term: Sem {item.originalSemester}{" "}
                                {item.originalAcademicYear ? `(${item.originalAcademicYear})` : ""}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="sr-backlog-action-wrap">
                          <span className={`sr-status-pill tone-${finalTone.tone}`}>
                            {item.isCleared ? (
                              <FaCheckCircle aria-hidden="true" />
                            ) : item.finalStatus === "ATTEMPTED" ? (
                              <FaClock aria-hidden="true" />
                            ) : (
                              <FaTimesCircle aria-hidden="true" />
                            )}
                            <span>{item.finalStatusLabel}</span>
                          </span>

                          <button
                            type="button"
                            className="sr-toggle-history-btn"
                            onClick={() => toggleExpand(cardKey)}
                            aria-expanded={isExpanded}
                            aria-controls={`history-${cardKey}`}
                          >
                            <span>
                              {item.attemptCount} {item.attemptCount === 1 ? "Attempt" : "Attempts"}
                            </span>
                            {isExpanded ? (
                              <FaChevronUp aria-hidden="true" />
                            ) : (
                              <FaChevronDown aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </div>

                      {/* Expandable Attempt History Drawer */}
                      {isExpanded && (
                        <div id={`history-${cardKey}`} className="sr-attempts-history-drawer">
                          <h4 className="sr-attempts-history-title">
                            <FaClipboardList aria-hidden="true" />
                            Complete Attempt History
                          </h4>
                          <div style={{ overflowX: "auto" }}>
                            <table
                              className="sr-attempts-table"
                              aria-label={`Attempt history for ${item.subjectName}`}
                            >
                              <thead>
                                <tr>
                                  <th scope="col" style={{ width: "12%" }}>Attempt</th>
                                  <th scope="col" style={{ width: "38%" }}>Examination Term</th>
                                  <th scope="col" style={{ width: "12%", textAlign: "right" }}>Internal</th>
                                  <th scope="col" style={{ width: "12%", textAlign: "right" }}>External</th>
                                  <th scope="col" style={{ width: "12%", textAlign: "right" }}>Total</th>
                                  <th scope="col" style={{ width: "14%", textAlign: "center" }}>Status</th>
                                </tr>
                              </thead>
                              <tbody>
                                {item.attempts.map((att, aIdx) => {
                                  const attLabel = getResultStatusLabel(att.resultStatus);
                                  const attTone = getResultStatusTone(att.resultStatus);

                                  return (
                                    <tr key={att.attemptId || aIdx}>
                                      <td>
                                        <strong>Attempt #{att.attemptNumber}</strong>
                                      </td>
                                      <td>
                                        <div>
                                          <span>{att.examName}</span>
                                          {att.evaluatedAt && (
                                            <span
                                              style={{
                                                display: "block",
                                                fontSize: "0.72rem",
                                                color: "#64748b",
                                              }}
                                            >
                                              Evaluated: {formatDate(att.evaluatedAt)}
                                            </span>
                                          )}
                                        </div>
                                      </td>
                                      <td style={{ textAlign: "right", fontFamily: "monospace" }}>
                                        {formatMark(att.internalMarks)}
                                      </td>
                                      <td style={{ textAlign: "right", fontFamily: "monospace" }}>
                                        {att.subjectType === "PRACTICAL"
                                          ? "—"
                                          : formatMark(att.externalMarks)}
                                      </td>
                                      <td
                                        style={{
                                          textAlign: "right",
                                          fontFamily: "monospace",
                                          fontWeight: 700,
                                        }}
                                      >
                                        {formatMark(att.totalMarks)}
                                      </td>
                                      <td style={{ textAlign: "center" }}>
                                        <span className={`sr-status-pill tone-${attTone.tone}`}>
                                          {att.cleared || att.resultStatus === "PASS" ? (
                                            <FaCheckCircle aria-hidden="true" />
                                          ) : att.resultStatus === "FAIL" ? (
                                            <FaTimesCircle aria-hidden="true" />
                                          ) : (
                                            <FaClock aria-hidden="true" />
                                          )}
                                          <span>{attLabel}</span>
                                        </span>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Modal Footer */}
        <div className="sr-backlog-modal-footer">
          <button
            type="button"
            className="sr-backlog-modal-footer-close-btn"
            onClick={() => setIsModalOpen(false)}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );

  if (groupedBacklogs.length === 0) {
    return (
      <>
        <section
          className="sr-section-card sr-backlog-compact-card"
          aria-label="Backlog & Re-Examination Records"
        >
          <div className="sr-backlog-compact-content">
            <div className="sr-backlog-compact-left">
              <div className="sr-backlog-compact-icon" aria-hidden="true">
                <FaCheckCircle />
              </div>
              <div>
                <h4 className="sr-backlog-compact-title">No Active Backlogs</h4>
                <p className="sr-backlog-compact-desc">
                  Great! You currently don't have any backlog subjects in your available academic results.
                </p>
              </div>
            </div>
            <div className="sr-backlog-compact-right">
              <span className="sr-status-pill tone-success">
                <FaCheckCircle aria-hidden="true" />
                <span>0 Backlogs</span>
              </span>
              <button
                type="button"
                className="sr-backlog-view-btn"
                onClick={() => setIsModalOpen(true)}
              >
                View Backlog Subjects Records
              </button>
            </div>
          </div>
        </section>
        {isModalOpen && renderModal()}
      </>
    );
  }

  return (
    <>
      <section
        className="sr-section-card sr-backlog-compact-card has-backlogs"
        aria-label="Backlog & Re-Examination Records"
      >
        <div className="sr-backlog-compact-content">
          <div className="sr-backlog-compact-left">
            <div className="sr-backlog-compact-icon is-history" aria-hidden="true">
              <FaHistory />
            </div>
            <div>
              <div className="sr-backlog-compact-title-row">
                <h4 className="sr-backlog-compact-title">Backlog & Re-Examination Records</h4>
                <span className="sr-section-badge">
                  {groupedBacklogs.length} {groupedBacklogs.length === 1 ? "Subject" : "Subjects"} Recorded
                </span>
              </div>
              <p className="sr-backlog-compact-desc">
                {summary.reappear > 0
                  ? `${summary.reappear} re-appear ${summary.reappear === 1 ? "subject requires" : "subjects require"} examination registration.`
                  : summary.pending > 0
                  ? `${summary.pending} subject re-examination under evaluation.`
                  : `All ${summary.total} recorded backlog ${summary.total === 1 ? "subject has" : "subjects have"} been cleared.`}
              </p>
            </div>
          </div>
          <div className="sr-backlog-compact-right">
            <span
              className={`sr-status-pill ${
                summary.reappear > 0
                  ? "tone-danger"
                  : summary.pending > 0
                  ? "tone-info"
                  : "tone-success"
              }`}
            >
              {summary.reappear > 0 ? (
                <>
                  <FaTimesCircle aria-hidden="true" />
                  <span>{summary.reappear} Re-appear</span>
                </>
              ) : summary.pending > 0 ? (
                <>
                  <FaClock aria-hidden="true" />
                  <span>{summary.pending} Pending</span>
                </>
              ) : (
                <>
                  <FaCheckCircle aria-hidden="true" />
                  <span>{summary.cleared} Cleared</span>
                </>
              )}
            </span>
            <button
              type="button"
              className="sr-backlog-view-btn"
              onClick={() => setIsModalOpen(true)}
            >
              View Backlog Subjects Records
            </button>
          </div>
        </div>
      </section>
      {isModalOpen && renderModal()}
    </>
  );
}

BacklogSection.propTypes = {
  groupedBacklogs: PropTypes.arrayOf(
    PropTypes.shape({
      backlogId: PropTypes.string,
      subjectId: PropTypes.string,
      subjectName: PropTypes.string,
      subjectCode: PropTypes.string,
      subjectType: PropTypes.string,
      originalSemester: PropTypes.number,
      originalAcademicYear: PropTypes.string,
      attemptCount: PropTypes.number,
      isCleared: PropTypes.bool,
      finalStatus: PropTypes.string,
      finalStatusLabel: PropTypes.string,
      finalStatusTone: PropTypes.object,
      attempts: PropTypes.array,
    })
  ),
  defaultOpen: PropTypes.bool,
};